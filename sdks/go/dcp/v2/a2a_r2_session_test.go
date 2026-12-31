package v2_test

// dcp-a2a/r2 sessions: the record layer and its refusals, rekeying (both epochs during the grace period), close,
// the lifetime cap and the revocation re-check.

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"slices"
	"strings"
	"testing"
	"time"

	v2 "github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2/dcp/v2"
)

const r2AuditHash = "sha256:0000000000000000000000000000000000000000000000000000000000000000"

func mustSend(t *testing.T, s *v2.A2AR2Session, body map[string]interface{}) []byte {
	t.Helper()
	rec, err := s.Send(body)
	if err != nil {
		t.Fatal(err)
	}
	return rec
}

func mustReceive(t *testing.T, s *v2.A2AR2Session, rec []byte) *v2.A2AR2Message {
	t.Helper()
	msg, err := s.Receive(rec)
	if err != nil {
		t.Fatal(err)
	}
	return msg
}

// r2Forge seals a record of s's sending direction with s's own current key, with a chosen plaintext and seq.
func r2Forge(t *testing.T, s *v2.A2AR2Session, initiator bool, seq uint64, plaintext []byte) []byte {
	t.Helper()
	key, iv, sid, epoch, _ := v2.SessionTrafficForTests(s)
	dir := byte(0x02)
	if initiator {
		dir = 0x01
	}
	rec, err := v2.SealRecordForTests(key, iv, sid, dir, epoch, seq, plaintext)
	if err != nil {
		// a non-canonical plaintext is sealed as given; only the record envelope is encoded
		t.Fatal(err)
	}
	return rec
}

func r2EditRecord(t *testing.T, rec []byte, change func(m map[string]interface{})) []byte {
	t.Helper()
	m := r2Decode(t, rec)
	change(m)
	out, _ := json.Marshal(m)
	return out
}

func TestA2AR2RecordRefusals(t *testing.T) {
	f := newR2Fixture(t)
	run := r2Handshake(t, f.initiatorConfig(), f.responderConfig())
	is, rs := run.is, run.rs

	// Out of order within the window, then a replay.
	r0 := mustSend(t, is, map[string]interface{}{"n": 0})
	r1 := mustSend(t, is, map[string]interface{}{"n": 1})
	r2 := mustSend(t, is, map[string]interface{}{"n": 2})
	for _, rec := range [][]byte{r2, r0, r1} {
		mustReceive(t, rs, rec)
	}
	if _, err := rs.Receive(r1); r2Code(err) != v2.A2AR2CodeReplayedRecord {
		t.Fatalf("replay: %v", err)
	}

	// Refused before decryption; the session stays usable.
	pt, _ := v2.RecordPlaintextForTests("data", "2026-12-01T10:00:00Z", map[string]interface{}{})
	refused := []struct {
		name string
		rec  []byte
		code string
	}{
		{"seq 1000 ahead of the window", r2Forge(t, is, true, 3+1000, pt), v2.A2AR2CodeOutsideWindow},
		{"seq ≥ 2^24", r2EditRecord(t, r0, func(m map[string]interface{}) { m["seq"] = 1 << 24 }), v2.A2AR2CodeBadSequence},
		{"negative seq", r2EditRecord(t, r0, func(m map[string]interface{}) { m["seq"] = -1 }), v2.A2AR2CodeBadSequence},
		{"fractional seq", []byte(strings.Replace(string(r0), `"seq":0`, `"seq":0.5`, 1)), v2.A2AR2CodeMalformedRecord},
		{"seq written as 0.0", []byte(strings.Replace(string(r0), `"seq":0`, `"seq":0.0`, 1)), v2.A2AR2CodeMalformedRecord},
		{"epoch not yet reached", r2EditRecord(t, r0, func(m map[string]interface{}) { m["epoch"] = 1 }), v2.A2AR2CodeUnknownEpoch},
		{"epoch ≥ 2^32", r2EditRecord(t, r0, func(m map[string]interface{}) { m["epoch"] = 1 << 32 }), v2.A2AR2CodeMalformedRecord},
		{"session_id of upper-case hex", r2EditRecord(t, r0, func(m map[string]interface{}) { m["session_id"] = strings.ToUpper(is.SessionID()) }), v2.A2AR2CodeMalformedRecord},
		{"session_id of 62 characters", r2EditRecord(t, r0, func(m map[string]interface{}) { m["session_id"] = is.SessionID()[:62] }), v2.A2AR2CodeMalformedRecord},
		{"another session", r2EditRecord(t, r0, func(m map[string]interface{}) { m["session_id"] = strings.Repeat("0", 64) }), v2.A2AR2CodeWrongSession},
		{"unknown member", r2EditRecord(t, r0, func(m map[string]interface{}) { m["sender"] = "x" }), v2.A2AR2CodeMalformedRecord},
		{"close sent in clear", []byte(`{"type":"A2A_CLOSE","session_id":"` + is.SessionID() + `","reason":"complete"}`), v2.A2AR2CodeMalformedRecord},
		{"rekey sent in clear", []byte(`{"type":"A2A_REKEY","session_id":"` + is.SessionID() + `"}`), v2.A2AR2CodeMalformedRecord},
		{"plaintext over 2^20 bytes", r2EditRecord(t, r0, func(m map[string]interface{}) { m["seq"] = 7; m["ciphertext_b64"] = r2B64(make([]byte, 1<<20+17)) }), v2.A2AR2CodeMalformedRecord},
		{"non-canonical base64", r2EditRecord(t, r0, func(m map[string]interface{}) {
			m["seq"] = 7
			m["ciphertext_b64"] = strings.TrimRight(m["ciphertext_b64"].(string), "=") + "\n"
		}), v2.A2AR2CodeMalformedRecord},
	}
	for _, c := range refused {
		if _, err := rs.Receive(c.rec); r2Code(err) != c.code {
			t.Errorf("%s: %q, want %q (%v)", c.name, r2Code(err), c.code, err)
		}
	}
	// Still usable, up to a plaintext of almost 2^20 bytes.
	mustReceive(t, rs, mustSend(t, is, map[string]interface{}{"n": 3}))
	if msg := mustReceive(t, rs, mustSend(t, is, map[string]interface{}{"big": strings.Repeat("a", 1<<20-100)})); len(msg.Body["big"].(string)) != 1<<20-100 {
		t.Fatal("a large record")
	}
	if _, err := is.Send(map[string]interface{}{"big": strings.Repeat("a", 1<<20)}); r2Code(err) != v2.A2AR2CodeRecordTooLarge {
		t.Fatalf("a plaintext over 2^20 bytes: %v", err)
	}
	if _, err := is.Send(map[string]interface{}{"f": 1.5}); r2Code(err) != v2.A2AR2CodeInvalidArgument {
		t.Fatalf("a fractional number: %v", err)
	}
	if _, err := is.Send(map[string]interface{}{"n": int64(1) << 60}); r2Code(err) != v2.A2AR2CodeInvalidArgument {
		t.Fatalf("an integer beyond 2^53: %v", err)
	}
}

