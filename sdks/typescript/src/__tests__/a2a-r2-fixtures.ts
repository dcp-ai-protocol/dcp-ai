/**
 * Fixtures shared by the A2A r2 tests and the vector generator (generate-a2a-r2-vectors.ts): keys derived
 * from their names, signed V2 bundles with fixed times, trust sets, revocation snapshots, a registry whose
 * ML-DSA-65 signatures are deterministic (so the vectors are reproducible), random sources that replay
 * given bytes, and a helper that runs a whole handshake.
 *
 * Every key here is derived from a public name: anyone can recompute it, so it protects nothing.
 */
import { createHash } from 'crypto';
import nacl from 'tweetnacl';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';

import { Ed25519Provider } from '../providers/ed25519.js';
import { MlDsa65Provider } from '../providers/ml-dsa-65.js';
import { AlgorithmRegistry } from '../core/crypto-registry.js';
import type { CryptoProvider } from '../core/crypto-provider.js';
import { deriveKid } from '../core/crypto-provider.js';
import { canonicalizeV2 } from '../core/canonicalize.js';
import { DCP_CONTEXTS, type DcpContext } from '../core/domain-separation.js';
import { compositeSign, type CompositeKeyPair } from '../core/composite-ops.js';
import { preparePayload } from '../core/signed-payload.js';
import { sha256Hex } from '../core/dual-hash.js';
import { BundleBuilderV2 } from '../bundle/builder-v2.js';
import { signBundleV2 } from '../bundle/signer-v2.js';
import type {
  RevocationSnapshot,
  RevocationSubjects,
  PrincipalTrustSet,
} from '../core/admission.js';
import type {
  AgentPassportV2,
  Capability,
  AuditEventV2,
  IntentV2,
  KeyEntry,
  PolicyDecisionV2,
  ResponsiblePrincipalRecordV2,
  SignedBundleV2,
} from '../types/v2.js';
import type { R2LocalIdentity, R2PeerPolicy } from '../a2a/r2/handshake.js';
import type { R2Pair } from '../a2a/r2/session.js';

export const NOW_ISO = '2026-12-01T10:00:00Z';
export const NOW = Date.parse(NOW_ISO);
export const ISSUED_ISO = '2026-12-01T09:00:00Z';
/** 24 h after ISSUED: exactly the default maximum bundle lifetime. */
export const EXPIRES_ISO = '2026-12-02T09:00:00Z';
export const KEYS_CREATED_ISO = '2026-11-01T00:00:00Z';
export const AGENT_KEYS_EXPIRE_ISO = '2027-12-01T00:00:00Z';
export const SNAPSHOT_ISO = '2026-12-01T09:59:00Z';

export const RESPONDER: R2Pair = {
  humanId: 'human:acme-corp',
  agentId: 'agent:acme-purchasing-001',
};
export const INITIATOR: R2Pair = { humanId: 'human:globex-inc', agentId: 'agent:globex-sales-002' };

const sha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest();
const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64');

export interface SeededKey {
  kid: string;
  alg: 'ed25519' | 'ml-dsa-65';
  secretKeyB64: string;
  publicKeyB64: string;
  /** The 32-byte seed the key was generated from. */
  seedHex: string;
}

/** A key derived from its name. */
export function seededKey(name: string, alg: 'ed25519' | 'ml-dsa-65'): SeededKey {
  const seed = sha256(`dcp-a2a-r2 vectors: ${name}`);
  const { publicKey, secretKey } =
    alg === 'ed25519' ? nacl.sign.keyPair.fromSeed(seed) : ml_dsa65.keygen(seed);
  return {
    kid: deriveKid(alg, publicKey),
    alg,
    secretKeyB64: b64(secretKey),
    publicKeyB64: b64(publicKey),
    seedHex: seed.toString('hex'),
  };
}

export function seededPair(
  name: string,
): CompositeKeyPair & { classical: SeededKey; pq: SeededKey } {
  return {
    classical: seededKey(`${name} ed25519`, 'ed25519'),
    pq: seededKey(`${name} ml-dsa-65`, 'ml-dsa-65'),
  };
}

