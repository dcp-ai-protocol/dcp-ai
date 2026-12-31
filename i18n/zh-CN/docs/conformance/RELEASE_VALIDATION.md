<sub>[English](../../../../docs/conformance/RELEASE_VALIDATION.md) · **中文** · [Español](../../../es/docs/conformance/RELEASE_VALIDATION.md) · [日本語](../../../ja/docs/conformance/RELEASE_VALIDATION.md) · [Português](../../../pt-BR/docs/conformance/RELEASE_VALIDATION.md)</sub>

<a id="release-validation"></a>

# 发布验证

> 本文是[英文版](../../../../docs/conformance/RELEASE_VALIDATION.md)的参考译文，更新于 31/12/2026。如有出入，以英文版为准。标识符、命令和代码块保持原文，不作翻译。

一次发布完成之后，[`tools/release-validation`](../../../../tools/release-validation/README.md) 会像一个新的消费者那样，从官方注册表安装已发布的包，并针对安装结果运行外部一致性目录。本页说明这能证明什么、到目前为止运行了什么，以及它不涵盖什么。如何运行该工具，请参阅它的 README。

<a id="what-it-covers"></a>

## 涵盖范围

六个版本，通过九条通道进行验证：31/12/2026 发布的四个 SDK、WebAssembly 包和 CLI（[审计档案](../../../../docs/conformance/AUDIT_DOSSIER.md#publication-of-31122026)）：

| 已发布的版本 | 通道 |
|---|---|
| npm `@dcp-ai/sdk` 2.6.0 | `npm-sdk` |
| npm `@dcp-ai/wasm` 2.3.0 | `npm-wasm-node`（Node）和 `npm-wasm-browser`（真实的 Chrome） |
| npm `@dcp-ai/cli` 2.3.0 | `npm-cli` |
| PyPI `dcp-ai` 2.13.0 | `pypi-wheel`（wheel）和 `pypi-sdist`（从源码构建的 sdist） |
| Go 模块 `sdks/go/v2` v2.16.0 | `go` |
| crates.io `dcp-ai` 2.16.0 | `crates-default` 和 `crates-otlp`（启用 `otlp` feature） |

每条通道都把它的包安装到一个临时目录中，并使用专门为它构建的环境；先检查下载的字节就是已发布的字节，以及安装或编译所用的正是这些字节，然后才运行以下证据：

- **60 个目录单元。** [一致性工具包](../../../../tools/conformance/README.md)的八个外部目录在六条通道上运行（SDK、两条 Python 通道、Go 和两条 Rust 通道），适用于 WebAssembly API 的六个目录在它的两条通道上运行。CLI 通道没有目录。按本修订版的目录计算，共 6254 个用例。默认目录为 1.1.0 版，它检验 `dcp-jcs-v1` 勘误 1；针对更早版本的完整验证使用的是其 1.0.0 版。
- 浏览器中公开 API `DcpWasm` 的 **103 个直接用例**。
- 针对已安装 CLI 的 **五个 CLI 套件中的四个**（218 个测试），以及它们的阴性对照。
- 同一次运行中的 **58 个对照**。其中一些是必须通过的阳性对照；其余的是对真实报告做了改动的副本、反转的预期、注入的故障、超时和本地来源，每一个都必须按照对它要求的方式被拒绝。

本工具不增加任何自己的目录或预期。预期来自工具包，并已提交在本仓库中。

<a id="what-a-result-means"></a>

## 结果的含义

- **PASS** 要求上述全部内容在一次运行中完成。它说明：这些制品，带有这些哈希，取自这些注册表，在本修订版的工具包和本环境下通过了这些目录。它不是认证，对未运行过的环境不作任何说明。
- **PARTIAL** 是没有失败的部分通道或目录的选择。它只是诊断，绝不会被报告为通过。
- **不一致**表示已安装的制品给出了回答，但与已提交的预期不符。
- **错误**表示没有可供判定的有效回答：原因可能是注册表、网络、工具链、不匹配的身份、不完整的报告或不属于本次运行的报告。错误绝不会被算作协议的拒绝，也绝不会被算作通过。

安装一个包并证明它来自何处并不是一致性。只有目录单元和区块才是关于行为的证据。

本工具不改变协议中的任何内容：规范化配置 `dcp-jcs-v1`、核心、各 SDK 和各目录都按原样使用。

<a id="what-has-been-run"></a>

## 已运行的内容

对于 31/12/2026 发布的六个版本，在发布之后于 31/12/2026 运行了一次完整验证：

| 项目 | 观测结果 |
|---|---|
| 结果 | PASS：60 个单元（6254 个用例全部通过）、103 个直接用例、218 个 CLI 测试、阴性对照、58 个对照 |
| 模式 | `locked`（已提交的锁文件） |
| 主机 | Apple silicon（arm64）上的 macOS，Node 22.15.0，npm 11.3.0 |
| Python | CPython 3.12.2，arm64 |
| Go | go1.27.5 darwin/arm64 |
| Rust | cargo 和 rustc 1.93.1，aarch64 |
| 浏览器 | Google Chrome 159.0.8154.113 |
| 报告 | run `d8f9388a-279a-4f9c-8c29-c0309c9a16f6`，`report.json` 的 SHA-256 `adafe9ae31ef29442c08ab3c827a83609e20c34a6e89aa308c64894fe088df14` |

运行时使用的是 `main` 的 `ceed930f`，加上这些版本的清单、使用方和锁文件。锁文件在此之前不久以 `fresh` 模式从注册表解析：在该主机上解析；Linux x86_64 的 Python 锁文件则在同一主机的容器（Ubuntu 24.04，CPython 3.12.3，模拟运行）中解析，两条 Python 通道在其中得到 16/16 个单元、1682 个用例（PARTIAL；run `35fcd879-73fd-4b78-a915-7548ecee9dbe`，`report.json` 的 SHA-256 `4418ac071d5dee9d24de45255af08d0ac45b2873120249db1f19338878645deb`）。

完整验证也于 31/12/2026 在 GitHub 上通过，各项计数相同：从添加这些版本的拉取请求（#203）出发，在 GitHub 的 Ubuntu 24.04 x86_64 运行器上以 `locked` 模式运行：[Release validation #53004515765](https://github.com/dcp-ai-protocol/dcp-ai/actions/runs/53004515765)。

对于 30/11/2026 发布的四个 SDK 版本以及 09/11/2026 发布的两个版本，完整验证于 01/12/2026 在 GitHub 上通过：工作流在 GitHub 的 Ubuntu 24.04 x86_64 运行器上以 `locked` 模式运行了全部九条通道。

| 项目 | 观测结果 |
|---|---|
| 结果 | PASS：60 个单元（6142 个用例全部通过）、103 个直接用例、218 个 CLI 测试、阴性对照、58 个对照 |
| GitHub | [Release validation #46654084810](https://github.com/dcp-ai-protocol/dcp-ai/actions/runs/46654084810) |
| Run | `4be39866-9eb2-4244-85e9-10acb6f23177` |
| UTC | `2026-12-01T13:15:54.317Z` – `2026-12-01T13:21:32.852Z` |
| Node / npm | 22.23.5 / 10.9.9 |
| Python / pip | CPython 3.12.16 x86_64 / 25.0.1 |
| Go | 1.26.10 linux/amd64 |
| Rust | cargo / rustc 1.100.1, x86_64-unknown-linux-gnu |
| Chrome | Google Chrome 158.0.8127.36 |
| `report.json` SHA-256 | `44073487a1d0affa35b8d2e8a6206e61dfb37d2a4224ae63625d8100ca8cacce` |

它的 Linux x86_64 Python 锁文件是在此之前不久，在同一类运行器上以 `fresh` 模式解析的（[wheel](https://github.com/dcp-ai-protocol/dcp-ai/actions/runs/46653295089)，[sdist](https://github.com/dcp-ai-protocol/dcp-ai/actions/runs/46653301103)）；这些运行各自只选择一条通道，结果为 PARTIAL。其他锁文件来自 30/11/2026 在 macOS arm64 上从注册表以 `fresh` 模式进行的运行，这些是选择性运行而不是完整验证：两条 Python 通道和两条 Rust 通道（`590bd5a5-01f4-4836-af65-96823114f906`，`report.json` 的 SHA-256 为 `e2fd7e5b4edf8c9f59737dd62fedf460f339b5d7fca762262950f1f6f59c7807`）以及 Go 通道（`7f0169c8-8050-426a-b2af-f34af8e15845`，`report.json` 的 SHA-256 为 `e17a3649ef5f312e4748f32a3f0404c029f74848b99e9b2b44d200f54b30edca`）得到 40/40 个单元、4135 个用例且无失败（PARTIAL）。npm 锁文件来自 npm 通道的另一次运行，只有其中 `@dcp-ai/sdk` 的条目发生了变化。

对于 09/11/2026 发布的版本，10/11/2026 在一份只包含公开文件的仓库副本上运行了一次完整的验证：

| 项目 | 观测结果 |
|---|---|
| 结果 | PASS：60 个单元（6142 个用例全部通过）、103 个直接用例、218 个 CLI 测试、阴性对照、58 个对照 |
| 模式 | `locked`（已提交的锁文件） |
| 主机 | Apple silicon（arm64）上的 macOS，Node 22.15.0，npm 11.3.0 |
| Python | CPython 3.12.2，arm64 |
| Go | go1.26.10，在这台主机上的构建目标是 `darwin/amd64`：经过验证的 Go 二进制文件是 amd64 |
| Rust | cargo 和 rustc 1.93.1，aarch64 |
| 浏览器 | Google Chrome 157.0.8103.50。它的 user agent 是精简过的，不能说明实际运行的是哪种架构 |
| 报告 | 运行 `dfeaa975-f449-4947-8238-32bb3f372d87`，`report.json` 的 SHA-256 为 `2b5c4c109b76038c693c73ab6485a3a3634949790fd57648637deaf9a23b7ee7` |

报告及其文件由维护者保存，不在仓库中。

另外还运行过以下内容，但它不是一次完整的验证：在 Linux x86_64 容器（Ubuntu 24.04，CPython 3.12.3，在同一台主机上模拟运行）中，以 `fresh` 和 `locked` 两种模式对两条 Python 通道运行了第一个目录。最初的 Linux 锁文件即来源于此。

**这些版本在 GitHub 上的完整验证已通过。** 10/11/2026（UTC 为 11/11/2026），工作流在 GitHub 的 Ubuntu 24.04 x86_64 运行器上以 `locked` 模式运行了全部九条通道。独立核对保存的证据后，确认全部 60 个单元（6142 个用例）、103 个浏览器直接用例、218 个 CLI 测试、要求恰好四个失败的阴性对照以及 58 个对照均通过；工具测试也全部通过，37/37，无跳过。

| 项目 | 观测结果 |
|---|---|
| GitHub | [Release validation #42936377966](https://github.com/dcp-ai-protocol/dcp-ai/actions/runs/42936377966) |
| Run | `29adf7d3-14a9-4ad8-b57b-d3f3e5bcc628` |
| UTC | `2026-11-11T01:06:03.656Z` – `2026-11-11T01:12:52.962Z` |
| Node / npm | 22.23.4 / 10.9.9 |
| Python / pip | CPython 3.12.16 x86_64 / 25.0.1 |
| Go | 1.26.10 linux/amd64 |
| Rust | cargo / rustc 1.99.1, x86_64-unknown-linux-gnu |
| Chrome | Google Chrome 156.0.8078.79 |
| `report.json` SHA-256 | `d0b5da90f06b204ae46677a8fbaeb54d6f3b1620c204f8aea2d33a7efedac84f` |

工作流在相关 PR 中运行，也支持手动运行；仅有仓库读取权限，没有发布步骤。制品保留 30 天。独立重新计算了下载文件的哈希，其源文件树摘要与 `--clean` 删除消费者之前记录的已安装文件树检查结果一致；这不表示再次直接检查了已经删除的文件。

<a id="running-it"></a>

## 如何运行

```bash
node --test tools/release-validation/release-validation.test.mjs
node tools/release-validation/run.mjs --python "/path/to/python3.12" --go "/path/to/go" --cargo "$(rustup which cargo)"
```

第一条命令不使用外部网络（其中一个测试通过环回地址上的 HTTP 服务器提供索引）。第二条命令会从 npm、PyPI、Go 代理和 crates.io 下载，并且需要 Chrome。`--lane` 和 `--catalog` 可以只选择其中一部分，此时结果为 PARTIAL。在 CI 中，请手动启动 *Release validation* 工作流。要求、选项和报告的结构见[该工具的 README](../../../../tools/release-validation/README.md)。

第三方依赖项取自已提交的锁文件（`locked`，默认），或者在运行时当场解析（`fresh`）。Python 锁文件适用于 macOS arm64 和 Linux x86_64 上的 CPython 3.12；在任何其他解释器或平台上，Python 通道需要使用 `fresh`。

<a id="not-covered"></a>

## 不涵盖的内容

- 上述六个版本之外的任何版本，以及任何未发布到这些注册表的内容：框架集成、Docker 镜像、项目模板、服务和合约。
- CLI 的 `init`、`sign` 和 `demo` 命令，它们在 2.3.0 中新增或重写。前两个命令的套件 `cli/__tests__/init-sign.test.mjs` 不在验证范围内。
- 未运行过的操作系统、架构、解释器和浏览器。具体来说：没有 Windows，没有 Chrome 之外的浏览器。
- 主机自身的工具。npm、pip、Go、cargo、rustc、C 编译器和 Chrome 都按主机上现有的版本使用并加以记录，不作固定。
- 目录本身不涵盖的性质。它们的限制见[一致性工具包](../../../../tools/conformance/README.md)和[审计档案](../../../../docs/conformance/AUDIT_DOSSIER.md#known-limits-and-exclusions)。
