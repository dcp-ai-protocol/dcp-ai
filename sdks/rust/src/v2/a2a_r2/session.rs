//! The record layer and the session of `dcp-a2a/r2` (docs/proposals/a2a-handshake-r2 § 8.6, § 9, § 10). A
//! session exists only after a full handshake; the caller never supplies keys.
//!
//! Per direction and epoch: its own key and IV, sequence numbers from 0, `nonce = iv XOR seq`, a fixed-length
//! AAD, and a receive window of 1000 in which each sequence is accepted once and which advances only after the
//! tag verifies. A tag failure, a plaintext that is not canonical, or a content type the protocol does not allow
//! closes the session. Rekeying mixes a fresh X-Wing secret; only the initiator starts one.

use std::collections::{BTreeMap, BTreeSet};
use std::fmt;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::Arc;

use serde_json::{json, Map, Value};
use zeroize::{Zeroize, Zeroizing};

use super::hooks::Randomness;
use super::primitives::{
    aead_open, b64, canonical_base64, canonical_bytes, ingest_message, is_lower_hex64,
    parse_rfc3339_utc, record_aad, record_nonce, rekey_secrets, rekey_transcript_hash,
    rfc3339_seconds, seal_record, traffic_keys, xwing_decapsulate, xwing_encapsulate,
    xwing_public_key, Direction, Secret, TrafficKeys, XWING_CIPHERTEXT_BYTES,
    XWING_ENCAPSULATION_SEED_BYTES, XWING_PUBLIC_KEY_BYTES, XWING_SEED_BYTES,
};
use super::{
    R2Error, R2SecurityTier, R2SessionErrorCode as Code, R2_MAX_PLAINTEXT_BYTES_PER_KEY,
    R2_MAX_RECORDS_PER_KEY, R2_MAX_RECORD_MESSAGE_BYTES, R2_MAX_RECORD_PLAINTEXT_BYTES,
    R2_RECEIVE_WINDOW, R2_REKEY_GRACE_SECONDS, R2_SUITE,
};
use crate::v2::admission::{revocation_codes, snapshot_checked_at, RevocationSubjects};

/// Returns a revocation snapshot (schemas/v2/revocation_snapshot.schema.json) for the subjects, or None when
/// the source cannot answer. It must not panic: where panics unwind, a panic is caught and counts as a source
/// that cannot answer (the handshake fails with `admission_failed`; a session check closes the session).
pub type R2RevocationSource = Arc<dyn Fn(&RevocationSubjects) -> Option<Value> + Send + Sync>;

/// The clock, in milliseconds since the Unix epoch.
pub type R2Clock = Arc<dyn Fn() -> i64 + Send + Sync>;

/// The authenticated identity of a party: its principal and its agent.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct R2Pair {
    pub human_id: String,
    pub agent_id: String,
}

/// The reasons of a `close` record (DCP-04 § 4.4).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum R2CloseReason {
    Complete,
    Timeout,
    Error,
    Revocation,
    PolicyViolation,
}

impl R2CloseReason {
    pub const ALL: [R2CloseReason; 5] = [
        Self::Complete,
        Self::Timeout,
        Self::Error,
        Self::Revocation,
        Self::PolicyViolation,
    ];

    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Complete => "complete",
            Self::Timeout => "timeout",
            Self::Error => "error",
            Self::Revocation => "revocation",
            Self::PolicyViolation => "policy_violation",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|r| r.as_str() == value)
    }
}

impl fmt::Display for R2CloseReason {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

/// The content type of a received record.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum R2ContentType {
    Data,
    Rekey,
    /// The responder asks for a rekey: the initiator decides when to call [`R2Session::start_rekey`].
    RekeyRequest,
    RekeyResponse,
    Close,
}

impl R2ContentType {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Data => "data",
            Self::Rekey => "rekey",
            Self::RekeyRequest => "rekey_request",
            Self::RekeyResponse => "rekey_response",
            Self::Close => "close",
        }
    }
}

/// What a received record carried. `reply`, when present, must be sent to the peer (a `rekey_response`).
#[derive(Debug, Clone, PartialEq)]
pub struct R2Received {
    pub content_type: R2ContentType,
    pub sent_at: String,
    pub body: Map<String, Value>,
    pub reply: Option<Vec<u8>>,
}

