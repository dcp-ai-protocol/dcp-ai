"""
DCP-04 handshake revision 2 (``dcp-a2a/r2``): the whole state machine (handshake, record layer, rekey, close),
with no caller-supplied session keys. Specification: docs/proposals/a2a-handshake-r2 and its first-implementation
contract. Python port of the TypeScript SDK's src/a2a/r2.

    initiator = create_r2_initiator(registry=..., local=..., expected_peer=R2Pair(human_id, agent_id),
                                    policy=R2PeerPolicy(trust=..., revocation=...), min_tier="elevated")
    hello = initiator.hello()                                   # → responder
    answer = await responder.on_hello(hello)                    # R2HelloResult: welcome or reject
    confirm = await initiator.on_welcome(answer.data)           # → responder (R2HandshakeError on failure)
    result = await responder.on_confirm(confirm)                # R2ConfirmResult: established or reject
    session = initiator.on_established(result.data)            # R2Session on both sides

The existing r1 helpers (dcp_ai.v2.a2a) are unchanged and do not interoperate with r2.
"""

from __future__ import annotations

from dcp_ai.v2.a2a_r2.handshake import (
    R2ConfirmResult,
    R2HelloResult,
    R2Initiator,
    R2KeyMaterial,
    R2LocalIdentity,
    R2PeerInfo,
    R2PeerPolicy,
    R2Responder,
    R2RevocationSource,
    create_r2_initiator,
    create_r2_responder,
)
from dcp_ai.v2.a2a_r2.primitives import (
    R2_DEFAULTS,
    R2_PROTOCOL,
    R2_REJECT_REASONS,
    R2_SESSION_ERROR_CODES,
    R2_SIGNATURE_SUITE,
    R2_SUITE,
    R2_TIERS,
    R2HandshakeError,
    R2KemError,
    R2SessionError,
)
from dcp_ai.v2.a2a_r2.session import (
    R2_CLOSE_REASONS,
    R2Pair,
    R2Received,
    R2RevocationCheck,
    R2Session,
)

__all__ = [
    "R2_CLOSE_REASONS",
    "R2_DEFAULTS",
    "R2_PROTOCOL",
    "R2_REJECT_REASONS",
    "R2_SESSION_ERROR_CODES",
    "R2_SIGNATURE_SUITE",
    "R2_SUITE",
    "R2_TIERS",
    "R2ConfirmResult",
    "R2HandshakeError",
    "R2HelloResult",
    "R2Initiator",
    "R2KemError",
    "R2KeyMaterial",
    "R2LocalIdentity",
    "R2Pair",
    "R2PeerInfo",
    "R2PeerPolicy",
    "R2Received",
    "R2Responder",
    "R2RevocationCheck",
    "R2RevocationSource",
    "R2Session",
    "R2SessionError",
    "create_r2_initiator",
    "create_r2_responder",
]
