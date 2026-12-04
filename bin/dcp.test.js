// The reference CLI confines every path it reads or writes to the working directory.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildV2Examples } from "../scripts/generate-v2-examples.js";

const CLI = fileURLToPath(new URL("./dcp.js", import.meta.url));
const run = (cwd, ...args) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: "utf8" });

function sandbox() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dcp-cli-"));
  const work = path.join(root, "work");
  const outside = path.join(root, "outside");
  fs.mkdirSync(work);
  fs.mkdirSync(outside);
  return { root, work, outside };
}

test("a symlink inside the working directory cannot read a file outside it", () => {
  const { work, outside } = sandbox();
  fs.writeFileSync(path.join(outside, "secret.json"), JSON.stringify({ intent_id: "outside" }));
  fs.symlinkSync(path.join(outside, "secret.json"), path.join(work, "intent.json"));
  const r = run(work, "intent-hash", "intent.json");
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stderr, /outside the allowed working directory/);
});

test("a symlinked directory inside the working directory cannot reach outside it", () => {
  const { work, outside } = sandbox();
  fs.writeFileSync(path.join(outside, "intent.json"), JSON.stringify({ intent_id: "outside" }));
  fs.symlinkSync(outside, path.join(work, "linked"));
  const r = run(work, "intent-hash", "linked/intent.json");
  assert.equal(r.status, 2, r.stdout + r.stderr);
});

test("keys cannot be written through a dangling symlink to a file outside", () => {
  const { work, outside } = sandbox();
  const target = path.join(outside, "planted");
  fs.mkdirSync(path.join(work, "keys"));
  fs.symlinkSync(target, path.join(work, "keys", "secret_key.txt"));
  const r = run(work, "keygen", "keys");
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.equal(fs.existsSync(target), false);
});

test("ordinary paths inside the working directory still work", () => {
  const { work } = sandbox();
  fs.writeFileSync(path.join(work, "intent.json"), JSON.stringify({ intent_id: "inside" }));
  assert.equal(run(work, "intent-hash", "intent.json").status, 0);
  const keygen = run(work, "keygen", "keys");
  assert.equal(keygen.status, 0, keygen.stdout + keygen.stderr);
  assert.ok(fs.existsSync(path.join(work, "keys", "secret_key.txt")));
});

test("key rotation cannot read key directories outside", () => {
  const { work, outside } = sandbox();
  fs.writeFileSync(path.join(outside, "kid.txt"), "outside-kid\n");
  for (const args of [["keys", "rotate", "--key-dir", outside]]) {
    const r = run(work, ...args);
    assert.equal(r.status, 2, `${args.join(" ")}: ${r.stdout}${r.stderr}`);
    assert.doesNotMatch(r.stdout, /outside-kid/);
  }
  fs.mkdirSync(path.join(work, "keys"));
  fs.symlinkSync(path.join(outside, "kid.txt"), path.join(work, "keys", "kid.txt"));
  const rotate = run(work, "keys", "rotate", "--key-dir", "keys");
  assert.equal(rotate.status, 2, rotate.stdout + rotate.stderr);
  assert.doesNotMatch(rotate.stdout, /outside-kid/);
});

test("the governance commands are removed, and say so", () => {
  const { work } = sandbox();
  for (const sub of ["ceremony", "sign-advisory", "verify-advisory"]) {
    const r = run(work, "governance", sub);
    assert.equal(r.status, 2, r.stdout + r.stderr);
    assert.match(r.stderr, /dcp governance was removed/);
  }
  assert.doesNotMatch(run(work, "help").stdout, /dcp governance/);
});

