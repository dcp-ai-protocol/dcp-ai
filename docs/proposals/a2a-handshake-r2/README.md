# A2A handshake revision 2 (`dcp-a2a/r2`)

| | |
|---|---|
| **Date** | 01/12/2026, updated 02/12/2026 |
| **Version** | 2 |
| **Classification** | Public |
| **Status** | **Proposal, not normative.** [DCP-04 §3](../../../spec/DCP-04.md#3-handshake-protocol) stays under revision with its notice. The four SDKs implement this revision on `main`, as source not in a published version (§13) |

> **Notice.** This document proposes a replacement for the handshake of DCP-04 §3 and for the cryptographic parts of
> §4, and records its design. It changes no specification, schema or default; the SDKs implement it behind a new
> API (§13). Until a revision of DCP-04 §3 is published, its notice applies: do not implement §3 as written, and do
> not treat a session established with it as authenticated. Nothing here is a conformance requirement. Comments are
> welcome in an issue.

## 1. Summary

The handshake published in DCP-04 §3 (here **r1**) has been under revision since 18/11/2026. As its notice says, its
messages are not signed with the agents' keys, so completing it does not establish which agent is at the other end.
This proposal describes **r2**, a signature-authenticated key exchange in the style of TLS 1.3 and SIGMA-I:

- **One ephemeral key exchange with X-Wing** (ML-KEM-768 + X25519), whose combiner binds the X25519 ciphertext and
  public key.
- **A single running transcript hash** over every handshake message, including the negotiation, both bundles and
  the KEM values.
- **Each agent signs the transcript** with the keys of its own passport, as a composite Ed25519 + ML-DSA-65
  signature under a new context `DCP-AI.v2.A2AHandshake`, and **MACs it** with a key derived from the shared secret
  (Finished). The bundle shows which keys belong to which agent and principal; the signature shows that the peer
  holds them, in this session.
- **The authenticated identity is the pair (principal `human_id`, `agent_id`).** The peer's bundle must pass
  admission against the local trust set, and the initiator checks that the responder is the pair it meant to reach.
  Agent identifiers are chosen by each principal, so an `agent_id` alone does not identify an agent across
  principals.
- **A TLS 1.3-style key schedule** (HKDF with labels) gives separate keys for each direction, deterministic AEAD
  nonces and a single 256-bit `session_id`.
- **Sessions end with the peer's credentials**: their lifetime is capped by the peer's bundle and keys, and
  revocation is re-checked during the session.
- **Explicit versioning without fallback, with a way to extend**: r2 implementations never speak r1, ignore unknown
  offers and extensions (which still enter the transcript), and never retry with a shorter offer.
- **Resumption with a challenge** is specified as a separate extension (§12), not proposed for a first
  implementation.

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

## 2. Scope

r2 replaces DCP-04 §3 (handshake) and the cryptographic parts of §4: the key exchange and its combiner, session key
derivation, the session identifier, message protection, rekeying and resumption. It also revises the delegation
extension of [DCP-09 §8](../../../spec/DCP-09.md), whose notice points to the same revision. Discovery (§2), the
trust model (§5, restated in §8 below), audit (§6) and transports (§7) keep their structure.

## 3. Threat model and goals

**Adversaries.**

- A network attacker who reads, drops, reorders, replays, reflects and injects messages, and can open any number
  of sessions with honest agents (Dolev–Yao).
- An attacker who holds any number of published or captured bundles, but not the private keys of their passports.
- A malicious but legitimate party: a principal in the local trust set, with its own valid bundles and keys, who
  tries to pass for another agent or principal, or to make an honest party believe it talks to someone else
  (identity misbinding, also called unknown key-share [SIGMA] [UKS]).
- A *harvest-now-decrypt-later* quantum adversary who records traffic today; and an active quantum adversary in the
  future who can forge Ed25519 and break X25519, but not ML-DSA-65 or ML-KEM-768.
- An attacker who later compromises an agent's long-term passport keys, or the state of one session.

**Goals.**

| Id | Goal | Meaning in r2 |
|---|---|---|
| G1 | Mutual authentication bound to the DCP identity | When I completes, R is the pair (`human_id`, `agent_id`) that I meant to reach, admitted by I's trust set, and R ran this handshake with I. Symmetrically for R, who learns I's pair. Bound to keys of the passport of an admitted bundle of that principal. |
| G2 | Forward secrecy | Session keys stay secret after a later compromise of both parties' passport keys or of the trust set. |
| G3 | Transcript binding | Both parties agree on every handshake message: version, suites, signature suites, extensions, tier, KEM values, nonces, identities, capabilities and delegation. Any change makes the handshake fail. What R decides after the handshake (`established`) is protected by keys derived from the full transcript. |
| G4 | Robust hybrid KEM | The shared secret stays secret, and the KEM stays IND-CCA, while either ML-KEM-768 or X25519 is secure. |
| G5 | Resumption with a challenge | Only if the extension of §12 is implemented: a resumption cannot be replayed or reflected, needs fresh liveness from both sides, keeps forward secrecy and never reuses keys or counters. |
| G6 | Keys per direction | No key, nonce or counter is shared between directions; reflection of a record back to its sender fails. |
| G7 | Post-quantum authentication | A party authenticates only with a composite signature whose ML-DSA-65 component verifies, and every source of trust used (trust set, directory) is itself post-quantum authenticated; an Ed25519 forgery alone does not authenticate. |
| G8 | Downgrade resistance | No attacker can make two r2 parties agree on a weaker version, suite, signature suite or tier than both would choose without interference. |
| G9 | Bounded by credentials | A session does not outlive the peer's bundle or handshake keys, and ends within a bounded time after the peer or its keys are revoked. |

**Non-goals.** Hiding the responder's identity from an active attacker (it is revealed before the initiator
authenticates, as in TLS 1.3 and SIGMA-I); hiding `responder_agent_id` from a passive observer (like TLS SNI);
traffic analysis; denial of service beyond §16; post-compromise security against an active attacker (§10);
authorization (admission and authentication never authorize an action, see
[docs/ADMISSION.md](../../ADMISSION.md)).

## 4. Design choices and comparison with known designs

### 4.1 What r2 borrows

