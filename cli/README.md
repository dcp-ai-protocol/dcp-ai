# @dcp-ai/cli

Command-line tool for the Digital Citizenship Protocol for AI agents (DCP-AI). `dcp-ai verify` checks the signatures and the structure of a bundle file, and `dcp-init` sets up a directory for an agent. It needs Node.js 18 or later.

## Installation

```bash
npm install -g @dcp-ai/cli@^2.2.0
dcp-ai --version
```

Version 2.2.0 requires `@dcp-ai/sdk` `^2.4.0`, which npm installs with it. For the versions available in the registry, see [Published versions](../docs/README.md#published-versions).

## Commands

| Command | What it does |
|---|---|
| `dcp-ai verify <bundle.json> [--no-pin]` | Verifies a bundle file: a V2 bundle with the normative V2 verifier of `@dcp-ai/sdk`, a V1 file with its Ed25519 signature over the canonical bundle |
| `dcp-ai demo [directory]` | Creates an MCP server that signs a receipt per call, runs it and verifies the receipts (2.3.0 or later) |
| `dcp-ai init` | Creates a signed identity in `.dcp/` of the current directory |
| `dcp-ai status` | Shows the configuration found in `.dcp/` |
| `dcp-ai sign <bundle.json>` | Signs an unsigned V2 bundle with that identity |
| `dcp-ai info` | Shows the protocol version and the capabilities |
| `dcp-ai --version` | Prints the CLI version and the protocol version |

## Demo

`dcp-ai demo` copies a small MCP server and its client into `dcp-mcp-demo/`, or the directory you name, installs their dependencies from npm and runs them. The client calls two tools: one runs, and the policy blocks the other. It verifies both receipts, checks that an altered one is rejected and keeps the first in `receipt.json`. The code is yours to change: `server.js` is about 30 lines.

## Identity

```bash
dcp-ai init --name "Example Operator" --jurisdiction ES
```

`dcp-ai init` (also `dcp-init`) asks for the name of the responsible person or organization, its type, a jurisdiction, a framework and a default security tier. With `--name` and `--jurisdiction` it asks nothing; `--entity-type` (`natural_person` or `organization`), `--framework` and `--tier` replace the other defaults.

It creates Ed25519 and ML-DSA-65 keys with `@dcp-ai/sdk` and writes:

- `.dcp/identity.json`: the Responsible Principal Record, signed with both keys
- `.dcp/passport.json`: the Agent Passport, signed with both keys
- `.dcp/keys/`: the key files, those of the secret keys with mode `0600` (Windows ignores it), and a `.gitignore` that keeps the folder out of Git
- `.dcp/config.json`: the answers of the wizard

The principal and the agent share the keys, and the records carry one session nonce, so an identity serves one session. `init` never replaces an existing one.

`dcp-ai sign` takes a bundle that `BundleBuilderV2` of `@dcp-ai/sdk` built from those two records, adds the composite signature of the manifest, verifies the result and writes it over the file. It writes nothing if the signed bundle would not verify. Without an expiry in the manifest, `@dcp-ai/sdk` releases after 2.5.0 add the default one of the security tier (4 hours for `standard`); `sign` prints it.

**Versions.** This section describes 2.3.0, which is not published yet; a checkout of `main` already behaves like it and still prints 2.2.0. The `init` of 2.2.0 and earlier writes simulated ML-DSA-65 keys and unsigned records that are not V2 artifacts, and its `sign` writes a signature that no DCP verifier accepts. Do not reuse that `.dcp/`: move it away and run `init` again.

## Verification and exit codes

`dcp-ai verify` exits with 0 when the bundle is VALID. It exits with 1 when the bundle is INVALID, when the file cannot be read or parsed, and for the pre-normative V2 envelope. It looks for a `.dcp/` directory in the current directory and then in each parent: a key in `.dcp/keys/ed25519_public.key` pins the expected signer, and without one the keys come from the bundle itself. With `--no-pin` they always do: use it for a bundle that somebody else signed.

VALID is a result about signatures and structure only. It does not establish that the principal is trusted, it is not an admission decision under a trust set or a profile, and it authorizes no action; those are separate steps of the application (see [ADMISSION.md](../docs/ADMISSION.md)).

## Ed25519 P-ED-1 in 2.2.0

`dcp-ai verify` rejects an Ed25519 signature whose public key or R is not a canonical encoding, or is a point of order dividing 8, as well as one with S ≥ L: it prints INVALID and exits with 1. Keep failing evidence as it is; sign again with the same key when it meets P-ED-1, rotate a non-canonical public key and replace a key of small order. See the [changelog](../CHANGELOG.md#unreleased) and the [crypto profile](../spec/profiles/crypto/README.md).

## Limits

- The CLI runs no admission, mandate chain or activation, and authorizes no action.
- `dcp-ai init` keeps unencrypted secret keys in `.dcp/keys/`. Keep that directory out of version control and away from shared locations.
- [TESTING.md](TESTING.md) explains how the repository tests the CLI against the SDK built from the same checkout.
