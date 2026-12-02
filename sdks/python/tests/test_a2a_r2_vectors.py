"""
tests/interop/v2/a2a_r2_vectors.json (written by the TypeScript generator) replayed in Python, section by
section, through the public API where the vectors describe a run and through the primitives otherwise.
Mirrors sdks/typescript/src/__tests__/a2a-r2-vectors.test.ts.

What Python cannot run, and why (pqcrypto 1.0.0 has no seeded ML-KEM-768 key generation, no ML-KEM
encapsulation with given randomness, no seeded ML-DSA-65 key generation, and signs ML-DSA-65 hedged):

- X-Wing seed → ML-KEM key pair (KeyGen from d), and the ML-KEM half of encapsulation with ``m``
  (ct_M): checked instead from the recorded expanded parts (``ml_kem_dk_b64`` holds ek, H(ek) and z, and
  decapsulation reproduces ss_M); the X25519 halves are computed from the seed and the encapsulation
  randomness.
- The draft's own vectors (``xwing_draft``): only the X25519 halves of pk and ct; their ss needs the ML-KEM
  key from the seed.
- ML-DSA-65 signatures are verify-only: the handshake replay signs through a provider that returns the
  recorded ML-DSA-65 signature only after it verifies over the exact message Python asks to sign, so every
  message still replays byte for byte. Ed25519 signatures are computed.
- X-Wing key generation and encapsulation in the handshake and rekey replays use the recorded expanded keys,
  ciphertexts and ``ss_hex`` (a test KEM), with decapsulation done for real by the initiator.
"""

from __future__ import annotations

import base64
import copy
import hashlib
import json
from pathlib import Path
from typing import Any

import nacl.signing
import pytest
from pqcrypto.kem import ml_kem_768
from pqcrypto.sign import ml_dsa_65

from dcp_ai.providers import Ed25519Provider, MlDsa65Provider
from dcp_ai.v2 import (
    AlgorithmRegistry,
    CryptoProvider,
    R2HandshakeError,
    R2KeyMaterial,
    R2LocalIdentity,
    R2Pair,
    R2PeerPolicy,
    R2SessionError,
    create_r2_initiator,
    create_r2_responder,
    derive_kid,
)
from dcp_ai.v2.a2a_r2.handshake import _R2TestHooks, _set_r2_test_hooks
from dcp_ai.v2.a2a_r2.primitives import (
    R2_DEFAULTS,
    R2KemError,
    XWingPrivateKey,
    aead_open,
    aead_seal,
    canonical_bytes,
    check_xwing_public_key,
    derive_secret,
    finished_key,
    finished_mac,
    handshake_secrets,
    hkdf_expand_label,
    hkdf_extract,
    hkdf_label_info,
    ingest_message,
    master_secret,
    application_secrets,
    next_extract,
    record_aad,
    record_nonce,
    rekey_secrets,
    rekey_transcript_hash,
    session_id_bytes,
    traffic_keys,
    transcript_hash,
    x25519_encapsulate_part,
    xwing_combiner,
    xwing_encapsulate,
)
from dcp_ai.v2.a2a_r2.session import R2Pair as SessionPair, R2Session, _Kem, _new_session, _SessionInit
from dcp_ai.v2.session_nonce import rfc3339_epoch_ms

V: dict[str, Any] = json.loads(
    (Path(__file__).resolve().parents[3] / "tests" / "interop" / "v2" / "a2a_r2_vectors.json").read_text("utf-8")
)
HS = V["handshake"]
RK = V["rekey"]
NOW = rfc3339_epoch_ms(HS["now"])
unhex = bytes.fromhex
unb64 = base64.b64decode


def utf8(s: str) -> bytes:
    return s.encode("utf-8")


# ── Replay fixtures ──


