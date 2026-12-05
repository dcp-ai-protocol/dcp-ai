//! The shared vectors tests/interop/v2/a2a_r2_vectors.json (written by the TypeScript generator), replayed
//! section by section: X-Wing (and the draft's own vectors), the labeled HKDF, the transcript, the key schedule,
//! the records, the handshake in both roles with every message compared byte for byte, its negative cases, the
//! accepted HELLO variants and the rekey. Members the replay does not use (such as the informational `reason`
//! of a negative case) are ignored.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use fips204::ml_dsa_65;
use fips204::traits::{KeyGen, SerDes};
use serde_json::{json, Value};

use super::hooks::{Hooks, Randomness, Trace};
use super::primitives::{
    application_secrets, finished_key, finished_mac, handshake_secrets, hkdf_expand_label,
    hkdf_extract, hkdf_label_info, ingest_message, master_secret, next_extract, record_aad,
    record_nonce, rekey_secrets, rekey_transcript_hash, seal_record, session_id_bytes,
    traffic_keys, xwing_combiner, xwing_decapsulate, xwing_encapsulate, xwing_expand,
    xwing_ml_kem_decapsulation_key, xwing_public_key, Direction, Transcript, R2_HKDF_LABELS,
};
use super::*;
use crate::v2::admission::{PrincipalTrustStore, RevocationSubjects};
use crate::v2::session_nonce::parse_rfc3339_millis;

fn vectors() -> Value {
    let path = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/interop/v2/a2a_r2_vectors.json"
    );
    serde_json::from_str(&std::fs::read_to_string(path).expect("the a2a_r2 vectors")).expect("JSON")
}

fn s(v: &Value) -> &str {
    // The value itself is not printed: it may be a key or a secret of the vectors.
    v.as_str().expect("a string")
}

fn hx(v: &Value) -> Vec<u8> {
    hex::decode(s(v)).expect("hex")
}

fn b64d(v: &Value) -> Vec<u8> {
    BASE64.decode(s(v)).expect("base64")
}

fn arr32(v: &Value) -> [u8; 32] {
    hx(v).try_into().expect("32 bytes")
}

fn text(bytes: &[u8]) -> &str {
    std::str::from_utf8(bytes).expect("UTF-8")
}

