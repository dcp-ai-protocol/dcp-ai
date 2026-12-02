/**
 * A2A r2 primitives: labeled HKDF, transcript hash, X-Wing (with the two DCP refusals), AES-256-GCM, the
 * record nonce and AAD, and the new signature context.
 */
import { createHash, createHmac, createPrivateKey, createPublicKey, diffieHellman } from 'crypto';
import { describe, expect, it } from 'vitest';
import { XWing } from '@noble/post-quantum/hybrid.js';
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import {
  R2KemError,
  R2Transcript,
  aeadOpen,
  aeadSeal,
  deriveSecret,
  finishedMac,
  hkdfExpand,
  hkdfExpandLabel,
  hkdfExtract,
  hkdfLabelInfo,
  mlKemEncapsulationKeyValid,
  recordAad,
  recordNonce,
  transcriptHash,
  trafficKeys,
  xwingCombiner,
  xwingDecapsulate,
  xwingEncapsulate,
  xwingPublicKey,
} from '../a2a/r2/primitives.js';
import { A2A_HANDSHAKE_CONTEXT, DCP_CONTEXTS, domainSeparatedMessage } from '../index.js';
import { labelledBytes } from './a2a-r2-fixtures.js';

const h = (s: string) => Buffer.from(s, 'hex');
const x25519Key = (sk: Uint8Array) =>
  createPrivateKey({
    key: Buffer.concat([h('302e020100300506032b656e04220420'), sk]),
    format: 'der',
    type: 'pkcs8',
  });
const x25519Public = (sk: Uint8Array) =>
  (createPublicKey(x25519Key(sk)).export({ format: 'der', type: 'spki' }) as Buffer).subarray(12);
const x25519 = (sk: Uint8Array, pk: Uint8Array) =>
  diffieHellman({
    privateKey: x25519Key(sk),
    publicKey: createPublicKey({
      key: Buffer.concat([h('302a300506032b656e032100'), pk]),
      format: 'der',
      type: 'spki',
    }),
  });
const sha256 = (...parts: Uint8Array[]) =>
  parts.reduce((hash, p) => hash.update(p), createHash('sha256')).digest();

describe('HKDF-SHA256 with labels', () => {
  it('matches RFC 5869 test case 1', () => {
    const prk = hkdfExtract(h('000102030405060708090a0b0c'), Buffer.alloc(22, 0x0b));
    expect(prk.toString('hex')).toBe(
      '077709362c2e32df0ddc3f0dc47bba6390b6c73bb50f9c3122ec844ad7c2b3e5',
    );
    expect(hkdfExpand(prk, h('f0f1f2f3f4f5f6f7f8f9'), 42).toString('hex')).toBe(
      '3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865',
    );
  });

  it('builds the label as u16be(N) ∥ u8(len) ∥ "dcp-a2a-r2 " ∥ L ∥ u8(len(Ctx)) ∥ Ctx', () => {
    const ctx = Buffer.alloc(32, 7);
    const info = hkdfLabelInfo('i hs traffic', ctx, 32);
    const label = Buffer.from('dcp-a2a-r2 i hs traffic');
    expect(info).toEqual(
      Buffer.concat([h('0020'), Buffer.from([label.length]), label, Buffer.from([32]), ctx]),
    );
    expect(hkdfLabelInfo('iv', Buffer.alloc(0), 12)).toEqual(
      Buffer.concat([h('000c'), Buffer.from([13]), Buffer.from('dcp-a2a-r2 iv'), h('00')]),
    );
  });

  it('derives secrets, traffic keys and Finished from the labels', () => {
    const secret = labelledBytes('test secret', 32);
    const th = labelledBytes('test th', 32);
    expect(deriveSecret(secret, 'session id', th)).toEqual(
      hkdfExpand(secret, hkdfLabelInfo('session id', th, 32), 32),
    );
    const { key, iv } = trafficKeys(secret);
    expect(key).toEqual(hkdfExpandLabel(secret, 'key', Buffer.alloc(0), 32));
    expect(iv).toHaveLength(12);
    expect(iv).toEqual(hkdfExpandLabel(secret, 'iv', Buffer.alloc(0), 12));
    const fk = hkdfExpandLabel(secret, 'finished', Buffer.alloc(0), 32);
    expect(finishedMac(secret, th)).toEqual(createHmac('sha256', fk).update(th).digest());
  });

  it('refuses a context longer than 255 bytes', () => {
    expect(() => hkdfLabelInfo('key', Buffer.alloc(256), 32)).toThrow(RangeError);
  });
});

