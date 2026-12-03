// Package v2 — DCP v2.0 Emergency Revocation (Go port).

package v2

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"strings"
)

// EmergencyRevocationTokenPair is the output of GenerateEmergencyRevocationToken.
type EmergencyRevocationTokenPair struct {
	RevocationSecret           string // 64 hex chars
	EmergencyRevocationToken   string // "sha256:<hex>"
}

// GenerateEmergencyRevocationToken produces a secret + commitment pair.
// The secret MUST be stored offline; the commitment is embedded in the passport.
func GenerateEmergencyRevocationToken() EmergencyRevocationTokenPair {
	var secret [32]byte
	_, _ = rand.Read(secret[:])
	sum := sha256.Sum256(secret[:])
	return EmergencyRevocationTokenPair{
		RevocationSecret:         hex.EncodeToString(secret[:]),
		EmergencyRevocationToken: "sha256:" + hex.EncodeToString(sum[:]),
	}
}

// VerifyEmergencyRevocationSecret checks sha256(secret) == commitmentToken. The
// secret is exactly 64 lowercase hex characters, as generated: hex.DecodeString
// alone would also take upper case.
func VerifyEmergencyRevocationSecret(revocationSecret, commitmentToken string) bool {
	if !strings.HasPrefix(commitmentToken, "sha256:") || !isLowerHex64(revocationSecret) {
		return false
	}
	expected := commitmentToken[len("sha256:"):]
	secretBytes, err := hex.DecodeString(revocationSecret)
	if err != nil {
		return false
	}
	sum := sha256.Sum256(secretBytes)
	actual := hex.EncodeToString(sum[:])
	return subtle.ConstantTimeCompare([]byte(actual), []byte(expected)) == 1
}

func isLowerHex64(s string) bool {
	if len(s) != 64 {
		return false
	}
	for i := 0; i < len(s); i++ {
		if c := s[i]; !(c >= '0' && c <= '9' || c >= 'a' && c <= 'f') {
			return false
		}
	}
	return true
}

// BuildEmergencyRevocation constructs an unsigned emergency-revocation request.
func BuildEmergencyRevocation(agentID, humanID, revocationSecret string) map[string]interface{} {
	return map[string]interface{}{
		"type":              "emergency_revocation",
		"agent_id":          agentID,
		"human_id":          humanID,
		"revocation_secret": revocationSecret,
		"timestamp":         utcNowISO(),
		"reason":            "key_compromise_emergency",
	}
}
