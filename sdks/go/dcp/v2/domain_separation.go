package v2

import "fmt"

// Domain separation context constants for DCP v2.0.
const (
	CtxAgentPassport           = "DCP-AI.v2.AgentPassport"
	CtxResponsiblePrincipal            = "DCP-AI.v2.ResponsiblePrincipal"
	CtxIntent                  = "DCP-AI.v2.Intent"
	CtxPolicyDecision          = "DCP-AI.v2.PolicyDecision"
	CtxAuditEvent              = "DCP-AI.v2.AuditEvent"
	CtxBundle                  = "DCP-AI.v2.Bundle"
	CtxRevocation              = "DCP-AI.v2.Revocation"
	CtxKeyRotation             = "DCP-AI.v2.KeyRotation"
	CtxProofOfPossession       = "DCP-AI.v2.ProofOfPossession"
	CtxJurisdictionAttestation = "DCP-AI.v2.JurisdictionAttestation"
	CtxHumanConfirmation       = "DCP-AI.v2.HumanConfirmation"
	CtxMultiPartyAuth          = "DCP-AI.v2.MultiPartyAuth"
	CtxLifecycle               = "DCP-AI.v2.Lifecycle"
	CtxSuccession              = "DCP-AI.v2.Succession"
	CtxDispute                 = "DCP-AI.v2.Dispute"
	CtxRights                  = "DCP-AI.v2.Rights"
	CtxDelegation              = "DCP-AI.v2.Delegation"
	CtxAwareness               = "DCP-AI.v2.Awareness"
	CtxSubMandate              = "DCP-AI.v2.SubMandate"
)

var validContexts = map[string]bool{
	CtxAgentPassport:           true,
	CtxResponsiblePrincipal:            true,
	CtxIntent:                  true,
	CtxPolicyDecision:          true,
	CtxAuditEvent:              true,
	CtxBundle:                  true,
	CtxRevocation:              true,
	CtxKeyRotation:             true,
	CtxProofOfPossession:       true,
	CtxJurisdictionAttestation: true,
	CtxHumanConfirmation:       true,
	CtxMultiPartyAuth:          true,
	CtxLifecycle:               true,
	CtxSuccession:              true,
	CtxDispute:                 true,
	CtxRights:                  true,
	CtxDelegation:              true,
	CtxAwareness:               true,
	CtxSubMandate:              true,
	CtxMandateAcknowledgment:   true,
	CtxA2AHandshake:            true,
}

// CtxA2AHandshake is the context of the composite handshake signature of dcp-a2a/r2 (DCP-04 handshake revision 2,
// docs/proposals/a2a-handshake-r2 § 7.5). Like CtxMandateAcknowledgment it is a valid context kept apart from the
// constants above, which the interoperability fixtures enumerate, and from the experimental producer's list.
const CtxA2AHandshake = "DCP-AI.v2.A2AHandshake"

// CtxMandateAcknowledgment is the context of the delegate agent's acknowledgment of a mandate (DCP-09 § 3.3;
// MP-02 F4, opt-in). It is a valid context, kept apart from the constants above, which the interoperability
// fixtures enumerate, and from the experimental producer's list.
const CtxMandateAcknowledgment = "DCP-AI.v2.MandateAcknowledgment"

// MaxMessageBytes caps the combined size of a domain-separated / composite
// message. DCP artifacts are orders of magnitude smaller than this in practice;
// enforcing an explicit upper bound closes the theoretical `int` addition
// overflow path on 64-bit systems and prevents runaway allocation on crafted
// input.
const MaxMessageBytes = 1 << 24 // 16 MiB

// DomainSeparatedMessage produces: UTF8(context) || 0x00 || canonicalPayloadBytes.
// Returns an error if the context string is not a recognized DCP v2 context
// or if either component exceeds MaxMessageBytes.
func DomainSeparatedMessage(context string, canonicalPayload []byte) ([]byte, error) {
	if !validContexts[context] {
		return nil, fmt.Errorf("invalid domain separation context: %q", context)
	}
	if len(context) > MaxMessageBytes || len(canonicalPayload) > MaxMessageBytes {
		return nil, fmt.Errorf("domain-separated message exceeds %d bytes", MaxMessageBytes)
	}
	ctxBytes := []byte(context)
	msg := make([]byte, 0, len(ctxBytes)+1+len(canonicalPayload))
	msg = append(msg, ctxBytes...)
	msg = append(msg, 0x00)
	msg = append(msg, canonicalPayload...)
	return msg, nil
}
