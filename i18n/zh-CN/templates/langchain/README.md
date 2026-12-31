<sub>[English](../../../../templates/langchain/README.md) · **中文** · [Español](../../../es/templates/langchain/README.md) · [日本語](../../../ja/templates/langchain/README.md) · [Português](../../../pt-BR/templates/langchain/README.md)</sub>

<a id="dcp-ai--langchain-template"></a>
<a id="dcp-ai-langchain-template"></a>

# DCP-AI + LangChain 模板

> 本文是[英文版](../../../../templates/langchain/README.md)的参考译文，更新于 31/12/2026。如有出入，以英文版为准。标识符、命令和代码块保持原文，不作翻译。

一个 [LangChain.js](https://js.langchain.com) v1 智能体，其工具每次调用都会留下一份签名的 DCP 收据。[LangChain 指南](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/docs/QUICKSTART_LANGCHAIN.md)介绍了 Python 集成和更多选项。

<a id="quick-start"></a>

## 快速开始

```bash
npm install
npm start
```

没有 `OPENAI_API_KEY` 时，它直接调用工具，不使用模型。环境中有该密钥时，由模型决定，OpenAI 会对每次运行计费。两种情况下收据都会签名。

<a id="what-this-template-does"></a>

## 此模板的作用

- 创建 Ed25519 和 ML-DSA-65 密钥，并用它们签署主体记录和智能体护照
- 用 `withDcpReceipt` 包装每个工具：在调用前签署意图并应用策略，在调用后签署收据
- 对照参数和结果验证每份收据，若有一份失败则以 1 退出
- 把收据写入 `receipts.json`

天气是示例数据。收据证明由谁签署以及此后没有任何改动，但不证明工具说的是真话。

<a id="make-it-yours"></a>

## 改成你自己的

- **你的工具。** 把每个函数传给 `receiptTool`，并把得到的工具加入 `createAgent`。
- **你的策略。** 默认情况下，每次调用都视为低影响并获批准。向 `withDcpReceipt` 传入 `classify` 和 `decide` 即可更改（[选项](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/integrations/anthropic-mcp/README.md#classification-and-policy)）。
- **你的密钥。** 模板每次运行都会生成新密钥，因此之后没有人能认出它们。只创建一次身份，然后加载它：

  ```js
  // Once: save the identity, readable only by you
  writeFileSync('identity.json', JSON.stringify(identity), { flag: 'wx', mode: 0o600 });

  // Later runs: load it instead of calling createReceiptIdentity
  const identity = JSON.parse(readFileSync('identity.json', 'utf8'));
  ```

  该文件包含未加密的私钥：请不要将其纳入版本控制。保存的记录也保留其会话 nonce，因此 DCP 把这些运行都算作同一个会话。

<a id="files"></a>

## 文件

- `index.js`：智能体及其工具
- `package.json`：依赖项
