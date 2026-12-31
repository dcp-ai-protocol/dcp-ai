/**
 * DCP-04 handshake revision 2 (`dcp-a2a/r2`): constants, errors, encodings, the labeled HKDF, the
 * transcript hash, X-Wing with the two DCP checks, AES-256-GCM, the key schedule, and the record nonce
 * and AAD. Specification: docs/proposals/a2a-handshake-r2 (§ 5, § 6, § 9, § 10), with the details its
 * first-implementation contract pins so that every SDK produces the same bytes.
 *
 * Everything here is deterministic: randomness comes from the caller.
 */
import { createCipheriv, createDecipheriv, createHash, createHmac, timingSafeEqual } from 'crypto';
import { XWing } from '@noble/post-quantum/hybrid.js';
import { canonicalizeV2 } from '../../core/canonicalize.js';
import { ingestJsonUnit } from '../../core/v1-ingress.js';
import { canonicalB64Bytes } from '../../core/verify-v2.js';

// ── Constants (contract § 2) ──

export const R2_PROTOCOL = 'dcp-a2a/r2';
export const R2_SUITE = 'XWING_SHA256_AES256GCM';
export const R2_SIGNATURE_SUITE = 'ed25519+ml-dsa-65';
/** Security tiers in ascending order. */
export const R2_TIERS = ['routine', 'standard', 'elevated', 'maximum'] as const;
export type R2SecurityTier = (typeof R2_TIERS)[number];

export const R2_DEFAULTS = Object.freeze({
  rekeyInterval: 1000,
  maxRecordPlaintextBytes: 2 ** 20,
  maxRecordsPerKey: 2 ** 24,
  maxPlaintextBytesPerKey: 2 ** 34,
  receiveWindow: 1000,
  rekeyGraceSeconds: 30,
  clockSkewSeconds: 30,
  maxRevocationAgeSeconds: 300,
  maxBundleLifetimeSeconds: 86400,
  /** A handshake message, before parsing. */
  maxHandshakeMessageBytes: 2 ** 20,
  /**
   * A record message, before parsing: room for the base64 of a 2^20-byte plaintext and its tag
   * (1 398 124 characters) and the header.
   */
  maxRecordMessageBytes: 2 ** 21,
});

export const XWING_PUBLIC_KEY_BYTES = 1216;
export const XWING_CIPHERTEXT_BYTES = 1120;
export const XWING_SEED_BYTES = 32;
export const XWING_ENCAPSULATION_SEED_BYTES = 64;

const LABEL_PREFIX = 'dcp-a2a-r2 ';
const TRANSCRIPT_LABEL = 'dcp-a2a-r2 transcript';
const RECORD_LABEL = 'dcp-a2a-r2 record';
const REKEY_LABEL = 'dcp-a2a-r2 rekey';

/** The labels of the key schedule, without the prefix. */
export const R2_HKDF_LABELS = [
  'i hs traffic',
  'r hs traffic',
  'derived',
  'i ap traffic',
  'r ap traffic',
  'session id',
  'key',
  'iv',
  'finished',
] as const;

// ── Errors ──

/** The reasons of A2A_REJECT, which are also the codes of every handshake failure. */
export type R2RejectReason =
  | 'unsupported_protocol'
  | 'unsupported_suite'
  | 'unknown_agent'
  | 'busy'
  | 'authentication_failed'
  | 'admission_failed'
  | 'mandate_verification_failed';

export const R2_REJECT_REASONS: readonly R2RejectReason[] = [
  'unsupported_protocol',
  'unsupported_suite',
  'unknown_agent',
  'busy',
  'authentication_failed',
  'admission_failed',
  'mandate_verification_failed',
];

/** A failed handshake. `fromPeer` is true when the peer's A2A_REJECT carried the code. */
export class R2HandshakeError extends Error {
  constructor(
    readonly code: R2RejectReason,
    message: string,
    readonly fromPeer = false,
  ) {
    super(`${code}: ${message}`);
    this.name = 'R2HandshakeError';
  }
}

export type R2SessionErrorCode =
  /** Not a record: size, JSON ingress, members or types. Refused before decryption. */
  | 'malformed_record'
  | 'wrong_session'
  | 'unknown_epoch'
  /** `seq` is not an integer in [0, 2^24). */
  | 'bad_sequence'
  | 'replayed_record'
  | 'outside_window'
  /** The tag did not verify: the session is closed. */
  | 'record_authentication_failed'
  /** The plaintext is not canonical or not a plaintext: the session is closed. */
  | 'malformed_plaintext'
  /** A content type or body that the protocol does not allow here: the session is closed. */
  | 'protocol_violation'
  | 'record_too_large'
  | 'key_limit'
  | 'session_closed'
  | 'session_expired'
  | 'revocation_stale'
  | 'rekey_state';

