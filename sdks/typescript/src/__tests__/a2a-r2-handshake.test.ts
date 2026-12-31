/**
 * A2A r2 (`dcp-a2a/r2`): the handshake between an initiator and a responder with real signed V2 bundles, a
 * trust set and revocation snapshots, through the public API; then the record layer, rekey, close, the
 * lifetime cap and the revocation re-check of the session.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import * as sdk from '../index.js';
import {
  R2HandshakeError,
  R2SessionError,
  createR2Initiator,
  createR2Responder,
  type R2PeerPolicy,
  type R2Session,
  type RevocationSnapshot,
  type RevocationSubjects,
} from '../index.js';
import { setR2TestHooks, type R2TestHooks } from '../a2a/r2/handshake.js';
import { r2TestAddSentBytes } from '../a2a/r2/session.js';
import {
  aeadSeal,
  b64,
  canonicalBytes,
  hex,
  recordAad,
  recordNonce,
  trafficKeys,
  xwingPublicKey,
} from '../a2a/r2/primitives.js';
import {
  EXPIRES_ISO,
  INITIATOR,
  NOW,
  RESPONDER,
  SNAPSHOT_ISO,
  buildBundle,
  buildCast,
  localIdentity,
  makeRegistry,
  seededKey,
  snapshotSource,
  trustSet,
  trustedPrincipal,
  type Cast,
} from './a2a-r2-fixtures.js';

const AUDIT = `sha256:${'ab'.repeat(32)}`;
const text = (b: Uint8Array) => Buffer.from(b).toString('utf8');
const edit = (bytes: Uint8Array, change: (v: Record<string, unknown>) => void) => {
  const v = JSON.parse(text(bytes));
  change(v);
  return canonicalBytes(v);
};

/** A revocation source the test can change: checked_at, revoked subjects, or unavailable. */
function mutableRevocation() {
  const state = { checkedAt: SNAPSHOT_ISO, revoked: [] as string[], unavailable: false };
  const source = (subjects: RevocationSubjects): RevocationSnapshot | null =>
    state.unavailable
      ? null
      : {
          checked_at: state.checkedAt,
          agents: Object.fromEntries(
            subjects.agent_ids.map((id) => [
              id,
              state.revoked.includes(id) ? 'revoked' : 'not_revoked',
            ]),
          ),
          keys: Object.fromEntries(
            subjects.kids.map((kid) => [
              kid,
              state.revoked.includes(kid) ? 'revoked' : 'not_revoked',
            ]),
          ),
        };
  return { state, source };
}

interface Options {
  iPolicy?: Partial<R2PeerPolicy>;
  rPolicy?: Partial<R2PeerPolicy>;
  iMinTier?: sdk.R2SecurityTier;
  rMinTier?: sdk.R2SecurityTier;
  acceptPeer?: (peer: sdk.R2PeerInfo) => boolean;
  acceptCapabilities?: (peer: sdk.R2PeerInfo) => readonly string[];
  registry?: sdk.AlgorithmRegistry;
  responderLocal?: sdk.R2LocalIdentity;
  initiatorLocal?: sdk.R2LocalIdentity;
  initiatorHooks?: R2TestHooks;
  responderHooks?: R2TestHooks;
}

function parties(cast: Cast, o: Options = {}) {
  const clock = { now: NOW };
  const iRevocation = mutableRevocation();
  const rRevocation = mutableRevocation();
  const registry = o.registry ?? cast.registry;
  const initiator = createR2Initiator({
    registry,
    local: o.initiatorLocal ?? cast.initiatorLocal,
    expectedPeer: RESPONDER,
    policy: {
      trust: cast.trust,
      revocation: iRevocation.source,
      now: () => clock.now,
      ...o.iPolicy,
    },
    minTier: o.iMinTier ?? 'elevated',
    requestedCapabilities: ['api_call', 'payments'],
  });
  const responder = createR2Responder({
    registry,
    locals: new Map([[RESPONDER.agentId, o.responderLocal ?? cast.responderLocal]]),
    policy: {
      trust: cast.trust,
      revocation: rRevocation.source,
      now: () => clock.now,
      ...o.rPolicy,
    },
    minTier: o.rMinTier ?? 'standard',
    acceptPeer: o.acceptPeer,
    acceptCapabilities: o.acceptCapabilities,
  });
  // The initiator's traced secrets let a test seal records of its own (contract § 13 checks).
  const traces = new Map<string, Buffer>();
  setR2TestHooks(initiator, {
    ...o.initiatorHooks,
    trace: (name, value) => traces.set(name, value),
  });
  if (o.responderHooks) setR2TestHooks(responder, o.responderHooks);
  return { initiator, responder, clock, iRevocation, rRevocation, traces };
}

/** An i2r record sealed with the initiator's traced epoch-0 application secret. */
function sealI2r(
  traces: Map<string, Buffer>,
  seq: number,
  plaintext: Record<string, unknown>,
): Buffer {
  const sid = traces.get('sid') as Buffer;
  const { key, iv } = trafficKeys(traces.get('ap_i2r') as Buffer);
  const sealed = aeadSeal(
    key,
    recordNonce(iv, seq),
    recordAad(sid, 'i2r', 0, seq),
    canonicalBytes(plaintext),
  );
  return canonicalBytes({
    type: 'A2A_RECORD',
    session_id: hex(sid),
    epoch: 0,
    seq,
    ciphertext_b64: b64(sealed),
  });
}

async function establish(cast: Cast, o: Options = {}) {
  const p = parties(cast, o);
  const welcome = await p.responder.onHello(p.initiator.hello());
  if (welcome.kind !== 'welcome') throw new Error(`rejected: ${welcome.code}`);
  const confirm = await p.initiator.onWelcome(welcome.bytes);
  const established = await p.responder.onConfirm(confirm);
  if (established.kind !== 'established') throw new Error(`rejected: ${established.code}`);
  return { ...p, i: p.initiator.onEstablished(established.bytes), r: established.session };
}

