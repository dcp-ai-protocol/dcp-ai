export {
  type AgentDirectory,
  type AgentDirectoryEntry,
  createAgentDirectory,
  findAgentByCapability,
  findAgentById,
  validateDirectoryEntry,
} from './discovery.js';

export {
  type A2AHello,
  type A2AWelcome,
  type A2AConfirm,
  type A2AEstablished,
  type A2AClose,
  type A2AResume,
  type A2AMessageType,
  generateNonce,
  createHello,
  createWelcome,
  deriveSessionId,
  createCloseMessage,
} from './handshake.js';

export {
  type A2ASession,
  type EncryptedMessage,
  createSession,
  encryptMessage,
  decryptMessage,
  needsRekeying,
  generateResumeProof,
  verifyResumeProof,
  deriveRekeyedSessionKey,
} from './session.js';

// DCP-04 handshake revision 2 (`dcp-a2a/r2`): the whole state machine, no caller-supplied keys.
export {
  R2_PROTOCOL,
  R2_SUITE,
  R2_SIGNATURE_SUITE,
  R2_TIERS,
  R2_DEFAULTS,
  R2_REJECT_REASONS,
  R2HandshakeError,
  R2SessionError,
  type R2RejectReason,
  type R2SessionErrorCode,
  type R2SecurityTier,
} from './r2/primitives.js';

export {
  createR2Initiator,
  createR2Responder,
  type R2Initiator,
  type R2Responder,
  type R2InitiatorOptions,
  type R2ResponderOptions,
  type R2LocalIdentity,
  type R2KeyMaterial,
  type R2PeerPolicy,
  type R2PeerInfo,
  type R2RejectResult,
  type R2HelloResult,
  type R2ConfirmResult,
} from './r2/handshake.js';

export {
  R2_CLOSE_REASONS,
  type R2Session,
  type R2Pair,
  type R2Received,
  type R2CloseReason,
  type R2RevocationSource,
  type R2RevocationCheck,
} from './r2/session.js';
