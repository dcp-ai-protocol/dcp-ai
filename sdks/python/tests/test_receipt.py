"""Signed receipts for MCP tool calls (dcp_ai.v2.receipt, dcp_ai.mcp)."""

from __future__ import annotations

import asyncio
import copy
import json
from pathlib import Path

import pytest
from mcp.client.client import Client
from mcp.server.mcpserver import MCPServer
from mcp.shared.exceptions import MCPError
from mcp.types import CallToolResult

from dcp_ai.mcp import DcpReceipts
from dcp_ai.v2 import receipt as receipts
from dcp_ai.v2.receipt import (
    DCP_RECEIPT_KEY,
    ReceiptIssuer,
    create_receipt_identity,
    receipt_from,
    receipt_request,
    stable_json,
    verify_dcp_receipt,
)
from dcp_ai.v2.session_nonce import rfc3339_epoch_ms
from dcp_ai.v2.verify import DEFAULT_VERIFIER_POLICY

VECTORS = json.loads(
    (Path(__file__).parents[3] / "tests/interop/v2/mcp_receipt_vectors.json").read_text(encoding="utf-8")
)
STRICT = {**DEFAULT_VERIFIER_POLICY, "default_mode": "hybrid_required", "risk_overrides": None}


@pytest.fixture(scope="module")
def identity():
    return asyncio.run(create_receipt_identity("Test Operator", "ES"))


def trusted(identity):
    return identity.signed_rpr["payload"]["binding_keys"]


class Caller:
    """Calls the tool of an issuer as a client over the wire: what it sends and gets is JSON."""

    def __init__(self, identity, **options):
        self.issuer = ReceiptIssuer(identity, **options)
        self.keys = trusted(identity)

    async def __call__(self, n, held=None, *, wait=0.0, hybrid=False):
        async def run():
            await asyncio.sleep(wait)
            return {"content": [{"type": "text", "text": f"result {n}"}]}

        meta = receipt_request(held, hybrid=hybrid)
        result = json.loads(json.dumps(await self.issuer.call("count", {"n": n}, run, request_meta=meta, request_id=n)))
        got = receipt_from(result, held)
        checked = await verify_dcp_receipt(
            got.receipt, tool="count", request_id=n, arguments={"n": n}, result=result, trusted_keys=self.keys
        )
        assert checked["errors"] == []
        assert checked["verified"] and checked["anchored"]
        return got, result["_meta"][DCP_RECEIPT_KEY]


def request_ids(held):
    return [e["evidence"]["request_id"] for e in held.receipt["bundle"]["audit_entries"]]


@pytest.mark.parametrize("vector", VECTORS["evidence"], ids=lambda v: v["json"][:20])
def test_evidence_is_hashed_over_the_text_that_javascript_writes(vector):
    assert stable_json(json.loads(vector["json"])) == vector["stable"]


@pytest.mark.parametrize("series", VECTORS["series"], ids=lambda s: s["producer"])
def test_receipts_of_both_producers_verify(series):
    now = rfc3339_epoch_ms(VECTORS["verification_time"])

    async def main():
        held = None
        for i, call in enumerate(series["calls"]):
            assert receipt_request(held, hybrid=i == 2) == call["request_meta"]
            held = receipt_from(call["result"], held)
            receipt = held.receipt
            assert len(receipt["bundle"]["audit_entries"]) == i + 1
            evidence = {"tool": "quote", "request_id": i, "arguments": call["arguments"], "result": call["result"]}
            checked = await verify_dcp_receipt(receipt, **evidence, trusted_keys=series["trusted_keys"], now_ms=now)
            assert checked["errors"] == [] and checked["anchored"]
            strict = await verify_dcp_receipt(receipt, policy=STRICT, now_ms=now)
            assert strict["verified"] is call["hybrid"]

    asyncio.run(main())


def test_short_receipts_carry_only_what_the_client_lacks(identity):
    async def main():
        call, held = Caller(identity), None
        for n in range(1, 21):
            held, sent = await call(n, held, hybrid=n == 15)
            assert sent["mode"] == ("full" if n == 1 else "incremental")
            assert request_ids(held) == [str(i) for i in range(1, n + 1)]
            hybrid = held.receipt["signature"]["composite_sig"]["pq"] is not None
            assert hybrid is (n in (1, 10, 15, 20))  # standard tier: every tenth, and when asked
            assert n == 1 or len(json.dumps(sent)) < (7_000 if hybrid else 2_400)

    asyncio.run(main())


def test_calls_at_the_same_time_form_one_chain(identity):
    async def main():
        call = Caller(identity)
        held, _ = await call(1)
        answers = await asyncio.gather(call(2, held, wait=0.04), call(3, held), call(4, held, wait=0.02))
        longest = max((r for r, _ in answers), key=lambda r: len(request_ids(r)))
        assert request_ids(longest) == ["1", "3", "4", "2"]
        # A receipt that never arrived does no harm: the next one brings its entry.
        assert request_ids((await call(5, held))[0]) == ["1", "3", "4", "2", "5"]

    asyncio.run(main())


