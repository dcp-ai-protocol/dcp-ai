"""
DCP v2.0 Bundle Builder and Signer — Python port of the TypeScript SDK's
bundle/builder-v2.ts and bundle/signer-v2.ts.

The manifest cryptographically binds all artifact hashes. The bundle-level
composite signature covers canonical(manifest) only, under the
"DCP-AI.v2.Bundle" context, not the entire bundle.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Final

from dcp_ai.v2.canonicalize import canonicalize_v2
from dcp_ai.v2.composite_ops import CompositeKeyInfo, classical_only_sign, composite_sign
from dcp_ai.v2.crypto_registry import AlgorithmRegistry
from dcp_ai.v2.domain_separation import DCP_CONTEXTS
from dcp_ai.v2.dual_hash import dual_hash_canonical, dual_merkle_root
from dcp_ai.v2.pq_checkpoint import audit_events_merkle_root
from dcp_ai.v2.security_tier import compute_security_tier
from dcp_ai.v2.session_nonce import _DEFAULT_SESSION_DURATIONS, verify_session_binding
from dcp_ai.v2.signed_payload import prepare_payload


class BundleBuilderV2:
    """Fluent builder for V2 Citizenship Bundles.

    Takes SignedPayload dicts ({payload, payload_hash, composite_sig}) and audit
    event dicts; build() returns the bundle dict with its computed manifest.
    """

    def __init__(self, session_nonce: str) -> None:
        self._session_nonce = session_nonce
        self._rpr: dict[str, Any] | None = None
        self._passport: dict[str, Any] | None = None
        self._intent: dict[str, Any] | None = None
        self._policy: dict[str, Any] | None = None
        self._audit_entries: list[dict[str, Any]] = []
        self._pq_checkpoints: list[dict[str, Any]] = []
        self._dual_hash = False

    def responsible_principal_record(self, rpr: dict[str, Any]) -> BundleBuilderV2:
        self._rpr = rpr
        return self

    def agent_passport(self, passport: dict[str, Any]) -> BundleBuilderV2:
        self._passport = passport
        return self

    def intent(self, intent: dict[str, Any]) -> BundleBuilderV2:
        self._intent = intent
        return self

    def policy_decision(self, policy: dict[str, Any]) -> BundleBuilderV2:
        self._policy = policy
        return self

    def add_audit_entry(self, entry: dict[str, Any]) -> BundleBuilderV2:
        self._audit_entries.append(entry)
        return self

    def add_audit_entries(self, entries: list[dict[str, Any]]) -> BundleBuilderV2:
        self._audit_entries.extend(entries)
        return self

    def add_pq_checkpoint(self, checkpoint: dict[str, Any]) -> BundleBuilderV2:
        self._pq_checkpoints.append(checkpoint)
        return self

    def add_pq_checkpoints(self, checkpoints: list[dict[str, Any]]) -> BundleBuilderV2:
        self._pq_checkpoints.extend(checkpoints)
        return self

    def enable_dual_hash(self) -> BundleBuilderV2:
        self._dual_hash = True
        return self

    def build(self) -> dict[str, Any]:
        """Build the bundle with its manifest.

        Raises ValueError if an artifact is missing or the session nonces disagree.
        """
        if self._rpr is None:
            raise ValueError("Missing responsible_principal_record")
        if self._passport is None:
            raise ValueError("Missing agent_passport")
        if self._intent is None:
            raise ValueError("Missing intent")
        if self._policy is None:
            raise ValueError("Missing policy_decision")
        if not self._audit_entries:
            raise ValueError("At least one audit entry is required")

        artifacts = [
            self._rpr["payload"],
            self._passport["payload"],
            self._intent["payload"],
            self._policy["payload"],
            *self._audit_entries,
            *self._pq_checkpoints,
        ]
        binding = verify_session_binding(artifacts)
        if not binding["valid"]:
            raise ValueError(f"Session nonce validation failed: {binding['error']}")
        if binding["nonce"] != self._session_nonce:
            raise ValueError(
                f"Session nonce mismatch: builder={self._session_nonce}, artifacts={binding['nonce']}"
            )

        manifest: dict[str, Any] = {
            "session_nonce": self._session_nonce,
            "rpr_hash": prepare_payload(self._rpr["payload"])[1],
            "passport_hash": prepare_payload(self._passport["payload"])[1],
            "intent_hash": prepare_payload(self._intent["payload"])[1],
            "policy_hash": prepare_payload(self._policy["payload"])[1],
            "audit_merkle_root": f"sha256:{audit_events_merkle_root(self._audit_entries)}",
            "audit_count": len(self._audit_entries),
            "canonicalization_profile": "dcp-jcs-v1",
        }
        if self._dual_hash:
            leaves = [dual_hash_canonical(canonicalize_v2(e)) for e in self._audit_entries]
            manifest["audit_merkle_root_secondary"] = f"sha3-256:{dual_merkle_root(leaves)['sha3_256']}"
        if self._pq_checkpoints:
            manifest["pq_checkpoints"] = [c["checkpoint_id"] for c in self._pq_checkpoints]

        bundle: dict[str, Any] = {
            "dcp_bundle_version": "2.0",
            "manifest": manifest,
            "responsible_principal_record": self._rpr,
            "agent_passport": self._passport,
            "intent": self._intent,
            "policy_decision": self._policy,
            "audit_entries": list(self._audit_entries),
        }
        if self._pq_checkpoints:
            bundle["pq_checkpoints"] = list(self._pq_checkpoints)
        return bundle


def _iso(moment: datetime) -> str:
    """UTC timestamp shaped like JavaScript's Date.toISOString()."""
    return moment.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _now_iso() -> str:
    return _iso(datetime.now(timezone.utc))


