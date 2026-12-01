# Docker — DCP Infrastructure

Docker Compose configuration for deploying all DCP services as containers. Includes verification, anchoring, transparency log, and revocation.

## Quickstart

```bash
cd docker
docker compose up
```

`docker compose up` stays in the foreground: run the checks below in a second terminal, or start the stack with
`docker compose up -d`. This starts the four services in five containers (two transparency logs):

| Container | Port | Description |
|---------|------|-------------|
| **verification** | `3000` | Bundle verification server |
| **anchor** | `3001` | Anchoring service: local records only, on-chain submission is not implemented |
| **transparency-log-a** | `3002` | Transparency log `log-alpha`, with Merkle proofs |
| **transparency-log-b** | `3012` | Transparency log `log-beta`, gossip peer of `log-alpha` |
| **revocation** | `3003` | Agent revocation service |

### Verify everything is running

```bash
curl http://localhost:3000/health
curl http://localhost:3001/health
curl http://localhost:3002/health
curl http://localhost:3012/health
curl http://localhost:3003/health
```

A healthy answer only means the process answers HTTP. It does not check persistence, anchoring or
gossip (a log's `gossip_peers` counts configured peers, pinned or not).

## Services

### verification (`:3000`)

Signed Bundle verification server for DCP (V1 + V2 + Phase 3). The two verification requests below are templates:
`{...}` and `...` stand for a real signed bundle, so they do not run as they are. The full example at the end of this
page uses a test fixture instead.

```bash
# V1 verification
curl -X POST http://localhost:3000/verify \
  -H "Content-Type: application/json" \
  -d '{"signed_bundle": {"bundle": {...}, "signature": {...}}, "public_key_b64": "..."}'

# V2 composite verification
curl -X POST http://localhost:3000/v2/bundle/verify \
  -H "Content-Type: application/json" \
  -d '{"signed_bundle": {"bundle": {"dcp_bundle_version":"2.0","manifest":{...},...}, "signature": {"composite_sig":{...},...}}}'

# Capability discovery
curl http://localhost:3000/.well-known/dcp-capabilities.json
```

### anchor (`:3001`)

Bundle hash anchoring service for blockchain. See [services/anchor/README.md](../services/anchor/README.md).

### transparency-log (`:3002`)

Append-only transparency log with inclusion proofs. See [services/transparency-log/README.md](../services/transparency-log/README.md).

### revocation (`:3003`)

Revocation publishing and querying service. See [services/revocation/README.md](../services/revocation/README.md).

## Configuration

### Environment Variables

Each service is configured via environment variables in `docker-compose.yml`:

#### verification

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3000` | HTTP port |
| `VERIFIER_MODE` | `hybrid_required` | V2 verification mode |
| `ALLOW_V1_BUNDLES` | `true` | `false` rejects every V1 bundle. `true` accepts one only where `VERIFIER_MODE` would accept a classical-only bundle: not under `hybrid_required` or `pq_only` |
| `REQUIRE_SESSION_BINDING`, `REQUIRE_COMPOSITE_BINDING`, `MAX_KEY_AGE_DAYS`, `PQ_CHECKPOINT_INTERVAL`, `ADVISORY_POLL_INTERVAL_MS` | set in the image and here | **Not read by the server yet.** Its built-in policy applies (session and composite binding required, 365-day key age); `GET /v2/policy` shows it |

In an image built from these sources, as `docker-compose.yml` builds from your checkout, the gateway's DCP-05 to DCP-09 demo endpoints are off unless the server gets `DCP_DEMO_ENDPOINTS=dcp-05-09`, which `docker-compose.yml` does not pass; enabled, they need the operator token and still verify no signature. An image built from sources without this change has them on without a token ([docs/OPERATOR_GUIDE.md](../docs/OPERATOR_GUIDE.md#dcp-0509-service-endpoints)).

#### anchor

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3001` | HTTP port |
| `ANCHOR_MODE` | `batch` | `"individual"` or `"batch"` |
| `BATCH_INTERVAL_MS` | `60000` | Flush interval (ms) |
| `ANCHOR_RPC_URL` | — | JSON-RPC URL of the L2 node |
| `ANCHOR_PRIVATE_KEY` | — | Wallet private key |
| `ANCHOR_CONTRACT` | — | DCPAnchor contract address |
| `OPERATOR_TOKEN` | — | Bearer token for `POST /anchor` and `POST /flush` (passed through from the host env) |
| `MAX_HASHES` | `100000` | Hashes accepted before `POST /anchor` answers 507 |

On-chain submission is not implemented yet, so the three `ANCHOR_*` chain settings are not used.

#### transparency-log

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3002` | HTTP port |
| `LOG_ID` | auto-generated | Unique identifier for this log instance |
| `OPERATOR_KEY` | ephemeral | Ed25519 seed of the STH signing key: 64 hex chars (`openssl rand -hex 32`), one per log. Anything else stops the service |
| `OPERATOR_TOKEN` | — | Bearer token for `POST /add` and `POST /gossip/peers` (passed through from the host env) |
| `MAX_LOG_ENTRIES` | `100000` | Entries before `POST /add` answers 507 |
| `GOSSIP_PEERS` | — | Comma-separated peers, each `<endpoint>#<base64 Ed25519 public key>` (e.g. `http://log-b:3002#q1w2...`); tree heads from unpinned peers are ignored |
| `GOSSIP_INTERVAL_MS` | `30000` | Gossip polling interval in milliseconds |

To make the two Compose logs gossip, give each one a fixed key and pin the other's. Run this from the
repo root, with the root dependencies installed (it uses `tweetnacl` from the root `node_modules`).
There is no compose file at the root, so name this one with `-f`:

```bash
export TLOG_ALPHA_OPERATOR_KEY=$(openssl rand -hex 32) TLOG_BETA_OPERATOR_KEY=$(openssl rand -hex 32)
pub() { node -e 'const n = require("tweetnacl"); console.log(Buffer.from(n.sign.keyPair.fromSeed(Buffer.from(process.argv[1], "hex")).publicKey).toString("base64"))' "$1"; }
export TLOG_ALPHA_PUBLIC_KEY=$(pub $TLOG_ALPHA_OPERATOR_KEY) TLOG_BETA_PUBLIC_KEY=$(pub $TLOG_BETA_OPERATOR_KEY)
docker compose -f docker/docker-compose.yml up
```

The logs keep their tree in memory: a fixed `OPERATOR_KEY` keeps the same signing key across
restarts, but a restart still starts an empty tree. With the fixed `LOG_ID`s of this file, a
restarted log has the same identity as before. If the other log still holds one of its earlier heads
and the new tree signs another root at that size, it reports a split view, accurately: the same key
and `log_id` signed two roots for one size. The same entries in the same order give the same roots.

#### revocation

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3003` | HTTP port |
| `TRUST_PROXY` | — | `true` only behind a proxy that appends the client IP to `X-Forwarded-For` |
| `REVOCATION_STATE_PATH` | memory only | Append-only state file. This compose file sets `/data/revocation-state.jsonl` on the `revocation-data` volume |

The verification and revocation services read `OPERATOR_TOKEN` too: for the gateway's admin
endpoints and for registering new `agent_id`s on both. From the repo root, run
`OPERATOR_TOKEN=$(openssl rand -hex 32) docker compose -f docker/docker-compose.yml up` to unlock them;
without it they answer 401.

State: every service keeps its state in memory and starts empty after a restart or
`docker compose down`, **except revocation**. Here its registrations and revocations go to the
`revocation-data` volume, so they survive a restart and `docker compose down`; `docker compose down -v`
deletes the volume and them with it.

### Blockchain anchoring is not implemented

The anchor service does not submit anything on chain. The `ANCHOR_RPC_URL`, `ANCHOR_PRIVATE_KEY` and
`ANCHOR_CONTRACT` settings commented out in `docker-compose.yml` are not read (setting `ANCHOR_RPC_URL`
only logs a warning), so do not put a wallet key there. Records stay local, in memory, with
`tx_hash: null` and `onchain: false`.

## Dockerfile

The `Dockerfile` uses a multi-stage build with independent targets:

```
Base: node:20-alpine
├── verification  → node server/index.js        (port 3000)
├── anchor        → node services/anchor/index.js      (port 3001)
├── transparency-log → node services/transparency-log/index.js (port 3002)
└── revocation    → node services/revocation/index.js  (port 3003)
```

### Individual build

```bash
# Build a specific service (from the repo root: the build context is the repo)
docker build -f docker/Dockerfile --target anchor -t dcp-anchor .

# Run
docker run -p 3001:3001 -e ANCHOR_MODE=batch dcp-anchor
```

### Build all

```bash
# from the repo root
docker compose -f docker/docker-compose.yml build
```

## Health Checks

All services have health checks configured:

- **Interval:** 30 seconds
- **Timeout:** 5 seconds
- **Retries:** 3
- **Command:** `wget -qO- http://localhost:PORT/health`
- **Restart policy:** `unless-stopped`

A passing check only means the process answers HTTP; it is not evidence of persistence, anchoring,
gossip or readiness for production.

## Full Example — Verify a Bundle

Step 2 posts a V1 fixture. With `VERIFIER_MODE=hybrid_required`, which `docker-compose.yml` sets, the gateway answers `"verified": false` for it: a V1 bundle has no post-quantum signature, so it passes only where a classical-only bundle would. To see it verify, set `VERIFIER_MODE=classical_only` for the `verification` service, or post the V2 vector `signed_bundle` of `tests/interop/v2/bundle_vectors.json` instead.

```bash
# Run from the repo root: the example files are under tests/.
# 1. Start services. Anchoring and adding to the log take the operator token.
export OPERATOR_TOKEN=$(openssl rand -hex 32)
docker compose -f docker/docker-compose.yml up -d

# 2. Verify a signed bundle (note: body must wrap in signed_bundle key)
curl -X POST http://localhost:3000/verify \
  -H "Content-Type: application/json" \
  -d "{\"signed_bundle\": $(cat tests/conformance/examples/citizenship_bundle.signed.json)}"

# 3. Take the bundle_hash the signature carries (computed over the canonical bundle) and anchor it
HASH=$(node -e 'console.log(require("./tests/conformance/examples/citizenship_bundle.signed.json").signature.bundle_hash)')
curl -X POST http://localhost:3001/anchor \
  -H "Authorization: Bearer $OPERATOR_TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"bundle_hash\": \"$HASH\"}"

# 4. Add to transparency log (service on port 3002, route is /add)
curl -X POST http://localhost:3002/add \
  -H "Authorization: Bearer $OPERATOR_TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"bundle_hash\": \"$HASH\"}"

# 5. Stop
docker compose -f docker/docker-compose.yml down
```

## License

Apache-2.0