def test_a_full_receipt_when_the_call_cannot_continue(identity, monkeypatch):
    monkeypatch.setattr(receipts, "_MAX_THREAD_ENTRIES", 3)
    monkeypatch.setattr(receipts, "_MAX_CURSORS", 4)
    risk = 200

    def decide(intent):
        return {"decision": "approve", "risk_score": risk, "reasons": ["test"]}

    async def main():
        nonlocal risk
        call = Caller(identity, classify=lambda tool, a: {"channel": "web" if a["n"] == 2 else "api"}, decide=decide)
        first, _ = await call(1)
        assert (await call(2, first))[1]["mode"] == "full"  # another intent
        assert (await call(3, first))[1]["mode"] == "incremental"
        risk = 201
        assert (await call(4, first))[1]["mode"] == "full"  # another verdict
        assert (await Caller(identity)(5, first))[1]["mode"] == "full"  # another server, or this one after a restart
        risk = 200
        third, _ = await call(6, first)
        assert request_ids(third) == ["1", "3", "6"]
        assert request_ids((await call(7, third))[0]) == ["7"]  # the thread is full
        old, _ = await call(8)
        assert (await call(11, old))[1]["mode"] == "incremental"
        for n in range(12, 16):
            await call(n)
        assert (await call(16, old))[1]["mode"] == "full"  # the oldest cursors are forgotten
        risk = 500  # elevated: always a full receipt with its own intent
        elevated, _ = await call(9)
        assert elevated.cursor is None
        again, sent = await call(10, elevated)
        assert sent["mode"] == "full" and request_ids(again) == ["10"]

    asyncio.run(main())


def test_changed_receipts_are_rejected(identity):
    async def main():
        call = Caller(identity)
        first, _ = await call(1)
        second, sent = await call(2, first)

        def fold(change, held=first):
            presented, held = copy.deepcopy(sent), copy.deepcopy(held)
            change(presented["delta"], held.receipt)
            presented["base_bundle_hash"] = receipts.bundle_hash(held.receipt)
            return receipt_from({"_meta": {DCP_RECEIPT_KEY: presented}}, held).receipt

        async def errors(change):
            return (await verify_dcp_receipt(fold(change)))["errors"]

        assert await errors(lambda delta, held: None) == []
        assert await errors(lambda delta, held: delta["new_audit_entries"][0].update(outcome="blocked"))
        assert await errors(lambda delta, held: delta["updated_manifest"].update(audit_count=1))
        assert await errors(lambda delta, held: delta.update(signature=first.receipt["signature"]))
        assert await errors(lambda delta, held: held["bundle"]["audit_entries"].clear())
        assert await errors(lambda delta, held: held["bundle"]["audit_entries"][0]["evidence"].update(tool="other"))

        for result, held, message in (
            ({"_meta": {DCP_RECEIPT_KEY: sent}}, second, "does not follow"),
            ({"_meta": {DCP_RECEIPT_KEY: sent}}, None, "does not follow"),
            ({"_meta": {DCP_RECEIPT_KEY: {**sent, "delta": {}}}}, first, "adds no audit entry"),
            ({"_meta": {DCP_RECEIPT_KEY: {"mode": "reference"}}}, first, "unsupported"),
            ({"content": []}, None, "no DCP receipt"),
        ):
            with pytest.raises(ValueError, match=message):
                receipt_from(result, held)

    asyncio.run(main())


def test_whoever_is_handed_a_receipt_cannot_go_on_with_it(identity):
    async def main():
        call = Caller(identity)
        (receipt, cursor), _ = await call(1)
        assert cursor not in json.dumps(receipt)
        for guess in (receipts.bundle_hash(receipt), receipt["bundle"]["audit_entries"][0]["audit_id"], "", None, {}):
            assert (await call(2, receipts.HeldReceipt(receipt, guess)))[1]["mode"] == "full"

    asyncio.run(main())


