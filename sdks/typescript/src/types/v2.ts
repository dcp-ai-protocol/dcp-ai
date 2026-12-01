/**
 * DCP v2.0 Type Definitions.
 *
 * Key differences from V1:
 * - No inline signatures (SignedPayload envelope handles signing)
 * - session_nonce on every artifact (anti-splicing)
 * - keys[] array instead of single public_key (multi-algorithm)
 * - risk_score is integer 0-1000 (millirisk, no floats)
 * - Blinded RPR mode for PII protection
 */

import type { KeyEntry } from '../core/crypto-provider.js';
import type { CompositeSignature } from '../core/composite-sig.js';
import type { SignedPayload } from '../core/signed-payload.js';

// ── Re-export shared types ──

export type { KeyEntry } from '../core/crypto-provider.js';
export type { CompositeSignature, SignatureEntry, BindingMode } from '../core/composite-sig.js';
export type { SignedPayload } from '../core/signed-payload.js';
export type { DualHash } from '../core/dual-hash.js';

// ── Enums ──

export type EntityType = 'natural_person' | 'organization';
export type LiabilityMode = 'owner_responsible';
export type Capability = 'browse' | 'api_call' | 'email' | 'calendar' | 'payments' | 'crm' | 'file_write' | 'code_exec';
export type RiskTier = 'low' | 'medium' | 'high';
export type AgentStatus = 'active' | 'revoked' | 'suspended' | 'commissioned' | 'declining' | 'decommissioned';
export type ActionType = 'browse' | 'api_call' | 'send_email' | 'create_calendar_event' | 'initiate_payment' | 'update_crm' | 'write_file' | 'execute_code';
export type Channel = 'web' | 'api' | 'email' | 'calendar' | 'payments' | 'crm' | 'filesystem' | 'runtime';
export type DataClass = 'none' | 'contact_info' | 'pii' | 'credentials' | 'financial_data' | 'health_data' | 'children_data' | 'company_confidential';
export type Impact = 'low' | 'medium' | 'high';
export type PolicyDecisionType = 'approve' | 'escalate' | 'block';
export type AuditPolicyDecision = 'approved' | 'escalated' | 'blocked';
export type SignerType = 'human' | 'organization';
export type ConfirmationDecision = 'approve' | 'deny';
export type VerificationMode = 'classical_only' | 'pq_only' | 'hybrid_required' | 'hybrid_preferred';

// ── DCP-01 V2: Identity & Responsible Principal ──

export interface AgentPassportV2 {
  dcp_version: '2.0';
  agent_id: string;
  session_nonce: string;
  keys: KeyEntry[];
  principal_binding_reference: string;
  capabilities: Capability[];
  risk_tier: RiskTier;
  created_at: string;
  status: AgentStatus;
  emergency_revocation_token?: string;
}

export interface ResponsiblePrincipalRecordV2 {
  dcp_version: '2.0';
  human_id: string;
  session_nonce: string;
  legal_name: string;
  entity_type: EntityType;
  jurisdiction: string;
  liability_mode: LiabilityMode;
  override_rights: boolean;
  issued_at: string;
  expires_at: string | null;
  contact: string | null;
  binding_keys: KeyEntry[];
  /** 32 random bytes as hex (generatePiiSalt). Signed with the full RPR, never published. */
  pii_salt?: string;
}

export interface BlindedResponsiblePrincipalRecordV2 {
  dcp_version: '2.0';
  human_id: string;
  session_nonce: string;
  blinded: true;
  pii_hash: string;
  entity_type: EntityType;
  jurisdiction: string;
  liability_mode: LiabilityMode;
  override_rights: boolean;
  issued_at: string;
  expires_at: string | null;
  binding_keys: KeyEntry[];
}

// ── DCP-02 V2: Intent Declaration & Policy Gating ──

export interface IntentTargetV2 {
  channel: Channel;
  to?: string | null;
  domain?: string | null;
  url?: string | null;
  [key: string]: unknown;
}

export type SecurityTier = 'routine' | 'standard' | 'elevated' | 'maximum';

