# DCP receipts and the audit requirements of WIMSE AIMS

**Status:** Informative. This page maps [`draft-ietf-wimse-aims-01`](https://datatracker.ietf.org/doc/html/draft-ietf-wimse-aims-01) (2 November 2026), read on 31/12/2026, to the receipts of [`@dcp-ai/anthropic-mcp`](../integrations/anthropic-mcp/README.md) as they are on `main`. The draft is work in progress of the IETF WIMSE working group and can change; the section numbers are those of version 01. The working group has not reviewed or endorsed this page.

AIMS describes how an AI agent is identified, authenticated and authorized with existing standards (WIMSE, SPIFFE, OAuth 2.0, Shared Signals). In its section 11 it requires audit records, and lists what each one must hold, without defining a format for them. A DCP receipt is a possible format for one kind of record: a call to a tool. It covers part of the list, not all of it.

## What section 11 asks for

| AIMS, section 11 | In a DCP receipt | Coverage |
|---|---|---|
| Authenticated agent identifier | `agent_id` in the passport, the intent and the audit entry. It is a free string, so it can be the agent's WIMSE identifier, a SPIFFE ID included. The receipt is signed with the keys of the passport | Covered if the verifier pins the keys it trusts for that agent. Without them, the receipt only proves that whoever holds its keys wrote that identifier |
| Delegated subject, when present | `human_id` and the Responsible Principal Record: the person or organization that answers for the agent | Partial. It is not the user in the `sub` claim of an access token: if the agent acts for another user, no field of the receipt says which one |
| Resource or tool | `target` in the intent and `evidence.tool` in the audit entry | Covered |
| Action requested and authorization decision | `action_type`, `data_classes` and `estimated_impact` in the intent; `decision`, `risk_score`, `reasons` and `applied_policy_hash` in the policy decision. A refused call has a receipt too. The hash identifies your own policy only if you pass it as `appliedPolicyHash` | Covered for the policy that the server applies. The decision of an OAuth authorization server is not recorded |
| Timestamp and correlation identifier | `timestamp` in the intent, the decision and the audit entry; `intent_id`, `audit_id` and `evidence.request_id`, the MCP request id | Covered inside one MCP connection. No field is defined for the identifier of a transaction that crosses services |
| Posture assessment or risk state | `risk_score`, `reasons` and `resolved_tier` | Partial. There is no field for the posture evidence itself, such as a hardware attestation |
| Remediation or revocation events and their cause | Outside the receipt: the [revocation service](../services/revocation/README.md) keeps a record of each revocation, with its `reason`. It is signed, except for an emergency revocation, which is authorized with a secret | Partial. There is no record for other remediations, such as reducing access, and DCP neither sends nor receives Shared Signals events |

The section also requires that the records be:

- **Tamper-evident.** Every receipt carries Ed25519 and ML-DSA-65 signatures and is verified offline: changing one of the signed records or the audit entry makes the verification fail. The signatures do not cover the descriptive fields beside them, such as `created_at` in `signature`, nor a member that someone adds to `bundle`: ignore any that the schema does not define. **Removing a whole receipt leaves no trace**, because each one is a bundle of its own with a single audit entry. The optional [short receipts](../integrations/anthropic-mcp/README.md#short-receipts) chain up to 100 calls to one tool in the same bundle: leaving one out from among them makes the verification fail, but an earlier receipt of the series does not show the calls that came later. In most of them the bundle itself is signed with Ed25519 alone: ask for both signatures with `hybrid` on the last call you keep. To detect that, count them, or record their hashes in an append-only log such as the reference [transparency log](../services/transparency-log/README.md).
- **Durable, and retained according to policy.** The receipt travels in the result of the call. Storing it, and for how long, is up to the deployment.

And it asks for three things that a receipt does not give by itself:

- **Reconstructing a whole task**, with the delegated authority and the intermediate calls. Each receipt describes one call, or one series of calls to the same tool, and does not point to any other. Joining them, by `agent_id`, `evidence.request_id` and time, is up to the deployment.
- **Correlating events** across agents, tools, services and models.
- **Applying a revocation without undue delay**, and not reusing a cached decision that is no longer valid. A receipt records a decision; it does not withdraw one.

## What a receipt adds

- **Who answers.** AIMS identifies the workload and the user who delegates. The Responsible Principal Record names the person or organization that is responsible for the agent, with its `legal_name`, `entity_type` and `jurisdiction`, and is signed. As with `agent_id`, the name is proven only if the verifier pins the keys that signed it.
- **Verification by a third party.** Whoever receives the receipt checks it without access to the systems that issued it.
- **Post-quantum signatures**, for records that must stand for years.

## What a receipt does not do

- It does not authenticate the agent to the tool, and does not replace a WIMSE credential or an access token (sections 9 and 10).
- An `approve` decision is not an authorization grant, and an `escalate` decision answered in the agent's own interface is not one either. AIMS leaves that decision with the authorization server (section 10.8).
- It does not prove that the tool did what its result says.
- It is not anonymous. The arguments and the result go in as hashes, and a value that is easy to guess can be found from its hash. `human_id` and `legal_name` go in clear: do not put more personal data there than you need (section 10.10).

## Using both

Give the receipt the same identifier that the agent has in your trust domain:

```typescript
import { createReceiptIdentity, verifyDcpReceipt } from '@dcp-ai/anthropic-mcp';

const identity = await createReceiptIdentity({
  agentId: 'spiffe://acme.example/agents/billing',
  humanId: 'org:acme-example',
  entityType: 'organization',
  legalName: 'Acme Example S.A.',
  jurisdiction: 'CL',
});

// `receipt` is `_meta.dcp_receipt` of a result; `trustedKeys` are the keys you already trust
const check = await verifyDcpReceipt(receipt, {
  trustedKeys,
  expectedAgentId: 'spiffe://acme.example/agents/billing',
  expectedHumanId: 'org:acme-example',
});
if (!check.verified || !check.anchored) throw new Error('receipt not accepted');
```

`createReceiptIdentity` makes new keys each time. In production, pass your own signed record and passport, and give the verifier their public keys through a channel that you trust. DCP does not read WIMSE credentials: nothing links the keys of the passport to those of the workload unless you do.
