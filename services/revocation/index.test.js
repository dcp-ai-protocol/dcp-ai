import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DCP_CONTEXTS } from "@dcp-ai/sdk";
import crypto from "node:crypto";
import { later, newAgent, post as postTo, sha256Hex, sign, signPassport, startService } from "../../tests/helpers.js";
import { signObject } from "../../tools/crypto.js";

let base;
let proc;

const SERVICE = fileURLToPath(new URL("./index.js", import.meta.url));
const OPERATOR_TOKEN = "test-operator-token";
const asOperator = { authorization: `Bearer ${OPERATOR_TOKEN}` };

before(async () => {
  ({ base, proc } = await startService(SERVICE, { REGISTRATIONS_PER_HOUR: "1000", OPERATOR_TOKEN }));
});

after(() => proc.kill());

const post = (path, body, headers) => postTo(base, path, body, headers);
const get = (path) => fetch(base + path);
// First registrations go through the operator; re-registrations do not.
const register = (agent) => post("/v2/register", { signed_passport: agent.signedPassport }, asOperator);
const registerSigned = (signed_passport) => post("/v2/register", { signed_passport }, asOperator);
const checkKid = async (kid) => (await get(`/v2/check/kid/${kid}`)).json();

test("emergency revocation covers the agent's registered kids, and only those", async () => {
  const alpha = await newAgent("agent:alpha-001");
  const bravo = await newAgent("agent:bravo-001");
  for (const agent of [alpha, bravo]) assert.equal((await register(agent)).status, 201);

  const revoke = { agent_id: "agent:alpha-001", revocation_secret: alpha.revocationSecret };
  assert.equal((await post("/v2/emergency-revoke", revoke)).body.ok, true);

  const own = await checkKid(alpha.keys.pq.kid);
  assert.equal(own.revoked, true);
  assert.equal(own.agent_id, "agent:alpha-001");
  assert.equal((await checkKid(bravo.keys.classical.kid)).revoked, false);
});

test("registration is proven by the passport signature and cannot be hijacked", async () => {
  const charlie = await newAgent("agent:charlie-1");
  const tampered = structuredClone(charlie.signedPassport);
  tampered.payload.emergency_revocation_token = `sha256:${"0".repeat(64)}`;
  assert.equal((await registerSigned(tampered)).status, 403);
  assert.equal((await register(charlie)).status, 201);

  // Mallory registers charlie's agent_id with her own keys to plant her token.
  const mallory = await newAgent("agent:charlie-1");
  assert.equal((await register(mallory)).status, 409);
  const revoke = { agent_id: "agent:charlie-1", revocation_secret: mallory.revocationSecret };
  assert.equal((await post("/v2/emergency-revoke", revoke)).status, 403);
  const unsigned = { agent_id: "agent:charlie-1", emergency_revocation_token: `sha256:${"0".repeat(64)}` };
  assert.equal((await post("/v2/register-emergency-token", unsigned)).status, 404);

  // Charlie's Ed25519 key alone, used in both composite slots, cannot replace the token.
  const oneKey = { classical: charlie.keys.classical, pq: charlie.keys.classical };
  const planted = { ...charlie.passport, emergency_revocation_token: `sha256:${"1".repeat(64)}` };
  assert.equal((await post("/v2/register", { signed_passport: await signPassport(planted, oneKey) })).status, 403);

  // Charlie replaces the token with a newer passport and the secret of the registered one.
  const secret = crypto.randomBytes(32).toString("hex");
  const renewed = {
    ...charlie.passport,
    created_at: later(charlie.passport.created_at),
    emergency_revocation_token: `sha256:${sha256Hex(Buffer.from(secret, "hex"))}`,
  };
  const signedRenewed = await signPassport(renewed, charlie.keys);
  const withSecret = (current_revocation_secret) => post("/v2/register", { signed_passport: signedRenewed, current_revocation_secret });
  assert.equal((await withSecret(secret)).status, 403); // the new token's secret is not the registered one's
  assert.equal((await withSecret(charlie.revocationSecret)).status, 201);

  // Signed passports are public: replaying the old one must not bring the old token back.
  assert.equal((await register(charlie)).status, 409);
  const oldToken = { agent_id: "agent:charlie-1", revocation_secret: charlie.revocationSecret };
  assert.equal((await post("/v2/emergency-revoke", oldToken)).status, 403);

  // A newer passport without a token keeps the registered one.
  const noToken = { ...renewed, created_at: later(renewed.created_at) };
  delete noToken.emergency_revocation_token;
  assert.equal((await post("/v2/register", { signed_passport: await signPassport(noToken, charlie.keys) })).status, 201);
  assert.equal((await post("/v2/emergency-revoke", { agent_id: "agent:charlie-1", revocation_secret: secret })).status, 200);
});

