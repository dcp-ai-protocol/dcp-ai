package dcp

import (
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"testing"

	"github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2/dcp/providers"
	v2 "github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2/dcp/v2"
)

type keyRotationCase struct {
	Name            string               `json:"name"`
	Group           string               `json:"group"`
	Record          v2.KeyRotationRecord `json:"record"`
	OldPublicKeyB64 string               `json:"old_public_key_b64"`
	NewPublicKeyB64 string               `json:"new_public_key_b64"`
	Expect          struct {
		Valid     bool `json:"valid"`
		PopValid  bool `json:"pop_valid"`
		AuthValid bool `json:"auth_valid"`
	} `json:"expect"`
}

func keyRotationCases(t *testing.T) []keyRotationCase {
	t.Helper()
	_, thisFile, _, _ := runtime.Caller(0)
	data, err := os.ReadFile(filepath.Join(filepath.Dir(thisFile), "..", "..", "..", "tests", "interop", "v2", "key_rotation_vectors.json"))
	if err != nil {
		t.Fatalf("read key rotation vectors: %v", err)
	}
	var vecs struct {
		Cases []keyRotationCase `json:"cases"`
	}
	if err := json.Unmarshal(data, &vecs); err != nil {
		t.Fatalf("parse key rotation vectors: %v", err)
	}
	return vecs.Cases
}

var keyRotationProviders = map[string]v2.CryptoProvider{
	"ed25519":   &providers.Ed25519Provider{},
	"ml-dsa-65": &providers.MlDsa65Provider{},
}

// Key rotation records (spec/DCP-AI-v2.0.md § 11.1): the shared vectors every
// SDK must agree on (tests/interop/v2/key_rotation_vectors.json). The caller
// names the two providers; the test takes them from each signature's algorithm.
func TestKeyRotationVectors(t *testing.T) {
	cases := keyRotationCases(t)
	if len(cases) != 23 {
		t.Fatalf("%d cases, want 23", len(cases))
	}
	groups := map[string]bool{}
	for _, c := range cases {
		groups[c.Group] = true
		valid, popValid, authValid, err := v2.VerifyKeyRotation(
			keyRotationProviders[c.Record.AuthorizationSig.Alg], keyRotationProviders[c.Record.ProofOfPossession.Alg],
			&c.Record, c.OldPublicKeyB64, c.NewPublicKeyB64)
		if err != nil {
			t.Errorf("%s: %v", c.Name, err)
			continue
		}
		if valid != c.Expect.Valid || popValid != c.Expect.PopValid || authValid != c.Expect.AuthValid {
			t.Errorf("%s: got valid=%v pop_valid=%v auth_valid=%v, want %+v", c.Name, valid, popValid, authValid, c.Expect)
		}
	}
	for _, g := range []string{"controls", "substitution", "record", "derivation", "encoding"} {
		if !groups[g] {
			t.Errorf("no case in group %s", g)
		}
	}
	if len(groups) != 5 {
		t.Errorf("groups %v, want 5", groups)
	}
}

// The caller names the providers: one of another algorithm than its signature
// verifies nothing, and is a refusal, not an error.
func TestVerifyKeyRotationProviderOfAnotherAlgorithm(t *testing.T) {
	c := keyRotationCases(t)[0]
	if c.Name != "ed25519_to_ed25519" {
		t.Fatalf("first case is %s", c.Name)
	}
	ed, pq := keyRotationProviders["ed25519"], keyRotationProviders["ml-dsa-65"]
	for _, tc := range []struct {
		name                     string
		oldProvider, newProvider v2.CryptoProvider
		popValid, authValid      bool
	}{
		{"both of the signatures' algorithm", ed, ed, true, true},
		{"new key provider of another algorithm", ed, pq, false, true},
		{"old key provider of another algorithm", pq, ed, true, false},
	} {
		valid, popValid, authValid, err := v2.VerifyKeyRotation(tc.oldProvider, tc.newProvider, &c.Record, c.OldPublicKeyB64, c.NewPublicKeyB64)
		if err != nil {
			t.Errorf("%s: %v", tc.name, err)
			continue
		}
		if valid != (tc.popValid && tc.authValid) || popValid != tc.popValid || authValid != tc.authValid {
			t.Errorf("%s: got valid=%v pop_valid=%v auth_valid=%v", tc.name, valid, popValid, authValid)
		}
	}
}

// CreateKeyRotation writes newAlg into new_key.alg and the new provider's algorithm into the proof of possession.
// If they differ, the record could never verify, so the call is refused.
func TestCreateKeyRotationRefusesAnAlgorithmThatIsNotTheNewProviders(t *testing.T) {
	ed := keyRotationProviders["ed25519"]
	oldKey, err := ed.GenerateKeypair()
	if err != nil {
		t.Fatal(err)
	}
	newKey, err := ed.GenerateKeypair()
	if err != nil {
		t.Fatal(err)
	}
	create := func(newAlg string) (*v2.KeyRotationRecord, error) {
		return v2.CreateKeyRotation(ed, ed, oldKey.Kid, oldKey.SecretKeyB64, newKey.Kid, newKey.SecretKeyB64,
			newKey.PublicKeyB64, newAlg, "2026-11-29T00:00:00Z", nil)
	}
	if _, err := create("ml-dsa-65"); err == nil {
		t.Error("newAlg of another algorithm: created a record that cannot verify")
	}
	record, err := create("ed25519")
	if err != nil {
		t.Fatal(err)
	}
	if valid, _, _, err := v2.VerifyKeyRotation(ed, ed, record, oldKey.PublicKeyB64, newKey.PublicKeyB64); err != nil || !valid {
		t.Errorf("newAlg of the provider: valid=%v err=%v", valid, err)
	}
}