/// The outcome of [`R2Session::check_revocation`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum R2RevocationCheck {
    /// Every subject is `not_revoked` in a fresh snapshot.
    Ok,
    /// The session is closed. `close` is the `revocation` close record to send, when it could be sealed.
    Failed {
        codes: Vec<String>,
        close: Option<Vec<u8>>,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Role {
    Initiator,
    Responder,
}

/// What the handshake hands to a new session.
pub(crate) struct SessionInit {
    pub(crate) role: Role,
    pub(crate) sid: [u8; 32],
    pub(crate) master: Secret,
    pub(crate) i2r: Secret,
    pub(crate) r2i: Secret,
    pub(crate) peer: R2Pair,
    pub(crate) tier: R2SecurityTier,
    pub(crate) accepted_capabilities: Vec<String>,
    /// Milliseconds since the epoch: the session refuses to send or receive from then on.
    pub(crate) expires_at: i64,
    pub(crate) rekey_interval: u64,
    pub(crate) revocation_subjects: RevocationSubjects,
    pub(crate) revocation_source: R2RevocationSource,
    /// When the last snapshot was taken (its checked_at), in milliseconds.
    pub(crate) revocation_checked_at: i64,
    pub(crate) max_revocation_age_seconds: u64,
    pub(crate) now: R2Clock,
    pub(crate) random: Randomness,
}

const RECORD_MEMBERS: [&str; 5] = ["ciphertext_b64", "epoch", "seq", "session_id", "type"];
const PLAINTEXT_MEMBERS: [&str; 3] = ["body", "content_type", "sent_at"];
const MAX_EPOCH: u64 = 1 << 32;
/// Data records stop this many sequence numbers early, so rekey and close records still fit (§ 12.5).
const CONTROL_RESERVE: u64 = 8;
/// And this many plaintext bytes early.
const CONTROL_BYTE_RESERVE: u64 = 1 << 23;
const ZERO_AUDIT_HASH: &str =
    "sha256:0000000000000000000000000000000000000000000000000000000000000000";

/// The object has exactly the `required` members, plus any of `optional`.
pub(crate) fn has_exactly(
    value: &Map<String, Value>,
    required: &[&str],
    optional: &[&str],
) -> bool {
    required.iter().all(|k| value.contains_key(*k))
        && value
            .keys()
            .all(|k| required.contains(&k.as_str()) || optional.contains(&k.as_str()))
}

/// `sha256:` and 64 lowercase hexadecimal characters.
pub(crate) fn is_audit_summary_hash(value: &str) -> bool {
    value
        .strip_prefix("sha256:")
        .is_some_and(|h| h.len() == 64 && h.bytes().all(|c| matches!(c, b'0'..=b'9' | b'a'..=b'f')))
}

/// A receive window: each sequence once, at most `size` below the highest + 1, never `size` or more above it.
struct ReceiveWindow {
    next: u64,
    seen: BTreeSet<u64>,
}

impl ReceiveWindow {
    fn new() -> Self {
        ReceiveWindow {
            next: 0,
            seen: BTreeSet::new(),
        }
    }

    fn check(&self, seq: u64) -> Option<Code> {
        if seq.saturating_add(R2_RECEIVE_WINDOW) < self.next || seq >= self.next + R2_RECEIVE_WINDOW
        {
            return Some(Code::OutsideWindow);
        }
        self.seen.contains(&seq).then_some(Code::ReplayedRecord)
    }

    fn accept(&mut self, seq: u64) {
        self.seen.insert(seq);
        self.next = self.next.max(seq + 1);
        let floor = self.next.saturating_sub(R2_RECEIVE_WINDOW);
        self.seen = self.seen.split_off(&floor);
    }
}

struct SendState {
    epoch: u32,
    keys: TrafficKeys,
    seq: u64,
    bytes: u64,
}

struct ReceiveState {
    keys: TrafficKeys,
    window: ReceiveWindow,
    bytes: u64,
    /// After this instant (ms) the epoch is erased; None for the current epoch.
    retire_at: Option<i64>,
}

struct OutstandingRekey {
    seed: Zeroizing<Vec<u8>>,
    plaintext: Vec<u8>,
    epoch: u32,
}

/// A record opened and checked.
struct Opened {
    content_type: String,
    sent_at: String,
    body: Map<String, Value>,
    plaintext: Zeroizing<Vec<u8>>,
    seq: u64,
    epoch: u32,
}

/// An established `dcp-a2a/r2` session, from [`super::R2Initiator::on_established`] or
/// [`super::R2Responder::on_confirm`].
pub struct R2Session {
    role: Role,
    sid: [u8; 32],
    session_id: String,
    peer: R2Pair,
    tier: R2SecurityTier,
    revocation_subjects: RevocationSubjects,
    accepted_capabilities: Vec<String>,
    rekey_interval: u64,
    expires_at: i64,
    master: Secret,
    send: SendState,
    receive: BTreeMap<u32, ReceiveState>,
    open: bool,
    expired: bool,
    outstanding_rekey: Option<OutstandingRekey>,
    revocation_checked_at: i64,
    revocation_source: R2RevocationSource,
    max_revocation_age_seconds: u64,
    now: R2Clock,
    random: Randomness,
}

impl fmt::Debug for R2Session {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("R2Session")
            .field("role", &self.role)
            .field("session_id", &self.session_id)
            .field("peer", &self.peer)
            .field("epoch", &self.send.epoch)
            .field("open", &self.open)
            .finish_non_exhaustive()
    }
}

