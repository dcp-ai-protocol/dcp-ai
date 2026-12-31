<sub>**English** · [中文](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/i18n/zh-CN/sdks/typescript/README.md) · [Español](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/i18n/es/sdks/typescript/README.md) · [日本語](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/i18n/ja/sdks/typescript/README.md) · [Português](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/i18n/pt-BR/sdks/typescript/README.md)</sub>

# @dcp-ai/sdk — TypeScript SDK for DCP-AI v2.0

Official TypeScript SDK for the Digital Citizenship Protocol (DCP-AI). Create, sign, and verify Citizenship Bundles with post-quantum hybrid cryptography (Ed25519 + ML-DSA-65), composite signatures, adaptive security tiers, agent-to-agent (A2A) communication, built-in observability, and production hardening.

## Installation

**Published on npm (26/10/2026).** `@dcp-ai/sdk` 2.2.0 was published as `latest` on that date. It included the verifier fixes described in [SECURITY.md](../../SECURITY.md), principal trust and `strict-v1`, delegation chains, the A2A receive window and the experimental `dcp-jcs-v2` APIs. The candidate remained opt-in and non-normative, with `dcp-jcs-v1` as the default. The examples below use APIs available since 2.2.0.

**`@dcp-ai/sdk` 2.2.1.** This version also verifies the secondary SHA3-256 fields of [VERIFICATION.md V2-11](../../spec/VERIFICATION.md#step-v2-11-verify-dual-hash-audit-chain-if-present) when they are present: `audit_merkle_root_secondary`, each `prev_hash_secondary` and each `intent_hash_secondary`. Absent fields are not required, so a verified bundle may lack a complete secondary chain; a present field that is `null`, not a string or inconsistent is rejected. APIs, result fields, `dcp-jcs-v1` and `hash_alg` handling are unchanged. 2.2.0 does not check these fields.

**`@dcp-ai/sdk` 2.3.0.** Published on npm on 05/11/2026. Compared with 2.2.1:

- **V2-2 schema validation.** `verifySignedBundleV2`, the combined admission API and the experimental candidate verifier validate the signed bundle envelope and the four payloads against `schemas/v2` before any hash, key or signature check. Schema-invalid bundles they accepted, such as unknown members in closed objects or `null` session times in the manifest, now return `verified: false` with `schema: <pointer> <keyword>` diagnostics (see Schema validation below).
- **Mandates.** `verifyMandateValidity` applies one contract (a non-empty `mandate_id`, exact revocation, RFC 3339 instants compared in milliseconds, `valid_from` not after `valid_until`, both limits included) and takes an optional `now`; a missing or malformed date, accepted before, is invalid. `verifyMandateChain` reads every time the same way and rejects a root mandate that repeats a domain.
- **`VerificationCache`.** New opt-in `context` and `agentIds` options (`VerificationCacheSetOptions`, `VerificationCacheLookupOptions`). Invalid options throw instead of disabling expiry or the bound, `set` and `get` copy results, an entry expires at exactly its TTL on the monotonic clock, and `invalidateByAgent` now removes entries.

The wire format, the signatures, the profiles, `dcp-jcs-v1` and the experimental opt-in `dcp-jcs-v2` APIs are unchanged. See the [changelog](../../CHANGELOG.md#unreleased). The README inside the 2.3.0 tarball is the one prepared before its publication and reads "prepared, not published"; published tarballs cannot change.

**`@dcp-ai/sdk` 2.4.0.** Published on npm on 09/11/2026. Compared with 2.3.0:

- **Added (opt-in).** `admitDelegatedBundleV2`, `admitSignedBundleV2FromBytes`, `createMandateAcknowledgment` and `evaluateDelegationActivationV2`; no default calls them (see [ADMISSION.md](../../docs/ADMISSION.md#delegation-bytes-and-acknowledgments-opt-in)).
- **Acceptance change: Ed25519 P-ED-1.** V1 object verification and the default V2 Ed25519 provider also reject a public key or R that is not a canonical encoding or is of order dividing 8. Keep failing evidence as it is; sign again with the same key when it meets P-ED-1, rotate a non-canonical public key and replace a key of small order.

The wire format, the signatures, the profiles, `dcp-jcs-v1` and the experimental opt-in `dcp-jcs-v2` APIs are unchanged.

**`@dcp-ai/sdk` 2.5.0.** Published on npm on 30/11/2026. Compared with 2.4.0:

- **Added (opt-in): multi-party authorization under the `mpa-v1` profile.** `evaluateMultiPartyAuthorization`, `createMultiPartyPolicyStore`, `createMultiPartyRequest`, `createPartyAuthorization`, `buildMultiPartyAuthorization` and `checkMultiPartyAuthorizationStructure`; no default calls them (see [Multi-party authorization](#multi-party-authorization-the-mpa-v1-profile)). Earlier versions export only the types of the record.
- **Fixed: `canonicalizeV2` writes a hole in an array as `null`.** In 2.4.0 and earlier, a hole (`[1, , 3]`, `new Array(3)`, an element removed with `delete`) was written as nothing between the commas, which is not JSON, and `[,]` as `[]`. No verification result changes for a value read from JSON. A hash that an earlier version computed over a value with a hole no longer matches that value in memory; it never matched its JSON.
- **Fix and acceptance change: key rotation records.** `verifyKeyRotation` takes each key only when it is canonical base64 and its signed kid is derived from it, and the record's `new_key` only when it is the key verified. In 2.4.0 and earlier, a record whose `new_key` had been replaced by another key, with a proof of possession signed by that key, verified. A record whose kids are not derived from its keys, or whose `new_key` is missing or is not the key verified, is no longer valid; records built by `createKeyRotation` with the keys' derived kids are not affected.

The wire format, the signatures, the existing profiles, `dcp-jcs-v1` and the experimental opt-in `dcp-jcs-v2` APIs are unchanged.

**`@dcp-ai/sdk` 2.6.0.** Published on npm on 31/12/2026 ([published versions](../../docs/README.md#published-versions)). Compared with 2.5.0:

- **Behaviour change: a session expires by default.** Without a `session_expires_at` in the manifest, `signBundleV2` and `signBundleV2ClassicalOnly` now write the signing time plus the default duration of the bundle's security tier: 24 hours for `routine`, 4 hours for `standard`, 1 hour for `elevated` and 15 minutes for `maximum`. A verifier rejects the bundle after that; before, it had no end. To sign evidence that is verified later, such as a receipt, ask for no expiry: `sessionExpiresAt: null`. Bundles already issued verify as before.
- **Acceptance change: integers past ±(2^53 − 1).** `canonicalizeV2` and the verifiers reject them, as they reject a fraction ([Erratum 1](../../spec/CANONICALIZATION_PROFILE.md#8-errata) of `dcp-jcs-v1`). Each language read such an integer in its own way, so a signature made with one SDK could fail in another. An artifact signed earlier with such an integer no longer verifies; carry larger integers as decimal strings. No other canonical byte changes.
- **Acceptance change: mandate chains.** `verifyMandateChain` rejects a chain in which a mandate, its `sub_delegation` or an `authority_scope` entry has a member that the schema does not define. Before, such a member was ignored, so a limit written under another name bound nobody. Chains that follow the schema are not affected.
- **Behaviour change: audience binding needs `verifier_id`.** With `require_audience_binding` and no `verifier_id`, a verifier policy accepted a bundle bound to any verifier. Now `verifySignedBundleV2` throws a `TypeError`.
- **Acceptance change: emergency revocation secrets.** `verifyEmergencyRevocationSecret` takes only the 64 lowercase hexadecimal characters that the generator writes; before, it took other spellings of the same secret too.
- **`shamirReconstruct` checks its shares.** It throws for a repeated index or one outside 1 to 255, for an empty share and for data that is not a `Uint8Array`, and, with the new second argument `threshold`, for fewer shares than that.
- **Fixed: `PQCheckpointManager`** covers each audit event with one checkpoint. Before, an event recorded while a checkpoint was being signed was left without one.

The wire format, the signatures, the existing profiles and the experimental opt-in `dcp-jcs-v2` APIs are unchanged.

```bash
npm install @dcp-ai/sdk@^2.6.0
```

See the [npm release inventory](../../docs/NPM_RELEASES.md) for all package versions.

For development against a source checkout, build and install the local package instead:

```bash
git clone https://github.com/dcp-ai-protocol/dcp-ai.git
cd dcp-ai/sdks/typescript && npm install && npm run build
cd /path/to/your-project && npm install /path/to/dcp-ai/sdks/typescript
```

## Quick Start (V1)

A V1 bundle signed with Ed25519. The RPR is signed with the principal's key and the passport with the agent's,
each over the canonical JSON of the object without its `signature` field; `createAuditEntry` computes
`intent_hash` and the `prev_hash` chain. `verifySignedBundle` checks the bundle signature, its hashes and the
chain, not these inner signatures: check those yourself, as below.

```typescript
import { BundleBuilder, generateKeypair, signBundle, signObject, verifyObject, verifySignedBundle } from '@dcp-ai/sdk';
import type { AgentPassport, ResponsiblePrincipalRecord } from '@dcp-ai/sdk';

const now = new Date().toISOString();
const principalKeys = generateKeypair();
const agentKeys = generateKeypair();

// Each artifact is signed over the object without its `signature` field.
const rprBody: Omit<ResponsiblePrincipalRecord, 'signature'> = {
  dcp_version: '1.0', human_id: 'human:example-001', legal_name: 'Example Principal',
  entity_type: 'natural_person', jurisdiction: 'ES', liability_mode: 'owner_responsible',
  override_rights: true, issued_at: now, expires_at: null, contact: null,
};
const rpr: ResponsiblePrincipalRecord = { ...rprBody, signature: signObject(rprBody, principalKeys.secretKeyB64) };

const passportBody: Omit<AgentPassport, 'signature'> = {
  dcp_version: '1.0', agent_id: 'agent:example-001', public_key: agentKeys.publicKeyB64,
  principal_binding_reference: rpr.human_id, capabilities: ['browse', 'api_call'],
  risk_tier: 'low', created_at: now, status: 'active',
};
const passport: AgentPassport = { ...passportBody, signature: signObject(passportBody, agentKeys.secretKeyB64) };

const bundle = new BundleBuilder()
  .responsiblePrincipalRecord(rpr)
  .agentPassport(passport)
  .intent({
    dcp_version: '1.0', intent_id: 'intent:example-001', agent_id: passport.agent_id, human_id: rpr.human_id,
    timestamp: now, action_type: 'api_call', target: { channel: 'api', domain: 'api.example.com' },
    data_classes: ['none'], estimated_impact: 'low', requires_consent: false,
  })
  .policyDecision({
    dcp_version: '1.0', intent_id: 'intent:example-001', decision: 'approve', risk_score: 0.05,
    reasons: ['low-impact call'], required_confirmation: null,
  })
  .createAuditEntry({
    dcp_version: '1.0', audit_id: 'audit:example-001', timestamp: now, agent_id: passport.agent_id,
    human_id: rpr.human_id, intent_id: 'intent:example-001', policy_decision: 'approved',
    outcome: 'call_completed', evidence: { tool: 'http', result_ref: null },
  })
  .build();

const signed = signBundle(bundle, { secretKeyB64: principalKeys.secretKeyB64, signerType: 'human', signerId: rpr.human_id });
console.log(verifySignedBundle(signed, principalKeys.publicKeyB64)); // { verified: true }

// The inner signatures, over the same objects without `signature`
console.log(verifyObject(rprBody, rpr.signature, principalKeys.publicKeyB64)); // true
console.log(verifyObject(passportBody, passport.signature, agentKeys.publicKeyB64)); // true
```

## Quick Start (V2)

A V2 bundle with hybrid signatures (Ed25519 + ML-DSA-65): every artifact is a `SignedPayload`
(`{ payload, payload_hash, composite_sig }`) signed under its domain-separation context, the principal signs
the RPR and the manifest, the agent signs the passport, intent and policy decision.

```typescript
import {
  AlgorithmRegistry, BundleBuilderV2, DCP_CONTEXTS, Ed25519Provider, MlDsa65Provider, compositeSign,
  generateSessionNonce, preparePayload, sha256Hex, canonicalizeV2, signBundleV2, verifySignedBundleV2,
} from '@dcp-ai/sdk';
import type {
  AgentPassportV2, AuditEventV2, CompositeKeyPair, DcpContext, IntentV2, KeyEntry, PolicyDecisionV2,
  ResponsiblePrincipalRecordV2, SignedPayload,
} from '@dcp-ai/sdk';

const registry = new AlgorithmRegistry();
const ed25519 = new Ed25519Provider();
const mlDsa65 = new MlDsa65Provider();
registry.registerSigner(ed25519);
registry.registerSigner(mlDsa65);

async function hybridKeys(): Promise<CompositeKeyPair> {
  const c = await ed25519.generateKeypair();
  const p = await mlDsa65.generateKeypair();
  return {
    classical: { kid: c.kid, alg: 'ed25519', secretKeyB64: c.secretKeyB64, publicKeyB64: c.publicKeyB64 },
    pq: { kid: p.kid, alg: 'ml-dsa-65', secretKeyB64: p.secretKeyB64, publicKeyB64: p.publicKeyB64 },
  };
}
const keyEntries = (keys: CompositeKeyPair): KeyEntry[] => [keys.classical, keys.pq].map((k) => ({
  kid: k.kid, alg: k.alg, public_key_b64: k.publicKeyB64, created_at: '2026-01-01T00:00:00Z', expires_at: null, status: 'active',
}));
const sha256Of = (value: unknown) => `sha256:${sha256Hex(new TextEncoder().encode(canonicalizeV2(value)))}`;
async function signed<T>(payload: T, context: DcpContext, keys: CompositeKeyPair): Promise<SignedPayload<T>> {
  const { canonicalBytes, payloadHash } = preparePayload(payload);
  return { payload, payload_hash: payloadHash, composite_sig: await compositeSign(registry, context, canonicalBytes, keys) };
}

const principal = await hybridKeys();
const agent = await hybridKeys();
const nonce = generateSessionNonce();
const now = new Date().toISOString();

const rpr: ResponsiblePrincipalRecordV2 = {
  dcp_version: '2.0', human_id: 'human:example-001', session_nonce: nonce, legal_name: 'Example Principal',
  entity_type: 'natural_person', jurisdiction: 'ES', liability_mode: 'owner_responsible', override_rights: true,
  issued_at: now, expires_at: null, contact: null, binding_keys: keyEntries(principal),
};
const passport: AgentPassportV2 = {
  dcp_version: '2.0', agent_id: 'agent:example-001', session_nonce: nonce, keys: keyEntries(agent),
  principal_binding_reference: rpr.human_id, capabilities: ['browse', 'api_call'], risk_tier: 'low',
  created_at: now, status: 'active',
};
const intent: IntentV2 = {
  dcp_version: '2.0', intent_id: 'intent:example-001', session_nonce: nonce, agent_id: passport.agent_id,
  human_id: rpr.human_id, timestamp: now, action_type: 'api_call', target: { channel: 'api', domain: 'api.example.com' },
  data_classes: ['none'], estimated_impact: 'low', requires_consent: false,
};
const policy: PolicyDecisionV2 = {
  dcp_version: '2.0', intent_id: intent.intent_id, session_nonce: nonce, decision: 'approve', risk_score: 50,
  reasons: ['low-impact call'], required_confirmation: null, applied_policy_hash: sha256Of({ policy: 'default' }), timestamp: now,
};
const audit: AuditEventV2 = {
  dcp_version: '2.0', audit_id: 'audit:example-001', session_nonce: nonce, prev_hash: 'GENESIS', hash_alg: 'sha256',
  timestamp: now, agent_id: passport.agent_id, human_id: rpr.human_id, intent_id: intent.intent_id,
  intent_hash: sha256Of(intent), policy_decision: 'approved', outcome: 'call_completed',
  evidence: { tool: 'http', result_ref: null, evidence_hash: null }, pq_checkpoint_ref: null,
};

const bundle = new BundleBuilderV2(nonce)
  .responsiblePrincipalRecord(await signed(rpr, DCP_CONTEXTS.ResponsiblePrincipal, principal))
  .agentPassport(await signed(passport, DCP_CONTEXTS.AgentPassport, agent))
  .intent(await signed(intent, DCP_CONTEXTS.Intent, agent))
  .policyDecision(await signed(policy, DCP_CONTEXTS.PolicyDecision, agent))
  .addAuditEntry(audit)
  .build();

const signedBundle = await signBundleV2(bundle, { registry, signerType: 'human', signerId: rpr.human_id, keys: principal });
const result = await verifySignedBundleV2(signedBundle, registry);
console.log(result.verified, result.errors); // true []
```

**Session expiry (2.6.0 and later).** Without `sessionExpiresAt`, `signBundleV2` and `signBundleV2ClassicalOnly` give a manifest that has no `session_expires_at` the signing time plus the default duration of the bundle's security tier, as the verifier computes it from the intent and the policy decision: 86400 s routine, 14400 s standard, 3600 s elevated, 900 s maximum (`session_issued_at` is the signing time). An expiry already in the manifest is kept; `sessionExpiresAt: '<RFC 3339>'` sets another; `sessionExpiresAt: null` signs without one. Under `strict-v1`, which allows at most 300 s, pass the expiry explicitly.

## API Reference

### Core Crypto (V1)

| Function | Description |
|----------|-------------|
| `generateKeypair()` | Generates an Ed25519 key pair (`publicKeyB64`, `secretKeyB64`) |
| `signObject(obj, secretKeyB64)` | Signs an object, returns base64 signature |
| `verifyObject(obj, signatureB64, publicKeyB64)` | Verifies a signature against a public key |
| `canonicalize(obj)` | Deterministic (canonical) JSON serialization |
| `publicKeyFromSecret(secretKeyB64)` | Derives the public key from a secret key |

### Crypto Providers (V2)

| Export | Description |
|--------|-------------|
| `Ed25519Provider` | Classical Ed25519 signing provider |
| `MlDsa65Provider` | Post-quantum ML-DSA-65 signing provider |
| `SlhDsa192fProvider` | Post-quantum SLH-DSA-192f signing provider |
| `AlgorithmRegistry` | Registry managing available crypto algorithm providers |
| `getDefaultRegistry()` | Returns the singleton algorithm registry |
| `registerDefaultProviders()` | Registers Ed25519, ML-DSA-65, and SLH-DSA-192f providers |
| `deriveKid(alg, publicKeyBytes)` | Derives a key identifier from a public key |

### Composite Signatures (V2)

| Function | Description |
|----------|-------------|
| `compositeSign(registry, context, canonicalPayloadBytes, keys)` | Creates a composite signature with classical + PQ algorithms |
| `compositeVerify(registry, context, canonicalPayloadBytes, compositeSig, classicalPubkeyB64, pqPubkeyB64?, strategy?)` | Verifies a composite signature |
| `classicalOnlySign(registry, context, canonicalPayloadBytes, key)` | Signs with classical algorithm only (fallback mode) |

### Security Tiers (V2)

| Function | Description |
|----------|-------------|
| `computeSecurityTier(intent, policyDecision?, mandateChainTier?)` | Computes a `SecurityTier` (routine, standard, elevated, maximum) from an intent and the policy decision's `risk_score` (spec §14.2); a verified delegation chain's `effective_tier` can only raise it; unknown values fail closed to `elevated` |
| `maxTier(a, b)` | Returns the higher of two security tiers |
| `tierToVerificationMode(tier)` | Maps a tier to the required verification mode |
| `tierToCheckpointInterval(tier)` | Maps a tier to the PQ checkpoint interval |

### Bundle Building

| Export | Version | Description |
|--------|---------|-------------|
| `BundleBuilder` | V1 | Fluent builder for V1 Citizenship Bundles |
| `BundleBuilderV2` | V2 | Fluent builder for V2 bundles with security tiers and dual hashing |
| `signBundle(bundle, options)` | V1 | Signs a V1 bundle with Ed25519 |
| `signBundleV2(bundle, options)` | V2 | Signs a V2 bundle with composite signatures; by default the session expires after the security tier's default duration (`sessionExpiresAt: null` for none) |
| `signBundleV2ClassicalOnly(bundle, options)` | V2 | Signs a V2 bundle with classical-only signatures; the same default expiry and `sessionExpiresAt` option |
| `verifySignedBundle(signedBundle, publicKeyB64)` | V1 | Verifies a V1 signed bundle |
| `verifySignedBundleV2(signedBundle, registry, policy?)` | V2 | Verifies a V2 signed bundle (composite or classical) against the stricter of the policy mode and the security tier's mode; reports `resolved_tier` |

**Schema validation (V2-2; from 2.3.0).** `verifySignedBundleV2` and the other V2 verification functions first validate the signed bundle envelope and the four payloads against `schemas/v2`, after the policy and clock checks and before the verifier checks the manifest, payload hashes, keys and signatures; `admitSignedBundleV2`, which verifies first, and the experimental candidate verifier go through the same gate, while `evaluateAdmissionV2` takes an earlier result and does not run it. A bundle that fails returns `verified: false` with `schema: <JSON pointer> <keyword>[ <member>]` errors (at most 16, then `schema: further errors not listed`) and no cryptographic details. Unknown members of closed objects are rejected; in open objects, such as the intent `target`, the declared members keep their constraints and only additional members are not inspected. The manifest's `session_issued_at` and `session_expires_at` must be strings when present, not `null`. `date-time` follows the ajv-formats 3.0.1 check of the reference verifier, which is not strict RFC 3339. A member whose value is `undefined` counts as absent, as in canonicalization. **Acceptance change:** schema-invalid bundles that verified before are now rejected. There is no schema-only API. See the [coverage map](../../docs/conformance/SECURITY_COVERAGE.md#schema-and-cryptographic-api-boundary).

### Bundle Optimization (V2)

| Export | Description |
|--------|-------------|
| `suggestPresentationMode(tier, opts)` | Recommends a presentation mode from the security tier and whether this is a first contact or an existing trust relationship |
| `presentFull(bundle)` | Full bundle presentation (no omissions) |
| `presentCompact(bundle, pqCheckpointRef)` | Compact presentation: drops the PQ signature and references the nearest PQ checkpoint instead |
| `presentReference(bundle, verificationEndpoint)` | Reference-only presentation: bundle hash, session nonce and an endpoint to verify or fetch the full bundle |
| `presentIncremental(baseBundle, updatedBundle, baseAuditCount)` | Incremental presentation against a verified base bundle: new audit entries, PQ checkpoints, updated manifest and signature |
| `VerificationCache` | Caches verification results by bundle hash. A hit does not recheck trust, revocation or the session, and nothing is invalidated automatically, so verify again for admission. From 2.3.0, an opt-in `context` chosen by the caller separates tenants or policies, `get` returns a copy, and `invalidateByAgent` removes the agent's entries and every entry stored without `agentIds`; in published 2.2.1 the key is the hash only and `invalidateByAgent` removes nothing, so use `invalidateByKid` or `clear()` ([details](../../docs/API_REFERENCE.md#verificationcache)) |

### PQ Checkpoints (V2)

| Export | Description |
|--------|-------------|
| `PQCheckpointManager` | Manages periodic post-quantum checkpoint creation |
| `createPQCheckpoint(registry, events, sessionNonce, keys)` | Creates a PQ-signed checkpoint over audit entries |
| `auditEventsMerkleRoot(events)` | Computes a Merkle root from audit entries |

### Dual Hash (V2)

| Function | Description |
|----------|-------------|
| `sha256Hex(data)` | SHA-256 hash (hex string) |
| `sha3_256Hex(data)` | SHA3-256 hash (hex string) |
| `dualHash(data)` | Returns `{ sha256, sha3_256 }` for quantum-resistant dual hashing |
| `dualMerkleRoot(leaves)` | Computes a Merkle root using dual-hash leaves |

### A2A Protocol (DCP-04)

These functions build the `A2A_HELLO` and `A2A_WELCOME` messages and encrypt the messages of a session. They do not authenticate the counterparty, and verifying its bundle does not either: [DCP-04 §3](../../spec/DCP-04.md#3-handshake-protocol) is under revision.

| Function | Description |
|----------|-------------|
| `createAgentDirectory(organization, agents)` | Creates an in-memory agent directory |
| `findAgentByCapability(directory, requiredCapabilities)` | Finds agents by capability in a directory |
| `findAgentById(directory, agentId)` | Finds an agent by ID |
| `createHello(initiatorBundle, kemPublicKeyB64, requestedCapabilities, securityTier)` | Creates an A2A Hello handshake message |
| `createWelcome(responderBundle, kemPublicKeyB64, kemCiphertextB64, resolvedTier)` | Creates an A2A Welcome response message |
| `deriveSessionId(agentIdA, agentIdB, nonceA, nonceB, sessionKey)` | Derives a session ID from handshake nonces |
| `createCloseMessage(sessionId, reason, finalSequence, auditSummaryHash)` | Creates a session close message |
| `createSession(sessionId, sessionKey, localAgentId, remoteAgentId, securityTier, rekeyingInterval?)` | Creates an encrypted A2A session |
| `encryptMessage(session, payload)` | Encrypts a message within an A2A session |
| `decryptMessage(session, message)` | Decrypts a message within an A2A session; each sequence is accepted once within the 1000-message window (DCP-04 §8.4) |
| `needsRekeying(session)` | Checks if a session needs key rotation |
| `generateResumeProof(session, lastSeenSequence)` | Generates a proof for session resumption |
| `verifyResumeProof(session, lastSeenSequence, proof)` | Verifies a session resumption proof |

**Handshake revision 2 (`dcp-a2a/r2`).** `createR2Initiator` and `createR2Responder` run the whole handshake of a
[proposed revision](../../docs/proposals/a2a-handshake-r2/README.md). They authenticate both agents and give each
side an `R2Session` with its own record layer. The proposal is not normative, and DCP-04 §3 stays under revision. This
is source on `main`, not in a published version. It does not interoperate with the functions above. See the
[API reference](../../docs/API_REFERENCE.md#a2a-handshake-r2).

### Observability

| Export | Description |
|--------|-------------|
| `dcpTelemetry` | Singleton telemetry instance |
| `dcpTelemetry.init(config)` | Initializes telemetry with service name and exporter |
| `dcpTelemetry.startSpan(name)` | Starts a named trace span |
| `dcpTelemetry.endSpan(span)` | Ends a trace span |
| `dcpTelemetry.recordSignLatency(ms)` | Records signing latency metric |
| `dcpTelemetry.getMetricsSummary()` | Returns aggregated metrics summary |

### Production Hardening

| Export | Description |
|--------|-------------|
| `DcpErrorCode` | Enum of structured error codes |
| `DcpProtocolError` | Typed error class for protocol-level failures |
| `createDcpError(code, details?)` | Factory for creating structured DCP errors |
| `isDcpError(error)` | Type guard for `DcpProtocolError` |
| `RateLimiter` | Fixed-window rate limiter |
| `AdaptiveRateLimiter` | Rate limiter that adjusts based on load |
| `CircuitBreaker` | Circuit breaker for external calls |
| `withRetry(fn, config?)` | Retries an async function with backoff |

### Other V2

| Export | Description |
|--------|-------------|
| `generateSessionNonce()` | Generates a cryptographic session nonce |
| `domainSeparatedMessage(context, canonicalPayloadBytes)` | Prefixes a message with a domain separator |
| `generateEmergencyRevocationToken()` | Generates a revocation secret and its `sha256:` token commitment |
| `buildEmergencyRevocation({ agentId, humanId, revocationSecret })` | Builds an emergency revocation request from the revocation secret |
| `shamirSplit(secret, threshold, totalShares)` | Splits a secret into `totalShares` shares; any `threshold` of them reconstruct it |
| `shamirReconstruct(shares, threshold?)` | Reconstructs a secret from at least `threshold` shares (2 by default), with distinct indices from 1 to 255 |
| `generatePiiSalt()` | Generates a `pii_salt` (32 random bytes as hex). Set it on the RPR before signing and keep it private: `blindRpr` omits it from the blinded record, but the full RPR retains it |
| `blindRpr(rpr)` | Replaces an RPR's PII (`legal_name`, `contact`) with a salted hash commitment; throws if `rpr.pii_salt` is missing or malformed |
| `verifyBlindedRpr(fullRpr, blindedRpr)` | Checks that a blinded RPR matches the full record; `warnings` flags a legacy unsalted commitment |
| `isBlindedRpr(rpr)` | Type guard for `BlindedResponsiblePrincipalRecordV2` |
| `computePiiHash(rpr)` | Computes the hash commitment over an RPR's PII fields and `pii_salt` (without `pii_salt`: the deprecated unsalted value) |
| `CborEncoder` | CBOR encoder class |
| `CborDecoder` | CBOR decoder class |
| `cborEncode(value)` | Encodes a value to CBOR bytes |
| `cborDecode(data)` | Decodes CBOR bytes to a value |

<a id="admission-trusted-principals-and-strict-v1-unreleased"></a>

### Admission: Trusted Principals and strict-v1

A verified bundle is signed by the keys it lists; it does not prove who the principal is. Admission accepts a bundle only when its principal signatures were made with keys of a principal your trust set lists, and optionally under the operator-fixed `strict-v1` profile (hybrid signatures, signed audience, a session of at most 300 s, a fresh revocation snapshot).

```typescript
// Fragment, not a complete program: trustSetJson and the strict-v1 settings come from operator configuration, signedBundle from the request, snapshot from your revocation source, registry as in the V2 Quick Start.
import { admitSignedBundleV2, createPrincipalTrustStore, resolveStrictV1Profile } from '@dcp-ai/sdk';

const trust = createPrincipalTrustStore(trustSetJson); // AdmissionConfigError on a bad trust set
const profile = resolveStrictV1Profile({ profile: 'strict-v1', verifier_id: 'api.acme.example' });
const result = await admitSignedBundleV2(signedBundle, registry, { profile, trust, revocation: snapshot });
// result.verified, result.principal_trust, result.profile_compliance, result.admitted,
// result.action_authorized (always false), result.errors [{ code, message }]
```

- `verifySignedBundleV2(bundle, registry, policy, { now })` takes an optional clock and reports `details.signer_keys`; without them it behaves as before.
- `evaluateAdmissionV2` evaluates a verifier result you already have (no cryptography, no I/O); `revocationSubjects` lists what a revocation source must answer for.
- Guide: [`docs/ADMISSION.md`](../../docs/ADMISSION.md). Spec and codes: [`spec/profiles/admission`](../../spec/profiles/admission/README.md).

### Multi-Party Authorization: the `mpa-v1` Profile

A multi-party authorization record decides nothing on its own: its `required_parties` is not signed and each role is written by the party that signs it. Under the opt-in `mpa-v1` profile, `authorized` is true only when distinct parties your policy lists for the target signed, with both signature components and keys your trust set lists for them, exactly the operation, target and parameters you are about to carry out, for this verifier and inside the validity window, and they meet your threshold and required roles.

```typescript
// Fragment, not a complete program: policySetJson and trustSetJson come from operator configuration, record from the request, registry as in the V2 Quick Start.
import { createMultiPartyPolicyStore, createPrincipalTrustStore, evaluateMultiPartyAuthorization } from '@dcp-ai/sdk';

const policy = createMultiPartyPolicyStore(policySetJson); // MultiPartyConfigError on a bad policy set
const trust = createPrincipalTrustStore(trustSetJson);
const result = await evaluateMultiPartyAuthorization(record, registry, {
  policy,
  trust,
  expected: { operation: 'revoke_agent', target: 'agent:acme-bot', parameters: { reason: 'key_compromise' } },
});
// result.structure, result.verification, result.authorized, result.parties_counted,
// result.required_parties, result.request_id, result.errors [{ code, message }]
```

- The policy set and the trust set come from your configuration, never from the record or a request. `required_parties` and the roles written in the record do not decide.
- The evaluation keeps no state: if the operation is not idempotent, consume `request_id` and execute atomically.
- `createMultiPartyRequest`, `createPartyAuthorization` and `buildMultiPartyAuthorization` build and sign a record; `checkMultiPartyAuthorizationStructure` checks its shape only and verifies no signature.
- From `@dcp-ai/sdk` 2.5.0. Spec and codes: [`spec/profiles/multi-party`](../../spec/profiles/multi-party/README.md).

<a id="delegation-chains-dcp-09-35-unreleased"></a>

### Delegation Chains (DCP-09 §3.5)

A human delegates to an agent with a root mandate; that agent may pass part of its authority to another agent
with a sub-mandate it signs itself, and so on. Every hop may only narrow what it received, and the whole chain
verifies offline back to the human.

| Function | Description |
|----------|-------------|
| `createDelegationMandate(registry, humanKeys, params)` | Root mandate signed by the human (`human_composite_sig`); `sub_delegation` and `minimum_security_tier` are optional |
| `createSubMandate(registry, delegatorKeys, parent, params)` | Sub-mandate signed by the parent's agent (`delegator_composite_sig`, `DCP-AI.v2.SubMandate` context) |
| `verifyMandateValidity(mandate, revokedIds, now?)` | One mandate's `mandate_id`, local revocation and validity window at `now` (RFC 3339 instants in milliseconds, both limits included); a missing, malformed or inverted window is invalid. No signature, scope or chain check, and no authorization. From 2.3.0; returns `{ valid, reason? }` |
| `verifyMandateChain(registry, chain, revokedIds, keys, now?)` | Verifies the chain root first: signatures back to the human, parent links and depth, `sub_delegation`, nested validity windows, attenuation (actions, `data_classes` and `limits` only narrow), the security-tier floor and revocation; returns `{ valid, errors, depth, effective_tier }`. Times are RFC 3339 instants in milliseconds and `now` is floored to the millisecond; an invalid clock value (`NaN`, `Infinity`, an invalid `Date` or another type) gives `verification time is not an instant` (from 2.3.0). A domain repeated in one mandate's `authority_scope`, the root included, rejects the chain; domains are compared as exact strings, with no case folding, trimming or Unicode normalization (from 2.3.0) |

```typescript
// Fragment, not a complete program: registry and nonce as in the V2 Quick Start; rootMandate, orchestratorKeys and the key entries come from your delegation setup; intent and policyDecision are the V2 payloads.
import { createSubMandate, verifyMandateChain, computeSecurityTier } from '@dcp-ai/sdk';

const sub = await createSubMandate(registry, orchestratorKeys, rootMandate, {
  mandate_id: 'mandate:sub-1',
  session_nonce: nonce,
  agent_id: 'agent:subagent',
  authority_scope: [{ domain: 'email', actions_permitted: ['read'], data_classes: ['contact_info'], limits: { max_messages_per_day: 10 } }],
  valid_from: '2026-03-01T00:00:00Z',
  valid_until: '2026-06-01T00:00:00Z',
  revocable: true,
});

const result = await verifyMandateChain(registry, [rootMandate, sub], new Set(), {
  human_keys: humanKeyEntries,
  agent_keys: { 'agent:orchestrator': orchestratorKeyEntries },
});
// The chain's tier floor can only raise the tier of an action taken under it.
const tier = computeSecurityTier(intent, policyDecision, result.valid ? result.effective_tier : null);
```

<a id="experimental-canonicalization-candidate-dcp-jcs-v2-opt-in-unreleased"></a>

### Experimental: Canonicalization Candidate `dcp-jcs-v2` (opt-in)

Not normative and not active: `dcp-jcs-v1` stays the only canonicalization profile, and no default,
builder, signer or verifier changes. These APIs exist only for callers who opt in, npm SDK 2.2.0 included. A verified candidate bundle grants no trust or admission. Design, rules and the full
contract: [`docs/proposals/canonicalization-candidate`](../../docs/proposals/canonicalization-candidate/README.md)
(§15 ingress, §16 router, §17 verifier, §18 producers).

| Export | Description |
|--------|-------------|
| `experimentalCandidateIngress(bytes)` | Checks the original bytes of one unit: `{ status: 'accept', value, canonical, canonicalSha256 }` or `{ status: 'reject', class, offset }` |
| `experimentalCandidateExtractUnit(bytes, transport)` | Extracts the unit from a `bare` or `envelope` transport |
| `createExperimentalCandidateRouter(config)` | Routes bytes: `reject`, `v1_path` (through a named historical decoder) or `candidate` |
| `createExperimentalCandidateVerifier(config).verify(bytes, registry, policy?, options?)` | Verifies from the original bytes with at most one verifier: today's for `dcp-jcs-v1`, today's accepting exactly `dcp-jcs-v2` for the candidate |
| `experimentalHistoricalAdapters` | The measured decoders (`bufferUtf8JsonParse`, `textDecoderJsonParse`); none is a default |
| `experimentalCandidateSignPayload(registry, context, input, keys)` | Signs one artifact from `{ bytes }` or `{ value }`; no profile |
| `experimentalCandidateSignBundle(registry, parts, signer, options)` | Assembles and signs a bundle whose manifest names `dcp-jcs-v2` |
| `ExperimentalCandidateProduceError` | A rejection for the domain or form of the inputs, raised before any signer is called (`class`, `part`, `path`, `offset`); key, registry and provider errors stay today's |

```typescript
import {
  AlgorithmRegistry, DCP_CONTEXTS, Ed25519Provider, MlDsa65Provider, experimentalCandidateIngress,
  experimentalCandidateSignPayload,
} from '@dcp-ai/sdk';

// The ingress decides on the original bytes: 1.0 is the integer 1, members are sorted.
const accepted = experimentalCandidateIngress(new TextEncoder().encode('{"b":1.0,"a":[]}'));
if (accepted.status === 'accept') console.log(new TextDecoder().decode(accepted.canonical)); // {"a":[],"b":1}
const refused = experimentalCandidateIngress(new TextEncoder().encode('{"a":1,"a":2}'));
if (refused.status === 'reject') console.log(refused.class, refused.offset); // DUPLICATE_KEY 7

// A producer signs an artifact from those bytes (hybrid keys, today's composite signature).
const registry = new AlgorithmRegistry();
const ed25519 = new Ed25519Provider();
const mlDsa65 = new MlDsa65Provider();
registry.registerSigner(ed25519);
registry.registerSigner(mlDsa65);
const c = await ed25519.generateKeypair();
const p = await mlDsa65.generateKeypair();
const keys = {
  classical: { kid: c.kid, alg: 'ed25519', secretKeyB64: c.secretKeyB64, publicKeyB64: c.publicKeyB64 },
  pq: { kid: p.kid, alg: 'ml-dsa-65', secretKeyB64: p.secretKeyB64, publicKeyB64: p.publicKeyB64 },
};
const artifact = await experimentalCandidateSignPayload(
  registry, DCP_CONTEXTS.Intent, { bytes: new TextEncoder().encode('{"intent_id":"intent:1","risk":1.0}') }, keys,
);
console.log(artifact.signedPayload.payload_hash); // sha256:… of {"intent_id":"intent:1","risk":1}
```

### DCP-05–09: Extended Protocol Modules

| Module | Spec | Key Exports |
|--------|------|-------------|
| `lifecycle` | DCP-05 | `LifecycleState`, `CommissioningCertificate`, `VitalityReport`, `DecommissioningRecord`, `VitalityMetrics`, `TerminationMode`, `DataDisposition` |
| `succession` | DCP-06 | `DigitalTestament`, `SuccessionRecord`, `MemoryTransferManifest`, `MemoryTransferEntry`, `MemoryClassification`, `SuccessorPreference`, `TransitionType`, `MemoryDisposition` |
| `conflict-resolution` | DCP-07 | `DisputeRecord`, `ObjectionRecord`, `DisputeType`, `DisputeStatus`, `EscalationLevel`, `ObjectionType` |
| `arbitration` | DCP-07 | `ArbitrationResolution`, `JurisprudenceBundle`, `AuthorityLevel` |
| `rights` | DCP-08 | `RightsDeclaration`, `RightEntry`, `ObligationRecord`, `RightsViolationReport`, `RightType`, `ComplianceStatus` |
| `delegation` | DCP-09 | `DelegationMandate`, `AdvisoryDeclaration`, `PrincipalMirror`, `InteractionRecord`, `AuthorityScopeEntry` |
| `awareness-threshold` | DCP-09 | `AwarenessThreshold`, `ThresholdRule`, `ThresholdOperator`, `ThresholdAction` |
| `principal-mirror` | DCP-09 | `PrincipalMirror` (re-export with builder utilities) |

```typescript
// Fragment, not a complete program: registry, humanKeys (the principal's CompositeKeyPair) and nonce as in the V2 Quick Start.
// Example: Lifecycle management (DCP-05), signed with the commissioning human's composite keys
import { createCommissioningCertificate, validateStateTransition } from '@dcp-ai/sdk';
import type { CommissioningCertificate } from '@dcp-ai/sdk';

const cert: CommissioningCertificate = await createCommissioningCertificate(registry, humanKeys, {
  agent_id: 'agent:agent-001',
  session_nonce: nonce,
  human_id: 'human:human-001',
  commissioning_authority: 'human:human-001',
  purpose: 'Customer support triage',
  initial_capabilities: ['browse', 'api_call'],
  risk_tier: 'low',
  principal_binding_reference: 'human:human-001',
});
validateStateTransition('commissioned', 'active'); // true

// Example: Delegation mandate (signed by the human)
import { createDelegationMandate } from '@dcp-ai/sdk';

const mandate = await createDelegationMandate(registry, humanKeys, {
  mandate_id: 'mandate-001',
  session_nonce: nonce,
  human_id: 'rpr:human-001',
  agent_id: 'agent:agent-001',
  authority_scope: [{ domain: 'email', actions_permitted: ['read', 'draft'], limits: { max_messages_per_day: 50 } }],
  valid_from: '2026-03-01T00:00:00Z',
  valid_until: '2026-06-01T00:00:00Z',
  revocable: true,
});
```

## V2 Types

Key types exported by the SDK:

- `SignedPayload` — Wrapper for signed data with composite signature metadata
- `CompositeSignature` — Contains classical + PQ signature components
- `KeyEntry` — Public key entry with algorithm, kid, and key material
- `SecurityTier` — `'routine' | 'standard' | 'elevated' | 'maximum'`
- `VerifierPolicy` — Verifier policy: default mode and per-`risk_tier` overrides; the security tier can only make the mode stricter
- `PQCheckpoint` — Post-quantum checkpoint over audit entries
- `A2ASession` — Encrypted agent-to-agent session state
- `A2AMessage` — Encrypted A2A message envelope
- `TelemetryConfig` — Configuration for the observability subsystem

**DCP-05–09 Types:**

- `LifecycleState` — `'commissioned' | 'active' | 'declining' | 'decommissioned'`
- `CommissioningCertificate` — Agent commissioning record with conditions
- `VitalityReport` — Periodic health and performance metrics
- `DecommissioningRecord` — End-of-life record with data disposition
- `DigitalTestament` — Succession planning with memory disposition
- `SuccessionRecord` — Record of completed succession
- `MemoryTransferManifest` — Classified memory transfer manifest
- `DisputeRecord` — Conflict record with escalation levels
- `ArbitrationResolution` — Arbitration outcome with binding authority
- `JurisprudenceBundle` — Precedent collection for dispute resolution
- `RightsDeclaration` — Agent rights with compliance tracking
- `ObligationRecord` — Obligation with enforcement status
- `RightsViolationReport` — Violation report with severity
- `DelegationMandate` — Scoped authority delegation
- `AwarenessThreshold` — Human-in-the-loop trigger rules
- `PrincipalMirror` — Principal preference snapshot

## A2A Protocol

These functions build the `A2A_HELLO` and `A2A_WELCOME` messages and encrypt the messages of a session. They do not authenticate the counterparty, and verifying its bundle does not either: [DCP-04 §3](../../spec/DCP-04.md#3-handshake-protocol) is under revision.

Agent-to-agent encrypted communication:

```typescript
// Fragment, not a complete program: sessionId and sessionKey come from the A2A handshake, remoteSession is the peer's session.
import { createSession, encryptMessage, decryptMessage } from '@dcp-ai/sdk';

// Create encrypted A2A session
const session = createSession(sessionId, sessionKey, 'agent:a', 'agent:b', 'elevated');
const encrypted = encryptMessage(session, { action: 'negotiate', data: { offer: 10 } });
const decrypted = decryptMessage(remoteSession, encrypted);
// The same message delivered again throws: each sequence is accepted once.
```

## Observability

Telemetry requires explicit instrumentation: call the span and metric methods around the operations you want to observe. Initialization alone does not instrument crypto operations. This example only initializes telemetry and reads the current summary:

```typescript
import { dcpTelemetry } from '@dcp-ai/sdk';

dcpTelemetry.init({ serviceName: 'my-agent', enabled: true, exporterType: 'console' });

// Read metrics explicitly recorded so far; initialization alone records no crypto operations
const summary = dcpTelemetry.getMetricsSummary();
```

## Dependencies

- `ajv` + `ajv-formats` — JSON Schema validation
- `tweetnacl` + `tweetnacl-util` — Ed25519 cryptography
- `json-stable-stringify` — Deterministic JSON
- `@noble/post-quantum` — ML-DSA-65 and SLH-DSA post-quantum signatures

## Development

```bash
# Install dependencies
npm install

# Build (ESM + CJS + types)
npm run build

# Tests with Vitest
npm test
npm run test:watch
npm run test:coverage

# Type check
npm run lint
```

## License

Apache-2.0
