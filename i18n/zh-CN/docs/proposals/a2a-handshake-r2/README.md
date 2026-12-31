<sub>[English](../../../../../docs/proposals/a2a-handshake-r2/README.md) · **中文** · [Español](../../../../es/docs/proposals/a2a-handshake-r2/README.md) · [日本語](../../../../ja/docs/proposals/a2a-handshake-r2/README.md) · [Português](../../../../pt-BR/docs/proposals/a2a-handshake-r2/README.md)</sub>

<a id="a2a-handshake-revision-2-dcp-a2ar2"></a>

# A2A 握手修订版 2（`dcp-a2a/r2`）

> 本文是[英文版](../../../../../docs/proposals/a2a-handshake-r2/README.md)的参考译文，更新于 02/12/2026。这是非规范性的提案；如有出入，以英文版为准。标识符、消息名、标签和代码块保持原文，不作翻译。

| | |
|---|---|
| **日期** | 2026 年 12 月 1 日（2026 年 12 月 2 日更新） |
| **版本** | 2 |
| **分类** | 公开 |
| **状态** | **提案，不具规范效力。** [DCP-04 §3](../../../../../spec/DCP-04.md#3-handshake-protocol) 仍处于修订中，其提示继续有效。四个 SDK 在 `main` 上以源代码形式实现了本修订，不在任何已发布版本中（§13） |

> **注意。** 本文档提出替换 DCP-04 §3 的握手以及 §4 中密码学部分的方案，并记录其设计。它不改变任何规范、schema
> 或默认值；各 SDK 通过一个新的 API 实现它（§13）。在 DCP-04 §3 的修订版发布之前，该节的提示继续适用：不要按现有
> 文本实现 §3，也不要把用它建立的会话视为已认证。这里的任何内容都不是一致性要求。欢迎在 issue 中提出意见。

<a id="1-summary"></a>

## 1. 摘要

DCP-04 §3 中发布的握手（下文称 **r1**）自 2026 年 11 月 18 日起处于修订中。正如其提示所述，它的消息没有用代理的密钥签名，
因此完成握手并不能确定另一端是哪个代理。本提案描述 **r2**：一种以签名认证的密钥交换，采用 TLS 1.3 和 SIGMA-I 的风格：

- **一次使用 X-Wing（ML-KEM-768 + X25519）的临时密钥交换**，其组合器绑定 X25519 的密文和公钥。
- **单一的滚动握手转录（transcript）哈希**，覆盖每条握手消息，包括协商、双方的 bundle 和 KEM 值。
- **每个代理用自己护照中的密钥对握手转录签名**，签名是新上下文 `DCP-AI.v2.A2AHandshake` 下的 Ed25519 + ML-DSA-65
  复合签名；并用从共享秘密派生的密钥**对其计算 MAC**（Finished）。bundle 表明哪些密钥属于哪个代理和委托人；签名表明
  对端在本次会话中持有这些密钥。
- **经过认证的身份是（委托人 `human_id`，`agent_id`）这一对。** 对端的 bundle 必须通过针对本地信任集的准入，并且发起方
  要检查响应方正是它想要联系的那一对。代理标识符由各委托人自行选择，因此单凭 `agent_id` 无法跨委托人识别一个代理。
- **TLS 1.3 风格的密钥编排**（带标签的 HKDF）为每个方向提供独立的密钥、确定性的 AEAD nonce 以及单一的 256 位
  `session_id`。
- **会话随对端的凭据一同结束**：其生命周期以对端的 bundle 和密钥为上限，并在会话期间重新检查吊销。
- **显式的版本控制，不回退，并留有扩展途径**：r2 实现从不使用 r1，忽略未知的提议和扩展（它们仍进入握手转录），也从不
  以更短的提议重试。
- **带挑战的会话恢复**作为单独的扩展规定（§12），本提案不将其纳入首个实现。

```
Initiator I                                              Responder R
  A2A_HELLO       protocols, suites, sig suites, X-Wing pk_e,
                  nonce_I, responder_agent_id, min tier        ------>
                                                               <------  A2A_WELCOME   suite, nonce_R, X-Wing ct
                                                                          {R identity: bundle, tier, ...}
                                                                          {R signature over TH(3)}
                                                                          {R Finished over TH(4)}
  A2A_CONFIRM     {I identity: bundle, capabilities, delegation}
                  {I signature over TH(7)}
                  {I Finished over TH(8)}                      ------>
                                                               <------  A2A_RECORD [established]
  A2A_RECORD [data] <=================== per-direction keys ===================> A2A_RECORD [data]

  {...} = encrypted under the handshake traffic key of the sender's direction
```

<a id="2-scope"></a>

## 2. 范围

r2 替换 DCP-04 §3（握手）以及 §4 中的密码学部分：密钥交换及其组合器、会话密钥派生、会话标识符、消息保护、密钥更新和
会话恢复。它还修订 [DCP-09 §8](../../../../../spec/DCP-09.md) 的委托扩展，该节的提示指向同一修订。发现（§2）、信任模型
（§5，在下文 §8 中重述）、审计（§6）和传输（§7）保持原有结构。

<a id="3-threat-model-and-goals"></a>

## 3. 威胁模型与目标

**攻击者。**

- 网络攻击者：能读取、丢弃、重新排序、重放、反射和注入消息，并能与诚实代理开启任意数量的会话（Dolev–Yao）。
- 持有任意数量已公布或截获的 bundle、但不持有其护照私钥的攻击者。
- 恶意但合法的一方：本地信任集中的某个委托人，拥有自己有效的 bundle 和密钥，试图冒充另一个代理或委托人，或让诚实的
  一方以为自己在与别人通信（身份错绑，也称未知密钥共享 [SIGMA] [UKS]）。
- 现在就记录流量的*先收集、后解密*（harvest-now-decrypt-later）量子攻击者；以及未来能伪造 Ed25519 并攻破 X25519、
  但无法攻破 ML-DSA-65 或 ML-KEM-768 的主动量子攻击者。
- 之后攻陷某个代理的长期护照密钥或某个会话状态的攻击者。

**目标。**

| Id | 目标 | 在 r2 中的含义 |
|---|---|---|
| G1 | 与 DCP 身份绑定的双向认证 | 当 I 完成握手时，R 就是 I 想要联系的那一对（`human_id`，`agent_id`），已被 I 的信任集准入，并且 R 与 I 运行了本次握手。对 R 对称成立，R 获知 I 的那一对。绑定到该委托人某个已准入 bundle 的护照密钥。 |
| G2 | 前向保密 | 即使之后双方的护照密钥或信任集被攻陷，会话密钥仍然保密。 |
| G3 | 握手转录绑定 | 双方对每条握手消息达成一致：版本、套件、签名套件、扩展、层级、KEM 值、nonce、身份、能力和委托。任何改动都会使握手失败。R 在握手之后决定的内容（`established`）由从完整握手转录派生的密钥保护。 |
| G4 | 稳健的混合 KEM | 只要 ML-KEM-768 或 X25519 中任一个安全，共享秘密就保持保密，KEM 也保持 IND-CCA。 |
| G5 | 带挑战的会话恢复 | 仅当实现了 §12 的扩展时：会话恢复不能被重放或反射，需要双方新的活性证明，保持前向保密，并且从不重用密钥或计数器。 |
| G6 | 按方向区分的密钥 | 方向之间不共享任何密钥、nonce 或计数器；把记录反射回其发送方会失败。 |
| G7 | 后量子认证 | 一方只有用 ML-DSA-65 组件通过验证的复合签名才能完成认证，并且所用的每个信任来源（信任集、目录）本身都经过后量子认证；仅凭 Ed25519 伪造无法完成认证。 |
| G8 | 抗降级 | 任何攻击者都无法让两个 r2 参与方商定比无干扰时双方会选择的更弱的版本、套件、签名套件或层级。 |
| G9 | 受凭据约束 | 会话的存续不会超过对端的 bundle 或握手密钥，并在对端或其密钥被吊销后的有限时间内结束。 |

**非目标。** 对主动攻击者隐藏响应方的身份（它在发起方认证之前就被揭示，与 TLS 1.3 和 SIGMA-I 相同）；对被动观察者
隐藏 `responder_agent_id`（类似 TLS SNI）；流量分析；超出 §16 的拒绝服务；针对主动攻击者的攻陷后安全（§10）；授权
（准入和认证从不授权任何操作，见 [docs/ADMISSION.md](../../../../../docs/ADMISSION.md)）。

<a id="4-design-choices-and-comparison-with-known-designs"></a>

## 4. 设计选择及与已知设计的比较

<a id="41-what-r2-borrows"></a>

### 4.1 r2 借鉴了什么

| r2 的元素 | 取自 | 原因 |
|---|---|---|
| 对握手转录签名，再用来自密钥交换的密钥对其计算 MAC | SIGMA（"sign-and-MAC"）[SIGMA]；TLS 1.3 CertificateVerify + Finished [TLS13 §4.4.3, §4.4.4] | 覆盖两个临时值以及签名者自身身份的签名可防止冒充和身份错绑；MAC 确认密钥并把身份与之绑定。可直接使用 DCP 现有的签名密钥。 |
| 覆盖所有消息的滚动握手转录哈希 | TLS 1.3 transcript hash [TLS13 §4.4.1]；Noise 握手哈希 `h` 和 `MixHash` [Noise §5.2] | 一个值绑定整个协商；降级和拼接会在签名或 Finished 处失败。 |
| 密钥交换之后加密的身份 | TLS 1.3（EncryptedExtensions、握手密钥下的 Certificate） | I 的 bundle、能力和授权书（委托人和组织标识符、范围）对被动观察者隐藏，而且 I 只在认证 R 之后才暴露自己（SIGMA-I）。对 R 而言隐藏的内容不多（其 `agent_id` 在 HELLO 中，其 bundle 通常是公开的），但保持了单一的代码路径。 |
| HKDF-Extract/Expand-Label 密钥编排、每个方向独立的流量秘密、`nonce = iv XOR seq` | TLS 1.3 [TLS13 §7.1, §7.3, §5.3]；HPKE `ComputeNonce` [RFC9180 §5.2]；Noise `Split()` [Noise §5.2] | 方向之间没有共享密钥，没有随机 IV 碰撞，各项派生经过域分离。 |
| X-Wing KEM | [XWING] §5.3：`SHA3-256(ss_M ∥ ss_X ∥ ct_X ∥ pk_X ∥ label)`；与 [HPKE-PQ] 的 `MLKEM768-X25519`（KEM id `0x647a`）是同一构造 | 只要任一组件是 IND-CCA，它就是 IND-CCA [XWING-PAPER]；尺寸固定；在四个 SDK 所在生态的库中已有提供，或易于组合实现（§15）。 |
| 被忽略但计入哈希的扩展，不回退 | TLS 1.3 的扩展规则和降级保护 [TLS13 §4.1.3, §4.2] | 以后的修订可以加入新的提议而不破坏 r2 参与方，提议也无法在不被察觉的情况下被删除。 |
| 带 binder 和新 KEM 的会话恢复（仅作为扩展） | TLS 1.3 `psk_dhe_ke` 和 PSK binder [TLS13 §4.2.9, §4.2.11]；针对 TLS 1.3 PSK 的 Selfie 攻击 [SELFIE] | 提供前向保密和挑战，并包含 TLS 部署后来所需的反射修复。 |

<a id="42-comparison"></a>

### 4.2 比较

| 属性 | r2（本提案） | TLS 1.3（双向认证） | Noise XX / PQNoise pqXX | SIGMA-I |
|---|---|---|---|---|
| 认证 | 覆盖握手转录的复合签名 + Finished | 签名（CertificateVerify）+ Finished | 静态 DH（XX）或静态 KEM（pqXX） | 签名 + MAC |
| 使用的长期密钥类型 | 现有的护照签名密钥 | 证书签名密钥 | 静态 DH/KEM 密钥 | 签名密钥 |
| 名称与密钥的绑定方式 | 信任集：委托人密钥 → bundle → 护照（`human_id`，`agent_id`） | CA 签发的证书 | 带外 | 带外（证书） |
| 前向保密 | 临时 X-Wing | 临时 (EC)DHE 或混合 | 临时 DH/KEM | 临时 DH |
| 握手转录绑定 | 滚动哈希，经签名并计算 MAC | 握手转录哈希 | `h`（MixHash） | 经签名的临时值 + 经 MAC 的身份 |
| 混合 KEM 组合器 | X-Wing | 各共享秘密的拼接；之所以安全，是因为密钥编排覆盖了包含各份额的握手转录 [RFC10024 §6] | 不适用（pqXX 分别混入每个 KEM） | 不适用 |
| 按方向区分的密钥 | 是 | 是 | 是（`Split`） | 是（通常如此） |
| 会话恢复 | 核心中没有；作为带 binder、挑战和角色绑定的扩展 | PSK + binder（+ (EC)DHE） | 不适用 | 不适用 |
| 身份保护 | I 防主动攻击者，R 防被动攻击者 | 客户端防主动攻击者，服务器防被动攻击者 | XX：I 防主动攻击者，R 防被动攻击者 [Noise §7.8] | I 防主动攻击者，R 防被动攻击者 |

<a id="43-alternatives-considered-and-not-chosen"></a>

### 4.3 考虑过但未选择的替代方案

1. **使用 TLS 1.3，并通过导出器把 DCP 身份绑定到它。** 每个代理将在采用混合密钥交换 [RFC10024] 的 TLS 连接上，用其
   护照密钥对一个 TLS 导出器值 [TLS13 §7.5] 签名。它复用一个经过审查的协议，需要的新密码学代码少得多。没有选它作为
   基础设计，原因是 DCP-04 承诺端到端的代理间信道和传输独立性（§1.1、§7），而 TLS 是逐跳的，通常在代理前面的网关或
   负载均衡器处终止：这时签名绑定的是网关的 TLS 会话。中继以及 Google A2A 集成所采用的 HTTP JSON-RPC 方式，都不会端到端
   地承载同一个 TLS 连接。此外，Python 标准库的 `ssl` 模块没有密钥材料导出器（已在 3.12 和 3.13 上核实）。对于由代理自己
   终止 TLS 的部署，它仍是一个可靠的选项；以后的配置文件可以对其作出定义。
2. **使用长期 KEM 密钥的 Noise 或 KEMTLS 式认证** [PQNOISE] [KEMTLS]。无需签名且已有充分分析，但 DCP 身份是护照中的
   签名密钥，准入信任的也是签名密钥。在护照中加入长期 KEM 密钥会改变核心身份模型。
3. **两次封装（每一方各向对方的临时密钥封装一次）。** 在签名认证下，一次临时-临时交换就已提供前向保密；第二次封装只增加
   开销，不带来任何新的性质。
4. **不带 Finished 的签名。** MAC 的开销很小，却提供显式的密钥确认以及 SIGMA 的身份与密钥绑定；予以保留。
5. **基于原始传输字节而非规范 JSON 的握手转录。** 原始字节可避免规范化，但一旦传输重新编码 JSON（gRPC、按 DCP-04 §7.2
   的 CBOR、网关）就会失效。r2 对 `dcp-jcs-v1` 规范字节计算哈希，与 DCP 中所有其他签名一样（§6.1）。
6. **把会话恢复放进核心。** 它为每一方省去一次复合签名和一次验证，并可沿用缓存的准入结果，代价是 binder、需由每个
   响应方实例共享的一次性状态、一个反射攻击面以及第二种握手转录布局。已移至扩展（§12）。

<a id="5-building-blocks"></a>

## 5. 构建模块

<a id="51-suite"></a>

### 5.1 套件

只定义了一个套件：**`XWING_SHA256_AES256GCM`**。

| 组件 | 选择 |
|---|---|
| KEM | X-Wing [XWING]：公钥 1216 字节（`pk_M ∥ pk_X`），密文 1120 字节（`ct_M ∥ ct_X`），共享秘密 32 字节，并附带 §5.2 的两项检查 |
| 哈希 | SHA-256（握手转录、HKDF） |
| KDF | HKDF-SHA256 [RFC5869]，使用 §6.2 的标签 |
| AEAD | AES-256-GCM，12 字节 nonce，16 字节认证标签 |

r1 的标识符 `x25519-ml-kem-768` 不再使用。未来的套件（例如使用 ChaCha20-Poly1305 或 ML-KEM-1024 的套件）将获得新的
标识符，并经由 §11 的机制引入。

**签名套件。** 只定义了一个：**`ed25519+ml-dsa-65`**，即 [DCP-AI v2.0 §5.1](../../../../../spec/DCP-AI-v2.0.md) 的
`pq_over_classical` 绑定下的复合签名。以后可以通过同样的协商加入 `ed25519+slh-dsa-192f`。r2 从不接受仅经典的签名（G7）。

<a id="52-x-wing-requirements"></a>

### 5.2 X-Wing 要求

- 公钥和密文以规范的带填充 base64 传输，长度分别恰好为 1216 和 1120 字节；其他任何形式都会在任何 KEM 操作之前被拒绝。
- 在封装之前，R 对 `pk_M` 执行 [FIPS203 §7.2] 的 ML-KEM 封装密钥检查。
- **对 X-Wing 的补充：** X25519 输出全为零（低阶的 `pk_X` 或 `ct_X`）时中止握手。[XWING] 不执行此检查，各库的做法也
  不同，因此这里把该行为固定下来，就像 RFC 10024 §4.3 为 TLS 所做的那样。它只影响恶意输入。
- 发起方为每次握手和每次密钥更新生成新的 X-Wing 密钥对，只使用一次，并在派生出共享秘密后立即擦除私钥。
- 除此之外，实现完全遵循 [XWING]。组合器包含 X25519 的密文和公钥，而不包含 ML-KEM 的。该草案指出，这一省略依赖于
  ML-KEM 的 Fujisaki–Okamoto 变换的工作方式，对一般的 KEM 并不确知是安全的；X-Wing 论文针对 ML-KEM-768 证明了这一点
  [XWING-PAPER]，[HYBRID-KEMS] §6.1.2 给出了它所需的性质（C2PRI）。在该套件标识符下不得使用任何其他后量子 KEM。
- 如果实现的 ML-KEM 库无法从种子派生密钥，它可以保留其自身临时密钥对的展开私钥（[XWING] §5.5.1 允许缓存展开的密钥）；
  传输格式、封装、解封装和组合器都不变。针对恶意构造的展开 ML-KEM 密钥提出的绑定问题 [SCHMIEG] [CDM24]，不适用于一方
  自己生成且从不导入的密钥对。它仍必须通过封装和组合器向量（§14）。

<a id="53-notation"></a>

### 5.3 记号

- `C(x)`：JSON 值 `x` 的 `dcp-jcs-v1` 规范字节
  （[CANONICALIZATION_PROFILE.md](../../../../../spec/CANONICALIZATION_PROFILE.md)）。
- `H(x)`：SHA-256。`HMAC`：HMAC-SHA256。`∥`：拼接。`u8`、`u16be`、`u32be`、`u64be`：大端整数。
- Base64 采用规范的带填充标准字母表；hex 为小写。解码器拒绝非规范输入。
- 下面的每个标签都以前缀 `"dcp-a2a-r2 "` 开头。传输中的协议标识符是 `"dcp-a2a/r2"`。

<a id="6-transcript-and-key-schedule"></a>

## 6. 握手转录与密钥编排

<a id="61-transcript-and-json-handling"></a>

### 6.1 握手转录与 JSON 处理

握手转录是一个字节串列表 `e1, e2, ...`（各项是什么由 §7 说明）。在 `k` 项之后：

```
TH(k) = H( "dcp-a2a-r2 transcript" ∥ 0x00 ∥ u32be(len(e1)) ∥ e1 ∥ ... ∥ u32be(len(ek)) ∥ ek )
```

JSON 项按其规范字节计算哈希，每条消息都经过与从字节准入相同的输入检查
（[准入配置文件](../../../../../spec/profiles/admission/README.md)：`NUMBER_NOT_PORTABLE`、`INGRESS_PARSER_MISMATCH`）：
遇错即失败的 UTF-8 解码、没有重复键、没有孤立代理项、只允许可移植的整数。

- **明文部分**（HELLO，以及 WELCOME 和 CONFIRM 的明文部分）可能被传输重新编码，因此接收方对 `C(parse(bytes))` 计算
  哈希。因此 JSON 的空白和成员顺序不受限制；但其中的每个 base64 和 hex *值*仍必须是规范的。
- **密封的明文**从不经过会重新编码的传输，因此必须（MUST）本身已是规范形式：接收方检查 `bytes == C(parse(bytes))`，
  否则中止。随后其成员以 `C(member)` 的形式进入握手转录。

每一方都只对自己实际据以行事的内容计算哈希，因此两个实现之间的解析器差异只会使握手失败，而绝不会使双方对不同的内容
达成一致。

<a id="62-labeled-hkdf"></a>

### 6.2 带标签的 HKDF

与 TLS 1.3 [TLS13 §7.1] 相同，使用 §5.3 的前缀：

```
HKDF-Expand-Label(S, L, Ctx, N) = HKDF-Expand(S, u16be(N) ∥ u8(len("dcp-a2a-r2 " ∥ L)) ∥ "dcp-a2a-r2 " ∥ L
                                              ∥ u8(len(Ctx)) ∥ Ctx, N)
Derive-Secret(S, L, TH)         = HKDF-Expand-Label(S, L, TH, 32)
Traffic(S)                      = key: HKDF-Expand-Label(S, "key", "", 32), iv: HKDF-Expand-Label(S, "iv", "", 12)
Finished-Key(S)                 = HKDF-Expand-Label(S, "finished", "", 32)
```

<a id="63-full-handshake"></a>

### 6.3 完整握手

```
ss     = X-Wing shared secret                                   (32 bytes)
HS     = HKDF-Extract(salt = 0^32, IKM = ss)
hs_i2r = Derive-Secret(HS, "i hs traffic", TH(2))               hs_r2i = Derive-Secret(HS, "r hs traffic", TH(2))
MS     = HKDF-Extract(salt = Derive-Secret(HS, "derived", H("")), IKM = 0^32)
ap_i2r[0] = Derive-Secret(MS, "i ap traffic", TH(9))            ap_r2i[0] = Derive-Secret(MS, "r ap traffic", TH(9))
sid    = Derive-Secret(MS, "session id", TH(9))                 session_id = hex(sid)   (64 characters)
```

`session_id` 是公开的；它是唯一的会话标识符，用于记录、DCP-04 §6 的审计条目以及跨链验证。应用密钥来自完整的握手转录
`TH(9)`，因此绑定了双方的身份；r2 没有 0.5-RTT 或早期数据。每一方在处理完 `A2A_CONFIRM` 后擦除 `ss`、`HS`、握手秘密
和 finished 密钥。

<a id="7-messages"></a>

## 7. 消息

握手消息是 JSON 对象，其 schema 将添加到 `schemas/v2/a2a/` 下。它们的已知成员是固定的，但为了可扩展性有一个例外：
可选的 `extensions` 对象，其未知成员会被接收方忽略，但属于计入哈希的项（§11）。提议列表包含受模式（pattern）约束的
字符串，而不是枚举，因此来自以后修订的值会被忽略，而不是被拒绝。

<a id="71-a2a_hello-i-r-clear"></a>

### 7.1 `A2A_HELLO`（I → R，明文）

```json
{
  "type": "A2A_HELLO",
  "protocols": ["dcp-a2a/r2"],
  "suites": ["XWING_SHA256_AES256GCM"],
  "signature_suites": ["ed25519+ml-dsa-65"],
  "kem_share": { "suite": "XWING_SHA256_AES256GCM", "public_key_b64": "<1216 bytes>" },
  "nonce": "<32 random bytes, hex>",
  "responder_agent_id": "agent:acme-purchasing-001",
  "min_security_tier": "elevated",
  "extensions": {}
}
```

`responder_agent_id` 是 I 想要联系的代理。I 还从自己的配置或它信任的目录（§8.2）得知该代理应有的委托人 `human_id`；
这一预期是本地的，不会发送。握手转录：`e1 = C(HELLO)`。

<a id="72-r-on-hello"></a>

### 7.2 R 处理 HELLO

R 检查：`type`；`protocols` 包含 `"dcp-a2a/r2"`；`kem_share.suite` 是 R 支持且列在 `suites` 中的套件（R 必须（MUST）
使用 `kem_share` 的套件，否则以 `unsupported_suite` 拒绝；重试机制留给以后的修订，§11）；§5.2 的密钥大小和编码；`nonce`
是 64 个小写 hex 字符；`responder_agent_id` 是 R 托管的代理（否则为 `unknown_agent`）；`min_security_tier` 是已知的层级；
双方至少有一个共同的签名套件。速率限制在此处适用（§16）。只有到这时 R 才进行封装。

<a id="73-a2a_welcome-r-i"></a>

### 7.3 `A2A_WELCOME`（R → I）

明文部分：

```json
{
  "type": "A2A_WELCOME",
  "protocol": "dcp-a2a/r2",
  "suite": "XWING_SHA256_AES256GCM",
  "nonce": "<32 random bytes, hex>",
  "kem_ciphertext_b64": "<1120 bytes>",
  "extensions": {},
  "sealed_b64": "<AEAD ciphertext and tag>"
}
```

`e2 = C(WELCOME without sealed_b64)`。R 通过向 `kem_share` 封装计算出 `ss`，然后计算 `HS` 和 `hs_r2i`。

密封部分：在 `Traffic(hs_r2i)` 下使用 AES-256-GCM，nonce 为 `iv`（序号 0），AAD 为 `TH(2)`；明文是以下内容的规范形式：

```json
{
  "identity": {
    "agent_id": "agent:acme-purchasing-001",
    "bundle": { "...SignedBundleV2..." },
    "signature_suite": "ed25519+ml-dsa-65",
    "accepted_signature_suites": ["ed25519+ml-dsa-65"],
    "resolved_security_tier": "elevated",
    "delegation": { "...optional, §8.5..." }
  },
  "auth": { "...composite signature over TH(3), §7.5..." },
  "finished_b64": "<HMAC(Finished-Key(hs_r2i), TH(4))>"
}
```

`e3 = C(identity)`、`e4 = C(auth)`、`e5 = finished`（32 个原始字节）。

<a id="74-a2a_confirm-i-r"></a>

### 7.4 `A2A_CONFIRM`（I → R）

明文部分为 `{ "type": "A2A_CONFIRM", "protocol": "dcp-a2a/r2", "sealed_b64": "..." }`；
`e6 = C(CONFIRM without sealed_b64)`。在 `Traffic(hs_i2r)` 下密封，序号 0，AAD 为 `TH(6)`：

```json
{
  "identity": {
    "agent_id": "agent:globex-sales-002",
    "bundle": { "...SignedBundleV2..." },
    "signature_suite": "ed25519+ml-dsa-65",
    "requested_capabilities": ["negotiate", "purchase_order"],
    "delegation": { "...optional, §8.5..." }
  },
  "auth": { "...composite signature over TH(7)..." },
  "finished_b64": "<HMAC(Finished-Key(hs_i2r), TH(8))>"
}
```

`e7 = C(identity)`、`e8 = C(auth)`、`e9 = finished`。

**每个握手密钥恰好密封一条消息。** 重传时重发相同的字节；一条消息从不被密封两次，因此（密钥，nonce）对不会重复。

<a id="75-handshake-signature"></a>

### 7.5 握手签名

签名的载荷由验证方重建，从不取自传输内容：

```json
{
  "type": "a2a_handshake_signature",
  "protocol": "dcp-a2a/r2",
  "role": "responder",
  "human_id": "<signer's principal human_id>",
  "agent_id": "<signer's agent_id>",
  "transcript_hash": "<hex of TH(3) for R, TH(7) for I>",
  "classical_kid": "<kid of the Ed25519 key>",
  "pq_kid": "<kid of the ML-DSA-65 key>"
}
```

`auth` 是对 `"DCP-AI.v2.A2AHandshake" ∥ 0x00 ∥ C(payload)` 的 `composite_sig`（`pq_over_classical`），采用 DCP-AI v2.0
§5.1 的经典步骤和 PQ 步骤。两个组件都必须（MUST）通过验证。`role` 使两个方向所签的消息互不相同，就像 TLS 1.3 用两个
CertificateVerify 上下文字符串所做的那样 [TLS13 §4.4.3]。（`human_id`，`agent_id`）这一对就是所声明的身份（它也在
握手转录中的 bundle 里；这里重复一次，是为了让所签的陈述显式）。同时包含两个 kid，使经典组件承诺与其相伴的后量子密钥。

新的上下文将加入四个 SDK 所接受的上下文，并保持在冻结的 19 项 `DCP_CONTEXTS` 映射之外，就像
`DCP-AI.v2.MandateAcknowledgment` 那样（DCP-AI v2.0 §4.1，2026 年 11 月 7 日的说明），因此
`domain_separation_all_contexts` 向量不变。

<a id="76-processing"></a>

### 7.6 处理

**I 处理 WELCOME：** 对照自己的提议检查明文部分（协议、套件等于 `kem_share.suite`）；解封装（附带 §5.2 的检查）；派生
`HS`、`hs_r2i`、`hs_i2r`；打开密封部分；检查规范形式；对 `identity` 执行 §8（准入、该对等于预期的对、签名套件在提议
之列、层级规则）；用其 kid 所指明的护照密钥在 `TH(3)` 上验证 `auth`；以常数时间在 `TH(4)` 上验证 Finished。

**R 处理 CONFIRM：** 用 `hs_i2r` 打开；检查规范形式；对身份执行 §8（准入、R 对该对的接受策略、签名套件在
`accepted_signature_suites` 中）；在 `TH(7)` 上验证 `auth`；在 `TH(8)` 上验证 Finished；派生 `MS`、应用秘密和
`session_id`；然后发送 `established` 记录（§9.4），即纪元 0 的第一条 `r2i` 记录。

**I 处理 `established`：** 会话打开；I 在此之前不发送任何应用数据。R 在处理完 CONFIRM 之前不发送任何内容。

**握手期间的失败**以明文的 `A2A_REJECT`（§11）或关闭连接来结束握手；它们绝不再次使用握手密钥。`established` 之后的
失败使用加密的 `close` 记录。

整个握手仍受 DCP-04 §7.1 的 10 秒限制。

<a id="8-peer-authentication-and-admission"></a>

## 8. 对端认证与准入

<a id="81-what-authenticated-means"></a>

### 8.1 “已认证”的含义

当以下各项全部成立时，一方被认证为（`human_id`，`agent_id`）这一对。只有到这时，这一对才被记录为对方（DCP-04 §6
审计条目中的 `counterparty_agent_id` 和新增的 `counterparty_human_id`），本地策略也以这一对为键，而从不只以 `agent_id`
为键。

1. 其 bundle 在恰好为 `hybrid_required` 的模式下通过 `verifySignedBundleV2`（或 SDK 中的等价函数）的验证（`pq_only`
   不满足这一点，与 `strict-v1` 相同），时钟偏差最多 30 秒。
2. 该 bundle 已被**准入**：委托人在本地信任集中，委托人签名的两个组件都锚定在受信任的密钥上
   （[docs/ADMISSION.md](../../../../../docs/ADMISSION.md)），并且一份生成时间距今不超过策略上限（默认 300 秒）的吊销快照覆盖了该代理、
   验证过 bundle 中某个签名的每个密钥、两个握手密钥，以及在有委托时，像委托准入那样覆盖授权书和委托代理。其中没有任何
   一项被吊销或未知。
3. `human_id` 是已准入的委托人，`agent_id` 是护照的 `agent_id`。对 R 而言，这一对等于 I 所预期的那一对（§7.1）。如果
   本地配置列出了某个委托人可以使用的 `agent_id` 值，这一对必须在所列之中。
4. `auth.classical.kid` 和 `auth.pq.kid` 指明该护照中的密钥，其算法与签名套件一致，状态为 `active`，并在握手时处于其
   有效期窗口内。
5. 握手签名和 Finished MAC 通过验证（§7.5、§6）。
6. bundle 的 `session_expires_at` 在未来；如果它带有 `intended_verifier`，其值等于本地代理的 `agent_id`（发给别人的 bundle
   会被拒绝）。

受众和新鲜度来自握手签名，它覆盖两个 nonce 和双方的身份。因此 bundle 的作用类似证书，不需要按对端或按会话签发；其
`session_expires_at` 就是它的到期时间。正因如此，r2 不使用 `strict-v1` 配置文件（它要求 `intended_verifier` 等于本地验证方，
并要求会话窗口最长 300 秒）。本提案提出一个专用的、有版本的准入配置文件 `a2a-peer-v1`，包含规则 1、2、3 和 6，一份可选的
按委托人列出的允许 `agent_id` 值清单，以及可配置的 bundle 最长生命周期（建议 24 小时）。

<a id="82-trust-directories-and-organizational-trust-dcp-04-2-5"></a>

### 8.2 信任、目录与组织信任（DCP-04 §2、§5）

DCP-04 §5.1 从“相互验证 bundle 之后信任”改为“双向认证（§8.1）之后信任”。已签名的代理目录（DCP-04 §2.1、§5.2）可以
用于填充信任集、告诉 I 对某个代理应预期哪个 `human_id`，或固定协议版本（§11），**但前提是它带有 `pq_over_classical`
复合签名，且两个组件都通过验证**（使用运营方信任的密钥）；DCP-04 §2.1 目前的目录签名是单个 Ed25519 签名，达不到 G7。
否则，由运营方自行填充信任集和预期的对。§5.3（传递信任）不变，默认保持关闭。

<a id="83-security-tier"></a>

### 8.3 安全层级

`resolved_security_tier = max(min_security_tier of the HELLO, R's own minimum, R's policy floor)`，按
routine < standard < elevated < maximum 的顺序。I 拒绝低于其 `min_security_tier` 的确定层级。两个值都在已签名的握手转录
中，因此都无法在传输中被降低。层级不选择签名或 KEM 算法（它们由 G4 和 G7 固定）；它设定会话参数：密钥更新间隔、审计
检查点间隔、最长会话生命周期以及该配置文件的准入要求。

<a id="84-capabilities"></a>

### 8.4 能力

`requested_capabilities` 由 I 签名。R 根据 I 的护照能力和自己的策略决定接受哪些，并在 `established` 记录中返回
`accepted_capabilities`。这是供应用使用的信息：认证并不授权任何操作。

<a id="85-delegation-dcp-09-8"></a>

### 8.5 委托（DCP-09 §8）

`delegation` 成员携带委托准入所需的完整已签名授权书链以及各委托代理的 bundle
（[准入配置文件](../../../../../spec/profiles/admission/README.md)）。接收方执行 DCP-09 授权书链验证和委托准入（委托准入
已经要求链的委托人等于 bundle 的委托人），并检查叶端授权书的受托方是发送方**经过认证的**那一对。由于授权书位于发送方
握手签名所覆盖的身份之中，这表明是受托代理本身在本次会话中出示了它。委托失败时以
`A2A_REJECT {reason: "mandate_verification_failed"}` 结束握手。

<a id="86-during-the-session"></a>

### 8.6 会话期间

- **生命周期。** 会话在以下时间中最早的一个结束，`close` 原因为 `timeout`：对端 bundle 的 `session_expires_at`、对端
  握手密钥的到期时间，以及该配置文件的最长会话生命周期。密钥更新不会延长它。
- **吊销。** 每一方在每次密钥更新时、并至少每隔 `max_revocation_age`（默认 300 秒）重新检查对端的吊销主体（§8.1
  规则 2）。被吊销的主体会使会话以 `close` 原因 `revocation` 结束，并执行 DCP-04 §5.4 的步骤。

<a id="9-record-layer"></a>

## 9. 记录层

<a id="91-keys-nonces-and-limits"></a>

### 9.1 密钥、nonce 与限制

每个方向 `d ∈ {i2r, r2i}` 和纪元 `n` 都有自己的 `(key, iv) = Traffic(ap_d[n])`。发送方按方向和纪元为其记录编号
`seq = 0, 1, 2, ...`；`nonce = iv XOR (0^32 ∥ u64be(seq))`（先是 32 个零比特，然后是 64 位序号；[TLS13 §5.3]）。在
同一密钥下，序号从不重复使用。使用确定性 nonce 时，[SP800-38D §8.3] 中针对随机 IV 的调用次数限制不适用；AES-GCM 的
机密性和完整性限制仍然适用。

- 一条记录的明文最多 2^20 字节（1 MiB）；更大的应用消息由应用拆分。
- 每个密钥最多 2^24 条记录，**并且**最多 2^34 字节明文，远低于 [TLS13 §5.5] 中讨论的 AES-GCM 界限（2^24.5 条
  2^14 字节的记录，约 2^38.5 字节）。通常 §10 的密钥更新间隔会先到达。
- 达到某个限制的发送方不再用该密钥发送任何内容：I 进行密钥更新；R 发送 `rekey_request` 并等待。
- 认证标签验证失败的记录会结束会话（尽可能以 `close` 原因 `error` 结束，否则断开连接）。

<a id="92-record-format-and-aad"></a>

### 9.2 记录格式与 AAD

```json
{ "type": "A2A_RECORD", "session_id": "<64 hex>", "epoch": 0, "seq": 42, "ciphertext_b64": "<ct ∥ tag>" }
```

```
AAD = "dcp-a2a-r2 record" ∥ 0x00 ∥ sid (32 bytes) ∥ u8(direction: 0x01 i2r, 0x02 r2i) ∥ u32be(epoch) ∥ u64be(seq)
```

AAD 长度固定，因此任何字段都不会混入另一个字段。记录头不携带发送方标识符或时间：发送方由方向和密钥隐含，时间则在明文
中传递。

<a id="93-plaintext"></a>

### 9.3 明文

```json
{ "content_type": "data", "sent_at": "2026-12-01T10:00:00Z", "body": { "...": "..." } }
```

采用规范形式。`sent_at` 经过认证；DCP-04 §6.3 的跨链检查使用它。

<a id="94-content-types"></a>

### 9.4 内容类型

`established`（r2i，第一条记录：`{session_id, accepted_capabilities, resolved_security_tier, rekey_interval,
session_expires_at}`）、`data`、`rekey`、`rekey_request`、`rekey_response`、`close`
（`{reason, final_seq, audit_summary_hash}`）。密钥更新和关闭在受保护的信道内传输；明文的 `close` 会被忽略。DCP-04 §4.4
的原因保持不变。未知的内容类型会结束会话。

<a id="95-receiving"></a>

### 9.5 接收

与 SDK 会话辅助函数现在的做法相同（窗口为 1000，每个序号只接受一次，只有在认证标签验证通过后窗口才前移），但按方向和
纪元分别进行。`session_id` 或方向不匹配、纪元既不是当前纪元也不是（在密钥更新宽限期内，§10）前一个纪元，或 `seq` 不是
`[0, 2^24)` 中整数的记录，会在解密之前被拒绝。

<a id="10-rekeying"></a>

## 10. 密钥更新

当一方的发送计数器或字节数达到密钥更新间隔（默认 1000 条记录，与 DCP-04 §4.1 相同；如配置文件规定，较高层级下更低）
时，I 发起密钥更新；R 则用 `rekey_request` 请求一次。只有 I 发起，并且同一时间最多只有一次未完成的密钥更新，因此两次
密钥更新绝不会交叉。

1. I 发送一条 `rekey` 记录（纪元 `n`），其主体为 `{ "kem_share": {...fresh X-Wing pk...} }`。
2. R 进行封装，并以 `rekey_response`（纪元 `n`）应答，其主体为 `{ "kem_ciphertext_b64": "..." }`。
3. 双方计算以下内容，其中 `C(rekey)` 和 `C(rekey_response)` 是两条记录的规范**完整明文**（内容类型、`sent_at` 和
   主体）：
   ```
   TH_rk   = H("dcp-a2a-r2 rekey" ∥ 0x00 ∥ sid ∥ u32be(n+1) ∥ u32be(len(C(rekey))) ∥ C(rekey)
             ∥ u32be(len(C(rekey_response))) ∥ C(rekey_response))
   MS[n+1] = HKDF-Extract(salt = Derive-Secret(MS[n], "derived", H("")), IKM = ss_new)
   ap_i2r[n+1] = Derive-Secret(MS[n+1], "i ap traffic", TH_rk)
   ap_r2i[n+1] = Derive-Secret(MS[n+1], "r ap traffic", TH_rk)
   ```
4. R 在发送 `rekey_response` 之后改用纪元 `n+1` 发送；I 在收到它之后改用。由于记录可能乱序到达，每一方在自己切换后的
   30 秒内同时接受纪元 `n` 和 `n+1` **两者**的记录，然后擦除纪元 `n` 的所有秘密以及 `MS[n]`。下一次密钥更新
   会提前结束这段宽限：只保留当前纪元和上一个纪元（§9.5）。

混入新的 KEM 秘密，可针对已获知纪元 `n` 的秘密、但在密钥更新期间保持被动的攻击者，实现跨纪元的恢复；持有纪元 `n` 秘密
且主动的攻击者则可以在密钥更新中冒充任何一方。像 TLS KeyUpdate [TLS13 §4.6.3] 这样的哈希棘轮不提供这种恢复。
`session_id` 在密钥更新时不变。

<a id="11-versioning-extensions-and-negotiation-without-downgrade"></a>

## 11. 版本控制、扩展与无降级的协商

- `protocols` 按优先顺序列出 I 支持的握手修订版；目前只有 `"dcp-a2a/r2"`。R 在 `protocol` 中回答其中它支持的第一个。
  `signature_suites` 的工作方式相同。对于 `suites`，R 必须使用 `kem_share` 的套件（I 只为它准备了密钥），否则拒绝；在
  定义第二个套件之前，需要先定义一种被握手转录覆盖的重试机制（类似 TLS 1.3 HelloRetryRequest）。
- 提议列表中的未知值以及 `extensions` 的未知成员会被**忽略**，但仍留在计入哈希的项中，因此两个签名和两个 Finished MAC
  都覆盖它们。删除或重排某个提议，或改动某个扩展，都会使握手失败。
- **不回退。** 在握手失败或被拒绝之后，实现不得（MUST NOT）以更短的提议列表重试。`A2A_REJECT` 未经认证；它只能结束
  这次尝试。
- **从不使用 r1。** 带有 `protocol_version: "2.0"` 或没有 `protocols` 的消息，以 `A2A_REJECT {reason: "unsupported_protocol"}`
  应答，而绝不以 r1 消息应答。
- **目录固定。** 符合 §8.2 条件的目录增加 `a2a_protocols: ["dcp-a2a/r2"]` 和
  `supported_algorithms.kem: ["XWING_SHA256_AES256GCM"]`；如果响应方协商出的结果低于其已签名目录所公布的，I 会拒绝它。
  一旦存在以后的修订版，这就能在首次接触时防范版本剥离。
- 未来的修订版将获得新的标识符、新的标签和新的签名上下文。

`A2A_REJECT` 为 `{ "type": "A2A_REJECT", "reason": "<code>", "protocols"?: [...] }`，代码包括
`unsupported_protocol`、`unsupported_suite`、`unknown_agent`、`busy`、`authentication_failed`、`admission_failed`、
`mandate_verification_failed`，以及在 §12 下的 `resumption_rejected`。

<a id="12-resumption-extension"></a>

## 12. 会话恢复扩展

本提案不将其纳入首个实现：丢失或过期的会话由一次完整握手替代。如果以后需要会话恢复，它将作为扩展
（`extensions.resumption`）协商，工作方式如下。

**票据。** 在 §7.6 之后，每一方可以派生 `res = Derive-Secret(MS, "resumption", TH(9))` 并存储一张票据：`res`、它在该
会话中**自己的角色**、对端的对和 bundle 哈希、确定的层级、已接受的能力，以及原始的、经签名认证的握手的时间。票据最多
存活 `min(24 h from that original
handshake, the peer bundle's session_expires_at, the expiry of the peer's handshake keys)`；会话恢复从不延长这一总生命周期
（TLS 1.3 建议限制从原始非 PSK 握手派生的密钥材料的总生命周期，并考虑对端证书的生命周期和吊销 [TLS13 §4.6.1]）。

```
ES          = HKDF-Extract(salt = 0^32, IKM = res)
rid         = hex(HKDF-Expand-Label(ES, "resumption id", "", 16))
binder_key  = Finished-Key(Derive-Secret(ES, "res binder",
                 H(u8(len(I_pair)) ∥ I_pair ∥ u8(len(R_pair)) ∥ R_pair)))   where X_pair = C([human_id, agent_id])
binder      = HMAC(binder_key, TH over the single entry C(RESUME without binder_b64))
HS          = HKDF-Extract(salt = Derive-Secret(ES, "derived", H("")), IKM = ss_new)
```

**消息。**

```
I → R  A2A_RESUME   { type, protocols, suites, resumption_id: rid, kem_share, nonce, binder_b64 }
R → I  A2A_RESUMED  { type, protocol, suite, nonce, kem_ciphertext_b64, sealed_b64 }      sealed: { finished_b64 }
I → R  A2A_CONFIRM  { type, protocol, sealed_b64 }                                       sealed: { finished_b64 }
R → I  A2A_RECORD [established]
```

从 `HS` 开始，密钥编排与 §6.3 相同，握手转录为 `e1 = C(RESUME)`（含 binder）、`e2 = C(RESUMED without
sealed_b64)`、`e3 = R finished over TH(2)`、`e4 = C(CONFIRM without sealed_b64)`、`e5 = I finished over TH(4)`；应用秘密、
新的 `res` 和新的 `session_id` 使用 `TH(5)`。

**规则。**

- **角色。** R 只接受它**作为响应方**持有的票据，I 只用它作为发起方持有的票据恢复会话；binder 密钥按先发起方、后响应方
  的固定顺序混入双方的对。因此，被反射回其发送方的 RESUME 会失败（针对 TLS 1.3 PSK 的 Selfie 攻击 [SELFIE]）。
- R 验证 binder，然后**在应答之前把票据标记为已使用**；已使用、未知或已过期的 `rid` 得到
  `A2A_REJECT {reason: "resumption_rejected"}`，I 则运行一次完整握手（这是更强的路径，而不是降级）。
- **双方**在完成之前都重新执行准入中的吊销部分（§8.1 规则 2），并检查对端的委托人是否仍在信任集中。
- R 新的 `nonce` 和 `kem_ciphertext` 就是**挑战**：I 的 Finished 覆盖它们，因此没有 `res` 和临时 X-Wing 私钥时，重放的
  `A2A_RESUME` 得不到任何东西。
- 恢复后的会话有新的密钥、新的 `session_id`、新的票据，计数器从 0 开始；旧票据被擦除。审计条目 `a2a_session_resumed`
  记录 `previous_session_id`。
- 同一端点后面的多个 R 实例必须以原子方式共享“已使用”标记，否则不提供会话恢复。

<a id="13-migration-and-coexistence"></a>

## 13. 迁移与共存

没有任何 SDK 实现 DCP-04 的 `A2A_CONFIRM`、`A2A_ESTABLISHED` 或 §3.4 的密钥派生（见
[DCP-04](../../../../../spec/DCP-04.md) 的实现说明），因此不存在需要保持兼容的 r1 流量。建议的步骤：

1. **实现**：在每个 SDK 中通过新的 API 提供，运行整个状态机，不使用调用方提供的会话密钥。先 TypeScript 和 Go，再 Python
   和 Rust，从第一个 SDK 起就使用共享向量。

   **已于 2026 年 12 月 2 日在四个 SDK 中完成**，形式为 `main` 上的源代码，不在任何已发布版本中。该 API 记录在
   [API 参考](../../../../../docs/API_REFERENCE.md#a2a-handshake-r2)中。四个 SDK 重放 §14 的向量：它们生成的每条握手
   消息和每条记录都与这些向量逐字节一致。Python 对照已记录的展开密钥检查 X-Wing 的 ML-KEM 部分（§15）。这一首个
   实现不包含：

   - 委托：非 null 的 `delegation` 会以 `mandate_verification_failed` 被拒绝；
   - 会话恢复（§12）；
   - HelloRetry；
   - 目录固定（§11）：由发起方传入它预期的那一对；
   - 消息的 JSON schema；
   - WASM。

   在发布 r2 的版本之前，r1 辅助函数保持不变。
2. **规范性文本**：在两个 SDK 能基于向量互操作之后：用 r2 替换 DCP-04 §3 以及 §4 中的密码学部分；更新 §1.2、§2.1（复合
   目录签名、`a2a_protocols`）、§5、§6（对方的对）、§8 和 §9（一致性指明 r2）；更新 DCP-09 §8、A2A 配置文件、密码学配置
   文件（X-Wing）、准入配置文件（`a2a-peer-v1`）和 DCP-AI v2.0 §4.1（新上下文）；删除 §3 的提示。
3. **现有辅助函数。** 构建 r1 消息的辅助函数，以及用调用方提供的密钥保护消息的会话辅助函数，在发布 r2 的版本中弃用，
   并指向新的 API，然后在各 SDK 的下一个主版本中删除。它们从不与 r2 互操作：消息类型和字段都不同。内部的混合 KEM 代码由
   X-Wing 替换；如果以后需要密封 bundle 功能，将使用 HPKE [RFC9180] 和 `MLKEM768-X25519` [HPKE-PQ]。

<a id="14-planned-test-vectors"></a>

## 14. 计划中的测试向量

一个新文件 `tests/interop/v2/a2a_r2_vectors.json`，供四个 SDK 使用（如果 WASM 公开 r2，也包括 WASM），另外还有注明
出处后复制的 [XWING] 的 X-Wing 向量。首个实现把它们保存在同一个文件中的 `xwing_draft` 部分，NIST KAT 保持不动。这些
向量以确定性方式进行 ML-DSA-65 签名。ML-DSA-65 签名为随机化的 SDK 会验证这些签名，但不重现它们。

**正向。**

1. X-Wing：从种子生成密钥、以固定随机数封装、解封装（来自 [XWING]）；对于没有带种子 ML-KEM 的 SDK，只测试组合器（给定
   `ss_M`、`ss_X`、`ct_X`、`pk_X`）。
2. 带标签的 HKDF：§6 和 §10（以及 §12）的每个标签，使用固定输入。
3. 握手转录：固定的 HELLO、WELCOME、CONFIRM 对象 → `e1..e9`、`TH(1..9)`；同一个 HELLO 以其他空白和成员顺序重新编码 →
   相同的 `e1`。
4. 密钥编排：固定的 `ss` 和握手转录 → `HS`、握手秘密、密钥、IV、finished 密钥、`MS`、应用秘密、`session_id`。
5. 使用固定的临时种子、nonce 以及 Ed25519/ML-DSA-65 密钥的完整握手，记录为一份握手转录，每个 SDK 都必须在发起方和
   响应方两种角色下接受它。
6. 记录：密钥、IV、纪元、seq、明文 → nonce、AAD、密文；两个方向。
7. 密钥更新：固定输入 → 新秘密；宽限期内两个纪元的记录都被接受。
8. 带有未知提议值和未知扩展的 HELLO → 被接受，且两者都在 `e1` 中。

**负向**（每一项都必须在所述步骤失败）。

9. 对端出示另一个代理的有效 bundle，但不持有其护照密钥 → 在 `auth` 处被拒绝。
10. 身份对：受信任委托人的有效 bundle，其 `agent_id` 是 I 预期属于另一个 `human_id` 的 → 被拒绝（规则 3）；当 R 的策略
    指明了这一对时，R 对 I 的检查同样如此。
11. 任何 HELLO 成员或扩展在传输中被改动（提议列表、层级、`responder_agent_id`、`kem_share`）→ R 的签名或 Finished 在 I
    处验证失败。
12. 由不在护照中的密钥、由已吊销或已过期的密钥所做的签名，带有错误的 `role`、`human_id` 或 `agent_id` 的签名，使用仅经典
    的 `composite_sig` 的签名，或 PQ 组件验证不通过的签名。
13. 通过验证但未被准入的 bundle（未知委托人）；签署了 bundle 的密钥（不是握手密钥）已被吊销。
14. `intended_verifier` 指向另一个代理；`session_expires_at` 已过期；时钟偏差超过 30 秒。
15. `ct` 的 X25519 部分被等价的非规范编码替换 → 得到不同的 `ss`，Finished 失败；低阶的 `pk_X` 或 `ct_X` → X25519 输出
    全为零 → 中止，在每个 SDK 中都如此。
16. ML-KEM 封装密钥未通过 FIPS 203 §7.2 的检查 → R 拒绝。
17. 密封的明文不是规范形式，或带有重复键、孤立代理项或不可移植的整数。
18. 记录：重复使用的 `seq`、窗口之外的 `seq`、被反射回发送方的记录（另一个方向）、错误的纪元、错误的 `session_id`、
    `seq ≥ 2^24`、明文超过 2^20 字节、认证标签验证失败（会话结束）。
19. 以明文发送的 `close` 或 `rekey` → 被忽略；在记录中伪造 → 认证标签验证失败。
20. 只有 Ed25519 签名的目录被用来填充信任集或固定版本 → 该用途被拒绝。
21. 会话超过对端 bundle 的 `session_expires_at`；对端在会话中途被吊销 → 以 `revocation` 发出 `close`。
22. 委托：有效的授权书链，但其叶端受托方不是经过认证的那一对；缺少委托代理的 bundle。
23. r1 的 `A2A_HELLO`（`protocol_version: "2.0"`）→ `unsupported_protocol`，绝不以 r1 应答。
24. 长度或大小写不同的 `session_id` → 被拒绝。
25. 在 §12 下：重放的 `A2A_RESUME`（已使用的 `rid`）；被反射回发送方的 RESUME（以发起方身份持有的票据）；对端被吊销之后
    或其委托人离开信任集之后的会话恢复；使用错误的 `res` 或错误的对计算的 binder；距原始握手超过 24 小时的会话恢复。

<a id="15-impact-on-the-sdks-specifications-and-documentation"></a>

## 15. 对 SDK、规范和文档的影响

| SDK | X-Wing | 其他原语 | 工作 |
|---|---|---|---|
| TypeScript `@dcp-ai/sdk` | `@noble/post-quantum` 0.5.4 已是依赖项，导出 `XWing`（组件顺序、组合器和标签与 [XWING] 相同；其 X25519 拒绝全零输出） | `node:crypto` 的 HKDF、AES-256-GCM、SHA-256；现有的复合签名 | 新的 A2A r2 模块（状态机、密钥编排、记录）、schema、向量；弃用 r1 辅助函数。 |
| Go `sdks/go/v2` | 由 Go 1.26 标准库组合而成：`crypto/mlkem`（接受 64 字节种子，因此从种子生成 X-Wing 密钥是精确的）、`crypto/ecdh` X25519（拒绝全零输出）和 `crypto/sha3`。`crypto/hpke` 也有同一个 KEM（`MLKEM768X25519`，id `0x647a`），但只能通过 HPKE 使用。 | `crypto/hkdf`、`crypto/aes` + `cipher.NewGCM`、现有的复合签名 | `dcp/v2` 中新的 r2 文件；弃用 r1 辅助函数。 |
| Python `dcp-ai` | 没有打包好的 X-Wing；由 `cryptography`（X25519，拒绝全零输出）、`hashlib.sha3_256` 和 `pqcrypto` 的 ML-KEM-768 组合而成 | `cryptography` 的 HKDF 和 AESGCM（会话辅助函数已经在使用 AESGCM） | 新的 r2 模块。`pqcrypto` 无法从种子派生 ML-KEM 密钥。因此，该 SDK 保留其自身密钥对的展开私钥（§5.2）。它对照密钥生成向量和封装向量所记录的展开密钥，检查这些向量的 ML-KEM 部分。传输层的互操作不受影响。 |
| Rust `dcp-ai`（以及 WASM） | `fips203`（已有）+ 来自 `curve25519-dalek` 的 X25519（显式拒绝非贡献性输出）+ `sha3`（已有） | HKDF/HMAC 和 AES-GCM 的新依赖（RustCrypto 的 `hkdf`、`hmac`、`aes-gcm`） | 新的 r2 模块，带有自己的记录层；WASM 不公开它。 |

**规范和 schema：** DCP-04（§1.2、§2.1、§3、§4、§5、§6、§8、§9 和实现说明）、DCP-09 §8、A2A 配置文件、密码学配置文件、
准入配置文件（`a2a-peer-v1`）、DCP-AI v2.0 §4.1（一个上下文）和 §19、`schemas/v2/a2a/*.schema.json`（新增）、代理目录
（`a2a_protocols`、复合签名）、变更日志、API 参考和互操作矩阵，以及五种语言的所有公开文档。`dcp-jcs-v1` 原样使用；新的
上下文是一个新标签，而不是对现有标签的修改；NIST KAT 均不改变。

<a id="16-security-argument-and-residual-risks"></a>

## 16. 安全论证与残余风险

| 目标 | r2 为何满足它 | 残余风险 |
|---|---|---|
| G1 | 对端的复合签名覆盖 `TH`，其中包含两个 nonce、两个 KEM 值、完整的协商以及它自己的对（对 I 而言，还包括 R 的身份和 R 的签名）。只有该委托人某个已准入 bundle 的护照密钥的持有者才能生成它。Finished 把身份与密钥绑定（SIGMA）。每一方检查的是这一对，而不是 `agent_id`。 | 认证的强度取决于准入：受信任的委托人密钥，或尚未被吊销的被盗护照密钥，会认证其持有者，直到吊销和快照时长上限起作用为止。如果没有按委托人列出的 `agent_id` 值清单，委托人可以自由地为其代理命名（只限于其自己的 `human_id` 之内）。 |
| G2 | 唯一的长期秘密是签名密钥；会话密钥来自用后即擦除的临时 X-Wing 秘密。 | 应用秘密必须按时擦除（密钥更新宽限期）。 |
| G3 | 每条消息，包括被忽略的提议和扩展，都是握手转录的一项；签名和 MAC 覆盖它；应用密钥从完整的握手转录派生。 | 实现之间的解析器差异可能使握手失败，但绝不会使双方产生分歧（§6.1）。 |
| G4 | 只要 ML-KEM-768 或 X25519 中任一个是 IND-CCA，X-Wing 就是 IND-CCA [XWING-PAPER]；`pk` 和 `ct` 也在握手转录中；全零检查和封装密钥检查已固定。 | 依赖正确的 X-Wing 实现；见 §14 的向量。 |
| G5 | 仅在 §12 下：binder 绑定双方的对和角色，一次性票据，响应方新的 nonce 和 KEM，两个 Finished MAC，新的密钥和标识符，从原始握手起算的总生命周期。 | 分布式响应方必须共享“已使用”标记。 |
| G6 | 独立的秘密、密钥、IV，AAD 中的方向字节，按方向的计数器；反射在认证标签处失败。 | — |
| G7 | 要求两个签名组件；经典组件承诺 PQ kid；目录只有带复合签名时才算数。 | 信任集本身是运营方的配置：其完整性由运营方负责。 |
| G8 | 提议在已签名的握手转录中，不回退，通过符合条件的目录固定版本，层级是经签名的最大值。 | 没有符合条件的目录时，首次接触没有版本固定（只有握手转录）。 |
| G9 | 生命周期以对端的 bundle 和密钥为上限；在每次密钥更新时以及每隔 `max_revocation_age` 重新检查吊销。 | 从吊销到会话结束之间最多相隔 `max_revocation_age`（默认 300 秒）。 |

其他说明：

- **响应方身份**会向任何发送 HELLO 的人暴露，与 TLS 1.3 相同。`responder_agent_id` 对被动观察者可见。
- **拒绝服务。** R 在知道 I 是谁之前，就要为每个 HELLO 执行一次封装、一次复合签名以及准入工作。在面向连接的传输
  （WebSocket、gRPC）上，不存在向伪造地址的反射；DCP-04 §8.3 的速率限制保持不变。如有需要，可以在以后的修订中通过
  §11 加入无状态 cookie（类似 IKEv2 或 TLS HelloRetryRequest 的 cookie）。
- **形式化分析。** 在冻结规范性文本之前，建议建立 r2 的 Tamarin 或 ProVerif 模型（对身份对的认证、保密性、对握手转录的
  一致、密钥更新，以及如果采用的话，包括反射在内的会话恢复），就像 TLS 1.3 和 PQNoise 曾经接受的分析那样。

<a id="17-proposed-choices-and-open-questions"></a>

## 17. 建议的选择与未决问题

凡是涉及代码的行，首个实现（§13）都遵循建议的答案。它直接应用 §8.1 的规则；没有发布任何 `a2a-peer-v1` 配置文件。
r1 辅助函数、`x25519-ml-kem-768` 和目录都不变。

| 问题 | 建议的答案 |
|---|---|
| `routine` 层级是否使用仅经典的握手签名？ | 否：始终使用复合签名（G7，单一代码路径）。 |
| A2A 对端的准入配置文件 | 新的有版本的配置文件 `a2a-peer-v1`（§8.1），而不是配合按对端签发 bundle 使用的 `strict-v1`。 |
| 会话恢复 | 不纳入首个实现；§12 保持为已规定的扩展。 |
| WELCOME 和 CONFIRM 中的加密身份 | 是：它保护 I 和授权书；对 R 而言没有额外代价。 |
| r1 辅助函数 | r2 发布时弃用；在各 SDK 的下一个主版本中删除。 |
| KEM 标识符 | `XWING_SHA256_AES256GCM`；`x25519-ml-kem-768` 退役。 |
| 用于信任或版本固定的代理目录 | 要求复合签名（对 DCP-04 §2.1 的修改）。 |
| Python 从种子生成 X-Wing 密钥 | 已在首个实现中确定：其自身密钥对的展开私钥（§5.2、§15）。 |

<a id="18-references"></a>

## 18. 参考资料

已于 2026 年 12 月 1 日对照原始来源核实。

- [TLS13] E. Rescorla, *The Transport Layer Security (TLS) Protocol Version 1.3*, RFC 8446，2018 年 8 月，
  <https://www.rfc-editor.org/rfc/rfc8446>。已被 RFC 9846（2026 年 7 月）取代；后者保留了协议，但对 §4 的部分内容重新编号：
  CertificateVerify 为 §4.5.2，Finished 为 §4.5.3，降级保护为 §4.2.3，预共享密钥交换模式为 §4.3.9，预共享密钥为
  §4.3.11（binder 为 §4.3.11.2），KeyUpdate 为 §4.7.3；握手转录哈希一节的编号也有变动。§5.3、§7.1 和 §7.3 保持原编号。
  本文中的章节号均为 RFC 8446 的编号。
- [RFC9180] R. Barnes, K. Bhargavan, B. Lipp, C. Wood, *Hybrid Public Key Encryption*, RFC 9180，2022 年 2 月
  （§4.1 DHKEM `kem_context`，§5.1 密钥编排，§5.2 `ComputeNonce`）。
- [RFC5869] H. Krawczyk, P. Eronen, *HMAC-based Extract-and-Expand Key Derivation Function (HKDF)*, RFC 5869，2010 年 5 月。
- [RFC7748] A. Langley, M. Hamburg, S. Turner, *Elliptic Curves for Security*, RFC 7748，2016 年 1 月（§5：屏蔽最高位并
  接受非规范的 u 坐标；§6.1：可选的全零检查）。
- [RFC10024] RFC 10024，2026 年 8 月，Proposed Standard：TLS 1.3 的混合密钥交换 `X25519MLKEM768`（原
  draft-ietf-tls-ecdhe-mlkem；§4.3 共享秘密顺序和全零检查，§6 安全考虑）。其配套设计文档 draft-ietf-tls-hybrid-design
  现为 RFC 9954。
- [XWING] D. Connolly, P. Schwabe, B. Westerbaan, *X-Wing: general-purpose hybrid post-quantum KEM*,
  draft-connolly-cfrg-xwing-kem-11，23/09/2026，Independent Submission 流，Informational（§5.1 尺寸，§5.2 从种子生成
  密钥，§5.3 组合器，§5.5.1 缓存展开的密钥）。
- [XWING-PAPER] M. Barbosa, D. Connolly, J. Duarte, A. Kaiser, P. Schwabe, K. Varner, B. Westerbaan, *X-Wing: The
  Hybrid KEM You've Been Looking For*, IACR Communications in Cryptology 1(1), 2024, ePrint 2024/039。
- [HPKE-PQ] draft-ietf-hpke-pq-05，06/07/2026，*Post-Quantum and Post-Quantum/Traditional Hybrid Algorithms for HPKE*
  （`MLKEM768-X25519`，KEM id `0x647a`）。
- [HYBRID-KEMS] draft-irtf-cfrg-hybrid-kems-12，06/07/2026，*Hybrid PQ/T Key Encapsulation Mechanisms*（§5.1.3
  C2PRI 组合器，§6.1.2 C2PRI 性质）。
- [KEMCOMB] F. Giacon, F. Heuer, B. Poettering, *KEM Combiners*, PKC 2018, ePrint 2018/024。
- [CDM24] C. Cremers, A. Dax, N. Medinger, *Keeping Up with the KEMs: Stronger Security Notions for KEMs and
  Automated Analysis of KEM-based Protocols*, ACM CCS 2024, ePrint 2023/1933。
- [SCHMIEG] S. Schmieg, *Unbindable Kemmy Schmidt: ML-KEM is neither MAL-BIND-K-CT nor MAL-BIND-K-PK*, ePrint 2024/523。
- [SELFIE] N. Drucker, S. Gueron, *Selfie: reflections on TLS 1.3 with PSK*, Journal of Cryptology 34(3), 2021,
  ePrint 2019/347。
- [Noise] T. Perrin, *The Noise Protocol Framework*, revision 34，11/07/2018（§5.2 `MixHash`、`Split`；§6
  prologue；§7.5 XX 和 IK；§7.8 身份隐藏；§11.2 信道绑定）。
- [PQNOISE] Y. Angel, B. Dowling, A. Hülsing, P. Schwabe, F. Weber, *Post Quantum Noise*, ACM CCS 2022, ePrint 2022/539。
- [KEMTLS] P. Schwabe, D. Stebila, T. Wiggers, *Post-Quantum TLS Without Handshake Signatures*, ACM CCS 2020,
  ePrint 2020/534。
- [SIGMA] H. Krawczyk, *SIGMA: The "SIGn-and-MAc" Approach to Authenticated Diffie-Hellman and Its Use in the IKE
  Protocols*, CRYPTO 2003, LNCS 2729（完整版 §3.1 讨论身份错绑）。
- [UKS] S. Blake-Wilson, A. Menezes, *Unknown Key-Share Attacks on the Station-to-Station (STS) Protocol*, PKC 1999,
  LNCS 1560。
- [FIPS203] NIST, *Module-Lattice-Based Key-Encapsulation Mechanism Standard*, FIPS 203，13/08/2024（§7.2 封装的输入
  检查）。
- [FIPS204] NIST, *Module-Lattice-Based Digital Signature Standard*, FIPS 204，13/08/2024。
- [SP800-38D] NIST, *Recommendation for Block Cipher Modes of Operation: Galois/Counter Mode (GCM) and GMAC*,
  SP 800-38D, 2007（§8.3 调用次数限制）。
