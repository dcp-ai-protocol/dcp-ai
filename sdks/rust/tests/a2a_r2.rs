//! DCP-04 handshake revision 2 (`dcp-a2a/r2`) through the public API only, with real randomness: a full
//! handshake between two agents with signed V2 bundles, a trust set and a revocation source; records both
//! ways, rekey, close, the lifetime cap and revocation during the session; and the handshake failures that a
//! configuration or the wire can produce (the shared vectors, with their recorded faulty messages, are replayed
//! by the crate's unit tests).

use std::sync::atomic::{AtomicI64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use dcp_ai::providers::ed25519::Ed25519Provider;
use dcp_ai::providers::ml_dsa_65::MlDsa65Provider;
use dcp_ai::v2::a2a_r2::{
    R2CloseReason, R2ConfirmOutcome, R2ContentType, R2Error, R2HelloOutcome, R2Initiator,
    R2InitiatorOptions, R2KeyMaterial, R2LocalIdentity, R2Pair, R2PeerPolicy, R2RejectReason,
    R2Responder, R2ResponderOptions, R2RevocationCheck, R2SecurityTier, R2Session,
};
use dcp_ai::v2::admission::{PrincipalTrustStore, RevocationSubjects};
use dcp_ai::v2::bundle::{build_bundle_v2, sign_bundle_v2};
use dcp_ai::v2::canonicalize::canonicalize_v2;
use dcp_ai::v2::composite_ops::{composite_sign, CompositeKeyInfo};
use dcp_ai::v2::crypto_provider::CryptoProvider;
use dcp_ai::v2::domain_separation::{
    CTX_AGENT_PASSPORT, CTX_INTENT, CTX_POLICY_DECISION, CTX_RESPONSIBLE_PRINCIPAL,
};
use dcp_ai::v2::session_nonce::parse_rfc3339_millis;
use dcp_ai::v2::signed_payload::{prepare_payload, SignedPayload};
use serde_json::{json, Value};

const NOW: &str = "2026-12-01T10:00:00Z";
const ISSUED: &str = "2026-12-01T09:00:00Z";
const EXPIRES: &str = "2026-12-02T09:00:00Z";
const HASH: &str = "sha256:1111111111111111111111111111111111111111111111111111111111111111";

fn ms(t: &str) -> i64 {
    parse_rfc3339_millis(t).unwrap()
}

/// An instant as RFC 3339 UTC with whole seconds.
fn iso(ms: i64) -> String {
    let secs = ms.div_euclid(1000);
    let (days, tod) = (secs.div_euclid(86_400), secs.rem_euclid(86_400));
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!(
        "{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}Z",
        tod / 3600,
        tod % 3600 / 60,
        tod % 60
    )
}

// ── Parties ──

fn key(p: &dyn CryptoProvider) -> CompositeKeyInfo {
    let k = p.generate_keypair().unwrap();
    CompositeKeyInfo {
        kid: k.kid,
        alg: p.alg().into(),
        secret_key_b64: k.secret_key_b64,
        public_key_b64: k.public_key_b64,
    }
}

fn entries(keys: &[&CompositeKeyInfo; 2], expires_at: Value) -> Value {
    json!(keys
        .iter()
        .map(|k| json!({
            "kid": k.kid, "alg": k.alg, "public_key_b64": k.public_key_b64, "status": "active",
            "created_at": "2026-11-01T00:00:00Z", "expires_at": expires_at,
        }))
        .collect::<Vec<_>>())
}

fn sign(context: &str, payload: Value, keys: &[&CompositeKeyInfo; 2]) -> SignedPayload {
    let (bytes, payload_hash) = prepare_payload(&payload).unwrap();
    let composite_sig = composite_sign(
        &Ed25519Provider,
        &MlDsa65Provider,
        context,
        &bytes,
        keys[0],
        keys[1],
    )
    .unwrap();
    SignedPayload {
        payload,
        payload_hash,
        composite_sig,
    }
}

struct Party {
    pair: R2Pair,
    local: R2LocalIdentity,
    principal: [CompositeKeyInfo; 2],
}

/// A party with fresh keys and a signed V2 bundle whose manifest gets `manifest` (session window by default).
fn party(
    human_id: &str,
    agent_id: &str,
    capabilities: &[&str],
    manifest: &[(&str, Value)],
) -> Party {
    let (hc, hp, ac, ap) = (
        key(&Ed25519Provider),
        key(&MlDsa65Provider),
        key(&Ed25519Provider),
        key(&MlDsa65Provider),
    );
    let (human, agent) = ([&hc, &hp], [&ac, &ap]);
    let nonce = format!("{:0>64}", hex::encode(agent_id.as_bytes()))
        .chars()
        .rev()
        .take(64)
        .collect::<String>();
    let nonce: String = nonce
        .chars()
        .map(|c| {
            if c.is_ascii_hexdigit() {
                c.to_ascii_lowercase()
            } else {
                'a'
            }
        })
        .collect();
    let rpr = sign(
        CTX_RESPONSIBLE_PRINCIPAL,
        json!({
            "dcp_version": "2.0", "human_id": human_id, "session_nonce": nonce, "binding_keys": entries(&human, Value::Null),
            "legal_name": "Test Principal", "entity_type": "organization", "jurisdiction": "US-CA",
            "liability_mode": "owner_responsible", "override_rights": true,
            "issued_at": "2026-11-01T00:00:00Z", "expires_at": null,
        }),
        &human,
    );
    let passport = sign(
        CTX_AGENT_PASSPORT,
        json!({
            "dcp_version": "2.0", "agent_id": agent_id, "session_nonce": nonce,
            "keys": entries(&agent, json!("2027-12-01T00:00:00Z")),
            "principal_binding_reference": human_id, "status": "active", "capabilities": capabilities,
            "risk_tier": "medium", "created_at": "2026-11-01T00:00:00Z",
        }),
        &agent,
    );
    let intent = sign(
        CTX_INTENT,
        json!({
            "dcp_version": "2.0", "intent_id": format!("intent:{agent_id}"), "session_nonce": nonce,
            "agent_id": agent_id, "human_id": human_id, "timestamp": "2026-12-01T09:00:01Z", "action_type": "api_call",
            "target": {"channel": "api"}, "data_classes": [], "estimated_impact": "low", "requires_consent": false,
        }),
        &agent,
    );
    let policy = sign(
        CTX_POLICY_DECISION,
        json!({
            "dcp_version": "2.0", "intent_id": format!("intent:{agent_id}"), "session_nonce": nonce, "risk_score": 100,
            "decision": "approve", "reasons": ["A2A session"], "required_confirmation": null,
            "applied_policy_hash": format!("sha256:{}", "0".repeat(64)), "timestamp": "2026-12-01T09:00:02Z",
        }),
        &agent,
    );
    let entry = json!({
        "dcp_version": "2.0", "audit_id": format!("audit:{agent_id}"), "session_nonce": nonce, "prev_hash": "GENESIS",
        "hash_alg": "sha256", "timestamp": "2026-12-01T09:00:03Z", "intent_id": format!("intent:{agent_id}"),
        "intent_hash": intent.payload_hash, "agent_id": agent_id, "human_id": human_id,
        "policy_decision": "approved", "outcome": "done", "evidence": {}, "pq_checkpoint_ref": null,
    });
    let mut bundle = build_bundle_v2(&rpr, &passport, &intent, &policy, &[entry], &nonce).unwrap();
    bundle["manifest"]["session_issued_at"] = json!(ISSUED);
    bundle["manifest"]["session_expires_at"] = json!(EXPIRES);
    for (k, v) in manifest {
        bundle["manifest"][*k] = v.clone();
    }
    let signed_bundle = sign_bundle_v2(bundle, &hc, &hp).unwrap();
    assert!(canonicalize_v2(&signed_bundle).is_ok());
    let material = |k: &CompositeKeyInfo| R2KeyMaterial {
        kid: k.kid.clone(),
        secret_key_b64: k.secret_key_b64.clone(),
        public_key_b64: k.public_key_b64.clone(),
    };
    Party {
        pair: R2Pair {
            human_id: human_id.into(),
            agent_id: agent_id.into(),
        },
        local: R2LocalIdentity {
            agent_id: agent_id.into(),
            human_id: human_id.into(),
            signed_bundle,
            classical_key: material(&ac),
            pq_key: material(&ap),
        },
        principal: [hc, hp],
    }
}

fn trust(parties: &[&Party]) -> PrincipalTrustStore {
    let principals: Vec<Value> = parties
        .iter()
        .map(|p| {
            json!({
                "human_id": p.pair.human_id,
                "keys": p.principal.iter().map(|k| json!({
                    "kid": k.kid, "alg": k.alg, "public_key_b64": k.public_key_b64, "status": "active",
                })).collect::<Vec<_>>(),
            })
        })
        .collect();
    PrincipalTrustStore::from_json(
        &json!({"trust_set_version": "a2a-r2-test", "principals": principals}),
    )
    .unwrap()
}

// ── Environment: clock and revocation source ──

#[derive(Default)]
struct Revocation {
    checked_at: i64,
    revoked: Vec<String>,
    unavailable: bool,
    /// The source panics (a broken callback): counted as a source that cannot answer.
    panics: bool,
    calls: usize,
}

#[derive(Clone)]
struct Env {
    clock: Arc<AtomicI64>,
    revocation: Arc<Mutex<Revocation>>,
}

impl Env {
    fn new() -> Self {
        Env {
            clock: Arc::new(AtomicI64::new(ms(NOW))),
            revocation: Arc::new(Mutex::new(Revocation {
                checked_at: ms(NOW) - 60_000,
                ..Default::default()
            })),
        }
    }

    fn advance(&self, ms: i64) {
        self.clock.fetch_add(ms, Ordering::SeqCst);
    }

    fn now(&self) -> i64 {
        self.clock.load(Ordering::SeqCst)
    }

    /// A fresh snapshot from now on.
    fn refresh(&self) {
        self.revocation.lock().unwrap().checked_at = self.now();
    }

    fn policy(&self, trust: PrincipalTrustStore) -> R2PeerPolicy {
        let clock = self.clock.clone();
        let revocation = self.revocation.clone();
        R2PeerPolicy {
            now: Some(Arc::new(move || clock.load(Ordering::SeqCst))),
            ..R2PeerPolicy::new(
                trust,
                Arc::new(move |subjects: &RevocationSubjects| {
                    let mut r = revocation.lock().unwrap();
                    r.calls += 1;
                    if r.panics {
                        drop(r); // not poisoned for the rest of the test
                        panic!("a broken revocation source");
                    }
                    if r.unavailable {
                        return None;
                    }
                    let status = |id: &String| {
                        if r.revoked.contains(id) {
                            "revoked"
                        } else {
                            "not_revoked"
                        }
                    };
                    let agents: serde_json::Map<String, Value> = subjects
                        .agent_ids
                        .iter()
                        .map(|id| (id.clone(), json!(status(id))))
                        .collect();
                    let keys: serde_json::Map<String, Value> = subjects
                        .kids
                        .iter()
                        .map(|id| (id.clone(), json!(status(id))))
                        .collect();
                    Some(json!({"checked_at": iso(r.checked_at), "agents": agents, "keys": keys}))
                }),
            )
        }
    }
}

struct World {
    env: Env,
    i: Party,
    r: Party,
}

impl World {
    fn new() -> Self {
        World {
            env: Env::new(),
            i: party(
                "human:globex-inc",
                "agent:globex-sales-002",
                &["api_call", "payments"],
                &[],
            ),
            r: party(
                "human:acme-corp",
                "agent:acme-purchasing-001",
                &["api_call"],
                &[],
            ),
        }
    }

    fn initiator_with(&self, policy: R2PeerPolicy, expected: R2Pair) -> R2Initiator {
        R2Initiator::new(R2InitiatorOptions {
            local: self.i.local.clone(),
            expected_peer: expected,
            policy,
            min_tier: R2SecurityTier::Elevated,
            requested_capabilities: vec!["api_call".into(), "payments".into()],
        })
        .unwrap()
    }

    fn initiator(&self) -> R2Initiator {
        self.initiator_with(
            self.env.policy(trust(&[&self.i, &self.r])),
            self.r.pair.clone(),
        )
    }

    fn responder_with(&self, options: impl FnOnce(&mut R2ResponderOptions)) -> R2Responder {
        let mut o = R2ResponderOptions {
            locals: vec![self.r.local.clone()],
            policy: self.env.policy(trust(&[&self.i, &self.r])),
            min_tier: R2SecurityTier::Standard,
            accept_peer: None,
            accept_capabilities: None,
        };
        options(&mut o);
        R2Responder::new(o).unwrap()
    }

    fn responder(&self) -> R2Responder {
        self.responder_with(|_| {})
    }
}

fn welcome_of(outcome: R2HelloOutcome) -> Vec<u8> {
    match outcome {
        R2HelloOutcome::Welcome(bytes) => bytes,
        other => panic!("not a welcome: {other:?}"),
    }
}

/// The whole handshake; the error is the code the side that refused reported.
fn handshake(
    ini: &mut R2Initiator,
    res: &mut R2Responder,
) -> Result<(R2Session, R2Session), String> {
    let hello = ini.hello().unwrap();
    let welcome = match res.on_hello(&hello).unwrap() {
        R2HelloOutcome::Welcome(bytes) => bytes,
        R2HelloOutcome::Reject { code, .. } => return Err(format!("R: {code}")),
    };
    let confirm = ini
        .on_welcome(&welcome)
        .map_err(|e| format!("I: {}", e.code()))?;
    let (established, rs) = match res.on_confirm(&confirm).unwrap() {
        R2ConfirmOutcome::Established { bytes, session } => (bytes, session),
        R2ConfirmOutcome::Reject { code, .. } => return Err(format!("R: {code}")),
        R2ConfirmOutcome::PeerRejected { code } => return Err(format!("R saw I reject: {code}")),
    };
    let is = ini
        .on_established(&established)
        .map_err(|e| format!("I: {}", e.code()))?;
    Ok((is, rs))
}

fn session_code(result: Result<impl std::fmt::Debug, R2Error>) -> String {
    match result {
        Err(R2Error::Session { code, .. }) => code.as_str().to_string(),
        other => format!("{other:?}"),
    }
}

fn flip_ciphertext(record: &[u8]) -> Vec<u8> {
    let mut value: Value = serde_json::from_slice(record).unwrap();
    let mut sealed = base64_decode(value["ciphertext_b64"].as_str().unwrap());
    sealed[0] ^= 1;
    value["ciphertext_b64"] = json!(base64_encode(&sealed));
    canonicalize_v2(&value).unwrap().into_bytes()
}

fn base64_decode(s: &str) -> Vec<u8> {
    use base64::Engine;
    base64::engine::general_purpose::STANDARD.decode(s).unwrap()
}

fn base64_encode(b: &[u8]) -> String {
    use base64::Engine;
    base64::engine::general_purpose::STANDARD.encode(b)
}

// ── Tests ──

#[test]
fn a_full_handshake_then_records_rekey_and_close() {
    let w = World::new();
    let (mut is, mut rs) = handshake(&mut w.initiator(), &mut w.responder()).unwrap();
    assert_eq!(is.session_id(), rs.session_id());
    assert!(is.session_id().len() == 64 && is.session_id().bytes().all(|c| c.is_ascii_hexdigit()));
    assert_eq!(is.peer(), &w.r.pair);
    assert_eq!(rs.peer(), &w.i.pair);
    assert!(is.is_initiator() && !rs.is_initiator());
    assert_eq!(is.resolved_security_tier(), R2SecurityTier::Elevated);
    // The requested capabilities the initiator's passport also lists.
    assert_eq!(is.accepted_capabilities(), ["api_call", "payments"]);
    assert_eq!(rs.accepted_capabilities(), ["api_call", "payments"]);
    assert_eq!(
        (is.expires_at_ms(), rs.expires_at_ms()),
        (ms(EXPIRES), ms(EXPIRES))
    );
    assert!(rs.revocation_subjects().agent_ids == [w.i.pair.agent_id.clone()]);
    assert!(rs
        .revocation_subjects()
        .kids
        .contains(&w.i.local.classical_key.kid));

    // Data both ways; a replay is refused and the session stays open.
    let to_r = is
        .send(&json!({"order": {"id": "PO-1", "quantity": 3}}))
        .unwrap();
    let got = rs.receive(&to_r).unwrap();
    assert_eq!(
        (got.content_type, Value::Object(got.body)),
        (
            R2ContentType::Data,
            json!({"order": {"id": "PO-1", "quantity": 3}})
        )
    );
    assert!(got.sent_at.ends_with('Z') && got.reply.is_none());
    assert_eq!(session_code(rs.receive(&to_r)), "replayed_record");
    let to_i = rs.send(&json!({"ack": "PO-1"})).unwrap();
    assert_eq!(
        Value::Object(is.receive(&to_i).unwrap().body),
        json!({"ack": "PO-1"})
    );
    // A record reflected to its sender fails at the tag and closes that session: checked on a copy below.
    assert!(matches!(is.send(&json!([1])), Err(R2Error::Usage(_))));

    // The responder asks; the request is handed to the caller, which decides.
    assert_eq!(session_code(rs.start_rekey()), "rekey_state");
    assert_eq!(session_code(is.request_rekey()), "rekey_state");
    let request = rs.request_rekey().unwrap();
    let got = is.receive(&request).unwrap();
    assert_eq!(got.content_type, R2ContentType::RekeyRequest);
    assert_eq!(is.epoch(), 0);

    // Rekey 0 → 1, with an epoch-0 record in flight accepted during the grace period.
    let rekey = is.start_rekey().unwrap();
    assert_eq!(session_code(is.start_rekey()), "rekey_state");
    let in_flight = is.send(&json!({"late": true})).unwrap();
    let answered = rs.receive(&rekey).unwrap();
    assert_eq!(answered.content_type, R2ContentType::Rekey);
    assert_eq!(rs.epoch(), 1);
    is.receive(answered.reply.as_deref().unwrap()).unwrap();
    assert_eq!(is.epoch(), 1);
    let e1 = is.send(&json!({"epoch": 1})).unwrap();
    assert_eq!(serde_json::from_slice::<Value>(&e1).unwrap()["epoch"], 1);
    assert_eq!(
        Value::Object(rs.receive(&e1).unwrap().body),
        json!({"epoch": 1})
    );
    assert_eq!(
        Value::Object(rs.receive(&in_flight).unwrap().body),
        json!({"late": true})
    );
    let back = rs.send(&json!({"epoch": 1})).unwrap();
    is.receive(&back).unwrap();
    // After the grace period the old epoch is gone.
    let old = {
        let (mut i2, mut r2) = handshake(&mut w.initiator(), &mut w.responder()).unwrap();
        let rekey = i2.start_rekey().unwrap();
        let stale = i2.send(&json!({"n": 1})).unwrap();
        let reply = r2.receive(&rekey).unwrap().reply.unwrap();
        i2.receive(&reply).unwrap();
        w.env.advance(31_000);
        session_code(r2.receive(&stale))
    };
    assert_eq!(old, "unknown_epoch");

    // Only the current epoch and the previous one are accepted, also when two rekeys fit in one grace period.
    {
        let (mut i2, mut r2) = handshake(&mut w.initiator(), &mut w.responder()).unwrap();
        let mut sent = Vec::new();
        for n in 0..2 {
            sent.push((
                i2.send(&json!({ "n": n })).unwrap(),
                r2.send(&json!({ "n": n })).unwrap(),
            ));
            let rekey = i2.start_rekey().unwrap();
            let reply = r2.receive(&rekey).unwrap().reply.unwrap();
            i2.receive(&reply).unwrap();
        }
        assert_eq!(session_code(r2.receive(&sent[0].0)), "unknown_epoch");
        assert_eq!(session_code(i2.receive(&sent[0].1)), "unknown_epoch");
        assert_eq!(r2.receive(&sent[1].0).unwrap().body["n"], 1);
        assert_eq!(i2.receive(&sent[1].1).unwrap().body["n"], 1);
    }

    // Close: final_seq is the close record's own sequence number.
    let close = is.close(R2CloseReason::Complete, HASH).unwrap();
    assert!(!is.is_open());
    let got = rs.receive(&close).unwrap();
    assert_eq!(got.content_type, R2ContentType::Close);
    assert_eq!(got.body["reason"], "complete");
    assert_eq!(
        got.body["final_seq"],
        serde_json::from_slice::<Value>(&close).unwrap()["seq"]
    );
    assert!(!rs.is_open());
    assert_eq!(session_code(rs.send(&json!({}))), "session_closed");
    assert_eq!(session_code(is.send(&json!({}))), "session_closed");
    assert!(matches!(
        is.close(R2CloseReason::Complete, "sha256:x"),
        Err(R2Error::Usage(_))
    ));
}

#[test]
fn a_tag_failure_or_a_reflected_record_closes_the_session() {
    let w = World::new();
    let (mut is, mut rs) = handshake(&mut w.initiator(), &mut w.responder()).unwrap();
    let record = is.send(&json!({"n": 1})).unwrap();
    assert_eq!(
        session_code(rs.receive(&flip_ciphertext(&record))),
        "record_authentication_failed"
    );
    assert!(!rs.is_open());
    assert_eq!(session_code(rs.receive(&record)), "session_closed");

    // Seq 0 of r2i is the `established` record, so the reflected record is the initiator's seq 1.
    let (mut is, _rs) = handshake(&mut w.initiator(), &mut w.responder()).unwrap();
    is.send(&json!({"n": 1})).unwrap();
    let own = is.send(&json!({"n": 2})).unwrap();
    assert_eq!(
        session_code(is.receive(&own)),
        "record_authentication_failed"
    );
    assert!(!is.is_open());
}

#[test]
fn the_lifetime_cap_leaves_only_close() {
    let w = World::new();
    // A local cap on the session lifetime, rounded down to the second at the responder.
    let mut policy = w.env.policy(trust(&[&w.i, &w.r]));
    policy.max_session_lifetime_seconds = Some(60);
    let mut res = w.responder_with(|o| o.policy = policy);
    w.env.advance(500);
    let start = w.env.now();
    let (capped_i, capped_r) = handshake(&mut w.initiator(), &mut res).unwrap();
    assert_eq!(
        capped_r.expires_at_ms(),
        (start + 60_000).div_euclid(1000) * 1000
    );
    assert_eq!(
        capped_i.expires_at_ms(),
        capped_r.expires_at_ms(),
        "the initiator keeps the earlier end"
    );

    let (mut is, mut rs) = handshake(&mut w.initiator(), &mut w.responder()).unwrap();
    let before = rs.send(&json!({"n": 1})).unwrap();
    w.env.advance(ms(EXPIRES) - ms(NOW));
    w.env.refresh();
    assert_eq!(session_code(is.send(&json!({"n": 2}))), "session_expired");
    assert_eq!(session_code(is.receive(&before)), "session_expired");
    // Only a peer close is still taken past the cap (contract § 13.3).
    let close = rs.close(R2CloseReason::Timeout, HASH).unwrap();
    assert_eq!(
        is.receive(&close).unwrap().content_type,
        R2ContentType::Close
    );
    assert!(!is.is_open());
}

/// A clock that jumps ahead and is set back must not leave a check time in the future, which would never get stale.
#[test]
fn a_clock_set_back_does_not_lengthen_the_check() {
    let w = World::new();
    let (mut is, _rs) = handshake(&mut w.initiator(), &mut w.responder()).unwrap();
    for step in [1_500_000, -1_500_000] {
        w.env.advance(step);
        w.env.refresh();
        assert_eq!(is.check_revocation(None).unwrap(), R2RevocationCheck::Ok);
    }
    w.env.advance(301_000);
    assert_eq!(session_code(is.send(&json!({}))), "revocation_stale");
}

#[test]
fn revocation_during_the_session() {
    let w = World::new();
    let (mut is, mut rs) = handshake(&mut w.initiator(), &mut w.responder()).unwrap();
    w.env.advance(300_000);
    assert_eq!(session_code(is.send(&json!({"n": 1}))), "revocation_stale");
    // A record received while stale is not taken, and can be received after a new check.
    let pending = rs.send(&json!({"n": 1}));
    assert_eq!(session_code(pending), "revocation_stale");
    w.env.refresh();
    assert_eq!(is.check_revocation(None).unwrap(), R2RevocationCheck::Ok);
    assert_eq!(
        rs.check_revocation(Some(HASH)).unwrap(),
        R2RevocationCheck::Ok
    );
    let record = is.send(&json!({"n": 1})).unwrap();
    rs.receive(&record).unwrap();

    // A bad argument is a caller error and changes nothing.
    assert!(matches!(
        is.check_revocation(Some("sha256:ABC")),
        Err(R2Error::Usage(_))
    ));
    assert!(is.is_open());

    // The peer's handshake key is revoked: the session closes, with the close record to send.
    w.env
        .revocation
        .lock()
        .unwrap()
        .revoked
        .push(w.r.local.pq_key.kid.clone());
    let R2RevocationCheck::Failed { codes, close } = is.check_revocation(Some(HASH)).unwrap()
    else {
        panic!("the revoked key is not seen")
    };
    assert_eq!(codes, ["REVOCATION_REVOKED"]);
    assert!(!is.is_open());
    let got = rs.receive(&close.unwrap()).unwrap();
    assert_eq!(
        (got.content_type, got.body["reason"].as_str()),
        (R2ContentType::Close, Some("revocation"))
    );

    // An unavailable source closes too.
    w.env.revocation.lock().unwrap().revoked.clear();
    let (mut is, _rs) = handshake(&mut w.initiator(), &mut w.responder()).unwrap();
    w.env.revocation.lock().unwrap().unavailable = true;
    assert!(matches!(
        is.check_revocation(None).unwrap(),
        R2RevocationCheck::Failed { close: Some(_), .. }
    ));
    assert_eq!(session_code(is.send(&json!({}))), "session_closed");

    // A source that panics is a source that cannot answer: the session closes (contract § 13.2).
    w.env.revocation.lock().unwrap().unavailable = false;
    let (mut is, mut rs) = handshake(&mut w.initiator(), &mut w.responder()).unwrap();
    w.env.revocation.lock().unwrap().panics = true;
    let R2RevocationCheck::Failed { codes, close } = rs.check_revocation(None).unwrap() else {
        panic!("a panicking source passed the check")
    };
    assert_eq!(codes, ["REVOCATION_UNAVAILABLE"]);
    assert!(!rs.is_open());
    assert_eq!(
        is.receive(&close.unwrap()).unwrap().body["reason"],
        "revocation"
    );
    w.env.revocation.lock().unwrap().panics = false;
}

/// Rewrites a JSON message.
fn rewrite(bytes: &[u8], f: impl FnOnce(&mut Value)) -> Vec<u8> {
    let mut value: Value = serde_json::from_slice(bytes).unwrap();
    f(&mut value);
    canonicalize_v2(&value).unwrap().into_bytes()
}

#[test]
fn handshake_failures_from_configuration_and_wire() {
    let w = World::new();
    let both = || trust(&[&w.i, &w.r]);

    // A HELLO member altered in transit: R answers it, I's transcript differs.
    let (mut ini, mut res) = (w.initiator(), w.responder());
    let hello = rewrite(&ini.hello().unwrap(), |h| {
        h["min_security_tier"] = json!("routine")
    });
    let welcome = welcome_of(res.on_hello(&hello).unwrap());
    assert_eq!(
        ini.on_welcome(&welcome).unwrap_err().code(),
        "authentication_failed"
    );

    // A sealed byte flipped in WELCOME.
    let (mut ini, mut res) = (w.initiator(), w.responder());
    let welcome = welcome_of(res.on_hello(&ini.hello().unwrap()).unwrap());
    let welcome = rewrite(&welcome, |v| {
        let mut sealed = base64_decode(v["sealed_b64"].as_str().unwrap());
        sealed[5] ^= 0x80;
        v["sealed_b64"] = json!(base64_encode(&sealed));
    });
    assert_eq!(
        ini.on_welcome(&welcome).unwrap_err().code(),
        "authentication_failed"
    );

    // The pair I expected is another principal's.
    let other = R2Pair {
        human_id: "human:other-corp".into(),
        agent_id: w.r.pair.agent_id.clone(),
    };
    let mut ini = w.initiator_with(w.env.policy(both()), other);
    assert_eq!(
        handshake(&mut ini, &mut w.responder()).unwrap_err(),
        "I: authentication_failed"
    );

    // R's principal is not in I's trust set.
    let mut ini = w.initiator_with(w.env.policy(trust(&[&w.i])), w.r.pair.clone());
    assert_eq!(
        handshake(&mut ini, &mut w.responder()).unwrap_err(),
        "I: admission_failed"
    );

    // I's principal is not in R's trust set; acceptance is never asked about it (contract § 13.1).
    let asked = Arc::new(AtomicUsize::new(0));
    let counter = asked.clone();
    let mut res = w.responder_with(|o| {
        o.policy = w.env.policy(trust(&[&w.r]));
        o.accept_peer = Some(Arc::new(move |_| {
            counter.fetch_add(1, Ordering::SeqCst);
            true
        }));
    });
    assert_eq!(
        handshake(&mut w.initiator(), &mut res).unwrap_err(),
        "R: admission_failed"
    );
    assert_eq!(asked.load(Ordering::SeqCst), 0);

    // The acceptance callback refuses an authenticated initiator.
    let mut res = w.responder_with(|o| {
        o.accept_peer = Some(Arc::new(|peer| peer.agent_id != "agent:globex-sales-002"))
    });
    assert_eq!(
        handshake(&mut w.initiator(), &mut res).unwrap_err(),
        "R: authentication_failed"
    );

    // R's handshake key is revoked; the source is unavailable; the snapshot age limit is literal.
    w.env
        .revocation
        .lock()
        .unwrap()
        .revoked
        .push(w.r.local.classical_key.kid.clone());
    assert_eq!(
        handshake(&mut w.initiator(), &mut w.responder()).unwrap_err(),
        "I: admission_failed"
    );
    w.env.revocation.lock().unwrap().revoked.clear();
    w.env.revocation.lock().unwrap().unavailable = true;
    assert_eq!(
        handshake(&mut w.initiator(), &mut w.responder()).unwrap_err(),
        "I: admission_failed"
    );
    w.env.revocation.lock().unwrap().unavailable = false;
    let mut zero = w.env.policy(both());
    zero.max_revocation_age_seconds = Some(0);
    let mut ini = w.initiator_with(zero, w.r.pair.clone());
    assert_eq!(
        handshake(&mut ini, &mut w.responder()).unwrap_err(),
        "I: admission_failed"
    );

    // allowed_agent_ids restricts the agents a principal may use.
    let mut restricted = w.env.policy(both());
    restricted.allowed_agent_ids = Some(
        [(
            w.r.pair.human_id.clone(),
            vec!["agent:acme-other".to_string()],
        )]
        .into(),
    );
    let mut ini = w.initiator_with(restricted, w.r.pair.clone());
    assert_eq!(
        handshake(&mut ini, &mut w.responder()).unwrap_err(),
        "I: authentication_failed"
    );

    // A revocation source that panics during the handshake fails it like an unavailable one.
    w.env.revocation.lock().unwrap().panics = true;
    assert_eq!(
        handshake(&mut w.initiator(), &mut w.responder()).unwrap_err(),
        "I: admission_failed"
    );
    w.env.revocation.lock().unwrap().panics = false;

    // A local bundle outside dcp-jcs-v1 is a configuration error, not a panic.
    let mut fractional = w.i.local.clone();
    fractional.signed_bundle["bundle"]["manifest"]["x"] = json!(1.5);
    let error = R2Initiator::new(R2InitiatorOptions {
        local: fractional.clone(),
        expected_peer: w.r.pair.clone(),
        policy: w.env.policy(both()),
        min_tier: R2SecurityTier::Routine,
        requested_capabilities: vec![],
    })
    .unwrap_err();
    assert_eq!(error.code(), "invalid_use");
    let error = R2Responder::new(R2ResponderOptions {
        locals: vec![fractional],
        policy: w.env.policy(both()),
        min_tier: R2SecurityTier::Routine,
        accept_peer: None,
        accept_capabilities: None,
    })
    .unwrap_err();
    assert_eq!(error.code(), "invalid_use");

    // Configuration errors: a clock skew above 30 s.
    let mut skew = w.env.policy(both());
    skew.clock_skew_seconds = Some(31);
    let error = R2Initiator::new(R2InitiatorOptions {
        local: w.i.local.clone(),
        expected_peer: w.r.pair.clone(),
        policy: skew,
        min_tier: R2SecurityTier::Routine,
        requested_capabilities: vec![],
    })
    .unwrap_err();
    assert_eq!(error.code(), "invalid_use");
}

#[test]
fn bundles_out_of_their_window_or_for_another_verifier() {
    let w = World::new();
    let expired = party(
        "human:acme-corp",
        "agent:acme-purchasing-001",
        &["api_call"],
        &[
            ("session_issued_at", json!("2026-11-30T09:00:00Z")),
            ("session_expires_at", json!("2026-12-01T08:00:00Z")),
        ],
    );
    let other = party(
        "human:acme-corp",
        "agent:acme-purchasing-001",
        &["api_call"],
        &[("intended_verifier", json!("agent:someone-else"))],
    );
    let mine = party(
        "human:acme-corp",
        "agent:acme-purchasing-001",
        &["api_call"],
        &[("intended_verifier", json!("agent:globex-sales-002"))],
    );
    let too_long = party(
        "human:acme-corp",
        "agent:acme-purchasing-001",
        &["api_call"],
        &[
            ("session_issued_at", json!("2026-12-01T09:00:00Z")),
            ("session_expires_at", json!("2026-12-02T09:00:01Z")),
        ],
    );
    for (r, want) in [
        (&expired, Err("I: admission_failed".to_string())),
        (&other, Err("I: admission_failed".to_string())),
        (&too_long, Err("I: admission_failed".to_string())),
        (&mine, Ok(())),
    ] {
        let ini_policy = w.env.policy(trust(&[&w.i, r]));
        let mut ini = w.initiator_with(ini_policy, r.pair.clone());
        let mut res = R2Responder::new(R2ResponderOptions {
            locals: vec![r.local.clone()],
            policy: w.env.policy(trust(&[&w.i, r])),
            min_tier: R2SecurityTier::Standard,
            accept_peer: None,
            accept_capabilities: None,
        })
        .unwrap();
        assert_eq!(handshake(&mut ini, &mut res).map(|_| ()), want);
    }
}

#[test]
fn hello_refusals_and_rejects_in_place_of_messages() {
    let w = World::new();
    let hello = w.initiator().hello().unwrap();
    let reject = |bytes: &[u8]| match w.responder().on_hello(bytes).unwrap() {
        R2HelloOutcome::Reject { bytes, code, .. } => (code, String::from_utf8(bytes).unwrap()),
        other => panic!("{other:?}"),
    };
    let (code, bytes) = reject(&rewrite(&hello, |h| h["protocol_version"] = json!("2.0")));
    assert_eq!(code, R2RejectReason::UnsupportedProtocol);
    assert_eq!(
        bytes,
        r#"{"protocols":["dcp-a2a/r2"],"reason":"unsupported_protocol","type":"A2A_REJECT"}"#
    );
    let missing = rewrite(&hello, |h| {
        h.as_object_mut().unwrap().remove("responder_agent_id");
    });
    assert_eq!(reject(&missing).0, R2RejectReason::UnsupportedProtocol);
    for id in [
        json!(""),
        json!(7),
        json!("x".repeat(257)),
        json!("agent:nobody"),
    ] {
        let (code, bytes) = reject(&rewrite(&hello, |h| h["responder_agent_id"] = id.clone()));
        assert_eq!(code, R2RejectReason::UnknownAgent, "{id}");
        assert_eq!(bytes, r#"{"reason":"unknown_agent","type":"A2A_REJECT"}"#);
    }
    assert_eq!(
        reject(&rewrite(&hello, |h| h["signature_suites"] = json!(["ed25519"]))).0,
        R2RejectReason::UnsupportedSuite
    );
    assert_eq!(
        reject(&rewrite(&hello, |h| h["suites"] = json!(["OTHER"]))).0,
        R2RejectReason::UnsupportedSuite
    );
    assert_eq!(
        reject(b"{\"type\":\"A2A_HELLO\",\"a\":1,\"a\":2}").0,
        R2RejectReason::UnsupportedProtocol
    );
    assert_eq!(
        reject(&vec![b' '; (1 << 20) + 1]).0,
        R2RejectReason::UnsupportedProtocol
    );

    // An unknown offer and an extension are accepted (and hashed).
    let extended = rewrite(&hello, |h| {
        h["protocols"] = json!(["dcp-a2a/r9", "dcp-a2a/r2"]);
        h["extensions"] = json!({"x-example": {"anything": [1, "two", null]}});
    });
    assert!(matches!(
        w.responder().on_hello(&extended).unwrap(),
        R2HelloOutcome::Welcome(_)
    ));

    // A REJECT in place of WELCOME ends the attempt at I; in place of CONFIRM, R answers nothing.
    let mut ini = w.initiator();
    ini.hello().unwrap();
    let error = ini
        .on_welcome(br#"{"reason":"busy","type":"A2A_REJECT"}"#)
        .unwrap_err();
    assert!(matches!(
        error,
        R2Error::Handshake {
            code: R2RejectReason::Busy,
            from_peer: true,
            ..
        }
    ));
    assert!(matches!(ini.on_welcome(b"{}"), Err(R2Error::Usage(_))));
    let mut res = w.responder();
    welcome_of(res.on_hello(&w.initiator().hello().unwrap()).unwrap());
    let outcome = res
        .on_confirm(br#"{"reason":"authentication_failed","type":"A2A_REJECT"}"#)
        .unwrap();
    assert!(matches!(
        outcome,
        R2ConfirmOutcome::PeerRejected {
            code: R2RejectReason::AuthenticationFailed
        }
    ));
    assert!(matches!(res.on_hello(&hello), Err(R2Error::Usage(_))));
}

#[test]
fn accepted_capabilities_are_deduplicated_and_limited_to_the_requested() {
    let w = World::new();
    let mut res = w.responder_with(|o| {
        o.accept_capabilities = Some(Arc::new(|_| {
            vec![
                "payments".into(),
                "admin".into(),
                "payments".into(),
                "api_call".into(),
            ]
        }))
    });
    let (is, rs) = handshake(&mut w.initiator(), &mut res).unwrap();
    assert_eq!(rs.accepted_capabilities(), ["payments", "api_call"]);
    assert_eq!(is.accepted_capabilities(), ["payments", "api_call"]);
}

#[test]
fn record_limits_and_malformed_records() {
    let w = World::new();
    let (mut is, mut rs) = handshake(&mut w.initiator(), &mut w.responder()).unwrap();
    let big = json!({"blob": "x".repeat(1 << 20)});
    assert_eq!(session_code(is.send(&big)), "record_too_large");
    let record = is.send(&json!({"n": 1})).unwrap();
    let refused = [
        (
            rewrite(&record, |r| r["session_id"] = json!("0".repeat(64))),
            "wrong_session",
        ),
        (
            rewrite(&record, |r| r["seq"] = json!(1 << 24)),
            "bad_sequence",
        ),
        (rewrite(&record, |r| r["epoch"] = json!(1)), "unknown_epoch"),
        (
            rewrite(&record, |r| r["seq"] = json!(5000)),
            "outside_window",
        ),
        (
            rewrite(&record, |r| r["extra"] = json!(1)),
            "malformed_record",
        ),
        (
            rewrite(&record, |r| {
                r["session_id"] = json!(r["session_id"].as_str().unwrap().to_uppercase())
            }),
            "malformed_record",
        ),
        (
            br#"{"type":"A2A_RECORD","close":true}"#.to_vec(),
            "malformed_record",
        ),
    ];
    for (bytes, want) in refused {
        assert_eq!(session_code(rs.receive(&bytes)), want);
        assert!(rs.is_open(), "{want} leaves the session open");
    }
    rs.receive(&record).unwrap();
}