#[test]
fn xwing_cases_combiner_negative_variants_and_draft() {
    let v = vectors();
    let x = &v["xwing"];
    for c in x["cases"].as_array().unwrap() {
        let name = s(&c["name"]);
        let seed = hx(&c["seed_hex"]);
        let pk = xwing_public_key(&seed).unwrap();
        assert_eq!(pk, b64d(&c["public_key_b64"]), "{name} public key");
        let expanded = xwing_expand(&seed);
        assert_eq!(
            hex::encode(expanded.as_slice()),
            s(&c["shake256_expanded_hex"]),
            "{name} SHAKE256"
        );
        assert_eq!(
            pk[..1184],
            b64d(&c["ml_kem_ek_b64"])[..],
            "{name} ML-KEM ek"
        );
        assert_eq!(
            xwing_ml_kem_decapsulation_key(&seed),
            b64d(&c["ml_kem_dk_b64"]),
            "{name} ML-KEM dk"
        );
        assert_eq!(
            hex::encode(&expanded[64..]),
            s(&c["x25519_sk_hex"]),
            "{name} X25519 sk"
        );
        assert_eq!(
            hex::encode(&pk[1184..]),
            s(&c["x25519_pk_hex"]),
            "{name} X25519 pk"
        );
        let eseed = hx(&c["eseed_hex"]);
        let (ct, ss) = xwing_encapsulate(&pk, &eseed).unwrap();
        assert_eq!(ct, b64d(&c["ciphertext_b64"]), "{name} ciphertext");
        assert_eq!(hex::encode(ss.as_slice()), s(&c["ss_hex"]), "{name} ss");
        assert_eq!(
            eseed,
            hx(&c["eseed_hex"]),
            "{name}: the randomness is only read"
        );
        let ss2 = xwing_decapsulate(&b64d(&c["ciphertext_b64"]), &seed).unwrap();
        assert_eq!(
            hex::encode(ss2.as_slice()),
            s(&c["ss_hex"]),
            "{name} decapsulated ss"
        );
        let ci = &c["combiner_inputs"];
        let combined = xwing_combiner(
            &hx(&ci["ss_m_hex"]),
            &hx(&ci["ss_x_hex"]),
            &hx(&ci["ct_x_hex"]),
            &hx(&ci["pk_x_hex"]),
        );
        assert_eq!(
            hex::encode(combined.as_slice()),
            s(&c["ss_hex"]),
            "{name} combiner"
        );
    }
    for c in x["combiner"].as_array().unwrap() {
        let combined = xwing_combiner(
            &hx(&c["ss_m_hex"]),
            &hx(&c["ss_x_hex"]),
            &hx(&c["ct_x_hex"]),
            &hx(&c["pk_x_hex"]),
        );
        assert_eq!(
            hex::encode(combined.as_slice()),
            s(&c["ss_hex"]),
            "combiner {}",
            s(&c["name"])
        );
    }
    let negatives = x["negative"].as_array().unwrap();
    assert!(!negatives.is_empty());
    for c in negatives {
        let error = match s(&c["operation"]) {
            "encapsulate" => {
                xwing_encapsulate(&b64d(&c["public_key_b64"]), &hx(&c["eseed_hex"])).err()
            }
            "decapsulate" => {
                xwing_decapsulate(&b64d(&c["ciphertext_b64"]), &hx(&c["seed_hex"])).err()
            }
            other => panic!("operation {other}"),
        };
        assert_eq!(
            error.map(|e| e.as_str()),
            Some(s(&c["expected"])),
            "{}",
            s(&c["name"])
        );
    }
    for c in x["variants"].as_array().unwrap() {
        let ss = xwing_decapsulate(&b64d(&c["ciphertext_b64"]), &hx(&c["seed_hex"])).unwrap();
        assert_eq!(
            hex::encode(ss.as_slice()),
            s(&c["expected_ss_hex"]),
            "{}",
            s(&c["name"])
        );
    }
    let draft = v["xwing_draft"]["vectors"].as_array().unwrap();
    assert!(!draft.is_empty());
    for (i, c) in draft.iter().enumerate() {
        let seed = hx(&c["seed_hex"]);
        let pk = xwing_public_key(&seed).unwrap();
        assert_eq!(hex::encode(&pk), s(&c["pk_hex"]), "draft {i} pk");
        let (ct, ss) = xwing_encapsulate(&pk, &hx(&c["eseed_hex"])).unwrap();
        assert_eq!(hex::encode(&ct), s(&c["ct_hex"]), "draft {i} ct");
        assert_eq!(hex::encode(ss.as_slice()), s(&c["ss_hex"]), "draft {i} ss");
        assert_eq!(
            xwing_decapsulate(&ct, &seed).unwrap(),
            ss,
            "draft {i} decapsulation"
        );
    }
}

