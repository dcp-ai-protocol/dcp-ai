package v2

// The record layer of dcp-a2a/r2 (docs/proposals/a2a-handshake-r2 §§ 8.6, 9, 10; implementation contract § 12):
// per-direction keys and deterministic nonces, the receive window, rekeying with a fresh X-Wing exchange, close,
// the lifetime cap and the revocation re-check.
//
// Errors are *A2AR2Error with the session codes of the contract § 12.4: wrong_session, malformed_record,
// bad_sequence, unknown_epoch, outside_window and replayed_record refuse a record before decryption and leave the
// session open; record_authentication_failed, malformed_plaintext and protocol_violation close it; session_closed,
// session_expired, revocation_stale, record_too_large, key_limit and rekey_state are state errors.

import (
	"bytes"
	"encoding/hex"
	"math"
	"slices"
	"sync"
	"time"
)

// A2AR2Message is a received record's authenticated content.
type A2AR2Message struct {
	ContentType string
	SentAt      string
	Body        map[string]interface{}
	// Reply is a record the session produced in answer and the caller must send to the peer: the rekey_response
	// to a rekey (responder). nil otherwise. A rekey_request is only handed to the caller, who decides whether to
	// call StartRekey (§ 13.8).
	Reply []byte
}

// A2AR2RevocationCheck is the outcome of CheckRevocation.
type A2AR2RevocationCheck struct {
	OK bool
	// Reason says why the check failed.
	Reason string
	// Close is the `close` record (reason revocation) to send after a failed check; the session is closed.
	Close []byte
}

// a2aR2RecvEpoch is the receive state of one epoch of the peer's direction.
type a2aR2RecvEpoch struct {
	epoch    uint32
	traffic  *a2aR2Traffic
	next     uint64 // the highest accepted sequence + 1
	seen     map[uint64]struct{}
	bytes    uint64    // plaintext bytes received under this key
	retireAt time.Time // zero while it is the current epoch
}

// A2AR2Session is an established dcp-a2a/r2 session. Its methods are safe for concurrent use.
type A2AR2Session struct {
	mu        sync.Mutex
	initiator bool
	cfg       *a2aR2Config
	random    a2aR2Random
	sid       []byte
	sessionID string
	peer      A2AR2Pair
	tier      string
	requested []string
	accepted  []string
	interval  int
	expiresAt time.Time
	subjects  RevocationSubjectSet
	checkedAt time.Time // checked_at of the snapshot of the last successful revocation check

	ms        []byte // MS of the current epoch
	sendEpoch uint32
	send      *a2aR2Traffic
	sendSeq   uint64
	sendBytes uint64
	recv      []*a2aR2RecvEpoch

	rekeyKey       *xwingKey // the initiator's outstanding rekey
	rekeyPlaintext []byte

	closed bool
}

func newA2AR2Session(initiator bool, cfg *a2aR2Config, random a2aR2Random, sched *a2aR2Schedule, peer *a2aR2Peer, tier string, interval int, now time.Time) (*A2AR2Session, error) {
	sendSecret, recvSecret := sched.apR2I, sched.apI2R
	if initiator {
		sendSecret, recvSecret = sched.apI2R, sched.apR2I
	}
	send, err := newA2AR2Traffic(sendSecret)
	if err != nil {
		return nil, err
	}
	recv, err := newA2AR2Traffic(recvSecret)
	if err != nil {
		return nil, err
	}
	clear(sched.apI2R)
	clear(sched.apR2I)
	return &A2AR2Session{
		initiator: initiator,
		cfg:       cfg,
		random:    random,
		sid:       sched.sid,
		sessionID: hex.EncodeToString(sched.sid),
		peer:      peer.pair,
		tier:      tier,
		interval:  interval,
		expiresAt: expiresAtOf(peer, cfg, now),
		subjects:  peer.subjects,
		checkedAt: peer.checkedAt,
		ms:        sched.ms,
		send:      send,
		recv:      []*a2aR2RecvEpoch{{epoch: 0, traffic: recv, seen: map[uint64]struct{}{}}},
	}, nil
}

