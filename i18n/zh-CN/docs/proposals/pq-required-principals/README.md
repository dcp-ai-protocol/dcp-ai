<sub>[English](../../../../../docs/proposals/pq-required-principals/README.md) · **中文** · [Español](../../../../es/docs/proposals/pq-required-principals/README.md) · [日本語](../../../../ja/docs/proposals/pq-required-principals/README.md) · [Português](../../../../pt-BR/docs/proposals/pq-required-principals/README.md)</sub>

<a id="post-quantum-required-principals-require_pq"></a>

# 要求后量子签名的委托人（`require_pq`）

> 本文是[英文版](../../../../../docs/proposals/pq-required-principals/README.md)的参考译文，更新于 01/12/2026。这是非规范性的提案；如有出入，以英文版为准。标识符和代码块保持原文，不作翻译。

| | |
|---|---|
| **日期** | 2026 年 12 月 1 日 |
| **版本** | 1 |
| **分类** | 公开 |
| **状态** | **提案，不具规范效力。** 没有任何 SDK、schema 或默认值实现它；验证和准入按现行规定运作 |

> **注意。** 本文档为依据信任集准入 bundle 的验证器提出一条需选择启用的规则，并记录其设计。它不改变任何规范、schema、
> SDK 或默认值，这里的任何内容都不是一致性要求。欢迎在 issue 中提出意见。

<a id="1-problem"></a>

## 1. 问题

在 `pq_over_classical` 绑定中（[DCP-AI v2.0 §5.1](../../../../../spec/DCP-AI-v2.0.md)）：

```
classical_sig = Classical.Sign(ctx ∥ 0x00 ∥ C(payload))
pq_sig        = PQ.Sign(ctx ∥ 0x00 ∥ C(payload) ∥ classical_sig)
```

后量子签名覆盖经典签名，反之则不然。正如 DCP-AI v2.0 和[密码学配置文件](../../../../../spec/profiles/crypto/README.md)的
实现说明所述，删除后量子签名并把绑定重新标记为 `classical_only`，在有效验证模式为 `classical_only` 或
`hybrid_preferred` 时会被接受，在 `hybrid_required` 和 `pq_only` 下则被拒绝。

这带来两个后果：

1. **重新标记。** 面对经典攻击者，这只是还原出签名者真正签署的内容：它降低的是验证器报告的保证级别，而不是真实性。
2. **签名者一方无从防护。** 将来能够伪造 Ed25519 的攻击者（量子攻击者）可以伪造 `classical_only` 签名，而处于
   `classical_only` 或 `hybrid_preferred` 模式的验证器无法把它们与真实的签名区分开来。`hybrid_preferred` 正是 `standard`
   层级所对应的模式。一个始终进行混合签名的委托人没有办法表明这一点。

关键在于第 2 项，而且任何消息格式的改变都无法弥补它：伪造者会按验证器仍然接受的任何格式签名，而带有可通过验证的
后量子组件的 `pq_over_classical` 签名，无论采用何种格式，本来就在伪造者的能力之外。能够弥补它的，是一条验证器规则：
其输入来自伪造者无法篡改的来源，并要求存在一个由受信任后量子密钥生成、且通过验证的后量子组件。

[`strict-v1` 准入配置文件](../../../../../spec/profiles/admission/README.md)已经为已准入的 bundle 做到了这一点：它对每个
风险等级都要求 `hybrid_required`。本提案面向的是不使用 `strict-v1`、而依据信任集进行准入的部署，以及 bundle 准入所不
覆盖的签名。

<a id="2-goals"></a>

## 2. 目标

- C1. 可以在攻击者无法伪造的来源（运营方的信任集）中把一个委托人声明为必须使用后量子签名。此后，无论验证模式如何，
  验证器都会拒绝该委托人所做的、缺少一个**由同一信任集为同一委托人列出的后量子密钥**生成并通过验证的后量子组件的每一个
  签名。
- C2. 该规则适用于每一条查询信任集的路径，本文档准确说明了适用于哪些地方；它不声称覆盖其他地方。
- C3. 除非运营方设置该标志，否则验证器现在接受的任何内容都不会被拒绝；传输格式不变。
- C4. 不改变 `dcp-jcs-v1`、现有的上下文标签或 NIST KAT。

<a id="3-proposal-require_pq-per-principal-in-the-trust-set"></a>

## 3. 提案：在信任集中按委托人设置 `require_pq`

信任集中的委托人（[`principal_trust_set.schema.json`](../../../../../schemas/v2/principal_trust_set.schema.json)、
[docs/ADMISSION.md](../../../../../docs/ADMISSION.md)）新增一个可选成员：

```json
{ "human_id": "human:acme-ops", "require_pq": true, "keys": [ ... ] }
```

**规则。** 在查询信任集的路径上检查一个由 `require_pq: true` 的委托人的密钥所做的签名时：

