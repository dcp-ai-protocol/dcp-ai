//! The messages, the initiator and responder state machines, and peer authentication of `dcp-a2a/r2`
//! (docs/proposals/a2a-handshake-r2 § 7, § 8; implementation contract § 6–§ 8, § 12, § 13).
//!
//! Every message is taken from its bytes through the SDK's bytes ingress. Failures map to the reject codes of
//! the contract: the responder answers them with a clear `A2A_REJECT`, the initiator aborts without answering.

use std::collections::{BTreeSet, HashMap};
use std::fmt;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::Arc;

use serde_json::{json, Map, Value};
use zeroize::{Zeroize, Zeroizing};

use super::hooks::{Hooks, Randomness};
use super::primitives::{
    aead_open, aead_seal, application_secrets, b64, canonical_base64, canonical_bytes,
    constant_time_eq, finished_mac, handshake_secrets, ingest_message, is_lower_hex64,
    master_secret, parse_rfc3339_utc, rfc3339_seconds, session_id_bytes, traffic_keys,
    xwing_decapsulate, xwing_encapsulate, xwing_public_key, HandshakeSecrets, Secret, Transcript,
    XWING_CIPHERTEXT_BYTES, XWING_ENCAPSULATION_SEED_BYTES, XWING_PUBLIC_KEY_BYTES,
    XWING_SEED_BYTES,
};
use super::session::{has_exactly, R2Clock, R2Pair, R2RevocationSource, Role, SessionInit};
use super::{
    R2Error, R2RejectReason as Reason, R2SecurityTier, R2Session, R2_CLOCK_SKEW_SECONDS,
    R2_MAX_BUNDLE_LIFETIME_SECONDS, R2_MAX_HANDSHAKE_MESSAGE_BYTES, R2_MAX_RECORDS_PER_KEY,
    R2_MAX_RECORD_MESSAGE_BYTES, R2_MAX_REVOCATION_AGE_SECONDS, R2_PROTOCOL, R2_REKEY_INTERVAL,
    R2_SIGNATURE_SUITE, R2_SUITE,
};
use crate::providers::ed25519::Ed25519Provider;
use crate::providers::ml_dsa_65::MlDsa65Provider;
use crate::v2::admission::{
    evaluate_admission_v2, printable_str as printable, revocation_codes, revocation_subjects,
    snapshot_checked_at, AdmissionOptions, PrincipalTrust, PrincipalTrustStore, RevocationSubjects,
};
use crate::v2::composite_ops::{
    classical_only_sign, composite_sign, composite_verify, CompositeKeyInfo,
};
use crate::v2::composite_sig::CompositeSignature;
use crate::v2::crypto_provider::derive_kid;
use crate::v2::domain_separation::CTX_A2A_HANDSHAKE;
use crate::v2::lifecycle::unix_now_millis;
use crate::v2::session_nonce::parse_rfc3339_millis;
use crate::v2::types::VerifierPolicy;
use crate::v2::verify_bundle::{canonical_b64, verify_signed_bundle_v2_at};

// ── Configuration ──

/// Whether the responder accepts an authenticated initiator. Called only after rules 1–7 all pass (contract
/// § 13.1); false is `authentication_failed`.
pub type R2AcceptPeer = Arc<dyn Fn(&R2PeerInfo) -> bool + Send + Sync>;

/// The capabilities the responder grants an authenticated initiator. Whatever it returns is deduplicated and
/// limited to the requested ones (contract § 13.7).
pub type R2AcceptCapabilities = Arc<dyn Fn(&R2PeerInfo) -> Vec<String> + Send + Sync>;

/// A passport key the local agent signs the handshake with, as the SDK's providers use them (base64). The
/// secret is erased when the value is dropped.
#[derive(Clone)]
pub struct R2KeyMaterial {
    pub kid: String,
    pub secret_key_b64: String,
    pub public_key_b64: String,
}

impl Drop for R2KeyMaterial {
    fn drop(&mut self) {
        self.secret_key_b64.zeroize();
    }
}

impl fmt::Debug for R2KeyMaterial {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("R2KeyMaterial")
            .field("kid", &self.kid)
            .finish_non_exhaustive()
    }
}

/// The local agent: its pair, its signed bundle and the two passport keys it signs the handshake with.
#[derive(Debug, Clone)]
pub struct R2LocalIdentity {
    pub agent_id: String,
    pub human_id: String,
    pub signed_bundle: Value,
    /// An Ed25519 key of the passport.
    pub classical_key: R2KeyMaterial,
    /// An ML-DSA-65 key of the passport.
    pub pq_key: R2KeyMaterial,
}

/// How the peer is authenticated (contract § 7, P § 8.1). Numeric values are literal (contract § 13.6): zero
/// means zero; None takes the default.
#[derive(Clone)]
pub struct R2PeerPolicy {
    /// The local trust set of principals.
    pub trust: PrincipalTrustStore,
    /// Returns a revocation snapshot for the subjects, or None when the source cannot answer.
    pub revocation: R2RevocationSource,
    /// Default 300.
    pub max_revocation_age_seconds: Option<u64>,
    /// The longest `session_expires_at − session_issued_at` of a peer bundle. Default 86400.
    pub max_bundle_lifetime_seconds: Option<u64>,
    /// Clock skew for key and session start times, 0–30. Default 30.
    pub clock_skew_seconds: Option<u64>,
    /// Per principal `human_id`, the `agent_id` values it may use; a principal not listed is not restricted.
    pub allowed_agent_ids: Option<HashMap<String, Vec<String>>>,
    /// A cap on the session lifetime from the handshake, besides the peer's credentials. Default none.
    pub max_session_lifetime_seconds: Option<u64>,
    /// The clock. Default the system clock.
    pub now: Option<R2Clock>,
}

impl R2PeerPolicy {
    /// A policy with every default.
    pub fn new(trust: PrincipalTrustStore, revocation: R2RevocationSource) -> Self {
        R2PeerPolicy {
            trust,
            revocation,
            max_revocation_age_seconds: None,
            max_bundle_lifetime_seconds: None,
            clock_skew_seconds: None,
            allowed_agent_ids: None,
            max_session_lifetime_seconds: None,
            now: None,
        }
    }
}

impl fmt::Debug for R2PeerPolicy {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("R2PeerPolicy")
            .field("trust_set_version", &self.trust.version())
            .field(
                "max_revocation_age_seconds",
                &self.max_revocation_age_seconds,
            )
            .field(
                "max_bundle_lifetime_seconds",
                &self.max_bundle_lifetime_seconds,
            )
            .field("clock_skew_seconds", &self.clock_skew_seconds)
            .field("allowed_agent_ids", &self.allowed_agent_ids)
            .field(
                "max_session_lifetime_seconds",
                &self.max_session_lifetime_seconds,
            )
            .finish_non_exhaustive()
    }
}

/// The authenticated peer, as the acceptance callbacks see it.
#[derive(Debug, Clone, PartialEq)]
pub struct R2PeerInfo {
    pub human_id: String,
    pub agent_id: String,
    pub signed_bundle: Value,
    /// The passport's capabilities.
    pub capabilities: Vec<String>,
    /// The initiator's `requested_capabilities` (empty for a responder peer).
    pub requested_capabilities: Vec<String>,
    pub classical_kid: String,
    pub pq_kid: String,
}

/// The initiator's configuration.
#[derive(Debug, Clone)]
pub struct R2InitiatorOptions {
    pub local: R2LocalIdentity,
    /// The pair the initiator means to reach: `responder_agent_id` and the principal it expects for it.
    pub expected_peer: R2Pair,
    pub policy: R2PeerPolicy,
    pub min_tier: R2SecurityTier,
    pub requested_capabilities: Vec<String>,
}

/// The responder's configuration.
#[derive(Clone)]
pub struct R2ResponderOptions {
    /// The agents this responder hosts.
    pub locals: Vec<R2LocalIdentity>,
    pub policy: R2PeerPolicy,
    pub min_tier: R2SecurityTier,
    /// Default: accept.
    pub accept_peer: Option<R2AcceptPeer>,
    /// Default: the requested capabilities the initiator's passport also lists.
    pub accept_capabilities: Option<R2AcceptCapabilities>,
}

