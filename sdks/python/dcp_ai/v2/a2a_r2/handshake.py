"""
DCP-04 handshake revision 2 (``dcp-a2a/r2``): the messages, the initiator and responder state machines, and
peer authentication (docs/proposals/a2a-handshake-r2 § 7, § 8; implementation contract § 6–§ 8 and § 12).
Python port of the TypeScript SDK's src/a2a/r2/handshake.ts.

    I → R  A2A_HELLO     offers, X-Wing public key, nonce, responder_agent_id, min tier       e1
    R → I  A2A_WELCOME   suite, nonce, X-Wing ciphertext                                         e2
                         sealed under hs_r2i: {identity, auth over TH(3), finished over TH(4)}   e3 e4 e5
    I → R  A2A_CONFIRM   sealed under hs_i2r: {identity, auth over TH(7), finished over TH(8)}   e6 e7 e8 e9
    R → I  A2A_RECORD    ``established``, the first r2i record of epoch 0

Every message is taken from its bytes through the SDK's bytes ingress. A peer is authenticated as the pair
(human_id, agent_id) of a bundle that verifies in hybrid_required, whose principal is trusted, whose passport
keys made a composite signature over the transcript, and whose revocation snapshot is fresh. Not in this
implementation: delegation (a non-null ``delegation`` is refused), resumption, HelloRetry.

Randomness comes from the system CSPRNG; nothing in the public API takes keys or randomness (contract § 13.4).
Tests and vector replays replace the nonces and the X-Wing operations through a private hook. X-Wing key
generation and encapsulation cannot be seeded in any case, because ``pqcrypto`` takes no randomness for
ML-KEM-768.
"""

from __future__ import annotations

import inspect
import math
import re
import secrets
import time
import weakref
from dataclasses import dataclass
from typing import Any, Awaitable, Callable, Mapping, Sequence, Union

from dcp_ai.v2.admission import (
    PrincipalTrustStore,
    _printable,
    _revocation_checks,
    create_principal_trust_store,
    evaluate_admission_v2,
    revocation_subjects,
)
from dcp_ai.v2.composite_ops import CompositeKeyInfo, classical_only_sign, composite_sign, composite_verify
from dcp_ai.v2.crypto_provider import derive_kid
from dcp_ai.v2.crypto_registry import AlgorithmRegistry
from dcp_ai.v2.domain_separation import A2A_HANDSHAKE_CONTEXT
from dcp_ai.v2.session_nonce import rfc3339_epoch_ms
from dcp_ai.v2.verify import DEFAULT_VERIFIER_POLICY, verify_signed_bundle_v2

from dcp_ai.v2.a2a_r2.primitives import (
    R2_DEFAULTS,
    R2_PROTOCOL,
    R2_REJECT_REASONS,
    R2_SIGNATURE_SUITE,
    R2_SUITE,
    R2_TIERS,
    XWING_CIPHERTEXT_BYTES,
    XWING_PUBLIC_KEY_BYTES,
    R2HandshakeError,
    R2KemError,
    R2Transcript,
    XWingPrivateKey,
    aead_open,
    aead_seal,
    application_secrets,
    b64,
    canonical_base64,
    canonical_bytes,
    constant_time_equal,
    finished_mac,
    handshake_secrets,
    ingest_message,
    is_lower_hex64,
    master_secret,
    rfc3339_seconds,
    session_id_bytes,
    traffic_keys,
    utc_instant_ms,
)
from dcp_ai.v2.a2a_r2.session import R2Pair, R2Session, _Kem, _new_session, _SessionInit, has_exactly

# ── Configuration ──

#: Returns a revocation snapshot for the subjects ({"agent_ids", "kids"}), or None when the source cannot
#: answer; may be a coroutine function.
R2RevocationSource = Callable[[dict[str, list[str]]], Union[Any, Awaitable[Any]]]


@dataclass(frozen=True)
class R2KeyMaterial:
    """A passport key the local agent signs the handshake with (base64, as the SDK's providers use them)."""

    kid: str
    secret_key_b64: str
    public_key_b64: str


@dataclass(frozen=True)
class R2LocalIdentity:
    """The local agent: its pair, its signed bundle and the two passport keys it signs the handshake with."""

    agent_id: str
    human_id: str
    signed_bundle: dict[str, Any]
    classical_key: R2KeyMaterial
    pq_key: R2KeyMaterial


@dataclass
class R2PeerPolicy:
    """How the peer is authenticated (contract § 7, P § 8.1)."""

    #: The local trust set of principals (a PrincipalTrustStore, or a trust set to load).
    trust: PrincipalTrustStore | dict[str, Any]
    #: Returns a revocation snapshot for the subjects, or None when the source cannot answer.
    revocation: R2RevocationSource
    max_revocation_age_seconds: int = R2_DEFAULTS.max_revocation_age_seconds
    #: The longest ``session_expires_at − session_issued_at`` of a peer bundle.
    max_bundle_lifetime_seconds: int = R2_DEFAULTS.max_bundle_lifetime_seconds
    #: Clock skew for key and session start times, 0–30.
    clock_skew_seconds: int = R2_DEFAULTS.clock_skew_seconds
    #: Per principal human_id, the agent_id values it may use; a principal not listed is not restricted.
    allowed_agent_ids: Mapping[str, Sequence[str]] | None = None
    #: A cap on the session lifetime from the handshake, besides the peer's credentials. Default none.
    max_session_lifetime_seconds: int | None = None
    #: The clock, in milliseconds since the epoch. Default the system clock.
    now: Callable[[], int] | None = None


@dataclass(frozen=True)
class R2PeerInfo:
    """The authenticated peer, as the session and the acceptance callback see it."""

    human_id: str
    agent_id: str
    signed_bundle: dict[str, Any]
    #: The passport's capabilities.
    capabilities: tuple[str, ...]
    #: The initiator's requested_capabilities (empty for a responder peer).
    requested_capabilities: tuple[str, ...]
    classical_kid: str
    pq_kid: str


@dataclass(frozen=True)
class R2HelloResult:
    """What R2Responder.on_hello returns: ``kind`` is ``welcome`` (send ``data``) or ``reject`` (send ``data``,
    an A2A_REJECT with ``code``)."""

    kind: str
    data: bytes
    code: str | None = None


@dataclass(frozen=True)
class R2ConfirmResult:
    """What R2Responder.on_confirm returns: ``established`` (send ``data``, the first record, and use
    ``session``) or ``reject`` (send ``data``, an A2A_REJECT with ``code``)."""

    kind: str
    data: bytes
    session: R2Session | None = None
    code: str | None = None


# ── Test hooks (not exported by the package) ──


