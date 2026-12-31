package v2

// Wire form of dcp-a2a/r2 (docs/proposals/a2a-handshake-r2 § 7, § 9, § 11): constants, typed errors, the bytes
// ingress every message goes through, and the structural checks of each message.

import (
	"bytes"
	"encoding/base64"
	"fmt"
	"math"
	"regexp"
	"slices"
	"time"
)

// Identifiers of dcp-a2a/r2.
const (
	A2AR2Protocol       = "dcp-a2a/r2"
	A2AR2Suite          = "XWING_SHA256_AES256GCM"
	A2AR2SignatureSuite = "ed25519+ml-dsa-65"
)

// Defaults of dcp-a2a/r2 (implementation contract § 2).
const (
	A2AR2DefaultRekeyInterval            = 1000
	A2AR2DefaultMaxRevocationAgeSeconds  = 300
	A2AR2DefaultMaxBundleLifetimeSeconds = 86400
	A2AR2DefaultClockSkewSeconds         = 30
	// A2AR2MaxMessageBytes bounds a handshake message and a record plaintext before parsing.
	A2AR2MaxMessageBytes = 1 << 20
	// A2AR2MaxRecordBytes bounds an A2A_RECORD before parsing: room for the base64 of a 2^20-byte plaintext and
	// its tag.
	A2AR2MaxRecordBytes    = 1 << 21
	A2AR2ReceiveWindow     = 1000
	A2AR2RekeyGraceSeconds = 30
)

// Error codes. The first seven are the A2A_REJECT reasons (§ 11); the others are local session failures.
const (
	A2AR2CodeUnsupportedProtocol       = "unsupported_protocol"
	A2AR2CodeUnsupportedSuite          = "unsupported_suite"
	A2AR2CodeUnknownAgent              = "unknown_agent"
	A2AR2CodeBusy                      = "busy"
	A2AR2CodeAuthenticationFailed      = "authentication_failed"
	A2AR2CodeAdmissionFailed           = "admission_failed"
	A2AR2CodeMandateVerificationFailed = "mandate_verification_failed"

	// Session codes (implementation contract § 12.4). Refused before decryption, the session stays open:
	A2AR2CodeWrongSession    = "wrong_session"    // the record names another session
	A2AR2CodeMalformedRecord = "malformed_record" // not an A2A_RECORD: size, JSON ingress, members or types
	A2AR2CodeBadSequence     = "bad_sequence"     // seq is not an integer in [0, 2^24)
	A2AR2CodeUnknownEpoch    = "unknown_epoch"    // an epoch not accepted now
	A2AR2CodeOutsideWindow   = "outside_window"   // seq outside the receive window
	A2AR2CodeReplayedRecord  = "replayed_record"  // seq already received
	// The session closes:
	A2AR2CodeRecordAuthenticationFailed = "record_authentication_failed" // the tag does not verify
	A2AR2CodeMalformedPlaintext         = "malformed_plaintext"          // not a canonical record plaintext
	A2AR2CodeProtocolViolation          = "protocol_violation"           // a content type, body or limit not allowed here
	// State errors:
	A2AR2CodeRecordTooLarge  = "record_too_large" // a plaintext over 2^20 bytes to send
	A2AR2CodeSessionClosed   = "session_closed"   // the session was closed (by either side or after a failure)
	A2AR2CodeSessionExpired  = "session_expired"  // past the lifetime cap: only Close is possible
	A2AR2CodeRevocationStale = "revocation_stale" // no successful revocation check within the maximum age
	A2AR2CodeKeyLimit        = "key_limit"        // the sending key reached its limit: rekey first
	A2AR2CodeRekeyState      = "rekey_state"      // a rekey call that the role or the rekey state does not allow
	// A2AR2CodeInvalidState: a call that the role or the state does not allow.
	A2AR2CodeInvalidState = "invalid_state"
	// A2AR2CodeInvalidArgument: a caller argument or configuration that cannot be used.
	A2AR2CodeInvalidArgument = "invalid_argument"
)

