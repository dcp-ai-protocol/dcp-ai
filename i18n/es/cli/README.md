<sub>[English](../../../cli/README.md) · [中文](../../zh-CN/cli/README.md) · **Español** · [日本語](../../ja/cli/README.md) · [Português](../../pt-BR/cli/README.md)</sub>

# @dcp-ai/cli

> Traducción informativa de [la versión en inglés](../../../cli/README.md), actualizada el 31/12/2026. Si difieren, prevalece la versión en inglés. Los identificadores, comandos y bloques de código se conservan sin traducir.

Herramienta de línea de comandos del Digital Citizenship Protocol para agentes de IA (DCP-AI). `dcp-ai verify` comprueba las firmas y la estructura de un archivo de bundle, y `dcp-init` prepara un directorio para un agente. Necesita Node.js 18 o posterior.

<a id="installation"></a>

## Instalación

```bash
npm install -g @dcp-ai/cli@^2.2.0
dcp-ai --version
```

La versión 2.2.0 requiere `@dcp-ai/sdk` `^2.4.0`, que npm instala con ella. Para las versiones disponibles en el registro, véase [Versiones publicadas](../../../docs/README.md#published-versions).

<a id="commands"></a>

## Comandos

| Comando | Qué hace |
|---|---|
| `dcp-ai verify <bundle.json> [--no-pin]` | Verifica un archivo de bundle: un bundle V2 con el verificador V2 normativo de `@dcp-ai/sdk`, un archivo V1 con su firma Ed25519 sobre el bundle canónico |
| `dcp-ai demo [directory]` | Crea un servidor MCP que firma un recibo por llamada, lo ejecuta y verifica los recibos (2.3.0 o posterior) |
| `dcp-ai init` | Crea una identidad firmada en `.dcp/` del directorio actual |
| `dcp-ai status` | Muestra la configuración encontrada en `.dcp/` |
| `dcp-ai sign <bundle.json>` | Firma un bundle V2 sin firmar con esa identidad |
| `dcp-ai info` | Muestra la versión del protocolo y las capacidades |
| `dcp-ai --version` | Imprime la versión de la CLI y la del protocolo |

<a id="demo"></a>

## Demostración

`dcp-ai demo` copia un servidor MCP pequeño y su cliente en `dcp-mcp-demo/`, o en el directorio que indiques, instala sus dependencias desde npm y los ejecuta. El cliente llama a dos herramientas: una se ejecuta y la política bloquea la otra. Verifica los dos recibos, comprueba que uno alterado se rechaza y guarda el primero en `receipt.json`. El código es tuyo para cambiarlo: `server.js` tiene unas 30 líneas.

<a id="identity"></a>

## Identidad

```bash
dcp-ai init --name "Example Operator" --jurisdiction ES
```

`dcp-ai init` (también `dcp-init`) pide el nombre de la persona u organización responsable, su tipo, una jurisdicción, un framework y un nivel de seguridad por defecto. Con `--name` y `--jurisdiction` no pregunta nada; `--entity-type` (`natural_person` u `organization`), `--framework` y `--tier` sustituyen los demás valores por defecto.

Crea claves Ed25519 y ML-DSA-65 con `@dcp-ai/sdk` y escribe:

- `.dcp/identity.json`: el Responsible Principal Record, firmado con ambas claves
- `.dcp/passport.json`: el Agent Passport, firmado con ambas claves
- `.dcp/keys/`: los archivos de claves, los de las claves secretas con modo `0600` (Windows no lo aplica), y un `.gitignore` que deja la carpeta fuera de Git
- `.dcp/config.json`: las respuestas del asistente

El principal y el agente comparten las claves, y los registros llevan un solo nonce de sesión, así que una identidad sirve para una sesión. `init` nunca reemplaza una existente.

`dcp-ai sign` toma un bundle que `BundleBuilderV2` de `@dcp-ai/sdk` construyó con esos dos registros, añade la firma compuesta del manifiesto, verifica el resultado y lo escribe sobre el archivo. No escribe nada si el bundle firmado no se verificaría. Si el manifiesto no trae caducidad, las versiones de `@dcp-ai/sdk` posteriores a la 2.5.0 añaden la predeterminada del nivel de seguridad (4 horas para `standard`); `sign` la muestra.

**Versiones.** Esta sección describe la 2.3.0, que aún no está publicada; una copia de `main` ya se comporta como ella y todavía muestra 2.2.0. El `init` de la 2.2.0 y anteriores escribe claves ML-DSA-65 simuladas y registros sin firmar que no son artefactos V2, y su `sign` escribe una firma que ningún verificador de DCP acepta. No reutilices ese `.dcp/`: apártalo y ejecuta `init` de nuevo.

<a id="verification-and-exit-codes"></a>

## Verificación y códigos de salida

`dcp-ai verify` sale con 0 cuando el bundle es VALID. Sale con 1 cuando el bundle es INVALID, cuando el archivo no se puede leer o analizar, y ante el sobre V2 prenormativo. Busca un directorio `.dcp/` en el directorio actual y luego en cada directorio superior: una clave en `.dcp/keys/ed25519_public.key` fija el firmante esperado, y sin ella las claves salen del propio bundle. Con `--no-pin` siempre salen de ahí: úsalo para un bundle que firmó otra persona.

VALID es un resultado solo sobre firmas y estructura. No establece que el principal sea de confianza, no es una decisión de admisión con un conjunto de confianza o un perfil, y no autoriza ninguna acción; esos son pasos aparte de la aplicación (véase [ADMISSION.md](../docs/ADMISSION.md)).

<a id="ed25519-p-ed-1-in-220"></a>

## Ed25519 P-ED-1 en la 2.2.0

`dcp-ai verify` rechaza una firma Ed25519 cuya clave pública o R no sea una codificación canónica, o sea un punto de orden divisor de 8, además de una con S ≥ L: imprime INVALID y sale con 1. Conserva la evidencia que falla tal como está; vuelve a firmar con la misma clave si cumple P-ED-1, rota una clave pública no canónica y sustituye una clave de orden pequeño. Véanse el [registro de cambios](../../../CHANGELOG.md#unreleased) y el [perfil criptográfico](../spec/profiles/crypto/README.md).

<a id="limits"></a>

## Límites

- La CLI no ejecuta admisión, cadenas de mandatos ni activación, y no autoriza ninguna acción.
- `dcp-ai init` guarda claves secretas sin cifrar en `.dcp/keys/`. Mantén ese directorio fuera del control de versiones y lejos de ubicaciones compartidas.
- [TESTING.md](TESTING.md) explica cómo el repositorio prueba la CLI contra el SDK compilado desde el mismo checkout.
