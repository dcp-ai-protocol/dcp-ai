/**
 * The bytes an SDK before dcp-jcs-v1 Erratum 1 signed for `value`: the same canonical form, with an integer past
 * ±(2^53 - 1) written as its digits instead of refused. Anything else is canonicalizeV2 itself. For tests and vector
 * generators that need an artifact as an earlier version signed it.
 */
import { canonicalizeV2 } from '../core/canonicalize.js';

export function canonicalizeBeforeErratum1(value: unknown): string {
  const past: number[] = [];
  const mark = (v: unknown): unknown => {
    if (typeof v === 'number' && Number.isInteger(v) && !Number.isSafeInteger(v))
      return `@@${past.push(v) - 1}@@`;
    if (Array.isArray(v)) return v.map(mark);
    if (v !== null && typeof v === 'object')
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, mark(x)]));
    return v;
  };
  const marked = mark(value);
  if (past.length === 0) return canonicalizeV2(value);
  return canonicalizeV2(marked).replace(/"@@(\d+)@@"/g, (_, i: string) => String(past[Number(i)]));
}