@dataclass
class _R2TestHooks:
    """Lets tests and vector replays produce faulty messages and replace the X-Wing randomness."""

    #: The role written in the signed payload.
    role: str | None = None
    #: Sign the transcript with a classical-only composite signature.
    classical_only_auth: bool = False
    #: Rewrites the identity before it enters the transcript and is signed.
    identity: Callable[[dict[str, Any]], dict[str, Any]] | None = None
    #: Rewrites the sealed plaintext bytes before sealing.
    plaintext: Callable[[bytes], bytes] | None = None
    #: Rewrites the Finished value written in the sealed part (the transcript keeps the real one).
    finished: Callable[[bytes], bytes] | None = None
    #: Receives every intermediate value: TH1..TH9, ss, HS, hs_i2r, hs_r2i, MS, ap_i2r, ap_r2i, sid,
    #: finished_R, finished_I.
    trace: Callable[[str, bytes], None] | None = None
    #: Replaces the X-Wing operations (key pair for hello and rekeys; encapsulation for HELLO and rekeys).
    kem: _Kem | None = None
    #: Replaces the system CSPRNG for the 32-byte nonces; must return exactly the length asked for.
    random: Callable[[int], bytes] | None = None


_TEST_HOOKS: "weakref.WeakKeyDictionary[Any, _R2TestHooks]" = weakref.WeakKeyDictionary()


def _set_r2_test_hooks(party: Any, hooks: _R2TestHooks) -> None:
    """Tests and vector replays only. Call before the first message."""
    _TEST_HOOKS[party] = hooks


# ── Messages ──

_OFFER_TOKEN = re.compile(r"[A-Za-z0-9._+/\-]{1,64}")
_HELLO_MEMBERS = (
    "kem_share",
    "min_security_tier",
    "nonce",
    "protocols",
    "responder_agent_id",
    "signature_suites",
    "suites",
    "type",
)
_WELCOME_MEMBERS = ("kem_ciphertext_b64", "nonce", "protocol", "sealed_b64", "suite", "type")
_CONFIRM_MEMBERS = ("protocol", "sealed_b64", "type")
_SEALED_MEMBERS = ("auth", "finished_b64", "identity")
_RESPONDER_IDENTITY = ("accepted_signature_suites", "agent_id", "bundle", "resolved_security_tier", "signature_suite")
_INITIATOR_IDENTITY = ("agent_id", "bundle", "requested_capabilities", "signature_suite")
_ESTABLISHED_MEMBERS = (
    "accepted_capabilities",
    "rekey_interval",
    "resolved_security_tier",
    "session_expires_at",
    "session_id",
)
_SIGNATURE_BYTES = {"ed25519": 64, "ml-dsa-65": 3309}
_PUBLIC_KEY_BYTES = {"ed25519": 32, "ml-dsa-65": 1952}


def _is_object(v: Any) -> bool:
    return isinstance(v, dict)


def _is_offer_list(v: Any) -> bool:
    """An offer list: 1–16 distinct tokens."""
    return (
        isinstance(v, list)
        and 1 <= len(v) <= 16
        and all(isinstance(s, str) and _OFFER_TOKEN.fullmatch(s) is not None for s in v)
        and len(set(v)) == len(v)
    )


def _is_agent_id(v: Any) -> bool:
    """A non-empty string of at most 256 UTF-8 bytes."""
    if not isinstance(v, str) or v == "":
        return False
    try:
        return len(v.encode("utf-8")) <= 256
    except UnicodeEncodeError:  # a lone surrogate (never from the ingress)
        return False


def _is_string_list(v: Any) -> bool:
    return isinstance(v, list) and all(isinstance(s, str) for s in v)


def _is_tier(v: Any) -> bool:
    return isinstance(v, str) and v in R2_TIERS


def _max_tier(a: str, b: str) -> str:
    return a if R2_TIERS.index(a) >= R2_TIERS.index(b) else b


def _fail(code: str, message: str) -> R2HandshakeError:
    return R2HandshakeError(code, message)


def r2_reject_bytes(reason: str) -> bytes:
    """The A2A_REJECT a responder answers with, in clear."""
    message: dict[str, Any] = {"type": "A2A_REJECT", "reason": reason}
    if reason == "unsupported_protocol":
        message["protocols"] = [R2_PROTOCOL]
    return canonical_bytes(message)


def _peer_rejected(value: dict[str, Any]) -> R2HandshakeError:
    """An A2A_REJECT from the peer ends the attempt; it is unauthenticated, so nothing else is done and nothing
    is answered."""
    known = has_exactly(value, ("reason", "type"), ("protocols",)) and value["reason"] in R2_REJECT_REASONS
    return R2HandshakeError(
        value["reason"] if known else "unsupported_protocol",
        "the peer rejected the handshake" if known else "the peer sent an A2A_REJECT that is not understood",
        True,
    )


def _signature_payload(role: str, human_id: str, agent_id: str, th: bytes, classical_kid: str, pq_kid: str) -> dict[str, Any]:
    """The payload each side signs (§ 7.5); the verifier rebuilds it from the authenticated bundle."""
    return {
        "type": "a2a_handshake_signature",
        "protocol": R2_PROTOCOL,
        "role": role,
        "human_id": human_id,
        "agent_id": agent_id,
        "transcript_hash": th.hex(),
        "classical_kid": classical_kid,
        "pq_kid": pq_kid,
    }


def _plain_signature(signature: Any) -> dict[str, Any]:
    """A composite signature as a plain JSON object."""
    pq = signature["pq"]
    return {
        "classical": dict(signature["classical"]),
        "pq": dict(pq) if pq is not None else None,
        "binding": signature["binding"],
    }


async def _sign_transcript(
    registry: AlgorithmRegistry, local: R2LocalIdentity, role: str, th: bytes, hooks: _R2TestHooks | None
) -> dict[str, Any]:
    classical = CompositeKeyInfo(
        local.classical_key.kid, "ed25519", local.classical_key.secret_key_b64, local.classical_key.public_key_b64
    )
    pq = CompositeKeyInfo(local.pq_key.kid, "ml-dsa-65", local.pq_key.secret_key_b64, local.pq_key.public_key_b64)
    payload = canonical_bytes(
        _signature_payload(
            hooks.role if hooks and hooks.role is not None else role,
            local.human_id,
            local.agent_id,
            th,
            classical.kid,
            pq.kid,
        )
    )
    if hooks and hooks.classical_only_auth:
        return _plain_signature(await classical_only_sign(registry, A2A_HANDSHAKE_CONTEXT, payload, classical))
    return _plain_signature(await composite_sign(registry, A2A_HANDSHAKE_CONTEXT, payload, classical, pq))


def _open_sealed(secret: bytes, aad: bytes, sealed_b64: Any) -> dict[str, Any]:
    """Opens a sealed part (nonce = iv, sequence 0) and checks that its plaintext is canonical."""
    sealed = canonical_base64(sealed_b64)
    key, iv = traffic_keys(secret)
    plaintext = aead_open(key, iv, aad, sealed) if sealed is not None else None
    if plaintext is None:
        raise _fail("authentication_failed", "the sealed part does not open")
    inner = ingest_message(plaintext, R2_DEFAULTS.max_handshake_message_bytes)
    if inner is None or inner[1] != plaintext or not _is_object(inner[0]):
        raise _fail("authentication_failed", "the sealed plaintext is not canonical JSON")
    if not has_exactly(inner[0], _SEALED_MEMBERS):
        raise _fail("authentication_failed", "the sealed plaintext is not {identity, auth, finished_b64}")
    return inner[0]


