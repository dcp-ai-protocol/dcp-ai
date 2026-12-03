//! Unit tests of the pieces the shared vectors do not reach: time formats, encodings, the explicit FIPS 203
//! check, the transcript, AES-GCM refusals and the per-key limits of the session.

use serde_json::{json, Value};

use super::primitives::{
    aead_open, aead_seal, b64, b64_len, canonical_base64, constant_time_eq,
    ml_kem_encapsulation_key_valid, parse_rfc3339_utc, rfc3339_seconds, sha256, xwing_encapsulate,
    xwing_public_key, KemError, Transcript,
};
use super::*;
use crate::v2::session_nonce::parse_rfc3339_millis;

#[test]
fn times_are_written_in_whole_seconds_and_read_only_with_z() {
    let t = parse_rfc3339_millis("2026-12-01T10:00:00.999Z").unwrap();
    assert_eq!(rfc3339_seconds(t), "2026-12-01T10:00:00Z");
    for ok in [
        "2026-12-01T10:00:00Z",
        "2026-12-01T10:00:00.5Z",
        "2026-12-01T10:00:00.123456789Z",
    ] {
        assert!(parse_rfc3339_utc(ok).is_some(), "{ok}");
    }
    for not in [
        "2026-12-01T10:00:00+00:00",
        "2026-12-01T10:00:00",
        "2026-12-01T10:00:00z",
        "2026-12-01T10:00:00.Z",
        "2026-12-01T10:00:00.1234567890Z",
        "2026-02-30T10:00:00Z",
        "2026-12-01 10:00:00Z",
    ] {
        assert!(parse_rfc3339_utc(not).is_none(), "{not}");
    }
}

#[test]
fn base64_is_canonical_and_its_length_checked_first() {
    assert_eq!(b64_len(32), 44);
    assert_eq!(b64_len(1216), 1624);
    let good = json!(b64(&[7u8; 32]));
    assert_eq!(canonical_base64(&good, Some(32)), Some(vec![7u8; 32]));
    assert_eq!(canonical_base64(&good, Some(31)), None);
    assert_eq!(canonical_base64(&good, None), Some(vec![7u8; 32]));
    // Trailing bits set, missing padding, another type.
    assert_eq!(canonical_base64(&json!("AB=="), None), None);
    assert_eq!(canonical_base64(&json!("AA"), None), None);
    assert_eq!(canonical_base64(&json!(1), None), None);
    assert!(
        constant_time_eq(b"abc", b"abc")
            && !constant_time_eq(b"abc", b"abd")
            && !constant_time_eq(b"ab", b"abc")
    );
}

#[test]
fn the_fips_203_modulus_check_runs_before_encapsulation() {
    let pk = xwing_public_key(&[3u8; 32]).unwrap();
    assert!(ml_kem_encapsulation_key_valid(&pk[..1184]));
    for (i, byte) in [(0, 0xff), (1, 0x0f), (1150, 0xff), (1151, 0xff)] {
        let mut bad = pk.clone();
        bad[i] = byte;
        bad[i ^ 1] = 0xff;
        assert!(!ml_kem_encapsulation_key_valid(&bad[..1184]), "byte {i}");
        assert_eq!(
            xwing_encapsulate(&bad, &[1u8; 64]).unwrap_err(),
            KemError::EncapsulationKeyCheck
        );
    }
    // rho (the last 32 bytes of pk_M) is not checked.
    let mut rho = pk.clone();
    rho[1183] = 0xff;
    assert!(ml_kem_encapsulation_key_valid(&rho[..1184]));
    assert_eq!(
        xwing_encapsulate(&pk[..1215], &[1u8; 64]).unwrap_err(),
        KemError::WrongSize
    );
    assert_eq!(
        xwing_encapsulate(&pk, &[1u8; 63]).unwrap_err(),
        KemError::WrongSize
    );
}

