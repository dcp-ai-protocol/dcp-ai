<sub>[English](../../../../sdks/rust/README.md) · [中文](../../../zh-CN/sdks/rust/README.md) · [Español](../../../es/sdks/rust/README.md) · [日本語](../../../ja/sdks/rust/README.md) · **Português**</sub>

<a id="dcp-ai-rust-sdk"></a>

# dcp-ai — SDK Rust

**Publicação Rust (26/10/2026).** Rust `dcp-ai` 2.11.0 está publicado no crates.io, incluindo correções do verificador, admissão e APIs experimentais opt-in. `dcp-jcs-v1` continua sendo o perfil normativo padrão. Veja [Rust 2.11.0](../../../../docs/RUST_RELEASE.md).

> Tradução informativa do [README em inglês](../../../../sdks/rust/README.md), atualizada em 31/12/2026. Identificadores e blocos de código, incluindo comentários, são preservados no idioma original para manter os exemplos verificados.

SDK oficial em Rust para o Digital Citizenship Protocol (DCP v2.0). Oferece tipos baseados em Serde, criptografia pós-quântica híbrida (Ed25519 + ML-DSA-65 + SLH-DSA-192f + ML-KEM-768), assinaturas compostas com vinculação `pq_over_classical`, cadeias de hash duplas, observabilidade com OpenTelemetry, comportamento DCP-04..09 e suporte opcional a WebAssembly.