class _TierDefault:
    """The type of the default of ``session_expires_at``: the security tier's expiry."""

    def __repr__(self) -> str:
        return "<the security tier's default expiry>"


_TIER_DEFAULT: Final = _TierDefault()


def _payload(bundle: dict[str, Any], artifact: str) -> Any:
    signed = bundle.get(artifact)
    payload = signed.get("payload") if isinstance(signed, dict) else None
    return payload if payload is not None else {}


def _set_session_window(bundle: dict[str, Any], session_expires_at: str | None | _TierDefault) -> None:
    """The session window written into the manifest before it is signed.

    A non-empty string replaces the manifest's expiry. The default (or an empty
    string) gives a manifest without one the signing time plus the default duration
    of the security tier the verifier computes from the intent and the policy
    decision (a missing artifact counts as an empty one, which fails closed to
    elevated). None adds nothing. A manifest with an expiry then gets the signed
    session start a verifier's maximum session duration is measured from
    (spec/VERIFICATION.md V2-4), unless it has one. An empty (or None) session field
    in the manifest counts as absent and is removed, as in Go. Any other type of
    ``session_expires_at`` is a TypeError, not the default.
    """
    if not (session_expires_at is None or session_expires_at is _TIER_DEFAULT or isinstance(session_expires_at, str)):
        raise TypeError(
            f"session_expires_at must be an RFC 3339 string or None, not {type(session_expires_at).__name__}"
        )
    now = datetime.now(timezone.utc)
    manifest = bundle["manifest"]
    for field in ("session_expires_at", "session_issued_at"):
        if field in manifest and manifest[field] in ("", None):
            del manifest[field]
    if isinstance(session_expires_at, str) and session_expires_at:
        manifest["session_expires_at"] = session_expires_at
    elif session_expires_at is not None and not manifest.get("session_expires_at"):
        tier = compute_security_tier(_payload(bundle, "intent"), _payload(bundle, "policy_decision"))
        manifest["session_expires_at"] = _iso(now + timedelta(seconds=_DEFAULT_SESSION_DURATIONS[tier]))
    if manifest.get("session_expires_at") and manifest.get("session_issued_at") is None:
        manifest["session_issued_at"] = _iso(now)