class RecordedMlDsa65(CryptoProvider):
    """ML-DSA-65 for the replay: verifies for real; "signs" by returning a recorded signature, and only one
    that verifies over the exact message asked for (pqcrypto signs hedged, so a fresh signature would differ
    from the recorded bytes). The local pq key's secret_key_b64 holds its public key as a stand-in."""

    alg = "ml-dsa-65"
    key_size = 1952
    sig_size = 3309
    is_constant_time = True

    def __init__(self, recorded: list[bytes], allow_unrecorded: bool = False) -> None:
        self.recorded = recorded
        self.allow_unrecorded = allow_unrecorded
        self.inner = MlDsa65Provider()

    async def generate_keypair(self) -> dict[str, str]:  # pragma: no cover - not used
        raise NotImplementedError

    async def sign(self, message: bytes, secret_key_b64: str) -> bytes:
        public_key = unb64(secret_key_b64)
        for signature in self.recorded:
            try:
                ml_dsa_65.verify(public_key, bytes(message), signature)
                return signature
            except ValueError:
                continue
        if self.allow_unrecorded:
            # Only where the test checks acceptance, not the signature: a throwaway key.
            _pk, sk = ml_dsa_65.keygen()
            return ml_dsa_65.sign(sk, bytes(message))
        raise AssertionError("no recorded ML-DSA-65 signature covers the message to sign")

    async def verify(self, message: bytes, signature: bytes, public_key_b64: str) -> bool:
        return await self.inner.verify(message, signature, public_key_b64)


def _recorded_pq_signatures() -> list[bytes]:
    return [
        unb64(json.loads(HS["sealed_plaintexts"][m])["auth"]["pq"]["sig_b64"]) for m in ("welcome", "confirm")
    ]


def make_registry(allow_unrecorded: bool = False) -> AlgorithmRegistry:
    r = AlgorithmRegistry()
    r.register_signer(Ed25519Provider())
    r.register_signer(RecordedMlDsa65(_recorded_pq_signatures(), allow_unrecorded))
    return r


def local_of(party: dict[str, Any]) -> R2LocalIdentity:
    c, q = party["agent_keys"]["classical"], party["agent_keys"]["pq"]
    seed = unhex(c["seed_hex"])
    verify_key = nacl.signing.SigningKey(seed).verify_key.encode()
    assert base64.b64encode(verify_key).decode() == c["public_key_b64"]
    assert derive_kid("ed25519", verify_key) == c["kid"]
    assert derive_kid("ml-dsa-65", unb64(q["public_key_b64"])) == q["kid"]
    return R2LocalIdentity(
        agent_id=party["agent_id"],
        human_id=party["human_id"],
        signed_bundle=copy.deepcopy(party["signed_bundle"]),
        classical_key=R2KeyMaterial(c["kid"], base64.b64encode(seed + verify_key).decode(), c["public_key_b64"]),
        pq_key=R2KeyMaterial(q["kid"], q["public_key_b64"], q["public_key_b64"]),
    )


class RevocationSource:
    """Every subject asked for is not_revoked as of checked_at, with the case overrides."""

    def __init__(self, overrides: dict[str, Any] | None = None) -> None:
        o = overrides or {}
        self.unavailable = "revocation" in o and o["revocation"] is None
        self.checked_at = o.get("revocation_checked_at", HS["revocation"]["checked_at"])
        self.revoked = set(o.get("revoked_kids", []))
        self.asked: list[dict[str, list[str]]] = []

    def __call__(self, subjects: dict[str, list[str]]) -> Any:
        self.asked.append(subjects)
        if self.unavailable:
            return None
        return {
            "checked_at": self.checked_at,
            "agents": {a: "not_revoked" for a in subjects["agent_ids"]},
            "keys": {k: "revoked" if k in self.revoked else "not_revoked" for k in subjects["kids"]},
        }


def policy(overrides: dict[str, Any] | None = None, source: RevocationSource | None = None) -> R2PeerPolicy:
    o = overrides or {}
    return R2PeerPolicy(
        trust=o.get("trust_set", HS["trust_set"]),
        revocation=source or RevocationSource(o),
        allowed_agent_ids=o.get("allowed_agent_ids"),
        now=lambda: NOW,
    )


def replay_random(*values: bytes):
    queue = list(values)

    def draw(length: int) -> bytes:
        assert queue, f"replay_random: no value left for a request of {length} bytes"
        nxt = queue.pop(0)
        assert len(nxt) == length, f"replay_random: expected a request for {len(nxt)} bytes, got {length}"
        return nxt

    return draw