1. 其绑定必须带有后量子组件（`pq_over_classical`）；
2. 该组件必须通过验证；
3. 其密钥必须是信任集中为**同一委托人**列出的后量子密钥，并在验证器的时间处于 active 状态且在其有效期窗口内（信任集的
   `not_before`、`expires_at` 和 `status` 具有权威性）；
4. 否则，该签名以一个新的错误代码（`principal_requires_pq`）被拒绝，在每种模式下都是如此，包括 `classical_only` 和
   `hybrid_preferred`。在 `pq_only` 下，经典组件无需通过验证，与现在相同。

采用现有 `pq_over_classical` 绑定的签名满足该规则：Ed25519 的伪造者无法用受信任的密钥生成可通过验证的 ML-DSA-65 组件。
该委托人以前所做的签名，只要带有其后量子部分，就仍然可以验证。该标志按委托人而不是按密钥设置，因此在运营方于信任集中
轮换该委托人的密钥期间，它也覆盖第二个经典密钥，以及根本不指明任何后量子密钥的 `classical_only` 签名。

**适用范围（C2）。**

| 路径 | 现在 | 设置 `require_pq` 后 |
|---|---|---|
| Bundle 准入（`evaluateAdmissionV2` 及其 Python、Go 和 Rust 对应函数）：bundle 清单和 RPR 签名 | 密钥的信任锚定；只有在 `strict-v1` 下才要求混合签名 | 规则适用于这两个签名 |
| 委托准入（DCP-09 根授权书、`human_composite_sig`） | 信任锚定 | 适用规则 |
| 多方授权（`mpa-v1`） | 已经要求混合签名 | 不变（已经满足） |
| 加载信任集的参考服务器和中间件 | 与准入相同 | 与准入相同，通过相同的函数 |
| 单独使用的 `verifySignedBundleV2`，以及不加载信任集的人工确认、司法管辖区证明和吊销记录的验证器 | 没有信任集 | **不覆盖。** 没有信任集，就没有任何东西能保护验证器免受经典算法伪造者的攻击：伪造者连密钥也会一并伪造。 |

**代理签名（第二阶段）。** `require_pq` 委托人的已准入 bundle 携带一本护照，其密钥由该委托人的后量子签名认证。第二阶段
把该规则扩展到对照该护照检查的代理自身的签名（DCP-05 至 DCP-09 的记录、A2A 握手）：它们需要一个由该护照中的密钥生成
并通过验证的后量子组件。这不需要修改 `key_entry`；而在护照中按密钥设置标志则需要修改，现有的验证器会拒绝这种做法（该
schema 是封闭的）。拟议的 A2A 握手修订（[a2a-handshake-r2](../../../../../docs/proposals/a2a-handshake-r2/README.md)）
已经对每个握手签名都提出了这一要求。

**实现说明。** 一次验证所报告的密钥（TypeScript 中的 `SignerKeyUse`）还必须记录绑定以及后量子组件是否通过验证，这样
准入和验证缓存就能在不重复验证的情况下应用该规则。

**部署顺序。** 信任集 schema 是封闭的，加载器会拒绝未知成员，因此带有 `require_pq` 的信任集会使较旧的 SDK 在加载时
失败。在运营方设置该标志之前，每个读取信任集的验证器都必须先升级。

<a id="4-considered-and-deferred-a-pq_over_classical_v2-binding"></a>

## 4. 考虑过但推迟的方案：`pq_over_classical_v2` 绑定

一种新的绑定，让经典组件也承诺绑定版本、两种算法以及后量子公钥，将使重新标记失去作用（§1 第 1 项）：

```
M'            = ctx ∥ 0x00 ∥ "DCP-AI.Composite.v2" ∥ 0x00
                ∥ u8(len(alg_c)) ∥ alg_c ∥ u8(len(alg_pq)) ∥ alg_pq
                ∥ SHA-256(alg_pq ∥ 0x00 ∥ pq_public_key)          (32 bytes)
                ∥ C(payload)
classical_sig = Classical.Sign(M')
pq_sig        = PQ.Sign(M' ∥ classical_sig)
```

`M'` 只有一种解析方式，其哈希与 kid 有相同的原像（[DCP-AI v2.0 §3.2](../../../../../spec/DCP-AI-v2.0.md)）。DCP 中的每条
签名消息都以上下文标签和 `0x00` 开头；在现有消息中，接下来的字节开始规范 JSON，而在 `M'` 中它是 `D`，因此无论对哪个
组件，两者都不会被混淆。

之所以推迟，是因为它不能针对伪造者增加任何保护（这由 §3 完成），同时它要求四个 SDK 中每个指明绑定的地方都接受新的值，
并且会使紧凑呈现失去意义，而紧凑呈现正是为低层级剥离后量子部分。可以在考虑 RFC 10073 风格的复合密钥类型时一并重新
评估它，该类型通过一个复合密钥和一个标签把两个组件绑定在一起。

**相关的加固措施，与绑定无关：** 上面的论证依赖于签名载荷是 JSON。域分离辅助函数（`domainSeparatedMessage` 及其对应
函数）可以拒绝包含 `0x00` 的载荷字节；规范 JSON 从不包含它，因此任何符合规范的调用方都不受影响。

