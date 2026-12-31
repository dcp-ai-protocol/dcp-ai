<sub>[English](../../../../sdks/python/README.md) · **中文** · [Español](../../../es/sdks/python/README.md) · [日本語](../../../ja/sdks/python/README.md) · [Português](../../../pt-BR/sdks/python/README.md)</sub>

# dcp-ai — Python SDK

> 本文是[英文版](../../../../sdks/python/README.md)的参考译文，更新于 31/12/2026。如有出入，以英文版为准。标识符、命令和代码块保持原文，不作翻译。

Digital Citizenship Protocol（DCP v2.0）的官方 Python SDK。提供 Pydantic v2 模型、后量子混合签名（Ed25519 + ML-DSA-65，以及 SLH-DSA-192f）、ML-KEM-768 KEM 原语、带 `pq_over_classical` 绑定的复合签名、V1 和 V2 bundle 的签名与验证、OpenTelemetry 可观测性、DCP-04 至 DCP-09 的行为，以及功能完整的 CLI。

<a id="installation"></a>

## 安装

**Python SDK。** 自 2.10.0 起，此 SDK 包含 V2 验证器修复、委托人信任与 `strict-v1`、委托链、A2A 接收窗口、受限的吊销工作线程，以及实验性、需显式启用的 `dcp-jcs-v2` API。它还包含修复后的 FastAPI、LangChain、OpenAI 和 CrewAI 适配器。`dcp-jcs-v1` 仍是规范性默认配置。安装：