test("a secret key replaces a hard link instead of writing through it, and gets mode 0600", () => {
  const { work, outside } = sandbox();
  const loot = path.join(outside, "loot");
  fs.writeFileSync(loot, "untouched");
  fs.chmodSync(loot, 0o666);
  fs.mkdirSync(path.join(work, "keys"));
  fs.linkSync(loot, path.join(work, "keys", "secret_key.txt"));
  const r = run(work, "keygen", "keys");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(fs.readFileSync(loot, "utf8"), "untouched");
  if (process.platform !== "win32") {
    assert.equal(fs.statSync(path.join(work, "keys", "secret_key.txt")).mode & 0o777, 0o600);
  }
});

test("an existing secret key file with a wider mode ends up 0600", { skip: process.platform === "win32" }, () => {
  const { work } = sandbox();
  fs.mkdirSync(path.join(work, "keys"));
  fs.writeFileSync(path.join(work, "keys", "secret_key.txt"), "old");
  fs.chmodSync(path.join(work, "keys", "secret_key.txt"), 0o644);
  assert.equal(run(work, "keygen", "keys").status, 0);
  assert.equal(fs.statSync(path.join(work, "keys", "secret_key.txt")).mode & 0o777, 0o600);
});

test("the CLI runs its own tools, not a tools/ directory planted in the working directory", () => {
  const { work } = sandbox();
  const marker = path.join(work, "planted-ran");
  fs.mkdirSync(path.join(work, "tools"));
  fs.writeFileSync(path.join(work, "tools", "validate.js"), `require("fs").writeFileSync(${JSON.stringify(marker)}, "x");`);
  const repo = path.dirname(path.dirname(CLI));
  fs.copyFileSync(path.join(repo, "schemas", "v1", "intent.schema.json"), path.join(work, "intent.schema.json"));
  fs.copyFileSync(path.join(repo, "tests", "conformance", "examples", "intent.json"), path.join(work, "intent.json"));
  run(work, "validate", "intent.schema.json", "intent.json");
  assert.equal(fs.existsSync(marker), false);
});

