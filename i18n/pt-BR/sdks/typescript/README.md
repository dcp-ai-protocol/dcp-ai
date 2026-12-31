<sub>[English](../../../../sdks/typescript/README.md) · [中文](../../../zh-CN/sdks/typescript/README.md) · [Español](../../../es/sdks/typescript/README.md) · [日本語](../../../ja/sdks/typescript/README.md) · **Português**</sub>

<a id="dcp-aisdk--typescript-sdk-for-dcp-ai-v20"></a>
<a id="dcp-aisdk-typescript-sdk-for-dcp-ai-v20"></a>

# @dcp-ai/sdk — SDK TypeScript para o DCP-AI v2.0

> Tradução informativa da [versão em inglês](../../../../sdks/typescript/README.md), atualizada em 31/12/2026. Em caso de divergência, prevalece a versão em inglês. Identificadores, comandos e blocos de código são mantidos sem tradução.

SDK oficial em TypeScript para o Digital Citizenship Protocol (DCP-AI). Crie, assine e verifique Citizenship Bundles com criptografia híbrida pós-quântica (Ed25519 + ML-DSA-65), assinaturas compostas, níveis de segurança adaptativos, comunicação entre agentes (A2A), observabilidade integrada e reforço para produção.

<a id="installation"></a>

## Instalação

**Publicado no npm (26/10/2026).** `@dcp-ai/sdk` 2.2.0 foi publicado como `latest` nessa data. Incluía as correções do verificador descritas em [SECURITY.md](../../../../SECURITY.md), confiança no principal e `strict-v1`, cadeias de delegação, a janela de recepção A2A e as APIs experimentais de `dcp-jcs-v2`. O candidato continuava opt-in e não normativo, com `dcp-jcs-v1` como padrão. Os exemplos abaixo usam APIs disponíveis desde a 2.2.0.