impl R2Session {
    pub(crate) fn new(init: SessionInit) -> Self {
        let (send_secret, receive_secret) = match init.role {
            Role::Initiator => (&init.i2r, &init.r2i),
            Role::Responder => (&init.r2i, &init.i2r),
        };
        let send = SendState {
            epoch: 0,
            keys: traffic_keys(send_secret.as_slice()),
            seq: 0,
            bytes: 0,
        };
        let mut receive = BTreeMap::new();
        receive.insert(
            0,
            ReceiveState {
                keys: traffic_keys(receive_secret.as_slice()),
                window: ReceiveWindow::new(),
                bytes: 0,
                retire_at: None,
            },
        );
        R2Session {
            role: init.role,
            sid: init.sid,
            session_id: hex::encode(init.sid),
            peer: init.peer,
            tier: init.tier,
            revocation_subjects: init.revocation_subjects,
            accepted_capabilities: init.accepted_capabilities,
            rekey_interval: init.rekey_interval,
            expires_at: init.expires_at,
            master: init.master,
            send,
            receive,
            open: true,
            expired: false,
            outstanding_rekey: None,
            revocation_checked_at: init.revocation_checked_at,
            revocation_source: init.revocation_source,
            max_revocation_age_seconds: init.max_revocation_age_seconds,
            now: init.now,
            random: init.random,
        }
    }

    /// The session identifier: 64 lowercase hexadecimal characters.
    pub fn session_id(&self) -> &str {
        &self.session_id
    }

    /// The authenticated peer.
    pub fn peer(&self) -> &R2Pair {
        &self.peer
    }

    /// True for the initiator's side of the session.
    pub fn is_initiator(&self) -> bool {
        self.role == Role::Initiator
    }

    /// The current sending epoch.
    pub fn epoch(&self) -> u32 {
        self.send.epoch
    }

    pub fn resolved_security_tier(&self) -> R2SecurityTier {
        self.tier
    }

    /// The capabilities the responder accepted (the `established` record).
    pub fn accepted_capabilities(&self) -> &[String] {
        &self.accepted_capabilities
    }

    /// Records per sending key after which [`Self::needs_rekey`] is true.
    pub fn rekey_interval(&self) -> u64 {
        self.rekey_interval
    }

    /// The instant (milliseconds since the epoch) from which the session neither sends nor receives.
    pub fn expires_at_ms(&self) -> i64 {
        self.expires_at
    }

    /// The peer's revocation subjects, which [`Self::check_revocation`] asks the source about.
    pub fn revocation_subjects(&self) -> &RevocationSubjects {
        &self.revocation_subjects
    }

    pub fn is_open(&self) -> bool {
        self.open
    }

    /// True once the current sending key has carried `rekey_interval` records: the initiator should rekey, the
    /// responder ask for one.
    pub fn needs_rekey(&self) -> bool {
        self.send.seq >= self.rekey_interval
    }

    /// Sends application data (a JSON object): the bytes of one A2A_RECORD.
    pub fn send(&mut self, body: &Value) -> Result<Vec<u8>, R2Error> {
        let body = body
            .as_object()
            .ok_or_else(|| R2Error::Usage("send: the body must be a JSON object".into()))?;
        self.usable()?;
        Ok(self.seal("data", Value::Object(body.clone()), false)?.0)
    }

    /// The initiator starts a rekey (§ 10): the bytes of a `rekey` record. At most one is outstanding.
    pub fn start_rekey(&mut self) -> Result<Vec<u8>, R2Error> {
        if self.role != Role::Initiator {
            return Err(R2Error::session(
                Code::RekeyState,
                "only the initiator starts a rekey",
            ));
        }
        if self.outstanding_rekey.is_some() {
            return Err(R2Error::session(
                Code::RekeyState,
                "a rekey is already outstanding",
            ));
        }
        self.usable()?;
        if u64::from(self.send.epoch) + 1 >= MAX_EPOCH {
            return Err(R2Error::session(Code::KeyLimit, "no epoch left"));
        }
        let seed = self.random.bytes(XWING_SEED_BYTES)?;
        let public_key = xwing_public_key(&seed)
            .map_err(|e| R2Error::Internal(format!("X-Wing key generation: {}", e.as_str())))?;
        let body = json!({"kem_share": {"suite": R2_SUITE, "public_key_b64": b64(&public_key)}});
        let (record, plaintext) = self.seal("rekey", body, true)?;
        self.outstanding_rekey = Some(OutstandingRekey {
            seed,
            plaintext,
            epoch: self.send.epoch,
        });
        Ok(record)
    }

