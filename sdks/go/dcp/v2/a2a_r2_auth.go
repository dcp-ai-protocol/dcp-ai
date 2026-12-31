package v2

// Peer authentication of dcp-a2a/r2 (docs/proposals/a2a-handshake-r2 § 7.5, § 8.1; implementation contract § 7):
// the handshake signature and the seven checks, in the contract's order. Rules 1, 2, 6 and 7 fail with
// admission_failed, rules 3, 4 and 5 with authentication_failed.

import (
	"bytes"
	"crypto/hmac"
	"encoding/hex"
	"encoding/json"
	"slices"
	"sort"
	"time"
)

// A2AR2Pair is an authenticated identity: the principal's human_id and the agent's agent_id.
type A2AR2Pair struct {
	HumanID string `json:"human_id"`
	AgentID string `json:"agent_id"`
}

// A2AR2Policy is the local policy that authenticates a peer (implementation contract § 8).
type A2AR2Policy struct {
	// Trust is the local trust set (NewPrincipalTrustStore). Required.
	Trust *PrincipalTrustStore
	// Revocation returns a revocation snapshot (schemas/v2/revocation_snapshot.schema.json) covering the
	// subjects, or nil when the source cannot answer (which fails). Required.
	Revocation func(subjects RevocationSubjectSet) json.RawMessage
	// The numeric limits are literal (implementation contract § 13.6): nil takes the default, zero means zero
	// (the strictest value) and a negative value is a configuration error. new(300) sets one.
	//
	// MaxRevocationAgeSeconds is the oldest snapshot accepted, from its checked_at, at the handshake and during
	// the session. nil: 300.
	MaxRevocationAgeSeconds *int
	// MaxBundleLifetimeSeconds bounds session_expires_at − session_issued_at of a peer bundle. nil: 86400.
	MaxBundleLifetimeSeconds *int
	// ClockSkewSeconds is the tolerance for timestamps in the future, at most 30. nil: 30.
	ClockSkewSeconds *int
	// MaxSessionSeconds additionally caps a session's lifetime from its establishment. nil: no extra cap.
	MaxSessionSeconds *int
	// AllowedAgentIDs lists, per human_id, the agent ids that principal may use. A principal without an entry
	// may use any.
	AllowedAgentIDs map[string][]string
	// Now is the clock. nil: time.Now.
	Now func() time.Time
}

// a2aR2Config is a validated policy with its defaults applied.
type a2aR2Config struct {
	registry          *AlgorithmRegistry
	trust             *PrincipalTrustStore
	revocation        func(RevocationSubjectSet) json.RawMessage
	maxRevocationAge  time.Duration
	maxBundleLifetime time.Duration
	skew              time.Duration
	maxSession        time.Duration
	hasMaxSession     bool
	allowed           map[string][]string
	now               func() time.Time
}

func newA2AR2Config(registry *AlgorithmRegistry, p A2AR2Policy) (*a2aR2Config, error) {
	switch {
	case registry == nil:
		return nil, a2aR2Err(A2AR2CodeInvalidArgument, "a registry is required")
	case !registry.HasSigner("ed25519") || !registry.HasSigner("ml-dsa-65"):
		return nil, a2aR2Err(A2AR2CodeInvalidArgument, "the registry must provide ed25519 and ml-dsa-65")
	case p.Trust == nil || !p.Trust.loaded:
		return nil, a2aR2Err(A2AR2CodeInvalidArgument, "a trust store loaded with NewPrincipalTrustStore is required")
	case p.Revocation == nil:
		return nil, a2aR2Err(A2AR2CodeInvalidArgument, "a revocation source is required")
	}
	var bad error
	seconds := func(v *int, d, max int, name string) time.Duration {
		n := d
		if v != nil {
			n = *v
		}
		if bad == nil && (n < 0 || n > max) {
			bad = a2aR2Err(A2AR2CodeInvalidArgument, "%s must be from 0 to %d", name, max)
		}
		return time.Duration(n) * time.Second
	}
	const maxSeconds = 100 * 365 * 24 * 3600
	maxRevocationAge := seconds(p.MaxRevocationAgeSeconds, A2AR2DefaultMaxRevocationAgeSeconds, maxSeconds, "MaxRevocationAgeSeconds")
	maxBundleLifetime := seconds(p.MaxBundleLifetimeSeconds, A2AR2DefaultMaxBundleLifetimeSeconds, maxSeconds, "MaxBundleLifetimeSeconds")
	skew := seconds(p.ClockSkewSeconds, A2AR2DefaultClockSkewSeconds, A2AR2DefaultClockSkewSeconds, "ClockSkewSeconds")
	maxSession := seconds(p.MaxSessionSeconds, 0, maxSeconds, "MaxSessionSeconds")
	if bad != nil {
		return nil, bad
	}
	allowed := make(map[string][]string, len(p.AllowedAgentIDs))
	for h, ids := range p.AllowedAgentIDs {
		allowed[h] = slices.Clone(ids)
	}
	now := p.Now
	if now == nil {
		now = time.Now
	}
	return &a2aR2Config{
		registry:          registry,
		trust:             p.Trust,
		revocation:        p.Revocation,
		maxRevocationAge:  maxRevocationAge,
		maxBundleLifetime: maxBundleLifetime,
		skew:              skew,
		maxSession:        maxSession,
		hasMaxSession:     p.MaxSessionSeconds != nil,
		allowed:           allowed,
		now:               now,
	}, nil
}

