import { describe, it, expect } from 'vitest';
import {
  DEFAULT_VERIFIER_POLICY,
  getDefaultRegistry,
  registerDefaultProviders,
  verifySignedBundleV2,
  type VerifierPolicy,
} from '@dcp-ai/sdk';
import register, {
  clearSession,
  executeDeclareIntent,
  executeIdentitySetup,
  executeLogAction,
  executeVerifyBundle,
} from '../index.js';
import type { DeclareIntentInput } from '../tools/intent.js';

// Bundles with PQ checkpoints as dcp_sign_bundle produces them, verified by dcp_verify_bundle and by the SDK
// verifier itself, under the SDK's default policy and under one that requires both signatures on every artifact.

const tools = new Map<string, any>();
register({ registerTool: (tool: any) => tools.set(tool.name, tool) });
registerDefaultProviders();

const HYBRID_REQUIRED: VerifierPolicy = {
  ...DEFAULT_VERIFIER_POLICY,
  default_mode: 'hybrid_required',
  risk_overrides: { low: 'hybrid_required', medium: 'hybrid_required', high: 'hybrid_required' },
};

// Risk 1000: the maximum tier, one checkpoint per action.
const MAXIMUM: Omit<DeclareIntentInput, 'session_id'> = {
  action_type: 'initiate_payment',
  target_channel: 'payments',
  estimated_impact: 'high',
  data_classes: ['financial_data'],
};
// Risk 250: the standard tier, one checkpoint every 10 actions.
const STANDARD: Omit<DeclareIntentInput, 'session_id'> = { action_type: 'api_call', target_channel: 'api', estimated_impact: 'low' };

async function newSession(sessionId: string): Promise<void> {
  clearSession(sessionId);
  await executeIdentitySetup({ session_id: sessionId, owner_name: 'Checkpoint Test', jurisdiction: 'US' });
}

async function logActions(sessionId: string, intentId: string, count: number): Promise<boolean[]> {
  const produced: boolean[] = [];
  for (let i = 0; i < count; i++) {
    const r = await executeLogAction({ session_id: sessionId, intent_id: intentId, outcome: `action ${i}` });
    produced.push(r.pq_checkpoint_produced);
  }
  return produced;
}

async function signBundle(sessionId: string, intentId?: string): Promise<any> {
  const { signed_bundle } = await tools.get('dcp_sign_bundle').execute('call', { session_id: sessionId, intent_id: intentId });
  return signed_bundle;
}

async function expectVerified(signedBundle: any): Promise<void> {
  const tool = await executeVerifyBundle({ signed_bundle: signedBundle });
  expect(tool.errors).toEqual([]);
  expect(tool.verified).toBe(true);
  for (const policy of [DEFAULT_VERIFIER_POLICY, HYBRID_REQUIRED]) {
    const sdk = await verifySignedBundleV2(signedBundle, getDefaultRegistry(), policy);
    expect(sdk.errors).toEqual([]);
    expect(sdk.verified).toBe(true);
  }
}

/** The audit_entries count of each checkpoint, in order. */
const checkpointCounts = (signedBundle: any): number[] =>
  (signedBundle.bundle.pq_checkpoints ?? []).map((c: any) => c.event_range.count);

describe('dcp_sign_bundle with PQ checkpoints', () => {
  it('signs a maximum-tier bundle with a checkpoint per action that verifies', async () => {
    const id = 'test-ckpt-maximum';
    await newSession(id);
    const intent = await executeDeclareIntent({ session_id: id, ...MAXIMUM });
    expect(intent.security_tier).toBe('maximum');
    expect(await logActions(id, intent.intent_id, 4)).toEqual([true, true, true, true]);

    const signed = await signBundle(id);
    expect(checkpointCounts(signed)).toEqual([1, 1, 1, 1]);
    expect(signed.bundle.policy_decision.composite_sig.pq).not.toBeNull();
    await expectVerified(signed);
  });

  it('signs a standard-tier bundle of 12 actions, and again after 3 more, that verify', async () => {
    const id = 'test-ckpt-standard';
    await newSession(id);
    const intent = await executeDeclareIntent({ session_id: id, ...STANDARD });
    expect(intent.security_tier).toBe('standard');
    const produced = await logActions(id, intent.intent_id, 12);
    expect(produced.map((p, i) => (p ? i : -1)).filter((i) => i >= 0)).toEqual([9]);

    // The 2 actions after the tenth are checkpointed when the bundle is signed.
    const first = await signBundle(id, intent.intent_id);
    expect(signed(first)).toEqual({ entries: 12, checkpoints: [10, 2] });
    await expectVerified(first);

    await logActions(id, intent.intent_id, 3);
    const second = await signBundle(id, intent.intent_id);
    expect(signed(second)).toEqual({ entries: 15, checkpoints: [10, 2, 3] });
    await expectVerified(second);
  });

  it('signs a valid bundle for each of two intents of one session, each with its own chain', async () => {
    const id = 'test-ckpt-two-intents';
    await newSession(id);
    const a = await executeDeclareIntent({ session_id: id, ...STANDARD });
    const b = await executeDeclareIntent({ session_id: id, ...MAXIMUM });
    for (let round = 0; round < 6; round++) {
      await logActions(id, a.intent_id, 2);
      await logActions(id, b.intent_id, 1);
    }

    const bundleA = await signBundle(id, a.intent_id);
    const bundleB = await signBundle(id, b.intent_id);
    expect(signed(bundleA)).toEqual({ entries: 12, checkpoints: [10, 2] });
    expect(signed(bundleB)).toEqual({ entries: 6, checkpoints: [1, 1, 1, 1, 1, 1] });
    for (const [bundle, intent] of [[bundleA, a], [bundleB, b]] as const) {
      const entries = bundle.bundle.audit_entries;
      expect(entries.every((e: any) => e.intent_id === intent.intent_id)).toBe(true);
      expect(entries[0].prev_hash).toBe('GENESIS');
      expect(entries[0].prev_hash_secondary).toBe('GENESIS');
      await expectVerified(bundle);
    }
  });

  it('covers each entry with exactly one checkpoint when actions are logged in parallel and while signing', async () => {
    const id = 'test-ckpt-parallel';
    await newSession(id);
    const { intent_id } = await executeDeclareIntent({ session_id: id, ...STANDARD });
    const log = (n: number) =>
      Array.from({ length: n }, (_, i) => executeLogAction({ session_id: id, intent_id, outcome: `action ${i}` }));

    await Promise.all(log(14));
    const [first] = await Promise.all([signBundle(id, intent_id), ...log(3)]);
    expect(signed(first)).toEqual({ entries: 14, checkpoints: [10, 4] });
    await expectVerified(first);

    const second = await signBundle(id, intent_id);
    expect(signed(second)).toEqual({ entries: 17, checkpoints: [10, 4, 3] });
    await expectVerified(second);
  });

  it('reports the length of the chain of the intent, not of the session', async () => {
    const id = 'test-chain-length';
    await newSession(id);
    const a = await executeDeclareIntent({ session_id: id, ...STANDARD });
    const b = await executeDeclareIntent({ session_id: id, ...STANDARD });
    await logActions(id, a.intent_id, 2);
    const r = await executeLogAction({ session_id: id, intent_id: b.intent_id, outcome: 'first of b' });
    expect(r).toMatchObject({ prev_hash: 'GENESIS', chain_length: 1 });
    expect(r.message).toContain('Chain length: 1.');
  });
});

function signed(signedBundle: any): { entries: number; checkpoints: number[] } {
  return { entries: signedBundle.bundle.audit_entries.length, checkpoints: checkpointCounts(signedBundle) };
}