def xwing_key(parts: dict[str, Any]) -> XWingPrivateKey:
    key = XWingPrivateKey(unb64(parts["ml_kem_dk_b64"]), unhex(parts["x25519_sk_hex"]))
    assert key.public_key == unb64(parts["public_key_b64"])
    return key


class ReplayKem(_Kem):
    """The recorded X-Wing values: expanded key pairs for the initiator, (public key, ciphertext, ss) for the
    responder's encapsulations. The public key checks still run before an encapsulation."""

    def __init__(self, keys: list[dict[str, Any]] | None = None, encapsulations: list[tuple[bytes, bytes, bytes]] | None = None) -> None:
        self.keys = list(keys or [])
        self.encapsulations = list(encapsulations or [])

    def keypair(self) -> XWingPrivateKey:
        return xwing_key(self.keys.pop(0))

    def encapsulate(self, public_key: bytes) -> tuple[bytes, bytes]:
        check_xwing_public_key(public_key)
        expected, ciphertext, ss = self.encapsulations.pop(0)
        assert public_key == expected, "the encapsulation is to another key than the recorded one"
        return ciphertext, ss


R = HS["randomness"]
HELLO_PK = unb64(json.loads(HS["messages"]["hello"])["kem_share"]["public_key_b64"])
WELCOME_CT = unb64(json.loads(HS["messages"]["welcome"])["kem_ciphertext_b64"])
REKEY_PK = unb64(json.loads(RK["rekey_plaintext"])["body"]["kem_share"]["public_key_b64"])
REKEY_CT = unb64(json.loads(RK["rekey_response_plaintext"])["body"]["kem_ciphertext_b64"])


def initiator(overrides: dict[str, Any] | None = None, source: RevocationSource | None = None, trace: dict[str, bytes] | None = None):
    o = overrides or {}
    i = HS["parties"]["initiator"]
    expected = o.get("expected_peer", i["expected_peer"])
    party = create_r2_initiator(
        registry=make_registry(),
        local=local_of(i),
        expected_peer=R2Pair(expected["human_id"], expected["agent_id"]),
        policy=policy(o, source),
        min_tier=i["min_security_tier"],
        requested_capabilities=i["requested_capabilities"],
    )
    _set_r2_test_hooks(
        party,
        _R2TestHooks(
            random=replay_random(unhex(R["initiator"]["nonce_bytes_hex"])),
            kem=ReplayKem(keys=[R["initiator"]["xwing"], RK["initiator_xwing"]]),
            trace=(lambda name, value: trace.__setitem__(name, value)) if trace is not None else None,
        ),
    )
    return party


def responder(overrides: dict[str, Any] | None = None, source: RevocationSource | None = None, trace: dict[str, bytes] | None = None, replay_kem: bool = True):
    o = overrides or {}
    r = HS["parties"]["responder"]
    party = create_r2_responder(
        registry=make_registry(allow_unrecorded=not replay_kem),
        locals={r["agent_id"]: local_of(r)},
        policy=policy(o, source),
        min_tier=r["min_security_tier"],
    )
    _set_r2_test_hooks(
        party,
        _R2TestHooks(
            random=replay_random(unhex(R["responder"]["nonce_bytes_hex"])),
            kem=ReplayKem(
                encapsulations=[(HELLO_PK, WELCOME_CT, unhex(R["ss_hex"])), (REKEY_PK, REKEY_CT, unhex(RK["ss_hex"]))]
            )
            if replay_kem
            else None,
            trace=(lambda name, value: trace.__setitem__(name, value)) if trace is not None else None,
        ),
    )
    return party


def text(b: bytes) -> str:
    return b.decode("utf-8")


# ── xwing ──


