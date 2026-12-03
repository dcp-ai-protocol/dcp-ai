/**
 * DCP-04 handshake revision 2 (`dcp-a2a/r2`): the messages, the initiator and responder state machines,
 * and peer authentication (docs/proposals/a2a-handshake-r2 § 7, § 8; implementation contract § 6–§ 8).
 *
 *   I → R  A2A_HELLO     offers, X-Wing public key, nonce, responder_agent_id, min tier       e1
 *   R → I  A2A_WELCOME   suite, nonce, X-Wing ciphertext                                         e2
 *                        sealed under hs_r2i: {identity, auth over TH(3), finished over TH(4)}   e3 e4 e5
 *   I → R  A2A_CONFIRM   sealed under hs_i2r: {identity, auth over TH(7), finished over TH(8)}   e6 e7 e8 e9
 *   R → I  A2A_RECORD    `established`, the first r2i record of epoch 0
 *
 * Every message is taken from its bytes through the SDK's bytes ingress. A peer is authenticated as the pair
 * (human_id, agent_id) of a bundle that verifies in hybrid_required, whose principal is trusted, whose
 * passport keys made a composite signature over the transcript, and whose revocation snapshot is fresh.
 * Not in this implementation: delegation (a non-null `delegation` is refused), resumption, HelloRetry.
 */
import { randomBytes } from 'crypto';
import type { KeyEntry, SignedBundleV2, VerifierPolicy } from '../../types/v2.js';
import type { AlgorithmRegistry } from '../../core/crypto-registry.js';
import type { CompositeSignature } from '../../core/composite-sig.js';
import { classicalOnlySign, compositeSign, compositeVerify } from '../../core/composite-ops.js';
import { A2A_HANDSHAKE_CONTEXT } from '../../core/domain-separation.js';
import { deriveKid } from '../../core/crypto-provider.js';
import { parseRfc3339 } from '../../core/session-nonce.js';
import { printable } from '../../core/delegated-admission.js';
import {
  DEFAULT_VERIFIER_POLICY,
  canonicalB64Bytes,
  verifySignedBundleV2,
} from '../../core/verify-v2.js';
import {
  createPrincipalTrustStore,
  evaluateAdmissionV2,
  revocationChecks,
  revocationSubjects,
  type PrincipalTrustSet,
  type PrincipalTrustStore,
  type RevocationSnapshot,
  type RevocationSubjects,
} from '../../core/admission.js';
import {
  R2_DEFAULTS,
  R2_PROTOCOL,
  R2_REJECT_REASONS,
  R2_SIGNATURE_SUITE,
  R2_SUITE,
  R2_TIERS,
  R2HandshakeError,
  R2KemError,
  R2Transcript,
  XWING_CIPHERTEXT_BYTES,
  XWING_ENCAPSULATION_SEED_BYTES,
  XWING_PUBLIC_KEY_BYTES,
  XWING_SEED_BYTES,
  aeadOpen,
  aeadSeal,
  applicationSecrets,
  b64,
  canonicalBase64,
  canonicalBytes,
  constantTimeEqual,
  finishedMac,
  handshakeSecrets,
  hex,
  ingestMessage,
  isLowerHex64,
  masterSecret,
  rfc3339Seconds,
  sessionIdBytes,
  trafficKeys,
  wipe,
  xwingDecapsulate,
  xwingEncapsulate,
  xwingPublicKey,
  type R2RejectReason,
  type R2SecurityTier,
} from './primitives.js';
import {
  RFC3339_UTC,
  hasExactly,
  r2Adopt,
  r2Discard,
  r2NewSession,
  r2OpenEstablished,
  r2SendEstablished,
  type R2Pair,
  type R2RevocationSource,
  type R2Session,
} from './session.js';

// ── Configuration ──

/** A passport key the local agent signs the handshake with (base64, as the SDK's providers use them). */
export interface R2KeyMaterial {
  kid: string;
  secretKeyB64: string;
  publicKeyB64: string;
}

/** The local agent: its pair, its signed bundle and the two passport keys it signs the handshake with. */
export interface R2LocalIdentity {
  agentId: string;
  humanId: string;
  signedBundle: SignedBundleV2;
  classicalKey: R2KeyMaterial;
  pqKey: R2KeyMaterial;
}

/** How the peer is authenticated (contract § 7, P § 8.1). */
export interface R2PeerPolicy {
  /** The local trust set of principals (createPrincipalTrustStore, or a trust set to load). */
  trust: PrincipalTrustStore | PrincipalTrustSet;
  /** Returns a revocation snapshot for the subjects, or null when the source cannot answer. */
  revocation: R2RevocationSource;
  /** Default 300. */
  maxRevocationAgeSeconds?: number;
  /** The longest `session_expires_at − session_issued_at` of a peer bundle. Default 86400. */
  maxBundleLifetimeSeconds?: number;
  /** Clock skew for key and session start times, 0–30. Default 30. */
  clockSkewSeconds?: number;
  /** Per principal human_id, the agent_id values it may use; a principal not listed is not restricted. */
  allowedAgentIds?: Readonly<Record<string, readonly string[]>>;
  /** A cap on the session lifetime from the handshake, besides the peer's credentials. Default none. */
  maxSessionLifetimeSeconds?: number;
  /** The clock, in milliseconds since the epoch. Default Date.now. */
  now?: () => number;
}

/** Supplies random bytes. Only for tests and vectors: the default is the system CSPRNG. */
export type R2RandomSource = (length: number) => Uint8Array;

/** The authenticated peer, as the session and the acceptance callback see it. */
export interface R2PeerInfo extends R2Pair {
  signedBundle: SignedBundleV2;
  /** The passport's capabilities. */
  capabilities: readonly string[];
  /** The initiator's requested_capabilities (empty for a responder peer). */
  requestedCapabilities: readonly string[];
  classicalKid: string;
  pqKid: string;
}

export interface R2InitiatorOptions {
  registry: AlgorithmRegistry;
  local: R2LocalIdentity;
  /** The pair I means to reach: responder_agent_id and the principal it expects for it. */
  expectedPeer: R2Pair;
  policy: R2PeerPolicy;
  minTier: R2SecurityTier;
  requestedCapabilities?: readonly string[];
}

export interface R2ResponderOptions {
  registry: AlgorithmRegistry;
  /** The agents this responder hosts, by agent_id. */
  locals: Readonly<Record<string, R2LocalIdentity>> | ReadonlyMap<string, R2LocalIdentity>;
  policy: R2PeerPolicy;
  minTier: R2SecurityTier;
  /**
   * Whether to accept the initiator, called only once it is authenticated (rules 1–7 passed, contract
   * § 13.1). A refusal is `authentication_failed`. Default: accept.
   */
  acceptPeer?: (peer: R2PeerInfo) => boolean | Promise<boolean>;
  /** The capabilities granted, deduplicated and limited to the requested ones. Default: the requested ones the passport also lists. */
  acceptCapabilities?: (peer: R2PeerInfo) => readonly string[];
}

/** A refusal the responder answers with `bytes` (an A2A_REJECT); `detail` is local, for logs, never sent. */
export type R2RejectResult = {
  kind: 'reject';
  bytes: Uint8Array;
  code: R2RejectReason;
  detail: string;
};

