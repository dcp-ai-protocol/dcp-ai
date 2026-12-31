# DCP Reference Gateway

HTTP verification service implementing V1, V2, and Phase 3 (PQ-First) of the Digital Citizenship Protocol. **In-memory storage** — no external database required, and nothing survives a restart (see [Persistence](#persistence)). Designed to be run by any third party; the protocol does not require a central server.

## Quick Start

Run from the root of a checkout. The root intentionally depends on the workspace SDK to test that source, even though `@dcp-ai/sdk` 2.2.0 is now published on npm. Build it first:

```bash
(cd sdks/typescript && npm install && npm run build)
npm install
node server/index.js
# or: npm run server
```

Default port: `3000`. Override with `PORT=4000 node server/index.js`. Set `OPERATOR_TOKEN` to use the admin endpoints and to register new agents.

## Endpoints

### Core

| Method | Path | Description |
|--------|------|-------------|
| GET | `/` , `/health` | Health check — `{ ok, service, supported_versions, registered_agents, registered_keys }` |
| GET | `/.well-known/dcp-capabilities.json` | Protocol capability discovery (algorithms, features, wire formats). What the server advertises, not checked guarantees: it lists `application/cbor`, but bodies are read as JSON only; `hsm_provider` is `false`, since there is no HSM; `governance_keys` and `advisory_auto_response` are `false` until governance-signed advisories have a reviewed design; the DCP-05 to DCP-09 features are `false`, and `demo_endpoints` describes the demo endpoints below |
| POST | `/verify` | Verify a signed bundle (auto-detects V1 or V2) against `VERIFIER_POLICY`. A V1 bundle has no post-quantum signature, so it passes only where a classical-only bundle would (see `ALLOW_V1_BUNDLES`) |
| POST | `/v2/admit` | Admission against the operator's trusted principals, and strict-v1 when configured (`docs/ADMISSION.md`). Reads only `signed_bundle` from the body. 501 when not configured |
| POST | `/anchor` | Stub — returns 501 (implement per operator) |

### V2: Identity & Intent

| Method | Path | Description |
|--------|------|-------------|
| POST | `/v2/passport/register` | Register a self-signed agent passport; a new `agent_id` needs the operator token (see [Trust model](#trust-model)) |
| POST | `/v2/intent/declare` | Declare an intent of a registered agent, receive the server's (unsigned) policy decision; the intent's `composite_sig` is not verified |
| POST | `/v2/audit/append` | Check an audit event of a registered agent and count it. It must be a V2 audit entry (`schemas/v2/audit_entry.schema.json`), with `signature` a composite signature over it under `DCP-AI.v2.AuditEvent` by the agent's active keys. The gateway keeps no audit events and does not compare `prev_hash`. An agent that never registered a post-quantum key signs with its classical key alone only while the mode is `classical_only` or `hybrid_preferred` and no applied advisory has withdrawn that algorithm, and a signature whose post-quantum half uses an algorithm an applied advisory has withdrawn is refused |
| POST | `/v2/audit/compact` | Compact audit chain with Merkle summary |
| POST | `/v2/bundle/verify` | Full V2 bundle verification: schema, manifest, composite Ed25519 + ML-DSA-65 signature, session binding and audit chain (via `lib/verify.js` and `@dcp-ai/sdk`), against `VERIFIER_POLICY`. V1 bundles get 400 |

### V2: Key Management

| Method | Path | Description |
|--------|------|-------------|
| GET | `/v2/keys/:kid` | Lookup key by deterministic key ID |
| POST | `/v2/keys/rotate` | Key rotation: proof of possession by the new key, authorization by the old |
| POST | `/v2/emergency-revoke` | Emergency revocation (panic button) |

### V2: Multi-Party & Governance

| Method | Path | Description |
|--------|------|-------------|
| POST | `/v2/multi-party/authorize` | Multi-party authorization under the [`mpa-v1` profile](../spec/profiles/multi-party/README.md), decided by the operator's policy set. Only with `DCP_MULTI_PARTY_POLICY_FILE`: otherwise the route does not exist (404). Operator token required |
| POST | `/v2/governance/register` | Register governance key set (**operator**) |
| GET | `/.well-known/governance-keys.json` | Published governance keys |

### Phase 3: Policy & Advisories

| Method | Path | Description |
|--------|------|-------------|
| GET | `/v2/policy` | Current verifier policy (mode, algorithms, constraints) |
| POST | `/v2/policy/mode` | Switch verifier mode (`classical_only`, `hybrid_preferred`, `hybrid_required`, `pq_only`) (**operator**) |
| GET | `/.well-known/algorithm-advisories.json` | Published algorithm advisories |
| POST | `/v2/advisory/publish` | Publish an algorithm advisory, validated against its schema; at most 1000 (**operator**) |
| GET | `/v2/advisory/check` | Check if specific algorithms are affected |
| POST | `/v2/advisory/auto-apply` | Auto-apply advisories to verifier policy (**operator**) |

**Operator** endpoints change the verifier's trust configuration. They require
`Authorization: Bearer <OPERATOR_TOKEN>` and answer 401 otherwise; with no
`OPERATOR_TOKEN` configured they stay locked.

### DCP-05 to DCP-09

31 demo endpoints for lifecycle, succession, disputes, rights and delegation records, listed in [docs/OPERATOR_GUIDE.md](../docs/OPERATOR_GUIDE.md#dcp-0509-service-endpoints). **Off by default:** every request under their twelve path families (`/v2/lifecycle`, `/v2/succession`, `/v2/disputes`, `/v2/objections`, `/v2/jurisprudence`, `/v2/rights`, `/v2/obligations`, `/v2/delegation`, `/v2/agent-advisory`, `/v2/mirror`, `/v2/interactions`, `/v2/awareness`) gets 404, even with the operator token. `DCP_DEMO_ENDPOINTS=dcp-05-09` enables them; the server then needs an `OPERATOR_TOKEN` of at least 32 RFC 6750 b64token characters, does not start otherwise, and answers those families only with `Authorization: Bearer <OPERATOR_TOKEN>` (the scheme in any case, one space), with 401 otherwise, GET included, before it reads the body. With the token, the records are still only checked against their schemas: **no signature is verified** and no principal authority is established. Since 07/11/2026 decommissioning there no longer changes a registered passport. The global limit of 100 POST requests per minute per client applies first, so a 429 can come before the 404 or 401.

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3000` | HTTP listen port |
| `OPERATOR_TOKEN` | — | Bearer token for the operator endpoints and for registering new `agent_id`s. Unset: both stay locked |
| `VERIFIER_MODE` | `hybrid_required` | Startup verification mode: `classical_only`, `hybrid_preferred`, `hybrid_required` or `pq_only`. An invalid value stops the server |
| `ALLOW_V1_BUNDLES` | `true` | `false` makes `POST /verify` reject every V1 bundle. With `true` it takes a V1 bundle only where it would take a classical-only bundle: the mode for the passport's `risk_tier`, raised by the security tier of the intent, must be `classical_only` or `hybrid_preferred`. The default `hybrid_required` therefore rejects V1 bundles, and `pq_only` always does. The policy must also still accept `ed25519`: an advisory that withdraws it, once applied with `POST /v2/advisory/auto-apply`, ends V1 bundles and, when no classical algorithm is left and a post-quantum one is, makes the policy `pq_only` |
| `DCP_DEMO_ENDPOINTS` | `off` | `dcp-05-09` enables the DCP-05 to DCP-09 demo endpoints, which then need the operator token (at least 32 characters); any value other than unset, `off` or `dcp-05-09` stops the server |
| `TRUST_PROXY` | — | `true` only behind a proxy that appends the client IP to `X-Forwarded-For` (Fly, nginx). Rate limits then key on its last hop; otherwise on the socket address, since clients can forge the header |
| `REGISTRATIONS_PER_HOUR` | `20` | `POST /v2/passport/register` calls per client per hour; more get 429 |
| `MAX_REGISTERED_KEYS` | `10000` | Keys in the registry; new agents and rotations then get 507 (nothing is evicted) |
| `DCP_TRUSTED_PRINCIPALS_FILE` | — | Trust set for `POST /v2/admit` (`schemas/v2/principal_trust_set.schema.json`), read on every admission and loaded again when its content changes. An invalid file stops the server at startup and refuses admission (503) if it breaks later. Any admission variable set to an empty value stops the server |
| `DCP_ADMISSION_PROFILE_FILE` | — | strict-v1 profile (`schemas/v2/admission_profile.schema.json`). Needs the two variables around it; a contradiction stops the server |
| `DCP_REVOCATION_LIST_URL` | — | Complete deny list in the revocation service's `/.well-known/dcp-revocations.json` format, for strict-v1: `https` (plain `http` only to a loopback host), no redirects, at most 16 MiB. `DCP_REVOCATION_LIST_AUTHORIZATION` sets an `Authorization` header; `DCP_REVOCATION_TIMEOUT_MS` (default 5000) bounds the request |
| `DCP_MULTI_PARTY_POLICY_FILE` | — | Policy set for `POST /v2/multi-party/authorize` (`schemas/v2/multi_party_policy_set.schema.json`): for each target, its parties with their roles, and the threshold and roles each operation needs. Read once at startup. Needs `DCP_TRUSTED_PRINCIPALS_FILE`, which holds the keys of the parties (and also turns on `POST /v2/admit`), and an `OPERATOR_TOKEN` of at least 32 RFC 6750 b64token characters, which every request to the endpoint carries. A file that does not load, or the variable without the trust set or without such a token, stops the server. Without it the endpoint does not exist and `features.multi_party_auth` is `false` |
| `MAX_KEYS_PER_AGENT` | `64` | Keys an agent can register over its lifetime; further rotations get 409. Raise it for agents that rotate often (each retired key costs a ~100-byte tombstone) |
| `MAX_PQ_CHECKPOINTS` | `16` | PQ checkpoints a bundle may carry, or list in its manifest, on `POST /verify`, `POST /v2/bundle/verify` and `POST /v2/admit`; more get 413 before any signature is verified. These three routes read bodies of at most 512 KiB (413), the others 1 MB. A bundle signed with ML-DSA-65 is about 35 KB and each checkpoint about 5 KB; with SLH-DSA-192f, about 250 KB and 48 KB. The elevated and maximum tiers make one checkpoint per audit entry, so an intent of more than 16 actions there needs a higher limit; the 512 KiB do not change, which leaves room for about 80 such actions with ML-DSA-65 and 5 with SLH-DSA-192f |

`REQUIRE_SESSION_BINDING`, `REQUIRE_COMPOSITE_BINDING`, `MAX_KEY_AGE_DAYS`,
`PQ_CHECKPOINT_INTERVAL` and `ADVISORY_POLL_INTERVAL_MS` appear in the Docker and
Fly configs but are not read yet: the built-in policy (`VERIFIER_POLICY` in
`server/index.js`: session binding and composite binding required, 365-day key
age) applies, and `GET /v2/policy` shows it.

## Trust model

- **Passport registration** verifies the passport's composite self-signature
  (`DCP-AI.v2.AgentPassport`, Ed25519 + ML-DSA-65; classical-only is accepted
  only in `classical_only` / `hybrid_preferred` mode) against the keys it lists.
  That signature proves possession of the keys that made it (the classical key and,
  when present, the PQ key), and only those are registered: listing someone else's public key registers nothing. Keys and
  signatures must be canonical base64 of exactly their algorithm's size.
- Registering a **new** `agent_id` needs `Authorization: Bearer <OPERATOR_TOKEN>`
  (401 otherwise). A passport is only self-signed, and so is a principal's RPR,
  so without a trust anchor anyone could claim a victim's `agent_id` first and
  emergency-revoke it: the operator vouches for new agents. Registering it again needs a
  passport whose `created_at` is newer than the registered one, since signed
  passports are public and an old one could be replayed, signed by exactly the
  agent's active keys (registered to it, not revoked, not expired), whatever
  `VERIFIER_MODE` allows for new agents; otherwise 409. The registered key
  entries are kept, so a new passport cannot extend a key's `expires_at`, and a
  passport without a token keeps the registered one. A passport with a different
  token replaces the registered one only when the request also carries
  `current_revocation_secret`, the secret of the registered token, or the operator
  token; otherwise 403. The token is the principal's way out when the agent's keys
  are compromised, so those keys alone must not replace it.
- An agent that has lost every active key of a family it registered (for
  example its ML-DSA-65 key expired) cannot re-register: its remaining key alone
  must not replace the token. Recovery goes through the emergency revocation
  token (revoke, then register a new `agent_id`) or the operator, who has no
  API for it yet. A kid registered to another agent is also a 409, and an
  emergency-revoked agent cannot re-register.
- **Key rotation** takes a `KeyRotationRecord` as built by `createKeyRotation`
  in `@dcp-ai/sdk`: the new key signs `{old_kid, new_kid, timestamp}` under
  `DCP-AI.v2.KeyRotation` (proof of possession) and the old key countersigns it.
  The old key must be active (not revoked, not expired); afterwards it is marked revoked.
- **Multi-party authorization** follows the [`mpa-v1` profile](../spec/profiles/multi-party/README.md) and exists
  only when the operator sets `DCP_MULTI_PARTY_POLICY_FILE`. It answers only to the operator token
  (`Authorization: Bearer <OPERATOR_TOKEN>`; otherwise 401, before the body is read): the caller is the operator's
  own executor, and the answers name the operator's targets, parties, roles, thresholds and trusted keys. The body
  carries the record and what the caller is about
  to do: `{ "authorization": …, "expected": { "operation", "target", "parameters" } }`. The parties of each target,
  their roles, the threshold, the audience and the keys of the parties (the trusted principals) are the operator's: a
  role or a `required_parties` written in the record decides nothing, and an identity registered through
  `/v2/passport/register` is not a party. The answer is the evaluation result of the profile: 200 only when
  `authorized` is true, 403 with the same result and its codes otherwise, 400 when `expected` is missing or not
  usable. The server executes nothing and keeps no state: the same request gets the same answer every time, so a
  caller whose operation is not idempotent consumes `request_id` and executes atomically.
- **What the multi-party route does not read.** It takes no verifier policy: an algorithm advisory, the verifier mode and a key revoked at this gateway do not change its answer. Both signatures of every party are always required, and a party's key is withdrawn only through its `status` in the trusted principals file. That file, `DCP_TRUSTED_PRINCIPALS_FILE`, also turns on `POST /v2/admit`, which needs no token: anyone can read its `trust_set_version` there, learn whether an identifier is one of the operator's principals, and have a bundle signed with a party's keys admitted. The caller of the route holds the operator token, which also switches the verifier mode, publishes advisories and opens the demo endpoints: only the operator's own executor should have it.
- **Operator endpoints** are guarded by `OPERATOR_TOKEN` only. Advisory
  `composite_sig` is checked structurally: `@dcp-ai/sdk` has no
  `AlgorithmAdvisory` context tag yet, so the operator vouches for advisories.
- The key registry refuses new agents and rotations (507) once it holds
  `MAX_REGISTERED_KEYS` keys (10,000) instead of evicting old ones, since an
  evicted `agent_id` would lose the history that protects it (registering it again
  still needs the operator token, but under any keys). To keep one agent
  from filling it, rotation keeps only the agent's 4 most recent retired keys,
  dropping the oldest before the cap check so a rotation still fits in a full
  registry. Dropped keys remain as tombstones: `GET /v2/keys/:kid` answers
  `revoked: true, retired: true` with `key: null`, and the key can never be
  registered again by anyone. An agent can register at most
  `MAX_KEYS_PER_AGENT` keys (64) over its lifetime, so its tombstones stay
  bounded; past that, rotation gets 409.
  Registrations are rate limited per client (`REGISTRATIONS_PER_HOUR`), and
  only `created_at` is kept from a registered passport, not the whole signed
  passport.

## Usage Examples

Except for the health check, the mode switch and capability discovery, the requests below are templates: their
bundles, signatures and keys are placeholders (`...`, `<64 hex>`), so they do not run as they are, and they are not to
be filled with invented values.

### Health Check

```bash
curl -s http://localhost:3000/health | jq .
```

### V1 Bundle Verification

```bash
curl -s -X POST http://localhost:3000/verify \
  -H "Content-Type: application/json" \
  -d '{
    "signed_bundle": {
      "bundle": { ... },
      "signature": { "alg": "ed25519", "sig_b64": "...", "signer": { "public_key_b64": "..." } }
    }
  }'
```

The server takes a V1 bundle only where it would take a classical-only bundle, so under the default `hybrid_required` this request is answered `"verified": false`: start the server with `VERIFIER_MODE=classical_only` or `VERIFIER_MODE=hybrid_preferred` to try it. Without `public_key_b64` in the body, the signature is checked against the key the bundle itself declares, and `warnings` says so: send `public_key_b64` to check it against a key you trust.

### V2 Passport Registration

The body is the `SignedPayload` of an `AgentPassportV2`, signed with
`compositeSign(registry, DCP_CONTEXTS.AgentPassport, canonicalBytes, keys)` by the
keys it lists (the `agent_passport` of an SDK-built bundle has this shape).

```bash
curl -s -X POST http://localhost:3000/v2/passport/register \
  -H "Authorization: Bearer $OPERATOR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "signed_passport": {
      "payload": {
        "dcp_version": "2.0",
        "agent_id": "agent:research-bot-001",
        "session_nonce": "<64 hex>",
        "keys": [
          { "kid": "<32 hex>", "alg": "ed25519", "public_key_b64": "...", "created_at": "...", "expires_at": null, "status": "active" },
          { "kid": "<32 hex>", "alg": "ml-dsa-65", "public_key_b64": "...", "created_at": "...", "expires_at": null, "status": "active" }
        ],
        "principal_binding_reference": "human:alice-001",
        "capabilities": ["browse"],
        "risk_tier": "low",
        "created_at": "...",
        "status": "active",
        "emergency_revocation_token": "sha256:<64 hex>"
      },
      "payload_hash": "sha256:...",
      "composite_sig": {
        "classical": { "alg": "ed25519", "kid": "<32 hex>", "sig_b64": "..." },
        "pq": { "alg": "ml-dsa-65", "kid": "<32 hex>", "sig_b64": "..." },
        "binding": "pq_over_classical"
      }
    }
  }'
```

Responses: 201 `{ ok, agent_id, registered_kids }`, 400 (schema or kid
mismatch, or keys that are not canonical base64), 401 (a new `agent_id` without the
operator token), 403 (signature invalid, or agent revoked), 409 (agent registered with
other keys, passport not newer than the registered one, agent without an active
key of a registered family, or a kid that is retired or owned by another agent),
429 (rate limit), 507 (registry full).

### Key Rotation

```bash
# body = createKeyRotation(registry, { oldKid, oldAlg, oldSecretKeyB64, newKid, newAlg,
#                                      newSecretKeyB64, newPublicKeyB64, timestamp, expiresAt })
curl -s -X POST http://localhost:3000/v2/keys/rotate \
  -H "Content-Type: application/json" \
  -d '{
    "old_kid": "<32 hex>",
    "new_key": { "kid": "<32 hex>", "alg": "ed25519", "public_key_b64": "...", "created_at": "...", "expires_at": null, "status": "active" },
    "timestamp": "<now, RFC 3339>",
    "proof_of_possession": { "alg": "ed25519", "kid": "<new kid>", "sig_b64": "..." },
    "authorization_sig": { "alg": "ed25519", "kid": "<old kid>", "sig_b64": "..." }
  }'
```

A rotation record signs `{old_kid, new_kid, timestamp}` with the two keys, and nothing else. The gateway takes one
only for an agent that has never registered a post-quantum key, from one Ed25519 key to another, with a `timestamp`
at most 5 minutes old (and at most 30 seconds ahead): an agent that has registered a post-quantum key gets 409, and
has no rotation here for now. It registers the new key with a `created_at` it sets itself, `status: "active"` and the
old key's `expires_at`,
whatever `new_key` says about them, and retires the old key at once: there is no grace window in which both keys are
accepted. Responses: 200 `{ ok, old_kid, new_kid, agent_id, rotated_at }`, 400 (schema, kid mismatch, keys that are
not canonical base64, or a `timestamp` out of range), 403 (a signature that does not verify, or an old key that is
revoked or expired), 404 (unknown `old_kid`), 409 (an agent with a post-quantum key, a key that is not Ed25519, a new
key already registered or retired, or `MAX_KEYS_PER_AGENT` reached), 507 (registry full).

### Switching the Verifier Mode (operator)

```bash
curl -s -X POST http://localhost:3000/v2/policy/mode \
  -H "Authorization: Bearer $OPERATOR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "mode": "pq_only" }'
```

### V2 Intent Declaration

The body is the `SignedPayload` of an `IntentV2` of a registered agent. Its `composite_sig` must be present but is not verified. The server scores the intent itself and answers `{ ok, policy_decision, security_tier, verification_mode, checkpoint_interval }`; the policy decision is unsigned (`block` from risk 800, `escalate` from 500).

The request below illustrates the shape only: replace the ellipses and placeholders with your signed payload before sending it. The literal `{ ... }` fragments are not valid JSON.

```bash
curl -s -X POST http://localhost:3000/v2/intent/declare \
  -H "Content-Type: application/json" \
  -d '{
    "signed_intent": {
      "payload": {
        "dcp_version": "2.0",
        "intent_id": "intent:...",
        "session_nonce": "<64 hex>",
        "agent_id": "agent:research-bot-001",
        "human_id": "human:alice-001",
        "timestamp": "...",
        "action_type": "api_call",
        "target": { "channel": "api" },
        "data_classes": ["pii"],
        "estimated_impact": "medium",
        "requires_consent": false
      },
      "payload_hash": "sha256:...",
      "composite_sig": { "classical": { ... }, "pq": { ... }, "binding": "pq_over_classical" }
    }
  }'
