"""
dcp-ai FastAPI integration — V2 middleware and dependency injection for DCP verification.

Supports both V1 and V2 bundles. A V2 bundle is accepted only when
`verify_signed_bundle_v2` from `dcp_ai.v2` accepts it under the middleware's
verifier policy (`verifier_policy` over `DEFAULT_VERIFIER_POLICY`): composite
hybrid signatures, session binding, manifest integrity, audit chain, key validity.
A V1 bundle (one Ed25519 signature) is accepted only when no risk tier of the
policy requires a post-quantum signature.

Admission (spec/profiles/admission): with `trusted_principals` the middleware also
requires the bundle to be signed for a principal of the operator's trust set, with
keys that trust set lists, and with `profile` (strict-v1) the profile's fixed
requirements and a fresh revocation status from `revocation_source`. A request
reaches the route only when the bundle is admitted.

Usage:
    from dcp_ai.fastapi import DCPVerifyMiddleware, require_dcp

    app = FastAPI()
    app.add_middleware(DCPVerifyMiddleware, require_bundle=True, dcp_version="2.0")

    @app.post("/agent/action")
    async def agent_action(request: Request, agent=Depends(require_dcp)):
        # agent.passport, agent.rpr, agent.intent, agent.session_nonce available
        ...
"""

from __future__ import annotations

import asyncio
import functools
import inspect
import json
import logging
import math
import re
import time
from dataclasses import dataclass, field
from typing import Any, Callable, NamedTuple

import starlette
from fastapi import Request, HTTPException, Depends
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import ClientDisconnect
from starlette.responses import JSONResponse, Response
from starlette.types import Message, Receive, Scope, Send

# The registry, the verifier policy and the V1 rule are shared with the LangChain
# and OpenAI bridges (dcp_ai._verify_any).
from dcp_ai._verify_any import (
    _REGISTRY,
    bounded_result as _bounded_result,
    detect_version as _detect_version,
    resolve_verifier_policy as _resolve_verifier_policy,
    v1_refusal as _v1_refusal,
)
from dcp_ai.v2.admission import (
    AdmissionConfigError,
    PrincipalTrustStore,
    create_principal_trust_store,
    evaluate_admission_v2,
    resolve_strict_v1_profile,
    revocation_subjects,
)
from dcp_ai.v2.models import VerifierPolicy
# Re-exported for the middleware's revocation_source argument.
from dcp_ai.v2.revocation_source import RevocationSourceError, deny_list_revocation_source  # noqa: F401
from dcp_ai.v2.verify import verify_signed_bundle_v2
from dcp_ai.verify import verify_signed_bundle

from ._source_supervisor import SourceSupervisor, seconds as _supervised_seconds

_logger = logging.getLogger("dcp_ai.fastapi")


@dataclass
class DCPAgentContext:
    """Verified DCP agent context injected into requests."""
    dcp_version: str = "1.0"
    agent_id: str = ""
    human_id: str = ""
    session_nonce: str = ""
    public_key: str = ""
    capabilities: list[str] = field(default_factory=list)
    risk_tier: str = "medium"
    status: str = "active"
    passport: dict[str, Any] = field(default_factory=dict)
    rpr: dict[str, Any] = field(default_factory=dict)
    intent: dict[str, Any] = field(default_factory=dict)
    policy_decision: dict[str, Any] = field(default_factory=dict)
    composite_sig_valid: bool = False
    session_binding_valid: bool = False
    blinded_rpr: bool = False
    lifecycle_state: str = "active"
    mandate_id: str = ""
    mandate_valid: bool = False
    warnings: list[str] = field(default_factory=list)
    # The decision the bundle records (approve, escalate or block), V1 or V2, with or without admission:
    # evidence, not a permission. Admission sets it again from its result.
    recorded_decision: str | None = None
    # Admission (spec/profiles/admission § 5.2). Set only by a middleware configured with
    # trusted_principals (and optionally profile); otherwise admitted stays False.
    admitted: bool = False
    principal_trust: str = "not_evaluated"
    profile: str | None = None
    profile_compliance: str = "not_evaluated"
    trust_set_version: str | None = None
    action_authorized: bool = False  # always False: admission does not authorize an action


_SIGNED_ARTIFACTS = ("responsible_principal_record", "agent_passport", "intent", "policy_decision")


def _v2_shape_errors(signed_bundle: dict[str, Any]) -> list[str]:
    """Shape checks with clearer errors than the verifier's. Never a verdict:
    an empty list only means the bundle can go to verify_signed_bundle_v2."""
    bundle = signed_bundle.get("bundle")
    signature = signed_bundle.get("signature")
    if not isinstance(bundle, dict) or not bundle:
        return ["Missing bundle field"]

    errors: list[str] = []
    if not isinstance(bundle.get("manifest"), dict):
        errors.append("Missing manifest")
    for artifact in _SIGNED_ARTIFACTS:
        art = bundle.get(artifact)
        if not isinstance(art, dict) or not art:
            errors.append(f"Missing {artifact}")
        elif not isinstance(art.get("payload"), dict):
            errors.append(f"Missing payload in {artifact}")
        elif not isinstance(art.get("composite_sig"), dict):
            errors.append(f"Missing composite_sig in {artifact}")
    if not isinstance(bundle.get("audit_entries"), list):
        errors.append("Missing or invalid audit_entries")
    if bundle.get("pq_checkpoints") is not None and not isinstance(bundle["pq_checkpoints"], list):
        errors.append("Invalid pq_checkpoints")

    cs = signature.get("composite_sig") if isinstance(signature, dict) else None
    if not isinstance(cs, dict) or not cs:
        errors.append("Missing composite_sig in signature")
    elif cs.get("binding") == "pq_over_classical" and not cs.get("pq"):
        errors.append("Binding is pq_over_classical but PQ signature missing")
    return errors


