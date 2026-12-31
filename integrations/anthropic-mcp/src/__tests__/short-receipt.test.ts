import { readFileSync } from 'node:fs';
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { BundleBuilderV2, DEFAULT_VERIFIER_POLICY, computeBundleHash, getDefaultRegistry, signBundleV2, verifySignedBundleV2, type KeyEntry, type SignedBundleV2 } from '@dcp-ai/sdk';
import {
  DCP_RECEIPT_KEY,
  createReceiptIdentity,
  hashEvidence,
  receiptFrom,
  receiptRequest,
  stableJson,
  verifyDcpReceipt,
  withDcpReceipt,
  type DcpReceiptIdentity,
  type DcpReceiptOptions,
  type HeldReceipt,
} from '../receipt.js';

let identity: DcpReceiptIdentity;
let trustedKeys: KeyEntry[];

beforeAll(async () => {
  identity = await createReceiptIdentity({ legalName: 'Test Operator', jurisdiction: 'ES' });
  trustedKeys = identity.signedRpr.payload.binding_keys;
}, 60_000);

type Args = { n: number; wait?: number };
const tool = async ({ n, wait }: Args) => {
  if (wait) await new Promise((done) => setTimeout(done, wait));
  return { content: [{ type: 'text' as const, text: `result ${n}` }] };
};

/** One call over the wire: what the client sends and gets is JSON. */
function connect(options: Partial<DcpReceiptOptions> = {}) {
  const wrapped = withDcpReceipt('count', tool, { identity, shortReceipts: true, ...options });
  return async (args: Args, held?: HeldReceipt, ask: { hybrid?: boolean } = {}) => {
    const { _meta, ...result } = JSON.parse(JSON.stringify(await wrapped(args, { requestId: args.n, _meta: receiptRequest(held, ask) })));
    const got = receiptFrom(_meta, held);
    const check = await verifyDcpReceipt(got.receipt, { tool: 'count', requestId: args.n, arguments: args, result, trustedKeys });
    expect(check.errors).toEqual([]);
    expect(check.anchored).toBe(true);
    return { ...got, held: got, sent: _meta[DCP_RECEIPT_KEY], bytes: JSON.stringify(_meta).length, _meta, result };
  };
}

const appliedPolicyHash = `sha256:${'a'.repeat(64)}`;

