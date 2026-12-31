/**
 * DCP-04 handshake revision 2: the record layer and the session (docs/proposals/a2a-handshake-r2 § 8.6,
 * § 9, § 10). A session exists only after a full handshake (handshake.ts); the caller never supplies keys.
 *
 * Per direction and epoch: its own key and IV, sequence numbers from 0, `nonce = iv XOR seq`, a fixed-length
 * AAD, and a receive window of 1000 in which each sequence is accepted once and which advances only after
 * the tag verifies. A tag failure, a plaintext that is not canonical, or a content type the protocol does not
 * allow closes the session. Rekeying mixes a fresh X-Wing secret; only the initiator starts one.
 */
import type { RevocationSnapshot, RevocationSubjects } from '../../core/admission.js';
import { revocationChecks } from '../../core/admission.js';
import { parseRfc3339 } from '../../core/session-nonce.js';
import { printable } from '../../core/delegated-admission.js';
import {
  R2_DEFAULTS,
  R2_SUITE,
  R2SessionError,
  type R2Direction,
  type R2SecurityTier,
  type R2SessionErrorCode,
  XWING_CIPHERTEXT_BYTES,
  XWING_ENCAPSULATION_SEED_BYTES,
  XWING_PUBLIC_KEY_BYTES,
  XWING_SEED_BYTES,
  R2KemError,
  aeadOpen,
  aeadSeal,
  b64,
  canonicalBase64,
  canonicalBytes,
  hex,
  ingestMessage,
  isLowerHex64,
  recordAad,
  recordNonce,
  rekeySecrets,
  rekeyTranscriptHash,
  rfc3339Seconds,
  trafficKeys,
  wipe,
  xwingDecapsulate,
  xwingEncapsulate,
  xwingPublicKey,
} from './primitives.js';

/** The authenticated pair of a party. */
export interface R2Pair {
  humanId: string;
  agentId: string;
}

export type R2CloseReason = 'complete' | 'timeout' | 'error' | 'revocation' | 'policy_violation';
export const R2_CLOSE_REASONS: readonly R2CloseReason[] = [
  'complete',
  'timeout',
  'error',
  'revocation',
  'policy_violation',
];

/** What a received record carried. `reply`, when present, must be sent to the peer (a rekey_response). */
export interface R2Received {
  contentType: 'data' | 'rekey' | 'rekey_request' | 'rekey_response' | 'close';
  sentAt: string;
  body: Record<string, unknown>;
  reply?: Uint8Array;
}

export type R2RevocationSource = (
  subjects: RevocationSubjects,
) => RevocationSnapshot | null | Promise<RevocationSnapshot | null>;

export type R2RevocationCheck =
  { ok: true } | { ok: false; codes: string[]; close: Uint8Array | null };

/** @internal What handshake.ts hands to a new session. */
export interface R2SessionInit {
  role: 'initiator' | 'responder';
  sid: Buffer;
  master: Buffer;
  i2r: Buffer;
  r2i: Buffer;
  peer: R2Pair;
  resolvedSecurityTier: R2SecurityTier;
  acceptedCapabilities: string[];
  /** Milliseconds since the epoch: the session refuses to send or receive from then on. */
  expiresAt: number;
  rekeyInterval: number;
  revocationSubjects: RevocationSubjects;
  revocationSource: R2RevocationSource;
  /** When the last snapshot was taken (its checked_at), in milliseconds. */
  revocationCheckedAt: number;
  maxRevocationAgeSeconds: number;
  now: () => number;
  random: (length: number) => Uint8Array;
}

const TYPE = 'A2A_RECORD';
const RECORD_MEMBERS = ['ciphertext_b64', 'epoch', 'seq', 'session_id', 'type'];
const PLAINTEXT_MEMBERS = ['body', 'content_type', 'sent_at'];
/** RFC 3339 in UTC with the `Z` designator, fractions allowed (contract §12.1). */
export const RFC3339_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?Z$/;
const AUDIT_SUMMARY_HASH = /^sha256:[0-9a-f]{64}$/;
const MAX_EPOCH = 2 ** 32;
/** Data records stop this many sequence numbers early, so rekey and close records still fit. */
const CONTROL_RESERVE = 8;
/** And this many plaintext bytes early (contract § 12.5). */
const CONTROL_BYTE_RESERVE = 2 ** 23;

