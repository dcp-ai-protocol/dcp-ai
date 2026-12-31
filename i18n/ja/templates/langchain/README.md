<sub>[English](../../../../templates/langchain/README.md) · [中文](../../../zh-CN/templates/langchain/README.md) · [Español](../../../es/templates/langchain/README.md) · **日本語** · [Português](../../../pt-BR/templates/langchain/README.md)</sub>

<a id="dcp-ai--langchain-template"></a>
<a id="dcp-ai-langchain-template"></a>

# DCP-AI + LangChain のテンプレート

> [英語版](../../../../templates/langchain/README.md)の参考訳です（31/12/2026 更新）。内容が異なる場合は英語版が優先されます。識別子、コマンド、コードブロックは翻訳せずにそのまま掲載しています。

[LangChain.js](https://js.langchain.com) v1 のエージェントで、そのツールは呼び出しごとに署名付きの DCP レシートを残します。[LangChain ガイド](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/docs/QUICKSTART_LANGCHAIN.md)では Python の統合とその他のオプションを説明しています。

<a id="quick-start"></a>

## クイックスタート

```bash
npm install
npm start
```

`OPENAI_API_KEY` がない場合は、モデルを使わずにツールを直接呼び出します。環境にキーがある場合はモデルが判断し、実行のたびに OpenAI の料金がかかります。どちらの場合もレシートには署名されます。

<a id="what-this-template-does"></a>

## このテンプレートの内容

- Ed25519 と ML-DSA-65 の鍵を作り、それでプリンシパルの記録とエージェントのパスポートに署名します
- 各ツールを `withDcpReceipt` で包みます。呼び出しの前に意図に署名してポリシーを適用し、呼び出しの後にレシートに署名します
- 各レシートを引数と結果に照らして検証し、1 つでも失敗すれば 1 で終了します
- レシートを `receipts.json` に書き出します

天気はサンプルデータです。レシートが証明するのは、誰が署名したかと、その後何も変わっていないことであり、ツールが真実を述べたことではありません。

<a id="make-it-yours"></a>

## 自分用に変える

- **自分のツール。** 各関数を `receiptTool` に渡し、できたツールを `createAgent` に加えます。
- **自分のポリシー。** 既定では、どの呼び出しも影響が小さいものとして承認されます。変更するには `withDcpReceipt` に `classify` と `decide` を渡します（[オプション](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/integrations/anthropic-mcp/README.md#classification-and-policy)）。
- **自分の鍵。** テンプレートは実行のたびに新しい鍵を作るため、後から誰もそれを見分けられません。アイデンティティは一度だけ作成し、読み込んでください。

  ```js
  // Once: save the identity, readable only by you
  writeFileSync('identity.json', JSON.stringify(identity), { flag: 'wx', mode: 0o600 });

  // Later runs: load it instead of calling createReceiptIdentity
  const identity = JSON.parse(readFileSync('identity.json', 'utf8'));
  ```

  このファイルには暗号化していない秘密鍵が入ります。バージョン管理の対象外にしてください。保存したレコードはセッション nonce もそのまま持つため、DCP ではそれらの実行はすべて 1 つのセッションとして扱われます。

<a id="files"></a>

## ファイル

- `index.js`：エージェントとそのツール
- `package.json`：依存パッケージ
