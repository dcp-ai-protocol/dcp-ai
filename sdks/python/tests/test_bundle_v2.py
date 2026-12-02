"""
DCP v2.0 bundle build / sign / verify — Python port of the TypeScript SDK's
builder-v2.ts, signer-v2.ts and verify-v2.ts, checked against a bundle built
by the TypeScript SDK (tests/interop/v2/cross_sdk_vectors.json).
"""

from __future__ import annotations

import asyncio
import base64
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator
from pydantic import ValidationError
from referencing import Registry, Resource

from dcp_ai.v2 import (
    DCP_CONTEXTS,
    DEFAULT_VERIFIER_POLICY,
    PQ_ONLY_VERIFIER_POLICY,
    BundleBuilderV2,
    BundleManifest,
    VerifierPolicy,
    canonicalize_v2,
    classical_only_sign,
    create_pq_checkpoint,
    generate_session_nonce,
    prepare_payload,
    sign_bundle_v2,
    sign_bundle_v2_classical_only,
    verify_signed_bundle_v2,
)
from tests.generate_cross_sdk_vectors import build_signed_bundle, composite_keys, make_registry, sign_payload

REPO_ROOT = Path(__file__).resolve().parents[3]
CROSS_SDK_PATH = REPO_ROOT / "tests" / "interop" / "v2" / "cross_sdk_vectors.json"
SCHEMAS_V2 = REPO_ROOT / "schemas" / "v2"

HYBRID_REQUIRED = {
    **DEFAULT_VERIFIER_POLICY,
    "default_mode": "hybrid_required",
    "risk_overrides": {"low": "hybrid_required", "medium": "hybrid_required", "high": "hybrid_required"},
}


@pytest.fixture(scope="module")
def registry():
    return make_registry()


@pytest.fixture(scope="module")
def agent_keys():
    return asyncio.run(composite_keys())


@pytest.fixture(scope="module")
def principal_keys():
    return asyncio.run(composite_keys())


@pytest.fixture
def signed(registry, agent_keys, principal_keys):
    """A valid signed bundle; passport risk_tier "high" resolves to hybrid_required."""
    return asyncio.run(build_signed_bundle(registry, agent_keys, principal_keys))


@pytest.fixture
def signed_medium(registry, agent_keys, principal_keys):
    """Risk tier "medium" resolves to hybrid_preferred under the default policy."""
    return asyncio.run(build_signed_bundle(registry, agent_keys, principal_keys, risk_tier="medium"))


@pytest.fixture
def classical_low(registry, agent_keys, principal_keys):
    """Risk tier "low" and a classical-only bundle signature (the artifacts stay hybrid)."""
    bundle = asyncio.run(build_signed_bundle(registry, agent_keys, principal_keys, risk_tier="low"))["bundle"]
    return asyncio.run(
        sign_bundle_v2_classical_only(bundle, registry, "human", "human-cross-sdk", principal_keys[0])
    )


def iso(t: datetime) -> str:
    return t.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def flip_first_byte(sig_b64: str) -> str:
    raw = bytearray(base64.b64decode(sig_b64))
    raw[0] ^= 0xFF
    return base64.b64encode(bytes(raw)).decode("ascii")


def rebuild(bundle: dict) -> dict:
    """Recompute the manifest from the bundle's own artifacts."""
    return (
        BundleBuilderV2(bundle["manifest"]["session_nonce"])
        .responsible_principal_record(bundle["responsible_principal_record"])
        .agent_passport(bundle["agent_passport"])
        .intent(bundle["intent"])
        .policy_decision(bundle["policy_decision"])
        .add_audit_entries(bundle["audit_entries"])
        .add_pq_checkpoints(bundle.get("pq_checkpoints") or [])
        .enable_dual_hash()
        .build()
    )


async def resign(registry, signed: dict, principal_keys, **kwargs) -> dict:
    return await sign_bundle_v2(
        rebuild(signed["bundle"]), registry, "human", "human-cross-sdk", *principal_keys, dual_hash=True, **kwargs
    )


def assert_error(result: dict, prefix: str) -> None:
    assert result["verified"] is False
    assert any(e.startswith(prefix) or prefix in e for e in result["errors"]), result["errors"]


# ---------------------------------------------------------------------------
# Build + sign + verify round trip
# ---------------------------------------------------------------------------


