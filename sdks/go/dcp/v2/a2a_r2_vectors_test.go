package v2_test

// The shared dcp-a2a/r2 vectors (tests/interop/v2/a2a_r2_vectors.json, written by the TypeScript generator),
// checked section by section. Skipped while the file does not exist.
//
// Every record this SDK produces in the replays is compared byte for byte with the recorded one; the session codes
// of the records section are compared exactly.

import (
	"bytes"
	"crypto/ed25519"
	"crypto/sha3"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"testing"
	"time"

	"github.com/cloudflare/circl/kem/mlkem/mlkem768"
	"github.com/cloudflare/circl/sign/mldsa/mldsa65"

	v2 "github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2/dcp/v2"
)

type vmap = map[string]interface{}

func loadA2AR2Vectors(t *testing.T) vmap {
	t.Helper()
	data, err := os.ReadFile(filepath.Join("..", "..", "..", "..", "tests", "interop", "v2", "a2a_r2_vectors.json"))
	if errors.Is(err, fs.ErrNotExist) {
		t.Skip("tests/interop/v2/a2a_r2_vectors.json does not exist yet: the TypeScript generator writes it")
	}
	if err != nil {
		t.Fatal(err)
	}
	var v vmap
	if err := json.Unmarshal(data, &v); err != nil {
		t.Fatalf("parse the vectors: %v", err)
	}
	return v
}

func vObj(t *testing.T, m vmap, k string) vmap {
	t.Helper()
	o, ok := m[k].(map[string]interface{})
	if !ok {
		t.Fatalf("vectors: %s is not an object", k)
	}
	return o
}

func vArr(t *testing.T, m vmap, k string) []vmap {
	t.Helper()
	a, ok := m[k].([]interface{})
	if !ok {
		t.Fatalf("vectors: %s is not an array", k)
	}
	out := make([]vmap, len(a))
	for i, x := range a {
		out[i], _ = x.(map[string]interface{})
	}
	return out
}

func vStr(t *testing.T, m vmap, k string) string {
	t.Helper()
	s, ok := m[k].(string)
	if !ok {
		t.Fatalf("vectors: %s is not a string", k)
	}
	return s
}

func vHex(t *testing.T, m vmap, k string) []byte {
	t.Helper()
	b, err := hex.DecodeString(vStr(t, m, k))
	if err != nil {
		t.Fatalf("vectors: %s: %v", k, err)
	}
	return b
}

func vB64(t *testing.T, m vmap, k string) []byte {
	t.Helper()
	b, err := base64.StdEncoding.DecodeString(vStr(t, m, k))
	if err != nil {
		t.Fatalf("vectors: %s: %v", k, err)
	}
	return b
}

func vInt(t *testing.T, m vmap, k string) int {
	t.Helper()
	f, ok := m[k].(float64)
	if !ok {
		t.Fatalf("vectors: %s is not a number", k)
	}
	return int(f)
}

func eqHex(t *testing.T, what string, got []byte, want string) {
	t.Helper()
	if hex.EncodeToString(got) != want {
		t.Errorf("%s: got %x, want %s", what, got, want)
	}
}

func eqBytes(t *testing.T, what string, got, want []byte) bool {
	t.Helper()
	if !bytes.Equal(got, want) {
		t.Errorf("%s differs:\n got  %.300s\n want %.300s", what, got, want)
		return false
	}
	return true
}

