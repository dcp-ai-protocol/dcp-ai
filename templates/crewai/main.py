"""A CrewAI crew whose tools leave a signed DCP bundle for every call.

Each member has its own signed passport and keys under one responsible principal. Without OPENAI_API_KEY the
tools run directly, without CrewAI or a model; the signatures are real either way.
"""

import asyncio
import json
import os
import sys
import uuid
from datetime import datetime, timezone

from dcp_ai.providers.ed25519_provider import Ed25519Provider
from dcp_ai.providers.ml_dsa_65_provider import MlDsa65Provider
from dcp_ai.v2.bundle import BundleBuilderV2, sign_bundle_v2
from dcp_ai.v2.composite_ops import CompositeKeyInfo, composite_sign
from dcp_ai.v2.crypto_registry import AlgorithmRegistry
from dcp_ai.v2.domain_separation import DCP_CONTEXTS
from dcp_ai.v2.session_nonce import generate_session_nonce
from dcp_ai.v2.signed_payload import prepare_payload
from dcp_ai.v2.verify import verify_signed_bundle_v2

registry = AlgorithmRegistry()
registry.register_signer(Ed25519Provider())
registry.register_signer(MlDsa65Provider())

SESSION_NONCE = generate_session_nonce()
HUMAN_ID = f"rpr:{uuid.uuid4()}"
bundles = []


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def new_keys() -> tuple:
    """New Ed25519 and ML-DSA-65 keys. A real crew keeps its own."""
    pairs = ((alg, asyncio.run(registry.get_signer(alg).generate_keypair())) for alg in ("ed25519", "ml-dsa-65"))
    return tuple(CompositeKeyInfo(p["kid"], alg, p["secret_key_b64"], p["public_key_b64"]) for alg, p in pairs)


def key_entries(keys: tuple) -> list:
    return [
        {"kid": k.kid, "alg": k.alg, "public_key_b64": k.public_key_b64, "created_at": now(), "expires_at": None,
         "status": "active"}
        for k in keys
    ]


def signed(context: str, payload: dict, keys: tuple) -> dict:
    data, payload_hash = prepare_payload(payload)
    signature = asyncio.run(composite_sign(registry, DCP_CONTEXTS[context], data, *keys))
    return {"payload": payload, "payload_hash": payload_hash, "composite_sig": signature}


principal_keys = new_keys()
rpr = signed("ResponsiblePrincipal", {
    "dcp_version": "2.0", "human_id": HUMAN_ID, "session_nonce": SESSION_NONCE, "legal_name": "Example Operator",
    "entity_type": "natural_person", "jurisdiction": "ES", "liability_mode": "owner_responsible",
    "override_rights": True, "issued_at": now(), "expires_at": None, "contact": None,
    "binding_keys": key_entries(principal_keys),
}, principal_keys)


class Member:
    """A crew member: its keys and its passport."""

    def __init__(self, role: str, capabilities: list) -> None:
        self.role = role
        self.agent_id = f"agent:{role}-{uuid.uuid4()}"
        self.keys = new_keys()
        self.passport = signed("AgentPassport", {
            "dcp_version": "2.0", "agent_id": self.agent_id, "session_nonce": SESSION_NONCE,
            "keys": key_entries(self.keys), "principal_binding_reference": HUMAN_ID, "capabilities": capabilities,
            "risk_tier": "low", "created_at": now(), "status": "active",
        }, self.keys)

    def call(self, tool: str, run, impact: str = "low") -> str:
        """Sign the intent, decide, run the tool if approved, and seal the call into a signed bundle."""
        ids = {"dcp_version": "2.0", "session_nonce": SESSION_NONCE}
        parties = {"agent_id": self.agent_id, "human_id": HUMAN_ID}
        intent = {
            **ids, **parties, "intent_id": f"intent:{uuid.uuid4()}", "timestamp": now(), "action_type": "api_call",
            "target": {"channel": "api", "to": tool}, "data_classes": ["none"], "estimated_impact": impact,
            "requires_consent": impact == "high",
        }
        # Your policy goes here. This one approves low-impact calls only.
        approved = impact == "low"
        policy = {
            **ids, "intent_id": intent["intent_id"], "decision": "approve" if approved else "escalate",
            "risk_score": 100 if approved else 600, "reasons": ["low impact" if approved else "needs human approval"],
            "required_confirmation": None if approved else {"type": "human_approve", "fields": ["action_type"]},
            "applied_policy_hash": prepare_payload({"policy": "approve low impact only"})[1], "timestamp": now(),
        }
        signed_intent = signed("Intent", intent, self.keys)
        result = run() if approved else "Not run: it needs human approval."
        bundle = (
            BundleBuilderV2(SESSION_NONCE)
            .responsible_principal_record(rpr)
            .agent_passport(self.passport)
            .intent(signed_intent)
            .policy_decision(signed("PolicyDecision", policy, self.keys))
            .add_audit_entry({
                **ids, **parties, "audit_id": f"audit:{uuid.uuid4()}", "prev_hash": "GENESIS", "hash_alg": "sha256",
                "timestamp": now(), "intent_id": intent["intent_id"], "intent_hash": signed_intent["payload_hash"],
                "policy_decision": "approved" if approved else "escalated",
                "outcome": "completed" if approved else "escalated",
                "evidence": {"tool": tool, "result_ref": prepare_payload(result)[1] if approved else None},
                "pq_checkpoint_ref": None,
            })
            .build()
        )
        bundles.append(asyncio.run(sign_bundle_v2(
            bundle, registry, "human", HUMAN_ID, *principal_keys, session_expires_at=None)))
        return result


researcher = Member("researcher", ["browse", "api_call"])
writer = Member("writer", ["api_call", "file_write"])


def search_web(query: str) -> str:
    """Search the web (sample data)."""
    return researcher.call("search_web", lambda: f"Results for: {query}")


def publish(text: str) -> str:
    """Publish a text. It needs human approval, so it does not run here."""
    return writer.call("publish", lambda: f"Published: {text}", impact="medium")


def run_crew() -> None:
    from crewai import Agent, Crew, Task
    from crewai.tools import tool

    agents = [
        Agent(role="Researcher", goal="Find accurate facts", backstory="A careful analyst", tools=[tool("search_web")(search_web)]),
        Agent(role="Writer", goal="Write and publish a summary", backstory="A clear writer", tools=[tool("publish")(publish)]),
    ]
    tasks = [
        Task(description="Search the web for what DCP receipts are", expected_output="Three facts", agent=agents[0]),
        Task(description="Write one sentence about them and publish it", expected_output="One sentence", agent=agents[1]),
    ]
    print(Crew(agents=agents, tasks=tasks).kickoff())


def main() -> int:
    if os.environ.get("OPENAI_API_KEY"):
        run_crew()
    else:
        print("OPENAI_API_KEY is not set: calling the tools directly, without CrewAI or a model.")
        print(search_web("DCP receipts"))
        print(publish("A summary"))

    failed = 0
    for bundle in bundles:
        result = asyncio.run(verify_signed_bundle_v2(bundle, registry))
        entry = bundle["bundle"]["audit_entries"][0]
        print("✓" if result["verified"] else "✗", f"{entry['evidence']['tool']}: {entry['outcome']}", *result["errors"])
        failed += not result["verified"]
    with open("bundles.json", "w", encoding="utf-8") as file:
        json.dump(bundles, file, indent=2)
    print(f"{len(bundles)} signed bundle(s) in bundles.json")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
