<sub>[English](../../../../sdks/python/README.md) · [中文](../../../zh-CN/sdks/python/README.md) · [Español](../../../es/sdks/python/README.md) · **日本語** · [Português](../../../pt-BR/sdks/python/README.md)</sub>

# dcp-ai — Python SDK

> [英語版](../../../../sdks/python/README.md)の参考訳です（31/12/2026 更新）。内容が異なる場合は英語版が優先されます。識別子、コマンド、コードブロックは翻訳せずにそのまま掲載しています。

Digital Citizenship Protocol（DCP v2.0）の公式 Python SDK です。Pydantic v2 のモデル、ポスト量子のハイブリッド署名（Ed25519 + ML-DSA-65、および SLH-DSA-192f）、ML-KEM-768 の KEM プリミティブ、`pq_over_classical` バインディングを持つ複合署名、V1 と V2 のバンドルの署名と検証、OpenTelemetry によるオブザーバビリティ、DCP-04 から DCP-09 までの動作、そして充実した CLI を備えています。

<a id="installation"></a>

## インストール

**Python SDK。** 2.10.0 以降、この SDK には V2 検証器の修正、プリンシパルの信頼と `strict-v1`、委任チェーン、A2A 受信ウィンドウ、上限付き失効ワーカー、実験的なオプトインの `dcp-jcs-v2` API が含まれます。修正済みの FastAPI、LangChain、OpenAI、CrewAI アダプターも含まれます。`dcp-jcs-v1` が規範的な既定のままです。インストールするには：

