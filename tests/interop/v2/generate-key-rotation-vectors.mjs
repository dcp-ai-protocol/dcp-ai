#!/usr/bin/env node
/**
 * Writes tests/interop/v2/key_rotation_vectors.json: the key rotation records every SDK's verifier
 * (verifyKeyRotation, verify_key_rotation, VerifyKeyRotation) must decide alike.
 *
 * The two signatures of a rotation cover {old_kid, new_kid, timestamp}: kids, not keys. A key therefore counts only
 * when the signed kid is derived from it, and the record's new_key only when it is that key. The rules are in
 * _description.
 *
 * Each case states its expectation by hand. Before writing, the generator checks every one against a reference
 * evaluator below, written from the rules alone with tweetnacl and @noble/post-quantum (no SDK), so a typo in an
 * expectation fails here, not in four SDKs. It also checks what each group is for: a `controls` case is decided the
 * same by the two signatures alone, and every other case has two signatures that verify and must be refused anyway.
 * Deterministic: seeded keys, deterministic signatures, no clock.
 *
 *   node tests/interop/v2/generate-key-rotation-vectors.mjs           write the file
 *   node tests/interop/v2/generate-key-rotation-vectors.mjs --check   compare with the committed file, exit 1 if it differs
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import nacl from 'tweetnacl';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';

const OUT = join(dirname(fileURLToPath(import.meta.url)), 'key_rotation_vectors.json');
const CONTEXT = 'DCP-AI.v2.KeyRotation';
const TIMESTAMP = '2026-11-18T00:00:00Z';
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

const ALGS = {
  ed25519: {
    keygen: (seed) => nacl.sign.keyPair.fromSeed(seed),
    sign: (msg, secretKey) => nacl.sign.detached(msg, secretKey),
    verify: (sig, msg, publicKey) => nacl.sign.detached.verify(msg, sig, publicKey),
  },
  'ml-dsa-65': {
    keygen: (seed) => ml_dsa65.keygen(seed),
    sign: (msg, secretKey) => ml_dsa65.sign(msg, secretKey, { extraEntropy: false }),
    verify: (sig, msg, publicKey) => ml_dsa65.verify(sig, msg, publicKey),
  },
};

const b64 = (bytes) => Buffer.from(bytes).toString('base64');
const sha256 = (...parts) => createHash('sha256').update(Buffer.concat(parts.map((p) => Buffer.from(p)))).digest();
// kid = hex(SHA-256(UTF8(alg) || 0x00 || raw_public_key_bytes))[0:32]
const kidOf = (alg, publicKey) => sha256(alg, [0], publicKey).toString('hex').slice(0, 32);

/** A test key, derived from its name: anyone can recompute it, so it protects nothing. */
function key(name, alg = 'ed25519') {
  const { publicKey, secretKey } = ALGS[alg].keygen(sha256(`dcp-ai key rotation vectors: ${name}`));
  return { alg, kid: kidOf(alg, publicKey), publicKey, secretKey, public_key_b64: b64(publicKey) };
}
const OLD = key('old');
const NEW = key('new');
const ATTACKER = key('attacker');
const OTHER = key('other');
const OLD_PQ = key('old pq', 'ml-dsa-65');
const NEW_PQ = key('new pq', 'ml-dsa-65');

/** What both keys sign: the context, 0x00 and the dcp-jcs-v1 form of {old_kid, new_kid, timestamp}. */
const signedBytes = ({ old_kid, new_kid, timestamp }) =>
  Buffer.concat([
    Buffer.from(CONTEXT),
    Buffer.from([0]),
    Buffer.from(`{"new_kid":${JSON.stringify(new_kid)},"old_kid":${JSON.stringify(old_kid)},"timestamp":${JSON.stringify(timestamp)}}`),
  ]);
const signature = (rec, by) => b64(ALGS[by.alg].sign(signedBytes(rec), by.secretKey));

/** A record as the SDKs build it: the new key and the old key sign {old_kid, new_kid, timestamp}. */
function record({ oldKey = OLD, newKey = NEW, oldKid = oldKey.kid, newKid = newKey.kid, expiresAt = '2027-11-18T00:00:00Z' } = {}) {
  const signed = { old_kid: oldKid, new_kid: newKid, timestamp: TIMESTAMP };
  return {
    type: 'key_rotation',
    old_kid: oldKid,
    new_kid: newKid,
    new_key: { kid: newKid, alg: newKey.alg, public_key_b64: newKey.public_key_b64, created_at: TIMESTAMP, expires_at: expiresAt, status: 'active' },
    timestamp: TIMESTAMP,
    proof_of_possession: { alg: newKey.alg, kid: newKid, sig_b64: signature(signed, newKey) },
    authorization_sig: { alg: oldKey.alg, kid: oldKid, sig_b64: signature(signed, oldKey) },
  };
}
const LEGIT = record();
const edit = (change, rec = LEGIT) => {
  const copy = structuredClone(rec);
  change(copy);
  return copy;
};