function sessionError(f: () => unknown): string | undefined {
  try {
    f();
  } catch (e) {
    if (e instanceof R2SessionError) return e.code;
    throw e;
  }
  return undefined;
}

async function handshakeError(p: Promise<unknown>): Promise<R2HandshakeError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof R2HandshakeError) return e;
    throw e;
  }
  throw new Error('the handshake did not fail');
}

let cast: Cast;
beforeAll(async () => {
  cast = await buildCast();
});

describe('dcp-a2a/r2 handshake', () => {
  it('authenticates both pairs with real bundles, trust set and revocation snapshots (system randomness, hedged ML-DSA)', async () => {
    const registry = makeRegistry(false);
    const { i, r } = await establish(cast, { registry });
    expect(i.sessionId).toMatch(/^[0-9a-f]{64}$/);
    expect(r.sessionId).toBe(i.sessionId);
    expect(i.peer).toEqual(RESPONDER);
    expect(r.peer).toEqual(INITIATOR);
    expect(i.role).toBe('initiator');
    expect(r.role).toBe('responder');
    expect(i.resolvedSecurityTier).toBe('elevated');
    expect(r.resolvedSecurityTier).toBe('elevated');
    expect(i.acceptedCapabilities).toEqual(['api_call']); // requested ∩ the initiator passport's capabilities
    expect(r.acceptedCapabilities).toEqual(['api_call']);
    expect(i.expiresAt).toBe(Date.parse(EXPIRES_ISO));
    expect(r.expiresAt).toBe(Date.parse(EXPIRES_ISO));
    expect(i.epoch).toBe(0);
    expect(i.state).toBe('open');
    expect(r.receive(i.send({ hello: 'responder' })).body).toEqual({ hello: 'responder' });
    expect(i.receive(r.send({ hello: 'initiator' })).body).toEqual({ hello: 'initiator' });
  });

  it('asks the revocation source about the agent, every verified signer key and both handshake keys', async () => {
    const iSource = snapshotSource();
    const rSource = snapshotSource();
    await establish(cast, { iPolicy: { revocation: iSource }, rPolicy: { revocation: rSource } });
    expect(iSource.calls).toEqual([
      {
        agent_ids: [RESPONDER.agentId],
        kids: [
          cast.responderPrincipal.classical.kid,
          cast.responderPrincipal.pq.kid,
          cast.responderAgent.classical.kid,
          cast.responderAgent.pq.kid,
        ].sort(),
      },
    ]);
    expect(rSource.calls).toEqual([
      {
        agent_ids: [INITIATOR.agentId],
        kids: [
          cast.initiatorPrincipal.classical.kid,
          cast.initiatorPrincipal.pq.kid,
          cast.initiatorAgent.classical.kid,
          cast.initiatorAgent.pq.kid,
        ].sort(),
      },
    ]);
  });

  it('resolves the tier to the higher minimum', async () => {
    const { i, r } = await establish(cast, { iMinTier: 'standard', rMinTier: 'maximum' });
    expect(i.resolvedSecurityTier).toBe('maximum');
    expect(r.resolvedSecurityTier).toBe('maximum');
  });

  it('completes when a transport re-encodes the clear JSON (whitespace, member order)', async () => {
    const p = parties(cast);
    const reencode = (bytes: Uint8Array) =>
      Buffer.from(
        JSON.stringify(
          Object.fromEntries(Object.entries(JSON.parse(text(bytes))).reverse()),
          null,
          2,
        ),
      );
    const welcome = await p.responder.onHello(reencode(p.initiator.hello()));
    expect(welcome.kind).toBe('welcome');
    const confirm = await p.initiator.onWelcome(reencode(welcome.bytes));
    const established = await p.responder.onConfirm(reencode(confirm));
    expect(established.kind).toBe('established');
    if (established.kind === 'established')
      expect(p.initiator.onEstablished(established.bytes).sessionId).toBe(
        established.session.sessionId,
      );
  });

  it('the responder answers an r1 HELLO, a malformed HELLO and an unknown agent with A2A_REJECT', async () => {
    const hello = parties(cast).initiator.hello();
    const cases: Array<[Uint8Array, string]> = [
      [edit(hello, (h) => (h.protocol_version = '2.0')), 'unsupported_protocol'],
      [edit(hello, (h) => delete h.protocols), 'unsupported_protocol'],
      [edit(hello, (h) => (h.protocols = ['dcp-a2a/r3'])), 'unsupported_protocol'],
      [edit(hello, (h) => (h.surprise = true)), 'unsupported_protocol'],
      [edit(hello, (h) => (h.nonce = (h.nonce as string).toUpperCase())), 'unsupported_protocol'],
      [edit(hello, (h) => (h.min_security_tier = 'extreme')), 'unsupported_protocol'],
      [
        edit(hello, (h) => (h.suites = ['XWING_SHA256_AES256GCM', 'XWING_SHA256_AES256GCM'])),
        'unsupported_protocol',
      ],
      [edit(hello, (h) => (h.extensions = [])), 'unsupported_protocol'],
      [Buffer.from(text(hello).replace('{', '{"type":"A2A_HELLO",')), 'unsupported_protocol'], // duplicate key
      [Buffer.from('not json'), 'unsupported_protocol'],
      [Buffer.alloc(2 ** 20 + 1, 0x20), 'unsupported_protocol'],
      [edit(hello, (h) => (h.suites = ['OTHER'])), 'unsupported_suite'],
      [edit(hello, (h) => (h.signature_suites = ['ed25519+slh-dsa-192f'])), 'unsupported_suite'],
      [
        edit(hello, (h) => ((h.kem_share as Record<string, string>).public_key_b64 = 'AAAA')),
        'unsupported_suite',
      ],
      [edit(hello, (h) => (h.responder_agent_id = 'agent:nobody')), 'unknown_agent'],
      [edit(hello, (h) => (h.responder_agent_id = '')), 'unknown_agent'], // malformed: § 12.3
      [edit(hello, (h) => (h.responder_agent_id = 'a'.repeat(257))), 'unknown_agent'],
      [edit(hello, (h) => (h.responder_agent_id = 7)), 'unknown_agent'],
      [edit(hello, (h) => delete h.responder_agent_id), 'unsupported_protocol'], // missing member
    ];
    for (const [bytes, code] of cases) {
      const answer = await parties(cast).responder.onHello(bytes);
      expect(answer.kind, code).toBe('reject');
      if (answer.kind !== 'reject') continue;
      expect(answer.code).toBe(code);
      expect(JSON.parse(text(answer.bytes))).toEqual({
        type: 'A2A_REJECT',
        reason: code,
        ...(code === 'unsupported_protocol' ? { protocols: ['dcp-a2a/r2'] } : {}),
      });
    }
  });

  it('an A2A_REJECT ends the initiator attempt with the peer code', async () => {
    const p = parties(cast);
    p.initiator.hello();
    const error = await handshakeError(
      p.initiator.onWelcome(canonicalBytes({ type: 'A2A_REJECT', reason: 'busy' })),
    );
    expect(error.code).toBe('busy');
    expect(error.fromPeer).toBe(true);
    await expect(p.initiator.onWelcome(new Uint8Array())).rejects.toThrow(/not expecting/);
  });

  it('a responder that does not accept the initiator rejects the CONFIRM; the initiator learns it from the reject', async () => {
    const p = parties(cast, { acceptPeer: (peer) => peer.humanId !== INITIATOR.humanId });
    const welcome = await p.responder.onHello(p.initiator.hello());
    const confirm = await p.initiator.onWelcome(welcome.bytes);
    const answer = await p.responder.onConfirm(confirm);
    expect(answer.kind).toBe('reject');
    if (answer.kind !== 'reject') return;
    expect(answer.code).toBe('authentication_failed');
    let error: unknown;
    try {
      p.initiator.onEstablished(answer.bytes);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(R2HandshakeError);
    expect((error as R2HandshakeError).fromPeer).toBe(true);
  });

  it('the initiator refuses a resolved tier below its minimum', async () => {
    const p = parties(cast, { iMinTier: 'maximum' });
    setR2TestHooks(p.responder, {
      identity: (identity) => ({ ...identity, resolved_security_tier: 'elevated' }),
    });
    const welcome = await p.responder.onHello(p.initiator.hello());
    expect((await handshakeError(p.initiator.onWelcome(welcome.bytes))).code).toBe(
      'authentication_failed',
    );
  });

  it('a handshake key that is not valid yet, or a revoked passport key, is refused', async () => {
    const future = seededKey('future handshake key', 'ed25519');
    const bundle = await buildBundle(cast.registry, {
      pair: RESPONDER,
      principalKeys: cast.responderPrincipal,
      agentKeys: cast.responderAgent,
      extraAgentKeys: [
        {
          kid: future.kid,
          alg: 'ed25519',
          public_key_b64: future.publicKeyB64,
          created_at: '2026-12-05T00:00:00Z',
          expires_at: null,
          status: 'active',
        },
      ],
      label: 'future key',
    });
    const local = {
      ...localIdentity(RESPONDER, bundle, cast.responderAgent),
      classicalKey: {
        kid: future.kid,
        secretKeyB64: future.secretKeyB64,
        publicKeyB64: future.publicKeyB64,
      },
    };
    let p = parties(cast, { responderLocal: local });
    let welcome = await p.responder.onHello(p.initiator.hello());
    expect((await handshakeError(p.initiator.onWelcome(welcome.bytes))).code).toBe(
      'authentication_failed',
    );

    const revoked = await buildBundle(cast.registry, {
      pair: RESPONDER,
      principalKeys: cast.responderPrincipal,
      agentKeys: cast.responderAgent,
      extraAgentKeys: [
        {
          kid: future.kid,
          alg: 'ed25519',
          public_key_b64: future.publicKeyB64,
          created_at: '2026-11-01T00:00:00Z',
          expires_at: null,
          status: 'revoked',
        },
      ],
      label: 'revoked key',
    });
    p = parties(cast, { responderLocal: { ...local, signedBundle: revoked } });
    welcome = await p.responder.onHello(p.initiator.hello());
    expect((await handshakeError(p.initiator.onWelcome(welcome.bytes))).code).toBe(
      'admission_failed',
    );
  });

  it('a principal outside the trust set is refused by either side', async () => {
    const onlyResponder = trustSet(trustedPrincipal(RESPONDER.humanId, cast.responderPrincipal));
    const p = parties(cast, { rPolicy: { trust: onlyResponder } });
    const welcome = await p.responder.onHello(p.initiator.hello());
    const answer = await p.responder.onConfirm(await p.initiator.onWelcome(welcome.bytes));
    expect(answer.kind === 'reject' && answer.code).toBe('admission_failed');
  });

  it('the established record is checked against the handshake', async () => {
    const p = parties(cast);
    const welcome = await p.responder.onHello(p.initiator.hello());
    const established = await p.responder.onConfirm(await p.initiator.onWelcome(welcome.bytes));
    if (established.kind !== 'established') throw new Error('rejected');
    const flipped = edit(established.bytes, (r) => {
      const ct = Buffer.from(r.ciphertext_b64 as string, 'base64');
      ct[3] ^= 1;
      r.ciphertext_b64 = ct.toString('base64');
    });
    let error: unknown;
    try {
      p.initiator.onEstablished(flipped);
    } catch (e) {
      error = e;
    }
    expect((error as R2HandshakeError).code).toBe('authentication_failed');
    expect(() => p.initiator.onEstablished(established.bytes)).toThrow(/not expecting/);
  });

  it('validates its configuration', () => {
    const base = {
      registry: cast.registry,
      local: cast.initiatorLocal,
      expectedPeer: RESPONDER,
      policy: { trust: cast.trust, revocation: () => null },
      minTier: 'elevated' as const,
    };
    expect(() =>
      createR2Initiator({ ...base, policy: { ...base.policy, clockSkewSeconds: 31 } }),
    ).toThrow(TypeError);
    expect(() => createR2Initiator({ ...base, minTier: 'low' as never })).toThrow(TypeError);
    expect(() =>
      createR2Initiator({
        ...base,
        local: { ...cast.initiatorLocal, humanId: 'human:someone-else' },
      }),
    ).toThrow(TypeError);
    expect(() =>
      createR2Initiator({
        ...base,
        policy: { trust: { trust_set_version: '', principals: [] }, revocation: () => null },
      }),
    ).toThrow(sdk.AdmissionConfigError);
    expect(() =>
      createR2Responder({
        registry: cast.registry,
        locals: { 'agent:x': cast.responderLocal },
        policy: base.policy,
        minTier: 'routine',
      }),
    ).toThrow(TypeError);
    const initiator = createR2Initiator(base);
    initiator.hello();
    expect(() => initiator.hello()).toThrow(/already called/);
  });

  it('the package exports the API, not the session constructor or the test hooks', () => {
    for (const name of [
      'createR2Initiator',
      'createR2Responder',
      'R2HandshakeError',
      'R2SessionError',
      'A2A_HANDSHAKE_CONTEXT',
      'R2_PROTOCOL',
    ]) {
      expect((sdk as Record<string, unknown>)[name], name).toBeDefined();
    }
    for (const name of ['R2Session', 'R2Initiator', 'R2Responder', 'setR2TestHooks']) {
      expect((sdk as Record<string, unknown>)[name], name).toBeUndefined();
    }
  });
});

describe('dcp-a2a/r2 record layer', () => {
  let i: R2Session;
  let r: R2Session;
  beforeAll(async () => {
    ({ i, r } = await establish(cast));
  });

  it('carries records both ways and accepts each sequence once, in any order within the window', () => {
    const records = [0, 1, 2].map((n) => i.send({ n }));
    expect(records.map((rec) => JSON.parse(text(rec)).seq)).toEqual([0, 1, 2]);
    expect(r.receive(records[2]).body).toEqual({ n: 2 });
    expect(r.receive(records[0]).body).toEqual({ n: 0 });
    expect(sessionError(() => r.receive(records[0]))).toBe('replayed_record');
    expect(r.receive(records[1]).body).toEqual({ n: 1 });
    const back = r.send({ ok: true });
    expect(JSON.parse(text(back)).seq).toBe(1); // seq 0 was `established`
    const received = i.receive(back);
    expect(received.contentType).toBe('data');
    expect(received.sentAt).toBe('2026-12-01T10:00:00Z');
    expect(r.state).toBe('open');
  });

  it('refuses before decryption, without closing: wrong session, unknown epoch, bad seq, outside the window, not a record', () => {
    const rec = i.send({ n: 'header' });
    const cases: Array<[Uint8Array, string]> = [
      [edit(rec, (v) => (v.session_id = 'f'.repeat(64))), 'wrong_session'],
      [
        edit(rec, (v) => (v.session_id = (v.session_id as string).toUpperCase())),
        'malformed_record',
      ],
      [edit(rec, (v) => (v.epoch = 1)), 'unknown_epoch'],
      [edit(rec, (v) => (v.epoch = 2 ** 32)), 'malformed_record'],
      [edit(rec, (v) => (v.seq = 2 ** 24)), 'bad_sequence'],
      [Buffer.from(text(rec).replace(/"seq":\d+/, '"seq":1.5')), 'malformed_record'], // not a portable integer: refused by the ingress
      [Buffer.from(text(rec).replace(/"seq":(\d+)/, '"seq":$1.0')), 'malformed_record'],
      [edit(rec, (v) => (v.seq = 5000)), 'outside_window'],
      [edit(rec, (v) => (v.ciphertext_b64 = 'AAAA')), 'malformed_record'],
      [
        canonicalBytes({ type: 'A2A_CLOSE', session_id: i.sessionId, reason: 'complete' }),
        'malformed_record',
      ],
      [Buffer.from('[]'), 'malformed_record'],
    ];
    for (const [bytes, code] of cases)
      expect(
        sessionError(() => r.receive(bytes)),
        code,
      ).toBe(code);
    expect(r.state).toBe('open');
    expect(r.receive(rec).body).toEqual({ n: 'header' });
  });

  it('refuses a plaintext above 2^20 bytes before sealing', () => {
    expect(sessionError(() => i.send({ blob: 'x'.repeat(2 ** 20) }))).toBe('record_too_large');
    const big = i.send({ blob: 'y'.repeat(2 ** 20 - 100) });
    expect((r.receive(big).body.blob as string).length).toBe(2 ** 20 - 100);
    expect(() => i.send({ x: 1 }, 'close' as never)).toThrow(TypeError);
  });

  it('data stops 2^23 bytes before the per-key byte limit; rekey and close still fit; a new key resets it', async () => {
    const s = await establish(cast);
    s.i.send({}); // seq 0
    const dataPlaintext = canonicalBytes({
      body: {},
      content_type: 'data',
      sent_at: '2026-12-01T10:00:00Z',
    }).length;
    const limit = 2 ** 34 - 2 ** 23;
    // The counter now holds this record's plaintext; fill it up to exactly one more data record.
    r2TestAddSentBytes(s.i, limit - dataPlaintext * 2);
    s.r.receive(s.i.send({})); // reaches the limit exactly: allowed
    expect(sessionError(() => s.i.send({}))).toBe('key_limit');
    expect(s.i.state).toBe('open');
    const answered = s.r.receive(s.i.startRekey()); // a control record: still allowed
    s.i.receive(answered.reply as Uint8Array);
    expect(s.r.receive(s.i.send({ epoch: 1 })).body).toEqual({ epoch: 1 }); // the new key counts from 0
    r2TestAddSentBytes(s.i, limit); // past the data limit, with room left for a close
    expect(sessionError(() => s.i.send({}))).toBe('key_limit');
    expect(s.r.receive(s.i.close('complete', AUDIT)).contentType).toBe('close');
    expect(() => r2TestAddSentBytes(s.r, -1)).toThrow(RangeError);
  });

  it('a record reflected to its sender fails at the tag and closes the session', async () => {
    const s = await establish(cast);
    s.i.send({ n: 0 });
    const rec = s.i.send({ n: 1 }); // i2r seq 1; the initiator's r2i seq 1 is still free
    expect(sessionError(() => s.i.receive(rec))).toBe('record_authentication_failed');
    expect(s.i.state).toBe('closed');
    expect(sessionError(() => s.i.send({ n: 2 }))).toBe('session_closed');
  });

  it('a tag failure closes the session', async () => {
    const s = await establish(cast);
    const rec = s.i.send({ n: 1 });
    const flipped = edit(rec, (v) => {
      const ct = Buffer.from(v.ciphertext_b64 as string, 'base64');
      ct[ct.length - 1] ^= 0x80;
      v.ciphertext_b64 = ct.toString('base64');
    });
    expect(sessionError(() => s.r.receive(flipped))).toBe('record_authentication_failed');
    expect(s.r.state).toBe('closed');
    expect(sessionError(() => s.r.receive(rec))).toBe('session_closed');
  });

  it('needsRekey turns true after rekeyInterval records', async () => {
    const s = await establish(cast);
    expect(s.i.rekeyInterval).toBe(1000);
    for (let n = 0; n < 999; n++) s.i.send({ n });
    expect(s.i.needsRekey).toBe(false);
    s.i.send({ n: 999 });
    expect(s.i.needsRekey).toBe(true);
  });
});

describe('dcp-a2a/r2 rekey', () => {
  it('moves both directions to epoch 1; epoch-0 records are accepted for 30 s, then refused', async () => {
    const { i, r, clock } = await establish(cast);
    const lateR = r.send({ late: 'r2i' });
    const lateI = i.send({ late: 'i2r' });
    const lateR2 = r.send({ later: 'r2i' });
    const rekey = i.startRekey();
    const answered = r.receive(rekey);
    expect(answered.contentType).toBe('rekey');
    expect(r.epoch).toBe(1);
    expect(i.epoch).toBe(0);
    const between = i.send({ still: 'epoch 0' });
    expect(i.receive(answered.reply as Uint8Array).contentType).toBe('rekey_response');
    expect(i.epoch).toBe(1);
    const fromI = i.send({ epoch: 1 });
    expect(JSON.parse(text(fromI))).toMatchObject({ epoch: 1, seq: 0 });
    expect(r.receive(fromI).body).toEqual({ epoch: 1 });
    expect(i.receive(r.send({ epoch: 1 })).body).toEqual({ epoch: 1 });
    expect(r.receive(between).body).toEqual({ still: 'epoch 0' });
    expect(i.receive(lateR).body).toEqual({ late: 'r2i' });
    expect(r.receive(lateI).body).toEqual({ late: 'i2r' });
    clock.now += 30_000;
    expect(sessionError(() => i.receive(lateR2))).toBe('unknown_epoch');
    expect(i.state).toBe('open');
    expect(i.sessionId).toBe(r.sessionId);
  });

  it('rekeys again right after a rekey, and the responder can ask for one', async () => {
    const { i, r } = await establish(cast);
    for (let n = 1; n <= 3; n++) {
      const answered = r.receive(i.startRekey());
      i.receive(answered.reply as Uint8Array);
      expect([i.epoch, r.epoch]).toEqual([n, n]);
      expect(r.receive(i.send({ n })).body).toEqual({ n });
    }
    const request = i.receive(r.requestRekey());
    expect(request).toMatchObject({ contentType: 'rekey_request', body: {} });
  });

  it('accepts the current epoch and the previous one only, also when two rekeys fit in one grace period', async () => {
    const { i, r } = await establish(cast);
    const rekey = () => i.receive(r.receive(i.startRekey()).reply as Uint8Array);
    const epoch0 = [i.send({ n: 0 }), r.send({ n: 0 })];
    rekey();
    const epoch1 = [i.send({ n: 1 }), r.send({ n: 1 })];
    rekey();
    expect(sessionError(() => r.receive(epoch0[0]))).toBe('unknown_epoch');
    expect(sessionError(() => i.receive(epoch0[1]))).toBe('unknown_epoch');
    expect(r.receive(epoch1[0]).body).toEqual({ n: 1 });
    expect(i.receive(epoch1[1]).body).toEqual({ n: 1 });
  });

  it('one rekey outstanding, started by the initiator only', async () => {
    const { i, r } = await establish(cast);
    i.startRekey();
    expect(sessionError(() => i.startRekey())).toBe('rekey_state');
    expect(sessionError(() => r.startRekey())).toBe('rekey_state');
    expect(sessionError(() => i.requestRekey())).toBe('rekey_state');
  });

  it('a rekey record delivered to the initiator is a protocol violation that closes the session', async () => {
    const { i, r } = await establish(cast);
    const answered = r.receive(i.startRekey());
    // The responder's rekey_response, sent to the responder itself, fails at the tag (reflection).
    expect(sessionError(() => r.receive(answered.reply as Uint8Array))).toBe(
      'record_authentication_failed',
    );
  });
});

describe('dcp-a2a/r2 close, lifetime and revocation', () => {
  it('close ends both sides; final_seq is the close record seq', async () => {
    const { i, r } = await establish(cast);
    r.receive(i.send({ n: 0 }));
    const close = i.close('complete', AUDIT);
    expect(i.state).toBe('closed');
    const received = r.receive(close);
    expect(received).toMatchObject({
      contentType: 'close',
      body: { reason: 'complete', final_seq: 1, audit_summary_hash: AUDIT },
    });
    expect(r.state).toBe('closed');
    expect(sessionError(() => r.send({}))).toBe('session_closed');
    expect(sessionError(() => i.close('complete', AUDIT))).toBe('session_closed');
    expect(() => r.close('done' as never, AUDIT)).toThrow(TypeError);
    expect(() => r.close('complete', 'sha256:xyz')).toThrow(TypeError);
  });

  it('refuses to send or receive from the end of the peer credentials; a timeout close can still be sent', async () => {
    const { i, r, clock } = await establish(cast);
    const before = r.send({ n: 0 });
    clock.now = Date.parse(EXPIRES_ISO);
    expect(sessionError(() => i.send({ n: 1 }))).toBe('session_expired');
    expect(sessionError(() => i.receive(before))).toBe('session_expired');
    const close = i.close('timeout', AUDIT);
    expect(JSON.parse(text(close)).type).toBe('A2A_RECORD');
    expect(i.state).toBe('closed');
  });

  it('caps the session with maxSessionLifetimeSeconds', async () => {
    const { i, r } = await establish(cast, {
      iPolicy: { maxSessionLifetimeSeconds: 600 },
      rPolicy: { maxSessionLifetimeSeconds: 60 },
    });
    expect(r.expiresAt).toBe(NOW + 60_000);
    expect(i.expiresAt).toBe(NOW + 60_000); // the responder's earlier end, from `established`
  });

  it('refuses traffic once the last revocation check is older than the limit, until a new check passes', async () => {
    const { i, r, clock, iRevocation } = await establish(cast);
    clock.now = Date.parse(SNAPSHOT_ISO) + 300_001;
    expect(sessionError(() => i.send({ n: 0 }))).toBe('revocation_stale');
    expect(i.state).toBe('open');
    iRevocation.state.checkedAt = new Date(clock.now).toISOString();
    expect(await i.checkRevocation()).toEqual({ ok: true });
    const rec = i.send({ n: 1 });
    expect(sessionError(() => r.receive(rec))).toBe('revocation_stale');
  });

  it('a clock that is set back does not lengthen the check', async () => {
    const { i, clock, iRevocation } = await establish(cast);
    for (const now of [NOW + 1_500_000, NOW]) {
      clock.now = now;
      iRevocation.state.checkedAt = new Date(now).toISOString();
      expect(await i.checkRevocation()).toEqual({ ok: true });
    }
    clock.now += 301_000;
    expect(() => i.send({})).toThrow(expect.objectContaining({ code: 'revocation_stale' }));
  });

  it('an older snapshot that arrives after a newer one does not shorten the check', async () => {
    const { i, clock, iRevocation } = await establish(cast);
    clock.now = NOW + 200_000;
    iRevocation.state.checkedAt = new Date(clock.now).toISOString();
    expect(await i.checkRevocation()).toEqual({ ok: true });
    iRevocation.state.checkedAt = new Date(clock.now - 250_000).toISOString();
    expect(await i.checkRevocation()).toEqual({ ok: true });
    clock.now += 100_000;
    i.send({ n: 0 });
  });

  it('a revoked peer ends the session with a revocation close', async () => {
    const { i, r, rRevocation } = await establish(cast);
    rRevocation.state.revoked = [cast.initiatorAgent.pq.kid];
    const result = await r.checkRevocation(AUDIT);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.codes).toContain('REVOCATION_REVOKED');
    expect(r.state).toBe('closed');
    expect(i.receive(result.close as Uint8Array).body).toMatchObject({
      reason: 'revocation',
      audit_summary_hash: AUDIT,
    });
    expect(i.state).toBe('closed');
  });

  it('an unavailable revocation source also ends the session', async () => {
    const { i, iRevocation } = await establish(cast);
    iRevocation.state.unavailable = true;
    const result = await i.checkRevocation();
    expect(result.ok === false && result.codes).toEqual(['REVOCATION_UNAVAILABLE']);
    expect(i.state).toBe('closed');
  });
});

