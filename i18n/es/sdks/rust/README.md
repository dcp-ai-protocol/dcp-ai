<sub>[English](../../../../sdks/rust/README.md) · [中文](../../../zh-CN/sdks/rust/README.md) · **Español** · [日本語](../../../ja/sdks/rust/README.md) · [Português](../../../pt-BR/sdks/rust/README.md)</sub>

<a id="dcp-ai-rust-sdk"></a>

# dcp-ai — SDK de Rust

**Publicación Rust (26/10/2026).** Rust `dcp-ai` 2.11.0 está publicado en crates.io, incluidas las correcciones del verificador, admisión y API experimentales opt-in. `dcp-jcs-v1` sigue siendo el perfil normativo predeterminado. Véase [Rust 2.11.0](../../../../docs/RUST_RELEASE.md).

> Traducción informativa del [README en inglés](../../../../sdks/rust/README.md), actualizada el 31/12/2026. Los identificadores y los bloques de código, incluidos sus comentarios, se conservan en el idioma original para mantener los ejemplos verificados.

SDK oficial de Rust para el Digital Citizenship Protocol (DCP v2.0). Ofrece tipos basados en Serde, criptografía poscuántica híbrida (Ed25519 + ML-DSA-65 + SLH-DSA-192f + ML-KEM-768), firmas compuestas con vinculación `pq_over_classical`, cadenas de hash duales, observabilidad con OpenTelemetry, comportamiento DCP-04..09 y soporte opcional para WebAssembly.

