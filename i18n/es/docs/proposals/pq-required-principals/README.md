<sub>[English](../../../../../docs/proposals/pq-required-principals/README.md) · [中文](../../../../zh-CN/docs/proposals/pq-required-principals/README.md) · **Español** · [日本語](../../../../ja/docs/proposals/pq-required-principals/README.md) · [Português](../../../../pt-BR/docs/proposals/pq-required-principals/README.md)</sub>

<a id="post-quantum-required-principals-require_pq"></a>

# Principales con firma poscuántica obligatoria (`require_pq`)

> Traducción informativa de [la versión en inglés](../../../../../docs/proposals/pq-required-principals/README.md), actualizada el 01/12/2026. Propuesta no normativa; si difieren, prevalece la versión en inglés. Los identificadores y bloques de código se conservan sin traducir.

| | |
|---|---|
| **Fecha** | 01/12/2026 |
| **Versión** | 1 |
| **Clasificación** | Pública |
| **Estado** | **Propuesta, no normativa.** Ningún SDK, esquema ni valor predeterminado la implementa; la verificación y la admisión funcionan como se especifican hoy |

> **Aviso.** Este documento propone una regla opt-in para los verificadores que admiten bundles frente a un conjunto de
> confianza, y registra su diseño. No cambia ninguna especificación, esquema, SDK ni valor predeterminado, y nada de
> esto es un requisito de conformidad. Los comentarios son bienvenidos en un issue.

<a id="1-problem"></a>

## 1. Problema

En la vinculación `pq_over_classical` ([DCP-AI v2.0 §5.1](../../../../../spec/DCP-AI-v2.0.md)):

```
classical_sig = Classical.Sign(ctx ∥ 0x00 ∥ C(payload))
pq_sig        = PQ.Sign(ctx ∥ 0x00 ∥ C(payload) ∥ classical_sig)
```

La firma poscuántica cubre la clásica, pero no al revés. Como indican las notas de implementación de DCP-AI v2.0 y
del [perfil criptográfico](../../../../../spec/profiles/crypto/README.md), quitar la firma poscuántica y reetiquetar la
vinculación como `classical_only` se acepta cuando el modo de verificación efectivo es `classical_only` o
`hybrid_preferred`, y se rechaza bajo `hybrid_required` y `pq_only`.

Dos consecuencias:

1. **Reetiquetado.** Frente a un adversario clásico, esto solo devuelve lo que el firmante firmó de verdad: rebaja la
   garantía que informa un verificador, no la autenticidad.
2. **Ninguna protección desde el lado del firmante.** Un adversario capaz de falsificar Ed25519 en el futuro (un
   adversario cuántico) podría falsificar firmas `classical_only`, y un verificador en modo `classical_only` o
   `hybrid_preferred` no puede distinguirlas de las auténticas. `hybrid_preferred` es el modo que corresponde al nivel
   `standard`. Un principal que siempre firma de forma híbrida no tiene manera de declararlo.

Lo que importa es el punto 2, y ningún cambio del formato de los mensajes lo resuelve: un falsificador firma en
cualquier formato que el verificador siga aceptando, mientras que una firma `pq_over_classical` con un componente
poscuántico que verifica, sea cual sea el formato, ya está fuera del alcance del falsificador. Lo que lo resuelve es una
regla del verificador, alimentada por una fuente que el falsificador no puede alterar, que exija un componente
poscuántico que verifique con una clave poscuántica de confianza.

El [perfil de admisión `strict-v1`](../../../../../spec/profiles/admission/README.md) ya lo hace para los bundles
admitidos: exige `hybrid_required` en todos los niveles de riesgo. Esta propuesta es para los despliegues que admiten
frente a un conjunto de confianza sin `strict-v1`, y para las firmas que la admisión de bundles no cubre.

<a id="2-goals"></a>

## 2. Objetivos

- C1. Un principal puede declararse con firma poscuántica obligatoria en una fuente que el adversario no puede
  falsificar (el conjunto de confianza del operador). Los verificadores rechazan entonces toda firma de ese principal
  que carezca de un componente poscuántico que verifique **con una clave poscuántica que el mismo conjunto de
  confianza enumere para el mismo principal**, sea cual sea el modo de verificación.
