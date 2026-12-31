<sub>[English](../../../docs/WIMSE_AIMS_MAPPING.md) · [中文](../../zh-CN/docs/WIMSE_AIMS_MAPPING.md) · [Español](../../es/docs/WIMSE_AIMS_MAPPING.md) · [日本語](../../ja/docs/WIMSE_AIMS_MAPPING.md) · **Português**</sub>

<a id="dcp-receipts-and-the-audit-requirements-of-wimse-aims"></a>

# Os recibos DCP e os requisitos de auditoria do WIMSE AIMS

> Tradução informativa da [versão em inglês](../../../docs/WIMSE_AIMS_MAPPING.md), atualizada em 31/12/2026. Em caso de divergência, prevalece a versão em inglês. Identificadores, comandos e blocos de código são mantidos sem tradução.

**Status:** Informativo. Esta página relaciona [`draft-ietf-wimse-aims-01`](https://datatracker.ietf.org/doc/html/draft-ietf-wimse-aims-01) (2 de novembro de 2026), lido em 31/12/2026, com os recibos de [`@dcp-ai/anthropic-mcp`](../../../integrations/anthropic-mcp/README.md) como estão na `main`. O rascunho é um trabalho em andamento do grupo WIMSE do IETF e pode mudar; os números de seção são os da versão 01. O grupo de trabalho não revisou nem endossou esta página.

O AIMS descreve como um agente de IA é identificado, autenticado e autorizado com padrões já existentes (WIMSE, SPIFFE, OAuth 2.0, Shared Signals). Na seção 11, exige registros de auditoria e lista o que cada um deve conter, sem definir um formato para eles. Um recibo DCP é um formato possível para um tipo de registro: a chamada a uma ferramenta. Ele cobre parte da lista, não toda.

<a id="what-section-11-asks-for"></a>

## O que a seção 11 pede

| AIMS, seção 11 | Em um recibo DCP | Cobertura |
|---|---|---|
| Identificador autenticado do agente | `agent_id` no passaporte, na intenção e na entrada de auditoria. É uma string livre, então pode ser o identificador WIMSE do agente, inclusive um SPIFFE ID. O recibo é assinado com as chaves do passaporte | Coberto se o verificador fixa as chaves em que confia para esse agente. Sem elas, o recibo só prova que quem tem as chaves dele escreveu esse identificador |
| Sujeito que delega, quando existe | `human_id` e o Responsible Principal Record: a pessoa ou organização que responde pelo agente | Parcial. Não é o usuário da claim `sub` de um token de acesso: se o agente age em nome de outro usuário, nenhum campo do recibo diz qual |
| Recurso ou ferramenta | `target` na intenção e `evidence.tool` na entrada de auditoria | Coberto |
| Ação solicitada e decisão de autorização | `action_type`, `data_classes` e `estimated_impact` na intenção; `decision`, `risk_score`, `reasons` e `applied_policy_hash` na decisão de política. Uma chamada recusada também tem recibo. O hash só identifica a sua própria política se você o passar como `appliedPolicyHash` | Coberto para a política que o servidor aplica. A decisão de um servidor de autorização OAuth não é registrada |
| Carimbo de tempo e identificador de correlação | `timestamp` na intenção, na decisão e na entrada de auditoria; `intent_id`, `audit_id` e `evidence.request_id`, o id da requisição MCP | Coberto dentro de uma conexão MCP. Não há campo definido para o identificador de uma transação que atravessa serviços |
| Avaliação da postura ou estado de risco | `risk_score`, `reasons` e `resolved_tier` | Parcial. Não há um campo para a evidência da postura em si, como uma atestação de hardware |
| Eventos de remediação ou revogação e a sua causa | Fora do recibo: o [serviço de revogações](../../../services/revocation/README.md) guarda um registro de cada revogação, com o seu `reason`. Ele é assinado, exceto o de uma revogação de emergência, que é autorizada com um segredo | Parcial. Não há registro para outras remediações, como reduzir o acesso, e o DCP não envia nem recebe eventos do Shared Signals |

A seção também exige que os registros sejam:

- **Que permitam detectar adulterações.** Cada recibo leva assinaturas Ed25519 e ML-DSA-65 e é verificado offline: se um dos registros assinados ou a entrada de auditoria muda, a verificação falha. As assinaturas não cobrem os campos descritivos que as acompanham, como `created_at` em `signature`, nem um membro que alguém acrescente a `bundle`: ignore os que o esquema não define. **Remover um recibo inteiro não deixa rastro**, porque cada um é um bundle próprio com uma única entrada de auditoria. Os [recibos curtos](../../../integrations/anthropic-mcp/README.md#short-receipts), opcionais, encadeiam até 100 chamadas a uma ferramenta no mesmo bundle: se uma delas é retirada do meio, a verificação falha, mas um recibo anterior da série não mostra as chamadas que vieram depois. Na maioria deles, o bundle em si é assinado só com Ed25519: peça as duas assinaturas com `hybrid` na última chamada que você guardar. Para detectar isso, conte-os ou registre os hashes deles em um log somente de acréscimo, como o [log de transparência](../../../services/transparency-log/README.md) de referência.
- **Duráveis e retidos conforme a política.** O recibo viaja no resultado da chamada. Armazená-lo, e por quanto tempo, cabe à implantação.

E ela pede três coisas que um recibo não dá sozinho:

- **Reconstruir uma tarefa inteira**, com a autoridade delegada e as chamadas intermediárias. Cada recibo descreve uma chamada, ou uma série de chamadas à mesma ferramenta, e não aponta para nenhum outro. Juntá-los, por `agent_id`, `evidence.request_id` e horário, cabe à implantação.
- **Correlacionar eventos** entre agentes, ferramentas, serviços e modelos.
- **Aplicar uma revogação sem demora indevida**, e não reutilizar uma decisão em cache que já não é válida. Um recibo registra uma decisão; não a retira.

<a id="what-a-receipt-adds"></a>

## O que um recibo acrescenta

- **Quem responde.** O AIMS identifica a carga de trabalho e o usuário que delega. O Responsible Principal Record nomeia a pessoa ou organização responsável pelo agente, com o seu `legal_name`, `entity_type` e `jurisdiction`, e é assinado. Assim como no `agent_id`, o nome só fica provado se o verificador fixa as chaves que o assinaram.
- **Verificação por um terceiro.** Quem recebe o recibo o verifica sem acesso aos sistemas que o emitiram.
- **Assinaturas pós-quânticas**, para registros que precisam valer por anos.

<a id="what-a-receipt-does-not-do"></a>

## O que um recibo não faz

- Não autentica o agente perante a ferramenta, nem substitui uma credencial WIMSE ou um token de acesso (seções 9 e 10).
- Uma decisão `approve` não é uma concessão de autorização, e uma decisão `escalate` respondida na própria interface do agente também não. O AIMS deixa essa decisão com o servidor de autorização (seção 10.8).
- Não prova que a ferramenta fez o que o resultado dela diz.
- Não é anônimo. Os argumentos e o resultado entram como hashes, e um valor fácil de adivinhar pode ser descoberto a partir do hash. `human_id` e `legal_name` vão em claro: não coloque ali mais dados pessoais do que o necessário (seção 10.10).

<a id="using-both"></a>

## Usar os dois

Dê ao recibo o mesmo identificador que o agente tem no seu domínio de confiança:

```typescript
import { createReceiptIdentity, verifyDcpReceipt } from '@dcp-ai/anthropic-mcp';

const identity = await createReceiptIdentity({
  agentId: 'spiffe://acme.example/agents/billing',
  humanId: 'org:acme-example',
  entityType: 'organization',
  legalName: 'Acme Example S.A.',
  jurisdiction: 'CL',
});

// `receipt` is `_meta.dcp_receipt` of a result; `trustedKeys` are the keys you already trust
const check = await verifyDcpReceipt(receipt, {
  trustedKeys,
  expectedAgentId: 'spiffe://acme.example/agents/billing',
  expectedHumanId: 'org:acme-example',
});
if (!check.verified || !check.anchored) throw new Error('receipt not accepted');
```

`createReceiptIdentity` cria chaves novas a cada vez. Em produção, passe o seu próprio registro e passaporte assinados e entregue as chaves públicas deles ao verificador por um canal em que você confia. O DCP não lê credenciais WIMSE: nada liga as chaves do passaporte às da carga de trabalho, a menos que você faça isso.