#[test]
fn hkdf_labels_transcript_and_key_schedule() {
    let v = vectors();
    let labels = v["hkdf_labels"]["labels"].as_array().unwrap();
    let covered: Vec<&str> = labels.iter().map(|c| s(&c["label"])).collect();
    for label in R2_HKDF_LABELS {
        assert!(covered.contains(&label), "label {label} has a vector");
    }
    for c in labels {
        let (label, context, length) = (
            s(&c["label"]),
            hx(&c["context_hex"]),
            c["length"].as_u64().unwrap() as usize,
        );
        assert_eq!(
            hex::encode(hkdf_label_info(label, &context, length)),
            s(&c["info_hex"]),
            "info {label}"
        );
        let out = hkdf_expand_label(&hx(&c["secret_hex"]), label, &context, length);
        assert_eq!(
            hex::encode(out.as_slice()),
            s(&c["output_hex"]),
            "label {label}"
        );
    }
    for c in v["hkdf_labels"]["extract"].as_array().unwrap() {
        assert_eq!(
            hex::encode(hkdf_extract(Some(&hx(&c["salt_hex"])), &hx(&c["ikm_hex"])).as_slice()),
            s(&c["prk_hex"])
        );
    }

    let tr = &v["transcript"];
    let mut transcript = Transcript::new();
    for (k, (entry, th)) in tr["entries_hex"]
        .as_array()
        .unwrap()
        .iter()
        .zip(tr["th_hex"].as_array().unwrap())
        .enumerate()
    {
        assert_eq!(
            hex::encode(transcript.add(&hx(entry))),
            s(th),
            "TH({})",
            k + 1
        );
    }
    assert_eq!(
        hex::encode(Transcript::empty_hash()),
        s(&tr["th0_hex"]),
        "TH(0)"
    );
    let (_, e1) = ingest_message(
        s(&tr["hello_reencoded"]).as_bytes(),
        R2_MAX_HANDSHAKE_MESSAGE_BYTES,
    )
    .unwrap();
    assert_eq!(
        hex::encode(&e1),
        s(&tr["hello_reencoded_e1_hex"]),
        "e1 of the re-encoded HELLO"
    );
    assert_eq!(hex::encode(&e1), s(&tr["hello_e1_hex"]), "e1 of the HELLO");

    let ks = &v["key_schedule"];
    let hs = handshake_secrets(&hx(&ks["ss_hex"]), &hx(&ks["th2_hex"]));
    let (th4, th8, th9) = (hx(&ks["th4_hex"]), hx(&ks["th8_hex"]), hx(&ks["th9_hex"]));
    let eq = |got: &[u8], want: &Value, what: &str| {
        assert_eq!(hex::encode(got), s(want), "key_schedule {what}")
    };
    eq(hs.handshake.as_slice(), &ks["hs_hex"], "HS");
    eq(hs.i2r.as_slice(), &ks["hs_i2r_hex"], "hs_i2r");
    eq(hs.r2i.as_slice(), &ks["hs_r2i_hex"], "hs_r2i");
    for (secret, name) in [(&hs.i2r, "hs_i2r_traffic"), (&hs.r2i, "hs_r2i_traffic")] {
        let keys = traffic_keys(secret.as_slice());
        eq(keys.key.as_slice(), &ks[name]["key_hex"], name);
        eq(keys.iv.as_slice(), &ks[name]["iv_hex"], name);
    }
    eq(
        finished_key(hs.i2r.as_slice()).as_slice(),
        &ks["finished_key_i_hex"],
        "finished key I",
    );
    eq(
        finished_key(hs.r2i.as_slice()).as_slice(),
        &ks["finished_key_r_hex"],
        "finished key R",
    );
    eq(
        finished_mac(hs.r2i.as_slice(), &th4).as_slice(),
        &ks["finished_r_hex"],
        "finished R",
    );
    eq(
        finished_mac(hs.i2r.as_slice(), &th8).as_slice(),
        &ks["finished_i_hex"],
        "finished I",
    );
    let (derived, ms) = next_extract(hs.handshake.as_slice(), &[0u8; 32]);
    eq(derived.as_slice(), &ks["derived_salt_hex"], "derived salt");
    eq(ms.as_slice(), &ks["ms_hex"], "MS");
    eq(
        master_secret(hs.handshake.as_slice()).as_slice(),
        &ks["ms_hex"],
        "MS",
    );
    let (ap_i2r, ap_r2i) = application_secrets(ms.as_slice(), &th9);
    eq(ap_i2r.as_slice(), &ks["ap_i2r_hex"], "ap_i2r");
    eq(ap_r2i.as_slice(), &ks["ap_r2i_hex"], "ap_r2i");
    for (secret, name) in [(&ap_i2r, "ap_i2r_traffic"), (&ap_r2i, "ap_r2i_traffic")] {
        let keys = traffic_keys(secret.as_slice());
        eq(keys.key.as_slice(), &ks[name]["key_hex"], name);
        eq(keys.iv.as_slice(), &ks[name]["iv_hex"], name);
    }
    let sid = session_id_bytes(ms.as_slice(), &th9);
    eq(&sid, &ks["sid_hex"], "sid");
    assert_eq!(hex::encode(sid), s(&ks["session_id"]));
}

fn direction(d: &Value) -> Direction {
    match s(d) {
        "i2r" => Direction::I2r,
        "r2i" => Direction::R2i,
        other => panic!("direction {other}"),
    }
}

fn now_of(v: &Value) -> i64 {
    parse_rfc3339_millis(s(&v["handshake"]["now"])).unwrap()
}

#[test]
fn records_positive_and_negative() {
    let v = vectors();
    let r = &v["records"];
    let sid = arr32(&r["sid_hex"]);
    for p in r["positive"].as_array().unwrap() {
        let dir = direction(&p["direction"]);
        let secret = hx(if dir == Direction::I2r {
            &r["ap_i2r_hex"]
        } else {
            &r["ap_r2i_hex"]
        });
        let keys = traffic_keys(&secret);
        assert_eq!(hex::encode(keys.key.as_slice()), s(&p["key_hex"]));
        assert_eq!(hex::encode(keys.iv.as_slice()), s(&p["iv_hex"]));
        let (epoch, seq) = (
            p["epoch"].as_u64().unwrap() as u32,
            p["seq"].as_u64().unwrap(),
        );
        assert_eq!(
            hex::encode(record_nonce(&keys.iv, seq)),
            s(&p["nonce_hex"]),
            "nonce"
        );
        assert_eq!(
            hex::encode(record_aad(&sid, dir, epoch, seq)),
            s(&p["aad_hex"]),
            "AAD"
        );
        let record = seal_record(&keys, &sid, dir, epoch, seq, s(&p["plaintext"]).as_bytes());
        assert_eq!(text(&record), s(&p["record"]), "record");
    }
    let now = now_of(&v);
    let scenarios = r["negative"]["scenarios"].as_array().unwrap();
    assert!(!scenarios.is_empty());
    for scenario in scenarios {
        let mut session = R2Session::from_secrets_for_tests(
            true,
            sid,
            arr32(&r["ap_i2r_hex"]),
            arr32(&r["ap_r2i_hex"]),
            now,
        );
        for (n, step) in scenario["steps"].as_array().unwrap().iter().enumerate() {
            let got = match session.receive(s(&step["record"]).as_bytes()) {
                Ok(_) => "accept",
                Err(R2Error::Session { code, .. }) => code.as_str(),
                Err(other) => panic!("{}: step {n}: {other}", s(&scenario["name"])),
            };
            assert_eq!(
                got,
                s(&step["expected"]),
                "{} step {n} ({})",
                s(&scenario["name"]),
                step["note"]
            );
        }
    }
}