func TestA2AR2VectorsXWing(t *testing.T) {
	v := loadA2AR2Vectors(t)
	x := vObj(t, v, "xwing")
	for _, c := range vArr(t, x, "cases") {
		name := vStr(t, c, "name")
		seed := vHex(t, c, "seed_hex")
		pk, err := v2.XWingKeyFromSeedForTests(seed)
		if err != nil {
			t.Fatal(err)
		}
		eqBytes(t, name+" public key", pk, vB64(t, c, "public_key_b64"))
		expanded := sha3.SumSHAKE256(seed, 96)
		eqHex(t, name+" SHAKE256 expansion", expanded, vStr(t, c, "shake256_expanded_hex"))
		eqBytes(t, name+" ML-KEM ek", pk[:1184], vB64(t, c, "ml_kem_ek_b64"))
		eqHex(t, name+" x25519 sk", expanded[64:96], vStr(t, c, "x25519_sk_hex"))
		eqHex(t, name+" x25519 pk", pk[1184:], vStr(t, c, "x25519_pk_hex"))
		// The 2400-byte FIPS 203 dk is not exposed by crypto/mlkem: checked with circl's ML-KEM-768.
		_, dk := mlkem768.NewKeyFromSeed(expanded[:64])
		packed := make([]byte, mlkem768.PrivateKeySize)
		dk.Pack(packed)
		eqBytes(t, name+" ML-KEM dk (via circl)", packed, vB64(t, c, "ml_kem_dk_b64"))
		ss, ct, err := v2.XWingEncapsulateForTests(pk, vHex(t, c, "eseed_hex"))
		if err != nil {
			t.Fatal(err)
		}
		eqBytes(t, name+" ciphertext", ct, vB64(t, c, "ciphertext_b64"))
		eqHex(t, name+" ss", ss, vStr(t, c, "ss_hex"))
		ss2, err := v2.XWingDecapsulateForTests(seed, vB64(t, c, "ciphertext_b64"))
		if err != nil {
			t.Fatal(err)
		}
		eqHex(t, name+" decapsulated ss", ss2, vStr(t, c, "ss_hex"))
		ci := vObj(t, c, "combiner_inputs")
		eqHex(t, name+" combiner", v2.XWingCombinerForTests(vHex(t, ci, "ss_m_hex"), vHex(t, ci, "ss_x_hex"), vHex(t, ci, "ct_x_hex"), vHex(t, ci, "pk_x_hex")), vStr(t, c, "ss_hex"))
	}
	for _, c := range vArr(t, x, "combiner") {
		eqHex(t, "combiner "+vStr(t, c, "name"), v2.XWingCombinerForTests(vHex(t, c, "ss_m_hex"), vHex(t, c, "ss_x_hex"), vHex(t, c, "ct_x_hex"), vHex(t, c, "pk_x_hex")), vStr(t, c, "ss_hex"))
	}
	for _, c := range vArr(t, x, "negative") {
		var err error
		switch vStr(t, c, "operation") {
		case "encapsulate":
			_, _, err = v2.XWingEncapsulateForTests(vB64(t, c, "public_key_b64"), vHex(t, c, "eseed_hex"))
		case "decapsulate":
			_, err = v2.XWingDecapsulateForTests(vHex(t, c, "seed_hex"), vB64(t, c, "ciphertext_b64"))
		default:
			t.Fatalf("operation %v", c["operation"])
		}
		if got := v2.XWingErrorKindForTests(err); got != vStr(t, c, "expected") {
			t.Errorf("%s: %q, want %q", vStr(t, c, "name"), got, vStr(t, c, "expected"))
		}
	}
	for _, c := range vArr(t, x, "variants") {
		ss, err := v2.XWingDecapsulateForTests(vHex(t, c, "seed_hex"), vB64(t, c, "ciphertext_b64"))
		if err != nil {
			t.Fatalf("%s: %v", vStr(t, c, "name"), err)
		}
		eqHex(t, vStr(t, c, "name"), ss, vStr(t, c, "expected_ss_hex"))
	}
	for i, c := range vArr(t, vObj(t, v, "xwing_draft"), "vectors") {
		pk, err := v2.XWingKeyFromSeedForTests(vHex(t, c, "seed_hex"))
		if err != nil {
			t.Fatal(err)
		}
		eqHex(t, "draft pk", pk, vStr(t, c, "pk_hex"))
		ss, ct, err := v2.XWingEncapsulateForTests(pk, vHex(t, c, "eseed_hex"))
		if err != nil {
			t.Fatal(err)
		}
		eqHex(t, "draft ct", ct, vStr(t, c, "ct_hex"))
		eqHex(t, "draft ss", ss, vStr(t, c, "ss_hex"))
		if ss2, err := v2.XWingDecapsulateForTests(vHex(t, c, "seed_hex"), ct); err != nil || !bytes.Equal(ss, ss2) {
			t.Errorf("draft vector %d: decapsulation %v", i, err)
		}
	}
}