def _seal(secret: bytes, aad: bytes, plaintext: bytes) -> bytes:
    key, iv = traffic_keys(secret)
    return aead_seal(key, iv, aad, plaintext)


def _read_identity(value: Any, peer_role: str) -> dict[str, Any]:
    """The structure of a peer identity; a non-null delegation is refused (phase 2)."""
    required = _RESPONDER_IDENTITY if peer_role == "responder" else _INITIATOR_IDENTITY
    if not _is_object(value) or not has_exactly(value, required, ("delegation",)):
        raise _fail("authentication_failed", "the identity has unknown or missing members")
    if value.get("delegation") is not None:
        raise _fail("mandate_verification_failed", "delegation is not supported by this implementation")
    if not _is_agent_id(value["agent_id"]) or not _is_object(value["bundle"]) or not isinstance(value["signature_suite"], str):
        raise _fail("authentication_failed", "the identity is malformed")
    if peer_role == "responder":
        if not _is_offer_list(value["accepted_signature_suites"]) or not _is_tier(value["resolved_security_tier"]):
            raise _fail("authentication_failed", "the responder identity is malformed")
    elif not _is_string_list(value["requested_capabilities"]):
        raise _fail("authentication_failed", "requested_capabilities is not a list of strings")
    return value


def _read_auth(value: Any) -> dict[str, Any]:
    """A pq_over_classical composite signature with ed25519 and ml-dsa-65 components."""

    def component(c: Any, alg: str) -> bool:
        return (
            _is_object(c)
            and has_exactly(c, ("alg", "kid", "sig_b64"))
            and c["alg"] == alg
            and isinstance(c["kid"], str)
            and canonical_base64(c["sig_b64"], _SIGNATURE_BYTES[alg]) is not None
        )

    if (
        not _is_object(value)
        or not has_exactly(value, ("binding", "classical", "pq"))
        or value["binding"] != "pq_over_classical"
        or not component(value["classical"], "ed25519")
        or not component(value["pq"], "ml-dsa-65")
    ):
        raise _fail("authentication_failed", "auth is not an ed25519 + ml-dsa-65 pq_over_classical composite signature")
    return value


# ── Peer authentication (contract § 7, rules 1–7) ──

_HANDSHAKE_VERIFIER_POLICY: dict[str, Any] = {
    **DEFAULT_VERIFIER_POLICY,
    "default_mode": "hybrid_required",
    "risk_overrides": {"low": "hybrid_required", "medium": "hybrid_required", "high": "hybrid_required"},
    "allow_v1_bundles": False,
}


def _system_now() -> int:
    return time.time_ns() // 1_000_000


@dataclass
class _ResolvedPolicy:
    trust: PrincipalTrustStore
    revocation: R2RevocationSource
    max_revocation_age_seconds: int
    max_bundle_lifetime_seconds: int
    clock_skew_seconds: int
    allowed_agent_ids: dict[str, tuple[str, ...]] | None
    max_session_lifetime_seconds: int | None
    now: Callable[[], int]


def _seconds(value: Any, name: str, maximum: int | None = None, optional: bool = False) -> Any:
    """A policy value taken literally (contract § 13.6): zero means zero; a negative or out-of-range value is a
    configuration error (ValueError), a value that is not an integer a TypeError."""
    if value is None and optional:
        return None
    if type(value) is not int:
        raise TypeError(f"policy.{name} must be an integer")
    if value < 0 or (maximum is not None and value > maximum):
        raise ValueError(f"policy.{name} must be in [0, {maximum if maximum is not None else 'inf'}], not {value}")
    return value


def _resolve_policy(policy: Any) -> _ResolvedPolicy:
    if not isinstance(policy, R2PeerPolicy):
        raise TypeError("policy must be an R2PeerPolicy")
    if not callable(policy.revocation):
        raise TypeError("policy.revocation must be callable")
    allowed = policy.allowed_agent_ids
    if allowed is not None:
        if not isinstance(allowed, Mapping) or not all(
            isinstance(h, str) and isinstance(ids, (list, tuple)) and all(isinstance(i, str) for i in ids)
            for h, ids in allowed.items()
        ):
            raise TypeError("policy.allowed_agent_ids must map human_id to lists of agent_id")
        allowed = {h: tuple(ids) for h, ids in allowed.items()}
    if policy.now is not None and not callable(policy.now):
        raise TypeError("policy.now must be callable")
    return _ResolvedPolicy(
        trust=create_principal_trust_store(policy.trust),
        revocation=policy.revocation,
        max_revocation_age_seconds=_seconds(policy.max_revocation_age_seconds, "max_revocation_age_seconds"),
        max_bundle_lifetime_seconds=_seconds(policy.max_bundle_lifetime_seconds, "max_bundle_lifetime_seconds"),
        clock_skew_seconds=_seconds(policy.clock_skew_seconds, "clock_skew_seconds", 30),
        allowed_agent_ids=allowed,
        max_session_lifetime_seconds=_seconds(
            policy.max_session_lifetime_seconds, "max_session_lifetime_seconds", optional=True
        ),
        now=policy.now if policy.now is not None else _system_now,
    )


def _draw(hooks: _R2TestHooks | None, length: int) -> bytes:
    """``length`` random bytes: the system CSPRNG, or the test hook's source."""
    if hooks is None or hooks.random is None:
        return secrets.token_bytes(length)
    data = hooks.random(length)
    if not isinstance(data, (bytes, bytearray)) or len(data) != length:
        raise TypeError(f"random must return {length} bytes")
    return bytes(data)


def _check_local(local: Any, where: str) -> None:
    if not isinstance(local, R2LocalIdentity):
        raise TypeError(f"{where}: local identities must be R2LocalIdentity")
    bundle = local.signed_bundle.get("bundle") if isinstance(local.signed_bundle, dict) else None

    def payload(artifact: str) -> Any:
        signed = bundle.get(artifact) if isinstance(bundle, dict) else None
        return signed.get("payload") if isinstance(signed, dict) else None

    rpr, passport = payload("responsible_principal_record"), payload("agent_passport")
    if (
        not isinstance(rpr, dict)
        or not isinstance(passport, dict)
        or rpr.get("human_id") != local.human_id
        or passport.get("agent_id") != local.agent_id
    ):
        raise TypeError(f"{where}: human_id and agent_id must be the signed bundle's RPR human_id and passport agent_id")
    for key in (local.classical_key, local.pq_key):
        if not isinstance(key, R2KeyMaterial) or not all(
            isinstance(v, str) for v in (key.kid, key.secret_key_b64, key.public_key_b64)
        ):
            raise TypeError(f"{where}: classical_key and pq_key must be R2KeyMaterial")