- C2. La regla se aplica, y este documento dice exactamente dónde, en cada ruta que consulta un conjunto de confianza;
  no pretende cubrir nada más.
- C3. No se rechaza nada que un verificador acepte hoy salvo que el operador active el indicador; ningún formato de
  transmisión cambia.
- C4. Ningún cambio en `dcp-jcs-v1`, en las etiquetas de contexto existentes ni en los KAT del NIST.

<a id="3-proposal-require_pq-per-principal-in-the-trust-set"></a>

## 3. Propuesta: `require_pq` por principal en el conjunto de confianza

Los principales de un conjunto de confianza
([`principal_trust_set.schema.json`](../../../../../schemas/v2/principal_trust_set.schema.json),
[docs/ADMISSION.md](../../../../../docs/ADMISSION.md)) ganan un miembro opcional:

```json
{ "human_id": "human:acme-ops", "require_pq": true, "keys": [ ... ] }
```

**Regla.** Cuando se comprueba una firma hecha con una clave de un principal con `require_pq: true` en una ruta que
consulta el conjunto de confianza:

1. su vinculación debe llevar un componente poscuántico (`pq_over_classical`);
2. ese componente debe verificar;
3. su clave debe ser una clave poscuántica enumerada para **el mismo principal** en el conjunto de confianza, activa y
   dentro de su ventana de validez en la hora del verificador (`not_before`, `expires_at` y `status` del conjunto de
   confianza son los que cuentan);
4. si no, la firma se rechaza con un código de error nuevo (`principal_requires_pq`), en todos los modos, incluidos
   `classical_only` y `hybrid_preferred`. Bajo `pq_only` no hace falta que el componente clásico verifique, como hoy.

Una firma en la vinculación `pq_over_classical` actual cumple la regla: un falsificador de Ed25519 no puede producir un
componente ML-DSA-65 que verifique con una clave de confianza. Las firmas antiguas del principal siguen siendo
verificables mientras lleven su parte poscuántica. El indicador es por principal y no por clave, así que también cubre
una segunda clave clásica mientras el operador rota las claves del principal en el conjunto de confianza, y las firmas
`classical_only`, que no nombran ninguna clave poscuántica.

**Dónde se aplica (C2).**

| Ruta | Hoy | Con `require_pq` |
|---|---|---|
| Admisión de bundles (`evaluateAdmissionV2` y sus equivalentes de Python, Go y Rust): firmas del manifiesto del bundle y del RPR | Anclaje de las claves en la confianza; híbrida solo bajo `strict-v1` | Regla aplicada a ambas firmas |
| Admisión delegada (mandato raíz de DCP-09, `human_composite_sig`) | Anclaje en la confianza | Regla aplicada |
| Autorización multiparte (`mpa-v1`) | Ya exige firmas híbridas | Sin cambios (ya se cumple) |
| Servidor de referencia y middlewares que cargan un conjunto de confianza | Como la admisión | Como la admisión, mediante las mismas funciones |
| `verifySignedBundleV2` por sí solo, y los verificadores de confirmación humana, de atestación de jurisdicción y de registros de revocación, que no cargan ningún conjunto de confianza | Sin conjunto de confianza | **No cubierto.** Sin un conjunto de confianza, nada puede proteger a un verificador frente a un falsificador del algoritmo clásico: el falsificador falsificaría también las claves. |

**Firmas del agente (segunda fase).** Un bundle admitido de un principal con `require_pq` lleva un pasaporte cuyas
claves autentica la firma poscuántica del principal. Una segunda fase extiende la regla a las propias firmas del agente
que se comprueban con ese pasaporte (registros de DCP-05 a DCP-09, el handshake A2A): necesitan un componente
poscuántico que verifique con una clave de ese pasaporte. Esto no exige ningún cambio en `key_entry`, a diferencia de
un indicador por clave en los pasaportes, que los verificadores actuales rechazarían (el esquema es cerrado). La
revisión propuesta del handshake A2A
([a2a-handshake-r2](../../../../../docs/proposals/a2a-handshake-r2/README.md)) ya lo exige para toda firma del
handshake.