func TestA2AR2VectorsHKDFTranscriptSchedule(t *testing.T) {
	v := loadA2AR2Vectors(t)
	hk := vObj(t, v, "hkdf_labels")
	for _, c := range vArr(t, hk, "labels") {
		got := v2.HKDFExpandLabelForTests(vHex(t, c, "secret_hex"), vStr(t, c, "label"), vHex(t, c, "context_hex"), vInt(t, c, "length"))
		eqHex(t, "label "+vStr(t, c, "label"), got, vStr(t, c, "output_hex"))
	}
	for _, c := range vArr(t, hk, "extract") {
		eqHex(t, "extract", v2.HKDFExtractForTests(vHex(t, c, "salt_hex"), vHex(t, c, "ikm_hex")), vStr(t, c, "prk_hex"))
	}

	tr := vObj(t, v, "transcript")
	var entries [][]byte
	for _, e := range tr["entries_hex"].([]interface{}) {
		b, _ := hex.DecodeString(e.(string))
		entries = append(entries, b)
	}
	hashes := v2.TranscriptHashesForTests(entries)
	for k, want := range tr["th_hex"].([]interface{}) {
		eqHex(t, "TH("+string(rune('1'+k))+")", hashes[k], want.(string))
	}
	eqHex(t, "TH(0)", v2.Transcript0ForTests(), vStr(t, tr, "th0_hex"))
	_, e1, err := v2.IngestForTests([]byte(vStr(t, tr, "hello_reencoded")))
	if err != nil {
		t.Fatal(err)
	}
	eqHex(t, "e1 of the re-encoded HELLO", e1, vStr(t, tr, "hello_reencoded_e1_hex"))
	eqHex(t, "e1 of the HELLO", e1, vStr(t, tr, "hello_e1_hex"))

	ks := vObj(t, v, "key_schedule")
	s := v2.ScheduleForTests(vHex(t, ks, "ss_hex"), vHex(t, ks, "th2_hex"), vHex(t, ks, "th9_hex"))
	for _, c := range []struct {
		got  []byte
		path []string
	}{
		{s.HS, []string{"hs_hex"}}, {s.HsI2R, []string{"hs_i2r_hex"}}, {s.HsR2I, []string{"hs_r2i_hex"}},
		{s.HsI2RKey, []string{"hs_i2r_traffic", "key_hex"}}, {s.HsI2RIV, []string{"hs_i2r_traffic", "iv_hex"}},
		{s.HsR2IKey, []string{"hs_r2i_traffic", "key_hex"}}, {s.HsR2IIV, []string{"hs_r2i_traffic", "iv_hex"}},
		{s.FinishedKeyI2R, []string{"finished_key_i_hex"}}, {s.FinishedKeyR2I, []string{"finished_key_r_hex"}},
		{v2.FinishedMACForTests(s.HsR2I, vHex(t, ks, "th4_hex")), []string{"finished_r_hex"}},
		{v2.FinishedMACForTests(s.HsI2R, vHex(t, ks, "th8_hex")), []string{"finished_i_hex"}},
		{s.Derived, []string{"derived_salt_hex"}}, {s.MS, []string{"ms_hex"}},
		{s.ApI2R, []string{"ap_i2r_hex"}}, {s.ApR2I, []string{"ap_r2i_hex"}},
		{s.ApI2RKey, []string{"ap_i2r_traffic", "key_hex"}}, {s.ApI2RIV, []string{"ap_i2r_traffic", "iv_hex"}},
		{s.ApR2IKey, []string{"ap_r2i_traffic", "key_hex"}}, {s.ApR2IIV, []string{"ap_r2i_traffic", "iv_hex"}},
		{s.SID, []string{"sid_hex"}},
	} {
		m := ks
		for _, p := range c.path[:len(c.path)-1] {
			m = vObj(t, m, p)
		}
		eqHex(t, "key_schedule "+c.path[0], c.got, vStr(t, m, c.path[len(c.path)-1]))
	}
	if hex.EncodeToString(s.SID) != vStr(t, ks, "session_id") {
		t.Error("session_id")
	}
}

func r2Direction(t *testing.T, d string) byte {
	switch d {
	case "i2r":
		return 0x01
	case "r2i":
		return 0x02
	}
	t.Fatalf("direction %q", d)
	return 0
}

// r2VectorCodes are the session codes the records section may expect, besides accept.
var r2VectorCodes = []string{
	v2.A2AR2CodeWrongSession, v2.A2AR2CodeMalformedRecord, v2.A2AR2CodeBadSequence, v2.A2AR2CodeUnknownEpoch,
	v2.A2AR2CodeOutsideWindow, v2.A2AR2CodeReplayedRecord, v2.A2AR2CodeRecordAuthenticationFailed,
	v2.A2AR2CodeMalformedPlaintext, v2.A2AR2CodeProtocolViolation, v2.A2AR2CodeSessionClosed,
}

func TestA2AR2VectorsRecords(t *testing.T) {
	v := loadA2AR2Vectors(t)
	r := vObj(t, v, "records")
	sid := vHex(t, r, "sid_hex")
	apI2R, apR2I := vHex(t, r, "ap_i2r_hex"), vHex(t, r, "ap_r2i_hex")
	for i, c := range vArr(t, r, "positive") {
		key, iv := vHex(t, c, "key_hex"), vHex(t, c, "iv_hex")
		dir := r2Direction(t, vStr(t, c, "direction"))
		secret := apI2R
		if dir == 0x02 {
			secret = apR2I
		}
		eqBytes(t, "traffic key", v2.HKDFExpandLabelForTests(secret, "key", nil, 32), key)
		eqBytes(t, "traffic iv", v2.HKDFExpandLabelForTests(secret, "iv", nil, 12), iv)
		epoch, seq := uint32(vInt(t, c, "epoch")), uint64(vInt(t, c, "seq"))
		eqHex(t, "nonce", v2.RecordNonceForTests(iv, seq), vStr(t, c, "nonce_hex"))
		eqHex(t, "aad", v2.RecordAADForTests(sid, dir, epoch, seq), vStr(t, c, "aad_hex"))
		rec, err := v2.SealRecordForTests(key, iv, sid, dir, epoch, seq, []byte(vStr(t, c, "plaintext")))
		if err != nil {
			t.Fatal(err)
		}
		eqBytes(t, "record "+string(rune('0'+i)), rec, []byte(vStr(t, c, "record")))
	}
	neg := vObj(t, r, "negative")
	now := r2Start
	for _, sc := range vArr(t, neg, "scenarios") {
		t.Run(vStr(t, sc, "name"), func(t *testing.T) {
			s, err := v2.SessionFromSecretsForTests(false, sid, apI2R, apR2I, make([]byte, 32), now)
			if err != nil {
				t.Fatal(err)
			}
			for n, step := range vArr(t, sc, "steps") {
				want := vStr(t, step, "expected")
				if want == "accept" {
					want = ""
				} else if !slices.Contains(r2VectorCodes, want) {
					t.Fatalf("step %d: unknown expected code %q", n, want)
				}
				_, err := s.Receive([]byte(vStr(t, step, "record")))
				if r2Code(err) != want {
					t.Errorf("step %d (%s, %v): got %q, want %q (%s)", n, step["note"], step["expected"], r2Code(err), want, err)
				}
			}
		})
	}
}

