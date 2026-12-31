<sub>[English](../../../../sdks/wasm/README.md) · **中文** · [Español](../../../es/sdks/wasm/README.md) · [日本語](../../../ja/sdks/wasm/README.md) · [Português](../../../pt-BR/sdks/wasm/README.md)</sub>

# @dcp-ai/wasm — WebAssembly SDK v2.0

> 本文是[英文 README](../../../../sdks/wasm/README.md)的参考译文，更新于 31/12/2026。为保留已测试的示例，标识符和代码块（包括注释）保持原样。

这是用于 Digital Citizenship Protocol（DCP）v2.0 的 WebAssembly 模块，由 Rust SDK 编译而成。它提供后量子复合签名、混合密钥生成、ML-KEM-768 密钥封装、双哈希、bundle 构建与验证以及安全等级计算。所有功能都可直接在浏览器或 Node.js 中运行，无需服务器。

<a id="installation"></a>

## 安装

**已发布到 npm（2026 年 10 月 26 日）。** `@dcp-ai/wasm` 2.1.0 于该日以 `latest` 标签发布，包含本文描述的 API 及实验性的 `dcp-jcs-v2` API。发布这些 API 并未启用候选方案：它当时仍需显式启用且不具规范性，`dcp-jcs-v1` 保持不变。Rust crate 有独立的发布周期。