/** The same bytes for a decoder that ignores trailing bits, in base64 that is not canonical. */
function loose(text) {
  const out = `${text.slice(0, -2)}${ALPHABET[ALPHABET.indexOf(text.at(-2)) + 1]}=`;
  if (text.endsWith('==') || !text.endsWith('=') || !Buffer.from(out, 'base64').equals(Buffer.from(text, 'base64'))) {
    throw new Error('loose() takes base64 with one padding character');
  }
  return out;
}

const ok = { valid: true, pop_valid: true, auth_valid: true };
const noPop = { valid: false, pop_valid: false, auth_valid: true };
const noAuth = { valid: false, pop_valid: true, auth_valid: false };
const neither = { valid: false, pop_valid: false, auth_valid: false };

// [name, group, record, expect, keys given to the verifier when they are not the old key and the record's new key]
const CASES = [
  // Controls: the two signatures alone decide them, before and after the rules below.
  ['ed25519_to_ed25519', 'controls', LEGIT, ok],
  ['ed25519_to_ml_dsa_65', 'controls', record({ newKey: NEW_PQ }), ok],
  ['ml_dsa_65_to_ed25519', 'controls', record({ oldKey: OLD_PQ }), ok, { old_public_key_b64: OLD_PQ.public_key_b64 }],
  ['without_expiry', 'controls', record({ expiresAt: null }), ok],
  ['pop_by_another_key', 'controls', edit((r) => { r.proof_of_possession.sig_b64 = signature(r, ATTACKER); }), noPop],
  ['authorization_by_another_key', 'controls', edit((r) => { r.authorization_sig.sig_b64 = signature(r, ATTACKER); }), noAuth],
  ['timestamp_changed', 'controls', edit((r) => { r.timestamp = '2026-11-19T00:00:00Z'; }), neither],
  // The attacker rebuilds the whole new side, new_kid included: the authorization is for another new_kid.
  ['new_kid_replaced_too', 'controls', edit((r) => { r.authorization_sig = LEGIT.authorization_sig; }, record({ newKey: ATTACKER })), noAuth],
  ['pop_alg_differs', 'controls', edit((r) => { r.proof_of_possession.alg = 'ml-dsa-65'; }), noPop],
  ['authorization_alg_differs', 'controls', edit((r) => { r.authorization_sig.alg = 'ml-dsa-65'; }), noAuth],

  // Substitution: someone who saw the record puts their own key where the new key travels and signs the proof of
  // possession themselves (the signed bytes are public). The old key's authorization is untouched.
  ['new_key_replaced', 'substitution', edit((r) => {
    r.new_key.public_key_b64 = ATTACKER.public_key_b64;
    r.new_key.expires_at = null;
    r.proof_of_possession.sig_b64 = signature(r, ATTACKER);
  }), noPop],
  ['new_key_and_its_kid_replaced', 'substitution', edit((r) => {
    r.new_key.public_key_b64 = ATTACKER.public_key_b64;
    r.new_key.kid = ATTACKER.kid;
    r.proof_of_possession.kid = ATTACKER.kid;
    r.proof_of_possession.sig_b64 = signature(r, ATTACKER);
  }), noPop],
  // The verifier holds the intended key and checks with it; the record it would store carries another.
  ['new_key_replaced_verified_with_the_intended_key', 'substitution', edit((r) => { r.new_key.public_key_b64 = ATTACKER.public_key_b64; }), noPop,
    { new_public_key_b64: NEW.public_key_b64 }],

  // The record's own members disagree.
  ['new_key_kid_differs', 'record', edit((r) => { r.new_key.kid = OTHER.kid; }), noPop],
  ['new_key_alg_differs', 'record', edit((r) => { r.new_key.alg = 'ml-dsa-65'; }), noPop],
  ['pop_kid_differs', 'record', edit((r) => { r.proof_of_possession.kid = OLD.kid; }), noPop],
  ['authorization_kid_differs', 'record', edit((r) => { r.authorization_sig.kid = NEW.kid; }), noAuth],

  // Consistent records, signed by both keys, whose kids are not the keys' derived kids.
  ['new_kid_not_derived', 'derivation', record({ newKid: 'agent-key-2' }), noPop],
  ['new_kid_derived_under_another_algorithm', 'derivation', record({ newKid: kidOf('ml-dsa-65', NEW.publicKey) }), noPop],
  ['old_kid_not_derived', 'derivation', record({ oldKid: 'agent-key-1' }), noAuth],
  ['old_kid_of_another_key', 'derivation', record({ oldKid: OTHER.kid }), noAuth],

  // A key in base64 that is not canonical: the same bytes for a lenient decoder, another string to compare or store.
  ['new_key_not_canonical_base64', 'encoding', edit((r) => { r.new_key.public_key_b64 = loose(NEW.public_key_b64); }), noPop],
  ['old_key_not_canonical_base64', 'encoding', LEGIT, noAuth, { old_public_key_b64: loose(OLD.public_key_b64) }],
];

// ── Reference evaluator, from the rules alone ──