**Notas de implementación.** Las claves que informa una verificación (`SignerKeyUse` en TypeScript) deben registrar
también la vinculación y si el componente poscuántico verificó, para que la admisión y la caché de verificación puedan
aplicar la regla sin verificar dos veces.

**Orden de despliegue.** El esquema del conjunto de confianza es cerrado y los cargadores rechazan los miembros
desconocidos, así que un conjunto de confianza con `require_pq` hace fallar a un SDK anterior cuando lo carga. Hay que
actualizar todos los verificadores que leen el conjunto de confianza antes de que el operador active el indicador.

<a id="4-considered-and-deferred-a-pq_over_classical_v2-binding"></a>

## 4. Considerada y aplazada: una vinculación `pq_over_classical_v2`

Una vinculación nueva en la que el componente clásico también se comprometiera con la versión de la vinculación, con
ambos algoritmos y con la clave pública poscuántica haría inútil el reetiquetado (punto 1 de §1):

```
M'            = ctx ∥ 0x00 ∥ "DCP-AI.Composite.v2" ∥ 0x00
                ∥ u8(len(alg_c)) ∥ alg_c ∥ u8(len(alg_pq)) ∥ alg_pq
                ∥ SHA-256(alg_pq ∥ 0x00 ∥ pq_public_key)          (32 bytes)
                ∥ C(payload)
classical_sig = Classical.Sign(M')
pq_sig        = PQ.Sign(M' ∥ classical_sig)
```

`M'` se analiza de una sola manera, y su hash tiene la misma preimagen que el kid
([DCP-AI v2.0 §3.2](../../../../../spec/DCP-AI-v2.0.md)). Todo mensaje firmado en DCP empieza con una etiqueta de
contexto y `0x00`; en los mensajes actuales el byte siguiente inicia el JSON canónico, y en `M'` es `D`, así que los
dos nunca pueden confundirse, para ninguno de los componentes.

Se aplaza porque no añade protección frente a un falsificador (eso lo hace §3), mientras que obligaría a que todos los
lugares de los cuatro SDK que nombran la vinculación aceptaran el valor nuevo, y acabaría con el propósito de la
presentación compacta, que quita la parte poscuántica en los niveles bajos. Puede reconsiderarse junto con un tipo de
clave compuesta al estilo de RFC 10073, que vincula ambos componentes mediante una única clave compuesta y una
etiqueta.

**Endurecimiento relacionado, independiente de la vinculación:** el argumento anterior depende de que las cargas
útiles firmadas sean JSON. La función auxiliar de separación de dominio (`domainSeparatedMessage` y sus equivalentes)
podría rechazar bytes de carga útil que contengan `0x00`; el JSON canónico nunca los contiene, así que ningún llamador
conforme se ve afectado.

<a id="5-comparison"></a>

## 5. Comparación

| | Hoy (`pq_over_classical`) | `require_pq` | Vinculación v2 aplazada | ML-DSA compuesto de RFC 10073 |
|---|---|---|---|---|
| Mensajes de cada componente | El clásico sobre `ctx ∥ 0x00 ∥ payload`; el PQ sobre eso más la firma clásica | Sin cambios | Ambos sobre `M'`; el PQ también sobre la firma clásica | Ambos componentes, en paralelo, sobre `M' = Prefix ∥ Label ∥ len(ctx) ∥ ctx ∥ PH(M)` (§2.2) |
| Claves | Claves y kids separados | Sin cambios | Sin cambios | Una clave compuesta; §9.3 prohíbe reutilizar en otros lugares las claves de los componentes |
| Quitar la parte PQ | Firma `classical_only` válida | Rechazado para los principales marcados | Inútil frente a los verificadores DCP | No separabilidad débil para ambos componentes y una forma fuerte limitada para ML-DSA (§9.2.3, con las definiciones de RFC 9955) |
| El firmante puede exigir PQ | No | Sí, por principal, mediante el conjunto de confianza del operador | No por sí sola | Implícito en la clave compuesta |