@pytest.mark.parametrize("case", V["xwing"]["cases"], ids=lambda c: c["name"])
def test_xwing_case(case):
    seed = unhex(case["seed_hex"])
    expanded = hashlib.shake_256(seed).digest(96)
    assert expanded.hex() == case["shake256_expanded_hex"]
    assert expanded[64:].hex() == case["x25519_sk_hex"]
    ek, dk = unb64(case["ml_kem_ek_b64"]), unb64(case["ml_kem_dk_b64"])
    # FIPS 203 dk = dk_PKE ∥ ek ∥ H(ek) ∥ z, with z = expanded[32:64] (d, expanded[0:32], needs seeded KeyGen).
    assert dk[1152:2336] == ek and dk[2336:2368] == hashlib.sha3_256(ek).digest() and dk[2368:] == expanded[32:64]
    key = xwing_key(case)
    assert key.public_key[1184:].hex() == case["x25519_pk_hex"]
    ciphertext = unb64(case["ciphertext_b64"])
    assert key.decapsulate(ciphertext).hex() == case["ss_hex"]
    # Encapsulation with eseed: the X25519 half is computed; the ML-KEM half is checked by decapsulation.
    eseed = unhex(case["eseed_hex"])
    ct_x, ss_x = x25519_encapsulate_part(eseed[32:], key.public_key[1184:])
    inputs = case["combiner_inputs"]
    assert ct_x == ciphertext[1088:] and ct_x.hex() == inputs["ct_x_hex"] and ss_x.hex() == inputs["ss_x_hex"]
    assert ml_kem_768.decaps(dk, ciphertext[:1088]).hex() == inputs["ss_m_hex"]
    assert inputs["pk_x_hex"] == case["x25519_pk_hex"]
    # A fresh (random) encapsulation to the same key round-trips.
    ct, ss = xwing_encapsulate(key.public_key)
    assert key.decapsulate(ct) == ss


@pytest.mark.parametrize("case", V["xwing"]["combiner"], ids=lambda c: c["name"])
def test_xwing_combiner(case):
    assert xwing_combiner(
        unhex(case["ss_m_hex"]), unhex(case["ss_x_hex"]), unhex(case["ct_x_hex"]), unhex(case["pk_x_hex"])
    ).hex() == case["ss_hex"]


def _key_of_seed(seed_hex: str) -> XWingPrivateKey:
    case = next(c for c in V["xwing"]["cases"] if c["seed_hex"] == seed_hex)
    return xwing_key(case)


@pytest.mark.parametrize("case", V["xwing"]["negative"], ids=lambda c: c["name"])
def test_xwing_negative(case):
    with pytest.raises(R2KemError) as caught:
        if case["operation"] == "encapsulate":
            # Fresh randomness: the refusal does not depend on it (sizes and § 7.2 come first; any ek_X
            # gives an all-zero output with a low-order pk_X).
            xwing_encapsulate(unb64(case["public_key_b64"]))
        else:
            _key_of_seed(case["seed_hex"]).decapsulate(unb64(case["ciphertext_b64"]))
    assert caught.value.code == case["expected"]


@pytest.mark.parametrize("case", V["xwing"]["variants"], ids=lambda c: c["name"])
def test_xwing_variant(case):
    assert _key_of_seed(case["seed_hex"]).decapsulate(unb64(case["ciphertext_b64"])).hex() == case["expected_ss_hex"]


@pytest.mark.parametrize("vector", V["xwing_draft"]["vectors"])
def test_xwing_draft_x25519_halves(vector):
    """Runnable part of the draft's vectors: pk_X from the seed and ct_X from the encapsulation randomness.
    pk_M, ct_M and ss need seeded ML-KEM, which pqcrypto does not offer."""
    expanded = hashlib.shake_256(unhex(vector["seed_hex"])).digest(96)
    pk, ct = unhex(vector["pk_hex"]), unhex(vector["ct_hex"])
    assert len(pk) == 1216 and len(ct) == 1120
    key_x = XWingPrivateKey(bytes(2400), expanded[64:]).public_key[1184:]
    assert key_x == pk[1184:]
    ct_x, _ss_x = x25519_encapsulate_part(unhex(vector["eseed_hex"])[32:], pk[1184:])
    assert ct_x == ct[1088:]


# ── hkdf_labels, transcript, key_schedule ──


