<sub>**English** · [中文](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/i18n/zh-CN/sdks/python/README.md) · [Español](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/i18n/es/sdks/python/README.md) · [日本語](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/i18n/ja/sdks/python/README.md) · [Português](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/i18n/pt-BR/sdks/python/README.md)</sub>

# dcp-ai — Python SDK

Official Python SDK for the Digital Citizenship Protocol (DCP v2.0). Pydantic v2 models, hybrid post-quantum signatures (Ed25519 + ML-DSA-65, plus SLH-DSA-192f), the ML-KEM-768 KEM primitive, composite signatures with `pq_over_classical` binding, V1 and V2 bundle signing and verification, OpenTelemetry observability, DCP-04 through DCP-09 behavior, and a full-featured CLI.

## Installation

**Python SDK.** Since 2.10.0 this SDK includes the V2 verifier fixes, principal trust and `strict-v1`, delegation chains, the A2A receive window, bounded revocation workers and the experimental opt-in `dcp-jcs-v2` APIs. It also includes the corrected FastAPI, LangChain, OpenAI and CrewAI bridges. `dcp-jcs-v1` remains the normative default. Install with:

**Python SDK 2.10.1.** This version also verifies the secondary SHA3-256 fields of [VERIFICATION.md V2-11](../../spec/VERIFICATION.md#step-v2-11-verify-dual-hash-audit-chain-if-present) when they are present: `audit_merkle_root_secondary`, each `prev_hash_secondary` and each `intent_hash_secondary`. Absent fields are not required, so a verified bundle may lack a complete secondary chain; a present field that is `null`, not a string or inconsistent is rejected. APIs, result fields, `dcp-jcs-v1` and `hash_alg` handling are unchanged. 2.10.0 does not check these fields.

**Python SDK 2.10.2.** Published on PyPI on 05/11/2026. Compared with 2.10.1:

- **V2-2 schema validation.** `verify_signed_bundle_v2` and the other V2 verification functions, and so the FastAPI middleware and the bridges, validate the signed bundle envelope and the four payloads against `schemas/v2` before any hash, key or signature check. Schema-invalid bundles accepted before now fail with `schema: <pointer> <keyword>` diagnostics.
- **Mandates.** `verify_mandate_validity` applies one contract and returns a result instead of raising; `now=` must be an aware `datetime`. The revoked IDs, annotated `set[str]`, are now checked as a `collections.abc.Set` (a `set`, a `frozenset` or a dict keys view): a list or a string, tolerated before, is refused. `verify_mandate_chain` reads every time the same way and rejects a root mandate that repeats a domain.

The wire format, the signatures, the profiles, `dcp-jcs-v1` and the experimental opt-in `dcp-jcs-v2` APIs are unchanged. See the [changelog](../../CHANGELOG.md#unreleased). The README inside the 2.10.2 wheel and sdist is the one prepared before their publication and reads "prepared, not published"; published files cannot change.

**Python SDK 2.11.0.** Published on PyPI on 09/11/2026. Compared with 2.10.2:

- **Added (opt-in).** `admit_delegated_bundle_v2`, `admit_signed_bundle_v2_from_bytes`, `create_mandate_acknowledgment` and `evaluate_delegation_activation_v2`; no default calls them (see [ADMISSION.md](../../docs/ADMISSION.md#delegation-bytes-and-acknowledgments-opt-in)).
- **Acceptance change: Ed25519 P-ED-1.** V1 object verification and the default V2 Ed25519 provider also reject a public key or R that is not a canonical encoding or is of order dividing 8. The official PyNaCl build already rejected these signatures. Keep failing evidence as it is; sign again with the same key when it meets P-ED-1, rotate a non-canonical public key and replace a key of small order.

The wire format, the signatures, the profiles, `dcp-jcs-v1` and the experimental opt-in `dcp-jcs-v2` APIs are unchanged.

**Python SDK 2.12.0.** Published on PyPI on 30/11/2026. Compared with 2.11.0:

- **Added (opt-in): multi-party authorization under the `mpa-v1` profile.** `evaluate_multi_party_authorization`, `create_multi_party_policy_store`, `create_multi_party_request`, `create_party_authorization`, `build_multi_party_authorization` and `check_multi_party_authorization_structure`; no default calls them (see [spec/profiles/multi-party](../../spec/profiles/multi-party/README.md)).
- **Fix and acceptance change: key rotation records.** `verify_key_rotation` takes each key only when it is canonical base64 and its signed kid is derived from it, and the record's `new_key` only when it is the key verified. In 2.11.0 and earlier, a record whose `new_key` had been replaced by another key, with a proof of possession signed by that key, verified. A record whose kids are not derived from its keys, or whose `new_key` is missing or is not the key verified, is no longer valid; records built by `create_key_rotation` with the keys' derived kids are not affected.
- **Deprecated: `verify_multi_party_authorization`.** It keeps its parameters and its result and emits a `DeprecationWarning`: it checks the shape of a record and verifies no signature.

The wire format, the signatures, the existing profiles, `dcp-jcs-v1` and the experimental opt-in `dcp-jcs-v2` APIs are unchanged.

**Python SDK 2.13.0.** Published on PyPI on 31/12/2026 ([published versions](../../docs/README.md#published-versions)). Compared with 2.12.0:

- **Behaviour change: a session expires by default.** Without a `session_expires_at` in the manifest, `sign_bundle_v2` and `sign_bundle_v2_classical_only` now write the signing time plus the default duration of the bundle's security tier: 24 hours for `routine`, 4 hours for `standard`, 1 hour for `elevated` and 15 minutes for `maximum`. A verifier rejects the bundle after that; before, it had no end. To sign evidence that is verified later, such as a receipt, ask for no expiry: `session_expires_at=None`. Bundles already issued verify as before.
- **Acceptance change: integers past ±(2^53 − 1).** `canonicalize_v2` and the verifiers reject them, as they reject a fraction ([Erratum 1](../../spec/CANONICALIZATION_PROFILE.md#8-errata) of `dcp-jcs-v1`). Each language read such an integer in its own way, so a signature made with one SDK could fail in another. An artifact signed earlier with such an integer no longer verifies; carry larger integers as decimal strings. No other canonical byte changes.
- **Acceptance change: mandate chains.** `verify_mandate_chain` rejects a chain in which a mandate, its `sub_delegation` or an `authority_scope` entry has a member that the schema does not define. Before, such a member was ignored, so a limit written under another name bound nobody. Chains that follow the schema are not affected.
- **Behaviour change: audience binding needs `verifier_id`.** With `require_audience_binding` and no `verifier_id`, a verifier policy accepted a bundle bound to any verifier. Now such a `VerifierPolicy` fails validation.
- **Acceptance change: emergency revocation secrets.** `verify_emergency_revocation_secret` takes only the 64 lowercase hexadecimal characters that the generator writes; before, it took other spellings of the same secret too.
- **Added: the recorded decision.** A verified bundle can record `block`, and verification is not authorization. The FastAPI middleware now exposes that decision (`recorded_decision`) also when it only verifies the bundle, not only on admission.
- **Fixed: `PQCheckpointManager`** covers each audit event with one checkpoint. Before, an event recorded while a checkpoint was being signed was left without one.
- **Dependencies.** The `fastapi` extra excludes `opentelemetry-api` 1.46.0, with which every request to a FastAPI app answered 500.

The wire format, the signatures, the existing profiles and the experimental opt-in `dcp-jcs-v2` APIs are unchanged.

```bash
pip install "dcp-ai>=2.13.0,<3"
```

**Upgrade from 2.9.0.** FastAPI now verifies V2 signatures instead of accepting structure alone. V1 acceptance in FastAPI and the LangChain/OpenAI bridges follows the verifier policy. V2 also rejects non-canonical signature encodings and inconsistent or incorrectly bound evidence that older versions accepted. Preserve historical evidence and its verification version; do not silently re-sign it. Trust, resource budgets and disconnect handling remain explicit operator choices. Verification and admission do not authorize an action.

On Python 3.10, cancelling a supervised deny-list download also propagates cancellation if its result has just arrived. Its capacity is still released only when the download thread really finishes.

For source development, an editable checkout remains available:

```bash
git clone https://github.com/dcp-ai-protocol/dcp-ai.git
pip install -e "dcp-ai/sdks/python"
```

### Optional extras

From the registry (2.13.0 or later); from a checkout, the same extras apply: `pip install -e "dcp-ai/sdks/python[fastapi]"`.

```bash
pip install "dcp-ai[fastapi]>=2.13.0,<3"    # FastAPI middleware
pip install "dcp-ai[langchain]>=2.13.0,<3"  # LangChain integration
pip install "dcp-ai[openai]>=2.13.0,<3"     # OpenAI wrapper
pip install "dcp-ai[crewai]>=2.13.0,<3"     # CrewAI multi-agent
pip install "dcp-ai[otlp]>=2.13.0,<3"       # OpenTelemetry OTLP exporter
```

## Features

| Area | Status |
|---|---|
| Ed25519 / ML-DSA-65 (FIPS 204) providers | Yes |
| SLH-DSA-192f provider | Yes, FIPS 205 (pure, empty context), interoperable with the other SDKs |
| ML-KEM-768 | KEM primitive: yes (`MlKem768Provider`, FIPS 203). DCP-04 X25519 + ML-KEM-768 hybrid key exchange: not in a published version; on `main`, only in the handshake revision 2 (X-Wing), below |
| Composite signatures (`pq_over_classical`) + verification | Yes |
| Canonical JSON v2 + domain separation | Yes |
| Dual hash (SHA-256 + SHA3-256) + Merkle roots | Yes |
| Bundle signing + verification | V1: yes. V2 (`SignedBundleV2`): yes, `BundleBuilderV2` / `sign_bundle_v2` / `verify_signed_bundle_v2` |
| DCP-04 A2A discovery + handshake + AES-256-GCM session (via `cryptography`); each message accepted once within the window (§8.4); does not authenticate the counterparty: [DCP-04 §3](../../spec/DCP-04.md#3-handshake-protocol) is under revision | Yes |
| DCP-04 handshake revision 2 (`dcp-a2a/r2`, a proposal) in `dcp_ai.v2.a2a_r2`: `create_r2_initiator`, `create_r2_responder` and `R2Session`. It authenticates both agents and has its own key exchange (X-Wing) and record layer. Source on `main`, not in a published version ([API](../../docs/API_REFERENCE.md#a2a-handshake-r2)) | Yes |
| DCP-05 agent lifecycle (commissioning / vitality / decommissioning) | Yes |
| DCP-06 digital succession (testament, memory transfer, ceremony) | Yes |
| DCP-07 dispute resolution + arbitration + jurisprudence | Yes |
| DCP-08 rights + obligations + compliance | Yes |
| DCP-09 delegation + verifiable delegation chains (`create_sub_mandate`, `verify_mandate_chain`, §3.5) + awareness threshold + principal mirror | Yes |
| Session nonce helpers, security tier engine (`compute_security_tier(intent, policy_decision, mandate_chain_tier)`, spec §14.2), emergency revocation | Yes |
| Lazy PQ checkpoints + `PQCheckpointManager` | Yes |
| Blinded RPR, algorithm advisory helpers | Yes |
| Multi-party authorization under the `mpa-v1` profile (`evaluate_multi_party_authorization`, spec/profiles/multi-party) | Yes (2.12.0). Earlier versions have only the structure check (`verify_multi_party_authorization`), which verifies no signature |
| Canonical error codes (38 shared across all SDKs) + `detect_wire_format` | Yes |
| OpenTelemetry / OTLP exporter (optional `[otlp]` extra) | Yes |
| Signed [receipts for MCP tool calls](#receipts-for-mcp-tool-calls) (optional `[mcp]` extra) | In the source on `main`; not published yet |
| Admission: trusted principals and the `strict-v1` profile | Yes (2.10.0) |
| Canonicalization candidate `dcp-jcs-v2` (ingress, router, bytes verifier, producers) | Experimental and opt-in; not normative |

## Quickstart

A V1 bundle signed with Ed25519. The RPR is signed with the principal's key and the passport with the agent's,
each over the canonical JSON of the object without its `signature` field; `create_audit_entry` computes
`intent_hash` and the `prev_hash` chain. `verify_signed_bundle` checks the bundle signature, its hashes and the
chain, not these inner signatures: check those yourself, as below. For V2 bundles, see [V2 Bundles](#v2-bundles).

```python
from datetime import datetime, timezone

from dcp_ai import (
    AgentPassport,
    AuditEvidence,
    BundleBuilder,
    Intent,
    PolicyDecision,
    ResponsiblePrincipalRecord,
    generate_keypair,
    sign_bundle,
    sign_object,
    verify_object,
    verify_signed_bundle,
)

now = datetime.now(timezone.utc).isoformat()
principal_keys = generate_keypair()
agent_keys = generate_keypair()

# 1. The responsible principal, signed with the principal's key (the object without "signature")
rpr_body = {
    "dcp_version": "1.0", "human_id": "human:example-001", "legal_name": "Example Principal",
    "entity_type": "natural_person", "jurisdiction": "ES", "liability_mode": "owner_responsible",
    "override_rights": True, "issued_at": now, "expires_at": None, "contact": None,
}
rpr = {**rpr_body, "signature": sign_object(rpr_body, principal_keys["secret_key_b64"])}

# 2. The agent passport, signed with the agent's key (the object without "signature")
passport_body = {
    "dcp_version": "1.0", "agent_id": "agent:example-001", "public_key": agent_keys["public_key_b64"],
    "principal_binding_reference": "human:example-001", "capabilities": ["browse", "api_call"],
    "risk_tier": "low", "created_at": now, "status": "active",
}
passport = {**passport_body, "signature": sign_object(passport_body, agent_keys["secret_key_b64"])}

# 3. Intent, policy decision and one audit entry
intent = Intent(
    intent_id="intent:example-001", agent_id="agent:example-001", human_id="human:example-001",
    timestamp=now, action_type="api_call", target={"channel": "api", "domain": "api.example.com"},
    data_classes=["none"], estimated_impact="low", requires_consent=False,
)
policy = PolicyDecision(
    intent_id="intent:example-001", decision="approve", risk_score=0.05, reasons=["low-impact call"],
)
bundle = (
    BundleBuilder()
    .responsible_principal_record(ResponsiblePrincipalRecord(**rpr))
    .agent_passport(AgentPassport(**passport))
    .intent(intent)
    .policy_decision(policy)
    .create_audit_entry(
        audit_id="audit:example-001", timestamp=now, agent_id="agent:example-001",
        human_id="human:example-001", intent_id="intent:example-001", policy_decision="approved",
        outcome="call_completed", evidence=AuditEvidence(tool="http", result_ref=None),
    )
    .build()
)

# 4. Sign with the principal's key and verify against the principal's public key
signed = sign_bundle(bundle, principal_keys["secret_key_b64"])
print(verify_signed_bundle(signed, principal_keys["public_key_b64"]))  # {'verified': True}

# 5. The inner signatures, over the same objects without "signature"
print(verify_object(rpr_body, rpr["signature"], principal_keys["public_key_b64"]))  # True
print(verify_object(passport_body, passport["signature"], agent_keys["public_key_b64"]))  # True
```

## CLI

The SDK includes a CLI built with Typer. Available as `dcp` after installation.

```bash
# Version
dcp version

# Generate Ed25519 keypair
dcp keygen [out_dir]

# Validate an object against a DCP schema
dcp validate <schema_name> <json_path>

# Validate a complete Citizenship Bundle
dcp validate-bundle <bundle_path>

# Verify a Signed Bundle
dcp verify <signed_path> [public_key_path]

# Compute bundle hash (SHA-256)
dcp bundle-hash <bundle_path>

# Compute Merkle root of audit entries
dcp merkle-root <bundle_path>

# Compute intent_hash
dcp intent-hash-cmd <intent_path>
```

## API Reference

### Crypto

| Function | Signature | Description |
|----------|-----------|-------------|
| `generate_keypair()` | `() -> dict[str, str]` | Returns `{"public_key_b64": ..., "secret_key_b64": ...}` |
| `sign_object(obj, secret_key_b64)` | `(Any, str) -> str` | Signs, returns base64 |
| `verify_object(obj, signature_b64, public_key_b64)` | `(Any, str, str) -> bool` | Verifies signature |
| `canonicalize(obj)` | `(Any) -> str` | Deterministic JSON |
| `public_key_from_secret(secret_key_b64)` | `(str) -> str` | Derives public key |

### Merkle & Hashing

| Function | Signature | Description |
|----------|-----------|-------------|
| `hash_object(obj)` | `(Any) -> str` | SHA-256 of canonicalized JSON |
| `merkle_root_from_hex_leaves(leaves)` | `(list[str]) -> str \| None` | Merkle root |
| `merkle_root_for_audit_entries(entries)` | `(list[Any]) -> str \| None` | Merkle root of audit entries |
| `intent_hash(intent)` | `(Any) -> str` | Intent hash |
| `prev_hash_for_entry(prev_entry)` | `(Any) -> str` | Previous entry hash |

### Schema Validation

| Function | Signature | Description |
|----------|-----------|-------------|
| `validate_schema(schema_name, data)` | `(str, Any) -> dict` | Returns `{"valid": bool, "errors": [...]}` |
| `validate_bundle(bundle)` | `(dict) -> dict` | Validates a complete bundle |

### Bundle Builder

```python
# Fragment: rpr, passport, intent, policy and entry are the models built in the Quickstart.
bundle = (
    BundleBuilder()
    .responsible_principal_record(rpr)
    .agent_passport(passport)
    .intent(intent)
    .policy_decision(policy)
    .add_audit_entry(entry)       # Manual
    .create_audit_entry(...)      # Auto-computes hashes
    .build()                      # => CitizenshipBundle
)
```

### Bundle Signing

```python
# Signature (not runnable)
sign_bundle(
    bundle: CitizenshipBundle,
    secret_key_b64: str,
    signer_type: str = "human",
    signer_id: str | None = None,
) -> dict[str, Any]
```

### Bundle Verification

```python
# Signature (not runnable)
verify_signed_bundle(
    signed_bundle: dict[str, Any],
    public_key_b64: str | None = None,
) -> dict[str, Any]  # {"verified": bool, "errors": [...]}
```

Verifies: schema, Ed25519 signature, `bundle_hash`, `merkle_root`, `intent_hash` chain, `prev_hash` chain.

### V2 Bundles

`BundleBuilderV2`, `sign_bundle_v2` and `verify_signed_bundle_v2` (in `dcp_ai.v2`) port the TypeScript SDK's `builder-v2.ts`, `signer-v2.ts` and `verify-v2.ts`. Artifacts are `SignedPayload` dicts (`{"payload", "payload_hash", "composite_sig"}`); the bundle signature is a composite signature over the manifest.

**Schema validation (V2-2; from 2.10.2).** `verify_signed_bundle_v2` and the other V2 verification functions first validate the signed bundle envelope and the four payloads against `schemas/v2`, after the policy and clock checks and before the verifier checks the manifest, payload hashes, keys and signatures; `admit_signed_bundle_v2`, which verifies first, and the experimental candidate verifier go through the same gate, while `evaluate_admission_v2` takes an earlier result and does not run it. A bundle that fails returns `verified: false` with `schema: <JSON pointer> <keyword>[ <member>]` errors (at most 16, then `schema: further errors not listed`) and no cryptographic details. Unknown members of closed objects are rejected; in open objects, such as the intent `target`, the declared members keep their constraints and only additional members are not inspected. The manifest's `session_issued_at` and `session_expires_at` must be strings when present, not `null`. `date-time` follows the ajv-formats 3.0.1 check of the reference verifier, which is not strict RFC 3339. **Acceptance change:** schema-invalid bundles that verified before are now rejected. There is no schema-only API. See the [coverage map](../../docs/conformance/SECURITY_COVERAGE.md#schema-and-cryptographic-api-boundary).

```python
# Fragment, inside an async function: session_nonce, the signed artifacts (signed_rpr, signed_passport, signed_intent, signed_policy), audit_events, classical_key and pq_key come from your application.
from dcp_ai.providers import Ed25519Provider, MlDsa65Provider
from dcp_ai.v2 import AlgorithmRegistry, BundleBuilderV2, sign_bundle_v2, verify_signed_bundle_v2

registry = AlgorithmRegistry()
registry.register_signer(Ed25519Provider())
registry.register_signer(MlDsa65Provider())

bundle = (
    BundleBuilderV2(session_nonce)
    .responsible_principal_record(signed_rpr)
    .agent_passport(signed_passport)
    .intent(signed_intent)
    .policy_decision(signed_policy)
    .add_audit_entries(audit_events)
    .build()
)
signed = await sign_bundle_v2(bundle, registry, "human", "human-001", classical_key, pq_key)
result = await verify_signed_bundle_v2(signed, registry)  # DEFAULT_VERIFIER_POLICY
# {"verified": bool, "errors": [...], "warnings": [...], "details": {...}}
```

**Session expiry (2.13.0 and later).** Without `session_expires_at`, `sign_bundle_v2` and `sign_bundle_v2_classical_only` give a manifest that has no `session_expires_at` the signing time plus the default duration of the bundle's security tier, as the verifier computes it from the intent and the policy decision: 86400 s routine, 14400 s standard, 3600 s elevated, 900 s maximum (`session_issued_at` is the signing time). An expiry already in the manifest is kept; `session_expires_at="<RFC 3339>"` sets another; `session_expires_at=None` signs without one, as passing `None` did before, so a wrapper that passes on its own `None` default signs without one too. Under `strict-v1`, which allows at most 300 s, pass the expiry explicitly.

The verifier also checks each artifact's own composite signature (the RPR against the principal's `binding_keys`, the rest against the passport keys) and, in every policy mode, rejects a PQ signature that is present but invalid. The mode is the stricter of the policy mode and the security tier's mode (spec §14.3), and `details["resolved_tier"]` reports the tier.

### Receipts for MCP tool calls

**Not published yet: in the source on `main`.** `dcp_ai.mcp` adds a signed receipt to every tool call of an MCP server
made with the `mcp` package 2.x. They are the receipts of
[`@dcp-ai/anthropic-mcp`](../../integrations/anthropic-mcp/README.md): each package verifies those of the other. From a
checkout:

```bash
pip install -e "dcp-ai/sdks/python[mcp]"
```

```python
import asyncio

from mcp.server.mcpserver import MCPServer

from dcp_ai.mcp import DcpReceipts, create_receipt_identity

# New keys on every start. To keep the same ones, load yours and pass them with keys=...
identity = asyncio.run(create_receipt_identity("Example Operator", "ES"))
server = MCPServer("weather", extensions=[DcpReceipts(identity, short_receipts=True)])


@server.tool()
def get_weather(city: str) -> str:
    return f"Sunny in {city}"


if __name__ == "__main__":
    server.run()
```

The client asks for short receipts and checks each one:

```python
# Fragment, in a coroutine: client is a connected mcp.Client; trusted_keys, the keys of this server that you already trust
from dcp_ai.v2.receipt import receipt_from, receipt_request, verify_dcp_receipt

held = None  # the last receipt of this tool
arguments = {"city": "Madrid"}
result = await client.call_tool("get_weather", arguments, meta=receipt_request(held))
got = receipt_from(result, held)  # ValueError if it does not follow the one held
check = await verify_dcp_receipt(
    got.receipt, tool="get_weather", arguments=arguments, result=result, trusted_keys=trusted_keys
)
if check["verified"] and check["anchored"]:
    held = got  # the next call brings only what this receipt lacks
```

A client that does not ask gets the whole receipt in `_meta.dcp_receipt`, and so does every client of a server without
`short_receipts=True`. [Short receipts](../../integrations/anthropic-mcp/README.md#short-receipts)
says how much they save, which calls carry both signatures, why the cursor in `held` is private and what a restart of
the server costs.

`DcpReceipts` takes the options of `ReceiptIssuer`: `classify(tool, arguments)` says what a call does, and
`decide(intent)` approves, escalates or blocks it, with `applied_policy_hash` as the hash of your policy, which is required with your own
`decide`. A call that is not approved does not run, and its error result has a receipt too. `ReceiptIssuer` and the client's functions are in
`dcp_ai.v2.receipt`, which does not need the `mcp` package, for a server or a client made with something else.

Three limits come from the `mcp` package: a protocol error (`MCPError`) has no result, so it carries no receipt; the
client drops the fields of a result that it does not know, so the receipt of such a result does not match it; and an
extension does not see the server's list of tools, so a call to a tool that does not exist gets a receipt too, with the
name that the client sent and the outcome `failed`.

<a id="admission-trusted-principals-and-strict-v1-unreleased"></a>

### Admission: Trusted Principals and strict-v1

A verified bundle is signed by the keys it lists; it does not prove who the principal is. Admission accepts a bundle only when its principal signatures were made with keys of a principal your trust set lists, and optionally under the operator-fixed `strict-v1` profile (hybrid signatures, signed audience, a session of at most 300 s, a fresh revocation snapshot).

```python
# Fragment, inside an async function: trust_set comes from operator configuration, signed_bundle from the request, snapshot from your revocation source, registry as in V2 Bundles.
from dcp_ai.v2 import admit_signed_bundle_v2, create_principal_trust_store, resolve_strict_v1_profile

trust = create_principal_trust_store(trust_set)  # AdmissionConfigError on a bad trust set
profile = resolve_strict_v1_profile({"profile": "strict-v1", "verifier_id": "api.acme.example"})
result = await admit_signed_bundle_v2(signed_bundle, registry, profile=profile, trust=trust, revocation=snapshot)
# result["verified"], result["principal_trust"], result["profile_compliance"], result["admitted"],
# result["action_authorized"] (always False), result["errors"] [{"code", "message"}]
```

- `verify_signed_bundle_v2(bundle, registry, policy, now_ms=...)` takes an optional clock and reports `details["signer_keys"]`; without them it behaves as before.
- `evaluate_admission_v2` evaluates a verifier result you already have (no cryptography, no I/O) and trusts it; `revocation_subjects` lists what a revocation source must answer for, and `deny_list_revocation_source(url)` reads the reference revocation service's deny list; with `workers=DenyListWorkers(max_workers=...)` its download threads are counted and capped until they really end (opt-in; see the FastAPI README).
- FastAPI: `DCPVerifyMiddleware(app, require_bundle=True, trusted_principals=..., profile=..., revocation_source=...)`; see [`integrations/fastapi/README.md`](../../integrations/fastapi/README.md). Guide: [`docs/ADMISSION.md`](../../docs/ADMISSION.md). Spec and codes: [`spec/profiles/admission`](../../spec/profiles/admission/README.md).

<a id="delegation-chains-dcp-09-35-unreleased"></a>

### Delegation Chains (DCP-09 §3.5)

A root mandate is signed by the human (`create_delegation_mandate`); the agent holding it may issue a
sub-mandate to another agent (`create_sub_mandate`), signed with its own keys. `verify_mandate_chain` checks
the chain root first and offline: signatures back to the human, parent links and depth, `sub_delegation`,
nested validity windows, attenuation (actions, `data_classes` and `limits` only narrow), the security-tier
floor and revocation. It reads every time as an RFC 3339 instant in milliseconds, year 0000 and offsets that cross
year 0000 or 9999 included, and floors `now` to the millisecond. `now=None`, the default, is the current time. A naive `now` is read
as UTC, as before and unlike `verify_mandate_validity`, and any other `now` that is not a `datetime` gives
`verification time is not an instant` (from 2.10.2). A domain repeated in one mandate's `authority_scope`, the root
included, rejects the chain; domains are compared as exact strings, with no case folding, trimming or Unicode
normalization (from 2.10.2). `verify_mandate_validity(mandate, revoked_ids, now=...)` checks one mandate's `mandate_id`,
local revocation and validity window at an aware `now` (the current time by default; a naive `datetime` is refused).
It uses RFC 3339 instants in milliseconds, both limits included, and a missing, malformed or inverted window is
invalid. The revoked IDs must be a set (a `set`, a `frozenset` or a dict keys view); a list or a string is refused.
It returns a result instead of raising, checks no signature, scope or chain, and authorizes nothing. This
is in 2.10.2 and later.

```python
# Fragment, inside an async function: registry as in V2 Bundles; orchestrator_classical, orchestrator_pq, root_mandate, nonce and the key entries come from your delegation setup; intent and policy_decision are V2 payloads.
from dcp_ai.v2 import create_sub_mandate, verify_mandate_chain, compute_security_tier

sub = await create_sub_mandate(
    registry, orchestrator_classical, orchestrator_pq, root_mandate,
    mandate_id="mandate:sub-1", session_nonce=nonce, agent_id="agent:subagent",
    authority_scope=[{"domain": "email", "actions_permitted": ["read"], "data_classes": ["contact_info"]}],
    valid_from="2026-03-01T00:00:00Z", valid_until="2026-06-01T00:00:00Z", revocable=True,
)
result = await verify_mandate_chain(
    registry, [root_mandate, sub], set(),
    {"human_keys": human_key_entries, "agent_keys": {"agent:orchestrator": orchestrator_key_entries}},
)
# {"valid", "errors", "depth", "effective_tier"}; the tier floor can only raise an action's tier.
tier = compute_security_tier(intent, policy_decision, result["effective_tier"] if result["valid"] else None)
```

<a id="experimental-canonicalization-candidate-dcp-jcs-v2-opt-in-unreleased"></a>

### Experimental: Canonicalization Candidate `dcp-jcs-v2` (opt-in)

Not normative and not active: `dcp-jcs-v1` stays the only canonicalization profile, and no default, builder,
signer or verifier changes. The modules are not re-exported by `dcp_ai.v2`; they exist for callers who import
them, including in Python 2.10.0. A verified candidate bundle grants no trust or admission.
Design and contract: [`docs/proposals/canonicalization-candidate`](../../docs/proposals/canonicalization-candidate/README.md)
(§15 ingress, §16 router, §17 verifier, §18 producers).

| Module | API |
|---|---|
| `dcp_ai.v2.experimental_candidate_ingress` | `experimental_candidate_ingress(data)`: `CandidateIngressAccept(value, canonical, canonical_sha256)` or `CandidateIngressReject(reject_class, offset)` |
| `dcp_ai.v2.experimental_candidate_router` | `create_router(transport=..., accepted_profiles=..., historical=...)`; decoders `JSON_LOADS_BYTES` and `JSON_LOADS_STRICT_DECODE`, none a default |
| `dcp_ai.v2.experimental_candidate_verify` | `create_verifier(...)`, then `await verifier.verify(data, registry, policy=None, now_ms=None)`: the route, the verifier entered and its result |
| `dcp_ai.v2.experimental_candidate_produce` | `sign_payload(registry, context, input, keys)` and `sign_bundle(registry, parts, signer, options)`, which check and copy at the call and return an awaitable; `ExperimentalCandidateProduceError` for a rejection of the inputs' domain or form, raised before any signer is called |

```python
import asyncio

from dcp_ai.providers import Ed25519Provider, MlDsa65Provider
from dcp_ai.v2 import AlgorithmRegistry, DCP_CONTEXTS
from dcp_ai.v2.experimental_candidate_ingress import experimental_candidate_ingress
from dcp_ai.v2.experimental_candidate_produce import sign_payload

# The ingress decides on the original bytes: 1.0 is the integer 1, members are sorted.
print(experimental_candidate_ingress(b'{"b":1.0,"a":[]}').canonical)  # b'{"a":[],"b":1}'
refused = experimental_candidate_ingress(b'{"a":1,"a":2}')
print(refused.reject_class, refused.offset)  # DUPLICATE_KEY 7


async def main():
    registry = AlgorithmRegistry()
    keys = {}
    for name, provider in (("classical", Ed25519Provider()), ("pq", MlDsa65Provider())):
        registry.register_signer(provider)
        kp = await provider.generate_keypair()
        keys[name] = {"kid": kp["kid"], "alg": provider.alg, "secret_key_b64": kp["secret_key_b64"], "public_key_b64": kp["public_key_b64"]}
    artifact = await sign_payload(registry, DCP_CONTEXTS["Intent"], {"bytes": b'{"intent_id":"intent:1","risk":1.0}'}, keys)
    print(artifact.signed_payload["payload_hash"])  # sha256:... of {"intent_id":"intent:1","risk":1}


asyncio.run(main())
```

### Pydantic Models

All DCP v1 artifacts are available as Pydantic v2 models with automatic validation:

`ResponsiblePrincipalRecord`, `AgentPassport`, `Intent`, `IntentTarget`, `PolicyDecision`, `AuditEntry`, `AuditEvidence`, `CitizenshipBundle`, `SignedBundle`, `BundleSignature`, `SignerInfo`, `RevocationRecord`, `HumanConfirmation`

**V2 models** (`dcp_ai.v2.models`), with the fields of the V2 schemas. Enumerated values (lifecycle states,
termination modes, dispute status and the like) are `Literal` fields of these models, not separate classes:

- Core V2: `ResponsiblePrincipalRecordV2`, `BlindedResponsiblePrincipalRecordV2`, `AgentPassportV2`, `KeyEntryV2`, `IntentV2`, `PolicyDecisionV2`, `AuditEventV2`, `PQCheckpoint`, `BundleManifest`, `VerifierPolicy`, `DcpCapabilities`
- DCP-05 — Lifecycle: `CommissioningCertificate`, `VitalityMetrics`, `VitalityReport`, `DecommissioningRecord`
- DCP-06 — Succession: `DigitalTestament`, `SuccessorPreference`, `SuccessionRecord`, `MemoryTransferManifest`, `MemoryTransferEntry`, `DualHashRef`
- DCP-07 — Disputes: `DisputeRecord`, `ArbitrationResolution`, `JurisprudenceBundle`, `ObjectionRecord`
- DCP-08 — Rights: `RightsDeclaration`, `RightEntry`, `ObligationRecord`, `RightsViolationReport`
- DCP-09 — Delegation: `DelegationMandate`, `SubMandate`, `SubDelegationPolicy`, `AuthorityScopeEntry`, `AdvisoryDeclaration`, `PrincipalMirror`, `InteractionRecord`, `AwarenessThreshold`, `ThresholdRule`

```python
# Example: DCP-05 commissioning, signed with a composite (Ed25519 + ML-DSA-65) signature
import asyncio

from dcp_ai.providers import Ed25519Provider, MlDsa65Provider
from dcp_ai.v2 import (
    AlgorithmRegistry, CompositeKeyInfo, create_commissioning_certificate, generate_session_nonce,
    validate_state_transition,
)
from dcp_ai.v2.models import CommissioningCertificate


async def main():
    registry = AlgorithmRegistry()
    keys = []
    for provider in (Ed25519Provider(), MlDsa65Provider()):
        registry.register_signer(provider)
        kp = await provider.generate_keypair()
        keys.append(CompositeKeyInfo(kp["kid"], provider.alg, kp["secret_key_b64"], kp["public_key_b64"]))

    cert = await create_commissioning_certificate(
        registry, *keys,
        agent_id="agent:example-001", session_nonce=generate_session_nonce(), human_id="human:example-001",
        commissioning_authority="human:example-001", purpose="Customer support triage",
        initial_capabilities=["browse", "api_call"], risk_tier="low",
        principal_binding_reference="human:example-001",
    )
    CommissioningCertificate(**cert)  # validates the fields
    print(validate_state_transition("commissioned", "active"))  # True


asyncio.run(main())
```

### Domain Separation (V2)

**V2 Domain Separation Contexts:** `Bundle`, `Intent`, `Passport`, `Revocation`, `Governance`, `Lifecycle`, `Succession`, `Dispute`, `Rights`, `Delegation`, `Awareness`

## Development

```bash
# Install in development mode
pip install -e ".[dev]"

# Run tests
pytest -v

# Async tests
pytest -v --asyncio-mode=auto
```

### Dependencies

- `pynacl` — Ed25519 cryptography
- `jsonschema` — JSON Schema validation
- `pydantic` v2 — Data models
- `typer` — CLI framework
- `pqcrypto` ≥ 1.0 — ML-DSA-65, SLH-DSA-192f, ML-KEM-768 (FIPS 204/205/203)
- `cryptography` — AES-256-GCM for DCP-04 A2A sessions

## License

Apache-2.0
