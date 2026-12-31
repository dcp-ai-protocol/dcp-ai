<sub>[English](../../../../templates/crewai/README.md) · [中文](../../../zh-CN/templates/crewai/README.md) · **Español** · [日本語](../../../ja/templates/crewai/README.md) · [Português](../../../pt-BR/templates/crewai/README.md)</sub>

<a id="dcp-ai--crewai-template"></a>
<a id="dcp-ai-crewai-template"></a>

# Plantilla DCP-AI + CrewAI

> Traducción informativa de [la versión en inglés](../../../../templates/crewai/README.md), actualizada el 31/12/2026. Si difieren, prevalece la versión en inglés. Los identificadores, comandos y bloques de código se conservan sin traducir.

Un equipo de CrewAI cuyos miembros firman cada llamada a una herramienta. Cada miembro tiene su propio pasaporte y sus claves bajo un mismo principal responsable. La [guía de CrewAI](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/docs/QUICKSTART_CREWAI.md) tiene más opciones.

<a id="quick-start"></a>

## Inicio rápido

```bash
pip install -r requirements.txt
python main.py
```

Python 3.10 o posterior. Sin `OPENAI_API_KEY` llama a las herramientas directamente, sin CrewAI ni modelo. Con la clave en tu entorno se ejecuta el equipo, y OpenAI cobra cada ejecución. Los bundles se firman en ambos casos.

<a id="what-this-template-does"></a>

## Qué hace esta plantilla

- Crea claves Ed25519 y ML-DSA-65 para el principal y para cada miembro, y firma sus registros con `dcp-ai`
- Firma la intención y la decisión de la política de cada llamada, ejecuta la herramienta si la política la aprueba y sella la llamada en un bundle firmado
- Muestra los dos resultados: `search_web` se ejecuta y `publish` se escala, porque la política solo aprueba llamadas de impacto bajo
- Verifica cada bundle, los escribe en `bundles.json` y sale con 1 si alguno falla

Los resultados de búsqueda son datos de ejemplo. Un bundle demuestra quién lo firmó y que nada ha cambiado desde entonces, no que la herramienta dijera la verdad.

<a id="make-it-yours"></a>

## Hazla tuya

- **Tus herramientas.** Pasa cada una a `Member.call`, como hace `search_web`, y al equipo.
- **Tu política.** Es la línea `approved = impact == "low"` de `Member.call`.
- **Tus claves.** La plantilla crea claves nuevas en cada ejecución, así que nadie puede reconocerlas después. Guarda una vez los cuatro valores de cada `CompositeKeyInfo`, en un archivo que solo tú puedas leer o en un gestor de claves, y cárgalos.

<a id="files"></a>

## Archivos

- `main.py`: el equipo, sus herramientas y la firma
- `requirements.txt`: dependencias
