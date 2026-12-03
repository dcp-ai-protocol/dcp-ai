# Post-quantum-required principals (`require_pq`)

| | |
|---|---|
| **Date** | 01/12/2026 |
| **Version** | 1 |
| **Classification** | Public |
| **Status** | **Proposal, not normative.** No SDK, schema or default implements it; verification and admission work as specified today |

> **Notice.** This document proposes an opt-in rule for verifiers that admit bundles against a trust set, and records
> its design. It changes no specification, schema, SDK or default, and nothing here is a conformance requirement.
> Comments are welcome in an issue.

## 1. Problem

In the `pq_over_classical` binding ([DCP-AI v2.0 §5.1](../../../spec/DCP-AI-v2.0.md)):

```
classical_sig = Classical.Sign(ctx ∥ 0x00 ∥ C(payload))
pq_sig        = PQ.Sign(ctx ∥ 0x00 ∥ C(payload) ∥ classical_sig)
```

The post-quantum signature covers the classical one, but not the other way round. As the implementation notes of
DCP-AI v2.0 and of the [crypto profile](../../../spec/profiles/crypto/README.md) state, removing the post-quantum
signature and relabelling the binding `classical_only` is accepted when the effective verification mode is
`classical_only` or `hybrid_preferred`, and refused under `hybrid_required` and `pq_only`.

Two consequences:

1. **Relabelling.** Against a classical adversary this only gives back what the signer really signed: it lowers the
   assurance a verifier reports, not authenticity.
2. **No protection from the signer's side.** An adversary able to forge Ed25519 in the future (a quantum adversary)
   could forge `classical_only` signatures, and a verifier in `classical_only` or `hybrid_preferred` mode cannot tell
   them from genuine ones. `hybrid_preferred` is the mode the `standard` tier maps to. A principal that always signs
   hybrid has no way to say so.

Item 2 is what matters, and no change of message format closes it: a forger signs whatever format the verifier still
accepts, while a `pq_over_classical` signature with a verifying post-quantum component, in any format, is already out
of the forger's reach. What closes it is a verifier rule, fed by a source the forger cannot alter, that requires a
verifying post-quantum component from a trusted post-quantum key.

The [`strict-v1` admission profile](../../../spec/profiles/admission/README.md) already does this for admitted
bundles: it requires `hybrid_required` for every risk tier. This proposal is for deployments that admit against a
trust set without `strict-v1`, and for the signatures that bundle admission does not cover.

## 2. Goals

- C1. A principal can be declared post-quantum-required in a source the adversary cannot forge (the operator's trust
  set). Verifiers then refuse every signature by that principal that lacks a verifying post-quantum component **by a
  post-quantum key the same trust set lists for the same principal**, whatever the verification mode.
- C2. The rule applies, and this document says exactly where, on every path that consults a trust set; it does not
  claim coverage elsewhere.
- C3. Nothing a verifier accepts today is refused unless the operator sets the flag; no wire format changes.
- C4. No change to `dcp-jcs-v1`, to existing context tags or to the NIST KATs.

## 3. Proposal: `require_pq` per principal in the trust set

Principals of a trust set ([`principal_trust_set.schema.json`](../../../schemas/v2/principal_trust_set.schema.json),
[docs/ADMISSION.md](../../ADMISSION.md)) gain an optional member:

```json
{ "human_id": "human:acme-ops", "require_pq": true, "keys": [ ... ] }
```

**Rule.** When a signature by a key of a principal with `require_pq: true` is checked on a path that consults the
trust set:

1. its binding must carry a post-quantum component (`pq_over_classical`);
2. that component must verify;
3. its key must be a post-quantum key listed for **the same principal** in the trust set, active and inside its
   validity window at the verifier's time (the trust set's `not_before`, `expires_at` and `status` are authoritative);
4. otherwise the signature is refused with a new error code (`principal_requires_pq`), in every mode, including
   `classical_only` and `hybrid_preferred`. Under `pq_only` the classical component need not verify, as today.