```

### V2 Bundle Verification

```bash
curl -s -X POST http://localhost:3000/v2/bundle/verify \
  -H "Content-Type: application/json" \
  -d '{
    "signed_bundle": {
      "bundle": {
        "dcp_bundle_version": "2.0",
        "manifest": { "session_nonce": "...", "rpr_hash": "sha256:...", ... },
        "responsible_principal_record": { "payload": { ... }, "payload_hash": "sha256:...", "composite_sig": { ... } },
        "agent_passport": { ... },
        "intent": { ... },
        "policy_decision": { ... },
        "audit_entries": [ ... ]
      },
      "signature": {
        "hash_alg": "sha256",
        "created_at": "...",
        "signer": { "type": "human", "id": "...", "kids": ["..."] },
        "manifest_hash": "sha256:...",
        "composite_sig": {
          "classical": { "alg": "ed25519", "kid": "...", "sig_b64": "..." },
          "pq": { "alg": "ml-dsa-65", "kid": "...", "sig_b64": "..." },
          "binding": "pq_over_classical"
        }
      }
    },
    "public_key_b64": "..."
  }'
```

The format is `schemas/v2/signed_bundle.schema.json`; build it with `BundleBuilderV2` + `signBundleV2` from `@dcp-ai/sdk` or `dcp sign-bundle --composite`. `public_key_b64` is optional and pins the classical signer. The pre-normative envelope (top-level `dcp_version` / `bundle_manifest`) is rejected.

### Emergency Revocation

The secret is the pre-image of the `emergency_revocation_token` registered with
the passport. Rate-limited to 5 attempts per minute per client IP.

```bash
curl -s -X POST http://localhost:3000/v2/emergency-revoke \
  -H "Content-Type: application/json" \
  -d '{
    "agent_id": "agent:research-bot-001",
    "revocation_secret": "<64 hex>"
  }'