def _handshake_key(keys: Any, kid: str, alg: str, now: int, skew_ms: int) -> dict[str, Any]:
    """Rule 4: a passport key with this kid and alg, active, kid derived from it, inside its validity window."""
    entry = next((k for k in keys if _is_object(k) and k.get("kid") == kid), None) if isinstance(keys, list) else None

    def reject(why: str) -> R2HandshakeError:
        return _fail("authentication_failed", f"the {alg} handshake key {_printable(kid)} {why}")

    if not _is_object(entry):
        raise reject("is not a key of the passport")
    if entry.get("alg") != alg:
        raise reject(f"is {_printable(entry.get('alg'))}")
    if entry.get("status") != "active":
        raise reject(f"is {_printable(entry.get('status'))}")
    created = rfc3339_epoch_ms(entry.get("created_at"))
    if created is None or created > now + skew_ms:
        raise reject("is not valid yet")
    if entry.get("expires_at") is not None:
        expires = rfc3339_epoch_ms(entry["expires_at"])
        if expires is None or expires <= now:
            raise reject("has expired")
    raw = canonical_base64(entry.get("public_key_b64"))
    if raw is None or len(raw) != _PUBLIC_KEY_BYTES[alg] or derive_kid(alg, raw) != kid:
        raise reject("is not derived from its public key")
    return entry


@dataclass
class _AuthenticatedPeer:
    info: R2PeerInfo
    subjects: dict[str, list[str]]
    revocation_checked_at: int
    #: The end of the peer's credentials (bundle, handshake keys) and of the local lifetime cap.
    expires_at: float


async def _maybe_await(value: Any) -> Any:
    return await value if inspect.isawaitable(value) else value


async def _authenticate_peer(
    *,
    registry: AlgorithmRegistry,
    policy: _ResolvedPolicy,
    now: int,
    identity: dict[str, Any],
    auth: dict[str, Any],
    peer_role: str,
    signed_th: bytes,
    finished_secret: bytes,
    finished_th: bytes,
    finished: bytes,
    local_agent_id: str,
    expected: R2Pair | None = None,
    accept: Callable[[R2PeerInfo], Any] | None = None,
) -> _AuthenticatedPeer:
    """Rules 1–7 in order; failures map to admission_failed (1, 2, 6, 7) or authentication_failed (3, 4, 5)."""
    signed_bundle = identity["bundle"]

    # 1. The bundle verifies in hybrid_required.
    try:
        verification = await verify_signed_bundle_v2(signed_bundle, registry, _HANDSHAKE_VERIFIER_POLICY, now_ms=now)
    except Exception as e:  # noqa: BLE001 — a bundle the verifier cannot even read does not verify
        verification = {"verified": False, "errors": [f"verification raised {type(e).__name__}"], "details": {}}
    details = verification.get("details") if isinstance(verification.get("details"), dict) else {}
    if verification.get("verified") is not True or details.get("verification_mode") != "hybrid_required":
        errors = "; ".join(str(e) for e in (verification.get("errors") or [])[:3])
        raise _fail("admission_failed", f"the peer bundle does not verify in hybrid_required: {errors}")

    # 2. Its principal is trusted.
    admission = evaluate_admission_v2(signed_bundle, verification, trust=policy.trust, now_ms=now)
    if admission["principal_trust"] != "trusted":
        reasons = ", ".join(e["code"] for e in admission["errors"])
        raise _fail("admission_failed", f"the peer principal is not trusted: {reasons}")

    # 3. The pair.
    bundle = signed_bundle["bundle"]
    human_id = bundle["responsible_principal_record"]["payload"]["human_id"]
    passport = bundle["agent_passport"]["payload"]
    agent_id = passport["agent_id"]
    if identity["agent_id"] != agent_id:
        raise _fail("authentication_failed", "identity.agent_id is not the passport agent_id")
    if expected is not None and (expected.human_id != human_id or expected.agent_id != agent_id):
        raise _fail("authentication_failed", f"the peer is ({_printable(human_id)}, {_printable(agent_id)}), not the expected pair")
    allowed = policy.allowed_agent_ids
    if allowed is not None and human_id in allowed and agent_id not in allowed[human_id]:
        raise _fail("authentication_failed", f"principal {_printable(human_id)} may not use agent_id {_printable(agent_id)}")
    capabilities = passport.get("capabilities")
    info = R2PeerInfo(
        human_id=human_id,
        agent_id=agent_id,
        signed_bundle=signed_bundle,
        capabilities=tuple(capabilities) if _is_string_list(capabilities) else (),
        requested_capabilities=tuple(identity["requested_capabilities"]) if peer_role == "initiator" else (),
        classical_kid=auth["classical"]["kid"],
        pq_kid=auth["pq"]["kid"],
    )
    # 4. The handshake keys.
    skew_ms = policy.clock_skew_seconds * 1000
    classical_key = _handshake_key(passport.get("keys"), info.classical_kid, "ed25519", now, skew_ms)
    pq_key = _handshake_key(passport.get("keys"), info.pq_kid, "ml-dsa-65", now, skew_ms)

    # 5. The composite signature and Finished.
    payload = canonical_bytes(
        _signature_payload(peer_role, human_id, agent_id, signed_th, info.classical_kid, info.pq_kid)
    )
    try:
        result = await composite_verify(
            registry,
            A2A_HANDSHAKE_CONTEXT,
            payload,
            auth,  # type: ignore[arg-type]
            classical_key["public_key_b64"],
            pq_key["public_key_b64"],
        )
        signed = result.valid and result.classical_valid and result.pq_valid
    except Exception:  # noqa: BLE001 — a signature a provider cannot process does not verify
        signed = False
    if not signed:
        raise _fail("authentication_failed", "the handshake signature does not verify")
    if not constant_time_equal(finished_mac(finished_secret, finished_th), finished):
        raise _fail("authentication_failed", "Finished does not verify")

    # 6. The session window of the bundle and its audience.
    manifest = bundle["manifest"]
    issued = rfc3339_epoch_ms(manifest.get("session_issued_at"))
    expires = rfc3339_epoch_ms(manifest.get("session_expires_at"))
    if issued is None or expires is None:
        raise _fail("admission_failed", "the peer bundle has no session_issued_at and session_expires_at")
    if issued > now + skew_ms:
        raise _fail("admission_failed", "the peer bundle session has not started")
    if expires <= now:
        raise _fail("admission_failed", "the peer bundle session has expired")
    if expires - issued > policy.max_bundle_lifetime_seconds * 1000:
        raise _fail("admission_failed", f"the peer bundle lasts more than {policy.max_bundle_lifetime_seconds} s")
    audience = manifest.get("intended_verifier")
    if audience is not None and audience != local_agent_id:
        raise _fail("admission_failed", "the peer bundle is intended for another verifier")

    # 7. Revocation of the agent, every verified signer key and both handshake keys.
    base = revocation_subjects(signed_bundle, verification)
    subjects = {
        "agent_ids": list(base["agent_ids"]),
        "kids": sorted({*base["kids"], info.classical_kid, info.pq_kid}),
    }
    try:
        snapshot = await _maybe_await(
            policy.revocation({"agent_ids": list(subjects["agent_ids"]), "kids": list(subjects["kids"])})
        )
    except Exception:  # noqa: BLE001 — a source that raises could not answer: unavailable
        snapshot = None
    codes: list[str] = []
    _revocation_checks(subjects, snapshot, policy.max_revocation_age_seconds, now, lambda c, _m: codes.append(c))
    if codes:
        raise _fail("admission_failed", f"revocation: {', '.join(dict.fromkeys(codes))}")

    def key_expiry(k: dict[str, Any]) -> float:
        return rfc3339_epoch_ms(k["expires_at"]) if k.get("expires_at") is not None else math.inf  # type: ignore[return-value]

    # The caller's acceptance runs last (contract § 13.1): it only ever sees an authenticated pair.
    if accept is not None and (await _maybe_await(accept(info))) is not True:
        raise _fail("authentication_failed", f"the pair ({_printable(human_id)}, {_printable(agent_id)}) is not accepted")

    cap = (
        now + policy.max_session_lifetime_seconds * 1000 if policy.max_session_lifetime_seconds is not None else math.inf
    )
    return _AuthenticatedPeer(
        info=info,
        subjects=subjects,
        revocation_checked_at=rfc3339_epoch_ms(snapshot["checked_at"]),  # type: ignore[arg-type]
        expires_at=min(expires, key_expiry(classical_key), key_expiry(pq_key), cap),
    )


