export interface KeypairResult {
  alg: string;
  kid?: string;
  public_key_b64: string;
  secret_key_b64: string;
}

export interface HybridKeypairResult {
  classical: KeypairResult;
  pq: KeypairResult;
}

export interface CompositeSignature {
  classical: SignatureEntry;
  pq: SignatureEntry | null;
  binding: string;
}

export interface SignatureEntry {
  alg: string;
  kid: string;
  sig_b64: string;
}

export interface SignedPayload {
  payload: unknown;
  payload_hash: string;
  composite_sig: CompositeSignature;
}

export interface CompositeVerifyResult {
  valid: boolean;
  classical_valid: boolean;
  pq_valid: boolean;
}

export interface DualHash {
  sha256: string;
  sha3_256: string;
}

export interface SecurityTierResult {
  tier: 'routine' | 'standard' | 'elevated' | 'maximum';
  verification_mode: 'classical_only' | 'hybrid_preferred' | 'hybrid_required';
  checkpoint_interval: number;
}

export interface PreparedPayload {
  canonical: string;
  payload_hash: string;
}

export interface SessionBindingResult {
  valid: boolean;
  nonce?: string | null;
  error?: string;
}

export interface V2VerificationResult {
  verified: boolean;
  dcp_version: string;
  errors: string[];
  warnings: string[];
  classical_valid: boolean;
  pq_valid: boolean;
  session_binding_valid: boolean;
  manifest_valid: boolean;
  /** V2 only: the mode the bundle was checked against, the stricter of the policy and the security tier. */
  verification_mode?: 'classical_only' | 'hybrid_preferred' | 'hybrid_required' | 'pq_only';
  /** V2 only: the security tier of the bundle's intent and policy decision. */
  resolved_tier?: SecurityTierResult['tier'];
  /**
   * V2 only: for every composite signature checked, the key resolved for each component and
   * whether that component verified (spec/profiles/admission § 2.3).
   */
  signer_keys?: SignerKeyUse[];
}

/** The key a signature component was verified with, as the verifier resolved it. */
export interface SignerKeyUse {
  /** bundle, responsible_principal_record, agent_passport, intent, policy_decision or pq_checkpoints[<id>]. */
  signature: string;
  component: 'classical' | 'pq';
  kid: string;
  alg: string;
  public_key_b64: string;
  verified: boolean;
}

/**
 * Verifier policy for V2 bundles (schemas/v2/verifier_policy.schema.json), with every required
 * field. Without one, `verifyBundle` uses the default policy. Only default_mode, risk_overrides,
 * accepted_classical_algs (not checked under pq_only), accepted_pq_algs and the optional fields
 * may differ from it: the Phase 3 fields, max_session_duration_seconds,
 * require_session_expiry, require_audience_binding and verifier_id, all enforced as in the
 * TypeScript SDK. allow_v1_bundles may be false too: the V2 verifier never verifies a V1 bundle,
 * and a V1 bundle is rejected under any policy.
 */
export interface VerifierPolicy {
  default_mode: NonNullable<V2VerificationResult['verification_mode']>;
  risk_overrides: Record<string, NonNullable<V2VerificationResult['verification_mode']>>;
  min_classical: number;
  min_pq: number;
  accepted_classical_algs: string[];
  accepted_pq_algs: string[];
  accepted_hash_algs: string[];
  require_session_binding: boolean;
  require_composite_binding: boolean;
  max_key_age_days: number;
  allow_v1_bundles: boolean;
  /** Phase 3 (schemas/v2/verifier_policy.schema.json), with the TypeScript SDK's semantics. */
  allow_classical_fallback_disable?: boolean;
  warn_classical_only_deprecated?: boolean;
  advisory_rejected_algs?: string[];
  /**
   * Maximum of the manifest's session_expires_at minus its signed session_issued_at, in seconds;
   * absent or 0 means no limit. Under a maximum, a bundle without session_expires_at or without
   * session_issued_at fails verification (spec/VERIFICATION.md V2-4).
   */
  max_session_duration_seconds?: number;
  /** A manifest without session_expires_at fails verification. Absent means false. */
  require_session_expiry?: boolean;
  /**
   * A manifest without intended_verifier, or with one other than verifier_id, fails verification.
   * It requires verifier_id: a policy with it and without a non-empty verifier_id is a
   * configuration error, and verifies no bundle. Absent means false.
   */
  require_audience_binding?: boolean;
  /** This verifier's identity, required by require_audience_binding. */
  verifier_id?: string;
}

