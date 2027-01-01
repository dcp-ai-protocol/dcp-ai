# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

> **Informative note (25/10/2026).** Each entry describes a change as it was made, including the successive entries
> under `[Unreleased]`, where a later entry can refine or replace an earlier one. An entry is not a guarantee of
> current behaviour, nor of a package version being available in a registry. For current behaviour, see the
> [README](README.md), the [documentation](docs/README.md), the [specifications](spec/README.md) and the
> [API reference](docs/API_REFERENCE.md).

**Published versions (26/10/2026).** npm (13 packages, including `@dcp-ai/sdk` 2.2.0), Python `dcp-ai` 2.10.0, Go `v2.11.0` and Rust `dcp-ai` 2.11.0 are published, including the verifier fixes, admission and the experimental opt-in APIs; `dcp-jcs-v1` remains the normative default. See [Published versions](docs/README.md#published-versions). Entries below retain their development history; `[Unreleased]` does not mean these features are unpublished. The six patch releases of 28/10/2026 are in [their own section](#2026-10-28-sha3-patch-releases), the five releases of 05/11/2026 in [theirs](#2026-11-05-auditable-releases), the six releases of 09/11/2026 in [theirs](#2026-11-09-six-releases), the security releases of 30/11/2026 in [theirs](#2026-11-30-security-releases), and the thirteen packages of 31/12/2026 in [theirs](#2026-12-31-thirteen-packages).

## [2026-12-31] Thirteen packages

Published on 31/12/2026 from `main`: the ten npm packages, the PyPI package and the crate from `3b2f682f`, and the Go module as the `sdks/go/v2.16.0` tag on `ceed930f` (#202). The npm tarballs are the files tested before publication. The release workflows built the PyPI files and the crate, which contain the files of that commit. [Published versions](docs/README.md#published-versions) lists the current versions, and the [audit dossier](docs/conformance/AUDIT_DOSSIER.md#publication-of-31122026) the registry identifiers. Each change is described in full under `[Unreleased]`, in entries written before the publication: where they say that a change of these packages is prepared or not published, these versions have it.

| Package | Published | Previous |
|---|---|---|
| `@dcp-ai/sdk` | 2.6.0 | 2.5.0 |
| `dcp-ai` (PyPI) | 2.13.0 | 2.12.0 |
| Go `sdks/go/v2` | v2.16.0 | v2.15.0 |
| Rust `dcp-ai` | 2.16.0 | 2.15.0 |
| `@dcp-ai/wasm` | 2.3.0 | 2.2.0 |
| `@dcp-ai/cli` | 2.3.0 | 2.2.0 |
| `@dcp-ai/anthropic-mcp`, `@dcp-ai/express`, `@dcp-ai/openclaw` | 2.2.0 | 2.1.0 |
| `@dcp-ai/create-crewai`, `@dcp-ai/create-express` | 2.1.0 | 2.0.1 |
| `@dcp-ai/create-langchain`, `@dcp-ai/create-openai` | 2.1.0 | 2.0.2 |

- **Behaviour change: a session expires by default.** Without a `session_expires_at` in the manifest, the V2 bundle signers of the SDKs now write the signing time plus the default duration of the bundle's security tier: 24 hours for `routine`, 4 hours for `standard`, 1 hour for `elevated` and 15 minutes for `maximum`. A verifier rejects the bundle after that; before, it had no end. To sign evidence that is verified later, such as a receipt, ask for no expiry: `sessionExpiresAt: null` (TypeScript, WASM), `session_expires_at=None` (Python), `v2.WithoutSessionExpiry()` (Go) or `sign_bundle_v2_without_session_expiry` (Rust). Bundles already issued verify as before. In Go, `v2.SignBundleV2` takes options now, so a function value of its old type no longer fits.
- **Acceptance change: integers past ±(2^53 − 1).** The canonicalizers of the SDKs and the verifiers reject them, as they reject a fraction ([Erratum 1](spec/CANONICALIZATION_PROFILE.md#8-errata) of `dcp-jcs-v1`). Each language read such an integer in its own way, so a signature made with one SDK could fail in another. An artifact signed earlier with such an integer no longer verifies; carry larger integers as decimal strings. No other canonical byte changes.
- **Acceptance change: mandate chains.** `verifyMandateChain` (and its Python, Go and Rust ports) rejects a chain in which a mandate, its `sub_delegation` or an `authority_scope` entry has a member that the schema does not define. Before, such a member was ignored, so a limit written under another name bound nobody. Chains that follow the schema are not affected.
- **Behaviour change: audience binding needs `verifier_id`.** With `require_audience_binding` and no `verifier_id`, a verifier policy accepted a bundle bound to any verifier. Now it is a configuration error.
- **Acceptance change: emergency revocation secrets.** `verifyEmergencyRevocationSecret` (and its Python, Go and Rust ports) takes only the 64 lowercase hexadecimal characters that the generator writes; before, it took other spellings of the same secret too.
- **Acceptance change: `shamirReconstruct` (TypeScript).** It throws for a repeated index or one outside 1 to 255, for an empty share, for data that is not a `Uint8Array` and, given the threshold as its new second argument, for fewer shares than that. Before, some of these gave a wrong secret.
- **Behaviour change: an unknown tier name (Python, Go, Rust).** `generate_session_expiry` and `GenerateSessionExpiry` give it the elevated duration (3600 s) instead of 14400 s, as TypeScript already did.
- **Behaviour change: a policy of your own needs its hash (`@dcp-ai/anthropic-mcp`).** `withDcpReceipt` with its own `decide` and no `appliedPolicyHash` throws when the tool is wrapped. Before, its receipts named the default policy, which had not decided the call.
- **Added: the recorded decision.** The Express and FastAPI middlewares and the OpenClaw verification tool expose the policy decision of a verified bundle (`recordedDecision`, `recorded_decision`) without an admission too: a verified bundle can record `block`.
- **Fixed: `PQCheckpointManager` (TypeScript, Python)** covers each audit event with one checkpoint. Before, an event recorded while a checkpoint was being signed was left without one.
- **Fixed: wrong lengths (Go).** `MlKem768Provider.Decapsulate` returns an error for a ciphertext that is not 1088 bytes long, and `SignObject` for a secret key that is not 64 bytes long. `v2.DecryptMessage` returns an error for a message whose `iv` is not 12 bytes long. Before, the three panicked.
- **Fixed: a rekeying secret inside a larger buffer (Go).** `v2.DeriveRekeyedSessionKey` no longer writes after the secret in the caller's buffer. The derived key is the same.
- **Fixed: a short secret key (Rust).** `sign_object` returns an error for a secret key of fewer than 32 bytes. Before, it panicked.
- **Dependencies (Go).** OpenTelemetry Go v1.48.0 fixes [GHSA-49pp-h3pg-v763](https://github.com/advisories/GHSA-49pp-h3pg-v763), [GHSA-fjhj-hvgg-j937](https://github.com/advisories/GHSA-fjhj-hvgg-j937) and [GHSA-g3pw-h497-xqr9](https://github.com/advisories/GHSA-g3pw-h497-xqr9) (all medium) in the OTLP HTTP exporters, which the SDK compiles only with the build tag `otlp`; `golang.org/x/crypto` moves to v0.59.0. The minimum Go version stays at 1.26.
- **Dependencies (Python).** The `fastapi` extra excludes `opentelemetry-api` 1.46.0, with which every request to a FastAPI app answered 500.
- **CLI and starters.** `dcp-ai init` creates real Ed25519 and ML-DSA-65 keys and signed records, `dcp-ai sign` signs a bundle that verifiers accept, and the new `dcp-ai demo` creates, runs and verifies an MCP server that signs a receipt per call. The four `@dcp-ai/create-*` packages produce projects that sign and verify with real keys instead of placeholders.
- **`@dcp-ai/openclaw`.** The bundles with PQ checkpoints that `dcp_sign_bundle` signs verify; until now none did. Each intent has its own audit chain.
- **Update `@dcp-ai/anthropic-mcp` too.** 2.2.0 was published first: with `@dcp-ai/sdk` 2.6.0, the receipts of its 2.1.0 expire after the default duration of their tier.
- **Unchanged.** The wire format, the signatures, the existing profiles and the experimental opt-in `dcp-jcs-v2` APIs. `@dcp-ai/google-a2a`, `@dcp-ai/autogen` and `@dcp-ai/w3c-did` get no new version.

## [2026-11-30] Security releases

Published on 30/11/2026 from `main` (`c2cce54d`, #158 and #159). The npm tarballs are the files tested before publication. The PyPI sdist is the tested file, and the wheel, rebuilt by the release workflow, differs from the tested one only in `WHEEL` and `RECORD`; the crate, rebuilt by the release workflow, has the tested files and adds `.cargo_vcs_info.json`, which names that commit; the Go module is the tag `sdks/go/v2.15.0` on `main`, with the same `h1` as the tested module. The key rotation fix is [GHSA-678r-m295-m7r5](https://github.com/dcp-ai-protocol/dcp-ai/security/advisories/GHSA-678r-m295-m7r5). See [Published versions](docs/README.md#published-versions).

| Package | Published | Previous |
|---|---|---|
| `@dcp-ai/sdk` | 2.5.0 | 2.4.0 |
| `dcp-ai` (PyPI) | 2.12.0 | 2.11.0 |
| Go `sdks/go/v2` | v2.15.0 | v2.14.0 |
| Rust `dcp-ai` | 2.15.0 | 2.14.0 |
| `@dcp-ai/google-a2a` | 2.1.1 | 2.1.0 |
| `@dcp-ai/create-langchain`, `@dcp-ai/create-openai` | 2.0.2 | 2.0.1 |

- **Added (opt-in).** Multi-party authorization under the [`mpa-v1` profile](spec/profiles/multi-party/README.md) in the TypeScript, Python, Go and Rust SDKs: the evaluation that decides (`evaluateMultiPartyAuthorization`, `evaluate_multi_party_authorization`, `EvaluateMultiPartyAuthorization`), the loading of the operator's policy set and the functions that build and sign a record. `@dcp-ai/sdk` exports its multi-party functions for the first time; see `[Unreleased]`.
- **Fixed.** TypeScript SDK: `canonicalizeV2` writes a hole in an array as `null`. In earlier versions, a hole (`[1, , 3]`, `new Array(3)`, an element removed with `delete`) was written as nothing between the commas, which is not JSON, and `[,]` as `[]`. No verification result changes for a value read from JSON. A hash that an earlier version computed over a value with a hole no longer matches that value in memory; it never matched its JSON. See `[Unreleased]`.
- **Fix and acceptance change.** Key rotation records: `verifyKeyRotation` (TypeScript), `verify_key_rotation` (Python, Rust) and `VerifyKeyRotation` (Go) take each key only when it is canonical base64 and its signed kid is derived from it, and the record's `new_key` only when it is the key verified. In earlier versions, a record whose `new_key` had been replaced by another key, with a proof of possession signed by that key, verified. A record whose kids are not derived from its keys, or whose `new_key` is missing or is not the key verified, is no longer valid; records built by `createKeyRotation` and its ports with the keys' derived kids are not affected. In Go and Rust, `CreateKeyRotation` and `create_key_rotation` refuse a new key algorithm that is not the new provider's. See `[Unreleased]`.
- **Deprecated.** `verify_multi_party_authorization` (Python, Rust) and `VerifyMultiPartyAuthorization` (Go) keep their parameters and their result. They check the shape of a record and verify no signature: use `check_multi_party_authorization_structure` / `CheckMultiPartyAuthorizationStructure` for the shape, and the evaluation for the decision.
- **Go.** v2.15.0 requires Go 1.26 or later (v2.14.0 and earlier releases need Go 1.25) and OpenTelemetry Go v1.47.0 for `otel`, `otel/metric`, `otel/sdk`, `otel/sdk/metric` and `otel/trace` (the OTLP HTTP exporters stay at v1.46.0). v1.47.0 fixes [GHSA-q7gw-24fr-5p69](https://github.com/advisories/GHSA-q7gw-24fr-5p69) (CVE-2026-128085); the SDK compiles these modules only into the optional telemetry bridge (build tag `otlp`). `SDKVersion` is `2.15.0`.
- **Not in these packages.** The changes made after the releases of 09/11/2026 outside the four SDKs, `@dcp-ai/google-a2a` and the two scaffold templates (among them the reference server and services, `lib/`, the CI and the specifications) are in the repository source, not in a registry package.
- **Notice.** [DCP-04 §3](spec/DCP-04.md#3-handshake-protocol), the A2A handshake, is under revision: the A2A functions of the four SDKs are unchanged and do not authenticate the counterparty. See `[Unreleased]`.
- **`@dcp-ai/google-a2a` 2.1.1.** Its README and a comment in its source, which its type declarations carry, change: they no longer offer a DCP-04 A2A session as proof of possession (see the notice above). Its JavaScript does not change; the package no longer includes the four translated READMEs, which are in the repository under `i18n/`.
- **`@dcp-ai/create-langchain` and `@dcp-ai/create-openai` 2.0.2.** The `canonicalize` of the projects they generate writes a hole or an `undefined` in an array as `null`, and leaves out an object member that is `undefined`, a function or a symbol, as `JSON.stringify` does; 2.0.1 wrote nothing between the commas, `[]` for `[,]`, and such a member as `"a":undefined`. See `[Unreleased]`.
- **Unchanged.** The wire format, the signatures, the existing profiles, `dcp-jcs-v1` and the experimental opt-in `dcp-jcs-v2` APIs. `@dcp-ai/wasm` 2.2.0, `@dcp-ai/cli` 2.2.0 and the other npm adapters get no new version: a new installation of the CLI resolves `@dcp-ai/sdk` 2.5.0 through its `^2.4.0` range, and one of an adapter through its `^2.2.0` range.

## [2026-11-09] Six releases

Published on 09/11/2026 from `main` (`cdb7099b`, #140). The npm tarballs are the files tested before publication, with the same `sha512` integrity; the PyPI wheel and sdist and the crate were rebuilt from `main` by the release workflows and contain the same source files as the tested artifacts (the Python files differ only in metadata: Metadata-Version 2.5, hatchling 1.33.0 and the recomputed RECORD; the crate adds `.cargo_vcs_info.json`, which names `main`); the Go module is the tag `sdks/go/v2.14.0` on `main`, with the same files and `h1` as the tested module. See [Published versions](docs/README.md#published-versions).

| Package | Published | Previous |
|---|---|---|
| `@dcp-ai/sdk` | 2.4.0 | 2.3.0 |
| `dcp-ai` (PyPI) | 2.11.0 | 2.10.2 |
| Go `sdks/go/v2` | v2.14.0 | v2.13.0 |
| Rust `dcp-ai` | 2.14.0 | 2.13.0 |
| `@dcp-ai/wasm` | 2.2.0 | 2.1.3 |
| `@dcp-ai/cli` | 2.2.0 | 2.1.1 |

- **Added (opt-in).** Delegated admission, admission from bytes and mandate acknowledgment in the TypeScript, Python, Go and Rust SDKs, and the raw WASM export `wasm_canonicalize_v2_result`; see `[Unreleased]`.
- **Acceptance change.** Ed25519 P-ED-1 in the four SDKs, the WASM build and `dcp-ai verify`: a public key or R that is not a canonical encoding, or is of order dividing 8, is rejected. Keep failing evidence as it is; sign again with the same key when it meets P-ED-1, rotate a non-canonical public key and replace a key of small order.
- **Fixes.** WASM `hashObject` and `deriveKid` throw instead of returning an error envelope as a value, and `canonicalize` tells an `{ error: … }` value from an error; Go reads SLH-DSA-192f keys without a panic.
- **Packaging and dependencies.** The `@dcp-ai/wasm` binary is built without the builder's local paths, and a release gate checks the packed files. `@dcp-ai/cli` includes `LICENSE`, requires `@dcp-ai/sdk` `^2.4.0` and reads its version from `package.json`. The Rust `otlp` feature requires `anyhow` 1.0.103 and `tokio` 1.53.3 or later (RUSTSEC-2026-0190, RUSTSEC-2026-0386); the default and `wasm` builds select neither.
- **Unchanged.** The wire format, the signatures, the profiles, `dcp-jcs-v1` and the experimental opt-in `dcp-jcs-v2` APIs. The npm adapters get no new version: `@dcp-ai/express` 2.1.0 keeps its published files, which include no `LICENSE`, and a new installation resolves `@dcp-ai/sdk` 2.4.0 through its `^2.2.0` range. The `LICENSE` file added to `integrations/express` is in the repository only.

## [2026-11-05] Auditable releases

Published on 05/11/2026 after review as auditable candidates. The npm tarballs are the files tested before publication; the PyPI wheel and sdist and the crate were rebuilt from `main` by the release workflows and contain the same files as the tested artifacts (the crate's `.cargo_vcs_info.json` names `main`); the Go module is the tag `sdks/go/v2.13.0` on `main`. See [Published versions](docs/README.md#published-versions).

| Package | Published | Previous |
|---|---|---|
| `@dcp-ai/sdk` | 2.3.0 | 2.2.1 |
| `dcp-ai` (PyPI) | 2.10.2 | 2.10.1 |
| Go `sdks/go/v2` | v2.13.0 | v2.11.1 |
| Rust `dcp-ai` | 2.13.0 | 2.11.1 |
| `@dcp-ai/wasm` | 2.1.3 | 2.1.1 |

- **Contents.** The SDK changes made on `main` after the published versions (#103, #106, #107, #112 and #116 to #119), described in `[Unreleased]`, in each package README and in the release notes for [npm](docs/NPM_RELEASES.md), [Python](docs/PYTHON_RELEASE.md), [Go](docs/GO_RELEASE.md) and [Rust](docs/RUST_RELEASE.md).
- **Acceptance changes.** Every V2 verifier runs V2-2 schema validation, so schema-invalid bundles accepted before fail with `schema: <pointer> <keyword>` diagnostics. Go `v2.VerifyPayloadHash` accepts only the prefixed hash that `SignPayload` writes. The mandate validity helpers follow one contract, and mandate chains reject a root mandate that repeats a domain. WASM `dualMerkleRoot` follows V2-11; roots computed before stay as recorded ([migration](docs/NPM_RELEASES.md#migrating-dualmerkleroot-results)).
- **Unchanged.** The wire format, the signatures, the profiles, `dcp-jcs-v1` as the normative default and the experimental opt-in `dcp-jcs-v2` APIs.
- **Packaging.** The npm tarballs, the wheel, the sdist and the crate now include the Apache-2.0 `LICENSE`; the Go module zip already had it.
- **CLI and adapters.** `@dcp-ai/cli` and the npm adapters get no new version; [npm packages](docs/NPM_RELEASES.md#cli-and-adapters) says what was checked against `@dcp-ai/sdk` 2.3.0.
- **Earlier candidates.** These versions supersede the candidates of 30/10/2026 below (Go v2.12.0, Rust 2.12.0, `@dcp-ai/wasm` 2.1.2), which were never published; those numbers are not reused.
- **Package READMEs.** The README inside each published archive is the one prepared before publication and reads "prepared, not published"; published archives cannot change. The READMEs in this repository describe the published versions.

## Prepared, not published: Go v2.12.0, Rust 2.12.0 and `@dcp-ai/wasm` 2.1.2

Prepared in the repository on 30/10/2026 and **not published**: there is no `sdks/go/v2.12.0` tag, and crates.io and npm do not have these versions. At preparation time, [Published versions](docs/README.md#published-versions) and the installation commands kept naming the registry versions of then (Go `v2.11.1`, Rust `dcp-ai` 2.11.1, `@dcp-ai/wasm` 2.1.1); the current ones are in [Published versions](docs/README.md#published-versions). The changes are described in `[Unreleased]` and in the release notes for [Go](docs/GO_RELEASE.md), [Rust](docs/RUST_RELEASE.md) and [npm](docs/NPM_RELEASES.md).

- **Go v2.12.0:** the acceptance change of `v2.VerifyPayloadHash` (the output of `SignPayload` is accepted and a bare digest is rejected; it checks the hash only) and the additive `v2.RawAuditEventV2`. `SDKVersion` is `2.12.0`.
- **Rust `dcp-ai` 2.12.0:** the additive `v2::types::RawAuditEventV2` and `RawAuditEventError`, and, with the `wasm` feature, the corrected `wasm_dual_merkle_root`. Telemetry reads the package version.
- **`@dcp-ai/wasm` 2.1.2:** `dualMerkleRoot` and `wasm_dual_merkle_root` compute the V2-11 dual Merkle root; no JavaScript API is added.
- New tests of the experimental candidate (gate 7) change no default. `dcp-jcs-v1`, the profiles, the wire format, the dependencies and the cryptography are unchanged. The three packages no longer include the translated READMEs, which are under `i18n/`.

> **Note (05/11/2026).** These candidates date from 30/10/2026 and were never published. Later changes on `main` are
> not part of them: V2-2 schema validation in every V2 verifier (#116) and the mandate chain checks (#117 to #119). The
> [releases of 05/11/2026](#2026-11-05-auditable-releases) contain those changes and
> supersede these; the manifests on `main` carry their version numbers, and 2.12.0 and 2.1.2 are not reused. See the
> [audit dossier](docs/conformance/AUDIT_DOSSIER.md#artifacts).

## [2026-10-28] SHA3 patch releases

Published on 28/10/2026: `@dcp-ai/sdk` 2.2.1, `@dcp-ai/wasm` 2.1.1 and `@dcp-ai/cli` 2.1.1 on npm, `dcp-ai` 2.10.1 on PyPI, the Go module `v2.11.1` (tag `sdks/go/v2.11.1`) and Rust `dcp-ai` 2.11.1 on crates.io. The other ten npm packages are unchanged. See [Published versions](docs/README.md#published-versions) and the release notes for [npm](docs/NPM_RELEASES.md), [Python](docs/PYTHON_RELEASE.md), [Go](docs/GO_RELEASE.md) and [Rust](docs/RUST_RELEASE.md).

### Secondary SHA3-256 verification

- **Acceptance change: the secondary SHA3-256 fields are verified when present** (developed on 27/10/2026).
  The TypeScript, Python, Go and Rust V2 verifiers, and the WASM build from the Rust SDK, now check
  `audit_merkle_root_secondary` (the SHA3-256 tree built like the primary one; `sha3-256:` followed by 64 zeros for an
  empty trail), each `prev_hash_secondary` (`"GENESIS"` on the first entry, then the SHA3-256 of the entry before it as
  carried) and each `intent_hash_secondary` (the SHA3-256 of the intent payload), as `spec/VERIFICATION.md` V2-11 and
  its erratum of 27/10/2026 state. Absent fields are not required, so a verified bundle may still lack a complete
  secondary chain; a present field that is `null`, not a string or wrong is rejected. Admission and the experimental
  candidate routes reuse these checks; no API, result field, canonicalization or `hash_alg` handling changes. The
  `prev_hash_secondary` schema pattern also accepts `"GENESIS"`, which OpenClaw writes on the first entry. Shared
  vectors: `tests/interop/v2/secondary_sha3_vectors.json`. Earlier versions do not check these fields. The published adapters `@dcp-ai/express`, `@dcp-ai/openclaw`, `@dcp-ai/anthropic-mcp` and `@dcp-ai/google-a2a` 2.1.0 were not republished: they depend on `@dcp-ai/sdk` `^2.2.0` and get the secondary checks once your lockfile resolves `@dcp-ai/sdk` 2.2.1 or later.

### Package metadata

- `@dcp-ai/cli` 2.1.1 requires `@dcp-ai/sdk` `^2.2.1`, and `dcp-ai --version` reports `2.1.1` instead of the stale `1.0.0`.
- Telemetry reports the new versions: Go `SDKVersion` `2.11.1`; the TypeScript, Python and Rust SDKs read their package version.

## [Unreleased]

### Security

- **SDKs: a check refuses a missing value instead of accepting it** (source on `main`, added after the releases of
  31/12/2026 and not in them; no version bump). Some checks could pass when the application did not have the value they
  depend on, for example after a lookup that found nothing. **Behaviour change:** they now fail.

  - **Proof of possession** (`verifyRegistrationPoP` and its ports, in the four SDKs and `@dcp-ai/wasm`): without a
    challenge, or with one whose `kid`, `agent_id`, `timestamp` or `nonce` is missing or empty. Rust and
    `@dcp-ai/wasm` already refused a missing member, but not an empty one.
  - **A2A resume proof** (`verifyResumeProof` and its ports, in TypeScript, Python and Go): for a session without a
    32-byte key. `createSession` in TypeScript now requires 32 bytes, as Python and Go did.
  - **Blinded RPR** (`verifyBlindedRpr` and its ports, in the four SDKs): with a full RPR that has no `human_id`.
  - **Session expiry** (Go, `v2.IsSessionExpired`): a value that is not an RFC 3339 timestamp counts as expired, as in
    the other SDKs.
  - **Mandate revocation** (`revokeDelegation` and its ports, in the four SDKs): `revoked` is `false` when the mandate has
    no `mandate_id`, and in Go also when there is nowhere to record it. Python raised `KeyError` without one, and Go
    panicked with a `nil` map.

  Also in Go, `v2.EncryptMessage`, `v2.DecryptMessage`, `v2.CompositeVerify`, `v2.VerifyKeyRotation`,
  `v2.GenerateRegistrationPoP` and `v2.SignBundleV2` return an error for a `nil` session, signature, record, challenge
  or bundle, and `v2.NeedsRekeying` returns `false` for a `nil` session; before, they panicked. In the
  four SDKs, the comment of `verifySignedBundle` (V1) now says that, without a public key, it uses the one inside the
  bundle, which does not prove who signed. The wire format, the signatures and `dcp-jcs-v1` do not change.

- **Reference gateway: a bound on the work of verifying one bundle** (source on `main`, not in a published version; no
  version bump). Each PQ checkpoint a bundle carries is one more composite signature to verify. `POST /verify`,
  `POST /v2/bundle/verify` and `POST /v2/admit` now refuse with 413, before verifying anything, a bundle that carries,
  or lists in its manifest, more than 16 PQ checkpoints (`MAX_PQ_CHECKPOINTS` changes the limit), and read bodies of
  at most 512 KiB instead of 1 MB. The elevated and maximum tiers make one checkpoint per audit entry, so an intent of
  more than 16 actions there needs a higher limit. A bundle signed with ML-DSA-65 is about 35 KB, one signed with
  SLH-DSA-192f about 250 KB. **Behaviour change:** on those three routes, a larger body or a bundle with more
  checkpoints gets 413; the other routes keep 1 MB. No change to the SDKs, the schemas, the wire format or
  `dcp-jcs-v1`.

- **OpenTelemetry Go v1.48.0 in the Go SDK** (source on `main`, not in a published version; no version bump). The five
  `go.opentelemetry.io/otel` modules move from v1.47.0 and the two OTLP HTTP exporters from v1.46.0. It fixes
  [GHSA-49pp-h3pg-v763](https://github.com/advisories/GHSA-49pp-h3pg-v763),
  [GHSA-fjhj-hvgg-j937](https://github.com/advisories/GHSA-fjhj-hvgg-j937) and
  [GHSA-g3pw-h497-xqr9](https://github.com/advisories/GHSA-g3pw-h497-xqr9) (all medium), which affect the exporters. The
  SDK compiles these modules only into the optional telemetry bridge (build tag `otlp`). `golang.org/x/crypto` moves from
  v0.55.0 to v0.59.0. The minimum Go version stays at 1.26. v2.15.0 keeps the previous versions.

- **Revocation service: a damaged state file stops the start instead of losing a line** (source on `main`, not in a
  published version; no version bump). When the service replayed its `REVOCATION_STATE_PATH` file at start, it skipped
  a line it could not read, wherever it was, and the compaction that follows removed that line from the file for good,
  so a revocation on it no longer applied. A line it could read but not use, such as a re-registration without the
  line that registered the agent, made every start fail. The service now refuses to start, with an error that names
  the file and the line and with the file left as it is, when a line before the last is unreadable (not JSON, or not
  UTF-8) or is not a record it can use. An incomplete last line, which a write cut short leaves and which was never
  acknowledged, is still dropped with a warning. A write that fails or is not complete is cut back from the file and
  its request gets 500, and the directory is synced after the compaction's rename. **Behaviour change:** a state file
  with a damaged line before the last no longer loads; the operator repairs that line, or restores the file from a
  backup, before starting the service again.

- **SDK bundle signers: a session expires by default, after the default duration of the bundle's security tier**
  (source on `main`, not in a published version; it goes with the next minor version of each SDK, no version bump
  yet). The V2 bundle signers wrote `session_expires_at` only when the caller gave one, so a bundle signed with the
  defaults had a session without an end.
  `signBundleV2` and `signBundleV2ClassicalOnly` (TypeScript), `sign_bundle_v2` and `sign_bundle_v2_classical_only`
  (Python), `SignBundleV2` (Go), `sign_bundle_v2` (Rust), and `signBundle` and the `wasm_sign_bundle` export (WASM)
  now give a manifest without `session_expires_at` the signing time plus the default duration of the security tier
  computed from the intent and the policy decision, as a verifier does (not the passport's `risk_tier`; a DCP-09
  chain's tier floor is not counted): 86400 s routine, 14400 s standard, 3600 s elevated, 900 s maximum;
  `session_issued_at` is the signing time. An expiry in the manifest or given to the signer is kept as before; an
  empty or null session field in the manifest counts as absent in every SDK, as it already did in Go. To sign without
  one: `sessionExpiresAt: null` (TypeScript and WASM), `session_expires_at=None` (Python, as before),
  `v2.WithoutSessionExpiry()` (Go, a new variadic option, so a function value of the old `SignBundleV2` type no longer
  matches), `sign_bundle_v2_without_session_expiry` (Rust) or `wasm_sign_bundle_without_session_expiry` (WASM).
  `dcp sign-bundle --composite` signs with the default and takes `--no-session-expiry`. The default never goes below
  900 s, so under `strict-v1` (at most 300 s) the signer still passes an expiry of 300 s or less, as the implementer
  guide now says. The repository's examples, vector generators, MCP receipts (verified later, offline) and
  interop-matrix agents sign without one, as before. **Behaviour change:** bundles already issued verify as before; a
  bundle signed with the defaults now expires, and a verifier rejects it after its tier's duration.
  `generate_session_expiry` (Python and Rust) and `GenerateSessionExpiry` (Go) now give an unknown tier name the
  elevated duration (3600 s) instead of 14400 s, as TypeScript already did.

- **Release validation: the browser lane compares the published `@dcp-ai/wasm` with the public API of its version**
  (CI only; no package or version change). `tools/release-validation` compared the exports of the published package
  with the checkout's `browser/expected-api.json`, so a new export in the sources failed the validation of a version
  that does not have it yet. The public API of the published version is now pinned in `manifest.json`
  (`packages.npm-wasm.api`), and the kit's `wasm-browser.mjs` takes it with `--expected-api <file>`; without the
  option it still compares with `browser/expected-api.json`, as the CI does for the checkout's build. A release that
  changes the API updates the pin with the version.

- **DCP-09 mandate chains: an `authority_scope` entry, a mandate and its `sub_delegation` have only the members of
  the schema, and `limits` holds upper bounds** (source on `main`, not in a published version; it goes with the next
  minor version of each SDK, no version bump yet). The chain verifiers compared `domain`, `actions_permitted`,
  `data_classes` and `limits` and ignored any other member of an entry, which the schema forbids, so a constraint
  written under another name bound no sub-mandate. The same held at the top level of a mandate and in its
  `sub_delegation`, which the schema also closes: a signed root could carry a member there that a sub-mandate dropped.
  `verifyMandateChain` (TypeScript), `verify_mandate_chain` (Python, Rust) and `VerifyMandateChain` (Go) now reject a
  chain with such an entry, mandate or `sub_delegation` at any depth; for a mandate or a `sub_delegation`, the error
  names the member. A dated clarification of DCP-09 §3.5.2 makes it a requirement, and states that a number in
  `limits` is an upper bound: a constraint that a larger number would narrow is written as a value that is not a
  number, which every sub-mandate repeats identically. **Acceptance change:** a chain with a member outside the schema
  in an entry, a mandate or a `sub_delegation` no longer verifies; chains that follow the schema are not affected.

- **Workflows: third-party actions pinned by commit, one publication run per workflow and ref at a time, and the
  crates.io token kept out of the build** (CI only; no package or version change). Every action outside the
  `actions/` organization is referenced by the full commit SHA of the release it named, with that release in a
  comment, so a moved tag or branch changes nothing. The five publication workflows run one at a time per workflow
  and ref (`concurrency`): a second run for the same ref waits and the run in progress is never cancelled; a release
  runs on its own tag, so two releases do not wait for each other. The Rust publication checks the version and
  verifies the package with `cargo package --locked` in a job without the registry token, and publishes in another
  job, from a clean checkout of the same commit, with `cargo publish --locked --no-verify`, which packages again and
  builds nothing; that job runs only when the first one confirmed the version is absent from crates.io. The crates.io
  version check and the npm publication controls do not change.

- **Reference gateway: key rotation records only for classical-only agents, with the new key's fields set by the
  gateway** (source on `main`, not in a published version; no version bump). A rotation record signs
  `{old_kid, new_kid, timestamp}` with the old and the new key, and nothing else, and `POST /v2/keys/rotate` took one
  for any agent and kept the record's unsigned `new_key.created_at`, `expires_at` and `status`. The gateway now takes
  a rotation record only for an agent that has never registered a post-quantum key, from one Ed25519 key to another,
  with a `timestamp` at most 5 minutes old and 30 seconds ahead. It registers the new key with a `created_at` it sets
  itself, `status: "active"` and the old key's `expires_at`. It retires the old key at once, as before; its comment
  promised a grace window it never kept, and the specification's notes now say so. **Behaviour change:** an agent that
  has registered a post-quantum key gets 409 and has no key rotation on the gateway for now; a rotation to a key that is
  not Ed25519 gets 409; a record whose `timestamp` is not RFC 3339, older than 5 minutes or more than 30 seconds ahead
  gets 400; a rotation no longer sets or extends a key's expiry (the record's `expires_at` is ignored).

- **SDKs and integrations: audience binding needs `verifier_id`, and the recorded decision is exposed without
  admission** (source on `main`, not in a published version; it goes with the next minor version of each SDK and
  integration, no version bump yet). A verifier policy with `require_audience_binding` and no `verifier_id` accepted a
  bundle bound to any verifier. That is now a configuration error: `verifySignedBundleV2` (TypeScript) throws a
  `TypeError`, a Python `VerifierPolicy` fails validation, the Go and Rust verifiers (and WASM) answer
  `verified: false` with that error whatever the bundle, delegated admission (`admitDelegatedBundleV2` and its Python,
  Go and Rust counterparts) raises `AdmissionConfigError` with `CONFIG_INVALID_VALUE` before it reads the evidence, as
  for any other invalid operator policy, and the Express and OpenClaw integrations throw when they are configured. The
  audience check inside each verifier also fails closed without `verifier_id`. Verification is evidence, not
  authorization, and a verified bundle can record `block`: the Express middleware (`req.dcpAgent.recordedDecision`),
  the FastAPI middleware (`recorded_decision`) and the OpenClaw tool (`recorded_decision`) now expose the decision a
  bundle records when they only verify it, not only on admission, for V1 bundles as for V2. The implementer guide
  recommends starting from the `strict-v1` admission profile. **Behaviour change:** a configuration with
  `require_audience_binding` and no `verifier_id` no longer verifies, admits or starts.

- **Governance advisory modules removed, and the reference server no longer advertises governance keys or advisory
  auto-response** (source on `main`, not in a published version; no version bump). `algorithm-advisory.ts` and
  `governance.ts` (TypeScript) were not exported from `@dcp-ai/sdk` and nothing in the repository used them; their
  verification of governance-signed advisories did not hold up to review, and their signing function could not
  produce a signature that the verification accepted. They are removed until governance-signed advisories have a
  reviewed design: code that imported the files directly no longer can, and the public API of `@dcp-ai/sdk` does not
  change. The Python, Go and Rust SDKs only evaluate advisories and do not change. The reference server's
  `/.well-known/dcp-capabilities.json` advertises `governance_keys: false` and `advisory_auto_response: false`: it
  applies advisories under the operator token (`POST /v2/advisory/publish`, `POST /v2/advisory/auto-apply`) and does
  not verify governance signatures. The reference CLI no longer offers `dcp governance ceremony`, `sign-advisory` or
  `verify-advisory`, which signed and checked advisories outside any reviewed design (`verify-advisory` checked the
  hash binding and the signers, not the signatures), and `dcp audit gaps` reports Gap #4 as open.

- **`DCPAnchor` contract: ownership changes in two steps, and the previous owner stops submitting** (source on `main`;
  this repository deploys nothing; no version bump). `transferOwnership` handed the contract over at once, to any
  non-zero address, and the previous owner, authorized as a submitter at deployment, kept that right. Now
  `transferOwnership` only names `pendingOwner`, never the owner itself (the zero address cancels it), the named address takes over with
  `acceptOwnership`, and accepting removes the previous owner from `authorizedSubmitters`. The contract's header no
  longer presents commit-reveal as front-running protection: another authorized submitter can still anchor a hash
  first with `anchorBundle`, as the README already said, and a batch's `count` is the submitter's word. **Interface
  change:** a new owner must call `acceptOwnership`; a script or runbook that only calls `transferOwnership` leaves the
  owner unchanged.

- **Reference CLI: secrets stay off the command line and the terminal, and travel over https** (source on `main`, not
  in a published version; no version bump). `dcp emergency-revoke` took the revocation secret as `--token <secret>`,
  where other users of the machine can read it in the process list and where it stays in the shell history: it now
  reads it from `--secret-file <file>`, or from standard input with `--secret-file -`, and refuses `--token`.
  `dcp recovery-reconstruct` printed the reconstructed master secret, and with fewer shares than the threshold it
  printed another secret as a success: it now writes it to `--out <file>`, which is required and cannot be one of the
  input files, with mode 0600, and refuses fewer shares than the threshold of `--config <recovery_config.json>`, also
  required, and shares the config does not list or that repeat. The commands that check their endpoint
  (`emergency-revoke`, `rotate-key`, `capabilities`, `keys certify`) accept plain `http://` only to `localhost` or
  127.0.0.0/8, and `emergency-revoke` does not follow redirects. **Behaviour change:** a script that passes `--token`,
  runs `recovery-reconstruct` without `--out` or `--config` or names an `http://` endpoint on another host gets exit
  code 2.

- **SDKs: an emergency revocation secret has a single spelling, and `shamirReconstruct` checks its shares** (source on
  `main`, not in a published version; it goes with the next minor version of each SDK, no version bump yet).
  `verifyEmergencyRevocationSecret` (TypeScript), `verify_emergency_revocation_secret` (Python, Rust) and
  `VerifyEmergencyRevocationSecret` (Go) took the secret in upper case too, TypeScript also with any text after it and
  Python with whitespace in it; the reference services already checked the form themselves. They now take only the
  64 lowercase hex characters that `generateEmergencyRevocationToken` and its ports write. `shamirReconstruct`
  (TypeScript) took a share at index 0, which made the result that share's data, and indices outside 1 to 255
  (repeated indices failed only with an unrelated division error). It now throws for those, for repeated indices, for
  empty shares and for share data that is not a `Uint8Array`, and, given the recovery config's `threshold` as its new
  second argument, for fewer shares than that. A wrong share still gives a wrong secret, without
  error: compare the result with what the secret derives before using it. **Acceptance change:** a secret in any other
  spelling no longer verifies, and such shares throw, among them shares whose `data` is an array of numbers (as JSON
  gives them back) or whose `index` is a string, which reconstructed before.

- **`dcp-jcs-v1` Erratum 1: integers past ±(2^53 − 1) are rejected** (source on `main`, not in a published version;
  no version bump). Fix and acceptance change. The canonicalizers of the four SDKs (`canonicalizeV2`, `canonicalize_v2`,
  `CanonicalizeV2`, and the WASM build through Rust) reject an integer whose magnitude is 2^53 or more, as they reject a
  fraction, and so do `assertNoFloats` and `assert_no_floats` (Go's `AssertNoFloats`, as before, checks a value decoded
  from JSON); so does the reference verifier (`lib/verify.js`, used by the server and the CLI), which canonicalizes
  with the TypeScript SDK. Python raises `TypeError`, as for a fraction. Before, such an integer was signed, but the
  SDKs did not read it alike: TypeScript and Go read JSON numbers as binary64, Python and Rust read integer literals
  exactly, so the same literal could canonicalize to three different texts, a signature made with one SDK could fail
  in others, and in a bundle signed with `9007199254740992` the literal changed in transit to `9007199254740993` still
  verified in TypeScript, Go and the reference verifier. Within the range no canonical byte changes. An artifact
  signed by an earlier version with such an integer in canonicalized content does not verify here, including one that
  verified in every SDK before: the TypeScript and Go SDKs wrote such integers with the shortest digits of their
  binary64 value (`1152921504606847000`), which the four SDKs read back alike within the 64-bit range. Carry larger
  integers as decimal strings. The profile keeps its identifier ([Erratum 1](spec/CANONICALIZATION_PROFILE.md#8-errata)).
  The default catalog of the external conformance kit is 1.1.0, with 14 more `dcp-jcs-v1` cases (44, 14 of them
  rejections), and its six wrappers report the new rejection as `rejected`/`profile`; version 1.0.0 is archived byte
  for byte as `tools/conformance/external-catalog-1.0.0.json`, which release validation runs against the published
  versions. `@dcp-ai/sdk` 2.5.0, `dcp-ai` 2.12.0, Go v2.15.0, Rust `dcp-ai` 2.15.0, `@dcp-ai/wasm` 2.2.0 and earlier keep
  the earlier behaviour.

- **Transparency-log and anchor services: writes take the operator token and are bounded, lists come in pages, and a
  local record is no longer called anchored** (source on `main`, not in a published version; no version bump).
  `POST /add` (transparency log) and `POST /anchor` (anchor service) took any hash from anyone with no bound, and
  `GET /entries` and `GET /anchored` returned everything; the log also hashed its whole tree again for every entry,
  root, proof and signed tree head. Both writes now take `Authorization: Bearer <OPERATOR_TOKEN>`, and a full service
  answers 507 (`MAX_LOG_ENTRIES`, `MAX_HASHES`, 100000 by default). Both lists take `?start=&limit=`, at most 1000
  per page. The log keeps the roots of its complete subtrees (`lib/merkle.js`), so a root or a proof no longer hashes
  every entry; roots and proofs do not change. The anchor service answered `anchored: true` for a record it only kept
  locally (`onchain: false`, `tx_hash: null`): `anchored` is now true only on chain, and `recorded: true` says that
  the service holds the hash. A batch of several hashes is an RFC 6962 tree, as in the log (its root duplicated the
  last leaf and did not tell leaves from nodes), and `GET /status/:hash` now finds each hash of a batch, with its
  `leaf_index`, `leaf_hash` and inclusion `proof`; before, such a hash answered `pending: false` and nothing showed it
  was in the batch. A hash submitted again keeps its first record, and `GET /status/:hash` finds it with or without
  the `sha256:` prefix. **Behaviour change:** a write without the operator token gets 401; `GET /entries` and
  `GET /anchored` return the first 1000 by default; `anchored` is `false` for every record of the reference anchor
  service; batch roots change. The service submits nothing on chain, so no anchored root is affected.

- **Revocation and transparency-log services: a kid revocation revokes that key only, and a pinned key that signs
  more logs than are followed raises an alert** (source on `main`, not in a published version; no version bump).
  `POST /v2/revoke` on the revocation service also recorded an agent-level revocation the first time one of the
  agent's kids was revoked, although its comment said it would only when no key was left: after a routine key
  rotation the agent showed as revoked in `/check/:agent_id` and in the deny list for good, since revocations are
  final. It now records the kid revocation only. **Behaviour change:** after a kid revocation, `/check/:agent_id` and
  the `revocations` of the lists no longer show the agent; a client reads the kid's status in `/v2/check/kid/:kid` or
  in `kid_revocations`, as the admission deny list and the Express middleware already do, and `POST /revoke` can still
  revoke the agent (it used to get 409). Agent-level records that an earlier version derived this way (`signature`
  `composite:<kid>`) stay in a state file: with the service stopped, the operator deletes their lines. The
  transparency log's gossip follows at most 8 `log_id`s per pinned key and ignored a head of any further log of that
  key without a word, so that log's split views went unseen. Such a head now raises an `untracked_log_detected`
  alert, one per key, with one head of each followed log and the head received as evidence (`UntrackedLogAlert` in
  `api/openapi.yaml`). **Behaviour change:** `GET /gossip/alerts`, `GET /gossip/peers` and `POST /gossip/exchange`
  can return this second alert type; a client that reads only split views filters on `type`.

- **Key rotation records: a key counts only when its signed kid is derived from it** (source on `main`, not in a
  published version; no version bump). The two signatures of a rotation record cover `{old_kid, new_kid, timestamp}`:
  kids, not keys. `verifyKeyRotation` (TypeScript), `verify_key_rotation` (Python, Rust) and `VerifyKeyRotation` (Go)
  verified them with the keys they were given, without checking that those keys are the ones the signed kids name. A
  record whose `new_key` had been replaced by another key, with a proof of possession signed by that key, verified
  with the old key's authorization untouched. Now the proof of possession counts only when `proof_of_possession.kid`
  and `new_key.kid` equal `new_kid`, `new_key.alg` equals `proof_of_possession.alg`, `new_key.public_key_b64` equals
  the new key given, and that key is canonical base64 with `new_kid` derived from it (specification §3.2). The
  authorization counts only when `authorization_sig.kid` equals `old_kid` and the old key given is canonical base64
  with `old_kid` derived from it. In Go and Rust, where the caller passes the providers, each must be its signature's
  algorithm; otherwise that signature does not count. **Acceptance change:** a record whose kids are not derived from
  its keys, or whose `new_key` is missing or is not the key verified, is no longer valid. Records built by
  `createKeyRotation` and its ports with the keys' derived kids are not affected. In Go and Rust, `CreateKeyRotation`
  and `create_key_rotation` now refuse a new key algorithm that is not the new provider's: such a record would never
  verify. `new_key.created_at`, `new_key.expires_at` and `new_key.status` are still not signed: nothing in the record
  proves them. The reference server derived the new kid itself and was not affected; it now passes `new_key` to the
  verifier, and a rotation whose `proof_of_possession.kid` or `authorization_sig.kid` is not the kid it signs for gets
  403. The four SDKs run the shared cases of `tests/interop/v2/key_rotation_vectors.json` (23, written by
  `tests/interop/v2/generate-key-rotation-vectors.mjs`). No change to the wire format or to what is signed.

- **`mpa-v1`: the Go signer signs data of the profile only** (source on `main`, not in a published version; no version
  bump). `CreatePartyAuthorization` of the Go SDK signed any payload the canonicalization could write. For bytes that
  are not UTF-8 `encoding/json` writes U+FFFD, so a party that held `keys/\xff` signed `keys/\uFFFD`, and an executor
  that stated that was authorized. The signer now refuses, with `CONFIG_INVALID_VALUE`, a payload that is not an
  object of data of the profile (JSON values as the request builder takes them, well-formed text, integers from -(2^53
  - 1) to 2^53 - 1, at most 32 levels), as the signer of the TypeScript SDK does, and an operation, a party or a role
  that is not UTF-8. A nil slice or map under the last level a payload may nest is taken, as the `null` it is written
  as.

- **`mpa-v1`: well-formed text, a nesting limit and the profile's own algorithms** (source on `main`, not in a
  published version; no version bump). Follow-ups from the independent review of the profile, in the four SDKs unless
  noted. A string of `operation_payload` with an unpaired surrogate, or with bytes that are not UTF-8, is not data of
  the profile: the Go SDK read it as U+FFFD, so an executor that stated `keys/\xff` was authorized by parties that had
  signed `keys/\uFFFD`, and the Rust SDK could not read the record at all. Such a record now gets
  `MPA_NOT_REPRESENTABLE`, and the request builders and what the executor states refuse it with
  `CONFIG_INVALID_VALUE`. Outside `operation_payload`, a record with such text in any string does not conform to its
  schema (`MPA_SCHEMA_INVALID`), and a policy set with it does not load. `operation_payload` nests at most 32 levels
  deep. A policy set whose `required_parties` is above 16, the most authorizations a record holds, does not load
  (`CONFIG_MPA_UNSATISFIABLE`). The algorithms of a hybrid signature are the profile's own in the four SDKs: the
  TypeScript and Python SDKs took them from the default verifier policy, an object any code in the process can change.
  Go: a nil registry is an error instead of a panic, and `Now` is read in milliseconds, as the other SDKs take the
  clock. As parameters the Go SDK takes JSON values only, as the other SDKs do: nil, a bool, a string of UTF-8, a
  number, and a `[]interface{}` or a `map[string]interface{}` of those. A struct, a pointer, a typed slice or map, or
  a type that writes its own JSON gets `CONFIG_INVALID_VALUE`: `encoding/json` would write U+FFFD for bytes that are
  not UTF-8, and a tag or a method of the type can hide that it did. Python: a `required_parties` in a record that no
  binary64 holds is not an integer of the schema, a member name that is not a string is not data, and a subclass of
  the policy store is not a loaded store. TypeScript: `createPartyAuthorization` signs only data of the profile, also
  for a v2.0 payload with no `request`: a `Map` in a payload was signed as `{}`, and a payload with an `undefined`
  member, an integer outside the range or more than 32 levels is now refused with `CONFIG_INVALID_VALUE`;
  `checkMultiPartyAuthorizationStructure` returns a result for JSON written to make it throw. The
  [profile](spec/profiles/multi-party/README.md) states the rules (§2.2, §2.3, §3 and §4), says what a result reveals
  of the operator's policy set and trust set, and adds A4: an adapter must return it only to callers the operator lets
  learn that. Eight cases are new in `tests/interop/v2/multi_party_vectors.json` (142, and 62 policy configuration
  cases), among them a classical signature that does not verify under a post-quantum one that does, a key the operator
  marks expired and a validity one millisecond too long; CI checks that the file matches its generator.

- **Reference server and services: follow-ups from the reviews of the hardening and of the multi-party route** (source
  on `main`, not in a published version; no version bump). **Acceptance changes.** `POST /v2/audit/append` and
  `POST /v2/passport/register` take a signature with no post-quantum half only while the verifier mode is
  `classical_only` or `hybrid_preferred` and no applied advisory has withdrawn its algorithm: after an advisory that
  revoked `ed25519`, an agent with one Ed25519 key went on appending audit events. A signature whose post-quantum half
  uses an algorithm an applied advisory has withdrawn is refused on both routes. `POST /v2/advisory/auto-apply`
  answers `policy_modified: true` and records the change when it puts the mode back to `pq_only` after the operator
  had set another by hand. A body that is the JSON value `null` gets 400 instead of 500, on the server and on the
  anchor, transparency-log and revocation services, and a V1 bundle whose key has another size or is not base64 gets
  `verified: false` instead of 500. **Documentation.** The server README says what `POST /v2/multi-party/authorize`
  does not read (no verifier policy, advisory or mode), that its trusted principals file also turns on
  `POST /v2/admit` without a token, and that its caller holds the operator token; the operator guide lists
  `DCP_MULTI_PARTY_POLICY_FILE` and says that an advisory changes nothing until it is applied; the OpenAPI document
  lists 413 and 429 for the route and a `pq` that may be null. **Tests.** The suites cover what the reviews found
  untested in the route, among it a number outside the range of the profile (400 when stated, 403 in a record), and
  the test harness tries the next port the system offers without spending an attempt of the service.

- **`mpa-v1`: every number in the signed payload is an integer from -(2^53 - 1) to 2^53 - 1** (source on `main`, not
  in a published version; no version bump). The profile compares `parameters` through `dcp-jcs-v1`, and the SDKs did
  not write the same text for an integer a binary64 does not hold exactly: the TypeScript and Go SDKs rounded it, the
  Python SDK wrote every digit, and the Rust SDK did so up to 64 bits. With the Go SDK, a record whose parties signed
  `1234567890123456789` was authorized for an executor that stated `1234567890123456790`, and one SDK could authorize
  a record that another refused. Now, in the four SDKs, a record with a number outside that range in
  `operation_payload` gets `MPA_NOT_REPRESENTABLE` before any signature is read, and the request builders and
  `expected.parameters` refuse one with `CONFIG_INVALID_VALUE`. A larger value, such as a 64-bit identifier, goes in a
  string. The TypeScript SDK also takes JSON data only: a `Set`, a `Map`, a `RegExp` or a `Date` in `parameters` was
  compared as `{}`, so stating one matched a signed empty object; those, class instances, `undefined` and sparse
  arrays are now refused the same way. The [profile](spec/profiles/multi-party/README.md) states the range in §2.2, §3
  and §4. `dcp-jcs-v1`, the signed bytes and the schemas do not change; eight cases are new in
  `tests/interop/v2/multi_party_vectors.json`. Found by the independent review of the profile.

- **Reference server: `POST /v2/audit/append` checks the event and its signature, and keeps no events** (source on
  `main`, not in a published version; no version bump). The endpoint took any JSON as an audit event from anyone, one
  without `agent_id` included, and kept every body in memory with no limit, so requests alone could exhaust the
  gateway's memory. An event is now accepted only if it is a V2 audit entry (`schemas/v2/audit_entry.schema.json`) of
  a registered agent and `signature` is a composite signature over it under `DCP-AI.v2.AuditEvent` by the agent's
  active keys, both of them when the agent registered a post-quantum key, also once the registry no longer holds that
  key's entry. Accepted events are counted, not kept: `chain_length` is the number of requests accepted for the agent,
  so an event sent again counts again, and `prev_hash` is still not compared. A 400 for a body that does not fit its
  schema lists at most 50 problems, on this route and on the others that check one. **Acceptance change:** an
  unsigned event, or one that is not schema-valid, got 201 and now gets 403 or 400.

- **Verification server and revocation service: a registered emergency revocation token is replaced only with its
  secret or by the operator** (source on `main`, not in a published version; no version bump). Re-registering an
  agent with a newer passport, signed by its active keys, also replaced its emergency revocation token. The token is
  what the principal uses when those keys are compromised, so the keys alone no longer replace it: a re-registration
  whose passport carries a different token is refused with 403 unless the request also carries
  `current_revocation_secret`, the secret of the registered token, or the operator token. A passport with the same
  token, or without one, re-registers as before and keeps the registered token. The revocation service also refuses a
  token that is not a string: it took an array holding one, and then answered 500 to that agent's emergency
  revocation. **Acceptance change:** on `POST /v2/passport/register` (gateway) and `POST /v2/register` (revocation
  service), a token replacement signed only by the agent's keys got 201 and now gets 403. No change to the SDKs, the
  passport schema or the wire format.

- **Reference server: `POST /verify` applies the verifier policy to V1 bundles** (source on `main`, not in a
  published version; no version bump). For a V1 bundle (one Ed25519 signature, no post-quantum one) the server read
  only `allow_v1_bundles`, so it answered `verified: true` whatever mode its policy required. It now takes a V1 bundle
  only where VERIFICATION.md V2-10 would accept a classical-only bundle, the rule the Express, OpenClaw and FastAPI
  integrations already apply: `allow_v1_bundles` is true, the policy still accepts `ed25519`, and the stricter of the
  policy mode for the V1 passport's `risk_tier` and the mode of the security tier of the V1 intent and policy decision
  is `classical_only` or `hybrid_preferred`. The answer to a V1 bundle now carries `warnings`: without
  `public_key_b64` in the request, it says that the signature was checked against the key the bundle itself declares.
  `POST /v2/advisory/auto-apply` now switches the whole policy to `pq_only` when an advisory leaves it no classical
  algorithm. It changed the default mode only, so the risk tiers kept the mode they had: a V1 bundle went on
  verifying where that mode took it, and a hybrid V2 bundle was refused. **Acceptance change:** under the default
  `hybrid_required`, which `docker/docker-compose.yml` also sets, V1 bundles that verified before are answered
  `verified: false`; `VERIFIER_MODE=classical_only` or `hybrid_preferred` still takes those of a routine or standard
  intent. Where the policy refuses V1 bundles, a body that is not a V2 bundle gets that refusal (200,
  `verified: false`) before the rest of it is read: one without a public key got 400, and one with schema or
  signature errors got those errors. `lib/verify.js`, the CLI and the SDKs do not change.

- **DCP-04 §3 (A2A handshake) and DCP-09 §8 are under revision: do not implement them as written** (specification and
  documentation only; no change to the behaviour of any code, to schemas, defaults or versions). As specified, the
  handshake does not authenticate the parties: its messages are not signed with the agents' keys, so nothing ties the
  ephemeral KEM key or the negotiated parameters to the bundle a party presents, and a signed bundle is a public
  artifact. Completing it does not establish which agent is at the other end, so the mutual authentication the
  specification states for it does not hold. [spec/DCP-04.md](spec/DCP-04.md#3-handshake-protocol) says so in its
  status and at the start of §3, and the [A2A profile](spec/profiles/a2a/README.md) and [DCP-09](spec/DCP-09.md) §8
  point to that notice; the sessions of §4, the trust model of §5, the counterparty recorded in the audit entries of
  §6 and the handshake extension of DCP-09 §8 inherit the limitation, and neither DCP-04 nor DCP-09 conformance (item
  6 of its §11 is that extension) can be claimed until both sections are revised. No SDK implements the complete
  handshake, and no SDK or service claims DCP-04 conformance. The SDK helpers that build `A2A_HELLO` and
  `A2A_WELCOME` and encrypt session messages are unchanged: they do not authenticate the counterparty, and verifying
  its bundle does not either; a caller that needs to know its peer must establish that outside this handshake. The
  documentation of the Google A2A integration no longer names a DCP-04 session as proof of possession. A revision of
  §3 is pending.

- **Multi-party authorization: the opt-in `mpa-v1` profile decides; the published functions check structure only**
  (source on `main`, not in a published version; no version bump). A multi-party authorization record decides nothing
  on its own: its `required_parties` is not signed, each role is written by the party that signs it, and nothing in it
  says which parties may speak for the object of the operation. The functions the Python, Go and Rust SDKs publish as
  `verify_multi_party_authorization` / `VerifyMultiPartyAuthorization` check the shape of a record and verify no
  signature: their result is not an authorization. They are deprecated in favour of
  `check_multi_party_authorization_structure` / `CheckMultiPartyAuthorizationStructure`, with the same parameters and
  the same result. The new [`mpa-v1` profile](spec/profiles/multi-party/README.md) decides:
  `evaluateMultiPartyAuthorization` (TypeScript), `evaluate_multi_party_authorization` (Python, Rust) and
  `EvaluateMultiPartyAuthorization` (Go) give `authorized: true` only when distinct parties that the operator's policy
  lists for the target signed, with both signature components and keys of the operator's principal trust set, exactly
  the operation, target and parameters the executor is about to carry out, for this verifier and inside the validity
  window, and they meet the operator's threshold and required roles. The target, the audience and the validity window
  travel in a signed `request` block inside `operation_payload`; the record's schema, the signed bytes, the
  `DCP-AI.v2.MultiPartyAuth` context and `dcp-jcs-v1` do not change. Two schemas are new
  (`multi_party_request.schema.json` and `multi_party_policy_set.schema.json`), and
  `tests/interop/v2/multi_party_vectors.json` holds the cases the four SDKs run. `@dcp-ai/sdk` now exports the
  multi-party functions; the module was in the source but not exported, and its tests are replaced. A record signed
  without the `request` block is never authorized under the profile: there is no legacy mode, and the parties sign
  again. The evaluation keeps no state, so an executor whose operation is not idempotent consumes `request_id` and
  executes atomically. **Acceptance change in the reference server:**
  `POST /v2/multi-party/authorize` now applies the profile, and only under the operator's configuration. Without
  `DCP_MULTI_PARTY_POLICY_FILE` (which needs `DCP_TRUSTED_PRINCIPALS_FILE`) the route does not exist and
  `features.multi_party_auth` is `false`. With it, the route answers only to the operator token
  (`Authorization: Bearer <OPERATOR_TOKEN>`; the server does not start without one of at least 32 characters), the
  body is `{ authorization, expected }` and the answer is the evaluation result, 200 only when `authorized` is true.
  It no longer answers `threshold_met` from the record's own
  `required_parties` and roles, and identities registered through `/v2/passport/register` are not parties.

- **OpenTelemetry Go v1.47.0 in the Go SDK; the source now needs Go 1.26** (source on `main`, not in a published
  version; no version bump). `go.opentelemetry.io/otel`, `otel/metric`, `otel/sdk`, `otel/sdk/metric` and `otel/trace`
  move from v1.46.0 to v1.47.0, which fixes [GHSA-q7gw-24fr-5p69](https://github.com/advisories/GHSA-q7gw-24fr-5p69)
  (CVE-2026-128085, medium): attribute values made of U+FFFD runes bypassed `AttributeValueLengthLimit` in `otel/sdk`
  and `otel/trace`. The SDK compiles these modules only into the optional telemetry bridge (build tag `otlp`) and sets
  no attribute length limit itself. The two OTLP HTTP exporters, which the advisory does not list, stay at v1.46.0, and
  `golang.org/x/sys` (indirect) moves from v0.47.0 to v0.48.0. v1.47.0 declares `go 1.26.0`, so the `go` directive
  moves from 1.25.0 to 1.26.0 in `sdks/go/go.mod` and in the three helper modules that build against the checkout (the
  conformance wrapper, the differential fuzzing shim and the interoperability agent). The published v2.14.0 is
  unchanged and still needs Go 1.25 or later; the next Go SDK release will need Go 1.26 or later. No change to the wire
  format, the signatures or verification.

- **P-ED-1 in the reference verifier, the CLI and the playground** (local source, not in a published version; no
  version bump). `verifyObject` in `tools/crypto.js` now checks P-ED-1 before TweetNaCl, as the SDKs do. Through it, so
  do the reference V1 path of `lib/verify.js` and `bin/dcp.js`, the transparency-log gossip and the revocation
  service's Ed25519 check. `dcp-ai verify` on V1 files and the playground's `verifyDetached` check it too. Each uses one
  of three identical copies of a byte helper: `tools/`, `cli/lib/` and `playground/js/core/ed25519-ped1.js`. **Acceptance
  change:** a key or R that is not a canonical encoding, or is of order dividing 8, was accepted before and now returns
  `false`; the CLI prints INVALID and exits 1. Errors and their order do not change. Three earlier tests changed only
  their expectations for the identity key. The published `@dcp-ai/cli` does not include this, nor does any published
  `@dcp-ai/sdk` (2.3.0 and earlier), so the copies installed from them do not either.

- **Ed25519 acceptance criterion P-ED-1** (local source of the TypeScript, Python, Go and Rust SDKs, not in a
  published version; no version bump). V1 `verifyObject` and its counterparts, and the default V2 Ed25519 provider,
  now also reject a signature whose public key or R is not a canonical encoding, or is one of the 8 points of order
  dividing 8 (the identity included), besides S >= L. The libraries still ensure valid points and
  [S]B = R + [k]A with k reduced mod L, without cofactor (for R, some by comparing the canonical encoding of
  [S]B − [k]A with the received bytes); the new checks compare bytes before them. Points with a
  torsion component that are not of small order are still accepted. This is an intentional change of acceptance:
  TypeScript, Go and Rust accepted some of these signatures before, and the official PyNaCl build already rejected
  them. A failed check returns `false`; inputs that raised an error still raise the same one. Signers, formats,
  contexts, `dcp-jcs-v1`, schemas and APIs do not change, and `pq_only` verifies no component it did not verify
  before. **Migration:** keep failing evidence as it is, never re-encode or reduce signed bytes; sign again with the
  same key when the key meets P-ED-1, rotate a non-canonical public key, and replace a key of small order. Not yet
  applied by the reference V1 verifier, the V1 CLI copy or the playground (S < L only); the reference V2 verifier,
  server and CLI change only when the SDK is rebuilt and reinstalled; WASM is compiled from the same Rust code but
  not run. Spec: `spec/profiles/crypto/README.md`; vectors: `tests/interop/v2/ed25519_ped1_vectors.json`.

- **DCP-05 to DCP-09 demo endpoints off by default, operator-only when enabled** (source on `main`, not in a published
  version; `server/`). The reference server's 31 schema-only endpoints for lifecycle, succession, disputes, rights and
  delegation records needed no token. Every request under their twelve path families now gets 404 unless the server
  starts with `DCP_DEMO_ENDPOINTS=dcp-05-09`, which needs an `OPERATOR_TOKEN` of at least 32 RFC 6750 b64token
  characters (an invalid setting stops the server); enabled, each request, GET included, needs exactly
  `Authorization: Bearer <OPERATOR_TOKEN>`, checked before the body is read. The endpoints still verify no signature
  and establish no principal authority. Decommissioning no longer changes a registered passport's status. The
  capabilities report the DCP-05 to DCP-09 features as `false` and describe the demo in
  `features.dcp05_09_demo_endpoints` and `demo_endpoints`. **Migration:** set `DCP_DEMO_ENDPOINTS=dcp-05-09` and a long
  `OPERATOR_TOKEN`, and send the bearer token with every request.

- **Simulated HSM provider removed** (source on `main`, not in a published version). `HsmCryptoProvider` and
  `HsmProviderFactory` (`sdks/typescript/src/providers/hsm-provider.ts`) had no hardware backend: `initialize()`
  reported an authenticated session without loading anything, and `verify` accepted any signature of the right
  length. They were not exported from the package entry point or registered; code that imported the file directly
  no longer can, and the public API of `@dcp-ai/sdk` does not change. `dcp audit gaps` counted Gap #11 closed
  because the file existed; it now reports it as open whatever files exist. The reference server's
  `/.well-known/dcp-capabilities.json` advertises `hsm_provider: false`.

- **Transparency log: split views are told apart from independent logs** (source on `main`, not in a
  published version; `services/transparency-log/`). Gossip compared every pinned peer's tree head with
  the local tree, so two independent logs that pin each other alerted as soon as they had the same size
  and different entries. It kept no history of a peer's heads to compare one view of it with another;
  a log showing two roots for one size could only trip that comparison by accident.
  - **What changes:** a log is identified by its pinned key and exact `log_id`, and each log keeps,
    per witnessed log, the first head of each size. An alert means that one log signed two roots for
    one size, seen by polling, through `POST /gossip/exchange`, or through two aliases of it. Heads of
    different logs are never compared, and the local tree only with this log's own heads. History is
    bounded (256 sizes per log, 8 logs per pinned key), dropped when no alias pins the key any more,
    and lost on a restart; a poll whose alias changed while it waited is discarded.
  - **Alerts:** new fields `peer_public_key`, `observed_root`, `source` and `evidence` (both signed
    heads, the signed fields and `signature` only). `local_root` is kept as a deprecated name of
    `observed_root`. Deduplication is by log, size and pair of roots, among the 100 alerts kept.
    `api/openapi.yaml` documents the alert and the evidence, types the roots as `[string, "null"]`, and
    now describes the tree head signature as Ed25519 and `public_key` as the base64 Ed25519 key.
  - **Unchanged:** the tree head format and signature, the endpoints and their status codes, the
    pinned keys, the 16 KB and timeout limits, non-overlapping polls, the environment variables, the
    SDKs, profiles and canonicalization. There is still no replication between logs and no consistency
    proof.
- **Acceptance change: a domain repeated in a root mandate** (source on `main`, not in a published version). The
  chain verifiers (`verifyMandateChain`, `verify_mandate_chain`, `VerifyMandateChain`) now apply the last sentence of
  DCP-09 §3.5.2 rule 5, a domain that appears twice in one mandate is not comparable, to every mandate of the chain,
  the root included. Domains are compared as the exact strings the JSON decodes to, with no case folding, trimming or
  Unicode normalization, as before.
  - **What changes:** a chain made of a root mandate alone whose `authority_scope` repeats a domain, with the same or
    with different actions, was accepted by the four SDKs; it is now rejected. Acceptance only narrows.
  - **Diagnostics:** a repeated domain is now reported among the errors of that mandate's own fields, once per domain,
    as `mandate[i]: authority_scope domain "…" is duplicated`. A root that repeats a domain and has sub-mandates was
    already rejected, at `mandate[1]` with `… is duplicated in the parent`; it is now reported at `mandate[0]`, and
    that message is no longer produced. A sub-mandate that repeats a domain was already rejected with the same
    message, which now comes before its link, attenuation and signature checks, so their errors are no longer listed
    with it. These texts and their order are the SDKs' diagnostics, not a protocol requirement.
  - **Unchanged:** the wire format, canonicalization, signatures and contexts, the hybrid policy, trust, attenuation
    between a mandate and its parent, revocation, the tier floor, the validity helpers and the chain times. WASM
    exports no chain function.
  - **Shared vectors:** `tests/interop/v2/mandate_domain_vectors.json`, 23 signed chains (8 to accept, 15 to reject),
    run by the four SDK suites. The verdicts follow rule 5; the exact error lists are a regression of these SDKs.
- **Acceptance change: mandate chain times** (source on `main`, not in a published version). The chain verifiers
  (`verifyMandateChain`, `verify_mandate_chain`, `VerifyMandateChain`) now read every time the same way. Validity
  windows, their nesting in the parent's window and the `expires_at` of the signer keys of both slots are RFC 3339
  instants of the subset the SDKs already parse, compared in milliseconds, both limits included. The verification
  time is floored to the millisecond, also before the epoch.
  - **What changes:** Python read these times as `datetime`, so it rejected year 0000 and any instant an offset moves
    out of years 1 to 9999, which TypeScript, Go and Rust accept. It also compared them with a `now` in microseconds.
    Go compared with a `now` in nanoseconds and TypeScript with an unfloored numeric `now`, so a key or window ending
    in the same millisecond as the verification time could be read as expired. A `now` of another type made
    TypeScript throw and Python raise; both now return `verification time is not an instant`.
  - **Acceptance:** it widens in two places, under the common contract and without a normative change. With the
    floor, a verification time inside the last millisecond of a window or of a key's validity, which a finer clock
    rejected, is accepted. Python now accepts year 0000 and offsets that cross year 1 or 9999, as the other SDKs do.
  - **Unchanged:** the clock conventions, which differ from the validity helpers: Python reads a naive `datetime` as
    UTC, and Go reads the zero time as the current time. Also unchanged: the error messages, signatures, contexts,
    hybrid policy, trust, attenuation, revocation and the validity helpers. Rust already read times this way, and
    WASM exports no chain function.
  - **Shared vectors:** `tests/interop/v2/mandate_chain_time_vectors.json`, 22 signed chains (9 to accept, 13 to
    reject), run by the four SDK suites.
- **Acceptance change: mandate validity helpers** (source on `main`, not in a published version).
  `verifyMandateValidity` (TypeScript), `verify_mandate_validity` (Python), `VerifyMandateValidity` (Go) and
  `verify_mandate_validity` (Rust) now apply one contract. The mandate is an object with a non-empty `mandate_id`,
  and revocation is an exact match. `valid_from` and `valid_until` are RFC 3339 instants with `Z` or `±hh:mm`, read
  by each SDK's existing strict parser, compared in milliseconds and never as text. `valid_from` must not be after
  `valid_until`, and the verification time lies within the window, both limits included. The first failure is the
  `reason`, and a value of the wrong type gives a result, not an exception.
  - **What changes:** TypeScript and Go accepted a missing or malformed date. Python raised, and accepted a space
    separator. Rust compared the dates as text, so offsets and fractions could be ordered wrongly in either
    direction. The input contract changes too: Python requires the revoked IDs to be a `collections.abc.Set` (a
    `set`, a `frozenset` or a dict keys view), so a list or a string, tolerated before, is refused (`in` on a string
    matches substrings).
  - **Date format:** the subset the SDKs already parse (`tests/interop/v2/interop_vectors.json#rfc3339`), not all of
    RFC 3339: uppercase `T` and `Z`, a real calendar date, no second 60, and fraction digits beyond milliseconds
    dropped.
  - **Clock:** the verification time can be injected: TypeScript `now` (a `Date` or milliseconds), Python `now=` (an
    aware `datetime`; a naive one is refused), Go `VerifyMandateValidityAt` (`now` taken as given) and Rust
    `verify_mandate_validity_at` (milliseconds). The existing calls keep the current time.
  - **Shared vectors:** `tests/interop/v2/mandate_validity_vectors.json`, 94 cases. TypeScript, Python and Rust run
    all of them; Go runs 90 and skips by name the 4 whose mandate is neither a JSON object nor `null`, which its typed
    map cannot take.
  - **WASM:** it exposes the `DelegationMandate` type only, no helper.
  - **Scope:** the helpers check no signature, schema, scope or chain and authorize nothing. The chain verifier,
    admission, signatures, profiles, dependencies and versions are unchanged.
- **Acceptance change: V2-2 schema validation in every SDK verifier** (source on `main`, not in a published
  version). The V2 verifiers of the TypeScript, Python, Go, Rust and WASM SDKs (`verifySignedBundleV2` and its
  counterparts, the combined admission API, which verifies first, and the experimental candidate verifier; evaluating
  admission from an earlier result does not run it) validate the signed bundle envelope and the four
  payloads against `schemas/v2` after the policy and clock checks and before checking the manifest, payload hashes,
  keys and signatures. Every SDK interprets the same representation generated from the schemas (`tools/schema-ir/`),
  which CI regenerates and compares. Schema-invalid bundles they accepted before now return `verified: false`, among
  them unknown members in closed objects and `null` session times in the manifest. The errors are then
  `schema: <JSON pointer> <keyword>[ <member>]` diagnostics (at most 16 and a truncation marker) without
  cryptographic details, so some rejections change wording: CI judges the evidence catalog's SDK runs on the verdict
  (`--assessment verdict`), and the committed `error_contains` strings are unchanged. `date-time` keeps the
  ajv-formats 3.0.1 boundary of the reference verifier, which is not strict RFC 3339. No public API, schema,
  profile, dependency or version changes. In the experimental phase 4 matrix the 50 results of `S09` are now
  expected refusals. See [SECURITY_COVERAGE.md](docs/conformance/SECURITY_COVERAGE.md#schema-and-cryptographic-api-boundary).
- **TypeScript `VerificationCache` (source on `main`, not published; `@dcp-ai/sdk` 2.2.1 keeps the
  previous behaviour).** The cache key stays the bundle hash for existing calls, and an opt-in
  `context` chosen by the caller separates results under tagged internal keys that a legacy hash
  cannot collide with. `invalidateByAgent`, which removed nothing, now removes the entries stored
  with that agent in the new `agentIds` option and every entry stored without one. Replacing an
  entry no longer leaves its old kids in the index (with the default bound the index grew without
  limit) or evicts another entry; the kids of `result.details.signer_keys` are indexed too; `''` as
  a hash no longer disables `maxEntries`. **Acceptance changes:** invalid options (`NaN`,
  `Infinity`, negative or non-number TTLs, TTLs above `Number.MAX_SAFE_INTEGER`, a `maxEntries` that is not a safe integer from 1 to `Number.MAX_SAFE_INTEGER`) throw instead of disabling expiry or the bound; `set` copies the result and
  `get` returns a new copy on every hit; an entry expires at exactly its TTL, measured on the
  monotonic clock as well as the wall clock, so a clock step back no longer extends it; a TTL of 0
  is never stored; `set` validates its arguments (a hole in `signerKids` or `agentIds` counts as
  `undefined`) and changes nothing when it throws. A hit still does not verify the evidence or trust again and is not admission, and nothing is invalidated automatically. See
  [API_REFERENCE.md](docs/API_REFERENCE.md#verificationcache).
- **Acceptance change: Ed25519 signatures with S >= L are now rejected** by the TypeScript SDK
  (`Ed25519Provider.verify`, hence every V2 and composite signature, `@dcp-ai/express` and
  `@dcp-ai/openclaw`; and `verifyObject`, hence `verifySignedBundle` V1) and by the reference
  verifier (`tools/crypto.js`, hence `lib/verify.js` V1, `bin/dcp.js`, conformance and the
  transparency-log gossip). RFC 8032 §5.1.7 requires 0 <= S < L, and TweetNaCl does not check it,
  so it accepted S + k·L, another encoding of a valid signature (§8.4, malleability). Python, Go
  and Rust already rejected them. TweetNaCl is still the verifier: the range is checked only on
  input it accepts, so its errors for wrong types, sizes and base64 are unchanged, as are the
  decoding of keys and R and the acceptance of weak keys. Signers produce S < L, so no newly
  generated signature changes verdict; a stored signature with S >= L that an earlier version
  accepted no longer verifies. The repository inventory found such signatures only in the
  intentional negative review corpus; it does not cover external stored evidence. Evidence
  verified before this change is not re-signed automatically: keep it as historical, with its hash
  and the version that verified it, or sign it again.
- **The same acceptance change in `dcp-ai verify` (`@dcp-ai/cli`) and the playground**, which
  called TweetNaCl directly. `dcp-ai verify` checks S < L in its own V1 check of
  `signature.sig_b64`, and V2 bundles get it from `@dcp-ai/sdk`, whose verifier it now uses (see
  Changed). The historical `signature.classical.value` path had the check too when it was added;
  that path has since been removed and its format is rejected. The playground checks it in
  `verifyDetached`. The check is the SDK's, made only on input TweetNaCl accepts, so its errors
  are unchanged.
- The four V2 verifiers split on non-canonical encodings of a valid signature: with junk after
  the padding, extra padding, a newline inside, trailing bits set or no padding, TypeScript
  accepted every variant, Python and Go some, Rust none. Every `sig_b64` must now be canonical
  base64 (`spec/VERIFICATION.md` V2-5), so a signature has one encoding and every SDK decodes the
  same bytes; 13 new `must_reject` vectors cover it.
- V2 verifiers in all four SDKs accepted bundles that the signatures alone allowed but the
  protocol does not. Reported by an external review and confirmed by our own; the reference
  verifier `lib/verify.js` runs the fixed verifier through the workspace SDK until 2.2.0 is on npm
  (see Changed).
  - **Any agent could claim any principal.** The bundle signature verified with the passport keys
    as well as the RPR `binding_keys`, and the agent signs its own passport. Pairing a published,
    signed RPR with a new passport and keys gave a verified bundle without the principal's private
    key. The bundle signature now verifies only with the RPR `binding_keys`
    (`spec/VERIFICATION.md` V2-6), so the principal's signature over the manifest, which commits to
    `passport_hash`, is what binds the agent.
  - **Kids were not checked against their keys.** A key list could claim another party's kid for
    a key of its own. Every kid that verifies a signature must now be derived from its key, and the
    key must be canonical base64 so every SDK decodes the same bytes (V2-13).
  - **Signed but inconsistent bundles verified.** A revoked or decommissioned passport, an expired
    RPR, a policy decision for another intent, and audit entries for another intent, agent or
    principal, with another `intent_hash` or not recording the policy decision. The V1 checks are
    now V2-14: the passport is `active` or `declining`, the RPR has not expired, and every artifact
    names the same principal, agent and intent. An escalated or blocked action is still valid
    evidence.
  - **The session duration bound read an unsigned field.** `max_session_duration_seconds` was
    measured from `signature.created_at`, outside the signed manifest. The manifest has a new
    `session_issued_at`, which `signBundleV2` and `sign_bundle_v2` write with `session_expires_at`;
    the maximum is measured from it, and under a maximum a bundle without it is rejected (V2-4).
    It must not be more than 30 seconds ahead of the verifier's clock, and a maximum also rejects a
    bundle without `session_expires_at`. Timestamps compare at millisecond precision in every SDK.
    Bundles signed before this change verify as before under a policy without a maximum session
    duration.
  - **The unsigned signature block could contradict the signature.** `signature.signer.id` must now
    be the RPR's `human_id`, `signature.signer.kids` the kids of the composite signature,
    `manifest_hash` the hash of the manifest and `hash_alg` one of the two the schema allows.
    `signBundleV2` and `sign_bundle_v2` refuse a signer id other than the RPR's `human_id`; Go's
    `SignBundleV2` and Rust's `sign_bundle_v2` already take it from the RPR.
  - **PQ checkpoints were not verified.** A checkpoint with a changed Merkle root or PQ signature,
    or a missing one the manifest lists, verified. The bundle must now carry exactly the listed
    checkpoints, each over its audit entries and signed by the agent with both algorithms (V2-12).
  - The Go and Rust verifiers accepted an artifact or audit entry without `session_nonce`; every
    one must now carry the manifest's, as in TypeScript and Python.
  - New vectors in `tests/interop/v2/bundle_vectors.json`, each signed over one defect: 35
    `must_reject_bundles` cases, 4 `must_reject` mutations of the unsigned signature block and 8
    `must_accept_bundles` controls. A case may carry `verifier_policy_overrides`.
  - `lib/verify.js` pins a `dcp verify-bundle` key among the RPR `binding_keys`, and every entry
    under the signing kid must carry the pinned key, so the pin also holds with the published SDK
    2.1.1, which looks the signer up in the passport first.
- `@dcp-ai/express` (`dcpVerify`), `@dcp-ai/openclaw` (`dcp_verify_bundle`) and the Python FastAPI
  middleware (`dcp_ai.fastapi.DCPVerifyMiddleware`) accepted V2 signed bundles without verifying any
  signature: they checked only the bundle's structure and session nonces (the FastAPI middleware
  also set `composite_sig_valid` from the `binding` field), so an unsigned or forged bundle, or one
  whose intent was changed after signing, was reported as verified. All three now verify every V2
  bundle with the SDK verifier (`verifySignedBundleV2` from `@dcp-ai/sdk`, `verify_signed_bundle_v2`
  from `dcp_ai.v2`) and an Ed25519 / ML-DSA-65 / SLH-DSA-192f registry, under the configured
  policy over `DEFAULT_VERIFIER_POLICY` (`verifierPolicy`; `verifier_policy`, a new
  `DCPVerifyMiddleware` argument; the OpenClaw operator policy below). `requireHybrid` raises every
  risk tier below `hybrid_required` to it (an operator's `pq_only` stays `pq_only`), and a
  `default_mode` without `risk_overrides` applies to every tier. The verifier's errors and
  warnings are returned, and `composite_sig_valid` comes from it. Until `@dcp-ai/sdk` 2.2.0 is on
  npm, both TypeScript packages depend on the workspace SDK
  (`"@dcp-ai/sdk": "file:../../sdks/typescript"`), whose verifier has the fixes above; CI builds it
  before testing them, and all three pass every case of `tests/interop/v2/bundle_vectors.json`
  under its `verifier_policy_overrides`. Publishing them needs the dependency raised to `^2.2.0`
  first: `publish-integrations.yml` now refuses a package that depends on a local path.
- The same three verifiers sent every bundle not detected as V2 to the V1 verifier, whatever the
  verifier policy: a V1 bundle (one Ed25519 signature, no post-quantum one) got past
  `requireHybrid` or a `hybrid_required` policy, and a bundle of undetectable version was tried as
  V1. A V1 bundle is now accepted only where VERIFICATION.md V2-10 would accept a classical-only
  bundle: `allow_v1_bundles` is true, `requireHybrid` is off, and the stricter of the policy mode
  for the V1 passport's `risk_tier` and the mode of the security tier of the V1 intent and policy
  decision (V1 `risk_score`, 0 to 1, scaled by 1000; a missing one counts as `elevated`) is
  `classical_only` or `hybrid_preferred`. Under `DEFAULT_VERIFIER_POLICY` the V1 conformance bundle
  (a standard-tier `send_email`) passes and the same bundle with an `initiate_payment` intent is
  refused. A bundle of undetectable version is rejected.
- `@dcp-ai/openclaw`: `dcp_verify_bundle` took its verifier policy from the `verifier_policy` tool
  parameter, which the calling model controls, and returned the unverified bundle's `agent_id` and
  `human_id` with a failed result. The policy is now the operator's (`register(api,
  { verifierPolicy })` or the new `configureVerifier`, over `DEFAULT_VERIFIER_POLICY`); the
  parameter can only make it stricter (a stricter mode per tier, with `pq_only` and any other
  mode giving `hybrid_required` so the model cannot drop the classical signature the operator
  requires, `require_*` only turned on, `allow_v1_bundles` only turned off, any other field an
  error). The result echoes
  `verification_mode`, and names the agent, principal and session only when the bundle verified.
- `@dcp-ai/express`: the verdict cache was keyed by `signature.composite_sig` and shared by every
  middleware, so a different bundle carrying a cached signature, or a middleware with a stricter
  policy, reused a "verified" verdict; it also grew without bound and kept a verdict for the whole
  TTL after the session or a key had expired or the agent had been revoked. Each middleware now has
  its own cache keyed by the SHA-256 of the bundle's canonical form (`canonicalizeV2`; a bundle
  without one, such as one holding `1e999`, which `JSON.stringify` printed like `null`, is verified
  but not cached), holding at most `cacheMaxEntries` (new, default 1000) bundles, least recently
  used evicted first; an entry expires at the earliest of the TTL, the manifest's
  `session_expires_at`, the RPR's `expires_at` and the `expires_at` of every passport key and RPR
  binding key. A deeply nested bundle no longer gives a 500.
- `@dcp-ai/express`: `checkRevocation` asked only about the agent and its passport keys, and failed
  open silently. It now also asks about every RPR binding key and the bundle signature's classical
  and PQ kids, on every request including cache hits. A lookup that gives no answer (service
  unreachable, a non-2xx response, a body that is not JSON or has no `revoked`) still lets the
  request through by default; the new `revocationFailClosed: true` rejects it.
- `@dcp-ai/express`: an unknown option or `verifierPolicy` field (`defaultMode`) and a value of the
  wrong type (`allow_v1_bundles: "false"`) were ignored, leaving the default in force. They now
  throw when the middleware is created.
- `dcp_ai.fastapi`: an `X-DCP-Bundle` header holding an integer over Python's 4300-digit limit or
  nested too deeply, and a bundle too deep for the verifier, gave a 500; they now get a 403.
  `pq_checkpoints` that is not a list is rejected (it was read as no checkpoints).
  `verifier_policy={"risk_overrides": None}` now keeps the default tiers instead of applying
  `default_mode` to all of them, and an unknown risk tier raises. `dcp_version` is documented as
  not enforced.
- The three READMEs now say what "verified" means: the bundle is internally consistent and signed
  by the keys it lists itself, which does not prove who the principal is unless the verifier pins
  the principal's keys (none of the middlewares can yet), and `require_audience_binding` with a
  `verifier_id` limits replay to the intended verifier.
- Go and Rust verifiers accepted an audit entry (or PQ checkpoint) whose `session_nonce` differed
  from the manifest's, although the manifest committed to it (`spec/VERIFICATION.md` V2-4: every
  artifact and audit entry that carries a nonce shares the manifest's). Both now check the trail
  and the checkpoints as TypeScript and Python do, with the error `Session nonce mismatch in
  audit_entries[i]`. Shared vector `audit_entry_session_nonce_differs`.
- The Rust verifier did not check `manifest.canonicalization_profile` at all, and the Go verifier
  ignored a value that was not a string, so a bundle could claim a profile no verifier implements
  (`spec/CANONICALIZATION_PROFILE.md` § 4, V2-3). Both now reject any value other than
  `"dcp-jcs-v1"`, as TypeScript and Python do. Shared vectors `canonicalization_profile_unknown`
  and `canonicalization_profile_not_a_string`.

- **Rust publication stops on registry errors** (CI only; no package or version change).
  `tools/publish/crates-version-check.py` reads the explicit Cargo package name/version with a TOML parser and
  queries the official sparse index. It validates every entry before confirming presence or absence; yanked
  versions and versions differing only in build metadata count as already published. HTTP errors (including
  403, 404, 429 and 5xx), redirects, malformed or ambiguous entries and timeouts stop the job without enabling
  publication. The check has a 30-second transfer deadline, a supervisor allowing one additional second and a
  256 KiB response limit. It supports existing crates with explicit manifest identity; first publication of a
  new crate and workspace-inherited name/version are outside its scope. The Rust toolchain and `cargo publish`
  require an explicit `skip=false` result. Loopback tests and the existing npm regressions run in CI; no
  publication is performed by those tests or by merging this change.

- **npm publish workflows prepared for trusted publishing (OIDC)** (CI on `main`; no package or version change; not
  exercised yet). `publish.yml`, `publish-integrations.yml` and `publish-templates.yml` let npm authenticate with
  trusted publishing, which needs a trusted publisher configured on npmjs.com for each package with the workflow
  filename. Until that is done and verified, and whenever npm's exchange is refused, `NPM_TOKEN` is the fallback and
  the publish carries no provenance statement; no publish has gone through OIDC so far. The OIDC permission is held
  only by jobs that install nothing and run no package script: the packages that need an install or a build
  (`@dcp-ai/sdk`, `@dcp-ai/wasm`, `@dcp-ai/cli` and the `anthropic-mcp`, `google-a2a`, `express` and `openclaw`
  integrations) are packed in a read-only job, and a second job publishes the tarball after checking its SHA-256
  against the build job's and the name and version npm reads from it. The check for an already published version
  fails closed (`tools/publish/npm-version-check.mjs`): only a registry answer that the version exists, or that it
  does not, lets a job go on. `tools/publish/test_publish_workflows.py` checks the three workflow files in CI without
  publish permission. Merging publishes nothing: the workflows run only for a published GitHub Release or a manual
  dispatch. crates.io still publishes with a token.

### Added

- **DCP-04 handshake revision 2 (`dcp-a2a/r2`) in the four SDKs.** This is source on `main`, added after the
  releases of 31/12/2026 and not in them, with no version bump. DCP-04 §3 stays under revision and its notice applies. `dcp-jcs-v1` and the NIST KATs
  are unchanged. The proposal is not normative, and DCP-04 conformance cannot be claimed with this API.

  A new API runs the whole handshake of the
  [proposed revision](docs/proposals/a2a-handshake-r2/README.md), then the record layer, rekey and close. No caller
  supplies session keys or randomness. The entry points are:

  - TypeScript: `createR2Initiator` and `createR2Responder`;
  - Python (`dcp_ai.v2.a2a_r2`): `create_r2_initiator` and `create_r2_responder`;
  - Go: `NewA2AR2Initiator` and `NewA2AR2Responder`;
  - Rust (`dcp_ai::v2::a2a_r2`): `R2Initiator::new` and `R2Responder::new`.

  Each agent signs the transcript with the Ed25519 and ML-DSA-65 keys of its passport, under the new context
  `DCP-AI.v2.A2AHandshake`. That context is exported as `A2A_HANDSHAKE_CONTEXT` (TypeScript, Python),
  `CtxA2AHandshake` (Go) and `CTX_A2A_HANDSHAKE` (Rust). It is not one of the 19 contexts of `DCP_CONTEXTS`.

  A peer is accepted as the pair (`human_id`, `agent_id`) of a bundle that:

  - verifies in `hybrid_required`;
  - has its principal in the local trust set;
  - is within its session window;
  - has no `intended_verifier`, or names the local `agent_id`;
  - has a fresh revocation snapshot.

  The key exchange is X-Wing (ML-KEM-768 + X25519), with keys per direction. A session ends no later than the expiry
  of the peer's bundle and handshake keys.

  This implementation leaves out delegation (refused with `mandate_verification_failed`), resumption, HelloRetry,
  directory pinning, the JSON schemas of the messages and WASM. The r1 helpers are unchanged and do not interoperate
  with r2.

  The four SDKs replay `tests/interop/v2/a2a_r2_vectors.json`: every handshake message and record they produce
  matches it byte for byte. Python checks the ML-KEM half of X-Wing against recorded expanded keys. The file is
  written by `sdks/typescript/src/__tests__/generate-a2a-r2-vectors.ts`.

  The Rust SDK adds the RustCrypto crates `hkdf` 0.12.4, `hmac` 0.12.1, `aes-gcm` 0.10.3 and `aes` 0.8.4. It also
  lists `curve25519-dalek` 4.1.3 and `subtle` 2.6.1, which were already among its dependencies, as direct
  dependencies. See the [API reference](docs/API_REFERENCE.md#a2a-handshake-r2).

- **Enterprise integration rehearsal** (new [tools/enterprise-rehearsal/README.md](tools/enterprise-rehearsal/README.md);
  an optional kit outside the protocol, the SDKs and the adapters, with no SDK, adapter, profile, default or wire
  change, `dcp-jcs-v1` unchanged, and nothing published). It builds the TypeScript SDK, the Express adapter and the
  Python SDK from one commit, installs them into a new consumer, and runs an Express and a FastAPI application on
  loopback against expectations written before the run, under a supervisor that owns every process. Keys, tokens
  and tenants are synthetic and marked TEST ONLY, and the run deletes the secrets. The guide also states what the
  rehearsal does not show: Go, Rust or WASM end to end, production TLS, PKI or OIDC, KMS or HSM, exactly-once
  execution, or anything about the published packages.

- **Conformance through the public interfaces** (local source; no new rule, schema or profile, and `dcp-jcs-v1` is
  unchanged; the one new export is the WASM fix below).
  `tools/conformance/wrappers/wasm-browser.mjs` runs kit catalogs through the public `DcpWasm` class in Chrome:
  `/1`, `/2`, policy, structural, schema and `/5`, 590 cases. Separate direct sections add 103 cases: domain
  separation, security tier, hybrid sign-verify round trips and the P-ED-1 composite preimages. The runner has
  self-tests.
  - `sdks/rust/tests/wasm_ped1_vectors.rs` runs the P-ED-1 corpus at the provider level on wasm32 in Node.
  - Each of the four SDKs adds tests of the configuration errors of admission from bytes and of delegation activation.
  - CI runs all of these.
  - WASM still has no admission, mandate chain or activation API.

- **Delegated admission, admission from bytes and mandate acknowledgment (opt-in)** (local source of the
  TypeScript, Python, Go and Rust SDKs, not in a published version; no version bump). No default calls them, and
  existing functions, results, codes and vectors do not change. WASM, the CLI, the playground, the reference server,
  the adapters and the kit do not expose them.
  - `admitDelegatedBundleV2` and its counterparts admit a leaf bundle with its DCP-09 mandate chain and one bundle per
    delegating agent, at one `now`, under the operator's trust set, profile or policy and revocation snapshots of
    agents, keys and mandates (`spec/profiles/admission` § 10, `DELEGATION_*` codes,
    `tests/interop/v2/delegated_admission_vectors.json`).
  - `admitSignedBundleV2FromBytes` and its counterparts take the signed bundle as bytes, reject before any parser what
    the experimental scanner rejects and numbers that are not plain integers (`NUMBER_NOT_PORTABLE`), and require the
    SDK parser to reproduce the scanner's canonical bytes (`INGRESS_PARSER_MISMATCH`); § 11,
    `tests/interop/v2/v1_ingress_vectors.json`. `dcp-jcs-v1` does not change.
  - A new record, `schemas/v2/mandate_acknowledgment.schema.json` (`dcp09-mandate-ack-v1`), signed under the new
    context `DCP-AI.v2.MandateAcknowledgment`, with `createMandateAcknowledgment` and
    `evaluateDelegationActivationV2` and their counterparts (DCP-09 § 3.3.1, admission profile § 12, ordered `ACK_*`
    codes, `tests/interop/v2/mandate_acknowledgment_vectors.json`). The `DCP_CONTEXTS` maps of TypeScript and
    Python keep their 19 entries; the context is a separate constant. Activation authorizes no action and does not
    show that the agent understood the mandate.

- **Effective-policy catalog (contract `/5`, opt-in)** (kit and tests on `main`, not a package release;
  `tools/conformance/`). `external-effective-policy-catalog.json` judges 130 signed-bundle verifications on the
  verdict and on the verification mode and security tier that each implementation's verifier resolved in that same
  verification: 112 cases require both values; in 14 bundles that fail V2-2 and 4 earlier rejections they may be
  absent, and reported values must be known and consistent. `tests/interop/v2/effective_policy_vectors.json` adds 17
  cases signed with the committed TEST-ONLY keys: elevated and maximum positives under each requested mode,
  `risk_score` boundaries, `security_tier` floors and passport overrides that replace the default. The five wrappers
  answer `/5` from their SDK's own result fields; `/1` to `/4`, their catalogs, the SDKs and their APIs are unchanged.
  CI runs the self-tests and the catalog through the five wrappers.

- ML-DSA-65 verification vectors (`tests/nist-kat/ml-dsa-65/`), developed on 05/11/2026; tests, CI and documentation
  only, with no SDK code, API, manifest or lock changes. The existing ML-DSA-65 property tests are unchanged.
  - 204 cases with an empty context go through the real provider of the TypeScript, Python, Go and Rust SDKs, and
    through the Rust provider compiled to wasm32 (Node in CI, a browser locally): NIST ACVP sigVer tc39 (test group 3,
    ML-DSA-65, external interface, pure mode, commit `a7f283cd`) and 203 C2SP Wycheproof cases (commit `20b25694`,
    Apache-2.0, not a NIST source); 77 are valid and 127 invalid. Each file's SHA-256 is checked.
  - The providers verify with the empty FIPS 204 context, so the cases with a non-empty context (NIST tc31 to tc45
    except tc39; Wycheproof tc3 to tc5 and tc153 to tc156) are excluded and checked by ID. An error counts as a
    rejection only for the key and signature length cases, with the provider's exact error.
  - The WASM CI job runs the wasm32 target and fails unless its three tests pass. Passing these cases is not NIST
    validation of a library or module. [NIST KAT](tests/nist-kat/README.md#ml-dsa-65-verification-vectors).
- Bounded workload scaling (`tools/conformance-perf-scale.js`, report contract `dcp-ai-perf-scale/1`), developed on
  05/11/2026; no SDK, manifest or lock changes, and `dcp-ai-perf/1` with its children is unchanged.
  - It covers four dimensions with three sizes each (string bytes, nesting, audit entries, mandate chain length). Each
    size has a re-signed valid control, a stale control and a schema control, with the category of each negative checked
    in its first errors. Bundles run in five SDKs, mandate chains in four, through separate `dcp-ai-perf-mandate/1`
    children.
  - The corpus is generated once with TEST-ONLY keys, measured from its exact bytes, and checked before any child with
    Ajv and the SDK-free integrity and signature checks.
  - Memory is the kernel high-water RSS of a fresh child per observation (`tools/conformance/perf/rusage.py`); the heap
    is not measured.
  - A supervisor stops the run and every process it started at the deadline, and reports an incomplete cleanup as such.
  - CI runs its self-tests and a smallest-size smoke run; they check verdicts, counts, units and cleanup, and set no speed or memory threshold.
    [Conformance kit](tools/conformance/README.md#bounded-workload-scaling).
- Differential testing (`tools/difffuzz`), developed on 05/11/2026; no SDK, manifest or lock changes.
  - `run-mandates.mjs` sends the same re-signed DCP-09 mandate chain to the TypeScript, Python, Go and Rust chain
    verifiers through contract `/4` (format `dcp-mandatefuzz/1`). Every run covers 73 variants in 11 families at every
    depth they apply to (167 cases), then bounded random mutants. It keeps positive and stale-signature controls in
    every batch, writes expectations only where DCP-09 §3.5.2, the canonicalization profile or RFC 8259 decides, and
    stops at the first finding for review. Its minimization re-signs each candidate, and its replay is typed and bound
    by hashes.
  - `--transport-probe` records, per wrapper, what contract `/4` does with a `NaN` token, a byte order mark and
    `1e400`: an observation. A wrapper's refusal is never counted as an SDK rejection, and the rejection the
    TypeScript and Python SDKs return for `1e400` credits no semantic rule.
  - The bundle fuzzer takes `--sdks five` to add the Rust SDK compiled to WASM (Node-hosted) as a fifth verifier.
    Reports and new findings record their SDK set; older findings replay with exactly four.
  - The differential CI job runs both harnesses.

- External conformance kit: an opt-in delegation catalog, `--catalog delegation` (contract
  `dcp-ai-conformance-external/4`, `tools/conformance/external-delegation-catalog.json`, 97 cases from
  `mandate_chain_vectors.json`, `mandate_chain_time_vectors.json` and `mandate_domain_vectors.json`, pinned by
  SHA-256). Its one operation, `verify_mandate_chain`, sends the chain and the keys as the exact bytes of the
  fixtures, with the revoked ids and the verification time. Only the verdict is judged: `valid`, and the effective
  tier of an accepted chain (DCP-09 §3.5.2 rule 6); error texts and depth are reported as diagnostics. 87 cases are
  normative. 10 `chain_time` cases rest on conventions DCP-09 does not state (millisecond precision, signer key
  validity) and are informative: reported apart, never a pass or a fail, though a failed answer to one is an error.
  Each rejection names its rule and counts only if its control passed; the runner checks on the bytes how the two
  relate. The TypeScript, Python, Go and Rust wrappers answer through their SDK at the request's time; WASM exports
  no chain function and refuses `/4`. CI runs the judge's self-tests (17), the wrapper tests (19, the four wrappers
  required) and the 97 cases through each of the four wrappers. `/1`, `/2` and `/3` are unchanged.
- A performance baseline tool for the external conformance kit, `tools/conformance-perf.js` (contract
  `dcp-ai-perf/1`): the normative V2 verifier of the five SDKs of this checkout on six committed workloads (a
  hybrid bundle, an invalid Ed25519 and an invalid ML-DSA-65 signature, and three secondary SHA3-256 cases), with
  the same input bytes, policy and verification instant. One in-process child per SDK through its public entry
  point, warmed and timed round-robin, every call checked; every sample is kept, with nearest-rank statistics. It
  builds what it measures and records sources, manifests and locks, artifact hashes and tool versions per SDK
  (`--no-build` refuses any difference or gap). No speed threshold, ranking or attributed percentage; results stay
  local. CI runs its self-tests and a five-SDK smoke run in the native job.
- `RawAuditEventV2` in the Rust (`dcp_ai::v2::types`) and Go (`v2`) SDKs: one received V2 audit entry kept as it
  was decoded, every member at every depth with its presence and `null`-ness, unknown members included, so wherever
  the dcp-jcs-v1 canonicalizer accepts it its canonical bytes, `prev_hash` and Merkle leaf stay those of the input.
  Rust holds the decoded `serde_json::Value` (`RawAuditEventError` for anything but an object); Go holds the
  literal bytes, copied in and out, and refuses anything but exactly one JSON object. Neither repairs nor re-signs:
  invalid evidence stays invalid, for the same reason. The existing `AuditEventV2` and `AuditEvidenceV2` are
  unchanged and now documented as lossy for forwarding (an explicit `null`, an unknown member, an absent
  `pq_checkpoint_ref` that becomes `null`). New shared vectors,
  `tests/interop/v2/audit_entry_roundtrip_vectors.json`, give 14 entries with their hand-written dcp-jcs-v1 text,
  which the TypeScript, Python, Go and Rust canonicalizers reproduce, and a signed bundle whose mutations the new
  type keeps rejected with the same errors. The Go bundle builder, the V1 types and the Python `AuditEventV2` model
  are unchanged.
- `--assessment verdict` for the evidence catalog (contract `/2`) of the external conformance kit: the 146
  rejections that carry an `error_contains` are judged on `verified: false` alone, with every other rule, control
  and exit code unchanged, so an implementation with correct verdicts and messages of its own can show it. The
  wording is reported as a diagnostic: `matched`, `differs`, `no_message`, or `not_evaluated` with its reason. Each
  of those cases names its step of `spec/VERIFICATION.md`, and before the run the runner checks those anchors and
  that every control is a plain positive. The report declares `dcp-ai-conformance-assessment/1`, apart from the
  `/2` wire contract, and keeps the catalog's prose in `catalog_claim` and `catalog_limits`. Without the option, or
  with `--assessment legacy`, judgement and report are unchanged, and the `/1` and `/3` catalogs refuse it. The
  catalog, the fixtures and the wrappers are unchanged; CI runs the assessment through the five wrappers, all
  required.
- External conformance kit: an opt-in admission catalog, `--catalog admission` (contract
  `dcp-ai-conformance-external/3`, `tools/conformance/external-admission-catalog.json`, 140 cases:
  the 65 outcome vectors of `admission_vectors.json`, 71 configuration cases and 4 cases composed
  from the vectors' inputs). The TypeScript, Python, Go and Rust wrappers answer through their SDK's
  combined admission function and loaders, at the request's `now`. The judge checks the field types,
  the rules of spec/profiles/admission (`action_authorized` is `false`; `admitted` exactly when no
  code was added), the exact fields, the order of the raw codes by phase and their repetition; a
  negative counts only if its controls passed. The answer is a projection: the embedded verification
  is not judged. The WASM build has no admission API and is not emulated. CI runs the judge's
  self-tests (60), the wrapper tests (26, the four wrappers required) and the 140 cases through each
  of the four wrappers. The fake of the evidence self-tests now reaches the TypeScript wrapper
  through an asynchronous spawn, with a deadline and its exit checked: a synchronous spawn with the
  9 MB request was observed waiting until the deadline. `/1` and `/2` are unchanged.
- **Canonicalization candidate: gate 7 measured on the `dcp-jcs-v1` side.** The new public fixture
  `tests/interop/candidate/gate7-v1-negatives.json` injects a defect of each of the 8 unit classes, at 18 byte
  positions, into two frozen `dcp-jcs-v1` bases: 38 cases, the 2 bases included as controls. It records a reasoned
  expectation for 10 configurations of five implementations: the TypeScript, Python, Go and Rust SDKs, and the WASM
  package hosted in Node. New tests in each run the 380 comparisons: the experimental verifier must give the result
  of today's route of the same implementation on the same bytes, clock and policy, and both must match the
  expectation. Three envelope cases (30 checks) stay a separate boundary, with no equivalence claimed. A strict
  standard-library checker and its negative controls run in the conformance CI job. The ledger marks gate 7 met, on
  samples. Tests and documentation only: no SDK API, profile, default or `dcp-jcs-v1` change; the candidate stays
  experimental and opt-in, and nothing is published. See
  [docs/proposals/canonicalization-candidate/README.md](docs/proposals/canonicalization-candidate/README.md#185-gate-7-on-the-dcp-jcs-v1-side-testsinteropcandidategate7-v1-negativesjson).
- **Evidence catalog for the external conformance runner: Merkle and signature verification.**
  `--catalog evidence` runs an opt-in catalog (`tools/conformance/external-evidence-catalog.json`,
  contract `dcp-ai-conformance-external/2`, 241 cases) on committed public fixtures: exact dual Merkle
  roots for 1, 2, 3 and 5 leaves, composite and classical-only signature verification with the
  committed attacks and deterministic alterations, normative V2 signed-bundle verification of
  `bundle_vectors.json` under `default_verifier_policy` with each case's committed overrides, and the
  secondary SHA3-256 vectors, all at a pinned `verification_time`. A negative case counts only if its
  control passed; `verified: true` with errors, `error` and `unsupported` are never a pass. The five
  wrappers accept both contracts; the default catalog, contract `/1` and its 38 cases are unchanged.
  CI runs the 241 cases and the self-tests through all five wrappers. A pass is not admission, trust
  or authorization. Apart from the `wasm_dual_merkle_root` fix under Fixed, no SDK changes; no package
  is published. See
  [tools/conformance/README.md](tools/conformance/README.md#evidence-catalog-merkle-and-signature-verification).
- **Go, Rust and WASM wrappers for the external conformance runner.**
  `tools/conformance/wrappers/build.mjs` builds wrappers for the Go SDK, the Rust SDK and the WASM
  build of the Rust SDK from this checkout (`-mod=readonly`, `--locked`; no SDK manifest or lockfile
  changes), and each runs the same 38 cases through the real API, with one call to the canonicalizer
  and only its documented rejection classified as such. The WASM wrapper runs the real `.wasm`
  hosted in Node, not in a browser, and treats the export's in-band `{"error": …}` collision
  conservatively. CI builds the three and runs them as required jobs. No package is published. See
  [tools/conformance/README.md](tools/conformance/README.md#go-rust-and-wasm-wrappers).
- **External conformance runner (`tools/conformance-external.js`).** It runs a separate, versioned
  catalog (`tools/conformance/external-catalog.json`, contract `dcp-ai-conformance-external/1`)
  against any implementation given as argv, through one JSON request on stdin and one JSON response
  on stdout: 30 `dcp-jcs-v1` canonicalization cases (including the 19 committed `edge_cases`, 3 of
  which must be rejected) and 8 SHA-256 / SHA3-256 digests, all with committed expectations.
  Wrappers for `@dcp-ai/sdk` and the Python `dcp_ai` are included, and CI runs both. The existing
  conformance command, catalog and report are unchanged. A pass shows these 38 cases passed, nothing more. See
  [tools/conformance/README.md](tools/conformance/README.md#external-implementations).
- `cancel_on_disconnect` in FastAPI works in any order of middlewares. The ASGI response of a client
  that left now ends with an empty `499` ("client closed request": not registered, not a DCP
  status), with `Content-Length: 0` and `Cache-Control: no-store`, instead of no message at all.
  - These are two ASGI messages from DCP's response, sent only after `http.disconnect` was received,
    never for a client that stays. A `BaseHTTPMiddleware` outside DCP needs `http.response.start`,
    and before this it failed with "No response returned."; it now completes normally and records a
    499.
  - What reaches the network is up to the server: uvicorn (measured, 0.54 with h11) writes and logs
    nothing for a connection that is gone; under ASGI another server may raise an `OSError` subclass.
  - The admission's `request.state.dcp_agent` is now published only once the client is known to be
    still there, so a client that left leaves no admitted context. A value set by the operator's own
    code is left alone.
  - A client that leaves in the middle of its body gets the same ending (instead of nothing).
  - Genuine errors of any layer still propagate. Nothing else changes: options, defaults, the body
    budget, the supervisor and `DenyListWorkers`.
- Client disconnect, opt-in: `cancelOnDisconnect` in `@dcp-ai/express`,
  `cancel_on_disconnect=True` in `dcp_ai.fastapi.DCPVerifyMiddleware`.
  - **What it does.** When the client really leaves during admission, the supervised source
    invocation of that request, and only that one, is cancelled. Its slot stays taken until the
    source really settles. Nothing more is done or sent for the request: no handler, `next`,
    cache write, `onFailure` or response.
  - **Express.** Leaving means the response closing before it was sent, or the request closing with
    its body incomplete; a healthy request's own `close` is not it.
    - It needs every source function supervised, no `checkRevocation`, and a supervisor that supports
      cancellation: the new `runWithSignal` capability of this version's supervisors (ESM and CJS,
      both packages).
    - `run`, its four arguments and `version: 1` are unchanged, and a supervisor from an older
      package keeps working without the option.
    - The decision of a supervised invocation is now taken once, before its signal is aborted: an
      abort listener that re-enters `close()` changes nothing.
    - New `cancelled` result, counter (`stats().cancelled`, optional in the type) and telemetry
      reason.
  - **FastAPI.** It needs `max_body_bytes`, every source callable supervised and a synchronous
    `tenant` callable.
    - The middleware watches one pending `receive()` during admission and hands it over to the next
      reader: nothing is read twice or lost, and the `http.disconnect` sent after a complete
      response is not taken as the client leaving.
    - With the option, a client that leaves in the middle of its body gets nothing instead of the
      400.
    - In its first form the middleware had to wrap the application's other `BaseHTTPMiddleware`
      layers; that requirement is gone (see the entry above).
    - `SourceSupervisor` and `DenyListWorkers` are unchanged. OpenClaw has no such option.
  - Without the option nothing changes.
- `dcp_ai.v2.DenyListWorkers` and `deny_list_revocation_source(..., workers=...)`, opt-in: a budget
  of real download threads for the Python deny-list helper (`max_workers` from 1 to 64,
  `max_workers_per_tenant` optional, per object). Each download runs in a non-daemon thread of its
  own, started after its slot is reserved and freeing it only when the download has really ended,
  also after a timeout, a cancelled call, C3's supervisor deadline or a closed event loop; a call
  that finds no free slot gets `REVOCATION_UNAVAILABLE` at once, with no queue and no connection.
  The download, the body checks, the parsing and the errors are those without the option; a result
  that arrives or is used after `timeout` is `REVOCATION_UNAVAILABLE`. `close()` refuses new
  downloads without waiting for or stopping running ones; `stats()` has no URL, tenant or header. In
  a forked process it refuses without touching the parent's lock. Process exit waits for a download
  still running, as it does with `asyncio.to_thread`; nothing stops DNS, TLS or urllib. Without
  `workers` nothing changes. The documentation of `timeout` is corrected: it bounds each socket
  operation and the reading of the body, not DNS resolution or a status line that trickles in.
- Revocation under the source supervisor (C3), opt-in, in `@dcp-ai/express`, `@dcp-ai/openclaw`
  and `dcp_ai.fastapi.DCPVerifyMiddleware`: `supervise: { revocation: true }` /
  `supervise={"revocation": True}`, refused until now, runs the strict-v1 revocation source under
  the supervisor with `revocationTimeoutMs` / `revocation_timeout` as its deadline, then limited
  to the timer range (an integer from 1 to 2147483647 ms; up to 2147483.647 s). `supervise` takes
  the trust deadline, `revocation` or both, so revocation can be supervised with a static trust
  set; trust and revocation calls share the supervisor's capacity, and a slot is freed only when
  its source really settles. The responses do not change: a timeout, no free slot or a closed
  supervisor give the `REVOCATION_UNAVAILABLE` a failing source gives (403 in Express and
  FastAPI), and a `REVOCATION_INVALID` error counts only before the deadline. TypeScript sources
  get `(subjects, { tenant, signal })`, `denyListRevocationSource` also aborts its fetch on that
  signal, and telemetry reports `source: 'revocation'`; OpenClaw's `configureVerifier` refuses to
  replace a supervisor with calls in flight whichever source it supervises. FastAPI needs an async
  `revocation_source`. Behaviour change with the option only: a FastAPI source that suppresses its
  cancellation gives `REVOCATION_UNAVAILABLE` at the deadline instead of its late snapshot. Not
  bounded: work a source starts on its own, such as `deny_list_revocation_source`'s
  `asyncio.to_thread` worker, whose I/O is not cancelled. Without the option nothing changes.
- `dcp_ai.fastapi.DCPVerifyMiddleware`: a deadline and a capacity for an async `trusted_principals`,
  opt-in. `SourceSupervisor(max_in_flight=..., max_in_flight_per_tenant=None)`, exported from
  `dcp_ai.fastapi` only, and `source_supervisor` with `supervise={"trust_timeout": seconds}` (both
  together). The source runs as a Task the supervisor owns. A trust set that arrives after the
  deadline (`loop.time()`, checked on arrival and on use), a call with no free slot (no queue), a
  closed supervisor or one bound to another event loop gives the same 503 as a failing source. A
  slot is freed only when the Task really finishes. `close(drain_timeout)` and `stats()` are
  provided. A static or synchronous `trusted_principals` with these options raises
  `AdmissionConfigError`; so did `{"revocation": True}` in this first step, now accepted (see the
  revocation entry above). One supervisor per event loop; it does not
  stop a source that ignores cancellation or isolate CPU. Without these options nothing changes.
- `@dcp-ai/express` and `@dcp-ai/openclaw`: a deadline and a capacity for a `trustedPrincipals`
  function, opt-in. `createSourceSupervisor({ maxInFlight, maxInFlightPerTenant?, onSourceEvent? })`
  makes a supervisor, and `sourceSupervisor` with `supervise: { trustTimeoutMs }` applies it (both
  together, with `trustedPrincipals` as a function). The function then gets `{ tenant, signal }`.
  A trust set that arrives after the deadline, measured on a monotonic clock when it arrives, is
  not used, and neither is a call that finds no free slot (no queue) or a closed supervisor: the
  result is the same as for a failing source (`TRUST_SOURCE_FAILED`, 503 in Express). A slot is
  freed only when the function really settles. The capacity is per supervisor object, shareable
  between both packages and their ESM and CJS builds. `close({ drainMs })` and `stats()` are
  provided; counters stop at `Number.MAX_SAFE_INTEGER`. OpenClaw's `configureVerifier` refuses to
  replace or remove a supervisor while a call that started under it is in progress (also before it
  calls its source) or its source still runs, even after `close()`. It does not stop a source's
  work or isolate CPU. Without these options nothing changes. In this first step
  `supervise.revocation: true` was refused and revocation kept `revocationTimeoutMs`; it is now
  accepted (see the revocation entry above).
- `dcp_ai.fastapi.DCPVerifyMiddleware(max_body_bytes=...)`: an opt-in budget, in bytes, on the
  request body (default `None`, no budget, as before; a positive integer, else
  `AdmissionConfigError` `CONFIG_INVALID_VALUE`). The middleware then reads the body first, also
  with the bundle in the header or `require_bundle=False`: a `Content-Length` over the budget, or
  received bytes over it (no `Content-Length`, chunked, or a wrong one), get `413` without
  receiving the rest, parsing, resolving trust, verifying or reaching the route; an invalid or
  repeated `Content-Length` or a disconnect while sending gets `400`. A body within the budget is
  handled as before and still reaches the route. It bounds the bytes received, not
  decompression, JSON depth or time, and it is a deployment limit, not part of the protocol.
  The option needs Starlette 0.28.0 or later, which passes a body read in the middleware on to
  the route; with an older or unidentified Starlette it raises `AdmissionConfigError`
  `CONFIG_INVALID_VALUE` when the middleware is built. The package's minimum versions are
  unchanged, and without the option nothing is checked.
- Admission: trusted principals and the `strict-v1` profile (`spec/profiles/admission`,
  `docs/ADMISSION.md`). A verified bundle proves integrity and signature by the keys it lists; an
  operator trust set (`schemas/v2/principal_trust_set.schema.json`) now lets a verifier admit a
  bundle only when the keys that verified its principal signatures (RPR and manifest, classical
  and PQ) are trusted, active keys of that `human_id`. `strict-v1`
  (`schemas/v2/admission_profile.schema.json`) adds operator-fixed requirements: V2 only, hybrid
  signatures for every tier, session binding, a signed `intended_verifier` equal to the
  operator's `verifier_id`, a signed session of at most 300 s, and a revocation snapshot
  (`schemas/v2/revocation_snapshot.schema.json`) at most 300 s old covering the agent and every
  verified signer key. Its configuration can only tighten it; a weakening value is a
  `CONFIG_PROFILE_CONTRADICTION`. Results keep `verified` and add `principal_trust`,
  `profile_compliance`, `admitted`, `recorded_decision`, `trust_set_version`, coded `errors`, and
  `action_authorized`, always `false`: admission does not authorize an action.
  - SDKs: TypeScript (`admitSignedBundleV2`, `evaluateAdmissionV2`, `createPrincipalTrustStore`,
    `resolveStrictV1Profile`, `revocationSubjects`, `revocationSnapshotFromDenyList`), with the same
    functions in Python, Go and Rust. The four verifiers take an optional clock and report the
    key each signature component was verified with (`signer_keys`). In Rust, `V2VerificationResult`
    keeps its ten fields and `verify_signed_bundle_v2` / `verify_signed_bundle_v2_with_policy`
    their types, so code built against them still compiles: the keys come from the new
    `verify_signed_bundle_v2_at`, which returns `V2VerificationDetails` (`#[non_exhaustive]`; the
    result as `result`, and `signer_keys`, from the same verification). Admission takes and returns
    it; its JSON is the result's fields followed by `signer_keys`.
  - Integrations: `@dcp-ai/express` `dcpVerify`, `dcp_ai.fastapi` `DCPVerifyMiddleware` and
    `@dcp-ai/openclaw` `configureVerifier` take `trustedPrincipals`, `profile`,
    `revocationSource` and, in the middlewares, an operator `tenant` function. A request reaches
    the route only when admitted. A trust function that throws or returns no valid trust set
    (`undefined`, `null`, an invalid set) refuses the request: `503` in the middlewares,
    `admitted: false` in OpenClaw. The Express cache keeps only the cryptographic verification,
    keyed by the bundle, the policy and the tenant; trust, the profile and revocation are
    evaluated on every request. `denyListRevocationSource` reads a complete deny list; a source
    that fails or times out refuses the request.
  - Reference verifier, server and CLI: `admitSignedBundle` in `lib/verify.js`, `POST /v2/admit`
    configured by `DCP_TRUSTED_PRINCIPALS_FILE`, `DCP_ADMISSION_PROFILE_FILE` and
    `DCP_REVOCATION_LIST_URL`, and `dcp admit-bundle`.
  - `tests/interop/v2/admission_vectors.json`: 65 cases with hand-written expected outcomes and the
    rule each checks, and 49 configuration cases, run by the four SDKs and by `npm run
    conformance`.
- Rust SDK: native V2 bundle building and signing, `dcp_ai::v2::bundle`. `build_bundle_v2(&rpr,
  &passport, &intent, &policy, &audit_entries, session_nonce)` checks each `payload_hash` and the
  `session_nonce` of every artifact and audit entry, and writes the manifest with both audit
  Merkle roots (an empty trail gets roots of 64 zeros, as in Go); `sign_bundle_v2(bundle,
  &classical, &pq)` composite-signs the manifest, with `signer.id` the RPR's `human_id`, as the
  Go `SignBundleV2` does. Like Go's, the builder does not take PQ checkpoints yet. The interop
  matrix's Rust agent uses them instead of assembling the bundle by hand.
- `tools/interop-matrix`: live interoperability between the four SDKs. One agent process per SDK
  (TypeScript, Python, Go, Rust) creates its identity, declares intents, acts and signs its
  citizenship bundles (DCP-01 to DCP-03); every other agent, and the reference verifier
  `lib/verify.js`, verifies them under the default policy and `hybrid_required`, untouched and
  after seven tamperings in transit (changed intent, reordered or dropped audit entries, spliced
  session, swapped bundle signature or passport, stripped PQ signature). The agents share only the
  messages the orchestrator relays. `.github/workflows/interop-matrix.yml` runs it on every pull
  request and nightly.
- `@dcp-ai/google-a2a` 2.1.0: the signed DCP Agent Passport travels inside the A2A Agent Card.
  `passportToAgentCard(signedPassport, url)` (or `attachPassportToAgentCard(card, signedPassport)`)
  puts the `SignedPayload<AgentPassportV2>` in the card's `capabilities.extensions` under
  `https://dcp-ai.org/a2a/extensions/passport/v2`, A2A's own extension mechanism;
  `verifyAgentCardPassport(card)` verifies it offline (payload hash, `pq_over_classical`
  composite signature under the AgentPassport context with the active, unexpired keys the
  passport lists, `status: active`, and `metadata.dcp_agent_id` naming the same agent), failing
  closed on anything malformed; `agentCardToPassport` returns that passport instead of a
  skeleton when the card carries one. The package is now TypeScript (`dist/` build, vitest suite
  in CI).
- `@dcp-ai/anthropic-mcp` 2.1.0: signed receipts for MCP tool calls. `withDcpReceipt(name, handler,
  { identity })` wraps any MCP tool handler: the call is classified into an Intent (DCP-02) and
  composite-signed before the tool runs, the policy decides (approve runs the tool; escalate and
  block return an `isError` result without running it; a throwing handler yields `outcome:
  "failed"`), and one audit entry (DCP-03) records the SHA-256 of the arguments and of the result.
  The receipt in `_meta.dcp_receipt` is an ordinary DCP v2.0 signed bundle, so any DCP verifier
  checks it offline; `verifyDcpReceipt` also recomputes the evidence hash from the arguments and
  result the caller saw and checks the tool name. `createReceiptIdentity` issues a session identity
  (Ed25519 + ML-DSA-65 keys, signed RPR and passport) for tests and first runs. The package is now
  TypeScript (`dist/` build, vitest suite in CI) and `dcp_verify_bundle` runs the real
  `verifySignedBundleV2` instead of a structural check; its unused `security_tier` input is gone.
- `tests/interop/v2/bundle_vectors.json`: 28 more rejection cases (5 `must_reject` mutations, 23 `must_reject_bundles`), one per vulnerability of
  the v2.10 round, that all four SDK verifiers (Python included) run under every verification
  mode: artifacts without any `composite_sig` (V2-8); `dcp_bundle_version` `1.0` and `3.0`
  (V2-1); a key expired with a non-UTC offset, malformed key `expires_at` values (impossible date,
  date only, no offset) on the passport and an impossible date on the RPR (V2-13); classical-only bundles whose intent
  or policy decision implies `elevated` while the intent declares `security_tier: "routine"` or
  `estimated_impact: "high"` (V2-10); prototype keys (`constructor`, `__proto__`, `toString`,
  `hasOwnProperty`) in the passport `risk_tier` and `constructor` in `action_type`,
  `estimated_impact` and `security_tier` (V2-9); an unknown or non-string
  `canonicalization_profile` (V2-3); an intent, an audit entry or the manifest with another
  `session_nonce` (V2-4); a manifest hash, audit root or chain hash that does not match (V2-3).
- `tools/difffuzz`: a differential fuzzer that runs the same mutated V2 signed bundle through the
  TypeScript, Python, Go and Rust verifiers (one shim per SDK, built from this checkout) and fails
  on any disagreement, crash or timeout, saving each finding under `tools/difffuzz/findings/`.
  Seeds are the V2 signed bundles in `tests/interop/v2/`; mutators cover deleted and null fields,
  type swaps, sibling swaps, base64 character flips, prototype keys, unknown keys, duplicated
  artifacts, number and RFC 3339 variants, oversized strings, deep nesting and key reordering
  (which must never change a verdict).
- `.github/workflows/difffuzz.yml` runs the fuzzer on every pull request (300 iterations), on
  `workflow_dispatch` and nightly (3000 iterations).
- Verifiable delegation chains (DCP-09 §3.5) in all four SDKs. `schemas/v2/delegation_mandate.schema.json`
  gains the optional fields `parent_mandate_id`, `delegation_depth`, `sub_delegation`
  (`{ permitted, max_depth }`), `minimum_security_tier` and `delegator_composite_sig`; a root mandate
  keeps `human_composite_sig` and is unchanged byte for byte, a sub-mandate carries
  `delegator_composite_sig` instead, signed by the delegating agent under the new domain-separation
  context `DCP-AI.v2.SubMandate` (`domain-separation.{ts,py,go,rs}`, `interop_vectors.json`).
  `verifyMandateChain` / `verify_mandate_chain` / `VerifyMandateChain` verifies an ordered chain
  offline back to the human: root signature against the human's keys, each hop's signature against the
  parent agent's keys, parent link and depth, `sub_delegation.permitted` and the smallest `max_depth`
  of the ancestors, the same `human_id`, nested validity windows compared as RFC 3339 instants,
  attenuation (`actions_permitted` and `data_classes` subsets, `limits` never looser, a child cannot add
  `data_classes` its parent has none of, and numeric `limits` only as integers within ±(2^53 − 1): beyond
  them a verifier that reads JSON numbers as doubles and one that keeps every digit disagree on what a
  mandate says, so such a limit is `not comparable` at any depth), a `minimum_security_tier` that never drops below the
  parent's, and revocation, where a revoked ancestor invalidates every descendant. The result carries
  the chain's effective tier (the greatest `minimum_security_tier` along it). Anything unknown,
  missing for the depth or not comparable fails closed. Signing keys must be `active` and unexpired
  at the verification time, and a mandate signature must be `pq_over_classical`.
- Sub-mandate builders next to the root builder: `createSubMandate` / `create_sub_mandate` /
  `CreateSubMandate`, and `sub_delegation` / `minimum_security_tier` on the root builder
  (`create_delegation_mandate_with_options` and `MandateChainOptions` in Rust).
- `computeSecurityTier` / `compute_security_tier` / `SecurityTierInput.MandateChainTier` /
  `compute_security_tier_with_floor`, and the root `lib/security-tier.js` copy (`computeSecurityTier(intent,
  policyDecision, mandateChainTier)`), take the effective tier of a verified chain as an optional input
  that can only raise the tier (spec §14.2); in Go an empty `MandateChainTier` means no chain, any other
  name that is not a tier counts as `elevated`. The bundle verifiers do not read it yet: a bundle has no
  field that carries its mandate chain.
- `tests/interop/v2/mandate_chain_vectors.json` (generated by
  `sdks/typescript/src/__tests__/generate-mandate-chain-vectors.ts`): chains of depth 1 and 2 every
  SDK must accept with their depth and effective tier, chains every SDK must reject (widened actions,
  added data classes, loosened limits, a limit of 2^53 or of 2^53 + 1 written as the wire integer a
  double cannot hold, validity outside the parent's, depth beyond `max_depth`,
  missing or wrong `parent_mandate_id`, lowered tier, revoked root or intermediate, a sub-mandate
  signed by the wrong agent, both signatures present, wrong `delegation_depth`, and more) and the
  tier-floor cases. All four SDK suites run it.
- Experimental, opt-in APIs for the canonicalization candidate `dcp-jcs-v2`
  (`docs/proposals/canonicalization-candidate`, §15–§18). The candidate is not normative and not
  active: `dcp-jcs-v1` stays the only normative and default canonicalization profile, and no default, builder, signer or
  verifier changes. Only callers who opt in reach these APIs, in TypeScript, Python, Go, Rust and
  WASM.
  - **Ingress:** checks the original bytes of one unit (UTF-8, BOM, duplicates, exact integers in
    ±(2^53−1), depth 64) and gives its canonical bytes or a class and offset.
  - **Router:** extracts the unit from its transport, reads the profile and decides: reject,
    delegate to `dcp-jcs-v1` through a named historical decoder, or select the candidate.
  - **Verifier:** verifies from the original bytes with at most one verifier: today's for
    `dcp-jcs-v1`, and today's accepting exactly `dcp-jcs-v2` for the candidate. A verified bundle
    grants no trust or admission.
  - **Producers:** sign artifacts (`experimentalCandidateSignPayload` and its equivalents) and
    bundles whose manifest names `dcp-jcs-v2` (`experimentalCandidateSignBundle`), from original
    bytes or strictly checked host values. A rejection for the domain or form of the inputs is raised
    before any signer is called; a key, registry or provider error can still come after a signature was
    made.
  - **Tests:** a cross matrix of five producers × five consumers
    (`tests/interop/candidate/phase4`, 975 results with an all-or-nothing verdict) and its cost
    measurement, run by the new `canonicalization-candidate-matrix` workflow, which publishes
    nothing. Vectors are in `tests/interop/candidate/`.

### Changed

- **MCP receipts: short ones on request, and the same receipts in Python** (source on `main`, added after the
  releases of 31/12/2026: not in `@dcp-ai/anthropic-mcp` 2.2.0 or in `dcp-ai` 2.13.0 on PyPI; no version bump). A receipt of an MCP tool call is a whole signed bundle of about 33 KB. From a server with
  the new option `shortReceipts` (off by default), a client that keeps the last receipt of a tool can now ask, under
  `_meta["org.dcp-ai/receipt"]`, for what that one lacks: about 2.2 KB in an ordinary call, issued in 1.5 ms instead of
  26. The client puts the parts together with `receiptFrom` and has again an ordinary V2 signed bundle, with one audit
  entry per call, which the verifiers of the four SDKs accept without changes. The calls of a series share the intent
  and the policy decision signed at the first one, and most carry only the Ed25519 signature: see [Short
  receipts](integrations/anthropic-mcp/README.md#short-receipts). In Python, the new `dcp_ai.v2.receipt` issues and
  verifies the receipts of `@dcp-ai/anthropic-mcp`, and `dcp_ai.mcp` adds them to an MCP server as an extension (extra
  `mcp`, for the `mcp` package 2.x). `tests/interop/v2/mcp_receipt_vectors.json` holds receipts from both, checked in
  TypeScript, Python, Go and Rust. **Behaviour changes in `@dcp-ai/anthropic-mcp`:** a tool that returns a result with
  `isError: true` now has the outcome `failed` instead of `completed`; the evidence leaves out `resultType`, which MCP
  2026-07-28 servers add to every result; a result with `resultType: "input_required"` goes back without a receipt,
  which the call that brings the input gets; and `verifyDcpReceipt` accepts a receipt with several audit entries and
  compares the last one. A receipt that 2.2.0 or earlier issued for a tool that gave a `resultType` itself still verifies; a client
  on 2.2.0 or earlier rejects the new receipts of such a tool when it checks the result. **Fixes:** the wrapper reads the request from the context of the MCP SDK 2.x too, and the
  receipt of a tool without an input schema has `{}` as its arguments; before, it hashed the context of the MCP SDK in
  their place, so it did not match the call. A result is hashed as the JSON that travels, so one with a `Date` matches,
  and one without `content` goes out with `content: []`.

- **`dcp-ai init`, `dcp-ai sign` and the starter templates produce real evidence, and `dcp-ai demo` shows it** (source
  on `main`, not in a published version; no version bump). `init` wrote random bytes as "ML-DSA-65" keys and unsigned
  records that match no V2 schema, `sign` wrote a signature that no DCP verifier accepts, and the templates printed
  bundles with placeholder signatures. Now `init` creates Ed25519 and ML-DSA-65 keys, and a principal record and an
  agent passport signed with them; `sign` signs an unsigned V2 bundle with that identity and verifies it before it
  writes the file; the LangChain, OpenAI and CrewAI templates sign every tool call; and the Express template verifies
  signed bundles with `@dcp-ai/express` and lets in only the principals of its trust file. The new `dcp-ai demo` creates
  an MCP server with two tools, runs it and verifies its receipts. `init` also takes its answers as flags and writes
  the secret keys with mode `0600`. `npx @dcp-ai/cli <command>` now works (it ended in "could not determine executable
  to run"), and `verify --no-pin` checks a bundle that somebody else signed from a directory with its own `.dcp/`. CI runs the demo and the templates with the published packages. **Behaviour
  changes:** `init` refuses to replace an existing identity and always creates both keys; `sign` takes an unsigned V2
  bundle with the identity's own records and refuses any other file; the templates need their dependencies installed,
  and the LangChain one uses LangChain.js v1.

- Verifier policy, a dated clarification (05/11/2026, normative): `spec/VERIFICATION.md` Step V2-10 settles three
  questions the policy corpus left open.
  - Q1: under an effective `pq_only` mode, the classical algorithm lists and advisories do not apply to the classical
    component.
  - Q2: under `pq_only`, a classical component that fails cryptographic verification does not reject a bundle whose
    PQ component verifies over those classical bytes. Canonical base64, contexts, kid lookup and key checks still
    apply.
  - Q3: PQ lists do not reject a bundle without a PQ component; the effective mode alone admits or rejects its binding.

  `spec/DCP-AI-v2.0.md` § 7.3 replaces two items that read as if `pq_only` accepted a signature without
  `pq_over_classical`, or a classical-only bundle with a warning. The five SDK verifiers already gave these verdicts,
  so no SDK changes. `tests/interop/v2/verifier_policy_clarification_vectors.json` (34 cases, with its generator) is
  new, and `verifier_policy_vectors.json` does not change. The opt-in policy catalog is now version
  `2026-11-05.verifier-policy-2.0`, with a second suite, `external.v2.verifier_policy_clarification` (108 cases in
  all). Version 1.1 (74 cases) is archived byte for byte as `tools/conformance/external-policy-catalog-1.1.json` and
  still runs by its path.
- Delegation, a dated clarification (05/11/2026, normative): DCP-09 §3.5.2 compares the instants of rule 4 and the
  signer keys' `expires_at` in milliseconds, and requires the key each signature slot names to be `active` and
  unexpired at the verification time, as for bundles (V2-4, V2-13). Nothing is required of `created_at`. The four
  chain verifiers already behaved so, so no SDK changes. The opt-in delegation catalog is now version 2.0.0 and judges
  all 97 cases: the ten `chain_time` cases version 1.0.0 kept informative are normative (rule 1 or 2 for the signer
  keys, every rule for the three accepted chains). Version 1.0.0 is archived byte for byte as
  `tools/conformance/external-delegation-catalog-1.0.0.json` and still runs by its path, with 87 normative and 10
  informative cases. The runner pins each version's classification, so neither is judged with the other's. An
  implementation that differed on one of the ten passed 1.0.0 and fails 2.0.0.

- Translations now live under `i18n/<locale>/`, at the same path as their English source, which does not move:
  `<dir>/<name>.<locale>.md` is now `i18n/<locale>/<dir>/<name>.md` for `es`, `pt-BR`, `ja` and `zh-CN` (388
  files). The move changed only link paths: those in the moved files, and the language links of ten English
  documents. The English README of each SDK links to its translations by absolute URL, so its language links do not
  depend on paths outside the package. The documentation site keeps its URLs, anchors and language selector in all
  five languages. The old paths no longer exist on `main` and there are no redirect files; an earlier commit or tag
  still has each file at its old path. Future versions of the npm packages of the SDKs and integrations, packaged
  from this tree, no longer include the translated READMEs; packages already published are not modified, and their
  links to the old GitHub paths may become outdated. The documentation check (`scripts/docs_i18n.py`) also rejects
  files under `i18n/` that are not a listed translation, links into `i18n/` that do not reach one, and translation
  notices that do not link to the exact English source, and it checks links to this repository's `main` branch like
  local links.
- `dcp-ai verify` (`@dcp-ai/cli`) verifies V2 bundles (`bundle.dcp_bundle_version` "2.0" or a
  `bundle.manifest`) with the normative verifier: the envelope and the four signed payloads are
  validated against `schemas/v2`, whose copies ship in the package, then `verifySignedBundleV2`
  from `@dcp-ai/sdk` runs under `DEFAULT_VERIFIER_POLICY` with the Ed25519, ML-DSA-65 and
  SLH-DSA-192f providers. The pre-normative envelope (top-level `dcp_version` "2.0" or
  `bundle_manifest`, or `signature.binding: "composite"`) is rejected before anything else, also
  when those markers sit on a V1 or a V2 bundle, and its `signature.classical.value` check is
  gone, with no classical fallback. When `.dcp/keys/ed25519_public.key` exists it pins the
  principal's signing key among the RPR `binding_keys` (an empty file is rejected); without it the
  bundle's own keys are used, which checks the signatures, not trust or admission. V1 verification
  is unchanged. `dcp-ai sign` is unchanged too: it appends to `signatures[]`, a format `verify`
  does not read; V2 bundles are signed with `signBundleV2` or `dcp sign-bundle --composite`. The
  package now requires `@dcp-ai/sdk` `^2.2.0` and declares `ajv` and `ajv-formats`.
- `dcp-ai verify` (`@dcp-ai/cli`) exits 0 only when it prints VALID. On V1 files it now exits 1,
  where it exited 0, when the Ed25519 signature is INVALID, when there is no key or no usable
  signature (it prints "No public key available", also when the key is there and the signature is
  missing or empty), and when the file is not a signed bundle (an object without a truthy
  `bundle`, an array or a primitive). Those messages are unchanged, and a missing argument or
  file, invalid JSON, base64 or a wrong size still exit 1 with their error. A script that took
  exit 0 to mean "ran" must now expect 1 in those cases. On a V1 file exit 0 means that the
  Ed25519 signature over the canonical bundle verified, nothing more; on a V2 bundle it means the
  schemas and the normative verifier passed (above). Neither is an admission decision.
- Go and Rust V2 verifiers: a policy that narrows `accepted_classical_algs` or `accepted_pq_algs`
  was refused as a field they did not enforce, so every bundle failed under it; they now enforce
  both lists as TypeScript and Python do (the classical list except under `pq_only`), and a
  signature with an algorithm outside them fails as not accepted by the verifier policy. They
  also accept `allow_v1_bundles: false`, which strict-v1 sets: they verify V2 bundles only, so
  the field changes nothing for them. Policies that verified before behave the same.
- The reference verifier (`lib/verify.js`, `dcp verify-bundle`, the verification server and its
  Docker image) depends on the workspace `@dcp-ai/sdk` (`file:sdks/typescript`, packed through
  `install-links` in `.npmrc`) until 2.2.0 is on npm, so it runs the verifier fixes of this release
  instead of the published 2.1.1, which accepted 39 of the 79 `must_reject_bundles` vectors. Build
  `sdks/typescript` before `npm install` at the root; CI and `docker/Dockerfile` do. Publishing
  needs the dependency raised back to `^2.2.0`.
- `lib/verify.js`: schema validation builds one Ajv per schema root and compiles each schema once,
  on first use, instead of loading and compiling every schema on each `validateOne` call (five per
  V2 bundle). Validating a V2 bundle's schemas went from about 34 ms to 0.14 ms (median of 20 runs
  after the first, which still compiles).

### Fixed

- **Express starter: `express-rate-limit` is imported by name** (source on `main`, not published; `@dcp-ai/create-express`
  2.1.0 keeps the default import). `express-rate-limit` 8 deprecates its default export, so the server of the template
  started with the warning `WRN_ERL_DEPRECATED_DEFAULT_EXPORT`. The limits do not change.

- **MCP receipts: a policy of your own needs its hash** (`@dcp-ai/anthropic-mcp`, source on `main`, not in a published
  version; 2.1.0 keeps the defect). `withDcpReceipt` with its own `decide` and no `appliedPolicyHash` signed receipts whose `applied_policy_hash`
  was the hash of the default policy, which had not decided the call. It now throws when the tool is wrapped.
  **Behaviour change:** with `decide`, pass `appliedPolicyHash`, the `sha256:` hash of the policy that it applies.
  Without `decide`, nothing changes. Receipts already issued verify as before, but the policy hash of those issued that
  way does not identify the policy that decided.

- **Revocation service: the deny list no longer carries the signature of each revocation** (source on `main`, not in a
  published version; no version bump). `/.well-known/dcp-revocations.json` repeated the composite signature of every
  revoked key, about 4.7 KB each. The deny-list revocation sources read at most 16 MiB, so with some 3,400 revoked keys
  they could no longer read the list, and every `strict-v1` admission that depended on it failed with
  `REVOCATION_INVALID`. The entries now leave out `signature` and `composite_sig`, which no reader of the list uses,
  and the same 16 MiB hold about 82,000 revoked keys. `GET /list` and `GET /v2/list` still return each revocation with
  its signature. **Behaviour change:** a client that took the signatures from the deny list must read them there.

- **TypeScript and Python SDKs: a checkpoint manager covers each audit event once** (source on `main`, not published;
  `@dcp-ai/sdk` 2.5.0 and `dcp-ai` 2.12.0 keep the defect; no version bump). `PQCheckpointManager` signs a checkpoint
  asynchronously and then dropped every pending event, also those recorded while it signed, so no checkpoint covered
  them; two calls at the same time could also cover an event twice. It now signs one checkpoint at a time and drops only
  the events that the checkpoint covers. Calls made one after another give the same checkpoints as before. The Go and
  Rust managers sign synchronously and do not change.

- **`@dcp-ai/openclaw`: bundles with PQ checkpoints verify** (source on `main`, not published; `@dcp-ai/openclaw`
  2.1.0 and earlier keep the defects; no version bump). No bundle with PQ checkpoints that `dcp_sign_bundle` signed
  passed `verifySignedBundleV2`, for three reasons. `dcp_log_action` wrote a checkpoint's id into the
  `pq_checkpoint_ref` of the entries it covers after signing it, which changed their Merkle root, so the verifier
  rejected every checkpoint (V2-12): with every action in the elevated and maximum tiers, and from the tenth in the
  standard tier. The entries now keep `pq_checkpoint_ref` null, since a checkpoint signs the root of the entries it
  covers. The policy decision was signed with Ed25519 only, which `hybrid_required` mode rejects (the elevated and
  maximum tiers, or a policy that requires it); it is now composite-signed (Ed25519 + ML-DSA-65), like the intent.
  And the bundle carried every audit entry and checkpoint of the session, so a session with two intents gave no
  valid bundle (V2-14). Each intent now has its own audit chain, starting at `GENESIS`, and its own checkpoints; the
  bundle of an intent carries only these, and `dcp_sign_bundle` first checkpoints the intent's entries that no
  checkpoint covers yet. `dcp_get_audit_trail` still returns every entry of the session. **Behaviour change:** the
  first entry of each intent has `prev_hash` `GENESIS`, the `chain_length` of `dcp_log_action` counts the entries of
  the intent, and every bundle carries at least one checkpoint.

- **Go SDK: an A2A message whose `iv` has the wrong length is an error, not a panic** (source on `main`, prepared for
  v2.16.0; the Go SDK v2.15.0 still panics). `v2.DecryptMessage` passed the `iv` of a message to AES-GCM without
  checking its length, and Go's implementation panics unless it is 12 bytes long. It now returns an error, and the
  session goes on. TypeScript and Python already answered with an error, and the Rust SDK has no such function.

- **Go SDK: `v2.DeriveRekeyedSessionKey` leaves the caller's buffer alone** (source on `main`, prepared for v2.16.0). When
  the new secret was a slice of a larger buffer with room after it, the function wrote its label and the session id
  there. The derived key was right and does not change.

- **Go and Rust SDKs: a secret key or an ML-KEM-768 ciphertext of the wrong length is an error, not a panic** (source on
  `main`, not published; the Go SDK v2.15.0 and the `dcp-ai` crate 2.15.0 still panic; no version bump). In Go,
  `MlKem768Provider.Decapsulate` passed any valid Base64 ciphertext to `circl`, which panics unless it is 1088 bytes
  long, and `SignObject` passed any secret key to `ed25519.Sign`, which panics unless it is 64 bytes long. In Rust,
  `sign_object` panicked on a secret key of fewer than 32 bytes. The three now return an error. TypeScript, Python and
  Rust already refused an ML-KEM-768 ciphertext of the wrong length. The Go ciphertext case was reported in #167.

- **CI: the PR labeler runs on `pull_request`** (CI only; no package or version change). GitHub now restricts
  `pull_request_target` on public repositories by default, so the labeler stopped at startup and no pull request
  got its `area/*` labels from 03/12/2026 on. It now runs on `pull_request`, which can label pull requests from
  branches of this repository; pull requests from forks are skipped and get their labels by hand.

- **Python SDK: `opentelemetry-api` 1.46.0 excluded in the `fastapi` and `dev` extras** (source on `main`, not
  published; `dcp-ai` 2.12.0 and earlier do not exclude it; no version bump). FastAPI's own telemetry calls
  `get_logger()` from `opentelemetry-api` with positional arguments, which 1.46.0 refused, so every request to a
  FastAPI app answered 500 and the middleware tests failed. 1.46.1 accepts them again, and `dcp-ai[fastapi]` no
  longer resolves to 1.46.0.

- **TypeScript SDK: `canonicalizeV2` writes a hole in an array as `null`** (source on `main`, not published;
  `@dcp-ai/sdk` 2.4.0 and earlier keep the defect; no version bump). `dcp-jcs-v1` Rule 6 emits `undefined` in an
  array slot as `null`. The canonicalizer did so for an explicit `undefined`, but for a hole (`[1, , 3]`,
  `new Array(3)`, an element removed with `delete`) it wrote nothing between the commas: `[1,,3]`, which is not
  JSON, and `[]` for `[,]`. `JSON.stringify` writes such a value as `[1,null,3]`, so once serialized, a bundle
  signed over it was refused by every verifier, the TypeScript SDK's included. A hole is now emitted as `null`.
  `JSON.parse` returns no holes unless a `reviver` function removes an element, which no verification path does,
  so no verification result changes for a value read from JSON, and a signature that verified after a JSON round
  trip still does. A hash that an earlier version computed over a value with a hole no longer matches that value
  in memory; it never matched its JSON. The profile, the other SDKs, the schemas and the vectors do not change.

- **WASM: error results told apart from values** (local source, not in `@dcp-ai/wasm` 2.1.3).
  - `DcpWasm.canonicalize` threw for a value whose canonical form begins with an `error` member, such as
    `{ error: 'x' }`. It now reads `wasm_canonicalize_v2_result`, a new raw export (additive) that returns a tagged
    result.
  - The `{"error": …}` the wasm exports return is now escaped JSON. A message with a backslash or a control character,
    from a key name for instance, could be invalid JSON or decode to other text. Messages without such characters keep
    their bytes, double quotes still shown as apostrophes.
  - `hashObject` and `deriveKid` throw an `Error` instead of returning that envelope as a hash or a key id.
  - `wasm_canonicalize_v2` is unchanged: it still cannot tell its error from a value whose canonical form is that
    object.

- **Playground and scaffold templates: `canonicalize` writes a hole or an `undefined` in an array as `null` and
  leaves out an `undefined` member** (local source, not in a published version; no version bump). The playground
  (`playground/js/core/hash.js`) and the LangChain and OpenAI templates (`templates/` and their copies in
  `packages/create-langchain` and `packages/create-openai`) each have a `canonicalize` of their own, outside the
  SDKs. For a hole (`[1, , 3]`, `new Array(3)`, an element removed with `delete`) and for an explicit `undefined` it
  wrote nothing between the commas: `[1,,3]`, which is not JSON, and `[]` for `[,]`. `JSON.stringify` writes such a
  value as `[1,null,3]`, so whoever received the value and parsed it computed a hash other than the sender's. Both
  are now written as `null`, and so are a function and a symbol in an array. An object member that is `undefined`, a
  function or a symbol was written as `"a":undefined`, which is not JSON either; it is now left out, as
  `JSON.stringify` leaves it out. A value with no such slot or member keeps its bytes. `JSON.parse` without a
  `reviver` function returns no such slot or member, and no call in the playground or the templates passes one, so
  the hash of a value read from JSON does not change. A value with a `toJSON` method, such as a `Date`, and a
  primitive wrapped in an object are still written as objects, not as `JSON.stringify` writes them; that does not
  change. The published `@dcp-ai/create-langchain` and `@dcp-ai/create-openai` keep the earlier template until their
  next release; the hosted playground is deployed from `main` with the documentation site. The SDKs, the profile,
  the schemas and the vectors do not change.

- **Go: SLH-DSA-192f keys are read without a panic** (local source, not in a published version;
  `sdks/go/dcp/providers/slh_dsa_192f_provider.go`). The provider read secret and public keys with no parameter set
  (a zero `ID`), and circl panicked on reading them; it now sets `slhdsa.SHA2_192f` first, so signing and verifying
  with SLH-DSA-192f keys work, and an input of the wrong size gives an error or a rejection, not a panic. No format or
  API changes.

- Transparency log: a peer added by `POST /gossip/peers` to a log started without `GOSSIP_PEERS` was never
  polled (source on `main`, not in a published version). Polling started only at startup, and only with configured
  peers. The first accepted addition now starts it. `startPolling` keeps one schedule, so repeated additions or
  replacements do not multiply polls, and a refused request (401 or 400) starts nothing. Each poll still reads 16 KB
  at most and times out after the interval or 10 s, whichever is shorter; cycles never overlap, and an answer whose
  alias changed meanwhile is still discarded. The exchange, pinned keys, alerts and the other endpoints are unchanged.
- **Acceptance change: Go `v2.VerifyPayloadHash` now checks the normative `payload_hash`** (source on
  `main`, not published; Go v2.11.1 keeps the defect). It compared the bare hex SHA-256 with
  `payload_hash`, so it returned `false` for `SignPayload` output and for every schema-valid value
  (`sha256:<hex>`), and `true` for the bare digest. It now returns `true` only when `payload_hash` is
  exactly `"sha256:"` followed by the lowercase hex SHA-256 of the `dcp-jcs-v1` bytes, the value that
  `SignPayload`, `schemas/v2/signed_payload.schema.json` and the TypeScript, Python and Rust helpers
  use. A bare digest, uppercase hex, surrounding spaces or any other form is now `false, nil`.
  Migration: pass `payload_hash` as received; to build it from `PreparePayload`, write
  `"sha256:" + hash`. `PreparePayload` still returns the bare digest (its comment now says so), the
  `nil` and canonicalization errors are unchanged, and the bundle verifier, which never used this
  helper, does not change. The helper checks hash consistency only, not the signature, the keys, the
  policy or admission. New `sdks/go/dcp/v2/signed_payload_test.go`. The Go README and the
  `AuditEvidenceV2` comment now also say that decoding a received bundle into the typed structs drops
  `null` and unknown `evidence` members, so the received bytes are the ones to keep and verify.
- **Acceptance change: WASM `wasm_dual_merkle_root` and `@dcp-ai/wasm` `dualMerkleRoot` now compute
  the V2-11 dual Merkle root** (source on `main`, not published; `@dcp-ai/wasm` 2.1.1 and earlier
  keep the old helper). The helper hashed the hex text of two digests concatenated and promoted the
  odd node, so for 2 or more leaves its roots matched neither `spec/VERIFICATION.md` V2-11 (raw
  32-byte digests concatenated, the last node duplicated on an odd layer) nor the TypeScript,
  Python, Go and Rust SDKs. It now delegates to the Rust core `v2::dual_hash::dual_merkle_root`.
  The change is not limited to multi-leaf roots: those change because they were incompatible with
  V2-11; a leaf that is not a 32-byte hex digest is now an error instead of being hashed as text;
  and the roots are always lowercase hex, so a single leaf given in uppercase now comes back in
  lowercase. A single valid lowercase leaf, the result format and the errors for an empty array and
  for input that is not JSON are unchanged. Bundle verification, the WASM verifier included,
  already used the correct reduction and does not change; earlier bundles and their evidence are
  not rewritten or re-signed, since the change is confined to this helper. New public vectors `tests/conformance/v2/merkle_vectors.json`
  (exact roots for 1, 2, 3 and 5 leaves and reordered leaves, generated offline with the Python
  standard library and anchored on the golden 2-leaf roots) are checked by
  `sdks/wasm/test/dual-merkle-root.mjs` and `sdks/rust/tests/dual_merkle_vectors.rs`.
- `denyListRevocationSource` (`@dcp-ai/express`, `@dcp-ai/openclaw`) left responses open. A non-2xx
  answer or a declared `Content-Length` over 16 MiB was refused without reading or closing its
  body: the response stayed open after the call settled and its slot was freed, out of reach of the
  timeout and the caller's signal. And with Node 22.15 (undici 6.21.2), a garbage collection after
  the headers kept the fetch's signal from reaching a body being read: its own timeout and the
  supervisor's deadline no longer stopped a body still arriving, and the call never settled,
  holding its slot. It now aborts its fetch and cancels the body on every exit, stops its own read
  on its signal and releases the reader. Codes, defaults and capacities are unchanged; nothing is
  drained, and the remote close is not waited for.
- Reference CLI (`bin/dcp.js`): paths were confined to the working directory as written, not
  where they lead, and several reads and writes skipped the check. A symlink inside the working
  directory, or a path to another directory (`keys rotate --key-dir`, `governance sign-advisory
  --key-dir`, `governance verify-advisory --sigs`), let a command read files outside it, secret
  keys included; a symlink or hard link at an output path (`keygen`, `keys rotate`,
  `recovery-setup`, the governance commands, the V1 `sign-bundle` output) made it write outside it;
  an existing secret key file kept a wider mode; and `dcp validate`, `conformance` and V1
  `sign-bundle` ran `tools/*.js` from the working directory, so a planted script ran. Every path is
  now resolved with its symlinks (a dangling one is refused) and checked, every read and write of a
  user path goes through that check, files are written to a new file (`O_EXCL`, exact mode) renamed
  over the target, and the CLI runs its own tools. The CLI assumes nothing else changes the working
  directory while a command runs; on Windows, where `O_NOFOLLOW` does not exist, the rename still
  replaces a link instead of writing through it.
- `@dcp-ai/anthropic-mcp` and `@dcp-ai/google-a2a`: the `"types"` export condition came first, so
  a CommonJS consumer got the ESM declarations (`dist/index.d.ts`) and TypeScript refused
  `require()` under `node16` with TS1471. The condition is removed, so `require` gets
  `dist/index.d.cts` and `import` gets `dist/index.d.ts`. `@dcp-ai/sdk`, `@dcp-ai/express` and
  `@dcp-ai/openclaw` drop the same condition, which came after `"import"` and `"require"`, never
  matched and made tsup warn on every build. In `@dcp-ai/wasm`, whose exports have no `"require"`,
  it gave a CommonJS consumer types under `nodenext` for a `require()` that Node refuses with
  `ERR_PACKAGE_PATH_NOT_EXPORTED`. TypeScript now reports TS2307 there as well.
- Go SDK: `VerifySignedBundleV2WithPolicy` failed every bundle under a policy that set
  `require_session_expiry`, `require_audience_binding` or `verifier_id`, fields that
  `verifier_policy.schema.json` lists and the TypeScript and Python verifiers enforce. `VerifierPolicy`
  now has them (`RequireSessionExpiry`, `RequireAudienceBinding`, `VerifierID`, off when zero) and
  the verifier applies them as TypeScript does: a manifest without `session_expires_at`, without
  `intended_verifier`, or intended for another verifier than `verifier_id` is rejected.
- Rust SDK and `@dcp-ai/wasm`: `VerifierPolicy` refused `require_session_expiry`,
  `require_audience_binding` and `verifier_id`, which `schemas/v2/verifier_policy.schema.json`
  lists and the TypeScript and Python verifiers enforce, so a policy that set any of them failed
  every verification. They are now enforced as in TypeScript: under `require_session_expiry` a
  manifest without `session_expires_at` is rejected, and under `require_audience_binding` one
  without `intended_verifier` or, with `verifier_id` set, with another one. Rust's
  `BundleManifest` gains `intended_verifier`.
- Python SDK, `dcp_ai.langchain` (`DCPTool.run`, `DCPTool.arun`) and `dcp_ai.openai`
  (`dcp_verify_bundle` in `handle_dcp_tool_call`): both sent every bundle to the V1 verifier, so
  every V2 bundle was rejected and a V1 bundle was accepted under no verifier policy. They now
  verify V2 bundles with `verify_signed_bundle_v2` and an Ed25519 / ML-DSA-65 / SLH-DSA-192f
  registry built once, under a verifier policy the caller sets (`DCPTool(verifier_policy=...)`,
  `handle_dcp_tool_call(..., verifier_policy=...)`, over `DEFAULT_VERIFIER_POLICY`), and return the
  verifier's errors, at most 20 errors and 20 warnings of 500 characters each, with the control and
  format characters of bundle-supplied text (an `agent_id`, an invalid timestamp) escaped, so a
  bundle cannot put megabytes or new lines into the model's context. A V1 bundle is accepted only
  under the V2-10 rule of the FastAPI middleware, now shared by all three entry points
  (`dcp_ai._verify_any`) and extended to the whole policy: the policy allows V1 bundles, accepts
  ed25519 (in `accepted_classical_algs`, not in `advisory_rejected_algs`), requires no audience
  binding, session expiry or maximum session duration (a V1 bundle has no `intended_verifier` and
  no session window), and would accept a classical-only bundle for its risk tier and security
  tier; the FastAPI middleware applies the added conditions too. A V1 bundle whose artifacts are
  not objects, or whose `audit_entries` is not a list of objects, is refused in all three (the
  FastAPI middleware answered 500 for a non-object `agent_passport`, now 403), and
  `dcp_ai.verify.verify_signed_bundle` returns an error instead of raising on a malformed
  signature block, key or audit trail. A V1 bundle whose passport `agent_id` or RPR `human_id` is
  not a string (or whose passport `public_key`, `status` or `capabilities` has the wrong type) is
  refused too, instead of reaching the FastAPI agent context. The FastAPI middleware's 403
  responses and its context's `warnings` are bounded and escaped like the bridges' output. A
  `VerifierPolicy` instance is validated like a dict, so one built with `model_construct` or
  changed by assignment cannot carry an invalid value, and a risk tier its `risk_overrides` leaves
  out gets its `default_mode`, as the V2 verifier and the TypeScript SDK's `resolveMode` resolve
  it (a V1 bundle for that tier was refused with "is not low, medium or high"). The
  sync entry points work inside a running event loop (the verification runs on a worker thread)
  and run on a private loop, leaving the thread's current event loop as it was; `DCPTool.arun`
  awaits the verification, and the new `averify_bundle_tool_call` is the async form of the OpenAI
  tool call. Both pass every case of `tests/interop/v2/bundle_vectors.json`.
- Go SDK: `BundleManifest` had no `intended_verifier`, so a manifest decoded into it and encoded
  again lost the field and its signature no longer verified. The field is there now
  (`IntendedVerifier`, omitted when empty); a test round-trips a manifest with every schema field.
- Python SDK, `dcp_ai.crewai`: the agents of a `DCPCrew` never shared the crew's session nonce.
  `DCPCrewAgent` always generated its own, so the crew's check for an agent without one never
  applied, and each agent's audit entries carried a different `session_nonce`. A crew now gives
  its nonce to every agent that still has the nonce it generated for itself and has not logged
  yet; a nonce given to the agent, or set on it later, stays.
- Rust `wasm` feature and `@dcp-ai/wasm`: `wasm_sign_bundle` (`signBundle`) wrote
  `created_at ""` and no `signer.id`, so the reference verifier, the CLI and the server rejected
  every bundle it signed (`created_at must match format "date-time"`, `signer must have required
  property 'id'`). `wasm_build_bundle` (`buildBundle`) joined the SHA3-256 audit leaves with
  SHA-256, unlike every other SDK, and skipped an audit entry it could not canonicalize while
  still counting it. Both now call `build_bundle_v2` and `sign_bundle_v2`, so `buildBundle` also
  rejects a `payload_hash` that does not match its payload and an artifact or entry from another
  session. Without `sessionNonce`, `buildBundle` generated a nonce no artifact carried, so even
  `verifyBundle` rejected the bundle; it now takes the RPR's `session_nonce`. The `example.html`
  demo passed raw payloads to `wasm_build_bundle`, which never accepted them; it now signs each
  artifact first. The `SignedBundleV2` type declares `signer.id`.
- Rust SDK: `Ed25519Provider::sign` panicked on a secret key shorter than 32 bytes (in wasm, a
  trap instead of a JSON error); it now returns `invalid secret key length`.
- Mandate chains (all four SDKs): a sub-mandate entry without `data_classes` under a parent entry
  that has them passed attenuation, although nothing then bound it to the parent's data classes.
  It is now rejected (`data_classes for domain "<d>" missing`), as a missing `limits` key already
  was; DCP-09 §3.5.2 rule 5 says so. Shared vector `dropped_data_classes`.
- Go SDK: an `A2ASession` used from several goroutines crashed the process (`fatal error:
  concurrent map writes` in `DecryptMessage`). The session now holds a mutex, so
  `EncryptMessage`, `DecryptMessage` and `NeedsRekeying` may run concurrently; sequences stay
  unique and each message is still accepted once. `IntentV2` gains `SecurityTier` and
  `PolicyDecisionV2` gains `ResolvedTier` (both optional in the schema and omitted when empty), so a
  Go integrator using the typed payloads can declare them.
- `tools/difffuzz`: `prototype_key_as_key` assigned `__proto__` as a plain property, which sets the
  prototype instead of adding a key, so those mutants never carried the key they claimed (and a
  cycle could crash the run); it now defines an own key. A shim that cannot start or that died
  between verdicts is reported as a crash instead of an unhandled error. `spec/VERIFICATION.md` now
  names Rust's bundle builder correctly (`wasm_build_bundle`, `wasm` feature only).
- Go SDK: `SignBundleV2` left `signature.signer.id` empty, which `signed_bundle.schema.json`
  forbids, so the reference verifier, the CLI and the server rejected every bundle it signed while
  the four SDK verifiers accepted it (found by `tools/interop-matrix`). The signer is now the
  bundle's responsible principal (`signer.id` = the RPR's `human_id`), and a bundle whose RPR has
  no `human_id` is refused before signing.
- A2A sessions (TypeScript, Python, Go): `decryptMessage` / `decrypt_message` / `DecryptMessage`
  keep the sequences accepted within the receive window and accept each one once, out of order
  included; a sequence that is not a non-negative integer is rejected, and a sequence is only
  recorded after its authentication tag verifies. A sequence a full window or more ahead of the
  receive counter is rejected (DCP-04 §8.4). A session restored without the new field (TypeScript
  `undefined`, Go `nil`, Python `None`, the constructor default) counts every sequence of the window
  below its receive counter as received. `verifyResumeProof`
  (TypeScript) compares in constant time, as Python and Go already did. The Go session is
  documented as not safe for concurrent use.

- Rust SDK: `serde_json` now has `float_roundtrip`. Its fast float parser is off by one ULP on long
  decimal literals, so `9007199254740991.0` (which `dcp-jcs-v1` reads as the integer
  9007199254740991, as every other SDK does) became 9007199254740990 and `2251799813685247.0`
  a non-integer, and the Rust verifier rejected signatures and limits the TypeScript, Python and Go
  verifiers accept. Shared vector `limits_written_in_decimal_form`.
- `@dcp-ai/wasm`: the npm package ships `pkg/` (the `.wasm` binary and its glue). wasm-pack writes
  `pkg/.gitignore` = `*`, npm honours nested `.gitignore` files, and `@dcp-ai/wasm@2.0.0` was published
  without `pkg/`, so its runtime import of `../pkg/dcp_ai.js` failed. The build removes that file and the
  test suite checks the tarball.
- `@dcp-ai/sdk`: the bundled telemetry version is read from `package.json` at build time (`tsup.config.ts`)
  instead of a literal in the build script; 2.2.0 would have reported itself as 2.1.2.
- Python `verify_signed_bundle_v2` reported an artifact without a `composite_sig` as
  `Malformed signed bundle: KeyError('composite_sig')`; the error now names the artifact
  (`intent: Missing composite signature`), as in the other SDKs.
- TypeScript `verifySignedBundleV2` returns a failed verdict (`Malformed signed bundle: ...`) for a
  structurally malformed signed bundle instead of throwing: a missing, `null` or non-object
  `bundle`, `signature`, `manifest` or `audit_entries`, a `null` audit entry, or a non-integer
  number (`0.5`, `1e400`) in a canonicalized object (`spec/VERIFICATION.md` V2-3, V2-5). The
  Python, Go and Rust verifiers already rejected these; found by `tools/difffuzz`.
- Go V1 `VerifyObject` panicked on a public key that did not decode to 32 bytes (`ed25519.Verify`
  panics on any other length). It now checks the decoded length and returns an error instead.
  `VerifySignedBundle` keeps its behaviour around it: an empty public key falls back to the one
  embedded in the signature, both missing gives `missing public key`, and an error from
  `VerifyObject` is reported as `SIGNATURE INVALID`.
- The TypeScript CBOR decoder (`sdks/typescript/src/wire/cbor.ts`, optional) rejects duplicate map
  keys, invalid UTF-8, and integers and lengths outside the safe integer range. It keeps U+FEFF as
  text data, defines a `__proto__` key as an own property instead of invoking the setter, and the
  encoder rejects unpaired surrogates instead of replacing them. This hardens the decoder's input
  handling; it is not a complete canonical CBOR decoder and adds no canonicalization profile.

- **`@dcp-ai/wasm` declares its repository** (source on `main`, not in a published version). `package.json` gains the
  `repository` field, which npm provenance requires.

### Documentation

- **The crypto profile says that the composite binding works in one direction** (documentation only; no change to
  code, schemas or versions). The profile said that the `pq_over_classical` binding keeps either component from being
  removed. The PQ signature covers the classical one, but not the other way round: a bundle whose PQ signature was
  removed, with the binding relabelled `classical_only`, still carries a valid classical signature, refused only by a
  verifier whose effective mode is `hybrid_required` or `pq_only`, and a signer cannot declare that it always signs
  with both. The profile's composite binding section and the comments of `composite-ops.ts` and `composite-sig.ts` (TypeScript) and
  `composite_ops.py` (Python) now say so.

- **Two design proposals** (new [docs/proposals/a2a-handshake-r2](docs/proposals/a2a-handshake-r2/README.md) and
  [docs/proposals/pq-required-principals](docs/proposals/pq-required-principals/README.md); documentation only, no
  change to code, schemas, defaults or versions). The first proposes a revision of the DCP-04 handshake, `dcp-a2a/r2`:
  each agent signs the handshake transcript with the keys of its passport and confirms it with a MAC, the X-Wing KEM
  would replace the hybrid KEM of DCP-04 §3.4, each direction has its own keys, the authenticated identity is the pair
  of the principal's `human_id` and the `agent_id`, and resumption becomes a separate extension. DCP-04 §3 stays under
  revision, with its notice, and its implementation notes point to the proposal. The second proposes `require_pq`, an
  opt-in member of trust-set principals: signatures by such a principal are then accepted only with a verifying
  post-quantum component by one of its trusted post-quantum keys, whatever the verification mode. Both are
  non-normative and unimplemented.

- **Documents that described the DCP-04 handshake as authenticated now say what the specification's notice says**
  (documentation only; no change to code, schemas or versions). The README and the documentation index no longer call
  DCP-04 "authenticated" messaging or communication. The security model (the hybrid KEM, layer 8, §11 and its known
  limitations), the quick start (§7), the technical architecture, the API reference, the TypeScript SDK README, the EU
  AI Act mapping and the early adopters FAQ state that neither the handshake nor verifying the counterparty's bundle
  authenticates it. The security model adds that, as specified, there is no protection against a man-in-the-middle or
  impersonation; and where they describe the functions, the documents say that, of the four handshake messages, the
  SDKs' A2A helpers build only `A2A_HELLO` and `A2A_WELCOME` and do not verify the bundles they carry. Each points to
  the notice in [DCP-04 §3](spec/DCP-04.md#3-handshake-protocol), which is under revision.

- **Operational limits** (new [docs/OPERATIONAL_LIMITS.md](docs/OPERATIONAL_LIMITS.md); no code, default, profile or
  wire change). What bounds inputs, trust and revocation sources, concurrency, client disconnection and the Express
  verdict cache, which layer sets each limit, what the operator has to set, and a sample pilot configuration that is
  neither a default nor normative. Linked from `docs/ADMISSION.md` and the Express and FastAPI READMEs; the Express
  README now says that `req.dcpAgent.mandateId` is the manifest's value, with no mandate chain verified.

- `spec/profiles/admission/README.md` (admission profile): editorial precisions, with no change to
  any vector, schema or SDK behaviour; the four SDKs already behave as they say. §5.1 step 2
  verifies the bundle as a V2 signed bundle: a bundle that is not V2 is not verified, whatever
  `allow_v1_bundles` says, and under the profile P1 stops before verification and reports the bundle
  as not verified. A profile requires a trust set: the combined function and step 3 on its own
  refuse a profile without one with `CONFIG_PROFILE_CONTRADICTION`, and the combined function
  refuses a profile together with a caller's verifier policy with the same code; whether that
  happens before or after verification is not fixed. In §4.1, a mode outside the enumeration of the
  four modes is `CONFIG_INVALID_VALUE`, like a value of the wrong type, while a mode of that
  enumeration other than `hybrid_required`, or an algorithm outside the allowed subset, is
  `CONFIG_PROFILE_CONTRADICTION`. §2.2: when a trust set has several problems, the code of any one
  of them may be reported; it is rejected whichever is reported, with no precedence defined. §5.2:
  `errors` follow the order of the phases of §5.1, a check may add its code once per component or
  subject, and no order is fixed within a phase. `tools/conformance/README.md`: the `error_contains`
  strings that the evidence catalog judges (146 of its 241 cases) are the SDKs' diagnostic wording,
  not normative.
- `docs/QUICKSTART_CREWAI.md`: neither example ran. The V1 one imported `build_bundle`, which the
  Python SDK does not have, and wrote signatures where `intent_hash` and `prev_hash` take hashes;
  the V2 one used an API that was never released and said the Python SDK had no V2 bundle
  builder, signer or verifier, although `dcp_ai.v2` ships them (from 2.9.0). Both now use the SDK
  as it is: a policy gate decides before the tool runs, the search query stays out of the record,
  each tool call seals its own bundle, and verification pins the operator (V1: its public key;
  V2: its RPR hash and kids under `hybrid_required`, and that every kid is derived from its key,
  since the bundle's own keys only make it self-consistent). The bundles verify in Python and with `dcp verify-bundle`, the V2 ones also
  with the TypeScript, Go and Rust SDKs. The guide imports `tool` from `crewai.tools`, as CrewAI
  documents it, and describes the `npm create @dcp-ai/crewai` scaffold as the placeholder
  walkthrough it is.
- `integrations/crewai/README.md`: the examples used V1 payloads with values the schemas refuse
  (`liability_mode: "full"`, capability `write_file`) and printed an `action_type` field audit
  entries do not have. They now run; the README says that `DCPCrewAgent` and `DCPCrew` keep
  unsigned records and do not run CrewAI, and lists the `session_nonce` parameters.
- Documentation in English and in the es, zh-CN, ja and pt-BR translations brought up to date:
  delegation chains in every SDK README, the A2A receive window, Testing & Assurance (interop matrix,
  differential fuzzer, shared vectors), corrected facts (Go 1.25, Rust's FIPS crates, a TypeScript
  DCP-09 example that used fields outside the schema), and the README rows the translations had
  missed.
- `docs/EU_AI_ACT_MAPPING.md`: how DCP-AI artifacts support the logging, human oversight,
  record-keeping, explanation and incident-evidence obligations of Regulation (EU) 2024/1689 (EU AI
  Act) as amended by Regulation (EU) 2026/1744, with the application timeline, an implementer
  checklist and the gaps DCP does not cover. Articles verified on EUR-Lex on 22 October 2026.
- `spec/DCP-09.md` §3.5 now specifies sub-delegation on the real wire fields with normative chain
  verification rules; §2, §10.3 and §10.6 list the `DCP-AI.v2.SubMandate` context.
  `spec/DCP-AI-v2.0.md` §4.1 lists the `DCP-AI.v2.Delegation` and `DCP-AI.v2.SubMandate` context tags,
  and §14.2 states that a delegation chain's effective tier is an input that can only raise the tier.


## [2.10.0] - 2026-10-22

### Package versions

- `dcp-ai` (PyPI) 2.8.2 → 2.9.0: pqcrypto 1.x, FIPS 205 SLH-DSA, ML-KEM-768, V2 bundles and a V2
  verifier; breaking for `blind_rpr` (requires `pii_salt`) and `pqcrypto<1.0` installs.
- `@dcp-ai/sdk` (npm) 2.1.2 → 2.2.0: security fixes in `verifySignedBundleV2`, security tier
  enforcement, Blinded RPR exports; breaking for `blindRpr` (requires `pii_salt`).
- `github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2` v2.9.0 → v2.10.0: V2 verifier hardening and
  tier enforcement; breaking for `BundleBuildInput` (signed artifacts) and `BlindRPR`.
- `dcp-ai` (crates.io) 2.9.0 → 2.10.0: native V2 verifier, tier enforcement, RFC 3339
  expiry parsing; breaking for `blind_rpr` and the `wasm` bundle builder.
- `@dcp-ai/wasm` 2.0.0 → 2.1.0: `buildBundle` takes signed artifacts; `verifyBundle` takes a
  full verifier policy.
- `@dcp-ai/openclaw` 2.0.0 → 2.1.0: security tier floor and `pii_salt` on signed RPRs.
- Unchanged: `@dcp-ai/cli` 2.0.0 and the other integration packages.

### Security

- Blinded RPR commitments are salted, in all four SDKs. `pii_hash` was
  `sha256(canonical({ contact, legal_name }))`, so anyone who guessed a principal's name and contact
  could confirm the guess against a published blinded RPR, and on an immutable log or anchor that
  stays true forever. The full RPR now carries `pii_salt` (32 bytes from a CSPRNG, lowercase hex),
  which is signed with it and never published, and `pii_hash` is
  `sha256(canonical({ contact, legal_name, pii_salt }))`. Deleting the full RPR, and with it the
  salt, leaves the published commitment unopenable (`spec/DCP-AI-v2.0.md` §12.1). A missing
  `contact` or `legal_name` hashes as `null` in every SDK; TypeScript used to omit the key. The new
  `blinded_rpr` category in `tests/interop/v2/interop_vectors.json` (salted and legacy `pii_hash`,
  expected blinded record) runs in all four SDK suites, and `generate-interop-vectors.ts` emits it.
- Blinded RPR verification (`verifyBlindedRpr`, `verify_blinded_rpr`, `VerifyBlindedRPR`) now also
  compares `session_nonce` and `binding_keys`, in all four SDKs. Before, a full RPR with different
  binding keys or a different session nonce still matched the blinded record. In Go, list fields
  decoded from JSON no longer fail to match the same list built as `[]string`.
- Verification server: `POST /v2/passport/register` verifies the passport's composite
  self-signature and registers only its signer keys; re-registering an `agent_id` needs a newer
  passport signed by all of its active keys. Anyone could re-register an agent with their own
  keys, plant their emergency token and emergency-revoke it. `POST /v2/keys/rotate` verifies the
  proof of possession and the old key's authorization (`verifyKeyRotation`), and
  `POST /v2/multi-party/authorize` verifies each party's signature against its registered keys,
  counting each party once.
- Verification server: `/v2/policy/mode`, `/v2/governance/register`, `/v2/advisory/publish` and
  `/v2/advisory/auto-apply` require `Authorization: Bearer $OPERATOR_TOKEN` (locked when unset).
  Advisories are schema-validated and capped at 1000. Rate limits key on the socket address, not
  the client-supplied `X-Forwarded-For` (`TRUST_PROXY=true` behind a proxy), and `VERIFIER_MODE` /
  `ALLOW_V1_BUNDLES` are read from the environment; `allow_v1_bundles` is now enforced.
- Revocation service: agents register with their signed passport (`POST /v2/register`), which
  records kid ownership, key expiry and the emergency token; re-registration needs a newer passport
  signed by the agent's active classical and PQ keys, and `/revoke` and `/v2/revoke` must be
  signed by its active keys. `GET /v2/check/kid/:kid` reports emergency revocations of registered
  kids without `?agent_id=`.
- Anchor service: no more random `tx_hash` (records carry `tx_hash: null`, `onchain: false`),
  bodies are capped at 1 MB, `POST /flush` needs the operator token, and malformed input is a 400
  instead of a crash. Transparency log: tree heads are Ed25519-signed instead of an HMAC nobody
  else could verify; `OPERATOR_KEY` must be the 64-hex seed (the public compose placeholders were
  removed), the Merkle tree uses RFC 6962 leaf/node prefixes, and `POST /gossip/peers` (an SSRF
  vector) needs the operator token.
- Verification server and revocation service: expired keys can no longer re-register a passport,
  authorize a key rotation or sign for a party or a revocation, and re-registering keeps the
  registered key entries, so a new passport cannot extend a key's `expires_at`.
- Fly configs keep one verification and one revocation machine running: scaling to zero wiped
  their in-memory registries whenever the machine idled.
- TypeScript SDK: `verifySignedBundleV2` implements `spec/VERIFICATION.md` Steps V2-7 and V2-8. A
  PQ signature that is present (`pq_over_classical`) must verify in every mode; `hybrid_preferred`
  (the default for medium risk) accepted an invalid one with a warning and `classical_only`
  ignored it. Only an absent one (`classical_only` binding) is tolerated, and not under
  `hybrid_required` or `pq_only`. Each artifact's own `composite_sig` is now verified under the
  same rules with its context tag: the RPR against its `binding_keys`, the passport, intent and
  policy decision against the passport `keys`. Before, only `payload_hash` was checked, so a
  forged agent signature on the intent verified even under `hybrid_required`. The reference
  verifier, `dcp verify-bundle` and the server get this with the next `@dcp-ai/sdk` release.
- TypeScript SDK: `verifySignedBundleV2` fails closed on a verification mode it does not recognise,
  and rejects a verifier policy whose mode is not `classical_only`, `hybrid_preferred`,
  `hybrid_required` or `pq_only`.
- Go (`v2.VerifySignedBundleV2`) and Rust SDKs: each artifact's `composite_sig` is verified the
  same way (V2-8), and signer keys are looked up by `kid` (V2-6), the bundle signer in the
  passport `keys` and the RPR `binding_keys`. They used to take the passport's Ed25519 and
  ML-DSA-65 keys by algorithm, so they rejected bundles signed with the principal's keys and
  reported a bundle whose passport listed no Ed25519 key as verified, with a warning, without
  checking its signature.
- TypeScript, Go and Rust SDKs: in every composite signature, in every verification mode, the
  classical slot must hold Ed25519 and the PQ slot ML-DSA-65 or SLH-DSA-192f, from a key whose
  `alg` is the same. Go also rejects a bundle whose RPR, passport, intent or policy decision is
  null or not an object, where it skipped every check on that artifact, and TypeScript returns
  `verified: false` for such a bundle instead of throwing.
- Security tier (spec §14.2): the Go SDK and the `@dcp-ai/wasm` binding (`wasm_compute_security_tier`)
  matched `payment`/`transfer`, `financial`, `health`, `legal` and `biometric`, which the intent schema
  does not allow, so schema-valid `initiate_payment`, `financial_data` and `health_data` intents were
  `routine` there and `elevated` in the TypeScript, Python and Rust SDKs. All four SDKs and the binding
  now compute the same tier, checked by the new `security_tier` vectors in
  `tests/interop/v2/interop_vectors.json`.
- Verification server: `resolved_tier` in `POST /verify` and `POST /v2/bundle/verify`, and the tier
  check of `/v2/bundle/verify`, took `intent.security_tier` as given, so an agent that declared
  `routine` lowered its own tier, and read `risk_score` from the intent, which the schema does not
  allow. They now use the §14.2 rule (`lib/security-tier.js`): `risk_score` from the bundle's policy
  decision, `estimated_impact`, unknown values to `elevated`, and an explicit tier that can only
  raise the result. `/v2/intent/declare` computes `resolved_tier` the same way.
- OpenClaw integration: `dcp_verify_bundle` and `dcp_log_action` used `intent.security_tier` as given
  (`security_tier ?? computeSecurityTier(intent)`), so a declared tier could lower the computed one,
  and passed no policy decision. The explicit tier now only raises the tier. The policy decision is
  passed too, so `risk_score` counts once `@dcp-ai/sdk` reads it (the release after 2.1.2).
- Denial of service in the reference services, whose state lives in memory and does not survive a
  restart:
  - Verification server: registrations are rate limited per client (`REGISTRATIONS_PER_HOUR`,
    default 20 per hour), rotation keeps only an agent's 4 most recent retired keys, and only
    `created_at` is stored from a registered passport. One agent rotating over and over, or a
    flood of registrations, filled the 10,000-key registry (507 until a restart), and every
    stored signed passport could take up to 1 MB. Dropped keys stay revoked as tombstones and can
    never be registered again, and an agent can register at most `MAX_KEYS_PER_AGENT` keys (64)
    over its lifetime. A rotation drops a retired key before the cap check, so it still fits in a
    full registry. The key-family check on re-registration no longer rescans the registry
    quadratically.
  - Transparency log: `POST /gossip/exchange` only accepts a well-formed tree head signed by a
    pinned peer, in a body of at most 16 KB, and keeps the last 100 distinct alerts, so a
    replayed tree head cannot push older ones out. Polled tree heads must verify under the peer's
    pinned key, and a poll reads at most 16 KB, times out after one interval and never overlaps
    the previous one. Before, anyone could fill the alerts list with 1 MB strings, no peer tree
    head was ever verified, and a hanging peer stacked polls.
  - Revocation service: `POST /v2/register` is rate limited per client and capped at
    `MAX_AGENTS` (default 10,000), and stored fields are bounded, so a flood of registrations or
    oversized records can no longer run it out of memory and wipe every revocation.
- Verification server and revocation service: registering a new `agent_id` needs the operator
  token. A passport is only self-signed, so anyone could register a victim's `agent_id` first,
  with their own keys and token, then emergency-revoke it or lock the real agent out with 409.
  Every restart reopened every `agent_id` to this. `GET /v2/check/kid/:kid` answers 404
  (`registered: false`) for a kid it never registered, instead of the verdict of whatever agent
  the caller named in `?agent_id=`.
- Verification server and revocation service: public keys and signatures must be the canonical
  base64 of exactly their algorithm's size, and the V2 schemas restrict `public_key_b64` and
  `sig_b64` to the base64 alphabet and cap their length. Lenient decoders skipped whitespace, so
  an ML-DSA key padded with 900 KB of spaces registered and was served back, and padded
  signatures were stored and published by `/v2/list`.
- TypeScript SDK `verifySignedBundleV2` enforces the security tier (spec §14.3): it verifies against
  the stricter of the policy mode and the mode of the tier computed from the signed intent and
  policy decision, and reports it in `details.resolved_tier`. Before, the mode came only from the
  agent's own `passport.risk_tier`, so under `DEFAULT_VERIFIER_POLICY` a passport declaring
  `risk_tier: "low"` got `classical_only` even for a payment intent.
- TypeScript SDK: `AdaptiveRateLimiter.check`, `generateSessionExpiry` and `VerificationCache.set`
  count an unknown tier name, or a prototype key such as `constructor`, as `elevated`. The rate
  limiter gave every made-up name its own bucket, `generateSessionExpiry` threw on `constructor`,
  and the cache never expired such entries.
- OpenClaw integration: `dcp_declare_intent` computed the tier it signs into the intent and the
  policy decision before scoring the intent. It now passes the risk score, which counts once
  `@dcp-ai/sdk` reads it (the release after 2.1.2).
- Go (`v2.VerifySignedBundleV2`), Rust (`v2::verify_bundle::verify_signed_bundle_v2` and the
  `wasm_verify_signed_bundle_v2` binding behind `verifyBundle` in `@dcp-ai/wasm`) and Python
  (`verify_signed_bundle_v2`) verifiers enforce the security tier like the TypeScript one: the mode is
  the stricter of the policy mode and the tier's mode, applied to the bundle signature and to each
  artifact signature; an unknown policy mode fails closed; and the result reports the tier and the
  mode. The Go and Rust verifiers had no verifier policy and accepted `classical_only` signatures for
  any intent.
- Python SDK `verify_signed_bundle_v2`: in every composite signature, in every mode, the classical
  slot must hold Ed25519 and the PQ slot ML-DSA-65 or SLH-DSA-192f, from a key whose `alg` is the
  same, as in the TypeScript, Go and Rust SDKs. Under `pq_only` it accepted ML-DSA-65 in the
  classical slot.
- Go and Rust SDKs: a composite signature must carry its `pq` member, `null` for `classical_only`
  (`schemas/v2/composite_signature.schema.json`). They decoded an absent `pq` like `null` and
  verified such a `classical_only` signature, which the TypeScript and Python verifiers reject.
  `bundle_vectors.json` pins it with `classical_only_bundle_signature_without_pq`.
- Go and Rust V2 verifiers tie the audit trail to the signed manifest, as the TypeScript and Python
  ones do: they recompute `audit_merkle_root`, check `audit_count`, and require the chain to start at
  `GENESIS`. Before, anyone could replace the audit entries of a validly signed bundle with a
  fabricated, self-consistent chain, and both still reported it as verified.
- Go and Rust V2 verifiers fail closed when a manifest check cannot run: a missing artifact hash
  such as `rpr_hash`, or a payload that is missing or cannot be canonicalized, is an error instead of
  a skipped check.
- Go and Rust V2 verifiers check each artifact's `payload_hash` against its payload, as the
  TypeScript and Python ones do; they ignored it.
- Go and Rust V2 verifiers reject a bundle whose `manifest.session_expires_at` has passed, so an
  expired session can no longer be replayed against them. The `@dcp-ai/wasm` verifier reads the
  clock from JavaScript, since `SystemTime::now()` panics on `wasm32-unknown-unknown`.
- Rust SDK: `is_session_expired` compared RFC 3339 strings with the UTC clock lexicographically,
  so a timestamp with an offset was misjudged by up to 14 hours: a session ending in an hour,
  written `-05:00`, counted as expired, and one that ended an hour ago, written `+05:00`, as still
  valid. It now parses the timestamp (`parse_rfc3339_millis`) and compares instants, for session
  and key expiry and in the advisory helpers.
- Expiry timestamps in all four verifiers: a `session_expires_at` or key `expires_at` that is
  present but is not an RFC 3339 timestamp with a `Z` or `±hh:mm` offset is rejected; absent or
  `null` still means no expiry. TypeScript accepted anything `Date` could not parse (`"n/a"`) or
  parsed leniently (`"2099-12-31"`), and skipped an empty `session_expires_at`; Rust accepted
  `"n/a"`; Go skipped a non-string key `expires_at`; Python raised. `isSessionExpired` and
  `is_session_expired` count a malformed value as expired.
- Key validity covers every key that can sign. All four verifiers reject a revoked or expired key in
  the principal's RPR `binding_keys`, which sign the RPR and may sign the bundle; TypeScript and
  Python checked only the passport keys. The Go and Rust verifiers checked no key status at all and
  now reject revoked or expired passport keys too.
- All four verifiers reject a key whose `status` is `expired`, like `revoked`. The key entry schema
  allows `expired`, but only `revoked` was checked, so a key marked expired with no `expires_at`
  still signed.
- An empty audit trail must have the Merkle root `sha256:` followed by 64 zeros, which the Go and
  Rust builders already wrote. All four verifiers skipped `audit_merkle_root` when a bundle had no
  audit entries, so it could hold any value.

### Changed (breaking)

- Verification server (`POST /v2/passport/register`) and revocation service (`POST /v2/register`):
  a new `agent_id` needs `Authorization: Bearer $OPERATOR_TOKEN` (401 otherwise); re-registering
  stays self-service. The revocation service's `GET /v2/check/kid/:kid` ignores `?agent_id=` and
  returns 404 for unregistered kids.
- Verification server: an agent can register at most `MAX_KEYS_PER_AGENT` keys (default 64) over
  its lifetime; further rotations get 409, and the agent has to register a new `agent_id`.
- Schemas: `key_entry.public_key_b64` and `composite_signature` `sig_b64` must match
  `^[A-Za-z0-9+/]+={0,2}$` and are capped at 3,456 and 66,476 characters.
- Transparency log: each `GOSSIP_PEERS` entry is `<url>#<base64 Ed25519 public key>`. Tree heads
  from peers without a pinned key are ignored, and `/gossip/exchange` rejects them (403); the
  Docker Compose logs only gossip once their keys are set (see `docker/README.md`).
- Go SDK: `BundleBuildInput` takes signed artifacts (`SignedPayload`, see `v2.SignPayload`) and
  `[]AuditEventV2` audit entries. `BuildBundleV2` wrapped unsigned payloads, which verifiers now
  reject (V2-8), and filled the bundle with empty audit entries.
- WASM (`wasm_build_bundle`, and `buildBundle` in `@dcp-ai/wasm`): each artifact is a
  `SignedPayload` from `wasm_sign_payload` / `signPayload`, not a raw payload. Bundles built from
  raw payloads carried no artifact signatures and no longer verify.
- Revocation service: `POST /v2/register-emergency-token` and `POST /v2/register-key-expiry` were
  removed in favour of `POST /v2/register`. V1 `/revoke` needs an agent registered there, which
  takes a hybrid (Ed25519 + ML-DSA-65 or SLH-DSA-192f) passport signature, so Ed25519-only (V1)
  agents can no longer publish revocations. A revoked agent can no longer be revoked again (409).
- Verification server and revocation service: re-registering an `agent_id` (for example to replace
  the emergency revocation token) needs a passport whose `created_at` is newer than the registered
  one, signed by all of the agent's active keys; a passport without a token keeps the registered
  one. An agent that has lost every active key of a family (classical or PQ) cannot re-register:
  recovery goes through the emergency revocation token or the operator.
- Transparency log: leaf hashes, roots and inclusion proofs change with the RFC 6962 prefixes, and
  STH `signature` / `public_key` are now base64 Ed25519. `/add` only accepts `sha256:<64 hex>`
  hashes, and the anchor's `/anchor` 64 hex characters with an optional `sha256:` prefix.
- Verification server: `/v2/keys/rotate` requires `authorization_sig` and `timestamp`
  (`KeyRotationRecord`). `dcp rotate-key` and `dcp keys certify` still send a simulated proof of
  possession, which the server now rejects.
- Python SDK: SLH-DSA-192f now implements FIPS 205 (pure SLH-DSA, empty context), like the
  TypeScript, Go and Rust SDKs. It was built on PQClean's pre-standard SPHINCS+, which signs the
  bare message instead of `0x00 || 0x00 || message`, so SLH-DSA signatures did not verify across
  SDKs in either direction. Signatures made by `SlhDsa192fProvider` in `dcp-ai` 2.8.2 and earlier
  no longer verify.
- Python SDK: requires `pqcrypto>=1.0,<2`, now used for ML-DSA-65, SLH-DSA-192f and ML-KEM-768,
  instead of the `<1.0` cap of 2.8.2 (`pqcrypto` 1.0 changed its API and dropped SPHINCS+).
  `dcp_ai.providers` no longer swallows an `ImportError`, and the PQ interop tests no longer skip
  when a provider is missing.
- Python SDK: `VerifierPolicy` rejects unknown fields instead of dropping them, and gains the
  fields it was missing (`allow_classical_fallback_disable`, `warn_classical_only_deprecated`,
  `advisory_rejected_algs`, `require_session_expiry`, `max_session_duration_seconds`,
  `require_audience_binding`, `verifier_id`). Before, `VerifierPolicy(require_audience_binding=True,
  verifier_id=...)` silently lost both fields. In `verify_signed_bundle_v2`, a dict policy is validated as a
  `VerifierPolicy` (unknown keys raise), and fields it leaves out take the model's defaults
  (`hybrid_required` for every risk tier), not the default policy's `low` → `classical_only`. Only
  `risk_overrides=None` makes `default_mode` apply to every tier.
- Blinding requires `pii_salt`, in all four SDKs. `blindRpr` (TypeScript) and `blind_rpr` (Python,
  `ValueError`) throw, and `BlindRPR` (Go) and `blind_rpr` (Rust) return an error, when the full RPR
  has no `pii_salt` or it is not 64 lowercase hex characters. Set it with the new helper before
  signing the RPR: an RPR signed without one has to be re-signed before it can be blinded.
- Blinded RPR verification rejects a full RPR whose `pii_salt` is present but is not a string of
  64 lowercase hex characters, in all four SDKs. Before, a record blinded elsewhere with an empty or
  short salt verified with no warning, while unsalted records were flagged.
- Blinded RPR verification results: `verify_blinded_rpr` (Python) returns a new `warnings` key
  and Go's `BlindedRprCheck` has a new `Warnings` field, so code that compares whole results or
  builds `BlindedRprCheck` with unkeyed literals must change.
- `schemas/v2/responsible_principal_record.schema.json` accepts `pii_salt`. The schema has
  `additionalProperties: false`, so verifiers that validate against the previous schema reject
  RPRs that carry a salt: update verifiers before producers start setting it.
- Rust SDK: `ResponsiblePrincipalRecordV2` has a new public field, `pii_salt: Option<String>`, so
  struct literals must set it.
- Security tier computation (spec §14.2), all SDKs: `risk_score` is read from the bundle's policy
  decision, never from the intent (the intent schema does not allow it, so the tier was never
  `standard` for a valid intent). `estimated_impact` `medium` raises the tier to `standard` and `high`
  to `elevated`; a missing, mistyped or unknown `action_type`, `estimated_impact` or `data_classes`
  value gives at least `elevated`; an explicit `intent.security_tier` can only raise the result.
  - TypeScript: `computeSecurityTier(intent, policyDecision?)`.
  - Python: `compute_security_tier(intent, policy_decision=None)`; `compute_security_tier({})` is now
    `elevated`. The LangChain and CrewAI integrations use it instead of their own copies.
  - Go: `SecurityTierInput` gains `EstimatedImpact` and `SecurityTier`, and its zero value (or nil
    `DataClasses`) is now `elevated`. `v2.SecurityTierInputFromPayloads(intent, policyDecision)` builds
    the input from decoded payloads.
  - Rust: `compute_security_tier(intent, policy_decision: Option<&Value>)`. `wasm_compute_security_tier`
    and `computeSecurityTier` in `@dcp-ai/wasm` take an optional policy decision.
- Security tier computation, all SDKs and the reference server: a policy decision `risk_score` that
  is missing or not an integer from 0 to 1000 counts as unknown, so the tier is at least `elevated`,
  like an unknown intent value. A non-numeric value used to count as 0, and other numbers were
  compared as they were, so `-1` gave `routine` and `1e30` gave `maximum` (now `elevated`, with the
  same `hybrid_required` mode). With no policy decision the score is still 0. In Go,
  `SecurityTierInputFromPayloads` sets `RiskScore` to -1 for such a value, and `ComputeSecurityTier`
  treats any `RiskScore` outside 0..1000 as unknown.
- TypeScript SDK `verifySignedBundleV2`: bundles that pass today with a `classical_only` signature
  are rejected when their intent is sensitive: `initiate_payment`, `pii`, `financial_data`,
  `health_data`, `credentials` or `children_data`, `estimated_impact: "high"`, a policy decision
  `risk_score` of 500 or more, or a value outside the intent schema. Sign them with a hybrid
  (`pq_over_classical`) signature. The root verifier (`lib/verify.js`, `dcp verify-bundle`, the
  server) gets this with the next `@dcp-ai/sdk` release.
- Go, Rust and Python verifiers reject the same `classical_only` bundles. Go `VerifySignedBundleV2`
  and Rust `verify_signed_bundle_v2` apply the TypeScript `DEFAULT_VERIFIER_POLICY` instead of no
  policy; `wasm_verify_signed_bundle_v2` takes an optional policy JSON (a `VerifierPolicy`) and,
  with one, rejects V1 bundles. Their policy may differ from the default only in `default_mode`,
  `risk_overrides` and the Phase 3 fields (`advisory_rejected_algs`, `warn_classical_only_deprecated`,
  `allow_classical_fallback_disable`, enforced as in TypeScript): any other change, or an unknown
  field in the Rust `VerifierPolicy` JSON, fails verification instead of being ignored.
- Python SDK `verify_signed_bundle_v2`: errors and warnings about the bundle signature start with
  `bundle: `, a null or non-object artifact is reported as `<name>: not a SignedPayload object`, and
  an unknown policy mode fails with `Unknown verification mode in verifier policy` before any
  signature is checked, as in TypeScript.

### Added

- `generatePiiSalt` (TypeScript), `generate_pii_salt` (Python, Rust) and `GeneratePIISalt` (Go).
  The RPR types of all four SDKs, `schemas/v2/responsible_principal_record.schema.json` and
  `api/proto/dcp.proto` carry `pii_salt`. Python's `ResponsiblePrincipalRecordV2` leaves an unset
  `pii_salt` out when serialized, since the schema has no null for it.
- Legacy unsalted blinded RPRs still verify, with a deprecation warning: the results of
  `verifyBlindedRpr` (TypeScript), `verify_blinded_rpr` (Python) and `VerifyBlindedRPR` (Go) carry
  a `warnings` list. Rust's `BlindedRprCheck` keeps its two fields, because a new public field
  would break callers that build or destructure it; there, a missing or null `pii_salt` in the
  full RPR marks a legacy record.
- `@dcp-ai/openclaw`: `dcp_identity_setup` signs its RPR with a `pii_salt`, so the record can be
  blinded later without re-signing.
- Revocation service: `REVOCATION_STATE_PATH` keeps registrations and revocations in a file
  (default: memory only). Writes are appended as fsynced JSON lines, and the file is replayed and
  compacted through an atomic rename at start; the service refuses to start if the path is not
  writable or the file is over 512 MB. The Docker Compose stack sets it, on a volume.
- Verification server: `MAX_REGISTERED_KEYS` and `MAX_KEYS_PER_AGENT` size the key registry.
- `effectiveVerificationMode` (TS), `effective_verification_mode` (Python, Rust) and
  `EffectiveVerificationMode` (Go): the stricter of a policy mode and a tier's mode, with `pq_only`
  unchanged (spec §14.3). Shared vectors in `security_tier.effective_mode`.
- Go SDK: `v2.VerifySignedBundleV2WithPolicy(registry, json, policy)` and `v2.DefaultVerifierPolicy()`.
  Rust SDK: `verify_signed_bundle_v2_with_policy` and `impl Default for VerifierPolicy` (the
  TypeScript default policy). The Go and Rust `VerifierPolicy` gain the Phase 3 fields of
  `schemas/v2/verifier_policy.schema.json`, so the TypeScript `DEFAULT_VERIFIER_POLICY` decodes into
  them as is. `@dcp-ai/wasm`: `verifyBundle(signedBundle, policy?)` and the `VerifierPolicy` type.
  The Python result's `details` gains `resolved_tier`.
- `tests/interop/v2/bundle_vectors.json`: `must_reject_bundles`, classical-only bundles with
  sensitive intents from a low-risk passport that every verifier must reject in every mode, and a
  classical-only routine control with its expected verdict per mode. The TS, Go, Rust and Python
  tests run them, and Python now runs the whole file. `default_verifier_policy` carries the
  TypeScript `DEFAULT_VERIFIER_POLICY`, which every SDK must accept as a policy.
- `tests/interop/v2/bundle_vectors.json`: rejection cases for a wrong `payload_hash`, replaced or
  truncated audit entries, an audit chain that does not start at `GENESIS`, a manifest without
  `rpr_hash`, an expired session, and revoked or expired passport and binding keys.
- `@dcp-ai/wasm`: `npm test` runs `verifyBundle` from the built package over
  `tests/interop/v2/bundle_vectors.json` in Node, and CI runs it. It used to only type-check, and
  the Rust wasm32 tests are only compiled, so the wasm verifier never ran in CI.
- `tests/interop/v2/interop_vectors.json` `rfc3339`: the instant of RFC 3339 timestamps with
  offsets and fractions, and the malformed values every verifier rejects. `bundle_vectors.json`
  adds malformed and offset expiries, and its signed bundle carries far-future expiries written
  with offsets. TypeScript `parseRfc3339`, Python `parse_rfc3339` and Rust `parse_rfc3339_millis`
  are the parsers the verifiers use.
- TypeScript SDK: `blindRpr`, `verifyBlindedRpr`, `isBlindedRpr` and `computePiiHash` are exported
  from the package entry point. They were implemented but unreachable from `@dcp-ai/sdk` 2.1.2 and
  earlier; Python, Go and Rust already exported them.
- `lib/verify.js` exports `verifyCompositeSig` (a composite signature over a payload, with signer
  keys looked up by derived kid) and its `v2Registry`; `lib/http.js` holds the body parsing,
  client-IP and operator-token helpers shared by `server/` and `services/`. The anchor and
  transparency-log services have `node:test` suites, run in CI with the existing ones.
- Rust SDK: the V2 bundle verifier moved out of the `wasm` feature into
  `dcp_ai::v2::verify_bundle::verify_signed_bundle_v2`, so native builds and `cargo test` run it;
  `wasm_verify_signed_bundle_v2` delegates to it.
- `tests/interop/v2/bundle_vectors.json`: a signed bundle that every V2 verifier must accept, and
  mutations (forged bundle PQ signature, forged or misattributed artifact signatures, algorithms in
  the wrong slot, null or non-object artifacts) after which it must reject it with an error naming
  the bundle or artifact, checked by the TypeScript, Go and Rust suites. Regenerate with
  `sdks/typescript/src/__tests__/generate-bundle-vectors.ts`.
- Go SDK: `v2.SignPayload` signs an artifact into a `SignedPayload`: a composite signature, or a
  classical-only one when no PQ key is given.
- Python SDK: `MlKem768Provider` (FIPS 203), the ML-KEM-768 primitive the other SDKs already had.
  The Python DCP-04 handshake does not run the X25519 + ML-KEM-768 hybrid key exchange yet.
- Python SDK: V2 bundles. `BundleBuilderV2`, `sign_bundle_v2`, `sign_bundle_v2_classical_only`,
  `verify_signed_bundle_v2`, `DEFAULT_VERIFIER_POLICY` and `PQ_ONLY_VERIFIER_POLICY` port the
  TypeScript `builder-v2.ts`, `signer-v2.ts` and `verify-v2.ts`. The verifier also checks each
  artifact's composite signature (VERIFICATION.md V2-8), rejects a present but invalid PQ signature
  in every mode (V2-7) and fails closed on an unknown verification mode. Unlike the TypeScript
  verifier, it binds the bundle's PQ checkpoints to the manifest's `pq_checkpoints` IDs, and in
  the `max_session_duration_seconds` check it clamps the unsigned `signature.created_at` to the
  verification time: a rewritten value can shorten that check down to the session's remaining
  lifetime, not to zero. Closing it needs a signed session start, which the manifest does not
  carry. Checkpoint contents (V2-12) and `audit_merkle_root_secondary` are still not verified.
- `tests/nist-kat/ml-kem-768` and `tests/nist-kat/slh-dsa-192f`: NIST ACVP vectors (ML-KEM-768
  decapsulation and key checks, SLH-DSA-SHA2-192f signature verification).
- `tests/interop/v2/cross_sdk_vectors.json`: SLH-DSA-192f, ML-KEM-768 and signed V2 bundle vectors
  produced by the TypeScript and Python SDKs, each verified by the other.

### Fixed

- The V2 conformance examples (`scripts/generate-v2-examples.js`) use an opaque `human_id` instead
  of one derived from the legal name, which §12.1 now forbids, and their RPR carries a `pii_salt`.
- Python SDK: `BundleManifest.pq_checkpoints` holds checkpoint IDs, as in
  `schemas/v2/bundle_manifest.schema.json`, and the model gains `session_expires_at` and
  `intended_verifier`.

### Documentation

- `spec/DCP-AI-v2.0.md` §12.1 specifies the salted commitment, the private salt disclosed only with
  the full RPR, erasure by deleting the full RPR, an opaque `human_id` that MUST NOT contain or be
  derived from PII, and the deprecation of unsalted commitments.
- `spec/CANONICALIZATION_PROFILE.md`, `spec/DCP-AI-v2.0.md`, the WASM SDK README (all languages),
  `docs/NIST_CONFORMITY.md` and the TypeScript, Python and Rust canonicalizer comments describe
  `dcp-jcs-v1` as based on RFC 8785, not a strict subset of it or plain RFC 8785: Rule 1 orders keys
  by code point, RFC 8785 by UTF-16 code units. The profile is unchanged.
- The TypeScript SDK README (all languages) and `docs/API_REFERENCE.md` list the real signatures of
  the composite-signature, bundle, presentation, PQ checkpoint, A2A, error, emergency revocation,
  key recovery, hashing and CBOR functions.
- `docs/API_REFERENCE.md`: the V2 verification pipeline lists the per-artifact signature checks,
  and the known-limitations note on V2-7 and V2-8 now applies only to `@dcp-ai/sdk` 2.1.2 and
  earlier.
- The Go and WASM SDK READMEs (all languages) and `docs/MIGRATION_V1_V2.md` sign each artifact
  before building the bundle, and list the signing keys in the passport and the RPR.
- `spec/DCP-AI-v2.0.md` §14.2 describes the tier computation above, §14.3 and §14.4 describe
  `resolved_tier` as informational (§14.2 does not read it), and `spec/VERIFICATION.md` computes
  the tier as in §14.2. The SDK READMEs (all languages), `docs/API_REFERENCE.md`, the
  quickstart, migration and agent-creation guides and `sdks/wasm/example.html` pass the policy
  decision to the tier function and use the intent schema's values.
- `spec/VERIFICATION.md` V2-7 and `spec/DCP-AI-v2.0.md` §7.1 state that a PQ signature that is
  present must verify in every mode, as the verifiers already do. `docs/API_REFERENCE.md` documents
  `details.resolved_tier` and the tier-aware mode of `verifySignedBundleV2`, and the TypeScript SDK
  README (all languages) describes it.
- `docs/MIGRATION_V1_V2.md` §6.3 no longer shows a `dcp migrate-check` command, which the CLI does
  not have, or a `risk_score` on the intent; it validates migrated bundles with
  `dcp verify-bundle --policy hybrid_required`.
- `spec/DCP-AI-v2.0.md` §14.3 makes tier enforcement a MUST for V2 verifiers (§20.1): the mode is the
  stricter of the policy mode and the tier's mode. `spec/VERIFICATION.md` computes the tier and the
  effective mode in Step V2-9 and enforces the policy with it in Step V2-10, where the tier check
  used to be optional. `docs/OPERATOR_GUIDE.md` and `docs/SECURITY_MODEL.md` describe the tier-aware
  mode, and the Go, Python, Rust and WASM SDK READMEs (all languages) describe the verifier policy.
- Spec §18 (verification pipeline), `docs/OPERATOR_GUIDE.md` and the migration guide's step 8
  describe tier enforcement as the verifiers implement it. The operator guide no longer says that
  the maximum tier verifies PQ checkpoints, which no verifier does yet (V2-12), and says what the
  reference server enforces until its `@dcp-ai/sdk` dependency is bumped.
- `spec/VERIFICATION.md` V2-3, V2-4 and V2-13 spell out these checks: `payload_hash`, fail-closed
  manifest hashes, the audit trail tied to the manifest, session expiry, and the validity of the
  RPR `binding_keys`. `docs/API_REFERENCE.md` lists the binding keys in the key validity step.

## [2.9.0] - 2026-10-21

### Package versions

- `dcp-ai` (PyPI) 2.8.1 → 2.8.2: fixes only.
- `@dcp-ai/sdk` (npm) 2.1.1 → 2.1.2: fixes only.
- `github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2` v2.8.1 → v2.9.0: adds `v2.MarshalCanonical`.
- `dcp-ai` (crates.io) 2.8.1 → 2.9.0: OpenTelemetry 0.32, breaking for the optional `otlp`
  feature (see "Changed (breaking)").
- Unchanged: `@dcp-ai/wasm` 2.0.0, `@dcp-ai/cli` 2.0.0 and the integration packages.

### Security

- The reference verifier (`lib/verify.js`), `dcp verify-bundle` and the verification server now
  verify normative V2 bundles (`schemas/v2/signed_bundle.schema.json`) by delegating to
  `verifySignedBundleV2` from `@dcp-ai/sdk`, after JSON Schema validation. Before, bundles produced
  by any SDK were rejected as "Invalid signed bundle format", `dcp verify-bundle` printed
  `V2 BUNDLE STRUCTURE VALID` (exit 0) for forged bundles, and the server only checked structure.
  The pre-normative envelope (top-level `dcp_version` / `bundle_manifest`) is rejected. The server
  verifies against its advertised `VERIFIER_POLICY` (mode, accepted and advisory-rejected
  algorithms), and a public-key pin is refused in `pq_only` mode, which skips the classical signer.
- `dcp sign-bundle --composite` emits a normative `SignedBundleV2`; the ML-DSA-65 kid used to be
  derived from a hash of the secret key. `tools/bundle_sign.js --v2` was removed.
- Revocation service: one emergency revocation no longer reports every kid of every agent as
  revoked (`GET /v2/check/kid/:kid` now takes `?agent_id=`), and malformed percent-encoding returns
  400 instead of crashing the process.
### Changed (breaking)

- `lib/verify.js` (the root package `main`): `verifySignedBundle` is now `async` and takes a
  fourth `options` argument (`{ policy, mode }`); results always carry an `errors` array. The
  `verify-bundle` composite GitHub Action, `bin/dcp.js`, `server/` and `tools/bundle_verify.js`
  were updated. `tools/bundle_verify.js` no longer takes a PQ public key argument.
- Rust SDK, optional `otlp` feature: OpenTelemetry 0.24 → 0.32.
  - `OtlpHandles.tracer_provider` is now `SdkTracerProvider` and `OtlpHandles.tracer` is
    `SdkTracer`, following the upstream renames.
  - The feature no longer pulls in `tokio`: the bridge exports from the SDK's background threads
    over the blocking `reqwest` client.
  - Errors prefixed `tracer install:` now read `trace exporter:`.

### Added

- Go SDK: `v2.MarshalCanonical(obj)`, the `dcp-jcs-v1` encoder without the integer-only rule. The
  V1 `Canonicalize` and the proof-of-possession encoder now use it.

### Fixed

- Go SDK: canonicalization no longer escapes `<`, `>`, `&` or U+2028/U+2029 and emits `-0` as `0`
  (`dcp-jcs-v1` Rules 3 and 4) in the V2, proof-of-possession and V1 paths.
- TypeScript SDK: object keys are sorted by Unicode code point (Rule 1), not UTF-16 code units.
- Python SDK: `pqcrypto` is capped below 1.0. The 1.0 release removed the `pqcrypto.sign.ml_dsa_*`
  modules, so fresh installs of `dcp-ai` 2.8.1 fail to import the ML-DSA-65 provider.
- `tests/interop/v2/interop_vectors.json`: edge-case vectors for negative zero, HTML characters,
  U+2028/U+2029, control-character escapes and astral-plane key ordering.
- `tools/conformance.js`: the `edge_cases` entry no longer passes vacuously, the never-executed
  domain-separation block was removed, and V2 signed bundles (valid, tampered, forged, PQ-stripped,
  key-pinned, legacy) are checked against the reference verifier.

### Dependencies

- All 95 open Dependabot alerts are closed (11 critical, 54 high). #22 superseded the 15 Dependabot
  PRs (#5–#21); #24 bumped grpc.
- TypeScript SDK, `@dcp-ai/express`, `@dcp-ai/openclaw` (development):
  - vitest and `@vitest/coverage-v8` 4.1.12, bumped together.
  - vite 7.3.7, pinned through `overrides`.
  - postcss 8.5.31, nanoid 3.3.20, source-map-js 1.2.2, esbuild 0.28.2, fast-uri 3.1.9.
  - Express runtime lockfile: proxy-addr 2.0.8, qs 6.16.1, body-parser 2.3.0.
- Root harness: fast-uri 3.1.9, and the new `@dcp-ai/sdk` dependency.
- Go SDK: `golang.org/x/crypto` v0.55.0, `golang.org/x/net` v0.58.0, `google.golang.org/grpc`
  v1.83.2, `go.opentelemetry.io/otel/*` v1.46.0.
- Rust SDK: opentelemetry, opentelemetry_sdk and opentelemetry-otlp 0.32. `opentelemetry_sdk`
  0.32.1 fixes unbounded memory allocation in W3C Baggage propagation.
- CI:
  - New integration test job for express and openclaw.
  - The Rust job builds and tests `--features otlp`.
  - The Go job reads its version from `go.mod`.
  - The generated V2 bundle is verified with the CLI.
  - The server and revocation tests run.

### Documentation

- `spec/VERIFICATION.md`:
  - The V2 checklist now points at `schemas/v2/signed_bundle.schema.json` (the cited `*_v2` schemas never existed).
  - The non-existent `independent` binding was removed.
  - The reference implementation is named.
- `spec/CANONICALIZATION_PROFILE.md` §3 gained rows for string escaping and code-point key order. This clarifies Rules 1 and 3; the profile is unchanged.
- The server, operator, migration, API reference, CI and bundle docs now describe the real V2 verification, the actual CLI syntax and the SDK APIs that exist:
  - The migration guide's API tables named several functions that do not exist.
  - The server README showed the pre-normative envelope.
- The Python SDK README (all languages) no longer claims ML-KEM-768 or V2 bundle support, and the CrewAI quickstart flags its V2 snippet as planned API.
- Translations and project docs:
  - 11 integrations including Agno; canonicalization profile and Agno quickstart links.
  - Rust install snippets for this release and Go `@latest` pins.
  - Per-package supported versions in `SECURITY.md`, and the v2.8.x and v2.9.0 releases in `ROADMAP.md`.
  - The Zenodo concept DOI in `CITATION.cff`.

## [2.8.1] - 2026-04-26

### Wired the `canonicalization_profile` field across the four SDKs

`v2.8.0` declared the `canonicalization_profile` field in
`schemas/v2/bundle_manifest.schema.json` and described it in
`spec/CANONICALIZATION_PROFILE.md` § 4, but no SDK actually wrote or
read the field — the typed `BundleManifest` structures shipped without
it, and verifiers ignored it. `v2.8.1` closes that gap end-to-end.

- **TypeScript (`@dcp-ai/sdk` 2.1.0 → 2.1.1)** — `BundleManifest`
  interface in `sdks/typescript/src/types/v2.ts` gains
  `canonicalization_profile?: 'dcp-jcs-v1'`. `BundleBuilderV2.build()`
  in `sdks/typescript/src/bundle/builder-v2.ts` now emits
  `canonicalization_profile: "dcp-jcs-v1"` on every produced manifest.
  `verifyV2Bundle` in `sdks/typescript/src/core/verify-v2.ts` accepts
  an absent field (assumes `dcp-jcs-v1`), accepts `"dcp-jcs-v1"`
  explicitly, and rejects any other value with
  `"Unknown canonicalization_profile: <value>"`.
- **Python (`dcp-ai` 2.8.0 → 2.8.1)** — `BundleManifest` in
  `sdks/python/dcp_ai/v2/models.py` gains
  `canonicalization_profile: Literal["dcp-jcs-v1"] | None = "dcp-jcs-v1"`.
  Pydantic enforces unknown-value rejection at parse time; absence
  triggers the default value. No separate verifier change is needed
  because validation lives in the model.
- **Go (`sdks/go/v2.8.0` → `v2.8.1`)** — `BundleManifest` struct in
  `sdks/go/dcp/v2/types.go` gains `CanonicalizationProfile string` with
  `json:"canonicalization_profile,omitempty"`. `BuildBundleV2` in
  `sdks/go/dcp/v2/bundle_builder.go` sets it to `"dcp-jcs-v1"` on every
  produced manifest. `VerifySignedBundleV2` in
  `sdks/go/dcp/v2/verify_bundle.go` now rejects bundles whose manifest
  carries a `canonicalization_profile` value other than `"dcp-jcs-v1"`.
- **Rust (`dcp-ai` crates.io 2.8.0 → 2.8.1)** —
  `BundleManifest` in `sdks/rust/src/v2/types.rs` gains
  `pub canonicalization_profile: Option<String>` with
  `#[serde(skip_serializing_if = "Option::is_none")]`. `wasm_build_bundle`
  in `sdks/rust/src/lib.rs` sets `"canonicalization_profile":
  "dcp-jcs-v1"` on the manifest it emits.

### Spec & profile document

- `spec/DCP-AI-v2.0.md` § 9 (Bundle Manifest) now lists
  `canonicalization_profile` alongside the other manifest fields, with
  an inline note that an absent field MUST be assumed equivalent to
  `"dcp-jcs-v1"`.
- `spec/CANONICALIZATION_PROFILE.md` § 2 — Rule 6 (undefined / null
  handling) is rewritten as a cross-language table that explicitly
  lists how TypeScript, Python, Go, and Rust host values map onto the
  JSON wire format for both object slots and array slots.
- `spec/CANONICALIZATION_PROFILE.md` § 2 — new Rule 9 makes Unicode
  normalization (NFC, NFD, NFKC, NFKD) explicitly out of scope: the
  canonicalizer emits strings byte-for-byte as the host parser
  delivers them, and a future profile (`dcp-jcs-v2` or later) MAY pin
  a normalization form. RFC 8259 § 8.1 is referenced as the
  conventional choice (NFC) for application-layer normalisation.
- `spec/CANONICALIZATION_PROFILE.md` Rule 9 also pins the rationale
  for not shipping `NaN` / `±Infinity` interop fixtures: those values
  are not part of RFC 8259 wire format, so most parsers reject them
  before the canonicalizer is reached. Rejection is verified by
  per-SDK unit tests rather than shared fixtures.

### Behavioural compatibility

The new field is **additive and optional in serialization**:

- A `v2.8.1`-produced bundle carries `canonicalization_profile:
  "dcp-jcs-v1"` on its manifest. Older verifiers that don't know about
  the field will treat it as an unknown property — which is fine
  because the JSON Schema declares the field as `additionalProperties`-
  compatible (it lives among `properties` and is `optional`).
- A bundle produced by `v2.8.0` or earlier has no
  `canonicalization_profile` field. `v2.8.1` verifiers accept it: per
  `spec/CANONICALIZATION_PROFILE.md` § 4, an absent field MUST be
  assumed equivalent to `"dcp-jcs-v1"`.
- A bundle that carries `canonicalization_profile` with an unknown
  value (e.g. `"dcp-jcs-v2"`) is rejected by every `v2.8.1` SDK. This
  is the forward-compatibility hook for future profiles: a verifier
  that hasn't been updated to a new profile MUST refuse it rather than
  silently accept a manifest it cannot validate.

The bundle-level signature covers `canonical(manifest)`, so adding the
field changes the manifest hash of any newly-produced bundle relative
to one that would have been produced under `v2.8.0`. Bundles produced
under `v2.8.0` and earlier, and their stored signatures, remain valid
under `v2.8.1` verifiers.

### Versions bumped

- `dcp-ai` (PyPI) 2.8.0 → 2.8.1
- `dcp-ai` (crates.io) 2.8.0 → 2.8.1
- `github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2` v2.8.0 → v2.8.1
- `@dcp-ai/sdk` (npm) 2.1.0 → 2.1.1 — first TypeScript code change
  since 2.1.0 (the 2.8.0 release was a docstring-only edit)

## [2.8.0] - 2026-04-26

### Added — Canonicalization profile `dcp-jcs-v1`

A public crosswalk against another protocol surfaced three real
asymmetries in how the four SDKs canonicalised JSON: `1.0`/`1.00`
were rejected by Python and Rust but accepted by TypeScript and Go;
`1e2` was rejected by Rust alone; and `undefined` had no formal
treatment in the spec. The "RFC 8785 + integer-only" summary in
`spec/DCP-AI-v2.0.md` § 15 was correct as far as it went, but did not
pin the cases JCS leaves implementation-defined. This release closes
all of them.

- **New normative document**: [`spec/CANONICALIZATION_PROFILE.md`](spec/CANONICALIZATION_PROFILE.md)
  formalises profile `dcp-jcs-v1` with eight numbered rules, an
  edge-case acceptance table covering 22 inputs, an undefined-handling
  contract that documents the TypeScript-only asymmetry (omit in
  objects, serialize as `null` in arrays), and a versioning policy
  for future profiles.
- **Bundle manifest field**: `canonicalization_profile: "dcp-jcs-v1"`
  added to `schemas/v2/bundle_manifest.schema.json` as an optional
  field. Verifiers that encounter a bundle without it MUST assume
  `dcp-jcs-v1`. Future profiles will make the field required.
- **Python (`dcp-ai` 2.7.1 → 2.8.0)**: `assert_no_floats` now accepts
  floats whose value is a finite integer (`1.0`, `1e2`, `1.00`); they
  are normalised to integer form before `json.dumps`. Non-integer
  floats (`0.1`), `NaN`, and infinities remain rejected.
- **Rust (`dcp-ai` 2.7.0 → 2.8.0)**: `assert_no_floats` now accepts
  `Number(f64)` whose `fract()` is zero. New `format_number` helper
  in `canonical_recurse` emits integer-valued floats without decimal
  point or exponent, matching the other SDKs byte-for-byte.
- **Go (`sdks/go/v2.7.0` → `v2.8.0`)**: behaviour already aligned
  (`v != math.Trunc(v)` check). Version-bump only.
- **TypeScript (`@dcp-ai/sdk` stays 2.1.0)**: behaviour already
  aligned. Docstring in `sdks/typescript/src/core/canonicalize.ts`
  formalises the undefined-vs-null asymmetry.

### Added — interop edge-case fixtures

`tests/interop/v2/interop_vectors.json` now ships
`canonicalization.edge_cases` with 14 vectors covering null
preservation (with key, inside arrays), integer-valued floats,
trailing zeros, scientific notation, fractional rejection, non-finite
rejection, code-point key sorting (including `é`), nested nulls,
empty containers, deeply nested objects, and arrays with null. Each
SDK's interop test loads the same block and asserts byte-identical
output (or matching error) for every vector. CI runs all four in
parallel on every PR; divergence is a release blocker.

### Versions bumped

- `dcp-ai` (PyPI) 2.7.1 → 2.8.0
- `dcp-ai` (crates.io) 2.7.0 → 2.8.0
- `github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2` → v2.8.0
- `@dcp-ai/sdk` (npm) stays 2.1.0 — TypeScript already implemented
  the profile; this release adds the docstring formalisation only.

### Behavioural compatibility

Bundles produced by previous releases remain valid. The change is
**additive** for SDKs that previously rejected `1.0`/`1.00`/`1e2`:
inputs that used to throw `TypeError`/`Err` now succeed and produce
the same canonical output other SDKs were already producing. No
input that previously canonicalised successfully canonicalises
differently in 2.8.0.

## [2.7.1] - 2026-04-23 (Python only)

### Fixed

- `dcp-ai` (PyPI) 2.7.0 was missing `cryptography` as a hard dependency. The
  package is required by the DCP-04 A2A session layer introduced in 2.5.0
  for AES-256-GCM encryption. Fresh `pip install dcp-ai==2.7.0` installs did
  not pull `cryptography`, so three A2A session tests failed under a clean
  environment (`test_encrypt_decrypt_round_trip`, `test_tamper_ciphertext_rejected`,
  `test_session_id_mismatch`). 2.7.1 adds `cryptography>=41.0` to the wheel's
  required dependencies.

Rust (`dcp-ai` crates.io) and Go (`sdks/go/v2`) are unaffected and remain at
2.7.0 — the `cryptography` Python package only matters for the Python wheel.

## [2.7.0] - 2026-04-23

### Added — Canonical error codes + wire-format detection in PY / GO / RS

Ports the `DcpErrorCode` enum and accompanying `DcpError` / `DcpProtocolError`
machinery from TS to Python, Rust, and Go, plus the lightweight
`detect_wire_format` helper that routes an incoming byte stream to
"json" or "cbor" based on the first byte.

**Every SDK now agrees on the same 38 canonical error codes** covering:
schema errors (E001-E099), signature errors (E100-E199), hash/chain errors
(E200-E299), identity errors (E300-E399), policy errors (E400-E499),
session errors (E500-E599), A2A errors (E600-E699), rate limiting
(E700-E799), and internal errors (E900-E999). Each code carries a canonical
message + a `retryable` flag so clients can implement policy-matching
retry logic consistently across SDKs.

**Python (`dcp-ai` 2.6.0 -> 2.7.0)** — new `dcp_ai.v2.error_codes` module
with `DcpErrorCode` (str-enum), `DcpError` dataclass,
`DcpProtocolError` exception, `create_dcp_error`, `is_dcp_error`,
`detect_wire_format`, and `ERROR_DESCRIPTIONS` mapping.

**Rust (`dcp-ai` 2.6.0 -> 2.7.0)** — `dcp_ai::v2::error_codes` with the
`DcpErrorCode` enum (`Display` → the stable `DCP-E###` identifier),
`DcpError` struct, `create_dcp_error`, and `detect_wire_format`.

**Go (`sdks/go/v2.6.0 -> v2.7.0`)** — `v2.DcpErrorCode` typed-string with
37 `Err*` constants, `v2.DcpError` struct implementing the `error`
interface, `CreateDcpError`, `IsDcpError`, `DetectWireFormat`.

### CBOR encoder/decoder scope decision

The full CBOR encoder/decoder remains TypeScript-only in 2.x. Porting a
deterministic RFC 8949 implementation to three more SDKs is a substantial
project that deserves its own milestone; `detect_wire_format` is the
single helper every SDK needs today to route CBOR payloads to an
existing ecosystem library (e.g. `cbor2` in Python,
`github.com/fxamacker/cbor/v2` in Go, `ciborium` in Rust). A dedicated
v3.x release will add a canonical port.

### Test counts

- Python: 231/231 pass (unchanged; import surface verified)
- Rust: 152/152 pass (+5 new)
- Go: 115/115 pass (+8 new)

### Versions bumped

- `dcp-ai` (PyPI) 2.6.0 -> 2.7.0
- `dcp-ai` (crates.io) 2.6.0 -> 2.7.0
- `github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2` -> v2.7.0

## [2.6.0] - 2026-04-23

### Added — blinded RPR, multi-party auth, advisory helpers in Rust + Go

Ports three Python-exclusive features to Rust and Go, closing the gap
noted in the crosswalk where Python was ahead of the other non-TS SDKs.

- **Blinded RPR (Gap #2)**: `compute_pii_hash`, `blind_rpr`,
  `verify_blinded_rpr`, `is_blinded_rpr`.
- **Multi-Party Authorization (Gap #5)**: `verify_multi_party_authorization`
  + `MultiPartyPolicy` with the four default operation policies
  (`revoke_agent`, `rotate_org_key`, `change_jurisdiction`,
  `modify_recovery_config`).
- **Algorithm advisory helpers (Gap #4)**: `check_advisory`,
  `evaluate_advisories`, `apply_advisories_to_policy`,
  `build_algorithm_advisory`.

All three modules match the Python semantics: SHA-256 PII commitment,
M-of-N structural validation (crypto verification stays at the gateway),
and routing by action (`revoke` / `deprecate` / `warn`) with grace-period
handling.

Python (`dcp-ai` 2.5.0 -> 2.6.0): no code change, version bump only to
keep the SDK suite synchronised.

### Test counts

- Rust: 147/147 (+14 new)
- Go: 106/106 (+12 new)
- Python: 231/231 (unchanged)

## [2.5.0] - 2026-04-23

### Added — DCP-04 Agent-to-Agent protocol parity

Ports DCP-04 (Agent-to-Agent) scaffolding to the remaining SDKs.

**Python (`dcp-ai` 2.4.0 -> 2.5.0)** — full parity with TS including the
symmetric session layer (AES-256-GCM via the `cryptography` package).

- Discovery: `create_agent_directory`, `find_agent_by_capability`,
  `find_agent_by_id`, `validate_directory_entry`.
- Handshake: `generate_nonce`, `create_hello`, `create_welcome`,
  `derive_session_id`, `create_close_message`.
- Session: `A2ASession`, `create_session`, `encrypt_message`,
  `decrypt_message`, `needs_rekeying`, `generate_resume_proof`,
  `verify_resume_proof`, `derive_rekeyed_session_key`.

**Go (`sdks/go/v2.4.0 -> v2.5.0`)** — full parity with TS, using Go stdlib
`crypto/aes` + `crypto/cipher` for AES-256-GCM (no new dependencies).

**Rust (`dcp-ai` 2.4.0 -> 2.5.0)** — discovery + handshake scaffolding.
The AES-256-GCM session layer is scheduled for a follow-up release; Rust
users can still build directories, HELLO/WELCOME messages, and derive
session IDs.

Test counts: Python 231/231, Rust 133/133, Go 94/94.

## [2.4.0] - 2026-04-23

### Added — Production hardening primitives in Python, Rust, Go

Ports the four protocol-critical hardening primitives from the TS core:

- **Session nonce** helpers: `generate_session_nonce`, `is_valid_session_nonce`,
  `verify_session_binding`, `generate_session_expiry`, `is_session_expired`.
- **Adaptive security tier**: `compute_security_tier`, `max_tier`,
  `tier_to_verification_mode`, `tier_to_checkpoint_interval` (Go already had
  `ComputeSecurityTier`; v2.4 adds the three helper functions).
- **Emergency revocation** (Gap #13): `generate_emergency_revocation_token`,
  `verify_emergency_revocation_secret`, `build_emergency_revocation`.
- **Lazy PQ checkpoints**: `audit_events_merkle_root`, `create_pq_checkpoint`,
  and `PQCheckpointManager` class with tier-driven interval selection and
  automatic flush behaviour.

All four modules match the TS semantics exactly: constant-time secret
verification for emergency revocation, tier-driven checkpoint intervals,
session-nonce validator regex, and signed checkpoint payloads under the
`DCP-AI.v2.AuditEvent` domain-separation context.

### What's not in v2.4

Deliberately scoped out (will ship as follow-up releases if demand appears):

- Shamir secret sharing (Gap #1) — requires careful crypto review; TS-only.
- Verification cache — app-level concern, not protocol.
- Rate limiting / circuit breaker / retry — app-level patterns best
  delegated to existing ecosystem libraries.

### Test counts

- Python: 214/214 pass (+24 new)
- Rust: 126/126 pass (+10 new)
- Go: 81/81 pass (+9 new)

### Versions bumped

- `dcp-ai` (PyPI) 2.3.0 -> 2.4.0
- `dcp-ai` (crates.io) 2.3.0 -> 2.4.0
- `github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2` -> v2.4.0

## [2.3.0] - 2026-04-23

### Added — Dispute + Rights + Delegation parity across SDKs

Python, Rust, and Go now implement DCP-07 (Dispute Resolution + Arbitration),
DCP-08 (Rights & Obligations), and DCP-09 (Delegation, Awareness-threshold,
Principal Mirror) behavior — matching the TypeScript feature set.

**New function groups (identical semantics across PY/RS/GO, matching TS):**

DCP-07 Conflict Resolution:

- `create_dispute` · `escalate_dispute` · `resolve_dispute` · `create_objection`
- Arbitration: `create_arbitration_panel` · `submit_resolution` ·
  `build_jurisprudence_bundle` · `lookup_precedent`

DCP-08 Rights & Obligations:

- `declare_rights` · `record_obligation` · `report_violation` ·
  `check_rights_compliance`

DCP-09 Delegation & Representation:

- Delegation: `create_delegation_mandate` · `verify_mandate_validity` ·
  `revoke_delegation` · `generate_interaction_record`
- Awareness threshold: `evaluate_significance` · `should_notify_human` ·
  `create_awareness_threshold` · `create_advisory_declaration`
- Principal mirror: `generate_mirror`

All new factories use the existing composite-sign path under the
`DCP-AI.v2.Dispute`, `DCP-AI.v2.Rights`, `DCP-AI.v2.Delegation`, and
`DCP-AI.v2.Awareness` domain-separation contexts. The delegation mandate
artifact carries its human-principal signature in the `human_composite_sig`
field, matching the TS wire format.

### Test counts

- Python: 190/190 pass (+21 new)
- Rust: 116/116 pass (+12 new)
- Go: 72/72 pass (+12 new across outer `dcp_test` package)
- TypeScript: 460/460 pass (no changes)

### Versions bumped

- `dcp-ai` (PyPI) 2.2.0 -> 2.3.0
- `dcp-ai` (crates.io) 2.2.0 -> 2.3.0
- `github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2` -> v2.3.0
- `@dcp-ai/sdk` (npm) stays at 2.1.0

## [2.2.0] - 2026-04-23

### Added — Lifecycle + Succession parity across SDKs

Python, Rust, and Go SDKs now implement DCP-05 (Agent Lifecycle) and DCP-06
(Digital Succession) behavior. TypeScript already shipped these in 2.0.x; the
2.2.0 release closes the first behavioral-parity gap identified in the
cross-SDK crosswalk.

**New functions (identical semantics across Python/Rust/Go, matching TS):**

DCP-05 Agent Lifecycle:

- `validate_state_transition` / `ValidateStateTransition`
- `compute_vitality_score` / `ComputeVitalityScore`
- `create_commissioning_certificate` / `CreateCommissioningCertificate`
- `create_vitality_report` / `CreateVitalityReport`
- `hash_vitality_report` / `HashVitalityReport`
- `create_decommissioning_record` / `CreateDecommissioningRecord`

DCP-06 Digital Succession:

- `create_digital_testament` / `CreateDigitalTestament`
- `update_digital_testament` / `UpdateDigitalTestament`
- `classify_memory` / `ClassifyMemory`
- `create_memory_transfer_manifest` / `CreateMemoryTransferManifest`
- `execute_succession` / `ExecuteSuccession`

All new factories use the existing composite-sign path under the
`DCP-AI.v2.Lifecycle` and `DCP-AI.v2.Succession` domain-separation contexts,
so artifacts produced by any SDK are wire-compatible and cross-verifiable.

### Test counts after this release

- Python: 169/169 pass (+24 new)
- Rust: 104/104 pass (+10 new)
- Go: 60/60 pass (+13 new across outer `dcp` package; v2 package unchanged)
- TypeScript: 460/460 pass (no changes)

### Known protocol-level note

DCP v2.0 canonicalisation forbids floats for cross-SDK determinism, but
the vitality-report schema expresses per-metric values as `number`
(0.0..1.0). Factories in all four SDKs now accept metrics at the API
boundary but signers require integer representations on the wire. This
is documented in each SDK's tests. A future release may tighten the
schema to integers (or basis-points) to eliminate the gap entirely.

### Versions bumped

- `dcp-ai` (PyPI) 2.1.0 -> 2.2.0
- `dcp-ai` (crates.io) 2.1.0 -> 2.2.0
- `github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2` -> v2.2.0
- `@dcp-ai/sdk` (npm) stays at 2.1.0 (TS already had these functions)

<a id="210---2026-04-22"></a>

## [2.1.0] - 2026-04-22

### Added

**OpenTelemetry (OTLP) exporter for all four core SDKs** — TypeScript, Python, **Rust, and Go**. Adopters can now pipe DCP observability into any OTel-compatible backend (Grafana, Jaeger, Honeycomb, Datadog, New Relic, self-hosted Collectors) without hand-rolled bridges. Every SDK that performs DCP cryptography now reports the same metric names, counters, and span shapes.

- **Rust (`dcp-ai` 2.0.0 → 2.1.0)**
    - New `dcp_ai::observability` module with thread-safe `DcpTelemetry` singleton, recorder methods, span lifecycle, `on_event` listener bus, and `MetricsSummary` with p50/p95/p99.
    - Optional `otlp` Cargo feature (`cargo add dcp-ai --features otlp`) pulls `opentelemetry`, `opentelemetry_sdk`, `opentelemetry-otlp`, and `tokio`. Without the feature, requesting `ExporterType::Otlp` surfaces a clear error event instead of panicking.
    - Hot paths instrumented: `crypto::sign_object` and `crypto::verify_object` emit latency + error telemetry when enabled. Zero overhead when disabled (default).
    - 10 unit tests covering disabled-by-default behavior, percentiles, span lifecycle, tier distribution, cache hit rate, and listener panic isolation.

- **Go (`sdks/go/v2.0.0 → v2.1.0`)**
    - New `github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2/dcp/observability` package with mutex-protected `Telemetry` type, `Default()` singleton, recorder methods, subscribers with panic recovery, percentile math matching the other SDKs.
    - OTLP bridge gated by the `otlp` build tag (`go build -tags otlp`). Without the tag, requesting `ExporterOTLP` emits a clear `otlp_init` error event via the listener bus. The `go.opentelemetry.io/otel` dependencies are listed in `go.mod` but are not required at runtime by default builds.
    - Hot paths instrumented: `dcp.SignObject` and `dcp.VerifyObject` emit latency + error telemetry when enabled. Zero overhead when disabled (default).
    - 10 unit tests for the observability package + 2 integration tests against `dcp.SignObject` covering the enabled/disabled paths.

- **TypeScript (`@dcp-ai/sdk` 2.0.0 → 2.1.0)**
    - `dcpTelemetry.init({ exporterType: 'otlp' })` now actually works (the config field was declared in 2.0.x but not wired).
    - OTel SDK is imported **lazily** — default installs are unchanged. The `@opentelemetry/*` packages are declared as optional peer dependencies; when omitted, `init()` emits a clear error event via the listener bus and the app keeps running.
    - New `dcpTelemetry.shutdown()` to flush pending exports.
    - Endpoint resolution: `otlpEndpoint` config → `OTEL_EXPORTER_OTLP_ENDPOINT` env var → `http://localhost:4318`.
    - `service.name` + `service.version` resource attributes auto-populated.
    - Metric mapping: DCP recorders map to OTel histograms (`dcp.sign.latency_ms`, `dcp.verify.latency_ms`, `dcp.kem.latency_ms`, `dcp.checkpoint.latency_ms`, `dcp.bundle_verify.latency_ms`) and counters (`dcp.signatures.created`, `dcp.signatures.verified`, `dcp.bundles.verified`, `dcp.a2a.sessions`, `dcp.errors`).
    - 2 new vitest cases; 460/460 tests pass.

- **Python (`dcp-ai` 2.0.2 → 2.1.0)**
    - New `dcp_ai.observability` module providing `dcp_telemetry` singleton with the same API surface as the TypeScript version: spans, metric recorders (`record_sign_latency`, `record_verify_latency`, `record_kem_latency`, `record_checkpoint_latency`, `record_bundle_verify`, `record_cache_hit/miss`, `record_a2a_*`, `record_error`), `on_event` listener bus, `get_metrics_summary` with p50/p95/p99.
    - Exporter modes: `none` (default) / `console` / `otlp`.
    - New install extra: `pip install 'dcp-ai[otlp]'` pulls `opentelemetry-sdk` + `opentelemetry-exporter-otlp-proto-http`. Without the extra, `init(exporter_type="otlp")` surfaces a clear install hint without crashing.
    - Hot paths instrumented: `sign_object` and `verify_object` now emit latency + error telemetry when enabled. No overhead when disabled (default).
    - Public export: `from dcp_ai import dcp_telemetry` works.
    - 15 new pytest cases; 145/145 tests pass.

### Documentation

- New `docs/OBSERVABILITY.md` with three copy-paste backend recipes (local Jaeger via Docker, Grafana Cloud OTLP endpoint, Honeycomb).

### Backward compatibility

- Fully backward compatible across all four SDKs. Defaults unchanged — telemetry ships disabled, recorders are no-ops. No code changes needed for adopters who don't want observability.
- Synchronized semver: `@dcp-ai/sdk` (npm), `dcp-ai` (PyPI), `dcp-ai` (crates.io), and `github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2` all move to 2.1.0. Other publishable packages (CLI, WASM, integrations, create-* scaffolders) remain at their current versions.
- WASM SDK observability is deferred to a future minor; browser telemetry has different transport requirements.

## Template packages - 2026-04-21

First publication of four `npm create @dcp-ai/*` scaffolders, all at `v2.0.0`:

- `@dcp-ai/create-langchain`
- `@dcp-ai/create-crewai`
- `@dcp-ai/create-openai`
- `@dcp-ai/create-express`

Usage: `npm create @dcp-ai/langchain my-app` (or any of the four). Each scaffolder ships a self-contained starter template — same content as the existing `templates/<name>/` in the repo — plus a tiny 35-line `bin.js` with zero runtime dependencies.

## Infrastructure

- **JSON-LD context** now served at [`https://dcp-ai.org/credentials/v2`](https://dcp-ai.org/credentials/v2) (Content-Type `application/ld+json`, CORS `*`, 24 h cache). Required by `@dcp-ai/w3c-did` so every emitted Verifiable Credential/Presentation is dereferenceable by strict JSON-LD processors (Veramo, SpruceID, Trinsic).
- **Codecov coverage reports** aggregated across the four SDKs (TypeScript, Python, Go, Rust) with per-SDK flags. Badge live in the README.
- **Publish workflows hardened**: every job (npm / PyPI / crates.io) now pre-checks the registry and exits green with a skip notice if the manifest version is already live. No more red jobs on routine releases.

## Go SDK v2.0.0 - 2026-04-19

First installable release of the Go SDK via `go get`. The previous module path (`github.com/dcp-ai/dcp-ai-go`) pointed at a repository that did not exist, so external consumers could not install it. The module now lives as a sub-directory module inside this monorepo:

- **New module path**: `github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2` (`/v2` suffix required by Go for major versions ≥ 2)
- **Tag format**: `sdks/go/v2.0.0` (sub-directory-prefixed, as required by the Go module proxy for multi-module repos)
- **Install**: `go get github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2@v2.0.0`

Code is unchanged — only the module path and internal imports were rewritten. All tests still pass.

## [2.0.2] - 2026-04-18

### Python SDK

- **Fixed**: `dcp_ai.__version__` now reflects the installed version dynamically via `importlib.metadata` instead of a hardcoded string. In 2.0.1 the attribute still reported `"1.0.0"` even though the wheel was `2.0.1`.

### CI / publish workflows

- Every publish job (`publish.yml`, `publish-pypi.yml`, `publish-integrations.yml`) now pre-checks whether the manifest version is already on the registry and, if so, exits green with a skip notice. Previously, any release-triggered run re-attempted to publish already-published versions and left four red jobs in the Actions tab. No more cosmetic red ghosts on routine releases.
- Fixed two outdated package names in the README integrations table: `@dcp-ai/a2a` → `@dcp-ai/google-a2a`, `@dcp-ai/mcp` → `@dcp-ai/anthropic-mcp`.
- Live npm / PyPI version badges added per row in the integrations table.

## [2.0.1] - 2026-04-18

### Python SDK

Framework bridges are now shipped inside the package. Prior to 2.0.1
they lived under `integrations/<name>/` in the repo and were only
loadable through a pytest hack; anyone who ran `pip install dcp-ai[fastapi]`
got the upstream `fastapi` library but not the `dcp_ai.fastapi`
middleware. 2.0.1 fixes that: the four modules now live under
`dcp_ai/` and are included in the published wheel.

- **Added**: `dcp_ai.fastapi` (middleware, dependency injection, V2 structure checks)
- **Added**: `dcp_ai.langchain` (agent wrapper, callback, risk scoring)
- **Added**: `dcp_ai.openai` (client, tool schema, audit trail builder)
- **Added**: `dcp_ai.crewai` (crew agent, combined audit trail, session consistency checks)
- **Removed**: `tests/conftest.py` dynamic-module loader (no longer needed)

### Installation

```bash
pip install dcp-ai[fastapi]     # brings fastapi + uvicorn
pip install dcp-ai[langchain]   # brings langchain + langchain-core
pip install dcp-ai[openai]      # brings openai
pip install dcp-ai[crewai]      # brings crewai
```

### Backward compatibility

Fully compatible with 2.0.0 imports. The new modules only add API
surface; existing `from dcp_ai import ...` calls are unaffected.

## [npm integrations] - 2026-04-18

First publication of the six framework bridges as standalone npm
packages, all at `v2.0.0`:

- `@dcp-ai/anthropic-mcp` — Anthropic MCP bridge
- `@dcp-ai/autogen` — Microsoft AutoGen bridge
- `@dcp-ai/google-a2a` — Google Agent-to-Agent bridge
- `@dcp-ai/w3c-did` — W3C DID/VC bridge
- `@dcp-ai/express` — Express middleware
- `@dcp-ai/openclaw` — OpenClaw plugin

`@dcp-ai/express` and `@dcp-ai/openclaw` depend on `@dcp-ai/sdk ^2.0.0`.

## [2.0.0] - 2026-04-18

First public package release. Published simultaneously to npm (`@dcp-ai/sdk`, `@dcp-ai/cli`, `@dcp-ai/wasm`), PyPI (`dcp-ai`), and crates.io (`dcp-ai`).

### Added

**Protocol stack (DCP-01 through DCP-09)**

- **DCP-01** Identity & Human Binding — agent identity, operator attestation, key binding
- **DCP-02** Intent Declaration & Policy Gating — declared intents, tier enforcement, policy evaluation
- **DCP-03** Audit Chain & Transparency — hash-chained audit entries, Merkle proofs, transparency logs
- **DCP-04** Agent-to-Agent Communication — discovery, handshake, encrypted sessions
- **DCP-05** Agent Lifecycle — commissioning, vitality reports, decommissioning records, state machine with four termination modes
- **DCP-06** Digital Succession & Inheritance — digital testaments, succession ceremonies (planned/forced/emergency), selective memory transfer manifests
- **DCP-07** Conflict Resolution & Arbitration — typed dispute records, three-level escalation, M-of-N arbitration panels, jurisprudence bundles, objection records
- **DCP-08** Rights & Obligations Framework — four agent rights (memory integrity, dignified transition, identity consistency, immutable record), obligation tracking, violation reports linked to DCP-07
- **DCP-09** Personal Representation & Delegation — delegation mandates, awareness thresholds, advisory declarations, principal mirrors, dual-layer interaction records; extends DCP-04 handshake with mandate verification

**Cryptography (4-tier: Routine / Standard / Elevated / Maximum)**

- Post-quantum composite signatures — Ed25519 + ML-DSA-65 with `pq_over_classical` binding
- SLH-DSA-192f (FIPS 205) as hash-based backup signature
- Dual-hash audit chains — SHA-256 + SHA3-256 for long-term integrity
- Session binding — `session_nonce` on every artifact to prevent splicing
- Bundle manifest — per-artifact hashes, secondary Merkle root, PQ checkpoint tracking
- Algorithm governance — signed advisories with auto-response policies
- Key recovery — M-of-N social recovery via Shamir Secret Sharing
- Emergency revocation — pre-registered panic-button revocation tokens
- Blinded RPR mode — privacy-preserving responsible principal records
- Domain separation — context tags on all signatures
- Deterministic kid derivation — `hex(SHA-256(alg || 0x00 || pk))[0:32]`
- Wire format options — JSON (default) + CBOR (optional, 30–40% smaller)

**SDKs, integrations, and tooling**

- 5 SDKs — TypeScript, Python, Go, Rust, WASM
- 10 integrations — Express, FastAPI, LangChain, OpenAI, CrewAI, OpenClaw, W3C DID, Google A2A, Anthropic MCP, AutoGen (DCP-01..09 coverage)
- V2 JSON Schemas — full schema set under `schemas/v2/`
- NIST KAT test vectors — Known Answer Tests for FIPS 203/204/205 conformance
- Interoperability tests — cross-SDK bundle verification
- Docker Compose stack — verification, anchor, transparency-log, revocation services
- CI/CD pipelines — conformance tests, multi-SDK builds, publish workflows
- Playground — browser-based bundle creation and verification with modular DCP-01..09 tabs, mobile-responsive
- Project templates — Express, LangChain, OpenAI, CrewAI starter projects
- CLI — interactive `@dcp-ai/cli` with `dcp-init` and `dcp-ai` commands
- Server hardening — production-grade auth and rate-limiting for DCP-05..09 endpoints

**Documentation & citation**

- Companion paper on Zenodo: [doi.org/10.5281/zenodo.19040913](https://doi.org/10.5281/zenodo.19040913)
- `CITATION.cff` — machine-readable citation metadata

### Changed

- `human_binding_record` renamed to `responsible_principal_record` (RPR)
- Signature format changed from `{ alg, public_key_b64, sig_b64 }` to `{ composite_sig: { classical, pq, binding } }`
- Bundle envelope changed from flat `bundle_hash` to structured `manifest`
- Numeric fields are now integer-only (floats prohibited in signed payloads)
- Verification is now verifier-authoritative (policy-driven)

### Fixed

- `sdk/py` PQ providers: ML-DSA-65 module import and `pqc_verify` signature (`pk`, `sig`, `msg` separated)
- `sdk/py` PQ providers: SLH-DSA-192f module import and `pqc_verify` signature
- `sdk/py` PQ providers: capture return value of `pqc_verify` (was always returning True because `pqcrypto.verify` returns bool instead of raising)
- `sdk/py` crypto: base64-encode Ed25519 secret key in `generate_keypair`
- CI: conformance, crypto, and multi-SDK test failures

### Backward Compatibility

- V2 verifiers accept V1 bundles when `allow_v1_bundles: true` (default)
- V1 verifiers reject V2 bundles with a clear error message

---

## Pre-release milestones

The following dates mark the evolution of the specification prior to the first package release. No packages were published at these points.

- **2026-01-15** — Genesis spec frozen (DCP-01, DCP-02, DCP-03)
- **2026-02-28** — V2.0 normative specification finalized (post-quantum hybrid crypto, 4-tier security model, DCP-04 A2A)
- **2026-03-16** — Paper preprint on Zenodo
- **2026-04-15** — DCP-05..09 constitutional framework merged to `main`
- **2026-04-18** — v2.0.0 released to npm, PyPI, and crates.io

[2.0.0]: https://github.com/dcp-ai-protocol/dcp-ai/releases/tag/v2.0.0