/** ML-DSA-65 with deterministic signing (FIPS 204 without the random input): reproducible vectors. */
class DeterministicMlDsa65 implements CryptoProvider {
  readonly alg = 'ml-dsa-65';
  readonly keySize = 1952;
  readonly sigSize = 3309;
  readonly isConstantTime = true;
  readonly #inner = new MlDsa65Provider();
  generateKeypair() {
    return this.#inner.generateKeypair();
  }
  async sign(message: Uint8Array, secretKeyB64: string) {
    return ml_dsa65.sign(message, new Uint8Array(Buffer.from(secretKeyB64, 'base64')), {
      extraEntropy: false,
    });
  }
  verify(message: Uint8Array, signature: Uint8Array, publicKeyB64: string) {
    return this.#inner.verify(message, signature, publicKeyB64);
  }
}

/** A registry with Ed25519 and ML-DSA-65; `deterministic` makes ML-DSA-65 signatures reproducible. */
export function makeRegistry(deterministic = true): AlgorithmRegistry {
  const registry = new AlgorithmRegistry();
  registry.registerSigner(new Ed25519Provider());
  registry.registerSigner(deterministic ? new DeterministicMlDsa65() : new MlDsa65Provider());
  return registry;
}

const keyEntries = (
  keys: CompositeKeyPair,
  expiresAt: string | null,
  status: KeyEntry['status'] = 'active',
): KeyEntry[] =>
  [keys.classical, keys.pq].map((k) => ({
    kid: k.kid,
    alg: k.alg,
    public_key_b64: k.publicKeyB64,
    created_at: KEYS_CREATED_ISO,
    expires_at: expiresAt,
    status,
  }));

export interface BundleSpec {
  pair: R2Pair;
  principalKeys: CompositeKeyPair;
  agentKeys: CompositeKeyPair;
  /** Extra passport keys (for example a handshake key that is not active). */
  extraAgentKeys?: KeyEntry[];
  capabilities?: Capability[];
  issued?: string;
  expires?: string;
  /** Absent by default. */
  intendedVerifier?: string;
  /** Distinguishes bundles of the same pair (the session nonce is derived from it). */
  label?: string;
}

const sha256Of = (obj: unknown) => `sha256:${sha256Hex(Buffer.from(canonicalizeV2(obj), 'utf8'))}`;

async function signArtifact<T>(
  registry: AlgorithmRegistry,
  payload: T,
  context: DcpContext,
  keys: CompositeKeyPair,
) {
  const { canonicalBytes, payloadHash } = preparePayload(payload);
  return {
    payload,
    payload_hash: payloadHash,
    composite_sig: await compositeSign(registry, context, canonicalBytes, keys),
  };
}