**Python SDK 2.10.1。** このバージョンは、[VERIFICATION.md の V2-11](../../../../spec/VERIFICATION.md#step-v2-11-verify-dual-hash-audit-chain-if-present) の二次の SHA3-256 フィールドが存在する場合、それらも検証します：`audit_merkle_root_secondary`、各 `prev_hash_secondary`、各 `intent_hash_secondary`。存在しないフィールドは要求されないため、検証済みのバンドルが完全な二次チェーンを持たないこともあります。存在するフィールドが `null`、文字列でない、または不整合の場合は拒否されます。API、結果のフィールド、`dcp-jcs-v1`、`hash_alg` の扱いは変わりません。2.10.0 はこれらのフィールドを確認しません。

**Python SDK 2.10.2。** 05/11/2026 に PyPI で公開されました。2.10.1 との違い：

- **V2-2 スキーマ検証。** `verify_signed_bundle_v2` とその他の V2 検証関数は、したがって FastAPI ミドルウェアとブリッジも、ハッシュ、鍵、署名を確認する前に、署名済みバンドルのエンベロープと 4 つのペイロードを `schemas/v2` に照らして検証します。以前は受理されていたスキーマ上無効なバンドルは、`schema: <pointer> <keyword>` 診断で失敗するようになりました。
- **委任状。** `verify_mandate_validity` は一つの契約を適用し、例外を送出せずに結果を返します。`now=` はタイムゾーン付きの `datetime` でなければなりません。`set[str]` と注釈された失効 ID は、`collections.abc.Set`（`set`、`frozenset`、または dict のキービュー）として確認されるようになりました。以前は許容されていたリストや文字列は拒否されます。`verify_mandate_chain` はすべての時刻を同じ方法で読み取り、ドメインを繰り返すルート委任状を拒否します。

ワイヤーフォーマット、署名、プロファイル、`dcp-jcs-v1`、実験的なオプトイン `dcp-jcs-v2` API は変わりません。[変更履歴](../../../../CHANGELOG.md#unreleased)を参照してください。2.10.2 の wheel と sdist に含まれる README は、その公開前に準備したもので、「prepared, not published」と記載しています。公開済みのファイルは変更できません。

**Python SDK 2.11.0。** 09/11/2026 に PyPI で公開されました。2.10.2 との違い：

- **追加（オプトイン）。** `admit_delegated_bundle_v2`、`admit_signed_bundle_v2_from_bytes`、`create_mandate_acknowledgment`、`evaluate_delegation_activation_v2`。デフォルトの処理からは呼び出されません（[ADMISSION.md](../../docs/ADMISSION.md#delegation-bytes-and-acknowledgments-opt-in)を参照）。
- **受理の変更：Ed25519 P-ED-1。** V1 オブジェクトの検証とデフォルトの V2 Ed25519 プロバイダーは、正準なエンコーディングでない公開鍵や R、または位数が 8 を割り切る点である公開鍵や R も拒否します。公式の PyNaCl ビルドはすでにこれらの署名を拒否していました。失敗する証拠はそのまま保管してください。鍵が P-ED-1 を満たす場合は同じ鍵で署名し直し、正準でない公開鍵はローテーションし、小さい位数の鍵は置き換えてください。

ワイヤーフォーマット、署名、プロファイル、`dcp-jcs-v1`、実験的なオプトイン `dcp-jcs-v2` API は変わりません。

**Python SDK 2.12.0。** 30/11/2026 に PyPI で公開されました。2.11.0 との違い：

- **追加（オプトイン）：`mpa-v1` のプロファイルによる複数当事者の認可。** `evaluate_multi_party_authorization`、`create_multi_party_policy_store`、`create_multi_party_request`、`create_party_authorization`、`build_multi_party_authorization`、`check_multi_party_authorization_structure`。デフォルトの処理からは呼び出されません（[spec/profiles/multi-party](../../spec/profiles/multi-party/README.md)を参照）。
- **修正と受理の変更：鍵のローテーションのレコード。** `verify_key_rotation` は、鍵が正規の base64 で、署名された kid がその鍵から導出されている場合にだけそれぞれの鍵を有効とし、レコードの `new_key` は検証した鍵と一致する場合にだけ有効とします。2.11.0 以前では、`new_key` を別の鍵に差し替え、その鍵で署名した所持証明を付けたレコードが検証を通っていました。kid が鍵から導出されていないレコード、および `new_key` がない、または検証した鍵と一致しないレコードは、有効ではなくなりました。`create_key_rotation` で、鍵から導出した kid を使って作成したレコードには影響しません。
- **非推奨：`verify_multi_party_authorization`。** パラメーターと結果はそのままで、`DeprecationWarning` を出します。レコードの形を確認するだけで、署名を 1 つも検証しません。

ワイヤーフォーマット、署名、既存のプロファイル、`dcp-jcs-v1`、実験的なオプトイン `dcp-jcs-v2` API は変わりません。

**Python SDK 2.13.0。** 31/12/2026 に PyPI で公開しました（[公開済みバージョン](../../../../docs/README.md#published-versions)）。2.12.0 との違い：

- **動作の変更：セッションは既定で期限切れになります。** マニフェストに `session_expires_at` がない場合、`sign_bundle_v2` と `sign_bundle_v2_classical_only` は、署名の時刻にバンドルのセキュリティ階層の既定の期間を足した値を書き込みます。`routine` は 24 時間、`standard` は 4 時間、`elevated` は 1 時間、`maximum` は 15 分です。その後、検証器はバンドルを拒否します。これまでは終わりがありませんでした。受領書のように後で検証する証拠に署名するときは、期限なしを指定してください：`session_expires_at=None`。発行済みのバンドルは、これまでどおり検証されます。
- **受理の変更：±(2^53 − 1) を超える整数。** `canonicalize_v2` と検証器は、小数と同じようにこれを拒否します（`dcp-jcs-v1` の[正誤表 1](../../../../spec/CANONICALIZATION_PROFILE.md#8-errata)）。このような整数の読み方は言語ごとに異なっていたため、ある SDK で作った署名が別の SDK で失敗することがありました。以前にこのような整数を含めて署名した成果物は、検証に通らなくなります。大きな整数は 10 進の文字列で運んでください。ほかの正規化されたバイトは変わりません。
- **受理の変更：委任状チェーン。** `verify_mandate_chain` は、委任状、その `sub_delegation`、または `authority_scope` のエントリーに、スキーマが定義しないメンバーがあるチェーンを拒否します。これまでは無視されていたため、別の名前で書かれた制限は誰も拘束しませんでした。スキーマに従うチェーンに影響はありません。
- **動作の変更：オーディエンスの結び付けには `verifier_id` が必要です。** `require_audience_binding` があって `verifier_id` のない検証ポリシーは、どの検証器に結び付けられたバンドルも受け入れていました。今後は、そのような `VerifierPolicy` は検証エラーになります。
- **受理の変更：緊急失効の秘密。** `verify_emergency_revocation_secret` は、生成関数が書き出す 64 文字の小文字の 16 進数だけを受け入れます。これまでは、同じ秘密の別の書き方も受け入れていました。
- **追加：記録された判断。** 検証に通ったバンドルが `block` を記録していることもあり、検証は認可ではありません。FastAPI のミドルウェアは、アドミッションのときだけでなく、バンドルを検証するだけのときにも、その判断（`recorded_decision`）を示すようになりました。
- **修正：`PQCheckpointManager`** は、それぞれの監査イベントを 1 つのチェックポイントで覆います。これまでは、チェックポイントの署名中に記録されたイベントは、どのチェックポイントにも覆われませんでした。
- **依存関係。** `fastapi` extra は `opentelemetry-api` 1.46.0 を除外します。このバージョンでは、FastAPI アプリへのすべてのリクエストが 500 を返していました。

ワイヤーフォーマット、署名、既存のプロファイル、実験的なオプトイン `dcp-jcs-v2` API は変わりません。

```bash
pip install "dcp-ai>=2.13.0,<3"
```

**2.9.0 からの更新。** FastAPI は構造だけを受け入れるのではなく、V2 署名を検証します。FastAPI と LangChain/OpenAI アダプターでの V1 の受け入れは検証器のポリシーに従います。V2 は、以前のバージョンが受け入れた非正規な署名の表現や、不整合または誤って結び付けられた証拠も拒否します。過去の証拠と検証に使ったバージョンを保存し、黙って再署名しないでください。信頼、リソース予算、切断処理は引き続きオペレーターが明示的に選択します。検証や受け入れ判定は行為を認可しません。

Python 3.10 でも、容量制限付き拒否リストのダウンロードをキャンセルすると、結果が到着した直後であってもキャンセルが伝播します。容量はダウンロードのスレッドが実際に終了したときだけ解放されます。

ソース開発には編集可能なチェックアウトも利用できます：

```bash
git clone https://github.com/dcp-ai-protocol/dcp-ai.git
pip install -e "dcp-ai/sdks/python"
```

<a id="optional-extras"></a>

### オプションの extras

レジストリから（2.13.0 以降）。チェックアウトからでも同じ extras が使えます：`pip install -e "dcp-ai/sdks/python[fastapi]"`。

```bash
pip install "dcp-ai[fastapi]>=2.13.0,<3"    # FastAPI middleware
pip install "dcp-ai[langchain]>=2.13.0,<3"  # LangChain integration
pip install "dcp-ai[openai]>=2.13.0,<3"     # OpenAI wrapper
pip install "dcp-ai[crewai]>=2.13.0,<3"     # CrewAI multi-agent
pip install "dcp-ai[otlp]>=2.13.0,<3"       # OpenTelemetry OTLP exporter
```

<a id="features"></a>

## 機能

| 分野 | 状況 |
|---|---|
| Ed25519 / ML-DSA-65（FIPS 204）のプロバイダー | あり |
| SLH-DSA-192f のプロバイダー | あり。FIPS 205（pure、空のコンテキスト）で、ほかの SDK と相互運用可能 |
| ML-KEM-768 | KEM プリミティブ：あり（`MlKem768Provider`、FIPS 203）。DCP-04 の X25519 + ML-KEM-768 ハイブリッド鍵交換：公開済みのどのバージョンにもありません。`main` では、下記のハンドシェイクの改訂 2（X-Wing）の中にだけあります |
| 複合署名（`pq_over_classical`）+ 検証 | あり |
| 正規 JSON v2 + ドメイン分離 | あり |
| 二重ハッシュ（SHA-256 + SHA3-256）+ マークルルート | あり |
| バンドルの署名 + 検証 | V1：あり。V2（`SignedBundleV2`）：あり、`BundleBuilderV2` / `sign_bundle_v2` / `verify_signed_bundle_v2` |
| DCP-04 の A2A ディスカバリー + ハンドシェイク + AES-256-GCM セッション（`cryptography` 経由）。各メッセージはウィンドウ内で一度だけ受け付けられる（§8.4）。相手方を認証しません（[DCP-04 §3](../../../../spec/DCP-04.md#3-handshake-protocol) は改訂中） | あり |
| `dcp_ai.v2.a2a_r2` の DCP-04 のハンドシェイクの改訂 2（`dcp-a2a/r2`、提案）：`create_r2_initiator`、`create_r2_responder`、`R2Session`。両方のエージェントを認証し、独自の鍵交換（X-Wing）とレコード層を持ちます。`main` のソースで、公開済みのどのバージョンにも含まれません（[API](../../../../docs/API_REFERENCE.md#a2a-handshake-r2)） | あり |
| DCP-05 のエージェントのライフサイクル（稼働開始 / 稼働状況 / 稼働終了） | あり |
| DCP-06 のデジタル継承（遺言、メモリーの移転、セレモニー） | あり |
| DCP-07 の紛争解決 + 仲裁 + 判例 | あり |
| DCP-08 の権利 + 義務 + 遵守 | あり |
| DCP-09 の委任 + 検証可能な委任チェーン（`create_sub_mandate`、`verify_mandate_chain`、§3.5）+ 注意の閾値 + プリンシパルのミラー | あり |
| セッション nonce のユーティリティ、セキュリティティアのエンジン（`compute_security_tier(intent, policy_decision, mandate_chain_tier)`、仕様 §14.2）、緊急失効 | あり |
| 遅延 PQ チェックポイント + `PQCheckpointManager` | あり |
| ブラインド化された RPR、アルゴリズムに関する勧告のユーティリティ | あり |
| `mpa-v1` のプロファイルによる複数当事者の認可（`evaluate_multi_party_authorization`、spec/profiles/multi-party） | あり（2.12.0）。それより前のバージョンにあるのは構造の確認（`verify_multi_party_authorization`）だけで、署名は 1 つも検証しません |
| 正規のエラーコード（全 SDK で共通の 38 個）+ `detect_wire_format` | あり |
| OpenTelemetry / OTLP エクスポーター（オプションの `[otlp]` extra） | あり |
| [MCP のツール呼び出しの署名付き受領書](#receipts-for-mcp-tool-calls)（オプションの `[mcp]` extra） | `main` のソースにあり、未公開 |
| アドミッション：信頼済みのプリンシパルと `strict-v1` プロファイル | あり（2.10.0） |
| 正規化の候補 `dcp-jcs-v2`（入口、ルーター、バイト列の検証器、生成器） | 実験的でオプトイン。規範ではない |

<a id="quickstart"></a>

## クイックスタート

Ed25519 で署名した V1 バンドルです。RPR はプリンシパルの鍵で、パスポートはエージェントの鍵で署名され、
いずれも `signature` フィールドを除いたオブジェクトの正規 JSON が対象です。`create_audit_entry` は
`intent_hash` と `prev_hash` のチェーンを計算します。`verify_signed_bundle` が確認するのはバンドルの署名、ハッシュ、
チェーンであり、これらの内部の署名ではありません。内部の署名は以下のように自分で確認してください。V2 バンドルについては [V2 バンドル](#v2-bundles)を参照してください。

```python
from datetime import datetime, timezone

from dcp_ai import (
    AgentPassport,
    AuditEvidence,
    BundleBuilder,
    Intent,
    PolicyDecision,
    ResponsiblePrincipalRecord,
    generate_keypair,
    sign_bundle,
    sign_object,
    verify_object,
    verify_signed_bundle,
)

now = datetime.now(timezone.utc).isoformat()
principal_keys = generate_keypair()
agent_keys = generate_keypair()

# 1. The responsible principal, signed with the principal's key (the object without "signature")
rpr_body = {
    "dcp_version": "1.0", "human_id": "human:example-001", "legal_name": "Example Principal",
    "entity_type": "natural_person", "jurisdiction": "ES", "liability_mode": "owner_responsible",
    "override_rights": True, "issued_at": now, "expires_at": None, "contact": None,
}
rpr = {**rpr_body, "signature": sign_object(rpr_body, principal_keys["secret_key_b64"])}

# 2. The agent passport, signed with the agent's key (the object without "signature")
passport_body = {
    "dcp_version": "1.0", "agent_id": "agent:example-001", "public_key": agent_keys["public_key_b64"],
    "principal_binding_reference": "human:example-001", "capabilities": ["browse", "api_call"],
    "risk_tier": "low", "created_at": now, "status": "active",
}
passport = {**passport_body, "signature": sign_object(passport_body, agent_keys["secret_key_b64"])}

# 3. Intent, policy decision and one audit entry
intent = Intent(
    intent_id="intent:example-001", agent_id="agent:example-001", human_id="human:example-001",
    timestamp=now, action_type="api_call", target={"channel": "api", "domain": "api.example.com"},
    data_classes=["none"], estimated_impact="low", requires_consent=False,
)
policy = PolicyDecision(
    intent_id="intent:example-001", decision="approve", risk_score=0.05, reasons=["low-impact call"],
)
bundle = (
    BundleBuilder()
    .responsible_principal_record(ResponsiblePrincipalRecord(**rpr))
    .agent_passport(AgentPassport(**passport))
    .intent(intent)
    .policy_decision(policy)
    .create_audit_entry(
        audit_id="audit:example-001", timestamp=now, agent_id="agent:example-001",
        human_id="human:example-001", intent_id="intent:example-001", policy_decision="approved",
        outcome="call_completed", evidence=AuditEvidence(tool="http", result_ref=None),
    )
    .build()
)

# 4. Sign with the principal's key and verify against the principal's public key
signed = sign_bundle(bundle, principal_keys["secret_key_b64"])
print(verify_signed_bundle(signed, principal_keys["public_key_b64"]))  # {'verified': True}

# 5. The inner signatures, over the same objects without "signature"
print(verify_object(rpr_body, rpr["signature"], principal_keys["public_key_b64"]))  # True
print(verify_object(passport_body, passport["signature"], agent_keys["public_key_b64"]))  # True
```

## CLI

SDK には Typer で構築された CLI が含まれています。インストール後は `dcp` として使えます。

```bash
# Version
dcp version

# Generate Ed25519 keypair
dcp keygen [out_dir]

# Validate an object against a DCP schema
dcp validate <schema_name> <json_path>

# Validate a complete Citizenship Bundle
dcp validate-bundle <bundle_path>

# Verify a Signed Bundle
dcp verify <signed_path> [public_key_path]

# Compute bundle hash (SHA-256)
dcp bundle-hash <bundle_path>

# Compute Merkle root of audit entries
dcp merkle-root <bundle_path>

# Compute intent_hash
dcp intent-hash-cmd <intent_path>
```

<a id="api-reference"></a>

## API リファレンス

<a id="crypto"></a>

### 暗号

| 関数 | シグネチャ | 説明 |
|----------|-----------|-------------|
| `generate_keypair()` | `() -> dict[str, str]` | `{"public_key_b64": ..., "secret_key_b64": ...}` を返す |
| `sign_object(obj, secret_key_b64)` | `(Any, str) -> str` | 署名し、base64 を返す |
| `verify_object(obj, signature_b64, public_key_b64)` | `(Any, str, str) -> bool` | 署名を検証する |
| `canonicalize(obj)` | `(Any) -> str` | 決定的な JSON |
| `public_key_from_secret(secret_key_b64)` | `(str) -> str` | 公開鍵を導出する |

<a id="merkle--hashing"></a>
<a id="merkle-hashing"></a>

### マークルとハッシュ

| 関数 | シグネチャ | 説明 |
|----------|-----------|-------------|
| `hash_object(obj)` | `(Any) -> str` | 正規化した JSON の SHA-256 |
| `merkle_root_from_hex_leaves(leaves)` | `(list[str]) -> str \| None` | マークルルート |
| `merkle_root_for_audit_entries(entries)` | `(list[Any]) -> str \| None` | 監査エントリのマークルルート |
| `intent_hash(intent)` | `(Any) -> str` | 意図のハッシュ |
| `prev_hash_for_entry(prev_entry)` | `(Any) -> str` | 直前のエントリのハッシュ |

<a id="schema-validation"></a>

### スキーマの検証

| 関数 | シグネチャ | 説明 |
|----------|-----------|-------------|
| `validate_schema(schema_name, data)` | `(str, Any) -> dict` | `{"valid": bool, "errors": [...]}` を返す |
| `validate_bundle(bundle)` | `(dict) -> dict` | バンドル全体を検証する |

<a id="bundle-builder"></a>

### バンドルビルダー

```python
# Fragment: rpr, passport, intent, policy and entry are the models built in the Quickstart.
bundle = (
    BundleBuilder()
    .responsible_principal_record(rpr)
    .agent_passport(passport)
    .intent(intent)
    .policy_decision(policy)
    .add_audit_entry(entry)       # Manual
    .create_audit_entry(...)      # Auto-computes hashes
    .build()                      # => CitizenshipBundle
)
```

<a id="bundle-signing"></a>

### バンドルの署名

```python
# Signature (not runnable)
sign_bundle(
    bundle: CitizenshipBundle,
    secret_key_b64: str,
    signer_type: str = "human",
    signer_id: str | None = None,
) -> dict[str, Any]
```

<a id="bundle-verification"></a>

### バンドルの検証

```python
# Signature (not runnable)
verify_signed_bundle(
    signed_bundle: dict[str, Any],
    public_key_b64: str | None = None,
) -> dict[str, Any]  # {"verified": bool, "errors": [...]}
```

検証内容：スキーマ、Ed25519 署名、`bundle_hash`、`merkle_root`、`intent_hash` のチェーン、`prev_hash` のチェーン。

<a id="v2-bundles"></a>

### V2 バンドル

`BundleBuilderV2`、`sign_bundle_v2`、`verify_signed_bundle_v2`（`dcp_ai.v2` 内）は、TypeScript SDK の `builder-v2.ts`、`signer-v2.ts`、`verify-v2.ts` を移植したものです。アーティファクトは `SignedPayload` の dict（`{"payload", "payload_hash", "composite_sig"}`）で、バンドルの署名はマニフェストに対する複合署名です。

**スキーマ検証（V2-2。2.10.2 以降）。** `verify_signed_bundle_v2` とほかの V2 検証関数は、ポリシーと時計の確認の後、検証器がマニフェスト、ペイロードのハッシュ、鍵、署名を確認する前に、まず署名済み bundle のエンベロープと四つのペイロードを `schemas/v2` に照らして検証します。最初に検証を行う `admit_signed_bundle_v2` と実験的な候補の検証器も同じゲートを通りますが、`evaluate_admission_v2` は以前の結果を受け取り、このゲートを実行しません。失敗した bundle は `verified: false` と `schema: <JSON pointer> <keyword>[ <member>]` のエラー（最大 16 件、その後に `schema: further errors not listed`）を返し、暗号に関する詳細は返しません。閉じたオブジェクトの未知のメンバーは拒否されます。intent の `target` のような開いたオブジェクトでは、宣言されたメンバーは制約を保ち、追加のメンバーだけが検査されません。マニフェストの `session_issued_at` と `session_expires_at` は、存在する場合は `null` ではなく文字列でなければなりません。`date-time` は参照検証器の ajv-formats 3.0.1 による確認に従い、これは厳密な RFC 3339 ではありません。**受理の変更：** 以前は検証に成功していたスキーマ上無効な bundle は、今は拒否されます。スキーマだけの API はありません。[カバレッジマップ](../../docs/conformance/SECURITY_COVERAGE.md#schema-and-cryptographic-api-boundary)を参照してください。

```python
# Fragment, inside an async function: session_nonce, the signed artifacts (signed_rpr, signed_passport, signed_intent, signed_policy), audit_events, classical_key and pq_key come from your application.
from dcp_ai.providers import Ed25519Provider, MlDsa65Provider
from dcp_ai.v2 import AlgorithmRegistry, BundleBuilderV2, sign_bundle_v2, verify_signed_bundle_v2

registry = AlgorithmRegistry()
registry.register_signer(Ed25519Provider())
registry.register_signer(MlDsa65Provider())

bundle = (
    BundleBuilderV2(session_nonce)
    .responsible_principal_record(signed_rpr)
    .agent_passport(signed_passport)
    .intent(signed_intent)
    .policy_decision(signed_policy)
    .add_audit_entries(audit_events)
    .build()
)
signed = await sign_bundle_v2(bundle, registry, "human", "human-001", classical_key, pq_key)
result = await verify_signed_bundle_v2(signed, registry)  # DEFAULT_VERIFIER_POLICY
# {"verified": bool, "errors": [...], "warnings": [...], "details": {...}}
```

**セッションの有効期限（2.13.0 以降）。** `session_expires_at` がなければ、`sign_bundle_v2` と `sign_bundle_v2_classical_only` は、`session_expires_at` のないマニフェストに、署名時刻にバンドルのセキュリティティアの既定の期間を加えた値を与えます。ティアは検証器が意図とポリシー判断から計算するとおりで、routine は 86400 s、standard は 14400 s、elevated は 3600 s、maximum は 900 s です（`session_issued_at` は署名時刻）。マニフェストにすでにある有効期限は保持されます。`session_expires_at="<RFC 3339>"` は別の有効期限を設定し、`session_expires_at=None` は、これまで `None` を渡したときと同じく、有効期限なしで署名します。そのため、自身の既定値の `None` をそのまま渡すラッパーも有効期限なしで署名します。最大 300 s までしか許さない `strict-v1` のもとでは、有効期限を明示的に渡してください。

検証器は各アーティファクト自身の複合署名も確認します（RPR はプリンシパルの `binding_keys` で、それ以外はパスポートの鍵で）。また、どのポリシーモードでも、存在するが無効な PQ 署名は拒否します。モードはポリシーのモードとセキュリティティアのモードのうち厳しいほうで（仕様 §14.3）、`details["resolved_tier"]` がティアを報告します。

<a id="receipts-for-mcp-tool-calls"></a>

### MCP のツール呼び出しの受領書

**未公開：`main` のソースにあります。** `dcp_ai.mcp` は、`mcp` パッケージ 2.x で作った MCP サーバーのすべてのツール呼び出しに、
署名付き受領書を加えます。[`@dcp-ai/anthropic-mcp`](../../integrations/anthropic-mcp/README.md) と同じ受領書で、
それぞれのパッケージが相手の受領書を検証します。チェックアウトから：

```bash
pip install -e "dcp-ai/sdks/python[mcp]"
```

```python
import asyncio

from mcp.server.mcpserver import MCPServer

from dcp_ai.mcp import DcpReceipts, create_receipt_identity

# New keys on every start. To keep the same ones, load yours and pass them with keys=...
identity = asyncio.run(create_receipt_identity("Example Operator", "ES"))
server = MCPServer("weather", extensions=[DcpReceipts(identity, short_receipts=True)])


@server.tool()
def get_weather(city: str) -> str:
    return f"Sunny in {city}"


if __name__ == "__main__":
    server.run()
```

クライアントは短い受領書を求め、1 つずつ確認します：

```python
# Fragment, in a coroutine: client is a connected mcp.Client; trusted_keys, the keys of this server that you already trust
from dcp_ai.v2.receipt import receipt_from, receipt_request, verify_dcp_receipt

held = None  # the last receipt of this tool
arguments = {"city": "Madrid"}
result = await client.call_tool("get_weather", arguments, meta=receipt_request(held))
got = receipt_from(result, held)  # ValueError if it does not follow the one held
check = await verify_dcp_receipt(
    got.receipt, tool="get_weather", arguments=arguments, result=result, trusted_keys=trusted_keys
)
if check["verified"] and check["anchored"]:
    held = got  # the next call brings only what this receipt lacks
```

求めないクライアントは、`_meta.dcp_receipt` で完全な受領書を受け取ります。`short_receipts=True` のないサーバーでは、すべての
クライアントがそうです。どれだけ節約できるか、どの呼び出しが両方の署名を持つか、
`held` のカーソルがなぜ非公開なのか、サーバーの再起動で何が必要になるかは、
[短い受領書](../../integrations/anthropic-mcp/README.md#short-receipts)で説明しています。

`DcpReceipts` は `ReceiptIssuer` のオプションを受け取ります。`classify(tool, arguments)` は呼び出しが何をするかを示し、
`decide(intent)` はそれを承認、エスカレーション、またはブロックします。`applied_policy_hash` はあなたのポリシーのハッシュで、独自の `decide` を使う場合は必須です。
承認されない呼び出しは実行されず、そのエラーの結果にも受領書が付きます。`ReceiptIssuer` とクライアントの関数は、`mcp` パッケージを
必要としない `dcp_ai.v2.receipt` にあるため、ほかのもので作ったサーバーやクライアントでも使えます。

`mcp` パッケージに由来する制限が 3 つあります。プロトコルのエラー（`MCPError`）には結果がないため、受領書が付きません。
クライアントは結果のうち知らないフィールドを捨てるため、そのような結果の受領書は結果と一致しません。また、拡張はサーバーのツールの一覧を
見られないため、存在しないツールの呼び出しにも、クライアントが送った名前と結末 `failed` を持つ受領書が付きます。

<a id="admission-trusted-principals-and-strict-v1"></a>
<a id="admission-trusted-principals-and-strict-v1-unreleased"></a>

### アドミッション：Trusted Principals と strict-v1

検証済みのバンドルは、そこに列挙された鍵で署名されています。それはプリンシパルが誰であるかを証明しません。アドミッションは、プリンシパルの署名が信頼セットに載っているプリンシパルの鍵で行われている場合にのみバンドルを受け入れます。オプションで、オペレーターが固定する `strict-v1` プロファイル（ハイブリッド署名、署名されたオーディエンス、最長 300 秒のセッション、新しい失効スナップショット）も適用できます。

```python
# Fragment, inside an async function: trust_set comes from operator configuration, signed_bundle from the request, snapshot from your revocation source, registry as in V2 Bundles.
from dcp_ai.v2 import admit_signed_bundle_v2, create_principal_trust_store, resolve_strict_v1_profile

trust = create_principal_trust_store(trust_set)  # AdmissionConfigError on a bad trust set
profile = resolve_strict_v1_profile({"profile": "strict-v1", "verifier_id": "api.acme.example"})
result = await admit_signed_bundle_v2(signed_bundle, registry, profile=profile, trust=trust, revocation=snapshot)
# result["verified"], result["principal_trust"], result["profile_compliance"], result["admitted"],
# result["action_authorized"] (always False), result["errors"] [{"code", "message"}]
```

- `verify_signed_bundle_v2(bundle, registry, policy, now_ms=...)` はオプションのクロックを受け取り、`details["signer_keys"]` を報告します。それらがなければ従来どおりに動作します。
- `evaluate_admission_v2` は、手元にある検証結果を評価し（暗号処理も I/O も行いません）、それを信頼します。`revocation_subjects` は、失効情報の提供元が答えるべき対象を列挙します。`deny_list_revocation_source(url)` はリファレンスの失効サービスの拒否リストを読み込みます。`workers=DenyListWorkers(max_workers=...)` を指定すると、そのダウンロードスレッドは実際に終了するまで数えられ、上限が設けられます（オプトイン。FastAPI の README を参照）。
- FastAPI：`DCPVerifyMiddleware(app, require_bundle=True, trusted_principals=..., profile=..., revocation_source=...)`。[`integrations/fastapi/README.md`](../../../../integrations/fastapi/README.md) を参照してください。ガイド：[`docs/ADMISSION.md`](../../../../docs/ADMISSION.md)。仕様とコード：[`spec/profiles/admission`](../../../../spec/profiles/admission/README.md)。

<a id="delegation-chains-dcp-09-35"></a>
<a id="delegation-chains-dcp-09-35-unreleased"></a>

### 委任チェーン（DCP-09 §3.5）

ルートの委任状には人間が署名します（`create_delegation_mandate`）。それを持つエージェントは、自身の鍵で署名した
サブ委任状を別のエージェントに発行できます（`create_sub_mandate`）。`verify_mandate_chain` は
ルートから順に、オフラインでチェーンを確認します：人間までの署名、親とのリンクと深さ、`sub_delegation`、
入れ子になった有効期間、権限の縮小（アクション、`data_classes`、`limits` は狭まるのみ）、セキュリティティアの
下限、失効。すべての時刻を、年 0000 や年 0000 と 9999 をまたぐオフセットも含めてミリ秒単位の RFC 3339 の瞬間として読み、
`now` をミリ秒に切り捨てます。既定の `now=None` は現在時刻です。naive な `now` は以前と同じく UTC として読み（`verify_mandate_validity` とは
異なる）、それ以外の `datetime` でない `now` は `verification time is not an instant` になります（2.10.2 以降）。
1 つの委任状の `authority_scope` で繰り返されるドメインは、ルートでもチェーンを拒否させます。ドメインは文字列そのもの
として比較され、大文字小文字の同一視、空白の除去、Unicode の正規化は行いません（2.10.2 以降）。
`verify_mandate_validity(mandate, revoked_ids, now=...)` は、aware な `now`（既定は現在時刻。naive な `datetime` は
拒否）で一つの委任状の `mandate_id`、ローカルな失効、有効期間を確認します。ミリ秒単位の RFC 3339 の瞬間を使い、両端を
含みます。欠落した、不正な形の、または逆転した期間は無効です。失効した ID は集合（`set`、`frozenset`、dict のキービュー）
でなければならず、リストや文字列は拒否されます。例外を送出せずに結果を返し、署名、範囲、チェーンは確認せず、何も認可
しません。これは 2.10.2 以降にあります。

```python
# Fragment, inside an async function: registry as in V2 Bundles; orchestrator_classical, orchestrator_pq, root_mandate, nonce and the key entries come from your delegation setup; intent and policy_decision are V2 payloads.
from dcp_ai.v2 import create_sub_mandate, verify_mandate_chain, compute_security_tier

sub = await create_sub_mandate(
    registry, orchestrator_classical, orchestrator_pq, root_mandate,
    mandate_id="mandate:sub-1", session_nonce=nonce, agent_id="agent:subagent",
    authority_scope=[{"domain": "email", "actions_permitted": ["read"], "data_classes": ["contact_info"]}],
    valid_from="2026-03-01T00:00:00Z", valid_until="2026-06-01T00:00:00Z", revocable=True,
)
result = await verify_mandate_chain(
    registry, [root_mandate, sub], set(),
    {"human_keys": human_key_entries, "agent_keys": {"agent:orchestrator": orchestrator_key_entries}},
)
# {"valid", "errors", "depth", "effective_tier"}; the tier floor can only raise an action's tier.
tier = compute_security_tier(intent, policy_decision, result["effective_tier"] if result["valid"] else None)
```

<a id="experimental-canonicalization-candidate-dcp-jcs-v2-opt-in"></a>
<a id="experimental-canonicalization-candidate-dcp-jcs-v2-opt-in-unreleased"></a>

### 実験的：正規化の候補 `dcp-jcs-v2`（オプトイン）

規範ではなく、有効でもありません。`dcp-jcs-v1` が唯一の正規化プロファイルであり続け、既定値、ビルダー、
署名器、検証器はいずれも変わりません。これらのモジュールは `dcp_ai.v2` から再エクスポートされず、Python 2.10.0 を含め、自らインポートする呼び出し側のためだけに存在します。検証済みの候補バンドルは、信頼もアドミッションも与えません。
設計と契約：[`docs/proposals/canonicalization-candidate`](../../../../docs/proposals/canonicalization-candidate/README.md)
（§15 入口、§16 ルーター、§17 検証器、§18 生成器）。

| モジュール | API |
|---|---|
| `dcp_ai.v2.experimental_candidate_ingress` | `experimental_candidate_ingress(data)`：`CandidateIngressAccept(value, canonical, canonical_sha256)` または `CandidateIngressReject(reject_class, offset)` |
| `dcp_ai.v2.experimental_candidate_router` | `create_router(transport=..., accepted_profiles=..., historical=...)`。デコーダーは `JSON_LOADS_BYTES` と `JSON_LOADS_STRICT_DECODE` で、いずれも既定ではない |
| `dcp_ai.v2.experimental_candidate_verify` | `create_verifier(...)` の後に `await verifier.verify(data, registry, policy=None, now_ms=None)`：ルート、入った検証器、その結果 |
| `dcp_ai.v2.experimental_candidate_produce` | `sign_payload(registry, context, input, keys)` と `sign_bundle(registry, parts, signer, options)`。呼び出し時点で確認とコピーを行い、awaitable を返す。`ExperimentalCandidateProduceError` は入力の値域や形式による拒否で、署名器が呼ばれる前に送出される |

```python
import asyncio

from dcp_ai.providers import Ed25519Provider, MlDsa65Provider
from dcp_ai.v2 import AlgorithmRegistry, DCP_CONTEXTS
from dcp_ai.v2.experimental_candidate_ingress import experimental_candidate_ingress
from dcp_ai.v2.experimental_candidate_produce import sign_payload

# The ingress decides on the original bytes: 1.0 is the integer 1, members are sorted.
print(experimental_candidate_ingress(b'{"b":1.0,"a":[]}').canonical)  # b'{"a":[],"b":1}'
refused = experimental_candidate_ingress(b'{"a":1,"a":2}')
print(refused.reject_class, refused.offset)  # DUPLICATE_KEY 7


async def main():
    registry = AlgorithmRegistry()
    keys = {}
    for name, provider in (("classical", Ed25519Provider()), ("pq", MlDsa65Provider())):
        registry.register_signer(provider)
        kp = await provider.generate_keypair()
        keys[name] = {"kid": kp["kid"], "alg": provider.alg, "secret_key_b64": kp["secret_key_b64"], "public_key_b64": kp["public_key_b64"]}
    artifact = await sign_payload(registry, DCP_CONTEXTS["Intent"], {"bytes": b'{"intent_id":"intent:1","risk":1.0}'}, keys)
    print(artifact.signed_payload["payload_hash"])  # sha256:... of {"intent_id":"intent:1","risk":1}


asyncio.run(main())
```

<a id="pydantic-models"></a>

### Pydantic のモデル

DCP v1 のすべてのアーティファクトは、自動検証付きの Pydantic v2 モデルとして利用できます。

`ResponsiblePrincipalRecord`, `AgentPassport`, `Intent`, `IntentTarget`, `PolicyDecision`, `AuditEntry`, `AuditEvidence`, `CitizenshipBundle`, `SignedBundle`, `BundleSignature`, `SignerInfo`, `RevocationRecord`, `HumanConfirmation`

**V2 のモデル**（`dcp_ai.v2.models`）は、V2 スキーマのフィールドを持ちます。列挙値（ライフサイクルの状態、
終了モード、紛争の状態など）は、別のクラスではなく、これらのモデルの `Literal` フィールドです。

- コア V2：`ResponsiblePrincipalRecordV2`, `BlindedResponsiblePrincipalRecordV2`, `AgentPassportV2`, `KeyEntryV2`, `IntentV2`, `PolicyDecisionV2`, `AuditEventV2`, `PQCheckpoint`, `BundleManifest`, `VerifierPolicy`, `DcpCapabilities`
- DCP-05 — ライフサイクル：`CommissioningCertificate`, `VitalityMetrics`, `VitalityReport`, `DecommissioningRecord`
- DCP-06 — 継承：`DigitalTestament`, `SuccessorPreference`, `SuccessionRecord`, `MemoryTransferManifest`, `MemoryTransferEntry`, `DualHashRef`
- DCP-07 — 紛争：`DisputeRecord`, `ArbitrationResolution`, `JurisprudenceBundle`, `ObjectionRecord`
- DCP-08 — 権利：`RightsDeclaration`, `RightEntry`, `ObligationRecord`, `RightsViolationReport`
- DCP-09 — 委任：`DelegationMandate`, `SubMandate`, `SubDelegationPolicy`, `AuthorityScopeEntry`, `AdvisoryDeclaration`, `PrincipalMirror`, `InteractionRecord`, `AwarenessThreshold`, `ThresholdRule`

```python
# Example: DCP-05 commissioning, signed with a composite (Ed25519 + ML-DSA-65) signature
import asyncio

from dcp_ai.providers import Ed25519Provider, MlDsa65Provider
from dcp_ai.v2 import (
    AlgorithmRegistry, CompositeKeyInfo, create_commissioning_certificate, generate_session_nonce,
    validate_state_transition,
)
from dcp_ai.v2.models import CommissioningCertificate


async def main():
    registry = AlgorithmRegistry()
    keys = []
    for provider in (Ed25519Provider(), MlDsa65Provider()):
        registry.register_signer(provider)
        kp = await provider.generate_keypair()
        keys.append(CompositeKeyInfo(kp["kid"], provider.alg, kp["secret_key_b64"], kp["public_key_b64"]))

    cert = await create_commissioning_certificate(
        registry, *keys,
        agent_id="agent:example-001", session_nonce=generate_session_nonce(), human_id="human:example-001",
        commissioning_authority="human:example-001", purpose="Customer support triage",
        initial_capabilities=["browse", "api_call"], risk_tier="low",
        principal_binding_reference="human:example-001",
    )
    CommissioningCertificate(**cert)  # validates the fields
    print(validate_state_transition("commissioned", "active"))  # True


asyncio.run(main())
```

<a id="domain-separation-v2"></a>

### ドメイン分離（V2）

**V2 のドメイン分離コンテキスト：** `Bundle`, `Intent`, `Passport`, `Revocation`, `Governance`, `Lifecycle`, `Succession`, `Dispute`, `Rights`, `Delegation`, `Awareness`

<a id="development"></a>

## 開発

```bash
# Install in development mode
pip install -e ".[dev]"

# Run tests
pytest -v

# Async tests
pytest -v --asyncio-mode=auto
```

<a id="dependencies"></a>

### 依存関係

- `pynacl` — Ed25519 暗号
- `jsonschema` — JSON Schema の検証
- `pydantic` v2 — データモデル
- `typer` — CLI フレームワーク
- `pqcrypto` ≥ 1.0 — ML-DSA-65、SLH-DSA-192f、ML-KEM-768（FIPS 204/205/203）
- `cryptography` — DCP-04 の A2A セッション用の AES-256-GCM

<a id="license"></a>

## ライセンス

Apache-2.0
