<sub>[English](../../../../services/anchor/README.md) · **Español** · [Português](../../../pt-BR/services/anchor/README.md) · [日本語](../../../ja/services/anchor/README.md) · [中文](../../../zh-CN/services/anchor/README.md)</sub>

<a id="anchoring-service"></a>

# Servicio de anclaje

> Traducción informativa de [la versión en inglés](../../../../services/anchor/README.md), actualizada el 25/10/2026. Si hay diferencias, prevalece el original inglés. Los identificadores y los bloques de código, incluidos los comentarios, se conservan sin traducir.

Servicio HTTP destinado a anclar hashes de Citizenship Bundles en blockchains L2 (Base, Arbitrum, Optimism), individualmente o en lotes bajo una raíz Merkle. Actualmente solo los registra de forma local (consulta la nota siguiente).

> **El envío on-chain todavía no está implementado.** Los hashes y las raíces de lotes se registran localmente con
> `tx_hash: null` y `onchain: false`; el servicio nunca inventa un hash de transacción.
> `ANCHOR_RPC_URL`, `ANCHOR_PRIVATE_KEY` y `ANCHOR_CONTRACT` todavía no se utilizan. El estado está en memoria
> (consulta [Persistencia](../../../../services/README.md#persistence)).

<a id="quickstart"></a>

## Inicio rápido

```bash
# Start the service, from the repo root after installing the root dependencies
node services/anchor/index.js

# Or with Docker, from the repo root
docker compose -f docker/docker-compose.yml up anchor
```

Por defecto, el servicio escucha en `http://localhost:3001`.

## Endpoints

### `GET /health`

Comprobación del estado del servicio.

```bash
curl http://localhost:3001/health
```

```json
{
  "ok": true,
  "service": "dcp-anchor",
  "mode": "batch",
  "pending": 0,
  "total_anchored": 5
}
```

`total_anchored` cuenta registros locales, uno por lote, no hashes. Una respuesta de estado saludable no acredita ninguna operación on-chain.

### `POST /anchor`

Envía un hash de bundle para anclarlo: `sha256:` seguido de 64 caracteres hexadecimales en minúscula (el prefijo es opcional). Cualquier otro formato, o un cuerpo mayor de 1 MB, devuelve 400. Solo el operador envía hashes: exige `Authorization: Bearer <OPERATOR_TOKEN>` (401 sin él, y siempre si no hay `OPERATOR_TOKEN` configurado), y cuando el servicio ha aceptado `MAX_HASHES` hashes responde 507.

```bash
curl -X POST http://localhost:3001/anchor \
  -H "Authorization: Bearer $OPERATOR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"bundle_hash": "sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"}'
```

**Modo individual** — Registra el hash inmediatamente, de forma local: `recorded: true` significa que este servicio lo registró; `anchored` sigue siendo `false` hasta que el registro esté on-chain (`onchain: false`, `tx_hash: null`):

```json
{
  "anchored": false,
  "recorded": true,
  "hash": "sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
  "count": 1,
  "timestamp": "2025-01-01T00:00:00.000Z",
  "tx_hash": null,
  "onchain": false,
  "chain": "base"
}
```

**Modo por lotes** — Acepta y encola (HTTP 202):

```json
{
  "accepted": true,
  "bundle_hash": "sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
  "position": 3,
  "hint": "Will be recorded in the next batch (interval: 60000ms)"
}
```

### `GET /status/:hash`

Consulta el estado de un hash anclado.

```bash
curl http://localhost:3001/status/sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08
```

```json
{
  "anchored": false,
  "recorded": true,
  "hash": "sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
  "count": 1,
  "timestamp": "2025-01-01T00:00:00.000Z",
  "tx_hash": null,
  "onchain": false,
  "chain": "base"
}
```

`anchored` es `true` solo para un registro on-chain, que este servicio todavía no envía; `recorded` es `true` en cuanto este servicio guarda el hash. Si está pendiente:

```json
{
  "anchored": false,
  "recorded": false,
  "pending": true
}
```

Un hash se compara con o sin el prefijo `sha256:`. En modo individual, y para un lote de un solo hash, el `hash` del registro es el hash enviado, con el prefijo `sha256:`. Un hash enviado de nuevo conserva su primer registro. Para un lote de varios hashes, es su raíz Merkle (RFC 6962, como en el registro de transparencia: hoja `SHA-256(0x00 || "sha256:<hex>")`, nodo `SHA-256(0x01 || left || right)`), y la respuesta añade `leaf_index`, `leaf_hash` y `proof`, la ruta de auditoría desde esa hoja hasta la raíz en el formato del registro de transparencia. Un hash que nunca se envió responde `{"anchored": false, "recorded": false, "pending": false}`. Los registros están en memoria y se pierden al reiniciar.

### `GET /anchored`

Enumera los registros, una página cada vez: `start` es el primer índice (0 por defecto) y `limit` el número de registros (1000 por defecto y como máximo). `total` es el número de registros. Un `start` o un `limit` que no sea un entero no negativo devuelve 400.

```bash
curl "http://localhost:3001/anchored?start=0&limit=100"
```

```json
{
  "records": [
    { "hash": "sha256:...", "count": 1, "timestamp": "...", "tx_hash": null, "onchain": false, "chain": "base" }
  ],
  "total": 1
}
```

### `POST /flush`

Fuerza el procesamiento del lote pendiente (solo en modo por lotes). Requiere el token del operador; sin `OPERATOR_TOKEN` configurado, el endpoint permanece bloqueado (401).

```bash
curl -X POST http://localhost:3001/flush -H "Authorization: Bearer $OPERATOR_TOKEN"
```

```json
{ "flushed": true }
```

<a id="configuration"></a>

## Configuración

<a id="environment-variables"></a>

### Variables de entorno

| Variable | Valor predeterminado | Descripción |
|----------|---------|-------------|
| `PORT` | `3001` | Puerto HTTP |
| `ANCHOR_MODE` | `"batch"` | Modo de anclaje: `"individual"` o `"batch"` |
| `BATCH_INTERVAL_MS` | `60000` | Intervalo de procesamiento automático en ms (modo por lotes) |
| `ANCHOR_RPC_URL` | — | URL JSON-RPC del nodo L2 (todavía no se usa; si se configura, se registra una advertencia) |
| `ANCHOR_PRIVATE_KEY` | — | Clave privada de la cartera para firmar transacciones (todavía no se usa) |
| `ANCHOR_CONTRACT` | — | Dirección del contrato DCPAnchor desplegado (todavía no se usa) |
| `ANCHOR_CHAIN` | `"base"` | Identificador de la cadena |
| `OPERATOR_TOKEN` | — | Token Bearer para `POST /anchor` y `POST /flush`. Sin configurar: bloqueado |
| `MAX_HASHES` | `100000` | Hashes aceptados, pendientes o registrados, antes de que `POST /anchor` responda 507 |

<a id="operating-modes"></a>

### Modos de funcionamiento

**Individual (`ANCHOR_MODE=individual`):** Cada hash obtiene su propio registro local de inmediato. Cuando se conecte el envío on-chain, cada uno sería una transacción separada.

**Por lotes (`ANCHOR_MODE=batch`):** Los hashes se acumulan y se registran como una única raíz Merkle de RFC 6962 cada `BATCH_INTERVAL_MS` milisegundos, o inmediatamente mediante `POST /flush`. Cuando se conecte el envío on-chain, cada lote sería una transacción.

<a id="integration-with-dcpanchorsol"></a>

## Integración con DCPAnchor.sol

Una vez conectado, el servicio interactuará con el contrato inteligente `DCPAnchor.sol`:

- **Modo individual:** Llamará a `anchorBundle(bytes32 bundleHash)`
- **Modo por lotes:** Calculará la raíz Merkle de los hashes pendientes y llamará a `anchorBatch(bytes32 merkleRoot, uint256 count)`

Consulta [contracts/ethereum/README.md](../../../../contracts/ethereum/README.md) para conocer los detalles del contrato.

<a id="development"></a>

## Desarrollo

```bash
# Start in development mode, from the repo root
PORT=3001 ANCHOR_MODE=batch OPERATOR_TOKEN="$(openssl rand -hex 32)" node services/anchor/index.js

# Test with curl, with the same OPERATOR_TOKEN in the shell
curl http://localhost:3001/health
curl -X POST http://localhost:3001/anchor \
  -H "Authorization: Bearer $OPERATOR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"bundle_hash": "sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"}'
```

<a id="license"></a>

## Licencia

Apache-2.0
