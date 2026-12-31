<sub>[English](../../../../sdks/rust/README.md) · **中文** · [Español](../../../es/sdks/rust/README.md) · [日本語](../../../ja/sdks/rust/README.md) · [Português](../../../pt-BR/sdks/rust/README.md)</sub>

# dcp-ai — Rust SDK

**Rust 发布 (26/10/2026).** Rust `dcp-ai` 2.11.0 已在 crates.io 发布，包含验证器修复、准入和实验性显式启用 API。`dcp-jcs-v1` 仍是规范性默认配置。见 [Rust 2.11.0](../../../../docs/RUST_RELEASE.md).

> 本文是[英文 README](../../../../sdks/rust/README.md)的参考译文，更新于 31/12/2026。为保留经过验证的示例，标识符和代码块（包括注释）均保持原文。

Digital Citizenship Protocol（DCP v2.0）的官方 Rust SDK。提供基于 Serde 的类型、混合后量子密码学（Ed25519 + ML-DSA-65 + SLH-DSA-192f + ML-KEM-768）、使用 `pq_over_classical` 绑定的复合签名、双哈希链、OpenTelemetry 可观测性、DCP-04..09 行为以及可选的 WebAssembly 支持。

验证检查完整性和签名，不会建立对责任主体的信任、准入资格或行动授权。V2 验证器检查主审计链，自 2.11.1 起还检查存在的可选 SHA3-256 次级链接、意图哈希和次级 Merkle 根（不存在的不作要求）；2.11.0 不检查次级字段。请参阅[已记录的验证限制](../../../../docs/STORAGE_AND_ANCHORING.md#dual-hash-chains)；需要检查信任时，请使用下文的准入 API。

<a id="installation"></a>

## 安装

**Rust SDK。** 自 2.11.0 起，本 SDK 包含 V2 bundle 构建与签名、基于显式责任主体信任和 `strict-v1` 的准入、委托链、验证器修复以及实验性显式启用的 `dcp-jcs-v2` API。`dcp-jcs-v1` 仍是规范性默认配置。旧版本接受的无效证据现在可能被拒绝。Rust 尚未实现 A2A 会话加密及其重放窗口；发现和握手辅助功能仍可用。

**Rust SDK 2.11.1。** 此版本还会在 [VERIFICATION.md 的 V2-11](../../../../spec/VERIFICATION.md#step-v2-11-verify-dual-hash-audit-chain-if-present) 中的二级 SHA3-256 字段存在时验证它们：`audit_merkle_root_secondary`、每个 `prev_hash_secondary` 和每个 `intent_hash_secondary`。不存在的字段不作要求，因此已验证的 bundle 可能没有完整的二级链；存在的字段如果是 `null`、不是字符串或不一致，则被拒绝。API、结果字段、`dcp-jcs-v1` 和 `hash_alg` 的处理均不变。2.11.0 不检查这些字段。

**Rust SDK 2.13.0。** 已于 05/11/2026 在 crates.io 上发布。30/10/2026 准备的 2.12.0 从未发布，已被取代。与 2.11.1 相比：

- **V2-2 模式校验。** `verify_signed_bundle_v2`、`…_with_policy` 和 `…_at`（包括 WASM 构建）在任何哈希、密钥或签名检查之前，先按 `schemas/v2` 校验已签名 bundle 的信封和四个载荷。以前被接受的模式无效 bundle 现在会以 `schema: <pointer> <keyword>` 诊断失败。
- **`RawAuditEventV2` 和 `RawAuditEventError`**（新增）将收到的审计条目保留为解码后的值（见下文“收到的审计条目”）。
- **`wasm_dual_merkle_root`**（启用 `wasm` 特性时）计算 V2-11 的双 Merkle 根，对不是 32 字节十六进制摘要的叶节点返回错误。
- **委托书。** `verify_mandate_validity` 将窗口作为时刻而不再作为文本比较，`verify_mandate_validity_at`（新增）接收验证时间。`verify_mandate_chain` 拒绝重复某个领域的根委托书。

在 2.13.0 中，遥测报告 `2.13.0`。传输格式、签名、配置文件、`dcp-jcs-v1` 和实验性显式启用的 `dcp-jcs-v2` API 均不变。参见[变更日志](../../../../CHANGELOG.md#unreleased)。2.13.0 的 crate 中的 README 是其发布前准备的版本，写着“prepared, not published”；已发布的 crate 无法更改。

**Rust SDK 2.14.0。** 已于 09/11/2026 在 crates.io 上发布。与 2.13.0 相比：

- **新增（显式启用）。** `admit_delegated_bundle_v2`、`admit_signed_bundle_v2_from_bytes`、`create_mandate_acknowledgment` 和 `evaluate_delegation_activation_v2` (`dcp_ai::v2`)；默认流程不会调用它们（参见[ADMISSION.md](../../docs/ADMISSION.md#delegation-bytes-and-acknowledgments-opt-in)）。
- **接受范围变化：Ed25519 P-ED-1。** V1 对象验证和默认的 V2 Ed25519 提供方还会拒绝非规范编码的公钥或 R，以及阶整除 8 的公钥或 R。请保持验证失败的证据原样；密钥符合 P-ED-1 时用同一密钥重新签名，轮换非规范公钥，替换小阶密钥。
- **`wasm` 特性。** 新的原始导出 `wasm_canonicalize_v2_result` 返回带标签的结果，各导出返回的 `{"error": …}` 是经过转义的 JSON。
- **`otlp` 特性。** 它要求 `anyhow` 1.0.103 或更高版本以及 `tokio` 1.53.3 或更高版本（RUSTSEC-2026-0190、RUSTSEC-2026-0386）；默认构建和 `wasm` 构建都不会选择这两个 crate。自身的 `Cargo.lock` 启用了 `otlp` 的项目用 `cargo update -p anyhow -p tokio` 更新它们。启用 `otlp` 时，该最低版本也会排除已修复的 tokio 1.51.x 分支（1.51.6 或更高版本）；这并不意味着 1.51.6 存在漏洞，只是 Cargo 无法同时允许两个分支。

在 2.14.0 中，遥测报告 `2.14.0`。传输格式、签名、配置文件、`dcp-jcs-v1` 和实验性显式启用的 `dcp-jcs-v2` API 均不变。

**Rust SDK 2.15.0。** 已于 30/11/2026 在 crates.io 上发布。与 2.14.0 相比：

- **新增（显式启用）：`mpa-v1` 配置文件下的多方授权。** `evaluate_multi_party_authorization`、`MultiPartyPolicyStore::from_json`、`create_multi_party_request`、`create_party_authorization`、`build_multi_party_authorization` 和 `check_multi_party_authorization_structure`（`dcp_ai::v2::multi_party_auth`）；默认流程不会调用它们（参见[spec/profiles/multi-party](../../spec/profiles/multi-party/README.md)）。
- **修复与接受范围变化：密钥轮换记录。** 只有当某个密钥是规范 base64、且已签名的 kid 由它派生而来时，`verify_key_rotation` 才接受该密钥；只有当记录中的 `new_key` 就是被验证的那个密钥时，才接受该 `new_key`。传入的每个提供方都必须是其签名所用算法的提供方；`create_key_rotation` 拒绝与新提供方不一致的新密钥算法。在 2.14.0 及更早版本中，`new_key` 被换成另一个密钥、并附上由该密钥签名的持有证明的记录也能通过验证。kid 不是由其密钥派生的记录，以及 `new_key` 缺失或不是被验证的那个密钥的记录，不再有效；用 `create_key_rotation`、以密钥派生的 kid 创建的记录不受影响。
- **已弃用：`verify_multi_party_authorization`。** 参数和结果不变，并标有 `#[deprecated]`：它只检查记录的形式，不验证任何签名。

在 2.15.0 中，遥测报告 `2.15.0`。传输格式、签名、现有的配置文件、`dcp-jcs-v1` 和实验性显式启用的 `dcp-jcs-v2` API 均不变。

**Rust SDK 2.16.0。** 已于 31/12/2026 在 crates.io 上发布（[已发布版本](../../../../docs/README.md#published-versions)）。与 2.15.0 相比：

- **行为变更：会话默认会过期。** 如果清单中没有 `session_expires_at`，`sign_bundle_v2` 现在会写入签名时间加上 bundle 所属安全等级的默认时长：`routine` 为 24 小时，`standard` 为 4 小时，`elevated` 为 1 小时，`maximum` 为 15 分钟。此后验证器会拒绝该 bundle；以前它没有期限。如果要签署以后才验证的证据，例如回执，请指定不过期：`sign_bundle_v2_without_session_expiry`。已签发的 bundle 仍像以前一样通过验证。
- **接受范围变化：超出 ±(2^53 − 1) 的整数。** `canonicalize_v2` 和验证器会拒绝它们，就像拒绝小数一样（`dcp-jcs-v1` 的[勘误 1](../../../../spec/CANONICALIZATION_PROFILE.md#8-errata)）。以前每种语言读取这类整数的方式不同，因此用一个 SDK 生成的签名可能在另一个 SDK 中失败。以前签署的、含有这类整数的制品不再通过验证；请用十进制字符串携带更大的整数。其他规范化字节均不变。
- **接受范围变化：委托书链。** 如果链中某个委托书、其 `sub_delegation` 或某个 `authority_scope` 条目带有模式未定义的成员，`verify_mandate_chain` 会拒绝该链。以前这类成员会被忽略，因此用其他名称书写的限制对任何人都没有约束力。遵循模式的链不受影响。
- **行为变更：受众绑定需要 `verifier_id`。** 设置了 `require_audience_binding` 而没有 `verifier_id` 的验证策略，以前会接受绑定到任何验证器的 bundle。现在，验证器会回答该 bundle 未通过验证，并给出该错误。
- **接受范围变化：紧急吊销密钥。** `verify_emergency_revocation_secret` 只接受生成函数写出的 64 个小写十六进制字符；以前也接受同一密钥的其他写法。
- **修复：私钥过短。** 对于少于 32 字节的私钥，`sign_object` 会返回错误。以前会 panic。

遥测报告 `2.16.0`。传输格式、签名、现有的配置文件和实验性显式启用的 `dcp-jcs-v2` API 均不变。

```toml
[dependencies]
dcp-ai = "2.16.0"
```

启用 OpenTelemetry/OTLP 导出：

```toml
[dependencies]
dcp-ai = { version = "2.16.0", features = ["otlp"] }
```

启用 WebAssembly 支持：

```toml
[dependencies]
dcp-ai = { version = "2.16.0", features = ["wasm"] }
```

<a id="features"></a>

## 功能

| 领域 | 状态 |
|---|---|
| Ed25519 / ML-DSA-65 / SLH-DSA-192f / ML-KEM-768 提供程序 | 支持 |
| 复合签名（`pq_over_classical`）及验证 | 支持 |
| 规范化 JSON v2 与域分离 | 支持 |
| 双哈希（SHA-256 + SHA3-256）与 Merkle 根 | 支持 |
| Bundle 验证（V1 + V2；V2 遵循验证器策略和安全等级，`verify_signed_bundle_v2_with_policy`） | 支持 |
| V2 bundle 构建与签名（`dcp_ai::v2::bundle`：`build_bundle_v2`、`sign_bundle_v2`；`wasm` 功能的 `wasm_build_bundle` / `wasm_sign_bundle` 调用它们；尚无 PQ 检查点） | 支持 |
| DCP-05 智能体生命周期（启用 / 活力 / 停用） | 支持 |
| DCP-06 数字继承（遗嘱、记忆转移、仪式） | 支持 |
| DCP-07 争议解决、仲裁与判例 | 支持 |
| DCP-08 权利、义务与合规 | 支持 |
| DCP-09 委托与可验证委托链（`create_sub_mandate`、`verify_mandate_chain`、§3.5）、认知阈值与责任主体镜像 | 支持 |
| DCP-04 A2A 发现、握手与会话 ID 派生；不认证对方：[DCP-04 §3](../../../../spec/DCP-04.md#3-handshake-protocol) 正在修订 | 支持 |
| DCP-04 A2A AES-256-GCM 会话加密 | _推迟到后续版本_ |
| `dcp_ai::v2::a2a_r2` 中的 DCP-04 握手修订版 2（`dcp-a2a/r2`，一项提案）：`R2Initiator`、`R2Responder` 和 `R2Session`。它认证双方智能体，并有自己的密钥交换（X-Wing）和 AES-256-GCM 记录层。`main` 上的源代码，不在任何已发布版本中，也不在 WASM 中（[API](../../../../docs/API_REFERENCE.md#a2a-handshake-r2)） | 支持 |
| 会话 nonce 辅助函数、安全等级引擎（`compute_security_tier(&intent, Some(&policy_decision))`，规范 §14.2；`compute_security_tier_with_floor` 纳入委托链的等级）、紧急撤销 | 支持 |
| 延迟 PQ 检查点与 `PQCheckpointManager` | 支持 |
| 盲化 RPR、算法通告辅助函数 | 支持 |
| `mpa-v1` 配置文件下的多方授权（`evaluate_multi_party_authorization`，spec/profiles/multi-party） | 支持（2.15.0）。更早的版本只有结构检查（`verify_multi_party_authorization`），它不验证任何签名 |
| 通用错误码（所有 SDK 共享 38 个）与 `detect_wire_format` | 支持 |
| OpenTelemetry / OTLP 导出器（可选 `otlp` 功能） | 支持 |
| 准入：可信责任主体与 `strict-v1` 配置 | 支持 |
| 规范化候选方案 `dcp-jcs-v2`（入口处理、路由器、字节验证器、生成器） | 实验性，须显式选择；非规范性 |

<a id="quickstart"></a>

## 快速入门

```rust
use dcp_ai::crypto::{generate_keypair, sign_object, verify_object, hash_object};
use serde_json::json;

fn main() {
    // 1. Generate Ed25519 keypair
    let (public_key_b64, secret_key_b64) = generate_keypair();
    println!("Public Key: {}", public_key_b64);

    // 2. Sign an object
    let obj = json!({
        "agent_id": "agent-001",
        "action": "api_call"
    });
    let signature = sign_object(&obj, &secret_key_b64).unwrap();

    // 3. Verify signature
    let valid = verify_object(&obj, &signature, &public_key_b64).unwrap();
    println!("Verified: {}", valid); // true

    // 4. SHA-256 hash
    let hash = hash_object(&obj);
    println!("SHA-256: {}", hash);
}
```

<a id="verify-a-signed-bundle"></a>

### 验证已签名的 bundle

```rust
// Needs citizenship_bundle.signed.json in the working directory and the signer's public key in place of BASE64_PUBLIC_KEY.
use dcp_ai::verify::verify_signed_bundle;
use serde_json;
use std::fs;

fn main() {
    let data = fs::read_to_string("citizenship_bundle.signed.json").unwrap();
    let signed_bundle: serde_json::Value = serde_json::from_str(&data).unwrap();

    let result = verify_signed_bundle(&signed_bundle, Some("BASE64_PUBLIC_KEY"));
    println!("Verified: {}", result.verified);
    if let Some(errors) = &result.errors {
        println!("Errors: {:?}", errors);
    }
}
```

<a id="api-reference"></a>

## API 参考

<a id="crypto-dcp_aicrypto"></a>

### 密码学（`dcp_ai::crypto`）

| 函数 | 签名 | 说明 |
|----------|-----------|-------------|
| `generate_keypair()` | `() -> (String, String)` | 返回 `(public_key_b64, secret_key_b64)` |
| `sign_object(obj, secret_key_b64)` | `(&Value, &str) -> Result<String, String>` | 签名并返回 base64 |
| `verify_object(obj, sig_b64, pub_b64)` | `(&Value, &str, &str) -> Result<bool, String>` | 验证签名 |
| `canonicalize(obj)` | `(&Value) -> String` | 确定性 JSON |
| `hash_object(obj)` | `(&Value) -> String` | SHA-256 十六进制表示 |
| `merkle_root_from_hex_leaves(leaves)` | `(&[String]) -> Option<String>` | Merkle 根 |

<a id="verification-dcp_aiverify"></a>

### 验证（`dcp_ai::verify`）

```rust
// Signature (not runnable)
fn verify_signed_bundle(
    signed_bundle: &Value,
    public_key_b64: Option<&str>,
) -> VerificationResult
```

验证内容：Ed25519 签名、`bundle_hash`、`merkle_root`、`intent_hash` 链与 `prev_hash` 链。

<a id="types-dcp_aitypes"></a>

### 类型（`dcp_ai::types`）

```rust
// Declarations, fields elided (not runnable)
pub struct ResponsiblePrincipalRecord { ... }
pub struct AgentPassport { ... }
pub struct Intent { ... }
pub struct IntentTarget { ... }
pub struct PolicyDecision { ... }
pub struct AuditEntry { ... }
pub struct AuditEvidence { ... }
pub struct CitizenshipBundle { ... }
pub struct SignedBundle { ... }
pub struct BundleSignature { ... }
pub struct Signer { ... }
pub struct VerificationResult {
    pub verified: bool,
    pub errors: Vec<String>,
}
```

所有结构体均实现 `Serialize` + `Deserialize`（serde）。

<a id="v2-types-dcp_aiv2types"></a>

### V2 类型（`dcp_ai::v2::types`）

V2 为 DCP-05 至 DCP-09 的所有产物提供派生了 Serde trait 的结构体：

| 规范 | 类型 |
|------|-------|
| DCP-05 | `LifecycleState`, `CommissioningCertificate`, `VitalityReport`, `VitalityMetrics`, `DecommissioningRecord`, `TerminationMode`, `DataDisposition` |
| DCP-06 | `DigitalTestament`, `SuccessionRecord`, `MemoryTransferManifest`, `MemoryTransferEntry`, `SuccessorPreference`, `MemoryClassification`, `TransitionType`, `MemoryDisposition` |
| DCP-07 | `DisputeRecord`, `ArbitrationResolution`, `JurisprudenceBundle`, `ObjectionRecord`, `DisputeType`, `EscalationLevel`, `DisputeStatus`, `ObjectionType`, `AuthorityLevel` |
| DCP-08 | `RightsDeclaration`, `RightEntry`, `ObligationRecord`, `RightsViolationReport`, `RightType`, `ComplianceStatus` |
| DCP-09 | `DelegationMandate`, `AdvisoryDeclaration`, `PrincipalMirror`, `InteractionRecord`, `AwarenessThreshold`, `ThresholdRule`, `AuthorityScopeEntry` |

域分离常量：`CTX_LIFECYCLE`、`CTX_SUCCESSION`、`CTX_DISPUTE`、`CTX_RIGHTS`、`CTX_DELEGATION`、`CTX_AWARENESS`

所有结构体均派生 `Debug`、`Clone`、`Serialize`、`Deserialize`。枚举使用 `#[serde(rename_all = "snake_case")]`。可选字段使用 `Option<T>` 并配合 `#[serde(skip_serializing_if = "Option::is_none")]`。

**收到的审计条目（自 2.13.0 起）。** `AuditEventV2` 和 `AuditEvidenceV2` 用于生成条目。把收到的条目解码到它们中再重新编码，会丢失显式的 `null`（位于 `evidence`、`prev_hash_secondary` 和 `intent_hash_secondary` 中）和任何未知成员，并把缺失的 `pq_checkpoint_ref` 变成 `null`。这会改变条目的规范化字节，并可能破坏 `prev_hash` 链或审计 Merkle 根。要保留收到的条目，请使用 `RawAuditEventV2`：它保存解码得到的 `serde_json::Value`，因此任意深度的每个成员（包括未知成员）都保留其存在与否和 `null`，并按原样序列化该值。它只拒绝不是 JSON 对象的输入（`RawAuditEventError`）。它保留的是 `serde_json` 解码的结果而不是原始文本，从不修复或重新签名，并按原样保留无效证据，使验证器以相同原因拒绝它。`typed()` 是用于读取字段的有损视图。要保留收到的 bundle，请按收到时的样子保留并验证它。

<a id="bundles-dcp_aiv2bundle-unreleased"></a>
<a id="bundles-dcp_aiv2bundle"></a>

### Bundles（`dcp_ai::v2::bundle`）

| 函数 | 说明 |
|----------|-------------|
| `build_bundle_v2(&rpr, &passport, &intent, &policy, &audit_entries, session_nonce)` | 从四个 `SignedPayload` 和审计轨迹构建 V2 bundle。检查每个 `payload_hash` 以及每个产物和审计条目的 `session_nonce`，并将两个审计 Merkle 根写入清单；空轨迹的根为64个零 |
| `sign_bundle_v2(bundle, &classical, &pq)` | 在 `CTX_BUNDLE` 域下对清单进行复合签名，返回 `{bundle, signature}`，其中 `signer.id` 为 RPR 的 `human_id`。在签名前将 `session_expires_at` 或 `intended_verifier` 放入清单；若存在 `session_expires_at` 而缺少 `session_issued_at`，则将 `session_issued_at` 设为签名时刻。自 2.16.0 起：没有 `session_expires_at` 的清单会得到签名时刻加上该 bundle 安全等级默认时长的值（等级即验证器根据意图和策略决定计算出的等级：routine 为 86400 s，standard 为 14400 s，elevated 为 3600 s，maximum 为 900 s）；在 `strict-v1`（最多 300 s）下请自行设置 |
| `sign_bundle_v2_without_session_expiry(bundle, &classical, &pq)` | 不带默认过期时间的 `sign_bundle_v2`：没有 `session_expires_at` 的清单签名时不带过期时间（清单中已有的过期时间保持不变）。自 2.16.0 起 |

**模式校验（V2-2；自 2.13.0 起）。** `verify_signed_bundle_v2`、`…_with_policy` 和 `…_at`会在策略和时钟检查之后、验证器检查清单、载荷哈希、密钥和签名之前，先按 `schemas/v2` 校验已签名 bundle 的封装和四个载荷；先进行验证的 `admit_signed_bundle_v2` 和实验性候选验证器也经过同一关卡，而 `evaluate_admission_v2` 接收先前的结果，不执行该关卡。校验失败的 bundle 返回 `verified: false` 和 `schema: <JSON pointer> <keyword>[ <member>]` 错误（最多 16 条，随后是 `schema: further errors not listed`），不含密码学细节。封闭对象中的未知成员会被拒绝；在开放对象中（例如 intent 的 `target`），已声明的成员保留其约束，只有附加成员不被检查。清单中的 `session_issued_at` 和 `session_expires_at` 存在时必须是字符串，不能是 `null`。`date-time` 遵循参考验证器的 ajv-formats 3.0.1 检查，这不是严格的 RFC 3339。它们接收已解析的 `serde_json::Value`：serde_json 拒绝解析的内容（孤立代理项、`1e400`）是调用方的解析错误。**接受范围变化：** 以前能通过验证的模式无效 bundle 现在会被拒绝。没有仅做模式校验的 API。参见[覆盖映射](../../docs/conformance/SECURITY_COVERAGE.md#schema-and-cryptographic-api-boundary)。

<a id="delegation-chains-dcp_aiv2delegation-dcp-09-35-unreleased"></a>
<a id="delegation-chains-dcp_aiv2delegation-dcp-09-35"></a>

### 委托链（`dcp_ai::v2::delegation`，DCP-09 §3.5）

| 函数 | 说明 |
|----------|-------------|
| `create_delegation_mandate_with_options(ed, pq, human_classical, human_pq, params, &MandateChainOptions)` | 由人类签署的根委托，带有可选的 `sub_delegation` 和 `minimum_security_tier` |
| `create_sub_mandate(ed, pq, classical, pq_key, &parent, SubMandateParams { .. })` | 由父委托的智能体在 `DCP-AI.v2.SubMandate` 域下签署的子委托 |
| `verify_mandate_validity(&mandate, &revoked_ids)` / `verify_mandate_validity_at(&mandate, &revoked_ids, now_millis)` | 一份委托书的 `mandate_id`、本地吊销以及 `now` 时的有效期窗口（以毫秒计的 RFC 3339 时刻，两端都包含）；缺失、格式错误或颠倒的窗口无效。不检查签名、范围或链，也不授权任何操作。自 2.13.0 起 |
| `verify_mandate_chain(&chain, &revoked_ids, &MandateChainKeys { human_keys, agent_keys }, now_millis)` | 从根开始离线验证委托链（追溯至人类的签名、链接与深度、`sub_delegation`、嵌套有效期、行动及 `data_classes` 和 `limits` 的权限收窄、最低等级、撤销状态）；返回 `MandateChainResult { valid, errors, depth, effective_tier }`。时间与其他 SDK 一样是以整毫秒计的 RFC 3339 时刻；`None` 表示当前时间。同一委托书的 `authority_scope` 中重复的领域（包括根）会导致链被拒绝；领域按精确字符串比较，不做大小写折叠、去除空白或 Unicode 规范化（自 2.13.0 起） |

<a id="admission-dcp_aiv2-specprofilesadmission-unreleased"></a>
<a id="admission-dcp_aiv2-specprofilesadmission"></a>

### 准入（`dcp_ai::v2`，spec/profiles/admission）

判断是否将已验证的 V2 bundle 接受为来自运营方已信任责任主体的证据，可选择遵循 `strict-v1` 配置。信任集合、配置和撤销信息源由运营方指定，绝不从 bundle 或请求中获取。

| 函数 | 说明 |
|----------|-------------|
| `verify_signed_bundle_v2_at(&b, &policy, now_ms)` | 在 `now_ms`（自 Unix 纪元起的毫秒数）运行 `verify_signed_bundle_v2_with_policy`，所有时间检查均使用该值；其他两个验证函数使用系统时钟。返回 `V2VerificationDetails`：`result` 中包含相同的 `V2VerificationResult`，`signer_keys` 列出每个已检查复合签名中各组件解析得到的密钥及其验证结果。`V2VerificationResult` 保持十字段结构，其他两个函数保持原有签名 |
| `PrincipalTrustStore::from_json(&json)` | 加载信任集合（`schemas/v2/principal_trust_set.schema.json`） |
| `resolve_strict_v1_profile(&json)` | 加载 `strict-v1` 配置（`schemas/v2/admission_profile.schema.json`）；`policy()`、`verifier_id()`、`max_session_duration_seconds()` 和 `max_revocation_age_seconds()` 均为只读 |
| `revocation_subjects(&b, &verification)` | 护照中的 `agent_id` 和已验证签名者密钥的已排序 kid，供运营方的撤销信息源使用 |
| `evaluate_admission_v2(&b, &verification, &AdmissionOptions { .. })` | 根据验证结果评估准入，不执行密码学运算或 I/O |
| `admit_signed_bundle_v2(&b, &AdmitOptions { .. })` | 在 `now_ms`（为 `None` 时使用系统时钟）遵循配置中的策略验证；无配置时使用 `policy`，之后进行评估 |

信任集合或配置无法加载、配置没有信任集合、配置与调用方策略同时使用时，均返回 `AdmissionConfigError { code, message }`。`AdmissionResult` 使用 §5.2 中的键序列化（`verified`、`verification`、`principal_trust`、`profile`、`profile_compliance`、`admitted`、`action_authorized`、`recorded_decision`、`trust_set_version`、`errors`）；`action_authorized` 始终为 `false`。配置中的 `verifier_policy` 可以缩小 `accepted_classical_algs` 和 `accepted_pq_algs` 的范围，验证器会执行这些限制；`min_classical`、`min_pq`、`accepted_hash_algs` 和 `max_key_age_days` 固定为默认值。

```rust
// Fragment, inside a function returning a Result: profile_json, trust_set_json, signed_bundle, now_ms and revocation_source come from your application.
use dcp_ai::v2::{
    evaluate_admission_v2, resolve_strict_v1_profile, revocation_subjects, verify_signed_bundle_v2_at,
    AdmissionOptions, PrincipalTrustStore,
};

let profile = resolve_strict_v1_profile(&profile_json)?;
let trust = PrincipalTrustStore::from_json(&trust_set_json)?;
let verification = verify_signed_bundle_v2_at(&signed_bundle, profile.policy(), now_ms);
// Ask the operator's revocation source about these; None when it cannot answer.
let snapshot: Option<serde_json::Value> = revocation_source(&revocation_subjects(&signed_bundle, &verification));
let result = evaluate_admission_v2(
    &signed_bundle,
    &verification,
    &AdmissionOptions { profile: Some(&profile), trust: Some(&trust), revocation: snapshot.as_ref(), now_ms },
)?;
if result.admitted {
    // Authentic evidence from a trusted principal; not an authorization to act.
}
```

<a id="experimental-canonicalization-candidate-dcp-jcs-v2-opt-in-unreleased"></a>
<a id="experimental-canonicalization-candidate-dcp-jcs-v2-opt-in"></a>

### 实验性功能：规范化候选方案 `dcp-jcs-v2`（须显式选择）

非规范性且未激活：`dcp-jcs-v1` 仍是唯一的规范化配置，默认设置、构建器、签名器和验证器均不改变。这些模块在 2.11.0 中仅供调用方显式启用。验证通过的候选 bundle 也不赋予信任或准入资格。设计与契约：[`docs/proposals/canonicalization-candidate`](../../../../docs/proposals/canonicalization-candidate/README.md)（§15 入口处理、§16 路由器、§17 验证器、§18 生成器）。

| 模块 | API |
|---|---|
| `dcp_ai::v2::experimental_candidate_ingress` | `experimental_candidate_ingress(&[u8])`：`CandidateIngressOutcome::Accept { value, canonical, canonical_sha256 }` 或 `Reject { class, offset }` |
| `dcp_ai::v2::experimental_candidate_router` | `CandidateRouter::new(CandidateRouterConfig { transport, accepted_profiles, historical })`；解码器 `HistoricalAdapter::serde_json_from_slice()`，均不是默认选项 |
| `dcp_ai::v2::experimental_candidate_verify` | `CandidateVerifier::new(config)` 和 `verify_at(input, policy, now_ms)` |
| `dcp_ai::v2::experimental_candidate_produce` | `sign_payload(context, &CandidateInput, &CandidateKeys)` 和 `sign_bundle(&BundleParts, &BundleSigner, &BundleOptions)`；输入的域或形式问题返回 `ProduceError::Reject`（在任何签名器运行之前），另有 `Usage`、`Provider` |

```rust
use dcp_ai::providers::{ed25519::Ed25519Provider, ml_dsa_65::MlDsa65Provider};
use dcp_ai::v2::composite_ops::CompositeKeyInfo;
use dcp_ai::v2::crypto_provider::CryptoProvider;
use dcp_ai::v2::experimental_candidate_ingress::{experimental_candidate_ingress, CandidateIngressOutcome};
use dcp_ai::v2::experimental_candidate_produce::{sign_payload, CandidateInput, CandidateKeys};

fn main() {
    // The ingress decides on the original bytes: 1.0 is the integer 1, members are sorted.
    if let Ok(CandidateIngressOutcome::Accept { canonical, .. }) = experimental_candidate_ingress(br#"{"b":1.0,"a":[]}"#) {
        println!("{}", String::from_utf8(canonical).unwrap()); // {"a":[],"b":1}
    }
    if let Ok(CandidateIngressOutcome::Reject { class, offset }) = experimental_candidate_ingress(br#"{"a":1,"a":2}"#) {
        println!("{} {}", class.as_str(), offset); // DUPLICATE_KEY 7
    }

    // A producer signs an artifact from those bytes (hybrid keys, today's composite signature).
    let key = |p: &dyn CryptoProvider| {
        let k = p.generate_keypair().unwrap();
        CompositeKeyInfo { kid: k.kid, alg: p.alg().to_string(), secret_key_b64: k.secret_key_b64, public_key_b64: k.public_key_b64 }
    };
    let keys = CandidateKeys { classical: key(&Ed25519Provider), pq: Some(key(&MlDsa65Provider)) };
    let input = CandidateInput::Bytes(br#"{"intent_id":"intent:1","risk":1.0}"#.to_vec());
    let artifact = sign_payload("DCP-AI.v2.Intent", &input, &keys).unwrap();
    println!("{}", artifact.signed_payload["payload_hash"]); // "sha256:..." of {"intent_id":"intent:1","risk":1}
}
```

<a id="feature-wasm"></a>

### `wasm` 功能

启用 `wasm` 功能后，crate 会暴露 WebAssembly 绑定：

```rust
// Declarations of the wasm-bindgen exports, bodies elided (not runnable)
// Available via wasm-bindgen
fn wasm_verify_signed_bundle(json: &str, pub_key: Option<String>) -> String;
fn wasm_verify_signed_bundle_v2(json: &str, policy_json: Option<String>) -> String; // default policy when None; V1 bundles are rejected under a policy
fn wasm_hash_object(json: &str) -> String;
fn wasm_generate_keypair() -> String;
fn wasm_build_bundle(rpr_json: &str, passport_json: &str, intent_json: &str, policy_json: &str, audit_entries_json: &str, session_nonce: &str) -> String;
fn wasm_sign_bundle(bundle_json: &str, classical_sk_b64: &str, classical_kid: &str, pq_sk_b64: &str, pq_kid: &str) -> String;
```

为 WASM 编译：

```bash
cargo build --target wasm32-unknown-unknown --features wasm
```

<a id="development"></a>

## 开发

```bash
# Build
cargo build

# Tests
cargo test

# Build with WASM
cargo build --features wasm

# Build for WASM target
cargo build --target wasm32-unknown-unknown --features wasm
```

<a id="dependencies"></a>

### 依赖

- `serde` + `serde_json` — 序列化
- `sha2` — SHA-256
- `sha3` — SHA3-256（双哈希链）
- `ed25519-dalek` — Ed25519 密码学
- `fips203` / `fips204` / `fips205` — ML-KEM-768、ML-DSA-65 和 SLH-DSA-192f（FIPS 203 / 204 / 205）
- `rand` — 随机数生成
- `base64` — Base64 编码
- `hex` — 十六进制编码
- `wasm-bindgen`（可选）— WASM 绑定

<a id="license"></a>

## 许可证

Apache-2.0
