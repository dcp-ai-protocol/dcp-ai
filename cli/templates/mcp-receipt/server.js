// An MCP server whose tools return a signed DCP receipt with every result, in `_meta.dcp_receipt`.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { createReceiptIdentity, withDcpReceipt } from '@dcp-ai/anthropic-mcp';

// New keys and a new identity on every start. A real server saves this object once, as a secret, and loads it.
const identity = await createReceiptIdentity({ legalName: 'Example Operator', jurisdiction: 'ES' });
const server = new McpServer({ name: 'dcp-mcp-demo', version: '1.0.0' });

server.registerTool(
  'get_weather',
  { description: 'Weather in a city (sample data)', inputSchema: { city: z.string() } },
  withDcpReceipt(
    'get_weather',
    ({ city }) => ({ content: [{ type: 'text', text: `Sunny in ${city}` }] }),
    { identity },
  ),
);

// The default policy blocks a high-impact call: the tool does not run, and the refusal is signed too.
server.registerTool(
  'delete_account',
  { description: 'Delete an account (never runs here)', inputSchema: { id: z.string() } },
  withDcpReceipt('delete_account', () => ({ content: [{ type: 'text', text: 'deleted' }] }), {
    identity,
    classify: () => ({ estimated_impact: 'high' }),
  }),
);

await server.connect(new StdioServerTransport());