func TestA2AR2RecordFailuresCloseTheSession(t *testing.T) {
	f := newR2Fixture(t)
	nonCanonical := []byte(`{"body":{}, "content_type":"data","sent_at":"2026-12-01T10:00:00Z"}`)
	unknownType, _ := v2.RecordPlaintextForTests("mystery", "2026-12-01T10:00:00Z", map[string]interface{}{})
	establishedAgain, _ := v2.RecordPlaintextForTests("established", "2026-12-01T10:00:00Z", map[string]interface{}{})
	noZ, _ := v2.RecordPlaintextForTests("data", "2026-12-01T10:00:00+00:00", map[string]interface{}{})
	tenDigits, _ := v2.RecordPlaintextForTests("data", "2026-12-01T10:00:00.1234567890Z", map[string]interface{}{})
	rekeyFromR, _ := v2.RecordPlaintextForTests("rekey", "2026-12-01T10:00:00Z", map[string]interface{}{})
	codes := map[string]string{
		"tag flipped": v2.A2AR2CodeRecordAuthenticationFailed, "record reflected to its sender": v2.A2AR2CodeRecordAuthenticationFailed,
		"seq changed in the header": v2.A2AR2CodeRecordAuthenticationFailed, "non-canonical plaintext": v2.A2AR2CodeMalformedPlaintext,
		"sent_at with 10 fractional digits": v2.A2AR2CodeMalformedPlaintext,
		"sent_at not in UTC Z form":         v2.A2AR2CodeMalformedPlaintext, "unknown content type": v2.A2AR2CodeProtocolViolation,
		"established after the handshake": v2.A2AR2CodeProtocolViolation, "rekey sent by the responder": v2.A2AR2CodeProtocolViolation,
		"close with another final_seq": v2.A2AR2CodeProtocolViolation,
	}
	badClose, _ := v2.RecordPlaintextForTests("close", "2026-12-01T10:00:00Z", map[string]interface{}{"reason": "complete", "final_seq": 5, "audit_summary_hash": r2AuditHash})
	cases := map[string]func(run *r2Run) ([]byte, *v2.A2AR2Session){
		"close with another final_seq": func(run *r2Run) ([]byte, *v2.A2AR2Session) {
			return r2Forge(t, run.is, true, 0, badClose), run.rs
		},
		"tag flipped": func(run *r2Run) ([]byte, *v2.A2AR2Session) {
			rec := mustSend(t, run.is, map[string]interface{}{"a": 1})
			return r2EditRecord(t, rec, func(m map[string]interface{}) {
				ct, _ := base64.StdEncoding.DecodeString(m["ciphertext_b64"].(string))
				ct[len(ct)-1] ^= 1
				m["ciphertext_b64"] = r2B64(ct)
			}), run.rs
		},
		"record reflected to its sender": func(run *r2Run) ([]byte, *v2.A2AR2Session) {
			// seq 1: the initiator has received seq 0 (established) of the other direction, so seq 0 would be
			// refused as a replay before decryption.
			mustSend(t, run.is, map[string]interface{}{"a": 0})
			return mustSend(t, run.is, map[string]interface{}{"a": 1}), run.is
		},
		"seq changed in the header": func(run *r2Run) ([]byte, *v2.A2AR2Session) {
			rec := mustSend(t, run.is, map[string]interface{}{"a": 1})
			return r2EditRecord(t, rec, func(m map[string]interface{}) { m["seq"] = 5 }), run.rs
		},
		"non-canonical plaintext": func(run *r2Run) ([]byte, *v2.A2AR2Session) {
			return r2Forge(t, run.is, true, 0, nonCanonical), run.rs
		},
		"unknown content type": func(run *r2Run) ([]byte, *v2.A2AR2Session) {
			return r2Forge(t, run.is, true, 0, unknownType), run.rs
		},
		"established after the handshake": func(run *r2Run) ([]byte, *v2.A2AR2Session) {
			return r2Forge(t, run.rs, false, 1, establishedAgain), run.is
		},
		"sent_at not in UTC Z form": func(run *r2Run) ([]byte, *v2.A2AR2Session) {
			return r2Forge(t, run.is, true, 0, noZ), run.rs
		},
		"sent_at with 10 fractional digits": func(run *r2Run) ([]byte, *v2.A2AR2Session) {
			return r2Forge(t, run.is, true, 0, tenDigits), run.rs
		},
		"rekey sent by the responder": func(run *r2Run) ([]byte, *v2.A2AR2Session) {
			return r2Forge(t, run.rs, false, 1, rekeyFromR), run.is
		},
	}
	for name, build := range cases {
		t.Run(name, func(t *testing.T) {
			run := r2Handshake(t, f.initiatorConfig(), f.responderConfig())
			rec, receiver := build(run)
			if _, err := receiver.Receive(rec); r2Code(err) != codes[name] {
				t.Fatalf("%q, want %q (%v)", r2Code(err), codes[name], err)
			}
			if !receiver.Closed() {
				t.Fatal("the session must be closed")
			}
			if _, err := receiver.Send(map[string]interface{}{}); r2Code(err) != v2.A2AR2CodeSessionClosed {
				t.Fatalf("send after close: %v", err)
			}
		})
	}
}

