<sub>[English](../../../cli/README.md) · **中文** · [Español](../../es/cli/README.md) · [日本語](../../ja/cli/README.md) · [Português](../../pt-BR/cli/README.md)</sub>

# @dcp-ai/cli

> 本文是[英文版](../../../cli/README.md)的参考译文，更新于 31/12/2026。如有出入，以英文版为准。标识符、命令和代码块保持原文，不作翻译。

面向 AI 智能体的 Digital Citizenship Protocol（DCP-AI）命令行工具。`dcp-ai verify` 检查 bundle 文件的签名和结构，`dcp-init` 为智能体准备一个目录。需要 Node.js 18 或更高版本。

<a id="installation"></a>

## 安装

```bash
npm install -g @dcp-ai/cli@^2.2.0
dcp-ai --version
```

2.2.0 版本要求 `@dcp-ai/sdk` `^2.4.0`，npm 会一并安装。注册表中可用的版本见[已发布版本](../../../docs/README.md#published-versions)。

<a id="commands"></a>

## 命令

| 命令 | 作用 |
|---|---|
| `dcp-ai verify <bundle.json> [--no-pin]` | 验证 bundle 文件：V2 bundle 使用 `@dcp-ai/sdk` 的规范 V2 验证器，V1 文件使用其对规范化 bundle 的 Ed25519 签名 |
| `dcp-ai demo [directory]` | 创建一个每次调用都签署收据的 MCP 服务器，运行它并验证收据（2.3.0 或更高版本） |
| `dcp-ai init` | 在当前目录的 `.dcp/` 中创建已签名的身份 |
| `dcp-ai status` | 显示在 `.dcp/` 中找到的配置 |
| `dcp-ai sign <bundle.json>` | 用该身份签署一个未签名的 V2 bundle |
| `dcp-ai info` | 显示协议版本和能力 |
| `dcp-ai --version` | 打印 CLI 版本和协议版本 |

<a id="demo"></a>

## 演示

`dcp-ai demo` 把一个小型 MCP 服务器及其客户端复制到 `dcp-mcp-demo/` 或你指定的目录，从 npm 安装依赖并运行。客户端调用两个工具：一个会执行，另一个被策略阻止。它验证两份收据，确认被改动的收据会被拒绝，并把第一份保存在 `receipt.json` 中。代码可以随意修改：`server.js` 约 30 行。

<a id="identity"></a>

## 身份

```bash
dcp-ai init --name "Example Operator" --jurisdiction ES
```

`dcp-ai init`（也可用 `dcp-init`）会询问负责的个人或组织的名称、其类型、司法管辖区、框架和默认安全等级。给出 `--name` 和 `--jurisdiction` 时不会提问；`--entity-type`（`natural_person` 或 `organization`）、`--framework` 和 `--tier` 可替换其他默认值。

它用 `@dcp-ai/sdk` 创建 Ed25519 和 ML-DSA-65 密钥，并写出：

- `.dcp/identity.json`：Responsible Principal Record，由两把密钥签名
- `.dcp/passport.json`：Agent Passport，由两把密钥签名
- `.dcp/keys/`：密钥文件，其中私钥文件的模式为 `0600`（Windows 会忽略它），另有一个 `.gitignore`，使该文件夹不进入 Git
- `.dcp/config.json`：向导的回答

主体和智能体共用这些密钥，两份记录带有同一个会话 nonce，因此一个身份只用于一个会话。`init` 从不替换已有的身份。

`dcp-ai sign` 接收由 `@dcp-ai/sdk` 的 `BundleBuilderV2` 用这两份记录构建的 bundle，加上清单的复合签名，验证结果，然后写回该文件。如果签名后的 bundle 无法通过验证，则不写入任何内容。如果清单没有过期时间，2.5.0 之后的 `@dcp-ai/sdk` 版本会加上该安全等级的默认过期时间（`standard` 为 4 小时），`sign` 会将其显示出来。

**版本。** 本节描述的是尚未发布的 2.3.0；`main` 的检出副本已具有该版本的行为，但显示的版本号仍是 2.2.0。2.2.0 及更早版本的 `init` 写出模拟的 ML-DSA-65 密钥和未签名的记录，它们不是 V2 工件；其 `sign` 写出的签名没有任何 DCP 验证器接受。不要重用那个 `.dcp/`：把它移走，然后重新运行 `init`。

<a id="verification-and-exit-codes"></a>

## 验证与退出码

bundle 为 VALID 时，`dcp-ai verify` 以 0 退出。bundle 为 INVALID、文件无法读取或解析，以及遇到规范之前的 V2 封装时，以 1 退出。它在当前目录及其各级上级目录中查找 `.dcp/` 目录：`.dcp/keys/ed25519_public.key` 中的密钥固定预期的签名者；没有它时，密钥取自 bundle 本身。使用 `--no-pin` 时始终取自 bundle 本身：用于验证他人签署的 bundle。

VALID 只是关于签名和结构的结果。它不表明委托人可信，不是基于信任集或配置文件的准入决定，也不授权任何操作；这些是应用的单独步骤（参见[ADMISSION.md](../docs/ADMISSION.md)）。

<a id="ed25519-p-ed-1-in-220"></a>

## 2.2.0 中的 Ed25519 P-ED-1

除 S ≥ L 的签名外，`dcp-ai verify` 还会拒绝公钥或 R 不是规范编码、或是阶整除 8 的点的 Ed25519 签名：打印 INVALID 并以 1 退出。请保持验证失败的证据原样；密钥符合 P-ED-1 时用同一密钥重新签名，轮换非规范公钥，替换小阶密钥。参见[变更日志](../../../CHANGELOG.md#unreleased)和[密码学配置文件](../spec/profiles/crypto/README.md)。

<a id="limits"></a>

## 限制

- CLI 不执行准入、委托书链或激活，也不授权任何操作。
- `dcp-ai init` 把未加密的私钥保存在 `.dcp/keys/` 中。请不要将该目录纳入版本控制，也不要放在共享位置。
- [TESTING.md](TESTING.md) 说明仓库如何针对从同一检出代码构建的 SDK 测试 CLI。