var a2aR2RejectReasons = []string{
	A2AR2CodeUnsupportedProtocol, A2AR2CodeUnsupportedSuite, A2AR2CodeUnknownAgent, A2AR2CodeBusy,
	A2AR2CodeAuthenticationFailed, A2AR2CodeAdmissionFailed, A2AR2CodeMandateVerificationFailed,
}

// A2AR2Error is a failure of a dcp-a2a/r2 handshake or session. Code is one of the A2AR2Code constants. Remote is
// true when the code came from the peer's A2A_REJECT.
type A2AR2Error struct {
	Code    string
	Message string
	Remote  bool
}

func (e *A2AR2Error) Error() string {
	if e.Remote {
		return "dcp-a2a/r2: rejected by the peer: " + e.Code
	}
	return "dcp-a2a/r2: " + e.Code + ": " + e.Message
}

func a2aR2Err(code, format string, args ...interface{}) *A2AR2Error {
	return &A2AR2Error{Code: code, Message: bounded(fmt.Sprintf(format, args...))}
}

// a2aR2Tiers are the security tiers in ascending order.
var a2aR2Tiers = []string{"routine", "standard", "elevated", "maximum"}

func a2aR2TierRank(t string) int { return slices.Index(a2aR2Tiers, t) }

// a2aR2CloseReasons are the close reasons of DCP-04 § 4.4.
var a2aR2CloseReasons = []string{"complete", "timeout", "error", "revocation", "policy_violation"}

var (
	a2aR2OfferPattern  = regexp.MustCompile(`^[A-Za-z0-9._+/-]{1,64}$`)
	a2aR2HexPattern    = regexp.MustCompile(`^[0-9a-f]{64}$`)
	a2aR2DigestPattern = regexp.MustCompile(`^sha256:[0-9a-f]{64}$`)
)

// ── Ingress (§ 6.1) ──

// a2aR2Ingest is the bytes ingress of admission from bytes, applied to one message: at most 1 MiB; the candidate
// scanner (UTF-8, no BOM, RFC 8259 grammar, no lone surrogate, no duplicate key, integers within ±(2^53 − 1),
// depth); the portable integer domain on the literals (no fraction, exponent or -0); then json.Unmarshal and the
// comparison of its dcp-jcs-v1 canonical bytes with the scanner's. It returns the decoded value and its
// canonical bytes. Nothing is repaired.
func a2aR2Ingest(data []byte, limit int) (interface{}, []byte, error) {
	if len(data) > limit {
		return nil, nil, fmt.Errorf("the message exceeds %d bytes", limit)
	}
	unit := append([]byte{}, data...)
	scanned, err := ExperimentalCandidateIngress(unit)
	if err != nil {
		return nil, nil, err
	}
	if !scanned.Accepted {
		return nil, nil, fmt.Errorf("bytes rejected: %s at offset %d", scanned.Class, scanned.Offset)
	}
	if at := firstNonPortableNumber(unit); at >= 0 {
		return nil, nil, fmt.Errorf("bytes rejected: NUMBER_NOT_PORTABLE at offset %d", at)
	}
	value, err := decodeIngressJSON(unit)
	if err != nil {
		return nil, nil, fmt.Errorf("INGRESS_PARSER_MISMATCH: %v", err)
	}
	canonical, err := CanonicalizeV2(value)
	if err != nil || !bytes.Equal([]byte(canonical), scanned.Canonical) {
		return nil, nil, fmt.Errorf("INGRESS_PARSER_MISMATCH")
	}
	return value, scanned.Canonical, nil
}

// a2aR2IngestObject is a2aR2Ingest for a message that must be a JSON object.
func a2aR2IngestObject(data []byte, limit int) (map[string]interface{}, []byte, error) {
	value, canonical, err := a2aR2Ingest(data, limit)
	if err != nil {
		return nil, nil, err
	}
	obj, ok := value.(map[string]interface{})
	if !ok {
		return nil, nil, fmt.Errorf("the message is not a JSON object")
	}
	return obj, canonical, nil
}

