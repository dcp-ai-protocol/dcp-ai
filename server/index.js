#!/usr/bin/env node
/**
 * DCP Reference Gateway — V1 + V2 + Phase 3 (PQ-First) verification service.
 *
 * V1 Endpoints:
 *   GET  /health                              — Health check
 *   GET  /.well-known/dcp-capabilities.json   — Capability discovery
 *   POST /verify                              — Verify a signed bundle (V1 or V2)
 *   POST /anchor                              — Stub (501)
 *
 * V2 Endpoints:
 *   POST /v2/passport/register                — Register agent passport + keys
 *   POST /v2/intent/declare                   — Declare intent, get policy decision
 *   POST /v2/audit/append                     — Check a signed audit event and count it (none is kept)
 *   POST /v2/bundle/verify                    — Full V2 composite verification
 *   GET  /v2/keys/:kid                        — Key registry lookup
 *   POST /v2/keys/rotate                      — Key rotation with PoP
 *   POST /v2/emergency-revoke                 — Emergency revocation (panic button)
 *   POST /v2/admit                            — Admission: trusted principals, strict-v1 (spec/profiles/admission)
 *   POST /v2/multi-party/authorize            — Multi-party authorization, mpa-v1 (spec/profiles/multi-party);
 *                                               only with DCP_MULTI_PARTY_POLICY_FILE, and for the operator
 *                                               token only
 *
 * Phase 3 Endpoints:
 *   GET  /v2/policy                           — Current verifier policy (Phase 3)
 *   POST /v2/policy/mode                      — Switch verifier mode (pq_only etc.)
 *   POST /v2/advisory/auto-apply              — Auto-apply advisories to policy
 *   POST /v2/governance/register              — Register governance key set
 *   GET  /.well-known/governance-keys.json    — Published governance keys
 *
 * Admin endpoints (ADMIN_ROUTES) need `Authorization: Bearer $OPERATOR_TOKEN`.
 *
 * Environment:
 *   PORT, OPERATOR_TOKEN, VERIFIER_MODE, ALLOW_V1_BUNDLES,
 *   TRUST_PROXY — "true" behind a proxy that appends X-Forwarded-For (rate limiting)
 *   DCP_TRUSTED_PRINCIPALS_FILE — trust set (schemas/v2/principal_trust_set.schema.json) for
 *     POST /v2/admit; re-read when the file changes
 *   DCP_ADMISSION_PROFILE_FILE — strict-v1 profile (schemas/v2/admission_profile.schema.json);
 *     needs DCP_TRUSTED_PRINCIPALS_FILE and DCP_REVOCATION_LIST_URL
 *   DCP_MULTI_PARTY_POLICY_FILE — policy set (schemas/v2/multi_party_policy_set.schema.json) for
 *     POST /v2/multi-party/authorize; needs DCP_TRUSTED_PRINCIPALS_FILE, the keys of the parties,
 *     and an OPERATOR_TOKEN of at least 32 RFC 6750 b64token characters, which every request to
 *     the endpoint carries; read once at startup. Without it the endpoint does not exist
 *   DCP_DEMO_ENDPOINTS — "off" (the default) or "dcp-05-09": the 31 DCP-05–09 demo endpoints
 *     (schema checks only, no signature verification), each request needing the operator token;
 *     "dcp-05-09" needs an OPERATOR_TOKEN of at least 32 RFC 6750 b64token characters (server/demo-gate.js)
 *   DCP_REVOCATION_LIST_URL — complete deny list in the revocation service's
 *     /.well-known/dcp-revocations.json format; DCP_REVOCATION_LIST_AUTHORIZATION — optional
 *     Authorization header for it; DCP_REVOCATION_TIMEOUT_MS — default 5000
 */
import http from "http";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import Ajv from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import {
  DCP_CONTEXTS, DEFAULT_VERIFIER_POLICY, MultiPartyConfigError, createMultiPartyPolicyStore, createPrincipalTrustStore,
  effectiveVerificationMode, evaluateMultiPartyAuthorization, parseRfc3339, resolveStrictV1Profile, verifyKeyRotation,
} from "@dcp-ai/sdk";
import {
  verifySignedBundle, isV2Bundle, verifyCompositeSig, v2Registry, isCanonicalB64, KEY_BYTES, SIG_BYTES,
  admitSignedBundle, denyListRevocationSource,
} from "../lib/verify.js";
import { parseBody, getClientIp, isOperator, rateLimiter } from "../lib/http.js";
import { DEMO_FAMILIES, demoEnabled, isDemoOperator, usableOperatorToken } from "./demo-gate.js";
import { computeSecurityTier } from "../lib/security-tier.js";

const PORT = Number(process.env.PORT) || 3000;

// ── Production Constants ──

const MAX_STORE_ENTRIES = 10_000; // per-store cap before eviction
const MAX_ADVISORIES = 1_000;
const MAX_REGISTERED_KEYS = Number(process.env.MAX_REGISTERED_KEYS) || 10_000; // full: 507, never evicted
const MAX_RETIRED_KEYS_PER_AGENT = 4; // older rotated-out keys are dropped (kept as tombstones)
// A rotation record's timestamp: at most 5 minutes old and 30 seconds ahead of this clock.
const ROTATION_MAX_AGE_MS = 5 * 60_000;
const ROTATION_MAX_AHEAD_MS = 30_000;
// Over an agent's lifetime, so its tombstones stay bounded; daily rotation needs more.
const MAX_KEYS_PER_AGENT = Number(process.env.MAX_KEYS_PER_AGENT) || 64;
const REGISTRATIONS_PER_HOUR = Number(process.env.REGISTRATIONS_PER_HOUR) || 20; // per client
const GLOBAL_RATE_LIMIT = 100;   // requests per window per IP
const GLOBAL_RATE_WINDOW = 60_000; // 1 minute
// Bundle verification runs on the event loop, and each PQ checkpoint is one more composite signature to check. More are
// refused (413) before anything is verified. The elevated and maximum tiers checkpoint every audit event
// (spec/DCP-AI-v2.0.md § 14.1), so an intent of more than 16 actions there needs a higher limit.
const MAX_PQ_CHECKPOINTS = Number(process.env.MAX_PQ_CHECKPOINTS) || 16;
// POST /verify, /v2/bundle/verify and /v2/admit. A bundle signed with ML-DSA-65 is ~35 KB and each checkpoint ~5 KB; with
// SLH-DSA-192f, whose signatures are ~48 KB in base64, ~250 KB and ~48 KB.
const VERIFY_MAX_BODY_BYTES = 512 * 1024;
const VERIFY_BODY_TOO_LARGE = "Request body too large (max 512 KiB)";

// Endpoints that change the verifier's trust configuration (operator token).
const ADMIN_ROUTES = new Set([
  "/v2/policy/mode", "/v2/governance/register", "/v2/advisory/publish", "/v2/advisory/auto-apply",
]);

// ── Schema Validation (shared AJV instance) ──

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const baseDir = path.join(__dirname, "..");

function loadSchemasFromDir(ajv, schemasDir) {
  if (!fs.existsSync(schemasDir)) return;
  const files = fs.readdirSync(schemasDir).filter((f) => f.endsWith(".json"));
  for (const f of files) {
    const full = path.join(schemasDir, f);
    const schema = JSON.parse(fs.readFileSync(full, "utf8"));
    if (schema.$id) ajv.addSchema(schema, schema.$id);
    else ajv.addSchema(schema);
  }
}

const ajv = new Ajv({ allErrors: true, strict: false });
addFormats(ajv);
loadSchemasFromDir(ajv, path.join(baseDir, "schemas", "v1"));
loadSchemasFromDir(ajv, path.join(baseDir, "schemas", "v2"));

// A body can break a schema in as many places as it has members, and the answer would grow with it: the first
// MAX_SCHEMA_ERRORS are listed (api/openapi.yaml, ErrorResponse.details).
const MAX_SCHEMA_ERRORS = 50;

/**
 * Validate data against a schema $id.
 * Returns { valid: true } or { valid: false, errors: string[] }, with at most MAX_SCHEMA_ERRORS errors.
 */
function validateAgainstSchema(schemaId, data) {
  const validate = ajv.getSchema(schemaId);
  if (!validate) return { valid: true }; // schema not found — skip gracefully
  const ok = validate(data);
  if (ok) return { valid: true };
  return {
    valid: false,
    errors: (validate.errors || []).slice(0, MAX_SCHEMA_ERRORS).map(
      (e) => `${e.instancePath || "/"} ${e.message}`,
    ),
  };
}

// ── Verifier Policy (verifier-authoritative, not self-declared by agents) ──
// Phase 3: mutable policy supporting runtime mode switching and advisory auto-response

let VERIFIER_POLICY = {
  default_mode: "hybrid_required",
  risk_overrides: {
    high: "hybrid_required",
    medium: "hybrid_required",
    low: "hybrid_required",
  },
  min_classical: 1,
  min_pq: 1,
  accepted_classical_algs: ["ed25519"],
  accepted_pq_algs: ["ml-dsa-65", "slh-dsa-192f"],
  accepted_hash_algs: ["sha256", "sha384"],
  require_session_binding: true,
  require_composite_binding: true,
  max_key_age_days: 365,
  allow_v1_bundles: true,
  allow_classical_fallback_disable: false,
  warn_classical_only_deprecated: false,
  advisory_rejected_algs: [],
};

const VERIFIER_MODES = ["classical_only", "pq_only", "hybrid_required", "hybrid_preferred"];

/**
 * Whether this gateway still takes, from an agent, a signature with no post-quantum half: its mode allows one and no
 * advisory has withdrawn the classical algorithm. The signature checks of the gateway read their algorithms from the
 * SDK's default policy, which no advisory changes.
 */
function takesClassicalOnly(alg) {
  return ["classical_only", "hybrid_preferred"].includes(VERIFIER_POLICY.default_mode) &&
    VERIFIER_POLICY.accepted_classical_algs.includes(alg) &&
    !(VERIFIER_POLICY.advisory_rejected_algs || []).includes(alg);
}

/**
 * Whether the post-quantum half of a signature, when it has one, uses an algorithm the policy still takes: an
 * advisory that withdraws ML-DSA-65 reaches the hybrid signatures made with it.
 */
function takesPqHalf(sig) {
  const alg = sig?.pq?.alg;
  return alg === undefined || (VERIFIER_POLICY.accepted_pq_algs.includes(alg) && !(VERIFIER_POLICY.advisory_rejected_algs || []).includes(alg));
}

function setVerifierMode(mode) {
  VERIFIER_POLICY.default_mode = mode;
  VERIFIER_POLICY.risk_overrides = { high: mode, medium: mode, low: mode };

  if (mode === "pq_only") {
    VERIFIER_POLICY.min_classical = 0;
    VERIFIER_POLICY.min_pq = 1;
    VERIFIER_POLICY.require_composite_binding = false;
    VERIFIER_POLICY.allow_classical_fallback_disable = true;
    VERIFIER_POLICY.warn_classical_only_deprecated = true;
    VERIFIER_POLICY.allow_v1_bundles = false;
  } else if (mode === "hybrid_required") {
    VERIFIER_POLICY.min_classical = 1;
    VERIFIER_POLICY.min_pq = 1;
    VERIFIER_POLICY.require_composite_binding = true;
    VERIFIER_POLICY.allow_classical_fallback_disable = false;
    VERIFIER_POLICY.warn_classical_only_deprecated = false;
  } else if (mode === "classical_only") {
    VERIFIER_POLICY.min_classical = 1;
    VERIFIER_POLICY.min_pq = 0;
    VERIFIER_POLICY.require_composite_binding = false;
    VERIFIER_POLICY.warn_classical_only_deprecated = true;
  }
}

// Operator configuration (docker/fly env). pq_only already disables V1.
if (process.env.VERIFIER_MODE) {
  if (!VERIFIER_MODES.includes(process.env.VERIFIER_MODE)) {
    throw new Error(`Invalid VERIFIER_MODE '${process.env.VERIFIER_MODE}'. Valid: ${VERIFIER_MODES.join(", ")}`);
  }
  setVerifierMode(process.env.VERIFIER_MODE);
}
if (process.env.ALLOW_V1_BUNDLES === "false") VERIFIER_POLICY.allow_v1_bundles = false;

// DCP-05–09 demo endpoints: off unless DCP_DEMO_ENDPOINTS=dcp-05-09 with a usable OPERATOR_TOKEN; any other
// value stops the server here (server/demo-gate.js).
const DEMO_ENABLED = demoEnabled(process.env);

// ── Admission (spec/profiles/admission): operator files and URLs only, checked at startup ──

const ADMISSION = loadAdmission();