export type R2HelloResult = { kind: 'welcome'; bytes: Uint8Array } | R2RejectResult;

/** `peer_rejected`: the initiator sent an A2A_REJECT instead of A2A_CONFIRM; nothing is to be answered. */
export type R2ConfirmResult =
  | { kind: 'established'; bytes: Uint8Array; session: R2Session }
  | R2RejectResult
  | { kind: 'peer_rejected'; code: R2RejectReason };

// ── Test hooks (not exported by the package) ──

/** @internal Lets tests and the vector generator produce faulty messages. Not exported by the package. */
export interface R2TestHooks {
  /** The role written in the signed payload. */
  role?: string;
  /** Sign the transcript with a classical-only composite signature. */
  classicalOnlyAuth?: boolean;
  /** Rewrites the identity before it enters the transcript and is signed. */
  identity?: (identity: Record<string, unknown>) => Record<string, unknown>;
  /** Rewrites the sealed plaintext bytes before sealing. */
  plaintext?: (plaintext: Buffer) => Buffer;
  /** Rewrites the Finished value written in the sealed part (the transcript keeps the real one). */
  finished?: (finished: Buffer) => Buffer;
  /** Rewrites the composite signature before it enters the transcript. */
  auth?: (auth: CompositeSignature) => CompositeSignature;
  /** Receives every intermediate value: TH1..TH9, ss, HS, hs_i2r, hs_r2i, MS, ap_i2r, ap_r2i, sid, finished_R, finished_I. */
  trace?: (name: string, value: Buffer) => void;
  /**
   * Replaces the system CSPRNG (contract § 13.4: never a public option). The initiator asks for 32 bytes (X-Wing
   * seed), then 32 (nonce) in hello(), and 32 (rekey X-Wing seed) in each startRekey(); the responder for 32
   * (nonce), then 64 (encapsulation randomness) in onHello(), and 64 in each rekey it answers.
   */
  random?: R2RandomSource;
}

const TEST_HOOKS = new WeakMap<object, R2TestHooks>();

/** @internal Tests and the vector generator only. */
export function setR2TestHooks(party: R2Initiator | R2Responder, hooks: R2TestHooks): void {
  TEST_HOOKS.set(party, hooks);
}

// ── Messages ──

const OFFER_TOKEN = /^[A-Za-z0-9._+/-]{1,64}$/;
const HELLO_MEMBERS = [
  'kem_share',
  'min_security_tier',
  'nonce',
  'protocols',
  'responder_agent_id',
  'signature_suites',
  'suites',
  'type',
];
const WELCOME_MEMBERS = ['kem_ciphertext_b64', 'nonce', 'protocol', 'sealed_b64', 'suite', 'type'];
const CONFIRM_MEMBERS = ['protocol', 'sealed_b64', 'type'];
const SEALED_MEMBERS = ['auth', 'finished_b64', 'identity'];
const RESPONDER_IDENTITY = [
  'accepted_signature_suites',
  'agent_id',
  'bundle',
  'resolved_security_tier',
  'signature_suite',
];
const INITIATOR_IDENTITY = ['agent_id', 'bundle', 'requested_capabilities', 'signature_suite'];
const ESTABLISHED_MEMBERS = [
  'accepted_capabilities',
  'rekey_interval',
  'resolved_security_tier',
  'session_expires_at',
  'session_id',
];
const SIGNATURE_BYTES: Record<string, number> = { ed25519: 64, 'ml-dsa-65': 3309 };
const PUBLIC_KEY_BYTES: Record<string, number> = { ed25519: 32, 'ml-dsa-65': 1952 };

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** An offer list: 1–16 distinct tokens. */
const isOfferList = (v: unknown): v is string[] =>
  Array.isArray(v) &&
  v.length >= 1 &&
  v.length <= 16 &&
  v.every((s) => typeof s === 'string' && OFFER_TOKEN.test(s)) &&
  new Set(v).size === v.length;

/** A non-empty string of at most 256 UTF-8 bytes. */
const isAgentId = (v: unknown): v is string =>
  typeof v === 'string' && v.length > 0 && Buffer.byteLength(v, 'utf8') <= 256;

const isStringList = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((s) => typeof s === 'string');

const isTier = (v: unknown): v is R2SecurityTier => (R2_TIERS as readonly unknown[]).includes(v);
const tierRank = (t: R2SecurityTier): number => R2_TIERS.indexOf(t);
const maxTier = (a: R2SecurityTier, b: R2SecurityTier): R2SecurityTier =>
  tierRank(a) >= tierRank(b) ? a : b;

const fail = (code: R2RejectReason, message: string): never => {
  throw new R2HandshakeError(code, message);
};

/** The A2A_REJECT a responder answers with, in clear. */
export function r2RejectBytes(reason: R2RejectReason): Buffer {
  return canonicalBytes({
    type: 'A2A_REJECT',
    reason,
    ...(reason === 'unsupported_protocol' ? { protocols: [R2_PROTOCOL] } : {}),
  });
}

const rejectResult = (e: R2HandshakeError): R2RejectResult => ({
  kind: 'reject',
  bytes: r2RejectBytes(e.code),
  code: e.code,
  detail: e.message,
});

/**
 * An A2A_REJECT received in place of a handshake message ends the attempt (it is unauthenticated: nothing else
 * is done, nothing is answered).
 */
function peerRejected(value: Record<string, unknown>): never {
  const known =
    hasExactly(value, ['reason', 'type'], ['protocols']) &&
    R2_REJECT_REASONS.includes(value.reason as R2RejectReason);
  throw new R2HandshakeError(
    known ? (value.reason as R2RejectReason) : 'unsupported_protocol',
    known
      ? 'the responder rejected the handshake'
      : 'the responder sent an A2A_REJECT that is not understood',
    true,
  );
}

/** The payload each side signs (§ 7.5); the verifier rebuilds it from the authenticated bundle. */
function signaturePayload(
  role: string,
  humanId: string,
  agentId: string,
  th: Uint8Array,
  classicalKid: string,
  pqKid: string,
) {
  return {
    type: 'a2a_handshake_signature',
    protocol: R2_PROTOCOL,
    role,
    human_id: humanId,
    agent_id: agentId,
    transcript_hash: hex(th),
    classical_kid: classicalKid,
    pq_kid: pqKid,
  };
}

async function signTranscript(
  registry: AlgorithmRegistry,
  local: R2LocalIdentity,
  role: 'initiator' | 'responder',
  th: Uint8Array,
  hooks: R2TestHooks | undefined,
): Promise<CompositeSignature> {
  const keys = {
    classical: { ...local.classicalKey, alg: 'ed25519' },
    pq: { ...local.pqKey, alg: 'ml-dsa-65' },
  };
  const payload = canonicalBytes(
    signaturePayload(
      hooks?.role ?? role,
      local.humanId,
      local.agentId,
      th,
      keys.classical.kid,
      keys.pq.kid,
    ),
  );
  const auth = hooks?.classicalOnlyAuth
    ? await classicalOnlySign(registry, A2A_HANDSHAKE_CONTEXT, payload, keys.classical)
    : await compositeSign(registry, A2A_HANDSHAKE_CONTEXT, payload, keys);
  return hooks?.auth ? hooks.auth(auth) : auth;
}

