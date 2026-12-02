package v2_test

// Fixture of the dcp-a2a/r2 tests: real signed V2 bundles (Ed25519 + ML-DSA-65 from fixed seeds), a trust set, a
// revocation source, a clock and reproducible randomness.

import (
	"bytes"
	"crypto/ed25519"
	"crypto/sha3"
	"encoding/base64"
	"encoding/json"
	"errors"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/cloudflare/circl/sign/mldsa/mldsa65"

	v2 "github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2/dcp/v2"
)

var r2Start = time.Date(2026, 12, 1, 10, 0, 0, 0, time.UTC)

func r2B64(b []byte) string { return base64.StdEncoding.EncodeToString(b) }

type r2Clock struct {
	mu sync.Mutex
	t  time.Time
}

func (c *r2Clock) Now() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.t
}

func (c *r2Clock) Advance(d time.Duration) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.t = c.t.Add(d)
}

var r2KeyCache sync.Map

// r2Ed25519 and r2MLDSA are deterministic keys from a one-byte seed label.
func r2Ed25519(label byte) v2.CompositeKeyInfo {
	if k, ok := r2KeyCache.Load([2]byte{'e', label}); ok {
		return k.(v2.CompositeKeyInfo)
	}
	priv := ed25519.NewKeyFromSeed(bytes.Repeat([]byte{label}, 32))
	pub := priv.Public().(ed25519.PublicKey)
	k := v2.CompositeKeyInfo{Kid: v2.DeriveKid("ed25519", pub), Alg: "ed25519", SecretKeyB64: r2B64(priv), PublicKeyB64: r2B64(pub)}
	r2KeyCache.Store([2]byte{'e', label}, k)
	return k
}

func r2MLDSA(label byte) v2.CompositeKeyInfo {
	if k, ok := r2KeyCache.Load([2]byte{'m', label}); ok {
		return k.(v2.CompositeKeyInfo)
	}
	var seed [32]byte
	copy(seed[:], bytes.Repeat([]byte{label}, 32))
	pk, sk := mldsa65.NewKeyFromSeed(&seed)
	pkb, _ := pk.MarshalBinary()
	skb, _ := sk.MarshalBinary()
	k := v2.CompositeKeyInfo{Kid: v2.DeriveKid("ml-dsa-65", pkb), Alg: "ml-dsa-65", SecretKeyB64: r2B64(skb), PublicKeyB64: r2B64(pkb)}
	r2KeyCache.Store([2]byte{'m', label}, k)
	return k
}

func r2KeyEntry(k v2.CompositeKeyInfo, createdAt string, expiresAt interface{}, status string) map[string]interface{} {
	return map[string]interface{}{"kid": k.Kid, "alg": k.Alg, "public_key_b64": k.PublicKeyB64, "created_at": createdAt, "expires_at": expiresAt, "status": status}
}

// r2Spec describes one agent and its bundle.
type r2Spec struct {
	humanID, agentID string
	label            byte // keys: principal label, label+1; artifact signing label+2; handshake label+3
	issued, expires  time.Time
	intendedVerifier string
	capabilities     []string
	// handshakeCreatedAt overrides the created_at of the handshake keys.
	handshakeCreatedAt string
}

type r2Agent struct {
	spec                     r2Spec
	principalEd, principalPQ v2.CompositeKeyInfo
	signingEd, signingPQ     v2.CompositeKeyInfo
	handshakeEd, handshakePQ v2.CompositeKeyInfo
	bundle                   []byte
	pair                     v2.A2AR2Pair
}

func (a *r2Agent) local() v2.A2AR2Local {
	return v2.A2AR2Local{AgentID: a.spec.agentID, HumanID: a.spec.humanID, SignedBundle: a.bundle, ClassicalKey: a.handshakeEd, PQKey: a.handshakePQ}
}

func r2Registry() *v2.AlgorithmRegistry { return admissionRegistry() }