describe('transcript hash', () => {
  it('is SHA-256 over the label, 0x00 and every entry with its u32be length', () => {
    const entries = [Buffer.from('{"a":1}'), Buffer.alloc(0), Buffer.alloc(300, 9)];
    const manual = sha256(
      Buffer.from('dcp-a2a-r2 transcript'),
      h('00'),
      h('00000007'),
      entries[0],
      h('00000000'),
      h('0000012c'),
      entries[2],
    );
    expect(transcriptHash(entries)).toEqual(manual);
    expect(transcriptHash([])).toEqual(sha256(Buffer.from('dcp-a2a-r2 transcript'), h('00')));
  });

  it('running transcript returns TH(k) after each entry', () => {
    const t = new R2Transcript();
    const entries = [Buffer.from('one'), Buffer.from('two'), Buffer.from('three')];
    const ths = entries.map((e) => t.add(e));
    entries.forEach((_, k) => expect(ths[k]).toEqual(transcriptHash(entries.slice(0, k + 1))));
    expect(t.hash(1)).toEqual(ths[0]);
    expect(t.length).toBe(3);
  });
});

describe('X-Wing', () => {
  const seed = labelledBytes('xwing test seed', 32);
  const eseed = labelledBytes('xwing test eseed', 64);
  const pk = xwingPublicKey(seed);

  it('round trips with fixed randomness, with the draft sizes', () => {
    expect(pk).toHaveLength(1216);
    const { ciphertext, sharedSecret } = xwingEncapsulate(pk, eseed);
    expect(ciphertext).toHaveLength(1120);
    expect(sharedSecret).toHaveLength(32);
    expect(xwingDecapsulate(ciphertext, seed)).toEqual(sharedSecret);
    expect(xwingEncapsulate(pk, eseed).sharedSecret).toEqual(sharedSecret);
  });

  it('is ML-KEM-768 ∥ X25519 with the SHA3-256 combiner over ss_M, ss_X, ct_X, pk_X and the label', () => {
    const expanded = createHash('shake256', { outputLength: 96 }).update(seed).digest();
    const mlkem = ml_kem768.keygen(expanded.subarray(0, 64));
    expect(pk.subarray(0, 1184)).toEqual(Buffer.from(mlkem.publicKey));
    const { ciphertext, sharedSecret } = xwingEncapsulate(pk, eseed);
    const ssM = ml_kem768.decapsulate(ciphertext.subarray(0, 1088), mlkem.secretKey);
    expect(ml_kem768.encapsulate(pk.subarray(0, 1184), eseed.subarray(0, 32)).sharedSecret).toEqual(
      ssM,
    );
    // X25519 through node:crypto (OpenSSL), independent of noble.
    const ekX = eseed.subarray(32);
    expect(ciphertext.subarray(1088)).toEqual(x25519Public(ekX));
    expect(pk.subarray(1184)).toEqual(x25519Public(expanded.subarray(64)));
    const ssX = x25519(ekX, pk.subarray(1184));
    expect(xwingCombiner(ssM, ssX, ciphertext.subarray(1088), pk.subarray(1184))).toEqual(
      sharedSecret,
    );
    expect(
      createHash('sha3-256')
        .update(ssM)
        .update(ssX)
        .update(ciphertext.subarray(1088))
        .update(pk.subarray(1184))
        .update(Buffer.from('\\.//^\\'))
        .digest(),
    ).toEqual(sharedSecret);
  });

  it('noble X25519 refuses an all-zero output in both directions, and so does the wrapper', () => {
    const lowPk = Buffer.concat([pk.subarray(0, 1184), Buffer.alloc(32)]);
    expect(() => XWing.encapsulate(lowPk, eseed)).toThrow(/invalid private or public key/);
    expect(() => xwingEncapsulate(lowPk, eseed)).toThrow(R2KemError);
    expect(kemCode(() => xwingEncapsulate(lowPk, eseed))).toBe('x25519_zero');
    const { ciphertext } = xwingEncapsulate(pk, eseed);
    const lowCt = Buffer.concat([
      ciphertext.subarray(0, 1088),
      h('0100000000000000000000000000000000000000000000000000000000000000'),
    ]);
    expect(() => XWing.decapsulate(lowCt, seed)).toThrow(/invalid private or public key/);
    expect(kemCode(() => xwingDecapsulate(lowCt, seed))).toBe('x25519_zero');
  });

  it('the wrapper runs the FIPS 203 modulus check itself', () => {
    const bad = Buffer.from(pk);
    bad[0] = 0xff;
    bad[1] |= 0x0f; // first coefficient 4095 ≥ 3329
    expect(kemCode(() => xwingEncapsulate(bad, eseed))).toBe('encapsulation_key_check');
  });

  it('the modulus check accepts every coefficient below q and refuses q, in either half of a byte triple', () => {
    const pkM = Buffer.from(pk.subarray(0, 1184));
    expect(mlKemEncapsulationKeyValid(pkM)).toBe(true);
    const withCoefficients = (c0: number, c1: number, at = 0) => {
      const b = Buffer.from(pkM);
      b[at] = c0 & 0xff;
      b[at + 1] = (c0 >> 8) | ((c1 & 0x0f) << 4);
      b[at + 2] = c1 >> 4;
      return b;
    };
    expect(mlKemEncapsulationKeyValid(withCoefficients(3328, 3328))).toBe(true);
    expect(mlKemEncapsulationKeyValid(withCoefficients(3329, 0))).toBe(false);
    expect(mlKemEncapsulationKeyValid(withCoefficients(0, 3329))).toBe(false);
    expect(mlKemEncapsulationKeyValid(withCoefficients(0, 4095, 1149))).toBe(false);
    // rho (the last 32 bytes) is not checked
    const rho = Buffer.from(pkM);
    rho.fill(0xff, 1152);
    expect(mlKemEncapsulationKeyValid(rho)).toBe(true);
    expect(mlKemEncapsulationKeyValid(pkM.subarray(0, 1183))).toBe(false);
  });

  it('refuses wrong sizes before any KEM operation', () => {
    expect(kemCode(() => xwingEncapsulate(pk.subarray(0, 1215), eseed))).toBe('wrong_size');
    expect(kemCode(() => xwingEncapsulate(Buffer.concat([pk, h('00')]), eseed))).toBe('wrong_size');
    expect(kemCode(() => xwingEncapsulate(pk, eseed.subarray(0, 63)))).toBe('wrong_size');
    expect(kemCode(() => xwingDecapsulate(Buffer.alloc(1119), seed))).toBe('wrong_size');
    expect(kemCode(() => xwingDecapsulate(Buffer.alloc(1121), seed))).toBe('wrong_size');
    expect(kemCode(() => xwingPublicKey(Buffer.alloc(31)))).toBe('wrong_size');
  });
});