// ── The handshake run ──

/// A key of the vectors from its seed, checked against its public key.
fn key(k: &Value) -> R2KeyMaterial {
    let seed = arr32(&k["seed_hex"]);
    let (secret, public) = match s(&k["alg"]) {
        "ed25519" => {
            let signing = ed25519_dalek::SigningKey::from_bytes(&seed);
            (
                signing.to_keypair_bytes().to_vec(),
                signing.verifying_key().to_bytes().to_vec(),
            )
        }
        "ml-dsa-65" => {
            let (pk, sk) = ml_dsa_65::KG::keygen_from_seed(&seed);
            (sk.into_bytes().to_vec(), pk.into_bytes().to_vec())
        }
        other => panic!("alg {other}"),
    };
    assert_eq!(
        BASE64.encode(&public),
        s(&k["public_key_b64"]),
        "the seed gives the public key"
    );
    R2KeyMaterial {
        kid: s(&k["kid"]).to_string(),
        secret_key_b64: BASE64.encode(secret),
        public_key_b64: s(&k["public_key_b64"]).to_string(),
    }
}

fn local(party: &Value) -> R2LocalIdentity {
    R2LocalIdentity {
        agent_id: s(&party["agent_id"]).to_string(),
        human_id: s(&party["human_id"]).to_string(),
        signed_bundle: party["signed_bundle"].clone(),
        classical_key: key(&party["agent_keys"]["classical"]),
        pq_key: key(&party["agent_keys"]["pq"]),
    }
}

/// The revocation source of the vectors: every subject not_revoked as of checked_at, with the case overrides.
#[derive(Clone, Default)]
struct Revocation {
    checked_at: String,
    revoked: Vec<String>,
    unavailable: bool,
    asked: Arc<Mutex<Vec<RevocationSubjects>>>,
}

impl Revocation {
    fn source(&self) -> R2RevocationSource {
        let this = self.clone();
        Arc::new(move |subjects: &RevocationSubjects| {
            this.asked.lock().unwrap().push(subjects.clone());
            if this.unavailable {
                return None;
            }
            let agents: serde_json::Map<String, Value> = subjects
                .agent_ids
                .iter()
                .map(|id| (id.clone(), json!("not_revoked")))
                .collect();
            let keys: serde_json::Map<String, Value> = subjects
                .kids
                .iter()
                .map(|kid| {
                    (
                        kid.clone(),
                        json!(if this.revoked.contains(kid) {
                            "revoked"
                        } else {
                            "not_revoked"
                        }),
                    )
                })
                .collect();
            Some(json!({"checked_at": this.checked_at, "agents": agents, "keys": keys}))
        })
    }
}

struct Run {
    v: Value,
    now: i64,
}

struct Overrides {
    expected_peer: Option<R2Pair>,
    trust: Option<Value>,
    revocation: Revocation,
    allowed: Option<HashMap<String, Vec<String>>>,
}

impl Run {
    fn new() -> Self {
        let v = vectors();
        let now = now_of(&v);
        Run { v, now }
    }

    fn h(&self) -> &Value {
        &self.v["handshake"]
    }

    fn message(&self, name: &str) -> &[u8] {
        s(&self.h()["messages"][name]).as_bytes()
    }