def _recorded_decision(policy_decision: Any) -> str | None:
    decision = policy_decision.get("decision") if isinstance(policy_decision, dict) else None
    return decision if isinstance(decision, str) else None


def _v2_agent_context(signed_bundle: dict[str, Any], details: dict[str, Any], warnings: list[str]) -> DCPAgentContext:
    """The context of a verified V2 bundle."""
    bundle = signed_bundle["bundle"]
    passport_payload = bundle["agent_passport"]["payload"]
    rpr_payload = bundle["responsible_principal_record"]["payload"]
    return DCPAgentContext(
        dcp_version="2.0",
        agent_id=passport_payload.get("agent_id", ""),
        human_id=rpr_payload.get("human_id", ""),
        session_nonce=details.get("session_nonce") or "",
        capabilities=passport_payload.get("capabilities", []),
        risk_tier=passport_payload.get("risk_tier", "medium"),
        status=passport_payload.get("status", "active"),
        passport=passport_payload,
        rpr=rpr_payload,
        intent=bundle["intent"]["payload"],
        policy_decision=bundle["policy_decision"]["payload"],
        # The decision the bundle records: evidence, not a permission. Admission sets it again from its result.
        recorded_decision=_recorded_decision(bundle["policy_decision"]["payload"]),
        composite_sig_valid=details.get("signature_valid") is True,
        session_binding_valid=bool(details.get("session_nonce")),
        blinded_rpr=rpr_payload.get("blinded", False) is True,
        lifecycle_state=passport_payload.get("status", "active"),
        warnings=warnings,
    )


def _system_clock_ms() -> int:
    return time.time_ns() // 1_000_000


def _no_tenant(request: Request) -> str:
    return ""


def _optional_callable(value: Any, name: str) -> Callable[..., Any] | None:
    if value is not None and not callable(value):
        raise AdmissionConfigError("CONFIG_INVALID_VALUE", f"{name} must be a callable")
    return value


def _trust_source(value: Any) -> PrincipalTrustStore | Callable[..., Any] | None:
    """A trust set (validated now) or a callable of the tenant that returns one."""
    if value is None or callable(value):
        return value
    if isinstance(value, (dict, PrincipalTrustStore)):
        return create_principal_trust_store(value)
    raise AdmissionConfigError(
        "CONFIG_INVALID_VALUE", "trusted_principals must be a trust set or a callable of the tenant that returns one"
    )


def _positive_seconds(value: Any, name: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or value <= 0:
        raise AdmissionConfigError("CONFIG_INVALID_VALUE", f"{name} must be a positive number of seconds")
    return float(value)


# max_body_bytes reads the body in dispatch, and BaseHTTPMiddleware passes a body read there on
# to the route from Starlette 0.28.0; before that the route would wait for a body already read.
_STARLETTE_BODY_REPLAY = (0, 28)


def _starlette_passes_the_body_on(version: Any) -> bool:
    match = re.match(r"([0-9]+)\.([0-9]+)", version) if isinstance(version, str) else None
    return match is not None and (int(match[1]), int(match[2])) >= _STARLETTE_BODY_REPLAY


def _max_body_bytes(value: Any) -> int | None:
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, int) or value <= 0:
        raise AdmissionConfigError("CONFIG_INVALID_VALUE", "max_body_bytes must be a positive integer number of bytes")
    version = getattr(starlette, "__version__", None)
    if not _starlette_passes_the_body_on(version):
        raise AdmissionConfigError(
            "CONFIG_INVALID_VALUE",
            f"max_body_bytes needs Starlette 0.28.0 or later (installed: {version!r}): "
            "upgrade FastAPI/Starlette or leave max_body_bytes unset",
        )
    return value


class _BodyTooLarge(Exception):
    """The request body went over max_body_bytes."""


def _budgeted(receive: Receive, limit: int) -> Receive:
    """`receive` that raises _BodyTooLarge on the first message that takes the body bytes
    received over `limit` (ASGI has already delivered that message), whatever Content-Length
    says, and receives nothing after it."""
    received = 0

    async def budgeted_receive() -> Any:
        nonlocal received
        message = await receive()
        if message["type"] == "http.request":
            received += len(message.get("body", b""))
            if received > limit:
                raise _BodyTooLarge
        return message

    return budgeted_receive


_CONTENT_LENGTH = re.compile(r"[0-9]+")


def _body_refusal(status_code: int, error: str) -> JSONResponse:
    return JSONResponse(status_code=status_code, content={"verified": False, "errors": [error]})


def _is_async_callable(fn: Any) -> bool:
    return inspect.iscoroutinefunction(fn) or inspect.iscoroutinefunction(getattr(fn, "__call__", None))


def _is_async_source(fn: Any) -> bool:
    """Whether a supervised trusted_principals is async, also through functools.partial."""
    while isinstance(fn, functools.partial):
        fn = fn.func
    return _is_async_callable(fn)


_SUPERVISE_KEYS = ("trust_timeout", "revocation")


class _Supervision(NamedTuple):
    supervisor: SourceSupervisor
    #: The deadline of the supervised trusted_principals, or None when it is not supervised.
    trust_timeout: float | None
    #: The deadline of the supervised revocation_source, or None: it keeps asyncio.wait_for.
    revocation_timeout: float | None


