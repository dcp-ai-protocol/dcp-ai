"""
DCP-04 handshake revision 2 in process: a full handshake between fresh agents with real signed V2 bundles, a
trust set and revocation snapshots; the record layer, rekey, close, revocation and lifetime in the session; and
the negative cases of the implementation contract (§ 7, § 9.7, § 12). Mirrors
sdks/typescript/src/__tests__/a2a-r2-handshake.test.ts.
"""

from __future__ import annotations

import base64
import json
from dataclasses import replace
from typing import Any

import pytest

import dcp_ai.v2 as v2
from dcp_ai.v2 import (
    A2A_HANDSHAKE_CONTEXT,
    DCP_CONTEXTS,
    R2HandshakeError,
    R2Pair,
    R2PeerPolicy,
    R2SessionError,
    create_r2_initiator,
    create_r2_responder,
    domain_separated_message,
)
from dcp_ai.v2.a2a_r2.handshake import _R2TestHooks, _set_r2_test_hooks
from dcp_ai.v2.a2a_r2.primitives import canonical_bytes
from tests.a2a_r2_fixtures import (
    INITIATOR,
    NOW,
    RESPONDER,
    Clock,
    SnapshotSource,
    build_bundle,
    cast,
    initiator_of,
    key_entries,
    local_identity,
    new_key,
    new_pair,
    responder_of,
    run_handshake,
    trust_set,
    trusted_principal,
)


@pytest.fixture(scope="module")
def c():
    return cast()


def tamper(data: bytes, change) -> bytes:
    value = json.loads(data)
    change(value)
    return canonical_bytes(value)


async def initiator_fails(initiator, responder) -> R2HandshakeError:
    """Runs HELLO and WELCOME; the initiator must refuse the WELCOME."""
    welcome = await responder.on_hello(initiator.hello())
    assert welcome.kind == "welcome", welcome.code
    with pytest.raises(R2HandshakeError) as caught:
        await initiator.on_welcome(welcome.data)
    assert caught.value.from_peer is False
    return caught.value


async def responder_rejects(initiator, responder) -> Any:
    """Runs the handshake to CONFIRM; the responder must answer A2A_REJECT."""
    welcome = await responder.on_hello(initiator.hello())
    assert welcome.kind == "welcome", welcome.code
    confirm = await initiator.on_welcome(welcome.data)
    result = await responder.on_confirm(confirm)
    assert result.kind == "reject" and result.session is None
    assert result.data == canonical_bytes({"type": "A2A_REJECT", "reason": result.code})
    return result


# ── The handshake ──


@pytest.mark.asyncio
async def test_full_handshake_authenticates_both_pairs(c):
    i_source, r_source = SnapshotSource(), SnapshotSource()
    ini = initiator_of(c, revocation=i_source)
    res = responder_of(c, revocation=r_source)
    i, r = await run_handshake(ini, res)

    assert i.session_id == r.session_id and len(i.session_id) == 64
    assert i.peer == RESPONDER and r.peer == INITIATOR
    assert i.role == "initiator" and r.role == "responder"
    # max(HELLO min "elevated", R min "standard").
    assert i.resolved_security_tier == r.resolved_security_tier == "elevated"
    # The requested ones the initiator's passport lists ("negotiate" is not in it).
    assert i.accepted_capabilities == r.accepted_capabilities == ("api_call",)
    assert i.rekey_interval == r.rekey_interval == 1000
    assert i.expires_at == r.expires_at == v2.session_nonce.rfc3339_epoch_ms("2026-12-02T09:00:00Z")
    assert i.epoch == r.epoch == 0 and i.state == r.state == "open"
    # Revocation subjects: the agent, the four verified signer kids and the two handshake kids (here the
    # agent's own keys, already among the signers), sorted.
    for source, keys_of, agent in ((i_source, (c.responder_principal, c.responder_agent), RESPONDER.agent_id),
                                    (r_source, (c.initiator_principal, c.initiator_agent), INITIATOR.agent_id)):
        assert source.calls == [
            {"agent_ids": [agent], "kids": sorted(k.kid for p in keys_of for k in (p.classical, p.pq))}
        ]
    assert i.revocation_subjects["agent_ids"] == (RESPONDER.agent_id,)


@pytest.mark.asyncio
async def test_messages_have_the_contract_shape(c):
    ini, res = initiator_of(c), responder_of(c)
    hello = ini.hello()
    h = json.loads(hello)
    assert hello == canonical_bytes(h)
    assert set(h) == {"type", "protocols", "suites", "signature_suites", "kem_share", "nonce",
                      "responder_agent_id", "min_security_tier", "extensions"}
    assert (h["protocols"], h["suites"], h["signature_suites"], h["extensions"]) == (
        ["dcp-a2a/r2"], ["XWING_SHA256_AES256GCM"], ["ed25519+ml-dsa-65"], {})
    assert len(base64.b64decode(h["kem_share"]["public_key_b64"])) == 1216
    welcome = await res.on_hello(hello)
    w = json.loads(welcome.data)
    assert set(w) == {"type", "protocol", "suite", "nonce", "kem_ciphertext_b64", "extensions", "sealed_b64"}
    assert len(base64.b64decode(w["kem_ciphertext_b64"])) == 1120 and w["extensions"] == {}
    confirm = json.loads(await ini.on_welcome(welcome.data))
    assert set(confirm) == {"type", "protocol", "sealed_b64"}


@pytest.mark.asyncio
async def test_handshake_with_async_callbacks_and_policy_options(c):
    async def source(subjects):
        return SnapshotSource()(subjects)

    seen = []

    async def accept(peer):
        seen.append((peer.human_id, peer.agent_id, peer.requested_capabilities))
        return True

    ini = initiator_of(c, revocation=source, allowed_agent_ids={RESPONDER.human_id: [RESPONDER.agent_id]},
                       max_session_lifetime_seconds=600)
    res = responder_of(c, revocation=source, accept_peer=accept,
                       accept_capabilities=lambda peer: ["negotiate", "api_call", "api_call", "other"])
    i, r = await run_handshake(ini, res)
    assert seen == [(INITIATOR.human_id, INITIATOR.agent_id, ("api_call", "negotiate"))]
    # Granted, de-duplicated and limited to what was requested, in the granted order.
    assert r.accepted_capabilities == i.accepted_capabilities == ("negotiate", "api_call")
    # The initiator's own cap (10 min) is earlier than the announced expiry.
    assert i.expires_at == NOW + 600_000 and r.expires_at > i.expires_at


