<sub>[English](../../../../templates/express/README.md) · **中文** · [Español](../../../es/templates/express/README.md) · [日本語](../../../ja/templates/express/README.md) · [Português](../../../pt-BR/templates/express/README.md)</sub>

<a id="dcp-ai--express-api-server-template"></a>
<a id="dcp-ai-express-api-server-template"></a>

# DCP-AI + Express API 服务器模板

> 本文是[英文版](../../../../templates/express/README.md)的参考译文，更新于 31/12/2026。如有出入，以英文版为准。标识符、命令和代码块保持原文，不作翻译。

一个只放行受信任主体的智能体的 Express API，以及演示这一点的客户端。[`@dcp-ai/express`](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/integrations/express/README.md) 验证每个请求中的签名 bundle；[Express 指南](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/docs/QUICKSTART_EXPRESS.md)有更多选项。

<a id="quick-start"></a>

## 快速开始

```bash
npm install
npm start          # the API, on http://localhost:3100
npm run client     # in another terminal
```

客户端调用 API 三次，如果有一个回答与预期不符，则以 1 退出：

```
✓ a trusted principal: 200 …
✓ the same bundle, altered: 403 …
✓ an unknown principal: 403 …
```

<a id="what-this-template-does"></a>

## 此模板的作用

- `/agents/*` 在请求体中接收签名的 bundle。中间件检查其 schema、哈希、签名和审计链，并检查其主体的密钥是否在 `trusted-principals.json` 中
- 速率限制排在最前：验证一个 bundle 需要多次验签
- `/agents/action` 先检查护照是否具有 `api_call` 能力，再返回智能体及其主体。请换成你自己的操作和授权逻辑
- `/health` 对所有人开放

客户端会写出 `trusted-principals.json`，以便示例能独立运行，并在结束时将其删除；它绝不会替换已存在的文件。在生产环境中，该文件由 API 的运营方编写，其中的密钥通过其信任的渠道获得，绝不来自请求。没有该文件时，API 返回 503。

<a id="before-production"></a>

## 投入生产之前

在这里，bundle 的作用就像一个别人也可能持有的密码。受信任主体的任何 bundle 都会被接受，包括它交给别人的另一次操作的收据，而且 API 不会记住见过的 bundle。模板只拒绝策略决定不是 `approve` 的 bundle。要解决这个问题：

- 只接受为你的 API 制作的 bundle：设置 `verifierPolicy.require_audience_binding` 和 `verifier_id`，并让智能体用该 `intended_verifier` 签名（[方法](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/integrations/express/README.md#what-verified-means)）
- 限制 bundle 的有效时间，并拒绝重复的 `audit_id`
- 使用 HTTPS

<a id="files"></a>

## 文件

- `index.js`：API
- `client.js`：受信任、被改动和未知的三次调用
- `package.json`：依赖项