La verificación comprueba integridad y firmas; no establece confianza en el principal, admisión ni autorización para actuar. El verificador V2 comprueba la cadena de auditoría primaria y, desde la 2.11.1, los enlaces, hashes de intención y raíz Merkle secundarios SHA3-256 opcionales que estén presentes (los ausentes no se exigen); la versión 2.11.0 no comprueba los campos secundarios. Consulta [la limitación documentada del verificador](../../../../docs/STORAGE_AND_ANCHORING.md#dual-hash-chains) y usa las API de admisión descritas más abajo cuando se requiera confianza.

<a id="installation"></a>

## Instalación

**SDK Rust.** Desde la 2.11.0, este SDK incluye construcción y firma de bundles V2, admisión con confianza explícita en el principal y `strict-v1`, cadenas de delegación, correcciones del verificador y API experimentales opt-in de `dcp-jcs-v2`. `dcp-jcs-v1` conserva el carácter normativo y predeterminado. La evidencia inválida aceptada por versiones anteriores puede ser rechazada ahora. El cifrado de sesiones A2A y su ventana de replay no están implementados en Rust; siguen disponibles las funciones de descubrimiento y handshake.

**SDK Rust 2.11.1.** Esta versión también verifica los campos secundarios SHA3-256 de [VERIFICATION.md V2-11](../../../../spec/VERIFICATION.md#step-v2-11-verify-dual-hash-audit-chain-if-present) cuando están presentes: `audit_merkle_root_secondary`, cada `prev_hash_secondary` y cada `intent_hash_secondary`. Los campos ausentes no se exigen, así que un bundle verificado puede no tener una cadena secundaria completa; un campo presente que sea `null`, no sea una cadena o sea incoherente se rechaza. No cambian las API, los campos de resultado, `dcp-jcs-v1` ni el tratamiento de `hash_alg`. La versión 2.11.0 no comprueba estos campos.

**SDK Rust 2.13.0.** Publicada en crates.io el 05/11/2026. La 2.12.0 preparada el 30/10/2026 nunca se publicó y queda sustituida. Frente a 2.11.1:

- **Validación de esquemas V2-2.** `verify_signed_bundle_v2`, `…_with_policy` y `…_at`, incluida la compilación WASM, validan el sobre del bundle firmado y los cuatro payloads contra `schemas/v2` antes de cualquier comprobación de hash, clave o firma. Los bundles inválidos por esquema que antes se aceptaban ahora fallan con diagnósticos `schema: <pointer> <keyword>`.
- **`RawAuditEventV2` y `RawAuditEventError`** (nuevos) conservan una entrada de auditoría recibida como el valor decodificado (véase Entradas de auditoría recibidas más abajo).
- **`wasm_dual_merkle_root`** (con la feature `wasm`) calcula la raíz Merkle dual de V2-11 y devuelve un error para una hoja que no es un digest hex de 32 bytes.
- **Mandatos.** `verify_mandate_validity` compara la ventana como instantes, ya no como texto, y `verify_mandate_validity_at` (nuevo) recibe el instante de verificación. `verify_mandate_chain` rechaza un mandato raíz que repite un dominio.

En la 2.13.0, la telemetría informa `2.13.0`. No cambian el formato de transmisión, las firmas, los perfiles, `dcp-jcs-v1` ni las API experimentales de activación explícita `dcp-jcs-v2`. Véase el [registro de cambios](../../../../CHANGELOG.md#unreleased). El README del crate de la 2.13.0 es el que se preparó antes de su publicación y dice «prepared, not published»; un crate publicado no puede cambiar.

**SDK Rust 2.14.0.** Publicada en crates.io el 09/11/2026. Frente a 2.13.0:

- **Añadido (activación explícita).** `admit_delegated_bundle_v2`, `admit_signed_bundle_v2_from_bytes`, `create_mandate_acknowledgment` y `evaluate_delegation_activation_v2` (`dcp_ai::v2`); ningún valor predeterminado las llama (véase [ADMISSION.md](../../docs/ADMISSION.md#delegation-bytes-and-acknowledgments-opt-in)).
- **Cambio de aceptación: Ed25519 P-ED-1.** La verificación de objetos V1 y el proveedor Ed25519 V2 predeterminado rechazan además una clave pública o una R que no sea una codificación canónica o que sea de orden divisor de 8. Conserva la evidencia que falla tal como está; vuelve a firmar con la misma clave si cumple P-ED-1, rota una clave pública no canónica y sustituye una clave de orden pequeño.
- **Feature `wasm`.** La nueva exportación cruda `wasm_canonicalize_v2_result` devuelve un resultado etiquetado, y el `{"error": …}` que devuelven las exportaciones es JSON escapado.
- **Feature `otlp`.** Exige `anyhow` 1.0.103 o posterior y `tokio` 1.53.3 o posterior (RUSTSEC-2026-0190, RUSTSEC-2026-0386); los builds predeterminado y `wasm` no seleccionan ninguno de los dos. Un proyecto cuyo propio `Cargo.lock` activa `otlp` los actualiza con `cargo update -p anyhow -p tokio`. El mínimo también deja fuera la rama corregida 1.51.x de tokio (1.51.6 o posterior) al activar `otlp`; eso no significa que 1.51.6 sea vulnerable: Cargo no puede admitir ambas ramas.

En la 2.14.0, la telemetría informa `2.14.0`. No cambian el formato de transmisión, las firmas, los perfiles, `dcp-jcs-v1` ni las API experimentales de activación explícita `dcp-jcs-v2`.

**SDK Rust 2.15.0.** Publicada en crates.io el 30/11/2026. Frente a 2.14.0:

- **Añadido (activación explícita): autorización multiparte bajo el perfil `mpa-v1`.** `evaluate_multi_party_authorization`, `MultiPartyPolicyStore::from_json`, `create_multi_party_request`, `create_party_authorization`, `build_multi_party_authorization` y `check_multi_party_authorization_structure`, en `dcp_ai::v2::multi_party_auth`; ningún valor predeterminado las llama (véase [spec/profiles/multi-party](../../spec/profiles/multi-party/README.md)).
- **Corrección y cambio de aceptación: registros de rotación de claves.** `verify_key_rotation` solo toma cada clave si está en base64 canónico y el kid firmado se deriva de ella, y el `new_key` del registro solo si es la clave verificada; cada proveedor que recibe debe ser el del algoritmo de su firma, y `create_key_rotation` rechaza un algoritmo de la clave nueva que no sea el del proveedor nuevo. En la 2.14.0 y anteriores, un registro cuyo `new_key` se hubiera sustituido por otra clave, con una prueba de posesión firmada por esa clave, se verificaba. Un registro cuyos kid no se derivan de sus claves, o cuyo `new_key` falta o no es la clave verificada, deja de ser válido; los registros creados con `create_key_rotation` con los kid derivados de las claves no cambian.
- **Obsoleto: `verify_multi_party_authorization`.** Conserva sus parámetros y su resultado y lleva `#[deprecated]`: comprueba la forma de un registro y no verifica ninguna firma.

En la 2.15.0, la telemetría informa `2.15.0`. No cambian el formato de transmisión, las firmas, los perfiles existentes, `dcp-jcs-v1` ni las API experimentales de activación explícita `dcp-jcs-v2`.

**SDK Rust 2.16.0.** Publicada en crates.io el 31/12/2026 ([versiones publicadas](../../../../docs/README.md#published-versions)). Frente a 2.15.0:

- **Cambio de comportamiento: una sesión caduca por defecto.** Sin un `session_expires_at` en el manifiesto, `sign_bundle_v2` escribe ahora la hora de la firma más la duración por defecto del nivel de seguridad del bundle: 24 horas en `routine`, 4 horas en `standard`, 1 hora en `elevated` y 15 minutos en `maximum`. Después, un verificador rechaza el bundle; antes no tenía fin. Para firmar evidencia que se verifica más tarde, como un recibo, pide que no caduque: `sign_bundle_v2_without_session_expiry`. Los bundles ya emitidos se verifican como antes.
- **Cambio de aceptación: enteros más allá de ±(2^53 − 1).** `canonicalize_v2` y los verificadores los rechazan, como rechazan un número con decimales ([fe de erratas 1](../../../../spec/CANONICALIZATION_PROFILE.md#8-errata) de `dcp-jcs-v1`). Cada lenguaje leía un entero así a su manera, de modo que una firma hecha con un SDK podía fallar en otro. Un artefacto firmado antes con un entero así deja de verificarse; lleva los enteros mayores como cadenas decimales. No cambia ningún otro byte canónico.
- **Cambio de aceptación: cadenas de mandatos.** `verify_mandate_chain` rechaza una cadena en la que un mandato, su `sub_delegation` o una entrada de `authority_scope` tiene un miembro que el esquema no define. Antes se ignoraba, así que un límite escrito con otro nombre no obligaba a nadie. Las cadenas que siguen el esquema no cambian.
- **Cambio de comportamiento: la vinculación de audiencia necesita `verifier_id`.** Con `require_audience_binding` y sin `verifier_id`, una política de verificación aceptaba un bundle vinculado a cualquier verificador. Ahora los verificadores responden que el bundle no está verificado, con ese error.
- **Cambio de aceptación: secretos de revocación de emergencia.** `verify_emergency_revocation_secret` solo admite los 64 caracteres hexadecimales en minúscula que escribe el generador; antes admitía también otras formas de escribir el mismo secreto.
- **Corregido: una clave secreta corta.** `sign_object` devuelve un error con una clave secreta de menos de 32 bytes. Antes terminaba en un panic.

La telemetría informa `2.16.0`. No cambian el formato de transmisión, las firmas, los perfiles existentes ni las API experimentales de activación explícita `dcp-jcs-v2`.

```toml
[dependencies]
dcp-ai = "2.16.0"
```

Con exportación OpenTelemetry/OTLP:

```toml
[dependencies]
dcp-ai = { version = "2.16.0", features = ["otlp"] }
```

Para soporte de WebAssembly:

```toml
[dependencies]
dcp-ai = { version = "2.16.0", features = ["wasm"] }
```

<a id="features"></a>

## Funciones

| Área | Estado |
|---|---|
| Proveedores Ed25519 / ML-DSA-65 / SLH-DSA-192f / ML-KEM-768 | Sí |
| Firmas compuestas (`pq_over_classical`) y verificación | Sí |
| JSON canónico v2 y separación de dominios | Sí |
| Hash dual (SHA-256 + SHA3-256) y raíces Merkle | Sí |
| Verificación de bundles (V1 + V2; V2 bajo una política del verificador y el nivel de seguridad, `verify_signed_bundle_v2_with_policy`) | Sí |
| Construcción y firma de bundles V2 (`dcp_ai::v2::bundle`: `build_bundle_v2`, `sign_bundle_v2`; `wasm_build_bundle` / `wasm_sign_bundle` de la función `wasm` las llaman; todavía sin checkpoints PQ) | Sí |
| Ciclo de vida de agentes DCP-05 (puesta en servicio / vitalidad / retirada de servicio) | Sí |
| Sucesión digital DCP-06 (testamento, transferencia de memoria, ceremonia) | Sí |
| Resolución de disputas, arbitraje y jurisprudencia DCP-07 | Sí |
| Derechos, obligaciones y cumplimiento DCP-08 | Sí |
| Delegación DCP-09 y cadenas de delegación verificables (`create_sub_mandate`, `verify_mandate_chain`, §3.5), umbral de consciencia y espejo del principal | Sí |
| Descubrimiento A2A DCP-04, handshake y derivación del identificador de sesión; no autentica a la contraparte: [DCP-04 §3](../../../../spec/DCP-04.md#3-handshake-protocol) está en revisión | Sí |
| Cifrado de sesión A2A DCP-04 con AES-256-GCM | _Pospuesto a una versión posterior_ |
| Revisión 2 del handshake de DCP-04 (`dcp-a2a/r2`, una propuesta) en `dcp_ai::v2::a2a_r2`: `R2Initiator`, `R2Responder` y `R2Session`. Autentica a ambos agentes y tiene su propio intercambio de claves (X-Wing) y su propia capa de registros AES-256-GCM. Código fuente en `main`, no está en ninguna versión publicada ni en WASM ([API](../../../../docs/API_REFERENCE.md#a2a-handshake-r2)) | Sí |
| Funciones auxiliares del nonce de sesión, motor de niveles de seguridad (`compute_security_tier(&intent, Some(&policy_decision))`, especificación §14.2; `compute_security_tier_with_floor` añade el nivel de una cadena de delegación), revocación de emergencia | Sí |
| Checkpoints PQ diferidos y `PQCheckpointManager` | Sí |
| RPR cegado y funciones auxiliares de avisos sobre algoritmos | Sí |
| Autorización multiparte bajo el perfil `mpa-v1` (`evaluate_multi_party_authorization`, spec/profiles/multi-party) | Sí (2.15.0). Las versiones anteriores solo tienen la comprobación de la estructura (`verify_multi_party_authorization`), que no verifica ninguna firma |
| Códigos de error canónicos (38 compartidos entre todos los SDK) y `detect_wire_format` | Sí |
| Exportador OpenTelemetry / OTLP (función opcional `otlp`) | Sí |
| Admisión: principales de confianza y perfil `strict-v1` | Sí |
| Candidato de canonicalización `dcp-jcs-v2` (ingreso, router, verificador de bytes, productores) | Experimental y de activación explícita; no normativo |

<a id="quickstart"></a>

## Inicio rápido

```rust
use dcp_ai::crypto::{generate_keypair, sign_object, verify_object, hash_object};
use serde_json::json;

fn main() {
    // 1. Generate Ed25519 keypair
    let (public_key_b64, secret_key_b64) = generate_keypair();
    println!("Public Key: {}", public_key_b64);

    // 2. Sign an object
    let obj = json!({
        "agent_id": "agent-001",
        "action": "api_call"
    });
    let signature = sign_object(&obj, &secret_key_b64).unwrap();

    // 3. Verify signature
    let valid = verify_object(&obj, &signature, &public_key_b64).unwrap();
    println!("Verified: {}", valid); // true

    // 4. SHA-256 hash
    let hash = hash_object(&obj);
    println!("SHA-256: {}", hash);
}
```

<a id="verify-a-signed-bundle"></a>

### Verificar un bundle firmado

```rust
// Needs citizenship_bundle.signed.json in the working directory and the signer's public key in place of BASE64_PUBLIC_KEY.
use dcp_ai::verify::verify_signed_bundle;
use serde_json;
use std::fs;

fn main() {
    let data = fs::read_to_string("citizenship_bundle.signed.json").unwrap();
    let signed_bundle: serde_json::Value = serde_json::from_str(&data).unwrap();

    let result = verify_signed_bundle(&signed_bundle, Some("BASE64_PUBLIC_KEY"));
    println!("Verified: {}", result.verified);
    if let Some(errors) = &result.errors {
        println!("Errors: {:?}", errors);
    }
}
```

<a id="api-reference"></a>

## Referencia de API

<a id="crypto-dcp_aicrypto"></a>

### Criptografía (`dcp_ai::crypto`)

| Función | Firma | Descripción |
|----------|-----------|-------------|
| `generate_keypair()` | `() -> (String, String)` | Devuelve `(public_key_b64, secret_key_b64)` |
| `sign_object(obj, secret_key_b64)` | `(&Value, &str) -> Result<String, String>` | Firma y devuelve base64 |
| `verify_object(obj, sig_b64, pub_b64)` | `(&Value, &str, &str) -> Result<bool, String>` | Verifica la firma |
| `canonicalize(obj)` | `(&Value) -> String` | JSON determinista |
| `hash_object(obj)` | `(&Value) -> String` | SHA-256 hexadecimal |
| `merkle_root_from_hex_leaves(leaves)` | `(&[String]) -> Option<String>` | Raíz Merkle |

<a id="verification-dcp_aiverify"></a>

### Verificación (`dcp_ai::verify`)

```rust
// Signature (not runnable)
fn verify_signed_bundle(
    signed_bundle: &Value,
    public_key_b64: Option<&str>,
) -> VerificationResult
```

Verifica: firma Ed25519, `bundle_hash`, `merkle_root`, cadena de `intent_hash` y cadena de `prev_hash`.

<a id="types-dcp_aitypes"></a>

### Tipos (`dcp_ai::types`)

```rust
// Declarations, fields elided (not runnable)
pub struct ResponsiblePrincipalRecord { ... }
pub struct AgentPassport { ... }
pub struct Intent { ... }
pub struct IntentTarget { ... }
pub struct PolicyDecision { ... }
pub struct AuditEntry { ... }
pub struct AuditEvidence { ... }
pub struct CitizenshipBundle { ... }
pub struct SignedBundle { ... }
pub struct BundleSignature { ... }
pub struct Signer { ... }
pub struct VerificationResult {
    pub verified: bool,
    pub errors: Vec<String>,
}
```

Todas las estructuras implementan `Serialize` + `Deserialize` (serde).

<a id="v2-types-dcp_aiv2types"></a>

### Tipos V2 (`dcp_ai::v2::types`)

V2 incluye estructuras derivadas de Serde para todos los artefactos de DCP-05 a DCP-09:

| Especificación | Tipos |
|------|-------|
| DCP-05 | `LifecycleState`, `CommissioningCertificate`, `VitalityReport`, `VitalityMetrics`, `DecommissioningRecord`, `TerminationMode`, `DataDisposition` |
| DCP-06 | `DigitalTestament`, `SuccessionRecord`, `MemoryTransferManifest`, `MemoryTransferEntry`, `SuccessorPreference`, `MemoryClassification`, `TransitionType`, `MemoryDisposition` |
| DCP-07 | `DisputeRecord`, `ArbitrationResolution`, `JurisprudenceBundle`, `ObjectionRecord`, `DisputeType`, `EscalationLevel`, `DisputeStatus`, `ObjectionType`, `AuthorityLevel` |
| DCP-08 | `RightsDeclaration`, `RightEntry`, `ObligationRecord`, `RightsViolationReport`, `RightType`, `ComplianceStatus` |
| DCP-09 | `DelegationMandate`, `AdvisoryDeclaration`, `PrincipalMirror`, `InteractionRecord`, `AwarenessThreshold`, `ThresholdRule`, `AuthorityScopeEntry` |

Constantes de separación de dominios: `CTX_LIFECYCLE`, `CTX_SUCCESSION`, `CTX_DISPUTE`, `CTX_RIGHTS`, `CTX_DELEGATION`, `CTX_AWARENESS`

Todas las estructuras derivan `Debug`, `Clone`, `Serialize` y `Deserialize`. Las enumeraciones usan `#[serde(rename_all = "snake_case")]`. Los campos opcionales usan `Option<T>` con `#[serde(skip_serializing_if = "Option::is_none")]`.

**Entradas de auditoría recibidas (desde la 2.13.0).** `AuditEventV2` y `AuditEvidenceV2` sirven para producir entradas. Decodificar en ellos una entrada recibida y volver a codificarla pierde un `null` explícito (en `evidence`, `prev_hash_secondary` e `intent_hash_secondary`) y cualquier miembro desconocido, y convierte un `pq_checkpoint_ref` ausente en `null`. Eso cambia los bytes canónicos de la entrada y puede romper la cadena `prev_hash` o la raíz Merkle de auditoría. Para conservar una entrada recibida, usa `RawAuditEventV2`: guarda el `serde_json::Value` decodificado, así que cada miembro, a cualquier profundidad, conserva su presencia y su `null`, también los desconocidos, y serializa ese valor tal cual. Solo rechaza lo que no es un objeto JSON (`RawAuditEventError`). Conserva lo que decodificó `serde_json`, no el texto original, nunca repara ni vuelve a firmar, y conserva la evidencia inválida tal cual, para que un verificador la rechace por el mismo motivo. `typed()` es una vista con pérdidas para leer campos. Para conservar un bundle recibido, consérvalo tal como llegó y verifica eso.

<a id="bundles-dcp_aiv2bundle-unreleased"></a>

### Bundles (`dcp_ai::v2::bundle`)

| Función | Descripción |
|----------|-------------|
| `build_bundle_v2(&rpr, &passport, &intent, &policy, &audit_entries, session_nonce)` | Construye el bundle V2 a partir de los cuatro `SignedPayload` y la traza de auditoría. Comprueba cada `payload_hash` y el `session_nonce` de cada artefacto y entrada de auditoría, y escribe el manifiesto con ambas raíces Merkle de auditoría; una traza vacía recibe raíces de 64 ceros |
| `sign_bundle_v2(bundle, &classical, &pq)` | Firma el manifiesto con una firma compuesta bajo `CTX_BUNDLE` y devuelve `{bundle, signature}`, con `signer.id` igual al `human_id` de la RPR. Incluye `session_expires_at` o `intended_verifier` en el manifiesto antes de firmar; si existe `session_expires_at` y falta `session_issued_at`, establece `session_issued_at` en el momento de la firma. Desde la 2.16.0, un manifiesto sin `session_expires_at` recibe el momento de la firma más la duración predeterminada del nivel de seguridad del bundle, tal como lo calcula el verificador a partir de la intención y de la decisión de política (86400 s routine, 14400 s standard, 3600 s elevated, 900 s maximum); con `strict-v1` (300 s como máximo), fíjala tú mismo |
| `sign_bundle_v2_without_session_expiry(bundle, &classical, &pq)` | `sign_bundle_v2` sin la caducidad predeterminada: un manifiesto sin `session_expires_at` se firma sin ella (una caducidad que ya esté en el manifiesto se conserva). Desde la 2.16.0 |

**Validación de esquemas (V2-2; desde la 2.13.0).** `verify_signed_bundle_v2`, `…_with_policy` y `…_at` validan primero el sobre del bundle firmado y los cuatro payloads contra `schemas/v2`, después de las comprobaciones de política y reloj y antes de que el verificador compruebe el manifiesto, los hashes de los payloads, las claves y las firmas; `admit_signed_bundle_v2`, que verifica primero, y el verificador experimental del candidato pasan por la misma puerta, mientras que `evaluate_admission_v2` recibe un resultado anterior y no la ejecuta. Un bundle que falla devuelve `verified: false` con errores `schema: <JSON pointer> <keyword>[ <member>]` (como mucho 16, y luego `schema: further errors not listed`) y sin detalles criptográficos. Los miembros desconocidos de los objetos cerrados se rechazan; en los objetos abiertos, como el `target` del intent, los miembros declarados conservan sus restricciones y solo los adicionales quedan sin inspeccionar. `session_issued_at` y `session_expires_at` del manifiesto deben ser cadenas cuando están presentes, no `null`. `date-time` sigue la comprobación de ajv-formats 3.0.1 del verificador de referencia, que no es RFC 3339 estricto. Reciben un `serde_json::Value` ya parseado: lo que serde_json se niega a parsear (un surrogado solitario, `1e400`) es un error de parseo de quien llama. **Cambio de aceptación:** los bundles inválidos por esquema que antes verificaban ahora se rechazan. No hay ninguna API solo de esquema. Véase el [mapa de cobertura](../../docs/conformance/SECURITY_COVERAGE.md#schema-and-cryptographic-api-boundary).

<a id="delegation-chains-dcp_aiv2delegation-dcp-09-35-unreleased"></a>
<a id="delegation-chains-dcp_aiv2delegation-dcp-09-35"></a>

### Cadenas de delegación (`dcp_ai::v2::delegation`, DCP-09 §3.5)

| Función | Descripción |
|----------|-------------|
| `create_delegation_mandate_with_options(ed, pq, human_classical, human_pq, params, &MandateChainOptions)` | Mandato raíz firmado por la persona, con `sub_delegation` y `minimum_security_tier` opcionales |
| `create_sub_mandate(ed, pq, classical, pq_key, &parent, SubMandateParams { .. })` | Submandato firmado por el agente del mandato padre bajo el contexto `DCP-AI.v2.SubMandate` |
| `verify_mandate_validity(&mandate, &revoked_ids)` / `verify_mandate_validity_at(&mandate, &revoked_ids, now_millis)` | El `mandate_id`, la revocación local y la ventana de validez de un mandato en `now` (instantes RFC 3339 en milisegundos, con los dos límites incluidos); una ventana ausente, malformada o invertida no es válida. No comprueba firma, ámbito ni cadena, y no autoriza nada. Desde la 2.13.0 |
| `verify_mandate_chain(&chain, &revoked_ids, &MandateChainKeys { human_keys, agent_keys }, now_millis)` | Verifica la cadena sin conexión, empezando por la raíz (firmas hasta la persona, enlaces y profundidad, `sub_delegation`, vigencia anidada, restricción de acciones, `data_classes` y `limits`, nivel mínimo y revocación); devuelve `MandateChainResult { valid, errors, depth, effective_tier }`. Los tiempos son instantes RFC 3339 en milisegundos enteros, como en los demás SDK; `None` es la hora actual. Un dominio repetido en el `authority_scope` de un mismo mandato, también en la raíz, hace rechazar la cadena; los dominios se comparan como cadenas exactas, sin plegado de mayúsculas, recorte ni normalización Unicode (desde la 2.13.0) |

<a id="admission-dcp_aiv2-specprofilesadmission-unreleased"></a>
<a id="admission-dcp_aiv2-specprofilesadmission"></a>

### Admisión (`dcp_ai::v2`, spec/profiles/admission)

Determina si un bundle V2 verificado se admite como evidencia de un principal en el que el operador ya confía, opcionalmente bajo el perfil `strict-v1`. El conjunto de confianza, el perfil y la fuente de revocación proceden del operador, nunca del bundle ni de la petición.

| Función | Descripción |
|----------|-------------|
| `verify_signed_bundle_v2_at(&b, &policy, now_ms)` | `verify_signed_bundle_v2_with_policy` en `now_ms` (milisegundos desde la época Unix), que se usa en todas las comprobaciones temporales; las otras dos funciones de verificación usan el reloj del sistema. Devuelve `V2VerificationDetails`: el mismo `V2VerificationResult` en `result` y `signer_keys`, que enumera, para cada firma compuesta comprobada, la clave resuelta de cada componente y si se verificó. `V2VerificationResult` conserva su forma de diez campos y las otras dos funciones conservan sus firmas |
| `PrincipalTrustStore::from_json(&json)` | Carga un conjunto de confianza (`schemas/v2/principal_trust_set.schema.json`) |
| `resolve_strict_v1_profile(&json)` | Carga un perfil `strict-v1` (`schemas/v2/admission_profile.schema.json`); `policy()`, `verifier_id()`, `max_session_duration_seconds()` y `max_revocation_age_seconds()` son de solo lectura |
| `revocation_subjects(&b, &verification)` | El `agent_id` del pasaporte y los kid ordenados de las claves de firmantes verificadas, para la fuente de revocación del operador |
| `evaluate_admission_v2(&b, &verification, &AdmissionOptions { .. })` | Admisión a partir de un resultado de verificación, sin criptografía ni E/S |
| `admit_signed_bundle_v2(&b, &AdmitOptions { .. })` | Verifica en `now_ms` (reloj del sistema cuando es `None`) bajo la política del perfil, o bajo `policy` cuando no hay perfil, y después evalúa |

Un conjunto de confianza o perfil que no pueda cargarse, un perfil sin conjunto de confianza y un perfil con una política del llamador devuelven `AdmissionConfigError { code, message }`. `AdmissionResult` se serializa con las claves de §5.2 (`verified`, `verification`, `principal_trust`, `profile`, `profile_compliance`, `admitted`, `action_authorized`, `recorded_decision`, `trust_set_version`, `errors`); `action_authorized` siempre es `false`. La `verifier_policy` de un perfil puede restringir `accepted_classical_algs` y `accepted_pq_algs`, que el verificador aplica; fija `min_classical`, `min_pq`, `accepted_hash_algs` y `max_key_age_days` en sus valores predeterminados.

```rust
// Fragment, inside a function returning a Result: profile_json, trust_set_json, signed_bundle, now_ms and revocation_source come from your application.
use dcp_ai::v2::{
    evaluate_admission_v2, resolve_strict_v1_profile, revocation_subjects, verify_signed_bundle_v2_at,
    AdmissionOptions, PrincipalTrustStore,
};

let profile = resolve_strict_v1_profile(&profile_json)?;
let trust = PrincipalTrustStore::from_json(&trust_set_json)?;
let verification = verify_signed_bundle_v2_at(&signed_bundle, profile.policy(), now_ms);
// Ask the operator's revocation source about these; None when it cannot answer.
let snapshot: Option<serde_json::Value> = revocation_source(&revocation_subjects(&signed_bundle, &verification));
let result = evaluate_admission_v2(
    &signed_bundle,
    &verification,
    &AdmissionOptions { profile: Some(&profile), trust: Some(&trust), revocation: snapshot.as_ref(), now_ms },
)?;
if result.admitted {
    // Authentic evidence from a trusted principal; not an authorization to act.
}
```

<a id="experimental-canonicalization-candidate-dcp-jcs-v2-opt-in-unreleased"></a>
<a id="experimental-canonicalization-candidate-dcp-jcs-v2-opt-in"></a>

### Experimental: candidato de canonicalización `dcp-jcs-v2` (activación explícita)

No es normativo ni está activo: `dcp-jcs-v1` sigue siendo el único perfil de canonicalización y no cambia ningún valor predeterminado, constructor, firmante ni verificador. Estos módulos están disponibles en 2.11.0 únicamente mediante activación explícita. Un bundle candidato verificado no otorga confianza ni admisión. Diseño y contrato: [`docs/proposals/canonicalization-candidate`](../../../../docs/proposals/canonicalization-candidate/README.md) (§15 ingreso, §16 router, §17 verificador, §18 productores).

| Módulo | API |
|---|---|
| `dcp_ai::v2::experimental_candidate_ingress` | `experimental_candidate_ingress(&[u8])`: `CandidateIngressOutcome::Accept { value, canonical, canonical_sha256 }` o `Reject { class, offset }` |
| `dcp_ai::v2::experimental_candidate_router` | `CandidateRouter::new(CandidateRouterConfig { transport, accepted_profiles, historical })`; decodificador `HistoricalAdapter::serde_json_from_slice()`, ninguno predeterminado |
| `dcp_ai::v2::experimental_candidate_verify` | `CandidateVerifier::new(config)` y `verify_at(input, policy, now_ms)` |
| `dcp_ai::v2::experimental_candidate_produce` | `sign_payload(context, &CandidateInput, &CandidateKeys)` y `sign_bundle(&BundleParts, &BundleSigner, &BundleOptions)`; `ProduceError::Reject` para el dominio o la forma de las entradas (antes de ejecutar cualquier firmante), `Usage`, `Provider` |

```rust
use dcp_ai::providers::{ed25519::Ed25519Provider, ml_dsa_65::MlDsa65Provider};
use dcp_ai::v2::composite_ops::CompositeKeyInfo;
use dcp_ai::v2::crypto_provider::CryptoProvider;
use dcp_ai::v2::experimental_candidate_ingress::{experimental_candidate_ingress, CandidateIngressOutcome};
use dcp_ai::v2::experimental_candidate_produce::{sign_payload, CandidateInput, CandidateKeys};

fn main() {
    // The ingress decides on the original bytes: 1.0 is the integer 1, members are sorted.
    if let Ok(CandidateIngressOutcome::Accept { canonical, .. }) = experimental_candidate_ingress(br#"{"b":1.0,"a":[]}"#) {
        println!("{}", String::from_utf8(canonical).unwrap()); // {"a":[],"b":1}
    }
    if let Ok(CandidateIngressOutcome::Reject { class, offset }) = experimental_candidate_ingress(br#"{"a":1,"a":2}"#) {
        println!("{} {}", class.as_str(), offset); // DUPLICATE_KEY 7
    }

    // A producer signs an artifact from those bytes (hybrid keys, today's composite signature).
    let key = |p: &dyn CryptoProvider| {
        let k = p.generate_keypair().unwrap();
        CompositeKeyInfo { kid: k.kid, alg: p.alg().to_string(), secret_key_b64: k.secret_key_b64, public_key_b64: k.public_key_b64 }
    };
    let keys = CandidateKeys { classical: key(&Ed25519Provider), pq: Some(key(&MlDsa65Provider)) };
    let input = CandidateInput::Bytes(br#"{"intent_id":"intent:1","risk":1.0}"#.to_vec());
    let artifact = sign_payload("DCP-AI.v2.Intent", &input, &keys).unwrap();
    println!("{}", artifact.signed_payload["payload_hash"]); // "sha256:..." of {"intent_id":"intent:1","risk":1}
}
```

<a id="feature-wasm"></a>

### Función `wasm`

Cuando se habilita la función `wasm`, el crate expone bindings de WebAssembly:

```rust
// Declarations of the wasm-bindgen exports, bodies elided (not runnable)
// Available via wasm-bindgen
fn wasm_verify_signed_bundle(json: &str, pub_key: Option<String>) -> String;
fn wasm_verify_signed_bundle_v2(json: &str, policy_json: Option<String>) -> String; // default policy when None; V1 bundles are rejected under a policy
fn wasm_hash_object(json: &str) -> String;
fn wasm_generate_keypair() -> String;
fn wasm_build_bundle(rpr_json: &str, passport_json: &str, intent_json: &str, policy_json: &str, audit_entries_json: &str, session_nonce: &str) -> String;
fn wasm_sign_bundle(bundle_json: &str, classical_sk_b64: &str, classical_kid: &str, pq_sk_b64: &str, pq_kid: &str) -> String;
```

Compilar para WASM:

```bash
cargo build --target wasm32-unknown-unknown --features wasm
```

<a id="development"></a>

## Desarrollo

```bash
# Build
cargo build

# Tests
cargo test

# Build with WASM
cargo build --features wasm

# Build for WASM target
cargo build --target wasm32-unknown-unknown --features wasm
```

<a id="dependencies"></a>

### Dependencias

- `serde` + `serde_json` — Serialización
- `sha2` — SHA-256
- `sha3` — SHA3-256 (cadenas de hash duales)
- `ed25519-dalek` — Criptografía Ed25519
- `fips203` / `fips204` / `fips205` — ML-KEM-768, ML-DSA-65 y SLH-DSA-192f (FIPS 203 / 204 / 205)
- `rand` — Generación de números aleatorios
- `base64` — Codificación Base64
- `hex` — Codificación hexadecimal
- `wasm-bindgen` (opcional) — Bindings de WASM

<a id="license"></a>

## Licencia

Apache-2.0
