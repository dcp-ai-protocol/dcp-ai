/**
 * DCP v2.0 Bundle Signer — composite-signs the manifest.
 *
 * The bundle-level signature covers `canonical(manifest)` only, not the
 * entire bundle. This keeps the signed payload compact (~300 bytes) regardless
 * of bundle size.
 */

import type {
  CitizenshipBundleV2,
  SignedBundleV2,
  BundleSignatureV2,
  SignerType,
  IntentV2,
  PolicyDecisionV2,
} from '../types/v2.js';
import type { CompositeKeyPair } from '../core/composite-ops.js';
import { compositeSign, classicalOnlySign } from '../core/composite-ops.js';
import type { CompositeKeyInfo } from '../core/composite-ops.js';
import { AlgorithmRegistry } from '../core/crypto-registry.js';
import { DCP_CONTEXTS } from '../core/domain-separation.js';
import { canonicalizeV2 } from '../core/canonicalize.js';
import { sha256Hex } from '../core/dual-hash.js';
import { computeSecurityTier } from '../core/security-tier.js';
import { defaultSessionDurationSeconds } from '../core/session-nonce.js';

export interface SignBundleV2Options {
  registry: AlgorithmRegistry;
  signerType: SignerType;
  signerId: string;
  keys: CompositeKeyPair;
  dualHash?: boolean;
  /**
   * The session expiry signed into the manifest (`session_expires_at`, RFC 3339).
   * Omitted (or an empty string): a manifest without `session_expires_at` gets the
   * signing time plus the default duration of the bundle's security tier, the tier
   * a verifier computes from the intent and the policy decision (routine 86400 s,
   * standard 14400 s, elevated 3600 s, maximum 900 s); a manifest that has one keeps
   * it. A string: that expiry. `null`: no default expiry, the manifest keeps what it has.
   */
  sessionExpiresAt?: string | null;
  intendedVerifier?: string;
}

export interface SignBundleV2ClassicalOnlyOptions {
  registry: AlgorithmRegistry;
  signerType: SignerType;
  signerId: string;
  key: CompositeKeyInfo;
  /** As in {@link SignBundleV2Options.sessionExpiresAt}: omitted, the tier's default expiry; `null`, none. */
  sessionExpiresAt?: string | null;
}

/**
 * The session window written into the manifest before it is signed. An explicit
 * expiry replaces the manifest's; with none given (undefined or ''), a manifest
 * without one gets `now` plus the default duration of the security tier the
 * verifier computes (computeSecurityTier over the intent and the policy decision;
 * a missing artifact counts as an empty one, which fails closed to elevated);
 * `null` adds nothing. A manifest with an expiry then gets the signed session
 * start a maximum session duration is measured from (V2-4), unless it has one.
 * An empty session field in the manifest counts as absent and is removed.
 */
function setSessionWindow(bundle: CitizenshipBundleV2, sessionExpiresAt: string | null | undefined): void {
  const now = Date.now();
  const manifest = bundle.manifest;
  // An empty (or null) session field counts as absent, as it does in Go.
  for (const field of ['session_expires_at', 'session_issued_at'] as const) {
    if (field in manifest && !manifest[field]) delete manifest[field];
  }
  if (sessionExpiresAt) {
    manifest.session_expires_at = sessionExpiresAt;
  } else if (sessionExpiresAt !== null && !manifest.session_expires_at) {
    const tier = computeSecurityTier(
      (bundle.intent?.payload ?? {}) as IntentV2,
      (bundle.policy_decision?.payload ?? {}) as PolicyDecisionV2,
    );
    manifest.session_expires_at = new Date(now + defaultSessionDurationSeconds(tier) * 1000).toISOString();
  }
  if (manifest.session_expires_at) manifest.session_issued_at ??= new Date(now).toISOString();
}

/**
 * The bundle signer is the responsible principal (spec/VERIFICATION.md V2-6):
 * a verifier rejects a signer.id other than the RPR's human_id.
 */
function assertPrincipalSigner(bundle: CitizenshipBundleV2, signerId: string): void {
  const humanId = (bundle.responsible_principal_record?.payload as { human_id?: unknown } | undefined)?.human_id;
  if (signerId !== humanId) {
    throw new Error(`signerId ${signerId} is not the RPR human_id ${String(humanId)}: the bundle signer is the responsible principal`);
  }
}

/**
 * Sign a V2 bundle with a composite (hybrid) signature over the manifest. The
 * manifest is changed in place before it is signed. By default the session
 * expires: a manifest without `session_expires_at` gets the signing time plus
 * the default duration of the bundle's security tier (routine 86400 s, standard
 * 14400 s, elevated 3600 s, maximum 900 s), and `session_issued_at` the signing
 * time. `sessionExpiresAt` sets another expiry; `sessionExpiresAt: null` signs
 * without a default one (see {@link SignBundleV2Options.sessionExpiresAt}).
 */
export async function signBundleV2(
  bundle: CitizenshipBundleV2,
  options: SignBundleV2Options,
): Promise<SignedBundleV2> {
  const { registry, signerType, signerId, keys, dualHash = false, sessionExpiresAt, intendedVerifier } = options;
  assertPrincipalSigner(bundle, signerId);

  setSessionWindow(bundle, sessionExpiresAt);
  if (intendedVerifier) {
    bundle.manifest.intended_verifier = intendedVerifier;
  }

  const manifestCanonical = canonicalizeV2(bundle.manifest);
  const manifestBytes = new TextEncoder().encode(manifestCanonical);
  const manifestHash = `sha256:${sha256Hex(manifestBytes)}`;

  const compositeSig = await compositeSign(
    registry,
    DCP_CONTEXTS.Bundle,
    manifestBytes,
    keys,
  );

  const signature: BundleSignatureV2 = {
    hash_alg: dualHash ? 'sha256+sha3-256' : 'sha256',
    created_at: new Date().toISOString(),
    signer: {
      type: signerType,
      id: signerId,
      kids: [keys.classical.kid, keys.pq.kid],
    },
    manifest_hash: manifestHash,
    composite_sig: compositeSig,
  };

  return { bundle, signature };
}

/**
 * Sign a V2 bundle with a classical-only composite signature (transition mode).
 * The session window is set as in {@link signBundleV2}: by default the tier's
 * expiry; `sessionExpiresAt` another one; `sessionExpiresAt: null` none.
 */
export async function signBundleV2ClassicalOnly(
  bundle: CitizenshipBundleV2,
  options: SignBundleV2ClassicalOnlyOptions,
): Promise<SignedBundleV2> {
  const { registry, signerType, signerId, key, sessionExpiresAt } = options;
  assertPrincipalSigner(bundle, signerId);
  setSessionWindow(bundle, sessionExpiresAt);

  const manifestCanonical = canonicalizeV2(bundle.manifest);
  const manifestBytes = new TextEncoder().encode(manifestCanonical);
  const manifestHash = `sha256:${sha256Hex(manifestBytes)}`;

  const compositeSig = await classicalOnlySign(
    registry,
    DCP_CONTEXTS.Bundle,
    manifestBytes,
    key,
  );

  const signature: BundleSignatureV2 = {
    hash_alg: 'sha256',
    created_at: new Date().toISOString(),
    signer: {
      type: signerType,
      id: signerId,
      kids: [key.kid],
    },
    manifest_hash: manifestHash,
    composite_sig: compositeSig,
  };

  return { bundle, signature };
}