// r2QueueRandom serves recorded randomness in order.
type r2QueueRandom struct{ seeds, eseeds, nonces [][]byte }

func pop(q *[][]byte, what string) ([]byte, error) {
	if len(*q) == 0 {
		return nil, errors.New("no more recorded " + what)
	}
	b := (*q)[0]
	*q = (*q)[1:]
	return bytes.Clone(b), nil
}

func (r *r2QueueRandom) XWingSeed() ([]byte, error) { return pop(&r.seeds, "X-Wing seeds") }
func (r *r2QueueRandom) EncapsulationSeed() ([]byte, error) {
	return pop(&r.eseeds, "encapsulation seeds")
}
func (r *r2QueueRandom) Nonce() ([]byte, error) { return pop(&r.nonces, "nonces") }

// r2VectorRevocation answers the vectors' snapshot: every subject not_revoked as of checkedAt, except revoked.
type r2VectorRevocation struct {
	checkedAt   string
	revoked     []string
	unavailable bool
	asked       []v2.RevocationSubjectSet
}

func (r *r2VectorRevocation) Source(s v2.RevocationSubjectSet) json.RawMessage {
	r.asked = append(r.asked, s)
	if r.unavailable {
		return nil
	}
	agents, keys := map[string]string{}, map[string]string{}
	for _, id := range s.AgentIDs {
		agents[id] = "not_revoked"
	}
	for _, id := range s.Kids {
		keys[id] = "not_revoked"
		if slices.Contains(r.revoked, id) {
			keys[id] = "revoked"
		}
	}
	raw, _ := json.Marshal(vmap{"checked_at": r.checkedAt, "agents": agents, "keys": keys})
	return raw
}

func r2VectorKey(t *testing.T, k vmap) v2.CompositeKeyInfo {
	t.Helper()
	seed := vHex(t, k, "seed_hex")
	info := v2.CompositeKeyInfo{Kid: vStr(t, k, "kid"), Alg: vStr(t, k, "alg"), PublicKeyB64: vStr(t, k, "public_key_b64")}
	switch info.Alg {
	case "ed25519":
		priv := ed25519.NewKeyFromSeed(seed)
		info.SecretKeyB64 = r2B64(priv)
		if r2B64(priv.Public().(ed25519.PublicKey)) != info.PublicKeyB64 {
			t.Fatalf("ed25519 key %s: the seed does not give the public key", info.Kid)
		}
	case "ml-dsa-65":
		var s [32]byte
		copy(s[:], seed)
		pk, sk := mldsa65.NewKeyFromSeed(&s)
		pkb, _ := pk.MarshalBinary()
		skb, _ := sk.MarshalBinary()
		info.SecretKeyB64 = r2B64(skb)
		if r2B64(pkb) != info.PublicKeyB64 {
			t.Fatalf("ml-dsa-65 key %s: the seed does not give the public key", info.Kid)
		}
	}
	return info
}

type r2VectorRun struct {
	t                  *testing.T
	v, h               vmap
	now                time.Time
	initiator, respond vmap
	trust              *v2.PrincipalTrustStore
	checkedAt          string
}

func newR2VectorRun(t *testing.T) *r2VectorRun {
	v := loadA2AR2Vectors(t)
	h := vObj(t, v, "handshake")
	now, err := time.Parse(time.RFC3339, vStr(t, h, "now"))
	if err != nil {
		t.Fatal(err)
	}
	raw, _ := json.Marshal(h["trust_set"])
	trust, err := v2.NewPrincipalTrustStore(raw)
	if err != nil {
		t.Fatal(err)
	}
	parties := vObj(t, h, "parties")
	return &r2VectorRun{t: t, v: v, h: h, now: now, initiator: vObj(t, parties, "initiator"), respond: vObj(t, parties, "responder"),
		trust: trust, checkedAt: vStr(t, vObj(t, h, "revocation"), "checked_at")}
}

