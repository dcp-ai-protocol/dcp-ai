package v2_test

// dcp-a2a/r2 handshake: a full run between an initiator and a responder with real signed V2 bundles, and the
// negative cases of the implementation contract § 9.7 (and proposal § 14), each with its failure code.

import (
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"slices"
	"strings"
	"testing"
	"time"

	v2 "github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2/dcp/v2"
)

func TestA2AR2FixtureBundlesVerify(t *testing.T) {
	f := newR2Fixture(t)
	p := v2.DefaultVerifierPolicy()
	p.DefaultMode = "hybrid_required"
	p.RiskOverrides = map[string]string{"low": "hybrid_required", "medium": "hybrid_required", "high": "hybrid_required"}
	p.AllowV1Bundles = false
	for _, a := range []*r2Agent{f.alice, f.bob} {
		v := v2.VerifySignedBundleV2At(r2Registry(), a.bundle, p, r2Start)
		if !v.Verified || v.VerificationMode != "hybrid_required" {
			t.Fatalf("%s: %+v", a.spec.agentID, v.Errors)
		}
	}
}

func TestA2AR2Handshake(t *testing.T) {
	f := newR2Fixture(t)
	run := r2Handshake(t, f.initiatorConfig(), f.responderConfig())

	if run.is.SessionID() != run.rs.SessionID() || len(run.is.SessionID()) != 64 || strings.ToLower(run.is.SessionID()) != run.is.SessionID() {
		t.Fatalf("session ids %q / %q", run.is.SessionID(), run.rs.SessionID())
	}
	if run.is.Peer() != f.bob.pair || run.rs.Peer() != f.alice.pair {
		t.Fatalf("peers %+v / %+v", run.is.Peer(), run.rs.Peer())
	}
	if run.is.ResolvedSecurityTier() != "elevated" || run.rs.ResolvedSecurityTier() != "elevated" {
		t.Fatalf("tier %s / %s, want max(standard, elevated)", run.is.ResolvedSecurityTier(), run.rs.ResolvedSecurityTier())
	}
	if got := run.is.AcceptedCapabilities(); !slices.Equal(got, []string{"payments", "api_call"}) {
		t.Fatalf("accepted capabilities %v: the requested ones the initiator's passport lists", got)
	}
	if !run.is.ExpiresAt().Equal(f.bob.spec.expires) || !run.rs.ExpiresAt().Equal(f.alice.spec.expires) {
		t.Fatalf("lifetime caps %v / %v", run.is.ExpiresAt(), run.rs.ExpiresAt())
	}

	// Both sides hashed the same nine entries.
	ie, ih := run.ini.TranscriptForTests()
	re, rh := run.res.TranscriptForTests()
	if len(ih) != 9 || len(rh) != 9 {
		t.Fatalf("transcript lengths %d / %d", len(ih), len(rh))
	}
	for k := range 9 {
		if !bytes.Equal(ih[k], rh[k]) || !bytes.Equal(ie[k], re[k]) {
			t.Fatalf("TH(%d) differs", k+1)
		}
	}
	// e1 is C(HELLO); e2 is C(WELCOME without sealed_b64); e6 is C(CONFIRM without sealed_b64).
	if !bytes.Equal(ie[0], r2Canonical(t, r2Decode(t, run.hello))) {
		t.Fatal("e1 is not C(HELLO)")
	}
	w := r2Decode(t, run.welcome)
	delete(w, "sealed_b64")
	if !bytes.Equal(ie[1], r2Canonical(t, w)) {
		t.Fatal("e2 is not C(WELCOME without sealed_b64)")
	}
	if string(ie[5]) != `{"protocol":"dcp-a2a/r2","type":"A2A_CONFIRM"}` || len(ie[4]) != 32 || len(ie[8]) != 32 {
		t.Fatal("e5, e6 or e9")
	}

	// Data both ways.
	rec, err := run.is.Send(map[string]interface{}{"order": "po-1", "qty": 3})
	if err != nil {
		t.Fatal(err)
	}
	msg, err := run.rs.Receive(rec)
	if err != nil || msg.ContentType != "data" || msg.Body["order"] != "po-1" || msg.Body["qty"] != float64(3) || msg.Reply != nil {
		t.Fatalf("receive: %v %+v", err, msg)
	}
	if !strings.HasSuffix(msg.SentAt, "Z") {
		t.Fatalf("sent_at %q", msg.SentAt)
	}
	rec, err = run.rs.Send(map[string]interface{}{"ack": true})
	if err != nil {
		t.Fatal(err)
	}
	if msg, err = run.is.Receive(rec); err != nil || msg.Body["ack"] != true {
		t.Fatalf("receive at the initiator: %v", err)
	}

	// Every message on the wire is canonical JSON.
	for name, m := range map[string][]byte{"hello": run.hello, "welcome": run.welcome, "confirm": run.confirm, "established": run.est, "record": rec} {
		if !bytes.Equal(m, r2Canonical(t, r2Decode(t, m))) {
			t.Errorf("%s is not canonical", name)
		}
	}
}

