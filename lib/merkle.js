/**
 * RFC 6962 §2.1 Merkle tree, shared by the transparency log and the anchor service (services/*).
 * Leaves and interior nodes hash with distinct prefixes, so a leaf never passes for a subtree root,
 * and a tree splits at the largest power of two below its size instead of duplicating the last node,
 * so [a,b,c] and [a,b,c,c] never share a root. The root of every complete subtree is kept as leaves
 * arrive: a root or an inclusion proof combines O(log² n) of them instead of hashing every leaf again.
 */
import crypto from "crypto";

const sha256Hex = (data) => crypto.createHash("sha256").update(data).digest("hex");

/** SHA-256(0x00 || data), data as UTF-8. */
export const leafHash = (data) => sha256Hex(Buffer.concat([Buffer.from([0x00]), Buffer.from(data, "utf8")]));

/** SHA-256(0x01 || left || right), both hex. */
const nodeHash = (left, right) =>
  sha256Hex(Buffer.concat([Buffer.from([0x01]), Buffer.from(left, "hex"), Buffer.from(right, "hex")]));

// Largest power of two below n (n >= 2).
function splitPoint(n) {
  let k = 1;
  while (k * 2 < n) k *= 2;
  return k;
}

export class MerkleTree {
  // levels[h][i]: the root of the complete subtree of leaves [i·2^h, (i+1)·2^h).
  levels = [[]];

  get size() {
    return this.levels[0].length;
  }

  leaf(index) {
    return this.levels[0][index];
  }

  /** Appends a leaf hash (hex) and the roots of the subtrees it completes. */
  append(leaf) {
    this.levels[0].push(leaf);
    for (let h = 0; this.levels[h].length % 2 === 0; h++) {
      const row = this.levels[h];
      (this.levels[h + 1] ??= []).push(nodeHash(row.at(-2), row.at(-1)));
    }
  }

  /** The root of the tree; null for no leaves. */
  root() {
    return this.#root(0, this.size);
  }

  /** Audit path of leaf `index`, leaf to root; `direction` is the side the sibling hash goes on. */
  proof(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.size) throw new RangeError(`no leaf ${index}`);
    return this.#path(index, 0, this.size);
  }

  // The root of leaves [lo, hi) as RFC 6962 splits them.
  #root(lo, hi) {
    const n = hi - lo;
    if (n === 0) return null;
    // Within this recursion a range of 2^h leaves starts at a multiple of 2^h: a kept subtree.
    if ((n & (n - 1)) === 0) return this.levels[31 - Math.clz32(n)][lo / n];
    const k = lo + splitPoint(n);
    return nodeHash(this.#root(lo, k), this.#root(k, hi));
  }

  #path(index, lo, hi) {
    if (hi - lo === 1) return [];
    const k = lo + splitPoint(hi - lo);
    return index < k
      ? [...this.#path(index, lo, k), { hash: this.#root(k, hi), direction: "right" }]
      : [...this.#path(index, k, hi), { hash: this.#root(lo, k), direction: "left" }];
  }
}
