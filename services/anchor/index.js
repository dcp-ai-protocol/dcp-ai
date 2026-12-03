#!/usr/bin/env node
/**
 * DCP Anchoring Service
 *
 * Accumulates bundle hashes and anchors them to an EVM L2 chain
 * either individually or as batch Merkle roots (RFC 6962, as the transparency log).
 *
 * On-chain submission is not implemented yet: records are kept locally with
 * `tx_hash: null` and `onchain: false` until the DCPAnchor call is wired in, and
 * a hash reads `recorded: true`, `anchored: false`.
 *
 * Environment:
 *   PORT              — HTTP port (default 3001)
 *   ANCHOR_RPC_URL    — L2 JSON-RPC endpoint
 *   ANCHOR_PRIVATE_KEY — Wallet private key (for signing txs)
 *   ANCHOR_CONTRACT   — DCPAnchor contract address
 *   ANCHOR_MODE       — 'individual' or 'batch' (default: batch)
 *   BATCH_INTERVAL_MS — Batch flush interval in ms (default: 60000)
 *   OPERATOR_TOKEN    — Bearer token required by POST /anchor and POST /flush
 *   MAX_HASHES        — hashes accepted before POST /anchor answers 507 (default 100000)
 */

import http from "http";
import { decodeParam, isOperator, pageOf, parseBody } from "../../lib/http.js";
import { MerkleTree, leafHash } from "../../lib/merkle.js";

const PORT = Number(process.env.PORT) || 3001;
const ANCHOR_MODE = process.env.ANCHOR_MODE || "batch";
const BATCH_INTERVAL = Number(process.env.BATCH_INTERVAL_MS) || 60000;
const MAX_HASHES = Number(process.env.MAX_HASHES) || 100_000;

// ── In-memory batch accumulator ──
// Hashes are kept as `sha256:<hex>`, however they were submitted.
let pendingHashes = [];
let pendingSet = new Set();
const anchoredRecords = [];
// Each recorded hash: its first record and, in a batch of several, the batch tree and its leaf index. A hash
// submitted again keeps the first one, which proves it existed earliest.
const recordedHashes = new Map();
const recordOnce = (hash, found) => recordedHashes.has(hash) || recordedHashes.set(hash, found);
let accepted = 0;

const prefixed = (hash) => (hash.startsWith("sha256:") ? hash : `sha256:${hash}`);

async function anchorToChain(hash, count = 1) {
  // Placeholder: In production, use ethers.js to call DCPAnchor contract
  // const provider = new ethers.JsonRpcProvider(process.env.ANCHOR_RPC_URL);
  // const wallet = new ethers.Wallet(process.env.ANCHOR_PRIVATE_KEY, provider);
  // const contract = new ethers.Contract(process.env.ANCHOR_CONTRACT, ABI, wallet);
  // const tx = count > 1
  //   ? await contract.anchorBatch(`0x${hash}`, count)
  //   : await contract.anchorBundle(`0x${hash}`);
  // return { tx_hash: tx.hash };

  const record = {
    hash: `sha256:${hash}`,
    count,
    timestamp: new Date().toISOString(),
    // ponytail: no chain client yet; never fabricate a tx_hash. Null until the
    // DCPAnchor call above is wired in.
    tx_hash: null,
    onchain: false,
    chain: process.env.ANCHOR_CHAIN || "base",
  };
  anchoredRecords.push(record);
  return record;
}

async function flushBatch() {
  if (pendingHashes.length === 0) return;
  const hashes = pendingHashes;
  pendingHashes = [];
  pendingSet = new Set();

  if (hashes.length === 1) {
    recordOnce(hashes[0], { record: await anchorToChain(hashes[0].slice(7), 1) });
  } else {
    // Leaves as in the transparency log: SHA-256(0x00 || "sha256:<hex>").
    const tree = new MerkleTree();
    for (const hash of hashes) tree.append(leafHash(hash));
    const record = await anchorToChain(tree.root(), hashes.length);
    hashes.forEach((hash, index) => recordOnce(hash, { record, tree, index }));
  }
  console.log(`[anchor] Flushed batch of ${hashes.length} hashes`);
}

// `anchored` only once the record is on chain; `recorded` as soon as this service holds it. A hash of a
// batch of several carries its leaf in the batch tree and the proof that the record's hash is its root.
function statusOf({ record, tree, index }) {
  const inBatch = tree && { leaf_index: index, leaf_hash: tree.leaf(index), proof: tree.proof(index) };
  return { anchored: record.onchain, recorded: true, ...record, ...inBatch };
}