/// The responder's answer to a HELLO.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum R2HelloOutcome {
    /// The A2A_WELCOME to send.
    Welcome(Vec<u8>),
    /// The A2A_REJECT to send; `detail` is local, for logs, never sent.
    Reject {
        bytes: Vec<u8>,
        code: Reason,
        detail: String,
    },
}

/// The responder's answer to a CONFIRM.
#[derive(Debug)]
#[allow(clippy::large_enum_variant)] // returned once per handshake; the session is the result, not boxed
pub enum R2ConfirmOutcome {
    /// The `established` record to send and the session.
    Established { bytes: Vec<u8>, session: R2Session },
    /// The A2A_REJECT to send; `detail` is local, for logs, never sent.
    Reject {
        bytes: Vec<u8>,
        code: Reason,
        detail: String,
    },
    /// The initiator sent an A2A_REJECT instead of a CONFIRM: the handshake ends and nothing is answered.
    PeerRejected { code: Reason },
}

// ── Messages ──

const HELLO_MEMBERS: [&str; 8] = [
    "kem_share",
    "min_security_tier",
    "nonce",
    "protocols",
    "responder_agent_id",
    "signature_suites",
    "suites",
    "type",
];
const WELCOME_MEMBERS: [&str; 6] = [
    "kem_ciphertext_b64",
    "nonce",
    "protocol",
    "sealed_b64",
    "suite",
    "type",
];
const CONFIRM_MEMBERS: [&str; 3] = ["protocol", "sealed_b64", "type"];
const SEALED_MEMBERS: [&str; 3] = ["auth", "finished_b64", "identity"];
const RESPONDER_IDENTITY: [&str; 5] = [
    "accepted_signature_suites",
    "agent_id",
    "bundle",
    "resolved_security_tier",
    "signature_suite",
];
const INITIATOR_IDENTITY: [&str; 4] = [
    "agent_id",
    "bundle",
    "requested_capabilities",
    "signature_suite",
];
const ESTABLISHED_MEMBERS: [&str; 5] = [
    "accepted_capabilities",
    "rekey_interval",
    "resolved_security_tier",
    "session_expires_at",
    "session_id",
];
/// The largest value of a seconds setting: far beyond any useful value, and within i64 milliseconds.
const MAX_POLICY_SECONDS: u64 = 1 << 40;

fn fail<T>(code: Reason, message: impl Into<String>) -> Result<T, R2Error> {
    Err(R2Error::handshake(code, message))
}

/// An offer list: 1–16 distinct tokens matching `^[A-Za-z0-9._+/-]{1,64}$`.
fn is_offer_list(value: &Value) -> bool {
    let token = |s: &str| {
        (1..=64).contains(&s.len())
            && s.bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"._+/-".contains(&c))
    };
    value.as_array().is_some_and(|items| {
        (1..=16).contains(&items.len())
            && items.iter().all(|s| s.as_str().is_some_and(token))
            && items
                .iter()
                .filter_map(Value::as_str)
                .collect::<BTreeSet<_>>()
                .len()
                == items.len()
    })
}

/// A non-empty string of at most 256 UTF-8 bytes.
fn is_agent_id(value: &Value) -> bool {
    value
        .as_str()
        .is_some_and(|s| !s.is_empty() && s.len() <= 256)
}

fn string_list(value: &Value) -> Option<Vec<String>> {
    value
        .as_array()?
        .iter()
        .map(|s| s.as_str().map(str::to_string))
        .collect()
}

fn contains_str(list: &Value, item: &str) -> bool {
    list.as_array()
        .is_some_and(|items| items.iter().any(|s| s == item))
}

/// `C(x)` of a handshake value. Received values passed the bytes ingress and local bundles are checked when a
/// party is created, so a failure here is an internal error, never a panic.
fn c(value: &Value) -> Result<Vec<u8>, R2Error> {
    canonical_bytes(value)
        .map_err(|e| R2Error::Internal(format!("a handshake value is outside dcp-jcs-v1: {e}")))
}

/// The A2A_REJECT a responder answers with, in clear; `protocols` only with `unsupported_protocol`.
pub(crate) fn reject_bytes(reason: Reason) -> Vec<u8> {
    let mut reject = json!({"type": "A2A_REJECT", "reason": reason.as_str()});
    if reason == Reason::UnsupportedProtocol {
        reject["protocols"] = json!([R2_PROTOCOL]);
    }
    // Strings only: canonicalization cannot fail.
    canonical_bytes(&reject).unwrap_or_default()
}

/// An A2A_REJECT received in place of a handshake message ends the attempt (it is unauthenticated: nothing else
/// is done, nothing is answered).
fn peer_rejected(value: &Map<String, Value>) -> R2Error {
    let known = has_exactly(value, &["reason", "type"], &["protocols"])
        .then(|| value["reason"].as_str().and_then(Reason::parse))
        .flatten();
    R2Error::Handshake {
        code: known.unwrap_or(Reason::UnsupportedProtocol),
        message: if known.is_some() {
            "the peer rejected the handshake".into()
        } else {
            "the peer sent an A2A_REJECT that is not understood".into()
        },
        from_peer: true,
    }
}

/// The payload each side signs (§ 7.5); the verifier rebuilds it from the authenticated bundle.
fn signature_payload(
    role: &str,
    human_id: &str,
    agent_id: &str,
    th: &[u8],
    classical_kid: &str,
    pq_kid: &str,
) -> Value {
    json!({
        "type": "a2a_handshake_signature",
        "protocol": R2_PROTOCOL,
        "role": role,
        "human_id": human_id,
        "agent_id": agent_id,
        "transcript_hash": hex::encode(th),
        "classical_kid": classical_kid,
        "pq_kid": pq_kid,
    })
}

/// The composite signature of the local agent over a transcript hash, as a JSON value.
fn sign_transcript(
    local: &R2LocalIdentity,
    role: &str,
    th: &[u8],
    hooks: &Hooks,
) -> Result<Value, R2Error> {
    let payload = c(&signature_payload(
        hooks.role(role),
        &local.human_id,
        &local.agent_id,
        th,
        &local.classical_key.kid,
        &local.pq_key.kid,
    ))?;
    let key = |k: &R2KeyMaterial, alg: &str| CompositeKeyInfo {
        kid: k.kid.clone(),
        alg: alg.to_string(),
        secret_key_b64: k.secret_key_b64.clone(),
        public_key_b64: k.public_key_b64.clone(),
    };
    let mut classical = key(&local.classical_key, "ed25519");
    let mut pq = key(&local.pq_key, "ml-dsa-65");
    let signed = if hooks.classical_only_auth() {
        classical_only_sign(&Ed25519Provider, CTX_A2A_HANDSHAKE, &payload, &classical)
    } else {
        composite_sign(
            &Ed25519Provider,
            hooks.pq_signer().as_ref(),
            CTX_A2A_HANDSHAKE,
            &payload,
            &classical,
            &pq,
        )
    };
    classical.secret_key_b64.zeroize();
    pq.secret_key_b64.zeroize();
    let signature = signed.map_err(|e| R2Error::Internal(format!("signing the handshake: {e}")))?;
    serde_json::to_value(signature).map_err(|e| R2Error::Internal(e.to_string()))
}

/// Opens a sealed part (nonce = iv, sequence 0) and checks that its plaintext is canonical.
fn open_sealed(
    secret: &[u8],
    aad: &[u8],
    sealed_b64: &Value,
) -> Result<Map<String, Value>, R2Error> {
    let keys = traffic_keys(secret);
    let plaintext = canonical_base64(sealed_b64, None)
        .and_then(|sealed| aead_open(&keys.key, &keys.iv, aad, &sealed));
    let Some(plaintext) = plaintext else {
        return fail(
            Reason::AuthenticationFailed,
            "the sealed part does not open",
        );
    };
    let inner = ingest_message(&plaintext, R2_MAX_HANDSHAKE_MESSAGE_BYTES)
        .filter(|(_, canonical)| canonical.as_slice() == plaintext.as_slice());
    let Some((Value::Object(inner), _)) = inner else {
        return fail(
            Reason::AuthenticationFailed,
            "the sealed plaintext is not canonical JSON",
        );
    };
    if !has_exactly(&inner, &SEALED_MEMBERS, &[]) {
        return fail(
            Reason::AuthenticationFailed,
            "the sealed plaintext is not {identity, auth, finished_b64}",
        );
    }
    Ok(inner)
}