function kemCode(f: () => unknown): string | undefined {
  try {
    f();
  } catch (e) {
    return e instanceof R2KemError ? e.code : `other: ${(e as Error).message}`;
  }
  return undefined;
}

describe('AES-256-GCM and the record nonce and AAD', () => {
  it('seals ct ∥ tag and refuses a changed tag, AAD or nonce', () => {
    const key = labelledBytes('aead key', 32);
    const nonce = labelledBytes('aead nonce', 12);
    const sealed = aeadSeal(key, nonce, Buffer.from('aad'), Buffer.from('plaintext'));
    expect(sealed).toHaveLength(9 + 16);
    expect(aeadOpen(key, nonce, Buffer.from('aad'), sealed)?.toString()).toBe('plaintext');
    const flipped = Buffer.from(sealed);
    flipped[flipped.length - 1] ^= 1;
    expect(aeadOpen(key, nonce, Buffer.from('aad'), flipped)).toBeUndefined();
    expect(aeadOpen(key, nonce, Buffer.from('aaD'), sealed)).toBeUndefined();
    expect(
      aeadOpen(key, labelledBytes('other nonce', 12), Buffer.from('aad'), sealed),
    ).toBeUndefined();
    expect(aeadOpen(key, nonce, Buffer.from('aad'), sealed.subarray(0, 15))).toBeUndefined();
  });

  it('nonce = iv XOR (0^32 ∥ u64be(seq))', () => {
    const iv = h('000102030405060708090a0b');
    expect(recordNonce(iv, 0)).toEqual(iv);
    expect(recordNonce(iv, 1).toString('hex')).toBe('00010203040506070809 0a0a'.replace(' ', ''));
    expect(recordNonce(iv, 0xffffff).toString('hex')).toBe('000102030405060708f6f5f4');
    expect(iv.toString('hex')).toBe('000102030405060708090a0b'); // not modified in place
  });

  it('AAD = label ∥ 0x00 ∥ sid ∥ u8(dir) ∥ u32be(epoch) ∥ u64be(seq), fixed length', () => {
    const sid = Buffer.alloc(32, 0xaa);
    const aad = recordAad(sid, 'r2i', 3, 258);
    expect(aad).toEqual(
      Buffer.concat([
        Buffer.from('dcp-a2a-r2 record'),
        h('00'),
        sid,
        h('02'),
        h('00000003'),
        h('0000000000000102'),
      ]),
    );
    expect(recordAad(sid, 'i2r', 0, 0)[17 + 1 + 32]).toBe(0x01);
    expect(recordAad(sid, 'i2r', 2 ** 32 - 1, 2 ** 24 - 1)).toHaveLength(aad.length);
  });
});

describe('signature context', () => {
  it('DCP-AI.v2.A2AHandshake is accepted and kept out of DCP_CONTEXTS', () => {
    expect(A2A_HANDSHAKE_CONTEXT).toBe('DCP-AI.v2.A2AHandshake');
    expect(Object.values(DCP_CONTEXTS)).not.toContain(A2A_HANDSHAKE_CONTEXT);
    expect(Object.keys(DCP_CONTEXTS)).toHaveLength(19);
    const dsm = domainSeparatedMessage(A2A_HANDSHAKE_CONTEXT, Buffer.from('{}'));
    expect(Buffer.from(dsm)).toEqual(
      Buffer.concat([Buffer.from('DCP-AI.v2.A2AHandshake'), h('00'), Buffer.from('{}')]),
    );
  });
});