// a2aR2Canonical is C(x): the dcp-jcs-v1 canonical bytes of a value built in memory.
func a2aR2Canonical(v interface{}) ([]byte, error) {
	s, err := CanonicalizeV2(v)
	if err != nil {
		return nil, err
	}
	return []byte(s), nil
}

// a2aR2Encode is C(x) of a value this implementation produces, checked through the same ingress (and size limit) the
// receiver runs, so that nothing is sent that the peer must refuse (an integer beyond 2^53, an ill-formed string).
func a2aR2Encode(v interface{}, limit int) ([]byte, error) {
	out, err := a2aR2Canonical(v)
	if err != nil {
		return nil, err
	}
	if _, canonical, err := a2aR2Ingest(out, limit); err != nil || !bytes.Equal(canonical, out) {
		return nil, fmt.Errorf("the value does not pass the ingress: %v", err)
	}
	return out, nil
}

// ── Field checks ──

// membersCheck says which member of obj is not in allowed, or which of required is missing ("" when none).
func membersCheck(obj map[string]interface{}, required, optional []string) string {
	for _, k := range slices.Sorted(mapsKeys(obj)) {
		if !slices.Contains(required, k) && !slices.Contains(optional, k) {
			return "unknown member " + printable(k)
		}
	}
	for _, k := range required {
		if _, ok := obj[k]; !ok {
			return "missing member " + k
		}
	}
	return ""
}

// offerList reads an offer list: an array of 1 to 16 distinct strings matching the offer pattern.
func offerList(v interface{}) ([]string, bool) {
	items, ok := v.([]interface{})
	if !ok || len(items) < 1 || len(items) > 16 {
		return nil, false
	}
	out := make([]string, 0, len(items))
	for _, item := range items {
		s, ok := item.(string)
		if !ok || !a2aR2OfferPattern.MatchString(s) || slices.Contains(out, s) {
			return nil, false
		}
		out = append(out, s)
	}
	return out, true
}

// b64Field decodes a canonical padded standard base64 string of exactly size bytes (size < 0: any size).
func b64Field(v interface{}, size int) ([]byte, bool) {
	raw, ok := canonicalB64Bytes(v)
	if !ok || (size >= 0 && len(raw) != size) {
		return nil, false
	}
	return raw, true
}

func b64(b []byte) string { return base64.StdEncoding.EncodeToString(b) }

// stringOfLength reads a non-empty string of at most max UTF-8 bytes.
func stringOfLength(v interface{}, max int) (string, bool) {
	s, ok := v.(string)
	if !ok || s == "" || len(s) > max {
		return "", false
	}
	return s, true
}

// jsonUint reads an integer value decoded by json.Unmarshal (a float64 without fraction) in [0, limit).
func jsonUint(v interface{}, limit uint64) (uint64, bool) {
	f, ok := v.(float64)
	if !ok || f != math.Trunc(f) || f < 0 || f >= float64(limit) {
		return 0, false
	}
	return uint64(f), true
}

// stringArray reads an array of strings (possibly empty).
func stringArray(v interface{}) ([]string, bool) {
	items, ok := v.([]interface{})
	if !ok {
		return nil, false
	}
	out := make([]string, 0, len(items))
	for _, item := range items {
		s, ok := item.(string)
		if !ok {
			return nil, false
		}
		out = append(out, s)
	}
	return out, true
}

func toInterfaces(list []string) []interface{} {
	out := make([]interface{}, len(list))
	for i, s := range list {
		out[i] = s
	}
	return out
}

// without returns a shallow copy of obj without member name.
func without(obj map[string]interface{}, name string) map[string]interface{} {
	out := make(map[string]interface{}, len(obj))
	for k, v := range obj {
		if k != name {
			out[k] = v
		}
	}
	return out
}

// a2aR2Time writes sent_at and session_expires_at: RFC 3339 in UTC with whole seconds, YYYY-MM-DDTHH:MM:SSZ, the
// fraction dropped (rounded down) (implementation contract § 12.1). Receivers accept an RFC 3339 UTC
// time with up to nine fractional digits.
func a2aR2Time(t time.Time) string {
	return t.UTC().Format("2006-01-02T15:04:05Z")
}

