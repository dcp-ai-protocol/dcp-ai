//! Key rotation records (spec/DCP-AI-v2.0.md § 11.1), Rust SDK: the shared
//! vectors every SDK must agree on
//! (tests/interop/v2/key_rotation_vectors.json). The caller names the two
//! providers; the tests take them from each signature's algorithm.

use std::collections::HashSet;
use std::fs;
use std::path::PathBuf;

use serde_json::{json, Value};

use dcp_ai::providers::ed25519::Ed25519Provider;
use dcp_ai::providers::ml_dsa_65::MlDsa65Provider;
use dcp_ai::v2::crypto_provider::CryptoProvider;
use dcp_ai::v2::proof_of_possession::{
    create_key_rotation, verify_key_rotation, KeyRotationRecord,
};

fn load_cases() -> Vec<Value> {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../tests/interop/v2/key_rotation_vectors.json");
    let v: Value = serde_json::from_str(&fs::read_to_string(path).expect("read key rotation vectors"))
        .expect("parse key rotation vectors");
    v["cases"].as_array().expect("cases").clone()
}

fn provider(alg: &str) -> Box<dyn CryptoProvider> {
    match alg {
        "ed25519" => Box::new(Ed25519Provider),
        "ml-dsa-65" => Box::new(MlDsa65Provider),
        other => panic!("no provider for {other}"),
    }
}

/// The verifier's answer for a case, with providers of the given algorithms.
fn outcome(c: &Value, old_alg: &str, new_alg: &str) -> Value {
    let record: KeyRotationRecord = serde_json::from_value(c["record"].clone()).expect("record");
    let key = |field: &str| c[field].as_str().expect("key");
    match verify_key_rotation(
        provider(old_alg).as_ref(),
        provider(new_alg).as_ref(),
        &record,
        key("old_public_key_b64"),
        key("new_public_key_b64"),
    ) {
        Ok((valid, pop_valid, auth_valid)) => json!({ "valid": valid, "pop_valid": pop_valid, "auth_valid": auth_valid }),
        Err(e) => json!(format!("error: {e}")),
    }
}

#[test]
fn key_rotation_vectors() {
    let cases = load_cases();
    assert_eq!(cases.len(), 23);
    let mut wrong = Vec::new();
    for c in &cases {
        let alg = |entry: &str| c["record"][entry]["alg"].as_str().expect("alg");
        let got = outcome(c, alg("authorization_sig"), alg("proof_of_possession"));
        if got != c["expect"] {
            wrong.push(format!("{}: got {}, want {}", c["name"], got, c["expect"]));
        }
    }
    assert!(wrong.is_empty(), "{wrong:#?}");
    let groups: HashSet<&str> = cases.iter().filter_map(|c| c["group"].as_str()).collect();
    assert_eq!(groups, HashSet::from(["controls", "substitution", "record", "derivation", "encoding"]));
}

/// The caller names the providers: one of another algorithm than its signature
/// verifies nothing, and is a refusal, not an error.
#[test]
fn a_provider_of_another_algorithm_verifies_nothing() {
    let cases = load_cases();
    let c = &cases[0];
    assert_eq!(c["name"], "ed25519_to_ed25519");
    let answer = |pop_valid: bool, auth_valid: bool| json!({ "valid": pop_valid && auth_valid, "pop_valid": pop_valid, "auth_valid": auth_valid });
    assert_eq!(outcome(c, "ed25519", "ed25519"), answer(true, true));
    assert_eq!(outcome(c, "ed25519", "ml-dsa-65"), answer(false, true));
    assert_eq!(outcome(c, "ml-dsa-65", "ed25519"), answer(true, false));
}

/// `create_key_rotation` writes `new_alg` into `new_key.alg` and the new
/// provider's algorithm into the proof of possession. If they differ, the
/// record could never verify, so the call is refused.
#[test]
fn create_refuses_an_algorithm_that_is_not_the_new_providers() {
    let ed = Ed25519Provider;
    let old_key = ed.generate_keypair().expect("old key");
    let new_key = ed.generate_keypair().expect("new key");
    let create = |new_alg: &str| {
        create_key_rotation(
            &ed,
            &ed,
            &old_key.kid,
            &old_key.secret_key_b64,
            &new_key.kid,
            &new_key.secret_key_b64,
            &new_key.public_key_b64,
            new_alg,
            "2026-11-29T00:00:00Z",
            None,
        )
    };
    assert!(
        create("ml-dsa-65").is_err(),
        "new_alg of another algorithm: created a record that cannot verify"
    );
    let record = create("ed25519").expect("new_alg of the provider");
    let (valid, _, _) = verify_key_rotation(
        &ed,
        &ed,
        &record,
        &old_key.public_key_b64,
        &new_key.public_key_b64,
    )
    .expect("verify");
    assert!(valid);
}