export interface IntentV2 {
  dcp_version: '2.0';
  intent_id: string;
  session_nonce: string;
  agent_id: string;
  human_id: string;
  timestamp: string;
  action_type: ActionType;
  target: IntentTargetV2;
  data_classes: DataClass[];
  estimated_impact: Impact;
  requires_consent: boolean;
  security_tier?: SecurityTier;
}

export interface PolicyDecisionV2 {
  dcp_version: '2.0';
  intent_id: string;
  session_nonce: string;
  decision: PolicyDecisionType;
  risk_score: number;
  reasons: string[];
  required_confirmation: { type: 'human_approve'; fields?: string[] } | null;
  applied_policy_hash: string;
  timestamp: string;
  resolved_tier?: SecurityTier;
}

// ── DCP-03 V2: Audit Chain & Transparency ──

export interface AuditEvidenceV2 {
  tool?: string | null;
  result_ref?: string | null;
  evidence_hash?: string | null;
  [key: string]: unknown;
}

export interface AuditEventV2 {
  dcp_version: '2.0';
  audit_id: string;
  session_nonce: string;
  prev_hash: string;
  prev_hash_secondary?: string;
  hash_alg: 'sha256' | 'sha256+sha3-256';
  timestamp: string;
  agent_id: string;
  human_id: string;
  intent_id: string;
  intent_hash: string;
  intent_hash_secondary?: string;
  policy_decision: AuditPolicyDecision;
  outcome: string;
  evidence: AuditEvidenceV2;
  pq_checkpoint_ref: string | null;
}

export interface PQCheckpoint {
  checkpoint_id: string;
  session_nonce: string;
  event_range: {
    from_audit_id: string;
    to_audit_id: string;
    count: number;
  };
  merkle_root: string;
  composite_sig: CompositeSignature;
}

// ── Bundle V2 ──

export interface BundleManifest {
  session_nonce: string;
  rpr_hash: string;
  passport_hash: string;
  intent_hash: string;
  policy_hash: string;
  audit_merkle_root: string;
  audit_merkle_root_secondary?: string;
  audit_count: number;
  pq_checkpoints?: string[];
  /** When the session began, signed with the manifest (spec/VERIFICATION.md V2-4). */
  session_issued_at?: string;
  session_expires_at?: string;
  intended_verifier?: string;
  canonicalization_profile?: 'dcp-jcs-v1';
}

export interface BundleSignerV2 {
  type: SignerType;
  id: string;
  kids: string[];
}

export interface BundleSignatureV2 {
  hash_alg: 'sha256' | 'sha256+sha3-256';
  created_at: string;
  signer: BundleSignerV2;
  manifest_hash: string;
  composite_sig: CompositeSignature;
}

export interface CitizenshipBundleV2 {
  dcp_bundle_version: '2.0';
  manifest: BundleManifest;
  responsible_principal_record: SignedPayload<ResponsiblePrincipalRecordV2 | BlindedResponsiblePrincipalRecordV2>;
  agent_passport: SignedPayload<AgentPassportV2>;
  intent: SignedPayload<IntentV2>;
  policy_decision: SignedPayload<PolicyDecisionV2>;
  audit_entries: AuditEventV2[];
  pq_checkpoints?: PQCheckpoint[];
}

export interface SignedBundleV2 {
  bundle: CitizenshipBundleV2;
  signature: BundleSignatureV2;
}

// ── Verifier Policy (verifier-authoritative, not in signed artifacts) ──

export interface VerifierPolicy {
  default_mode: VerificationMode;
  risk_overrides: Record<RiskTier, VerificationMode>;
  min_classical: number;
  min_pq: number;
  accepted_classical_algs: string[];
  accepted_pq_algs: string[];
  accepted_hash_algs: string[];
  require_session_binding: boolean;
  require_composite_binding: boolean;
  max_key_age_days: number;
  allow_v1_bundles: boolean;
  /** Phase 3: when true, classical signatures are not required even in hybrid mode */
  allow_classical_fallback_disable?: boolean;
  /** Phase 3: emit deprecation warnings for classical-only bundles */
  warn_classical_only_deprecated?: boolean;
  /** Phase 3: rejected algorithms from advisory auto-response */
  advisory_rejected_algs?: string[];
  /** Require bundles to include session_expires_at */
  require_session_expiry?: boolean;
  /** Max allowed session duration in seconds (0 = no limit) */
  max_session_duration_seconds?: number;
  /**
   * Require bundles to include an intended_verifier equal to verifier_id, which it requires: with it and without a
   * non-empty verifier_id, verifySignedBundleV2 throws a TypeError (a configuration error).
   */
  require_audience_binding?: boolean;
  /** This verifier's identity, required by require_audience_binding */
  verifier_id?: string;
}