def _supervision(
    source_supervisor: Any, supervise: Any, trusted_principals: Any, revocation_source: Any, revocation_timeout: Any
) -> _Supervision | None:
    """
    source_supervisor and supervise, which go together and supervise an async trusted_principals
    (trust_timeout), the async revocation_source ({"revocation": True}, under revocation_timeout)
    or both.
    """
    if source_supervisor is None and supervise is None:
        return None
    if source_supervisor is None or supervise is None:
        raise AdmissionConfigError("CONFIG_PROFILE_CONTRADICTION", "source_supervisor and supervise go together")
    if not isinstance(source_supervisor, SourceSupervisor):
        raise AdmissionConfigError("CONFIG_INVALID_VALUE", "source_supervisor must be a dcp_ai.fastapi.SourceSupervisor")
    if not isinstance(supervise, dict):
        raise AdmissionConfigError("CONFIG_INVALID_VALUE", "supervise must be a dict")
    for key in supervise:
        if key not in _SUPERVISE_KEYS:
            raise AdmissionConfigError("CONFIG_UNKNOWN_FIELD", f"Unknown supervise field: {str(key)[:64]!r}")
    revocation = supervise.get("revocation", False)
    if revocation is not True and revocation is not False:
        raise AdmissionConfigError("CONFIG_INVALID_VALUE", "supervise['revocation'] must be True or False")
    if "trust_timeout" not in supervise and not revocation:
        raise AdmissionConfigError("CONFIG_INVALID_VALUE", "supervise needs trust_timeout, {'revocation': True} or both")
    trust_timeout = None
    if "trust_timeout" in supervise:
        trust_timeout = _supervised_seconds(supervise["trust_timeout"], "supervise['trust_timeout']", minimum_inclusive=False)
        if trusted_principals is None or not callable(trusted_principals) or isinstance(trusted_principals, PrincipalTrustStore):
            raise AdmissionConfigError(
                "CONFIG_PROFILE_CONTRADICTION", "supervise needs trusted_principals as an async callable: a static trust set has no source to supervise"
            )
        if not _is_async_source(trusted_principals):
            raise AdmissionConfigError(
                "CONFIG_INVALID_VALUE", "supervise needs an async trusted_principals: a synchronous one would run on the event loop, where no deadline holds"
            )
    supervised_revocation_timeout = None
    if revocation:
        if revocation_source is None:
            raise AdmissionConfigError(
                "CONFIG_PROFILE_CONTRADICTION",
                "supervise['revocation'] needs a revocation_source (the strict-v1 profile): there is no revocation source to supervise",
            )
        supervised_revocation_timeout = _supervised_seconds(revocation_timeout, "revocation_timeout", minimum_inclusive=False)
        if not _is_async_source(revocation_source):
            raise AdmissionConfigError(
                "CONFIG_INVALID_VALUE",
                "supervise['revocation'] needs an async revocation_source: a synchronous one runs in a worker thread the supervisor would not own",
            )
    return _Supervision(source_supervisor, trust_timeout, supervised_revocation_timeout)


class _ClientGone(Exception):
    """cancel_on_disconnect: the client left during admission. Raised inside the admission only and
    caught by dispatch, which answers _ClientGoneResponse: never raised through
    BaseHTTPMiddleware, whose task group may wrap it in an ExceptionGroup (Starlette 0.28)."""


#: The status that ends the ASGI response of a client that left: nginx's "client closed request".
#: Not registered with IANA and not a DCP status; a server such as uvicorn writes nothing for it.
_CLIENT_CLOSED_REQUEST = 499


class _ClientGoneResponse(Response):
    """
    The end of the ASGI response of a client that has left (cancel_on_disconnect): 499, an empty
    body (Content-Length: 0) and Cache-Control: no-store. Never a success and never an admission;
    sent only once http.disconnect has been received, so that a BaseHTTPMiddleware outside this one,
    which needs http.response.start, completes normally. Its two ASGI messages go to the next layer
    out, which may transform them; whether a server writes anything for a connection that is gone is
    the server's choice (uvicorn writes nothing).
    """

    def __init__(self) -> None:
        super().__init__(status_code=_CLIENT_CLOSED_REQUEST, headers={"cache-control": "no-store"})


def _retrieve(task: "asyncio.Future[Any]") -> None:
    if not task.cancelled():
        task.exception()


def _left(read: "asyncio.Future[Any] | None") -> bool:
    """Whether the watched read has brought http.disconnect: the client left."""
    if read is None or not read.done() or read.cancelled() or read.exception() is not None:
        return False
    message = read.result()
    return isinstance(message, dict) and message.get("type") == "http.disconnect"


def _stop_if_left(read: "asyncio.Future[Any] | None") -> None:
    if _left(read):
        raise _ClientGone


class _ReceiveChannel:
    """
    A request's ASGI receive with one reader at a time (cancel_on_disconnect). Each read runs as a
    Task of its own and a reader waits for it through shield, so a reader that is cancelled leaves
    the read for the next one; only the reader that gets its message, or its error, clears it.
    Nothing is read twice, taken by two readers, lost or reordered. The admission watches that same
    read without taking it. A read nobody took is cancelled when the request ends, and its outcome
    is retrieved, also if it ends later.
    """

    def __init__(self, receive: Receive) -> None:
        self._receive = receive
        self._lock = asyncio.Lock()
        self._pending: asyncio.Task | None = None

    def _read(self) -> asyncio.Task:
        if self._pending is None:
            self._pending = asyncio.ensure_future(self._receive())
        return self._pending

    def watch(self) -> asyncio.Task:
        """The next read, to observe without taking it."""
        return self._read()

    async def __call__(self) -> Message:
        async with self._lock:
            read = self._read()
            try:
                message = await asyncio.shield(read)
            except asyncio.CancelledError:
                if read.cancelled() and self._pending is read:
                    self._pending = None  # the read itself was cancelled: nothing to hand over
                raise
            except BaseException:
                if self._pending is read:
                    self._pending = None  # its failure goes to this reader, once
                raise
            if self._pending is read:
                self._pending = None
            return message

    def close(self) -> None:
        read, self._pending = self._pending, None
        if read is None:
            return
        if not read.done():
            read.cancel()
        read.add_done_callback(_retrieve)


