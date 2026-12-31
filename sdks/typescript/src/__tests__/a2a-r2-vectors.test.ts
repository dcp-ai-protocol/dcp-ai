/**
 * tests/interop/v2/a2a_r2_vectors.json: the committed file is what its generator writes now, and the vectors
 * replay through the public API as another SDK would replay them (handshake in both roles, every negative case,
 * the records scenarios and the rekey).
 *
 * To rewrite the file: A2A_R2_WRITE_VECTORS=1 npx --no -- vitest run src/__tests__/a2a-r2-vectors.test.ts
 */
import { existsSync, readFileSync, writeFileSync } from 'fs';
import nacl from 'tweetnacl';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  R2HandshakeError,
  R2SessionError,
  createR2Initiator,
  createR2Responder,
  type R2LocalIdentity,
  type R2PeerPolicy,
  type R2Session,
  type RevocationSubjects,
} from '../index.js';
import { setR2TestHooks } from '../a2a/r2/handshake.js';
import { r2NewSession } from '../a2a/r2/session.js';
import {
  R2_DEFAULTS,
  aeadOpen,
  recordAad,
  recordNonce,
  trafficKeys,
} from '../a2a/r2/primitives.js';
import { makeRegistry, replayRandom } from './a2a-r2-fixtures.js';
import {
  A2A_R2_VECTORS_PATH,
  generateA2aR2Vectors,
  serializeVectors,
} from './generate-a2a-r2-vectors.js';

describe('a2a_r2_vectors.json is what the generator writes', () => {
  it('matches a fresh generation byte for byte', async () => {
    const fresh = serializeVectors(await generateA2aR2Vectors());
    if (process.env.A2A_R2_WRITE_VECTORS === '1') writeFileSync(A2A_R2_VECTORS_PATH, fresh);
    expect(existsSync(A2A_R2_VECTORS_PATH)).toBe(true);
    expect(readFileSync(A2A_R2_VECTORS_PATH, 'utf8') === fresh).toBe(true);
  }, 120_000);
});

/* eslint-disable @typescript-eslint/no-explicit-any */
const V: any = JSON.parse(readFileSync(A2A_R2_VECTORS_PATH, 'utf8'));
const HS = V.handshake;
const NOW = Date.parse(HS.now);
const bytes = (s: string) => Buffer.from(s, 'utf8');
const text = (b: Uint8Array) => Buffer.from(b).toString('utf8');
const fromHex = (s: string) => Buffer.from(s, 'hex');
const registry = makeRegistry(true);

/** A key of the vectors from its seed, checked against its kid and public key. */
function key(k: any) {
  const seed = fromHex(k.seed_hex);
  const pair = k.alg === 'ed25519' ? nacl.sign.keyPair.fromSeed(seed) : ml_dsa65.keygen(seed);
  expect(Buffer.from(pair.publicKey).toString('base64')).toBe(k.public_key_b64);
  return {
    kid: k.kid,
    secretKeyB64: Buffer.from(pair.secretKey).toString('base64'),
    publicKeyB64: k.public_key_b64,
  };
}

function local(party: any): R2LocalIdentity {
  return {
    agentId: party.agent_id,
    humanId: party.human_id,
    signedBundle: party.signed_bundle,
    classicalKey: key(party.agent_keys.classical),
    pqKey: key(party.agent_keys.pq),
  };
}

/** The revocation source of the vectors: every subject not_revoked as of checked_at, with the case overrides. */
function policy(overrides: any = {}): R2PeerPolicy {
  return {
    trust: overrides.trust_set ?? HS.trust_set,
    revocation:
      overrides.revocation === null
        ? () => null
        : (subjects: RevocationSubjects) => ({
            checked_at: overrides.revocation_checked_at ?? HS.revocation.checked_at,
            agents: Object.fromEntries(
              subjects.agent_ids.map((id) => [id, 'not_revoked' as const]),
            ),
            keys: Object.fromEntries(
              subjects.kids.map((kid) => [
                kid,
                (overrides.revoked_kids ?? []).includes(kid)
                  ? ('revoked' as const)
                  : ('not_revoked' as const),
              ]),
            ),
          }),
    allowedAgentIds: overrides.allowed_agent_ids,
    now: () => NOW,
  };
}