fn seal_part(secret: &[u8], aad: &[u8], plaintext: &[u8]) -> Vec<u8> {
    let keys = traffic_keys(secret);
    aead_seal(&keys.key, &keys.iv, aad, plaintext)
}

/// The structure of a peer identity; a non-null delegation is refused (phase 2).
fn read_identity(value: &Value, peer: Role) -> Result<Map<String, Value>, R2Error> {
    let required: &[&str] = match peer {
        Role::Responder => &RESPONDER_IDENTITY,
        Role::Initiator => &INITIATOR_IDENTITY,
    };
    let Some(identity) = value
        .as_object()
        .filter(|v| has_exactly(v, required, &["delegation"]))
    else {
        return fail(
            Reason::AuthenticationFailed,
            "the identity has unknown or missing members",
        );
    };
    if identity.get("delegation").is_some_and(|d| !d.is_null()) {
        return fail(
            Reason::MandateVerificationFailed,
            "delegation is not supported by this implementation",
        );
    }
    if !is_agent_id(&identity["agent_id"])
        || !identity["bundle"].is_object()
        || !identity["signature_suite"].is_string()
    {
        return fail(Reason::AuthenticationFailed, "the identity is malformed");
    }
    let well_formed = match peer {
        Role::Responder => {
            is_offer_list(&identity["accepted_signature_suites"])
                && identity["resolved_security_tier"]
                    .as_str()
                    .and_then(R2SecurityTier::parse)
                    .is_some()
        }
        Role::Initiator => string_list(&identity["requested_capabilities"]).is_some(),
    };
    if !well_formed {
        return fail(Reason::AuthenticationFailed, "the identity is malformed");
    }
    Ok(identity.clone())
}

/// A `pq_over_classical` composite signature with `ed25519` and `ml-dsa-65` components.
fn read_auth(value: &Value) -> Result<CompositeSignature, R2Error> {
    let component = |c: &Value, alg: &str, sig_bytes: usize| {
        c.as_object().is_some_and(|c| {
            has_exactly(c, &["alg", "kid", "sig_b64"], &[])
                && c["alg"] == alg
                && c["kid"].is_string()
                && canonical_base64(&c["sig_b64"], Some(sig_bytes)).is_some()
        })
    };
    let ok = value.as_object().is_some_and(|v| {
        has_exactly(v, &["binding", "classical", "pq"], &[])
            && v["binding"] == "pq_over_classical"
            && component(&v["classical"], "ed25519", 64)
            && component(&v["pq"], "ml-dsa-65", 3309)
    });
    match serde_json::from_value::<CompositeSignature>(value.clone()) {
        Ok(auth) if ok => Ok(auth),
        _ => fail(
            Reason::AuthenticationFailed,
            "auth is not an ed25519 + ml-dsa-65 pq_over_classical composite signature",
        ),
    }
}

// ── Peer authentication (contract § 7, rules 1–7; § 13.1) ──

/// Rule 1: `hybrid_required` for the default mode and every risk override, no V1 bundles, otherwise the
/// default policy.
fn handshake_verifier_policy() -> VerifierPolicy {
    let mode = "hybrid_required".to_string();
    VerifierPolicy {
        default_mode: mode.clone(),
        risk_overrides: ["low", "medium", "high"]
            .iter()
            .map(|t| (t.to_string(), mode.clone()))
            .collect(),
        allow_v1_bundles: false,
        ..VerifierPolicy::default()
    }
}

/// The policy with its defaults applied and its values checked.
#[derive(Clone)]
struct ResolvedPolicy {
    trust: PrincipalTrustStore,
    revocation: R2RevocationSource,
    max_revocation_age_seconds: u64,
    max_bundle_lifetime_seconds: u64,
    clock_skew_ms: i64,
    allowed_agent_ids: Option<HashMap<String, Vec<String>>>,
    max_session_lifetime_seconds: Option<u64>,
    now: R2Clock,
}

fn resolve_policy(policy: &R2PeerPolicy) -> Result<ResolvedPolicy, R2Error> {
    let seconds =
        |value: Option<u64>, default: u64, name: &str, max: u64| match value.unwrap_or(default) {
            v if v <= max => Ok(v),
            _ => Err(R2Error::Usage(format!(
                "policy.{name} must be an integer in [0, {max}]"
            ))),
        };
    let max_session_lifetime_seconds = match policy.max_session_lifetime_seconds {
        None => None,
        Some(v) => Some(seconds(
            Some(v),
            0,
            "max_session_lifetime_seconds",
            MAX_POLICY_SECONDS,
        )?),
    };
    Ok(ResolvedPolicy {
        trust: policy.trust.clone(),
        revocation: policy.revocation.clone(),
        max_revocation_age_seconds: seconds(
            policy.max_revocation_age_seconds,
            R2_MAX_REVOCATION_AGE_SECONDS,
            "max_revocation_age_seconds",
            MAX_POLICY_SECONDS,
        )?,
        max_bundle_lifetime_seconds: seconds(
            policy.max_bundle_lifetime_seconds,
            R2_MAX_BUNDLE_LIFETIME_SECONDS,
            "max_bundle_lifetime_seconds",
            MAX_POLICY_SECONDS,
        )?,
        clock_skew_ms: seconds(
            policy.clock_skew_seconds,
            R2_CLOCK_SKEW_SECONDS,
            "clock_skew_seconds",
            30,
        )? as i64
            * 1000,
        allowed_agent_ids: policy.allowed_agent_ids.clone(),
        max_session_lifetime_seconds,
        now: policy
            .now
            .clone()
            .unwrap_or_else(|| Arc::new(|| unix_now_millis() as i64)),
    })
}

fn check_local(local: &R2LocalIdentity, at: &str) -> Result<(), R2Error> {
    let field = |artifact: &str, name: &str| {
        local
            .signed_bundle
            .get("bundle")?
            .get(artifact)?
            .get("payload")?
            .get(name)
    };
    if field("responsible_principal_record", "human_id").and_then(Value::as_str)
        != Some(local.human_id.as_str())
        || field("agent_passport", "agent_id").and_then(Value::as_str)
            != Some(local.agent_id.as_str())
    {
        return Err(R2Error::Usage(format!(
            "{at}: human_id and agent_id must be the signed bundle's RPR human_id and passport agent_id"
        )));
    }
    if let Err(e) = canonical_bytes(&local.signed_bundle) {
        return Err(R2Error::Usage(format!(
            "{at}: the signed bundle of {} is outside dcp-jcs-v1: {e}",
            printable(&local.agent_id)
        )));
    }
    Ok(())
}

/// A handshake key of the passport (rule 4): its public key and its expiry.
struct HandshakeKey {
    public_key_b64: String,
    expires_at: Option<i64>,
}

/// Rule 4: a passport key with this kid and alg, active, kid derived from it, inside its validity window.
fn handshake_key(
    keys: Option<&Value>,
    kid: &str,
    alg: &str,
    now: i64,
    skew_ms: i64,
) -> Result<HandshakeKey, R2Error> {
    let entry = keys
        .and_then(Value::as_array)
        .and_then(|keys| keys.iter().find(|k| k.is_object() && k["kid"] == kid));
    let reject = |why: &str| {
        fail(
            Reason::AuthenticationFailed,
            format!("the {alg} handshake key {} {why}", printable(kid)),
        )
    };
    let Some(entry) = entry else {
        return reject("is not a key of the passport");
    };
    if entry["alg"] != alg {
        return reject("has another algorithm");
    }
    if entry["status"] != "active" {
        return reject("is not active");
    }
    match entry["created_at"].as_str().and_then(parse_rfc3339_millis) {
        Some(created) if created <= now.saturating_add(skew_ms) => {}
        _ => return reject("is not valid yet"),
    }
    let expires_at = match entry.get("expires_at") {
        None | Some(Value::Null) => None,
        Some(v) => match v.as_str().and_then(parse_rfc3339_millis) {
            Some(t) if t > now => Some(t),
            _ => return reject("has expired"),
        },
    };
    let public_key_b64 = entry["public_key_b64"].as_str().unwrap_or_default();
    let size = if alg == "ed25519" { 32 } else { 1952 };
    match canonical_b64(public_key_b64) {
        Some(bytes) if bytes.len() == size && derive_kid(alg, &bytes) == kid => {}
        _ => return reject("is not derived from its public key"),
    }
    Ok(HandshakeKey {
        public_key_b64: public_key_b64.to_string(),
        expires_at,
    })
}