    /// The responder asks the initiator to rekey: the bytes of a `rekey_request` record.
    pub fn request_rekey(&mut self) -> Result<Vec<u8>, R2Error> {
        if self.role != Role::Responder {
            return Err(R2Error::session(
                Code::RekeyState,
                "only the responder sends rekey_request",
            ));
        }
        self.usable()?;
        Ok(self.seal("rekey_request", json!({}), true)?.0)
    }

    /// Closes the session: the bytes of a `close` record (`final_seq` is that record's own sequence number).
    /// Allowed once the session has expired or its revocation check is stale, so a `timeout` close can still be
    /// sent. `audit_summary_hash` is `sha256:<64 lowercase hex>`.
    pub fn close(
        &mut self,
        reason: R2CloseReason,
        audit_summary_hash: &str,
    ) -> Result<Vec<u8>, R2Error> {
        if !is_audit_summary_hash(audit_summary_hash) {
            return Err(R2Error::Usage(
                "close: audit_summary_hash must be sha256:<64 lowercase hex>".into(),
            ));
        }
        if !self.open {
            return Err(R2Error::session(
                Code::SessionClosed,
                "the session is closed",
            ));
        }
        let now = (self.now)();
        self.purge(now);
        let result = self.seal_close(reason, audit_summary_hash);
        self.terminate();
        result
    }

    /// Fetches a revocation snapshot for the peer's subjects (§ 8.6). Call it at least every
    /// `max_revocation_age_seconds` and at every rekey: past that age, send and receive refuse with
    /// `revocation_stale`. Any failure (source unavailable, stale or future snapshot, a subject revoked or
    /// unknown) closes the session (contract § 13.2); the result carries the `revocation` close record to send,
    /// with `audit_summary_hash` (default 64 zeros), when it could be sealed. A malformed hash is a caller
    /// error and changes nothing.
    pub fn check_revocation(
        &mut self,
        audit_summary_hash: Option<&str>,
    ) -> Result<R2RevocationCheck, R2Error> {
        let hash = audit_summary_hash.unwrap_or(ZERO_AUDIT_HASH);
        if !is_audit_summary_hash(hash) {
            return Err(R2Error::Usage(
                "check_revocation: audit_summary_hash must be sha256:<64 lowercase hex>".into(),
            ));
        }
        if !self.open {
            return Err(R2Error::session(
                Code::SessionClosed,
                "the session is closed",
            ));
        }
        // A source that panics could not answer: the check fails and the session ends (§ 13.2).
        let (source, subjects) = (&self.revocation_source, &self.revocation_subjects);
        let snapshot = catch_unwind(AssertUnwindSafe(|| source(subjects)))
            .ok()
            .flatten();
        let now = (self.now)();
        let codes = revocation_codes(
            &self.revocation_subjects,
            snapshot.as_ref(),
            self.max_revocation_age_seconds,
            now,
        );
        if codes.is_empty() {
            if let Some(checked_at) = snapshot.as_ref().and_then(snapshot_checked_at) {
                // The newest snapshot stands, unless it is in the future, which a clock that was set back leaves.
                self.revocation_checked_at = checked_at.max(self.revocation_checked_at.min(now));
                return Ok(R2RevocationCheck::Ok);
            }
        }
        let close = self.seal_close(R2CloseReason::Revocation, hash).ok();
        self.terminate();
        let mut names: Vec<String> = codes.into_iter().map(|e| e.code.to_string()).collect();
        names.dedup();
        Ok(R2RevocationCheck::Failed {
            codes: names,
            close,
        })
    }

    /// Receives one A2A_RECORD. Refusals that close the session say so in their code (contract § 12.4).
    pub fn receive(&mut self, bytes: &[u8]) -> Result<R2Received, R2Error> {
        let opened = self.open_record(bytes, false)?;
        let content_type = match opened.content_type.as_str() {
            "data" => R2ContentType::Data,
            "close" => {
                self.check_close(&opened.body, opened.seq)?;
                self.terminate();
                R2ContentType::Close
            }
            "rekey" if self.role == Role::Responder => {
                let reply = self.answer_rekey(&opened.body, &opened.plaintext, opened.epoch)?;
                return Ok(R2Received {
                    content_type: R2ContentType::Rekey,
                    sent_at: opened.sent_at,
                    body: opened.body,
                    reply: Some(reply),
                });
            }
            "rekey_request" if self.role == Role::Initiator && opened.body.is_empty() => {
                R2ContentType::RekeyRequest
            }
            "rekey_response" if self.role == Role::Initiator => {
                self.finish_rekey(&opened.body, &opened.plaintext, opened.epoch)?;
                R2ContentType::RekeyResponse
            }
            other => {
                return Err(self.fatal(
                    Code::ProtocolViolation,
                    format!("a {} record is not allowed here", printable(other)),
                ))
            }
        };
        Ok(R2Received {
            content_type,
            sent_at: opened.sent_at,
            body: opened.body,
            reply: None,
        })
    }