describe('short receipts', () => {
  it('sends the first receipt whole and then only what the client lacks; each one is a signed bundle of all the calls', async () => {
    const call = connect();
    let held: HeldReceipt | undefined;
    const sizes: number[] = [];
    for (let n = 1; n <= 21; n++) {
      const { receipt, sent, bytes, ...got } = await call({ n }, held);
      held = got.held;
      sizes.push(bytes);
      expect(sent.mode).toBe(n === 1 ? 'full' : 'incremental');
      expect(receipt.bundle.audit_entries.map((e) => e.evidence.request_id)).toEqual(Array.from({ length: n }, (_, i) => String(i + 1)));
      // Standard tier: Ed25519 on every call, and ML-DSA-65 too on the first and on every tenth.
      expect(receipt.signature.composite_sig.pq !== null).toBe(n === 1 || n % 10 === 0);
    }
    expect(sizes[0]).toBeGreaterThan(30_000);
    expect(Math.max(...sizes.filter((_, i) => i > 0 && (i + 1) % 10 !== 0))).toBeLessThan(2_300);
    expect(Math.max(sizes[9], sizes[19])).toBeLessThan(7_000);
  }, 60_000);

  it('gives calls made at the same time one chain, whatever the order in which they end', async () => {
    const call = connect();
    const { held } = await call({ n: 1 });
    const answers = await Promise.all([call({ n: 2, wait: 40 }, held), call({ n: 3, wait: 1 }, held), call({ n: 4, wait: 20 }, held)]);
    const longest = answers.map((a) => a.receipt).sort((a, b) => b.bundle.audit_entries.length - a.bundle.audit_entries.length)[0];
    expect(longest.bundle.audit_entries.map((e) => e.evidence.request_id)).toEqual(['1', '3', '4', '2']);
    // A receipt that never arrived does no harm: the next one brings its entry.
    const { receipt, held: last } = await call({ n: 5 }, held);
    expect(receipt.bundle.audit_entries).toHaveLength(5);
    // Calls that end while another receipt is being signed.
    const together = await Promise.all([6, 7, 8].map((n) => call({ n }, last)));
    expect(together.map((t) => t.receipt.bundle.audit_entries.length)).toEqual([6, 7, 8]);
  }, 60_000);

  it('signs with ML-DSA-65 when asked, for a policy that requires it', async () => {
    const call = connect();
    const strict = { ...DEFAULT_VERIFIER_POLICY, default_mode: 'hybrid_required' as const, risk_overrides: { low: 'hybrid_required' as const, medium: 'hybrid_required' as const, high: 'hybrid_required' as const } };
    const verified = async (receipt: SignedBundleV2) => (await verifySignedBundleV2(receipt, getDefaultRegistry(), strict)).verified;
    const { held: first } = await call({ n: 1 });
    const { held: second } = await call({ n: 2 }, first);
    expect(await verified(second.receipt)).toBe(false);
    const { receipt: third } = await call({ n: 3 }, second, { hybrid: true });
    expect(await verified(third)).toBe(true);
  }, 60_000);

  it('starts again with a full receipt when the intent, the verdict or the server is another one', async () => {
    let risk = 200;
    const options: Partial<DcpReceiptOptions> = {
      classify: (_tool, args) => ({ channel: (args as Args).n === 2 ? 'web' : 'api' }),
      decide: () => ({ decision: 'approve', risk_score: risk, reasons: ['test'] }),
      appliedPolicyHash,
    };
    const call = connect(options);
    const { held: first } = await call({ n: 1 });
    expect((await call({ n: 2 }, first)).sent.mode).toBe('full');
    expect((await call({ n: 3 }, first)).sent.mode).toBe('incremental');
    risk = 201;
    expect((await call({ n: 4 }, first)).sent.mode).toBe('full');
    expect((await connect()({ n: 5 }, first)).sent.mode).toBe('full'); // another server, or this one after a restart
    risk = 200; // the same verdict, but of another policy, or signed by another agent with the same ids
    expect((await connect({ ...options, appliedPolicyHash: `sha256:${'b'.repeat(64)}` })({ n: 6 }, first)).sent.mode).toBe('full');
    const other = await createReceiptIdentity({ legalName: 'Test Operator', jurisdiction: 'ES' });
    const { agent_id, session_nonce } = identity.signedPassport.payload;
    const { human_id } = identity.signedRpr.payload;
    for (const record of [
      { signedRpr: { ...other.signedRpr, payload: { ...other.signedRpr.payload, human_id, session_nonce } } },
      { signedPassport: { ...other.signedPassport, payload: { ...other.signedPassport.payload, agent_id, session_nonce } } },
    ]) {
      const wrapped = withDcpReceipt('count', tool, { ...options, identity: { ...identity, ...record }, shortReceipts: true });
      expect(((await wrapped({ n: 7 }, { _meta: receiptRequest(first) }))._meta as any)[DCP_RECEIPT_KEY].mode).toBe('full');
    }
  }, 60_000);

  it('starts again with a full receipt after 100 calls', async () => {
    const call = connect();
    let held: HeldReceipt | undefined;
    for (let n = 1; n <= 101; n++) held = (await call({ n }, held)).held;
    expect(held?.receipt.bundle.audit_entries.map((e) => e.evidence.request_id)).toEqual(['101']);
  }, 120_000);

  it('always gives the elevated and maximum tiers a full receipt, with its own intent', async () => {
    const call = connect({ classify: () => ({ action_type: 'initiate_payment' }), decide: () => ({ decision: 'approve', risk_score: 500, reasons: ['test'] }), appliedPolicyHash });
    const { held: first } = await call({ n: 1 });
    expect(first.cursor).toBeUndefined();
    const { receipt: second, sent } = await call({ n: 2 }, first);
    expect(sent.mode).toBe('full');
    expect(second.bundle.intent.payload.intent_id).not.toBe(first.receipt.bundle.intent.payload.intent_id);
  }, 60_000);

  it('always gives an agent of high risk a full receipt, because verifiers ask it for both signatures', async () => {
    const high = await createReceiptIdentity({ legalName: 'Test Operator', jurisdiction: 'ES', riskTier: 'high', keys: identity.keys });
    const call = connect({ identity: high });
    let held: HeldReceipt | undefined;
    for (let n = 1; n <= 3; n++) {
      const got = await call({ n }, held); // it verifies the receipt under the default policy
      held = got.held;
      expect([got.sent.mode, got.cursor]).toEqual(['full', undefined]);
    }
  }, 60_000);

  it('bounds what a client can make the server keep', async () => {
    const wrapped = withDcpReceipt('count', tool, { identity, shortReceipts: true });
    const presented = async (id: unknown, cursor?: unknown) =>
      ((await wrapped({ n: 1 }, { requestId: id, _meta: { [DCP_RECEIPT_KEY]: { cursor } } }))._meta as any)[DCP_RECEIPT_KEY];
    const { nextCursor: oldest } = await presented(1);
    // A long request id neither starts a series nor goes into one.
    for (const cursor of [undefined, oldest]) {
      const { mode, nextCursor } = await presented('x'.repeat(300), cursor);
      expect([mode, nextCursor]).toEqual(['full', undefined]);
    }
    expect((await presented(2, { toString: 1, valueOf: 1 })).mode).toBe('full');
    // Nor does a long verdict, which may echo what the client sent.
    const wordy = connect({ decide: () => ({ decision: 'approve', risk_score: 200, reasons: ['x'.repeat(5000)] }), appliedPolicyHash });
    expect((await wordy({ n: 1 })).cursor).toBeUndefined();
    // Calls at the same time count before they end: the first one and 99 more.
    const { nextCursor } = await presented(3);
    const together = await Promise.all(Array.from({ length: 150 }, (_, i) => presented(i, nextCursor)));
    expect(together.filter((p) => p.mode === 'incremental')).toHaveLength(99);
    expect(Math.max(...together.map((p) => p.delta?.updated_manifest.audit_count ?? 1))).toBe(100);
    // The oldest cursor is forgotten after a thousand.
    expect((await presented(4, oldest)).mode).toBe('incremental');
    for (let i = 0; i < 1000; ) {
      let cursor = (await presented(i++)).nextCursor;
      for (let j = 1; j < 100; j++, i++) cursor = (await presented(i, cursor)).nextCursor;
    }
    expect((await presented(5, oldest)).mode).toBe('full');
  }, 120_000);

  it('signs the routine tier with ML-DSA-65 on every fiftieth call', async () => {
    const call = connect({ decide: () => ({ decision: 'approve', risk_score: 100, reasons: ['test'] }), appliedPolicyHash });
    let held: HeldReceipt | undefined;
    const hybrid: number[] = [];
    for (let n = 1; n <= 51; n++) {
      held = (await call({ n }, held)).held;
      if (held.receipt.signature.composite_sig.pq !== null) hybrid.push(n);
    }
    expect(hybrid).toEqual([1, 50]);
  }, 60_000);

  it('keeps the refusals of a tool in one chain too', async () => {
    const wrapped = withDcpReceipt('count', () => { throw new Error('it ran'); }, { identity, shortReceipts: true, decide: () => ({ decision: 'block', risk_score: 300, reasons: ['closed'] }), appliedPolicyHash });
    const first = receiptFrom((await wrapped({ n: 1 }, { _meta: receiptRequest() }))._meta);
    const { receipt: second } = receiptFrom((await wrapped({ n: 2 }, { _meta: receiptRequest(first) }))._meta, first);
    expect((await verifyDcpReceipt(second)).errors).toEqual([]);
    expect(second.bundle.audit_entries.map((e) => e.outcome)).toEqual(['blocked', 'blocked']);
  }, 60_000);

  it('leaves a client that does not ask, and a server that did not turn them on, as they were', async () => {
    const { _meta } = await withDcpReceipt('count', tool, { identity, shortReceipts: true })({ n: 1 }, { _meta: { progressToken: 1 } });
    expect(Object.keys(_meta)).toEqual(['dcp_receipt']);
    expect(Object.keys((await withDcpReceipt('count', tool, { identity })({ n: 1 }, { _meta: receiptRequest() }))._meta)).toEqual(['dcp_receipt']);
    expect(receiptFrom(_meta)).toEqual({ receipt: _meta.dcp_receipt }); // and a client that asks can talk to a server without short receipts
  }, 60_000);

  it('rejects entries that were changed, left out or taken from another receipt', async () => {
    const call = connect();
    const { held: first } = await call({ n: 1 });
    const { held: second } = await call({ n: 2 }, first);
    const { _meta, sent, result } = await call({ n: 3 }, second);

    expect(() => receiptFrom(_meta, first)).toThrow('does not follow');
    expect(() => receiptFrom(_meta)).toThrow('does not follow');
    expect(() => receiptFrom({})).toThrow('no DCP receipt');
    expect(() => receiptFrom({ [DCP_RECEIPT_KEY]: { mode: 'reference' } })).toThrow('unsupported');
    expect(() => receiptFrom({ [DCP_RECEIPT_KEY]: { mode: 'full' } })).toThrow('no bundle');
    expect(() => receiptFrom({ [DCP_RECEIPT_KEY]: { ...sent, delta: { ...sent.delta, new_audit_entries: [] } } }, second)).toThrow('adds no audit entry');

    const verify = async (change: (delta: any, held: SignedBundleV2) => void) => {
      const copy = structuredClone(sent);
      const held = structuredClone(second);
      change(copy.delta, held.receipt);
      const { receipt } = receiptFrom({ [DCP_RECEIPT_KEY]: { ...copy, base_bundle_hash: computeBundleHash(held.receipt) } }, held);
      return (await verifyDcpReceipt(receipt, { arguments: { n: 3 }, result, trustedKeys })).verified;
    };
    expect(await verify(() => {})).toBe(true);
    expect(await verify((d) => { d.new_audit_entries[0].outcome = 'blocked'; })).toBe(false);
    expect(await verify((d) => { d.updated_manifest.audit_count = 2; })).toBe(false);
    expect(await verify((d) => { d.signature.composite_sig.classical.sig_b64 = second.receipt.signature.composite_sig.classical.sig_b64; })).toBe(false);
    expect(await verify((_, held) => { held.bundle.audit_entries.pop(); })).toBe(false); // the client's own history counts
    expect(await verify((d) => { d.new_audit_entries.unshift(d.new_audit_entries[0]); })).toBe(false);
  }, 60_000);

  it('does not let whoever is handed a receipt go on with it', async () => {
    const wrapped = withDcpReceipt('count', tool, { identity, shortReceipts: true });
    const { receipt, cursor } = receiptFrom((await wrapped({ n: 1 }, { _meta: receiptRequest() }))._meta);
    expect(JSON.stringify(receipt)).not.toContain(cursor);
    for (const guess of [computeBundleHash(receipt), receipt.bundle.audit_entries[0].audit_id, '', undefined, null, {}]) {
      const { _meta } = await wrapped({ n: 2 }, { _meta: { [DCP_RECEIPT_KEY]: { cursor: guess, base: guess } } });
      expect((_meta as any)[DCP_RECEIPT_KEY].mode).toBe('full');
    }
  }, 60_000);
});

