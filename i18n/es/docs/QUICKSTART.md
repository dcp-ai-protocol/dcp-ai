<sub>[English](../../../docs/QUICKSTART.md) · [中文](../../zh-CN/docs/QUICKSTART.md) · **Español** · [日本語](../../ja/docs/QUICKSTART.md) · [Português](../../pt-BR/docs/QUICKSTART.md)</sub>

<a id="dcp-ai-quick-start-guide"></a>

# Guía de inicio rápido de DCP-AI

> Traducción informativa de [la versión en inglés](../../../docs/QUICKSTART.md), actualizada el 31/12/2026. Si difieren, prevalece la versión en inglés. Los identificadores, comandos y bloques de código se conservan sin traducir.

Esta guía muestra cómo producir y verificar evidencias DCP con un SDK, y qué herramientas son demos.

<a id="choose-a-path"></a>

## Elige un camino

- **Producir y verificar evidencias con un SDK.** Instala un SDK publicado. Los ejemplos de [§3 TypeScript](#3-typescript-sdk)
  y [§4 Python](#4-python-sdk) crean bundles firmados y los verifican; [Otros SDK](#other-sdks) da la instalación y las
  referencias de Go, Rust y WebAssembly. La verificación comprueba la integridad y las firmas; no establece la confianza
  en el principal, la admisión ni la autorización (véase [Admisión](../../../docs/ADMISSION.md)).
- **Verlo funcionar primero.** `dcp-ai demo` ([§1](#1-install-the-cli)) ejecuta un servidor MCP cuyas llamadas a
  herramientas dejan recibos firmados, y los verifica. Los proyectos iniciales de los
  [atajos sin instalación](#zero-install-shortcuts) hacen lo mismo para LangChain, OpenAI y CrewAI, y el de Express
  verifica bundles. El playground es solo para explorar: sus firmas PQ están simuladas.
- **Ejecutar un verificador sin instalar un SDK.** La imagen Docker opcional del servidor de verificación de referencia,
  en los mismos atajos y en [Ejecutar los servicios de referencia](#run-the-reference-services), verifica bundles; no los
  crea.

Las versiones actuales de los paquetes están en [Versiones publicadas](../../../docs/README.md#published-versions).

---

<a id="prerequisites"></a>

## Requisitos previos

Según el SDK que uses:

- **Node.js** 18+ — para el SDK de TypeScript, la CLI, el paquete WASM y las integraciones `@dcp-ai/*`; la versión actual de LangChain.js (v1) de [QUICKSTART_LANGCHAIN.md](../../../docs/QUICKSTART_LANGCHAIN.md) necesita Node.js 22+
- **Python** 3.10+ — para el SDK de Python; el paquete independiente `agno-dcp` de [QUICKSTART_AGNO.md](../../../docs/QUICKSTART_AGNO.md) necesita 3.11+
- **Go** 1.26+ — para el SDK de Go desde la v2.15.0 y para el código fuente de `main` (la v2.14.0 y las versiones anteriores: 1.25+)
- **Rust** estable — para el crate de Rust

Solo necesitas el lenguaje con el que vayas a trabajar. Todos los SDK implementan el mismo formato de intercambio V2; los [vectores compartidos](../../../tests/interop/v2/) y la [matriz de interoperabilidad](../../../tools/interop-matrix/README.md) prueban la firma y la verificación entre SDK, y el README de cada SDK lista lo que le falta.

---

<a id="published-packages-and-this-guide"></a>

## Paquetes publicados y esta guía

Los ejemplos TypeScript usan `@dcp-ai/sdk` 2.5.0 publicado, el CLI npm es `@dcp-ai/cli` 2.2.0 y Python es `dcp-ai` 2.12.0 en PyPI. Véanse [npm](../../../docs/NPM_RELEASES.md), [Python](../../../docs/PYTHON_RELEASE.md) y [SECURITY.md](../../../SECURITY.md#supported-versions). Go y Rust se publican por separado. Para desarrollar desde el código fuente, utiliza:

```bash
git clone https://github.com/dcp-ai-protocol/dcp-ai.git
cd dcp-ai/sdks/typescript && npm install && npm run build                  # TypeScript SDK of main
cd ../../cli && npm install --no-save --package-lock=false --ignore-scripts --install-links ../sdks/typescript
pip install -e /path/to/dcp-ai/sdks/python                                  # Python SDK of main
```

Los comandos de registro de esta guía instalan las versiones publicadas.

---

<a id="zero-install-shortcuts"></a>

## Atajos sin instalación

Estos atajos usan paquetes e imágenes publicados, no `main`. El playground es una demo, y también lo son los proyectos iniciales anteriores a la versión 2.1.0 (límites más abajo); la imagen Docker ejecuta el servidor de verificación de referencia, que verifica bundles pero no los crea:

- **Playground interactivo:** https://docs.dcp-ai.org/playground/ — genera identidades, construye bundles y verifica firmas en el navegador.
- **Proyecto inicial con scaffold:** ejecuta `npm create @dcp-ai/langchain my-app` (o `/crewai`, `/openai`, `/express`) para generar un proyecto inicial.
- **Docker en una línea:** `docker run -p 3000:3000 ghcr.io/dcp-ai-protocol/dcp-ai/verification:latest` arranca el servidor de verificación de referencia sin clonar nada.

El [playground](../../../playground/README.md) es una demostración: sus firmas PQ están simuladas y su canonicalización y manejo de Merkle están simplificados, así que sus bundles no son evidencia para la verificación de los SDK. Las [plantillas iniciales](../../../templates/README.md) firman con claves reales desde la versión 2.1.0 de cada paquete `@dcp-ai/create-*` (aún sin publicar); las anteriores usan claves y firmas de relleno, y su plantilla de Express solo comprueba la estructura.

---

<a id="1-install-the-cli"></a>

## 1. Instalar la CLI

`@dcp-ai/cli` crea una identidad firmada, firma bundles con ella y los verifica ([guía de la CLI](../cli/README.md)). `init`, `sign` y `demo`, tal como se describen aquí, necesitan una copia del repositorio o la versión 2.3.0, que aún no está publicada: en la 2.2.0 y anteriores, `init` escribe claves simuladas y registros sin firmar ([Creación de agentes](AGENT_CREATION_AND_CERTIFICATION.md#identity-with-the-command-line)).

```bash
npm install -g @dcp-ai/cli
dcp-ai --version
```

Desde una copia del repositorio, `node /path/to/dcp-ai/cli/bin/dcp-ai.js` es el mismo comando, después de `npm install` en `cli/`. Mientras no se publique la 2.3.0, usa esta forma en los pasos siguientes; todavía muestra 2.2.0.

Para ver recibos firmados antes que nada, ejecuta la demo. Necesita Node.js 20 o posterior:

```bash
dcp-ai demo   # or: node /path/to/dcp-ai/cli/bin/dcp-ai.js demo
```

<a id="2-initialize-your-agent"></a>

## 2. Inicializar tu agente

```bash
dcp-ai init   # or: node /path/to/dcp-ai/cli/bin/dcp-ai.js init
```

Pregunta quién responde por el agente, y escribe:

| Archivo | Propósito |
|------|---------|
| `.dcp/config.json` | Tus respuestas |
| `.dcp/keys/ed25519_public.key`, `.dcp/keys/ed25519_secret.key` | Par de claves Ed25519 |
| `.dcp/keys/ml_dsa_65_public.key`, `.dcp/keys/ml_dsa_65_secret.key` | Par de claves ML-DSA-65 |
| `.dcp/identity.json` | El Responsible Principal Record, firmado con ambas claves |
| `.dcp/passport.json` | El Agent Passport, firmado con ambas claves |

Los archivos de las claves secretas solo los puedes leer tú (modo `0600`, que Windows no aplica) y no están cifrados. Un `.gitignore` dentro de `.dcp/keys/` deja la carpeta fuera de Git. Los dos registros llevan un solo nonce de sesión, así que una identidad sirve para una sesión.

---

<a id="3-typescript-sdk"></a>

## 3. SDK de TypeScript

Los ejemplos TypeScript siguientes funcionan con npm SDK 2.5.0 o con un checkout de desarrollo (véase [Paquetes publicados y esta guía](#published-packages-and-this-guide)).

Instala una de las dos:

- el SDK de `main`, compilado desde un checkout, para desarrollar el código fuente:

  ```bash
  npm install /path/to/dcp-ai/sdks/typescript
  ```

- o el SDK 2.5.0 publicado, que incluye estas correcciones y funciones:

  ```bash
  npm install @dcp-ai/sdk@^2.5.0
  ```

<a id="create-and-sign-a-bundle-v1--ed25519"></a>
<a id="create-and-sign-a-bundle-v1-ed25519"></a>

### Crear y firmar un bundle (V1 — Ed25519)

El RPR y el pasaporte se firman cada uno sobre el objeto sin su campo `signature`. `verifySignedBundle` comprueba la firma del bundle, sus hashes y la cadena; las firmas internas se comprueban aparte.

```typescript
import { BundleBuilder, generateKeypair, signBundle, signObject, verifyObject, verifySignedBundle } from '@dcp-ai/sdk';
import type { AgentPassport, ResponsiblePrincipalRecord } from '@dcp-ai/sdk';

const now = new Date().toISOString();
const principalKeys = generateKeypair();
const agentKeys = generateKeypair();

// Each artifact is signed over the object without its `signature` field.
const rprBody: Omit<ResponsiblePrincipalRecord, 'signature'> = {
  dcp_version: '1.0', human_id: 'human:example-001', legal_name: 'Example Principal',
  entity_type: 'natural_person', jurisdiction: 'ES', liability_mode: 'owner_responsible',
  override_rights: true, issued_at: now, expires_at: null, contact: null,
};
const rpr: ResponsiblePrincipalRecord = { ...rprBody, signature: signObject(rprBody, principalKeys.secretKeyB64) };

const passportBody: Omit<AgentPassport, 'signature'> = {
  dcp_version: '1.0', agent_id: 'agent:example-001', public_key: agentKeys.publicKeyB64,
  principal_binding_reference: rpr.human_id, capabilities: ['browse', 'api_call'],
  risk_tier: 'low', created_at: now, status: 'active',
};
const passport: AgentPassport = { ...passportBody, signature: signObject(passportBody, agentKeys.secretKeyB64) };

const bundle = new BundleBuilder()
  .responsiblePrincipalRecord(rpr)
  .agentPassport(passport)
  .intent({
    dcp_version: '1.0', intent_id: 'intent:example-001', agent_id: passport.agent_id, human_id: rpr.human_id,
    timestamp: now, action_type: 'api_call', target: { channel: 'api', domain: 'api.example.com' },
    data_classes: ['none'], estimated_impact: 'low', requires_consent: false,
  })
  .policyDecision({
    dcp_version: '1.0', intent_id: 'intent:example-001', decision: 'approve', risk_score: 0.05,
    reasons: ['low-impact call'], required_confirmation: null,
  })
  .createAuditEntry({
    dcp_version: '1.0', audit_id: 'audit:example-001', timestamp: now, agent_id: passport.agent_id,
    human_id: rpr.human_id, intent_id: 'intent:example-001', policy_decision: 'approved',
    outcome: 'call_completed', evidence: { tool: 'http', result_ref: null },
  })
  .build();

const signed = signBundle(bundle, { secretKeyB64: principalKeys.secretKeyB64, signerType: 'human', signerId: rpr.human_id });
console.log(verifySignedBundle(signed, principalKeys.publicKeyB64)); // { verified: true }

// The inner signatures, over the same objects without `signature`
console.log(verifyObject(rprBody, rpr.signature, principalKeys.publicKeyB64)); // true
console.log(verifyObject(passportBody, passport.signature, agentKeys.publicKeyB64)); // true
```

<a id="verify-a-bundle"></a>

### Verificar un bundle

```typescript
import { readFileSync } from 'node:fs';
import { getDefaultRegistry, registerDefaultProviders, verifySignedBundleV2 } from '@dcp-ai/sdk';

registerDefaultProviders();
const signedBundle = JSON.parse(readFileSync('bundle.signed.json', 'utf8'));
const result = await verifySignedBundleV2(signedBundle, getDefaultRegistry());
console.log(result.verified, result.errors);
```

<a id="v2--post-quantum-hybrid-signatures"></a>
<a id="v2-post-quantum-hybrid-signatures"></a>

### V2 — Firmas híbridas poscuánticas

Cada artefacto es un `SignedPayload` firmado en su contexto de separación de dominio con Ed25519 + ML-DSA-65; el principal firma el RPR y el manifiesto, y el agente, el pasaporte, la intención y la decisión de política.

```typescript
import {
  AlgorithmRegistry, BundleBuilderV2, DCP_CONTEXTS, Ed25519Provider, MlDsa65Provider, compositeSign,
  generateSessionNonce, preparePayload, sha256Hex, canonicalizeV2, signBundleV2, verifySignedBundleV2,
} from '@dcp-ai/sdk';
import type {
  AgentPassportV2, AuditEventV2, CompositeKeyPair, DcpContext, IntentV2, KeyEntry, PolicyDecisionV2,
  ResponsiblePrincipalRecordV2, SignedPayload,
} from '@dcp-ai/sdk';

const registry = new AlgorithmRegistry();
const ed25519 = new Ed25519Provider();
const mlDsa65 = new MlDsa65Provider();
registry.registerSigner(ed25519);
registry.registerSigner(mlDsa65);

async function hybridKeys(): Promise<CompositeKeyPair> {
  const c = await ed25519.generateKeypair();
  const p = await mlDsa65.generateKeypair();
  return {
    classical: { kid: c.kid, alg: 'ed25519', secretKeyB64: c.secretKeyB64, publicKeyB64: c.publicKeyB64 },
    pq: { kid: p.kid, alg: 'ml-dsa-65', secretKeyB64: p.secretKeyB64, publicKeyB64: p.publicKeyB64 },
  };
}
const keyEntries = (keys: CompositeKeyPair): KeyEntry[] => [keys.classical, keys.pq].map((k) => ({
  kid: k.kid, alg: k.alg, public_key_b64: k.publicKeyB64, created_at: '2026-01-01T00:00:00Z', expires_at: null, status: 'active',
}));
const sha256Of = (value: unknown) => `sha256:${sha256Hex(new TextEncoder().encode(canonicalizeV2(value)))}`;
async function signed<T>(payload: T, context: DcpContext, keys: CompositeKeyPair): Promise<SignedPayload<T>> {
  const { canonicalBytes, payloadHash } = preparePayload(payload);
  return { payload, payload_hash: payloadHash, composite_sig: await compositeSign(registry, context, canonicalBytes, keys) };
}

const principal = await hybridKeys();
const agent = await hybridKeys();
const nonce = generateSessionNonce();
const now = new Date().toISOString();

const rpr: ResponsiblePrincipalRecordV2 = {
  dcp_version: '2.0', human_id: 'human:example-001', session_nonce: nonce, legal_name: 'Example Principal',
  entity_type: 'natural_person', jurisdiction: 'ES', liability_mode: 'owner_responsible', override_rights: true,
  issued_at: now, expires_at: null, contact: null, binding_keys: keyEntries(principal),
};
const passport: AgentPassportV2 = {
  dcp_version: '2.0', agent_id: 'agent:example-001', session_nonce: nonce, keys: keyEntries(agent),
  principal_binding_reference: rpr.human_id, capabilities: ['browse', 'api_call'], risk_tier: 'low',
  created_at: now, status: 'active',
};
const intent: IntentV2 = {
  dcp_version: '2.0', intent_id: 'intent:example-001', session_nonce: nonce, agent_id: passport.agent_id,
  human_id: rpr.human_id, timestamp: now, action_type: 'api_call', target: { channel: 'api', domain: 'api.example.com' },
  data_classes: ['none'], estimated_impact: 'low', requires_consent: false,
};
const policy: PolicyDecisionV2 = {
  dcp_version: '2.0', intent_id: intent.intent_id, session_nonce: nonce, decision: 'approve', risk_score: 50,
  reasons: ['low-impact call'], required_confirmation: null, applied_policy_hash: sha256Of({ policy: 'default' }), timestamp: now,
};
const audit: AuditEventV2 = {
  dcp_version: '2.0', audit_id: 'audit:example-001', session_nonce: nonce, prev_hash: 'GENESIS', hash_alg: 'sha256',
  timestamp: now, agent_id: passport.agent_id, human_id: rpr.human_id, intent_id: intent.intent_id,
  intent_hash: sha256Of(intent), policy_decision: 'approved', outcome: 'call_completed',
  evidence: { tool: 'http', result_ref: null, evidence_hash: null }, pq_checkpoint_ref: null,
};

const bundle = new BundleBuilderV2(nonce)
  .responsiblePrincipalRecord(await signed(rpr, DCP_CONTEXTS.ResponsiblePrincipal, principal))
  .agentPassport(await signed(passport, DCP_CONTEXTS.AgentPassport, agent))
  .intent(await signed(intent, DCP_CONTEXTS.Intent, agent))
  .policyDecision(await signed(policy, DCP_CONTEXTS.PolicyDecision, agent))
  .addAuditEntry(audit)
  .build();

const signedBundle = await signBundleV2(bundle, { registry, signerType: 'human', signerId: rpr.human_id, keys: principal });
const result = await verifySignedBundleV2(signedBundle, registry);
console.log(result.verified, result.errors); // true []
```

---

<a id="4-python-sdk"></a>

## 4. SDK de Python

Instala una de las dos:

- un checkout para desarrollar el SDK:

  ```bash
  pip install -e /path/to/dcp-ai/sdks/python
  ```

- o la versión publicada 2.12.0, incluidas las correcciones y API descritas aquí:

  ```bash
  pip install "dcp-ai>=2.12.0,<3"
  ```

<a id="create-and-verify-a-bundle"></a>

### Crear y verificar un bundle

```python
from datetime import datetime, timezone

from dcp_ai import (
    AgentPassport,
    AuditEvidence,
    BundleBuilder,
    Intent,
    PolicyDecision,
    ResponsiblePrincipalRecord,
    generate_keypair,
    sign_bundle,
    sign_object,
    verify_object,
    verify_signed_bundle,
)

now = datetime.now(timezone.utc).isoformat()
principal_keys = generate_keypair()
agent_keys = generate_keypair()

# 1. The responsible principal, signed with the principal's key (the object without "signature")
rpr_body = {
    "dcp_version": "1.0", "human_id": "human:example-001", "legal_name": "Example Principal",
    "entity_type": "natural_person", "jurisdiction": "ES", "liability_mode": "owner_responsible",
    "override_rights": True, "issued_at": now, "expires_at": None, "contact": None,
}
rpr = {**rpr_body, "signature": sign_object(rpr_body, principal_keys["secret_key_b64"])}

# 2. The agent passport, signed with the agent's key (the object without "signature")
passport_body = {
    "dcp_version": "1.0", "agent_id": "agent:example-001", "public_key": agent_keys["public_key_b64"],
    "principal_binding_reference": "human:example-001", "capabilities": ["browse", "api_call"],
    "risk_tier": "low", "created_at": now, "status": "active",
}
passport = {**passport_body, "signature": sign_object(passport_body, agent_keys["secret_key_b64"])}

# 3. Intent, policy decision and one audit entry
intent = Intent(
    intent_id="intent:example-001", agent_id="agent:example-001", human_id="human:example-001",
    timestamp=now, action_type="api_call", target={"channel": "api", "domain": "api.example.com"},
    data_classes=["none"], estimated_impact="low", requires_consent=False,
)
policy = PolicyDecision(
    intent_id="intent:example-001", decision="approve", risk_score=0.05, reasons=["low-impact call"],
)
bundle = (
    BundleBuilder()
    .responsible_principal_record(ResponsiblePrincipalRecord(**rpr))
    .agent_passport(AgentPassport(**passport))
    .intent(intent)
    .policy_decision(policy)
    .create_audit_entry(
        audit_id="audit:example-001", timestamp=now, agent_id="agent:example-001",
        human_id="human:example-001", intent_id="intent:example-001", policy_decision="approved",
        outcome="call_completed", evidence=AuditEvidence(tool="http", result_ref=None),
    )
    .build()
)

# 4. Sign with the principal's key and verify against the principal's public key
signed = sign_bundle(bundle, principal_keys["secret_key_b64"])
print(verify_signed_bundle(signed, principal_keys["public_key_b64"]))  # {'verified': True}

# 5. The inner signatures, over the same objects without "signature"
print(verify_object(rpr_body, rpr["signature"], principal_keys["public_key_b64"]))  # True
print(verify_object(passport_body, passport["signature"], agent_keys["public_key_b64"]))  # True
```

Para bundles V2 en Python, véase [V2 Bundles](../../../sdks/python/README.md#v2-bundles).

---

<a id="5-security-tiers"></a>

## 5. Niveles de seguridad

DCP selecciona automáticamente un nivel de seguridad criptográfica según el perfil de riesgo de la intención:

| Nivel | Nombre | Modo de verificación | Intervalo de checkpoints PQ | Desencadenante |
|------|------|------------------|----------------------|---------|
| 0 | **Routine** | Solo clásico (Ed25519) | Cada 50 eventos | Ninguno de los desencadenantes siguientes |
| 1 | **Standard** | Híbrido preferido | Cada 10 eventos | Puntuación de riesgo 200–499, `estimated_impact: medium` |
| 2 | **Elevated** | Híbrido obligatorio | Cada evento | Puntuación de riesgo 500–799, datos personales, financieros o de salud, pagos, `estimated_impact: high`, valores desconocidos |
| 3 | **Maximum** | Híbrido obligatorio | Cada evento | Puntuación de riesgo ≥ 800, credenciales, datos de menores |

La puntuación de riesgo es el `risk_score` de la decisión de política (spec §14.2).

```typescript
import { computeSecurityTier, tierToVerificationMode } from '@dcp-ai/sdk';

const tier = computeSecurityTier(intent, policyDecision);
const mode = tierToVerificationMode(tier);
// tier: 'elevated', mode: 'hybrid_required'
```

---

<a id="6-telemetry--observability"></a>
<a id="6-telemetry-observability"></a>

## 6. Telemetría y observabilidad

```typescript
import { dcpTelemetry } from '@dcp-ai/sdk';

dcpTelemetry.init({
  serviceName: 'my-agent',
  enabled: true,
  exporterType: 'console', // or 'otlp'
});

// Automatic span tracking
const spanId = dcpTelemetry.startSpan('sign_bundle', { tier: 'elevated' });
// ... perform operation ...
dcpTelemetry.endSpan(spanId);

// Record metrics
dcpTelemetry.recordSignLatency(12.5, 'ed25519');

// Get summary
const summary = dcpTelemetry.getMetricsSummary();
console.log(summary.sign.p95); // p95 sign latency in ms
```

---

<a id="7-agent-to-agent-a2a-communication"></a>

## 7. Comunicación entre agentes (A2A)

> Estas funciones construyen los mensajes `A2A_HELLO` y `A2A_WELCOME` y cifran los mensajes de una sesión. No autentican a la contraparte, y verificar su bundle tampoco: [DCP-04 §3](../../../spec/DCP-04.md#3-handshake-protocol) está en revisión. Hay que establecer por otros medios quién es el interlocutor.

```typescript
import { createHello, createWelcome, createSession, encryptMessage } from '@dcp-ai/sdk';

// Agent A initiates
const hello = createHello(bundleA, kemPublicKeyB64, ['api_call'], 'standard');

// Agent B responds
const welcome = createWelcome(bundleB, kemPubB, kemCiphertextB64, 'standard');

// Establish encrypted session
const session = createSession(sessionId, sessionKey, 'agent-a', 'agent-b', 'standard');

// Send encrypted messages
const encrypted = encryptMessage(session, { action: 'transfer', amount: 100 });
```

---

<a id="other-sdks"></a>

## Otros SDK

### Go

```bash
go get github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2@v2.15.0
```

```go
import dcp "github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2/dcp"

canonical, _ := dcp.Canonicalize(map[string]string{"b": "2", "a": "1"})
// produces {"a":"1","b":"2"}
```

### Rust

```bash
cargo add dcp-ai@2.15.0
```

Los proveedores de ML-DSA-65, ML-KEM-768, SLH-DSA-192f y Ed25519 están en `dcp_ai::providers::*`. Consulta la [documentación del crate `dcp-ai` en docs.rs](https://docs.rs/dcp-ai) para ver toda la superficie.

<a id="webassembly-browser"></a>

### WebAssembly (navegador)

```bash
npm install @dcp-ai/wasm@^2.2.0   # the published version; for main, see the WASM SDK's Release status
```

Expone las primitivas del SDK de Rust a navegadores y a Node.js. En Node.js, `initDcp()` necesita el archivo `.wasm` como URL `data:`: véase [Inicialización](../../../sdks/wasm/README.md#initialization-browser-and-nodejs).

---

<a id="run-the-reference-services"></a>

## Ejecutar los servicios de referencia

Los cuatro servicios a los que hace referencia la especificación (servidor de verificación, anchor, registro de transparencia, registro de revocaciones) se distribuyen como imágenes Docker. Desde un directorio vacío:

```bash
docker run -d -p 3000:3000 ghcr.io/dcp-ai-protocol/dcp-ai/verification:latest
docker run -d -p 3001:3001 ghcr.io/dcp-ai-protocol/dcp-ai/anchor:latest
docker run -d -p 3002:3002 ghcr.io/dcp-ai-protocol/dcp-ai/transparency-log:latest
docker run -d -p 3003:3003 ghcr.io/dcp-ai-protocol/dcp-ai/revocation:latest
```

Para alojamiento gestionado, consulta las [configuraciones de Fly.io en `deploy/fly/`](../../../deploy/) y la [guía de despliegue](../../../deploy/README.md) para alternativas con Cloud Run, Railway o Compose.

---

<a id="next-steps"></a>

## Siguientes pasos

- **[Integración con LangChain](../../../docs/QUICKSTART_LANGCHAIN.md)** — Añade DCP a agentes de LangChain
- **[Integración con CrewAI](../../../docs/QUICKSTART_CREWAI.md)** — Añade DCP a equipos de CrewAI
- **[Integración con OpenAI](../../../docs/QUICKSTART_OPENAI.md)** — Añade DCP a las llamadas a funciones de OpenAI
- **[Middleware de Express](../../../docs/QUICKSTART_EXPRESS.md)** — Verifica bundles DCP en API de Express
- **[Referencia de la API](../../../docs/API_REFERENCE.md)** — Documentación completa del SDK
- **[Especificación del protocolo](../../../spec/)** — Especificación completa de DCP v2.0
- **[Modelo de seguridad](../../../docs/SECURITY_MODEL.md)** — Modelo de amenazas y arquitectura de seguridad
- **[Guía del operador](../../../docs/OPERATOR_GUIDE.md)** — Ejecutar servicios de verificación y anclaje en producción
