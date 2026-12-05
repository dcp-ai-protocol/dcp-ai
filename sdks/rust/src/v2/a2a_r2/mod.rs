//! DCP-04 handshake revision 2 (`dcp-a2a/r2`): a signature-authenticated key exchange between two agents,
//! then a record layer with keys per direction (docs/proposals/a2a-handshake-r2, with the details its
//! implementation contract pins so that every SDK produces the same bytes).
//!
//! ```text
//!   I → R  A2A_HELLO     offers, X-Wing public key, nonce, responder_agent_id, min tier       e1
//!   R → I  A2A_WELCOME   suite, nonce, X-Wing ciphertext                                         e2
//!                        sealed under hs_r2i: {identity, auth over TH(3), finished over TH(4)}   e3 e4 e5
//!   I → R  A2A_CONFIRM   sealed under hs_i2r: {identity, auth over TH(7), finished over TH(8)}   e6 e7 e8 e9
//!   R → I  A2A_RECORD    `established`, the first r2i record of epoch 0
//! ```
//!
//! A peer is authenticated as the pair (`human_id`, `agent_id`) of a bundle that verifies in
//! `hybrid_required`, whose principal is in the local trust set, whose passport keys made a composite
//! Ed25519 + ML-DSA-65 signature over the transcript, and whose revocation snapshot is fresh. A session only
//! comes out of a completed handshake: no public API takes keys or randomness.
//!
//! Not in this implementation: delegation (a non-null `delegation` is refused with
//! `mandate_verification_failed`), resumption, HelloRetry and directory pinning (the caller passes the
//! expected pair).
//!
//! The r1 helpers of [`crate::v2::a2a`] are unchanged and never interoperate with r2.

mod handshake;
mod hooks;
pub(crate) mod primitives;
mod session;

#[cfg(test)]
mod tests_unit;
#[cfg(test)]
mod tests_vectors;

use std::fmt;

pub use handshake::{
    R2AcceptCapabilities, R2AcceptPeer, R2ConfirmOutcome, R2HelloOutcome, R2Initiator,
    R2InitiatorOptions, R2KeyMaterial, R2LocalIdentity, R2PeerInfo, R2PeerPolicy, R2Responder,
    R2ResponderOptions,
};
pub use session::{
    R2Clock, R2CloseReason, R2ContentType, R2Pair, R2Received, R2RevocationCheck,
    R2RevocationSource, R2Session,
};

// ── Constants (contract § 2) ──

/// The protocol identifier on the wire.
pub const R2_PROTOCOL: &str = "dcp-a2a/r2";
/// The one suite: X-Wing, SHA-256 (transcript, HKDF) and AES-256-GCM.
pub const R2_SUITE: &str = "XWING_SHA256_AES256GCM";
/// The one signature suite: a `pq_over_classical` composite signature.
pub const R2_SIGNATURE_SUITE: &str = "ed25519+ml-dsa-65";

/// Records per sending key after which the initiator rekeys (the responder asks for one).
pub const R2_REKEY_INTERVAL: u64 = 1000;
/// The largest record plaintext and the largest handshake message, in bytes.
pub const R2_MAX_RECORD_PLAINTEXT_BYTES: usize = 1 << 20;
/// The largest handshake message, before parsing.
pub const R2_MAX_HANDSHAKE_MESSAGE_BYTES: usize = 1 << 20;
/// The largest record message, before parsing: room for the base64 of a 2^20-byte plaintext, its tag and
/// the header.
pub const R2_MAX_RECORD_MESSAGE_BYTES: usize = 1 << 21;
/// Records per key (sequence numbers are below this).
pub const R2_MAX_RECORDS_PER_KEY: u64 = 1 << 24;
/// Plaintext bytes per key.
pub const R2_MAX_PLAINTEXT_BYTES_PER_KEY: u64 = 1 << 34;
/// The receive window: each sequence once, within `[highest − 999, highest + 1000]`.
pub const R2_RECEIVE_WINDOW: u64 = 1000;
/// How long the previous receive epoch is kept after a switch.
pub const R2_REKEY_GRACE_SECONDS: u64 = 30;
/// The default (and largest) clock skew for key and session start times.
pub const R2_CLOCK_SKEW_SECONDS: u64 = 30;
/// The default oldest revocation snapshot.
pub const R2_MAX_REVOCATION_AGE_SECONDS: u64 = 300;
/// The default longest `session_expires_at − session_issued_at` of a peer bundle.
pub const R2_MAX_BUNDLE_LIFETIME_SECONDS: u64 = 86_400;

/// The security tiers, in ascending order.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum R2SecurityTier {
    Routine,
    Standard,
    Elevated,
    Maximum,
}

impl R2SecurityTier {
    pub const ALL: [R2SecurityTier; 4] =
        [Self::Routine, Self::Standard, Self::Elevated, Self::Maximum];

    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Routine => "routine",
            Self::Standard => "standard",
            Self::Elevated => "elevated",
            Self::Maximum => "maximum",
        }
    }

    /// The tier a wire value names, or None.
    pub fn parse(value: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|t| t.as_str() == value)
    }
}

