package dcp

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	v2 "github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2/dcp/v2"
)

// SignBundleV2 names the bundle's responsible principal as the signer: an empty
// signer.id violates signed_bundle.schema.json, which the reference verifier,
// the CLI and the server enforce.
func TestSignBundleV2NamesThePrincipal(t *testing.T) {
	reg := newRegistry()
	classical, pq := chainKeys(t, reg)
	bundle := &v2.CitizenshipBundleV2{
		DCPBundleVersion:           "2.0",
		Manifest:                   v2.BundleManifest{SessionNonce: strings.Repeat("a", 64)},
		ResponsiblePrincipalRecord: v2.SignedPayload{Payload: map[string]interface{}{"human_id": "rpr:alice"}},
	}
	signed, err := v2.SignBundleV2(reg, bundle, classical, &pq)
	if err != nil {
		t.Fatalf("SignBundleV2: %v", err)
	}
	if signed.Signature.Signer.ID != "rpr:alice" || signed.Signature.Signer.Type != "human" {
		t.Fatalf("signer = %+v, want human rpr:alice", signed.Signature.Signer)
	}
	raw, _ := json.Marshal(signed.Signature.Signer)
	if !strings.Contains(string(raw), `"id":"rpr:alice"`) {
		t.Fatalf("serialized signer %s lacks the id", raw)
	}

	bundle.ResponsiblePrincipalRecord = v2.SignedPayload{Payload: map[string]interface{}{}}
	if _, err := v2.SignBundleV2(reg, bundle, classical, &pq); err == nil || !strings.Contains(err.Error(), "human_id") {
		t.Fatalf("an RPR without human_id must be refused, got %v", err)
	}
}

// tierBundle is a bundle, not yet signed, whose intent and policy decision put it
// in a security tier. Its passport says risk_tier "high", which the default
// session expiry must not follow.
func tierBundle(t *testing.T, reg *v2.AlgorithmRegistry, principal, agent testSigner, intentEdit map[string]interface{}, riskScore int) *v2.CitizenshipBundleV2 {
	t.Helper()
	nonce := strings.Repeat("ab", 32)
	sign := func(context string, payload map[string]interface{}, s testSigner) v2.SignedPayload {
		t.Helper()
		sp, err := v2.SignPayload(reg, context, payload, s.classical, &s.pq)
		if err != nil {
			t.Fatal(err)
		}
		return sp
	}
	rpr, passport, intent, policy := testPayloads(nonce, principal, agent)
	passport["risk_tier"] = "high"
	for k, v := range intentEdit {
		intent[k] = v
	}
	policy["risk_score"] = riskScore
	signedIntent := sign(v2.CtxIntent, intent, agent)
	canonical, err := v2.CanonicalizeV2(signedIntent.Payload)
	if err != nil {
		t.Fatal(err)
	}
	bundle, err := v2.BuildBundleV2(v2.BundleBuildInput{
		RPR:          sign(v2.CtxResponsiblePrincipal, rpr, principal),
		Passport:     sign(v2.CtxAgentPassport, passport, agent),
		Intent:       signedIntent,
		Policy:       sign(v2.CtxPolicyDecision, policy, agent),
		AuditEntries: []v2.AuditEventV2{testAuditEvent(nonce, "sha256:"+v2.SHA256Hex([]byte(canonical)))},
		SessionNonce: nonce,
	})
	if err != nil {
		t.Fatal(err)
	}
	return bundle
}