// r2BuildAgent signs a V2 bundle that verifies in hybrid_required: the principal signs the RPR and the bundle,
// the agent's signing keys the passport, intent and policy decision; the passport also lists the two handshake
// keys.
func r2BuildAgent(t *testing.T, s r2Spec) *r2Agent {
	t.Helper()
	reg := r2Registry()
	a := &r2Agent{
		spec:        s,
		principalEd: r2Ed25519(s.label), principalPQ: r2MLDSA(s.label + 1),
		signingEd: r2Ed25519(s.label + 2), signingPQ: r2MLDSA(s.label + 2),
		handshakeEd: r2Ed25519(s.label + 3), handshakePQ: r2MLDSA(s.label + 3),
		pair: v2.A2AR2Pair{HumanID: s.humanID, AgentID: s.agentID},
	}
	nonce := bytes.Repeat([]byte{s.label}, 32)
	sessionNonce := ""
	for _, b := range nonce {
		sessionNonce += string("0123456789abcdef"[b>>4]) + string("0123456789abcdef"[b&15])
	}
	created := "2026-10-01T00:00:00Z"
	hsCreated := created
	if s.handshakeCreatedAt != "" {
		hsCreated = s.handshakeCreatedAt
	}
	caps := s.capabilities
	if caps == nil {
		caps = []string{"api_call"}
	}
	rpr := map[string]interface{}{
		"dcp_version": "2.0", "human_id": s.humanID, "session_nonce": sessionNonce, "legal_name": "Test Principal",
		"entity_type": "organization", "jurisdiction": "US-CA", "liability_mode": "owner_responsible", "override_rights": true,
		"issued_at": created, "expires_at": nil, "contact": nil,
		"binding_keys": []interface{}{r2KeyEntry(a.principalEd, created, nil, "active"), r2KeyEntry(a.principalPQ, created, nil, "active")},
	}
	passport := map[string]interface{}{
		"dcp_version": "2.0", "agent_id": s.agentID, "session_nonce": sessionNonce,
		"keys": []interface{}{
			r2KeyEntry(a.signingEd, created, "2099-12-31T23:59:59Z", "active"), r2KeyEntry(a.signingPQ, created, "2099-12-31T23:59:59Z", "active"),
			r2KeyEntry(a.handshakeEd, hsCreated, "2099-12-31T23:59:59Z", "active"), r2KeyEntry(a.handshakePQ, hsCreated, "2099-12-31T23:59:59Z", "active"),
		},
		"principal_binding_reference": s.humanID, "capabilities": toAny(caps), "risk_tier": "medium", "created_at": created, "status": "active",
	}
	ts := func(d time.Duration) string { return s.issued.Add(d).UTC().Format("2006-01-02T15:04:05.000Z") }
	intentID := "intent:" + s.agentID
	intent := map[string]interface{}{
		"dcp_version": "2.0", "intent_id": intentID, "session_nonce": sessionNonce, "agent_id": s.agentID, "human_id": s.humanID,
		"timestamp": ts(time.Second), "action_type": "api_call", "target": map[string]interface{}{"channel": "api", "domain": "api.example.com"},
		"data_classes": []interface{}{"none"}, "estimated_impact": "low", "requires_consent": false,
	}
	policy := map[string]interface{}{
		"dcp_version": "2.0", "intent_id": intentID, "session_nonce": sessionNonce, "decision": "approve", "risk_score": 100,
		"reasons": []interface{}{"Routine API call"}, "required_confirmation": nil,
		"applied_policy_hash": "sha256:" + hexOf(bytes.Repeat([]byte{0xe5}, 32)), "timestamp": ts(2 * time.Second),
	}
	sign := func(ctx string, payload interface{}, ed, pq v2.CompositeKeyInfo) v2.SignedPayload {
		sp, err := v2.SignPayload(reg, ctx, payload, ed, &pq)
		if err != nil {
			t.Fatal(err)
		}
		return sp
	}
	signedIntent := sign(v2.CtxIntent, intent, a.signingEd, a.signingPQ)
	tool := "http"
	audit := v2.AuditEventV2{
		DCPVersion: "2.0", AuditID: "audit:" + s.agentID, SessionNonce: sessionNonce, PrevHash: "GENESIS", HashAlg: "sha256",
		Timestamp: ts(3 * time.Second), AgentID: s.agentID, HumanID: s.humanID, IntentID: intentID,
		IntentHash: signedIntent.PayloadHash, PolicyDecision: "approved", Outcome: "api_called",
		Evidence: v2.AuditEvidenceV2{Tool: &tool},
	}
	bundle, err := v2.BuildBundleV2(v2.BundleBuildInput{
		RPR:          sign(v2.CtxResponsiblePrincipal, rpr, a.principalEd, a.principalPQ),
		Passport:     sign(v2.CtxAgentPassport, passport, a.signingEd, a.signingPQ),
		Intent:       signedIntent,
		Policy:       sign(v2.CtxPolicyDecision, policy, a.signingEd, a.signingPQ),
		AuditEntries: []v2.AuditEventV2{audit},
		SessionNonce: sessionNonce,
	})
	if err != nil {
		t.Fatal(err)
	}
	bundle.Manifest.SessionIssuedAt = s.issued.UTC().Format("2006-01-02T15:04:05.000Z")
	bundle.Manifest.SessionExpiresAt = s.expires.UTC().Format("2006-01-02T15:04:05.000Z")
	bundle.Manifest.IntendedVerifier = s.intendedVerifier
	signed, err := v2.SignBundleV2(reg, bundle, a.principalEd, &a.principalPQ)
	if err != nil {
		t.Fatal(err)
	}
	if a.bundle, err = json.Marshal(signed); err != nil {
		t.Fatal(err)
	}
	return a
}

