"""
Domain separation context tags for DCP v2 signing operations.
"""

from __future__ import annotations

DCP_CONTEXTS: dict[str, str] = {
    "AgentPassport": "DCP-AI.v2.AgentPassport",
    "ResponsiblePrincipal": "DCP-AI.v2.ResponsiblePrincipal",
    "Intent": "DCP-AI.v2.Intent",
    "PolicyDecision": "DCP-AI.v2.PolicyDecision",
    "AuditEvent": "DCP-AI.v2.AuditEvent",
    "Bundle": "DCP-AI.v2.Bundle",
    "Revocation": "DCP-AI.v2.Revocation",
    "KeyRotation": "DCP-AI.v2.KeyRotation",
    "ProofOfPossession": "DCP-AI.v2.ProofOfPossession",
    "JurisdictionAttestation": "DCP-AI.v2.JurisdictionAttestation",
    "HumanConfirmation": "DCP-AI.v2.HumanConfirmation",
    "MultiPartyAuth": "DCP-AI.v2.MultiPartyAuth",
    "Lifecycle": "DCP-AI.v2.Lifecycle",
    "Succession": "DCP-AI.v2.Succession",
    "Dispute": "DCP-AI.v2.Dispute",
    "Rights": "DCP-AI.v2.Rights",
    "Delegation": "DCP-AI.v2.Delegation",
    "Awareness": "DCP-AI.v2.Awareness",
    "SubMandate": "DCP-AI.v2.SubMandate",
}

# DCP-09 § 3.3: the delegate agent's acknowledgment of a mandate (MP-02 F4, opt-in). A valid context kept out of
# DCP_CONTEXTS, whose entries a frozen interoperability fixture enumerates and the experimental producer derives its
# contexts from.
MANDATE_ACKNOWLEDGMENT_CONTEXT = "DCP-AI.v2.MandateAcknowledgment"

# DCP-04 handshake revision 2 (`dcp-a2a/r2`): the composite signature each agent makes over the handshake
# transcript (docs/proposals/a2a-handshake-r2 § 7.5). Kept out of DCP_CONTEXTS for the same reason as
# MANDATE_ACKNOWLEDGMENT_CONTEXT.
A2A_HANDSHAKE_CONTEXT = "DCP-AI.v2.A2AHandshake"

_VALID_CONTEXTS = frozenset({*DCP_CONTEXTS.values(), MANDATE_ACKNOWLEDGMENT_CONTEXT, A2A_HANDSHAKE_CONTEXT})


def domain_separated_message(context: str, canonical_payload_bytes: bytes) -> bytes:
    """Build a domain-separated message: UTF8(context) || 0x00 || canonical_payload_bytes.

    Raises ValueError if context is not a recognised DCP v2 context tag.
    """
    if context not in _VALID_CONTEXTS:
        raise ValueError(
            f"Unknown domain separation context: {context!r}. "
            f"Valid contexts: {sorted(_VALID_CONTEXTS)}"
        )
    return context.encode("utf-8") + b"\x00" + canonical_payload_bytes
