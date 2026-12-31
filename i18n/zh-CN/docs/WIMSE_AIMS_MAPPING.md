<sub>[English](../../../docs/WIMSE_AIMS_MAPPING.md) · **中文** · [Español](../../es/docs/WIMSE_AIMS_MAPPING.md) · [日本語](../../ja/docs/WIMSE_AIMS_MAPPING.md) · [Português](../../pt-BR/docs/WIMSE_AIMS_MAPPING.md)</sub>

<a id="dcp-receipts-and-the-audit-requirements-of-wimse-aims"></a>

# DCP 回执与 WIMSE AIMS 的审计要求

> 本文是[英文版](../../../docs/WIMSE_AIMS_MAPPING.md)的参考译文，更新于 31/12/2026。如有出入，以英文版为准。标识符、命令和代码块保持原文，不作翻译。

**状态：** 参考信息。本页把于 31/12/2026 阅读的 [`draft-ietf-wimse-aims-01`](https://datatracker.ietf.org/doc/html/draft-ietf-wimse-aims-01)（2026 年 11 月 2 日）与 `main` 上 [`@dcp-ai/anthropic-mcp`](../../../integrations/anthropic-mcp/README.md) 的回执相对应。该草案是 IETF WIMSE 工作组正在进行的工作，可能会改变；章节编号以 01 版为准。工作组未审阅也未认可本页。

AIMS 描述如何用现有标准（WIMSE、SPIFFE、OAuth 2.0、Shared Signals）对 AI 代理进行标识、认证和授权。它在第 11 节要求有审计记录，并列出每条记录必须包含的内容，但没有定义记录的格式。DCP 回执可以作为其中一类记录的格式：一次工具调用。它涵盖清单的一部分，而不是全部。

<a id="what-section-11-asks-for"></a>

## 第 11 节要求什么

| AIMS 第 11 节 | 在 DCP 回执中 | 覆盖程度 |
|---|---|---|
| 经过认证的代理标识符 | 护照、意图和审计条目中的 `agent_id`。它是自由字符串，因此可以是该代理的 WIMSE 标识符，包括 SPIFFE ID。回执由护照中的密钥签名 | 如果验证器固定了它为该代理信任的密钥，则已涵盖。否则，回执只能证明持有其密钥的一方写下了该标识符 |
| 委托主体（如有） | `human_id` 和 Responsible Principal Record：对该代理负责的个人或组织 | 部分涵盖。它不是访问令牌 `sub` 声明中的用户：如果代理代表另一位用户行事，回执中没有字段说明是哪一位 |
| 资源或工具 | 意图中的 `target` 和审计条目中的 `evidence.tool` | 已涵盖 |
| 请求的操作和授权决定 | 意图中的 `action_type`、`data_classes` 和 `estimated_impact`；策略决定中的 `decision`、`risk_score`、`reasons` 和 `applied_policy_hash`。被拒绝的调用同样有回执。只有当你以 `appliedPolicyHash` 传入时，该哈希才标识你自己的策略 | 对服务器所应用的策略已涵盖。不记录 OAuth 授权服务器的决定 |
| 时间戳和关联标识符 | 意图、决定和审计条目中的 `timestamp`；`intent_id`、`audit_id`，以及作为 MCP 请求 ID 的 `evidence.request_id` | 在一个 MCP 连接内已涵盖。没有为跨服务事务的标识符定义字段 |
| 态势评估或风险状态 | `risk_score`、`reasons` 和 `resolved_tier` | 部分涵盖。没有用于态势证据本身（例如硬件证明）的字段 |
| 补救或撤销事件及其原因 | 在回执之外：[撤销服务](../../../services/revocation/README.md)保存每次撤销的记录及其 `reason`。记录带有签名，但紧急撤销除外，它由一个秘密授权 | 部分涵盖。没有针对其他补救措施（例如缩减访问权限）的记录，而且 DCP 既不发送也不接收 Shared Signals 事件 |

该节还要求记录：

- **可检测篡改。** 每份回执都带有 Ed25519 和 ML-DSA-65 签名，并可离线验证：更改任何一条已签名的记录或审计条目都会使验证失败。签名不覆盖附在其旁的描述性字段（例如 `signature` 中的 `created_at`），也不覆盖他人添加到 `bundle` 中的成员：请忽略模式未定义的成员。**移除整份回执不会留下痕迹**，因为每份回执都是独立的 bundle，只含一个审计条目。可选的[短回执](../../../integrations/anthropic-mcp/README.md#short-receipts)把对一个工具的最多 100 次调用链接在同一个 bundle 中：去掉其中间的一次调用会使验证失败，但该系列中较早的回执不会显示之后的调用。其中大多数回执的 bundle 本身仅用 Ed25519 签名：请在你要保存的最后一次调用中用 `hybrid` 请求两种签名。要发现这种情况，请对回执计数，或把它们的哈希记录到仅追加的日志中，例如参考实现的[透明日志](../../../services/transparency-log/README.md)。
- **持久，并按策略保留。** 回执随调用结果一起传递。是否存储以及存储多久，由部署方决定。

它还要求三件单靠回执无法做到的事：

- **重建整个任务**，包括委托的权限和中间调用。每份回执只描述一次调用，或对同一工具的一系列调用，不指向任何其他回执。按 `agent_id`、`evidence.request_id` 和时间把它们联系起来，由部署方负责。
- **关联事件**，跨越代理、工具、服务和模型。
- **不无故拖延地执行撤销**，并且不再使用已失效的缓存决定。回执记录决定，但不会撤回决定。

<a id="what-a-receipt-adds"></a>

## 回执增加了什么

- **由谁负责。** AIMS 标识工作负载和进行委托的用户。Responsible Principal Record 指明对该代理负责的个人或组织，包含其 `legal_name`、`entity_type` 和 `jurisdiction`，并带有签名。与 `agent_id` 一样，只有当验证器固定了签名所用的密钥时，该名称才得到证明。
- **第三方可以验证。** 收到回执的一方无需访问签发它的系统即可核对。
- **后量子签名**，用于必须多年有效的记录。

<a id="what-a-receipt-does-not-do"></a>

## 回执不做什么

- 它不向工具认证代理，也不能代替 WIMSE 凭证或访问令牌（第 9 节和第 10 节）。
- `approve` 决定不是授权许可，在代理自己的界面中得到答复的 `escalate` 决定也不是。AIMS 把该决定留给授权服务器（第 10.8 节）。
- 它不能证明工具做了其结果所说的事情。
- 它不是匿名的。参数和结果以哈希形式写入，容易猜到的值可以由其哈希推出。`human_id` 和 `legal_name` 以明文写入：不要放入超出需要的个人数据（第 10.10 节）。

<a id="using-both"></a>

## 同时使用两者

让回执使用代理在你的信任域中的同一标识符：

```typescript
import { createReceiptIdentity, verifyDcpReceipt } from '@dcp-ai/anthropic-mcp';

const identity = await createReceiptIdentity({
  agentId: 'spiffe://acme.example/agents/billing',
  humanId: 'org:acme-example',
  entityType: 'organization',
  legalName: 'Acme Example S.A.',
  jurisdiction: 'CL',
});

// `receipt` is `_meta.dcp_receipt` of a result; `trustedKeys` are the keys you already trust
const check = await verifyDcpReceipt(receipt, {
  trustedKeys,
  expectedAgentId: 'spiffe://acme.example/agents/billing',
  expectedHumanId: 'org:acme-example',
});
if (!check.verified || !check.anchored) throw new Error('receipt not accepted');
```

`createReceiptIdentity` 每次都会创建新密钥。在生产环境中，请传入你自己已签名的记录和护照，并通过你信任的渠道把它们的公钥交给验证器。DCP 不读取 WIMSE 凭证：除非你自己建立关联，否则没有任何东西把护照中的密钥与工作负载的密钥联系起来。
