# DCP-AI + Express API Server Template

An Express API that lets in only agents whose principal it trusts, and a client that shows it. [`@dcp-ai/express`](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/integrations/express/README.md) verifies the signed bundle of each request; the [Express guide](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/docs/QUICKSTART_EXPRESS.md) has more options.

## Quick Start

```bash
npm install
npm start          # the API, on http://localhost:3100
npm run client     # in another terminal
```

The client calls the API three times and exits with 1 if an answer is not the expected one:

```
✓ a trusted principal: 200 …
✓ the same bundle, altered: 403 …
✓ an unknown principal: 403 …
```

## What this template does

- `/agents/*` takes a signed bundle in the body. The middleware checks its schema, hashes, signatures and audit chain, and that the keys of its principal are in `trusted-principals.json`
- The rate limit comes first: verifying a bundle costs several signatures
- `/agents/action` answers with the agent and its principal, after checking that the passport has the `api_call` capability. Replace it with your own action and your own authorization
- `/health` is open to everybody

The client writes `trusted-principals.json` so that the example runs by itself, and removes it at the end; it never replaces one that exists. In production the operator of the API writes that file, with keys received through a channel they trust, and it never comes from a request. Without the file the API answers 503.

## Before production

A bundle works here like a password that others may hold. Any bundle of a trusted principal is accepted, including the receipt of another action that it gave to somebody else, and the API does not remember the bundles it has seen. The template only refuses those whose policy decision is not `approve`. To close this:

- Accept only bundles made for your API: set `verifierPolicy.require_audience_binding` and `verifier_id`, and have the agents sign with that `intended_verifier` ([how](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/integrations/express/README.md#what-verified-means))
- Limit how long a bundle lasts and reject repeated `audit_id` values
- Use HTTPS

## Files

- `index.js`: the API
- `client.js`: the trusted, altered and unknown calls
- `package.json`: dependencies
