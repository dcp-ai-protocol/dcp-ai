# DCP-AI Canonicalization Profile

**Profile identifier:** `dcp-jcs-v1`
**Status:** Published — v2.0
**First shipped in:** Python 2.8.0, Rust 2.8.0, Go v2.8.0, TypeScript 2.1.0
**Erratum 1 (integer range):** 01/12/2026, see [§8](#8-errata)

This document is the normative reference for byte-exact JSON
canonicalization in DCP-AI. It supersedes the five-bullet summary that
appeared in `spec/DCP-AI-v2.0.md` § 15. Every signature, every hash,
every Merkle leaf in a DCP artifact is taken over the output of the
algorithm specified here.

The profile is **based on RFC 8785 (JCS)**. It restricts numbers to
integers (Rule 4) and gives explicit treatment to the cases JCS leaves
implementation-defined. It is not a strict subset of JCS: Rule 1 orders
object keys by Unicode code point, while RFC 8785 §3.2.3 orders them by
UTF-16 code units. The two orders differ only when an object's keys mix
supplementary-plane characters (U+10000 and above) with characters in
U+E000..U+FFFF. SDKs that claim profile compliance MUST produce
byte-identical output for the edge-case table in §3.

---

## 1. Why a profile and not just "JCS"

RFC 8785 fixes the structural rules — sorted keys, compact form, string
escaping, number representation — but defers a few decisions to the
producer's host language: how `undefined` is treated, what happens to
floats that happen to have integer value, whether `1e2` is normalized,
how `null`-equivalent host types map to JSON `null`. Across four SDKs
(TypeScript, Python, Rust, Go) those defaults diverge and produce
different bytes for the same source object. `dcp-jcs-v1` pins each of
those decisions so all four SDKs produce identical output.

---

## 2. Normative rules

A producer that implements `dcp-jcs-v1` MUST honour rules 1 through 8.
A verifier that consumes `dcp-jcs-v1` SHOULD reject artifacts whose
output diverges from these rules.

### Rule 1 — Sorted keys

Object keys are sorted lexicographically by Unicode code point in
ascending order. Sorting is performed at every nesting depth.

```
input    → {"z": 1, "a": 2, "é": 3, "e": 4}
output   → {"a":2,"e":4,"z":1,"é":3}
```

### Rule 2 — Compact form

No whitespace anywhere outside string values. Pair separator is `,`,
key-value separator is `:`. No trailing commas.

### Rule 3 — String escaping

Strings are encoded UTF-8. Escaping follows RFC 8785 §3.2: only the
characters that JSON requires escaping (control characters U+0000
through U+001F, `"`, `\`) are escaped. Forward slash, non-ASCII
characters, emoji, kanji, etc. are emitted verbatim as their UTF-8
byte sequence.

```
input    → {"emoji": "🔑", "kanji": "鍵"}
output   → {"emoji":"🔑","kanji":"鍵"}
```

### Rule 4 — Numeric values: integer-only

The wire format accepts only numbers whose value is an exact integer.
"Exact integer" is decided **post-parse**:

- A JSON `Number` is valid iff (a) it is finite, (b) its value has
  no fractional part (`floor(n) == n`), and (c) its magnitude is at
  most 2^53 − 1 (`-9007199254740991 <= n <= 9007199254740991`).
  Condition (c) was added by Erratum 1.
- A `Number` whose source literal was `1.0`, `1.00`, `1e2`, `100`, or
  `-0` is valid because all those literals decode to an integer value
  after parsing.
- A `Number` whose value is `0.1`, `1.5`, `1e-1`, `NaN`, `±Infinity`,
  or an integer of magnitude 2^53 or more (`9007199254740992`, `1e21`)
  is invalid and the canonicalizer MUST raise an error before any
  output is produced.

Output normalization: every valid number is emitted in plain integer
form, no decimal point, no exponent, no leading zeros (except for
`0`), no trailing zeros.

```
{"n": 1.0}    → {"n":1}
{"n": 1e2}    → {"n":100}
{"n": -0}     → {"n":0}
{"n": 0.1}    → ERROR
{"n": NaN}    → ERROR
{"n": 9007199254740991} → {"n":9007199254740991}
{"n": 9007199254740992} → ERROR
{"n": 1e21}             → ERROR
```

This rule is what makes the four SDKs converge: a JavaScript producer
can pass `1.0` as a literal (it has no integer type), a Python
producer can pass `int(100)`, a Go producer can pass `1e2` parsed from
JSON, and all four emit the same bytes.

*Range (Erratum 1).* ±(2^53 − 1) are the integers that every JSON
parser of the four SDKs reads exactly: TypeScript and Go read JSON
numbers as IEEE 754 binary64, Python and Rust read integer literals
exactly. Past that range the same literal reads as different values
(`9007199254740993` reads as `9007199254740992` in TypeScript and Go),
so the SDKs cannot all produce the same bytes for every input there,
and a signature over one value can stand for another. 2^53 itself is out of range because a
binary64 reader cannot tell it from 2^53 + 1.

The bound is checked on the parsed value, like the rest of this rule.
For a literal with no fraction and no exponent this is the same as
checking the literal: every integer of magnitude at most 2^53 is exact
in binary64 and rounding is monotonic, so a literal within the range
reads as itself and one outside it reads as a value of magnitude 2^53
or more. A literal with a fraction or an exponent is decided on the
binary64 value it rounds to, the same in the four SDKs
(`9007199254740991.5` rounds to `9007199254740992` and is rejected).

Applications that need larger integers (64-bit identifiers, nanosecond
timestamps, amounts in minor units) carry them as decimal strings.

### Rule 5 — Null preservation

A JSON `null` value MUST be preserved with its key:

```
input    → {"x": null, "y": 1}
output   → {"x":null,"y":1}
```

Null inside an array preserves its position:

```
input    → [1, null, 3]
output   → [1,null,3]
```

### Rule 6 — Null and undefined handling (cross-language)

JSON has one absent-value channel (`null`). Host languages have more.
TypeScript is the only host language that distinguishes `undefined`
from `null`; Python, Go, and Rust do not. The canonicalizer MUST treat
each host value as follows:

| Host language | Host value                                          | In an object key | In an array slot |
|---------------|-----------------------------------------------------|------------------|------------------|
| TypeScript    | `undefined`                                         | **omit the key** | emit `null`      |
| TypeScript    | `null`                                              | emit `null`      | emit `null`      |
| Python        | absent key                                          | **omit the key** | n/a              |
| Python        | `None`                                              | emit `null`      | emit `null`      |
| Go            | absent map entry                                    | **omit the key** | n/a              |
| Go            | `nil` interface / explicit JSON null                | emit `null`      | emit `null`      |
| Rust          | absent struct field with `skip_serializing_if=None` | **omit the key** | n/a              |
| Rust          | `Option::None` serialized without skip             | emit `null`      | emit `null`      |
| Rust          | `Value::Null`                                       | emit `null`      | emit `null`      |

```
input    → { a: 1, b: undefined, c: 3 }   (TS)
output   → {"a":1,"c":3}

input    → [1, undefined, 3]              (TS)
output   → [1,null,3]

input    → {"a": 1, "b": None, "c": 3}    (Python)
output   → {"a":1,"b":null,"c":3}
```

This is intentionally asymmetric: in TypeScript, an object with an
absent key and an object with `b: undefined` produce identical output,
matching JSON's inability to express "absent vs undefined-valued"
distinctly. Inside an array the position is meaningful, so
`undefined` materializes as `null`.

SDKs MUST NOT invent an `undefined` channel where the host language has
none. Python `None`, Go `nil` of an interface type that produced a JSON
null on parse, and Rust `Value::Null` all map to JSON `null`.

### Rule 7 — Booleans

Booleans are emitted as the literals `true` and `false`.

```
input    → {"t": true, "f": false}
output   → {"f":false,"t":true}
```

### Rule 8 — Empty containers

An empty object emits `{}`. An empty array emits `[]`. Neither is
omitted.

```
input    → {}
output   → {}

input    → []
output   → []
```

### Rule 9 — Unicode normalization is OUT OF SCOPE

Strings are emitted as their UTF-8 byte sequence with the escaping
rules of Rule 3, **without** any Unicode normalization (NFC, NFD,
NFKC, NFKD). A producer that supplies the precomposed string `"é"`
(U+00E9) and a producer that supplies the decomposed sequence
`"e"` + `U+0301` will produce **different bytes**, even though the
two strings render identically and compare equal under canonical
equivalence.

This is a deliberate non-decision: requiring a normalization form at
the canonicalization layer would force every SDK to ship an ICU- or
unicode-tables-equivalent dependency and would still leave open
which form (NFC vs NFKC) wins. Applications that care about
homograph resistance MUST normalize their strings **before** they
hand the value to the canonicalizer (NFC is the conventional choice
for JSON-on-the-wire interchange — RFC 8259 § 8.1).

A future profile (`dcp-jcs-v2` or later) MAY pin a normalization form;
that decision will live in its own profile document.

> Note on `NaN` / `±Infinity`: these values are not part of RFC 8259
> JSON wire format. Most JSON parsers reject them at parse time, so
> the canonicalizer never sees them. Where a parser does accept them
> (e.g. Python `json.loads("NaN")`, which accepts them by default, JavaScript
> hand-built values), Rule 4 still rejects them post-parse. The interop fixtures
> deliberately do not ship a NaN/Infinity vector because no portable
> JSON syntax can express them; rejection is verified by per-SDK unit
> tests (e.g. `sdks/rust/src/v2/canonicalize.rs` `test_rejects_non_finite`).

---

## 3. Edge-case acceptance table

These are the cases that diverged across SDKs before the profile was
formalized. A profile-compliant SDK MUST match every cell in this
table.

| Input (JSON literal) | Output | Notes |
|---|---|---|
| `null` | `null` | Rule 5 |
| `true` | `true` | Rule 7 |
| `false` | `false` | Rule 7 |
| `0` | `0` | Rule 4 |
| `-0` | `0` | Rule 4, sign normalised |
| `1` | `1` | Rule 4 |
| `1.0` | `1` | Rule 4, integer-valued float |
| `1.00` | `1` | Rule 4, trailing zeros |
| `1e2` | `100` | Rule 4, scientific notation with integer value |
| `100` | `100` | Rule 4 |
| `-42` | `-42` | Rule 4 |
| `9007199254740991` | `9007199254740991` | Rule 4, largest integer in range (Erratum 1) |
| `-9007199254740991` | `-9007199254740991` | Rule 4, smallest integer in range (Erratum 1) |
| `9007199254740992` | ERROR | Rule 4, out of range (Erratum 1) |
| `9007199254740993` | ERROR | Rule 4, out of range; a binary64 parser reads it as `9007199254740992` |
| `1e21` | ERROR | Rule 4, out of range |
| `0.1` | ERROR | Rule 4, fractional value |
| `1.5` | ERROR | Rule 4, fractional value |
| `1.0e-1` | ERROR | Rule 4, fractional value |
| `NaN` | ERROR | Rule 4, non-finite |
| `Infinity` | ERROR | Rule 4, non-finite |
| `{}` | `{}` | Rule 8 |
| `[]` | `[]` | Rule 8 |
| `{"x": null, "y": 1}` | `{"x":null,"y":1}` | Rule 5 |
| `[1, null, 3]` | `[1,null,3]` | Rule 5 |
| `{"é": 1, "e": 2, "z": 3}` | `{"e":2,"z":3,"é":1}` | Rule 1, code-point ordering |
| `{"a": {"b": {"c": 42}}}` | `{"a":{"b":{"c":42}}}` | Rule 1, recursive |
| `{"ﬁ": 1, "😀": 2, "a": 3}` | `{"a":3,"ﬁ":1,"😀":2}` | Rule 1, code-point order: U+FB01 < U+1F600 (UTF-16 code-unit order would put the emoji first) |
| `{"s": "<a href='/x?y=1&z=2'>"}` | `{"s":"<a href='/x?y=1&z=2'>"}` | Rule 3, `<`, `>` and `&` are not escaped |
| `{"s": "a b c"}` | `{"s":"a` U+2028 `b` U+2029 `c"}` as raw UTF-8 | Rule 3, line/paragraph separators are not escaped |
| `{"s": "\u0000\u0008\t\n\u000b\f\r\u001f\"\\"}` | `{"s":"\u0000\b\t\n\u000b\f\r\u001f\"\\"}` | Rule 3, RFC 8785 §3.2 short escapes, lowercase `\u00xx` for other C0 controls |

---

## 4. Bundle manifest declaration

Bundles produced under this profile SHOULD include a top-level
`canonicalization_profile` field on the manifest:

```json
{
  "manifest": {
    "canonicalization_profile": "dcp-jcs-v1",
    "session_nonce": "...",
    "rpr_hash": "sha256:...",
    ...
  }
}
```

The field is optional for backward compatibility with bundles produced
before the profile shipped. Verifiers that encounter a bundle without
the field MUST assume `dcp-jcs-v1` (because no other profile exists
yet). When future profiles ship (`dcp-jcs-v2`, ...), the field will
become required to disambiguate.

The field is added to `schemas/v2/bundle_manifest.schema.json`:

```json
"canonicalization_profile": {
  "type": "string",
  "const": "dcp-jcs-v1",
  "description": "Identifier of the canonicalization profile under which this bundle was produced."
}
```

---

## 5. Versioning

This document defines profile `dcp-jcs-v1`, which is **frozen**: a
change to the rules above requires a new profile identifier, except
the in-place changes the list below allows. The governance for adding
a new profile:

- A change that admits new inputs or normalises differently → new
  profile (e.g. `dcp-jcs-v2`).
- A change that only tightens validation (rejecting inputs that were
  previously accepted) → consider whether downstream verifiers can
  upgrade in lockstep; if not, requires a new profile.
- A clarification that documents existing behaviour without changing
  it → in-place update, recorded in CHANGELOG with the same profile id.

Erratum 1 (§8) is a change of the second kind, made in place.

When a future profile ships:

1. The new profile gets its own document in `spec/`
   (e.g. `CANONICALIZATION_PROFILE_V2.md`).
2. SDKs publish their support matrix in their READMEs.
3. The bundle manifest's `canonicalization_profile` becomes a required
   field, and verifiers route to the appropriate canonicalizer based
   on its value.

---

## 6. Conformance vectors

The shared `tests/interop/v2/interop_vectors.json` file contains a
`canonicalization.edge_cases` block that materialises §3 as a set of
test fixtures. All four SDKs (TypeScript, Python, Rust, Go) MUST pass
this block to claim profile compliance. The block includes the
boundary cases of Erratum 1.

The vectors are consumed by the per-SDK interop tests:

- `sdks/typescript/src/__tests__/interop.test.ts`
- `sdks/python/tests/test_interop.py`
- `sdks/rust/tests/interop.rs`
- `sdks/go/dcp/interop_test.go`

CI runs all four in parallel on every PR. A divergence between SDKs is
a release blocker.

---

## 7. References

- RFC 8785 — JSON Canonicalization Scheme (JCS) — base spec.
- RFC 8259 — JSON Data Interchange Format — wire-level grammar.
- `spec/DCP-AI-v2.0.md` § 15 — protocol-level summary.
- `schemas/v2/bundle_manifest.schema.json` — manifest field declaration.
- `tests/interop/v2/interop_vectors.json#canonicalization.edge_cases` — test fixtures.

## 8. Errata

### Erratum 1 — integer range (01/12/2026)

**Change.** Rule 4 admits only integers of magnitude at most 2^53 − 1.
A larger one is an error, like a fraction.

**Why in place, with the same identifier.** §5 keeps a change that
only tightens validation in place when downstream verifiers can
upgrade in lockstep. They can: the four SDKs, the WASM build and the
reference verifier take the erratum together, and a deployment that
upgrades its verifiers one at a time keeps verifying every artifact a
new producer signs, because within the range no output byte changes:
an artifact whose numbers are all in it canonicalizes to the same
bytes before and after, in every SDK. Outside the range the profile's
promise of identical output did not hold: for the same literal the
four SDKs could write three different texts, a signature made with one
SDK could fail in others, and a literal changed in transit from
`9007199254740992` to `9007199254740993` still verified in the
TypeScript and Go SDKs. A new identifier would change no byte either,
and every verifier in use rejects a manifest that names another
profile.

**Effect on signed artifacts.** Producers can no longer sign an
integer outside the range. An artifact signed by an earlier version
with such an integer in canonicalized content does not verify in a
version that implements this erratum, including one that verified in
every SDK before it. The TypeScript and Go SDKs wrote such an integer
with the shortest digits that identify its binary64 value
(`9007199254740994`, `1152921504606847000`), which every SDK reads
back to the same text within the 64-bit integer range, so many of the
artifacts they signed verified everywhere. What the Python and Rust
SDKs signed with an integer that binary64 does not hold exactly
verified only in some.

**Versions.** `@dcp-ai/sdk` 2.5.0, `dcp-ai` (PyPI) 2.12.0, Go v2.15.0,
Rust `dcp-ai` 2.15.0, `@dcp-ai/wasm` 2.2.0 and earlier versions do not
implement this erratum. `@dcp-ai/sdk` 2.6.0, `dcp-ai` (PyPI) 2.13.0,
Go v2.16.0, Rust `dcp-ai` 2.16.0 and `@dcp-ai/wasm` 2.3.0, published on
31/12/2026, implement it.

## Implementation notes (informative)

> **Added 25/10/2026. Not normative.** These notes add no requirement and change nothing above: they describe how
> the reference code on `main` relates to this text. Where they differ, the normative text above stands.

- `dcp-jcs-v1` stays frozen (§5; Erratum 1, §8, was made in place under it on 01/12/2026), and it is still the only normative canonicalization profile and the default. The
  identifier `dcp-jcs-v2` names a non-normative candidate, described in
  [docs/proposals/canonicalization-candidate](../docs/proposals/canonicalization-candidate/README.md), with
  experimental, opt-in SDK APIs that no default path calls. The manifest schema still fixes
  `canonicalization_profile` to `dcp-jcs-v1`, and the existing V2 verifiers reject the candidate identifier.
- Rule 4 is decided on the parsed value, so what a producer or verifier canonicalizes depends on its JSON parser.
  Parsers differ on inputs this profile does not pin: repeated member names, lone surrogate escapes, a leading byte
  order mark, and number literals that a binary64 parser rounds (for example `1.0000000000000001` reads as `1`).
  Two parsers can therefore canonicalize the same text differently; the candidate proposal records these cases.
- The example in the note under Rule 9 was corrected on 25/10/2026: `json.loads` has no `allow_nan` argument (it
  accepts `NaN` by default); `allow_nan` belongs to `json.dumps`. No rule changed.
