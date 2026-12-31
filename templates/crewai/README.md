# DCP-AI + CrewAI Template

A CrewAI crew whose members sign every tool call. Each member has its own passport and keys under one responsible principal. The [CrewAI guide](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/docs/QUICKSTART_CREWAI.md) has more options.

## Quick Start

```bash
pip install -r requirements.txt
python main.py
```

Python 3.10 or later. Without `OPENAI_API_KEY` it calls the tools directly, without CrewAI or a model. With the key in your environment the crew runs, and OpenAI bills each run. The bundles are signed either way.

## What this template does

- Creates Ed25519 and ML-DSA-65 keys for the principal and for each member, and signs their records with `dcp-ai`
- Signs the intent and the policy decision of each call, runs the tool if the policy approves, and seals the call into a signed bundle
- Shows both outcomes: `search_web` runs, and `publish` is escalated, because the policy approves low-impact calls only
- Verifies every bundle, writes them to `bundles.json` and exits with 1 if one fails

The search results are sample data. A bundle proves who signed it and that nothing changed since, not that the tool told the truth.

## Make it yours

- **Your tools.** Give each one to `Member.call`, as `search_web` does, and to the crew.
- **Your policy.** It is the line `approved = impact == "low"` of `Member.call`.
- **Your keys.** The template makes new keys on every run, so nobody can recognize them later. Save the four values of each `CompositeKeyInfo` once, in a file only you can read or a key manager, and load them.

## Files

- `main.py`: the crew, its tools and the signing
- `requirements.txt`: dependencies
