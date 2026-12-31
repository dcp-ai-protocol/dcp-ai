#!/usr/bin/env node

import { readFile, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import chalk from 'chalk';
import { loadConfig, findConfigDir } from '../lib/config.js';
import { rejectedByPed1 } from '../lib/ed25519-ped1.js';

const VERSION = '2.0';
// Read from the package.json next to this file (Node 18 or later, any working directory), so it cannot go stale.
const CLI_VERSION = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
).version;

const HELP = `
${chalk.bold('dcp-ai')} — DCP Digital Citizenship Protocol CLI

${chalk.yellow('Usage:')}
  dcp-ai <command> [options]

${chalk.yellow('Commands:')}
  ${chalk.cyan('demo')} [directory]       Create an MCP server that signs a receipt per call, run it and verify the receipts
  ${chalk.cyan('init')} [flags]           Create a signed identity in .dcp/ (--name and --jurisdiction: no questions)
  ${chalk.cyan('status')}                 Show current DCP configuration
  ${chalk.cyan('verify')} <bundle.json>   Verify a DCP bundle, pinned to the key in .dcp/ if there is one (--no-pin: do not pin)
  ${chalk.cyan('sign')}   <bundle.json>   Sign a V2 bundle with the identity in .dcp/
  ${chalk.cyan('info')}                   Show protocol version and capabilities

${chalk.yellow('Options:')}
  --help, -h             Show this help message
  --version, -v          Show version
`;

// P-ED-1 (spec/profiles/crypto/README.md): S < L, A and R canonical and not of order dividing 8 (lib/ed25519-ped1.js),
// then TweetNaCl's equation. As verifyDetached in sdks/typescript/src/core/ed25519-scalar.ts, the checks run only on
// input TweetNaCl accepts, so its errors and their order stay the same. `nacl` is passed in so that tweetnacl is
// still loaded only by the commands using it.
function verifyDetached(nacl, msg, sig, pk) {
  if (
    msg instanceof Uint8Array &&
    sig instanceof Uint8Array &&
    pk instanceof Uint8Array &&
    sig.length === nacl.sign.signatureLength &&
    pk.length === nacl.sign.publicKeyLength &&
    rejectedByPed1(sig, pk)
  ) {
    return false;
  }
  return nacl.sign.detached.verify(msg, sig, pk);
}

function cmdInit(flags) {
  const { status } = spawnSync(
    process.execPath,
    [fileURLToPath(new URL('./dcp-init.js', import.meta.url)), ...flags],
    { stdio: 'inherit' },
  );
  process.exitCode = status ?? 1;
}

// One command from nothing to a verified receipt: copy templates/mcp-receipt, install its dependencies, run its client.
function cmdDemo(target = 'dcp-mcp-demo') {
  if (target.startsWith('-')) {
    console.log(chalk.red(`\n  Unknown option: ${target}. Usage: dcp-ai demo [directory]\n`));
    process.exit(1);
  }
  const dir = resolve(target);
  if (existsSync(dir) && readdirSync(dir).length > 0) {
    console.log(chalk.red(`\n  ${target} already exists and is not empty.\n`));
    process.exit(1);
  }
  cpSync(new URL('../templates/mcp-receipt', import.meta.url), dir, { recursive: true });
  console.log(`\n  ${chalk.green('✓')} Sample MCP server created in ${target}`);
  console.log(chalk.gray('  Installing its dependencies from npm...\n'));
  const run = (command, args, shell = false) => {
    const { status, error } = spawnSync(command, args, { cwd: dir, stdio: 'inherit', shell });
    if (error) console.log(chalk.red(`  ${error.message}`));
    if (status !== 0) {
      console.log(
        chalk.red(
          `\n  The demo did not finish. To try again: cd ${target} && npm install && npm start\n`,
        ),
      );
      process.exit(status ?? 1);
    }
  };
  // npm is a .cmd on Windows, which Node runs only through a shell; the arguments are fixed.
  run(
    'npm',
    ['install', '--no-audit', '--no-fund', '--loglevel=error'],
    process.platform === 'win32',
  );
  run(process.execPath, ['client.js']);
}