# ── Negative cases (contract § 7, § 9.7, § 12.3) ──


@pytest.mark.asyncio
async def test_altered_hello_member_fails_at_the_initiator(c):
    ini, res = initiator_of(c), responder_of(c)
    hello = tamper(ini.hello(), lambda h: h.__setitem__("min_security_tier", "routine"))
    welcome = await res.on_hello(hello)
    assert welcome.kind == "welcome"
    with pytest.raises(R2HandshakeError) as caught:
        await ini.on_welcome(welcome.data)
    assert caught.value.code == "authentication_failed"


@pytest.mark.asyncio
async def test_responder_signature_by_a_key_not_in_the_passport(c):
    stranger = new_key("ed25519")
    local = replace(c.responder_local, classical_key=v2.R2KeyMaterial(stranger.kid, stranger.secret_key_b64, stranger.public_key_b64))
    error = await initiator_fails(initiator_of(c), responder_of(c, local=local))
    assert error.code == "authentication_failed" and "not a key of the passport" in str(error)


@pytest.mark.asyncio
async def test_handshake_key_that_is_not_active(c):
    # A passport that lists a revoked key does not verify (V2-13), so rule 1 refuses it before rule 4.
    extra = new_pair()
    bundle = await build_bundle(c.registry, RESPONDER, c.responder_principal, c.responder_agent,
                                extra_agent_keys=key_entries(extra, None, status="revoked"), label="extra")
    local = local_identity(RESPONDER, bundle, extra)
    error = await initiator_fails(initiator_of(c), responder_of(c, local=local))
    assert error.code == "admission_failed" and "is revoked" in str(error)


@pytest.mark.asyncio
async def test_handshake_key_not_valid_yet_beyond_the_skew(c):
    extra = new_pair()
    bundle = await build_bundle(c.registry, RESPONDER, c.responder_principal, c.responder_agent,
                                extra_agent_keys=key_entries(extra, None, created_at="2026-12-01T10:00:31Z"), label="future")
    local = local_identity(RESPONDER, bundle, extra)
    error = await initiator_fails(initiator_of(c), responder_of(c, local=local))
    assert error.code == "authentication_failed" and "not valid yet" in str(error)


@pytest.mark.asyncio
@pytest.mark.parametrize("hooks", [
    _R2TestHooks(classical_only_auth=True),
    _R2TestHooks(role="initiator"),
    _R2TestHooks(finished=lambda f: bytes([f[0] ^ 1]) + f[1:]),
    _R2TestHooks(plaintext=lambda p: p.replace(b'{"auth"', b'{ "auth"', 1)),
    _R2TestHooks(plaintext=lambda p: p[:-1] + b',"finished_b64":"AAAA"}'),
    _R2TestHooks(plaintext=lambda p: p.replace(b'"resolved_security_tier"', b'"x":100.0,"resolved_security_tier"', 1)),
    _R2TestHooks(identity=lambda i: {**i, "resolved_security_tier": "routine"}),
    _R2TestHooks(identity=lambda i: {**i, "agent_id": "agent:someone-else"}),
    _R2TestHooks(identity=lambda i: {**i, "extra": True}),
], ids=["classical_only_auth", "wrong_role", "finished_flipped", "sealed_not_canonical", "sealed_duplicate_key",
        "sealed_non_portable_integer", "tier_below_minimum", "identity_agent_id_mismatch", "identity_unknown_member"])
async def test_faulty_responder_is_refused_by_the_initiator(c, hooks):
    res = responder_of(c)
    _set_r2_test_hooks(res, hooks)
    error = await initiator_fails(initiator_of(c), res)
    assert error.code == "authentication_failed"


@pytest.mark.asyncio
async def test_responder_delegation_is_refused(c):
    res = responder_of(c)
    _set_r2_test_hooks(res, _R2TestHooks(identity=lambda i: {**i, "delegation": {"mandates": []}}))
    assert (await initiator_fails(initiator_of(c), res)).code == "mandate_verification_failed"
    # null counts as absent.
    ini, res = initiator_of(c), responder_of(c)
    _set_r2_test_hooks(res, _R2TestHooks(identity=lambda i: {**i, "delegation": None}))
    await run_handshake(ini, res)


@pytest.mark.asyncio
async def test_pair_mismatch(c):
    ini = initiator_of(c, expected=R2Pair("human:other-corp", RESPONDER.agent_id))
    error = await initiator_fails(ini, responder_of(c))
    assert error.code == "authentication_failed" and "not the expected pair" in str(error)


@pytest.mark.asyncio
async def test_allowed_agent_ids(c):
    ini = initiator_of(c, allowed_agent_ids={RESPONDER.human_id: ["agent:acme-other"]})
    assert (await initiator_fails(ini, responder_of(c))).code == "authentication_failed"


@pytest.mark.asyncio
async def test_untrusted_principal(c):
    only_initiator = trust_set(trusted_principal(INITIATOR.human_id, c.initiator_principal))
    assert (await initiator_fails(initiator_of(c, trust=only_initiator), responder_of(c))).code == "admission_failed"
    only_responder = trust_set(trusted_principal(RESPONDER.human_id, c.responder_principal))
    result = await responder_rejects(initiator_of(c), responder_of(c, trust=only_responder))
    assert result.code == "admission_failed"


@pytest.mark.asyncio
@pytest.mark.parametrize("source", [
    lambda c: SnapshotSource(revoked_kids=(c.responder_agent.classical.kid,)),
    lambda c: SnapshotSource(revoked_kids=(c.responder_principal.pq.kid,)),
    lambda c: SnapshotSource(revoked_agents=(RESPONDER.agent_id,)),
    lambda c: SnapshotSource(checked_at="2026-12-01T09:54:59Z"),
    lambda c: SnapshotSource(checked_at="2026-12-01T10:00:31Z"),
    lambda c: SnapshotSource(unavailable=True),
], ids=["revoked_handshake_kid", "revoked_signer_kid", "revoked_agent", "stale", "future", "unavailable"])
async def test_revocation_at_the_handshake(c, source):
    assert (await initiator_fails(initiator_of(c, revocation=source(c)), responder_of(c))).code == "admission_failed"


