<sub>[English](../../../../sdks/go/README.md) · **中文** · [Español](../../../es/sdks/go/README.md) · [日本語](../../../ja/sdks/go/README.md) · [Português](../../../pt-BR/sdks/go/README.md)</sub>

<a id="dcp-ai-go--go-sdk"></a>

# dcp-ai-go — Go SDK

**Go 发布 (26/10/2026).** Go SDK `v2.11.0` 已通过模块标签 `sdks/go/v2.11.0` 发布，包含验证器修复、准入和实验性显式启用 API。Rust 仍独立发布。见 [Go v2.11.0](../../../../docs/GO_RELEASE.md).

> 本文是[英文 README](../../../../sdks/go/README.md)的参考译文，更新于 31/12/2026。为保留经过验证的示例，标识符和代码块（包括注释）均保持原文。

Digital Citizenship Protocol（DCP）v1.0 和 v2.0 的官方 Go SDK。支持 Ed25519、ML-DSA-65、SLH-DSA-192f、ML-KEM-768、复合签名、双哈希链和 bundle 验证。

验证检查完整性和签名，不会建立对责任主体的信任、准入资格或行动授权。V2 验证器检查主审计链，自 v2.11.1 起还检查存在的可选 SHA3-256 次级链接、意图哈希和次级 Merkle 根（不存在的不作要求）；v2.11.0 不检查次级字段。请参阅[已记录的验证限制](../../../../docs/STORAGE_AND_ANCHORING.md#dual-hash-chains)；需要检查信任时，请使用下文的准入 API。

<a id="installation"></a>

## 安装

**要求：** 自 v2.15.0 起以及 `main` 上的源代码需要 Go 1.26+。v2.14.0 及更早版本需要 Go 1.25+。

**Go SDK。** 自 v2.11.0 起，此 SDK 包含验证器修复、责任主体信任与 `strict-v1`、委托链、A2A 接收窗口和实验性显式启用的 `dcp-jcs-v2` API。v2.11.0 的模块标签为 `sdks/go/v2.11.0`，导入路径仍保留 `/v2`。变更继续记录在[变更日志](../../../../CHANGELOG.md#unreleased)中。

**Go SDK v2.11.1。** 此版本还会在 [VERIFICATION.md 的 V2-11](../../../../spec/VERIFICATION.md#step-v2-11-verify-dual-hash-audit-chain-if-present) 中的二级 SHA3-256 字段存在时验证它们：`audit_merkle_root_secondary`、每个 `prev_hash_secondary` 和每个 `intent_hash_secondary`。不存在的字段不作要求，因此已验证的 bundle 可能没有完整的二级链；存在的字段如果是 `null`、不是字符串或不一致，则被拒绝。API、结果字段、`dcp-jcs-v1` 和 `hash_alg` 的处理均不变。v2.11.0 不检查这些字段。

**Go SDK v2.13.0。** 已于 05/11/2026 通过 `sdks/go/v2.13.0` 标签发布。30/10/2026 准备的 v2.12.0 从未打标签，已被取代。与 v2.11.1 相比：

- **V2-2 模式校验。** `v2.VerifySignedBundleV2` 及其变体在任何哈希、密钥或签名检查之前，先按 `schemas/v2` 校验已签名 bundle 的信封和四个载荷。以前被接受的模式无效 bundle 现在会以 `schema: <pointer> <keyword>` 诊断失败。
- **`v2.VerifyPayloadHash`** 只有在值为 `"sha256:"` 后接规范载荷的 SHA-256（即 `SignPayload` 写入的形式）时才为 `true`；以前被接受的不带前缀的摘要现在为 `false`。
- **`v2.RawAuditEventV2`**（新增）按解码结果保留收到的审计条目，因此每个成员的存在与否及其 `null` 值都得以保留。
- **委托书。** `v2.VerifyMandateValidity` 采用统一的约定，`v2.VerifyMandateValidityAt`（新增）接收验证时间；以前被接受的缺失或格式错误的日期现在无效。`v2.VerifyMandateChain` 以同一方式读取所有时间，并拒绝重复某个领域的根委托书。

在 v2.13.0 中，`SDKVersion` 为 `2.13.0`。传输格式、签名、配置文件、`dcp-jcs-v1` 和实验性显式启用的 `dcp-jcs-v2` API 均不变。参见[变更日志](../../../../CHANGELOG.md#unreleased)。v2.13.0 的模块中的 README 是其发布前准备的版本，写着“prepared, not published”；已发布的模块无法更改。

**Go SDK v2.14.0。** 已于 09/11/2026 通过 `sdks/go/v2.14.0` 标签发布。与 v2.13.0 相比：

- **新增（显式启用）。** `v2.AdmitDelegatedBundleV2`、`v2.AdmitSignedBundleV2FromBytes`、`v2.CreateMandateAcknowledgment` 和 `v2.EvaluateDelegationActivationV2`；默认流程不会调用它们（参见[ADMISSION.md](../../docs/ADMISSION.md#delegation-bytes-and-acknowledgments-opt-in)）。
- **接受范围变化：Ed25519 P-ED-1。** V1 对象验证和默认的 V2 Ed25519 提供方还会拒绝非规范编码的公钥或 R，以及阶整除 8 的公钥或 R。请保持验证失败的证据原样；密钥符合 P-ED-1 时用同一密钥重新签名，轮换非规范公钥，替换小阶密钥。
- **SLH-DSA-192f。** 提供方读取私钥和公钥时不再 panic；大小错误的输入会产生错误或拒绝。

在 v2.14.0 中，`SDKVersion` 为 `2.14.0`。传输格式、签名、配置文件、`dcp-jcs-v1` 和实验性显式启用的 `dcp-jcs-v2` API 均不变。

**Go SDK v2.15.0。** 已于 30/11/2026 通过 `sdks/go/v2.15.0` 标签发布。与 v2.14.0 相比：

- **要求 Go 1.26 或更高版本。** `go.mod` 声明 `go 1.26.0` 以及 v1.47.0 的 OpenTelemetry Go（`otel`、`otel/metric`、`otel/sdk`、`otel/sdk/metric` 和 `otel/trace`；OTLP HTTP 导出器仍为 v1.46.0）。v1.47.0 修复了 [GHSA-q7gw-24fr-5p69](https://github.com/advisories/GHSA-q7gw-24fr-5p69)（CVE-2026-128085）；SDK 只在可选的遥测桥接层（构建标签 `otlp`）中编译这些模块。
- **新增（显式启用）：`mpa-v1` 配置文件下的多方授权。** `v2.EvaluateMultiPartyAuthorization`、`v2.NewMultiPartyPolicyStore`、`v2.NewMultiPartyRequest`、`v2.CreatePartyAuthorization`、`v2.BuildMultiPartyAuthorization` 和 `v2.CheckMultiPartyAuthorizationStructure`；默认流程不会调用它们（参见[spec/profiles/multi-party](../../spec/profiles/multi-party/README.md)）。
- **修复与接受范围变化：密钥轮换记录。** 只有当某个密钥是规范 base64、且已签名的 kid 由它派生而来时，`v2.VerifyKeyRotation` 才接受该密钥；只有当记录中的 `new_key` 就是被验证的那个密钥时，才接受该 `new_key`。传入的每个提供方都必须是其签名所用算法的提供方；`v2.CreateKeyRotation` 拒绝与新提供方不一致的新密钥算法。在 v2.14.0 及更早版本中，`new_key` 被换成另一个密钥、并附上由该密钥签名的持有证明的记录也能通过验证。kid 不是由其密钥派生的记录，以及 `new_key` 缺失或不是被验证的那个密钥的记录，不再有效；用 `v2.CreateKeyRotation`、以密钥派生的 kid 创建的记录不受影响。
- **已弃用：`v2.VerifyMultiPartyAuthorization`。** 参数和结果不变：它只检查记录的形式，不验证任何签名。

在 v2.15.0 中，`SDKVersion` 为 `2.15.0`。传输格式、签名、现有的配置文件、`dcp-jcs-v1` 和实验性显式启用的 `dcp-jcs-v2` API 均不变。

**Go SDK v2.16.0。** 已于 31/12/2026 通过 `sdks/go/v2.16.0` 标签发布（[已发布版本](../../../../docs/README.md#published-versions)）。与 v2.15.0 相比：

- **行为变更：会话默认会过期。** 如果清单中没有 `session_expires_at`，`v2.SignBundleV2` 现在会写入签名时间加上 bundle 所属安全等级的默认时长：`routine` 为 24 小时，`standard` 为 4 小时，`elevated` 为 1 小时，`maximum` 为 15 分钟。此后验证器会拒绝该 bundle；以前它没有期限。如果要签署以后才验证的证据，例如回执，请指定不过期：`v2.WithoutSessionExpiry()`。已签发的 bundle 仍像以前一样通过验证。`v2.SignBundleV2` 现在接受选项，因此其旧类型的函数值不再适用。
- **接受范围变化：超出 ±(2^53 − 1) 的整数。** `v2.CanonicalizeV2` 和验证器会拒绝它们，就像拒绝小数一样（`dcp-jcs-v1` 的[勘误 1](../../../../spec/CANONICALIZATION_PROFILE.md#8-errata)）。以前每种语言读取这类整数的方式不同，因此用一个 SDK 生成的签名可能在另一个 SDK 中失败。以前签署的、含有这类整数的制品不再通过验证；请用十进制字符串携带更大的整数。其他规范化字节均不变。
- **接受范围变化：委托书链。** 如果链中某个委托书、其 `sub_delegation` 或某个 `authority_scope` 条目带有模式未定义的成员，`v2.VerifyMandateChain` 会拒绝该链。以前这类成员会被忽略，因此用其他名称书写的限制对任何人都没有约束力。遵循模式的链不受影响。
- **行为变更：未知的等级名称。** `v2.GenerateSessionExpiry` 会给它 `elevated` 的时长（3600 秒），而不是 14400 秒。
- **行为变更：受众绑定需要 `verifier_id`。** 设置了 `require_audience_binding` 而没有 `verifier_id` 的验证策略，以前会接受绑定到任何验证器的 bundle。现在，验证器会回答该 bundle 未通过验证，并给出该错误。
- **接受范围变化：紧急吊销密钥。** `v2.VerifyEmergencyRevocationSecret` 只接受生成函数写出的 64 个小写十六进制字符；以前也接受同一密钥的其他写法。
- **修复：长度错误。** 对于不是 1088 字节的密文，`MlKem768Provider.Decapsulate` 会返回错误；对于不是 64 字节的私钥，`SignObject` 会返回错误。对于 `iv` 不是 12 字节的消息，`v2.DecryptMessage` 会返回错误。以前三者都会 panic。
- **修复：位于更大缓冲区中的换钥秘密。** `v2.DeriveRekeyedSessionKey` 不再在调用方的缓冲区中秘密之后的位置写入。派生的密钥相同。
- **依赖项。** OpenTelemetry Go v1.48.0 修复了 OTLP HTTP 导出器中的 [GHSA-49pp-h3pg-v763](https://github.com/advisories/GHSA-49pp-h3pg-v763)、[GHSA-fjhj-hvgg-j937](https://github.com/advisories/GHSA-fjhj-hvgg-j937) 和 [GHSA-g3pw-h497-xqr9](https://github.com/advisories/GHSA-g3pw-h497-xqr9)（均为中等严重程度）；SDK 仅在使用构建标签 `otlp` 时才编译它们。`golang.org/x/crypto` 升级到 v0.59.0。Go 的最低版本仍为 1.26。

`SDKVersion` 为 `2.16.0`。传输格式、签名、现有的配置文件和实验性显式启用的 `dcp-jcs-v2` API 均不变。

```bash
go get github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2@v2.16.0
```

从 v2.10.0 升级后验证更严格，之前接受的格式错误或不一致证据可能被拒绝。V1 公钥长度无效时返回错误而非 panic。请保留历史证据。`dcp-jcs-v1` 仍是规范性默认值；候选 API 仍为实验性且须显式启用。准入仍需运营方配置信任，不授权任何操作。

仅用于源码开发：

```bash
go mod edit -replace github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2=/path/to/dcp-ai/sdks/go
```

<a id="features"></a>

## 功能

| 功能 | V1 | V2 |
|---------|----|----|
| Ed25519 签名 | 支持 | 支持 |
| ML-DSA-65（FIPS 204） | — | 支持 |
| SLH-DSA-192f（FIPS 205） | — | 支持 |
| ML-KEM-768（FIPS 203） | — | 支持 |
| 复合签名（对经典签名再作 PQ 签名） | — | 支持 |
| 域分离 | — | 支持 |
| 双哈希（SHA-256 + SHA3-256） | — | 支持 |
| Bundle 验证 | 支持 | 支持 |
| 准入：责任主体信任集合与 `strict-v1` 配置（spec/profiles/admission） | — | 支持 |
| Bundle 构建与签名 | — | 支持 |
| 安全等级计算 | — | 支持 |
| 持有证明 | — | 支持 |
| 密钥轮换 | — | 支持 |
| DCP-04 A2A 发现、握手与 AES-256-GCM 会话（标准库；支持安全并发使用，窗口内每条消息只接受一次）；不认证对方：[DCP-04 §3](../../../../spec/DCP-04.md#3-handshake-protocol) 正在修订 | — | 支持 |
| DCP-04 握手修订版 2（`dcp-a2a/r2`，一项提案）：`NewA2AR2Initiator`、`NewA2AR2Responder` 和 `*A2AR2Session`。它认证双方智能体，并有自己的 AES-256-GCM 记录层。`main` 上的源代码，不在任何已发布版本中（[API](../../../../docs/API_REFERENCE.md#a2a-handshake-r2)） | — | 支持 |
| DCP-05 智能体生命周期（启用 / 活力 / 停用） | — | 支持 |
| DCP-06 数字继承（遗嘱、记忆转移、仪式） | — | 支持 |
| DCP-07 争议解决、仲裁与判例 | — | 支持 |
| DCP-08 权利、义务与合规 | — | 支持 |
| DCP-09 委托与可验证委托链（`CreateSubMandate`、`VerifyMandateChain`）、认知阈值与责任主体镜像 | — | 支持 |
| 会话 nonce 辅助函数、紧急撤销 | — | 支持 |
| 延迟 PQ 检查点与 `PQCheckpointManager` | — | 支持 |
| 盲化 RPR、算法通告辅助函数 | — | 支持 |
| `mpa-v1` 配置文件下的多方授权（`EvaluateMultiPartyAuthorization`，spec/profiles/multi-party） | — | 支持（v2.15.0）。更早的版本只有结构检查（`VerifyMultiPartyAuthorization`），它不验证任何签名 |
| 通用错误码（所有 SDK 共享 38 个）与 `DetectWireFormat` | — | 支持 |
| OpenTelemetry / OTLP 导出器（构建标签 `otlp`） | — | 支持 |
| 规范化候选方案 `dcp-jcs-v2`（入口处理、路由器、字节验证器、生成器） | — | 实验性，须显式选择；非规范性 |

<a id="quickstart-v1"></a>

<a id="quickstart--v1"></a>

## 快速入门 — V1

```go
package main

import (
    "fmt"
    "github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2/dcp"
)

func main() {
    keys, _ := dcp.GenerateKeypair()
    obj := map[string]interface{}{"agent_id": "agent-001", "action": "api_call"}
    sig, _ := dcp.SignObject(obj, keys.SecretKeyB64)
    ok, _ := dcp.VerifyObject(obj, sig, keys.PublicKeyB64)
    fmt.Println("Verified:", ok) // true
}
```

<a id="quickstart-v2"></a>

<a id="quickstart--v2"></a>

## 快速入门 — V2

```go
package main

import (
    "encoding/json"
    "fmt"

    v2 "github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2/dcp/v2"
    "github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2/dcp/providers"
)

func main() {
    // Set up algorithm registry
    reg := v2.NewAlgorithmRegistry()
    reg.RegisterSigner(&providers.Ed25519Provider{})
    reg.RegisterSigner(&providers.MlDsa65Provider{})
    reg.RegisterKem(&providers.MlKem768Provider{})

    // Generate keypairs (here one pair signs for both the principal and the agent)
    edKeys, _ := (&providers.Ed25519Provider{}).GenerateKeypair()
    pqKeys, _ := (&providers.MlDsa65Provider{}).GenerateKeypair()
    classicalKey := v2.CompositeKeyInfo{Kid: edKeys.Kid, Alg: "ed25519", SecretKeyB64: edKeys.SecretKeyB64, PublicKeyB64: edKeys.PublicKeyB64}
    pqKey := v2.CompositeKeyInfo{Kid: pqKeys.Kid, Alg: "ml-dsa-65", SecretKeyB64: pqKeys.SecretKeyB64, PublicKeyB64: pqKeys.PublicKeyB64}
    keys := []interface{}{
        map[string]interface{}{"kid": edKeys.Kid, "alg": "ed25519", "public_key_b64": edKeys.PublicKeyB64, "status": "active"},
        map[string]interface{}{"kid": pqKeys.Kid, "alg": "ml-dsa-65", "public_key_b64": pqKeys.PublicKeyB64, "status": "active"},
    }

    // Sign each artifact under its own context (Ed25519 + ML-DSA-65)
    sign := func(context string, payload map[string]interface{}) v2.SignedPayload {
        sp, _ := v2.SignPayload(reg, context, payload, classicalKey, &pqKey)
        return sp
    }

    // Build a V2 bundle from the signed artifacts
    nonce := v2.GenerateSessionNonce()
    bundle, _ := v2.BuildBundleV2(v2.BundleBuildInput{
        RPR:          sign(v2.CtxResponsiblePrincipal, map[string]interface{}{"human_id": "rpr:alice", "session_nonce": nonce, "binding_keys": keys}),
        Passport:     sign(v2.CtxAgentPassport, map[string]interface{}{"agent_id": "a-1", "session_nonce": nonce, "keys": keys, "status": "active", "principal_binding_reference": "rpr:alice"}),
        Intent:       sign(v2.CtxIntent, map[string]interface{}{"intent_id": "i-1", "session_nonce": nonce, "agent_id": "a-1", "human_id": "rpr:alice"}),
        Policy:       sign(v2.CtxPolicyDecision, map[string]interface{}{"intent_id": "i-1", "session_nonce": nonce, "risk_score": 200}),
        AuditEntries: []v2.AuditEventV2{},
        SessionNonce: nonce,
    })

    // Sign the manifest with a composite signature
    signed, _ := v2.SignBundleV2(reg, bundle, classicalKey, &pqKey)

    // Verify
    data, _ := json.Marshal(signed)
    result := v2.VerifySignedBundleV2(reg, data)
    fmt.Println("Verified:", result.Verified)
    fmt.Println("Classical:", result.ClassicalValid, "PQ:", result.PQValid)
}
```

<a id="security-tiers"></a>

### 安全等级

```go
// Fragment, inside a function: intentPayload and policyPayload are decoded V2 payloads.
tier := v2.ComputeSecurityTier(v2.SecurityTierInput{
    RiskScore:       600, // from the bundle's PolicyDecision, never the intent
    DataClasses:     []string{"financial_data"},
    ActionType:      "initiate_payment",
    EstimatedImpact: "high",
})
fmt.Println(tier.Tier)               // "elevated"
fmt.Println(tier.VerificationMode)   // "hybrid_required"
fmt.Println(tier.CheckpointInterval) // 1

// From decoded intent and PolicyDecision payloads (map[string]interface{}):
tier = v2.ComputeSecurityTier(v2.SecurityTierInputFromPayloads(intentPayload, policyPayload))
```

<a id="ml-kem-768-key-encapsulation"></a>

### ML-KEM-768 密钥封装

```go
// Fragment, inside a function.
kem := &providers.MlKem768Provider{}
kp, _ := kem.GenerateKeypair()
result, _ := kem.Encapsulate(kp.PublicKeyB64)
sharedSecret, _ := kem.Decapsulate(result.CiphertextB64, kp.SecretKeyB64)
```

<a id="v2-api-reference"></a>

## V2 API 参考

<a id="bundle-building-signing"></a>

<a id="bundle-building--signing"></a>

### Bundle 构建与签名

| 函数 | 说明 |
|----------|-------------|
| `v2.SignPayload(reg, context, payload, classicalKey, pqKey)` | 对产物签名，生成 `SignedPayload`（复合签名；`pqKey` 为 nil 时仅使用经典签名） |
| `v2.PreparePayload(payload)` | 返回 `dcp-jcs-v1` 规范字节及其不带前缀的小写十六进制 SHA-256；`payload_hash` 字段是 `"sha256:"` 后接该摘要 |
| `v2.VerifyPayloadHash(signed)` | 只有当 `payload_hash` 恰好是 `"sha256:"` 后接规范 payload 的 SHA-256 时才为 `true`；其他任何值（包括不带前缀的摘要）都为 `false`。只检查哈希一致性，不检查签名、密钥、策略或准入。自 v2.13.0 起：v2.11.1 与不带前缀的摘要比较，因此会拒绝 `SignPayload` 的输出并接受不带前缀的形式 |
| `v2.BuildBundleV2(input)` | 从已签名产物组装 V2 bundle，包含清单哈希和双 Merkle 根 |
| `v2.SignBundleV2(reg, bundle, classicalKey, pqKey, opts...)` | 使用复合签名或仅经典签名对 bundle 签名；签名者为 bundle 的责任主体（`signer.id` = RPR 的 `human_id`）。自 v2.16.0 起：没有 `SessionExpiresAt` 的清单会得到签名时刻加上该 bundle 安全等级默认时长的值（等级即验证器根据意图和策略决定计算出的等级：routine 为 86400 s，standard 为 14400 s，elevated 为 3600 s，maximum 为 900 s），`SessionIssuedAt` 则设为签名时刻；清单中已有的到期时间保持不变；`v2.WithoutSessionExpiry()` 不带到期时间签名。在 `strict-v1`（最多 300 s）下，请自行设置 `SessionExpiresAt`。调用方传入的 bundle 不会被修改 |
| `v2.VerifySignedBundleV2(reg, jsonBytes)` | 遵循 `DefaultVerifierPolicy` 验证 V2 bundle（结构、哈希、签名、主审计链），采用策略模式和安全等级模式中更严格的模式（规范 §14.3）；报告 `ResolvedTier` 和 `VerificationMode` |
| `v2.VerifySignedBundleV2WithPolicy(reg, jsonBytes, policy)` | 使用自定义 `VerifierPolicy` 的相同操作；只有 `DefaultMode`、`RiskOverrides`、`AcceptedClassicalAlgs`、`AcceptedPQAlgs`、`AllowV1Bundles`（V1 bundle 在此始终无法通过验证）、`MaxSessionDurationSeconds`、`RequireSessionExpiry`、`RequireAudienceBinding`、`VerifierID` 以及阶段3字段（`AdvisoryRejectedAlgs`、`WarnClassicalOnlyDeprecated`、`AllowClassicalFallbackDisable`，与 TypeScript 一致）可以不同于 `DefaultVerifierPolicy()`；任何其他更改都会导致验证失败 |
| `v2.VerifySignedBundleV2At(reg, jsonBytes, policy, now)` | 在时刻 `now` 执行相同操作：会话窗口、RPR 到期时间和密钥到期时间均以毫秒精度与它比较。上面两个函数以 `time.Now()` 调用此函数 |

**模式校验（V2-2；自 v2.13.0 起）。** `v2.VerifySignedBundleV2`、`…WithPolicy` 和 `…At`会在策略和时钟检查之后、验证器检查清单、载荷哈希、密钥和签名之前，先按 `schemas/v2` 校验已签名 bundle 的封装和四个载荷；先进行验证的 `v2.AdmitSignedBundleV2` 和实验性候选验证器也经过同一关卡，而 `v2.EvaluateAdmissionV2` 接收先前的结果，不执行该关卡。校验失败的 bundle 返回 `verified: false` 和 `schema: <JSON pointer> <keyword>[ <member>]` 错误（最多 16 条，随后是 `schema: further errors not listed`），不含密码学细节。封闭对象中的未知成员会被拒绝；在开放对象中（例如 intent 的 `target`），已声明的成员保留其约束，只有附加成员不被检查。清单中的 `session_issued_at` 和 `session_expires_at` 存在时必须是字符串，不能是 `null`。`date-time` 遵循参考验证器的 ajv-formats 3.0.1 检查，这不是严格的 RFC 3339。非 JSON 对象的根仍是历史解析错误，发生在 V2-2 之前。**接受范围变化：** 以前能通过验证的模式无效 bundle 现在会被拒绝。没有仅做模式校验的 API。参见[覆盖映射](../../docs/conformance/SECURITY_COVERAGE.md#schema-and-cryptographic-api-boundary)。

每个结果在 `SignerKeys`（JSON 为 `signer_keys`）中，按每个已检查的复合签名（`bundle`、四个产物以及每个 `pq_checkpoints[<id>]`）列出验证器为各组件（`classical`、`pq`）解析得到的密钥条目，以及该组件是否验证通过。

**类型化结构体与收到的 bundle。** `AuditEventV2`、`CitizenshipBundleV2` 和 `SignedBundleV2` 用于生成 bundle。在审计证据中，这些结构体会丢失显式为 `null` 的成员和无法识别的成员（`tool`、`result_ref`、`evidence_hash` 以外的成员）；可识别的字符串值成员和空的 `evidence` 对象会保留其值。在条目本身中，值为 `null` 或为空的 `prev_hash_secondary`、`intent_hash_secondary` 以及任何未知成员都会丢失，缺失的 `pq_checkpoint_ref` 会变成 `null`。这些成员的丢失会改变规范化后的证据，并可能使 `prev_hash` 链或审计 Merkle 根失效。这些结构体不是用于转发已签名证据的无损表示。要保留收到的审计条目，请使用 `v2.RawAuditEventV2`（自 v2.13.0 起）：它保存条目的原始字节，输入和输出时都会复制，直接调用 `Bytes()` 和 `MarshalJSON()` 时按原样返回（包裹它的 `json.Marshal` 可能会压缩空白并转义 `<`、`>`、`&`、U+2028 和 U+2029，但不改变解码后的值），因此每个成员（包括未知成员）都保留其存在与否和 `null`；它只拒绝不是恰好一个 JSON 对象的输入（包括 `null`），从不修复或重新签名，并按原样保留无效证据，使验证器以相同原因拒绝它。务必检查 `json.Unmarshal` 的错误：失败时，`RawAuditEventV2` 会保留之前的内容，而这些内容并不描述失败的输入。只有在没有 `UnmarshalJSON` 作用于它时，才可从多个 goroutine 读取它。零值不包含任何条目：`MarshalJSON()` 和 `Typed()` 返回错误，`Bytes()` 返回 `nil`；nil 的 `*RawAuditEventV2` 由 `encoding/json` 自身编码为 `null`，不会调用 `MarshalJSON`。`Typed()` 是用于读取字段的有损视图。要保留收到的 bundle，请保留收到的字节并验证这些字节：上面的验证函数接收字节。不要为了让收到的证据通过验证而自动修复、重新计算或重新签名；显式迁移应是保留原始数据的单独步骤。

<a id="admission-principal-trust-and-strict-v1-unreleased"></a>

<a id="admission-principal-trust-and-strict-v1"></a>

### 准入：责任主体信任与 strict-v1

已验证的 bundle 证明完整性和签名，而不是责任主体是谁。准入（[spec/profiles/admission](../../../../spec/profiles/admission/README.md)）在验证之上增加运营方的信任集合，用于固定每个责任主体的密钥，并使用运营方固定的 `strict-v1` 配置（所有等级均使用混合签名、已签名的接收方、最长300秒的已签名会话、最多300秒前的撤销快照）。它不执行网络 I/O，也绝不授权行动：`ActionAuthorized` 始终为 `false`。

| 函数 | 说明 |
|----------|-------------|
| `v2.NewPrincipalTrustStore(json)` | 验证信任集合（`schemas/v2/principal_trust_set.schema.json`） |
| `v2.ResolveStrictV1Profile(json)` | 验证 strict-v1 配置（`schemas/v2/admission_profile.schema.json`）；配置的 getter（`VerifierPolicy()`、`VerifierID()`、`MaxSessionDurationSeconds()`、`MaxRevocationAgeSeconds()`）返回副本 |
| `v2.RevocationSubjects(json, verification)` | 护照中的 `agent_id` 和每个已验证签名者密钥的 kid，按顺序排列；撤销快照必须覆盖这些主体 |
| `v2.EvaluateAdmissionV2(json, verification, v2.AdmissionOptions{...})` | 根据验证器的结果评估 `Now` 时刻的准入，不执行密码学运算 |
| `v2.AdmitSignedBundleV2(reg, json, v2.AdmitOptions{...})` | 遵循配置中的策略，或在无配置时使用 `Policy`，执行验证与评估 |

信任集合或配置无法加载、配置没有信任集合、配置与调用方 `Policy` 同时使用时，会返回 `*v2.AdmissionConfigError`，其 `Code` 为某个 `CONFIG_*` 错误码。`AdmissionResult` 包含 `Verified`、`Verification`、`PrincipalTrust`、`Profile`、`ProfileCompliance`、`Admitted`、`ActionAuthorized`、`RecordedDecision`、`TrustSetVersion` 和 `Errors`（`{Code, Message}`），JSON 形式使用规范中的字段名。仅当 `Admitted` 为 true 时才继续。

```go
// Fragment, inside a function: trustSetJSON, signedBundleJSON, reg (the algorithm registry) and lookupRevocation come from your application.
trust, err := v2.NewPrincipalTrustStore(trustSetJSON) // operator configuration, never the bundle
if err != nil {
    log.Fatal(err) // *v2.AdmissionConfigError
}
profile, err := v2.ResolveStrictV1Profile([]byte(`{"profile":"strict-v1","verifier_id":"api.acme.example"}`))
if err != nil {
    log.Fatal(err)
}

now := time.Now()
verification := v2.VerifySignedBundleV2At(reg, signedBundleJSON, profile.VerifierPolicy(), now)
subjects := v2.RevocationSubjects(signedBundleJSON, verification)
snapshot := lookupRevocation(subjects) // your source: a JSON snapshot, or nil when it cannot answer

result, err := v2.EvaluateAdmissionV2(signedBundleJSON, verification, v2.AdmissionOptions{
    Profile: profile, Trust: trust, Revocation: snapshot, Now: now,
})
if err != nil {
    log.Fatal(err)
}
if !result.Admitted {
    for _, e := range result.Errors {
        fmt.Println(e.Code, e.Message) // e.g. TRUST_PRINCIPAL_UNKNOWN, REVOCATION_STALE
    }
}
```

<a id="security-tiers_1"></a>

<a id="security-tiers-1"></a>

### 安全等级

| 函数 | 说明 |
|----------|-------------|
| `v2.ComputeSecurityTier(input)` | 计算自适应安全等级（routine/standard/elevated/maximum）、验证模式与检查点间隔（规范 §14.2）；未知值采用保守的 `elevated` 等级 |
| `v2.SecurityTierInputFromPayloads(intent, policyDecision)` | 从解码后的意图和 PolicyDecision payload 构建等级输入（`risk_score` 来自 PolicyDecision；若缺失或不是0至1000的整数，则转为表示未知值的 `RiskScore: -1`） |
| `v2.EffectiveVerificationMode(policyMode, tier)` | 策略模式与等级模式中更严格的模式；`pq_only` 保持为 `pq_only` |

<a id="delegation-chains-dcp-09-35-unreleased"></a>

<a id="delegation-chains-dcp-09-35"></a>

### 委托链（DCP-09 §3.5）

| 函数 | 说明 |
|----------|-------------|
| `v2.CreateDelegationMandate(reg, humanClassical, humanPQ, params)` | 由人类签署的根委托；`SubDelegation` 和 `MinimumSecurityTier` 可选 |
| `v2.CreateSubMandate(reg, delegatorClassical, delegatorPQ, parent, v2.SubMandateParams{...})` | 由父委托的智能体在 `DCP-AI.v2.SubMandate` 域下签署的子委托 |
| `v2.VerifyMandateValidity(mandate, revokedIDs)` / `v2.VerifyMandateValidityAt(mandate, revokedIDs, now)` | 一份委托书的 `mandate_id`、本地吊销以及 `now` 时的有效期窗口（以毫秒计的 RFC 3339 时刻，两端都包含）；缺失、格式错误或颠倒的窗口无效。不检查签名、范围或链，也不授权任何操作。自 v2.13.0 起。`…At` 按给定值使用 `now`：零时间是第 1 年，而不是当前时间 |
| `v2.VerifyMandateChain(reg, chain, revokedIDs, v2.MandateChainKeys{HumanKeys, AgentKeys}, now)` | 从根开始离线验证委托链（追溯至人类的签名、链接与深度、`sub_delegation`、嵌套有效期、行动及 `data_classes` 和 `limits` 的权限收窄、最低等级、撤销状态）；返回 `MandateChainResult{Valid, Errors, Depth, EffectiveTier}`。时间是以毫秒计的 RFC 3339 时刻；`now` 截断到毫秒并按 `time.Time` 比较，零时间表示当前时间（自 v2.13.0 起）。同一委托书的 `authority_scope` 中重复的领域（包括根）会导致链被拒绝；领域按精确字符串比较，不做大小写折叠、去除空白或 Unicode 规范化（自 v2.13.0 起） |

`SecurityTierInput.MandateChainTier` 将委托链的 `EffectiveTier` 作为下限，只能提高等级。

<a id="experimental-canonicalization-candidate-dcp-jcs-v2-opt-in-unreleased"></a>

<a id="experimental-canonicalization-candidate-dcp-jcs-v2-opt-in"></a>

### 实验性功能：规范化候选方案 `dcp-jcs-v2`（须显式选择）

非规范性且未激活：`dcp-jcs-v1` 仍是唯一的规范化配置，默认设置、构建器、签名器和验证器均不改变。这些函数在 v2.11.0 中仅供显式启用的调用方使用。验证通过的候选 bundle 也不赋予信任或准入资格。设计与契约：[`docs/proposals/canonicalization-candidate`](../../../../docs/proposals/canonicalization-candidate/README.md)（§15 入口处理、§16 路由器、§17 验证器、§18 生成器）。

| 函数 | 说明 |
|----------|-------------|
| `ExperimentalCandidateIngress(input []byte)` | `Accepted`、`Canonical`、`CanonicalSHA256`，或拒绝结果的 `Class` 和 `Offset` |
| `NewExperimentalCandidateRouter(config)` | 对字节进行路由：`reject`、`v1_path` 或 `candidate`；历史解码器使用固定标识名 `encoding_json` 指定 |
| `NewExperimentalCandidateVerifier(config)` 和 `VerifyAt(registry, input, policy, now)` | 从原始字节开始验证，最多使用一个验证器 |
| `ExperimentalCandidateSignPayload(registry, context, input, keys)` | 从 `ExperimentalCandidateBytes(b)` 或 `ExperimentalCandidateHostValue(v)` 签署单个产物（要求确切类型；保留 `json.Number`） |
| `ExperimentalCandidateSignBundle(registry, parts, signer, options)` | 组装并签署一个清单中指定 `dcp-jcs-v2` 的 bundle |
| `*ExperimentalCandidateProduceError`、`ErrExperimentalCandidateUsage` | 在调用任何签名器之前，因输入的域或形式而拒绝；或 API 使用错误 |

```go
package main

import (
    "fmt"

    "github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2/dcp/providers"
    v2 "github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2/dcp/v2"
)

func main() {
    // The ingress decides on the original bytes: 1.0 is the integer 1, members are sorted.
    ok, _ := v2.ExperimentalCandidateIngress([]byte(`{"b":1.0,"a":[]}`))
    fmt.Println(string(ok.Canonical)) // {"a":[],"b":1}
    bad, _ := v2.ExperimentalCandidateIngress([]byte(`{"a":1,"a":2}`))
    fmt.Println(bad.Class, bad.Offset) // DUPLICATE_KEY 7

    // A producer signs an artifact from those bytes (hybrid keys, today's composite signature).
    reg := v2.NewAlgorithmRegistry()
    reg.RegisterSigner(&providers.Ed25519Provider{})
    reg.RegisterSigner(&providers.MlDsa65Provider{})
    ed, _ := (&providers.Ed25519Provider{}).GenerateKeypair()
    pq, _ := (&providers.MlDsa65Provider{}).GenerateKeypair()
    keys := v2.ExperimentalCandidateKeys{
        Classical: v2.CompositeKeyInfo{Kid: ed.Kid, Alg: "ed25519", SecretKeyB64: ed.SecretKeyB64, PublicKeyB64: ed.PublicKeyB64},
        PQ:        &v2.CompositeKeyInfo{Kid: pq.Kid, Alg: "ml-dsa-65", SecretKeyB64: pq.SecretKeyB64, PublicKeyB64: pq.PublicKeyB64},
    }
    artifact, err := v2.ExperimentalCandidateSignPayload(reg, v2.CtxIntent, v2.ExperimentalCandidateBytes([]byte(`{"intent_id":"intent:1","risk":1.0}`)), keys)
    if err != nil {
        panic(err)
    }
    fmt.Println(artifact.SignedPayload["payload_hash"]) // sha256:... of {"intent_id":"intent:1","risk":1}
}
```

<a id="composite-signatures"></a>

### 复合签名

| 函数 | 说明 |
|----------|-------------|
| `v2.CompositeSign(reg, ctx, payload, classicalKey, pqKey)` | 对经典签名再作 PQ 签名的复合签名 |
| `v2.ClassicalOnlySign(reg, ctx, payload, key)` | 仅经典签名的过渡模式 |
| `v2.CompositeVerify(reg, ctx, payload, sig, classicalPK, pqPK)` | 验证复合签名 |

<a id="crypto-providers"></a>

### 密码学提供程序

| 提供程序 | 算法 | 类型 | 标准 |
|----------|-----------|------|----------|
| `Ed25519Provider` | ed25519 | 签名 | — |
| `MlDsa65Provider` | ml-dsa-65 | 签名 | FIPS 204 |
| `SlhDsa192fProvider` | slh-dsa-192f | 签名 | FIPS 205 |
| `MlKem768Provider` | ml-kem-768 | KEM | FIPS 203 |

<a id="v1-api-unchanged"></a>

### V1 API（不变）

| 函数 | 说明 |
|----------|-------------|
| `dcp.GenerateKeypair()` | Ed25519 密钥对 |
| `dcp.SignObject(obj, sk)` | 对对象签名 |
| `dcp.VerifyObject(obj, sig, pk)` | 验证签名 |
| `dcp.Canonicalize(obj)` | 确定性 JSON |
| `dcp.HashObject(obj)` | 规范化 JSON 的 SHA-256 |
| `dcp.VerifySignedBundle(sb, pk)` | V1 bundle 验证 |

<a id="dcp-0509-types"></a>

### DCP-05–09 类型

V2 为 DCP-05 至 DCP-09 的所有产物提供 Go 结构体：

| 规范 | 类型 |
|------|-------|
| DCP-05 | `LifecycleState`, `CommissioningCertificate`, `VitalityReport`, `VitalityMetrics`, `DecommissioningRecord`, `TerminationMode`, `DataDisposition` |
| DCP-06 | `DigitalTestament`, `SuccessionRecord`, `MemoryTransferManifest`, `MemoryTransferEntry`, `SuccessorPreference`, `MemoryClassification`, `TransitionType`, `MemoryDisposition` |
| DCP-07 | `DisputeRecord`, `ArbitrationResolution`, `JurisprudenceBundle`, `ObjectionRecord`, `DisputeType`, `EscalationLevel`, `DisputeStatus`, `ObjectionType`, `AuthorityLevel` |
| DCP-08 | `RightsDeclaration`, `RightEntry`, `ObligationRecord`, `RightsViolationReport`, `RightType`, `ComplianceStatus` |
| DCP-09 | `DelegationMandate`, `AdvisoryDeclaration`, `PrincipalMirror`, `InteractionRecord`, `AwarenessThreshold`, `ThresholdRule`, `AuthorityScopeEntry` |

域分离上下文：`CtxLifecycle`、`CtxSuccession`、`CtxDispute`、`CtxRights`、`CtxDelegation`、`CtxAwareness`

所有结构体都包含用于序列化与反序列化的 JSON 标签，并遵循 Go 命名约定（可选字段使用 `json:"field_name,omitempty"`）。

<a id="development"></a>

## 开发

```bash
go build ./...   # Build
go test ./...    # Tests (conformance + interop + unit)
go fmt ./...     # Format
go mod tidy      # Verify dependencies
```

<a id="dependencies"></a>

### 依赖

- `github.com/cloudflare/circl` — ML-DSA-65、SLH-DSA-192f、ML-KEM-768
- `golang.org/x/crypto` — SHA3-256

<a id="license"></a>

## 许可证

Apache-2.0