func TestA2AR2HandshakeIsReproducible(t *testing.T) {
	f := newR2Fixture(t)
	a := r2Handshake(t, f.initiatorConfig(), f.responderConfig())
	b := r2Handshake(t, f.initiatorConfig(), f.responderConfig())
	// Ed25519 and this SDK's ML-DSA-65 signing are deterministic, so with the same randomness and clock every
	// message is the same.
	for name, pair := range map[string][2][]byte{"hello": {a.hello, b.hello}, "welcome": {a.welcome, b.welcome}, "confirm": {a.confirm, b.confirm}, "established": {a.est, b.est}} {
		if !bytes.Equal(pair[0], pair[1]) {
			t.Errorf("%s differs between two runs with the same randomness", name)
		}
	}
}

func TestA2AR2RejectInsteadOfEstablished(t *testing.T) {
	f := newR2Fixture(t)
	ini, res := mustInitiator(t, f.initiatorConfig()), mustResponder(t, f.responderConfig())
	hello, _ := ini.Hello()
	welcome, _ := res.OnHello(hello)
	if _, err := ini.OnWelcome(welcome); err != nil {
		t.Fatal(err)
	}
	if _, err := ini.OnEstablished([]byte(`{"type":"A2A_REJECT","reason":"admission_failed"}`)); r2Code(err) != v2.A2AR2CodeAdmissionFailed || !r2Remote(err) {
		t.Fatalf("%v", err)
	}
}

func TestA2AR2HelloRetransmissionAndStates(t *testing.T) {
	f := newR2Fixture(t)
	ini := mustInitiator(t, f.initiatorConfig())
	h1, _ := ini.Hello()
	h2, _ := ini.Hello()
	if !bytes.Equal(h1, h2) {
		t.Fatal("a retransmitted HELLO must be the same bytes")
	}
	if _, err := ini.OnEstablished([]byte(`{}`)); r2Code(err) != v2.A2AR2CodeInvalidState {
		t.Fatalf("OnEstablished before WELCOME: %v", err)
	}
	res := mustResponder(t, f.responderConfig())
	if _, _, err := res.OnConfirm([]byte(`{}`)); r2Code(err) != v2.A2AR2CodeInvalidState {
		t.Fatalf("OnConfirm before HELLO: %v", err)
	}
}

func TestA2AR2HelloUnknownOffersAndExtensions(t *testing.T) {
	f := newR2Fixture(t)
	ini := mustInitiator(t, f.initiatorConfig())
	hello, _ := ini.Hello()
	h := r2Decode(t, hello)
	// What a later initiator might send: unknown offers first, and an unknown extension. Re-encoded with other
	// whitespace and member order by a transport.
	h["protocols"] = []interface{}{"dcp-a2a/r9", "dcp-a2a/r2"}
	h["suites"] = []interface{}{"FUTURE_SUITE", "XWING_SHA256_AES256GCM"}
	h["signature_suites"] = []interface{}{"ed25519+slh-dsa-192f", "ed25519+ml-dsa-65"}
	h["extensions"] = map[string]interface{}{"x-future": map[string]interface{}{"a": 1}, "resumption": true}
	altered, _ := json.MarshalIndent(h, "", "   ")
	res := mustResponder(t, f.responderConfig())
	welcome, err := res.OnHello(altered)
	if err != nil {
		t.Fatalf("an r2 HELLO with unknown offers and extensions: %v", err)
	}
	entries, _ := res.TranscriptForTests()
	if !bytes.Equal(entries[0], r2Canonical(t, h)) || !bytes.Contains(entries[0], []byte(`"x-future"`)) {
		t.Fatal("e1 must be C(HELLO) with the unknown offers and extensions")
	}
	if w := r2Decode(t, welcome); w["protocol"] != "dcp-a2a/r2" || w["suite"] != "XWING_SHA256_AES256GCM" {
		t.Fatalf("WELCOME %v", w)
	}
	// The initiator hashed the HELLO it sent, so the altered offers make it fail: the offers are bound.
	if _, err := ini.OnWelcome(welcome); r2Code(err) != v2.A2AR2CodeAuthenticationFailed {
		t.Fatalf("offers altered in transit: %v", err)
	}
}

// ── Responder-side rejects on HELLO ──