@pytest.mark.asyncio
async def test_expired_bundle_and_audience_and_lifetime(c):
    for kwargs in (
        {"issued": "2026-12-01T07:00:00Z", "expires": "2026-12-01T08:00:00Z", "label": "expired"},
        {"intended_verifier": "agent:someone-else", "label": "audience"},
        {"issued": "2026-12-01T09:00:00Z", "expires": "2026-12-02T09:00:01Z", "label": "too-long"},
    ):
        bundle = await build_bundle(c.registry, RESPONDER, c.responder_principal, c.responder_agent, **kwargs)
        local = local_identity(RESPONDER, bundle, c.responder_agent)
        error = await initiator_fails(initiator_of(c), responder_of(c, local=local))
        assert error.code == "admission_failed", kwargs
    # intended_verifier naming the local agent is accepted.
    bundle = await build_bundle(c.registry, RESPONDER, c.responder_principal, c.responder_agent,
                                intended_verifier=INITIATOR.agent_id, label="for-me")
    await run_handshake(initiator_of(c), responder_of(c, local=local_identity(RESPONDER, bundle, c.responder_agent)))


@pytest.mark.asyncio
async def test_a_bundle_signed_classical_only_does_not_verify_in_hybrid_required(c):
    bundle = json.loads(json.dumps(c.responder_bundle))
    bundle["signature"]["composite_sig"] = {**bundle["signature"]["composite_sig"], "pq": None, "binding": "classical_only"}
    local = local_identity(RESPONDER, bundle, c.responder_agent)
    assert (await initiator_fails(initiator_of(c), responder_of(c, local=local))).code == "admission_failed"


@pytest.mark.asyncio
@pytest.mark.parametrize("hooks,code", [
    (_R2TestHooks(classical_only_auth=True), "authentication_failed"),
    (_R2TestHooks(role="responder"), "authentication_failed"),
    (_R2TestHooks(finished=lambda f: f[:-1] + bytes([f[-1] ^ 0x80])), "authentication_failed"),
    (_R2TestHooks(plaintext=lambda p: p.replace(b'{"auth"', b'{"auth" ', 1)), "authentication_failed"),
    (_R2TestHooks(plaintext=lambda p: p[:-1] + b',"identity":{}}'), "authentication_failed"),
    (_R2TestHooks(identity=lambda i: {**i, "delegation": {"chain": []}}), "mandate_verification_failed"),
    (_R2TestHooks(identity=lambda i: {**i, "requested_capabilities": "api_call"}), "authentication_failed"),
    (_R2TestHooks(identity=lambda i: {**i, "signature_suite": "ed25519+slh-dsa-192f"}), "authentication_failed"),
], ids=["classical_only_auth", "wrong_role", "finished_flipped", "sealed_not_canonical", "sealed_duplicate_key",
        "delegation", "requested_capabilities", "signature_suite"])
async def test_faulty_initiator_is_rejected_by_the_responder(c, hooks, code):
    ini = initiator_of(c)
    _set_r2_test_hooks(ini, hooks)
    assert (await responder_rejects(ini, responder_of(c))).code == code


@pytest.mark.asyncio
async def test_responder_acceptance_callback_and_revocation(c):
    assert (await responder_rejects(initiator_of(c), responder_of(c, accept_peer=lambda peer: False))).code == "authentication_failed"
    source = SnapshotSource(revoked_kids=(c.initiator_agent.pq.kid,))
    assert (await responder_rejects(initiator_of(c), responder_of(c, revocation=source))).code == "admission_failed"


def _hello_of(c, change=None) -> bytes:
    hello = initiator_of(c).hello()
    return tamper(hello, change) if change else hello


@pytest.mark.asyncio
@pytest.mark.parametrize("change,code", [
    (lambda h: h.__setitem__("protocol_version", "2.0"), "unsupported_protocol"),
    (lambda h: h.pop("protocols"), "unsupported_protocol"),
    (lambda h: h.__setitem__("protocols", ["dcp-a2a/r3"]), "unsupported_protocol"),
    (lambda h: h.__setitem__("protocols", ["dcp-a2a/r2", "dcp-a2a/r2"]), "unsupported_protocol"),
    (lambda h: h.__setitem__("type", "A2A_WELCOME"), "unsupported_protocol"),
    (lambda h: h.__setitem__("nonce", "AB" * 32), "unsupported_protocol"),
    (lambda h: h.__setitem__("min_security_tier", "extreme"), "unsupported_protocol"),
    (lambda h: h.__setitem__("unknown", 1), "unsupported_protocol"),
    (lambda h: h.__setitem__("extensions", []), "unsupported_protocol"),
    (lambda h: h.pop("responder_agent_id"), "unsupported_protocol"),
    (lambda h: h.__setitem__("responder_agent_id", ""), "unknown_agent"),
    (lambda h: h.__setitem__("responder_agent_id", 7), "unknown_agent"),
    (lambda h: h.__setitem__("responder_agent_id", "a" * 257), "unknown_agent"),
    (lambda h: h.__setitem__("responder_agent_id", "agent:nobody"), "unknown_agent"),
    (lambda h: h["kem_share"].__setitem__("suite", "OTHER_KEM"), "unsupported_suite"),
    (lambda h: h.__setitem__("suites", ["OTHER_KEM"]), "unsupported_suite"),
    (lambda h: h["kem_share"].__setitem__("public_key_b64", base64.b64encode(bytes(1215)).decode()), "unsupported_suite"),
    (lambda h: h["kem_share"].__setitem__("public_key_b64", h["kem_share"]["public_key_b64"][:-3] + "B=="), "unsupported_suite"),
    (lambda h: h["kem_share"].__setitem__("public_key_b64", base64.b64encode(
        base64.b64decode(h["kem_share"]["public_key_b64"])[:1184] + bytes(32)).decode()), "unsupported_suite"),
    (lambda h: h["kem_share"].__setitem__("public_key_b64", base64.b64encode(
        b"\xff\x0f" + base64.b64decode(h["kem_share"]["public_key_b64"])[2:]).decode()), "unsupported_suite"),
    (lambda h: h.__setitem__("signature_suites", ["ed25519+slh-dsa-192f"]), "unsupported_suite"),
], ids=["protocol_version", "no_protocols", "other_protocol", "duplicate_offer", "wrong_type", "upper_nonce",
        "unknown_tier", "unknown_member", "extensions_not_object", "missing_responder_agent_id",
        "empty_responder_agent_id", "non_string_responder_agent_id", "long_responder_agent_id", "unknown_agent",
        "other_kem_suite", "suite_not_offered", "short_key", "non_canonical_key", "low_order_pk_x",
        "ml_kem_modulus", "no_common_signature_suite"])