@pytest.mark.parametrize("case", V["hkdf_labels"]["labels"], ids=lambda c: c["label"])
def test_hkdf_label(case):
    secret, context = unhex(case["secret_hex"]), unhex(case["context_hex"])
    assert hkdf_label_info(case["label"], context, case["length"]).hex() == case["info_hex"]
    assert hkdf_expand_label(secret, case["label"], context, case["length"]).hex() == case["output_hex"]


def test_hkdf_extract():
    assert V["hkdf_labels"]["prefix"] == "dcp-a2a-r2 "
    for case in V["hkdf_labels"]["extract"]:
        assert hkdf_extract(unhex(case["salt_hex"]), unhex(case["ikm_hex"])).hex() == case["prk_hex"]


def test_transcript():
    t = V["transcript"]
    entries = [unhex(e) for e in t["entries_hex"]]
    assert transcript_hash([]).hex() == t["th0_hex"]
    for k in range(1, len(entries) + 1):
        assert transcript_hash(entries[:k]).hex() == t["th_hex"][k - 1]
    # A HELLO re-encoded (reversed members, indentation, CRLF) has the same e1 = C(parse(bytes)).
    reencoded = ingest_message(utf8(t["hello_reencoded"]), R2_DEFAULTS.max_handshake_message_bytes)
    assert reencoded is not None and reencoded[1].hex() == t["hello_reencoded_e1_hex"] == t["hello_e1_hex"]
    assert canonical_bytes(json.loads(HS["messages"]["hello"])).hex() == t["hello_e1_hex"]


def test_key_schedule():
    k = V["key_schedule"]
    ss, th2, th4, th8, th9 = (unhex(k[n]) for n in ("ss_hex", "th2_hex", "th4_hex", "th8_hex", "th9_hex"))
    hs, hs_i2r, hs_r2i = handshake_secrets(ss, th2)
    assert (hs.hex(), hs_i2r.hex(), hs_r2i.hex()) == (k["hs_hex"], k["hs_i2r_hex"], k["hs_r2i_hex"])
    for secret, name in ((hs_i2r, "hs_i2r_traffic"), (hs_r2i, "hs_r2i_traffic")):
        key, iv = traffic_keys(secret)
        assert (key.hex(), iv.hex()) == (k[name]["key_hex"], k[name]["iv_hex"])
    assert finished_key(hs_i2r).hex() == k["finished_key_i_hex"]
    assert finished_key(hs_r2i).hex() == k["finished_key_r_hex"]
    assert finished_mac(hs_r2i, th4).hex() == k["finished_r_hex"]
    assert finished_mac(hs_i2r, th8).hex() == k["finished_i_hex"]
    salt, ms = next_extract(hs, bytes(32))
    assert salt.hex() == k["derived_salt_hex"] and ms.hex() == k["ms_hex"] == master_secret(hs).hex()
    ap_i2r, ap_r2i = application_secrets(ms, th9)
    assert (ap_i2r.hex(), ap_r2i.hex()) == (k["ap_i2r_hex"], k["ap_r2i_hex"])
    for secret, name in ((ap_i2r, "ap_i2r_traffic"), (ap_r2i, "ap_r2i_traffic")):
        key, iv = traffic_keys(secret)
        assert (key.hex(), iv.hex()) == (k[name]["key_hex"], k[name]["iv_hex"])
    sid = session_id_bytes(ms, th9)
    assert sid.hex() == k["sid_hex"] == k["session_id"]


# ── records ──

REC = V["records"]


@pytest.mark.parametrize("case", REC["positive"], ids=lambda c: f"{c['direction']}-{c['epoch']}-{c['seq']}")
def test_record_positive(case):
    sid = unhex(REC["sid_hex"])
    secret = unhex(REC["ap_i2r_hex"] if case["direction"] == "i2r" else REC["ap_r2i_hex"])
    key, iv = traffic_keys(secret)
    assert (key.hex(), iv.hex()) == (case["key_hex"], case["iv_hex"])
    nonce = record_nonce(iv, case["seq"])
    aad = record_aad(sid, case["direction"], case["epoch"], case["seq"])
    assert nonce.hex() == case["nonce_hex"] and aad.hex() == case["aad_hex"]
    plaintext = utf8(case["plaintext"])
    record = canonical_bytes(
        {
            "type": "A2A_RECORD",
            "session_id": REC["session_id"],
            "epoch": case["epoch"],
            "seq": case["seq"],
            "ciphertext_b64": base64.b64encode(aead_seal(key, nonce, aad, plaintext)).decode(),
        }
    )
    assert text(record) == case["record"]
    assert aead_open(key, nonce, aad, unb64(json.loads(case["record"])["ciphertext_b64"])) == plaintext