describe('tests/interop/v2/mcp_receipt_vectors.json', () => {
  const vectors = JSON.parse(readFileSync(new URL('../../../../tests/interop/v2/mcp_receipt_vectors.json', import.meta.url), 'utf8'));

  it('hashes the evidence over the same text as Python', () => {
    for (const { json, stable } of vectors.evidence) expect(stableJson(JSON.parse(json))).toBe(stable);
  });

  it.each(vectors.series as any[])('verifies the receipts of the $producer package', async ({ calls, trusted_keys }) => {
    vi.useFakeTimers({ now: new Date(vectors.verification_time), toFake: ['Date'] });
    try {
      let held: HeldReceipt | undefined;
      for (const [i, call] of calls.entries()) {
        const { _meta, ...result } = call.result;
        expect(call.request_meta).toEqual(receiptRequest(held, { hybrid: i === 2 }));
        held = receiptFrom(_meta, held);
        expect(held.receipt.bundle.audit_entries).toHaveLength(i + 1);
        expect(held.receipt.signature.composite_sig.pq !== null).toBe(call.hybrid);
        const check = await verifyDcpReceipt(held.receipt, { tool: 'quote', requestId: i, arguments: call.arguments, result, trustedKeys: trusted_keys });
        expect(check).toMatchObject({ verified: true, anchored: true, errors: [] });
      }
    } finally {
      vi.useRealTimers();
    }
  }, 60_000);
});

