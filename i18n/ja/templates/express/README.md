<sub>[English](../../../../templates/express/README.md) · [中文](../../../zh-CN/templates/express/README.md) · [Español](../../../es/templates/express/README.md) · **日本語** · [Português](../../../pt-BR/templates/express/README.md)</sub>

<a id="dcp-ai--express-api-server-template"></a>
<a id="dcp-ai-express-api-server-template"></a>

# DCP-AI + Express の API サーバーのテンプレート

> [英語版](../../../../templates/express/README.md)の参考訳です（31/12/2026 更新）。内容が異なる場合は英語版が優先されます。識別子、コマンド、コードブロックは翻訳せずにそのまま掲載しています。

信頼するプリンシパルのエージェントだけを通す Express API と、それを示すクライアントです。[`@dcp-ai/express`](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/integrations/express/README.md) が各リクエストの署名付きバンドルを検証します。その他のオプションは [Express ガイド](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/docs/QUICKSTART_EXPRESS.md)にあります。

<a id="quick-start"></a>

## クイックスタート

```bash
npm install
npm start          # the API, on http://localhost:3100
npm run client     # in another terminal
```

クライアントは API を 3 回呼び出し、応答が期待と違えば 1 で終了します。

```
✓ a trusted principal: 200 …
✓ the same bundle, altered: 403 …
✓ an unknown principal: 403 …
```

<a id="what-this-template-does"></a>

## このテンプレートの内容

- `/agents/*` は本文で署名付きバンドルを受け取ります。ミドルウェアはスキーマ、ハッシュ、署名、監査チェーンを確認し、プリンシパルの鍵が `trusted-principals.json` にあることを確認します
- レート制限が最初に来ます。バンドルの検証には複数の署名検証が必要だからです
- `/agents/action` は、パスポートに `api_call` の能力があることを確認してから、エージェントとそのプリンシパルを返します。自分の処理と自分の認可に置き換えてください
- `/health` は誰でも利用できます

この例が単体で動くように、`trusted-principals.json` はクライアントが書き出し、終了時に削除します。既存のファイルを置き換えることはありません。本番では、API の運用者が信頼できる経路で受け取った鍵を使ってこのファイルを書きます。リクエストから受け取ることは決してありません。ファイルがなければ、API は 503 を返します。

<a id="before-production"></a>

## 本番の前に

ここでのバンドルは、他人も持っているかもしれないパスワードのように働きます。信頼するプリンシパルのバンドルであれば、別の人に渡した別のアクションのレシートも含めて、どれでも受け入れられます。API は受け取ったバンドルを記憶しません。テンプレートが拒否するのは、ポリシー判定が `approve` でないものだけです。これを防ぐには：

- 自分の API 向けに作られたバンドルだけを受け入れます。`verifierPolicy.require_audience_binding` と `verifier_id` を設定し、エージェントにその `intended_verifier` で署名させます（[方法](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/integrations/express/README.md#what-verified-means)）
- バンドルの有効期間を制限し、重複する `audit_id` を拒否します
- HTTPS を使います

<a id="files"></a>

## ファイル

- `index.js`：API
- `client.js`：信頼済み、改変済み、未知の 3 つの呼び出し
- `package.json`：依存パッケージ