def _vector_receiver() -> R2Session:
    """A fresh responder-side session over the records' application secrets (epoch 0, window 1000), through
    the internal factory (no public API builds a session from keys)."""
    return _new_session(
        _SessionInit(
            role="responder",
            sid=unhex(REC["sid_hex"]),
            master=bytes(32),
            i2r=unhex(REC["ap_i2r_hex"]),
            r2i=unhex(REC["ap_r2i_hex"]),
            peer=SessionPair("h", "a"),
            resolved_security_tier="elevated",
            accepted_capabilities=[],
            expires_at=NOW + 3_600_000,
            rekey_interval=R2_DEFAULTS.rekey_interval,
            revocation_subjects={"agent_ids": [], "kids": []},
            revocation_source=lambda _s: None,
            revocation_checked_at=NOW,
            max_revocation_age_seconds=300,
            now=lambda: NOW,
        )
    )


@pytest.mark.parametrize("scenario", REC["negative"]["scenarios"], ids=lambda s: s["name"])
def test_record_scenario(scenario):
    session = _vector_receiver()
    for step in scenario["steps"]:
        got = "accept"
        try:
            session.receive(utf8(step["record"]))
        except R2SessionError as e:
            got = e.code
        assert got == step["expected"], step["note"]


# ── handshake: the recorded run, in both roles ──