// SessionID is the public session identifier: 64 lowercase hex characters.
func (s *A2AR2Session) SessionID() string { return s.sessionID }

// Peer is the authenticated pair of the other side.
func (s *A2AR2Session) Peer() A2AR2Pair { return s.peer }

// ResolvedSecurityTier is the session's tier.
func (s *A2AR2Session) ResolvedSecurityTier() string { return s.tier }

// AcceptedCapabilities are the capabilities the responder accepted.
func (s *A2AR2Session) AcceptedCapabilities() []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return slices.Clone(s.accepted)
}

// ExpiresAt is the session's lifetime cap: from it on, nothing is sent or received but Close.
func (s *A2AR2Session) ExpiresAt() time.Time {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.expiresAt
}

// Epoch is the current sending epoch.
func (s *A2AR2Session) Epoch() uint32 {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.sendEpoch
}

// RekeyDue reports that the sending key has protected at least the rekey interval's number of records.
func (s *A2AR2Session) RekeyDue() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.sendSeq >= uint64(s.interval)
}

// Closed reports whether the session is closed.
func (s *A2AR2Session) Closed() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.closed
}

func (s *A2AR2Session) sendDirection() byte {
	if s.initiator {
		return a2aR2DirectionI2R
	}
	return a2aR2DirectionR2I
}

func (s *A2AR2Session) recvDirection() byte {
	if s.initiator {
		return a2aR2DirectionR2I
	}
	return a2aR2DirectionI2R
}

// usable refuses a session that is closed, at or past its lifetime cap, or whose last successful revocation check
// is older than the maximum revocation age (§ 12.6, § 12.7).
func (s *A2AR2Session) usable(now time.Time) *A2AR2Error {
	switch {
	case s.closed:
		return a2aR2Err(A2AR2CodeSessionClosed, "the session is closed")
	case !now.Before(s.expiresAt):
		return a2aR2Err(A2AR2CodeSessionExpired, "the session ended at %s; only Close is possible", a2aR2Time(s.expiresAt))
	case now.Sub(s.checkedAt) > s.cfg.maxRevocationAge:
		return a2aR2Err(A2AR2CodeRevocationStale, "no revocation check in the last %d s; call CheckRevocation", int64(s.cfg.maxRevocationAge/time.Second))
	}
	return nil
}

// closeNow ends the session and erases its keys.
func (s *A2AR2Session) closeNow() {
	s.closed = true
	s.send.erase()
	for _, r := range s.recv {
		r.traffic.erase()
	}
	s.recv = nil
	clear(s.ms)
	s.rekeyKey.erase()
	s.rekeyKey = nil
}

// fatal closes the session and returns the error.
func (s *A2AR2Session) fatal(code, format string, args ...interface{}) *A2AR2Error {
	s.closeNow()
	return a2aR2Err(code, format, args...)
}

// ── Sealing ──

// sealA2AR2Record seals plaintext under t for (sid, direction, epoch, seq) and encodes the A2A_RECORD.
func sealA2AR2Record(t *a2aR2Traffic, sid []byte, direction byte, epoch uint32, seq uint64, plaintext []byte) ([]byte, error) {
	ct := t.aead.Seal(nil, recordNonce(t.iv, seq), plaintext, recordAAD(sid, direction, epoch, seq))
	// Every member is made here, and a plaintext of at most 2^20 bytes keeps the record under its size limit: only
	// the plaintext, which holds the caller's body, goes through the ingress check of a2aR2Encode.
	return a2aR2Canonical(map[string]interface{}{
		"type":           "A2A_RECORD",
		"session_id":     hex.EncodeToString(sid),
		"epoch":          int64(epoch),
		"seq":            int64(seq),
		"ciphertext_b64": b64(ct),
	})
}