| Element of r2 | Taken from | Why |
|---|---|---|
| Sign the transcript, then MAC it with a key from the exchange | SIGMA ("sign-and-MAC") [SIGMA]; TLS 1.3 CertificateVerify + Finished [TLS13 §4.4.3, §4.4.4] | Signature over both ephemeral values plus the signer's own identity prevents impersonation and identity misbinding; the MAC confirms the key and binds the identity to it. Works with DCP's existing signature keys. |
| Running transcript hash over all messages | TLS 1.3 transcript hash [TLS13 §4.4.1]; Noise handshake hash `h` and `MixHash` [Noise §5.2] | One value binds the whole negotiation; downgrade and splicing fail at the signature or at Finished. |
| Encrypted identities after the key exchange | TLS 1.3 (EncryptedExtensions, Certificate under handshake keys) | I's bundle, capabilities and mandates (principal and organization identifiers, scopes) are hidden from passive observers, and I reveals itself only after authenticating R (SIGMA-I). For R it hides little (its `agent_id` is in the HELLO and its bundle is usually public) but keeps one code path. |
| HKDF-Extract/Expand-Label key schedule, separate traffic secret per direction, `nonce = iv XOR seq` | TLS 1.3 [TLS13 §7.1, §7.3, §5.3]; HPKE `ComputeNonce` [RFC9180 §5.2]; Noise `Split()` [Noise §5.2] | No shared key between directions, no random IV collisions, domain-separated derivations. |
| X-Wing KEM | [XWING] §5.3: `SHA3-256(ss_M ∥ ss_X ∥ ct_X ∥ pk_X ∥ label)`; the same construction as `MLKEM768-X25519` (KEM id `0x647a`) of [HPKE-PQ] | IND-CCA if either component is [XWING-PAPER]; fixed sizes; available in, or easy to compose from, the libraries of the four SDKs' ecosystems (§15). |
| Ignored-but-hashed extensions, no fallback | TLS 1.3 extension rules and downgrade protection [TLS13 §4.1.3, §4.2] | Later revisions can add offers without breaking r2 parties, and offers cannot be stripped unnoticed. |
| Resumption (extension only) with binder and fresh KEM | TLS 1.3 `psk_dhe_ke` and PSK binders [TLS13 §4.2.9, §4.2.11]; the Selfie attack on TLS 1.3 PSK [SELFIE] | Forward secrecy and a challenge, with the reflection fix TLS deployments needed. |

### 4.2 Comparison

| Property | r2 (this proposal) | TLS 1.3 (mutual auth) | Noise XX / PQNoise pqXX | SIGMA-I |
|---|---|---|---|---|
| Authentication | Composite signature over transcript + Finished | Signature (CertificateVerify) + Finished | Static DH (XX) or static KEM (pqXX) | Signature + MAC |
| Long-term key type used | Existing passport signing keys | Certificate signing keys | Static DH/KEM keys | Signing keys |
| Name bound to key by | Trust set: principal keys → bundle → passport (`human_id`, `agent_id`) | CA-issued certificate | Out of band | Out of band (certificates) |
| Forward secrecy | Ephemeral X-Wing | Ephemeral (EC)DHE or hybrid | Ephemeral DH/KEM | Ephemeral DH |
| Transcript binding | Running hash, signed and MACed | Transcript hash | `h` (MixHash) | Signed ephemerals + MACed identity |
| Hybrid KEM combiner | X-Wing | Concatenation of shared secrets; safe because the key schedule covers the transcript with the shares [RFC10024 §6] | n/a (pqXX mixes each KEM separately) | n/a |
| Keys per direction | Yes | Yes | Yes (`Split`) | Yes (typical) |
| Resumption | None in core; extension with binder, challenge and role binding | PSK + binder (+ (EC)DHE) | n/a | n/a |
| Identity protection | I vs active, R vs passive | Client vs active, server vs passive | XX: I vs active, R vs passive [Noise §7.8] | I vs active, R vs passive |

### 4.3 Alternatives considered and not chosen

1. **Use TLS 1.3 and bind DCP identities to it with an exporter.** Each agent would sign a TLS exporter value
   [TLS13 §7.5] with its passport keys, over a TLS connection with hybrid key exchange [RFC10024]. It reuses a vetted
   protocol and needs far less new cryptographic code. Not chosen as the base design because DCP-04 promises an
   end-to-end agent-to-agent channel and transport independence (§1.1, §7), while TLS is hop by hop and usually ends
   at a gateway or load balancer in front of the agent: the signature would then bind the gateway's TLS session.
   Relays, and the HTTP JSON-RPC style of the Google A2A integration, do not carry one TLS connection end to end. And
   Python's standard `ssl` module has no keying-material exporter (checked on 3.12 and 3.13). It remains a sound
   option for deployments where agents terminate TLS themselves; a later profile could define it.
2. **Noise or KEMTLS-style authentication with long-term KEM keys** [PQNOISE] [KEMTLS]. Signature-free and well
   analysed, but DCP identities are signing keys in passports, and admission trusts signing keys. Adding long-term
   KEM keys to passports changes the core identity model.