/** Only this module can construct a session (contract § 13.4): handshake.ts goes through r2NewSession. */
const CONSTRUCT = Symbol('R2Session');
const ZERO_AUDIT_HASH = `sha256:${'0'.repeat(64)}`;

/** Set in R2Session's static block: what handshake.ts and the tests may do, and callers may not. */
let internals: {
  sendEstablished(session: R2Session, body: Record<string, unknown>): Uint8Array;
  openEstablished(
    session: R2Session,
    bytes: Uint8Array,
  ): { sentAt: string; body: Record<string, unknown> };
  adopt(
    session: R2Session,
    acceptedCapabilities: readonly string[],
    rekeyInterval: number,
    expiresAt: number,
  ): void;
  discard(session: R2Session): void;
  addSentBytes(session: R2Session, bytes: number): void;
};

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
export const hasExactly = (
  value: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[] = [],
): boolean =>
  required.every((k) => Object.hasOwn(value, k)) &&
  Object.keys(value).every((k) => required.includes(k) || optional.includes(k));
const isIndex = (v: unknown, bound: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < bound;

/** A receive window: each sequence once, at most `size` below the highest, never `size` or more ahead. */
class ReceiveWindow {
  #next = 0;
  readonly #seen = new Set<number>();
  constructor(readonly size: number) {}

  check(seq: number): 'replayed_record' | 'outside_window' | undefined {
    if (seq < this.#next - this.size || seq >= this.#next + this.size) return 'outside_window';
    return this.#seen.has(seq) ? 'replayed_record' : undefined;
  }

  accept(seq: number): void {
    this.#seen.add(seq);
    this.#next = Math.max(this.#next, seq + 1);
    const floor = this.#next - this.size;
    for (const s of this.#seen) if (s < floor) this.#seen.delete(s);
  }
}

interface SendState {
  epoch: number;
  key: Buffer;
  iv: Buffer;
  seq: number;
  bytes: number;
}

interface ReceiveState {
  key: Buffer;
  iv: Buffer;
  window: ReceiveWindow;
  bytes: number;
  /** After this instant (ms) the epoch is erased; undefined for the current epoch. */
  retireAt?: number;
}

/** A sealed record and its plaintext. */
interface Sealed {
  record: Buffer;
  plaintext: Buffer;
}

/**
 * An established `dcp-a2a/r2` session. Create it with a handshake (createR2Initiator /
 * createR2Responder); every method is synchronous except checkRevocation.
 */
export class R2Session {
  static {
    internals = {
      sendEstablished: (session, body) => session.#seal('established', body, true).record,
      openEstablished: (session, bytes) => session.#openEstablished(bytes),
      adopt: (session, capabilities, rekeyInterval, expiresAt) => {
        session.#acceptedCapabilities = Object.freeze([...capabilities]);
        session.#rekeyInterval = Math.min(session.#rekeyInterval, rekeyInterval);
        session.#expiresAt = Math.min(session.#expiresAt, expiresAt);
      },
      discard: (session) => session.#terminate(),
      addSentBytes: (session, bytes) => {
        session.#send.bytes += bytes;
      },
    };
  }

  readonly role: 'initiator' | 'responder';
  readonly sessionId: string;
  readonly peer: Readonly<R2Pair>;
  readonly resolvedSecurityTier: R2SecurityTier;
  readonly revocationSubjects: Readonly<RevocationSubjects>;
  #acceptedCapabilities: readonly string[];
  #rekeyInterval: number;
  #expiresAt: number;
  #sid: Buffer;
  #master: Buffer;
  #send: SendState;
  readonly #receive = new Map<number, ReceiveState>();
  #state: 'open' | 'closed' = 'open';
  #expired = false;
  #outstandingRekey: { seed: Buffer; plaintext: Buffer; epoch: number } | null = null;
  #revocationCheckedAt: number;
  readonly #init: Pick<
    R2SessionInit,
    'revocationSource' | 'maxRevocationAgeSeconds' | 'now' | 'random'
  >;

  /** Not callable from outside this module: a session only comes out of a completed handshake. */
  constructor(token: symbol, init: R2SessionInit) {
    if (token !== CONSTRUCT)
      throw new TypeError('an R2Session only comes out of a completed handshake');
    this.role = init.role;
    this.#sid = Buffer.from(init.sid);
    this.sessionId = hex(this.#sid);
    this.peer = Object.freeze({ ...init.peer });
    this.resolvedSecurityTier = init.resolvedSecurityTier;
    this.#acceptedCapabilities = Object.freeze([...init.acceptedCapabilities]);
    this.#rekeyInterval = init.rekeyInterval;
    this.revocationSubjects = Object.freeze({
      agent_ids: Object.freeze([...init.revocationSubjects.agent_ids]),
      kids: Object.freeze([...init.revocationSubjects.kids]),
    }) as RevocationSubjects;
    this.#expiresAt = init.expiresAt;
    this.#master = Buffer.from(init.master);
    this.#revocationCheckedAt = init.revocationCheckedAt;
    this.#init = {
      revocationSource: init.revocationSource,
      maxRevocationAgeSeconds: init.maxRevocationAgeSeconds,
      now: init.now,
      random: init.random,
    };
    const [sendSecret, receiveSecret] =
      init.role === 'initiator' ? [init.i2r, init.r2i] : [init.r2i, init.i2r];
    this.#send = { epoch: 0, ...trafficKeys(sendSecret), seq: 0, bytes: 0 };
    this.#receive.set(0, {
      ...trafficKeys(receiveSecret),
      window: new ReceiveWindow(R2_DEFAULTS.receiveWindow),
      bytes: 0,
    });
  }

  /** The capabilities the responder accepted (the `established` record). */
  get acceptedCapabilities(): readonly string[] {
    return this.#acceptedCapabilities;
  }

  /** Records per sending key after which needsRekey is true. */
  get rekeyInterval(): number {
    return this.#rekeyInterval;
  }

  /** The current sending epoch. */
  get epoch(): number {
    return this.#send.epoch;
  }

  get state(): 'open' | 'closed' {
    return this.#state;
  }

  /** The instant (ms) after which the session neither sends nor receives. */
  get expiresAt(): number {
    return this.#expiresAt;
  }

  /** True once the current sending key has carried `rekeyInterval` records: the initiator should rekey, the responder ask. */
  get needsRekey(): boolean {
    return this.#send.seq >= this.#rekeyInterval;
  }

  get #sendDirection(): R2Direction {
    return this.role === 'initiator' ? 'i2r' : 'r2i';
  }

  get #receiveDirection(): R2Direction {
    return this.role === 'initiator' ? 'r2i' : 'i2r';
  }

  /** Sends application data: the bytes of one A2A_RECORD. */
  send(body: Record<string, unknown>, contentType: 'data' = 'data'): Uint8Array {
    if (contentType !== 'data')
      throw new TypeError('R2Session.send sends data; rekey and close have their own methods');
    if (!isObject(body)) throw new TypeError('R2Session.send: body must be a JSON object');
    this.#usable();
    return this.#seal('data', body, false).record;
  }

  /** The initiator starts a rekey (§ 10): the bytes of a `rekey` record. At most one is outstanding. */
  startRekey(): Uint8Array {
    if (this.role !== 'initiator')
      throw new R2SessionError('rekey_state', 'only the initiator starts a rekey');
    if (this.#outstandingRekey)
      throw new R2SessionError('rekey_state', 'a rekey is already outstanding');
    this.#usable();
    if (this.#send.epoch + 1 >= MAX_EPOCH) throw new R2SessionError('key_limit', 'no epoch left');
    const seed = this.#random(XWING_SEED_BYTES);
    const publicKey = xwingPublicKey(seed);
    const sealed = this.#seal(
      'rekey',
      { kem_share: { suite: R2_SUITE, public_key_b64: b64(publicKey) } },
      true,
    );
    this.#outstandingRekey = { seed, plaintext: sealed.plaintext, epoch: this.#send.epoch };
    return sealed.record;
  }

  /** The responder asks the initiator to rekey: the bytes of a `rekey_request` record. */
  requestRekey(): Uint8Array {
    if (this.role !== 'responder')
      throw new R2SessionError('rekey_state', 'only the responder sends rekey_request');
    this.#usable();
    return this.#seal('rekey_request', {}, true).record;
  }

  /**
   * Closes the session: the bytes of a `close` record (`final_seq` is that record's own sequence number).
   * Allowed once the session has expired, so a `timeout` close can still be sent.
   */
  close(reason: R2CloseReason, auditSummaryHash: string): Uint8Array {
    if (!R2_CLOSE_REASONS.includes(reason))
      throw new TypeError(`R2Session.close: unknown reason ${String(reason)}`);
    if (typeof auditSummaryHash !== 'string' || !AUDIT_SUMMARY_HASH.test(auditSummaryHash)) {
      throw new TypeError('R2Session.close: auditSummaryHash must be sha256:<64 lowercase hex>');
    }
    if (this.#state === 'closed')
      throw new R2SessionError('session_closed', 'the session is closed');
    this.#purge(this.#now());
    const record = this.#seal(
      'close',
      { reason, final_seq: this.#send.seq, audit_summary_hash: auditSummaryHash },
      true,
    ).record;
    this.#terminate();
    return record;
  }

  /**
   * Fetches a revocation snapshot for the peer's subjects (§ 8.6). Call it at least every
   * maxRevocationAgeSeconds and at every rekey: past that age, send and receive refuse with
   * `revocation_stale`. Any failure (source unavailable, stale or future snapshot, a subject revoked or
   * unknown, a source that throws) terminates the session (contract § 13.2); `close` is the `revocation`
   * close record with `auditSummaryHash` (default: 64 zeros), to send, or null when it cannot be sealed.
   * A malformed `auditSummaryHash` is a TypeError and changes nothing.
   */
  async checkRevocation(auditSummaryHash: string = ZERO_AUDIT_HASH): Promise<R2RevocationCheck> {
    if (typeof auditSummaryHash !== 'string' || !AUDIT_SUMMARY_HASH.test(auditSummaryHash)) {
      throw new TypeError('checkRevocation: auditSummaryHash must be sha256:<64 lowercase hex>');
    }
    if (this.#state === 'closed')
      throw new R2SessionError('session_closed', 'the session is closed');
    let snapshot: RevocationSnapshot | null;
    try {
      snapshot = await this.#init.revocationSource({
        agent_ids: [...this.revocationSubjects.agent_ids],
        kids: [...this.revocationSubjects.kids],
      });
    } catch {
      snapshot = null; // a source that throws could not answer
    }
    // The session may have closed while the source answered.
    if ((this.#state as 'open' | 'closed') === 'closed')
      throw new R2SessionError('session_closed', 'the session closed during the check');
    const now = this.#now();
    const codes: string[] = [];
    revocationChecks(
      this.revocationSubjects,
      snapshot,
      this.#init.maxRevocationAgeSeconds,
      now,
      (code) => codes.push(code),
    );
    if (codes.length === 0) {
      // With concurrent checks, a slower one can bring an older snapshot: the newest stands, unless it is in
      // the future, which a clock that was set back leaves.
      this.#revocationCheckedAt = Math.max(
        Math.min(this.#revocationCheckedAt, now),
        parseRfc3339((snapshot as RevocationSnapshot).checked_at) as number,
      );
      return { ok: true };
    }
    let close: Uint8Array | null = null;
    try {
      close = this.#seal(
        'close',
        { reason: 'revocation', final_seq: this.#send.seq, audit_summary_hash: auditSummaryHash },
        true,
      ).record;
    } catch {
      close = null; // for example the sending key is exhausted: the session still ends
    } finally {
      this.#terminate();
    }
    return { ok: false, codes, close };
  }

  /** Receives one A2A_RECORD. Errors are R2SessionError; those that close the session say so in their code. */
  receive(bytes: Uint8Array): R2Received {
    const { contentType, sentAt, body, plaintext, epoch } = this.#open(bytes);
    switch (contentType) {
      case 'data':
        return { contentType, sentAt, body };
      case 'close':
        this.#checkClose(body, plaintext.seq);
        this.#terminate();
        return { contentType, sentAt, body };
      case 'rekey':
        if (this.role !== 'responder') break;
        return {
          contentType,
          sentAt,
          body,
          reply: this.#answerRekey(body, plaintext.bytes, epoch),
        };
      case 'rekey_request':
        if (this.role !== 'initiator' || !hasExactly(body, [])) break;
        return { contentType, sentAt, body };
      case 'rekey_response':
        if (this.role !== 'initiator') break;
        this.#finishRekey(body, plaintext.bytes, epoch);
        return { contentType, sentAt, body };
    }
    throw this.#fatal('protocol_violation', `a ${printable(contentType)} record is not allowed here`);
  }

  // ── internals ──

  /** The initiator opens the first r2i record, which must be `established`. */
  #openEstablished(bytes: Uint8Array): { sentAt: string; body: Record<string, unknown> } {
    const opened = this.#open(bytes, true);
    if (opened.contentType !== 'established' || opened.epoch !== 0 || opened.plaintext.seq !== 0) {
      throw this.#fatal('protocol_violation', 'the first record is not established');
    }
    return { sentAt: opened.sentAt, body: opened.body };
  }

  #now(): number {
    return this.#init.now();
  }

  #random(length: number): Buffer {
    const bytes = this.#init.random(length);
    if (!(bytes instanceof Uint8Array) || bytes.length !== length)
      throw new TypeError(`random must return ${length} bytes`);
    return Buffer.from(bytes);
  }

  /** Refuses when closed, expired or without a fresh revocation check. */
  #usable(): void {
    if (this.#state === 'closed')
      throw new R2SessionError('session_closed', 'the session is closed');
    const blocked = this.#blocked();
    if (blocked) throw blocked;
  }

  /**
   * Why the session may only close now (expired, or no fresh revocation check), or undefined. Erases the
   * receive epochs whose grace has ended.
   */
  #blocked(): R2SessionError | undefined {
    const now = this.#now();
    this.#purge(now);
    if (this.#expired || now >= this.#expiresAt) {
      this.#expired = true;
      return new R2SessionError(
        'session_expired',
        'the session has reached the end of the peer credentials or of its lifetime',
      );
    }
    if (now - this.#revocationCheckedAt > this.#init.maxRevocationAgeSeconds * 1000) {
      return new R2SessionError(
        'revocation_stale',
        `no revocation check in the last ${this.#init.maxRevocationAgeSeconds} s`,
      );
    }
    return undefined;
  }

  /** Erases the receive epochs whose grace has ended. */
  #purge(now: number): void {
    for (const [epoch, state] of this.#receive) {
      if (state.retireAt !== undefined && now >= state.retireAt) {
        wipe(state.key, state.iv);
        this.#receive.delete(epoch);
      }
    }
  }

  #seal(contentType: string, body: Record<string, unknown>, control: boolean): Sealed {
    if (this.#state === 'closed')
      throw new R2SessionError('session_closed', 'the session is closed');
    const send = this.#send;
    const plaintext = canonicalBytes({
      content_type: contentType,
      sent_at: rfc3339Seconds(this.#now()),
      body,
    });
    if (plaintext.length > R2_DEFAULTS.maxRecordPlaintextBytes) {
      throw new R2SessionError(
        'record_too_large',
        `a record plaintext is at most ${R2_DEFAULTS.maxRecordPlaintextBytes} bytes`,
      );
    }
    const seqLimit = R2_DEFAULTS.maxRecordsPerKey - (control ? 0 : CONTROL_RESERVE);
    const byteLimit = R2_DEFAULTS.maxPlaintextBytesPerKey - (control ? 0 : CONTROL_BYTE_RESERVE);
    if (send.seq >= seqLimit || send.bytes + plaintext.length > byteLimit) {
      throw new R2SessionError('key_limit', 'the sending key has reached its limit: rekey first');
    }
    const seq = send.seq;
    const aad = recordAad(this.#sid, this.#sendDirection, send.epoch, seq);
    const ciphertext = aeadSeal(send.key, recordNonce(send.iv, seq), aad, plaintext);
    send.seq++;
    send.bytes += plaintext.length;
    const record = canonicalBytes({
      type: TYPE,
      session_id: this.sessionId,
      epoch: send.epoch,
      seq,
      ciphertext_b64: b64(ciphertext),
    });
    return { record, plaintext };
  }

  /** Closes the session and throws the error. */
  #fatal(code: R2SessionErrorCode, message: string): R2SessionError {
    this.#terminate();
    return new R2SessionError(code, message);
  }

  #terminate(): void {
    this.#state = 'closed';
    wipe(this.#master, this.#send.key, this.#send.iv, this.#outstandingRekey?.seed);
    for (const state of this.#receive.values()) wipe(state.key, state.iv);
    this.#receive.clear();
    this.#outstandingRekey = null;
  }

  #open(
    bytes: Uint8Array,
    first = false,
  ): {
    contentType: string;
    sentAt: string;
    body: Record<string, unknown>;
    plaintext: { bytes: Buffer; seq: number };
    epoch: number;
  } {
    if (this.#state === 'closed')
      throw new R2SessionError('session_closed', 'the session is closed');
    // Past the cap or with a stale revocation check, only a peer `close` is still taken (§ 13.3).
    const blocked = first ? undefined : this.#blocked();
    const refuse = (code: R2SessionErrorCode, message: string) => new R2SessionError(code, message);

    const message = ingestMessage(bytes, R2_DEFAULTS.maxRecordMessageBytes);
    if (!message || !isObject(message.value))
      throw refuse('malformed_record', 'not one JSON object within the size limit');
    const r = message.value;
    if (!hasExactly(r, RECORD_MEMBERS) || r.type !== TYPE)
      throw refuse('malformed_record', 'not an A2A_RECORD');
    if (!isLowerHex64(r.session_id))
      throw refuse('malformed_record', 'session_id is not 64 lowercase hex characters');
    if (r.session_id !== this.sessionId)
      throw refuse('wrong_session', 'the record belongs to another session');
    if (!isIndex(r.epoch, MAX_EPOCH))
      throw refuse('malformed_record', 'epoch is not an integer in [0, 2^32)');
    if (!isIndex(r.seq, R2_DEFAULTS.maxRecordsPerKey))
      throw refuse('bad_sequence', 'seq is not an integer in [0, 2^24)');
    const sealed = canonicalBase64(r.ciphertext_b64);
    if (!sealed || sealed.length < 16 || sealed.length > R2_DEFAULTS.maxRecordPlaintextBytes + 16) {
      throw refuse('malformed_record', 'ciphertext_b64 is not canonical base64 of a sealed record');
    }
    const epoch = r.epoch;
    const seq = r.seq;
    const state = this.#receive.get(epoch);
    if (!state) throw refuse('unknown_epoch', `epoch ${epoch} is not accepted now`);
    const windowError = state.window.check(seq);
    if (windowError) throw refuse(windowError, `seq ${seq} of epoch ${epoch}`);

    const aad = recordAad(this.#sid, this.#receiveDirection, epoch, seq);
    const plaintext = aeadOpen(state.key, recordNonce(state.iv, seq), aad, sealed);
    if (!plaintext)
      throw this.#fatal('record_authentication_failed', 'the record tag does not verify');

    const inner = ingestMessage(plaintext, R2_DEFAULTS.maxRecordPlaintextBytes);
    if (!inner || !inner.canonical.equals(plaintext) || !isObject(inner.value)) {
      throw this.#fatal('malformed_plaintext', 'the record plaintext is not canonical JSON');
    }
    const p = inner.value;
    if (
      !hasExactly(p, PLAINTEXT_MEMBERS) ||
      typeof p.content_type !== 'string' ||
      typeof p.sent_at !== 'string' ||
      !RFC3339_UTC.test(p.sent_at) ||
      parseRfc3339(p.sent_at) === undefined ||
      !isObject(p.body)
    ) {
      throw this.#fatal(
        'malformed_plaintext',
        'the record plaintext is not {content_type, sent_at, body}',
      );
    }
    if (p.content_type === 'established' && !first)
      throw this.#fatal('protocol_violation', 'established is only the first record');
    // Not taken: the window does not advance, so the record can be received after a new revocation check.
    if (blocked && p.content_type !== 'close') throw blocked;
    state.window.accept(seq);
    state.bytes += plaintext.length;
    if (state.bytes > R2_DEFAULTS.maxPlaintextBytesPerKey)
      throw this.#fatal('protocol_violation', 'the peer exceeded the per-key limit');
    return {
      contentType: p.content_type,
      sentAt: p.sent_at,
      body: p.body,
      plaintext: { bytes: plaintext, seq },
      epoch,
    };
  }

  #checkClose(body: Record<string, unknown>, seq: number): void {
    if (
      !hasExactly(body, ['audit_summary_hash', 'final_seq', 'reason']) ||
      !R2_CLOSE_REASONS.includes(body.reason as R2CloseReason) ||
      body.final_seq !== seq ||
      typeof body.audit_summary_hash !== 'string' ||
      !AUDIT_SUMMARY_HASH.test(body.audit_summary_hash)
    ) {
      throw this.#fatal(
        'protocol_violation',
        'a close body is {reason, final_seq (its own seq), audit_summary_hash}',
      );
    }
  }

  /** The responder answers a `rekey`: encapsulates, sends `rekey_response` in epoch n, then switches to n+1. */
  #answerRekey(body: Record<string, unknown>, rekeyPlaintext: Buffer, epoch: number): Uint8Array {
    const share = body.kem_share;
    if (
      !hasExactly(body, ['kem_share']) ||
      !isObject(share) ||
      !hasExactly(share, ['public_key_b64', 'suite']) ||
      share.suite !== R2_SUITE
    ) {
      throw this.#fatal(
        'protocol_violation',
        'a rekey body is {kem_share: {suite, public_key_b64}}',
      );
    }
    if (epoch !== this.#send.epoch || epoch + 1 >= MAX_EPOCH) {
      throw this.#fatal('protocol_violation', 'a rekey arrived in an old epoch');
    }
    const publicKey = canonicalBase64(share.public_key_b64, XWING_PUBLIC_KEY_BYTES);
    if (!publicKey)
      throw this.#fatal(
        'protocol_violation',
        'the rekey key share is not 1216 bytes of canonical base64',
      );
    const eseed = this.#random(XWING_ENCAPSULATION_SEED_BYTES);
    let kem: { ciphertext: Buffer; sharedSecret: Buffer };
    try {
      kem = xwingEncapsulate(publicKey, eseed);
    } catch (e) {
      if (e instanceof R2KemError)
        throw this.#fatal('protocol_violation', `the rekey key share is refused: ${e.message}`);
      throw e;
    } finally {
      wipe(eseed);
    }
    const response = this.#seal(
      'rekey_response',
      { kem_ciphertext_b64: b64(kem.ciphertext) },
      true,
    );
    this.#switchEpoch(epoch, kem.sharedSecret, rekeyPlaintext, response.plaintext);
    return response.record;
  }

  /** The initiator completes its outstanding rekey and switches to n+1. */
  #finishRekey(body: Record<string, unknown>, responsePlaintext: Buffer, epoch: number): void {
    const outstanding = this.#outstandingRekey;
    if (!outstanding || epoch !== outstanding.epoch)
      throw this.#fatal('protocol_violation', 'a rekey_response without an outstanding rekey');
    const ciphertext = hasExactly(body, ['kem_ciphertext_b64'])
      ? canonicalBase64(body.kem_ciphertext_b64, XWING_CIPHERTEXT_BYTES)
      : undefined;
    if (!ciphertext)
      throw this.#fatal(
        'protocol_violation',
        'a rekey_response body is {kem_ciphertext_b64} of 1120 bytes',
      );
    let sharedSecret: Buffer;
    try {
      sharedSecret = xwingDecapsulate(ciphertext, outstanding.seed);
    } catch (e) {
      if (e instanceof R2KemError)
        throw this.#fatal('protocol_violation', `the rekey ciphertext is refused: ${e.message}`);
      throw e;
    } finally {
      wipe(outstanding.seed);
    }
    this.#outstandingRekey = null;
    this.#switchEpoch(epoch, sharedSecret, outstanding.plaintext, responsePlaintext);
  }

  /** § 10 step 3 and 4: MS[n+1], new keys for both directions, the old receive epoch kept for the grace period. */
  #switchEpoch(
    epoch: number,
    sharedSecret: Buffer,
    rekeyPlaintext: Buffer,
    responsePlaintext: Buffer,
  ): void {
    const next = epoch + 1;
    const thRk = rekeyTranscriptHash(this.#sid, next, rekeyPlaintext, responsePlaintext);
    const secrets = rekeySecrets(this.#master, sharedSecret, thRk);
    wipe(sharedSecret, this.#master, this.#send.key, this.#send.iv);
    this.#master = secrets.master;
    const [sendSecret, receiveSecret] =
      this.role === 'initiator' ? [secrets.i2r, secrets.r2i] : [secrets.r2i, secrets.i2r];
    this.#send = { epoch: next, ...trafficKeys(sendSecret), seq: 0, bytes: 0 };
    // Only the epoch just left stays, for its grace period: an older one still in its own is erased now (§ 9.5).
    for (const [n, state] of this.#receive) {
      if (n === epoch) {
        state.retireAt = this.#now() + R2_DEFAULTS.rekeyGraceSeconds * 1000;
      } else {
        wipe(state.key, state.iv);
        this.#receive.delete(n);
      }
    }
    this.#receive.set(next, {
      ...trafficKeys(receiveSecret),
      window: new ReceiveWindow(R2_DEFAULTS.receiveWindow),
      bytes: 0,
    });
    wipe(secrets.i2r, secrets.r2i);
  }
}

