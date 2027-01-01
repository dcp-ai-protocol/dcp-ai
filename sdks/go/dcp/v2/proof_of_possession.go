package v2

import (
	"encoding/base64"
	"errors"
	"fmt"
)

// PopChallenge represents a proof-of-possession challenge for key registration.
type PopChallenge struct {
	Kid       string `json:"kid"`
	AgentID   string `json:"agent_id"`
	Timestamp string `json:"timestamp"`
	Nonce     string `json:"nonce"`
}

// KeyRotationRecord represents a key rotation with PoP and authorization.
type KeyRotationRecord struct {
	Type                string         `json:"type"`
	OldKid              string         `json:"old_kid"`
	NewKid              string         `json:"new_kid"`
	NewKey              KeyRotationKey `json:"new_key"`
	Timestamp           string         `json:"timestamp"`
	ProofOfPossession   SignatureEntry `json:"proof_of_possession"`
	AuthorizationSig    SignatureEntry `json:"authorization_sig"`
}

// KeyRotationKey contains the new key's metadata.
type KeyRotationKey struct {
	Kid          string  `json:"kid"`
	Alg          string  `json:"alg"`
	PublicKeyB64 string  `json:"public_key_b64"`
	CreatedAt    string  `json:"created_at"`
	ExpiresAt    *string `json:"expires_at"`
	Status       string  `json:"status"`
}

// canonicalJSON produces the dcp-jcs-v1 encoding signed by PoP payloads.
func canonicalJSON(v interface{}) ([]byte, error) {
	return MarshalCanonical(v)
}

// GenerateRegistrationPoP creates a proof-of-possession for initial key registration.
func GenerateRegistrationPoP(
	provider CryptoProvider,
	challenge *PopChallenge,
	secretKeyB64 string,
) (*SignatureEntry, error) {
	if challenge == nil {
		return nil, errors.New("nil challenge")
	}
	canonical, err := canonicalJSON(challenge)
	if err != nil {
		return nil, fmt.Errorf("canonicalize challenge: %w", err)
	}
	dsm, err := DomainSeparatedMessage(CtxProofOfPossession, canonical)
	if err != nil {
		return nil, err
	}
	sig, err := provider.Sign(dsm, secretKeyB64)
	if err != nil {
		return nil, fmt.Errorf("sign PoP: %w", err)
	}
	return &SignatureEntry{
		Alg:    provider.Alg(),
		Kid:    challenge.Kid,
		SigB64: base64.StdEncoding.EncodeToString(sig),
	}, nil
}

// VerifyRegistrationPoP verifies a proof-of-possession for key registration.
// It returns an error for a nil challenge or one with an empty member: a proof
// over it can be signed in advance.
func VerifyRegistrationPoP(
	provider CryptoProvider,
	challenge *PopChallenge,
	pop *SignatureEntry,
	publicKeyB64 string,
) (bool, error) {
	if challenge == nil || pop == nil {
		return false, errors.New("nil challenge or proof")
	}
	if challenge.Kid == "" || challenge.AgentID == "" || challenge.Timestamp == "" || challenge.Nonce == "" {
		return false, errors.New("incomplete challenge: kid, agent_id, timestamp and nonce are required")
	}
	canonical, err := canonicalJSON(challenge)
	if err != nil {
		return false, fmt.Errorf("canonicalize challenge: %w", err)
	}
	dsm, err := DomainSeparatedMessage(CtxProofOfPossession, canonical)
	if err != nil {
		return false, err
	}
	sigBytes, err := base64.StdEncoding.DecodeString(pop.SigB64)
	if err != nil {
		return false, fmt.Errorf("decode sig: %w", err)
	}
	return provider.Verify(dsm, sigBytes, publicKeyB64)
}

type rotationPayload struct {
	NewKid    string `json:"new_kid"`
	OldKid    string `json:"old_kid"`
	Timestamp string `json:"timestamp"`
}