@pytest.mark.asyncio
async def test_handshake_replays_byte_for_byte_in_both_roles():
    i_trace: dict[str, bytes] = {}
    r_trace: dict[str, bytes] = {}
    i_source, r_source = RevocationSource(), RevocationSource()
    ini = initiator(source=i_source, trace=i_trace)
    res = responder(source=r_source, trace=r_trace)

    assert text(ini.hello()) == HS["messages"]["hello"]
    welcome = await res.on_hello(utf8(HS["messages"]["hello"]))
    assert welcome.kind == "welcome", welcome.code
    assert text(welcome.data) == HS["messages"]["welcome"]
    confirm = await ini.on_welcome(utf8(HS["messages"]["welcome"]))
    assert text(confirm) == HS["messages"]["confirm"]
    established = await res.on_confirm(utf8(HS["messages"]["confirm"]))
    assert established.kind == "established", established.code
    assert text(established.data) == HS["messages"]["established"]
    i = ini.on_established(utf8(HS["messages"]["established"]))
    r = established.session
    assert r is not None

    # Every transcript hash and secret, on both sides.
    for trace in (i_trace, r_trace):
        assert [trace[f"TH{k}"].hex() for k in range(1, 10)] == HS["transcript_hashes_hex"]
        s = HS["secrets"]
        assert trace["ss"].hex() == R["ss_hex"]
        assert (trace["HS"].hex(), trace["hs_i2r"].hex(), trace["hs_r2i"].hex()) == (
            s["hs_hex"], s["hs_i2r_hex"], s["hs_r2i_hex"],
        )
        assert (trace["finished_R"].hex(), trace["finished_I"].hex()) == (s["finished_r_hex"], s["finished_i_hex"])
        assert (trace["MS"].hex(), trace["ap_i2r"].hex(), trace["ap_r2i"].hex(), trace["sid"].hex()) == (
            s["ms_hex"], s["ap_i2r_hex"], s["ap_r2i_hex"], s["sid_hex"],
        )

    # The outcome.
    out = HS["outcome"]
    assert i.session_id == r.session_id == HS["session_id"]
    assert (i.peer.human_id, i.peer.agent_id) == (out["initiator_sees"]["human_id"], out["initiator_sees"]["agent_id"])
    assert (r.peer.human_id, r.peer.agent_id) == (out["responder_sees"]["human_id"], out["responder_sees"]["agent_id"])
    assert i.resolved_security_tier == r.resolved_security_tier == out["resolved_security_tier"]
    assert list(i.accepted_capabilities) == list(r.accepted_capabilities) == out["accepted_capabilities"]
    assert i.expires_at == r.expires_at == rfc3339_epoch_ms(out["session_expires_at"])
    assert i_source.asked == [HS["revocation"]["initiator_subjects"]]
    assert r_source.asked == [HS["revocation"]["responder_subjects"]]

    # The established record opens with the recorded application secret.
    record = json.loads(HS["messages"]["established"])
    key, iv = traffic_keys(unhex(HS["secrets"]["ap_r2i_hex"]))
    opened = aead_open(key, record_nonce(iv, 0), record_aad(unhex(HS["secrets"]["sid_hex"]), "r2i", 0, 0), unb64(record["ciphertext_b64"]))
    assert opened is not None and text(opened) == HS["sealed_plaintexts"]["established"]

    # One data record each way.
    to_r, to_i = HS["records_after"]
    assert text(i.send(to_r["body"])) == to_r["record"]
    assert text(r.send(to_i["body"])) == to_i["record"]
    assert r.receive(utf8(to_r["record"])).body == to_r["body"]
    assert i.receive(utf8(to_i["record"])).body == to_i["body"]

    # The rekey, epoch 0 → 1.
    assert text(i.start_rekey()) == RK["rekey_record"]
    answered = r.receive(utf8(RK["rekey_record"]))
    assert answered.reply is not None and text(answered.reply) == RK["rekey_response_record"]
    i.receive(utf8(RK["rekey_response_record"]))
    assert i.epoch == r.epoch == 1
    assert bytes(i._master).hex() == bytes(r._master).hex() == RK["ms1_hex"]
    e1_to_r, e1_to_i = RK["records_epoch1"]
    assert text(i.send(e1_to_r["body"])) == e1_to_r["record"]
    assert text(r.send(e1_to_i["body"])) == e1_to_i["record"]
    assert r.receive(utf8(e1_to_r["record"])).body == e1_to_r["body"]
    assert i.receive(utf8(e1_to_i["record"])).body == e1_to_i["body"]
    grace = RK["grace"]
    receiver = r if grace["direction"] == "i2r" else i
    assert receiver.receive(utf8(grace["record"])).body == {"late": True}


def test_handshake_encapsulation_halves():
    """The responder's recorded encapsulation: the X25519 half from eseed, the ML-KEM half by decapsulating
    with the initiator's expanded key; together they give ss_hex (and likewise for the rekey)."""
    for xwing, eseed_hex, ciphertext, ss_hex in (
        (R["initiator"]["xwing"], R["responder"]["eseed_hex"], WELCOME_CT, R["ss_hex"]),
        (RK["initiator_xwing"], RK["responder_eseed_hex"], REKEY_CT, RK["ss_hex"]),
    ):
        key = xwing_key(xwing)
        eseed = unhex(eseed_hex)
        ct_x, ss_x = x25519_encapsulate_part(eseed[32:], key.public_key[1184:])
        assert ct_x == ciphertext[1088:]
        ss_m = ml_kem_768.decaps(unb64(xwing["ml_kem_dk_b64"]), ciphertext[:1088])
        assert xwing_combiner(ss_m, ss_x, ct_x, key.public_key[1184:]).hex() == ss_hex
        assert key.decapsulate(ciphertext).hex() == ss_hex
        assert hashlib.shake_256(unhex(xwing["seed_hex"])).digest(96).hex() == xwing["shake256_expanded_hex"]


# ── handshake_negative ──