/** Opens a sealed part (nonce = iv, sequence 0) and checks that its plaintext is canonical. */
function openSealed(secret: Buffer, aad: Buffer, sealedB64: unknown): Record<string, unknown> {
  const sealed = canonicalBase64(sealedB64);
  const { key, iv } = trafficKeys(secret);
  const plaintext = sealed && aeadOpen(key, iv, aad, sealed);
  wipe(key, iv);
  if (!plaintext) return fail('authentication_failed', 'the sealed part does not open');
  const inner = ingestMessage(plaintext, R2_DEFAULTS.maxHandshakeMessageBytes);
  if (!inner || !inner.canonical.equals(plaintext) || !isObject(inner.value)) {
    return fail('authentication_failed', 'the sealed plaintext is not canonical JSON');
  }
  if (!hasExactly(inner.value, SEALED_MEMBERS))
    return fail(
      'authentication_failed',
      'the sealed plaintext is not {identity, auth, finished_b64}',
    );
  return inner.value;
}

function seal(secret: Buffer, aad: Buffer, plaintext: Buffer): Buffer {
  const { key, iv } = trafficKeys(secret);
  const sealed = aeadSeal(key, iv, aad, plaintext);
  wipe(key, iv);
  return sealed;
}

/** The structure of a peer identity; a non-null delegation is refused (phase 2). */
function readIdentity(
  value: unknown,
  peerRole: 'initiator' | 'responder',
): Record<string, unknown> {
  const required = peerRole === 'responder' ? RESPONDER_IDENTITY : INITIATOR_IDENTITY;
  if (!isObject(value) || !hasExactly(value, required, ['delegation']))
    return fail('authentication_failed', 'the identity has unknown or missing members');
  if (value.delegation !== undefined && value.delegation !== null) {
    return fail(
      'mandate_verification_failed',
      'delegation is not supported by this implementation',
    );
  }
  if (
    !isAgentId(value.agent_id) ||
    !isObject(value.bundle) ||
    typeof value.signature_suite !== 'string'
  ) {
    return fail('authentication_failed', 'the identity is malformed');
  }
  if (peerRole === 'responder') {
    if (!isOfferList(value.accepted_signature_suites) || !isTier(value.resolved_security_tier)) {
      return fail('authentication_failed', 'the responder identity is malformed');
    }
  } else if (!isStringList(value.requested_capabilities)) {
    return fail('authentication_failed', 'requested_capabilities is not a list of strings');
  }
  return value;
}

/** A pq_over_classical composite signature with ed25519 and ml-dsa-65 components. */
function readAuth(value: unknown): CompositeSignature {
  const component = (c: unknown, alg: string) =>
    isObject(c) &&
    hasExactly(c, ['alg', 'kid', 'sig_b64']) &&
    c.alg === alg &&
    typeof c.kid === 'string' &&
    canonicalBase64(c.sig_b64, SIGNATURE_BYTES[alg]) !== undefined;
  if (
    !isObject(value) ||
    !hasExactly(value, ['binding', 'classical', 'pq']) ||
    value.binding !== 'pq_over_classical' ||
    !component(value.classical, 'ed25519') ||
    !component(value.pq, 'ml-dsa-65')
  ) {
    return fail(
      'authentication_failed',
      'auth is not an ed25519 + ml-dsa-65 pq_over_classical composite signature',
    );
  }
  return value as unknown as CompositeSignature;
}

// ── Peer authentication (contract § 7, rules 1–7) ──

const HANDSHAKE_VERIFIER_POLICY: VerifierPolicy = Object.freeze({
  ...DEFAULT_VERIFIER_POLICY,
  default_mode: 'hybrid_required',
  risk_overrides: Object.freeze({
    low: 'hybrid_required',
    medium: 'hybrid_required',
    high: 'hybrid_required',
  }),
  allow_v1_bundles: false,
}) as VerifierPolicy;

interface ResolvedPolicy {
  trust: PrincipalTrustStore;
  revocation: R2RevocationSource;
  maxRevocationAgeSeconds: number;
  maxBundleLifetimeSeconds: number;
  clockSkewSeconds: number;
  allowedAgentIds?: Readonly<Record<string, readonly string[]>>;
  maxSessionLifetimeSeconds?: number;
  now: () => number;
}

function resolvePolicy(policy: R2PeerPolicy): ResolvedPolicy {
  if (!isObject(policy)) throw new TypeError('policy must be an object');
  if (typeof policy.revocation !== 'function')
    throw new TypeError('policy.revocation must be a function');
  const seconds = (
    v: unknown,
    fallback: number | undefined,
    name: string,
    max = Number.MAX_SAFE_INTEGER,
  ) => {
    if (v === undefined) return fallback;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > max)
      throw new TypeError(`policy.${name} must be an integer in [0, ${max}]`);
    return v;
  };
  if (
    policy.allowedAgentIds !== undefined &&
    (!isObject(policy.allowedAgentIds) ||
      !Object.values(policy.allowedAgentIds).every(isStringList))
  ) {
    throw new TypeError('policy.allowedAgentIds must map human_id to lists of agent_id');
  }
  if (policy.now !== undefined && typeof policy.now !== 'function')
    throw new TypeError('policy.now must be a function');
  return {
    trust: createPrincipalTrustStore(policy.trust),
    revocation: policy.revocation,
    maxRevocationAgeSeconds: seconds(
      policy.maxRevocationAgeSeconds,
      R2_DEFAULTS.maxRevocationAgeSeconds,
      'maxRevocationAgeSeconds',
    ) as number,
    maxBundleLifetimeSeconds: seconds(
      policy.maxBundleLifetimeSeconds,
      R2_DEFAULTS.maxBundleLifetimeSeconds,
      'maxBundleLifetimeSeconds',
    ) as number,
    clockSkewSeconds: seconds(
      policy.clockSkewSeconds,
      R2_DEFAULTS.clockSkewSeconds,
      'clockSkewSeconds',
      30,
    ) as number,
    allowedAgentIds: policy.allowedAgentIds,
    maxSessionLifetimeSeconds: seconds(
      policy.maxSessionLifetimeSeconds,
      undefined,
      'maxSessionLifetimeSeconds',
    ),
    now: policy.now ?? Date.now,
  };
}

/** Random bytes for a party: the system CSPRNG, or the test hook's source when one is set. */
function randomFor(party: object): (length: number) => Buffer {
  return (length) => {
    const source = TEST_HOOKS.get(party)?.random;
    if (!source) return randomBytes(length);
    const bytes = source(length);
    if (!(bytes instanceof Uint8Array) || bytes.length !== length)
      throw new TypeError(`random must return ${length} bytes`);
    return Buffer.from(bytes);
  };
}