test("replacing an emergency revocation token takes its secret or the operator, not the agent's keys alone", async () => {
  // Its own service: emergency revocations are limited to five per client and minute.
  const service = await startService(SERVICE, { OPERATOR_TOKEN });
  const to = (path, body, headers) => postTo(service.base, path, body, headers);
  try {
    const victor = await newAgent("agent:victor-01");
    const whiskey = await newAgent("agent:whiskey-1");
    for (const agent of [victor, whiskey]) {
      assert.equal((await to("/v2/register", { signed_passport: agent.signedPassport }, asOperator)).status, 201);
    }
    const secret = "22".repeat(32);
    const withNewToken = (agent) => signPassport({
      ...agent.passport,
      created_at: later(agent.passport.created_at),
      emergency_revocation_token: `sha256:${sha256Hex(Buffer.from(secret, "hex"))}`,
    }, agent.keys);

    // The keys are what a compromise gives away, and the token exists for that case: a passport
    // they sign does not replace it, and the principal's secret still revokes the agent.
    assert.equal((await to("/v2/register", { signed_passport: await withNewToken(victor) })).status, 403);
    const principal = { agent_id: "agent:victor-01", revocation_secret: victor.revocationSecret };
    assert.equal((await to("/v2/emergency-revoke", principal)).status, 200);

    // The operator can replace it, for a principal who has lost the secret.
    assert.equal((await to("/v2/register", { signed_passport: await withNewToken(whiskey) }, asOperator)).status, 201);
    assert.equal((await to("/v2/emergency-revoke", { agent_id: "agent:whiskey-1", revocation_secret: secret })).status, 200);
  } finally {
    service.proc.kill();
  }
});

test("an emergency revocation token that is not a string is refused", async () => {
  const yankee = await newAgent("agent:yankee-01");
  // An array whose only item reads like a token: a pattern alone would take it.
  const passport = { ...yankee.passport, emergency_revocation_token: [yankee.passport.emergency_revocation_token] };
  const answer = await registerSigned(await signPassport(passport, yankee.keys));
  assert.deepEqual([answer.status, answer.body.error], [400, "emergency_revocation_token must be sha256:<64 hex chars>"]);
});

test("revocations must be signed by the agent's registered keys", async () => {
  const delta = await newAgent("agent:delta-001");
  const echo = await newAgent("agent:echo-0001");
  for (const agent of [delta, echo]) assert.equal((await register(agent)).status, 201);

  const record = {
    dcp_version: "2.0", agent_id: "agent:delta-001", human_id: "human:test-owner",
    revoked_kid: delta.keys.pq.kid, timestamp: new Date().toISOString(), reason: "key_compromise",
  };
  const signedBy = async (rec, keys) => ({ ...rec, composite_sig: await sign(DCP_CONTEXTS.Revocation, rec, keys) });
  assert.equal((await post("/v2/revoke", await signedBy(record, echo.keys))).status, 403);
  const foreignKid = { ...record, agent_id: "agent:echo-0001" };
  assert.equal((await post("/v2/revoke", await signedBy(foreignKid, echo.keys))).status, 403);
  const oneKey = { classical: delta.keys.classical, pq: delta.keys.classical };
  assert.equal((await post("/v2/revoke", await signedBy(record, oneKey))).status, 403);
  assert.equal((await checkKid(delta.keys.pq.kid)).revoked, false);
  assert.equal((await post("/v2/revoke", await signedBy(record, delta.keys))).status, 201);
  assert.equal((await checkKid(delta.keys.pq.kid)).revoked, true);

  const v1 = {
    dcp_version: "1.0", agent_id: "agent:echo-0001", human_id: "human:test-owner",
    timestamp: new Date().toISOString(), reason: "retired",
  };
  assert.equal((await post("/revoke", { ...v1, signature: signObject(v1, delta.keys.classical.secretKeyB64) })).status, 403);
  assert.equal((await post("/revoke", { ...v1, signature: signObject(v1, echo.keys.classical.secretKeyB64) })).status, 201);
});

