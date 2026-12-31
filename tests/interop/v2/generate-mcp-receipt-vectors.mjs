// Writes mcp_receipt_vectors.json: series of MCP tool results with the receipts that @dcp-ai/anthropic-mcp and
// dcp_ai.v2.receipt put in them, and the texts that both hash as evidence. New keys and signatures on every run.
//   (cd integrations/anthropic-mcp && npm ci && npm run build)
//   INTEROP_PYTHON=<python with sdks/python> node tests/interop/v2/generate-mcp-receipt-vectors.mjs
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import {
  createReceiptIdentity,
  receiptFrom,
  receiptRequest,
  stableJson,
  withDcpReceipt,
} from '../../../integrations/anthropic-mcp/dist/index.js';

// Values whose text differs between languages: numbers, integer-like keys, key order past U+FFFF.
const calls = [
  { arguments: { '10': 1, '9': 2.5, z: 1e21, '\ue000': 'é', '\u{1f600}': null }, hybrid: false },
  { arguments: { amount: 0.1, rate: 1e-7, exact: 9007199254740991 }, hybrid: false },
  { arguments: {}, hybrid: true },
];
const resultOf = (args) => ({
  content: [{ type: 'text', text: `quote ${Object.keys(args).length}` }],
  structuredContent: { price: 12.3, items: [args] },
});

async function typescript() {
  const identity = await createReceiptIdentity({ legalName: 'TypeScript Operator', jurisdiction: 'ES' });
  const tool = withDcpReceipt('quote', resultOf, { identity, shortReceipts: true });
  const out = [];
  let held;
  for (const [i, { arguments: args, hybrid }] of calls.entries()) {
    const request_meta = receiptRequest(held, { hybrid });
    const result = JSON.parse(JSON.stringify(await tool(args, { requestId: i, _meta: request_meta })));
    held = receiptFrom(result._meta, held);
    out.push({ arguments: args, request_meta, result, hybrid: hybrid || i === 0 });
  }
  return { producer: 'typescript', trusted_keys: identity.signedRpr.payload.binding_keys, calls: out };
}

const PYTHON = `
import asyncio, json, sys
from dcp_ai.v2.receipt import ReceiptIssuer, create_receipt_identity, receipt_from, receipt_request

async def main():
    identity = await create_receipt_identity("Python Operator", "ES")
    issuer, held, out = ReceiptIssuer(identity, short_receipts=True), None, []
    for i, call in enumerate(json.load(sys.stdin)):
        async def run():
            return {**call["result"], "isError": False, "resultType": "complete"}
        meta = receipt_request(held, hybrid=call["hybrid"])
        result = await issuer.call("quote", call["arguments"], run, request_meta=meta, request_id=i)
        held = receipt_from(result, held)
        out.append({"arguments": call["arguments"], "request_meta": meta, "result": result, "hybrid": call["hybrid"] or i == 0})
    print(json.dumps({"producer": "python", "trusted_keys": identity.signed_rpr["payload"]["binding_keys"], "calls": out}))

asyncio.run(main())
`;
const python = () =>
  JSON.parse(
    execFileSync(process.env.INTEROP_PYTHON ?? 'python3', ['-c', PYTHON], {
      input: JSON.stringify(calls.map((c) => ({ ...c, result: resultOf(c.arguments) }))),
      env: { ...process.env, PYTHONPATH: new URL('../../../sdks/python', import.meta.url).pathname },
    }),
  );

// The JSON text as it travels, and the text whose SHA-256 is the evidence hash.
const evidence = [
  '{"b":1,"a":[1.0,1e2,-0,0.1,1E-7,1e21,123456789012345680000,9007199254740993,5e-324,1e400]}',
  '{"10":1,"9":2,"01":3,"-1":4,"4294967294":5,"4294967295":6,"a":7}',
  '{"\\uffff":1,"\\ud83d\\ude00":2,"\\ud800":3,"__proto__":4}',
  '"\\u0000\\u001f\\b\\f\\n\\r\\t\\"\\\\\\/\\u007f\\u2028\\ud800é"',
  '[null,true,false,"",{},[]]',
].map((json) => ({ json, stable: stableJson(JSON.parse(json)) }));

const vectors = {
  description:
    'MCP tool results with DCP receipts (integrations/anthropic-mcp and sdks/python). In each series, the receipt of a call is result._meta["org.dcp-ai/receipt"]: a full bundle, or a delta over the receipt of the call before it. Every receipt, put together, verifies as a V2 signed bundle at verification_time; "hybrid" says whether its bundle signature has the ML-DSA-65 part.',
  verification_time: new Date(Date.now() + 1000).toISOString(),
  evidence,
  series: [await typescript(), python()],
};
const file = new URL('mcp_receipt_vectors.json', import.meta.url);
writeFileSync(file, `${JSON.stringify(vectors, null, 1)}\n`);
console.log(file.pathname);