<a id="6-planned-vectors"></a>

## 6. Vectores previstos

Un nuevo `tests/interop/v2/require_pq_vectors.json`, en las rutas de admisión, admisión delegada y multiparte:

- **Aceptados:** un principal marcado con firmas `pq_over_classical` como las de hoy, en todos los modos; un principal
  sin marcar con los resultados de hoy sin cambios en todos los modos (regresión).
- **Rechazados:** un principal marcado con una firma `classical_only`, bajo `classical_only` y `hybrid_preferred`; con
  una firma despojada de su parte poscuántica y reetiquetada; con un componente poscuántico que no verifica; con una
  clave poscuántica que no está en el conjunto de confianza, que pertenece a otro principal, que está caducada o
  revocada en el conjunto de confianza, o fuera de `not_before`.
- **Configuración:** un conjunto de confianza con un `require_pq` de tipo incorrecto.

<a id="7-impact"></a>

## 7. Impacto

| Área | Cambio |
|---|---|
| SDK (TypeScript, Python, Go, Rust; WASM a partir de Rust) | El cargador del conjunto de confianza lee `require_pq`; la admisión, la admisión delegada y el evaluador multiparte aplican la regla; las claves de firmante informadas registran la vinculación y el resultado PQ; un código de error nuevo |
| Esquemas | `principal_trust_set.schema.json`: `require_pq` opcional |
| Especificaciones | Perfil de admisión (regla, código de error, rutas cubiertas y no cubiertas), DCP-AI v2.0 §7 y §19, perfil criptográfico, `docs/ADMISSION.md`; cinco idiomas |
| Servidor y middlewares | Nada nuevo: pasan el conjunto de confianza que ya cargan |

<a id="8-proposed-choices"></a>

## 8. Decisiones propuestas

| Pregunta | Respuesta propuesta |
|---|---|
| `require_pq` por principal en el conjunto de confianza | Sí, en una versión menor, con el orden de despliegue de §3 |
| Extensión a las propias firmas del agente en bundles admitidos | Sí, después de la primera fase, con el trabajo del handshake A2A |
| Vinculación nueva `pq_over_classical_v2` | Aplazada (§4) |
| Rechazar `0x00` en los bytes de la carga útil en la función auxiliar de separación de dominio | Sí, como pequeño endurecimiento independiente de la vinculación |

<a id="9-references"></a>

## 9. Referencias

- [DCP-AI v2.0](../../../../../spec/DCP-AI-v2.0.md) §3.2, §4, §5, §7, §19; el
  [perfil de admisión](../../../../../spec/profiles/admission/README.md); el
  [perfil criptográfico](../../../../../spec/profiles/crypto/README.md) (notas de implementación);
  [CANONICALIZATION_PROFILE.md](../../../../../spec/CANONICALIZATION_PROFILE.md), regla 3 (caracteres de control
  escapados).
- [RFC10073] RFC 10073, noviembre de 2026, Proposed Standard: ML-DSA compuesto (antes
  draft-ietf-lamps-pq-composite-sigs; §2.2 representante del mensaje, §9.2.3 no separabilidad, §9.3 reutilización de
  claves).
- [RFC9955] RFC 9955, julio de 2026 (§1.3.3 y §1.3.4: no separabilidad débil y fuerte, a partir de N. Bindel, B. Hale,
  *A Note on Hybrid Signature Schemes*, ePrint 2023/423).
- N. Bindel, U. Herath, M. McKague, D. Stebila, *Transitioning to a Quantum-Resistant Public Key Infrastructure*,
  PQCrypto 2017, LNCS 10346, ePrint 2017/460 (introduce la no separabilidad para las firmas híbridas).
- [FIPS204] NIST, *Module-Lattice-Based Digital Signature Standard*, FIPS 204, 13/08/2024 (§5.2 cadena de contexto);
  [FIPS205] NIST, *Stateless Hash-Based Digital Signature Standard*, FIPS 205, 13/08/2024 (§10.2 cadena de contexto).
