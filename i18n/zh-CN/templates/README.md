<sub>[English](../../../templates/README.md) · **中文** · [Español](../../es/templates/README.md) · [日本語](../../ja/templates/README.md) · [Português](../../pt-BR/templates/README.md)</sub>

<a id="templates"></a>

# 模板

> 本文是[英文版](../../../templates/README.md)的参考译文，更新于 31/12/2026。如有出入，以英文版为准。标识符、命令和代码块保持原文，不作翻译。

四个起步项目，每个框架一个。LangChain、OpenAI 和 CrewAI 项目用新密钥为每次工具调用签名，验证自己签署的内容，失败时以 1 退出；Express 项目验证它收到的 bundle。都不需要 API 密钥。

同样的模板也以 `npm create @dcp-ai/<name>`（`packages/create-*`）的形式发布，从各软件包的 2.1.0 版（尚未发布）开始；更早的版本只用占位密钥和签名展示流程。

<a id="available-templates"></a>

## 可用模板

| 模板 | 语言 | 说明 |
|----------|----------|-------------|
| [express/](../../../templates/express/) | Node.js | 使用 `@dcp-ai/express`、只接纳受信任主体的智能体的 API，以及演示这一点的客户端 |
| [openai/](../../../templates/openai/) | Node.js | 函数调用，每次调用都有一份签名收据 |
| [langchain/](../../../templates/langchain/) | Node.js | LangChain.js v1 智能体，其工具每次调用都留下一份签名收据 |
| [crewai/](../../../templates/crewai/) | Python | 团队，每个成员用自己的护照和密钥为每次调用签名 |

<a id="quick-start"></a>

## 快速开始

从仓库根目录运行（每条命令都在子 shell 中运行，因此下一条又从根目录开始）：

```bash
(cd templates/langchain && npm install && npm start)
(cd templates/openai && npm install && npm start)
(cd templates/crewai && pip install -r requirements.txt && python main.py)

# Express: the API in one terminal and its client in another
(cd templates/express && npm install && npm start)
(cd templates/express && npm run client)
```

对于你自己的 MCP 服务器，[`dcp-ai demo`](../../../cli/README.md#demo) 会创建第五个示例。

<a id="what-each-call-goes-through"></a>

## 每次调用经过的步骤

1. **身份。** 责任主体和智能体护照，用 Ed25519 和 ML-DSA-65 签名
2. **意图。** 智能体想做什么，在操作之前签名
3. **策略。** 批准、上报或阻止。只有获批准的调用才会运行
4. **审计条目。** 结果，以及参数和返回内容的哈希
5. **Bundle。** 以上全部置于一个复合签名之下，任何人都可以离线验证

Express 模板是另一侧：它接收 bundle 并决定是否信任它。

<a id="see-also"></a>

## 另请参阅

- [快速开始指南](../../../docs/QUICKSTART.md)
- [API 参考](../../../docs/API_REFERENCE.md)
- [迁移指南（V1 到 V2）](../../../docs/MIGRATION_V1_V2.md)
