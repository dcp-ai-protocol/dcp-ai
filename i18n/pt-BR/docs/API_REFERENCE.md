<sub>[English](../../../docs/API_REFERENCE.md) · [中文](../../zh-CN/docs/API_REFERENCE.md) · [Español](../../es/docs/API_REFERENCE.md) · [日本語](../../ja/docs/API_REFERENCE.md) · **Português**</sub>

<a id="dcp-ai-api-reference"></a>

# Referência da API do DCP-AI

> Tradução informativa da [versão em inglês](../../../docs/API_REFERENCE.md), atualizada em 31/12/2026. Em caso de divergência, prevalece a versão em inglês. Identificadores, comandos e blocos de código são mantidos sem tradução.

Referência do SDK TypeScript `@dcp-ai/sdk` como está em `main` (versão do pacote 2.6.0, protocolo DCP v2.0).

> **Versões npm (31/12/2026).** Esta referência de TypeScript se aplica ao `@dcp-ai/sdk` 2.6.0 publicado, incluindo confiança no principal, `strict-v1` e as APIs experimentais opt-in do candidato. Veja os [pacotes npm publicados](../../../docs/NPM_RELEASES.md) e as [instruções de instalação](../../../sdks/typescript/README.md#installation). `dcp-jcs-v1` continua sendo o padrão normativo.

Os blocos de código desta página são declarações ou fragmentos, não programas completos: nomes como `registry`, `keys`,
`payloadBytes` ou `signedBundle` representam valores construídos como no
[Quick Start (V2)](../../../sdks/typescript/README.md#quick-start-v2) do SDK TypeScript. Os exemplos completos e executáveis estão nos READMEs dos SDKs.

---

<a id="table-of-contents"></a>

## Sumário

- [Tipos básicos (V1)](#core-types-v1)
- [Tipos básicos (V2)](#core-types-v2)
- [Funções criptográficas (V1)](#crypto-functions-v1)
- [Operações de assinatura composta V2](#v2-composite-signature-operations)
- [Construtor e assinante de bundles V2](#v2-bundle-builder--signer)
- [Verificação V2](#v2-verification)
- [Motor de níveis de segurança](#security-tier-engine)
- [Protocolo A2A (DCP-04)](#a2a-protocol-dcp-04)
- [Telemetria e observabilidade](#telemetry--observability)
- [Hashes e árvores de Merkle](#hashing--merkle-trees)
- [Validação de esquemas](#schema-validation)
- [DCP-05: ciclo de vida do agente](#dcp-05-agent-lifecycle)
- [DCP-06: sucessão](#dcp-06-succession)
- [DCP-07: resolução de disputas](#dcp-07-dispute-resolution)
- [DCP-08: direitos e obrigações](#dcp-08-rights--obligations)
- [DCP-09: delegação e representação](#dcp-09-delegation--representation)
- [Separação de domínio](#domain-separation)
- [Nonces de sessão](#session-nonces)
- [Recuperação de chaves](#key-recovery)
- [Revogação de emergência](#emergency-revocation)
- [Apresentação do bundle](#bundle-presentation)
- [Cache de verificação](#verification-cache)
- [Formato de transmissão CBOR](#cbor-wire-format)
- [Provedores criptográficos](#crypto-providers)
- [Detecção de versão](#version-detection)
- [Experimental: candidato de canonicalização](#experimental-canonicalization-candidate-dcp-jcs-v2-opt-in-unreleased)

---

<a id="core-types-v1"></a>

## Tipos básicos (V1)

Importados de `@dcp-ai/sdk`:

### ResponsiblePrincipalRecord

Vincula um principal humano a um agente. Sozinho, é uma vinculação declarada e assinada, não uma raiz de confiança:
um verificador a avalia em relação à confiança configurada fora do bundle (veja [ADMISSION.md](../../../docs/ADMISSION.md)).

```typescript
interface ResponsiblePrincipalRecord {
  dcp_version: string;
  human_id: string;
  legal_name: string;
  entity_type: EntityType;
  jurisdiction: string;
  liability_mode: LiabilityMode;
  override_rights: boolean;
  issued_at: string;
  expires_at: string | null;
  contact?: string | null;
  signature: string;
}
```

### AgentPassport

Documento de identidade de um agente de IA, vinculado a um principal humano.

```typescript
interface AgentPassport {
  dcp_version: string;
  agent_id: string;
  public_key: string;
  principal_binding_reference: string;
  capabilities?: Capability[];
  risk_tier?: RiskTier;
  created_at: string;
  status: AgentStatus;
  signature: string;
}
```

### Intent

Declaração de uma ação que o agente quer executar.

```typescript
interface Intent {
  dcp_version: string;
  intent_id: string;
  agent_id: string;
  human_id: string;
  timestamp: string;
  action_type: ActionType;
  target: IntentTarget;
  data_classes: DataClass[];
  estimated_impact: Impact;
  requires_consent?: boolean | null;
}

interface IntentTarget {
  channel: Channel;
  to?: string | null;
  domain?: string | null;
  url?: string | null;
  [key: string]: unknown;
}
```

### PolicyDecision

Resultado da avaliação de uma intenção pelo motor de políticas.

```typescript
interface PolicyDecision {
  dcp_version: string;
  intent_id: string;
  decision: PolicyDecisionType;
  risk_score: number;
  reasons: string[];
  required_confirmation?: RequiredConfirmation | null;
}
```

### AuditEntry

Registro de uma ação executada. O tipo não o torna imutável: uma alteração se torna detectável quando a entrada está
coberta pela cadeia de hash e pelo bundle assinado (V1) ou pelo manifesto assinado (V2) e essa cobertura é verificada.

```typescript
interface AuditEntry {
  dcp_version: string;
  audit_id: string;
  prev_hash: string;
  timestamp: string;
  agent_id: string;
  human_id: string;
  intent_id: string;
  intent_hash: string;
  policy_decision: AuditPolicyDecision;
  outcome: string;
  evidence: AuditEvidence;
}

interface AuditEvidence {
  tool?: string | null;
  result_ref?: string | null;
  [key: string]: unknown;
}
```

### CitizenshipBundle / SignedBundle

```typescript
interface CitizenshipBundle {
  responsible_principal_record: ResponsiblePrincipalRecord;
  agent_passport: AgentPassport;
  intent: Intent;
  policy_decision: PolicyDecision;
  audit_entries: AuditEntry[];
}

interface SignedBundle {
  bundle: CitizenshipBundle;
  signature: BundleSignature;
}
```

### Keypair

```typescript
interface Keypair {
  publicKeyB64: string;
  secretKeyB64: string;
}
```

<a id="enum-types"></a>

### Tipos enumerados

```typescript
type EntityType = 'natural_person' | 'organization';
type LiabilityMode = 'owner_responsible';
type Capability = 'browse' | 'api_call' | 'email' | 'calendar' | 'payments' | 'crm' | 'file_write' | 'code_exec';
type RiskTier = 'low' | 'medium' | 'high';
type AgentStatus = 'active' | 'revoked' | 'suspended';
type ActionType = 'browse' | 'api_call' | 'send_email' | 'create_calendar_event' | 'initiate_payment' | 'update_crm' | 'write_file' | 'execute_code';
type Channel = 'web' | 'api' | 'email' | 'calendar' | 'payments' | 'crm' | 'filesystem' | 'runtime';
type DataClass = 'none' | 'contact_info' | 'pii' | 'credentials' | 'financial_data' | 'health_data' | 'children_data' | 'company_confidential';
type Impact = 'low' | 'medium' | 'high';
type PolicyDecisionType = 'approve' | 'escalate' | 'block';
```

---

<a id="core-types-v2"></a>

## Tipos básicos (V2)

Os tipos V2 acrescentam suporte criptográfico pós-quântico, vinculação de sessão e cadeias de hash duplo.

### AgentPassportV2

```typescript
interface AgentPassportV2 {
  dcp_version: '2.0';
  agent_id: string;
  session_nonce: string;            // Anti-splicing nonce
  keys: KeyEntry[];                 // Multi-algorithm key array
  principal_binding_reference: string;
  capabilities: Capability[];
  risk_tier: RiskTier;
  created_at: string;
  status: AgentStatus;
  emergency_revocation_token?: string;
}
```

### ResponsiblePrincipalRecordV2

```typescript
interface ResponsiblePrincipalRecordV2 {
  dcp_version: '2.0';
  human_id: string;
  session_nonce: string;
  legal_name: string;
  entity_type: EntityType;
  jurisdiction: string;
  liability_mode: LiabilityMode;
  override_rights: boolean;
  issued_at: string;
  expires_at: string | null;
  contact: string | null;
  binding_keys: KeyEntry[];
  pii_salt?: string;                // 32 random bytes as hex; signed; keep private (caller responsibility)
}
```

### BlindedResponsiblePrincipalRecordV2

Variante do RPR com os dados pessoais protegidos, para implantações sensíveis à privacidade.

```typescript
interface BlindedResponsiblePrincipalRecordV2 {
  dcp_version: '2.0';
  human_id: string;
  session_nonce: string;
  blinded: true;
  pii_hash: string;                 // Salted hash of PII fields
  entity_type: EntityType;
  jurisdiction: string;
  liability_mode: LiabilityMode;
  override_rights: boolean;
  issued_at: string;
  expires_at: string | null;
  binding_keys: KeyEntry[];
}
```

Utilitários (exportados pelo `@dcp-ai/sdk` 2.2.0 e posteriores):

```typescript
// 32 random bytes as hex. Set it as rpr.pii_salt before signing the RPR and keep it private:
// blindRpr omits it from the blinded record, but the full RPR retains it.
function generatePiiSalt(): string;
// pii_hash = "sha256:" + hex(sha256(canonical({ contact, legal_name, pii_salt })))
// Without pii_salt: the legacy unsalted value (deprecated), for opening old records.
function computePiiHash(rpr: ResponsiblePrincipalRecordV2): string;
// Throws if rpr.pii_salt is missing or malformed. The result never carries pii_salt.
function blindRpr(rpr: ResponsiblePrincipalRecordV2): BlindedResponsiblePrincipalRecordV2;
// warnings flags a full RPR without pii_salt (legacy unsalted commitment);
// a present pii_salt that is not 64 lowercase hex characters is an error.
function verifyBlindedRpr(
  fullRpr: ResponsiblePrincipalRecordV2,
  blindedRpr: BlindedResponsiblePrincipalRecordV2,
): { valid: boolean; errors: string[]; warnings: string[] };
function isBlindedRpr(
  rpr: ResponsiblePrincipalRecordV2 | BlindedResponsiblePrincipalRecordV2,
): rpr is BlindedResponsiblePrincipalRecordV2;
```

### IntentV2

```typescript
interface IntentV2 {
  dcp_version: '2.0';
  intent_id: string;
  session_nonce: string;
  agent_id: string;
  human_id: string;
  timestamp: string;
  action_type: ActionType;
  target: IntentTargetV2;
  data_classes: DataClass[];
  estimated_impact: Impact;
  requires_consent: boolean;
  security_tier?: SecurityTier;     // 'routine' | 'standard' | 'elevated' | 'maximum'
}
```

### PolicyDecisionV2

```typescript
interface PolicyDecisionV2 {
  dcp_version: '2.0';
  intent_id: string;
  session_nonce: string;
  decision: PolicyDecisionType;
  risk_score: number;               // Integer 0–1000 (millirisk, no floats)
  reasons: string[];
  required_confirmation: { type: 'human_approve'; fields?: string[] } | null;
  applied_policy_hash: string;
  timestamp: string;
  resolved_tier?: SecurityTier;
}
```

### AuditEventV2

```typescript
interface AuditEventV2 {
  dcp_version: '2.0';
  audit_id: string;
  session_nonce: string;
  prev_hash: string;
  prev_hash_secondary?: string;     // SHA3-256 chain
  hash_alg: 'sha256' | 'sha256+sha3-256';
  timestamp: string;
  agent_id: string;
  human_id: string;
  intent_id: string;
  intent_hash: string;
  intent_hash_secondary?: string;
  policy_decision: AuditPolicyDecision;
  outcome: string;
  evidence: AuditEvidenceV2;
  pq_checkpoint_ref: string | null;
}
```

### CitizenshipBundleV2 / SignedBundleV2

```typescript
interface CitizenshipBundleV2 {
  dcp_bundle_version: '2.0';
  manifest: BundleManifest;
  responsible_principal_record: SignedPayload<ResponsiblePrincipalRecordV2 | BlindedResponsiblePrincipalRecordV2>;
  agent_passport: SignedPayload<AgentPassportV2>;
  intent: SignedPayload<IntentV2>;
  policy_decision: SignedPayload<PolicyDecisionV2>;
  audit_entries: AuditEventV2[];
  pq_checkpoints?: PQCheckpoint[];
}

interface SignedBundleV2 {
  bundle: CitizenshipBundleV2;
  signature: BundleSignatureV2;
}
```

### BundleManifest

Vinculação criptográfica de todos os hashes dos artefatos de um bundle.

```typescript
interface BundleManifest {
  session_nonce: string;
  rpr_hash: string;
  passport_hash: string;
  intent_hash: string;
  policy_hash: string;
  audit_merkle_root: string;
  audit_merkle_root_secondary?: string;
  audit_count: number;
  pq_checkpoints?: string[];
  /** When the session began, signed with the manifest (spec/VERIFICATION.md V2-4). */
  session_issued_at?: string;
  session_expires_at?: string;
  intended_verifier?: string;
  canonicalization_profile?: 'dcp-jcs-v1';
}
```

### CompositeSignature

```typescript
interface CompositeSignature {
  classical: SignatureEntry;
  pq: SignatureEntry | null;
  binding: BindingMode;             // 'pq_over_classical' | 'classical_only'
}

interface SignatureEntry {
  alg: string;                      // 'ed25519' | 'ml-dsa-65' | 'slh-dsa-192f'
  kid: string;                      // Key identifier
  sig_b64: string;                  // Base64-encoded signature
}

type BindingMode = 'pq_over_classical' | 'classical_only';
```

### SignedPayload

Envelope que envolve qualquer artefato com a sua assinatura composta.

```typescript
interface SignedPayload<T = unknown> {
  payload: T;
  payload_hash: string;
  composite_sig: CompositeSignature;
}
```

### VerifierPolicy

Política decidida pelo verificador que controla quais assinaturas são exigidas.

```typescript
interface VerifierPolicy {
  default_mode: VerificationMode;
  risk_overrides: Record<RiskTier, VerificationMode>;
  min_classical: number;
  min_pq: number;
  accepted_classical_algs: string[];
  accepted_pq_algs: string[];
  accepted_hash_algs: string[];
  require_session_binding: boolean;
  require_composite_binding: boolean;
  max_key_age_days: number;
  allow_v1_bundles: boolean;
  /** Phase 3: when true, classical signatures are not required even in hybrid mode */
  allow_classical_fallback_disable?: boolean;
  /** Phase 3: emit deprecation warnings for classical-only bundles */
  warn_classical_only_deprecated?: boolean;
  /** Phase 3: rejected algorithms from advisory auto-response */
  advisory_rejected_algs?: string[];
  /** Require bundles to include session_expires_at */
  require_session_expiry?: boolean;
  /** Max allowed session duration in seconds (0 = no limit) */
  max_session_duration_seconds?: number;
  /** Require bundles to include intended_verifier equal to verifier_id; without verifier_id the verifier throws (a configuration error) */
  require_audience_binding?: boolean;
  /** This verifier's identity for audience binding checks */
  verifier_id?: string;
}

type VerificationMode = 'classical_only' | 'pq_only' | 'hybrid_required' | 'hybrid_preferred';
```

### SecurityTier

```typescript
type SecurityTier = 'routine' | 'standard' | 'elevated' | 'maximum';
```

### PQCheckpoint

```typescript
interface PQCheckpoint {
  checkpoint_id: string;
  session_nonce: string;
  event_range: {
    from_audit_id: string;
    to_audit_id: string;
    count: number;
  };
  merkle_root: string;
  composite_sig: CompositeSignature;
}
```

---

<a id="crypto-functions-v1"></a>

## Funções criptográficas (V1)

Importadas de `@dcp-ai/sdk`:

### `generateKeypair()`

Gera um par de chaves Ed25519 novo.

```typescript
function generateKeypair(): Keypair;
```

**Retorna:** `{ publicKeyB64: string, secretKeyB64: string }`

```typescript
import { generateKeypair } from '@dcp-ai/sdk';

const keys = generateKeypair();
console.log(keys.publicKeyB64); // Base64-encoded Ed25519 public key
```

### `signObject(obj, secretKeyB64)`

Assina um objeto JSON com Ed25519 (assinatura destacada). O objeto é canonicalizado antes da assinatura.

```typescript
function signObject(obj: unknown, secretKeyB64: string): string;
```

| Parâmetro | Tipo | Descrição |
|-------|------|-------------|
| `obj` | `unknown` | Objeto serializável em JSON a assinar |
| `secretKeyB64` | `string` | Chave secreta Ed25519 codificada em base64 |

**Retorna:** a assinatura destacada codificada em base64.

```typescript
const sig = signObject({ action: 'transfer', amount: 100 }, keys.secretKeyB64);
```

### `verifyObject(obj, signatureB64, publicKeyB64)`

Verifica uma assinatura destacada Ed25519 sobre um objeto JSON.

```typescript
function verifyObject(obj: unknown, signatureB64: string, publicKeyB64: string): boolean;
```

| Parâmetro | Tipo | Descrição |
|-------|------|-------------|
| `obj` | `unknown` | Objeto JSON original |
| `signatureB64` | `string` | Assinatura codificada em base64 |
| `publicKeyB64` | `string` | Chave pública Ed25519 codificada em base64 |

**Retorna:** `true` se a assinatura for verificada e `false` se não for. Com entradas malformadas, pode lançar uma exceção
em vez de retornar `false`: um objeto que não pode ser canonicalizado, uma assinatura ou chave que não é base64 válido, ou
uma assinatura ou chave decodificada com comprimento incorreto.

Desde `@dcp-ai/sdk` 2.4.0 (publicado em 09/11/2026), `verifyObject` e o provedor Ed25519 V2 padrão aplicam P-ED-1 do
[perfil criptográfico](../../../spec/profiles/crypto/README.md#p-ed-1-ed25519-acceptance-criterion): S >= L, uma chave ou R não
canônica, ou uma chave ou R de ordem que divide 8 devolvem `false`. As entradas que lançam exceção são as mesmas de antes.
O verificador de referência (`tools/crypto.js`) e o playground do repositório aplicam as mesmas verificações, assim como
o caminho V1 de `dcp-ai verify` desde `@dcp-ai/cli` 2.2.0; `@dcp-ai/sdk` 2.3.0 e anteriores e `@dcp-ai/cli` 2.1.1 e anteriores não as aplicam.

```typescript
const valid = verifyObject({ action: 'transfer', amount: 100 }, sig, keys.publicKeyB64);
```

### `canonicalize(obj)`

Serialização JSON canônica com ordenação determinística das chaves.

```typescript
function canonicalize(obj: unknown): string;
```

### `publicKeyFromSecret(secretKeyB64)`

Deriva a chave pública Ed25519 a partir de uma chave secreta.

```typescript
function publicKeyFromSecret(secretKeyB64: string): string;
```

---

<a id="v2-composite-signature-operations"></a>

## Operações de assinatura composta V2

Importadas de `@dcp-ai/sdk`:

### `compositeSign(registry, context, canonicalPayloadBytes, keys)`

Produz uma assinatura híbrida com vinculação composta, na qual a assinatura PQ cobre a assinatura clássica, então a
assinatura clássica não pode ser substituída sem invalidar a PQ. Remover a assinatura PQ (com a vinculação reetiquetada
como `classical_only`) só é recusado onde o modo efetivo é `hybrid_required` ou `pq_only`; `classical_only` e
`hybrid_preferred` aceitam (veja [MIGRATION_V1_V2.md](../../../docs/MIGRATION_V1_V2.md#step-4-switch-to-composite-signatures)).

**Protocolo de vinculação:**
1. `classical_sig = Classical.sign(context || 0x00 || payload)`
2. `pq_sig = PQ.sign(context || 0x00 || payload || classical_sig)`

```typescript
async function compositeSign(
  registry: AlgorithmRegistry,
  context: DcpContext | string,
  canonicalPayloadBytes: Uint8Array,
  keys: CompositeKeyPair,
): Promise<CompositeSignature>;
```

| Parâmetro | Tipo | Descrição |
|-------|------|-------------|
| `registry` | `AlgorithmRegistry` | Registro de algoritmos com os provedores registrados |
| `context` | `DcpContext \| string` | Contexto de separação de domínio |
| `canonicalPayloadBytes` | `Uint8Array` | Bytes canônicos a assinar |
| `keys` | `CompositeKeyPair` | Par de chaves clássica + PQ |

```typescript
import { registerDefaultProviders, getDefaultRegistry, compositeSign, DCP_CONTEXTS } from '@dcp-ai/sdk';

registerDefaultProviders();
const registry = getDefaultRegistry();

const sig = await compositeSign(registry, DCP_CONTEXTS.Bundle, payloadBytes, keys);
// sig.binding === 'pq_over_classical'
```

### `compositeVerify(registry, context, canonicalPayloadBytes, compositeSig, classicalPubkeyB64, pqPubkeyB64?, strategy?)`

Verifica uma assinatura híbrida com vinculação composta.

```typescript
async function compositeVerify(
  registry: AlgorithmRegistry,
  context: DcpContext | string,
  canonicalPayloadBytes: Uint8Array,
  compositeSig: CompositeSignature,
  classicalPubkeyB64: string,
  pqPubkeyB64?: string,
  strategy?: 'parallel' | 'pq_first',
): Promise<CompositeVerifyResult>;
```

| Parâmetro | Tipo | Descrição |
|-------|------|-------------|
| `strategy` | `'parallel' \| 'pq_first'` | `parallel` (padrão): ambas são verificadas ao mesmo tempo. `pq_first`: a PQ é verificada primeiro e, se falhar, a clássica é ignorada. |

**Retorna:**

```typescript
interface CompositeVerifyResult {
  valid: boolean;           // pq_over_classical: both signatures valid; classical_only: the classical one (pq_valid false).
                            // Not by itself a policy-mode, trust or admission decision
  classical_valid: boolean;
  pq_valid: boolean;
}
```

### `classicalOnlySign(registry, context, canonicalPayloadBytes, key)`

Produz uma assinatura composta somente clássica (modo de transição).

```typescript
async function classicalOnlySign(
  registry: AlgorithmRegistry,
  context: DcpContext | string,
  canonicalPayloadBytes: Uint8Array,
  key: CompositeKeyInfo,
): Promise<CompositeSignature>;
```

<a id="supporting-types"></a>

### Tipos auxiliares

```typescript
interface CompositeKeyPair {
  classical: CompositeKeyInfo;
  pq: CompositeKeyInfo;
}

interface CompositeKeyInfo {
  kid: string;
  secretKeyB64: string;
  publicKeyB64: string;
  alg: string;            // 'ed25519' | 'ml-dsa-65'
}
```

---

<a id="v2-bundle-builder--signer"></a>
<a id="v2-bundle-builder-signer"></a>

## Construtor e assinante de bundles V2

### BundleBuilderV2

Construtor fluente de Citizenship Bundles V2 que calcula o manifesto e valida o nonce de sessão.

```typescript
class BundleBuilderV2 {
  constructor(sessionNonce: string);

  responsiblePrincipalRecord(rpr: SignedPayload<ResponsiblePrincipalRecordV2 | BlindedResponsiblePrincipalRecordV2>): this;
  agentPassport(passport: SignedPayload<AgentPassportV2>): this;
  intent(intent: SignedPayload<IntentV2>): this;
  policyDecision(policy: SignedPayload<PolicyDecisionV2>): this;
  addAuditEntry(entry: AuditEventV2): this;
  addAuditEntries(entries: AuditEventV2[]): this;
  addPQCheckpoint(checkpoint: PQCheckpoint): this;
  addPQCheckpoints(checkpoints: PQCheckpoint[]): this;
  enableDualHash(): this;
  build(): CitizenshipBundleV2;     // Throws on validation errors
}
```

```typescript
const bundle = new BundleBuilderV2(sessionNonce)
  .responsiblePrincipalRecord(signedRpr)
  .agentPassport(signedPassport)
  .intent(signedIntent)
  .policyDecision(signedPolicy)
  .addAuditEntries(events)
  .addPQCheckpoints(checkpoints)
  .enableDualHash()
  .build();
```

O construtor:
- Valida a consistência do nonce de sessão em todos os artefatos
- Calcula o `BundleManifest` com os hashes SHA-256 de cada artefato
- Calcula a raiz de Merkle da auditoria (+ a raiz secundária SHA3-256 opcional)
- Lança uma exceção se faltar algum artefato obrigatório

### `signBundleV2(bundle, options)`

Assina um bundle V2 com uma assinatura composta (híbrida) sobre o manifesto. O manifesto é alterado no próprio objeto antes de ser assinado.

```typescript
async function signBundleV2(
  bundle: CitizenshipBundleV2,
  options: SignBundleV2Options,
): Promise<SignedBundleV2>;

interface SignBundleV2Options {
  registry: AlgorithmRegistry;
  signerType: SignerType;
  signerId: string;
  keys: CompositeKeyPair;
  dualHash?: boolean;
  sessionExpiresAt?: string | null;
  intendedVerifier?: string;
}
```

Por padrão, a sessão expira (a partir de `@dcp-ai/sdk` 2.6.0, `dcp-ai` 2.13.0 no PyPI, Go v2.16.0, Rust `dcp-ai` 2.16.0 e `@dcp-ai/wasm` 2.3.0; as versões anteriores não adicionam nenhuma expiração, a menos que recebam uma). Um manifesto sem `session_expires_at` recebe o instante da assinatura mais a duração padrão do nível de segurança do bundle, o nível que um verificador calcula a partir da intenção e da decisão de política (`computeSecurityTier`, não o `risk_tier` do passaporte):

| Nível | Sessão padrão |
|------|-----------------|
| `routine` | 86400 s (24 h) |
| `standard` | 14400 s (4 h) |
| `elevated` | 3600 s (1 h) |
| `maximum` | 900 s (15 min) |

| `sessionExpiresAt` | Efeito |
|--------------------|--------|
| omitido | a expiração padrão do nível quando o manifesto não tem `session_expires_at`; se o manifesto já tiver uma, ela é mantida |
| uma string | essa expiração (RFC 3339) |
| `null` | nenhuma expiração padrão: o manifesto mantém o que tiver |

Um manifesto com `session_expires_at` também recebe `session_issued_at`, o instante da assinatura, a menos que já o tenha. A duração padrão mais curta é de 900 s, mais longa que os 300 s que o strict-v1 permite: sob o strict-v1, passe uma expiração de 300 s ou menos (veja [Admissão: principais confiáveis e strict-v1](#admission-trusted-principals-and-strict-v1)). Os demais SDKs fazem o mesmo: em Python, `sign_bundle_v2(..., session_expires_at=None)` para assinar sem ela; em Go, `v2.SignBundleV2(reg, bundle, classical, pq, v2.WithoutSessionExpiry())`; em Rust, `sign_bundle_v2_without_session_expiry(bundle, &classical, &pq)`; em WASM, `signBundle(..., { sessionExpiresAt: null })`.

### `signBundleV2ClassicalOnly(bundle, options)`

Assina um bundle V2 com uma assinatura somente clássica (modo de transição). A janela de sessão é definida como em `signBundleV2`: por padrão, a expiração do nível; com `sessionExpiresAt`, outra; com `sessionExpiresAt: null`, nenhuma.

```typescript
async function signBundleV2ClassicalOnly(
  bundle: CitizenshipBundleV2,
  options: SignBundleV2ClassicalOnlyOptions,
): Promise<SignedBundleV2>;

interface SignBundleV2ClassicalOnlyOptions {
  registry: AlgorithmRegistry;
  signerType: SignerType;
  signerId: string;
  key: CompositeKeyInfo;
  sessionExpiresAt?: string | null;
}
```

---

<a id="v2-verification"></a>

## Verificação V2

### `verifySignedBundleV2(signedBundle, registry, policy?, options?)`

Verificação de bundles V2 assinados com uma política decidida pelo verificador. O verificador verifica a cadeia de auditoria primária e a raiz de Merkle e, desde 2.2.1, também os `prev_hash_secondary`, `intent_hash_secondary` e `audit_merkle_root_secondary` secundários que estejam presentes (os ausentes não são exigidos, então um resultado bem-sucedido não mostra uma cadeia secundária completa; 2.2.0 não os verifica, então com ele um resultado bem-sucedido não estabelece a consistência deles) ([estado da implementação](../../../docs/STORAGE_AND_ANCHORING.md#dual-hash-chains)). A verificação também não concede admissão nem autorização de ações.

```typescript
async function verifySignedBundleV2(
  signedBundle: SignedBundleV2,
  registry: AlgorithmRegistry,
  policy?: VerifierPolicy,
  options?: VerifyV2Options, // { now?: number }: the instant every time check uses (ms since the epoch); default Date.now()
): Promise<VerifyV2Result>;
```

| Parâmetro | Tipo | Descrição |
|-------|------|-------------|
| `signedBundle` | `SignedBundleV2` | O bundle assinado a verificar |
| `registry` | `AlgorithmRegistry` | Registro de algoritmos com os provedores |
| `policy` | `VerifierPolicy` | Política do verificador (padrão: `DEFAULT_VERIFIER_POLICY`) |
| `options.now` | `number` | O instante usado por todas as verificações de tempo, em milissegundos desde a época (padrão: `Date.now()`) |

**Retorna:**

```typescript
interface VerifyV2Result {
  verified: boolean;
  errors: string[];
  warnings: string[];
  details?: {
    session_nonce?: string;
    session_expires_at?: string;
    intended_verifier?: string;
    manifest_valid?: boolean;
    signature_valid?: boolean;
    policy_satisfied?: boolean;
    hash_chain_valid?: boolean;
    pq_checkpoints_valid?: boolean;
    verification_mode?: VerificationMode;
    resolved_tier?: SecurityTier;
    advisory_rejected_algs?: string[];
    /**
     * For every composite signature checked, the key entry the verifier resolved for each
     * component and whether that component verified (spec/profiles/admission § 2.3).
     */
    signer_keys?: SignerKeyUse[];
  };
}
```

`verification_mode` é o modo com que o bundle foi verificado, e `resolved_tier`, o nível de segurança calculado a partir da intenção e da decisão de política dele.

**Pipeline de verificação:**

1. Checagem de versão e de schema: só bundles v2.0 são aceitos e as demais versões são recusadas; encaminhar os bundles v1.0 para `verifySignedBundle` cabe a quem chama ([MIGRATION_V1_V2.md](../../../docs/MIGRATION_V1_V2.md#32-coexistence-strategy)). A partir da 2.3.0, o envelope e os quatro payloads são então validados contra `schemas/v2` (V2-2): uma falha retorna `verified: false` com erros `schema: <JSON pointer> <keyword>[ <member>]` (no máximo 16, depois `schema: further errors not listed`), sem avisos e sem detalhes criptográficos ([mapa de cobertura](conformance/SECURITY_COVERAGE.md#schema-and-cryptographic-api-boundary))
2. Verificação do hash do payload de todos os artefatos assinados
3. Consistência do nonce de sessão em todos os artefatos
4. Integridade do manifesto (recalcula todos os hashes dos artefatos + a raiz de Merkle da auditoria)
5. Modo de verificação: o mais estrito entre o modo da política (`default_mode`, ou a entrada de `risk_overrides` para o `risk_tier` do passaporte) e o modo do nível de segurança (spec §14.3); uma política `pq_only` continua `pq_only`
6. Validação dos algoritmos conforme a política
7. Verificação da assinatura composta sobre o manifesto e sobre o `SignedPayload` de cada artefato (o RPR com as suas `binding_keys`; o passaporte, a intenção e a decisão de política com as `keys` do passaporte)
8. Aplicação do modo da política (hybrid_required, hybrid_preferred, classical_only, pq_only); uma assinatura PQ presente precisa ser verificada em todos os modos, e só uma ausente é tolerada, por hybrid_preferred e classical_only
9. Validação da cadeia de hashes da auditoria (vínculos prev_hash)
10. Verificações de validade das chaves (revogação, expiração, idade) para as chaves do passaporte e as `binding_keys` do RPR

> O `@dcp-ai/sdk` 2.1.2 e anteriores ignoram as assinaturas por artefato da etapa 7 (VERIFICATION.md, etapa V2-8) e, sob `hybrid_preferred`, aceitam com um aviso uma assinatura PQ presente mas inválida (etapa V2-7).

```typescript
import { verifySignedBundleV2, getDefaultRegistry, registerDefaultProviders } from '@dcp-ai/sdk';

// The default registry is empty until providers are registered
// (Ed25519, ML-DSA-65, SLH-DSA-192f).
registerDefaultProviders();

const result = await verifySignedBundleV2(signedBundle, getDefaultRegistry());
if (result.verified) {
  console.log('Mode:', result.details?.verification_mode);
} else {
  console.error('Errors:', result.errors);
  console.warn('Warnings:', result.warnings);
}
```

<a id="admission-trusted-principals-and-strict-v1"></a>
<a id="admission-trusted-principals-and-strict-v1-unreleased"></a>

### Admissão: principais confiáveis e strict-v1

Definida em [`spec/profiles/admission`](../../../spec/profiles/admission/README.md); guia em [ADMISSION.md](../../../docs/ADMISSION.md).

| Função | Descrição |
|----------|-------------|
| `createPrincipalTrustStore(trustSet)` | Valida um conjunto de confiança e retorna um armazenamento; lança `AdmissionConfigError` (`code`) |
| `resolveStrictV1Profile(config)` | Valida uma configuração strict-v1 e retorna o perfil congelado com a sua `policy` |
| `admitSignedBundleV2(signedBundle, registry, { profile?, policy?, trust?, revocation?, now? })` | Verifica (sob a política do perfil, quando houver um) e avalia a admissão |
| `evaluateAdmissionV2({ signedBundle, verification, profile?, trust?, revocation?, now })` | Avalia a admissão a partir de um resultado do verificador; sem criptografia, sem E/S. Confia em `verification`: passe apenas o resultado de `verifySignedBundleV2` sobre esse bundle, nesse `now`, sob `profile.policy` |
| `revocationSubjects(signedBundle, verification)` | O id do agente e os kids de assinatura verificados pelos quais uma fonte de revogação precisa responder |
| `revocationSnapshotFromDenyList(document, subjects)` | Um snapshot a partir de uma lista de bloqueio completa (o `/.well-known/dcp-revocations.json` do serviço de revogação) |

O resultado: `verified`, `verification`, `principal_trust`, `profile`, `profile_compliance`, `admitted`, `action_authorized` (sempre `false`), `recorded_decision`, `trust_set_version`, `errors: [{ code, message }]`.

Opt-in, publicado em 09/11/2026 em `@dcp-ai/sdk` 2.4.0, `dcp-ai` 2.11.0, Go v2.14.0 e Rust `dcp-ai` 2.14.0:

| Função | Descrição |
|----------|-------------|
| `admitDelegatedBundleV2(evidence, registry, operator)` | Um bundle folha admitido com sua cadeia de mandatos do DCP-09 e um bundle por agente que delega ([§ 10](../../../spec/profiles/admission/README.md#10-delegated-admission-opt-in)) |
| `admitSignedBundleV2FromBytes(bytes, registry, options)` | Admissão de um bundle assinado recebido como bytes: os bytes são verificados antes que um parser os leia, o resultado do parser é comparado com eles e a admissão vem depois ([§ 11](../../../spec/profiles/admission/README.md#11-admission-from-bytes-opt-in)) |
| `evaluateDelegationActivationV2(evidence, registry, operator)` | Admissão delegada mais as confirmações dos agentes para cada mandato ([§ 12](../../../spec/profiles/admission/README.md#12-delegation-activation-opt-in)) |

Python: `admit_delegated_bundle_v2`, `admit_signed_bundle_v2_from_bytes`, `evaluate_delegation_activation_v2` (todas async); Go: `AdmitDelegatedBundleV2`, `AdmitSignedBundleV2FromBytes`, `EvaluateDelegationActivationV2`; Rust: `admit_delegated_bundle_v2`, `admit_signed_bundle_v2_from_bytes`, `evaluate_delegation_activation_v2`. O WASM não as exporta: o backend de uma aplicação de navegador chama um dos quatro SDKs.

**Erros:**

- `admitDelegatedBundleV2` e `evaluateDelegationActivationV2` lançam `AdmissionConfigError` diante de uma configuração
  do operador inválida, antes de ler qualquer evidência. Em Go é `*AdmissionConfigError`, detectado com `errors.As`.
- Em `admitSignedBundleV2FromBytes` o ingresso decide primeiro. Bytes rejeitados dão um resultado com
  `ingress.accepted: false` e sem `admission`, nunca um erro. Bytes aceitos são depois admitidos como em
  `admitSignedBundleV2`, com os mesmos erros de configuração (Rust: `IngressError::Config`).
- Uma entrada que não são bytes é um `TypeError` em TypeScript e Python.
- O [mapa de cobertura](conformance/SECURITY_COVERAGE.md#public-interfaces-mp-03-08112026) traz o contrato de cada
  função.

<a id="multi-party-authorization-the-mpa-v1-profile"></a>

### Autorização multipartes: o perfil `mpa-v1`

Definida em [`spec/profiles/multi-party`](../../../spec/profiles/multi-party/README.md). Opt-in; publicada em `@dcp-ai/sdk` 2.5.0, `dcp-ai` 2.12.0 (PyPI), Go v2.15.0 e Rust `dcp-ai` 2.15.0.

| Função | Descrição |
|----------|-------------|
| `createMultiPartyPolicyStore(policySet)` | Valida o conjunto de políticas do operador e retorna um armazenamento; lança `MultiPartyConfigError` (`code`) |
| `evaluateMultiPartyAuthorization(record, registry, { policy, trust, expected, now? })` | Decide se o registro autoriza `expected` (`operation`, `target`, `parameters`): estrutura, vínculo com a requisição, partes, as duas assinaturas de cada parte com as chaves de `trust`, limiar e papéis obrigatórios |
| `createMultiPartyRequest({ target, audience, parameters?, validitySeconds, issuedAt?, requestId? })` | Constrói o `operation_payload` do perfil, com o bloco `request` que cada parte assina |
| `createPartyAuthorization(registry, operation, operationPayload, partyId, role, keys)` | A assinatura composta de uma parte sobre a operação e o seu payload |
| `buildMultiPartyAuthorization(operation, operationPayload, authorizations, requiredParties?)` | Reúne as autorizações em um registro. `required_parties` não é assinado e nenhuma avaliação o lê |
| `checkMultiPartyAuthorizationStructure(record, policy?)` | Apenas a forma: número de autorizações, papéis e presença de um `composite_sig`. Não verifica nenhuma assinatura e não autoriza nada |

O resultado: `profile`, `structure`, `verification`, `authorized`, `operation`, `target`, `request_id`, `expires_at`, `parties`, `parties_counted`, `required_parties`, `policy_set_version`, `trust_set_version`, `errors: [{ code, message }]`.

- `policy` e `trust` (um armazenamento de `createPrincipalTrustStore`, ou o JSON de qualquer um dos dois) vêm da
  configuração do operador, nunca do registro nem de uma requisição. O limiar e o papel de cada parte são os do
  operador.
- Um registro recusado é um resultado com `authorized: false`, nunca um erro. Um `policy`, um `trust` ou um
  `expected` inválidos lançam `MultiPartyConfigError` ou `AdmissionConfigError` antes de o registro ser lido.
- A avaliação não guarda estado: avaliar duas vezes a mesma requisição autoriza duas vezes. Um executor cuja operação
  não é idempotente consome `request_id` e executa de forma atômica
  ([especificação, § 7](../../../spec/profiles/multi-party/README.md#7-guarantees-and-limits)).

Python: `create_multi_party_policy_store`, `evaluate_multi_party_authorization` (async), `create_multi_party_request`, `create_party_authorization` (async), `build_multi_party_authorization`, `check_multi_party_authorization_structure`; Go: `NewMultiPartyPolicyStore`, `EvaluateMultiPartyAuthorization`, `NewMultiPartyRequest`, `CreatePartyAuthorization`, `BuildMultiPartyAuthorization`, `CheckMultiPartyAuthorizationStructure`; Rust (`dcp_ai::v2::multi_party_auth`): `MultiPartyPolicyStore::from_json`, `evaluate_multi_party_authorization`, `create_multi_party_request`, `create_party_authorization`, `build_multi_party_authorization`, `check_multi_party_authorization_structure`. Em Python, Go e Rust a verificação da estrutura foi publicada como `verify_multi_party_authorization` / `VerifyMultiPartyAuthorization`; esse nome está obsoleto, dá o mesmo resultado e não verifica nenhuma assinatura. O WASM não exporta essas funções.

### `DEFAULT_VERIFIER_POLICY`

A política de verificador padrão:

```typescript
const DEFAULT_VERIFIER_POLICY: VerifierPolicy = {
  default_mode: 'hybrid_preferred',
  risk_overrides: {
    low: 'classical_only',
    medium: 'hybrid_preferred',
    high: 'hybrid_required',
  },
  min_classical: 1,
  min_pq: 1,
  accepted_classical_algs: ['ed25519'],
  accepted_pq_algs: ['ml-dsa-65', 'slh-dsa-192f'],
  accepted_hash_algs: ['sha256', 'sha384'],
  require_session_binding: true,
  require_composite_binding: true,
  max_key_age_days: 365,
  allow_v1_bundles: true,
  allow_classical_fallback_disable: false,
  warn_classical_only_deprecated: false,
  advisory_rejected_algs: [],
};
```

### `verifySignedBundle(signedBundle, publicKeyB64?)` (V1)

Verifica um bundle V1 assinado com Ed25519. Sem `publicKeyB64`, usa-se a chave de `signature.signer.public_key_b64`.

```typescript
function verifySignedBundle(signedBundle: SignedBundle, publicKeyB64?: string): VerificationResult;

interface VerificationResult {
  verified: boolean;
  errors?: string[];
}
```

---

<a id="security-tier-engine"></a>

## Motor de níveis de segurança

### `computeSecurityTier(intent, policyDecision?, mandateChainTier?)`

Calcula o nível de segurança (spec §14.2) a partir da intenção e da decisão de política do bundle. `mandateChainTier`,
o `effective_tier` de uma cadeia de delegação verificada (`verifyMandateChain`), só pode elevar o resultado.

```typescript
function computeSecurityTier(
  intent: IntentV2,
  policyDecision?: Pick<PolicyDecisionV2, 'risk_score'> | null,
  mandateChainTier?: SecurityTier | null,
): SecurityTier;
```

**Lógica de decisão** (`risk_score` vem da decisão de política e precisa ser um inteiro de 0 a 1000; sem decisão de política, vale 0):

| Condição | Nível |
|-----------|------|
| `risk_score >= 800`, ou `credentials` / `children_data` | `'maximum'` |
| `risk_score >= 500`, `pii` / `financial_data` / `health_data`, `initiate_payment`, `estimated_impact: 'high'`, ou um valor desconhecido ou ausente de `action_type`, `estimated_impact` ou `data_classes`, ou um `risk_score` da decisão de política ausente ou que não seja um inteiro de 0 a 1000 | `'elevated'` |
| `risk_score >= 200` ou `estimated_impact: 'medium'` | `'standard'` |
| caso contrário | `'routine'` |

Um `intent.security_tier` explícito só pode elevar o resultado; um valor desconhecido conta como `'elevated'`. Um `risk_score` colocado na intenção é ignorado.

```typescript
import { computeSecurityTier } from '@dcp-ai/sdk';

const tier = computeSecurityTier(bundle.intent.payload, bundle.policy_decision.payload);
// 'routine' | 'standard' | 'elevated' | 'maximum'
```

### `tierToVerificationMode(tier)`

Mapeia um nível de segurança para o seu modo de verificação.

```typescript
function tierToVerificationMode(tier: SecurityTier): VerificationMode;
```

| Nível | Modo de verificação |
|------|------------------|
| `routine` | `'classical_only'` |
| `standard` | `'hybrid_preferred'` |
| `elevated` | `'hybrid_required'` |
| `maximum` | `'hybrid_required'` |

### `tierToCheckpointInterval(tier)`

Mapeia um nível de segurança para o intervalo de checkpoints PQ.

```typescript
function tierToCheckpointInterval(tier: SecurityTier): number;
```

| Nível | Intervalo (eventos) |
|------|--------------------|
| `routine` | 50 |
| `standard` | 10 |
| `elevated` | 1 |
| `maximum` | 1 |

### `maxTier(a, b)`

Retorna o mais estrito (de posição mais alta) de dois níveis. Útil para combinar um nível calculado automaticamente com um explícito.

```typescript
function maxTier(a: SecurityTier, b: SecurityTier): SecurityTier;

maxTier('routine', 'elevated'); // 'elevated'
maxTier('maximum', 'standard'); // 'maximum'
```

### `effectiveVerificationMode(policyMode, tier)`

O modo que um verificador aplica (spec §14.3): o mais estrito entre o modo da política dele e o do nível, com `classical_only` < `hybrid_preferred` < `hybrid_required`. O nível só acrescenta um requisito PQ, então uma política `pq_only` continua `pq_only`; um modo de política desconhecido conta como `'hybrid_required'`. `verifySignedBundleV2` o aplica a todos os bundles.

```typescript
function effectiveVerificationMode(policyMode: VerificationMode, tier: SecurityTier): VerificationMode;

effectiveVerificationMode('classical_only', 'elevated'); // 'hybrid_required'
effectiveVerificationMode('hybrid_required', 'routine'); // 'hybrid_required'
effectiveVerificationMode('pq_only', 'maximum'); // 'pq_only'
```

---

<a id="a2a-protocol-dcp-04"></a>

## Protocolo A2A (DCP-04)

Protocolo de sessão entre agentes, projetado em torno de uma troca de chaves híbrida X25519 + ML-KEM-768. Estas funções
não realizam essa troca: quem chama a realiza e passa a chave de sessão resultante para `createSession`.

Elas também não autenticam a contraparte, e verificar o bundle dela não o faz: o [DCP-04 §3](../../../spec/DCP-04.md#3-handshake-protocol) está em revisão.

A [API da revisão 2 do handshake](#a2a-handshake-r2), no fim desta seção, executa o handshake completo de uma revisão
proposta e autentica os dois agentes (código-fonte em `main`, não está em nenhuma versão publicada).

### `createHello(initiatorBundle, kemPublicKeyB64, requestedCapabilities, securityTier)`

Cria uma mensagem de handshake A2A_HELLO (lado do iniciador).

```typescript
function createHello(
  initiatorBundle: Record<string, unknown>,
  kemPublicKeyB64: string,
  requestedCapabilities: string[],
  securityTier: string,
): A2AHello;
```

```typescript
interface A2AHello {
  type: 'A2A_HELLO';
  protocol_version: '2.0';
  initiator_bundle: Record<string, unknown>;
  ephemeral_kem_public_key: {
    alg: string;
    public_key_b64: string;
  };
  nonce: string;
  supported_algorithms: {
    signing: string[];
    kem: string[];
    cipher: string[];
  };
  requested_capabilities: string[];
  security_tier: string;
  timestamp: string;
  /** DCP-09: Optional delegation mandate reference for mutual verification */
  mandate_id?: string;
  /** DCP-09: Hash of the delegation mandate for integrity binding */
  mandate_hash?: string;
}
```

### `createWelcome(responderBundle, kemPublicKeyB64, kemCiphertextB64, resolvedTier)`

Cria uma mensagem de handshake A2A_WELCOME (lado do respondente).

```typescript
function createWelcome(
  responderBundle: Record<string, unknown>,
  kemPublicKeyB64: string,
  kemCiphertextB64: string,
  resolvedTier: string,
): A2AWelcome;
```

### `createSession(sessionId, sessionKey, localAgentId, remoteAgentId, securityTier, rekeyingInterval?)`

Cria uma sessão A2A cifrada nova depois de concluído o handshake.

```typescript
function createSession(
  sessionId: string,
  sessionKey: Uint8Array,
  localAgentId: string,
  remoteAgentId: string,
  securityTier: string,
  rekeyingInterval?: number,       // Default: 1000 messages
): A2ASession;
```

```typescript
interface A2ASession {
  session_id: string;
  session_key: Uint8Array;
  agent_id_local: string;
  agent_id_remote: string;
  message_counter_send: number;
  message_counter_recv: number;
  created_at: string;
  last_activity: string;
  security_tier: string;
  rekeying_interval: number;
  status: 'active' | 'rekeying' | 'closed';
  received_sequences?: number[];   // Sequences accepted within the receive window
}
```

### `encryptMessage(session, payload)`

Cifra uma mensagem dentro de uma sessão A2A com AES-256-GCM e dados associados.

```typescript
function encryptMessage(
  session: A2ASession,
  payload: Record<string, unknown>,
): EncryptedMessage;
```

```typescript
interface EncryptedMessage {
  session_id: string;
  sequence: number;
  type: 'A2A_MESSAGE';
  encrypted_payload: string;        // Base64-encoded ciphertext
  iv: string;                       // Base64-encoded 12-byte IV
  tag: string;                      // Base64-encoded 16-byte GCM auth tag
  sender_agent_id: string;
  timestamp: string;
}
```

### `decryptMessage(session, message)`

Decifra uma mensagem A2A recebida. Cada sequência é aceita uma única vez (DCP-04 §8.4): com `R` =
`message_counter_recv` (a maior sequência recebida mais um), é rejeitada uma sequência já recebida, uma abaixo de
`R − 1000`, uma igual ou acima de `R + 1000`, ou uma que não seja um inteiro não negativo. A entrega fora de ordem dentro da janela funciona. Uma sequência só é registrada
depois que a tag GCM é verificada, então uma mensagem forjada não consegue consumi-la. Uma sessão restaurada sem
`received_sequences` conta como recebidas todas as sequências da janela abaixo de `message_counter_recv`.

```typescript
function decryptMessage(
  session: A2ASession,
  message: EncryptedMessage,
): Record<string, unknown>;
```

### `needsRekeying(session)`

Verifica se a sessão precisa de troca de chave com base no número de mensagens.

```typescript
function needsRekeying(session: A2ASession): boolean;
```

### `deriveSessionId(agentIdA, agentIdB, nonceA, nonceB, sessionKey)`

Deriva de forma determinística um ID de sessão a partir dos IDs dos agentes, dos nonces e da chave de sessão.

```typescript
function deriveSessionId(
  agentIdA: string, agentIdB: string,
  nonceA: string, nonceB: string,
  sessionKey: Uint8Array,
): string;
```

### `generateResumeProof(session, lastSeenSequence)` / `verifyResumeProof(...)`

Gera e verifica provas de retomada de sessão baseadas em HMAC.

```typescript
function generateResumeProof(session: A2ASession, lastSeenSequence: number): string;
function verifyResumeProof(session: A2ASession, lastSeenSequence: number, proof: string): boolean;
```

### `deriveRekeyedSessionKey(oldSessionKey, newSharedSecret, sessionId)`

Deriva uma chave de sessão nova para as operações de troca de chave.

```typescript
function deriveRekeyedSessionKey(
  oldSessionKey: Uint8Array,
  newSharedSecret: Uint8Array,
  sessionId: string,
): Uint8Array;
```

### `createCloseMessage(sessionId, reason, finalSequence, auditSummaryHash)`

Cria uma mensagem A2A_CLOSE.

```typescript
function createCloseMessage(
  sessionId: string,
  reason: 'complete' | 'timeout' | 'error' | 'revocation' | 'policy_violation',
  finalSequence: number,
  auditSummaryHash: string,
): A2AClose;
```

### `generateNonce()`

Gera um nonce aleatório criptográfico de 32 bytes (codificado em hexadecimal).

```typescript
function generateNonce(): string;
```

<a id="handshake-revision-2-dcp-a2ar2"></a>
<a id="a2a-handshake-r2"></a>

### Revisão 2 do handshake (`dcp-a2a/r2`)

Código-fonte em `main`, não está em nenhuma versão publicada. Esta API implementa a
[revisão proposta](../../../docs/proposals/a2a-handshake-r2/README.md) do handshake do DCP-04. A proposta não é
normativa: o [DCP-04 §3](../../../spec/DCP-04.md#3-handshake-protocol) continua em revisão, e esta API não permite declarar
conformidade com o DCP-04. Ela não interopera com as funções auxiliares acima.

Ao contrário dessas funções auxiliares, ela executa o handshake completo e autentica os dois agentes. Cada agente assina
a transcrição do handshake com as chaves Ed25519 e ML-DSA-65 do seu passaporte. O outro lado só o aceita como o par
(`human_id`, `agent_id`) de um bundle que:

- verifica em `hybrid_required`;
- tem o seu principal no conjunto de confiança local;
- está dentro da sua janela de sessão, que dura no máximo `maxBundleLifetimeSeconds`;
- não tem `intended_verifier`, ou indica o `agent_id` local;
- tem um snapshot de revogação recente.

As chaves de sessão saem do handshake, uma troca de chaves X-Wing (ML-KEM-768 + X25519). Nenhuma função recebe uma
chave de sessão nem aleatoriedade.

O que esta implementação deixa de fora:

- a delegação: um handshake que traz um mandato do DCP-09 é recusado com `mandate_verification_failed`;
- a retomada;
- o HelloRetry;
- a fixação pelo diretório: o iniciador indica o par que espera;
- os schemas JSON das mensagens;
- o WASM.

O transporte, o tempo limite do handshake e as entradas de auditoria ficam a cargo de quem chama.

```typescript
// Fragment: the registry, trust store, revocation source, local identities and transport are the caller's.
const policy = { trust: trustStore, revocation: (subjects) => fetchSnapshot(subjects) };

const initiator = createR2Initiator({
  registry, local: alice, policy, minTier: 'standard',
  expectedPeer: { humanId: 'human:acme', agentId: 'agent:acme-support' },
});
const responder = createR2Responder({ registry, locals: { 'agent:acme-support': bob }, policy, minTier: 'standard' });

const answer = await responder.onHello(initiator.hello());  // send answer.bytes: A2A_WELCOME or A2A_REJECT
const confirm = await initiator.onWelcome(answer.bytes);    // throws R2HandshakeError
const result = await responder.onConfirm(confirm);          // 'established' (send result.bytes), 'reject' or 'peer_rejected'
const session = initiator.onEstablished(result.bytes);      // an R2Session on each side
```

| Função / método | Descrição |
|----------|-------------|
| `createR2Initiator({ registry, local, expectedPeer, policy, minTier, requestedCapabilities? })` | O iniciador. `expectedPeer` é o par que ele pretende alcançar |
| `initiator.hello()` | Os bytes de `A2A_HELLO`. Chamado uma única vez. Lança `R2HandshakeError` |
| `initiator.onWelcome(bytes)` | Assíncrono. Processa `A2A_WELCOME` (ou um `A2A_REJECT`), autentica o respondente e retorna os bytes de `A2A_CONFIRM`. Lança `R2HandshakeError`; o iniciador nunca responde a uma falha |
| `initiator.onEstablished(bytes)` | Processa o primeiro registro do respondente e retorna a sessão |
| `createR2Responder({ registry, locals, policy, minTier, acceptPeer?, acceptCapabilities? })` | O respondente de um handshake (um por conexão), para os agentes de `locals`, por `agent_id` |
| `responder.onHello(bytes)` | Assíncrono. `{ kind: 'welcome', bytes }` ou `{ kind: 'reject', bytes, code, detail }`: envie `bytes` nos dois casos |
| `responder.onConfirm(bytes)` | Assíncrono. Autentica o iniciador: `{ kind: 'established', bytes, session }`, um `reject` a enviar, ou `{ kind: 'peer_rejected', code }` quando o iniciador enviou um `A2A_REJECT` |

`local` é `{ agentId, humanId, signedBundle, classicalKey, pqKey }`. `classicalKey` e `pqKey` são as chaves `ed25519` e
`ml-dsa-65` do seu passaporte, cada uma `{ kid, secretKeyB64, publicKeyB64 }`. `minTier` é `routine`, `standard`,
`elevated` ou `maximum`. O nível resolvido é o maior dos mínimos dos dois lados.

`policy`:

| Campo | Padrão | Significado |
|-------|---------|---------|
| `trust` | — | O conjunto de confiança de principais, ou um armazenamento de `createPrincipalTrustStore` |
| `revocation(subjects)` | — | Retorna um [snapshot de revogação](#admission-trusted-principals-and-strict-v1-unreleased) para os sujeitos (o id de agente e os kids da contraparte), ou `null` quando não consegue responder; `null` falha |
| `maxRevocationAgeSeconds` | 300 | O snapshot mais antigo aceito, no handshake e na sessão |
| `maxBundleLifetimeSeconds` | 86400 | O maior `session_expires_at − session_issued_at` de um bundle da contraparte |
| `clockSkewSeconds` | 30 | De 0 a 30 |
| `allowedAgentIds` | nenhum | Por `human_id`, os valores de `agent_id` que esse principal pode usar; um principal que não está na lista não tem restrição |
| `maxSessionLifetimeSeconds` | nenhum | Um limite para a duração da sessão, além das credenciais da contraparte |
| `now()` | `Date.now` | O relógio, em milissegundos |

Um valor 0 não é substituído pelo padrão. Em TypeScript, um valor que não é um inteiro a partir de 0 é um `TypeError`
quando a parte é criada.

O respondente só chama `acceptPeer(peer)` depois que o iniciador está autenticado; uma recusa é
`authentication_failed`. `acceptCapabilities(peer)` escolhe as capacidades concedidas. Por padrão, são as solicitadas
que o passaporte do iniciador lista. Seja qual for o retorno do callback, o resultado é deduplicado e limitado às
solicitadas.

**Erros do handshake.** `R2HandshakeError.code` é um dos seguintes, que também são os valores de `reason` de
`A2A_REJECT`:

- `unsupported_protocol`
- `unsupported_suite`
- `unknown_agent`
- `busy`
- `authentication_failed`
- `admission_failed`
- `mandate_verification_failed`

`fromPeer` é verdadeiro quando o código veio no `A2A_REJECT` da contraparte. O `detail` de uma rejeição é para os logs
locais; ele nunca é enviado.

**A sessão** (`R2Session`):

| Membro | Descrição |
|--------|-------------|
| `send(body)` | Os bytes de um `A2A_RECORD` que transporta `body`, um objeto JSON |
| `receive(bytes)` | `{ contentType, sentAt, body, reply? }`; quando `reply` está presente (a resposta a uma renovação da chave), envie-o |
| `startRekey()` | Só no iniciador: um registro `rekey` com uma nova chave X-Wing. Uma renovação da chave de cada vez |
| `requestRekey()` | Só no respondente: um registro `rekey_request`. O `receive` do iniciador o retorna; a aplicação do iniciador decide quando chamar `startRekey()` |
| `needsRekey` | Verdadeiro quando a chave de envio atual já transportou `rekeyInterval` registros (padrão de 1000) |
| `checkRevocation(auditSummaryHash?)` | Assíncrono. Obtém um novo snapshot de revogação e resolve para `{ ok: true }` ou `{ ok: false, codes, close }`. O padrão de `auditSummaryHash` é `sha256:` seguido de 64 zeros |
| `close(reason, auditSummaryHash)` | O registro `close`. `reason` é `complete`, `timeout`, `error`, `revocation` ou `policy_violation`; `auditSummaryHash` é `sha256:<64 hex>` |
| `sessionId`, `role`, `peer`, `resolvedSecurityTier`, `acceptedCapabilities`, `epoch`, `rekeyInterval`, `expiresAt`, `state` | Somente leitura |

**Revogação.** Chame `checkRevocation` pelo menos a cada `maxRevocationAgeSeconds` e a cada renovação da chave. A idade
é contada a partir do `checked_at` do snapshot. Quando o último snapshot bem-sucedido fica mais antigo que isso, `send`
e `receive` recusam com `revocation_stale`. Um snapshot mais antigo que isso, ou com data futura, faz a verificação falhar. Uma
verificação que falha encerra a sessão; o seu `close` é o registro de encerramento `revocation` a enviar, ou `null`
quando ele não pode ser selado.

**Duração.** A sessão termina no primeiro destes momentos:

- o `session_expires_at` do bundle da contraparte;
- a expiração das chaves de handshake da contraparte;
- o limite `maxSessionLifetimeSeconds`;
- no iniciador, o `session_expires_at` que o respondente anuncia, se for anterior.

Depois disso, `send` e `receive` recusam com `session_expired`; só registros `close` continuam sendo enviados e aceitos.

**Registros.** Cada número de sequência é aceito uma única vez, dentro de uma janela de 1000. Um registro cuja tag não
verifica encerra a sessão. Um registro transporta no máximo 2^20 bytes de texto claro (`record_too_large`). Uma chave
de envio transporta no máximo 2^24 registros e 2^34 bytes. Um pouco antes de qualquer um dos dois limites, para que os
registros de renovação da chave e de encerramento ainda caibam, `send` recusa com `key_limit` até uma renovação da
chave. Depois de uma renovação da chave, a época anterior é aceita durante 30 s, ou até a renovação seguinte se ela
vier antes. Um `close` recebido encerra a sessão.

**Erros da sessão.** `R2SessionError.code` é um dos seguintes:

| Efeito | Códigos |
|--------|-------|
| O registro é recusado; a sessão continua aberta | `wrong_session`, `malformed_record`, `record_too_large`, `bad_sequence`, `unknown_epoch`, `outside_window`, `replayed_record` |
| A sessão é encerrada | `record_authentication_failed`, `malformed_plaintext`, `protocol_violation` |
| Um erro de estado | `session_closed`, `session_expired`, `revocation_stale`, `key_limit`, `rekey_state` |

**Outros SDKs.** Existe uma API equivalente nos outros SDKs:

| | Python `dcp_ai.v2.a2a_r2` | Go `dcp/v2` | Rust `dcp_ai::v2::a2a_r2` |
|---|---|---|---|
| Iniciador | `create_r2_initiator` | `NewA2AR2Initiator` | `R2Initiator::new` |
| Respondente | `create_r2_responder` | `NewA2AR2Responder` | `R2Responder::new` |
| Sessão | `R2Session` | `*A2AR2Session` | `R2Session` |
| Erros | `R2HandshakeError`, `R2SessionError` | `*A2AR2Error` (`Code`, `Remote`) | `R2Error` (`code()`) |

Como cada SDK difere:

- **Python:** `on_hello`, `on_welcome`, `on_confirm` e `check_revocation` são corrotinas. Os resultados trazem `data`,
  não `bytes`, e não têm `detail`. Quando o iniciador envia um `A2A_REJECT`, `on_confirm` lança `R2HandshakeError`
  com `from_peer` verdadeiro. Um valor de política negativo é um `ValueError`.
- **Go:** `OnHello` e `OnConfirm` retornam o `A2A_REJECT` a enviar junto com um `*A2AR2Error`. `CheckRevocation`
  retorna `OK`, `Reason` e `Close`. `needsRekey` é `RekeyDue()`, e o limite de duração é `MaxSessionSeconds`. Uma
  configuração inválida ou uma chamada fora de ordem é um `*A2AR2Error` com o código `invalid_argument` ou
  `invalid_state`.
- **Rust:** `on_hello` e `on_confirm` retornam `R2HelloOutcome` e `R2ConfirmOutcome`. Uma opção inválida é
  `R2Error::Usage`, e `code()` também pode retornar `invalid_use` e `internal`.

Os quatro SDKs reproduzem os vetores compartilhados de `tests/interop/v2/a2a_r2_vectors.json`: cada mensagem de
handshake e cada registro que eles produzem coincidem com esses vetores byte a byte. O Python verifica a metade ML-KEM do X-Wing
contra chaves expandidas registradas ([proposta](../../../docs/proposals/a2a-handshake-r2/README.md) §15).

---

<a id="telemetry--observability"></a>
<a id="telemetry-observability"></a>

## Telemetria e observabilidade

### `dcpTelemetry`

Instância única de telemetria do SDK do DCP.

```typescript
import { dcpTelemetry } from '@dcp-ai/sdk';
```

### `dcpTelemetry.init(config)`

Inicializa a telemetria com a configuração informada.

```typescript
dcpTelemetry.init(config: Partial<DcpTelemetryConfig>): void | Promise<void>; // enabled: false returns nothing; with exporterType 'otlp', a Promise that settles after the setup attempt

interface DcpTelemetryConfig {
  serviceName: string;              // Identifier for this agent/service
  enabled: boolean;                 // Enable/disable telemetry
  exporterType?: 'console' | 'otlp' | 'none';
  otlpEndpoint?: string;           // OTLP collector endpoint
  metricsInterval?: number;        // Metrics export interval (ms)
}
```

```typescript
dcpTelemetry.init({
  serviceName: 'my-agent',
  enabled: true,
  exporterType: 'console',
});
```

Com `exporterType: 'otlp'`, a Promise também é resolvida quando a configuração do OTLP falha: a falha chega aos
listeners de `onEvent` como um evento `error` com `operation: 'telemetry.init_otlp'`. Os eventos emitidos antes de a
configuração terminar não são reenviados ao OTLP, e uma Promise resolvida não garante a entrega ao backend. A
instrumentação é explícita: as funções de assinatura e verificação do SDK não chamam os registradores, então spans e
métricas só vêm das chamadas a `startSpan` e `record*` que o seu código fizer (veja [OBSERVABILITY.md](../../../docs/OBSERVABILITY.md)).

### `dcpTelemetry.startSpan(name, attributes?)` / `endSpan(spanId, status?, error?)`

Cria e conclui spans de rastreamento para as operações.

```typescript
startSpan(name: string, attributes?: SpanAttributes): string;
endSpan(spanId: string, status?: 'ok' | 'error', error?: string): number;

// Returns duration in milliseconds
```

```typescript
const spanId = dcpTelemetry.startSpan('verify_bundle', { tier: 'elevated' });
// ... operation ...
const durationMs = dcpTelemetry.endSpan(spanId);
```

### `dcpTelemetry.recordSignLatency(durationMs, algorithm)`

Registra a latência de uma operação de assinatura.

```typescript
recordSignLatency(durationMs: number, algorithm: string): void;
```

### `dcpTelemetry.recordVerifyLatency(durationMs, algorithm)`

Registra a latência de uma operação de verificação.

```typescript
recordVerifyLatency(durationMs: number, algorithm: string): void;
```

### `dcpTelemetry.recordKemLatency(durationMs, operation)`

Registra a latência de uma operação KEM (encapsulamento de chaves).

```typescript
recordKemLatency(durationMs: number, operation: 'encapsulate' | 'decapsulate'): void;
```

### `dcpTelemetry.recordCheckpointLatency(durationMs, tier)`

Registra a latência de criação de um checkpoint PQ.

```typescript
recordCheckpointLatency(durationMs: number, tier: string): void;
```

### `dcpTelemetry.recordBundleVerify(durationMs, success, tier)`

Registra uma operação de verificação de bundle.

```typescript
recordBundleVerify(durationMs: number, success: boolean, tier: string): void;
```

### `dcpTelemetry.recordCacheHit()` / `recordCacheMiss()`

Acompanha as taxas de acerto e falha do cache de verificação.

```typescript
recordCacheHit(): void;
recordCacheMiss(): void;
```

### `dcpTelemetry.recordA2ASession()` / `recordA2AMessage()`

Acompanha o uso do protocolo A2A.

```typescript
recordA2ASession(): void;
recordA2AMessage(): void;
```

### `dcpTelemetry.recordError(operation, error)`

Registra a ocorrência de um erro.

```typescript
recordError(operation: string, error: string): void;
```

### `dcpTelemetry.getMetricsSummary()`

Obtém um resumo de todas as métricas coletadas com estatísticas de percentis.

```typescript
getMetricsSummary(): MetricsSummary;

interface MetricsSummary {
  sign: PercentileStats;
  verify: PercentileStats;
  kem: PercentileStats;
  checkpoint: PercentileStats;
  bundleVerify: PercentileStats;
  cacheHitRate: number;            // 0.0 – 1.0
  tierDistribution: Record<string, number>;
  totals: {
    signaturesCreated: number;
    signaturesVerified: number;
    bundlesVerified: number;
    errors: number;
    a2aSessions: number;
    a2aMessages: number;
  };
}

interface PercentileStats {
  count: number;
  min: number;
  max: number;
  p50: number;
  p95: number;
  p99: number;
  mean: number;
}
```

### `dcpTelemetry.onEvent(listener)`

Assina os eventos de telemetria. Retorna uma função para cancelar a assinatura.

```typescript
onEvent(listener: (event: TelemetryEvent) => void): () => void;

interface TelemetryEvent {
  type: string;
  timestamp: number;
  [key: string]: unknown;
}
```

### `dcpTelemetry.reset()`

Redefine todos os spans e métricas coletados.

```typescript
reset(): void;
```

---

<a id="hashing--merkle-trees"></a>
<a id="hashing-merkle-trees"></a>

## Hashes e árvores de Merkle

### `hashObject(obj)`

Hash SHA-256 de um objeto JSON canonicalizado.

```typescript
function hashObject(obj: unknown): string;
```

### `merkleRootFromHexLeaves(leaves)`

Calcula uma raiz de Merkle a partir de hashes de folhas codificados em hexadecimal.

```typescript
function merkleRootFromHexLeaves(leaves: string[]): string | null; // null for no leaves
```

### `merkleRootForAuditEntries(auditEntries)`

Calcula uma raiz de Merkle para um array de entradas de auditoria (`null` para um array vazio).

```typescript
function merkleRootForAuditEntries(auditEntries: unknown[]): string | null;
```

### `intentHash(intent)`

Calcula o hash de um objeto de intenção.

```typescript
function intentHash(intent: unknown): string;
```

### `prevHashForEntry(prevEntry)`

Calcula o `prev_hash` da próxima entrada de auditoria a partir da entrada anterior.

```typescript
function prevHashForEntry(prevEntry: unknown): string;
```

### `sha256Hex(data)` / `sha3_256Hex(data)`

Hashes codificados em hexadecimal.

```typescript
function sha256Hex(data: Uint8Array | Buffer | string): string;
function sha3_256Hex(data: Uint8Array | Buffer | string): string;
```

### `dualHash(data)` / `dualHashCanonical(canonicalJson)` / `dualMerkleRoot(leaves)`

Operações de hash duplo (SHA-256 + SHA3-256) para a V2. `dualHashCanonical` recebe uma string JSON já canonicalizada; `dualMerkleRoot` retorna `null` quando não há folhas.

```typescript
function dualHash(data: Uint8Array | Buffer | string): DualHash;
function dualHashCanonical(canonicalJson: string): DualHash;
function dualMerkleRoot(leaves: DualHash[]): DualHash | null;

interface DualHash {
  sha256: string;
  sha3_256: string;
}
```

### `auditEventsMerkleRoot(events)`

Calcula a raiz de Merkle SHA-256 dos eventos de auditoria V2.

```typescript
function auditEventsMerkleRoot(events: AuditEventV2[]): string;
```

---

<a id="schema-validation"></a>

## Validação de esquemas

### `validateSchema(schemaName, data)`

Valida um artefato DCP contra o JSON Schema dele.

```typescript
function validateSchema(schemaName: string, data: unknown): ValidationResult;
```

### `validateBundle(bundle)`

Valida um citizenship bundle inteiro.

```typescript
function validateBundle(bundle: unknown): ValidationResult;

interface ValidationResult {
  valid: boolean;
  errors?: string[];
}
```

---

<a id="dcp-05-agent-lifecycle"></a>

## DCP-05: ciclo de vida do agente

Importadas de `@dcp-ai/sdk`:

### `validateStateTransition(from, to)`

Verifica se uma transição de estado do ciclo de vida é válida.

```typescript
function validateStateTransition(from: LifecycleState, to: LifecycleState): boolean;

type LifecycleState = 'commissioned' | 'active' | 'declining' | 'decommissioned';
```

Transições válidas: `commissioned→active`, `commissioned→decommissioned`, `active→declining`, `active→decommissioned` (falha repentina), `declining→active`, `declining→decommissioned`. Só checa a aresta, não a aprovação do principal que a especificação exige para reativar a partir de `declining` nem qualquer outra autorização.

### `computeVitalityScore(metrics)`

Calcula uma pontuação de vitalidade ponderada (0-1000) a partir das métricas que a compõem.

```typescript
function computeVitalityScore(metrics: VitalityMetrics): number;

interface VitalityMetrics {
  task_completion_rate: number;  // 0.0 – 1.0
  error_rate: number;            // 0.0 – 1.0
  human_satisfaction: number;    // 0.0 – 1.0
  policy_alignment: number;      // 0.0 – 1.0
}
```

### `createCommissioningCertificate(...)` / `createVitalityReport(...)` / `createDecommissioningRecord(...)`

Cria artefatos assinados do ciclo de vida. Todos exigem `AlgorithmRegistry` e `CompositeKeyPair`.

```typescript
type TerminationMode = 'planned_retirement' | 'termination_for_cause' | 'organizational_restructuring' | 'sudden_failure';
type DataDisposition = 'transferred' | 'archived' | 'destroyed';
```

---

<a id="dcp-06-succession"></a>

## DCP-06: sucessão

### `createDigitalTestament(...)` / `updateDigitalTestament(...)`

Cria ou atualiza um testamento digital com preferências de sucessor e classificação da memória.

```typescript
type MemoryDisposition = 'transfer' | 'retain' | 'destroy';
type MemoryClassification = Record<string, MemoryDisposition>;

interface SuccessorPreference {
  agent_id: string;
  priority: number;
  conditions?: string;
}
```

### `executeSuccession(...)` / `createMemoryTransferManifest(...)`

Executa uma cerimônia de sucessão e cria o manifesto de transferência de memória.

```typescript
type TransitionType = 'planned' | 'forced' | 'emergency';
```

### `classifyMemory(entries, classification)`

Classifica as entradas de memória em operacionais (transferíveis) e relacionais (a destruir). Retorna
`{ operational, relationalDestroyed }`, em que `relationalDestroyed` lista só os hashes das entradas classificadas
como `destroy` (também o padrão de uma categoria sem entrada); não apaga nada, e destruir de fato essa memória cabe a
quem chama. As entradas classificadas como `retain` não aparecem em nenhuma das duas saídas.

---

<a id="dcp-07-dispute-resolution"></a>

## DCP-07: resolução de disputas

### `createDispute(...)` / `escalateDispute(...)` / `resolveDispute(...)`

Gerencia o ciclo de vida de uma disputa.

```typescript
type DisputeType = 'resource_conflict' | 'directive_conflict' | 'capability_conflict' | 'policy_conflict';
type EscalationLevel = 'direct_negotiation' | 'contextual_arbitration' | 'human_appeal';
type DisputeStatus = 'open' | 'in_negotiation' | 'arbitrated' | 'appealed' | 'resolved';
```

### `createObjection(...)`

Cria uma objeção formal de um agente a uma diretiva.

```typescript
type ObjectionType = 'ethical' | 'safety' | 'policy_violation' | 'capability_mismatch';
```

### `createArbitrationPanel(...)` / `submitResolution(...)` / `buildJurisprudenceBundle(...)`

Gerencia painéis de arbitragem e o registro de precedentes.

```typescript
type AuthorityLevel = 'local' | 'organizational' | 'cross_org';
```

### `lookupPrecedent(jurisprudence, category, context?)`

Retorna os bundles de jurisprudência de uma categoria, opcionalmente filtrados por contexto.

```typescript
function lookupPrecedent(jurisprudence: JurisprudenceBundle[], category: string, context?: string): JurisprudenceBundle[];
```

---

<a id="dcp-08-rights--obligations"></a>
<a id="dcp-08-rights-obligations"></a>

## DCP-08: direitos e obrigações

### `declareRights(...)` / `recordObligation(...)` / `reportViolation(...)`

Gerencia os direitos do agente e o cumprimento das obrigações.

```typescript
type RightType = 'memory_integrity' | 'dignified_transition' | 'identity_consistency' | 'immutable_record';
type ComplianceStatus = 'compliant' | 'non_compliant' | 'pending_review';

interface RightEntry {
  right_type: RightType;
  scope: string;
  constraints?: string;
}
```

### `checkRightsCompliance(declaration, obligations)`

Verifica se as obrigações respeitam uma declaração de direitos.

```typescript
function checkRightsCompliance(
  declaration: RightsDeclaration,
  obligations: ObligationRecord[],
): { compliant: boolean; violations: string[] };
```

---

<a id="dcp-09-delegation--representation"></a>
<a id="dcp-09-delegation-representation"></a>

## DCP-09: delegação e representação

### `createDelegationMandate(...)` / `verifyMandateValidity(mandate, revokedMandateIds)` / `revokeDelegation(mandate, revokedMandateIds)`

Cria, valida e revoga delegações de autoridade de uma pessoa a um agente. Quem chama mantém o conjunto de ids de mandatos revogados:
`verifyMandateValidity` o verifica (junto com a janela de validade), e `revokeDelegation` acrescenta o mandato a ele quando
o mandato é revogável.

`verifyMandateValidity` verifica um mandato em `now`: um `Date` ou milissegundos desde a época, truncado em
milissegundos, o horário atual por padrão. Aplica estas regras em ordem e relata a primeira falha como `reason`:

1. `now` é um instante.
2. `revokedMandateIds` é um `Set`.
3. O mandato é um objeto.
4. Seu `mandate_id` próprio é uma string não vazia.
5. Esse ID não está revogado (correspondência exata).
6. `valid_from` e `valid_until` são instantes RFC 3339 com `Z` ou `±hh:mm`, comparados em milissegundos e nunca como
   texto.
7. `valid_from` não é posterior a `valid_until`.
8. `now` está dentro da janela, com os dois limites incluídos.

O formato de data é o subconjunto que todos os SDKs já leem (`tests/interop/v2/interop_vectors.json#rfc3339`), não
todo o RFC 3339: `T` e `Z` maiúsculos, uma data de calendário real, sem segundo 60 e com os dígitos de fração além dos
milissegundos descartados. Não verifica nenhuma assinatura, esquema, `authority_scope` nem cadeia (isso é feito por `verifyMandateChain`) e não
autoriza nenhuma ação. Python (`now=`, um `datetime` aware; um naive é recusado; os IDs revogados devem ser um `collections.abc.Set`, como
um `set`, um `frozenset` ou uma visão de chaves de dict, e uma lista ou uma string é recusada), Go (`VerifyMandateValidityAt`, `now`
tal como é dado) e Rust (`verify_mandate_validity_at`, milissegundos) dão os mesmos resultados em
`tests/interop/v2/mandate_validity_vectors.json`. Isso está publicado a partir de `@dcp-ai/sdk` 2.3.0, `dcp-ai` 2.10.2, Go v2.13.0 e Rust `dcp-ai` 2.13.0. Os helpers
anteriores tratam uma janela malformada de outra forma: TypeScript e Go aceitam uma data ausente ou malformada, Python
lança uma exceção e Rust compara as datas como texto.

```typescript
function verifyMandateValidity(mandate: DelegationMandate, revokedMandateIds: Set<string>, now?: Date | number): { valid: boolean; reason?: string };
function revokeDelegation(mandate: DelegationMandate, revokedMandateIds: Set<string>): { revoked: boolean; reason?: string };
```

```typescript
interface AuthorityScopeEntry {
  domain: string;
  actions_permitted: string[];
  data_classes?: string[];
  limits?: Record<string, unknown>;
}
```

### `createSubMandate(registry, delegatorKeys, parent, params)` / `verifyMandateChain(registry, chain, revokedMandateIds, keys, now?)`

Cadeias de delegação (DCP-09 §3.5): o agente que detém `parent` emite um submandato a outro agente, assinado com as
próprias chaves no contexto `DCP-AI.v2.SubMandate`. `verifyMandateChain` recebe a cadeia a partir da raiz, os ids de mandatos
revogados, as entradas de chaves da pessoa e as de cada agente delegante por `agent_id`, e o instante da
verificação; ela verifica a assinatura de cada salto até a pessoa, o vínculo com o pai e a profundidade, `sub_delegation`, as janelas
de validade aninhadas, a atenuação (ações, classes de dados e limites só podem se restringir: uma entrada filha repete os
`data_classes` do pai como subconjunto, e os limites numéricos só são comparados como inteiros dentro de ±(2^53−1)), o piso `minimum_security_tier`
e a revogação (um ancestral revogado invalida todos os descendentes), falhando fechada diante de qualquer coisa desconhecida.
Um domínio que aparece duas vezes no `authority_scope` de um mesmo mandato, em qualquer profundidade e também na
raiz, não é comparável e faz a cadeia ser rejeitada; é informado uma vez por domínio como
`mandate[i]: authority_scope domain "…" is duplicated`. Os domínios são comparados como strings exatas, sem dobra de
maiúsculas, recorte nem normalização Unicode. As quatro suítes de SDK executam as cadeias assinadas de
`tests/interop/v2/mandate_domain_vectors.json`, cujas listas de erros são diagnósticos destes SDKs, não um requisito do
protocolo. Isso está publicado a partir de `@dcp-ai/sdk` 2.3.0, `dcp-ai` 2.10.2, Go v2.13.0 e Rust `dcp-ai` 2.13.0.

Todos os tempos que lê são instantes RFC 3339 do subconjunto que os SDKs já leem, comparados em milissegundos e nunca
como texto, com os dois limites incluídos: o `valid_from` e o `valid_until` de cada mandato, o seu aninhamento na janela
do pai e o `expires_at` das chaves signatárias dos dois slots. O ano 0000 e os offsets que cruzam o ano 0000 ou o 9999
são instantes como quaisquer outros. `now` (um `Date` ou milissegundos, o horário atual por padrão) é truncado para
baixo no milissegundo, também antes da época; um valor de relógio inválido (um número não finito como `NaN` ou
`Infinity`, um `Date` inválido ou outro tipo) dá `verification time is not an instant` em vez de uma exceção. Os outros
SDKs mantêm as suas convenções de relógio, que diferem da função auxiliar de validade acima: Python toma `None`, o
padrão, como o horário atual, lê um `datetime` naive como UTC e recusa qualquer outro valor que não seja um `datetime`, Go lê o `time.Time` zero como o
horário atual e Rust recebe milissegundos (`None` é o horário atual). As quatro suítes de SDK executam as cadeias
assinadas de `tests/interop/v2/mandate_chain_time_vectors.json`. Isso está publicado a partir das mesmas versões.

```typescript
interface MandateChainKeys { human_keys: KeyEntry[]; agent_keys: Record<string, KeyEntry[]> }
interface MandateChainResult { valid: boolean; errors: string[]; depth: number; effective_tier: SecurityTier | null }
```

`computeSecurityTier(intent, policyDecision?, mandateChainTier?)` recebe o `effective_tier` da cadeia como um piso
que só pode elevar o nível (spec §14.2). Python: `create_sub_mandate`, `verify_mandate_chain`; Go:
`CreateSubMandate`, `VerifyMandateChain`; Rust: `create_sub_mandate`, `verify_mandate_chain`.

### `createMandateAcknowledgment(registry, keys, params)` / `evaluateDelegationActivationV2(evidence, registry, operator)`

A confirmação de mandato opt-in de [DCP-09 § 3.3.1](../../../spec/DCP-09.md#331-mandate-acknowledgment-opt-in), publicada
em 09/11/2026 nos quatro SDKs (`@dcp-ai/sdk` 2.4.0 e seus equivalentes). `createMandateAcknowledgment` assina,
como agente do último mandato de `params.mandateChain`, um registro `mandate_acknowledgment` (`dcp09-mandate-ack-v1`)
sob `MANDATE_ACKNOWLEDGMENT_CONTEXT`; `params` é `{ mandateChain, awarenessThreshold, acknowledgmentId, acknowledgedAt? }`
e não recebe nenhum hash. `evaluateDelegationActivationV2` recebe a evidência da admissão delegada mais
`acknowledgments` e `awarenessThresholds`, e devolve `composition`, `activation`, `delegation_active`,
`action_authorized` (sempre `false`), `acknowledgments`, `inputs` e `errors` com os códigos `ACK_*` ordenados.
Python: `create_mandate_acknowledgment`, `evaluate_delegation_activation_v2`; Go: `CreateMandateAcknowledgment`,
`EvaluateDelegationActivationV2`; Rust: `create_mandate_acknowledgment`, `evaluate_delegation_activation_v2`.

### `evaluateSignificance(context)` / `shouldNotifyHuman(significance, thresholds)`

Avalia a relevância de uma ação e determina se a pessoa deve ser notificada.

```typescript
type ThresholdOperator = 'gt' | 'lt' | 'gte' | 'lte' | 'eq';
type ThresholdAction = 'notify' | 'escalate' | 'block';
```

### `createAdvisoryDeclaration(...)` / `createAwarenessThreshold(...)`

Cria declarações de aconselhamento do agente e configura os limiares de notificação.

### `generateMirror(...)`

Gera, a partir de uma cadeia de auditoria, uma narrativa legível do espelho do principal.

### `generateInteractionRecord(...)`

Cria um registro de interação entre agentes em duas camadas (termos públicos + hash da deliberação privada).

---

<a id="domain-separation"></a>

## Separação de domínio

### `DCP_CONTEXTS`

Contextos de separação de domínio predefinidos para as diferentes operações do DCP.

```typescript
const DCP_CONTEXTS: Record<string, DcpContext>;
// 19 contexts: AgentPassport, ResponsiblePrincipal, Intent, PolicyDecision,
// AuditEvent, Bundle, Revocation, KeyRotation, ProofOfPossession,
// JurisdictionAttestation, HumanConfirmation, MultiPartyAuth,
// Lifecycle (DCP-05), Succession (DCP-06), Dispute (DCP-07),
// Rights (DCP-08), Delegation (DCP-09), Awareness (DCP-09), SubMandate (DCP-09)
```

`MANDATE_ACKNOWLEDGMENT_CONTEXT` (`DCP-AI.v2.MandateAcknowledgment`, desde `@dcp-ai/sdk` 2.4.0) é uma
constante separada ao lado do mapa, que conserva suas 19 entradas; `domainSeparatedMessage` a aceita. Python tem a
mesma constante, Go `CtxMandateAcknowledgment` e Rust `CTX_MANDATE_ACKNOWLEDGMENT`.

`A2A_HANDSHAKE_CONTEXT` (`DCP-AI.v2.A2AHandshake`, código-fonte em `main`, não está em nenhuma versão publicada) é uma
segunda constante desse tipo, para a [revisão 2 do handshake](#a2a-handshake-r2). Python tem a mesma constante, Go
`CtxA2AHandshake` e Rust `CTX_A2A_HANDSHAKE`.

### `domainSeparatedMessage(context, canonicalPayloadBytes)`

Monta a mensagem que é assinada: `UTF8(context) || 0x00 || canonicalPayloadBytes`. Lança uma exceção diante de uma tag de contexto desconhecida.

```typescript
function domainSeparatedMessage(context: DcpContext | string, canonicalPayloadBytes: Uint8Array): Uint8Array;
```

---

<a id="session-nonces"></a>

## Nonces de sessão

### `generateSessionNonce()`

Gera um nonce de sessão criptográfico para proteção contra emenda (splicing).

```typescript
function generateSessionNonce(): string;
```

### `isValidSessionNonce(nonce)`

Valida se uma string é um nonce de sessão válido de 64 caracteres hexadecimais.

```typescript
function isValidSessionNonce(nonce: string): boolean;
```

### `verifySessionBinding(artifacts)`

Verifica se todos os artefatos compartilham o mesmo nonce de sessão.

```typescript
function verifySessionBinding(artifacts: Array<{ session_nonce?: string }>): {
  valid: boolean;
  nonce?: string;
  error?: string;
};
```

---

<a id="key-recovery"></a>

## Recuperação de chaves

### `shamirSplit(secret, threshold, totalShares)`

Divide uma chave secreta em partes Shamir M de N.

```typescript
function shamirSplit(secret: Uint8Array, threshold: number, totalShares: number): ShamirShare[];

interface ShamirShare {
  index: number;
  data: Uint8Array;
}
```

### `shamirReconstruct(shares, threshold?)`

Reconstrói um segredo a partir de partes Shamir. Lança um erro quando duas partes têm o mesmo índice, um índice não é um inteiro de 1 a 255, as partes têm comprimentos diferentes, estão vazias ou têm um `data` que não é um `Uint8Array` (as partes lidas de JSON precisam ser convertidas), e, se receber `threshold` (o da configuração de recuperação; 2 por padrão), quando há menos partes. Uma parte errada ainda dá um segredo errado, sem erro: compare o resultado com o que o segredo deriva (a sua chave pública, por exemplo) antes de usá-lo.

```typescript
function shamirReconstruct(shares: ShamirShare[], threshold?: number): Uint8Array;
```

### `setupKeyRecovery({ humanId, masterSecret, threshold, holders })`

Configura a recuperação de chaves com uma configuração de recuperação social M de N. Retorna a configuração a publicar e uma parte por custodiante a distribuir.

```typescript
function setupKeyRecovery(params: {
  humanId: string;
  masterSecret: Uint8Array;
  threshold: number;
  holders: Array<{ holderId: string; holderKid: string }>;
}): RecoverySetup;

interface RecoverySetup {
  config: Omit<RecoveryConfig, 'composite_sig'>;
  shares: ShamirShare[];
}
```

---

<a id="emergency-revocation"></a>

## Revogação de emergência

### `generateEmergencyRevocationToken()`

Gera um segredo de revogação e o token de compromisso dele para a revogação de emergência de um agente.

```typescript
function generateEmergencyRevocationToken(): EmergencyRevocationTokenPair;

interface EmergencyRevocationTokenPair {
  revocation_secret: string;           // 64 hex chars; kept offline by the human principal
  emergency_revocation_token: string;  // "sha256:<hex>"; embedded in the agent passport
}
```

### `verifyEmergencyRevocationSecret(revocationSecret, commitmentToken)`

Verifica um segredo de revogação de emergência contra o token de compromisso do passaporte. O segredo tem exatamente 64 caracteres hexadecimais em minúsculas, como `generateEmergencyRevocationToken` o escreve: qualquer outra grafia retorna `false`.

```typescript
function verifyEmergencyRevocationSecret(revocationSecret: string, commitmentToken: string): boolean;
```

### `buildEmergencyRevocation({ agentId, humanId, revocationSecret })`

Monta uma solicitação de revogação de emergência.

```typescript
function buildEmergencyRevocation(params: {
  agentId: string;
  humanId: string;
  revocationSecret: string;
}): EmergencyRevocation;
```

---

<a id="bundle-presentation"></a>

## Apresentação do bundle

### `suggestPresentationMode(tier, opts)`

Sugere um modo de apresentação: `full` no primeiro contato ou em `elevated`/`maximum`; em `routine`/`standard`, `reference` com uma relação de confiança existente e `compact` caso contrário.

```typescript
function suggestPresentationMode(
  tier: SecurityTier,
  opts: { isFirstContact: boolean; hasTrustRelationship: boolean },
): PresentationMode;

type PresentationMode = 'full' | 'incremental' | 'reference' | 'compact';
```

### `presentFull(bundle)` / `presentCompact(bundle, pqCheckpointRef)` / `presentReference(bundle, verificationEndpoint)` / `presentIncremental(baseBundle, updatedBundle, baseAuditCount)`

Gera diferentes formatos de apresentação para transmitir o bundle. `presentCompact` remove a assinatura PQ e, no lugar dela, referencia um checkpoint PQ; `presentReference` envia só o hash do bundle, o nonce de sessão e um endpoint de verificação; `presentIncremental` envia as entradas de auditoria posteriores a `baseAuditCount`, os checkpoints PQ, o manifesto atualizado e a assinatura dele.

A referência ao checkpoint não substitui uma assinatura PQ que o modo efetivo exija, e nenhuma apresentação autoriza
nem admite nada. Só o `bundle` de uma apresentação completa ou compacta é um `SignedBundleV2` que `verifySignedBundleV2`
aceita diretamente (um compacto só passa onde o modo efetivo tolera a ausência da assinatura PQ); uma apresentação por
referência ou incremental precisa antes ser resolvida para o bundle assinado completo.

```typescript
function presentFull(bundle: SignedBundleV2): FullPresentation;
function presentCompact(bundle: SignedBundleV2, pqCheckpointRef: string | null): CompactPresentation;
function presentReference(bundle: SignedBundleV2, verificationEndpoint: string): ReferencePresentation;
function presentIncremental(
  baseBundle: SignedBundleV2,
  updatedBundle: SignedBundleV2,
  baseAuditCount: number,
): IncrementalPresentation;
```

### `computeBundleHash(bundle)`

Calcula o hash de um bundle assinado para as apresentações por referência.

```typescript
function computeBundleHash(bundle: SignedBundleV2): string;
```

---

<a id="verification-cache"></a>

## Cache de verificação

### `VerificationCache`

Cache em memória de resultados de verificação, indexado pelo hash do bundle, com um TTL por nível de segurança.

> **Versões (05/11/2026).** Esta seção descreve o `@dcp-ai/sdk` 2.3.0 e posteriores. O
> `@dcp-ai/sdk` 2.2.1 publicado e as versões anteriores mantêm o comportamento anterior: a chave é apenas o hash do
> bundle, `get` retorna o objeto armazenado, as opções não são validadas, a expiração usa apenas o relógio de parede e
> `invalidateByAgent` não remove nada e retorna 0.

- **Um acerto não verifica de novo a evidência nem a confiança.** Só verifica a expiração da entrada; não verifica de novo a janela de sessão, a validade das chaves, a confiança
  no principal nem um snapshot de revogação recente, e nada é invalidado automaticamente quando a confiança, a
  revogação ou a política mudam. Um acerto não é admissão nem autorização: para isso, verifique novamente.
- **Chave e contexto.** Sem `context`, a chave é o hash do bundle, como antes: as chamadas legadas compartilham suas
  entradas, qualquer que seja o locatário ou a política. Com `set(..., { context })` e `get` ou
  `has(hash, { context })`, uma entrada só é retornada para a mesma string de contexto, e a rota legada e os contextos
  nunca veem as entradas uns dos outros. Quem chama escolhe o contexto e responde por ele: ele deve mudar sempre que
  mudar o conteúdo de uma entrada da decisão (a política do verificador, o locatário, os principais confiáveis, o
  estado de revogação); por exemplo, um digest que quem chama calcula sobre esse conteúdo. Um rótulo reutilizado
  depois que seu conteúdo mudou não isola nada. O cache garante apenas a separação por string exata.
- **Invalidação.** `invalidateByKid(kid)` remove, em todos os contextos, as entradas cujos kids de assinatura incluem
  `kid`; os kids de `result.details.signer_keys` são indexados junto com os de quem chama.
  `invalidateByAgent(agentId)` remove as entradas armazenadas com `agentId` em `agentIds` e, deliberadamente, todas as
  entradas armazenadas sem associação a um agente (chamadas legadas, ou `agentIds` ausente ou vazio), porque o cache
  não tem como saber de quem são; as entradas associadas apenas a outros agentes são mantidas. Retorna o total
  removido, então um número diferente de zero não significa que o agente tinha entradas. `agentIds` é um rótulo de
  quem chama: não é verificado, e nada é derivado do resultado. `clear()` remove tudo.
- **Expiração.** Uma entrada é uma falha assim que seu TTL tiver passado em qualquer um dos dois relógios, o monotônico (`performance.now()`) ou o de parede (`Date.now()`, registrado em `createdAt` e `expiresAt`); uma leitura igual a um prazo já é uma falha. Uma leitura de qualquer
  um dos relógios anterior à da criação, ou uma leitura não finita, é uma falha que remove a entrada. Um recuo do
  relógio de parede que fica depois da criação é limitado pelo prazo monotônico. Durante uma suspensão do sistema o
  relógio monotônico pode não avançar; o limite do relógio de parede continua valendo, mas o cache não promete tempo
  real absoluto. Um TTL de 0 nunca é armazenado, e `set` com ele remove a entrada dessa chave.
- **Cópias.** `set` armazena uma cópia profunda (`structuredClone`) do resultado e cópias das listas de kids e de
  agentes; `get` retorna a cada acerto uma nova cópia profunda e mutável; `has` não copia.
- **Erros.** Nada muda no cache quando uma chamada lança um erro.
  - Construtor: `TypeError` se `options` ou `ttlByTier` não forem objetos; `RangeError` se um TTL não for um número
    de 0 a `Number.MAX_SAFE_INTEGER` ou `maxEntries` não for um inteiro seguro de 1 a `Number.MAX_SAFE_INTEGER` (um `undefined` explícito mantém o
    padrão); `Error` se `performance.now()` não estiver disponível.
  - `set`: `TypeError` se o hash não for uma string, o resultado não for um objeto, `signerKids` ou `agentIds` não
    forem arrays de strings (não vazias no caso dos agentes; um buraco conta como `undefined`) ou o contexto não for
    uma string; `RangeError` se uma leitura de relógio não for finita ou um prazo (relógio + TTL) exceder
    `Number.MAX_SAFE_INTEGER`; `DataCloneError` se o resultado não puder ser clonado.
  - `get` e `has`: `TypeError` se o hash ou o contexto não forem strings. `invalidateByAgent`: `TypeError` se
    `agentId` não for uma string não vazia.

```typescript
class VerificationCache {
  constructor(options?: VerificationCacheOptions);
  get(bundleHash: string, options?: VerificationCacheLookupOptions): VerifyV2Result | null; // new copy; null when absent or expired
  set(
    bundleHash: string,
    result: VerifyV2Result,
    signerKids: string[],
    tier: SecurityTier,
    options?: VerificationCacheSetOptions,
  ): void;
  has(bundleHash: string, options?: VerificationCacheLookupOptions): boolean;
  invalidateByKid(kid: string): number;       // entries removed, in every context
  invalidateByAgent(agentId: string): number; // the agent's entries + every entry without agentIds
  clear(): void;
  readonly size: number;                      // every context, including expired entries not yet read
}

interface VerificationCacheOptions {
  /** TTL per tier in milliseconds, from 0 to Number.MAX_SAFE_INTEGER. */
  ttlByTier?: Partial<Record<SecurityTier, number>>;
  /** Hard upper limit on entries: a safe integer from 1 to Number.MAX_SAFE_INTEGER. */
  maxEntries?: number;
}

interface VerificationCacheSetOptions {
  agentIds?: readonly string[]; // the caller's label for invalidateByAgent; not checked
  context?: string;             // exact-string isolation chosen by the caller
}

interface VerificationCacheLookupOptions {
  context?: string;
}

interface CacheEntry {
  result: VerifyV2Result;
  bundleHash: string;
  signerKids: string[];
  tier: SecurityTier;
  createdAt: number; // Date.now() at set
  expiresAt: number; // createdAt + TTL
}
```

---

<a id="cbor-wire-format"></a>

## Formato de transmissão CBOR

Serialização binária compacta para os bundles DCP.

### `cborEncode(value)` / `cborDecode(data)`

```typescript
function cborEncode(value: unknown): Uint8Array;
function cborDecode(data: Uint8Array): unknown;
```

### `jsonToCborPayload(json)` / `cborPayloadToJson(cbor)`

Converte, de forma recursiva, um payload DCP entre a forma JSON dele (campos `*_b64` em base64) e a forma adequada ao CBOR (strings de bytes brutos). Codifique o resultado com `cborEncode`.

```typescript
function jsonToCborPayload(json: Record<string, unknown>): Record<string, unknown>;
function cborPayloadToJson(cbor: Record<string, unknown>): Record<string, unknown>;
```

### `detectWireFormat(data)`

Detecta se os dados estão codificados em JSON ou em CBOR.

```typescript
function detectWireFormat(data: Uint8Array): 'cbor' | 'json';
```

---

<a id="crypto-providers"></a>

## Provedores criptográficos

### `registerDefaultProviders()`

Registra os provedores padrão Ed25519 + ML-DSA-65 + SLH-DSA-192f.

```typescript
function registerDefaultProviders(): void;
```

### `getDefaultRegistry()`

Obtém o `AlgorithmRegistry` padrão com todos os provedores registrados.

```typescript
function getDefaultRegistry(): AlgorithmRegistry;
```

### `AlgorithmRegistry`

Registro de provedores de algoritmos.

```typescript
class AlgorithmRegistry {
  registerSigner(provider: CryptoProvider): void;
  registerKem(provider: KemProvider): void;
  getSigner(alg: string): CryptoProvider;   // throws for an unregistered algorithm
  getKem(alg: string): KemProvider;
  hasSigner(alg: string): boolean;
  hasKem(alg: string): boolean;
  listSigners(): string[];
  listKems(): string[];
}
```

<a id="available-providers"></a>

### Provedores disponíveis

| Provedor | Algoritmo | Tipo |
|----------|-----------|------|
| `Ed25519Provider` | `ed25519` | Assinatura clássica |
| `MlDsa65Provider` | `ml-dsa-65` | Assinatura pós-quântica (NIST ML-DSA) |
| `SlhDsa192fProvider` | `slh-dsa-192f` | Assinatura pós-quântica (NIST SLH-DSA) |

<a id="cryptoprovider-interface"></a>

### Interface `CryptoProvider`

```typescript
interface CryptoProvider {
  readonly alg: string;
  readonly keySize: number;
  readonly sigSize: number;
  readonly isConstantTime: boolean;

  generateKeypair(): Promise<{
    kid: string;
    publicKeyB64: string;
    secretKeyB64: string;
  }>;
  sign(message: Uint8Array, secretKeyB64: string): Promise<Uint8Array>;
  verify(
    message: Uint8Array,
    signature: Uint8Array,
    publicKeyB64: string,
  ): Promise<boolean>;
}
```

---

<a id="version-detection"></a>

## Detecção de versão

### `detectDcpVersion(artifact)`

Detecta a versão do DCP de um artefato ou de um bundle.

```typescript
function detectDcpVersion(artifact: Record<string, unknown>): '1.0' | '2.0' | null;
```

---

<a id="experimental-canonicalization-candidate-dcp-jcs-v2-opt-in"></a>
<a id="experimental-canonicalization-candidate-dcp-jcs-v2-opt-in-unreleased"></a>

## Experimental: candidato de canonicalização `dcp-jcs-v2` (opt-in)

Experimental e desativado por padrão: `dcp-jcs-v1` continua sendo o perfil de canonicalização padrão e o único
normativo, e os construtores, assinantes e verificadores habituais não mudam. Estas exportações existem para quem optar por usá-las; um bundle candidato verificado não concede
confiança nem admissão. O contrato completo está em
[`docs/proposals/canonicalization-candidate`](../../../docs/proposals/canonicalization-candidate/README.md) (§15 entrada, §16
roteador, §17 verificador, §18 produtores).

```typescript
function experimentalCandidateIngress(bytes: Uint8Array): ExperimentalCandidateIngressResult;
function experimentalCandidateExtractUnit(bytes: Uint8Array, transport: ExperimentalCandidateTransport): ExperimentalCandidateExtraction;
function createExperimentalCandidateRouter(config: {
  transport: ExperimentalCandidateTransport;       // 'bare' | 'envelope'
  acceptedProfiles: readonly string[];             // no default
  historical: ExperimentalHistoricalAdapter;       // no default; see experimentalHistoricalAdapters
}): ExperimentalCandidateRouter;
function createExperimentalCandidateVerifier(config: {
  transport: ExperimentalCandidateTransport;
  acceptedProfiles: readonly string[];
  historical: ExperimentalHistoricalAdapter;
}): ExperimentalCandidateVerifier;                 // verify(bytes, registry, policy?, options?)
function experimentalCandidateSignPayload(
  registry: AlgorithmRegistry, context: string, input: ExperimentalCandidateInput, keys: ExperimentalCandidateKeys,
): Promise<{ bytes: Uint8Array; signedPayload: ExperimentalCandidateSignedPayload }>;
function experimentalCandidateSignBundle(
  registry: AlgorithmRegistry, parts: ExperimentalCandidateBundleParts, signer: ExperimentalCandidateBundleSigner,
  options: ExperimentalCandidateBundleOptions,
): Promise<{ bytes: Uint8Array; signedBundle: { [key: string]: ExperimentalCandidateValue } }>;
```

- `ExperimentalCandidateIngressResult`: `{ status: 'accept', value, canonical, canonicalSha256 }` ou
  `{ status: 'reject', class, offset }`.
- `verify` retorna `{ route, entered, verification }`: a rota (`reject`, `v1_path` ou `candidate`), o
  verificador em que entrou (`none`, `dcp-jcs-v1` ou `dcp-jcs-v2`, no máximo um) e o resultado desse verificador como está.
- `ExperimentalCandidateInput` é `{ bytes }` (bytes originais, verificados pela entrada) ou `{ value }` (um valor
  do host, verificado de forma estrita).
- `ExperimentalCandidateProduceError` (`class`, `part`, `path`, `offset`) é uma rejeição pelo domínio ou pela
  forma das entradas, lançada antes de chamar qualquer assinante; os erros de chave, registro e provedor continuam os atuais.
- Erros do roteador e do verificador: `ExperimentalCandidateConfigError` (configuração),
  `ExperimentalCandidateAdapterError` (um decodificador histórico que falhou por outro motivo que não recusar os dados) e
  `ExperimentalCandidateInternalError`.