def _seconds_floor(ms: float) -> int:
    return int(ms // 1000) * 1000


# ── Initiator ──


@dataclass
class _InitiatorPending:
    sid: bytes
    master: bytes
    i2r: bytes
    r2i: bytes
    peer: _AuthenticatedPeer
    tier: str


class R2Initiator:
    """The initiator of one handshake: hello() → await on_welcome() → on_established()."""

    def __init__(
        self,
        *,
        registry: AlgorithmRegistry,
        local: R2LocalIdentity,
        expected_peer: R2Pair,
        policy: R2PeerPolicy,
        min_tier: str,
        requested_capabilities: Sequence[str] = (),
    ) -> None:
        _check_local(local, "create_r2_initiator")
        if not isinstance(expected_peer, R2Pair) or not _is_agent_id(expected_peer.agent_id) or not isinstance(
            expected_peer.human_id, str
        ):
            raise TypeError("create_r2_initiator: expected_peer must be an R2Pair")
        if not _is_tier(min_tier):
            raise TypeError("create_r2_initiator: min_tier must be a security tier")
        if isinstance(requested_capabilities, str) or not all(isinstance(c, str) for c in requested_capabilities):
            raise TypeError("create_r2_initiator: requested_capabilities must be a list of strings")
        self._registry = registry
        self._local = local
        self._expected = R2Pair(expected_peer.human_id, expected_peer.agent_id)
        self._policy = _resolve_policy(policy)
        self._min_tier = min_tier
        self._requested = list(requested_capabilities)
        self._transcript = R2Transcript()
        self._state = "new"
        self._key: XWingPrivateKey | None = None
        self._hello: dict[str, Any] | None = None
        self._pending: _InitiatorPending | None = None

    def _hooks(self) -> _R2TestHooks | None:
        return _TEST_HOOKS.get(self)

    def _kem(self) -> _Kem:
        hooks = self._hooks()
        return hooks.kem if hooks is not None and hooks.kem is not None else _Kem()

    def _trace(self, name: str, value: bytes) -> None:
        hooks = self._hooks()
        if hooks is not None and hooks.trace is not None:
            hooks.trace(name, bytes(value))

    def hello(self) -> bytes:
        """The A2A_HELLO, as bytes. Called once."""
        if self._state != "new":
            raise RuntimeError("R2Initiator.hello: already called")
        self._key = self._kem().keypair()
        nonce = _draw(self._hooks(), 32).hex()
        hello = {
            "type": "A2A_HELLO",
            "protocols": [R2_PROTOCOL],
            "suites": [R2_SUITE],
            "signature_suites": [R2_SIGNATURE_SUITE],
            "kem_share": {"suite": R2_SUITE, "public_key_b64": b64(self._key.public_key)},
            "nonce": nonce,
            "responder_agent_id": self._expected.agent_id,
            "min_security_tier": self._min_tier,
            "extensions": {},
        }
        data = canonical_bytes(hello)
        self._hello = hello
        self._trace("TH1", self._transcript.add(data))
        self._state = "hello_sent"
        return data

    async def on_welcome(self, data: bytes) -> bytes:
        """Processes A2A_WELCOME (or an A2A_REJECT) and returns A2A_CONFIRM. Raises R2HandshakeError; the
        initiator never answers a failure (it aborts)."""
        if self._state != "hello_sent":
            raise RuntimeError("R2Initiator.on_welcome: not expecting A2A_WELCOME")
        self._state = "busy"
        try:
            confirm = await self._welcome(data)
        except BaseException:
            self._abort()
            raise
        self._state = "confirm_sent"
        return confirm

    async def _welcome(self, data: bytes) -> bytes:
        hooks = self._hooks()
        now = self._policy.now()
        hello = self._hello
        assert hello is not None and self._key is not None
        message = ingest_message(data, R2_DEFAULTS.max_handshake_message_bytes)
        if message is None or not _is_object(message[0]):
            raise _fail("unsupported_protocol", "A2A_WELCOME is not one JSON object within 1 MiB")
        w = message[0]
        if w.get("type") == "A2A_REJECT":
            raise _peer_rejected(w)
        if w.get("type") != "A2A_WELCOME" or not has_exactly(w, _WELCOME_MEMBERS, ("extensions",)):
            raise _fail("unsupported_protocol", "not an A2A_WELCOME of dcp-a2a/r2")
        if w["protocol"] != R2_PROTOCOL:
            raise _fail("unsupported_protocol", f"the responder chose {_printable(w['protocol'])}")
        if w["suite"] != hello["kem_share"]["suite"]:
            raise _fail("unsupported_suite", "the suite is not the one of kem_share")
        if not is_lower_hex64(w["nonce"]) or ("extensions" in w and not _is_object(w["extensions"])):
            raise _fail("unsupported_protocol", "A2A_WELCOME is malformed")
        ciphertext = canonical_base64(w["kem_ciphertext_b64"], XWING_CIPHERTEXT_BYTES)
        if ciphertext is None:
            raise _fail("unsupported_suite", "kem_ciphertext_b64 is not 1120 bytes of canonical base64")

        clear = {k: v for k, v in w.items() if k != "sealed_b64"}
        th2 = self._transcript.add(canonical_bytes(clear))
        self._trace("TH2", th2)

        try:
            ss = self._key.decapsulate(ciphertext)
        except R2KemError as e:
            raise _fail("authentication_failed", f"X-Wing decapsulation refused: {e}") from None
        finally:
            self._key.wipe()
            self._key = None
        self._trace("ss", ss)
        hs, hs_i2r, hs_r2i = handshake_secrets(ss, th2)
        self._trace("HS", hs)
        self._trace("hs_i2r", hs_i2r)
        self._trace("hs_r2i", hs_r2i)

        # The responder's sealed part.
        sealed = _open_sealed(hs_r2i, th2, w["sealed_b64"])
        identity = _read_identity(sealed["identity"], "responder")
        if identity["signature_suite"] != R2_SIGNATURE_SUITE or identity["signature_suite"] not in hello["signature_suites"]:
            raise _fail("authentication_failed", "the responder signature suite was not offered")
        if identity["signature_suite"] not in identity["accepted_signature_suites"]:
            raise _fail("authentication_failed", "the responder does not accept its own signature suite")
        tier = identity["resolved_security_tier"]
        if tier != _max_tier(self._min_tier, tier):
            raise _fail("authentication_failed", f"the resolved tier {_printable(tier)} is below {self._min_tier}")
        auth = _read_auth(sealed["auth"])
        finished = canonical_base64(sealed["finished_b64"], 32)
        if finished is None:
            raise _fail("authentication_failed", "finished_b64 is not 32 bytes of canonical base64")
        th3 = self._transcript.add(canonical_bytes(identity))
        th4 = self._transcript.add(canonical_bytes(auth))
        self._trace("TH3", th3)
        self._trace("TH4", th4)
        peer = await _authenticate_peer(
            registry=self._registry,
            policy=self._policy,
            now=now,
            identity=identity,
            auth=auth,
            peer_role="responder",
            signed_th=th3,
            finished_secret=hs_r2i,
            finished_th=th4,
            finished=finished,
            local_agent_id=self._local.agent_id,
            expected=self._expected,
        )
        self._trace("finished_R", finished)
        self._trace("TH5", self._transcript.add(finished))

        # A2A_CONFIRM.
        clear_confirm = {"type": "A2A_CONFIRM", "protocol": R2_PROTOCOL}
        th6 = self._transcript.add(canonical_bytes(clear_confirm))
        self._trace("TH6", th6)
        own_identity: dict[str, Any] = {
            "agent_id": self._local.agent_id,
            "bundle": self._local.signed_bundle,
            "signature_suite": R2_SIGNATURE_SUITE,
            "requested_capabilities": list(self._requested),
        }
        if hooks is not None and hooks.identity is not None:
            own_identity = hooks.identity(own_identity)
        th7 = self._transcript.add(canonical_bytes(own_identity))
        self._trace("TH7", th7)
        own_auth = await _sign_transcript(self._registry, self._local, "initiator", th7, hooks)
        th8 = self._transcript.add(canonical_bytes(own_auth))
        self._trace("TH8", th8)
        finished_i = finished_mac(hs_i2r, th8)
        self._trace("finished_I", finished_i)
        th9 = self._transcript.add(finished_i)
        self._trace("TH9", th9)
        written = hooks.finished(finished_i) if hooks is not None and hooks.finished is not None else finished_i
        plaintext = canonical_bytes({"identity": own_identity, "auth": own_auth, "finished_b64": b64(written)})
        if hooks is not None and hooks.plaintext is not None:
            plaintext = hooks.plaintext(plaintext)
        confirm = canonical_bytes({**clear_confirm, "sealed_b64": b64(_seal(hs_i2r, th6, plaintext))})

        # Application secrets: the initiator keeps them until `established`.
        master = master_secret(hs)
        ap_i2r, ap_r2i = application_secrets(master, th9)
        sid = session_id_bytes(master, th9)
        self._trace("MS", master)
        self._trace("ap_i2r", ap_i2r)
        self._trace("ap_r2i", ap_r2i)
        self._trace("sid", sid)
        self._pending = _InitiatorPending(sid, master, ap_i2r, ap_r2i, peer, tier)
        return confirm

    def on_established(self, data: bytes) -> R2Session:
        """Processes the ``established`` record (or an A2A_REJECT) and returns the session. Raises
        R2HandshakeError."""
        if self._state != "confirm_sent":
            raise RuntimeError("R2Initiator.on_established: not expecting the established record")
        self._state = "busy"
        pending = self._pending
        assert pending is not None
        session: R2Session | None = None
        try:
            message = ingest_message(data, R2_DEFAULTS.max_record_message_bytes)
            if message is not None and _is_object(message[0]) and message[0].get("type") == "A2A_REJECT":
                raise _peer_rejected(message[0])
            session = _new_session(
                _SessionInit(
                    role="initiator",
                    sid=pending.sid,
                    master=pending.master,
                    i2r=pending.i2r,
                    r2i=pending.r2i,
                    peer=R2Pair(pending.peer.info.human_id, pending.peer.info.agent_id),
                    resolved_security_tier=pending.tier,
                    accepted_capabilities=[],
                    expires_at=pending.peer.expires_at,
                    rekey_interval=R2_DEFAULTS.rekey_interval,
                    revocation_subjects=pending.peer.subjects,
                    revocation_source=self._policy.revocation,
                    revocation_checked_at=pending.peer.revocation_checked_at,
                    max_revocation_age_seconds=self._policy.max_revocation_age_seconds,
                    now=self._policy.now,
                    kem=self._kem(),
                )
            )
            try:
                _sent_at, body = session._open_established(data)
            except Exception as e:  # noqa: BLE001 — any refusal of the first record fails the handshake
                raise _fail("authentication_failed", f"the established record is refused: {e}") from None
            accepted = body.get("accepted_capabilities")
            expires = utc_instant_ms(body.get("session_expires_at"))
            interval = body.get("rekey_interval")
            if (
                not has_exactly(body, _ESTABLISHED_MEMBERS)
                or body["session_id"] != session.session_id
                or body["resolved_security_tier"] != pending.tier
                or not _is_string_list(accepted)
                or len(set(accepted)) != len(accepted)
                or not all(c in self._requested for c in accepted)
                or type(interval) is not int
                or interval < 1
                or interval > R2_DEFAULTS.max_records_per_key
                or expires is None
            ):
                raise _fail("authentication_failed", "the established body does not match the handshake")
            session._adopt(accepted, interval, expires)
            self._state = "done"
            return session
        except BaseException:
            if session is not None:
                session._discard()
            self._abort()
            raise
        finally:
            self._pending = None

    def _abort(self) -> None:
        self._state = "failed"
        if self._key is not None:
            self._key.wipe()
        self._key = None
        self._pending = None


# ── Responder ──


@dataclass
class _ResponderPending:
    local: R2LocalIdentity
    hs: bytes
    hs_i2r: bytes
    hs_r2i: bytes
    tier: str


class R2Responder:
    """The responder of one handshake (one connection): await on_hello() → await on_confirm()."""

    def __init__(
        self,
        *,
        registry: AlgorithmRegistry,
        locals: Mapping[str, R2LocalIdentity],
        policy: R2PeerPolicy,
        min_tier: str,
        accept_peer: Callable[[R2PeerInfo], Any] | None = None,
        accept_capabilities: Callable[[R2PeerInfo], Sequence[str]] | None = None,
    ) -> None:
        if not isinstance(locals, Mapping) or len(locals) == 0:
            raise TypeError("create_r2_responder: locals must map agent_id to local identities")
        for agent_id, local in locals.items():
            _check_local(local, "create_r2_responder")
            if local.agent_id != agent_id:
                raise TypeError(f"create_r2_responder: locals[{agent_id!r}] is agent {local.agent_id!r}")
        if not _is_tier(min_tier):
            raise TypeError("create_r2_responder: min_tier must be a security tier")
        if accept_peer is not None and not callable(accept_peer):
            raise TypeError("accept_peer must be callable")
        if accept_capabilities is not None and not callable(accept_capabilities):
            raise TypeError("accept_capabilities must be callable")
        self._registry = registry
        self._locals = dict(locals)
        self._policy = _resolve_policy(policy)
        self._min_tier = min_tier
        self._accept_peer = accept_peer
        self._accept_capabilities = accept_capabilities
        self._transcript = R2Transcript()
        self._state = "new"
        self._pending: _ResponderPending | None = None

    def _hooks(self) -> _R2TestHooks | None:
        return _TEST_HOOKS.get(self)

    def _kem(self) -> _Kem:
        hooks = self._hooks()
        return hooks.kem if hooks is not None and hooks.kem is not None else _Kem()

    def _trace(self, name: str, value: bytes) -> None:
        hooks = self._hooks()
        if hooks is not None and hooks.trace is not None:
            hooks.trace(name, bytes(value))

    async def on_hello(self, data: bytes) -> R2HelloResult:
        """Processes A2A_HELLO: A2A_WELCOME, or A2A_REJECT with its code. Called once."""
        if self._state != "new":
            raise RuntimeError("R2Responder.on_hello: already called")
        self._state = "busy"
        try:
            welcome = await self._hello(data)
        except R2HandshakeError as e:
            self._abort()
            return R2HelloResult("reject", r2_reject_bytes(e.code), e.code)
        except BaseException:
            self._abort()
            raise
        self._state = "welcome_sent"
        return R2HelloResult("welcome", welcome)

    async def _hello(self, data: bytes) -> bytes:
        hooks = self._hooks()
        message = ingest_message(data, R2_DEFAULTS.max_handshake_message_bytes)
        if message is None or not _is_object(message[0]):
            raise _fail("unsupported_protocol", "A2A_HELLO is not one JSON object within 1 MiB")
        h, canonical = message
        if h.get("type") != "A2A_HELLO":
            raise _fail("unsupported_protocol", "not an A2A_HELLO")
        if "protocol_version" in h or "protocols" not in h:
            raise _fail("unsupported_protocol", "an r1 HELLO (protocol_version, or no protocols): r1 is never spoken")
        share = h.get("kem_share")
        if (
            not has_exactly(h, _HELLO_MEMBERS, ("extensions",))
            or not _is_offer_list(h["protocols"])
            or not _is_offer_list(h["suites"])
            or not _is_offer_list(h["signature_suites"])
            or not _is_object(share)
            or not has_exactly(share, ("public_key_b64", "suite"))
            or not isinstance(share["suite"], str)
            or not isinstance(share["public_key_b64"], str)
            or not is_lower_hex64(h["nonce"])
            or not _is_tier(h["min_security_tier"])
            or ("extensions" in h and not _is_object(h["extensions"]))
        ):
            raise _fail("unsupported_protocol", "A2A_HELLO is malformed")
        if R2_PROTOCOL not in h["protocols"]:
            raise _fail("unsupported_protocol", "dcp-a2a/r2 is not offered")
        if share["suite"] != R2_SUITE or R2_SUITE not in h["suites"]:
            raise _fail("unsupported_suite", "kem_share is not XWING_SHA256_AES256GCM")
        public_key = canonical_base64(share["public_key_b64"], XWING_PUBLIC_KEY_BYTES)
        if public_key is None:
            raise _fail("unsupported_suite", "kem_share.public_key_b64 is not 1216 bytes of canonical base64")
        # Contract § 12.3 and § 12.8: a responder_agent_id present but malformed is an unknown agent.
        agent = h["responder_agent_id"]
        local = self._locals.get(agent) if _is_agent_id(agent) else None
        if local is None:
            raise _fail("unknown_agent", "responder_agent_id is not hosted here")
        if R2_SIGNATURE_SUITE not in h["signature_suites"]:
            raise _fail("unsupported_suite", "no signature suite in common")

        nonce = _draw(hooks, 32).hex()
        try:
            ciphertext, shared_secret = self._kem().encapsulate(public_key)
        except R2KemError as e:
            raise _fail("unsupported_suite", f"the X-Wing key share is refused: {e}") from None
        self._trace("TH1", self._transcript.add(canonical))
        clear = {
            "type": "A2A_WELCOME",
            "protocol": R2_PROTOCOL,
            "suite": R2_SUITE,
            "nonce": nonce,
            "kem_ciphertext_b64": b64(ciphertext),
            "extensions": {},
        }
        th2 = self._transcript.add(canonical_bytes(clear))
        self._trace("TH2", th2)
        self._trace("ss", shared_secret)
        hs, hs_i2r, hs_r2i = handshake_secrets(shared_secret, th2)
        self._trace("HS", hs)
        self._trace("hs_i2r", hs_i2r)
        self._trace("hs_r2i", hs_r2i)
        tier = _max_tier(h["min_security_tier"], self._min_tier)
        self._pending = _ResponderPending(local, hs, hs_i2r, hs_r2i, tier)

        identity: dict[str, Any] = {
            "agent_id": local.agent_id,
            "bundle": local.signed_bundle,
            "signature_suite": R2_SIGNATURE_SUITE,
            "accepted_signature_suites": [R2_SIGNATURE_SUITE],
            "resolved_security_tier": tier,
        }
        if hooks is not None and hooks.identity is not None:
            identity = hooks.identity(identity)
        th3 = self._transcript.add(canonical_bytes(identity))
        self._trace("TH3", th3)
        auth = await _sign_transcript(self._registry, local, "responder", th3, hooks)
        th4 = self._transcript.add(canonical_bytes(auth))
        self._trace("TH4", th4)
        finished = finished_mac(hs_r2i, th4)
        self._trace("finished_R", finished)
        self._trace("TH5", self._transcript.add(finished))
        written = hooks.finished(finished) if hooks is not None and hooks.finished is not None else finished
        plaintext = canonical_bytes({"identity": identity, "auth": auth, "finished_b64": b64(written)})
        if hooks is not None and hooks.plaintext is not None:
            plaintext = hooks.plaintext(plaintext)
        return canonical_bytes({**clear, "sealed_b64": b64(_seal(hs_r2i, th2, plaintext))})

    async def on_confirm(self, data: bytes) -> R2ConfirmResult:
        """Processes A2A_CONFIRM: the session and its ``established`` record, or A2A_REJECT with its code
        (authentication_failed, admission_failed or mandate_verification_failed). An A2A_REJECT from the
        initiator in place of CONFIRM ends the handshake without an answer: it raises R2HandshakeError with
        ``from_peer`` True (contract § 13.8)."""
        if self._state != "welcome_sent":
            raise RuntimeError("R2Responder.on_confirm: not expecting A2A_CONFIRM")
        self._state = "busy"
        try:
            established, session = await self._confirm(data)
        except R2HandshakeError as e:
            self._abort()
            if e.from_peer:
                raise
            return R2ConfirmResult("reject", r2_reject_bytes(e.code), code=e.code)
        except BaseException:
            self._abort()
            raise
        self._state = "done"
        return R2ConfirmResult("established", established, session=session)

    async def _confirm(self, data: bytes) -> tuple[bytes, R2Session]:
        pending = self._pending
        assert pending is not None
        now = self._policy.now()
        message = ingest_message(data, R2_DEFAULTS.max_handshake_message_bytes)
        if message is None or not _is_object(message[0]):
            raise _fail("authentication_failed", "A2A_CONFIRM is not one JSON object within 1 MiB")
        c = message[0]
        if c.get("type") == "A2A_REJECT":
            raise _peer_rejected(c)
        if c.get("type") != "A2A_CONFIRM" or not has_exactly(c, _CONFIRM_MEMBERS) or c["protocol"] != R2_PROTOCOL:
            raise _fail("authentication_failed", "not an A2A_CONFIRM of dcp-a2a/r2")
        clear = {k: v for k, v in c.items() if k != "sealed_b64"}
        th6 = self._transcript.add(canonical_bytes(clear))
        self._trace("TH6", th6)
        sealed = _open_sealed(pending.hs_i2r, th6, c["sealed_b64"])
        identity = _read_identity(sealed["identity"], "initiator")
        if identity["signature_suite"] != R2_SIGNATURE_SUITE:
            raise _fail("authentication_failed", "the initiator signature suite is not accepted")
        auth = _read_auth(sealed["auth"])
        finished = canonical_base64(sealed["finished_b64"], 32)
        if finished is None:
            raise _fail("authentication_failed", "finished_b64 is not 32 bytes of canonical base64")
        th7 = self._transcript.add(canonical_bytes(identity))
        th8 = self._transcript.add(canonical_bytes(auth))
        self._trace("TH7", th7)
        self._trace("TH8", th8)
        peer = await _authenticate_peer(
            registry=self._registry,
            policy=self._policy,
            now=now,
            identity=identity,
            auth=auth,
            peer_role="initiator",
            signed_th=th7,
            finished_secret=pending.hs_i2r,
            finished_th=th8,
            finished=finished,
            local_agent_id=pending.local.agent_id,
            accept=self._accept_peer,
        )
        self._trace("finished_I", finished)
        th9 = self._transcript.add(finished)
        self._trace("TH9", th9)

        master = master_secret(pending.hs)
        ap_i2r, ap_r2i = application_secrets(master, th9)
        sid = session_id_bytes(master, th9)
        self._trace("MS", master)
        self._trace("ap_i2r", ap_i2r)
        self._trace("ap_r2i", ap_r2i)
        self._trace("sid", sid)
        requested = peer.info.requested_capabilities
        if self._accept_capabilities is not None:
            granted = self._accept_capabilities(peer.info)
        else:
            granted = [cap for cap in requested if cap in peer.info.capabilities]
        if not isinstance(granted, (list, tuple)) or not all(isinstance(cap, str) for cap in granted):
            raise TypeError("accept_capabilities must return a list of strings")
        accepted = [cap for cap in dict.fromkeys(granted) if cap in requested]
        expires_at = _seconds_floor(peer.expires_at)
        session = _new_session(
            _SessionInit(
                role="responder",
                sid=sid,
                master=master,
                i2r=ap_i2r,
                r2i=ap_r2i,
                peer=R2Pair(peer.info.human_id, peer.info.agent_id),
                resolved_security_tier=pending.tier,
                accepted_capabilities=accepted,
                expires_at=expires_at,
                rekey_interval=R2_DEFAULTS.rekey_interval,
                revocation_subjects=peer.subjects,
                revocation_source=self._policy.revocation,
                revocation_checked_at=peer.revocation_checked_at,
                max_revocation_age_seconds=self._policy.max_revocation_age_seconds,
                now=self._policy.now,
                kem=self._kem(),
            )
        )
        established = session._send_established(
            {
                "session_id": session.session_id,
                "accepted_capabilities": accepted,
                "resolved_security_tier": pending.tier,
                "rekey_interval": R2_DEFAULTS.rekey_interval,
                "session_expires_at": rfc3339_seconds(expires_at),
            }
        )
        self._pending = None
        return established, session

    def _abort(self) -> None:
        self._state = "failed"
        self._pending = None


def create_r2_initiator(
    *,
    registry: AlgorithmRegistry,
    local: R2LocalIdentity,
    expected_peer: R2Pair,
    policy: R2PeerPolicy,
    min_tier: str,
    requested_capabilities: Sequence[str] = (),
) -> R2Initiator:
    """The initiator of one ``dcp-a2a/r2`` handshake."""
    return R2Initiator(
        registry=registry,
        local=local,
        expected_peer=expected_peer,
        policy=policy,
        min_tier=min_tier,
        requested_capabilities=requested_capabilities,
    )


def create_r2_responder(
    *,
    registry: AlgorithmRegistry,
    locals: Mapping[str, R2LocalIdentity],
    policy: R2PeerPolicy,
    min_tier: str,
    accept_peer: Callable[[R2PeerInfo], Any] | None = None,
    accept_capabilities: Callable[[R2PeerInfo], Sequence[str]] | None = None,
) -> R2Responder:
    """The responder of one ``dcp-a2a/r2`` handshake (one per connection). ``accept_peer`` (default: accept) runs
    after every other check; ``accept_capabilities`` (default: the requested ones the passport lists) is always
    deduplicated and limited to the requested capabilities."""
    return R2Responder(
        registry=registry,
        locals=locals,
        policy=policy,
        min_tier=min_tier,
        accept_peer=accept_peer,
        accept_capabilities=accept_capabilities,
    )