func TestA2AR2EstablishedChecks(t *testing.T) {
	f := newR2Fixture(t)
	ic := f.initiatorConfig()
	ini, res := mustInitiator(t, ic), mustResponder(t, f.responderConfig())
	hello, _ := ini.Hello()
	welcome, _ := res.OnHello(hello)
	confirm, _ := ini.OnWelcome(welcome)
	rs, est, err := res.OnConfirm(confirm)
	if err != nil {
		t.Fatal(err)
	}
	// A data record of the responder is not `established`.
	data := mustSend(t, rs, map[string]interface{}{})
	if _, err := ini.OnEstablished(data); r2Code(err) != v2.A2AR2CodeAuthenticationFailed {
		t.Fatalf("a data record instead of established: %v", err)
	}
	if _, err := ini.OnEstablished(est); r2Code(err) != v2.A2AR2CodeInvalidState {
		t.Fatalf("the handshake failed: %v", err)
	}
}

func TestA2AR2CapabilitiesPolicy(t *testing.T) {
	f := newR2Fixture(t)
	rc := f.responderConfig()
	rc.AcceptCapabilities = func(peer v2.A2AR2Pair, requested, passport []string) []string { return []string{"api_call"} }
	run := r2Handshake(t, f.initiatorConfig(), rc)
	if got := run.is.AcceptedCapabilities(); len(got) != 1 || got[0] != "api_call" {
		t.Fatalf("%v", got)
	}
	// The callback's answer is deduplicated and limited to the requested capabilities, in the requested order
	// (§ 13.7): requested payments, negotiate, api_call.
	rc.AcceptCapabilities = func(v2.A2AR2Pair, []string, []string) []string {
		return []string{"code_exec", "api_call", "negotiate", "api_call"}
	}
	run = r2Handshake(t, f.initiatorConfig(), rc)
	if got := run.is.AcceptedCapabilities(); !slices.Equal(got, []string{"negotiate", "api_call"}) || !slices.Equal(run.rs.AcceptedCapabilities(), got) {
		t.Fatalf("%v / %v", got, run.rs.AcceptedCapabilities())
	}
	rc.AcceptCapabilities = func(v2.A2AR2Pair, []string, []string) []string { return []string{"code_exec"} }
	if got := r2Handshake(t, f.initiatorConfig(), rc).is.AcceptedCapabilities(); got == nil || len(got) != 0 {
		t.Fatalf("nothing requested accepted: %v", got)
	}
	// An established record that names a capability not requested is refused by the initiator.
	ini, res := mustInitiator(t, f.initiatorConfig()), mustResponder(t, f.responderConfig())
	hello, _ := ini.Hello()
	welcome, _ := res.OnHello(hello)
	confirm, _ := ini.OnWelcome(welcome)
	rs, _, err := res.OnConfirm(confirm)
	if err != nil {
		t.Fatal(err)
	}
	forged, _ := v2.RecordPlaintextForTests("established", "2026-12-01T10:00:00Z", map[string]interface{}{
		"session_id": rs.SessionID(), "accepted_capabilities": []interface{}{"code_exec"}, "resolved_security_tier": "elevated",
		"rekey_interval": 1000, "session_expires_at": "2026-12-01T11:00:00Z",
	})
	key, iv, sid, _, _ := v2.SessionTrafficForTests(rs)
	est, err := v2.SealRecordForTests(key, iv, sid, 0x02, 0, 0, forged)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := ini.OnEstablished(est); r2Code(err) != v2.A2AR2CodeAuthenticationFailed {
		t.Fatalf("%v", err)
	}
}