class TestRoundTrip:
    @pytest.mark.asyncio
    async def test_verifies_under_default_policy(self, registry, signed):
        result = await verify_signed_bundle_v2(signed, registry)
        assert result["errors"] == []
        assert result["verified"] is True
        details = result["details"]
        assert details["verification_mode"] == "hybrid_required"
        assert details["session_nonce"] == signed["bundle"]["manifest"]["session_nonce"]
        for flag in ("manifest_valid", "signature_valid", "policy_satisfied", "hash_chain_valid"):
            assert details[flag] is True, flag

    def test_manifest_and_signature_shape(self, signed):
        bundle, signature = signed["bundle"], signed["signature"]
        manifest = bundle["manifest"]
        assert bundle["dcp_bundle_version"] == "2.0"
        assert manifest["canonicalization_profile"] == "dcp-jcs-v1"
        assert manifest["audit_count"] == 3
        assert manifest["audit_merkle_root"].startswith("sha256:")
        assert manifest["audit_merkle_root_secondary"].startswith("sha3-256:")
        assert manifest["intent_hash"] == bundle["intent"]["payload_hash"]
        assert signature["manifest_hash"] == prepare_payload(manifest)[1]
        assert signature["hash_alg"] == "sha256+sha3-256"
        assert signature["composite_sig"]["binding"] == "pq_over_classical"
        assert signature["created_at"].endswith("Z")
        json.dumps(signed)  # plain JSON all the way down

    @pytest.mark.parametrize("producer", ["python", "typescript"])
    def test_matches_v2_json_schema(self, producer, signed, ts_signed):
        schemas = [json.loads(p.read_text()) for p in SCHEMAS_V2.glob("*.schema.json")]
        refs = Registry().with_resources((s["$id"], Resource.from_contents(s)) for s in schemas)
        schema = next(s for s in schemas if s["$id"].endswith("/signed_bundle.schema.json"))
        validator = Draft202012Validator(schema, registry=refs)
        bundle = signed if producer == "python" else ts_signed
        assert [e.message for e in validator.iter_errors(bundle)] == []
        assert BundleManifest.model_validate(bundle["bundle"]["manifest"])

    @pytest.mark.asyncio
    async def test_pq_only_policy(self, registry, signed):
        result = await verify_signed_bundle_v2(signed, registry, PQ_ONLY_VERIFIER_POLICY)
        assert result["verified"] is True, result["errors"]
        assert result["details"]["verification_mode"] == "pq_only"

    @pytest.mark.asyncio
    async def test_accepts_verifier_policy_model(self, registry, signed):
        result = await verify_signed_bundle_v2(signed, registry, VerifierPolicy())
        assert result["verified"] is True, result["errors"]


# ---------------------------------------------------------------------------
# Cross-SDK: bundle built and signed by the TypeScript SDK
# ---------------------------------------------------------------------------


@pytest.fixture(scope="module")
def ts_signed():
    with open(CROSS_SDK_PATH) as f:
        return json.load(f)["typescript"]["signed_bundle_v2"]


class TestTypeScriptBundle:
    @pytest.mark.asyncio
    async def test_verifies(self, registry, ts_signed):
        result = await verify_signed_bundle_v2(ts_signed, registry)
        assert result["errors"] == []
        assert result["verified"] is True
        assert result["details"]["verification_mode"] == "hybrid_required"

    def test_builder_recomputes_manifest_byte_for_byte(self, ts_signed):
        manifest = ts_signed["bundle"]["manifest"]
        assert canonicalize_v2(rebuild(ts_signed["bundle"])["manifest"]) == canonicalize_v2(manifest)
        assert ts_signed["signature"]["manifest_hash"] == prepare_payload(manifest)[1]

    @pytest.mark.asyncio
    async def test_tampered_typescript_bundle_fails(self, registry, ts_signed):
        tampered = json.loads(json.dumps(ts_signed))
        tampered["signature"]["composite_sig"]["pq"]["sig_b64"] = flip_first_byte(
            tampered["signature"]["composite_sig"]["pq"]["sig_b64"]
        )
        assert_error(await verify_signed_bundle_v2(tampered, registry), "PQ signature invalid")


# ---------------------------------------------------------------------------
# Negative cases (mirroring the TypeScript v2 suite)
# ---------------------------------------------------------------------------