A signature in today's `pq_over_classical` binding satisfies the rule: a forger of Ed25519 cannot produce a
verifying ML-DSA-65 component by a trusted key. Old signatures by the principal stay verifiable as long as they
carry their post-quantum part. The flag is per principal rather than per key, so it also covers a second classical
key while the operator rotates the principal's keys in the trust set, and `classical_only` signatures, which name no
post-quantum key at all.

**Where it applies (C2).**

| Path | Today | With `require_pq` |
|---|---|---|
| Bundle admission (`evaluateAdmissionV2` and its Python, Go and Rust counterparts): bundle manifest and RPR signatures | Trust anchoring of keys; hybrid only under `strict-v1` | Rule applied to both signatures |
| Delegated admission (DCP-09 root mandate, `human_composite_sig`) | Trust anchoring | Rule applied |
| Multi-party authorization (`mpa-v1`) | Already requires hybrid | Unchanged (already satisfied) |
| Reference server and middlewares that load a trust set | As admission | As admission, through the same functions |
| `verifySignedBundleV2` on its own, and verifiers of human confirmation, jurisdiction attestation and revocation records, which load no trust set | No trust set | **Not covered.** Without a trust set nothing can protect a verifier from a forger of the classical algorithm: the forger would forge the keys too. |

**Agent signatures (second phase).** An admitted bundle of a `require_pq` principal carries a passport whose keys
the principal's post-quantum signature authenticates. A second phase extends the rule to the agent's own signatures
checked against that passport (DCP-05 to DCP-09 records, the A2A handshake): they need a verifying post-quantum
component by a key of that passport. This needs no change to `key_entry`, unlike a per-key flag in passports, which
today's verifiers would refuse (the schema is closed). The proposed A2A handshake revision
([a2a-handshake-r2](../a2a-handshake-r2/README.md)) already requires it for every handshake signature.

**Implementation notes.** The keys a verification reports (`SignerKeyUse` in TypeScript) must also record the
binding and whether the post-quantum component verified, so admission and the verification cache can apply the rule
without verifying twice.

**Deployment order.** The trust-set schema is closed and loaders refuse unknown members, so a trust set with
`require_pq` makes an older SDK fail when it loads it. Every verifier that reads the trust set must be upgraded before
the operator sets the flag.

## 4. Considered and deferred: a `pq_over_classical_v2` binding

A new binding in which the classical component also commits to the binding version, both algorithms and the
post-quantum public key would make relabelling useless (item 1 of §1):

```
M'            = ctx ∥ 0x00 ∥ "DCP-AI.Composite.v2" ∥ 0x00
                ∥ u8(len(alg_c)) ∥ alg_c ∥ u8(len(alg_pq)) ∥ alg_pq
                ∥ SHA-256(alg_pq ∥ 0x00 ∥ pq_public_key)          (32 bytes)
                ∥ C(payload)
classical_sig = Classical.Sign(M')
pq_sig        = PQ.Sign(M' ∥ classical_sig)
```

`M'` parses one way, and its hash has the same pre-image as the kid ([DCP-AI v2.0 §3.2](../../../spec/DCP-AI-v2.0.md)).
Every signed message in DCP starts with a context tag and `0x00`; in today's messages the next byte starts canonical
JSON, in `M'` it is `D`, so the two can never be confused, for either component.

It is deferred because it adds no protection against a forger (§3 does that), while it would require every place in
the four SDKs that names the binding to accept the new value, and would end the purpose of compact presentation,
which strips the post-quantum part for low tiers. It can be reconsidered together with a composite key type in the
style of RFC 10073, which binds both components through one composite key and a label.

**Related hardening, independent of the binding:** the argument above relies on signed payloads being JSON. The
domain separation helper (`domainSeparatedMessage` and its counterparts) could refuse payload bytes that contain
`0x00`; canonical JSON never does, so no conforming caller is affected.

## 5. Comparison