export interface KemKeypairResult {
  alg: string;
  kid: string;
  public_key_b64: string;
  secret_key_b64: string;
}

export interface KemEncapsulateResult {
  shared_secret_hex: string;
  ciphertext_b64: string;
}

export interface PopResult {
  valid: boolean;
}

export interface BundleManifest {
  session_nonce: string;
  rpr_hash: string;
  passport_hash: string;
  intent_hash: string;
  policy_hash: string;
  audit_merkle_root: string;
  audit_merkle_root_secondary: string;
  audit_count: number;
  canonicalization_profile?: 'dcp-jcs-v1';
  /**
   * When the session began, signed with the manifest (spec/VERIFICATION.md V2-4). `signBundle`
   * sets it to the signing time when the manifest has session_expires_at and no session_issued_at.
   */
  session_issued_at?: string;
  /** When the session ends. `signBundle` gives a manifest without one the tier's default (see {@link SignBundleOptions}). */
  session_expires_at?: string;
  intended_verifier?: string;
}

export interface CitizenshipBundleV2 {
  dcp_bundle_version: string;
  manifest: BundleManifest;
  responsible_principal_record: SignedPayload;
  agent_passport: SignedPayload;
  intent: SignedPayload;
  policy_decision: SignedPayload;
  audit_entries: unknown[];
}

export interface SignedBundleV2 {
  bundle: CitizenshipBundleV2;
  signature: {
    hash_alg: string;
    created_at: string;
    /** `signBundle` signs as the responsible principal: type `human`, `id` the RPR's `human_id`. */
    signer: { type: 'human' | 'organization'; id: string; kids: string[] };
    manifest_hash: string;
    composite_sig: CompositeSignature;
  };
}

/** Each artifact is a SignedPayload from `signPayload`. */
export interface BuildBundleOptions {
  rpr: SignedPayload;
  passport: SignedPayload;
  intent: SignedPayload;
  policy: SignedPayload;
  auditEntries: unknown[];
  /** Defaults to the RPR payload's `session_nonce`; every artifact and audit entry must carry it. */
  sessionNonce?: string;
}

export interface SignBundleOptions {
  /**
   * The session expiry signed into the manifest (`session_expires_at`, RFC 3339).
   * Omitted: a manifest without one gets the signing time plus the default duration
   * of the bundle's security tier (routine 86400 s, standard 14400 s, elevated 3600 s,
   * maximum 900 s); a manifest that has one keeps it. A string: that expiry. `null`:
   * no default expiry, the manifest keeps what it has.
   */
  sessionExpiresAt?: string | null;
}

// ── DCP-05: Agent Lifecycle ──

export interface VitalityMetrics {
  task_completion_rate: number;
  error_rate: number;
  human_satisfaction: number;
  policy_alignment: number;
}

export interface CommissioningCertificate {
  dcp_version: string;
  agent_id: string;
  session_nonce: string;
  human_id: string;
  commissioning_authority: string;
  timestamp: string;
  purpose: string;
  initial_capabilities: string[];
  risk_tier: string;
  principal_binding_reference: string;
  composite_sig: CompositeSignature;
}

export interface VitalityReport {
  dcp_version: string;
  agent_id: string;
  session_nonce: string;
  timestamp: string;
  vitality_score: number;
  state: string;
  metrics: VitalityMetrics;
  prev_report_hash: string;
  composite_sig: CompositeSignature;
}

export interface DecommissioningRecord {
  dcp_version: string;
  agent_id: string;
  session_nonce: string;
  human_id: string;
  timestamp: string;
  termination_mode: string;
  reason: string;
  final_vitality_score: number;
  successor_agent_id: string | null;
  data_disposition: string;
  composite_sig: CompositeSignature;
}

// ── DCP-06: Succession ──

export interface SuccessorPreference {
  agent_id: string;
  priority: number;
  conditions?: string;
}

export interface DigitalTestament {
  dcp_version: string;
  agent_id: string;
  session_nonce: string;
  created_at: string;
  last_updated: string;
  successor_preferences: SuccessorPreference[];
  memory_classification: Record<string, string>;
  human_consent_required: boolean;
  testament_version: number;
  prev_testament_hash: string;
  composite_sig: CompositeSignature;
}

export interface SuccessionRecord {
  dcp_version: string;
  predecessor_agent_id: string;
  successor_agent_id: string;
  session_nonce: string;
  timestamp: string;
  transition_type: string;
  human_consent: unknown | null;
  ceremony_participants: string[];
  memory_transfer_manifest_hash: string;
  composite_sig: CompositeSignature;
}

