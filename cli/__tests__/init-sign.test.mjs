// `dcp-ai init` writes an identity whose records verify, and `dcp-ai sign` signs with it a bundle that verifies.
// `dcp-ai demo` needs the npm registry: the `first-use` job of ci.yml runs it.
//
//   node --test cli/__tests__/init-sign.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BIN, lib, load } from './cli-under-test.mjs';

const { BundleBuilderV2, DCP_CONTEXTS, compositeSign, preparePayload } = await load('@dcp-ai/sdk');
const { loadIdentity } = await lib('identity.js');
const { registry } = await lib('verify-v2.js');

function inTemp(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'dcp-cli-init-'));
  const cli = (...args) => {
    const r = spawnSync(process.execPath, [BIN, ...args], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 20000,
      input: '',
    });
    assert.equal(r.error, undefined);
    return { status: r.status, out: (r.stdout + r.stderr).replace(/\x1b\[[0-9;]*m/g, '') };
  };
  return Promise.resolve(fn(dir, cli)).finally(() => rmSync(dir, { recursive: true, force: true }));
}
const INIT = ['init', '--name', 'Example Operator', '--jurisdiction', 'es'];
const json = (...path) => JSON.parse(readFileSync(join(...path), 'utf8'));

async function unsignedBundle(dir) {
  const { keys, sessionNonce, signedRpr, signedPassport } = await loadIdentity(join(dir, '.dcp'));
  const sign = async (context, payload) => {
    const { canonicalBytes, payloadHash } = preparePayload(payload);
    return {
      payload,
      payload_hash: payloadHash,
      composite_sig: await compositeSign(registry, context, canonicalBytes, keys),
    };
  };
  const now = new Date().toISOString();
  const ids = {
    dcp_version: '2.0',
    session_nonce: sessionNonce,
    agent_id: signedPassport.payload.agent_id,
    human_id: signedRpr.payload.human_id,
  };
  const intent = {
    ...ids,
    intent_id: 'intent:init-sign-test',
    timestamp: now,
    action_type: 'api_call',
    target: { channel: 'api', to: 'test' },
    data_classes: ['none'],
    estimated_impact: 'low',
    requires_consent: false,
  };
  const policy = {
    dcp_version: '2.0',
    intent_id: intent.intent_id,
    session_nonce: sessionNonce,
    decision: 'approve',
    risk_score: 200,
    reasons: ['test'],
    required_confirmation: null,
    applied_policy_hash: `sha256:${'0'.repeat(64)}`,
    timestamp: now,
  };
  return new BundleBuilderV2(sessionNonce)
    .responsiblePrincipalRecord(signedRpr)
    .agentPassport(signedPassport)
    .intent(await sign(DCP_CONTEXTS.Intent, intent))
    .policyDecision(await sign(DCP_CONTEXTS.PolicyDecision, policy))
    .addAuditEntry({
      ...ids,
      audit_id: 'audit:init-sign-test',
      prev_hash: 'GENESIS',
      hash_alg: 'sha256',
      timestamp: now,
      intent_id: intent.intent_id,
      intent_hash: preparePayload(intent).payloadHash,
      policy_decision: 'approved',
      outcome: 'completed',
      evidence: { tool: 'test', result_ref: null },
      pq_checkpoint_ref: null,
    })
    .build();
}

test('init writes a signed identity; a bundle signed with it verifies, pinned to its key', () =>
  inTemp(async (dir, cli) => {
    const init = cli(...INIT);
    assert.equal(init.status, 0, init.out);
    assert.equal(json(dir, '.dcp', 'identity.json').payload.jurisdiction, 'ES');
    assert.equal(json(dir, '.dcp', 'identity.json').payload.entity_type, 'natural_person');
    assert.equal(readFileSync(join(dir, '.dcp', 'keys', '.gitignore'), 'utf8'), '*\n');
    if (process.platform !== 'win32') {
      for (const name of ['ed25519', 'ml_dsa_65']) {
        assert.equal(statSync(join(dir, '.dcp', 'keys', `${name}_secret.key`)).mode & 0o777, 0o600);
      }
    }
    assert.deepEqual(
      json(dir, '.dcp', 'identity.json').payload.binding_keys.map((k) => k.alg),
      ['ed25519', 'ml-dsa-65'],
    );
    assert.equal(cli('status').status, 0);

    writeFileSync(join(dir, 'bundle.json'), JSON.stringify(await unsignedBundle(dir)));
    const sign = cli('sign', 'bundle.json');
    assert.equal(sign.status, 0, sign.out);
    const verify = cli('verify', 'bundle.json');
    assert.equal(verify.status, 0, verify.out);
    assert.match(verify.out, /✓ V2 normative verification VALID/);
    assert.match(verify.out, /signer pinned to \.dcp\/keys\/ed25519_public\.key/);

    // Under the .dcp/ of somebody else, the bundle fails and the message says why and what to do.
    await inTemp(async (other, otherCli) => {
      assert.equal(otherCli(...INIT).status, 0);
      writeFileSync(join(other, 'bundle.json'), readFileSync(join(dir, 'bundle.json')));
      const pinned = otherCli('verify', 'bundle.json');
      assert.equal(pinned.status, 1, pinned.out);
      assert.match(pinned.out, /The signer had to be the one of .*ed25519_public\.key/);
      assert.match(pinned.out, /--no-pin/);
      const unpinned = otherCli('verify', 'bundle.json', '--no-pin');
      assert.equal(unpinned.status, 0, unpinned.out);
      assert.match(unpinned.out, /signer keys from the bundle/);
    });
  }));