async function cmdStatus() {
  const dcpDir = findConfigDir();
  if (!dcpDir) {
    console.log(chalk.red('\n  No .dcp/ directory found.'));
    console.log(chalk.gray('  Run ') + chalk.bold('dcp-ai init') + chalk.gray(' to set up DCP.\n'));
    process.exit(1);
  }

  const config = await loadConfig();
  if (!config) {
    console.log(chalk.red('\n  Could not load .dcp/config.json\n'));
    process.exit(1);
  }

  console.log();
  console.log(chalk.bold('  DCP Status'));
  console.log(chalk.gray('  ─────────────────────────────'));
  console.log(`  ${chalk.cyan('Directory:')}       ${dcpDir}`);
  console.log(`  ${chalk.cyan('Entity:')}          ${config.entity_name}`);
  console.log(`  ${chalk.cyan('Jurisdiction:')}    ${config.jurisdiction}`);
  console.log(`  ${chalk.cyan('Framework:')}       ${config.framework}`);
  console.log(`  ${chalk.cyan('Security Tier:')}   ${config.default_security_tier}`);
  console.log(`  ${chalk.cyan('DCP Version:')}     ${config.dcp_version}`);
  console.log(`  ${chalk.cyan('Created:')}         ${config.created_at}`);

  const keysDir = join(dcpDir, 'keys');
  const hasPublicKey = existsSync(join(keysDir, 'ed25519_public.key'));
  const hasSecretKey = existsSync(join(keysDir, 'ed25519_secret.key'));
  const hasIdentity = existsSync(join(dcpDir, 'identity.json'));
  const hasPassport = existsSync(join(dcpDir, 'passport.json'));

  console.log();
  console.log(chalk.bold('  Artifacts'));
  console.log(chalk.gray('  ─────────────────────────────'));
  console.log(`  ${hasPublicKey ? chalk.green('✓') : chalk.red('✗')} Ed25519 public key`);
  console.log(`  ${hasSecretKey ? chalk.green('✓') : chalk.red('✗')} Ed25519 secret key`);
  console.log(`  ${hasIdentity ? chalk.green('✓') : chalk.red('✗')} Responsible Principal Record`);
  console.log(`  ${hasPassport ? chalk.green('✓') : chalk.red('✗')} Agent Passport`);
  console.log();
}

async function cmdVerify(bundlePath, noPin) {
  if (!bundlePath) {
    console.log(chalk.red('\n  Usage: dcp-ai verify <bundle.json> [--no-pin]\n'));
    process.exit(1);
  }

  if (!existsSync(bundlePath)) {
    console.log(chalk.red(`\n  File not found: ${bundlePath}\n`));
    process.exit(1);
  }

  try {
    const raw = await readFile(bundlePath, 'utf-8');
    const signed = JSON.parse(raw);
    const dcpDir = noPin ? null : findConfigDir();
    const keyPath = dcpDir && join(dcpDir, 'keys', 'ed25519_public.key');
    const pinnedKeyPath = keyPath && existsSync(keyPath) ? keyPath : undefined;

    console.log();
    console.log(chalk.bold('  Bundle Verification'));
    console.log(chalk.gray('  ─────────────────────────────'));

    // The pre-normative V2 envelope that earlier versions produced is rejected
    // first, also when its markers sit on a V1 or a normative V2 bundle.
    if (
      signed.dcp_version === '2.0' ||
      signed.bundle_manifest !== undefined ||
      signed.signature?.binding === 'composite'
    ) {
      console.log(
        `  ${chalk.red('✗')} Unsupported pre-normative V2 envelope (top-level dcp_version/bundle_manifest or signature.binding).`,
      );
      console.log(
        chalk.gray('    Re-sign with @dcp-ai/sdk signBundleV2 or `dcp sign-bundle --composite`.'),
      );
      process.exitCode = 1;
    } else if (
      signed.bundle?.dcp_bundle_version === '2.0' ||
      signed.bundle?.manifest !== undefined
    ) {
      await verifyV2(signed, pinnedKeyPath);
    } else {
      await verifyV1(signed, pinnedKeyPath);
    }
    if (process.exitCode && pinnedKeyPath) {
      console.log(chalk.gray(`  The signer had to be the one of ${pinnedKeyPath}.`));
      console.log(chalk.gray('  To check a bundle of somebody else, add --no-pin.'));
    }

    console.log();
  } catch (err) {
    console.log(chalk.red(`\n  Error verifying bundle: ${err.message}\n`));
    process.exit(1);
  }
}

