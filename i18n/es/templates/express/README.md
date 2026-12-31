<sub>[English](../../../../templates/express/README.md) · [中文](../../../zh-CN/templates/express/README.md) · **Español** · [日本語](../../../ja/templates/express/README.md) · [Português](../../../pt-BR/templates/express/README.md)</sub>

<a id="dcp-ai--express-api-server-template"></a>
<a id="dcp-ai-express-api-server-template"></a>

# Plantilla DCP-AI + servidor de API Express

> Traducción informativa de [la versión en inglés](../../../../templates/express/README.md), actualizada el 31/12/2026. Si difieren, prevalece la versión en inglés. Los identificadores, comandos y bloques de código se conservan sin traducir.

Una API de Express que solo deja entrar a agentes en cuyo principal confía, y un cliente que lo muestra. [`@dcp-ai/express`](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/integrations/express/README.md) verifica el bundle firmado de cada petición; la [guía de Express](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/docs/QUICKSTART_EXPRESS.md) tiene más opciones.

<a id="quick-start"></a>

## Inicio rápido

```bash
npm install
npm start          # the API, on http://localhost:3100
npm run client     # in another terminal
```

El cliente llama a la API tres veces y sale con 1 si una respuesta no es la esperada:

```
✓ a trusted principal: 200 …
✓ the same bundle, altered: 403 …
✓ an unknown principal: 403 …
```

<a id="what-this-template-does"></a>

## Qué hace esta plantilla

- `/agents/*` recibe un bundle firmado en el cuerpo. El middleware comprueba su esquema, sus hashes, sus firmas y la cadena de auditoría, y que las claves de su principal están en `trusted-principals.json`
- El límite de peticiones va primero: verificar un bundle cuesta varias firmas
- `/agents/action` responde con el agente y su principal, tras comprobar que el pasaporte tiene la capacidad `api_call`. Sustitúyelo por tu propia acción y tu propia autorización
- `/health` está abierto a todos

El cliente escribe `trusted-principals.json` para que el ejemplo funcione por sí solo y lo borra al terminar; nunca reemplaza uno que ya exista. En producción ese archivo lo escribe el operador de la API, con claves recibidas por un canal en el que confía, y nunca viene de una petición. Sin el archivo, la API responde 503.

<a id="before-production"></a>

## Antes de producción

Aquí un bundle funciona como una contraseña que pueden tener otros. Se acepta cualquier bundle de un principal de confianza, también el recibo de otra acción que le entregó a otra persona, y la API no recuerda los bundles que ha visto. La plantilla solo rechaza aquellos cuya decisión de política no es `approve`. Para cerrar esto:

- Acepta solo bundles hechos para tu API: configura `verifierPolicy.require_audience_binding` y `verifier_id`, y haz que los agentes firmen con ese `intended_verifier` ([cómo](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/integrations/express/README.md#what-verified-means))
- Limita cuánto dura un bundle y rechaza los `audit_id` repetidos
- Usa HTTPS

<a id="files"></a>

## Archivos

- `index.js`: la API
- `client.js`: las llamadas de confianza, alterada y desconocida
- `package.json`: dependencias
