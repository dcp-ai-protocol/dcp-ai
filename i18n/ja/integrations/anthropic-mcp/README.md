<sub>[English](../../../../integrations/anthropic-mcp/README.md) · [中文](../../../zh-CN/integrations/anthropic-mcp/README.md) · [Español](../../../es/integrations/anthropic-mcp/README.md) · **日本語** · [Português](../../../pt-BR/integrations/anthropic-mcp/README.md)</sub>

<a id="dcp-ai--model-context-protocol-mcp-bridge"></a>
<a id="dcp-ai-model-context-protocol-mcp-bridge"></a>

# DCP-AI ↔ Model Context Protocol（MCP）のブリッジ

> [英語版](../../../../integrations/anthropic-mcp/README.md)の参考訳です（31/12/2026 更新）。内容が異なる場合は英語版が優先されます。識別子、コマンド、コードブロックは翻訳せずにそのまま掲載しています。

MCP のツール呼び出しに対する DCP の署名付き受領書と、MCP サーバーのための DCP のツールとリソースです。

<a id="installation"></a>

## インストール

**npm 公開済み（2026 年 10 月 26 日）。** `@dcp-ai/anthropic-mcp` 2.1.0 は `@dcp-ai/sdk` `^2.2.0` に依存します。以下で説明する機能は npm から利用できます。

