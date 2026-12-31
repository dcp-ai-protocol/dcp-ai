# Documentation

This index lists the DCP-AI documentation by task: getting started, architecture and security, testing, reference,
operations, specifications and proposals. The current package versions for every registry are in
[Published versions](#published-versions).

## Published versions

Verified on 31/12/2026. Package versions are independent of the DCP wire and specification version (2.0).

| Registry | Package | Version | Release notes |
|---|---|---|---|
| npm | [`@dcp-ai/sdk`](https://www.npmjs.com/package/@dcp-ai/sdk) (TypeScript SDK) | 2.6.0 | [npm packages](NPM_RELEASES.md) |
| npm | [`@dcp-ai/wasm`](https://www.npmjs.com/package/@dcp-ai/wasm) | 2.3.0 | [npm packages](NPM_RELEASES.md) |
| npm | [`@dcp-ai/cli`](https://www.npmjs.com/package/@dcp-ai/cli) | 2.3.0 | [npm packages](NPM_RELEASES.md) |
| PyPI | [`dcp-ai`](https://pypi.org/project/dcp-ai/2.13.0/) (Python SDK) | 2.13.0 | [Python release](PYTHON_RELEASE.md) |
| Go modules | `github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2` | v2.16.0 | [Go release](GO_RELEASE.md) |
| crates.io | [`dcp-ai`](https://crates.io/crates/dcp-ai/2.16.0) (Rust SDK) | 2.16.0 | [Rust release](RUST_RELEASE.md) |

- Published on 31/12/2026: from `main` (`3b2f682f`), `@dcp-ai/sdk` 2.6.0, `@dcp-ai/wasm` and `@dcp-ai/cli` 2.3.0, `dcp-ai` 2.13.0 (PyPI), Rust `dcp-ai` 2.16.0, `@dcp-ai/anthropic-mcp`, `@dcp-ai/express` and `@dcp-ai/openclaw` 2.2.0 and the four `@dcp-ai/create-*` 2.1.0; and Go v2.16.0, the `sdks/go/v2.16.0` tag on `main` (`ceed930f`). A session now expires by default, and the SDKs reject integers past ±(2^53 − 1) and mandate chains with members that the schema does not define: read the [changelog](../CHANGELOG.md#2026-12-31-thirteen-packages) before you update. On a new installation, the CLI and the adapters resolve `@dcp-ai/sdk` 2.6.0.
- Published on 30/11/2026 from `main` (`c2cce54d`): `@dcp-ai/sdk` 2.5.0, `dcp-ai` 2.12.0, Go v2.15.0 and Rust `dcp-ai` 2.15.0, with `@dcp-ai/google-a2a` 2.1.1 and `@dcp-ai/create-langchain` and `@dcp-ai/create-openai` 2.0.2. The four SDKs fix the key rotation verifiers ([GHSA-678r-m295-m7r5](https://github.com/dcp-ai-protocol/dcp-ai/security/advisories/GHSA-678r-m295-m7r5)), an acceptance change, and add opt-in multi-party authorization under the `mpa-v1` profile; Go v2.15.0 requires Go 1.26. `@dcp-ai/wasm` and `@dcp-ai/cli` stayed at 2.2.0. See the [changelog](../CHANGELOG.md#2026-11-30-security-releases) and the release notes.
- Published on 09/11/2026 from `main` (`cdb7099b`): `@dcp-ai/sdk` 2.4.0, `@dcp-ai/wasm` 2.2.0, `@dcp-ai/cli` 2.2.0,
  `dcp-ai` 2.11.0, Go v2.14.0 and Rust `dcp-ai` 2.14.0. The four SDKs add opt-in delegated admission, admission from
  bytes and mandate acknowledgment, and every Ed25519 verifier applies P-ED-1, an acceptance change that rejects
  non-canonical encodings and points of small order. They keep the V2-2 schema validation of 05/11/2026 and, like the
  versions since 28/10/2026, verify the optional secondary SHA3-256 fields of V2-11 when they are present. See the
  [changelog](../CHANGELOG.md#2026-11-09-six-releases) and the release notes.
- `@dcp-ai/cli` 2.2.0 and later require `@dcp-ai/sdk` `^2.4.0`. On 09/11/2026 the npm adapters were not republished: their `^2.2.0` ranges
  (`@dcp-ai/express`, `@dcp-ai/openclaw`, `@dcp-ai/anthropic-mcp` and `@dcp-ai/google-a2a`) accept `@dcp-ai/sdk`
  2.4.0 and later, and they get its checks, P-ED-1 included, only when the installation resolves it; an existing lockfile keeps
  its older resolution until you update it.
- The README inside each archive of 09/11/2026 names its own version and points to this table for registry
  availability. The versions of 05/11/2026 and earlier keep their notes in the
  [changelog](../CHANGELOG.md#2026-11-05-auditable-releases) and the release notes.
- The npm adapters and scaffolders are optional and separate from the protocol core; their exact versions are in
  [NPM_RELEASES.md](NPM_RELEASES.md), which lists all 13 npm packages.
- Affected earlier versions and upgrade notes are in [SECURITY.md](../SECURITY.md#supported-versions); moving from
  DCP v1.0 is covered by [MIGRATION_V1_V2.md](MIGRATION_V1_V2.md).
- In every SDK, `dcp-jcs-v1` remains the normative and default canonicalization; the `dcp-jcs-v2` APIs are
  experimental and opt-in. Verification does not establish principal trust, admission or authorization.
- This inventory covers the four registries above; it does not cover container images.

## Quick Start

- [QUICKSTART.md](QUICKSTART.md) — Produce and verify evidence with an SDK (published packages or a source checkout); demos are marked separately
- [QUICKSTART_EXPRESS.md](QUICKSTART_EXPRESS.md) — Express middleware integration
- [QUICKSTART_LANGCHAIN.md](QUICKSTART_LANGCHAIN.md) — LangChain tool wrapping
- [QUICKSTART_OPENAI.md](QUICKSTART_OPENAI.md) — OpenAI function calling (Node SDK, Chat Completions; Python client wrapper)
- [QUICKSTART_CREWAI.md](QUICKSTART_CREWAI.md) — CrewAI multi-agent crews
- [QUICKSTART_AGNO.md](QUICKSTART_AGNO.md) — Agno agents, teams and workflows with `agno-dcp`

## Architecture & Security

- [TECHNICAL_ARCHITECTURE.md](TECHNICAL_ARCHITECTURE.md) — System architecture and deployment blueprint
- [SECURITY_MODEL.md](SECURITY_MODEL.md) — Threat model, attack vectors, protection layers
- [STORAGE_AND_ANCHORING.md](STORAGE_AND_ANCHORING.md) — P2P storage and optional blockchain anchoring
- [ARCHITECTURE.md](ARCHITECTURE.md) — Map of the repository for contributors
- [OBSERVABILITY.md](OBSERVABILITY.md) — OpenTelemetry traces and metrics from the SDKs

## Testing & Assurance

- [tools/interop-matrix](../tools/interop-matrix/README.md) — Live agents on the four SDKs sign and verify each other's bundles, untouched and tampered with in transit
- [tools/difffuzz](../tools/difffuzz/README.md) — Differential fuzzing of the four V2 verifiers
- [tools/enterprise-rehearsal](../tools/enterprise-rehearsal/README.md) — Optional enterprise integration rehearsal: packages built from one commit, an Express and a FastAPI application, expectations written before the run
- [tests/interop/v2](../tests/interop/v2/) — Shared vectors every SDK must accept or reject
- [tests/interop/candidate/phase4](../tests/interop/candidate/phase4/README.md) — Cross matrix of the experimental `dcp-jcs-v2` producers (five SDKs)

## Reference

- [API_REFERENCE.md](API_REFERENCE.md) — TypeScript SDK API reference, as on `main`
- [NIST_CONFORMITY.md](NIST_CONFORMITY.md) — NIST FIPS 203/204/205 conformance statement
- [EU_AI_ACT_MAPPING.md](EU_AI_ACT_MAPPING.md) — EU AI Act (Regulation (EU) 2024/1689) logging, human oversight and record-keeping obligations mapped to DCP artifacts
- [WIMSE_AIMS_MAPPING.md](WIMSE_AIMS_MAPPING.md) — What a DCP receipt covers of the audit records that the IETF draft WIMSE AIMS requires, and what it does not
- [MIGRATION_V1_V2.md](MIGRATION_V1_V2.md) — Migrating from DCP v1.0 to v2.0

## Operations

- [OPERATOR_GUIDE.md](OPERATOR_GUIDE.md) — Running a DCP verification service
- [ADMISSION.md](ADMISSION.md) — Accepting bundles only from trusted principals, and the strict-v1 profile
- [OPERATIONAL_LIMITS.md](OPERATIONAL_LIMITS.md) — What bounds inputs, sources, concurrency, disconnection and the cache, and what the operator sets
- [AGENT_CREATION_AND_CERTIFICATION.md](AGENT_CREATION_AND_CERTIFICATION.md) — Agent creation flow and certification

## Specifications

- [spec/DCP-01.md](../spec/DCP-01.md) — Identity & Responsible Principal Binding
- [spec/DCP-02.md](../spec/DCP-02.md) — Intent Declaration & Policy Gating
- [spec/DCP-03.md](../spec/DCP-03.md) — Audit Chain & Transparency
- [spec/DCP-04.md](../spec/DCP-04.md) — Agent-to-Agent Communication
- [spec/DCP-05.md](../spec/DCP-05.md) — Agent Lifecycle Management
- [spec/DCP-06.md](../spec/DCP-06.md) — Digital Succession & Inheritance
- [spec/DCP-07.md](../spec/DCP-07.md) — Conflict Resolution & Dispute Arbitration
- [spec/DCP-08.md](../spec/DCP-08.md) — Rights & Obligations Framework
- [spec/DCP-09.md](../spec/DCP-09.md) — Personal Representation & Delegation
- [spec/profiles](../spec/profiles/README.md) — Optional profiles: crypto, A2A, governance and admission

## Proposals (experimental, not normative)

- [proposals/a2a-handshake-r2](proposals/a2a-handshake-r2/README.md) — A proposed revision of the DCP-04 handshake that authenticates both agents; DCP-04 §3 stays under revision
- [proposals/canonicalization-candidate](proposals/canonicalization-candidate/README.md) — The inactive `dcp-jcs-v2` candidate and its opt-in SDK APIs; `dcp-jcs-v1` stays the only profile
- [proposals/pq-required-principals](proposals/pq-required-principals/README.md) — A proposed opt-in trust-set rule that requires post-quantum signatures from chosen principals

## Community & Vision

- [EARLY_ADOPTERS.md](EARLY_ADOPTERS.md) — Early adopter program, benefits, and requirements
- [GENESIS_PAPER.md](GENESIS_PAPER.md) — Founding whitepaper

---

For protocol specifications, see [spec/](../spec/). For contributing guidelines, see [CONTRIBUTING.md](../CONTRIBUTING.md).