func (r *r2VectorRun) local(p vmap) v2.A2AR2Local {
	t := r.t
	bundle, _ := json.Marshal(p["signed_bundle"])
	keys := vObj(t, p, "agent_keys")
	return v2.A2AR2Local{AgentID: vStr(t, p, "agent_id"), HumanID: vStr(t, p, "human_id"), SignedBundle: bundle,
		ClassicalKey: r2VectorKey(t, vObj(t, keys, "classical")), PQKey: r2VectorKey(t, vObj(t, keys, "pq"))}
}

func (r *r2VectorRun) policy(rev *r2VectorRevocation, trust *v2.PrincipalTrustStore) v2.A2AR2Policy {
	now := r.now
	return v2.A2AR2Policy{Trust: trust, Revocation: rev.Source, Now: func() time.Time { return now }}
}

func (r *r2VectorRun) initiatorConfig(rev *r2VectorRevocation, trust *v2.PrincipalTrustStore) v2.A2AR2InitiatorConfig {
	t := r.t
	ep := vObj(t, r.initiator, "expected_peer")
	caps, _ := stringsOf(r.initiator["requested_capabilities"])
	return v2.A2AR2InitiatorConfig{Registry: r2Registry(), Local: r.local(r.initiator),
		ExpectedPeer: v2.A2AR2Pair{HumanID: vStr(t, ep, "human_id"), AgentID: vStr(t, ep, "agent_id")},
		Policy:       r.policy(rev, trust), MinTier: vStr(t, r.initiator, "min_security_tier"), RequestedCapabilities: caps}
}

func (r *r2VectorRun) responderConfig(rev *r2VectorRevocation, trust *v2.PrincipalTrustStore) v2.A2AR2ResponderConfig {
	t := r.t
	return v2.A2AR2ResponderConfig{Registry: r2Registry(), Locals: map[string]v2.A2AR2Local{vStr(t, r.respond, "agent_id"): r.local(r.respond)},
		Policy: r.policy(rev, trust), MinTier: vStr(t, r.respond, "min_security_tier")}
}

func (r *r2VectorRun) initiatorRandom() *r2QueueRandom {
	t := r.t
	rnd := vObj(t, vObj(t, r.h, "randomness"), "initiator")
	rk := vObj(t, r.v, "rekey")
	return &r2QueueRandom{seeds: [][]byte{vHex(t, rnd, "xwing_seed_hex"), vHex(t, rk, "initiator_xwing_seed_hex")}, nonces: [][]byte{vHex(t, rnd, "nonce_bytes_hex")}}
}

func (r *r2VectorRun) responderRandom() *r2QueueRandom {
	t := r.t
	rnd := vObj(t, vObj(t, r.h, "randomness"), "responder")
	rk := vObj(t, r.v, "rekey")
	return &r2QueueRandom{eseeds: [][]byte{vHex(t, rnd, "eseed_hex"), vHex(t, rk, "responder_eseed_hex")}, nonces: [][]byte{vHex(t, rnd, "nonce_bytes_hex")}}
}

func (r *r2VectorRun) message(k string) []byte {
	return []byte(vStr(r.t, vObj(r.t, r.h, "messages"), k))
}

func stringsOf(v interface{}) ([]string, bool) {
	a, ok := v.([]interface{})
	if !ok {
		return nil, false
	}
	out := []string{}
	for _, x := range a {
		s, ok := x.(string)
		if !ok {
			return nil, false
		}
		out = append(out, s)
	}
	return out, true
}

func subjectsEqual(t *testing.T, what string, got v2.RevocationSubjectSet, want vmap) {
	t.Helper()
	agents, _ := stringsOf(want["agent_ids"])
	kids, _ := stringsOf(want["kids"])
	if !slices.Equal(got.AgentIDs, agents) || !slices.Equal(got.Kids, kids) {
		t.Errorf("%s revocation subjects %+v, want %v %v", what, got, agents, kids)
	}
}