func TestA2AR2HelloRejects(t *testing.T) {
	f := newR2Fixture(t)
	ini := mustInitiator(t, f.initiatorConfig())
	hello, _ := ini.Hello()
	base := r2Decode(t, hello)
	edit := func(change func(h map[string]interface{})) []byte {
		h := r2Decode(t, hello)
		change(h)
		out, _ := json.Marshal(h)
		return out
	}
	pk, _ := base64.StdEncoding.DecodeString(base["kem_share"].(map[string]interface{})["public_key_b64"].(string))
	lowOrder := append(append([]byte{}, pk[:1184]...), make([]byte, 32)...)
	fipsBad := append([]byte{}, pk...)
	fipsBad[0], fipsBad[1] = 0xff, fipsBad[1]|0x0f
	cases := []struct {
		name  string
		hello []byte
		code  string
	}{
		{"r1 HELLO with protocol_version", []byte(`{"type":"A2A_HELLO","protocol_version":"2.0","initiator_agent_id":"agent:x","nonce":"` + strings.Repeat("ab", 32) + `"}`), v2.A2AR2CodeUnsupportedProtocol},
		{"protocol_version added to an r2 HELLO", edit(func(h map[string]interface{}) { h["protocol_version"] = "2.0" }), v2.A2AR2CodeUnsupportedProtocol},
		{"no protocols", edit(func(h map[string]interface{}) { delete(h, "protocols") }), v2.A2AR2CodeUnsupportedProtocol},
		{"r2 not offered", edit(func(h map[string]interface{}) { h["protocols"] = []interface{}{"dcp-a2a/r9"} }), v2.A2AR2CodeUnsupportedProtocol},
		{"unknown top-level member", edit(func(h map[string]interface{}) { h["x"] = 1 }), v2.A2AR2CodeUnsupportedProtocol},
		{"duplicate key", []byte(strings.Replace(string(hello), `"nonce":`, `"nonce":"`+strings.Repeat("00", 32)+`","nonce":`, 1)), v2.A2AR2CodeUnsupportedProtocol},
		{"non-portable integer", edit(func(h map[string]interface{}) { h["extensions"] = map[string]interface{}{"n": 1.5} }), v2.A2AR2CodeUnsupportedProtocol},
		{"kem_share suite not listed", edit(func(h map[string]interface{}) { h["suites"] = []interface{}{"OTHER"} }), v2.A2AR2CodeUnsupportedSuite},
		{"kem_share of another suite", edit(func(h map[string]interface{}) {
			h["kem_share"].(map[string]interface{})["suite"] = "OTHER"
			h["suites"] = []interface{}{"OTHER", "XWING_SHA256_AES256GCM"}
		}), v2.A2AR2CodeUnsupportedSuite},
		{"public key of 1215 bytes", edit(func(h map[string]interface{}) {
			h["kem_share"].(map[string]interface{})["public_key_b64"] = r2B64(pk[:1215])
		}), v2.A2AR2CodeUnsupportedSuite},
		{"non-canonical base64 key", edit(func(h map[string]interface{}) {
			h["kem_share"].(map[string]interface{})["public_key_b64"] = strings.TrimRight(r2B64(pk), "=")
		}), v2.A2AR2CodeUnsupportedSuite},
		{"low-order pk_X", edit(func(h map[string]interface{}) {
			h["kem_share"].(map[string]interface{})["public_key_b64"] = r2B64(lowOrder)
		}), v2.A2AR2CodeUnsupportedSuite},
		{"pk_M fails the FIPS 203 check", edit(func(h map[string]interface{}) {
			h["kem_share"].(map[string]interface{})["public_key_b64"] = r2B64(fipsBad)
		}), v2.A2AR2CodeUnsupportedSuite},
		{"upper-case nonce", edit(func(h map[string]interface{}) { h["nonce"] = strings.ToUpper(h["nonce"].(string)) }), v2.A2AR2CodeUnsupportedProtocol},
		{"agent not hosted", edit(func(h map[string]interface{}) { h["responder_agent_id"] = "agent:nobody" }), v2.A2AR2CodeUnknownAgent},
		{"unknown tier", edit(func(h map[string]interface{}) { h["min_security_tier"] = "extreme" }), v2.A2AR2CodeUnsupportedProtocol},
		{"no common signature suite", edit(func(h map[string]interface{}) { h["signature_suites"] = []interface{}{"ed25519"} }), v2.A2AR2CodeUnsupportedSuite},
		{"duplicate offer", edit(func(h map[string]interface{}) {
			h["signature_suites"] = []interface{}{"ed25519+ml-dsa-65", "ed25519+ml-dsa-65"}
		}), v2.A2AR2CodeUnsupportedProtocol},
		{"suites not an offer list", edit(func(h map[string]interface{}) { h["suites"] = "XWING_SHA256_AES256GCM" }), v2.A2AR2CodeUnsupportedProtocol},
		{"kem_share without its key", edit(func(h map[string]interface{}) { delete(h["kem_share"].(map[string]interface{}), "public_key_b64") }), v2.A2AR2CodeUnsupportedProtocol},
		{"responder_agent_id missing", edit(func(h map[string]interface{}) { delete(h, "responder_agent_id") }), v2.A2AR2CodeUnsupportedProtocol},
		{"responder_agent_id empty", edit(func(h map[string]interface{}) { h["responder_agent_id"] = "" }), v2.A2AR2CodeUnknownAgent},
		{"responder_agent_id not a string", edit(func(h map[string]interface{}) { h["responder_agent_id"] = 7 }), v2.A2AR2CodeUnknownAgent},
		{"responder_agent_id of 257 bytes", edit(func(h map[string]interface{}) { h["responder_agent_id"] = strings.Repeat("é", 128) + "a" }), v2.A2AR2CodeUnknownAgent},
		{"extensions not an object", edit(func(h map[string]interface{}) { h["extensions"] = []interface{}{} }), v2.A2AR2CodeUnsupportedProtocol},
		{"not JSON", []byte("{"), v2.A2AR2CodeUnsupportedProtocol},
		{"over 1 MiB", append(append([]byte{}, hello[:len(hello)-1]...), []byte(`,"pad":"`+strings.Repeat("a", 1<<20)+`"}`)...), v2.A2AR2CodeUnsupportedProtocol},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			res := mustResponder(t, f.responderConfig())
			reply, err := res.OnHello(c.hello)
			if r2Code(err) != c.code {
				t.Fatalf("code %s, want %s (%v)", r2Code(err), c.code, err)
			}
			rej := r2Decode(t, reply)
			if rej["type"] != "A2A_REJECT" || rej["reason"] != c.code {
				t.Fatalf("reply %s", reply)
			}
			if c.code == v2.A2AR2CodeUnsupportedProtocol && !strings.Contains(string(reply), "dcp-a2a/r2") {
				t.Fatalf("an unsupported_protocol reject lists r2: %s", reply)
			}
			// A rejected handshake is over.
			if _, err := res.OnHello(hello); r2Code(err) != v2.A2AR2CodeInvalidState {
				t.Fatalf("a second HELLO: %v", err)
			}
		})
	}
	if base == nil {
		t.Fatal("unreachable")
	}
}

