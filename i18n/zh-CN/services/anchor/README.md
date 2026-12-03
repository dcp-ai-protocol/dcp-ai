<sub>[English](../../../../services/anchor/README.md) · [Español](../../../es/services/anchor/README.md) · [Português](../../../pt-BR/services/anchor/README.md) · [日本語](../../../ja/services/anchor/README.md) · **中文**</sub>

<a id="anchoring-service"></a>

# 锚定服务

> 本文是[英文版本](../../../../services/anchor/README.md)的参考译文，更新于2026年10月25日。如有差异，以英文原文为准。标识符和代码块（包括注释）均保留原文。

用于将 Citizenship Bundle 哈希锚定到 L2 区块链（Base、Arbitrum、Optimism）的 HTTP 服务，可单独锚定，也可在 Merkle 根下批量锚定。目前它只在本地记录这些哈希（见下方说明）。

> **尚未实现链上提交。** 哈希和批次根在本地记录，带有
> `tx_hash: null` 和 `onchain: false`；服务绝不会伪造交易哈希。
> `ANCHOR_RPC_URL`、`ANCHOR_PRIVATE_KEY` 和 `ANCHOR_CONTRACT` 尚未使用。状态保存在内存中
> （参见[持久化](../../../../services/README.md#persistence)）。

<a id="quickstart"></a>

## 快速开始

```bash
# Start the service, from the repo root after installing the root dependencies
node services/anchor/index.js

# Or with Docker, from the repo root
docker compose -f docker/docker-compose.yml up anchor
```

服务默认监听 `http://localhost:3001`。

<a id="endpoints"></a>

## 端点

### `GET /health`

服务健康检查。

```bash
curl http://localhost:3001/health
```

```json
{
  "ok": true,
  "service": "dcp-anchor",
  "mode": "batch",
  "pending": 0,
  "total_anchored": 5
}
```

`total_anchored` 统计本地记录，每批一条，而非哈希数量。健康响应并不说明存在任何链上操作。

### `POST /anchor`

提交待锚定的 bundle 哈希：`sha256:` 后接64个小写十六进制字符（前缀可选）。其他格式或超过1 MB的请求体会得到400响应。只有运营方可以提交哈希：需要 `Authorization: Bearer <OPERATOR_TOKEN>`（缺少时返回401；未配置 `OPERATOR_TOKEN` 时始终返回401），服务接受 `MAX_HASHES` 个哈希后返回507。

```bash
curl -X POST http://localhost:3001/anchor \
  -H "Authorization: Bearer $OPERATOR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"bundle_hash": "sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"}'
```

**单独模式** — 立即在本地记录哈希：`recorded: true` 表示此服务已记录；在记录上链之前，`anchored` 保持为 `false`（`onchain: false`、`tx_hash: null`）：

```json
{
  "anchored": false,
  "recorded": true,
  "hash": "sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
  "count": 1,
  "timestamp": "2025-01-01T00:00:00.000Z",
  "tx_hash": null,
  "onchain": false,
  "chain": "base"
}
```

**批处理模式** — 接受并入队（HTTP 202）：

```json
{
  "accepted": true,
  "bundle_hash": "sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
  "position": 3,
  "hint": "Will be recorded in the next batch (interval: 60000ms)"
}
```

### `GET /status/:hash`

查询已锚定哈希的状态。

```bash
curl http://localhost:3001/status/sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08
```

```json
{
  "anchored": false,
  "recorded": true,
  "hash": "sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
  "count": 1,
  "timestamp": "2025-01-01T00:00:00.000Z",
  "tx_hash": null,
  "onchain": false,
  "chain": "base"
}
```

只有已上链的记录，`anchored` 才为 `true`，而此服务目前尚不提交上链；此服务持有该哈希后，`recorded` 即为 `true`。仍在等待时：

```json
{
  "anchored": false,
  "recorded": false,
  "pending": true
}
```

匹配哈希时带或不带 `sha256:` 前缀均可。在单独模式或仅含一个哈希的批次中，记录的 `hash` 就是提交的哈希，带 `sha256:` 前缀。再次提交的哈希保留其第一条记录。对于含多个哈希的批次，它是这些哈希的 Merkle 根（RFC 6962，与透明日志相同：叶子为 `SHA-256(0x00 || "sha256:<hex>")`，节点为 `SHA-256(0x01 || left || right)`），响应还会附加 `leaf_index`、`leaf_hash` 和 `proof`，即从该叶子到根的审计路径，格式与透明日志相同。从未提交过的哈希返回 `{"anchored": false, "recorded": false, "pending": false}`。记录保存在内存中，重启会丢失。

### `GET /anchored`

分页列出记录：`start` 是第一个索引（默认0），`limit` 是记录数量（默认且最多1000）。`total` 是记录总数。`start` 或 `limit` 不是非负整数时返回400。

```bash
curl "http://localhost:3001/anchored?start=0&limit=100"
```

```json
{
  "records": [
    { "hash": "sha256:...", "count": 1, "timestamp": "...", "tx_hash": null, "onchain": false, "chain": "base" }
  ],
  "total": 1
}
```

### `POST /flush`

强制处理待执行批次（仅限批处理模式）。需要运营方令牌；未配置 `OPERATOR_TOKEN` 时，此端点保持锁定（401）。

```bash
curl -X POST http://localhost:3001/flush -H "Authorization: Bearer $OPERATOR_TOKEN"
```

```json
{ "flushed": true }
```

<a id="configuration"></a>

## 配置

<a id="environment-variables"></a>

### 环境变量

| 变量 | 默认值 | 描述 |
|----------|---------|-------------|
| `PORT` | `3001` | HTTP 端口 |
| `ANCHOR_MODE` | `"batch"` | 锚定模式：`"individual"` 或 `"batch"` |
| `BATCH_INTERVAL_MS` | `60000` | 自动处理间隔，单位为毫秒（批处理模式） |
| `ANCHOR_RPC_URL` | — | L2 节点的 JSON-RPC URL（尚未使用；设置时会记录警告） |
| `ANCHOR_PRIVATE_KEY` | — | 用于签署交易的钱包私钥（尚未使用） |
| `ANCHOR_CONTRACT` | — | 已部署 DCPAnchor 合约的地址（尚未使用） |
| `ANCHOR_CHAIN` | `"base"` | 链标识符 |
| `OPERATOR_TOKEN` | — | `POST /anchor` 和 `POST /flush` 的 Bearer 令牌。未设置时锁定 |
| `MAX_HASHES` | `100000` | `POST /anchor` 返回507之前接受的哈希数量（包括等待中和已记录的） |

<a id="operating-modes"></a>

### 运行模式

**单独模式（`ANCHOR_MODE=individual`）：** 每个哈希立即获得独立的本地记录。接入链上提交后，每个哈希预计对应一笔独立交易。

**批处理模式（`ANCHOR_MODE=batch`）：** 累积哈希，每隔 `BATCH_INTERVAL_MS` 毫秒将其记录为一个 RFC 6962 Merkle 根，也可以通过 `POST /flush` 立即处理。接入链上提交后，每个批次预计对应一笔交易。

<a id="integration-with-dcpanchorsol"></a>

## 与 DCPAnchor.sol 集成

接入后，服务将与 `DCPAnchor.sol` 智能合约交互：

- **单独模式：** 调用 `anchorBundle(bytes32 bundleHash)`
- **批处理模式：** 计算待处理哈希的 Merkle 根，并调用 `anchorBatch(bytes32 merkleRoot, uint256 count)`

合约详情请参阅 [contracts/ethereum/README.md](../../../../contracts/ethereum/README.md)。

<a id="development"></a>

## 开发

```bash
# Start in development mode, from the repo root
PORT=3001 ANCHOR_MODE=batch OPERATOR_TOKEN="$(openssl rand -hex 32)" node services/anchor/index.js

# Test with curl, with the same OPERATOR_TOKEN in the shell
curl http://localhost:3001/health
curl -X POST http://localhost:3001/anchor \
  -H "Authorization: Bearer $OPERATOR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"bundle_hash": "sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"}'
```

<a id="license"></a>

## 许可证

Apache-2.0