    fn overrides(&self, case: &Value) -> Overrides {
        let mut o = Overrides {
            expected_peer: None,
            trust: None,
            revocation: Revocation {
                checked_at: s(&self.h()["revocation"]["checked_at"]).into(),
                ..Default::default()
            },
            allowed: None,
        };
        let Some(map) = case.get("overrides").and_then(Value::as_object) else {
            return o;
        };
        for (k, val) in map {
            match k.as_str() {
                "expected_peer" => {
                    o.expected_peer = Some(R2Pair {
                        human_id: s(&val["human_id"]).into(),
                        agent_id: s(&val["agent_id"]).into(),
                    })
                }
                "trust_set" => o.trust = Some(val.clone()),
                "revoked_kids" => {
                    o.revocation.revoked = val
                        .as_array()
                        .unwrap()
                        .iter()
                        .map(|k| s(k).to_string())
                        .collect()
                }
                "revocation_checked_at" => o.revocation.checked_at = s(val).into(),
                "revocation" => {
                    assert!(val.is_null(), "revocation override {val}");
                    o.revocation.unavailable = true;
                }
                "allowed_agent_ids" => {
                    o.allowed = Some(
                        val.as_object()
                            .unwrap()
                            .iter()
                            .map(|(h, ids)| {
                                (
                                    h.clone(),
                                    ids.as_array()
                                        .unwrap()
                                        .iter()
                                        .map(|i| s(i).to_string())
                                        .collect(),
                                )
                            })
                            .collect(),
                    )
                }
                other => panic!("unknown override {other}"),
            }
        }
        o
    }

    fn policy(&self, o: &Overrides) -> R2PeerPolicy {
        let trust =
            PrincipalTrustStore::from_json(o.trust.as_ref().unwrap_or(&self.h()["trust_set"]))
                .unwrap();
        let now = self.now;
        R2PeerPolicy {
            allowed_agent_ids: o.allowed.clone(),
            now: Some(Arc::new(move || now)),
            ..R2PeerPolicy::new(trust, o.revocation.source())
        }
    }

    fn hooks(trace: &Trace) -> Hooks {
        Hooks {
            deterministic_pq: true,
            trace: Some(trace.clone()),
            ..Hooks::default()
        }
    }

    fn initiator(&self, o: &Overrides, trace: &Trace) -> R2Initiator {
        let i = &self.h()["parties"]["initiator"];
        let expected = o.expected_peer.clone().unwrap_or_else(|| R2Pair {
            human_id: s(&i["expected_peer"]["human_id"]).into(),
            agent_id: s(&i["expected_peer"]["agent_id"]).into(),
        });
        let mut ini = R2Initiator::new(R2InitiatorOptions {
            local: local(i),
            expected_peer: expected,
            policy: self.policy(o),
            min_tier: R2SecurityTier::parse(s(&i["min_security_tier"])).unwrap(),
            requested_capabilities: i["requested_capabilities"]
                .as_array()
                .unwrap()
                .iter()
                .map(|c| s(c).to_string())
                .collect(),
        })
        .unwrap();
        let r = &self.h()["randomness"]["initiator"];
        ini.set_test_hooks(
            Self::hooks(trace),
            Randomness::replay(vec![
                hx(&r["xwing_seed_hex"]),
                hx(&r["nonce_bytes_hex"]),
                hx(&self.v["rekey"]["initiator_xwing_seed_hex"]),
            ]),
        );
        ini
    }

    fn responder(&self, o: &Overrides, trace: &Trace) -> R2Responder {
        let r = &self.h()["parties"]["responder"];
        let mut res = R2Responder::new(R2ResponderOptions {
            locals: vec![local(r)],
            policy: self.policy(o),
            min_tier: R2SecurityTier::parse(s(&r["min_security_tier"])).unwrap(),
            accept_peer: None,
            accept_capabilities: None,
        })
        .unwrap();
        let rnd = &self.h()["randomness"]["responder"];
        res.set_test_hooks(
            Self::hooks(trace),
            Randomness::replay(vec![
                hx(&rnd["nonce_bytes_hex"]),
                hx(&rnd["eseed_hex"]),
                hx(&self.v["rekey"]["responder_eseed_hex"]),
            ]),
        );
        res
    }
}

fn traced(trace: &Trace, name: &str) -> Vec<u8> {
    trace
        .lock()
        .unwrap()
        .iter()
        .find(|(n, _)| n == name)
        .map(|(_, v)| v.clone())
        .unwrap_or_else(|| panic!("trace {name}"))
}

fn subjects_eq(got: &RevocationSubjects, want: &Value, what: &str) {
    let list = |v: &Value| {
        v.as_array()
            .unwrap()
            .iter()
            .map(|x| s(x).to_string())
            .collect::<Vec<_>>()
    };
    assert_eq!(got.agent_ids, list(&want["agent_ids"]), "{what} agent ids");
    assert_eq!(got.kids, list(&want["kids"]), "{what} kids");
}