// ── Sealed-part editing: what an attacker or a broken peer could put under the handshake keys ──

type r2SealedEdit struct {
	identity func(map[string]interface{})
	sign     func(th []byte) map[string]interface{}
	auth     func(map[string]interface{})
	finished func([]byte) []byte
	encode   func(map[string]interface{}) []byte
}

// r2Reseal opens the sealed part of message under hs (AAD = TH of entries), applies the edit, recomputes the
// transcript, Finished (then edit.finished) and re-seals. entries are the transcript entries before the identity:
// e1, e2 for WELCOME; e1–e6 for CONFIRM.
func r2Reseal(t *testing.T, entries [][]byte, hs, message []byte, edit r2SealedEdit) []byte {
	t.Helper()
	ths := v2.TranscriptHashesForTests(entries)
	aad := ths[len(ths)-1]
	key := v2.HKDFExpandLabelForTests(hs, "key", nil, 32)
	iv := v2.HKDFExpandLabelForTests(hs, "iv", nil, 12)
	block, _ := aes.NewCipher(key)
	aead, _ := cipher.NewGCM(block)
	msg := r2Decode(t, message)
	sealed, _ := base64.StdEncoding.DecodeString(msg["sealed_b64"].(string))
	pt, err := aead.Open(nil, iv, sealed, aad)
	if err != nil {
		t.Fatalf("reseal: open: %v", err)
	}
	obj := r2Decode(t, pt)
	identity := obj["identity"].(map[string]interface{})
	if edit.identity != nil {
		edit.identity(identity)
	}
	eID := r2Canonical(t, identity)
	withID := append(slices.Clone(entries), eID)
	if edit.sign != nil {
		obj["auth"] = edit.sign(v2.TranscriptHashesForTests(withID)[len(withID)-1])
	}
	if edit.auth != nil {
		edit.auth(obj["auth"].(map[string]interface{}))
	}
	withAuth := append(withID, r2Canonical(t, obj["auth"]))
	fin := v2.FinishedMACForTests(hs, v2.TranscriptHashesForTests(withAuth)[len(withAuth)-1])
	if edit.finished != nil {
		fin = edit.finished(fin)
	}
	obj["finished_b64"] = r2B64(fin)
	var plaintext []byte
	if edit.encode != nil {
		plaintext = edit.encode(obj)
	} else {
		plaintext = r2Canonical(t, obj)
	}
	msg["sealed_b64"] = r2B64(aead.Seal(nil, iv, plaintext, aad))
	return r2Canonical(t, msg)
}

// r2SignAuth builds an auth object as a peer would: the § 7.5 payload, written out here independently.
func r2SignAuth(t *testing.T, ed, pq v2.CompositeKeyInfo, role string, pair v2.A2AR2Pair, th []byte) map[string]interface{} {
	t.Helper()
	payload := r2Canonical(t, map[string]interface{}{
		"type": "a2a_handshake_signature", "protocol": "dcp-a2a/r2", "role": role, "human_id": pair.HumanID,
		"agent_id": pair.AgentID, "transcript_hash": hex.EncodeToString(th), "classical_kid": ed.Kid, "pq_kid": pq.Kid,
	})
	cs, err := v2.CompositeSign(r2Registry(), v2.CtxA2AHandshake, payload, ed, pq)
	if err != nil {
		t.Fatal(err)
	}
	return map[string]interface{}{
		"classical": map[string]interface{}{"alg": cs.Classical.Alg, "kid": cs.Classical.Kid, "sig_b64": cs.Classical.SigB64},
		"pq":        map[string]interface{}{"alg": cs.PQ.Alg, "kid": cs.PQ.Kid, "sig_b64": cs.PQ.SigB64},
		"binding":   cs.Binding,
	}
}

// r2WelcomeCase runs HELLO and WELCOME, lets edit change the WELCOME, and returns the initiator's error.
func r2WelcomeCase(t *testing.T, f *r2Fixture, ic v2.A2AR2InitiatorConfig, rc v2.A2AR2ResponderConfig, edit *r2SealedEdit) error {
	t.Helper()
	ini, res := mustInitiator(t, ic), mustResponder(t, rc)
	hello, err := ini.Hello()
	if err != nil {
		t.Fatal(err)
	}
	welcome, err := res.OnHello(hello)
	if err != nil {
		t.Fatalf("OnHello: %v", err)
	}
	if edit != nil {
		entries, _ := res.TranscriptForTests()
		hsR2I, _ := v2.ResponderWelcomeSecretsForTests(res)
		welcome = r2Reseal(t, entries[:2], hsR2I, welcome, *edit)
	}
	confirm, err := ini.OnWelcome(welcome)
	if err == nil && confirm == nil {
		t.Fatal("no CONFIRM and no error")
	}
	return err
}

