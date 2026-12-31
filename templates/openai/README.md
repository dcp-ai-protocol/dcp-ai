# DCP-AI + OpenAI Function Calling Template

OpenAI function calling where every function call leaves a signed DCP receipt. The [OpenAI guide](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/docs/QUICKSTART_OPENAI.md) covers the Python integration and more options.

## Quick Start

```bash
npm install
npm start
```

Without `OPENAI_API_KEY` it calls the function directly, without a model. With the key in your environment, the model decides, and OpenAI bills each run. The receipts are signed either way.

## What this template does

- Creates Ed25519 and ML-DSA-65 keys, and signs a principal record and an agent passport with them
- Wraps each function with `withDcpReceipt`: it signs the intent and applies the policy before the call, and signs the receipt after it
- Verifies each receipt against the arguments and the result, and exits with 1 if one fails
- Writes the receipts to `receipts.json`

The weather is sample data. A receipt proves who signed it and that nothing changed since, not that the tool told the truth.

## Make it yours

- **Your functions.** Add each one to `functions`, wrapped with `withDcpReceipt`, and describe it in `tools`.
- **Your policy.** By default every call counts as low impact and is approved. Pass `classify` and `decide` to `withDcpReceipt` to change that ([options](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/integrations/anthropic-mcp/README.md#classification-and-policy)).
- **Your keys.** The template makes new keys on every run, so nobody can recognize them later. Create the identity once and load it:

  ```js
  // Once: save the identity, readable only by you
  writeFileSync('identity.json', JSON.stringify(identity), { flag: 'wx', mode: 0o600 });

  // Later runs: load it instead of calling createReceiptIdentity
  const identity = JSON.parse(readFileSync('identity.json', 'utf8'));
  ```

  The file holds the secret keys, unencrypted: keep it out of version control. The saved records also keep their session nonce, so DCP counts all those runs as one session.

## Files

- `index.js`: the functions and the conversation loop
- `package.json`: dependencies