#[test]
fn handshake_replays_in_both_roles_with_records_and_rekey() {
    let run = Run::new();
    let h = run.h();
    let none = serde_json::Value::Null;
    let (i_trace, r_trace) = (Trace::default(), Trace::default());
    let (io, ro) = (run.overrides(&none), run.overrides(&none));
    let mut ini = run.initiator(&io, &i_trace);
    let mut res = run.responder(&ro, &r_trace);

    let hello = ini.hello().unwrap();
    assert_eq!(text(&hello), text(run.message("hello")), "HELLO");
    let welcome = match res.on_hello(run.message("hello")).unwrap() {
        R2HelloOutcome::Welcome(bytes) => bytes,
        other => panic!("the responder refuses the recorded HELLO: {other:?}"),
    };
    assert_eq!(text(&welcome), text(run.message("welcome")), "WELCOME");
    let confirm = ini.on_welcome(run.message("welcome")).unwrap();
    assert_eq!(text(&confirm), text(run.message("confirm")), "CONFIRM");
    let (established, mut rs) = match res.on_confirm(run.message("confirm")).unwrap() {
        R2ConfirmOutcome::Established { bytes, session } => (bytes, session),
        other => panic!("the responder refuses the recorded CONFIRM: {other:?}"),
    };
    assert_eq!(
        text(&established),
        text(run.message("established")),
        "established record"
    );
    let mut is = ini.on_established(run.message("established")).unwrap();

    // Every transcript hash and secret.
    let hashes: Vec<String> = h["transcript_hashes_hex"]
        .as_array()
        .unwrap()
        .iter()
        .map(|x| s(x).to_string())
        .collect();
    assert_eq!(hashes.len(), 9);
    for (who, got) in [
        ("initiator", ini.transcript_hashes()),
        ("responder", res.transcript_hashes()),
    ] {
        assert_eq!(
            got.iter().map(hex::encode).collect::<Vec<_>>(),
            hashes,
            "{who} TH(1..9)"
        );
    }
    let secrets = &h["secrets"];
    for (name, key) in [
        ("HS", "hs_hex"),
        ("hs_i2r", "hs_i2r_hex"),
        ("hs_r2i", "hs_r2i_hex"),
        ("finished_R", "finished_r_hex"),
        ("finished_I", "finished_i_hex"),
        ("MS", "ms_hex"),
        ("ap_i2r", "ap_i2r_hex"),
        ("ap_r2i", "ap_r2i_hex"),
        ("sid", "sid_hex"),
    ] {
        assert_eq!(
            hex::encode(traced(&i_trace, name)),
            s(&secrets[key]),
            "initiator {name}"
        );
        assert_eq!(
            hex::encode(traced(&r_trace, name)),
            s(&secrets[key]),
            "responder {name}"
        );
    }
    assert_eq!(
        hex::encode(traced(&r_trace, "ss")),
        s(&h["randomness"]["ss_hex"]),
        "ss"
    );
    assert_eq!(
        hex::encode(traced(&i_trace, "ss")),
        s(&h["randomness"]["ss_hex"]),
        "ss at the initiator"
    );

    // The outcome.
    let session_id = s(&h["session_id"]);
    assert_eq!(is.session_id(), session_id);
    assert_eq!(rs.session_id(), session_id);
    let out = &h["outcome"];
    let pair = |p: &Value| R2Pair {
        human_id: s(&p["human_id"]).into(),
        agent_id: s(&p["agent_id"]).into(),
    };
    assert_eq!(is.peer(), &pair(&out["initiator_sees"]));
    assert_eq!(rs.peer(), &pair(&out["responder_sees"]));
    assert_eq!(
        is.resolved_security_tier().as_str(),
        s(&out["resolved_security_tier"])
    );
    let caps: Vec<String> = out["accepted_capabilities"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| s(c).to_string())
        .collect();
    assert_eq!(is.accepted_capabilities(), caps.as_slice());
    assert_eq!(rs.accepted_capabilities(), caps.as_slice());
    let expires = parse_rfc3339_millis(s(&out["session_expires_at"])).unwrap();
    assert_eq!((is.expires_at_ms(), rs.expires_at_ms()), (expires, expires));
    subjects_eq(
        &io.revocation.asked.lock().unwrap()[0],
        &h["revocation"]["initiator_subjects"],
        "initiator",
    );
    subjects_eq(
        &ro.revocation.asked.lock().unwrap()[0],
        &h["revocation"]["responder_subjects"],
        "responder",
    );
    let established_plaintext: Value =
        serde_json::from_str(s(&h["sealed_plaintexts"]["established"])).unwrap();
    assert_eq!(established_plaintext["body"]["session_id"], session_id);
    assert_eq!(hex::encode(is.master_secret()), s(&secrets["ms_hex"]));
    assert_eq!(hex::encode(rs.master_secret()), s(&secrets["ms_hex"]));

    // One data record each way.
    for rec in h["records_after"].as_array().unwrap() {
        let to_responder = s(&rec["direction"]) == "i2r";
        let (from, to) = if to_responder {
            (&mut is, &mut rs)
        } else {
            (&mut rs, &mut is)
        };
        assert_eq!(
            text(&from.send(&rec["body"]).unwrap()),
            s(&rec["record"]),
            "data record {}",
            rec["direction"]
        );
        let got = to.receive(s(&rec["record"]).as_bytes()).unwrap();
        assert_eq!(got.content_type, R2ContentType::Data);
        assert_eq!(Value::Object(got.body), rec["body"]);
    }

    // The rekey of this session, epoch 0 → 1.
    let rk = &run.v["rekey"];
    assert_eq!(
        text(&is.start_rekey().unwrap()),
        s(&rk["rekey_record"]),
        "rekey record"
    );
    let answered = rs.receive(s(&rk["rekey_record"]).as_bytes()).unwrap();
    assert_eq!(answered.content_type, R2ContentType::Rekey);
    assert_eq!(
        text(answered.reply.as_deref().unwrap()),
        s(&rk["rekey_response_record"]),
        "rekey_response"
    );
    let finished = is
        .receive(s(&rk["rekey_response_record"]).as_bytes())
        .unwrap();
    assert_eq!(finished.content_type, R2ContentType::RekeyResponse);
    assert_eq!((is.epoch(), rs.epoch()), (1, 1));
    assert_eq!(hex::encode(is.master_secret()), s(&rk["ms1_hex"]), "MS[1]");
    assert_eq!(
        hex::encode(rs.master_secret()),
        s(&rk["ms1_hex"]),
        "MS[1] at the responder"
    );
    for rec in rk["records_epoch1"].as_array().unwrap() {
        let to_responder = s(&rec["direction"]) == "i2r";
        let (from, to) = if to_responder {
            (&mut is, &mut rs)
        } else {
            (&mut rs, &mut is)
        };
        assert_eq!(
            text(&from.send(&rec["body"]).unwrap()),
            s(&rec["record"]),
            "epoch-1 record {}",
            rec["direction"]
        );
        assert_eq!(
            Value::Object(to.receive(s(&rec["record"]).as_bytes()).unwrap().body),
            rec["body"]
        );
    }
    let grace = &rk["grace"];
    let receiver = if s(&grace["direction"]) == "i2r" {
        &mut rs
    } else {
        &mut is
    };
    let late = receiver
        .receive(s(&grace["record"]).as_bytes())
        .expect("an epoch-0 record within the grace period");
    assert_eq!(Value::Object(late.body), json!({"late": true}));
}