func TestA2AR2WelcomeNegatives(t *testing.T) {
	f := newR2Fixture(t)
	bob := f.bob
	signAs := func(ed, pq v2.CompositeKeyInfo, role string, pair v2.A2AR2Pair) func([]byte) map[string]interface{} {
		return func(th []byte) map[string]interface{} { return r2SignAuth(t, ed, pq, role, pair, th) }
	}
	other := r2Ed25519(0x77)
	otherPQ := r2MLDSA(0x77)
	cases := []struct {
		name string
		edit r2SealedEdit
		code string
	}{
		{"control: re-signed as the responder", r2SealedEdit{sign: signAs(bob.handshakeEd, bob.handshakePQ, "responder", bob.pair)}, ""},
		{"signature by keys not in the passport", r2SealedEdit{sign: signAs(other, otherPQ, "responder", bob.pair)}, v2.A2AR2CodeAuthenticationFailed},
		{"classical-only auth", r2SealedEdit{auth: func(a map[string]interface{}) { a["pq"] = nil; a["binding"] = "classical_only" }}, v2.A2AR2CodeAuthenticationFailed},
		{"pq component dropped from a pq_over_classical auth", r2SealedEdit{auth: func(a map[string]interface{}) { delete(a, "pq") }}, v2.A2AR2CodeAuthenticationFailed},
		{"pq signature altered", r2SealedEdit{auth: func(a map[string]interface{}) {
			pq := a["pq"].(map[string]interface{})
			sig, _ := base64.StdEncoding.DecodeString(pq["sig_b64"].(string))
			sig[10] ^= 1
			pq["sig_b64"] = r2B64(sig)
		}}, v2.A2AR2CodeAuthenticationFailed},
		{"wrong role", r2SealedEdit{sign: signAs(bob.handshakeEd, bob.handshakePQ, "initiator", bob.pair)}, v2.A2AR2CodeAuthenticationFailed},
		{"wrong human_id in the signed payload", r2SealedEdit{sign: signAs(bob.handshakeEd, bob.handshakePQ, "responder", v2.A2AR2Pair{HumanID: "human:other", AgentID: bob.pair.AgentID})}, v2.A2AR2CodeAuthenticationFailed},
		{"signature with the bundle's artifact keys (passport keys, also valid)", r2SealedEdit{sign: signAs(bob.signingEd, bob.signingPQ, "responder", bob.pair)}, ""},
		{"finished flipped", r2SealedEdit{finished: func(b []byte) []byte { b[0] ^= 1; return b }}, v2.A2AR2CodeAuthenticationFailed},
		{"delegation present", r2SealedEdit{
			identity: func(id map[string]interface{}) {
				id["delegation"] = map[string]interface{}{"mandates": []interface{}{}}
			},
			sign: signAs(bob.handshakeEd, bob.handshakePQ, "responder", bob.pair),
		}, v2.A2AR2CodeMandateVerificationFailed},
		{"delegation null is absent", r2SealedEdit{
			identity: func(id map[string]interface{}) { id["delegation"] = nil },
			sign:     signAs(bob.handshakeEd, bob.handshakePQ, "responder", bob.pair),
		}, ""},
		{"identity.agent_id not the passport's", r2SealedEdit{
			identity: func(id map[string]interface{}) { id["agent_id"] = "agent:someone" },
			sign:     signAs(bob.handshakeEd, bob.handshakePQ, "responder", bob.pair),
		}, v2.A2AR2CodeAuthenticationFailed},
		{"identity.agent_id of 257 bytes", r2SealedEdit{
			identity: func(id map[string]interface{}) { id["agent_id"] = strings.Repeat("a", 257) },
			sign:     signAs(bob.handshakeEd, bob.handshakePQ, "responder", bob.pair),
		}, v2.A2AR2CodeAuthenticationFailed},
		{"identity.bundle not an object", r2SealedEdit{
			identity: func(id map[string]interface{}) { id["bundle"] = "bundle" },
			sign:     signAs(bob.handshakeEd, bob.handshakePQ, "responder", bob.pair),
		}, v2.A2AR2CodeAuthenticationFailed},
		{"unknown identity member", r2SealedEdit{
			identity: func(id map[string]interface{}) { id["x"] = 1 },
			sign:     signAs(bob.handshakeEd, bob.handshakePQ, "responder", bob.pair),
		}, v2.A2AR2CodeAuthenticationFailed},
		{"resolved tier below the initiator's minimum", r2SealedEdit{
			identity: func(id map[string]interface{}) { id["resolved_security_tier"] = "routine" },
			sign:     signAs(bob.handshakeEd, bob.handshakePQ, "responder", bob.pair),
		}, v2.A2AR2CodeAuthenticationFailed},
		{"signature suite not offered", r2SealedEdit{
			identity: func(id map[string]interface{}) { id["signature_suite"] = "ed25519+slh-dsa-192f" },
			sign:     signAs(bob.handshakeEd, bob.handshakePQ, "responder", bob.pair),
		}, v2.A2AR2CodeAuthenticationFailed},
		{"non-canonical sealed plaintext", r2SealedEdit{encode: func(o map[string]interface{}) []byte { b, _ := json.MarshalIndent(o, "", " "); return b }}, v2.A2AR2CodeAuthenticationFailed},
		{"duplicate key in the sealed plaintext", r2SealedEdit{encode: func(o map[string]interface{}) []byte {
			c := string(r2Canonical(t, o))
			return []byte(strings.Replace(c, `{"auth":`, `{"finished_b64":"AA==","auth":`, 1))
		}}, v2.A2AR2CodeAuthenticationFailed},
		{"lone surrogate in the sealed plaintext", r2SealedEdit{encode: func(o map[string]interface{}) []byte {
			c := string(r2Canonical(t, o))
			return []byte(strings.Replace(c, `"signature_suite":"ed25519+ml-dsa-65"`, `"signature_suite":"ed25519+ml-dsa-65","z":"\ud800"`, 1))
		}}, v2.A2AR2CodeAuthenticationFailed},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			edit := c.edit
			err := r2WelcomeCase(t, f, f.initiatorConfig(), f.responderConfig(), &edit)
			if r2Code(err) != c.code {
				t.Fatalf("code %q, want %q (%v)", r2Code(err), c.code, err)
			}
		})
	}
}