struct AuthenticatedPeer {
    info: R2PeerInfo,
    subjects: RevocationSubjects,
    revocation_checked_at: i64,
    /// The end of the peer's credentials (bundle, handshake keys) and of the local lifetime cap.
    expires_at: i64,
}

struct AuthenticateInput<'a> {
    policy: &'a ResolvedPolicy,
    now: i64,
    identity: &'a Map<String, Value>,
    auth: &'a CompositeSignature,
    peer: Role,
    /// TH(3) or TH(7).
    signed_th: &'a [u8],
    /// The sender's handshake traffic secret, TH(4) or TH(8), and the Finished received.
    finished_secret: &'a [u8],
    finished_th: &'a [u8],
    finished: &'a [u8],
    local_agent_id: &'a str,
    expected: Option<&'a R2Pair>,
    accept: Option<&'a R2AcceptPeer>,
}

/// Rules 1–7 in order, then the acceptance callback; failures map to `admission_failed` (1, 2, 6, 7) or
/// `authentication_failed` (3, 4, 5, and a refusal of the callback).
fn authenticate_peer(a: AuthenticateInput<'_>) -> Result<AuthenticatedPeer, R2Error> {
    let AuthenticateInput {
        policy,
        now,
        identity,
        auth,
        ..
    } = a;
    let signed_bundle = &identity["bundle"];

    // 1. The bundle verifies in hybrid_required.
    let details = verify_signed_bundle_v2_at(signed_bundle, &handshake_verifier_policy(), now);
    if !details.result.verified || details.result.verification_mode != "hybrid_required" {
        let reasons = details
            .result
            .errors
            .iter()
            .take(3)
            .cloned()
            .collect::<Vec<_>>()
            .join("; ");
        return fail(
            Reason::AdmissionFailed,
            format!("the peer bundle does not verify in hybrid_required: {reasons}"),
        );
    }

    // 2. Its principal is trusted.
    let options = AdmissionOptions {
        profile: None,
        trust: Some(&policy.trust),
        revocation: None,
        now_ms: now,
    };
    let admission = evaluate_admission_v2(signed_bundle, &details, &options)
        .map_err(|e| R2Error::handshake(Reason::AdmissionFailed, e.to_string()))?;
    if admission.principal_trust != PrincipalTrust::Trusted {
        let codes = admission
            .errors
            .iter()
            .map(|e| e.code)
            .collect::<Vec<_>>()
            .join(", ");
        return fail(
            Reason::AdmissionFailed,
            format!("the peer principal is not trusted: {codes}"),
        );
    }

    // 3. The pair.
    let bundle = &signed_bundle["bundle"];
    let passport = &bundle["agent_passport"]["payload"];
    let (Some(human_id), Some(agent_id)) = (
        bundle["responsible_principal_record"]["payload"]["human_id"].as_str(),
        passport["agent_id"].as_str(),
    ) else {
        return fail(
            Reason::AdmissionFailed,
            "the peer bundle names no human_id or agent_id",
        );
    };
    if identity["agent_id"] != agent_id {
        return fail(
            Reason::AuthenticationFailed,
            "identity.agent_id is not the passport agent_id",
        );
    }
    if a.expected
        .is_some_and(|e| e.human_id != human_id || e.agent_id != agent_id)
    {
        return fail(
            Reason::AuthenticationFailed,
            format!(
                "the peer is ({}, {}), not the expected pair",
                printable(human_id),
                printable(agent_id)
            ),
        );
    }
    if let Some(allowed) = policy
        .allowed_agent_ids
        .as_ref()
        .and_then(|m| m.get(human_id))
    {
        if !allowed.iter().any(|id| id == agent_id) {
            return fail(
                Reason::AuthenticationFailed,
                format!(
                    "principal {} may not use agent_id {}",
                    printable(human_id),
                    printable(agent_id)
                ),
            );
        }
    }
    let pq_kid = auth.pq.as_ref().map(|p| p.kid.clone()).unwrap_or_default();
    let info = R2PeerInfo {
        human_id: human_id.to_string(),
        agent_id: agent_id.to_string(),
        signed_bundle: signed_bundle.clone(),
        capabilities: string_list(&passport["capabilities"]).unwrap_or_default(),
        requested_capabilities: match a.peer {
            Role::Initiator => string_list(&identity["requested_capabilities"]).unwrap_or_default(),
            Role::Responder => Vec::new(),
        },
        classical_kid: auth.classical.kid.clone(),
        pq_kid,
    };

    // 4. The handshake keys.
    let keys = passport.get("keys");
    let classical_key = handshake_key(
        keys,
        &info.classical_kid,
        "ed25519",
        now,
        policy.clock_skew_ms,
    )?;
    let pq_key = handshake_key(keys, &info.pq_kid, "ml-dsa-65", now, policy.clock_skew_ms)?;

    // 5. The composite signature and Finished.
    let role = match a.peer {
        Role::Initiator => "initiator",
        Role::Responder => "responder",
    };
    let payload = c(&signature_payload(
        role,
        human_id,
        agent_id,
        a.signed_th,
        &info.classical_kid,
        &info.pq_kid,
    ))?;
    let signed = composite_verify(
        &Ed25519Provider,
        Some(&MlDsa65Provider),
        CTX_A2A_HANDSHAKE,
        &payload,
        auth,
        &classical_key.public_key_b64,
        Some(&pq_key.public_key_b64),
    )
    .is_ok_and(|r| r.valid && r.classical_valid && r.pq_valid);
    if !signed {
        return fail(
            Reason::AuthenticationFailed,
            "the handshake signature does not verify",
        );
    }
    let expected_finished = finished_mac(a.finished_secret, a.finished_th);
    if !constant_time_eq(expected_finished.as_slice(), a.finished) {
        return fail(Reason::AuthenticationFailed, "Finished does not verify");
    }

    // 6. The session window of the bundle and its audience.
    let manifest = &bundle["manifest"];
    let instant = |name: &str| manifest[name].as_str().and_then(parse_rfc3339_millis);
    let (Some(issued), Some(expires)) =
        (instant("session_issued_at"), instant("session_expires_at"))
    else {
        return fail(
            Reason::AdmissionFailed,
            "the peer bundle has no session_issued_at and session_expires_at",
        );
    };
    if issued > now.saturating_add(policy.clock_skew_ms) {
        return fail(
            Reason::AdmissionFailed,
            "the peer bundle session has not started",
        );
    }
    if expires <= now {
        return fail(
            Reason::AdmissionFailed,
            "the peer bundle session has expired",
        );
    }
    if i128::from(expires) - i128::from(issued)
        > i128::from(policy.max_bundle_lifetime_seconds) * 1000
    {
        return fail(
            Reason::AdmissionFailed,
            format!(
                "the peer bundle lasts more than {} s",
                policy.max_bundle_lifetime_seconds
            ),
        );
    }
    match manifest.get("intended_verifier") {
        None | Some(Value::Null) => {}
        Some(v) if v == a.local_agent_id => {}
        Some(_) => {
            return fail(
                Reason::AdmissionFailed,
                "the peer bundle is intended for another verifier",
            )
        }
    }

    // 7. Revocation of the agent, every verified signer key and both handshake keys.
    let base = revocation_subjects(signed_bundle, &details);
    let kids: BTreeSet<String> = base
        .kids
        .into_iter()
        .chain([info.classical_kid.clone(), info.pq_kid.clone()])
        .collect();
    let subjects = RevocationSubjects {
        agent_ids: base.agent_ids,
        kids: kids.into_iter().collect(),
    };
    // A source that panics could not answer (the callback must not panic; this is a safety net).
    let source = &policy.revocation;
    let snapshot = catch_unwind(AssertUnwindSafe(|| source(&subjects)))
        .ok()
        .flatten();
    let codes = revocation_codes(
        &subjects,
        snapshot.as_ref(),
        policy.max_revocation_age_seconds,
        now,
    );
    let checked_at = snapshot.as_ref().and_then(snapshot_checked_at);
    let Some(revocation_checked_at) = checked_at.filter(|_| codes.is_empty()) else {
        let mut names: Vec<&str> = codes.iter().map(|e| e.code).collect();
        names.dedup();
        return fail(
            Reason::AdmissionFailed,
            format!("revocation: {}", names.join(", ")),
        );
    };

    // Last (contract § 13.1): the application decides only about an authenticated peer.
    if a.accept.is_some_and(|accept| !accept(&info)) {
        return fail(
            Reason::AuthenticationFailed,
            format!(
                "the pair ({}, {}) is not accepted",
                printable(human_id),
                printable(agent_id)
            ),
        );
    }

    let cap = policy.max_session_lifetime_seconds.map_or(i64::MAX, |s| {
        now.saturating_add((s as i64).saturating_mul(1000))
    });
    let key_expiry = |k: &HandshakeKey| k.expires_at.unwrap_or(i64::MAX);
    Ok(AuthenticatedPeer {
        info,
        subjects,
        revocation_checked_at,
        expires_at: expires
            .min(key_expiry(&classical_key))
            .min(key_expiry(&pq_key))
            .min(cap),
    })
}

