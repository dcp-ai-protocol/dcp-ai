<sub>[English](../../../docs/README.md) · [中文](../../zh-CN/docs/README.md) · [Español](../../es/docs/README.md) · **日本語** · [Português](../../pt-BR/docs/README.md)</sub>

<a id="documentation"></a>

# ドキュメント

> [英語版](../../../docs/README.md)の参考訳です（31/12/2026 更新）。内容が異なる場合は英語版が優先されます。識別子、コマンド、コードブロックは翻訳せずにそのまま掲載しています。

この索引は、DCP-AI のドキュメントを作業別（はじめに、アーキテクチャとセキュリティ、テスト、リファレンス、運用、仕様、
提案）に整理したものです。各レジストリのパッケージの現在のバージョンは
[公開済みバージョン](#published-versions)にあります。

<a id="published-versions"></a>

## 公開済みバージョン

31/12/2026 に確認済み。パッケージのバージョンは、DCP のワイヤーフォーマットと仕様のバージョン（2.0）とは独立しています。

| レジストリ | パッケージ | バージョン | リリースノート |
|---|---|---|---|
| npm | [`@dcp-ai/sdk`](https://www.npmjs.com/package/@dcp-ai/sdk) (TypeScript SDK) | 2.6.0 | [npm パッケージ](../../../docs/NPM_RELEASES.md) |
| npm | [`@dcp-ai/wasm`](https://www.npmjs.com/package/@dcp-ai/wasm) | 2.3.0 | [npm パッケージ](../../../docs/NPM_RELEASES.md) |
| npm | [`@dcp-ai/cli`](https://www.npmjs.com/package/@dcp-ai/cli) | 2.3.0 | [npm パッケージ](../../../docs/NPM_RELEASES.md) |
| PyPI | [`dcp-ai`](https://pypi.org/project/dcp-ai/2.13.0/) (Python SDK) | 2.13.0 | [Python のリリース](../../../docs/PYTHON_RELEASE.md) |
| Go modules | `github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2` | v2.16.0 | [Go のリリース](../../../docs/GO_RELEASE.md) |
| crates.io | [`dcp-ai`](https://crates.io/crates/dcp-ai/2.16.0) (Rust SDK) | 2.16.0 | [Rust のリリース](../../../docs/RUST_RELEASE.md) |

- 31/12/2026 に公開：`main`（`3b2f682f`）から `@dcp-ai/sdk` 2.6.0、`@dcp-ai/wasm` と `@dcp-ai/cli` 2.3.0、`dcp-ai` 2.13.0（PyPI）、Rust `dcp-ai` 2.16.0、`@dcp-ai/anthropic-mcp`、`@dcp-ai/express`、`@dcp-ai/openclaw` 2.2.0、4 つの `@dcp-ai/create-*` 2.1.0。Go v2.16.0 は `main`（`ceed930f`）の `sdks/go/v2.16.0` タグです。セッションは既定で期限切れになり、SDK は ±(2^53 − 1) を超える整数と、スキーマが定義しないメンバーのある委任状チェーンを拒否するようになりました。更新の前に[変更履歴](../CHANGELOG.md#2026-12-31-thirteen-packages)を読んでください。新しくインストールすると、CLI とアダプターは `@dcp-ai/sdk` 2.6.0 を解決します。
- 30/11/2026 に `main`（`c2cce54d`）から公開：`@dcp-ai/sdk` 2.5.0、`dcp-ai` 2.12.0、Go v2.15.0、Rust `dcp-ai` 2.15.0、および `@dcp-ai/google-a2a` 2.1.1 と `@dcp-ai/create-langchain`、`@dcp-ai/create-openai` 2.0.2。四つの SDK は鍵のローテーションの検証器を修正し（[GHSA-678r-m295-m7r5](https://github.com/dcp-ai-protocol/dcp-ai/security/advisories/GHSA-678r-m295-m7r5)、受け入れの変更）、`mpa-v1` のプロファイルによるオプトインの複数当事者による認可を追加します。Go v2.15.0 には Go 1.26 が必要です。`@dcp-ai/wasm` と `@dcp-ai/cli` は 2.2.0 のままでした。[変更履歴](../../../CHANGELOG.md#2026-11-30-security-releases)と各リリースノートを参照してください。
- 09/11/2026 に `main`（`cdb7099b`）から公開：`@dcp-ai/sdk` 2.4.0、`@dcp-ai/wasm` 2.2.0、`@dcp-ai/cli` 2.2.0、
  `dcp-ai` 2.11.0、Go v2.14.0、Rust `dcp-ai` 2.14.0。四つの SDK はオプトインの委任アドミッション、バイトからの
  アドミッション、委任状の確認応答を追加し、すべての Ed25519 検証器が P-ED-1 を適用します。これは受け入れの変更で、
  正準でないエンコーディングと小さい位数の点を拒否します。05/11/2026 の V2-2 スキーマ検証はそのままで、28/10/2026
  以降のバージョンと同様に、V2-11 の任意の副 SHA3-256 フィールドが存在すれば検証します。[変更履歴](../../../CHANGELOG.md#2026-11-09-six-releases)と各リリースノートを参照してください。
- `@dcp-ai/cli` 2.2.0 以降は `@dcp-ai/sdk` `^2.4.0` を必要とします。09/11/2026 には npm アダプターは再公開されませんでした。その `^2.2.0`
  の範囲（`@dcp-ai/express`、`@dcp-ai/openclaw`、`@dcp-ai/anthropic-mcp`、`@dcp-ai/google-a2a`）は `@dcp-ai/sdk`
  2.4.0 以降を受け入れ、インストールがそれを解決したときにだけ、P-ED-1 を含むその検査が適用されます。既存の lockfile は、
  更新するまで以前の解決を保ちます。
- 09/11/2026 の各アーカイブ内の README は自身のバージョンを示し、レジストリでの提供状況はこの表を参照するよう案内します。
  05/11/2026 以前のバージョンの注記は[変更履歴](../../../CHANGELOG.md#2026-11-05-auditable-releases)と各リリースノートに残っています。
- npm のアダプターとプロジェクト生成ツールは任意で、プロトコルのコアとは別です。正確なバージョンは、13 の npm パッケージ
  すべてを載せた [NPM_RELEASES.md](../../../docs/NPM_RELEASES.md) にあります。
- 影響を受ける以前のバージョンと更新の注意は [SECURITY.md](../../../SECURITY.md#supported-versions) に、DCP v1.0 からの移行は
  [MIGRATION_V1_V2.md](../../../docs/MIGRATION_V1_V2.md) にあります。
- どの SDK でも、`dcp-jcs-v1` が引き続き規範的なデフォルトの正規化で、`dcp-jcs-v2` の API は実験的でオプトインです。
  検証はプリンシパルへの信頼、受け入れ、認可を確立しません。
- この一覧は上の 4 つのレジストリを対象とし、コンテナイメージは対象外です。

<a id="quick-start"></a>

## クイックスタート

- [QUICKSTART.md](../../../docs/QUICKSTART.md) — SDK で証拠を作成・検証する（公開パッケージまたはリポジトリのチェックアウト）。デモは別に示しています
- [QUICKSTART_EXPRESS.md](../../../docs/QUICKSTART_EXPRESS.md) — Express ミドルウェアとの統合
- [QUICKSTART_LANGCHAIN.md](../../../docs/QUICKSTART_LANGCHAIN.md) — LangChain のツールのラップ
- [QUICKSTART_OPENAI.md](../../../docs/QUICKSTART_OPENAI.md) — OpenAI の関数呼び出し（Node SDK、Chat Completions、Python クライアントのラッパー）
- [QUICKSTART_CREWAI.md](../../../docs/QUICKSTART_CREWAI.md) — CrewAI のマルチエージェントのクルー
- [QUICKSTART_AGNO.md](../../../docs/QUICKSTART_AGNO.md) — `agno-dcp` による Agno のエージェント、チーム、ワークフロー

<a id="architecture--security"></a>
<a id="architecture-security"></a>

## アーキテクチャとセキュリティ

- [TECHNICAL_ARCHITECTURE.md](../../../docs/TECHNICAL_ARCHITECTURE.md) — システムアーキテクチャとデプロイの設計図
- [SECURITY_MODEL.md](../../../docs/SECURITY_MODEL.md) — 脅威モデル、攻撃ベクトル、防御層
- [STORAGE_AND_ANCHORING.md](../../../docs/STORAGE_AND_ANCHORING.md) — P2P ストレージと任意のブロックチェーンアンカリング
- [ARCHITECTURE.md](../../../docs/ARCHITECTURE.md) — コントリビューター向けのリポジトリの地図
- [OBSERVABILITY.md](../../../docs/OBSERVABILITY.md) — SDK からの OpenTelemetry のトレースとメトリクス

<a id="testing--assurance"></a>
<a id="testing-assurance"></a>

## テストと保証

- [tools/interop-matrix](../../../tools/interop-matrix/README.md) — 4 つの SDK 上の実際のエージェントが、互いのバンドルを、そのままの状態と転送中に改ざんした状態で署名・検証します
- [tools/difffuzz](../../../tools/difffuzz/README.md) — 4 つの V2 検証器の差分ファジング
- [tools/enterprise-rehearsal](../../../tools/enterprise-rehearsal/README.md) — 任意のエンタープライズ統合リハーサル：1 つのコミットからビルドしたパッケージ、Express と FastAPI のアプリケーション、実行前に書かれた期待値
- [tests/interop/v2](../../../tests/interop/v2/) — すべての SDK が受理または拒否しなければならない共通ベクター
- [tests/interop/candidate/phase4](../../../tests/interop/candidate/phase4/README.md) — 実験的な `dcp-jcs-v2` の生成側のクロスマトリクス（5 つの SDK）

<a id="reference"></a>

## リファレンス

- [API_REFERENCE.md](../../../docs/API_REFERENCE.md) — `main` の状態の TypeScript SDK API リファレンス
- [NIST_CONFORMITY.md](../../../docs/NIST_CONFORMITY.md) — NIST FIPS 203/204/205 への適合に関する声明
- [EU_AI_ACT_MAPPING.md](../../../docs/EU_AI_ACT_MAPPING.md) — EU AI 法（規則 (EU) 2024/1689）のログ記録、人による監督、記録保持の義務と DCP アーティファクトの対応
- [WIMSE_AIMS_MAPPING.md](../../../docs/WIMSE_AIMS_MAPPING.md) — IETF のドラフト WIMSE AIMS が求める監査記録のうち、DCP の受領書が満たすものと満たさないもの
- [MIGRATION_V1_V2.md](../../../docs/MIGRATION_V1_V2.md) — DCP v1.0 から v2.0 への移行

<a id="operations"></a>

## 運用

- [OPERATOR_GUIDE.md](../../../docs/OPERATOR_GUIDE.md) — DCP 検証サービスの運用
- [ADMISSION.md](../../../docs/ADMISSION.md) — 信頼できるプリンシパルからのバンドルだけを受け入れる方法と strict-v1 プロファイル
- [OPERATIONAL_LIMITS.md](../../../docs/OPERATIONAL_LIMITS.md) — 入力、ソース、並行性、切断、キャッシュを何が制限し、オペレーターが何を設定するか
- [AGENT_CREATION_AND_CERTIFICATION.md](../../../docs/AGENT_CREATION_AND_CERTIFICATION.md) — エージェントの作成と認証の流れ

<a id="specifications"></a>

## 仕様

- [spec/DCP-01.md](../../../spec/DCP-01.md) — アイデンティティと責任あるプリンシパルの結び付け
- [spec/DCP-02.md](../../../spec/DCP-02.md) — 意図の宣言とポリシーによる制御
- [spec/DCP-03.md](../../../spec/DCP-03.md) — 監査チェーンと透明性
- [spec/DCP-04.md](../../../spec/DCP-04.md) — エージェント間通信
- [spec/DCP-05.md](../../../spec/DCP-05.md) — エージェントのライフサイクル管理
- [spec/DCP-06.md](../../../spec/DCP-06.md) — デジタルな継承と相続
- [spec/DCP-07.md](../../../spec/DCP-07.md) — 紛争の解決と仲裁
- [spec/DCP-08.md](../../../spec/DCP-08.md) — 権利と義務の枠組み
- [spec/DCP-09.md](../../../spec/DCP-09.md) — 個人の代理と委任
- [spec/profiles](../../../spec/profiles/README.md) — 任意のプロファイル：暗号、A2A、ガバナンス、アドミッション

<a id="proposals-experimental-not-normative"></a>

## 提案（実験的、規範的ではない）

- [proposals/a2a-handshake-r2](../../../docs/proposals/a2a-handshake-r2/README.md) — 両方のエージェントを認証する、DCP-04 のハンドシェイクの改訂案。DCP-04 §3 は引き続き改訂中です
- [proposals/canonicalization-candidate](../../../docs/proposals/canonicalization-candidate/README.md) — 有効化されていない候補 `dcp-jcs-v2` と、SDK のオプトイン API。プロファイルは引き続き `dcp-jcs-v1` だけです
- [proposals/pq-required-principals](../../../docs/proposals/pq-required-principals/README.md) — 選んだプリンシパルにポスト量子の署名を求める、信頼セットのオプトインの規則の案

<a id="community--vision"></a>
<a id="community-vision"></a>

## コミュニティとビジョン

- [EARLY_ADOPTERS.md](../../../docs/EARLY_ADOPTERS.md) — アーリーアダプタープログラム、特典、条件
- [GENESIS_PAPER.md](../../../docs/GENESIS_PAPER.md) — 創設時のホワイトペーパー

---

プロトコルの仕様は [spec/](../../../spec/) を、コントリビューションのガイドラインは [CONTRIBUTING.md](../../../CONTRIBUTING.md) を参照してください。