// ── Governance Key Ceremony ──

export interface GovernanceKeySet {
  governance_id: string;
  keys: KeyEntry[];
  threshold: number;
  created_at: string;
  description: string;
}

export interface GovernanceSignedAdvisory {
  advisory: AlgorithmAdvisory;
  governance_signatures: Array<{
    party_id: string;
    kid: string;
    composite_sig: CompositeSignature;
  }>;
  threshold_met: boolean;
}

// ── Revocation V2 ──

export interface RevocationRecordV2 {
  dcp_version: '2.0';
  agent_id: string;
  human_id: string;
  revoked_kid: string;
  timestamp: string;
  reason: 'key_compromise' | 'key_rotation' | 'administrative' | 'key_compromise_emergency';
  composite_sig: CompositeSignature;
}

// ── Emergency Revocation (Gap #13) ──

export interface EmergencyRevocation {
  type: 'emergency_revocation';
  agent_id: string;
  human_id: string;
  revocation_secret: string;
  timestamp: string;
  reason: 'key_compromise_emergency';
}

// ── Jurisdiction Attestation V2 (Gap #3) ──

export interface JurisdictionAttestationV2 {
  type: 'jurisdiction_attestation';
  dcp_version: '2.0';
  issuer: string;
  jurisdiction: string;
  rpr_hash: string;
  agent_id: string;
  attested_at: string;
  expires_at: string;
  composite_sig: CompositeSignature;
}

// ── Human Confirmation V2 (Gap #3) ──

export interface HumanConfirmationV2 {
  dcp_version: '2.0';
  intent_id: string;
  session_nonce: string;
  human_id: string;
  timestamp: string;
  decision: ConfirmationDecision;
  composite_sig: CompositeSignature;
}

// ── Key Recovery — M-of-N Social Recovery (Gap #1) ──

export interface RecoveryShareHolder {
  holder_id: string;
  share_index: number;
  holder_kid: string;
}

export interface RecoveryConfig {
  type: 'recovery_config';
  human_id: string;
  threshold: number;
  total_shares: number;
  share_holders: RecoveryShareHolder[];
  created_at: string;
  composite_sig: CompositeSignature;
}

// ── Audit Trail Compaction ──

export interface AuditCompaction {
  type: 'audit_compaction';
  session_nonce: string;
  range: {
    from: string;
    to: string;
    count: number;
  };
  merkle_root: string;
  prev_hash: string;
  timestamp: string;
  composite_sig: CompositeSignature;
}

// ── Multi-Party Authorization (Gap #5) ──

export type MultiPartyOperation =
  | 'revoke_agent'
  | 'rotate_org_key'
  | 'change_jurisdiction'
  | 'modify_recovery_config';

export type AuthorizationRole = 'owner' | 'org_admin' | 'recovery_contact';

export interface PartyAuthorization {
  party_id: string;
  role: AuthorizationRole;
  composite_sig: CompositeSignature;
}

export interface MultiPartyAuthorization {
  type: 'multi_party_authorization';
  operation: MultiPartyOperation;
  operation_payload: Record<string, unknown>;
  required_parties: number;
  authorizations: PartyAuthorization[];
}

// ── Algorithm Deprecation Advisory (Gap #4) ──

export type AdvisorySeverity = 'critical' | 'high' | 'medium' | 'low';
export type AdvisoryAction = 'deprecate' | 'warn' | 'revoke';

export interface AlgorithmAdvisory {
  type: 'algorithm_advisory';
  advisory_id: string;
  severity: AdvisorySeverity;
  affected_algorithms: string[];
  action: AdvisoryAction;
  replacement_algorithms: string[];
  effective_date: string;
  grace_period_days: number;
  description: string;
  issued_at: string;
  issuer: string;
  composite_sig: CompositeSignature;
}

// ── DCP-05: Agent Lifecycle ──

