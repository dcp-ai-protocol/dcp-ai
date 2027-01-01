<sub>[English](../../CHANGELOG.md) · [中文](../zh-CN/CHANGELOG.md) · [Español](../es/CHANGELOG.md) · **日本語** · [Português](../pt-BR/CHANGELOG.md)</sub>

<a id="changelog"></a>

# 変更履歴

> [英語版](../../CHANGELOG.md)の参考訳です（01/01/2027 更新）。各エントリーは、`[Unreleased]` のものも含め、その時点での変更を記述したもので、現在の動作を保証するものではありません。公開済みの各バージョンは**日付のある過去の記録**です。内容が異なる場合は英語版が優先されます。

**公開済みバージョン（2026 年 10 月 26 日）。** npm（`@dcp-ai/sdk` 2.2.0 を含む 13 パッケージ）、Python `dcp-ai` 2.10.0、Go `v2.11.0`、Rust `dcp-ai` 2.11.0 が、検証器の修正、受け入れ判定、実験的なオプトイン API を含めて公開済みです。`dcp-jcs-v1` は引き続き規範的なデフォルトです。[公開済みバージョン](../../docs/README.md#published-versions)を参照してください。以下の項目は開発履歴として保持しています。`[Unreleased]` はこれらの機能が未公開であることを意味しません。2026 年 10 月 28 日の 6 つの修正リリースは[専用のセクション](#2026-10-28-sha3-patch-releases)にあります。05/11/2026 の五つのリリースは[独自のセクション](#2026-11-05-auditable-releases)にあります。09/11/2026 の六つのリリースは[独自のセクション](#2026-11-09-six-releases)にあります。30/11/2026 のセキュリティリリースは[独自のセクション](#2026-11-30-security-releases)にあります。31/12/2026 の 13 のパッケージは[独自のセクション](#2026-12-31-thirteen-packages)にあります。

このプロジェクトの重要な変更はすべてこのファイルに記録します。

形式は [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) に基づいています。

> **参考の注記（2026 年 10 月 25 日）。** 各エントリーは、`[Unreleased]` の後続のエントリーも含め、変更をそれが行われた
> 時点のとおりに記述しています。そこでは、後のエントリーが前のエントリーを補足したり置き換えたりすることが
> あります。エントリーは現在の動作も、パッケージのバージョンがレジストリで入手できることも保証しません。現在の動作に
> ついては、[README](../../README.md)、[ドキュメント](../../docs/README.md)、[仕様](../../spec/README.md)、
> [API リファレンス](../../docs/API_REFERENCE.md)を参照してください。

<a id="2026-12-31-thirteen-packages"></a>

## [2026-12-31] 13 のパッケージ

31/12/2026 に `main` から公開しました。10 の npm パッケージ、PyPI パッケージ、crate は `3b2f682f` から、Go モジュールは `ceed930f`（#202）の `sdks/go/v2.16.0` タグとして公開しました。npm の tarball は公開前にテストしたファイルそのものです。PyPI のファイルと crate はリリースワークフローがビルドしたもので、そのコミットのファイルを含みます。現在のバージョンは[公開済みバージョン](../../docs/README.md#published-versions)に、レジストリの識別子は[監査資料](../../docs/conformance/AUDIT_DOSSIER.md#publication-of-31122026)にあります。それぞれの変更の全体は `[Unreleased]` で説明しています。そのエントリーは公開前に書かれたもので、これらのパッケージの変更を準備済みまたは未公開と記載していても、これらのバージョンには含まれています。

| パッケージ | 公開版 | 以前の版 |
|---|---|---|
| `@dcp-ai/sdk` | 2.6.0 | 2.5.0 |
| `dcp-ai` (PyPI) | 2.13.0 | 2.12.0 |
| Go `sdks/go/v2` | v2.16.0 | v2.15.0 |
| Rust `dcp-ai` | 2.16.0 | 2.15.0 |
| `@dcp-ai/wasm` | 2.3.0 | 2.2.0 |
| `@dcp-ai/cli` | 2.3.0 | 2.2.0 |
| `@dcp-ai/anthropic-mcp`, `@dcp-ai/express`, `@dcp-ai/openclaw` | 2.2.0 | 2.1.0 |
| `@dcp-ai/create-crewai`, `@dcp-ai/create-express` | 2.1.0 | 2.0.1 |
| `@dcp-ai/create-langchain`, `@dcp-ai/create-openai` | 2.1.0 | 2.0.2 |

- **動作の変更：セッションは既定で期限切れになります。** マニフェストに `session_expires_at` がない場合、SDK の V2 バンドルに署名する関数は、署名の時刻にバンドルのセキュリティ階層の既定の期間を足した値を書き込みます。`routine` は 24 時間、`standard` は 4 時間、`elevated` は 1 時間、`maximum` は 15 分です。その後、検証器はバンドルを拒否します。これまでは終わりがありませんでした。受領書のように後で検証する証拠に署名するときは、期限なしを指定してください：`sessionExpiresAt: null` (TypeScript, WASM)、`session_expires_at=None` (Python)、`v2.WithoutSessionExpiry()` (Go) または `sign_bundle_v2_without_session_expiry` (Rust)。発行済みのバンドルは、これまでどおり検証されます。Go の `v2.SignBundleV2` はオプションを受け取るようになったため、以前の型の関数値には代入できません。
- **受理の変更：±(2^53 − 1) を超える整数。** SDK の正規化関数と検証器は、小数と同じようにこれを拒否します（`dcp-jcs-v1` の[正誤表 1](../../spec/CANONICALIZATION_PROFILE.md#8-errata)）。このような整数の読み方は言語ごとに異なっていたため、ある SDK で作った署名が別の SDK で失敗することがありました。以前にこのような整数を含めて署名した成果物は、検証に通らなくなります。大きな整数は 10 進の文字列で運んでください。ほかの正規化されたバイトは変わりません。
- **受理の変更：委任状チェーン。** `verifyMandateChain`（Python、Go、Rust 版も同様）は、委任状、その `sub_delegation`、または `authority_scope` のエントリーに、スキーマが定義しないメンバーがあるチェーンを拒否します。これまでは無視されていたため、別の名前で書かれた制限は誰も拘束しませんでした。スキーマに従うチェーンに影響はありません。
- **動作の変更：オーディエンスの結び付けには `verifier_id` が必要です。** `require_audience_binding` があって `verifier_id` のない検証ポリシーは、どの検証器に結び付けられたバンドルも受け入れていました。今後は、設定エラーになります。
- **受理の変更：緊急失効の秘密。** `verifyEmergencyRevocationSecret`（Python、Go、Rust 版も同様）は、生成関数が書き出す 64 文字の小文字の 16 進数だけを受け入れます。これまでは、同じ秘密の別の書き方も受け入れていました。
- **受理の変更：`shamirReconstruct`（TypeScript）。** 重複したインデックス、1 から 255 の範囲外のインデックス、空のシェア、`Uint8Array` でないデータに対してエラーを投げます。新しい第 2 引数でしきい値を渡すと、それより少ないシェアに対しても投げます。これまでは、その一部で誤った秘密が返っていました。
- **動作の変更：未知の階層名（Python、Go、Rust）。** `generate_session_expiry` と `GenerateSessionExpiry` は、14400 秒ではなく `elevated` の期間（3600 秒）を与えます。TypeScript はすでにそうしていました。
- **動作の変更：独自のポリシーにはそのハッシュが必要です（`@dcp-ai/anthropic-mcp`）。** 独自の `decide` を使い、`appliedPolicyHash` を渡さない `withDcpReceipt` は、ツールをラップするときにエラーを投げます。これまでの受領書は、呼び出しを決定していない既定のポリシーを示していました。
- **追加：記録された決定。** Express と FastAPI のミドルウェアと OpenClaw の検証ツールは、アドミッションを行わない場合も、検証済みバンドルのポリシー決定（`recordedDecision`、`recorded_decision`）を公開します。検証済みのバンドルが `block` を記録していることもあります。
- **修正：`PQCheckpointManager`（TypeScript、Python）** は、それぞれの監査イベントを 1 つのチェックポイントで覆います。これまでは、チェックポイントの署名中に記録されたイベントは、どのチェックポイントにも覆われませんでした。
- **修正：誤った長さ（Go）。** `MlKem768Provider.Decapsulate` は 1088 バイトでない暗号文に対して、`SignObject` は 64 バイトでない秘密鍵に対して、エラーを返します。`v2.DecryptMessage` は、`iv` が 12 バイトでないメッセージに対してエラーを返します。これまでは、3 つとも panic していました。
- **修正：より大きなバッファの中にある鍵更新用の秘密（Go）。** `v2.DeriveRekeyedSessionKey` は、呼び出し元のバッファで秘密の後ろに書き込まなくなりました。導出される鍵は同じです。
- **修正：短い秘密鍵（Rust）。** `sign_object` は 32 バイト未満の秘密鍵に対してエラーを返します。これまでは panic していました。
- **依存関係（Go）。** OpenTelemetry Go v1.48.0 は、OTLP HTTP エクスポーターの [GHSA-49pp-h3pg-v763](https://github.com/advisories/GHSA-49pp-h3pg-v763)、[GHSA-fjhj-hvgg-j937](https://github.com/advisories/GHSA-fjhj-hvgg-j937) と [GHSA-g3pw-h497-xqr9](https://github.com/advisories/GHSA-g3pw-h497-xqr9)（いずれも中程度）を修正します。SDK がこれらをコンパイルするのは、ビルドタグ `otlp` を使うときだけです。`golang.org/x/crypto` は v0.59.0 になります。Go の最低バージョンは 1.26 のままです。
- **依存関係（Python）。** `fastapi` extra は `opentelemetry-api` 1.46.0 を除外します。このバージョンでは、FastAPI アプリへのすべてのリクエストが 500 を返していました。
- **CLI とスターター。** `dcp-ai init` は本物の Ed25519 と ML-DSA-65 の鍵と署名付きの記録を作り、`dcp-ai sign` は検証器が受け入れるバンドルに署名し、新しい `dcp-ai demo` は、呼び出しごとに受領書に署名する MCP サーバーを作り、実行し、検証します。4 つの `@dcp-ai/create-*` パッケージは、プレースホルダーではなく本物の鍵で署名し検証するプロジェクトを作ります。
- **`@dcp-ai/openclaw`。** `dcp_sign_bundle` が署名する PQ チェックポイント付きのバンドルが検証に通ります。これまでは 1 つも通りませんでした。それぞれの意図は独自の監査チェーンを持ちます。
- **`@dcp-ai/anthropic-mcp` も更新してください。** 2.2.0 は最初に公開されました。`@dcp-ai/sdk` 2.6.0 では、2.1.0 の受領書が階層の既定の期間の後に期限切れになるためです。
- **変更なし。** ワイヤーフォーマット、署名、既存のプロファイル、実験的なオプトイン `dcp-jcs-v2` API。`@dcp-ai/google-a2a`、`@dcp-ai/autogen`、`@dcp-ai/w3c-did` に新しいバージョンはありません。

<a id="2026-11-30-security-releases"></a>

## [2026-11-30] セキュリティリリース

30/11/2026 に `main`（`c2cce54d`、#158 と #159）から公開しました。npm の tarball は公開前にテストしたファイルそのものです。PyPI の sdist はテストしたファイルで、リリースワークフローが再構築した wheel がテストしたものと異なるのは `WHEEL` と `RECORD` だけです。リリースワークフローが再構築した crate はテストしたファイルを含み、その commit を示す `.cargo_vcs_info.json` を追加します。Go モジュールは `main` 上の `sdks/go/v2.15.0` タグで、テストしたモジュールと同じ `h1` を持ちます。鍵のローテーションの修正は [GHSA-678r-m295-m7r5](https://github.com/dcp-ai-protocol/dcp-ai/security/advisories/GHSA-678r-m295-m7r5) です。[公開済みバージョン](../../docs/README.md#published-versions)を参照してください。

| パッケージ | 公開 | 以前 |
|---|---|---|
| `@dcp-ai/sdk` | 2.5.0 | 2.4.0 |
| `dcp-ai` (PyPI) | 2.12.0 | 2.11.0 |
| Go `sdks/go/v2` | v2.15.0 | v2.14.0 |
| Rust `dcp-ai` | 2.15.0 | 2.14.0 |
| `@dcp-ai/google-a2a` | 2.1.1 | 2.1.0 |
| `@dcp-ai/create-langchain`, `@dcp-ai/create-openai` | 2.0.2 | 2.0.1 |

- **追加（オプトイン）。** TypeScript、Python、Go、Rust の SDK における、[`mpa-v1` のプロファイル](../../spec/profiles/multi-party/README.md)による複数当事者の認可：判断を行う評価（`evaluateMultiPartyAuthorization`、`evaluate_multi_party_authorization`、`EvaluateMultiPartyAuthorization`）、オペレーターのポリシーセットの読み込み、レコードを組み立てて署名する関数。`@dcp-ai/sdk` は複数当事者の関数を初めてエクスポートします。`[Unreleased]` を参照してください。
- **修正。** TypeScript SDK：`canonicalizeV2` は配列の穴を `null` として書きます。以前のバージョンは、穴（`[1, , 3]`、`new Array(3)`、`delete` で取り除いた要素）についてカンマの間に何も書かず、その出力は JSON ではありませんでした（`[,]` は `[]` になりました）。JSON から読んだ値については検証の結果は変わりません。以前のバージョンが穴のある値に対して計算したハッシュは、メモリ上のその値とはもう一致しません。その値の JSON とは一度も一致していませんでした。`[Unreleased]` を参照してください。
- **修正と受理の変更。** 鍵のローテーションのレコード：`verifyKeyRotation`（TypeScript）、`verify_key_rotation`（Python、Rust）、`VerifyKeyRotation`（Go）は、鍵が正規の base64 で、署名された kid がその鍵から導出されている場合にだけそれぞれの鍵を有効とし、レコードの `new_key` は検証した鍵と一致する場合にだけ有効とします。以前のバージョンでは、`new_key` を別の鍵に差し替え、その鍵で署名した所持証明を付けたレコードが検証を通っていました。kid が鍵から導出されていないレコード、および `new_key` がない、または検証した鍵と一致しないレコードは、有効ではなくなりました。`createKeyRotation` とその各 SDK 版で、鍵から導出した kid を使って作成したレコードには影響しません。Go と Rust の `CreateKeyRotation` と `create_key_rotation` は、新しいプロバイダーのものではない新しい鍵のアルゴリズムを拒否します。`[Unreleased]` を参照してください。
- **非推奨。** `verify_multi_party_authorization`（Python、Rust）と `VerifyMultiPartyAuthorization`（Go）は、パラメーターと結果はそのままです。レコードの形を確認するだけで、署名を 1 つも検証しません。形の確認には `check_multi_party_authorization_structure` / `CheckMultiPartyAuthorizationStructure` を、判断には上記の評価を使ってください。
- **Go。** v2.15.0 には Go 1.26 以降（v2.14.0 とそれ以前のリリースには Go 1.25）と、v1.47.0 の OpenTelemetry Go（`otel`、`otel/metric`、`otel/sdk`、`otel/sdk/metric`、`otel/trace`。OTLP HTTP エクスポーターは v1.46.0 のまま）が必要です。v1.47.0 は [GHSA-q7gw-24fr-5p69](https://github.com/advisories/GHSA-q7gw-24fr-5p69)（CVE-2026-128085）を修正します。SDK はこれらのモジュールを、オプションのテレメトリーブリッジ（ビルドタグ `otlp`）にだけコンパイルします。`SDKVersion` は `2.15.0` です。
- **これらのパッケージには含まれないもの。** 09/11/2026 の公開以降に 4 つの SDK、`@dcp-ai/google-a2a`、2 つのひな形のテンプレート以外で行われた変更（リファレンスサーバーとサービス、`lib/`、CI、仕様など）は、リポジトリのソースにあり、レジストリのパッケージにはありません。
- **お知らせ。** A2A ハンドシェイクを定める [DCP-04 §3](../../spec/DCP-04.md#3-handshake-protocol) は改訂中です。4 つの SDK の A2A 関数は変わらず、相手方を認証しません。`[Unreleased]` を参照してください。
- **`@dcp-ai/google-a2a` 2.1.1。** README とソースのコメント（型宣言にも含まれます）が変わります。DCP-04 の A2A セッションを所持証明の手段として挙げなくなりました（上記のお知らせを参照）。JavaScript は変わりません。パッケージには 4 つの翻訳版 README が含まれなくなりました。これらはリポジトリの `i18n/` にあります。
- **`@dcp-ai/create-langchain` と `@dcp-ai/create-openai` 2.0.2。** 生成するプロジェクトの `canonicalize` は、`JSON.stringify` と同じく、配列の穴と `undefined` を `null` として書き、値が `undefined`、関数、シンボルであるオブジェクトのメンバーを省きます。2.0.1 はカンマの間に何も書いておらず、`[,]` は `[]` に、そのようなメンバーは `"a":undefined` になっていました。`[Unreleased]` を参照してください。
- **変更なし。** ワイヤーフォーマット、署名、既存のプロファイル、`dcp-jcs-v1`、実験的なオプトイン `dcp-jcs-v2` API。`@dcp-ai/wasm` 2.2.0、`@dcp-ai/cli` 2.2.0、その他の npm アダプターには新しいバージョンはありません。CLI の新しいインストールでは `^2.4.0` の範囲により、アダプターの新しいインストールでは `^2.2.0` の範囲により、`@dcp-ai/sdk` 2.5.0 が解決されます。

<a id="2026-11-09-six-releases"></a>

## [2026-11-09] 六つのリリース

09/11/2026 に `main`（`cdb7099b`、#140）から公開されました。npm の tarball は公開前にテストしたファイルそのもので、`sha512` の完全性も同じです。PyPI の wheel と sdist、および crate はリリースワークフローが `main` から再ビルドしたもので、テスト済みの成果物と同じソースファイルを含みます（Python のファイルが異なるのはメタデータだけで、Metadata-Version 2.5、hatchling 1.33.0、再計算された RECORD です。crate には `main` を示す `.cargo_vcs_info.json` が加わります）。Go モジュールは `main` 上のタグ `sdks/go/v2.14.0` で、テスト済みのモジュールと同じファイル、同じ `h1` を持ちます。[公開済みバージョン](../../docs/README.md#published-versions)を参照してください。

| パッケージ | 公開 | 以前 |
|---|---|---|
| `@dcp-ai/sdk` | 2.4.0 | 2.3.0 |
| `dcp-ai` (PyPI) | 2.11.0 | 2.10.2 |
| Go `sdks/go/v2` | v2.14.0 | v2.13.0 |
| Rust `dcp-ai` | 2.14.0 | 2.13.0 |
| `@dcp-ai/wasm` | 2.2.0 | 2.1.3 |
| `@dcp-ai/cli` | 2.2.0 | 2.1.1 |

- **追加（オプトイン）。** TypeScript、Python、Go、Rust の SDK における委任アドミッション、バイトからのアドミッション、委任状の確認応答、および WASM の生のエクスポート `wasm_canonicalize_v2_result`。`[Unreleased]` を参照してください。
- **受理の変更。** 4 つの SDK、WASM のビルド、`dcp-ai verify` における Ed25519 P-ED-1：正準なエンコーディングでない、または位数が 8 を割り切る公開鍵や R は拒否されます。失敗する証拠はそのまま保管してください。鍵が P-ED-1 を満たす場合は同じ鍵で署名し直し、正準でない公開鍵はローテーションし、小さい位数の鍵は置き換えてください。
- **修正。** WASM の `hashObject` と `deriveKid` は、エラーの封筒を値として返す代わりに例外を投げ、`canonicalize` は `{ error: … }` という値をエラーと区別します。Go は SLH-DSA-192f の鍵をパニックなしで読み込みます。
- **パッケージングと依存関係。** `@dcp-ai/wasm` のバイナリはビルドした人のローカルパスを含まずにビルドされ、公開前のゲートがパッケージ内のファイルを確認します。`@dcp-ai/cli` は `LICENSE` を含み、`@dcp-ai/sdk` `^2.4.0` を必要とし、自身のバージョンを `package.json` から読みます。Rust の `otlp` フィーチャーは `anyhow` 1.0.103 以降と `tokio` 1.53.3 以降を必要とします（RUSTSEC-2026-0190、RUSTSEC-2026-0386）。デフォルトと `wasm` のビルドはどちらも選択しません。
- **変更なし。** ワイヤーフォーマット、署名、プロファイル、`dcp-jcs-v1`、実験的なオプトイン `dcp-jcs-v2` API。npm アダプターには新しいバージョンはありません。`@dcp-ai/express` 2.1.0 は公開済みのファイルのままで、そこに `LICENSE` は含まれません。新しいインストールでは `^2.2.0` の範囲により `@dcp-ai/sdk` 2.4.0 が解決されます。`integrations/express` に追加した `LICENSE` ファイルはリポジトリ内にだけあります。

<a id="2026-11-05-auditable-releases"></a>

## [2026-11-05] 監査可能なリリース

監査可能な候補としてレビューした後、05/11/2026 に公開されました。npm の tarball は公開前にテストしたファイルそのものです。PyPI の wheel と sdist、および crate はリリースワークフローが `main` から再ビルドしたもので、テスト済みの成果物と同じファイルを含みます（crate の `.cargo_vcs_info.json` は `main` を示します）。Go モジュールは `main` 上のタグ `sdks/go/v2.13.0` です。[公開済みバージョン](../../docs/README.md#published-versions)を参照してください。

| パッケージ | 公開 | 以前 |
|---|---|---|
| `@dcp-ai/sdk` | 2.3.0 | 2.2.1 |
| `dcp-ai` (PyPI) | 2.10.2 | 2.10.1 |
| Go `sdks/go/v2` | v2.13.0 | v2.11.1 |
| Rust `dcp-ai` | 2.13.0 | 2.11.1 |
| `@dcp-ai/wasm` | 2.1.3 | 2.1.1 |

- **内容。** 公開済みバージョンの後に `main` で行われた SDK の変更（#103、#106、#107、#112、#116〜#119）。`[Unreleased]`、各パッケージの README、[npm](../../docs/NPM_RELEASES.md)、[Python](../../docs/PYTHON_RELEASE.md)、[Go](../../docs/GO_RELEASE.md)、[Rust](../../docs/RUST_RELEASE.md) のリリースノートに記載されています。
- **受け入れの変更。** すべての V2 検証器が V2-2 のスキーマ検証を実行するため、以前は受け入れられていたスキーマ上無効なバンドルは `schema: <pointer> <keyword>` 診断で失敗します。Go の `v2.VerifyPayloadHash` は、`SignPayload` が書き込む接頭辞付きのハッシュだけを受け入れます。委任状の有効性ヘルパーは一つの契約に従い、委任状チェーンはドメインを繰り返すルート委任状を拒否します。WASM の `dualMerkleRoot` は V2-11 に従います。以前に計算されたルートは記録されたまま保持されます（[移行](../../docs/NPM_RELEASES.md#migrating-dualmerkleroot-results)）。
- **変更なし。** ワイヤーフォーマット、署名、プロファイル、規範的なデフォルトとしての `dcp-jcs-v1`、実験的なオプトイン `dcp-jcs-v2` API。
- **パッケージング。** npm の tarball、wheel、sdist、crate に Apache-2.0 の `LICENSE` が含まれるようになりました。Go モジュールの zip にはすでに含まれていました。
- **CLI とアダプター。** `@dcp-ai/cli` と npm アダプターには新しいバージョンはありません。`@dcp-ai/sdk` 2.3.0 に対して何を確認したかは [npm パッケージ](../../docs/NPM_RELEASES.md#cli-and-adapters)に記載しています。
- **以前の候補。** これらのバージョンは、下記の 30/10/2026 の候補（Go v2.12.0、Rust 2.12.0、`@dcp-ai/wasm` 2.1.2）を置き換えます。これらは公開されず、その番号は再利用されません。
- **パッケージの README。** 公開済みの各アーカイブに含まれる README は公開前に準備したもので、「prepared, not published」と記載しています。公開済みのアーカイブは変更できません。このリポジトリの README が公開済みのバージョンを説明します。

<a id="prepared-not-published-go-v2120-rust-2120-and-dcp-aiwasm-212"></a>

## 準備済み・未公開: Go v2.12.0、Rust 2.12.0、`@dcp-ai/wasm` 2.1.2

30/10/2026 にリポジトリで準備済みで、**公開されていません**。`sdks/go/v2.12.0` タグは存在せず、crates.io と npm にもこれらのバージョンはありません。準備の時点では、[公開済みバージョン](../../docs/README.md#published-versions)とインストールコマンドは当時のレジストリのバージョン（Go `v2.11.1`、Rust `dcp-ai` 2.11.1、`@dcp-ai/wasm` 2.1.1）を示していました。現在のものは[公開済みバージョン](../../docs/README.md#published-versions)にあります。変更内容は `[Unreleased]` と、[Go](../../docs/GO_RELEASE.md)、[Rust](../../docs/RUST_RELEASE.md)、[npm](../../docs/NPM_RELEASES.md) のリリースノートに記載されています。

- **Go v2.12.0：** `v2.VerifyPayloadHash` の受け入れの変更（`SignPayload` の出力を受け入れ、接頭辞のないダイジェストを拒否する。確認するのはハッシュだけ）と、追加された `v2.RawAuditEventV2`。`SDKVersion` は `2.12.0` です。
- **Rust `dcp-ai` 2.12.0：** 追加された `v2::types::RawAuditEventV2` と `RawAuditEventError`、および `wasm` フィーチャー使用時の修正済み `wasm_dual_merkle_root`。テレメトリーはパッケージのバージョンを読み取ります。
- **`@dcp-ai/wasm` 2.1.2：** `dualMerkleRoot` と `wasm_dual_merkle_root` が V2-11 の二重マークルルートを計算します。JavaScript API の追加はありません。
- 実験的候補の新しいテスト（ゲート 7）はどのデフォルトも変更しません。`dcp-jcs-v1`、プロファイル、ワイヤーフォーマット、依存関係、暗号は変わりません。3 つのパッケージには翻訳版 README が含まれなくなりました。これらは `i18n/` にあります。

> **注記（05/11/2026）。** これらの候補は 30/10/2026 のもので、公開されませんでした。`main` のその後の変更、つまり
> すべての V2 検証器での V2-2 のスキーマ検証（#116）と委任状チェーンの確認（#117〜#119）は含みません。
> [05/11/2026 のリリース](#2026-11-05-auditable-releases)はこれらの変更を含み、これらの候補を
> 置き換えます。`main` のマニフェストはそのリリースのバージョン番号を記載しており、2.12.0 と 2.1.2 は再利用されません。
> [監査資料](../../docs/conformance/AUDIT_DOSSIER.md#artifacts)を参照してください。

<a id="2026-10-28-sha3-patch-releases"></a>

## [2026-10-28] SHA3 の修正リリース

2026 年 10 月 28 日に公開：npm の `@dcp-ai/sdk` 2.2.1、`@dcp-ai/wasm` 2.1.1、`@dcp-ai/cli` 2.1.1、PyPI の `dcp-ai` 2.10.1、Go モジュール `v2.11.1`（タグ `sdks/go/v2.11.1`）、crates.io の Rust `dcp-ai` 2.11.1。その他の 10 の npm パッケージは変わりません。[公開済みバージョン](../../docs/README.md#published-versions)と、[npm](../../docs/NPM_RELEASES.md)、[Python](../../docs/PYTHON_RELEASE.md)、[Go](../../docs/GO_RELEASE.md)、[Rust](../../docs/RUST_RELEASE.md) のリリースノートを参照してください。

<a id="secondary-sha3-256-verification"></a>

### 二次 SHA3-256 の検証

- **受け入れの変更：二次の SHA3-256 フィールドは、存在する場合に検証されます**（2026 年 10 月 27 日に開発）。
  TypeScript、Python、Go、Rust の V2 検証器と、Rust SDK からの WASM ビルドは、`spec/VERIFICATION.md` の V2-11 と
  2026 年 10 月 27 日の正誤のとおり、`audit_merkle_root_secondary`（一次と同じ方法で作る SHA3-256 の木。空の記録では
  `sha3-256:` に 64 個のゼロを続けた値）、各 `prev_hash_secondary`（最初のエントリーでは `"GENESIS"`、以降はバンドルに
  含まれているとおりの直前のエントリーの SHA3-256）、各 `intent_hash_secondary`（インテントのペイロードの SHA3-256）を
  確認するようになりました。存在しないフィールドは要求されないため、検証済みのバンドルが完全な二次チェーンを持たない
  こともあります。存在するフィールドが `null`、文字列でない、または誤っている場合は拒否されます。受け入れと実験的な
  候補の経路もこれらの確認を再利用します。API、結果のフィールド、正規化、`hash_alg` の扱いは変わりません。
  `prev_hash_secondary` のスキーマのパターンは、OpenClaw が最初のエントリーに書く `"GENESIS"` も受け入れます。共有
  ベクター：`tests/interop/v2/secondary_sha3_vectors.json`。以前のバージョンはこれらのフィールドを確認しません。 公開済みのアダプター `@dcp-ai/express`、`@dcp-ai/openclaw`、`@dcp-ai/anthropic-mcp`、`@dcp-ai/google-a2a` 2.1.0 は再公開していません。これらは `@dcp-ai/sdk` `^2.2.0` に依存しており、ロックファイルが `@dcp-ai/sdk` 2.2.1 以降を解決すると二次の確認が行われます。

<a id="package-metadata"></a>

### パッケージのメタデータ

- `@dcp-ai/cli` 2.1.1 は `@dcp-ai/sdk` `^2.2.1` を必要とし、`dcp-ai --version` は古い `1.0.0` ではなく `2.1.1` を表示します。
- テレメトリーは新しいバージョンを報告します：Go の `SDKVersion` は `2.11.1`。TypeScript、Python、Rust の SDK は自身のパッケージのバージョンを読み取ります。

## [Unreleased]

<a id="security"></a>

### セキュリティ

- **SDK：検証は、値がない場合に受け入れず拒否します**（`main` のソースで、31/12/2026 の公開より後に追加され、その公開には含まれません。
  バージョンの変更もありません）。一部の検証は、依存する値をアプリケーションが持っていない場合（たとえば検索で何も見つからなかった後）
  でも成功することがありました。**動作の変更：** これらは失敗するようになりました。

  - **所持証明**（`verifyRegistrationPoP` とその移植版、4 つの SDK と `@dcp-ai/wasm`）：チャレンジがない場合、または `kid`、
    `agent_id`、`timestamp`、`nonce` のいずれかがない、もしくは空の場合。Rust と `@dcp-ai/wasm` は、メンバーがない場合はすでに拒否して
    いましたが、空の場合は拒否していませんでした。
  - **A2A の再開証明**（`verifyResumeProof` とその移植版、TypeScript、Python、Go）：32 バイトの鍵を持たないセッションの場合。
    TypeScript の `createSession` は、Python や Go と同じように 32 バイトを要求するようになりました。
  - **ブラインド化 RPR**（`verifyBlindedRpr` とその移植版、4 つの SDK）：完全な RPR に `human_id` がない場合。
  - **セッションの有効期限**（Go、`v2.IsSessionExpired`）：RFC 3339 の日時でない値は、ほかの SDK と同じように期限切れとして扱います。
  - **マンデートの失効**（`revokeDelegation` とその移植版、4 つの SDK）：マンデートに `mandate_id` がない場合、`revoked` は `false` に
    なります。Go では、記録先がない場合も同じです。これまで、Python は `mandate_id` がないと `KeyError` を
    送出し、Go はマップが `nil` だと panic していました。

  また Go では、セッション、署名、記録、チャレンジ、bundle が `nil` の場合、`v2.EncryptMessage`、`v2.DecryptMessage`、
  `v2.CompositeVerify`、`v2.VerifyKeyRotation`、`v2.GenerateRegistrationPoP`、`v2.SignBundleV2` がエラーを返し、`v2.NeedsRekeying` は
  `nil` のセッションに対して `false` を返します。これまでは panic していました。4 つの SDK の `verifySignedBundle`（V1）の
  コメントは、公開鍵がない場合は bundle 自体の中の鍵を使い、それは誰が署名したかの証明にならないことを説明するようになりました。ワイヤーフォーマット、署名、
  `dcp-jcs-v1` は変わりません。

- **リファレンスゲートウェイ：1 つの bundle の検証にかかる処理に上限を設けました**（`main` のソースのみで、公開済みの
  どのバージョンにも含まれません。バージョン番号は変わりません）。bundle が持つ PQ チェックポイントは、1 つごとに検証
  する複合署名が 1 つ増えます。`POST /verify`、`POST /v2/bundle/verify`、`POST /v2/admit` は、PQ チェックポイントを 16
  個より多く持つ bundle、またはマニフェストに 16 個より多く列挙する bundle を、何も検証する前に 413 で拒否するようにな
  りました（上限は `MAX_PQ_CHECKPOINTS` で変更できます）。また、読み込むボディは 1 MB ではなく最大 512 KiB になりまし
  た。elevated と maximum のティアは監査エントリーごとにチェックポイントを 1 つ作るため、そこで 16 個を超えるアクション
  を持つ意図には、より高い上限が必要です。ML-DSA-65 で署名した bundle は約 35 KB、SLH-DSA-192f で署名したものは約
  250 KB です。**動作の変更：** この 3 つのルートでは、それより大きいボディやそれより多くのチェックポイントを持つ
  bundle には 413 が返ります。ほかのルートは 1 MB のままです。SDK、スキーマ、ワイヤーフォーマット、`dcp-jcs-v1` は変わ
  りません。

- **Go SDK で OpenTelemetry Go v1.48.0 を使用**（`main` のソースコード、公開バージョンには含まれません。バージョンの変更はありません）。
  5 つの `go.opentelemetry.io/otel` モジュールは v1.47.0 から、2 つの OTLP HTTP エクスポーターは v1.46.0 から移行します。
  エクスポーターに影響する [GHSA-49pp-h3pg-v763](https://github.com/advisories/GHSA-49pp-h3pg-v763)、
  [GHSA-fjhj-hvgg-j937](https://github.com/advisories/GHSA-fjhj-hvgg-j937)、
  [GHSA-g3pw-h497-xqr9](https://github.com/advisories/GHSA-g3pw-h497-xqr9)（いずれも深刻度は中）を修正します。
  SDK はこれらのモジュールをオプションのテレメトリブリッジ（ビルドタグ `otlp`）にのみコンパイルします。
  `golang.org/x/crypto` は v0.55.0 から v0.59.0 に上がります。Go の最小バージョンは 1.26 のままです。v2.15.0 は以前のバージョンのままです。

- **失効サービス：壊れた状態ファイルは、行を失う代わりに起動を止めます**（`main` のソースのみで、公開済みのどのバージョンにも
  含まれません。バージョン番号は変わりません）。サービスは起動時に `REVOCATION_STATE_PATH` のファイルを再生する際、読めない行を
  その位置にかかわらず飛ばし、続く圧縮がその行をファイルから永久に削除していました。そのため、その行にあった失効は適用され
  なくなりました。読めても使えない行（たとえば、エージェントを登録した行がない更新）は、毎回の起動を失敗させていました。現在は、
  最終行より前の行が読めない場合（JSON でない、または UTF-8 でない）や、サービスが使える記録でない場合、サービスはファイルと行を
  示すエラーを出して起動を拒否し、ファイルはそのまま残します。途中で切れた書き込みが残す不完全な最終行は、確認応答されたことが
  ないため、これまでどおり警告を出して破棄します。失敗した、または完了しなかった書き込みはファイルから切り詰められ、その
  リクエストには 500 が返ります。圧縮のリネームの後には、ディレクトリを同期します。**動作の変更：** 最終行より前に壊れた行が
  ある状態ファイルは読み込まれなくなります。オペレーターは、その行を修復するか、バックアップからファイルを復元してから、
  サービスを再起動します。

- **SDK の bundle 署名関数：セッションは既定で、bundle のセキュリティ階層の既定の期間が過ぎると期限切れになります**
  （`main` のソースのみで、公開済みのどのバージョンにも含まれません。各 SDK の次のマイナーバージョンに含まれ、バージョン
  番号はまだ変わりません）。V2 の bundle 署名関数は、呼び出し側が渡したときにしか `session_expires_at` を書かなかった
  ため、既定値で署名された bundle のセッションには終わりがありませんでした。
  `signBundleV2` と `signBundleV2ClassicalOnly`（TypeScript）、`sign_bundle_v2` と `sign_bundle_v2_classical_only`
  （Python）、`SignBundleV2`（Go）、`sign_bundle_v2`（Rust）、`signBundle` と `wasm_sign_bundle` エクスポート（WASM）は、
  `session_expires_at` のないマニフェストに、署名時刻に既定の期間を加えた値を与えるようになりました。この期間は、検証者
  と同じように意図とポリシー決定から計算したセキュリティ階層（パスポートの `risk_tier` ではありません。DCP-09 のチェー
  ンによる階層の下限は数えません）のもので、routine は 86400 s、standard は 14400 s、elevated は 3600 s、maximum は
  900 s です。`session_issued_at` は署名時刻です。マニフェストにある有効期限や署名関数に渡された有効期限は、これまでど
  おり保持されます。マニフェストのセッションのフィールドが空または null の場合は、Go ですでにそうだったように、すべての
  SDK で存在しないものとして扱われます。有効期限なしで署名するには、`sessionExpiresAt: null`（TypeScript と WASM）、
  `session_expires_at=None`（Python、これまでどおり）、`v2.WithoutSessionExpiry()`（Go、新しい可変長引数のオプション。
  そのため、旧 `SignBundleV2` の型を持つ関数値はもう一致しません）、`sign_bundle_v2_without_session_expiry`（Rust）、
  または `wasm_sign_bundle_without_session_expiry`（WASM）を使います。
  `dcp sign-bundle --composite` は既定の有効期限で署名し、`--no-session-expiry` を受け付けます。既定の期間は 900 s を
  下回らないため、`strict-v1`（最大 300 s）のもとでは、実装
  者ガイドに今回記したとおり、署名者は引き続き 300 s 以下の有効期限を渡します。リポジトリの例、ベクターの生成スクリプト、
  MCP のレシート（後からオフラインで検証されるもの）、相互運用性マトリクスのエージェントは、これまでどおり有効期限なし
  で署名します。**動作の変更：** すでに発行された bundle はこれまでどおり検証されます。既定値で署名された bundle は期限
  切れになるようになり、検証者はその階層の期間が過ぎるとそれを拒否します。`generate_session_expiry`（Python と Rust）と
  `GenerateSessionExpiry`（Go）は、未知の階層名に、14400 s ではなく elevated の期間（3600 s）を与えるようになりました。
  TypeScript はすでにそうしていました。

- **リリース検証：ブラウザーのレーンは、公開済みの `@dcp-ai/wasm` をそのバージョンの公開 API と比較します**（CI のみ。
  パッケージやバージョンの変更はありません）。`tools/release-validation` は公開済みパッケージのエクスポートをチェックアウト
  の `browser/expected-api.json` と比較していたため、ソースに新しいエクスポートが加わると、それをまだ持たないバージョンの
  検証が失敗していました。公開済みバージョンの公開 API は `manifest.json`（`packages.npm-wasm.api`）に固定され、キットの
  `wasm-browser.mjs` は `--expected-api <file>` でそれを受け取ります。このオプションがなければ、CI がチェックアウトのビルド
  に対して行うとおり、引き続き `browser/expected-api.json` と比較します。API を変えるリリースは、バージョンとともにこの
  固定値を更新します。

- **DCP-09 のマンデートチェーン：`authority_scope` のエントリー、マンデートとその `sub_delegation` が持つのはスキーマの
  メンバーだけで、`limits` は上限を保持します**（`main` のソースのみで、公開済みのどのバージョンにも含まれません。
  各 SDK の次のマイナーバージョンに含まれ、バージョン番号はまだ変わりません）。チェーンの検証器は `domain`、
  `actions_permitted`、`data_classes`、`limits` を比較し、エントリーのそれ以外のメンバー（スキーマが禁じているもの）
  を無視していたため、別の名前で書かれた制約はどのサブマンデートも拘束していませんでした。マンデートの最上位とその
  `sub_delegation` でも同じで、スキーマはこれらも閉じています。署名されたルートは、サブマンデートが省いたメンバーを
  そこに持つことができました。`verifyMandateChain`（TypeScript）、`verify_mandate_chain`（Python、Rust）、
  `VerifyMandateChain`（Go）は、どの深さであっても、そのようなエントリー、マンデート、または `sub_delegation` を持つ
  チェーンを拒否するようになりました。マンデートまたは `sub_delegation` の場合、エラーはそのメンバーを名指しします。
  DCP-09 §3.5.2 の日付付きの明確化はこれを要件とし、さらに、`limits` の数値は上限であって、数値が大きいほど狭まる
  制約は、すべてのサブマンデートが同一のまま繰り返す、数値ではない値として書くことを定めます。**受け入れの変更：**
  エントリー、マンデート、または `sub_delegation` にスキーマ外のメンバーがあるチェーンは検証に通らなくなります。
  スキーマに従うチェーンは影響を受けません。

- **ワークフロー：サードパーティのアクションをコミットで固定し、公開の実行をワークフローと ref ごとに一度に一つにし、
  crates.io のトークンをビルドから外しました**（CI のみ。パッケージやバージョンの変更はありません）。`actions/` 組織以外
  のアクションはすべて、指定していたリリースのコミットの完全な SHA で参照し、そのリリースをコメントに残します。そのため、
  タグやブランチが動かされても何も変わりません。5 つの公開ワークフローは、ワークフローと ref ごとに一つずつ実行されます
  （`concurrency`）。同じ ref に対する二つ目の実行は待機し、実行中のものが取り消されることはありません。リリースはそれぞ
  れ自身のタグで実行されるため、二つのリリースが互いを待つことはありません。Rust の公開は、レジストリのトークンを持たな
  いジョブでバージョンを確認し、`cargo package --locked` でパッケージを検証します。公開は別のジョブで、同じコミットの
  クリーンなチェックアウトから `cargo publish --locked --no-verify` で行います。このコマンドはパッケージを作り直しますが、
  何もビルドしません。このジョブが実行されるのは、最初のジョブで crates.io にそのバージョンがないことを確認できた場合だけです。crates.io のバージョン確認
  と npm の公開の制御は変わりません。

- **リファレンスゲートウェイ：鍵のローテーションのレコードは古典のみのエージェントに限り、新しい鍵のフィールドは
  ゲートウェイが設定します**（`main` のソースのみで、公開済みのどのバージョンにも含まれません。バージョン番号は変わりま
  せん）。ローテーションのレコードは `{old_kid, new_kid, timestamp}` に古い鍵と新しい鍵で署名するだけで、ほかには何も署
  名しません。`POST /v2/keys/rotate` は、どのエージェントについてもこのレコードを受け取り、レコードの署名されていない
  `new_key.created_at`、`expires_at`、`status` をそのまま保持していました。現在、ゲートウェイがローテーションのレコード
  を受け取るのは、耐量子の鍵を一度も登録していないエージェントについて、ある Ed25519 鍵から別の Ed25519 鍵へのローテー
  ションで、`timestamp` が 5 分前以内かつ 30 秒先以内の場合だけです。新しい鍵は、ゲートウェイ自身が設定する
  `created_at`、`status: "active"`、古い鍵の `expires_at` で登録します。古い鍵は、これまでどおりただちに退役させます。そ
  のコメントは一度も守られなかった猶予期間を約束しており、仕様の注記には今はそのことが書かれています。**動作の変更：**
  耐量子の鍵を登録したことのあるエージェントには 409 が返り、当面はゲートウェイで鍵のローテーションができません。Ed25519
  でない鍵へのローテーションには 409 が返ります。`timestamp` が RFC 3339 でない、5 分より古い、または 30 秒を超えて先で
  あるレコードには 400 が返ります。ローテーションによって鍵の有効期限が設定または延長されることはなくなりました（レコー
  ドの `expires_at` は無視されます）。

- **SDK と統合：オーディエンスのバインディングには `verifier_id` が必要になり、記録された判断はアドミッションなしでも公
  開されます**（`main` のソースのみで、公開済みのどのバージョンにも含まれません。各 SDK と各統合の次のマイナーバージョン
  に含まれ、バージョン番号はまだ変わりません）。`require_audience_binding` があり `verifier_id` がない検証者のポリシーは、
  任意の検証者に結び付けられた bundle を受け入れていました。現在、これは設定エラーです。`verifySignedBundleV2`
  （TypeScript）は `TypeError` を投げ、Python の `VerifierPolicy` は検証エラーになり、Go と Rust の検証者（および WASM）
  は bundle にかかわらずそのエラーとともに `verified: false` を返し、委任アドミッション（`admitDelegatedBundleV2` と、そ
  の Python、Go、Rust の対応関数）は、ほかの無効なオペレーターのポリシーと同じく、証拠を読む前に `CONFIG_INVALID_VALUE`
  の `AdmissionConfigError` を送出し、Express と OpenClaw の統合は設定時に例外を投げます。各検証者の内部のオーディエンス
  の確認も、`verifier_id` がなければフェイルクローズします。検証は証拠であって認可ではなく、検証済みの bundle が `block`
  を記録していることもあります。Express のミドルウェア（`req.dcpAgent.recordedDecision`）、FastAPI のミドルウェア
  （`recorded_decision`）、OpenClaw のツール（`recorded_decision`）は、V2 の bundle と同じく V1 の bundle についても、ア
  ドミッションのときだけでなく、bundle を検証するだけのときにも、bundle が記録している判断を公開するようになりました。実
  装者ガイドは、アドミッションのプロファイル `strict-v1` から始めることを推奨しています。**動作の変更：**
  `require_audience_binding` があり `verifier_id` がない設定は、検証もアドミットも起動もしなくなります。

- **ガバナンスのアドバイザリのモジュールを削除し、リファレンスサーバーはガバナンスの鍵とアドバイザリの自動応答を宣伝しな
  くなりました**（`main` のソースのみで、公開済みのどのバージョンにも含まれません。バージョン番号は変わりません）。
  `algorithm-advisory.ts` と `governance.ts`（TypeScript）は `@dcp-ai/sdk` からエクスポートされておらず、リポジトリ内で
  これらを使うものもありませんでした。ガバナンスが署名したアドバイザリに対するその検証はレビューに耐えず、その署名関数
  は、検証が受け入れる署名を生成できませんでした。ガバナンスが署名したアドバイザリについてレビューした設計ができるまで、
  これらは削除されます。ファイルを直接インポートしていたコードはもうインポートできませんが、`@dcp-ai/sdk` の公開 API は
  変わりません。Python、Go、Rust の SDK はアドバイザリを評価するだけで、変わりません。リファレンスサーバーの
  `/.well-known/dcp-capabilities.json` は `governance_keys: false` と `advisory_auto_response: false` を宣伝します。サー
  バーはオペレーターのトークンのもとでアドバイザリを適用し（`POST /v2/advisory/publish`、
  `POST /v2/advisory/auto-apply`）、ガバナンスの署名を検証しません。リファレンスの CLI は `dcp governance ceremony`、
  `sign-advisory`、`verify-advisory` を提供しなくなりました。これらはレビューした設計のどれにも基づかずにアドバイザリに
  署名し、確認していました（`verify-advisory` が確認していたのはハッシュによる結び付けと署名者で、署名ではありませんでし
  た）。`dcp audit gaps` は欠落 4 を未解消と報告します。

- **`DCPAnchor` コントラクト：所有権の変更は 2 段階になり、以前の所有者は送信できなくなります**（`main` のソースのみです。
  このリポジトリは何もデプロイしません。バージョン番号は変わりません）。`transferOwnership` は、ゼロでない任意のアドレスに
  コントラクトを即座に引き渡しており、デプロイ時に送信者として認可された以前の所有者は、その権利を保持したままでした。
  現在、`transferOwnership` は所有者自身以外の `pendingOwner` を指名するだけで（ゼロアドレスで取り消します）、指名されたアドレスが
  `acceptOwnership` で引き継ぎ、受け入れると以前の所有者は `authorizedSubmitters` から削除されます。コントラクトの
  ヘッダーは、コミット・リビールをフロントランニングへの対策として示さなくなりました。README にすでに書かれていたとおり、
  ほかの認可された送信者は今でも `anchorBundle` で先にハッシュをアンカーでき、バッチの `count` は送信者が申告した値です。
  **インターフェースの変更：** 新しい所有者は `acceptOwnership` を呼ぶ必要があります。`transferOwnership` だけを呼ぶ
  スクリプトや運用手順書では、所有者は変わりません。

- **リファレンス CLI：シークレットはコマンドラインにも端末にも出さず、https で送ります**（`main` のソースのみで、公開済みの
  どのバージョンにも含まれません。バージョン番号は変わりません）。`dcp emergency-revoke` は失効シークレットを
  `--token <secret>` で受け取っていました。そこではマシンのほかのユーザーがプロセス一覧で読むことができ、シェルの履歴にも
  残ります。現在は `--secret-file <file>`、または `--secret-file -` で標準入力から読み込み、`--token` は拒否します。
  `dcp recovery-reconstruct` は復元したマスターシークレットを表示しており、シェアがしきい値より少ないときは別のシークレットを
  成功として表示していました。現在は、必須で入力ファイルのどれも指定できない `--out <file>` にモード 0600 で書き込み、同じく
  必須の `--config <recovery_config.json>` のしきい値より少ないシェアや、設定に載っていないシェア、重複したシェアを拒否します。
  エンドポイントを検査するコマンド（`emergency-revoke`、`rotate-key`、`capabilities`、`keys certify`）は、暗号化されない
  `http://` を `localhost` または 127.0.0.0/8 に対してだけ受け入れ、`emergency-revoke` はリダイレクトに従いません。
  **動作の変更：** `--token` を渡すスクリプト、`--out` または `--config` なしで `recovery-reconstruct` を実行するスクリプト、
  ほかのホストの `http://` エンドポイントを指定するスクリプトは、終了コード 2 を受け取ります。

- **SDK：緊急失効のシークレットの表記は一つだけになり、`shamirReconstruct` はシェアを検査します**（`main` のソースのみで、
  公開済みのどのバージョンにも含まれません。各 SDK の次のマイナーバージョンに含まれ、バージョン番号はまだ変わりません）。
  `verifyEmergencyRevocationSecret`（TypeScript）、`verify_emergency_revocation_secret`（Python、Rust）、
  `VerifyEmergencyRevocationSecret`（Go）は、大文字のシークレットも受け入れていました。TypeScript は後ろに任意の文字列が
  続くものも、Python は途中に空白を含むものも受け入れていました。リファレンスのサービスは形式を自分で検査していました。
  現在は、`generateEmergencyRevocationToken` とほかの SDK の対応する関数が書き出す、小文字の 16 進数 64 文字だけを受け入れます。
  `shamirReconstruct`（TypeScript）は、インデックス 0 のシェア（結果がそのシェアのデータそのものになります）や、1 から 255
  の範囲外のインデックスを受け入れていました（重複したインデックスは、問題と無関係な除算エラーで失敗するだけでした）。
  現在はそれらの場合、インデックスが重複する場合、シェアが空の場合、シェアのデータが `Uint8Array` でない場合、そして新しい
  第 2 引数としてリカバリー設定の `threshold` を渡したときにシェアがそれより少ない場合に、エラーを投げます。
  誤ったシェアからは引き続きエラーなしに誤ったシークレットが得られるため、使う前に、結果をシークレットから導かれるものと
  照合してください。**受け入れの変更：** それ以外の表記のシークレットは検証に通らなくなり、そのようなシェアはエラーになります。
  これには、以前は復元できていた、`data` が（JSON から読み戻したときのような）数値の配列であるシェアや、`index` が文字列である
  シェアも含まれます。

- **`dcp-jcs-v1` の正誤表 1：±(2^53 − 1) を超える整数を拒否します**（`main` のソースのみで、公開済みのどのバージョンにも
  含まれません。バージョン番号は変わりません）。修正と受け入れる範囲の変更です。4 つの SDK の正規化関数（`canonicalizeV2`、
  `canonicalize_v2`、`CanonicalizeV2`、および Rust を通じた WASM ビルド）は、小数と同じく、絶対値が 2^53 以上の整数を拒否し、
  `assertNoFloats` と `assert_no_floats` も同じです（Go の `AssertNoFloats` は、以前と同じく JSON から復号した値を確認します）。
  TypeScript SDK で正規化する参照検証器（`lib/verify.js`。サーバーと CLI が使用）も同じです。Python は小数のときと同じく
  `TypeError` を発生させます。以前はそのような整数も署名できましたが、SDK ごとに読み方が違いました。TypeScript と Go は
  JSON の数値を binary64 として読み、Python と Rust は整数のリテラルを正確に読むため、同じリテラルが 3 通りのテキストに
  正規化されることがあり、ある SDK で作った署名が別の SDK で失敗することがあり、`9007199254740992` で署名したバンドルで
  リテラルを転送中に `9007199254740993` に書き換えても、TypeScript、Go、参照検証器では検証に通っていました。範囲内では
  正規形のバイトは 1 つも変わりません。正規化される内容にそのような整数を持ち、以前のバージョンで署名された成果物は、
  以前はすべての SDK で検証に通っていたものも含め、ここでは検証に通りません。TypeScript と Go の SDK はそのような整数を
  binary64 の値の最短の桁（`1152921504606847000`）で書き、64 ビットの範囲内では 4 つの SDK がそれを同じに読み戻していた
  からです。より大きな整数は 10 進数の文字列として運びます。プロファイルの識別子は変わりません
  （[正誤表 1](../../spec/CANONICALIZATION_PROFILE.md#8-errata)）。外部適合キットの既定のカタログは 1.1.0 になり、
  `dcp-jcs-v1` のケースが 14 増え（44、うち 14 が拒否）、6 つのラッパーは新しい拒否を `rejected`/`profile` として報告
  します。バージョン 1.0.0 は `tools/conformance/external-catalog-1.0.0.json` としてバイト単位で保管され、リリース検証は
  これで公開済みのバージョンを確認します。`@dcp-ai/sdk` 2.5.0、`dcp-ai` 2.12.0、Go v2.15.0、Rust `dcp-ai` 2.15.0、`@dcp-ai/wasm` 2.2.0 とそれ以前は、
  以前の動作のままです。

- **透明性ログとアンカーのサービス：書き込みにはオペレーターのトークンが必要になって上限が設けられ、一覧は
  ページ単位になり、ローカルの記録はアンカリング済みとは呼ばれなくなりました**（`main` のソースのみで、公開済みのどの
  バージョンにも含まれません。バージョン番号は変わりません）。`POST /add`（透明性ログ）と
  `POST /anchor`（アンカーサービス）は誰からでも任意のハッシュを上限なく受け付け、`GET /entries` と `GET /anchored`
  はすべてを返していました。また、ログはエントリ、ルート、証明、署名付きツリーヘッドのたびにツリー全体のハッシュを計算し
  直していました。現在、両方の書き込みには `Authorization: Bearer <OPERATOR_TOKEN>` が必要で、満杯になったサービスは 507
  を返します（`MAX_LOG_ENTRIES`、`MAX_HASHES`、既定値は 100000）。両方の一覧は `?start=&limit=` を受け付け、1 ページは
  最大 1000 件です。ログは完全な部分木のルートを保持する（`lib/merkle.js`）ため、ルートや証明がすべてのエントリの
  ハッシュを計算し直すことはなくなりました。ルートと証明は変わりません。アンカーサービスは、ローカルに保持しているだけの
  記録（`onchain: false`、`tx_hash: null`）に `anchored: true` を返していました。現在、`anchored` はオンチェーンの
  場合にだけ true になり、`recorded: true` はサービスがそのハッシュを保持していることを示します。複数のハッシュの
  バッチは、ログと同じく RFC 6962 のツリーです（以前のルートは最後の葉を複製し、葉とノードを区別していませんでした）。
  また、`GET /status/:hash` はバッチ内の各ハッシュを、その `leaf_index`、`leaf_hash`、包含の `proof` とともに
  見つけるようになりました。以前は、そのようなハッシュは `pending: false` を返し、それがバッチに含まれていることを
  示すものは何もありませんでした。再度送信されたハッシュは最初の記録を保持し、`GET /status/:hash` は `sha256:` 接頭辞の
  有無にかかわらずそれを見つけます。**動作の変更：** オペレーターのトークンのない書き込みは 401 になります。
  `GET /entries` と `GET /anchored` は既定で最初の 1000 件を返します。リファレンスのアンカーサービスのすべての記録で
  `anchored` は `false` になります。バッチのルートは変わります。このサービスはオンチェーンに何も送信しないため、
  アンカリング済みのルートが影響を受けることはありません。

- **失効サービスと透明性ログのサービス：kid の失効はその鍵だけを失効させ、追跡する数より多くのログに署名した固定鍵は
  アラートを発生させます**（`main` のソースのみで、公開済みのどのバージョンにも含まれません。バージョン番号は変わりません）。
  失効サービスの `POST /v2/revoke` は、エージェントの kid が初めて失効したときに、エージェント単位の失効も記録していました
  （コメントには、鍵が一つも残らない場合だけそうすると書かれていましたが）。そのため、通常の鍵のローテーションの後、
  エージェントは `/check/:agent_id` と拒否リストで失効したものとして表示され続けました。失効は最終的なものだからです。
  現在は kid の失効だけを記録します。**動作の変更：** kid の失効の後、`/check/:agent_id` と一覧の `revocations` には
  エージェントが表示されなくなります。クライアントは、アドミッションの拒否リストと Express のミドルウェアがすでにそうしている
  ように、kid の状態を `/v2/check/kid/:kid` または `kid_revocations` で読みます。また `POST /revoke` で引き続き
  エージェントを失効させられます（以前は 409 でした）。以前のバージョンがこのように導き出したエージェントの記録
  （`signature` が `composite:<kid>`）は状態ファイルに残ります。オペレーターはサービスを停止してから、それらの行を削除します。
  透明性ログのゴシップは固定した鍵ごとに最大 8 個の `log_id` を追跡し、その鍵のそれ以外のログのヘッドを何も知らせずに
  無視していたため、そのログのスプリットビューは見過ごされていました。現在、そのようなヘッドは鍵ごとに 1 つの
  `untracked_log_detected` アラートを発生させ、追跡している各ログのヘッド 1 つずつと受け取ったヘッドを証拠として含みます
  （`api/openapi.yaml` の `UntrackedLogAlert`）。**動作の変更：** `GET /gossip/alerts`、`GET /gossip/peers`、
  `POST /gossip/exchange` はこの 2 種類目のアラートを返すことがあります。スプリットビューだけを読むクライアントは `type` で
  絞り込みます。

- **鍵のローテーションのレコード：鍵は、署名された kid がその鍵から導出されている場合にだけ有効です**（`main` のソース
  のみで、公開済みのどのバージョンにも含まれません。バージョン番号は変わりません）。ローテーションのレコードの 2 つの
  署名が対象とするのは `{old_kid, new_kid, timestamp}`、つまり kid であって鍵ではありません。`verifyKeyRotation`
  （TypeScript）、`verify_key_rotation`（Python、Rust）、`VerifyKeyRotation`（Go）は、渡された鍵で 2 つの署名を検証する
  だけで、その鍵が署名された kid の指す鍵かどうかを確認していませんでした。そのため、`new_key` を別の鍵に差し替え、
  その鍵で署名した所持証明を付けたレコードが、古い鍵の認可をそのままにして検証を通っていました。現在は、
  `proof_of_possession.kid` と `new_key.kid` が `new_kid` と等しく、`new_key.alg` が `proof_of_possession.alg` と
  等しく、`new_key.public_key_b64` が渡された新しい鍵と等しく、その鍵が正規の base64 であり、`new_kid` がその鍵から
  導出されている場合（仕様 §3.2）にだけ、所持証明が有効になります。認可は、`authorization_sig.kid` が `old_kid` と
  等しく、渡された古い鍵が正規の base64 であり、`old_kid` がその鍵から導出されている場合にだけ有効です。呼び出し側が
  プロバイダーを渡す Go と Rust では、それぞれのプロバイダーが対応する署名のアルゴリズムのものでなければならず、
  そうでない場合、その署名は有効になりません。**受け入れの変更：** kid が鍵から導出されていないレコード、および
  `new_key` がない、または検証した鍵と一致しないレコードは、有効ではなくなりました。`createKeyRotation` とその各 SDK 版
  で、鍵から導出した kid を使って作成したレコードには影響しません。
  Go と Rust の `CreateKeyRotation` と `create_key_rotation` は、新しいプロバイダーのものではない新しい鍵のアルゴリズムを拒否するようになりました。そのようなレコードは検証を通ることがないためです。
  `new_key.created_at`、`new_key.expires_at`、
  `new_key.status` は引き続き署名されません。レコードの中にこれらを証明するものはありません。リファレンスサーバーは
  もともと新しい kid を自分で導出しており、影響を受けていませんでした。現在は `new_key` も検証者に渡し、
  `proof_of_possession.kid` または `authorization_sig.kid` がその署名の対象の kid でないローテーションには 403 を
  返します。4 つの SDK は `tests/interop/v2/key_rotation_vectors.json` の共有ケース（23 件、
  `tests/interop/v2/generate-key-rotation-vectors.mjs` が生成）を実行します。ワイヤーフォーマットと署名の対象に変更は
  ありません。

- **`mpa-v1`：Go の署名関数はプロファイルのデータだけに署名します**（ソースは `main` にあり、公開済みのどのバージョンにも含まれません。バージョンの変更はありません）。
  Go SDK の `CreatePartyAuthorization` は、正規化で書き出せるペイロードであれば何にでも署名していました。
  `encoding/json` は UTF-8 でないバイト列の代わりに U+FFFD を書き出すため、`keys/\xff` を持つ当事者が `keys/\uFFFD` に署名し、それを示した実行者が認可されていました。
  署名関数は、プロファイルのデータからなるオブジェクトでないペイロードを `CONFIG_INVALID_VALUE` で拒否するようになりました。リクエストの組み立てが受け取るのと同じ JSON の値、整形式のテキスト、-(2^53 - 1) から 2^53 - 1 までの整数、最大 32 階層です。
  TypeScript SDK の署名関数と同じ動作です。UTF-8 でない操作、当事者、ロールも拒否します。
  ペイロードがネストできる最後の階層の下にある nil のスライスやマップは、書き出される `null` として受け入れられます。

- **`mpa-v1`：整形式のテキスト、入れ子の上限、プロファイル自身のアルゴリズム**（`main` のソースコード、未公開。バージョンの変更はありません）。
  プロファイルの独立したレビューを受けた修正で、特に断らないかぎり 4 つの SDK すべてに当てはまります。
  対になっていないサロゲートや UTF-8 でないバイト列を含む `operation_payload` の文字列は、このプロファイルのデータではありません。Go の SDK はそれを U+FFFD として読んでいたため、`keys/\xff` を示した実行者が、`keys/\uFFFD` に署名した当事者によって認可されていました。Rust の SDK はそのレコードを読むことができませんでした。
  そのようなレコードは `MPA_NOT_REPRESENTABLE` になり、リクエストを構築する関数と実行者が示す値は `CONFIG_INVALID_VALUE` で拒否されます。
  `operation_payload` の外でも、いずれかの文字列にそのようなテキストを含むレコードはスキーマに適合せず（`MPA_SCHEMA_INVALID`）、それを含むポリシーセットは読み込まれません。
  `operation_payload` の入れ子は最大 32 階層です。
  `required_parties` が、1 つのレコードに入る認可の最大数である 16 を超えるポリシーセットは読み込まれません（`CONFIG_MPA_UNSATISFIABLE`）。
  ハイブリッド署名のアルゴリズムは、4 つの SDK すべてでプロファイル自身のものです。TypeScript と Python の SDK は、プロセス内のどのコードからも変更できるオブジェクトである既定の検証ポリシーから取っていました。
  Go：アルゴリズムのレジストリが `nil` のときはパニックではなくエラーになり、`Now` はほかの SDK が時計を受け取るのと同じくミリ秒で読まれます。Go SDK がパラメーターとして受け取るのは、ほかの SDK と同じく JSON の値だけです。nil、bool、UTF-8 の文字列、数値、そしてそれらからなる `[]interface{}` と `map[string]interface{}` です。構造体、ポインター、型付きのスライスやマップ、自前で JSON を書き出す型は `CONFIG_INVALID_VALUE` になります。`encoding/json` は UTF-8 でないバイト列の代わりに U+FFFD を書き出し、型のタグやメソッドがそのことを隠してしまう場合があるためです。
  Python：レコードの `required_parties` が binary64 で保持できない数値のとき、それはスキーマの整数ではありません。文字列でないメンバー名はデータではなく、ポリシーストアのサブクラスは読み込み済みのストアではありません。
  TypeScript：`createPartyAuthorization` は、`request` のない v2.0 のペイロードも含め、プロファイルのデータだけに署名します。ペイロードの中の `Map` は `{}` として署名されていました。`undefined` のメンバー、範囲の外の整数、32 階層を超える入れ子を持つペイロードは `CONFIG_INVALID_VALUE` で拒否されるようになりました。また `checkMultiPartyAuthorizationStructure` は、例外を投げさせるように書かれた JSON に対しても結果を返します。
  [プロファイル](../../spec/profiles/multi-party/README.md)は、これらの規則を定め（§2.2、§2.3、§3、§4）、結果が運用者のポリシーセットと信頼セットについて何を明かすかを述べ、A4 を加えています。アダプターは、運用者がそれを知ることを認めた呼び出し元にだけ結果を返さなければなりません。
  `tests/interop/v2/multi_party_vectors.json` にケースが 8 つ加わりました（合計 142、ポリシー設定のケースは 62）。検証できるポスト量子署名のもとで検証できない古典署名、運用者が期限切れとした鍵、1 ミリ秒だけ長すぎる有効期間などです。CI は、このファイルがジェネレーターの出力と一致することを確認します。

- **リファレンスのサーバーとサービス：堅牢化とマルチパーティ承認のルートのレビューを受けた修正**（`main` のソースコード、未公開。バージョンの変更はありません）。
  **受け入れの変更：** `POST /v2/audit/append` と `POST /v2/passport/register` がポスト量子の半分を持たない署名を受け付けるのは、検証器のモードが `classical_only` か `hybrid_preferred` で、適用済みの勧告がそのアルゴリズムを取り下げていない間だけです。これまでは、`ed25519` を失効させる勧告のあとも、Ed25519 鍵を 1 つだけ持つエージェントが監査イベントを追加し続けられました。
  どちらのルートでも、ポスト量子の半分が、適用済みの勧告で取り下げられたアルゴリズムを使う署名は拒否されます。
  `POST /v2/advisory/auto-apply` は、オペレーターが手動で別のモードにしたあとでモードを `pq_only` に戻すとき、`policy_modified: true` を返し、その変更を記録します。
  JSON の値 `null` であるボディは、サーバーでも、アンカー、透明性ログ、失効の各サービスでも、500 ではなく 400 になります。鍵のサイズが異なる、または base64 でない V1 のバンドルは、500 ではなく `verified: false` になります。
  **ドキュメント：** サーバーの README は、`POST /v2/multi-party/authorize` が読まないもの（検証ポリシー、勧告、モード）、信頼するプリンシパルのファイルがトークンなしの `POST /v2/admit` も有効にすること、呼び出し側がオペレーターのトークンを持つことを述べています。オペレーターガイドは `DCP_MULTI_PARTY_POLICY_FILE` を挙げ、勧告は適用されるまで何も変えないことを述べています。OpenAPI のドキュメントは、このルートの 413 と 429、および null になりうる `pq` を記載しています。
  **テスト：** レビューがこのルートで未テストとしたものをスイートが確認するようになりました。プロファイルの範囲の外の数値（示した場合は 400、レコードの中では 403）もその 1 つです。テストのハーネスは、サービスの試行を消費せずに、システムが次に提示するポートを試します。

- **`mpa-v1`：署名されるペイロードの中の数値はすべて、-(2^53 - 1) から 2^53 - 1 までの整数です**（`main` のソースコード、未公開。バージョンの変更はありません）。
  このプロファイルは `parameters` を `dcp-jcs-v1` を通して比較しますが、binary64 が正確に保持できない整数について、SDK は同じテキストを書いていませんでした。TypeScript と Go の SDK は丸め、Python の SDK はすべての桁を書き、Rust の SDK は 64 ビットまではすべての桁を書いていました。
  Go の SDK では、当事者が `1234567890123456789` に署名したレコードが、`1234567890123456790` を示した実行者に対して認可され、ある SDK が認可するレコードを別の SDK が拒否することがありました。
  現在は 4 つの SDK すべてで、`operation_payload` の中にこの範囲の外の数値を持つレコードは、署名を 1 つも読む前に `MPA_NOT_REPRESENTABLE` になり、リクエストを構築する関数と `expected.parameters` はそのような数値を `CONFIG_INVALID_VALUE` で拒否します。
  64 ビットの識別子のようにこれより大きい値は、文字列に入れます。
  TypeScript の SDK は、さらに JSON のデータだけを受け付けます。`parameters` の中の `Set`、`Map`、`RegExp`、`Date` は `{}` として比較されていたため、それを示すと署名された空のオブジェクトと一致していました。これらの値、クラスのインスタンス、`undefined`、疎な配列は、同じように拒否されるようになりました。
  [プロファイル](../../spec/profiles/multi-party/README.md)は、この範囲を §2.2、§3、§4 に定めています。
  `dcp-jcs-v1`、署名されるバイト列、スキーマは変わりません。`tests/interop/v2/multi_party_vectors.json` にケースが 8 つ加わりました。
  プロファイルの独立したレビューで見つかりました。

- **リファレンスサーバー：`POST /v2/audit/append` がイベントとその署名を確認し、イベントを保存しなくなりました**
  （`main` のソースのみで、公開済みのどのバージョンにも含まれません。バージョン番号は変わりません）。このエンドポイントは、
  `agent_id` のないものも含め、誰からのどんな JSON でも監査イベントとして受け取り、すべてのボディを上限なくメモリに
  保存していたため、リクエストだけでゲートウェイのメモリを使い果たすことができました。今は、登録済みのエージェントの
  V2 の監査エントリ（`schemas/v2/audit_entry.schema.json`）であり、かつ `signature` がそのイベントに対する
  `DCP-AI.v2.AuditEvent` のもとでの、エージェントの有効な鍵による複合署名である場合にだけ受け入れます。エージェントが
  耐量子の鍵を登録している場合は、両方の鍵による署名が必要です。レジストリがその鍵のエントリーをすでに削除していても
  同じです。受け入れたイベントは数えるだけで保存しません。`chain_length` はそのエージェントについて受け入れた
  リクエストの件数なので、同じイベントをもう一度送るともう一度数えられます。`prev_hash` はこれまでどおり比較しません。
  スキーマに合わないボディへの 400 が列挙する問題は、このルートでも、ボディを検査するほかのルートでも、最大 50 件です。
  **受け入れの変更：** 署名のないイベントとスキーマに合わないイベントは、これまでは 201 でしたが、今は 403 または
  400 になります。

- **検証サーバーと失効サービス：登録済みの緊急失効トークンは、その秘密値かオペレーターによってのみ差し替えられる**
  （`main` のソースのみで、公開済みのどのバージョンにも含まれません。バージョン番号は変わりません）。有効な鍵で署名した
  新しいパスポートでエージェントを再登録すると、緊急失効トークンも差し替えられていました。このトークンは、それらの鍵が
  漏れたときにプリンシパルが使うものなので、鍵だけでは差し替えられなくなりました。パスポートが別のトークンを持つ再登録は、
  リクエストに `current_revocation_secret`（登録済みのトークンの秘密値）も含まれているか、オペレーターのトークンがある
  場合を除き、403 で拒否されます。同じトークンを持つパスポートやトークンのないパスポートは、これまでどおり再登録でき、
  登録済みのトークンが残ります。失効サービスは、文字列でないトークンも拒否するようになりました。これまではトークンを
  1 つ含む配列を受け入れ、そのエージェントの緊急失効に 500 で応答していました。**受け入れの変更：**
  `POST /v2/passport/register`（ゲートウェイ）と
  `POST /v2/register`（失効サービス）で、エージェントの鍵だけで署名されたトークンの差し替えは、これまでは 201 でしたが、
  今は 403 になります。各 SDK、パスポートのスキーマ、ワイヤーフォーマットに変更はありません。

- **リファレンスサーバー：`POST /verify` が V1 の bundle にも検証者のポリシーを適用**（`main` のソースのみで、公開済みの
  どのバージョンにも含まれません。バージョン番号は変わりません）。V1 の bundle（Ed25519 の署名が 1 つで、耐量子の
  署名はない）について、サーバーは `allow_v1_bundles` しか読んでいなかったため、ポリシーがどのモードを要求していても
  `verified: true` と応答していました。今は、VERIFICATION.md V2-10 が古典のみの bundle を受け入れる場合にだけ V1 の
  bundle を受け入れます。Express、OpenClaw、FastAPI の統合がすでに適用している規則です。すなわち、
  `allow_v1_bundles` が真で、ポリシーが引き続き `ed25519` を受け入れており、V1 パスポートの `risk_tier` に対するポリシーのモードと、V1 の意図とポリシー決定の
  セキュリティ階層のモードのうち厳しい方が、`classical_only` または `hybrid_preferred` である場合です。V1 の bundle
  への応答に `warnings` が加わりました。リクエストに `public_key_b64` がない場合、bundle 自身が宣言する鍵で署名を
  確認したことを伝えます。`POST /v2/advisory/auto-apply` は、アドバイザリによって古典アルゴリズムが 1 つも残らなく
  なった場合、ポリシー全体を `pq_only` に切り替えるようになりました。これまでは既定のモードだけを変えていたため、
  リスク階層は元のモードのままでした。そのモードが受け入れる V1 の bundle は検証を通り続け、ハイブリッドの V2 の
  bundle は拒否されていました。**受け入れの変更：** `docker/docker-compose.yml` も設定している既定の `hybrid_required`
  では、これまで検証を通っていた V1 の bundle への応答が `verified: false` になります。
  `VERIFIER_MODE=classical_only` または `hybrid_preferred` では、意図が routine または standard 階層のものを
  引き続き受け入れます。ポリシーが V1 の bundle を拒否する場合、V2 の bundle でないボディには、残りを読む前に
  その拒否（200、`verified: false`）で応答します。これまでは、公開鍵のないものは 400、スキーマや署名に誤りのある
  ものはその誤りで応答していました。`lib/verify.js`、CLI、各 SDK に変更はありません。

- **DCP-04 §3（A2A ハンドシェイク）と DCP-09 §8 は改訂中です。現在の記述のまま実装しないでください**（仕様とドキュメントのみ。コードの動作、スキーマ、既定値、バージョンの変更はありません）。
  仕様のとおりでは、このハンドシェイクは当事者を認証しません。
  メッセージがエージェントの鍵で署名されないため、一時的な KEM 鍵も交渉されるパラメーターも、当事者が提示する bundle に結び付けられておらず、署名済み bundle は公開の成果物です。
  ハンドシェイクを完了しても相手がどのエージェントであるかは確定しないため、仕様がこのハンドシェイクについて述べている相互認証は成り立ちません。
  [spec/DCP-04.md](../../spec/DCP-04.md#3-handshake-protocol) はそのことをステータスと §3 の冒頭に記載し、
  [A2A プロファイル](../../spec/profiles/a2a/README.md) と [DCP-09](../../spec/DCP-09.md) §8 はその注意書きを参照しています。
  §4 のセッション、§5 の信頼モデル、§6 の監査エントリーに記録される相手方、DCP-09 §8 のハンドシェイク拡張も同じ制約を引き継ぎます。
  両方のセクションが改訂されるまでは、DCP-04 への適合も DCP-09 への適合も表明できません（DCP-09 §11 の項目 6 がその拡張です）。
  完全なハンドシェイクを実装している SDK はなく、DCP-04 への適合を表明している SDK やサービスもありません。
  `A2A_HELLO` と `A2A_WELCOME` を構築し、セッションメッセージを暗号化する SDK のヘルパーは変更されていません。
  これらは相手方を認証しません。相手方の bundle を検証しても認証にはなりません。相手が誰であるかを知る必要がある呼び出し側は、このハンドシェイクの外でそれを確立しなければなりません。
  Google A2A 連携のドキュメントは、保有の証明として DCP-04 のセッションを挙げなくなりました。
  §3 の改訂は未了です。

- **複数当事者による認可：判断するのはオプトインの `mpa-v1` のプロファイルで、公開済みの関数は構造だけを確認します**（`main` のソースコード、未公開。バージョンの変更はありません）。
  複数当事者による認可のレコードは、それだけでは何も決めません。その `required_parties` は署名されておらず、それぞれの役割は署名する当事者自身が書き、操作の対象についてどの当事者が発言できるのかを示すものは何もありません。
  Python、Go、Rust の SDK が `verify_multi_party_authorization` / `VerifyMultiPartyAuthorization` として公開している関数は、レコードの形を確認するだけで、署名を 1 つも検証しません。その結果は認可ではありません。
  これらは非推奨になり、同じパラメーターと同じ結果を持つ `check_multi_party_authorization_structure` / `CheckMultiPartyAuthorizationStructure` が代わりになります。
  判断するのは、新しい [`mpa-v1` のプロファイル](../../spec/profiles/multi-party/README.md)です。
  `evaluateMultiPartyAuthorization`（TypeScript）、`evaluate_multi_party_authorization`（Python、Rust）、`EvaluateMultiPartyAuthorization`（Go）が `authorized: true` を返すのは、オペレーターのポリシーがその対象について挙げる別々の当事者が、オペレーターのプリンシパルの信頼セットにある鍵で、両方の署名の構成要素について、実行者がこれから実行しようとしている操作、対象、パラメーターそのものに、この検証器に向けて、有効期間の中で署名しており、オペレーターのしきい値と必須の役割を満たす場合だけです。
  対象、オーディエンス、有効期間は、`operation_payload` の中の署名された `request` のブロックに入ります。レコードのスキーマ、署名されるバイト列、`DCP-AI.v2.MultiPartyAuth` のコンテキスト、`dcp-jcs-v1` は変わりません。
  スキーマが 2 つ新しく加わり（`multi_party_request.schema.json` と `multi_party_policy_set.schema.json`）、4 つの SDK が実行するケースは `tests/interop/v2/multi_party_vectors.json` にあります。
  `@dcp-ai/sdk` は複数当事者の関数をエクスポートするようになりました。このモジュールはソースにありましたがエクスポートされておらず、そのテストは置き換えられます。
  `request` のブロックなしで署名されたレコードは、このプロファイルのもとで認可されることは決してありません。レガシーモードはなく、当事者は署名し直します。
  評価は状態を持たないため、操作が冪等でない実行者は、`request_id` の消費と実行をアトミックに行います。
  **リファレンスのサーバーでの受け入れの変更：** `POST /v2/multi-party/authorize` はこのプロファイルを適用するようになり、オペレーターの設定があるときにだけ動作します。
  `DCP_MULTI_PARTY_POLICY_FILE`（`DCP_TRUSTED_PRINCIPALS_FILE` が必要）がなければ、このルートは存在せず、`features.multi_party_auth` は `false` です。
  設定があるとき、このルートはオペレーターのトークン（`Authorization: Bearer <OPERATOR_TOKEN>`）にだけ応答します。32 文字以上のトークンがなければサーバーは起動しません。
  ボディは `{ authorization, expected }` で、応答は評価結果です。200 になるのは `authorized` が真のときだけです。
  レコード自身の `required_parties` と役割から `threshold_met` を返すことはなくなり、`/v2/passport/register` で登録した身元は当事者ではありません。

- **Go SDK の OpenTelemetry Go v1.47.0。ソースには Go 1.26 が必要になりました**（`main` のソースのみで、公開済みの
  どのバージョンにも含まれません。バージョン番号は変わりません）。`go.opentelemetry.io/otel`、`otel/metric`、
  `otel/sdk`、`otel/sdk/metric`、`otel/trace` を v1.46.0 から v1.47.0 に上げました。v1.47.0 は
  [GHSA-q7gw-24fr-5p69](https://github.com/advisories/GHSA-q7gw-24fr-5p69)（CVE-2026-128085、深刻度は中）を
  修正します。U+FFFD のルーンだけでできた属性値が、`otel/sdk` と `otel/trace` の `AttributeValueLengthLimit` を
  すり抜けていました。SDK はこれらのモジュールを、オプションのテレメトリーブリッジ（ビルドタグ `otlp`）にだけ
  コンパイルし、属性の長さの上限を自分では設定しません。アドバイザリが挙げていない 2 つの OTLP HTTP
  エクスポーターは v1.46.0 のままで、`golang.org/x/sys`（間接依存）は v0.47.0 から v0.48.0 に上がります。
  v1.47.0 は `go 1.26.0` を宣言しているため、`sdks/go/go.mod` と、チェックアウトに対してビルドする 3 つの補助
  モジュール（適合性ラッパー、差分ファザーの shim、相互運用性エージェント）の `go` ディレクティブは 1.25.0 から
  1.26.0 になります。公開済みの v2.14.0 は変わらず、引き続き Go 1.25 以降が必要です。次の Go SDK リリースには
  Go 1.26 以降が必要です。ワイヤーフォーマット、署名、検証は変わりません。

- **参照検証器、CLI、playground での P-ED-1**（ローカルのソースのみで、公開済みのどのバージョンにも含まれません。
  バージョン番号は変わりません）。`tools/crypto.js` の `verifyObject` は、SDK と同じく、TweetNaCl の前に P-ED-1 を
  検査するようになりました。これを通じて、`lib/verify.js` と `bin/dcp.js` の参照 V1 経路、transparency log の
  gossip、失効サービスの Ed25519 検査も検査します。V1 ファイルに対する `dcp-ai verify` と playground の
  `verifyDetached` も検査します。いずれも、バイト用ヘルパーの 3 つの同一コピーのどれかを使います：`tools/`、
  `cli/lib/`、`playground/js/core/ed25519-ped1.js`。**受け入れの変更：**正準なエンコードでない鍵や R、または位数が
  8 を割り切る鍵や R は、以前は受け入れられ、今は `false` を返します。CLI は INVALID を表示して 1 で終了します。
  エラーとその順序は変わりません。以前の 3 つのテストは、単位元の鍵に対する期待値だけを変更しました。公開済みの
  `@dcp-ai/cli` にはこれが含まれず、公開済みのどの `@dcp-ai/sdk`（2.3.0 以前）にも含まれないため、それらから
  インストールしたコピーにも含まれません。

- **Ed25519 の受理基準 P-ED-1**（TypeScript、Python、Go、Rust の SDK のローカルのソース。公開済みのどのバージョンにも
  含まれない。バージョンの変更なし）。V1 の `verifyObject` とその対応関数、および V2 の既定の Ed25519 プロバイダーは、
  S >= L に加えて、公開鍵または R が正準なエンコーディングでない署名、または位数が 8 を割り切る 8 つの点（単位元を
  含む）のいずれかである署名も拒否するようになりました。ライブラリは引き続き、有効な点であることと、k を mod L で
  簡約し余因子を使わない [S]B = R + [k]A を保証します（R については、[S]B − [k]A の正準なエンコーディングを受け取った
  バイトと比較するライブラリもあります）。新しい確認はその前にバイトを比較します。位数の小さい点ではないねじれ成分を
  持つ点は引き続き受理されます。これは意図的な受理の変更です。TypeScript、Go、Rust は以前これらの署名の一部を受理して
  おり、PyNaCl の公式ビルドはすでに拒否していました。確認を満たさない場合は `false` を返し、エラーを投げていた入力は
  同じエラーを投げ続けます。署名者、フォーマット、コンテキスト、`dcp-jcs-v1`、スキーマ、API は変わらず、`pq_only` が
  以前検証しなかった構成要素を検証することもありません。**移行：** これを満たさない証拠はそのまま保存し、署名済みの
  バイトをエンコードし直したり簡約したりしてはいけません。鍵が P-ED-1 を満たすなら同じ鍵で署名し直し、正準でない
  公開鍵はローテーションし、位数の小さい鍵は置き換えます。リファレンスの V1 検証器、CLI の V1 のコピー、playground は
  まだ適用していません（S < L のみ）。リファレンスの V2 検証器、サーバー、CLI は、SDK を再ビルドして再インストール
  したときにだけ変わります。WASM は同じ Rust のコードからコンパイルされますが、実行はしていません。仕様：
  `spec/profiles/crypto/README.md`。ベクター：`tests/interop/v2/ed25519_ped1_vectors.json`。

- **DCP-05 から DCP-09 のデモのエンドポイントをデフォルトでオフにし、有効時はオペレーター専用に**（`main` のソースコード、
  公開済みのどのバージョンにも含まれない。`server/`）。ライフサイクル、承継、紛争、権利、委任の記録のための、スキーマだけを
  確認するリファレンスサーバーの 31 のエンドポイントはトークン不要だった。現在は、サーバーが `DCP_DEMO_ENDPOINTS=dcp-05-09`
  で起動しない限り、12 のパスのファミリーの下のリクエストはすべて 404 になる。この設定には RFC 6750 の b64token で 32 文字
  以上の `OPERATOR_TOKEN` が必要で、不正な設定ではサーバーが停止する。有効なときは、GET も含めて各リクエストにちょうど
  `Authorization: Bearer <OPERATOR_TOKEN>` が必要で、ボディを読む前に確認される。エンドポイントは引き続き署名を検証せず、
  プリンシパルの権限も確立しない。稼働終了は登録済みのパスポートの状態を変更しなくなった。ケイパビリティは DCP-05 から
  DCP-09 の機能を `false` と報告し、デモを `features.dcp05_09_demo_endpoints` と `demo_endpoints` で説明する。**移行：**
  `DCP_DEMO_ENDPOINTS=dcp-05-09` と長い `OPERATOR_TOKEN` を設定し、すべてのリクエストで bearer トークンを送ること。

- **シミュレーションの HSM プロバイダーを削除**（`main` のソースコード、公開済みのどのバージョンにも含まれない）。
  `HsmCryptoProvider` と `HsmProviderFactory`（`sdks/typescript/src/providers/hsm-provider.ts`）にはハードウェアの裏付けがなく、
  `initialize()` は何も読み込まずに認証済みのセッションを報告し、`verify` は正しい長さのどんな署名でも受け入れていた。
  パッケージのエントリーポイントからのエクスポートも登録もされていなかった。このファイルを直接インポートしていたコードは
  もうインポートできないが、`@dcp-ai/sdk` の公開 API は変わらない。`dcp audit gaps` はファイルが存在するだけで欠落 11 を
  解消済みとしていたが、今はどのファイルがあっても未解消と報告する。リファレンスサーバーの
  `/.well-known/dcp-capabilities.json` は `hsm_provider: false` を宣伝する。

- **透明性ログ：スプリットビューを独立したログと区別するように**（`main` のソースコード、公開済みのどのバージョンにも
  含まれない。`services/transparency-log/`）。ゴシップは固定したすべてのピアのツリーヘッドをローカルのツリーと比較して
  いたため、互いを固定する 2 つの独立したログは、サイズが同じでエントリが異なるとすぐにアラートを出していました。ピアの
  ヘッドの履歴を持たず、そのピアのあるビューを別のビューと比較することはできませんでした。1 つのサイズに 2 つのルートを
  示すログがその比較に引っかかるのは偶然だけでした。
  - **変わること：** ログは固定した鍵と正確な `log_id` で識別され、各ログは証人となるログごとに、各サイズの最初のヘッドを
    保持します。アラートは、あるログが 1 つのサイズに 2 つのルートを署名したことを意味し、取得、`POST /gossip/exchange`、
    またはそのログの 2 つの別名を通じて見つかります。異なるログのヘッドは比較されず、ローカルのツリーはこのログ自身の
    ヘッドとだけ比較されます。履歴には上限があり（ログごとに 256 サイズ、固定した鍵ごとに 8 ログ）、どの別名もその鍵を
    固定しなくなると破棄され、再起動で失われます。待っている間に別名が変わった取得は破棄されます。
  - **アラート：** 新しいフィールド `peer_public_key`、`observed_root`、`source`、`evidence`（署名された両方のヘッド。
    署名されたフィールドと `signature` のみ）。`local_root` は `observed_root` の非推奨の名前として残ります。重複は、
    保持している 100 件のアラートの中で、ログ、サイズ、ルートの組によって除かれます。`api/openapi.yaml` はアラートと証拠を
    記述し、ルートの型を `[string, "null"]` とし、ツリーヘッドの署名を Ed25519、`public_key` を base64 の Ed25519 鍵として
    説明するようになりました。
  - **変わらないこと：** ツリーヘッドの形式と署名、エンドポイントとそのステータスコード、固定した鍵、16 KB と時間の上限、
    重複しない取得、環境変数、SDK、プロファイル、正規化。ログ間の複製と一貫性の証明は引き続きありません。
- **受理の変更：ルート委任状で繰り返されるドメイン**（`main` のソースコード、公開済みのどのバージョンにも含まれない）。
  チェーンの検証器（`verifyMandateChain`、`verify_mandate_chain`、`VerifyMandateChain`）は、DCP-09 §3.5.2 の規則 5 の
  最後の文、つまり 1 つの委任状に 2 回現れるドメインは比較できないという規定を、ルートを含むチェーンのすべての委任状に
  適用するようになりました。ドメインはこれまでどおり JSON をデコードした文字列そのものとして比較され、大文字小文字の
  同一視、空白の除去、Unicode の正規化は行いません。
  - **変わること：** ルート委任状だけからなり、その `authority_scope` が同じドメインを繰り返す（アクションが同じでも
    異なっていても）チェーンは、四つの SDK で受け入れられていましたが、今は拒否されます。受理は狭まるだけです。
  - **診断：** 繰り返されたドメインは、その委任状自身のフィールドのエラーの中で、ドメインごとに 1 回、
    `mandate[i]: authority_scope domain "…" is duplicated` として報告されるようになりました。ドメインを繰り返し、
    サブ委任状を持つルートはすでに拒否されていましたが、`mandate[1]` で `… is duplicated in the parent` として報告されて
    いました。今は `mandate[0]` で報告され、そのメッセージはもう出ません。ドメインを繰り返すサブ委任状はすでに同じ
    メッセージで拒否されていましたが、そのメッセージがリンク、権限の縮小、署名の確認より前に出るようになったため、
    それらのエラーは一緒に列挙されなくなりました。これらの文言と順序は SDK の診断であり、プロトコルの要件ではありません。
  - **変わらないこと：** ワイヤー形式、正規化、署名とコンテキスト、ハイブリッドポリシー、信頼、委任状と親との間の権限の
    縮小、失効、層の下限、有効性ヘルパー、チェーンの時刻。WASM はチェーンの関数をエクスポートしません。
  - **共有ベクター：** `tests/interop/v2/mandate_domain_vectors.json`、署名済みの 23 チェーン（受理 8、拒否 15）。
    四つの SDK のスイートが実行します。判定は規則 5 に従い、エラーの正確な一覧はこれらの SDK の回帰テストです。
- **受理の変更：委任状チェーンの時刻**（`main` のソースコード、公開済みのどのバージョンにも含まれない）。チェーンの検証器
  （`verifyMandateChain`、`verify_mandate_chain`、`VerifyMandateChain`）は、すべての時刻を同じ方法で読むようになりました。
  有効期間、その親の期間への入れ子、両方のスロットの署名鍵の `expires_at` は、SDK がすでに読む部分集合の RFC 3339 の瞬間で、
  ミリ秒で比較され、両端を含みます。検証時刻は紀元より前でもミリ秒に切り捨てられます。
  - **変わること：** Python はこれらの時刻を `datetime` として読んでいたため、年 0000 と、オフセットによって年 1〜9999 の
    外に出る瞬間を拒否していました。TypeScript、Go、Rust はそれらを受け入れます。また、マイクロ秒単位の `now` と比較して
    いました。Go はナノ秒単位の `now` と、TypeScript は切り捨てない数値の `now` と比較していたため、検証時刻と同じミリ秒で
    終わる鍵や期間が期限切れと読まれることがありました。別の型の `now` で TypeScript と Python は例外を送出していましたが、
    今はどちらも `verification time is not an instant` を返します。
  - **受理：** 共通の契約に従い、規範の変更なしに、二点で広がります。切り捨てにより、期間または鍵の有効性の最後の
    ミリ秒内にある検証時刻は、より細かい時計では拒否されていましたが、受け入れられます。Python は、ほかの SDK と同じく、
    年 0000 と、年 1 または 9999 をまたぐオフセットを受け入れるようになりました。
  - **変わらないこと：** 時計の慣例は有効性ヘルパーとは異なります。Python は naive な `datetime` を UTC として読み、Go は
    ゼロ時刻を現在時刻として読みます。エラーメッセージ、署名、コンテキスト、ハイブリッドポリシー、信頼、権限の縮小、失効、
    有効性ヘルパーも変わりません。Rust はすでにこの方法で時刻を読んでおり、WASM はチェーンの関数をエクスポートしません。
  - **共有ベクター：** `tests/interop/v2/mandate_chain_time_vectors.json`、署名済みの 22 チェーン（受理 9、拒否 13）。
    四つの SDK のスイートが実行します。
- **受理の変更：委任状の有効性ヘルパー**（`main` のソースコード、公開済みのどのバージョンにも含まれない）。
  `verifyMandateValidity`（TypeScript）、`verify_mandate_validity`（Python）、`VerifyMandateValidity`（Go）、
  `verify_mandate_validity`（Rust）は、同じ一つの契約を適用するようになりました。委任状は空でない `mandate_id` を持つ
  オブジェクトで、失効は完全一致です。`valid_from` と `valid_until` は `Z` または `±hh:mm` を持つ RFC 3339 の瞬間で、
  各 SDK の既存の厳密なパーサーで読み、テキストとしてではなくミリ秒で比較します。`valid_from` は `valid_until` より後で
  あってはならず、検証時刻は両端を含む期間内にあります。最初の失敗が `reason` となり、型の誤った値は例外ではなく結果を
  返します。
  - **変わること：** TypeScript と Go は欠落した日付や不正な形の日付を受け入れていました。Python は例外を送出し、空白の
    区切りを受け入れていました。Rust は日付をテキストとして比較していたため、オフセットや小数部がどちらの方向にも誤って
    順序付けられることがありました。入力の契約も変わります。Python は失効した ID が `collections.abc.Set`（`set`、
    `frozenset`、dict のキービュー）であることを求めるため、以前は許容されていたリストや文字列は拒否されます（文字列に
    対する `in` は部分文字列を照合します）。
  - **日付の形式：** SDK がすでに読む部分集合（`tests/interop/v2/interop_vectors.json#rfc3339`）であり、RFC 3339 の
    すべてではありません。`T` と `Z` は大文字、実在する暦の日付、秒 60 はなし、ミリ秒より下の小数桁は切り捨てです。
  - **時計：** 検証時刻を注入できます。TypeScript は `now`（`Date` またはミリ秒）、Python は `now=`（aware な
    `datetime`。naive なものは拒否）、Go は `VerifyMandateValidityAt`（`now` は与えられたとおり）、Rust は
    `verify_mandate_validity_at`（ミリ秒）です。既存の呼び出しは引き続き現在時刻を使います。
  - **共有ベクター：** `tests/interop/v2/mandate_validity_vectors.json`、94 ケース。TypeScript、Python、Rust はすべてを
    実行します。Go は 90 ケースを実行し、委任状が JSON オブジェクトでも `null` でもないため型付きのマップで受け取れない
    4 ケースを名前で明示的にスキップします。
  - **WASM：** `DelegationMandate` 型だけを公開し、ヘルパーはありません。
  - **範囲：** ヘルパーは署名、スキーマ、範囲、チェーンを確認せず、何も認可しません。チェーンの検証器、アドミッション、
    署名、プロファイル、依存関係、バージョンは変わりません。
- **受理の変更：各 SDK の検証器での V2-2 スキーマ検証**（`main` のソースコード、公開済みのどのバージョンにも含まれない）。
  TypeScript、Python、Go、Rust、WASM の各 SDK の V2 検証器（`verifySignedBundleV2` とその対応関数、最初に検証を行う結合された
  アドミッション API、実験的な候補の検証器。以前の結果からアドミッションを評価する場合は実行されない）は、ポリシーと時計の
  確認の後、マニフェスト、ペイロードのハッシュ、鍵、署名を確認する前に、署名済み bundle のエンベロープと四つのペイロードを
  `schemas/v2` に照らして検証します。すべての SDK はスキーマから生成された同じ表現（`tools/schema-ir/`）を解釈し、CI はそれを
  再生成して比較します。以前は受け入れていたスキーマ上無効な bundle は、今は `verified: false` を返します。閉じたオブジェクトの
  未知のメンバーや、マニフェストの `null` のセッション時刻がその例です。そのときのエラーは暗号に関する詳細のない
  `schema: <JSON pointer> <keyword>[ <member>]` の診断（最大 16 件と切り捨ての印）なので、一部の拒否は文言が変わります。CI は
  証拠カタログの SDK 実行を判定で評価し（`--assessment verdict`）、コミット済みの `error_contains` の文字列は変わりません。
  `date-time` は参照検証器の ajv-formats 3.0.1 の境界を保ち、これは厳密な RFC 3339 ではありません。公開 API、スキーマ、
  プロファイル、依存関係、バージョンは変わりません。実験的なフェーズ 4 のマトリクスでは、`S09` の 50 の結果が想定どおりの
  拒否になりました。[SECURITY_COVERAGE.md](docs/conformance/SECURITY_COVERAGE.md#schema-and-cryptographic-api-boundary) を参照してください。
- **TypeScript の `VerificationCache`（`main` のソースコード、未公開。
  `@dcp-ai/sdk` 2.2.1 は以前の動作のまま）。**
  既存の呼び出しではキャッシュのキーは引き続きバンドルのハッシュで、呼び出し側が選ぶオプトインの `context` は、レガシーのハッシュと衝突しないタグ付きの内部キーで結果を分けます。
  何も削除しなかった `invalidateByAgent` は、新しい `agentIds` オプションでそのエージェントを付けて保存したエントリと、それなしで保存したすべてのエントリを削除するようになりました。
  エントリを置き換えても、古い kid が索引に残ること（既定の上限では索引が際限なく増えていました）や、別のエントリを追い出すことはなくなりました。
  `result.details.signer_keys` の kid も索引付けされます。
  ハッシュ `''` が `maxEntries` を無効にすることもなくなりました。
  **受け入れの変更：** 不正なオプション（`NaN`、`Infinity`、負または数値でない TTL、`Number.MAX_SAFE_INTEGER` を超える TTL、1 から `Number.MAX_SAFE_INTEGER` までの安全な整数でない `maxEntries`）は、期限や上限を無効にする代わりにエラーを投げます。
  `set` は結果をコピーし、`get` はヒットのたびに新しいコピーを返します。
  エントリは TTL ちょうどで期限切れになり、壁時計に加えて単調時計でも測るため、時計の巻き戻しで延びることはなくなりました。
  TTL が 0 のエントリは保存されません。
  `set` は引数を検証し（`signerKids` や `agentIds` の穴は `undefined` として扱います）、エラーを投げたときは何も変えません。
  ヒットは引き続き証拠や信頼を再検証せず、アドミッションではありません。自動的に無効化されるものもありません。
  [API_REFERENCE.md](../../docs/API_REFERENCE.md#verificationcache) を参照してください。
- **受け入れの変更: S >= L の Ed25519 署名を拒否するようになりました。** 対象は TypeScript SDK
  （`Ed25519Provider.verify`、したがってすべての V2 署名と複合署名、`@dcp-ai/express` と
  `@dcp-ai/openclaw`。さらに `verifyObject`、したがって `verifySignedBundle` V1）と、リファレンスの検証者
  （`tools/crypto.js`、したがって `lib/verify.js` V1、`bin/dcp.js`、適合性テスト、透明性ログの
  ゴシップ）です。RFC 8032 §5.1.7 は 0 <= S < L を求めていますが、TweetNaCl はこれを確認しないため、
  有効な署名の別のエンコーディングである S + k·L を受け入れていました（§8.4、展性）。Python、Go、Rust は
  すでに拒否していました。検証者は引き続き TweetNaCl です。範囲は TweetNaCl が受け入れた入力に対してだけ
  確認するため、型、サイズ、base64 の誤りに対するエラーは変わらず、鍵と R のデコードや弱い鍵の受け入れも
  変わりません。署名者は S < L を生成するため、新たに生成された署名の判定は変わりません。以前のバージョンが
  受け入れた S >= L の保存済み署名は、もう検証に成功しません。リポジトリの棚卸しでこうした署名が見つかったのは、
  意図的に作った否定的なレビュー用コーパスの中だけでした。外部に保存された証拠は対象外です。この変更より前に
  検証された証拠は自動的に再署名されません。ハッシュとそれを検証したバージョンとともに履歴として保管するか、
  署名し直してください。
- **同じ受け入れの変更を `dcp-ai verify`（`@dcp-ai/cli`）とプレイグラウンドにも適用しました。** どちらも
  TweetNaCl を直接呼び出していました。`dcp-ai verify` は `signature.sig_b64` に対する独自の V1 チェックで
  S < L を確認し、V2 の bundle については、今は検証者として使っている `@dcp-ai/sdk` から確認を受け継ぎます
  （「変更」を参照）。履歴上の `signature.classical.value` の経路も、追加された時点ではこの確認を持っていました。
  その経路はその後削除され、その形式は拒否されます。プレイグラウンドは `verifyDetached` で確認します。確認は
  SDK のもので、TweetNaCl が受け入れた入力に対してだけ行うため、エラーは変わりません。
- 4 つの V2 検証者は、有効な署名の正規でないエンコーディングに対して判定が分かれていました。パディングの後の
  余計なデータ、余分なパディング、途中の改行、末尾ビットが立っているもの、パディングなしについて、TypeScript は
  すべての変種を、Python と Go は一部を受け入れ、Rust はどれも受け入れませんでした。今はすべての `sig_b64` が
  正規の base64 でなければなりません（`spec/VERIFICATION.md` V2-5）。これにより署名のエンコーディングは 1 つに
  なり、すべての SDK が同じバイト列をデコードします。新しい 13 個の `must_reject` ベクターでこれを確認します。
- 4 つの SDK の V2 検証者は、署名だけを見れば通るがプロトコル上は認められない bundle を受け入れていました。
  外部レビューで報告され、私たち自身のレビューでも確認しました。リファレンスの検証者 `lib/verify.js` は、
  2.2.0 が npm に公開されるまで、ワークスペースの SDK を通じて修正済みの検証者を実行します（「変更」を参照）。
  - **どのエージェントでも任意のプリンシパルを名乗れました。** bundle の署名は RPR の `binding_keys` に加えて
    パスポートの鍵でも検証されており、エージェントは自らのパスポートに署名します。公開済みで署名付きの RPR を
    新しいパスポートと鍵と組み合わせると、プリンシパルの秘密鍵なしで検証済みの bundle が得られました。
    bundle の署名は今では RPR の `binding_keys` でだけ検証されます（`spec/VERIFICATION.md` V2-6）。そのため、
    エージェントを結び付けるのは、`passport_hash` にコミットするマニフェストへのプリンシパルの署名です。
  - **kid が鍵と照合されていませんでした。** 鍵のリストは、自分の鍵について他者の kid を名乗ることができました。
    今は、署名を検証するすべての kid がその鍵から導出されていなければならず、すべての SDK が同じバイト列を
    デコードするよう、鍵は正規の base64 でなければなりません（V2-13）。
  - **署名はあるが一貫しない bundle が検証に成功していました。** 失効または運用終了したパスポート、期限切れの
    RPR、別の意図に対するポリシー決定、別の意図、エージェント、プリンシパルの監査エントリー、別の
    `intent_hash` を持つ、またはポリシー決定を記録していない監査エントリーです。V1 のチェックは今では V2-14 に
    なりました。パスポートは `active` または `declining`、RPR は期限切れでなく、すべての成果物が同じ
    プリンシパル、エージェント、意図を示していることです。エスカレートまたはブロックされた行動も、有効な証拠で
    あることに変わりはありません。
  - **セッション継続時間の上限が署名されていないフィールドを読んでいました。** `max_session_duration_seconds` は、
    署名済みマニフェストの外にある `signature.created_at` から測られていました。マニフェストには新しい
    `session_issued_at` があり、`signBundleV2` と `sign_bundle_v2` が `session_expires_at` とともに書き込みます。
    上限はそこから測られ、上限がある場合、それを持たない bundle は拒否されます（V2-4）。
    それが検証者の時計より 30 秒を超えて先行していてはならず、上限がある場合は `session_expires_at` のない
    bundle も拒否されます。タイムスタンプはすべての SDK でミリ秒の精度で比較されます。この変更の前に署名された
    bundle は、セッションの最大継続時間のないポリシーのもとでは以前と同じように検証されます。
  - **署名されていない署名ブロックが署名と矛盾することがありました。** 今は `signature.signer.id` が RPR の
    `human_id`、`signature.signer.kids` が複合署名の kid、`manifest_hash` がマニフェストのハッシュ、
    `hash_alg` がスキーマの許す 2 つのいずれかでなければなりません。
    `signBundleV2` と `sign_bundle_v2` は RPR の `human_id` 以外の署名者 id を拒否します。Go の `SignBundleV2` と
    Rust の `sign_bundle_v2` は、すでに RPR からそれを取得しています。
  - **PQ チェックポイントが検証されていませんでした。** Merkle ルートや PQ 署名を変えたチェックポイントや、
    マニフェストが列挙しているのに存在しないチェックポイントでも検証に成功していました。今は bundle が列挙
    されたチェックポイントを過不足なく持ち、それぞれが自らの監査エントリーを対象とし、エージェントが両方の
    アルゴリズムで署名していなければなりません（V2-12）。
  - Go と Rust の検証者は `session_nonce` のない成果物や監査エントリーを受け入れていました。今は TypeScript と
    Python と同じく、すべてがマニフェストの nonce を持たなければなりません。
  - `tests/interop/v2/bundle_vectors.json` に新しいベクターを追加しました。それぞれ 1 つの欠陥について署名した
    もので、`must_reject_bundles` が 35 件、署名されていない署名ブロックの `must_reject` の変異が 4 件、
    `must_accept_bundles` の対照が 8 件です。ケースは `verifier_policy_overrides` を持つことがあります。
  - `lib/verify.js` は `dcp verify-bundle` の鍵を RPR の `binding_keys` の中で固定し、署名に使った kid のすべての
    エントリーが固定された鍵を持つことを求めます。これにより、署名者をまずパスポートの中で探す公開済みの
    SDK 2.1.1 でも固定が有効です。
- `@dcp-ai/express`（`dcpVerify`）、`@dcp-ai/openclaw`（`dcp_verify_bundle`）、Python の FastAPI
  ミドルウェア（`dcp_ai.fastapi.DCPVerifyMiddleware`）は、どの署名も検証せずに V2 の署名済み bundle を
  受け入れていました。確認していたのは bundle の構造とセッション nonce だけで（FastAPI のミドルウェアは
  `binding` フィールドから `composite_sig_valid` も設定していました）、署名のない bundle や偽造された bundle、
  署名後に意図が変更された bundle も検証済みと報告されていました。今は 3 つとも、すべての V2 bundle を
  SDK の検証者（`@dcp-ai/sdk` の `verifySignedBundleV2`、`dcp_ai.v2` の `verify_signed_bundle_v2`）と
  Ed25519 / ML-DSA-65 / SLH-DSA-192f のレジストリで、`DEFAULT_VERIFIER_POLICY` に設定済みのポリシーを
  重ねて検証します（`verifierPolicy`、`DCPVerifyMiddleware` の新しい引数 `verifier_policy`、後述の OpenClaw の
  オペレーターのポリシー）。`requireHybrid` は `hybrid_required` より下のリスク階層をすべてそこまで引き上げ
  （オペレーターの `pq_only` は `pq_only` のまま）、`risk_overrides` のない `default_mode` はすべての階層に
  適用されます。検証者のエラーと警告が返され、`composite_sig_valid` はその結果から得られます。
  `@dcp-ai/sdk` 2.2.0 が npm に公開されるまで、2 つの TypeScript パッケージはワークスペースの SDK
  （`"@dcp-ai/sdk": "file:../../sdks/typescript"`）に依存します。その検証者には上記の修正が入っています。CI は
  テストの前にそれをビルドし、3 つとも `tests/interop/v2/bundle_vectors.json` のすべてのケースに、その
  `verifier_policy_overrides` のもとで合格します。公開するには先に依存関係を `^2.2.0` に上げる必要があります。
  `publish-integrations.yml` は、ローカルパスに依存するパッケージを拒否するようになりました。
- 同じ 3 つの検証者は、V2 と判定されなかった bundle をすべて、検証者のポリシーにかかわらず V1 の検証者に
  回していました。V1 の bundle（Ed25519 の署名が 1 つで、耐量子の署名はない）は `requireHybrid` や
  `hybrid_required` のポリシーを通り抜け、バージョンを判定できない bundle は V1 として試されていました。
  今は、VERIFICATION.md V2-10 が古典のみの bundle を受け入れる場合にだけ V1 の bundle を受け入れます。
  すなわち、`allow_v1_bundles` が真で、`requireHybrid` が無効で、V1 パスポートの `risk_tier` に対する
  ポリシーのモードと、V1 の意図とポリシー決定のセキュリティ階層のモード（V1 の `risk_score` は 0 から 1 で、
  1000 倍する。ない場合は `elevated` とみなす）のうち厳しい方が、`classical_only` または
  `hybrid_preferred` である場合です。`DEFAULT_VERIFIER_POLICY` のもとでは、V1 の適合性テストの bundle
  （standard 階層の `send_email`）は合格し、同じ bundle で意図を `initiate_payment` にしたものは拒否されます。
  バージョンを判定できない bundle は拒否されます。
- `@dcp-ai/openclaw`: `dcp_verify_bundle` は、呼び出す側のモデルが制御するツールパラメーター
  `verifier_policy` から検証ポリシーを取り、失敗した結果とともに、検証されていない bundle の `agent_id` と
  `human_id` を返していました。今はポリシーがオペレーターのもの（`register(api,
  { verifierPolicy })` または新しい `configureVerifier`、`DEFAULT_VERIFIER_POLICY` に重ねる）です。
  パラメーターはポリシーをより厳しくすることしかできません（階層ごとにより厳しいモードにする。`pq_only` と
  それ以外のモードを組み合わせると `hybrid_required` になり、モデルがオペレーターの求める古典署名を外すことはできない。
  `require_*` は有効にすることだけ、`allow_v1_bundles` は無効にすることだけができ、その他のフィールドは
  エラー）。結果は
  `verification_mode` を返し、エージェント、プリンシパル、セッションを示すのは bundle が検証に成功した場合だけです。
- `@dcp-ai/express`: 判定のキャッシュは `signature.composite_sig` をキーとし、すべてのミドルウェアで共有されて
  いました。そのため、キャッシュ済みの署名を持つ別の bundle や、より厳しいポリシーを持つミドルウェアが
  「検証済み」の判定を再利用していました。さらに、キャッシュは際限なく大きくなり、セッションや鍵が期限切れに
  なった後やエージェントが失効した後も、TTL の間ずっと判定を保持していました。今は各ミドルウェアが独自の
  キャッシュを持ち、キーは bundle の正規形の SHA-256（`canonicalizeV2`。`JSON.stringify` が `null` のように
  出力していた `1e999` を含むものなど、正規形のない bundle は検証されるがキャッシュされない）で、
  `cacheMaxEntries`（新規、既定値 1000）個までの bundle を保持し、最も長く使われていないものから追い出します。
  エントリーは、TTL、マニフェストの `session_expires_at`、RPR の `expires_at`、パスポートのすべての鍵と RPR の
  すべてのバインディング鍵の `expires_at` のうち、最も早いもので期限切れになります。深く入れ子になった bundle で
  500 が返ることはなくなりました。
- `@dcp-ai/express`: `checkRevocation` はエージェントとそのパスポートの鍵についてだけ問い合わせ、黙って
  フェイルオープンしていました。今は、キャッシュヒットを含むすべてのリクエストで、RPR のすべてのバインディング
  鍵と bundle の署名の古典と PQ の kid についても問い合わせます。答えの得られない問い合わせ（サービスに到達
  できない、2xx 以外の応答、JSON でない本文や `revoked` を持たない本文）では、既定では引き続きリクエストを
  通します。新しい `revocationFailClosed: true` を指定すると拒否します。
- `@dcp-ai/express`: 未知のオプションや `verifierPolicy` のフィールド（`defaultMode`）、誤った型の値
  （`allow_v1_bundles: "false"`）は無視され、既定値が有効のままになっていました。今はミドルウェアの作成時に
  例外を投げます。
- `dcp_ai.fastapi`: Python の 4300 桁の制限を超える整数を含む、または入れ子が深すぎる `X-DCP-Bundle`
  ヘッダーや、検証者にとって深すぎる bundle で 500 が返っていました。今は 403 を返します。
  リストでない `pq_checkpoints` は拒否されます（チェックポイントなしとして読まれていました）。
  `verifier_policy={"risk_overrides": None}` は、`default_mode` をすべての階層に適用する代わりに既定の階層を
  保つようになり、未知のリスク階層は例外を投げます。`dcp_version` は強制されないことを文書に記しました。
- 3 つの README に「検証済み」の意味を記しました。bundle が内部で一貫しており、bundle 自身が列挙する鍵で
  署名されているということであり、検証者がプリンシパルの鍵を固定しない限り（どのミドルウェアもまだできない）、
  プリンシパルが誰かを証明するものではありません。また、`verifier_id` を伴う `require_audience_binding` は、
  リプレイを想定された検証者に限定します。
- Go と Rust の検証者は、マニフェストがコミットしているにもかかわらず、マニフェストと異なる `session_nonce` を
  持つ監査エントリー（または PQ チェックポイント）を受け入れていました（`spec/VERIFICATION.md` V2-4: nonce を
  持つすべての成果物と監査エントリーはマニフェストの nonce を共有する）。今は両方とも TypeScript と Python と
  同じように証跡とチェックポイントを確認し、エラーは `Session nonce mismatch in
  audit_entries[i]` です。共有ベクターは `audit_entry_session_nonce_differs` です。
- Rust の検証者は `manifest.canonicalization_profile` をまったく確認せず、Go の検証者は文字列でない値を無視して
  いたため、bundle はどの検証者も実装していないプロファイルを名乗ることができました
  （`spec/CANONICALIZATION_PROFILE.md` § 4、V2-3）。今は両方とも、TypeScript と Python と同じく、
  `"dcp-jcs-v1"` 以外の値をすべて拒否します。共有ベクターは `canonicalization_profile_unknown` と
  `canonicalization_profile_not_a_string` です。

- **レジストリのエラー時に Rust の公開を停止**（CI のみ。パッケージとバージョンは変更しません）。
  `tools/publish/crates-version-check.py` は TOML パーサーで Cargo パッケージの明示的な名前とバージョンを読み、
  公式の sparse インデックスに問い合わせます。存在・不存在を判断する前に全エントリーを検証し、yanked の
  バージョンやビルドメタデータだけが異なるバージョンも公開済みとして扱います。HTTP エラー（403、404、429、
  5xx を含む）、リダイレクト、不正・曖昧なエントリー、タイムアウトは公開を許可せずにジョブを停止します。
  転送の期限は 30 秒、監視プロセスの猶予は追加 1 秒、応答サイズの上限は 256 KiB です。対象はマニフェストに
  名前とバージョンを明示した既存 crate です。新規 crate の初回公開と workspace から継承した名前・バージョンは
  対象外です。Rust ツールチェーンと `cargo publish` は明示的な `skip=false` を必要とします。ループバックの
  テストと既存の npm 回帰テストを CI で実行します。これらのテストや変更のマージではパッケージを公開しません。

- **npm 公開ワークフローを trusted publishing（OIDC）に対応**（`main` の CI のみ。パッケージとバージョンは
  変わりません。まだ実行していません）。`publish.yml`、`publish-integrations.yml`、`publish-templates.yml` は、
  npm が trusted publishing で認証できるようにします。これには、パッケージごとにワークフローのファイル名を
  指定した trusted publisher を npmjs.com で設定する必要があります。その設定と確認が済むまで、また npm が
  トークン交換に失敗した場合は、`NPM_TOKEN` がフォールバックになり、その公開には来歴（provenance）の証明が
  付きません。OIDC を通った公開はまだありません。OIDC の権限を持つのは、何もインストールせず、パッケージの
  スクリプトも実行しないジョブだけです。インストールやビルドが必要なパッケージ（`@dcp-ai/sdk`、`@dcp-ai/wasm`、
  `@dcp-ai/cli`、および `anthropic-mcp`、`google-a2a`、`express`、`openclaw` の各インテグレーション）は、読み取り
  専用のジョブで tarball にまとめます。別のジョブが、その SHA-256 をビルドジョブの値と照合し、npm が tarball から
  読み取る名前とバージョンを確認してから公開します。公開済みバージョンの確認はフェイルクローズです
  （`tools/publish/npm-version-check.mjs`）。レジストリが「そのバージョンは存在する」または「存在しない」と
  答えた場合だけ、ジョブは先へ進みます。`tools/publish/test_publish_workflows.py` は、公開権限のない CI で
  3 つのワークフローファイルを検査します。マージしても何も公開されません。ワークフローが動くのは、GitHub
  Release の公開時と手動実行時だけです。crates.io への公開は引き続きトークンを使います。

<a id="added"></a>

### 追加

- **4 つの SDK における DCP-04 のハンドシェイクの改訂 2（`dcp-a2a/r2`）。** `main` のソースで、31/12/2026 の公開より後に追加され、
  その公開には含まれず、バージョンの変更もありません。DCP-04 §3 は引き続き改訂中で、その注意書きが適用されます。`dcp-jcs-v1` と NIST の
  KAT は変わりません。この提案は規範的ではなく、この API で DCP-04 への適合を表明することはできません。

  新しい API が、[改訂案](../../docs/proposals/a2a-handshake-r2/README.md)のハンドシェイク全体を実行し、続いてレコード層、
  鍵の更新、終了を扱います。セッション鍵や乱数を呼び出し側が渡すことはありません。エントリーポイントは次のとおりです。

  - TypeScript：`createR2Initiator` と `createR2Responder`
  - Python（`dcp_ai.v2.a2a_r2`）：`create_r2_initiator` と `create_r2_responder`
  - Go：`NewA2AR2Initiator` と `NewA2AR2Responder`
  - Rust（`dcp_ai::v2::a2a_r2`）：`R2Initiator::new` と `R2Responder::new`

  各エージェントは、新しいコンテキスト `DCP-AI.v2.A2AHandshake` のもとで、自身のパスポートの Ed25519 と ML-DSA-65 の鍵で
  トランスクリプトに署名します。このコンテキストは、`A2A_HANDSHAKE_CONTEXT`（TypeScript、Python）、`CtxA2AHandshake`（Go）、
  `CTX_A2A_HANDSHAKE`（Rust）としてエクスポートされます。`DCP_CONTEXTS` の 19 のコンテキストには含まれません。

  相手方は、次の条件を満たすバンドルの組（`human_id`、`agent_id`）として受け入れられます。

  - `hybrid_required` のモードで検証に成功すること
  - そのプリンシパルがローカルの信頼セットにあること
  - そのセッションウィンドウの範囲内にあること
  - `intended_verifier` がないか、ローカルの `agent_id` を指定していること
  - 十分に新しい失効スナップショットがあること

  鍵交換は X-Wing（ML-KEM-768 + X25519）で、方向ごとに別々の鍵を使います。セッションは、遅くとも相手方のバンドルと
  ハンドシェイク鍵の有効期限までに終わります。

  この実装には、委任（`mandate_verification_failed` で拒否されます）、再開、HelloRetry、ディレクトリによる固定、
  メッセージの JSON スキーマ、WASM は含まれません。r1 のヘルパーは変わらず、r2 とは相互運用しません。

  4 つの SDK は `tests/interop/v2/a2a_r2_vectors.json` を再生します。各 SDK が生成するハンドシェイクのメッセージと
  レコードはすべて、このファイルとバイト単位で一致します。Python は、X-Wing の ML-KEM の部分を、記録された展開済みの鍵に
  照らして確認します。このファイルは `sdks/typescript/src/__tests__/generate-a2a-r2-vectors.ts` が書き出します。

  Rust SDK は、RustCrypto のクレート `hkdf` 0.12.4、`hmac` 0.12.1、`aes-gcm` 0.10.3、`aes` 0.8.4 を追加します。また、
  すでに依存関係にあった `curve25519-dalek` 4.1.3 と `subtle` 2.6.1 を、直接の依存関係として記載します。
  [API リファレンス](../../docs/API_REFERENCE.md#a2a-handshake-r2)を参照してください。

- **エンタープライズ統合リハーサル**（新しい [tools/enterprise-rehearsal/README.md](../../tools/enterprise-rehearsal/README.md)。
  プロトコル、SDK、アダプターの外にある任意のキットで、SDK、アダプター、プロファイル、デフォルト、ワイヤーの変更はなく、
  `dcp-jcs-v1` も変わらず、何も公開しません）。1 つのコミットから TypeScript SDK、Express アダプター、Python SDK を
  ビルドして新しいコンシューマーにインストールし、すべてのプロセスを所有するスーパーバイザーの下で、Express と FastAPI の
  アプリケーションをループバック上で実行して、実行前に書かれた期待値と照合します。鍵、トークン、テナントは合成のもので
  TEST ONLY と明記され、実行の最後に秘密情報は削除されます。ガイドには、このリハーサルが示さないことも記しています：
  Go、Rust、WASM のエンドツーエンド、本番の TLS、PKI や OIDC、KMS や HSM、厳密に 1 回だけの実行、そして公開済み
  パッケージについてのいかなる主張です。

- **公開インターフェースを通じた適合性**（ローカルのソース。新しい規則、スキーマ、プロファイルはなく、
  `dcp-jcs-v1` も変わりません。新しいエクスポートは下記の WASM の修正だけです）。
  `tools/conformance/wrappers/wasm-browser.mjs` は、Chrome 上で公開クラス `DcpWasm` を通じてキットのカタログを
  実行します：`/1`、`/2`、ポリシー、構造、スキーマ、`/5` の 590 ケースです。別の直接セクションが 103 ケースを
  追加します：ドメイン分離、セキュリティティア、ハイブリッドの署名・検証の往復、P-ED-1 の複合原像です。ランナーには
  セルフテストがあります。
  - `sdks/rust/tests/wasm_ped1_vectors.rs` は、P-ED-1 コーパスをプロバイダーのレベルで、Node 上の wasm32 で実行します。
  - 4 つの SDK のそれぞれに、バイトからのアドミッションと委任のアクティベーションの設定エラーのテストを追加しました。
  - CI はこれらすべてを実行します。
  - WASM には、引き続きアドミッション、委任状チェーン、アクティベーションの API がありません。

- **委任付きアドミッション、バイトからのアドミッション、マンデートの確認応答（オプトイン）**（TypeScript、Python、Go、
  Rust の SDK のローカルのソース。公開済みのどのバージョンにも含まれない。バージョンの変更なし）。既定でこれらを呼ぶ
  ものはなく、既存の関数、結果、コード、ベクターは変わりません。WASM、CLI、playground、リファレンスのサーバー、
  アダプター、キットはこれらを公開しません。
  - `admitDelegatedBundleV2` とその対応関数は、末端のバンドルを、その DCP-09 のマンデートチェーンと、委任する各
    エージェントのバンドル 1 つずつと一緒に、1 つの `now` で、運用者の信頼セット、プロファイルまたはポリシー、
    エージェント・鍵・マンデートの失効のスナップショットのもとでアドミッションします（`spec/profiles/admission`
    § 10、`DELEGATION_*` のコード、`tests/interop/v2/delegated_admission_vectors.json`）。
  - `admitSignedBundleV2FromBytes` とその対応関数は、署名付きバンドルをバイトとして受け取り、どのパーサーよりも前に、
    実験的なスキャナーが拒否するものと単純な整数でない数値（`NUMBER_NOT_PORTABLE`）を拒否し、SDK のパーサーが
    スキャナーの正準なバイトを再現することを求めます（`INGRESS_PARSER_MISMATCH`）。§ 11、
    `tests/interop/v2/v1_ingress_vectors.json`。`dcp-jcs-v1` は変わりません。
  - 新しい記録 `schemas/v2/mandate_acknowledgment.schema.json`（`dcp09-mandate-ack-v1`）。新しいコンテキスト
    `DCP-AI.v2.MandateAcknowledgment` のもとで署名され、`createMandateAcknowledgment` と
    `evaluateDelegationActivationV2` とその対応関数を伴います（DCP-09 § 3.3.1、アドミッションプロファイル § 12、
    順序付きの `ACK_*` コード、`tests/interop/v2/mandate_acknowledgment_vectors.json`）。TypeScript と Python の
    `DCP_CONTEXTS` マップは 19 項目を保ち、このコンテキストは別の定数です。アクティベーションはどの行為も認可せず、
    エージェントがマンデートを理解したことも示しません。

- **実効ポリシーのカタログ（契約 `/5`、オプトイン）**（`main` のキットとテストで、パッケージのリリースではない。
  `tools/conformance/`）。`external-effective-policy-catalog.json` は署名済み bundle の検証 130 件を、判定結果と、各実装の
  検証器が同じ検証の中で解決した検証モードとセキュリティティアで判定する。112 ケースは両方の値を必須とし、V2-2 に
  失敗する 14 の bundle とそれより前の 4 つの拒否では値が欠けてもよく、報告された値は既知で整合的でなければならない。
  `tests/interop/v2/effective_policy_vectors.json` は、コミット済みの TEST-ONLY 鍵で署名した 17 ケースを加える。要求した各
  モードでの elevated と maximum の肯定例、`risk_score` の境界、`security_tier` の下限、デフォルトを置き換えるパスポートの
  オーバーライドである。5 つのラッパーは自らの SDK の結果のフィールドで `/5` に応答する。`/1` から `/4`、そのカタログ、SDK
  とその API は変わらない。CI は自己テストとカタログを 5 つのラッパーで実行する。

- ML-DSA-65 の検証ベクトル（`tests/nist-kat/ml-dsa-65/`）、05/11/2026 に開発。テスト、CI、ドキュメントのみで、SDK のコード、API、マニフェスト、ロックの変更はありません。既存の ML-DSA-65 のプロパティテストも変わりません。
  - コンテキストが空の 204 ケースを、TypeScript、Python、Go、Rust の各 SDK の実際のプロバイダーと、wasm32 向けにコンパイルした Rust プロバイダー（CI では Node、ローカルではブラウザ）で実行します。内訳は NIST ACVP sigVer tc39（テストグループ 3、ML-DSA-65、外部インターフェース、pure モード、コミット `a7f283cd`）と C2SP Wycheproof の 203 ケース（コミット `20b25694`、Apache-2.0、NIST の出典ではない）で、有効 77、無効 127 です。各ファイルの SHA-256 を確認します。
  - プロバイダーは FIPS 204 の空のコンテキストで検証するため、空でないコンテキストのケース（NIST tc31～tc45 のうち tc39 以外、Wycheproof tc3～tc5 と tc153～tc156）は除外し、ID で確認します。エラーを拒否として扱うのは、鍵と署名の長さのケースで、プロバイダーのエラーと完全に一致する場合だけです。
  - CI の WASM ジョブは wasm32 の対象を実行し、3 つのテストがすべて合格しなければ失敗します。これらのケースに合格しても、ライブラリやモジュールの NIST 検証にはなりません。[NIST KAT](../../tests/nist-kat/README.md#ml-dsa-65-verification-vectors)。
- 上限のあるワークロードの規模変化（`tools/conformance-perf-scale.js`、レポート契約 `dcp-ai-perf-scale/1`）、05/11/2026 に開発。SDK、マニフェスト、ロックの変更はなく、`dcp-ai-perf/1` とその子プロセスも変わりません。
  - 4 つの次元をそれぞれ 3 つのサイズで扱います（文字列のバイト数、入れ子、監査エントリ、委任状チェーンの長さ）。各サイズには、署名し直した有効な対照、署名が古い対照、スキーマの対照があり、各負の対照のカテゴリーを最初のエラーで確認します。bundle は 5 つの SDK、委任状チェーンは 4 つの SDK で、別の `dcp-ai-perf-mandate/1` の子プロセスを通じて実行します。
  - コーパスは TEST-ONLY の鍵で一度だけ生成し、その正確なバイト列から測定し、子プロセスの前に Ajv と SDK を使わない完全性と署名の確認で検査します。
  - メモリは、観測ごとに新しい子プロセスのカーネルによる RSS の最大値です（`tools/conformance/perf/rusage.py`）。ヒープは測定しません。
  - スーパーバイザーが期限に実行と、それが起動したすべてのプロセスを停止し、不完全な後始末はそのとおりに報告します。
  - CI は自己テストと最小サイズのスモークを実行します。判定、件数、単位、後始末を確認し、速度やメモリの閾値は設けません。
    [適合性キット](../../tools/conformance/README.md#bounded-workload-scaling)。
- 差分テスト（`tools/difffuzz`）。05/11/2026 に開発。SDK、マニフェスト、ロックの変更はありません。
  - `run-mandates.mjs` は、署名し直した同じ DCP-09 委任状チェーンを、契約 `/4`（形式 `dcp-mandatefuzz/1`）を通じて
    TypeScript、Python、Go、Rust のチェーン検証器に送ります。各実行は、11 系統の 73 バリアントを適用できる各深さで
    網羅し（167 ケース）、その後、上限のあるランダム変異体を実行します。各バッチに肯定対照と古い署名の対照を含め、
    DCP-09 §3.5.2、正規化プロファイル、RFC 8259 が決める場合だけ期待値を書き、最初の検出事項でレビューのために
    停止します。縮小は各候補を署名し直し、再現は型付きでハッシュに結び付けられています。
  - `--transport-probe` は、契約 `/4` が `NaN` トークン、バイトオーダーマーク、`1e400` をどう扱うかをラッパーごとに
    記録します。これは観察です。ラッパーの拒否が SDK の拒否として数えられることはなく、TypeScript と Python の SDK
    が `1e400` に返す拒否も意味上の規則の証拠にはなりません。
  - bundle のファザーは `--sdks five` で、WASM にコンパイルした Rust SDK（Node でホスト）を 5 番目の検証器として
    加えます。レポートと新しい検出事項は SDK 集合を記録し、以前の検出事項はちょうど 4 SDK で再現します。
  - 差分テストの CI ジョブが両方のハーネスを実行します。

- 外部適合性キット：オプトインの委任カタログ `--catalog delegation`（契約 `dcp-ai-conformance-external/4`、
  `tools/conformance/external-delegation-catalog.json`、`mandate_chain_vectors.json`、`mandate_chain_time_vectors.json`、
  `mandate_domain_vectors.json` の 97 ケース、SHA-256 で固定）。唯一の操作 `verify_mandate_chain` は、チェーンと鍵を
  フィクスチャのバイトそのままで、失効した ID と検証時刻とともに送ります。判定するのは判定結果だけで、`valid` と、
  受理されたチェーンの実効の層です（DCP-09 §3.5.2 規則 6）。エラーの文言と深さは診断として報告します。87 ケースは
  規範ケースです。`chain_time` の 10 ケースは DCP-09 が定めていない慣例（ミリ秒の精度、署名鍵の有効性）に依存する
  参考ケースで、別に報告され、合格にも不合格にもなりませんが、そのいずれかへの失敗した応答はエラーです。各拒否は
  その規則を示し、コントロールが合格した場合にだけ数えられます。両者の関係はランナーがバイトで確認します。
  TypeScript、Python、Go、Rust のラッパーはリクエストの時刻で SDK を通じて応答し、WASM はチェーンの関数を
  エクスポートしないため `/4` を拒否します。CI は判定器の自己テスト（17）、ラッパーのテスト（19、4 つのラッパーが
  必須）、4 つのラッパーそれぞれでの 97 ケースを実行します。`/1`、`/2`、`/3` は変わりません。
- 外部適合性キットに性能ベースラインのツール `tools/conformance-perf.js`（契約 `dcp-ai-perf/1`）を追加しました。このチェックアウトの 5 つの SDK の規範的な V2 検証器を、コミット済みの 6 つのワークロード（ハイブリッドのバンドル、無効な Ed25519 署名と ML-DSA-65 署名、3 つの二次 SHA3-256 のケース）について、同じ入力バイト列、ポリシー、検証時刻で測定します。
  SDK ごとに公開エントリーポイントを通る 1 つのインプロセスの子プロセスを使い、ウォームアップと計測をラウンドロビンで行い、すべての呼び出しを確認します。すべてのサンプルを保持し、最近接順位の統計を付けます。
  測定対象をビルドし、SDK ごとにソース、マニフェストとロック、成果物のハッシュ、ツールのバージョンを記録します（`--no-build` は差異や欠落を拒否します）。速度の閾値、ランキング、割り当てた割合はなく、結果はローカルにとどめます。CI はネイティブのジョブでセルフテストと 5 つの SDK のスモーク実行を行います。
- Rust（`dcp_ai::v2::types`）と Go（`v2`）の SDK に `RawAuditEventV2` を追加しました。受信した V2 の監査エントリーをデコードしたとおりに保持し、未知のメンバーも含め、あらゆる深さの各メンバーの有無と `null` を保つため、dcp-jcs-v1 の正規化器が受け入れる限り、正規化されたバイト列、`prev_hash`、マークルの葉は入力のものと同じです。
  Rust はデコードされた `serde_json::Value` を保持し（オブジェクト以外には `RawAuditEventError`）、Go はバイト列をそのまま、入力時と出力時にコピーして保持し、厳密に 1 つの JSON オブジェクト以外を拒否します。どちらも修復や再署名は行わず、無効な証拠は同じ理由で無効のままです。
  既存の `AuditEventV2` と `AuditEvidenceV2` は変わらず、転送には損失があることを文書化しました（明示的な `null`、未知のメンバー、`null` になる存在しない `pq_checkpoint_ref`）。
  新しい共有ベクトル `tests/interop/v2/audit_entry_roundtrip_vectors.json` は、手書きの dcp-jcs-v1 テキストを持つ 14 のエントリー（TypeScript、Python、Go、Rust の正規化器が再現します）と、新しい型が同じエラーで拒否し続ける変更を持つ署名済みバンドルを提供します。Go のバンドルビルダー、V1 の型、Python の `AuditEventV2` モデルは変わりません。
- 外部適合性キットのエビデンスカタログ（契約 `/2`）に `--assessment verdict` を追加しました。`error_contains` を持つ 146 件の拒否を `verified: false` だけで判定し、それ以外の規則、制御、終了コードは変えません。これにより、判定が正しく独自のメッセージを返す実装がそれを示せます。
  文言は診断として報告されます（`matched`、`differs`、`no_message`、または理由付きの `not_evaluated`）。これらの各ケースは `spec/VERIFICATION.md` の手順を示し、ランナーは実行前にそのアンカーと、すべての制御が単純な肯定ケースであることを確認します。
  レポートは `/2` の wire の契約とは別に `dcp-ai-conformance-assessment/1` を宣言し、カタログの文章を `catalog_claim` と `catalog_limits` に残します。オプションなし、または `--assessment legacy` では判定とレポートは変わらず、`/1` と `/3` のカタログはこのオプションを拒否します。
  カタログ、フィクスチャ、ラッパーは変わりません。CI は 5 つのラッパーをすべて必須にしてこの評価を実行します。
- 外部の適合性キット：オプトインのアドミッションのカタログ `--catalog admission`（契約 `dcp-ai-conformance-external/3`、
  `tools/conformance/external-admission-catalog.json`、140 ケース：`admission_vectors.json` の 65 の結果のベクトル、71 の設定のケース、
  ベクトルの入力から組み合わせた 4 つのケース）。TypeScript、Python、Go、Rust のラッパーは、SDK の組み合わせたアドミッションの関数と
  読み込み関数を通じて、リクエストの `now` で答えます。判定は、フィールドの型、spec/profiles/admission の規則（`action_authorized` は
  `false`、`admitted` はコードが 1 つも加えられなかったときに限る）、正確なフィールド、段階ごとの生のコードの順序とその繰り返しを
  確認します。否定のケースは、その対照が合格した場合にだけ数えられます。答えは射影であり、内包する検証は判定しません。WASM の
  ビルドにはアドミッションの API がなく、エミュレートしません。CI は判定のセルフテスト（60）、ラッパーのテスト（26、4 つの
  ラッパーが必須）、そして 4 つのラッパーそれぞれで 140 ケースを実行します。証拠のセルフテストの偽の実装は、TypeScript の
  ラッパーに非同期の spawn で届くようになり、期限と終了の確認を伴います：9 MB のリクエストを渡す同期の spawn が期限まで
  待ち続けるのが観察されたためです。`/1` と `/2` は変わりません。
- **正規化の候補：`dcp-jcs-v1` の側のゲート 7 を測定。** 新しい公開フィクスチャ `tests/interop/candidate/gate7-v1-negatives.json` は、単位の 8 つのクラスそれぞれの欠陥を、18 のバイトの位置で、`dcp-jcs-v1` の凍結した 2 つの基準に注入します。制御としての 2 つの基準を含めて 38 ケースです。
  5 つの実装の 10 の構成について、推論した期待値を記録しています。TypeScript、Python、Go、Rust の SDK と、Node 上の WASM パッケージです。
  それぞれの新しいテストが 380 件の比較を実行します。実験的な検証器は、同じバイト列、時計、ポリシーで、同じ実装の現在の経路の結果を返さなければならず、両方が期待値と一致しなければなりません。
  エンベロープの 3 ケース（30 件の確認）は別の境界として扱い、等価性は主張しません。標準ライブラリだけの厳密なチェッカーとその陰性の制御は、CI の適合性のジョブで実行します。
  記録表はゲート 7 をサンプルで満たしたとしています。テストと文書だけの変更で、SDK の API、プロファイル、既定値、`dcp-jcs-v1` は変わりません。候補は実験的でオプトインのままで、何も公開しません。
  [docs/proposals/canonicalization-candidate/README.md](docs/proposals/canonicalization-candidate/README.md#185-gate-7-on-the-dcp-jcs-v1-side-testsinteropcandidategate7-v1-negativesjson) を参照してください。
- **外部適合性ランナーの証拠カタログ：マークルと署名の検証。** `--catalog evidence` は、任意で選ぶカタログ（`tools/conformance/external-evidence-catalog.json`、契約 `dcp-ai-conformance-external/2`、241 ケース）をコミット済みの公開フィクスチャに対して実行します。
  葉が 1、2、3、5 枚の正確な二重マークルルート、コミット済みの攻撃と決定的な改変を含む複合署名と古典署名のみの署名の検証、各ケースのコミット済みのオーバーライドを適用した `default_verifier_policy` による `bundle_vectors.json` の規範的な V2 署名済みバンドルの検証、二次 SHA3-256 ベクターを、すべて固定した `verification_time` で扱います。
  陰性ケースは対照が合格した場合にだけ数えられ、エラーを伴う `verified: true`、`error`、`unsupported` は決して合格になりません。
  5 つのラッパーはどちらの契約も受け付けます。既定のカタログ、契約 `/1` とその 38 ケースは変わりません。
  CI は 241 ケースとセルフテストを 5 つすべてのラッパーで実行します。合格は受け入れ、信頼、認可のいずれでもありません。
  「修正」の `wasm_dual_merkle_root` の修正を除き SDK の変更はなく、パッケージも公開しません。
  [tools/conformance/README.md](../../tools/conformance/README.md#evidence-catalog-merkle-and-signature-verification) を参照してください。
- **外部適合性ランナー向けの Go、Rust、WASM のラッパー。** `tools/conformance/wrappers/build.mjs` は、このチェックアウトから Go SDK、Rust SDK、Rust SDK の WASM ビルドのラッパーをビルドします（`-mod=readonly`、`--locked`。
  SDK のマニフェストやロックファイルは変わりません）。
  各ラッパーは実際の API で同じ 38 ケースを実行し、正規化関数を 1 回だけ呼び、文書化された拒否だけを拒否として扱います。
  WASM のラッパーはブラウザーではなく Node 上で実際の `.wasm` を実行し、エクスポートが結果の中で返す `{"error": …}` との衝突を保守的に扱います。
  CI は 3 つをビルドし、必須のジョブとして実行します。パッケージは公開しません。
  [tools/conformance/README.md](../../tools/conformance/README.md#go-rust-and-wasm-wrappers) を参照してください。
- **外部適合性ランナー（`tools/conformance-external.js`）。** 別のバージョン付きカタログ（`tools/conformance/external-catalog.json`、契約 `dcp-ai-conformance-external/1`）を、argv として指定した任意の実装に対して、stdin の JSON リクエスト 1 つと stdout の JSON レスポンス 1 つで実行します。
  対象は `dcp-jcs-v1` の正規化 30 ケース（コミット済みの 19 の `edge_cases` を含み、うち 3 つは拒否されなければならない）と SHA-256 / SHA3-256 のダイジェスト 8 ケースで、いずれもコミット済みの期待値を使います。
  `@dcp-ai/sdk` と Python の `dcp_ai` のラッパーを含み、CI は両方を実行します。
  既存の適合性コマンド、カタログ、レポートは変わりません。合格が示すのは、この 38 ケースに合格したことだけです。
  [tools/conformance/README.md](../../tools/conformance/README.md#external-implementations) を参照してください。
- FastAPI の `cancel_on_disconnect` が、ミドルウェアの順序にかかわらず動作するようになりました。去った
  クライアントへの ASGI 応答は、何のメッセージもない状態ではなく、空の `499`（「client closed request」: 登録済みの
  ステータスではなく、DCP のステータスでもない）、`Content-Length: 0`、`Cache-Control: no-store` で終わります。
  - これらは DCP の応答による 2 つの ASGI メッセージで、`http.disconnect` を受け取った後にだけ送られ、接続を
    続けているクライアントには決して送られません。DCP の外側にある `BaseHTTPMiddleware` は
    `http.response.start` を必要とし、以前は「No response returned.」で失敗していましたが、今は正常に完了し
    499 を記録します。
  - ネットワークに何が届くかはサーバー次第です。uvicorn（計測済み、h11 で 0.54）は、なくなった接続に対しては
    何も書き込まず記録もしません。ASGI のもとでは、別のサーバーが `OSError` のサブクラスを送出することがあります。
  - アドミッションの `request.state.dcp_agent` は、クライアントがまだいることが分かってから公開されるように
    なりました。そのため、去ったクライアントはアドミットされたコンテキストを残しません。オペレーター自身の
    コードが設定した値には手を触れません。
  - 本文の途中で去ったクライアントにも、同じ終わり方になります（以前は何もありませんでした）。
  - どの層の本当のエラーも引き続き伝播します。その他は何も変わりません。オプション、既定値、本文の上限、
    スーパーバイザー、`DenyListWorkers` は同じです。
- クライアントの切断（オプトイン）: `@dcp-ai/express` の `cancelOnDisconnect`、
  `dcp_ai.fastapi.DCPVerifyMiddleware` の `cancel_on_disconnect=True`。
  - **何をするか。** アドミッション中にクライアントが本当に去ったとき、そのリクエストの、そしてそのリクエスト
    だけの、監督下にあるソースの呼び出しをキャンセルします。その枠は、ソースが本当に終わるまで占有されたままです。
    そのリクエストについてそれ以上は何も行わず、何も送りません。ハンドラー、`next`、キャッシュへの書き込み、
    `onFailure`、応答のいずれもありません。
  - **Express。** 去るとは、応答が送信前に閉じること、または本文が不完全なままリクエストが閉じることです。
    正常なリクエスト自身の `close` は該当しません。
    - すべてのソース関数が監督下にあり、`checkRevocation` がなく、キャンセルに対応するスーパーバイザーが
      必要です。すなわち、このバージョンのスーパーバイザーの新しい `runWithSignal` 機能です（ESM と CJS、
      両パッケージ）。
    - `run`、その 4 つの引数、`version: 1` は変わらず、古いパッケージのスーパーバイザーもオプションなしで
      引き続き動作します。
    - 監督下にある呼び出しの判断は、シグナルが中断される前に一度だけ行われるようになりました。`close()` に
      再入する中断のリスナーは何も変えません。
    - 新しい結果 `cancelled`、カウンター（`stats().cancelled`、型では省略可能）、テレメトリーの理由を追加しました。
  - **FastAPI。** `max_body_bytes`、監督下にあるすべてのソースの callable、同期の `tenant` callable が
    必要です。
    - ミドルウェアはアドミッション中に保留中の `receive()` を 1 つ監視し、次の読み手に引き渡します。何も 2 回
      読まれず、失われることもありません。また、完全な応答の後に送られる `http.disconnect` を、クライアントが
      去ったとはみなしません。
    - オプションありでは、本文の途中で去ったクライアントには 400 の代わりに何も返しません。
    - 最初の形では、ミドルウェアはアプリケーションの他の `BaseHTTPMiddleware` 層を包む必要がありましたが、
      その要件はなくなりました（上のエントリーを参照）。
    - `SourceSupervisor` と `DenyListWorkers` は変わりません。OpenClaw にはこのオプションはありません。
  - オプションなしでは何も変わりません。
- `dcp_ai.v2.DenyListWorkers` と `deny_list_revocation_source(..., workers=...)`（オプトイン）: Python の
  拒否リストのヘルパー向けの、実際のダウンロードスレッドの上限です（`max_workers` は 1〜64、
  `max_workers_per_tenant` は省略可能、オブジェクトごと）。各ダウンロードは専用の非デーモンスレッドで実行され、
  枠を確保した後に開始し、ダウンロードが本当に終わったとき（タイムアウト、キャンセルされた呼び出し、C3 の
  スーパーバイザーの期限、閉じたイベントループの後も含む）にだけ枠を解放します。空き枠のない呼び出しは、
  キューも接続もなしに、ただちに `REVOCATION_UNAVAILABLE` を受け取ります。ダウンロード、本文の確認、解析、
  エラーはオプションなしの場合と同じです。`timeout` の後に届いた、または使われた結果は
  `REVOCATION_UNAVAILABLE` です。`close()` は実行中のダウンロードを待つことも止めることもせずに新しい
  ダウンロードを拒否します。`stats()` は URL、テナント、ヘッダーを含みません。フォークしたプロセスでは、親の
  ロックに触れずに拒否します。プロセスの終了は、`asyncio.to_thread` と同様に、まだ実行中のダウンロードを
  待ちます。DNS、TLS、urllib を止めるものはありません。`workers` なしでは何も変わりません。`timeout` の
  ドキュメントを修正しました。それが制限するのは各ソケット操作と本文の読み取りであり、DNS の解決や
  少しずつ届くステータス行ではありません。
- ソースのスーパーバイザー（C3）のもとでの失効の確認（オプトイン）。対象は `@dcp-ai/express`、`@dcp-ai/openclaw`、
  `dcp_ai.fastapi.DCPVerifyMiddleware` です。これまで拒否されていた `supervise: { revocation: true }` /
  `supervise={"revocation": True}` は、strict-v1 の失効ソースをスーパーバイザーのもとで実行し、
  `revocationTimeoutMs` / `revocation_timeout` を期限とします。期限はタイマーの範囲（1〜2147483647 ms の整数、
  最大 2147483.647 s）に制限されます。`supervise` は信頼の期限、`revocation`、またはその両方を受け付けるため、
  静的な信頼セットでも失効の確認を監督できます。信頼と失効の呼び出しはスーパーバイザーの容量を共有し、枠は
  そのソースが本当に終わったときにだけ解放されます。応答は変わりません。タイムアウト、空き枠なし、閉じた
  スーパーバイザーは、失敗したソースと同じ `REVOCATION_UNAVAILABLE`（Express と FastAPI では 403）になり、
  `REVOCATION_INVALID` のエラーは期限の前にだけ有効です。TypeScript のソースは
  `(subjects, { tenant, signal })` を受け取り、`denyListRevocationSource` はそのシグナルで fetch も中断し、
  テレメトリーは `source: 'revocation'` を報告します。OpenClaw の `configureVerifier` は、どのソースを監督して
  いるかにかかわらず、呼び出しが進行中のスーパーバイザーの置き換えを拒否します。FastAPI には非同期の
  `revocation_source` が必要です。オプションありの場合だけの動作の変更: 自らのキャンセルを抑止する FastAPI の
  ソースは、遅れて届いたスナップショットではなく、期限の時点で `REVOCATION_UNAVAILABLE` になります。制限
  されないもの: ソースが独自に始める処理、たとえば `deny_list_revocation_source` の `asyncio.to_thread`
  ワーカーで、その I/O はキャンセルされません。オプションなしでは何も変わりません。
- `dcp_ai.fastapi.DCPVerifyMiddleware`: 非同期の `trusted_principals` に対する期限と容量（オプトイン）。
  `dcp_ai.fastapi` からだけエクスポートされる `SourceSupervisor(max_in_flight=..., max_in_flight_per_tenant=None)`
  と、`supervise={"trust_timeout": seconds}` を伴う `source_supervisor`（両方をあわせて使う）。ソースは
  スーパーバイザーが所有する Task として実行されます。期限の後に届いた信頼セット（`loop.time()` で、到着時と
  使用時に確認）、空き枠のない呼び出し（キューなし）、閉じたスーパーバイザー、別のイベントループに結び付いた
  スーパーバイザーは、失敗したソースと同じ 503 になります。枠は Task が本当に終わったときにだけ解放されます。
  `close(drain_timeout)` と `stats()` を提供します。これらのオプションとともに静的または同期の
  `trusted_principals` を使うと `AdmissionConfigError` を送出します。この最初の段階では
  `{"revocation": True}` も同様でしたが、今は受け付けます（上の失効のエントリーを参照）。スーパーバイザーは
  イベントループごとに 1 つです。キャンセルを無視するソースを止めたり、CPU を隔離したりはしません。これらの
  オプションなしでは何も変わりません。
- `@dcp-ai/express` と `@dcp-ai/openclaw`: `trustedPrincipals` 関数に対する期限と容量（オプトイン）。
  `createSourceSupervisor({ maxInFlight, maxInFlightPerTenant?, onSourceEvent? })` がスーパーバイザーを作り、
  `supervise: { trustTimeoutMs }` を伴う `sourceSupervisor` がそれを適用します（両方をあわせ、
  `trustedPrincipals` を関数として使う）。その場合、関数は `{ tenant, signal }` を受け取ります。
  到着時に単調時計で測って期限の後に届いた信頼セットは使われず、空き枠のない呼び出し（キューなし）や閉じた
  スーパーバイザーも同様です。結果は失敗したソースと同じです（`TRUST_SOURCE_FAILED`、Express では 503）。
  枠は関数が本当に終わったときにだけ解放されます。容量はスーパーバイザーのオブジェクトごとで、両パッケージと
  その ESM、CJS のビルドの間で共有できます。`close({ drainMs })` と `stats()` を提供し、カウンターは
  `Number.MAX_SAFE_INTEGER` で止まります。OpenClaw の `configureVerifier` は、そのスーパーバイザーのもとで
  始まった呼び出しが進行中である間（ソースを呼ぶ前も含む）や、そのソースがまだ実行中である間は、`close()` の
  後であっても、スーパーバイザーの置き換えや削除を拒否します。ソースの処理を止めたり、CPU を隔離したりは
  しません。これらのオプションなしでは何も変わりません。この最初の段階では
  `supervise.revocation: true` は拒否され、失効の確認は `revocationTimeoutMs` のままでしたが、今は受け付け
  ます（上の失効のエントリーを参照）。
- `dcp_ai.fastapi.DCPVerifyMiddleware(max_body_bytes=...)`: リクエスト本文に対するバイト単位の上限
  （オプトイン）。既定は `None` で、以前と同じく上限なしです。正の整数でなければ `AdmissionConfigError`
  `CONFIG_INVALID_VALUE` になります。この場合、ミドルウェアは、bundle がヘッダーにある場合や
  `require_bundle=False` の場合も含め、まず本文を読みます。上限を超える `Content-Length`、または上限を超えて
  受信したバイト（`Content-Length` なし、チャンク形式、または誤った値）は、残りを受信せず、解析、信頼の解決、
  検証、ルートへの到達もせずに `413` を受け取ります。不正または重複した `Content-Length`、送信中の切断は
  `400` を受け取ります。上限内の本文は以前と同じように処理され、引き続きルートに届きます。制限するのは
  受信したバイトであり、展開、JSON の深さ、時間ではありません。これはデプロイ上の制限であり、プロトコルの
  一部ではありません。このオプションには、ミドルウェアで読んだ本文をルートに引き渡す Starlette 0.28.0 以降が
  必要です。それより古い、または特定できない Starlette では、ミドルウェアの構築時に `AdmissionConfigError`
  `CONFIG_INVALID_VALUE` を送出します。パッケージの最小バージョンは変わらず、オプションなしでは何も確認しません。
- アドミッション: 信頼されたプリンシパルと `strict-v1` プロファイル（`spec/profiles/admission`、
  `docs/ADMISSION.md`）。検証済みの bundle が証明するのは、完全性と、bundle が列挙する鍵による署名です。
  オペレーターの信頼セット（`schemas/v2/principal_trust_set.schema.json`）により、検証者は、bundle の
  プリンシパルの署名（RPR とマニフェスト、古典と PQ）を検証した鍵が、その `human_id` の信頼された有効な鍵で
  ある場合にだけ bundle をアドミットできるようになりました。`strict-v1`
  （`schemas/v2/admission_profile.schema.json`）は、オペレーターが固定する要件を加えます。V2 のみ、すべての
  階層でハイブリッド署名、セッションバインディング、オペレーターの `verifier_id` と等しい署名済みの
  `intended_verifier`、最長 300 s の署名済みセッション、そしてエージェントと検証済みのすべての署名者の鍵を
  対象とする、作成から 300 s 以内の失効スナップショット（`schemas/v2/revocation_snapshot.schema.json`）です。
  その設定は要件を厳しくすることしかできず、弱める値は `CONFIG_PROFILE_CONTRADICTION` になります。結果は
  `verified` を保ち、`principal_trust`、`profile_compliance`、`admitted`、`recorded_decision`、
  `trust_set_version`、コード付きの `errors`、常に `false` の `action_authorized` を加えます。アドミッションは
  行動を認可しません。
  - SDK: TypeScript（`admitSignedBundleV2`、`evaluateAdmissionV2`、`createPrincipalTrustStore`、
    `resolveStrictV1Profile`、`revocationSubjects`、`revocationSnapshotFromDenyList`）、および Python、Go、
    Rust の同じ関数。4 つの検証者は省略可能な時計を受け取り、署名の各構成要素をどの鍵で検証したか
    （`signer_keys`）を報告します。Rust では、`V2VerificationResult` は 10 個のフィールドを保ち、
    `verify_signed_bundle_v2` / `verify_signed_bundle_v2_with_policy` は型を保つため、それらに対して
    ビルドしたコードは引き続きコンパイルできます。鍵は新しい `verify_signed_bundle_v2_at` から得られ、これは
    `V2VerificationDetails`（`#[non_exhaustive]`。同じ検証による結果を `result` として、および
    `signer_keys`）を返します。アドミッションはこれを受け取って返し、その JSON は結果のフィールドの後に
    `signer_keys` が続く形です。
  - インテグレーション: `@dcp-ai/express` の `dcpVerify`、`dcp_ai.fastapi` の `DCPVerifyMiddleware`、
    `@dcp-ai/openclaw` の `configureVerifier` は、`trustedPrincipals`、`profile`、`revocationSource`、
    およびミドルウェアではオペレーターの `tenant` 関数を受け取ります。リクエストがルートに届くのは
    アドミットされた場合だけです。例外を投げる、または有効な信頼セットを返さない（`undefined`、`null`、
    不正なセット）信頼関数はリクエストを拒否します。ミドルウェアでは `503`、OpenClaw では `admitted: false`
    です。Express のキャッシュは、bundle、ポリシー、テナントをキーとして暗号学的な検証だけを保持します。
    信頼、プロファイル、失効はリクエストごとに評価されます。`denyListRevocationSource` は完全な拒否リストを
    読みます。失敗した、またはタイムアウトしたソースはリクエストを拒否します。
  - リファレンスの検証者、サーバー、CLI: `lib/verify.js` の `admitSignedBundle`、
    `DCP_TRUSTED_PRINCIPALS_FILE`、`DCP_ADMISSION_PROFILE_FILE`、`DCP_REVOCATION_LIST_URL` で設定する
    `POST /v2/admit`、および `dcp admit-bundle`。
  - `tests/interop/v2/admission_vectors.json`: 手書きの期待結果と各ケースが確認する規則を持つ 65 ケースと、
    49 個の設定のケース。4 つの SDK と `npm run
    conformance` が実行します。
- Rust SDK: V2 の bundle のネイティブな構築と署名、`dcp_ai::v2::bundle`。`build_bundle_v2(&rpr,
  &passport, &intent, &policy, &audit_entries, session_nonce)` は各 `payload_hash` と、すべての成果物と
  監査エントリーの `session_nonce` を確認し、両方の監査 Merkle ルートを含むマニフェストを書き込みます（空の
  証跡では、Go と同じく 64 個のゼロのルートになります）。`sign_bundle_v2(bundle,
  &classical, &pq)` は、Go の `SignBundleV2` と同じく、`signer.id` を RPR の `human_id` としてマニフェストに
  複合署名します。Go のものと同様、このビルダーはまだ PQ チェックポイントを受け取りません。相互運用性
  マトリクスの Rust エージェントは、bundle を手作業で組み立てる代わりにこれらを使います。
- `tools/interop-matrix`: 4 つの SDK の間のライブの相互運用性。SDK ごとに 1 つのエージェントプロセス
  （TypeScript、Python、Go、Rust）がアイデンティティを作り、意図を宣言し、行動し、市民権の bundle に署名
  します（DCP-01 から DCP-03）。他のすべてのエージェントとリファレンスの検証者 `lib/verify.js` が、既定の
  ポリシーと `hybrid_required` のもとで、手を加えない状態と、転送中の 7 種類の改ざん（意図の変更、監査
  エントリーの並べ替えや削除、セッションのつなぎ合わせ、bundle の署名やパスポートの差し替え、PQ 署名の
  剥ぎ取り）の後で、それらを検証します。エージェントが共有するのは、オーケストレーターが中継するメッセージ
  だけです。`.github/workflows/interop-matrix.yml` が、すべてのプルリクエストと毎晩これを実行します。
- `@dcp-ai/google-a2a` 2.1.0: 署名済みの DCP Agent Passport が A2A の Agent Card の中で運ばれるように
  なりました。`passportToAgentCard(signedPassport, url)`（または `attachPassportToAgentCard(card, signedPassport)`）
  は、A2A 自身の拡張の仕組みである `capabilities.extensions` の
  `https://dcp-ai.org/a2a/extensions/passport/v2` の下に `SignedPayload<AgentPassportV2>` を置きます。
  `verifyAgentCardPassport(card)` はそれをオフラインで検証し（ペイロードのハッシュ、パスポートが列挙する
  有効で期限切れでない鍵による AgentPassport コンテキストの `pq_over_classical` 複合署名、`status: active`、
  同じエージェントを示す `metadata.dcp_agent_id`）、不正な形式のものがあればフェイルクローズします。
  カードがパスポートを持つ場合、`agentCardToPassport` はひな形ではなくそのパスポートを返します。パッケージは
  TypeScript になりました（`dist/` のビルド、CI での vitest のテストスイート）。
- `@dcp-ai/anthropic-mcp` 2.1.0: MCP のツール呼び出しに対する署名付きのレシート。`withDcpReceipt(name, handler,
  { identity })` は任意の MCP ツールのハンドラーを包みます。呼び出しは Intent（DCP-02）に分類され、ツールの実行前に
  複合署名され、ポリシーが判断します（approve ではツールを実行し、escalate と block では実行せずに `isError` の
  結果を返し、例外を投げるハンドラーは `outcome:
  "failed"` になります）。そして 1 つの監査エントリー（DCP-03）が引数と結果の SHA-256 を記録します。
  `_meta.dcp_receipt` のレシートは通常の DCP v2.0 の署名済み bundle なので、どの DCP の検証者でもオフラインで
  確認できます。`verifyDcpReceipt` はさらに、呼び出し側が見た引数と結果から証拠のハッシュを再計算し、ツール名を
  確認します。`createReceiptIdentity` は、テストや初回の実行のためにセッションのアイデンティティ（Ed25519 +
  ML-DSA-65 の鍵、署名済みの RPR とパスポート）を発行します。パッケージは TypeScript になり（`dist/` のビルド、
  CI での vitest のテストスイート）、`dcp_verify_bundle` は構造の確認ではなく本物の `verifySignedBundleV2` を
  実行します。使われていなかった入力 `security_tier` は削除しました。
- `tests/interop/v2/bundle_vectors.json`: 拒否のケースを 28 件追加しました（`must_reject` の変異 5 件、
  `must_reject_bundles` 23 件）。v2.10 のラウンドの脆弱性ごとに 1 件ずつで、4 つの SDK の検証者（Python を含む）が
  すべての検証モードで実行します。`composite_sig` をまったく持たない成果物（V2-8）、`dcp_bundle_version` が
  `1.0` と `3.0`（V2-1）、UTC でないオフセットで期限切れになった鍵、パスポートの鍵の不正な `expires_at`（存在しない
  日付、日付のみ、オフセットなし）と RPR の存在しない日付（V2-13）、意図が `security_tier: "routine"` または
  `estimated_impact: "high"` を宣言しているのに、意図やポリシー決定が `elevated` を意味する古典のみの bundle
  （V2-10）、パスポートの `risk_tier` にあるプロトタイプのキー（`constructor`、`__proto__`、`toString`、
  `hasOwnProperty`）と、`action_type`、`estimated_impact`、`security_tier` にある `constructor`（V2-9）、未知の、
  または文字列でない `canonicalization_profile`（V2-3）、別の `session_nonce` を持つ意図、監査エントリー、
  マニフェスト（V2-4）、一致しないマニフェストのハッシュ、監査ルート、チェーンのハッシュ（V2-3）です。
- `tools/difffuzz`: 変異させた同じ V2 の署名済み bundle を TypeScript、Python、Go、Rust の検証者（このチェック
  アウトからビルドした SDK ごとのシム）に通し、不一致、クラッシュ、タイムアウトがあれば失敗とし、各発見を
  `tools/difffuzz/findings/` に保存する差分ファザーです。シードは `tests/interop/v2/` の V2 の署名済み bundle です。
  ミューテーターは、削除や null にしたフィールド、型の入れ替え、兄弟要素の入れ替え、base64 の文字の反転、
  プロトタイプのキー、未知のキー、重複した成果物、数値と RFC 3339 の変種、大きすぎる文字列、深い入れ子、
  キーの並べ替え（判定を決して変えてはならない）を扱います。
- `.github/workflows/difffuzz.yml` が、すべてのプルリクエスト（300 回の反復）、`workflow_dispatch`、毎晩
  （3000 回の反復）でファザーを実行します。
- 4 つの SDK すべてで検証可能な委任チェーン（DCP-09 §3.5）。`schemas/v2/delegation_mandate.schema.json` に
  省略可能なフィールド `parent_mandate_id`、`delegation_depth`、`sub_delegation`（`{ permitted, max_depth }`）、
  `minimum_security_tier`、`delegator_composite_sig` を追加しました。ルートマンデートは `human_composite_sig` を
  保ち、1 バイトも変わりません。サブマンデートはその代わりに、委任するエージェントが新しいドメイン分離
  コンテキスト `DCP-AI.v2.SubMandate`（`domain-separation.{ts,py,go,rs}`、`interop_vectors.json`）のもとで署名した
  `delegator_composite_sig` を持ちます。`verifyMandateChain` / `verify_mandate_chain` / `VerifyMandateChain` は、
  順序付けられたチェーンを人間までオフラインで検証します。人間の鍵によるルートの署名、親エージェントの鍵による
  各段階の署名、親とのリンクと深さ、`sub_delegation.permitted` と祖先の `max_depth` の最小値、同じ `human_id`、
  RFC 3339 の時点として比較する入れ子になった有効期間、縮小（`actions_permitted` と `data_classes` が部分集合で
  あること、`limits` が決して緩くならないこと、親に `data_classes` がなければ子は追加できないこと、数値の
  `limits` は ±(2^53 − 1) の範囲の整数に限ること。その範囲を超えると、JSON の数値を倍精度で読む検証者とすべての
  桁を保持する検証者とでマンデートの内容の解釈が食い違うため、そうした制限はどの深さでも `not comparable` に
  なる）、親を決して下回らない `minimum_security_tier`、そして失効です。失効した祖先は、そのすべての子孫を無効に
  します。結果にはチェーンの実効的な階層（チェーン上の `minimum_security_tier` の最大値）が含まれます。未知の
  もの、深さに対して欠けているもの、比較できないものは、すべてフェイルクローズします。署名の鍵は検証時刻に
  `active` で期限切れでない必要があり、マンデートの署名は `pq_over_classical` でなければなりません。
- ルートのビルダーの隣にサブマンデートのビルダーを追加しました。`createSubMandate` / `create_sub_mandate` /
  `CreateSubMandate`、およびルートのビルダーの `sub_delegation` / `minimum_security_tier`（Rust では
  `create_delegation_mandate_with_options` と `MandateChainOptions`）です。
- `computeSecurityTier` / `compute_security_tier` / `SecurityTierInput.MandateChainTier` /
  `compute_security_tier_with_floor`、およびルートにあるコピー `lib/security-tier.js`（`computeSecurityTier(intent,
  policyDecision, mandateChainTier)`）は、検証済みのチェーンの実効的な階層を、階層を引き上げることしかできない
  省略可能な入力として受け取ります（仕様 §14.2）。Go では、空の `MandateChainTier` はチェーンなしを意味し、階層で
  ないその他の名前は `elevated` とみなされます。bundle の検証者はまだこれを読みません。bundle には、その
  マンデートチェーンを運ぶフィールドがないためです。
- `tests/interop/v2/mandate_chain_vectors.json`（
  `sdks/typescript/src/__tests__/generate-mandate-chain-vectors.ts` が生成）: すべての SDK がその深さと実効的な
  階層とともに受け入れなければならない深さ 1 と 2 のチェーン、すべての SDK が拒否しなければならないチェーン
  （行動の拡大、データクラスの追加、制限の緩和、倍精度では表せないワイヤー上の整数として書かれた 2^53 や
  2^53 + 1 の制限、親の範囲外の有効期間、`max_depth` を超える深さ、欠けている、または誤った
  `parent_mandate_id`、引き下げられた階層、失効したルートや中間のマンデート、誤ったエージェントが署名した
  サブマンデート、両方の署名がある場合、誤った `delegation_depth` など）、そして階層の下限のケースです。
  4 つの SDK のテストスイートすべてがこれを実行します。
- 正規化の候補 `dcp-jcs-v2` のための実験的なオプトインの API（`docs/proposals/canonicalization-candidate`、
  §15–§18）。候補は規範的でなく、有効でもありません。`dcp-jcs-v1` が唯一の規範的で既定の正規化プロファイルで
  あり続け、既定値、ビルダー、署名者、検証者のいずれも変わりません。これらの API に到達するのは、TypeScript、
  Python、Go、Rust、WASM でオプトインした呼び出し側だけです。
  - **取り込み:** 1 つの単位の元のバイト列を確認し（UTF-8、BOM、重複、±(2^53−1) の範囲の正確な整数、深さ 64）、
    その正規のバイト列、またはクラスとオフセットを返します。
  - **ルーター:** 単位をその転送形式から取り出し、プロファイルを読んで判断します。拒否する、名前付きの履歴用
    デコーダーを通じて `dcp-jcs-v1` に委ねる、または候補を選ぶ、のいずれかです。
  - **検証者:** 元のバイト列から、多くとも 1 つの検証者で検証します。`dcp-jcs-v1` には現行の検証者、候補には
    `dcp-jcs-v2` だけを受け入れる現行の検証者を使います。検証済みの bundle は信頼もアドミッションも与えません。
  - **生成者:** 元のバイト列、または厳密に確認したホストの値から、成果物（`experimentalCandidateSignPayload` と
    その同等物）と、マニフェストが `dcp-jcs-v2` を示す bundle（`experimentalCandidateSignBundle`）に署名します。
    入力の領域や形式による拒否は、どの署名者も呼ぶ前に発生します。鍵、レジストリ、プロバイダーのエラーは、
    署名が作られた後に起こることがあります。
  - **テスト:** 5 つの生成者 × 5 つの利用者の交差マトリクス（`tests/interop/candidate/phase4`、全か無かの判定を
    伴う 975 件の結果）とそのコストの測定で、新しいワークフロー `canonicalization-candidate-matrix` が実行し、
    何も公開しません。ベクターは `tests/interop/candidate/` にあります。

<a id="changed"></a>

### 変更

- **MCP の受領書：求めに応じた短い受領書と、Python での同じ受領書**（ソースは `main` にあり、31/12/2026 の公開より後に追加されたもので、
  `@dcp-ai/anthropic-mcp` 2.2.0 にも PyPI の `dcp-ai` 2.13.0 にも含まれません。版番号の変更なし）。MCP のツール呼び出しの受領書は、約 33 KB の完全な署名付きバンドルです。新しいオプション `shortReceipts`（既定では無効）を
  持つサーバーに対して、ツールの最後の受領書を保持しているクライアントは、`_meta["org.dcp-ai/receipt"]` で、それに足りないものを
  求められるようになりました。通常の呼び出しで約 2.2 KB、発行にかかる時間は
  26 ms ではなく 1.5 ms です。クライアントが `receiptFrom` で部分を組み合わせると、呼び出しごとに 1 つの監査エントリーを持つ通常の V2 の
  署名付きバンドルに戻り、4 つの SDK の検証器が変更なしに受け入れます。一連の呼び出しは最初の呼び出しで署名された意図とポリシー判断を
  共有し、その多くは Ed25519 の署名だけを持ちます。[短い受領書](integrations/anthropic-mcp/README.md#short-receipts)を参照してください。
  Python では、新しい `dcp_ai.v2.receipt` が `@dcp-ai/anthropic-mcp` の受領書を発行・検証し、`dcp_ai.mcp` がそれを拡張として MCP
  サーバーに加えます（`mcp` extra、`mcp` パッケージ 2.x 用）。`tests/interop/v2/mcp_receipt_vectors.json` には両方の受領書があり、
  TypeScript、Python、Go、Rust で確認されます。**`@dcp-ai/anthropic-mcp` の動作の変更：** `isError: true` を持つ結果を
  返すツールの結末は `completed` ではなく `failed` になります。証拠は、MCP 2026-07-28
  のサーバーがすべての結果に加える `resultType` を除きます。`resultType: "input_required"` を持つ結果は受領書なしで返され、
  入力を持ってくる呼び出しが受領書を受け取ります。`verifyDcpReceipt` は複数の監査エントリーを持つ受領書を受け入れ、最後のものを照合します。自ら `resultType` を返すツールに対して 2.2.0 以前が発行した受領書は、引き続き検証に通ります。2.2.0 以前を使うクライアントは、そのようなツールの新しい受領書を、結果を確認するときに拒否します。**修正：** ラッパーは MCP の
  SDK 2.x のコンテキストからもリクエストを読みます。入力スキーマのないツールの受領書は引数が `{}` になります。これまでは、その代わりに
  MCP の SDK のコンテキストをハッシュしていたため、呼び出しと一致しませんでした。結果は伝送される JSON としてハッシュされるため、
  `Date` を持つ結果も一致します。`content` のない結果は、`content: []` を付けて送られます。

- **`dcp-ai init`、`dcp-ai sign`、スターターテンプレートが本物の証拠を作り、`dcp-ai demo` がそれを示します**（ソースは `main` に
  あり、公開済みの版には含まれません。版番号の変更なし）。これまで `init` は、ランダムなバイト列を「ML-DSA-65」鍵として書き出し、
  どの V2 スキーマにも合わない署名なしのレコードを書き出していました。`sign` はどの DCP 検証器も受け入れない署名を書き出し、
  テンプレートはプレースホルダーの署名を持つバンドルを表示していました。今後は、`init` が Ed25519 と ML-DSA-65 の鍵、およびそれで
  署名したプリンシパルの記録とエージェントのパスポートを作ります。`sign` は署名のない V2 バンドルにそのアイデンティティで署名し、
  ファイルに書き込む前に検証します。LangChain、OpenAI、CrewAI のテンプレートはツールの呼び出しごとに署名します。Express の
  テンプレートは `@dcp-ai/express` で署名付きバンドルを検証し、信頼ファイルにあるプリンシパルだけを通します。新しい `dcp-ai demo` は、
  2 つのツールを持つ MCP サーバーを作り、実行し、そのレシートを検証します。`init` は回答をオプションでも受け取り、秘密鍵をモード
  `0600` で書き出します。`npx @dcp-ai/cli <command>` が動くようになり（これまでは「could not determine executable to run」で
  終了していました）、`verify --no-pin` は、独自の `.dcp/` があるディレクトリから他の人が署名したバンドルを確認します。CI は公開済みのパッケージでデモとテンプレートを実行します。**動作の変更：** `init` は既存のアイデンティティの
  置き換えを拒否し、常に両方の鍵を作ります。`sign` はそのアイデンティティ自身のレコードを含む署名のない V2 バンドルを受け取り、
  それ以外のファイルを拒否します。テンプレートは依存パッケージのインストールが必要で、LangChain のものは LangChain.js v1 を使います。

- 検証者のポリシー、日付付きの明確化（05/11/2026、規範的）：`spec/VERIFICATION.md` の手順 V2-10 が、ポリシーの
  コーパスが未解決のまま残していた 3 つの質問を解決します。
  - Q1：実効モードが `pq_only` の場合、古典アルゴリズムのリストとアドバイザリは古典の構成要素に適用されません。
  - Q2：`pq_only` では、暗号学的な検証に失敗する古典の構成要素は、PQ の構成要素がその古典のバイトに対して検証
    される bundle を拒否しません。正準な base64、コンテキスト、kid の検索、鍵の確認は引き続き適用されます。
  - Q3：PQ のリストは PQ の構成要素がない bundle を拒否しません。そのバインディングを認めるか拒否するかは実効
    モードだけが決めます。

  `spec/DCP-AI-v2.0.md` の § 7.3 は、`pq_only` が `pq_over_classical` のない署名や、警告付きで古典のみの bundle を
  受け入れるかのように読める 2 つの項目を置き換えます。5 つの SDK の検証器はすでにこれらの判定結果を出していたため、
  SDK は変わりません。`tests/interop/v2/verifier_policy_clarification_vectors.json`（34 ケース、生成スクリプト付き）が
  新しく、`verifier_policy_vectors.json` は変わりません。オプトインのポリシーカタログは現在バージョン
  `2026-11-05.verifier-policy-2.0` で、2 つ目のスイート `external.v2.verifier_policy_clarification` を持ちます（合計
  108 ケース）。バージョン 1.1（74 ケース）は `tools/conformance/external-policy-catalog-1.1.json` としてバイト単位で
  保管され、そのパスで引き続き実行できます。
- 委任、日付付きの明確化（05/11/2026、規範的）：DCP-09 §3.5.2 は、規則 4 の瞬間と署名鍵の `expires_at` をミリ秒で
  比較し、各署名スロットが指す鍵が検証時刻に `active` で期限切れでないことを、バンドルと同じく（V2-4、V2-13）
  要求します。`created_at` には何も要求しません。4 つのチェーン検証器はすでにこのように動作していたため、SDK は
  変わりません。オプトインの委任カタログは現在バージョン 2.0.0 で、97 ケースすべてを判定します。バージョン 1.0.0 が
  参考としていた `chain_time` の 10 ケースは規範的です（署名鍵には規則 1 または 2、受理される 3 つのチェーンには
  すべての規則）。バージョン 1.0.0 は `tools/conformance/external-delegation-catalog-1.0.0.json` としてバイト単位で
  保管され、そのパスで引き続き実行でき、規範的な 87 ケースと参考の 10 ケースを持ちます。ランナーは各バージョンの
  分類を固定するため、どちらも他方の分類で判定されません。10 ケースのいずれかで結果が異なっていた実装は 1.0.0 に
  合格し、2.0.0 に不合格になります。

- 翻訳は `i18n/<locale>/` の下に移り、移動しない英語の原文と同じパスに置かれます。`es`、`pt-BR`、`ja`、`zh-CN` について、
  `<dir>/<name>.<locale>.md` は `i18n/<locale>/<dir>/<name>.md` になりました（388 ファイル）。移動で変わったのは
  リンクのパスだけで、移動したファイルのリンクと、英語の 10 文書の言語リンクです。各 SDK の英語の README は翻訳を
  絶対 URL で参照するため、その言語リンクはパッケージ外のパスに依存しません。ドキュメントサイトは
  5 言語すべてで URL、アンカー、言語セレクターを維持します。古いパスは `main` にはもう存在せず、リダイレクト用の
  ファイルもありません。以前のコミットやタグでは、各ファイルは元のパスにあります。このツリーからパッケージ化される SDK と
  インテグレーションの npm パッケージの今後のバージョンには、翻訳された README は含まれません。公開済みのパッケージは
  変更されず、その古い GitHub のパスへのリンクは古くなる可能性があります。ドキュメントのチェック（`scripts/docs_i18n.py`）は、
  登録された翻訳ではない `i18n/` 配下のファイル、翻訳に届かない `i18n/` へのリンク、英語の原文そのものに
  リンクしない翻訳の注記も拒否し、このリポジトリの `main` ブランチへのリンクをローカルのリンクと同じように検査します。
- `dcp-ai verify`（`@dcp-ai/cli`）は、V2 の bundle（`bundle.dcp_bundle_version` が "2.0"、または
  `bundle.manifest` がある）を規範的な検証者で検証します。エンベロープと 4 つの署名済みペイロードを、パッケージに
  コピーが同梱される `schemas/v2` で検証し、その後 `@dcp-ai/sdk` の `verifySignedBundleV2` を
  `DEFAULT_VERIFIER_POLICY` と Ed25519、ML-DSA-65、SLH-DSA-192f のプロバイダーで実行します。規範以前の
  エンベロープ（トップレベルの `dcp_version` "2.0" や `bundle_manifest`、または `signature.binding: "composite"`）
  は、それらの印が V1 や V2 の bundle にある場合も含め、他の何よりも先に拒否し、その
  `signature.classical.value` のチェックは古典署名へのフォールバックなしで削除しました。
  `.dcp/keys/ed25519_public.key` が存在する場合は、それが RPR の `binding_keys` の中でプリンシパルの署名鍵を
  固定します（空のファイルは拒否）。存在しない場合は bundle 自身の鍵を使い、署名は確認しますが、信頼や
  アドミッションは確認しません。V1 の検証は変わりません。`dcp-ai sign` も変わらず、`verify` が読まない形式である
  `signatures[]` に追記します。V2 の bundle には `signBundleV2` または `dcp sign-bundle --composite` で署名します。
  パッケージは `@dcp-ai/sdk` `^2.2.0` を必要とし、`ajv` と `ajv-formats` を宣言するようになりました。
- `dcp-ai verify`（`@dcp-ai/cli`）が 0 で終了するのは VALID を出力したときだけです。V1 のファイルでは、Ed25519 の
  署名が INVALID のとき、鍵がない、または使える署名がないとき（鍵があって署名がない、または空の場合も含め「No public key
  available」を出力）、ファイルが署名済みの bundle でないとき（真の `bundle` を持たないオブジェクト、配列、
  プリミティブ）、これまで 0 で終了していたところを 1 で終了するようになりました。それらのメッセージは変わらず、
  引数やファイルがない、不正な JSON、base64、誤ったサイズの場合も、引き続きそのエラーとともに 1 で終了します。
  終了コード 0 を「実行された」と解釈していたスクリプトは、これらの場合に 1 を想定する必要があります。V1 の
  ファイルで終了コード 0 が意味するのは、正規化した bundle に対する Ed25519 の署名が検証できたことだけです。V2 の
  bundle では、スキーマと規範的な検証者に合格したこと（上記）を意味します。どちらもアドミッションの判断では
  ありません。
- Go と Rust の V2 検証者: `accepted_classical_algs` や `accepted_pq_algs` を狭めるポリシーは、適用していない
  フィールドとして拒否され、そのもとではすべての bundle が失敗していました。今は TypeScript と Python と同じく
  両方のリストを適用し（古典のリストは `pq_only` の場合を除く）、それらに含まれないアルゴリズムの署名は、検証者の
  ポリシーで受け入れられないものとして失敗します。また、strict-v1 が設定する `allow_v1_bundles: false` も
  受け付けます。これらは V2 の bundle しか検証しないため、このフィールドは何も変えません。以前に検証できた
  ポリシーは同じように動作します。
- リファレンスの検証者（`lib/verify.js`、`dcp verify-bundle`、検証サーバーとその Docker イメージ）は、2.2.0 が
  npm に公開されるまで、ワークスペースの `@dcp-ai/sdk`（`file:sdks/typescript`、`.npmrc` の `install-links` で
  パック）に依存します。そのため、79 個の `must_reject_bundles` ベクターのうち 39 個を受け入れていた公開済みの
  2.1.1 ではなく、このリリースの検証者の修正を実行します。ルートで `npm install` する前に
  `sdks/typescript` をビルドしてください。CI と `docker/Dockerfile` はそうしています。公開するには、依存関係を
  `^2.2.0` に戻す必要があります。
- `lib/verify.js`: スキーマの検証は、`validateOne` の呼び出しごと（V2 の bundle につき 5 回）にすべてのスキーマを
  読み込んでコンパイルする代わりに、スキーマのルートごとに 1 つの Ajv を作り、各スキーマを初回の使用時に 1 度だけ
  コンパイルします。V2 の bundle のスキーマ検証は約 34 ms から 0.14 ms になりました（まだコンパイルを行う初回を
  除いた 20 回の実行の中央値）。

<a id="fixed"></a>

### 修正

- **Express スターター：`express-rate-limit` を名前付きでインポートします**（`main` のソースのみで、未公開です。
  `@dcp-ai/create-express` 2.1.0 はデフォルトインポートのままです）。`express-rate-limit` 8 はデフォルトエクスポートを
  非推奨にしているため、テンプレートのサーバーは起動時に警告 `WRN_ERL_DEPRECATED_DEFAULT_EXPORT` を出していました。
  制限の値は変わりません。

- **MCP の受領書：独自のポリシーにはそのハッシュが必要です**（`@dcp-ai/anthropic-mcp`、`main` のソースのみで、公開済み
  のどのバージョンにも含まれず、2.1.0 にはこの欠陥が残っています）。独自の `decide` を使い、`appliedPolicyHash` を渡さない `withDcpReceipt` は、呼び出
  しを決定していない既定のポリシーのハッシュを `applied_policy_hash` とする受領書に署名していました。今後は、ツールをラ
  ップするときにエラーを投げます。**動作の変更：** `decide` を使う場合は、それが適用するポリシーの `sha256:` ハッシュを
  `appliedPolicyHash` に渡してください。`decide` を使わない場合は何も変わりません。発行済みの受領書はこれまでどおり検証
  されますが、この方法で発行されたもののポリシーハッシュは、決定したポリシーを示しません。

- **失効サービス：拒否リストは、それぞれの失効の署名を含まなくなりました**（`main` のソースのみで、公開済みのどのバー
  ジョンにも含まれません。バージョン番号は変わりません）。`/.well-known/dcp-revocations.json` は、失効した鍵ごとに複合
  署名（1 つ約 4.7 KB）を繰り返していました。拒否リストを読む失効ソースの上限は 16 MiB なので、失効した鍵が 3,400 個ほど
  になるとリストを読めなくなり、それに依存する `strict-v1` のアドミッションはすべて `REVOCATION_INVALID` で失敗して
  いました。エントリーは、このリストのどの読み手も使わない `signature` と `composite_sig` を含まなくなり、同じ 16 MiB に
  約 82,000 個の失効した鍵が収まります。`GET /list` と `GET /v2/list` は、これまでどおり失効をその署名とともに返します。
  **動作の変更：** 拒否リストから署名を取得していたクライアントは、これらから読む必要があります。

- **TypeScript と Python の SDK：チェックポイントマネージャーは各監査イベントを 1 回ずつ対象にします**（`main` のソースコード、未公開。`@dcp-ai/sdk` 2.5.0 と `dcp-ai` 2.12.0 には欠陥が残っています。バージョンの変更はありません）。
  `PQCheckpointManager` はチェックポイントに非同期で署名し、その後、署名中に記録されたものも含めて保留中のイベントをすべて破棄していたため、それらを対象とするチェックポイントがありませんでした。同時に 2 回呼び出すと、1 つのイベントが 2 回対象になることもありました。
  現在は一度に 1 つのチェックポイントに署名し、そのチェックポイントが対象とするイベントだけを破棄します。順番に行う呼び出しでは、これまでと同じチェックポイントになります。Go と Rust のマネージャーは同期的に署名するため、変わりません。

- **`@dcp-ai/openclaw`：PQ チェックポイントを含む bundle が検証を通るようになりました**（`main` のソースコード、未公開。`@dcp-ai/openclaw` 2.1.0 以前は欠陥を残したまま。バージョンの変更はありません）。
  `dcp_sign_bundle` が署名した PQ チェックポイントを含む bundle は、3 つの理由から、どれも `verifySignedBundleV2` を通りませんでした。
  `dcp_log_action` は、チェックポイントに署名した後で、その ID をチェックポイントが対象とするエントリーの `pq_checkpoint_ref` に
  書き込んでいたため、それらの Merkle ルートが変わり、検証者はすべてのチェックポイントを拒否していました（V2-12）。elevated と
  maximum の階層ではすべての行動で、standard の階層では 10 番目の行動から起きていました。チェックポイントは対象とするエントリーの
  ルートに署名するため、エントリーは `pq_checkpoint_ref` を null のまま保つようになりました。ポリシー決定は Ed25519 だけで署名
  されており、`hybrid_required` モード（elevated と maximum の階層、またはそれを求めるポリシー）はこれを拒否します。現在は意図と
  同じく複合署名（Ed25519 + ML-DSA-65）されます。さらに、bundle にはセッションのすべての監査エントリーとチェックポイントが入って
  いたため、2 つの意図を持つセッションからは有効な bundle が 1 つも得られませんでした（V2-14）。現在は意図ごとに `GENESIS` から
  始まる独自の監査チェーンと独自のチェックポイントがあり、意図の bundle にはそれらだけが入ります。`dcp_sign_bundle` は先に、まだ
  どのチェックポイントの対象にもなっていないその意図のエントリーにチェックポイントを作ります。`dcp_get_audit_trail` はこれまで
  どおりセッションのすべてのエントリーを返します。**動作の変更：** 各意図の最初のエントリーの `prev_hash` は `GENESIS` になり、
  `dcp_log_action` の `chain_length` はその意図のエントリーを数え、すべての bundle に少なくとも 1 つのチェックポイントが入ります。

- **Go SDK：`iv` の長さが正しくない A2A メッセージはパニックではなくエラーになります**（`main` のソースコード、v2.16.0 に向けて準備済み。Go SDK v2.15.0 は引き続きパニックします）。
  `v2.DecryptMessage` はメッセージの `iv` を長さを確認せずに AES-GCM に渡していましたが、Go の実装は 12 バイトでない `iv` でパニックします。
  現在はエラーを返し、セッションは継続します。TypeScript と Python は以前からエラーを返しており、Rust SDK にはこの関数がありません。

- **Go SDK：`v2.DeriveRekeyedSessionKey` は呼び出し元のバッファに触れません**（`main` のソースコード、v2.16.0 に向けて準備済み）。
  新しい秘密が、後ろに空きのあるより大きなバッファの一部だった場合、この関数はそこに自身のラベルとセッション ID を書き込んでいました。
  導出された鍵は正しく、変わりません。

- **Go と Rust の SDK：長さの正しくない秘密鍵や ML-KEM-768 暗号文はパニックではなくエラーになります**（`main` のソースコード、未公開。Go SDK v2.15.0 と `dcp-ai` クレート 2.15.0 は引き続きパニックします。バージョンの変更はありません）。
  Go では、`MlKem768Provider.Decapsulate` は有効な Base64 であればどの暗号文も `circl` に渡していましたが、`circl` は 1088 バイトでない暗号文でパニックします。
  `SignObject` はどの秘密鍵も `ed25519.Sign` に渡していましたが、こちらは 64 バイトでない鍵でパニックします。
  Rust では、`sign_object` が 32 バイト未満の秘密鍵でパニックしていました。現在は 3 つともエラーを返します。
  TypeScript、Python、Rust は、長さの正しくない ML-KEM-768 暗号文を以前から拒否していました。Go の暗号文の件は #167 で報告されました。

- **CI：PR ラベラーを `pull_request` で実行**（CI のみ。パッケージとバージョンの変更なし）。GitHub は公開リポジトリで
  `pull_request_target` をデフォルトで制限するようになったため、ラベラーは起動時に停止し、03/12/2026 以降どの pull request にも
  `area/*` ラベルが付いていませんでした。現在は `pull_request` で実行され、このリポジトリのブランチからの pull request にラベルを
  付けられます。フォークからの pull request はスキップされ、手動でラベルを付けます。

- **Python SDK：`fastapi` と `dev` の extra で `opentelemetry-api` 1.46.0 を除外**（`main` のソースコード、未公開。`dcp-ai` 2.12.0 以前は除外しません。バージョンの変更はありません）。
  FastAPI 自身のテレメトリは `opentelemetry-api` の `get_logger()` を位置引数で呼び出しますが、1.46.0 はそれを拒否していたため、
  FastAPI アプリへのすべてのリクエストが 500 を返し、ミドルウェアのテストが失敗していました。1.46.1 は再びこれを受け付け、
  `dcp-ai[fastapi]` が 1.46.0 に解決されることはなくなりました。

- **TypeScript SDK：`canonicalizeV2` は配列の穴を `null` として書きます**（`main` のソースコード、未公開。`@dcp-ai/sdk` 2.4.0 以前は欠陥を残したまま。バージョンの変更はありません）。
  `dcp-jcs-v1` の規則 6 は、配列の位置にある `undefined` を `null` として出力します。
  正規化器は、明示的な `undefined` についてはそうしていましたが、穴（`[1, , 3]`、`new Array(3)`、`delete` で取り除いた要素）についてはカンマの間に何も書かず、JSON ではない `[1,,3]` を出力し、`[,]` については `[]` を出力していました。
  `JSON.stringify` はこのような値を `[1,null,3]` と書くため、その値に対して署名されたバンドルは、シリアライズされると、TypeScript SDK のものを含むすべての検証者に拒否されていました。
  現在は、穴は `null` として出力されます。
  `JSON.parse` は、`reviver` 関数が要素を取り除かないかぎり穴を返さず、検証の経路でそうするものはないため、JSON から読んだ値については検証の結果は変わらず、JSON の往復のあとに検証できていた署名は引き続き検証できます。
  以前のバージョンが穴のある値に対して計算したハッシュは、メモリ上のその値とはもう一致しません。その値の JSON とは一度も一致していませんでした。
  プロファイル、ほかの SDK、スキーマ、ベクターに変更はありません。

- **WASM：エラーの結果と値を区別**（ローカルのソースのみで、`@dcp-ai/wasm` 2.1.3 には含まれません）。
  - `DcpWasm.canonicalize` は、`{ error: 'x' }` のように正準形が `error` メンバーで始まる値に対して例外を投げて
    いました。現在は、タグ付きの結果を返す新しい生のエクスポート（追加のみ）`wasm_canonicalize_v2_result` を
    読みます。
  - wasm のエクスポートが返す `{"error": …}` は、エスケープされた JSON になりました。たとえば鍵の名前に由来する、
    バックスラッシュや制御文字を含むメッセージは、無効な JSON になったり、別のテキストとしてデコードされたり
    することがありました。そのような文字を含まないメッセージはバイトを保ち、二重引用符は引き続きアポストロフィー
    として表示されます。
  - `hashObject` と `deriveKid` は、その封筒をハッシュや鍵 ID であるかのように返す代わりに、`Error` を投げます。
  - `wasm_canonicalize_v2` は変わりません。引き続き、自身のエラーと、正準形がそのオブジェクトである値とを区別
    できません。

- **playground とひな形のテンプレート：`canonicalize` は配列の穴と `undefined` を `null` として書き、`undefined` のメンバーを省きます**（ローカルのソースのみで、公開済みのどのバージョンにも含まれません。バージョンの変更はありません）。
  playground（`playground/js/core/hash.js`）と、LangChain と OpenAI のテンプレート（`templates/` と、`packages/create-langchain` および `packages/create-openai` にあるそのコピー）は、SDK とは別に、それぞれ独自の `canonicalize` を持っています。
  穴（`[1, , 3]`、`new Array(3)`、`delete` で取り除いた要素）と明示的な `undefined` については、カンマの間に何も書かず、JSON ではない `[1,,3]` を出力し、`[,]` については `[]` を出力していました。
  `JSON.stringify` はこのような値を `[1,null,3]` と書くため、値を受け取って解析した側は、送った側とは異なるハッシュを計算していました。
  現在は、どちらも `null` として書かれ、配列の中の関数とシンボルも同じです。
  `undefined`、関数、シンボルであるオブジェクトのメンバーは `"a":undefined` と書かれており、これも JSON ではありませんでした。現在は、`JSON.stringify` と同じく省かれます。
  そのような位置やメンバーのない値のバイト列は変わりません。
  `reviver` 関数を渡さない `JSON.parse` はそのような位置もメンバーも返さず、playground とテンプレートのどの呼び出しも `reviver` を渡していないため、JSON から読んだ値のハッシュは変わりません。
  `Date` のように `toJSON` メソッドを持つ値と、オブジェクトで包まれたプリミティブは、引き続きオブジェクトとして書かれ、`JSON.stringify` の書き方とは異なります。この点は変わっていません。
  公開済みの `@dcp-ai/create-langchain` と `@dcp-ai/create-openai` は、次のリリースまで以前のテンプレートのままです。ホストされている playground は、ドキュメントサイトとともに `main` からデプロイされます。
  SDK、プロファイル、スキーマ、ベクターに変更はありません。

- **Go：SLH-DSA-192f の鍵をパニックなしで読み込む**（ローカルのソース。公開済みのどのバージョンにも含まれない。
  `sdks/go/dcp/providers/slh_dsa_192f_provider.go`）。プロバイダーは秘密鍵と公開鍵をパラメーターセットなし（ゼロの
  `ID`）で読み込んでおり、circl はその読み込みでパニックしていました。現在は先に `slhdsa.SHA2_192f` を設定するため、
  SLH-DSA-192f の鍵での署名と検証が機能し、サイズの誤った入力はパニックではなくエラーまたは拒否になります。
  フォーマットと API は変わりません。

- 透明性ログ：`GOSSIP_PEERS` なしで起動したログに `POST /gossip/peers` で追加したピアが、取得されていませんでした
  （`main` のソースコード、公開済みのどのバージョンにも含まれない）。取得は起動時に、しかも設定済みのピアがある場合だけ
  始まっていました。今は最初に受け付けられた追加で始まります。`startPolling` は 1 つのスケジュールを保つため、追加の
  繰り返しや置き換えで取得が増えることはなく、拒否されたリクエスト（401 または 400）は何も始めません。各取得は引き続き
  最大 16 KB を読み、間隔と 10 秒の短いほうでタイムアウトし、サイクルは重複して実行されず、その間に別名が変わった応答は引き続き破棄されます。
  交換、固定した鍵、アラート、その他のエンドポイントは変わりません。
- **受け入れの変更：Go の `v2.VerifyPayloadHash` が規範的な `payload_hash` を確認するようになりました**（`main` のソースコード、未公開。Go v2.11.1 は欠陥を残したまま）。
  以前は接頭辞のない 16 進の SHA-256 を `payload_hash` と比較していたため、`SignPayload` の出力とスキーマ上有効なすべての値（`sha256:<hex>`）に対して `false` を、接頭辞のないダイジェストに対して `true` を返していました。
  現在は、`payload_hash` が `"sha256:"` の後に `dcp-jcs-v1` バイト列の SHA-256（小文字の 16 進数）を続けた値と完全に一致する場合にだけ `true` を返します。これは `SignPayload`、`schemas/v2/signed_payload.schema.json`、TypeScript、Python、Rust のヘルパーが使う値です。
  接頭辞のないダイジェスト、大文字の 16 進数、前後の空白、その他の形はすべて `false, nil` になります。
  移行：`payload_hash` を受け取ったまま渡してください。`PreparePayload` から作る場合は `"sha256:" + hash` と書きます。
  `PreparePayload` は引き続き接頭辞のないダイジェストを返し（そのコメントで明記しました）、`nil` と正規化のエラーは変わりません。このヘルパーを使っていなかったバンドル検証器も変わりません。
  このヘルパーが確認するのはハッシュの整合性だけで、署名、鍵、ポリシー、受け入れは確認しません。新しい `sdks/go/dcp/v2/signed_payload_test.go` を追加しました。
  Go の README と `AuditEvidenceV2` のコメントでは、受信したバンドルを型付きの構造体にデコードすると `evidence` の `null` のメンバーと未知のメンバーが失われるため、保持して検証すべきなのは受信したバイト列であることも説明しています。
- **受け入れの変更：WASM の `wasm_dual_merkle_root` と `@dcp-ai/wasm` の `dualMerkleRoot` が V2-11 の二重マークルルートを計算するようになりました**（`main` のソースコード、未公開。
  `@dcp-ai/wasm` 2.1.1 以前は古いヘルパーのまま）。
  このヘルパーは 2 つのダイジェストの 16 進テキストを連結してハッシュし、奇数のノードを繰り上げていたため、2 枚以上の葉ではルートが `spec/VERIFICATION.md` V2-11（32 バイトの生のダイジェストを連結し、奇数の層では最後のノードを複製）とも、TypeScript、Python、Go、Rust の SDK とも一致しませんでした。
  現在は Rust のコア `v2::dual_hash::dual_merkle_root` に委譲します。
  変更は複数の葉のルートに限りません。公開済みのヘルパーが生成した複数の葉のルートは V2-11 と互換性がなかったため変わります。32 バイトの 16 進ダイジェストでない葉は、テキストとしてハッシュされる代わりにエラーになります。ルートは常に小文字の 16 進数になるため、大文字で渡した 1 枚の葉は小文字で返るようになりました。
  小文字で渡した有効な 1 枚の葉、結果の形式、空の配列と JSON でない入力に対するエラーは変わりません。
  バンドルの検証は、WASM の検証器も含め、すでに正しい縮約を使っており、変わりません。変更はこのヘルパーに限られるため、以前のバンドルとその証拠を書き換えたり署名し直したりはしません。
  新しい公開ベクター `tests/conformance/v2/merkle_vectors.json`（葉が 1、2、3、5 枚の場合と並べ替えた葉の正確なルート。
  Python の標準ライブラリでオフラインに生成し、2 枚の葉の golden ルートを基準にしています）は、`sdks/wasm/test/dual-merkle-root.mjs` と `sdks/rust/tests/dual_merkle_vectors.rs` で確認します。
- `denyListRevocationSource`（`@dcp-ai/express`、`@dcp-ai/openclaw`）が応答を開いたままにしていました。2xx 以外の
  応答や、16 MiB を超える `Content-Length` を宣言した応答は、本文を読みも閉じもせずに拒否されていました。応答は、
  呼び出しが終わって枠が解放された後も開いたままで、タイムアウトや呼び出し側のシグナルが届かない状態でした。
  さらに Node 22.15（undici 6.21.2）では、ヘッダーの後のガベージコレクションによって、fetch のシグナルが読み取り
  中の本文に届かなくなることがありました。自身のタイムアウトもスーパーバイザーの期限も、まだ届き続けている本文を
  止められなくなり、呼び出しは終わらずに枠を保持し続けました。今は、どの終了経路でも fetch を中断して本文を
  キャンセルし、自身のシグナルで読み取りを止め、リーダーを解放します。エラーコード、既定値、容量は変わりません。
  何も読み捨てず、リモート側のクローズも待ちません。
- リファレンスの CLI（`bin/dcp.js`）: パスは、指す先ではなく書かれたとおりの形で作業ディレクトリに制限されて
  おり、いくつかの読み書きはそのチェックを経ていませんでした。作業ディレクトリ内のシンボリックリンクや、別の
  ディレクトリへのパス（`keys rotate --key-dir`、`governance sign-advisory
  --key-dir`、`governance verify-advisory --sigs`）によって、コマンドが秘密鍵を含む外部のファイルを読むことが
  できました。出力パスにあるシンボリックリンクやハードリンク（`keygen`、`keys rotate`、`recovery-setup`、
  ガバナンスのコマンド、V1 の `sign-bundle` の出力）によって、外部に書き込むことがありました。既存の秘密鍵の
  ファイルは広い権限のままでした。さらに `dcp validate`、`conformance`、V1 の `sign-bundle` は作業ディレクトリ
  から `tools/*.js` を実行していたため、仕込まれたスクリプトが実行されていました。今はすべてのパスをシンボリック
  リンクを含めて解決し（リンク切れのものは拒否）チェックし、ユーザーのパスに対するすべての読み書きがそのチェックを
  通り、ファイルは新しいファイル（`O_EXCL`、正確な権限）に書いてから対象に名前を変えて置き換え、CLI は自身の
  ツールを実行します。CLI は、コマンドの実行中に他のものが作業ディレクトリを変更しないことを前提としています。
  `O_NOFOLLOW` のない Windows でも、名前の変更はリンクを通して書き込むのではなく、リンクを置き換えます。
- `@dcp-ai/anthropic-mcp` と `@dcp-ai/google-a2a`: エクスポート条件 `"types"` が先頭にあったため、CommonJS の
  利用者は ESM の宣言（`dist/index.d.ts`）を受け取り、TypeScript は `node16` のもとで `require()` を TS1471 で
  拒否していました。この条件を削除したため、`require` は `dist/index.d.cts` を、`import` は `dist/index.d.ts` を
  受け取ります。`@dcp-ai/sdk`、`@dcp-ai/express`、`@dcp-ai/openclaw` は、`"import"` と `"require"` の後にあって
  一度も一致せず、ビルドのたびに tsup に警告させていた同じ条件を削除します。エクスポートに `"require"` のない
  `@dcp-ai/wasm` では、Node が `ERR_PACKAGE_PATH_NOT_EXPORTED` で拒否する `require()` に対して、`nodenext` の
  もとで CommonJS の利用者に型を与えていました。今はそこでも TypeScript が TS2307 を報告します。
- Go SDK: `VerifySignedBundleV2WithPolicy` は、`require_session_expiry`、`require_audience_binding`、
  `verifier_id` を設定したポリシーのもとではすべての bundle を失敗にしていました。これらは
  `verifier_policy.schema.json` が列挙し、TypeScript と Python の検証者が適用するフィールドです。`VerifierPolicy`
  にそれら（`RequireSessionExpiry`、`RequireAudienceBinding`、`VerifierID`、ゼロ値で無効）を追加し、検証者は
  TypeScript と同じように適用します。`session_expires_at` のないマニフェスト、`intended_verifier` のない
  マニフェスト、`verifier_id` 以外の検証者を宛先とするマニフェストは拒否されます。
- Rust SDK と `@dcp-ai/wasm`: `VerifierPolicy` は、`schemas/v2/verifier_policy.schema.json` が列挙し、
  TypeScript と Python の検証者が適用する `require_session_expiry`、`require_audience_binding`、`verifier_id` を
  拒否していたため、そのいずれかを設定したポリシーではすべての検証が失敗していました。今は TypeScript と同じ
  ように適用します。`require_session_expiry` のもとでは `session_expires_at` のないマニフェストを拒否し、
  `require_audience_binding` のもとでは `intended_verifier` のないマニフェスト、または `verifier_id` が設定されて
  いる場合は別の値を持つマニフェストを拒否します。Rust の `BundleManifest` に `intended_verifier` を追加しました。
- Python SDK の `dcp_ai.langchain`（`DCPTool.run`、`DCPTool.arun`）と `dcp_ai.openai`
  （`handle_dcp_tool_call` の `dcp_verify_bundle`）: どちらもすべての bundle を V1 の検証者に送っていたため、
  V2 の bundle はすべて拒否され、V1 の bundle は検証ポリシーなしで受け入れられていました。今は V2 の bundle を、
  `verify_signed_bundle_v2` と 1 度だけ作る Ed25519 / ML-DSA-65 / SLH-DSA-192f のレジストリで、呼び出し側が設定する
  検証ポリシー（`DCPTool(verifier_policy=...)`、`handle_dcp_tool_call(..., verifier_policy=...)`、
  `DEFAULT_VERIFIER_POLICY` に重ねる）のもとで検証し、検証者のエラーを返します。返すのはそれぞれ 500 文字までの
  エラー 20 件と警告 20 件までで、bundle が提供するテキスト（`agent_id`、不正なタイムスタンプ）の制御文字と書式
  文字はエスケープします。これにより、bundle がモデルのコンテキストにメガバイト単位のデータや改行を入れることは
  できません。V1 の bundle が受け入れられるのは、FastAPI のミドルウェアの V2-10 の規則のもとでだけです。この規則は
  今では 3 つの入口すべて（`dcp_ai._verify_any`）で共有され、ポリシー全体に拡張されました。ポリシーが V1 の
  bundle を許可し、ed25519 を受け入れ（`accepted_classical_algs` にあり、`advisory_rejected_algs` にない）、
  オーディエンスのバインディング、セッションの有効期限、セッションの最大継続時間を求めず（V1 の bundle には
  `intended_verifier` もセッションの期間もない）、そのリスク階層とセキュリティ階層について古典のみの bundle を
  受け入れる場合です。FastAPI のミドルウェアも追加された条件を適用します。成果物がオブジェクトでない V1 の
  bundle、`audit_entries` がオブジェクトのリストでない V1 の bundle は 3 つとも拒否し（FastAPI のミドルウェアは
  オブジェクトでない `agent_passport` に 500 を返していましたが、今は 403）、`dcp_ai.verify.verify_signed_bundle`
  は不正な形式の署名ブロック、鍵、監査証跡に対して例外を投げる代わりにエラーを返します。パスポートの `agent_id`
  や RPR の `human_id` が文字列でない（またはパスポートの `public_key`、`status`、`capabilities` の型が誤っている）
  V1 の bundle も、FastAPI のエージェントのコンテキストに届く前に拒否します。FastAPI のミドルウェアの 403 応答と
  そのコンテキストの `warnings` は、ブリッジの出力と同じように制限しエスケープします。`VerifierPolicy` の
  インスタンスは dict と同じように検証されるため、`model_construct` で作られたものや代入で変更されたものが
  不正な値を持つことはありません。また、`risk_overrides` が省いているリスク階層には、V2 の検証者と TypeScript
  SDK の `resolveMode` が解決するのと同じように、その `default_mode` が適用されます（以前は、その階層の V1 の
  bundle は「is not low, medium or high」で拒否されていました）。同期の入口は、実行中のイベントループの中でも動作し
  （検証はワーカースレッドで実行）、プライベートなループで実行して、スレッドの現在のイベントループをそのまま
  残します。`DCPTool.arun` は検証を await し、新しい `averify_bundle_tool_call` は OpenAI のツール呼び出しの非同期
  版です。どちらも `tests/interop/v2/bundle_vectors.json` のすべてのケースに合格します。
- Go SDK: `BundleManifest` に `intended_verifier` がなかったため、そこにデコードして再びエンコードした
  マニフェストはこのフィールドを失い、署名が検証できなくなっていました。フィールドを追加しました
  （`IntendedVerifier`、空の場合は省略）。テストで、スキーマのすべてのフィールドを持つマニフェストを往復させます。
- Python SDK の `dcp_ai.crewai`: `DCPCrew` のエージェントがクルーのセッション nonce を共有していませんでした。
  `DCPCrewAgent` は常に独自の nonce を生成していたため、nonce のないエージェントに対するクルーのチェックは
  適用されず、各エージェントの監査エントリーはそれぞれ異なる `session_nonce` を持っていました。今はクルーが、
  自ら生成した nonce をまだ持っていて、まだ何も記録していないすべてのエージェントに自分の nonce を渡します。
  エージェントに与えられた nonce や、後から設定された nonce はそのままです。
- Rust の `wasm` 機能と `@dcp-ai/wasm`: `wasm_sign_bundle`（`signBundle`）は `created_at ""` を書き、
  `signer.id` を書かなかったため、リファレンスの検証者、CLI、サーバーは、それが署名したすべての bundle を拒否して
  いました（`created_at must match format "date-time"`、`signer must have required
  property 'id'`）。`wasm_build_bundle`（`buildBundle`）は、他のすべての SDK と違って SHA3-256 の監査の葉を
  SHA-256 で結合し、正規化できない監査エントリーを数えたまま飛ばしていました。今は両方とも `build_bundle_v2` と
  `sign_bundle_v2` を呼ぶため、`buildBundle` は、ペイロードと一致しない `payload_hash` や、別のセッションの
  成果物やエントリーも拒否します。`sessionNonce` がない場合、`buildBundle` はどの成果物も持たない nonce を生成して
  いたため、`verifyBundle` でさえ bundle を拒否していました。今は RPR の `session_nonce` を使います。デモの
  `example.html` は、`wasm_build_bundle` が一度も受け付けたことのない生のペイロードを渡していましたが、今は先に
  各成果物に署名します。`SignedBundleV2` 型は `signer.id` を宣言します。
- Rust SDK: `Ed25519Provider::sign` は 32 バイト未満の秘密鍵でパニックしていました（wasm では JSON のエラーでは
  なくトラップ）。今は `invalid secret key length` を返します。
- マンデートチェーン（4 つの SDK すべて）: 親のエントリーがデータクラスを持つのに `data_classes` を持たない
  サブマンデートのエントリーが縮小のチェックを通っていました。その場合、親のデータクラスにそれを縛るものは何も
  ありませんでした。今は、`limits` のキーが欠けている場合と同じく拒否されます（`data_classes for domain "<d>" missing`）。
  DCP-09 §3.5.2 の規則 5 がそう定めています。共有ベクターは `dropped_data_classes` です。
- Go SDK: 複数の goroutine から使われた `A2ASession` がプロセスをクラッシュさせていました（`DecryptMessage` での
  `fatal error:
  concurrent map writes`）。セッションはミューテックスを持つようになったため、`EncryptMessage`、`DecryptMessage`、
  `NeedsRekeying` を並行して実行できます。シーケンスは一意のままで、各メッセージは引き続き 1 度だけ受け入れられ
  ます。`IntentV2` に `SecurityTier` を、`PolicyDecisionV2` に `ResolvedTier` を追加しました（どちらもスキーマで
  省略可能で、空の場合は省略）。これにより、型付きのペイロードを使う Go の統合者がそれらを宣言できます。
- `tools/difffuzz`: `prototype_key_as_key` は `__proto__` を通常のプロパティとして代入していました。これはキーを
  追加するのではなくプロトタイプを設定するため、これらの変異体は名乗っているキーを一度も持たず（循環によって実行が
  クラッシュすることもありました）、今は自身のキーとして定義します。起動できないシムや判定の合間に終了したシムは、
  未処理のエラーではなくクラッシュとして報告します。`spec/VERIFICATION.md` は Rust の bundle ビルダーの名前を
  正しく記すようになりました（`wasm_build_bundle`、`wasm` 機能のみ）。
- Go SDK: `SignBundleV2` は `signed_bundle.schema.json` が禁じている空の `signature.signer.id` のままに
  していたため、4 つの SDK の検証者は受け入れるのに、リファレンスの検証者、CLI、サーバーはそれが署名したすべての
  bundle を拒否していました（`tools/interop-matrix` が発見）。署名者は今では bundle の責任を負うプリンシパル
  （`signer.id` = RPR の `human_id`）で、RPR に `human_id` のない bundle は署名前に拒否されます。
- A2A セッション（TypeScript、Python、Go）: `decryptMessage` / `decrypt_message` / `DecryptMessage` は、受信
  ウィンドウ内で受け入れたシーケンスを保持し、順序が入れ替わっていても各シーケンスを 1 度だけ受け入れます。
  負でない整数でないシーケンスは拒否し、シーケンスは認証タグを検証した後にだけ記録します。受信カウンターより
  ウィンドウ 1 つ分以上先にあるシーケンスは拒否します（DCP-04 §8.4）。新しいフィールドなしで復元された
  セッション（TypeScript の `undefined`、Go の `nil`、Python の `None`、コンストラクターの既定値）は、受信
  カウンターより下にあるウィンドウ内のすべてのシーケンスを受信済みとみなします。`verifyResumeProof`
  （TypeScript）は、Python と Go がすでにそうしていたように、定数時間で比較します。Go のセッションは並行利用に
  対して安全でないことを文書に記しました。

- Rust SDK: `serde_json` に `float_roundtrip` を有効にしました。その高速な浮動小数点のパーサーは長い 10 進
  リテラルで 1 ULP ずれるため、`9007199254740991.0`（`dcp-jcs-v1` は他のすべての SDK と同じく整数
  9007199254740991 として読む）が 9007199254740990 になり、`2251799813685247.0` が整数でなくなっていました。
  その結果、Rust の検証者は、TypeScript、Python、Go の検証者が受け入れる署名や制限を拒否していました。共有
  ベクターは `limits_written_in_decimal_form` です。
- `@dcp-ai/wasm`: npm パッケージに `pkg/`（`.wasm` バイナリとそのグルーコード）を含めるようにしました。
  wasm-pack は `pkg/.gitignore` = `*` を書き出し、npm は入れ子の `.gitignore` ファイルに従うため、
  `@dcp-ai/wasm@2.0.0` は `pkg/` なしで公開され、実行時の `../pkg/dcp_ai.js` のインポートが失敗していました。
  ビルドはそのファイルを削除し、テストスイートが tarball を確認します。
- `@dcp-ai/sdk`: 同梱するテレメトリーのバージョンを、ビルドスクリプト内のリテラルではなく、ビルド時に
  `package.json` から読む（`tsup.config.ts`）ようにしました。2.2.0 は自らを 2.1.2 と報告するところでした。
- Python の `verify_signed_bundle_v2` は、`composite_sig` のない成果物を
  `Malformed signed bundle: KeyError('composite_sig')` と報告していました。今は他の SDK と同じく、エラーが
  成果物を示します（`intent: Missing composite signature`）。
- TypeScript の `verifySignedBundleV2` は、構造的に不正な形式の署名済み bundle に対して、例外を投げる代わりに
  失敗の判定（`Malformed signed bundle: ...`）を返します。対象は、欠けている、`null`、またはオブジェクトでない
  `bundle`、`signature`、`manifest`、`audit_entries`、`null` の監査エントリー、正規化するオブジェクト内の整数で
  ない数値（`0.5`、`1e400`）です（`spec/VERIFICATION.md` V2-3、V2-5）。Python、Go、Rust の検証者はすでにこれらを
  拒否していました。`tools/difffuzz` が発見しました。
- Go の V1 の `VerifyObject` は、デコードして 32 バイトにならない公開鍵でパニックしていました（`ed25519.Verify`
  はそれ以外の長さでパニックする）。今はデコード後の長さを確認し、代わりにエラーを返します。
  `VerifySignedBundle` はその周りの動作を保ちます。公開鍵が空なら署名に埋め込まれた鍵を使い、両方ともなければ
  `missing public key` になり、`VerifyObject` のエラーは `SIGNATURE INVALID` として報告します。
- TypeScript の CBOR デコーダー（`sdks/typescript/src/wire/cbor.ts`、省略可能）は、重複したマップのキー、不正な
  UTF-8、安全な整数の範囲外の整数と長さを拒否します。U+FEFF はテキストのデータとして保持し、`__proto__` の
  キーはセッターを呼び出すのではなく自身のプロパティとして定義し、エンコーダーは孤立したサロゲートを置き換える
  のではなく拒否します。これはデコーダーの入力処理を強化するもので、完全な正規 CBOR デコーダーではなく、正規化
  プロファイルを追加するものでもありません。

- **`@dcp-ai/wasm` がリポジトリを宣言**（`main` のソースのみで、公開済みのどのバージョンにも含まれません）。
  `package.json` に、npm の来歴（provenance）に必要な `repository` フィールドを追加しました。

<a id="documentation"></a>

### ドキュメント

- **暗号プロファイルは、複合の結び付けが一方向にだけ働くことを明記します**（ドキュメントのみ。コード、スキーマ、バージョンの
  変更はありません）。プロファイルは、`pq_over_classical` の結び付けがどちらの構成要素も取り除けないようにすると書いて
  いました。PQ の署名は古典の署名を対象に含みますが、その逆はありません。PQ の署名を取り除き、結び付けを
  `classical_only` に書き換えたバンドルにも有効な古典の署名が残り、それを拒否するのは実効モードが `hybrid_required`
  または `pq_only` の検証器だけです。また、署名者が常に両方で署名すると宣言する手段はありません。プロファイルの複合の
  結び付けの節と、`composite-ops.ts` と `composite-sig.ts`（TypeScript）および `composite_ops.py`（Python）のコメントは、現在そのように説明しています。

- **2 つの設計の提案**（新しい [docs/proposals/a2a-handshake-r2](../../docs/proposals/a2a-handshake-r2/README.md) と
  [docs/proposals/pq-required-principals](../../docs/proposals/pq-required-principals/README.md)。ドキュメントのみで、コード、スキーマ、デフォルト、バージョンの変更はありません）。
  1 つ目は DCP-04 のハンドシェイクの改訂 `dcp-a2a/r2` を提案します。各エージェントは自身のパスポートの鍵でハンドシェイクのトランスクリプトに署名し、MAC でそれを確認します。X-Wing KEM が DCP-04 §3.4 のハイブリッド KEM に代わることになり、方向ごとに独自の鍵を持ち、認証されるアイデンティティはプリンシパルの `human_id` と `agent_id` の組となり、再開は別の拡張になります。
  DCP-04 §3 は注意書きとともに引き続き改訂中で、その実装に関する注記がこの提案を指しています。
  2 つ目は、信頼セットのプリンシパルのオプトインのメンバー `require_pq` を提案します。そのようなプリンシパルによる署名は、検証モードにかかわらず、そのプリンシパルの信頼済みのポスト量子の鍵の 1 つによる、検証に成功するポスト量子の構成要素を伴う場合にだけ受け入れられます。
  どちらも規範的ではなく、実装されていません。

- **DCP-04 のハンドシェイクを認証済みと説明していたドキュメントを、仕様の注意書きに合わせました**（ドキュメントのみ。コード、スキーマ、バージョンの変更はありません）。
  README とドキュメントの索引は、DCP-04 のメッセージングや通信を「認証された」とは呼ばなくなりました。
  セキュリティモデル（ハイブリッド KEM、レイヤー 8、§11、既知の制限）、クイックスタート（§7）、技術アーキテクチャ、API リファレンス、TypeScript SDK の README、EU AI 法との対応表、アーリーアダプター向けの FAQ は、ハンドシェイクも相手方のバンドルの検証も相手方を認証しないことを述べています。セキュリティモデルは、仕様のとおりでは中間者攻撃やなりすましを防げないことも述べています。関数を説明している箇所では、ハンドシェイクの 4 つのメッセージのうち SDK の A2A の関数が構築するのは `A2A_HELLO` と `A2A_WELCOME` だけで、運ぶバンドルを検証しないことを述べています。
  いずれも、改訂中の [DCP-04 §3](../../spec/DCP-04.md#3-handshake-protocol) の注意書きを参照しています。

- **運用上の上限**（新しい [docs/OPERATIONAL_LIMITS.md](../../docs/OPERATIONAL_LIMITS.md)。コード、デフォルト、プロファイル、ワイヤーの変更はありません）。入力、信頼と失効のソース、並行性、クライアントの切断、Express の判定キャッシュを何が制限するか、各上限をどの層が決めるか、オペレーターが何を設定する必要があるか、そしてデフォルトでも規範でもないパイロット用のサンプル構成をまとめています。`docs/ADMISSION.md` と Express、FastAPI の README からリンクしています。Express の README では、`req.dcpAgent.mandateId` がマニフェストの値であり、マンデートのチェーンは検証されないことを明記しました。

- `spec/profiles/admission/README.md`（アドミッションのプロファイル）：編集上の明確化です。ベクトル、スキーマ、SDK の動作は変わらず、
  4 つの SDK はすでにここに書かれたとおりに動作します。§5.1 の手順 2 はバンドルを V2 の署名付きバンドルとして検証します。
  V2 でないバンドルは `allow_v1_bundles` が何であっても検証を通らず、プロファイルのもとでは P1 が検証の前に止まり、
  バンドルを検証を通らなかったものとして報告します。プロファイルには信頼セットが必要です。組み合わせた関数と単独の手順 3 は、
  信頼セットのないプロファイルを `CONFIG_PROFILE_CONTRADICTION` で拒否し、組み合わせた関数は、プロファイルと呼び出し元の
  検証器のポリシーが一緒に与えられた場合も同じコードで拒否します。それが検証の前か後かは定めません。§4.1 では、4 つのモードの
  列挙の外にあるモードは型の誤った値と同じく `CONFIG_INVALID_VALUE`、その列挙のうち `hybrid_required` 以外のモードや、
  許された部分集合の外にあるアルゴリズムは `CONFIG_PROFILE_CONTRADICTION` です。§2.2：信頼セットに複数の問題がある場合は、
  そのどれか 1 つのコードを報告してかまいません。どれを報告しても拒否され、優先順位は定めません。§5.2：`errors` は §5.1 の
  段階の順に従い、確認は構成要素や対象ごとに 1 回ずつコードを加えてかまわず、1 つの段階の中では順序を定めません。
  `tools/conformance/README.md`：証拠カタログが判定する `error_contains` の文字列（241 ケースのうち 146 ケース）は
  SDK の診断用の文言であり、規範ではありません。
- `docs/QUICKSTART_CREWAI.md`: どちらの例も動いていませんでした。V1 の例は Python SDK にない `build_bundle` を
  インポートし、`intent_hash` と `prev_hash` にハッシュを入れるべきところに署名を書いていました。V2 の例は一度も
  公開されていない API を使い、`dcp_ai.v2` が（2.9.0 から）同梱しているにもかかわらず、Python SDK には V2 の
  bundle のビルダー、署名者、検証者がないと書いていました。今は両方とも SDK を実際のとおりに使います。ツールの
  実行前にポリシーのゲートが判断し、検索クエリは記録に含めず、ツール呼び出しごとに専用の bundle を封印し、検証で
  オペレーターを固定します（V1 ではその公開鍵、V2 では `hybrid_required` のもとでその RPR のハッシュと kid、
  そして各 kid がその鍵から導出されていること。bundle 自身の鍵では bundle が自己整合していることしか分からない
  ため）。bundle は Python と `dcp verify-bundle` で、V2 のものはさらに TypeScript、Go、Rust の SDK でも検証
  できます。ガイドは CrewAI のドキュメントどおり `crewai.tools` から `tool` をインポートし、
  `npm create @dcp-ai/crewai` のひな形を、実際そうであるようにプレースホルダーを使った手順として説明します。
- `integrations/crewai/README.md`: 例は、スキーマが拒否する値（`liability_mode: "full"`、能力 `write_file`）を
  持つ V1 のペイロードを使い、監査エントリーにはない `action_type` フィールドを出力していました。今は動作します。
  README には、`DCPCrewAgent` と `DCPCrew` が署名のない記録を保持し、CrewAI を実行しないことを記し、
  `session_nonce` のパラメーターを列挙しました。
- 英語と、es、zh-CN、ja、pt-BR の翻訳のドキュメントを最新にしました。すべての SDK の README における委任
  チェーン、A2A の受信ウィンドウ、Testing & Assurance（相互運用性マトリクス、差分ファザー、共有ベクター）、
  訂正した事実（Go 1.25、Rust の FIPS クレート、スキーマ外のフィールドを使っていた TypeScript の DCP-09 の例）、
  翻訳に欠けていた README の行です。
- `docs/EU_AI_ACT_MAPPING.md`: 規則（EU）2026/1744 で改正された規則（EU）2024/1689（EU AI 法）のロギング、人間に
  よる監督、記録の保持、説明、インシデントの証拠に関する義務を、DCP-AI の成果物がどう支えるか。適用の
  スケジュール、実装者向けのチェックリスト、DCP が扱わない空白を含みます。条文は 2026 年 10 月 22 日に EUR-Lex で
  確認しました。
- `spec/DCP-09.md` §3.5 は、実際のワイヤー上のフィールドに基づいて再委任を規定し、チェーンの検証について規範的な
  規則を定めるようになりました。§2、§10.3、§10.6 は `DCP-AI.v2.SubMandate` コンテキストを列挙します。
  `spec/DCP-AI-v2.0.md` §4.1 はコンテキストタグ `DCP-AI.v2.Delegation` と `DCP-AI.v2.SubMandate` を列挙し、
  §14.2 は、委任チェーンの実効的な階層が階層を引き上げることしかできない入力であると述べています。


## [2.10.0] - 2026-10-22

<a id="package-versions"></a>

### パッケージのバージョン

- `dcp-ai`（PyPI）2.8.2 → 2.9.0: pqcrypto 1.x、FIPS 205 の SLH-DSA、ML-KEM-768、V2 の bundle と V2 の
  検証者。`blind_rpr`（`pii_salt` が必要）と `pqcrypto<1.0` のインストールについては互換性のない変更です。
- `@dcp-ai/sdk`（npm）2.1.2 → 2.2.0: `verifySignedBundleV2` のセキュリティ修正、セキュリティ階層の強制、
  ブラインド化された RPR のエクスポート。`blindRpr`（`pii_salt` が必要）については互換性のない変更です。
- `github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2` v2.9.0 → v2.10.0: V2 の検証者の強化と階層の強制。
  `BundleBuildInput`（署名済みの成果物）と `BlindRPR` については互換性のない変更です。
- `dcp-ai`（crates.io）2.9.0 → 2.10.0: ネイティブの V2 検証者、階層の強制、RFC 3339 による有効期限の解析。
  `blind_rpr` と `wasm` の bundle ビルダーについては互換性のない変更です。
- `@dcp-ai/wasm` 2.0.0 → 2.1.0: `buildBundle` は署名済みの成果物を受け取り、`verifyBundle` は完全な検証者
  ポリシーを受け取ります。
- `@dcp-ai/openclaw` 2.0.0 → 2.1.0: セキュリティ階層の下限と、署名済みの RPR の `pii_salt`。
- 変更なし: `@dcp-ai/cli` 2.0.0 とその他のインテグレーションのパッケージ。

<a id="security-1"></a>
<a id="security_1"></a>

### セキュリティ

- ブラインド化された RPR のコミットメントに、4 つの SDK すべてでソルトを付けました。`pii_hash` は
  `sha256(canonical({ contact, legal_name }))` だったため、プリンシパルの名前と連絡先を推測した者は誰でも、
  公開済みのブラインド化された RPR でその推測を確認でき、不変のログやアンカー上ではそれが永遠に変わりません
  でした。完全な RPR は今では `pii_salt`（CSPRNG による 32 バイト、小文字の 16 進）を持ち、これは RPR とともに
  署名され、決して公開されません。`pii_hash` は
  `sha256(canonical({ contact, legal_name, pii_salt }))` です。完全な RPR を、それとともにソルトを削除すると、
  公開されたコミットメントは開けなくなります（`spec/DCP-AI-v2.0.md` §12.1）。`contact` や `legal_name` がない
  場合は、すべての SDK で `null` としてハッシュされます。TypeScript は以前はキーを省いていました。
  `tests/interop/v2/interop_vectors.json` の新しいカテゴリー `blinded_rpr`（ソルト付きと従来の `pii_hash`、期待
  されるブラインド化された記録）は 4 つの SDK のテストスイートすべてで実行され、`generate-interop-vectors.ts`
  がこれを出力します。
- ブラインド化された RPR の検証（`verifyBlindedRpr`、`verify_blinded_rpr`、`VerifyBlindedRPR`）は、4 つの SDK
  すべてで `session_nonce` と `binding_keys` も比較するようになりました。以前は、バインディング鍵やセッション
  nonce が異なる完全な RPR でも、ブラインド化された記録と一致していました。Go では、JSON からデコードした
  リストのフィールドが、`[]string` として作った同じリストと一致しないことはなくなりました。
- 検証サーバー: `POST /v2/passport/register` はパスポートの複合自己署名を検証し、その署名者の鍵だけを
  登録します。`agent_id` を再登録するには、そのすべての有効な鍵で署名された、より新しいパスポートが必要です。
  以前は誰でも、自分の鍵でエージェントを再登録し、自分の緊急トークンを仕込んで、緊急失効させることができました。
  `POST /v2/keys/rotate` は所持証明と古い鍵による認可（`verifyKeyRotation`）を検証し、
  `POST /v2/multi-party/authorize` は各当事者の署名を登録済みの鍵で検証し、各当事者を 1 回だけ数えます。
- 検証サーバー: `/v2/policy/mode`、`/v2/governance/register`、`/v2/advisory/publish`、
  `/v2/advisory/auto-apply` は `Authorization: Bearer $OPERATOR_TOKEN` を必要とします（未設定の場合はロック）。
  勧告はスキーマで検証され、上限は 1000 件です。レート制限は、クライアントが提供する `X-Forwarded-For` ではなく
  ソケットのアドレスをキーとし（プロキシの背後では `TRUST_PROXY=true`）、`VERIFIER_MODE` /
  `ALLOW_V1_BUNDLES` は環境から読みます。`allow_v1_bundles` が適用されるようになりました。
- 失効サービス: エージェントは署名済みのパスポートで登録し（`POST /v2/register`）、kid の所有、鍵の有効期限、
  緊急トークンが記録されます。再登録には、エージェントの有効な古典と PQ の鍵で署名された、より新しい
  パスポートが必要で、`/revoke` と `/v2/revoke` はその有効な鍵で署名されていなければなりません。
  `GET /v2/check/kid/:kid` は、`?agent_id=` なしで、登録済みの kid の緊急失効を報告します。
- アンカーサービス: ランダムな `tx_hash` はなくなり（記録は `tx_hash: null`、`onchain: false` を持つ）、本文は
  1 MB に制限され、`POST /flush` にはオペレーターのトークンが必要で、不正な形式の入力はクラッシュではなく 400 に
  なります。透明性ログ: ツリーヘッドは、他の誰も検証できない HMAC ではなく Ed25519 で署名されます。
  `OPERATOR_KEY` は 16 進 64 文字のシードでなければならず（compose の公開されたプレースホルダーは削除）、
  Merkle 木は RFC 6962 の葉とノードのプレフィックスを使い、`POST /gossip/peers`（SSRF の経路）にはオペレーターの
  トークンが必要です。
- 検証サーバーと失効サービス: 期限切れの鍵は、パスポートの再登録、鍵のローテーションの認可、当事者や失効の
  ための署名ができなくなりました。また、再登録では登録済みの鍵のエントリーを保持するため、新しいパスポートで
  鍵の `expires_at` を延ばすことはできません。
- Fly の設定は、検証と失効のマシンをそれぞれ 1 台ずつ稼働させたままにします。ゼロまでスケールすると、マシンが
  アイドルになるたびにメモリー上のレジストリが消えていました。
- TypeScript SDK: `verifySignedBundleV2` は `spec/VERIFICATION.md` のステップ V2-7 と V2-8 を実装します。
  存在する PQ 署名（`pq_over_classical`）は、どのモードでも検証に成功しなければなりません。
  `hybrid_preferred`（中リスクの既定値）は不正な PQ 署名を警告付きで受け入れ、`classical_only` はそれを無視して
  いました。許容されるのは PQ 署名がない場合（`classical_only` のバインディング）だけで、`hybrid_required` と
  `pq_only` では許容されません。各成果物自身の `composite_sig` も、同じ規則とそのコンテキストタグで検証される
  ようになりました。RPR はその `binding_keys` で、パスポート、意図、ポリシー決定はパスポートの `keys` で検証
  します。以前は `payload_hash` しか確認しなかったため、意図に対するエージェントの偽造署名が `hybrid_required`
  のもとでも検証に成功していました。リファレンスの検証者、`dcp verify-bundle`、サーバーは、次の
  `@dcp-ai/sdk` のリリースでこれを受け取ります。
- TypeScript SDK: `verifySignedBundleV2` は認識できない検証モードに対してフェイルクローズし、モードが
  `classical_only`、`hybrid_preferred`、`hybrid_required`、`pq_only` のいずれでもない検証者ポリシーを拒否します。
- Go（`v2.VerifySignedBundleV2`）と Rust の SDK: 各成果物の `composite_sig` を同じように検証し（V2-8）、
  署名者の鍵を `kid` で探します（V2-6）。bundle の署名者はパスポートの `keys` と RPR の `binding_keys` から
  探します。以前はパスポートの Ed25519 と ML-DSA-65 の鍵をアルゴリズムで選んでいたため、プリンシパルの鍵で
  署名された bundle を拒否し、パスポートに Ed25519 の鍵が 1 つもない bundle を、署名を確認しないまま、警告付きで
  検証済みと報告していました。
- TypeScript、Go、Rust の SDK: すべての複合署名で、すべての検証モードにおいて、古典の枠には Ed25519、PQ の枠には
  ML-DSA-65 または SLH-DSA-192f が入り、その鍵の `alg` が同じでなければなりません。Go はさらに、RPR、
  パスポート、意図、ポリシー決定が null またはオブジェクトでない bundle を拒否します（以前はその成果物の確認を
  すべて飛ばしていました）。TypeScript は、そのような bundle に対して例外を投げる代わりに `verified: false` を
  返します。
- セキュリティ階層（仕様 §14.2）: Go SDK と `@dcp-ai/wasm` のバインディング（`wasm_compute_security_tier`）は、
  意図のスキーマが許さない `payment`/`transfer`、`financial`、`health`、`legal`、`biometric` で照合していたため、
  スキーマ上有効な `initiate_payment`、`financial_data`、`health_data` の意図が、そこでは `routine`、
  TypeScript、Python、Rust の SDK では `elevated` になっていました。今は 4 つの SDK とバインディングが同じ階層を
  計算し、`tests/interop/v2/interop_vectors.json` の新しい `security_tier` ベクターで確認します。
- 検証サーバー: `POST /verify` と `POST /v2/bundle/verify` の `resolved_tier`、および `/v2/bundle/verify` の
  階層の確認は、`intent.security_tier` をそのまま使っていたため、`routine` と宣言したエージェントは自らの階層を
  下げることができ、さらにスキーマが許さないのに意図から `risk_score` を読んでいました。今は §14.2 の規則
  （`lib/security-tier.js`）を使います。`risk_score` は bundle のポリシー決定から読み、`estimated_impact` を
  使い、未知の値は `elevated` とし、明示的な階層は結果を引き上げることしかできません。`/v2/intent/declare` も
  同じ方法で `resolved_tier` を計算します。
- OpenClaw のインテグレーション: `dcp_verify_bundle` と `dcp_log_action` は `intent.security_tier` をそのまま
  使っていたため（`security_tier ?? computeSecurityTier(intent)`）、宣言された階層が計算された階層を下げることが
  でき、ポリシー決定も渡していませんでした。今は明示的な階層は階層を引き上げることしかできません。ポリシー決定も
  渡すため、`@dcp-ai/sdk` がそれを読むようになれば（2.1.2 の次のリリース）`risk_score` が考慮されます。
- リファレンスのサービスに対するサービス拒否（その状態はメモリー上にあり、再起動を越えて残りません）:
  - 検証サーバー: 登録はクライアントごとにレート制限され（`REGISTRATIONS_PER_HOUR`、既定値は 1 時間あたり
    20）、ローテーションではエージェントの直近 4 つの退役した鍵だけを保持し、登録されたパスポートからは
    `created_at` だけを保存します。ローテーションを繰り返す 1 つのエージェントや大量の登録によって 10,000 個の
    鍵のレジストリが埋まり（再起動まで 507）、保存される署名済みパスポートはそれぞれ最大 1 MB を占めることが
    ありました。捨てられた鍵は墓標として失効したまま残り、二度と登録できません。エージェントが生涯に登録できる
    鍵は最大 `MAX_KEYS_PER_AGENT` 個（64）です。ローテーションは上限の確認の前に退役した鍵を捨てるため、満杯の
    レジストリにも収まります。再登録時の鍵ファミリーの確認で、レジストリを 2 乗のオーダーで走査し直すことは
    なくなりました。
  - 透明性ログ: `POST /gossip/exchange` は、固定されたピアが署名した正しい形式のツリーヘッドを、16 KB 以下の
    本文でだけ受け入れ、直近の 100 件の異なるアラートを保持します。そのため、リプレイされたツリーヘッドが古い
    アラートを押し出すことはできません。ポーリングで得たツリーヘッドはピアの固定された鍵で検証できなければ
    ならず、1 回のポーリングで読むのは最大 16 KB で、1 間隔でタイムアウトし、前のポーリングと重なることは
    ありません。以前は、誰でもアラートのリストを 1 MB の文字列で埋めることができ、ピアのツリーヘッドは一度も
    検証されず、応答しないピアに対してはポーリングが積み重なっていました。
  - 失効サービス: `POST /v2/register` はクライアントごとにレート制限され、上限は `MAX_AGENTS`（既定値 10,000）
    で、保存するフィールドも制限されます。そのため、大量の登録や大きすぎる記録によってメモリーを使い果たし、
    すべての失効を消してしまうことはなくなりました。
- 検証サーバーと失効サービス: 新しい `agent_id` の登録にはオペレーターのトークンが必要です。パスポートは
  自己署名されているだけなので、誰でも被害者の `agent_id` を先に自分の鍵とトークンで登録し、その後で緊急失効
  させたり、409 で本物のエージェントを締め出したりできました。再起動のたびに、すべての `agent_id` がこの状態に
  戻っていました。`GET /v2/check/kid/:kid` は、一度も登録していない kid に対して、呼び出し側が `?agent_id=` で
  指定したエージェントの判定ではなく、404（`registered: false`）を返します。
- 検証サーバーと失効サービス: 公開鍵と署名は、ちょうどそのアルゴリズムのサイズの正規の base64 でなければ
  ならず、V2 のスキーマは `public_key_b64` と `sig_b64` を base64 のアルファベットに限定し、長さを制限します。
  寛容なデコーダーは空白を読み飛ばしていたため、900 KB の空白を詰めた ML-DSA の鍵が登録されてそのまま返され、
  空白を詰めた署名が保存されて `/v2/list` で公開されていました。
- TypeScript SDK の `verifySignedBundleV2` はセキュリティ階層を強制します（仕様 §14.3）。ポリシーのモードと、
  署名済みの意図とポリシー決定から計算した階層のモードのうち厳しい方で検証し、それを `details.resolved_tier`
  で報告します。以前は、モードはエージェント自身の `passport.risk_tier` だけから決まっていたため、
  `DEFAULT_VERIFIER_POLICY` のもとでは、`risk_tier: "low"` と宣言したパスポートは、支払いの意図であっても
  `classical_only` になっていました。
- TypeScript SDK: `AdaptiveRateLimiter.check`、`generateSessionExpiry`、`VerificationCache.set` は、未知の
  階層名や `constructor` のようなプロトタイプのキーを `elevated` とみなします。以前は、レートリミッターは
  でっち上げの名前ごとに別のバケットを作り、`generateSessionExpiry` は `constructor` で例外を投げ、キャッシュは
  そうしたエントリーを期限切れにしませんでした。
- OpenClaw のインテグレーション: `dcp_declare_intent` は、意図とポリシー決定に署名して入れる階層を、意図の
  スコアを付ける前に計算していました。今はリスクスコアを渡し、`@dcp-ai/sdk` がそれを読むようになれば（2.1.2 の
  次のリリース）考慮されます。
- Go（`v2.VerifySignedBundleV2`）、Rust（`v2::verify_bundle::verify_signed_bundle_v2` と、`@dcp-ai/wasm` の
  `verifyBundle` の裏にあるバインディング `wasm_verify_signed_bundle_v2`）、Python（`verify_signed_bundle_v2`）
  の検証者は、TypeScript のものと同じくセキュリティ階層を強制します。モードはポリシーのモードと階層のモードの
  うち厳しい方で、bundle の署名と各成果物の署名に適用されます。未知のポリシーのモードはフェイルクローズし、結果は
  階層とモードを報告します。Go と Rust の検証者には検証者ポリシーがなく、どの意図に対しても `classical_only` の
  署名を受け入れていました。
- Python SDK の `verify_signed_bundle_v2`: TypeScript、Go、Rust の SDK と同じく、すべての複合署名で、すべての
  モードにおいて、古典の枠には Ed25519、PQ の枠には ML-DSA-65 または SLH-DSA-192f が入り、その鍵の `alg` が
  同じでなければなりません。以前は `pq_only` のもとで、古典の枠の ML-DSA-65 を受け入れていました。
- Go と Rust の SDK: 複合署名は `pq` メンバーを持たなければならず、`classical_only` の場合は `null` です
  （`schemas/v2/composite_signature.schema.json`）。以前は、`pq` がない場合を `null` と同じようにデコードし、
  TypeScript と Python の検証者が拒否するそのような `classical_only` の署名を検証に通していました。
  `bundle_vectors.json` が `classical_only_bundle_signature_without_pq` でこれを固定します。
- Go と Rust の V2 検証者は、TypeScript と Python のものと同じく、監査証跡を署名済みのマニフェストに結び付け
  ます。`audit_merkle_root` を再計算し、`audit_count` を確認し、チェーンが `GENESIS` から始まることを求めます。
  以前は、正しく署名された bundle の監査エントリーを、でっち上げた自己整合的なチェーンに置き換えても、両方とも
  検証済みと報告していました。
- Go と Rust の V2 検証者は、マニフェストの確認を実行できない場合にフェイルクローズします。`rpr_hash` のような
  成果物のハッシュがない場合や、ペイロードがない、または正規化できない場合は、確認を飛ばすのではなくエラーに
  なります。
- Go と Rust の V2 検証者は、TypeScript と Python のものと同じく、各成果物の `payload_hash` をそのペイロードと
  照合します。以前は無視していました。
- Go と Rust の V2 検証者は、`manifest.session_expires_at` を過ぎた bundle を拒否するため、期限切れの
  セッションをそれらに対してリプレイすることはできなくなりました。`SystemTime::now()` は
  `wasm32-unknown-unknown` でパニックするため、`@dcp-ai/wasm` の検証者は JavaScript から時計を読みます。
- Rust SDK: `is_session_expired` は RFC 3339 の文字列を UTC の時計と辞書順で比較していたため、オフセット付きの
  タイムスタンプを最大 14 時間誤って判断していました。`-05:00` で書かれた 1 時間後に終わるセッションは期限切れと
  され、`+05:00` で書かれた 1 時間前に終わったセッションはまだ有効とされていました。今はタイムスタンプを解析し
  （`parse_rfc3339_millis`）、時点を比較します。セッションと鍵の有効期限、勧告のヘルパーで適用します。
- 4 つの検証者すべてにおける有効期限のタイムスタンプ: 存在するのに `Z` または `±hh:mm` のオフセットを持つ
  RFC 3339 のタイムスタンプでない `session_expires_at` や鍵の `expires_at` は拒否されます。存在しない場合や
  `null` は、引き続き有効期限なしを意味します。TypeScript は、`Date` が解析できないもの（`"n/a"`）や寛容に解析
  するもの（`"2099-12-31"`）を何でも受け入れ、空の `session_expires_at` を飛ばしていました。Rust は `"n/a"` を
  受け入れ、Go は文字列でない鍵の `expires_at` を飛ばし、Python は例外を投げていました。`isSessionExpired` と
  `is_session_expired` は、不正な形式の値を期限切れとみなします。
- 鍵の有効性の確認は、署名できるすべての鍵を対象とします。4 つの検証者すべてが、RPR に署名し、bundle にも
  署名しうる、プリンシパルの RPR の `binding_keys` にある失効または期限切れの鍵を拒否します。TypeScript と
  Python はパスポートの鍵しか確認していませんでした。Go と Rust の検証者は鍵の状態をまったく確認しておらず、
  今はパスポートの失効または期限切れの鍵も拒否します。
- 4 つの検証者すべてが、`revoked` と同じく、`status` が `expired` の鍵を拒否します。鍵エントリーのスキーマは
  `expired` を許していますが、確認していたのは `revoked` だけだったため、`expires_at` のない期限切れと印を
  付けた鍵が署名を続けていました。
- 空の監査証跡は、`sha256:` の後に 64 個のゼロが続く Merkle ルートを持たなければなりません。Go と Rust の
  ビルダーはすでにそう書いていました。4 つの検証者すべてが、bundle に監査エントリーがないときに
  `audit_merkle_root` を飛ばしていたため、そこにはどんな値でも入れることができました。

<a id="changed-breaking"></a>

### 変更（互換性のない変更）

- 検証サーバー（`POST /v2/passport/register`）と失効サービス（`POST /v2/register`）: 新しい `agent_id` には
  `Authorization: Bearer $OPERATOR_TOKEN` が必要です（なければ 401）。再登録は引き続きセルフサービスです。
  失効サービスの `GET /v2/check/kid/:kid` は `?agent_id=` を無視し、登録されていない kid には 404 を返します。
- 検証サーバー: エージェントが生涯に登録できる鍵は最大 `MAX_KEYS_PER_AGENT` 個（既定値 64）です。それ以降の
  ローテーションは 409 になり、エージェントは新しい `agent_id` を登録する必要があります。
- スキーマ: `key_entry.public_key_b64` と `composite_signature` の `sig_b64` は `^[A-Za-z0-9+/]+={0,2}$` に
  一致しなければならず、長さはそれぞれ 3,456 文字と 66,476 文字までです。
- 透明性ログ: `GOSSIP_PEERS` の各エントリーは `<url>#<base64 Ed25519 public key>` です。鍵が固定されていない
  ピアのツリーヘッドは無視され、`/gossip/exchange` はそれらを拒否します（403）。Docker Compose のログは、鍵が
  設定されて初めてゴシップします（`docker/README.md` を参照）。
- Go SDK: `BundleBuildInput` は署名済みの成果物（`SignedPayload`、`v2.SignPayload` を参照）と
  `[]AuditEventV2` の監査エントリーを受け取ります。`BuildBundleV2` は署名のないペイロードを包んでおり（検証者は
  今ではこれを拒否します、V2-8）、bundle を空の監査エントリーで埋めていました。
- WASM（`wasm_build_bundle`、および `@dcp-ai/wasm` の `buildBundle`）: 各成果物は、生のペイロードではなく、
  `wasm_sign_payload` / `signPayload` による `SignedPayload` です。生のペイロードから作った bundle は成果物の
  署名を持たず、もう検証に成功しません。
- 失効サービス: `POST /v2/register-emergency-token` と `POST /v2/register-key-expiry` を削除し、
  `POST /v2/register` に一本化しました。V1 の `/revoke` にはそこに登録されたエージェントが必要で、登録には
  ハイブリッド（Ed25519 + ML-DSA-65 または SLH-DSA-192f）のパスポートの署名が必要なため、Ed25519 のみの（V1 の）
  エージェントは失効を公開できなくなりました。失効したエージェントを再び失効させることはできません（409）。
- 検証サーバーと失効サービス: `agent_id` の再登録（たとえば緊急失効トークンを置き換えるため）には、登録済みの
  ものより `created_at` が新しく、エージェントのすべての有効な鍵で署名されたパスポートが必要です。トークンのない
  パスポートは登録済みのトークンを保ちます。ある系統（古典または PQ）の有効な鍵をすべて失ったエージェントは
  再登録できません。回復は緊急失効トークンかオペレーターを通じて行います。
- 透明性ログ: RFC 6962 のプレフィックスにより、葉のハッシュ、ルート、包含証明が変わり、STH の `signature` /
  `public_key` は base64 の Ed25519 になりました。`/add` は `sha256:<64 hex>` のハッシュだけを、アンカーの
  `/anchor` は省略可能な `sha256:` プレフィックス付きの 16 進 64 文字だけを受け付けます。
- 検証サーバー: `/v2/keys/rotate` は `authorization_sig` と `timestamp` を必要とします（`KeyRotationRecord`）。
  `dcp rotate-key` と `dcp keys certify` はまだシミュレーションの所持証明を送っており、サーバーは今ではそれを
  拒否します。
- Python SDK: SLH-DSA-192f は、TypeScript、Go、Rust の SDK と同じく、FIPS 205（純粋な SLH-DSA、空の
  コンテキスト）を実装するようになりました。以前は PQClean の標準化前の SPHINCS+ に基づいており、
  `0x00 || 0x00 || message` ではなくメッセージそのものに署名していたため、SLH-DSA の署名はどちらの方向でも SDK 間で
  検証できませんでした。`dcp-ai` 2.8.2 以前の `SlhDsa192fProvider` が作った署名は、もう検証に成功しません。
- Python SDK: 2.8.2 の `<1.0` の上限ではなく `pqcrypto>=1.0,<2` を必要とし、それを ML-DSA-65、SLH-DSA-192f、
  ML-KEM-768 に使います（`pqcrypto` 1.0 は API を変更し、SPHINCS+ を削除しました）。`dcp_ai.providers` は
  `ImportError` を握りつぶさなくなり、PQ の相互運用性テストはプロバイダーがない場合でもスキップされなくなりました。
- Python SDK: `VerifierPolicy` は未知のフィールドを捨てるのではなく拒否し、欠けていたフィールド
  （`allow_classical_fallback_disable`、`warn_classical_only_deprecated`、`advisory_rejected_algs`、
  `require_session_expiry`、`max_session_duration_seconds`、`require_audience_binding`、`verifier_id`）を
  追加しました。以前は `VerifierPolicy(require_audience_binding=True,
  verifier_id=...)` が両方のフィールドを黙って失っていました。`verify_signed_bundle_v2` では、dict のポリシーは
  `VerifierPolicy` として検証され（未知のキーは例外を投げる）、省かれたフィールドには、既定のポリシーの `low` →
  `classical_only` ではなく、モデルの既定値（すべてのリスク階層で `hybrid_required`）が使われます。`default_mode`
  がすべての階層に適用されるのは `risk_overrides=None` の場合だけです。
- 4 つの SDK すべてで、ブラインド化には `pii_salt` が必要です。完全な RPR に `pii_salt` がない、またはそれが小文字の
  16 進 64 文字でない場合、`blindRpr`（TypeScript）と `blind_rpr`（Python、`ValueError`）は例外を投げ、
  `BlindRPR`（Go）と `blind_rpr`（Rust）はエラーを返します。RPR に署名する前に新しいヘルパーで設定してください。
  ソルトなしで署名された RPR は、ブラインド化する前に署名し直す必要があります。
- 4 つの SDK すべてで、ブラインド化された RPR の検証は、`pii_salt` があるのに小文字の 16 進 64 文字の文字列でない
  完全な RPR を拒否します。以前は、別の場所で空または短いソルトでブラインド化された記録が警告なしで検証に成功し、
  一方でソルトのない記録には印が付けられていました。
- ブラインド化された RPR の検証結果: `verify_blinded_rpr`（Python）は新しいキー `warnings` を返し、Go の
  `BlindedRprCheck` には新しいフィールド `Warnings` があります。そのため、結果全体を比較するコードや、
  フィールド名のないリテラルで `BlindedRprCheck` を作るコードは変更が必要です。
- `schemas/v2/responsible_principal_record.schema.json` は `pii_salt` を受け付けます。スキーマは
  `additionalProperties: false` なので、以前のスキーマで検証する検証者はソルトを持つ RPR を拒否します。生成側が
  それを設定し始める前に、検証者を更新してください。
- Rust SDK: `ResponsiblePrincipalRecordV2` に新しい公開フィールド `pii_salt: Option<String>` があるため、構造体
  リテラルではそれを設定する必要があります。
- セキュリティ階層の計算（仕様 §14.2）、すべての SDK: `risk_score` は bundle のポリシー決定から読み、意図からは
  決して読みません（意図のスキーマはそれを許さないため、有効な意図で階層が `standard` になることはありません
  でした）。`estimated_impact` が `medium` なら階層を `standard` に、`high` なら `elevated` に引き上げます。
  `action_type`、`estimated_impact`、`data_classes` の値が欠けている、型が誤っている、または未知の場合は、少なくとも
  `elevated` になります。明示的な `intent.security_tier` は結果を引き上げることしかできません。
  - TypeScript: `computeSecurityTier(intent, policyDecision?)`。
  - Python: `compute_security_tier(intent, policy_decision=None)`。`compute_security_tier({})` は今では
    `elevated` です。LangChain と CrewAI のインテグレーションは、独自のコピーの代わりにこれを使います。
  - Go: `SecurityTierInput` に `EstimatedImpact` と `SecurityTier` を追加し、そのゼロ値（または nil の
    `DataClasses`）は今では `elevated` です。`v2.SecurityTierInputFromPayloads(intent, policyDecision)` は、
    デコードしたペイロードから入力を作ります。
  - Rust: `compute_security_tier(intent, policy_decision: Option<&Value>)`。`wasm_compute_security_tier` と
    `@dcp-ai/wasm` の `computeSecurityTier` は省略可能なポリシー決定を受け取ります。
- セキュリティ階層の計算、すべての SDK とリファレンスサーバー: ポリシー決定の `risk_score` が欠けている、または
  0 から 1000 の整数でない場合は、意図の未知の値と同じく未知とみなされ、階層は少なくとも `elevated` になります。
  以前は、数値でない値は 0 とみなされ、それ以外の数値はそのまま比較されていたため、`-1` は `routine` に、`1e30` は
  `maximum` になっていました（今は `elevated` で、モードは同じ `hybrid_required`）。ポリシー決定がない場合、
  スコアは引き続き 0 です。Go では、`SecurityTierInputFromPayloads` はそのような値に対して `RiskScore` を -1 に
  設定し、`ComputeSecurityTier` は 0..1000 の範囲外の `RiskScore` をすべて未知として扱います。
- TypeScript SDK の `verifySignedBundleV2`: 今は `classical_only` の署名で合格している bundle も、意図が機微な
  場合は拒否されます。対象は、`initiate_payment`、`pii`、`financial_data`、`health_data`、`credentials`、
  `children_data`、`estimated_impact: "high"`、ポリシー決定の `risk_score` が 500 以上、または意図のスキーマ外の
  値です。それらにはハイブリッド（`pq_over_classical`）の署名をしてください。ルートの検証者
  （`lib/verify.js`、`dcp verify-bundle`、サーバー）は、次の `@dcp-ai/sdk` のリリースでこれを受け取ります。
- Go、Rust、Python の検証者は、同じ `classical_only` の bundle を拒否します。Go の `VerifySignedBundleV2` と
  Rust の `verify_signed_bundle_v2` は、ポリシーなしの代わりに TypeScript の `DEFAULT_VERIFIER_POLICY` を適用
  します。`wasm_verify_signed_bundle_v2` は省略可能なポリシーの JSON（`VerifierPolicy`）を受け取り、それがある
  場合は V1 の bundle を拒否します。そのポリシーが既定値と異なってよいのは、`default_mode`、`risk_overrides`、
  フェーズ 3 のフィールド（`advisory_rejected_algs`、`warn_classical_only_deprecated`、
  `allow_classical_fallback_disable`。TypeScript と同じく適用）だけです。それ以外の変更や、Rust の
  `VerifierPolicy` の JSON にある未知のフィールドは、無視されるのではなく検証を失敗させます。
- Python SDK の `verify_signed_bundle_v2`: TypeScript と同じく、bundle の署名に関するエラーと警告は `bundle: `
  で始まり、null またはオブジェクトでない成果物は `<name>: not a SignedPayload object` と報告され、未知の
  ポリシーのモードは、どの署名を確認するよりも前に `Unknown verification mode in verifier policy` で失敗します。

<a id="added-1"></a>
<a id="added_1"></a>

### 追加

- `generatePiiSalt`（TypeScript）、`generate_pii_salt`（Python、Rust）、`GeneratePIISalt`（Go）。4 つの SDK
  すべての RPR の型、`schemas/v2/responsible_principal_record.schema.json`、`api/proto/dcp.proto` が
  `pii_salt` を持ちます。スキーマに null がないため、Python の `ResponsiblePrincipalRecordV2` は、設定されて
  いない `pii_salt` をシリアライズ時に省きます。
- ソルトのない従来のブラインド化された RPR も、非推奨の警告付きで引き続き検証に成功します。
  `verifyBlindedRpr`（TypeScript）、`verify_blinded_rpr`（Python）、`VerifyBlindedRPR`（Go）の結果は
  `warnings` のリストを持ちます。新しい公開フィールドはそれを作ったり分解したりする呼び出し側を壊すため、Rust の
  `BlindedRprCheck` は 2 つのフィールドを保ちます。そこでは、完全な RPR に `pii_salt` がない、または null である
  ことで、従来の記録であることが分かります。
- `@dcp-ai/openclaw`: `dcp_identity_setup` は RPR に `pii_salt` を付けて署名するため、記録は後で署名し直さずに
  ブラインド化できます。
- 失効サービス: `REVOCATION_STATE_PATH` は登録と失効をファイルに保持します（既定はメモリーのみ）。書き込みは
  fsync した JSON の行として追記され、起動時にファイルを再生し、アトミックな名前の変更でコンパクションします。パスに書き込め
  ない場合やファイルが 512 MB を超える場合、サービスは起動を拒否します。Docker Compose のスタックはこれをボリューム
  上に設定します。
- 検証サーバー: `MAX_REGISTERED_KEYS` と `MAX_KEYS_PER_AGENT` が鍵のレジストリの大きさを決めます。
- `effectiveVerificationMode`（TS）、`effective_verification_mode`（Python、Rust）、
  `EffectiveVerificationMode`（Go）: ポリシーのモードと階層のモードのうち厳しい方で、`pq_only` は変わりません
  （仕様 §14.3）。共有ベクターは `security_tier.effective_mode` にあります。
- Go SDK: `v2.VerifySignedBundleV2WithPolicy(registry, json, policy)` と `v2.DefaultVerifierPolicy()`。
  Rust SDK: `verify_signed_bundle_v2_with_policy` と `impl Default for VerifierPolicy`（TypeScript の既定の
  ポリシー）。Go と Rust の `VerifierPolicy` に `schemas/v2/verifier_policy.schema.json` のフェーズ 3 の
  フィールドを追加したため、TypeScript の `DEFAULT_VERIFIER_POLICY` をそのままデコードできます。
  `@dcp-ai/wasm`: `verifyBundle(signedBundle, policy?)` と `VerifierPolicy` 型。Python の結果の `details` に
  `resolved_tier` を追加しました。
- `tests/interop/v2/bundle_vectors.json`: `must_reject_bundles`。低リスクのパスポートからの機微な意図を持つ
  古典のみの bundle で、すべての検証者がすべてのモードで拒否しなければならないものと、モードごとの期待される判定を
  持つ古典のみの routine の対照です。TS、Go、Rust、Python のテストがこれらを実行し、Python は今ではファイル全体を
  実行します。`default_verifier_policy` は TypeScript の `DEFAULT_VERIFIER_POLICY` を持ち、すべての SDK がこれを
  ポリシーとして受け入れなければなりません。
- `tests/interop/v2/bundle_vectors.json`: 誤った `payload_hash`、置き換えられた、または切り詰められた監査
  エントリー、`GENESIS` から始まらない監査チェーン、`rpr_hash` のないマニフェスト、期限切れのセッション、失効
  または期限切れのパスポートの鍵とバインディング鍵に対する拒否のケース。
- `@dcp-ai/wasm`: `npm test` は、ビルドしたパッケージの `verifyBundle` を Node で
  `tests/interop/v2/bundle_vectors.json` に対して実行し、CI がこれを実行します。以前は型チェックしか行わず、Rust の
  wasm32 のテストはコンパイルされるだけだったため、wasm の検証者は CI で一度も実行されていませんでした。
- `tests/interop/v2/interop_vectors.json` の `rfc3339`: オフセットや小数部を持つ RFC 3339 のタイムスタンプが
  表す時点と、すべての検証者が拒否する不正な形式の値です。`bundle_vectors.json` には、不正な形式やオフセット付きの
  有効期限を追加し、その署名済み bundle はオフセット付きで書いた遠い将来の有効期限を持ちます。TypeScript の
  `parseRfc3339`、Python の `parse_rfc3339`、Rust の `parse_rfc3339_millis` が検証者の使うパーサーです。
- TypeScript SDK: `blindRpr`、`verifyBlindedRpr`、`isBlindedRpr`、`computePiiHash` をパッケージのエントリー
  ポイントからエクスポートしました。実装されていたものの、`@dcp-ai/sdk` 2.1.2 以前からは到達できませんでした。
  Python、Go、Rust はすでにエクスポートしていました。
- `lib/verify.js` は `verifyCompositeSig`（導出した kid で署名者の鍵を探す、ペイロードに対する複合署名）とその
  `v2Registry` をエクスポートします。`lib/http.js` には、`server/` と `services/` が共有する本文の解析、
  クライアントの IP、オペレーターのトークンのヘルパーがあります。アンカーと透明性ログのサービスには
  `node:test` のテストスイートがあり、既存のものとともに CI で実行されます。
- Rust SDK: V2 の bundle の検証者を `wasm` 機能から `dcp_ai::v2::verify_bundle::verify_signed_bundle_v2` に
  移したため、ネイティブのビルドと `cargo test` がそれを実行します。`wasm_verify_signed_bundle_v2` はそれに委ねます。
- `tests/interop/v2/bundle_vectors.json`: すべての V2 検証者が受け入れなければならない署名済み bundle と、変異
  （偽造された bundle の PQ 署名、偽造された、または誤って帰属された成果物の署名、誤った枠のアルゴリズム、null や
  オブジェクトでない成果物）。変異の後は、bundle または成果物を示すエラーとともに拒否しなければならず、TypeScript、
  Go、Rust のテストスイートで確認します。`sdks/typescript/src/__tests__/generate-bundle-vectors.ts` で再生成します。
- Go SDK: `v2.SignPayload` は成果物に署名して `SignedPayload` にします。複合署名、または PQ の鍵が与えられない
  場合は古典のみの署名です。
- Python SDK: `MlKem768Provider`（FIPS 203）。他の SDK がすでに持っていた ML-KEM-768 のプリミティブです。
  Python の DCP-04 のハンドシェイクは、X25519 + ML-KEM-768 のハイブリッドの鍵交換をまだ実行しません。
- Python SDK: V2 の bundle。`BundleBuilderV2`、`sign_bundle_v2`、`sign_bundle_v2_classical_only`、
  `verify_signed_bundle_v2`、`DEFAULT_VERIFIER_POLICY`、`PQ_ONLY_VERIFIER_POLICY` は、TypeScript の
  `builder-v2.ts`、`signer-v2.ts`、`verify-v2.ts` を移植したものです。検証者は各成果物の複合署名も確認し
  （VERIFICATION.md V2-8）、存在するのに不正な PQ 署名をどのモードでも拒否し（V2-7）、未知の検証モードに対して
  フェイルクローズします。TypeScript の検証者と違い、bundle の PQ チェックポイントをマニフェストの
  `pq_checkpoints` の ID に結び付け、`max_session_duration_seconds` の確認では、署名されていない
  `signature.created_at` を検証時刻までに制限します。書き換えられた値でこの確認を短くできるのはセッションの残り
  時間までであり、ゼロまでではありません。これを塞ぐには署名されたセッション開始時刻が必要ですが、マニフェストは
  それを持ちません。チェックポイントの内容（V2-12）と `audit_merkle_root_secondary` は、まだ検証されません。
- `tests/nist-kat/ml-kem-768` と `tests/nist-kat/slh-dsa-192f`: NIST の ACVP ベクター（ML-KEM-768 の
  カプセル化解除と鍵の確認、SLH-DSA-SHA2-192f の署名検証）。
- `tests/interop/v2/cross_sdk_vectors.json`: TypeScript と Python の SDK が作成し、互いに相手のものを検証する、
  SLH-DSA-192f、ML-KEM-768、署名済みの V2 bundle のベクター。

<a id="fixed-1"></a>
<a id="fixed_1"></a>

### 修正

- V2 の適合性テストの例（`scripts/generate-v2-examples.js`）は、§12.1 が今では禁じている法的な名前から導出した
  ID ではなく不透明な `human_id` を使い、その RPR は `pii_salt` を持ちます。
- Python SDK: `BundleManifest.pq_checkpoints` は、`schemas/v2/bundle_manifest.schema.json` と同じく
  チェックポイントの ID を持ち、モデルに `session_expires_at` と `intended_verifier` を追加しました。

<a id="documentation-1"></a>
<a id="documentation_1"></a>

### ドキュメント

- `spec/DCP-AI-v2.0.md` §12.1 は、ソルト付きのコミットメント、完全な RPR と一緒にのみ開示される秘密のソルト、
  完全な RPR の削除による消去、個人情報を含んだり個人情報から導出したりしてはならない（MUST NOT）不透明な
  `human_id`、ソルトのないコミットメントの非推奨化を規定します。
- `spec/CANONICALIZATION_PROFILE.md`、`spec/DCP-AI-v2.0.md`、WASM SDK の README（すべての言語）、
  `docs/NIST_CONFORMITY.md`、TypeScript、Python、Rust の正規化処理のコメントは、`dcp-jcs-v1` を、その厳密な
  部分集合や RFC 8785 そのものではなく、RFC 8785 に基づくものとして記述します。規則 1 はキーをコードポイント順に
  並べ、RFC 8785 は UTF-16 のコード単位で並べます。プロファイルは変わりません。
- TypeScript SDK の README（すべての言語）と `docs/API_REFERENCE.md` は、複合署名、bundle、提示、PQ
  チェックポイント、A2A、エラー、緊急失効、鍵の回復、ハッシュ、CBOR の各関数の実際のシグネチャを列挙します。
- `docs/API_REFERENCE.md`: V2 の検証パイプラインに成果物ごとの署名の確認を列挙し、V2-7 と V2-8 に関する既知の
  制限の注記は、今では `@dcp-ai/sdk` 2.1.2 以前にだけ当てはまります。
- Go と WASM の SDK の README（すべての言語）と `docs/MIGRATION_V1_V2.md` は、bundle を作る前に各成果物に
  署名し、パスポートと RPR に署名の鍵を列挙します。
- `spec/DCP-AI-v2.0.md` §14.2 は上記の階層の計算を記述し、§14.3 と §14.4 は `resolved_tier` を情報提供のための
  ものとして記述し（§14.2 はそれを読まない）、`spec/VERIFICATION.md` は §14.2 と同じように階層を計算します。
  SDK の README（すべての言語）、`docs/API_REFERENCE.md`、クイックスタート、移行、エージェント作成のガイド、
  `sdks/wasm/example.html` は、階層の関数にポリシー決定を渡し、意図のスキーマの値を使います。
- `spec/VERIFICATION.md` V2-7 と `spec/DCP-AI-v2.0.md` §7.1 は、検証者がすでにそうしているとおり、存在する
  PQ 署名はどのモードでも検証に成功しなければならないと述べています。`docs/API_REFERENCE.md` は
  `details.resolved_tier` と、階層を考慮した `verifySignedBundleV2` のモードを文書化し、TypeScript SDK の
  README（すべての言語）がそれを説明します。
- `docs/MIGRATION_V1_V2.md` §6.3 は、CLI にない `dcp migrate-check` コマンドや意図の `risk_score` を示さなく
  なり、移行した bundle を `dcp verify-bundle --policy hybrid_required` で検証します。
- `spec/DCP-AI-v2.0.md` §14.3 は、V2 の検証者に対して階層の強制を MUST にします（§20.1）。モードはポリシーの
  モードと階層のモードのうち厳しい方です。`spec/VERIFICATION.md` は、ステップ V2-9 で階層と実効的なモードを
  計算し、ステップ V2-10 でそれを使ってポリシーを適用します。以前、階層の確認はそこで任意でした。
  `docs/OPERATOR_GUIDE.md` と `docs/SECURITY_MODEL.md` は階層を考慮したモードを記述し、Go、Python、Rust、
  WASM の SDK の README（すべての言語）は検証者ポリシーを記述します。
- 仕様の §18（検証パイプライン）、`docs/OPERATOR_GUIDE.md`、移行ガイドのステップ 8 は、検証者が実装している
  とおりに階層の強制を記述します。オペレーターガイドは、最上位の階層が PQ チェックポイントを検証するとは書かなく
  なりました（どの検証者もまだそれを行いません、V2-12）。また、`@dcp-ai/sdk` への依存関係が更新されるまで
  リファレンスサーバーが何を強制するかを記しています。
- `spec/VERIFICATION.md` V2-3、V2-4、V2-13 は、`payload_hash`、フェイルクローズするマニフェストのハッシュ、
  マニフェストに結び付いた監査証跡、セッションの有効期限、RPR の `binding_keys` の有効性という、これらの確認を
  明記しています。`docs/API_REFERENCE.md` は、鍵の有効性のステップにバインディング鍵を列挙します。

## [2.9.0] - 2026-10-21

<a id="package-versions-1"></a>
<a id="package-versions_1"></a>

### パッケージのバージョン

- `dcp-ai`（PyPI）2.8.1 → 2.8.2: 修正のみ。
- `@dcp-ai/sdk`（npm）2.1.1 → 2.1.2: 修正のみ。
- `github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2` v2.8.1 → v2.9.0: `v2.MarshalCanonical` を追加。
- `dcp-ai`（crates.io）2.8.1 → 2.9.0: OpenTelemetry 0.32。省略可能な `otlp` 機能については互換性のない変更です
  （「変更（互換性のない変更）」を参照）。
- 変更なし: `@dcp-ai/wasm` 2.0.0、`@dcp-ai/cli` 2.0.0、インテグレーションのパッケージ。

<a id="security-2"></a>
<a id="security_2"></a>

### セキュリティ

- リファレンスの検証者（`lib/verify.js`）、`dcp verify-bundle`、検証サーバーは、JSON Schema による検証の後、
  `@dcp-ai/sdk` の `verifySignedBundleV2` に委ねて、規範的な V2 の bundle
  （`schemas/v2/signed_bundle.schema.json`）を検証するようになりました。以前は、どの SDK が作った bundle も
  「Invalid signed bundle format」として拒否され、`dcp verify-bundle` は偽造された bundle に対して
  `V2 BUNDLE STRUCTURE VALID`（終了コード 0）を出力し、サーバーは構造しか確認していませんでした。規範以前の
  エンベロープ（トップレベルの `dcp_version` / `bundle_manifest`）は拒否されます。サーバーは自らが公開する
  `VERIFIER_POLICY`（モード、受け入れるアルゴリズムと勧告で拒否されたアルゴリズム）で検証し、古典の署名者を
  飛ばす `pq_only` モードでは公開鍵の固定を拒否します。
- `dcp sign-bundle --composite` は規範的な `SignedBundleV2` を出力します。ML-DSA-65 の kid は以前、秘密鍵の
  ハッシュから導出されていました。`tools/bundle_sign.js --v2` は削除しました。
- 失効サービス: 1 件の緊急失効で、すべてのエージェントのすべての kid が失効したと報告されることはなくなり
  （`GET /v2/check/kid/:kid` は `?agent_id=` を受け取るようになりました）、不正な形式のパーセントエンコーディングは
  プロセスをクラッシュさせる代わりに 400 を返します。
<a id="changed-breaking-1"></a>
<a id="changed-breaking_1"></a>

### 変更（互換性のない変更）

- `lib/verify.js`（ルートパッケージの `main`）: `verifySignedBundle` は `async` になり、4 番目の引数
  `options`（`{ policy, mode }`）を受け取ります。結果は常に `errors` 配列を持ちます。複合 GitHub Action の
  `verify-bundle`、`bin/dcp.js`、`server/`、`tools/bundle_verify.js` を更新しました。
  `tools/bundle_verify.js` は PQ の公開鍵の引数を受け取らなくなりました。
- Rust SDK の省略可能な `otlp` 機能: OpenTelemetry 0.24 → 0.32。
  - 上流の名前の変更に合わせて、`OtlpHandles.tracer_provider` は `SdkTracerProvider` に、`OtlpHandles.tracer`
    は `SdkTracer` になりました。
  - この機能は `tokio` を取り込まなくなりました。ブリッジは SDK のバックグラウンドスレッドから、ブロッキングの
    `reqwest` クライアントでエクスポートします。
  - `tracer install:` で始まっていたエラーは `trace exporter:` になりました。

<a id="added-2"></a>
<a id="added_2"></a>

### 追加

- Go SDK: `v2.MarshalCanonical(obj)`。整数のみの規則を除いた `dcp-jcs-v1` のエンコーダーです。V1 の
  `Canonicalize` と所持証明のエンコーダーは、今ではこれを使います。

<a id="fixed-2"></a>
<a id="fixed_2"></a>

### 修正

- Go SDK: V2、所持証明、V1 の経路で、正規化が `<`、`>`、`&`、U+2028/U+2029 をエスケープしなくなり、`-0` を
  `0` として出力します（`dcp-jcs-v1` の規則 3 と 4）。
- TypeScript SDK: オブジェクトのキーを、UTF-16 のコード単位ではなく Unicode のコードポイントで並べます（規則 1）。
- Python SDK: `pqcrypto` を 1.0 未満に制限しました。1.0 のリリースで `pqcrypto.sign.ml_dsa_*` モジュールが
  削除されたため、`dcp-ai` 2.8.1 を新たにインストールすると ML-DSA-65 のプロバイダーをインポートできません。
- `tests/interop/v2/interop_vectors.json`: 負のゼロ、HTML の文字、U+2028/U+2029、制御文字のエスケープ、
  Unicode の補助面の文字を含むキーの順序についての境界ケースのベクター。
- `tools/conformance.js`: `edge_cases` のエントリーが何も確認せずに合格することはなくなり、一度も実行されない
  ドメイン分離のブロックを削除し、V2 の署名済み bundle（有効、改ざん、偽造、PQ の剥ぎ取り、鍵の固定、従来形式）を
  リファレンスの検証者で確認します。

<a id="dependencies"></a>

### 依存関係

- Dependabot の未解決のアラート 95 件をすべて解消しました（重大 11 件、高 54 件）。#22 が Dependabot の 15 件の
  PR（#5–#21）に取って代わり、#24 が grpc を更新しました。
- TypeScript SDK、`@dcp-ai/express`、`@dcp-ai/openclaw`（開発用）:
  - vitest と `@vitest/coverage-v8` 4.1.12（同時に更新）。
  - vite 7.3.7（`overrides` で固定）。
  - postcss 8.5.31、nanoid 3.3.20、source-map-js 1.2.2、esbuild 0.28.2、fast-uri 3.1.9。
  - Express の実行時のロックファイル: proxy-addr 2.0.8、qs 6.16.1、body-parser 2.3.0。
- ルートのハーネス: fast-uri 3.1.9 と、新しい依存関係 `@dcp-ai/sdk`。
- Go SDK: `golang.org/x/crypto` v0.55.0、`golang.org/x/net` v0.58.0、`google.golang.org/grpc`
  v1.83.2、`go.opentelemetry.io/otel/*` v1.46.0。
- Rust SDK: opentelemetry、opentelemetry_sdk、opentelemetry-otlp 0.32。`opentelemetry_sdk` 0.32.1 は、W3C
  Baggage の伝播における無制限のメモリー確保を修正します。
- CI:
  - express と openclaw のための新しいインテグレーションテストのジョブ。
  - Rust のジョブは `--features otlp` をビルドしてテストします。
  - Go のジョブはバージョンを `go.mod` から読みます。
  - 生成した V2 の bundle を CLI で検証します。
  - サーバーと失効のテストを実行します。

<a id="documentation-2"></a>
<a id="documentation_2"></a>

### ドキュメント

- `spec/VERIFICATION.md`:
  - V2 のチェックリストは `schemas/v2/signed_bundle.schema.json` を指すようになりました（引用されていた `*_v2` のスキーマは存在したことがありません）。
  - 存在しないバインディング `independent` を削除しました。
  - リファレンス実装の名前を記しました。
- `spec/CANONICALIZATION_PROFILE.md` §3 に、文字列のエスケープとコードポイント順のキーの並びについての行を追加しました。これは規則 1 と 3 を明確にするもので、プロファイルは変わりません。
- サーバー、オペレーター、移行、API リファレンス、CI、bundle のドキュメントは、実際の V2 の検証、実際の CLI の構文、実在する SDK の API を記述するようになりました。
  - 移行ガイドの API の表には、存在しない関数がいくつも載っていました。
  - サーバーの README は規範以前のエンベロープを示していました。
- Python SDK の README（すべての言語）は ML-KEM-768 や V2 の bundle に対応しているとは書かなくなり、CrewAI のクイックスタートは V2 のスニペットを予定の API として明示しています。
- 翻訳とプロジェクトのドキュメント:
  - Agno を含む 11 のインテグレーション。正規化プロファイルと Agno のクイックスタートへのリンク。
  - このリリースの Rust のインストールのスニペットと、Go の `@latest` の固定。
  - `SECURITY.md` のパッケージごとのサポート対象バージョンと、`ROADMAP.md` の v2.8.x と v2.9.0 のリリース。
  - `CITATION.cff` の Zenodo のコンセプト DOI。

## [2.8.1] - 2026-04-26

<a id="wired-the-canonicalization_profile-field-across-the-four-sdks"></a>

### 4 つの SDK すべてで `canonicalization_profile` フィールドを配線

`v2.8.0` は `canonicalization_profile` フィールドを
`schemas/v2/bundle_manifest.schema.json` で宣言し、
`spec/CANONICALIZATION_PROFILE.md` § 4 で説明しましたが、実際にこのフィールドを書いたり読んだりする SDK はありません
でした。型付きの `BundleManifest` 構造はこのフィールドなしで出荷され、検証者はそれを無視していました。`v2.8.1` は
この空白を端から端まで埋めます。

- **TypeScript（`@dcp-ai/sdk` 2.1.0 → 2.1.1）**: `sdks/typescript/src/types/v2.ts` の `BundleManifest`
  インターフェースに
  `canonicalization_profile?: 'dcp-jcs-v1'` を追加しました。`sdks/typescript/src/bundle/builder-v2.ts` の
  `BundleBuilderV2.build()` は、作成するすべてのマニフェストに
  `canonicalization_profile: "dcp-jcs-v1"` を出力するようになりました。
  `sdks/typescript/src/core/verify-v2.ts` の `verifyV2Bundle` は、フィールドがない場合を受け入れ（`dcp-jcs-v1` と
  みなす）、`"dcp-jcs-v1"` を明示的に受け入れ、それ以外の値を
  `"Unknown canonicalization_profile: <value>"` で拒否します。
- **Python（`dcp-ai` 2.8.0 → 2.8.1）**: `sdks/python/dcp_ai/v2/models.py` の `BundleManifest` に
  `canonicalization_profile: Literal["dcp-jcs-v1"] | None = "dcp-jcs-v1"` を追加しました。
  Pydantic が解析時に未知の値の拒否を強制し、フィールドがない場合は既定値が使われます。検証はモデルの中に
  あるため、検証者を別に変更する必要はありません。
- **Go（`sdks/go/v2.8.0` → `v2.8.1`）**: `sdks/go/dcp/v2/types.go` の `BundleManifest` 構造体に、
  `json:"canonicalization_profile,omitempty"` を付けた `CanonicalizationProfile string` を追加しました。
  `sdks/go/dcp/v2/bundle_builder.go` の `BuildBundleV2` は、作成するすべてのマニフェストでこれを
  `"dcp-jcs-v1"` に設定します。`sdks/go/dcp/v2/verify_bundle.go` の `VerifySignedBundleV2` は、マニフェストが
  `"dcp-jcs-v1"` 以外の `canonicalization_profile` の値を持つ bundle を拒否するようになりました。
- **Rust（crates.io の `dcp-ai` 2.8.0 → 2.8.1）**:
  `sdks/rust/src/v2/types.rs` の `BundleManifest` に、
  `#[serde(skip_serializing_if = "Option::is_none")]` を付けた
  `pub canonicalization_profile: Option<String>` を追加しました。`sdks/rust/src/lib.rs` の `wasm_build_bundle`
  は、出力するマニフェストに `"canonicalization_profile":
  "dcp-jcs-v1"` を設定します。

<a id="spec--profile-document"></a>
<a id="spec-profile-document"></a>

### 仕様とプロファイルの文書

- `spec/DCP-AI-v2.0.md` § 9（bundle マニフェスト）は、マニフェストの他のフィールドと並べて
  `canonicalization_profile` を列挙するようになり、フィールドがない場合は `"dcp-jcs-v1"` と同等とみなさなければ
  ならない（MUST）というインラインの注記を付けました。
- `spec/CANONICALIZATION_PROFILE.md` § 2: 規則 6（undefined / null の扱い）を、TypeScript、Python、Go、Rust の
  ホストの値が、オブジェクトの位置と配列の位置の両方で JSON のワイヤーフォーマットにどう対応するかを明示的に
  列挙する、言語横断の表として書き直しました。
- `spec/CANONICALIZATION_PROFILE.md` § 2: 新しい規則 9 は、Unicode の正規化（NFC、NFD、NFKC、NFKD）を明示的に
  範囲外とします。正規化処理は、ホストのパーサーが渡したとおりに文字列をバイト単位で出力し、将来のプロファイル
  （`dcp-jcs-v2` 以降）は正規化の形式を固定してもかまいません（MAY）。アプリケーション層での正規化の慣例的な選択
  （NFC）として RFC 8259 § 8.1 を参照しています。
- `spec/CANONICALIZATION_PROFILE.md` の規則 9 は、`NaN` / `±Infinity` の相互運用性のフィクスチャを提供しない理由も
  定めています。これらの値は RFC 8259 のワイヤーフォーマットの一部ではないため、ほとんどのパーサーは正規化処理に
  届く前にそれらを拒否します。拒否は、共有のフィクスチャではなく、SDK ごとのユニットテストで確認します。

<a id="behavioural-compatibility"></a>

### 動作の互換性

新しいフィールドは**追加的で、シリアライズにおいて省略可能**です。

- `v2.8.1` が作成した bundle は、マニフェストに `canonicalization_profile:
  "dcp-jcs-v1"` を持ちます。このフィールドを知らない古い検証者は、それを未知のプロパティとして扱いますが、
  JSON Schema がこのフィールドを `additionalProperties` と両立するものとして宣言している（`properties` の中に
  あり、`optional` である）ため、問題ありません。
- `v2.8.0` 以前が作成した bundle には `canonicalization_profile` フィールドがありません。`v2.8.1` の検証者は
  それを受け入れます。`spec/CANONICALIZATION_PROFILE.md` § 4 によれば、フィールドがない場合は `"dcp-jcs-v1"` と
  同等とみなさなければなりません（MUST）。
- 未知の値（たとえば `"dcp-jcs-v2"`）の `canonicalization_profile` を持つ bundle は、`v2.8.1` のすべての SDK が
  拒否します。これは将来のプロファイルに向けた前方互換性のための仕掛けです。新しいプロファイルに更新されていない
  検証者は、検証できないマニフェストを黙って受け入れるのではなく、それを拒否しなければなりません（MUST）。

bundle レベルの署名は `canonical(manifest)` を対象とするため、このフィールドを追加すると、新たに作成した bundle の
マニフェストのハッシュは、`v2.8.0` のもとで作成した場合とは変わります。`v2.8.0` 以前で作成した bundle と、その
保存済みの署名は、`v2.8.1` の検証者のもとでも引き続き有効です。

<a id="versions-bumped"></a>

### 更新したバージョン

- `dcp-ai`（PyPI）2.8.0 → 2.8.1
- `dcp-ai`（crates.io）2.8.0 → 2.8.1
- `github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2` v2.8.0 → v2.8.1
- `@dcp-ai/sdk`（npm）2.1.0 → 2.1.1: 2.1.0 以来の最初の TypeScript のコード変更
  （2.8.0 のリリースは docstring の編集のみでした）

## [2.8.0] - 2026-04-26

<a id="added--canonicalization-profile-dcp-jcs-v1"></a>
<a id="added-canonicalization-profile-dcp-jcs-v1"></a>

### 追加 — 正規化プロファイル `dcp-jcs-v1`

別のプロトコルとの公開の比較によって、4 つの SDK の JSON の正規化に 3 つの実際の非対称性があることが明らかに
なりました。`1.0`/`1.00` は Python と Rust では拒否され、TypeScript と Go では受け入れられていました。
`1e2` は Rust だけが拒否していました。`undefined` には仕様上の正式な扱いがありませんでした。
`spec/DCP-AI-v2.0.md` § 15 の「RFC 8785 + 整数のみ」という要約は、その範囲では正しかったものの、JCS が実装に
委ねている場合を固定していませんでした。このリリースはそれらをすべて解消します。

- **新しい規範的な文書**: [`spec/CANONICALIZATION_PROFILE.md`](../../spec/CANONICALIZATION_PROFILE.md)
  は、番号付きの 8 つの規則、22 の入力を扱う境界ケースの受け入れ表、TypeScript だけの非対称性（オブジェクトでは
  省略し、配列では `null` としてシリアライズ）を文書化した undefined の扱いの取り決め、将来のプロファイルの
  ためのバージョン管理の方針によって、プロファイル `dcp-jcs-v1` を形式化します。
- **bundle マニフェストのフィールド**: `canonicalization_profile: "dcp-jcs-v1"` を
  `schemas/v2/bundle_manifest.schema.json` に省略可能なフィールドとして追加しました。このフィールドのない
  bundle を受け取った検証者は `dcp-jcs-v1` とみなさなければなりません（MUST）。将来のプロファイルでは、この
  フィールドは必須になります。
- **Python（`dcp-ai` 2.7.1 → 2.8.0）**: `assert_no_floats` は、値が有限の整数である浮動小数点数（`1.0`、`1e2`、
  `1.00`）を受け入れるようになりました。それらは `json.dumps` の前に整数の形に正規化されます。整数でない浮動
  小数点数（`0.1`）、`NaN`、無限大は引き続き拒否されます。
- **Rust（`dcp-ai` 2.7.0 → 2.8.0）**: `assert_no_floats` は、`fract()` がゼロである `Number(f64)` を受け入れる
  ようになりました。`canonical_recurse` の新しいヘルパー `format_number` は、整数値の浮動小数点数を小数点も指数も
  なしで出力し、他の SDK とバイト単位で一致させます。
- **Go（`sdks/go/v2.7.0` → `v2.8.0`）**: 動作はすでにそろっていました（`v != math.Trunc(v)` の確認）。
  バージョンの更新のみです。
- **TypeScript（`@dcp-ai/sdk` は 2.1.0 のまま）**: 動作はすでにそろっていました。
  `sdks/typescript/src/core/canonicalize.ts` の docstring で、undefined と null の非対称性を形式化しました。

<a id="added--interop-edge-case-fixtures"></a>
<a id="added-interop-edge-case-fixtures"></a>

### 追加 — 境界ケースの相互運用性フィクスチャ

`tests/interop/v2/interop_vectors.json` に `canonicalization.edge_cases` を追加しました。14 個のベクターで、null
の保持（キー付き、配列内）、整数値の浮動小数点数、末尾のゼロ、指数表記、小数の拒否、有限でない値の拒否、
コードポイントによるキーの並べ替え（`é` を含む）、入れ子の null、空のコンテナー、深く入れ子になったオブジェクト、
null を含む配列を扱います。各 SDK の相互運用性テストは同じブロックを読み込み、すべてのベクターについてバイト単位で
同一の出力（または一致するエラー）を確認します。CI はすべての PR で 4 つを並行して実行し、相違があればリリースを
止めます。

<a id="versions-bumped-1"></a>
<a id="versions-bumped_1"></a>

### 更新したバージョン

- `dcp-ai`（PyPI）2.7.1 → 2.8.0
- `dcp-ai`（crates.io）2.7.0 → 2.8.0
- `github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2` → v2.8.0
- `@dcp-ai/sdk`（npm）は 2.1.0 のまま: TypeScript はすでにこのプロファイルを実装しており、このリリースでは
  docstring による形式化だけを追加します。

<a id="behavioural-compatibility-1"></a>
<a id="behavioural-compatibility_1"></a>

### 動作の互換性

以前のリリースで作成した bundle は引き続き有効です。以前 `1.0`/`1.00`/`1e2` を拒否していた SDK にとって、この
変更は**追加的**です。以前は `TypeError`/`Err` を投げていた入力が成功するようになり、他の SDK がすでに作成していた
のと同じ正規の出力を作ります。以前に正規化に成功していた入力が、2.8.0 で異なる形に正規化されることはありません。

<a id="271---2026-04-23-python-only"></a>
<a id="271-2026-04-23-python-only"></a>

## [2.7.1] - 2026-04-23（Python のみ）

<a id="fixed-3"></a>
<a id="fixed_3"></a>

### 修正

- `dcp-ai`（PyPI）2.7.0 には、必須の依存関係として `cryptography` が欠けていました。このパッケージは、2.5.0 で
  導入された DCP-04 の A2A セッション層が AES-256-GCM の暗号化のために必要とします。`pip install dcp-ai==2.7.0`
  による新規のインストールでは `cryptography` が入らず、クリーンな環境で A2A セッションの 3 つのテスト
  （`test_encrypt_decrypt_round_trip`、`test_tamper_ciphertext_rejected`、`test_session_id_mismatch`）が失敗して
  いました。2.7.1 は wheel の必須の依存関係に `cryptography>=41.0` を追加します。

Rust（crates.io の `dcp-ai`）と Go（`sdks/go/v2`）は影響を受けず、2.7.0 のままです。Python の `cryptography`
パッケージが関係するのは Python の wheel だけです。

## [2.7.0] - 2026-04-23

<a id="added--canonical-error-codes--wire-format-detection-in-py--go--rs"></a>
<a id="added-canonical-error-codes-wire-format-detection-in-py-go-rs"></a>

### 追加 — PY / GO / RS における正規のエラーコードとワイヤーフォーマットの判定

`DcpErrorCode` 列挙型と、それに付随する `DcpError` / `DcpProtocolError` の仕組みを、TS から Python、Rust、Go に
移植し、さらに、入ってくるバイト列を先頭のバイトに基づいて "json" または "cbor" に振り分ける軽量なヘルパー
`detect_wire_format` を移植しました。

**すべての SDK が同じ 38 個の正規のエラーコードで一致するようになりました。** 対象は、スキーマのエラー
（E001-E099）、署名のエラー（E100-E199）、ハッシュとチェーンのエラー（E200-E299）、アイデンティティのエラー
（E300-E399）、ポリシーのエラー（E400-E499）、セッションのエラー（E500-E599）、A2A のエラー（E600-E699）、
レート制限（E700-E799）、内部エラー（E900-E999）です。各コードは正規のメッセージと `retryable` フラグを持つため、
クライアントはポリシーに合った再試行のロジックを SDK 間で一貫して実装できます。

**Python（`dcp-ai` 2.6.0 -> 2.7.0）**: 新しいモジュール `dcp_ai.v2.error_codes`。`DcpErrorCode`（str-enum）、
`DcpError` データクラス、`DcpProtocolError` 例外、`create_dcp_error`、`is_dcp_error`、`detect_wire_format`、
`ERROR_DESCRIPTIONS` の対応表を含みます。

**Rust（`dcp-ai` 2.6.0 -> 2.7.0）**: `dcp_ai::v2::error_codes`。`DcpErrorCode` 列挙型（`Display` → 安定した
識別子 `DCP-E###`）、`DcpError` 構造体、`create_dcp_error`、`detect_wire_format` を含みます。

**Go（`sdks/go/v2.6.0 -> v2.7.0`）**: 37 個の `Err*` 定数を持つ型付き文字列 `v2.DcpErrorCode`、`error`
インターフェースを実装する `v2.DcpError` 構造体、`CreateDcpError`、`IsDcpError`、`DetectWireFormat`。

<a id="cbor-encoderdecoder-scope-decision"></a>

### CBOR エンコーダー/デコーダーの範囲についての決定

完全な CBOR エンコーダー/デコーダーは、2.x では引き続き TypeScript だけのものです。決定的な RFC 8949 の実装を
さらに 3 つの SDK に移植するのは、独自のマイルストーンに値する大きなプロジェクトです。`detect_wire_format` は、
CBOR のペイロードを既存のエコシステムのライブラリ（たとえば Python の `cbor2`、Go の
`github.com/fxamacker/cbor/v2`、Rust の `ciborium`）に振り分けるために、今すべての SDK が必要とする唯一の
ヘルパーです。専用の v3.x のリリースで正規の移植を追加します。

<a id="test-counts"></a>

### テストの件数

- Python: 231/231 合格（変更なし、インポートの範囲を確認）
- Rust: 152/152 合格（新規 +5）
- Go: 115/115 合格（新規 +8）

<a id="versions-bumped-2"></a>
<a id="versions-bumped_2"></a>

### 更新したバージョン

- `dcp-ai`（PyPI）2.6.0 -> 2.7.0
- `dcp-ai`（crates.io）2.6.0 -> 2.7.0
- `github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2` -> v2.7.0

## [2.6.0] - 2026-04-23

<a id="added--blinded-rpr-multi-party-auth-advisory-helpers-in-rust--go"></a>
<a id="added-blinded-rpr-multi-party-auth-advisory-helpers-in-rust-go"></a>

### 追加 — Rust と Go におけるブラインド化された RPR、マルチパーティの認可、勧告のヘルパー

Python だけにあった 3 つの機能を Rust と Go に移植し、比較で指摘された、Python が TS 以外の他の SDK より先行して
いた差を埋めます。

- **ブラインド化された RPR（Gap #2）**: `compute_pii_hash`、`blind_rpr`、
  `verify_blinded_rpr`、`is_blinded_rpr`。
- **マルチパーティの認可（Gap #5）**: `verify_multi_party_authorization`
  + 4 つの既定の操作ポリシー（`revoke_agent`、`rotate_org_key`、`change_jurisdiction`、
  `modify_recovery_config`）を持つ `MultiPartyPolicy`。
- **アルゴリズム勧告のヘルパー（Gap #4）**: `check_advisory`、
  `evaluate_advisories`、`apply_advisories_to_policy`、
  `build_algorithm_advisory`。

3 つのモジュールはすべて Python の意味に合わせています。個人情報の SHA-256 コミットメント、M-of-N の構造的な
検証（暗号学的な検証はゲートウェイで行う）、猶予期間の扱いを伴うアクション（`revoke` / `deprecate` / `warn`）に
よる振り分けです。

Python（`dcp-ai` 2.5.0 -> 2.6.0）: コードの変更はなく、SDK 一式をそろえるためのバージョンの更新のみです。

<a id="test-counts-1"></a>
<a id="test-counts_1"></a>

### テストの件数

- Rust: 147/147（新規 +14）
- Go: 106/106（新規 +12）
- Python: 231/231（変更なし）

## [2.5.0] - 2026-04-23

<a id="added--dcp-04-agent-to-agent-protocol-parity"></a>
<a id="added-dcp-04-agent-to-agent-protocol-parity"></a>

### 追加 — DCP-04 エージェント間プロトコルの同等性

DCP-04（エージェント間通信）の骨組みを残りの SDK に移植します。

**Python（`dcp-ai` 2.4.0 -> 2.5.0）**: 対称鍵のセッション層（`cryptography` パッケージによる AES-256-GCM）を
含め、TS と完全に同等です。

- 発見: `create_agent_directory`、`find_agent_by_capability`、
  `find_agent_by_id`、`validate_directory_entry`。
- ハンドシェイク: `generate_nonce`、`create_hello`、`create_welcome`、
  `derive_session_id`、`create_close_message`。
- セッション: `A2ASession`、`create_session`、`encrypt_message`、
  `decrypt_message`、`needs_rekeying`、`generate_resume_proof`、
  `verify_resume_proof`、`derive_rekeyed_session_key`。

**Go（`sdks/go/v2.4.0 -> v2.5.0`）**: AES-256-GCM に Go の標準ライブラリの `crypto/aes` + `crypto/cipher` を
使い（新しい依存関係なし）、TS と完全に同等です。

**Rust（`dcp-ai` 2.4.0 -> 2.5.0）**: 発見とハンドシェイクの骨組み。AES-256-GCM のセッション層は後続のリリースで
予定しています。Rust の利用者は、ディレクトリと HELLO/WELCOME のメッセージを作り、セッション ID を導出することは
できます。

テストの件数: Python 231/231、Rust 133/133、Go 94/94。

## [2.4.0] - 2026-04-23

<a id="added--production-hardening-primitives-in-python-rust-go"></a>
<a id="added-production-hardening-primitives-in-python-rust-go"></a>

### 追加 — Python、Rust、Go における本番運用向けの強化プリミティブ

TS のコアから、プロトコルにとって重要な 4 つの強化プリミティブを移植します。

- **セッション nonce** のヘルパー: `generate_session_nonce`、`is_valid_session_nonce`、
  `verify_session_binding`、`generate_session_expiry`、`is_session_expired`。
- **適応型のセキュリティ階層**: `compute_security_tier`、`max_tier`、
  `tier_to_verification_mode`、`tier_to_checkpoint_interval`（Go にはすでに
  `ComputeSecurityTier` があり、v2.4 では 3 つのヘルパー関数を追加）。
- **緊急失効**（Gap #13）: `generate_emergency_revocation_token`、
  `verify_emergency_revocation_secret`、`build_emergency_revocation`。
- **遅延型の PQ チェックポイント**: `audit_events_merkle_root`、`create_pq_checkpoint`、
  および階層に応じた間隔の選択と自動フラッシュの動作を持つ `PQCheckpointManager` クラス。

4 つのモジュールはすべて TS の意味と完全に一致しています。緊急失効のための定数時間での秘密の検証、階層に応じた
チェックポイントの間隔、セッション nonce の検証用の正規表現、`DCP-AI.v2.AuditEvent` のドメイン分離コンテキスト
のもとで署名されたチェックポイントのペイロードです。

<a id="whats-not-in-v24"></a>

### v2.4 に含まれないもの

意図的に範囲外としたもの（需要があれば後続のリリースで提供します）:

- Shamir の秘密分散（Gap #1）: 慎重な暗号のレビューが必要。TS のみ。
- 検証キャッシュ: アプリケーションの関心事であり、プロトコルの関心事ではない。
- レート制限 / サーキットブレーカー / 再試行: 既存のエコシステムのライブラリに委ねるのがよい、アプリケーション
  レベルのパターン。

<a id="test-counts-2"></a>
<a id="test-counts_2"></a>

### テストの件数

- Python: 214/214 合格（新規 +24）
- Rust: 126/126 合格（新規 +10）
- Go: 81/81 合格（新規 +9）

<a id="versions-bumped-3"></a>
<a id="versions-bumped_3"></a>

### 更新したバージョン

- `dcp-ai`（PyPI）2.3.0 -> 2.4.0
- `dcp-ai`（crates.io）2.3.0 -> 2.4.0
- `github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2` -> v2.4.0

## [2.3.0] - 2026-04-23

<a id="added--dispute--rights--delegation-parity-across-sdks"></a>
<a id="added-dispute-rights-delegation-parity-across-sdks"></a>

### 追加 — SDK 間での紛争、権利、委任の同等性

Python、Rust、Go は、TypeScript の機能群に合わせて、DCP-07（紛争の解決 + 仲裁）、DCP-08（権利と義務）、DCP-09
（委任、認識しきい値、プリンシパルミラー）の動作を実装するようになりました。

**新しい関数群（PY/RS/GO で意味が同一で、TS に一致）:**

DCP-07 の紛争の解決:

- `create_dispute` · `escalate_dispute` · `resolve_dispute` · `create_objection`
- 仲裁: `create_arbitration_panel` · `submit_resolution` ·
  `build_jurisprudence_bundle` · `lookup_precedent`

DCP-08 の権利と義務:

- `declare_rights` · `record_obligation` · `report_violation` ·
  `check_rights_compliance`

DCP-09 の委任と代理:

- 委任: `create_delegation_mandate` · `verify_mandate_validity` ·
  `revoke_delegation` · `generate_interaction_record`
- 認識しきい値: `evaluate_significance` · `should_notify_human` ·
  `create_awareness_threshold` · `create_advisory_declaration`
- プリンシパルミラー: `generate_mirror`

新しいファクトリーはすべて、`DCP-AI.v2.Dispute`、`DCP-AI.v2.Rights`、`DCP-AI.v2.Delegation`、
`DCP-AI.v2.Awareness` のドメイン分離コンテキストのもとで、既存の複合署名の経路を使います。委任マンデートの
成果物は、TS のワイヤーフォーマットに合わせて、人間のプリンシパルの署名を `human_composite_sig` フィールドに
持ちます。

<a id="test-counts-3"></a>
<a id="test-counts_3"></a>

### テストの件数

- Python: 190/190 合格（新規 +21）
- Rust: 116/116 合格（新規 +12）
- Go: 72/72 合格（外側の `dcp_test` パッケージで新規 +12）
- TypeScript: 460/460 合格（変更なし）

<a id="versions-bumped-4"></a>
<a id="versions-bumped_4"></a>

### 更新したバージョン

- `dcp-ai`（PyPI）2.2.0 -> 2.3.0
- `dcp-ai`（crates.io）2.2.0 -> 2.3.0
- `github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2` -> v2.3.0
- `@dcp-ai/sdk`（npm）は 2.1.0 のまま

## [2.2.0] - 2026-04-23

<a id="added--lifecycle--succession-parity-across-sdks"></a>
<a id="added-lifecycle-succession-parity-across-sdks"></a>

### 追加 — SDK 間でのライフサイクルと承継の同等性

Python、Rust、Go の SDK は、DCP-05（エージェントのライフサイクル）と DCP-06（デジタル承継）の動作を実装するように
なりました。TypeScript は 2.0.x ですでにこれらを提供していました。2.2.0 のリリースは、SDK 間の比較で特定された
最初の動作の同等性の差を埋めます。

**新しい関数（Python/Rust/Go で意味が同一で、TS に一致）:**

DCP-05 エージェントのライフサイクル:

- `validate_state_transition` / `ValidateStateTransition`
- `compute_vitality_score` / `ComputeVitalityScore`
- `create_commissioning_certificate` / `CreateCommissioningCertificate`
- `create_vitality_report` / `CreateVitalityReport`
- `hash_vitality_report` / `HashVitalityReport`
- `create_decommissioning_record` / `CreateDecommissioningRecord`

DCP-06 デジタル承継:

- `create_digital_testament` / `CreateDigitalTestament`
- `update_digital_testament` / `UpdateDigitalTestament`
- `classify_memory` / `ClassifyMemory`
- `create_memory_transfer_manifest` / `CreateMemoryTransferManifest`
- `execute_succession` / `ExecuteSuccession`

新しいファクトリーはすべて、`DCP-AI.v2.Lifecycle` と `DCP-AI.v2.Succession` のドメイン分離コンテキストのもとで
既存の複合署名の経路を使うため、どの SDK が作った成果物もワイヤー上で互換性があり、相互に検証できます。

<a id="test-counts-after-this-release"></a>

### このリリース後のテストの件数

- Python: 169/169 合格（新規 +24）
- Rust: 104/104 合格（新規 +10）
- Go: 60/60 合格（外側の `dcp` パッケージで新規 +13、v2 パッケージは変更なし）
- TypeScript: 460/460 合格（変更なし）

<a id="known-protocol-level-note"></a>

### プロトコルレベルの既知の注記

DCP v2.0 の正規化は、SDK 間の決定性のために浮動小数点数を禁じていますが、バイタリティレポートのスキーマは指標ごとの
値を `number`（0.0..1.0）として表しています。4 つの SDK すべてのファクトリーは API の境界では指標を受け付けるように
なりましたが、署名者はワイヤー上では整数の表現を必要とします。このことは各 SDK のテストに記されています。将来の
リリースでは、この差を完全になくすために、スキーマを整数（またはベーシスポイント）に厳格化する可能性があります。

<a id="versions-bumped-5"></a>
<a id="versions-bumped_5"></a>

### 更新したバージョン

- `dcp-ai`（PyPI）2.1.0 -> 2.2.0
- `dcp-ai`（crates.io）2.1.0 -> 2.2.0
- `github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2` -> v2.2.0
- `@dcp-ai/sdk`（npm）は 2.1.0 のまま（TS はすでにこれらの関数を持っていました）

<a id="210---2026-04-22"></a>

## [2.1.0] - 2026-04-22

<a id="added-3"></a>
<a id="added_3"></a>

### 追加

**4 つのコア SDK すべてに OpenTelemetry（OTLP）エクスポーターを追加**: TypeScript、Python、**Rust、Go**。採用者は、手作りのブリッジなしで、DCP の可観測性を OTel 互換の任意のバックエンド（Grafana、Jaeger、Honeycomb、Datadog、New Relic、セルフホストの Collector）に送れるようになりました。DCP の暗号処理を行うすべての SDK が、同じメトリクス名、カウンター、スパンの形を報告します。

- **Rust（`dcp-ai` 2.0.0 → 2.1.0）**
    - スレッドセーフな `DcpTelemetry` シングルトン、記録用のメソッド、スパンのライフサイクル、`on_event` のリスナーバス、p50/p95/p99 を持つ `MetricsSummary` を備えた新しいモジュール `dcp_ai::observability`。
    - 省略可能な Cargo の機能 `otlp`（`cargo add dcp-ai --features otlp`）は、`opentelemetry`、`opentelemetry_sdk`、`opentelemetry-otlp`、`tokio` を取り込みます。この機能がない場合、`ExporterType::Otlp` を要求するとパニックせずに明確なエラーイベントを出します。
    - 計測したホットパス: `crypto::sign_object` と `crypto::verify_object` は、有効なときにレイテンシーとエラーのテレメトリーを出します。無効なとき（既定）はオーバーヘッドがありません。
    - 既定で無効な動作、パーセンタイル、スパンのライフサイクル、階層の分布、キャッシュヒット率、リスナーのパニックの隔離を扱う 10 個のユニットテスト。

- **Go（`sdks/go/v2.0.0 → v2.1.0`）**
    - ミューテックスで保護された `Telemetry` 型、`Default()` シングルトン、記録用のメソッド、パニックから回復するサブスクライバー、他の SDK と一致するパーセンタイルの計算を備えた新しいパッケージ `github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2/dcp/observability`。
    - OTLP のブリッジはビルドタグ `otlp`（`go build -tags otlp`）で有効になります。タグがない場合、`ExporterOTLP` を要求するとリスナーバスを通じて明確な `otlp_init` のエラーイベントを出します。`go.opentelemetry.io/otel` の依存関係は `go.mod` に記載されていますが、既定のビルドでは実行時に必要ありません。
    - 計測したホットパス: `dcp.SignObject` と `dcp.VerifyObject` は、有効なときにレイテンシーとエラーのテレメトリーを出します。無効なとき（既定）はオーバーヘッドがありません。
    - 可観測性のパッケージの 10 個のユニットテストと、有効と無効の経路を扱う `dcp.SignObject` に対する 2 個のインテグレーションテスト。

- **TypeScript（`@dcp-ai/sdk` 2.0.0 → 2.1.0）**
    - `dcpTelemetry.init({ exporterType: 'otlp' })` が実際に動作するようになりました（設定のフィールドは 2.0.x で宣言されていましたが、配線されていませんでした）。
    - OTel の SDK は**遅延して**インポートされるため、既定のインストールは変わりません。`@opentelemetry/*` パッケージは省略可能な peer 依存関係として宣言されています。ない場合、`init()` はリスナーバスを通じて明確なエラーイベントを出し、アプリケーションは動作を続けます。
    - 保留中のエクスポートを送り出すための新しい `dcpTelemetry.shutdown()`。
    - エンドポイントの解決: 設定の `otlpEndpoint` → 環境変数 `OTEL_EXPORTER_OTLP_ENDPOINT` → `http://localhost:4318`。
    - リソース属性 `service.name` + `service.version` を自動的に設定します。
    - メトリクスの対応: DCP の記録はヒストグラム（`dcp.sign.latency_ms`、`dcp.verify.latency_ms`、`dcp.kem.latency_ms`、`dcp.checkpoint.latency_ms`、`dcp.bundle_verify.latency_ms`）とカウンター（`dcp.signatures.created`、`dcp.signatures.verified`、`dcp.bundles.verified`、`dcp.a2a.sessions`、`dcp.errors`）に対応します。
    - vitest の新しいケースが 2 件。460/460 のテストに合格。

- **Python（`dcp-ai` 2.0.2 → 2.1.0）**
    - TypeScript 版と同じ API を持つ `dcp_telemetry` シングルトンを提供する新しいモジュール `dcp_ai.observability`。スパン、メトリクスの記録（`record_sign_latency`、`record_verify_latency`、`record_kem_latency`、`record_checkpoint_latency`、`record_bundle_verify`、`record_cache_hit/miss`、`record_a2a_*`、`record_error`）、`on_event` のリスナーバス、p50/p95/p99 を持つ `get_metrics_summary` を備えます。
    - エクスポーターのモード: `none`（既定）/ `console` / `otlp`。
    - 新しいインストールの extra: `pip install 'dcp-ai[otlp]'` は `opentelemetry-sdk` + `opentelemetry-exporter-otlp-proto-http` を取り込みます。extra がない場合、`init(exporter_type="otlp")` はクラッシュせずに明確なインストールの案内を表示します。
    - 計測したホットパス: `sign_object` と `verify_object` は、有効なときにレイテンシーとエラーのテレメトリーを出すようになりました。無効なとき（既定）はオーバーヘッドがありません。
    - 公開のエクスポート: `from dcp_ai import dcp_telemetry` が使えます。
    - pytest の新しいケースが 15 件。145/145 のテストに合格。

<a id="documentation-3"></a>
<a id="documentation_3"></a>

### ドキュメント

- コピーして使える 3 つのバックエンドのレシピ（Docker によるローカルの Jaeger、Grafana Cloud の OTLP エンドポイント、Honeycomb）を含む新しい `docs/OBSERVABILITY.md`。

<a id="backward-compatibility"></a>

### 後方互換性

- 4 つの SDK すべてで完全に後方互換です。既定値は変わりません。テレメトリーは無効の状態で出荷され、記録は何もしません。可観測性を望まない採用者はコードを変更する必要がありません。
- semver を同期: `@dcp-ai/sdk`（npm）、`dcp-ai`（PyPI）、`dcp-ai`（crates.io）、`github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2` はすべて 2.1.0 になります。その他の公開可能なパッケージ（CLI、WASM、インテグレーション、create-* のひな形）は現在のバージョンのままです。
- WASM SDK の可観測性は将来のマイナーリリースに延期します。ブラウザーのテレメトリーには異なる転送の要件があります。

<a id="template-packages---2026-04-21"></a>
<a id="template-packages-2026-04-21"></a>

## テンプレートのパッケージ - 2026-04-21

4 つの `npm create @dcp-ai/*` ひな形を初めて公開しました。すべて `v2.0.0` です。

- `@dcp-ai/create-langchain`
- `@dcp-ai/create-crewai`
- `@dcp-ai/create-openai`
- `@dcp-ai/create-express`

使い方: `npm create @dcp-ai/langchain my-app`（または 4 つのいずれか）。各ひな形は、リポジトリの既存の `templates/<name>/` と同じ内容の自己完結したスターターテンプレートと、実行時の依存関係のない 35 行の小さな `bin.js` を含みます。

<a id="infrastructure"></a>

## インフラストラクチャー

- **JSON-LD コンテキスト**を [`https://dcp-ai.org/credentials/v2`](https://dcp-ai.org/credentials/v2) で提供するようになりました（Content-Type `application/ld+json`、CORS `*`、24 h のキャッシュ）。`@dcp-ai/w3c-did` がこれを必要とし、発行されるすべての Verifiable Credential/Presentation を厳格な JSON-LD プロセッサー（Veramo、SpruceID、Trinsic）が参照解決できるようにします。
- 4 つの SDK（TypeScript、Python、Go、Rust）の **Codecov のカバレッジレポート**を、SDK ごとのフラグ付きで集約しました。README にバッジを掲載しています。
- **公開のワークフローを強化**: すべてのジョブ（npm / PyPI / crates.io）が先にレジストリを確認し、マニフェストのバージョンがすでに公開済みであれば、スキップの通知とともに成功で終了します。日常のリリースでジョブが赤くなることはなくなりました。

## Go SDK v2.0.0 - 2026-04-19

`go get` でインストールできる Go SDK の最初のリリースです。以前のモジュールパス（`github.com/dcp-ai/dcp-ai-go`）は存在しないリポジトリを指していたため、外部の利用者はインストールできませんでした。モジュールは今ではこのモノレポ内のサブディレクトリのモジュールとして置かれています。

- **新しいモジュールパス**: `github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2`（メジャーバージョン ≥ 2 では Go が `/v2` の接尾辞を要求する）
- **タグの形式**: `sdks/go/v2.0.0`（マルチモジュールのリポジトリについて Go のモジュールプロキシが要求するとおり、サブディレクトリの接頭辞付き）
- **インストール**: `go get github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2@v2.0.0`

コードは変わりません。書き直したのはモジュールパスと内部のインポートだけです。すべてのテストに引き続き合格します。

## [2.0.2] - 2026-04-18

### Python SDK

- **修正**: `dcp_ai.__version__` は、固定の文字列ではなく `importlib.metadata` を通じて、インストールされたバージョンを動的に反映するようになりました。2.0.1 では、wheel が `2.0.1` であるにもかかわらず、この属性は `"1.0.0"` を報告していました。

<a id="ci--publish-workflows"></a>
<a id="ci-publish-workflows"></a>

### CI / 公開のワークフロー

- すべての公開のジョブ（`publish.yml`、`publish-pypi.yml`、`publish-integrations.yml`）は、マニフェストのバージョンがすでにレジストリにあるかを先に確認し、あればスキップの通知とともに成功で終了するようになりました。以前は、リリースで起動された実行がすでに公開済みのバージョンを再び公開しようとし、Actions タブに 4 つの赤いジョブを残していました。日常のリリースで見た目だけの赤い亡霊が出ることはなくなりました。
- README のインテグレーションの表にあった 2 つの古いパッケージ名を修正しました: `@dcp-ai/a2a` → `@dcp-ai/google-a2a`、`@dcp-ai/mcp` → `@dcp-ai/anthropic-mcp`。
- インテグレーションの表の各行に、npm / PyPI のバージョンを示すライブのバッジを追加しました。

## [2.0.1] - 2026-04-18

### Python SDK

フレームワークとのブリッジをパッケージの中に同梱するようになりました。2.0.1 より前は、それらはリポジトリの
`integrations/<name>/` にあり、pytest の小細工を通じてしか読み込めませんでした。`pip install dcp-ai[fastapi]` を
実行した人は、上流の `fastapi` ライブラリは得られても、`dcp_ai.fastapi` のミドルウェアは得られませんでした。
2.0.1 はこれを修正します。4 つのモジュールは今では `dcp_ai/` の下にあり、公開される wheel に含まれます。

- **追加**: `dcp_ai.fastapi`（ミドルウェア、依存性注入、V2 の構造の確認）
- **追加**: `dcp_ai.langchain`（エージェントのラッパー、コールバック、リスクのスコア付け）
- **追加**: `dcp_ai.openai`（クライアント、ツールのスキーマ、監査証跡のビルダー）
- **追加**: `dcp_ai.crewai`（クルーのエージェント、結合した監査証跡、セッションの一貫性の確認）
- **削除**: `tests/conftest.py` の動的なモジュールローダー（不要になったため）

<a id="installation"></a>

### インストール

```bash
pip install dcp-ai[fastapi]     # brings fastapi + uvicorn
pip install dcp-ai[langchain]   # brings langchain + langchain-core
pip install dcp-ai[openai]      # brings openai
pip install dcp-ai[crewai]      # brings crewai
```

<a id="backward-compatibility-1"></a>
<a id="backward-compatibility_1"></a>

### 後方互換性

2.0.0 のインポートと完全に互換性があります。新しいモジュールは API を追加するだけで、既存の
`from dcp_ai import ...` の呼び出しには影響しません。

## [npm integrations] - 2026-04-18

6 つのフレームワークとのブリッジを、独立した npm パッケージとして初めて公開しました。すべて `v2.0.0` です。

- `@dcp-ai/anthropic-mcp` — Anthropic MCP とのブリッジ
- `@dcp-ai/autogen` — Microsoft AutoGen とのブリッジ
- `@dcp-ai/google-a2a` — Google Agent-to-Agent とのブリッジ
- `@dcp-ai/w3c-did` — W3C DID/VC とのブリッジ
- `@dcp-ai/express` — Express のミドルウェア
- `@dcp-ai/openclaw` — OpenClaw のプラグイン

`@dcp-ai/express` と `@dcp-ai/openclaw` は `@dcp-ai/sdk ^2.0.0` に依存します。

## [2.0.0] - 2026-04-18

最初の公開パッケージのリリースです。npm（`@dcp-ai/sdk`、`@dcp-ai/cli`、`@dcp-ai/wasm`）、PyPI（`dcp-ai`）、crates.io（`dcp-ai`）に同時に公開しました。

<a id="added-4"></a>
<a id="added_4"></a>

### 追加

**プロトコルスタック（DCP-01 から DCP-09）**

- **DCP-01** アイデンティティと人間とのバインディング — エージェントのアイデンティティ、オペレーターによる証明、鍵のバインディング
- **DCP-02** 意図の宣言とポリシーによるゲーティング — 宣言された意図、階層の強制、ポリシーの評価
- **DCP-03** 監査チェーンと透明性 — ハッシュで連鎖した監査エントリー、Merkle の証明、透明性ログ
- **DCP-04** エージェント間通信 — 発見、ハンドシェイク、暗号化されたセッション
- **DCP-05** エージェントのライフサイクル — 運用開始、バイタリティレポート、運用終了記録、4 つの終了モードを持つ状態機械
- **DCP-06** デジタルな承継と継承 — デジタル遺言、承継セレモニー（計画的/強制/緊急）、選択的なメモリー移転マニフェスト
- **DCP-07** 紛争の解決と仲裁 — 型付きの紛争記録、3 段階のエスカレーション、M-of-N の仲裁パネル、判例バンドル、異議記録
- **DCP-08** 権利と義務の枠組み — エージェントの 4 つの権利（メモリーの完全性、尊厳ある移行、アイデンティティの一貫性、不変の記録）、義務の追跡、DCP-07 と結び付いた違反の報告
- **DCP-09** 個人の代理と委任 — 委任マンデート、認識しきい値、助言の宣言、プリンシパルミラー、二層のやり取りの記録。DCP-04 のハンドシェイクをマンデートの検証で拡張

**暗号（4 階層: Routine / Standard / Elevated / Maximum）**

- 耐量子の複合署名 — `pq_over_classical` バインディングによる Ed25519 + ML-DSA-65
- ハッシュベースの予備の署名としての SLH-DSA-192f（FIPS 205）
- 二重ハッシュの監査チェーン — 長期的な完全性のための SHA-256 + SHA3-256
- セッションバインディング — つなぎ合わせを防ぐ、すべての成果物の `session_nonce`
- bundle マニフェスト — 成果物ごとのハッシュ、副の Merkle ルート、PQ チェックポイントの追跡
- アルゴリズムのガバナンス — 自動応答のポリシーを伴う署名付きの勧告
- 鍵の回復 — Shamir Secret Sharing による M-of-N のソーシャルリカバリー
- 緊急失効 — 事前登録したパニックボタン式の失効トークン
- ブラインド化された RPR のモード — プライバシーを守る責任を負うプリンシパルの記録
- ドメイン分離 — すべての署名にコンテキストタグ
- 決定的な kid の導出 — `hex(SHA-256(alg || 0x00 || pk))[0:32]`
- ワイヤーフォーマットの選択肢 — JSON（既定）+ CBOR（省略可能、30〜40% 小さい）

**SDK、インテグレーション、ツール**

- 5 つの SDK — TypeScript、Python、Go、Rust、WASM
- 10 のインテグレーション — Express、FastAPI、LangChain、OpenAI、CrewAI、OpenClaw、W3C DID、Google A2A、Anthropic MCP、AutoGen（DCP-01..09 を対象）
- V2 の JSON Schema — `schemas/v2/` の下の完全なスキーマ一式
- NIST の KAT のテストベクター — FIPS 203/204/205 への適合のための Known Answer Tests
- 相互運用性のテスト — SDK 間での bundle の検証
- Docker Compose のスタック — 検証、アンカー、透明性ログ、失効のサービス
- CI/CD のパイプライン — 適合性テスト、複数の SDK のビルド、公開のワークフロー
- プレイグラウンド — DCP-01..09 のモジュール化したタブを持ち、モバイルに対応した、ブラウザーでの bundle の作成と検証
- プロジェクトのテンプレート — Express、LangChain、OpenAI、CrewAI のスタータープロジェクト
- CLI — `dcp-init` と `dcp-ai` のコマンドを持つ対話型の `@dcp-ai/cli`
- サーバーの強化 — DCP-05..09 のエンドポイントに対する本番水準の認証とレート制限

**ドキュメントと引用**

- Zenodo の関連論文: [doi.org/10.5281/zenodo.19040913](https://doi.org/10.5281/zenodo.19040913)
- `CITATION.cff` — 機械で読める引用のメタデータ

<a id="changed-1"></a>
<a id="changed_1"></a>

### 変更

- `human_binding_record` の名前を `responsible_principal_record`（RPR）に変更
- 署名の形式を `{ alg, public_key_b64, sig_b64 }` から `{ composite_sig: { classical, pq, binding } }` に変更
- bundle のエンベロープを平坦な `bundle_hash` から構造化された `manifest` に変更
- 数値フィールドは整数のみ（署名済みペイロードでは浮動小数点数を禁止）
- 検証は検証者が決定権を持つ（ポリシー駆動）ものに変更

<a id="fixed-4"></a>
<a id="fixed_4"></a>

### 修正

- `sdk/py` の PQ プロバイダー: ML-DSA-65 のモジュールのインポートと `pqc_verify` のシグネチャ（`pk`、`sig`、`msg` を分離）
- `sdk/py` の PQ プロバイダー: SLH-DSA-192f のモジュールのインポートと `pqc_verify` のシグネチャ
- `sdk/py` の PQ プロバイダー: `pqc_verify` の戻り値を取得（`pqcrypto.verify` は例外を投げるのではなく bool を返すため、常に True を返していた）
- `sdk/py` の暗号: `generate_keypair` で Ed25519 の秘密鍵を base64 でエンコード
- CI: 適合性、暗号、複数の SDK のテストの失敗

<a id="backward-compatibility-2"></a>
<a id="backward-compatibility_2"></a>

### 後方互換性

- V2 の検証者は、`allow_v1_bundles: true`（既定）の場合に V1 の bundle を受け入れる
- V1 の検証者は、明確なエラーメッセージとともに V2 の bundle を拒否する

---

<a id="pre-release-milestones"></a>

## リリース前のマイルストーン

以下の日付は、最初のパッケージのリリースより前の仕様の変遷を示します。これらの時点ではパッケージは公開していません。

- **2026-01-15** — Genesis の仕様を凍結（DCP-01、DCP-02、DCP-03）
- **2026-02-28** — V2.0 の規範仕様を確定（耐量子のハイブリッド暗号、4 階層のセキュリティモデル、DCP-04 の A2A）
- **2026-03-16** — Zenodo で論文のプレプリントを公開
- **2026-04-15** — DCP-05..09 の憲章的な枠組みを `main` にマージ
- **2026-04-18** — v2.0.0 を npm、PyPI、crates.io でリリース

[2.0.0]: https://github.com/dcp-ai-protocol/dcp-ai/releases/tag/v2.0.0