/** The bytes of canonical base64 (RFC 4648 § 4, padded, zero trailing bits), or undefined. */
const canonicalBytes = (text) => {
  const bytes = Buffer.from(text, 'base64');
  return bytes.toString('base64') === text ? bytes : undefined;
};
const verifies = (alg, sigB64, msg, publicKey) => {
  try {
    return ALGS[alg].verify(Buffer.from(sigB64, 'base64'), msg, publicKey) === true;
  } catch {
    return false; // a key or a signature of another algorithm's size
  }
};
const result = (pop_valid, auth_valid) => ({ valid: pop_valid && auth_valid, pop_valid, auth_valid });

function evaluate(rec, oldPublicKeyB64, newPublicKeyB64) {
  const { proof_of_possession: pop, authorization_sig: auth, new_key: newKey } = rec;
  const msg = signedBytes(rec);
  const newBytes = canonicalBytes(newPublicKeyB64);
  const oldBytes = canonicalBytes(oldPublicKeyB64);
  return result(
    pop.kid === rec.new_kid && newKey.kid === rec.new_kid && newKey.alg === pop.alg && newKey.public_key_b64 === newPublicKeyB64 &&
      newBytes !== undefined && kidOf(pop.alg, newBytes) === rec.new_kid && verifies(pop.alg, pop.sig_b64, msg, newBytes),
    auth.kid === rec.old_kid && oldBytes !== undefined && kidOf(auth.alg, oldBytes) === rec.old_kid &&
      verifies(auth.alg, auth.sig_b64, msg, oldBytes),
  );
}

/** A verifier that checks the two signatures and nothing else, decoding base64 leniently. */
function signaturesAlone(rec, oldPublicKeyB64, newPublicKeyB64) {
  const msg = signedBytes(rec);
  return result(
    verifies(rec.proof_of_possession.alg, rec.proof_of_possession.sig_b64, msg, Buffer.from(newPublicKeyB64, 'base64')),
    verifies(rec.authorization_sig.alg, rec.authorization_sig.sig_b64, msg, Buffer.from(oldPublicKeyB64, 'base64')),
  );
}

const cases = CASES.map(([name, group, rec, expect, given = {}]) => {
  const c = { name, group, record: rec, old_public_key_b64: OLD.public_key_b64, new_public_key_b64: rec.new_key.public_key_b64, ...given, expect };
  const got = evaluate(c.record, c.old_public_key_b64, c.new_public_key_b64);
  if (!isDeepStrictEqual(got, expect)) throw new Error(`${name}: the reference evaluator gives ${JSON.stringify(got)}, the case expects ${JSON.stringify(expect)}`);
  const alone = signaturesAlone(c.record, c.old_public_key_b64, c.new_public_key_b64);
  if (group === 'controls' ? !isDeepStrictEqual(alone, expect) : !alone.valid || expect.valid) {
    throw new Error(`${name}: not a ${group} case (the signatures alone give ${JSON.stringify(alone)})`);
  }
  return c;
});
if (new Set(cases.map((c) => c.name)).size !== cases.length) throw new Error('duplicate case name');

const out = {
  _description:
    'Cross-SDK key rotation vectors (spec/DCP-AI-v2.0.md § 11.1). Every verifier of a key rotation record MUST return each case\'s expect ' +
    '({valid, pop_valid, auth_valid}) for its record, given old_public_key_b64 as the key it holds for the agent and new_public_key_b64 as the new key. ' +
    'Both signatures cover UTF8(context) || 0x00 || the dcp-jcs-v1 form of {old_kid, new_kid, timestamp}: kids, not keys. So pop_valid needs all of: ' +
    'proof_of_possession.kid and new_key.kid equal new_kid; new_key.alg equals proof_of_possession.alg; new_key.public_key_b64 equals the new key given; ' +
    'that key is canonical base64 (RFC 4648 § 4, padded, zero trailing bits) and new_kid is the kid derived from proof_of_possession.alg and its bytes; ' +
    'and the proof of possession verifies under it. auth_valid needs all of: authorization_sig.kid equals old_kid; the old key given is canonical base64 and ' +
    'old_kid is the kid derived from authorization_sig.alg and its bytes; and the authorization verifies under it. valid is both. ' +
    'Group controls: the two signatures alone decide the case. Every other group: both signatures verify and the record MUST be refused anyway. ' +
    'new_key.created_at, new_key.expires_at and new_key.status are not signed and no rule here covers them.',
  _security_notice: 'The keys are derived from fixed strings in the generator. Test material only.',
  _generator: 'tests/interop/v2/generate-key-rotation-vectors.mjs',
  context: CONTEXT,
  cases,
};
const text = `${JSON.stringify(out, null, 2)}\n`;
if (process.argv.includes('--check')) {
  const same = readFileSync(OUT, 'utf8') === text;
  console.log(same ? `key_rotation_vectors.json matches (${cases.length} cases)` : 'key_rotation_vectors.json differs from the generator');
  process.exit(same ? 0 : 1);
}
writeFileSync(OUT, text);
console.log(`wrote ${OUT}: ${cases.length} cases`);
