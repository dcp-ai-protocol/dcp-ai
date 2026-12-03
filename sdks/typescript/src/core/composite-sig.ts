/**
 * DCP v2.0 Composite Signature types.
 *
 * Composite signatures cryptographically bind classical and PQ signatures:
 * the PQ signature covers the classical one, so a changed classical
 * signature breaks it. The binding is one-way: removing the PQ signature is
 * refused only by a verifier that requires it (see composite-ops.ts).
 */

export type BindingMode = 'pq_over_classical' | 'classical_only';

export interface SignatureEntry {
  alg: string;
  kid: string;
  sig_b64: string;
}

export interface CompositeSignature {
  classical: SignatureEntry;
  pq: SignatureEntry | null;
  binding: BindingMode;
}
