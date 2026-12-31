<sub>[English](../../../docs/WIMSE_AIMS_MAPPING.md) · [中文](../../zh-CN/docs/WIMSE_AIMS_MAPPING.md) · [Español](../../es/docs/WIMSE_AIMS_MAPPING.md) · **日本語** · [Português](../../pt-BR/docs/WIMSE_AIMS_MAPPING.md)</sub>

<a id="dcp-receipts-and-the-audit-requirements-of-wimse-aims"></a>

# DCP の受領書と WIMSE AIMS の監査要件

> [英語版](../../../docs/WIMSE_AIMS_MAPPING.md)の参考訳です（31/12/2026 更新）。内容が異なる場合は英語版が優先されます。識別子、コマンド、コードブロックは翻訳せずにそのまま掲載しています。

**ステータス：** 参考情報。このページは、31/12/2026 に読んだ [`draft-ietf-wimse-aims-01`](https://datatracker.ietf.org/doc/html/draft-ietf-wimse-aims-01)（2026 年 11 月 2 日）を、`main` にある [`@dcp-ai/anthropic-mcp`](../../../integrations/anthropic-mcp/README.md) の受領書に対応付けます。このドラフトは IETF の WIMSE ワーキンググループで作業中のもので、変わる可能性があります。セクション番号はバージョン 01 のものです。ワーキンググループはこのページをレビューも支持もしていません。

AIMS は、既存の標準（WIMSE、SPIFFE、OAuth 2.0、Shared Signals）を使って AI エージェントを識別、認証、認可する方法を説明しています。セクション 11 では監査記録を求め、それぞれに含めるべきものを挙げていますが、その形式は定義していません。DCP の受領書は、1 種類の記録、つまりツールの呼び出しのための形式の 1 つになり得ます。満たすのは一覧の一部で、全部ではありません。

<a id="what-section-11-asks-for"></a>

## セクション 11 が求めるもの

| AIMS、セクション 11 | DCP の受領書では | 対応の程度 |
|---|---|---|
| 認証されたエージェント識別子 | パスポート、意図、監査エントリーの `agent_id`。自由な文字列なので、SPIFFE ID を含むエージェントの WIMSE 識別子を使えます。受領書はパスポートの鍵で署名されます | 検証器が、そのエージェントについて信頼する鍵を固定していれば満たします。固定していなければ、受領書が示すのは、その鍵を持つ者がその識別子を書いたということだけです |
| 委任した主体（ある場合） | `human_id` と Responsible Principal Record：エージェントについて責任を負う個人または組織 | 部分的。アクセストークンの `sub` クレームのユーザーではありません。エージェントが別のユーザーの代わりに動く場合、それが誰かを示すフィールドは受領書にありません |
| リソースまたはツール | 意図の `target` と監査エントリーの `evidence.tool` | 満たします |
| 要求されたアクションと認可の決定 | 意図の `action_type`、`data_classes`、`estimated_impact`。ポリシー決定の `decision`、`risk_score`、`reasons`、`applied_policy_hash`。拒否された呼び出しにも受領書があります。このハッシュがあなた自身のポリシーを示すのは、`appliedPolicyHash` として渡した場合だけです | サーバーが適用するポリシーについては満たします。OAuth 認可サーバーの決定は記録されません |
| タイムスタンプと相関識別子 | 意図、決定、監査エントリーの `timestamp`。`intent_id`、`audit_id`、MCP のリクエスト ID である `evidence.request_id` | 1 つの MCP 接続の中では満たします。複数のサービスにまたがるトランザクションの識別子のためのフィールドは定義されていません |
| ポスチャの評価またはリスクの状態 | `risk_score`、`reasons`、`resolved_tier` | 部分的。ハードウェアのアテステーションなど、ポスチャの証拠そのもののためのフィールドはありません |
| 是正または失効のイベントとその原因 | 受領書の外：[失効サービス](../../../services/revocation/README.md)が、それぞれの失効の記録を `reason` とともに保存します。署名されていますが、秘密によって認可される緊急失効は例外です | 部分的。アクセスの縮小など、ほかの是正のための記録はありません。また、DCP は Shared Signals のイベントを送信も受信もしません |

このセクションは、記録が次のとおりであることも求めています。

- **改ざんを検出できること。** それぞれの受領書は Ed25519 と ML-DSA-65 の署名を持ち、オフラインで検証されます。署名付きの記録や監査エントリーを変えると検証は失敗します。`signature` の `created_at` のような、署名に添えられた説明用のフィールドと、誰かが `bundle` に加えたメンバーは、署名の対象ではありません。スキーマが定義しないメンバーは無視してください。**受領書を丸ごと取り除いても痕跡は残りません**。それぞれが、監査エントリーを 1 つだけ持つ独立したバンドルだからです。オプションの[短い受領書](../../../integrations/anthropic-mcp/README.md#short-receipts)は、1 つのツールへの最大 100 回の呼び出しを同じバンドルの中で連鎖させます。途中の呼び出しを取り除くと検証は失敗しますが、一連の中のより前の受領書は、その後の呼び出しを示しません。その大半では、バンドル自体の署名は Ed25519 だけです。保存する最後の呼び出しでは、`hybrid` で両方の署名を求めてください。それを検出するには、受領書を数えるか、リファレンスの[透明性ログ](../../../services/transparency-log/README.md)のような追記専用のログにそのハッシュを記録してください。
- **永続的で、ポリシーに従って保持されること。** 受領書は呼び出しの結果に載って運ばれます。それを保存するか、どれだけの期間保存するかは、導入する側が決めます。

さらに、受領書だけでは満たせない 3 つのことを求めています。

- **タスク全体の再構成。** 委任された権限と途中の呼び出しを含みます。それぞれの受領書は、1 つの呼び出し、または同じツールへの一連の呼び出しを記述し、ほかの受領書を指しません。`agent_id`、`evidence.request_id`、時刻でつなぎ合わせるのは、導入する側の役割です。
- **イベントの相関付け。** エージェント、ツール、サービス、モデルにまたがるものです。
- **失効を不当に遅らせずに適用すること。** もう有効でないキャッシュ済みの決定を使い続けないことも含みます。受領書は決定を記録しますが、取り消しはしません。

<a id="what-a-receipt-adds"></a>

## 受領書が加えるもの

- **誰が責任を負うか。** AIMS は、ワークロードと委任するユーザーを識別します。Responsible Principal Record は、エージェントに責任を負う個人または組織を `legal_name`、`entity_type`、`jurisdiction` とともに示し、署名されています。`agent_id` と同じく、その名前が証明されるのは、署名した鍵を検証器が固定している場合だけです。
- **第三者による検証。** 受領書を受け取った者は、発行したシステムにアクセスせずに確認できます。
- **耐量子署名。** 何年も有効でなければならない記録のためのものです。

<a id="what-a-receipt-does-not-do"></a>

## 受領書がしないこと

- ツールに対してエージェントを認証しません。WIMSE のクレデンシャルやアクセストークンの代わりにもなりません（セクション 9 と 10）。
- `approve` の決定は認可の付与ではなく、エージェント自身の画面で回答された `escalate` の決定も同じです。AIMS はその決定を認可サーバーに委ねています（セクション 10.8）。
- ツールが、その結果に書かれているとおりのことをしたとは証明しません。
- 匿名ではありません。引数と結果はハッシュとして入り、推測しやすい値はハッシュから割り出せます。`human_id` と `legal_name` は平文のまま入ります。必要以上の個人データを入れないでください（セクション 10.10）。

<a id="using-both"></a>

## 両方を使う

受領書に、あなたの信頼ドメインでエージェントが持つものと同じ識別子を与えてください。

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

`createReceiptIdentity` は毎回新しい鍵を作ります。本番環境では、署名済みの自分のレコードとパスポートを渡し、その公開鍵を信頼できる経路で検証器に渡してください。DCP は WIMSE のクレデンシャルを読みません。あなたが結び付けないかぎり、パスポートの鍵とワークロードの鍵を結び付けるものはありません。