describe('what the evidence covers', () => {
  it.each([
    ['1.x', { requestId: 7, _meta: receiptRequest(), signal: new AbortController().signal }],
    ['2.x', { mcpReq: { id: 7, _meta: receiptRequest(), signal: new AbortController().signal } }],
  ])('reads the request from the context of the MCP SDK %s', async (_version, context) => {
    const seen: unknown[][] = [];
    const wrapped = withDcpReceipt('count', (...given: unknown[]) => (seen.push(given), { content: [] }), { identity, shortReceipts: true });
    // With an input schema the tool gets the arguments and the context; without one, the context alone.
    for (const [given, args] of [[[{ n: 1 }, context], { n: 1 }], [[context], {}]] as [[unknown, unknown?], object][]) {
      const { _meta, ...result } = await wrapped(...given);
      const { receipt } = receiptFrom(_meta);
      expect((await verifyDcpReceipt(receipt, { requestId: 7, arguments: args, result })).errors).toEqual([]);
    }
    expect(seen).toEqual([[{ n: 1 }, context], [context, undefined]]);
  }, 60_000);

  it('leaves out what the transport adds to a result', async () => {
    const { _meta } = await withDcpReceipt('count', tool, { identity })({ n: 1 });
    const result = { ...(await tool({ n: 1 })), _meta, resultType: 'complete' }; // as an MCP 2026-07-28 client gets it
    expect((await verifyDcpReceipt(_meta.dcp_receipt, { arguments: { n: 1 }, result })).errors).toEqual([]);
  }, 60_000);

  it('accepts a receipt of 2.2.0 or earlier, which hashed the resultType that a tool gave itself', async () => {
    const result = { content: [], resultType: 'complete' };
    const { bundle } = (await withDcpReceipt('count', () => result, { identity })({}))._meta.dcp_receipt;
    const [entry] = bundle.audit_entries;
    const old = new BundleBuilderV2(identity.sessionNonce)
      .responsiblePrincipalRecord(bundle.responsible_principal_record)
      .agentPassport(bundle.agent_passport)
      .intent(bundle.intent)
      .policyDecision(bundle.policy_decision)
      .addAuditEntries([{ ...entry, evidence: { ...entry.evidence, evidence_hash: hashEvidence({ arguments: {}, result }) } }])
      .build();
    const receipt = await signBundleV2(old, { registry: getDefaultRegistry(), signerType: 'human', signerId: entry.human_id, keys: identity.keys });
    expect((await verifyDcpReceipt(receipt, { arguments: {}, result })).errors).toEqual([]);
    expect((await verifyDcpReceipt(receipt, { arguments: {}, result: { content: [], resultType: 'task' } })).verified).toBe(false);
  }, 60_000);

  it('hashes the result as the client gets it', async () => {
    const at = new Date(0);
    for (const [given, got] of [
      [{ content: [], structuredContent: { at } }, { content: [], structuredContent: { at: at.toISOString() } }],
      [{ structuredContent: { n: 1 } }, { content: [], structuredContent: { n: 1 } }],
      [{}, { content: [] }],
      [{ isError: true }, { content: [], isError: true }],
      [{ content: null, structuredContent: null }, { content: [], structuredContent: null }],
    ]) {
      const { _meta, ...result } = await withDcpReceipt('count', () => given, { identity })({});
      expect(JSON.parse(JSON.stringify(result))).toEqual(got);
      expect((await verifyDcpReceipt(_meta.dcp_receipt, { arguments: {}, result: got })).errors).toEqual([]);
    }
  }, 60_000);

  it('gives a receipt to a result whose own _meta is not JSON', async () => {
    const { _meta } = await withDcpReceipt('count', () => ({ content: [], _meta: { big: 1n } }), { identity })({});
    expect((await verifyDcpReceipt(_meta.dcp_receipt, { arguments: {}, result: { content: [] } })).errors).toEqual([]);
  }, 60_000);

  it('does not count the requests for input among the 100 calls of a series', async () => {
    let pending = false;
    const wrapped = withDcpReceipt('ask', () => (pending ? { resultType: 'input_required' } : { content: [] }), { identity, shortReceipts: true });
    const ask = async (cursor?: string) => ((await wrapped({}, { _meta: { [DCP_RECEIPT_KEY]: { cursor } } }))._meta as any)?.[DCP_RECEIPT_KEY];
    const { nextCursor } = await ask();
    pending = true;
    for (let i = 0; i < 100; i++) await ask(nextCursor);
    pending = false;
    expect((await ask(nextCursor)).mode).toBe('incremental');
  }, 60_000);

  it('gives no receipt to a request for input, and calls an error result a failure', async () => {
    const pending = { resultType: 'input_required', inputRequests: {} };
    expect(await withDcpReceipt('ask', () => pending, { identity })({})).toBe(pending);
    const task = await withDcpReceipt('later', () => ({ resultType: 'task', task: { taskId: 't' } }), { identity })({});
    expect(task).not.toHaveProperty('content');
    expect((await verifyDcpReceipt(task._meta.dcp_receipt, { arguments: {}, result: task })).errors).toEqual([]);
    const { _meta } = await withDcpReceipt('fail', () => ({ content: [], isError: true }), { identity })({});
    expect(_meta.dcp_receipt.bundle.audit_entries[0].outcome).toBe('failed');
  }, 60_000);

  it('goes on after an entry that has no canonical form', async () => {
    const wrapped = withDcpReceipt('count', tool, { identity, shortReceipts: true });
    const first = receiptFrom((await wrapped({ n: 1 }, { _meta: receiptRequest() }))._meta);
    const stamp = vi.spyOn(Date.prototype, 'toISOString').mockReturnValueOnce(new Date().toJSON()).mockReturnValueOnce(0.5 as unknown as string);
    await expect(wrapped({ n: 2 }, { _meta: receiptRequest(first) })).rejects.toThrow();
    stamp.mockRestore();
    const { receipt: third } = receiptFrom((await wrapped({ n: 3 }, { _meta: receiptRequest(first) }))._meta, first);
    expect((await verifyDcpReceipt(third)).errors).toEqual([]);
    expect(third.bundle.audit_entries).toHaveLength(2);
  }, 60_000);
});

describe('createReceiptIdentity', () => {
  it('signs a new session with the keys of an earlier one', async () => {
    const later = await createReceiptIdentity({ legalName: 'Test Operator', jurisdiction: 'ES', keys: identity.keys });
    expect(later.sessionNonce).not.toBe(identity.sessionNonce);
    const { _meta } = await withDcpReceipt('count', tool, { identity: later })({ n: 1 });
    expect(await verifyDcpReceipt(_meta.dcp_receipt, { trustedKeys })).toMatchObject({ verified: true, anchored: true });
  }, 60_000);
});