// TestA2AR2VectorsHandshakeReplay replays the recorded run in both roles and its rekey, and compares every
// message this SDK produces with the recorded bytes.
func TestA2AR2VectorsHandshakeReplay(t *testing.T) {
	r := newR2VectorRun(t)
	h := r.h

	iRev := &r2VectorRevocation{checkedAt: r.checkedAt}
	rRev := &r2VectorRevocation{checkedAt: r.checkedAt}
	ini := mustInitiatorWith(t, r.initiatorConfig(iRev, r.trust), r.initiatorRandom())
	res := mustResponderWith(t, r.responderConfig(rRev, r.trust), r.responderRandom())

	hello, err := ini.Hello()
	if err != nil {
		t.Fatal(err)
	}
	eqBytes(t, "HELLO", hello, r.message("hello"))
	welcome, err := res.OnHello(r.message("hello"))
	if err != nil {
		t.Fatalf("the responder refuses the recorded HELLO: %v", err)
	}
	if !eqBytes(t, "WELCOME", welcome, r.message("welcome")) {
		if err := v2.ReplaceResponderWelcomeForTests(res, r.message("hello"), r.message("welcome"), vHex(t, vObj(t, vObj(t, h, "randomness"), "responder"), "eseed_hex")); err != nil {
			t.Fatalf("adopting the recorded WELCOME: %v", err)
		}
	}
	confirm, err := ini.OnWelcome(r.message("welcome"))
	if err != nil {
		t.Fatalf("the initiator refuses the recorded WELCOME: %v", err)
	}
	eqBytes(t, "CONFIRM", confirm, r.message("confirm"))
	rs, est, err := res.OnConfirm(r.message("confirm"))
	if err != nil {
		t.Fatalf("the responder refuses the recorded CONFIRM: %v", err)
	}
	eqBytes(t, "established record", est, r.message("established"))
	is, err := ini.OnEstablished(r.message("established"))
	if err != nil {
		t.Fatalf("the initiator refuses the recorded established record: %v", err)
	}

	_, ih := ini.TranscriptForTests()
	_, rh := res.TranscriptForTests()
	for k, want := range h["transcript_hashes_hex"].([]interface{}) {
		eqHex(t, "initiator TH", ih[k], want.(string))
		eqHex(t, "responder TH", rh[k], want.(string))
	}
	sessionID := vStr(t, h, "session_id")
	if is.SessionID() != sessionID || rs.SessionID() != sessionID {
		t.Errorf("session ids %s / %s, want %s", is.SessionID(), rs.SessionID(), sessionID)
	}
	out := vObj(t, h, "outcome")
	iSees, rSees := vObj(t, out, "initiator_sees"), vObj(t, out, "responder_sees")
	if is.Peer() != (v2.A2AR2Pair{HumanID: vStr(t, iSees, "human_id"), AgentID: vStr(t, iSees, "agent_id")}) ||
		rs.Peer() != (v2.A2AR2Pair{HumanID: vStr(t, rSees, "human_id"), AgentID: vStr(t, rSees, "agent_id")}) {
		t.Errorf("peers %+v / %+v", is.Peer(), rs.Peer())
	}
	caps, _ := stringsOf(out["accepted_capabilities"])
	if is.ResolvedSecurityTier() != vStr(t, out, "resolved_security_tier") || !slices.Equal(is.AcceptedCapabilities(), caps) {
		t.Errorf("tier %s, capabilities %v", is.ResolvedSecurityTier(), is.AcceptedCapabilities())
	}
	if exp, _ := time.Parse(time.RFC3339, vStr(t, out, "session_expires_at")); !is.ExpiresAt().Equal(exp) || !rs.ExpiresAt().Equal(exp) {
		t.Errorf("lifetime caps %v / %v, want %v", is.ExpiresAt(), rs.ExpiresAt(), exp)
	}
	rev := vObj(t, h, "revocation")
	subjectsEqual(t, "initiator", iRev.asked[0], vObj(t, rev, "initiator_subjects"))
	subjectsEqual(t, "responder", rRev.asked[0], vObj(t, rev, "responder_subjects"))
	secrets := vObj(t, h, "secrets")
	eqHex(t, "MS", v2.SessionMasterSecretForTests(is), vStr(t, secrets, "ms_hex"))
	eqHex(t, "MS at the responder", v2.SessionMasterSecretForTests(rs), vStr(t, secrets, "ms_hex"))

	// One data record each way.
	for _, rec := range vArr(t, h, "records_after") {
		from, to := is, rs
		if vStr(t, rec, "direction") == "r2i" {
			from, to = rs, is
		}
		body := vObj(t, rec, "body")
		sent, err := from.Send(body)
		if err != nil {
			t.Fatal(err)
		}
		eqBytes(t, "data record "+vStr(t, rec, "direction"), sent, []byte(vStr(t, rec, "record")))
		msg, err := to.Receive([]byte(vStr(t, rec, "record")))
		if err != nil {
			t.Fatalf("the recorded %s record: %v", vStr(t, rec, "direction"), err)
		}
		if !bytes.Equal(r2Canonical(t, msg.Body), r2Canonical(t, body)) {
			t.Errorf("body %v", msg.Body)
		}
	}

	// The rekey of this session, epoch 0 → 1.
	rk := vObj(t, r.v, "rekey")
	rekey, err := is.StartRekey()
	if err != nil {
		t.Fatal(err)
	}
	eqBytes(t, "rekey record", rekey, []byte(vStr(t, rk, "rekey_record")))
	msg, err := rs.Receive([]byte(vStr(t, rk, "rekey_record")))
	if err != nil {
		t.Fatalf("the recorded rekey: %v", err)
	}
	eqBytes(t, "rekey_response record", msg.Reply, []byte(vStr(t, rk, "rekey_response_record")))
	if _, err := is.Receive([]byte(vStr(t, rk, "rekey_response_record"))); err != nil {
		t.Fatalf("the recorded rekey_response: %v", err)
	}
	eqHex(t, "MS[1]", v2.SessionMasterSecretForTests(is), vStr(t, rk, "ms1_hex"))
	eqHex(t, "MS[1] at the responder", v2.SessionMasterSecretForTests(rs), vStr(t, rk, "ms1_hex"))
	for _, rec := range vArr(t, rk, "records_epoch1") {
		from, to := is, rs
		if vStr(t, rec, "direction") == "r2i" {
			from, to = rs, is
		}
		sent, err := from.Send(vObj(t, rec, "body"))
		if err != nil {
			t.Fatal(err)
		}
		eqBytes(t, "epoch-1 record "+vStr(t, rec, "direction"), sent, []byte(vStr(t, rec, "record")))
		if _, err := to.Receive([]byte(vStr(t, rec, "record"))); err != nil {
			t.Fatalf("the recorded epoch-1 %s record: %v", vStr(t, rec, "direction"), err)
		}
	}
	grace := vObj(t, rk, "grace")
	receiver := is
	if vStr(t, grace, "direction") == "i2r" {
		receiver = rs
	}
	if _, err := receiver.Receive([]byte(vStr(t, grace, "record"))); err != nil {
		t.Errorf("the epoch-0 record within the grace period: %v", err)
	}
}

