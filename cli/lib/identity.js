// The identity `dcp-init` creates and `dcp-ai sign` uses: Ed25519 and ML-DSA-65 keys, and the Responsible Principal
// Record and the Agent Passport signed with them. The keys and the signatures come from @dcp-ai/sdk.
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DCP_CONTEXTS, compositeSign, generateSessionNonce, preparePayload } from '@dcp-ai/sdk';
import { registry } from './verify-v2.js';

const KEY_FILES = { classical: ['ed25519', 'ed25519'], pq: ['ml-dsa-65', 'ml_dsa_65'] };

async function sign(context, payload, keys) {
  const { canonicalBytes, payloadHash } = preparePayload(payload);
  return {
    payload,
    payload_hash: payloadHash,
    composite_sig: await compositeSign(registry, context, canonicalBytes, keys),
  };
}

/** A new identity for one session: the principal and the agent sign with the same new keys. */
export async function createIdentity({ legalName, entityType, jurisdiction }) {
  const keys = {};
  for (const [part, [alg]] of Object.entries(KEY_FILES)) {
    keys[part] = { alg, ...(await registry.getSigner(alg).generateKeypair()) };
  }
  const now = new Date().toISOString();
  const keyEntries = Object.values(keys).map(({ kid, alg, publicKeyB64 }) => ({
    kid,
    alg,
    public_key_b64: publicKeyB64,
    created_at: now,
    expires_at: null,
    status: 'active',
  }));
  const sessionNonce = generateSessionNonce();
  const humanId = `rpr:${randomUUID()}`;
  return {
    sessionNonce,
    keys,
    signedRpr: await sign(
      DCP_CONTEXTS.ResponsiblePrincipal,
      {
        dcp_version: '2.0',
        human_id: humanId,
        session_nonce: sessionNonce,
        legal_name: legalName,
        entity_type: entityType,
        jurisdiction,
        liability_mode: 'owner_responsible',
        override_rights: true,
        issued_at: now,
        expires_at: null,
        contact: null,
        binding_keys: keyEntries,
      },
      keys,
    ),
    signedPassport: await sign(
      DCP_CONTEXTS.AgentPassport,
      {
        dcp_version: '2.0',
        agent_id: `agent:${randomUUID()}`,
        session_nonce: sessionNonce,
        keys: keyEntries,
        principal_binding_reference: humanId,
        capabilities: ['browse', 'api_call'],
        risk_tier: 'medium',
        created_at: now,
        status: 'active',
      },
      keys,
    ),
  };
}

/** Writes the identity into `dcpDir`, which has a keys/ folder. It never replaces a file: losing a secret key loses the identity. */
export async function saveIdentity(dcpDir, { keys, signedRpr, signedPassport }) {
  const keysDir = join(dcpDir, 'keys');
  const write = (path, text, mode) => writeFile(path, text + '\n', { flag: 'wx', mode });
  for (const [part, [, name]] of Object.entries(KEY_FILES)) {
    await write(join(keysDir, `${name}_secret.key`), keys[part].secretKeyB64, 0o600);
    await write(join(keysDir, `${name}_public.key`), keys[part].publicKeyB64);
  }
  await write(join(dcpDir, 'identity.json'), JSON.stringify(signedRpr, null, 2));
  await write(join(dcpDir, 'passport.json'), JSON.stringify(signedPassport, null, 2));
}

/** The files `saveIdentity` writes that `dcpDir` already has. */
export function identityFiles(dcpDir) {
  const names = Object.values(KEY_FILES).flatMap(([, name]) => [
    `keys/${name}_secret.key`,
    `keys/${name}_public.key`,
  ]);
  return [...names, 'identity.json', 'passport.json'].filter((name) =>
    existsSync(join(dcpDir, name)),
  );
}

/** The identity `saveIdentity` wrote, in the shape `withDcpReceipt` of @dcp-ai/anthropic-mcp also takes. */
export async function loadIdentity(dcpDir) {
  const text = async (...path) => (await readFile(join(dcpDir, ...path), 'utf8')).trim();
  const signedRpr = JSON.parse(await text('identity.json'));
  const signedPassport = JSON.parse(await text('passport.json'));
  const listed = signedRpr.payload?.binding_keys;
  if (!Array.isArray(listed)) {
    throw new Error(
      '.dcp/identity.json is not a signed V2 record. An earlier version of this CLI wrote it: move .dcp/ away and run `dcp-ai init` again.',
    );
  }
  const keys = {};
  for (const [part, [alg, name]] of Object.entries(KEY_FILES)) {
    const publicKeyB64 = await text('keys', `${name}_public.key`);
    const kid = listed.find((k) => k.alg === alg && k.public_key_b64 === publicKeyB64)?.kid;
    if (!kid)
      throw new Error(`.dcp/keys/${name}_public.key is not among the keys of .dcp/identity.json`);
    keys[part] = { kid, alg, publicKeyB64, secretKeyB64: await text('keys', `${name}_secret.key`) };
  }
  return { sessionNonce: signedRpr.payload.session_nonce, keys, signedRpr, signedPassport };
}
