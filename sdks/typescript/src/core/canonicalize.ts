/**
 * DCP v2.0 Canonicalization — profile `dcp-jcs-v1`.
 *
 * Based on RFC 8785 (JCS) with the cases JCS leaves implementation-defined
 * explicitly pinned; unlike JCS, keys are ordered by code point (Rule 1). See
 * `spec/CANONICALIZATION_PROFILE.md` for the normative reference.
 *
 * Numeric rule: a number is valid iff its value is a finite integer from
 * -(2^53 - 1) to 2^53 - 1 (Erratum 1). `1.0`, `1.00`, and `1e2` are accepted
 * because, post-parse, JavaScript cannot distinguish them from `1` and `100`.
 * `0.1`, `NaN`, infinities and integers past the range are rejected. A literal
 * past the range reads as a number of magnitude 2^53 or more, so the check on
 * the parsed number is the check on the literal.
 *
 * Undefined handling (TypeScript-only): in objects, a key whose value
 * is `undefined` is omitted entirely; inside an array, `undefined`
 * serialises as the literal `null`. Other SDKs (Python, Rust, Go) do
 * not expose `undefined` as a distinct value.
 */

/**
 * Validate that every number in the tree is an integer of profile `dcp-jcs-v1`: no fraction, and from
 * -(2^53 - 1) to 2^53 - 1 (Erratum 1). Throws at the first one that is not.
 */
export function assertNoFloats(value: unknown, path = '$'): void {
  if (value === null || value === undefined) return;
  if (typeof value === 'number') {
    if (!Number.isInteger(value)) {
      throw new Error(
        `Float value prohibited in DCP v2.0 at ${path}: ${value}. Use integer (e.g. millirisk 0-1000).`,
      );
    }
    if (!Number.isSafeInteger(value)) {
      throw new Error(
        `Integer out of range in DCP v2.0 at ${path}: ${value}. dcp-jcs-v1 admits integers from -(2^53 - 1) to 2^53 - 1; carry larger values as decimal strings.`,
      );
    }
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      assertNoFloats(value[i], `${path}[${i}]`);
    }
    return;
  }
  if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      assertNoFloats(v, `${path}.${k}`);
    }
  }
}

/**
 * Canonical JSON serialization per profile `dcp-jcs-v1` (based on RFC 8785 JCS):
 * - Object keys sorted lexicographically by Unicode code point
 * - Compact form (no whitespace)
 * - Integers only, from -(2^53 - 1) to 2^53 - 1 (floats and larger integers rejected)
 * - null, true, false are literal
 * - Minimal string escaping per RFC 8785
 */
export function canonicalizeV2(obj: unknown): string {
  assertNoFloats(obj);
  return jcsSerialize(obj);
}

function jcsSerialize(value: unknown): string {
  if (value === null) return 'null';
  if (value === undefined) return 'null';

  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false';
    case 'number':
      return jcsNumber(value);
    case 'string':
      return JSON.stringify(value);
    case 'object':
      if (Array.isArray(value)) {
        // By index, as assertNoFloats reads it: Array#map skips a hole and join() then writes
        // nothing for it. A hole reads as undefined, which Rule 6 emits as null.
        const items: string[] = [];
        for (let i = 0; i < value.length; i++) items.push(jcsSerialize(value[i]));
        return '[' + items.join(',') + ']';
      }
      return jcsObject(value as Record<string, unknown>);
    default:
      throw new Error(`Unsupported type for canonicalization: ${typeof value}`);
  }
}

function jcsNumber(n: number): string {
  if (!Number.isFinite(n)) {
    throw new Error(`Non-finite number in canonicalization: ${n}`);
  }
  // RFC 8785: integers must be serialized without decimal point
  if (Number.isInteger(n)) {
    return n.toString();
  }
  throw new Error(
    `Float value prohibited in DCP v2.0: ${n}`,
  );
}

/**
 * Profile Rule 1 orders keys by Unicode code point. Array#sort's default
 * compares UTF-16 code units, which puts astral characters (surrogate pairs)
 * before U+E000..U+FFFF and diverges from the Python, Go and Rust SDKs.
 */
function compareCodePoints(a: string, b: string): number {
  const ia = a[Symbol.iterator]();
  const ib = b[Symbol.iterator]();
  for (;;) {
    const x = ia.next();
    const y = ib.next();
    if (x.done || y.done) return x.done ? (y.done ? 0 : -1) : 1;
    const diff = x.value.codePointAt(0)! - y.value.codePointAt(0)!;
    if (diff !== 0) return diff;
  }
}

function jcsObject(obj: Record<string, unknown>): string {
  const keys = Object.keys(obj).sort(compareCodePoints);
  const pairs: string[] = [];
  for (const key of keys) {
    const val = obj[key];
    if (val === undefined) continue;
    pairs.push(JSON.stringify(key) + ':' + jcsSerialize(val));
  }
  return '{' + pairs.join(',') + '}';
}