@pytest.mark.asyncio
@pytest.mark.parametrize("case", V["handshake_negative"], ids=lambda c: c["name"])
async def test_handshake_negative(case):
    overrides = case.get("overrides")
    if case["side"] == "initiator":
        ini = initiator(overrides)
        assert text(ini.hello()) == HS["messages"]["hello"]
        with pytest.raises(R2HandshakeError) as caught:
            await ini.on_welcome(utf8(case.get("welcome", HS["messages"]["welcome"])))
        assert caught.value.code == case["expected_code"]
        assert caught.value.from_peer is False
        return
    if case["step"] == "hello":
        res = responder(overrides, replay_kem=False)
        answer = await res.on_hello(utf8(case["hello"]))
        assert (answer.kind, answer.code) == ("reject", case["expected_code"])
        assert text(answer.data) == case["expected_reject"]
        return
    res = responder(overrides)
    welcome = await res.on_hello(utf8(HS["messages"]["hello"]))
    assert text(welcome.data) == HS["messages"]["welcome"]
    answer = await res.on_confirm(utf8(case["confirm"]))
    assert (answer.kind, answer.code) == ("reject", case["expected_code"])
    assert text(answer.data) == case["expected_reject"]


@pytest.mark.asyncio
@pytest.mark.parametrize("case", V["hello_accepted"], ids=lambda c: c["name"])
async def test_hello_accepted(case):
    trace: dict[str, bytes] = {}
    res = responder(trace=trace, replay_kem=False)
    answer = await res.on_hello(utf8(case["hello"]))
    assert answer.kind == case["expected"]
    assert trace["TH1"].hex() == case["th1_hex"]


# ── rekey ──


def test_rekey_derivation():
    sid = unhex(HS["session_id"])
    key = xwing_key(RK["initiator_xwing"])
    assert key.decapsulate(REKEY_CT).hex() == RK["ss_hex"]
    th_rk = rekey_transcript_hash(sid, RK["epoch"] + 1, utf8(RK["rekey_plaintext"]), utf8(RK["rekey_response_plaintext"]))
    assert th_rk.hex() == RK["th_rk_hex"]
    ms0 = unhex(RK["ms0_hex"])
    assert ms0.hex() == HS["secrets"]["ms_hex"]
    assert next_extract(ms0, unhex(RK["ss_hex"]))[0].hex() == RK["derived_salt_hex"]
    ms1, ap_i2r, ap_r2i = rekey_secrets(ms0, unhex(RK["ss_hex"]), th_rk)
    assert (ms1.hex(), ap_i2r.hex(), ap_r2i.hex()) == (RK["ms1_hex"], RK["ap_i2r1_hex"], RK["ap_r2i1_hex"])
    for secret, name in ((ap_i2r, "ap_i2r1_traffic"), (ap_r2i, "ap_r2i1_traffic")):
        k, iv = traffic_keys(secret)
        assert (k.hex(), iv.hex()) == (RK[name]["key_hex"], RK[name]["iv_hex"])

    fc = RK["function_case"]
    th = rekey_transcript_hash(unhex(fc["sid_hex"]), fc["next_epoch"], utf8(fc["rekey_plaintext"]), utf8(fc["rekey_response_plaintext"]))
    assert th.hex() == fc["th_rk_hex"]
    assert derive_secret(unhex(fc["ms_n_hex"]), "derived", hashlib.sha256(b"").digest()).hex() == fc["derived_salt_hex"]
    ms_next, i2r, r2i = rekey_secrets(unhex(fc["ms_n_hex"]), unhex(fc["ss_hex"]), th)
    assert (ms_next.hex(), i2r.hex(), r2i.hex()) == (fc["ms_next_hex"], fc["ap_i2r_hex"], fc["ap_r2i_hex"])


def test_constants():
    c = V["constants"]
    from dcp_ai.v2 import A2A_HANDSHAKE_CONTEXT, R2_PROTOCOL, R2_SIGNATURE_SUITE, R2_SUITE

    assert (c["protocol"], c["suite"], c["signature_suite"], c["signature_context"]) == (
        R2_PROTOCOL, R2_SUITE, R2_SIGNATURE_SUITE, A2A_HANDSHAKE_CONTEXT,
    )
    assert c["labels"] == {
        "prefix": "dcp-a2a-r2 ",
        "transcript": "dcp-a2a-r2 transcript",
        "record": "dcp-a2a-r2 record",
        "rekey": "dcp-a2a-r2 rekey",
    }
