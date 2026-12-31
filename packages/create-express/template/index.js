// An Express API that lets in only agents whose principal it trusts. @dcp-ai/express verifies the signed bundle.
import { readFileSync } from 'node:fs';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { dcpVerify } from '@dcp-ai/express';

const app = express();
app.get('/health', (_req, res) => res.json({ status: 'ok' }));

app.use(
  '/agents',
  rateLimit({ windowMs: 60_000, limit: 60 }), // each bundle costs several signature verifications
  express.json({ limit: '64kb' }), // a bundle is about 35 KB
  (req, _res, next) => {
    delete req.headers['x-dcp-bundle']; // dcpVerify would prefer it, and the route below reads the body
    next();
  },
  dcpVerify({
    // The principals you trust and their public keys. You write this file; it never comes from a request.
    trustedPrincipals: () =>
      JSON.parse(readFileSync(new URL('trusted-principals.json', import.meta.url), 'utf8')),
  }),
);

app.post('/agents/action', (req, res) => {
  const { agentId, humanId, capabilities } = req.dcpAgent;
  // Admission says who the agent is, not that it may do this: that decision is yours. Any bundle of a trusted
  // principal gets here, also one it gave to somebody else: see "Before production" in the README.
  if (req.body.signed_bundle.bundle.policy_decision.payload.decision !== 'approve')
    return res.status(403).json({ error: 'the bundle records an action that was not approved' });
  if (!capabilities.includes('api_call'))
    return res.status(403).json({ error: 'the agent lacks the api_call capability' });
  res.json({ agent: agentId, principal: humanId });
});

const port = process.env.PORT ?? 3100;
app.listen(port, (err) => {
  if (err) throw err;
  console.log(`Listening on http://localhost:${port}`);
});
