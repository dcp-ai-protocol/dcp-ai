import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";
import { post as postTo, sha256Hex, startService } from "../../tests/helpers.js";

const OPERATOR_TOKEN = "test-operator-token";
let base;
let proc;

const SERVICE = fileURLToPath(new URL("./index.js", import.meta.url));

before(async () => {
  ({ base, proc } = await startService(SERVICE, {
    ANCHOR_MODE: "individual",
    OPERATOR_TOKEN,
  }));
});

after(() => proc.kill());

const asOperator = { authorization: `Bearer ${OPERATOR_TOKEN}` };
const post = (path, body, headers = asOperator) => postTo(base, path, body, headers);
const statusOf = async (at, hash) => (await fetch(`${at}/status/${hash}`)).json();

test("a local record is recorded, not anchored, and never carries a fabricated tx_hash", async () => {
  const hash = `sha256:${sha256Hex("bundle-1")}`;
  const res = await post("/anchor", { bundle_hash: hash });
  assert.equal(res.status, 200);
  assert.deepEqual([res.body.anchored, res.body.recorded, res.body.onchain, res.body.tx_hash], [false, true, false, null]);
  const status = await statusOf(base, hash);
  assert.deepEqual([status.anchored, status.recorded, status.hash], [false, true, hash]);
  assert.deepEqual(await statusOf(base, sha256Hex("never sent")), { anchored: false, recorded: false, pending: false });

  // Submitted again, it keeps its first record and makes no second one.
  const { total } = await (await fetch(`${base}/anchored`)).json();
  assert.equal((await post("/anchor", { bundle_hash: hash })).body.timestamp, status.timestamp);
  assert.equal((await (await fetch(`${base}/anchored`)).json()).total, total);
});

test("only the operator submits hashes", async () => {
  const bundle_hash = `sha256:${sha256Hex("bundle-2")}`;
  assert.equal((await post("/anchor", { bundle_hash }, {})).status, 401);
  assert.equal((await post("/anchor", { bundle_hash }, { authorization: "Bearer not-the-token" })).status, 401);
});

test("a batch of several hashes is an RFC 6962 tree, and each hash gets the proof that it is in it", async () => {
  const batch = await startService(SERVICE, { ANCHOR_MODE: "batch", BATCH_INTERVAL_MS: "3600000", OPERATOR_TOKEN, MAX_HASHES: "5" });
  try {
    const hashes = ["a", "b", "c"].map((label) => sha256Hex(`batch-${label}`));
    const submitted = [`sha256:${hashes[0]}`, hashes[1], `sha256:${hashes[2]}`]; // the prefix is optional
    for (const bundle_hash of submitted) assert.equal((await postTo(batch.base, "/anchor", { bundle_hash }, asOperator)).status, 202);
    assert.deepEqual(await statusOf(batch.base, hashes[1]), { anchored: false, recorded: false, pending: true });
    assert.equal((await postTo(batch.base, "/flush", {}, asOperator)).status, 200);

    const sha = (...parts) => crypto.createHash("sha256").update(Buffer.concat(parts)).digest("hex");
    const leaf = (hex) => sha(Buffer.from([0x00]), Buffer.from(`sha256:${hex}`, "utf8"));
    const node = (left, right) => sha(Buffer.from([0x01]), Buffer.from(left, "hex"), Buffer.from(right, "hex"));
    const root = node(node(leaf(hashes[0]), leaf(hashes[1])), leaf(hashes[2]));
    for (const [i, hex] of hashes.entries()) {
      const status = await statusOf(batch.base, `sha256:${hex}`);
      assert.deepEqual([status.anchored, status.recorded, status.hash, status.count, status.leaf_index], [false, true, `sha256:${root}`, 3, i]);
      assert.equal(status.leaf_hash, leaf(hex));
      const computed = status.proof.reduce((acc, { hash, direction }) => (direction === "left" ? node(hash, acc) : node(acc, hash)), status.leaf_hash);
      assert.equal(`sha256:${computed}`, status.hash, `proof of ${i}`);
    }

    // A hash submitted again keeps its first record, and its proof.
    assert.equal((await postTo(batch.base, "/anchor", { bundle_hash: hashes[0] }, asOperator)).status, 202);
    assert.equal((await postTo(batch.base, "/flush", {}, asOperator)).status, 200);
    assert.equal((await statusOf(batch.base, hashes[0])).hash, `sha256:${root}`);

    // MAX_HASHES counts every hash accepted, pending or recorded.
    assert.equal((await postTo(batch.base, "/anchor", { bundle_hash: sha256Hex("batch-d") }, asOperator)).status, 202);
    assert.equal((await postTo(batch.base, "/anchor", { bundle_hash: sha256Hex("batch-e") }, asOperator)).status, 507);
  } finally {
    batch.proc.kill();
  }
});

test("records are listed a page at a time", async () => {
  for (const label of ["p1", "p2"]) await post("/anchor", { bundle_hash: sha256Hex(label) });
  const page = async (query) => (await fetch(`${base}/anchored${query}`)).json();
  const all = await page("");
  assert.equal(all.total, all.records.length);
  assert.deepEqual(await page("?start=1&limit=1"), { records: [all.records[1]], total: all.total });
  for (const bad of ["?start=-1", "?limit=x"]) assert.equal((await fetch(`${base}/anchored${bad}`)).status, 400, bad);
});

test("oversized or malformed input is rejected without crashing the service", async () => {
  assert.equal((await post("/anchor", { bundle_hash: "a".repeat(2 * 1024 * 1024) })).status, 400);
  assert.equal((await post("/anchor", { bundle_hash: 123 })).status, 400);
  assert.equal((await fetch(`${base}/status/%E0`)).status, 400);
  assert.equal((await fetch(`${base}/health`)).status, 200);
});

test("POST /flush needs the operator token", async () => {
  assert.equal((await post("/flush", {}, {})).status, 401);
  assert.equal((await post("/flush", {}, { authorization: `Bearer ${OPERATOR_TOKEN}` })).status, 200);
});