fn seconds_floor(ms: i64) -> i64 {
    ms.div_euclid(1000) * 1000
}

// ── Initiator ──

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum InitiatorState {
    New,
    HelloSent,
    ConfirmSent,
    Done,
    Failed,
}

struct InitiatorPending {
    sid: [u8; 32],
    master: Secret,
    i2r: Secret,
    r2i: Secret,
    peer: AuthenticatedPeer,
    tier: R2SecurityTier,
}

/// The initiator of one handshake: [`Self::hello`], [`Self::on_welcome`], [`Self::on_established`].
pub struct R2Initiator {
    local: R2LocalIdentity,
    expected: R2Pair,
    policy: ResolvedPolicy,
    min_tier: R2SecurityTier,
    requested: Vec<String>,
    transcript: Transcript,
    state: InitiatorState,
    seed: Option<Zeroizing<Vec<u8>>>,
    hello: Option<Value>,
    pending: Option<InitiatorPending>,
    hooks: Hooks,
    random: Randomness,
}

impl fmt::Debug for R2Initiator {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("R2Initiator")
            .field("local", &(&self.local.human_id, &self.local.agent_id))
            .field("expected", &self.expected)
            .field("state", &self.state)
            .finish_non_exhaustive()
    }
}

impl R2Initiator {
    /// The initiator of one `dcp-a2a/r2` handshake.
    pub fn new(options: R2InitiatorOptions) -> Result<Self, R2Error> {
        check_local(&options.local, "R2Initiator")?;
        if !is_agent_id(&Value::String(options.expected_peer.agent_id.clone())) {
            return Err(R2Error::Usage(
                "R2Initiator: expected_peer.agent_id must be 1–256 UTF-8 bytes".into(),
            ));
        }
        Ok(R2Initiator {
            policy: resolve_policy(&options.policy)?,
            local: options.local,
            expected: options.expected_peer,
            min_tier: options.min_tier,
            requested: options.requested_capabilities,
            transcript: Transcript::new(),
            state: InitiatorState::New,
            seed: None,
            hello: None,
            pending: None,
            hooks: Hooks::default(),
            random: Randomness::default(),
        })
    }

    /// The A2A_HELLO, as bytes. Called once.
    pub fn hello(&mut self) -> Result<Vec<u8>, R2Error> {
        if self.state != InitiatorState::New {
            return Err(R2Error::Usage("R2Initiator::hello: already called".into()));
        }
        let seed = self.random.bytes(XWING_SEED_BYTES)?;
        let nonce = hex::encode(self.random.bytes(32)?.as_slice());
        let public_key = xwing_public_key(&seed)
            .map_err(|e| R2Error::Internal(format!("X-Wing key generation: {}", e.as_str())))?;
        let hello = json!({
            "type": "A2A_HELLO",
            "protocols": [R2_PROTOCOL],
            "suites": [R2_SUITE],
            "signature_suites": [R2_SIGNATURE_SUITE],
            "kem_share": {"suite": R2_SUITE, "public_key_b64": b64(&public_key)},
            "nonce": nonce,
            "responder_agent_id": self.expected.agent_id,
            "min_security_tier": self.min_tier.as_str(),
            "extensions": {},
        });
        let bytes = c(&hello)?;
        let th1 = self.transcript.add(&bytes);
        self.hooks.trace("TH1", &th1);
        self.seed = Some(seed);
        self.hello = Some(hello);
        self.state = InitiatorState::HelloSent;
        Ok(bytes)
    }

    /// Processes A2A_WELCOME (or an A2A_REJECT) and returns A2A_CONFIRM. On a failure the initiator aborts and
    /// answers nothing.
    pub fn on_welcome(&mut self, bytes: &[u8]) -> Result<Vec<u8>, R2Error> {
        if self.state != InitiatorState::HelloSent {
            return Err(R2Error::Usage(
                "R2Initiator::on_welcome: not expecting A2A_WELCOME".into(),
            ));
        }
        match self.welcome(bytes) {
            Ok(confirm) => {
                self.state = InitiatorState::ConfirmSent;
                Ok(confirm)
            }
            Err(e) => {
                self.abort();
                Err(e)
            }
        }
    }