// instant is the clock at millisecond precision, as every time check of the SDK.
func (c *a2aR2Config) instant() time.Time {
	return truncateToMillis(c.now().Round(0)).UTC()
}

// a2aR2VerifierPolicy is rule 1's policy: the default policy with hybrid_required everywhere and no V1 bundles.
func a2aR2VerifierPolicy() VerifierPolicy {
	p := DefaultVerifierPolicy()
	p.DefaultMode = "hybrid_required"
	p.RiskOverrides = map[string]string{"low": "hybrid_required", "medium": "hybrid_required", "high": "hybrid_required"}
	p.AllowV1Bundles = false
	return p
}

// a2aR2SignaturePayload is the signed statement of § 7.5, rebuilt by the verifier.
func a2aR2SignaturePayload(role string, pair A2AR2Pair, th []byte, classicalKid, pqKid string) map[string]interface{} {
	return map[string]interface{}{
		"type":            "a2a_handshake_signature",
		"protocol":        A2AR2Protocol,
		"role":            role,
		"human_id":        pair.HumanID,
		"agent_id":        pair.AgentID,
		"transcript_hash": hex.EncodeToString(th),
		"classical_kid":   classicalKid,
		"pq_kid":          pqKid,
	}
}

// a2aR2Sign is the composite signature over "DCP-AI.v2.A2AHandshake" ∥ 0x00 ∥ C(payload), as auth.
func a2aR2Sign(registry *AlgorithmRegistry, local *a2aR2LocalIdentity, role string, th []byte) (map[string]interface{}, error) {
	payload := a2aR2SignaturePayload(role, local.pair, th, local.classical.Kid, local.pq.Kid)
	canonical, err := a2aR2Canonical(payload)
	if err != nil {
		return nil, err
	}
	cs, err := CompositeSign(registry, CtxA2AHandshake, canonical, local.classical, local.pq)
	if err != nil {
		return nil, err
	}
	return map[string]interface{}{
		"classical": map[string]interface{}{"alg": cs.Classical.Alg, "kid": cs.Classical.Kid, "sig_b64": cs.Classical.SigB64},
		"pq":        map[string]interface{}{"alg": cs.PQ.Alg, "kid": cs.PQ.Kid, "sig_b64": cs.PQ.SigB64},
		"binding":   cs.Binding,
	}, nil
}

// a2aR2AuthComponent reads one component of auth: {alg, kid, sig_b64} with the given alg and canonical base64.
func a2aR2AuthComponent(v interface{}, alg string) (SignatureEntry, bool) {
	m, ok := v.(map[string]interface{})
	if !ok || membersCheck(m, []string{"alg", "kid", "sig_b64"}, nil) != "" || m["alg"] != alg {
		return SignatureEntry{}, false
	}
	kid, _ := m["kid"].(string)
	sig, _ := m["sig_b64"].(string)
	if kid == "" {
		return SignatureEntry{}, false
	}
	if _, ok := canonicalB64Bytes(sig); !ok {
		return SignatureEntry{}, false
	}
	return SignatureEntry{Alg: alg, Kid: kid, SigB64: sig}, true
}

// a2aR2Peer is what authentication established about the peer.
type a2aR2Peer struct {
	pair         A2AR2Pair
	subjects     RevocationSubjectSet
	expiresAt    time.Time // the earliest of the bundle's session_expires_at and the handshake keys' expiry
	capabilities []string  // the passport's capabilities
	checkedAt    time.Time // checked_at of the revocation snapshot that cleared it
}

// a2aR2AuthInput is one peer authentication.
type a2aR2AuthInput struct {
	identity     map[string]interface{}
	auth         map[string]interface{}
	role         string // the peer's role: "responder" or "initiator"
	signatureTH  []byte // TH(3) or TH(7)
	finishedOK   func() bool
	localAgentID string
	expected     *A2AR2Pair           // the initiator's expected pair; nil at the responder
	accept       func(A2AR2Pair) bool // the responder's acceptance; nil at the initiator
}