func toAny(list []string) []interface{} {
	out := make([]interface{}, len(list))
	for i, s := range list {
		out[i] = s
	}
	return out
}

func hexOf(b []byte) string {
	const digits = "0123456789abcdef"
	out := make([]byte, 0, 2*len(b))
	for _, c := range b {
		out = append(out, digits[c>>4], digits[c&15])
	}
	return string(out)
}

func r2TrustStore(t *testing.T, agents ...*r2Agent) *v2.PrincipalTrustStore {
	t.Helper()
	var principals []interface{}
	for _, a := range agents {
		principals = append(principals, map[string]interface{}{
			"human_id": a.spec.humanID,
			"keys": []interface{}{
				map[string]interface{}{"kid": a.principalEd.Kid, "alg": "ed25519", "public_key_b64": a.principalEd.PublicKeyB64, "status": "active"},
				map[string]interface{}{"kid": a.principalPQ.Kid, "alg": "ml-dsa-65", "public_key_b64": a.principalPQ.PublicKeyB64, "status": "active"},
			},
		})
	}
	if principals == nil {
		principals = []interface{}{}
	}
	raw, _ := json.Marshal(map[string]interface{}{"trust_set_version": "a2a-r2-test", "principals": principals})
	store, err := v2.NewPrincipalTrustStore(raw)
	if err != nil {
		t.Fatal(err)
	}
	return store
}

// r2Revocation is a revocation source: every subject not_revoked unless listed in revoked; checked 10 s ago.
type r2Revocation struct {
	mu          sync.Mutex
	clock       *r2Clock
	revoked     map[string]bool
	unavailable bool
	age         time.Duration
	asked       []v2.RevocationSubjectSet
}

func (r *r2Revocation) Source(subjects v2.RevocationSubjectSet) json.RawMessage {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.asked = append(r.asked, subjects)
	if r.unavailable {
		return nil
	}
	status := func(id string) string {
		if r.revoked[id] {
			return "revoked"
		}
		return "not_revoked"
	}
	agents, keys := map[string]string{}, map[string]string{}
	for _, id := range subjects.AgentIDs {
		agents[id] = status(id)
	}
	for _, id := range subjects.Kids {
		keys[id] = status(id)
	}
	age := r.age
	if age == 0 {
		age = 10 * time.Second
	}
	raw, _ := json.Marshal(map[string]interface{}{"checked_at": r.clock.Now().Add(-age).Format(time.RFC3339Nano), "agents": agents, "keys": keys})
	return raw
}

func (r *r2Revocation) Revoke(id string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.revoked == nil {
		r.revoked = map[string]bool{}
	}
	r.revoked[id] = true
}

// r2Random is reproducible randomness: a SHAKE256 stream per label.
type r2Random struct{ s *sha3.SHAKE }

func newR2Random(label string) *r2Random {
	s := sha3.NewSHAKE256()
	s.Write([]byte(label))
	return &r2Random{s: s}
}

func (r *r2Random) read(n int) ([]byte, error) {
	b := make([]byte, n)
	r.s.Read(b)
	return b, nil
}

func (r *r2Random) XWingSeed() ([]byte, error)         { return r.read(32) }
func (r *r2Random) EncapsulationSeed() ([]byte, error) { return r.read(64) }
func (r *r2Random) Nonce() ([]byte, error)             { return r.read(32) }

// r2Fixture is an initiator agent (alice, principal globex) and a responder agent (bob, principal acme) that trust
// each other's principals.
type r2Fixture struct {
	clock                *r2Clock
	alice, bob           *r2Agent
	aliceRev, bobRev     *r2Revocation
	aliceTrust, bobTrust *v2.PrincipalTrustStore
}

var (
	r2AgentsOnce  sync.Once
	r2AliceShared *r2Agent
	r2BobShared   *r2Agent
)

func aliceSpec() r2Spec {
	return r2Spec{humanID: "human:globex", agentID: "agent:globex-sales-002", label: 0x10,
		issued: r2Start.Add(-time.Minute), expires: r2Start.Add(time.Hour), capabilities: []string{"api_call", "payments"}}
}

func bobSpec() r2Spec {
	return r2Spec{humanID: "human:acme", agentID: "agent:acme-purchasing-001", label: 0x20,
		issued: r2Start.Add(-time.Minute), expires: r2Start.Add(time.Hour), capabilities: []string{"api_call"}}
}

func newR2Fixture(t *testing.T) *r2Fixture {
	t.Helper()
	r2AgentsOnce.Do(func() {
		r2AliceShared = r2BuildAgent(t, aliceSpec())
		r2BobShared = r2BuildAgent(t, bobSpec())
	})
	clock := &r2Clock{t: r2Start}
	f := &r2Fixture{clock: clock, alice: r2AliceShared, bob: r2BobShared,
		aliceRev: &r2Revocation{clock: clock}, bobRev: &r2Revocation{clock: clock}}
	f.aliceTrust = r2TrustStore(t, f.alice, f.bob)
	f.bobTrust = f.aliceTrust
	return f
}

