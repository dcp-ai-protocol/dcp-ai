<sub>[English](../../../../templates/crewai/README.md) · **中文** · [Español](../../../es/templates/crewai/README.md) · [日本語](../../../ja/templates/crewai/README.md) · [Português](../../../pt-BR/templates/crewai/README.md)</sub>

<a id="dcp-ai--crewai-template"></a>
<a id="dcp-ai-crewai-template"></a>

# DCP-AI + CrewAI 模板

> 本文是[英文版](../../../../templates/crewai/README.md)的参考译文，更新于 31/12/2026。如有出入，以英文版为准。标识符、命令和代码块保持原文，不作翻译。

一个 CrewAI 团队，其成员为每次工具调用签名。每个成员在同一个责任主体之下拥有自己的护照和密钥。[CrewAI 指南](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/docs/QUICKSTART_CREWAI.md)有更多选项。

<a id="quick-start"></a>

## 快速开始

```bash
pip install -r requirements.txt
python main.py
```

需要 Python 3.10 或更高版本。没有 `OPENAI_API_KEY` 时，它直接调用工具，不使用 CrewAI 或模型。环境中有该密钥时会运行团队，OpenAI 会对每次运行计费。两种情况下 bundle 都会签名。

<a id="what-this-template-does"></a>

## 此模板的作用

- 为主体和每个成员创建 Ed25519 和 ML-DSA-65 密钥，并用 `dcp-ai` 签署他们的记录
- 签署每次调用的意图和策略决定，策略批准后运行工具，并把这次调用封入签名的 bundle
- 展示两种结果：`search_web` 会运行，而 `publish` 会被上报，因为策略只批准低影响的调用
- 验证每个 bundle，写入 `bundles.json`，若有一个失败则以 1 退出

搜索结果是示例数据。bundle 证明由谁签署以及此后没有任何改动，但不证明工具说的是真话。

<a id="make-it-yours"></a>

## 改成你自己的

- **你的工具。** 像 `search_web` 那样把每个工具交给 `Member.call`，并交给团队。
- **你的策略。** 就是 `Member.call` 中的 `approved = impact == "low"` 这一行。
- **你的密钥。** 模板每次运行都会生成新密钥，因此之后没有人能认出它们。把每个 `CompositeKeyInfo` 的四个值保存一次，放在只有你能读取的文件或密钥管理器中，然后加载它们。

<a id="files"></a>

## 文件

- `main.py`：团队、其工具和签名
- `requirements.txt`：依赖项