// The local key, when .dcp/keys/ed25519_public.key exists, pins the principal's
// signing key. Without it the keys are the bundle's own: the signature is checked,
// not whether the principal is trusted or the bundle admitted.
async function verifyV2(signed, pinnedKeyPath) {
  console.log(`  ${chalk.green('✓')} Format: V2`);
  const pinnedKeyB64 = pinnedKeyPath && (await readFile(pinnedKeyPath, 'utf-8')).trim();

  const { verifyBundleV2 } = await import('../lib/verify-v2.js');
  const result = await verifyBundleV2(signed, pinnedKeyB64);
  if (result.verified) {
    console.log(`  ${chalk.green('✓')} V2 normative verification VALID`);
  } else {
    console.log(`  ${chalk.red('✗')} V2 normative verification INVALID`);
    for (const error of result.errors) console.log(`    - ${error}`);
    process.exitCode = 1;
  }
  for (const warning of result.warnings || []) console.log(`  ${chalk.yellow('⚠')} ${warning}`);
  const keys =
    pinnedKeyB64 === undefined
      ? 'signer keys from the bundle'
      : 'signer pinned to .dcp/keys/ed25519_public.key';
  console.log(chalk.gray(`  @dcp-ai/sdk verifySignedBundleV2, default verifier policy, ${keys}.`));
  console.log(chalk.gray('  Signature verification only: not an admission or trust decision.'));
}

async function verifyV1(signed, pinnedKeyPath) {
  console.log(`  ${chalk.green('✓')} Format: V1 classical`);

  if (signed.bundle) {
    const nacl = (await import('tweetnacl')).default;
    const naclUtil = (await import('tweetnacl-util')).default;

    const publicKeyB64 =
      (pinnedKeyPath && (await readFile(pinnedKeyPath, 'utf-8')).trim()) ||
      signed.signature?.signer?.public_key_b64;

    if (publicKeyB64 && signed.signature?.sig_b64) {
      const jsonStableStringify = (await import('json-stable-stringify')).default;
      const canon = jsonStableStringify(signed.bundle);
      const msg = naclUtil.decodeUTF8(canon);
      const sig = naclUtil.decodeBase64(signed.signature.sig_b64);
      const pk = naclUtil.decodeBase64(publicKeyB64);
      const ok = verifyDetached(nacl, msg, sig, pk);
      if (ok) {
        console.log(`  ${chalk.green('✓')} Ed25519 signature VALID`);
      } else {
        console.log(`  ${chalk.red('✗')} Ed25519 signature INVALID`);
        process.exitCode = 1;
      }
    } else {
      console.log(chalk.yellow('  ⚠ No public key available for cryptographic verification'));
      process.exitCode = 1;
    }

    if (signed.session_nonce) {
      console.log(`  ${chalk.green('✓')} Session nonce: ${signed.session_nonce.slice(0, 16)}...`);
    }
  } else {
    console.log(chalk.yellow('  ⚠ Not a signed bundle format — structural check only'));
    process.exitCode = 1;
  }
}

// Signs an unsigned V2 bundle (@dcp-ai/sdk BundleBuilderV2) as the principal of .dcp/identity.json, and writes the
// signed bundle over the file only when it verifies.
async function cmdSign(bundlePath) {
  if (!bundlePath) {
    console.log(chalk.red('\n  Usage: dcp-ai sign <bundle.json>\n'));
    process.exit(1);
  }

  const dcpDir = findConfigDir();
  if (!dcpDir) {
    console.log(chalk.red('\n  No .dcp/ directory found. Run dcp-ai init first.\n'));
    process.exit(1);
  }

  try {
    const bundle = JSON.parse(await readFile(bundlePath, 'utf-8'));
    if (bundle?.dcp_bundle_version !== '2.0') {
      throw new Error(
        'not an unsigned V2 bundle (dcp_bundle_version "2.0"). Build one with BundleBuilderV2 of @dcp-ai/sdk.',
      );
    }
    const [{ signBundleV2 }, { loadIdentity }, { registry, verifyBundleV2 }] = await Promise.all([
      import('@dcp-ai/sdk'),
      import('../lib/identity.js'),
      import('../lib/verify-v2.js'),
    ]);
    const { keys, signedRpr } = await loadIdentity(dcpDir);
    const signed = await signBundleV2(bundle, {
      registry,
      signerType: signedRpr.payload.entity_type === 'organization' ? 'organization' : 'human',
      signerId: signedRpr.payload.human_id,
      keys,
    });
    const { verified, errors } = await verifyBundleV2(signed, keys.classical.publicKeyB64);
    if (!verified)
      throw new Error(`the signed bundle would not verify:\n    - ${errors.join('\n    - ')}`);
    await writeFile(bundlePath, JSON.stringify(signed, null, 2) + '\n', 'utf-8');

    console.log();
    console.log(chalk.green.bold('  ✓ Bundle signed (Ed25519 + ML-DSA-65) and verified'));
    console.log(chalk.gray(`    File:   ${bundlePath}`));
    console.log(chalk.gray(`    Signer: ${signedRpr.payload.human_id}`));
    const expires = signed.bundle.manifest.session_expires_at;
    if (expires)
      console.log(chalk.gray(`    Expires: ${expires}. After that it no longer verifies.`));
    console.log();
  } catch (err) {
    console.log(chalk.red(`\n  Error signing bundle: ${err.message}\n`));
    process.exit(1);
  }
}

