<sub>[English](../../../../integrations/anthropic-mcp/README.md) · **中文** · [Español](../../../es/integrations/anthropic-mcp/README.md) · [日本語](../../../ja/integrations/anthropic-mcp/README.md) · [Português](../../../pt-BR/integrations/anthropic-mcp/README.md)</sub>

<a id="dcp-ai--model-context-protocol-mcp-bridge"></a>
<a id="dcp-ai-model-context-protocol-mcp-bridge"></a>

# DCP-AI ↔ Model Context Protocol（MCP）桥接

> 本文是[英文版](../../../../integrations/anthropic-mcp/README.md)的参考译文，更新于 31/12/2026。如有出入，以英文版为准。标识符、命令和代码块保持原文，不作翻译。

为 MCP 工具调用提供已签名的 DCP 回执，并为 MCP 服务器提供 DCP 工具和资源。

<a id="installation"></a>

## 安装

**已发布到 npm（2026 年 10 月 26 日）。** `@dcp-ai/anthropic-mcp` 2.1.0 依赖 `@dcp-ai/sdk` `^2.2.0`。以下描述的功能已可从 npm 获取。

**`@dcp-ai/anthropic-mcp` 2.2.0。** 已于 31/12/2026 在 npm 上发布（[已发布版本](../../../../docs/README.md#published-versions)）。与 2.1.0 相比：

- **使用 `@dcp-ai/sdk` 2.6.0 时，回执仍不会过期。** 从 2.6.0 起，SDK 会给会话设置默认期限，而此版本指定不过期。2.1.0 没有这样指定，因此与 npm 随之安装的该 SDK 一起使用时，其回执会在 15 分钟到 24 小时后（取决于等级）不再通过验证。请先于 SDK 或与 SDK 一起更新此软件包。
- **行为变更：使用自己的策略时需要其哈希。** 使用你自己的 `decide` 时，如果不传入 `appliedPolicyHash`，`withDcpReceipt` 会抛出错误。2.1.0 签署的是默认策略的哈希，而该调用并不是由它决定的。
- **打包。** 软件包包含 `LICENSE`。

**尚未发布（2026 年 12 月 31 日）。** 本页中有五项内容仅存在于 `main` 的源代码中：[短回执](#short-receipts)、返回错误结果的工具得到的 `failed` 结局、不含 `resultType` 的证据、按传输的 JSON 计算的结果哈希，以及对 MCP SDK 2.x（`@modelcontextprotocol/server`）和没有输入 schema 的工具的支持。

包含签名收据（`withDcpReceipt`、`createReceiptIdentity`、`verifyDcpReceipt`）。示例还需要 `@modelcontextprotocol/sdk` 和 `zod`，请另行安装。

```bash
npm install @dcp-ai/anthropic-mcp@^2.2.0
```

所有软件包版本见 [npm 发布清单](../../../../docs/NPM_RELEASES.md)。

如需使用检出源码进行开发，请构建并安装本地软件包：

```bash
git clone https://github.com/dcp-ai-protocol/dcp-ai.git
cd dcp-ai/integrations/anthropic-mcp
npm ci && npm run build
# then, in your project:
npm install /path/to/dcp-ai/integrations/anthropic-mcp
```

<a id="signed-receipts-per-tool-call"></a>

## 每次工具调用的已签名回执

`withDcpReceipt` 包装任意 MCP 工具处理器，使每次调用都附带一张回执返回：这是用服务器的密钥做出的
已签名声明，说明调用了哪个工具、在哪个意图和
策略决定之下，以及输入和输出内容的哈希。它表明这些密钥的持有者
做出了这一声明；它本身并不能证明谁持有这些密钥（见[验证能证明什么](#what-verification-proves-and-what-it-does-not)），
也不能证明工具确实做了其结果所说的事。回执是普通的 **DCP v2.0 已签名 bundle**：代理的 Responsible Principal Record（DCP-01）和 Agent
Passport、在工具运行*之前*以 Ed25519 + ML-DSA-65 复合签名的 Intent（DCP-02）、
Policy Decision，以及一个带有参数和结果 SHA-256 的审计条目（DCP-03）。
线路上没有任何新东西：任何 DCP 验证器都可以离线检查它。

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

现在每个结果都带有 `_meta.dcp_receipt`。调用方或之后的任何人都可以验证它，并检查
它是*这次*调用的回执：

```typescript
// Fragment: `client` is an MCP client connected to the server above
const result = await client.callTool({ name: 'get_weather', arguments: { city: 'Santiago' } });
const { _meta, ...seen } = result;
const check = await verifyDcpReceipt(_meta.dcp_receipt, { tool: 'get_weather', arguments: { city: 'Santiago' }, result: seen });
check.verified; // false if the bundle, the tool name or the hash of { arguments, result } does not match
```

每次调用时会发生什么：

| 策略决定 | 工具是否运行 | 返回内容 | 审计条目 |
|---|---|---|---|
| `approve` | 是 | 处理器的结果 + `_meta.dcp_receipt` | `outcome: "completed"`，若结果带有 `isError: true` 则为 `"failed"`；`result_ref` = 结果的哈希 |
| `escalate` | 否 | `{ content, isError: true, _meta }` | `outcome: "escalated"`，`policy_decision: "escalated"`，`result_ref: null` |
| `block` | 否 | `{ content, isError: true, _meta }` | `outcome: "blocked"`，`policy_decision: "blocked"`，`result_ref: null` |
| 处理器抛出异常 | 是 | `{ content, isError: true, _meta }` | `outcome: "failed"`，`result_ref` = 该错误结果的哈希 |

拒绝也是证据：被阻止调用的回执会显示代理声明的意图以及
阻止它的决定。

<a id="classification-and-policy"></a>

### 分类和策略

默认情况下，每次调用都是通道 `api` 上带 `data_classes: ["none"]` 的低影响 `api_call`，
默认策略会批准它（风险 200）。请告诉包装器某个工具真正做什么，并在
默认值不合适时自行决定：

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

上面的 `'sha256:…'` 是占位符：请传入你的策略真实的 `sha256:` 和 64 个十六进制字符。使用你自己的
`decide` 时，`appliedPolicyHash` 是必填项：否则回执会指明默认策略，而做出决定的并不是它。
不传入 `decide` 时，无论传入什么哈希，都由默认策略做出决定。

意图的 `security_tier`（以及决定的 `resolved_tier`）是 SDK 为该意图给出的等级
（DCP-AI v2.0 §14.2），绝不低于风险评分所对应的等级（200 为 standard，500 为 elevated，800 为
maximum），因此默认调用是 `standard`。`appliedPolicyHash` 必须是 `sha256:<64 hex>`，
`createReceiptIdentity` 只接受护照 schema 中的能力（`browse`、`api_call`、
`email`、`calendar`、`payments`、`crm`、`file_write`、`code_exec`）；两者都会被预先拒绝，
因为参考验证器会校验 schema。

<a id="evidence-hashes"></a>

### 证据哈希

`evidence.evidence_hash` 是对 `{ arguments, result }` 的 JSON 文本（在每一层都对键排序，`stableJson`）计算的 `sha256:`，
`evidence.result_ref` 则是在工具运行后只对结果计算的同类哈希。`arguments` 是收到时的参数，在处理器运行之前复制，
因此改写其输入的处理器无法改变回执所证明的内容。`result` 恰好是包装器返回的内容去掉 `_meta` 和 `resultType`（`resultSeen(result)`）：
回执通过 `_meta` 传递，处理器自己的 `_meta` 是传输元数据，而不是证据，`resultType` 则是 MCP 2026-07-28 服务器给每个结果添加的内容。返回裸值的处理器会被包装为
`{ content: [{ type: "text", text }] }`，被哈希的就是这个包装。参数和结果都按传输的
JSON 计算哈希，因此 `Date` 就是其 ISO 字符串，函数会被丢弃；没有 `content` 的结果会带上 MCP 要求的 `content: []`
发出，并以此形式计算哈希。没有输入 schema 的工具，其参数为 `{}`。
MCP 请求的 id（`extra.requestId`，在 MCP SDK 2.x 中为 `ctx.mcpReq.id`）会被记录
为 `evidence.request_id`，`verifyDcpReceipt(receipt, { requestId })` 会检查它。

与规范化配置文件不同，`stableJson` 保留任何 JSON 数字，因此带小数的参数和结果
也能正常哈希。它用 JavaScript 的 `sort()` 对键排序；键为整数字符串的对象
（`{ "10": 1, "9": 2 }`）在任何 JavaScript 引擎中的顺序都相同。Python SDK 的 `stable_json` 写出相同的字节；对于其他语言，
[mcp_receipt_vectors.json](../../../../tests/interop/v2/mcp_receipt_vectors.json) 的 `evidence` 中有可供核对的用例。

<a id="short-receipts"></a>

### 短回执

**尚未发布：在 `main` 的源代码中。** 一张完整回执约 33 KB，其中大部分是各记录的 ML-DSA-65 密钥和签名，而这些记录在各次调用之间并不变化。
保存着某个工具最后一张回执的客户端，可以只请求那张回执所缺少的内容：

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

`got.receipt` 仍是一个普通的已签名 bundle，每次调用对应一个审计条目，并依次链接：可以保存或转交。如果 DCP V2 验证器的策略接受单独的
Ed25519 签名，它就能照原样检查这个 bundle，`DEFAULT_VERIFIER_POLICY` 在这个等级上就是如此；如果要转交给要求两种签名的验证器，请先请求两种签名
（见下文“签名”）。本次调用的条目是最后一个，`verifyDcpReceipt` 核对的就是它。

只有启用选项 `shortReceipts: true` 时，服务器才会提供短回执，并且只提供给提出请求的客户端；其他客户端会在 `_meta.dcp_receipt` 中得到完整回执。
带有短回执的结果没有 `_meta.dcp_receipt`，因此，如果服务器要保存它返回的回执，请不要启用该选项。服务器可以将短回执声明为 MCP 扩展：

```typescript
// Fragment: the server above, now giving short receipts and announcing the extension
import { DCP_RECEIPT_KEY } from '@dcp-ai/anthropic-mcp'; // 'org.dcp-ai/receipt'
const server = new McpServer({ name: 'weather', version: '1.0.0' }, { capabilities: { extensions: { [DCP_RECEIPT_KEY]: {} } } });
const getWeather = withDcpReceipt('get_weather', handler, { identity, shortReceipts: true });
```

对一个 `standard` 等级的工具调用 100 次的测量结果（Node.js 22，Apple M5 Pro）：

| | 完整回执 | 短回执 |
|---|---|---|
| 普通调用 | 33 KB | 2.2 KB |
| 第一次调用、每第十次调用 | 33 KB | 33 KB、6.7 KB |
| 全部 100 次调用 | 3.3 MB | 0.3 MB |
| 签发一张的时间（中位数） | 26 ms | 1.5 ms |
| 验证一张的时间（中位数） | 19 ms | 17 ms |

使用前需要了解：

- **签名。** 第一张回执和每第十次调用（在 `routine` 等级中为每第五十次）使用 Ed25519 和 ML-DSA-65 签名；其间的只用 Ed25519 签名。
  下一个同时使用两种算法的签名会覆盖之前的所有调用。`receiptRequest(held, { hybrid: true })` 会请求两种签名：请在最后一次调用时使用；
  如果你的策略要求两种签名（`hybrid_required`），则每次调用都要使用。
- **多次调用共用一个意图。** 同一系列的调用声明相同的意图并得到相同的裁决，因此共用第一次调用时签名的意图和策略决定。
  其中任何一项改变时，以及在 100 次调用之后，服务器会以一张完整回执开始新的系列。`elevated` 和 `maximum` 等级，以及
  `riskTier: 'high'` 的智能体，始终得到完整回执：验证器要求它们的每次调用都有两种签名。
- **游标是私有的。** `held.cursor` 不在回执中。持有它的人可以获取后续的调用，也可以添加调用，因此请转交 `held.receipt`，切勿转交 `held`。
- **回执会显示之前的调用。** 得到 `held.receipt` 的人能看到该系列中之前每次调用的时间、结局和哈希，并且可以对猜测的参数和结果计算哈希，从而认出
  某次调用。如果只想展示一次调用，请在调用时不带 `held`。
- **状态保存在内存中。** 进程（在 Python SDK 中为每个 `ReceiptIssuer`）保留客户端可以从中继续的最近 1000 张回执，最多约 130 MB。当那张回执已不在、重启之后，或在负载均衡器后面的
  另一个进程上，客户端会得到一张完整回执；请求 id 与工具名合计超过 256 个字符，或者意图与裁决超过约 3800 个字符的调用也是如此。

传输格式使用规范中的 `full` 和 `incremental` [呈现模式](../../../../spec/DCP-AI-v2.0.md#146-bundle-presentation-modes)：

```
request  _meta["org.dcp-ai/receipt"] = { cursor?, hybrid? }
result   _meta["org.dcp-ai/receipt"] = { mode: "full", bundle, nextCursor? }
                                     | { mode: "incremental", base_bundle_hash, nextCursor?,
                                         delta: { new_audit_entries, updated_manifest, signature } }
```

Python SDK 签发并验证同样的回执：
[MCP 工具调用的回执](../../sdks/python/README.md#receipts-for-mcp-tool-calls)。

<a id="what-verification-proves-and-what-it-does-not"></a>

### 验证能证明什么，不能证明什么

与所有 DCP bundle 一样，回执用它自己的护照和 RPR 列出的密钥来验证：仅有 `verified` 结果
只能证明回执自洽且未被篡改，并不能证明这些密钥属于谁。要
使其成为身份检查，请传入 `trustedKeys`（你已经为该代理及其
委托人信任的密钥，来自注册表或固定的护照和 RPR），以及 `expectedAgentId` 和
`expectedHumanId`：此时 SDK 在回执中验证的每个签名都必须由
这些密钥之一生成，该密钥的解析方式与 SDK 完全相同（在该工件的密钥列表中，取第一个带有签名 `kid` 的密钥），
并且在你的列表中有效且未过期；只有满足这一点时，结果才会显示 `anchored: true`。`anchored` 与 bundle 验证分开计算，因此在 `verified` 为 `false` 时它也可能是
`true`：只有两者都为 `true` 时才接受回执。信任护照注册表的验证器可以锚定代理生成的每一张回执，
而无需重新读取护照本身。

需要了解的限制：

- 回执通过其最后一个审计条目的 `audit_id` 绑定到一次调用，并在服务器提供时通过
  `request_id` 绑定到 MCP 请求；在同一系列的短回执中，`intent_id` 是相同的。会话时间窗口和模式由 SDK 验证器在你传入的 `policy`（否则为
  `DEFAULT_VERIFIER_POLICY`）下检查；`verifyDcpReceipt` 不会自行添加
  任何时间窗口或去重，因此需要检测重放回执的验证器应自己保存
  已见 `audit_id` 的集合。
- `_meta.dcp_receipt` 中的回执是独立的（一个审计条目，`prev_hash: "GENESIS"`）；
  [短回执](#short-receipts)把对一个工具的多次调用放进同一个 bundle。
- `createReceiptIdentity` 用同一密钥对为 RPR 和护照签名（委托人和
  代理是同一个），这只适用于测试和首次运行。

<a id="dcp-tools-and-resources"></a>

## DCP 工具和资源

该桥接还将 DCP 操作作为 MCP 工具和资源公开，使兼容 MCP 的模型可以：

- **验证 DCP bundle** — 对已签名 bundle 或回执运行 SDK 的 V2 验证器（`verifySignedBundleV2`）。
- **创建 DCP 身份** — 配置新的 Responsible Principal Record 和 Agent Passport。
- **声明意图** — 提交意图以进行策略评估，并自动计算风险等级。
- **检查代理状态** — 占位符：`dcp_check_agent` 返回 `status: "check_pending"`，不获取也不验证任何内容。
- **生命周期管理（DCP-05）** — 启用代理、报告活力、停用代理。
- **继承（DCP-06）** — 创建带继任者偏好的数字遗嘱。
- **争议（DCP-07）** — 提交代理之间附有证据哈希的争议。
- **权利（DCP-08）** — 在某一司法管辖区内声明代理的权利。
- **委托（DCP-09）** — 创建从人到代理的委托授权。

<a id="supported-dcp-specifications"></a>

## 支持的 DCP 规范

DCP-01 至 DCP-09，部分支持：已签名回执和 bundle 验证，以及采用其他规范形式的
草稿。它并未完整实现这些规范。

<a id="mcp-tools"></a>

## MCP 工具

| 工具 | 说明 |
|---|---|
| `dcp_verify_bundle` | 用 SDK 的 V2 验证器验证已签名的 DCP v2.0 bundle 或回执 |
| `dcp_create_identity` | 创建新的 DCP 数字身份（RPR + 护照） |
| `dcp_declare_intent` | 声明意图以进行策略评估 |
| `dcp_check_agent` | 占位符：返回 `check_pending`，不获取也不验证任何内容 |
| `dcp_commission_agent` | 启用代理（DCP-05） |
| `dcp_report_vitality` | 报告代理的活力指标（DCP-05） |
| `dcp_decommission_agent` | 停用代理（DCP-05） |
| `dcp_create_testament` | 创建数字遗嘱（DCP-06） |
| `dcp_file_dispute` | 提交代理之间的争议（DCP-07） |
| `dcp_declare_rights` | 声明代理的权利（DCP-08） |
| `dcp_create_mandate` | 创建委托授权（DCP-09） |

<a id="mcp-resources"></a>

## MCP 资源

| URI | 说明 |
|---|---|
| `dcp://protocol/version` | 当前 DCP 协议版本及其能力 |
| `dcp://protocol/algorithms` | 支持的加密算法 |
| `dcp://protocol/tiers` | 安全等级的定义和要求 |
| `dcp://protocol/lifecycle-states` | 代理生命周期状态的定义（DCP-05） |

<a id="usage"></a>

## 用法

<a id="registering-with-an-mcp-server"></a>

### 在 MCP 服务器中注册

`DCP_MCP_TOOLS` 是工具描述符（`name`、`description`、作为 JSON Schema 的 `inputSchema`），`DCP_MCP_RESOURCES` 是资源描述符（`uri`、`name`、`description`、`mimeType`）；该软件包不提供资源的内容。下面是使用 MCP TypeScript SDK 低层 `Server` 的草图，它原样接受 JSON Schema 工具描述符（此处未运行：需要 MCP SDK）：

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

<a id="tool-call-examples"></a>

### 工具调用示例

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

<a id="notes"></a>

## 说明

- `dcp_verify_bundle` 在 `DEFAULT_VERIFIER_POLICY` 下运行 `@dcp-ai/sdk` 的 `verifySignedBundleV2`（哈希、清单、复合签名、会话绑定、SHA-256 审计链）。它不校验 JSON Schema（参考验证器 `lib/verify.js` 会校验），`@dcp-ai/sdk` 2.2.0 也不检查 V2-11 的二级 SHA3-256 字段（当你的锁定文件解析到 2.2.1 或更高版本时，会检查存在的字段），并且 `verified` 结果既不是准入也不是授权。
- 除 `dcp_verify_bundle` 和回执外，工具处理器返回的都是草稿：需要签名的标识符和字段，绝不包含密钥或签名（`next_step` 说明缺少什么）。
- `dcp_create_identity` 只返回标识符 — 密钥生成和签名是单独的步骤。
- 风险等级根据风险评分自动计算：routine（<200）、standard（200-499）、elevated（500-799）、maximum（800+）。