#[test]
fn handshake_negative_cases_fail_with_their_code() {
    let run = Run::new();
    let cases = run.v["handshake_negative"].as_array().unwrap();
    assert!(!cases.is_empty());
    for c in cases {
        let name = s(&c["name"]);
        let want = s(&c["expected_code"]);
        let o = run.overrides(c);
        let trace = Trace::default();
        match (s(&c["side"]), s(&c["step"])) {
            ("initiator", "welcome") => {
                let mut ini = run.initiator(&o, &trace);
                assert_eq!(
                    text(&ini.hello().unwrap()),
                    text(run.message("hello")),
                    "{name}"
                );
                let welcome = c
                    .get("welcome")
                    .and_then(Value::as_str)
                    .map(str::as_bytes)
                    .unwrap_or(run.message("welcome"));
                match ini.on_welcome(welcome) {
                    Err(R2Error::Handshake {
                        code,
                        from_peer: false,
                        ..
                    }) => assert_eq!(code.as_str(), want, "{name}"),
                    other => panic!("{name}: {other:?}, want {want}"),
                }
            }
            ("responder", "hello") => {
                let mut res = run.responder(&o, &trace);
                match res.on_hello(s(&c["hello"]).as_bytes()).unwrap() {
                    R2HelloOutcome::Reject { bytes, code, .. } => {
                        assert_eq!(code.as_str(), want, "{name}");
                        assert_eq!(text(&bytes), s(&c["expected_reject"]), "{name}");
                    }
                    other => panic!("{name}: {other:?}, want {want}"),
                }
            }
            ("responder", "confirm") => {
                let mut res = run.responder(&o, &trace);
                match res.on_hello(run.message("hello")).unwrap() {
                    R2HelloOutcome::Welcome(bytes) => {
                        assert_eq!(text(&bytes), text(run.message("welcome")), "{name}")
                    }
                    other => panic!("{name}: {other:?}"),
                }
                match res.on_confirm(s(&c["confirm"]).as_bytes()).unwrap() {
                    R2ConfirmOutcome::Reject { bytes, code, .. } => {
                        assert_eq!(code.as_str(), want, "{name}");
                        assert_eq!(text(&bytes), s(&c["expected_reject"]), "{name}");
                    }
                    other => panic!("{name}: {other:?}, want {want}"),
                }
            }
            (side, step) => panic!("{name}: side {side} step {step}"),
        }
    }
}

