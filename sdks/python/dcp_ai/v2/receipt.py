"""
Signed receipts for MCP tool calls, the ones of the npm package @dcp-ai/anthropic-mcp: each language verifies the
receipts of the other. ``dcp_ai.mcp`` adds them to an MCP server; this module needs no MCP package.

A receipt is an ordinary signed V2 bundle: who answers for the agent, its passport, the declared intent, the policy
decision and one audit entry with the hashes of the arguments and of the result. From a server that gives short ones
(``short_receipts``), a client that keeps the last receipt can ask for them: the server then sends only what that one
lacks, about 2 KB instead of 35, and both together are again an ordinary signed bundle, with one audit entry per call.

    held = None
    result = await client.call_tool("get_weather", arguments, meta=receipt_request(held))
    got = receipt_from(result, held)
    check = await verify_dcp_receipt(got.receipt, tool="get_weather", arguments=arguments, result=result, trusted_keys=keys)
    if check["verified"] and check["anchored"]:
        held = got
"""

from __future__ import annotations

import copy
import json
import math
import re
from dataclasses import dataclass, field
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any, Awaitable, Callable, Final, Iterable, Mapping, NamedTuple
from uuid import uuid4

from pydantic import BaseModel

from dcp_ai._verify_any import _REGISTRY
from dcp_ai.v2.bundle import BundleBuilderV2, _now_iso, sign_bundle_v2, sign_bundle_v2_classical_only
from dcp_ai.v2.canonicalize import canonicalize_v2
from dcp_ai.v2.composite_ops import CompositeKeyInfo, composite_sign
from dcp_ai.v2.crypto_registry import AlgorithmRegistry
from dcp_ai.v2.domain_separation import DCP_CONTEXTS
from dcp_ai.v2.dual_hash import sha256_hex
from dcp_ai.v2.security_tier import compute_security_tier, tier_to_checkpoint_interval
from dcp_ai.v2.session_nonce import generate_session_nonce, parse_rfc3339
from dcp_ai.v2.signed_payload import prepare_payload
from dcp_ai.v2.verify import verify_signed_bundle_v2

DCP_RECEIPT_KEY: Final = "org.dcp-ai/receipt"
"""The ``_meta`` key of short receipts, in the request and in the result, and the identifier of that MCP extension.

The request carries ``{"cursor", "hybrid"}``, both optional (see ``receipt_request``); the result, the receipt as a
presentation, ``full`` or ``incremental`` over the receipt that the cursor stands for, and the ``nextCursor`` of this
one. Without the key in the request, the result carries the whole receipt in ``_meta.dcp_receipt``.
"""

_PASSPORT_CAPABILITIES = ("browse", "api_call", "email", "calendar", "payments", "crm", "file_write", "code_exec")
_IMPACT_RISK = {"low": 200, "medium": 500, "high": 900}
_SENSITIVE = frozenset({"pii", "credentials", "financial_data", "health_data", "children_data"})

_MAX_THREAD_CALLS = 100
"""Calls per thread; the next one starts another with a full receipt. A multiple of every checkpoint interval (50, 10)."""

_MAX_CURSORS = 1000
"""Cursors of a ``ReceiptIssuer`` that a client can continue from. A forgotten one costs a full receipt, never an error. They are random, and
not in the receipt: whoever is handed a receipt must not get, or add to, the calls that follow it.

ponytail: in memory and per process, the oldest goes first; share them in a store if a restart or a load balancer
makes full receipts frequent.
"""


# -- Evidence hashes: the bytes of JavaScript's JSON.stringify, which the TypeScript package hashes --


def _js_number(value: int | float) -> str:
    try:
        value = float(value)
    except OverflowError:
        return "null"
    if not math.isfinite(value):
        return "null"
    if value == 0:
        return "0"
    sign, digit_tuple, exponent = Decimal(repr(value)).normalize().as_tuple()
    digits = "".join(map(str, digit_tuple))
    point = len(digits) + int(exponent)  # where the decimal point goes, counted from the first digit
    if 0 < point <= 21:
        text = digits.ljust(point, "0") if len(digits) <= point else f"{digits[:point]}.{digits[point:]}"
    elif -6 < point <= 0:
        text = "0." + "0" * -point + digits
    else:
        text = f"{digits[0]}{'.' if len(digits) > 1 else ''}{digits[1:]}e{point - 1:+d}"
    return "-" + text if sign else text