impl fmt::Display for R2SecurityTier {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

// ── Errors ──

/// The reasons of `A2A_REJECT`, which are also the codes of every handshake failure.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum R2RejectReason {
    UnsupportedProtocol,
    UnsupportedSuite,
    UnknownAgent,
    Busy,
    AuthenticationFailed,
    AdmissionFailed,
    MandateVerificationFailed,
}

impl R2RejectReason {
    pub const ALL: [R2RejectReason; 7] = [
        Self::UnsupportedProtocol,
        Self::UnsupportedSuite,
        Self::UnknownAgent,
        Self::Busy,
        Self::AuthenticationFailed,
        Self::AdmissionFailed,
        Self::MandateVerificationFailed,
    ];

    pub fn as_str(&self) -> &'static str {
        match self {
            Self::UnsupportedProtocol => "unsupported_protocol",
            Self::UnsupportedSuite => "unsupported_suite",
            Self::UnknownAgent => "unknown_agent",
            Self::Busy => "busy",
            Self::AuthenticationFailed => "authentication_failed",
            Self::AdmissionFailed => "admission_failed",
            Self::MandateVerificationFailed => "mandate_verification_failed",
        }
    }

    /// The reason a wire value names, or None.
    pub fn parse(value: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|r| r.as_str() == value)
    }
}

impl fmt::Display for R2RejectReason {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

/// The codes of a refused record or a session in the wrong state (contract § 12.4).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum R2SessionErrorCode {
    /// Refused, the session stays open: the record belongs to another session.
    WrongSession,
    /// Refused, the session stays open: not a record (size, JSON ingress, members or types).
    MalformedRecord,
    /// The plaintext to send is larger than 2^20 bytes; nothing is sent.
    RecordTooLarge,
    /// Refused, the session stays open: `seq` is not an integer in [0, 2^24).
    BadSequence,
    /// Refused, the session stays open: the epoch is not accepted now.
    UnknownEpoch,
    /// Refused, the session stays open: the sequence is outside the receive window.
    OutsideWindow,
    /// Refused, the session stays open: the sequence was already received.
    ReplayedRecord,
    /// The tag did not verify: the session is closed.
    RecordAuthenticationFailed,
    /// The plaintext is not canonical or not a plaintext: the session is closed.
    MalformedPlaintext,
    /// A content type or body the protocol does not allow here, or a peer over a per-key limit: the session
    /// is closed.
    ProtocolViolation,
    SessionClosed,
    SessionExpired,
    RevocationStale,
    KeyLimit,
    RekeyState,
}

impl R2SessionErrorCode {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::WrongSession => "wrong_session",
            Self::MalformedRecord => "malformed_record",
            Self::RecordTooLarge => "record_too_large",
            Self::BadSequence => "bad_sequence",
            Self::UnknownEpoch => "unknown_epoch",
            Self::OutsideWindow => "outside_window",
            Self::ReplayedRecord => "replayed_record",
            Self::RecordAuthenticationFailed => "record_authentication_failed",
            Self::MalformedPlaintext => "malformed_plaintext",
            Self::ProtocolViolation => "protocol_violation",
            Self::SessionClosed => "session_closed",
            Self::SessionExpired => "session_expired",
            Self::RevocationStale => "revocation_stale",
            Self::KeyLimit => "key_limit",
            Self::RekeyState => "rekey_state",
        }
    }
}

impl fmt::Display for R2SessionErrorCode {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

/// Every error of the handshake and the session.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum R2Error {
    /// The handshake failed. `from_peer` is true when the peer's `A2A_REJECT` carried the code (it is
    /// unauthenticated: it only ends the attempt).
    #[error("{code}: {message}")]
    Handshake {
        code: R2RejectReason,
        message: String,
        from_peer: bool,
    },
    /// A record was refused, or the session cannot do what was asked.
    #[error("{code}: {message}")]
    Session {
        code: R2SessionErrorCode,
        message: String,
    },
    /// A caller error: a bad option or argument, or a call in the wrong state. Nothing changed.
    #[error("invalid use: {0}")]
    Usage(String),
    /// The local signing keys or the system random source failed.
    #[error("internal error: {0}")]
    Internal(String),
}

impl R2Error {
    /// The contract's code (`authentication_failed`, `replayed_record`, ...), `invalid_use` or `internal`.
    pub fn code(&self) -> &'static str {
        match self {
            Self::Handshake { code, .. } => code.as_str(),
            Self::Session { code, .. } => code.as_str(),
            Self::Usage(_) => "invalid_use",
            Self::Internal(_) => "internal",
        }
    }

    pub(crate) fn handshake(code: R2RejectReason, message: impl Into<String>) -> Self {
        Self::Handshake {
            code,
            message: message.into(),
            from_peer: false,
        }
    }

    pub(crate) fn session(code: R2SessionErrorCode, message: impl Into<String>) -> Self {
        Self::Session {
            code,
            message: message.into(),
        }
    }
}
