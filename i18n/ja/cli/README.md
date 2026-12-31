<sub>[English](../../../cli/README.md) · [中文](../../zh-CN/cli/README.md) · [Español](../../es/cli/README.md) · **日本語** · [Português](../../pt-BR/cli/README.md)</sub>

# @dcp-ai/cli

> [英語版](../../../cli/README.md)の参考訳です（31/12/2026 更新）。内容が異なる場合は英語版が優先されます。識別子、コマンド、コードブロックは翻訳せずにそのまま掲載しています。

AI エージェントのための Digital Citizenship Protocol（DCP-AI）のコマンドラインツールです。`dcp-ai verify` は bundle ファイルの署名と構造を確認し、`dcp-init` はエージェント用のディレクトリを準備します。Node.js 18 以降が必要です。

<a id="installation"></a>

## インストール

```bash
npm install -g @dcp-ai/cli@^2.2.0
dcp-ai --version
```

バージョン 2.2.0 は `@dcp-ai/sdk` `^2.4.0` を必要とし、npm が一緒にインストールします。レジストリで利用できるバージョンは[公開済みバージョン](../../../docs/README.md#published-versions)を参照してください。

<a id="commands"></a>

## コマンド

| コマンド | 内容 |
|---|---|
| `dcp-ai verify <bundle.json> [--no-pin]` | bundle ファイルを検証します。V2 の bundle は `@dcp-ai/sdk` の規範的な V2 検証器で、V1 のファイルは正準化した bundle に対する Ed25519 署名で検証します |
| `dcp-ai demo [directory]` | 呼び出しごとにレシートに署名する MCP サーバーを作り、実行し、レシートを検証します（2.3.0 以降） |
| `dcp-ai init` | 現在のディレクトリの `.dcp/` に署名付きのアイデンティティを作ります |
| `dcp-ai status` | `.dcp/` に見つかった設定を表示します |
| `dcp-ai sign <bundle.json>` | そのアイデンティティで、署名のない V2 バンドルに署名します |
| `dcp-ai info` | プロトコルのバージョンと機能を表示します |
| `dcp-ai --version` | CLI のバージョンとプロトコルのバージョンを表示します |

<a id="demo"></a>

## デモ

`dcp-ai demo` は、小さな MCP サーバーとそのクライアントを `dcp-mcp-demo/`（または指定したディレクトリ）にコピーし、依存パッケージを npm からインストールして実行します。クライアントは 2 つのツールを呼び出します。1 つは実行され、もう 1 つはポリシーが遮断します。両方のレシートを検証し、改変したレシートが拒否されることを確かめ、最初のレシートを `receipt.json` に保存します。コードは自由に変更できます。`server.js` は約 30 行です。

<a id="identity"></a>

## アイデンティティ

```bash
dcp-ai init --name "Example Operator" --jurisdiction ES
```

`dcp-ai init`（`dcp-init` も同じ）は、責任を負う個人または組織の名前、その種別、法域、フレームワーク、既定のセキュリティ階層を尋ねます。`--name` と `--jurisdiction` を指定すると質問しません。`--entity-type`（`natural_person` または `organization`）、`--framework`、`--tier` はほかの既定値を置き換えます。

`@dcp-ai/sdk` で Ed25519 と ML-DSA-65 の鍵を作り、次のものを書き出します。

- `.dcp/identity.json`：両方の鍵で署名した Responsible Principal Record
- `.dcp/passport.json`：両方の鍵で署名した Agent Passport
- `.dcp/keys/`：鍵ファイル（秘密鍵のファイルはモード `0600`。Windows では無視されます）と、このフォルダーを Git の対象外にする `.gitignore`
- `.dcp/config.json`：ウィザードへの回答

プリンシパルとエージェントは同じ鍵を使い、2 つのレコードは 1 つのセッション nonce を持つため、1 つのアイデンティティは 1 つのセッション用です。`init` が既存のものを置き換えることはありません。

`dcp-ai sign` は、`@dcp-ai/sdk` の `BundleBuilderV2` がその 2 つのレコードから組み立てたバンドルを受け取り、マニフェストの複合署名を加え、結果を検証して、同じファイルに書き込みます。署名したバンドルが検証に通らない場合は何も書き込みません。マニフェストに有効期限がない場合、2.5.0 より後の `@dcp-ai/sdk` はセキュリティ階層の既定の期限（`standard` では 4 時間）を加え、`sign` がそれを表示します。

**バージョン。** この節は、まだ公開されていない 2.3.0 を説明しています。`main` のチェックアウトはすでに同じ動作をしますが、表示するバージョンはまだ 2.2.0 です。2.2.0 以前の `init` は、シミュレーションの ML-DSA-65 鍵と、V2 のアーティファクトではない署名なしのレコードを書き出し、その `sign` はどの DCP 検証器も受け入れない署名を書き出します。その `.dcp/` は再利用せず、別の場所に移して `init` をやり直してください。

<a id="verification-and-exit-codes"></a>

## 検証と終了コード

`dcp-ai verify` は、bundle が VALID のとき 0 で終了します。bundle が INVALID のとき、ファイルを読めないか解析できないとき、および規範以前の V2 エンベロープでは 1 で終了します。現在のディレクトリ、続いて各親ディレクトリで `.dcp/` ディレクトリを探します。`.dcp/keys/ed25519_public.key` の鍵は期待する署名者を固定し、それがない場合、鍵は bundle 自身から取られます。`--no-pin` を付けると常に bundle 自身から取られます。他の人が署名した bundle に使ってください。

VALID は署名と構造だけについての結果です。プリンシパルが信頼できることを示すものではなく、信頼セットやプロファイルによるアドミッションの判断でもなく、どのアクションも認可しません。それらはアプリケーションの別の手順です（[ADMISSION.md](../docs/ADMISSION.md)を参照）。

<a id="ed25519-p-ed-1-in-220"></a>

## 2.2.0 における Ed25519 P-ED-1

`dcp-ai verify` は、S ≥ L の署名に加えて、公開鍵や R が正準なエンコーディングでない、または位数が 8 を割り切る点である Ed25519 署名も拒否し、INVALID を表示して 1 で終了します。失敗する証拠はそのまま保管してください。鍵が P-ED-1 を満たす場合は同じ鍵で署名し直し、正準でない公開鍵はローテーションし、小さい位数の鍵は置き換えてください。[変更履歴](../../../CHANGELOG.md#unreleased)と[暗号プロファイル](../spec/profiles/crypto/README.md)を参照してください。

<a id="limits"></a>

## 制限

- CLI はアドミッション、委任状チェーン、アクティベーションを実行せず、どのアクションも認可しません。
- `dcp-ai init` は暗号化していない秘密鍵を `.dcp/keys/` に保存します。そのディレクトリはバージョン管理の対象外とし、共有の場所に置かないでください。
- [TESTING.md](TESTING.md) は、リポジトリが同じチェックアウトからビルドした SDK に対して CLI をどうテストするかを説明しています。