// TestSignBundleV2DefaultSessionExpiry: without an expiry, SignBundleV2
// gives the session the signing time plus the default duration of the security
// tier the verifier computes from the intent and the policy decision, with the
// PQ key and without it; an expiry in the manifest is kept, and
// WithoutSessionExpiry signs without one.
func TestSignBundleV2DefaultSessionExpiry(t *testing.T) {
	reg := newRegistry()
	principal, agent := newTestSigner(t), newTestSigner(t)
	signVerify := func(bundle *v2.CitizenshipBundleV2, pq *v2.CompositeKeyInfo, policy v2.VerifierPolicy, opts ...v2.SignBundleV2Option) (v2.BundleManifest, *v2.V2VerificationResult) {
		t.Helper()
		signed, err := v2.SignBundleV2(reg, bundle, principal.classical, pq, opts...)
		if err != nil {
			t.Fatal(err)
		}
		raw, err := json.Marshal(signed)
		if err != nil {
			t.Fatal(err)
		}
		return signed.Bundle.Manifest, v2.VerifySignedBundleV2WithPolicy(reg, raw, policy)
	}
	policyFor := func(pq *v2.CompositeKeyInfo) v2.VerifierPolicy {
		p := v2.DefaultVerifierPolicy()
		p.DefaultMode, p.RiskOverrides, p.RequireSessionExpiry = "hybrid_required", nil, true
		if pq == nil {
			p.DefaultMode = "classical_only"
		}
		return p
	}

	for _, c := range []struct {
		tier      string
		intent    map[string]interface{}
		riskScore int
		seconds   int
	}{
		{"routine", nil, 100, 86400},
		{"standard", map[string]interface{}{"estimated_impact": "medium"}, 0, 14400},
		{"elevated", map[string]interface{}{"data_classes": []interface{}{"pii"}}, 0, 3600},
		{"maximum", nil, 850, 900},
	} {
		for _, pq := range []*v2.CompositeKeyInfo{&principal.pq, nil} {
			bundle := tierBundle(t, reg, principal, agent, c.intent, c.riskScore)
			before := time.Now().UTC().Truncate(time.Second)
			manifest, r := signVerify(bundle, pq, policyFor(pq))
			after := time.Now().UTC()
			issued, okIssued := parseInstant(manifest.SessionIssuedAt)
			expires, okExpires := parseInstant(manifest.SessionExpiresAt)
			if !okIssued || !okExpires || expires.Sub(issued) != time.Duration(c.seconds)*time.Second ||
				issued.Before(before) || issued.After(after) {
				t.Fatalf("%s (pq %v): manifest window %q to %q, want %d s from the signing time",
					c.tier, pq != nil, manifest.SessionIssuedAt, manifest.SessionExpiresAt, c.seconds)
			}
			if bundle.Manifest.SessionExpiresAt != "" || bundle.Manifest.SessionIssuedAt != "" {
				t.Fatalf("%s: the caller's bundle changed: %+v", c.tier, bundle.Manifest)
			}
			if r.ResolvedTier != c.tier {
				t.Fatalf("%s: the verifier resolved %q", c.tier, r.ResolvedTier)
			}
			// Above routine the tier asks for a PQ signature, which a classical-only bundle lacks.
			if (pq != nil || c.tier == "routine") && !r.Verified {
				t.Fatalf("%s (pq %v): must verify with RequireSessionExpiry: %v", c.tier, pq != nil, r.Errors)
			}
		}
	}

	for _, pq := range []*v2.CompositeKeyInfo{&principal.pq, nil} {
		policy := policyFor(&principal.pq)
		// An expiry set in the manifest is kept, with or without WithoutSessionExpiry.
		for _, opts := range [][]v2.SignBundleV2Option{nil, {v2.WithoutSessionExpiry()}} {
			own := tierBundle(t, reg, principal, agent, nil, 100)
			own.Manifest.SessionExpiresAt = "2099-01-01T00:00:00Z"
			if manifest, _ := signVerify(own, pq, policy, opts...); manifest.SessionExpiresAt != "2099-01-01T00:00:00Z" {
				t.Fatalf("pq %v, %d options: the manifest's expiry became %q", pq != nil, len(opts), manifest.SessionExpiresAt)
			}
		}
		// A session start already set is kept, and the default expiry is still added.
		started := tierBundle(t, reg, principal, agent, nil, 100)
		started.Manifest.SessionIssuedAt = "2026-10-21T00:00:00Z"
		if manifest, _ := signVerify(started, pq, policy); manifest.SessionIssuedAt != "2026-10-21T00:00:00Z" || manifest.SessionExpiresAt == "" {
			t.Fatalf("pq %v: a set session start gave %+v", pq != nil, manifest)
		}
		// WithoutSessionExpiry: no expiry and no session start, which RequireSessionExpiry refuses.
		manifest, r := signVerify(tierBundle(t, reg, principal, agent, nil, 100), pq, policy, v2.WithoutSessionExpiry())
		if manifest.SessionExpiresAt != "" || manifest.SessionIssuedAt != "" {
			t.Fatalf("pq %v: WithoutSessionExpiry signed the window %q to %q", pq != nil, manifest.SessionIssuedAt, manifest.SessionExpiresAt)
		}
		if r.Verified || !strings.Contains(strings.Join(r.Errors, "\n"), "Policy requires session_expires_at but manifest does not include it") {
			t.Fatalf("pq %v: without an expiry RequireSessionExpiry must refuse: %v", pq != nil, r.Errors)
		}
	}
}