**`@dcp-ai/wasm` 2.1.1。** 此版本还会在 [VERIFICATION.md 的 V2-11](../../../../spec/VERIFICATION.md#step-v2-11-verify-dual-hash-audit-chain-if-present) 中的二级 SHA3-256 字段存在时验证它们：`audit_merkle_root_secondary`、每个 `prev_hash_secondary` 和每个 `intent_hash_secondary`。不存在的字段不作要求，因此已验证的 bundle 可能没有完整的二级链；存在的字段如果是 `null`、不是字符串或不一致，则被拒绝。API、结果字段、`dcp-jcs-v1` 和 `hash_alg` 的处理均不变。2.1.0 不检查这些字段。

```bash
npm install @dcp-ai/wasm@^2.3.0
```

所有软件包版本见 [npm 发布清单](../../../../docs/NPM_RELEASES.md)。

**`@dcp-ai/wasm` 2.1.3。** 已于 05/11/2026 在 npm 上发布。30/10/2026 准备的 2.1.2 从未发布，已被取代。与 2.1.1 相比：

- **`dualMerkleRoot`** 计算 V2-11 的双 Merkle 根（原始 32 字节摘要，奇数层复制最后一个节点）；2.1.1 及更早版本在两个或更多叶节点时给出其他根（见下文“哈希操作”）。以前被接受的、不是 32 字节十六进制摘要的叶节点现在会报错。
- **V2-2 模式校验。** `verifyBundle` 和 `wasm_verify_signed_bundle_v2` 在任何哈希、密钥或签名检查之前，先按 `schemas/v2` 校验已签名 bundle 的信封和四个载荷。以前被接受的模式无效 bundle 现在会以 `schema: <pointer> <keyword>` 诊断失败。

2.1.3 不新增 JavaScript API。传输格式、签名、配置文件、`dcp-jcs-v1` 和实验性显式启用的 `dcp-jcs-v2` API 均不变。WebAssembly 来自同样于 05/11/2026 发布的 Rust `dcp-ai` 2.13.0 源代码。参见 [npm 包](../../../../docs/NPM_RELEASES.md)。2.1.3 的 tarball 中的 README 是其发布前准备的版本，写着“prepared, not published”；已发布的 tarball 无法更改。

**`@dcp-ai/wasm` 2.2.0。** 已于 09/11/2026 在 npm 上发布。与 2.1.3 相比：

- **区分错误与值。** `canonicalize` 读取新的原始导出 `wasm_canonicalize_v2_result`，因此 `{ error: 'x' }` 这样的值会被规范化，而不是抛出异常；`hashObject` 和 `deriveKid` 会抛出 `Error`，不再把错误封装当作哈希或密钥 ID 返回；原始导出的 `{"error": …}` 是经过转义的 JSON。
- **接受范围变化：Ed25519 P-ED-1。** `compositeVerify` 和 `verifyBundle` 使用 Rust 提供方，它还会拒绝非规范编码的公钥或 R，以及阶整除 8 的公钥或 R。
- **打包。** 构建 `pkg/dcp_ai_bg.wasm` 时不包含构建者的本地路径，并由发布关卡检查打包的文件。

不新增准入、委托书链或激活 API。传输格式、签名、配置文件、`dcp-jcs-v1` 和实验性显式启用的 `dcp-jcs-v2` API 均不变。WebAssembly 来自 Rust `dcp-ai` 2.14.0 源代码。

**`@dcp-ai/wasm` 2.3.0。** 已于 31/12/2026 在 npm 上发布（[已发布版本](../../../../docs/README.md#published-versions)）。与 2.2.0 相比：

- **行为变更：会话默认会过期。** 如果清单中没有 `session_expires_at`，`signBundle` 和 `wasm_sign_bundle` 现在会写入签名时间加上 bundle 所属安全等级的默认时长：`routine` 为 24 小时，`standard` 为 4 小时，`elevated` 为 1 小时，`maximum` 为 15 分钟。此后验证器会拒绝该 bundle；以前它没有期限。如果要签署以后才验证的证据，例如回执，请指定不过期：`sessionExpiresAt: null` 或 `wasm_sign_bundle_without_session_expiry`。已签发的 bundle 仍像以前一样通过验证。
- **接受范围变化：超出 ±(2^53 − 1) 的整数。** `canonicalize` 和验证器会拒绝它们，就像拒绝小数一样（`dcp-jcs-v1` 的[勘误 1](../../../../spec/CANONICALIZATION_PROFILE.md#8-errata)）。以前每种语言读取这类整数的方式不同，因此用一个 SDK 生成的签名可能在另一个 SDK 中失败。以前签署的、含有这类整数的制品不再通过验证；请用十进制字符串携带更大的整数。其他规范化字节均不变。
- **行为变更：受众绑定需要 `verifier_id`。** 设置了 `require_audience_binding` 而没有 `verifier_id` 的验证策略，以前会接受绑定到任何验证器的 bundle。现在，验证器会回答该 bundle 未通过验证，并给出该错误。

传输格式、签名、现有的配置文件和实验性显式启用的 `dcp-jcs-v2` API 均不变。WebAssembly 来自 Rust `dcp-ai` 2.16.0 源代码。

如需使用检出源码进行开发，请构建并安装本地软件包：

```bash
# Build in sdks/wasm first (see Build)
npm install /path/to/dcp-ai/sdks/wasm
```

<a id="build"></a>

## 构建

```bash
# Build WASM + TypeScript wrapper
npm run build

# WASM only (browser target)
npm run build:wasm

# WASM only (Node.js target)
npm run build:wasm:node
```

**要求：** [wasm-pack](https://rustwasm.github.io/wasm-pack/installer/) 和包含 `wasm32-unknown-unknown` 目标的 Rust 工具链。

<a id="initialization-browser-and-nodejs"></a>

## 初始化：浏览器与 Node.js

`initDcp(wasmUrl?)` 只加载一次 `dcp_ai_bg.wasm`。

- **浏览器**（或能够提供 `pkg/` 文件的打包工具）：`await initDcp()` 会获取与 `pkg/dcp_ai.js` 位于同一目录的文件，也可以传入 URL：`await initDcp('/assets/dcp_ai_bg.wasm')`。
- **Node.js：** Node 的 `fetch` 无法读取 `file:` URL，因此不带参数的 `initDcp()` 会在该环境中失败。请读取文件，并将其作为 `data:` URL 传入：

```typescript
import { readFileSync } from 'node:fs';
import { initDcp } from '@dcp-ai/wasm';

// The .wasm file sits next to the `@dcp-ai/wasm/pkg` entry point.
const wasmFile = new URL('dcp_ai_bg.wasm', import.meta.resolve('@dcp-ai/wasm/pkg'));
const dcp = await initDcp(`data:application/wasm;base64,${readFileSync(wasmFile).toString('base64')}`);
```

wasm-bindgen 可能会提示这种参数形式已弃用，但仍会完成模块初始化。

<a id="quickstart--typescript-wrapper"></a>

<a id="quickstart-typescript-wrapper"></a>

## 快速入门 — TypeScript 封装层

推荐通过 TypeScript 封装层使用 SDK。在这个 V2 bundle 中，责任主体（principal）签署 RPR 和清单，代理签署护照、意图和策略决策，各自使用 Ed25519 + ML-DSA-65 混合密钥。此示例在 Node.js 中运行；在浏览器中，请将初始化方式替换为 `await initDcp()`。

```typescript
import { readFileSync } from 'node:fs';
import { initDcp } from '@dcp-ai/wasm';

const wasmFile = new URL('dcp_ai_bg.wasm', import.meta.resolve('@dcp-ai/wasm/pkg'));
const dcp = await initDcp(`data:application/wasm;base64,${readFileSync(wasmFile).toString('base64')}`);

const principal = dcp.generateHybridKeypair();
const agent = dcp.generateHybridKeypair();
type Hybrid = ReturnType<typeof dcp.generateHybridKeypair>;
const keyEntries = (keys: Hybrid) => [keys.classical, keys.pq].map((k) => ({
  kid: k.kid ?? dcp.deriveKid(k.alg, k.public_key_b64), alg: k.alg, public_key_b64: k.public_key_b64,
  created_at: '2026-01-01T00:00:00Z', expires_at: null, status: 'active',
}));
const sign = (context: string, payload: object, keys: Hybrid) =>
  dcp.signPayload(
    context, payload,
    keys.classical.secret_key_b64, keys.classical.kid ?? dcp.deriveKid('ed25519', keys.classical.public_key_b64),
    keys.pq.secret_key_b64, keys.pq.kid ?? dcp.deriveKid('ml-dsa-65', keys.pq.public_key_b64),
  );

const nonce = dcp.generateSessionNonce();
const now = new Date().toISOString();
const intent = {
  dcp_version: '2.0', intent_id: 'intent:example-001', session_nonce: nonce, agent_id: 'agent:example-001',
  human_id: 'human:example-001', timestamp: now, action_type: 'browse', target: { channel: 'web' },
  data_classes: ['none'], estimated_impact: 'low', requires_consent: false,
};

const bundle = dcp.buildBundle({
  rpr: sign('DCP-AI.v2.ResponsiblePrincipal', {
    dcp_version: '2.0', human_id: 'human:example-001', session_nonce: nonce, legal_name: 'Example Principal',
    entity_type: 'natural_person', jurisdiction: 'ES', liability_mode: 'owner_responsible', override_rights: true,
    issued_at: now, expires_at: null, contact: null, binding_keys: keyEntries(principal),
  }, principal),
  passport: sign('DCP-AI.v2.AgentPassport', {
    dcp_version: '2.0', agent_id: 'agent:example-001', session_nonce: nonce, keys: keyEntries(agent),
    principal_binding_reference: 'human:example-001', capabilities: ['browse'], risk_tier: 'low',
    created_at: now, status: 'active',
  }, agent),
  intent: sign('DCP-AI.v2.Intent', intent, agent),
  policy: sign('DCP-AI.v2.PolicyDecision', {
    dcp_version: '2.0', intent_id: intent.intent_id, session_nonce: nonce, decision: 'approve', risk_score: 50,
    reasons: ['low-impact browse'], required_confirmation: null,
    applied_policy_hash: dcp.preparePayload({ policy: 'default' }).payload_hash, timestamp: now,
  }, agent),
  auditEntries: [{
    dcp_version: '2.0', audit_id: 'audit:example-001', session_nonce: nonce, prev_hash: 'GENESIS', hash_alg: 'sha256',
    timestamp: now, agent_id: 'agent:example-001', human_id: 'human:example-001', intent_id: intent.intent_id,
    intent_hash: dcp.preparePayload(intent).payload_hash, policy_decision: 'approved', outcome: 'page_read',
    evidence: { tool: 'browser', result_ref: null, evidence_hash: null }, pq_checkpoint_ref: null,
  }],
  sessionNonce: nonce,
});

// The principal signs the manifest with a composite signature.
const signed = dcp.signBundle(
  bundle,
  principal.classical.secret_key_b64, principal.classical.kid ?? dcp.deriveKid('ed25519', principal.classical.public_key_b64),
  principal.pq.secret_key_b64, principal.pq.kid ?? dcp.deriveKid('ml-dsa-65', principal.pq.public_key_b64),
);

const result = dcp.verifyBundle(signed);
console.log(result.verified, result.classical_valid, result.pq_valid); // true true true
```

<a id="api-reference"></a>

## API 参考

<a id="initialization"></a>

### 初始化

#### `initDcp(wasmUrl?: string): Promise<DcpWasm>`

初始化 WASM 模块。使用任何 API 前必须调用一次。可选传入 `.wasm` 文件的 URL；在 Node.js 中应传入 `data:` URL（参见[初始化](#initialization-browser-and-nodejs)）。参数会传给 wasm-bindgen 的初始化函数。字符串仍然可用，但此构建的初始化函数会记录一条该形式已弃用的警告。它也接受带有 URL 或 `.wasm` 字节的 `{ module_or_path }`，仓库的测试就是这样传入的；TypeScript 类型只声明了字符串。

<a id="keypair-generation"></a>

### 密钥对生成

| 方法 | 返回值 | 描述 |
|--------|---------|-------------|
| `generateEd25519Keypair()` | `KeypairResult` | Ed25519 传统密钥对 |
| `generateMlDsa65Keypair()` | `KeypairResult` | ML-DSA-65 后量子签名密钥对 |
| `generateSlhDsa192fKeypair()` | `KeypairResult` | SLH-DSA-192f 无状态哈希签名密钥对 |
| `generateHybridKeypair()` | `HybridKeypairResult` | 一次调用生成 Ed25519 + ML-DSA-65 混合密钥对 |

<a id="ml-kem-768-key-encapsulation"></a>

### ML-KEM-768 密钥封装

| 方法 | 返回值 | 描述 |
|--------|---------|-------------|
| `mlKem768Keygen()` | `KemKeypairResult` | 生成 ML-KEM-768 封装与解封装密钥对 |
| `mlKem768Encapsulate(pk)` | `KemEncapsulateResult` | 使用公钥封装共享秘密 |
| `mlKem768Decapsulate(ct, sk)` | `string` | 从密文中解封装共享秘密，返回十六进制字符串 |

<a id="composite-signing"></a>

### 复合签名

| 方法 | 描述 |
|--------|-------------|
| `compositeSign(context, payload, classicalSk, classicalKid, pqSk, pqKid)` | 采用 `pq_over_classical` 绑定的完整 Ed25519 + ML-DSA-65 混合签名 |
| `classicalOnlySign(context, payload, sk, kid)` | 仅使用传统 Ed25519 签名的过渡模式 |
| `signPayload(context, payload, classicalSk, classicalKid, pqSk, pqKid)` | 对载荷签名并包装为 `SignedPayload` 信封 |

<a id="verification"></a>

### 验证

验证成功不会赋予对责任主体的信任、准入资格或操作授权。V2 验证器检查主审计链和主 Merkle 根，自 2.1.1 起也会检查存在的可选次级链接、意图哈希和 `audit_merkle_root_secondary`，而 2.1.0 不检查（[双哈希链](../../../../docs/STORAGE_AND_ANCHORING.md#dual-hash-chains)）。实验性候选方案复用这些检查。

| 方法 | 返回值 | 描述 |
|--------|---------|-------------|
| `compositeVerify(context, payload, sig, classicalPk, pqPk?)` | `CompositeVerifyResult` | 对复合签名进行密码学验证 |
| `verifyBundle(signedBundle, policy?)` | `V2VerificationResult` | 使用策略模式与安全等级模式中较严格的一个，验证 V2 bundle 的结构、密码学内容和主哈希链（spec §14.3）；返回 `resolved_tier` 和 `verification_mode`。`policy` 只有以下字段可不同于默认值：`default_mode`、`risk_overrides`、阶段3字段（`advisory_rejected_algs`、`warn_classical_only_deprecated`、`allow_classical_fallback_disable`）、`max_session_duration_seconds`（从已签名的 `session_issued_at` 起算；清单含有 `session_expires_at` 时，`signBundle` 会写入该字段）、`require_session_expiry`（拒绝缺少 `session_expires_at` 的清单），以及与 `verifier_id` 配合使用的 `require_audience_binding`（拒绝缺少 `intended_verifier` 或其值与 `verifier_id` 不同的清单）。提供策略时，V1 bundle 会被拒绝 |

**模式校验（V2-2；自 2.1.3 起）。** `verifyBundle` 和 `wasm_verify_signed_bundle_v2`会在策略和时钟检查之后、验证器检查清单、载荷哈希、密钥和签名之前，先按 `schemas/v2` 校验已签名 bundle 的封装和四个载荷；实验性候选导出函数也经过同一关卡。校验失败的 bundle 返回 `verified: false` 和 `schema: <JSON pointer> <keyword>[ <member>]` 错误（最多 16 条，随后是 `schema: further errors not listed`），不含密码学细节。封闭对象中的未知成员会被拒绝；在开放对象中（例如 intent 的 `target`），已声明的成员保留其约束，只有附加成员不被检查。清单中的 `session_issued_at` 和 `session_expires_at` 存在时必须是字符串，不能是 `null`。`date-time` 遵循参考验证器的 ajv-formats 3.0.1 检查，这不是严格的 RFC 3339。绑定的策略解析错误、`JSON parse error` 和版本分派（`Unknown DCP version`）仍在 V2-2 之前。**接受范围变化：** 以前能通过验证的模式无效 bundle 现在会被拒绝。没有仅做模式校验的 API。参见[覆盖映射](../../docs/conformance/SECURITY_COVERAGE.md#schema-and-cryptographic-api-boundary)。

<a id="hash-operations"></a>

### 哈希操作

| 方法 | 返回值 | 描述 |
|--------|---------|-------------|
| `dualHash(data)` | `DualHash` | SHA-256 + SHA3-256 双哈希 |
| `sha3_256(data)` | `string` | SHA3-256 哈希，返回十六进制字符串 |
| `hashObject(obj)` | `string` | JSON 对象的 SHA-256 哈希，始终为 64 个小写十六进制字符。自 2.2.0 起，当绑定无法读取该值（例如孤立代理项）时抛出 `Error`，而 2.1.3 会把错误封装当作哈希返回 |
| `dualMerkleRoot(leaves)` | `DualHash` | 根据非空的 `DualHash` 叶节点数组（每个都是 32 字节十六进制摘要）计算 [VERIFICATION.md 的 V2-11](../../../../spec/VERIFICATION.md#step-v2-11-verify-dual-hash-audit-chain-if-present) 双 Merkle 根；数组为空或叶节点无效时抛出异常。根为小写十六进制。自 2.1.3 起：2.1.1 及更早版本对十六进制文本做哈希，因此两个或更多叶节点的根不同 |

<a id="canonicalization-domain-separation"></a>

### 规范化与域分离

| 方法 | 返回值 | 描述 |
|--------|---------|-------------|
| `canonicalize(value)` | `string` | 对 `JSON.stringify` 写出的值进行 `dcp-jcs-v1` 规范化（基于 RFC 8785 JCS），因此 `NaN` 和 `±Infinity` 会变成 `null`，`BigInt` 或循环引用会让 `JSON.stringify` 抛出它自己的 `TypeError`。对小数或绑定无法读取的值（例如孤立代理项）抛出 `Error`（`canonicalize: …`）。自 2.2.0 起它读取带标签的导出，因此规范形式以 `error` 成员开头的值（例如 `{ error: 'x' }`）也会被规范化；2.1.3 会对它抛出异常 |
| `domainSeparatedMessage(context, payloadHex)` | `string` | 域分离后的消息，返回十六进制字符串 |
| `deriveKid(alg, publicKeyB64)` | `string` | 根据算法和公钥确定性地派生密钥 ID，始终为 32 个小写十六进制字符。自 2.2.0 起，对无效 base64 抛出 `Error`，而 2.1.3 会把错误封装当作密钥 ID 返回 |

<a id="session-security"></a>

### 会话与安全

| 方法 | 返回值 | 描述 |
|--------|---------|-------------|
| `generateSessionNonce()` | `string` | 256位随机 nonce，表示为64个十六进制字符 |
| `verifySessionBinding(artifacts)` | `SessionBindingResult` | 检查各工件之间 nonce 的一致性 |
| `computeSecurityTier(intent, policyDecision?)` | `SecurityTierResult` | 计算自适应安全等级 routine/standard/elevated/maximum；`risk_score` 来自策略决策 |

<a id="payload-preparation"></a>

### 载荷准备

| 方法 | 返回值 | 描述 |
|--------|---------|-------------|
| `preparePayload(payload)` | `PreparedPayload` | 对载荷进行规范化并计算哈希 |

<a id="bundle-building-signing"></a>

### Bundle 构建与签名

| 方法 | 返回值 | 描述 |
|--------|---------|-------------|
| `buildBundle(opts)` | `CitizenshipBundleV2` | 从使用 `signPayload` 签名的工件构建带清单的 V2 bundle；`sessionNonce` 默认取 RPR 的 `session_nonce` |
| `signBundle(bundle, classicalSk, classicalKid, pqSk, pqKid, options?)` | `SignedBundleV2` | 使用复合签名签署 bundle；`signer.id` 为 RPR 的 `human_id`。若清单有 `session_expires_at` 而没有 `session_issued_at`，则将 `session_issued_at` 设为签名时刻。自 2.3.0 起：没有 `session_expires_at` 的清单会得到签名时刻加上该 bundle 安全等级默认时长的值（等级即验证器计算出的等级：routine 为 86400 s，standard 为 14400 s，elevated 为 3600 s，maximum 为 900 s）；清单中已有的过期时间保持不变；`options.sessionExpiresAt` 设定另一个过期时间，`null` 则不带过期时间签名（`wasm_sign_bundle_without_session_expiry`）；原始导出 `wasm_sign_bundle` 也遵循同样的默认值。在 `strict-v1`（最多 300 s）下请传入过期时间。传入的 bundle 不会被修改 |

<a id="proof-of-possession"></a>

### 持有证明

| 方法 | 返回值 | 描述 |
|--------|---------|-------------|
| `generateRegistrationPop(challenge, sk, alg)` | `SignatureEntry` | 为密钥注册生成持有证明（PoP） |
| `verifyRegistrationPop(challenge, pop, pk, alg)` | `PopResult` | 验证 PoP |

<a id="utility"></a>

### 实用工具

| 方法 | 返回值 | 描述 |
|--------|---------|-------------|
| `detectVersion(value)` | `string \| null` | 从 JSON 对象检测 DCP 协议版本 |

<a id="dcp-0509-types"></a>

### DCP-05–09 类型

WASM SDK 为 DCP-05 到 DCP-09 的所有工件提供 TypeScript 接口，与 Rust SDK 的类型对应：

| 规范 | 接口 |
|------|-----------|
| DCP-05 生命周期 | `LifecycleState`, `CommissioningCertificate`, `VitalityReport`, `VitalityMetrics`, `DecommissioningRecord`, `TerminationMode`, `DataDisposition` |
| DCP-06 继承 | `DigitalTestament`, `SuccessionRecord`, `MemoryTransferManifest`, `MemoryTransferEntry`, `SuccessorPreference`, `MemoryClassification`, `TransitionType`, `MemoryDisposition` |
| DCP-07 争议 | `DisputeRecord`, `ArbitrationResolution`, `JurisprudenceBundle`, `ObjectionRecord`, `DisputeType`, `EscalationLevel`, `DisputeStatus`, `ObjectionType`, `AuthorityLevel` |
| DCP-08 权利 | `RightsDeclaration`, `RightEntry`, `ObligationRecord`, `RightsViolationReport`, `RightType`, `ComplianceStatus` |
| DCP-09 委托 | `DelegationMandate`, `AdvisoryDeclaration`, `PrincipalMirror`, `InteractionRecord`, `AwarenessThreshold`, `ThresholdRule`, `AuthorityScopeEntry`, `ThresholdOperator`, `ThresholdAction` |

`domainSeparatedMessage()`、`compositeSign()` 和 `compositeVerify()` 接收构建该包的 Rust 注册表所知的上下文全名。
共有 20 个：interop 向量中的 19 个（其中包括 `DCP-AI.v2.Lifecycle`、`…Succession`、`…Dispute`、`…Rights`、
`…Delegation` 和 `…Awareness`），以及 `DCP-AI.v2.MandateAcknowledgment`。[v2.0 § 4.1](../../../../spec/DCP-AI-v2.0.md)
表中有两个上下文不在其中：`DCP-AI.v2.AlgorithmAdvisory` 和 `DCP-AI.v2.Governance`。在授权书确认的上下文下签名或
验证，不会评估任何确认或激活。

这些只是类型。该包不导出任何授权书有效性、授权书链、准入或激活函数。这是试点的范围，而不是浏览器的限制：浏览器应用程序的后端使用四个 SDK 之一，而在浏览器中根据客户端控制的输入计算出的准入，不会授权服务器上的任何操作。`verify_mandate_validity_at` 和 `verify_mandate_chain` 位于构建该包的 Rust crate 中，其他 SDK 各有自己的实现。

<a id="experimental-canonicalization-candidate-dcp-jcs-v2-opt-in"></a>
<a id="experimental-canonicalization-candidate-dcp-jcs-v2-opt-in-unreleased"></a>

## 实验性功能：规范化候选方案 `dcp-jcs-v2`（需显式启用）

该方案不具有规范效力，也未默认启用：`dcp-jcs-v1` 仍是唯一的规范化配置文件，默认值、构建器、签名器和验证器均不改变。这些方法供显式选择使用它们的调用方使用，npm WASM 2.1.0 也是如此。WASM 绑定只接收字节；宿主环境的值先在 JavaScript 中接受检查。候选 bundle 通过验证不会赋予信任或准入资格。设计与契约：[`docs/proposals/canonicalization-candidate`](../../../../docs/proposals/canonicalization-candidate/README.md)（§15 输入处理、§16 路由器、§17 验证器、§18 生成端）。

| 方法 | 描述 |
|--------|-------------|
| `experimentalCandidateIngress(bytes)` | `{ status: 'accept', canonical, ... }` 或 `{ status: 'reject', class, offset }` |
| `experimentalCandidateExtractUnit(bytes, transport)` | 提取 `bare` 或 `envelope` 传输格式的单元 |
| `createExperimentalCandidateRouter(config)` | 对字节进行路由；`historical` 是 `experimentalWasmHistoricalAdapters` 之一（`w1…` 用于经过 `JSON.stringify` 的对象，`w2…` 用于文本），没有默认选项 |
| `createExperimentalCandidateVerifier(config).verify(bytes, policy?)` | 从原始字节进行验证，最多调用一个验证器；从 `Date.now` 读取时间 |
| `experimentalCandidateSignPayload(context, input, keys)` | 根据 `{ bytes }` 或 `{ value }` 签署一个工件 |
| `experimentalCandidateSignBundle(parts, signer, options)` | 组装并签署清单中标明 `dcp-jcs-v2` 的 bundle |
| `ExperimentalWasmCandidateProduceError` | 在任何绑定执行签名前，拒绝值域或形式不符合要求的输入 |

```typescript
import { readFileSync } from 'node:fs';
import { initDcp } from '@dcp-ai/wasm';

const wasmFile = new URL('dcp_ai_bg.wasm', import.meta.resolve('@dcp-ai/wasm/pkg'));
const dcp = await initDcp(`data:application/wasm;base64,${readFileSync(wasmFile).toString('base64')}`);

// The ingress decides on the original bytes: 1.0 is the integer 1, members are sorted.
const accepted = dcp.experimentalCandidateIngress(new TextEncoder().encode('{"b":1.0,"a":[]}'));
if (accepted.status === 'accept') console.log(new TextDecoder().decode(accepted.canonical)); // {"a":[],"b":1}

// A producer signs an artifact from those bytes (hybrid keys, today's composite signature).
const h = dcp.generateHybridKeypair();
const key = (k: typeof h.classical) => ({
  kid: k.kid ?? dcp.deriveKid(k.alg, k.public_key_b64), alg: k.alg, secretKeyB64: k.secret_key_b64, publicKeyB64: k.public_key_b64,
});
const artifact = dcp.experimentalCandidateSignPayload(
  'DCP-AI.v2.Intent', { bytes: new TextEncoder().encode('{"intent_id":"intent:1","risk":1.0}') },
  { classical: key(h.classical), pq: key(h.pq) },
);
console.log(artifact.signedPayload.payload_hash); // sha256:… of {"intent_id":"intent:1","risk":1}
```

<a id="low-level-api"></a>

## 底层 API

也可以直接使用原始 WASM 函数，而不经过 TypeScript 封装层：

```javascript
import init, {
  wasm_generate_hybrid_keypair,
  wasm_composite_sign,
  wasm_composite_verify,
  wasm_build_bundle,
  wasm_sign_bundle,
  wasm_verify_signed_bundle_v2,
  wasm_ml_kem_768_keygen,
  wasm_ml_kem_768_encapsulate,
  wasm_ml_kem_768_decapsulate,
  wasm_dual_hash,
  wasm_compute_security_tier,
} from '@dcp-ai/wasm/pkg';

await init();

const keys = JSON.parse(wasm_generate_hybrid_keypair());
// ... raw functions return JSON text, or a plain string for a hash, a key id, a nonce,
// a domain-separated message (hex) or a canonical form
```

原始函数在带内以 `{"error": "<message>"}` 报告错误。自 2.2.0 起，该封装是经过转义的 JSON。以前，
含有反斜杠或控制字符的消息（例如来自键名）可能是无效 JSON，或被解码成其他文本。`wasm_canonicalize_v2` 返回规范形式
或该封装，因此无法区分自身的错误和规范形式为 `{"error": …}` 的值。2.2.0 新增了 `wasm_canonicalize_v2_result`，
它返回 `{"ok": true, "canonical": …}` 或 `{"ok": false, "error": …}`；`canonicalize()` 使用它。

完整的浏览器交互演示请参见 [example.html](../../../../sdks/wasm/example.html)。

<a id="security-tiers"></a>

## 安全等级

`computeSecurityTier(intent, policyDecision?)` 计算自适应安全等级（spec §14.2）。`risk_score` 来自策略决策，未提供策略决策时为 0。如果 `action_type`、`estimated_impact` 或 `data_classes` 的值未知或缺失，或者 `risk_score` 缺失或不是 0 到 1000 之间的整数，则按 `elevated` 处理。`intent.security_tier` 只能提高结果。最终采用所有匹配条件中最高的等级。

| 等级 | 条件（满足任意一项） | 验证模式 | 检查点间隔 |
|------|---------------|-------------------|---------------------|
| `routine` | 不满足以下任何条件 | `classical_only` | 50 |
| `standard` | `risk_score` 200–499，`estimated_impact: medium` | `hybrid_preferred` | 10 |
| `elevated` | `risk_score` 500–799，`pii` / `financial_data` / `health_data`，`initiate_payment`，`estimated_impact: high`，未知值 | `hybrid_required` | 1 |
| `maximum` | `risk_score` ≥ 800，`credentials` / `children_data` | `hybrid_required` | 1 |

<a id="algorithms-supported"></a>

## 支持的算法

| 类别 | 算法 | 标准 |
|----------|-----------|----------|
| 传统签名 | Ed25519 | RFC 8032 |
| 后量子签名 | ML-DSA-65 | FIPS 204 |
| 无状态后量子签名 | SLH-DSA-192f | FIPS 205 |
| 后量子密钥封装 | ML-KEM-768 | FIPS 203 |
| 哈希 | SHA-256 + SHA3-256 | FIPS 180-4, FIPS 202 |
| 规范化 | `dcp-jcs-v1` | 基于 RFC 8785（JCS） |

<a id="development"></a>

## 开发

<a id="prerequisites"></a>

### 前置条件

```bash
# Install wasm-pack
curl https://rustwasm.github.io/wasm-pack/installer/init.sh -sSf | sh

# Install WASM target
rustup target add wasm32-unknown-unknown
```

<a id="run-rust-wasm-tests"></a>

### 运行 Rust WASM 测试

```bash
cd ../rust
wasm-pack test --headless --chrome -- --features wasm
```

<a id="conformance-in-a-browser"></a>

### 在浏览器中的符合性

套件的[浏览器包装器](../../tools/conformance/README.md#browser-wrapper-dcpwasm-in-chrome)针对本包的一个构建，在
Chrome 中运行符合性目录以及对 `DcpWasm` 的直接调用。每次运行覆盖的内容见
[覆盖图](../../docs/conformance/SECURITY_COVERAGE.md#public-interfaces-mp-03-08112026)。

<a id="license"></a>

## 许可证

Apache-2.0