| | Today (`pq_over_classical`) | `require_pq` | Deferred binding v2 | RFC 10073 composite ML-DSA |
|---|---|---|---|---|
| Component messages | Classical over `ctx ∥ 0x00 ∥ payload`; PQ over that plus the classical signature | Unchanged | Both over `M'`; PQ also over the classical signature | Both components, in parallel, over `M' = Prefix ∥ Label ∥ len(ctx) ∥ ctx ∥ PH(M)` (§2.2) |
| Keys | Separate keys and kids | Unchanged | Unchanged | One composite key; §9.3 forbids reusing component keys elsewhere |
| Stripping the PQ part | Valid `classical_only` signature | Refused for flagged principals | Useless to DCP verifiers | Weak non-separability for both components and a limited strong form for ML-DSA (§9.2.3, with the definitions of RFC 9955) |
| Signer can require PQ | No | Yes, per principal, through the operator's trust set | No by itself | Implicit in the composite key |

## 6. Planned vectors

A new `tests/interop/v2/require_pq_vectors.json`, on the admission, delegated admission and multi-party paths:

- **Accepted:** a flagged principal with today's `pq_over_classical` signatures, in every mode; an unflagged
  principal with today's results unchanged in every mode (regression).
- **Refused:** a flagged principal with a `classical_only` signature, under `classical_only` and `hybrid_preferred`;
  with a stripped and relabelled signature; with a post-quantum component that does not verify; with a post-quantum
  key that is not in the trust set, that belongs to another principal, that is expired or revoked in the trust set,
  or outside `not_before`.
- **Configuration:** a trust set with `require_pq` of the wrong type.

## 7. Impact

| Area | Change |
|---|---|
| SDKs (TypeScript, Python, Go, Rust; WASM from Rust) | The trust-set loader reads `require_pq`; admission, delegated admission and the multi-party evaluator apply the rule; the reported signer keys record binding and PQ result; a new error code |
| Schemas | `principal_trust_set.schema.json`: optional `require_pq` |
| Specifications | Admission profile (rule, error code, paths covered and not covered), DCP-AI v2.0 §7 and §19, crypto profile, `docs/ADMISSION.md`; five languages |
| Server and middlewares | Nothing new: they pass the trust set they already load |

## 8. Proposed choices

| Question | Proposed answer |
|---|---|
| `require_pq` per principal in the trust set | Yes, in a minor release, with the deployment order of §3 |
| Extension to the agent's own signatures in admitted bundles | Yes, after the first phase, with the A2A handshake work |
| New binding `pq_over_classical_v2` | Deferred (§4) |
| Refusing `0x00` in payload bytes in the domain separation helper | Yes, as a small hardening independent of the binding |

## 9. References

- [DCP-AI v2.0](../../../spec/DCP-AI-v2.0.md) §3.2, §4, §5, §7, §19; the
  [admission profile](../../../spec/profiles/admission/README.md); the
  [crypto profile](../../../spec/profiles/crypto/README.md) (implementation notes);
  [CANONICALIZATION_PROFILE.md](../../../spec/CANONICALIZATION_PROFILE.md) rule 3 (control characters escaped).
- [RFC10073] RFC 10073, November 2026, Proposed Standard: composite ML-DSA (formerly
  draft-ietf-lamps-pq-composite-sigs; §2.2 message representative, §9.2.3 non-separability, §9.3 key reuse).
- [RFC9955] RFC 9955, July 2026 (§1.3.3 and §1.3.4: weak and strong non-separability, after N. Bindel, B. Hale,
  *A Note on Hybrid Signature Schemes*, ePrint 2023/423).
- N. Bindel, U. Herath, M. McKague, D. Stebila, *Transitioning to a Quantum-Resistant Public Key Infrastructure*,
  PQCrypto 2017, LNCS 10346, ePrint 2017/460 (introduces non-separability for hybrid signatures).
- [FIPS204] NIST, *Module-Lattice-Based Digital Signature Standard*, FIPS 204, 13/08/2024 (§5.2 context string);
  [FIPS205] NIST, *Stateless Hash-Based Digital Signature Standard*, FIPS 205, 13/08/2024 (§10.2 context string).