def _js_string(value: str) -> str:
    return re.sub("[\ud800-\udfff]", lambda m: f"\\u{ord(m[0]):04x}", json.dumps(value, ensure_ascii=False))


def _js_key_order(key: str) -> tuple[int, int, bytes]:
    # Array indexes come first and in numeric order, as in any JavaScript object; the rest by UTF-16 code unit.
    if re.fullmatch("0|[1-9][0-9]{0,9}", key) and int(key) < 2**32 - 1:
        return 0, int(key), b""
    return 1, 0, key.encode("utf-16-be", "surrogatepass")


def stable_json(value: Any) -> str:
    """The JSON text that ``hash_evidence`` hashes: keys sorted at every depth, and numbers and strings written as
    JavaScript writes them, so the TypeScript package gets the same bytes. Unlike the canonical profile it keeps any
    JSON number; an integer past 2**53 is the double that JavaScript reads."""
    if value is None or isinstance(value, bool):
        return json.dumps(value)
    if isinstance(value, (int, float)):
        return _js_number(value)
    if isinstance(value, str):
        return _js_string(value)
    if isinstance(value, (list, tuple)):
        return f"[{','.join(map(stable_json, value))}]"
    if isinstance(value, Mapping):
        items = (f"{_js_string(k)}:{stable_json(value[k])}" for k in sorted(value, key=_js_key_order))
        return f"{{{','.join(items)}}}"
    raise TypeError(f"not a JSON value: {type(value).__name__}")


def hash_evidence(value: Any) -> str:
    """``sha256:<hex>`` over ``stable_json(value)``."""
    return f"sha256:{sha256_hex(stable_json(value).encode('utf-8'))}"


def _on_wire(result: Any) -> Any:
    # Only what came on the wire: the defaults of the model were not in what the server hashed.
    return result.model_dump(by_alias=True, mode="json", exclude_unset=True) if isinstance(result, BaseModel) else result


def result_seen(result: Any) -> Any:
    """The result as the caller sees it, minus what the transport adds: ``_meta``, where the receipt itself travels,
    and ``resultType``, which MCP 2026-07-28 servers put on every result. It is what the receipt hashes.

    ``result`` is a dict with the names of the wire, or a result as an MCP client returns it (a pydantic model).
    """
    result = _on_wire(result)
    if not isinstance(result, Mapping):
        return result
    return {k: v for k, v in result.items() if k not in ("_meta", "resultType")}


# -- Identity --


@dataclass(frozen=True)
class ReceiptIdentity:
    """What a server signs its receipts with, for one session."""

    session_nonce: str
    keys: tuple[CompositeKeyInfo, CompositeKeyInfo] = field(repr=False)
    """The agent's Ed25519 and ML-DSA-65 keys, with their secret parts."""
    signed_rpr: dict[str, Any] = field(repr=False)
    signed_passport: dict[str, Any] = field(repr=False)


async def _signed(registry: AlgorithmRegistry, context: str, payload: dict[str, Any], keys: Any) -> dict[str, Any]:
    data, payload_hash = prepare_payload(payload)
    signature = await composite_sign(registry, DCP_CONTEXTS[context], data, *keys)
    return {"payload": payload, "payload_hash": payload_hash, "composite_sig": signature}