    // ── for the handshake ──

    /// The responder's first record.
    pub(crate) fn send_established(&mut self, body: Value) -> Result<Vec<u8>, R2Error> {
        Ok(self.seal("established", body, true)?.0)
    }

    /// The initiator opens the first r2i record, which must be `established`: its body.
    pub(crate) fn open_established(&mut self, bytes: &[u8]) -> Result<Map<String, Value>, R2Error> {
        let opened = self.open_record(bytes, true)?;
        if opened.content_type != "established" || opened.epoch != 0 || opened.seq != 0 {
            return Err(self.fatal(
                Code::ProtocolViolation,
                "the first record is not established",
            ));
        }
        Ok(opened.body)
    }

    /// The initiator adopts the `established` body: the accepted capabilities, the responder's rekey interval
    /// when lower, and its session end when earlier.
    pub(crate) fn adopt(
        &mut self,
        accepted_capabilities: Vec<String>,
        rekey_interval: u64,
        expires_at: i64,
    ) {
        self.accepted_capabilities = accepted_capabilities;
        self.rekey_interval = self.rekey_interval.min(rekey_interval);
        self.expires_at = self.expires_at.min(expires_at);
    }

    /// A session whose handshake failed is erased without sending anything.
    pub(crate) fn discard(&mut self) {
        self.terminate();
    }

    /// Tests only: the current master secret.
    #[cfg(test)]
    pub(crate) fn master_secret(&self) -> [u8; 32] {
        *self.master
    }

    /// Tests only: counts `bytes` more plaintext as sent under the current key (it can only tighten the limit).
    #[cfg(test)]
    pub(crate) fn add_sent_bytes(&mut self, bytes: u64) {
        self.send.bytes += bytes;
    }

    // ── internals ──

    fn send_direction(&self) -> Direction {
        match self.role {
            Role::Initiator => Direction::I2r,
            Role::Responder => Direction::R2i,
        }
    }

    fn receive_direction(&self) -> Direction {
        match self.role {
            Role::Initiator => Direction::R2i,
            Role::Responder => Direction::I2r,
        }
    }

    /// Refuses when closed, expired or without a fresh revocation check.
    fn usable(&mut self) -> Result<(), R2Error> {
        if !self.open {
            return Err(R2Error::session(
                Code::SessionClosed,
                "the session is closed",
            ));
        }
        match self.blocked() {
            Some(e) => Err(e),
            None => Ok(()),
        }
    }

    /// Why the session may only close now (expired, or no fresh revocation check), or None. Erases the receive
    /// epochs whose grace has ended.
    fn blocked(&mut self) -> Option<R2Error> {
        let now = (self.now)();
        self.purge(now);
        if self.expired || now >= self.expires_at {
            self.expired = true;
            return Some(R2Error::session(
                Code::SessionExpired,
                "the session has reached the end of the peer credentials or of its lifetime",
            ));
        }
        let age = i128::from(now) - i128::from(self.revocation_checked_at);
        if age > i128::from(self.max_revocation_age_seconds) * 1000 {
            return Some(R2Error::session(
                Code::RevocationStale,
                format!(
                    "no revocation check in the last {} s",
                    self.max_revocation_age_seconds
                ),
            ));
        }
        None
    }

    /// Erases the receive epochs whose grace has ended.
    fn purge(&mut self, now: i64) {
        self.receive
            .retain(|_, state| state.retire_at.is_none_or(|t| now < t));
    }