async def test_hello_rejects(c, change, code):
    answer = await responder_of(c).on_hello(_hello_of(c, change))
    assert (answer.kind, answer.code) == ("reject", code)
    expected = {"type": "A2A_REJECT", "reason": code}
    if code == "unsupported_protocol":
        expected["protocols"] = ["dcp-a2a/r2"]
    assert answer.data == canonical_bytes(expected)


@pytest.mark.asyncio
async def test_hello_with_unknown_offers_and_extensions_is_accepted(c):
    def change(h):
        h["protocols"] = ["dcp-a2a/r9", "dcp-a2a/r2"]
        h["suites"] = ["FUTURE_KEM", "XWING_SHA256_AES256GCM"]
        h["extensions"] = {"x-example": {"anything": [1, "two", None]}}

    assert (await responder_of(c).on_hello(_hello_of(c, change))).kind == "welcome"


@pytest.mark.asyncio
async def test_hello_bytes_that_are_not_json_or_too_large(c):
    for data in (b"", b"[]", b'{"type":"A2A_HELLO","type":"A2A_HELLO"}', b"\xff", b" " * (2**20 + 1), "not bytes"):
        answer = await responder_of(c).on_hello(data)  # type: ignore[arg-type]
        assert answer.code == "unsupported_protocol"


@pytest.mark.asyncio
async def test_initiator_on_a_welcome_that_is_malformed_or_a_reject(c):
    async def welcome_and(change):
        ini, res = initiator_of(c), responder_of(c)
        welcome = (await res.on_hello(ini.hello())).data
        with pytest.raises(R2HandshakeError) as caught:
            await ini.on_welcome(tamper(welcome, change) if callable(change) else change)
        return caught.value

    assert (await welcome_and(lambda w: w.__setitem__("protocol", "dcp-a2a/r1"))).code == "unsupported_protocol"
    assert (await welcome_and(lambda w: w.__setitem__("suite", "OTHER"))).code == "unsupported_suite"
    assert (await welcome_and(lambda w: w.__setitem__("kem_ciphertext_b64", "AAAA"))).code == "unsupported_suite"
    assert (await welcome_and(lambda w: w.__setitem__("nonce", "00"))).code == "unsupported_protocol"
    assert (await welcome_and(lambda w: w.__setitem__("sealed_b64", "AAAA"))).code == "authentication_failed"
    # ct_X of all zeros: an all-zero X25519 output, before anything is opened.
    def low_order(w):
        ct = base64.b64decode(w["kem_ciphertext_b64"])
        w["kem_ciphertext_b64"] = base64.b64encode(ct[:1088] + bytes(32)).decode()
    assert (await welcome_and(low_order)).code == "authentication_failed"
    rejected = await welcome_and(canonical_bytes({"type": "A2A_REJECT", "reason": "busy"}))
    assert (rejected.code, rejected.from_peer) == ("busy", True)
    odd = await welcome_and(canonical_bytes({"type": "A2A_REJECT", "reason": "whatever"}))
    assert (odd.code, odd.from_peer) == ("unsupported_protocol", True)


@pytest.mark.asyncio
async def test_responder_on_a_malformed_confirm(c):
    for change in (lambda x: x.__setitem__("protocol", "dcp-a2a/r1"), lambda x: x.__setitem__("extra", 1),
                   lambda x: x.__setitem__("sealed_b64", "AAAA")):
        ini, res = initiator_of(c), responder_of(c)
        confirm = await ini.on_welcome((await res.on_hello(ini.hello())).data)
        result = await res.on_confirm(tamper(confirm, change))
        assert result.code == "authentication_failed"


@pytest.mark.asyncio
async def test_state_machine_misuse_and_configuration(c):
    ini, res = initiator_of(c), responder_of(c)
    with pytest.raises(RuntimeError):
        await ini.on_welcome(b"{}")
    ini.hello()
    with pytest.raises(RuntimeError):
        ini.hello()
    with pytest.raises(RuntimeError):
        await res.on_confirm(b"{}")
    policy = R2PeerPolicy(trust=c.trust, revocation=SnapshotSource())
    with pytest.raises(TypeError):
        create_r2_initiator(registry=c.registry, local=c.initiator_local, expected_peer=RESPONDER, policy=policy, min_tier="high")
    with pytest.raises(TypeError):
        create_r2_initiator(registry=c.registry, local=replace(c.initiator_local, human_id="human:x"),
                            expected_peer=RESPONDER, policy=policy, min_tier="elevated")
    with pytest.raises(TypeError):
        create_r2_responder(registry=c.registry, locals={"agent:x": c.responder_local}, policy=policy, min_tier="standard")
    with pytest.raises(TypeError):
        create_r2_responder(registry=c.registry, locals={}, policy=policy, min_tier="standard")
    with pytest.raises(ValueError):
        create_r2_initiator(registry=c.registry, local=c.initiator_local, expected_peer=RESPONDER,
                            policy=R2PeerPolicy(trust=c.trust, revocation=SnapshotSource(), clock_skew_seconds=31), min_tier="elevated")
    with pytest.raises(v2.AdmissionConfigError):
        create_r2_initiator(registry=c.registry, local=c.initiator_local, expected_peer=RESPONDER,
                            policy=R2PeerPolicy(trust={"principals": []}, revocation=SnapshotSource()), min_tier="elevated")
    # A failed handshake cannot continue.
    bad = initiator_of(c, expected=R2Pair("human:other", RESPONDER.agent_id))
    welcome = await responder_of(c).on_hello(bad.hello())
    with pytest.raises(R2HandshakeError):
        await bad.on_welcome(welcome.data)
    with pytest.raises(RuntimeError):
        bad.on_established(b"{}")


