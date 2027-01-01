package dcp_test

import (
	"encoding/base64"
	"testing"

	"github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2/dcp/providers"
	v2 "github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2/dcp/v2"
)

// A JSON null decodes into a nil pointer, and a lookup that finds nothing gives one.
func TestNilInputsAreRefusedNotPanics(t *testing.T) {
	ed := &providers.Ed25519Provider{}
	kp, err := ed.GenerateKeypair()
	if err != nil {
		t.Fatal(err)
	}
	reg := v2.NewAlgorithmRegistry()
	reg.RegisterSigner(ed)
	key := v2.CompositeKeyInfo{Kid: kp.Kid, Alg: "ed25519", SecretKeyB64: kp.SecretKeyB64, PublicKeyB64: kp.PublicKeyB64}

	// A signature over the canonical form of a nil challenge must not pass for a proof of possession.
	dsm, err := v2.DomainSeparatedMessage(v2.CtxProofOfPossession, []byte("null"))
	if err != nil {
		t.Fatal(err)
	}
	sig, err := ed.Sign(dsm, kp.SecretKeyB64)
	if err != nil {
		t.Fatal(err)
	}
	overNull := &v2.SignatureEntry{Alg: "ed25519", Kid: kp.Kid, SigB64: base64.StdEncoding.EncodeToString(sig)}

	refused := map[string]func() (bool, error){
		"EncryptMessage": func() (bool, error) {
			m, err := v2.EncryptMessage(nil, map[string]interface{}{})
			return m != nil, err
		},
		"DecryptMessage": func() (bool, error) {
			m, err := v2.DecryptMessage(nil, map[string]interface{}{})
			return m != nil, err
		},
		"CompositeVerify": func() (bool, error) {
			r, err := v2.CompositeVerify(reg, v2.CtxBundle, []byte("{}"), nil, kp.PublicKeyB64, "")
			return r != nil && r.Valid, err
		},
		"VerifyKeyRotation": func() (bool, error) {
			ok, _, _, err := v2.VerifyKeyRotation(ed, ed, nil, kp.PublicKeyB64, kp.PublicKeyB64)
			return ok, err
		},
		"VerifyRegistrationPoP, challenge": func() (bool, error) {
			return v2.VerifyRegistrationPoP(ed, nil, overNull, kp.PublicKeyB64)
		},
		"VerifyRegistrationPoP, pop": func() (bool, error) {
			return v2.VerifyRegistrationPoP(ed, &v2.PopChallenge{}, nil, kp.PublicKeyB64)
		},
		"GenerateRegistrationPoP": func() (bool, error) {
			s, err := v2.GenerateRegistrationPoP(ed, nil, kp.SecretKeyB64)
			return s != nil, err
		},
		"SignBundleV2": func() (bool, error) {
			sb, err := v2.SignBundleV2(reg, nil, key, nil)
			return sb != nil, err
		},
	}
	for name, call := range refused {
		t.Run(name, func(t *testing.T) {
			defer func() {
				if r := recover(); r != nil {
					t.Fatalf("panic: %v", r)
				}
			}()
			if ok, err := call(); ok || err == nil {
				t.Fatalf("got ok=%v err=%v, want an error", ok, err)
			}
		})
	}
	t.Run("VerifyResumeProof", func(t *testing.T) {
		if v2.VerifyResumeProof(nil, 0, "") {
			t.Fatal("a proof for no session was accepted")
		}
	})
	t.Run("NeedsRekeying", func(t *testing.T) {
		v2.NeedsRekeying(nil)
	})
	t.Run("RevocationSubjects", func(t *testing.T) {
		v2.RevocationSubjects([]byte("null"), nil)
	})
}