function loadAdmission() {
  const {
    DCP_TRUSTED_PRINCIPALS_FILE: trustFile,
    DCP_ADMISSION_PROFILE_FILE: profileFile,
    DCP_REVOCATION_LIST_URL: revocationUrl,
    DCP_REVOCATION_LIST_AUTHORIZATION: authorization,
    DCP_REVOCATION_TIMEOUT_MS: timeout,
  } = process.env;
  const names = ["DCP_TRUSTED_PRINCIPALS_FILE", "DCP_ADMISSION_PROFILE_FILE", "DCP_REVOCATION_LIST_URL", "DCP_REVOCATION_LIST_AUTHORIZATION", "DCP_REVOCATION_TIMEOUT_MS"];
  const given = names.filter((name) => process.env[name] !== undefined);
  if (given.length === 0) return null;
  // A variable set to nothing is a mistake, not an absent option: an empty profile file would
  // otherwise leave the server in trust-only mode without saying so.
  for (const name of given) {
    if (process.env[name].trim() === "") throw new Error(`CONFIG_INVALID_VALUE: ${name} is set but empty`);
  }
  const readJson = (file, label) => {
    try {
      return JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (e) {
      throw new Error(`${label}: cannot read ${file}: ${e.message}`);
    }
  };
  if (!trustFile) throw new Error("CONFIG_PROFILE_CONTRADICTION: admission needs DCP_TRUSTED_PRINCIPALS_FILE");
  if (profileFile && !revocationUrl) throw new Error("CONFIG_PROFILE_CONTRADICTION: strict-v1 needs DCP_REVOCATION_LIST_URL");
  if (revocationUrl && !profileFile) throw new Error("CONFIG_INVALID_VALUE: DCP_REVOCATION_LIST_URL is used by the strict-v1 profile only");
  if ((authorization !== undefined || timeout !== undefined) && !revocationUrl) {
    throw new Error("CONFIG_INVALID_VALUE: DCP_REVOCATION_LIST_AUTHORIZATION and DCP_REVOCATION_TIMEOUT_MS need DCP_REVOCATION_LIST_URL");
  }
  const timeoutMs = timeout === undefined ? 5000 : Number(timeout);
  if (!(Number.isFinite(timeoutMs) && timeoutMs > 0)) throw new Error("CONFIG_INVALID_VALUE: DCP_REVOCATION_TIMEOUT_MS");

  // The trust set is read on every admission and loaded again whenever its content changes (a
  // rotation needs no restart, and a replacement with the same mtime is not missed); a file that
  // no longer loads refuses admission until it is fixed.
  const load = (text) => ({ hash: crypto.createHash("sha256").update(text).digest("hex"), store: createPrincipalTrustStore(JSON.parse(text)) });
  let loaded;
  try {
    loaded = load(fs.readFileSync(trustFile, "utf8"));
  } catch (e) {
    throw new Error(`trust set: cannot load ${trustFile}: ${e.message}`);
  }
  const trust = () => {
    const text = fs.readFileSync(trustFile, "utf8");
    if (crypto.createHash("sha256").update(text).digest("hex") !== loaded.hash) loaded = load(text);
    return loaded.store;
  };
  const profile = profileFile ? resolveStrictV1Profile(readJson(profileFile, "profile")) : undefined;
  const revocationSource = revocationUrl
    ? denyListRevocationSource(revocationUrl, { headers: authorization ? { authorization } : {}, timeoutMs })
    : undefined;
  console.log(`[admission] trusted principals from ${trustFile}${profile ? `, profile strict-v1 for ${profile.verifierId}` : ""}`);
  return { trust, profile, revocationSource, timeoutMs };
}

// ── Multi-party authorization (spec/profiles/multi-party): the operator's policy set, checked at startup ──
// The parties, their roles, the threshold and the audience come from this file and the keys of the parties from the
// trusted principals; nothing of that is ever read from a request. Without the file there is no endpoint. With it,
// the endpoint is for the operator token only: its answers say which targets, parties, roles, thresholds and keys the
// operator has, and whoever asks is the operator's own executor. A route nobody could call, or one a short token
// opens, is not started.

const MULTI_PARTY = loadMultiParty();

function loadMultiParty() {
  const file = process.env.DCP_MULTI_PARTY_POLICY_FILE;
  if (file === undefined) return null;
  if (file.trim() === "") throw new Error("CONFIG_INVALID_VALUE: DCP_MULTI_PARTY_POLICY_FILE is set but empty");
  if (!ADMISSION) throw new Error("CONFIG_PROFILE_CONTRADICTION: multi-party authorization needs DCP_TRUSTED_PRINCIPALS_FILE");
  if (!usableOperatorToken(process.env.OPERATOR_TOKEN)) {
    throw new Error("CONFIG_INVALID_VALUE: DCP_MULTI_PARTY_POLICY_FILE needs OPERATOR_TOKEN, an RFC 6750 b64token of at least 32 characters");
  }
  let policy;
  try {
    policy = createMultiPartyPolicyStore(JSON.parse(fs.readFileSync(file, "utf8")));
  } catch (e) {
    throw new Error(`multi-party policy: cannot load ${file}: ${e.message}`);
  }
  console.log(`[multi-party] policy set ${JSON.stringify(policy.version)} from ${file}: ${policy.subjects.size} target(s)`);
  return { policy };
}

// Phase 3: POLICY_HASH is now computed dynamically via computePolicyHash()
const POLICY_HASH = computePolicyHash();

function computePolicyHash() {
  return "sha256:" + crypto.createHash("sha256")
    .update(JSON.stringify(VERIFIER_POLICY))
    .digest("hex");
}

const DCP_CAPABILITIES = {
  supported_versions: ["1.0", "2.0"],
  supported_algs: {
    signing: ["ed25519", "ml-dsa-65", "slh-dsa-192f"],
    kem: ["x25519", "ml-kem-768", "x25519-ml-kem-768"],
    hash: ["sha256", "sha3-256", "sha384"],
  },
  supported_wire_formats: ["application/json", "application/cbor"],
  features: {
    composite_signatures: true,
    session_binding: true,
    blinded_rpr: true,
    dual_hash_chains: true,
    pq_checkpoints: true,
    emergency_revocation: true,
    multi_party_auth: MULTI_PARTY !== null, // only under the operator's policy set (DCP_MULTI_PARTY_POLICY_FILE)
    pq_only_mode: true,
    // Not advertised until governance-signed advisories have a reviewed design: the gateway applies advisories under
    // the operator token, and does not verify governance signatures.
    advisory_auto_response: false,
    governance_keys: false,
    hsm_provider: false,         // no HSM backend in this repository
    // DCP-05 to DCP-09 are not implemented normatively here: the only endpoints are the schema-only demo below.
    agent_lifecycle: false,      // DCP-05
    succession: false,           // DCP-06
    dispute_resolution: false,   // DCP-07
    rights_obligations: false,   // DCP-08
    delegation: false,           // DCP-09
    dcp05_09_demo_endpoints: DEMO_ENABLED,
  },
  // Informative: what the DCP-05–09 demo endpoints are, whether or not they are enabled.
  demo_endpoints: {
    "dcp-05-09": { enabled: DEMO_ENABLED, normative: false, verifies_signatures: false, access: "operator_token" },
  },
  get verifier_policy_hash() { return computePolicyHash(); },
  min_accepted_version: "1.0",
};

// ── In-memory stores ──

const keyRegistry = new Map();       // kid -> { key, agent_id, registered_at }
const agentKids = new Map();         // agent_id -> Set of its kids in keyRegistry, oldest first
const keyCounts = new Map();         // agent_id -> keys it ever registered
const retiredKids = new Map();       // kid -> agent_id of dropped rotated-out keys: revoked for good
const passportRegistry = new Map();  // agent_id -> { created_at, registered_at }
const auditCounts = new Map();       // agent_id -> audit events accepted (the events are not kept)
const pqAgents = new Set();          // agent_ids that have registered a post-quantum key, now or before
const emergencyTokens = new Map();   // agent_id -> token_hash
const revokedKids = new Set();       // set of revoked kids
const revokedAgents = new Set();     // set of emergency-revoked agents
const algorithmAdvisories = [];      // algorithm deprecation advisories
let governanceKeySet = null;         // Phase 3: governance key set
const policyHistory = [];            // Phase 3: policy change audit trail

// DCP-05–09 stores
const lifecycleStore = new Map();    // agent_id -> { state, history[] }
const vitalityChains = new Map();    // agent_id -> [reports]
const testamentStore = new Map();    // agent_id -> testament
const successionHistory = new Map(); // agent_id -> [succession records]
const disputeStore = new Map();      // dispute_id -> dispute record
const jurisprudenceStore = [];       // jurisprudence bundles
const objectionStore = new Map();    // objection_id -> objection record
const rightsStore = new Map();       // agent_id -> rights declaration
const obligationStore = new Map();   // agent_id -> [obligations]
const violationStore = new Map();    // violation_id -> violation report
const mandateStore = new Map();      // mandate_id -> delegation mandate
const revokedMandates = new Set();   // revoked mandate IDs
const advisoryDeclarationStore = new Map();  // declaration_id -> advisory declaration
const mirrorStore = new Map();       // agent_id -> [mirrors]
const interactionStore = new Map();  // interaction_id -> interaction record
const thresholdStore = new Map();    // agent_id -> awareness threshold

// Per-client rate limiters
const checkGlobalRateLimit = rateLimiter(GLOBAL_RATE_LIMIT, GLOBAL_RATE_WINDOW);
const checkRateLimit = rateLimiter(5, 60_000); // emergency revocations
const checkRegistrationRate = rateLimiter(REGISTRATIONS_PER_HOUR, 3_600_000);

// ── Helpers ──

function detectDcpVersion(obj) {
  if (!obj || typeof obj !== "object") return null;
  if (obj.dcp_version === "1.0") return "1.0";
  if (obj.dcp_version === "2.0") return "2.0";
  if (obj.dcp_bundle_version === "2.0") return "2.0";
  if (obj.bundle?.dcp_bundle_version === "2.0") return "2.0";
  if (obj.bundle?.responsible_principal_record?.dcp_version === "1.0") return "1.0";
  return null;
}

function send(res, statusCode, body, dcpVersion) {
  if (res.writableEnded) return; // guard against double-send
  setSecurityHeaders(res);
  res.setHeader("Content-Type", "application/json");
  if (dcpVersion) res.setHeader("DCP-Version", dcpVersion);
  res.writeHead(statusCode);
  res.end(JSON.stringify(body));
}

// ── Store eviction (FIFO — evict oldest when cap reached) ──

function storeSet(map, key, value) {
  if (map.size >= MAX_STORE_ENTRIES && !map.has(key)) {
    const oldest = map.keys().next().value;
    map.delete(oldest);
  }
  map.set(key, value);
}

function storePush(map, key, value) {
  if (!map.has(key)) {
    if (map.size >= MAX_STORE_ENTRIES) {
      const oldest = map.keys().next().value;
      map.delete(oldest);
    }
    map.set(key, []);
  }
  const arr = map.get(key);
  if (arr.length >= MAX_STORE_ENTRIES) arr.shift(); // cap per-key arrays too
  arr.push(value);
}

// ── Input validation helpers ──

const SAFE_ID = /^[\w:.\-]{1,256}$/;

function isValidId(id) {
  return typeof id === "string" && SAFE_ID.test(id);
}

function validateRequiredIds(fields) {
  for (const [name, value] of Object.entries(fields)) {
    if (!value) return `Missing required field: ${name}`;
    if (!isValidId(value)) return `Invalid ${name} format (must be 1-256 alphanumeric/dash/dot/colon characters)`;
  }
  return null;
}

// ── Security headers ──

function setSecurityHeaders(res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Strict-Transport-Security", "max-age=63072000; includeSubDomains");
}

// keyRegistry is only written through these, so agentKids stays in step with it.
function registerKey(entry) {
  keyRegistry.set(entry.key.kid, entry);
  // Kept apart from the entries: a retired key's entry is dropped in time, and what its agent registered is not.
  if (!DEFAULT_VERIFIER_POLICY.accepted_classical_algs.includes(entry.key.alg)) pqAgents.add(entry.agent_id);
  if (!agentKids.has(entry.agent_id)) agentKids.set(entry.agent_id, new Set());
  agentKids.get(entry.agent_id).add(entry.key.kid);
  keyCounts.set(entry.agent_id, (keyCounts.get(entry.agent_id) ?? 0) + 1);
}

// Drops a retired key's entry but keeps its kid as a tombstone, so the key reads as
// revoked and can never be registered again, by anyone.
function dropKey(entry) {
  keyRegistry.delete(entry.key.kid);
  agentKids.get(entry.agent_id).delete(entry.key.kid);
  retiredKids.set(entry.key.kid, entry.agent_id);
}

const keysOf = (agentId) => [...(agentKids.get(agentId) ?? [])].map((kid) => keyRegistry.get(kid));

// A registered key can still sign for its agent: not revoked, not expired.
function isActiveKey(entry) {
  const { key } = entry;
  return key.status !== "revoked" && !revokedKids.has(key.kid) &&
    !(key.expires_at && new Date(key.expires_at) < new Date());
}

function deriveKid(alg, publicKeyB64) {
  const pkBytes = Buffer.from(publicKeyB64, "base64");
  const algBytes = Buffer.from(alg, "utf8");
  const sep = Buffer.from([0x00]);
  const input = Buffer.concat([algBytes, sep, pkBytes]);
  return crypto.createHash("sha256").update(input).digest("hex").slice(0, 32);
}

// sha256(secret) is the registered emergency token: the secret is 32 bytes, as 64 lowercase hex characters.
function opensToken(secret, token) {
  return typeof secret === "string" && /^[0-9a-f]{64}$/.test(secret) &&
    "sha256:" + crypto.createHash("sha256").update(Buffer.from(secret, "hex")).digest("hex") === token;
}

function validateSessionNonce(nonce) {
  return typeof nonce === "string" && /^[0-9a-f]{64}$/.test(nonce);
}

// ── Risk scoring for V2 intent declarations ──

const ACTION_RISK = {
  browse: 100, api_call: 300, send_email: 500, create_calendar_event: 200,
  initiate_payment: 900, update_crm: 400, write_file: 400, execute_code: 700,
};

const IMPACT_BASE = { low: 200, medium: 500, high: 900 };

const SENSITIVE_DATA = new Set([
  "pii", "credentials", "financial_data", "health_data", "children_data",
]);

const TIER_TO_VERIFICATION_MODE = {
  routine: "classical_only",
  standard: "hybrid_preferred",
  elevated: "hybrid_required",
  maximum: "hybrid_required",
};

const TIER_TO_CHECKPOINT_INTERVAL = {
  routine: 50,
  standard: 10,
  elevated: 1,
  maximum: 1,
};

function computeRiskScore(actionType, impact, dataClasses) {
  const base = IMPACT_BASE[impact] || 500;
  const actionWeight = ACTION_RISK[actionType] || 300;
  const sensitiveCount = (dataClasses || []).filter(d => SENSITIVE_DATA.has(d)).length;
  const dataBoost = sensitiveCount * 150;
  return Math.min(1000, Math.round((base + actionWeight) / 2 + dataBoost));
}

function resolveVerificationModeForTier(tier) {
  return TIER_TO_VERIFICATION_MODE[tier] || VERIFIER_POLICY.default_mode;
}

/**
 * Why POST /verify refuses a V1 bundle under VERIFIER_POLICY, or null. A V1 bundle has one Ed25519
 * signature and no post-quantum one, so it passes only where spec/VERIFICATION.md V2-10 would accept a
 * classical-only bundle: the rule of v1Refusal in integrations/express/src/dcp-verify.ts. The policy
 * mode is the one for the passport's risk_tier (default_mode without one; a risk_tier the policy has
 * no mode for counts as hybrid_required), raised by the security tier of the V1 intent and policy
 * decision. V1 risk_score is 0 to 1: a missing or invalid one fails closed to elevated. And the algorithm
 * of that one signature has to be one the policy still accepts: an advisory can withdraw it.
 */
const V1_SIGNATURE_ALG = "ed25519";
function v1Refusal(bundle) {
  if (!VERIFIER_POLICY.allow_v1_bundles) return "V1 bundles are disabled by verifier policy";
  if (!VERIFIER_POLICY.accepted_classical_algs.includes(V1_SIGNATURE_ALG) ||
      (VERIFIER_POLICY.advisory_rejected_algs || []).includes(V1_SIGNATURE_ALG)) {
    return `V1 bundles are not accepted here: they are signed with ${V1_SIGNATURE_ALG}, which the verifier policy no longer accepts`;
  }
  const b = bundle && typeof bundle === "object" ? bundle : {};
  const riskTier = b.agent_passport?.risk_tier;
  const known = typeof riskTier === "string" && Object.hasOwn(VERIFIER_POLICY.risk_overrides, riskTier);
  const policyMode = riskTier === undefined ? VERIFIER_POLICY.default_mode
    : known ? VERIFIER_POLICY.risk_overrides[riskTier] : undefined;
  const v1Score = b.policy_decision?.risk_score;
  const riskScore = typeof v1Score === "number" && v1Score >= 0 && v1Score <= 1 ? Math.round(v1Score * 1000) : undefined;
  const tier = computeSecurityTier(b.intent, { risk_score: riskScore });
  const mode = effectiveVerificationMode(policyMode, tier);
  if (mode === "classical_only" || mode === "hybrid_preferred") return null;
  return `V1 bundles are not accepted here: the policy requires ${mode} for this bundle (security tier ${tier}), ` +
    "and a V1 bundle has no post-quantum signature";
}

/** Why a verification route refuses to verify a signed bundle, or null: it carries, or its manifest lists, more than MAX_PQ_CHECKPOINTS. */
function checkpointRefusal(signedBundle) {
  const bundle = signedBundle?.bundle;
  const most = Math.max(...[bundle?.pq_checkpoints, bundle?.manifest?.pq_checkpoints].map((list) => (Array.isArray(list) ? list.length : 0)));
  return most > MAX_PQ_CHECKPOINTS ? `The bundle has more PQ checkpoints than this gateway verifies (at most ${MAX_PQ_CHECKPOINTS})` : null;
}

function decidePolicy(riskScore) {
  if (riskScore >= 800) {
    return { decision: "block", reasons: ["Risk score >= 800 (millirisk). Requires explicit human approval."] };
  }
  if (riskScore >= 500) {
    return { decision: "escalate", reasons: ["Risk score >= 500 (millirisk). Escalating for human review."] };
  }
  return { decision: "approve", reasons: ["Risk score within acceptable range."] };
}

// ── Server ──

const server = http.createServer(async (req, res) => {
  // Request timeout (30 seconds)
  res.setTimeout(30_000, () => {
    if (!res.writableEnded) send(res, 408, { error: "Request timeout" });
  });

  try {

  // Global rate limiting (all endpoints except health)
  if (req.method === "POST") {
    const ip = getClientIp(req);
    if (!checkGlobalRateLimit(ip)) {
      return send(res, 429, { error: "Rate limit exceeded. Max 100 requests per minute." });
    }
  }

  // DCP-05–09 demo endpoints (server/demo-gate.js): before any body is read or store touched. Off, the whole
  // namespace of their twelve families is not found; on, it needs exactly "Bearer <OPERATOR_TOKEN>".
  if (DEMO_FAMILIES.test(req.url ?? "")) {
    res.setHeader("Connection", "close"); // a body still arriving is not waited for
    if (!DEMO_ENABLED) return send(res, 404, { error: "Not found" });
    if (!isDemoOperator(req.headers.authorization, process.env.OPERATOR_TOKEN)) {
      res.setHeader("WWW-Authenticate", "Bearer");
      return send(res, 401, { error: "Operator token required (Authorization: Bearer <OPERATOR_TOKEN>)" });
    }
    res.removeHeader("Connection");
  }

  if (req.method === "POST" && ADMIN_ROUTES.has(req.url) && !isOperator(req)) {
    res.setHeader("WWW-Authenticate", "Bearer");
    return send(res, 401, { error: "Operator token required (Authorization: Bearer <OPERATOR_TOKEN>)" });
  }

  // Health check
  if (req.method === "GET" && (req.url === "/" || req.url === "/health")) {
    send(res, 200, {
      ok: true,
      service: "dcp-verification",
      supported_versions: ["1.0", "2.0"],
      registered_agents: passportRegistry.size,
      registered_keys: keyRegistry.size,
    });
    return;
  }

  // Capability discovery
  if (req.method === "GET" && req.url === "/.well-known/dcp-capabilities.json") {
    send(res, 200, DCP_CAPABILITIES, "2.0");
    return;
  }

  // ── V1/V2: Bundle verification (auto-detects version) ──
  if (req.method === "POST" && req.url === "/verify") {
    let body;
    try { body = await parseBody(req, VERIFY_MAX_BODY_BYTES); }
    catch (e) {
      if (e.message === "PAYLOAD_TOO_LARGE") return send(res, 413, { error: VERIFY_BODY_TOO_LARGE });
      return send(res, 400, { verified: false, errors: ["Invalid JSON body"] });
    }

    const signedBundle = body.signed_bundle;
    if (!signedBundle) {
      return send(res, 400, { verified: false, errors: ["Missing signed_bundle in body"] });
    }
    const tooManyCheckpoints = checkpointRefusal(signedBundle);
    if (tooManyCheckpoints) return send(res, 413, { verified: false, errors: [tooManyCheckpoints] });

    const version = detectDcpVersion(signedBundle);

    if (version === "2.0") {
      const { verified, errors, warnings = [] } = await verifySignedBundle(
        signedBundle, body.public_key_b64, undefined, { policy: VERIFIER_POLICY },
      );

      let resolvedTier = null;
      const intentPayload = signedBundle.bundle?.intent?.payload;
      if (intentPayload) {
        resolvedTier = computeSecurityTier(intentPayload, signedBundle.bundle?.policy_decision?.payload);
      }

      send(res, 200, {
        verified,
        dcp_version: "2.0",
        errors,
        warnings,
        verifier_policy_hash: computePolicyHash(),
        resolved_tier: resolvedTier,
      }, "2.0");
      return;
    }

    // V1 verification
    const refusal = v1Refusal(signedBundle.bundle);
    if (refusal) {
      return send(res, 200, { verified: false, dcp_version: "1.0", errors: [refusal], warnings: [] }, "1.0");
    }

    const publicKeyB64 = body.public_key_b64 || signedBundle?.signature?.signer?.public_key_b64;
    if (!publicKeyB64) {
      return send(res, 400, {
        verified: false,
        errors: ["Missing public key (provide public_key_b64 or bundle must include signer.public_key_b64)."],
      }, "1.0");
    }

    const result = await verifySignedBundle(signedBundle, publicKeyB64);
    send(res, 200, {
      verified: result.verified,
      dcp_version: "1.0",
      errors: result.errors || [],
      // Without a pinned key, the signature only shows that the bundle agrees with the key it declares.
      warnings: body.public_key_b64 ? [] : [
        "Signature checked against the key the bundle declares (signature.signer.public_key_b64); " +
          "send public_key_b64 to check it against a key you trust",
      ],
    }, "1.0");
    return;
  }

  // ── V2: Admission against the operator's trusted principals (and strict-v1) ──
  // Only signed_bundle is read from the body: the trust set, profile, audience and revocation
  // source are the operator's.
  if (req.method === "POST" && req.url === "/v2/admit") {
    if (!ADMISSION) {
      return send(res, 501, { error: "Admission is not configured (DCP_TRUSTED_PRINCIPALS_FILE)" }, "2.0");
    }
    let body;
    try { body = await parseBody(req, VERIFY_MAX_BODY_BYTES); }
    catch (e) {
      if (e.message === "PAYLOAD_TOO_LARGE") return send(res, 413, { error: VERIFY_BODY_TOO_LARGE });
      return send(res, 400, { admitted: false, errors: ["Invalid JSON body"] }, "2.0");
    }
    if (!body?.signed_bundle) return send(res, 400, { admitted: false, errors: ["Missing signed_bundle in body"] }, "2.0");
    const tooManyCheckpoints = checkpointRefusal(body.signed_bundle);
    if (tooManyCheckpoints) return send(res, 413, { admitted: false, errors: [tooManyCheckpoints] }, "2.0");
    let trust;
    try {
      trust = ADMISSION.trust();
    } catch (e) {
      console.error(`[admission] trusted principals unavailable: ${e.message}`);
      return send(res, 503, { admitted: false, errors: ["Trusted principals unavailable"] }, "2.0");
    }
    const result = await admitSignedBundle(body.signed_bundle, {
      profile: ADMISSION.profile,
      trust,
      revocationSource: ADMISSION.revocationSource,
      revocationTimeoutMs: ADMISSION.timeoutMs,
      policy: ADMISSION.profile ? undefined : VERIFIER_POLICY,
    });
    send(res, 200, {
      verified: result.verified,
      admitted: result.admitted,
      principal_trust: result.principal_trust,
      profile: result.profile,
      profile_compliance: result.profile_compliance,
      action_authorized: result.action_authorized,
      recorded_decision: result.recorded_decision,
      trust_set_version: result.trust_set_version,
      codes: [...new Set(result.errors.map((e) => e.code))].sort(),
      errors: result.errors.map((e) => e.message),
      warnings: result.verification.warnings ?? [],
    }, "2.0");
    return;
  }

  // ── V2: Register passport + keys ──
  // The passport's composite self-signature proves possession of its signer
  // keys, and only those are registered. Re-registering an agent must be signed
  // by all of its active keys; replacing its emergency token also takes the
  // token's secret or the operator.
  if (req.method === "POST" && req.url === "/v2/passport/register") {
    if (!checkRegistrationRate(getClientIp(req))) {
      return send(res, 429, { error: `Rate limit exceeded. Max ${REGISTRATIONS_PER_HOUR} registrations per hour.` });
    }

    let body;
    try { body = await parseBody(req); }
    catch (e) {
      if (e.message === "PAYLOAD_TOO_LARGE") return send(res, 413, { error: "Request body too large (max 1 MB)" });
      return send(res, 400, { error: "Invalid JSON" });
    }

    const { signed_passport } = body;
    if (!signed_passport?.payload || !signed_passport?.composite_sig) {
      return send(res, 400, { error: "Missing signed_passport with payload and composite_sig" });
    }

    const passport = signed_passport.payload;
    if (passport.dcp_version !== "2.0") {
      return send(res, 400, { error: "Only V2 passports supported" });
    }

    const schemaResult = validateAgainstSchema(
      "https://dcp-ai.org/schemas/v2/agent_passport.schema.json", passport);
    if (!schemaResult.valid) {
      return send(res, 400, { error: "Schema validation failed", details: schemaResult.errors });
    }

    // The first registration claims the agent_id, and a passport is only self-signed:
    // anyone could claim a victim's agent_id first and revoke it. The operator vouches
    // for new agents; re-registering stays self-service.
    if (!passportRegistry.has(passport.agent_id) && !isOperator(req)) {
      res.setHeader("WWW-Authenticate", "Bearer");
      return send(res, 401, {
        error: "Registering a new agent_id needs the operator token (Authorization: Bearer <OPERATOR_TOKEN>)",
      });
    }

    // Verify deterministic kids
    for (const key of passport.keys) {
      const expectedKid = deriveKid(key.alg, key.public_key_b64);
      if (key.kid !== expectedKid) {
        return send(res, 400, {
          error: `Kid mismatch for ${key.alg}: expected ${expectedKid}, got ${key.kid}`,
        });
      }
    }

    const sig = signed_passport.composite_sig;
    const allowClassicalOnly = takesClassicalOnly(sig?.classical?.alg);
    if (!takesPqHalf(sig) || !(await verifyCompositeSig(DCP_CONTEXTS.AgentPassport, passport, sig, passport.keys, { allowClassicalOnly }))) {
      return send(res, 403, { error: "Passport signature does not verify against the passport's own keys" });
    }

    const agentId = passport.agent_id;
    if (revokedAgents.has(agentId)) {
      return send(res, 403, { error: `Agent ${agentId} has been revoked` });
    }

    const signerKids = [sig.classical.kid, sig.pq?.kid].filter(Boolean);
    const registered = passportRegistry.get(agentId);
    if (registered) {
      // Exactly the agent's active keys must sign, whatever VERIFIER_MODE allows new
      // agents, and the passport must be newer: signed passports are public, so an old
      // one can be replayed to bring back an old token.
      const agentKeys = keysOf(agentId);
      const activeKids = agentKeys.filter(isActiveKey).map((entry) => entry.key.kid);
      // Each key family the agent registered needs an active key: once its PQ key has
      // expired, its Ed25519 key alone must not replace the token. Recovery then goes
      // through the emergency token or the operator.
      const family = (alg) => (DEFAULT_VERIFIER_POLICY.accepted_classical_algs.includes(alg) ? "classical" : "pq");
      const families = new Set(agentKeys.map((entry) => family(entry.key.alg)));
      const activeFamilies = new Set(agentKeys.filter(isActiveKey).map((entry) => family(entry.key.alg)));
      const signedByAllActive = families.size === activeFamilies.size && activeKids.length > 0 &&
        activeKids.length === signerKids.length && activeKids.every((kid) => signerKids.includes(kid));
      if (!signedByAllActive) {
        return send(res, 409, {
          error: `Agent ${agentId} is already registered; re-registration must be signed by all of its active keys`,
        });
      }
      if (!(Date.parse(passport.created_at) > Date.parse(registered.created_at))) {
        return send(res, 409, { error: "Re-registration needs a passport newer (created_at) than the registered one" });
      }
      // The emergency token is the principal's way out when these keys are compromised, so the
      // keys alone do not replace it: that takes the registered token's secret, or the operator.
      const currentToken = emergencyTokens.get(agentId);
      const newToken = passport.emergency_revocation_token;
      if (currentToken && newToken && newToken !== currentToken &&
          !opensToken(body.current_revocation_secret, currentToken) && !isOperator(req)) {
        return send(res, 403, {
          error: "Replacing the emergency revocation token needs current_revocation_secret (the registered token's secret) or the operator token",
        });
      }
    }
    const takenKid = signerKids.find((kid) =>
      retiredKids.has(kid) || (keyRegistry.has(kid) && keyRegistry.get(kid).agent_id !== agentId));
    if (takenKid) {
      return send(res, 409, { error: `Key ${takenKid} is retired or registered to another agent` });
    }
    // Evicting identities would let anyone re-register an evicted agent_id.
    if (!passportRegistry.has(agentId) && keyRegistry.size >= MAX_REGISTERED_KEYS) {
      return send(res, 507, { error: "Key registry full" });
    }

    const registeredAt = new Date().toISOString();
    // Registered entries are kept, so a new passport cannot extend a key's expires_at.
    for (const key of passport.keys.filter((k) => signerKids.includes(k.kid) && !keyRegistry.has(k.kid))) {
      registerKey({ key, agent_id: agentId, registered_at: registeredAt });
    }
    // Only what re-registration needs: a whole signed passport could be ~1 MB per agent.
    passportRegistry.set(agentId, { created_at: passport.created_at, registered_at: registeredAt });

    // Register emergency token if present
    if (passport.emergency_revocation_token) {
      emergencyTokens.set(agentId, passport.emergency_revocation_token);
    }

    send(res, 201, {
      ok: true,
      agent_id: agentId,
      registered_kids: signerKids,
    }, "2.0");
    return;
  }

  // ── V2: Declare intent ──
  if (req.method === "POST" && req.url === "/v2/intent/declare") {
    let body;
    try { body = await parseBody(req); }
    catch (e) {
      if (e.message === "PAYLOAD_TOO_LARGE") return send(res, 413, { error: "Request body too large (max 1 MB)" });
      return send(res, 400, { error: "Invalid JSON" });
    }

    const { signed_intent } = body;
    if (!signed_intent?.payload || !signed_intent?.composite_sig) {
      return send(res, 400, { error: "Missing signed_intent with payload and composite_sig" });
    }

    const intent = signed_intent.payload;

    // Verify agent is registered
    if (!passportRegistry.has(intent.agent_id)) {
      return send(res, 400, { error: `Agent ${intent.agent_id} not registered` });
    }

    // Verify agent is not revoked
    if (revokedAgents.has(intent.agent_id)) {
      return send(res, 403, { error: `Agent ${intent.agent_id} has been revoked` });
    }

    // Risk scoring + adaptive security tier
    const riskScore = computeRiskScore(
      intent.action_type,
      intent.estimated_impact,
      intent.data_classes,
    );
    const { decision, reasons } = decidePolicy(riskScore);
    const resolvedTier = computeSecurityTier(intent, { risk_score: riskScore });
    const tierVerificationMode = resolveVerificationModeForTier(resolvedTier);

    const policyDecision = {
      dcp_version: "2.0",
      intent_id: intent.intent_id,
      session_nonce: intent.session_nonce,
      decision,
      risk_score: riskScore,
      reasons,
      required_confirmation: decision === "block" || decision === "escalate"
        ? { type: "human_approve", fields: ["action_type", "target", "estimated_impact"] }
        : null,
      applied_policy_hash: computePolicyHash(),
      timestamp: new Date().toISOString(),
      resolved_tier: resolvedTier,
    };

    send(res, 200, {
      ok: true,
      policy_decision: policyDecision,
      security_tier: resolvedTier,
      verification_mode: tierVerificationMode,
      checkpoint_interval: TIER_TO_CHECKPOINT_INTERVAL[resolvedTier],
    }, "2.0");
    return;
  }

  // ── V2: Append audit event ──
  // The event is checked and counted, not kept: a V2 audit entry (schemas/v2/audit_entry.schema.json) of a
  // registered agent, with `signature` a composite signature over it under "DCP-AI.v2.AuditEvent" by the
  // agent's active keys, both of them when it registered a post-quantum key. prev_hash is not compared:
  // the gateway has no earlier event to compare it with, and the chain is the agent's to keep.
  if (req.method === "POST" && req.url === "/v2/audit/append") {
    let body;
    try { body = await parseBody(req); }
    catch (e) {
      if (e.message === "PAYLOAD_TOO_LARGE") return send(res, 413, { error: "Request body too large (max 1 MB)" });
      return send(res, 400, { error: "Invalid JSON" });
    }

    const { audit_event, signature } = body;
    const schemaResult = validateAgainstSchema("https://dcp-ai.org/schemas/v2/audit_entry.schema.json", audit_event);
    if (!audit_event || !schemaResult.valid) {
      return send(res, 400, { error: "Missing or invalid audit_event", details: schemaResult.errors });
    }

    const agentId = audit_event.agent_id;
    if (!passportRegistry.has(agentId)) {
      return send(res, 400, { error: `Agent ${agentId} not registered` });
    }

    // Revoked and expired keys are not active, so a revoked agent has none to sign with. One classical key is
    // enough only for an agent that never registered a post-quantum one: its entries today do not say that.
    const activeKeys = keysOf(agentId).filter(isActiveKey).map((entry) => entry.key);
    const allowClassicalOnly = !pqAgents.has(agentId) && takesClassicalOnly(signature?.classical?.alg);
    if (!takesPqHalf(signature) || !(await verifyCompositeSig(DCP_CONTEXTS.AuditEvent, audit_event, signature, activeKeys, { allowClassicalOnly }))) {
      return send(res, 403, { error: "signature does not verify against the agent's active registered keys" });
    }

    const chainLength = (auditCounts.get(agentId) ?? 0) + 1;
    auditCounts.set(agentId, chainLength);

    send(res, 201, {
      ok: true,
      audit_id: audit_event.audit_id,
      chain_length: chainLength,
    }, "2.0");
    return;
  }

  // ── V2: Full bundle verification (tier-aware) ──
  if (req.method === "POST" && req.url === "/v2/bundle/verify") {
    let body;
    try { body = await parseBody(req, VERIFY_MAX_BODY_BYTES); }
    catch (e) {
      if (e.message === "PAYLOAD_TOO_LARGE") return send(res, 413, { error: VERIFY_BODY_TOO_LARGE });
      return send(res, 400, { verified: false, errors: ["Invalid JSON body"] });
    }

    const signedBundle = body.signed_bundle || body;
    if (!signedBundle.bundle || !signedBundle.signature) {
      return send(res, 400, {
        verified: false,
        errors: ["Missing bundle or signature fields"],
      });
    }

    if (!isV2Bundle(signedBundle)) {
      return send(res, 400, { verified: false, errors: ["Not a V2 signed bundle (use POST /verify for V1)"] });
    }
    const tooManyCheckpoints = checkpointRefusal(signedBundle);
    if (tooManyCheckpoints) return send(res, 413, { verified: false, errors: [tooManyCheckpoints] });

    // Verification enforces the advertised VERIFIER_POLICY (mode, accepted and
    // advisory-rejected algorithms).
    const { errors, warnings = [] } = await verifySignedBundle(
      signedBundle, body.public_key_b64, undefined, { policy: VERIFIER_POLICY },
    );

    // Compute resolved tier from intent inside the bundle
    let resolvedTier = null;
    const intentPayload = signedBundle.bundle?.intent?.payload;
    if (intentPayload) {
      resolvedTier = computeSecurityTier(intentPayload, signedBundle.bundle?.policy_decision?.payload);

      // Tier-aware verification mode enforcement
      const requiredMode = resolveVerificationModeForTier(resolvedTier);
      const cs = signedBundle.signature?.composite_sig;
      if (cs && requiredMode === "hybrid_required" && cs.binding === "classical_only") {
        errors.push(`Security tier '${resolvedTier}' requires hybrid signatures, but bundle has classical_only`);
      }
    }

    const verified = errors.length === 0;

    send(res, 200, {
      verified,
      dcp_version: "2.0",
      errors,
      warnings,
      verifier_policy_hash: computePolicyHash(),
      resolved_tier: resolvedTier,
      verification_mode: resolvedTier ? resolveVerificationModeForTier(resolvedTier) : VERIFIER_POLICY.default_mode,
      session_binding_valid: !errors.some(e => e.includes("session_nonce")),
      manifest_valid: !errors.some(e => e.includes("manifest")),
    }, "2.0");
    return;
  }

  // ── V2: Key registry lookup ──
  const keyLookupMatch = req.url?.match(/^\/v2\/keys\/([0-9a-f]+)$/);
  if (req.method === "GET" && keyLookupMatch) {
    const kid = keyLookupMatch[1];
    const entry = keyRegistry.get(kid);

    if (!entry && retiredKids.has(kid)) {
      return send(res, 200, { found: true, revoked: true, retired: true, kid, key: null, agent_id: retiredKids.get(kid) }, "2.0");
    }
    if (!entry) {
      return send(res, 404, { found: false, kid }, "2.0");
    }

    // Check if revoked
    if (revokedKids.has(kid)) {
      return send(res, 200, {
        found: true,
        revoked: true,
        kid,
        key: entry.key,
        agent_id: entry.agent_id,
      }, "2.0");
    }

    // Check if expired (short-lived cert)
    if (entry.key.expires_at && new Date(entry.key.expires_at) < new Date()) {
      return send(res, 200, {
        found: true,
        expired: true,
        kid,
        key: entry.key,
        agent_id: entry.agent_id,
      }, "2.0");
    }

    send(res, 200, {
      found: true,
      kid,
      key: entry.key,
      agent_id: entry.agent_id,
    }, "2.0");
    return;
  }

  // ── V2: Key rotation ──
  // The body is a KeyRotationRecord (@dcp-ai/sdk createKeyRotation): the new
  // key proves possession and the old key authorizes, both signing
  // {old_kid, new_kid, timestamp} under "DCP-AI.v2.KeyRotation".
  if (req.method === "POST" && req.url === "/v2/keys/rotate") {
    let body;
    try { body = await parseBody(req); }
    catch (e) {
      if (e.message === "PAYLOAD_TOO_LARGE") return send(res, 413, { error: "Request body too large (max 1 MB)" });
      return send(res, 400, { error: "Invalid JSON" });
    }

    const { old_kid, new_key, proof_of_possession, authorization_sig, timestamp } = body;

    if (!old_kid || !new_key || !proof_of_possession || !authorization_sig || !timestamp) {
      return send(res, 400, {
        error: "Missing required fields: old_kid, new_key, proof_of_possession, authorization_sig, timestamp",
      });
    }

    const keyResult = validateAgainstSchema("https://dcp-ai.org/schemas/v2/key_entry.schema.json", new_key);
    if (!keyResult.valid) {
      return send(res, 400, { error: "Invalid new_key", details: keyResult.errors });
    }
    if (!isCanonicalB64(new_key.public_key_b64, KEY_BYTES[new_key.alg]) ||
        ![proof_of_possession, authorization_sig].every((s) => isCanonicalB64(s?.sig_b64, SIG_BYTES[s?.alg]))) {
      return send(res, 400, { error: "Keys and signatures must be canonical base64 of their algorithm's size" });
    }

    // Verify old key exists
    const oldEntry = keyRegistry.get(old_kid);
    if (!oldEntry) {
      return send(res, 404, { error: `Key ${old_kid} not found` });
    }
    if (!isActiveKey(oldEntry) || revokedAgents.has(oldEntry.agent_id)) {
      return send(res, 403, { error: `Key ${old_kid} is revoked or expired` });
    }
    // A rotation record signs kids, not the new key's other fields. Until a record that covers more, it is taken only
    // for an agent that never registered a post-quantum key, from one classical key to another, and only fresh.
    if (pqAgents.has(oldEntry.agent_id)) {
      return send(res, 409, { error: "Key rotation records are not accepted for an agent that has registered a post-quantum key" });
    }
    if (![oldEntry.key.alg, new_key.alg].every((alg) => DEFAULT_VERIFIER_POLICY.accepted_classical_algs.includes(alg))) {
      return send(res, 409, { error: "A key rotation record replaces a classical key with a classical key" });
    }
    const signedAt = parseRfc3339(timestamp);
    if (signedAt === undefined || signedAt < Date.now() - ROTATION_MAX_AGE_MS || signedAt > Date.now() + ROTATION_MAX_AHEAD_MS) {
      return send(res, 400, { error: "timestamp must be an RFC 3339 time within the last 5 minutes and at most 30 seconds ahead" });
    }

    // Verify new kid is deterministic
    const expectedKid = deriveKid(new_key.alg, new_key.public_key_b64);
    if (new_key.kid !== expectedKid) {
      return send(res, 400, {
        error: `Kid mismatch: expected ${expectedKid}, got ${new_key.kid}`,
      });
    }
    if (keyRegistry.has(new_key.kid) || retiredKids.has(new_key.kid)) {
      return send(res, 409, { error: `Key ${new_key.kid} is already registered or retired` });
    }
    if ((keyCounts.get(oldEntry.agent_id) ?? 0) >= MAX_KEYS_PER_AGENT) {
      return send(res, 409, {
        error: `Agent ${oldEntry.agent_id} has used its ${MAX_KEYS_PER_AGENT} keys; register a new agent_id`,
      });
    }

    const rotation = await verifyKeyRotation(
      v2Registry,
      { old_kid, new_kid: new_key.kid, new_key, timestamp, proof_of_possession, authorization_sig },
      oldEntry.key.public_key_b64,
      new_key.public_key_b64,
    ).catch(() => ({ valid: false }));
    if (!rotation.valid) {
      return send(res, 403, {
        error: "Rotation not proven: proof_of_possession must be signed by new_key and authorization_sig by old_kid",
      });
    }
    // This rotation retires the old key, so drop the agent's oldest retired keys first:
    // a rotation then still fits in a full registry.
    const retired = keysOf(oldEntry.agent_id).filter((entry) => entry.key.status === "revoked");
    for (const entry of retired.slice(0, Math.max(0, retired.length + 1 - MAX_RETIRED_KEYS_PER_AGENT))) dropKey(entry);
    if (keyRegistry.size >= MAX_REGISTERED_KEYS) {
      return send(res, 507, { error: "Key registry full" });
    }

    // Register the new key with fields this server sets, not the record's unsigned ones: it is active from now, and
    // expires when the old key would have (a rotation does not extend a key's lifetime).
    const rotatedAt = new Date().toISOString();
    registerKey({
      key: {
        kid: new_key.kid,
        alg: new_key.alg,
        public_key_b64: new_key.public_key_b64,
        created_at: rotatedAt,
        expires_at: oldEntry.key.expires_at ?? null,
        status: "active",
      },
      agent_id: oldEntry.agent_id,
      registered_at: rotatedAt,
      rotated_from: old_kid,
    });

    // The old key is retired at once: this server keeps no grace window in which both keys are accepted.
    oldEntry.key.status = "revoked";

    send(res, 200, {
      ok: true,
      old_kid,
      new_kid: new_key.kid,
      agent_id: oldEntry.agent_id,
      rotated_at: rotatedAt,
    }, "2.0");
    return;
  }

  // ── V2: Emergency revocation (panic button) ──
  if (req.method === "POST" && req.url === "/v2/emergency-revoke") {
    const ip = getClientIp(req);
    if (!checkRateLimit(ip)) {
      return send(res, 429, { error: "Rate limit exceeded. Try again later." });
    }

    let body;
    try { body = await parseBody(req); }
    catch (e) {
      if (e.message === "PAYLOAD_TOO_LARGE") return send(res, 413, { error: "Request body too large (max 1 MB)" });
      return send(res, 400, { error: "Invalid JSON" });
    }

    const { agent_id, human_id, revocation_secret } = body;

    if (!agent_id || !revocation_secret) {
      return send(res, 400, {
        error: "Missing required fields: agent_id, revocation_secret",
      });
    }

    if (!/^[0-9a-f]{64}$/.test(revocation_secret)) {
      return send(res, 400, { error: "Invalid revocation_secret format" });
    }

    // Look up emergency token
    const tokenHash = emergencyTokens.get(agent_id);
    if (!tokenHash) {
      return send(res, 404, {
        error: "No emergency revocation token registered for this agent",
      });
    }

    // Verify pre-image
    if (!opensToken(revocation_secret, tokenHash)) {
      console.log(`[emergency-revoke] FAILED attempt for agent ${agent_id} from ${ip}`);
      return send(res, 403, { error: "Invalid revocation secret" });
    }

    // Revoke all keys for this agent
    revokedAgents.add(agent_id);
    let keysRevoked = 0;

    for (const entry of keysOf(agent_id)) {
      revokedKids.add(entry.key.kid);
      entry.key.status = "revoked";
      keysRevoked++;
    }

    // Consume the token (one-time use)
    emergencyTokens.delete(agent_id);

    console.log(`[emergency-revoke] Agent ${agent_id} revoked (${keysRevoked} keys)`);
    send(res, 200, {
      ok: true,
      agent_id,
      revoked_at: new Date().toISOString(),
      keys_revoked: keysRevoked,
    }, "2.0");
    return;
  }

  // ── V2: Multi-party authorization under the mpa-v1 profile (spec/profiles/multi-party) ──
  // Only the record and what the caller is about to do are read from the body. The parties, their
  // roles and keys, the threshold and the audience are the operator's. Nothing is executed here and
  // the evaluation keeps no state: a caller whose operation is not idempotent consumes request_id
  // and executes atomically. Without the operator's policy set the route does not exist. With it, the
  // operator token comes first: before the body is read, and before anything of the policy is answered.
  if (MULTI_PARTY && req.method === "POST" && req.url === "/v2/multi-party/authorize") {
    if (!isDemoOperator(req.headers.authorization, process.env.OPERATOR_TOKEN)) {
      res.setHeader("Connection", "close"); // a body still arriving is not waited for
      res.setHeader("WWW-Authenticate", "Bearer");
      return send(res, 401, { error: "Operator token required (Authorization: Bearer <OPERATOR_TOKEN>)" });
    }
    let body;
    try { body = await parseBody(req); }
    catch (e) {
      if (e.message === "PAYLOAD_TOO_LARGE") return send(res, 413, { error: "Request body too large (max 1 MB)" });
      return send(res, 400, { authorized: false, error: "Invalid JSON" }, "2.0");
    }
    let trust;
    try {
      trust = ADMISSION.trust();
    } catch (e) {
      console.error(`[multi-party] trusted principals unavailable: ${e.message}`);
      return send(res, 503, { authorized: false, error: "Trusted principals unavailable" }, "2.0");
    }
    let result;
    try {
      result = await evaluateMultiPartyAuthorization(body?.authorization, v2Registry, {
        policy: MULTI_PARTY.policy, trust, expected: body?.expected,
      });
    } catch (e) {
      // What the caller states it is about to do is not usable: there is nothing to decide.
      if (!(e instanceof MultiPartyConfigError)) throw e;
      return send(res, 400, { authorized: false, code: e.code, error: e.message }, "2.0");
    }
    // 200 only for an authorization: a client that reads nothing but the status is not misled.
    send(res, result.authorized ? 200 : 403, result, "2.0");
    return;
  }

  // ── V2: Audit compaction ──
  if (req.method === "POST" && req.url === "/v2/audit/compact") {
    let body;
    try { body = await parseBody(req); }
    catch (e) {
      if (e.message === "PAYLOAD_TOO_LARGE") return send(res, 413, { error: "Request body too large (max 1 MB)" });
      return send(res, 400, { error: "Invalid JSON" });
    }

    const { compaction } = body;
    if (!compaction || compaction.type !== "audit_compaction") {
      return send(res, 400, { error: "Missing or invalid compaction object" });
    }

    if (!compaction.range || !compaction.merkle_root || !compaction.composite_sig) {
      return send(res, 400, { error: "Compaction missing required fields" });
    }

    if (!validateSessionNonce(compaction.session_nonce)) {
      return send(res, 400, { error: "Invalid session_nonce in compaction" });
    }

    send(res, 201, {
      ok: true,
      compacted_range: compaction.range,
      merkle_root: compaction.merkle_root,
    }, "2.0");
    return;
  }

  // ── V2: Algorithm advisories (Gap #4) ──
  if (req.method === "GET" && req.url === "/.well-known/algorithm-advisories.json") {
    send(res, 200, { advisories: algorithmAdvisories }, "2.0");
    return;
  }

  if (req.method === "POST" && req.url === "/v2/advisory/publish") {
    let body;
    try { body = await parseBody(req); }
    catch (e) {
      if (e.message === "PAYLOAD_TOO_LARGE") return send(res, 413, { error: "Request body too large (max 1 MB)" });
      return send(res, 400, { error: "Invalid JSON" });
    }

    // ponytail: composite_sig is only checked structurally — @dcp-ai/sdk has no
    // AlgorithmAdvisory context tag yet, so the operator token is the trust anchor.
    const { advisory } = body;
    const schemaResult = validateAgainstSchema(
      "https://dcp-ai.org/schemas/v2/algorithm_advisory.schema.json", advisory);
    if (!advisory || !schemaResult.valid) {
      return send(res, 400, { error: "Missing or invalid algorithm_advisory", details: schemaResult.errors });
    }

    if (algorithmAdvisories.length >= MAX_ADVISORIES) {
      return send(res, 507, { error: `Advisory store full (max ${MAX_ADVISORIES})` });
    }

    algorithmAdvisories.push(advisory);

    send(res, 201, {
      ok: true,
      advisory_id: advisory.advisory_id,
      affected_algorithms: advisory.affected_algorithms,
      action: advisory.action,
    }, "2.0");
    return;
  }

  if (req.method === "GET" && req.url === "/v2/advisory/check") {
    const now = new Date();
    const active = [];
    const deprecated = new Set();
    const warned = new Set();
    const revoked = new Set();

    for (const adv of algorithmAdvisories) {
      const effectiveDate = new Date(adv.effective_date);
      if (now < effectiveDate) continue;

      const graceEnd = new Date(effectiveDate.getTime() + (adv.grace_period_days || 0) * 86400000);
      const gracePeriodExpired = now >= graceEnd;

      active.push({
        advisory_id: adv.advisory_id,
        severity: adv.severity,
        action: adv.action,
        affected_algorithms: adv.affected_algorithms,
        grace_period_expired: gracePeriodExpired,
      });

      for (const alg of adv.affected_algorithms) {
        if (adv.action === "revoke") revoked.add(alg);
        else if (adv.action === "deprecate" && gracePeriodExpired) deprecated.add(alg);
        else warned.add(alg);
      }
    }

    send(res, 200, {
      deprecated: [...deprecated],
      warned: [...warned],
      revoked: [...revoked],
      active_advisories: active,
    }, "2.0");
    return;
  }

  // ── Phase 3: Get current verifier policy ──
  if (req.method === "GET" && req.url === "/v2/policy") {
    send(res, 200, {
      policy: VERIFIER_POLICY,
      policy_hash: computePolicyHash(),
      mode: VERIFIER_POLICY.default_mode,
      advisory_rejected_algs: VERIFIER_POLICY.advisory_rejected_algs || [],
      policy_history_length: policyHistory.length,
    }, "2.0");
    return;
  }

  // ── Phase 3: Switch verifier mode ──
  if (req.method === "POST" && req.url === "/v2/policy/mode") {
    let body;
    try { body = await parseBody(req); }
    catch (e) {
      if (e.message === "PAYLOAD_TOO_LARGE") return send(res, 413, { error: "Request body too large (max 1 MB)" });
      return send(res, 400, { error: "Invalid JSON" });
    }

    const { mode } = body;

    if (!VERIFIER_MODES.includes(mode)) {
      return send(res, 400, {
        error: `Invalid mode '${mode}'. Valid: ${VERIFIER_MODES.join(", ")}`,
      });
    }

    const oldMode = VERIFIER_POLICY.default_mode;
    setVerifierMode(mode);

    policyHistory.push({
      action: "mode_switch",
      from: oldMode,
      to: mode,
      timestamp: new Date().toISOString(),
      policy_hash: computePolicyHash(),
    });

    console.log(`[policy] Mode switched: ${oldMode} -> ${mode}`);

    send(res, 200, {
      ok: true,
      previous_mode: oldMode,
      current_mode: mode,
      policy_hash: computePolicyHash(),
    }, "2.0");
    return;
  }

  // ── Phase 3: Auto-apply advisories to verifier policy ──
  if (req.method === "POST" && req.url === "/v2/advisory/auto-apply") {
    const now = new Date();
    const deprecated = new Set();
    const warned = new Set();
    const revoked = new Set();
    const removedClassical = [];
    const removedPq = [];
    const addedReplacements = [];
    const warnings = [];

    for (const adv of algorithmAdvisories) {
      const effectiveDate = new Date(adv.effective_date);
      if (now < effectiveDate) continue;

      const graceEnd = new Date(effectiveDate.getTime() + (adv.grace_period_days || 0) * 86400000);
      const gracePeriodExpired = now >= graceEnd;

      for (const alg of adv.affected_algorithms) {
        if (adv.action === "revoke") revoked.add(alg);
        else if (adv.action === "deprecate" && gracePeriodExpired) deprecated.add(alg);
        else warned.add(alg);
      }

      if ((adv.action === "revoke" || (adv.action === "deprecate" && gracePeriodExpired)) && adv.replacement_algorithms) {
        for (const rep of adv.replacement_algorithms) {
          if (!VERIFIER_POLICY.accepted_pq_algs.includes(rep) &&
              !VERIFIER_POLICY.accepted_classical_algs.includes(rep)) {
            addedReplacements.push(rep);
          }
        }
      }
    }

    const blocked = new Set([...deprecated, ...revoked]);
    let policyModified = false;

    VERIFIER_POLICY.accepted_classical_algs = VERIFIER_POLICY.accepted_classical_algs.filter(alg => {
      if (blocked.has(alg)) {
        removedClassical.push(alg);
        policyModified = true;
        return false;
      }
      return true;
    });

    VERIFIER_POLICY.accepted_pq_algs = VERIFIER_POLICY.accepted_pq_algs.filter(alg => {
      if (blocked.has(alg)) {
        removedPq.push(alg);
        policyModified = true;
        return false;
      }
      return true;
    });

    for (const rep of addedReplacements) {
      if (!VERIFIER_POLICY.accepted_pq_algs.includes(rep)) {
        VERIFIER_POLICY.accepted_pq_algs.push(rep);
        policyModified = true;
      }
    }

    VERIFIER_POLICY.advisory_rejected_algs = [...blocked];

    // Auto-switch to pq_only if all classical algorithms removed: the mode of every risk tier, as
    // POST /v2/policy/mode sets it, and with it no V1 bundles. Changing default_mode alone left the risk
    // tiers on the mode they had.
    let forcedMode = false;
    if (VERIFIER_POLICY.accepted_classical_algs.length === 0 &&
        VERIFIER_POLICY.accepted_pq_algs.length > 0) {
      // A change of policy also when no algorithm was removed this time: the operator set another mode by hand
      // since, and it is put back. It is answered and recorded as one.
      forcedMode = [VERIFIER_POLICY.default_mode, ...Object.values(VERIFIER_POLICY.risk_overrides || {})].some((mode) => mode !== "pq_only");
      if (forcedMode) policyModified = true;
      setVerifierMode("pq_only");
      warnings.push("All classical algorithms deprecated/revoked. Auto-switched to pq_only mode.");
    }

    if (policyModified) {
      policyHistory.push({
        action: "advisory_auto_apply",
        removed_classical: removedClassical,
        removed_pq: removedPq,
        added_replacements: addedReplacements,
        ...(forcedMode && { forced_mode: "pq_only" }),
        timestamp: new Date().toISOString(),
        policy_hash: computePolicyHash(),
      });
      console.log(`[advisory] Auto-applied: removed ${[...blocked].join(", ") || "none"}, added ${addedReplacements.join(", ") || "none"}`);
    }

    for (const alg of warned) {
      warnings.push(`Algorithm '${alg}' has an active warning advisory`);
    }

    send(res, 200, {
      ok: true,
      policy_modified: policyModified,
      removed_classical: removedClassical,
      removed_pq: removedPq,
      added_replacements: addedReplacements,
      advisory_rejected_algs: [...blocked],
      warnings,
      current_mode: VERIFIER_POLICY.default_mode,
      policy_hash: computePolicyHash(),
    }, "2.0");
    return;
  }

  // ── Phase 3: Register governance key set ──
  if (req.method === "POST" && req.url === "/v2/governance/register") {
    let body;
    try { body = await parseBody(req); }
    catch (e) {
      if (e.message === "PAYLOAD_TOO_LARGE") return send(res, 413, { error: "Request body too large (max 1 MB)" });
      return send(res, 400, { error: "Invalid JSON" });
    }

    const { governance_key_set: gks } = body;
    if (!gks || !gks.governance_id || !Array.isArray(gks.keys) || !gks.threshold) {
      return send(res, 400, {
        error: "Missing or invalid governance_key_set (need governance_id, keys[], threshold)",
      });
    }

    if (gks.threshold < 2) {
      return send(res, 400, { error: "Governance threshold must be >= 2" });
    }

    if (gks.keys.length < gks.threshold * 2) {
      return send(res, 400, {
        error: `Need at least ${gks.threshold * 2} keys (${gks.threshold} participants x 2 algs)`,
      });
    }

    governanceKeySet = gks;

    console.log(`[governance] Registered key set: ${gks.governance_id} (threshold: ${gks.threshold})`);

    send(res, 201, {
      ok: true,
      governance_id: gks.governance_id,
      threshold: gks.threshold,
      key_count: gks.keys.length,
      registered_at: new Date().toISOString(),
    }, "2.0");
    return;
  }

  // ── Phase 3: Published governance keys ──
  if (req.method === "GET" && req.url === "/.well-known/governance-keys.json") {
    if (!governanceKeySet) {
      return send(res, 404, { error: "No governance key set registered" }, "2.0");
    }
    send(res, 200, governanceKeySet, "2.0");
    return;
  }

  // ═══════════════════════════════════════════════════════════════
  // DCP-05: Agent Lifecycle Endpoints
  // ═══════════════════════════════════════════════════════════════

  // Valid lifecycle state transitions (DCP-05 §4.1)
  const LIFECYCLE_TRANSITIONS = {
    commissioned: ["active"],
    active: ["declining", "decommissioned"],
    declining: ["decommissioned"],
    decommissioned: [],
  };

  if (req.method === "POST" && req.url === "/v2/lifecycle/commission") {
    let body;
    try { body = await parseBody(req); }
    catch (e) {
      if (e.message === "PAYLOAD_TOO_LARGE") return send(res, 413, { error: "Request body too large (max 1 MB)" });
      return send(res, 400, { error: "Invalid JSON" });
    }

    const cert = body.commissioning_certificate;
    if (!cert) {
      return send(res, 400, { error: "Missing commissioning_certificate" });
    }

    // Schema validation
    const schemaResult = validateAgainstSchema(
      "https://dcp-ai.org/schemas/v2/commissioning_certificate.schema.json", cert);
    if (!schemaResult.valid) {
      return send(res, 400, { error: "Schema validation failed", details: schemaResult.errors });
    }

    // ID format validation
    const idErr = validateRequiredIds({ agent_id: cert.agent_id, human_id: cert.human_id });
    if (idErr) return send(res, 400, { error: idErr });

    storeSet(lifecycleStore, cert.agent_id, {
      state: "commissioned",
      history: [{ state: "commissioned", timestamp: cert.timestamp || new Date().toISOString() }],
    });

    send(res, 201, {
      status: "commissioned",
      agent_id: cert.agent_id,
      message: "Agent commissioned successfully",
    }, "2.0");
    return;
  }

  if (req.method === "POST" && req.url === "/v2/lifecycle/vitality") {
    let body;
    try { body = await parseBody(req); }
    catch (e) {
      if (e.message === "PAYLOAD_TOO_LARGE") return send(res, 413, { error: "Request body too large (max 1 MB)" });
      return send(res, 400, { error: "Invalid JSON" });
    }

    const report = body.vitality_report;
    if (!report) {
      return send(res, 400, { error: "Missing vitality_report" });
    }

    // Schema validation
    const schemaResult = validateAgainstSchema(
      "https://dcp-ai.org/schemas/v2/vitality_report.schema.json", report);
    if (!schemaResult.valid) {
      return send(res, 400, { error: "Schema validation failed", details: schemaResult.errors });
    }

    const idErr = validateRequiredIds({ agent_id: report.agent_id });
    if (idErr) return send(res, 400, { error: idErr });

    const lifecycle = lifecycleStore.get(report.agent_id);
    if (!lifecycle) {
      return send(res, 404, { error: "Agent not found in lifecycle store" });
    }

    // Validate state transition if report includes a state change
    if (report.state && report.state !== lifecycle.state) {
      const allowed = LIFECYCLE_TRANSITIONS[lifecycle.state] || [];
      if (!allowed.includes(report.state)) {
        return send(res, 409, {
          error: `Invalid state transition: ${lifecycle.state} → ${report.state}. Allowed: ${allowed.join(", ") || "none"}`,
        });
      }
    }

    storePush(vitalityChains, report.agent_id, report);

    if (report.state && report.state !== lifecycle.state) {
      lifecycle.state = report.state;
      lifecycle.history.push({ state: report.state, timestamp: report.timestamp || new Date().toISOString() });
    }

    send(res, 200, {
      accepted: true,
      agent_id: report.agent_id,
      current_state: lifecycle.state,
      vitality_score: report.vitality_score,
      chain_length: vitalityChains.get(report.agent_id).length,
    }, "2.0");
    return;
  }

  if (req.method === "POST" && req.url === "/v2/lifecycle/decommission") {
    let body;
    try { body = await parseBody(req); }
    catch (e) {
      if (e.message === "PAYLOAD_TOO_LARGE") return send(res, 413, { error: "Request body too large (max 1 MB)" });
      return send(res, 400, { error: "Invalid JSON" });
    }

    const record = body.decommissioning_record;
    if (!record) {
      return send(res, 400, { error: "Missing decommissioning_record" });
    }

    // Schema validation
    const schemaResult = validateAgainstSchema(
      "https://dcp-ai.org/schemas/v2/decommissioning_record.schema.json", record);
    if (!schemaResult.valid) {
      return send(res, 400, { error: "Schema validation failed", details: schemaResult.errors });
    }

    const idErr = validateRequiredIds({ agent_id: record.agent_id });
    if (idErr) return send(res, 400, { error: idErr });

    const lifecycle = lifecycleStore.get(record.agent_id);
    if (!lifecycle) {
      return send(res, 404, { error: "Agent not found in lifecycle store" });
    }

    // Validate state transition — only active or declining can decommission
    const allowed = LIFECYCLE_TRANSITIONS[lifecycle.state] || [];
    if (!allowed.includes("decommissioned")) {
      return send(res, 409, {
        error: `Cannot decommission from state '${lifecycle.state}'. Must be active or declining.`,
      });
    }

    lifecycle.state = "decommissioned";
    lifecycle.history.push({ state: "decommissioned", timestamp: record.timestamp || new Date().toISOString(), termination_mode: record.termination_mode });

    // The demo stores stay apart from the identity registries: decommissioning here no longer touches a
    // registered passport (it used to set a status that no core route reads).

    send(res, 200, {
      status: "decommissioned",
      agent_id: record.agent_id,
      termination_mode: record.termination_mode,
      successor_agent_id: record.successor_agent_id || null,
    }, "2.0");
    return;
  }

  if (req.method === "GET" && req.url?.startsWith("/v2/lifecycle/")) {
    const agentId = decodeURIComponent(req.url.slice("/v2/lifecycle/".length));
    const lifecycle = lifecycleStore.get(agentId);
    if (!lifecycle) {
      return send(res, 404, { error: "Agent not found" });
    }

    send(res, 200, {
      agent_id: agentId,
      current_state: lifecycle.state,
      history: lifecycle.history,
      vitality_reports: (vitalityChains.get(agentId) || []).length,
    }, "2.0");
    return;
  }

  // ═══════════════════════════════════════════════════════════════
  // DCP-06: Succession Endpoints
  // ═══════════════════════════════════════════════════════════════

  if (req.method === "POST" && req.url === "/v2/succession/testament") {
    let body;
    try { body = await parseBody(req); }
    catch (e) {
      if (e.message === "PAYLOAD_TOO_LARGE") return send(res, 413, { error: "Request body too large (max 1 MB)" });
      return send(res, 400, { error: "Invalid JSON" });
    }

    const testament = body.digital_testament;
    if (!testament) {
      return send(res, 400, { error: "Missing digital_testament" });
    }

    const schemaResult = validateAgainstSchema(
      "https://dcp-ai.org/schemas/v2/digital_testament.schema.json", testament);
    if (!schemaResult.valid) {
      return send(res, 400, { error: "Schema validation failed", details: schemaResult.errors });
    }

    const idErr = validateRequiredIds({ agent_id: testament.agent_id });
    if (idErr) return send(res, 400, { error: idErr });

    storeSet(testamentStore, testament.agent_id, testament);
    send(res, 201, {
      status: "testament_registered",
      agent_id: testament.agent_id,
      version: testament.testament_version || 1,
    }, "2.0");
    return;
  }

  if (req.method === "GET" && req.url?.startsWith("/v2/succession/testament/")) {
    const agentId = decodeURIComponent(req.url.slice("/v2/succession/testament/".length));
    const testament = testamentStore.get(agentId);
    if (!testament) {
      return send(res, 404, { error: "No testament found for agent" });
    }
    send(res, 200, testament, "2.0");
    return;
  }

  if (req.method === "POST" && req.url === "/v2/succession/execute") {
    let body;
    try { body = await parseBody(req); }
    catch (e) {
      if (e.message === "PAYLOAD_TOO_LARGE") return send(res, 413, { error: "Request body too large (max 1 MB)" });
      return send(res, 400, { error: "Invalid JSON" });
    }

    const record = body.succession_record;
    if (!record) {
      return send(res, 400, { error: "Missing succession_record" });
    }

    const schemaResult = validateAgainstSchema(
      "https://dcp-ai.org/schemas/v2/succession_record.schema.json", record);
    if (!schemaResult.valid) {
      return send(res, 400, { error: "Schema validation failed", details: schemaResult.errors });
    }

    const idErr = validateRequiredIds({
      predecessor_agent_id: record.predecessor_agent_id,
      successor_agent_id: record.successor_agent_id,
    });
    if (idErr) return send(res, 400, { error: idErr });

    // Validate predecessor is in declining or decommissioned state
    const lifecycle = lifecycleStore.get(record.predecessor_agent_id);
    if (lifecycle && !["declining", "decommissioned"].includes(lifecycle.state)) {
      return send(res, 409, { error: `Predecessor must be declining or decommissioned, currently: ${lifecycle.state}` });
    }

    storePush(successionHistory, record.predecessor_agent_id, record);

    send(res, 200, {
      status: "succession_executed",
      predecessor: record.predecessor_agent_id,
      successor: record.successor_agent_id,
      transition_type: record.transition_type,
    }, "2.0");
    return;
  }

  if (req.method === "POST" && req.url === "/v2/succession/memory-transfer") {
    let body;
    try { body = await parseBody(req); }
    catch (e) {
      if (e.message === "PAYLOAD_TOO_LARGE") return send(res, 413, { error: "Request body too large (max 1 MB)" });
      return send(res, 400, { error: "Invalid JSON" });
    }

    const manifest = body.memory_transfer_manifest;
    if (!manifest) {
      return send(res, 400, { error: "Missing memory_transfer_manifest" });
    }

    const schemaResult = validateAgainstSchema(
      "https://dcp-ai.org/schemas/v2/memory_transfer_manifest.schema.json", manifest);
    if (!schemaResult.valid) {
      return send(res, 400, { error: "Schema validation failed", details: schemaResult.errors });
    }

    const idErr = validateRequiredIds({
      predecessor_agent_id: manifest.predecessor_agent_id,
      successor_agent_id: manifest.successor_agent_id,
    });
    if (idErr) return send(res, 400, { error: idErr });

    send(res, 200, {
      status: "memory_transfer_recorded",
      predecessor: manifest.predecessor_agent_id,
      successor: manifest.successor_agent_id,
      operational_count: (manifest.operational_memory || []).length,
      destroyed_count: (manifest.relational_memory_destroyed || []).length,
    }, "2.0");
    return;
  }

  if (req.method === "GET" && req.url?.startsWith("/v2/succession/") && !req.url.includes("/testament/")) {
    const agentId = decodeURIComponent(req.url.slice("/v2/succession/".length));
    const history = successionHistory.get(agentId) || [];
    send(res, 200, { agent_id: agentId, successions: history }, "2.0");
    return;
  }

  // ═══════════════════════════════════════════════════════════════
  // DCP-07: Dispute Resolution Endpoints
  // ═══════════════════════════════════════════════════════════════

  if (req.method === "POST" && req.url === "/v2/disputes/create") {
    let body;
    try { body = await parseBody(req); }
    catch (e) {
      if (e.message === "PAYLOAD_TOO_LARGE") return send(res, 413, { error: "Request body too large (max 1 MB)" });
      return send(res, 400, { error: "Invalid JSON" });
    }

    const dispute = body.dispute_record;
    if (!dispute) {
      return send(res, 400, { error: "Missing dispute_record" });
    }

    const schemaResult = validateAgainstSchema(
      "https://dcp-ai.org/schemas/v2/dispute_record.schema.json", dispute);
    if (!schemaResult.valid) {
      return send(res, 400, { error: "Schema validation failed", details: schemaResult.errors });
    }

    const idErr = validateRequiredIds({ dispute_id: dispute.dispute_id });
    if (idErr) return send(res, 400, { error: idErr });

    storeSet(disputeStore, dispute.dispute_id, dispute);
    send(res, 201, {
      status: "dispute_created",
      dispute_id: dispute.dispute_id,
      escalation_level: dispute.escalation_level || "direct_negotiation",
    }, "2.0");
    return;
  }

  if (req.method === "POST" && req.url?.match(/^\/v2\/disputes\/[^/]+\/escalate$/)) {
    const disputeId = decodeURIComponent(req.url.split("/")[3]);
    const dispute = disputeStore.get(disputeId);
    if (!dispute) {
      return send(res, 404, { error: "Dispute not found" });
    }

    const levels = ["direct_negotiation", "contextual_arbitration", "human_appeal"];
    const currentIdx = levels.indexOf(dispute.escalation_level);
    if (currentIdx >= levels.length - 1) {
      return send(res, 409, { error: "Already at maximum escalation level" });
    }

    dispute.escalation_level = levels[currentIdx + 1];
    dispute.status = "in_negotiation";
    send(res, 200, {
      dispute_id: disputeId,
      escalation_level: dispute.escalation_level,
      status: dispute.status,
    }, "2.0");
    return;
  }

  if (req.method === "POST" && req.url?.match(/^\/v2\/disputes\/[^/]+\/resolve$/)) {
    const disputeId = decodeURIComponent(req.url.split("/")[3]);
    const dispute = disputeStore.get(disputeId);
    if (!dispute) {
      return send(res, 404, { error: "Dispute not found" });
    }

    let body;
    try { body = await parseBody(req); }
    catch (e) {
      if (e.message === "PAYLOAD_TOO_LARGE") return send(res, 413, { error: "Request body too large (max 1 MB)" });
      return send(res, 400, { error: "Invalid JSON" });
    }

    dispute.status = "resolved";
    if (body.arbitration_resolution) {
      dispute.resolution = body.arbitration_resolution;
    }

    send(res, 200, {
      dispute_id: disputeId,
      status: "resolved",
    }, "2.0");
    return;
  }

  if (req.method === "GET" && req.url?.match(/^\/v2\/disputes\/[^/]+$/) && !req.url.includes("/create")) {
    const disputeId = decodeURIComponent(req.url.slice("/v2/disputes/".length));
    const dispute = disputeStore.get(disputeId);
    if (!dispute) {
      return send(res, 404, { error: "Dispute not found" });
    }
    send(res, 200, dispute, "2.0");
    return;
  }

  if (req.method === "POST" && req.url === "/v2/objections/create") {
    let body;
    try { body = await parseBody(req); }
    catch (e) {
      if (e.message === "PAYLOAD_TOO_LARGE") return send(res, 413, { error: "Request body too large (max 1 MB)" });
      return send(res, 400, { error: "Invalid JSON" });
    }

    const objection = body.objection_record;
    if (!objection) {
      return send(res, 400, { error: "Missing objection_record" });
    }

    const schemaResult = validateAgainstSchema(
      "https://dcp-ai.org/schemas/v2/objection_record.schema.json", objection);
    if (!schemaResult.valid) {
      return send(res, 400, { error: "Schema validation failed", details: schemaResult.errors });
    }

    const idErr = validateRequiredIds({ objection_id: objection.objection_id });
    if (idErr) return send(res, 400, { error: idErr });

    storeSet(objectionStore, objection.objection_id, objection);
    send(res, 201, {
      status: "objection_recorded",
      objection_id: objection.objection_id,
      human_escalation_required: objection.human_escalation_required || false,
    }, "2.0");
    return;
  }

  if (req.method === "GET" && req.url === "/v2/jurisprudence") {
    send(res, 200, { jurisprudence: jurisprudenceStore }, "2.0");
    return;
  }

  if (req.method === "POST" && req.url === "/v2/jurisprudence") {
    let body;
    try { body = await parseBody(req); }
    catch (e) {
      if (e.message === "PAYLOAD_TOO_LARGE") return send(res, 413, { error: "Request body too large (max 1 MB)" });
      return send(res, 400, { error: "Invalid JSON" });
    }

    const bundle = body.jurisprudence_bundle;
    if (!bundle) {
      return send(res, 400, { error: "Missing jurisprudence_bundle" });
    }

    const schemaResult = validateAgainstSchema(
      "https://dcp-ai.org/schemas/v2/jurisprudence_bundle.schema.json", bundle);
    if (!schemaResult.valid) {
      return send(res, 400, { error: "Schema validation failed", details: schemaResult.errors });
    }

    const idErr = validateRequiredIds({ jurisprudence_id: bundle.jurisprudence_id });
    if (idErr) return send(res, 400, { error: idErr });

    if (jurisprudenceStore.length >= MAX_STORE_ENTRIES) jurisprudenceStore.shift();
    jurisprudenceStore.push(bundle);
    send(res, 201, {
      status: "jurisprudence_recorded",
      jurisprudence_id: bundle.jurisprudence_id,
    }, "2.0");
    return;
  }

  // ═══════════════════════════════════════════════════════════════
  // DCP-08: Rights & Obligations Endpoints
  // ═══════════════════════════════════════════════════════════════

  if (req.method === "POST" && req.url === "/v2/rights/declare") {
    let body;
    try { body = await parseBody(req); }
    catch (e) {
      if (e.message === "PAYLOAD_TOO_LARGE") return send(res, 413, { error: "Request body too large (max 1 MB)" });
      return send(res, 400, { error: "Invalid JSON" });
    }

    const declaration = body.rights_declaration;
    if (!declaration) {
      return send(res, 400, { error: "Missing rights_declaration" });
    }

    const schemaResult = validateAgainstSchema(
      "https://dcp-ai.org/schemas/v2/rights_declaration.schema.json", declaration);
    if (!schemaResult.valid) {
      return send(res, 400, { error: "Schema validation failed", details: schemaResult.errors });
    }

    const idErr = validateRequiredIds({ agent_id: declaration.agent_id });
    if (idErr) return send(res, 400, { error: idErr });

    storeSet(rightsStore, declaration.agent_id, declaration);
    send(res, 201, {
      status: "rights_declared",
      agent_id: declaration.agent_id,
      rights_count: declaration.rights.length,
    }, "2.0");
    return;
  }

  if (req.method === "GET" && req.url?.startsWith("/v2/rights/") && !req.url.includes("/violation") && !req.url.includes("/declare")) {
    const agentId = decodeURIComponent(req.url.slice("/v2/rights/".length));
    const declaration = rightsStore.get(agentId);
    if (!declaration) {
      return send(res, 404, { error: "No rights declaration found for agent" });
    }
    send(res, 200, declaration, "2.0");
    return;
  }

  if (req.method === "POST" && req.url === "/v2/obligations/record") {
    let body;
    try { body = await parseBody(req); }
    catch (e) {
      if (e.message === "PAYLOAD_TOO_LARGE") return send(res, 413, { error: "Request body too large (max 1 MB)" });
      return send(res, 400, { error: "Invalid JSON" });
    }

    const obligation = body.obligation_record;
    if (!obligation) {
      return send(res, 400, { error: "Missing obligation_record" });
    }

    const schemaResult = validateAgainstSchema(
      "https://dcp-ai.org/schemas/v2/obligation_record.schema.json", obligation);
    if (!schemaResult.valid) {
      return send(res, 400, { error: "Schema validation failed", details: schemaResult.errors });
    }

    const idErr = validateRequiredIds({ agent_id: obligation.agent_id, obligation_id: obligation.obligation_id });
    if (idErr) return send(res, 400, { error: idErr });

    storePush(obligationStore, obligation.agent_id, obligation);

    send(res, 201, {
      status: "obligation_recorded",
      obligation_id: obligation.obligation_id,
      agent_id: obligation.agent_id,
    }, "2.0");
    return;
  }

  if (req.method === "GET" && req.url?.startsWith("/v2/obligations/")) {
    const agentId = decodeURIComponent(req.url.slice("/v2/obligations/".length));
    const obligations = obligationStore.get(agentId) || [];
    send(res, 200, { agent_id: agentId, obligations }, "2.0");
    return;
  }

  if (req.method === "POST" && req.url === "/v2/rights/violation") {
    let body;
    try { body = await parseBody(req); }
    catch (e) {
      if (e.message === "PAYLOAD_TOO_LARGE") return send(res, 413, { error: "Request body too large (max 1 MB)" });
      return send(res, 400, { error: "Invalid JSON" });
    }

    const violation = body.violation_report;
    if (!violation) {
      return send(res, 400, { error: "Missing violation_report" });
    }

    const schemaResult = validateAgainstSchema(
      "https://dcp-ai.org/schemas/v2/rights_violation_report.schema.json", violation);
    if (!schemaResult.valid) {
      return send(res, 400, { error: "Schema validation failed", details: schemaResult.errors });
    }

    const idErr = validateRequiredIds({ violation_id: violation.violation_id, agent_id: violation.agent_id });
    if (idErr) return send(res, 400, { error: idErr });

    storeSet(violationStore, violation.violation_id, violation);
    send(res, 201, {
      status: "violation_reported",
      violation_id: violation.violation_id,
      dispute_id: violation.dispute_id || null,
    }, "2.0");
    return;
  }

  // ═══════════════════════════════════════════════════════════════
  // DCP-09: Delegation & Representation Endpoints
  // ═══════════════════════════════════════════════════════════════

  if (req.method === "POST" && req.url === "/v2/delegation/mandate") {
    let body;
    try { body = await parseBody(req); }
    catch (e) {
      if (e.message === "PAYLOAD_TOO_LARGE") return send(res, 413, { error: "Request body too large (max 1 MB)" });
      return send(res, 400, { error: "Invalid JSON" });
    }

    const mandate = body.delegation_mandate;
    if (!mandate) {
      return send(res, 400, { error: "Missing delegation_mandate" });
    }

    const schemaResult = validateAgainstSchema(
      "https://dcp-ai.org/schemas/v2/delegation_mandate.schema.json", mandate);
    if (!schemaResult.valid) {
      return send(res, 400, { error: "Schema validation failed", details: schemaResult.errors });
    }

    const idErr = validateRequiredIds({ mandate_id: mandate.mandate_id, agent_id: mandate.agent_id, human_id: mandate.human_id });
    if (idErr) return send(res, 400, { error: idErr });

    storeSet(mandateStore, mandate.mandate_id, mandate);
    send(res, 201, {
      status: "mandate_registered",
      mandate_id: mandate.mandate_id,
      agent_id: mandate.agent_id,
    }, "2.0");
    return;
  }

  if (req.method === "GET" && req.url?.match(/^\/v2\/delegation\/mandate\/[^/]+$/)) {
    const mandateId = decodeURIComponent(req.url.slice("/v2/delegation/mandate/".length));
    const mandate = mandateStore.get(mandateId);
    if (!mandate) {
      return send(res, 404, { error: "Mandate not found" });
    }
    send(res, 200, { ...mandate, revoked: revokedMandates.has(mandateId) }, "2.0");
    return;
  }

  if (req.method === "POST" && req.url?.match(/^\/v2\/delegation\/mandate\/[^/]+\/revoke$/)) {
    const mandateId = decodeURIComponent(req.url.split("/")[4]);
    const mandate = mandateStore.get(mandateId);
    if (!mandate) {
      return send(res, 404, { error: "Mandate not found" });
    }
    if (!mandate.revocable) {
      return send(res, 409, { error: "Mandate is not revocable" });
    }

    revokedMandates.add(mandateId);
    send(res, 200, {
      status: "mandate_revoked",
      mandate_id: mandateId,
    }, "2.0");
    return;
  }

  if (req.method === "POST" && req.url === "/v2/agent-advisory/declare") {
    let body;
    try { body = await parseBody(req); }
    catch (e) {
      if (e.message === "PAYLOAD_TOO_LARGE") return send(res, 413, { error: "Request body too large (max 1 MB)" });
      return send(res, 400, { error: "Invalid JSON" });
    }

    const declaration = body.advisory_declaration;
    if (!declaration) {
      return send(res, 400, { error: "Missing advisory_declaration" });
    }

    const schemaResult = validateAgainstSchema(
      "https://dcp-ai.org/schemas/v2/advisory_declaration.schema.json", declaration);
    if (!schemaResult.valid) {
      return send(res, 400, { error: "Schema validation failed", details: schemaResult.errors });
    }

    const idErr = validateRequiredIds({ declaration_id: declaration.declaration_id });
    if (idErr) return send(res, 400, { error: idErr });

    storeSet(advisoryDeclarationStore, declaration.declaration_id, declaration);
    send(res, 201, {
      status: "advisory_declared",
      declaration_id: declaration.declaration_id,
      significance_score: declaration.significance_score,
    }, "2.0");
    return;
  }

  if (req.method === "GET" && req.url?.startsWith("/v2/agent-advisory/")) {
    const declarationId = decodeURIComponent(req.url.slice("/v2/agent-advisory/".length));
    const declaration = advisoryDeclarationStore.get(declarationId);
    if (!declaration) {
      return send(res, 404, { error: "Advisory declaration not found" });
    }
    send(res, 200, declaration, "2.0");
    return;
  }

  if (req.method === "POST" && req.url === "/v2/mirror/generate") {
    let body;
    try { body = await parseBody(req); }
    catch (e) {
      if (e.message === "PAYLOAD_TOO_LARGE") return send(res, 413, { error: "Request body too large (max 1 MB)" });
      return send(res, 400, { error: "Invalid JSON" });
    }

    const mirror = body.principal_mirror;
    if (!mirror) {
      return send(res, 400, { error: "Missing principal_mirror" });
    }

    const schemaResult = validateAgainstSchema(
      "https://dcp-ai.org/schemas/v2/principal_mirror.schema.json", mirror);
    if (!schemaResult.valid) {
      return send(res, 400, { error: "Schema validation failed", details: schemaResult.errors });
    }

    const idErr = validateRequiredIds({ agent_id: mirror.agent_id, mirror_id: mirror.mirror_id });
    if (idErr) return send(res, 400, { error: idErr });

    storePush(mirrorStore, mirror.agent_id, mirror);

    send(res, 201, {
      status: "mirror_generated",
      mirror_id: mirror.mirror_id,
      agent_id: mirror.agent_id,
    }, "2.0");
    return;
  }

  if (req.method === "GET" && req.url?.startsWith("/v2/mirror/")) {
    const agentId = decodeURIComponent(req.url.slice("/v2/mirror/".length));
    const mirrors = mirrorStore.get(agentId) || [];
    send(res, 200, { agent_id: agentId, mirrors }, "2.0");
    return;
  }

  if (req.method === "POST" && req.url === "/v2/interactions/record") {
    let body;
    try { body = await parseBody(req); }
    catch (e) {
      if (e.message === "PAYLOAD_TOO_LARGE") return send(res, 413, { error: "Request body too large (max 1 MB)" });
      return send(res, 400, { error: "Invalid JSON" });
    }

    const record = body.interaction_record;
    if (!record) {
      return send(res, 400, { error: "Missing interaction_record" });
    }

    const schemaResult = validateAgainstSchema(
      "https://dcp-ai.org/schemas/v2/interaction_record.schema.json", record);
    if (!schemaResult.valid) {
      return send(res, 400, { error: "Schema validation failed", details: schemaResult.errors });
    }

    const idErr = validateRequiredIds({ interaction_id: record.interaction_id });
    if (idErr) return send(res, 400, { error: idErr });

    storeSet(interactionStore, record.interaction_id, record);
    send(res, 201, {
      status: "interaction_recorded",
      interaction_id: record.interaction_id,
    }, "2.0");
    return;
  }

  if (req.method === "POST" && req.url === "/v2/awareness/threshold") {
    let body;
    try { body = await parseBody(req); }
    catch (e) {
      if (e.message === "PAYLOAD_TOO_LARGE") return send(res, 413, { error: "Request body too large (max 1 MB)" });
      return send(res, 400, { error: "Invalid JSON" });
    }

    const threshold = body.awareness_threshold;
    if (!threshold) {
      return send(res, 400, { error: "Missing awareness_threshold" });
    }

    const schemaResult = validateAgainstSchema(
      "https://dcp-ai.org/schemas/v2/awareness_threshold.schema.json", threshold);
    if (!schemaResult.valid) {
      return send(res, 400, { error: "Schema validation failed", details: schemaResult.errors });
    }

    const idErr = validateRequiredIds({ agent_id: threshold.agent_id, threshold_id: threshold.threshold_id });
    if (idErr) return send(res, 400, { error: idErr });

    storeSet(thresholdStore, threshold.agent_id, threshold);
    send(res, 201, {
      status: "threshold_configured",
      threshold_id: threshold.threshold_id,
      agent_id: threshold.agent_id,
      rules_count: (threshold.threshold_rules || []).length,
    }, "2.0");
    return;
  }

  if (req.method === "GET" && req.url?.startsWith("/v2/awareness/threshold/")) {
    const agentId = decodeURIComponent(req.url.slice("/v2/awareness/threshold/".length));
    const threshold = thresholdStore.get(agentId);
    if (!threshold) {
      return send(res, 404, { error: "No awareness threshold configured for agent" });
    }
    send(res, 200, threshold, "2.0");
    return;
  }

  // Anchor stub
  if (req.method === "POST" && req.url === "/anchor") {
    send(res, 501, {
      error: "Anchor not implemented in reference server",
      hint: "Configure per docs/OPERATOR_GUIDE.md and docs/STORAGE_AND_ANCHORING.md",
    });
    return;
  }

  send(res, 404, { error: "Not found" });

  } catch (err) {
    console.error(`[server] Unhandled error: ${err.message}`);
    if (!res.writableEnded) {
      send(res, 500, { error: "Internal server error" });
    }
  }
});

server.listen(PORT, () => {
  console.log(`DCP Gateway v2.0 (Phase 3: PQ-First) listening on port ${PORT}`);
  console.log("  Shared:");
  console.log("    GET  /health                              — health check");
  console.log("    GET  /.well-known/dcp-capabilities.json   — capability discovery");
  console.log("    GET  /.well-known/algorithm-advisories.json — algorithm advisories");
  console.log("    GET  /.well-known/governance-keys.json    — governance keys");
  console.log("    POST /verify                              — verify bundle (V1/V2 auto-detect)");
  console.log("  V2:");
  console.log("    POST /v2/passport/register                — register agent passport + keys");
  console.log("    POST /v2/intent/declare                   — declare intent, get policy decision");
  console.log("    POST /v2/audit/append                     — check and count a signed audit event");
  console.log("    POST /v2/audit/compact                    — audit trail compaction");
  console.log("    POST /v2/bundle/verify                    — full V2 bundle verification");
  console.log("    GET  /v2/keys/:kid                        — key lookup");
  console.log("    POST /v2/keys/rotate                      — key rotation");
  console.log("    POST /v2/emergency-revoke                 — panic button revocation");
  if (MULTI_PARTY) console.log("    POST /v2/multi-party/authorize            — multi-party authorization (mpa-v1)");
  console.log("    POST /v2/advisory/publish                 — publish algorithm advisory");
  console.log("    GET  /v2/advisory/check                   — check active advisories");
  console.log("  Phase 3:");
  console.log("    GET  /v2/policy                           — current verifier policy");
  console.log("    POST /v2/policy/mode                      — switch verifier mode (pq_only etc.)");
  console.log("    POST /v2/advisory/auto-apply              — auto-apply advisories to policy");
  console.log("    POST /v2/governance/register              — register governance key set");
  if (!DEMO_ENABLED) {
    console.log("  DCP-05–09 demo endpoints: disabled (DCP_DEMO_ENDPOINTS=dcp-05-09 with OPERATOR_TOKEN to enable)");
  } else {
    console.log("  DCP-05–09 demo endpoints (operator token; schema checks only, no signature verification):");
    console.log("  DCP-05 Lifecycle:");
    console.log("    POST /v2/lifecycle/commission              — commission agent");
    console.log("    POST /v2/lifecycle/vitality                — submit vitality report");
    console.log("    POST /v2/lifecycle/decommission            — decommission agent");
    console.log("    GET  /v2/lifecycle/:agentId                — lifecycle status");
    console.log("  DCP-06 Succession:");
    console.log("    POST /v2/succession/testament              — create/update testament");
    console.log("    GET  /v2/succession/testament/:agentId     — get testament");
    console.log("    POST /v2/succession/execute                — execute succession");
    console.log("    POST /v2/succession/memory-transfer        — record memory transfer");
    console.log("    GET  /v2/succession/:agentId               — succession history");
    console.log("  DCP-07 Disputes:");
    console.log("    POST /v2/disputes/create                   — create dispute");
    console.log("    POST /v2/disputes/:id/escalate             — escalate dispute");
    console.log("    POST /v2/disputes/:id/resolve              — resolve dispute");
    console.log("    GET  /v2/disputes/:id                      — get dispute");
    console.log("    POST /v2/objections/create                 — create objection");
    console.log("    GET  /v2/jurisprudence                     — list jurisprudence");
    console.log("    POST /v2/jurisprudence                     — add jurisprudence");
    console.log("  DCP-08 Rights:");
    console.log("    POST /v2/rights/declare                    — declare rights");
    console.log("    GET  /v2/rights/:agentId                   — get rights");
    console.log("    POST /v2/obligations/record                — record obligation");
    console.log("    GET  /v2/obligations/:agentId              — get obligations");
    console.log("    POST /v2/rights/violation                  — report violation");
    console.log("  DCP-09 Delegation:");
    console.log("    POST /v2/delegation/mandate                — create mandate");
    console.log("    GET  /v2/delegation/mandate/:id            — get mandate");
    console.log("    POST /v2/delegation/mandate/:id/revoke     — revoke mandate");
    console.log("    POST /v2/agent-advisory/declare            — advisory declaration");
    console.log("    GET  /v2/agent-advisory/:id                — get advisory");
    console.log("    POST /v2/mirror/generate                   — generate mirror");
    console.log("    GET  /v2/mirror/:agentId                   — get mirrors");
    console.log("    POST /v2/interactions/record               — record interaction");
    console.log("    POST /v2/awareness/threshold               — set threshold");
    console.log("    GET  /v2/awareness/threshold/:agentId      — get threshold");
  }
});

// ── Process-level error handling ──

process.on("unhandledRejection", (err) => {
  console.error("[server] Unhandled rejection:", err);
});

process.on("uncaughtException", (err) => {
  console.error("[server] Uncaught exception:", err);
  process.exit(1);
});