// CreateKeyRotation creates a key rotation record with PoP and authorization.
// It returns an error if newAlg is not newProvider's algorithm: that record would never verify.
func CreateKeyRotation(
	oldProvider CryptoProvider,
	newProvider CryptoProvider,
	oldKid string,
	oldSecretKeyB64 string,
	newKid string,
	newSecretKeyB64 string,
	newPublicKeyB64 string,
	newAlg string,
	timestamp string,
	expiresAt *string,
) (*KeyRotationRecord, error) {
	// new_key.alg must be the algorithm of the proof of possession, or the record never verifies.
	if newAlg != newProvider.Alg() {
		return nil, fmt.Errorf("newAlg %q is not the new provider's algorithm %q", newAlg, newProvider.Alg())
	}
	payload := rotationPayload{
		OldKid:    oldKid,
		NewKid:    newKid,
		Timestamp: timestamp,
	}
	canonical, err := canonicalJSON(payload)
	if err != nil {
		return nil, fmt.Errorf("canonicalize rotation payload: %w", err)
	}
	dsm, err := DomainSeparatedMessage(CtxKeyRotation, canonical)
	if err != nil {
		return nil, err
	}

	popSig, err := newProvider.Sign(dsm, newSecretKeyB64)
	if err != nil {
		return nil, fmt.Errorf("sign PoP: %w", err)
	}
	authSig, err := oldProvider.Sign(dsm, oldSecretKeyB64)
	if err != nil {
		return nil, fmt.Errorf("sign authorization: %w", err)
	}

	return &KeyRotationRecord{
		Type:      "key_rotation",
		OldKid:    oldKid,
		NewKid:    newKid,
		Timestamp: timestamp,
		NewKey: KeyRotationKey{
			Kid:          newKid,
			Alg:          newAlg,
			PublicKeyB64: newPublicKeyB64,
			CreatedAt:    timestamp,
			ExpiresAt:    expiresAt,
			Status:       "active",
		},
		ProofOfPossession: SignatureEntry{
			Alg:    newProvider.Alg(),
			Kid:    newKid,
			SigB64: base64.StdEncoding.EncodeToString(popSig),
		},
		AuthorizationSig: SignatureEntry{
			Alg:    oldProvider.Alg(),
			Kid:    oldKid,
			SigB64: base64.StdEncoding.EncodeToString(authSig),
		},
	}, nil
}

// VerifyKeyRotation verifies a key rotation record.
// Returns (valid, popValid, authValid).
//
// The two signatures cover {old_kid, new_kid, timestamp}: kids, not keys. So
// each key counts only when the signed kid is derived from it and its provider
// is the signature's algorithm, and the record's NewKey only when it is the
// key verified: same kid, algorithm and PublicKeyB64. NewKey.CreatedAt,
// ExpiresAt and Status are not signed.
func VerifyKeyRotation(
	oldProvider CryptoProvider,
	newProvider CryptoProvider,
	record *KeyRotationRecord,
	oldPublicKeyB64 string,
	newPublicKeyB64 string,
) (bool, bool, bool, error) {
	if record == nil {
		return false, false, false, errors.New("nil key rotation record")
	}
	payload := rotationPayload{
		OldKid:    record.OldKid,
		NewKid:    record.NewKid,
		Timestamp: record.Timestamp,
	}
	canonical, err := canonicalJSON(payload)
	if err != nil {
		return false, false, false, fmt.Errorf("canonicalize: %w", err)
	}
	dsm, err := DomainSeparatedMessage(CtxKeyRotation, canonical)
	if err != nil {
		return false, false, false, err
	}

	popSig, err := base64.StdEncoding.DecodeString(record.ProofOfPossession.SigB64)
	if err != nil {
		return false, false, false, fmt.Errorf("decode pop sig: %w", err)
	}
	authSig, err := base64.StdEncoding.DecodeString(record.AuthorizationSig.SigB64)
	if err != nil {
		return false, false, false, fmt.Errorf("decode auth sig: %w", err)
	}

	pop, auth := record.ProofOfPossession, record.AuthorizationSig
	newKeyBound := newProvider.Alg() == pop.Alg && pop.Kid == record.NewKid &&
		record.NewKey.Kid == record.NewKid && record.NewKey.Alg == pop.Alg && record.NewKey.PublicKeyB64 == newPublicKeyB64 &&
		keyIdentityError(record.NewKid, pop.Alg, newPublicKeyB64) == nil
	oldKeyBound := oldProvider.Alg() == auth.Alg && auth.Kid == record.OldKid &&
		keyIdentityError(record.OldKid, auth.Alg, oldPublicKeyB64) == nil

	popValid, authValid := false, false
	if newKeyBound {
		if popValid, err = newProvider.Verify(dsm, popSig, newPublicKeyB64); err != nil {
			return false, false, false, err
		}
	}
	if oldKeyBound {
		if authValid, err = oldProvider.Verify(dsm, authSig, oldPublicKeyB64); err != nil {
			return false, false, false, err
		}
	}

	return popValid && authValid, popValid, authValid, nil
}