async def create_receipt_identity(
    legal_name: str,
    jurisdiction: str,
    *,
    entity_type: str = "natural_person",
    human_id: str | None = None,
    agent_id: str | None = None,
    capabilities: Iterable[str] = ("api_call",),
    risk_tier: str = "medium",
    keys: tuple[CompositeKeyInfo, CompositeKeyInfo] | None = None,
    registry: AlgorithmRegistry | None = None,
) -> ReceiptIdentity:
    """A fresh identity for a session: new Ed25519 and ML-DSA-65 keys (or ``keys``, for example those of an earlier
    session, so that whoever trusts them recognizes this one), a new session nonce, and the principal's record and the
    passport signed with them. Production deployments bring their own signed records; this is for tests and first runs.
    """
    capabilities = list(capabilities)
    unknown = [c for c in capabilities if c not in _PASSPORT_CAPABILITIES]
    if unknown:
        raise ValueError(
            f"capabilities not in the passport schema: {', '.join(unknown)} (allowed: {', '.join(_PASSPORT_CAPABILITIES)})"
        )
    registry = registry or _REGISTRY
    if keys is None:
        pairs = [(alg, await registry.get_signer(alg).generate_keypair()) for alg in ("ed25519", "ml-dsa-65")]
        classical, pq = (CompositeKeyInfo(p["kid"], alg, p["secret_key_b64"], p["public_key_b64"]) for alg, p in pairs)
        keys = (classical, pq)
    now = _now_iso()
    entries = [
        {"kid": k.kid, "alg": k.alg, "public_key_b64": k.public_key_b64, "created_at": now, "expires_at": None,
         "status": "active"}
        for k in keys
    ]
    nonce = generate_session_nonce()
    human_id = human_id or f"rpr:{uuid4()}"
    rpr = {
        "dcp_version": "2.0", "human_id": human_id, "session_nonce": nonce, "legal_name": legal_name,
        "entity_type": entity_type, "jurisdiction": jurisdiction, "liability_mode": "owner_responsible",
        "override_rights": True, "issued_at": now, "expires_at": None, "contact": None, "binding_keys": entries,
    }
    passport = {
        "dcp_version": "2.0", "agent_id": agent_id or f"agent:{uuid4()}", "session_nonce": nonce, "keys": entries,
        "principal_binding_reference": human_id, "capabilities": capabilities, "risk_tier": risk_tier,
        "created_at": now, "status": "active",
    }
    return ReceiptIdentity(
        nonce,
        keys,
        await _signed(registry, "ResponsiblePrincipal", rpr, keys),
        await _signed(registry, "AgentPassport", passport, keys),
    )


# -- Issuing --


def default_policy(intent: Mapping[str, Any]) -> dict[str, Any]:
    """Risk is the impact's score (low 200, medium 500, high 900) plus 150 per sensitive data class, capped at 1000;
    below 500 approve, below 800 escalate, else block."""
    sensitive = sum(d in _SENSITIVE for d in intent["data_classes"])
    risk = min(1000, _IMPACT_RISK[intent["estimated_impact"]] + 150 * sensitive)
    if risk >= 800:
        return {"decision": "block", "risk_score": risk, "reasons": ["risk_score >= 800"]}
    if risk >= 500:
        return {"decision": "escalate", "risk_score": risk, "reasons": ["risk_score >= 500: human confirmation required"]}
    return {"decision": "approve", "risk_score": risk, "reasons": ["risk_score < 500"]}


# The hash of the TypeScript package's defaultPolicy, which has the same rules.
_DEFAULT_POLICY_HASH = "sha256:" + sha256_hex(
    b"dcp-ai/anthropic-mcp defaultPolicy v1: impact 200/500/900 + 150 per sensitive class; "
    b"approve < 500, escalate < 800, block >= 800"
)


@dataclass
class _Thread:
    """Calls to one tool that share a signed intent and policy decision, because they declare and get the same ones."""

    key: str
    intent: dict[str, Any]
    policy: dict[str, Any]
    entries: list[dict[str, Any]] = field(default_factory=list)
    calls: int = 1  # the ones that joined, those that are still running too
    head: str = "GENESIS"  # the hash of the last entry, for the prev_hash of the next


def bundle_hash(signed_bundle: Mapping[str, Any]) -> str:
    """``sha256:<hex>`` over the canonical form of a signed bundle, as ``computeBundleHash`` of the TypeScript SDK."""
    return f"sha256:{sha256_hex(canonicalize_v2(signed_bundle).encode('utf-8'))}"