// a2aR2ControlReserve keeps the last sequence numbers and bytes of a key for rekey and close records: data stops at
// seq 2^24 − 8 and when the plaintext under the key would exceed 2^34 − 2^23 bytes (§ 12.5).
const (
	a2aR2ControlReserveRecords = 8
	a2aR2ControlReserveBytes   = 1 << 23
)

// seal protects one record of the sending direction.
func (s *A2AR2Session) seal(contentType string, body map[string]interface{}, now time.Time) (record, plaintext []byte, aerr *A2AR2Error) {
	if body == nil {
		body = map[string]interface{}{}
	}
	plaintext, err := a2aR2Encode(map[string]interface{}{"content_type": contentType, "sent_at": a2aR2Time(now), "body": body}, A2AR2MaxRecordBytes)
	if err != nil {
		return nil, nil, a2aR2Err(A2AR2CodeInvalidArgument, "the record body: %v", err)
	}
	if len(plaintext) > a2aR2MaxRecordPayload {
		return nil, nil, a2aR2Err(A2AR2CodeRecordTooLarge, "a record plaintext is at most 2^20 bytes")
	}
	seqLimit, byteLimit := uint64(a2aR2MaxRecordSeq), uint64(a2aR2MaxBytesPerKey)
	if contentType == "data" {
		seqLimit -= a2aR2ControlReserveRecords
		byteLimit -= a2aR2ControlReserveBytes
	}
	if s.sendSeq >= seqLimit || s.sendBytes+uint64(len(plaintext)) > byteLimit {
		return nil, nil, a2aR2Err(A2AR2CodeKeyLimit, "the sending key has reached its limit: rekey first")
	}
	record, err = sealA2AR2Record(s.send, s.sid, s.sendDirection(), s.sendEpoch, s.sendSeq, plaintext)
	if err != nil {
		return nil, nil, a2aR2Err(A2AR2CodeInvalidArgument, "%v", err)
	}
	s.sendSeq++
	s.sendBytes += uint64(len(plaintext))
	return record, plaintext, nil
}

// Send protects an application message (content type data).
func (s *A2AR2Session) Send(body map[string]interface{}) ([]byte, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := s.cfg.instant()
	if aerr := s.usable(now); aerr != nil {
		return nil, aerr
	}
	if body == nil {
		return nil, a2aR2Err(A2AR2CodeInvalidArgument, "the body must be a JSON object")
	}
	record, _, aerr := s.seal("data", body, now)
	if aerr != nil {
		return nil, aerr
	}
	return record, nil
}

// sendEstablished is the responder's first record (§ 9.4).
func (s *A2AR2Session) sendEstablished(now time.Time) ([]byte, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	record, _, aerr := s.seal("established", map[string]interface{}{
		"session_id":             s.sessionID,
		"accepted_capabilities":  toInterfaces(s.accepted),
		"resolved_security_tier": s.tier,
		"rekey_interval":         int64(s.interval),
		"session_expires_at":     a2aR2Time(s.expiresAt),
	}, now)
	if aerr != nil {
		return nil, aerr
	}
	return record, nil
}

// ── Opening ──

type a2aR2Opened struct {
	epoch       uint32
	seq         uint64
	contentType string
	sentAt      string
	body        map[string]interface{}
	plaintext   []byte
}

// retire erases the previous epoch once its grace period is over.
func (s *A2AR2Session) retire(now time.Time) {
	kept := s.recv[:0]
	for _, r := range s.recv {
		if !r.retireAt.IsZero() && !now.Before(r.retireAt) {
			r.traffic.erase()
			continue
		}
		kept = append(kept, r)
	}
	s.recv = kept
}