**`@dcp-ai/anthropic-mcp` 2.2.0。** 31/12/2026 に npm で公開しました（[公開済みバージョン](../../../../docs/README.md#published-versions)）。2.1.0 との違い：

- **`@dcp-ai/sdk` 2.6.0 でも、受領書は期限切れになりません。** 2.6.0 以降の SDK はセッションに既定の期限を付けますが、このバージョンは期限なしを指定します。2.1.0 は指定しないため、npm が一緒にインストールするその SDK では、受領書は階層に応じて 15 分から 24 時間で検証に通らなくなります。このパッケージを SDK より先に、または SDK と同時に更新してください。
- **動作の変更：独自のポリシーにはそのハッシュが必要です。** 独自の `decide` を使う場合、`appliedPolicyHash` を渡さないと `withDcpReceipt` はエラーを投げます。2.1.0 は、呼び出しを決定していない既定のポリシーのハッシュに署名していました。
- **パッケージング。** パッケージに `LICENSE` を含めます。

**未公開（2026 年 12 月 31 日）。** このページの次の 5 点は、`main` のソースにのみあります：[短い受領書](#short-receipts)、エラーの結果を返すツールの `failed` という結末、`resultType` を除いた証拠、伝送される JSON としての結果のハッシュ、そして MCP の SDK 2.x（`@modelcontextprotocol/server`）と入力スキーマのないツールへの対応。

署名付き受領書（`withDcpReceipt`、`createReceiptIdentity`、`verifyDcpReceipt`）を含みます。例には `@modelcontextprotocol/sdk` と `zod` も必要です。別途インストールしてください。

```bash
npm install @dcp-ai/anthropic-mcp@^2.2.0
```

全パッケージのバージョンは [npm リリース一覧](../../../../docs/NPM_RELEASES.md)を参照してください。

チェックアウトしたソースで開発する場合は、ローカルのパッケージをビルドしてインストールします。

```bash
git clone https://github.com/dcp-ai-protocol/dcp-ai.git
cd dcp-ai/integrations/anthropic-mcp
npm ci && npm run build
# then, in your project:
npm install /path/to/dcp-ai/integrations/anthropic-mcp
```

<a id="signed-receipts-per-tool-call"></a>

## ツール呼び出しごとの署名付き受領書

`withDcpReceipt` は任意の MCP のツールのハンドラーを包み、呼び出しのたびに受領書を伴って返るようにします。受領書は、
サーバーの鍵で作られた署名付きの宣言で、どのツールが呼ばれたか、どの意図と
ポリシー判断のもとか、そして入ったものと出たもののハッシュを示します。それらの鍵の持ち主が
これを宣言したことを示しますが、それだけでは鍵の持ち主が誰かは証明しません（[検証が証明すること](#what-verification-proves-and-what-it-does-not)を参照）。
また、ツールがその結果のとおりのことをしたことも証明しません。受領書は通常の **DCP v2.0 の署名付きバンドル**です。エージェントの Responsible Principal Record（DCP-01）と Agent
Passport、ツールが実行される*前に* Ed25519 + ML-DSA-65 で複合署名された Intent（DCP-02）、
Policy Decision、そして引数と結果の SHA-256 を持つ 1 つの監査エントリー（DCP-03）です。
通信路に新しいものはなく、どの DCP の検証器もオフラインで確認できます。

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

これで、すべての結果が `_meta.dcp_receipt` を持ちます。呼び出し元、または後の誰でも、それを検証し、
それが*この*呼び出しの受領書であることを確認できます：

```typescript
// Fragment: `client` is an MCP client connected to the server above
const result = await client.callTool({ name: 'get_weather', arguments: { city: 'Santiago' } });
const { _meta, ...seen } = result;
const check = await verifyDcpReceipt(_meta.dcp_receipt, { tool: 'get_weather', arguments: { city: 'Santiago' }, result: seen });
check.verified; // false if the bundle, the tool name or the hash of { arguments, result } does not match
```

各呼び出しで起きること：

| ポリシー判断 | ツールの実行 | 返されるもの | 監査エントリー |
|---|---|---|---|
| `approve` | する | ハンドラーの結果 + `_meta.dcp_receipt` | `outcome: "completed"`、結果が `isError: true` を持つ場合は `"failed"`。`result_ref` = 結果のハッシュ |
| `escalate` | しない | `{ content, isError: true, _meta }` | `outcome: "escalated"`、`policy_decision: "escalated"`、`result_ref: null` |
| `block` | しない | `{ content, isError: true, _meta }` | `outcome: "blocked"`、`policy_decision: "blocked"`、`result_ref: null` |
| ハンドラーが例外を投げる | する | `{ content, isError: true, _meta }` | `outcome: "failed"`、`result_ref` = そのエラーの結果のハッシュ |

拒否も証拠です。ブロックされた呼び出しの受領書は、エージェントが宣言した意図と、
それを止めた判断を示します。

<a id="classification-and-policy"></a>

### 分類とポリシー

既定では、すべての呼び出しはチャネル `api` 上の、`data_classes: ["none"]` を持つ影響の小さい `api_call` で、
既定のポリシーはそれを承認します（リスク 200）。ツールが本当に何をするかをラッパーに伝え、
既定値が合わないときは自分で判断してください：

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

上の `'sha256:…'` はプレースホルダーです。ポリシーの本当の `sha256:` と 64 文字の 16 進数を渡してください。
独自の `decide` を使う場合、`appliedPolicyHash` は必須です。省くと、受領書は実際には決定していない既定のポリシーを示すことになります。
`decide` を渡さない場合は、どのハッシュを渡しても、既定のポリシーが決定します。

意図の `security_tier`（と判断の `resolved_tier`）は、SDK がその意図に与えるティア
（DCP-AI v2.0 §14.2）で、リスクスコアが示すもの（200 で standard、500 で elevated、800 で
maximum）を下回ることはないため、既定の呼び出しは `standard` です。`appliedPolicyHash` は `sha256:<64 hex>` でなければならず、
`createReceiptIdentity` はパスポートのスキーマの能力（`browse`、`api_call`、
`email`、`calendar`、`payments`、`crm`、`file_write`、`code_exec`）しか受け付けません。どちらも最初に拒否されます。
リファレンスの検証器がスキーマを検証するからです。

<a id="evidence-hashes"></a>

### 証拠のハッシュ

`evidence.evidence_hash` は、すべての深さでキーを並べた（`stableJson`）`{ arguments, result }` の JSON テキストに対する
`sha256:` で、`evidence.result_ref` はツールが実行された場合に結果だけに対して同じものです。`arguments` は受け取ったままの引数で、
ハンドラーが実行される前にコピーされるため、入力を書き換えるハンドラーが受領書の証明する内容を変えることはできません。
`result` は、ラッパーが返すものから `_meta` と `resultType` を除いたものそのもの（`resultSeen(result)`）です。受領書は `_meta` で運ばれ、
ハンドラー自身の `_meta` は伝送のメタデータであって証拠ではなく、`resultType` は MCP 2026-07-28 のサーバーがすべての結果に加えるものです。むき出しの値を返すハンドラーは、それを
`{ content: [{ type: "text", text }] }` として包まれ、その包みがハッシュされます。引数も結果も、
伝送される JSON としてハッシュされます。そのため `Date` は ISO の文字列になり、関数は捨てられます。`content` の
ない結果は、MCP が求める `content: []` を付けて送られ、その形でハッシュされます。入力スキーマのない
ツールの引数は `{}` です。MCP のリクエストの id（`extra.requestId`、MCP の SDK 2.x では `ctx.mcpReq.id`）は
`evidence.request_id` として記録され、`verifyDcpReceipt(receipt, { requestId })` がそれを確認します。

正規化のプロファイルと違い、`stableJson` はどんな JSON の数値も保つため、小数を含む引数と結果も
問題なくハッシュされます。キーは JavaScript の `sort()` で並べます。キーが整数の文字列であるオブジェクト
（`{ "10": 1, "9": 2 }`）は、どの JavaScript エンジンでも同じ順に並びます。Python SDK の `stable_json` は同じバイト列を書きます。
ほかの言語では、[mcp_receipt_vectors.json](../../../../tests/interop/v2/mcp_receipt_vectors.json) の `evidence` にある例で
自分の実装を確認できます。

<a id="short-receipts"></a>

### 短い受領書

**未公開：`main` のソースにあります。** 完全な受領書は約 33 KB で、その大部分は、呼び出しごとに変わらない記録の ML-DSA-65 の鍵と
署名です。ツールの最後の受領書を保持しているクライアントは、それに足りないものだけを求めることができます：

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

`got.receipt` は再び通常の署名付きバンドルで、呼び出しごとに 1 つの監査エントリーが連鎖しています。保存することも渡すことも
できます。ポリシーが Ed25519 の署名だけを受け入れる DCP V2 の検証器は、これをそのまま確認します。このティアでは
`DEFAULT_VERIFIER_POLICY` がそうです。両方の署名を要求する検証器に渡すときは、その前に両方を求めてください（下の「署名」を参照）。
この呼び出しのエントリーは最後のもので、`verifyDcpReceipt` はそれを照合します。

サーバーが短い受領書を渡すのは、オプション `shortReceipts: true` があり、クライアントが求めたときだけです。それ以外のクライアントは
`_meta.dcp_receipt` で完全な受領書を受け取ります。短い受領書を持つ結果には `_meta.dcp_receipt` がないため、返した受領書を保存する
サーバーではこのオプションを使わないでください。サーバーは MCP の拡張として告知することもできます：

```typescript
// Fragment: the server above, now giving short receipts and announcing the extension
import { DCP_RECEIPT_KEY } from '@dcp-ai/anthropic-mcp'; // 'org.dcp-ai/receipt'
const server = new McpServer({ name: 'weather', version: '1.0.0' }, { capabilities: { extensions: { [DCP_RECEIPT_KEY]: {} } } });
const getWeather = withDcpReceipt('get_weather', handler, { identity, shortReceipts: true });
```

`standard` ティアのツールへの 100 回の呼び出しで測定（Node.js 22、Apple M5 Pro）：

| | 完全な受領書 | 短い受領書 |
|---|---|---|
| 通常の呼び出し | 33 KB | 2.2 KB |
| 最初の呼び出し、10 回ごとの呼び出し | 33 KB | 33 KB、6.7 KB |
| 100 回の合計 | 3.3 MB | 0.3 MB |
| 1 つの発行にかかる時間（中央値） | 26 ms | 1.5 ms |
| 1 つの検証にかかる時間（中央値） | 19 ms | 17 ms |

使う前に知っておくべきこと：

- **署名。** 最初の受領書と 10 回ごとの呼び出し（`routine` ティアでは 50 回ごと）は Ed25519 と ML-DSA-65 で署名され、その間のものは
  Ed25519 だけで署名されます。両方を使う次の署名が、それより前のすべての呼び出しを対象に含みます。
  `receiptRequest(held, { hybrid: true })` は両方を求めます。最後の呼び出しで使い、ポリシーが両方を要求する場合
  （`hybrid_required`）はすべての呼び出しで使ってください。
- **複数の呼び出しに 1 つの意図。** 一連の呼び出しは、同じ意図を宣言して同じ判断を受けるため、最初の呼び出しで署名された意図と
  ポリシー判断を共有します。どちらかが変わったとき、また 100 回の呼び出しの後、サーバーは完全な受領書で新しい一連を始めます。
  `elevated` と `maximum` のティア、および `riskTier: 'high'` のエージェントは、常に完全な受領書を受け取ります。検証器が、呼び出しごとに
  両方の署名を要求するためです。
- **カーソルは非公開です。** `held.cursor` は受領書に含まれません。それを持つ者は、続く呼び出しを取得し、呼び出しを加えることが
  できます。渡すのは `held.receipt` で、`held` は決して渡さないでください。
- **受領書は、それより前の呼び出しを示します。** `held.receipt` を受け取った者は、一連のそれより前の呼び出しすべての時刻、結末、ハッシュを
  見ることができ、推測した引数と結果のハッシュを計算すれば、どの呼び出しかを言い当てられます。1 つの呼び出しだけを示すには、`held` なしで
  呼び出してください。
- **状態はメモリーにあります。** プロセス（Python SDK では、それぞれの `ReceiptIssuer`）は、クライアントが続けられる直近の 1000 件の受領書を保持し、最大で約 130 MB です。それが
  失われたとき、再起動の後、またはロードバランサーの背後の別のプロセスでは、クライアントは完全な受領書を受け取ります。リクエスト ID と
  ツール名が合わせて 256 文字を超える呼び出しや、意図と判断が約 3800 文字を超える呼び出しも同じです。

伝送される形式では、仕様の[提示モード](../../../../spec/DCP-AI-v2.0.md#146-bundle-presentation-modes) `full` と `incremental` を使います：

```
request  _meta["org.dcp-ai/receipt"] = { cursor?, hybrid? }
result   _meta["org.dcp-ai/receipt"] = { mode: "full", bundle, nextCursor? }
                                     | { mode: "incremental", base_bundle_hash, nextCursor?,
                                         delta: { new_audit_entries, updated_manifest, signature } }
```

Python SDK も同じ受領書を発行し、検証します：
[MCP のツール呼び出しの受領書](../../sdks/python/README.md#receipts-for-mcp-tool-calls)。

<a id="what-verification-proves-and-what-it-does-not"></a>

### 検証が証明すること、しないこと

受領書は、すべての DCP のバンドルと同じく、自身のパスポートと RPR が列挙する鍵で検証されます。`verified` の結果だけでは、
受領書が自己一貫していて改ざんされていないことは証明しますが、それらの鍵が誰のものかは証明しません。
アイデンティティの確認にするには、`trustedKeys`（エージェントとそのプリンシパルについてすでに信頼している鍵。
レジストリ、または固定したパスポートと RPR から）を、`expectedAgentId` と `expectedHumanId` とともに渡してください。
そうすると、SDK が受領書の中で検証するすべての署名は、それらの鍵のいずれかで作られていなければならず、その鍵は
SDK が解決するのとまったく同じに解決され（そのアーティファクトの鍵のリストで、署名の `kid` を持つ最初の鍵）、
あなたのリストで有効かつ期限内でなければなりません。それが成り立った場合にだけ、結果は `anchored: true` を示します。`anchored` はバンドルの検証とは別に計算されるため、`verified` が `false` のときでも
`true` になることがあります。両方が `true` のときにだけ受領書を受け入れてください。パスポートのレジストリを信頼する検証器は、
エージェントが作るすべての受領書を、パスポートを読み直すことなくアンカーできます。

知っておくべき制限：

- 受領書は、最後の監査エントリーの `audit_id` によって 1 つの呼び出しに結び付けられ、サーバーが提供する場合は
  `request_id` によって MCP のリクエストに結び付けられます。短い受領書の一連では `intent_id` は同じです。セッションの期間とモードは、渡した `policy`（なければ
  `DEFAULT_VERIFIER_POLICY`）のもとで SDK の検証器が確認するものです。`verifyDcpReceipt` は独自の時間の窓や
  重複排除を加えないため、再送された受領書を検出しなければならない検証器は、
  見た `audit_id` の集合を自分で保持します。
- `_meta.dcp_receipt` の受領書は自己完結しています（1 つの監査エントリー、`prev_hash: "GENESIS"`）。
  [短い受領書](#short-receipts)は、1 つのツールの呼び出しを 1 つのバンドルにまとめます。
- `createReceiptIdentity` は RPR とパスポートに同じ鍵ペアで署名します（プリンシパルと
  エージェントが同一）。これはテストと最初の実行にだけ適しています。

<a id="dcp-tools-and-resources"></a>

## DCP のツールとリソース

ブリッジは DCP の操作を MCP のツールとリソースとしても公開するため、MCP に対応したモデルは次のことができます：

- **DCP のバンドルの検証** — 署名付きバンドルまたは受領書に対して、SDK の V2 の検証器（`verifySignedBundleV2`）を実行する。
- **DCP のアイデンティティの作成** — 新しい Responsible Principal Record と Agent Passport を用意する。
- **意図の宣言** — リスクティアの自動計算とともに、ポリシーの評価のために意図を提出する。
- **エージェントの状態の確認** — プレースホルダー。`dcp_check_agent` は `status: "check_pending"` を返し、何も取得も検証もしない。
- **ライフサイクルの管理（DCP-05）** — エージェントの稼働開始、バイタリティの報告、廃止。
- **承継（DCP-06）** — 後継者の希望を伴うデジタル遺言の作成。
- **紛争（DCP-07）** — 証拠のハッシュを伴う、エージェント間の紛争の申し立て。
- **権利（DCP-08）** — 管轄区域内でのエージェントの権利の宣言。
- **委任（DCP-09）** — 人からエージェントへの委任マンデートの作成。

<a id="supported-dcp-specifications"></a>

## サポートする DCP の仕様

DCP-01 から DCP-09。部分的なもので、署名付きの受領書とバンドルの検証、そしてそのほかの仕様の形に沿った
下書きです。完全には実装していません。

<a id="mcp-tools"></a>

## MCP のツール

| ツール | 説明 |
|---|---|
| `dcp_verify_bundle` | DCP v2.0 の署名付きバンドルまたは受領書を SDK の V2 の検証器で検証する |
| `dcp_create_identity` | 新しい DCP のデジタルアイデンティティ（RPR + パスポート）を作る |
| `dcp_declare_intent` | ポリシーの評価のために意図を宣言する |
| `dcp_check_agent` | プレースホルダー：何も取得も検証もせずに `check_pending` を返す |
| `dcp_commission_agent` | エージェントを稼働させる（DCP-05） |
| `dcp_report_vitality` | エージェントのバイタリティの指標を報告する（DCP-05） |
| `dcp_decommission_agent` | エージェントを廃止する（DCP-05） |
| `dcp_create_testament` | デジタル遺言を作る（DCP-06） |
| `dcp_file_dispute` | エージェント間の紛争を申し立てる（DCP-07） |
| `dcp_declare_rights` | エージェントの権利を宣言する（DCP-08） |
| `dcp_create_mandate` | 委任マンデートを作る（DCP-09） |

<a id="mcp-resources"></a>

## MCP のリソース

| URI | 説明 |
|---|---|
| `dcp://protocol/version` | 現在の DCP のプロトコルのバージョンと機能 |
| `dcp://protocol/algorithms` | サポートする暗号アルゴリズム |
| `dcp://protocol/tiers` | セキュリティティアの定義と要件 |
| `dcp://protocol/lifecycle-states` | エージェントのライフサイクルの状態の定義（DCP-05） |

<a id="usage"></a>

## 使い方

<a id="registering-with-an-mcp-server"></a>

### MCP サーバーへの登録

`DCP_MCP_TOOLS` はツールの記述子（`name`、`description`、JSON Schema としての `inputSchema`）で、`DCP_MCP_RESOURCES` はリソースの記述子（`uri`、`name`、`description`、`mimeType`）です。パッケージはリソースの内容を提供しません。JSON Schema のツールの記述子をそのまま受け取る、MCP の TypeScript SDK の低レベルの `Server` を使った概略です（ここでは実行していません。MCP の SDK が必要です）：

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

### ツール呼び出しの例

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

## 注記

- `dcp_verify_bundle` は `DEFAULT_VERIFIER_POLICY` のもとで `@dcp-ai/sdk` の `verifySignedBundleV2` を実行します（ハッシュ、マニフェスト、複合署名、セッションの結び付け、SHA-256 の監査チェーン）。JSON Schema の検証はせず（リファレンスの検証器 `lib/verify.js` が行います）、`@dcp-ai/sdk` 2.2.0 は V2-11 の二次の SHA3-256 のフィールドを確認しません（ロックファイルが 2.2.1 以降を解決すると、存在するものが確認されます）。また、`verified` の結果はアドミッションでも認可でもありません。
- `dcp_verify_bundle` と受領書を除き、ツールのハンドラーは下書きを返します。署名するための識別子とフィールドで、鍵や署名は決して返しません（`next_step` が何が足りないかを示します）。
- `dcp_create_identity` は識別子だけを返します — 鍵の生成と署名は別の手順です。
- リスクティアはリスクスコアから自動で計算されます：routine（<200）、standard（200-499）、elevated（500-799）、maximum（800+）。
