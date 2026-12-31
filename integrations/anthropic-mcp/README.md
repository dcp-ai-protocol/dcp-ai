# DCP-AI ↔ Model Context Protocol (MCP) Bridge

Signed DCP receipts for MCP tool calls, plus DCP tools and resources for MCP servers.

## Installation

**Published on npm (26/10/2026).** `@dcp-ai/anthropic-mcp` 2.1.0 depends on `@dcp-ai/sdk` `^2.2.0`. The features described below are available from npm.

**`@dcp-ai/anthropic-mcp` 2.2.0.** Published on npm on 31/12/2026 ([published versions](../../docs/README.md#published-versions)). Compared with 2.1.0:

- **Receipts keep having no expiry with `@dcp-ai/sdk` 2.6.0.** From 2.6.0 on, the SDK gives a session a default expiry, and this version asks for none. 2.1.0 does not, so with that SDK, which npm installs with it, its receipts stop verifying after 15 minutes to 24 hours, according to the tier. Update this package before, or together with, the SDK.
- **Behaviour change: a policy of your own needs its hash.** With your own `decide`, `withDcpReceipt` throws if you do not pass `appliedPolicyHash`. 2.1.0 signed the hash of the default policy, which had not decided the call.
- **Packaging.** The package includes `LICENSE`.

**Not published yet (31/12/2026).** Five things on this page are only in the source on `main`: [short receipts](#short-receipts), the outcome `failed` of a tool that returns an error result, the evidence without `resultType`, the hash of a result as the JSON that travels, and the support of the MCP SDK 2.x (`@modelcontextprotocol/server`) and of tools without an input schema.

Signed receipts (`withDcpReceipt`, `createReceiptIdentity`, `verifyDcpReceipt`) are included. The examples also require `@modelcontextprotocol/sdk` and `zod`; install those separately.

```bash
npm install @dcp-ai/anthropic-mcp@^2.2.0
```

See the [npm release inventory](../../docs/NPM_RELEASES.md) for all package versions.

For development against a source checkout, build and install the local package instead:

```bash
git clone https://github.com/dcp-ai-protocol/dcp-ai.git
cd dcp-ai/integrations/anthropic-mcp
npm ci && npm run build
# then, in your project:
npm install /path/to/dcp-ai/integrations/anthropic-mcp
```

## Signed receipts per tool call

`withDcpReceipt` wraps any MCP tool handler so that every call comes back with a receipt: a
signed declaration, made with the server's keys, of which tool was called, under which intent and
policy decision, and the hashes of what went in and out. It shows that the holder of those keys
declared this; it does not prove by itself who holds them (see [What verification proves](#what-verification-proves-and-what-it-does-not))
or that the tool did what its result says. A receipt is an ordinary **DCP v2.0 signed bundle**: the agent's Responsible Principal Record (DCP-01) and Agent
Passport, an Intent (DCP-02) composite-signed with Ed25519 + ML-DSA-65 *before* the tool runs, the
Policy Decision, and one audit entry (DCP-03) with the SHA-256 of the arguments and of the result.
Nothing new on the wire: any DCP verifier checks it offline.

```typescript
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { withDcpReceipt, createReceiptIdentity, verifyDcpReceipt } from '@dcp-ai/anthropic-mcp';

// One identity per session: new keys and session nonce, signed RPR and passport.
// Production deployments pass their own signed RPR and passport instead.
const identity = await createReceiptIdentity({ legalName: 'Example Operator', jurisdiction: 'CL' });

const server = new McpServer({ name: 'weather', version: '1.0.0' });
server.registerTool(
  'get_weather',
  { description: 'Weather for a city', inputSchema: { city: z.string() } },
  withDcpReceipt('get_weather', async ({ city }) => ({ content: [{ type: 'text', text: `Sunny in ${city}` }] }), { identity }),
);
```

Every result now carries `_meta.dcp_receipt`. The caller, or anyone later, verifies it and checks
that it is the receipt of *this* call:

```typescript
// Fragment: `client` is an MCP client connected to the server above
const result = await client.callTool({ name: 'get_weather', arguments: { city: 'Santiago' } });
const { _meta, ...seen } = result;
const check = await verifyDcpReceipt(_meta.dcp_receipt, { tool: 'get_weather', arguments: { city: 'Santiago' }, result: seen });
check.verified; // false if the bundle, the tool name or the hash of { arguments, result } does not match
```

What happens on each call:

| Policy decision | Tool runs | Returned | Audit entry |
|---|---|---|---|
| `approve` | yes | the handler's result + `_meta.dcp_receipt` | `outcome: "completed"`, or `"failed"` if the result has `isError: true`; `result_ref` = hash of the result |
| `escalate` | no | `{ content, isError: true, _meta }` | `outcome: "escalated"`, `policy_decision: "escalated"`, `result_ref: null` |
| `block` | no | `{ content, isError: true, _meta }` | `outcome: "blocked"`, `policy_decision: "blocked"`, `result_ref: null` |
| handler throws | yes | `{ content, isError: true, _meta }` | `outcome: "failed"`, `result_ref` = hash of that error result |

A refusal is evidence too: the receipt of a blocked call shows the intent the agent declared and
the decision that stopped it.

### Classification and policy

By default every call is a low-impact `api_call` on channel `api` with `data_classes: ["none"]`,
which the default policy approves (risk 200). Tell the wrapper what a tool really does, and
decide yourself when the defaults do not fit:

```typescript
// Fragment: payInvoice is your tool handler, identity as above
withDcpReceipt('pay_invoice', payInvoice, {
  identity,
  classify: (tool, args) => ({
    action_type: 'initiate_payment',
    channel: 'payments',
    estimated_impact: 'high',
    data_classes: ['financial_data'],
  }),
  // Default policy: risk = impact (low 200 / medium 500 / high 900) + 150 per sensitive data class, capped at 1000;
  // approve < 500, escalate < 800, block >= 800. Replace it with your own:
  decide: (intent) => ({ decision: 'escalate', risk_score: 900, reasons: ['payments need a human'] }),
  appliedPolicyHash: 'sha256:…', // hash of the policy that `decide` applies
});
```

The `'sha256:…'` above is a placeholder: pass the real `sha256:` and 64 hex characters of your policy. With your own
`decide`, `appliedPolicyHash` is required: without it, the receipt would name the default policy, which did not decide.
Without `decide`, the default policy decides, whatever hash you pass.

The intent's `security_tier` (and the decision's `resolved_tier`) is the SDK's tier for the intent
(DCP-AI v2.0 §14.2), never below what the risk score implies (200 standard, 500 elevated, 800
maximum), so the default call is `standard`. `appliedPolicyHash` must be `sha256:<64 hex>` and
`createReceiptIdentity` only accepts the passport schema's capabilities (`browse`, `api_call`,
`email`, `calendar`, `payments`, `crm`, `file_write`, `code_exec`); both are refused up front
because the reference verifier validates the schemas.

### Evidence hashes

`evidence.evidence_hash` is `sha256:` over the JSON text of `{ arguments, result }` with keys sorted
at every depth (`stableJson`), and `evidence.result_ref` the same over the result alone when the tool
ran. `arguments` are the arguments as received, copied before the handler runs, so a handler that
rewrites its input cannot change what the receipt attests. `result` is exactly what the wrapper
returns minus `_meta` and `resultType` (`resultSeen(result)`): the receipt travels in `_meta`, a handler's own
`_meta` is transport metadata, not evidence, and `resultType` is what MCP 2026-07-28 servers add to every result. A handler that returns a bare value gets it wrapped as
`{ content: [{ type: "text", text }] }`, and that wrapper is what is hashed. The arguments and
the result are hashed as the JSON that travels, so a `Date` is its ISO string and functions are dropped, and a result with
no `content` goes out, and is hashed, with `content: []`, which MCP requires. A tool without an input schema
has `{}` as its arguments. The id of the MCP request (`extra.requestId`, or `ctx.mcpReq.id` in the MCP SDK 2.x) is recorded
as `evidence.request_id`, and `verifyDcpReceipt(receipt, { requestId })` checks it.

Unlike the canonicalization profile, `stableJson` keeps any JSON number, so arguments and results
with decimals hash fine. It sorts keys with JavaScript's `sort()`; an object whose keys are integer
strings (`{ "10": 1, "9": 2 }`) is ordered the way every JavaScript engine orders it. `stable_json` in the Python SDK
writes the same bytes; for another language, `evidence` in
[mcp_receipt_vectors.json](../../tests/interop/v2/mcp_receipt_vectors.json) has cases to check yours against.

### Short receipts

**Not published yet: in the source on `main`.** A whole receipt is about 33 KB, most of it the ML-DSA-65 keys and
signatures of records that do not change from call to call. A client that keeps the last receipt of a tool can ask for
only what that one lacks:

```typescript
// Fragment: `client` as above; `trustedKeys`, the keys of this server that you already trust
import { receiptFrom, receiptRequest, verifyDcpReceipt } from '@dcp-ai/anthropic-mcp';

let held; // the last receipt of this tool
async function getWeather(args) {
  const { _meta, ...result } = await client.callTool({ name: 'get_weather', arguments: args, _meta: receiptRequest(held) });
  const got = receiptFrom(_meta, held); // throws if it does not follow the one held
  const check = await verifyDcpReceipt(got.receipt, { tool: 'get_weather', arguments: args, result, trustedKeys });
  if (!check.verified || !check.anchored) throw new Error(check.errors.join('; '));
  held = got;
  return result;
}
```

`got.receipt` is again an ordinary signed bundle, now with one audit entry per call, in a chain: store it or hand it on.
A DCP V2 verifier checks it as it is if its policy accepts an Ed25519 signature alone, as `DEFAULT_VERIFIER_POLICY` does
at this tier; for one that requires both signatures, ask for them (see *Signatures* below) before you hand it on. The
entry of this call is the last one, and `verifyDcpReceipt` compares that one.

The server gives short receipts only with the option `shortReceipts: true`, and only to a client that asks; any other gets
the whole receipt in `_meta.dcp_receipt`. A result with a short receipt has no `_meta.dcp_receipt`, so leave the option
off in a server that keeps the receipts it returns. The server can announce them as an MCP extension:

```typescript
// Fragment: the server above, now giving short receipts and announcing the extension
import { DCP_RECEIPT_KEY } from '@dcp-ai/anthropic-mcp'; // 'org.dcp-ai/receipt'
const server = new McpServer({ name: 'weather', version: '1.0.0' }, { capabilities: { extensions: { [DCP_RECEIPT_KEY]: {} } } });
const getWeather = withDcpReceipt('get_weather', handler, { identity, shortReceipts: true });
```

Measured over 100 calls to a tool of the `standard` tier (Node.js 22, Apple M5 Pro):

| | Whole receipts | Short receipts |
|---|---|---|
| An ordinary call | 33 KB | 2.2 KB |
| The first call, and every tenth | 33 KB | 33 KB, 6.7 KB |
| The 100 calls | 3.3 MB | 0.3 MB |
| Time to issue one (median) | 26 ms | 1.5 ms |
| Time to verify one (median) | 19 ms | 17 ms |

What to know before you use them:

- **Signatures.** The first receipt and every tenth call (every fiftieth in the `routine` tier) are signed with Ed25519
  and ML-DSA-65; the ones between, with Ed25519 alone. The next signature with both covers every earlier call.
  `receiptRequest(held, { hybrid: true })` asks for both: use it on the last call, and on every one if your policy
  requires them (`hybrid_required`).
- **One intent for several calls.** The calls of a series share the intent and the policy decision signed at the first
  one, because they declare the same intent and get the same verdict. When either changes, and after 100 calls, the
  server starts another series with a whole receipt. The `elevated` and `maximum` tiers, and an agent with
  `riskTier: 'high'`, always get a whole receipt: verifiers ask them for both signatures in every call.
- **The cursor is private.** `held.cursor` is not in the receipt. Whoever has it can get, and add to, the calls that
  follow, so hand on `held.receipt` and never `held`.
- **A receipt shows the calls before it.** Whoever gets `held.receipt` sees the time, the outcome and the hashes of every
  earlier call of the series, and can recognize one by hashing the arguments and the result they suppose. To show one call
  alone, make it without `held`.
- **The state is in memory.** The process (in the Python SDK, each `ReceiptIssuer`) keeps the last 1000 receipts that a
  client can continue from, up to about 130 MB. When that one is gone, after a restart or on another process behind a load balancer, the client gets a whole
  receipt; so does a call whose request id and tool name pass 256 characters, or whose intent and verdict pass about
  3,800.

On the wire, in the [presentations](../../spec/DCP-AI-v2.0.md#146-bundle-presentation-modes) `full` and `incremental` of
the specification:

```
request  _meta["org.dcp-ai/receipt"] = { cursor?, hybrid? }
result   _meta["org.dcp-ai/receipt"] = { mode: "full", bundle, nextCursor? }
                                     | { mode: "incremental", base_bundle_hash, nextCursor?,
                                         delta: { new_audit_entries, updated_manifest, signature } }
```

The Python SDK issues and verifies the same receipts:
[Receipts for MCP tool calls](../../sdks/python/README.md#receipts-for-mcp-tool-calls).

### What verification proves, and what it does not

A receipt verifies with the keys its own passport and RPR list, like every DCP bundle: a `verified`
result alone proves the receipt is self-consistent and untampered, not who those keys belong to. To
make it an identity check, pass `trustedKeys` (the keys you already trust for the agent and its
principal, from a registry or a pinned passport and RPR) together with `expectedAgentId` and
`expectedHumanId`: every signature the SDK verifies in the receipt must then be made with one of
those keys, resolved exactly as the SDK resolves it (first listed key with the signature's `kid`,
in the key list of that artifact), active and unexpired in your list; the result says
`anchored: true` only when that held. `anchored` is computed apart from the bundle verification, so it can be
`true` while `verified` is `false`: accept a receipt only when both are `true`. A verifier that trusts a registry of passports can anchor every receipt
an agent produces without re-reading the passport itself.

Limits to know about:

- A receipt is bound to one call by the `audit_id` of its last audit entry, and to the MCP request by
  `request_id` when the server provides one; the `intent_id` is the same in a series of short receipts. Session windows and modes are those the SDK verifier
  checks under the `policy` you pass (`DEFAULT_VERIFIER_POLICY` otherwise); `verifyDcpReceipt` adds
  no time window or deduplication of its own, so a verifier that must detect a replayed receipt keeps its
  own set of the `audit_id`s it has seen.
- A receipt in `_meta.dcp_receipt` is self-contained (one audit entry, `prev_hash: "GENESIS"`);
  [short receipts](#short-receipts) put the calls to a tool in one bundle.
- `createReceiptIdentity` signs the RPR and the passport with the same key pair (the principal and
  the agent are one), which is right for tests and first runs only.

## DCP tools and resources

The bridge also exposes DCP operations as MCP tools and resources, so an MCP-compatible model can:

- **Verify DCP bundles** — run the SDK's V2 verifier (`verifySignedBundleV2`) on a signed bundle or receipt.
- **Create DCP identities** — provision new Responsible Principal Records and Agent Passports.
- **Declare intents** — submit intents for policy evaluation with automatic risk tier computation.
- **Check agent status** — a placeholder: `dcp_check_agent` returns `status: "check_pending"` and fetches or verifies nothing.
- **Lifecycle management (DCP-05)** — commission, report vitality, and decommission agents.
- **Succession (DCP-06)** — create digital testaments with successor preferences.
- **Disputes (DCP-07)** — file disputes between agents with evidence hashes.
- **Rights (DCP-08)** — declare agent rights within a jurisdiction.
- **Delegation (DCP-09)** — create human→agent delegation mandates.

## Supported DCP Specifications

DCP-01 through DCP-09, partially: signed receipts and bundle verification, and drafts in the shapes of the other
specifications. It does not implement them in full.

## MCP Tools

| Tool | Description |
|---|---|
| `dcp_verify_bundle` | Verify a signed DCP v2.0 bundle or receipt with the SDK's V2 verifier |
| `dcp_create_identity` | Create a new DCP digital identity (RPR + Passport) |
| `dcp_declare_intent` | Declare an intent for policy evaluation |
| `dcp_check_agent` | Placeholder: returns `check_pending` without fetching or verifying anything |
| `dcp_commission_agent` | Commission an agent (DCP-05) |
| `dcp_report_vitality` | Report agent vitality metrics (DCP-05) |
| `dcp_decommission_agent` | Decommission an agent (DCP-05) |
| `dcp_create_testament` | Create a digital testament (DCP-06) |
| `dcp_file_dispute` | File a dispute between agents (DCP-07) |
| `dcp_declare_rights` | Declare agent rights (DCP-08) |
| `dcp_create_mandate` | Create a delegation mandate (DCP-09) |

## MCP Resources

| URI | Description |
|---|---|
| `dcp://protocol/version` | Current DCP protocol version and capabilities |
| `dcp://protocol/algorithms` | Supported cryptographic algorithms |
| `dcp://protocol/tiers` | Security tier definitions and requirements |
| `dcp://protocol/lifecycle-states` | Agent lifecycle state definitions (DCP-05) |

## Usage

### Registering with an MCP Server

`DCP_MCP_TOOLS` are tool descriptors (`name`, `description`, `inputSchema` as JSON Schema) and `DCP_MCP_RESOURCES` resource descriptors (`uri`, `name`, `description`, `mimeType`); the package does not provide the resources' contents. A sketch with the MCP TypeScript SDK's low-level `Server`, which takes JSON Schema tool descriptors as they are (not run here: it needs the MCP SDK):

```javascript
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListResourcesRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { DCP_MCP_TOOLS, DCP_MCP_RESOURCES, handleDcpToolCall } from '@dcp-ai/anthropic-mcp';

const server = new Server({ name: 'dcp', version: '1.0.0' }, { capabilities: { tools: {}, resources: {} } });

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: DCP_MCP_TOOLS }));
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const result = await handleDcpToolCall(request.params.name, request.params.arguments ?? {});
  return { content: [{ type: 'text', text: JSON.stringify(result) }] };
});
server.setRequestHandler(ListResourcesRequestSchema, async () => ({ resources: DCP_MCP_RESOURCES }));
// Serving a resource's contents (resources/read) is up to your server.
```

### Tool Call Examples

```javascript
import { handleDcpToolCall } from '@dcp-ai/anthropic-mcp';

// Fragment: myBundle is a signed bundle or receipt you hold
// Verify a bundle or a receipt
const result = await handleDcpToolCall('dcp_verify_bundle', {
  bundle_json: JSON.stringify(myBundle),
}); // { verified, errors, warnings, details, timestamp }

// Declare an intent
const intent = await handleDcpToolCall('dcp_declare_intent', {
  agent_id: 'agent:my-agent',
  action_type: 'api_call',
  description: 'Fetch weather data from external API',
  risk_score: 150,
});
```

## Notes

- `dcp_verify_bundle` runs `verifySignedBundleV2` of `@dcp-ai/sdk` under `DEFAULT_VERIFIER_POLICY` (hashes, manifest, composite signature, session binding, the SHA-256 audit chain). It does not validate the JSON Schemas (the reference verifier `lib/verify.js` does) and `@dcp-ai/sdk` 2.2.0 does not check the secondary SHA3-256 fields of V2-11 (2.2.1 and later check those present, once your lockfile resolves it), and a `verified` result is not admission or authorization.
- Apart from `dcp_verify_bundle` and the receipts, the tool handlers return drafts: identifiers and fields to sign, never keys or signatures (`next_step` says what is missing).
- `dcp_create_identity` returns identifiers only — key generation and signing are separate steps.
- Risk tier is computed automatically from the risk score: routine (<200), standard (200-499), elevated (500-799), maximum (800+).