@pytest.mark.asyncio
async def test_initiator_on_a_bad_established_record(c):
    ini, res = initiator_of(c), responder_of(c)
    confirm = await ini.on_welcome((await res.on_hello(ini.hello())).data)
    result = await res.on_confirm(confirm)
    with pytest.raises(R2HandshakeError) as caught:
        ini.on_established(tamper(result.data, lambda r: r.__setitem__("seq", 1)))
    assert caught.value.code == "authentication_failed"
    # A REJECT in place of the established record.
    ini, res = initiator_of(c), responder_of(c, accept_peer=lambda p: False)
    confirm = await ini.on_welcome((await res.on_hello(ini.hello())).data)
    result = await res.on_confirm(confirm)
    with pytest.raises(R2HandshakeError) as caught:
        ini.on_established(result.data)
    assert (caught.value.code, caught.value.from_peer) == ("authentication_failed", True)


def test_context_is_accepted_and_kept_out_of_the_frozen_map():
    assert A2A_HANDSHAKE_CONTEXT == "DCP-AI.v2.A2AHandshake"
    assert A2A_HANDSHAKE_CONTEXT not in DCP_CONTEXTS.values() and len(DCP_CONTEXTS) == 19
    assert domain_separated_message(A2A_HANDSHAKE_CONTEXT, b"{}") == b"DCP-AI.v2.A2AHandshake\x00{}"
    for name in ("create_r2_initiator", "create_r2_responder", "R2Session", "R2HandshakeError", "R2SessionError",
                 "R2PeerPolicy", "R2LocalIdentity", "R2KeyMaterial", "R2Pair", "A2A_HANDSHAKE_CONTEXT"):
        assert name in v2.__all__ and hasattr(v2, name)


# ── The session: records, rekey, close, revocation, lifetime ──


async def _sessions(c, clock=None, i_source=None, r_source=None):
    clock = clock or Clock()
    ini = initiator_of(c, clock=clock, revocation=i_source)
    res = responder_of(c, clock=clock, revocation=r_source)
    i, r = await run_handshake(ini, res)
    return i, r, clock


@pytest.mark.asyncio
async def test_records_both_ways(c):
    i, r, _ = await _sessions(c)
    for n in range(3):
        got = r.receive(i.send({"n": n, "text": "día ✓ 😀"}))
        assert (got.content_type, got.body, got.sent_at, got.reply) == ("data", {"n": n, "text": "día ✓ 😀"}, "2026-12-01T10:00:00Z", None)
    record = json.loads(r.send({"ack": True}))
    assert (record["epoch"], record["seq"], record["session_id"]) == (0, 1, i.session_id)  # seq 0 was `established`
    assert i.receive(canonical_bytes(record)).body == {"ack": True}
    with pytest.raises(TypeError):
        i.send("not an object")  # type: ignore[arg-type]
    with pytest.raises(TypeError):
        i.send({}, "close")


@pytest.mark.asyncio
async def test_reflection_replay_and_tag_failure(c):
    i, r, _ = await _sessions(c)
    first = i.send({"n": 1})
    r.receive(first)
    with pytest.raises(R2SessionError) as caught:
        r.receive(first)
    assert caught.value.code == "replayed_record" and r.state == "open"
    # A record reflected back to its sender: the other direction's key, the tag fails, the session closes.
    with pytest.raises(R2SessionError) as caught:
        i.receive(i.send({"n": 2}))
    assert caught.value.code == "record_authentication_failed" and i.state == "closed"
    with pytest.raises(R2SessionError) as caught:
        i.send({})
    assert caught.value.code == "session_closed"


@pytest.mark.asyncio
async def test_record_size_limits(c):
    i, r, _ = await _sessions(c)
    with pytest.raises(R2SessionError) as caught:
        i.send({"blob": "x" * (2**20)})
    assert caught.value.code == "record_too_large"
    big = i.send({"blob": "x" * (2**20 - 100)})
    assert len(r.receive(big).body["blob"]) == 2**20 - 100
    with pytest.raises(R2SessionError) as caught:
        r.receive(b" " * (2**21 + 1))
    assert caught.value.code == "malformed_record"


@pytest.mark.asyncio
async def test_key_limits_leave_room_for_control_records(c):
    i, r, _ = await _sessions(c)
    i._send.seq = 2**24 - 8
    with pytest.raises(R2SessionError) as caught:
        i.send({})
    assert caught.value.code == "key_limit"
    i.close("complete", "sha256:" + "a" * 64)  # a control record still fits
    i2, _r2, _ = await _sessions(c)
    i2._send.bytes = 2**34 - 2**23
    with pytest.raises(R2SessionError) as caught:
        i2.send({})
    assert caught.value.code == "key_limit"
    i2.start_rekey()


@pytest.mark.asyncio
async def test_rekey_switches_epochs_with_a_grace_period(c):
    i, r, clock = await _sessions(c)
    late = r.send({"late": True})  # epoch 0, delivered after the switch
    assert not i.needs_rekey
    rekey = i.start_rekey()
    with pytest.raises(R2SessionError) as caught:
        i.start_rekey()
    assert caught.value.code == "rekey_state"
    answered = r.receive(rekey)
    assert answered.content_type == "rekey" and answered.reply is not None
    assert r.epoch == 1 and i.epoch == 0
    assert i.receive(answered.reply).content_type == "rekey_response"
    assert i.epoch == 1 and i._master == r._master
    assert r.receive(i.send({"after": 1})).body == {"after": 1}
    assert json.loads(i.send({}))["epoch"] == 1
    # The epoch-0 record is accepted within 30 s of the initiator's switch, not after.
    clock.now += 29_000
    late2 = r.send({"late": 2})
    assert i.receive(late).body == {"late": True}
    clock.now += 2_000
    with pytest.raises(R2SessionError) as caught:
        i.receive(canonical_bytes({**json.loads(late), "seq": json.loads(late)["seq"] + 5}))
    assert caught.value.code == "unknown_epoch"
    assert i.receive(late2).body == {"late": 2}  # epoch 1


@pytest.mark.asyncio
async def test_rekey_request_and_roles(c):
    i, r, _ = await _sessions(c)
    with pytest.raises(R2SessionError) as caught:
        r.start_rekey()
    assert caught.value.code == "rekey_state"
    with pytest.raises(R2SessionError) as caught:
        i.request_rekey()
    assert caught.value.code == "rekey_state"
    got = i.receive(r.request_rekey())
    assert (got.content_type, got.body) == ("rekey_request", {})
    # Several rekeys in a row.
    for epoch in (1, 2, 3):
        i.receive(r.receive(i.start_rekey()).reply)
        assert i.epoch == r.epoch == epoch
    assert r.receive(i.send({"e": 3})).body == {"e": 3}