// authenticate runs rules 1–7 of the implementation contract § 7 at now, after the structure of auth, then the
// caller's acceptance of the authenticated pair (§ 13.1).
func (c *a2aR2Config) authenticate(in a2aR2AuthInput, now time.Time) (*a2aR2Peer, *A2AR2Error) {
	// The structure of auth, before any rule: a malformed auth is authentication_failed whoever sent it.
	if membersCheck(in.auth, []string{"classical", "pq", "binding"}, nil) != "" || in.auth["binding"] != "pq_over_classical" {
		return nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "auth is not a pq_over_classical composite signature")
	}
	classical, okC := a2aR2AuthComponent(in.auth["classical"], "ed25519")
	pq, okP := a2aR2AuthComponent(in.auth["pq"], "ml-dsa-65")
	if !okC || !okP {
		return nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "auth components are not ed25519 and ml-dsa-65")
	}

	// Rule 1: the bundle verifies in hybrid_required.
	bundleJSON, err := a2aR2Canonical(in.identity["bundle"])
	if err != nil {
		return nil, a2aR2Err(A2AR2CodeAdmissionFailed, "identity.bundle cannot be canonicalized")
	}
	v := VerifySignedBundleV2At(c.registry, bundleJSON, a2aR2VerifierPolicy(), now)
	if !v.Verified || v.VerificationMode != "hybrid_required" {
		return nil, a2aR2Err(A2AR2CodeAdmissionFailed, "the peer bundle does not verify in hybrid_required: %v", v.Errors[:min(len(v.Errors), 3)])
	}

	// Rule 2: the principal is trusted.
	admission, err := EvaluateAdmissionV2(bundleJSON, v, AdmissionOptions{Trust: c.trust, Now: now})
	if err != nil || admission.PrincipalTrust != "trusted" {
		return nil, a2aR2Err(A2AR2CodeAdmissionFailed, "the peer's principal is not trusted")
	}

	// Rule 3: the pair.
	sb := decodeSignedBundle(bundleJSON)
	bundle, _ := sb["bundle"].(map[string]interface{})
	humanID, _ := artifactPayload(bundle, "responsible_principal_record")["human_id"].(string)
	agentID, _ := artifactPayload(bundle, "agent_passport")["agent_id"].(string)
	if humanID == "" || agentID == "" || in.identity["agent_id"] != agentID {
		return nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "identity.agent_id is not the passport's agent_id")
	}
	pair := A2AR2Pair{HumanID: humanID, AgentID: agentID}
	if in.expected != nil && pair != *in.expected {
		return nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "the peer is not the expected pair")
	}
	if ids, listed := c.allowed[humanID]; listed && !slices.Contains(ids, agentID) {
		return nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "the principal may not use this agent id")
	}

	// Rule 4: auth names two active passport keys of the signature suite.
	passportKeys := payloadKeys(bundle, "agent_passport", "keys")
	expiresAt := time.Time{}
	keyPKs := map[string]string{}
	for _, comp := range []SignatureEntry{classical, pq} {
		key := findKeyByKid(passportKeys, comp.Kid)
		if key == nil {
			return nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "auth kid %s is not a key of the passport", comp.Kid)
		}
		if bad := usedKeyError(key, comp.Kid, comp.Alg, "auth"); bad != "" {
			return nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "%s", bad)
		}
		if key["status"] != "active" {
			return nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "auth key %s is not active", comp.Kid)
		}
		created, ok := parseRFC3339(key["created_at"])
		if !ok || created.After(now.Add(c.skew)) {
			return nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "auth key %s is not valid yet", comp.Kid)
		}
		if raw, present := key["expires_at"]; present && raw != nil {
			expires, ok := parseRFC3339(raw)
			if !ok || !expires.After(now) {
				return nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "auth key %s has expired", comp.Kid)
			}
			if expiresAt.IsZero() || expires.Before(expiresAt) {
				expiresAt = expires
			}
		}
		keyPKs[comp.Kid], _ = key["public_key_b64"].(string)
	}

	// Rule 5: the composite signature and Finished.
	payload, err := a2aR2Canonical(a2aR2SignaturePayload(in.role, pair, in.signatureTH, classical.Kid, pq.Kid))
	if err != nil {
		return nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "the signed payload cannot be canonicalized")
	}
	cs := &CompositeSignature{Classical: classical, PQ: &pq, Binding: "pq_over_classical"}
	cvr, err := CompositeVerify(c.registry, CtxA2AHandshake, payload, cs, keyPKs[classical.Kid], keyPKs[pq.Kid])
	if err != nil || !cvr.Valid || !cvr.ClassicalValid || !cvr.PQValid {
		return nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "the handshake signature does not verify")
	}
	if !in.finishedOK() {
		return nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "Finished does not verify")
	}

	// Rule 6: the signed session window and audience.
	manifest, _ := bundle["manifest"].(map[string]interface{})
	issued, okI := parseRFC3339(manifest["session_issued_at"])
	expires, okE := parseRFC3339(manifest["session_expires_at"])
	switch {
	case !okI || !okE:
		return nil, a2aR2Err(A2AR2CodeAdmissionFailed, "the bundle has no valid session_issued_at and session_expires_at")
	case issued.After(now.Add(c.skew)):
		return nil, a2aR2Err(A2AR2CodeAdmissionFailed, "the bundle's session has not started")
	case !expires.After(now):
		return nil, a2aR2Err(A2AR2CodeAdmissionFailed, "the bundle's session has expired")
	case expires.UnixMilli()-issued.UnixMilli() > c.maxBundleLifetime.Milliseconds():
		return nil, a2aR2Err(A2AR2CodeAdmissionFailed, "the bundle's session is longer than %d s", int64(c.maxBundleLifetime/time.Second))
	}
	if audience, present := manifest["intended_verifier"]; present && audience != nil && audience != in.localAgentID {
		return nil, a2aR2Err(A2AR2CodeAdmissionFailed, "the bundle is intended for another verifier")
	}
	if expiresAt.IsZero() || expires.Before(expiresAt) {
		expiresAt = expires
	}

	// Rule 7: revocation of the agent, every verified signer key and the two handshake keys.
	subjects := revocationSubjectsOf(sb, v)
	for _, kid := range []string{classical.Kid, pq.Kid} {
		if !slices.Contains(subjects.Kids, kid) {
			subjects.Kids = append(subjects.Kids, kid)
		}
	}
	sort.Strings(subjects.Kids)
	snapshot, bad := c.askRevocation(subjects)
	var checkedAt time.Time
	if bad == "" {
		checkedAt, bad = c.judgeRevocation(snapshot, subjects, now)
	}
	if bad != "" {
		return nil, a2aR2Err(A2AR2CodeAdmissionFailed, "%s", bad)
	}

	// The caller's acceptance, only once the pair is authenticated (§ 13.1).
	if in.accept != nil && !in.accept(pair) {
		return nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "the local policy does not accept this pair")
	}

	capabilities, _ := stringArray(artifactPayload(bundle, "agent_passport")["capabilities"])
	return &a2aR2Peer{pair: pair, subjects: subjects, expiresAt: expiresAt, capabilities: capabilities, checkedAt: checkedAt}, nil
}