test("audit gaps never counts Gap #4 (governance advisories) or #11 (HSM) as closed, whatever files exist", () => {
  const { work } = sandbox();
  // Every file `audit gaps` looks for, the removed hsm-provider.ts included, each with every marker.
  const markers = "pq_only HsmCryptoProvider executeGovernanceCeremony autoApplyAdvisoriesToPolicy Key Rotation Ceremony Normative Specification";
  for (const file of [
    "sdks/typescript/src/core/key-recovery.ts", "sdks/typescript/src/core/blinded-rpr.ts",
    "schemas/v2/jurisdiction_attestation.schema.json", "sdks/typescript/src/core/algorithm-advisory.ts",
    "sdks/typescript/src/core/multi-party-auth.ts", "sdks/typescript/src/core/dual-hash.ts",
    "integrations/fastapi/__init__.py", "api/proto/dcp.proto", "bin/dcp.js",
    "sdks/typescript/src/providers/ml-dsa-65.ts", "sdks/typescript/src/providers/hsm-provider.ts", "server/index.js",
    "sdks/typescript/src/core/emergency-revocation.ts", "sdks/typescript/src/core/verify-v2.ts",
    "sdks/typescript/src/core/governance.ts", "spec/DCP-AI-v2.0.md",
  ]) {
    fs.mkdirSync(path.dirname(path.join(work, file)), { recursive: true });
    fs.writeFileSync(path.join(work, file), markers);
  }
  const r = run(work, "audit", "gaps");
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /❌ Gap #11: Secure Memory \/ HSM Provider\n\s+Open: no HSM backend in this repository\n/);
  assert.match(r.stdout, /❌ Gap # 4: Algorithm Deprecation Protocol\n\s+Open: no reviewed design for governance-signed advisories yet\n/);
  assert.equal(r.stdout.match(/✅ Gap #/g).length, 11);
  assert.doesNotMatch(r.stdout, /ALL 13 GAPS|HsmCryptoProvider|Governance ceremony|Advisory auto-response/);
});

test("the working directory or another directory is not a file to write", () => {
  const { root, work } = sandbox();
  fs.mkdirSync(path.join(work, "kk"));
  assert.equal(run(work, "keygen", "kk").status, 0);
  fs.writeFileSync(path.join(work, "b.json"), "{}");
  fs.writeFileSync(path.join(work, "advisory.json"), JSON.stringify({ advisory_id: "a" }));
  for (const args of [
    ["sign-bundle", "b.json", "kk/secret_key.txt", "."],
    ["sign-bundle", "b.json", "kk/secret_key.txt", "kk"],
  ]) {
    const r = run(work, ...args);
    assert.equal(r.status, 2, `${args.join(" ")}: ${r.stdout}${r.stderr}`);
    assert.match(r.stderr, /is a directory/);
  }
  assert.deepEqual(fs.readdirSync(root).sort(), ["outside", "work"]);
});

test("a reconstructed recovery secret goes to a 0600 file, never to the terminal", { skip: process.platform === "win32" }, () => {
  const { work } = sandbox();
  assert.equal(run(work, "recovery-setup", "--threshold", "2", "--shares", "3", "recovery").status, 0);
  const shares = ["recovery/share_1.txt", "recovery/share_3.txt"];
  const config = ["--config", "recovery/recovery_config.json"];
  assert.equal(run(work, "recovery-reconstruct", ...shares, ...config).status, 2, "--out is required");
  assert.equal(run(work, "recovery-reconstruct", ...shares, "--out", "master.txt").status, 2, "--config is required");
  const r = run(work, "recovery-reconstruct", ...shares, ...config, "--out", "master.txt");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const secret = fs.readFileSync(path.join(work, "master.txt"), "utf8").trim();
  assert.match(secret, /^[0-9a-f]{128}$/);
  assert.ok(!(r.stdout + r.stderr).includes(secret));
  assert.equal(fs.statSync(path.join(work, "master.txt")).mode & 0o777, 0o600);
});

test("recovery-reconstruct refuses fewer shares than the config's threshold, and repeated or unlisted shares", () => {
  const { work } = sandbox();
  assert.equal(run(work, "recovery-setup", "--threshold", "3", "--shares", "4", "recovery").status, 0);
  const config = ["--config", "recovery/recovery_config.json", "--out", "master.txt"];
  const few = run(work, "recovery-reconstruct", "recovery/share_1.txt", "recovery/share_2.txt", ...config);
  assert.equal(few.status, 2);
  assert.match(few.stderr, /needs 3 shares/);
  fs.copyFileSync(path.join(work, "recovery/share_1.txt"), path.join(work, "copy.txt"));
  const repeated = run(work, "recovery-reconstruct", "recovery/share_1.txt", "copy.txt", "recovery/share_2.txt", ...config);
  assert.equal(repeated.status, 2);
  assert.equal(fs.existsSync(path.join(work, "master.txt")), false);
  // A copy of share 1 relabelled 3 still carries share 1.
  const relabelled = JSON.parse(fs.readFileSync(path.join(work, "recovery/share_1.txt"), "utf8"));
  fs.writeFileSync(path.join(work, "relabelled.txt"), JSON.stringify({ ...relabelled, index: 3 }));
  assert.equal(run(work, "recovery-reconstruct", "recovery/share_1.txt", "relabelled.txt", "recovery/share_2.txt", ...config).status, 2);
  fs.writeFileSync(path.join(work, "null.json"), "null");
  assert.equal(run(work, "recovery-reconstruct", "recovery/share_1.txt", "recovery/share_2.txt", "recovery/share_4.txt",
    "--config", "null.json", "--out", "master.txt").status, 2);
  const onConfig = run(work, "recovery-reconstruct", "recovery/share_1.txt", "recovery/share_2.txt", "recovery/share_4.txt",
    "--config", "recovery/recovery_config.json", "--out", "recovery/recovery_config.json");
  assert.equal(onConfig.status, 2, "--out cannot overwrite the config");
  const onShare = run(work, "recovery-reconstruct", "recovery/share_1.txt", "recovery/share_2.txt", "recovery/share_4.txt",
    "--config", "recovery/recovery_config.json", "--out", "recovery/share_4.txt");
  assert.equal(onShare.status, 2, "--out cannot overwrite a share");
  const ok = run(work, "recovery-reconstruct", "recovery/share_1.txt", "recovery/share_2.txt", "recovery/share_4.txt", ...config);
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
});

test("emergency-revoke reads the secret from a file or standard input, never from an argument", () => {
  const { work } = sandbox();
  const secret = "ab".repeat(32);
  const token = run(work, "emergency-revoke", "--agent", "agent:x", "--token", secret);
  assert.equal(token.status, 2);
  assert.match(token.stderr, /--token is no longer accepted/);
  // A closed port on this machine: the request fails after the secret was read and checked.
  fs.writeFileSync(path.join(work, "secret.txt"), `${secret}\n`);
  const endpoint = ["--endpoint", "http://127.0.0.1:9"];
  const fromFile = run(work, "emergency-revoke", "--agent", "agent:x", "--secret-file", "secret.txt", ...endpoint);
  assert.match(fromFile.stderr, /Failed to connect/);
  const stdin = spawnSync(process.execPath, [CLI, "emergency-revoke", "--agent", "agent:x", "--secret-file", "-", ...endpoint],
    { cwd: work, encoding: "utf8", input: "not a secret\n" });
  assert.match(stdin.stderr, /revocation_secret must be 64 hex characters/);
});

test("plain http endpoints are refused unless they are on this machine", () => {
  const { work } = sandbox();
  fs.writeFileSync(path.join(work, "secret.txt"), `${"ab".repeat(32)}\n`);
  const r = run(work, "emergency-revoke", "--agent", "agent:x", "--secret-file", "secret.txt", "--endpoint", "http://revocation.example.org");
  assert.equal(r.status, 2);
  assert.match(r.stderr, /must be https/);
  assert.doesNotMatch(run(work, "capabilities", "http://localhost:9").stderr, /must be https/);
  const odd = run(work, "capabilities", "http://127.999.0.1");
  assert.equal(odd.status, 2);
  assert.match(odd.stderr, /invalid endpoint URL/);
});

test("sign-bundle --composite gives the session the default expiry of its tier, unless --no-session-expiry", async () => {
  const { work } = sandbox();
  const keygen = run(work, "keygen", "--hybrid", "keys");
  assert.equal(keygen.status, 0, keygen.stdout + keygen.stderr);
  // An unsigned V2 bundle without an expiry; its intent is of the standard tier (14400 s).
  const { signedBundle } = await buildV2Examples();
  assert.equal("session_expires_at" in signedBundle.bundle.manifest, false);
  fs.writeFileSync(path.join(work, "b.json"), JSON.stringify(signedBundle.bundle));
  const sign = (...rest) =>
    run(work, "sign-bundle", "--composite", "b.json", "keys/ed25519_secret_key.txt", "keys/ml_dsa_65_secret_key.txt", ...rest);
  const manifestOf = (file) => JSON.parse(fs.readFileSync(path.join(work, file), "utf8")).bundle.manifest;

  const byDefault = sign("expiring.json");
  assert.equal(byDefault.status, 0, byDefault.stdout + byDefault.stderr);
  const { session_issued_at: issued, session_expires_at: expires } = manifestOf("expiring.json");
  assert.equal(Date.parse(expires) - Date.parse(issued), 14_400_000);

  const unexpiring = sign("--no-session-expiry", "unexpiring.json");
  assert.equal(unexpiring.status, 0, unexpiring.stdout + unexpiring.stderr);
  const manifest = manifestOf("unexpiring.json");
  assert.equal("session_expires_at" in manifest, false);
  assert.equal("session_issued_at" in manifest, false);
});
