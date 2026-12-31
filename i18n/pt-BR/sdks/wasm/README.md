<sub>[English](../../../../sdks/wasm/README.md) · [中文](../../../zh-CN/sdks/wasm/README.md) · [Español](../../../es/sdks/wasm/README.md) · [日本語](../../../ja/sdks/wasm/README.md) · **Português**</sub>

<a id="dcp-aiwasm-webassembly-sdk-v20"></a>

# @dcp-ai/wasm — SDK WebAssembly v2.0

> Tradução informativa do [README em inglês](../../../../sdks/wasm/README.md), atualizada em 31/12/2026. Os identificadores e os blocos de código, incluindo seus comentários, foram preservados para manter os exemplos testados.

Módulo WebAssembly para o Digital Citizenship Protocol (DCP) v2.0, compilado a partir do SDK de Rust. Oferece assinaturas compostas pós-quânticas, geração de chaves híbridas, encapsulamento de chaves ML-KEM-768, hashes duplos, construção e verificação de bundles e cálculo do nível de segurança. Tudo é executado diretamente no navegador ou no Node.js, sem servidor.

<a id="installation"></a>

## Instalação

**Publicado no npm (26/10/2026).** `@dcp-ai/wasm` 2.1.0 foi publicado como `latest` nessa data e incluía as APIs descritas aqui, inclusive as experimentais de `dcp-jcs-v2`. Publicá-las não ativou o candidato: ele continuou opt-in e não normativo, sem mudanças em `dcp-jcs-v1`. O crate Rust tem um ciclo de publicação separado.

