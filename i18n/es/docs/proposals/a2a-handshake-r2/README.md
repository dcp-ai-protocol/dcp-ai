<sub>[English](../../../../../docs/proposals/a2a-handshake-r2/README.md) · [中文](../../../../zh-CN/docs/proposals/a2a-handshake-r2/README.md) · **Español** · [日本語](../../../../ja/docs/proposals/a2a-handshake-r2/README.md) · [Português](../../../../pt-BR/docs/proposals/a2a-handshake-r2/README.md)</sub>

<a id="a2a-handshake-revision-2-dcp-a2ar2"></a>

# Revisión 2 del handshake A2A (`dcp-a2a/r2`)

> Traducción informativa de [la versión en inglés](../../../../../docs/proposals/a2a-handshake-r2/README.md), actualizada el 02/12/2026. Propuesta no normativa; si difieren, prevalece la versión en inglés. Los identificadores y bloques de código se conservan sin traducir.

| | |
|---|---|
| **Fecha** | 01/12/2026, actualizada el 02/12/2026 |
| **Versión** | 2 |
| **Clasificación** | Pública |
| **Estado** | **Propuesta, no normativa.** [DCP-04 §3](../../../../../spec/DCP-04.md#3-handshake-protocol) sigue en revisión con su aviso. Los cuatro SDK implementan esta revisión en `main`, como código fuente que no está en ninguna versión publicada (§13) |

> **Aviso.** Este documento propone un sustituto del handshake de DCP-04 §3 y de las partes criptográficas de §4, y
> registra su diseño. No cambia ninguna especificación, esquema ni valor predeterminado; los SDK lo implementan tras una
> API nueva (§13). Hasta que se publique una revisión de DCP-04 §3, se aplica su aviso: no hay que implementar §3 tal
> como está escrita ni tratar como autenticada una sesión establecida con ella. Nada de esto es un requisito de
> conformidad. Los comentarios son bienvenidos en un issue.

<a id="1-summary"></a>

## 1. Resumen

El handshake publicado en DCP-04 §3 (aquí **r1**) está en revisión desde el 18/11/2026. Como dice su aviso, sus
mensajes no van firmados con las claves de los agentes, de modo que completarlo no establece qué agente está al otro
lado. Esta propuesta describe **r2**, un intercambio de claves autenticado mediante firmas al estilo de TLS 1.3 y
SIGMA-I:

- **Un único intercambio de claves efímero con X-Wing** (ML-KEM-768 + X25519), cuyo combinador vincula el texto
  cifrado y la clave pública de X25519.
- **Un único hash acumulado de la transcripción** sobre todos los mensajes del handshake, incluidos la negociación,
  ambos bundles y los valores del KEM.
- **Cada agente firma la transcripción** con las claves de su propio pasaporte, como firma compuesta Ed25519 +
  ML-DSA-65 bajo un contexto nuevo `DCP-AI.v2.A2AHandshake`, y **le aplica un MAC** con una clave derivada del secreto
  compartido (Finished). El bundle muestra qué claves pertenecen a qué agente y a qué principal; la firma muestra que
  la contraparte las posee, en esta sesión.
- **La identidad autenticada es el par (`human_id` del principal, `agent_id`).** El bundle de la contraparte debe
  superar la admisión frente al conjunto de confianza local, y el iniciador comprueba que el respondedor es el par al
  que quería llegar. Cada principal elige los identificadores de sus agentes, así que un `agent_id` por sí solo no
  identifica a un agente de forma única entre principales distintos.
- **Un programa de claves al estilo de TLS 1.3** (HKDF con etiquetas) da claves separadas para cada dirección, nonces
  AEAD deterministas y un único `session_id` de 256 bits.
- **Las sesiones terminan con las credenciales de la contraparte**: su duración está limitada por el bundle y las
  claves de la contraparte, y la revocación se vuelve a comprobar durante la sesión.
- **Versionado explícito sin repliegue (fallback), con una vía de extensión**: las implementaciones de r2 nunca hablan
  r1, ignoran las ofertas y extensiones desconocidas (que de todos modos entran en la transcripción) y nunca reintentan
  con una oferta más corta.
- **La reanudación con desafío** se especifica como una extensión aparte (§12), que no se propone para una primera
  implementación.

```
Initiator I                                              Responder R
  A2A_HELLO       protocols, suites, sig suites, X-Wing pk_e,
                  nonce_I, responder_agent_id, min tier        ------>
                                                               <------  A2A_WELCOME   suite, nonce_R, X-Wing ct
                                                                          {R identity: bundle, tier, ...}
                                                                          {R signature over TH(3)}
                                                                          {R Finished over TH(4)}
  A2A_CONFIRM     {I identity: bundle, capabilities, delegation}
                  {I signature over TH(7)}
                  {I Finished over TH(8)}                      ------>
                                                               <------  A2A_RECORD [established]
  A2A_RECORD [data] <=================== per-direction keys ===================> A2A_RECORD [data]

  {...} = encrypted under the handshake traffic key of the sender's direction
```

<a id="2-scope"></a>

## 2. Alcance

r2 sustituye a DCP-04 §3 (handshake) y a las partes criptográficas de §4: el intercambio de claves y su combinador, la
derivación de las claves de sesión, el identificador de sesión, la protección de los mensajes, la renovación de claves
y la reanudación. También revisa la extensión de delegación de [DCP-09 §8](../../../../../spec/DCP-09.md), cuyo aviso
remite a la misma revisión. El descubrimiento (§2), el modelo de confianza (§5, que se reformula más abajo, en §8), la
auditoría (§6) y los transportes (§7) conservan su estructura.

<a id="3-threat-model-and-goals"></a>

## 3. Modelo de amenazas y objetivos

**Adversarios.**

- Un atacante de red que lee, descarta, reordena, reproduce, refleja e inyecta mensajes, y puede abrir cualquier
  número de sesiones con agentes honestos (Dolev–Yao).
- Un atacante que tiene cualquier número de bundles publicados o capturados, pero no las claves privadas de sus
  pasaportes.
- Una parte maliciosa pero legítima: un principal del conjunto de confianza local, con sus propios bundles y claves
  válidos, que intenta hacerse pasar por otro agente o principal, o hacer creer a una parte honesta que habla con otro
  (vinculación errónea de la identidad, *identity misbinding*, también llamada *unknown key-share* [SIGMA] [UKS]).
- Un adversario cuántico que almacena ahora para descifrar después (*harvest-now-decrypt-later*) y graba el tráfico
  hoy; y un adversario cuántico activo en el futuro que puede falsificar Ed25519 y romper X25519, pero no ML-DSA-65 ni
  ML-KEM-768.
- Un atacante que más adelante compromete las claves de largo plazo del pasaporte de un agente, o el estado de una
  sesión.

**Objetivos.**

| Id | Objetivo | Significado en r2 |
|---|---|---|
| G1 | Autenticación mutua vinculada a la identidad DCP | Cuando I termina, R es el par (`human_id`, `agent_id`) al que I quería llegar, admitido por el conjunto de confianza de I, y R ejecutó este handshake con I. Lo mismo para R, que conoce el par de I. Vinculada a claves del pasaporte de un bundle admitido de ese principal. |
| G2 | Secreto hacia adelante | Las claves de sesión siguen siendo secretas tras un compromiso posterior de las claves de pasaporte de ambas partes o del conjunto de confianza. |
| G3 | Vinculación de la transcripción | Ambas partes coinciden en cada mensaje del handshake: versión, suites, suites de firma, extensiones, nivel, valores del KEM, nonces, identidades, capacidades y delegación. Cualquier cambio hace fallar el handshake. Lo que R decide después del handshake (`established`) está protegido por claves derivadas de la transcripción completa. |
| G4 | KEM híbrido robusto | El secreto compartido sigue siendo secreto, y el KEM sigue siendo IND-CCA, mientras ML-KEM-768 o X25519 sea seguro. |
| G5 | Reanudación con desafío | Solo si se implementa la extensión de §12: una reanudación no puede reproducirse ni reflejarse, exige que ambos lados demuestren de nuevo que están activos, conserva el secreto hacia adelante y nunca reutiliza claves ni contadores. |
| G6 | Claves por dirección | Ninguna clave, nonce ni contador se comparte entre direcciones; reflejar un registro hacia su emisor falla. |
| G7 | Autenticación poscuántica | Una parte se autentica solo con una firma compuesta cuyo componente ML-DSA-65 verifica, y toda fuente de confianza que se use (conjunto de confianza, directorio) está a su vez autenticada de forma poscuántica; una falsificación de Ed25519 por sí sola no autentica. |
| G8 | Resistencia a la degradación | Ningún atacante puede hacer que dos partes r2 acuerden una versión, suite, suite de firma o nivel más débil que el que ambas elegirían sin interferencias. |
| G9 | Limitada por las credenciales | Una sesión no sobrevive al bundle ni a las claves de firma del handshake de la contraparte, y termina en un tiempo acotado después de que se revoque a la contraparte o sus claves. |

**Fuera de los objetivos.** Ocultar la identidad del respondedor a un atacante activo (se revela antes de que el
iniciador se autentique, como en TLS 1.3 y SIGMA-I); ocultar `responder_agent_id` a un observador pasivo (como el SNI
de TLS); el análisis de tráfico; la denegación de servicio más allá de §16; la seguridad poscompromiso frente a un
atacante activo (§10); la autorización (la admisión y la autenticación nunca autorizan una acción, véase
[docs/ADMISSION.md](../../../../../docs/ADMISSION.md)).

<a id="4-design-choices-and-comparison-with-known-designs"></a>

## 4. Decisiones de diseño y comparación con diseños conocidos

<a id="41-what-r2-borrows"></a>

### 4.1 Lo que r2 toma prestado

| Elemento de r2 | Tomado de | Por qué |
|---|---|---|
| Firmar la transcripción y después aplicarle un MAC con una clave del intercambio | SIGMA («sign-and-MAC») [SIGMA]; CertificateVerify + Finished de TLS 1.3 [TLS13 §4.4.3, §4.4.4] | Una firma sobre ambos valores efímeros más la propia identidad del firmante impide la suplantación y la vinculación errónea de la identidad; el MAC confirma la clave y vincula a ella la identidad. Funciona con las claves de firma que DCP ya tiene. |
| Hash acumulado de la transcripción sobre todos los mensajes | Hash de la transcripción de TLS 1.3 [TLS13 §4.4.1]; hash del handshake `h` y `MixHash` de Noise [Noise §5.2] | Un solo valor vincula toda la negociación; la degradación y el empalme de mensajes fallan en la firma o en Finished. |
| Identidades cifradas después del intercambio de claves | TLS 1.3 (EncryptedExtensions y Certificate bajo las claves del handshake) | El bundle, las capacidades y los mandatos de I (identificadores de principal y de organización, ámbitos) quedan ocultos a los observadores pasivos, e I solo se revela después de autenticar a R (SIGMA-I). Para R oculta poco (su `agent_id` va en el HELLO y su bundle suele ser público), pero mantiene una sola ruta de código. |
| Programa de claves HKDF-Extract/Expand-Label, un secreto de tráfico separado por dirección, `nonce = iv XOR seq` | TLS 1.3 [TLS13 §7.1, §7.3, §5.3]; `ComputeNonce` de HPKE [RFC9180 §5.2]; `Split()` de Noise [Noise §5.2] | Ninguna clave compartida entre direcciones, sin colisiones de IV aleatorios, derivaciones con separación de dominio. |
| KEM X-Wing | [XWING] §5.3: `SHA3-256(ss_M ∥ ss_X ∥ ct_X ∥ pk_X ∥ label)`; la misma construcción que `MLKEM768-X25519` (id de KEM `0x647a`) de [HPKE-PQ] | IND-CCA si lo es cualquiera de sus componentes [XWING-PAPER]; tamaños fijos; disponible en las bibliotecas de los ecosistemas de los cuatro SDK, o fácil de componer con ellas (§15). |
| Extensiones ignoradas pero incluidas en el hash, sin repliegue | Reglas de las extensiones y protección contra la degradación de TLS 1.3 [TLS13 §4.1.3, §4.2] | Las revisiones posteriores pueden añadir ofertas sin romper a las partes r2, y no se pueden quitar ofertas sin que se note. |
| Reanudación (solo como extensión) con binder y KEM nuevo | `psk_dhe_ke` y binders PSK de TLS 1.3 [TLS13 §4.2.9, §4.2.11]; el ataque Selfie contra PSK de TLS 1.3 [SELFIE] | Secreto hacia adelante y un desafío, con la corrección contra la reflexión que necesitaron los despliegues de TLS. |

<a id="42-comparison"></a>

### 4.2 Comparación

| Propiedad | r2 (esta propuesta) | TLS 1.3 (autenticación mutua) | Noise XX / PQNoise pqXX | SIGMA-I |
|---|---|---|---|---|
| Autenticación | Firma compuesta sobre la transcripción + Finished | Firma (CertificateVerify) + Finished | DH estático (XX) o KEM estático (pqXX) | Firma + MAC |
| Tipo de clave de largo plazo usada | Claves de firma del pasaporte que ya existen | Claves de firma del certificado | Claves DH/KEM estáticas | Claves de firma |
| Nombre vinculado a la clave mediante | Conjunto de confianza: claves del principal → bundle → pasaporte (`human_id`, `agent_id`) | Certificado emitido por una CA | Fuera de banda | Fuera de banda (certificados) |
| Secreto hacia adelante | X-Wing efímero | (EC)DHE efímero o híbrido | DH/KEM efímero | DH efímero |
| Vinculación de la transcripción | Hash acumulado, firmado y con MAC | Hash de la transcripción | `h` (MixHash) | Efímeros firmados + identidad con MAC |
| Combinador del KEM híbrido | X-Wing | Concatenación de los secretos compartidos; segura porque el programa de claves cubre la transcripción con los key shares [RFC10024 §6] | n/a (pqXX mezcla cada KEM por separado) | n/a |
| Claves por dirección | Sí | Sí | Sí (`Split`) | Sí (lo habitual) |
| Reanudación | Ninguna en el núcleo; extensión con binder, desafío y vinculación del rol | PSK + binder (+ (EC)DHE) | n/a | n/a |
| Protección de la identidad | I frente a activos, R frente a pasivos | Cliente frente a activos, servidor frente a pasivos | XX: I frente a activos, R frente a pasivos [Noise §7.8] | I frente a activos, R frente a pasivos |

<a id="43-alternatives-considered-and-not-chosen"></a>

### 4.3 Alternativas consideradas y descartadas

1. **Usar TLS 1.3 y vincularle las identidades DCP con un exportador.** Cada agente firmaría con las claves de su
   pasaporte un valor exportado de TLS [TLS13 §7.5], sobre una conexión TLS con intercambio de claves híbrido
   [RFC10024]. Reutiliza un protocolo bien examinado y necesita mucho menos código criptográfico nuevo. No se elige
   como diseño base porque DCP-04 promete un canal de extremo a extremo entre agentes e independencia del transporte
   (§1.1, §7), mientras que TLS funciona salto a salto y suele terminar en una pasarela o un balanceador de carga
   delante del agente: la firma vincularía entonces la sesión TLS de la pasarela. Los intermediarios que retransmiten
   (relays), y el estilo HTTP JSON-RPC de la integración con Google A2A, no transportan una única conexión TLS de
   extremo a extremo. Además, el módulo estándar `ssl` de Python no tiene exportador de material de claves (comprobado
   en 3.12 y 3.13). Sigue siendo una opción sólida para los despliegues en los que los propios agentes terminan TLS; un
   perfil posterior podría definirla.
2. **Autenticación al estilo de Noise o KEMTLS con claves KEM de largo plazo** [PQNOISE] [KEMTLS]. No usa firmas y está
   bien analizada, pero las identidades DCP son claves de firma en pasaportes, y la admisión confía en claves de firma.
   Añadir claves KEM de largo plazo a los pasaportes cambia el modelo de identidad central.
3. **Dos encapsulaciones (cada lado hacia la clave efímera del otro).** Con autenticación por firma, un único
   intercambio efímero-efímero ya da secreto hacia adelante; una segunda encapsulación añade coste y ninguna propiedad.
4. **Firmas sin Finished.** El MAC es barato y da una confirmación explícita de la clave y la vinculación de la
   identidad a la clave de SIGMA; se mantiene.
5. **Transcripción sobre los bytes brutos transmitidos en lugar de JSON canónico.** Los bytes brutos evitan la
   canonicalización, pero fallan en cuanto un transporte vuelve a codificar el JSON (gRPC, CBOR según DCP-04 §7.2,
   pasarelas). r2 calcula el hash de los bytes canónicos `dcp-jcs-v1`, como cualquier otra firma DCP (§6.1).
6. **Reanudación en el núcleo.** En cada lado ahorra una firma compuesta y una verificación, y la admisión puede
   reutilizar un resultado en caché, a costa de un binder, un estado de un solo uso compartido por todas las instancias del respondedor, una superficie de
   reflexión y una segunda disposición de la transcripción. Se ha trasladado a una extensión (§12).

<a id="5-building-blocks"></a>

## 5. Componentes básicos

### 5.1 Suite

Se define una suite: **`XWING_SHA256_AES256GCM`**.

| Componente | Elección |
|---|---|
| KEM | X-Wing [XWING]: clave pública de 1216 bytes (`pk_M ∥ pk_X`), texto cifrado de 1120 bytes (`ct_M ∥ ct_X`), secreto compartido de 32 bytes, con las dos comprobaciones de §5.2 |
| Hash | SHA-256 (transcripción, HKDF) |
| KDF | HKDF-SHA256 [RFC5869] con las etiquetas de §6.2 |
| AEAD | AES-256-GCM, nonce de 12 bytes, etiqueta AEAD de 16 bytes |

El identificador `x25519-ml-kem-768` de r1 no se reutiliza. Una suite futura (por ejemplo, con ChaCha20-Poly1305 o
ML-KEM-1024) recibe un identificador nuevo y pasa por §11.

**Suites de firma.** Se define una: **`ed25519+ml-dsa-65`**, una firma compuesta en la vinculación `pq_over_classical`
de [DCP-AI v2.0 §5.1](../../../../../spec/DCP-AI-v2.0.md). `ed25519+slh-dsa-192f` puede añadirse más adelante
mediante la misma negociación. En r2 nunca se acepta una firma solo clásica (G7).

<a id="52-x-wing-requirements"></a>

### 5.2 Requisitos de X-Wing

- Las claves públicas y los textos cifrados viajan en base64 canónico con relleno, de exactamente 1216 y 1120 bytes;
  cualquier otra cosa se rechaza antes de cualquier operación KEM.
- Antes de encapsular, R ejecuta sobre `pk_M` la comprobación de la clave de encapsulación de ML-KEM de
  [FIPS203 §7.2].
- **Añadido a X-Wing:** una salida de X25519 toda a ceros (un `pk_X` o `ct_X` de orden bajo) aborta el handshake.
  [XWING] no hace esa comprobación y las bibliotecas difieren, así que el comportamiento se fija aquí, como hace
  RFC 10024 §4.3 para TLS. Solo afecta a entradas maliciosas.
- El iniciador genera un par de claves X-Wing nuevo para cada handshake y cada renovación de claves, lo usa una vez y
  borra la clave privada en cuanto se deriva el secreto compartido.
- En todo lo demás, las implementaciones siguen [XWING] exactamente. El combinador incluye el texto cifrado y la clave
  pública de X25519 y omite los de ML-KEM. El borrador dice que esa omisión depende de cómo funciona la transformación
  de Fujisaki–Okamoto de ML-KEM y que no se sabe si es segura para los KEM en general; el artículo de X-Wing lo
  demuestra para ML-KEM-768 [XWING-PAPER], y [HYBRID-KEMS] §6.1.2 nombra la propiedad que necesita (C2PRI). Bajo este
  identificador de suite no puede usarse ningún otro KEM poscuántico.
- Una implementación cuya biblioteca de ML-KEM no pueda derivar claves a partir de una semilla puede conservar la
  clave privada expandida de su propio par de claves efímero ([XWING] §5.5.1 permite guardar en caché la clave
  expandida); el formato de transmisión, la encapsulación, la desencapsulación y el combinador no cambian. Los problemas
  de vinculación señalados para claves ML-KEM expandidas formadas de manera maliciosa [SCHMIEG] [CDM24] no se aplican a
  un par de claves que la propia parte generó y que nunca importa. Aun así, debe superar los vectores de encapsulación
  y del combinador (§14).

<a id="53-notation"></a>

### 5.3 Notación

- `C(x)`: los bytes canónicos `dcp-jcs-v1` del valor JSON `x`
  ([CANONICALIZATION_PROFILE.md](../../../../../spec/CANONICALIZATION_PROFILE.md)).
- `H(x)`: SHA-256. `HMAC`: HMAC-SHA256. `∥`: concatenación. `u8`, `u16be`, `u32be`, `u64be`: enteros big-endian.
- El base64 usa el alfabeto estándar, con relleno y en forma canónica; el hexadecimal va en minúsculas. Los
  decodificadores rechazan la entrada no canónica.
- Todas las etiquetas que siguen empiezan con el prefijo `"dcp-a2a-r2 "`. El identificador del protocolo en la
  transmisión es `"dcp-a2a/r2"`.

<a id="6-transcript-and-key-schedule"></a>

## 6. Transcripción y programa de claves

<a id="61-transcript-and-json-handling"></a>

### 6.1 Transcripción y tratamiento del JSON

La transcripción es una lista de cadenas de bytes `e1, e2, ...` (§7 indica cuáles). Después de `k` entradas:

```
TH(k) = H( "dcp-a2a-r2 transcript" ∥ 0x00 ∥ u32be(len(e1)) ∥ e1 ∥ ... ∥ u32be(len(ek)) ∥ ek )
```

Las entradas JSON entran en el hash como sus bytes canónicos, y cada mensaje pasa por las mismas comprobaciones de
ingreso que la admisión desde bytes ([perfil de admisión](../../../../../spec/profiles/admission/README.md):
`NUMBER_NOT_PORTABLE`, `INGRESS_PARSER_MISMATCH`): decodificación UTF-8 en la que cualquier error es fatal, sin claves
duplicadas, sin surrogates aislados, solo enteros portables.

- **Las partes en claro** (HELLO y la parte en claro de WELCOME y de CONFIRM) pueden volver a codificarse en un
  transporte, así que el receptor calcula el hash de `C(parse(bytes))`. Por tanto, el espacio en blanco y el orden de
  los miembros del JSON son libres; todo *valor* base64 y hexadecimal que contengan debe seguir siendo canónico.
- **Los textos en claro sellados** nunca atraviesan un transporte que vuelva a codificarlos, así que deben (MUST) ser
  ya canónicos: el receptor comprueba `bytes == C(parse(bytes))` y aborta en caso contrario. Sus miembros entran
  entonces en la transcripción como `C(member)`.

Cada lado calcula el hash exactamente de aquello sobre lo que actúa, así que una diferencia de analizador entre dos
implementaciones solo puede hacer fallar un handshake, nunca hacer que las partes acuerden contenidos distintos.

<a id="62-labeled-hkdf"></a>

### 6.2 HKDF con etiquetas

Como en TLS 1.3 [TLS13 §7.1], con el prefijo de §5.3:

```
HKDF-Expand-Label(S, L, Ctx, N) = HKDF-Expand(S, u16be(N) ∥ u8(len("dcp-a2a-r2 " ∥ L)) ∥ "dcp-a2a-r2 " ∥ L
                                              ∥ u8(len(Ctx)) ∥ Ctx, N)
Derive-Secret(S, L, TH)         = HKDF-Expand-Label(S, L, TH, 32)
Traffic(S)                      = key: HKDF-Expand-Label(S, "key", "", 32), iv: HKDF-Expand-Label(S, "iv", "", 12)
Finished-Key(S)                 = HKDF-Expand-Label(S, "finished", "", 32)
```

<a id="63-full-handshake"></a>

### 6.3 Handshake completo

```
ss     = X-Wing shared secret                                   (32 bytes)
HS     = HKDF-Extract(salt = 0^32, IKM = ss)
hs_i2r = Derive-Secret(HS, "i hs traffic", TH(2))               hs_r2i = Derive-Secret(HS, "r hs traffic", TH(2))
MS     = HKDF-Extract(salt = Derive-Secret(HS, "derived", H("")), IKM = 0^32)
ap_i2r[0] = Derive-Secret(MS, "i ap traffic", TH(9))            ap_r2i[0] = Derive-Secret(MS, "r ap traffic", TH(9))
sid    = Derive-Secret(MS, "session id", TH(9))                 session_id = hex(sid)   (64 characters)
```

`session_id` es público; es el único identificador de sesión, en los registros, en las entradas de auditoría de
DCP-04 §6 y para la verificación entre cadenas. Las claves de aplicación provienen de la transcripción completa
`TH(9)`, así que vinculan ambas identidades; r2 no tiene 0.5-RTT ni datos tempranos. Cada parte borra `ss`, `HS`, los
secretos del handshake y las claves de Finished una vez procesado `A2A_CONFIRM`.

<a id="7-messages"></a>

## 7. Mensajes

Los mensajes del handshake son objetos JSON con esquemas que se añadirán en `schemas/v2/a2a/`. Sus miembros conocidos
son fijos, con una excepción para la extensibilidad: un objeto opcional `extensions` cuyos miembros desconocidos el
receptor ignora, pero que forman parte de la entrada incluida en el hash (§11). Las listas de ofertas contienen cadenas
restringidas por un patrón, no por una enumeración, así que un valor de una revisión posterior se ignora en lugar de
rechazarse.

<a id="71-a2a_hello-i-r-clear"></a>

### 7.1 `A2A_HELLO` (I → R, en claro)

```json
{
  "type": "A2A_HELLO",
  "protocols": ["dcp-a2a/r2"],
  "suites": ["XWING_SHA256_AES256GCM"],
  "signature_suites": ["ed25519+ml-dsa-65"],
  "kem_share": { "suite": "XWING_SHA256_AES256GCM", "public_key_b64": "<1216 bytes>" },
  "nonce": "<32 random bytes, hex>",
  "responder_agent_id": "agent:acme-purchasing-001",
  "min_security_tier": "elevated",
  "extensions": {}
}
```

`responder_agent_id` es el agente que I quiere. I también conoce, por su propia configuración o por un directorio en
el que confía (§8.2), el `human_id` del principal que espera para ese agente; esa expectativa es local y no se envía.
Transcripción: `e1 = C(HELLO)`.

<a id="72-r-on-hello"></a>

### 7.2 R al recibir HELLO

R comprueba: `type`; que `protocols` contiene `"dcp-a2a/r2"`; que `kem_share.suite` es una suite que R admite y figura
en `suites` (R debe (MUST) usar la suite de `kem_share` o rechazar con `unsupported_suite`; un mecanismo de reintento
queda para una revisión posterior, §11); el tamaño y la codificación de la clave de §5.2; que `nonce` tiene 64
caracteres hexadecimales en minúsculas; que `responder_agent_id` es un agente que R aloja (si no, `unknown_agent`); que
`min_security_tier` es un nivel conocido; que hay al menos una suite de firma en común. Aquí se aplican los límites de
tasa (§16). Solo entonces encapsula R.

### 7.3 `A2A_WELCOME` (R → I)

Parte en claro:

```json
{
  "type": "A2A_WELCOME",
  "protocol": "dcp-a2a/r2",
  "suite": "XWING_SHA256_AES256GCM",
  "nonce": "<32 random bytes, hex>",
  "kem_ciphertext_b64": "<1120 bytes>",
  "extensions": {},
  "sealed_b64": "<AEAD ciphertext and tag>"
}
```

`e2 = C(WELCOME without sealed_b64)`. R calcula `ss` encapsulando hacia `kem_share`, y después `HS` y `hs_r2i`.

Parte sellada, AES-256-GCM bajo `Traffic(hs_r2i)` con el nonce `iv` (secuencia 0) y AAD `TH(2)`; el texto en claro es
la forma canónica de:

```json
{
  "identity": {
    "agent_id": "agent:acme-purchasing-001",
    "bundle": { "...SignedBundleV2..." },
    "signature_suite": "ed25519+ml-dsa-65",
    "accepted_signature_suites": ["ed25519+ml-dsa-65"],
    "resolved_security_tier": "elevated",
    "delegation": { "...optional, §8.5..." }
  },
  "auth": { "...composite signature over TH(3), §7.5..." },
  "finished_b64": "<HMAC(Finished-Key(hs_r2i), TH(4))>"
}
```

`e3 = C(identity)`, `e4 = C(auth)`, `e5 = finished` (los 32 bytes brutos).

### 7.4 `A2A_CONFIRM` (I → R)

Parte en claro `{ "type": "A2A_CONFIRM", "protocol": "dcp-a2a/r2", "sealed_b64": "..." }`;
`e6 = C(CONFIRM without sealed_b64)`. Sellada bajo `Traffic(hs_i2r)`, secuencia 0, AAD `TH(6)`:

```json
{
  "identity": {
    "agent_id": "agent:globex-sales-002",
    "bundle": { "...SignedBundleV2..." },
    "signature_suite": "ed25519+ml-dsa-65",
    "requested_capabilities": ["negotiate", "purchase_order"],
    "delegation": { "...optional, §8.5..." }
  },
  "auth": { "...composite signature over TH(7)..." },
  "finished_b64": "<HMAC(Finished-Key(hs_i2r), TH(8))>"
}
```

`e7 = C(identity)`, `e8 = C(auth)`, `e9 = finished`.

**Cada clave de tráfico del handshake sella exactamente un mensaje.** Una retransmisión reenvía los mismos bytes; un
mensaje nunca se sella dos veces, así que ningún par (clave, nonce) se repite.

<a id="75-handshake-signature"></a>

### 7.5 Firma del handshake

El verificador reconstruye la carga útil firmada; nunca la toma del mensaje recibido:

```json
{
  "type": "a2a_handshake_signature",
  "protocol": "dcp-a2a/r2",
  "role": "responder",
  "human_id": "<signer's principal human_id>",
  "agent_id": "<signer's agent_id>",
  "transcript_hash": "<hex of TH(3) for R, TH(7) for I>",
  "classical_kid": "<kid of the Ed25519 key>",
  "pq_kid": "<kid of the ML-DSA-65 key>"
}
```

`auth` es un `composite_sig` (`pq_over_classical`) sobre `"DCP-AI.v2.A2AHandshake" ∥ 0x00 ∥ C(payload)`, con el paso
clásico y el paso PQ de DCP-AI v2.0 §5.1. Ambos componentes deben (MUST) verificar. `role` da a las dos direcciones
mensajes firmados distintos, como hace TLS 1.3 con sus dos cadenas de contexto de CertificateVerify [TLS13 §4.4.3]. El
par (`human_id`, `agent_id`) es la identidad que se reclama (también está dentro del bundle de la transcripción; se
repite aquí para que la declaración firmada sea explícita). Incluir ambos kids hace que el componente clásico se
comprometa con la clave poscuántica que lo acompaña.

El contexto nuevo se añadiría a los contextos aceptados de los cuatro SDK y se mantendría fuera del mapa congelado
`DCP_CONTEXTS` de 19 entradas, como se hizo con `DCP-AI.v2.MandateAcknowledgment` (DCP-AI v2.0 §4.1, nota del
07/11/2026), de modo que el vector `domain_separation_all_contexts` no cambia.

<a id="76-processing"></a>

### 7.6 Procesamiento

**I al recibir WELCOME:** comprueba la parte en claro frente a su oferta (protocolo, suite igual a `kem_share.suite`);
desencapsula (con las comprobaciones de §5.2); deriva `HS`, `hs_r2i`, `hs_i2r`; abre la parte sellada; comprueba la
forma canónica; aplica §8 a `identity` (admisión, el par igual al par esperado, suite de firma ofrecida, regla del
nivel); verifica `auth` sobre `TH(3)` con las claves del pasaporte que nombran sus kids; verifica Finished sobre `TH(4)`
en tiempo constante.

**R al recibir CONFIRM:** abre con `hs_i2r`; comprueba la forma canónica; aplica §8 a la identidad (admisión, la
política de aceptación de R para ese par, suite de firma en `accepted_signature_suites`); verifica `auth` sobre `TH(7)`;
verifica Finished sobre `TH(8)`; deriva `MS`, los secretos de aplicación y `session_id`; y después envía el registro
`established` (§9.4), el primer registro `r2i` de la época 0.

**I al recibir `established`:** la sesión queda abierta; I no envía datos de aplicación antes de recibirlo. R no envía
nada antes de haber procesado CONFIRM.

**Los fallos durante el handshake** lo terminan con un `A2A_REJECT` en claro (§11) o cerrando la conexión; nunca
vuelven a usar una clave de tráfico del handshake. Los fallos después de `established` usan un registro `close`
cifrado.

Todo el handshake mantiene el límite de 10 segundos de DCP-04 §7.1.

<a id="8-peer-authentication-and-admission"></a>

## 8. Autenticación y admisión de la contraparte

<a id="81-what-authenticated-means"></a>

### 8.1 Qué significa «autenticado»

Una parte queda autenticada como el par (`human_id`, `agent_id`) cuando se cumple todo lo siguiente. Solo entonces se
anota el par como contraparte (`counterparty_agent_id` y un `counterparty_human_id` nuevo en las entradas de auditoría
de DCP-04 §6), y las políticas locales se indexan por el par, nunca solo por `agent_id`.

1. Su bundle verifica con `verifySignedBundleV2` (o el equivalente del SDK) exactamente en el modo `hybrid_required`
   (`pq_only` no lo satisface, como en `strict-v1`), con un desfase de reloj de 30 s como máximo.
2. El bundle está **admitido**: el principal está en el conjunto de confianza local, ambos componentes de las firmas
   del principal están anclados en claves de confianza ([docs/ADMISSION.md](../../../../../docs/ADMISSION.md)), y una
   instantánea de revocación cuya antigüedad no supera el límite de la política (300 s de forma predeterminada) cubre
   al agente, a cada clave que verificó una firma del bundle, a las dos claves de firma del handshake y, con
   delegación, a los mandatos y los delegadores, como hace la admisión delegada. Ninguno revocado ni desconocido.
3. `human_id` es el principal admitido y `agent_id` es el `agent_id` del pasaporte. Para R, el par es igual al par que
   I esperaba (§7.1). Donde la configuración local enumera los valores de `agent_id` que puede usar un principal, el par
   debe figurar en la lista.
4. `auth.classical.kid` y `auth.pq.kid` nombran claves de ese pasaporte, con los algoritmos de la suite de firma,
   `active` y dentro de su ventana de validez en el momento del handshake.
5. La firma del handshake y el MAC de Finished verifican (§7.5, §6).
6. El bundle tiene un `session_expires_at` en el futuro; si tiene `intended_verifier`, es igual al `agent_id` del
   agente local (un bundle dirigido a otro se rechaza).

La audiencia y la frescura provienen de la firma del handshake, que cubre ambos nonces y ambas identidades. Por eso el
bundle funciona como un certificado y no hace falta emitirlo por contraparte ni por sesión; su `session_expires_at` es
su caducidad. Por esa razón r2 no usa el perfil `strict-v1` (que exige un `intended_verifier` igual al verificador
local y una ventana de sesión de 300 s como máximo). La propuesta es un perfil de admisión dedicado y versionado,
`a2a-peer-v1`, con las reglas 1, 2, 3 y 6, una lista opcional por principal de los valores de `agent_id` permitidos y
una duración máxima configurable del bundle (se recomiendan 24 h).

<a id="82-trust-directories-and-organizational-trust-dcp-04-2-5"></a>

### 8.2 Confianza, directorios y confianza organizativa (DCP-04 §2, §5)

DCP-04 §5.1 pasa de «confianza tras la verificación mutua de los bundles» a «confianza tras la autenticación mutua
(§8.1)». Un directorio de agentes firmado (DCP-04 §2.1, §5.2) puede usarse para llenar el conjunto de confianza, para
indicar a I qué `human_id` esperar para un agente o para fijar versiones del protocolo (§11) **solo si lleva una firma
compuesta `pq_over_classical` cuyos dos componentes verifican** con claves en las que confía el operador; la firma del
directorio de DCP-04 §2.1 es hoy una única firma Ed25519, que no cumpliría G7. Si no, el propio operador llena el
conjunto de confianza y los pares esperados. §5.3 (confianza transitiva) no cambia y sigue desactivada de forma
predeterminada.

<a id="83-security-tier"></a>

### 8.3 Nivel de seguridad

`resolved_security_tier = max(min_security_tier of the HELLO, R's own minimum, R's policy floor)` según el orden
routine < standard < elevated < maximum. I rechaza un nivel resuelto inferior a su `min_security_tier`. Ambos valores
están en la transcripción firmada, así que ninguno puede rebajarse en tránsito. El nivel no selecciona los algoritmos
de firma ni de KEM (los fijan G4 y G7); fija parámetros de la sesión: el intervalo de renovación de claves, el
intervalo de los checkpoints de auditoría, la duración máxima de la sesión y los requisitos de admisión del perfil.

<a id="84-capabilities"></a>

### 8.4 Capacidades

`requested_capabilities` lo firma I. R decide cuáles acepta, según las capacidades del pasaporte de I y su propia
política, y devuelve `accepted_capabilities` en el registro `established`. Es información para la aplicación: la
autenticación no autoriza una acción.

<a id="85-delegation-dcp-09-8"></a>

### 8.5 Delegación (DCP-09 §8)

El miembro `delegation` transporta la cadena de mandatos firmada completa y los bundles de los agentes delegadores que
necesita la admisión delegada ([perfil de admisión](../../../../../spec/profiles/admission/README.md)). El receptor
ejecuta la verificación de la cadena de mandatos de DCP-09 y la admisión delegada (que ya exige que el principal de la
cadena sea igual al principal del bundle), y comprueba que el delegado del mandato hoja es el par **autenticado** del
emisor. Como el mandato está dentro de la identidad que cubre la firma del handshake del emisor, muestra que es el
propio agente delegado quien lo presenta en esta sesión. Un fallo de la delegación termina el handshake con
`A2A_REJECT {reason: "mandate_verification_failed"}`.

<a id="86-during-the-session"></a>

### 8.6 Durante la sesión

- **Duración.** Una sesión termina, con `close` y el motivo `timeout`, en el primero de estos momentos: el
  `session_expires_at` del bundle de la contraparte, la caducidad de las claves de firma del handshake de la
  contraparte y la duración máxima de la sesión que fija el perfil. La renovación de claves no la amplía.
- **Revocación.** Cada lado vuelve a comprobar los sujetos de revocación de la contraparte (§8.1, regla 2) en cada
  renovación de claves y al menos cada `max_revocation_age` (300 s de forma predeterminada). Un sujeto revocado termina
  la sesión con `close` y el motivo `revocation`, y con los pasos de DCP-04 §5.4.

<a id="9-record-layer"></a>

## 9. Capa de registros

<a id="91-keys-nonces-and-limits"></a>

### 9.1 Claves, nonces y límites

Cada dirección `d ∈ {i2r, r2i}` y época `n` tiene su propio `(key, iv) = Traffic(ap_d[n])`. El emisor numera sus
registros `seq = 0, 1, 2, ...` por dirección y época; `nonce = iv XOR (0^32 ∥ u64be(seq))` (32 bits a cero y después
la secuencia de 64 bits; [TLS13 §5.3]). Un número de secuencia nunca se reutiliza bajo una misma clave. Con nonces
deterministas no se aplica el límite de invocaciones con IV aleatorio de [SP800-38D §8.3]; sí se aplican los límites
de confidencialidad e integridad de AES-GCM.

- El texto en claro de un registro tiene como máximo 2^20 bytes (1 MiB); la aplicación divide los mensajes de
  aplicación más grandes.
- Por clave, como máximo 2^24 registros **y** como máximo 2^34 bytes de texto en claro, holgadamente por debajo del
  límite de AES-GCM que analiza [TLS13 §5.5] (2^24.5 registros de 2^14 bytes, unos 2^38.5 bytes). Normalmente se llega
  antes al intervalo de renovación de §10.
- Un emisor que alcanza un límite no envía nada más bajo esa clave: I renueva las claves; R envía `rekey_request` y
  espera.
- Un registro cuya etiqueta AEAD no verifica termina la sesión (`close` con el motivo `error` si es posible; si no, se
  corta la conexión).

<a id="92-record-format-and-aad"></a>

### 9.2 Formato del registro y AAD

```json
{ "type": "A2A_RECORD", "session_id": "<64 hex>", "epoch": 0, "seq": 42, "ciphertext_b64": "<ct ∥ tag>" }
```

```
AAD = "dcp-a2a-r2 record" ∥ 0x00 ∥ sid (32 bytes) ∥ u8(direction: 0x01 i2r, 0x02 r2i) ∥ u32be(epoch) ∥ u64be(seq)
```

La AAD tiene una longitud fija, así que ningún campo puede invadir otro. La cabecera del registro no lleva
identificador del emisor ni hora: el emisor queda implícito por la dirección y la clave, y la hora viaja dentro del
texto en claro.

<a id="93-plaintext"></a>

### 9.3 Texto en claro

```json
{ "content_type": "data", "sent_at": "2026-12-01T10:00:00Z", "body": { "...": "..." } }
```

en forma canónica. `sent_at` está autenticado; las comprobaciones entre cadenas de DCP-04 §6.3 lo usan.

<a id="94-content-types"></a>

### 9.4 Tipos de contenido

`established` (r2i, primer registro: `{session_id, accepted_capabilities, resolved_security_tier, rekey_interval,
session_expires_at}`), `data`, `rekey`, `rekey_request`, `rekey_response`, `close`
(`{reason, final_seq, audit_summary_hash}`). La renovación y el cierre viajan dentro del canal protegido; un `close`
en claro se ignora. Los motivos de DCP-04 §4.4 se mantienen. Un tipo de contenido desconocido termina la sesión.

<a id="95-receiving"></a>

### 9.5 Recepción

Como ya hacen las funciones auxiliares de sesión de los SDK (una ventana de 1000, cada secuencia aceptada una sola
vez, la ventana solo avanza después de que la etiqueta AEAD verifica), pero por dirección y época. Un registro cuyo
`session_id` o cuya dirección no coinciden, cuya época no es la actual ni (durante el periodo de gracia de una
renovación, §10) la anterior, o cuyo `seq` no es un entero en `[0, 2^24)`, se rechaza antes de descifrarlo.

<a id="10-rekeying"></a>

## 10. Renovación de claves

Cuando su contador de envío o su recuento de bytes alcanza el intervalo de renovación (1000 registros de forma
predeterminada, como en DCP-04 §4.1; menos en los niveles superiores si el perfil lo indica), I inicia una renovación;
R la pide con `rekey_request`. Solo I la inicia, y como máximo hay una renovación pendiente, así que dos renovaciones
nunca se cruzan.

1. I envía un registro `rekey` (época `n`) cuyo cuerpo es `{ "kem_share": {...fresh X-Wing pk...} }`.
2. R encapsula y contesta con `rekey_response` (época `n`), con el cuerpo `{ "kem_ciphertext_b64": "..." }`.
3. Ambos calculan lo siguiente, donde `C(rekey)` y `C(rekey_response)` son los **textos en claro completos**
   canónicos de los dos registros (tipo de contenido, `sent_at` y cuerpo):
   ```
   TH_rk   = H("dcp-a2a-r2 rekey" ∥ 0x00 ∥ sid ∥ u32be(n+1) ∥ u32be(len(C(rekey))) ∥ C(rekey)
             ∥ u32be(len(C(rekey_response))) ∥ C(rekey_response))
   MS[n+1] = HKDF-Extract(salt = Derive-Secret(MS[n], "derived", H("")), IKM = ss_new)
   ap_i2r[n+1] = Derive-Secret(MS[n+1], "i ap traffic", TH_rk)
   ap_r2i[n+1] = Derive-Secret(MS[n+1], "r ap traffic", TH_rk)
   ```
4. R envía con la época `n+1` después de enviar `rekey_response`; I, después de recibirlo. Como los registros pueden
   llegar desordenados, cada lado acepta registros de **ambas** épocas `n` y `n+1` durante 30 s después de su propio
   cambio, y luego borra todos los secretos de la época `n` y `MS[n]`. La siguiente renovación termina antes ese margen:
   solo se conservan la época actual y la anterior (§9.5).

Mezclar un secreto KEM nuevo permite recuperarse entre épocas frente a un atacante que conoció los secretos de la
época `n` pero permanece pasivo durante la renovación; un atacante que tiene los secretos de la época `n` y es activo
puede suplantar a cualquiera de los dos lados en la renovación. Un trinquete de hash como KeyUpdate de TLS
[TLS13 §4.6.3] no permite esa recuperación. `session_id` no cambia con la renovación.

<a id="11-versioning-extensions-and-negotiation-without-downgrade"></a>

## 11. Versionado, extensiones y negociación sin degradación

- `protocols` enumera, por orden de preferencia, las revisiones del handshake que admite I; hoy solo `"dcp-a2a/r2"`.
  R responde en `protocol` con la primera que admite. `signature_suites` funciona igual. Para `suites`, R debe usar la
  suite de `kem_share` (la única para la que I preparó una clave) o rechazar; un reintento cubierto por la
  transcripción (como HelloRetryRequest de TLS 1.3) debe definirse antes que una segunda suite.
- Los valores desconocidos de las listas de ofertas y los miembros desconocidos de `extensions` se **ignoran**, pero
  permanecen en la entrada incluida en el hash, así que ambas firmas y ambos MAC de Finished los cubren. Quitar o
  reordenar una oferta, o alterar una extensión, hace fallar el handshake.
- **Sin repliegue.** Tras un handshake fallido o rechazado, una implementación no debe (MUST NOT) reintentar con una
  lista de ofertas más corta. `A2A_REJECT` no está autenticado; solo puede terminar el intento.
- **r1 no se habla nunca.** A un mensaje con `protocol_version: "2.0"` o sin `protocols` se le responde con
  `A2A_REJECT {reason: "unsupported_protocol"}` y nunca con un mensaje r1.
- **Fijación por directorio.** Un directorio que cumple los requisitos de §8.2 incorpora
  `a2a_protocols: ["dcp-a2a/r2"]` y `supported_algorithms.kem: ["XWING_SHA256_AES256GCM"]`; I rechaza a un respondedor
  que negocia menos de lo que anuncia su directorio firmado. Esto protege los primeros contactos frente a la
  eliminación de versiones en cuanto exista una revisión posterior.
- Una revisión futura recibe un identificador nuevo, etiquetas nuevas y un contexto de firma nuevo.

`A2A_REJECT` es `{ "type": "A2A_REJECT", "reason": "<code>", "protocols"?: [...] }`, con los códigos
`unsupported_protocol`, `unsupported_suite`, `unknown_agent`, `busy`, `authentication_failed`, `admission_failed`,
`mandate_verification_failed` y, con §12, `resumption_rejected`.

<a id="12-resumption-extension"></a>

## 12. Extensión de reanudación

No se propone para una primera implementación: una sesión perdida o caducada se sustituye por un handshake completo.
Si más adelante se quiere la reanudación, se negocia como una extensión (`extensions.resumption`) y funciona así.

**Ticket.** Después de §7.6, cada lado puede derivar `res = Derive-Secret(MS, "resumption", TH(9))` y guardar un
ticket: `res`, **su propio rol** en esa sesión, el par y el hash del bundle de la contraparte, el nivel resuelto, las
capacidades aceptadas y la hora del handshake original, autenticado con firmas. Los tickets duran como máximo `min(24 h from that original
handshake, the peer bundle's session_expires_at, the expiry of the peer's handshake keys)`; reanudar nunca amplía esa
duración total (TLS 1.3 recomienda limitar la duración total del material de claves derivado del handshake original
sin PSK, teniendo en cuenta la duración del certificado de la contraparte y la revocación [TLS13 §4.6.1]).

```
ES          = HKDF-Extract(salt = 0^32, IKM = res)
rid         = hex(HKDF-Expand-Label(ES, "resumption id", "", 16))
binder_key  = Finished-Key(Derive-Secret(ES, "res binder",
                 H(u8(len(I_pair)) ∥ I_pair ∥ u8(len(R_pair)) ∥ R_pair)))   where X_pair = C([human_id, agent_id])
binder      = HMAC(binder_key, TH over the single entry C(RESUME without binder_b64))
HS          = HKDF-Extract(salt = Derive-Secret(ES, "derived", H("")), IKM = ss_new)
```

**Mensajes.**

```
I → R  A2A_RESUME   { type, protocols, suites, resumption_id: rid, kem_share, nonce, binder_b64 }
R → I  A2A_RESUMED  { type, protocol, suite, nonce, kem_ciphertext_b64, sealed_b64 }      sealed: { finished_b64 }
I → R  A2A_CONFIRM  { type, protocol, sealed_b64 }                                       sealed: { finished_b64 }
R → I  A2A_RECORD [established]
```

A partir de `HS`, el programa de claves es el de §6.3 con la transcripción `e1 = C(RESUME)` (con el binder), `e2 = C(RESUMED without
sealed_b64)`, `e3 = R finished over TH(2)`, `e4 = C(CONFIRM without sealed_b64)`, `e5 = I finished over TH(4)`; los
secretos de aplicación, el `res` nuevo y el `session_id` nuevo usan `TH(5)`.

**Reglas.**

- **Roles.** R solo acepta un ticket que tiene **como respondedor**, e I solo reanuda con un ticket que tiene como
  iniciador; la clave del binder mezcla ambos pares en un orden fijo, primero el iniciador y después el respondedor.
  Por eso falla un RESUME reflejado hacia su propio emisor (el ataque Selfie contra PSK de TLS 1.3 [SELFIE]).
- R verifica el binder y después **marca el ticket como usado antes de responder**; un `rid` usado, desconocido o
  caducado recibe `A2A_REJECT {reason: "resumption_rejected"}` e I ejecuta un handshake completo (una ruta más fuerte,
  no una degradación).
- **Ambos** lados vuelven a ejecutar la parte de revocación de la admisión (§8.1, regla 2) y comprueban que el
  principal de la contraparte sigue en el conjunto de confianza antes de completar la reanudación.
- El `nonce` y el `kem_ciphertext` nuevos de R son el **desafío**: el Finished de I los cubre, así que un
  `A2A_RESUME` reproducido no produce nada sin `res` y sin la clave privada efímera de X-Wing.
- La sesión reanudada tiene claves nuevas, un `session_id` nuevo, un ticket nuevo y contadores desde 0; el ticket
  antiguo se borra. La entrada de auditoría `a2a_session_resumed` registra `previous_session_id`.
- Varias instancias de R detrás de un mismo endpoint deben compartir la marca de «usado» de forma atómica, o no
  ofrecer la reanudación.

<a id="13-migration-and-coexistence"></a>

## 13. Migración y coexistencia

Ningún SDK implementa el `A2A_CONFIRM`, el `A2A_ESTABLISHED` ni la derivación de claves de DCP-04 §3.4 (véanse las
notas de implementación de [DCP-04](../../../../../spec/DCP-04.md)), así que no hay tráfico r1 con el que mantener la
compatibilidad. Los pasos propuestos:

1. **Implementación**, tras una API nueva en cada SDK que ejecute toda la máquina de estados, sin claves de sesión
   aportadas por quien llama. Primero TypeScript y Go, después Python y Rust, con vectores compartidos desde el primer
   SDK.

   **Hecho el 02/12/2026** en los cuatro SDK, como código fuente en `main` que no está en ninguna versión publicada. La
   API está en la [referencia de la API](../../../../../docs/API_REFERENCE.md#a2a-handshake-r2). Los cuatro SDK
   reproducen los vectores de §14: cada mensaje del handshake y cada registro que producen coinciden con ellos byte a
   byte. Python comprueba la mitad ML-KEM de X-Wing con claves expandidas registradas (§15). Esta primera
   implementación deja fuera:

   - la delegación: un `delegation` no nulo se rechaza con `mandate_verification_failed`;
   - la reanudación (§12);
   - HelloRetry;
   - la fijación por directorio (§11): el iniciador pasa el par que espera;
   - los esquemas JSON de los mensajes;
   - WASM.

   Las funciones auxiliares de r1 no cambian hasta la versión que incluya r2.
2. **Texto normativo**, cuando dos SDK interoperen con los vectores: DCP-04 §3 y las partes criptográficas de §4,
   sustituidos por r2; §1.2, §2.1 (firma compuesta del directorio, `a2a_protocols`), §5, §6 (par de la contraparte),
   §8 y §9 (la conformidad nombra r2), actualizados; DCP-09 §8, el perfil A2A, el perfil criptográfico (X-Wing), el
   perfil de admisión (`a2a-peer-v1`) y DCP-AI v2.0 §4.1 (contexto nuevo), actualizados; el aviso de §3, retirado.
3. **Funciones auxiliares existentes.** Las funciones auxiliares que construyen mensajes r1, y las funciones
   auxiliares de sesión que protegen mensajes con una clave que aporta quien llama, quedan obsoletas en la versión que
   incluya r2, con una referencia a la API nueva, y se retiran en la siguiente versión mayor de cada SDK. Nunca
   interoperan con r2: los tipos de mensaje y los campos difieren. El código interno del KEM híbrido se sustituye por
   X-Wing; una función de bundle sellado, si se quisiera más adelante, usaría HPKE [RFC9180] con `MLKEM768-X25519`
   [HPKE-PQ].

<a id="14-planned-test-vectors"></a>

## 14. Vectores de prueba previstos

Un archivo nuevo, `tests/interop/v2/a2a_r2_vectors.json`, que consumen los cuatro SDK (y WASM si expone r2), más los
vectores de X-Wing de [XWING], copiados con atribución. La primera implementación los guarda en ese mismo archivo, en
la sección `xwing_draft`, y los KAT del NIST no se tocan. Los vectores firman ML-DSA-65 de forma determinista. Un SDK
cuya firma ML-DSA-65 sea aleatorizada verifica estas firmas y no las reproduce.

**Positivos.**

1. X-Wing: generación de claves a partir de una semilla, encapsulación con aleatoriedad fija, desencapsulación (de
   [XWING]); solo el combinador (dados `ss_M`, `ss_X`, `ct_X`, `pk_X`) para los SDK sin ML-KEM con semilla.
2. HKDF con etiquetas: cada etiqueta de §6 y §10 (y de §12) con entradas fijas.
3. Transcripción: objetos HELLO, WELCOME y CONFIRM fijos → `e1..e9`, `TH(1..9)`; el mismo HELLO vuelto a codificar con
   otro espacio en blanco y otro orden de los miembros → el mismo `e1`.
4. Programa de claves: `ss` y transcripción fijos → `HS`, secretos del handshake, claves, IV, claves de Finished, `MS`,
   secretos de aplicación, `session_id`.
5. Handshake completo con semillas efímeras, nonces y claves Ed25519/ML-DSA-65 fijos, registrado como una
   transcripción que cada SDK debe aceptar en los roles de iniciador y de respondedor.
6. Registros: clave, IV, época, seq, texto en claro → nonce, AAD, texto cifrado; ambas direcciones.
7. Renovación de claves: entradas fijas → secretos nuevos; registros de ambas épocas aceptados durante el periodo de
   gracia.
8. Un HELLO con un valor de oferta desconocido y una extensión desconocida → aceptado, y ambos están en `e1`.

**Negativos** (cada uno debe fallar en el paso indicado).

9. Una contraparte que presenta el bundle válido de otro agente sin tener las claves de su pasaporte → rechazada en
   `auth`.
10. Par de identidad: el bundle válido de un principal de confianza para un `agent_id` que I espera bajo otro
    `human_id` → rechazado (regla 3); lo mismo para la visión que R tiene de I cuando la política de R nombra el par.
11. Cualquier miembro o extensión del HELLO alterado en tránsito (lista de ofertas, nivel, `responder_agent_id`,
    `kem_share`) → la firma o el Finished de R falla en I.
12. Firma con una clave que no está en el pasaporte, con una clave revocada o caducada, con `role`, `human_id` o
    `agent_id` erróneos, con un `composite_sig` solo clásico o con un componente PQ que no verifica.
13. Un bundle que verifica pero no está admitido (principal desconocido); una clave revocada que firmó el bundle (no
    una clave de firma del handshake).
14. `intended_verifier` que nombra a otro agente; `session_expires_at` caducado; desfase de reloj de más de 30 s.
15. La parte X25519 de `ct` sustituida por una codificación no canónica equivalente → `ss` distinto, Finished falla;
    un `pk_X` o `ct_X` de orden bajo → salida de X25519 toda a ceros → abortar, en todos los SDK.
16. Una clave de encapsulación ML-KEM que no supera la comprobación de FIPS 203 §7.2 → R la rechaza.
17. Texto en claro sellado que no está en forma canónica, o con una clave duplicada, un surrogate aislado o un entero
    no portable.
18. Registros: `seq` reutilizado, `seq` fuera de la ventana, registro reflejado hacia su emisor (la otra dirección),
    época errónea, `session_id` erróneo, `seq ≥ 2^24`, texto en claro de más de 2^20 bytes, fallo de la etiqueta AEAD
    (la sesión termina).
19. `close` o `rekey` enviados en claro → se ignoran; falsificados dentro de un registro → la etiqueta AEAD falla.
20. Un directorio con una firma solo Ed25519 usado para llenar el conjunto de confianza o fijar versiones → rechazado
    para ese uso.
21. Sesión más allá del `session_expires_at` del bundle de la contraparte; contraparte revocada a mitad de la sesión →
    `close` con `revocation`.
22. Delegación: cadena de mandatos válida cuyo delegado hoja no es el par autenticado; falta el bundle de un
    delegador.
23. Un `A2A_HELLO` de r1 (`protocol_version: "2.0"`) → `unsupported_protocol`, nunca una respuesta r1.
24. `session_id` de otra longitud o con otras mayúsculas o minúsculas → rechazado.
25. Con §12: `A2A_RESUME` reproducido (`rid` usado); un RESUME reflejado hacia su emisor (ticket que tiene como
    iniciador); reanudación después de la revocación de la contraparte, o después de que su principal haya salido del
    conjunto de confianza; binder con un `res` erróneo o con pares erróneos; reanudación más allá de 24 h desde el
    handshake original.

<a id="15-impact-on-the-sdks-specifications-and-documentation"></a>

## 15. Impacto en los SDK, las especificaciones y la documentación

| SDK | X-Wing | Otras primitivas | Trabajo |
|---|---|---|---|
| TypeScript `@dcp-ai/sdk` | `@noble/post-quantum` 0.5.4, que ya es una dependencia, exporta `XWing` (el mismo orden de componentes, combinador y etiqueta que [XWING]; su X25519 rechaza una salida toda a ceros) | HKDF, AES-256-GCM y SHA-256 de `node:crypto`; la firma compuesta existente | Módulo A2A r2 nuevo (máquina de estados, programa de claves, registros), esquemas, vectores; las funciones auxiliares de r1 pasan a estar obsoletas. |
| Go `sdks/go/v2` | Compuesto con la biblioteca estándar de Go 1.26: `crypto/mlkem` (acepta una semilla de 64 bytes, así que la generación de claves X-Wing a partir de una semilla es exacta), X25519 de `crypto/ecdh` (rechaza una salida toda a ceros) y `crypto/sha3`. `crypto/hpke` tiene el mismo KEM (`MLKEM768X25519`, id `0x647a`), pero solo detrás de HPKE. | `crypto/hkdf`, `crypto/aes` + `cipher.NewGCM`, la firma compuesta existente | Archivos r2 nuevos en `dcp/v2`; las funciones auxiliares de r1 pasan a estar obsoletas. |
| Python `dcp-ai` | No hay X-Wing empaquetado; se compone con `cryptography` (X25519, rechaza la salida toda a ceros), `hashlib.sha3_256` y ML-KEM-768 de `pqcrypto` | HKDF y AESGCM de `cryptography` (las funciones auxiliares de sesión ya usan AESGCM) | Módulo r2 nuevo. `pqcrypto` no puede derivar claves ML-KEM a partir de una semilla. Por eso el SDK conserva la clave privada expandida de su propio par de claves (§5.2). Comprueba la mitad ML-KEM de los vectores de generación de claves y de encapsulación con sus claves expandidas registradas. La interoperabilidad en la transmisión no se ve afectada. |
| Rust `dcp-ai` (y WASM) | `fips203` (presente) + X25519 de `curve25519-dalek` (que rechaza explícitamente una salida no contributiva) + `sha3` (presente) | Dependencias nuevas para HKDF/HMAC y AES-GCM (`hkdf`, `hmac` y `aes-gcm` de RustCrypto) | Módulo r2 nuevo con su propia capa de registros; WASM no lo expone. |

**Especificaciones y esquemas:** DCP-04 (§1.2, §2.1, §3, §4, §5, §6, §8, §9 y las notas de implementación), DCP-09
§8, el perfil A2A, el perfil criptográfico, el perfil de admisión (`a2a-peer-v1`), DCP-AI v2.0 §4.1 (un contexto) y
§19, `schemas/v2/a2a/*.schema.json` (nuevo), el directorio de agentes (`a2a_protocols`, firma compuesta), el registro
de cambios, la referencia de la API y la matriz de interoperabilidad, y todos los documentos públicos en cinco idiomas.
`dcp-jcs-v1` se usa sin cambios; el contexto nuevo es una etiqueta nueva, no un cambio de una existente; ningún KAT del
NIST cambia.

<a id="16-security-argument-and-residual-risks"></a>

## 16. Argumento de seguridad y riesgos residuales

| Objetivo | Por qué r2 lo cumple | Riesgo residual |
|---|---|---|
| G1 | La firma compuesta de la contraparte cubre `TH`, que contiene ambos nonces, ambos valores del KEM, la negociación completa y su propio par (y, en el caso de I, la identidad y la firma de R). Solo quien tiene las claves del pasaporte de un bundle admitido de ese principal puede producirla. Finished vincula la identidad a la clave (SIGMA). Cada lado comprueba el par, no el `agent_id`. | La autenticación es tan buena como la admisión: una clave de principal de confianza, o una clave de pasaporte robada y aún no revocada, autentica a quien la tenga hasta que surten efecto la revocación y el límite de antigüedad de la instantánea. Sin una lista por principal de valores de `agent_id`, un principal puede nombrar libremente a sus agentes (solo dentro de su propio `human_id`). |
| G2 | Los únicos secretos de largo plazo son claves de firma; la clave de sesión proviene de secretos X-Wing efímeros que se borran después de usarlos. | Los secretos de aplicación deben borrarse a su tiempo (periodo de gracia de la renovación). |
| G3 | Cada mensaje, incluidas las ofertas y extensiones ignoradas, es una entrada de la transcripción; las firmas y los MAC la cubren; las claves de aplicación se derivan de la transcripción completa. | Una diferencia de analizador entre implementaciones puede hacer fallar un handshake, nunca hacer que las partes discrepen (§6.1). |
| G4 | X-Wing es IND-CCA si lo es ML-KEM-768 o X25519 [XWING-PAPER]; `pk` y `ct` también están en la transcripción; las comprobaciones de salida toda a ceros y de la clave de encapsulación están fijadas. | Que las implementaciones de X-Wing sean correctas; vectores de §14. |
| G5 | Solo con §12: binder vinculado a ambos pares y roles, ticket de un solo uso, nonce y KEM nuevos del respondedor, ambos MAC de Finished, claves e identificadores nuevos, duración total contada desde el handshake original. | Los respondedores distribuidos deben compartir la marca de «usado». |
| G6 | Secretos, claves e IV separados, byte de dirección en la AAD, contadores por dirección; la reflexión falla en la etiqueta AEAD. | — |
| G7 | Ambos componentes de la firma son obligatorios; el componente clásico se compromete con el kid PQ; los directorios cuentan solo con una firma compuesta. | El propio conjunto de confianza es configuración del operador: su integridad depende del operador. |
| G8 | Las ofertas están en la transcripción firmada; sin repliegue; fijación mediante directorios que cumplen los requisitos; el nivel es un máximo firmado. | Un primer contacto sin un directorio que cumpla los requisitos no tiene fijación (solo la transcripción). |
| G9 | Duración limitada por el bundle y las claves de la contraparte; revocación comprobada de nuevo en cada renovación y cada `max_revocation_age`. | Hasta `max_revocation_age` (300 s de forma predeterminada) entre la revocación y el final de la sesión. |

Otras notas:

- **La identidad del respondedor** se revela a cualquiera que envíe un HELLO, como en TLS 1.3. `responder_agent_id`
  es visible para los observadores pasivos.
- **Denegación de servicio.** R realiza una encapsulación, una firma compuesta y trabajo de admisión por cada HELLO
  antes de conocer a I. Sobre transportes orientados a conexión (WebSocket, gRPC) no hay reflexión hacia direcciones
  falsificadas; los límites de tasa de DCP-04 §8.3 se mantienen. Una cookie sin estado (como en IKEv2 o la cookie de
  HelloRetryRequest de TLS) puede añadirse en una revisión posterior mediante §11 si hace falta.
- **Análisis formal.** Antes de congelar el texto normativo, se recomienda un modelo de r2 en Tamarin o ProVerif
  (autenticación del par, secreto, acuerdo sobre la transcripción, la renovación de claves y, si se adopta, la
  reanudación, incluida la reflexión), como se analizaron TLS 1.3 y PQNoise.

<a id="17-proposed-choices-and-open-questions"></a>

## 17. Decisiones propuestas y preguntas abiertas

Donde una fila se aplica al código, la primera implementación (§13) sigue la respuesta propuesta. Aplica directamente
las reglas de §8.1; no se publica ningún perfil `a2a-peer-v1`. Las funciones auxiliares de r1, `x25519-ml-kem-768` y
los directorios no cambian.

| Pregunta | Respuesta propuesta |
|---|---|
| ¿Firmas del handshake solo clásicas para el nivel `routine`? | No: siempre compuestas (G7, una sola ruta de código). |
| Perfil de admisión para contrapartes A2A | Un perfil nuevo y versionado, `a2a-peer-v1` (§8.1), en lugar de `strict-v1` con bundles por contraparte. |
| Reanudación | No en una primera implementación; §12 queda como extensión especificada. |
| Identidades cifradas en WELCOME y CONFIRM | Sí: protege a I y los mandatos; para R no tiene coste adicional. |
| Funciones auxiliares de r1 | Obsoletas cuando se publique r2; retiradas en la siguiente versión mayor de cada SDK. |
| Identificador del KEM | `XWING_SHA256_AES256GCM`; `x25519-ml-kem-768`, retirado. |
| Directorios de agentes usados para la confianza o la fijación | Se exige una firma compuesta (un cambio en DCP-04 §2.1). |
| Generación de claves X-Wing a partir de una semilla en Python | Resuelta en la primera implementación: la clave privada expandida de su propio par de claves (§5.2, §15). |

<a id="18-references"></a>

## 18. Referencias

Contrastadas con las fuentes primarias el 01/12/2026.

- [TLS13] E. Rescorla, *The Transport Layer Security (TLS) Protocol Version 1.3*, RFC 8446, agosto de 2018,
  <https://www.rfc-editor.org/rfc/rfc8446>. Lo deja obsoleto RFC 9846 (julio de 2026), que conserva el protocolo y
  renumera parte de §4: CertificateVerify §4.5.2, Finished §4.5.3, protección contra la degradación §4.2.3, modos de
  intercambio de claves con clave precompartida §4.3.9, clave precompartida §4.3.11 (binders §4.3.11.2), KeyUpdate
  §4.7.3; la sección del hash de la transcripción también cambia de número. §5.3, §7.1 y §7.3 conservan su número. Los
  números de sección de este documento son los de RFC 8446.
- [RFC9180] R. Barnes, K. Bhargavan, B. Lipp, C. Wood, *Hybrid Public Key Encryption*, RFC 9180, febrero de 2022
  (§4.1 `kem_context` de DHKEM, §5.1 programa de claves, §5.2 `ComputeNonce`).
- [RFC5869] H. Krawczyk, P. Eronen, *HMAC-based Extract-and-Expand Key Derivation Function (HKDF)*, RFC 5869, mayo de
  2010.
- [RFC7748] A. Langley, M. Hamburg, S. Turner, *Elliptic Curves for Security*, RFC 7748, enero de 2016 (§5: enmascarar
  el bit alto y aceptar coordenadas u no canónicas; §6.1: comprobación opcional de salida toda a ceros).
- [RFC10024] RFC 10024, agosto de 2026, Proposed Standard: el intercambio de claves híbrido `X25519MLKEM768` para
  TLS 1.3 (antes draft-ietf-tls-ecdhe-mlkem; §4.3 orden del secreto compartido y comprobación de salida toda a ceros,
  §6 consideraciones de seguridad). Su documento de diseño complementario, draft-ietf-tls-hybrid-design, es ahora
  RFC 9954.
- [XWING] D. Connolly, P. Schwabe, B. Westerbaan, *X-Wing: general-purpose hybrid post-quantum KEM*,
  draft-connolly-cfrg-xwing-kem-11, 23/09/2026, flujo Independent Submission, Informational (§5.1 tamaños, §5.2
  generación de claves a partir de una semilla, §5.3 combinador, §5.5.1 caché de la clave expandida).
- [XWING-PAPER] M. Barbosa, D. Connolly, J. Duarte, A. Kaiser, P. Schwabe, K. Varner, B. Westerbaan, *X-Wing: The
  Hybrid KEM You've Been Looking For*, IACR Communications in Cryptology 1(1), 2024, ePrint 2024/039.
- [HPKE-PQ] draft-ietf-hpke-pq-05, 06/07/2026, *Post-Quantum and Post-Quantum/Traditional Hybrid Algorithms for HPKE*
  (`MLKEM768-X25519`, id de KEM `0x647a`).
- [HYBRID-KEMS] draft-irtf-cfrg-hybrid-kems-12, 06/07/2026, *Hybrid PQ/T Key Encapsulation Mechanisms* (§5.1.3
  combinador C2PRI, §6.1.2 propiedad C2PRI).
- [KEMCOMB] F. Giacon, F. Heuer, B. Poettering, *KEM Combiners*, PKC 2018, ePrint 2018/024.
- [CDM24] C. Cremers, A. Dax, N. Medinger, *Keeping Up with the KEMs: Stronger Security Notions for KEMs and
  Automated Analysis of KEM-based Protocols*, ACM CCS 2024, ePrint 2023/1933.
- [SCHMIEG] S. Schmieg, *Unbindable Kemmy Schmidt: ML-KEM is neither MAL-BIND-K-CT nor MAL-BIND-K-PK*, ePrint 2024/523.
- [SELFIE] N. Drucker, S. Gueron, *Selfie: reflections on TLS 1.3 with PSK*, Journal of Cryptology 34(3), 2021,
  ePrint 2019/347.
- [Noise] T. Perrin, *The Noise Protocol Framework*, revisión 34, 11/07/2018 (§5.2 `MixHash`, `Split`; §6 prólogo;
  §7.5 XX e IK; §7.8 ocultación de la identidad; §11.2 vinculación del canal).
- [PQNOISE] Y. Angel, B. Dowling, A. Hülsing, P. Schwabe, F. Weber, *Post Quantum Noise*, ACM CCS 2022, ePrint 2022/539.
- [KEMTLS] P. Schwabe, D. Stebila, T. Wiggers, *Post-Quantum TLS Without Handshake Signatures*, ACM CCS 2020,
  ePrint 2020/534.
- [SIGMA] H. Krawczyk, *SIGMA: The "SIGn-and-MAc" Approach to Authenticated Diffie-Hellman and Its Use in the IKE
  Protocols*, CRYPTO 2003, LNCS 2729 (versión completa, §3.1 sobre la vinculación errónea de la identidad).
- [UKS] S. Blake-Wilson, A. Menezes, *Unknown Key-Share Attacks on the Station-to-Station (STS) Protocol*, PKC 1999,
  LNCS 1560.
- [FIPS203] NIST, *Module-Lattice-Based Key-Encapsulation Mechanism Standard*, FIPS 203, 13/08/2024 (§7.2 comprobación
  de las entradas para la encapsulación).
- [FIPS204] NIST, *Module-Lattice-Based Digital Signature Standard*, FIPS 204, 13/08/2024.
- [SP800-38D] NIST, *Recommendation for Block Cipher Modes of Operation: Galois/Counter Mode (GCM) and GMAC*,
  SP 800-38D, 2007 (§8.3 límites de invocación).
