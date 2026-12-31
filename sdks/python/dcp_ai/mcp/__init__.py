"""
dcp-ai MCP integration: a signed receipt for every tool call of an MCP server.

    from mcp.server.mcpserver import MCPServer
    from dcp_ai.mcp import DcpReceipts, create_receipt_identity

    identity = asyncio.run(create_receipt_identity("Example Operator", "ES"))
    server = MCPServer("weather", extensions=[DcpReceipts(identity)])

Every call then passes the policy and comes back with its receipt in ``_meta``. The server announces the extension
``org.dcp-ai/receipt``; with ``DcpReceipts(identity, short_receipts=True)``, a client that asks for it gets short receipts
(see ``dcp_ai.v2.receipt``, which has the client's functions, exported here too, and does not need the ``mcp`` package).
"""

from __future__ import annotations

import logging
from typing import Any

from mcp.server.context import CallNext, HandlerResult, ServerRequestContext
from mcp.server.extension import Extension
from mcp.shared.exceptions import MCPError
from mcp.types import CallToolRequestParams
from pydantic import BaseModel
from pydantic_core import to_jsonable_python

from dcp_ai.v2.receipt import (
    DCP_RECEIPT_KEY,
    HeldReceipt,
    ReceiptIdentity,
    ReceiptIssuer,
    create_receipt_identity,
    default_policy,
    hash_evidence,
    receipt_from,
    receipt_request,
    result_seen,
    verify_dcp_receipt,
)

__all__ = [
    "DCP_RECEIPT_KEY",
    "DcpReceipts",
    "HeldReceipt",
    "ReceiptIdentity",
    "ReceiptIssuer",
    "create_receipt_identity",
    "default_policy",
    "hash_evidence",
    "receipt_from",
    "receipt_request",
    "result_seen",
    "verify_dcp_receipt",
]

logger = logging.getLogger(__name__)


class DcpReceipts(Extension):
    """The MCP extension that decides on each tool call and signs its receipt. It takes what ``ReceiptIssuer`` takes.

    A protocol error (``MCPError``) has no result, so it carries no receipt. A call to a tool that the server does not have
    is a failed call with its receipt: the extension sees the name that the client sent, not the server's list.
    """

    identifier = DCP_RECEIPT_KEY

    def __init__(self, identity: ReceiptIdentity, **options: Any) -> None:
        self._issuer = ReceiptIssuer(identity, **options)

    async def intercept_tool_call(
        self, params: CallToolRequestParams, ctx: ServerRequestContext[Any, Any], call_next: CallNext
    ) -> HandlerResult:
        async def run() -> dict[str, Any]:
            try:
                result = await call_next(ctx)
            except MCPError:
                raise
            except Exception:
                logger.exception("tool %r failed", params.name)
                return {"content": [{"type": "text", "text": f"Error executing tool {params.name}"}], "isError": True}
            if isinstance(result, BaseModel):  # as the server writes it, but for a null in a content item's _meta
                return result.model_dump(by_alias=True, mode="json", exclude_none=True)
            return to_jsonable_python(result or {})

        result = await self._issuer.call(
            params.name, params.arguments or {}, run, request_meta=params.meta, request_id=ctx.request_id
        )
        # MCP 2026-07-28 requires it, and the server drops it for older clients. The receipt leaves it out.
        return {"resultType": "complete", **result}