func TestA2AR2Rekey(t *testing.T) {
	f := newR2Fixture(t)
	run := r2Handshake(t, f.initiatorConfig(), f.responderConfig())
	is, rs := run.is, run.rs
	mustReceive(t, rs, mustSend(t, is, map[string]interface{}{"before": true}))

	rekey, err := is.StartRekey()
	if err != nil {
		t.Fatal(err)
	}
	if _, err := is.StartRekey(); r2Code(err) != v2.A2AR2CodeRekeyState {
		t.Fatalf("a second outstanding rekey: %v", err)
	}
	if _, err := rs.StartRekey(); r2Code(err) != v2.A2AR2CodeRekeyState {
		t.Fatalf("the responder starts a rekey: %v", err)
	}
	// The initiator still sends under epoch 0 until it has the response.
	late := mustSend(t, is, map[string]interface{}{"late": true})
	msg := mustReceive(t, rs, rekey)
	if msg.ContentType != "rekey" || msg.Reply == nil || rs.Epoch() != 1 {
		t.Fatalf("rekey at the responder: %+v epoch %d", msg, rs.Epoch())
	}
	// The responder already sends under epoch 1; the initiator cannot read it before the response.
	early := mustSend(t, rs, map[string]interface{}{"early": true})
	if _, err := is.Receive(early); r2Code(err) != v2.A2AR2CodeUnknownEpoch {
		t.Fatalf("an epoch-1 record before the response: %v", err)
	}
	if got := mustReceive(t, is, msg.Reply); got.ContentType != "rekey_response" || is.Epoch() != 1 {
		t.Fatalf("response at the initiator: %+v", got)
	}
	if !bytes.Equal(v2.SessionMasterSecretForTests(is), v2.SessionMasterSecretForTests(rs)) {
		t.Fatal("MS[1] differs between the two sides")
	}
	mustReceive(t, is, early)
	// Records of both epochs during the grace period.
	mustReceive(t, rs, late)
	mustReceive(t, rs, mustSend(t, is, map[string]interface{}{"after": true}))
	r := r2Decode(t, mustSend(t, is, map[string]interface{}{}))
	if r["epoch"] != float64(1) || r["seq"] != float64(1) {
		t.Fatalf("epoch-1 numbering: %v", r)
	}

	// After the grace period, epoch 0 is erased.
	oldRecord := r2EditRecord(t, late, func(m map[string]interface{}) { m["seq"] = 9 })
	f.clock.Advance(31 * time.Second)
	if _, err := rs.Receive(oldRecord); r2Code(err) != v2.A2AR2CodeUnknownEpoch || !strings.Contains(err.Error(), "epoch 0") {
		t.Fatalf("epoch 0 after the grace: %v", err)
	}

	// The responder asks; the initiator answers with a rekey; MS[2] agrees.
	req, err := rs.RequestRekey()
	if err != nil {
		t.Fatal(err)
	}
	if _, err := is.RequestRekey(); r2Code(err) != v2.A2AR2CodeRekeyState {
		t.Fatalf("the initiator requests a rekey: %v", err)
	}
	// A rekey_request is handed to the caller, who starts the rekey (§ 13.8).
	m := mustReceive(t, is, req)
	if m.ContentType != "rekey_request" || m.Reply != nil || is.Epoch() != 1 {
		t.Fatalf("rekey_request: %+v", m)
	}
	rekey, err = is.StartRekey()
	if err != nil {
		t.Fatal(err)
	}
	m = mustReceive(t, rs, rekey)
	mustReceive(t, is, m.Reply)
	if is.Epoch() != 2 || rs.Epoch() != 2 || !bytes.Equal(v2.SessionMasterSecretForTests(is), v2.SessionMasterSecretForTests(rs)) {
		t.Fatal("second rekey")
	}
	mustReceive(t, rs, mustSend(t, is, map[string]interface{}{"epoch": 2}))
	mustReceive(t, is, mustSend(t, rs, map[string]interface{}{"epoch": 2}))
	// The session id does not change.
	if is.SessionID() != run.rs.SessionID() {
		t.Fatal("session id changed")
	}
}

func TestA2AR2RekeyFormula(t *testing.T) {
	ms, ss, sid := bytes.Repeat([]byte{1}, 32), bytes.Repeat([]byte{2}, 32), bytes.Repeat([]byte{3}, 32)
	rk, rr := []byte(`{"body":{},"content_type":"rekey","sent_at":"x"}`), []byte(`{"body":{},"content_type":"rekey_response","sent_at":"y"}`)
	thRk, msNext, apI2R, apR2I := v2.RekeyForTests(ms, ss, sid, 1, rk, rr)
	buf := append([]byte("dcp-a2a-r2 rekey"), 0)
	buf = append(buf, sid...)
	buf = binary.BigEndian.AppendUint32(buf, 1)
	buf = binary.BigEndian.AppendUint32(buf, uint32(len(rk)))
	buf = append(buf, rk...)
	buf = binary.BigEndian.AppendUint32(buf, uint32(len(rr)))
	buf = append(buf, rr...)
	if want := sha256.Sum256(buf); !bytes.Equal(thRk, want[:]) {
		t.Fatal("TH_rk")
	}
	empty := sha256.Sum256(nil)
	m := hmac.New(sha256.New, v2.HKDFExpandLabelForTests(ms, "derived", empty[:], 32))
	m.Write(ss)
	if !bytes.Equal(msNext, m.Sum(nil)) {
		t.Fatal("MS[n+1]")
	}
	if !bytes.Equal(apI2R, v2.HKDFExpandLabelForTests(msNext, "i ap traffic", thRk, 32)) || !bytes.Equal(apR2I, v2.HKDFExpandLabelForTests(msNext, "r ap traffic", thRk, 32)) {
		t.Fatal("ap secrets")
	}
}