class ReceiptIssuer:
    """Decides on each tool call, runs it if approved and signs its receipt.

    ``classify(tool, arguments)`` maps a call onto an intent. It returns any of ``action_type`` (default ``api_call``),
    ``channel`` (``api``), ``data_classes`` (``["none"]``), ``estimated_impact`` (``low``) and ``requires_consent``
    (whether the impact is ``high``). ``decide(intent)`` returns ``decision`` (``approve``, ``escalate`` or ``block``),
    ``risk_score`` (an integer from 0 to 1000) and ``reasons``; the default is ``default_policy``.
    ``applied_policy_hash``, the hash of the policy behind it, is required with your own ``decide``.

    With ``short_receipts``, a client that asks for a short receipt gets it under ``DCP_RECEIPT_KEY``, and that result has
    no ``_meta.dcp_receipt``: leave it off in a server that keeps the receipts it returns.
    """

    def __init__(
        self,
        identity: ReceiptIdentity,
        *,
        classify: Callable[[str, dict[str, Any]], Mapping[str, Any]] | None = None,
        decide: Callable[[dict[str, Any]], Mapping[str, Any]] = default_policy,
        applied_policy_hash: str | None = None,
        short_receipts: bool = False,
        registry: AlgorithmRegistry | None = None,
    ) -> None:
        if applied_policy_hash is None:
            # The receipt is evidence: it must not name the default policy when another one decided.
            if decide is not default_policy:
                raise ValueError("applied_policy_hash is required with your own decide: the hash of the policy it applies")
            applied_policy_hash = _DEFAULT_POLICY_HASH
        if not re.fullmatch("sha256:[0-9a-f]{64}", applied_policy_hash):
            raise ValueError("applied_policy_hash must be sha256:<64 hex digits>")
        self._identity = identity
        self._classify = classify or (lambda tool, arguments: {})
        self._decide = decide
        self._policy_hash = applied_policy_hash
        self._short_receipts = short_receipts
        self._registry = registry or _REGISTRY
        self._cursors: dict[str, tuple[_Thread, int, str]] = {}  # with the entries and the hash of that receipt

    async def call(
        self,
        tool: str,
        arguments: dict[str, Any],
        run: Callable[[], Awaitable[dict[str, Any]]],
        *,
        request_meta: Mapping[str, Any] | None = None,
        request_id: str | int | None = None,
    ) -> dict[str, Any]:
        """The result of a call, with its receipt in ``_meta``. Results are dicts with the names of the wire.

        The intent is signed and the policy decides before ``run()``. An approved call runs, and its outcome is
        ``completed``, or ``failed`` when the result has ``isError``. A call that is escalated or blocked does not run
        and gets an ``isError`` result instead, so the refusal is evidence too. A result with the ``resultType``
        ``input_required`` goes back as it is: the client calls again with the input, and that call gets the receipt. What
        ``run()`` raises goes through, without a receipt.

        With ``short_receipts``, when ``request_meta`` (the ``_meta`` of the request) has ``DCP_RECEIPT_KEY``, the receipt
        goes under that key. If it has the cursor of an earlier one and the new call declares the same intent and gets the
        same verdict, the call is one more audit entry of that bundle, and only the new entries, the manifest and its
        signature travel. That signature is Ed25519 alone except every ``tier_to_checkpoint_interval`` calls, or when the
        request asks for ``hybrid``. The elevated and maximum tiers and an agent with ``risk_tier`` ``high`` need both
        signatures in every call: they always get a full receipt.
        """
        identity = self._identity
        now = _now_iso()
        arguments_seen = copy.deepcopy(arguments)  # a tool that rewrites its input must not change what is attested
        ids = {"dcp_version": "2.0", "session_nonce": identity.session_nonce}
        human_id = identity.signed_rpr["payload"]["human_id"]
        parties = {"agent_id": identity.signed_passport["payload"]["agent_id"], "human_id": human_id}
        # None is a missing value, as it is for the TypeScript package.
        call_class = {k: v for k, v in (self._classify(tool, arguments) or {}).items() if v is not None}
        impact = call_class.get("estimated_impact", "low")
        declared = {
            **ids,
            **parties,
            "action_type": call_class.get("action_type", "api_call"),
            "target": {"channel": call_class.get("channel", "api"), "to": tool},
            "data_classes": list(call_class.get("data_classes", ["none"])),
            "estimated_impact": impact,
            "requires_consent": call_class.get("requires_consent", impact == "high"),
        }
        draft = {**declared, "intent_id": f"intent:{uuid4()}", "timestamp": now}
        verdict = dict(self._decide(draft))
        decision, reasons = verdict["decision"], list(verdict["reasons"])
        approved = decision == "approve"
        tier = compute_security_tier(draft, {"risk_score": verdict["risk_score"]})

        request = (request_meta or {}).get(DCP_RECEIPT_KEY) if self._short_receipts else None
        if not isinstance(request, Mapping):
            request = None
        key = stable_json([declared, verdict, tier])
        # The client chooses the request id and the name of the tool, and what the operator's functions echo: they must
        # not decide how much is kept.
        bounded = len(key) <= 4096 and len(tool) + len(str(request_id)) <= 256
        # Every how many calls both signatures are needed: a verifier asks for them too when the passport says ``high``.
        single = not bounded or identity.signed_passport["payload"]["risk_tier"] == "high"
        interval = 1 if single else tier_to_checkpoint_interval(tier)
        cursor = request.get("cursor") if request is not None else None
        named = self._cursors.get(cursor) if interval > 1 and isinstance(cursor, str) else None
        base = named if named and named[0].key == key and named[0].calls < _MAX_THREAD_CALLS else None
        if base is not None:
            thread = base[0]
            thread.calls += 1
        else:
            policy = {
                **ids,
                "intent_id": draft["intent_id"],
                "decision": decision,
                "risk_score": verdict["risk_score"],
                "reasons": reasons,
                "required_confirmation": None
                if approved
                else {"type": "human_approve", "fields": ["action_type", "target", "estimated_impact"]},
                "applied_policy_hash": self._policy_hash,
                "timestamp": now,
                "resolved_tier": tier,
            }
            thread = _Thread(
                key,
                await _signed(self._registry, "Intent", {**draft, "security_tier": tier}, identity.keys),
                await _signed(self._registry, "PolicyDecision", policy, identity.keys),
            )

        if approved:
            ended = False
            try:
                returned = await run()
                ended = returned.get("resultType") != "input_required"
            finally:
                if not ended:
                    thread.calls -= 1  # it adds no entry
            if not ended:
                return returned
            if returned.get("resultType", "complete") == "complete" and returned.get("content") is None:
                returned = {**returned, "content": []}  # MCP requires it, and clients add it
            outcome = "failed" if returned.get("isError") is True else "completed"
        else:
            outcome = "blocked" if decision == "block" else "escalated"
            text = f"DCP policy {outcome} the call to {tool}: {'; '.join(reasons)}"
            returned = {"content": [{"type": "text", "text": text}], "isError": True}
        result = result_seen(returned)

        # From here to the copy of the entries nothing awaits, so calls that run at the same time still form one chain.
        entry = {
            **ids,
            **parties,
            "audit_id": f"audit:{uuid4()}",
            "prev_hash": thread.head,
            "hash_alg": "sha256",
            "timestamp": _now_iso(),
            "intent_id": thread.intent["payload"]["intent_id"],
            "intent_hash": thread.intent["payload_hash"],
            "policy_decision": "approved" if approved else outcome,
            "outcome": outcome,
            "evidence": {
                "tool": tool,
                "result_ref": hash_evidence(result) if approved else None,
                "evidence_hash": hash_evidence({"arguments": arguments_seen, "result": result}),
                **({} if request_id is None else {"request_id": str(request_id)}),
            },
            "pq_checkpoint_ref": None,
        }
        # The hash first: an entry that has no canonical form must not spoil the thread.
        thread.head = f"sha256:{sha256_hex(canonicalize_v2(entry).encode('utf-8'))}"
        thread.entries.append(entry)
        entries = list(thread.entries)

        bundle = (
            BundleBuilderV2(identity.session_nonce)
            .responsible_principal_record(identity.signed_rpr)
            .agent_passport(identity.signed_passport)
            .intent(thread.intent)
            .policy_decision(thread.policy)
            .add_audit_entries(entries)
            .build()
        )
        # A receipt is verified later, offline, so it carries no session expiry.
        hybrid = base is None or request.get("hybrid") is True or len(entries) % interval == 0
        sign = sign_bundle_v2 if hybrid else sign_bundle_v2_classical_only
        keys = identity.keys if hybrid else identity.keys[:1]
        receipt = await sign(bundle, self._registry, "human", human_id, *keys, session_expires_at=None)

        meta = dict(returned.get("_meta") or {})
        if request is None:
            meta["dcp_receipt"] = receipt
        else:
            if base is None:
                presented: dict[str, Any] = {"mode": "full", "bundle": receipt}
            else:
                presented = {
                    "mode": "incremental",
                    "base_bundle_hash": base[2],
                    "delta": {
                        "new_audit_entries": entries[base[1]:],
                        "updated_manifest": receipt["bundle"]["manifest"],
                        "signature": receipt["signature"],
                    },
                }
            if interval > 1:
                if len(self._cursors) >= _MAX_CURSORS:
                    del self._cursors[next(iter(self._cursors))]
                presented["nextCursor"] = str(uuid4())
                self._cursors[presented["nextCursor"]] = (thread, len(entries), bundle_hash(receipt))
            meta[DCP_RECEIPT_KEY] = presented
        return {**returned, "_meta": meta}