A verificação confere a integridade e as assinaturas; não estabelece confiança no principal, admissão nem autorização para agir. O verificador V2 confere a cadeia de auditoria primária e, desde a 2.11.1, os elos, hashes de intenção e raiz Merkle secundários SHA3-256 opcionais que estejam presentes (os ausentes não são exigidos); a versão 2.11.0 não verifica os campos secundários. Consulte [a limitação documentada do verificador](../../../../docs/STORAGE_AND_ANCHORING.md#dual-hash-chains) e use as APIs de admissão abaixo quando for necessário estabelecer confiança.

<a id="installation"></a>

## Instalação

**SDK Rust.** Desde a 2.11.0, este SDK inclui construção e assinatura de bundles V2, admissão com confiança explícita no principal e `strict-v1`, cadeias de delegação, correções do verificador e APIs experimentais opt-in de `dcp-jcs-v2`. `dcp-jcs-v1` continua normativo e padrão. Evidências inválidas aceitas por versões anteriores podem agora ser rejeitadas. A criptografia de sessões A2A e sua janela de replay não estão implementadas em Rust; as funções de descoberta e handshake continuam disponíveis.

**SDK Rust 2.11.1.** Esta versão também verifica os campos secundários SHA3-256 do [VERIFICATION.md V2-11](../../../../spec/VERIFICATION.md#step-v2-11-verify-dual-hash-audit-chain-if-present) quando estão presentes: `audit_merkle_root_secondary`, cada `prev_hash_secondary` e cada `intent_hash_secondary`. Os campos ausentes não são exigidos, então um bundle verificado pode não ter uma cadeia secundária completa; um campo presente que seja `null`, não seja uma string ou seja inconsistente é rejeitado. Não mudam as APIs, os campos de resultado, `dcp-jcs-v1` nem o tratamento de `hash_alg`. A versão 2.11.0 não verifica esses campos.

**SDK Rust 2.13.0.** Publicada no crates.io em 05/11/2026. A 2.12.0 preparada em 30/10/2026 nunca foi publicada e foi substituída. Em comparação com a 2.11.1:

- **Validação de esquemas V2-2.** `verify_signed_bundle_v2`, `…_with_policy` e `…_at`, incluindo o build WASM, validam o envelope do bundle assinado e os quatro payloads contra `schemas/v2` antes de qualquer verificação de hash, chave ou assinatura. Bundles inválidos pelo esquema que antes eram aceitos agora falham com diagnósticos `schema: <pointer> <keyword>`.
- **`RawAuditEventV2` e `RawAuditEventError`** (novos) guardam uma entrada de auditoria recebida como o valor decodificado (veja Entradas de auditoria recebidas abaixo).
- **`wasm_dual_merkle_root`** (com a feature `wasm`) calcula a raiz Merkle dupla da V2-11 e retorna um erro para uma folha que não seja um digest hex de 32 bytes.
- **Mandatos.** `verify_mandate_validity` compara a janela como instantes, não mais como texto, e `verify_mandate_validity_at` (novo) recebe o instante da verificação. `verify_mandate_chain` rejeita um mandato raiz que repete um domínio.

Na 2.13.0, a telemetria informa `2.13.0`. Não mudam o formato de transmissão, as assinaturas, os perfis, `dcp-jcs-v1` nem as APIs experimentais de adesão explícita `dcp-jcs-v2`. Veja o [changelog](../../../../CHANGELOG.md#unreleased). O README do crate da 2.13.0 é o que foi preparado antes da publicação dele e diz "prepared, not published"; um crate publicado não pode mudar.

**SDK Rust 2.14.0.** Publicada no crates.io em 09/11/2026. Em comparação com a 2.13.0:

- **Adicionado (adesão explícita).** `admit_delegated_bundle_v2`, `admit_signed_bundle_v2_from_bytes`, `create_mandate_acknowledgment` e `evaluate_delegation_activation_v2` (`dcp_ai::v2`); nenhum padrão as chama (veja [ADMISSION.md](../../docs/ADMISSION.md#delegation-bytes-and-acknowledgments-opt-in)).
- **Mudança de aceitação: Ed25519 P-ED-1.** A verificação de objetos V1 e o provedor Ed25519 V2 padrão também rejeitam uma chave pública ou um R que não seja uma codificação canônica ou que seja de ordem divisora de 8. Mantenha a evidência que falha como está; assine de novo com a mesma chave quando ela cumprir P-ED-1, faça a rotação de uma chave pública não canônica e substitua uma chave de ordem pequena.
- **Feature `wasm`.** O novo export cru `wasm_canonicalize_v2_result` devolve um resultado rotulado, e o `{"error": …}` que os exports devolvem é JSON escapado.
- **Feature `otlp`.** Exige `anyhow` 1.0.103 ou posterior e `tokio` 1.53.3 ou posterior (RUSTSEC-2026-0190, RUSTSEC-2026-0386); os builds padrão e `wasm` não selecionam nenhum dos dois. Um projeto cujo próprio `Cargo.lock` ativa `otlp` os atualiza com `cargo update -p anyhow -p tokio`. O mínimo também deixa de fora a linha corrigida 1.51.x do tokio (1.51.6 ou posterior) ao ativar `otlp`; isso não significa que a 1.51.6 seja vulnerável: o Cargo não consegue aceitar as duas linhas.

Na 2.14.0, a telemetria informa `2.14.0`. Não mudam o formato de transmissão, as assinaturas, os perfis, `dcp-jcs-v1` nem as APIs experimentais de adesão explícita `dcp-jcs-v2`.

**SDK Rust 2.15.0.** Publicada no crates.io em 30/11/2026. Em comparação com a 2.14.0:

- **Adicionado (adesão explícita): autorização multipartes sob o perfil `mpa-v1`.** `evaluate_multi_party_authorization`, `MultiPartyPolicyStore::from_json`, `create_multi_party_request`, `create_party_authorization`, `build_multi_party_authorization` e `check_multi_party_authorization_structure`, em `dcp_ai::v2::multi_party_auth`; nenhum padrão as chama (veja [spec/profiles/multi-party](../../spec/profiles/multi-party/README.md)).
- **Correção e mudança de aceitação: registros de rotação de chaves.** `verify_key_rotation` só aceita cada chave se estiver em base64 canônico e o kid assinado for derivado dela, e o `new_key` do registro só se for a chave verificada; cada provedor recebido deve ser o do algoritmo da sua assinatura, e `create_key_rotation` recusa um algoritmo da chave nova que não seja o do novo provedor. Na 2.14.0 e anteriores, um registro cujo `new_key` tivesse sido substituído por outra chave, com uma prova de posse assinada por essa chave, era verificado. Um registro cujos kids não são derivados das suas chaves, ou cujo `new_key` falta ou não é a chave verificada, deixa de ser válido; os registros criados com `create_key_rotation` com os kids derivados das chaves não mudam.
- **Obsoleto: `verify_multi_party_authorization`.** Mantém os parâmetros e o resultado e leva `#[deprecated]`: verifica a forma de um registro e não verifica nenhuma assinatura.

Na 2.15.0, a telemetria informa `2.15.0`. Não mudam o formato de transmissão, as assinaturas, os perfis existentes, `dcp-jcs-v1` nem as APIs experimentais de adesão explícita `dcp-jcs-v2`.

**SDK Rust 2.16.0.** Publicada no crates.io em 31/12/2026 ([versões publicadas](../../../../docs/README.md#published-versions)). Em comparação com a 2.15.0:

- **Mudança de comportamento: uma sessão expira por padrão.** Sem um `session_expires_at` no manifesto, `sign_bundle_v2` agora escreve a hora da assinatura mais a duração padrão do nível de segurança do bundle: 24 horas em `routine`, 4 horas em `standard`, 1 hora em `elevated` e 15 minutos em `maximum`. Depois disso, um verificador rejeita o bundle; antes ele não tinha fim. Para assinar evidência que é verificada mais tarde, como um recibo, peça que não expire: `sign_bundle_v2_without_session_expiry`. Os bundles já emitidos são verificados como antes.
- **Mudança de aceitação: inteiros além de ±(2^53 − 1).** `canonicalize_v2` e os verificadores os rejeitam, como rejeitam um número com decimais ([Errata 1](../../../../spec/CANONICALIZATION_PROFILE.md#8-errata) de `dcp-jcs-v1`). Cada linguagem lia um inteiro assim à sua maneira, então uma assinatura feita com um SDK podia falhar em outro. Um artefato assinado antes com um inteiro assim deixa de ser verificado; leve os inteiros maiores como strings decimais. Nenhum outro byte canônico muda.
- **Mudança de aceitação: cadeias de mandatos.** `verify_mandate_chain` rejeita uma cadeia em que um mandato, a sua `sub_delegation` ou uma entrada de `authority_scope` tem um membro que o esquema não define. Antes ele era ignorado, então um limite escrito com outro nome não obrigava ninguém. As cadeias que seguem o esquema não mudam.
- **Mudança de comportamento: a vinculação de audiência precisa de `verifier_id`.** Com `require_audience_binding` e sem `verifier_id`, uma política de verificação aceitava um bundle vinculado a qualquer verificador. Agora os verificadores respondem que o bundle não está verificado, com esse erro.
- **Mudança de aceitação: segredos de revogação de emergência.** `verify_emergency_revocation_secret` só aceita os 64 caracteres hexadecimais minúsculos que o gerador escreve; antes aceitava também outras grafias do mesmo segredo.
- **Corrigido: uma chave secreta curta.** `sign_object` devolve um erro com uma chave secreta de menos de 32 bytes. Antes terminava em um panic.

A telemetria informa `2.16.0`. Não mudam o formato de transmissão, as assinaturas, os perfis existentes nem as APIs experimentais de adesão explícita `dcp-jcs-v2`.

```toml
[dependencies]
dcp-ai = "2.16.0"
```

Com exportação OpenTelemetry/OTLP:

```toml
[dependencies]
dcp-ai = { version = "2.16.0", features = ["otlp"] }
```

Para suporte a WebAssembly:

```toml
[dependencies]
dcp-ai = { version = "2.16.0", features = ["wasm"] }
```

<a id="features"></a>

## Funcionalidades

| Área | Estado |
|---|---|
| Provedores Ed25519 / ML-DSA-65 / SLH-DSA-192f / ML-KEM-768 | Sim |
| Assinaturas compostas (`pq_over_classical`) e verificação | Sim |
| JSON canônico v2 e separação de domínios | Sim |
| Hash duplo (SHA-256 + SHA3-256) e raízes Merkle | Sim |
| Verificação de bundles (V1 + V2; V2 sob uma política do verificador e o nível de segurança, `verify_signed_bundle_v2_with_policy`) | Sim |
| Construção e assinatura de bundles V2 (`dcp_ai::v2::bundle`: `build_bundle_v2`, `sign_bundle_v2`; `wasm_build_bundle` / `wasm_sign_bundle` da funcionalidade `wasm` as chamam; ainda sem checkpoints PQ) | Sim |
| Ciclo de vida dos agentes DCP-05 (comissionamento / vitalidade / descomissionamento) | Sim |
| Sucessão digital DCP-06 (testamento, transferência de memória, cerimônia) | Sim |
| Resolução de disputas, arbitragem e jurisprudência DCP-07 | Sim |
| Direitos, obrigações e conformidade DCP-08 | Sim |
| Delegação DCP-09 e cadeias de delegação verificáveis (`create_sub_mandate`, `verify_mandate_chain`, §3.5), limiar de consciência e espelho do principal | Sim |
| Descoberta A2A DCP-04, handshake e derivação do identificador de sessão; não autentica a contraparte: o [DCP-04 §3](../../../../spec/DCP-04.md#3-handshake-protocol) está em revisão | Sim |
| Criptografia de sessão A2A DCP-04 com AES-256-GCM | _Adiada para uma versão posterior_ |
| Revisão 2 do handshake do DCP-04 (`dcp-a2a/r2`, uma proposta) em `dcp_ai::v2::a2a_r2`: `R2Initiator`, `R2Responder` e `R2Session`. Autentica os dois agentes e tem a sua própria troca de chaves (X-Wing) e camada de registros AES-256-GCM. Código-fonte na `main`, não está em nenhuma versão publicada nem no WASM ([API](../../../../docs/API_REFERENCE.md#a2a-handshake-r2)) | Sim |
| Funções auxiliares de nonce de sessão, mecanismo de níveis de segurança (`compute_security_tier(&intent, Some(&policy_decision))`, especificação §14.2; `compute_security_tier_with_floor` acrescenta o nível de uma cadeia de delegação), revogação de emergência | Sim |
| Checkpoints PQ adiados e `PQCheckpointManager` | Sim |
| RPR ocultado e funções auxiliares de avisos sobre algoritmos | Sim |
| Autorização multipartes sob o perfil `mpa-v1` (`evaluate_multi_party_authorization`, spec/profiles/multi-party) | Sim (2.15.0). As versões anteriores têm apenas a verificação da estrutura (`verify_multi_party_authorization`), que não verifica nenhuma assinatura |
| Códigos de erro canônicos (38 compartilhados entre todos os SDKs) e `detect_wire_format` | Sim |
| Exportador OpenTelemetry / OTLP (funcionalidade opcional `otlp`) | Sim |
| Admissão: principais confiáveis e perfil `strict-v1` | Sim |
| Candidato de canonicalização `dcp-jcs-v2` (entrada, roteador, verificador de bytes, produtores) | Experimental e de adesão explícita; não normativo |

<a id="quickstart"></a>

## Início rápido

```rust
use dcp_ai::crypto::{generate_keypair, sign_object, verify_object, hash_object};
use serde_json::json;

fn main() {
    // 1. Generate Ed25519 keypair
    let (public_key_b64, secret_key_b64) = generate_keypair();
    println!("Public Key: {}", public_key_b64);

    // 2. Sign an object
    let obj = json!({
        "agent_id": "agent-001",
        "action": "api_call"
    });
    let signature = sign_object(&obj, &secret_key_b64).unwrap();

    // 3. Verify signature
    let valid = verify_object(&obj, &signature, &public_key_b64).unwrap();
    println!("Verified: {}", valid); // true

    // 4. SHA-256 hash
    let hash = hash_object(&obj);
    println!("SHA-256: {}", hash);
}
```

<a id="verify-a-signed-bundle"></a>

### Verificar um bundle assinado

```rust
// Needs citizenship_bundle.signed.json in the working directory and the signer's public key in place of BASE64_PUBLIC_KEY.
use dcp_ai::verify::verify_signed_bundle;
use serde_json;
use std::fs;

fn main() {
    let data = fs::read_to_string("citizenship_bundle.signed.json").unwrap();
    let signed_bundle: serde_json::Value = serde_json::from_str(&data).unwrap();

    let result = verify_signed_bundle(&signed_bundle, Some("BASE64_PUBLIC_KEY"));
    println!("Verified: {}", result.verified);
    if let Some(errors) = &result.errors {
        println!("Errors: {:?}", errors);
    }
}
```

<a id="api-reference"></a>

## Referência da API

<a id="crypto-dcp_aicrypto"></a>

### Criptografia (`dcp_ai::crypto`)

| Função | Assinatura | Descrição |
|----------|-----------|-------------|
| `generate_keypair()` | `() -> (String, String)` | Retorna `(public_key_b64, secret_key_b64)` |
| `sign_object(obj, secret_key_b64)` | `(&Value, &str) -> Result<String, String>` | Assina e retorna base64 |
| `verify_object(obj, sig_b64, pub_b64)` | `(&Value, &str, &str) -> Result<bool, String>` | Verifica a assinatura |
| `canonicalize(obj)` | `(&Value) -> String` | JSON determinístico |
| `hash_object(obj)` | `(&Value) -> String` | SHA-256 hexadecimal |
| `merkle_root_from_hex_leaves(leaves)` | `(&[String]) -> Option<String>` | Raiz Merkle |

<a id="verification-dcp_aiverify"></a>

### Verificação (`dcp_ai::verify`)

```rust
// Signature (not runnable)
fn verify_signed_bundle(
    signed_bundle: &Value,
    public_key_b64: Option<&str>,
) -> VerificationResult
```

Verifica: assinatura Ed25519, `bundle_hash`, `merkle_root`, cadeia de `intent_hash` e cadeia de `prev_hash`.

<a id="types-dcp_aitypes"></a>

### Tipos (`dcp_ai::types`)

```rust
// Declarations, fields elided (not runnable)
pub struct ResponsiblePrincipalRecord { ... }
pub struct AgentPassport { ... }
pub struct Intent { ... }
pub struct IntentTarget { ... }
pub struct PolicyDecision { ... }
pub struct AuditEntry { ... }
pub struct AuditEvidence { ... }
pub struct CitizenshipBundle { ... }
pub struct SignedBundle { ... }
pub struct BundleSignature { ... }
pub struct Signer { ... }
pub struct VerificationResult {
    pub verified: bool,
    pub errors: Vec<String>,
}
```

Todas as estruturas implementam `Serialize` + `Deserialize` (serde).

<a id="v2-types-dcp_aiv2types"></a>

### Tipos V2 (`dcp_ai::v2::types`)

A V2 inclui estruturas derivadas de Serde para todos os artefatos de DCP-05 a DCP-09:

| Especificação | Tipos |
|------|-------|
| DCP-05 | `LifecycleState`, `CommissioningCertificate`, `VitalityReport`, `VitalityMetrics`, `DecommissioningRecord`, `TerminationMode`, `DataDisposition` |
| DCP-06 | `DigitalTestament`, `SuccessionRecord`, `MemoryTransferManifest`, `MemoryTransferEntry`, `SuccessorPreference`, `MemoryClassification`, `TransitionType`, `MemoryDisposition` |
| DCP-07 | `DisputeRecord`, `ArbitrationResolution`, `JurisprudenceBundle`, `ObjectionRecord`, `DisputeType`, `EscalationLevel`, `DisputeStatus`, `ObjectionType`, `AuthorityLevel` |
| DCP-08 | `RightsDeclaration`, `RightEntry`, `ObligationRecord`, `RightsViolationReport`, `RightType`, `ComplianceStatus` |
| DCP-09 | `DelegationMandate`, `AdvisoryDeclaration`, `PrincipalMirror`, `InteractionRecord`, `AwarenessThreshold`, `ThresholdRule`, `AuthorityScopeEntry` |

Constantes de separação de domínios: `CTX_LIFECYCLE`, `CTX_SUCCESSION`, `CTX_DISPUTE`, `CTX_RIGHTS`, `CTX_DELEGATION`, `CTX_AWARENESS`

Todas as estruturas derivam `Debug`, `Clone`, `Serialize` e `Deserialize`. As enumerações usam `#[serde(rename_all = "snake_case")]`. Campos opcionais usam `Option<T>` com `#[serde(skip_serializing_if = "Option::is_none")]`.

**Entradas de auditoria recebidas (a partir da 2.13.0).** `AuditEventV2` e `AuditEvidenceV2` servem para produzir entradas. Decodificar neles uma entrada recebida e codificá-la de novo perde um `null` explícito (em `evidence`, `prev_hash_secondary` e `intent_hash_secondary`) e qualquer membro desconhecido, e transforma um `pq_checkpoint_ref` ausente em `null`. Isso muda os bytes canônicos da entrada e pode quebrar a cadeia `prev_hash` ou a raiz Merkle de auditoria. Para guardar uma entrada recebida, use `RawAuditEventV2`: ele guarda o `serde_json::Value` decodificado, então cada membro, em qualquer profundidade, mantém sua presença e seu `null`, inclusive os desconhecidos, e serializa esse valor como está. Só rejeita o que não é um objeto JSON (`RawAuditEventError`). Mantém o que o `serde_json` decodificou, não o texto original, nunca repara nem assina de novo, e mantém a evidência inválida como está, para que um verificador a rejeite pelo mesmo motivo. `typed()` é uma visão com perdas para ler campos. Para guardar um bundle recebido, guarde-o como chegou e verifique isso.

<a id="bundles-dcp_aiv2bundle-unreleased"></a>

### Bundles (`dcp_ai::v2::bundle`)

| Função | Descrição |
|----------|-------------|
| `build_bundle_v2(&rpr, &passport, &intent, &policy, &audit_entries, session_nonce)` | Constrói o bundle V2 a partir dos quatro `SignedPayload` e da trilha de auditoria. Confere cada `payload_hash` e o `session_nonce` de cada artefato e entrada de auditoria e escreve o manifesto com ambas as raízes Merkle de auditoria; uma trilha vazia recebe raízes de 64 zeros |
| `sign_bundle_v2(bundle, &classical, &pq)` | Aplica uma assinatura composta ao manifesto sob `CTX_BUNDLE` e retorna `{bundle, signature}`, com `signer.id` igual ao `human_id` da RPR. Coloque `session_expires_at` ou `intended_verifier` no manifesto antes de assinar; com `session_expires_at` e sem `session_issued_at`, define `session_issued_at` como o instante da assinatura. A partir da 2.16.0, um manifesto sem `session_expires_at` recebe o instante da assinatura mais a duração padrão do nível de segurança do bundle, tal como o verificador o calcula a partir da intenção e da decisão de política (86400 s routine, 14400 s standard, 3600 s elevated, 900 s maximum); sob o `strict-v1` (no máximo 300 s), defina-a você mesmo |
| `sign_bundle_v2_without_session_expiry(bundle, &classical, &pq)` | `sign_bundle_v2` sem a expiração padrão: um manifesto sem `session_expires_at` é assinado sem ela (uma expiração que já esteja no manifesto é mantida). A partir da 2.16.0 |

**Validação de esquemas (V2-2; a partir da 2.13.0).** `verify_signed_bundle_v2`, `…_with_policy` e `…_at` validam primeiro o envelope do bundle assinado e os quatro payloads contra `schemas/v2`, depois das verificações de política e de relógio e antes de o verificador conferir o manifesto, os hashes dos payloads, as chaves e as assinaturas; `admit_signed_bundle_v2`, que verifica primeiro, e o verificador experimental do candidato passam pela mesma barreira, enquanto `evaluate_admission_v2` recebe um resultado anterior e não a executa. Um bundle que falha retorna `verified: false` com erros `schema: <JSON pointer> <keyword>[ <member>]` (no máximo 16, depois `schema: further errors not listed`) e sem detalhes criptográficos. Membros desconhecidos de objetos fechados são rejeitados; em objetos abertos, como o `target` do intent, os membros declarados mantêm suas restrições e apenas os adicionais não são inspecionados. `session_issued_at` e `session_expires_at` do manifesto devem ser strings quando presentes, não `null`. `date-time` segue a verificação do ajv-formats 3.0.1 do verificador de referência, que não é RFC 3339 estrito. Elas recebem um `serde_json::Value` já parseado: o que o serde_json se recusa a parsear (um surrogate isolado, `1e400`) é um erro de parsing de quem chama. **Mudança de aceitação:** bundles inválidos pelo esquema que antes eram verificados agora são rejeitados. Não há API só de esquema. Veja o [mapa de cobertura](../../docs/conformance/SECURITY_COVERAGE.md#schema-and-cryptographic-api-boundary).

<a id="delegation-chains-dcp_aiv2delegation-dcp-09-35-unreleased"></a>
<a id="delegation-chains-dcp_aiv2delegation-dcp-09-35"></a>

### Cadeias de delegação (`dcp_ai::v2::delegation`, DCP-09 §3.5)

| Função | Descrição |
|----------|-------------|
| `create_delegation_mandate_with_options(ed, pq, human_classical, human_pq, params, &MandateChainOptions)` | Mandato raiz assinado pela pessoa, com `sub_delegation` e `minimum_security_tier` opcionais |
| `create_sub_mandate(ed, pq, classical, pq_key, &parent, SubMandateParams { .. })` | Submandato assinado pelo agente do mandato pai sob o contexto `DCP-AI.v2.SubMandate` |
| `verify_mandate_validity(&mandate, &revoked_ids)` / `verify_mandate_validity_at(&mandate, &revoked_ids, now_millis)` | O `mandate_id`, a revogação local e a janela de validade de um mandato em `now` (instantes RFC 3339 em milissegundos, com os dois limites incluídos); uma janela ausente, malformada ou invertida não é válida. Não verifica assinatura, escopo nem cadeia, e não autoriza nada. A partir da 2.13.0 |
| `verify_mandate_chain(&chain, &revoked_ids, &MandateChainKeys { human_keys, agent_keys }, now_millis)` | Verifica a cadeia offline, começando pela raiz (assinaturas até a pessoa, vínculos e profundidade, `sub_delegation`, validade aninhada, restrição de ações, `data_classes` e `limits`, nível mínimo e revogação); retorna `MandateChainResult { valid, errors, depth, effective_tier }`. Os tempos são instantes RFC 3339 em milissegundos inteiros, como nos outros SDKs; `None` é o horário atual. Um domínio repetido no `authority_scope` de um mesmo mandato, inclusive na raiz, faz a cadeia ser rejeitada; os domínios são comparados como strings exatas, sem dobra de maiúsculas, recorte nem normalização Unicode (a partir da 2.13.0) |

<a id="admission-dcp_aiv2-specprofilesadmission-unreleased"></a>
<a id="admission-dcp_aiv2-specprofilesadmission"></a>

### Admissão (`dcp_ai::v2`, spec/profiles/admission)

Determina se um bundle V2 verificado é admitido como evidência de um principal no qual o operador já confia, opcionalmente sob o perfil `strict-v1`. O conjunto de confiança, o perfil e a fonte de revogação vêm do operador, nunca do bundle nem da requisição.

| Função | Descrição |
|----------|-------------|
| `verify_signed_bundle_v2_at(&b, &policy, now_ms)` | `verify_signed_bundle_v2_with_policy` em `now_ms` (milissegundos desde a época Unix), usado em todas as verificações temporais; as outras duas funções de verificação usam o relógio do sistema. Retorna `V2VerificationDetails`: o mesmo `V2VerificationResult` em `result`, e `signer_keys`, que lista, para cada assinatura composta conferida, a chave resolvida de cada componente e se ela foi verificada. `V2VerificationResult` mantém sua forma de dez campos, e as outras duas funções mantêm suas assinaturas |
| `PrincipalTrustStore::from_json(&json)` | Carrega um conjunto de confiança (`schemas/v2/principal_trust_set.schema.json`) |
| `resolve_strict_v1_profile(&json)` | Carrega um perfil `strict-v1` (`schemas/v2/admission_profile.schema.json`); `policy()`, `verifier_id()`, `max_session_duration_seconds()` e `max_revocation_age_seconds()` são somente leitura |
| `revocation_subjects(&b, &verification)` | O `agent_id` do passaporte e os kids ordenados das chaves verificadas dos signatários, para a fonte de revogação do operador |
| `evaluate_admission_v2(&b, &verification, &AdmissionOptions { .. })` | Admissão a partir de um resultado de verificação, sem criptografia nem E/S |
| `admit_signed_bundle_v2(&b, &AdmitOptions { .. })` | Verifica em `now_ms` (relógio do sistema quando `None`) sob a política do perfil, ou sob `policy` sem um perfil, e então avalia |

Um conjunto de confiança ou perfil que não pode ser carregado, um perfil sem conjunto de confiança e um perfil com política do chamador retornam `AdmissionConfigError { code, message }`. `AdmissionResult` é serializado com as chaves de §5.2 (`verified`, `verification`, `principal_trust`, `profile`, `profile_compliance`, `admitted`, `action_authorized`, `recorded_decision`, `trust_set_version`, `errors`); `action_authorized` é sempre `false`. A `verifier_policy` de um perfil pode restringir `accepted_classical_algs` e `accepted_pq_algs`, o que é aplicado pelo verificador; ela fixa `min_classical`, `min_pq`, `accepted_hash_algs` e `max_key_age_days` nos valores padrão.

```rust
// Fragment, inside a function returning a Result: profile_json, trust_set_json, signed_bundle, now_ms and revocation_source come from your application.
use dcp_ai::v2::{
    evaluate_admission_v2, resolve_strict_v1_profile, revocation_subjects, verify_signed_bundle_v2_at,
    AdmissionOptions, PrincipalTrustStore,
};

let profile = resolve_strict_v1_profile(&profile_json)?;
let trust = PrincipalTrustStore::from_json(&trust_set_json)?;
let verification = verify_signed_bundle_v2_at(&signed_bundle, profile.policy(), now_ms);
// Ask the operator's revocation source about these; None when it cannot answer.
let snapshot: Option<serde_json::Value> = revocation_source(&revocation_subjects(&signed_bundle, &verification));
let result = evaluate_admission_v2(
    &signed_bundle,
    &verification,
    &AdmissionOptions { profile: Some(&profile), trust: Some(&trust), revocation: snapshot.as_ref(), now_ms },
)?;
if result.admitted {
    // Authentic evidence from a trusted principal; not an authorization to act.
}
```

<a id="experimental-canonicalization-candidate-dcp-jcs-v2-opt-in-unreleased"></a>
<a id="experimental-canonicalization-candidate-dcp-jcs-v2-opt-in"></a>

### Experimental: candidato de canonicalização `dcp-jcs-v2` (adesão explícita)

Não é normativo nem está ativo: `dcp-jcs-v1` continua sendo o único perfil de canonicalização, e nenhum padrão, construtor, assinante ou verificador muda. Esses módulos estão disponíveis em 2.11.0 somente por adesão explícita. Um bundle candidato verificado não concede confiança nem admissão. Projeto e contrato: [`docs/proposals/canonicalization-candidate`](../../../../docs/proposals/canonicalization-candidate/README.md) (§15 entrada, §16 roteador, §17 verificador, §18 produtores).

| Módulo | API |
|---|---|
| `dcp_ai::v2::experimental_candidate_ingress` | `experimental_candidate_ingress(&[u8])`: `CandidateIngressOutcome::Accept { value, canonical, canonical_sha256 }` ou `Reject { class, offset }` |
| `dcp_ai::v2::experimental_candidate_router` | `CandidateRouter::new(CandidateRouterConfig { transport, accepted_profiles, historical })`; decodificador `HistoricalAdapter::serde_json_from_slice()`, nenhum padrão |
| `dcp_ai::v2::experimental_candidate_verify` | `CandidateVerifier::new(config)` e `verify_at(input, policy, now_ms)` |
| `dcp_ai::v2::experimental_candidate_produce` | `sign_payload(context, &CandidateInput, &CandidateKeys)` e `sign_bundle(&BundleParts, &BundleSigner, &BundleOptions)`; `ProduceError::Reject` para o domínio ou a forma das entradas (antes de executar qualquer assinante), `Usage`, `Provider` |

```rust
use dcp_ai::providers::{ed25519::Ed25519Provider, ml_dsa_65::MlDsa65Provider};
use dcp_ai::v2::composite_ops::CompositeKeyInfo;
use dcp_ai::v2::crypto_provider::CryptoProvider;
use dcp_ai::v2::experimental_candidate_ingress::{experimental_candidate_ingress, CandidateIngressOutcome};
use dcp_ai::v2::experimental_candidate_produce::{sign_payload, CandidateInput, CandidateKeys};

fn main() {
    // The ingress decides on the original bytes: 1.0 is the integer 1, members are sorted.
    if let Ok(CandidateIngressOutcome::Accept { canonical, .. }) = experimental_candidate_ingress(br#"{"b":1.0,"a":[]}"#) {
        println!("{}", String::from_utf8(canonical).unwrap()); // {"a":[],"b":1}
    }
    if let Ok(CandidateIngressOutcome::Reject { class, offset }) = experimental_candidate_ingress(br#"{"a":1,"a":2}"#) {
        println!("{} {}", class.as_str(), offset); // DUPLICATE_KEY 7
    }

    // A producer signs an artifact from those bytes (hybrid keys, today's composite signature).
    let key = |p: &dyn CryptoProvider| {
        let k = p.generate_keypair().unwrap();
        CompositeKeyInfo { kid: k.kid, alg: p.alg().to_string(), secret_key_b64: k.secret_key_b64, public_key_b64: k.public_key_b64 }
    };
    let keys = CandidateKeys { classical: key(&Ed25519Provider), pq: Some(key(&MlDsa65Provider)) };
    let input = CandidateInput::Bytes(br#"{"intent_id":"intent:1","risk":1.0}"#.to_vec());
    let artifact = sign_payload("DCP-AI.v2.Intent", &input, &keys).unwrap();
    println!("{}", artifact.signed_payload["payload_hash"]); // "sha256:..." of {"intent_id":"intent:1","risk":1}
}
```

<a id="feature-wasm"></a>

### Funcionalidade `wasm`

Quando a funcionalidade `wasm` está habilitada, o crate expõe bindings WebAssembly:

```rust
// Declarations of the wasm-bindgen exports, bodies elided (not runnable)
// Available via wasm-bindgen
fn wasm_verify_signed_bundle(json: &str, pub_key: Option<String>) -> String;
fn wasm_verify_signed_bundle_v2(json: &str, policy_json: Option<String>) -> String; // default policy when None; V1 bundles are rejected under a policy
fn wasm_hash_object(json: &str) -> String;
fn wasm_generate_keypair() -> String;
fn wasm_build_bundle(rpr_json: &str, passport_json: &str, intent_json: &str, policy_json: &str, audit_entries_json: &str, session_nonce: &str) -> String;
fn wasm_sign_bundle(bundle_json: &str, classical_sk_b64: &str, classical_kid: &str, pq_sk_b64: &str, pq_kid: &str) -> String;
```

Compilar para WASM:

```bash
cargo build --target wasm32-unknown-unknown --features wasm
```

<a id="development"></a>

## Desenvolvimento

```bash
# Build
cargo build

# Tests
cargo test

# Build with WASM
cargo build --features wasm

# Build for WASM target
cargo build --target wasm32-unknown-unknown --features wasm
```

<a id="dependencies"></a>

### Dependências

- `serde` + `serde_json` — Serialização
- `sha2` — SHA-256
- `sha3` — SHA3-256 (cadeias de hash duplas)
- `ed25519-dalek` — Criptografia Ed25519
- `fips203` / `fips204` / `fips205` — ML-KEM-768, ML-DSA-65 e SLH-DSA-192f (FIPS 203 / 204 / 205)
- `rand` — Geração de números aleatórios
- `base64` — Codificação Base64
- `hex` — Codificação hexadecimal
- `wasm-bindgen` (opcional) — Bindings WASM

<a id="license"></a>

## Licença

Apache-2.0