func TestA2AR2AuthenticationPolicyNegatives(t *testing.T) {
	f := newR2Fixture(t)
	other := func(change func(*r2Spec)) *r2Agent {
		s := bobSpec()
		change(&s)
		return r2BuildAgent(t, s)
	}
	withBob := func(b *r2Agent) v2.A2AR2ResponderConfig {
		rc := f.responderConfig()
		rc.Locals = map[string]v2.A2AR2Local{b.spec.agentID: b.local()}
		return rc
	}
	cases := []struct {
		name string
		ic   func() v2.A2AR2InitiatorConfig
		rc   func() v2.A2AR2ResponderConfig
		code string
	}{
		{"pair mismatch: a trusted principal, another human_id expected", func() v2.A2AR2InitiatorConfig {
			ic := f.initiatorConfig()
			ic.ExpectedPeer.HumanID = f.alice.spec.humanID // trusted too, but not bob's principal
			return ic
		}, f.responderConfig, v2.A2AR2CodeAuthenticationFailed},
		{"agent id not allowed for the principal", func() v2.A2AR2InitiatorConfig {
			ic := f.initiatorConfig()
			ic.Policy.AllowedAgentIDs = map[string][]string{f.bob.spec.humanID: {"agent:acme-other"}}
			return ic
		}, f.responderConfig, v2.A2AR2CodeAuthenticationFailed},
		{"agent id allowed for the principal", func() v2.A2AR2InitiatorConfig {
			ic := f.initiatorConfig()
			ic.Policy.AllowedAgentIDs = map[string][]string{f.bob.spec.humanID: {f.bob.spec.agentID}}
			return ic
		}, f.responderConfig, ""},
		{"untrusted principal", func() v2.A2AR2InitiatorConfig {
			ic := f.initiatorConfig()
			ic.Policy.Trust = r2TrustStore(t, f.alice)
			return ic
		}, f.responderConfig, v2.A2AR2CodeAdmissionFailed},
		{"revoked handshake kid", func() v2.A2AR2InitiatorConfig {
			ic := f.initiatorConfig()
			rev := &r2Revocation{clock: f.clock}
			rev.Revoke(f.bob.handshakePQ.Kid)
			ic.Policy.Revocation = rev.Source
			return ic
		}, f.responderConfig, v2.A2AR2CodeAdmissionFailed},
		{"revoked key that signed the bundle (not a handshake key)", func() v2.A2AR2InitiatorConfig {
			ic := f.initiatorConfig()
			rev := &r2Revocation{clock: f.clock}
			rev.Revoke(f.bob.principalEd.Kid)
			ic.Policy.Revocation = rev.Source
			return ic
		}, f.responderConfig, v2.A2AR2CodeAdmissionFailed},
		{"revoked agent", func() v2.A2AR2InitiatorConfig {
			ic := f.initiatorConfig()
			rev := &r2Revocation{clock: f.clock}
			rev.Revoke(f.bob.spec.agentID)
			ic.Policy.Revocation = rev.Source
			return ic
		}, f.responderConfig, v2.A2AR2CodeAdmissionFailed},
		{"revocation source unavailable", func() v2.A2AR2InitiatorConfig {
			ic := f.initiatorConfig()
			ic.Policy.Revocation = (&r2Revocation{clock: f.clock, unavailable: true}).Source
			return ic
		}, f.responderConfig, v2.A2AR2CodeAdmissionFailed},
		{"stale revocation snapshot", func() v2.A2AR2InitiatorConfig {
			ic := f.initiatorConfig()
			ic.Policy.Revocation = (&r2Revocation{clock: f.clock, age: 301 * time.Second}).Source
			return ic
		}, f.responderConfig, v2.A2AR2CodeAdmissionFailed},
		{"expired bundle", f.initiatorConfig, func() v2.A2AR2ResponderConfig {
			return withBob(other(func(s *r2Spec) { s.issued, s.expires = r2Start.Add(-2*time.Hour), r2Start.Add(-time.Second) }))
		}, v2.A2AR2CodeAdmissionFailed},
		{"bundle lifetime over 24 h", f.initiatorConfig, func() v2.A2AR2ResponderConfig {
			return withBob(other(func(s *r2Spec) { s.expires = s.issued.Add(24*time.Hour + time.Second) }))
		}, v2.A2AR2CodeAdmissionFailed},
		{"bundle not started (beyond the 30 s skew)", f.initiatorConfig, func() v2.A2AR2ResponderConfig {
			return withBob(other(func(s *r2Spec) { s.issued = r2Start.Add(31 * time.Second) }))
		}, v2.A2AR2CodeAdmissionFailed},
		{"intended_verifier of another agent", f.initiatorConfig, func() v2.A2AR2ResponderConfig {
			return withBob(other(func(s *r2Spec) { s.intendedVerifier = "agent:someone-else" }))
		}, v2.A2AR2CodeAdmissionFailed},
		{"intended_verifier of the initiator", f.initiatorConfig, func() v2.A2AR2ResponderConfig {
			return withBob(other(func(s *r2Spec) { s.intendedVerifier = f.alice.spec.agentID }))
		}, ""},
		{"handshake key not valid yet", f.initiatorConfig, func() v2.A2AR2ResponderConfig {
			return withBob(other(func(s *r2Spec) { s.handshakeCreatedAt = "2026-12-01T11:00:00Z" }))
		}, v2.A2AR2CodeAuthenticationFailed},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			err := r2WelcomeCase(t, f, c.ic(), c.rc(), nil)
			if r2Code(err) != c.code {
				t.Fatalf("code %q, want %q (%v)", r2Code(err), c.code, err)
			}
		})
	}
}