3. **Two encapsulations (each side to the other's ephemeral key).** With signature authentication, a single
   ephemeral-ephemeral exchange already gives forward secrecy; a second encapsulation adds cost and no property.
4. **Signatures without Finished.** The MAC is cheap and gives explicit key confirmation and the SIGMA identity-to-key
   binding; kept.
5. **Transcript over raw wire bytes instead of canonical JSON.** Raw bytes avoid canonicalization, but break as soon
   as a transport re-encodes JSON (gRPC, CBOR per DCP-04 §7.2, gateways). r2 hashes `dcp-jcs-v1` canonical bytes,
   like every other DCP signature (§6.1).
6. **Resumption in the core.** On each side it saves one composite signature and one verification, and admission can
   reuse a cached result, at the cost of a binder, single-use state shared by every responder instance, a reflection surface and a second
   transcript layout. Moved to an extension (§12).

## 5. Building blocks

### 5.1 Suite

One suite is defined: **`XWING_SHA256_AES256GCM`**.

| Component | Choice |
|---|---|
| KEM | X-Wing [XWING]: public key 1216 bytes (`pk_M ∥ pk_X`), ciphertext 1120 bytes (`ct_M ∥ ct_X`), shared secret 32 bytes, with the two checks of §5.2 |
| Hash | SHA-256 (transcript, HKDF) |
| KDF | HKDF-SHA256 [RFC5869] with the labels of §6.2 |
| AEAD | AES-256-GCM, 12-byte nonce, 16-byte tag |

The r1 identifier `x25519-ml-kem-768` is not reused. A future suite (for example with ChaCha20-Poly1305 or
ML-KEM-1024) gets a new identifier and goes through §11.

**Signature suites.** One is defined: **`ed25519+ml-dsa-65`**, a composite signature in the `pq_over_classical`
binding of [DCP-AI v2.0 §5.1](../../../spec/DCP-AI-v2.0.md). `ed25519+slh-dsa-192f` may be added later through the
same negotiation. A classical-only signature is never accepted in r2 (G7).

### 5.2 X-Wing requirements

- Public keys and ciphertexts travel as canonical padded base64 of exactly 1216 and 1120 bytes; anything else is
  refused before any KEM operation.
- Before encapsulating, R runs the ML-KEM encapsulation-key check of [FIPS203 §7.2] on `pk_M`.
- **Addition to X-Wing:** an X25519 output of all zeros (a low-order `pk_X` or `ct_X`) aborts the handshake.
  [XWING] performs no such check and libraries differ, so the behaviour is pinned here, as RFC 10024 §4.3 does for
  TLS. It only affects malicious inputs.
- The initiator generates a fresh X-Wing key pair for every handshake and rekey, uses it once, and erases the
  private key once the shared secret is derived.
- Implementations follow [XWING] otherwise exactly. The combiner includes the X25519 ciphertext and public key and
  omits the ML-KEM ones. The draft says that omission relies on how ML-KEM's Fujisaki–Okamoto transform works and is
  not known to be safe for KEMs in general; the X-Wing paper proves it for ML-KEM-768 [XWING-PAPER], and
  [HYBRID-KEMS] §6.1.2 names the property it needs (C2PRI). No other post-quantum KEM may be used under this suite
  identifier.
- An implementation whose ML-KEM library cannot derive keys from a seed may keep the expanded private key of its
  own ephemeral key pair ([XWING] §5.5.1 allows caching the expanded key); the wire format, encapsulation,
  decapsulation and the combiner are unchanged. The binding concerns raised for maliciously formed expanded ML-KEM
  keys [SCHMIEG] [CDM24] do not apply to a key pair the party generated itself and never imports. It must still pass
  the encapsulation and combiner vectors (§14).

### 5.3 Notation

- `C(x)`: the `dcp-jcs-v1` canonical bytes of the JSON value `x`
  ([CANONICALIZATION_PROFILE.md](../../../spec/CANONICALIZATION_PROFILE.md)).
- `H(x)`: SHA-256. `HMAC`: HMAC-SHA256. `∥`: concatenation. `u8`, `u16be`, `u32be`, `u64be`: big-endian integers.
- Base64 is the canonical padded standard alphabet; hex is lowercase. Decoders refuse non-canonical input.
- Every label below starts with the prefix `"dcp-a2a-r2 "`. The protocol identifier on the wire is `"dcp-a2a/r2"`.

## 6. Transcript and key schedule

### 6.1 Transcript and JSON handling

The transcript is a list of byte strings `e1, e2, ...` (§7 says which). After `k` entries:

```
TH(k) = H( "dcp-a2a-r2 transcript" ∥ 0x00 ∥ u32be(len(e1)) ∥ e1 ∥ ... ∥ u32be(len(ek)) ∥ ek )
```

JSON entries are hashed as their canonical bytes, and every message goes through the same ingress checks as
admission from bytes ([admission profile](../../../spec/profiles/admission/README.md): `NUMBER_NOT_PORTABLE`,
`INGRESS_PARSER_MISMATCH`): fatal UTF-8 decoding, no duplicate keys, no lone surrogates, only portable integers.

- **Clear parts** (HELLO, the clear part of WELCOME and CONFIRM) may be re-encoded by a transport, so the receiver
  hashes `C(parse(bytes))`. JSON whitespace and member order are therefore free; every base64 and hex *value* inside
  must still be canonical.
- **Sealed plaintexts** never cross a re-encoding transport, so they MUST already be canonical: the receiver checks
  `bytes == C(parse(bytes))` and aborts otherwise. Their members then enter the transcript as `C(member)`.

Each side hashes exactly what it acts on, so a parser difference between two implementations can only make a
handshake fail, never make the parties agree on different content.

### 6.2 Labeled HKDF

As TLS 1.3 [TLS13 §7.1], with the prefix of §5.3:

```
HKDF-Expand-Label(S, L, Ctx, N) = HKDF-Expand(S, u16be(N) ∥ u8(len("dcp-a2a-r2 " ∥ L)) ∥ "dcp-a2a-r2 " ∥ L
                                              ∥ u8(len(Ctx)) ∥ Ctx, N)
Derive-Secret(S, L, TH)         = HKDF-Expand-Label(S, L, TH, 32)
Traffic(S)                      = key: HKDF-Expand-Label(S, "key", "", 32), iv: HKDF-Expand-Label(S, "iv", "", 12)
Finished-Key(S)                 = HKDF-Expand-Label(S, "finished", "", 32)
```

### 6.3 Full handshake

```
ss     = X-Wing shared secret                                   (32 bytes)
HS     = HKDF-Extract(salt = 0^32, IKM = ss)
hs_i2r = Derive-Secret(HS, "i hs traffic", TH(2))               hs_r2i = Derive-Secret(HS, "r hs traffic", TH(2))
MS     = HKDF-Extract(salt = Derive-Secret(HS, "derived", H("")), IKM = 0^32)
ap_i2r[0] = Derive-Secret(MS, "i ap traffic", TH(9))            ap_r2i[0] = Derive-Secret(MS, "r ap traffic", TH(9))
sid    = Derive-Secret(MS, "session id", TH(9))                 session_id = hex(sid)   (64 characters)
```

`session_id` is public; it is the only session identifier, in the records, in the audit entries of DCP-04 §6 and
for cross-chain verification. Application keys come from the full transcript `TH(9)`, so they bind both identities;
r2 has no 0.5-RTT or early data. Each party erases `ss`, `HS`, the handshake secrets and the finished keys once
`A2A_CONFIRM` is processed.

## 7. Messages

Handshake messages are JSON objects with schemas to be added under `schemas/v2/a2a/`. Their known members are
fixed, with one exception for extensibility: an optional `extensions` object whose unknown members are ignored by
the receiver but are part of the hashed entry (§11). Offer lists hold strings constrained by a pattern, not an
enumeration, so a value from a later revision is ignored rather than refused.

### 7.1 `A2A_HELLO` (I → R, clear)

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

`responder_agent_id` is the agent I wants. I also knows, from its own configuration or from a directory it trusts
(§8.2), the principal `human_id` it expects for that agent; that expectation is local and not sent. Transcript:
`e1 = C(HELLO)`.

### 7.2 R on HELLO

R checks: `type`; `protocols` contains `"dcp-a2a/r2"`; `kem_share.suite` is a suite R supports and is listed in
`suites` (R MUST use the suite of `kem_share` or reject with `unsupported_suite`; a retry mechanism is left to a later
revision, §11); the key size and encoding of §5.2; `nonce` is 64 lowercase hex characters; `responder_agent_id` is an
agent R hosts (else `unknown_agent`); `min_security_tier` is a known tier; at least one signature suite in common.
Rate limits apply here (§16). Only then does R encapsulate.

### 7.3 `A2A_WELCOME` (R → I)

Clear part:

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

`e2 = C(WELCOME without sealed_b64)`. R computes `ss` by encapsulating to `kem_share`, then `HS` and `hs_r2i`.

Sealed part, AES-256-GCM under `Traffic(hs_r2i)` with nonce `iv` (sequence 0) and AAD `TH(2)`; the plaintext is the
canonical form of:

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

`e3 = C(identity)`, `e4 = C(auth)`, `e5 = finished` (the 32 raw bytes).

### 7.4 `A2A_CONFIRM` (I → R)

Clear part `{ "type": "A2A_CONFIRM", "protocol": "dcp-a2a/r2", "sealed_b64": "..." }`;
`e6 = C(CONFIRM without sealed_b64)`. Sealed under `Traffic(hs_i2r)`, sequence 0, AAD `TH(6)`:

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

**Each handshake key seals exactly one message.** A retransmission resends the same bytes; a message is never
sealed twice, so no (key, nonce) pair repeats.

### 7.5 Handshake signature

The signed payload is reconstructed by the verifier, never taken from the wire:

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

`auth` is a `composite_sig` (`pq_over_classical`) over `"DCP-AI.v2.A2AHandshake" ∥ 0x00 ∥ C(payload)`, with the
classical step and the PQ step of DCP-AI v2.0 §5.1. Both components MUST verify. `role` gives the two directions
distinct signed messages, as TLS 1.3 does with its two CertificateVerify context strings [TLS13 §4.4.3]. The pair
(`human_id`, `agent_id`) is the identity being claimed (also inside the bundle in the transcript; repeated here so
the signed statement is explicit). Including both kids makes the classical component commit to the post-quantum key
that accompanies it.

The new context would be added to the accepted contexts of all four SDKs and kept outside the frozen 19-entry
`DCP_CONTEXTS` map, as `DCP-AI.v2.MandateAcknowledgment` was (DCP-AI v2.0 §4.1, note of 07/11/2026), so the
`domain_separation_all_contexts` vector does not change.

### 7.6 Processing

**I on WELCOME:** check the clear part against its offer (protocol, suite equal to `kem_share.suite`); decapsulate
(with the §5.2 checks); derive `HS`, `hs_r2i`, `hs_i2r`; open the sealed part; canonical form; run §8 on `identity`
(admission, the pair equals the expected pair, signature suite offered, tier rule); verify `auth` over `TH(3)` with
the passport keys named by its kids; verify Finished over `TH(4)` in constant time.

**R on CONFIRM:** open with `hs_i2r`; canonical form; §8 on the identity (admission, R's acceptance policy for that
pair, signature suite in `accepted_signature_suites`); verify `auth` over `TH(7)`; verify Finished over `TH(8)`;
derive `MS`, the application secrets and `session_id`; then send the `established` record (§9.4), the first `r2i`
record of epoch 0.

**I on `established`:** the session is open; I sends no application data before it. R sends nothing before it has
processed CONFIRM.

**Failures during the handshake** end it with a clear `A2A_REJECT` (§11) or by closing the connection; they never
use a handshake key again. Failures after `established` use an encrypted `close` record.

The whole handshake keeps the 10-second limit of DCP-04 §7.1.

## 8. Peer authentication and admission

### 8.1 What "authenticated" means

A party is authenticated as the pair (`human_id`, `agent_id`) when all of the following hold. Only then is the pair
recorded as the counterparty (`counterparty_agent_id` and a new `counterparty_human_id` in the audit entries of
DCP-04 §6), and local policies are keyed on the pair, never on `agent_id` alone.

1. Its bundle verifies with `verifySignedBundleV2` (or the SDK equivalent) in mode `hybrid_required` exactly
   (`pq_only` does not satisfy it, as in `strict-v1`), with a clock skew of at most 30 s.
2. The bundle is **admitted**: the principal is in the local trust set, both components of the principal's
   signatures are anchored in trusted keys ([docs/ADMISSION.md](../../ADMISSION.md)), and a revocation snapshot no
   older than the policy limit (default 300 s) covers the agent, every key that verified a signature in the bundle,
   the two handshake keys, and, with delegation, the mandates and delegators as delegated admission does. None
   revoked or unknown.
3. `human_id` is the admitted principal and `agent_id` the passport's `agent_id`. For R, the pair equals the pair I
   expected (§7.1). Where the local configuration lists the `agent_id` values a principal may use, the pair must be
   listed.
4. `auth.classical.kid` and `auth.pq.kid` name keys of that passport, with the algorithms of the signature suite,
   `active` and inside their validity window at the time of the handshake.
5. The handshake signature and the Finished MAC verify (§7.5, §6).
6. The bundle has `session_expires_at` in the future; if it has `intended_verifier`, it equals the local agent's
   `agent_id` (a bundle addressed to someone else is refused).

Audience and freshness come from the handshake signature, which covers both nonces and both identities. The bundle
therefore works like a certificate and need not be issued per peer or per session; its `session_expires_at` is its
expiry. For that reason r2 does not use the `strict-v1` profile (which wants `intended_verifier` equal to the local
verifier and a session window of at most 300 s). The proposal is a dedicated, versioned admission profile,
`a2a-peer-v1`, with rules 1, 2, 3 and 6, an optional per-principal list of allowed `agent_id` values, and a
configurable maximum bundle lifetime (24 h recommended).

### 8.2 Trust, directories and organizational trust (DCP-04 §2, §5)

DCP-04 §5.1 changes from "trust after mutual bundle verification" to "trust after mutual authentication (§8.1)". A
signed agent directory (DCP-04 §2.1, §5.2) may be used to fill the trust set, to tell I which `human_id` to expect
for an agent, or to pin protocol versions (§11) **only if it carries a composite `pq_over_classical` signature whose
two components verify** against keys the operator trusts; the directory signature of DCP-04 §2.1 today is a single
Ed25519 signature, which would not meet G7. Otherwise the operator fills the trust set and the expected pairs
itself. §5.3 (transitive trust) is unchanged and stays off by default.

### 8.3 Security tier

`resolved_security_tier = max(min_security_tier of the HELLO, R's own minimum, R's policy floor)` under the order
routine < standard < elevated < maximum. I refuses a resolved tier below its `min_security_tier`. Both values are in
the signed transcript, so neither can be lowered in transit. The tier does not select signature or KEM algorithms
(they are fixed by G4 and G7); it sets session parameters: rekey interval, audit checkpoint interval, the maximum
session lifetime and the admission requirements of the profile.

### 8.4 Capabilities

`requested_capabilities` is signed by I. R decides which it accepts, using I's passport capabilities and its own
policy, and returns `accepted_capabilities` in the `established` record. This is information for the application:
authentication does not authorize an action.

### 8.5 Delegation (DCP-09 §8)

The `delegation` member carries the full signed mandate chain and the bundles of the delegating agents that
delegated admission needs ([admission profile](../../../spec/profiles/admission/README.md)). The receiver runs the
DCP-09 mandate chain verification and delegated admission (which already requires the chain's principal to equal
the bundle's principal), and checks that the delegate of the leaf mandate is the **authenticated** pair of the
sender. Because the mandate is inside the identity that the sender's handshake signature covers, it shows that the
delegate agent itself presents it in this session. A delegation failure ends the handshake with
`A2A_REJECT {reason: "mandate_verification_failed"}`.

### 8.6 During the session

- **Lifetime.** A session ends, with `close` reason `timeout`, at the earliest of: the peer bundle's
  `session_expires_at`, the expiry of the peer's handshake keys, and the profile's maximum session lifetime. Rekeying
  does not extend it.
- **Revocation.** Each side re-checks the peer's revocation subjects (§8.1 rule 2) at every rekey and at least every
  `max_revocation_age` (default 300 s). A revoked subject ends the session with `close` reason `revocation` and the
  steps of DCP-04 §5.4.

## 9. Record layer

### 9.1 Keys, nonces and limits

Each direction `d ∈ {i2r, r2i}` and epoch `n` has its own `(key, iv) = Traffic(ap_d[n])`. The sender numbers its
records `seq = 0, 1, 2, ...` per direction and epoch; `nonce = iv XOR (0^32 ∥ u64be(seq))` (32 zero bits, then the
64-bit sequence; [TLS13 §5.3]). A sequence number is never reused under one key. With deterministic nonces the
random-IV invocation limit of [SP800-38D §8.3] does not apply; the AES-GCM confidentiality and integrity limits do.

- A record's plaintext is at most 2^20 bytes (1 MiB); larger application messages are split by the application.
- Per key, at most 2^24 records **and** at most 2^34 bytes of plaintext, comfortably below the AES-GCM bound
  discussed in [TLS13 §5.5] (2^24.5 records of 2^14 bytes, about 2^38.5 bytes). The rekey interval of §10 normally
  comes first.
- A sender at a limit sends nothing more under that key: I rekeys; R sends `rekey_request` and waits.
- A record whose tag fails ends the session (`close` reason `error` if possible, else the connection is dropped).

### 9.2 Record format and AAD

```json
{ "type": "A2A_RECORD", "session_id": "<64 hex>", "epoch": 0, "seq": 42, "ciphertext_b64": "<ct ∥ tag>" }
```

```
AAD = "dcp-a2a-r2 record" ∥ 0x00 ∥ sid (32 bytes) ∥ u8(direction: 0x01 i2r, 0x02 r2i) ∥ u32be(epoch) ∥ u64be(seq)
```

The AAD has a fixed length, so no field can bleed into another. The record header carries no sender identifier or
time: the sender is implied by the direction and the key, and the time travels inside the plaintext.

### 9.3 Plaintext

```json
{ "content_type": "data", "sent_at": "2026-12-01T10:00:00Z", "body": { "...": "..." } }
```

in canonical form. `sent_at` is authenticated; the DCP-04 §6.3 cross-chain checks use it.

### 9.4 Content types

`established` (r2i, first record: `{session_id, accepted_capabilities, resolved_security_tier, rekey_interval,
session_expires_at}`), `data`, `rekey`, `rekey_request`, `rekey_response`, `close`
(`{reason, final_seq, audit_summary_hash}`). Rekey and close travel inside the protected channel; a `close` in clear
is ignored. The reasons of DCP-04 §4.4 stay. Unknown content types end the session.

### 9.5 Receiving

As the SDK session helpers already do (a window of 1000, each sequence accepted once, the window advances only after
the tag verifies), but per direction and epoch. A record whose `session_id` or direction does not match, whose epoch
is not the current or (during a rekey grace, §10) the previous one, or whose `seq` is not an integer in `[0, 2^24)`,
is refused before decryption.

## 10. Rekeying

When its send counter or byte count reaches the rekey interval (default 1000 records, as in DCP-04 §4.1; lower at
higher tiers if the profile says so) I starts a rekey; R asks for one with `rekey_request`. Only I initiates, and at
most one rekey is outstanding, so two rekeys never cross.

1. I sends a `rekey` record (epoch `n`) whose body is `{ "kem_share": {...fresh X-Wing pk...} }`.
2. R encapsulates and answers with `rekey_response` (epoch `n`), body `{ "kem_ciphertext_b64": "..." }`.
3. Both compute, where `C(rekey)` and `C(rekey_response)` are the canonical **whole plaintexts** of the two records
   (content type, `sent_at` and body):
   ```
   TH_rk   = H("dcp-a2a-r2 rekey" ∥ 0x00 ∥ sid ∥ u32be(n+1) ∥ u32be(len(C(rekey))) ∥ C(rekey)
             ∥ u32be(len(C(rekey_response))) ∥ C(rekey_response))
   MS[n+1] = HKDF-Extract(salt = Derive-Secret(MS[n], "derived", H("")), IKM = ss_new)
   ap_i2r[n+1] = Derive-Secret(MS[n+1], "i ap traffic", TH_rk)
   ap_r2i[n+1] = Derive-Secret(MS[n+1], "r ap traffic", TH_rk)
   ```
4. R sends with epoch `n+1` after sending `rekey_response`; I after receiving it. Because records may arrive out of
   order, each side accepts records of **both** epochs `n` and `n+1` for 30 s after its own switch, then erases every
   epoch-`n` secret and `MS[n]`. The next rekey ends that grace early: only the current epoch and the previous one are
   ever kept (§9.5).

Mixing a fresh KEM secret gives recovery across epochs against an attacker who learned epoch-`n` secrets but stays
passive during the rekey; an attacker who holds epoch-`n` secrets and is active can impersonate either side in the
rekey. A hash ratchet such as TLS KeyUpdate [TLS13 §4.6.3] gives no such recovery. `session_id` does not change on
rekey.

## 11. Versioning, extensions and negotiation without downgrade

- `protocols` lists, in preference order, the handshake revisions I supports; today only `"dcp-a2a/r2"`. R answers
  with the first one it supports in `protocol`. `signature_suites` works the same way. For `suites`, R must use the
  suite of `kem_share` (the only one I prepared a key for) or reject; a transcript-covered retry (as TLS 1.3
  HelloRetryRequest) is to be defined before a second suite is.
- Unknown values in offer lists and unknown members of `extensions` are **ignored** but stay in the hashed entry, so
  both signatures and both Finished MACs cover them. Removing or reordering an offer, or altering an extension, makes
  the handshake fail.
- **No fallback.** After a failed or rejected handshake an implementation MUST NOT retry with a shorter offer list.
  `A2A_REJECT` is unauthenticated; it may only end the attempt.
- **r1 is never spoken.** A message with `protocol_version: "2.0"` or without `protocols` is answered with
  `A2A_REJECT {reason: "unsupported_protocol"}` and never with an r1 message.
- **Directory pinning.** A directory that qualifies under §8.2 gains `a2a_protocols: ["dcp-a2a/r2"]` and
  `supported_algorithms.kem: ["XWING_SHA256_AES256GCM"]`; I refuses a responder that negotiates less than its signed
  directory advertises. This protects first contacts against version stripping once a later revision exists.
- A future revision gets a new identifier, new labels and a new signature context.

`A2A_REJECT` is `{ "type": "A2A_REJECT", "reason": "<code>", "protocols"?: [...] }`, with codes
`unsupported_protocol`, `unsupported_suite`, `unknown_agent`, `busy`, `authentication_failed`, `admission_failed`,
`mandate_verification_failed` and, with §12, `resumption_rejected`.

## 12. Resumption extension

Not proposed for a first implementation: a lost or expired session is replaced by a full handshake. If resumption
is wanted later, it is negotiated as an extension (`extensions.resumption`) and works as follows.

**Ticket.** After §7.6, each side may derive `res = Derive-Secret(MS, "resumption", TH(9))` and store a ticket: `res`,
**its own role** in that session, the peer's pair and bundle hash, the resolved tier, the accepted capabilities, and
the time of the original, signature-authenticated handshake. Tickets live at most `min(24 h from that original
handshake, the peer bundle's session_expires_at, the expiry of the peer's handshake keys)`; resuming never extends
this total lifetime (TLS 1.3 recommends limiting the total lifetime of keying material derived from the original
non-PSK handshake, taking into account the peer's certificate lifetime and revocation [TLS13 §4.6.1]).

```
ES          = HKDF-Extract(salt = 0^32, IKM = res)
rid         = hex(HKDF-Expand-Label(ES, "resumption id", "", 16))
binder_key  = Finished-Key(Derive-Secret(ES, "res binder",
                 H(u8(len(I_pair)) ∥ I_pair ∥ u8(len(R_pair)) ∥ R_pair)))   where X_pair = C([human_id, agent_id])
binder      = HMAC(binder_key, TH over the single entry C(RESUME without binder_b64))
HS          = HKDF-Extract(salt = Derive-Secret(ES, "derived", H("")), IKM = ss_new)
```

**Messages.**

```
I → R  A2A_RESUME   { type, protocols, suites, resumption_id: rid, kem_share, nonce, binder_b64 }
R → I  A2A_RESUMED  { type, protocol, suite, nonce, kem_ciphertext_b64, sealed_b64 }      sealed: { finished_b64 }
I → R  A2A_CONFIRM  { type, protocol, sealed_b64 }                                       sealed: { finished_b64 }
R → I  A2A_RECORD [established]
```

From `HS` on, the schedule is §6.3 with the transcript `e1 = C(RESUME)` (with binder), `e2 = C(RESUMED without
sealed_b64)`, `e3 = R finished over TH(2)`, `e4 = C(CONFIRM without sealed_b64)`, `e5 = I finished over TH(4)`; the
application secrets, the new `res` and the new `session_id` use `TH(5)`.

**Rules.**

- **Roles.** R accepts only a ticket it holds **as responder**, and I resumes only with a ticket it holds as
  initiator; the binder key mixes both pairs in a fixed initiator-then-responder order. A RESUME reflected back to
  its own sender therefore fails (the Selfie attack on TLS 1.3 PSK [SELFIE]).
- R verifies the binder, then **marks the ticket used before answering**; a used, unknown or expired `rid` gets
  `A2A_REJECT {reason: "resumption_rejected"}` and I runs a full handshake (a stronger path, not a downgrade).
- **Both** sides re-run the revocation part of admission (§8.1 rule 2) and check that the peer's principal is still in
  the trust set, before completing.
- R's fresh `nonce` and `kem_ciphertext` are the **challenge**: I's Finished covers them, so a replayed `A2A_RESUME`
  yields nothing without `res` and the ephemeral X-Wing private key.
- The resumed session has new keys, a new `session_id`, a new ticket and counters from 0; the old ticket is erased.
  The audit entry `a2a_session_resumed` records `previous_session_id`.
- Several instances of R behind one endpoint must share the "used" mark atomically, or not offer resumption.

## 13. Migration and coexistence

No SDK implements the `A2A_CONFIRM`, the `A2A_ESTABLISHED` or the key derivation of DCP-04 §3.4 (see the
implementation notes of [DCP-04](../../../spec/DCP-04.md)), so there is no r1 traffic to stay compatible with. The
proposed steps:

1. **Implementation**, behind a new API in each SDK that runs the whole state machine, with no caller-supplied
   session keys. TypeScript and Go first, then Python and Rust, with shared vectors from the first SDK onward.

   **Done on 02/12/2026** in the four SDKs, as source on `main`, not in a published version. The API is in the
   [API reference](../../API_REFERENCE.md#a2a-handshake-r2). The four SDKs replay the vectors of §14: every
   handshake message and record they produce matches them byte for byte. Python checks the ML-KEM half of X-Wing
   against recorded expanded keys (§15). This first implementation leaves out:

   - delegation: a non-null `delegation` is refused with `mandate_verification_failed`;
   - resumption (§12);
   - HelloRetry;
   - directory pinning (§11): the initiator passes the pair it expects;
   - the JSON schemas of the messages;
   - WASM.

   The r1 helpers are unchanged until the release that ships r2.
2. **Normative text**, once two SDKs interoperate on the vectors: DCP-04 §3 and the cryptographic parts of §4 replaced
   by r2; §1.2, §2.1 (composite directory signature, `a2a_protocols`), §5, §6 (counterparty pair), §8 and §9
   (conformance names r2) updated; DCP-09 §8, the A2A profile, the crypto profile (X-Wing), the admission profile
   (`a2a-peer-v1`) and DCP-AI v2.0 §4.1 (new context) updated; the §3 notice removed.
3. **Existing helpers.** The helpers that build r1 messages, and the session helpers that protect messages with a key
   the caller supplies, are deprecated in the release that ships r2, with a pointer to the new API, and removed at
   each SDK's next major release. They never interoperate with r2: the message types and fields differ. Internal
   hybrid KEM code is replaced by X-Wing; a sealed-bundle feature, if wanted later, would use HPKE [RFC9180] with
   `MLKEM768-X25519` [HPKE-PQ].

## 14. Planned test vectors

A new file `tests/interop/v2/a2a_r2_vectors.json`, consumed by the four SDKs (and WASM if it exposes r2), plus the
X-Wing vectors of [XWING] copied with attribution. The first implementation keeps them in that same file, in the
section `xwing_draft`, and the NIST KATs stay untouched. The vectors sign ML-DSA-65 deterministically. An SDK whose
ML-DSA-65 signing is randomized verifies these signatures and does not reproduce them.

**Positive.**

1. X-Wing: key generation from seed, encapsulation with fixed randomness, decapsulation (from [XWING]); combiner only
   (given `ss_M`, `ss_X`, `ct_X`, `pk_X`) for SDKs without seeded ML-KEM.
2. Labeled HKDF: every label of §6 and §10 (and §12) with fixed inputs.
3. Transcript: fixed HELLO, WELCOME, CONFIRM objects → `e1..e9`, `TH(1..9)`; the same HELLO re-encoded with other
   whitespace and member order → same `e1`.
4. Key schedule: fixed `ss` and transcript → `HS`, handshake secrets, keys, IVs, finished keys, `MS`, application
   secrets, `session_id`.
5. Full handshake with fixed ephemeral seeds, nonces and Ed25519/ML-DSA-65 keys, recorded as a transcript that each
   SDK must accept in the initiator and the responder roles.
6. Records: key, IV, epoch, seq, plaintext → nonce, AAD, ciphertext; both directions.
7. Rekey: fixed inputs → new secrets; records of both epochs accepted during the grace.
8. A HELLO with an unknown offer value and an unknown extension → accepted, and both are in `e1`.

**Negative** (each must fail at the stated step).

9. A peer that presents another agent's valid bundle without holding its passport keys → refused at `auth`.
10. Identity pair: a trusted principal's valid bundle for an `agent_id` that I expects under another `human_id` →
    refused (rule 3); the same for R's view of I when R's policy names the pair.
11. Any HELLO member or extension altered in transit (offer list, tier, `responder_agent_id`, `kem_share`) → R's
    signature or Finished fails at I.
12. Signature by a key not in the passport, by a revoked or expired key, with the wrong `role`, `human_id` or
    `agent_id`, with a classical-only `composite_sig`, or with a PQ component that does not verify.
13. A bundle that verifies but is not admitted (unknown principal); a revoked key that signed the bundle (not a
    handshake key).
14. `intended_verifier` naming another agent; expired `session_expires_at`; clock skew beyond 30 s.
15. X25519 part of `ct` replaced by an equivalent non-canonical encoding → different `ss`, Finished fails; a
    low-order `pk_X` or `ct_X` → all-zero X25519 output → abort, in every SDK.
16. ML-KEM encapsulation key failing the FIPS 203 §7.2 check → R refuses.
17. Sealed plaintext not in canonical form, with a duplicate key, a lone surrogate or a non-portable integer.
18. Records: reused `seq`, `seq` outside the window, record reflected to its sender (other direction), wrong epoch,
    wrong `session_id`, `seq ≥ 2^24`, plaintext above 2^20 bytes, tag failure (session ends).
19. `close` or `rekey` sent in clear → ignored; forged in a record → tag fails.
20. A directory with an Ed25519-only signature used to fill the trust set or pin versions → refused for that use.
21. Session past the peer bundle's `session_expires_at`; peer revoked mid-session → `close` with `revocation`.
22. Delegation: valid mandate chain whose leaf delegate is not the authenticated pair; missing delegator bundle.
23. An r1 `A2A_HELLO` (`protocol_version: "2.0"`) → `unsupported_protocol`, never an r1 answer.
24. `session_id` of a different length or case → refused.
25. With §12: replayed `A2A_RESUME` (used `rid`); a RESUME reflected to its sender (ticket held as initiator);
    resumption after revocation of the peer, or after its principal left the trust set; binder with a wrong `res` or
    wrong pairs; resumption past 24 h from the original handshake.

## 15. Impact on the SDKs, specifications and documentation

| SDK | X-Wing | Other primitives | Work |
|---|---|---|---|
| TypeScript `@dcp-ai/sdk` | `@noble/post-quantum` 0.5.4, already a dependency, exports `XWing` (same component order, combiner and label as [XWING]; its X25519 refuses an all-zero output) | `node:crypto` HKDF, AES-256-GCM, SHA-256; existing composite signing | New A2A r2 module (state machine, key schedule, records), schemas, vectors; deprecation of the r1 helpers. |
| Go `sdks/go/v2` | Composed from the Go 1.26 standard library: `crypto/mlkem` (accepts a 64-byte seed, so X-Wing key generation from seed is exact), `crypto/ecdh` X25519 (refuses an all-zero output) and `crypto/sha3`. `crypto/hpke` has the same KEM (`MLKEM768X25519`, id `0x647a`) but only behind HPKE. | `crypto/hkdf`, `crypto/aes` + `cipher.NewGCM`, existing composite signing | New r2 files in `dcp/v2`; deprecation of the r1 helpers. |
| Python `dcp-ai` | No packaged X-Wing; composed from `cryptography` (X25519, refuses all-zero), `hashlib.sha3_256` and `pqcrypto` ML-KEM-768 | `cryptography` HKDF and AESGCM (AESGCM is already used by the session helpers) | New r2 module. `pqcrypto` cannot derive ML-KEM keys from a seed. The SDK therefore keeps the expanded private key of its own key pair (§5.2). It checks the ML-KEM half of the key-generation and encapsulation vectors against their recorded expanded keys. Wire interoperability is unaffected. |
| Rust `dcp-ai` (and WASM) | `fips203` (present) + X25519 from `curve25519-dalek` (refusing a non-contributory output explicitly) + `sha3` (present) | New dependencies for HKDF/HMAC and AES-GCM (RustCrypto `hkdf`, `hmac`, `aes-gcm`) | New r2 module with its own record layer; WASM does not expose it. |

**Specifications and schemas:** DCP-04 (§1.2, §2.1, §3, §4, §5, §6, §8, §9 and the implementation notes), DCP-09 §8,
the A2A profile, the crypto profile, the admission profile (`a2a-peer-v1`), DCP-AI v2.0 §4.1 (one context) and §19,
`schemas/v2/a2a/*.schema.json` (new), the agent directory (`a2a_protocols`, composite signature), the changelog, the
API reference and the interop matrix, every public document in five languages. `dcp-jcs-v1` is used unchanged; the
new context is a new tag, not a change to an existing one; no NIST KAT changes.

## 16. Security argument and residual risks

| Goal | Why r2 meets it | Residual risk |
|---|---|---|
| G1 | The peer's composite signature covers `TH`, which contains both nonces, both KEM values, the full negotiation and its own pair (and, for I, R's identity and R's signature). Only the holder of the passport keys of an admitted bundle of that principal can produce it. Finished binds the identity to the key (SIGMA). Each side checks the pair, not the `agent_id`. | Authentication is as good as admission: a trusted principal key, or a stolen passport key not yet revoked, authenticates whoever holds it until revocation and the snapshot age limit catch up. Without a per-principal list of `agent_id` values, a principal can name its agents freely (only within its own `human_id`). |
| G2 | The only long-term secrets are signing keys; the session key comes from ephemeral X-Wing secrets erased after use. | Application secrets must be erased on schedule (rekey grace). |
| G3 | Every message, including ignored offers and extensions, is a transcript entry; signatures and MACs cover it; application keys derive from the full transcript. | A parser difference between implementations can make a handshake fail, never make the parties disagree (§6.1). |
| G4 | X-Wing is IND-CCA if either ML-KEM-768 or X25519 is [XWING-PAPER]; `pk` and `ct` are also in the transcript; the all-zero and encapsulation-key checks are pinned. | Correct X-Wing implementations; vectors §14. |
| G5 | Only with §12: binder bound to both pairs and roles, single-use ticket, responder's fresh nonce and KEM, both Finished MACs, new keys and identifiers, total lifetime from the original handshake. | Distributed responders must share the "used" mark. |
| G6 | Separate secrets, keys, IVs, AAD direction byte, per-direction counters; reflection fails at the tag. | — |
| G7 | Both signature components required; the classical component commits to the PQ kid; directories count only with a composite signature. | The trust set itself is operator configuration: its integrity is the operator's. |
| G8 | Offers are in the signed transcript, no fallback, pinning through qualifying directories, tier is a signed maximum. | A first contact without a qualifying directory has no pinning (only the transcript). |
| G9 | Lifetime cap from the peer's bundle and keys; revocation re-checked at rekeys and every `max_revocation_age`. | Up to `max_revocation_age` (default 300 s) between revocation and the end of the session. |

Other notes:

- **Responder identity** is revealed to anyone who sends a HELLO, as in TLS 1.3. `responder_agent_id` is visible
  to passive observers.
- **Denial of service.** R performs an encapsulation, a composite signature and admission work per HELLO before
  knowing I. Over connection-oriented transports (WebSocket, gRPC) there is no reflection to spoofed addresses; the
  rate limits of DCP-04 §8.3 stay. A stateless cookie (as in IKEv2 or the TLS HelloRetryRequest cookie) can be added
  in a later revision through §11 if needed.
- **Formal analysis.** Before the normative text is frozen, a Tamarin or ProVerif model of r2 is recommended
  (authentication of the pair, secrecy, agreement on the transcript, the rekey, and, if adopted, resumption including
  reflection), as TLS 1.3 and PQNoise were analysed.

## 17. Proposed choices and open questions

Where a row applies to code, the first implementation (§13) follows the proposed answer. It applies the rules of §8.1
directly; no `a2a-peer-v1` profile is published. The r1 helpers, `x25519-ml-kem-768` and the directories are
unchanged.

| Question | Proposed answer |
|---|---|
| Classical-only handshake signatures for the `routine` tier? | No: always composite (G7, one code path). |
| Admission profile for A2A peers | A new versioned profile `a2a-peer-v1` (§8.1), rather than `strict-v1` with per-peer bundles. |
| Resumption | Not in a first implementation; §12 stays a specified extension. |
| Encrypted identities in WELCOME and CONFIRM | Yes: it protects I and the mandates; for R it costs nothing extra. |
| r1 helpers | Deprecated when r2 ships; removed at each SDK's next major release. |
| KEM identifier | `XWING_SHA256_AES256GCM`; `x25519-ml-kem-768` retired. |
| Agent directories used for trust or pinning | A composite signature required (a change to DCP-04 §2.1). |
| Python X-Wing key generation from seed | Settled in the first implementation: the expanded private key of its own key pair (§5.2, §15). |

## 18. References

Checked against the primary sources on 01/12/2026.

- [TLS13] E. Rescorla, *The Transport Layer Security (TLS) Protocol Version 1.3*, RFC 8446, August 2018,
  <https://www.rfc-editor.org/rfc/rfc8446>. Obsoleted by RFC 9846 (July 2026), which keeps the protocol and renumbers
  part of §4: CertificateVerify §4.5.2, Finished §4.5.3, downgrade protection §4.2.3, pre-shared key exchange modes
  §4.3.9, pre-shared key §4.3.11 (binders §4.3.11.2), KeyUpdate §4.7.3; the transcript-hash section moves too. §5.3,
  §7.1 and §7.3 keep their numbers. Section numbers in this document are those of RFC 8446.
- [RFC9180] R. Barnes, K. Bhargavan, B. Lipp, C. Wood, *Hybrid Public Key Encryption*, RFC 9180, February 2022
  (§4.1 DHKEM `kem_context`, §5.1 key schedule, §5.2 `ComputeNonce`).
- [RFC5869] H. Krawczyk, P. Eronen, *HMAC-based Extract-and-Expand Key Derivation Function (HKDF)*, RFC 5869, May 2010.
- [RFC7748] A. Langley, M. Hamburg, S. Turner, *Elliptic Curves for Security*, RFC 7748, January 2016 (§5: mask the
  high bit and accept non-canonical u-coordinates; §6.1: optional all-zero check).
- [RFC10024] RFC 10024, August 2026, Proposed Standard: the hybrid `X25519MLKEM768` key exchange for TLS 1.3
  (formerly draft-ietf-tls-ecdhe-mlkem; §4.3 shared secret order and all-zero check, §6 security considerations).
  Its companion design document draft-ietf-tls-hybrid-design is now RFC 9954.
- [XWING] D. Connolly, P. Schwabe, B. Westerbaan, *X-Wing: general-purpose hybrid post-quantum KEM*,
  draft-connolly-cfrg-xwing-kem-11, 23/09/2026, Independent Submission stream, Informational (§5.1 sizes, §5.2 key
  generation from a seed, §5.3 combiner, §5.5.1 caching the expanded key).
- [XWING-PAPER] M. Barbosa, D. Connolly, J. Duarte, A. Kaiser, P. Schwabe, K. Varner, B. Westerbaan, *X-Wing: The
  Hybrid KEM You've Been Looking For*, IACR Communications in Cryptology 1(1), 2024, ePrint 2024/039.
- [HPKE-PQ] draft-ietf-hpke-pq-05, 06/07/2026, *Post-Quantum and Post-Quantum/Traditional Hybrid Algorithms for HPKE*
  (`MLKEM768-X25519`, KEM id `0x647a`).
- [HYBRID-KEMS] draft-irtf-cfrg-hybrid-kems-12, 06/07/2026, *Hybrid PQ/T Key Encapsulation Mechanisms* (§5.1.3
  C2PRI combiner, §6.1.2 C2PRI property).
- [KEMCOMB] F. Giacon, F. Heuer, B. Poettering, *KEM Combiners*, PKC 2018, ePrint 2018/024.
- [CDM24] C. Cremers, A. Dax, N. Medinger, *Keeping Up with the KEMs: Stronger Security Notions for KEMs and
  Automated Analysis of KEM-based Protocols*, ACM CCS 2024, ePrint 2023/1933.
- [SCHMIEG] S. Schmieg, *Unbindable Kemmy Schmidt: ML-KEM is neither MAL-BIND-K-CT nor MAL-BIND-K-PK*, ePrint 2024/523.
- [SELFIE] N. Drucker, S. Gueron, *Selfie: reflections on TLS 1.3 with PSK*, Journal of Cryptology 34(3), 2021,
  ePrint 2019/347.
- [Noise] T. Perrin, *The Noise Protocol Framework*, revision 34, 11/07/2018 (§5.2 `MixHash`, `Split`; §6
  prologue; §7.5 XX and IK; §7.8 identity hiding; §11.2 channel binding).
- [PQNOISE] Y. Angel, B. Dowling, A. Hülsing, P. Schwabe, F. Weber, *Post Quantum Noise*, ACM CCS 2022, ePrint 2022/539.
- [KEMTLS] P. Schwabe, D. Stebila, T. Wiggers, *Post-Quantum TLS Without Handshake Signatures*, ACM CCS 2020,
  ePrint 2020/534.
- [SIGMA] H. Krawczyk, *SIGMA: The "SIGn-and-MAc" Approach to Authenticated Diffie-Hellman and Its Use in the IKE
  Protocols*, CRYPTO 2003, LNCS 2729 (full version §3.1 on identity misbinding).
- [UKS] S. Blake-Wilson, A. Menezes, *Unknown Key-Share Attacks on the Station-to-Station (STS) Protocol*, PKC 1999,
  LNCS 1560.
- [FIPS203] NIST, *Module-Lattice-Based Key-Encapsulation Mechanism Standard*, FIPS 203, 13/08/2024 (§7.2 input
  checking for encapsulation).
- [FIPS204] NIST, *Module-Lattice-Based Digital Signature Standard*, FIPS 204, 13/08/2024.
- [SP800-38D] NIST, *Recommendation for Block Cipher Modes of Operation: Galois/Counter Mode (GCM) and GMAC*,
  SP 800-38D, 2007 (§8.3 invocation limits).