    /// Seals one plaintext under the current sending key: the record and the plaintext.
    fn seal(
        &mut self,
        content_type: &str,
        body: Value,
        control: bool,
    ) -> Result<(Vec<u8>, Vec<u8>), R2Error> {
        if !self.open {
            return Err(R2Error::session(
                Code::SessionClosed,
                "the session is closed",
            ));
        }
        let plaintext = canonical_bytes(&json!({
            "content_type": content_type,
            "sent_at": rfc3339_seconds((self.now)()),
            "body": body,
        }))
        .map_err(|e| R2Error::Usage(format!("the body is not within dcp-jcs-v1: {e}")))?;
        if plaintext.len() > R2_MAX_RECORD_PLAINTEXT_BYTES {
            return Err(R2Error::session(
                Code::RecordTooLarge,
                format!("a record plaintext is at most {R2_MAX_RECORD_PLAINTEXT_BYTES} bytes"),
            ));
        }
        let (seq_limit, byte_limit) = if control {
            (R2_MAX_RECORDS_PER_KEY, R2_MAX_PLAINTEXT_BYTES_PER_KEY)
        } else {
            (
                R2_MAX_RECORDS_PER_KEY - CONTROL_RESERVE,
                R2_MAX_PLAINTEXT_BYTES_PER_KEY - CONTROL_BYTE_RESERVE,
            )
        };
        let length = plaintext.len() as u64;
        if self.send.seq >= seq_limit || self.send.bytes + length > byte_limit {
            return Err(R2Error::session(
                Code::KeyLimit,
                "the sending key has reached its limit: rekey first",
            ));
        }
        let seq = self.send.seq;
        let record = seal_record(
            &self.send.keys,
            &self.sid,
            self.send_direction(),
            self.send.epoch,
            seq,
            &plaintext,
        );
        self.send.seq += 1;
        self.send.bytes += length;
        Ok((record, plaintext))
    }

    fn seal_close(
        &mut self,
        reason: R2CloseReason,
        audit_summary_hash: &str,
    ) -> Result<Vec<u8>, R2Error> {
        let body = json!({
            "reason": reason.as_str(),
            "final_seq": self.send.seq,
            "audit_summary_hash": audit_summary_hash,
        });
        Ok(self.seal("close", body, true)?.0)
    }

    /// Closes the session and returns the error.
    fn fatal(&mut self, code: Code, message: impl Into<String>) -> R2Error {
        self.terminate();
        R2Error::session(code, message)
    }

    fn terminate(&mut self) {
        self.open = false;
        self.master.zeroize();
        self.send.keys.key.zeroize();
        self.send.keys.iv.zeroize();
        self.receive.clear();
        self.outstanding_rekey = None;
    }

    fn open_record(&mut self, bytes: &[u8], first: bool) -> Result<Opened, R2Error> {
        if !self.open {
            return Err(R2Error::session(
                Code::SessionClosed,
                "the session is closed",
            ));
        }
        // Past the cap or with a stale revocation check, only a peer `close` is still taken (§ 13.3).
        let blocked = if first { None } else { self.blocked() };
        let refuse = |code: Code, message: &str| Err(R2Error::session(code, message));

        let Some((value, _)) = ingest_message(bytes, R2_MAX_RECORD_MESSAGE_BYTES) else {
            return refuse(
                Code::MalformedRecord,
                "not one JSON object within the size limit",
            );
        };
        let Some(r) = value.as_object() else {
            return refuse(
                Code::MalformedRecord,
                "not one JSON object within the size limit",
            );
        };
        if !has_exactly(r, &RECORD_MEMBERS, &[]) || r["type"] != "A2A_RECORD" {
            return refuse(Code::MalformedRecord, "not an A2A_RECORD");
        }
        if !is_lower_hex64(&r["session_id"]) {
            return refuse(
                Code::MalformedRecord,
                "session_id is not 64 lowercase hex characters",
            );
        }
        if r["session_id"] != self.session_id.as_str() {
            return refuse(Code::WrongSession, "the record belongs to another session");
        }
        let Some(epoch) = r["epoch"].as_u64().filter(|e| *e < MAX_EPOCH) else {
            return refuse(
                Code::MalformedRecord,
                "epoch is not an integer in [0, 2^32)",
            );
        };
        let epoch = epoch as u32;
        let Some(seq) = r["seq"].as_u64().filter(|s| *s < R2_MAX_RECORDS_PER_KEY) else {
            return refuse(Code::BadSequence, "seq is not an integer in [0, 2^24)");
        };
        let sealed = canonical_base64(&r["ciphertext_b64"], None)
            .filter(|s| s.len() >= 16 && s.len() <= R2_MAX_RECORD_PLAINTEXT_BYTES + 16);
        let Some(sealed) = sealed else {
            return refuse(
                Code::MalformedRecord,
                "ciphertext_b64 is not canonical base64 of a sealed record",
            );
        };
        let receive_direction = self.receive_direction();
        let Some(state) = self.receive.get(&epoch) else {
            return refuse(
                Code::UnknownEpoch,
                &format!("epoch {epoch} is not accepted now"),
            );
        };
        if let Some(code) = state.window.check(seq) {
            return refuse(code, &format!("seq {seq} of epoch {epoch}"));
        }

        let aad = record_aad(&self.sid, receive_direction, epoch, seq);
        let Some(plaintext) = aead_open(
            &state.keys.key,
            &record_nonce(&state.keys.iv, seq),
            &aad,
            &sealed,
        ) else {
            return Err(self.fatal(
                Code::RecordAuthenticationFailed,
                "the record tag does not verify",
            ));
        };
        let inner = ingest_message(&plaintext, R2_MAX_RECORD_PLAINTEXT_BYTES)
            .filter(|(_, canonical)| canonical.as_slice() == plaintext.as_slice());
        let Some((Value::Object(p), _)) = inner else {
            return Err(self.fatal(
                Code::MalformedPlaintext,
                "the record plaintext is not canonical JSON",
            ));
        };
        let well_formed = has_exactly(&p, &PLAINTEXT_MEMBERS, &[])
            && p["content_type"].is_string()
            && p["sent_at"]
                .as_str()
                .is_some_and(|t| parse_rfc3339_utc(t).is_some())
            && p["body"].is_object();
        if !well_formed {
            return Err(self.fatal(
                Code::MalformedPlaintext,
                "the record plaintext is not {content_type, sent_at, body}",
            ));
        }
        let content_type = p["content_type"].as_str().unwrap_or_default().to_string();
        if content_type == "established" && !first {
            return Err(self.fatal(
                Code::ProtocolViolation,
                "established is only the first record",
            ));
        }
        // Not taken: the window does not advance, so the record can be received after a new revocation check.
        if let Some(error) = blocked.filter(|_| content_type != "close") {
            return Err(error);
        }
        let state = self
            .receive
            .get_mut(&epoch)
            .expect("the epoch was found above");
        state.window.accept(seq);
        state.bytes += plaintext.len() as u64;
        if state.bytes > R2_MAX_PLAINTEXT_BYTES_PER_KEY {
            return Err(self.fatal(
                Code::ProtocolViolation,
                "the peer exceeded the per-key limit",
            ));
        }
        let sent_at = p["sent_at"].as_str().unwrap_or_default().to_string();
        let body = p["body"].as_object().cloned().unwrap_or_default();
        Ok(Opened {
            content_type,
            sent_at,
            body,
            plaintext,
            seq,
            epoch,
        })
    }