func (f *r2Fixture) policy(trust *v2.PrincipalTrustStore, rev *r2Revocation) v2.A2AR2Policy {
	return v2.A2AR2Policy{Trust: trust, Revocation: rev.Source, Now: f.clock.Now}
}

func (f *r2Fixture) initiatorConfig() v2.A2AR2InitiatorConfig {
	return v2.A2AR2InitiatorConfig{
		Registry: r2Registry(), Local: f.alice.local(), ExpectedPeer: f.bob.pair,
		Policy: f.policy(f.aliceTrust, f.aliceRev), MinTier: "standard",
		RequestedCapabilities: []string{"payments", "negotiate", "api_call"},
	}
}

func (f *r2Fixture) responderConfig() v2.A2AR2ResponderConfig {
	return v2.A2AR2ResponderConfig{
		Registry: r2Registry(), Locals: map[string]v2.A2AR2Local{f.bob.spec.agentID: f.bob.local()},
		Policy: f.policy(f.bobTrust, f.bobRev), MinTier: "elevated",
	}
}

// mustInitiator and mustResponder use reproducible randomness through the test-only hook.
func mustInitiator(t *testing.T, c v2.A2AR2InitiatorConfig) *v2.A2AR2Initiator {
	t.Helper()
	return mustInitiatorWith(t, c, newR2Random("initiator"))
}

func mustInitiatorWith(t *testing.T, c v2.A2AR2InitiatorConfig, random v2.A2AR2RandomForTests) *v2.A2AR2Initiator {
	t.Helper()
	i, err := v2.NewA2AR2Initiator(c)
	if err != nil {
		t.Fatal(err)
	}
	v2.SetInitiatorRandomForTests(i, random)
	return i
}

func mustResponder(t *testing.T, c v2.A2AR2ResponderConfig) *v2.A2AR2Responder {
	t.Helper()
	return mustResponderWith(t, c, newR2Random("responder"))
}

func mustResponderWith(t *testing.T, c v2.A2AR2ResponderConfig, random v2.A2AR2RandomForTests) *v2.A2AR2Responder {
	t.Helper()
	r, err := v2.NewA2AR2Responder(c)
	if err != nil {
		t.Fatal(err)
	}
	v2.SetResponderRandomForTests(r, random)
	return r
}

// r2Run is one handshake's messages and sessions.
type r2Run struct {
	ini                          *v2.A2AR2Initiator
	res                          *v2.A2AR2Responder
	hello, welcome, confirm, est []byte
	is, rs                       *v2.A2AR2Session
}

// r2Handshake runs a complete handshake and fails the test on any error.
func r2Handshake(t *testing.T, ic v2.A2AR2InitiatorConfig, rc v2.A2AR2ResponderConfig) *r2Run {
	t.Helper()
	run := &r2Run{ini: mustInitiator(t, ic), res: mustResponder(t, rc)}
	var err error
	if run.hello, err = run.ini.Hello(); err != nil {
		t.Fatalf("hello: %v", err)
	}
	if run.welcome, err = run.res.OnHello(run.hello); err != nil {
		t.Fatalf("OnHello: %v", err)
	}
	if run.confirm, err = run.ini.OnWelcome(run.welcome); err != nil {
		t.Fatalf("OnWelcome: %v", err)
	}
	if run.rs, run.est, err = run.res.OnConfirm(run.confirm); err != nil {
		t.Fatalf("OnConfirm: %v", err)
	}
	if run.is, err = run.ini.OnEstablished(run.est); err != nil {
		t.Fatalf("OnEstablished: %v", err)
	}
	return run
}

func r2Code(err error) string {
	var e *v2.A2AR2Error
	if errors.As(err, &e) {
		return e.Code
	}
	if err == nil {
		return ""
	}
	return "untyped: " + err.Error()
}

func r2Remote(err error) bool {
	var e *v2.A2AR2Error
	return errors.As(err, &e) && e.Remote
}

// r2Decode decodes JSON into maps with float64 numbers (what the SDK canonicalizes).
func r2Decode(t *testing.T, data []byte) map[string]interface{} {
	t.Helper()
	var m map[string]interface{}
	if err := json.Unmarshal(data, &m); err != nil {
		t.Fatal(err)
	}
	return m
}

func r2Canonical(t *testing.T, v interface{}) []byte {
	t.Helper()
	s, err := v2.CanonicalizeV2(v)
	if err != nil {
		t.Fatal(err)
	}
	return []byte(s)
}

func sortedCopy(list []string) []string {
	out := slices.Clone(list)
	slices.Sort(out)
	return out
}