#[test]
fn hello_variants_are_accepted_and_hashed() {
    let run = Run::new();
    for c in run.v["hello_accepted"].as_array().unwrap() {
        let mut res = run.responder(&run.overrides(&Value::Null), &Trace::default());
        let outcome = res.on_hello(s(&c["hello"]).as_bytes()).unwrap();
        assert!(
            matches!(outcome, R2HelloOutcome::Welcome(_)),
            "{}: {outcome:?}",
            s(&c["name"])
        );
        assert_eq!(s(&c["expected"]), "welcome");
        assert_eq!(
            hex::encode(res.transcript_hashes()[0]),
            s(&c["th1_hex"]),
            "{} TH(1)",
            s(&c["name"])
        );
    }
}

#[test]
fn rekey_derivation() {
    let v = vectors();
    let rk = &v["rekey"];
    let sid = hx(&v["handshake"]["session_id"]);
    let pk = xwing_public_key(&hx(&rk["initiator_xwing_seed_hex"])).unwrap();
    let xw = &rk["initiator_xwing"];
    assert_eq!(pk, b64d(&xw["public_key_b64"]), "rekey X-Wing public key");
    assert_eq!(
        xwing_ml_kem_decapsulation_key(&hx(&xw["seed_hex"])),
        b64d(&xw["ml_kem_dk_b64"])
    );
    let (_, ss) = xwing_encapsulate(&pk, &hx(&rk["responder_eseed_hex"])).unwrap();
    assert_eq!(hex::encode(ss.as_slice()), s(&rk["ss_hex"]), "rekey ss");
    let check = |c: &Value, ms_n: &str, ss: &[u8], sid: &[u8], next: u32, names: [&str; 6]| {
        let th_rk = rekey_transcript_hash(
            sid,
            next,
            s(&c[names[0]]).as_bytes(),
            s(&c[names[1]]).as_bytes(),
        );
        assert_eq!(hex::encode(th_rk), s(&c["th_rk_hex"]), "TH_rk");
        let (salt, _) = next_extract(&hx(&c[ms_n]), ss);
        assert_eq!(
            hex::encode(salt.as_slice()),
            s(&c["derived_salt_hex"]),
            "derived salt"
        );
        let (ms, i2r, r2i) = rekey_secrets(&hx(&c[ms_n]), ss, &th_rk);
        assert_eq!(hex::encode(ms.as_slice()), s(&c[names[2]]), "MS[n+1]");
        assert_eq!(hex::encode(i2r.as_slice()), s(&c[names[3]]), "ap_i2r[n+1]");
        assert_eq!(hex::encode(r2i.as_slice()), s(&c[names[4]]), "ap_r2i[n+1]");
        let _ = names[5];
    };
    check(
        rk,
        "ms0_hex",
        ss.as_slice(),
        &sid,
        1,
        [
            "rekey_plaintext",
            "rekey_response_plaintext",
            "ms1_hex",
            "ap_i2r1_hex",
            "ap_r2i1_hex",
            "",
        ],
    );
    for (name, traffic) in [
        ("ap_i2r1_hex", "ap_i2r1_traffic"),
        ("ap_r2i1_hex", "ap_r2i1_traffic"),
    ] {
        let keys = traffic_keys(&hx(&rk[name]));
        assert_eq!(hex::encode(keys.key.as_slice()), s(&rk[traffic]["key_hex"]));
        assert_eq!(hex::encode(keys.iv.as_slice()), s(&rk[traffic]["iv_hex"]));
    }
    let fc = &rk["function_case"];
    check(
        fc,
        "ms_n_hex",
        &hx(&fc["ss_hex"]),
        &hx(&fc["sid_hex"]),
        fc["next_epoch"].as_u64().unwrap() as u32,
        [
            "rekey_plaintext",
            "rekey_response_plaintext",
            "ms_next_hex",
            "ap_i2r_hex",
            "ap_r2i_hex",
            "",
        ],
    );
}