// `npx @dcp-ai/cli <command>` runs the binary named like the package without its scope.
test('npx can run the package by its name', () => {
  const { bin } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(bin.cli, bin['dcp-ai']);
});

test('--help prints the help and does nothing else', () =>
  inTemp((dir, cli) => {
    for (const command of ['demo', 'init', 'sign']) {
      const { status, out } = cli(command, '--help');
      assert.equal(status, 0, command);
      assert.match(out, /Usage:/, command);
    }
    assert.equal(cli('demo', '--unknown').status, 1);
    assert.deepEqual(readdirSync(dir), []);
  }));

test('init without answers fails and writes nothing', () =>
  inTemp((dir, cli) => {
    assert.equal(cli('init').status, 1);
    assert.equal(cli('init', '--name', 'Example Operator').status, 1);
    assert.deepEqual(readdirSync(dir), []);
  }));

test('an organization signs as one', () =>
  inTemp(async (dir, cli) => {
    assert.equal(cli(...INIT, '--entity-type', 'organization').status, 0);
    writeFileSync(join(dir, 'bundle.json'), JSON.stringify(await unsignedBundle(dir)));
    const sign = cli('sign', 'bundle.json');
    assert.equal(sign.status, 0, sign.out);
    assert.equal(json(dir, 'bundle.json').signature.signer.type, 'organization');
  }));

test('init never replaces an identity', () =>
  inTemp((dir, cli) => {
    assert.equal(cli(...INIT).status, 0);
    const secret = join(dir, '.dcp', 'keys', 'ed25519_secret.key');
    const before = readFileSync(secret, 'utf8');
    const again = cli(...INIT);
    assert.equal(again.status, 1);
    assert.match(again.out, /already has an identity/);
    assert.equal(readFileSync(secret, 'utf8'), before);
  }));

test('init rejects a wrong flag before it writes anything', () =>
  inTemp((dir, cli) => {
    for (const flags of [
      ['--tier', 'highest'],
      ['--entity-type', 'robot'],
      ['--unknown', 'x'],
      ['--name', ' '],
    ]) {
      assert.equal(cli(...INIT, ...flags).status, 1, flags.join(' '));
    }
    assert.equal(existsSync(join(dir, '.dcp')), false);
  }));

test('sign leaves the file alone when it cannot sign a bundle that verifies', () =>
  inTemp(async (dir, cli) => {
    assert.equal(cli(...INIT).status, 0);
    const bundle = await unsignedBundle(dir);
    const other = await inTemp((otherDir, otherCli) => {
      assert.equal(otherCli(...INIT).status, 0);
      return unsignedBundle(otherDir);
    });
    const cases = {
      'not a bundle': { hello: 'world' },
      'the bundle of another identity': other,
      'altered after its manifest was built': {
        ...bundle,
        manifest: { ...bundle.manifest, intent_hash: `sha256:${'0'.repeat(64)}` },
      },
    };
    for (const [name, content] of Object.entries(cases)) {
      writeFileSync(join(dir, 'bundle.json'), JSON.stringify(content));
      assert.equal(cli('sign', 'bundle.json').status, 1, name);
      assert.deepEqual(json(dir, 'bundle.json'), content, name);
    }
  }));

test('sign explains the identity of an earlier version', () =>
  inTemp((dir, cli) => {
    mkdirSync(join(dir, '.dcp'));
    for (const name of ['identity.json', 'passport.json'])
      writeFileSync(join(dir, '.dcp', name), '{"dcp_version":"2.0"}');
    writeFileSync(join(dir, 'bundle.json'), '{"dcp_bundle_version":"2.0"}');
    const sign = cli('sign', 'bundle.json');
    assert.equal(sign.status, 1);
    assert.match(sign.out, /An earlier version of this CLI wrote it/);
  }));