    fn check_close(&mut self, body: &Map<String, Value>, seq: u64) -> Result<(), R2Error> {
        let ok = has_exactly(body, &["audit_summary_hash", "final_seq", "reason"], &[])
            && body["reason"]
                .as_str()
                .is_some_and(|r| R2CloseReason::parse(r).is_some())
            && body["final_seq"].as_u64() == Some(seq)
            && body["audit_summary_hash"]
                .as_str()
                .is_some_and(is_audit_summary_hash);
        if ok {
            Ok(())
        } else {
            Err(self.fatal(
                Code::ProtocolViolation,
                "a close body is {reason, final_seq (its own seq), audit_summary_hash}",
            ))
        }
    }

    /// The responder answers a `rekey`: encapsulates, sends `rekey_response` in epoch n, then switches to n+1.
    fn answer_rekey(
        &mut self,
        body: &Map<String, Value>,
        rekey_plaintext: &[u8],
        epoch: u32,
    ) -> Result<Vec<u8>, R2Error> {
        let share = body.get("kem_share").and_then(Value::as_object);
        let well_formed = has_exactly(body, &["kem_share"], &[])
            && share.is_some_and(|s| {
                has_exactly(s, &["public_key_b64", "suite"], &[]) && s["suite"] == R2_SUITE
            });
        if !well_formed {
            return Err(self.fatal(
                Code::ProtocolViolation,
                "a rekey body is {kem_share: {suite, public_key_b64}}",
            ));
        }
        if epoch != self.send.epoch || u64::from(epoch) + 1 >= MAX_EPOCH {
            return Err(self.fatal(Code::ProtocolViolation, "a rekey arrived in an old epoch"));
        }
        let public_key = share
            .and_then(|s| canonical_base64(&s["public_key_b64"], Some(XWING_PUBLIC_KEY_BYTES)));
        let Some(public_key) = public_key else {
            return Err(self.fatal(
                Code::ProtocolViolation,
                "the rekey key share is not 1216 bytes of canonical base64",
            ));
        };
        let eseed = match self.random.bytes(XWING_ENCAPSULATION_SEED_BYTES) {
            Ok(eseed) => eseed,
            Err(e) => {
                self.terminate();
                return Err(e);
            }
        };
        let (ciphertext, shared_secret) = match xwing_encapsulate(&public_key, &eseed) {
            Ok(kem) => kem,
            Err(e) => {
                return Err(self.fatal(
                    Code::ProtocolViolation,
                    format!("the rekey key share is refused: {}", e.as_str()),
                ))
            }
        };
        let (record, response_plaintext) = self.seal(
            "rekey_response",
            json!({"kem_ciphertext_b64": b64(&ciphertext)}),
            true,
        )?;
        self.switch_epoch(
            epoch,
            shared_secret.as_slice(),
            rekey_plaintext,
            &response_plaintext,
        );
        Ok(record)
    }