/** A signed V2 bundle of `pair`, signed by its principal; deterministic with makeRegistry(true). */
export async function buildBundle(
  registry: AlgorithmRegistry,
  spec: BundleSpec,
): Promise<SignedBundleV2> {
  const { pair } = spec;
  const issued = spec.issued ?? ISSUED_ISO;
  const nonce = sha256(`dcp-a2a-r2 vectors nonce: ${pair.agentId} ${spec.label ?? ''}`).toString(
    'hex',
  );
  const at = (seconds: number) =>
    new Date(Date.parse(issued) + seconds * 1000).toISOString().replace('.000Z', 'Z');
  const rpr: ResponsiblePrincipalRecordV2 = {
    dcp_version: '2.0',
    human_id: pair.humanId,
    session_nonce: nonce,
    legal_name: `${pair.humanId} operations`,
    entity_type: 'organization',
    jurisdiction: 'US-CA',
    liability_mode: 'owner_responsible',
    override_rights: true,
    issued_at: KEYS_CREATED_ISO,
    expires_at: null,
    contact: null,
    binding_keys: keyEntries(spec.principalKeys, null),
  };
  const passport: AgentPassportV2 = {
    dcp_version: '2.0',
    agent_id: pair.agentId,
    session_nonce: nonce,
    keys: [...keyEntries(spec.agentKeys, AGENT_KEYS_EXPIRE_ISO), ...(spec.extraAgentKeys ?? [])],
    principal_binding_reference: pair.humanId,
    capabilities: spec.capabilities ?? ['api_call', 'crm'],
    risk_tier: 'medium',
    created_at: KEYS_CREATED_ISO,
    status: 'active',
  };
  const intent: IntentV2 = {
    dcp_version: '2.0',
    intent_id: `intent:${pair.agentId}`,
    session_nonce: nonce,
    agent_id: pair.agentId,
    human_id: pair.humanId,
    timestamp: at(1),
    action_type: 'api_call',
    target: { channel: 'api', domain: 'a2a.example.com' },
    data_classes: ['none'],
    estimated_impact: 'low',
    requires_consent: false,
  };
  const policyDecision: PolicyDecisionV2 = {
    dcp_version: '2.0',
    intent_id: intent.intent_id,
    session_nonce: nonce,
    decision: 'approve',
    risk_score: 100,
    reasons: ['A2A session'],
    required_confirmation: null,
    applied_policy_hash: sha256Of({ policy: pair.humanId }),
    timestamp: at(2),
  };
  const audit: AuditEventV2 = {
    dcp_version: '2.0',
    audit_id: `audit:${pair.agentId}`,
    session_nonce: nonce,
    prev_hash: 'GENESIS',
    hash_alg: 'sha256',
    timestamp: at(3),
    agent_id: pair.agentId,
    human_id: pair.humanId,
    intent_id: intent.intent_id,
    intent_hash: sha256Of(intent),
    policy_decision: 'approved',
    outcome: 'api_called',
    evidence: { tool: 'a2a', result_ref: null, evidence_hash: null },
    pq_checkpoint_ref: null,
  };
  const bundle = new BundleBuilderV2(nonce)
    .responsiblePrincipalRecord(
      await signArtifact(registry, rpr, DCP_CONTEXTS.ResponsiblePrincipal, spec.principalKeys),
    )
    .agentPassport(
      await signArtifact(registry, passport, DCP_CONTEXTS.AgentPassport, spec.agentKeys),
    )
    .intent(await signArtifact(registry, intent, DCP_CONTEXTS.Intent, spec.agentKeys))
    .policyDecision(
      await signArtifact(registry, policyDecision, DCP_CONTEXTS.PolicyDecision, spec.agentKeys),
    )
    .addAuditEntries([audit])
    .build();
  Object.assign(bundle.manifest, {
    session_issued_at: issued,
    session_expires_at: spec.expires ?? EXPIRES_ISO,
  });
  if (spec.intendedVerifier !== undefined)
    bundle.manifest.intended_verifier = spec.intendedVerifier;
  const signed = await signBundleV2(bundle, {
    registry,
    signerType: 'organization',
    signerId: pair.humanId,
    keys: spec.principalKeys,
  });
  signed.signature.created_at = issued; // unsigned; fixed so the bundle is reproducible
  return signed;
}

/** The trust set entry of a principal. */
export const trustedPrincipal = (humanId: string, keys: CompositeKeyPair) => ({
  human_id: humanId,
  keys: [keys.classical, keys.pq].map((k) => ({
    kid: k.kid,
    alg: k.alg,
    public_key_b64: k.publicKeyB64,
    status: 'active',
  })),
});

export function trustSet(...principals: ReturnType<typeof trustedPrincipal>[]): PrincipalTrustSet {
  return { trust_set_version: 'a2a-r2-vectors-1', principals } as PrincipalTrustSet;
}