// The structure of auth is checked before rule 1: a malformed auth from an untrusted principal is
// authentication_failed, not admission_failed.
func TestA2AR2MalformedAuthBeforeAdmission(t *testing.T) {
	f := newR2Fixture(t)
	ic := f.initiatorConfig()
	ic.Policy.Trust = r2TrustStore(t, f.alice)
	if err := r2WelcomeCase(t, f, ic, f.responderConfig(), nil); r2Code(err) != v2.A2AR2CodeAdmissionFailed {
		t.Fatalf("control, untrusted: %v", err)
	}
	for name, edit := range map[string]func(a map[string]interface{}){
		"classical only": func(a map[string]interface{}) { a["pq"] = nil; a["binding"] = "classical_only" },
		"unknown member": func(a map[string]interface{}) { a["x"] = 1 },
		"pq alg":         func(a map[string]interface{}) { a["pq"].(map[string]interface{})["alg"] = "slh-dsa-192f" },
	} {
		if err := r2WelcomeCase(t, f, ic, f.responderConfig(), &r2SealedEdit{auth: edit}); r2Code(err) != v2.A2AR2CodeAuthenticationFailed {
			t.Errorf("%s: %v", name, err)
		}
	}
}

func TestA2AR2InitiatorTakesTheResponderReject(t *testing.T) {
	f := newR2Fixture(t)
	ini := mustInitiator(t, f.initiatorConfig())
	if _, err := ini.Hello(); err != nil {
		t.Fatal(err)
	}
	_, err := ini.OnWelcome([]byte(`{"type":"A2A_REJECT","reason":"busy"}`))
	if r2Code(err) != v2.A2AR2CodeBusy || !r2Remote(err) {
		t.Fatalf("%v", err)
	}
	ini2 := mustInitiator(t, f.initiatorConfig())
	ini2.Hello()
	if _, err := ini2.OnWelcome([]byte(`{"type":"A2A_REJECT","reason":"tired"}`)); r2Code(err) != v2.A2AR2CodeUnsupportedProtocol || !r2Remote(err) {
		t.Fatalf("a reject that is not understood: %v", err)
	}
	if _, err := ini.OnWelcome([]byte(`{}`)); r2Code(err) != v2.A2AR2CodeInvalidState {
		t.Fatalf("the handshake is over after a reject: %v", err)
	}
}

// ── Responder-side failures on CONFIRM ──

func r2ConfirmCase(t *testing.T, f *r2Fixture, ic v2.A2AR2InitiatorConfig, rc v2.A2AR2ResponderConfig, edit *r2SealedEdit) ([]byte, error) {
	t.Helper()
	ini, res := mustInitiator(t, ic), mustResponder(t, rc)
	hello, _ := ini.Hello()
	welcome, err := res.OnHello(hello)
	if err != nil {
		t.Fatalf("OnHello: %v", err)
	}
	confirm, err := ini.OnWelcome(welcome)
	if err != nil {
		t.Fatalf("OnWelcome: %v", err)
	}
	if edit != nil {
		entries, _ := res.TranscriptForTests()
		_, hsI2R := v2.ResponderWelcomeSecretsForTests(res)
		e6 := []byte(`{"protocol":"dcp-a2a/r2","type":"A2A_CONFIRM"}`)
		confirm = r2Reseal(t, append(slices.Clone(entries[:5]), e6), hsI2R, confirm, *edit)
	}
	session, reply, err := res.OnConfirm(confirm)
	if err == nil {
		if session == nil || reply == nil {
			t.Fatal("no session")
		}
		return reply, nil
	}
	if session != nil {
		t.Fatal("a session with an error")
	}
	return reply, err
}