// open refuses a record before decryption (the session stays open), and closes the session on a tag failure, a
// peer over the per-key limit or a plaintext that is not a canonical record plaintext. With blocked set (expired, or
// a stale revocation check), a record other than `close` is refused with it before the window advances, so it can
// still be received after a new revocation check.
func (s *A2AR2Session) open(data []byte, now time.Time, blocked *A2AR2Error) (*a2aR2Opened, *A2AR2Error) {
	refuse := func(code, format string, args ...interface{}) (*a2aR2Opened, *A2AR2Error) {
		return nil, a2aR2Err(code, format, args...)
	}
	obj, _, err := a2aR2IngestObject(data, A2AR2MaxRecordBytes)
	if err != nil {
		return refuse(A2AR2CodeMalformedRecord, "record: %v", err)
	}
	if obj["type"] != "A2A_RECORD" || membersCheck(obj, []string{"type", "session_id", "epoch", "seq", "ciphertext_b64"}, nil) != "" {
		return refuse(A2AR2CodeMalformedRecord, "not an A2A_RECORD")
	}
	id, _ := obj["session_id"].(string)
	if !a2aR2HexPattern.MatchString(id) {
		return refuse(A2AR2CodeMalformedRecord, "record: session_id is not 64 lowercase hex characters")
	}
	if id != s.sessionID {
		return refuse(A2AR2CodeWrongSession, "the record belongs to another session")
	}
	epoch64, ok := jsonUint(obj["epoch"], 1<<32)
	if !ok {
		return refuse(A2AR2CodeMalformedRecord, "record: epoch is not an integer in [0, 2^32)")
	}
	seq, ok := jsonUint(obj["seq"], a2aR2MaxRecordSeq)
	if !ok {
		return refuse(A2AR2CodeBadSequence, "record: seq is not an integer in [0, 2^24)")
	}
	ct, ok := b64Field(obj["ciphertext_b64"], -1)
	if !ok || len(ct) < a2aR2TagSize || len(ct)-a2aR2TagSize > a2aR2MaxRecordPayload {
		return refuse(A2AR2CodeMalformedRecord, "record: ciphertext_b64 is not canonical base64 of a sealed record")
	}
	epoch := uint32(epoch64)
	s.retire(now)
	var r *a2aR2RecvEpoch
	for _, candidate := range s.recv {
		if candidate.epoch == epoch {
			r = candidate
		}
	}
	if r == nil {
		return refuse(A2AR2CodeUnknownEpoch, "epoch %d is not accepted now", epoch)
	}
	if (r.next > A2AR2ReceiveWindow && seq < r.next-A2AR2ReceiveWindow) || seq >= r.next+A2AR2ReceiveWindow {
		return refuse(A2AR2CodeOutsideWindow, "seq %d of epoch %d is outside the receive window", seq, epoch)
	}
	if _, seen := r.seen[seq]; seen {
		return refuse(A2AR2CodeReplayedRecord, "seq %d of epoch %d was already received", seq, epoch)
	}
	plaintext, err := r.traffic.aead.Open(nil, recordNonce(r.traffic.iv, seq), ct, recordAAD(s.sid, s.recvDirection(), epoch, seq))
	if err != nil {
		return nil, s.fatal(A2AR2CodeRecordAuthenticationFailed, "the record tag does not verify")
	}
	content, canonical, err := a2aR2IngestObject(plaintext, A2AR2MaxMessageBytes)
	if err != nil || !bytes.Equal(canonical, plaintext) {
		return nil, s.fatal(A2AR2CodeMalformedPlaintext, "the record plaintext is not canonical JSON")
	}
	contentType, okType := content["content_type"].(string)
	_, okTime := a2aR2Instant(content["sent_at"])
	body, okBody := content["body"].(map[string]interface{})
	if membersCheck(content, []string{"content_type", "sent_at", "body"}, nil) != "" || !okType || !okTime || !okBody {
		return nil, s.fatal(A2AR2CodeMalformedPlaintext, "the record plaintext is not {content_type, sent_at, body}")
	}
	if blocked != nil && contentType != "close" {
		return nil, blocked
	}
	// The window advances only once the tag verified and the record is taken.
	r.seen[seq] = struct{}{}
	if seq+1 > r.next {
		r.next = seq + 1
		if r.next > A2AR2ReceiveWindow {
			for old := range r.seen {
				if old < r.next-A2AR2ReceiveWindow {
					delete(r.seen, old)
				}
			}
		}
	}
	r.bytes += uint64(len(plaintext))
	if r.bytes > a2aR2MaxBytesPerKey {
		return nil, s.fatal(A2AR2CodeProtocolViolation, "the peer exceeded the per-key limit")
	}
	return &a2aR2Opened{epoch: epoch, seq: seq, contentType: contentType, sentAt: content["sent_at"].(string), body: body, plaintext: plaintext}, nil
}