/** A snapshot answering every subject asked for: not_revoked unless listed. */
export function snapshotSource(
  options: { checkedAt?: string; revokedKids?: string[]; revokedAgents?: string[] } = {},
) {
  const calls: RevocationSubjects[] = [];
  const source = (subjects: RevocationSubjects): RevocationSnapshot => {
    calls.push(subjects);
    const status = (revoked: string[] | undefined, id: string) =>
      revoked?.includes(id) ? 'revoked' : 'not_revoked';
    return {
      checked_at: options.checkedAt ?? SNAPSHOT_ISO,
      agents: Object.fromEntries(
        subjects.agent_ids.map((id) => [id, status(options.revokedAgents, id)]),
      ),
      keys: Object.fromEntries(subjects.kids.map((kid) => [kid, status(options.revokedKids, kid)])),
    };
  };
  return Object.assign(source, { calls });
}

/** Replays the given byte strings, in order, checking each requested length. */
export function replayRandom(values: Uint8Array[]): (length: number) => Uint8Array {
  const queue = values.map((v) => Buffer.from(v));
  return (length) => {
    const next = queue.shift();
    if (!next || next.length !== length)
      throw new Error(`replayRandom: expected a request for ${next?.length} bytes, got ${length}`);
    return next;
  };
}

/** Bytes derived from a label: sha256-based, of any length. */
export function labelledBytes(label: string, length: number): Buffer {
  const out: Buffer[] = [];
  for (let i = 0; Buffer.concat(out).length < length; i++)
    out.push(sha256(`dcp-a2a-r2 vectors random: ${label} ${i}`));
  return Buffer.concat(out).subarray(0, length);
}

/** The cast of the fixed handshake: both principals, both agents, their keys and bundles. */
export interface Cast {
  registry: AlgorithmRegistry;
  responderPrincipal: ReturnType<typeof seededPair>;
  initiatorPrincipal: ReturnType<typeof seededPair>;
  responderAgent: ReturnType<typeof seededPair>;
  initiatorAgent: ReturnType<typeof seededPair>;
  responderBundle: SignedBundleV2;
  initiatorBundle: SignedBundleV2;
  responderLocal: R2LocalIdentity;
  initiatorLocal: R2LocalIdentity;
  trust: PrincipalTrustSet;
}

export const localIdentity = (
  pair: R2Pair,
  signedBundle: SignedBundleV2,
  keys: CompositeKeyPair,
): R2LocalIdentity => ({
  agentId: pair.agentId,
  humanId: pair.humanId,
  signedBundle,
  classicalKey: {
    kid: keys.classical.kid,
    secretKeyB64: keys.classical.secretKeyB64,
    publicKeyB64: keys.classical.publicKeyB64,
  },
  pqKey: {
    kid: keys.pq.kid,
    secretKeyB64: keys.pq.secretKeyB64,
    publicKeyB64: keys.pq.publicKeyB64,
  },
});

export async function buildCast(registry = makeRegistry(true)): Promise<Cast> {
  const responderPrincipal = seededPair('responder principal');
  const initiatorPrincipal = seededPair('initiator principal');
  const responderAgent = seededPair('responder agent');
  const initiatorAgent = seededPair('initiator agent');
  const responderBundle = await buildBundle(registry, {
    pair: RESPONDER,
    principalKeys: responderPrincipal,
    agentKeys: responderAgent,
  });
  const initiatorBundle = await buildBundle(registry, {
    pair: INITIATOR,
    principalKeys: initiatorPrincipal,
    agentKeys: initiatorAgent,
  });
  return {
    registry,
    responderPrincipal,
    initiatorPrincipal,
    responderAgent,
    initiatorAgent,
    responderBundle,
    initiatorBundle,
    responderLocal: localIdentity(RESPONDER, responderBundle, responderAgent),
    initiatorLocal: localIdentity(INITIATOR, initiatorBundle, initiatorAgent),
    trust: trustSet(
      trustedPrincipal(RESPONDER.humanId, responderPrincipal),
      trustedPrincipal(INITIATOR.humanId, initiatorPrincipal),
    ),
  };
}

/** A peer policy at a fixed clock with every subject not revoked. */
export function fixedPolicy(cast: Cast, overrides: Partial<R2PeerPolicy> = {}): R2PeerPolicy {
  return { trust: cast.trust, revocation: snapshotSource(), now: () => NOW, ...overrides };
}