    /// The initiator completes its outstanding rekey and switches to n+1.
    fn finish_rekey(
        &mut self,
        body: &Map<String, Value>,
        response_plaintext: &[u8],
        epoch: u32,
    ) -> Result<(), R2Error> {
        if self
            .outstanding_rekey
            .as_ref()
            .is_none_or(|o| o.epoch != epoch)
        {
            return Err(self.fatal(
                Code::ProtocolViolation,
                "a rekey_response without an outstanding rekey",
            ));
        }
        let ciphertext = if has_exactly(body, &["kem_ciphertext_b64"], &[]) {
            canonical_base64(&body["kem_ciphertext_b64"], Some(XWING_CIPHERTEXT_BYTES))
        } else {
            None
        };
        let Some(ciphertext) = ciphertext else {
            return Err(self.fatal(
                Code::ProtocolViolation,
                "a rekey_response body is {kem_ciphertext_b64} of 1120 bytes",
            ));
        };
        let outstanding = self.outstanding_rekey.take().expect("checked above");
        let shared_secret = match xwing_decapsulate(&ciphertext, &outstanding.seed) {
            Ok(ss) => ss,
            Err(e) => {
                return Err(self.fatal(
                    Code::ProtocolViolation,
                    format!("the rekey ciphertext is refused: {}", e.as_str()),
                ))
            }
        };
        self.switch_epoch(
            epoch,
            shared_secret.as_slice(),
            &outstanding.plaintext,
            response_plaintext,
        );
        Ok(())
    }

    /// § 10 steps 3 and 4: MS[n+1], new keys for both directions, the old receive epoch kept for the grace period.
    fn switch_epoch(
        &mut self,
        epoch: u32,
        shared_secret: &[u8],
        rekey_plaintext: &[u8],
        response_plaintext: &[u8],
    ) {
        let next = epoch + 1;
        let th_rk = rekey_transcript_hash(&self.sid, next, rekey_plaintext, response_plaintext);
        let (master, i2r, r2i) = rekey_secrets(self.master.as_slice(), shared_secret, &th_rk);
        self.master = master;
        let (send_secret, receive_secret) = match self.role {
            Role::Initiator => (&i2r, &r2i),
            Role::Responder => (&r2i, &i2r),
        };
        // The old sending key is dropped, and so erased, here.
        self.send = SendState {
            epoch: next,
            keys: traffic_keys(send_secret.as_slice()),
            seq: 0,
            bytes: 0,
        };
        let retire_at = (self.now)().saturating_add(R2_REKEY_GRACE_SECONDS as i64 * 1000);
        // Only the epoch just left stays, for its grace period: an older one still in its own is dropped, and so
        // erased, now (§ 9.5).
        self.receive.retain(|n, _| *n == epoch);
        if let Some(old) = self.receive.get_mut(&epoch) {
            old.retire_at = Some(retire_at);
        }
        self.receive.insert(
            next,
            ReceiveState {
                keys: traffic_keys(receive_secret.as_slice()),
                window: ReceiveWindow::new(),
                bytes: 0,
                retire_at: None,
            },
        );
    }
}

/// A short printable form of an untrusted string, for messages.
fn printable(value: &str) -> String {
    crate::v2::admission::printable_str(value)
}

#[cfg(test)]
impl R2Session {
    /// Tests only: seals any content type and body under the current sending key.
    pub(crate) fn seal_for_tests(&mut self, content_type: &str, body: Value) -> Vec<u8> {
        self.seal(content_type, body, true).expect("sealed").0
    }

    /// Tests only (the records vectors): a session over given application secrets, at a fixed clock.
    pub(crate) fn from_secrets_for_tests(
        responder: bool,
        sid: [u8; 32],
        ap_i2r: [u8; 32],
        ap_r2i: [u8; 32],
        now: i64,
    ) -> Self {
        R2Session::new(SessionInit {
            role: if responder {
                Role::Responder
            } else {
                Role::Initiator
            },
            sid,
            master: Zeroizing::new([0u8; 32]),
            i2r: Zeroizing::new(ap_i2r),
            r2i: Zeroizing::new(ap_r2i),
            peer: R2Pair {
                human_id: "h".into(),
                agent_id: "a".into(),
            },
            tier: R2SecurityTier::Elevated,
            accepted_capabilities: Vec::new(),
            expires_at: now + 3_600_000,
            rekey_interval: super::R2_REKEY_INTERVAL,
            revocation_subjects: RevocationSubjects::default(),
            revocation_source: Arc::new(|_| None),
            revocation_checked_at: now,
            max_revocation_age_seconds: 300,
            now: Arc::new(move || now),
            random: Randomness::default(),
        })
    }
}
