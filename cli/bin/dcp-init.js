#!/usr/bin/env node

import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import prompts from 'prompts';
import chalk from 'chalk';
import { createIdentity, identityFiles, saveIdentity } from '../lib/identity.js';
import { saveConfig, ensureDcpDir } from '../lib/config.js';

const BANNER = `
${chalk.cyan('╔══════════════════════════════════════════════════════╗')}
${chalk.cyan('║')}  ${chalk.bold.white('DCP-AI')} ${chalk.gray('Digital Citizenship Protocol for AI Agents')}  ${chalk.cyan('║')}
${chalk.cyan('║')}  ${chalk.yellow('v2.0')}  ${chalk.gray('— Interactive Setup Wizard')}                   ${chalk.cyan('║')}
${chalk.cyan('╚══════════════════════════════════════════════════════╝')}
`;

const ENTITY_TYPES = [
  { title: 'A person', value: 'natural_person' },
  { title: 'An organization', value: 'organization' },
];

const JURISDICTIONS = [
  { title: 'United States', value: 'US' },
  { title: 'European Union', value: 'EU' },
  { title: 'United Kingdom', value: 'GB' },
  { title: 'Canada', value: 'CA' },
  { title: 'Australia', value: 'AU' },
  { title: 'Japan', value: 'JP' },
  { title: 'Singapore', value: 'SG' },
  { title: 'Switzerland', value: 'CH' },
  { title: 'Germany', value: 'DE' },
  { title: 'France', value: 'FR' },
  { title: 'India', value: 'IN' },
  { title: 'Brazil', value: 'BR' },
  { title: 'Other (specify)', value: '__other__' },
];

const FRAMEWORKS = [
  { title: 'LangChain', value: 'langchain' },
  { title: 'CrewAI', value: 'crewai' },
  { title: 'OpenAI Agents SDK', value: 'openai' },
  { title: 'Express.js', value: 'express' },
  { title: 'FastAPI (Python)', value: 'fastapi' },
  { title: 'None / Custom', value: 'none' },
];

const SECURITY_TIERS = [
  { title: 'Routine    — Low-risk, informational tasks', value: 'routine' },
  { title: 'Standard   — Normal business operations', value: 'standard' },
  { title: 'Elevated   — Sensitive data or financial ops', value: 'elevated' },
  { title: 'Maximum    — Critical infrastructure / PII', value: 'maximum' },
];