// receiveEstablished opens the responder's `established` record at the initiator. The handshake reports any
// failure as authentication_failed.
func (s *A2AR2Session) receiveEstablished(data []byte) *A2AR2Error {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := s.cfg.instant()
	if aerr := s.usable(now); aerr != nil {
		return aerr
	}
	o, aerr := s.open(data, now, nil)
	if aerr != nil {
		s.closeNow()
		return aerr
	}
	if o.contentType != "established" || o.epoch != 0 || o.seq != 0 {
		return s.fatal(A2AR2CodeProtocolViolation, "the first record is not `established` (epoch 0, seq 0)")
	}
	b := o.body
	interval, okInterval := jsonUint(b["rekey_interval"], a2aR2MaxRecordSeq+1)
	accepted, okAccepted := stringArray(b["accepted_capabilities"])
	expires, okExpires := a2aR2Instant(b["session_expires_at"])
	if membersCheck(b, []string{"session_id", "accepted_capabilities", "resolved_security_tier", "rekey_interval", "session_expires_at"}, nil) != "" ||
		b["session_id"] != s.sessionID || b["resolved_security_tier"] != s.tier || !okInterval || interval < 1 || !okAccepted || !okExpires ||
		len(slices.Compact(slices.Sorted(slices.Values(accepted)))) != len(accepted) ||
		slices.ContainsFunc(accepted, func(c string) bool { return !slices.Contains(s.requested, c) }) {
		return s.fatal(A2AR2CodeProtocolViolation, "the established body does not match the handshake")
	}
	s.accepted = accepted
	s.interval = min(s.interval, int(interval))
	if expires.Before(s.expiresAt) {
		s.expiresAt = expires
	}
	return nil
}

// Receive opens a record of the peer. A rekey is answered here (the message carries the Reply to send). Past the
// lifetime cap or with a stale revocation check, only the peer's `close` is still accepted; anything else is
// refused with session_expired or revocation_stale (§ 13.3).
func (s *A2AR2Session) Receive(data []byte) (*A2AR2Message, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := s.cfg.instant()
	state := s.usable(now)
	if state != nil && state.Code == A2AR2CodeSessionClosed {
		return nil, state
	}
	o, aerr := s.open(data, now, state)
	if aerr != nil {
		if state != nil {
			return nil, state
		}
		return nil, aerr
	}
	msg := &A2AR2Message{ContentType: o.contentType, SentAt: o.sentAt, Body: o.body}
	switch {
	case o.contentType == "data":
		return msg, nil
	case o.contentType == "close":
		b := o.body
		reason, _ := b["reason"].(string)
		finalSeq, seqOK := jsonUint(b["final_seq"], a2aR2MaxRecordSeq)
		hash, _ := b["audit_summary_hash"].(string)
		if membersCheck(b, []string{"reason", "final_seq", "audit_summary_hash"}, nil) != "" || !slices.Contains(a2aR2CloseReasons, reason) ||
			!seqOK || finalSeq != o.seq || !a2aR2DigestPattern.MatchString(hash) {
			violation := s.fatal(A2AR2CodeProtocolViolation, "a close body is {reason, final_seq (its own seq), audit_summary_hash}")
			if state != nil {
				return nil, state
			}
			return nil, violation
		}
		s.closeNow()
		return msg, nil
	case o.contentType == "rekey" && !s.initiator:
		reply, aerr := s.answerRekey(o, now)
		if aerr != nil {
			return nil, aerr
		}
		msg.Reply = reply
		return msg, nil
	case o.contentType == "rekey_request" && s.initiator && membersCheck(o.body, nil, nil) == "":
		return msg, nil
	case o.contentType == "rekey_response" && s.initiator:
		if aerr := s.completeRekey(o, now); aerr != nil {
			return nil, aerr
		}
		return msg, nil
	}
	return nil, s.fatal(A2AR2CodeProtocolViolation, "a %s record is not allowed here", printable(o.contentType))
}

