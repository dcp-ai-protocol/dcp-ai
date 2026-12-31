// A LangChain.js agent whose tools leave a signed DCP receipt for every call.
import { writeFileSync } from 'node:fs';
import { createAgent, tool } from 'langchain';
import { z } from 'zod';
import { createReceiptIdentity, verifyDcpReceipt, withDcpReceipt } from '@dcp-ai/anthropic-mcp';

// New keys on every run. A real agent keeps its own: see the README.
const identity = await createReceiptIdentity({ legalName: 'Example Operator', jurisdiction: 'ES' });
const calls = [];

// withDcpReceipt signs the intent and applies the policy before `run`, and signs the receipt after it.
function receiptTool(name, run, fields) {
  const signed = withDcpReceipt(name, run, { identity });
  return tool(
    async (args) => {
      const { _meta, ...result } = await signed(args);
      calls.push({ tool: name, arguments: args, result, receipt: _meta.dcp_receipt });
      return result.content[0].text;
    },
    { name, ...fields },
  );
}

const getWeather = receiptTool('get_weather', ({ city }) => `Sunny in ${city}`, {
  description: 'Weather in a city (sample data)',
  schema: z.object({ city: z.string() }),
});

if (process.env.OPENAI_API_KEY) {
  const agent = createAgent({ model: 'openai:gpt-4o-mini', tools: [getWeather] });
  const { messages } = await agent.invoke({
    messages: [{ role: 'user', content: 'What is the weather in Madrid?' }],
  });
  console.log(messages.at(-1).content);
} else {
  console.log('OPENAI_API_KEY is not set: calling the tool directly, without a model.');
  console.log(await getWeather.invoke({ city: 'Madrid' }));
}

for (const { receipt, ...call } of calls) {
  const { verified, errors } = await verifyDcpReceipt(receipt, call);
  console.log(
    `${verified ? '✓' : '✗'} receipt of ${call.tool}: ${receipt.bundle.audit_entries[0].outcome}`,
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
