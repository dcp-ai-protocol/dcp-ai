<sub>[English](../../../../docs/conformance/RELEASE_VALIDATION.md) · [中文](../../../zh-CN/docs/conformance/RELEASE_VALIDATION.md) · [Español](../../../es/docs/conformance/RELEASE_VALIDATION.md) · **日本語** · [Português](../../../pt-BR/docs/conformance/RELEASE_VALIDATION.md)</sub>

<a id="release-validation"></a>

# リリース検証

> [英語版](../../../../docs/conformance/RELEASE_VALIDATION.md)の参考訳です（31/12/2026 更新）。内容が異なる場合は英語版が優先されます。識別子、コマンド、コードブロックは翻訳せずにそのまま掲載しています。

リリースの公開後、[`tools/release-validation`](../../../../tools/release-validation/README.md) は、新しいコンシューマーが行うのと同じように、公開済みパッケージを公式レジストリからインストールし、インストールされたものに対して外部適合性カタログを実行します。このページでは、それが何を示すのか、これまでに何が実行されたのか、何が対象外なのかを説明します。実行方法のリファレンスは、ツールの README です。

<a id="what-it-covers"></a>

## 対象範囲

6 つのバージョンを 9 つのレーンで検証します。31/12/2026 に公開された 4 つの SDK、WebAssembly パッケージ、CLI（[監査ドシエ](../../../../docs/conformance/AUDIT_DOSSIER.md#publication-of-31122026)）です。

| 公開済みバージョン | レーン |
|---|---|
| npm `@dcp-ai/sdk` 2.6.0 | `npm-sdk` |
| npm `@dcp-ai/wasm` 2.3.0 | `npm-wasm-node`（Node）と `npm-wasm-browser`（実際の Chrome） |
| npm `@dcp-ai/cli` 2.3.0 | `npm-cli` |
| PyPI `dcp-ai` 2.13.0 | `pypi-wheel`（wheel）と `pypi-sdist`（ソースからビルドした sdist） |
| Go モジュール `sdks/go/v2` v2.16.0 | `go` |
| crates.io `dcp-ai` 2.16.0 | `crates-default` と `crates-otlp`（`otlp` feature 付き） |

各レーンは、専用に構築した環境を持つ一時ディレクトリにパッケージをインストールし、ダウンロードしたバイト列が公開されたものであること、インストールまたはコンパイルされるものがそのバイト列であることを確認します。そのうえで初めて、次の証拠を実行します。

- **60 のカタログセル。** [適合性キット](../../../../tools/conformance/README.md)の 8 つの外部カタログを 6 つのレーン（SDK、Python の 2 レーン、Go、Rust の 2 レーン）で実行し、WebAssembly API に適用される 6 つのカタログをその 2 つのレーンで実行します。CLI のレーンにはカタログがありません。このリビジョンのカタログでは 6254 ケースになります。既定のカタログは、`dcp-jcs-v1` の正誤表 1 を確認するバージョン 1.1.0 です。以前のバージョンのキャンペーンでは、そのバージョン 1.0.0 を使いました。
- ブラウザー上の公開 API `DcpWasm` の **103 の直接ケース**。
- インストール済みの CLI に対する **CLI の 5 つのスイートのうち 4 つ**（218 テスト）と、そのネガティブコントロール。
- 同じ実行内の **58 のコントロール**。一部は合格しなければならない肯定的なコントロールです。残りは、実際のレポートを改変したコピー、反転した期待値、注入した障害、タイムアウト、ローカルの取得元で、それぞれが求められているとおりの形で拒否されなければなりません。

このツール独自のカタログや期待値は追加しません。期待値はキットのもので、このリポジトリにコミットされています。

<a id="what-a-result-means"></a>

## 結果の意味

- **PASS** には、上記のすべてが 1 回の実行で必要です。これらのアーティファクトが、これらのハッシュで、これらのレジストリから取得され、このリビジョンのキットにより、この環境で、これらのカタログに合格したことを述べます。認証ではなく、実行されなかった環境については何も述べません。
- **PARTIAL** は、失敗のなかった一部のレーンまたはカタログの選択です。診断であり、合格として報告されることはありません。
- **不一致**は、インストールされたアーティファクトが応答したものの、コミットされた期待値と一致しないことを意味します。
- **エラー**は、判定できる有効な応答がなかったことを意味します。レジストリ、ネットワーク、ツールチェーン、一致しない同一性、不完全なレポートやこの実行のものではないレポートなどが原因です。エラーがプロトコルによる拒否として数えられることはなく、合格として数えられることもありません。

パッケージをインストールして取得元を確認することは、適合性ではありません。動作についての証拠になるのは、カタログセルとブロックだけです。

このツールはプロトコルを一切変更しません。正規化プロファイル `dcp-jcs-v1`、コア、SDK、カタログは、そのまま使用します。

<a id="what-has-been-run"></a>

## これまでに実行したもの

31/12/2026 に公開された 6 つのバージョンについては、公開後の 31/12/2026 に完全なキャンペーンを 1 回実行しました。

| 項目 | 観測結果 |
|---|---|
| 結果 | PASS：60 セル（6254 ケース中 6254）、103 の直接ケース、218 の CLI テスト、ネガティブコントロール、58 のコントロール |
| モード | `locked`（コミットされたロック） |
| ホスト | Apple silicon（arm64）の macOS、Node 22.15.0、npm 11.3.0 |
| Python | CPython 3.12.2、arm64 |
| Go | go1.27.5 darwin/arm64 |
| Rust | cargo と rustc 1.93.1、aarch64 |
| ブラウザー | Google Chrome 159.0.8154.113 |
| レポート | run `d8f9388a-279a-4f9c-8c29-c0309c9a16f6`、`report.json` の SHA-256 `adafe9ae31ef29442c08ab3c827a83609e20c34a6e89aa308c64894fe088df14` |

`main` の `ceed930f` に、これらのバージョンのマニフェスト、コンシューマー、ロックを加えた状態から実行しました。ロックは直前に、レジストリから `fresh` モードで解決しました。このホストで解決し、Linux x86_64 用の Python のロックは同じホストのコンテナー（Ubuntu 24.04、CPython 3.12.3、エミュレーション）で解決しました。そこでは Python の 2 つのレーンが 16 セル中 16 セル、1682 ケースに合格しました（PARTIAL、run `35fcd879-73fd-4b78-a915-7548ecee9dbe`、`report.json` の SHA-256 `4418ac071d5dee9d24de45255af08d0ac45b2873120249db1f19338878645deb`）。

完全なキャンペーンは、31/12/2026 に GitHub でも同じ件数で合格しました。これらのバージョンを追加したプルリクエスト（#203）から、GitHub の Ubuntu 24.04 x86_64 ランナーで `locked` モードで実行しました：[Release validation #53004515765](https://github.com/dcp-ai-protocol/dcp-ai/actions/runs/53004515765)。

30/11/2026 に公開された 4 つの SDK のバージョンと、09/11/2026 に公開された 2 つのバージョンについては、01/12/2026 に GitHub で完全なキャンペーンが合格しました。ワークフローは GitHub の Ubuntu 24.04 x86_64 ランナーで、9 つのレーンすべてを `locked` モードで実行しました。

| 項目 | 観測結果 |
|---|---|
| 結果 | PASS：60 セル（6142 ケース中 6142）、103 の直接ケース、218 の CLI テスト、ネガティブコントロール、58 のコントロール |
| GitHub | [Release validation #46654084810](https://github.com/dcp-ai-protocol/dcp-ai/actions/runs/46654084810) |
| Run | `4be39866-9eb2-4244-85e9-10acb6f23177` |
| UTC | `2026-12-01T13:15:54.317Z` – `2026-12-01T13:21:32.852Z` |
| Node / npm | 22.23.5 / 10.9.9 |
| Python / pip | CPython 3.12.16 x86_64 / 25.0.1 |
| Go | 1.26.10 linux/amd64 |
| Rust | cargo / rustc 1.100.1, x86_64-unknown-linux-gnu |
| Chrome | Google Chrome 158.0.8127.36 |
| `report.json` SHA-256 | `44073487a1d0affa35b8d2e8a6206e61dfb37d2a4224ae63625d8100ca8cacce` |

その Linux x86_64 用 Python ロックは、直前に同じ種類のランナーで `fresh` モードにより解決しました（[wheel](https://github.com/dcp-ai-protocol/dcp-ai/actions/runs/46653295089)、[sdist](https://github.com/dcp-ai-protocol/dcp-ai/actions/runs/46653301103)）。これらの実行はそれぞれ 1 つのレーンを選択するもので、PARTIAL で終わります。その他のロックは、30/11/2026 に macOS arm64 上でレジストリから `fresh` モードで行った実行から得たもので、これらはキャンペーンではなく選択実行です。Python の 2 レーンと Rust の 2 レーン（`590bd5a5-01f4-4836-af65-96823114f906`、`report.json` の SHA-256 は `e2fd7e5b4edf8c9f59737dd62fedf460f339b5d7fca762262950f1f6f59c7807`）、および Go のレーン（`7f0169c8-8050-426a-b2af-f34af8e15845`、`report.json` の SHA-256 は `e17a3649ef5f312e4748f32a3f0404c029f74848b99e9b2b44d200f54b30edca`）は、40 セル中 40 セル、4135 ケースを失敗なしで実行しました（PARTIAL）。npm のロックは npm のレーンの別の実行から得たもので、変わったのは `@dcp-ai/sdk` のエントリだけです。

09/11/2026 に公開されたバージョンについては、10/11/2026 に、公開ファイルだけを含むリポジトリのコピーから、完全なキャンペーンを 1 回実行しました。

| 項目 | 観測結果 |
|---|---|
| 結果 | PASS：60 セル（6142 ケース中 6142）、103 の直接ケース、218 の CLI テスト、ネガティブコントロール、58 のコントロール |
| モード | `locked`（コミットされたロック） |
| ホスト | Apple silicon（arm64）上の macOS、Node 22.15.0、npm 11.3.0 |
| Python | CPython 3.12.2、arm64 |
| Go | go1.26.10。このホストでは `darwin/amd64` 向けにビルドします。検証された Go バイナリは amd64 です |
| Rust | cargo と rustc 1.93.1、aarch64 |
| ブラウザー | Google Chrome 157.0.8103.50。user agent は情報が削減されたもので、どのアーキテクチャーで実行されたかは示しません |
| レポート | 実行 `dfeaa975-f449-4947-8238-32bb3f372d87`、`report.json` の SHA-256 は `2b5c4c109b76038c693c73ab6485a3a3634949790fd57648637deaf9a23b7ee7` |

レポートとそのファイルはメンテナーが保管しており、リポジトリには含まれていません。

このほかに、キャンペーンではない実行として、Linux x86_64 コンテナー（Ubuntu 24.04、CPython 3.12.3、同じホスト上でエミュレーション）で、Python の 2 つのレーンを最初のカタログについて `fresh` モードと `locked` モードで実行しました。最初の Linux 用ロックはここから得たものです。

**それらのバージョンについて、GitHub での完全なキャンペーンが合格しました。** 10/11/2026（UTC では 11/11/2026）に、GitHub の Ubuntu 24.04 x86_64 ランナーで、9 つのレーンすべてを `locked` モードで実行しました。保存された証拠を独立して照合し、60 セル（6142 ケース）、ブラウザーの直接ケース 103 件、CLI テスト 218 件、正確に 4 件の失敗を要求するネガティブコントロール、および 58 のコントロールがすべて合格しました。ツールのテストも省略なしで 37/37 合格しました。

| 項目 | 観測結果 |
|---|---|
| GitHub | [Release validation #42936377966](https://github.com/dcp-ai-protocol/dcp-ai/actions/runs/42936377966) |
| Run | `29adf7d3-14a9-4ad8-b57b-d3f3e5bcc628` |
| UTC | `2026-11-11T01:06:03.656Z` – `2026-11-11T01:12:52.962Z` |
| Node / npm | 22.23.4 / 10.9.9 |
| Python / pip | CPython 3.12.16 x86_64 / 25.0.1 |
| Go | 1.26.10 linux/amd64 |
| Rust | cargo / rustc 1.99.1, x86_64-unknown-linux-gnu |
| Chrome | Google Chrome 156.0.8078.79 |
| `report.json` SHA-256 | `d0b5da90f06b204ae46677a8fbaeb54d6f3b1620c204f8aea2d33a7efedac84f` |

ワークフローは関連する PR と手動で実行され、リポジトリへの読み取りアクセスのみを持ち、公開ステップはありません。アーティファクトの保持期間は 30 日です。ダウンロードしたファイルのハッシュを独立して再計算し、ソースツリーのダイジェストが、`--clean` によるコンシューマー削除前に記録されたインストール済みツリーの検査と一致することを確認しました。削除されたファイルを再度直接検査したという意味ではありません。

<a id="running-it"></a>

## 実行方法

```bash
node --test tools/release-validation/release-validation.test.mjs
node tools/release-validation/run.mjs --python "/path/to/python3.12" --go "/path/to/go" --cargo "$(rustup which cargo)"
```

1 つ目のコマンドは外部ネットワークを使用しません（1 つのテストが、ループバックの HTTP サーバーからインデックスを配信します）。2 つ目のコマンドは npm、PyPI、Go のプロキシ、crates.io からダウンロードを行い、Chrome を必要とします。`--lane` と `--catalog` で一部だけを選択でき、その場合の結果は PARTIAL になります。CI では、*Release validation* ワークフローを手動で開始します。要件、オプション、レポートの構成は、[ツールの README](../../../../tools/release-validation/README.md) に記載されています。

サードパーティーの依存関係は、コミットされたロックから取得するか（`locked`、デフォルト）、その時点で解決します（`fresh`）。Python のロックは、macOS arm64 と Linux x86_64 の CPython 3.12 用に用意されています。それ以外のインタープリターやプラットフォームでは、Python のレーンに `fresh` が必要です。

<a id="not-covered"></a>

## 対象外

- 上記の 6 つ以外のバージョン、およびこれらのレジストリに公開されていないもの。フレームワーク統合、Docker イメージ、プロジェクトテンプレート、サービス、コントラクトです。
- 2.3.0 で新しくなった、または書き直された CLI のコマンド `init`、`sign`、`demo`。最初の 2 つのスイート `cli/__tests__/init-sign.test.mjs` は、キャンペーンに含まれていません。
- 実行されなかったオペレーティングシステム、アーキテクチャー、インタープリター、ブラウザー。具体的には、Windows と Chrome 以外のブラウザーは対象外です。
- ホスト自体のツール。npm、pip、Go、cargo、rustc、C コンパイラー、Chrome は、ホストにあるものをそのまま使用して記録するだけで、固定はしません。
- カタログ自体が対象としていない性質。その制限は、[適合性キット](../../../../tools/conformance/README.md)と[監査ドシエ](../../../../docs/conformance/AUDIT_DOSSIER.md#known-limits-and-exclusions)に記載されています。