# -- The caller's side --


class HeldReceipt(NamedTuple):
    """What a client keeps of the last call to a tool, to ask for a short receipt in the next one."""

    receipt: dict[str, Any]
    """A signed bundle like any other: verify it, store it, hand it on."""
    cursor: str | None = None
    """Where the server continues from. Keep it to yourself: whoever has it can get, and add to, the calls that follow."""


def receipt_request(held: HeldReceipt | None = None, *, hybrid: bool = False) -> dict[str, Any]:
    """The ``_meta`` of a ``tools/call`` request that asks for a short receipt.

    ``held`` is what ``receipt_from`` gave for the last call to this tool whose receipt verified, if there is one: the
    server sends only what that receipt lacks. ``hybrid`` asks for the ML-DSA-65 signature on this call too: use it on
    the last call, or on every one under a policy that requires both signatures.
    """
    return {
        DCP_RECEIPT_KEY: {
            **({"cursor": held.cursor} if held is not None and held.cursor else {}),
            **({"hybrid": True} if hybrid else {}),
        }
    }


def receipt_from(result: Any, held: HeldReceipt | None = None) -> HeldReceipt:
    """The receipt in the ``_meta`` of a tool result (a dict, or what an MCP client returns), as a signed bundle.

    ``held`` is what the request was made with; its audit entries come first, as the caller holds them, and the entry
    of this call is the last one. It only puts the parts together: check the receipt with ``verify_dcp_receipt``.
    ValueError when there is none or it does not follow ``held``.
    """
    meta = getattr(result, "meta", None) if isinstance(result, BaseModel) else result.get("_meta")
    meta = meta if isinstance(meta, Mapping) else {}
    presented = meta.get(DCP_RECEIPT_KEY)
    if presented is None and isinstance(meta.get("dcp_receipt"), Mapping):
        return HeldReceipt(dict(meta["dcp_receipt"]))  # a server without short receipts
    if not isinstance(presented, Mapping):
        raise ValueError("the result carries no DCP receipt")
    cursor = presented.get("nextCursor") if isinstance(presented.get("nextCursor"), str) else None
    if presented.get("mode") == "full":
        if not isinstance(presented.get("bundle"), Mapping):
            raise ValueError("the receipt carries no bundle")
        return HeldReceipt(dict(presented["bundle"]), cursor)
    if presented.get("mode") != "incremental":
        raise ValueError(f"unsupported receipt mode: {presented.get('mode')!r}")
    if held is None or presented.get("base_bundle_hash") != bundle_hash(held.receipt):
        raise ValueError("the receipt does not follow the one held")
    delta = presented.get("delta")
    if not isinstance(delta, Mapping) or not isinstance(delta.get("new_audit_entries"), list) or not delta["new_audit_entries"]:
        raise ValueError("the receipt adds no audit entry")
    bundle = {
        **held.receipt["bundle"],
        "manifest": delta.get("updated_manifest"),
        "audit_entries": [*held.receipt["bundle"]["audit_entries"], *delta["new_audit_entries"]],
    }
    return HeldReceipt({"bundle": bundle, "signature": delta.get("signature")}, cursor)