def _cancel_on_disconnect(
    value: Any, *, max_body_bytes: int | None, trusted_principals: Any, supervision: "_Supervision | None",
    revocation_source: Any, tenant: Any,
) -> bool:
    """cancel_on_disconnect needs the whole body read first (max_body_bytes), something to cancel and
    nothing that cannot be: every source callable supervised and a synchronous tenant callable."""
    if not isinstance(value, bool):
        raise AdmissionConfigError("CONFIG_INVALID_VALUE", "cancel_on_disconnect must be True or False")
    if not value:
        return False

    def contradiction(why: str) -> AdmissionConfigError:
        return AdmissionConfigError("CONFIG_PROFILE_CONTRADICTION", f"cancel_on_disconnect {why}")

    if max_body_bytes is None:
        raise contradiction("needs max_body_bytes: the middleware must hold the whole body before it watches for a disconnect")
    if trusted_principals is None:
        raise contradiction("needs trusted_principals: it cancels admission sources")
    if supervision is None:
        raise contradiction("needs source_supervisor and supervise: it cancels supervised sources only")
    if not isinstance(trusted_principals, PrincipalTrustStore) and callable(trusted_principals) and supervision.trust_timeout is None:
        raise contradiction("needs the trusted_principals callable supervised (trust_timeout)")
    if revocation_source is not None and supervision.revocation_timeout is None:
        raise contradiction("needs the revocation_source supervised ({'revocation': True})")
    if tenant is not None and _is_async_source(tenant):
        raise contradiction("needs a synchronous tenant callable: an async one could keep a request that is gone waiting")
    return True