#[test]
fn the_running_transcript_equals_the_hash_over_all_entries() {
    let entries: [&[u8]; 3] = [b"{\"a\":1}", b"", &[0u8; 32]];
    let mut t = Transcript::new();
    let mut whole = b"dcp-a2a-r2 transcript\x00".to_vec();
    for e in entries {
        whole.extend_from_slice(&(e.len() as u32).to_be_bytes());
        whole.extend_from_slice(e);
        assert_eq!(t.add(e), sha256(&[&whole]));
    }
    assert_eq!(t.hashes().len(), 3);
}

#[test]
fn aes_gcm_refuses_another_aad_nonce_or_a_short_input() {
    let (key, nonce): ([u8; 32], [u8; 12]) = (rand::random(), rand::random());
    let mut other_nonce = nonce;
    other_nonce[0] ^= 1;
    let sealed = aead_seal(&key, &nonce, b"aad", b"plaintext");
    assert_eq!(sealed.len(), 9 + 16);
    assert_eq!(
        aead_open(&key, &nonce, b"aad", &sealed).unwrap().as_slice(),
        b"plaintext"
    );
    assert!(aead_open(&key, &nonce, b"aae", &sealed).is_none());
    assert!(aead_open(&key, &other_nonce, b"aad", &sealed).is_none());
    assert!(aead_open(&key, &nonce, b"aad", &sealed[..15]).is_none());
}

/// An initiator and a responder session over the same secrets, at a fixed instant.
fn pair(now: i64) -> (R2Session, R2Session) {
    let (sid, i2r, r2i) = ([1u8; 32], [2u8; 32], [3u8; 32]);
    (
        R2Session::from_secrets_for_tests(false, sid, i2r, r2i, now),
        R2Session::from_secrets_for_tests(true, sid, i2r, r2i, now),
    )
}

#[test]
fn the_per_key_byte_limit_stops_data_but_not_close() {
    let now = parse_rfc3339_millis("2026-12-01T10:00:00Z").unwrap();
    let (mut i, mut r) = pair(now);
    let first = i.send(&json!({"n": 1})).unwrap();
    assert_eq!(r.receive(&first).unwrap().content_type, R2ContentType::Data);
    // 2^34 − 2^23 bytes reserved for data: one more data record does not fit, a close does.
    i.add_sent_bytes(R2_MAX_PLAINTEXT_BYTES_PER_KEY - (1 << 23) - 40);
    match i.send(&json!({"n": 2})) {
        Err(R2Error::Session {
            code: R2SessionErrorCode::KeyLimit,
            ..
        }) => {}
        other => panic!("{other:?}"),
    }
    let close = i
        .close(
            R2CloseReason::Complete,
            &format!("sha256:{}", "a".repeat(64)),
        )
        .unwrap();
    let got = r.receive(&close).unwrap();
    assert_eq!(got.content_type, R2ContentType::Close);
    assert_eq!(got.body["final_seq"], Value::from(1));
    assert!(!r.is_open());
}

#[test]
fn a_close_with_a_wrong_final_seq_or_reason_is_a_protocol_violation() {
    let now = parse_rfc3339_millis("2026-12-01T10:00:00Z").unwrap();
    for body in [
        json!({"reason": "complete", "final_seq": 7, "audit_summary_hash": format!("sha256:{}", "0".repeat(64))}),
        json!({"reason": "bye", "final_seq": 0, "audit_summary_hash": format!("sha256:{}", "0".repeat(64))}),
        json!({"reason": "complete", "final_seq": 0, "audit_summary_hash": "sha256:00"}),
    ] {
        let (mut i, mut r) = pair(now);
        // A data record whose body has the shape of a close, sealed as `close` through the session's own path.
        let record = i.seal_for_tests("close", body.clone());
        match r.receive(&record) {
            Err(R2Error::Session {
                code: R2SessionErrorCode::ProtocolViolation,
                ..
            }) => {}
            other => panic!("{body}: {other:?}"),
        }
        assert!(!r.is_open());
    }
}