test("revoking a kid revokes that key only, not the agent", async () => {
  const kilo = await newAgent("agent:kilo-0001");
  assert.equal((await register(kilo)).status, 201);
  const record = {
    dcp_version: "2.0", agent_id: "agent:kilo-0001", human_id: "human:test-owner",
    revoked_kid: kilo.keys.pq.kid, timestamp: new Date().toISOString(), reason: "key_rotation",
  };
  const composite_sig = await sign(DCP_CONTEXTS.Revocation, record, kilo.keys);
  assert.equal((await post("/v2/revoke", { ...record, composite_sig })).status, 201);

  assert.equal((await checkKid(kilo.keys.pq.kid)).revoked, true);
  assert.equal((await checkKid(kilo.keys.classical.kid)).revoked, false);
  assert.equal((await (await get("/check/agent:kilo-0001")).json()).revoked, false);
  const denyList = await (await get("/.well-known/dcp-revocations.json")).json();
  assert.ok(!denyList.revocations.some((r) => r.agent_id === "agent:kilo-0001"));
  assert.ok(denyList.kid_revocations.some((r) => r.revoked_kid === kilo.keys.pq.kid));
  // The signature is in /v2/list, not in the list that every verifier downloads.
  const { composite_sig: _sig, ...unsigned } = (await (await get("/v2/list")).json()).kid_revocations
    .find((r) => r.revoked_kid === kilo.keys.pq.kid);
  assert.ok(_sig.pq.sig_b64);
  assert.deepEqual(denyList.kid_revocations.find((r) => r.revoked_kid === kilo.keys.pq.kid), unsigned);

  // The agent itself can still be revoked.
  const v1 = { dcp_version: "1.0", agent_id: "agent:kilo-0001", human_id: "human:test-owner", timestamp: new Date().toISOString(), reason: "retired" };
  assert.equal((await post("/revoke", { ...v1, signature: signObject(v1, kilo.keys.classical.secretKeyB64) })).status, 201);
  assert.equal((await (await get("/check/agent:kilo-0001")).json()).revoked, true);
  const { revocations } = await (await get("/.well-known/dcp-revocations.json")).json();
  assert.equal(revocations.find((r) => r.agent_id === "agent:kilo-0001").signature, undefined);
  assert.ok((await (await get("/list")).json()).revocations.find((r) => r.agent_id === "agent:kilo-0001").signature);
});

test("key expiry comes from the signed passport, not an unauthenticated call", async () => {
  const foxtrot = await newAgent("agent:foxtrot-1");
  foxtrot.passport.keys[1].expires_at = "2020-01-01T00:00:00Z";
  const signed = await signPassport(foxtrot.passport, foxtrot.keys);
  assert.equal((await registerSigned(signed)).status, 201);
  assert.equal((await checkKid(foxtrot.keys.pq.kid)).reason, "expired");

  // An expired key cannot sign a passport that extends its own expiry.
  const extended = structuredClone(foxtrot.passport);
  extended.created_at = later(foxtrot.passport.created_at);
  extended.keys[1].expires_at = null;
  assert.equal((await post("/v2/register", { signed_passport: await signPassport(extended, foxtrot.keys) })).status, 409);
  assert.equal((await checkKid(foxtrot.keys.pq.kid)).reason, "expired");

  const unsigned = { kid: foxtrot.keys.classical.kid, expires_at: "2020-01-01T00:00:00Z" };
  assert.equal((await post("/v2/register-key-expiry", unsigned)).status, 404);
  assert.equal((await checkKid(foxtrot.keys.classical.kid)).revoked, false);
});

