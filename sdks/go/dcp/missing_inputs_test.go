package dcp_test

import (
	"encoding/base64"
	"testing"

	"github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2/dcp/providers"
	v2 "github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2/dcp/v2"
)

// A JSON null decodes into a nil pointer, and a lookup that finds nothing gives one.
func TestMissingInputsAreRefused(t *testing.T) {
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
	full := v2.PopChallenge{Kid: kp.Kid, AgentID: "a", Timestamp: "2027-01-01T00:00:00Z", Nonce: "n"}
	// popFor signs the challenge as it is, so only the missing member can be the reason to refuse it.
	popFor := func(c v2.PopChallenge) (bool, error) {
		p, err := v2.GenerateRegistrationPoP(ed, &c, kp.SecretKeyB64)
		if err != nil {
			t.Fatal(err)
		}
		return v2.VerifyRegistrationPoP(ed, &c, p, kp.PublicKeyB64)
	}
	if ok, err := popFor(full); !ok || err != nil {
		t.Fatalf("a complete challenge: ok=%v err=%v", ok, err)
	}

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
			return v2.VerifyRegistrationPoP(ed, &full, nil, kp.PublicKeyB64)
		},
		"VerifyRegistrationPoP, no kid":       func() (bool, error) { c := full; c.Kid = ""; return popFor(c) },
		"VerifyRegistrationPoP, no agent_id":  func() (bool, error) { c := full; c.AgentID = ""; return popFor(c) },
		"VerifyRegistrationPoP, no timestamp": func() (bool, error) { c := full; c.Timestamp = ""; return popFor(c) },
		"VerifyRegistrationPoP, no nonce":     func() (bool, error) { c := full; c.Nonce = ""; return popFor(c) },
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
		// Without a key the proof depends on no secret.
		for _, key := range [][]byte{nil, make([]byte, 31)} {
			weak := &v2.A2ASession{SessionID: "s", SessionKey: key}
			if v2.VerifyResumeProof(weak, 0, v2.GenerateResumeProof(weak, 0)) {
				t.Fatalf("a proof for a session with a %d-byte key was accepted", len(key))
			}
		}
	})
	t.Run("NeedsRekeying", func(t *testing.T) {
		if v2.NeedsRekeying(nil) {
			t.Fatal("a nil session needs no rekeying")
		}
	})
	t.Run("IsSessionExpired", func(t *testing.T) {
		for _, v := range []string{"", "garbage", "2999-01-01"} {
			if !v2.IsSessionExpired(v) {
				t.Fatalf("%q is not a timestamp and must count as expired", v)
			}
		}
	})
	t.Run("VerifyBlindedRPR", func(t *testing.T) {
		for _, rpr := range []map[string]interface{}{nil, {}, {"human_id": ""}} {
			h, err := v2.ComputePIIHash(rpr)
			if err != nil {
				t.Fatal(err)
			}
			blinded := map[string]interface{}{"pii_hash": h}
			if id, ok := rpr["human_id"]; ok {
				blinded["human_id"] = id
			}
			if v2.VerifyBlindedRPR(rpr, blinded).Valid {
				t.Fatalf("%v discloses no principal and was accepted", rpr)
			}
		}
	})
	t.Run("RevokeDelegation", func(t *testing.T) {
		if v2.RevokeDelegation(map[string]interface{}{"revocable": true, "mandate_id": "m"}, nil).Revoked {
			t.Fatal("nothing recorded the revocation")
		}
		if v2.RevokeDelegation(map[string]interface{}{"revocable": true}, map[string]bool{}).Revoked {
			t.Fatal("a mandate without mandate_id was not recorded")
		}
	})
	t.Run("RevocationSubjects", func(t *testing.T) {
		v2.RevocationSubjects([]byte("null"), nil)
	})
}