/** @internal handshake.ts only (not exported by the package): a session from a completed handshake. */
export function r2NewSession(init: R2SessionInit): R2Session {
  return new R2Session(CONSTRUCT, init);
}

/** @internal handshake.ts only: the responder's first record. */
export const r2SendEstablished = (session: R2Session, body: Record<string, unknown>): Uint8Array =>
  internals.sendEstablished(session, body);

/** @internal handshake.ts only: the initiator opens the first r2i record, which must be `established`. */
export const r2OpenEstablished = (session: R2Session, bytes: Uint8Array) =>
  internals.openEstablished(session, bytes);

/**
 * @internal handshake.ts only: the initiator adopts the `established` body: the accepted capabilities, the
 * responder's rekey interval when lower, and its session end when earlier.
 */
export const r2Adopt = (
  session: R2Session,
  capabilities: readonly string[],
  rekeyInterval: number,
  expiresAt: number,
) => internals.adopt(session, capabilities, rekeyInterval, expiresAt);

/** @internal handshake.ts only: a session whose handshake failed is erased without sending anything. */
export const r2Discard = (session: R2Session): void => internals.discard(session);

/**
 * @internal Tests only, not exported by the package: counts `bytes` more plaintext as sent under the current
 * sending key, to reach the per-key byte limit without sending it. It can only tighten the limit.
 */
export function r2TestAddSentBytes(session: R2Session, bytes: number): void {
  if (!Number.isSafeInteger(bytes) || bytes < 0)
    throw new RangeError('bytes must be a non-negative integer');
  internals.addSentBytes(session, bytes);
}