const R = HS.randomness;
function initiator(overrides: any = {}) {
  const i = HS.parties.initiator;
  const expected = overrides.expected_peer ?? i.expected_peer;
  const party = createR2Initiator({
    registry,
    local: local(i),
    expectedPeer: { humanId: expected.human_id, agentId: expected.agent_id },
    policy: policy(overrides),
    minTier: i.min_security_tier,
    requestedCapabilities: i.requested_capabilities,
  });
  // The recorded randomness goes in through the test hook: it is never a public option (contract § 13.4).
  setR2TestHooks(party, {
    random: replayRandom([
      fromHex(R.initiator.xwing_seed_hex),
      fromHex(R.initiator.nonce_bytes_hex),
      fromHex(V.rekey.initiator_xwing_seed_hex),
    ]),
  });
  return party;
}

function responder(overrides: any = {}) {
  const r = HS.parties.responder;
  const party = createR2Responder({
    registry,
    locals: { [r.agent_id]: local(r) },
    policy: policy(overrides),
    minTier: r.min_security_tier,
  });
  setR2TestHooks(party, {
    random: replayRandom([
      fromHex(R.responder.nonce_bytes_hex),
      fromHex(R.responder.eseed_hex),
      fromHex(V.rekey.responder_eseed_hex),
    ]),
  });
  return party;
}

describe('a2a_r2 vectors: the handshake replays in both roles', () => {
  let i: R2Session;
  let r: R2Session;
  beforeAll(async () => {
    const ini = initiator();
    expect(text(ini.hello())).toBe(HS.messages.hello);
    expect(text(await ini.onWelcome(bytes(HS.messages.welcome)))).toBe(HS.messages.confirm);
    i = ini.onEstablished(bytes(HS.messages.established));

    const res = responder();
    const welcome = await res.onHello(bytes(HS.messages.hello));
    expect(welcome.kind).toBe('welcome');
    expect(text(welcome.bytes)).toBe(HS.messages.welcome);
    const established = await res.onConfirm(bytes(HS.messages.confirm));
    if (established.kind !== 'established') throw new Error(`rejected: ${established.code}`);
    expect(text(established.bytes)).toBe(HS.messages.established);
    r = established.session;
  });

  it('both sides reach the recorded session and outcome', () => {
    expect(i.sessionId).toBe(HS.session_id);
    expect(r.sessionId).toBe(HS.session_id);
    expect({ human_id: i.peer.humanId, agent_id: i.peer.agentId }).toEqual(
      HS.outcome.initiator_sees,
    );
    expect({ human_id: r.peer.humanId, agent_id: r.peer.agentId }).toEqual(
      HS.outcome.responder_sees,
    );
    expect(i.resolvedSecurityTier).toBe(HS.outcome.resolved_security_tier);
    expect([...i.acceptedCapabilities]).toEqual(HS.outcome.accepted_capabilities);
    expect(i.expiresAt).toBe(Date.parse(HS.outcome.session_expires_at));
    expect(JSON.parse(HS.sealed_plaintexts.established).body.session_id).toBe(HS.session_id);
  });

  it('the records after `established` and the rekey replay byte for byte', () => {
    const [toR, toI] = HS.records_after;
    expect(text(i.send(toR.body))).toBe(toR.record);
    expect(text(r.send(toI.body))).toBe(toI.record);
    expect(r.receive(bytes(toR.record)).body).toEqual(toR.body);
    expect(i.receive(bytes(toI.record)).body).toEqual(toI.body);

    const rk = V.rekey;
    expect(text(i.startRekey())).toBe(rk.rekey_record);
    const answered = r.receive(bytes(rk.rekey_record));
    expect(text(answered.reply as Uint8Array)).toBe(rk.rekey_response_record);
    i.receive(bytes(rk.rekey_response_record));
    const [e1ToR, e1ToI] = rk.records_epoch1;
    expect(text(i.send(e1ToR.body))).toBe(e1ToR.record);
    expect(text(r.send(e1ToI.body))).toBe(e1ToI.record);
    expect(r.receive(bytes(e1ToR.record)).body).toEqual(e1ToR.body);
    expect(i.receive(bytes(e1ToI.record)).body).toEqual(e1ToI.body);
    expect(i.receive(bytes(rk.grace.record)).body).toEqual({ late: true });
  });

  it('the established record opens with the recorded application secret', () => {
    const record = JSON.parse(HS.messages.established);
    expect(record).toMatchObject({
      type: 'A2A_RECORD',
      session_id: HS.session_id,
      epoch: 0,
      seq: 0,
    });
    const { key: k, iv } = trafficKeys(fromHex(HS.secrets.ap_r2i_hex));
    const aad = recordAad(fromHex(HS.secrets.sid_hex), 'r2i', 0, 0);
    const plaintext = aeadOpen(
      k,
      recordNonce(iv, 0),
      aad,
      Buffer.from(record.ciphertext_b64, 'base64'),
    );
    expect(text(plaintext as Buffer)).toBe(HS.sealed_plaintexts.established);
  });
});

