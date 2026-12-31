<sub>[English](../../../docs/WIMSE_AIMS_MAPPING.md) · [中文](../../zh-CN/docs/WIMSE_AIMS_MAPPING.md) · **Español** · [日本語](../../ja/docs/WIMSE_AIMS_MAPPING.md) · [Português](../../pt-BR/docs/WIMSE_AIMS_MAPPING.md)</sub>

<a id="dcp-receipts-and-the-audit-requirements-of-wimse-aims"></a>

# Los recibos DCP y los requisitos de auditoría de WIMSE AIMS

> Traducción informativa de [la versión en inglés](../../../docs/WIMSE_AIMS_MAPPING.md), actualizada el 31/12/2026. Si difieren, prevalece la versión en inglés. Los identificadores, comandos y bloques de código se conservan sin traducir.

**Estado:** Informativo. Esta página relaciona [`draft-ietf-wimse-aims-01`](https://datatracker.ietf.org/doc/html/draft-ietf-wimse-aims-01) (2 de noviembre de 2026), leído el 31/12/2026, con los recibos de [`@dcp-ai/anthropic-mcp`](../../../integrations/anthropic-mcp/README.md) tal como están en `main`. El borrador es un trabajo en curso del grupo WIMSE del IETF y puede cambiar; los números de sección son los de la versión 01. El grupo de trabajo no ha revisado ni respaldado esta página.

AIMS describe cómo se identifica, se autentica y se autoriza a un agente de IA con estándares que ya existen (WIMSE, SPIFFE, OAuth 2.0, Shared Signals). En su sección 11 exige registros de auditoría y enumera qué debe contener cada uno, sin definir un formato para ellos. Un recibo DCP es un formato posible para un tipo de registro: la llamada a una herramienta. Cubre parte de la lista, no toda.

<a id="what-section-11-asks-for"></a>

## Qué pide la sección 11

| AIMS, sección 11 | En un recibo DCP | Cobertura |
|---|---|---|
| Identificador autenticado del agente | `agent_id` en el pasaporte, la intención y la entrada de auditoría. Es una cadena libre, así que puede ser el identificador WIMSE del agente, incluido un SPIFFE ID. El recibo va firmado con las claves del pasaporte | Cubierto si el verificador fija las claves en las que confía para ese agente. Sin ellas, el recibo solo prueba que quien tiene sus claves escribió ese identificador |
| Sujeto que delega, cuando lo hay | `human_id` y el Responsible Principal Record: la persona u organización que responde por el agente | Parcial. No es el usuario de la claim `sub` de un token de acceso: si el agente actúa en nombre de otro usuario, ningún campo del recibo dice cuál |
| Recurso o herramienta | `target` en la intención y `evidence.tool` en la entrada de auditoría | Cubierto |
| Acción solicitada y decisión de autorización | `action_type`, `data_classes` y `estimated_impact` en la intención; `decision`, `risk_score`, `reasons` y `applied_policy_hash` en la decisión de política. Una llamada rechazada también tiene recibo. El hash solo identifica tu propia política si lo pasas como `appliedPolicyHash` | Cubierto para la política que aplica el servidor. La decisión de un servidor de autorización OAuth no se registra |
| Marca de tiempo e identificador de correlación | `timestamp` en la intención, la decisión y la entrada de auditoría; `intent_id`, `audit_id` y `evidence.request_id`, el id de la petición MCP | Cubierto dentro de una conexión MCP. No hay ningún campo definido para el identificador de una transacción que cruza servicios |
| Evaluación de la postura o estado de riesgo | `risk_score`, `reasons` y `resolved_tier` | Parcial. No hay un campo para la evidencia de la postura en sí, como una atestación de hardware |
| Eventos de remediación o revocación y su causa | Fuera del recibo: el [servicio de revocaciones](../../../services/revocation/README.md) guarda un registro de cada revocación, con su `reason`. Va firmado, salvo el de una revocación de emergencia, que se autoriza con un secreto | Parcial. No hay un registro para otras remediaciones, como reducir el acceso, y DCP no envía ni recibe eventos de Shared Signals |

La sección también exige que los registros sean:

- **Que permitan detectar manipulaciones.** Cada recibo lleva firmas Ed25519 y ML-DSA-65 y se verifica sin conexión: si se cambia uno de los registros firmados o la entrada de auditoría, la verificación falla. Las firmas no cubren los campos descriptivos que las acompañan, como `created_at` en `signature`, ni un miembro que alguien añada a `bundle`: ignora los que el esquema no define. **Quitar un recibo entero no deja rastro**, porque cada uno es un bundle independiente con una sola entrada de auditoría. Los [recibos cortos](../../../integrations/anthropic-mcp/README.md#short-receipts), opcionales, encadenan hasta 100 llamadas a una herramienta en el mismo bundle: si se quita una de entre ellas, la verificación falla, pero un recibo anterior de la serie no muestra las llamadas que vinieron después. En la mayoría, el bundle en sí se firma solo con Ed25519: pide las dos firmas con `hybrid` en la última llamada que conserves. Para detectarlo, cuéntalos o registra sus hashes en un registro de solo adición, como el [registro de transparencia](../../../services/transparency-log/README.md) de referencia.
- **Duraderos y conservados según la política.** El recibo viaja en el resultado de la llamada. Guardarlo, y durante cuánto tiempo, depende del despliegue.

Y pide tres cosas que un recibo no da por sí solo:

- **Reconstruir una tarea entera**, con la autoridad delegada y las llamadas intermedias. Cada recibo describe una llamada, o una serie de llamadas a la misma herramienta, y no apunta a ningún otro. Unirlos, por `agent_id`, `evidence.request_id` y hora, depende del despliegue.
- **Correlacionar eventos** entre agentes, herramientas, servicios y modelos.
- **Aplicar una revocación sin demora indebida**, y no reutilizar una decisión en caché que ya no es válida. Un recibo registra una decisión; no la retira.

<a id="what-a-receipt-adds"></a>

## Qué añade un recibo

- **Quién responde.** AIMS identifica la carga de trabajo y al usuario que delega. El Responsible Principal Record nombra a la persona u organización responsable del agente, con su `legal_name`, `entity_type` y `jurisdiction`, y va firmado. Igual que con `agent_id`, el nombre solo queda probado si el verificador fija las claves que lo firmaron.
- **Verificación por un tercero.** Quien recibe el recibo lo comprueba sin acceso a los sistemas que lo emitieron.
- **Firmas poscuánticas**, para registros que deben mantenerse durante años.

<a id="what-a-receipt-does-not-do"></a>

## Qué no hace un recibo

- No autentica al agente ante la herramienta, ni sustituye una credencial WIMSE o un token de acceso (secciones 9 y 10).
- Una decisión `approve` no es una concesión de autorización, y una decisión `escalate` respondida en la propia interfaz del agente tampoco. AIMS deja esa decisión en manos del servidor de autorización (sección 10.8).
- No prueba que la herramienta hiciera lo que dice su resultado.
- No es anónimo. Los argumentos y el resultado entran como hashes, y un valor fácil de adivinar se puede averiguar a partir de su hash. `human_id` y `legal_name` van en claro: no pongas ahí más datos personales de los necesarios (sección 10.10).

<a id="using-both"></a>

## Usar ambos

Da al recibo el mismo identificador que tiene el agente en tu dominio de confianza:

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

`createReceiptIdentity` crea claves nuevas cada vez. En producción, pasa tu propio registro y tu propio pasaporte firmados, y entrega sus claves públicas al verificador por un canal en el que confíes. DCP no lee credenciales WIMSE: nada relaciona las claves del pasaporte con las de la carga de trabajo si no lo haces tú.