<a id="5-comparison"></a>

## 5. 比较

| | 现在（`pq_over_classical`） | `require_pq` | 推迟的 v2 绑定 | RFC 10073 复合 ML-DSA |
|---|---|---|---|---|
| 组件所签的消息 | 经典签名覆盖 `ctx ∥ 0x00 ∥ payload`；PQ 签名覆盖它加上经典签名 | 不变 | 两者都覆盖 `M'`；PQ 还覆盖经典签名 | 两个组件并行覆盖 `M' = Prefix ∥ Label ∥ len(ctx) ∥ ctx ∥ PH(M)`（§2.2） |
| 密钥 | 独立的密钥和 kid | 不变 | 不变 | 一个复合密钥；§9.3 禁止在其他地方重用组件密钥 |
| 剥离 PQ 部分 | 得到有效的 `classical_only` 签名 | 对已标记的委托人拒绝 | 对 DCP 验证器无用 | 两个组件都具有弱不可分离性，ML-DSA 还具有有限的强不可分离性（§9.2.3，采用 RFC 9955 的定义） |
| 签名者能否要求 PQ | 否 | 能，按委托人，通过运营方的信任集 | 单靠它不能 | 隐含在复合密钥中 |

<a id="6-planned-vectors"></a>

## 6. 计划中的向量

一个新的 `tests/interop/v2/require_pq_vectors.json`，覆盖准入、委托准入和多方路径：

- **接受：** 带有现有 `pq_over_classical` 签名的已标记委托人，在每种模式下；未标记的委托人，在每种模式下结果都与现在
  相同（回归）。
- **拒绝：** 已标记的委托人带有 `classical_only` 签名，在 `classical_only` 和 `hybrid_preferred` 下；带有被剥离并重新
  标记的签名；带有未通过验证的后量子组件；带有不在信任集中、属于另一个委托人、在信任集中已过期或已吊销，或尚未到
  `not_before` 的后量子密钥。
- **配置：** `require_pq` 类型错误的信任集。

<a id="7-impact"></a>

## 7. 影响

| 领域 | 变更 |
|---|---|
| SDK（TypeScript、Python、Go、Rust；WASM 来自 Rust） | 信任集加载器读取 `require_pq`；准入、委托准入和多方评估器应用该规则；所报告的签名者密钥记录绑定和 PQ 结果；新的错误代码 |
| Schema | `principal_trust_set.schema.json`：可选的 `require_pq` |
| 规范 | 准入配置文件（规则、错误代码、覆盖和不覆盖的路径）、DCP-AI v2.0 §7 和 §19、密码学配置文件、`docs/ADMISSION.md`；五种语言 |
| 服务器和中间件 | 无新内容：它们传递已经加载的信任集 |

<a id="8-proposed-choices"></a>

## 8. 建议的选择

| 问题 | 建议的答案 |
|---|---|
| 在信任集中按委托人设置 `require_pq` | 是，在次版本中发布，并遵循 §3 的部署顺序 |
| 扩展到已准入 bundle 中代理自身的签名 | 是，在第一阶段之后，与 A2A 握手工作一同进行 |
| 新绑定 `pq_over_classical_v2` | 推迟（§4） |
| 在域分离辅助函数中拒绝载荷字节中的 `0x00` | 是，作为一项与绑定无关的小型加固 |

<a id="9-references"></a>

## 9. 参考资料

- [DCP-AI v2.0](../../../../../spec/DCP-AI-v2.0.md) §3.2、§4、§5、§7、§19；
  [准入配置文件](../../../../../spec/profiles/admission/README.md)；
  [密码学配置文件](../../../../../spec/profiles/crypto/README.md)（实现说明）；
  [CANONICALIZATION_PROFILE.md](../../../../../spec/CANONICALIZATION_PROFILE.md) 规则 3（控制字符须转义）。
- [RFC10073] RFC 10073，2026 年 11 月，Proposed Standard：composite ML-DSA（原 draft-ietf-lamps-pq-composite-sigs；
  §2.2 消息代表值，§9.2.3 不可分离性，§9.3 密钥重用）。
- [RFC9955] RFC 9955，2026 年 7 月（§1.3.3 和 §1.3.4：弱不可分离性和强不可分离性，源自 N. Bindel, B. Hale,
  *A Note on Hybrid Signature Schemes*, ePrint 2023/423）。
- N. Bindel, U. Herath, M. McKague, D. Stebila, *Transitioning to a Quantum-Resistant Public Key Infrastructure*,
  PQCrypto 2017, LNCS 10346, ePrint 2017/460（提出了混合签名的不可分离性）。
- [FIPS204] NIST, *Module-Lattice-Based Digital Signature Standard*, FIPS 204，13/08/2024（§5.2 上下文字符串）；
  [FIPS205] NIST, *Stateless Hash-Based Digital Signature Standard*, FIPS 205，13/08/2024（§10.2 上下文字符串）。
