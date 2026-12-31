// OpenAI function calling whose functions leave a signed DCP receipt for every call.
import { writeFileSync } from 'node:fs';
import OpenAI from 'openai';
import { createReceiptIdentity, verifyDcpReceipt, withDcpReceipt } from '@dcp-ai/anthropic-mcp';

// New keys on every run. A real agent keeps its own: see the README.
const identity = await createReceiptIdentity({ legalName: 'Example Operator', jurisdiction: 'ES' });
const calls = [];

// withDcpReceipt signs the intent and applies the policy before the function runs, and signs the receipt after it.
const functions = {
  get_weather: withDcpReceipt('get_weather', ({ city }) => `Sunny in ${city}`, { identity }),
};
const tools = [
  {
    type: 'function',
    function: {
      name: 'get_weather',
      description: 'Weather in a city (sample data)',
      parameters: {
        type: 'object',
        properties: { city: { type: 'string' } },
        required: ['city'],
        additionalProperties: false,
      },
    },
  },
];

async function call(name, args) {
  if (!Object.hasOwn(functions, name)) return `Unknown function: ${name}`;
  const { _meta, ...result } = await functions[name](args);
  calls.push({ tool: name, arguments: args, result, receipt: _meta.dcp_receipt });
  return result.content[0].text;
}

if (process.env.OPENAI_API_KEY) {
  const openai = new OpenAI();
  const messages = [{ role: 'user', content: 'What is the weather in Madrid?' }];
  const ask = async () =>
    (await openai.chat.completions.create({ model: 'gpt-4o-mini', messages, tools })).choices[0]
      .message;
  let reply = await ask();
  // At most five rounds of calls, so a model that keeps calling cannot loop for ever.
  for (let round = 0; reply.tool_calls && round < 5; round++) {
    messages.push(reply);
    for (const { id, function: f } of reply.tool_calls) {
      messages.push({
        role: 'tool',
        tool_call_id: id,
        content: await call(f.name, JSON.parse(f.arguments)),
      });
    }
    reply = await ask();
  }
  console.log(reply.content);
} else {
  console.log('OPENAI_API_KEY is not set: calling the function directly, without a model.');
  console.log(await call('get_weather', { city: 'Madrid' }));
}

for (const { receipt, ...made } of calls) {
  const { verified, errors } = await verifyDcpReceipt(receipt, made);
  console.log(
    `${verified ? '✓' : '✗'} receipt of ${made.tool}: ${receipt.bundle.audit_entries[0].outcome}`,
    ...errors,
  );
  if (!verified) process.exitCode = 1;
}
writeFileSync(
  'receipts.json',
  JSON.stringify(
    calls.map((c) => c.receipt),
    null,
    2,
  ) + '\n',
);
console.log(`${calls.length} receipt(s) in receipts.json`);