export class R2SessionError extends Error {
  constructor(
    readonly code: R2SessionErrorCode,
    message: string,
  ) {
    super(`${code}: ${message}`);
    this.name = 'R2SessionError';
  }
}

/** An X-Wing input refused before or during a KEM operation. */
export class R2KemError extends Error {
  constructor(
    readonly code: 'wrong_size' | 'encapsulation_key_check' | 'x25519_zero',
    message: string,
  ) {
    super(`${code}: ${message}`);
    this.name = 'R2KemError';
  }
}

// ── Encodings ──

export const b64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64');
export const hex = (bytes: Uint8Array): string => Buffer.from(bytes).toString('hex');

/** Canonical padded base64 of exactly `length` bytes (any length when omitted), or undefined. */
export function canonicalBase64(value: unknown, length?: number): Buffer | undefined {
  const bytes = canonicalB64Bytes(value);
  if (!bytes || (length !== undefined && bytes.length !== length)) return undefined;
  return Buffer.from(bytes);
}

const LOWER_HEX_64 = /^[0-9a-f]{64}$/;
export const isLowerHex64 = (value: unknown): value is string =>
  typeof value === 'string' && LOWER_HEX_64.test(value);

/** `C(x)`: the dcp-jcs-v1 canonical UTF-8 bytes of a JSON value. */
export const canonicalBytes = (value: unknown): Buffer =>
  Buffer.from(canonicalizeV2(value), 'utf8');

export const sha256 = (...parts: Uint8Array[]): Buffer => {
  const h = createHash('sha256');
  for (const p of parts) h.update(p);
  return h.digest();
};

const u8 = (n: number): Buffer => Buffer.from([n]);
const u16be = (n: number): Buffer => {
  const b = Buffer.alloc(2);
  b.writeUInt16BE(n);
  return b;
};
const u32be = (n: number): Buffer => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
};
const u64be = (n: number): Buffer => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64BE(BigInt(n));
  return b;
};

/** Constant-time equality of two byte strings (false, without comparing, when the lengths differ). */
export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Best-effort erasure of secrets: JavaScript gives no guarantee that no copy remains. */
export function wipe(...buffers: Array<Uint8Array | undefined | null>): void {
  for (const b of buffers) b?.fill(0);
}

