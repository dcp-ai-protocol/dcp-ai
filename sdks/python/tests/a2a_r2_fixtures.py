"""
Fixtures for the A2A r2 tests: fresh Ed25519 + ML-DSA-65 keys, signed V2 bundles with fixed times, trust sets,
revocation sources, and a helper that runs a whole handshake. Python counterpart of
sdks/typescript/src/__tests__/a2a-r2-fixtures.ts (without its deterministic ML-DSA-65: pqcrypto signs hedged).
"""

from __future__ import annotations

import asyncio
import base64
import functools
import hashlib
from dataclasses import dataclass
from typing import Any

from pqcrypto.sign import ml_dsa_65
import nacl.signing

from dcp_ai.providers import Ed25519Provider, MlDsa65Provider
from dcp_ai.v2 import (
    DCP_CONTEXTS,
    AlgorithmRegistry,
    BundleBuilderV2,
    CompositeKeyInfo,
    R2KeyMaterial,
    R2LocalIdentity,
    R2Pair,
    R2PeerPolicy,
    canonicalize_v2,
    composite_sign,
    create_r2_initiator,
    create_r2_responder,
    derive_kid,
    prepare_payload,
    sign_bundle_v2,
)
from dcp_ai.v2.session_nonce import rfc3339_epoch_ms

NOW_ISO = "2026-12-01T10:00:00Z"
NOW = rfc3339_epoch_ms(NOW_ISO)
ISSUED_ISO = "2026-12-01T09:00:00Z"
#: 24 h after ISSUED: exactly the default maximum bundle lifetime.
EXPIRES_ISO = "2026-12-02T09:00:00Z"
KEYS_CREATED_ISO = "2026-11-01T00:00:00Z"
AGENT_KEYS_EXPIRE_ISO = "2027-12-01T00:00:00Z"
SNAPSHOT_ISO = "2026-12-01T09:59:00Z"

RESPONDER = R2Pair("human:acme-corp", "agent:acme-purchasing-001")
INITIATOR = R2Pair("human:globex-inc", "agent:globex-sales-002")


def b64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def make_registry() -> AlgorithmRegistry:
    r = AlgorithmRegistry()
    r.register_signer(Ed25519Provider())
    r.register_signer(MlDsa65Provider())
    return r


def new_key(alg: str) -> CompositeKeyInfo:
    if alg == "ed25519":
        signing = nacl.signing.SigningKey.generate()
        pk = signing.verify_key.encode()
        sk = signing.encode() + pk
    else:
        pk, sk = ml_dsa_65.keygen()
    return CompositeKeyInfo(derive_kid(alg, pk), alg, b64(sk), b64(pk))


@dataclass(frozen=True)
class KeyPair:
    classical: CompositeKeyInfo
    pq: CompositeKeyInfo


def new_pair() -> KeyPair:
    return KeyPair(new_key("ed25519"), new_key("ml-dsa-65"))


def key_entries(keys: KeyPair, expires_at: str | None, status: str = "active", created_at: str = KEYS_CREATED_ISO) -> list[dict[str, Any]]:
    return [
        {
            "kid": k.kid,
            "alg": k.alg,
            "public_key_b64": k.public_key_b64,
            "created_at": created_at,
            "expires_at": expires_at,
            "status": status,
        }
        for k in (keys.classical, keys.pq)
    ]


def _sha256_of(obj: Any) -> str:
    return "sha256:" + hashlib.sha256(canonicalize_v2(obj).encode("utf-8")).hexdigest()


