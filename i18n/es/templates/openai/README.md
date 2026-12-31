<sub>[English](../../../../templates/openai/README.md) · [中文](../../../zh-CN/templates/openai/README.md) · **Español** · [日本語](../../../ja/templates/openai/README.md) · [Português](../../../pt-BR/templates/openai/README.md)</sub>

<a id="dcp-ai--openai-function-calling-template"></a>
<a id="dcp-ai-openai-function-calling-template"></a>

# Plantilla DCP-AI + llamada a funciones de OpenAI

> Traducción informativa de [la versión en inglés](../../../../templates/openai/README.md), actualizada el 31/12/2026. Si difieren, prevalece la versión en inglés. Los identificadores, comandos y bloques de código se conservan sin traducir.

Llamadas a funciones de OpenAI en las que cada llamada deja un recibo DCP firmado. La [guía de OpenAI](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/docs/QUICKSTART_OPENAI.md) cubre la integración de Python y más opciones.

<a id="quick-start"></a>

## Inicio rápido

```bash
npm install
npm start
```

Sin `OPENAI_API_KEY` llama a la función directamente, sin modelo. Con la clave en tu entorno decide el modelo, y OpenAI cobra cada ejecución. Los recibos se firman en ambos casos.

<a id="what-this-template-does"></a>

## Qué hace esta plantilla

- Crea claves Ed25519 y ML-DSA-65, y firma con ellas un registro del principal y un pasaporte del agente
- Envuelve cada función con `withDcpReceipt`: firma la intención y aplica la política antes de la llamada, y firma el recibo después
- Verifica cada recibo contra los argumentos y el resultado, y sale con 1 si alguno falla
- Escribe los recibos en `receipts.json`

El tiempo es un dato de ejemplo. Un recibo demuestra quién lo firmó y que nada ha cambiado desde entonces, no que la herramienta dijera la verdad.

<a id="make-it-yours"></a>

## Hazla tuya

- **Tus funciones.** Añade cada una a `functions`, envuelta con `withDcpReceipt`, y descríbela en `tools`.
- **Tu política.** Por defecto, cada llamada cuenta como de impacto bajo y se aprueba. Pasa `classify` y `decide` a `withDcpReceipt` para cambiarlo ([opciones](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/integrations/anthropic-mcp/README.md#classification-and-policy)).
- **Tus claves.** La plantilla crea claves nuevas en cada ejecución, así que nadie puede reconocerlas después. Crea la identidad una vez y cárgala:

  ```js
  // Once: save the identity, readable only by you
  writeFileSync('identity.json', JSON.stringify(identity), { flag: 'wx', mode: 0o600 });

  // Later runs: load it instead of calling createReceiptIdentity
  const identity = JSON.parse(readFileSync('identity.json', 'utf8'));
  ```

  El archivo contiene las claves secretas sin cifrar: mantenlo fuera del control de versiones. Los registros guardados conservan también su nonce de sesión, así que DCP cuenta todas esas ejecuciones como una sola sesión.

<a id="files"></a>

## Archivos

- `index.js`: las funciones y el bucle de la conversación
- `package.json`: dependencias