    fn welcome(&mut self, bytes: &[u8]) -> Result<Vec<u8>, R2Error> {
        let now = (self.policy.now)();
        let hello = self.hello.clone().unwrap_or_default();
        let Some((Value::Object(w), _)) = ingest_message(bytes, R2_MAX_HANDSHAKE_MESSAGE_BYTES)
        else {
            return fail(
                Reason::UnsupportedProtocol,
                "A2A_WELCOME is not one JSON object within 1 MiB",
            );
        };
        if w.get("type").is_some_and(|t| t == "A2A_REJECT") {
            return Err(peer_rejected(&w));
        }
        if w.get("type").is_none_or(|t| t != "A2A_WELCOME")
            || !has_exactly(&w, &WELCOME_MEMBERS, &["extensions"])
        {
            return fail(
                Reason::UnsupportedProtocol,
                "not an A2A_WELCOME of dcp-a2a/r2",
            );
        }
        if w["protocol"] != R2_PROTOCOL {
            return fail(
                Reason::UnsupportedProtocol,
                "the responder chose another protocol",
            );
        }
        if w["suite"] != hello["kem_share"]["suite"] {
            return fail(
                Reason::UnsupportedSuite,
                "the suite is not the one of kem_share",
            );
        }
        if !is_lower_hex64(&w["nonce"]) || w.get("extensions").is_some_and(|e| !e.is_object()) {
            return fail(Reason::UnsupportedProtocol, "A2A_WELCOME is malformed");
        }
        let Some(ciphertext) =
            canonical_base64(&w["kem_ciphertext_b64"], Some(XWING_CIPHERTEXT_BYTES))
        else {
            return fail(
                Reason::UnsupportedSuite,
                "kem_ciphertext_b64 is not 1120 bytes of canonical base64",
            );
        };

        let mut clear = w.clone();
        clear.remove("sealed_b64");
        let th2 = self.transcript.add(&c(&Value::Object(clear))?);
        self.hooks.trace("TH2", &th2);

        let seed = self.seed.take().unwrap_or_default();
        let ss = xwing_decapsulate(&ciphertext, &seed).map_err(|e| {
            R2Error::handshake(
                Reason::AuthenticationFailed,
                format!("X-Wing decapsulation refused: {}", e.as_str()),
            )
        })?;
        drop(seed);
        self.hooks.trace("ss", ss.as_slice());
        let hs = handshake_secrets(ss.as_slice(), &th2);
        drop(ss);
        self.trace_handshake_secrets(&hs);

        // The responder's sealed part.
        let sealed = open_sealed(hs.r2i.as_slice(), &th2, &w["sealed_b64"])?;
        let identity = read_identity(&sealed["identity"], Role::Responder)?;
        let suite = identity["signature_suite"].as_str().unwrap_or_default();
        if suite != R2_SIGNATURE_SUITE || !contains_str(&hello["signature_suites"], suite) {
            return fail(
                Reason::AuthenticationFailed,
                "the responder signature suite was not offered",
            );
        }
        if !contains_str(&identity["accepted_signature_suites"], suite) {
            return fail(
                Reason::AuthenticationFailed,
                "the responder does not accept its own signature suite",
            );
        }
        let tier = identity["resolved_security_tier"]
            .as_str()
            .and_then(R2SecurityTier::parse)
            .unwrap_or(R2SecurityTier::Routine);
        if tier < self.min_tier {
            return fail(
                Reason::AuthenticationFailed,
                format!("the resolved tier {tier} is below {}", self.min_tier),
            );
        }
        let auth = read_auth(&sealed["auth"])?;
        let Some(finished) = canonical_base64(&sealed["finished_b64"], Some(32)) else {
            return fail(
                Reason::AuthenticationFailed,
                "finished_b64 is not 32 bytes of canonical base64",
            );
        };
        let th3 = self.transcript.add(&c(&Value::Object(identity.clone()))?);
        let th4 = self.transcript.add(&c(&sealed["auth"])?);
        self.hooks.trace("TH3", &th3);
        self.hooks.trace("TH4", &th4);
        let peer = authenticate_peer(AuthenticateInput {
            policy: &self.policy,
            now,
            identity: &identity,
            auth: &auth,
            peer: Role::Responder,
            signed_th: &th3,
            finished_secret: hs.r2i.as_slice(),
            finished_th: &th4,
            finished: &finished,
            local_agent_id: &self.local.agent_id,
            expected: Some(&self.expected),
            accept: None,
        })?;
        self.hooks.trace("finished_R", &finished);
        let th5 = self.transcript.add(&finished);
        self.hooks.trace("TH5", &th5);

        // A2A_CONFIRM.
        let clear_confirm = json!({"type": "A2A_CONFIRM", "protocol": R2_PROTOCOL});
        let th6 = self.transcript.add(&c(&clear_confirm)?);
        self.hooks.trace("TH6", &th6);
        let own_identity = json!({
            "agent_id": self.local.agent_id,
            "bundle": self.local.signed_bundle,
            "signature_suite": R2_SIGNATURE_SUITE,
            "requested_capabilities": self.requested,
        });
        let th7 = self.transcript.add(&c(&own_identity)?);
        self.hooks.trace("TH7", &th7);
        let own_auth = sign_transcript(&self.local, "initiator", &th7, &self.hooks)?;
        let th8 = self.transcript.add(&c(&own_auth)?);
        self.hooks.trace("TH8", &th8);
        let finished_i = finished_mac(hs.i2r.as_slice(), &th8);
        self.hooks.trace("finished_I", finished_i.as_slice());
        let th9 = self.transcript.add(finished_i.as_slice());
        self.hooks.trace("TH9", &th9);
        let plaintext = Zeroizing::new(c(&json!({
            "identity": own_identity,
            "auth": own_auth,
            "finished_b64": b64(finished_i.as_slice()),
        }))?);
        let confirm = c(&json!({
            "type": "A2A_CONFIRM",
            "protocol": R2_PROTOCOL,
            "sealed_b64": b64(&seal_part(hs.i2r.as_slice(), &th6, &plaintext)),
        }))?;

        // Application secrets: the initiator keeps them until `established`.
        let master = master_secret(hs.handshake.as_slice());
        let (i2r, r2i) = application_secrets(master.as_slice(), &th9);
        let sid = session_id_bytes(master.as_slice(), &th9);
        self.hooks.trace("MS", master.as_slice());
        self.hooks.trace("ap_i2r", i2r.as_slice());
        self.hooks.trace("ap_r2i", r2i.as_slice());
        self.hooks.trace("sid", &sid);
        self.pending = Some(InitiatorPending {
            sid,
            master,
            i2r,
            r2i,
            peer,
            tier,
        });
        Ok(confirm)
    }

    fn trace_handshake_secrets(&self, hs: &HandshakeSecrets) {
        self.hooks.trace("HS", hs.handshake.as_slice());
        self.hooks.trace("hs_i2r", hs.i2r.as_slice());
        self.hooks.trace("hs_r2i", hs.r2i.as_slice());
    }

    /// Processes the `established` record (or an A2A_REJECT) and returns the session.
    pub fn on_established(&mut self, bytes: &[u8]) -> Result<R2Session, R2Error> {
        if self.state != InitiatorState::ConfirmSent {
            return Err(R2Error::Usage(
                "R2Initiator::on_established: not expecting the established record".into(),
            ));
        }
        let Some(pending) = self.pending.take() else {
            return Err(R2Error::Usage(
                "R2Initiator::on_established: no pending handshake".into(),
            ));
        };
        match self.established(bytes, pending) {
            Ok(session) => {
                self.state = InitiatorState::Done;
                Ok(session)
            }
            Err(e) => {
                self.abort();
                Err(e)
            }
        }
    }

    fn established(
        &mut self,
        bytes: &[u8],
        pending: InitiatorPending,
    ) -> Result<R2Session, R2Error> {
        if bytes.len() <= R2_MAX_RECORD_MESSAGE_BYTES {
            if let Some((Value::Object(m), _)) = ingest_message(bytes, R2_MAX_RECORD_MESSAGE_BYTES)
            {
                if m.get("type").is_some_and(|t| t == "A2A_REJECT") {
                    return Err(peer_rejected(&m));
                }
            }
        }
        let InitiatorPending {
            sid,
            master,
            i2r,
            r2i,
            peer,
            tier,
        } = pending;
        let mut session = R2Session::new(SessionInit {
            role: Role::Initiator,
            sid,
            master,
            i2r,
            r2i,
            peer: R2Pair {
                human_id: peer.info.human_id.clone(),
                agent_id: peer.info.agent_id.clone(),
            },
            tier,
            accepted_capabilities: Vec::new(),
            expires_at: peer.expires_at,
            rekey_interval: R2_REKEY_INTERVAL,
            revocation_subjects: peer.subjects,
            revocation_source: self.policy.revocation.clone(),
            revocation_checked_at: peer.revocation_checked_at,
            max_revocation_age_seconds: self.policy.max_revocation_age_seconds,
            now: self.policy.now.clone(),
            random: self.random.clone(),
        });
        let body = match session.open_established(bytes) {
            Ok(body) => body,
            Err(e) => {
                session.discard();
                return fail(
                    Reason::AuthenticationFailed,
                    format!("the established record is refused: {e}"),
                );
            }
        };
        let accepted = string_list(
            &body
                .get("accepted_capabilities")
                .cloned()
                .unwrap_or_default(),
        );
        let rekey_interval = body.get("rekey_interval").and_then(Value::as_u64);
        let expires = body
            .get("session_expires_at")
            .and_then(Value::as_str)
            .and_then(parse_rfc3339_utc);
        let ok = has_exactly(&body, &ESTABLISHED_MEMBERS, &[])
            && body["session_id"] == session.session_id()
            && body["resolved_security_tier"] == tier.as_str()
            && accepted.as_ref().is_some_and(|list| {
                list.iter().collect::<BTreeSet<_>>().len() == list.len()
                    && list.iter().all(|c| self.requested.contains(c))
            })
            && rekey_interval.is_some_and(|n| (1..=R2_MAX_RECORDS_PER_KEY).contains(&n));
        match (ok, accepted, rekey_interval, expires) {
            (true, Some(accepted), Some(rekey_interval), Some(expires)) => {
                session.adopt(accepted, rekey_interval, expires);
                Ok(session)
            }
            _ => {
                session.discard();
                fail(
                    Reason::AuthenticationFailed,
                    "the established body does not match the handshake",
                )
            }
        }
    }

    fn abort(&mut self) {
        self.state = InitiatorState::Failed;
        self.seed = None;
        self.pending = None;
    }

    /// Tests only: replaces the hooks and the random source.
    #[cfg(test)]
    pub(crate) fn set_test_hooks(&mut self, hooks: Hooks, random: Randomness) {
        self.hooks = hooks;
        self.random = random;
    }