// a2aR2InstantMaxLen is the length of a timestamp with nine fractional digits, the most this layer takes.
const a2aR2InstantMaxLen = len("2006-01-02T15:04:05.999999999Z")

// a2aR2Instant reads an RFC 3339 UTC timestamp ending in Z (1 to 9 fractional digits allowed, +00:00 refused).
func a2aR2Instant(v interface{}) (time.Time, bool) {
	s, ok := v.(string)
	if !ok || len(s) == 0 || len(s) > a2aR2InstantMaxLen || s[len(s)-1] != 'Z' {
		return time.Time{}, false
	}
	return parseRFC3339(s)
}

// ── Messages ──

// a2aR2Reject builds A2A_REJECT; protocols is set for unsupported_protocol.
func a2aR2Reject(code string) []byte {
	msg := map[string]interface{}{"type": "A2A_REJECT", "reason": code}
	if code == A2AR2CodeUnsupportedProtocol {
		msg["protocols"] = []interface{}{A2AR2Protocol}
	}
	out, _ := a2aR2Canonical(msg)
	return out
}

// a2aR2RejectOf reads an A2A_REJECT: the peer's error, or nil when obj is not a reject.
func a2aR2RejectOf(obj map[string]interface{}) *A2AR2Error {
	if obj["type"] != "A2A_REJECT" {
		return nil
	}
	reason, _ := obj["reason"].(string)
	if membersCheck(obj, []string{"type", "reason"}, []string{"protocols"}) != "" || !slices.Contains(a2aR2RejectReasons, reason) {
		return &A2AR2Error{Code: A2AR2CodeUnsupportedProtocol, Message: "the peer sent an A2A_REJECT that is not understood", Remote: true}
	}
	return &A2AR2Error{Code: reason, Message: "the peer rejected the handshake", Remote: true}
}

// a2aR2Hello is a HELLO that passed § 7.2's checks.
type a2aR2Hello struct {
	responderAgentID string
	minTier          string
	publicKey        []byte
	signatureSuites  []string
}

// parseHello applies the checks of § 7.2 with the codes of the implementation contract § 12.3: a malformed HELLO
// is unsupported_protocol; a bad key share unsupported_suite; a malformed or unhosted responder_agent_id
// unknown_agent.
func parseHello(obj map[string]interface{}, hosted func(string) bool) (*a2aR2Hello, *A2AR2Error) {
	if obj["type"] != "A2A_HELLO" {
		return nil, a2aR2Err(A2AR2CodeUnsupportedProtocol, "the message is not an A2A_HELLO")
	}
	if _, r1 := obj["protocol_version"]; r1 {
		return nil, a2aR2Err(A2AR2CodeUnsupportedProtocol, "an r1 HELLO (protocol_version) is never answered in r1")
	}
	if _, ok := obj["protocols"]; !ok {
		return nil, a2aR2Err(A2AR2CodeUnsupportedProtocol, "the HELLO has no protocols")
	}
	required := []string{"type", "protocols", "suites", "signature_suites", "kem_share", "nonce", "responder_agent_id", "min_security_tier"}
	protocols, okP := offerList(obj["protocols"])
	suites, okS := offerList(obj["suites"])
	sigSuites, okG := offerList(obj["signature_suites"])
	share, okK := obj["kem_share"].(map[string]interface{})
	if okK {
		_, okSuite := share["suite"].(string)
		_, okKey := share["public_key_b64"].(string)
		okK = membersCheck(share, []string{"suite", "public_key_b64"}, nil) == "" && okSuite && okKey
	}
	nonce, _ := obj["nonce"].(string)
	tier, _ := obj["min_security_tier"].(string)
	_, hasExt := obj["extensions"]
	_, extObject := obj["extensions"].(map[string]interface{})
	if bad := membersCheck(obj, required, []string{"extensions"}); bad != "" || !okP || !okS || !okG || !okK ||
		!a2aR2HexPattern.MatchString(nonce) || a2aR2TierRank(tier) < 0 || (hasExt && !extObject) {
		return nil, a2aR2Err(A2AR2CodeUnsupportedProtocol, "the HELLO is malformed")
	}
	if !slices.Contains(protocols, A2AR2Protocol) {
		return nil, a2aR2Err(A2AR2CodeUnsupportedProtocol, "HELLO: protocols does not offer %s", A2AR2Protocol)
	}
	if share["suite"] != A2AR2Suite || !slices.Contains(suites, A2AR2Suite) {
		return nil, a2aR2Err(A2AR2CodeUnsupportedSuite, "HELLO: kem_share.suite is not %s listed in suites", A2AR2Suite)
	}
	pk, ok := b64Field(share["public_key_b64"], XWingPublicKeySize)
	if !ok {
		return nil, a2aR2Err(A2AR2CodeUnsupportedSuite, "HELLO: kem_share.public_key_b64 is not canonical base64 of %d bytes", XWingPublicKeySize)
	}
	agentID, ok := stringOfLength(obj["responder_agent_id"], 256)
	if !ok || !hosted(agentID) {
		return nil, a2aR2Err(A2AR2CodeUnknownAgent, "HELLO: responder_agent_id is not an agent hosted here")
	}
	if !slices.Contains(sigSuites, A2AR2SignatureSuite) {
		return nil, a2aR2Err(A2AR2CodeUnsupportedSuite, "HELLO: no signature suite in common")
	}
	return &a2aR2Hello{responderAgentID: agentID, minTier: tier, publicKey: pk, signatureSuites: sigSuites}, nil
}