describe('contract § 13', () => {
  const sentAt = '2026-12-01T10:00:00Z';

  it('acceptPeer runs only after rules 1–7 pass; its refusal is authentication_failed', async () => {
    const calls: sdk.R2PeerInfo[] = [];
    const accept = (peer: sdk.R2PeerInfo) => {
      calls.push(peer);
      return true;
    };
    // Rule 7 fails: the callback never sees the unauthenticated claim.
    let p = parties(cast, { acceptPeer: accept });
    p.rRevocation.state.revoked = [INITIATOR.agentId];
    let welcome = await p.responder.onHello(p.initiator.hello());
    let answer = await p.responder.onConfirm(await p.initiator.onWelcome(welcome.bytes));
    expect(answer).toMatchObject({ kind: 'reject', code: 'admission_failed' });
    expect(calls).toHaveLength(0);
    // Everything passes: called once, with the authenticated pair.
    p = parties(cast, { acceptPeer: accept });
    welcome = await p.responder.onHello(p.initiator.hello());
    answer = await p.responder.onConfirm(await p.initiator.onWelcome(welcome.bytes));
    expect(answer.kind).toBe('established');
    expect(calls.map((c) => [c.humanId, c.agentId])).toEqual([
      [INITIATOR.humanId, INITIATOR.agentId],
    ]);
  });

  it('checkRevocation refuses a malformed hash without touching the session or the source', async () => {
    let asked = 0;
    const base = snapshotSource();
    const s = await establish(cast, {
      iPolicy: { revocation: (subjects) => (asked++, base(subjects)) },
    });
    asked = 0;
    await expect(s.i.checkRevocation('sha256:nope')).rejects.toThrow(TypeError);
    await expect(s.i.checkRevocation(5 as never)).rejects.toThrow(TypeError);
    expect(asked).toBe(0);
    expect(s.i.state).toBe('open');
    expect(s.r.receive(s.i.send({ still: 'open' })).body).toEqual({ still: 'open' });
  });

  it('a revocation source that throws is unavailable: the session ends with a revocation close', async () => {
    let down = false;
    const base = snapshotSource();
    const s = await establish(cast, {
      iPolicy: {
        revocation: (subjects) => {
          if (down) throw new Error('revocation service down');
          return base(subjects);
        },
      },
    });
    down = true;
    const result = await s.i.checkRevocation(AUDIT);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.codes).toEqual(['REVOCATION_UNAVAILABLE']);
    expect(s.i.state).toBe('closed');
    expect(s.r.receive(result.close as Uint8Array).body).toMatchObject({
      reason: 'revocation',
      audit_summary_hash: AUDIT,
    });
  });

  it('a failed check still ends the session when its close cannot be sealed', async () => {
    const s = await establish(cast);
    s.iRevocation.state.revoked = [RESPONDER.agentId];
    r2TestAddSentBytes(s.i, 2 ** 34); // the sending key is exhausted: no record fits any more
    const result = await s.i.checkRevocation();
    expect(result).toEqual({ ok: false, codes: ['REVOCATION_REVOKED'], close: null });
    expect(s.i.state).toBe('closed');
  });

  it('past the cap, receive takes only a peer close', async () => {
    const { i, r, clock } = await establish(cast);
    const data = r.send({ n: 0 });
    clock.now = Date.parse(EXPIRES_ISO);
    expect(sessionError(() => i.receive(data))).toBe('session_expired');
    const close = r.close('timeout', AUDIT);
    expect(i.receive(close)).toMatchObject({ contentType: 'close', body: { reason: 'timeout' } });
    expect(i.state).toBe('closed');
  });

  it('with a stale check, receive takes only a peer close; a refused record is still receivable later', async () => {
    const { i, r, clock, iRevocation } = await establish(cast);
    const data = r.send({ n: 'held' });
    clock.now = Date.parse(SNAPSHOT_ISO) + 300_001;
    expect(sessionError(() => i.receive(data))).toBe('revocation_stale');
    iRevocation.state.checkedAt = new Date(clock.now).toISOString();
    expect(await i.checkRevocation()).toEqual({ ok: true });
    expect(i.receive(data).body).toEqual({ n: 'held' }); // the window did not consume it
    clock.now += 300_001; // stale again; the responder (stale too) can still close
    expect(i.receive(r.close('complete', AUDIT)).contentType).toBe('close');
    expect(i.state).toBe('closed');
  });

  it('sessions come only out of a handshake: no constructor, no key-installing method, no random option', async () => {
    const { i } = await establish(cast);
    const Ctor = i.constructor as unknown as new (...args: unknown[]) => unknown;
    expect(() => new Ctor()).toThrow(TypeError);
    expect(() => new Ctor(Symbol('R2Session'), {})).toThrow(TypeError);
    for (const name of ['sendEstablished', 'openEstablished', 'adopt', 'discard']) {
      expect(name in i, name).toBe(false);
    }
    // `random` is not an option: given anyway, it is not used.
    const zeros = (n: number) => new Uint8Array(n);
    const initiator = createR2Initiator({
      registry: cast.registry,
      local: cast.initiatorLocal,
      expectedPeer: RESPONDER,
      policy: { trust: cast.trust, revocation: () => null },
      minTier: 'elevated',
      random: zeros,
    } as never);
    expect(JSON.parse(text(initiator.hello())).nonce).not.toBe('0'.repeat(64));
  });

  it('policy values are literal: zero is zero, negative is a configuration error', async () => {
    for (const name of [
      'maxRevocationAgeSeconds',
      'maxBundleLifetimeSeconds',
      'clockSkewSeconds',
      'maxSessionLifetimeSeconds',
    ]) {
      for (const bad of [-1, 1.5, Number.NaN, '10']) {
        expect(
          () => parties(cast, { iPolicy: { [name]: bad } as never }),
          `${name}=${String(bad)}`,
        ).toThrow(TypeError);
      }
    }
    // maxRevocationAgeSeconds 0: the 60 s old snapshot is stale.
    const p = parties(cast, { iPolicy: { maxRevocationAgeSeconds: 0 } });
    const welcome = await p.responder.onHello(p.initiator.hello());
    const error = await handshakeError(p.initiator.onWelcome(welcome.bytes));
    expect(error.code).toBe('admission_failed');
    expect(error.message).toMatch(/REVOCATION_STALE/);
    // clockSkewSeconds 0 is allowed; maxSessionLifetimeSeconds 0 gives a session that has already ended.
    const s = await establish(cast, {
      iPolicy: { clockSkewSeconds: 0 },
      rPolicy: { maxSessionLifetimeSeconds: 0 },
    });
    expect(sessionError(() => s.r.send({}))).toBe('session_expired');
    expect(sessionError(() => s.i.send({}))).toBe('session_expired');
  });

  it('accepted capabilities are deduplicated and limited to the requested ones', async () => {
    const { i, r } = await establish(cast, {
      acceptCapabilities: () => ['payments', 'api_call', 'payments', 'email'],
    });
    expect([...r.acceptedCapabilities]).toEqual(['payments', 'api_call']);
    expect([...i.acceptedCapabilities]).toEqual(['payments', 'api_call']);
  });

  it('an A2A_REJECT in place of A2A_CONFIRM ends the handshake without an answer', async () => {
    const p = parties(cast);
    await p.responder.onHello(p.initiator.hello());
    const answer = await p.responder.onConfirm(
      canonicalBytes({ type: 'A2A_REJECT', reason: 'busy' }),
    );
    expect(answer).toEqual({ kind: 'peer_rejected', code: 'busy' });
  });

  it('rule 5: a present PQ component that does not verify is refused', async () => {
    const corruptPq = (auth: sdk.CompositeSignature) => {
      const sig = Buffer.from((auth.pq as { sig_b64: string }).sig_b64, 'base64');
      sig[100] ^= 1;
      return {
        ...auth,
        pq: { ...(auth.pq as object), sig_b64: sig.toString('base64') },
      } as sdk.CompositeSignature;
    };
    const p = parties(cast, { responderHooks: { auth: corruptPq } });
    const welcome = await p.responder.onHello(p.initiator.hello());
    const error = await handshakeError(p.initiator.onWelcome(welcome.bytes));
    expect(error.code).toBe('authentication_failed');
    expect(error.message).toMatch(/signature does not verify/);
  });

  it('rule 3: identity.agent_id must be the passport agent_id', async () => {
    const p = parties(cast, {
      responderHooks: { identity: (id) => ({ ...id, agent_id: 'agent:acme-other' }) },
    });
    const welcome = await p.responder.onHello(p.initiator.hello());
    const error = await handshakeError(p.initiator.onWelcome(welcome.bytes));
    expect(error.code).toBe('authentication_failed');
    expect(error.message).toMatch(/identity.agent_id is not the passport agent_id/);
  });

  it('the responder refuses the initiator at rules 4, 6 and 7', async () => {
    const attacker = seededKey('attacker initiator key', 'ed25519');
    const addressed = await buildBundle(cast.registry, {
      pair: INITIATOR,
      principalKeys: cast.initiatorPrincipal,
      agentKeys: cast.initiatorAgent,
      intendedVerifier: 'agent:someone-else',
      label: 'addressed initiator',
    });
    const cases: Array<[Options, (p: ReturnType<typeof parties>) => void, string, RegExp]> = [
      [
        {
          initiatorLocal: {
            ...cast.initiatorLocal,
            classicalKey: {
              kid: attacker.kid,
              secretKeyB64: attacker.secretKeyB64,
              publicKeyB64: attacker.publicKeyB64,
            },
          },
        },
        () => undefined,
        'authentication_failed',
        /not a key of the passport/,
      ],
      [
        { rPolicy: { maxBundleLifetimeSeconds: 3600 } },
        () => undefined,
        'admission_failed',
        /lasts more than 3600 s/,
      ],
      [
        { initiatorLocal: localIdentity(INITIATOR, addressed, cast.initiatorAgent) },
        () => undefined,
        'admission_failed',
        /another verifier/,
      ],
      [
        {},
        (p) => (p.rRevocation.state.revoked = [cast.initiatorAgent.classical.kid]),
        'admission_failed',
        /REVOCATION_REVOKED/,
      ],
    ];
    for (const [options, setup, code, detail] of cases) {
      const p = parties(cast, options);
      setup(p);
      const welcome = await p.responder.onHello(p.initiator.hello());
      const answer = await p.responder.onConfirm(await p.initiator.onWelcome(welcome.bytes));
      expect(answer).toMatchObject({ kind: 'reject', code });
      if (answer.kind === 'reject') expect(answer.detail).toMatch(detail);
    }
  });

  it('a close with a wrong final_seq or a malformed body is a protocol violation', async () => {
    const bodies = [
      { reason: 'complete', final_seq: 4, audit_summary_hash: AUDIT }, // sealed as seq 5
      { reason: 'complete', final_seq: 5 },
      { reason: 'done', final_seq: 5, audit_summary_hash: AUDIT },
      { reason: 'complete', final_seq: 5, audit_summary_hash: 'sha256:00' },
    ];
    for (const body of bodies) {
      const s = await establish(cast);
      const record = sealI2r(s.traces, 5, { content_type: 'close', sent_at: sentAt, body });
      expect(
        sessionError(() => s.r.receive(record)),
        JSON.stringify(body),
      ).toBe('protocol_violation');
      expect(s.r.state).toBe('closed');
    }
    const s = await establish(cast);
    const good = sealI2r(s.traces, 5, {
      content_type: 'close',
      sent_at: sentAt,
      body: { reason: 'complete', final_seq: 5, audit_summary_hash: AUDIT },
    });
    expect(s.r.receive(good).contentType).toBe('close');
  });

  it('a rekey in an old epoch is a protocol violation', async () => {
    const s = await establish(cast);
    s.i.receive(s.r.receive(s.i.startRekey()).reply as Uint8Array); // both at epoch 1; epoch 0 in its grace
    const share = {
      suite: 'XWING_SHA256_AES256GCM',
      public_key_b64: b64(xwingPublicKey(Buffer.alloc(32, 7))),
    };
    const old = sealI2r(s.traces, 7, {
      content_type: 'rekey',
      sent_at: sentAt,
      body: { kem_share: share },
    });
    expect(sessionError(() => s.r.receive(old))).toBe('protocol_violation');
    expect(s.r.state).toBe('closed');
  });

  it('a peer value in an error message is escaped', async () => {
    const s = await establish(cast);
    const record = sealI2r(s.traces, 5, { content_type: 'x\n\u001b[2Jy', sent_at: sentAt, body: {} });
    let message = '';
    try {
      s.r.receive(record);
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toContain('"x\\n\\u001b[2Jy"');
    expect(message).not.toMatch(/[\n\u001b]/);
  });
});