    /// Tests only: TH(1), TH(2), ... so far.
    #[cfg(test)]
    pub(crate) fn transcript_hashes(&self) -> Vec<[u8; 32]> {
        self.transcript.hashes().to_vec()
    }
}

// ── Responder ──

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ResponderState {
    New,
    WelcomeSent,
    Done,
    Failed,
}

struct ResponderPending {
    local_agent_id: String,
    hs: HandshakeSecrets,
    tier: R2SecurityTier,
}

/// The responder of one handshake (one per connection): [`Self::on_hello`], then [`Self::on_confirm`].
pub struct R2Responder {
    locals: HashMap<String, R2LocalIdentity>,
    policy: ResolvedPolicy,
    min_tier: R2SecurityTier,
    accept_peer: Option<R2AcceptPeer>,
    accept_capabilities: Option<R2AcceptCapabilities>,
    transcript: Transcript,
    state: ResponderState,
    pending: Option<ResponderPending>,
    hooks: Hooks,
    random: Randomness,
}

impl fmt::Debug for R2Responder {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("R2Responder")
            .field("locals", &self.locals.keys().collect::<Vec<_>>())
            .field("state", &self.state)
            .finish_non_exhaustive()
    }
}

fn reject_outcome(error: R2Error) -> Result<R2HelloOutcome, R2Error> {
    match error {
        R2Error::Handshake { code, message, .. } => Ok(R2HelloOutcome::Reject {
            bytes: reject_bytes(code),
            code,
            detail: message,
        }),
        other => Err(other),
    }
}

impl R2Responder {
    /// The responder of one `dcp-a2a/r2` handshake.
    pub fn new(options: R2ResponderOptions) -> Result<Self, R2Error> {
        if options.locals.is_empty() {
            return Err(R2Error::Usage(
                "R2Responder: locals must hold at least one local identity".into(),
            ));
        }
        let mut locals = HashMap::new();
        for local in options.locals {
            check_local(&local, "R2Responder")?;
            let agent_id = local.agent_id.clone();
            if locals.insert(agent_id.clone(), local).is_some() {
                return Err(R2Error::Usage(format!(
                    "R2Responder: agent {agent_id} is listed twice"
                )));
            }
        }
        Ok(R2Responder {
            locals,
            policy: resolve_policy(&options.policy)?,
            min_tier: options.min_tier,
            accept_peer: options.accept_peer,
            accept_capabilities: options.accept_capabilities,
            transcript: Transcript::new(),
            state: ResponderState::New,
            pending: None,
            hooks: Hooks::default(),
            random: Randomness::default(),
        })
    }

    /// Processes A2A_HELLO: A2A_WELCOME, or A2A_REJECT with its code. Called once.
    pub fn on_hello(&mut self, bytes: &[u8]) -> Result<R2HelloOutcome, R2Error> {
        if self.state != ResponderState::New {
            return Err(R2Error::Usage(
                "R2Responder::on_hello: already called".into(),
            ));
        }
        match self.hello(bytes) {
            Ok(welcome) => {
                self.state = ResponderState::WelcomeSent;
                Ok(R2HelloOutcome::Welcome(welcome))
            }
            Err(e) => {
                self.abort();
                reject_outcome(e)
            }
        }
    }

    fn hello(&mut self, bytes: &[u8]) -> Result<Vec<u8>, R2Error> {
        let Some((Value::Object(h), canonical)) =
            ingest_message(bytes, R2_MAX_HANDSHAKE_MESSAGE_BYTES)
        else {
            return fail(
                Reason::UnsupportedProtocol,
                "A2A_HELLO is not one JSON object within 1 MiB",
            );
        };
        if h.get("type").is_none_or(|t| t != "A2A_HELLO") {
            return fail(Reason::UnsupportedProtocol, "not an A2A_HELLO");
        }
        if h.contains_key("protocol_version") || !h.contains_key("protocols") {
            return fail(
                Reason::UnsupportedProtocol,
                "an r1 HELLO (protocol_version, or no protocols): r1 is never spoken",
            );
        }
        let share = h.get("kem_share").and_then(Value::as_object);
        let well_formed = has_exactly(&h, &HELLO_MEMBERS, &["extensions"])
            && is_offer_list(&h["protocols"])
            && is_offer_list(&h["suites"])
            && is_offer_list(&h["signature_suites"])
            && share.is_some_and(|s| {
                has_exactly(s, &["public_key_b64", "suite"], &[])
                    && s["suite"].is_string()
                    && s["public_key_b64"].is_string()
            })
            && is_lower_hex64(&h["nonce"])
            && h["min_security_tier"]
                .as_str()
                .and_then(R2SecurityTier::parse)
                .is_some()
            && h.get("extensions").is_none_or(Value::is_object);
        let (Some(share), true) = (share, well_formed) else {
            return fail(Reason::UnsupportedProtocol, "A2A_HELLO is malformed");
        };
        if !contains_str(&h["protocols"], R2_PROTOCOL) {
            return fail(Reason::UnsupportedProtocol, "dcp-a2a/r2 is not offered");
        }
        if share["suite"] != R2_SUITE || !contains_str(&h["suites"], R2_SUITE) {
            return fail(
                Reason::UnsupportedSuite,
                "kem_share is not XWING_SHA256_AES256GCM",
            );
        }
        let Some(public_key) =
            canonical_base64(&share["public_key_b64"], Some(XWING_PUBLIC_KEY_BYTES))
        else {
            return fail(
                Reason::UnsupportedSuite,
                "kem_share.public_key_b64 is not 1216 bytes of canonical base64",
            );
        };
        // Contract § 12.3, § 12.8: a malformed responder_agent_id is an unknown agent.
        let local_agent_id = h["responder_agent_id"]
            .as_str()
            .filter(|_| is_agent_id(&h["responder_agent_id"]))
            .filter(|id| self.locals.contains_key(*id))
            .map(str::to_string);
        let Some(local_agent_id) = local_agent_id else {
            return fail(
                Reason::UnknownAgent,
                "responder_agent_id is not hosted here",
            );
        };
        if !contains_str(&h["signature_suites"], R2_SIGNATURE_SUITE) {
            return fail(Reason::UnsupportedSuite, "no signature suite in common");
        }

        let nonce = hex::encode(self.random.bytes(32)?.as_slice());
        let eseed = self.random.bytes(XWING_ENCAPSULATION_SEED_BYTES)?;
        let (ciphertext, ss) = xwing_encapsulate(&public_key, &eseed).map_err(|e| {
            R2Error::handshake(
                Reason::UnsupportedSuite,
                format!("the X-Wing key share is refused: {}", e.as_str()),
            )
        })?;
        drop(eseed);
        let th1 = self.transcript.add(&canonical);
        self.hooks.trace("TH1", &th1);
        let clear = json!({
            "type": "A2A_WELCOME",
            "protocol": R2_PROTOCOL,
            "suite": R2_SUITE,
            "nonce": nonce,
            "kem_ciphertext_b64": b64(&ciphertext),
            "extensions": {},
        });
        let th2 = self.transcript.add(&c(&clear)?);
        self.hooks.trace("TH2", &th2);
        self.hooks.trace("ss", ss.as_slice());
        let hs = handshake_secrets(ss.as_slice(), &th2);
        drop(ss);
        self.hooks.trace("HS", hs.handshake.as_slice());
        self.hooks.trace("hs_i2r", hs.i2r.as_slice());
        self.hooks.trace("hs_r2i", hs.r2i.as_slice());
        let hello_tier = h["min_security_tier"]
            .as_str()
            .and_then(R2SecurityTier::parse)
            .unwrap_or(R2SecurityTier::Routine);
        let tier = hello_tier.max(self.min_tier);

        let local = &self.locals[&local_agent_id];
        let identity = json!({
            "agent_id": local.agent_id,
            "bundle": local.signed_bundle,
            "signature_suite": R2_SIGNATURE_SUITE,
            "accepted_signature_suites": [R2_SIGNATURE_SUITE],
            "resolved_security_tier": tier.as_str(),
        });
        let th3 = self.transcript.add(&c(&identity)?);
        self.hooks.trace("TH3", &th3);
        let auth = sign_transcript(local, "responder", &th3, &self.hooks)?;
        let th4 = self.transcript.add(&c(&auth)?);
        self.hooks.trace("TH4", &th4);
        let finished = finished_mac(hs.r2i.as_slice(), &th4);
        self.hooks.trace("finished_R", finished.as_slice());
        let th5 = self.transcript.add(finished.as_slice());
        self.hooks.trace("TH5", &th5);
        let plaintext = Zeroizing::new(c(&json!({
            "identity": identity,
            "auth": auth,
            "finished_b64": b64(finished.as_slice()),
        }))?);
        let mut welcome = clear;
        welcome["sealed_b64"] = json!(b64(&seal_part(hs.r2i.as_slice(), &th2, &plaintext)));
        self.pending = Some(ResponderPending {
            local_agent_id,
            hs,
            tier,
        });
        c(&welcome)
    }