```

### Capability Discovery

```bash
curl -s http://localhost:3000/.well-known/dcp-capabilities.json | jq .
```

## Architecture

```
                    ┌──────────────────────────┐
                    │    DCP Reference Gateway  │
                    ├──────────────────────────┤
                    │  V1 Verification          │
                    │  V2 Composite Verification│
                    │  Key Registry (in-memory) │
                    │  Audit Event Checks       │
                    │  Policy Engine (Phase 3)  │
                    │  Advisory System           │
                    │  Governance Keys           │
                    └──────────────────────────┘
```

## Limitations

- **In-memory storage**: all state (passports, keys, audit event counts, advisories) is lost on restart. See [Persistence](#persistence).
- **Signatures outside bundle verification**: bundle verification, passport registration, key rotation, multi-party authorization and `/v2/audit/append` check real Ed25519 and ML-DSA-65 / SLH-DSA signatures. `/v2/advisory/publish` and `/v2/governance/register` do not (the operator token is their only guard), and neither do `/v2/intent/declare` and `/v2/audit/compact`, which also need no token, or the DCP-05 to DCP-09 demo endpoints, off by default and operator-only when enabled (see [DCP-05 to DCP-09](#dcp-05-to-dcp-09)).
- **Anchoring**: `POST /anchor` returns 501. Implement using your blockchain (Ethereum, Bitcoin) or transparency log.

## Persistence

Nothing is written to disk. A restart, a deploy or a stopped machine wipes the
passport and key registries, so after a wipe the registration history is gone: any `agent_id` can be registered again,
under other keys, by whoever holds the operator token, and emergency revocations are forgotten.
`deploy/fly/verification.toml` therefore keeps one machine running
(`min_machines_running = 1`) instead of scaling to zero; deploys and restarts
still start empty. Production deployments need a persistent store.

## Deployment

- Run behind a reverse proxy (nginx, Caddy) with TLS in production, and set `TRUST_PROXY=true` only if it appends the client IP to `X-Forwarded-For`.
- Use a process manager (systemd, PM2) for automatic restarts.
- See [Docker setup](../docker/README.md) for containerized deployment.

## Reference

- [spec/VERIFICATION.md](../spec/VERIFICATION.md) — Normative verification checklist
- [spec/DCP-AI-v2.0.md](../spec/DCP-AI-v2.0.md) — V2 protocol specification
- [docs/OPERATOR_GUIDE.md](../docs/OPERATOR_GUIDE.md) — Operator guide