function checkLocal(local: R2LocalIdentity, where: string): void {
  const bundle =
    isObject(local) && isObject(local.signedBundle)
      ? (local.signedBundle as unknown as Record<string, unknown>).bundle
      : undefined;
  const payload = (artifact: string) =>
    isObject(bundle) && isObject(bundle[artifact])
      ? (bundle[artifact] as Record<string, unknown>).payload
      : undefined;
  const rpr = payload('responsible_principal_record');
  const passport = payload('agent_passport');
  if (
    !isObject(rpr) ||
    !isObject(passport) ||
    rpr.human_id !== local.humanId ||
    passport.agent_id !== local.agentId
  ) {
    throw new TypeError(
      `${where}: humanId and agentId must be the signed bundle's RPR human_id and passport agent_id`,
    );
  }
  for (const key of [local.classicalKey, local.pqKey]) {
    if (
      !isObject(key) ||
      typeof key.kid !== 'string' ||
      typeof key.secretKeyB64 !== 'string' ||
      typeof key.publicKeyB64 !== 'string'
    ) {
      throw new TypeError(
        `${where}: classicalKey and pqKey must be {kid, secretKeyB64, publicKeyB64}`,
      );
    }
  }
}

/** Rule 4: a passport key with this kid and alg, active, kid derived from it, inside its validity window. */
function handshakeKey(
  keys: unknown,
  kid: string,
  alg: string,
  now: number,
  skewMs: number,
): KeyEntry {
  const entry = Array.isArray(keys)
    ? (keys as unknown[]).find((k) => isObject(k) && k.kid === kid)
    : undefined;
  const reject = (why: string) =>
    fail('authentication_failed', `the ${alg} handshake key ${printable(kid)} ${why}`);
  if (!isObject(entry)) return reject('is not a key of the passport');
  if (entry.alg !== alg) return reject(`is ${printable(entry.alg)}`);
  if (entry.status !== 'active') return reject(`is ${printable(entry.status)}`);
  const created = parseRfc3339(entry.created_at);
  if (created === undefined || created > now + skewMs) return reject('is not valid yet');
  if (entry.expires_at !== undefined && entry.expires_at !== null) {
    const expires = parseRfc3339(entry.expires_at);
    if (expires === undefined || expires <= now) return reject('has expired');
  }
  const bytes = canonicalB64Bytes(entry.public_key_b64);
  if (!bytes || bytes.length !== PUBLIC_KEY_BYTES[alg] || deriveKid(alg, bytes) !== kid)
    return reject('is not derived from its public key');
  return entry as unknown as KeyEntry;
}

interface AuthenticatedPeer {
  info: R2PeerInfo;
  subjects: RevocationSubjects;
  revocationCheckedAt: number;
  /** The end of the peer's credentials (bundle, handshake keys) and of the local lifetime cap. */
  expiresAt: number;
}

interface AuthenticateInput {
  registry: AlgorithmRegistry;
  policy: ResolvedPolicy;
  now: number;
  identity: Record<string, unknown>;
  auth: CompositeSignature;
  peerRole: 'initiator' | 'responder';
  /** TH(3) or TH(7). */
  signedTh: Buffer;
  /** The sender's handshake traffic secret and TH(4) or TH(8). */
  finishedSecret: Buffer;
  finishedTh: Buffer;
  finished: Buffer;
  localAgentId: string;
  expected?: R2Pair;
  accept?: (peer: R2PeerInfo) => boolean | Promise<boolean>;
}

/** Rules 1–7 in order; failures map to admission_failed (1, 2, 6, 7) or authentication_failed (3, 4, 5). */
async function authenticatePeer(a: AuthenticateInput): Promise<AuthenticatedPeer> {
  const { policy, now, identity, auth } = a;
  const signedBundle = identity.bundle as unknown as SignedBundleV2;

  // 1. The bundle verifies in hybrid_required.
  const verification = await verifySignedBundleV2(
    signedBundle,
    a.registry,
    HANDSHAKE_VERIFIER_POLICY,
    { now },
  );
  if (!verification.verified || verification.details?.verification_mode !== 'hybrid_required') {
    fail(
      'admission_failed',
      `the peer bundle does not verify in hybrid_required: ${verification.errors.slice(0, 3).join('; ')}`,
    );
  }

  // 2. Its principal is trusted.
  const admission = evaluateAdmissionV2({ signedBundle, verification, trust: policy.trust, now });
  if (admission.principal_trust !== 'trusted') {
    fail(
      'admission_failed',
      `the peer principal is not trusted: ${admission.errors.map((e) => e.code).join(', ')}`,
    );
  }

  // 3. The pair.
  const bundle = signedBundle.bundle;
  const humanId = (
    bundle.responsible_principal_record.payload as unknown as Record<string, unknown>
  ).human_id as string;
  const passport = bundle.agent_passport.payload as unknown as Record<string, unknown>;
  const agentId = passport.agent_id as string;
  if (identity.agent_id !== agentId)
    fail('authentication_failed', 'identity.agent_id is not the passport agent_id');
  if (a.expected && (a.expected.humanId !== humanId || a.expected.agentId !== agentId)) {
    fail('authentication_failed', `the peer is (${printable(humanId)}, ${printable(agentId)}), not the expected pair`);
  }
  const allowed = policy.allowedAgentIds;
  if (allowed && Object.hasOwn(allowed, humanId) && !allowed[humanId].includes(agentId)) {
    fail('authentication_failed', `principal ${printable(humanId)} may not use agent_id ${printable(agentId)}`);
  }
  const info: R2PeerInfo = {
    humanId,
    agentId,
    signedBundle,
    capabilities: isStringList(passport.capabilities) ? [...passport.capabilities] : [],
    requestedCapabilities:
      a.peerRole === 'initiator' ? [...(identity.requested_capabilities as string[])] : [],
    classicalKid: auth.classical.kid,
    pqKid: (auth.pq as NonNullable<CompositeSignature['pq']>).kid,
  };

  // 4. The handshake keys.
  const skewMs = policy.clockSkewSeconds * 1000;
  const classicalKey = handshakeKey(passport.keys, info.classicalKid, 'ed25519', now, skewMs);
  const pqKey = handshakeKey(passport.keys, info.pqKid, 'ml-dsa-65', now, skewMs);

  // 5. The composite signature and Finished.
  const payload = canonicalBytes(
    signaturePayload(a.peerRole, humanId, agentId, a.signedTh, info.classicalKid, info.pqKid),
  );
  let signed = false;
  try {
    const result = await compositeVerify(
      a.registry,
      A2A_HANDSHAKE_CONTEXT,
      payload,
      auth,
      classicalKey.public_key_b64,
      pqKey.public_key_b64,
    );
    signed = result.valid && result.classical_valid && result.pq_valid;
  } catch {
    signed = false;
  }
  if (!signed) fail('authentication_failed', 'the handshake signature does not verify');
  const expectedFinished = finishedMac(a.finishedSecret, a.finishedTh);
  const finishedOk = constantTimeEqual(expectedFinished, a.finished);
  wipe(expectedFinished);
  if (!finishedOk) fail('authentication_failed', 'Finished does not verify');

  // 6. The session window of the bundle and its audience.
  const manifest = bundle.manifest as unknown as Record<string, unknown>;
  const issued = parseRfc3339(manifest.session_issued_at);
  const expires = parseRfc3339(manifest.session_expires_at);
  if (issued === undefined || expires === undefined)
    fail('admission_failed', 'the peer bundle has no session_issued_at and session_expires_at');
  if ((issued as number) > now + skewMs)
    fail('admission_failed', 'the peer bundle session has not started');
  if ((expires as number) <= now) fail('admission_failed', 'the peer bundle session has expired');
  if ((expires as number) - (issued as number) > policy.maxBundleLifetimeSeconds * 1000) {
    fail(
      'admission_failed',
      `the peer bundle lasts more than ${policy.maxBundleLifetimeSeconds} s`,
    );
  }
  if (
    manifest.intended_verifier !== undefined &&
    manifest.intended_verifier !== null &&
    manifest.intended_verifier !== a.localAgentId
  ) {
    fail('admission_failed', 'the peer bundle is intended for another verifier');
  }

  // 7. Revocation of the agent, every verified signer key and both handshake keys.
  const base = revocationSubjects(signedBundle, verification);
  const subjects: RevocationSubjects = {
    agent_ids: base.agent_ids,
    kids: [...new Set([...base.kids, info.classicalKid, info.pqKid])].sort(),
  };
  let snapshot: RevocationSnapshot | null;
  try {
    snapshot = await policy.revocation({
      agent_ids: [...subjects.agent_ids],
      kids: [...subjects.kids],
    });
  } catch {
    snapshot = null; // a source that throws could not answer
  }
  const codes: string[] = [];
  revocationChecks(subjects, snapshot, policy.maxRevocationAgeSeconds, now, (code) =>
    codes.push(code),
  );
  if (codes.length > 0) fail('admission_failed', `revocation: ${[...new Set(codes)].join(', ')}`);

  // Last (contract § 13.1): the application decides only about an authenticated peer.
  if (a.accept && (await a.accept(info)) !== true)
    fail('authentication_failed', `the pair (${printable(humanId)}, ${printable(agentId)}) is not accepted`);

  const keyExpiry = (k: KeyEntry) =>
    k.expires_at ? (parseRfc3339(k.expires_at) as number) : Infinity;
  const cap =
    policy.maxSessionLifetimeSeconds !== undefined
      ? now + policy.maxSessionLifetimeSeconds * 1000
      : Infinity;
  return {
    info,
    subjects,
    revocationCheckedAt: parseRfc3339((snapshot as RevocationSnapshot).checked_at) as number,
    expiresAt: Math.min(expires as number, keyExpiry(classicalKey), keyExpiry(pqKey), cap),
  };
}