test("an agent left without an active key of either family stays locked", async () => {
  // Once the PQ key is gone, the Ed25519 key alone (stolen, say) must not be able to pair
  // itself with an attacker's PQ key, plant a token and take the agent over.
  const takeOver = async (victim) => {
    const attacker = await newAgent(victim.passport.agent_id);
    const passport = {
      ...victim.passport,
      created_at: later(victim.passport.created_at),
      keys: [victim.passport.keys[0], attacker.passport.keys[1]],
      emergency_revocation_token: attacker.passport.emergency_revocation_token,
    };
    const keys = { classical: victim.keys.classical, pq: attacker.keys.pq };
    return (await post("/v2/register", { signed_passport: await signPassport(passport, keys) })).status;
  };

  // hotel's PQ key has expired.
  const hotel = await newAgent("agent:hotel-001");
  hotel.passport.keys[1].expires_at = "2020-01-01T00:00:00Z";
  assert.equal((await registerSigned(await signPassport(hotel.passport, hotel.keys))).status, 201);
  assert.equal(await takeOver(hotel), 409);

  // juliet revoked its PQ key by kid.
  const juliet = await newAgent("agent:juliet-01");
  assert.equal((await register(juliet)).status, 201);
  const record = {
    dcp_version: "2.0", agent_id: "agent:juliet-01", human_id: "human:test-owner",
    revoked_kid: juliet.keys.pq.kid, timestamp: new Date().toISOString(), reason: "key_compromise",
  };
  const composite_sig = await sign(DCP_CONTEXTS.Revocation, record, juliet.keys);
  assert.equal((await post("/v2/revoke", { ...record, composite_sig })).status, 201);
  assert.equal(await takeOver(juliet), 409);

  // With no active key left, nobody can re-register the agent.
  const india = await newAgent("agent:india-001");
  for (const key of india.passport.keys) key.expires_at = "2020-01-01T00:00:00Z";
  assert.equal((await registerSigned(await signPassport(india.passport, india.keys))).status, 201);
  const takeover = await newAgent("agent:india-001");
  takeover.passport.created_at = later(india.passport.created_at);
  assert.equal((await post("/v2/register", { signed_passport: await signPassport(takeover.passport, takeover.keys) })).status, 409);
});

test("registrations are rate limited per client and the registry is capped", async () => {
  const limited = await startService(SERVICE, { REGISTRATIONS_PER_HOUR: "2", OPERATOR_TOKEN });
  const capped = await startService(SERVICE, { MAX_AGENTS: "2", OPERATOR_TOKEN });
  try {
    const registerAll = async (service, ids) => {
      const statuses = [];
      for (const id of ids) {
        const { signedPassport } = await newAgent(id);
        statuses.push((await postTo(service.base, "/v2/register", { signed_passport: signedPassport }, asOperator)).status);
      }
      return statuses;
    };
    assert.deepEqual(await registerAll(limited, ["agent:mike-0001", "agent:mike-0002", "agent:mike-0003"]), [201, 201, 429]);

    // A full registry refuses new agents instead of evicting one, and registered agents can still re-register.
    const november = await newAgent("agent:nov-00001");
    assert.equal((await postTo(capped.base, "/v2/register", { signed_passport: november.signedPassport }, asOperator)).status, 201);
    assert.deepEqual(await registerAll(capped, ["agent:oscar-001", "agent:papa-0001"]), [201, 507]);
    const renewed = { ...november.passport, created_at: later(november.passport.created_at) };
    assert.equal((await postTo(capped.base, "/v2/register", { signed_passport: await signPassport(renewed, november.keys) })).status, 201);
  } finally {
    limited.proc.kill();
    capped.proc.kill();
  }
});

test("stored registrations and revocations are bounded", async () => {
  const quebec = await newAgent("agent:quebec-01");
  const badToken = { ...quebec.passport, emergency_revocation_token: "x".repeat(10_000) };
  assert.equal((await registerSigned(await signPassport(badToken, quebec.keys))).status, 400);
  assert.equal((await register(quebec)).status, 201);

  const record = {
    dcp_version: "2.0", agent_id: "agent:quebec-01", human_id: "h".repeat(10_000),
    revoked_kid: quebec.keys.pq.kid, timestamp: new Date().toISOString(), reason: "key_compromise",
  };
  assert.equal((await post("/v2/revoke", { ...record, composite_sig: await sign(DCP_CONTEXTS.Revocation, record, quebec.keys) })).status, 400);

  // Only the signature fields of composite_sig are kept.
  const signed = { ...record, human_id: "human:test-owner" };
  const composite_sig = { ...(await sign(DCP_CONTEXTS.Revocation, signed, quebec.keys)), padding: "x".repeat(10_000) };
  assert.equal((await post("/v2/revoke", { ...signed, composite_sig })).status, 201);
  const { kid_revocations } = await (await get("/v2/list")).json();
  assert.equal(kid_revocations.find((r) => r.revoked_kid === quebec.keys.pq.kid).composite_sig.padding, undefined);
});