class TestIntegrity:
    @pytest.mark.asyncio
    async def test_tampered_payload(self, registry, signed):
        signed["bundle"]["intent"]["payload"]["action_type"] = "initiate_payment"
        assert_error(await verify_signed_bundle_v2(signed, registry), "intent: payload_hash mismatch")

    @pytest.mark.asyncio
    async def test_tampered_manifest(self, registry, signed):
        signed["bundle"]["manifest"]["audit_count"] = 2
        assert_error(await verify_signed_bundle_v2(signed, registry), "Manifest audit_count=2")

    @pytest.mark.asyncio
    async def test_manifest_nonce_mismatch(self, registry, signed):
        signed["bundle"]["manifest"]["session_nonce"] = generate_session_nonce()
        assert_error(await verify_signed_bundle_v2(signed, registry), "Session nonce in manifest")

    @pytest.mark.asyncio
    async def test_unknown_canonicalization_profile(self, registry, signed):
        signed["bundle"]["manifest"]["canonicalization_profile"] = "dcp-jcs-v2"
        # V2-2 (const dcp-jcs-v1) refuses it before the profile check, which no input reaches on this path any more.
        result = await verify_signed_bundle_v2(signed, registry)
        assert result["verified"] is False
        assert result["errors"] == ["schema: /bundle/manifest/canonicalization_profile const"]

    @pytest.mark.asyncio
    async def test_broken_prev_hash_chain(self, registry, signed, principal_keys):
        entries = signed["bundle"]["audit_entries"]
        entries[0], entries[1] = entries[1], entries[0]
        result = await verify_signed_bundle_v2(await resign(registry, signed, principal_keys), registry)
        assert_error(result, "prev_hash chain break at entry[0]")

    @pytest.mark.asyncio
    @pytest.mark.parametrize(
        ("field", "value", "error"),
        [("status", "revoked", "is revoked"), ("expires_at", "2020-01-01T00:00:00Z", "has expired")],
    )
    async def test_invalid_passport_key(self, registry, signed, agent_keys, principal_keys, field, value, error):
        passport = signed["bundle"]["agent_passport"]["payload"]
        passport["keys"][0][field] = value
        signed["bundle"]["agent_passport"] = await sign_payload(
            registry, passport, DCP_CONTEXTS["AgentPassport"], agent_keys
        )
        result = await verify_signed_bundle_v2(await resign(registry, signed, principal_keys), registry)
        assert_error(result, error)

    @pytest.mark.asyncio
    @pytest.mark.parametrize(
        ("created_at", "warned", "schema_error"),
        [
            ("2020-01-01T00:00:00Z", True, None),
            ("2026-10-21t00:00:00z", False, None),  # lowercase separators
            ("2016-12-31T23:59:60Z", False, None),  # a leap second
            ("2020-01-01 00:00:00Z", False, None),  # a space separator: schema-valid, unreadable by the parser
            # V2-2: key_entry.created_at is a required date-time, so these two no longer verify (acceptance change).
            ("not a time", None, "schema: /bundle/agent_passport/payload/keys/0/created_at format"),
            (None, None, "schema: /bundle/agent_passport/payload/keys/0 required created_at"),  # absent
        ],
    )
    async def test_key_created_at_is_advisory(self, registry, signed, agent_keys, principal_keys, created_at, warned, schema_error):
        """The key-age warning reads created_at with the strict RFC 3339 parser; a schema-valid value it
        cannot read gives no warning and never fails the bundle."""
        passport = signed["bundle"]["agent_passport"]["payload"]
        if created_at is None:
            del passport["keys"][0]["created_at"]
        else:
            passport["keys"][0]["created_at"] = created_at
        signed["bundle"]["agent_passport"] = await sign_payload(
            registry, passport, DCP_CONTEXTS["AgentPassport"], agent_keys
        )
        result = await verify_signed_bundle_v2(await resign(registry, signed, principal_keys), registry)
        if schema_error:
            assert result["verified"] is False
            assert result["errors"] == [schema_error]
            return
        assert result["verified"] is True, result["errors"]
        assert any("exceeds max age" in w for w in result["warnings"]) is warned, result["warnings"]

    @pytest.mark.asyncio
    async def test_pq_checkpoints_bound_to_manifest(self, registry, signed, agent_keys, principal_keys):
        """V2-12: the bundle carries exactly the listed checkpoints, each signed by the agent."""
        bundle = signed["bundle"]
        nonce = bundle["manifest"]["session_nonce"]
        checkpoint = await create_pq_checkpoint(registry, bundle["audit_entries"], nonce, *agent_keys)
        bundle["pq_checkpoints"] = [checkpoint]
        with_checkpoint = await resign(registry, signed, principal_keys)
        for policy in (None, PQ_ONLY_VERIFIER_POLICY):
            result = await verify_signed_bundle_v2(with_checkpoint, registry, policy)
            assert result["verified"] is True, result["errors"]
            assert result["details"]["pq_checkpoints_valid"] is True

        checkpoints = with_checkpoint["bundle"]["pq_checkpoints"]
        checkpoints.append({**checkpoint, "checkpoint_id": "ckpt-injected"})
        assert_error(await verify_signed_bundle_v2(with_checkpoint, registry), "ckpt-injected is not listed in the manifest")
        checkpoints.clear()
        assert_error(await verify_signed_bundle_v2(with_checkpoint, registry), "which the bundle does not carry")

    @pytest.mark.asyncio
    async def test_pq_checkpoint_contents_are_verified(self, registry, signed, agent_keys, principal_keys):
        """V2-12: a listed checkpoint without a matching range, root and agent signature fails."""
        bundle = signed["bundle"]
        nonce = bundle["manifest"]["session_nonce"]
        entries = bundle["audit_entries"]
        unsigned = {"checkpoint_id": "ckpt-1", "session_nonce": nonce}
        by_principal = await create_pq_checkpoint(registry, entries, nonce, *principal_keys)
        wrong_count = await create_pq_checkpoint(registry, entries[:2], nonce, *agent_keys)
        wrong_count["event_range"]["count"] = 3
        cases = [
            (by_principal, "not found in passport keys"),
            (wrong_count, "event_range does not match the audit entries"),
        ]
        for checkpoint, error in cases:
            bundle["pq_checkpoints"] = [checkpoint]
            result = await verify_signed_bundle_v2(await resign(registry, signed, principal_keys), registry)
            assert_error(result, f"pq_checkpoints[{checkpoint['checkpoint_id']}]: ")
            assert_error(result, error)
        # A checkpoint without its range, root and signature now fails V2-2 (required members) before V2-12.
        bundle["pq_checkpoints"] = [unsigned]
        result = await verify_signed_bundle_v2(await resign(registry, signed, principal_keys), registry)
        assert result["verified"] is False
        assert sorted(result["errors"]) == [
            "schema: /bundle/pq_checkpoints/0 required composite_sig",
            "schema: /bundle/pq_checkpoints/0 required event_range",
            "schema: /bundle/pq_checkpoints/0 required merkle_root",
        ]

    @pytest.mark.asyncio
    async def test_malformed_input_fails_without_raising(self, registry):
        # V2-2 now rejects them as results (required members), before the code that used to raise and report
        # "Malformed signed bundle"; nothing raises.
        result = await verify_signed_bundle_v2({}, registry)
        assert result["verified"] is False
        assert result["errors"] == ["schema: / required bundle", "schema: / required signature"]
        result = await verify_signed_bundle_v2({"bundle": {"dcp_bundle_version": "2.0"}, "signature": {}}, registry)
        assert result["verified"] is False
        assert result["errors"] and all(e.startswith("schema: ") for e in result["errors"]), result["errors"]


