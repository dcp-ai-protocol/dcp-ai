//! DCP v2.0 canonicalization — profile `dcp-jcs-v1`.
//!
//! Based on RFC 8785 (JCS) with the cases JCS leaves implementation-defined
//! explicitly pinned; unlike JCS, keys are ordered by code point (Rule 1). See
//! `spec/CANONICALIZATION_PROFILE.md` for the normative reference.
//!
//! Numeric rule: a number is valid iff its value is a finite integer from
//! -(2^53 - 1) to 2^53 - 1 (Erratum 1). `1.0`, `1.00`, `1e2`, and `100` are
//! all accepted and emitted in integer form. `0.1`, `NaN`, `±inf` and
//! integers past the range are rejected.

use serde_json::Value;

/// The integers of profile `dcp-jcs-v1` (Erratum 1): the ones every JSON parser of the four
/// SDKs reads exactly. 2^53 is out: a binary64 reader cannot tell it from 2^53 + 1.
const MAX_SAFE_INTEGER: u64 = (1 << 53) - 1;

fn out_of_range(n: &serde_json::Number) -> String {
    format!(
        "Integer out of range in V2 canonical form: {} (dcp-jcs-v1 admits -(2^53 - 1) to 2^53 - 1; carry larger values as decimal strings)",
        n
    )
}

/// Reject any JSON number that is not an integer from -(2^53 - 1) to 2^53 - 1.
///
/// Accepts integers (`as_i64` / `as_u64`) and floats whose value has no
/// fractional component, within that range. Rejects `NaN`, infinities, any
/// float with a non-zero fractional part, and integers past the range.
pub fn assert_no_floats(value: &Value) -> Result<(), String> {
    match value {
        Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                return if i.unsigned_abs() <= MAX_SAFE_INTEGER { Ok(()) } else { Err(out_of_range(n)) };
            }
            if n.as_u64().is_some() {
                // Only a u64 past i64::MAX gets here.
                return Err(out_of_range(n));
            }
            if let Some(f) = n.as_f64() {
                if !f.is_finite() {
                    return Err(format!("Non-finite number in V2 canonical form: {}", n));
                }
                if f.fract() == 0.0 {
                    return if f.abs() <= MAX_SAFE_INTEGER as f64 { Ok(()) } else { Err(out_of_range(n)) };
                }
                return Err(format!("Non-integer number in V2 canonical form: {}", n));
            }
            Err(format!("Unrepresentable number in V2 canonical form: {}", n))
        }
        Value::Array(arr) => {
            for (i, v) in arr.iter().enumerate() {
                assert_no_floats(v).map_err(|e| format!("array[{}]: {}", i, e))?;
            }
            Ok(())
        }
        Value::Object(map) => {
            for (k, v) in map.iter() {
                assert_no_floats(v).map_err(|e| format!("key \"{}\": {}", k, e))?;
            }
            Ok(())
        }
        _ => Ok(()),
    }
}

/// Canonical JSON serialisation per profile `dcp-jcs-v1`.
pub fn canonicalize_v2(value: &Value) -> Result<String, String> {
    assert_no_floats(value)?;
    Ok(canonical_recurse(value))
}

fn canonical_recurse(value: &Value) -> String {
    match value {
        Value::Object(map) => {
            let mut keys: Vec<&String> = map.keys().collect();
            keys.sort();
            let pairs: Vec<String> = keys
                .iter()
                .map(|k| {
                    format!("{}:{}", serde_json::to_string(k).unwrap(), canonical_recurse(&map[*k]))
                })
                .collect();
            format!("{{{}}}", pairs.join(","))
        }
        Value::Array(arr) => {
            let items: Vec<String> = arr.iter().map(canonical_recurse).collect();
            format!("[{}]", items.join(","))
        }
        Value::Number(n) => format_number(n),
        _ => serde_json::to_string(value).unwrap(),
    }
}