def _require_principal_signer(bundle: dict[str, Any], signer_id: str) -> None:
    """The bundle signer is the responsible principal (spec/VERIFICATION.md V2-6):
    a verifier rejects a signer.id other than the RPR's human_id."""
    rpr = bundle.get("responsible_principal_record") or {}
    human_id = (rpr.get("payload") or {}).get("human_id") if isinstance(rpr, dict) else None
    if signer_id != human_id:
        raise ValueError(
            f"signer_id {signer_id} is not the RPR human_id {human_id}: the bundle signer is the responsible principal"
        )


async def sign_bundle_v2(
    bundle: dict[str, Any],
    registry: AlgorithmRegistry,
    signer_type: str,
    signer_id: str,
    classical_key: CompositeKeyInfo,
    pq_key: CompositeKeyInfo,
    *,
    dual_hash: bool = False,
    session_expires_at: str | None | _TierDefault = _TIER_DEFAULT,
    intended_verifier: str | None = None,
) -> dict[str, Any]:
    """Composite-sign the manifest of a V2 bundle. Returns {"bundle", "signature"}.

    The session window and intended_verifier are written into the manifest before
    signing, as in the TypeScript signBundleV2. By default the session expires: a
    manifest without session_expires_at gets the signing time plus the default
    duration of the bundle's security tier, the tier a verifier computes from the
    intent and the policy decision (routine 86400 s, standard 14400 s, elevated
    3600 s, maximum 900 s); a manifest that has one keeps it. A string
    session_expires_at sets that expiry; session_expires_at=None signs without a
    default one (the manifest keeps what it has). A manifest with session_expires_at
    also gets session_issued_at (now) unless it already has one.
    """
    _require_principal_signer(bundle, signer_id)
    _set_session_window(bundle, session_expires_at)
    if intended_verifier:
        bundle["manifest"]["intended_verifier"] = intended_verifier

    manifest_bytes, manifest_hash = prepare_payload(bundle["manifest"])
    composite = await composite_sign(
        registry, DCP_CONTEXTS["Bundle"], manifest_bytes, classical_key, pq_key
    )
    return {
        "bundle": bundle,
        "signature": {
            "hash_alg": "sha256+sha3-256" if dual_hash else "sha256",
            "created_at": _now_iso(),
            "signer": {"type": signer_type, "id": signer_id, "kids": [classical_key.kid, pq_key.kid]},
            "manifest_hash": manifest_hash,
            "composite_sig": composite,
        },
    }


async def sign_bundle_v2_classical_only(
    bundle: dict[str, Any],
    registry: AlgorithmRegistry,
    signer_type: str,
    signer_id: str,
    key: CompositeKeyInfo,
    *,
    session_expires_at: str | None | _TierDefault = _TIER_DEFAULT,
) -> dict[str, Any]:
    """Sign a V2 bundle with a classical-only composite signature (transition mode).

    The session window is set as in sign_bundle_v2: by default the security tier's
    expiry; a string session_expires_at, that expiry; session_expires_at=None, none.
    A manifest with session_expires_at gets session_issued_at (now) unless it already has one.
    """
    _require_principal_signer(bundle, signer_id)
    _set_session_window(bundle, session_expires_at)
    manifest_bytes, manifest_hash = prepare_payload(bundle["manifest"])
    composite = await classical_only_sign(registry, DCP_CONTEXTS["Bundle"], manifest_bytes, key)
    return {
        "bundle": bundle,
        "signature": {
            "hash_alg": "sha256",
            "created_at": _now_iso(),
            "signer": {"type": signer_type, "id": signer_id, "kids": [key.kid]},
            "manifest_hash": manifest_hash,
            "composite_sig": composite,
        },
    }
