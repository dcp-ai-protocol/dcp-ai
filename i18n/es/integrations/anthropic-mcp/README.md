<sub>[English](../../../../integrations/anthropic-mcp/README.md) · [中文](../../../zh-CN/integrations/anthropic-mcp/README.md) · **Español** · [日本語](../../../ja/integrations/anthropic-mcp/README.md) · [Português](../../../pt-BR/integrations/anthropic-mcp/README.md)</sub>

<a id="dcp-ai--model-context-protocol-mcp-bridge"></a>
<a id="dcp-ai-model-context-protocol-mcp-bridge"></a>

# DCP-AI ↔ puente con Model Context Protocol (MCP)

> Traducción informativa de [la versión en inglés](../../../../integrations/anthropic-mcp/README.md), actualizada el 31/12/2026. Si difieren, prevalece la versión en inglés. Los identificadores, comandos y bloques de código se conservan sin traducir.

Recibos firmados de DCP para las llamadas a herramientas de MCP, además de herramientas y recursos de DCP para servidores MCP.

<a id="installation"></a>

## Instalación

**Publicado en npm (26/10/2026).** `@dcp-ai/anthropic-mcp` 2.1.0 depende de `@dcp-ai/sdk` `^2.2.0`. Las funciones descritas abajo están disponibles en npm.