**`@dcp-ai/sdk` 2.2.1.** Esta versão também verifica os campos secundários SHA3-256 do [VERIFICATION.md V2-11](../../../../spec/VERIFICATION.md#step-v2-11-verify-dual-hash-audit-chain-if-present) quando estão presentes: `audit_merkle_root_secondary`, cada `prev_hash_secondary` e cada `intent_hash_secondary`. Os campos ausentes não são exigidos, então um bundle verificado pode não ter uma cadeia secundária completa; um campo presente que seja `null`, não seja uma string ou seja inconsistente é rejeitado. Não mudam as APIs, os campos de resultado, `dcp-jcs-v1` nem o tratamento de `hash_alg`. A versão 2.2.0 não verifica esses campos.

**`@dcp-ai/sdk` 2.3.0.** Publicada no npm em 05/11/2026. Em comparação com a 2.2.1:

- **Validação de esquemas V2-2.** `verifySignedBundleV2`, a API combinada de admissão e o verificador candidato experimental validam o envelope do bundle assinado e os quatro payloads contra `schemas/v2` antes de qualquer verificação de hash, chave ou assinatura. Bundles inválidos pelo esquema que eles aceitavam, como membros desconhecidos em objetos fechados ou horários de sessão `null` no manifesto, agora retornam `verified: false` com diagnósticos `schema: <pointer> <keyword>` (veja Validação de esquemas abaixo).
- **Mandatos.** `verifyMandateValidity` aplica um único contrato (um `mandate_id` não vazio, revogação exata, instantes RFC 3339 comparados em milissegundos, `valid_from` não posterior a `valid_until`, com os dois limites incluídos) e aceita um `now` opcional; uma data ausente ou malformada, antes aceita, é inválida. `verifyMandateChain` lê todos os instantes da mesma forma e rejeita um mandato raiz que repete um domínio.
- **`VerificationCache`.** Novas opções de adesão explícita `context` e `agentIds` (`VerificationCacheSetOptions`, `VerificationCacheLookupOptions`). Opções inválidas lançam uma exceção em vez de desativar a expiração ou o limite, `set` e `get` copiam os resultados, uma entrada expira exatamente ao completar seu TTL no relógio monotônico, e `invalidateByAgent` agora remove entradas.

Não mudam o formato de transmissão, as assinaturas, os perfis, `dcp-jcs-v1` nem as APIs experimentais de adesão explícita `dcp-jcs-v2`. Veja o [changelog](../../../../CHANGELOG.md#unreleased). O README do tarball da 2.3.0 é o que foi preparado antes da publicação dela e diz "prepared, not published"; tarballs publicados não podem mudar.

**`@dcp-ai/sdk` 2.4.0.** Publicada no npm em 09/11/2026. Em comparação com a 2.3.0:

- **Adicionado (adesão explícita).** `admitDelegatedBundleV2`, `admitSignedBundleV2FromBytes`, `createMandateAcknowledgment` e `evaluateDelegationActivationV2`; nenhum padrão as chama (veja [ADMISSION.md](../../docs/ADMISSION.md#delegation-bytes-and-acknowledgments-opt-in)).
- **Mudança de aceitação: Ed25519 P-ED-1.** A verificação de objetos V1 e o provedor Ed25519 V2 padrão também rejeitam uma chave pública ou um R que não seja uma codificação canônica ou que seja de ordem divisora de 8. Mantenha a evidência que falha como está; assine de novo com a mesma chave quando ela cumprir P-ED-1, faça a rotação de uma chave pública não canônica e substitua uma chave de ordem pequena.

Não mudam o formato de transmissão, as assinaturas, os perfis, `dcp-jcs-v1` nem as APIs experimentais de adesão explícita `dcp-jcs-v2`.

**`@dcp-ai/sdk` 2.5.0.** Publicada no npm em 30/11/2026. Em comparação com a 2.4.0:

- **Adicionado (adesão explícita): autorização multipartes sob o perfil `mpa-v1`.** `evaluateMultiPartyAuthorization`, `createMultiPartyPolicyStore`, `createMultiPartyRequest`, `createPartyAuthorization`, `buildMultiPartyAuthorization` e `checkMultiPartyAuthorizationStructure`; nenhum padrão as chama (veja [Autorização multipartes](#multi-party-authorization-the-mpa-v1-profile)). As versões anteriores exportam apenas os tipos do registro.
- **Corrigido: `canonicalizeV2` escreve um buraco de um array como `null`.** Em 2.4.0 e anteriores, com um buraco (`[1, , 3]`, `new Array(3)`, um elemento removido com `delete`) não escrevia nada entre as vírgulas, o que não é JSON, e `[,]` como `[]`. Nenhum resultado de verificação muda para um valor lido de JSON. Um hash que uma versão anterior calculou sobre um valor com um buraco não coincide mais com esse valor em memória; nunca coincidiu com o seu JSON.
- **Correção e mudança de aceitação: registros de rotação de chaves.** `verifyKeyRotation` só aceita cada chave se estiver em base64 canônico e o kid assinado for derivado dela, e o `new_key` do registro só se for a chave verificada. Na 2.4.0 e anteriores, um registro cujo `new_key` tivesse sido substituído por outra chave, com uma prova de posse assinada por essa chave, era verificado. Um registro cujos kids não são derivados das suas chaves, ou cujo `new_key` falta ou não é a chave verificada, deixa de ser válido; os registros criados com `createKeyRotation` com os kids derivados das chaves não mudam.

Não mudam o formato de transmissão, as assinaturas, os perfis existentes, `dcp-jcs-v1` nem as APIs experimentais de adesão explícita `dcp-jcs-v2`.

**`@dcp-ai/sdk` 2.6.0.** Publicada no npm em 31/12/2026 ([versões publicadas](../../../../docs/README.md#published-versions)). Em comparação com a 2.5.0:

- **Mudança de comportamento: uma sessão expira por padrão.** Sem um `session_expires_at` no manifesto, `signBundleV2` e `signBundleV2ClassicalOnly` agora escrevem a hora da assinatura mais a duração padrão do nível de segurança do bundle: 24 horas em `routine`, 4 horas em `standard`, 1 hora em `elevated` e 15 minutos em `maximum`. Depois disso, um verificador rejeita o bundle; antes ele não tinha fim. Para assinar evidência que é verificada mais tarde, como um recibo, peça que não expire: `sessionExpiresAt: null`. Os bundles já emitidos são verificados como antes.
- **Mudança de aceitação: inteiros além de ±(2^53 − 1).** `canonicalizeV2` e os verificadores os rejeitam, como rejeitam um número com decimais ([Errata 1](../../../../spec/CANONICALIZATION_PROFILE.md#8-errata) de `dcp-jcs-v1`). Cada linguagem lia um inteiro assim à sua maneira, então uma assinatura feita com um SDK podia falhar em outro. Um artefato assinado antes com um inteiro assim deixa de ser verificado; leve os inteiros maiores como strings decimais. Nenhum outro byte canônico muda.
- **Mudança de aceitação: cadeias de mandatos.** `verifyMandateChain` rejeita uma cadeia em que um mandato, a sua `sub_delegation` ou uma entrada de `authority_scope` tem um membro que o esquema não define. Antes ele era ignorado, então um limite escrito com outro nome não obrigava ninguém. As cadeias que seguem o esquema não mudam.
- **Mudança de comportamento: a vinculação de audiência precisa de `verifier_id`.** Com `require_audience_binding` e sem `verifier_id`, uma política de verificação aceitava um bundle vinculado a qualquer verificador. Agora `verifySignedBundleV2` lança um `TypeError`.
- **Mudança de aceitação: segredos de revogação de emergência.** `verifyEmergencyRevocationSecret` só aceita os 64 caracteres hexadecimais minúsculos que o gerador escreve; antes aceitava também outras grafias do mesmo segredo.
- **`shamirReconstruct` confere as suas partes.** Lança um erro com um índice repetido ou fora de 1 a 255, com uma parte vazia e com dados que não sejam um `Uint8Array`, e, com o novo segundo argumento `threshold`, se houver menos partes do que esse número.
- **Corrigido: `PQCheckpointManager`** cobre cada evento de auditoria com um checkpoint. Antes, um evento registrado enquanto um checkpoint era assinado ficava sem nenhum.

Não mudam o formato de transmissão, as assinaturas, os perfis existentes nem as APIs experimentais de adesão explícita `dcp-jcs-v2`.

```bash
npm install @dcp-ai/sdk@^2.6.0
```

Veja o [inventário de publicações npm](../../../../docs/NPM_RELEASES.md) para todas as versões.

Para desenvolver a partir de uma cópia do repositório, compile e instale o pacote local:

```bash
git clone https://github.com/dcp-ai-protocol/dcp-ai.git
cd dcp-ai/sdks/typescript && npm install && npm run build
cd /path/to/your-project && npm install /path/to/dcp-ai/sdks/typescript
```

<a id="quick-start-v1"></a>

## Início rápido (V1)

Um bundle V1 assinado com Ed25519. O RPR é assinado com a chave do principal e o passaporte com a do agente,
cada um sobre o JSON canônico do objeto sem o campo `signature`; `createAuditEntry` calcula
`intent_hash` e a cadeia `prev_hash`. `verifySignedBundle` verifica a assinatura do bundle, seus hashes e a
cadeia, não essas assinaturas internas: verifique-as você mesmo, como abaixo.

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

<a id="quick-start-v2"></a>

## Início rápido (V2)

Um bundle V2 com assinaturas híbridas (Ed25519 + ML-DSA-65): cada artefato é um `SignedPayload`
(`{ payload, payload_hash, composite_sig }`) assinado no seu contexto de separação de domínio; o principal assina
o RPR e o manifesto, e o agente, o passaporte, a intenção e a decisão de política.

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

**Expiração da sessão (2.6.0 e posteriores).** Sem `sessionExpiresAt`, `signBundleV2` e `signBundleV2ClassicalOnly` dão a um manifesto que não tem `session_expires_at` o instante da assinatura mais a duração padrão do nível de segurança do bundle, tal como o verificador o calcula a partir da intenção e da decisão de política: 86400 s routine, 14400 s standard, 3600 s elevated, 900 s maximum (`session_issued_at` é o instante da assinatura). Uma expiração que já esteja no manifesto é mantida; `sessionExpiresAt: '<RFC 3339>'` define outra; `sessionExpiresAt: null` assina sem ela. Sob o `strict-v1`, que permite no máximo 300 s, passe a expiração explicitamente.

<a id="api-reference"></a>

## Referência da API

<a id="core-crypto-v1"></a>

### Criptografia básica (V1)

| Função | Descrição |
|----------|-------------|
| `generateKeypair()` | Gera um par de chaves Ed25519 (`publicKeyB64`, `secretKeyB64`) |
| `signObject(obj, secretKeyB64)` | Assina um objeto e retorna a assinatura em base64 |
| `verifyObject(obj, signatureB64, publicKeyB64)` | Verifica uma assinatura com uma chave pública |
| `canonicalize(obj)` | Serialização JSON determinística (canônica) |
| `publicKeyFromSecret(secretKeyB64)` | Deriva a chave pública a partir de uma chave secreta |

<a id="crypto-providers-v2"></a>

### Provedores criptográficos (V2)

| Exportação | Descrição |
|--------|-------------|
| `Ed25519Provider` | Provedor de assinatura clássica Ed25519 |
| `MlDsa65Provider` | Provedor de assinatura pós-quântica ML-DSA-65 |
| `SlhDsa192fProvider` | Provedor de assinatura pós-quântica SLH-DSA-192f |
| `AlgorithmRegistry` | Registro que gerencia os provedores de algoritmos criptográficos disponíveis |
| `getDefaultRegistry()` | Retorna o registro de algoritmos único (singleton) |
| `registerDefaultProviders()` | Registra os provedores Ed25519, ML-DSA-65 e SLH-DSA-192f |
| `deriveKid(alg, publicKeyBytes)` | Deriva um identificador de chave a partir de uma chave pública |

<a id="composite-signatures-v2"></a>

### Assinaturas compostas (V2)

| Função | Descrição |
|----------|-------------|
| `compositeSign(registry, context, canonicalPayloadBytes, keys)` | Cria uma assinatura composta com algoritmos clássico + PQ |
| `compositeVerify(registry, context, canonicalPayloadBytes, compositeSig, classicalPubkeyB64, pqPubkeyB64?, strategy?)` | Verifica uma assinatura composta |
| `classicalOnlySign(registry, context, canonicalPayloadBytes, key)` | Assina somente com o algoritmo clássico (modo de contingência) |

<a id="security-tiers-v2"></a>

### Níveis de segurança (V2)

| Função | Descrição |
|----------|-------------|
| `computeSecurityTier(intent, policyDecision?, mandateChainTier?)` | Calcula um `SecurityTier` (routine, standard, elevated, maximum) a partir de uma intenção e do `risk_score` da decisão de política (spec §14.2); o `effective_tier` de uma cadeia de delegação verificada só pode elevá-lo; valores desconhecidos falham fechados para `elevated` |
| `maxTier(a, b)` | Retorna o mais alto de dois níveis de segurança |
| `tierToVerificationMode(tier)` | Mapeia um nível para o modo de verificação exigido |
| `tierToCheckpointInterval(tier)` | Mapeia um nível para o intervalo de checkpoints PQ |

<a id="bundle-building"></a>

### Construção de bundles

| Exportação | Versão | Descrição |
|--------|---------|-------------|
| `BundleBuilder` | V1 | Construtor fluente de Citizenship Bundles V1 |
| `BundleBuilderV2` | V2 | Construtor fluente de bundles V2 com níveis de segurança e hash duplo |
| `signBundle(bundle, options)` | V1 | Assina um bundle V1 com Ed25519 |
| `signBundleV2(bundle, options)` | V2 | Assina um bundle V2 com assinaturas compostas; por padrão, a sessão expira após a duração padrão do nível de segurança (`sessionExpiresAt: null` para nenhuma expiração) |
| `signBundleV2ClassicalOnly(bundle, options)` | V2 | Assina um bundle V2 somente com assinaturas clássicas; com a mesma expiração padrão e a mesma opção `sessionExpiresAt` |
| `verifySignedBundle(signedBundle, publicKeyB64)` | V1 | Verifica um bundle V1 assinado |
| `verifySignedBundleV2(signedBundle, registry, policy?)` | V2 | Verifica um bundle V2 assinado (composto ou clássico) pelo mais estrito entre o modo da política e o modo do nível de segurança; informa `resolved_tier` |

**Validação de esquemas (V2-2; a partir da 2.3.0).** `verifySignedBundleV2` e as demais funções de verificação V2 validam primeiro o envelope do bundle assinado e os quatro payloads contra `schemas/v2`, depois das verificações de política e de relógio e antes de o verificador conferir o manifesto, os hashes dos payloads, as chaves e as assinaturas; `admitSignedBundleV2`, que verifica primeiro, e o verificador experimental do candidato passam pela mesma barreira, enquanto `evaluateAdmissionV2` recebe um resultado anterior e não a executa. Um bundle que falha retorna `verified: false` com erros `schema: <JSON pointer> <keyword>[ <member>]` (no máximo 16, depois `schema: further errors not listed`) e sem detalhes criptográficos. Membros desconhecidos de objetos fechados são rejeitados; em objetos abertos, como o `target` do intent, os membros declarados mantêm suas restrições e apenas os adicionais não são inspecionados. `session_issued_at` e `session_expires_at` do manifesto devem ser strings quando presentes, não `null`. `date-time` segue a verificação do ajv-formats 3.0.1 do verificador de referência, que não é RFC 3339 estrito. Um membro com valor `undefined` conta como ausente, como na canonicalização. **Mudança de aceitação:** bundles inválidos pelo esquema que antes eram verificados agora são rejeitados. Não há API só de esquema. Veja o [mapa de cobertura](../../docs/conformance/SECURITY_COVERAGE.md#schema-and-cryptographic-api-boundary).

<a id="bundle-optimization-v2"></a>

### Otimização de bundles (V2)

| Exportação | Descrição |
|--------|-------------|
| `suggestPresentationMode(tier, opts)` | Recomenda um modo de apresentação conforme o nível de segurança e se é um primeiro contato ou uma relação de confiança já existente |
| `presentFull(bundle)` | Apresentação completa do bundle (sem omissões) |
| `presentCompact(bundle, pqCheckpointRef)` | Apresentação compacta: remove a assinatura PQ e, no lugar dela, referencia o checkpoint PQ mais próximo |
| `presentReference(bundle, verificationEndpoint)` | Apresentação só por referência: hash do bundle, nonce de sessão e um endpoint para verificar ou obter o bundle completo |
| `presentIncremental(baseBundle, updatedBundle, baseAuditCount)` | Apresentação incremental em relação a um bundle base verificado: novas entradas de auditoria, checkpoints PQ, manifesto e assinatura atualizados |
| `VerificationCache` | Armazena em cache resultados de verificação pelo hash do bundle. Um acerto não verifica de novo a confiança, a revogação nem a sessão, e nada é invalidado automaticamente; portanto, verifique novamente para a admissão. A partir da 2.3.0, um `context` opcional escolhido por quem chama separa locatários ou políticas, `get` retorna uma cópia e `invalidateByAgent` remove as entradas do agente e todas as armazenadas sem `agentIds`; na 2.2.1 publicada a chave é apenas o hash e `invalidateByAgent` não remove nada; portanto, use `invalidateByKid` ou `clear()` ([detalhes](../../../../docs/API_REFERENCE.md#verificationcache)) |

<a id="pq-checkpoints-v2"></a>

### Checkpoints PQ (V2)

| Exportação | Descrição |
|--------|-------------|
| `PQCheckpointManager` | Gerencia a criação periódica de checkpoints pós-quânticos |
| `createPQCheckpoint(registry, events, sessionNonce, keys)` | Cria um checkpoint com assinatura PQ sobre entradas de auditoria |
| `auditEventsMerkleRoot(events)` | Calcula uma raiz de Merkle a partir de entradas de auditoria |

<a id="dual-hash-v2"></a>

### Hash duplo (V2)

| Função | Descrição |
|----------|-------------|
| `sha256Hex(data)` | Hash SHA-256 (string hexadecimal) |
| `sha3_256Hex(data)` | Hash SHA3-256 (string hexadecimal) |
| `dualHash(data)` | Retorna `{ sha256, sha3_256 }` para um hash duplo resistente à computação quântica |
| `dualMerkleRoot(leaves)` | Calcula uma raiz de Merkle usando folhas de hash duplo |

<a id="a2a-protocol-dcp-04"></a>

### Protocolo A2A (DCP-04)

Estas funções constroem as mensagens `A2A_HELLO` e `A2A_WELCOME` e cifram as mensagens de uma sessão. Elas não autenticam a contraparte, e verificar o bundle dela também não: o [DCP-04 §3](../../../../spec/DCP-04.md#3-handshake-protocol) está em revisão.

| Função | Descrição |
|----------|-------------|
| `createAgentDirectory(organization, agents)` | Cria um diretório de agentes em memória |
| `findAgentByCapability(directory, requiredCapabilities)` | Encontra agentes por capacidade num diretório |
| `findAgentById(directory, agentId)` | Encontra um agente pelo ID |
| `createHello(initiatorBundle, kemPublicKeyB64, requestedCapabilities, securityTier)` | Cria uma mensagem Hello do handshake A2A |
| `createWelcome(responderBundle, kemPublicKeyB64, kemCiphertextB64, resolvedTier)` | Cria uma mensagem de resposta Welcome A2A |
| `deriveSessionId(agentIdA, agentIdB, nonceA, nonceB, sessionKey)` | Deriva um ID de sessão a partir dos nonces do handshake |
| `createCloseMessage(sessionId, reason, finalSequence, auditSummaryHash)` | Cria uma mensagem de encerramento de sessão |
| `createSession(sessionId, sessionKey, localAgentId, remoteAgentId, securityTier, rekeyingInterval?)` | Cria uma sessão A2A cifrada |
| `encryptMessage(session, payload)` | Cifra uma mensagem dentro de uma sessão A2A |
| `decryptMessage(session, message)` | Decifra uma mensagem dentro de uma sessão A2A; cada sequência é aceita uma única vez dentro da janela de 1000 mensagens (DCP-04 §8.4) |
| `needsRekeying(session)` | Verifica se uma sessão precisa de rotação de chaves |
| `generateResumeProof(session, lastSeenSequence)` | Gera uma prova para retomar a sessão |
| `verifyResumeProof(session, lastSeenSequence, proof)` | Verifica uma prova de retomada de sessão |

**Revisão 2 do handshake (`dcp-a2a/r2`).** `createR2Initiator` e `createR2Responder` executam o handshake completo de
uma [revisão proposta](../../../../docs/proposals/a2a-handshake-r2/README.md). Elas autenticam os dois agentes e dão a
cada lado uma `R2Session` com a sua própria camada de registros. A proposta não é normativa, e o DCP-04 §3 continua em
revisão. É código-fonte na `main`, não está em nenhuma versão publicada. Não interopera com as funções acima. Veja a
[referência da API](../../../../docs/API_REFERENCE.md#a2a-handshake-r2).

<a id="observability"></a>

### Observabilidade

| Exportação | Descrição |
|--------|-------------|
| `dcpTelemetry` | Instância única de telemetria |
| `dcpTelemetry.init(config)` | Inicializa a telemetria com o nome do serviço e o exportador |
| `dcpTelemetry.startSpan(name)` | Inicia um span de rastreamento nomeado |
| `dcpTelemetry.endSpan(span)` | Encerra um span de rastreamento |
| `dcpTelemetry.recordSignLatency(ms)` | Registra a métrica de latência de assinatura |
| `dcpTelemetry.getMetricsSummary()` | Retorna um resumo agregado das métricas |

<a id="production-hardening"></a>

### Reforço para produção

| Exportação | Descrição |
|--------|-------------|
| `DcpErrorCode` | Enumeração de códigos de erro estruturados |
| `DcpProtocolError` | Classe de erro tipada para falhas no nível do protocolo |
| `createDcpError(code, details?)` | Fábrica para criar erros DCP estruturados |
| `isDcpError(error)` | Type guard para `DcpProtocolError` |
| `RateLimiter` | Limitador de taxa de janela fixa |
| `AdaptiveRateLimiter` | Limitador de taxa que se ajusta conforme a carga |
| `CircuitBreaker` | Disjuntor (circuit breaker) para chamadas externas |
| `withRetry(fn, config?)` | Tenta novamente uma função assíncrona com espera progressiva |

<a id="other-v2"></a>

### Outras da V2

| Exportação | Descrição |
|--------|-------------|
| `generateSessionNonce()` | Gera um nonce de sessão criptográfico |
| `domainSeparatedMessage(context, canonicalPayloadBytes)` | Prefixa uma mensagem com um separador de domínio |
| `generateEmergencyRevocationToken()` | Gera um segredo de revogação e o seu compromisso de token `sha256:` |
| `buildEmergencyRevocation({ agentId, humanId, revocationSecret })` | Monta uma solicitação de revogação de emergência a partir do segredo de revogação |
| `shamirSplit(secret, threshold, totalShares)` | Divide um segredo em `totalShares` partes; quaisquer `threshold` delas o reconstroem |
| `shamirReconstruct(shares, threshold?)` | Reconstrói um segredo a partir de pelo menos `threshold` partes (2 por padrão), com índices distintos de 1 a 255 |
| `generatePiiSalt()` | Gera um `pii_salt` (32 bytes aleatórios em hexadecimal). Defina-o no RPR antes de assiná-lo e mantenha-o privado: `blindRpr` o omite do registro cegado, mas o RPR completo o mantém |
| `blindRpr(rpr)` | Substitui os dados pessoais de um RPR (`legal_name`, `contact`) por um compromisso de hash com sal; lança uma exceção se `rpr.pii_salt` estiver ausente ou malformado |
| `verifyBlindedRpr(fullRpr, blindedRpr)` | Verifica se um RPR ocultado corresponde ao registro completo; `warnings` sinaliza um compromisso legado sem sal |
| `isBlindedRpr(rpr)` | Type guard para `BlindedResponsiblePrincipalRecordV2` |
| `computePiiHash(rpr)` | Calcula o compromisso de hash sobre os campos de dados pessoais de um RPR e o `pii_salt` (sem `pii_salt`: o valor sem sal, obsoleto) |
| `CborEncoder` | Classe codificadora CBOR |
| `CborDecoder` | Classe decodificadora CBOR |
| `cborEncode(value)` | Codifica um valor em bytes CBOR |
| `cborDecode(data)` | Decodifica bytes CBOR para um valor |

<a id="admission-trusted-principals-and-strict-v1"></a>
<a id="admission-trusted-principals-and-strict-v1-unreleased"></a>

### Admissão: Trusted Principals e strict-v1

Um bundle verificado é assinado pelas chaves que ele lista; isso não prova quem é o principal. A admissão aceita um bundle somente quando as assinaturas de principal foram feitas com chaves de um principal que consta no seu conjunto de confiança e, opcionalmente, sob o perfil `strict-v1` fixado pelo operador (assinaturas híbridas, audiência assinada, uma sessão de no máximo 300 s, um snapshot de revogação recente).

```typescript
// Fragment, not a complete program: trustSetJson and the strict-v1 settings come from operator configuration, signedBundle from the request, snapshot from your revocation source, registry as in the V2 Quick Start.
import { admitSignedBundleV2, createPrincipalTrustStore, resolveStrictV1Profile } from '@dcp-ai/sdk';

const trust = createPrincipalTrustStore(trustSetJson); // AdmissionConfigError on a bad trust set
const profile = resolveStrictV1Profile({ profile: 'strict-v1', verifier_id: 'api.acme.example' });
const result = await admitSignedBundleV2(signedBundle, registry, { profile, trust, revocation: snapshot });
// result.verified, result.principal_trust, result.profile_compliance, result.admitted,
// result.action_authorized (always false), result.errors [{ code, message }]
```

- `verifySignedBundleV2(bundle, registry, policy, { now })` aceita um relógio opcional e informa `details.signer_keys`; sem eles, comporta-se como antes.
- `evaluateAdmissionV2` avalia um resultado de verificação que você já tem (sem criptografia, sem E/S); `revocationSubjects` lista aquilo por que uma fonte de revogação precisa responder.
- Guia: [`docs/ADMISSION.md`](../../../../docs/ADMISSION.md). Especificação e códigos: [`spec/profiles/admission`](../../../../spec/profiles/admission/README.md).

<a id="multi-party-authorization-the-mpa-v1-profile"></a>

### Autorização multipartes: o perfil `mpa-v1`

Um registro de autorização multipartes não decide nada sozinho: o seu `required_parties` não é assinado e cada papel é escrito pela parte que o assina. Sob o perfil opt-in `mpa-v1`, `authorized` é verdadeiro apenas quando partes diferentes que a sua política lista para o alvo assinaram, com os dois componentes de assinatura e com chaves que o seu conjunto de confiança lista para elas, exatamente a operação, o alvo e os parâmetros que você está prestes a realizar, para este verificador e dentro da janela de validade, e atingem o seu limiar e os seus papéis obrigatórios.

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

- O conjunto de políticas e o conjunto de confiança vêm da sua configuração, nunca do registro nem de uma requisição. `required_parties` e os papéis escritos no registro não decidem.
- A avaliação não guarda estado: se a operação não é idempotente, consuma `request_id` e execute de forma atômica.
- `createMultiPartyRequest`, `createPartyAuthorization` e `buildMultiPartyAuthorization` constroem e assinam um registro; `checkMultiPartyAuthorizationStructure` verifica apenas a sua forma e não verifica nenhuma assinatura.
- A partir de `@dcp-ai/sdk` 2.5.0. Especificação e códigos: [`spec/profiles/multi-party`](../../../../spec/profiles/multi-party/README.md).

<a id="delegation-chains-dcp-09-35"></a>
<a id="delegation-chains-dcp-09-35-unreleased"></a>

### Cadeias de delegação (DCP-09 §3.5)

Uma pessoa delega a um agente com um mandato raiz; esse agente pode repassar parte da sua autoridade a outro agente
com um submandato que ele mesmo assina, e assim por diante. Cada salto só pode restringir o que recebeu, e toda a cadeia
é verificada offline até chegar à pessoa.

| Função | Descrição |
|----------|-------------|
| `createDelegationMandate(registry, humanKeys, params)` | Mandato raiz assinado pela pessoa (`human_composite_sig`); `sub_delegation` e `minimum_security_tier` são opcionais |
| `createSubMandate(registry, delegatorKeys, parent, params)` | Submandato assinado pelo agente do pai (`delegator_composite_sig`, contexto `DCP-AI.v2.SubMandate`) |
| `verifyMandateValidity(mandate, revokedIds, now?)` | O `mandate_id`, a revogação local e a janela de validade de um mandato em `now` (instantes RFC 3339 em milissegundos, com os dois limites incluídos); uma janela ausente, malformada ou invertida não é válida. Não verifica assinatura, escopo nem cadeia, e não autoriza nada. A partir da 2.3.0; retorna `{ valid, reason? }` |
| `verifyMandateChain(registry, chain, revokedIds, keys, now?)` | Verifica a cadeia a partir da raiz: assinaturas até a pessoa, vínculos com o pai e profundidade, `sub_delegation`, janelas de validade aninhadas, atenuação (ações, `data_classes` e `limits` só se restringem), o nível de segurança mínimo e a revogação; retorna `{ valid, errors, depth, effective_tier }`. Os tempos são instantes RFC 3339 em milissegundos e `now` é truncado para baixo no milissegundo; um valor de relógio inválido (`NaN`, `Infinity`, um `Date` inválido ou outro tipo) dá `verification time is not an instant` (a partir da 2.3.0). Um domínio repetido no `authority_scope` de um mesmo mandato, inclusive na raiz, faz a cadeia ser rejeitada; os domínios são comparados como strings exatas, sem dobra de maiúsculas, recorte nem normalização Unicode (a partir da 2.3.0) |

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

<a id="experimental-canonicalization-candidate-dcp-jcs-v2-opt-in"></a>
<a id="experimental-canonicalization-candidate-dcp-jcs-v2-opt-in-unreleased"></a>

### Experimental: candidato de canonicalização `dcp-jcs-v2` (opt-in)

Não é normativo nem está ativo: `dcp-jcs-v1` continua sendo o único perfil de canonicalização, e nenhum padrão,
construtor, assinante ou verificador muda. Estas APIs existem apenas para quem optar por usá-las, inclusive no npm SDK 2.2.0. Um bundle candidato verificado não concede confiança nem admissão. Projeto, regras e contrato
completo: [`docs/proposals/canonicalization-candidate`](../../../../docs/proposals/canonicalization-candidate/README.md)
(§15 entrada, §16 roteador, §17 verificador, §18 produtores).

| Exportação | Descrição |
|--------|-------------|
| `experimentalCandidateIngress(bytes)` | Verifica os bytes originais de uma unidade: `{ status: 'accept', value, canonical, canonicalSha256 }` ou `{ status: 'reject', class, offset }` |
| `experimentalCandidateExtractUnit(bytes, transport)` | Extrai a unidade de um transporte `bare` ou `envelope` |
| `createExperimentalCandidateRouter(config)` | Roteia bytes: `reject`, `v1_path` (por um decodificador histórico nomeado) ou `candidate` |
| `createExperimentalCandidateVerifier(config).verify(bytes, registry, policy?, options?)` | Verifica a partir dos bytes originais com no máximo um verificador: o atual para `dcp-jcs-v1` e, para o candidato, o atual aceitando exatamente `dcp-jcs-v2` |
| `experimentalHistoricalAdapters` | Os decodificadores medidos (`bufferUtf8JsonParse`, `textDecoderJsonParse`); nenhum é o padrão |
| `experimentalCandidateSignPayload(registry, context, input, keys)` | Assina um artefato a partir de `{ bytes }` ou `{ value }`; sem perfil |
| `experimentalCandidateSignBundle(registry, parts, signer, options)` | Monta e assina um bundle cujo manifesto nomeia `dcp-jcs-v2` |
| `ExperimentalCandidateProduceError` | Uma rejeição pelo domínio ou pela forma das entradas, lançada antes de chamar qualquer assinante (`class`, `part`, `path`, `offset`); os erros de chave, registro e provedor continuam os atuais |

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

<a id="dcp-0509-extended-protocol-modules"></a>

### DCP-05–09: módulos estendidos do protocolo

| Módulo | Especificação | Exportações principais |
|--------|------|-------------|
| `lifecycle` | DCP-05 | `LifecycleState`, `CommissioningCertificate`, `VitalityReport`, `DecommissioningRecord`, `VitalityMetrics`, `TerminationMode`, `DataDisposition` |
| `succession` | DCP-06 | `DigitalTestament`, `SuccessionRecord`, `MemoryTransferManifest`, `MemoryTransferEntry`, `MemoryClassification`, `SuccessorPreference`, `TransitionType`, `MemoryDisposition` |
| `conflict-resolution` | DCP-07 | `DisputeRecord`, `ObjectionRecord`, `DisputeType`, `DisputeStatus`, `EscalationLevel`, `ObjectionType` |
| `arbitration` | DCP-07 | `ArbitrationResolution`, `JurisprudenceBundle`, `AuthorityLevel` |
| `rights` | DCP-08 | `RightsDeclaration`, `RightEntry`, `ObligationRecord`, `RightsViolationReport`, `RightType`, `ComplianceStatus` |
| `delegation` | DCP-09 | `DelegationMandate`, `AdvisoryDeclaration`, `PrincipalMirror`, `InteractionRecord`, `AuthorityScopeEntry` |
| `awareness-threshold` | DCP-09 | `AwarenessThreshold`, `ThresholdRule`, `ThresholdOperator`, `ThresholdAction` |
| `principal-mirror` | DCP-09 | `PrincipalMirror` (reexportação com utilitários de construção) |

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

<a id="v2-types"></a>

## Tipos V2

Principais tipos exportados pelo SDK:

- `SignedPayload` — Invólucro de dados assinados com metadados de assinatura composta
- `CompositeSignature` — Contém os componentes de assinatura clássico + PQ
- `KeyEntry` — Entrada de chave pública com algoritmo, kid e material de chave
- `SecurityTier` — `'routine' | 'standard' | 'elevated' | 'maximum'`
- `VerifierPolicy` — Política do verificador: modo padrão e modos específicos por `risk_tier`; o nível de segurança só pode tornar o modo mais estrito
- `PQCheckpoint` — Checkpoint pós-quântico sobre entradas de auditoria
- `A2ASession` — Estado de uma sessão cifrada entre agentes
- `A2AMessage` — Envelope de mensagem A2A cifrada
- `TelemetryConfig` — Configuração do subsistema de observabilidade

**Tipos do DCP-05–09:**

- `LifecycleState` — `'commissioned' | 'active' | 'declining' | 'decommissioned'`
- `CommissioningCertificate` — Registro de comissionamento do agente com condições
- `VitalityReport` — Métricas periódicas de saúde e desempenho
- `DecommissioningRecord` — Registro de fim de vida com destinação dos dados
- `DigitalTestament` — Planejamento da sucessão com destinação da memória
- `SuccessionRecord` — Registro de uma sucessão concluída
- `MemoryTransferManifest` — Manifesto classificado de transferência de memória
- `DisputeRecord` — Registro de conflito com níveis de escalonamento
- `ArbitrationResolution` — Resultado de uma arbitragem com autoridade vinculante
- `JurisprudenceBundle` — Coleção de precedentes para resolver disputas
- `RightsDeclaration` — Direitos do agente com acompanhamento da conformidade
- `ObligationRecord` — Obrigação com status de cumprimento
- `RightsViolationReport` — Relatório de violação com gravidade
- `DelegationMandate` — Delegação de autoridade com escopo definido
- `AwarenessThreshold` — Regras que acionam a intervenção humana (human-in-the-loop)
- `PrincipalMirror` — Snapshot das preferências do principal

<a id="a2a-protocol"></a>

## Protocolo A2A

Estas funções constroem as mensagens `A2A_HELLO` e `A2A_WELCOME` e cifram as mensagens de uma sessão. Elas não autenticam a contraparte, e verificar o bundle dela também não: o [DCP-04 §3](../../../../spec/DCP-04.md#3-handshake-protocol) está em revisão.

Comunicação cifrada entre agentes:

```typescript
// Fragment, not a complete program: sessionId and sessionKey come from the A2A handshake, remoteSession is the peer's session.
import { createSession, encryptMessage, decryptMessage } from '@dcp-ai/sdk';

// Create encrypted A2A session
const session = createSession(sessionId, sessionKey, 'agent:a', 'agent:b', 'elevated');
const encrypted = encryptMessage(session, { action: 'negotiate', data: { offer: 10 } });
const decrypted = decryptMessage(remoteSession, encrypted);
// The same message delivered again throws: each sequence is accepted once.
```

<a id="observability-1"></a>
<a id="observability_1"></a>

## Observabilidade

A telemetria exige instrumentação explícita: chame os métodos de spans e métricas ao redor das operações que deseja observar. A inicialização por si só não instrumenta operações criptográficas. Este exemplo apenas inicializa a telemetria e lê o resumo atual:

```typescript
import { dcpTelemetry } from '@dcp-ai/sdk';

dcpTelemetry.init({ serviceName: 'my-agent', enabled: true, exporterType: 'console' });

// Read metrics explicitly recorded so far; initialization alone records no crypto operations
const summary = dcpTelemetry.getMetricsSummary();
```

<a id="dependencies"></a>

## Dependências

- `ajv` + `ajv-formats` — Validação de JSON Schema
- `tweetnacl` + `tweetnacl-util` — Criptografia Ed25519
- `json-stable-stringify` — JSON determinístico
- `@noble/post-quantum` — Assinaturas pós-quânticas ML-DSA-65 e SLH-DSA

<a id="development"></a>

## Desenvolvimento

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

<a id="license"></a>

## Licença

Apache-2.0