def test_what_a_receipt_is_checked_against(identity):
    async def main():
        receipt = (await Caller(identity)(1))[0].receipt
        result = {"content": [{"type": "text", "text": "result 1"}], "_meta": {"x": 1}, "resultType": "complete"}
        stranger = trusted(await create_receipt_identity("Somebody Else", "ES"))
        keys = trusted(identity)
        human_id = identity.signed_rpr["payload"]["human_id"]
        for options, error in (
            ({"arguments": {"n": 1}, "result": result, "expected_human_id": human_id}, None),
            ({"arguments": {"n": 2}, "result": result}, "evidence_hash"),
            ({"arguments": {"n": 1}, "result": {"content": []}}, "evidence_hash"),
            ({"arguments": {"n": 1}}, "together"),
            ({"tool": "other"}, "names tool count"),
            ({"request_id": 2}, "for request 1"),
            ({"expected_agent_id": "agent:other"}, "from agent"),
            ({"expected_human_id": "rpr:other"}, "from principal"),
            ({"trusted_keys": stranger}, "not among the trusted keys"),
            ({"trusted_keys": keys[:1]}, "not among the trusted keys"),
            ({"trusted_keys": []}, "not among the trusted keys"),
            ({"trusted_keys": [{**k, "status": "revoked"} for k in keys]}, "is revoked"),
            ({"trusted_keys": [{**k, "expires_at": "2020-01-01T00:00:00Z"} for k in keys]}, "has expired"),
        ):
            checked = await verify_dcp_receipt(receipt, **options)
            assert checked["verified"] is (error is None), options
            assert error is None or any(error in e for e in checked["errors"]), checked["errors"]
            assert checked["anchored"] is False
        for not_a_receipt in (None, {}, {"bundle": None}, []):
            assert (await verify_dcp_receipt(not_a_receipt, trusted_keys=keys))["verified"] is False

    asyncio.run(main())


def test_an_entry_without_canonical_form_does_not_spoil_the_thread(identity):
    async def main():
        call = Caller(identity)
        first, _ = await call(1)

        async def run():
            return {"content": []}

        with pytest.raises(UnicodeEncodeError):
            await call.issuer.call("count", {}, run, request_meta=receipt_request(first), request_id="\ud800")
        assert request_ids((await call(2, first))[0]) == ["1", "2"]

    asyncio.run(main())


def test_what_the_evidence_covers(identity):
    async def main():
        issuer = ReceiptIssuer(identity)
        arguments = {"n": 1}

        async def rewrites_its_input():
            arguments["n"] = 2
            return {"content": []}

        result = await issuer.call("count", arguments, rewrites_its_input)
        # As an MCP client returns it: the model adds isError and resultType, which were not on the wire.
        parsed = CallToolResult.model_validate(result)
        for seen in (result, parsed):
            checked = await verify_dcp_receipt(receipt_from(seen).receipt, arguments={"n": 1}, result=seen)
            assert checked["errors"] == []

        async def asks_for_input():
            return {"resultType": "input_required", "inputRequests": {}}

        # The call has not ended, so there is no receipt yet.
        assert await issuer.call("count", {}, asks_for_input) == await asks_for_input()

    asyncio.run(main())


def test_configuration_errors(identity):
    with pytest.raises(ValueError, match="applied_policy_hash"):
        ReceiptIssuer(identity, applied_policy_hash="sha256:x")
    with pytest.raises(ValueError, match="fly"):
        asyncio.run(create_receipt_identity("Test Operator", "ES", capabilities=["fly"]))
    assert identity.keys[0].secret_key_b64 not in repr(identity)


@pytest.mark.parametrize("mode", ["auto", "legacy"])
def test_an_mcp_server_with_the_extension(identity, mode):
    server = MCPServer(
        "test",
        extensions=[
            DcpReceipts(identity, classify=lambda tool, _: {"estimated_impact": "high"} if tool == "delete" else {})
        ],
    )
    ran = []

    @server.tool()
    def add(a: int, b: float) -> float:
        return a + b

    @server.tool()
    def fail() -> str:
        raise ValueError("secret detail")

    @server.tool()
    def refuse() -> str:
        raise MCPError(code=-32001, message="not a result")

    @server.tool()
    def delete() -> str:
        ran.append(True)
        return "deleted"

    async def main():
        async with Client(server, mode=mode) as client:
            if mode == "auto":  # not every 2.x announces extensions in the older handshake
                assert client.server_capabilities.extensions == {DCP_RECEIPT_KEY: {}}
            held = None
            for tool, arguments, outcome, entries in (
                ("add", {"a": 1, "b": 2.5}, "completed", 1),
                ("add", {"a": 1, "b": 3.0}, "completed", 2),
                ("fail", {}, "failed", 1),
                ("delete", {}, "blocked", 1),
                ("unknown", {}, "failed", 1),
            ):
                result = await client.call_tool(tool, arguments, meta=receipt_request(held))
                got = receipt_from(result, held)
                receipt = got.receipt
                checked = await verify_dcp_receipt(
                    receipt, tool=tool, arguments=arguments, result=result, trusted_keys=trusted(identity)
                )
                assert checked["errors"] == [] and checked["anchored"]
                assert result.is_error is (outcome != "completed")
                assert receipt["bundle"]["audit_entries"][-1]["outcome"] == outcome
                assert len(receipt["bundle"]["audit_entries"]) == entries
                held = got if tool == "add" else held
            with pytest.raises(MCPError, match="not a result"):
                await client.call_tool("refuse", {})
            # A client that does not ask gets the whole receipt where the TypeScript package puts it.
            result = await client.call_tool("add", {"a": 1, "b": 1})
            assert DCP_RECEIPT_KEY not in result.meta
            assert receipt_from(result) == (result.meta["dcp_receipt"], None)
        assert ran == []

    asyncio.run(main())