@pytest.mark.asyncio
async def test_only_the_current_and_the_previous_epoch_are_accepted(c):
    # Two rekeys within one grace period: epoch 0 goes with the second one.
    i, r, _ = await _sessions(c)
    epoch0 = (i.send({"n": 0}), r.send({"n": 0}))
    i.receive(r.receive(i.start_rekey()).reply)
    epoch1 = (i.send({"n": 1}), r.send({"n": 1}))
    i.receive(r.receive(i.start_rekey()).reply)
    for receiver, record in ((r, epoch0[0]), (i, epoch0[1])):
        with pytest.raises(R2SessionError) as caught:
            receiver.receive(record)
        assert caught.value.code == "unknown_epoch"
    assert r.receive(epoch1[0]).body == {"n": 1}
    assert i.receive(epoch1[1]).body == {"n": 1}


@pytest.mark.asyncio
async def test_control_records_in_the_wrong_direction_are_protocol_violations(c):
    # A rekey sent to the initiator (only the responder may receive one).
    i, r, _ = await _sessions(c)
    with pytest.raises(R2SessionError) as caught:
        i.receive(r._seal("rekey", {"kem_share": {}}, True)[0])
    assert caught.value.code == "protocol_violation" and i.state == "closed"
    # A rekey_response the initiator did not ask for.
    i, r, _ = await _sessions(c)
    with pytest.raises(R2SessionError) as caught:
        i.receive(r._seal("rekey_response", {"kem_ciphertext_b64": "AAAA"}, True)[0])
    assert caught.value.code == "protocol_violation" and i.state == "closed"
    # A second `established`.
    i, r, _ = await _sessions(c)
    with pytest.raises(R2SessionError) as caught:
        i.receive(r._send_established({}))
    assert caught.value.code == "protocol_violation" and i.state == "closed"


@pytest.mark.asyncio
async def test_close(c):
    i, r, _ = await _sessions(c)
    i.send({})
    record = i.close("complete", "sha256:" + "ab" * 32)
    assert i.state == "closed"
    got = r.receive(record)
    assert got.content_type == "close" and got.body == {"reason": "complete", "final_seq": 1, "audit_summary_hash": "sha256:" + "ab" * 32}
    assert r.state == "closed"
    with pytest.raises(R2SessionError) as caught:
        r.send({})
    assert caught.value.code == "session_closed"
    with pytest.raises(R2SessionError):
        i.close("complete", "sha256:" + "0" * 64)
    i3, _r3, _ = await _sessions(c)
    with pytest.raises(TypeError):
        i3.close("bye", "sha256:" + "0" * 64)
    with pytest.raises(TypeError):
        i3.close("complete", "sha256:ABC")


@pytest.mark.asyncio
async def test_a_peer_value_in_an_error_message_is_escaped(c):
    i, r, _ = await _sessions(c)
    with pytest.raises(R2SessionError) as caught:
        i.receive(r._seal("x\n\x1b[2Jy", {}, True)[0])
    assert caught.value.code == "protocol_violation"
    assert '"x\\n\\u001b[2Jy"' in str(caught.value)
    assert "\n" not in str(caught.value) and "\x1b" not in str(caught.value)


@pytest.mark.asyncio
async def test_close_with_a_wrong_final_seq_is_a_protocol_violation(c):
    i, r, _ = await _sessions(c)
    forged = i._seal("close", {"reason": "complete", "final_seq": 5, "audit_summary_hash": "sha256:" + "0" * 64}, True)[0]
    with pytest.raises(R2SessionError) as caught:
        r.receive(forged)
    assert caught.value.code == "protocol_violation" and r.state == "closed"


@pytest.mark.asyncio
async def test_revocation_in_the_session(c):
    i_source, r_source = SnapshotSource(), SnapshotSource()
    i, r, clock = await _sessions(c, i_source=i_source, r_source=r_source)
    # Past the maximum age without a check: refused, still open.
    clock.now = NOW + 241_000  # the handshake snapshot is from 09:59:00, so 301 s old
    with pytest.raises(R2SessionError) as caught:
        i.send({})
    assert caught.value.code == "revocation_stale" and i.state == "open"
    with pytest.raises(R2SessionError) as caught:
        i.receive(r.send({}))
    assert caught.value.code == "revocation_stale"
    i_source.checked_at = r_source.checked_at = "2026-12-01T10:04:00Z"
    assert (await i.check_revocation()).ok and (await r.check_revocation()).ok
    assert i_source.calls[-1] == {"agent_ids": list(i.revocation_subjects["agent_ids"]), "kids": list(i.revocation_subjects["kids"])}
    r.receive(i.send({"fresh": True}))
    # A revoked subject closes the session and hands back the close record.
    i_source.revoked_kids.add(c.responder_agent.pq.kid)
    check = await i.check_revocation("sha256:" + "cd" * 32)
    assert not check.ok and "REVOCATION_REVOKED" in check.codes and i.state == "closed"
    got = r.receive(check.close)
    assert got.body["reason"] == "revocation" and got.body["audit_summary_hash"] == "sha256:" + "cd" * 32
    with pytest.raises(R2SessionError):
        await i.check_revocation()
    # An unavailable source closes too.
    source = SnapshotSource()
    i4, r4, _ = await _sessions(c, i_source=source)
    source.unavailable = True
    check = await i4.check_revocation()
    assert check.codes == ("REVOCATION_UNAVAILABLE",) and check.close is not None and i4.state == "closed"


@pytest.mark.asyncio
async def test_an_older_snapshot_after_a_newer_one_does_not_shorten_the_check(c):
    source = SnapshotSource()
    i, _, clock = await _sessions(c, i_source=source)
    clock.now = NOW + 240_000
    for checked_at in ("2026-12-01T10:04:00Z", "2026-12-01T10:00:00Z"):
        source.checked_at = checked_at
        assert (await i.check_revocation()).ok
    clock.now += 100_000
    i.send({})


