//! The receipts of MCP tool calls in tests/interop/v2/mcp_receipt_vectors.json, from the TypeScript and the Python
//! package. A short receipt is a delta over the one before it; put together they are an ordinary signed bundle, so the
//! verifier needs nothing new.

use std::collections::HashMap;

use dcp_ai::v2::session_nonce::parse_rfc3339_millis;
use dcp_ai::v2::types::VerifierPolicy;
use dcp_ai::v2::verify_bundle::verify_signed_bundle_v2_at;
use serde_json::Value;

#[test]
fn mcp_receipt_vectors() {
    let path = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/interop/v2/mcp_receipt_vectors.json"
    );
    let vectors: Value = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    let now = parse_rfc3339_millis(vectors["verification_time"].as_str().unwrap()).unwrap();
    let default = VerifierPolicy::default();
    let strict = VerifierPolicy {
        default_mode: "hybrid_required".into(),
        risk_overrides: HashMap::new(),
        ..Default::default()
    };
    let series = vectors["series"].as_array().unwrap();
    assert_eq!(series.len(), 2);

    for s in series {
        let mut held = Value::Null;
        for (i, call) in s["calls"].as_array().unwrap().iter().enumerate() {
            let name = format!("{} {i}", s["producer"]);
            let receipt = &call["result"]["_meta"]["org.dcp-ai/receipt"];
            if receipt["mode"] == "full" {
                held = receipt["bundle"].clone();
            } else {
                let delta = &receipt["delta"];
                held["bundle"]["manifest"] = delta["updated_manifest"].clone();
                held["signature"] = delta["signature"].clone();
                let entries = held["bundle"]["audit_entries"].as_array_mut().unwrap();
                entries.extend(
                    delta["new_audit_entries"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .cloned(),
                );
            }
            assert_eq!(
                held["bundle"]["audit_entries"].as_array().unwrap().len(),
                i + 1,
                "{name}"
            );
            let checked = verify_signed_bundle_v2_at(&held, &default, now).result;
            assert!(checked.verified, "{name}: {:?}", checked.errors);
            let hybrid = verify_signed_bundle_v2_at(&held, &strict, now)
                .result
                .verified;
            assert_eq!(
                hybrid,
                call["hybrid"].as_bool().unwrap(),
                "{name} under hybrid_required"
            );
            if i > 0 {
                let mut cut = held.clone();
                cut["bundle"]["audit_entries"]
                    .as_array_mut()
                    .unwrap()
                    .remove(0);
                assert!(
                    !verify_signed_bundle_v2_at(&cut, &default, now)
                        .result
                        .verified,
                    "{name} without its first entry"
                );
            }
        }
    }
}
