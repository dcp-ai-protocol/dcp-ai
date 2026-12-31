<sub>[English](../../../templates/README.md) · [中文](../../zh-CN/templates/README.md) · **Español** · [日本語](../../ja/templates/README.md) · [Português](../../pt-BR/templates/README.md)</sub>

<a id="templates"></a>

# Plantillas

> Traducción informativa de [la versión en inglés](../../../templates/README.md), actualizada el 31/12/2026. Si difieren, prevalece la versión en inglés. Los identificadores, comandos y bloques de código se conservan sin traducir.

Cuatro proyectos iniciales, uno por framework. Los de LangChain, OpenAI y CrewAI firman cada llamada a una herramienta con claves nuevas, verifican lo que firmaron y salen con 1 si falla; el de Express verifica los bundles que recibe. Ninguno necesita una clave de API.

Las mismas plantillas se distribuyen como `npm create @dcp-ai/<name>` (`packages/create-*`), desde la versión 2.1.0 de cada paquete (aún sin publicar); las anteriores solo muestran el flujo, con claves y firmas de relleno.

<a id="available-templates"></a>

## Plantillas disponibles

| Plantilla | Lenguaje | Descripción |
|----------|----------|-------------|
| [express/](../../../templates/express/) | Node.js | API que solo admite agentes de principales en los que confía, con `@dcp-ai/express`, y un cliente que lo muestra |
| [openai/](../../../templates/openai/) | Node.js | Llamadas a funciones con un recibo firmado por llamada |
| [langchain/](../../../templates/langchain/) | Node.js | Agente de LangChain.js v1 cuyas herramientas dejan un recibo firmado por llamada |
| [crewai/](../../../templates/crewai/) | Python | Equipo cuyos miembros firman cada llamada con su propio pasaporte y sus claves |

<a id="quick-start"></a>

## Inicio rápido

Desde la raíz del repositorio (cada comando se ejecuta en una subshell, así que el siguiente vuelve a empezar desde la raíz):

```bash
(cd templates/langchain && npm install && npm start)
(cd templates/openai && npm install && npm start)
(cd templates/crewai && pip install -r requirements.txt && python main.py)

# Express: the API in one terminal and its client in another
(cd templates/express && npm install && npm start)
(cd templates/express && npm run client)
```

Para tu propio servidor MCP, [`dcp-ai demo`](../../../cli/README.md#demo) crea un quinto ejemplo.

<a id="what-each-call-goes-through"></a>

## Por dónde pasa cada llamada

1. **Identidad.** Un principal responsable y un pasaporte del agente, firmados con Ed25519 y ML-DSA-65
2. **Intención.** Lo que el agente quiere hacer, firmado antes de la acción
3. **Política.** Aprobar, escalar o bloquear. Solo se ejecuta una llamada aprobada
4. **Entrada de auditoría.** El resultado y los hashes de los argumentos y de la respuesta
5. **Bundle.** Todo ello bajo una firma compuesta que cualquiera puede verificar sin conexión

La plantilla de Express es el otro lado: recibe un bundle y decide si confía en él.

<a id="see-also"></a>

## Véase también

- [Guía de inicio rápido](../../../docs/QUICKSTART.md)
- [Referencia de la API](../../../docs/API_REFERENCE.md)
- [Guía de migración (V1 a V2)](../../../docs/MIGRATION_V1_V2.md)