@pytest.mark.asyncio
async def test_a_clock_set_back_does_not_lengthen_the_check(c):
    source = SnapshotSource()
    i, _, clock = await _sessions(c, i_source=source)
    for now, checked_at in ((NOW + 1_500_000, "2026-12-01T10:25:00Z"), (NOW, "2026-12-01T10:00:00Z")):
        clock.now, source.checked_at = now, checked_at
        assert (await i.check_revocation()).ok
    clock.now += 301_000
    with pytest.raises(R2SessionError) as caught:
        i.send({})
    assert caught.value.code == "revocation_stale"


@pytest.mark.asyncio
async def test_a_session_closed_while_the_source_answers_stays_closed(c):
    source = SnapshotSource()
    session = None

    async def closing(subjects):
        if session is not None:
            session.close("complete", "sha256:" + "ab" * 32)
        return source(subjects)

    session, _, _ = await _sessions(c, i_source=closing)
    with pytest.raises(R2SessionError) as caught:
        await session.check_revocation()
    assert caught.value.code == "session_closed" and session.state == "closed"


@pytest.mark.asyncio
async def test_lifetime_cap(c):
    i, r, clock = await _sessions(c)
    in_flight = i.send({"late": True})
    clock.now = i.expires_at
    for call in (lambda: i.send({}), lambda: r.receive(in_flight), lambda: i.start_rekey(), lambda: r.request_rekey()):
        with pytest.raises(R2SessionError) as caught:
            call()
        assert caught.value.code == "session_expired"
    assert i.state == r.state == "open"
    # Only close is allowed, so a timeout can still be announced, and the peer still receives it (§ 13.3).
    record = i.close("timeout", "sha256:" + "0" * 64)
    got = r.receive(record)
    assert (got.content_type, got.body["reason"], r.state) == ("close", "timeout", "closed")


@pytest.mark.asyncio
async def test_records_refused_before_decryption_keep_the_session_open(c):
    i, r, _ = await _sessions(c)
    rec = json.loads(i.send({"n": 1}))
    for change, code in (
        ({"session_id": "0" * 64}, "wrong_session"),
        ({"session_id": rec["session_id"].upper()}, "malformed_record"),
        ({"epoch": 1}, "unknown_epoch"),
        ({"epoch": -1}, "malformed_record"),
        ({"seq": 2**24}, "bad_sequence"),
        ({"seq": True}, "bad_sequence"),
        ({"seq": 1000}, "outside_window"),
        ({"ciphertext_b64": "AAAA"}, "malformed_record"),
        ({"type": "A2A_CLOSE"}, "malformed_record"),
    ):
        with pytest.raises(R2SessionError) as caught:
            r.receive(canonical_bytes({**rec, **change}))
        assert caught.value.code == code, change
    assert r.state == "open" and r.receive(canonical_bytes(rec)).body == {"n": 1}


# ── Contract § 13 (after the independent reviews) ──


@pytest.mark.asyncio
async def test_13_1_accept_peer_runs_only_after_rules_1_to_7(c):
    calls = []

    def accept(peer):
        calls.append(peer)
        return True

    # A failure in rule 2 (untrusted), rule 7 (revoked) or rule 5 (Finished) never reaches the callback.
    only_responder = trust_set(trusted_principal(RESPONDER.human_id, c.responder_principal))
    assert (await responder_rejects(initiator_of(c), responder_of(c, trust=only_responder, accept_peer=accept))).code == "admission_failed"
    source = SnapshotSource(revoked_kids=(c.initiator_agent.classical.kid,))
    assert (await responder_rejects(initiator_of(c), responder_of(c, revocation=source, accept_peer=accept))).code == "admission_failed"
    ini = initiator_of(c)
    _set_r2_test_hooks(ini, _R2TestHooks(finished=lambda f: bytes([f[0] ^ 1]) + f[1:]))
    assert (await responder_rejects(ini, responder_of(c, accept_peer=accept))).code == "authentication_failed"
    assert calls == []
    # After every rule passes it is called once, with the authenticated pair; a refusal is authentication_failed.
    await run_handshake(initiator_of(c), responder_of(c, accept_peer=accept))
    assert [(p.human_id, p.agent_id) for p in calls] == [(INITIATOR.human_id, INITIATOR.agent_id)]
    assert (await responder_rejects(initiator_of(c), responder_of(c, accept_peer=lambda p: "yes"))).code == "authentication_failed"


@pytest.mark.asyncio
async def test_13_2_check_revocation_validates_its_argument_first(c):
    i, r, _ = await _sessions(c)
    for bad in ("sha256:ABC", None, "sha256:" + "A" * 64):
        with pytest.raises(TypeError):
            await i.check_revocation(bad)  # type: ignore[arg-type]
    assert i.state == "open" and r.receive(i.send({"still": "open"})).body == {"still": "open"}


@pytest.mark.asyncio
async def test_a_source_that_raises_during_the_handshake_is_unavailable(c):
    def down(subjects):
        raise ConnectionError("down")

    ini, res = initiator_of(c, revocation=down), responder_of(c)
    welcome = (await res.on_hello(ini.hello())).data
    with pytest.raises(R2HandshakeError) as caught:
        await ini.on_welcome(welcome)
    assert caught.value.code == "admission_failed"

    ini, res = initiator_of(c), responder_of(c, revocation=down)
    confirm = await ini.on_welcome((await res.on_hello(ini.hello())).data)
    assert (await res.on_confirm(confirm)).code == "admission_failed"


@pytest.mark.asyncio
async def test_13_2_a_source_that_raises_is_unavailable_and_closes(c):
    class Flaky(SnapshotSource):
        fail = False

        def __call__(self, subjects):
            if self.fail:
                raise ConnectionError("down")
            return super().__call__(subjects)

    source = Flaky()
    i, r, _ = await _sessions(c, i_source=source)
    source.fail = True
    check = await i.check_revocation()
    assert (check.ok, check.codes, i.state) == (False, ("REVOCATION_UNAVAILABLE",), "closed")
    assert r.receive(check.close).body["reason"] == "revocation"

    async def raising(subjects):
        raise RuntimeError("source bug")

    i2, _r2, _ = await _sessions(c, i_source=SnapshotSource())
    i2._revocation_source = raising
    check = await i2.check_revocation()
    assert not check.ok and check.close is not None and i2.state == "closed"