// ── Rekey (§ 10) ──

// switchEpoch installs the secrets of epoch n+1 after this side's switch: the sending key moves to n+1, records of
// epoch n stay accepted for the grace period, and anything older is erased with MS[n].
func (s *A2AR2Session) switchEpoch(msNext, sendSecret, recvSecret []byte, now time.Time) *A2AR2Error {
	send, err := newA2AR2Traffic(sendSecret)
	if err != nil {
		return s.fatal(A2AR2CodeProtocolViolation, "%v", err)
	}
	recv, err := newA2AR2Traffic(recvSecret)
	if err != nil {
		return s.fatal(A2AR2CodeProtocolViolation, "%v", err)
	}
	clear(sendSecret)
	clear(recvSecret)
	clear(s.ms)
	s.ms = msNext
	s.send.erase()
	s.send = send
	s.sendEpoch++
	s.sendSeq, s.sendBytes = 0, 0
	var kept []*a2aR2RecvEpoch
	for _, r := range s.recv {
		if r.retireAt.IsZero() {
			r.retireAt = now.Add(A2AR2RekeyGraceSeconds * time.Second)
			kept = append(kept, r)
		} else {
			r.traffic.erase()
		}
	}
	s.recv = append(kept, &a2aR2RecvEpoch{epoch: s.sendEpoch, traffic: recv, seen: map[uint64]struct{}{}})
	return nil
}

// rekeyShare reads {kem_share: {suite, public_key_b64}}.
func rekeyShare(body map[string]interface{}) ([]byte, bool) {
	if membersCheck(body, []string{"kem_share"}, nil) != "" {
		return nil, false
	}
	share, ok := body["kem_share"].(map[string]interface{})
	if !ok || membersCheck(share, []string{"suite", "public_key_b64"}, nil) != "" || share["suite"] != A2AR2Suite {
		return nil, false
	}
	return b64Field(share["public_key_b64"], XWingPublicKeySize)
}

// startRekey sends `rekey` with a fresh X-Wing key (initiator).
func (s *A2AR2Session) startRekey(now time.Time) ([]byte, *A2AR2Error) {
	seed, err := s.random.XWingSeed()
	if err != nil {
		return nil, a2aR2Err(A2AR2CodeInvalidArgument, "randomness: %v", err)
	}
	key, err := xwingKeyFromSeed(seed) // copies the seed
	clear(seed)
	if err != nil {
		return nil, a2aR2Err(A2AR2CodeInvalidArgument, "%v", err)
	}
	record, plaintext, aerr := s.seal("rekey", map[string]interface{}{
		"kem_share": map[string]interface{}{"suite": A2AR2Suite, "public_key_b64": b64(key.pk)},
	}, now)
	if aerr != nil {
		key.erase()
		return nil, aerr
	}
	s.rekeyKey, s.rekeyPlaintext = key, plaintext
	return record, nil
}

// StartRekey starts a rekey (initiator only, one at a time). The contract asks the caller to re-check revocation
// (CheckRevocation) at each rekey.
func (s *A2AR2Session) StartRekey() ([]byte, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := s.cfg.instant()
	if aerr := s.usable(now); aerr != nil {
		return nil, aerr
	}
	switch {
	case !s.initiator:
		return nil, a2aR2Err(A2AR2CodeRekeyState, "only the initiator starts a rekey; use RequestRekey")
	case s.rekeyKey != nil:
		return nil, a2aR2Err(A2AR2CodeRekeyState, "a rekey is already outstanding")
	case s.sendEpoch == math.MaxUint32:
		return nil, a2aR2Err(A2AR2CodeKeyLimit, "no epoch is left")
	}
	record, aerr := s.startRekey(now)
	if aerr != nil {
		return nil, aerr
	}
	return record, nil
}