    /// Processes A2A_CONFIRM: the session and its `established` record, an A2A_REJECT to send
    /// (`authentication_failed`, `admission_failed` or `mandate_verification_failed`), or the initiator's own
    /// A2A_REJECT, which is not answered.
    pub fn on_confirm(&mut self, bytes: &[u8]) -> Result<R2ConfirmOutcome, R2Error> {
        if self.state != ResponderState::WelcomeSent {
            return Err(R2Error::Usage(
                "R2Responder::on_confirm: not expecting A2A_CONFIRM".into(),
            ));
        }
        match self.confirm(bytes) {
            Ok((bytes, session)) => {
                self.state = ResponderState::Done;
                self.pending = None;
                Ok(R2ConfirmOutcome::Established { bytes, session })
            }
            Err(e) => {
                self.abort();
                match e {
                    R2Error::Handshake {
                        code,
                        from_peer: true,
                        ..
                    } => Ok(R2ConfirmOutcome::PeerRejected { code }),
                    R2Error::Handshake { code, message, .. } => Ok(R2ConfirmOutcome::Reject {
                        bytes: reject_bytes(code),
                        code,
                        detail: message,
                    }),
                    other => Err(other),
                }
            }
        }
    }

    fn confirm(&mut self, bytes: &[u8]) -> Result<(Vec<u8>, R2Session), R2Error> {
        let now = (self.policy.now)();
        let Some((Value::Object(m), _)) = ingest_message(bytes, R2_MAX_HANDSHAKE_MESSAGE_BYTES)
        else {
            return fail(
                Reason::AuthenticationFailed,
                "A2A_CONFIRM is not one JSON object within 1 MiB",
            );
        };
        if m.get("type").is_some_and(|t| t == "A2A_REJECT") {
            return Err(peer_rejected(&m)); // ends the handshake; nothing is answered
        }
        if m.get("type").is_none_or(|t| t != "A2A_CONFIRM")
            || !has_exactly(&m, &CONFIRM_MEMBERS, &[])
            || m["protocol"] != R2_PROTOCOL
        {
            return fail(
                Reason::AuthenticationFailed,
                "not an A2A_CONFIRM of dcp-a2a/r2",
            );
        }
        let Some(pending) = self.pending.as_ref() else {
            return Err(R2Error::Usage(
                "R2Responder::on_confirm: no pending handshake".into(),
            ));
        };
        let mut clear = m.clone();
        clear.remove("sealed_b64");
        let th6 = self.transcript.add(&c(&Value::Object(clear))?);
        self.hooks.trace("TH6", &th6);
        let sealed = open_sealed(pending.hs.i2r.as_slice(), &th6, &m["sealed_b64"])?;
        let identity = read_identity(&sealed["identity"], Role::Initiator)?;
        if identity["signature_suite"] != R2_SIGNATURE_SUITE {
            return fail(
                Reason::AuthenticationFailed,
                "the initiator signature suite is not accepted",
            );
        }
        let auth = read_auth(&sealed["auth"])?;
        let Some(finished) = canonical_base64(&sealed["finished_b64"], Some(32)) else {
            return fail(
                Reason::AuthenticationFailed,
                "finished_b64 is not 32 bytes of canonical base64",
            );
        };
        let th7 = self.transcript.add(&c(&Value::Object(identity.clone()))?);
        let th8 = self.transcript.add(&c(&sealed["auth"])?);
        self.hooks.trace("TH7", &th7);
        self.hooks.trace("TH8", &th8);
        let peer = authenticate_peer(AuthenticateInput {
            policy: &self.policy,
            now,
            identity: &identity,
            auth: &auth,
            peer: Role::Initiator,
            signed_th: &th7,
            finished_secret: pending.hs.i2r.as_slice(),
            finished_th: &th8,
            finished: &finished,
            local_agent_id: &pending.local_agent_id,
            expected: None,
            accept: self.accept_peer.as_ref(),
        })?;
        self.hooks.trace("finished_I", &finished);
        let th9 = self.transcript.add(&finished);
        self.hooks.trace("TH9", &th9);

        let master = master_secret(pending.hs.handshake.as_slice());
        let (i2r, r2i) = application_secrets(master.as_slice(), &th9);
        let sid = session_id_bytes(master.as_slice(), &th9);
        self.hooks.trace("MS", master.as_slice());
        self.hooks.trace("ap_i2r", i2r.as_slice());
        self.hooks.trace("ap_r2i", r2i.as_slice());
        self.hooks.trace("sid", &sid);
        let requested = &peer.info.requested_capabilities;
        let granted = match &self.accept_capabilities {
            Some(accept) => accept(&peer.info),
            None => requested
                .iter()
                .filter(|c| peer.info.capabilities.contains(c))
                .cloned()
                .collect(),
        };
        // Deduplicated and limited to the requested ones, whatever the callback returned (§ 13.7).
        let mut seen = BTreeSet::new();
        let accepted: Vec<String> = granted
            .into_iter()
            .filter(|c| requested.contains(c) && seen.insert(c.clone()))
            .collect();
        let expires_at = seconds_floor(peer.expires_at);
        let tier = pending.tier;
        let mut session = R2Session::new(SessionInit {
            role: Role::Responder,
            sid,
            master,
            i2r,
            r2i,
            peer: R2Pair {
                human_id: peer.info.human_id.clone(),
                agent_id: peer.info.agent_id.clone(),
            },
            tier,
            accepted_capabilities: accepted.clone(),
            expires_at,
            rekey_interval: R2_REKEY_INTERVAL,
            revocation_subjects: peer.subjects,
            revocation_source: self.policy.revocation.clone(),
            revocation_checked_at: peer.revocation_checked_at,
            max_revocation_age_seconds: self.policy.max_revocation_age_seconds,
            now: self.policy.now.clone(),
            random: self.random.clone(),
        });
        let established = session.send_established(json!({
            "session_id": session.session_id(),
            "accepted_capabilities": accepted,
            "resolved_security_tier": tier.as_str(),
            "rekey_interval": R2_REKEY_INTERVAL,
            "session_expires_at": rfc3339_seconds(expires_at),
        }))?;
        Ok((established, session))
    }

    fn abort(&mut self) {
        self.state = ResponderState::Failed;
        self.pending = None;
    }

    /// Tests only: replaces the hooks and the random source.
    #[cfg(test)]
    pub(crate) fn set_test_hooks(&mut self, hooks: Hooks, random: Randomness) {
        self.hooks = hooks;
        self.random = random;
    }

    /// Tests only: TH(1), TH(2), ... so far.
    #[cfg(test)]
    pub(crate) fn transcript_hashes(&self) -> Vec<[u8; 32]> {
        self.transcript.hashes().to_vec()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn peer_strings_in_details_are_escaped() {
        let keys = json!([{"kid": "a\"\nb", "alg": "ml-dsa-65"}]);
        let error = handshake_key(Some(&keys), "a\"\nb", "ed25519", 0, 0)
            .err()
            .unwrap();
        let R2Error::Handshake { code, message, .. } = error else {
            panic!("not a handshake error")
        };
        assert_eq!(code, Reason::AuthenticationFailed);
        assert!(!message.contains('\n'), "{message}");
        assert!(message.contains("\"a\\\"\\nb\""), "{message}");
    }
}