@pytest.mark.asyncio
async def test_13_2_the_session_ends_even_when_no_close_can_be_sealed(c):
    source = SnapshotSource()
    i, _r, _ = await _sessions(c, i_source=source)
    i._send.seq = 2**24  # no sequence number left, not even for a close
    source.revoked_agents.add(RESPONDER.agent_id)
    check = await i.check_revocation()
    assert (check.ok, check.close, i.state) == (False, None, "closed")
    assert "REVOCATION_REVOKED" in check.codes


@pytest.mark.asyncio
async def test_13_2_any_failure_terminates_even_an_unexpected_one(c):
    source = SnapshotSource()
    i, _r, clock = await _sessions(c, i_source=source)

    def broken_clock():
        raise RuntimeError("clock")

    i._now_fn = broken_clock
    with pytest.raises(RuntimeError):
        await i.check_revocation()
    assert i.state == "closed"


@pytest.mark.asyncio
async def test_13_3_a_stale_session_still_receives_the_peer_close_and_nothing_else(c):
    i_source, r_source = SnapshotSource(), SnapshotSource()
    i, r, clock = await _sessions(c, i_source=i_source, r_source=r_source)
    data = i.send({"n": 1})
    clock.now = NOW + 241_000  # both snapshots are now 301 s old
    with pytest.raises(R2SessionError) as caught:
        r.receive(data)
    assert caught.value.code == "revocation_stale" and r.state == "open"
    # The refused record did not advance the window: after a fresh check it is accepted.
    r_source.checked_at = "2026-12-01T10:04:00Z"
    assert (await r.check_revocation()).ok
    assert r.receive(data).body == {"n": 1}
    # The initiator is still stale; it accepts the responder's close (and nothing else).
    data_r = r.send({"m": 2})
    with pytest.raises(R2SessionError) as caught:
        i.receive(data_r)
    assert caught.value.code == "revocation_stale"
    got = i.receive(r.close("complete", "sha256:" + "0" * 64))
    assert (got.content_type, i.state) == ("close", "closed")


@pytest.mark.asyncio
async def test_13_4_no_public_way_to_supply_randomness_or_keys(c):
    with pytest.raises(TypeError):
        create_r2_initiator(registry=c.registry, local=c.initiator_local, expected_peer=RESPONDER,  # type: ignore[call-arg]
                            policy=R2PeerPolicy(trust=c.trust, revocation=SnapshotSource()), min_tier="elevated",
                            random=lambda n: bytes(n))
    with pytest.raises(TypeError):
        create_r2_responder(registry=c.registry, locals={RESPONDER.agent_id: c.responder_local},  # type: ignore[call-arg]
                            policy=R2PeerPolicy(trust=c.trust, revocation=SnapshotSource()), min_tier="standard",
                            random=lambda n: bytes(n))
    with pytest.raises(TypeError):
        v2.R2Session(object(), None)  # type: ignore[arg-type]
    with pytest.raises(TypeError):
        v2.R2Session()  # type: ignore[call-arg]
    assert "R2RandomSource" not in v2.__all__ and not hasattr(v2, "R2RandomSource")


@pytest.mark.asyncio
async def test_13_6_policy_values_are_literal(c):
    def build(**options):
        return create_r2_initiator(registry=c.registry, local=c.initiator_local, expected_peer=RESPONDER,
                                   policy=R2PeerPolicy(trust=c.trust, revocation=SnapshotSource(), **options),
                                   min_tier="elevated")

    for name in ("max_revocation_age_seconds", "max_bundle_lifetime_seconds", "clock_skew_seconds",
                 "max_session_lifetime_seconds"):
        with pytest.raises(ValueError):
            build(**{name: -1})
        with pytest.raises(TypeError):
            build(**{name: 1.5})
        build(**{name: 0})  # zero is a value, not "use the default"
    with pytest.raises(ValueError):
        build(clock_skew_seconds=31)
    # Zero is the strictest setting.
    assert (await initiator_fails(initiator_of(c, max_revocation_age_seconds=0), responder_of(c))).code == "admission_failed"
    assert (await initiator_fails(initiator_of(c, max_bundle_lifetime_seconds=0), responder_of(c))).code == "admission_failed"
    i, _r = await run_handshake(initiator_of(c, max_session_lifetime_seconds=0), responder_of(c))
    with pytest.raises(R2SessionError) as caught:
        i.send({})
    assert caught.value.code == "session_expired"


@pytest.mark.asyncio
async def test_13_7_accepted_capabilities_are_deduplicated_and_requested(c):
    i, r = await run_handshake(initiator_of(c, requested=("a", "b")),
                               responder_of(c, accept_capabilities=lambda p: ["b", "x", "b", "a", "y"]))
    assert i.accepted_capabilities == r.accepted_capabilities == ("b", "a")
    i, r = await run_handshake(initiator_of(c, requested=()), responder_of(c, accept_capabilities=lambda p: ["a"]))
    assert i.accepted_capabilities == r.accepted_capabilities == ()


@pytest.mark.asyncio
async def test_13_8_a_reject_in_place_of_confirm_ends_without_answer(c):
    ini, res = initiator_of(c), responder_of(c)
    await res.on_hello(ini.hello())
    with pytest.raises(R2HandshakeError) as caught:
        await res.on_confirm(canonical_bytes({"type": "A2A_REJECT", "reason": "admission_failed"}))
    assert (caught.value.code, caught.value.from_peer) == ("admission_failed", True)
    with pytest.raises(RuntimeError):
        await res.on_confirm(b"{}")


@pytest.mark.asyncio
async def test_13_8_rekey_request_is_handed_to_the_caller(c):
    i, r, _ = await _sessions(c)
    got = i.receive(r.request_rekey())
    assert (got.content_type, got.body, got.reply) == ("rekey_request", {}, None)
    assert i.epoch == r.epoch == 0 and i._outstanding_rekey is None  # nothing started on its own
    i.receive(r.receive(i.start_rekey()).reply)  # the caller decides
    assert i.epoch == r.epoch == 1


def test_13_9_size_is_checked_before_copying_or_decoding():
    from dcp_ai.v2.a2a_r2.primitives import canonical_base64, ingest_message

    huge = memoryview(bytearray(2**21 + 1))
    assert ingest_message(huge, 2**21) is None and ingest_message(bytearray(11), 10) is None
    assert canonical_base64("A" * (10**7), length=32) is None
    assert canonical_base64("A" * 64, max_bytes=16) is None
    assert canonical_base64("AAAA", max_bytes=3) == bytes(3)