// RequestRekey asks the initiator for a rekey (responder only).
func (s *A2AR2Session) RequestRekey() ([]byte, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := s.cfg.instant()
	if aerr := s.usable(now); aerr != nil {
		return nil, aerr
	}
	if s.initiator {
		return nil, a2aR2Err(A2AR2CodeRekeyState, "only the responder sends rekey_request")
	}
	record, _, aerr := s.seal("rekey_request", map[string]interface{}{}, now)
	if aerr != nil {
		return nil, aerr
	}
	return record, nil
}

// answerRekey is the responder's side: encapsulate, send rekey_response under epoch n, then switch.
func (s *A2AR2Session) answerRekey(o *a2aR2Opened, now time.Time) ([]byte, *A2AR2Error) {
	if o.epoch != s.sendEpoch || s.sendEpoch == math.MaxUint32 {
		return nil, s.fatal(A2AR2CodeProtocolViolation, "a rekey arrived under epoch %d while the current epoch is %d", o.epoch, s.sendEpoch)
	}
	pk, ok := rekeyShare(o.body)
	if !ok {
		return nil, s.fatal(A2AR2CodeProtocolViolation, "a rekey body is {kem_share: {suite, public_key_b64}}")
	}
	eseed, err := s.random.EncapsulationSeed()
	if err != nil {
		return nil, a2aR2Err(A2AR2CodeInvalidArgument, "randomness: %v", err)
	}
	ss, ct, err := xwingEncapsulate(pk, bytes.Clone(eseed))
	if err != nil {
		return nil, s.fatal(A2AR2CodeProtocolViolation, "the rekey key share is refused: %v", err)
	}
	defer clear(ss)
	record, plaintext, aerr := s.seal("rekey_response", map[string]interface{}{"kem_ciphertext_b64": b64(ct)}, now)
	if aerr != nil {
		return nil, aerr
	}
	thRk := rekeyTranscript(s.sid, s.sendEpoch+1, o.plaintext, plaintext)
	msNext, apI2R, apR2I := rekeySecrets(s.ms, ss, thRk)
	if aerr := s.switchEpoch(msNext, apR2I, apI2R, now); aerr != nil {
		return nil, aerr
	}
	return record, nil
}

// completeRekey is the initiator's side on rekey_response: decapsulate, derive, switch.
func (s *A2AR2Session) completeRekey(o *a2aR2Opened, now time.Time) *A2AR2Error {
	if s.rekeyKey == nil {
		return s.fatal(A2AR2CodeProtocolViolation, "a rekey_response without an outstanding rekey")
	}
	if o.epoch != s.sendEpoch {
		return s.fatal(A2AR2CodeProtocolViolation, "a rekey_response arrived under epoch %d, not %d", o.epoch, s.sendEpoch)
	}
	ct, ok := b64Field(o.body["kem_ciphertext_b64"], XWingCiphertextSize)
	if membersCheck(o.body, []string{"kem_ciphertext_b64"}, nil) != "" || !ok {
		return s.fatal(A2AR2CodeProtocolViolation, "a rekey_response body is {kem_ciphertext_b64} of %d bytes", XWingCiphertextSize)
	}
	ss, err := xwingDecapsulate(s.rekeyKey, ct)
	s.rekeyKey.erase()
	s.rekeyKey = nil
	if err != nil {
		return s.fatal(A2AR2CodeProtocolViolation, "the rekey ciphertext is refused: %v", err)
	}
	defer clear(ss)
	thRk := rekeyTranscript(s.sid, s.sendEpoch+1, s.rekeyPlaintext, o.plaintext)
	s.rekeyPlaintext = nil
	msNext, apI2R, apR2I := rekeySecrets(s.ms, ss, thRk)
	return s.switchEpoch(msNext, apI2R, apR2I, now)
}