test("only the operator can register a new agent_id", async () => {
  // Anyone could otherwise claim a victim's agent_id first, plant a token and revoke it.
  const romeo = await newAgent("agent:romeo-001");
  const squatter = await newAgent("agent:romeo-001");
  assert.equal((await post("/v2/register", { signed_passport: squatter.signedPassport })).status, 401);
  assert.equal((await post("/v2/register", { signed_passport: squatter.signedPassport }, { authorization: "Bearer wrong" })).status, 401);
  assert.equal((await post("/v2/emergency-revoke", { agent_id: "agent:romeo-001", revocation_secret: squatter.revocationSecret })).status, 404);

  assert.equal((await register(romeo)).status, 201);
  // Re-registering stays self-service: the agent's own keys, no operator token.
  const renewed = { ...romeo.passport, created_at: later(romeo.passport.created_at) };
  assert.equal((await post("/v2/register", { signed_passport: await signPassport(renewed, romeo.keys) })).status, 201);
});

test("a kid the service never registered gets an explicit unknown, not its claimed agent's verdict", async () => {
  // agent:alpha-001 was emergency-revoked above; ?agent_id= must not lend that verdict to a stray kid.
  const stray = crypto.randomBytes(16).toString("hex");
  const res = await get(`/v2/check/kid/${stray}?agent_id=agent:alpha-001`);
  assert.equal(res.status, 404);
  const body = await res.json();
  assert.equal(body.registered, false);
  assert.equal(body.revoked, undefined);
});

