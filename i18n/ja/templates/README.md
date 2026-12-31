<sub>[English](../../../templates/README.md) · [中文](../../zh-CN/templates/README.md) · [Español](../../es/templates/README.md) · **日本語** · [Português](../../pt-BR/templates/README.md)</sub>

<a id="templates"></a>

# テンプレート

> [英語版](../../../templates/README.md)の参考訳です（31/12/2026 更新）。内容が異なる場合は英語版が優先されます。識別子、コマンド、コードブロックは翻訳せずにそのまま掲載しています。

フレームワークごとに 1 つ、計 4 つのスタータープロジェクトです。LangChain、OpenAI、CrewAI のものは新しい鍵でツールの呼び出しごとに署名し、署名したものを検証し、失敗すれば 1 で終了します。Express のものは受け取ったバンドルを検証します。どれも API キーは不要です。

同じテンプレートは `npm create @dcp-ai/<name>`（`packages/create-*`）としても、各パッケージの 2.1.0 以降（未公開）で配布されます。それより前の版は、プレースホルダーの鍵と署名で流れを示すだけです。

<a id="available-templates"></a>

## 利用できるテンプレート

| テンプレート | 言語 | 説明 |
|----------|----------|-------------|
| [express/](../../../templates/express/) | Node.js | `@dcp-ai/express` を使い、信頼するプリンシパルのエージェントだけを受け入れる API と、それを示すクライアント |
| [openai/](../../../templates/openai/) | Node.js | 呼び出しごとに署名付きレシートを残す関数呼び出し |
| [langchain/](../../../templates/langchain/) | Node.js | ツールが呼び出しごとに署名付きレシートを残す LangChain.js v1 エージェント |
| [crewai/](../../../templates/crewai/) | Python | 各メンバーが自分のパスポートと鍵で呼び出しごとに署名するクルー |

<a id="quick-start"></a>

## クイックスタート

リポジトリのルートから実行します（各コマンドはサブシェルで動くため、次のコマンドは再びルートから始まります）。

```bash
(cd templates/langchain && npm install && npm start)
(cd templates/openai && npm install && npm start)
(cd templates/crewai && pip install -r requirements.txt && python main.py)

# Express: the API in one terminal and its client in another
(cd templates/express && npm install && npm start)
(cd templates/express && npm run client)
```

自分の MCP サーバー向けには、[`dcp-ai demo`](../../../cli/README.md#demo) が 5 つ目の例を作ります。

<a id="what-each-call-goes-through"></a>

## 各呼び出しがたどる段階

1. **アイデンティティ。** 責任プリンシパルとエージェントのパスポート。Ed25519 と ML-DSA-65 で署名します
2. **意図。** エージェントがしようとすること。実行の前に署名します
3. **ポリシー。** 承認、エスカレーション、遮断のいずれか。承認された呼び出しだけが実行されます
4. **監査エントリ。** 結果と、引数および応答のハッシュ
5. **バンドル。** これらすべてを 1 つの複合署名でまとめたもので、誰でもオフラインで検証できます

Express テンプレートは反対側の役割です。バンドルを受け取り、信頼するかどうかを決めます。

<a id="see-also"></a>

## 関連項目

- [クイックスタートガイド](../../../docs/QUICKSTART.md)
- [API リファレンス](../../../docs/API_REFERENCE.md)
- [移行ガイド（V1 から V2）](../../../docs/MIGRATION_V1_V2.md)