func TestA2AR2ConfirmNegatives(t *testing.T) {
	f := newR2Fixture(t)
	alice := f.alice
	signAs := func(role string) func([]byte) map[string]interface{} {
		return func(th []byte) map[string]interface{} {
			return r2SignAuth(t, alice.handshakeEd, alice.handshakePQ, role, alice.pair, th)
		}
	}
	cases := []struct {
		name string
		rc   func() v2.A2AR2ResponderConfig
		edit *r2SealedEdit
		code string
	}{
		{"control", f.responderConfig, nil, ""},
		{"control: re-signed as the initiator", f.responderConfig, &r2SealedEdit{sign: signAs("initiator")}, ""},
		{"untrusted initiator principal", func() v2.A2AR2ResponderConfig {
			rc := f.responderConfig()
			rc.Policy.Trust = r2TrustStore(t, f.bob)
			return rc
		}, nil, v2.A2AR2CodeAdmissionFailed},
		{"acceptance policy refuses the pair", func() v2.A2AR2ResponderConfig {
			rc := f.responderConfig()
			rc.AcceptPeer = func(p v2.A2AR2Pair) bool { return p.HumanID != f.alice.spec.humanID }
			return rc
		}, nil, v2.A2AR2CodeAuthenticationFailed},
		{"wrong role", f.responderConfig, &r2SealedEdit{sign: signAs("responder")}, v2.A2AR2CodeAuthenticationFailed},
		{"finished flipped", f.responderConfig, &r2SealedEdit{finished: func(b []byte) []byte { b[31] ^= 0x80; return b }}, v2.A2AR2CodeAuthenticationFailed},
		{"delegation present", f.responderConfig, &r2SealedEdit{
			identity: func(id map[string]interface{}) { id["delegation"] = map[string]interface{}{} },
			sign:     signAs("initiator"),
		}, v2.A2AR2CodeMandateVerificationFailed},
		{"requested_capabilities not strings", f.responderConfig, &r2SealedEdit{
			identity: func(id map[string]interface{}) { id["requested_capabilities"] = []interface{}{1} },
			sign:     signAs("initiator"),
		}, v2.A2AR2CodeAuthenticationFailed},
		{"non-canonical sealed plaintext", f.responderConfig, &r2SealedEdit{encode: func(o map[string]interface{}) []byte { b, _ := json.Marshal(o); return append([]byte(" "), b...) }}, v2.A2AR2CodeAuthenticationFailed},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			reply, err := r2ConfirmCase(t, f, f.initiatorConfig(), c.rc(), c.edit)
			if r2Code(err) != c.code {
				t.Fatalf("code %q, want %q (%v)", r2Code(err), c.code, err)
			}
			if c.code != "" {
				rej := r2Decode(t, reply)
				if rej["type"] != "A2A_REJECT" || rej["reason"] != c.code {
					t.Fatalf("reply %s", reply)
				}
			}
		})
	}
}

func TestA2AR2ConfigurationErrors(t *testing.T) {
	f := newR2Fixture(t)
	bad := []func(*v2.A2AR2InitiatorConfig){
		func(c *v2.A2AR2InitiatorConfig) { c.Registry = nil },
		func(c *v2.A2AR2InitiatorConfig) { c.Policy.Trust = nil },
		func(c *v2.A2AR2InitiatorConfig) { c.Policy.Revocation = nil },
		func(c *v2.A2AR2InitiatorConfig) { c.Policy.ClockSkewSeconds = new(31) },
		func(c *v2.A2AR2InitiatorConfig) { c.Policy.MaxRevocationAgeSeconds = new(-1) },
		func(c *v2.A2AR2InitiatorConfig) { c.Policy.MaxBundleLifetimeSeconds = new(-1) },
		func(c *v2.A2AR2InitiatorConfig) { c.Policy.MaxSessionSeconds = new(-1) },
		func(c *v2.A2AR2InitiatorConfig) { c.RekeyInterval = new(0) },
		func(c *v2.A2AR2InitiatorConfig) { c.RekeyInterval = new(1<<24 + 1) },
		func(c *v2.A2AR2InitiatorConfig) { c.MinTier = "extreme" },
		func(c *v2.A2AR2InitiatorConfig) { c.ExpectedPeer.AgentID = "" },
		// 257 UTF-8 bytes (129 code points): the limit counts bytes.
		func(c *v2.A2AR2InitiatorConfig) { c.ExpectedPeer.AgentID = strings.Repeat("é", 128) + "a" },
		func(c *v2.A2AR2InitiatorConfig) { c.Local.ClassicalKey = r2Ed25519(0x77) },
		func(c *v2.A2AR2InitiatorConfig) { c.Local.HumanID = "human:other" },
		func(c *v2.A2AR2InitiatorConfig) { c.Local.SignedBundle = []byte(`{"bundle":1.5}`) },
	}
	for n, change := range bad {
		c := f.initiatorConfig()
		change(&c)
		if _, err := v2.NewA2AR2Initiator(c); r2Code(err) != v2.A2AR2CodeInvalidArgument {
			t.Errorf("case %d: %v", n, err)
		}
	}
	rc := f.responderConfig()
	rc.Locals = map[string]v2.A2AR2Local{"agent:wrong-key": f.bob.local()}
	if _, err := v2.NewA2AR2Responder(rc); r2Code(err) != v2.A2AR2CodeInvalidArgument {
		t.Errorf("a Locals entry under another agent id: %v", err)
	}
}