describe('a2a_r2 vectors: every negative case fails as stated', () => {
  it('every negative case and refused record step names the check that fails', () => {
    for (const c of V.handshake_negative)
      expect(typeof c.reason === 'string' && c.reason.length > 0, c.name).toBe(true);
    for (const scenario of V.records.negative.scenarios) {
      for (const step of scenario.steps)
        expect(step.expected === 'accept' || typeof step.reason === 'string', step.note).toBe(true);
    }
  });

  for (const c of V.handshake_negative) {
    it(`${c.name}: ${c.side} → ${c.expected_code}`, async () => {
      if (c.side === 'initiator') {
        const ini = initiator(c.overrides);
        expect(text(ini.hello())).toBe(HS.messages.hello);
        let error: unknown;
        try {
          await ini.onWelcome(bytes(c.welcome ?? HS.messages.welcome));
        } catch (e) {
          error = e;
        }
        expect(error).toBeInstanceOf(R2HandshakeError);
        expect((error as R2HandshakeError).code).toBe(c.expected_code);
        expect((error as R2HandshakeError).fromPeer).toBe(false);
        return;
      }
      const res = responder(c.overrides);
      if (c.step === 'hello') {
        const answer = await res.onHello(bytes(c.hello));
        expect(answer).toMatchObject({ kind: 'reject', code: c.expected_code });
        expect(text(answer.bytes)).toBe(c.expected_reject);
        return;
      }
      const welcome = await res.onHello(bytes(HS.messages.hello));
      expect(text(welcome.bytes)).toBe(HS.messages.welcome);
      const answer = await res.onConfirm(bytes(c.confirm));
      expect(answer).toMatchObject({ kind: 'reject', code: c.expected_code });
      if (answer.kind === 'reject') expect(text(answer.bytes)).toBe(c.expected_reject);
    });
  }

  for (const c of V.hello_accepted) {
    it(`accepts ${c.name}`, async () => {
      const answer = await responder().onHello(bytes(c.hello));
      expect(answer.kind).toBe(c.expected);
    });
  }
});

describe('a2a_r2 vectors: record scenarios', () => {
  const rec = V.records;
  for (const scenario of rec.negative.scenarios) {
    it(scenario.name, () => {
      // The receiver of the vectors: a responder-side session over the given application secrets.
      const session = r2NewSession({
        role: 'responder',
        sid: fromHex(rec.sid_hex),
        master: Buffer.alloc(32),
        i2r: fromHex(rec.ap_i2r_hex),
        r2i: fromHex(rec.ap_r2i_hex),
        peer: { humanId: 'h', agentId: 'a' },
        resolvedSecurityTier: 'elevated',
        acceptedCapabilities: [],
        expiresAt: NOW + 3_600_000,
        rekeyInterval: R2_DEFAULTS.rekeyInterval,
        revocationSubjects: { agent_ids: [], kids: [] },
        revocationSource: () => null,
        revocationCheckedAt: NOW,
        maxRevocationAgeSeconds: 300,
        now: () => NOW,
        random: () => new Uint8Array(),
      });
      for (const step of scenario.steps) {
        let got = 'accept';
        try {
          session.receive(bytes(step.record));
        } catch (e) {
          if (!(e instanceof R2SessionError)) throw e;
          got = e.code;
        }
        expect(got, step.note).toBe(step.expected);
      }
    });
  }

  it('positive records: nonce and AAD from their definitions', () => {
    for (const p of rec.positive) {
      const iv = fromHex(p.iv_hex);
      const nonce = Buffer.from(iv);
      const seq = Buffer.alloc(8);
      seq.writeBigUInt64BE(BigInt(p.seq));
      for (let n = 0; n < 8; n++) nonce[4 + n] ^= seq[n];
      expect(nonce.toString('hex')).toBe(p.nonce_hex);
      expect(recordAad(fromHex(rec.sid_hex), p.direction, p.epoch, p.seq).toString('hex')).toBe(
        p.aad_hex,
      );
    }
  });
});
