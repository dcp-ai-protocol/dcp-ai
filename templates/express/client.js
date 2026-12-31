// Calls the API of index.js as a trusted agent, with an altered bundle, and as an unknown principal.
// Exits with 1 if an answer is not the expected one.
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { createReceiptIdentity, withDcpReceipt } from '@dcp-ai/anthropic-mcp';

const url = `http://localhost:${process.env.PORT ?? 3100}/agents/action`;

// The signed bundle of one action: what withDcpReceipt returns as its receipt.
async function signedBundle(identity) {
  const { _meta } = await withDcpReceipt('prepare_request', () => 'ready', { identity })({});
  return _meta.dcp_receipt;
}

async function send(name, bundle, expected) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ signed_bundle: bundle }),
  });
  const ok = response.status === expected;
  console.log(`${ok ? '✓' : '✗'} ${name}: ${response.status} ${await response.text()}`);
  if (!ok) process.exitCode = 1;
}

const trusted = await createReceiptIdentity({ legalName: 'Example Operator', jurisdiction: 'ES' });
const unknown = await createReceiptIdentity({ legalName: 'Somebody Else', jurisdiction: 'ES' });

// In production the operator of the API writes this file, with keys received through a channel they trust. The
// example removes it at the end, and stops here if there is one already.
const trustFile = new URL('trusted-principals.json', import.meta.url);
if (existsSync(trustFile)) {
  console.error(
    'There is already a trusted-principals.json here: move it, or run the example in a copy.',
  );
  process.exit(1);
}
const { human_id, binding_keys } = trusted.signedRpr.payload;
const keys = binding_keys.map(({ kid, alg, public_key_b64, status }) => ({
  kid,
  alg,
  public_key_b64,
  status,
}));
writeFileSync(
  trustFile,
  JSON.stringify({ trust_set_version: '1', principals: [{ human_id, keys }] }, null, 2) + '\n',
  { flag: 'wx' },
);
process.on('exit', () => rmSync(trustFile, { force: true }));
process.on('SIGINT', () => process.exit(130));

const bundle = await signedBundle(trusted);
await send('a trusted principal', bundle, 200);
const altered = structuredClone(bundle);
altered.bundle.audit_entries[0].outcome = 'something else';
await send('the same bundle, altered', altered, 403);
await send('an unknown principal', await signedBundle(unknown), 403);