class TestSignatures:
    """VERIFICATION.md V2-7 (present PQ signatures must verify) and V2-8 (per-artifact signatures)."""

    @pytest.mark.asyncio
    async def test_invalid_bundle_pq_sig_rejected_under_hybrid_preferred(self, registry, signed_medium):
        sig = signed_medium["signature"]["composite_sig"]
        sig["pq"]["sig_b64"] = flip_first_byte(sig["pq"]["sig_b64"])
        result = await verify_signed_bundle_v2(signed_medium, registry)
        assert result["details"]["verification_mode"] == "hybrid_preferred"
        assert_error(result, "PQ signature invalid")

    @pytest.mark.asyncio
    async def test_unsigned_artifact_is_named(self, registry, signed_medium):
        # Without any composite_sig the error names the artifact. V2-2 (composite_sig is required in the envelope and
        # in the signature) now names it, before the V2-8 branch, which no input reaches any more.
        del signed_medium["bundle"]["intent"]["composite_sig"]
        result = await verify_signed_bundle_v2(signed_medium, registry)
        assert result["verified"] is False
        assert result["errors"] == ["schema: /bundle/intent required composite_sig"]
        del signed_medium["signature"]["composite_sig"]
        result = await verify_signed_bundle_v2(signed_medium, registry)
        assert sorted(result["errors"]) == ["schema: /bundle/intent required composite_sig", "schema: /signature required composite_sig"]

    @pytest.mark.asyncio
    async def test_invalid_artifact_pq_sig_rejected_under_hybrid_preferred(self, registry, signed_medium):
        sig = signed_medium["bundle"]["agent_passport"]["composite_sig"]
        sig["pq"]["sig_b64"] = flip_first_byte(sig["pq"]["sig_b64"])
        assert_error(await verify_signed_bundle_v2(signed_medium, registry), "agent_passport: PQ")

    @pytest.mark.asyncio
    @pytest.mark.parametrize(
        ("name", "context", "signer"),
        [
            ("responsible_principal_record", "ResponsiblePrincipal", "agent"),  # must be the principal
            ("intent", "Intent", "principal"),  # must be the agent
            ("policy_decision", "Intent", "agent"),  # wrong context tag
        ],
    )
    async def test_artifact_signed_by_wrong_key_or_context(
        self, registry, signed, agent_keys, principal_keys, name, context, signer
    ):
        keys = agent_keys if signer == "agent" else principal_keys
        payload = signed["bundle"][name]["payload"]
        signed["bundle"][name] = await sign_payload(registry, payload, DCP_CONTEXTS[context], keys)
        assert_error(await verify_signed_bundle_v2(signed, registry), f"{name}:")

    @pytest.mark.asyncio
    @pytest.mark.parametrize(("slot", "key", "message"), [("classical", 1, "is ml-dsa-65, not ed25519"), ("pq", 0, "is ed25519, not ml-dsa-65")])
    async def test_signer_key_alg_must_match_its_slot(self, registry, signed, agent_keys, slot, key, message):
        """V2-6: a slot that names, by kid, a key of another algorithm is rejected in every mode."""
        signed["bundle"]["intent"]["composite_sig"][slot]["kid"] = agent_keys[key].kid
        for policy in (None, PQ_ONLY_VERIFIER_POLICY):
            assert_error(await verify_signed_bundle_v2(signed, registry, policy), message)

    @pytest.mark.asyncio
    async def test_absent_artifact_pq_sig_only_tolerated_by_hybrid_preferred(self, registry, signed_medium, agent_keys):
        intent = signed_medium["bundle"]["intent"]
        canonical_bytes, _ = prepare_payload(intent["payload"])
        intent["composite_sig"] = await classical_only_sign(
            registry, DCP_CONTEXTS["Intent"], canonical_bytes, agent_keys[0]
        )
        preferred = await verify_signed_bundle_v2(signed_medium, registry)
        assert preferred["verified"] is True, preferred["errors"]
        assert any(w.startswith("intent: PQ signature missing") for w in preferred["warnings"])
        assert_error(await verify_signed_bundle_v2(signed_medium, registry, HYBRID_REQUIRED), "intent:")

    @pytest.mark.asyncio
    async def test_classical_only_bundle_signature(self, registry, signed_medium, principal_keys):
        reclassical = await sign_bundle_v2_classical_only(
            signed_medium["bundle"], registry, "human", "human-cross-sdk", principal_keys[0]
        )
        preferred = await verify_signed_bundle_v2(reclassical, registry)
        assert preferred["verified"] is True, preferred["errors"]
        assert any("PQ signature missing" in w for w in preferred["warnings"])
        assert_error(await verify_signed_bundle_v2(reclassical, registry, HYBRID_REQUIRED), "composite binding")
        assert_error(
            await verify_signed_bundle_v2(reclassical, registry, PQ_ONLY_VERIFIER_POLICY),
            "pq_only mode requires PQ signature",
        )

    @pytest.mark.asyncio
    async def test_advisory_rejected_algorithm(self, registry, signed):
        policy = {"advisory_rejected_algs": ["ml-dsa-65"]}
        assert_error(await verify_signed_bundle_v2(signed, registry, policy), "rejected by active advisory")

    @pytest.mark.asyncio
    async def test_unknown_mode_fails_closed(self, registry, signed):
        policy = {"default_mode": "anything", "risk_overrides": {}}
        assert_error(await verify_signed_bundle_v2(signed, registry, policy), "Unknown verification mode")


