// Starts server.js, calls its two tools and verifies the receipt of each call. Exits with 1 if a check fails.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { verifyDcpReceipt } from '@dcp-ai/anthropic-mcp';

const here = (name) => fileURLToPath(new URL(name, import.meta.url));
const client = new Client({ name: 'dcp-mcp-demo-client', version: '1.0.0' });
await client.connect(
  new StdioClientTransport({ command: process.execPath, args: [here('server.js')] }),
);

function check(ok, text) {
  console.log(`  ${ok ? '✓' : '✗'} ${text}`);
  if (!ok) process.exitCode = 1;
}

async function call(tool, args) {
  const { _meta, ...result } = await client.callTool({ name: tool, arguments: args });
  const receipt = _meta.dcp_receipt;
  console.log(`\n${tool}(${JSON.stringify(args)}) -> ${result.content[0].text}`);
  const { verified, errors } = await verifyDcpReceipt(receipt, { tool, arguments: args, result });
  check(
    verified,
    `receipt verified: outcome "${receipt.bundle.audit_entries[0].outcome}"${errors.map((e) => `\n    ${e}`).join('')}`,
  );
  return receipt;
}

const receipt = await call('get_weather', { city: 'Madrid' });
writeFileSync(here('receipt.json'), JSON.stringify(receipt, null, 2) + '\n');

const altered = structuredClone(receipt);
altered.bundle.audit_entries[0].evidence.tool = 'another_tool';
check(
  !(await verifyDcpReceipt(altered)).verified,
  'the same receipt with one field changed is rejected',
);

await call('delete_account', { id: '42' });
await client.close();

console.log(`
The first receipt is in receipt.json. Any DCP verifier checks it offline, for example:
  npx --package=@dcp-ai/cli dcp-ai verify receipt.json

It proves that the holder of the keys it lists signed it and that nothing changed since. To know who that is,
compare the keys with ones you already trust (the trustedKeys option of verifyDcpReceipt).
`);
