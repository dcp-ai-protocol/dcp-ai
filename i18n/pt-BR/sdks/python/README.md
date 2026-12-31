<sub>[English](../../../../sdks/python/README.md) · [中文](../../../zh-CN/sdks/python/README.md) · [Español](../../../es/sdks/python/README.md) · [日本語](../../../ja/sdks/python/README.md) · **Português**</sub>

<a id="dcp-ai--python-sdk"></a>
<a id="dcp-ai-python-sdk"></a>

# dcp-ai — SDK Python

> Tradução informativa da [versão em inglês](../../../../sdks/python/README.md), atualizada em 31/12/2026. Em caso de divergência, prevalece a versão em inglês. Identificadores, comandos e blocos de código são mantidos sem tradução.

SDK oficial em Python para o Digital Citizenship Protocol (DCP v2.0). Modelos Pydantic v2, assinaturas híbridas pós-quânticas (Ed25519 + ML-DSA-65, além de SLH-DSA-192f), a primitiva KEM ML-KEM-768, assinaturas compostas com vinculação `pq_over_classical`, assinatura e verificação de bundles V1 e V2, observabilidade com OpenTelemetry, o comportamento do DCP-04 ao DCP-09 e uma CLI completa.

<a id="installation"></a>

## Instalação

**SDK Python.** Desde a 2.10.0, este SDK inclui as correções do verificador V2, confiança no principal e `strict-v1`, cadeias de delegação, janela de recepção A2A, workers de revogação limitados e as APIs experimentais opt-in de `dcp-jcs-v2`. Também inclui os adaptadores FastAPI, LangChain, OpenAI e CrewAI corrigidos. `dcp-jcs-v1` continua sendo o padrão normativo. Instale com:

**SDK Python 2.10.1.** Esta versão também verifica os campos secundários SHA3-256 do [VERIFICATION.md V2-11](../../../../spec/VERIFICATION.md#step-v2-11-verify-dual-hash-audit-chain-if-present) quando estão presentes: `audit_merkle_root_secondary`, cada `prev_hash_secondary` e cada `intent_hash_secondary`. Os campos ausentes não são exigidos, então um bundle verificado pode não ter uma cadeia secundária completa; um campo presente que seja `null`, não seja uma string ou seja inconsistente é rejeitado. Não mudam as APIs, os campos de resultado, `dcp-jcs-v1` nem o tratamento de `hash_alg`. A versão 2.10.0 não verifica esses campos.

**SDK Python 2.10.2.** Publicada no PyPI em 05/11/2026. Em comparação com a 2.10.1:

- **Validação de esquemas V2-2.** `verify_signed_bundle_v2` e as demais funções de verificação V2, e portanto o middleware do FastAPI e as pontes, validam o envelope do bundle assinado e os quatro payloads contra `schemas/v2` antes de qualquer verificação de hash, chave ou assinatura. Bundles inválidos pelo esquema que antes eram aceitos agora falham com diagnósticos `schema: <pointer> <keyword>`.
- **Mandatos.** `verify_mandate_validity` aplica um único contrato e retorna um resultado em vez de lançar uma exceção; `now=` deve ser um `datetime` com fuso horário. Os IDs revogados, anotados como `set[str]`, agora são verificados como `collections.abc.Set` (um `set`, um `frozenset` ou uma visão de chaves de um dict): uma lista ou uma string, toleradas antes, são recusadas. `verify_mandate_chain` lê todos os instantes da mesma forma e rejeita um mandato raiz que repete um domínio.

Não mudam o formato de transmissão, as assinaturas, os perfis, `dcp-jcs-v1` nem as APIs experimentais de adesão explícita `dcp-jcs-v2`. Veja o [changelog](../../../../CHANGELOG.md#unreleased). O README do wheel e do sdist da 2.10.2 é o que foi preparado antes da publicação deles e diz "prepared, not published"; arquivos publicados não podem mudar.

**SDK Python 2.11.0.** Publicada no PyPI em 09/11/2026. Em comparação com a 2.10.2:

- **Adicionado (adesão explícita).** `admit_delegated_bundle_v2`, `admit_signed_bundle_v2_from_bytes`, `create_mandate_acknowledgment` e `evaluate_delegation_activation_v2`; nenhum padrão as chama (veja [ADMISSION.md](../../docs/ADMISSION.md#delegation-bytes-and-acknowledgments-opt-in)).
- **Mudança de aceitação: Ed25519 P-ED-1.** A verificação de objetos V1 e o provedor Ed25519 V2 padrão também rejeitam uma chave pública ou um R que não seja uma codificação canônica ou que seja de ordem divisora de 8. A build oficial do PyNaCl já rejeitava essas assinaturas. Mantenha a evidência que falha como está; assine de novo com a mesma chave quando ela cumprir P-ED-1, faça a rotação de uma chave pública não canônica e substitua uma chave de ordem pequena.

Não mudam o formato de transmissão, as assinaturas, os perfis, `dcp-jcs-v1` nem as APIs experimentais de adesão explícita `dcp-jcs-v2`.

**SDK Python 2.12.0.** Publicada no PyPI em 30/11/2026. Em comparação com a 2.11.0:

- **Adicionado (adesão explícita): autorização multipartes sob o perfil `mpa-v1`.** `evaluate_multi_party_authorization`, `create_multi_party_policy_store`, `create_multi_party_request`, `create_party_authorization`, `build_multi_party_authorization` e `check_multi_party_authorization_structure`; nenhum padrão as chama (veja [spec/profiles/multi-party](../../spec/profiles/multi-party/README.md)).
- **Correção e mudança de aceitação: registros de rotação de chaves.** `verify_key_rotation` só aceita cada chave se estiver em base64 canônico e o kid assinado for derivado dela, e o `new_key` do registro só se for a chave verificada. Na 2.11.0 e anteriores, um registro cujo `new_key` tivesse sido substituído por outra chave, com uma prova de posse assinada por essa chave, era verificado. Um registro cujos kids não são derivados das suas chaves, ou cujo `new_key` falta ou não é a chave verificada, deixa de ser válido; os registros criados com `create_key_rotation` com os kids derivados das chaves não mudam.
- **Obsoleto: `verify_multi_party_authorization`.** Mantém os parâmetros e o resultado e emite um `DeprecationWarning`: verifica a forma de um registro e não verifica nenhuma assinatura.

Não mudam o formato de transmissão, as assinaturas, os perfis existentes, `dcp-jcs-v1` nem as APIs experimentais de adesão explícita `dcp-jcs-v2`.

**SDK Python 2.13.0.** Publicada no PyPI em 31/12/2026 ([versões publicadas](../../../../docs/README.md#published-versions)). Em comparação com a 2.12.0:

- **Mudança de comportamento: uma sessão expira por padrão.** Sem um `session_expires_at` no manifesto, `sign_bundle_v2` e `sign_bundle_v2_classical_only` agora escrevem a hora da assinatura mais a duração padrão do nível de segurança do bundle: 24 horas em `routine`, 4 horas em `standard`, 1 hora em `elevated` e 15 minutos em `maximum`. Depois disso, um verificador rejeita o bundle; antes ele não tinha fim. Para assinar evidência que é verificada mais tarde, como um recibo, peça que não expire: `session_expires_at=None`. Os bundles já emitidos são verificados como antes.
- **Mudança de aceitação: inteiros além de ±(2^53 − 1).** `canonicalize_v2` e os verificadores os rejeitam, como rejeitam um número com decimais ([Errata 1](../../../../spec/CANONICALIZATION_PROFILE.md#8-errata) de `dcp-jcs-v1`). Cada linguagem lia um inteiro assim à sua maneira, então uma assinatura feita com um SDK podia falhar em outro. Um artefato assinado antes com um inteiro assim deixa de ser verificado; leve os inteiros maiores como strings decimais. Nenhum outro byte canônico muda.
- **Mudança de aceitação: cadeias de mandatos.** `verify_mandate_chain` rejeita uma cadeia em que um mandato, a sua `sub_delegation` ou uma entrada de `authority_scope` tem um membro que o esquema não define. Antes ele era ignorado, então um limite escrito com outro nome não obrigava ninguém. As cadeias que seguem o esquema não mudam.
- **Mudança de comportamento: a vinculação de audiência precisa de `verifier_id`.** Com `require_audience_binding` e sem `verifier_id`, uma política de verificação aceitava um bundle vinculado a qualquer verificador. Agora uma `VerifierPolicy` assim não passa na validação.
- **Mudança de aceitação: segredos de revogação de emergência.** `verify_emergency_revocation_secret` só aceita os 64 caracteres hexadecimais minúsculos que o gerador escreve; antes aceitava também outras grafias do mesmo segredo.
- **Adicionado: a decisão registrada.** Um bundle verificado pode registrar `block`, e verificar não é autorizar. O middleware do FastAPI agora expõe essa decisão (`recorded_decision`) também quando só verifica o bundle, não apenas na admissão.
- **Corrigido: `PQCheckpointManager`** cobre cada evento de auditoria com um checkpoint. Antes, um evento registrado enquanto um checkpoint era assinado ficava sem nenhum.
- **Dependências.** O extra `fastapi` exclui o `opentelemetry-api` 1.46.0, com o qual toda requisição a um aplicativo FastAPI respondia 500.

Não mudam o formato de transmissão, as assinaturas, os perfis existentes nem as APIs experimentais de adesão explícita `dcp-jcs-v2`.

```bash
pip install "dcp-ai>=2.13.0,<3"
```

**Atualização da 2.9.0.** O FastAPI agora verifica as assinaturas V2 em vez de aceitar apenas a estrutura. A aceitação V1 no FastAPI e nos adaptadores LangChain/OpenAI segue a política do verificador. O V2 também rejeita codificações não canônicas de assinaturas e evidências inconsistentes ou vinculadas incorretamente que versões anteriores aceitavam. Preserve a evidência histórica e a versão que a verificou; não a assine novamente de forma silenciosa. Confiança, orçamentos de recursos e tratamento de desconexões continuam sendo escolhas explícitas do operador. Verificar ou admitir não autoriza uma ação.

No Python 3.10, cancelar um download de lista de negação com limite de capacidade também propaga o cancelamento se o resultado acabou de chegar. A vaga só é liberada quando a thread de download realmente termina.

Para desenvolver a partir do código-fonte, você pode usar um checkout editável:

```bash
git clone https://github.com/dcp-ai-protocol/dcp-ai.git
pip install -e "dcp-ai/sdks/python"
```

<a id="optional-extras"></a>

### Extras opcionais

Pelo registro (2.13.0 ou posterior); a partir de uma cópia do repositório valem os mesmos extras: `pip install -e "dcp-ai/sdks/python[fastapi]"`.

```bash
pip install "dcp-ai[fastapi]>=2.13.0,<3"    # FastAPI middleware
pip install "dcp-ai[langchain]>=2.13.0,<3"  # LangChain integration
pip install "dcp-ai[openai]>=2.13.0,<3"     # OpenAI wrapper
pip install "dcp-ai[crewai]>=2.13.0,<3"     # CrewAI multi-agent
pip install "dcp-ai[otlp]>=2.13.0,<3"       # OpenTelemetry OTLP exporter
```

<a id="features"></a>

## Recursos

| Área | Status |
|---|---|
| Provedores Ed25519 / ML-DSA-65 (FIPS 204) | Sim |
| Provedor SLH-DSA-192f | Sim, FIPS 205 (puro, contexto vazio), interoperável com os outros SDKs |
| ML-KEM-768 | Primitiva KEM: sim (`MlKem768Provider`, FIPS 203). Troca de chaves híbrida X25519 + ML-KEM-768 do DCP-04: não está em nenhuma versão publicada; na `main`, só na revisão 2 do handshake (X-Wing), mais abaixo |
| Assinaturas compostas (`pq_over_classical`) + verificação | Sim |
| JSON canônico v2 + separação de domínio | Sim |
| Hash duplo (SHA-256 + SHA3-256) + raízes de Merkle | Sim |
| Assinatura + verificação de bundles | V1: sim. V2 (`SignedBundleV2`): sim, `BundleBuilderV2` / `sign_bundle_v2` / `verify_signed_bundle_v2` |
| Descoberta A2A do DCP-04 + handshake + sessão AES-256-GCM (via `cryptography`); cada mensagem é aceita uma única vez dentro da janela (§8.4); não autentica a contraparte: o [DCP-04 §3](../../../../spec/DCP-04.md#3-handshake-protocol) está em revisão | Sim |
| Revisão 2 do handshake do DCP-04 (`dcp-a2a/r2`, uma proposta) em `dcp_ai.v2.a2a_r2`: `create_r2_initiator`, `create_r2_responder` e `R2Session`. Autentica os dois agentes e tem a sua própria troca de chaves (X-Wing) e camada de registros. Código-fonte na `main`, não está em nenhuma versão publicada ([API](../../../../docs/API_REFERENCE.md#a2a-handshake-r2)) | Sim |
| Ciclo de vida do agente do DCP-05 (comissionamento / vitalidade / descomissionamento) | Sim |
| Sucessão digital do DCP-06 (testamento, transferência de memória, cerimônia) | Sim |
| Resolução de disputas do DCP-07 + arbitragem + jurisprudência | Sim |
| Direitos do DCP-08 + obrigações + conformidade | Sim |
| Delegação do DCP-09 + cadeias de delegação verificáveis (`create_sub_mandate`, `verify_mandate_chain`, §3.5) + limiar de atenção + espelho do principal | Sim |
| Utilitários de nonce de sessão, motor de níveis de segurança (`compute_security_tier(intent, policy_decision, mandate_chain_tier)`, spec §14.2), revogação de emergência | Sim |
| Checkpoints PQ preguiçosos + `PQCheckpointManager` | Sim |
| RPR ocultado, utilitários de avisos sobre algoritmos | Sim |
| Autorização multipartes sob o perfil `mpa-v1` (`evaluate_multi_party_authorization`, spec/profiles/multi-party) | Sim (2.12.0). As versões anteriores têm apenas a verificação da estrutura (`verify_multi_party_authorization`), que não verifica nenhuma assinatura |
| Códigos de erro canônicos (38 compartilhados por todos os SDKs) + `detect_wire_format` | Sim |
| Exportador OpenTelemetry / OTLP (extra opcional `[otlp]`) | Sim |
| [Recibos assinados de chamadas de ferramentas MCP](#receipts-for-mcp-tool-calls) (extra opcional `[mcp]`) | No código-fonte da `main`; ainda não publicado |
| Admissão: principais confiáveis e o perfil `strict-v1` | Sim (2.10.0) |
| Candidato de canonicalização `dcp-jcs-v2` (entrada, roteador, verificador de bytes, produtores) | Experimental e opt-in; não normativo |

<a id="quickstart"></a>

## Início rápido

Um bundle V1 assinado com Ed25519. O RPR é assinado com a chave do principal e o passaporte com a do agente,
cada um sobre o JSON canônico do objeto sem o campo `signature`; `create_audit_entry` calcula
`intent_hash` e a cadeia `prev_hash`. `verify_signed_bundle` verifica a assinatura do bundle, seus hashes e a
cadeia, não essas assinaturas internas: verifique-as você mesmo, como abaixo. Para bundles V2, veja [Bundles V2](#v2-bundles).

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

O SDK inclui uma CLI construída com Typer. Fica disponível como `dcp` após a instalação.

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

<a id="api-reference"></a>

## Referência da API

<a id="crypto"></a>

### Criptografia

| Função | Assinatura | Descrição |
|----------|-----------|-------------|
| `generate_keypair()` | `() -> dict[str, str]` | Retorna `{"public_key_b64": ..., "secret_key_b64": ...}` |
| `sign_object(obj, secret_key_b64)` | `(Any, str) -> str` | Assina e retorna base64 |
| `verify_object(obj, signature_b64, public_key_b64)` | `(Any, str, str) -> bool` | Verifica a assinatura |
| `canonicalize(obj)` | `(Any) -> str` | JSON determinístico |
| `public_key_from_secret(secret_key_b64)` | `(str) -> str` | Deriva a chave pública |

<a id="merkle--hashing"></a>
<a id="merkle-hashing"></a>

### Merkle e hashes

| Função | Assinatura | Descrição |
|----------|-----------|-------------|
| `hash_object(obj)` | `(Any) -> str` | SHA-256 do JSON canonicalizado |
| `merkle_root_from_hex_leaves(leaves)` | `(list[str]) -> str \| None` | Raiz de Merkle |
| `merkle_root_for_audit_entries(entries)` | `(list[Any]) -> str \| None` | Raiz de Merkle das entradas de auditoria |
| `intent_hash(intent)` | `(Any) -> str` | Hash da intenção |
| `prev_hash_for_entry(prev_entry)` | `(Any) -> str` | Hash da entrada anterior |

<a id="schema-validation"></a>

### Validação de esquemas

| Função | Assinatura | Descrição |
|----------|-----------|-------------|
| `validate_schema(schema_name, data)` | `(str, Any) -> dict` | Retorna `{"valid": bool, "errors": [...]}` |
| `validate_bundle(bundle)` | `(dict) -> dict` | Valida um bundle completo |

<a id="bundle-builder"></a>

### Construtor de bundles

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

<a id="bundle-signing"></a>

### Assinatura de bundles

```python
# Signature (not runnable)
sign_bundle(
    bundle: CitizenshipBundle,
    secret_key_b64: str,
    signer_type: str = "human",
    signer_id: str | None = None,
) -> dict[str, Any]
```

<a id="bundle-verification"></a>

### Verificação de bundles

```python
# Signature (not runnable)
verify_signed_bundle(
    signed_bundle: dict[str, Any],
    public_key_b64: str | None = None,
) -> dict[str, Any]  # {"verified": bool, "errors": [...]}
```

Verifica: esquema, assinatura Ed25519, `bundle_hash`, `merkle_root`, cadeia `intent_hash` e cadeia `prev_hash`.

<a id="v2-bundles"></a>

### Bundles V2

`BundleBuilderV2`, `sign_bundle_v2` e `verify_signed_bundle_v2` (em `dcp_ai.v2`) portam `builder-v2.ts`, `signer-v2.ts` e `verify-v2.ts` do SDK TypeScript. Os artefatos são dicionários `SignedPayload` (`{"payload", "payload_hash", "composite_sig"}`); a assinatura do bundle é uma assinatura composta sobre o manifesto.

**Validação de esquemas (V2-2; a partir da 2.10.2).** `verify_signed_bundle_v2` e as demais funções de verificação V2 validam primeiro o envelope do bundle assinado e os quatro payloads contra `schemas/v2`, depois das verificações de política e de relógio e antes de o verificador conferir o manifesto, os hashes dos payloads, as chaves e as assinaturas; `admit_signed_bundle_v2`, que verifica primeiro, e o verificador experimental do candidato passam pela mesma barreira, enquanto `evaluate_admission_v2` recebe um resultado anterior e não a executa. Um bundle que falha retorna `verified: false` com erros `schema: <JSON pointer> <keyword>[ <member>]` (no máximo 16, depois `schema: further errors not listed`) e sem detalhes criptográficos. Membros desconhecidos de objetos fechados são rejeitados; em objetos abertos, como o `target` do intent, os membros declarados mantêm suas restrições e apenas os adicionais não são inspecionados. `session_issued_at` e `session_expires_at` do manifesto devem ser strings quando presentes, não `null`. `date-time` segue a verificação do ajv-formats 3.0.1 do verificador de referência, que não é RFC 3339 estrito. **Mudança de aceitação:** bundles inválidos pelo esquema que antes eram verificados agora são rejeitados. Não há API só de esquema. Veja o [mapa de cobertura](../../docs/conformance/SECURITY_COVERAGE.md#schema-and-cryptographic-api-boundary).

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

**Expiração da sessão (2.13.0 e posteriores).** Sem `session_expires_at`, `sign_bundle_v2` e `sign_bundle_v2_classical_only` dão a um manifesto que não tem `session_expires_at` o instante da assinatura mais a duração padrão do nível de segurança do bundle, tal como o verificador o calcula a partir da intenção e da decisão de política: 86400 s routine, 14400 s standard, 3600 s elevated, 900 s maximum (`session_issued_at` é o instante da assinatura). Uma expiração que já esteja no manifesto é mantida; `session_expires_at="<RFC 3339>"` define outra; `session_expires_at=None` assina sem ela, como já acontecia ao passar `None`, então um wrapper que repassa o seu próprio `None` padrão também assina sem ela. Sob o `strict-v1`, que permite no máximo 300 s, passe a expiração explicitamente.

O verificador também confere a assinatura composta de cada artefato (o RPR com as `binding_keys` do principal e o restante com as chaves do passaporte) e, em todos os modos de política, rejeita uma assinatura PQ presente mas inválida. O modo é o mais estrito entre o modo da política e o do nível de segurança (spec §14.3), e `details["resolved_tier"]` informa o nível.

<a id="receipts-for-mcp-tool-calls"></a>

### Recibos de chamadas de ferramentas MCP

**Ainda não publicado: no código-fonte da `main`.** `dcp_ai.mcp` acrescenta um recibo assinado a cada chamada de ferramenta de um
servidor MCP feito com o pacote `mcp` 2.x. São os recibos do
[`@dcp-ai/anthropic-mcp`](../../integrations/anthropic-mcp/README.md): cada pacote verifica os do outro. A partir de uma
cópia do repositório:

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

O cliente pede recibos curtos e confere cada um:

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

Um cliente que não os pede recebe o recibo completo em `_meta.dcp_receipt`, assim como todos os clientes de um servidor sem
`short_receipts=True`. [Recibos curtos](../../integrations/anthropic-mcp/README.md#short-receipts)
explica quanto eles economizam, quais chamadas levam as duas assinaturas, por que o cursor de `held` é privado e quanto
custa uma reinicialização do servidor.

`DcpReceipts` aceita as opções de `ReceiptIssuer`: `classify(tool, arguments)` diz o que uma chamada faz, e
`decide(intent)` a aprova, escala ou bloqueia, com `applied_policy_hash` como hash da sua política, obrigatório com um
`decide` próprio. Uma chamada que não é aprovada não é executada, e o seu resultado de erro também leva recibo. `ReceiptIssuer` e as funções do cliente estão em
`dcp_ai.v2.receipt`, que não precisa do pacote `mcp`, para um servidor ou um cliente feitos com outra coisa.

Três limites vêm do pacote `mcp`: um erro de protocolo (`MCPError`) não tem resultado, então não leva recibo; o cliente
descarta os campos de um resultado que não conhece, então o recibo de um resultado assim não corresponde a ele; e uma
extensão não vê a lista de ferramentas do servidor, então uma chamada a uma ferramenta que não existe também recebe um
recibo, com o nome que o cliente enviou e o resultado `failed`.

<a id="admission-trusted-principals-and-strict-v1"></a>
<a id="admission-trusted-principals-and-strict-v1-unreleased"></a>

### Admissão: Trusted Principals e strict-v1

Um bundle verificado é assinado pelas chaves que ele lista; isso não prova quem é o principal. A admissão aceita um bundle somente quando as assinaturas de principal foram feitas com chaves de um principal que consta no seu conjunto de confiança e, opcionalmente, sob o perfil `strict-v1` fixado pelo operador (assinaturas híbridas, audiência assinada, uma sessão de no máximo 300 s, um snapshot de revogação recente).

```python
# Fragment, inside an async function: trust_set comes from operator configuration, signed_bundle from the request, snapshot from your revocation source, registry as in V2 Bundles.
from dcp_ai.v2 import admit_signed_bundle_v2, create_principal_trust_store, resolve_strict_v1_profile

trust = create_principal_trust_store(trust_set)  # AdmissionConfigError on a bad trust set
profile = resolve_strict_v1_profile({"profile": "strict-v1", "verifier_id": "api.acme.example"})
result = await admit_signed_bundle_v2(signed_bundle, registry, profile=profile, trust=trust, revocation=snapshot)
# result["verified"], result["principal_trust"], result["profile_compliance"], result["admitted"],
# result["action_authorized"] (always False), result["errors"] [{"code", "message"}]
```

- `verify_signed_bundle_v2(bundle, registry, policy, now_ms=...)` aceita um relógio opcional e informa `details["signer_keys"]`; sem eles, comporta-se como antes.
- `evaluate_admission_v2` avalia um resultado de verificação que você já tem (sem criptografia, sem E/S) e confia nele; `revocation_subjects` lista aquilo por que uma fonte de revogação precisa responder, e `deny_list_revocation_source(url)` lê a lista de bloqueio do serviço de revogação de referência; com `workers=DenyListWorkers(max_workers=...)` suas threads de download são contadas e limitadas até terminarem de fato (opt-in; veja o README do FastAPI).
- FastAPI: `DCPVerifyMiddleware(app, require_bundle=True, trusted_principals=..., profile=..., revocation_source=...)`; veja [`integrations/fastapi/README.md`](../../../../integrations/fastapi/README.md). Guia: [`docs/ADMISSION.md`](../../../../docs/ADMISSION.md). Especificação e códigos: [`spec/profiles/admission`](../../../../spec/profiles/admission/README.md).

<a id="delegation-chains-dcp-09-35"></a>
<a id="delegation-chains-dcp-09-35-unreleased"></a>

### Cadeias de delegação (DCP-09 §3.5)

A pessoa assina um mandato raiz (`create_delegation_mandate`); o agente que o detém pode emitir um
submandato a outro agente (`create_sub_mandate`), assinado com as próprias chaves. `verify_mandate_chain` verifica
a cadeia a partir da raiz e offline: assinaturas até a pessoa, vínculos com o pai e profundidade, `sub_delegation`,
janelas de validade aninhadas, atenuação (ações, `data_classes` e `limits` só se restringem), o nível de segurança
mínimo e a revogação. Lê todos os tempos como instantes RFC 3339 em milissegundos, incluindo o ano 0000 e os offsets
que cruzam o ano 0000 ou o 9999, e trunca `now` para baixo no milissegundo. `now=None`, o padrão, é o horário atual. Um `now` naive é lido como
UTC, como antes e ao contrário de `verify_mandate_validity`, e qualquer outro `now` que não seja um `datetime` dá
`verification time is not an instant` (a partir da 2.10.2). Um domínio repetido no `authority_scope` de um mesmo mandato,
inclusive na raiz, faz a cadeia ser rejeitada; os domínios são comparados como strings exatas, sem dobra de maiúsculas,
recorte nem normalização Unicode (a partir da 2.10.2). `verify_mandate_validity(mandate, revoked_ids, now=...)` verifica o `mandate_id`, a revogação local e a janela de
validade de um mandato em um `now` aware (o horário atual por padrão; um `datetime` naive é recusado). Usa instantes
RFC 3339 em milissegundos, com os dois limites incluídos, e uma janela ausente, malformada ou invertida não é válida.
Os IDs revogados devem ser um conjunto (um `set`, um `frozenset` ou uma visão de chaves de dict); uma lista ou uma
string é recusada. Retorna um resultado em vez de lançar uma exceção, não verifica assinatura, escopo nem cadeia, e não
autoriza nada. Isso está na 2.10.2 e posteriores.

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

<a id="experimental-canonicalization-candidate-dcp-jcs-v2-opt-in"></a>
<a id="experimental-canonicalization-candidate-dcp-jcs-v2-opt-in-unreleased"></a>

### Experimental: candidato de canonicalização `dcp-jcs-v2` (opt-in)

Não é normativo nem está ativo: `dcp-jcs-v1` continua sendo o único perfil de canonicalização, e nenhum padrão, construtor,
assinante ou verificador muda. `dcp_ai.v2` não reexporta os módulos; eles existem para quem os importar,
inclusive no Python 2.10.0. Um bundle candidato verificado não concede confiança nem admissão.
Projeto e contrato: [`docs/proposals/canonicalization-candidate`](../../../../docs/proposals/canonicalization-candidate/README.md)
(§15 entrada, §16 roteador, §17 verificador, §18 produtores).

| Módulo | API |
|---|---|
| `dcp_ai.v2.experimental_candidate_ingress` | `experimental_candidate_ingress(data)`: `CandidateIngressAccept(value, canonical, canonical_sha256)` ou `CandidateIngressReject(reject_class, offset)` |
| `dcp_ai.v2.experimental_candidate_router` | `create_router(transport=..., accepted_profiles=..., historical=...)`; decodificadores `JSON_LOADS_BYTES` e `JSON_LOADS_STRICT_DECODE`, nenhum padrão |
| `dcp_ai.v2.experimental_candidate_verify` | `create_verifier(...)` e depois `await verifier.verify(data, registry, policy=None, now_ms=None)`: a rota, o verificador em que se entrou e o resultado |
| `dcp_ai.v2.experimental_candidate_produce` | `sign_payload(registry, context, input, keys)` e `sign_bundle(registry, parts, signer, options)`, que verificam e copiam no momento da chamada e retornam um awaitable; `ExperimentalCandidateProduceError` para uma rejeição pelo domínio ou pela forma das entradas, lançada antes de chamar qualquer assinante |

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

<a id="pydantic-models"></a>

### Modelos Pydantic

Todos os artefatos do DCP v1 estão disponíveis como modelos Pydantic v2 com validação automática:

`ResponsiblePrincipalRecord`, `AgentPassport`, `Intent`, `IntentTarget`, `PolicyDecision`, `AuditEntry`, `AuditEvidence`, `CitizenshipBundle`, `SignedBundle`, `BundleSignature`, `SignerInfo`, `RevocationRecord`, `HumanConfirmation`

**Modelos V2** (`dcp_ai.v2.models`), com os campos dos esquemas V2. Os valores enumerados (estados do ciclo de vida,
modos de encerramento, status das disputas e afins) são campos `Literal` desses modelos, não classes separadas:

- Núcleo V2: `ResponsiblePrincipalRecordV2`, `BlindedResponsiblePrincipalRecordV2`, `AgentPassportV2`, `KeyEntryV2`, `IntentV2`, `PolicyDecisionV2`, `AuditEventV2`, `PQCheckpoint`, `BundleManifest`, `VerifierPolicy`, `DcpCapabilities`
- DCP-05 — Ciclo de vida: `CommissioningCertificate`, `VitalityMetrics`, `VitalityReport`, `DecommissioningRecord`
- DCP-06 — Sucessão: `DigitalTestament`, `SuccessorPreference`, `SuccessionRecord`, `MemoryTransferManifest`, `MemoryTransferEntry`, `DualHashRef`
- DCP-07 — Disputas: `DisputeRecord`, `ArbitrationResolution`, `JurisprudenceBundle`, `ObjectionRecord`
- DCP-08 — Direitos: `RightsDeclaration`, `RightEntry`, `ObligationRecord`, `RightsViolationReport`
- DCP-09 — Delegação: `DelegationMandate`, `SubMandate`, `SubDelegationPolicy`, `AuthorityScopeEntry`, `AdvisoryDeclaration`, `PrincipalMirror`, `InteractionRecord`, `AwarenessThreshold`, `ThresholdRule`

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

<a id="domain-separation-v2"></a>

### Separação de domínio (V2)

**Contextos de separação de domínio da V2:** `Bundle`, `Intent`, `Passport`, `Revocation`, `Governance`, `Lifecycle`, `Succession`, `Dispute`, `Rights`, `Delegation`, `Awareness`

<a id="development"></a>

## Desenvolvimento

```bash
# Install in development mode
pip install -e ".[dev]"

# Run tests
pytest -v

# Async tests
pytest -v --asyncio-mode=auto
```

<a id="dependencies"></a>

### Dependências

- `pynacl` — Criptografia Ed25519
- `jsonschema` — Validação de JSON Schema
- `pydantic` v2 — Modelos de dados
- `typer` — Framework de CLI
- `pqcrypto` ≥ 1.0 — ML-DSA-65, SLH-DSA-192f, ML-KEM-768 (FIPS 204/205/203)
- `cryptography` — AES-256-GCM para as sessões A2A do DCP-04

<a id="license"></a>

## Licença

Apache-2.0
