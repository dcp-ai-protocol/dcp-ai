<sub>[English](../../../../integrations/anthropic-mcp/README.md) · [中文](../../../zh-CN/integrations/anthropic-mcp/README.md) · [Español](../../../es/integrations/anthropic-mcp/README.md) · [日本語](../../../ja/integrations/anthropic-mcp/README.md) · **Português**</sub>

<a id="dcp-ai--model-context-protocol-mcp-bridge"></a>
<a id="dcp-ai-model-context-protocol-mcp-bridge"></a>

# DCP-AI ↔ ponte com o Model Context Protocol (MCP)

> Tradução informativa da [versão em inglês](../../../../integrations/anthropic-mcp/README.md), atualizada em 31/12/2026. Em caso de divergência, prevalece a versão em inglês. Identificadores, comandos e blocos de código são mantidos sem tradução.

Recibos assinados do DCP para as chamadas de ferramentas do MCP, além de ferramentas e recursos do DCP para servidores MCP.

<a id="installation"></a>

## Instalação

**Publicado no npm (26/10/2026).** `@dcp-ai/anthropic-mcp` 2.1.0 depende de `@dcp-ai/sdk` `^2.2.0`. As funcionalidades descritas abaixo estão disponíveis no npm.

**`@dcp-ai/anthropic-mcp` 2.2.0.** Publicada no npm em 31/12/2026 ([versões publicadas](../../../../docs/README.md#published-versions)). Em comparação com a 2.1.0:

- **Os recibos continuam sem expirar com `@dcp-ai/sdk` 2.6.0.** A partir da 2.6.0, o SDK dá a uma sessão uma expiração padrão, e esta versão pede que não haja nenhuma. A 2.1.0 não pede, então com esse SDK, que o npm instala com ela, os seus recibos deixam de ser verificados entre 15 minutos e 24 horas depois, conforme o nível. Atualize este pacote antes do SDK, ou junto com ele.
- **Mudança de comportamento: uma política própria precisa do seu hash.** Com um `decide` próprio, `withDcpReceipt` lança um erro se você não passar `appliedPolicyHash`. A 2.1.0 assinava o hash da política padrão, que não tinha decidido a chamada.
- **Empacotamento.** O pacote inclui `LICENSE`.

**Ainda não publicado (31/12/2026).** Cinco coisas desta página estão apenas no código-fonte da `main`: os [recibos curtos](#short-receipts), o resultado `failed` de uma ferramenta que devolve um resultado de erro, a evidência sem `resultType`, o hash de um resultado como o JSON que viaja e a compatibilidade com o SDK do MCP 2.x (`@modelcontextprotocol/server`) e com ferramentas sem schema de entrada.

Inclui recibos assinados (`withDcpReceipt`, `createReceiptIdentity`, `verifyDcpReceipt`). Os exemplos também precisam de `@modelcontextprotocol/sdk` e `zod`; instale-os separadamente.

```bash
npm install @dcp-ai/anthropic-mcp@^2.2.0
```

Veja o [inventário de publicações npm](../../../../docs/NPM_RELEASES.md) para todas as versões.

Para desenvolver a partir de uma cópia do repositório, compile e instale o pacote local:

```bash
git clone https://github.com/dcp-ai-protocol/dcp-ai.git
cd dcp-ai/integrations/anthropic-mcp
npm ci && npm run build
# then, in your project:
npm install /path/to/dcp-ai/integrations/anthropic-mcp
```

<a id="signed-receipts-per-tool-call"></a>

## Recibos assinados por chamada de ferramenta

`withDcpReceipt` envolve qualquer manipulador de ferramenta do MCP para que cada chamada volte com um recibo: uma
declaração assinada, feita com as chaves do servidor, de qual ferramenta foi chamada, sob qual intenção e
decisão de política, e dos hashes do que entrou e saiu. Mostra que quem detém essas chaves
declarou isso; não prova por si só quem as detém (veja [O que a verificação prova](#what-verification-proves-and-what-it-does-not))
nem que a ferramenta fez o que o seu resultado diz. Um recibo é um **bundle assinado do DCP v2.0** comum: o Responsible Principal Record (DCP-01) e o Agent
Passport do agente, uma Intent (DCP-02) com assinatura composta Ed25519 + ML-DSA-65 *antes* de a ferramenta ser executada, a
Policy Decision e uma entrada de auditoria (DCP-03) com o SHA-256 dos argumentos e do resultado.
Nada de novo no fio: qualquer verificador do DCP o confere offline.

```typescript
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { withDcpReceipt, createReceiptIdentity, verifyDcpReceipt } from '@dcp-ai/anthropic-mcp';

// One identity per session: new keys and session nonce, signed RPR and passport.
// Production deployments pass their own signed RPR and passport instead.
const identity = await createReceiptIdentity({ legalName: 'Example Operator', jurisdiction: 'CL' });

const server = new McpServer({ name: 'weather', version: '1.0.0' });
server.registerTool(
  'get_weather',
  { description: 'Weather for a city', inputSchema: { city: z.string() } },
  withDcpReceipt('get_weather', async ({ city }) => ({ content: [{ type: 'text', text: `Sunny in ${city}` }] }), { identity }),
);
```

Agora cada resultado traz `_meta.dcp_receipt`. Quem chama, ou qualquer pessoa depois, o verifica e confere
que é o recibo *desta* chamada:

```typescript
// Fragment: `client` is an MCP client connected to the server above
const result = await client.callTool({ name: 'get_weather', arguments: { city: 'Santiago' } });
const { _meta, ...seen } = result;
const check = await verifyDcpReceipt(_meta.dcp_receipt, { tool: 'get_weather', arguments: { city: 'Santiago' }, result: seen });
check.verified; // false if the bundle, the tool name or the hash of { arguments, result } does not match
```

O que acontece em cada chamada:

| Decisão de política | A ferramenta é executada | Devolvido | Entrada de auditoria |
|---|---|---|---|
| `approve` | sim | o resultado do manipulador + `_meta.dcp_receipt` | `outcome: "completed"`, ou `"failed"` se o resultado tiver `isError: true`; `result_ref` = hash do resultado |
| `escalate` | não | `{ content, isError: true, _meta }` | `outcome: "escalated"`, `policy_decision: "escalated"`, `result_ref: null` |
| `block` | não | `{ content, isError: true, _meta }` | `outcome: "blocked"`, `policy_decision: "blocked"`, `result_ref: null` |
| o manipulador lança uma exceção | sim | `{ content, isError: true, _meta }` | `outcome: "failed"`, `result_ref` = hash desse resultado de erro |

Uma recusa também é evidência: o recibo de uma chamada bloqueada mostra a intenção que o agente declarou e
a decisão que a interrompeu.

<a id="classification-and-policy"></a>

### Classificação e política

Por padrão, cada chamada é uma `api_call` de baixo impacto no canal `api` com `data_classes: ["none"]`,
que a política padrão aprova (risco 200). Diga ao wrapper o que uma ferramenta realmente faz, e
decida você quando os padrões não servirem:

```typescript
// Fragment: payInvoice is your tool handler, identity as above
withDcpReceipt('pay_invoice', payInvoice, {
  identity,
  classify: (tool, args) => ({
    action_type: 'initiate_payment',
    channel: 'payments',
    estimated_impact: 'high',
    data_classes: ['financial_data'],
  }),
  // Default policy: risk = impact (low 200 / medium 500 / high 900) + 150 per sensitive data class, capped at 1000;
  // approve < 500, escalate < 800, block >= 800. Replace it with your own:
  decide: (intent) => ({ decision: 'escalate', risk_score: 900, reasons: ['payments need a human'] }),
  appliedPolicyHash: 'sha256:…', // hash of the policy that `decide` applies
});
```

O `'sha256:…'` acima é um marcador de posição: passe o `sha256:` real e os 64 caracteres hexadecimais da sua política. Com o
seu próprio `decide`, `appliedPolicyHash` é obrigatório: sem ele, o recibo indicaria a política padrão, que não foi a que decidiu.
Sem `decide`, quem decide é a política padrão, seja qual for o hash que você passar.

O `security_tier` da intenção (e o `resolved_tier` da decisão) é o nível que o SDK dá à intenção
(DCP-AI v2.0 §14.2), nunca abaixo do que a pontuação de risco implica (200 standard, 500 elevated, 800
maximum), então a chamada padrão é `standard`. `appliedPolicyHash` deve ser `sha256:<64 hex>` e
`createReceiptIdentity` só aceita as capacidades do schema do passaporte (`browse`, `api_call`,
`email`, `calendar`, `payments`, `crm`, `file_write`, `code_exec`); ambos são recusados de antemão
porque o verificador de referência valida os schemas.

<a id="evidence-hashes"></a>

### Hashes de evidência

`evidence.evidence_hash` é `sha256:` sobre o texto JSON de `{ arguments, result }` com as chaves ordenadas
em todos os níveis (`stableJson`), e `evidence.result_ref` o mesmo sobre o resultado sozinho, quando a ferramenta
foi executada. `arguments` são os argumentos como foram recebidos, copiados antes de o manipulador ser executado, então um manipulador que
reescreve a sua entrada não pode mudar o que o recibo atesta. `result` é exatamente o que o wrapper devolve
menos `_meta` e `resultType` (`resultSeen(result)`): o recibo viaja em `_meta`, o `_meta` próprio de um manipulador
é metadado de transporte, não evidência, e `resultType` é o que os servidores do MCP 2026-07-28 acrescentam a cada resultado. Um manipulador que devolve um valor simples o tem envolvido como
`{ content: [{ type: "text", text }] }`, e esse envoltório é o que é resumido por hash. Os argumentos e o resultado são
resumidos como o JSON que viaja, então um `Date` é a sua string ISO e as funções são descartadas, e um resultado
sem `content` sai, e é resumido, com `content: []`, que o MCP exige. Uma ferramenta sem
schema de entrada tem `{}` como argumentos. O id da requisição MCP (`extra.requestId`, ou `ctx.mcpReq.id` no SDK do MCP 2.x) é registrado
como `evidence.request_id`, e `verifyDcpReceipt(receipt, { requestId })` o confere.

Ao contrário do perfil de canonicalização, `stableJson` mantém qualquer número JSON, então argumentos e resultados
com decimais são resumidos sem problema. Ele ordena as chaves com o `sort()` do JavaScript; um objeto cujas chaves são strings
de inteiros (`{ "10": 1, "9": 2 }`) é ordenado como qualquer motor de JavaScript o ordena. `stable_json`, do SDK de Python,
escreve os mesmos bytes; para outra linguagem, `evidence` em
[mcp_receipt_vectors.json](../../../../tests/interop/v2/mcp_receipt_vectors.json) tem casos para você conferir o seu.

<a id="short-receipts"></a>

### Recibos curtos

**Ainda não publicado: no código-fonte da `main`.** Um recibo completo ocupa cerca de 33 KB, na maior parte as chaves e
assinaturas ML-DSA-65 de registros que não mudam de uma chamada para outra. Um cliente que guarda o último recibo de uma
ferramenta pode pedir só o que falta a ele:

```typescript
// Fragment: `client` as above; `trustedKeys`, the keys of this server that you already trust
import { receiptFrom, receiptRequest, verifyDcpReceipt } from '@dcp-ai/anthropic-mcp';

let held; // the last receipt of this tool
async function getWeather(args) {
  const { _meta, ...result } = await client.callTool({ name: 'get_weather', arguments: args, _meta: receiptRequest(held) });
  const got = receiptFrom(_meta, held); // throws if it does not follow the one held
  const check = await verifyDcpReceipt(got.receipt, { tool: 'get_weather', arguments: args, result, trustedKeys });
  if (!check.verified || !check.anchored) throw new Error(check.errors.join('; '));
  held = got;
  return result;
}
```

`got.receipt` volta a ser um bundle assinado comum, agora com uma entrada de auditoria por chamada, encadeadas: guarde-o ou
entregue-o. Um verificador V2 do DCP o confere como está se a sua política aceitar uma assinatura Ed25519 sozinha, como faz
`DEFAULT_VERIFIER_POLICY` neste nível; para um que exija as duas assinaturas, peça-as (veja *Assinaturas* abaixo) antes de
entregá-lo. A entrada desta chamada é a última, e é essa que `verifyDcpReceipt` compara.

O servidor dá recibos curtos só com a opção `shortReceipts: true`, e só ao cliente que os pede; qualquer outro recebe o
recibo completo em `_meta.dcp_receipt`. Um resultado com um recibo curto não tem `_meta.dcp_receipt`, então deixe a opção
desligada em um servidor que guarde os recibos que devolve. O servidor pode anunciá-los como extensão do MCP:

```typescript
// Fragment: the server above, now giving short receipts and announcing the extension
import { DCP_RECEIPT_KEY } from '@dcp-ai/anthropic-mcp'; // 'org.dcp-ai/receipt'
const server = new McpServer({ name: 'weather', version: '1.0.0' }, { capabilities: { extensions: { [DCP_RECEIPT_KEY]: {} } } });
const getWeather = withDcpReceipt('get_weather', handler, { identity, shortReceipts: true });
```

Medido em 100 chamadas a uma ferramenta do nível `standard` (Node.js 22, Apple M5 Pro):

| | Recibos completos | Recibos curtos |
|---|---|---|
| Uma chamada comum | 33 KB | 2,2 KB |
| A primeira chamada, e uma a cada dez | 33 KB | 33 KB, 6,7 KB |
| As 100 chamadas | 3,3 MB | 0,3 MB |
| Tempo para emitir um (mediana) | 26 ms | 1,5 ms |
| Tempo para verificar um (mediana) | 19 ms | 17 ms |

O que convém saber antes de usá-los:

- **Assinaturas.** O primeiro recibo e uma a cada dez chamadas (uma a cada cinquenta no nível `routine`) são assinados com
  Ed25519 e ML-DSA-65; as intermediárias, só com Ed25519. A próxima assinatura com os dois algoritmos cobre todas as chamadas
  anteriores. `receiptRequest(held, { hybrid: true })` pede as duas: use-o na última chamada, e em todas se a sua
  política as exigir (`hybrid_required`).
- **Uma intenção para várias chamadas.** As chamadas de uma série compartilham a intenção e a decisão de política
  assinadas na primeira, porque declaram a mesma intenção e recebem o mesmo veredito. Quando uma das duas muda, e
  depois de 100 chamadas, o servidor começa outra série com um recibo completo. Os níveis `elevated` e `maximum`, e um
  agente com `riskTier: 'high'`, recebem sempre um recibo completo: os verificadores exigem deles as duas assinaturas em
  cada chamada.
- **O cursor é privado.** `held.cursor` não está no recibo. Quem o tiver pode obter as chamadas que vêm depois, e
  acrescentar outras, então entregue `held.receipt` e nunca `held`.
- **Um recibo mostra as chamadas anteriores.** Quem recebe `held.receipt` vê a hora, o resultado e os hashes de cada chamada
  anterior da série, e pode reconhecer uma se calcular o hash dos argumentos e do resultado que supõe. Para mostrar uma só
  chamada, faça-a sem `held`.
- **O estado fica em memória.** O processo (no SDK de Python, cada `ReceiptIssuer`) guarda os últimos 1000 recibos a partir dos quais um cliente pode continuar, até
  cerca de 130 MB. Quando esse já não está, depois de uma reinicialização ou em outro processo atrás de um
  balanceador, o cliente recebe um recibo completo; o mesmo vale para uma chamada cujo id de requisição e nome de
  ferramenta passem de 256 caracteres, ou cuja intenção e veredito passem de cerca de 3800.

No formato de transmissão, com as [apresentações](../../../../spec/DCP-AI-v2.0.md#146-bundle-presentation-modes) `full` e
`incremental` da especificação:

```
request  _meta["org.dcp-ai/receipt"] = { cursor?, hybrid? }
result   _meta["org.dcp-ai/receipt"] = { mode: "full", bundle, nextCursor? }
                                     | { mode: "incremental", base_bundle_hash, nextCursor?,
                                         delta: { new_audit_entries, updated_manifest, signature } }
```

O SDK de Python emite e verifica os mesmos recibos:
[Recibos de chamadas de ferramentas MCP](../../sdks/python/README.md#receipts-for-mcp-tool-calls).

<a id="what-verification-proves-and-what-it-does-not"></a>

### O que a verificação prova e o que não prova

Um recibo é verificado com as chaves que o seu próprio passaporte e o seu RPR listam, como todo bundle do DCP: um resultado `verified`
por si só prova que o recibo é coerente e não foi adulterado, não a quem pertencem essas chaves. Para
torná-lo uma verificação de identidade, passe `trustedKeys` (as chaves em que você já confia para o agente e o seu
principal, de um registro ou de um passaporte e um RPR fixados) junto com `expectedAgentId` e
`expectedHumanId`: cada assinatura que o SDK verifica no recibo deve então ser feita com uma
dessas chaves, resolvida exatamente como o SDK a resolve (a primeira chave listada com o `kid` da assinatura,
na lista de chaves desse artefato), ativa e não expirada na sua lista; o resultado diz 
`anchored: true` só quando isso valeu. `anchored` é calculado à parte da verificação do bundle, então pode ser
`true` enquanto `verified` é `false`: aceite um recibo só quando ambos forem `true`. Um verificador que confia em um registro de passaportes pode ancorar cada recibo
que um agente produz sem reler o passaporte.

Limites que convém conhecer:

- Um recibo fica vinculado a uma chamada pelo `audit_id` da sua última entrada de auditoria, e à requisição MCP por
  `request_id` quando o servidor o fornece; o `intent_id` é o mesmo em uma série de recibos curtos. As janelas de sessão e os modos são os que o verificador do SDK
  confere sob a `policy` que você passar (senão, `DEFAULT_VERIFIER_POLICY`); `verifyDcpReceipt` não acrescenta
  nenhuma janela de tempo nem deduplicação próprias, então um verificador que precise detectar um recibo reenviado mantém
  o seu próprio conjunto dos `audit_id` que já viu.
- Um recibo em `_meta.dcp_receipt` é autônomo (uma entrada de auditoria, `prev_hash: "GENESIS"`);
  os [recibos curtos](#short-receipts) reúnem as chamadas a uma ferramenta em um único bundle.
- `createReceiptIdentity` assina o RPR e o passaporte com o mesmo par de chaves (o principal e
  o agente são um só), o que só é adequado para testes e primeiras execuções.

<a id="dcp-tools-and-resources"></a>

## Ferramentas e recursos do DCP

A ponte também expõe operações do DCP como ferramentas e recursos do MCP, para que um modelo compatível com o MCP possa:

- **Verificar bundles do DCP** — executar o verificador V2 do SDK (`verifySignedBundleV2`) sobre um bundle assinado ou um recibo.
- **Criar identidades do DCP** — provisionar novos Responsible Principal Records e Agent Passports.
- **Declarar intenções** — enviar intenções para avaliação de política com cálculo automático do nível de risco.
- **Verificar o estado de um agente** — um marcador de posição: `dcp_check_agent` devolve `status: "check_pending"` e não obtém nem verifica nada.
- **Gestão do ciclo de vida (DCP-05)** — colocar em serviço, informar a vitalidade e desativar agentes.
- **Sucessão (DCP-06)** — criar testamentos digitais com preferências de sucessor.
- **Disputas (DCP-07)** — abrir disputas entre agentes com hashes de evidência.
- **Direitos (DCP-08)** — declarar os direitos do agente em uma jurisdição.
- **Delegação (DCP-09)** — criar mandatos de delegação de humano para agente.

<a id="supported-dcp-specifications"></a>

## Especificações do DCP suportadas

Do DCP-01 ao DCP-09, de forma parcial: recibos assinados e verificação de bundles, e rascunhos nos formatos das demais
especificações. Não as implementa por completo.

<a id="mcp-tools"></a>

## Ferramentas do MCP

| Ferramenta | Descrição |
|---|---|
| `dcp_verify_bundle` | Verifica um bundle assinado do DCP v2.0 ou um recibo com o verificador V2 do SDK |
| `dcp_create_identity` | Cria uma nova identidade digital do DCP (RPR + passaporte) |
| `dcp_declare_intent` | Declara uma intenção para avaliação de política |
| `dcp_check_agent` | Marcador de posição: devolve `check_pending` sem obter nem verificar nada |
| `dcp_commission_agent` | Coloca um agente em serviço (DCP-05) |
| `dcp_report_vitality` | Informa métricas de vitalidade do agente (DCP-05) |
| `dcp_decommission_agent` | Desativa um agente (DCP-05) |
| `dcp_create_testament` | Cria um testamento digital (DCP-06) |
| `dcp_file_dispute` | Abre uma disputa entre agentes (DCP-07) |
| `dcp_declare_rights` | Declara os direitos do agente (DCP-08) |
| `dcp_create_mandate` | Cria um mandato de delegação (DCP-09) |

<a id="mcp-resources"></a>

## Recursos do MCP

| URI | Descrição |
|---|---|
| `dcp://protocol/version` | Versão atual do protocolo DCP e as suas capacidades |
| `dcp://protocol/algorithms` | Algoritmos criptográficos suportados |
| `dcp://protocol/tiers` | Definições e requisitos dos níveis de segurança |
| `dcp://protocol/lifecycle-states` | Definições dos estados do ciclo de vida do agente (DCP-05) |

<a id="usage"></a>

## Uso

<a id="registering-with-an-mcp-server"></a>

### Registro em um servidor MCP

`DCP_MCP_TOOLS` são descritores de ferramentas (`name`, `description`, `inputSchema` como JSON Schema) e `DCP_MCP_RESOURCES` descritores de recursos (`uri`, `name`, `description`, `mimeType`); o pacote não fornece o conteúdo dos recursos. Um esboço com o `Server` de baixo nível do SDK TypeScript do MCP, que aceita descritores de ferramentas em JSON Schema como estão (não executado aqui: precisa do SDK do MCP):

```javascript
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListResourcesRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { DCP_MCP_TOOLS, DCP_MCP_RESOURCES, handleDcpToolCall } from '@dcp-ai/anthropic-mcp';

const server = new Server({ name: 'dcp', version: '1.0.0' }, { capabilities: { tools: {}, resources: {} } });

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: DCP_MCP_TOOLS }));
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const result = await handleDcpToolCall(request.params.name, request.params.arguments ?? {});
  return { content: [{ type: 'text', text: JSON.stringify(result) }] };
});
server.setRequestHandler(ListResourcesRequestSchema, async () => ({ resources: DCP_MCP_RESOURCES }));
// Serving a resource's contents (resources/read) is up to your server.
```

<a id="tool-call-examples"></a>

### Exemplos de chamadas de ferramentas

```javascript
import { handleDcpToolCall } from '@dcp-ai/anthropic-mcp';

// Fragment: myBundle is a signed bundle or receipt you hold
// Verify a bundle or a receipt
const result = await handleDcpToolCall('dcp_verify_bundle', {
  bundle_json: JSON.stringify(myBundle),
}); // { verified, errors, warnings, details, timestamp }

// Declare an intent
const intent = await handleDcpToolCall('dcp_declare_intent', {
  agent_id: 'agent:my-agent',
  action_type: 'api_call',
  description: 'Fetch weather data from external API',
  risk_score: 150,
});
```

<a id="notes"></a>

## Notas

- `dcp_verify_bundle` executa `verifySignedBundleV2` de `@dcp-ai/sdk` sob `DEFAULT_VERIFIER_POLICY` (hashes, manifesto, assinatura composta, vinculação de sessão, a cadeia de auditoria SHA-256). Não valida os JSON Schemas (o verificador de referência `lib/verify.js` o faz) e o `@dcp-ai/sdk` 2.2.0 não verifica os campos secundários SHA3-256 do V2-11 (2.2.1 e posteriores verificam os presentes, quando seu lockfile o resolve), e um resultado `verified` não é admissão nem autorização.
- Fora `dcp_verify_bundle` e os recibos, os manipuladores de ferramentas devolvem rascunhos: identificadores e campos para assinar, nunca chaves nem assinaturas (`next_step` diz o que falta).
- `dcp_create_identity` devolve só identificadores — a geração de chaves e a assinatura são etapas separadas.
- O nível de risco é calculado automaticamente a partir da pontuação de risco: routine (<200), standard (200-499), elevated (500-799), maximum (800+).