// With --name and --jurisdiction the wizard asks nothing: the rest takes the flag or the default.
function answersFromFlags() {
  const { values } = parseArgs({
    options: {
      name: { type: 'string' },
      jurisdiction: { type: 'string' },
      'entity-type': { type: 'string' },
      framework: { type: 'string' },
      tier: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log(`Usage: dcp-init [--name <name> --jurisdiction <code>] [flags]

Creates a signed identity in .dcp/. With --name and --jurisdiction it asks nothing.

  --entity-type  ${ENTITY_TYPES.map((c) => c.value).join(', ')}
  --framework    ${FRAMEWORKS.map((c) => c.value).join(', ')}
  --tier         ${SECURITY_TIERS.map((c) => c.value).join(', ')}`);
    process.exit(0);
  }
  const choice = (flag, choices) => {
    const value = values[flag];
    if (value !== undefined && !choices.some((c) => c.value === value)) {
      throw new Error(`--${flag} must be one of: ${choices.map((c) => c.value).join(', ')}`);
    }
    return value;
  };
  if (values.name !== undefined && !values.name.trim()) throw new Error('--name is empty');
  if (values.jurisdiction !== undefined && values.jurisdiction.trim().length < 2)
    throw new Error('--jurisdiction needs a code such as ES');
  const quiet = values.name !== undefined && values.jurisdiction !== undefined;
  return {
    entityName: values.name,
    entityType: choice('entity-type', ENTITY_TYPES) ?? (quiet ? 'natural_person' : undefined),
    jurisdiction: values.jurisdiction,
    framework: choice('framework', FRAMEWORKS) ?? (quiet ? 'none' : undefined),
    securityTier: choice('tier', SECURITY_TIERS) ?? (quiet ? 'standard' : undefined),
  };
}

async function run() {
  process.exitCode = 1; // until the identity is written: also when the questions get no answer (end of the input)
  prompts.override(answersFromFlags());
  const existing = identityFiles(join(process.cwd(), '.dcp'));
  if (existing.length > 0) {
    throw new Error(
      `.dcp/ already has an identity, or part of one (${existing.join(', ')}). Move it away first: a replaced secret key cannot be recovered.`,
    );
  }

  console.log(BANNER);
  console.log(chalk.gray('  This wizard creates the signed identity of an agent and its'));
  console.log(chalk.gray('  responsible principal in .dcp/ of the current directory.\n'));

  const response = await prompts(
    [
      {
        type: 'text',
        name: 'entityName',
        message: 'Legal name of the responsible person or organization',
        validate: (v) => (v.trim().length > 0 ? true : 'A name is required'),
      },
      {
        type: 'select',
        name: 'entityType',
        message: 'It is',
        choices: ENTITY_TYPES,
      },
      {
        type: 'select',
        name: 'jurisdiction',
        message: 'Primary jurisdiction',
        choices: JURISDICTIONS,
      },
      {
        type: (prev) => (prev === '__other__' ? 'text' : null),
        name: 'jurisdictionCustom',
        message: 'Enter jurisdiction code (ISO 3166-1 alpha-2)',
        validate: (v) => (v.trim().length >= 2 ? true : 'Please enter a valid code'),
      },
      {
        type: 'select',
        name: 'framework',
        message: 'Agent framework',
        choices: FRAMEWORKS,
      },
      {
        type: 'select',
        name: 'securityTier',
        message: 'Default security tier',
        choices: SECURITY_TIERS,
        initial: 1,
      },
    ],
    {
      onCancel: () => {
        console.log(chalk.yellow('\n  Setup cancelled.\n'));
        process.exit(1);
      },
    },
  );

  const legalName = response.entityName.trim();
  const jurisdiction = (
    response.jurisdiction === '__other__' ? response.jurisdictionCustom : response.jurisdiction
  )
    .trim()
    .toUpperCase();

  const identity = await createIdentity({
    legalName,
    entityType: response.entityType,
    jurisdiction,
  });
  const { dcpDir, keysDir } = await ensureDcpDir();
  await writeFile(join(keysDir, '.gitignore'), '*\n'); // before the secret keys
  await saveIdentity(dcpDir, identity);
  await saveConfig({
    dcp_version: '2.0',
    entity_name: legalName,
    jurisdiction,
    framework: response.framework,
    default_security_tier: response.securityTier,
    session_nonce: identity.sessionNonce,
    created_at: identity.signedRpr.payload.issued_at,
  });

  console.log(chalk.green.bold('\n  ✓ Identity created and signed (Ed25519 + ML-DSA-65)\n'));
  console.log(`  ${chalk.cyan('Principal:')} ${identity.signedRpr.payload.human_id}`);
  console.log(`  ${chalk.cyan('Agent:')}     ${identity.signedPassport.payload.agent_id}\n`);
  console.log(chalk.gray('    .dcp/identity.json   signed Responsible Principal Record (RPR)'));
  console.log(chalk.gray('    .dcp/passport.json   signed Agent Passport'));
  console.log(chalk.gray('    .dcp/config.json     settings of this wizard'));
  console.log(chalk.gray('    .dcp/keys/           key files; Git ignores this folder'));
  console.log();
  console.log(chalk.white('  Next steps:'));
  console.log(
    chalk.cyan('    1.') + ' Keep .dcp/keys/*_secret.key private: they are not encrypted',
  );
  console.log(
    chalk.cyan('    2.') +
      ' Run ' +
      chalk.bold('dcp-ai demo') +
      ' to see an MCP server that signs a receipt per call',
  );
  console.log(
    chalk.cyan('    3.') +
      ' Build a bundle with @dcp-ai/sdk and sign it with ' +
      chalk.bold('dcp-ai sign') +
      '\n',
  );
  process.exitCode = 0;
}

run().catch((err) => {
  console.error(chalk.red('\n  Error: ') + err.message + '\n');
  process.exit(1);
});