def _at(issued: str, seconds: int) -> str:
    from datetime import datetime, timezone

    ms = rfc3339_epoch_ms(issued) + seconds * 1000
    return datetime.fromtimestamp(ms // 1000, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


async def _sign_artifact(registry: AlgorithmRegistry, payload: dict[str, Any], context: str, keys: KeyPair) -> dict[str, Any]:
    canonical, payload_hash = prepare_payload(payload)
    sig = await composite_sign(registry, context, canonical, keys.classical, keys.pq)
    return {"payload": payload, "payload_hash": payload_hash, "composite_sig": dict(sig)}


async def build_bundle(
    registry: AlgorithmRegistry,
    pair: R2Pair,
    principal_keys: KeyPair,
    agent_keys: KeyPair,
    *,
    extra_agent_keys: list[dict[str, Any]] | None = None,
    capabilities: list[str] | None = None,
    issued: str = ISSUED_ISO,
    expires: str = EXPIRES_ISO,
    intended_verifier: str | None = None,
    label: str = "",
) -> dict[str, Any]:
    """A signed V2 bundle of ``pair``, signed by its principal."""
    nonce = hashlib.sha256(f"dcp-a2a-r2 tests nonce: {pair.agent_id} {label}".encode()).hexdigest()
    rpr = {
        "dcp_version": "2.0",
        "human_id": pair.human_id,
        "session_nonce": nonce,
        "legal_name": f"{pair.human_id} operations",
        "entity_type": "organization",
        "jurisdiction": "US-CA",
        "liability_mode": "owner_responsible",
        "override_rights": True,
        "issued_at": KEYS_CREATED_ISO,
        "expires_at": None,
        "contact": None,
        "binding_keys": key_entries(principal_keys, None),
    }
    passport = {
        "dcp_version": "2.0",
        "agent_id": pair.agent_id,
        "session_nonce": nonce,
        "keys": [*key_entries(agent_keys, AGENT_KEYS_EXPIRE_ISO), *(extra_agent_keys or [])],
        "principal_binding_reference": pair.human_id,
        "capabilities": capabilities if capabilities is not None else ["api_call", "crm"],
        "risk_tier": "medium",
        "created_at": KEYS_CREATED_ISO,
        "status": "active",
    }
    intent = {
        "dcp_version": "2.0",
        "intent_id": f"intent:{pair.agent_id}",
        "session_nonce": nonce,
        "agent_id": pair.agent_id,
        "human_id": pair.human_id,
        "timestamp": _at(issued, 1),
        "action_type": "api_call",
        "target": {"channel": "api", "domain": "a2a.example.com"},
        "data_classes": ["none"],
        "estimated_impact": "low",
        "requires_consent": False,
    }
    policy_decision = {
        "dcp_version": "2.0",
        "intent_id": intent["intent_id"],
        "session_nonce": nonce,
        "decision": "approve",
        "risk_score": 100,
        "reasons": ["A2A session"],
        "required_confirmation": None,
        "applied_policy_hash": _sha256_of({"policy": pair.human_id}),
        "timestamp": _at(issued, 2),
    }
    audit = {
        "dcp_version": "2.0",
        "audit_id": f"audit:{pair.agent_id}",
        "session_nonce": nonce,
        "prev_hash": "GENESIS",
        "hash_alg": "sha256",
        "timestamp": _at(issued, 3),
        "agent_id": pair.agent_id,
        "human_id": pair.human_id,
        "intent_id": intent["intent_id"],
        "intent_hash": _sha256_of(intent),
        "policy_decision": "approved",
        "outcome": "api_called",
        "evidence": {"tool": "a2a", "result_ref": None, "evidence_hash": None},
        "pq_checkpoint_ref": None,
    }
    bundle = (
        BundleBuilderV2(nonce)
        .responsible_principal_record(
            await _sign_artifact(registry, rpr, DCP_CONTEXTS["ResponsiblePrincipal"], principal_keys)
        )
        .agent_passport(await _sign_artifact(registry, passport, DCP_CONTEXTS["AgentPassport"], agent_keys))
        .intent(await _sign_artifact(registry, intent, DCP_CONTEXTS["Intent"], agent_keys))
        .policy_decision(await _sign_artifact(registry, policy_decision, DCP_CONTEXTS["PolicyDecision"], agent_keys))
        .add_audit_entries([audit])
        .build()
    )
    bundle["manifest"]["session_issued_at"] = issued
    bundle["manifest"]["session_expires_at"] = expires
    if intended_verifier is not None:
        bundle["manifest"]["intended_verifier"] = intended_verifier
    signed = await sign_bundle_v2(
        bundle, registry, "organization", pair.human_id, principal_keys.classical, principal_keys.pq
    )
    signed["signature"]["created_at"] = issued  # unsigned; fixed so the bundle is reproducible
    return signed


def trusted_principal(human_id: str, keys: KeyPair) -> dict[str, Any]:
    return {
        "human_id": human_id,
        "keys": [
            {"kid": k.kid, "alg": k.alg, "public_key_b64": k.public_key_b64, "status": "active"}
            for k in (keys.classical, keys.pq)
        ],
    }


def trust_set(*principals: dict[str, Any]) -> dict[str, Any]:
    return {"trust_set_version": "a2a-r2-tests-1", "principals": list(principals)}


class SnapshotSource:
    """A snapshot answering every subject asked for: not_revoked unless listed; None when unavailable."""

    def __init__(
        self,
        checked_at: str = SNAPSHOT_ISO,
        revoked_kids: tuple[str, ...] = (),
        revoked_agents: tuple[str, ...] = (),
        unavailable: bool = False,
    ) -> None:
        self.checked_at = checked_at
        self.revoked_kids = set(revoked_kids)
        self.revoked_agents = set(revoked_agents)
        self.unavailable = unavailable
        self.calls: list[dict[str, list[str]]] = []

    def __call__(self, subjects: dict[str, list[str]]) -> Any:
        self.calls.append(subjects)
        if self.unavailable:
            return None
        return {
            "checked_at": self.checked_at,
            "agents": {a: "revoked" if a in self.revoked_agents else "not_revoked" for a in subjects["agent_ids"]},
            "keys": {k: "revoked" if k in self.revoked_kids else "not_revoked" for k in subjects["kids"]},
        }


def local_identity(pair: R2Pair, signed_bundle: dict[str, Any], keys: KeyPair) -> R2LocalIdentity:
    return R2LocalIdentity(
        agent_id=pair.agent_id,
        human_id=pair.human_id,
        signed_bundle=signed_bundle,
        classical_key=R2KeyMaterial(keys.classical.kid, keys.classical.secret_key_b64, keys.classical.public_key_b64),
        pq_key=R2KeyMaterial(keys.pq.kid, keys.pq.secret_key_b64, keys.pq.public_key_b64),
    )


@dataclass(frozen=True)
class Cast:
    registry: AlgorithmRegistry
    responder_principal: KeyPair
    initiator_principal: KeyPair
    responder_agent: KeyPair
    initiator_agent: KeyPair
    responder_bundle: dict[str, Any]
    initiator_bundle: dict[str, Any]
    responder_local: R2LocalIdentity
    initiator_local: R2LocalIdentity
    trust: dict[str, Any]


async def _build_cast() -> Cast:
    registry = make_registry()
    rp, ip, ra, ia = new_pair(), new_pair(), new_pair(), new_pair()
    rb = await build_bundle(registry, RESPONDER, rp, ra)
    ib = await build_bundle(registry, INITIATOR, ip, ia)
    return Cast(
        registry=registry,
        responder_principal=rp,
        initiator_principal=ip,
        responder_agent=ra,
        initiator_agent=ia,
        responder_bundle=rb,
        initiator_bundle=ib,
        responder_local=local_identity(RESPONDER, rb, ra),
        initiator_local=local_identity(INITIATOR, ib, ia),
        trust=trust_set(trusted_principal(RESPONDER.human_id, rp), trusted_principal(INITIATOR.human_id, ip)),
    )


@functools.lru_cache(maxsize=1)
def cast() -> Cast:
    """The cast, built once (outside any running event loop)."""
    return asyncio.run(_build_cast())


class Clock:
    """A clock the tests move, in milliseconds."""

    def __init__(self, now: int = NOW) -> None:
        self.now = now

    def __call__(self) -> int:
        return self.now


def policy(c: Cast, *, trust: Any = None, revocation: Any = None, clock: Any = None, **extra: Any) -> R2PeerPolicy:
    return R2PeerPolicy(
        trust=trust if trust is not None else c.trust,
        revocation=revocation if revocation is not None else SnapshotSource(),
        now=clock if clock is not None else (lambda: NOW),
        **extra,
    )


def initiator_of(c: Cast, *, local: R2LocalIdentity | None = None, expected: R2Pair = RESPONDER, min_tier: str = "elevated",
                 requested: tuple[str, ...] = ("api_call", "negotiate"), **policy_options: Any):
    return create_r2_initiator(
        registry=c.registry,
        local=local or c.initiator_local,
        expected_peer=expected,
        policy=policy(c, **policy_options),
        min_tier=min_tier,
        requested_capabilities=list(requested),
    )


def responder_of(c: Cast, *, local: R2LocalIdentity | None = None, min_tier: str = "standard", accept_peer: Any = None,
                 accept_capabilities: Any = None, **policy_options: Any):
    loc = local or c.responder_local
    return create_r2_responder(
        registry=c.registry,
        locals={loc.agent_id: loc},
        policy=policy(c, **policy_options),
        min_tier=min_tier,
        accept_peer=accept_peer,
        accept_capabilities=accept_capabilities,
    )


async def run_handshake(initiator: Any, responder: Any):
    """A whole handshake: (initiator session, responder session)."""
    welcome = await responder.on_hello(initiator.hello())
    assert welcome.kind == "welcome", welcome.code
    confirm = await initiator.on_welcome(welcome.data)
    result = await responder.on_confirm(confirm)
    assert result.kind == "established", result.code
    return initiator.on_established(result.data), result.session