// askRevocation asks the revocation source about subjects. The string says why there is no answer ("" when there
// is one): the source panicked or returned nothing.
func (c *a2aR2Config) askRevocation(subjects RevocationSubjectSet) (json.RawMessage, string) {
	query := RevocationSubjectSet{AgentIDs: slices.Clone(subjects.AgentIDs), Kids: slices.Clone(subjects.Kids)}
	raw, panicked := func() (raw json.RawMessage, panicked bool) {
		defer func() {
			if recover() != nil {
				raw, panicked = nil, true
			}
		}()
		return c.revocation(query), false
	}()
	if panicked {
		return nil, "the revocation source failed"
	}
	if trimmed := bytes.TrimSpace(raw); len(trimmed) == 0 || string(trimmed) == "null" {
		return nil, "no revocation status could be obtained"
	}
	return raw, ""
}

// judgeRevocation says why the source's answer does not clear subjects ("" when it does): a malformed or future
// snapshot, one older than the maximum age, or a subject not not_revoked. It also returns the snapshot's
// checked_at, from which the session measures the age of its last successful check.
func (c *a2aR2Config) judgeRevocation(raw json.RawMessage, subjects RevocationSubjectSet, now time.Time) (time.Time, string) {
	snapshot, ok := parseRevocationSnapshot(raw)
	switch {
	case !ok:
		return time.Time{}, "the revocation snapshot is malformed"
	case snapshot.checkedAt.After(now.Add(c.skew)):
		return time.Time{}, "the revocation snapshot is dated in the future"
	case now.UnixMilli()-snapshot.checkedAt.UnixMilli() > c.maxRevocationAge.Milliseconds():
		return time.Time{}, "the revocation snapshot is too old"
	}
	for _, id := range subjects.AgentIDs {
		if snapshot.agents[id] != "not_revoked" {
			return time.Time{}, "agent " + printable(id) + " is not known to be unrevoked"
		}
	}
	for _, kid := range subjects.Kids {
		if snapshot.keys[kid] != "not_revoked" {
			return time.Time{}, "key " + printable(kid) + " is not known to be unrevoked"
		}
	}
	return snapshot.checkedAt, ""
}

// finishedEqual compares two Finished values in constant time.
func finishedEqual(got, want []byte) bool { return hmac.Equal(got, want) }