/** An instant as RFC 3339 UTC with whole seconds (`2026-12-01T10:00:00Z`), rounded down. */
export function rfc3339Seconds(ms: number): string {
  return new Date(Math.floor(ms / 1000) * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/**
 * One message from its bytes, through the SDK's bytes ingress (scanner, portable integers, parser
 * comparison), after a size check. Returns the parsed value and its canonical bytes, or undefined.
 */
export function ingestMessage(
  bytes: Uint8Array,
  maxBytes: number,
): { value: unknown; canonical: Buffer } | undefined {
  if (!(bytes instanceof Uint8Array) || bytes.length > maxBytes) return undefined;
  const result = ingestJsonUnit(new Uint8Array(bytes));
  return result.accepted
    ? { value: result.value, canonical: Buffer.from(result.canonical) }
    : undefined;
}

// ── HKDF-SHA256 with labels (§ 6.2) ──

export function hkdfExtract(salt: Uint8Array, ikm: Uint8Array): Buffer {
  return createHmac('sha256', salt).update(ikm).digest();
}

export function hkdfExpand(prk: Uint8Array, info: Uint8Array, length: number): Buffer {
  if (!Number.isInteger(length) || length < 1 || length > 255 * 32)
    throw new RangeError('HKDF-Expand: bad length');
  const out = Buffer.alloc(length);
  let t: Buffer = Buffer.alloc(0);
  for (let i = 1, offset = 0; offset < length; i++) {
    t = createHmac('sha256', prk).update(t).update(info).update(u8(i)).digest();
    offset += t.copy(out, offset);
  }
  return out;
}

/** `u16be(N) ∥ u8(len(P ∥ L)) ∥ P ∥ L ∥ u8(len(Ctx)) ∥ Ctx`, with P = "dcp-a2a-r2 ". */
export function hkdfLabelInfo(label: string, context: Uint8Array, length: number): Buffer {
  const full = Buffer.from(LABEL_PREFIX + label, 'utf8');
  if (full.length > 255 || context.length > 255 || length > 0xffff)
    throw new RangeError('HKDF label too long');
  return Buffer.concat([u16be(length), u8(full.length), full, u8(context.length), context]);
}

export function hkdfExpandLabel(
  secret: Uint8Array,
  label: string,
  context: Uint8Array,
  length: number,
): Buffer {
  return hkdfExpand(secret, hkdfLabelInfo(label, context, length), length);
}

export const deriveSecret = (
  secret: Uint8Array,
  label: string,
  transcriptHash: Uint8Array,
): Buffer => hkdfExpandLabel(secret, label, transcriptHash, 32);

export interface R2TrafficKeys {
  key: Buffer;
  iv: Buffer;
}

export function trafficKeys(secret: Uint8Array): R2TrafficKeys {
  const empty = Buffer.alloc(0);
  return {
    key: hkdfExpandLabel(secret, 'key', empty, 32),
    iv: hkdfExpandLabel(secret, 'iv', empty, 12),
  };
}

export const finishedKey = (secret: Uint8Array): Buffer =>
  hkdfExpandLabel(secret, 'finished', Buffer.alloc(0), 32);

/** HMAC-SHA256(Finished-Key(secret), transcriptHash). */
export function finishedMac(secret: Uint8Array, transcriptHash: Uint8Array): Buffer {
  const key = finishedKey(secret);
  const mac = createHmac('sha256', key).update(transcriptHash).digest();
  wipe(key);
  return mac;
}

// ── Transcript (§ 6.1) ──

/** TH over a list of entries: SHA-256("dcp-a2a-r2 transcript" ∥ 0x00 ∥ Σ u32be(len(e)) ∥ e). */
export function transcriptHash(entries: readonly Uint8Array[]): Buffer {
  const h = createHash('sha256').update(TRANSCRIPT_LABEL).update(u8(0));
  for (const e of entries) h.update(u32be(e.length)).update(e);
  return h.digest();
}

/** The running transcript of one handshake. */
export class R2Transcript {
  readonly #entries: Buffer[] = [];

  /** Appends an entry and returns TH(k), k being the new number of entries. */
  add(entry: Uint8Array): Buffer {
    this.#entries.push(Buffer.from(entry));
    return this.hash();
  }

  /** TH(k); by default k = every entry so far. */
  hash(k: number = this.#entries.length): Buffer {
    return transcriptHash(this.#entries.slice(0, k));
  }

  get length(): number {
    return this.#entries.length;
  }

  entries(): Buffer[] {
    return this.#entries.map((e) => Buffer.from(e));
  }
}

// ── X-Wing (§ 5.2): draft-connolly-cfrg-xwing-kem, with the DCP checks ──

/** The noble X-Wing raises these for the two checks; anything else is rethrown as is. */
function kemFailure(e: unknown): R2KemError {
  const message = e instanceof Error ? e.message : String(e);
  if (/modulus/i.test(message))
    return new R2KemError(
      'encapsulation_key_check',
      'the ML-KEM encapsulation key fails the FIPS 203 § 7.2 check',
    );
  if (/invalid private or public key/i.test(message))
    return new R2KemError('x25519_zero', 'the X25519 output is all zeros');
  throw e;
}

const ML_KEM_Q = 3329;
/** 384·k bytes of ML-KEM-768 encapsulation key hold the 12-bit coefficients of t̂; the last 32 are rho. */
const ML_KEM_768_T_BYTES = 1152;

/**
 * FIPS 203 § 7.2 modulus check on pk_M: ByteEncode12(ByteDecode12(ek[0:384k])) = ek[0:384k], that is, every
 * 12-bit coefficient is below q = 3329. Run here explicitly, whatever the ML-KEM library checks (proposal § 5.2).
 */
export function mlKemEncapsulationKeyValid(pkM: Uint8Array): boolean {
  if (pkM.length !== 1184) return false;
  for (let i = 0; i < ML_KEM_768_T_BYTES; i += 3) {
    const c0 = pkM[i] | ((pkM[i + 1] & 0x0f) << 8);
    const c1 = (pkM[i + 1] >> 4) | (pkM[i + 2] << 4);
    if (c0 >= ML_KEM_Q || c1 >= ML_KEM_Q) return false;
  }
  return true;
}

/** The X-Wing public key of a 32-byte seed (the seed is the private key). */
export function xwingPublicKey(seed: Uint8Array): Buffer {
  if (!(seed instanceof Uint8Array) || seed.length !== XWING_SEED_BYTES)
    throw new R2KemError('wrong_size', 'the X-Wing seed is not 32 bytes');
  return Buffer.from(XWing.keygen(seed).publicKey);
}

/**
 * Encapsulation to `publicKey` with 64 bytes of randomness (`m` for ML-KEM, then `ek_X` for X25519). Runs the
 * FIPS 203 § 7.2 check on pk_M and refuses an all-zero X25519 output (R2KemError).
 */
export function xwingEncapsulate(
  publicKey: Uint8Array,
  eseed: Uint8Array,
): { ciphertext: Buffer; sharedSecret: Buffer } {
  if (!(publicKey instanceof Uint8Array) || publicKey.length !== XWING_PUBLIC_KEY_BYTES) {
    throw new R2KemError('wrong_size', 'the X-Wing public key is not 1216 bytes');
  }
  if (!(eseed instanceof Uint8Array) || eseed.length !== XWING_ENCAPSULATION_SEED_BYTES) {
    throw new R2KemError('wrong_size', 'the encapsulation randomness is not 64 bytes');
  }
  if (!mlKemEncapsulationKeyValid(publicKey.subarray(0, 1184))) {
    throw new R2KemError(
      'encapsulation_key_check',
      'the ML-KEM encapsulation key fails the FIPS 203 § 7.2 check',
    );
  }
  // A copy: the caller's randomness is never handed to the library itself.
  const randomness = Uint8Array.from(eseed);
  try {
    const { cipherText, sharedSecret } = XWing.encapsulate(Uint8Array.from(publicKey), randomness);
    return { ciphertext: Buffer.from(cipherText), sharedSecret: Buffer.from(sharedSecret) };
  } catch (e) {
    throw kemFailure(e);
  } finally {
    wipe(randomness);
  }
}

/** Decapsulation of `ciphertext` with the 32-byte seed. Refuses an all-zero X25519 output (R2KemError). */
export function xwingDecapsulate(ciphertext: Uint8Array, seed: Uint8Array): Buffer {
  if (!(ciphertext instanceof Uint8Array) || ciphertext.length !== XWING_CIPHERTEXT_BYTES) {
    throw new R2KemError('wrong_size', 'the X-Wing ciphertext is not 1120 bytes');
  }
  if (!(seed instanceof Uint8Array) || seed.length !== XWING_SEED_BYTES)
    throw new R2KemError('wrong_size', 'the X-Wing seed is not 32 bytes');
  try {
    return Buffer.from(XWing.decapsulate(Uint8Array.from(ciphertext), seed));
  } catch (e) {
    throw kemFailure(e);
  }
}

/** The X-Wing combiner: SHA3-256(ss_M ∥ ss_X ∥ ct_X ∥ pk_X ∥ "\.//^\"). */
export function xwingCombiner(
  ssM: Uint8Array,
  ssX: Uint8Array,
  ctX: Uint8Array,
  pkX: Uint8Array,
): Buffer {
  return createHash('sha3-256')
    .update(ssM)
    .update(ssX)
    .update(ctX)
    .update(pkX)
    .update(Buffer.from([0x5c, 0x2e, 0x2f, 0x2f, 0x5e, 0x5c]))
    .digest();
}

// ── AES-256-GCM ──

/** ct ∥ tag (16 bytes). */
export function aeadSeal(
  key: Uint8Array,
  nonce: Uint8Array,
  aad: Uint8Array,
  plaintext: Uint8Array,
): Buffer {
  const cipher = createCipheriv('aes-256-gcm', key, nonce, { authTagLength: 16 });
  cipher.setAAD(aad);
  return Buffer.concat([cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);
}

/** The plaintext, or undefined when the tag does not verify. */
export function aeadOpen(
  key: Uint8Array,
  nonce: Uint8Array,
  aad: Uint8Array,
  sealed: Uint8Array,
): Buffer | undefined {
  if (sealed.length < 16) return undefined;
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, nonce, { authTagLength: 16 });
    decipher.setAAD(aad);
    decipher.setAuthTag(sealed.subarray(sealed.length - 16));
    return Buffer.concat([
      decipher.update(sealed.subarray(0, sealed.length - 16)),
      decipher.final(),
    ]);
  } catch {
    return undefined;
  }
}

// ── Key schedule (§ 6.3, § 10) ──

const ZEROS_32 = Buffer.alloc(32);
const EMPTY_HASH = sha256(Buffer.alloc(0));

export interface R2HandshakeSecrets {
  /** HS = HKDF-Extract(0^32, ss). */
  handshakeSecret: Buffer;
  /** hs_i2r = Derive-Secret(HS, "i hs traffic", TH(2)). */
  i2r: Buffer;
  /** hs_r2i = Derive-Secret(HS, "r hs traffic", TH(2)). */
  r2i: Buffer;
}

export function handshakeSecrets(sharedSecret: Uint8Array, th2: Uint8Array): R2HandshakeSecrets {
  const handshakeSecret = hkdfExtract(ZEROS_32, sharedSecret);
  return {
    handshakeSecret,
    i2r: deriveSecret(handshakeSecret, 'i hs traffic', th2),
    r2i: deriveSecret(handshakeSecret, 'r hs traffic', th2),
  };
}

/** HKDF-Extract(salt = Derive-Secret(secret, "derived", H("")), IKM = ikm). */
export function nextExtract(secret: Uint8Array, ikm: Uint8Array): { salt: Buffer; secret: Buffer } {
  const salt = deriveSecret(secret, 'derived', EMPTY_HASH);
  return { salt, secret: hkdfExtract(salt, ikm) };
}

/** MS = HKDF-Extract(Derive-Secret(HS, "derived", H("")), 0^32). */
export const masterSecret = (handshakeSecret: Uint8Array): Buffer =>
  nextExtract(handshakeSecret, ZEROS_32).secret;

export interface R2ApplicationSecrets {
  i2r: Buffer;
  r2i: Buffer;
}

export function applicationSecrets(master: Uint8Array, th: Uint8Array): R2ApplicationSecrets {
  return {
    i2r: deriveSecret(master, 'i ap traffic', th),
    r2i: deriveSecret(master, 'r ap traffic', th),
  };
}

/** sid = Derive-Secret(MS, "session id", TH(9)) (32 bytes; session_id is its hex). */
export const sessionIdBytes = (master: Uint8Array, th9: Uint8Array): Buffer =>
  deriveSecret(master, 'session id', th9);

/**
 * TH_rk = SHA-256("dcp-a2a-r2 rekey" ∥ 0x00 ∥ sid ∥ u32be(n+1) ∥ u32be(len(C(rekey))) ∥ C(rekey)
 *         ∥ u32be(len(C(rekey_response))) ∥ C(rekey_response)).
 */
export function rekeyTranscriptHash(
  sid: Uint8Array,
  nextEpoch: number,
  rekeyPlaintext: Uint8Array,
  responsePlaintext: Uint8Array,
): Buffer {
  return sha256(
    Buffer.from(REKEY_LABEL, 'utf8'),
    u8(0),
    sid,
    u32be(nextEpoch),
    u32be(rekeyPlaintext.length),
    rekeyPlaintext,
    u32be(responsePlaintext.length),
    responsePlaintext,
  );
}

/** MS[n+1] and the application secrets of epoch n+1. */
export function rekeySecrets(
  master: Uint8Array,
  sharedSecret: Uint8Array,
  thRk: Uint8Array,
): { master: Buffer } & R2ApplicationSecrets {
  const next = nextExtract(master, sharedSecret).secret;
  return { master: next, ...applicationSecrets(next, thRk) };
}

// ── Records (§ 9.1, § 9.2) ──

export const R2_DIRECTION = Object.freeze({ i2r: 0x01, r2i: 0x02 });
export type R2Direction = keyof typeof R2_DIRECTION;

/** iv XOR (0^32 ∥ u64be(seq)). */
export function recordNonce(iv: Uint8Array, seq: number): Buffer {
  const nonce = Buffer.from(iv);
  const s = u64be(seq);
  for (let i = 0; i < 8; i++) nonce[4 + i] ^= s[i];
  return nonce;
}

/** "dcp-a2a-r2 record" ∥ 0x00 ∥ sid ∥ u8(direction) ∥ u32be(epoch) ∥ u64be(seq). */
export function recordAad(
  sid: Uint8Array,
  direction: R2Direction,
  epoch: number,
  seq: number,
): Buffer {
  return Buffer.concat([
    Buffer.from(RECORD_LABEL, 'utf8'),
    u8(0),
    sid,
    u8(R2_DIRECTION[direction]),
    u32be(epoch),
    u64be(seq),
  ]);
}