**`@dcp-ai/wasm` 2.1.1.** Esta versão também verifica os campos secundários SHA3-256 do [VERIFICATION.md V2-11](../../../../spec/VERIFICATION.md#step-v2-11-verify-dual-hash-audit-chain-if-present) quando estão presentes: `audit_merkle_root_secondary`, cada `prev_hash_secondary` e cada `intent_hash_secondary`. Os campos ausentes não são exigidos, então um bundle verificado pode não ter uma cadeia secundária completa; um campo presente que seja `null`, não seja uma string ou seja inconsistente é rejeitado. Não mudam as APIs, os campos de resultado, `dcp-jcs-v1` nem o tratamento de `hash_alg`. A versão 2.1.0 não verifica esses campos.

```bash
npm install @dcp-ai/wasm@^2.3.0
```

Veja o [inventário de publicações npm](../../../../docs/NPM_RELEASES.md) para todas as versões.

**`@dcp-ai/wasm` 2.1.3.** Publicada no npm em 05/11/2026. A 2.1.2 preparada em 30/10/2026 nunca foi publicada e foi substituída. Em comparação com a 2.1.1:

- **`dualMerkleRoot`** calcula a raiz Merkle dupla da V2-11 (digests brutos de 32 bytes, com o último nó duplicado em uma camada ímpar); a 2.1.1 e anteriores dão outras raízes para duas ou mais folhas (veja Operações de hash abaixo). Uma folha que não seja um digest hex de 32 bytes, antes aceita, é um erro.
- **Validação de esquemas V2-2.** `verifyBundle` e `wasm_verify_signed_bundle_v2` validam o envelope do bundle assinado e os quatro payloads contra `schemas/v2` antes de qualquer verificação de hash, chave ou assinatura. Bundles inválidos pelo esquema que antes eram aceitos agora falham com diagnósticos `schema: <pointer> <keyword>`.

A 2.1.3 não adiciona nenhuma API JavaScript. Não mudam o formato de transmissão, as assinaturas, os perfis, `dcp-jcs-v1` nem as APIs experimentais de adesão explícita `dcp-jcs-v2`. O WebAssembly vem do código-fonte Rust `dcp-ai` 2.13.0, também publicado em 05/11/2026. Veja os [pacotes npm](../../../../docs/NPM_RELEASES.md). O README do tarball da 2.1.3 é o que foi preparado antes da publicação dela e diz "prepared, not published"; tarballs publicados não podem mudar.

**`@dcp-ai/wasm` 2.2.0.** Publicada no npm em 09/11/2026. Em comparação com a 2.1.3:

- **Erros distinguidos dos valores.** `canonicalize` lê o novo export cru `wasm_canonicalize_v2_result`, de modo que um valor como `{ error: 'x' }` é canonicalizado em vez de lançar um erro; `hashObject` e `deriveKid` lançam um `Error` em vez de devolver um envelope de erro como hash ou como id de chave; o `{"error": …}` dos exports crus é JSON escapado.
- **Mudança de aceitação: Ed25519 P-ED-1.** `compositeVerify` e `verifyBundle` usam o provedor Rust, que também rejeita uma chave pública ou um R que não seja uma codificação canônica ou que seja de ordem divisora de 8.
- **Empacotamento.** `pkg/dcp_ai_bg.wasm` é compilado sem os caminhos locais de quem compila, e uma barreira de publicação verifica os arquivos empacotados.

Nenhuma API de admissão, de cadeia de mandatos ou de ativação é adicionada. Não mudam o formato de transmissão, as assinaturas, os perfis, `dcp-jcs-v1` nem as APIs experimentais de adesão explícita `dcp-jcs-v2`. O WebAssembly vem do código-fonte Rust `dcp-ai` 2.14.0.

**`@dcp-ai/wasm` 2.3.0.** O comando de instalação acima indica esta versão; para a disponibilidade dela no registro, veja [Versões publicadas](../../../../docs/README.md#published-versions). Em comparação com a 2.2.0:

- **Mudança de comportamento: uma sessão expira por padrão.** Sem um `session_expires_at` no manifesto, `signBundle` e `wasm_sign_bundle` agora escrevem a hora da assinatura mais a duração padrão do nível de segurança do bundle: 24 horas em `routine`, 4 horas em `standard`, 1 hora em `elevated` e 15 minutos em `maximum`. Depois disso, um verificador rejeita o bundle; antes ele não tinha fim. Para assinar evidência que é verificada mais tarde, como um recibo, peça que não expire: `sessionExpiresAt: null` ou `wasm_sign_bundle_without_session_expiry`. Os bundles já emitidos são verificados como antes.
- **Mudança de aceitação: inteiros além de ±(2^53 − 1).** `canonicalize` e os verificadores os rejeitam, como rejeitam um número com decimais ([Errata 1](../../../../spec/CANONICALIZATION_PROFILE.md#8-errata) de `dcp-jcs-v1`). Cada linguagem lia um inteiro assim à sua maneira, então uma assinatura feita com um SDK podia falhar em outro. Um artefato assinado antes com um inteiro assim deixa de ser verificado; leve os inteiros maiores como strings decimais. Nenhum outro byte canônico muda.
- **Mudança de comportamento: a vinculação de audiência precisa de `verifier_id`.** Com `require_audience_binding` e sem `verifier_id`, uma política de verificação aceitava um bundle vinculado a qualquer verificador. Agora os verificadores respondem que o bundle não está verificado, com esse erro.

Não mudam o formato de transmissão, as assinaturas, os perfis existentes nem as APIs experimentais de adesão explícita `dcp-jcs-v2`. O WebAssembly vem do código-fonte Rust `dcp-ai` 2.16.0.

Para desenvolver a partir de uma cópia do repositório, compile e instale o pacote local:

```bash
# Build in sdks/wasm first (see Build)
npm install /path/to/dcp-ai/sdks/wasm
```

<a id="build"></a>

## Compilação

```bash
# Build WASM + TypeScript wrapper
npm run build

# WASM only (browser target)
npm run build:wasm

# WASM only (Node.js target)
npm run build:wasm:node
```

**Requisitos:** [wasm-pack](https://rustwasm.github.io/wasm-pack/installer/) e a cadeia de ferramentas de Rust com o alvo `wasm32-unknown-unknown`.

<a id="initialization-browser-and-nodejs"></a>

## Inicialização: navegador e Node.js

`initDcp(wasmUrl?)` carrega `dcp_ai_bg.wasm` uma única vez.

- **Navegador** (ou um empacotador que sirva `pkg/`): `await initDcp()` busca o arquivo ao lado de `pkg/dcp_ai.js`. Também é possível passar sua URL: `await initDcp('/assets/dcp_ai_bg.wasm')`.
- **Node.js:** o `fetch` do Node não consegue ler uma URL `file:`, portanto `initDcp()` sem argumento falha nesse ambiente. Leia o arquivo e passe-o como URL `data:`:

```typescript
import { readFileSync } from 'node:fs';
import { initDcp } from '@dcp-ai/wasm';

// The .wasm file sits next to the `@dcp-ai/wasm/pkg` entry point.
const wasmFile = new URL('dcp_ai_bg.wasm', import.meta.resolve('@dcp-ai/wasm/pkg'));
const dcp = await initDcp(`data:application/wasm;base64,${readFileSync(wasmFile).toString('base64')}`);
```

O wasm-bindgen pode avisar que essa forma do parâmetro está obsoleta; ainda assim, ela inicializa o módulo.

<a id="quickstart--typescript-wrapper"></a>

<a id="quickstart-typescript-wrapper"></a>

## Início rápido — Camada TypeScript

A forma recomendada de usar o SDK é por meio da camada TypeScript. Neste bundle V2, o principal assina o RPR e o manifesto; o agente assina o passaporte, a intenção e a decisão de política. Cada um usa chaves híbridas Ed25519 + ML-DSA-65. O exemplo é executado no Node.js; em um navegador, substitua a inicialização por `await initDcp()`.

```typescript
import { readFileSync } from 'node:fs';
import { initDcp } from '@dcp-ai/wasm';

const wasmFile = new URL('dcp_ai_bg.wasm', import.meta.resolve('@dcp-ai/wasm/pkg'));
const dcp = await initDcp(`data:application/wasm;base64,${readFileSync(wasmFile).toString('base64')}`);

const principal = dcp.generateHybridKeypair();
const agent = dcp.generateHybridKeypair();
type Hybrid = ReturnType<typeof dcp.generateHybridKeypair>;
const keyEntries = (keys: Hybrid) => [keys.classical, keys.pq].map((k) => ({
  kid: k.kid ?? dcp.deriveKid(k.alg, k.public_key_b64), alg: k.alg, public_key_b64: k.public_key_b64,
  created_at: '2026-01-01T00:00:00Z', expires_at: null, status: 'active',
}));
const sign = (context: string, payload: object, keys: Hybrid) =>
  dcp.signPayload(
    context, payload,
    keys.classical.secret_key_b64, keys.classical.kid ?? dcp.deriveKid('ed25519', keys.classical.public_key_b64),
    keys.pq.secret_key_b64, keys.pq.kid ?? dcp.deriveKid('ml-dsa-65', keys.pq.public_key_b64),
  );

const nonce = dcp.generateSessionNonce();
const now = new Date().toISOString();
const intent = {
  dcp_version: '2.0', intent_id: 'intent:example-001', session_nonce: nonce, agent_id: 'agent:example-001',
  human_id: 'human:example-001', timestamp: now, action_type: 'browse', target: { channel: 'web' },
  data_classes: ['none'], estimated_impact: 'low', requires_consent: false,
};

const bundle = dcp.buildBundle({
  rpr: sign('DCP-AI.v2.ResponsiblePrincipal', {
    dcp_version: '2.0', human_id: 'human:example-001', session_nonce: nonce, legal_name: 'Example Principal',
    entity_type: 'natural_person', jurisdiction: 'ES', liability_mode: 'owner_responsible', override_rights: true,
    issued_at: now, expires_at: null, contact: null, binding_keys: keyEntries(principal),
  }, principal),
  passport: sign('DCP-AI.v2.AgentPassport', {
    dcp_version: '2.0', agent_id: 'agent:example-001', session_nonce: nonce, keys: keyEntries(agent),
    principal_binding_reference: 'human:example-001', capabilities: ['browse'], risk_tier: 'low',
    created_at: now, status: 'active',
  }, agent),
  intent: sign('DCP-AI.v2.Intent', intent, agent),
  policy: sign('DCP-AI.v2.PolicyDecision', {
    dcp_version: '2.0', intent_id: intent.intent_id, session_nonce: nonce, decision: 'approve', risk_score: 50,
    reasons: ['low-impact browse'], required_confirmation: null,
    applied_policy_hash: dcp.preparePayload({ policy: 'default' }).payload_hash, timestamp: now,
  }, agent),
  auditEntries: [{
    dcp_version: '2.0', audit_id: 'audit:example-001', session_nonce: nonce, prev_hash: 'GENESIS', hash_alg: 'sha256',
    timestamp: now, agent_id: 'agent:example-001', human_id: 'human:example-001', intent_id: intent.intent_id,
    intent_hash: dcp.preparePayload(intent).payload_hash, policy_decision: 'approved', outcome: 'page_read',
    evidence: { tool: 'browser', result_ref: null, evidence_hash: null }, pq_checkpoint_ref: null,
  }],
  sessionNonce: nonce,
});

// The principal signs the manifest with a composite signature.
const signed = dcp.signBundle(
  bundle,
  principal.classical.secret_key_b64, principal.classical.kid ?? dcp.deriveKid('ed25519', principal.classical.public_key_b64),
  principal.pq.secret_key_b64, principal.pq.kid ?? dcp.deriveKid('ml-dsa-65', principal.pq.public_key_b64),
);

const result = dcp.verifyBundle(signed);
console.log(result.verified, result.classical_valid, result.pq_valid); // true true true
```

<a id="api-reference"></a>

## Referência da API

<a id="initialization"></a>

### Inicialização

#### `initDcp(wasmUrl?: string): Promise<DcpWasm>`

Inicializa o módulo WASM. Deve ser chamada uma vez antes de usar qualquer API. Opcionalmente, recebe uma URL para o arquivo `.wasm`; no Node.js, passe-a como URL `data:` (consulte [Inicialização](#initialization-browser-and-nodejs)). O argumento vai para o inicializador do wasm-bindgen. Uma string ainda funciona, mas o inicializador desta build registra um aviso de que essa forma está obsoleta. Ele também aceita `{ module_or_path }` com uma URL ou os bytes do `.wasm`, como os testes do repositório o passam; o tipo de TypeScript só declara uma string.

<a id="keypair-generation"></a>

### Geração de pares de chaves

| Método | Retorno | Descrição |
|--------|---------|-------------|
| `generateEd25519Keypair()` | `KeypairResult` | Par de chaves clássicas Ed25519 |
| `generateMlDsa65Keypair()` | `KeypairResult` | Par de chaves de assinatura pós-quântica ML-DSA-65 |
| `generateSlhDsa192fKeypair()` | `KeypairResult` | Par de chaves de assinatura SLH-DSA-192f baseada em hashes e sem estado |
| `generateHybridKeypair()` | `HybridKeypairResult` | Par de chaves híbridas Ed25519 + ML-DSA-65 em uma única chamada |

<a id="ml-kem-768-key-encapsulation"></a>

### Encapsulamento de chaves ML-KEM-768

| Método | Retorno | Descrição |
|--------|---------|-------------|
| `mlKem768Keygen()` | `KemKeypairResult` | Gera um par de chaves de encapsulamento e desencapsulamento ML-KEM-768 |
| `mlKem768Encapsulate(pk)` | `KemEncapsulateResult` | Encapsula um segredo compartilhado usando uma chave pública |
| `mlKem768Decapsulate(ct, sk)` | `string` | Desencapsula o segredo compartilhado a partir do texto cifrado; retorna hexadecimal |

<a id="composite-signing"></a>

### Assinatura composta

| Método | Descrição |
|--------|-------------|
| `compositeSign(context, payload, classicalSk, classicalKid, pqSk, pqKid)` | Assinatura híbrida completa Ed25519 + ML-DSA-65 com vínculo `pq_over_classical` |
| `classicalOnlySign(context, payload, sk, kid)` | Assinatura apenas clássica Ed25519, no modo de transição |
| `signPayload(context, payload, classicalSk, classicalKid, pqSk, pqKid)` | Assina e envolve o conteúdo em um envelope `SignedPayload` |

<a id="verification"></a>

### Verificação

A verificação não concede confiança no principal, admissão ou autorização para agir. O verificador V2 confere a cadeia de auditoria primária e a raiz Merkle primária; desde a 2.1.1 também verifica os elos secundários opcionais, os hashes de intenção e `audit_merkle_root_secondary` que estejam presentes, enquanto a 2.1.0 não ([cadeias de hash duplo](../../../../docs/STORAGE_AND_ANCHORING.md#dual-hash-chains)). O candidato experimental reutiliza essas verificações.

| Método | Retorno | Descrição |
|--------|---------|-------------|
| `compositeVerify(context, payload, sig, classicalPk, pqPk?)` | `CompositeVerifyResult` | Verificação criptográfica de uma assinatura composta |
| `verifyBundle(signedBundle, policy?)` | `V2VerificationResult` | Verifica um bundle V2 —estrutura, criptografia e cadeia de hashes primária— usando o mais restritivo entre o modo da política e o do nível de segurança (spec §14.3); informa `resolved_tier` e `verification_mode`. `policy` só pode diferir dos padrões em `default_mode`, `risk_overrides`, nos campos da fase 3 (`advisory_rejected_algs`, `warn_classical_only_deprecated`, `allow_classical_fallback_disable`), em `max_session_duration_seconds` (medida desde o `session_issued_at` assinado, gravado por `signBundle` quando o manifesto contém `session_expires_at`), em `require_session_expiry` (rejeita um manifesto sem `session_expires_at`) e em `require_audience_binding` com `verifier_id` (rejeita um manifesto sem `intended_verifier` ou com valor diferente de `verifier_id`). Quando uma política é fornecida, bundles V1 são rejeitados |

**Validação de esquemas (V2-2; a partir da 2.1.3).** `verifyBundle` e `wasm_verify_signed_bundle_v2` validam primeiro o envelope do bundle assinado e os quatro payloads contra `schemas/v2`, depois das verificações de política e de relógio e antes de o verificador conferir o manifesto, os hashes dos payloads, as chaves e as assinaturas; as exportações experimentais do candidato passam pela mesma barreira. Um bundle que falha retorna `verified: false` com erros `schema: <JSON pointer> <keyword>[ <member>]` (no máximo 16, depois `schema: further errors not listed`) e sem detalhes criptográficos. Membros desconhecidos de objetos fechados são rejeitados; em objetos abertos, como o `target` do intent, os membros declarados mantêm suas restrições e apenas os adicionais não são inspecionados. `session_issued_at` e `session_expires_at` do manifesto devem ser strings quando presentes, não `null`. `date-time` segue a verificação do ajv-formats 3.0.1 do verificador de referência, que não é RFC 3339 estrito. O erro de parsing da política, `JSON parse error` e a detecção de versão (`Unknown DCP version`) do binding continuam vindo antes da V2-2. **Mudança de aceitação:** bundles inválidos pelo esquema que antes eram verificados agora são rejeitados. Não há API só de esquema. Veja o [mapa de cobertura](../../docs/conformance/SECURITY_COVERAGE.md#schema-and-cryptographic-api-boundary).

<a id="hash-operations"></a>

### Operações de hash

| Método | Retorno | Descrição |
|--------|---------|-------------|
| `dualHash(data)` | `DualHash` | Hash duplo SHA-256 + SHA3-256 |
| `sha3_256(data)` | `string` | Hash SHA3-256 em hexadecimal |
| `hashObject(obj)` | `string` | Hash SHA-256 de um objeto JSON, sempre com 64 caracteres hexadecimais minúsculos. Desde a 2.2.0 lança um `Error` quando o binding não consegue ler o valor, por exemplo um surrogate isolado, onde 2.1.3 devolve o envelope de erro como se fosse o hash |
| `dualMerkleRoot(leaves)` | `DualHash` | Raiz Merkle dupla da [VERIFICATION.md V2-11](../../../../spec/VERIFICATION.md#step-v2-11-verify-dual-hash-audit-chain-if-present) de um array não vazio de folhas `DualHash`, cada uma um digest hex de 32 bytes; lança exceção com um array vazio ou uma folha inválida. A raiz é hex em minúsculas. A partir da 2.1.3: a 2.1.1 e anteriores fazem hash do texto hex, então suas raízes de duas ou mais folhas diferem |

<a id="canonicalization-domain-separation"></a>

### Canonicalização e separação de domínios

| Método | Retorno | Descrição |
|--------|---------|-------------|
| `canonicalize(value)` | `string` | Canonicalização `dcp-jcs-v1` (baseada na JCS da RFC 8785) do valor tal como `JSON.stringify` o escreve, de modo que `NaN` e `±Infinity` viram `null`, e um `BigInt` ou um ciclo fazem `JSON.stringify` lançar seu próprio `TypeError`. Lança um `Error` (`canonicalize: …`) diante de uma fração ou de um valor que o binding não consegue ler, como um surrogate isolado. Desde a 2.2.0 lê o export rotulado, de modo que um valor cuja forma canônica começa com um membro `error`, como `{ error: 'x' }`, é canonicalizado; 2.1.3 lança um erro para ele |
| `domainSeparatedMessage(context, payloadHex)` | `string` | Mensagem com separação de domínios, em hexadecimal |
| `deriveKid(alg, publicKeyB64)` | `string` | Identificador de chave determinístico a partir do algoritmo e da chave pública, sempre com 32 caracteres hexadecimais minúsculos. Desde a 2.2.0 lança um `Error` diante de base64 inválido, onde 2.1.3 devolve o envelope de erro como se fosse o id de chave |

<a id="session-security"></a>

### Sessão e segurança

| Método | Retorno | Descrição |
|--------|---------|-------------|
| `generateSessionNonce()` | `string` | Nonce aleatório de 256 bits, representado por 64 caracteres hexadecimais |
| `verifySessionBinding(artifacts)` | `SessionBindingResult` | Verifica a consistência do nonce entre artefatos |
| `computeSecurityTier(intent, policyDecision?)` | `SecurityTierResult` | Calcula o nível de segurança adaptativo: routine/standard/elevated/maximum; `risk_score` vem da decisão de política |

<a id="payload-preparation"></a>

### Preparação do conteúdo

| Método | Retorno | Descrição |
|--------|---------|-------------|
| `preparePayload(payload)` | `PreparedPayload` | Canonicaliza o conteúdo e calcula seu hash |

<a id="bundle-building-signing"></a>

### Construção e assinatura de bundles

| Método | Retorno | Descrição |
|--------|---------|-------------|
| `buildBundle(opts)` | `CitizenshipBundleV2` | Constrói um bundle V2 com manifesto a partir de artefatos assinados com `signPayload`; `sessionNonce` usa por padrão o `session_nonce` do RPR |
| `signBundle(bundle, classicalSk, classicalKid, pqSk, pqKid, options?)` | `SignedBundleV2` | Assina um bundle com assinatura composta; `signer.id` é o `human_id` do RPR. Um manifesto com `session_expires_at` e sem `session_issued_at` recebe em `session_issued_at` o instante da assinatura. Próxima versão menor: um manifesto sem `session_expires_at` recebe o instante da assinatura mais a duração padrão do nível de segurança do bundle, tal como o verificador o calcula (86400 s routine, 14400 s standard, 3600 s elevated, 900 s maximum); uma expiração que já esteja no manifesto é mantida; `options.sessionExpiresAt` define outra, e `null` assina sem ela (`wasm_sign_bundle_without_session_expiry`); o export cru `wasm_sign_bundle` segue a mesma expiração padrão. Sob o `strict-v1` (no máximo 300 s), passe a expiração. O bundle recebido não é alterado |

<a id="proof-of-possession"></a>

### Prova de posse

| Método | Retorno | Descrição |
|--------|---------|-------------|
| `generateRegistrationPop(challenge, sk, alg)` | `SignatureEntry` | Gera uma prova de posse (PoP) para registrar uma chave |
| `verifyRegistrationPop(challenge, pop, pk, alg)` | `PopResult` | Verifica uma PoP |

<a id="utility"></a>

### Utilitários

| Método | Retorno | Descrição |
|--------|---------|-------------|
| `detectVersion(value)` | `string \| null` | Detecta a versão do protocolo DCP em um objeto JSON |

<a id="dcp-0509-types"></a>

### Tipos DCP-05–09

O SDK WASM inclui interfaces TypeScript para todos os artefatos DCP-05 a DCP-09, correspondentes aos tipos do SDK de Rust:

| Especificação | Interfaces |
|------|-----------|
| DCP-05 Ciclo de vida | `LifecycleState`, `CommissioningCertificate`, `VitalityReport`, `VitalityMetrics`, `DecommissioningRecord`, `TerminationMode`, `DataDisposition` |
| DCP-06 Sucessão | `DigitalTestament`, `SuccessionRecord`, `MemoryTransferManifest`, `MemoryTransferEntry`, `SuccessorPreference`, `MemoryClassification`, `TransitionType`, `MemoryDisposition` |
| DCP-07 Disputas | `DisputeRecord`, `ArbitrationResolution`, `JurisprudenceBundle`, `ObjectionRecord`, `DisputeType`, `EscalationLevel`, `DisputeStatus`, `ObjectionType`, `AuthorityLevel` |
| DCP-08 Direitos | `RightsDeclaration`, `RightEntry`, `ObligationRecord`, `RightsViolationReport`, `RightType`, `ComplianceStatus` |
| DCP-09 Delegação | `DelegationMandate`, `AdvisoryDeclaration`, `PrincipalMirror`, `InteractionRecord`, `AwarenessThreshold`, `ThresholdRule`, `AuthorityScopeEntry`, `ThresholdOperator`, `ThresholdAction` |

`domainSeparatedMessage()`, `compositeSign()` e `compositeVerify()` recebem o nome completo de um contexto que o
registro de Rust a partir do qual o pacote é compilado conhece. São 20: os 19 dos vetores de interop, entre eles
`DCP-AI.v2.Lifecycle`, `…Succession`, `…Dispute`, `…Rights`, `…Delegation` e `…Awareness`, e
`DCP-AI.v2.MandateAcknowledgment`. Dois contextos da tabela de [v2.0 § 4.1](../../../../spec/DCP-AI-v2.0.md) não estão entre
eles: `DCP-AI.v2.AlgorithmAdvisory` e `DCP-AI.v2.Governance`. Assinar ou verificar com o contexto do reconhecimento não
avalia nenhum reconhecimento nem nenhuma ativação.

São só tipos. O pacote não exporta nenhuma função de validade, de cadeia de mandatos, de admissão ou de ativação. É o escopo do piloto, não um limite dos navegadores: o backend de uma aplicação de navegador usa um dos quatro SDKs, e uma admissão calculada num navegador a partir de entradas que o cliente controla não autoriza nada num servidor. `verify_mandate_validity_at` e `verify_mandate_chain` estão no crate de Rust a partir do qual o pacote é compilado, e os demais SDKs têm os seus.

<a id="experimental-canonicalization-candidate-dcp-jcs-v2-opt-in"></a>
<a id="experimental-canonicalization-candidate-dcp-jcs-v2-opt-in-unreleased"></a>

## Experimental: candidato de canonicalização `dcp-jcs-v2` (ativação explícita)

Não é normativo nem está ativado: `dcp-jcs-v1` continua sendo o único perfil de canonicalização, e nenhum padrão, construtor, assinador ou verificador é alterado. Esses métodos estão disponíveis para quem os habilitar explicitamente inclusive no npm WASM 2.1.0. As interfaces WASM recebem apenas bytes; os valores do ambiente hospedeiro são verificados primeiro em JavaScript. Um bundle verificado pelo candidato não concede confiança ou admissão. Projeto e contrato: [`docs/proposals/canonicalization-candidate`](../../../../docs/proposals/canonicalization-candidate/README.md) (§15 entrada, §16 roteador, §17 verificador, §18 produtores).

| Método | Descrição |
|--------|-------------|
| `experimentalCandidateIngress(bytes)` | `{ status: 'accept', canonical, ... }` ou `{ status: 'reject', class, offset }` |
| `experimentalCandidateExtractUnit(bytes, transport)` | Unidade de um transporte `bare` ou `envelope` |
| `createExperimentalCandidateRouter(config)` | Roteia bytes; `historical` é um dos `experimentalWasmHistoricalAdapters` (`w1…` para objetos por `JSON.stringify`, `w2…` para texto); nenhum é escolhido por padrão |
| `createExperimentalCandidateVerifier(config).verify(bytes, policy?)` | Verifica os bytes originais com no máximo um verificador; lê o relógio de `Date.now` |
| `experimentalCandidateSignPayload(context, input, keys)` | Assina um artefato a partir de `{ bytes }` ou `{ value }` |
| `experimentalCandidateSignBundle(parts, signer, options)` | Monta e assina um bundle cujo manifesto identifica `dcp-jcs-v2` |
| `ExperimentalWasmCandidateProduceError` | Rejeição do domínio ou formato das entradas, antes de qualquer interface WASM assinar |

```typescript
import { readFileSync } from 'node:fs';
import { initDcp } from '@dcp-ai/wasm';

const wasmFile = new URL('dcp_ai_bg.wasm', import.meta.resolve('@dcp-ai/wasm/pkg'));
const dcp = await initDcp(`data:application/wasm;base64,${readFileSync(wasmFile).toString('base64')}`);

// The ingress decides on the original bytes: 1.0 is the integer 1, members are sorted.
const accepted = dcp.experimentalCandidateIngress(new TextEncoder().encode('{"b":1.0,"a":[]}'));
if (accepted.status === 'accept') console.log(new TextDecoder().decode(accepted.canonical)); // {"a":[],"b":1}

// A producer signs an artifact from those bytes (hybrid keys, today's composite signature).
const h = dcp.generateHybridKeypair();
const key = (k: typeof h.classical) => ({
  kid: k.kid ?? dcp.deriveKid(k.alg, k.public_key_b64), alg: k.alg, secretKeyB64: k.secret_key_b64, publicKeyB64: k.public_key_b64,
});
const artifact = dcp.experimentalCandidateSignPayload(
  'DCP-AI.v2.Intent', { bytes: new TextEncoder().encode('{"intent_id":"intent:1","risk":1.0}') },
  { classical: key(h.classical), pq: key(h.pq) },
);
console.log(artifact.signedPayload.payload_hash); // sha256:… of {"intent_id":"intent:1","risk":1}
```

<a id="low-level-api"></a>

## API de baixo nível

Também é possível usar diretamente as funções WASM, sem a camada TypeScript:

```javascript
import init, {
  wasm_generate_hybrid_keypair,
  wasm_composite_sign,
  wasm_composite_verify,
  wasm_build_bundle,
  wasm_sign_bundle,
  wasm_verify_signed_bundle_v2,
  wasm_ml_kem_768_keygen,
  wasm_ml_kem_768_encapsulate,
  wasm_ml_kem_768_decapsulate,
  wasm_dual_hash,
  wasm_compute_security_tier,
} from '@dcp-ai/wasm/pkg';

await init();

const keys = JSON.parse(wasm_generate_hybrid_keypair());
// ... raw functions return JSON text, or a plain string for a hash, a key id, a nonce,
// a domain-separated message (hex) or a canonical form
```

As funções cruas informam os erros em banda, como `{"error": "<message>"}`. Desde a 2.2.0 esse
envelope é JSON escapado. Antes, uma mensagem com uma barra invertida ou um caractere de controle, por exemplo de um nome
de chave, podia ser JSON inválido ou ser decodificada como outro texto. `wasm_canonicalize_v2` devolve a forma canônica
ou esse envelope, de modo que não consegue distinguir seu erro de um valor cuja forma canônica é `{"error": …}`. A 2.2.0 adiciona `wasm_canonicalize_v2_result`, que devolve `{"ok": true, "canonical": …}` ou
`{"ok": false, "error": …}`; `canonicalize()` o usa.

Consulte [example.html](../../../../sdks/wasm/example.html) para uma demonstração interativa completa no navegador.

<a id="security-tiers"></a>

## Níveis de segurança

`computeSecurityTier(intent, policyDecision?)` calcula o nível de segurança adaptativo (spec §14.2). `risk_score` vem da decisão de política (0 quando nenhuma é fornecida); um valor desconhecido ou ausente de `action_type`, `estimated_impact` ou `data_classes`, ou um `risk_score` ausente ou que não seja um inteiro de 0 a 1000, é considerado `elevated`. `intent.security_tier` só pode elevar o resultado. Aplica-se o nível mais alto correspondente.

| Nível | Condição (qualquer uma) | Modo de verificação | Intervalo de checkpoints |
|------|---------------|-------------------|---------------------|
| `routine` | Nenhuma das condições abaixo | `classical_only` | 50 |
| `standard` | `risk_score` 200–499, `estimated_impact: medium` | `hybrid_preferred` | 10 |
| `elevated` | `risk_score` 500–799, `pii` / `financial_data` / `health_data`, `initiate_payment`, `estimated_impact: high`, valores desconhecidos | `hybrid_required` | 1 |
| `maximum` | `risk_score` ≥ 800, `credentials` / `children_data` | `hybrid_required` | 1 |

<a id="algorithms-supported"></a>

## Algoritmos suportados

| Categoria | Algoritmo | Padrão |
|----------|-----------|----------|
| Assinatura clássica | Ed25519 | RFC 8032 |
| Assinatura pós-quântica | ML-DSA-65 | FIPS 204 |
| Assinatura pós-quântica sem estado | SLH-DSA-192f | FIPS 205 |
| Encapsulamento de chaves pós-quântico | ML-KEM-768 | FIPS 203 |
| Hashes | SHA-256 + SHA3-256 | FIPS 180-4, FIPS 202 |
| Canonicalização | `dcp-jcs-v1` | Baseada na RFC 8785 (JCS) |

<a id="development"></a>

## Desenvolvimento

<a id="prerequisites"></a>

### Pré-requisitos

```bash
# Install wasm-pack
curl https://rustwasm.github.io/wasm-pack/installer/init.sh -sSf | sh

# Install WASM target
rustup target add wasm32-unknown-unknown
```

<a id="run-rust-wasm-tests"></a>

### Executar os testes WASM de Rust

```bash
cd ../rust
wasm-pack test --headless --chrome -- --features wasm
```

<a id="conformance-in-a-browser"></a>

### Conformidade num navegador

O [wrapper de navegador](../../tools/conformance/README.md#browser-wrapper-dcpwasm-in-chrome) do kit executa no Chrome
os catálogos de conformidade, e chamadas diretas de `DcpWasm`, contra uma build deste pacote. O
[mapa de cobertura](../../docs/conformance/SECURITY_COVERAGE.md#public-interfaces-mp-03-08112026) indica o que cada
execução cobre.

<a id="license"></a>

## Licença

Apache-2.0
