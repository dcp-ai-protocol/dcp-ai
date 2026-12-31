<sub>[English](../../../../sdks/go/README.md) · [中文](../../../zh-CN/sdks/go/README.md) · **Español** · [日本語](../../../ja/sdks/go/README.md) · [Português](../../../pt-BR/sdks/go/README.md)</sub>

<a id="dcp-ai-go-go-sdk"></a>

<a id="dcp-ai-go--go-sdk"></a>

# dcp-ai-go — SDK de Go

**Publicación Go (26/10/2026).** El SDK Go `v2.11.0` está disponible desde la etiqueta `sdks/go/v2.11.0`, incluidas las correcciones del verificador, admisión y API experimentales opt-in. La publicación Rust sigue siendo independiente. Véase [Go v2.11.0](../../../../docs/GO_RELEASE.md).

> Traducción informativa del [README en inglés](../../../../sdks/go/README.md), actualizada el 31/12/2026. Los identificadores y los bloques de código, incluidos sus comentarios, se conservan en el idioma original para mantener los ejemplos verificados.

SDK oficial de Go para el Digital Citizenship Protocol (DCP) v1.0 y v2.0. Admite Ed25519, ML-DSA-65, SLH-DSA-192f, ML-KEM-768, firmas compuestas, cadenas de hash duales y verificación de bundles.