test("REVOCATION_STATE_PATH keeps registrations and revocations across a restart", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dcp-revocation-"));
  const env = { OPERATOR_TOKEN, REVOCATION_STATE_PATH: path.join(dir, "state.jsonl") };
  const sierra = await newAgent("agent:sierra-01");
  const tango = await newAgent("agent:tango-001");
  let service = await startService(SERVICE, env);
  try {
    for (const agent of [sierra, tango]) {
      assert.equal((await postTo(service.base, "/v2/register", { signed_passport: agent.signedPassport }, asOperator)).status, 201);
    }
    const record = {
      dcp_version: "2.0", agent_id: "agent:sierra-01", human_id: "human:test-owner",
      revoked_kid: sierra.keys.pq.kid, timestamp: new Date().toISOString(), reason: "key_compromise",
    };
    const composite_sig = await sign(DCP_CONTEXTS.Revocation, record, sierra.keys);
    assert.equal((await postTo(service.base, "/v2/revoke", { ...record, composite_sig })).status, 201);
    const panic = { agent_id: "agent:tango-001", revocation_secret: tango.revocationSecret };
    assert.equal((await postTo(service.base, "/v2/emergency-revoke", panic)).status, 200);
  } finally {
    service.proc.kill();
  }

  service = await startService(SERVICE, env);
  try {
    const check = async (kid) => (await fetch(`${service.base}/v2/check/kid/${kid}`)).json();
    assert.equal((await check(sierra.keys.pq.kid)).revoked, true);
    assert.equal((await check(sierra.keys.classical.kid)).revoked, false);
    assert.equal((await check(tango.keys.classical.kid)).revoked, true);
    assert.equal((await (await fetch(`${service.base}/check/agent:tango-001`)).json()).revoked, true);
    // The restored registry still knows the agents: nobody can claim tango's agent_id again.
    const renewed = { ...tango.passport, created_at: later(tango.passport.created_at) };
    assert.equal((await postTo(service.base, "/v2/register", { signed_passport: await signPassport(renewed, tango.keys) })).status, 403);
  } finally {
    service.proc.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("base64 keys and signatures must be canonical and the size of their algorithm", async () => {
  const uniform = await newAgent("agent:uniform-1");
  const padded = structuredClone(uniform.passport);
  padded.keys[1].public_key_b64 += " ".repeat(10_000);
  assert.equal((await registerSigned(await signPassport(padded, uniform.keys))).status, 403);
  assert.equal((await register(uniform)).status, 201);

  const record = {
    dcp_version: "2.0", agent_id: "agent:uniform-1", human_id: "human:test-owner",
    revoked_kid: uniform.keys.pq.kid, timestamp: new Date().toISOString(), reason: "key_compromise",
  };
  const composite_sig = await sign(DCP_CONTEXTS.Revocation, record, uniform.keys);
  composite_sig.pq.sig_b64 += " ".repeat(10_000);
  assert.equal((await post("/v2/revoke", { ...record, composite_sig })).status, 403);
  assert.equal((await checkKid(uniform.keys.pq.kid)).revoked, false);
});

test("the state file must be writable at startup", async () => {
  const unwritable = path.join(os.tmpdir(), `no-such-dir-${crypto.randomUUID()}`, "state.jsonl");
  await assert.rejects(startService(SERVICE, { OPERATOR_TOKEN, REVOCATION_STATE_PATH: unwritable }).then(({ proc }) => proc.kill()));
});

test("the state file is compacted at start, and re-registrations append only what changed", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dcp-revocation-"));
  const file = path.join(dir, "state.jsonl");
  const lines = () => fs.readFileSync(file, "utf8").split("\n").filter(Boolean).length;
  const env = { OPERATOR_TOKEN, REVOCATION_STATE_PATH: file };
  const victor = await newAgent("agent:victor-rv");
  let passport = victor.passport;
  let secret = victor.revocationSecret;
  let service = await startService(SERVICE, env);
  try {
    assert.equal((await postTo(service.base, "/v2/register", { signed_passport: victor.signedPassport }, asOperator)).status, 201);
    for (let i = 0; i < 3; i++) {
      // Each new token is authorized by the secret of the one it replaces.
      const current_revocation_secret = secret;
      secret = crypto.randomBytes(32).toString("hex");
      passport = {
        ...passport,
        created_at: later(passport.created_at),
        emergency_revocation_token: `sha256:${sha256Hex(Buffer.from(secret, "hex"))}`,
      };
      const renewal = { signed_passport: await signPassport(passport, victor.keys), current_revocation_secret };
      assert.equal((await postTo(service.base, "/v2/register", renewal)).status, 201);
    }
    // One line for the agent (its keys included), then one small line per re-registration.
    assert.equal(lines(), 4);
  } finally {
    service.proc.kill();
  }

  service = await startService(SERVICE, env);
  try {
    assert.equal(lines(), 1);
    const panic = { agent_id: "agent:victor-rv", revocation_secret: secret };
    assert.equal((await postTo(service.base, "/v2/emergency-revoke", panic)).status, 200);
  } finally {
    service.proc.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a registration torn by a crash does not lock its agent_id out", async () => {
  // Kid owners used to get their own lines before the agent's: a crash in between left
  // owners without an agent, and that agent_id got 409 until someone edited the file.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dcp-revocation-"));
  const file = path.join(dir, "state.jsonl");
  const xray = await newAgent("agent:xray-0001");
  const orphans = [xray.keys.classical.kid, xray.keys.pq.kid].map((kid) => JSON.stringify(["kidOwners", kid, "agent:xray-0001"]));
  fs.writeFileSync(file, orphans.join("\n") + "\n");
  const service = await startService(SERVICE, { OPERATOR_TOKEN, REVOCATION_STATE_PATH: file });
  try {
    assert.equal((await postTo(service.base, "/v2/register", { signed_passport: xray.signedPassport }, asOperator)).status, 201);
  } finally {
    service.proc.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// Registers an agent, revokes its PQ kid and registers a second agent after it, so the
// revocation line is not the last one of the file.
async function stateWithKidRevocation(file) {
  const lima = await newAgent(`agent:lima-${crypto.randomBytes(3).toString("hex")}`);
  const mike = await newAgent(`agent:mike-${crypto.randomBytes(3).toString("hex")}`);
  const service = await startService(SERVICE, { OPERATOR_TOKEN, REVOCATION_STATE_PATH: file });
  try {
    assert.equal((await postTo(service.base, "/v2/register", { signed_passport: lima.signedPassport }, asOperator)).status, 201);
    const record = {
      dcp_version: "2.0", agent_id: lima.passport.agent_id, human_id: "human:test-owner",
      revoked_kid: lima.keys.pq.kid, timestamp: new Date().toISOString(), reason: "key_compromise",
    };
    const composite_sig = await sign(DCP_CONTEXTS.Revocation, record, lima.keys);
    assert.equal((await postTo(service.base, "/v2/revoke", { ...record, composite_sig })).status, 201);
    assert.equal((await postTo(service.base, "/v2/register", { signed_passport: mike.signedPassport }, asOperator)).status, 201);
  } finally {
    service.proc.kill();
  }
  return lima;
}

test("a damaged state line that is not the last one stops the start, and the file is kept as it was", async () => {
  // Skipping it and compacting the file used to lose a revocation for good: the kid read as not revoked.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dcp-revocation-"));
  const file = path.join(dir, "state.jsonl");
  try {
    const lima = await stateWithKidRevocation(file);
    const lines = fs.readFileSync(file, "utf8").split("\n");
    const at = lines.findIndex((line) => line.startsWith('["kidRevocations"'));
    assert.ok(at >= 0 && at < lines.length - 2, "the revocation line is followed by another one");
    for (const damage of [(line) => line.slice(0, 40), (line) => line.replace(lima.keys.pq.kid, "�")]) {
      const damaged = lines.with(at, damage(lines[at])).join("\n");
      fs.writeFileSync(file, damaged);
      await assert.rejects(
        startService(SERVICE, { OPERATOR_TOKEN, REVOCATION_STATE_PATH: file }).then(({ proc }) => proc.kill()),
        new RegExp(`line ${at + 1}: .*refusing to start`),
      );
      assert.equal(fs.readFileSync(file, "utf8"), damaged);
    }
    // A byte that is not UTF-8 is damage too, even where JSON would still parse: here in the
    // agent's own line, the first one.
    const bytes = Buffer.from(lines.join("\n"));
    bytes[bytes.indexOf(lima.keys.pq.kid)] = 0xff;
    fs.writeFileSync(file, bytes);
    await assert.rejects(
      startService(SERVICE, { OPERATOR_TOKEN, REVOCATION_STATE_PATH: file }).then(({ proc }) => proc.kill()),
      /line 1: unreadable; refusing to start/,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("an incomplete last state line, a write cut short, is dropped and the rest is reloaded", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dcp-revocation-"));
  const file = path.join(dir, "state.jsonl");
  try {
    const lima = await stateWithKidRevocation(file);
    const complete = fs.readFileSync(file, "utf8");
    // Cut in the middle of a two-byte character, as a torn write can be.
    fs.appendFileSync(file, Buffer.from('["agents","agent:ñ').subarray(0, -1));
    const service = await startService(SERVICE, { OPERATOR_TOKEN, REVOCATION_STATE_PATH: file });
    try {
      const check = async (kid) => (await fetch(`${service.base}/v2/check/kid/${kid}`)).json();
      assert.equal((await check(lima.keys.pq.kid)).revoked, true);
      assert.equal((await check(lima.keys.classical.kid)).revoked, false);
      assert.equal(fs.readFileSync(file, "utf8").split("\n").length, complete.split("\n").length);
    } finally {
      service.proc.kill();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a state line the service cannot use stops the start with a clear error", async () => {
  // A merge without its base record used to crash every start with "agent.keys is not iterable".
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dcp-revocation-"));
  const file = path.join(dir, "state.jsonl");
  const fields = { token_hash: null, created_at: "2026-01-01T00:00:00Z", registered_at: "2026-01-01T00:00:00Z" };
  const agent = { keys: [{ kid: "a1", alg: "ed25519", public_key_b64: "AA==", expires_at: null }], ...fields };
  const cases = [
    [["agents", "agent:zulu-001", fields, "merge"], /line 2: a merge with no record before it/],
    [["agents", "agent:zulu-001", fields], /line 2: a malformed agents record/],
    [["kidRevocations", "b1", { revoked_kid: "c1", agent_id: "agent:zulu-001" }], /line 2: a malformed kidRevocations record/],
    [["kidWhatever", "b1", {}], /line 2: not a state entry/],
    [["agents", "agent:zulu-001", agent, "replace"], /line 2: not a state entry/],
  ];
  try {
    for (const [entry, error] of cases) {
      const content = [["agents", "agent:yank-001", agent], entry].map((e) => JSON.stringify(e)).join("\n") + "\n";
      fs.writeFileSync(file, content);
      await assert.rejects(
        startService(SERVICE, { OPERATOR_TOKEN, REVOCATION_STATE_PATH: file }).then(({ proc }) => proc.kill()),
        error,
      );
      assert.equal(fs.readFileSync(file, "utf8"), content);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("malformed percent-encoding returns 400 instead of crashing the service", async () => {
  assert.equal((await get("/v2/check/kid/%E0")).status, 400);
  assert.equal((await get("/check/%E0")).status, 400);
  assert.equal((await get("/health")).status, 200);
});