export type LifecycleState = 'commissioned' | 'active' | 'declining' | 'decommissioned';
export type TerminationMode = 'planned_retirement' | 'termination_for_cause' | 'organizational_restructuring' | 'sudden_failure';
export type DataDisposition = 'transferred' | 'archived' | 'destroyed';

export interface VitalityMetrics {
  task_completion_rate: number;
  error_rate: number;
  human_satisfaction: number;
  policy_alignment: number;
}

export interface CommissioningCertificate {
  dcp_version: '2.0';
  agent_id: string;
  session_nonce: string;
  human_id: string;
  commissioning_authority: string;
  timestamp: string;
  purpose: string;
  initial_capabilities: Capability[];
  risk_tier: RiskTier;
  principal_binding_reference: string;
  composite_sig: CompositeSignature;
}

export interface VitalityReport {
  dcp_version: '2.0';
  agent_id: string;
  session_nonce: string;
  timestamp: string;
  vitality_score: number;
  state: LifecycleState;
  metrics: VitalityMetrics;
  prev_report_hash: string;
  composite_sig: CompositeSignature;
}

export interface DecommissioningRecord {
  dcp_version: '2.0';
  agent_id: string;
  session_nonce: string;
  human_id: string;
  timestamp: string;
  termination_mode: TerminationMode;
  reason: string;
  final_vitality_score: number;
  successor_agent_id: string | null;
  data_disposition: DataDisposition;
  composite_sig: CompositeSignature;
}

// ── DCP-06: Succession ──

export type TransitionType = 'planned' | 'forced' | 'emergency';
export type MemoryDisposition = 'transfer' | 'retain' | 'destroy';
export type MemoryClassification = Record<string, MemoryDisposition>;

export interface SuccessorPreference {
  agent_id: string;
  priority: number;
  conditions?: string;
}

export interface DigitalTestament {
  dcp_version: '2.0';
  agent_id: string;
  session_nonce: string;
  created_at: string;
  last_updated: string;
  successor_preferences: SuccessorPreference[];
  memory_classification: MemoryClassification;
  human_consent_required: boolean;
  testament_version: number;
  prev_testament_hash: string;
  composite_sig: CompositeSignature;
}