// ── Close and revocation (§ 8.6, § 9.4, § 12.6–12.8) ──

// sealClose seals `close` (final_seq is the record's own sequence number) and ends the session.
func (s *A2AR2Session) sealClose(reason, auditSummaryHash string, now time.Time) ([]byte, *A2AR2Error) {
	record, _, aerr := s.seal("close", map[string]interface{}{
		"reason":             reason,
		"final_seq":          int64(s.sendSeq),
		"audit_summary_hash": auditSummaryHash,
	}, now)
	s.closeNow()
	return record, aerr
}

// Close sends `close` and ends the session. reason is one of complete, timeout, error, revocation and
// policy_violation; auditSummaryHash is "sha256:" and 64 lowercase hex characters. It is allowed after the
// lifetime cap and with a stale revocation check, so that the session can end with timeout or revocation.
func (s *A2AR2Session) Close(reason, auditSummaryHash string) ([]byte, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return nil, a2aR2Err(A2AR2CodeSessionClosed, "the session is closed")
	}
	if !slices.Contains(a2aR2CloseReasons, reason) {
		return nil, a2aR2Err(A2AR2CodeInvalidArgument, "%s is not a close reason", printable(reason))
	}
	if !a2aR2DigestPattern.MatchString(auditSummaryHash) {
		return nil, a2aR2Err(A2AR2CodeInvalidArgument, "the audit summary hash must be sha256:<64 hex>")
	}
	record, aerr := s.sealClose(reason, auditSummaryHash, s.cfg.instant())
	if aerr != nil {
		return nil, aerr
	}
	return record, nil
}

// CheckRevocation re-checks the peer's revocation subjects (the agent, every key that verified its bundle and its
// two handshake keys). Call it at least every maximum revocation age and at each rekey: without a successful check
// for longer, Send and Receive return revocation_stale. A failed check (no answer, a stale or future snapshot, a
// subject not not_revoked, a source that panics) closes the session in every case and returns the `close` record
// (reason revocation) to send when it can be sealed. auditSummaryHash goes into that record and is checked first:
// a malformed one is an invalid_argument that changes nothing; "" writes sha256 of zeros.
func (s *A2AR2Session) CheckRevocation(auditSummaryHash string) (*A2AR2RevocationCheck, error) {
	if auditSummaryHash == "" {
		auditSummaryHash = "sha256:" + hex.EncodeToString(make([]byte, 32))
	}
	if !a2aR2DigestPattern.MatchString(auditSummaryHash) {
		return nil, a2aR2Err(A2AR2CodeInvalidArgument, "the audit summary hash must be sha256:<64 hex>")
	}
	if s.Closed() {
		return nil, a2aR2Err(A2AR2CodeSessionClosed, "the session is closed")
	}
	// The source is the caller's code: the lock is not held while it answers, so a slow one does not stop the
	// session and one that uses the session does not deadlock. The subjects never change.
	snapshot, bad := s.cfg.askRevocation(s.subjects)
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return nil, a2aR2Err(A2AR2CodeSessionClosed, "the session closed during the check")
	}
	now := s.cfg.instant()
	var checkedAt time.Time
	if bad == "" {
		checkedAt, bad = s.cfg.judgeRevocation(snapshot, s.subjects, now)
	}
	if bad == "" {
		// With concurrent checks, a slower one can bring an older snapshot: the newest stands, unless it is in the
		// future, which a clock that was set back leaves.
		if checkedAt.After(s.checkedAt) || s.checkedAt.After(now) {
			s.checkedAt = checkedAt
		}
		return &A2AR2RevocationCheck{OK: true}, nil
	}
	record, _ := s.sealClose("revocation", auditSummaryHash, now)
	return &A2AR2RevocationCheck{Reason: bad, Close: record}, nil
}
