# Templates

Four starter projects, one per framework. The LangChain, OpenAI and CrewAI ones sign every tool call with new keys, verify what they signed and exit with 1 if that fails; the Express one verifies the bundles it receives. None needs an API key.

The same templates ship as `npm create @dcp-ai/<name>` (`packages/create-*`), from version 2.1.0 of each package on (not published yet); the versions before it only show the flow, with placeholder keys and signatures.

## Available Templates

| Template | Language | Description |
|----------|----------|-------------|
| [express/](express/) | Node.js | API that admits only agents of principals it trusts, with `@dcp-ai/express`, and a client that shows it |
| [openai/](openai/) | Node.js | Function calling with a signed receipt per call |
| [langchain/](langchain/) | Node.js | LangChain.js v1 agent whose tools leave a signed receipt per call |
| [crewai/](crewai/) | Python | Crew whose members sign each call with their own passport and keys |

## Quick Start

From the root of the repository (each command runs in a subshell, so the next one starts from the root again):

```bash
(cd templates/langchain && npm install && npm start)
(cd templates/openai && npm install && npm start)
(cd templates/crewai && pip install -r requirements.txt && python main.py)

# Express: the API in one terminal and its client in another
(cd templates/express && npm install && npm start)
(cd templates/express && npm run client)
```

For your own MCP server, [`dcp-ai demo`](../cli/README.md#demo) creates a fifth example.

## What each call goes through

1. **Identity.** A responsible principal and an agent passport, signed with Ed25519 and ML-DSA-65
2. **Intent.** What the agent wants to do, signed before the action
3. **Policy.** Approve, escalate or block. Only an approved call runs
4. **Audit entry.** The outcome and the hashes of the arguments and the result
5. **Bundle.** All of it under one composite signature, which anyone can verify offline

The Express template is the other side: it receives a bundle and decides whether to trust it.

## See Also

- [Quick Start Guide](../docs/QUICKSTART.md)
- [API Reference](../docs/API_REFERENCE.md)
- [Migration Guide (V1 to V2)](../docs/MIGRATION_V1_V2.md)