// a2aR2Sealed is a sealed plaintext {identity, auth, finished_b64} that passed its structural checks.
type a2aR2Sealed struct {
	identity map[string]interface{}
	auth     map[string]interface{}
	finished []byte
}

// openSealed opens a sealed part, checks that the plaintext is canonical through the ingress, and checks its
// top-level form and the identity members of the role (identityRequired, plus an optional delegation, which must
// be absent or null in this implementation).
func openSealed(aead aeadOpener, iv, aad, sealed []byte, identityRequired []string) (*a2aR2Sealed, *A2AR2Error) {
	plaintext, err := aead.Open(nil, iv, sealed, aad)
	if err != nil {
		return nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "the sealed part does not open")
	}
	obj, canonical, err := a2aR2IngestObject(plaintext, A2AR2MaxMessageBytes)
	if err != nil {
		return nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "the sealed plaintext: %v", err)
	}
	if !bytes.Equal(canonical, plaintext) {
		return nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "the sealed plaintext is not in canonical form")
	}
	if bad := membersCheck(obj, []string{"identity", "auth", "finished_b64"}, nil); bad != "" {
		return nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "the sealed plaintext: %s", bad)
	}
	identity, ok := obj["identity"].(map[string]interface{})
	if !ok {
		return nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "identity is not an object")
	}
	if bad := membersCheck(identity, identityRequired, []string{"delegation"}); bad != "" {
		return nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "identity: %s", bad)
	}
	if d, present := identity["delegation"]; present && d != nil {
		return nil, a2aR2Err(A2AR2CodeMandateVerificationFailed, "delegation is not supported by this implementation")
	}
	if _, ok := stringOfLength(identity["agent_id"], 256); !ok {
		return nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "identity.agent_id is not a string of 1 to 256 bytes")
	}
	if _, ok := identity["bundle"].(map[string]interface{}); !ok {
		return nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "identity.bundle is not an object")
	}
	auth, ok := obj["auth"].(map[string]interface{})
	if !ok {
		return nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "auth is not an object")
	}
	finished, ok := b64Field(obj["finished_b64"], a2aR2SecretSize)
	if !ok {
		return nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "finished_b64 is not canonical base64 of 32 bytes")
	}
	return &a2aR2Sealed{identity: identity, auth: auth, finished: finished}, nil
}

// aeadOpener is the part of cipher.AEAD that openSealed uses.
type aeadOpener interface {
	Open(dst, nonce, ciphertext, additionalData []byte) ([]byte, error)
}