function cmdInfo() {
  console.log();
  console.log(chalk.bold('  DCP-AI Protocol Info'));
  console.log(chalk.gray('  ─────────────────────────────'));
  console.log(`  ${chalk.cyan('Protocol Version:')}  ${VERSION}`);
  console.log(`  ${chalk.cyan('CLI Version:')}       ${CLI_VERSION}`);
  console.log(`  ${chalk.cyan('SDK Package:')}       @dcp-ai/sdk`);
  console.log();
  console.log(chalk.bold('  Supported Algorithms'));
  console.log(chalk.gray('  ─────────────────────────────'));
  console.log(
    `  ${chalk.green('✓')} Ed25519           ${chalk.gray('— Classical digital signatures')}`,
  );
  console.log(
    `  ${chalk.green('✓')} ML-DSA-65         ${chalk.gray('— Post-quantum signatures (FIPS 204)')}`,
  );
  console.log(
    `  ${chalk.green('✓')} SLH-DSA-SHA2-192f ${chalk.gray('— Hash-based PQ signatures (FIPS 205)')}`,
  );
  console.log(
    `  ${chalk.green('✓')} ML-KEM-768        ${chalk.gray('— Post-quantum key encapsulation (FIPS 203)')}`,
  );
  console.log(`  ${chalk.green('✓')} X25519            ${chalk.gray('— Classical key exchange')}`);
  console.log();
  console.log(chalk.bold('  Security Tiers'));
  console.log(chalk.gray('  ─────────────────────────────'));
  console.log(`  ${chalk.white('routine')}   — Ed25519 only, low-risk ops`);
  console.log(`  ${chalk.white('standard')}  — Ed25519, normal business operations`);
  console.log(`  ${chalk.white('elevated')}  — Ed25519 + ML-DSA-65 composite`);
  console.log(`  ${chalk.white('maximum')}   — Full composite with SLH-DSA fallback`);
  console.log();
  console.log(chalk.bold('  Capabilities'));
  console.log(chalk.gray('  ─────────────────────────────'));
  console.log(`  ${chalk.green('✓')} Responsible Principal Records (RPR)`);
  console.log(`  ${chalk.green('✓')} Agent Passports`);
  console.log(`  ${chalk.green('✓')} Security-tiered bundle signing`);
  console.log(`  ${chalk.green('✓')} Bundle verification & audit trails`);
  console.log(`  ${chalk.green('✓')} Shamir Secret Sharing key recovery`);
  console.log(`  ${chalk.green('✓')} Emergency revocation`);
  console.log(`  ${chalk.green('✓')} Blinded RPR (privacy-preserving)`);
  console.log();
}

const args = process.argv.slice(2);
const command = args[0];

async function main() {
  if (args.includes('--help') || args.includes('-h')) {
    console.log(HELP);
    return;
  }
  switch (command) {
    case 'demo':
      cmdDemo(args[1]);
      break;
    case 'init':
      cmdInit(args.slice(1));
      break;
    case 'status':
      await cmdStatus();
      break;
    case 'verify':
      await cmdVerify(
        args.slice(1).find((arg) => arg !== '--no-pin'),
        args.includes('--no-pin'),
      );
      break;
    case 'sign':
      await cmdSign(args[1]);
      break;
    case 'info':
      cmdInfo();
      break;
    case '--version':
    case '-v':
      console.log(`dcp-ai ${CLI_VERSION} (protocol ${VERSION})`);
      break;
    case undefined:
      console.log(HELP);
      break;
    default:
      console.log(chalk.red(`\n  Unknown command: ${command}`));
      console.log(HELP);
      process.exit(1);
  }
}

main().catch((err) => {
  console.error(chalk.red(`\n  Error: ${err.message}\n`));
  process.exit(1);
});