func TestA2AR2Close(t *testing.T) {
	f := newR2Fixture(t)
	run := r2Handshake(t, f.initiatorConfig(), f.responderConfig())
	mustSend(t, run.is, map[string]interface{}{})
	if _, err := run.is.Close("bored", r2AuditHash); r2Code(err) != v2.A2AR2CodeInvalidArgument {
		t.Fatalf("unknown reason: %v", err)
	}
	if _, err := run.is.Close("complete", "sha256:xyz"); r2Code(err) != v2.A2AR2CodeInvalidArgument {
		t.Fatalf("malformed hash: %v", err)
	}
	rec, err := run.is.Close("complete", r2AuditHash)
	if err != nil {
		t.Fatal(err)
	}
	msg := mustReceive(t, run.rs, rec)
	if msg.ContentType != "close" || msg.Body["reason"] != "complete" || msg.Body["final_seq"] != float64(1) || msg.Body["audit_summary_hash"] != r2AuditHash {
		t.Fatalf("%+v", msg)
	}
	if !run.rs.Closed() || !run.is.Closed() {
		t.Fatal("both sides are closed")
	}
	if _, err := run.rs.Send(map[string]interface{}{}); r2Code(err) != v2.A2AR2CodeSessionClosed {
		t.Fatalf("%v", err)
	}
	if _, err := run.is.Close("complete", r2AuditHash); r2Code(err) != v2.A2AR2CodeSessionClosed {
		t.Fatalf("%v", err)
	}
}

func TestA2AR2LifetimeCap(t *testing.T) {
	f := newR2Fixture(t)
	run := r2Handshake(t, f.initiatorConfig(), f.responderConfig())
	rec := mustSend(t, run.is, map[string]interface{}{})
	f.clock.Advance(time.Hour + time.Millisecond) // past bob's and alice's session_expires_at
	if _, err := run.is.Send(map[string]interface{}{}); r2Code(err) != v2.A2AR2CodeSessionExpired {
		t.Fatalf("send after the cap: %v", err)
	}
	if _, err := run.rs.Receive(rec); r2Code(err) != v2.A2AR2CodeSessionExpired {
		t.Fatalf("receive after the cap: %v", err)
	}
	if _, err := run.is.StartRekey(); r2Code(err) != v2.A2AR2CodeSessionExpired {
		t.Fatalf("rekeying does not extend the session: %v", err)
	}
	if _, err := run.is.Close("timeout", r2AuditHash); err != nil {
		t.Fatalf("close with timeout: %v", err)
	}

	// A caller cap below the bundles'.
	f2 := newR2Fixture(t)
	ic := f2.initiatorConfig()
	ic.Policy.MaxSessionSeconds = new(60)
	rc := f2.responderConfig()
	run = r2Handshake(t, ic, rc)
	if !run.is.ExpiresAt().Equal(r2Start.Add(time.Minute)) || !run.rs.ExpiresAt().Equal(f2.alice.spec.expires) {
		t.Fatalf("caps %v / %v", run.is.ExpiresAt(), run.rs.ExpiresAt())
	}
	// The responder announced its own cap in `established`; the initiator keeps the earliest.
	rc.Policy.MaxSessionSeconds = new(30)
	ic.Policy.MaxSessionSeconds = nil
	run = r2Handshake(t, ic, rc)
	if !run.is.ExpiresAt().Equal(r2Start.Add(30*time.Second)) || !run.rs.ExpiresAt().Equal(r2Start.Add(30*time.Second)) {
		t.Fatalf("announced cap %v / %v", run.is.ExpiresAt(), run.rs.ExpiresAt())
	}
}