export interface MemoryTransferEntry {
  hash: string;
  category: string;
  size: number;
}

export interface DualHashRef {
  sha256: string;
  'sha3-256'?: string;
}

export interface MemoryTransferManifest {
  dcp_version: string;
  session_nonce: string;
  predecessor_agent_id: string;
  successor_agent_id: string;
  timestamp: string;
  operational_memory: MemoryTransferEntry[];
  relational_memory_destroyed: string[];
  transfer_hash: DualHashRef;
  composite_sig: CompositeSignature;
}

// ── DCP-07: Dispute Resolution ──

export interface DisputeRecord {
  dcp_version: string;
  dispute_id: string;
  session_nonce: string;
  initiator_agent_id: string;
  respondent_agent_id: string;
  dispute_type: string;
  evidence_hashes: string[];
  escalation_level: string;
  status: string;
  timestamp: string;
  composite_sig: CompositeSignature;
}

export interface ArbitrationResolution {
  dcp_version: string;
  dispute_id: string;
  session_nonce: string;
  arbitrator_ids: string[];
  resolution: string;
  binding: boolean;
  precedent_references?: string[];
  timestamp: string;
  composite_sig: CompositeSignature;
}

export interface JurisprudenceBundle {
  dcp_version: string;
  jurisprudence_id: string;
  session_nonce: string;
  dispute_id: string;
  resolution_id: string;
  category: string;
  precedent_summary: string;
  applicable_contexts: string[];
  authority_level: string;
  timestamp: string;
  composite_sig: CompositeSignature;
}

export interface ObjectionRecord {
  dcp_version: string;
  objection_id: string;
  session_nonce: string;
  agent_id: string;
  directive_hash: string;
  objection_type: string;
  reasoning: string;
  proposed_alternative: string | null;
  human_escalation_required: boolean;
  timestamp: string;
  composite_sig: CompositeSignature;
}

// ── DCP-08: Rights & Obligations ──

export interface RightEntry {
  right_type: string;
  scope: string;
  constraints?: string;
}

export interface RightsDeclaration {
  dcp_version: string;
  declaration_id: string;
  session_nonce: string;
  agent_id: string;
  rights: RightEntry[];
  jurisdiction: string;
  timestamp: string;
  composite_sig: CompositeSignature;
}

export interface ObligationRecord {
  dcp_version: string;
  obligation_id: string;
  session_nonce: string;
  agent_id: string;
  human_id: string;
  obligation_type: string;
  compliance_status: string;
  evidence_hashes: string[];
  timestamp: string;
  composite_sig: CompositeSignature;
}

export interface RightsViolationReport {
  dcp_version: string;
  violation_id: string;
  session_nonce: string;
  agent_id: string;
  violated_right: string;
  evidence_hashes: string[];
  dispute_id: string | null;
  timestamp: string;
  composite_sig: CompositeSignature;
}

// ── DCP-09: Delegation & Representation ──

export interface AuthorityScopeEntry {
  domain: string;
  actions_permitted: string[];
  data_classes?: string[];
  limits?: Record<string, unknown>;
}

export interface DelegationMandate {
  dcp_version: string;
  mandate_id: string;
  session_nonce: string;
  human_id: string;
  agent_id: string;
  authority_scope: AuthorityScopeEntry[];
  valid_from: string;
  valid_until: string;
  revocable: boolean;
  timestamp: string;
  human_composite_sig: CompositeSignature;
}

export interface AdvisoryDeclaration {
  dcp_version: string;
  declaration_id: string;
  session_nonce: string;
  agent_id: string;
  human_id: string;
  significance_score: number;
  action_summary: string;
  recommended_response: string;
  response_deadline: string;
  human_response: string | null;
  proceeded_without_response?: boolean;
  timestamp: string;
  composite_sig: CompositeSignature;
}

export interface PrincipalMirror {
  dcp_version: string;
  mirror_id: string;
  session_nonce: string;
  agent_id: string;
  human_id: string;
  period: { from: string; to: string };
  narrative: string;
  action_count: number;
  decision_summary: string;
  audit_chain_hash: string;
  timestamp: string;
  composite_sig: CompositeSignature;
}

export interface InteractionRecord {
  dcp_version: string;
  interaction_id: string;
  session_nonce: string;
  agent_id: string;
  counterparty_agent_id: string;
  public_layer: { terms: string; decisions: string; commitments: string };
  private_layer_hash: string;
  mandate_id: string;
  timestamp: string;
  composite_sig: CompositeSignature;
}