class TestSessionAndAudience:
    @pytest.mark.asyncio
    async def test_expired_session(self, registry, signed, principal_keys):
        expired = await resign(registry, signed, principal_keys, session_expires_at="2020-01-01T00:00:00.000Z")
        assert_error(await verify_signed_bundle_v2(expired, registry), "Session expired")

    @pytest.mark.asyncio
    async def test_max_session_duration_is_measured_from_session_issued_at(self, registry, signed, principal_keys):
        """V2-4: the maximum bounds session_expires_at minus the signed session_issued_at.
        signature.created_at is not signed, so no value of it changes the verdict."""
        now = datetime.now(timezone.utc)
        one_hour = {"max_session_duration_seconds": 3600}

        async def sign_session(expires_at: datetime, issued_at: datetime | None) -> dict:
            bundle = rebuild(signed["bundle"])
            if issued_at is not None:
                bundle["manifest"]["session_issued_at"] = iso(issued_at)
                return await sign_bundle_v2(
                    bundle, registry, "human", "human-cross-sdk", *principal_keys,
                    dual_hash=True, session_expires_at=iso(expires_at),
                )
            # Signed without session_issued_at, as a signer that predates it would: the
            # SDK signers now stamp one whenever the manifest has an expiry.
            bundle["manifest"]["session_expires_at"] = iso(expires_at)
            manifest = await sign_payload(registry, bundle["manifest"], DCP_CONTEXTS["Bundle"], principal_keys)
            return {
                "bundle": bundle,
                "signature": {
                    "hash_alg": "sha256+sha3-256",
                    "created_at": iso(now),
                    "signer": {"type": "human", "id": "human-cross-sdk", "kids": [k.kid for k in principal_keys]},
                    "manifest_hash": manifest["payload_hash"],
                    "composite_sig": manifest["composite_sig"],
                },
            }

        # sign_bundle_v2 writes session_issued_at (now) with session_expires_at, and keeps one already set.
        fresh = await resign(registry, signed, principal_keys, session_expires_at=iso(now + timedelta(hours=2)))
        issued = datetime.fromisoformat(fresh["bundle"]["manifest"]["session_issued_at"].replace("Z", "+00:00"))
        assert abs((issued - now).total_seconds()) < 60
        old_start = now - timedelta(hours=9, minutes=30)
        kept = await sign_session(now + timedelta(minutes=30), old_start)
        assert kept["bundle"]["manifest"]["session_issued_at"] == iso(old_start)

        # A 2 h session: within a 3 h maximum, over a 1 h one.
        ok = await verify_signed_bundle_v2(fresh, registry, {"max_session_duration_seconds": 3 * 3600})
        assert ok["verified"] is True, ok["errors"]
        # A 10 h session with 30 min left is over a 1 h maximum: it is measured from its start.
        # A 30 min session is within it.
        short = await resign(registry, signed, principal_keys, session_expires_at=iso(now + timedelta(minutes=30)))
        for created_at in (iso(old_start), iso(now - timedelta(minutes=20)), iso(now + timedelta(hours=2)), None):
            for bundle in (fresh, kept, short):
                if created_at is None:
                    bundle["signature"].pop("created_at", None)
                else:
                    bundle["signature"]["created_at"] = created_at
            if created_at is None:
                # signature.created_at is required by V2-2, so an absent one is refused before any session check.
                for bundle in (fresh, kept, short):
                    result = await verify_signed_bundle_v2(bundle, registry, one_hour)
                    assert result["errors"] == ["schema: /signature required created_at"], result["errors"]
                continue
            assert_error(await verify_signed_bundle_v2(fresh, registry, one_hour), "Session duration")
            assert_error(await verify_signed_bundle_v2(kept, registry, one_hour), "Session duration")
            result = await verify_signed_bundle_v2(short, registry, one_hour)
            assert result["verified"] is True, (created_at, result["errors"])

        # Without session_issued_at a bundle verifies as before, but not under a maximum.
        unstarted = await sign_session(now + timedelta(minutes=30), None)
        assert "session_issued_at" not in unstarted["bundle"]["manifest"]
        ok = await verify_signed_bundle_v2(unstarted, registry)
        assert ok["verified"] is True, ok["errors"]
        assert_error(
            await verify_signed_bundle_v2(unstarted, registry, one_hour),
            "Policy max_session_duration_seconds requires session_issued_at",
        )
        # Nor without session_expires_at: a maximum needs both ends of the session.
        endless = await resign(registry, signed, principal_keys, session_expires_at=None)
        assert "session_expires_at" not in endless["bundle"]["manifest"]
        assert (await verify_signed_bundle_v2(endless, registry))["verified"] is True
        assert_error(
            await verify_signed_bundle_v2(endless, registry, one_hour),
            "Policy max_session_duration_seconds requires session_expires_at",
        )

    @pytest.mark.asyncio
    async def test_signers_stamp_session_issued_at_with_any_expiry(self, registry, signed_medium, principal_keys):
        """V2-4: both signers stamp session_issued_at whenever the manifest has session_expires_at."""
        expires_at = iso(datetime.now(timezone.utc) + timedelta(hours=1))
        for classical_only in (False, True):
            bundle = rebuild(signed_medium["bundle"])
            bundle["manifest"]["session_expires_at"] = expires_at  # not through the signer's argument
            if classical_only:
                out = await sign_bundle_v2_classical_only(bundle, registry, "human", "human-cross-sdk", principal_keys[0])
            else:
                out = await sign_bundle_v2(bundle, registry, "human", "human-cross-sdk", *principal_keys)
            assert out["bundle"]["manifest"]["session_issued_at"].endswith("Z")
            policy = {**DEFAULT_VERIFIER_POLICY, "max_session_duration_seconds": 7200}  # medium: hybrid_preferred
            result = await verify_signed_bundle_v2(out, registry, policy)
            assert result["verified"] is True, (classical_only, result["errors"])
        # Without an expiry there is no session to start.
        unbounded = await sign_bundle_v2_classical_only(
            rebuild(signed_medium["bundle"]), registry, "human", "human-cross-sdk", principal_keys[0],
            session_expires_at=None,
        )
        assert "session_issued_at" not in unbounded["bundle"]["manifest"]

    @pytest.mark.asyncio
    async def test_session_issued_at_is_checked(self, registry, signed, principal_keys):
        """V2-4: session_issued_at is an RFC 3339 timestamp, at most 30 s ahead, not after the expiry."""
        now = datetime.now(timezone.utc)
        cases = [
            # Schema-valid (ajv-formats accepts lowercase t and z) but refused by the V2-4 parser: the check still runs.
            ("2026-10-21t00:00:00z", now + timedelta(hours=1), "Invalid session_issued_at"),
            # A date without a time fails V2-2 (format date-time) first.
            ("2026-10-21", now + timedelta(hours=1), "schema: /bundle/manifest/session_issued_at format"),
            (iso(now + timedelta(minutes=5)), now + timedelta(hours=1), "is in the future"),
            (iso(now + timedelta(seconds=28)), now + timedelta(seconds=20), "session_issued_at is after session_expires_at"),
        ]
        for issued_at, expires_at, error in cases:
            bundle = rebuild(signed["bundle"])
            bundle["manifest"]["session_issued_at"] = issued_at
            bad = await sign_bundle_v2(
                bundle, registry, "human", "human-cross-sdk", *principal_keys,
                dual_hash=True, session_expires_at=iso(expires_at),
            )
            assert_error(await verify_signed_bundle_v2(bad, registry), error)

    @pytest.mark.asyncio
    async def test_session_expiry_required(self, registry, signed):
        policy = {"require_session_expiry": True}
        assert_error(await verify_signed_bundle_v2(signed, registry, policy), "Policy requires session_expires_at")

    @pytest.mark.asyncio
    async def test_audience_binding(self, registry, signed, principal_keys):
        bound = await resign(registry, signed, principal_keys, intended_verifier="verifier-a")
        ok = await verify_signed_bundle_v2(
            bound, registry, {"require_audience_binding": True, "verifier_id": "verifier-a"}
        )
        assert ok["verified"] is True, ok["errors"]
        other = await verify_signed_bundle_v2(
            bound, registry, {"require_audience_binding": True, "verifier_id": "verifier-b"}
        )
        assert_error(other, "Bundle intended for verifier 'verifier-a'")