/// Format a JSON number per profile `dcp-jcs-v1`: integer form, no
/// decimal point, no exponent. Assumes [`assert_no_floats`] has already
/// validated the value.
fn format_number(n: &serde_json::Number) -> String {
    if let Some(i) = n.as_i64() {
        return i.to_string();
    }
    if let Some(u) = n.as_u64() {
        return u.to_string();
    }
    if let Some(f) = n.as_f64() {
        let as_i128 = f as i128;
        if (as_i128 as f64) == f {
            return as_i128.to_string();
        }
        return n.to_string();
    }
    n.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn test_sorted_keys() {
        let val = json!({"z": 1, "a": 2, "m": 3});
        let result = canonicalize_v2(&val).unwrap();
        assert_eq!(result, r#"{"a":2,"m":3,"z":1}"#);
    }

    #[test]
    fn test_rejects_non_integer_floats() {
        assert!(canonicalize_v2(&json!({"score": 0.5})).is_err());
        assert!(canonicalize_v2(&json!({"score": 1.5})).is_err());
        // Source `1.0e-1` parses to 0.1 — a non-integer float.
        let v: Value = serde_json::from_str(r#"{"n":1.0e-1}"#).unwrap();
        assert!(canonicalize_v2(&v).is_err());
    }

    #[test]
    fn test_integer_ok() {
        let val = json!({"score": 500});
        assert!(canonicalize_v2(&val).is_ok());
    }

    #[test]
    fn test_nested() {
        let val = json!({"b": [3, 1], "a": {"y": true, "x": null}});
        let result = canonicalize_v2(&val).unwrap();
        assert_eq!(result, r#"{"a":{"x":null,"y":true},"b":[3,1]}"#);
    }

    // ── dcp-jcs-v1 profile: integer-valued floats accepted ──

    /// Long decimal literals must round to the integer they name: serde_json's fast float path is
    /// off by one ULP without `float_roundtrip`, and a verifier that reads 9007199254740990 for
    /// `9007199254740991.0` canonicalizes other bytes than every other SDK.
    #[test]
    fn test_long_decimal_literals_round_trip_exactly() {
        for (literal, canonical) in [
            ("9007199254740991.0", "9007199254740991"),
            ("2251799813685247.0", "2251799813685247"),
            ("-9007199254740991.0", "-9007199254740991"),
            ("9.007199254740991e15", "9007199254740991"),
        ] {
            let v: serde_json::Value = serde_json::from_str(literal).unwrap();
            assert_eq!(canonicalize_v2(&v).unwrap(), canonical, "{literal}");
        }
    }

    #[test]
    fn test_accepts_integer_valued_float() {
        // `1.0` from a JSON literal — serde_json stores as Number(f64).
        let v: Value = serde_json::from_str(r#"{"n":1.0}"#).unwrap();
        assert_eq!(canonicalize_v2(&v).unwrap(), r#"{"n":1}"#);
    }

    #[test]
    fn test_accepts_trailing_zeros() {
        let v: Value = serde_json::from_str(r#"{"n":1.00}"#).unwrap();
        assert_eq!(canonicalize_v2(&v).unwrap(), r#"{"n":1}"#);
    }

    #[test]
    fn test_accepts_scientific_notation_with_integer_value() {
        let v: Value = serde_json::from_str(r#"{"n":1e2}"#).unwrap();
        assert_eq!(canonicalize_v2(&v).unwrap(), r#"{"n":100}"#);
    }

    /// Rule 4, Erratum 1: integers from -(2^53 - 1) to 2^53 - 1 only, whatever number type holds them. A number
    /// past them is one that a binary64 reader cannot tell from its neighbour, so no SDK signs it.
    #[test]
    fn test_integer_range() {
        let max = (1i64 << 53) - 1;
        for (value, canonical) in [
            (json!({"n": max}), "{\"n\":9007199254740991}"),
            (json!({"n": -max}), "{\"n\":-9007199254740991}"),
            (json!({"n": max as u64}), "{\"n\":9007199254740991}"),
            (json!({"n": max as f64}), "{\"n\":9007199254740991}"),
        ] {
            assert_eq!(canonicalize_v2(&value).unwrap(), canonical);
        }
        for n in [
            json!(1u64 << 53),
            json!(-(1i64 << 53)),
            json!((1u64 << 53) + 1),
            json!(i64::MAX),
            json!(i64::MIN),
            json!(u64::MAX),
            json!(1e21_f64),
            json!((1u64 << 53) as f64),
            json!(f64::MAX),
        ] {
            let err = canonicalize_v2(&json!({"a": [{"n": n}]})).unwrap_err();
            assert!(err.contains("Integer out of range"), "{n}: {err}");
            assert!(assert_no_floats(&n).is_err(), "{n}");
        }
    }

    #[test]
    fn test_rejects_non_finite() {
        // serde_json's default parser does not accept NaN/Infinity, so
        // we construct a Value with infinity through serde_json::Number.
        let inf = serde_json::Number::from_f64(f64::INFINITY);
        // Number::from_f64 returns None for non-finite inputs; assert
        // that this is the case (the canonicalizer never sees a
        // non-finite Number through the JSON parse path).
        assert!(inf.is_none());
    }
}
