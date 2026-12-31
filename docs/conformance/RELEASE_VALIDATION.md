# Release validation

After a release is published, [`tools/release-validation`](../../tools/release-validation/README.md)
installs the published packages from their official registries, as a new consumer would, and runs the
external conformance catalogs against what was installed. This page says what that shows, what has
been run so far, and what it does not cover. The tool's README is the reference for running it.

## What it covers

Six versions, through nine lanes: the four SDKs, the WebAssembly package and the CLI published on
31/12/2026 ([audit dossier](AUDIT_DOSSIER.md#publication-of-31122026)):

| Published version | Lanes |
|---|---|
| npm `@dcp-ai/sdk` 2.6.0 | `npm-sdk` |
| npm `@dcp-ai/wasm` 2.3.0 | `npm-wasm-node` (Node) and `npm-wasm-browser` (a real Chrome) |
| npm `@dcp-ai/cli` 2.3.0 | `npm-cli` |
| PyPI `dcp-ai` 2.13.0 | `pypi-wheel` (the wheel) and `pypi-sdist` (the sdist, built from source) |
| Go module `sdks/go/v2` v2.16.0 | `go` |
| crates.io `dcp-ai` 2.16.0 | `crates-default` and `crates-otlp` (with the `otlp` feature) |

Each lane installs its package into a temporary directory with an environment built for it, checks
that the bytes downloaded are the published ones and that what is installed or compiled is those
bytes, and only then runs the evidence:

- **60 catalog cells.** The eight external catalogs of the
  [conformance kit](../../tools/conformance/README.md) on six lanes (the SDK, the two Python lanes, Go
  and the two Rust lanes), and the six that apply to the WebAssembly API on its two lanes. The CLI lane
  has no catalog. That is 6254 cases with the catalogs at this revision. The default catalog is version 1.1.0, which
  checks `dcp-jcs-v1` Erratum 1; the campaigns for earlier versions used its version 1.0.0.
- **103 direct cases** of the public `DcpWasm` API in the browser.
- **Four of the five CLI suites** (218 tests) against the installed CLI, and their negative control.
- **58 controls** in the same run. Some are positives that must pass; the others are altered copies of
  the real reports, inverted expectations, injected faults, timeouts and local origins, each of which
  must be refused in the way required of it.

It adds no catalog and no expectation of its own. The expectations are the kit's, committed in this
repository.

## What a result means

- **PASS** needs all of the above in one run. It states that these artifacts, with these hashes,
  obtained from these registries, passed these catalogs with the kit at this revision in this
  environment. It is not a certification, and it says nothing about an environment that was not run.
- **PARTIAL** is a selection of lanes or catalogs without failures. It is a diagnostic and is never
  reported as a pass.
- **A discrepancy** means an installed artifact answered and the committed expectation does not match.
- **An error** means there was no valid answer to judge: the registry, the network, a toolchain, an
  identity that does not match, a report that is incomplete or not of this run. An error is never
  counted as a rejection by the protocol, and never as a pass.

Installing a package and proving where it came from is not conformance. Only the catalog cells and
blocks are evidence about behavior.

The tool changes nothing in the protocol: the canonicalization profile `dcp-jcs-v1`, the core, the
SDKs and the catalogs are used as they are.

## What has been run

For the six versions published on 31/12/2026, one complete campaign, on 31/12/2026, after the
publication:

| Item | Observed |
|---|---|
| Result | PASS: 60 cells (6254 of 6254 cases), 103 direct cases, 218 CLI tests, the negative control, 58 controls |
| Mode | `locked` (the committed locks) |
| Host | macOS on Apple silicon (arm64), Node 22.15.0, npm 11.3.0 |
| Python | CPython 3.12.2, arm64 |
| Go | go1.27.5 darwin/arm64 |
| Rust | cargo and rustc 1.93.1, aarch64 |
| Browser | Google Chrome 159.0.8154.113 |
| Report | run `d8f9388a-279a-4f9c-8c29-c0309c9a16f6`, `report.json` SHA-256 `adafe9ae31ef29442c08ab3c827a83609e20c34a6e89aa308c64894fe088df14` |

It ran from `main` at `ceed930f` with the manifest, the consumers and the locks of these versions. The
locks were resolved just before, in `fresh` mode from the registries: on that host, and the Linux x86_64
Python locks in a container on the same host (Ubuntu 24.04, CPython 3.12.3, emulated), where the two Python
lanes gave 16 of 16 cells and 1682 cases (PARTIAL; run `35fcd879-73fd-4b78-a915-7548ecee9dbe`, `report.json` SHA-256
`4418ac071d5dee9d24de45255af08d0ac45b2873120249db1f19338878645deb`).

The complete campaign also passed on GitHub on 31/12/2026, with the same counts, in `locked` mode on an
Ubuntu 24.04 x86_64 GitHub-hosted runner, from the pull request that added these versions (#203):
[Release validation #53004515765](https://github.com/dcp-ai-protocol/dcp-ai/actions/runs/53004515765).

For the four SDK versions published on 30/11/2026 and the two published on 09/11/2026, the
complete campaign passed on GitHub on 01/12/2026: the workflow ran all nine lanes in `locked` mode
on an Ubuntu 24.04 x86_64 GitHub-hosted runner.

| Item | Observed |
|---|---|
| Result | PASS: 60 cells (6142 of 6142 cases), 103 direct cases, 218 CLI tests, the negative control, 58 controls |
| GitHub | [Release validation #46654084810](https://github.com/dcp-ai-protocol/dcp-ai/actions/runs/46654084810) |
| Run | `4be39866-9eb2-4244-85e9-10acb6f23177` |
| UTC | `2026-12-01T13:15:54.317Z` – `2026-12-01T13:21:32.852Z` |
| Node / npm | 22.23.5 / 10.9.9 |
| Python / pip | CPython 3.12.16 x86_64 / 25.0.1 |
| Go | 1.26.10 linux/amd64 |
| Rust | cargo / rustc 1.100.1, x86_64-unknown-linux-gnu |
| Chrome | Google Chrome 158.0.8127.36 |
| `report.json` SHA-256 | `44073487a1d0affa35b8d2e8a6206e61dfb37d2a4224ae63625d8100ca8cacce` |

Its Linux x86_64 Python locks were resolved just before, in `fresh` mode on the same kind of
runner ([wheel](https://github.com/dcp-ai-protocol/dcp-ai/actions/runs/46653295089),
[sdist](https://github.com/dcp-ai-protocol/dcp-ai/actions/runs/46653301103)); each of those runs selects
one lane and ends as PARTIAL. The other locks come from `fresh` runs from the registries on macOS
arm64 on 30/11/2026, which are selections, not campaigns. The two Python and the two Rust lanes
(`590bd5a5-01f4-4836-af65-96823114f906`, `report.json` SHA-256 `e2fd7e5b4edf8c9f59737dd62fedf460f339b5d7fca762262950f1f6f59c7807`)
and the Go lane
(`7f0169c8-8050-426a-b2af-f34af8e15845`, `report.json` SHA-256 `e17a3649ef5f312e4748f32a3f0404c029f74848b99e9b2b44d200f54b30edca`)
gave 40 of 40 cells and 4135 cases without failures (PARTIAL). The npm lock comes from a separate
run of the npm lanes; only its `@dcp-ai/sdk` entry changed.

For the versions published on 09/11/2026, one complete campaign, on 10/11/2026, from a copy of
the repository with only its public files:

| Item | Observed |
|---|---|
| Result | PASS: 60 cells (6142 of 6142 cases), 103 direct cases, 218 CLI tests, the negative control, 58 controls |
| Mode | `locked` (the committed locks) |
| Host | macOS on Apple silicon (arm64), Node 22.15.0, npm 11.3.0 |
| Python | CPython 3.12.2, arm64 |
| Go | go1.26.10, which on this host builds `darwin/amd64`: the Go binary that was validated is amd64 |
| Rust | cargo and rustc 1.93.1, aarch64 |
| Browser | Google Chrome 157.0.8103.50. Its user agent is a reduced one and does not say which architecture ran |
| Report | run `dfeaa975-f449-4947-8238-32bb3f372d87`, `report.json` SHA-256 `2b5c4c109b76038c693c73ab6485a3a3634949790fd57648637deaf9a23b7ee7` |

The report and its files are kept by the maintainers; they are not in the repository.

Also run, and not a campaign: the two Python lanes with the first catalog in a Linux x86_64 container
(Ubuntu 24.04, CPython 3.12.3, emulated on the same host), in `fresh` and in `locked` mode. That is
where the first Linux lock came from.

**The complete GitHub campaign for those versions passed.** On 10/11/2026 (11/11/2026 in UTC), the workflow ran all nine lanes in `locked` mode on an Ubuntu 24.04 x86_64 GitHub-hosted runner. The retained evidence was independently checked: all 60 cells (6142 cases), 103 direct browser cases, 218 CLI tests, the exact four-failure negative control and 58 controls passed; the tool tests passed 37/37 with no skips.

| Item | Observed |
|---|---|
| GitHub | [Release validation #42936377966](https://github.com/dcp-ai-protocol/dcp-ai/actions/runs/42936377966) |
| Run | `29adf7d3-14a9-4ad8-b57b-d3f3e5bcc628` |
| UTC | `2026-11-11T01:06:03.656Z` – `2026-11-11T01:12:52.962Z` |
| Node / npm | 22.23.4 / 10.9.9 |
| Python / pip | CPython 3.12.16 x86_64 / 25.0.1 |
| Go | 1.26.10 linux/amd64 |
| Rust | cargo / rustc 1.99.1, x86_64-unknown-linux-gnu |
| Chrome | Google Chrome 156.0.8078.79 |
| `report.json` SHA-256 | `d0b5da90f06b204ae46677a8fbaeb54d6f3b1620c204f8aea2d33a7efedac84f` |

The workflow runs on relevant pull requests and on demand, with read-only repository access and no publishing step. Its artifacts are retained for 30 days. The archives were rehashed independently and their source-tree digests matched the installed-tree checks recorded before `--clean` removed the consumers; this does not claim a second inspection of those removed files.

## Running it

```bash
node --test tools/release-validation/release-validation.test.mjs
node tools/release-validation/run.mjs --python "/path/to/python3.12" --go "/path/to/go" --cargo "$(rustup which cargo)"
```

The first command uses no external network (one test serves an index from a loopback HTTP server).
The second downloads from npm, PyPI, the Go proxy and crates.io, and needs Chrome. `--lane` and
`--catalog` select a part of it, which ends as PARTIAL. In CI, start the *Release validation* workflow
by hand. Requirements, options and the layout of the report are in the
[tool's README](../../tools/release-validation/README.md).

Third-party dependencies come from committed locks (`locked`, the default) or are resolved at that
moment (`fresh`). The Python locks exist for CPython 3.12 on macOS arm64 and on Linux x86_64; on any
other interpreter or platform the Python lanes need `fresh`.

## Not covered

- Any version other than the six above, and anything not published to those registries: the framework
  integrations, the Docker images, the project templates, the services and the contracts.
- The `init`, `sign` and `demo` commands of the CLI, new or rewritten in 2.3.0. The suite of the first two,
  `cli/__tests__/init-sign.test.mjs`, is not in the campaign.
- Operating systems, architectures, interpreters and browsers that were not run. In particular: no
  Windows and no browser other than Chrome.
- The host's own tools. npm, pip, Go, cargo, rustc, the C compiler and Chrome are used as found and
  recorded, not pinned.
- The properties the catalogs themselves do not cover. Their limits are in the
  [conformance kit](../../tools/conformance/README.md) and in the
  [audit dossier](AUDIT_DOSSIER.md#known-limits-and-exclusions).