export interface SuccessionRecord {
  dcp_version: '2.0';
  predecessor_agent_id: string;
  successor_agent_id: string;
  session_nonce: string;
  timestamp: string;
  transition_type: TransitionType;
  human_consent: HumanConfirmationV2 | null;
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
  dcp_version: '2.0';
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

export type DisputeType = 'resource_conflict' | 'directive_conflict' | 'capability_conflict' | 'policy_conflict';
export type EscalationLevel = 'direct_negotiation' | 'contextual_arbitration' | 'human_appeal';
export type DisputeStatus = 'open' | 'in_negotiation' | 'arbitrated' | 'appealed' | 'resolved';
export type ObjectionType = 'ethical' | 'safety' | 'policy_violation' | 'capability_mismatch';
export type AuthorityLevel = 'local' | 'organizational' | 'cross_org';

export interface DisputeRecord {
  dcp_version: '2.0';
  dispute_id: string;
  session_nonce: string;
  initiator_agent_id: string;
  respondent_agent_id: string;
  dispute_type: DisputeType;
  evidence_hashes: string[];
  escalation_level: EscalationLevel;
  status: DisputeStatus;
  timestamp: string;
  composite_sig: CompositeSignature;
}

export interface ArbitrationResolution {
  dcp_version: '2.0';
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
  dcp_version: '2.0';
  jurisprudence_id: string;
  session_nonce: string;
  dispute_id: string;
  resolution_id: string;
  category: string;
  precedent_summary: string;
  applicable_contexts: string[];
  authority_level: AuthorityLevel;
  timestamp: string;
  composite_sig: CompositeSignature;
}

export interface ObjectionRecord {
  dcp_version: '2.0';
  objection_id: string;
  session_nonce: string;
  agent_id: string;
  directive_hash: string;
  objection_type: ObjectionType;
  reasoning: string;
  proposed_alternative: string | null;
  human_escalation_required: boolean;
  timestamp: string;
  composite_sig: CompositeSignature;
}

// ── DCP-08: Rights & Obligations ──

export type RightType = 'memory_integrity' | 'dignified_transition' | 'identity_consistency' | 'immutable_record';
export type ComplianceStatus = 'compliant' | 'non_compliant' | 'pending_review';

export interface RightEntry {
  right_type: RightType;
  scope: string;
  constraints?: string;
}

export interface RightsDeclaration {
  dcp_version: '2.0';
  declaration_id: string;
  session_nonce: string;
  agent_id: string;
  rights: RightEntry[];
  jurisdiction: string;
  timestamp: string;
  composite_sig: CompositeSignature;
}

export interface ObligationRecord {
  dcp_version: '2.0';
  obligation_id: string;
  session_nonce: string;
  agent_id: string;
  human_id: string;
  obligation_type: string;
  compliance_status: ComplianceStatus;
  evidence_hashes: string[];
  timestamp: string;
  composite_sig: CompositeSignature;
}

export interface RightsViolationReport {
  dcp_version: '2.0';
  violation_id: string;
  session_nonce: string;
  agent_id: string;
  violated_right: RightType;
  evidence_hashes: string[];
  dispute_id: string | null;
  timestamp: string;
  composite_sig: CompositeSignature;
}

// ── DCP-09: Delegation & Representation ──

export type ThresholdOperator = 'gt' | 'lt' | 'gte' | 'lte' | 'eq';
export type ThresholdAction = 'notify' | 'escalate' | 'block';

export interface AuthorityScopeEntry {
  domain: string;
  actions_permitted: string[];
  data_classes?: string[];
  limits?: Record<string, unknown>;
}

/** Whether a delegate may sub-delegate, and the greatest delegation_depth any descendant may reach (DCP-09 §3.5). */
export interface SubDelegationPolicy {
  permitted: boolean;
  max_depth: number;
}

/** A root mandate: the human principal's delegation to an agent. The chain fields are absent on a mandate that permits no sub-delegation. */
export interface DelegationMandate {
  dcp_version: '2.0';
  mandate_id: string;
  session_nonce: string;
  human_id: string;
  agent_id: string;
  authority_scope: AuthorityScopeEntry[];
  valid_from: string;
  valid_until: string;
  revocable: boolean;
  timestamp: string;
  /** Never present on a root mandate; typed so a chain can be read as DelegationMandate[]. */
  parent_mandate_id?: string;
  /** 0 on a root mandate when present. */
  delegation_depth?: number;
  sub_delegation?: SubDelegationPolicy;
  minimum_security_tier?: SecurityTier;
  human_composite_sig: CompositeSignature;
}

/** A sub-mandate (DCP-09 §3.5): a delegate agent's strictly narrower delegation to another agent, signed by the delegating agent. */
export interface SubMandate {
  dcp_version: '2.0';
  mandate_id: string;
  session_nonce: string;
  human_id: string;
  agent_id: string;
  authority_scope: AuthorityScopeEntry[];
  valid_from: string;
  valid_until: string;
  revocable: boolean;
  timestamp: string;
  parent_mandate_id: string;
  delegation_depth: number;
  sub_delegation?: SubDelegationPolicy;
  minimum_security_tier?: SecurityTier;
  delegator_composite_sig: CompositeSignature;
}

export interface AdvisoryDeclaration {
  dcp_version: '2.0';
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
  dcp_version: '2.0';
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
  dcp_version: '2.0';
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
  operator: ThresholdOperator;
  value: number;
  action_if_triggered: ThresholdAction;
}

export interface AwarenessThreshold {
  dcp_version: '2.0';
  threshold_id: string;
  session_nonce: string;
  agent_id: string;
  human_id: string;
  threshold_rules: ThresholdRule[];
  timestamp: string;
  composite_sig: CompositeSignature;
}

// ── Capability Discovery ──

export interface DcpCapabilities {
  supported_versions: string[];
  supported_algs: {
    signing: string[];
    kem: string[];
    hash: string[];
  };
  supported_wire_formats: string[];
  features: {
    composite_signatures: boolean;
    session_binding: boolean;
    blinded_rpr: boolean;
    dual_hash_chains: boolean;
    pq_checkpoints: boolean;
    emergency_revocation: boolean;
    multi_party_auth: boolean;
  };
  verifier_policy_hash: string;
  min_accepted_version: string;
}
