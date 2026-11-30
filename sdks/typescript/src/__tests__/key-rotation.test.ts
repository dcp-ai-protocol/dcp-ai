/**
 * Key rotation records (spec/DCP-AI-v2.0.md § 11.1): the shared vectors every SDK must agree on
 * (tests/interop/v2/key_rotation_vectors.json), and a record the typed vectors cannot hold.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { isDeepStrictEqual } from 'util';

import { AlgorithmRegistry } from '../core/crypto-registry.js';
import { verifyKeyRotation } from '../core/proof-of-possession.js';
import type { KeyRotationRecord } from '../core/proof-of-possession.js';
import { Ed25519Provider } from '../providers/ed25519.js';
import { MlDsa65Provider } from '../providers/ml-dsa-65.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const VECTORS_PATH = resolve(__dirname, '../../../../tests/interop/v2/key_rotation_vectors.json');

let V: any;
let registry: AlgorithmRegistry;
beforeAll(() => {
  V = JSON.parse(readFileSync(VECTORS_PATH, 'utf-8'));
  registry = new AlgorithmRegistry();
  registry.registerSigner(new Ed25519Provider());
  registry.registerSigner(new MlDsa65Provider());
});

const verify = (record: unknown, oldKey: string, newKey: string) =>
  verifyKeyRotation(registry, record as KeyRotationRecord, oldKey, newKey).catch((e: Error) => `threw: ${e.message}`);

describe('key rotation vectors (key_rotation_vectors.json)', () => {
  it('decides every case as the vectors expect', async () => {
    expect(V.cases.length).toBe(23);
    const wrong: string[] = [];
    for (const c of V.cases) {
      const got = await verify(c.record, c.old_public_key_b64, c.new_public_key_b64);
      if (!isDeepStrictEqual(got, c.expect)) wrong.push(`${c.name}: got ${JSON.stringify(got)}, want ${JSON.stringify(c.expect)}`);
    }
    expect(wrong).toEqual([]);
  });

  it('the vectors cover every group', () => {
    expect(new Set(V.cases.map((c: any) => c.group))).toEqual(new Set(['controls', 'substitution', 'record', 'derivation', 'encoding']));
  });
});

describe('verifyKeyRotation and the record’s new_key', () => {
  it('refuses a record without the new_key it would register', async () => {
    const c = V.cases.find((x: any) => x.name === 'ed25519_to_ed25519');
    const { new_key: _newKey, ...without } = c.record;
    const refused = { valid: false, pop_valid: false, auth_valid: true };
    expect(await verify(without, c.old_public_key_b64, c.new_public_key_b64)).toEqual(refused);
    expect(await verify({ ...c.record, new_key: null }, c.old_public_key_b64, c.new_public_key_b64)).toEqual(refused);
  });

  it('gives a result, not an exception, for a record that names no new kid at all', async () => {
    const c = V.cases.find((x: any) => x.name === 'ed25519_to_ed25519');
    const { new_kid: _newKid, new_key: _newKey, ...rest } = c.record;
    const nameless = { ...rest, proof_of_possession: { alg: 'ed25519', sig_b64: c.record.proof_of_possession.sig_b64 } };
    expect(await verify(nameless, c.old_public_key_b64, c.new_public_key_b64)).toEqual({ valid: false, pop_valid: false, auth_valid: false });
  });
});