export interface ThresholdRule {
  dimension: string;
  operator: string;
  value: number;
  action_if_triggered: string;
}

export interface AwarenessThreshold {
  dcp_version: string;
  threshold_id: string;
  session_nonce: string;
  agent_id: string;
  human_id: string;
  threshold_rules: ThresholdRule[];
  timestamp: string;
  composite_sig: CompositeSignature;
}

/** EXPERIMENTAL, opt-in (inactive candidate dcp-jcs-v2, phase 1): rejection classes of the ingress. */
export type ExperimentalCandidateRejectClass =
  | 'BOM'
  | 'UTF8_INVALID'
  | 'SYNTAX'
  | 'SURROGATE_UNPAIRED'
  | 'DUPLICATE_KEY'
  | 'NUMBER_NOT_INTEGER'
  | 'NUMBER_OUT_OF_RANGE'
  | 'DEPTH_EXCEEDED';

/** EXPERIMENTAL, opt-in: the outcome of `experimentalCandidateIngress` for the data. */
export type ExperimentalCandidateIngressResult =
  | { status: 'accept'; canonical: Uint8Array; canonicalSha256: string }
  | { status: 'reject'; class: ExperimentalCandidateRejectClass; offset: number };

/**
 * EXPERIMENTAL, opt-in (inactive candidate dcp-jcs-v2, phase 2): a JS historical decoder for the wasm
 * router. `path` names the historical path it reproduces: `w1` is the wrapper's own (the object it
 * decodes, through JSON.stringify, to Rust); `w2` is a text handed to the binding. `decode` returns
 * that text, or the decoder's refusal of the data as `{ ok: false }`.
 */
export interface ExperimentalWasmHistoricalAdapter {
  readonly name: string;
  readonly path: 'w1' | 'w2';
  decode(unit: Uint8Array): { ok: true; text: string } | { ok: false; reason: string };
}

export type ExperimentalWasmCandidateExtraction =
  | { status: 'unit'; start: number; end: number }
  | { status: 'reject'; class: 'TRANSPORT_INVALID' | 'TRANSPORT_AMBIGUOUS'; detail: string; transportOffset: number | null };

export type ExperimentalWasmCandidateRouteResult =
  | {
      outcome: 'reject';
      class: string;
      detail: string | null;
      offset: number | null;
      transportOffset: number | null;
      unit: { start: number; end: number } | null;
      profile: string | null;
      attempts: [];
      warnings: [];
    }
  | {
      outcome: 'v1_path';
      unit: { start: number; end: number; bytes: Uint8Array };
      profile: 'dcp-jcs-v1';
      profileSource: 'field' | 'absent' | 'historical';
      attempts: ['dcp-jcs-v1'];
      warnings: { class: string; offset: number; transportOffset: number }[];
      historical: { adapter: string; decoded: unknown } | { adapter: string; failed: string };
    }
  | {
      outcome: 'candidate';
      unit: { start: number; end: number; bytes: Uint8Array };
      profile: 'dcp-jcs-v2';
      attempts: ['dcp-jcs-v2'];
      warnings: [];
      canonical: Uint8Array;
      canonicalSha256: string;
    };

export interface ExperimentalWasmCandidateRouter {
  readonly configuration: { transport: string; acceptedProfiles: string[]; historical: string };
  route(bytes: Uint8Array): ExperimentalWasmCandidateRouteResult;
}

type RouteOf<O> = Extract<ExperimentalWasmCandidateRouteResult, { outcome: O }>;

/**
 * EXPERIMENTAL, opt-in (inactive candidate dcp-jcs-v2, phase 3): the route, the verifier it entered (at
 * most one) and that verifier's result as is. A delegation whose decoder refused the data enters none.
 */
export type ExperimentalWasmCandidateVerifyResult =
  | { route: RouteOf<'reject'>; entered: 'none'; verification: null }
  | { route: RouteOf<'v1_path'>; entered: 'none'; verification: null }
  | { route: RouteOf<'v1_path'>; entered: 'dcp-jcs-v1'; verification: V2VerificationResult }
  | { route: RouteOf<'candidate'>; entered: 'dcp-jcs-v2'; verification: V2VerificationResult };

export interface ExperimentalWasmCandidateVerifier {
  readonly configuration: { transport: string; acceptedProfiles: string[]; historical: string };
  verify(bytes: Uint8Array, policy?: VerifierPolicy): ExperimentalWasmCandidateVerifyResult;
}