**Python SDK 2.10.1。** 此版本还会在 [VERIFICATION.md 的 V2-11](../../../../spec/VERIFICATION.md#step-v2-11-verify-dual-hash-audit-chain-if-present) 中的二级 SHA3-256 字段存在时验证它们：`audit_merkle_root_secondary`、每个 `prev_hash_secondary` 和每个 `intent_hash_secondary`。不存在的字段不作要求，因此已验证的 bundle 可能没有完整的二级链；存在的字段如果是 `null`、不是字符串或不一致，则被拒绝。API、结果字段、`dcp-jcs-v1` 和 `hash_alg` 的处理均不变。2.10.0 不检查这些字段。

**Python SDK 2.10.2。** 已于 05/11/2026 在 PyPI 上发布。与 2.10.1 相比：

- **V2-2 模式校验。** `verify_signed_bundle_v2` 和其他 V2 验证函数（因而也包括 FastAPI 中间件和桥接器）在任何哈希、密钥或签名检查之前，先按 `schemas/v2` 校验已签名 bundle 的信封和四个载荷。以前被接受的模式无效 bundle 现在会以 `schema: <pointer> <keyword>` 诊断失败。
- **委托书。** `verify_mandate_validity` 采用统一的约定，返回结果而不是抛出异常；`now=` 必须是带时区的 `datetime`。注解为 `set[str]` 的已吊销 ID 现在按 `collections.abc.Set`（`set`、`frozenset` 或 dict 的键视图）检查：以前被容忍的列表或字符串会被拒绝。`verify_mandate_chain` 以同一方式读取所有时间，并拒绝重复某个领域的根委托书。

传输格式、签名、配置文件、`dcp-jcs-v1` 和实验性显式启用的 `dcp-jcs-v2` API 均不变。参见[变更日志](../../../../CHANGELOG.md#unreleased)。2.10.2 的 wheel 和 sdist 中的 README 是其发布前准备的版本，写着“prepared, not published”；已发布的文件无法更改。

**Python SDK 2.11.0。** 已于 09/11/2026 在 PyPI 上发布。与 2.10.2 相比：

- **新增（显式启用）。** `admit_delegated_bundle_v2`、`admit_signed_bundle_v2_from_bytes`、`create_mandate_acknowledgment` 和 `evaluate_delegation_activation_v2`；默认流程不会调用它们（参见[ADMISSION.md](../../docs/ADMISSION.md#delegation-bytes-and-acknowledgments-opt-in)）。
- **接受范围变化：Ed25519 P-ED-1。** V1 对象验证和默认的 V2 Ed25519 提供方还会拒绝非规范编码的公钥或 R，以及阶整除 8 的公钥或 R。官方 PyNaCl 构建此前已拒绝这些签名。请保持验证失败的证据原样；密钥符合 P-ED-1 时用同一密钥重新签名，轮换非规范公钥，替换小阶密钥。

传输格式、签名、配置文件、`dcp-jcs-v1` 和实验性显式启用的 `dcp-jcs-v2` API 均不变。

**Python SDK 2.12.0。** 已于 30/11/2026 在 PyPI 上发布。与 2.11.0 相比：

- **新增（显式启用）：`mpa-v1` 配置文件下的多方授权。** `evaluate_multi_party_authorization`、`create_multi_party_policy_store`、`create_multi_party_request`、`create_party_authorization`、`build_multi_party_authorization` 和 `check_multi_party_authorization_structure`；默认流程不会调用它们（参见[spec/profiles/multi-party](../../spec/profiles/multi-party/README.md)）。
- **修复与接受范围变化：密钥轮换记录。** 只有当某个密钥是规范 base64、且已签名的 kid 由它派生而来时，`verify_key_rotation` 才接受该密钥；只有当记录中的 `new_key` 就是被验证的那个密钥时，才接受该 `new_key`。在 2.11.0 及更早版本中，`new_key` 被换成另一个密钥、并附上由该密钥签名的持有证明的记录也能通过验证。kid 不是由其密钥派生的记录，以及 `new_key` 缺失或不是被验证的那个密钥的记录，不再有效；用 `create_key_rotation`、以密钥派生的 kid 创建的记录不受影响。
- **已弃用：`verify_multi_party_authorization`。** 参数和结果不变，并发出 `DeprecationWarning`：它只检查记录的形式，不验证任何签名。

传输格式、签名、现有的配置文件、`dcp-jcs-v1` 和实验性显式启用的 `dcp-jcs-v2` API 均不变。

**Python SDK 2.13.0。** 已于 31/12/2026 在 PyPI 上发布（[已发布版本](../../../../docs/README.md#published-versions)）。与 2.12.0 相比：

- **行为变更：会话默认会过期。** 如果清单中没有 `session_expires_at`，`sign_bundle_v2` 和 `sign_bundle_v2_classical_only` 现在会写入签名时间加上 bundle 所属安全等级的默认时长：`routine` 为 24 小时，`standard` 为 4 小时，`elevated` 为 1 小时，`maximum` 为 15 分钟。此后验证器会拒绝该 bundle；以前它没有期限。如果要签署以后才验证的证据，例如回执，请指定不过期：`session_expires_at=None`。已签发的 bundle 仍像以前一样通过验证。
- **接受范围变化：超出 ±(2^53 − 1) 的整数。** `canonicalize_v2` 和验证器会拒绝它们，就像拒绝小数一样（`dcp-jcs-v1` 的[勘误 1](../../../../spec/CANONICALIZATION_PROFILE.md#8-errata)）。以前每种语言读取这类整数的方式不同，因此用一个 SDK 生成的签名可能在另一个 SDK 中失败。以前签署的、含有这类整数的制品不再通过验证；请用十进制字符串携带更大的整数。其他规范化字节均不变。
- **接受范围变化：委托书链。** 如果链中某个委托书、其 `sub_delegation` 或某个 `authority_scope` 条目带有模式未定义的成员，`verify_mandate_chain` 会拒绝该链。以前这类成员会被忽略，因此用其他名称书写的限制对任何人都没有约束力。遵循模式的链不受影响。
- **行为变更：受众绑定需要 `verifier_id`。** 设置了 `require_audience_binding` 而没有 `verifier_id` 的验证策略，以前会接受绑定到任何验证器的 bundle。现在，这样的 `VerifierPolicy` 无法通过校验。
- **接受范围变化：紧急吊销密钥。** `verify_emergency_revocation_secret` 只接受生成函数写出的 64 个小写十六进制字符；以前也接受同一密钥的其他写法。
- **新增：记录的决定。** 通过验证的 bundle 可能记录的是 `block`，而验证并不等于授权。FastAPI 中间件现在不仅在准入时，而且在只验证 bundle 时也会给出该决定（`recorded_decision`）。
- **修复：`PQCheckpointManager`** 用一个检查点覆盖每个审计事件。以前，在签署检查点期间记录的事件不会被任何检查点覆盖。
- **依赖项。** `fastapi` extra 排除了 `opentelemetry-api` 1.46.0；使用该版本时，对 FastAPI 应用的每个请求都会返回 500。

传输格式、签名、现有的配置文件和实验性显式启用的 `dcp-jcs-v2` API 均不变。

```bash
pip install "dcp-ai>=2.13.0,<3"
```

**从 2.9.0 升级。** FastAPI 现在验证 V2 签名，而不是仅接受结构。FastAPI 和 LangChain/OpenAI 适配器对 V1 的接受遵循验证器策略。V2 还会拒绝旧版本曾接受的非规范签名编码、不一致或绑定错误的证据。请保留历史证据及其验证版本，不要静默重新签名。信任、资源预算和断开连接处理仍由运营方显式选择。验证或准入不授权任何操作。

在 Python 3.10 中，取消受容量限制的拒绝列表下载时，即使结果刚刚到达，也会传播取消。容量仍仅在下载线程真正结束时释放。

如需开发源码，也可使用可编辑的检出代码：

```bash
git clone https://github.com/dcp-ai-protocol/dcp-ai.git
pip install -e "dcp-ai/sdks/python"
```

<a id="optional-extras"></a>

### 可选 extras

来自注册表（2.13.0 或更高版本）；从检出副本安装时同样适用这些 extras：`pip install -e "dcp-ai/sdks/python[fastapi]"`。

```bash
pip install "dcp-ai[fastapi]>=2.13.0,<3"    # FastAPI middleware
pip install "dcp-ai[langchain]>=2.13.0,<3"  # LangChain integration
pip install "dcp-ai[openai]>=2.13.0,<3"     # OpenAI wrapper
pip install "dcp-ai[crewai]>=2.13.0,<3"     # CrewAI multi-agent
pip install "dcp-ai[otlp]>=2.13.0,<3"       # OpenTelemetry OTLP exporter
```

<a id="features"></a>

## 功能

| 领域 | 状态 |
|---|---|
| Ed25519 / ML-DSA-65（FIPS 204）提供者 | 是 |
| SLH-DSA-192f 提供者 | 是，FIPS 205（pure，空上下文），可与其他 SDK 互操作 |
| ML-KEM-768 | KEM 原语：是（`MlKem768Provider`，FIPS 203）。DCP-04 的 X25519 + ML-KEM-768 混合密钥交换：不在任何已发布版本中；在 `main` 上，仅存在于下文的握手修订版 2（X-Wing）中 |
| 复合签名（`pq_over_classical`）+ 验证 | 是 |
| 规范 JSON v2 + 域分离 | 是 |
| 双哈希（SHA-256 + SHA3-256）+ Merkle 根 | 是 |
| bundle 签名 + 验证 | V1：是。V2（`SignedBundleV2`）：是，`BundleBuilderV2` / `sign_bundle_v2` / `verify_signed_bundle_v2` |
| DCP-04 A2A 发现 + 握手 + AES-256-GCM 会话（通过 `cryptography`）；在窗口内每条消息只接受一次（§8.4）；不认证对方：[DCP-04 §3](../../../../spec/DCP-04.md#3-handshake-protocol) 正在修订 | 是 |
| `dcp_ai.v2.a2a_r2` 中的 DCP-04 握手修订版 2（`dcp-a2a/r2`，一项提案）：`create_r2_initiator`、`create_r2_responder` 和 `R2Session`。它认证双方智能体，并有自己的密钥交换（X-Wing）和记录层。`main` 上的源代码，不在任何已发布版本中（[API](../../../../docs/API_REFERENCE.md#a2a-handshake-r2)） | 是 |
| DCP-05 智能体生命周期（启用 / 活力 / 停用） | 是 |
| DCP-06 数字继承（遗嘱、记忆转移、仪式） | 是 |
| DCP-07 争议解决 + 仲裁 + 判例 | 是 |
| DCP-08 权利 + 义务 + 合规 | 是 |
| DCP-09 委托 + 可验证的委托链（`create_sub_mandate`、`verify_mandate_chain`，§3.5）+ 关注阈值 + 委托人镜像 | 是 |
| 会话 nonce 工具、安全等级引擎（`compute_security_tier(intent, policy_decision, mandate_chain_tier)`，规范 §14.2）、紧急吊销 | 是 |
| 惰性 PQ 检查点 + `PQCheckpointManager` | 是 |
| 盲化 RPR、算法公告工具 | 是 |
| `mpa-v1` 配置文件下的多方授权（`evaluate_multi_party_authorization`，spec/profiles/multi-party） | 是（2.12.0）。更早的版本只有结构检查（`verify_multi_party_authorization`），它不验证任何签名 |
| 规范错误码（所有 SDK 共享的 38 个）+ `detect_wire_format` | 是 |
| OpenTelemetry / OTLP 导出器（可选的 `[otlp]` extra） | 是 |
| [MCP 工具调用的已签名回执](#receipts-for-mcp-tool-calls)（可选的 `[mcp]` extra） | 在 `main` 的源代码中；尚未发布 |
| 准入：受信任的委托人和 `strict-v1` 配置 | 是（2.10.0） |
| 规范化候选 `dcp-jcs-v2`（入口、路由器、字节验证器、生成器） | 实验性、选择加入；非规范性 |

<a id="quickstart"></a>

## 快速开始

用 Ed25519 签名的 V1 bundle。RPR 用委托人的密钥签名，护照用智能体的密钥签名，
二者都针对去掉 `signature` 字段后对象的规范 JSON；`create_audit_entry` 计算
`intent_hash` 和 `prev_hash` 链。`verify_signed_bundle` 检查 bundle 签名、其哈希和
链，而不检查这些内部签名：请像下面这样自行检查。关于 V2 bundle，参见 [V2 bundle](#v2-bundles)。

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

SDK 包含一个用 Typer 构建的 CLI。安装后可通过 `dcp` 使用。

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

## API 参考

<a id="crypto"></a>

### 密码学

| 函数 | 签名 | 说明 |
|----------|-----------|-------------|
| `generate_keypair()` | `() -> dict[str, str]` | 返回 `{"public_key_b64": ..., "secret_key_b64": ...}` |
| `sign_object(obj, secret_key_b64)` | `(Any, str) -> str` | 签名并返回 base64 |
| `verify_object(obj, signature_b64, public_key_b64)` | `(Any, str, str) -> bool` | 验证签名 |
| `canonicalize(obj)` | `(Any) -> str` | 确定性 JSON |
| `public_key_from_secret(secret_key_b64)` | `(str) -> str` | 导出公钥 |

<a id="merkle--hashing"></a>
<a id="merkle-hashing"></a>

### Merkle 与哈希

| 函数 | 签名 | 说明 |
|----------|-----------|-------------|
| `hash_object(obj)` | `(Any) -> str` | 规范化 JSON 的 SHA-256 |
| `merkle_root_from_hex_leaves(leaves)` | `(list[str]) -> str \| None` | Merkle 根 |
| `merkle_root_for_audit_entries(entries)` | `(list[Any]) -> str \| None` | 审计条目的 Merkle 根 |
| `intent_hash(intent)` | `(Any) -> str` | 意图哈希 |
| `prev_hash_for_entry(prev_entry)` | `(Any) -> str` | 前一条目的哈希 |

<a id="schema-validation"></a>

### 模式验证

| 函数 | 签名 | 说明 |
|----------|-----------|-------------|
| `validate_schema(schema_name, data)` | `(str, Any) -> dict` | 返回 `{"valid": bool, "errors": [...]}` |
| `validate_bundle(bundle)` | `(dict) -> dict` | 验证完整的 bundle |

<a id="bundle-builder"></a>

### bundle 构建器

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

### bundle 签名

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

### bundle 验证

```python
# Signature (not runnable)
verify_signed_bundle(
    signed_bundle: dict[str, Any],
    public_key_b64: str | None = None,
) -> dict[str, Any]  # {"verified": bool, "errors": [...]}
```

验证内容：模式、Ed25519 签名、`bundle_hash`、`merkle_root`、`intent_hash` 链、`prev_hash` 链。

<a id="v2-bundles"></a>

### V2 bundle

`BundleBuilderV2`、`sign_bundle_v2` 和 `verify_signed_bundle_v2`（位于 `dcp_ai.v2`）移植自 TypeScript SDK 的 `builder-v2.ts`、`signer-v2.ts` 和 `verify-v2.ts`。构件是 `SignedPayload` 字典（`{"payload", "payload_hash", "composite_sig"}`）；bundle 签名是针对清单的复合签名。

**模式校验（V2-2；自 2.10.2 起）。** `verify_signed_bundle_v2` 和其他 V2 验证函数会在策略和时钟检查之后、验证器检查清单、载荷哈希、密钥和签名之前，先按 `schemas/v2` 校验已签名 bundle 的封装和四个载荷；先进行验证的 `admit_signed_bundle_v2` 和实验性候选验证器也经过同一关卡，而 `evaluate_admission_v2` 接收先前的结果，不执行该关卡。校验失败的 bundle 返回 `verified: false` 和 `schema: <JSON pointer> <keyword>[ <member>]` 错误（最多 16 条，随后是 `schema: further errors not listed`），不含密码学细节。封闭对象中的未知成员会被拒绝；在开放对象中（例如 intent 的 `target`），已声明的成员保留其约束，只有附加成员不被检查。清单中的 `session_issued_at` 和 `session_expires_at` 存在时必须是字符串，不能是 `null`。`date-time` 遵循参考验证器的 ajv-formats 3.0.1 检查，这不是严格的 RFC 3339。**接受范围变化：** 以前能通过验证的模式无效 bundle 现在会被拒绝。没有仅做模式校验的 API。参见[覆盖映射](../../docs/conformance/SECURITY_COVERAGE.md#schema-and-cryptographic-api-boundary)。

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

**会话过期（2.13.0 及更高版本）。** 未传入 `session_expires_at` 时，`sign_bundle_v2` 和 `sign_bundle_v2_classical_only` 会给没有 `session_expires_at` 的清单设定签名时刻加上该 bundle 安全等级默认时长的值，等级即验证器根据意图和策略决定计算出的等级：routine 为 86400 s，standard 为 14400 s，elevated 为 3600 s，maximum 为 900 s（`session_issued_at` 为签名时刻）。清单中已有的过期时间保持不变；`session_expires_at="<RFC 3339>"` 设定另一个过期时间；`session_expires_at=None` 则不带过期时间签名，与以前传入 `None` 时相同，因此把自身默认值 `None` 原样传下去的包装器也会不带过期时间签名。`strict-v1` 最多允许 300 s，在其下请显式传入过期时间。

验证器还会检查每个构件自身的复合签名（RPR 用委托人的 `binding_keys`，其余用护照密钥），并在所有策略模式下拒绝存在但无效的 PQ 签名。模式取策略模式与安全等级模式中较严格者（规范 §14.3），`details["resolved_tier"]` 报告该等级。

<a id="receipts-for-mcp-tool-calls"></a>

### MCP 工具调用的回执

**尚未发布：在 `main` 的源代码中。** `dcp_ai.mcp` 为使用 `mcp` 软件包 2.x 编写的 MCP 服务器的每次工具调用添加一张已签名的回执。
它们与 [`@dcp-ai/anthropic-mcp`](../../integrations/anthropic-mcp/README.md) 的回执相同：两个软件包可以互相验证对方的回执。从检出副本安装：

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

客户端请求短回执，并逐一检查：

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

不提出请求的客户端会在 `_meta.dcp_receipt` 中得到完整回执；如果服务器没有 `short_receipts=True`，所有客户端都是如此。[短回执](../../integrations/anthropic-mcp/README.md#short-receipts)
说明了它能节省多少、哪些调用带有两种签名、`held` 中的游标为何是私有的，以及服务器重启的代价。

`DcpReceipts` 接受 `ReceiptIssuer` 的选项：`classify(tool, arguments)` 说明一次调用做什么，`decide(intent)` 批准、升级或阻止它，
`applied_policy_hash` 是你的策略的哈希，使用你自己的 `decide` 时必填。未获批准的调用不会运行，其错误结果同样带有回执。`ReceiptIssuer` 和客户端函数位于
`dcp_ai.v2.receipt`，它不需要 `mcp` 软件包，可用于以其他方式编写的服务器或客户端。

有三项限制来自 `mcp` 软件包：协议错误（`MCPError`）没有结果，因此不带回执；客户端会丢弃结果中它不认识的字段，因此这类结果的回执与结果不匹配；
扩展看不到服务器的工具列表，因此对不存在的工具的调用也会得到回执，其中带有客户端发送的名称和结局 `failed`。

<a id="admission-trusted-principals-and-strict-v1"></a>
<a id="admission-trusted-principals-and-strict-v1-unreleased"></a>

### 准入：Trusted Principals 与 strict-v1

已验证的 bundle 是由其列出的密钥签署的；这并不能证明委托人是谁。只有当委托人签名是用你的信任集合中列出的某个委托人的密钥做出时，准入才会接受该 bundle；还可以选择在由运营方固定的 `strict-v1` 配置下进行（混合签名、已签名的受众、最长 300 秒的会话、新近的吊销快照）。

```python
# Fragment, inside an async function: trust_set comes from operator configuration, signed_bundle from the request, snapshot from your revocation source, registry as in V2 Bundles.
from dcp_ai.v2 import admit_signed_bundle_v2, create_principal_trust_store, resolve_strict_v1_profile

trust = create_principal_trust_store(trust_set)  # AdmissionConfigError on a bad trust set
profile = resolve_strict_v1_profile({"profile": "strict-v1", "verifier_id": "api.acme.example"})
result = await admit_signed_bundle_v2(signed_bundle, registry, profile=profile, trust=trust, revocation=snapshot)
# result["verified"], result["principal_trust"], result["profile_compliance"], result["admitted"],
# result["action_authorized"] (always False), result["errors"] [{"code", "message"}]
```

- `verify_signed_bundle_v2(bundle, registry, policy, now_ms=...)` 接受一个可选的时钟，并报告 `details["signer_keys"]`；不提供时行为与以前相同。
- `evaluate_admission_v2` 评估你已有的验证结果（不做密码学运算，也没有 I/O）并信任该结果；`revocation_subjects` 列出吊销信息源必须回答的对象，`deny_list_revocation_source(url)` 读取参考吊销服务的拒绝列表；使用 `workers=DenyListWorkers(max_workers=...)` 时，其下载线程会被计数并设上限，直到真正结束（选择加入；参见 FastAPI 的 README）。
- FastAPI：`DCPVerifyMiddleware(app, require_bundle=True, trusted_principals=..., profile=..., revocation_source=...)`；参见 [`integrations/fastapi/README.md`](../../../../integrations/fastapi/README.md)。指南：[`docs/ADMISSION.md`](../../../../docs/ADMISSION.md)。规范和代码：[`spec/profiles/admission`](../../../../spec/profiles/admission/README.md)。

<a id="delegation-chains-dcp-09-35"></a>
<a id="delegation-chains-dcp-09-35-unreleased"></a>

### 委托链（DCP-09 §3.5）

根委托书由人类签署（`create_delegation_mandate`）；持有它的智能体可以向另一个智能体签发
子委托书（`create_sub_mandate`），用其自己的密钥签名。`verify_mandate_chain` 从根开始、离线地检查
整条链：直到人类的签名、与父级的链接和深度、`sub_delegation`、
嵌套的有效期窗口、权限收窄（操作、`data_classes` 和 `limits` 只能缩小）、安全等级
下限以及吊销。它把所有时间作为以毫秒计的 RFC 3339 时刻读取，包括年 0000 以及跨越年 0000 或 9999 的偏移，并把 `now`
向下截断到毫秒。默认的 `now=None` 表示当前时间。naive 的 `now` 与以前一样视为 UTC（不同于
`verify_mandate_validity`），其他任何不是 `datetime` 的 `now` 返回 `verification time is not an instant`（自 2.10.2 起）。同一委托书的 `authority_scope` 中重复的领域（包括根）会导致链被拒绝；领域按精确字符串比较，
不做大小写折叠、去除空白或 Unicode 规范化（自 2.10.2 起）。`verify_mandate_validity(mandate, revoked_ids, now=...)` 在 aware 的 `now`（默认为当前时间；naive 的 `datetime` 会被
拒绝）时检查一份委托书的 `mandate_id`、本地吊销和有效期窗口。它使用以毫秒计的 RFC 3339 时刻，两端都包含；缺失、格式
错误或颠倒的窗口无效。已吊销的 ID 必须是集合（`set`、`frozenset` 或 dict 的键视图）；列表或字符串会被拒绝。它返回结果
而不是抛出异常，不检查签名、范围或链，也不授权任何操作。这在 2.10.2 及之后的版本中。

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

### 实验性：规范化候选 `dcp-jcs-v2`（选择加入）

非规范性，也未启用：`dcp-jcs-v1` 仍是唯一的规范化配置，任何默认值、构建器、
签名器或验证器都不变。这些模块不由 `dcp_ai.v2` 重新导出；它们只为自行导入的调用方提供，Python 2.10.0 也是如此。已验证的候选 bundle 不授予信任或准入。
设计和契约：[`docs/proposals/canonicalization-candidate`](../../../../docs/proposals/canonicalization-candidate/README.md)
（§15 入口、§16 路由器、§17 验证器、§18 生成器）。

| 模块 | API |
|---|---|
| `dcp_ai.v2.experimental_candidate_ingress` | `experimental_candidate_ingress(data)`：`CandidateIngressAccept(value, canonical, canonical_sha256)` 或 `CandidateIngressReject(reject_class, offset)` |
| `dcp_ai.v2.experimental_candidate_router` | `create_router(transport=..., accepted_profiles=..., historical=...)`；解码器 `JSON_LOADS_BYTES` 和 `JSON_LOADS_STRICT_DECODE`，都不是默认值 |
| `dcp_ai.v2.experimental_candidate_verify` | `create_verifier(...)`，然后 `await verifier.verify(data, registry, policy=None, now_ms=None)`：路由、所进入的验证器及其结果 |
| `dcp_ai.v2.experimental_candidate_produce` | `sign_payload(registry, context, input, keys)` 和 `sign_bundle(registry, parts, signer, options)`，在调用时检查并复制输入，返回一个 awaitable；`ExperimentalCandidateProduceError` 表示因输入的取值域或形式而产生的拒绝，在调用任何签名器之前抛出 |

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

### Pydantic 模型

所有 DCP v1 构件都以带自动验证的 Pydantic v2 模型提供：

`ResponsiblePrincipalRecord`, `AgentPassport`, `Intent`, `IntentTarget`, `PolicyDecision`, `AuditEntry`, `AuditEvidence`, `CitizenshipBundle`, `SignedBundle`, `BundleSignature`, `SignerInfo`, `RevocationRecord`, `HumanConfirmation`

**V2 模型**（`dcp_ai.v2.models`），带有 V2 模式的字段。枚举值（生命周期状态、
终止模式、争议状态等）是这些模型的 `Literal` 字段，而不是单独的类：

- 核心 V2：`ResponsiblePrincipalRecordV2`, `BlindedResponsiblePrincipalRecordV2`, `AgentPassportV2`, `KeyEntryV2`, `IntentV2`, `PolicyDecisionV2`, `AuditEventV2`, `PQCheckpoint`, `BundleManifest`, `VerifierPolicy`, `DcpCapabilities`
- DCP-05 — 生命周期：`CommissioningCertificate`, `VitalityMetrics`, `VitalityReport`, `DecommissioningRecord`
- DCP-06 — 继承：`DigitalTestament`, `SuccessorPreference`, `SuccessionRecord`, `MemoryTransferManifest`, `MemoryTransferEntry`, `DualHashRef`
- DCP-07 — 争议：`DisputeRecord`, `ArbitrationResolution`, `JurisprudenceBundle`, `ObjectionRecord`
- DCP-08 — 权利：`RightsDeclaration`, `RightEntry`, `ObligationRecord`, `RightsViolationReport`
- DCP-09 — 委托：`DelegationMandate`, `SubMandate`, `SubDelegationPolicy`, `AuthorityScopeEntry`, `AdvisoryDeclaration`, `PrincipalMirror`, `InteractionRecord`, `AwarenessThreshold`, `ThresholdRule`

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

### 域分离（V2）

**V2 域分离上下文：** `Bundle`, `Intent`, `Passport`, `Revocation`, `Governance`, `Lifecycle`, `Succession`, `Dispute`, `Rights`, `Delegation`, `Awareness`

<a id="development"></a>

## 开发

```bash
# Install in development mode
pip install -e ".[dev]"

# Run tests
pytest -v

# Async tests
pytest -v --asyncio-mode=auto
```

<a id="dependencies"></a>

### 依赖

- `pynacl` — Ed25519 密码学
- `jsonschema` — JSON Schema 验证
- `pydantic` v2 — 数据模型
- `typer` — CLI 框架
- `pqcrypto` ≥ 1.0 — ML-DSA-65、SLH-DSA-192f、ML-KEM-768（FIPS 204/205/203）
- `cryptography` — 用于 DCP-04 A2A 会话的 AES-256-GCM

<a id="license"></a>

## 许可证

Apache-2.0