// Periodic batch flush
if (ANCHOR_MODE === "batch") {
  setInterval(flushBatch, BATCH_INTERVAL);
}

function send(res, statusCode, body) {
  res.setHeader("Content-Type", "application/json");
  res.writeHead(statusCode);
  res.end(JSON.stringify(body));
}

async function handle(req, res) {
  // Health
  if (req.method === "GET" && (req.url === "/" || req.url === "/health")) {
    send(res, 200, {
      ok: true,
      service: "dcp-anchor",
      mode: ANCHOR_MODE,
      pending: pendingHashes.length,
      total_anchored: anchoredRecords.length,
    });
    return;
  }

  // Anchor. Only the operator writes: hashes are kept in memory and published.
  if (req.method === "POST" && req.url === "/anchor") {
    if (!isOperator(req)) {
      res.setHeader("WWW-Authenticate", "Bearer");
      return send(res, 401, { error: "Operator token required (Authorization: Bearer <OPERATOR_TOKEN>)" });
    }
    if (accepted >= MAX_HASHES) {
      return send(res, 507, { error: "Anchor service full" });
    }

    let body;
    try { body = await parseBody(req); }
    catch { return send(res, 400, { error: "Invalid JSON" }); }

    const bundleHash = body.bundle_hash;
    if (typeof bundleHash !== "string" || !/^(sha256:)?[0-9a-f]{64}$/.test(bundleHash)) {
      return send(res, 400, { error: "bundle_hash must be sha256:<64 hex chars>" });
    }

    // Again: requests whose bodies arrived together all passed the check above.
    if (accepted >= MAX_HASHES) {
      return send(res, 507, { error: "Anchor service full" });
    }
    const hash = prefixed(bundleHash);
    accepted++;

    if (ANCHOR_MODE === "individual") {
      // A hash recorded already keeps its record: once records go on chain, a second one would be a second transaction.
      if (!recordedHashes.has(hash)) recordOnce(hash, { record: await anchorToChain(hash.slice(7), 1) });
      return send(res, 200, statusOf(recordedHashes.get(hash)));
    }

    // Batch mode: accumulate
    pendingHashes.push(hash);
    pendingSet.add(hash);
    return send(res, 202, {
      accepted: true,
      bundle_hash: bundleHash,
      position: pendingHashes.length,
      hint: `Will be recorded in the next batch (interval: ${BATCH_INTERVAL}ms)`,
    });
  }

  // Check anchor status
  if (req.method === "GET" && req.url?.startsWith("/status/")) {
    const hash = decodeParam(req.url.slice("/status/".length));
    if (hash === null) return send(res, 400, { error: "Malformed hash" });
    const found = recordedHashes.get(prefixed(hash));
    if (found) return send(res, 200, statusOf(found));
    return send(res, 200, { anchored: false, recorded: false, pending: pendingSet.has(prefixed(hash)) });
  }

  // List records, a page at a time: ?start=<index>&limit=<count>, at most 1000
  if (req.method === "GET" && (req.url === "/anchored" || req.url.startsWith("/anchored?"))) {
    const page = pageOf(req);
    if (!page) return send(res, 400, { error: "start and limit must be non-negative integers" });
    return send(res, 200, { records: anchoredRecords.slice(page.start, page.start + page.limit), total: anchoredRecords.length });
  }

  // Flush batch manually
  if (req.method === "POST" && req.url === "/flush") {
    if (!isOperator(req)) {
      res.setHeader("WWW-Authenticate", "Bearer");
      return send(res, 401, { error: "Operator token required (Authorization: Bearer <OPERATOR_TOKEN>)" });
    }
    await flushBatch();
    return send(res, 200, { flushed: true });
  }

  send(res, 404, { error: "Not found" });
}

// A throwing handler must not take the pending batch down with it.
const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    console.error(`[anchor] ${err.stack}`);
    if (!res.headersSent) send(res, 500, { error: "Internal server error" });
  });
});

if (process.env.ANCHOR_RPC_URL) {
  console.warn("[anchor] ANCHOR_RPC_URL is set, but on-chain submission is not implemented: records stay local (tx_hash: null)");
}

server.listen(PORT, () => {
  console.log(`DCP Anchoring Service listening on port ${PORT}`);
  console.log(`  Mode: ${ANCHOR_MODE}`);
  console.log(`  POST /anchor   — submit bundle_hash (operator token)`);
  console.log(`  GET  /status/:hash — check anchor status`);
  console.log(`  GET  /anchored — list records (?start=&limit=, at most 1000)`);
  console.log(`  POST /flush    — manually flush batch (operator token)`);
});