La verificación comprueba integridad y firmas; no establece confianza en el principal, admisión ni autorización para actuar. El verificador V2 comprueba la cadena de auditoría primaria y, desde la v2.11.1, los enlaces, hashes de intención y raíz Merkle secundarios SHA3-256 opcionales que estén presentes (los ausentes no se exigen); la versión v2.11.0 no comprueba los campos secundarios. Consulta [la limitación documentada del verificador](../../../../docs/STORAGE_AND_ANCHORING.md#dual-hash-chains) y usa las API de admisión descritas más abajo cuando se requiera confianza.

<a id="installation"></a>

## Instalación

**Requiere:** Go 1.26+ desde la v2.15.0, y para el código fuente de `main`. La v2.14.0 y las versiones anteriores necesitan Go 1.25+.

**SDK Go.** Desde la v2.11.0, este SDK incluye las correcciones del verificador, confianza en el principal y `strict-v1`, cadenas de delegación, ventana de recepción A2A y API experimentales opt-in de `dcp-jcs-v2`. La etiqueta del módulo de la v2.11.0 es `sdks/go/v2.11.0`; la ruta de importación conserva `/v2`. Los cambios siguen registrados en el [historial](../../../../CHANGELOG.md#unreleased).

**SDK Go v2.11.1.** Esta versión también verifica los campos secundarios SHA3-256 de [VERIFICATION.md V2-11](../../../../spec/VERIFICATION.md#step-v2-11-verify-dual-hash-audit-chain-if-present) cuando están presentes: `audit_merkle_root_secondary`, cada `prev_hash_secondary` y cada `intent_hash_secondary`. Los campos ausentes no se exigen, así que un bundle verificado puede no tener una cadena secundaria completa; un campo presente que sea `null`, no sea una cadena o sea incoherente se rechaza. No cambian las API, los campos de resultado, `dcp-jcs-v1` ni el tratamiento de `hash_alg`. La versión v2.11.0 no comprueba estos campos.

**SDK Go v2.13.0.** Publicada el 05/11/2026 mediante la etiqueta `sdks/go/v2.13.0`. La v2.12.0 preparada el 30/10/2026 nunca se etiquetó y queda sustituida. Frente a v2.11.1:

- **Validación de esquemas V2-2.** `v2.VerifySignedBundleV2` y sus variantes validan el sobre del bundle firmado y los cuatro payloads contra `schemas/v2` antes de cualquier comprobación de hash, clave o firma. Los bundles inválidos por esquema que antes se aceptaban ahora fallan con diagnósticos `schema: <pointer> <keyword>`.
- **`v2.VerifyPayloadHash`** es `true` solo para `"sha256:"` seguido del SHA-256 del payload canónico, tal como lo escribe `SignPayload`; un digest sin prefijo, que antes se aceptaba, es `false`.
- **`v2.RawAuditEventV2`** (nuevo) conserva una entrada de auditoría recibida tal como se decodificó, de modo que cada miembro conserva su presencia y su valor `null`.
- **Mandatos.** `v2.VerifyMandateValidity` aplica un único contrato y `v2.VerifyMandateValidityAt` (nuevo) recibe el instante de verificación; una fecha ausente o mal formada, que antes se aceptaba, es inválida. `v2.VerifyMandateChain` lee todos los instantes de la misma manera y rechaza un mandato raíz que repite un dominio.

En la v2.13.0, `SDKVersion` es `2.13.0`. No cambian el formato de transmisión, las firmas, los perfiles, `dcp-jcs-v1` ni las API experimentales de activación explícita `dcp-jcs-v2`. Véase el [registro de cambios](../../../../CHANGELOG.md#unreleased). El README del módulo de la v2.13.0 es el que se preparó antes de su publicación y dice «prepared, not published»; un módulo publicado no puede cambiar.

**SDK Go v2.14.0.** Publicada el 09/11/2026 mediante la etiqueta `sdks/go/v2.14.0`. Frente a v2.13.0:

- **Añadido (activación explícita).** `v2.AdmitDelegatedBundleV2`, `v2.AdmitSignedBundleV2FromBytes`, `v2.CreateMandateAcknowledgment` y `v2.EvaluateDelegationActivationV2`; ningún valor predeterminado las llama (véase [ADMISSION.md](../../docs/ADMISSION.md#delegation-bytes-and-acknowledgments-opt-in)).
- **Cambio de aceptación: Ed25519 P-ED-1.** La verificación de objetos V1 y el proveedor Ed25519 V2 predeterminado rechazan además una clave pública o una R que no sea una codificación canónica o que sea de orden divisor de 8. Conserva la evidencia que falla tal como está; vuelve a firmar con la misma clave si cumple P-ED-1, rota una clave pública no canónica y sustituye una clave de orden pequeño.
- **SLH-DSA-192f.** El proveedor lee claves secretas y públicas sin pánico; una entrada de tamaño incorrecto da un error o un rechazo.

En la v2.14.0, `SDKVersion` es `2.14.0`. No cambian el formato de transmisión, las firmas, los perfiles, `dcp-jcs-v1` ni las API experimentales de activación explícita `dcp-jcs-v2`.

**SDK Go v2.15.0.** Publicada el 30/11/2026 mediante la etiqueta `sdks/go/v2.15.0`. Frente a v2.14.0:

- **Exige Go 1.26 o posterior.** `go.mod` declara `go 1.26.0` y OpenTelemetry Go v1.47.0 para `otel`, `otel/metric`, `otel/sdk`, `otel/sdk/metric` y `otel/trace` (los exportadores OTLP HTTP siguen en v1.46.0). La v1.47.0 corrige [GHSA-q7gw-24fr-5p69](https://github.com/advisories/GHSA-q7gw-24fr-5p69) (CVE-2026-128085); el SDK compila estos módulos solo en el puente de telemetría opcional (etiqueta de compilación `otlp`).
- **Añadido (activación explícita): autorización multiparte bajo el perfil `mpa-v1`.** `v2.EvaluateMultiPartyAuthorization`, `v2.NewMultiPartyPolicyStore`, `v2.NewMultiPartyRequest`, `v2.CreatePartyAuthorization`, `v2.BuildMultiPartyAuthorization` y `v2.CheckMultiPartyAuthorizationStructure`; ningún valor predeterminado las llama (véase [spec/profiles/multi-party](../../spec/profiles/multi-party/README.md)).
- **Corrección y cambio de aceptación: registros de rotación de claves.** `v2.VerifyKeyRotation` solo toma cada clave si está en base64 canónico y el kid firmado se deriva de ella, y el `new_key` del registro solo si es la clave verificada; cada proveedor que recibe debe ser el del algoritmo de su firma, y `v2.CreateKeyRotation` rechaza un algoritmo de la clave nueva que no sea el del proveedor nuevo. En la v2.14.0 y anteriores, un registro cuyo `new_key` se hubiera sustituido por otra clave, con una prueba de posesión firmada por esa clave, se verificaba. Un registro cuyos kid no se derivan de sus claves, o cuyo `new_key` falta o no es la clave verificada, deja de ser válido; los registros creados con `v2.CreateKeyRotation` con los kid derivados de las claves no cambian.
- **Obsoleto: `v2.VerifyMultiPartyAuthorization`.** Conserva sus parámetros y su resultado: comprueba la forma de un registro y no verifica ninguna firma.

En la v2.15.0, `SDKVersion` es `2.15.0`. No cambian el formato de transmisión, las firmas, los perfiles existentes, `dcp-jcs-v1` ni las API experimentales de activación explícita `dcp-jcs-v2`.

**SDK Go v2.16.0.** Publicada el 31/12/2026 mediante la etiqueta `sdks/go/v2.16.0` ([versiones publicadas](../../../../docs/README.md#published-versions)). Frente a v2.15.0:

- **Cambio de comportamiento: una sesión caduca por defecto.** Sin un `session_expires_at` en el manifiesto, `v2.SignBundleV2` escribe ahora la hora de la firma más la duración por defecto del nivel de seguridad del bundle: 24 horas en `routine`, 4 horas en `standard`, 1 hora en `elevated` y 15 minutos en `maximum`. Después, un verificador rechaza el bundle; antes no tenía fin. Para firmar evidencia que se verifica más tarde, como un recibo, pide que no caduque: `v2.WithoutSessionExpiry()`. Los bundles ya emitidos se verifican como antes. `v2.SignBundleV2` admite ahora opciones, así que un valor de función de su tipo anterior ya no encaja.
- **Cambio de aceptación: enteros más allá de ±(2^53 − 1).** `v2.CanonicalizeV2` y los verificadores los rechazan, como rechazan un número con decimales ([fe de erratas 1](../../../../spec/CANONICALIZATION_PROFILE.md#8-errata) de `dcp-jcs-v1`). Cada lenguaje leía un entero así a su manera, de modo que una firma hecha con un SDK podía fallar en otro. Un artefacto firmado antes con un entero así deja de verificarse; lleva los enteros mayores como cadenas decimales. No cambia ningún otro byte canónico.
- **Cambio de aceptación: cadenas de mandatos.** `v2.VerifyMandateChain` rechaza una cadena en la que un mandato, su `sub_delegation` o una entrada de `authority_scope` tiene un miembro que el esquema no define. Antes se ignoraba, así que un límite escrito con otro nombre no obligaba a nadie. Las cadenas que siguen el esquema no cambian.
- **Cambio de comportamiento: un nivel desconocido.** `v2.GenerateSessionExpiry` le da la duración de `elevated` (3600 s) en lugar de 14400 s.
- **Cambio de comportamiento: la vinculación de audiencia necesita `verifier_id`.** Con `require_audience_binding` y sin `verifier_id`, una política de verificación aceptaba un bundle vinculado a cualquier verificador. Ahora los verificadores responden que el bundle no está verificado, con ese error.
- **Cambio de aceptación: secretos de revocación de emergencia.** `v2.VerifyEmergencyRevocationSecret` solo admite los 64 caracteres hexadecimales en minúscula que escribe el generador; antes admitía también otras formas de escribir el mismo secreto.
- **Corregido: longitudes incorrectas.** `MlKem768Provider.Decapsulate` devuelve un error con un texto cifrado que no mide 1088 bytes, y `SignObject` con una clave secreta que no mide 64 bytes. `v2.DecryptMessage` devuelve un error con un mensaje cuyo `iv` no mide 12 bytes. Antes, las tres terminaban en un panic.
- **Corregido: un secreto de cambio de clave dentro de un búfer mayor.** `v2.DeriveRekeyedSessionKey` ya no escribe detrás del secreto en el búfer de quien la llama. La clave derivada es la misma.
- **Dependencias.** OpenTelemetry Go v1.48.0 corrige [GHSA-49pp-h3pg-v763](https://github.com/advisories/GHSA-49pp-h3pg-v763), [GHSA-fjhj-hvgg-j937](https://github.com/advisories/GHSA-fjhj-hvgg-j937) y [GHSA-g3pw-h497-xqr9](https://github.com/advisories/GHSA-g3pw-h497-xqr9) (todas de gravedad media) en los exportadores OTLP HTTP, que el SDK compila solo con la etiqueta de compilación `otlp`; `golang.org/x/crypto` pasa a v0.59.0. La versión mínima de Go sigue siendo la 1.26.

`SDKVersion` es `2.16.0`. No cambian el formato de transmisión, las firmas, los perfiles existentes ni las API experimentales de activación explícita `dcp-jcs-v2`.

```bash
go get github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2@v2.16.0
```

Actualizar desde v2.10.0 hace más estricta la verificación: puede rechazarse evidencia malformada o inconsistente antes aceptada. Las longitudes inválidas de clave pública V1 devuelven un error en lugar de provocar un panic. Conserva la evidencia histórica. `dcp-jcs-v1` sigue siendo el predeterminado normativo; las API candidatas siguen experimentales y opt-in. La admisión requiere configurar confianza por el operador y no autoriza acciones.

Solo para desarrollar desde el código fuente:

```bash
go mod edit -replace github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2=/path/to/dcp-ai/sdks/go
```

<a id="features"></a>

## Funciones

| Función | V1 | V2 |
|---------|----|----|
| Firmas Ed25519 | Sí | Sí |
| ML-DSA-65 (FIPS 204) | — | Sí |
| SLH-DSA-192f (FIPS 205) | — | Sí |
| ML-KEM-768 (FIPS 203) | — | Sí |
| Firmas compuestas (PQ sobre clásica) | — | Sí |
| Separación de dominios | — | Sí |
| Hash dual (SHA-256 + SHA3-256) | — | Sí |
| Verificación de bundles | Sí | Sí |
| Admisión: conjunto de confianza del principal y perfil `strict-v1` (spec/profiles/admission) | — | Sí |
| Construcción y firma de bundles | — | Sí |
| Cálculo del nivel de seguridad | — | Sí |
| Prueba de posesión | — | Sí |
| Rotación de claves | — | Sí |
| Descubrimiento A2A DCP-04, handshake y sesión AES-256-GCM (biblioteca estándar; uso concurrente seguro, cada mensaje se acepta una sola vez dentro de la ventana); no autentica a la contraparte: [DCP-04 §3](../../../../spec/DCP-04.md#3-handshake-protocol) está en revisión | — | Sí |
| Revisión 2 del handshake de DCP-04 (`dcp-a2a/r2`, una propuesta): `NewA2AR2Initiator`, `NewA2AR2Responder` y `*A2AR2Session`. Autentica a ambos agentes y tiene su propia capa de registros AES-256-GCM. Código fuente en `main`, no está en ninguna versión publicada ([API](../../../../docs/API_REFERENCE.md#a2a-handshake-r2)) | — | Sí |
| Ciclo de vida de agentes DCP-05 (puesta en servicio / vitalidad / retirada de servicio) | — | Sí |
| Sucesión digital DCP-06 (testamento, transferencia de memoria, ceremonia) | — | Sí |
| Resolución de disputas, arbitraje y jurisprudencia DCP-07 | — | Sí |
| Derechos, obligaciones y cumplimiento DCP-08 | — | Sí |
| Delegación DCP-09 y cadenas de delegación verificables (`CreateSubMandate`, `VerifyMandateChain`), umbral de consciencia y espejo del principal | — | Sí |
| Funciones auxiliares del nonce de sesión, revocación de emergencia | — | Sí |
| Checkpoints PQ diferidos y `PQCheckpointManager` | — | Sí |
| RPR cegado y funciones auxiliares de avisos sobre algoritmos | — | Sí |
| Autorización multiparte bajo el perfil `mpa-v1` (`EvaluateMultiPartyAuthorization`, spec/profiles/multi-party) | — | Sí (v2.15.0). Las versiones anteriores solo tienen la comprobación de la estructura (`VerifyMultiPartyAuthorization`), que no verifica ninguna firma |
| Códigos de error canónicos (38 compartidos entre todos los SDK) y `DetectWireFormat` | — | Sí |
| Exportador OpenTelemetry / OTLP (etiqueta de compilación `otlp`) | — | Sí |
| Candidato de canonicalización `dcp-jcs-v2` (ingreso, router, verificador de bytes, productores) | — | Experimental y de activación explícita; no normativo |

<a id="quickstart-v1"></a>

<a id="quickstart--v1"></a>

## Inicio rápido — V1

```go
package main

import (
    "fmt"
    "github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2/dcp"
)

func main() {
    keys, _ := dcp.GenerateKeypair()
    obj := map[string]interface{}{"agent_id": "agent-001", "action": "api_call"}
    sig, _ := dcp.SignObject(obj, keys.SecretKeyB64)
    ok, _ := dcp.VerifyObject(obj, sig, keys.PublicKeyB64)
    fmt.Println("Verified:", ok) // true
}
```

<a id="quickstart-v2"></a>

<a id="quickstart--v2"></a>

## Inicio rápido — V2

```go
package main

import (
    "encoding/json"
    "fmt"

    v2 "github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2/dcp/v2"
    "github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2/dcp/providers"
)

func main() {
    // Set up algorithm registry
    reg := v2.NewAlgorithmRegistry()
    reg.RegisterSigner(&providers.Ed25519Provider{})
    reg.RegisterSigner(&providers.MlDsa65Provider{})
    reg.RegisterKem(&providers.MlKem768Provider{})

    // Generate keypairs (here one pair signs for both the principal and the agent)
    edKeys, _ := (&providers.Ed25519Provider{}).GenerateKeypair()
    pqKeys, _ := (&providers.MlDsa65Provider{}).GenerateKeypair()
    classicalKey := v2.CompositeKeyInfo{Kid: edKeys.Kid, Alg: "ed25519", SecretKeyB64: edKeys.SecretKeyB64, PublicKeyB64: edKeys.PublicKeyB64}
    pqKey := v2.CompositeKeyInfo{Kid: pqKeys.Kid, Alg: "ml-dsa-65", SecretKeyB64: pqKeys.SecretKeyB64, PublicKeyB64: pqKeys.PublicKeyB64}
    keys := []interface{}{
        map[string]interface{}{"kid": edKeys.Kid, "alg": "ed25519", "public_key_b64": edKeys.PublicKeyB64, "status": "active"},
        map[string]interface{}{"kid": pqKeys.Kid, "alg": "ml-dsa-65", "public_key_b64": pqKeys.PublicKeyB64, "status": "active"},
    }

    // Sign each artifact under its own context (Ed25519 + ML-DSA-65)
    sign := func(context string, payload map[string]interface{}) v2.SignedPayload {
        sp, _ := v2.SignPayload(reg, context, payload, classicalKey, &pqKey)
        return sp
    }

    // Build a V2 bundle from the signed artifacts
    nonce := v2.GenerateSessionNonce()
    bundle, _ := v2.BuildBundleV2(v2.BundleBuildInput{
        RPR:          sign(v2.CtxResponsiblePrincipal, map[string]interface{}{"human_id": "rpr:alice", "session_nonce": nonce, "binding_keys": keys}),
        Passport:     sign(v2.CtxAgentPassport, map[string]interface{}{"agent_id": "a-1", "session_nonce": nonce, "keys": keys, "status": "active", "principal_binding_reference": "rpr:alice"}),
        Intent:       sign(v2.CtxIntent, map[string]interface{}{"intent_id": "i-1", "session_nonce": nonce, "agent_id": "a-1", "human_id": "rpr:alice"}),
        Policy:       sign(v2.CtxPolicyDecision, map[string]interface{}{"intent_id": "i-1", "session_nonce": nonce, "risk_score": 200}),
        AuditEntries: []v2.AuditEventV2{},
        SessionNonce: nonce,
    })

    // Sign the manifest with a composite signature
    signed, _ := v2.SignBundleV2(reg, bundle, classicalKey, &pqKey)

    // Verify
    data, _ := json.Marshal(signed)
    result := v2.VerifySignedBundleV2(reg, data)
    fmt.Println("Verified:", result.Verified)
    fmt.Println("Classical:", result.ClassicalValid, "PQ:", result.PQValid)
}
```

<a id="security-tiers"></a>

### Niveles de seguridad

```go
// Fragment, inside a function: intentPayload and policyPayload are decoded V2 payloads.
tier := v2.ComputeSecurityTier(v2.SecurityTierInput{
    RiskScore:       600, // from the bundle's PolicyDecision, never the intent
    DataClasses:     []string{"financial_data"},
    ActionType:      "initiate_payment",
    EstimatedImpact: "high",
})
fmt.Println(tier.Tier)               // "elevated"
fmt.Println(tier.VerificationMode)   // "hybrid_required"
fmt.Println(tier.CheckpointInterval) // 1

// From decoded intent and PolicyDecision payloads (map[string]interface{}):
tier = v2.ComputeSecurityTier(v2.SecurityTierInputFromPayloads(intentPayload, policyPayload))
```

<a id="ml-kem-768-key-encapsulation"></a>

### Encapsulación de claves ML-KEM-768

```go
// Fragment, inside a function.
kem := &providers.MlKem768Provider{}
kp, _ := kem.GenerateKeypair()
result, _ := kem.Encapsulate(kp.PublicKeyB64)
sharedSecret, _ := kem.Decapsulate(result.CiphertextB64, kp.SecretKeyB64)
```

<a id="v2-api-reference"></a>

## Referencia de API V2

<a id="bundle-building-signing"></a>

<a id="bundle-building--signing"></a>

### Construcción y firma de bundles

| Función | Descripción |
|----------|-------------|
| `v2.SignPayload(reg, context, payload, classicalKey, pqKey)` | Firma un artefacto y lo convierte en un `SignedPayload` (firma compuesta, o solo clásica cuando `pqKey` es nil) |
| `v2.PreparePayload(payload)` | Devuelve los bytes canónicos `dcp-jcs-v1` y su SHA-256 en hex en minúsculas, sin prefijo; el campo `payload_hash` es `"sha256:"` seguido de ese digest |
| `v2.VerifyPayloadHash(signed)` | `true` solo cuando `payload_hash` es exactamente `"sha256:"` seguido del SHA-256 del payload canónico; cualquier otro valor, incluido un digest sin prefijo, es `false`. Solo comprueba la consistencia del hash, no la firma, las claves, la política ni la admisión. Desde la v2.13.0: v2.11.1 compara el digest sin prefijo, así que rechaza la salida de `SignPayload` y acepta la forma sin prefijo |
| `v2.BuildBundleV2(input)` | Ensambla un bundle V2 a partir de artefactos firmados, con hashes del manifiesto y raíces Merkle duales |
| `v2.SignBundleV2(reg, bundle, classicalKey, pqKey, opts...)` | Firma un bundle con una firma compuesta o solo clásica; el firmante es el principal del bundle (`signer.id` = `human_id` de la RPR). Desde la v2.16.0, un manifiesto sin `SessionExpiresAt` recibe el momento de la firma más la duración predeterminada del nivel de seguridad del bundle, tal como lo calcula el verificador a partir de la intención y de la decisión de política (86400 s routine, 14400 s standard, 3600 s elevated, 900 s maximum), y `SessionIssuedAt`, el momento de la firma; una caducidad que ya esté en el manifiesto se conserva; `v2.WithoutSessionExpiry()` firma sin ella. Con `strict-v1` (300 s como máximo), fija tú mismo `SessionExpiresAt`. El bundle de quien llama no se modifica |
| `v2.VerifySignedBundleV2(reg, jsonBytes)` | Verificación de bundles V2 (estructura, hashes, firmas, cadena de auditoría primaria) bajo `DefaultVerifierPolicy`, aplicando el más estricto entre el modo de la política y el modo del nivel de seguridad (especificación §14.3); informa `ResolvedTier` y `VerificationMode` |
| `v2.VerifySignedBundleV2WithPolicy(reg, jsonBytes, policy)` | Lo mismo con tu propia `VerifierPolicy`; solo `DefaultMode`, `RiskOverrides`, `AcceptedClassicalAlgs`, `AcceptedPQAlgs`, `AllowV1Bundles` (aquí nunca se verifica un bundle V1), `MaxSessionDurationSeconds`, `RequireSessionExpiry`, `RequireAudienceBinding`, `VerifierID` y los campos de la fase 3 (`AdvisoryRejectedAlgs`, `WarnClassicalOnlyDeprecated`, `AllowClassicalFallbackDisable`, como en TypeScript) pueden diferir de `DefaultVerifierPolicy()`; cualquier otro cambio hace fallar la verificación |
| `v2.VerifySignedBundleV2At(reg, jsonBytes, policy, now)` | Lo mismo en el instante `now`: la ventana de sesión, la caducidad de la RPR y la de las claves se comparan con ese instante, con precisión de milisegundos. Las dos funciones anteriores la llaman con `time.Now()` |

**Validación de esquemas (V2-2; desde la v2.13.0).** `v2.VerifySignedBundleV2`, `…WithPolicy` y `…At` validan primero el sobre del bundle firmado y los cuatro payloads contra `schemas/v2`, después de las comprobaciones de política y reloj y antes de que el verificador compruebe el manifiesto, los hashes de los payloads, las claves y las firmas; `v2.AdmitSignedBundleV2`, que verifica primero, y el verificador experimental del candidato pasan por la misma puerta, mientras que `v2.EvaluateAdmissionV2` recibe un resultado anterior y no la ejecuta. Un bundle que falla devuelve `verified: false` con errores `schema: <JSON pointer> <keyword>[ <member>]` (como mucho 16, y luego `schema: further errors not listed`) y sin detalles criptográficos. Los miembros desconocidos de los objetos cerrados se rechazan; en los objetos abiertos, como el `target` del intent, los miembros declarados conservan sus restricciones y solo los adicionales quedan sin inspeccionar. `session_issued_at` y `session_expires_at` del manifiesto deben ser cadenas cuando están presentes, no `null`. `date-time` sigue la comprobación de ajv-formats 3.0.1 del verificador de referencia, que no es RFC 3339 estricto. Una raíz que no es un objeto JSON sigue siendo el error de parseo histórico, antes de V2-2. **Cambio de aceptación:** los bundles inválidos por esquema que antes verificaban ahora se rechazan. No hay ninguna API solo de esquema. Véase el [mapa de cobertura](../../docs/conformance/SECURITY_COVERAGE.md#schema-and-cryptographic-api-boundary).

Cada resultado enumera en `SignerKeys` (JSON `signer_keys`), para cada firma compuesta comprobada (`bundle`, los cuatro artefactos y cada `pq_checkpoints[<id>]`), la entrada de clave que el verificador resolvió para cada componente (`classical`, `pq`) y si ese componente se verificó.

**Structs tipados y bundles recibidos.** `AuditEventV2`, `CitizenshipBundleV2` y `SignedBundleV2` sirven para producir bundles. En la evidencia de auditoría, estos structs pierden los miembros con `null` explícito y los miembros no reconocidos (distintos de `tool`, `result_ref` y `evidence_hash`); los miembros reconocidos con valor de cadena y un objeto `evidence` vacío conservan sus valores. En la propia entrada se pierden un `prev_hash_secondary` o un `intent_hash_secondary` con `null` o vacíos y cualquier miembro desconocido, y un `pq_checkpoint_ref` ausente pasa a ser `null`. Esas pérdidas de miembros cambian la evidencia canónica y pueden invalidar la cadena `prev_hash` o la raíz Merkle de auditoría. Estos structs no son una representación sin pérdidas para reenviar evidencia firmada. Para conservar una entrada de auditoría recibida, usa `v2.RawAuditEventV2` (desde la v2.13.0): guarda los bytes literales de la entrada, copiados al entrar y al salir, que `Bytes()` y `MarshalJSON()` llamados directamente devuelven tal cual (un `json.Marshal` que lo envuelva puede compactar espacios y escapar `<`, `>`, `&`, U+2028 y U+2029 sin cambiar el valor decodificado), así que cada miembro conserva su presencia y su `null`, también los desconocidos; solo rechaza lo que no es exactamente un objeto JSON (incluido `null`), nunca repara ni vuelve a firmar, y conserva la evidencia inválida tal cual, para que un verificador la rechace por el mismo motivo. Comprueba siempre el error de `json.Unmarshal`: si falla, un `RawAuditEventV2` conserva su contenido anterior, que no describe la entrada fallida. Léelo desde varias goroutines solo mientras ningún `UnmarshalJSON` se ejecute sobre él. El valor cero no contiene ninguna entrada: `MarshalJSON()` y `Typed()` devuelven error y `Bytes()` devuelve `nil`; un `*RawAuditEventV2` nil lo codifica `encoding/json` como `null` por sí mismo, sin llamar a `MarshalJSON`. `Typed()` es una vista con pérdidas para leer campos. Para conservar un bundle recibido, conserva los bytes recibidos y verifica esos bytes: las funciones de verificación de arriba reciben bytes. No repares, recalcules ni vuelvas a firmar automáticamente la evidencia recibida para que verifique; una migración explícita es un paso aparte que conserva el original.

<a id="admission-principal-trust-and-strict-v1-unreleased"></a>

<a id="admission-principal-trust-and-strict-v1"></a>

### Admisión: confianza en el principal y strict-v1

Un bundle verificado demuestra integridad y firma, no quién es el principal. La admisión ([spec/profiles/admission](../../../../spec/profiles/admission/README.md)) añade, sobre la verificación, un conjunto de confianza del operador que fija las claves de cada principal y el perfil `strict-v1` fijado por el operador (firmas híbridas para todos los niveles, destinatario firmado, sesión firmada de como máximo 300 s e instantánea de revocación de como máximo 300 s de antigüedad). No realiza E/S de red ni autoriza jamás una acción: `ActionAuthorized` siempre es `false`.

| Función | Descripción |
|----------|-------------|
| `v2.NewPrincipalTrustStore(json)` | Valida un conjunto de confianza (`schemas/v2/principal_trust_set.schema.json`) |
| `v2.ResolveStrictV1Profile(json)` | Valida una configuración strict-v1 (`schemas/v2/admission_profile.schema.json`); los getters del perfil (`VerifierPolicy()`, `VerifierID()`, `MaxSessionDurationSeconds()`, `MaxRevocationAgeSeconds()`) devuelven copias |
| `v2.RevocationSubjects(json, verification)` | El `agent_id` del pasaporte y el kid de cada clave de firmante verificada, ordenados: los sujetos que debe cubrir la instantánea de revocación |
| `v2.EvaluateAdmissionV2(json, verification, v2.AdmissionOptions{...})` | Evalúa la admisión a partir del resultado del verificador en `Now`, sin criptografía |
| `v2.AdmitSignedBundleV2(reg, json, v2.AdmitOptions{...})` | Verifica (bajo la política del perfil, o `Policy` cuando no hay perfil) y evalúa |

Un conjunto de confianza o perfil que no pueda cargarse, un perfil sin conjunto de confianza o un perfil acompañado de una `Policy` del llamador devuelve un `*v2.AdmissionConfigError` cuyo `Code` es uno de los códigos `CONFIG_*`. Un `AdmissionResult` tiene `Verified`, `Verification`, `PrincipalTrust`, `Profile`, `ProfileCompliance`, `Admitted`, `ActionAuthorized`, `RecordedDecision`, `TrustSetVersion` y `Errors` (`{Code, Message}`), con los nombres de campo de la especificación en su forma JSON. Continúa solo cuando `Admitted` sea true.

```go
// Fragment, inside a function: trustSetJSON, signedBundleJSON, reg (the algorithm registry) and lookupRevocation come from your application.
trust, err := v2.NewPrincipalTrustStore(trustSetJSON) // operator configuration, never the bundle
if err != nil {
    log.Fatal(err) // *v2.AdmissionConfigError
}
profile, err := v2.ResolveStrictV1Profile([]byte(`{"profile":"strict-v1","verifier_id":"api.acme.example"}`))
if err != nil {
    log.Fatal(err)
}

now := time.Now()
verification := v2.VerifySignedBundleV2At(reg, signedBundleJSON, profile.VerifierPolicy(), now)
subjects := v2.RevocationSubjects(signedBundleJSON, verification)
snapshot := lookupRevocation(subjects) // your source: a JSON snapshot, or nil when it cannot answer

result, err := v2.EvaluateAdmissionV2(signedBundleJSON, verification, v2.AdmissionOptions{
    Profile: profile, Trust: trust, Revocation: snapshot, Now: now,
})
if err != nil {
    log.Fatal(err)
}
if !result.Admitted {
    for _, e := range result.Errors {
        fmt.Println(e.Code, e.Message) // e.g. TRUST_PRINCIPAL_UNKNOWN, REVOCATION_STALE
    }
}
```

<a id="security-tiers_1"></a>

<a id="security-tiers-1"></a>

### Niveles de seguridad

| Función | Descripción |
|----------|-------------|
| `v2.ComputeSecurityTier(input)` | Calcula el nivel de seguridad adaptativo (routine/standard/elevated/maximum), su modo de verificación y el intervalo de checkpoints (especificación §14.2); los valores desconocidos adoptan conservadoramente `elevated` |
| `v2.SecurityTierInputFromPayloads(intent, policyDecision)` | Construye la entrada del nivel a partir de los payloads decodificados de intención y PolicyDecision (`risk_score` procede de PolicyDecision; si falta o no es un entero entre 0 y 1000, pasa a ser `RiskScore: -1`, que indica valor desconocido) |
| `v2.EffectiveVerificationMode(policyMode, tier)` | El más estricto entre el modo de la política y el del nivel; `pq_only` permanece como `pq_only` |

<a id="delegation-chains-dcp-09-35-unreleased"></a>

<a id="delegation-chains-dcp-09-35"></a>

### Cadenas de delegación (DCP-09 §3.5)

| Función | Descripción |
|----------|-------------|
| `v2.CreateDelegationMandate(reg, humanClassical, humanPQ, params)` | Mandato raíz firmado por la persona; `SubDelegation` y `MinimumSecurityTier` son opcionales |
| `v2.CreateSubMandate(reg, delegatorClassical, delegatorPQ, parent, v2.SubMandateParams{...})` | Submandato firmado por el agente del mandato padre bajo el contexto `DCP-AI.v2.SubMandate` |
| `v2.VerifyMandateValidity(mandate, revokedIDs)` / `v2.VerifyMandateValidityAt(mandate, revokedIDs, now)` | El `mandate_id`, la revocación local y la ventana de validez de un mandato en `now` (instantes RFC 3339 en milisegundos, con los dos límites incluidos); una ventana ausente, malformada o invertida no es válida. No comprueba firma, ámbito ni cadena, y no autoriza nada. Desde la v2.13.0. `…At` toma `now` tal como se da: el instante cero es el año 1, no la hora actual |
| `v2.VerifyMandateChain(reg, chain, revokedIDs, v2.MandateChainKeys{HumanKeys, AgentKeys}, now)` | Verifica la cadena sin conexión, empezando por la raíz (firmas hasta la persona, enlaces y profundidad, `sub_delegation`, vigencia anidada, restricción de acciones, `data_classes` y `limits`, nivel mínimo y revocación); devuelve `MandateChainResult{Valid, Errors, Depth, EffectiveTier}`. Los tiempos son instantes RFC 3339 en milisegundos; `now` se trunca al milisegundo y se compara como `time.Time`, y el instante cero es la hora actual (desde la v2.13.0). Un dominio repetido en el `authority_scope` de un mismo mandato, también en la raíz, hace rechazar la cadena; los dominios se comparan como cadenas exactas, sin plegado de mayúsculas, recorte ni normalización Unicode (desde la v2.13.0) |

`SecurityTierInput.MandateChainTier` toma el `EffectiveTier` de la cadena como un mínimo que solo puede elevar el nivel.

<a id="experimental-canonicalization-candidate-dcp-jcs-v2-opt-in-unreleased"></a>

<a id="experimental-canonicalization-candidate-dcp-jcs-v2-opt-in"></a>

### Experimental: candidato de canonicalización `dcp-jcs-v2` (activación explícita)

No es normativo ni está activo: `dcp-jcs-v1` sigue siendo el único perfil de canonicalización y no cambia ningún valor predeterminado, constructor, firmante ni verificador. Estas funciones están disponibles en v2.11.0 solo para llamadores que opten explícitamente por usarlas. Un bundle candidato verificado no otorga confianza ni admisión. Diseño y contrato: [`docs/proposals/canonicalization-candidate`](../../../../docs/proposals/canonicalization-candidate/README.md) (§15 ingreso, §16 router, §17 verificador, §18 productores).

| Función | Descripción |
|----------|-------------|
| `ExperimentalCandidateIngress(input []byte)` | `Accepted`, `Canonical`, `CanonicalSHA256`, o `Class` y `Offset` del rechazo |
| `NewExperimentalCandidateRouter(config)` | Enruta bytes: `reject`, `v1_path` o `candidate`; el decodificador histórico se identifica mediante el nombre cerrado `encoding_json` |
| `NewExperimentalCandidateVerifier(config)` y `VerifyAt(registry, input, policy, now)` | Verifica desde los bytes originales con como máximo un verificador |
| `ExperimentalCandidateSignPayload(registry, context, input, keys)` | Firma un artefacto a partir de `ExperimentalCandidateBytes(b)` o `ExperimentalCandidateHostValue(v)` (tipos exactos; se conserva `json.Number`) |
| `ExperimentalCandidateSignBundle(registry, parts, signer, options)` | Ensambla y firma un bundle cuyo manifiesto indica `dcp-jcs-v2` |
| `*ExperimentalCandidateProduceError`, `ErrExperimentalCandidateUsage` | Rechazo por el dominio o la forma de las entradas, antes de llamar a cualquier firmante; uso incorrecto de la API |

```go
package main

import (
    "fmt"

    "github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2/dcp/providers"
    v2 "github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2/dcp/v2"
)

func main() {
    // The ingress decides on the original bytes: 1.0 is the integer 1, members are sorted.
    ok, _ := v2.ExperimentalCandidateIngress([]byte(`{"b":1.0,"a":[]}`))
    fmt.Println(string(ok.Canonical)) // {"a":[],"b":1}
    bad, _ := v2.ExperimentalCandidateIngress([]byte(`{"a":1,"a":2}`))
    fmt.Println(bad.Class, bad.Offset) // DUPLICATE_KEY 7

    // A producer signs an artifact from those bytes (hybrid keys, today's composite signature).
    reg := v2.NewAlgorithmRegistry()
    reg.RegisterSigner(&providers.Ed25519Provider{})
    reg.RegisterSigner(&providers.MlDsa65Provider{})
    ed, _ := (&providers.Ed25519Provider{}).GenerateKeypair()
    pq, _ := (&providers.MlDsa65Provider{}).GenerateKeypair()
    keys := v2.ExperimentalCandidateKeys{
        Classical: v2.CompositeKeyInfo{Kid: ed.Kid, Alg: "ed25519", SecretKeyB64: ed.SecretKeyB64, PublicKeyB64: ed.PublicKeyB64},
        PQ:        &v2.CompositeKeyInfo{Kid: pq.Kid, Alg: "ml-dsa-65", SecretKeyB64: pq.SecretKeyB64, PublicKeyB64: pq.PublicKeyB64},
    }
    artifact, err := v2.ExperimentalCandidateSignPayload(reg, v2.CtxIntent, v2.ExperimentalCandidateBytes([]byte(`{"intent_id":"intent:1","risk":1.0}`)), keys)
    if err != nil {
        panic(err)
    }
    fmt.Println(artifact.SignedPayload["payload_hash"]) // sha256:... of {"intent_id":"intent:1","risk":1}
}
```

<a id="composite-signatures"></a>

### Firmas compuestas

| Función | Descripción |
|----------|-------------|
| `v2.CompositeSign(reg, ctx, payload, classicalKey, pqKey)` | Firma compuesta PQ sobre clásica |
| `v2.ClassicalOnlySign(reg, ctx, payload, key)` | Modo de transición solo clásico |
| `v2.CompositeVerify(reg, ctx, payload, sig, classicalPK, pqPK)` | Verifica firmas compuestas |

<a id="crypto-providers"></a>

### Proveedores criptográficos

| Proveedor | Algoritmo | Tipo | Estándar |
|----------|-----------|------|----------|
| `Ed25519Provider` | ed25519 | Firma | — |
| `MlDsa65Provider` | ml-dsa-65 | Firma | FIPS 204 |
| `SlhDsa192fProvider` | slh-dsa-192f | Firma | FIPS 205 |
| `MlKem768Provider` | ml-kem-768 | KEM | FIPS 203 |

<a id="v1-api-unchanged"></a>

### API V1 (sin cambios)

| Función | Descripción |
|----------|-------------|
| `dcp.GenerateKeypair()` | Par de claves Ed25519 |
| `dcp.SignObject(obj, sk)` | Firma un objeto |
| `dcp.VerifyObject(obj, sig, pk)` | Verifica la firma |
| `dcp.Canonicalize(obj)` | JSON determinista |
| `dcp.HashObject(obj)` | SHA-256 del JSON canónico |
| `dcp.VerifySignedBundle(sb, pk)` | Verificación de bundles V1 |

<a id="dcp-0509-types"></a>

### Tipos DCP-05–09

V2 incluye estructuras Go para todos los artefactos de DCP-05 a DCP-09:

| Especificación | Tipos |
|------|-------|
| DCP-05 | `LifecycleState`, `CommissioningCertificate`, `VitalityReport`, `VitalityMetrics`, `DecommissioningRecord`, `TerminationMode`, `DataDisposition` |
| DCP-06 | `DigitalTestament`, `SuccessionRecord`, `MemoryTransferManifest`, `MemoryTransferEntry`, `SuccessorPreference`, `MemoryClassification`, `TransitionType`, `MemoryDisposition` |
| DCP-07 | `DisputeRecord`, `ArbitrationResolution`, `JurisprudenceBundle`, `ObjectionRecord`, `DisputeType`, `EscalationLevel`, `DisputeStatus`, `ObjectionType`, `AuthorityLevel` |
| DCP-08 | `RightsDeclaration`, `RightEntry`, `ObligationRecord`, `RightsViolationReport`, `RightType`, `ComplianceStatus` |
| DCP-09 | `DelegationMandate`, `AdvisoryDeclaration`, `PrincipalMirror`, `InteractionRecord`, `AwarenessThreshold`, `ThresholdRule`, `AuthorityScopeEntry` |

Contextos de separación de dominios: `CtxLifecycle`, `CtxSuccession`, `CtxDispute`, `CtxRights`, `CtxDelegation`, `CtxAwareness`

Todas las estructuras incluyen etiquetas JSON para serialización y deserialización y siguen las convenciones de nombres de Go (`json:"field_name,omitempty"` para los campos opcionales).

<a id="development"></a>

## Desarrollo

```bash
go build ./...   # Build
go test ./...    # Tests (conformance + interop + unit)
go fmt ./...     # Format
go mod tidy      # Verify dependencies
```

<a id="dependencies"></a>

### Dependencias

- `github.com/cloudflare/circl` — ML-DSA-65, SLH-DSA-192f, ML-KEM-768
- `golang.org/x/crypto` — SHA3-256

<a id="license"></a>

## Licencia

Apache-2.0