class _SupervisedTrustUnavailable(Exception):
    """The supervised trust source gave no trust set in time (code: the supervisor's reason)."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


def _failed_verification(error: str) -> dict[str, Any]:
    return {"verified": False, "errors": [error], "warnings": [], "details": {}}


def _admission_refusal(result: dict[str, Any]) -> dict[str, Any]:
    """The 403 body of a bundle that is not admitted: codes, and bounded messages."""
    messages = [f"{e['code']}: {e['message']}" for e in result["errors"]]
    return {
        "verified": result["verified"],
        "admitted": False,
        "principal_trust": result["principal_trust"],
        "profile": result["profile"],
        "profile_compliance": result["profile_compliance"],
        "codes": sorted({e["code"] for e in result["errors"]}),
        "errors": _bounded_result({"errors": messages})["errors"],
    }


class DCPVerifyMiddleware(BaseHTTPMiddleware):
    """
    FastAPI middleware that verifies DCP signed bundles (V1 and V2).
    Extracts bundle from X-DCP-Bundle header or request body.

    `verifier_policy` (a dict of VerifierPolicy fields set over
    DEFAULT_VERIFIER_POLICY, or a full VerifierPolicy) is passed to
    verify_signed_bundle_v2 and also decides whether V1 bundles are accepted.
    `dcp_version` is stored but not enforced: whether V1 bundles are accepted
    is up to the policy (allow_v1_bundles and the V1 rule of _v1_refusal), and
    require_dcp_v2 restricts a route to V2.

    Admission (spec/profiles/admission), keyword arguments only; without them the
    middleware behaves as above:

    - `trusted_principals`: the operator's trust set (a dict, validated here), or a
      callable `(tenant) -> trust set` (sync or async), called on every admission and
      validated with create_principal_trust_store. A synchronous one runs on the
      event loop. It needs `require_bundle=True`: otherwise a caller whose bundle
      would be refused could just omit it.
    - `profile`: a strict-v1 configuration, loaded here with resolve_strict_v1_profile.
      It needs `trusted_principals`, `revocation_source` and `require_bundle=True`,
      and sets the verifier policy itself, so `verifier_policy` must not be given.
    - `revocation_source`: required with `profile`; a callable `(subjects, tenant) ->
      revocation snapshot | None` (sync, run in a worker thread, or async), called on
      every admission of a verified bundle with revocation_subjects(...), under
      `revocation_timeout` seconds (default 5). A timeout, an exception or None is
      REVOCATION_UNAVAILABLE; an exception whose `code` is REVOCATION_INVALID is
      REVOCATION_INVALID. A failure is never taken as not revoked.
      deny_list_revocation_source(url) builds one over a deny list.
    - `tenant`: a callable `(request) -> str` of the operator's, for instance reading
      an authenticated principal its own middleware set on request.state; default
      always "". It is passed to the trust and revocation callables.
    - `clock`: a callable returning the time in milliseconds since the epoch, for
      tests; default the system clock.

    The trust set, profile, policy, revocation source and tenant come only from these
    arguments, never from a request header, query or body. With `trusted_principals`
    a request reaches the route only when its bundle is admitted (spec A1): V1
    bundles never are (they carry no principal signature to anchor), and a V2 bundle
    is verified at the clock's time under the profile's policy (or `verifier_policy`)
    and then evaluated with evaluate_admission_v2. A refused request gets 403 with
    {"verified", "admitted": false, "principal_trust", "profile",
    "profile_compliance", "codes", "errors"}; when the tenant or the trust set cannot
    be resolved, 503. An admitted one gets request.state.dcp_agent with the
    admission fields set.

    `max_body_bytes` (keyword only, default None: no budget, as before): a positive
    integer. The middleware then reads the whole request body itself, before it looks
    at the bundle header, parses JSON, resolves the tenant or trust set, verifies or
    reaches the route, and also when the bundle comes in the header or is optional.
    A body over the budget, by its Content-Length or by the bytes actually received
    (with no Content-Length, a chunked body or a wrong one), gets 413 {"verified":
    false, "errors": ["Request body exceeds max_body_bytes"]}, and no message after
    the one that went over is received. A Content-Length that is not one run of
    ASCII digits, or that appears more than once, gets 400 ["Invalid Content-Length"];
    a client that disconnects while sending gets 400 ["Request body could not be
    read"]. A body within the budget stays available to the route (request.body(),
    json(), stream()), as Starlette's BaseHTTPMiddleware passes on a body read in
    dispatch from Starlette 0.28.0: the option needs it, and with an older or
    unidentified Starlette it raises AdmissionConfigError (CONFIG_INVALID_VALUE).
    Without the option nothing is required. It bounds the body bytes received, not
    their decompression, parse depth, time or a disconnect after the read, and it is
    a deployment limit, not part of the DCP protocol.

    `source_supervisor` and `supervise` (keyword only, together, default None: as before): a
    SourceSupervisor and {"trust_timeout": seconds} give an async trusted_principals a deadline and
    a slot of the supervisor's capacity; {"revocation": True} does the same for an async
    revocation_source, with `revocation_timeout` (then at most 2147483.647 s) as its deadline; one
    or both, sharing the capacity. A supervised source runs as a Task the supervisor owns; a value
    that arrives after the deadline (loop.time(), checked when it arrives), a call that finds no
    free slot, a closed supervisor or one bound to another event loop gives what a failing source
    gives (503 for the trust set, 403 REVOCATION_UNAVAILABLE for revocation), and the slot stays
    taken until the Task really finishes. A static or synchronous trusted_principals with
    trust_timeout, or a synchronous revocation_source with {"revocation": True}, raises
    AdmissionConfigError. It does not stop a source that ignores cancellation, threads a source
    starts (deny_list_revocation_source fetches in asyncio.to_thread) or isolate CPU; one
    supervisor per event loop.

    `cancel_on_disconnect` (keyword only, default False: as before): when the client really leaves
    during admission, the supervised source invocation of that request is cancelled (its slot stays
    taken until the source really ends), no route runs and nothing of the admission is published in
    request.state (its dcp_agent is set only once the client is known to be there). It
    needs `max_body_bytes` (the whole body is read before a pending receive() watches for
    http.disconnect; that read is handed over to the next reader, never read twice or lost), every
    source callable supervised and a synchronous `tenant` callable; otherwise AdmissionConfigError
    (CONFIG_PROFILE_CONTRADICTION). A client that leaves in the middle of its body gets the ending
    below instead of the 400. It runs on asyncio only. The response of a client that left
    ends with an empty 499 (Content-Length: 0, Cache-Control: no-store; two ASGI messages, sent only
    after http.disconnect), so a BaseHTTPMiddleware outside this one completes normally: any order of
    middlewares works. Whether a server writes anything for a closed connection is the server's
    choice (uvicorn writes nothing).

    Contradictions (`trusted_principals` or `profile` without `require_bundle=True`,
    a profile without `trusted_principals` or `revocation_source`, or with
    `verifier_policy`) raise AdmissionConfigError (CONFIG_PROFILE_CONTRADICTION), and
    wrongly typed arguments AdmissionConfigError (CONFIG_INVALID_VALUE), when the
    middleware is built.
    """

    def __init__(
        self,
        app: Any,
        require_bundle: bool = False,
        header_name: str = "x-dcp-bundle",
        dcp_version: str = "2.0",
        verifier_policy: dict[str, Any] | VerifierPolicy | None = None,
        *,
        trusted_principals: Any = None,
        profile: Any = None,
        revocation_source: Callable[..., Any] | None = None,
        revocation_timeout: float = 5.0,
        tenant: Callable[[Request], str] | None = None,
        clock: Callable[[], int] | None = None,
        max_body_bytes: int | None = None,
        source_supervisor: SourceSupervisor | None = None,
        supervise: dict[str, Any] | None = None,
        cancel_on_disconnect: bool = False,
    ) -> None:
        super().__init__(app)
        self._max_body_bytes = _max_body_bytes(max_body_bytes)
        self._supervision = _supervision(source_supervisor, supervise, trusted_principals, revocation_source, revocation_timeout)
        self.require_bundle = require_bundle
        self.header_name = header_name
        self.dcp_version = dcp_version
        self.verifier_policy = _resolve_verifier_policy(verifier_policy)

        self._profile = None if profile is None else resolve_strict_v1_profile(profile)
        self._trusted_principals = _trust_source(trusted_principals)
        self._revocation_source = _optional_callable(revocation_source, "revocation_source")
        self._revocation_timeout = _positive_seconds(revocation_timeout, "revocation_timeout")
        self._tenant = _optional_callable(tenant, "tenant") or _no_tenant
        self._given_clock = _optional_callable(clock, "clock")
        self._clock = self._given_clock or _system_clock_ms
        if self._profile is not None:
            if self._trusted_principals is None:
                raise AdmissionConfigError("CONFIG_PROFILE_CONTRADICTION", "strict-v1 requires trusted_principals")
            if self._revocation_source is None:
                raise AdmissionConfigError("CONFIG_PROFILE_CONTRADICTION", "strict-v1 requires a revocation_source")
            if verifier_policy is not None:
                raise AdmissionConfigError(
                    "CONFIG_PROFILE_CONTRADICTION",
                    "strict-v1 sets its own verifier policy; do not pass verifier_policy",
                )
            if not require_bundle:
                raise AdmissionConfigError(
                    "CONFIG_PROFILE_CONTRADICTION",
                    "strict-v1 requires require_bundle=True: a request without a bundle must not reach the route",
                )
        elif self._revocation_source is not None:
            raise AdmissionConfigError("CONFIG_INVALID_VALUE", "revocation_source is evaluated under a profile only")
        if self._trusted_principals is not None and not require_bundle:
            # Otherwise a caller whose bundle would be refused just omits it.
            raise AdmissionConfigError(
                "CONFIG_PROFILE_CONTRADICTION",
                "trusted_principals requires require_bundle=True: a request without a bundle must not reach the route",
            )
        self._cancel_on_disconnect = _cancel_on_disconnect(
            cancel_on_disconnect, max_body_bytes=self._max_body_bytes, trusted_principals=self._trusted_principals,
            supervision=self._supervision, revocation_source=self._revocation_source, tenant=tenant,
        )

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if self._max_body_bytes is not None and scope["type"] == "http":
            receive = _budgeted(receive, self._max_body_bytes)
        if not (self._cancel_on_disconnect and scope["type"] == "http"):
            await super().__call__(scope, receive, send)
            return
        channel = _ReceiveChannel(receive)
        try:
            await super().__call__(scope, channel, send)
        finally:
            channel.close()

    async def dispatch(self, request: Request, call_next: Any) -> Any:
        if self._max_body_bytes is not None:
            refusal = await self._read_body_within_budget(request)
            if refusal is not None:
                return refusal

        signed_bundle = None

        header_value = request.headers.get(self.header_name)
        if header_value:
            try:
                signed_bundle = json.loads(header_value)
            except (ValueError, TypeError, RecursionError):
                # Not JSON, an integer over Python's 4300-digit limit, or nesting too deep.
                pass

        if not signed_bundle:
            try:
                body = await request.json()
                signed_bundle = body.get("signed_bundle") if isinstance(body, dict) else None
            except Exception:
                pass

        if not signed_bundle:
            if self.require_bundle:
                return JSONResponse(
                    status_code=403,
                    content={"verified": False, "errors": ["Missing DCP signed bundle"]},
                )
            return await call_next(request)

        if self._trusted_principals is not None:
            if self._cancel_on_disconnect:
                return await self._admit_watching(request, signed_bundle, call_next)
            refusal = await self._admit(request, signed_bundle)
            if refusal is not None:
                return refusal
            return await call_next(request)

        clock = self._given_clock
        version = _detect_version(signed_bundle)

        if version == "2.0":
            errors = _v2_shape_errors(signed_bundle)
            if errors:
                result = {"verified": False, "errors": errors, "warnings": [], "details": {}}
            else:
                try:
                    if clock is None:
                        result = await verify_signed_bundle_v2(signed_bundle, _REGISTRY, self.verifier_policy)
                    else:
                        result = await verify_signed_bundle_v2(
                            signed_bundle, _REGISTRY, self.verifier_policy, now_ms=clock()
                        )
                except RecursionError:
                    result = {"verified": False, "errors": ["Signed bundle is nested too deeply"], "warnings": []}
            # Errors and warnings carry bundle text: bounded and escaped, as the bridges return them.
            bounded = _bounded_result(result)
            if not result["verified"]:
                return JSONResponse(
                    status_code=403,
                    content={
                        "verified": False,
                        "dcp_version": "2.0",
                        "errors": bounded["errors"],
                        "warnings": bounded["warnings"],
                    },
                )

            request.state.dcp_agent = _v2_agent_context(signed_bundle, result["details"], bounded["warnings"])
        elif version == "1.0":
            refusal = _v1_refusal(self.verifier_policy, signed_bundle.get("bundle"))
            if refusal:
                result = {"verified": False, "errors": [refusal]}
            else:
                try:
                    result = verify_signed_bundle(signed_bundle)
                except RecursionError:
                    result = {"verified": False, "errors": ["Signed bundle is nested too deeply"]}
            if not result["verified"]:
                return JSONResponse(
                    status_code=403,
                    content={"verified": False, "errors": _bounded_result(result)["errors"]},
                )

            bundle = signed_bundle.get("bundle", {})
            passport = bundle.get("agent_passport", {})
            rpr = bundle.get("responsible_principal_record", {})

            request.state.dcp_agent = DCPAgentContext(
                dcp_version="1.0",
                agent_id=passport.get("agent_id", ""),
                human_id=rpr.get("human_id", ""),
                public_key=passport.get("public_key", ""),
                capabilities=passport.get("capabilities", []),
                risk_tier=passport.get("risk_tier", "medium"),
                status=passport.get("status", "active"),
                passport=passport,
                rpr=rpr,
                intent=bundle.get("intent", {}),
                # The decision the bundle records: evidence, not a permission.
                recorded_decision=_recorded_decision(bundle.get("policy_decision")),
            )
        else:
            return JSONResponse(
                status_code=403,
                content={
                    "verified": False,
                    "errors": [
                        'Unrecognized DCP bundle version: expected bundle.dcp_bundle_version "2.0" '
                        'or bundle.responsible_principal_record.dcp_version "1.0"'
                    ],
                },
            )

        return await call_next(request)

    async def _read_body_within_budget(self, request: Request) -> JSONResponse | None:
        """None once the whole body is read within max_body_bytes, which Starlette then keeps
        for request.json() below and for the route; else the refusal."""
        limit = self._max_body_bytes
        lengths = request.headers.getlist("content-length")
        if lengths:
            if len(lengths) != 1 or not _CONTENT_LENGTH.fullmatch(lengths[0]):
                return _body_refusal(400, "Invalid Content-Length")
            declared = lengths[0].lstrip("0") or "0"
            if len(declared) > len(str(limit)) or int(declared) > limit:
                return _body_refusal(413, "Request body exceeds max_body_bytes")
        try:
            await request.body()  # through _budgeted: stops after the first message over the budget
        except _BodyTooLarge:
            return _body_refusal(413, "Request body exceeds max_body_bytes")
        except ClientDisconnect:
            if self._cancel_on_disconnect:
                return _ClientGoneResponse()  # the client left: no 400 for it
            return _body_refusal(400, "Request body could not be read")
        return None

    # ── Admission (spec/profiles/admission § 5, § 6) ──

    async def _admit_watching(self, request: Request, signed_bundle: Any, call_next: Any) -> Any:
        """_admit under cancel_on_disconnect: a client that leaves cancels it (its supervised
        invocation keeps its slot until the source really ends), no route runs, and no admission
        context is published to request.state until the final disconnect check passes. The ASGI
        response ends with _ClientGoneResponse."""
        channel = request.receive
        if not isinstance(channel, _ReceiveChannel):
            raise RuntimeError("cancel_on_disconnect: the request does not come through DCPVerifyMiddleware")
        read = channel.watch()  # after the whole body: only http.disconnect can come now
        admission = asyncio.ensure_future(self._admit(request, signed_bundle, read))
        try:
            await asyncio.wait({admission, read}, return_when=asyncio.FIRST_COMPLETED)
            if _left(read) and not admission.done():
                admission.cancel()
                # Prompt: every source is supervised (its caller is never kept waiting) and the
                # tenant callable is synchronous.
                await asyncio.gather(admission, return_exceptions=True)
                return _ClientGoneResponse()
            try:
                outcome = await admission
            except _ClientGone:  # a stage saw it leave
                return _ClientGoneResponse()
        finally:
            if not admission.done():  # this dispatch itself was cancelled
                admission.cancel()
                admission.add_done_callback(_retrieve)
        if _left(read):  # it left while the admission was ending: nothing was published
            return _ClientGoneResponse()
        if isinstance(outcome, JSONResponse):  # refused
            return outcome
        request.state.dcp_agent = outcome  # published only now, with the client still there
        return await call_next(request)  # the watched read goes to the next reader

    async def _admit(
        self, request: Request, signed_bundle: Any, read: "asyncio.Future[Any] | None" = None
    ) -> JSONResponse | DCPAgentContext | None:
        """None when the bundle is admitted (and request.state.dcp_agent set), else the refusal.
        With `read` (cancel_on_disconnect), no stage starts once it has brought a disconnect, and an
        admitted bundle's context is returned, not published: _admit_watching publishes it."""
        now = self._clock()
        _stop_if_left(read)
        try:
            tenant = self._tenant(request)
            if inspect.isawaitable(tenant):
                if self._cancel_on_disconnect:  # never awaited: it could keep a request that is gone waiting
                    if inspect.iscoroutine(tenant):
                        tenant.close()
                    raise TypeError("the tenant callable returned an awaitable; cancel_on_disconnect needs a value")
                tenant = await tenant
            if not isinstance(tenant, str):
                raise TypeError("the tenant callable did not return a string")
            _stop_if_left(read)
            trust = await self._load_trust(tenant)
        except _ClientGone:
            raise
        except Exception as exc:  # the operator's tenant or trust source failed: fail closed
            _logger.error("DCP admission refused a request: the tenant or trust set could not be resolved (%s)",
                          getattr(exc, "code", type(exc).__name__))
            return JSONResponse(
                status_code=503,
                content={"verified": False, "admitted": False, "errors": ["The principal trust set is unavailable"]},
            )

        profile = self._profile
        bundle = signed_bundle.get("bundle") if isinstance(signed_bundle, dict) else None
        if profile is not None and not (isinstance(bundle, dict) and bundle.get("dcp_bundle_version") == "2.0"):
            verification = _failed_verification("strict-v1 admits V2 bundles only")  # P1: not verified at all
        else:
            _stop_if_left(read)
            verification = await self._verify_for_admission(signed_bundle, now)
        revocation = None
        if profile is not None and verification.get("verified") is True:
            _stop_if_left(read)
            revocation = await self._revocation_snapshot(revocation_subjects(signed_bundle, verification), tenant)
        _stop_if_left(read)  # after the last source, before anything is evaluated or published
        result = evaluate_admission_v2(
            signed_bundle, verification, profile=profile, trust=trust, revocation=revocation, now_ms=now
        )
        if not result["admitted"]:
            return JSONResponse(status_code=403, content=_admission_refusal(result))

        context = _v2_agent_context(signed_bundle, verification["details"], _bounded_result(verification)["warnings"])
        context.admitted = True
        context.principal_trust = result["principal_trust"]
        context.profile = result["profile"]
        context.profile_compliance = result["profile_compliance"]
        context.recorded_decision = result["recorded_decision"]
        context.trust_set_version = result["trust_set_version"]
        context.action_authorized = False
        if read is not None:
            return context
        request.state.dcp_agent = context
        return None

    async def _load_trust(self, tenant: str) -> PrincipalTrustStore:
        source = self._trusted_principals
        if isinstance(source, PrincipalTrustStore):
            return source
        if self._supervision is not None and self._supervision.trust_timeout is not None:
            supervisor, trust_timeout = self._supervision.supervisor, self._supervision.trust_timeout
            status, value = await supervisor._run(tenant, trust_timeout, lambda: source(tenant))  # type: ignore[operator]
            if status != "ok":
                # A source that failed, cancelled itself, ran out of time, found no slot or a closed
                # supervisor: the request gets the 503 of a failing source, never a cancellation.
                raise _SupervisedTrustUnavailable("TRUST_SOURCE_FAILED" if status == "failed" else status)
            return create_principal_trust_store(value)
        trust_set = source(tenant)  # type: ignore[operator]
        if inspect.isawaitable(trust_set):
            trust_set = await trust_set
        return create_principal_trust_store(trust_set)

    async def _verify_for_admission(self, signed_bundle: Any, now: int) -> dict[str, Any]:
        if not isinstance(signed_bundle, dict):
            return _failed_verification("Signed bundle is not an object")
        if _detect_version(signed_bundle) == "1.0":
            return _failed_verification(
                "V1 bundles are not admitted: they carry no principal signature to anchor in a trust set"
            )
        errors = _v2_shape_errors(signed_bundle)
        if errors:
            return {"verified": False, "errors": errors, "warnings": [], "details": {}}
        policy = self._profile.policy if self._profile is not None else self.verifier_policy
        try:
            return await verify_signed_bundle_v2(signed_bundle, _REGISTRY, policy, now_ms=now)
        except RecursionError:
            return _failed_verification("Signed bundle is nested too deeply")

    async def _revocation_snapshot(self, subjects: dict[str, list[str]], tenant: str) -> Any:
        """The source's snapshot; None when it cannot answer (never "not revoked")."""
        if self._supervision is not None and self._supervision.revocation_timeout is not None:
            return await self._supervised_revocation_snapshot(subjects, tenant)
        try:
            return await asyncio.wait_for(self._ask_revocation_source(subjects, tenant), self._revocation_timeout)
        except Exception as exc:  # a timeout or the source's own failure
            if getattr(exc, "code", None) == "REVOCATION_INVALID":
                return {"source_error": "invalid"}
            _logger.warning("DCP admission: the revocation source did not answer (%s)",
                            getattr(exc, "code", type(exc).__name__))
            return None

    async def _supervised_revocation_snapshot(self, subjects: dict[str, list[str]], tenant: str) -> Any:
        """Under {"revocation": True}: the snapshot only when it arrives in time, else None."""
        supervisor, revocation_timeout = self._supervision.supervisor, self._supervision.revocation_timeout  # type: ignore[union-attr]
        source = self._revocation_source
        status, value = await supervisor._run(tenant, revocation_timeout, lambda: source(subjects, tenant))  # type: ignore[arg-type, misc]
        if status == "ok":
            return value
        # A source that failed, cancelled itself, ran out of time, found no slot or a closed
        # supervisor is unavailable, never "not revoked"; REVOCATION_INVALID only when that error
        # arrived in time (a late one is a timeout).
        if status == "failed" and getattr(value, "code", None) == "REVOCATION_INVALID":
            return {"source_error": "invalid"}
        # Only the supervisor's fixed status, never the source's code, message or type name.
        _logger.warning("DCP admission: the revocation source did not answer (%s)", status)
        return None

    async def _ask_revocation_source(self, subjects: dict[str, list[str]], tenant: str) -> Any:
        source = self._revocation_source
        if _is_async_callable(source):
            snapshot = source(subjects, tenant)  # type: ignore[misc]
        else:
            snapshot = await asyncio.to_thread(source, subjects, tenant)  # type: ignore[arg-type]
        if inspect.isawaitable(snapshot):
            snapshot = await snapshot
        return snapshot