**`@dcp-ai/anthropic-mcp` 2.2.0.** Publicada en npm el 31/12/2026 ([versiones publicadas](../../../../docs/README.md#published-versions)). Frente a 2.1.0:

- **Los recibos siguen sin caducar con `@dcp-ai/sdk` 2.6.0.** Desde la 2.6.0, el SDK da a una sesión una caducidad por defecto, y esta versión pide que no la haya. La 2.1.0 no lo pide, así que con ese SDK, que npm instala con ella, sus recibos dejan de verificarse entre 15 minutos y 24 horas después, según el nivel. Actualiza este paquete antes que el SDK, o junto con él.
- **Cambio de comportamiento: una política propia necesita su hash.** Con un `decide` propio, `withDcpReceipt` lanza un error si no pasas `appliedPolicyHash`. La 2.1.0 firmaba el hash de la política por defecto, que no había decidido la llamada.
- **Empaquetado.** El paquete incluye `LICENSE`.

**Todavía sin publicar (31/12/2026).** Cinco cosas de esta página solo están en el código fuente de `main`: los [recibos cortos](#short-receipts), el resultado `failed` de una herramienta que devuelve un resultado de error, la evidencia sin `resultType`, el hash de un resultado como el JSON que viaja y la compatibilidad con el SDK de MCP 2.x (`@modelcontextprotocol/server`) y con herramientas sin esquema de entrada.

Incluye recibos firmados (`withDcpReceipt`, `createReceiptIdentity`, `verifyDcpReceipt`). Los ejemplos también necesitan `@modelcontextprotocol/sdk` y `zod`; instálalos por separado.

```bash
npm install @dcp-ai/anthropic-mcp@^2.2.0
```

Consulta el [inventario de publicaciones npm](../../../../docs/NPM_RELEASES.md) para ver todas las versiones.

Para desarrollar con una copia del repositorio, compila e instala el paquete local:

```bash
git clone https://github.com/dcp-ai-protocol/dcp-ai.git
cd dcp-ai/integrations/anthropic-mcp
npm ci && npm run build
# then, in your project:
npm install /path/to/dcp-ai/integrations/anthropic-mcp
```

<a id="signed-receipts-per-tool-call"></a>

## Recibos firmados por llamada a herramienta

`withDcpReceipt` envuelve cualquier manejador de herramienta de MCP para que cada llamada vuelva con un recibo: una
declaración firmada, hecha con las claves del servidor, de qué herramienta se llamó, bajo qué intención y
decisión de política, y de los hashes de lo que entró y salió. Muestra que quien tiene esas claves
declaró esto; no prueba por sí solo quién las tiene (véase [Qué prueba la verificación](#what-verification-proves-and-what-it-does-not))
ni que la herramienta hiciera lo que dice su resultado. Un recibo es un **bundle firmado de DCP v2.0** corriente: el Responsible Principal Record (DCP-01) y el Agent
Passport del agente, una Intent (DCP-02) con firma compuesta Ed25519 + ML-DSA-65 *antes* de que se ejecute la herramienta, la
Policy Decision y una entrada de auditoría (DCP-03) con el SHA-256 de los argumentos y del resultado.
Nada nuevo en el cable: cualquier verificador de DCP lo comprueba sin conexión.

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

Ahora cada resultado lleva `_meta.dcp_receipt`. Quien llama, o cualquiera más tarde, lo verifica y comprueba
que es el recibo de *esta* llamada:

```typescript
// Fragment: `client` is an MCP client connected to the server above
const result = await client.callTool({ name: 'get_weather', arguments: { city: 'Santiago' } });
const { _meta, ...seen } = result;
const check = await verifyDcpReceipt(_meta.dcp_receipt, { tool: 'get_weather', arguments: { city: 'Santiago' }, result: seen });
check.verified; // false if the bundle, the tool name or the hash of { arguments, result } does not match
```

Qué ocurre en cada llamada:

| Decisión de política | Se ejecuta la herramienta | Se devuelve | Entrada de auditoría |
|---|---|---|---|
| `approve` | sí | el resultado del manejador + `_meta.dcp_receipt` | `outcome: "completed"`, o `"failed"` si el resultado tiene `isError: true`; `result_ref` = hash del resultado |
| `escalate` | no | `{ content, isError: true, _meta }` | `outcome: "escalated"`, `policy_decision: "escalated"`, `result_ref: null` |
| `block` | no | `{ content, isError: true, _meta }` | `outcome: "blocked"`, `policy_decision: "blocked"`, `result_ref: null` |
| el manejador lanza una excepción | sí | `{ content, isError: true, _meta }` | `outcome: "failed"`, `result_ref` = hash de ese resultado de error |

Un rechazo también es evidencia: el recibo de una llamada bloqueada muestra la intención que declaró el agente y
la decisión que la detuvo.

<a id="classification-and-policy"></a>

### Clasificación y política

Por defecto, cada llamada es una `api_call` de bajo impacto en el canal `api` con `data_classes: ["none"]`,
que la política predeterminada aprueba (riesgo 200). Indica al envoltorio lo que hace de verdad una herramienta, y
decide tú cuando los valores predeterminados no encajan:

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

El `'sha256:…'` de arriba es un marcador de posición: pasa el `sha256:` real y los 64 caracteres hexadecimales de tu política. Con tu
propio `decide`, `appliedPolicyHash` es obligatorio: sin él, el recibo nombraría la política por defecto, que no es la que decidió.
Sin `decide`, decide la política por defecto, pases el hash que pases.

El `security_tier` de la intención (y el `resolved_tier` de la decisión) es el nivel que el SDK da a la intención
(DCP-AI v2.0 §14.2), nunca por debajo de lo que implica la puntuación de riesgo (200 standard, 500 elevated, 800
maximum), así que la llamada predeterminada es `standard`. `appliedPolicyHash` debe ser `sha256:<64 hex>` y
`createReceiptIdentity` solo acepta las capacidades del esquema del pasaporte (`browse`, `api_call`,
`email`, `calendar`, `payments`, `crm`, `file_write`, `code_exec`); ambos se rechazan de entrada
porque el verificador de referencia valida los esquemas.

<a id="evidence-hashes"></a>

### Hashes de evidencia

`evidence.evidence_hash` es `sha256:` sobre el texto JSON de `{ arguments, result }` con las claves ordenadas
a todos los niveles (`stableJson`), y `evidence.result_ref` lo mismo sobre el resultado solo, cuando la herramienta
se ejecutó. `arguments` son los argumentos tal como se recibieron, copiados antes de que se ejecute el manejador, así que un manejador que
reescribe su entrada no puede cambiar lo que atestigua el recibo. `result` es exactamente lo que devuelve el envoltorio
menos `_meta` y `resultType` (`resultSeen(result)`): el recibo viaja en `_meta`, el `_meta` propio de un manejador
son metadatos de transporte, no evidencia, y `resultType` es lo que los servidores de MCP 2026-07-28 añaden a cada resultado. A un manejador que devuelve un valor desnudo se le envuelve como
`{ content: [{ type: "text", text }] }`, y ese envoltorio es lo que se resume con hash. Los argumentos y el resultado se
resumen como el JSON que viaja, así que un `Date` es su cadena ISO y las funciones se descartan, y un resultado
sin `content` sale, y se resume, con `content: []`, que MCP exige. Una herramienta sin
esquema de entrada tiene `{}` como argumentos. El id de la petición MCP (`extra.requestId`, o `ctx.mcpReq.id` en el SDK de MCP 2.x) se registra
como `evidence.request_id`, y `verifyDcpReceipt(receipt, { requestId })` lo comprueba.

A diferencia del perfil de canonicalización, `stableJson` conserva cualquier número JSON, así que los argumentos y resultados
con decimales se resumen sin problema. Ordena las claves con `sort()` de JavaScript; un objeto cuyas claves son cadenas
enteras (`{ "10": 1, "9": 2 }`) se ordena como lo ordena cualquier motor de JavaScript. `stable_json`, del SDK de Python,
escribe los mismos bytes; para otro lenguaje, `evidence` en
[mcp_receipt_vectors.json](../../../../tests/interop/v2/mcp_receipt_vectors.json) tiene casos con los que comprobar el tuyo.

<a id="short-receipts"></a>

### Recibos cortos

**Todavía sin publicar: en el código fuente de `main`.** Un recibo completo ocupa unos 33 KB, en su mayor parte las claves y
firmas ML-DSA-65 de registros que no cambian de una llamada a otra. Un cliente que conserva el último recibo de una
herramienta puede pedir solo lo que a ese le falta:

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

`got.receipt` vuelve a ser un bundle firmado corriente, ahora con una entrada de auditoría por llamada, encadenadas:
guárdalo o entrégalo. Un verificador V2 de DCP lo comprueba tal cual si su política acepta una firma Ed25519 sola, como
hace `DEFAULT_VERIFIER_POLICY` en este nivel; para uno que exija las dos firmas, pídelas (consulta *Firmas* más abajo)
antes de entregarlo. La entrada de esta llamada es la última, y esa es la que compara `verifyDcpReceipt`.

El servidor da recibos cortos solo con la opción `shortReceipts: true`, y solo al cliente que los pide; cualquier otro
recibe el recibo completo en `_meta.dcp_receipt`. Un resultado con un recibo corto no lleva `_meta.dcp_receipt`, así que
deja la opción apagada en un servidor que guarde los recibos que devuelve. El servidor puede anunciarlos como extensión de
MCP:

```typescript
// Fragment: the server above, now giving short receipts and announcing the extension
import { DCP_RECEIPT_KEY } from '@dcp-ai/anthropic-mcp'; // 'org.dcp-ai/receipt'
const server = new McpServer({ name: 'weather', version: '1.0.0' }, { capabilities: { extensions: { [DCP_RECEIPT_KEY]: {} } } });
const getWeather = withDcpReceipt('get_weather', handler, { identity, shortReceipts: true });
```

Medido en 100 llamadas a una herramienta de nivel `standard` (Node.js 22, Apple M5 Pro):

| | Recibos completos | Recibos cortos |
|---|---|---|
| Una llamada corriente | 33 KB | 2,2 KB |
| La primera llamada, y una de cada diez | 33 KB | 33 KB, 6,7 KB |
| Las 100 llamadas | 3,3 MB | 0,3 MB |
| Tiempo de emisión de uno (mediana) | 26 ms | 1,5 ms |
| Tiempo de verificación de uno (mediana) | 19 ms | 17 ms |

Lo que conviene saber antes de usarlos:

- **Firmas.** El primer recibo y una de cada diez llamadas (una de cada cincuenta en el nivel `routine`) se firman con
  Ed25519 y ML-DSA-65; las intermedias, solo con Ed25519. La siguiente firma con ambos algoritmos cubre todas las llamadas
  anteriores. `receiptRequest(held, { hybrid: true })` pide las dos: úsalo en la última llamada, y en todas si tu
  política las exige (`hybrid_required`).
- **Una intención para varias llamadas.** Las llamadas de una serie comparten la intención y la decisión de política
  firmadas en la primera, porque declaran la misma intención y reciben el mismo veredicto. Cuando una de las dos cambia, y
  tras 100 llamadas, el servidor empieza otra serie con un recibo completo. Los niveles `elevated` y `maximum`, y un
  agente con `riskTier: 'high'`, reciben siempre un recibo completo: los verificadores les exigen las dos firmas en cada
  llamada.
- **El cursor es privado.** `held.cursor` no está en el recibo. Quien lo tenga puede obtener las llamadas que siguen, y
  añadir otras, así que entrega `held.receipt` y nunca `held`.
- **Un recibo muestra las llamadas anteriores.** Quien recibe `held.receipt` ve la hora, el resultado y los hashes de cada
  llamada anterior de la serie, y puede reconocer una si calcula el hash de los argumentos y el resultado que supone. Para
  mostrar una sola llamada, hazla sin `held`.
- **El estado está en memoria.** El proceso (en el SDK de Python, cada `ReceiptIssuer`) conserva los últimos 1000 recibos desde los que un cliente puede continuar, hasta
  unos 130 MB. Cuando ese ya no está, tras un reinicio o en otro proceso detrás de un balanceador, el cliente
  recibe un recibo completo; también una llamada cuyo id de petición y nombre de herramienta superan los 256 caracteres, o
  cuya intención y veredicto superan los 3800, más o menos.

En el formato de transmisión, con las [presentaciones](../../../../spec/DCP-AI-v2.0.md#146-bundle-presentation-modes) `full` e
`incremental` de la especificación:

```
request  _meta["org.dcp-ai/receipt"] = { cursor?, hybrid? }
result   _meta["org.dcp-ai/receipt"] = { mode: "full", bundle, nextCursor? }
                                     | { mode: "incremental", base_bundle_hash, nextCursor?,
                                         delta: { new_audit_entries, updated_manifest, signature } }
```

El SDK de Python emite y verifica los mismos recibos:
[Recibos de llamadas a herramientas MCP](../../sdks/python/README.md#receipts-for-mcp-tool-calls).

<a id="what-verification-proves-and-what-it-does-not"></a>

### Qué prueba la verificación y qué no

Un recibo se verifica con las claves que enumeran su propio pasaporte y su RPR, como todo bundle de DCP: un resultado `verified`
por sí solo prueba que el recibo es coherente y no ha sido alterado, no a quién pertenecen esas claves. Para
convertirlo en una comprobación de identidad, pasa `trustedKeys` (las claves en las que ya confías para el agente y su
principal, de un registro o de un pasaporte y un RPR fijados) junto con `expectedAgentId` y
`expectedHumanId`: cada firma que el SDK verifica en el recibo debe hacerse entonces con una de
esas claves, resuelta exactamente como la resuelve el SDK (la primera clave listada con el `kid` de la firma,
en la lista de claves de ese artefacto), activa y no caducada en tu lista; el resultado dice 
`anchored: true` solo cuando eso se cumplió. `anchored` se calcula aparte de la verificación del bundle, así que puede ser
`true` mientras `verified` es `false`: acepta un recibo solo cuando ambos son `true`. Un verificador que confía en un registro de pasaportes puede anclar cada recibo
que produce un agente sin volver a leer el pasaporte.

Límites que conviene conocer:

- Un recibo queda vinculado a una llamada por el `audit_id` de su última entrada de auditoría, y a la petición MCP por
  `request_id` cuando el servidor lo proporciona; el `intent_id` es el mismo en una serie de recibos cortos. Las ventanas de sesión y los modos son los que comprueba el verificador del SDK
  bajo la `policy` que pases (si no, `DEFAULT_VERIFIER_POLICY`); `verifyDcpReceipt` no añade
  ninguna ventana de tiempo ni deduplicación propias, así que un verificador que deba detectar un recibo reenviado mantiene
  su propio conjunto de los `audit_id` que ya ha visto.
- Un recibo en `_meta.dcp_receipt` es autónomo (una entrada de auditoría, `prev_hash: "GENESIS"`);
  los [recibos cortos](#short-receipts) reúnen las llamadas a una herramienta en un solo bundle.
- `createReceiptIdentity` firma el RPR y el pasaporte con el mismo par de claves (el principal y
  el agente son uno), lo que solo es adecuado para pruebas y primeras ejecuciones.

<a id="dcp-tools-and-resources"></a>

## Herramientas y recursos de DCP

El puente también expone operaciones de DCP como herramientas y recursos de MCP, para que un modelo compatible con MCP pueda:

- **Verificar bundles de DCP** — ejecutar el verificador V2 del SDK (`verifySignedBundleV2`) sobre un bundle firmado o un recibo.
- **Crear identidades de DCP** — aprovisionar nuevos Responsible Principal Records y Agent Passports.
- **Declarar intenciones** — enviar intenciones para su evaluación de política con cálculo automático del nivel de riesgo.
- **Comprobar el estado de un agente** — un marcador de posición: `dcp_check_agent` devuelve `status: "check_pending"` y no obtiene ni verifica nada.
- **Gestión del ciclo de vida (DCP-05)** — poner en servicio, informar de la vitalidad y dar de baja a agentes.
- **Sucesión (DCP-06)** — crear testamentos digitales con preferencias de sucesor.
- **Disputas (DCP-07)** — presentar disputas entre agentes con hashes de evidencia.
- **Derechos (DCP-08)** — declarar los derechos del agente en una jurisdicción.
- **Delegación (DCP-09)** — crear mandatos de delegación de humano a agente.

<a id="supported-dcp-specifications"></a>

## Especificaciones de DCP admitidas

De DCP-01 a DCP-09, de forma parcial: recibos firmados y verificación de bundles, y borradores con las formas de las demás
especificaciones. No las implementa por completo.

<a id="mcp-tools"></a>

## Herramientas de MCP

| Herramienta | Descripción |
|---|---|
| `dcp_verify_bundle` | Verifica un bundle firmado de DCP v2.0 o un recibo con el verificador V2 del SDK |
| `dcp_create_identity` | Crea una nueva identidad digital de DCP (RPR + pasaporte) |
| `dcp_declare_intent` | Declara una intención para su evaluación de política |
| `dcp_check_agent` | Marcador de posición: devuelve `check_pending` sin obtener ni verificar nada |
| `dcp_commission_agent` | Pone en servicio a un agente (DCP-05) |
| `dcp_report_vitality` | Informa de métricas de vitalidad del agente (DCP-05) |
| `dcp_decommission_agent` | Da de baja a un agente (DCP-05) |
| `dcp_create_testament` | Crea un testamento digital (DCP-06) |
| `dcp_file_dispute` | Presenta una disputa entre agentes (DCP-07) |
| `dcp_declare_rights` | Declara los derechos del agente (DCP-08) |
| `dcp_create_mandate` | Crea un mandato de delegación (DCP-09) |

<a id="mcp-resources"></a>

## Recursos de MCP

| URI | Descripción |
|---|---|
| `dcp://protocol/version` | Versión actual del protocolo DCP y sus capacidades |
| `dcp://protocol/algorithms` | Algoritmos criptográficos admitidos |
| `dcp://protocol/tiers` | Definiciones y requisitos de los niveles de seguridad |
| `dcp://protocol/lifecycle-states` | Definiciones de los estados del ciclo de vida del agente (DCP-05) |

<a id="usage"></a>

## Uso

<a id="registering-with-an-mcp-server"></a>

### Registro en un servidor MCP

`DCP_MCP_TOOLS` son descriptores de herramientas (`name`, `description`, `inputSchema` como JSON Schema) y `DCP_MCP_RESOURCES` descriptores de recursos (`uri`, `name`, `description`, `mimeType`); el paquete no proporciona el contenido de los recursos. Un esbozo con el `Server` de bajo nivel del SDK de TypeScript de MCP, que acepta descriptores de herramientas en JSON Schema tal cual (no se ejecuta aquí: necesita el SDK de MCP):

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

### Ejemplos de llamadas a herramientas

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

- `dcp_verify_bundle` ejecuta `verifySignedBundleV2` de `@dcp-ai/sdk` bajo `DEFAULT_VERIFIER_POLICY` (hashes, manifiesto, firma compuesta, vinculación de sesión, la cadena de auditoría SHA-256). No valida los JSON Schemas (lo hace el verificador de referencia `lib/verify.js`) y `@dcp-ai/sdk` 2.2.0 no comprueba los campos secundarios SHA3-256 de V2-11 (2.2.1 y posteriores comprueban los presentes, cuando tu lockfile lo resuelve), y un resultado `verified` no es admisión ni autorización.
- Aparte de `dcp_verify_bundle` y los recibos, los manejadores de herramientas devuelven borradores: identificadores y campos para firmar, nunca claves ni firmas (`next_step` dice lo que falta).
- `dcp_create_identity` devuelve solo identificadores — la generación de claves y la firma son pasos aparte.
- El nivel de riesgo se calcula automáticamente a partir de la puntuación de riesgo: routine (<200), standard (200-499), elevated (500-799), maximum (800+).