func TestA2AR2VectorsRekeyDerivation(t *testing.T) {
	v := loadA2AR2Vectors(t)
	rk := vObj(t, v, "rekey")
	h := vObj(t, v, "handshake")
	sid, _ := hex.DecodeString(vStr(t, h, "session_id"))
	xw := vObj(t, rk, "initiator_xwing")
	pk, err := v2.XWingKeyFromSeedForTests(vHex(t, rk, "initiator_xwing_seed_hex"))
	if err != nil {
		t.Fatal(err)
	}
	eqBytes(t, "rekey X-Wing public key", pk, vB64(t, xw, "public_key_b64"))
	ss, _, err := v2.XWingEncapsulateForTests(pk, vHex(t, rk, "responder_eseed_hex"))
	if err != nil {
		t.Fatal(err)
	}
	eqHex(t, "rekey ss", ss, vStr(t, rk, "ss_hex"))
	thRk, ms1, apI2R, apR2I := v2.RekeyForTests(vHex(t, rk, "ms0_hex"), ss, sid, 1, []byte(vStr(t, rk, "rekey_plaintext")), []byte(vStr(t, rk, "rekey_response_plaintext")))
	eqHex(t, "TH_rk", thRk, vStr(t, rk, "th_rk_hex"))
	eqHex(t, "MS[1]", ms1, vStr(t, rk, "ms1_hex"))
	eqHex(t, "ap_i2r[1]", apI2R, vStr(t, rk, "ap_i2r1_hex"))
	eqHex(t, "ap_r2i[1]", apR2I, vStr(t, rk, "ap_r2i1_hex"))
	eqHex(t, "ap_i2r[1] key", v2.HKDFExpandLabelForTests(apI2R, "key", nil, 32), vStr(t, vObj(t, rk, "ap_i2r1_traffic"), "key_hex"))
	eqHex(t, "ap_r2i[1] iv", v2.HKDFExpandLabelForTests(apR2I, "iv", nil, 12), vStr(t, vObj(t, rk, "ap_r2i1_traffic"), "iv_hex"))
	emptySHA256, _ := hex.DecodeString("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
	eqHex(t, "derived salt", v2.HKDFExpandLabelForTests(vHex(t, rk, "ms0_hex"), "derived", emptySHA256, 32), vStr(t, rk, "derived_salt_hex"))

	fc := vObj(t, rk, "function_case")
	thRk, msNext, apI2R, apR2I := v2.RekeyForTests(vHex(t, fc, "ms_n_hex"), vHex(t, fc, "ss_hex"), vHex(t, fc, "sid_hex"), uint32(vInt(t, fc, "next_epoch")),
		[]byte(vStr(t, fc, "rekey_plaintext")), []byte(vStr(t, fc, "rekey_response_plaintext")))
	eqHex(t, "function_case TH_rk", thRk, vStr(t, fc, "th_rk_hex"))
	eqHex(t, "function_case derived salt", v2.HKDFExpandLabelForTests(vHex(t, fc, "ms_n_hex"), "derived", emptySHA256, 32), vStr(t, fc, "derived_salt_hex"))
	eqHex(t, "function_case MS[n+1]", msNext, vStr(t, fc, "ms_next_hex"))
	eqHex(t, "function_case ap_i2r", apI2R, vStr(t, fc, "ap_i2r_hex"))
	eqHex(t, "function_case ap_r2i", apR2I, vStr(t, fc, "ap_r2i_hex"))
}

func TestA2AR2VectorsHandshakeNegative(t *testing.T) {
	r := newR2VectorRun(t)
	for _, c := range vArr(t, r.v, "handshake_negative") {
		t.Run(vStr(t, c, "name"), func(t *testing.T) {
			r.t = t
			rev := &r2VectorRevocation{checkedAt: r.checkedAt}
			trust := r.trust
			var expected *v2.A2AR2Pair
			var allowed map[string][]string
			if o, ok := c["overrides"].(map[string]interface{}); ok {
				for k, val := range o {
					switch k {
					case "expected_peer":
						p := val.(map[string]interface{})
						expected = &v2.A2AR2Pair{HumanID: p["human_id"].(string), AgentID: p["agent_id"].(string)}
					case "trust_set":
						raw, _ := json.Marshal(val)
						store, err := v2.NewPrincipalTrustStore(raw)
						if err != nil {
							t.Fatal(err)
						}
						trust = store
					case "revoked_kids":
						rev.revoked, _ = stringsOf(val)
					case "revocation_checked_at":
						rev.checkedAt = val.(string)
					case "revocation":
						if val != nil {
							t.Fatalf("revocation override %v", val)
						}
						rev.unavailable = true
					case "allowed_agent_ids":
						allowed = map[string][]string{}
						for h, ids := range val.(map[string]interface{}) {
							allowed[h], _ = stringsOf(ids)
						}
					default:
						t.Fatalf("unknown override %s", k)
					}
				}
			}
			want := vStr(t, c, "expected_code")
			switch side, step := vStr(t, c, "side"), vStr(t, c, "step"); {
			case side == "initiator" && step == "welcome":
				ic := r.initiatorConfig(rev, trust)
				if expected != nil {
					ic.ExpectedPeer = *expected
				}
				ic.Policy.AllowedAgentIDs = allowed
				ini := mustInitiatorWith(t, ic, r.initiatorRandom())
				if _, err := ini.Hello(); err != nil {
					t.Fatal(err)
				}
				welcome := r.message("welcome")
				if s, ok := c["welcome"].(string); ok {
					welcome = []byte(s)
				}
				confirm, err := ini.OnWelcome(welcome)
				if r2Code(err) != want || confirm != nil {
					t.Errorf("got %q, want %q (%v)", r2Code(err), want, err)
				}
			case side == "responder" && step == "hello":
				res := mustResponderWith(t, r.responderConfig(rev, trust), r.responderRandom())
				reply, err := res.OnHello([]byte(vStr(t, c, "hello")))
				if r2Code(err) != want {
					t.Errorf("got %q, want %q (%v)", r2Code(err), want, err)
				}
				eqBytes(t, "reject", reply, []byte(vStr(t, c, "expected_reject")))
			case side == "responder" && step == "confirm":
				rc := r.responderConfig(rev, trust)
				rc.Policy.AllowedAgentIDs = allowed
				res := mustResponderWith(t, rc, r.responderRandom())
				welcome, err := res.OnHello(r.message("hello"))
				if err != nil {
					t.Fatal(err)
				}
				if !bytes.Equal(welcome, r.message("welcome")) {
					if err := v2.ReplaceResponderWelcomeForTests(res, r.message("hello"), r.message("welcome"), vHex(t, vObj(t, vObj(t, r.h, "randomness"), "responder"), "eseed_hex")); err != nil {
						t.Fatal(err)
					}
				}
				_, reply, err := res.OnConfirm([]byte(vStr(t, c, "confirm")))
				if r2Code(err) != want {
					t.Errorf("got %q, want %q (%v)", r2Code(err), want, err)
				}
				eqBytes(t, "reject", reply, []byte(vStr(t, c, "expected_reject")))
			default:
				t.Fatalf("case side %s step %s", side, step)
			}
		})
	}
}

func TestA2AR2VectorsHelloAccepted(t *testing.T) {
	r := newR2VectorRun(t)
	for _, c := range vArr(t, r.v, "hello_accepted") {
		res := mustResponderWith(t, r.responderConfig(&r2VectorRevocation{checkedAt: r.checkedAt}, r.trust), r.responderRandom())
		if _, err := res.OnHello([]byte(vStr(t, c, "hello"))); err != nil {
			t.Errorf("%s: %v", vStr(t, c, "name"), err)
			continue
		}
		_, hashes := res.TranscriptForTests()
		eqHex(t, vStr(t, c, "name")+" TH(1)", hashes[0], vStr(t, c, "th1_hex"))
	}
}