async def require_dcp(request: Request) -> DCPAgentContext:
    """
    FastAPI dependency that requires a verified DCP agent context.
    Use with Depends(require_dcp).
    """
    agent = getattr(request.state, "dcp_agent", None)
    if agent is None:
        raise HTTPException(
            status_code=403,
            detail="DCP agent verification required. Include signed bundle in X-DCP-Bundle header.",
        )
    return agent


async def require_dcp_commissioned(request: Request) -> DCPAgentContext:
    """
    FastAPI dependency that requires a commissioned (non-decommissioned) DCP agent.
    Rejects agents with lifecycle_state == "decommissioned" (DCP-05 §5.1).
    """
    agent = await require_dcp(request)
    if agent.lifecycle_state == "decommissioned":
        raise HTTPException(
            status_code=403,
            detail="Agent is decommissioned (DCP-05 §5.1). Decommissioned agents cannot perform actions.",
        )
    return agent


async def require_dcp_mandated(request: Request) -> DCPAgentContext:
    """
    FastAPI dependency that requires a valid delegation mandate (DCP-09 §3.1).
    """
    agent = await require_dcp(request)
    if not agent.mandate_id:
        raise HTTPException(
            status_code=403,
            detail="Delegation mandate required (DCP-09 §3.1). No mandate_id present.",
        )
    return agent


async def require_dcp_v2(request: Request) -> DCPAgentContext:
    """
    FastAPI dependency that requires a verified DCP V2 agent context.
    Rejects V1 bundles.
    """
    agent = await require_dcp(request)
    if agent.dcp_version != "2.0":
        raise HTTPException(
            status_code=403,
            detail="DCP v2.0 bundle required. V1 bundles not accepted on this endpoint.",
        )
    if not agent.session_nonce:
        raise HTTPException(
            status_code=403,
            detail="DCP v2.0 session binding required.",
        )
    return agent