def parse_iso(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


async def sign_either(registry, bundle: dict, principal_keys, classical_only: bool, **kwargs) -> dict:
    if classical_only:
        return await sign_bundle_v2_classical_only(
            bundle, registry, "human", "human-cross-sdk", principal_keys[0], **kwargs
        )
    return await sign_bundle_v2(bundle, registry, "human", "human-cross-sdk", *principal_keys, dual_hash=True, **kwargs)


# Security tier, intent fields, policy risk_score, default session duration in seconds.
TIER_CASES = [
    ("routine", {}, 120, 86400),
    ("standard", {"estimated_impact": "medium"}, 0, 14400),
    ("elevated", {"data_classes": ["pii"]}, 0, 3600),
    ("maximum", {}, 850, 900),
]


class TestDefaultSessionExpiry:
    """Without an expiry, both signers give the session the default duration of the
    security tier the verifier computes from the intent and the policy decision, never
    from the passport's risk_tier (the fixtures' passport says "high")."""

    @pytest.mark.asyncio
    @pytest.mark.parametrize("tier,intent,risk_score,seconds", TIER_CASES, ids=[c[0] for c in TIER_CASES])
    async def test_default_expiry_follows_the_tier(
        self, registry, agent_keys, principal_keys, tier, intent, risk_score, seconds
    ):
        base = await build_signed_bundle(
            registry, agent_keys, principal_keys, intent_overrides=intent, risk_score=risk_score
        )
        for classical_only in (False, True):
            before = datetime.now(timezone.utc) - timedelta(milliseconds=1)
            out = await sign_either(registry, rebuild(base["bundle"]), principal_keys, classical_only)
            after = datetime.now(timezone.utc)
            manifest = out["bundle"]["manifest"]
            issued, expires = parse_iso(manifest["session_issued_at"]), parse_iso(manifest["session_expires_at"])
            assert expires - issued == timedelta(seconds=seconds), (classical_only, manifest)
            assert before <= issued <= after
            mode = "classical_only" if classical_only else "hybrid_required"
            policy = {"default_mode": mode, "risk_overrides": {}, "require_session_expiry": True}
            result = await verify_signed_bundle_v2(out, registry, policy)
            assert result["details"]["resolved_tier"] == tier
            # Above routine the tier asks for a PQ signature, which a classical-only bundle lacks.
            if not classical_only or tier == "routine":
                assert result["verified"] is True, (classical_only, result["errors"])

    @pytest.mark.asyncio
    async def test_an_expiry_already_given_is_kept(self, registry, signed, principal_keys):
        own = "2099-01-01T00:00:00.000Z"
        for classical_only in (False, True):
            bundle = rebuild(signed["bundle"])
            bundle["manifest"]["session_expires_at"] = own
            out = await sign_either(registry, bundle, principal_keys, classical_only)
            assert out["bundle"]["manifest"]["session_expires_at"] == own
            bundle = rebuild(signed["bundle"])
            bundle["manifest"]["session_expires_at"] = own
            given = "2098-01-01T00:00:00.000Z"
            out = await sign_either(registry, bundle, principal_keys, classical_only, session_expires_at=given)
            assert out["bundle"]["manifest"]["session_expires_at"] == given
            # A session start already set is kept, and the default expiry is still added.
            bundle = rebuild(signed["bundle"])
            bundle["manifest"]["session_issued_at"] = "2026-10-21T00:00:00.000Z"
            out = await sign_either(registry, bundle, principal_keys, classical_only)
            assert out["bundle"]["manifest"]["session_issued_at"] == "2026-10-21T00:00:00.000Z"
            assert "session_expires_at" in out["bundle"]["manifest"], classical_only

    @pytest.mark.asyncio
    async def test_none_signs_without_a_default_expiry(self, registry, signed, principal_keys):
        for classical_only in (False, True):
            default = await sign_either(registry, rebuild(signed["bundle"]), principal_keys, classical_only)
            assert "session_expires_at" in default["bundle"]["manifest"], classical_only
            none = await sign_either(
                registry, rebuild(signed["bundle"]), principal_keys, classical_only, session_expires_at=None
            )
            assert "session_expires_at" not in none["bundle"]["manifest"]
            assert "session_issued_at" not in none["bundle"]["manifest"]
            policy = {"default_mode": "classical_only", "risk_overrides": {}, "require_session_expiry": True}
            assert_error(await verify_signed_bundle_v2(none, registry, policy), "Policy requires session_expires_at")
            # None adds nothing, and takes nothing away either.
            bundle = rebuild(signed["bundle"])
            bundle["manifest"]["session_expires_at"] = "2099-01-01T00:00:00.000Z"
            kept = await sign_either(registry, bundle, principal_keys, classical_only, session_expires_at=None)
            assert kept["bundle"]["manifest"]["session_expires_at"] == "2099-01-01T00:00:00.000Z"

    @pytest.mark.asyncio
    async def test_an_empty_session_field_counts_as_absent(self, registry, signed, principal_keys):
        fields = ("session_expires_at", "session_issued_at")
        for classical_only in (False, True):
            for kwargs in ({}, {"session_expires_at": None}, {"session_expires_at": ""}):
                bundle = rebuild(signed["bundle"])
                bundle["manifest"].update(dict.fromkeys(fields, ""))
                manifest = (await sign_either(registry, bundle, principal_keys, classical_only, **kwargs))["bundle"]["manifest"]
                for field in fields:
                    if kwargs.get("session_expires_at", "") is None:
                        assert field not in manifest, (classical_only, field)
                    else:
                        assert manifest[field], (classical_only, field)

    @pytest.mark.asyncio
    async def test_an_expiry_that_is_not_a_string_is_refused(self, registry, signed, principal_keys):
        for classical_only in (False, True):
            with pytest.raises(TypeError, match="session_expires_at must be an RFC 3339 string or None"):
                await sign_either(
                    registry, rebuild(signed["bundle"]), principal_keys, classical_only,
                    session_expires_at=datetime.now(timezone.utc) + timedelta(seconds=300),
                )


class TestPolicyResolution:
    @pytest.mark.asyncio
    @pytest.mark.parametrize(
        "policy",
        [
            {"default_mode": "hybrid_required"},
            {"default_mode": "hybrid_required", "risk_overrides": None},
            VerifierPolicy(default_mode="hybrid_required", risk_overrides=None),
        ],
        ids=["dict-without-overrides", "dict-none-overrides", "model-none-overrides"],
    )
    async def test_no_overrides_means_default_mode(self, registry, classical_low, policy):
        """The default policy's low -> classical_only override must not leak into a caller's mode."""
        result = await verify_signed_bundle_v2(classical_low, registry, policy)
        assert result["details"]["verification_mode"] == "hybrid_required"
        assert_error(result, "composite binding")

    @pytest.mark.asyncio
    async def test_explicit_low_override_applies(self, registry, classical_low):
        policy = {"default_mode": "hybrid_required", "risk_overrides": {"low": "classical_only"}}
        result = await verify_signed_bundle_v2(classical_low, registry, policy)
        assert result["verified"] is True, result["errors"]

    @pytest.mark.asyncio
    async def test_model_carries_audience_binding(self, registry, signed, principal_keys):
        bound = await resign(registry, signed, principal_keys, intended_verifier="verifier-b")
        policy = VerifierPolicy(require_audience_binding=True, verifier_id="verifier-a")
        assert_error(await verify_signed_bundle_v2(bound, registry, policy), "intended for verifier 'verifier-b'")

    @pytest.mark.asyncio
    async def test_dict_policy_rejects_unknown_keys(self, registry, signed):
        with pytest.raises(ValidationError):
            await verify_signed_bundle_v2(signed, registry, {"require_audiance_binding": True, "verifier_id": "a"})

    @pytest.mark.asyncio
    async def test_default_mode_alone_keeps_model_overrides(self, registry, classical_low):
        """Setting only default_mode cannot weaken a tier: the model's default overrides apply."""
        for policy in (VerifierPolicy(default_mode="classical_only"), {"default_mode": "classical_only"}):
            result = await verify_signed_bundle_v2(classical_low, registry, policy)
            assert result["details"]["verification_mode"] == "hybrid_required"
            assert_error(result, "composite binding")
        explicit = VerifierPolicy(default_mode="classical_only", risk_overrides=None)
        ok = await verify_signed_bundle_v2(classical_low, registry, explicit)
        assert ok["verified"] is True, ok["errors"]

    def test_model_rejects_unknown_fields(self):
        with pytest.raises(ValidationError):
            VerifierPolicy(require_audiance_binding=True)


class TestBuilder:
    def test_missing_artifacts(self, signed):
        bundle = signed["bundle"]
        builder = (
            BundleBuilderV2(bundle["manifest"]["session_nonce"])
            .responsible_principal_record(bundle["responsible_principal_record"])
            .agent_passport(bundle["agent_passport"])
        )
        with pytest.raises(ValueError, match="Missing intent"):
            builder.build()
        builder.intent(bundle["intent"]).policy_decision(bundle["policy_decision"])
        with pytest.raises(ValueError, match="At least one audit entry"):
            builder.build()

    def test_session_nonce_mismatch(self, signed):
        bundle = signed["bundle"]
        builder = (
            BundleBuilderV2(generate_session_nonce())
            .responsible_principal_record(bundle["responsible_principal_record"])
            .agent_passport(bundle["agent_passport"])
            .intent(bundle["intent"])
            .policy_decision(bundle["policy_decision"])
            .add_audit_entries(bundle["audit_entries"])
        )
        with pytest.raises(ValueError, match="Session nonce mismatch"):
            builder.build()

    def test_pq_checkpoint_ids_in_manifest(self, signed):
        bundle = signed["bundle"]
        nonce = bundle["manifest"]["session_nonce"]
        checkpoint = {"checkpoint_id": "ckpt-1", "session_nonce": nonce}
        built = (
            BundleBuilderV2(nonce)
            .responsible_principal_record(bundle["responsible_principal_record"])
            .agent_passport(bundle["agent_passport"])
            .intent(bundle["intent"])
            .policy_decision(bundle["policy_decision"])
            .add_audit_entries(bundle["audit_entries"])
            .add_pq_checkpoint(checkpoint)
            .build()
        )
        assert built["manifest"]["pq_checkpoints"] == ["ckpt-1"]
        assert built["pq_checkpoints"] == [checkpoint]
        assert "audit_merkle_root_secondary" not in built["manifest"]
