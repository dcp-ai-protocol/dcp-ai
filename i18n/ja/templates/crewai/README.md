<sub>[English](../../../../templates/crewai/README.md) · [中文](../../../zh-CN/templates/crewai/README.md) · [Español](../../../es/templates/crewai/README.md) · **日本語** · [Português](../../../pt-BR/templates/crewai/README.md)</sub>

<a id="dcp-ai--crewai-template"></a>
<a id="dcp-ai-crewai-template"></a>

# DCP-AI + CrewAI のテンプレート

> [英語版](../../../../templates/crewai/README.md)の参考訳です（31/12/2026 更新）。内容が異なる場合は英語版が優先されます。識別子、コマンド、コードブロックは翻訳せずにそのまま掲載しています。

メンバーがツールの呼び出しごとに署名する CrewAI のクルーです。各メンバーは、1 つの責任プリンシパルの下で自分のパスポートと鍵を持ちます。その他のオプションは [CrewAI ガイド](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/docs/QUICKSTART_CREWAI.md)にあります。

<a id="quick-start"></a>

## クイックスタート

```bash
pip install -r requirements.txt
python main.py
```

Python 3.10 以降が必要です。`OPENAI_API_KEY` がない場合は、CrewAI もモデルも使わずにツールを直接呼び出します。環境にキーがある場合はクルーが動き、実行のたびに OpenAI の料金がかかります。どちらの場合もバンドルには署名されます。

<a id="what-this-template-does"></a>

## このテンプレートの内容

- プリンシパルと各メンバーの Ed25519 と ML-DSA-65 の鍵を作り、`dcp-ai` でそれぞれの記録に署名します
- 呼び出しごとに意図とポリシーの判断に署名し、ポリシーが承認すればツールを実行し、その呼び出しを署名付きバンドルに封じます
- 2 つの結果を示します。`search_web` は実行され、`publish` はエスカレーションされます。ポリシーが影響の小さい呼び出しだけを承認するためです
- すべてのバンドルを検証して `bundles.json` に書き出し、1 つでも失敗すれば 1 で終了します

検索結果はサンプルデータです。バンドルが証明するのは、誰が署名したかと、その後何も変わっていないことであり、ツールが真実を述べたことではありません。

<a id="make-it-yours"></a>

## 自分用に変える

- **自分のツール。** `search_web` のように、各ツールを `Member.call` に渡し、クルーにも渡します。
- **自分のポリシー。** `Member.call` の `approved = impact == "low"` の行です。
- **自分の鍵。** テンプレートは実行のたびに新しい鍵を作るため、後から誰もそれを見分けられません。各 `CompositeKeyInfo` の 4 つの値を、自分だけが読めるファイルか鍵管理システムに一度だけ保存し、それを読み込んでください。

<a id="files"></a>

## ファイル

- `main.py`：クルー、そのツール、署名
- `requirements.txt`：依存パッケージ