func TestA2AR2RevocationRecheck(t *testing.T) {
	f := newR2Fixture(t)
	run := r2Handshake(t, f.initiatorConfig(), f.responderConfig())
	early := mustSend(t, run.is, map[string]interface{}{"n": 1})
	// The handshake's snapshot was checked 10 s before the handshake: stale 291 s later.
	f.clock.Advance(291 * time.Second)
	if _, err := run.is.Send(map[string]interface{}{}); r2Code(err) != v2.A2AR2CodeRevocationStale {
		t.Fatalf("a snapshot 301 s old: %v", err)
	}
	if _, err := run.rs.Receive(nil); r2Code(err) != v2.A2AR2CodeRevocationStale {
		t.Fatalf("receive with a stale check: %v", err)
	}
	if _, err := run.rs.Receive(early); r2Code(err) != v2.A2AR2CodeRevocationStale {
		t.Fatalf("a record received with a stale check: %v", err)
	}
	for _, s := range []*v2.A2AR2Session{run.is, run.rs} {
		if check, err := s.CheckRevocation(""); err != nil || !check.OK || check.Close != nil {
			t.Fatalf("%+v %v", check, err)
		}
	}
	// The refused record was not taken: it is received after the new check.
	if msg, err := run.rs.Receive(early); err != nil || msg.Body["n"] != json.Number("1") && msg.Body["n"] != float64(1) {
		t.Fatalf("the record refused while stale, after a new check: %+v %v", msg, err)
	}
	asked := f.aliceRev.asked[len(f.aliceRev.asked)-1]
	for _, kid := range []string{f.bob.handshakeEd.Kid, f.bob.handshakePQ.Kid, f.bob.principalEd.Kid, f.bob.principalPQ.Kid, f.bob.signingEd.Kid, f.bob.signingPQ.Kid} {
		if !strings.Contains(strings.Join(asked.Kids, ","), kid) {
			t.Fatalf("subject %s missing from %v", kid, asked)
		}
	}
	if len(asked.AgentIDs) != 1 || asked.AgentIDs[0] != f.bob.spec.agentID {
		t.Fatalf("agent subjects %v", asked.AgentIDs)
	}
	mustReceive(t, run.rs, mustSend(t, run.is, map[string]interface{}{}))
	if _, err := run.is.CheckRevocation("sha256:xyz"); r2Code(err) != v2.A2AR2CodeInvalidArgument {
		t.Fatalf("a malformed audit hash: %v", err)
	}

	// The peer's handshake key is revoked mid-session: the check closes the session and gives the close record.
	f.aliceRev.Revoke(f.bob.handshakeEd.Kid)
	check, err := run.is.CheckRevocation(r2AuditHash)
	if err != nil || check.OK || check.Close == nil || !strings.Contains(check.Reason, f.bob.handshakeEd.Kid) {
		t.Fatalf("%+v %v", check, err)
	}
	if !run.is.Closed() {
		t.Fatal("a failed check closes the session")
	}
	if _, err := run.is.Send(map[string]interface{}{}); r2Code(err) != v2.A2AR2CodeSessionClosed {
		t.Fatalf("send after revocation: %v", err)
	}
	if msg := mustReceive(t, run.rs, check.Close); msg.ContentType != "close" || msg.Body["reason"] != "revocation" || msg.Body["audit_summary_hash"] != r2AuditHash {
		t.Fatalf("%+v", msg)
	}

	// An unavailable source fails the check as well.
	f2 := newR2Fixture(t)
	run = r2Handshake(t, f2.initiatorConfig(), f2.responderConfig())
	f2.bobRev.unavailable = true
	if check, err := run.rs.CheckRevocation(""); err != nil || check.OK || check.Close == nil || !run.rs.Closed() {
		t.Fatalf("%+v %v", check, err)
	}
	if _, err := run.rs.CheckRevocation(""); r2Code(err) != v2.A2AR2CodeSessionClosed {
		t.Fatalf("%v", err)
	}
}

func TestA2AR2ConcurrentUse(t *testing.T) {
	f := newR2Fixture(t)
	run := r2Handshake(t, f.initiatorConfig(), f.responderConfig())
	done := make(chan []byte, 64)
	for i := range 64 {
		go func() {
			rec, err := run.is.Send(map[string]interface{}{"i": i})
			if err != nil {
				t.Error(err)
			}
			done <- rec
		}()
	}
	seen := map[string]bool{}
	for range 64 {
		rec := <-done
		msg := mustReceive(t, run.rs, rec)
		seen[hex.EncodeToString([]byte{byte(msg.Body["i"].(float64))})] = true
	}
	if len(seen) != 64 {
		t.Fatalf("%d distinct", len(seen))
	}
}

// ── Implementation contract § 13 ──

func TestA2AR2AcceptPeerRunsAfterTheRules(t *testing.T) {
	f := newR2Fixture(t)
	calls := 0
	rc := f.responderConfig()
	rc.AcceptPeer = func(v2.A2AR2Pair) bool { calls++; return true }
	rc.Policy.Trust = r2TrustStore(t, f.bob) // the initiator's principal is not trusted: rule 2 fails
	if _, err := r2ConfirmCase(t, f, f.initiatorConfig(), rc, nil); r2Code(err) != v2.A2AR2CodeAdmissionFailed || calls != 0 {
		t.Fatalf("%v, %d calls: the callback never sees an unauthenticated claim", err, calls)
	}
	rc = f.responderConfig()
	rc.AcceptPeer = func(p v2.A2AR2Pair) bool { calls++; return p != f.alice.pair }
	if _, err := r2ConfirmCase(t, f, f.initiatorConfig(), rc, nil); r2Code(err) != v2.A2AR2CodeAuthenticationFailed || calls != 1 {
		t.Fatalf("%v, %d calls", err, calls)
	}
}