const secondsFloor = (ms: number) => Math.floor(ms / 1000) * 1000;

// ── Initiator ──

type InitiatorState = 'new' | 'hello_sent' | 'busy' | 'confirm_sent' | 'done' | 'failed';

interface InitiatorPending {
  sid: Buffer;
  master: Buffer;
  i2r: Buffer;
  r2i: Buffer;
  peer: AuthenticatedPeer;
  tier: R2SecurityTier;
}

/** The initiator of one handshake: hello() → onWelcome() → onEstablished(). */
export class R2Initiator {
  readonly #registry: AlgorithmRegistry;
  readonly #local: R2LocalIdentity;
  readonly #expected: R2Pair;
  readonly #policy: ResolvedPolicy;
  readonly #minTier: R2SecurityTier;
  readonly #requested: string[];
  readonly #random: (length: number) => Buffer;
  readonly #transcript = new R2Transcript();
  #state: InitiatorState = 'new';
  #seed: Buffer | null = null;
  #hello: Record<string, unknown> | null = null;
  #pending: InitiatorPending | null = null;

  constructor(options: R2InitiatorOptions) {
    checkLocal(options.local, 'createR2Initiator');
    if (
      !isObject(options.expectedPeer) ||
      !isAgentId(options.expectedPeer.agentId) ||
      typeof options.expectedPeer.humanId !== 'string'
    ) {
      throw new TypeError('createR2Initiator: expectedPeer must be {humanId, agentId}');
    }
    if (!isTier(options.minTier))
      throw new TypeError('createR2Initiator: minTier must be a security tier');
    const requested = options.requestedCapabilities ?? [];
    if (!isStringList(requested))
      throw new TypeError('createR2Initiator: requestedCapabilities must be a list of strings');
    this.#registry = options.registry;
    this.#local = options.local;
    this.#expected = {
      humanId: options.expectedPeer.humanId,
      agentId: options.expectedPeer.agentId,
    };
    this.#policy = resolvePolicy(options.policy);
    this.#minTier = options.minTier;
    this.#requested = [...requested];
    this.#random = randomFor(this);
  }

  #trace(name: string, value: Buffer): void {
    TEST_HOOKS.get(this)?.trace?.(name, Buffer.from(value));
  }

  /** The A2A_HELLO, as bytes. Called once. */
  hello(): Uint8Array {
    if (this.#state !== 'new') throw new Error('R2Initiator.hello: already called');
    this.#seed = this.#random(XWING_SEED_BYTES);
    const nonce = hex(this.#random(32));
    const hello = {
      type: 'A2A_HELLO',
      protocols: [R2_PROTOCOL],
      suites: [R2_SUITE],
      signature_suites: [R2_SIGNATURE_SUITE],
      kem_share: { suite: R2_SUITE, public_key_b64: b64(xwingPublicKey(this.#seed)) },
      nonce,
      responder_agent_id: this.#expected.agentId,
      min_security_tier: this.#minTier,
      extensions: {},
    };
    const bytes = canonicalBytes(hello);
    this.#hello = hello;
    this.#trace('TH1', this.#transcript.add(bytes));
    this.#state = 'hello_sent';
    return bytes;
  }

  /**
   * Processes A2A_WELCOME (or an A2A_REJECT) and returns A2A_CONFIRM. Throws R2HandshakeError; the
   * initiator never answers a failure (it aborts).
   */
  async onWelcome(bytes: Uint8Array): Promise<Uint8Array> {
    if (this.#state !== 'hello_sent')
      throw new Error('R2Initiator.onWelcome: not expecting A2A_WELCOME');
    this.#state = 'busy';
    try {
      const confirm = await this.#welcome(bytes);
      this.#state = 'confirm_sent';
      return confirm;
    } catch (e) {
      this.#abort();
      throw e;
    }
  }

  async #welcome(bytes: Uint8Array): Promise<Uint8Array> {
    const hooks = TEST_HOOKS.get(this);
    const now = this.#policy.now();
    const hello = this.#hello as Record<string, unknown>;
    const message = ingestMessage(bytes, R2_DEFAULTS.maxHandshakeMessageBytes);
    if (!message || !isObject(message.value))
      return fail('unsupported_protocol', 'A2A_WELCOME is not one JSON object within 1 MiB');
    const w = message.value;
    if (w.type === 'A2A_REJECT') return peerRejected(w);
    if (w.type !== 'A2A_WELCOME' || !hasExactly(w, WELCOME_MEMBERS, ['extensions'])) {
      return fail('unsupported_protocol', 'not an A2A_WELCOME of dcp-a2a/r2');
    }
    if (w.protocol !== R2_PROTOCOL)
      return fail('unsupported_protocol', `the responder chose ${printable(w.protocol)}`);
    if (w.suite !== (hello.kem_share as Record<string, unknown>).suite)
      return fail('unsupported_suite', 'the suite is not the one of kem_share');
    if (!isLowerHex64(w.nonce) || (w.extensions !== undefined && !isObject(w.extensions))) {
      return fail('unsupported_protocol', 'A2A_WELCOME is malformed');
    }
    const ciphertext = canonicalBase64(w.kem_ciphertext_b64, XWING_CIPHERTEXT_BYTES);
    if (!ciphertext)
      return fail('unsupported_suite', 'kem_ciphertext_b64 is not 1120 bytes of canonical base64');

    const clear = { ...w };
    delete clear.sealed_b64;
    const th2 = this.#transcript.add(canonicalBytes(clear));
    this.#trace('TH2', th2);

    let ss: Buffer;
    try {
      ss = xwingDecapsulate(ciphertext, this.#seed as Buffer);
    } catch (e) {
      if (e instanceof R2KemError)
        return fail('authentication_failed', `X-Wing decapsulation refused: ${e.message}`);
      throw e;
    } finally {
      wipe(this.#seed);
      this.#seed = null;
    }
    this.#trace('ss', ss);
    const hs = handshakeSecrets(ss, th2);
    wipe(ss);
    this.#trace('HS', hs.handshakeSecret);
    this.#trace('hs_i2r', hs.i2r);
    this.#trace('hs_r2i', hs.r2i);
    try {
      // The responder's sealed part.
      const sealed = openSealed(hs.r2i, th2, w.sealed_b64);
      const identity = readIdentity(sealed.identity, 'responder');
      if (
        identity.signature_suite !== R2_SIGNATURE_SUITE ||
        !(hello.signature_suites as string[]).includes(identity.signature_suite)
      ) {
        fail('authentication_failed', 'the responder signature suite was not offered');
      }
      if (
        !(identity.accepted_signature_suites as string[]).includes(
          identity.signature_suite as string,
        )
      ) {
        fail('authentication_failed', 'the responder does not accept its own signature suite');
      }
      const tier = identity.resolved_security_tier as R2SecurityTier;
      if (tier !== maxTier(this.#minTier, tier))
        fail('authentication_failed', `the resolved tier ${printable(tier)} is below ${this.#minTier}`);
      const auth = readAuth(sealed.auth);
      const finished = canonicalBase64(sealed.finished_b64, 32);
      if (!finished)
        return fail('authentication_failed', 'finished_b64 is not 32 bytes of canonical base64');
      const th3 = this.#transcript.add(canonicalBytes(identity));
      const th4 = this.#transcript.add(canonicalBytes(auth));
      this.#trace('TH3', th3);
      this.#trace('TH4', th4);
      const peer = await authenticatePeer({
        registry: this.#registry,
        policy: this.#policy,
        now,
        identity,
        auth,
        peerRole: 'responder',
        signedTh: th3,
        finishedSecret: hs.r2i,
        finishedTh: th4,
        finished,
        localAgentId: this.#local.agentId,
        expected: this.#expected,
      });
      this.#trace('finished_R', finished);
      this.#trace('TH5', this.#transcript.add(finished));

      // A2A_CONFIRM.
      const clearConfirm = { type: 'A2A_CONFIRM', protocol: R2_PROTOCOL };
      const th6 = this.#transcript.add(canonicalBytes(clearConfirm));
      this.#trace('TH6', th6);
      let ownIdentity: Record<string, unknown> = {
        agent_id: this.#local.agentId,
        bundle: this.#local.signedBundle,
        signature_suite: R2_SIGNATURE_SUITE,
        requested_capabilities: [...this.#requested],
      };
      if (hooks?.identity) ownIdentity = hooks.identity(ownIdentity);
      const th7 = this.#transcript.add(canonicalBytes(ownIdentity));
      this.#trace('TH7', th7);
      const ownAuth = await signTranscript(this.#registry, this.#local, 'initiator', th7, hooks);
      const th8 = this.#transcript.add(canonicalBytes(ownAuth));
      this.#trace('TH8', th8);
      const finishedI = finishedMac(hs.i2r, th8);
      this.#trace('finished_I', finishedI);
      const th9 = this.#transcript.add(finishedI);
      this.#trace('TH9', th9);
      const written = hooks?.finished ? hooks.finished(finishedI) : finishedI;
      let plaintext = canonicalBytes({
        identity: ownIdentity,
        auth: ownAuth,
        finished_b64: b64(written),
      });
      if (hooks?.plaintext) plaintext = hooks.plaintext(plaintext);
      const confirm = canonicalBytes({
        ...clearConfirm,
        sealed_b64: b64(seal(hs.i2r, th6, plaintext)),
      });

      // Application secrets: the initiator keeps them until `established`.
      const master = masterSecret(hs.handshakeSecret);
      const app = applicationSecrets(master, th9);
      const sid = sessionIdBytes(master, th9);
      this.#trace('MS', master);
      this.#trace('ap_i2r', app.i2r);
      this.#trace('ap_r2i', app.r2i);
      this.#trace('sid', sid);
      this.#pending = { sid, master, i2r: app.i2r, r2i: app.r2i, peer, tier };
      return confirm;
    } finally {
      wipe(hs.handshakeSecret, hs.i2r, hs.r2i);
    }
  }

  /** Processes the `established` record (or an A2A_REJECT) and returns the session. Throws R2HandshakeError. */
  onEstablished(bytes: Uint8Array): R2Session {
    if (this.#state !== 'confirm_sent')
      throw new Error('R2Initiator.onEstablished: not expecting the established record');
    this.#state = 'busy';
    const pending = this.#pending as InitiatorPending;
    let session: R2Session | undefined;
    try {
      const message = ingestMessage(bytes, R2_DEFAULTS.maxRecordMessageBytes);
      if (message && isObject(message.value) && message.value.type === 'A2A_REJECT')
        peerRejected(message.value);
      session = r2NewSession({
        role: 'initiator',
        sid: pending.sid,
        master: pending.master,
        i2r: pending.i2r,
        r2i: pending.r2i,
        peer: { humanId: pending.peer.info.humanId, agentId: pending.peer.info.agentId },
        resolvedSecurityTier: pending.tier,
        acceptedCapabilities: [],
        expiresAt: pending.peer.expiresAt,
        rekeyInterval: R2_DEFAULTS.rekeyInterval,
        revocationSubjects: pending.peer.subjects,
        revocationSource: this.#policy.revocation,
        revocationCheckedAt: pending.peer.revocationCheckedAt,
        maxRevocationAgeSeconds: this.#policy.maxRevocationAgeSeconds,
        now: this.#policy.now,
        random: this.#random,
      });
      let opened: { body: Record<string, unknown> };
      try {
        opened = r2OpenEstablished(session, bytes);
      } catch (e) {
        return fail(
          'authentication_failed',
          `the established record is refused: ${(e as Error).message}`,
        );
      }
      const body = opened.body;
      const accepted = body.accepted_capabilities;
      const expires =
        typeof body.session_expires_at === 'string' && RFC3339_UTC.test(body.session_expires_at)
          ? parseRfc3339(body.session_expires_at)
          : undefined;
      if (
        !hasExactly(body, ESTABLISHED_MEMBERS) ||
        body.session_id !== session.sessionId ||
        body.resolved_security_tier !== pending.tier ||
        !isStringList(accepted) ||
        new Set(accepted).size !== accepted.length ||
        !accepted.every((c) => this.#requested.includes(c)) ||
        typeof body.rekey_interval !== 'number' ||
        !Number.isInteger(body.rekey_interval) ||
        body.rekey_interval < 1 ||
        body.rekey_interval > R2_DEFAULTS.maxRecordsPerKey ||
        expires === undefined
      ) {
        return fail('authentication_failed', 'the established body does not match the handshake');
      }
      r2Adopt(session, accepted, body.rekey_interval, expires);
      this.#state = 'done';
      return session;
    } catch (e) {
      if (session) r2Discard(session);
      this.#abort();
      throw e;
    } finally {
      wipe(pending.sid, pending.master, pending.i2r, pending.r2i);
      this.#pending = null;
    }
  }

  #abort(): void {
    this.#state = 'failed';
    wipe(this.#seed);
    this.#seed = null;
    if (this.#pending)
      wipe(this.#pending.sid, this.#pending.master, this.#pending.i2r, this.#pending.r2i);
    this.#pending = null;
  }
}

// ── Responder ──

type ResponderState = 'new' | 'busy' | 'welcome_sent' | 'done' | 'failed';

interface ResponderPending {
  local: R2LocalIdentity;
  hs: ReturnType<typeof handshakeSecrets>;
  tier: R2SecurityTier;
}

/** The responder of one handshake (one connection): onHello() → onConfirm(). */
export class R2Responder {
  readonly #registry: AlgorithmRegistry;
  readonly #locals: ReadonlyMap<string, R2LocalIdentity>;
  readonly #policy: ResolvedPolicy;
  readonly #minTier: R2SecurityTier;
  readonly #acceptPeer?: R2ResponderOptions['acceptPeer'];
  readonly #acceptCapabilities?: R2ResponderOptions['acceptCapabilities'];
  readonly #random: (length: number) => Buffer;
  readonly #transcript = new R2Transcript();
  #state: ResponderState = 'new';
  #pending: ResponderPending | null = null;

  constructor(options: R2ResponderOptions) {
    const entries =
      options.locals instanceof Map
        ? [...options.locals]
        : isObject(options.locals)
          ? Object.entries(options.locals)
          : null;
    if (!entries || entries.length === 0)
      throw new TypeError('createR2Responder: locals must map agent_id to local identities');
    for (const [agentId, local] of entries) {
      checkLocal(local, 'createR2Responder');
      if (local.agentId !== agentId)
        throw new TypeError(`createR2Responder: locals[${agentId}] is agent ${local.agentId}`);
    }
    if (!isTier(options.minTier))
      throw new TypeError('createR2Responder: minTier must be a security tier');
    if (options.acceptPeer !== undefined && typeof options.acceptPeer !== 'function')
      throw new TypeError('acceptPeer must be a function');
    if (
      options.acceptCapabilities !== undefined &&
      typeof options.acceptCapabilities !== 'function'
    ) {
      throw new TypeError('acceptCapabilities must be a function');
    }
    this.#registry = options.registry;
    this.#locals = new Map(entries);
    this.#policy = resolvePolicy(options.policy);
    this.#minTier = options.minTier;
    this.#acceptPeer = options.acceptPeer;
    this.#acceptCapabilities = options.acceptCapabilities;
    this.#random = randomFor(this);
  }

  #trace(name: string, value: Buffer): void {
    TEST_HOOKS.get(this)?.trace?.(name, Buffer.from(value));
  }

  /** Processes A2A_HELLO: A2A_WELCOME, or A2A_REJECT with its code. Called once. */
  async onHello(bytes: Uint8Array): Promise<R2HelloResult> {
    if (this.#state !== 'new') throw new Error('R2Responder.onHello: already called');
    this.#state = 'busy';
    try {
      const welcome = await this.#hello(bytes);
      this.#state = 'welcome_sent';
      return { kind: 'welcome', bytes: welcome };
    } catch (e) {
      this.#abort();
      if (e instanceof R2HandshakeError) return rejectResult(e);
      throw e;
    }
  }

  async #hello(bytes: Uint8Array): Promise<Buffer> {
    const hooks = TEST_HOOKS.get(this);
    const message = ingestMessage(bytes, R2_DEFAULTS.maxHandshakeMessageBytes);
    if (!message || !isObject(message.value))
      return fail('unsupported_protocol', 'A2A_HELLO is not one JSON object within 1 MiB');
    const h = message.value;
    if (h.type !== 'A2A_HELLO') return fail('unsupported_protocol', 'not an A2A_HELLO');
    if (Object.hasOwn(h, 'protocol_version') || !Object.hasOwn(h, 'protocols')) {
      return fail(
        'unsupported_protocol',
        'an r1 HELLO (protocol_version, or no protocols): r1 is never spoken',
      );
    }
    const share = h.kem_share;
    if (
      !hasExactly(h, HELLO_MEMBERS, ['extensions']) ||
      !isOfferList(h.protocols) ||
      !isOfferList(h.suites) ||
      !isOfferList(h.signature_suites) ||
      !isObject(share) ||
      !hasExactly(share, ['public_key_b64', 'suite']) ||
      typeof share.suite !== 'string' ||
      typeof share.public_key_b64 !== 'string' ||
      !isLowerHex64(h.nonce) ||
      !isTier(h.min_security_tier) ||
      (h.extensions !== undefined && !isObject(h.extensions))
    ) {
      return fail('unsupported_protocol', 'A2A_HELLO is malformed');
    }
    if (!h.protocols.includes(R2_PROTOCOL))
      return fail('unsupported_protocol', 'dcp-a2a/r2 is not offered');
    if (share.suite !== R2_SUITE || !h.suites.includes(R2_SUITE))
      return fail('unsupported_suite', 'kem_share is not XWING_SHA256_AES256GCM');
    const publicKey = canonicalBase64(share.public_key_b64, XWING_PUBLIC_KEY_BYTES);
    if (!publicKey)
      return fail(
        'unsupported_suite',
        'kem_share.public_key_b64 is not 1216 bytes of canonical base64',
      );
    // Contract § 12.3: a malformed responder_agent_id is an unknown agent.
    const local = isAgentId(h.responder_agent_id)
      ? this.#locals.get(h.responder_agent_id)
      : undefined;
    if (!local) return fail('unknown_agent', 'responder_agent_id is not hosted here');
    if (!h.signature_suites.includes(R2_SIGNATURE_SUITE))
      return fail('unsupported_suite', 'no signature suite in common');

    const nonce = hex(this.#random(32));
    const eseed = this.#random(XWING_ENCAPSULATION_SEED_BYTES);
    let kem: { ciphertext: Buffer; sharedSecret: Buffer };
    try {
      kem = xwingEncapsulate(publicKey, eseed);
    } catch (e) {
      if (e instanceof R2KemError)
        return fail('unsupported_suite', `the X-Wing key share is refused: ${e.message}`);
      throw e;
    } finally {
      wipe(eseed);
    }
    this.#trace('TH1', this.#transcript.add(message.canonical));
    const clear = {
      type: 'A2A_WELCOME',
      protocol: R2_PROTOCOL,
      suite: R2_SUITE,
      nonce,
      kem_ciphertext_b64: b64(kem.ciphertext),
      extensions: {},
    };
    const th2 = this.#transcript.add(canonicalBytes(clear));
    this.#trace('TH2', th2);
    this.#trace('ss', kem.sharedSecret);
    const hs = handshakeSecrets(kem.sharedSecret, th2);
    wipe(kem.sharedSecret);
    this.#trace('HS', hs.handshakeSecret);
    this.#trace('hs_i2r', hs.i2r);
    this.#trace('hs_r2i', hs.r2i);
    this.#pending = { local, hs, tier: maxTier(h.min_security_tier, this.#minTier) };

    let identity: Record<string, unknown> = {
      agent_id: local.agentId,
      bundle: local.signedBundle,
      signature_suite: R2_SIGNATURE_SUITE,
      accepted_signature_suites: [R2_SIGNATURE_SUITE],
      resolved_security_tier: this.#pending.tier,
    };
    if (hooks?.identity) identity = hooks.identity(identity);
    const th3 = this.#transcript.add(canonicalBytes(identity));
    this.#trace('TH3', th3);
    const auth = await signTranscript(this.#registry, local, 'responder', th3, hooks);
    const th4 = this.#transcript.add(canonicalBytes(auth));
    this.#trace('TH4', th4);
    const finished = finishedMac(hs.r2i, th4);
    this.#trace('finished_R', finished);
    this.#trace('TH5', this.#transcript.add(finished));
    const written = hooks?.finished ? hooks.finished(finished) : finished;
    let plaintext = canonicalBytes({ identity, auth, finished_b64: b64(written) });
    if (hooks?.plaintext) plaintext = hooks.plaintext(plaintext);
    return canonicalBytes({ ...clear, sealed_b64: b64(seal(hs.r2i, th2, plaintext)) });
  }

  /**
   * Processes A2A_CONFIRM: the session and its `established` record, or A2A_REJECT with its code
   * (authentication_failed, admission_failed or mandate_verification_failed).
   */
  async onConfirm(bytes: Uint8Array): Promise<R2ConfirmResult> {
    if (this.#state !== 'welcome_sent')
      throw new Error('R2Responder.onConfirm: not expecting A2A_CONFIRM');
    this.#state = 'busy';
    try {
      const result = await this.#confirm(bytes);
      this.#state = 'done';
      return { kind: 'established', ...result };
    } catch (e) {
      this.#abort();
      if (e instanceof R2HandshakeError && e.fromPeer)
        return { kind: 'peer_rejected', code: e.code };
      if (e instanceof R2HandshakeError) return rejectResult(e);
      throw e;
    }
  }

  async #confirm(bytes: Uint8Array): Promise<{ bytes: Uint8Array; session: R2Session }> {
    const { local, hs, tier } = this.#pending as ResponderPending;
    const now = this.#policy.now();
    const message = ingestMessage(bytes, R2_DEFAULTS.maxHandshakeMessageBytes);
    if (!message || !isObject(message.value))
      return fail('authentication_failed', 'A2A_CONFIRM is not one JSON object within 1 MiB');
    const c = message.value;
    if (c.type === 'A2A_REJECT') return peerRejected(c); // ends the handshake; nothing is answered
    if (c.type !== 'A2A_CONFIRM' || !hasExactly(c, CONFIRM_MEMBERS) || c.protocol !== R2_PROTOCOL) {
      return fail('authentication_failed', 'not an A2A_CONFIRM of dcp-a2a/r2');
    }
    const clear = { ...c };
    delete clear.sealed_b64;
    const th6 = this.#transcript.add(canonicalBytes(clear));
    this.#trace('TH6', th6);
    const sealed = openSealed(hs.i2r, th6, c.sealed_b64);
    const identity = readIdentity(sealed.identity, 'initiator');
    if (identity.signature_suite !== R2_SIGNATURE_SUITE)
      fail('authentication_failed', 'the initiator signature suite is not accepted');
    const auth = readAuth(sealed.auth);
    const finished = canonicalBase64(sealed.finished_b64, 32);
    if (!finished)
      return fail('authentication_failed', 'finished_b64 is not 32 bytes of canonical base64');
    const th7 = this.#transcript.add(canonicalBytes(identity));
    const th8 = this.#transcript.add(canonicalBytes(auth));
    this.#trace('TH7', th7);
    this.#trace('TH8', th8);
    const peer = await authenticatePeer({
      registry: this.#registry,
      policy: this.#policy,
      now,
      identity,
      auth,
      peerRole: 'initiator',
      signedTh: th7,
      finishedSecret: hs.i2r,
      finishedTh: th8,
      finished,
      localAgentId: local.agentId,
      accept: this.#acceptPeer,
    });
    this.#trace('finished_I', finished);
    const th9 = this.#transcript.add(finished);
    this.#trace('TH9', th9);

    const master = masterSecret(hs.handshakeSecret);
    const app = applicationSecrets(master, th9);
    const sid = sessionIdBytes(master, th9);
    this.#trace('MS', master);
    this.#trace('ap_i2r', app.i2r);
    this.#trace('ap_r2i', app.r2i);
    this.#trace('sid', sid);
    const granted = this.#acceptCapabilities
      ? this.#acceptCapabilities(peer.info)
      : peer.info.requestedCapabilities.filter((cap) => peer.info.capabilities.includes(cap));
    if (!isStringList(granted))
      throw new TypeError('acceptCapabilities must return a list of strings');
    const accepted = [...new Set(granted)].filter((cap) =>
      peer.info.requestedCapabilities.includes(cap),
    );
    const expiresAt = secondsFloor(peer.expiresAt);
    const session = r2NewSession({
      role: 'responder',
      sid,
      master,
      i2r: app.i2r,
      r2i: app.r2i,
      peer: { humanId: peer.info.humanId, agentId: peer.info.agentId },
      resolvedSecurityTier: tier,
      acceptedCapabilities: accepted,
      expiresAt,
      rekeyInterval: R2_DEFAULTS.rekeyInterval,
      revocationSubjects: peer.subjects,
      revocationSource: this.#policy.revocation,
      revocationCheckedAt: peer.revocationCheckedAt,
      maxRevocationAgeSeconds: this.#policy.maxRevocationAgeSeconds,
      now: this.#policy.now,
      random: this.#random,
    });
    wipe(master, app.i2r, app.r2i, sid);
    const established = r2SendEstablished(session, {
      session_id: session.sessionId,
      accepted_capabilities: accepted,
      resolved_security_tier: tier,
      rekey_interval: R2_DEFAULTS.rekeyInterval,
      session_expires_at: rfc3339Seconds(expiresAt),
    });
    this.#wipePending();
    return { bytes: established, session };
  }

  #wipePending(): void {
    if (this.#pending)
      wipe(this.#pending.hs.handshakeSecret, this.#pending.hs.i2r, this.#pending.hs.r2i);
    this.#pending = null;
  }

  #abort(): void {
    this.#state = 'failed';
    this.#wipePending();
  }
}

/** The initiator of one `dcp-a2a/r2` handshake. */
export function createR2Initiator(options: R2InitiatorOptions): R2Initiator {
  return new R2Initiator(options);
}

/** The responder of one `dcp-a2a/r2` handshake (one per connection). */
export function createR2Responder(options: R2ResponderOptions): R2Responder {
  return new R2Responder(options);
}
