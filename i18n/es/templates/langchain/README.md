<sub>[English](../../../../templates/langchain/README.md) · [中文](../../../zh-CN/templates/langchain/README.md) · **Español** · [日本語](../../../ja/templates/langchain/README.md) · [Português](../../../pt-BR/templates/langchain/README.md)</sub>

<a id="dcp-ai--langchain-template"></a>
<a id="dcp-ai-langchain-template"></a>

# Plantilla DCP-AI + LangChain

> Traducción informativa de [la versión en inglés](../../../../templates/langchain/README.md), actualizada el 31/12/2026. Si difieren, prevalece la versión en inglés. Los identificadores, comandos y bloques de código se conservan sin traducir.

Un agente de [LangChain.js](https://js.langchain.com) v1 cuyas herramientas dejan un recibo DCP firmado por cada llamada. La [guía de LangChain](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/docs/QUICKSTART_LANGCHAIN.md) cubre la integración de Python y más opciones.

<a id="quick-start"></a>

## Inicio rápido

```bash
npm install
npm start
```

Sin `OPENAI_API_KEY` llama a la herramienta directamente, sin modelo. Con la clave en tu entorno decide el modelo, y OpenAI cobra cada ejecución. Los recibos se firman en ambos casos.

<a id="what-this-template-does"></a>

## Qué hace esta plantilla

- Crea claves Ed25519 y ML-DSA-65, y firma con ellas un registro del principal y un pasaporte del agente
- Envuelve cada herramienta con `withDcpReceipt`: firma la intención y aplica la política antes de la llamada, y firma el recibo después
- Verifica cada recibo contra los argumentos y el resultado, y sale con 1 si alguno falla
- Escribe los recibos en `receipts.json`

El tiempo es un dato de ejemplo. Un recibo demuestra quién lo firmó y que nada ha cambiado desde entonces, no que la herramienta dijera la verdad.

<a id="make-it-yours"></a>

## Hazla tuya

- **Tus herramientas.** Pasa cada función a `receiptTool` y añade la herramienta a `createAgent`.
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

- `index.js`: el agente y su herramienta
- `package.json`: dependencias