func TestA2AR2CheckRevocationAlwaysCloses(t *testing.T) {
	f := newR2Fixture(t)
	run := r2Handshake(t, f.initiatorConfig(), f.responderConfig())
	// A bad argument changes nothing, even when the check would fail.
	f.aliceRev.unavailable = true
	if _, err := run.is.CheckRevocation("sha256:XYZ"); r2Code(err) != v2.A2AR2CodeInvalidArgument || run.is.Closed() {
		t.Fatalf("%v", err)
	}
	f.aliceRev.unavailable = false
	mustReceive(t, run.rs, mustSend(t, run.is, map[string]interface{}{}))

	cases := map[string]func(rp *v2.A2AR2Policy){
		"the source panics": func(p *v2.A2AR2Policy) {
			p.Revocation = func(v2.RevocationSubjectSet) json.RawMessage { panic("source down") }
		},
		"a stale snapshot": func(p *v2.A2AR2Policy) {
			p.Revocation = (&r2Revocation{clock: f.clock, age: 301 * time.Second}).Source
		},
		"a snapshot from the future": func(p *v2.A2AR2Policy) {
			p.Revocation = (&r2Revocation{clock: f.clock, age: -time.Minute}).Source
		},
	}
	for name, change := range cases {
		t.Run(name, func(t *testing.T) {
			f := newR2Fixture(t)
			ic := f.initiatorConfig()
			good := ic.Policy.Revocation
			var current func(v2.RevocationSubjectSet) json.RawMessage = good
			ic.Policy.Revocation = func(s v2.RevocationSubjectSet) json.RawMessage { return current(s) }
			run := r2Handshake(t, ic, f.responderConfig())
			p := v2.A2AR2Policy{}
			change(&p)
			current = p.Revocation
			check, err := run.is.CheckRevocation("")
			if err != nil || check.OK || check.Close == nil || !run.is.Closed() {
				t.Fatalf("%+v %v", check, err)
			}
			if msg := mustReceive(t, run.rs, check.Close); msg.Body["reason"] != "revocation" {
				t.Fatalf("%+v", msg)
			}
		})
	}
	// A panicking source during the handshake is an unavailable source.
	ic := f.initiatorConfig()
	ic.Policy.Revocation = func(v2.RevocationSubjectSet) json.RawMessage { panic("source down") }
	if err := r2WelcomeCase(t, f, ic, f.responderConfig(), nil); r2Code(err) != v2.A2AR2CodeAdmissionFailed {
		t.Fatalf("%v", err)
	}
}

func TestA2AR2ReceiveOnlyCloseWhenExpiredOrStale(t *testing.T) {
	for _, c := range []struct {
		name    string
		advance time.Duration
		code    string
	}{
		{"past the cap", time.Hour, v2.A2AR2CodeSessionExpired},
		{"stale revocation check", 291 * time.Second, v2.A2AR2CodeRevocationStale},
	} {
		t.Run(c.name, func(t *testing.T) {
			f := newR2Fixture(t)
			run := r2Handshake(t, f.initiatorConfig(), f.responderConfig())
			data := mustSend(t, run.rs, map[string]interface{}{"late": true})
			f.clock.Advance(c.advance)
			if _, err := run.is.Receive(data); r2Code(err) != c.code {
				t.Fatalf("data: %v", err)
			}
			if _, err := run.is.Receive([]byte("{")); r2Code(err) != c.code {
				t.Fatalf("garbage: %v", err)
			}
			closeRec, err := run.rs.Close("timeout", r2AuditHash)
			if err != nil {
				t.Fatal(err)
			}
			if msg, err := run.is.Receive(closeRec); err != nil || msg.ContentType != "close" || !run.is.Closed() {
				t.Fatalf("the peer's close: %+v %v", msg, err)
			}
		})
	}
}

func TestA2AR2PolicyValuesAreLiteral(t *testing.T) {
	f := newR2Fixture(t)
	// MaxRevocationAgeSeconds 0: the snapshot, checked 10 s ago, is too old.
	ic := f.initiatorConfig()
	ic.Policy.MaxRevocationAgeSeconds = new(0)
	if err := r2WelcomeCase(t, f, ic, f.responderConfig(), nil); r2Code(err) != v2.A2AR2CodeAdmissionFailed {
		t.Fatalf("zero revocation age: %v", err)
	}
	// ClockSkewSeconds 0 is accepted; a bundle issued 1 s in the future then fails.
	ic = f.initiatorConfig()
	ic.Policy.ClockSkewSeconds = new(0)
	r2Handshake(t, ic, f.responderConfig())
	// MaxSessionSeconds 0: the session ends at once.
	rc := f.responderConfig()
	rc.Policy.MaxSessionSeconds = new(0)
	ini, res := mustInitiator(t, f.initiatorConfig()), mustResponder(t, rc)
	hello, _ := ini.Hello()
	welcome, _ := res.OnHello(hello)
	confirm, _ := ini.OnWelcome(welcome)
	rs, est, err := res.OnConfirm(confirm)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := rs.Send(map[string]interface{}{}); r2Code(err) != v2.A2AR2CodeSessionExpired {
		t.Fatalf("zero session lifetime: %v", err)
	}
	is, err := ini.OnEstablished(est)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := is.Send(map[string]interface{}{}); r2Code(err) != v2.A2AR2CodeSessionExpired {
		t.Fatalf("the announced zero lifetime: %v", err)
	}
}