_NOT_GIVEN: Final[Any] = object()


async def verify_dcp_receipt(
    receipt: Any,
    *,
    tool: str | None = None,
    request_id: str | int | None = None,
    arguments: Any = _NOT_GIVEN,
    result: Any = _NOT_GIVEN,
    trusted_keys: Iterable[Mapping[str, Any]] | None = None,
    expected_agent_id: str | None = None,
    expected_human_id: str | None = None,
    policy: Any = None,
    now_ms: int | None = None,
    registry: AlgorithmRegistry | None = None,
) -> dict[str, Any]:
    """Verify a receipt: ``verify_signed_bundle_v2`` under ``policy`` at ``now_ms`` and, when asked, that its last audit entry, the
    one of the call, names ``tool`` and ``request_id`` and has the hash of ``arguments`` and ``result``.

    ``arguments`` (``{}`` for a call without any) and ``result`` go together; ``result`` is what the caller received.
    ``trusted_keys`` are the key entries that the caller already trusts for this agent and its principal, from a
    registry or a pinned passport: every key that verified a signature of the receipt must be among them, with the same
    ``kid``, ``alg`` and ``public_key_b64``, and active and unexpired there. Without them a receipt is only
    self-consistent: signed with the keys that it lists itself.

    Returns the verifier's result, with these errors added and ``anchored``: whether the receipt verified with trusted
    keys only.
    """
    checked = await verify_signed_bundle_v2(receipt, registry or _REGISTRY, policy, now_ms=now_ms)
    if not checked["verified"]:
        return {**checked, "anchored": False}  # its parts may have any shape
    bundle, errors = receipt["bundle"], list(checked["errors"])
    if not bundle["audit_entries"]:
        return {**checked, "verified": False, "errors": [*errors, "a receipt carries an audit entry"], "anchored": False}
    for name, found, expected in (
        ("agent", bundle["agent_passport"]["payload"]["agent_id"], expected_agent_id),
        ("principal", bundle["responsible_principal_record"]["payload"]["human_id"], expected_human_id),
    ):
        if expected is not None and found != expected:
            errors.append(f"receipt is from {name} {found}, expected {expected}")
    anchor_errors = [] if trusted_keys is None else _anchor_errors(checked["details"], list(trusted_keys), now_ms)
    errors += anchor_errors

    evidence = bundle["audit_entries"][-1]["evidence"]
    if tool is not None and evidence.get("tool") != tool:
        errors.append(f"receipt names tool {evidence.get('tool')}, expected {tool}")
    if request_id is not None and evidence.get("request_id") != str(request_id):
        errors.append(f"receipt is for request {evidence.get('request_id')}, expected {request_id}")
    if (arguments is _NOT_GIVEN) != (result is _NOT_GIVEN):
        errors.append("arguments and result must be given together to check the evidence_hash")
    elif arguments is not _NOT_GIVEN:
        result = _on_wire(result)
        seen = [result_seen(result)]
        if isinstance(result, Mapping) and "resultType" in result:
            # 2.2.0 and earlier of the TypeScript package hashed the one that a tool gave itself.
            seen.append({**seen[0], "resultType": result["resultType"]})
        if evidence.get("evidence_hash") not in [hash_evidence({"arguments": arguments, "result": r}) for r in seen]:
            errors.append("evidence_hash does not match the given arguments and result")
    return {
        **checked,
        "verified": not errors,
        "errors": errors,
        "anchored": trusted_keys is not None and not anchor_errors,
    }


def _anchor_errors(details: Mapping[str, Any], trusted: list[Mapping[str, Any]], now_ms: int | None) -> list[str]:
    """Why the keys that verified the receipt's signatures are not all trusted ones."""
    errors = []
    now = datetime.now(timezone.utc) if now_ms is None else datetime.fromtimestamp(now_ms / 1000, timezone.utc)
    for used in details["signer_keys"]:
        if not used["verified"]:
            continue  # a component that the policy does not need, and that proves nothing
        where = f"{used['signature']}.{used['component']}: key {used['kid']}"
        same = [t for t in trusted if all(t.get(k) == used[k] for k in ("kid", "alg", "public_key_b64"))]
        if not same:
            errors.append(f"{where} is not among the trusted keys")
        for key in same:
            expires_at = key.get("expires_at")
            expires = parse_rfc3339(expires_at) if expires_at is not None else None
            if key.get("status") != "active":
                errors.append(f"{where} is {key.get('status')} in the trusted keys")
            elif expires_at is not None and (expires is None or expires < now):
                errors.append(f"{where} has expired in the trusted keys, or its expires_at is not valid")
    return errors