func TestA2AR2ResponderCapIsWholeSeconds(t *testing.T) {
	f := newR2Fixture(t)
	f.clock.Advance(1500 * time.Millisecond)
	rc := f.responderConfig()
	rc.Policy.MaxSessionSeconds = new(60)
	run := r2Handshake(t, f.initiatorConfig(), rc)
	want := r2Start.Add(61 * time.Second) // 10:01:01.500 rounded down
	if !run.rs.ExpiresAt().Equal(want) || !run.is.ExpiresAt().Equal(want) {
		t.Fatalf("caps %v / %v, want %v", run.rs.ExpiresAt(), run.is.ExpiresAt(), want)
	}
}

// r2SeedSpy keeps the X-Wing seeds it hands out, to look at them once they are used.
type r2SeedSpy struct {
	*r2Random
	seeds [][]byte
}

func (r *r2SeedSpy) XWingSeed() ([]byte, error) {
	seed, err := r.r2Random.XWingSeed()
	r.seeds = append(r.seeds, seed)
	return seed, err
}

func TestA2AR2XWingSeedsAreErased(t *testing.T) {
	f := newR2Fixture(t)
	spy := &r2SeedSpy{r2Random: newR2Random("initiator")}
	ini, res := mustInitiatorWith(t, f.initiatorConfig(), spy), mustResponder(t, f.responderConfig())
	hello, err := ini.Hello()
	if err != nil {
		t.Fatal(err)
	}
	welcome, _ := res.OnHello(hello)
	confirm, _ := ini.OnWelcome(welcome)
	_, est, err := res.OnConfirm(confirm)
	if err != nil {
		t.Fatal(err)
	}
	is, err := ini.OnEstablished(est)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := is.StartRekey(); err != nil {
		t.Fatal(err)
	}
	if len(spy.seeds) != 2 {
		t.Fatalf("%d seeds drawn, want 2 (HELLO and rekey)", len(spy.seeds))
	}
	for n, seed := range spy.seeds {
		if !bytes.Equal(seed, make([]byte, len(seed))) {
			t.Errorf("seed %d is not erased", n)
		}
	}
}

// The revocation source is the caller's code and may be slow or use the session: CheckRevocation does not hold the
// session's lock while it answers.
func TestA2AR2CheckRevocationDoesNotBlockTheSession(t *testing.T) {
	f := newR2Fixture(t)
	ic := f.initiatorConfig()
	good := ic.Policy.Revocation
	var during func()
	ic.Policy.Revocation = func(s v2.RevocationSubjectSet) json.RawMessage {
		if during != nil {
			during()
		}
		return good(s)
	}
	run := r2Handshake(t, ic, f.responderConfig())
	check := func() (*v2.A2AR2RevocationCheck, error) {
		t.Helper()
		type result struct {
			check *v2.A2AR2RevocationCheck
			err   error
		}
		done := make(chan result, 1)
		go func() {
			c, err := run.is.CheckRevocation("")
			done <- result{c, err}
		}()
		select {
		case r := <-done:
			return r.check, r.err
		case <-time.After(10 * time.Second):
			t.Fatal("CheckRevocation blocks a source that uses the session")
			return nil, nil
		}
	}
	during = func() {
		if _, err := run.is.Send(map[string]interface{}{"during": "the check"}); err != nil {
			t.Errorf("send during the check: %v", err)
		}
	}
	if c, err := check(); err != nil || !c.OK {
		t.Fatalf("%+v %v", c, err)
	}
	// A session closed while the source answered stays closed, and the check says so.
	during = func() { _, _ = run.is.Close("complete", r2AuditHash) }
	if _, err := check(); r2Code(err) != v2.A2AR2CodeSessionClosed {
		t.Fatalf("closed during the check: %v", err)
	}
}

// With concurrent checks, a slow answer with an older snapshot can come after a newer one: the newer one stands.
func TestA2AR2OlderSnapshotDoesNotShortenTheCheck(t *testing.T) {
	f := newR2Fixture(t)
	run := r2Handshake(t, f.initiatorConfig(), f.responderConfig())
	f.clock.Advance(240 * time.Second)
	for _, age := range []time.Duration{0, 240 * time.Second} {
		f.aliceRev.age = age
		if check, err := run.is.CheckRevocation(""); err != nil || !check.OK {
			t.Fatalf("a snapshot %s old: %+v %v", age, check, err)
		}
	}
	f.clock.Advance(100 * time.Second)
	mustSend(t, run.is, map[string]interface{}{})
}

// A clock that jumps ahead and is set back must not leave a check time in the future, which would never get stale.
func TestA2AR2ClockSetBackDoesNotLengthenTheCheck(t *testing.T) {
	f := newR2Fixture(t)
	run := r2Handshake(t, f.initiatorConfig(), f.responderConfig())
	for _, step := range []time.Duration{1500 * time.Second, -1500 * time.Second} {
		f.clock.Advance(step)
		if check, err := run.is.CheckRevocation(""); err != nil || !check.OK {
			t.Fatalf("after %s: %+v %v", step, check, err)
		}
	}
	f.clock.Advance(301 * time.Second)
	if _, err := run.is.Send(map[string]interface{}{}); r2Code(err) != v2.A2AR2CodeRevocationStale {
		t.Fatalf("send after the maximum age: %v", err)
	}
}
