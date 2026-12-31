"""
DCP-04 handshake revision 2: the record layer and the session (docs/proposals/a2a-handshake-r2 § 8.6, § 9,
§ 10). A session exists only after a full handshake (handshake.py); the caller never supplies keys. Python
port of the TypeScript SDK's src/a2a/r2/session.ts.

Per direction and epoch: its own key and IV, sequence numbers from 0, ``nonce = iv XOR seq``, a fixed-length
AAD, and a receive window of 1000 in which each sequence is accepted once and which advances only after the
tag verifies. A tag failure, a plaintext that is not canonical, or a content type the protocol does not allow
closes the session. Rekeying mixes a fresh X-Wing secret; only the initiator starts one.
"""

from __future__ import annotations

import inspect
import re
from dataclasses import dataclass, field
from typing import Any, Callable

from dcp_ai.v2.admission import _printable, _revocation_checks
from dcp_ai.v2.session_nonce import rfc3339_epoch_ms

from dcp_ai.v2.a2a_r2.primitives import (
    R2_DEFAULTS,
    R2_SUITE,
    XWING_CIPHERTEXT_BYTES,
    XWING_PUBLIC_KEY_BYTES,
    R2KemError,
    R2SessionError,
    XWingPrivateKey,
    aead_open,
    aead_seal,
    b64,
    canonical_base64,
    canonical_bytes,
    ingest_message,
    is_lower_hex64,
    record_aad,
    record_nonce,
    rekey_secrets,
    rekey_transcript_hash,
    rfc3339_seconds,
    traffic_keys,
    utc_instant_ms,
    xwing_encapsulate,
)

#: The reasons of a ``close`` record (DCP-04 § 4.4).
R2_CLOSE_REASONS: tuple[str, ...] = ("complete", "timeout", "error", "revocation", "policy_violation")

_TYPE = "A2A_RECORD"
_RECORD_MEMBERS = ("ciphertext_b64", "epoch", "seq", "session_id", "type")
_PLAINTEXT_MEMBERS = ("body", "content_type", "sent_at")
_AUDIT_SUMMARY_HASH = re.compile(r"sha256:[0-9a-f]{64}")
_MAX_EPOCH = 2**32
#: Data records stop this many sequence numbers early, so rekey and close records still fit.
_CONTROL_RESERVE = 8
#: Data records stop this many plaintext bytes early under one key, for the same reason.
_CONTROL_BYTES_RESERVE = 2**23
_ZERO_AUDIT_HASH = "sha256:" + "0" * 64


@dataclass(frozen=True)
class R2Pair:
    """The authenticated pair of a party: its principal ``human_id`` and its ``agent_id``."""

    human_id: str
    agent_id: str


@dataclass(frozen=True)
class R2Received:
    """What a received record carried. ``reply``, when present, must be sent to the peer (a
    ``rekey_response``)."""

    content_type: str
    sent_at: str
    body: dict[str, Any]
    reply: bytes | None = None


@dataclass(frozen=True)
class R2RevocationCheck:
    """The outcome of R2Session.check_revocation. When ``ok`` is False, ``codes`` are the admission codes
    (REVOCATION_*) and ``close`` the ``close`` record (reason ``revocation``) to send, or None when it could
    not be sealed."""

    ok: bool
    codes: tuple[str, ...] = ()
    close: bytes | None = None


def _is_object(v: Any) -> bool:
    return isinstance(v, dict)


def _check_audit_summary_hash(value: Any, where: str) -> None:
    if not isinstance(value, str) or _AUDIT_SUMMARY_HASH.fullmatch(value) is None:
        raise TypeError(f"R2Session.{where}: audit_summary_hash must be sha256:<64 lowercase hex>")


def has_exactly(value: dict[str, Any], required: tuple[str, ...] | list[str], optional: tuple[str, ...] = ()) -> bool:
    """Every required member present, and no member that is neither required nor optional."""
    return all(k in value for k in required) and all(k in required or k in optional for k in value)


def _is_index(v: Any, bound: int) -> bool:
    return type(v) is int and 0 <= v < bound


async def _maybe_await(value: Any) -> Any:
    return await value if inspect.isawaitable(value) else value


class _ReceiveWindow:
    """Each sequence once, at most ``size`` below the highest, never ``size`` or more ahead."""

    __slots__ = ("size", "_next", "_seen")

    def __init__(self, size: int) -> None:
        self.size = size
        self._next = 0
        self._seen: set[int] = set()

    def check(self, seq: int) -> str | None:
        if seq < self._next - self.size or seq >= self._next + self.size:
            return "outside_window"
        return "replayed_record" if seq in self._seen else None

    def accept(self, seq: int) -> None:
        self._seen.add(seq)
        self._next = max(self._next, seq + 1)
        floor = self._next - self.size
        self._seen = {s for s in self._seen if s >= floor}


@dataclass
class _SendState:
    epoch: int
    key: bytearray
    iv: bytearray
    seq: int = 0
    bytes: int = 0


@dataclass
class _ReceiveState:
    key: bytearray
    iv: bytearray
    window: _ReceiveWindow
    bytes: int = 0
    #: After this instant (ms) the epoch is erased; None for the current epoch.
    retire_at: int | None = None


def _wipe(*buffers: Any) -> None:
    for b in buffers:
        if isinstance(b, bytearray):
            b[:] = bytes(len(b))


class _Kem:
    """The X-Wing operations a party and its session use: a fresh key pair (initiator) and an
    encapsulation (responder). Always the system CSPRNG outside tests."""

    def keypair(self) -> XWingPrivateKey:
        return XWingPrivateKey.generate()

    def encapsulate(self, public_key: bytes) -> tuple[bytes, bytes]:
        return xwing_encapsulate(public_key)


@dataclass
class _SessionInit:
    """What handshake.py hands to a new session."""

    role: str
    sid: bytes
    master: bytes
    i2r: bytes
    r2i: bytes
    peer: R2Pair
    resolved_security_tier: str
    accepted_capabilities: list[str]
    #: Milliseconds since the epoch: the session refuses to send or receive from then on.
    expires_at: float
    rekey_interval: int
    revocation_subjects: dict[str, list[str]]
    revocation_source: Callable[[dict[str, list[str]]], Any]
    #: When the last snapshot was taken (its checked_at), in milliseconds.
    revocation_checked_at: int
    max_revocation_age_seconds: int
    now: Callable[[], int]
    kem: _Kem = field(default_factory=_Kem)


_HANDSHAKE_ONLY = object()


def _new_session(init: _SessionInit) -> R2Session:
    """A session over the secrets of a completed handshake. Internal: handshake.py (and the vector tests)."""
    return R2Session(_HANDSHAKE_ONLY, init)


class R2Session:
    """An established ``dcp-a2a/r2`` session. Only a completed handshake creates one (create_r2_initiator /
    create_r2_responder): there is no public way to build a session from keys. Every method is synchronous
    except check_revocation."""

    def __init__(self, token: object, init: _SessionInit) -> None:
        if token is not _HANDSHAKE_ONLY or not isinstance(init, _SessionInit):
            raise TypeError("an R2Session comes only from a completed handshake (create_r2_initiator / create_r2_responder)")
        self.role: str = init.role
        self._sid = bytes(init.sid)
        self.session_id: str = self._sid.hex()
        self.peer = R2Pair(init.peer.human_id, init.peer.agent_id)
        self.resolved_security_tier: str = init.resolved_security_tier
        self._accepted_capabilities = tuple(init.accepted_capabilities)
        self._rekey_interval = init.rekey_interval
        self.revocation_subjects: dict[str, tuple[str, ...]] = {
            "agent_ids": tuple(init.revocation_subjects["agent_ids"]),
            "kids": tuple(init.revocation_subjects["kids"]),
        }
        self._expires_at = init.expires_at
        self._master = bytearray(init.master)
        self._revocation_checked_at = init.revocation_checked_at
        self._revocation_source = init.revocation_source
        self._max_revocation_age_seconds = init.max_revocation_age_seconds
        self._now_fn = init.now
        self._kem = init.kem
        self._state = "open"
        self._expired = False
        self._outstanding_rekey: tuple[XWingPrivateKey, bytes, int] | None = None
        send_secret, receive_secret = (init.i2r, init.r2i) if init.role == "initiator" else (init.r2i, init.i2r)
        key, iv = traffic_keys(send_secret)
        self._send = _SendState(epoch=0, key=bytearray(key), iv=bytearray(iv))
        rkey, riv = traffic_keys(receive_secret)
        self._receive: dict[int, _ReceiveState] = {
            0: _ReceiveState(bytearray(rkey), bytearray(riv), _ReceiveWindow(R2_DEFAULTS.receive_window))
        }

    # ── read-only state ──

    @property
    def accepted_capabilities(self) -> tuple[str, ...]:
        """The capabilities the responder accepted (the ``established`` record)."""
        return self._accepted_capabilities

    @property
    def rekey_interval(self) -> int:
        """Records per sending key after which needs_rekey is True."""
        return self._rekey_interval

    @property
    def epoch(self) -> int:
        """The current sending epoch."""
        return self._send.epoch

    @property
    def state(self) -> str:
        """``open`` or ``closed``."""
        return self._state

    @property
    def expires_at(self) -> float:
        """The instant (ms) from which the session neither sends nor receives."""
        return self._expires_at

    @property
    def needs_rekey(self) -> bool:
        """True once the current sending key has carried ``rekey_interval`` records: the initiator should
        rekey, the responder ask."""
        return self._send.seq >= self._rekey_interval

    @property
    def _send_direction(self) -> str:
        return "i2r" if self.role == "initiator" else "r2i"

    @property
    def _receive_direction(self) -> str:
        return "r2i" if self.role == "initiator" else "i2r"

    # ── sending ──

    def send(self, body: dict[str, Any], content_type: str = "data") -> bytes:
        """Sends application data: the bytes of one A2A_RECORD."""
        if content_type != "data":
            raise TypeError("R2Session.send sends data; rekey and close have their own methods")
        if not _is_object(body):
            raise TypeError("R2Session.send: body must be a JSON object")
        self._usable()
        return self._seal("data", body, False)[0]

    def start_rekey(self) -> bytes:
        """The initiator starts a rekey (§ 10): the bytes of a ``rekey`` record. At most one is outstanding."""
        if self.role != "initiator":
            raise R2SessionError("rekey_state", "only the initiator starts a rekey")
        if self._outstanding_rekey is not None:
            raise R2SessionError("rekey_state", "a rekey is already outstanding")
        self._usable()
        if self._send.epoch + 1 >= _MAX_EPOCH:
            raise R2SessionError("key_limit", "no epoch left")
        key = self._kem.keypair()
        try:
            record, plaintext = self._seal(
                "rekey", {"kem_share": {"suite": R2_SUITE, "public_key_b64": b64(key.public_key)}}, True
            )
        except BaseException:
            key.wipe()
            raise
        self._outstanding_rekey = (key, plaintext, self._send.epoch)
        return record

    def request_rekey(self) -> bytes:
        """The responder asks the initiator to rekey: the bytes of a ``rekey_request`` record."""
        if self.role != "responder":
            raise R2SessionError("rekey_state", "only the responder sends rekey_request")
        self._usable()
        return self._seal("rekey_request", {}, True)[0]

    def close(self, reason: str, audit_summary_hash: str) -> bytes:
        """Closes the session: the bytes of a ``close`` record (``final_seq`` is that record's own sequence
        number). Allowed once the session has expired, so a ``timeout`` close can still be sent."""
        if reason not in R2_CLOSE_REASONS:
            raise TypeError(f"R2Session.close: unknown reason {reason!r}")
        _check_audit_summary_hash(audit_summary_hash, "close")
        if self._state == "closed":
            raise R2SessionError("session_closed", "the session is closed")
        self._purge(self._now())
        record = self._seal_close(reason, audit_summary_hash)
        self._terminate()
        return record

    def _seal_close(self, reason: str, audit_summary_hash: str) -> bytes:
        return self._seal(
            "close", {"reason": reason, "final_seq": self._send.seq, "audit_summary_hash": audit_summary_hash}, True
        )[0]

    async def check_revocation(self, audit_summary_hash: str = _ZERO_AUDIT_HASH) -> R2RevocationCheck:
        """Fetches a revocation snapshot for the peer's subjects (§ 8.6). Call it at least every
        max_revocation_age_seconds and at every rekey: past that age, send and receive refuse with
        ``revocation_stale``.

        A bad ``audit_summary_hash`` is a TypeError that changes nothing. Then any failure (the source raises or
        is unavailable, a stale or future snapshot, a subject revoked or unknown, or anything else) terminates
        the session (contract § 13.2); ``close`` is the ``close`` record (reason ``revocation``) to send, or None
        when it could not be sealed."""
        _check_audit_summary_hash(audit_summary_hash, "check_revocation")
        if self._state == "closed":
            raise R2SessionError("session_closed", "the session is closed")
        subjects = {
            "agent_ids": list(self.revocation_subjects["agent_ids"]),
            "kids": list(self.revocation_subjects["kids"]),
        }
        codes: list[str] = []
        close: bytes | None = None
        ok = False
        try:
            try:
                snapshot = await _maybe_await(
                    self._revocation_source({"agent_ids": list(subjects["agent_ids"]), "kids": list(subjects["kids"])})
                )
            except Exception:  # noqa: BLE001 — a source that raises could not answer: unavailable
                snapshot = None
            if self._state == "closed":
                raise R2SessionError("session_closed", "the session closed during the check")
            now = self._now()
            _revocation_checks(
                subjects, snapshot, self._max_revocation_age_seconds, now, lambda code, _m: codes.append(code)
            )
            if not codes:
                checked_at = rfc3339_epoch_ms(snapshot["checked_at"])  # a valid snapshot: never None here
                if checked_at is None:  # pragma: no cover - _revocation_checks refused it already
                    raise ValueError("revocation snapshot without checked_at")
                # With concurrent checks, a slower one can bring an older snapshot: the newest stands, unless it is
                # in the future, which a clock that was set back leaves.
                self._revocation_checked_at = max(min(self._revocation_checked_at, now), checked_at)
                ok = True
        finally:
            if not ok:
                if self._state == "open":
                    try:
                        close = self._seal_close("revocation", audit_summary_hash)
                    except Exception:  # noqa: BLE001 — terminated anyway; nothing to send
                        close = None
                self._terminate()
        if ok:
            return R2RevocationCheck(ok=True)
        return R2RevocationCheck(ok=False, codes=tuple(dict.fromkeys(codes)), close=close)

    # ── receiving ──

    def receive(self, data: bytes) -> R2Received:
        """Receives one A2A_RECORD. Errors are R2SessionError; those that close the session say so in their
        code."""
        content_type, sent_at, body, plaintext, seq, epoch = self._open(data)
        if content_type == "data":
            return R2Received(content_type, sent_at, body)
        if content_type == "close":
            self._check_close(body, seq)
            self._terminate()
            return R2Received(content_type, sent_at, body)
        if content_type == "rekey" and self.role == "responder":
            return R2Received(content_type, sent_at, body, self._answer_rekey(body, plaintext, epoch))
        if content_type == "rekey_request" and self.role == "initiator" and has_exactly(body, ()):
            return R2Received(content_type, sent_at, body)
        if content_type == "rekey_response" and self.role == "initiator":
            self._finish_rekey(body, plaintext, epoch)
            return R2Received(content_type, sent_at, body)
        raise self._fatal("protocol_violation", f"a {_printable(content_type)} record is not allowed here")

    # ── for handshake.py ──

    def _send_established(self, body: dict[str, Any]) -> bytes:
        """The responder's first record."""
        return self._seal("established", body, True)[0]

    def _open_established(self, data: bytes) -> tuple[str, dict[str, Any]]:
        """The initiator opens the first r2i record, which must be ``established``."""
        content_type, sent_at, body, _plaintext, seq, epoch = self._open(data, first=True)
        if content_type != "established" or epoch != 0 or seq != 0:
            raise self._fatal("protocol_violation", "the first record is not established")
        return sent_at, body

    def _adopt(self, accepted_capabilities: list[str], rekey_interval: int, expires_at: float) -> None:
        """The initiator adopts the ``established`` body: the accepted capabilities, the responder's rekey
        interval when lower, and its session end when earlier."""
        self._accepted_capabilities = tuple(accepted_capabilities)
        self._rekey_interval = min(self._rekey_interval, rekey_interval)
        self._expires_at = min(self._expires_at, expires_at)

    def _discard(self) -> None:
        """A session whose handshake failed is erased without sending anything."""
        self._terminate()

    # ── internals ──

    def _now(self) -> int:
        return self._now_fn()

    def _restriction(self, now: int) -> R2SessionError | None:
        """Why the session may not send or receive now (expired, or no fresh revocation check), or None."""
        if self._expired or now >= self._expires_at:
            self._expired = True
            return R2SessionError(
                "session_expired", "the session has reached the end of the peer credentials or of its lifetime"
            )
        if now - self._revocation_checked_at > self._max_revocation_age_seconds * 1000:
            return R2SessionError(
                "revocation_stale", f"no revocation check in the last {self._max_revocation_age_seconds} s"
            )
        return None

    def _usable(self) -> int:
        """Refuses when closed, expired or without a fresh revocation check."""
        if self._state == "closed":
            raise R2SessionError("session_closed", "the session is closed")
        now = self._now()
        restriction = self._restriction(now)
        if restriction is not None:
            raise restriction
        self._purge(now)
        return now

    def _purge(self, now: int) -> None:
        """Erases the receive epochs whose grace has ended."""
        for epoch in [e for e, s in self._receive.items() if s.retire_at is not None and now >= s.retire_at]:
            state = self._receive.pop(epoch)
            _wipe(state.key, state.iv)

    def _seal(self, content_type: str, body: dict[str, Any], control: bool) -> tuple[bytes, bytes]:
        """(record bytes, plaintext bytes)."""
        if self._state == "closed":
            raise R2SessionError("session_closed", "the session is closed")
        send = self._send
        plaintext = canonical_bytes({"content_type": content_type, "sent_at": rfc3339_seconds(self._now()), "body": body})
        if len(plaintext) > R2_DEFAULTS.max_record_plaintext_bytes:
            raise R2SessionError(
                "record_too_large", f"a record plaintext is at most {R2_DEFAULTS.max_record_plaintext_bytes} bytes"
            )
        seq_limit = R2_DEFAULTS.max_records_per_key - (0 if control else _CONTROL_RESERVE)
        byte_limit = R2_DEFAULTS.max_plaintext_bytes_per_key - (0 if control else _CONTROL_BYTES_RESERVE)
        if send.seq >= seq_limit or send.bytes + len(plaintext) > byte_limit:
            raise R2SessionError("key_limit", "the sending key has reached its limit: rekey first")
        seq = send.seq
        aad = record_aad(self._sid, self._send_direction, send.epoch, seq)
        ciphertext = aead_seal(send.key, record_nonce(send.iv, seq), aad, plaintext)
        send.seq += 1
        send.bytes += len(plaintext)
        record = canonical_bytes(
            {
                "type": _TYPE,
                "session_id": self.session_id,
                "epoch": send.epoch,
                "seq": seq,
                "ciphertext_b64": b64(ciphertext),
            }
        )
        return record, plaintext

    def _fatal(self, code: str, message: str) -> R2SessionError:
        """Closes the session and returns the error to raise."""
        self._terminate()
        return R2SessionError(code, message)

    def _terminate(self) -> None:
        self._state = "closed"
        _wipe(self._master, self._send.key, self._send.iv)
        if self._outstanding_rekey is not None:
            self._outstanding_rekey[0].wipe()
        for state in self._receive.values():
            _wipe(state.key, state.iv)
        self._receive.clear()
        self._outstanding_rekey = None

    def _open(self, data: Any, first: bool = False) -> tuple[str, str, dict[str, Any], bytes, int, int]:
        """(content_type, sent_at, body, plaintext bytes, seq, epoch) of one record. Past the lifetime cap or
        without a fresh revocation check, only a ``close`` from the peer is accepted (contract § 13.3); any other
        record is refused with that state error, without advancing the window."""
        if self._state == "closed":
            raise R2SessionError("session_closed", "the session is closed")
        restriction: R2SessionError | None = None
        if not first:
            now = self._now()
            restriction = self._restriction(now)
            self._purge(now)

        message = ingest_message(data, R2_DEFAULTS.max_record_message_bytes)
        if message is None or not _is_object(message[0]):
            raise R2SessionError("malformed_record", "not one JSON object within the size limit")
        r = message[0]
        if not has_exactly(r, _RECORD_MEMBERS) or r["type"] != _TYPE:
            raise R2SessionError("malformed_record", "not an A2A_RECORD")
        if not is_lower_hex64(r["session_id"]):
            raise R2SessionError("malformed_record", "session_id is not 64 lowercase hex characters")
        if r["session_id"] != self.session_id:
            raise R2SessionError("wrong_session", "the record belongs to another session")
        if not _is_index(r["epoch"], _MAX_EPOCH):
            raise R2SessionError("malformed_record", "epoch is not an integer in [0, 2^32)")
        if not _is_index(r["seq"], R2_DEFAULTS.max_records_per_key):
            raise R2SessionError("bad_sequence", "seq is not an integer in [0, 2^24)")
        sealed = canonical_base64(r["ciphertext_b64"], max_bytes=R2_DEFAULTS.max_record_plaintext_bytes + 16)
        if sealed is None or len(sealed) < 16:
            raise R2SessionError("malformed_record", "ciphertext_b64 is not canonical base64 of a sealed record")
        epoch: int = r["epoch"]
        seq: int = r["seq"]
        state = self._receive.get(epoch)
        if state is None:
            raise R2SessionError("unknown_epoch", f"epoch {epoch} is not accepted now")
        window_error = state.window.check(seq)
        if window_error is not None:
            raise R2SessionError(window_error, f"seq {seq} of epoch {epoch}")

        aad = record_aad(self._sid, self._receive_direction, epoch, seq)
        plaintext = aead_open(state.key, record_nonce(state.iv, seq), aad, sealed)
        if plaintext is None:
            raise self._fatal("record_authentication_failed", "the record tag does not verify")

        inner = ingest_message(plaintext, R2_DEFAULTS.max_record_plaintext_bytes)
        if inner is None or inner[1] != plaintext or not _is_object(inner[0]):
            raise self._fatal("malformed_plaintext", "the record plaintext is not canonical JSON")
        p = inner[0]
        if (
            not has_exactly(p, _PLAINTEXT_MEMBERS)
            or not isinstance(p["content_type"], str)
            or utc_instant_ms(p["sent_at"]) is None
            or not _is_object(p["body"])
        ):
            raise self._fatal("malformed_plaintext", "the record plaintext is not {content_type, sent_at, body}")
        if p["content_type"] == "established" and not first:
            raise self._fatal("protocol_violation", "established is only the first record")
        if restriction is not None and p["content_type"] != "close":
            raise restriction
        state.window.accept(seq)
        state.bytes += len(plaintext)
        if state.bytes > R2_DEFAULTS.max_plaintext_bytes_per_key:
            raise self._fatal("protocol_violation", "the peer exceeded the per-key limit")
        return p["content_type"], p["sent_at"], p["body"], plaintext, seq, epoch

    def _check_close(self, body: dict[str, Any], seq: int) -> None:
        if (
            not has_exactly(body, ("audit_summary_hash", "final_seq", "reason"))
            or body["reason"] not in R2_CLOSE_REASONS
            or type(body["final_seq"]) is not int
            or body["final_seq"] != seq
            or not isinstance(body["audit_summary_hash"], str)
            or _AUDIT_SUMMARY_HASH.fullmatch(body["audit_summary_hash"]) is None
        ):
            raise self._fatal("protocol_violation", "a close body is {reason, final_seq (its own seq), audit_summary_hash}")

    def _answer_rekey(self, body: dict[str, Any], rekey_plaintext: bytes, epoch: int) -> bytes:
        """The responder answers a ``rekey``: encapsulates, sends ``rekey_response`` in epoch n, then switches
        to n+1."""
        share = body.get("kem_share")
        if (
            not has_exactly(body, ("kem_share",))
            or not _is_object(share)
            or not has_exactly(share, ("public_key_b64", "suite"))
            or share["suite"] != R2_SUITE
        ):
            raise self._fatal("protocol_violation", "a rekey body is {kem_share: {suite, public_key_b64}}")
        if epoch != self._send.epoch or epoch + 1 >= _MAX_EPOCH:
            raise self._fatal("protocol_violation", "a rekey arrived in an old epoch")
        public_key = canonical_base64(share["public_key_b64"], XWING_PUBLIC_KEY_BYTES)
        if public_key is None:
            raise self._fatal("protocol_violation", "the rekey key share is not 1216 bytes of canonical base64")
        try:
            ciphertext, shared_secret = self._kem.encapsulate(public_key)
        except R2KemError as e:
            raise self._fatal("protocol_violation", f"the rekey key share is refused: {e}") from None
        record, response_plaintext = self._seal("rekey_response", {"kem_ciphertext_b64": b64(ciphertext)}, True)
        self._switch_epoch(epoch, shared_secret, rekey_plaintext, response_plaintext)
        return record

    def _finish_rekey(self, body: dict[str, Any], response_plaintext: bytes, epoch: int) -> None:
        """The initiator completes its outstanding rekey and switches to n+1."""
        outstanding = self._outstanding_rekey
        if outstanding is None or epoch != outstanding[2]:
            raise self._fatal("protocol_violation", "a rekey_response without an outstanding rekey")
        ciphertext = (
            canonical_base64(body["kem_ciphertext_b64"], XWING_CIPHERTEXT_BYTES)
            if has_exactly(body, ("kem_ciphertext_b64",))
            else None
        )
        if ciphertext is None:
            raise self._fatal("protocol_violation", "a rekey_response body is {kem_ciphertext_b64} of 1120 bytes")
        key, rekey_plaintext, _ = outstanding
        try:
            shared_secret = key.decapsulate(ciphertext)
        except R2KemError as e:
            raise self._fatal("protocol_violation", f"the rekey ciphertext is refused: {e}") from None
        finally:
            key.wipe()
        self._outstanding_rekey = None
        self._switch_epoch(epoch, shared_secret, rekey_plaintext, response_plaintext)

    def _switch_epoch(self, epoch: int, shared_secret: bytes, rekey_plaintext: bytes, response_plaintext: bytes) -> None:
        """§ 10 steps 3 and 4: MS[n+1], new keys for both directions, the old receive epoch kept for the grace
        period."""
        nxt = epoch + 1
        th_rk = rekey_transcript_hash(self._sid, nxt, rekey_plaintext, response_plaintext)
        master, i2r, r2i = rekey_secrets(self._master, shared_secret, th_rk)
        _wipe(self._master, self._send.key, self._send.iv)
        self._master = bytearray(master)
        send_secret, receive_secret = (i2r, r2i) if self.role == "initiator" else (r2i, i2r)
        key, iv = traffic_keys(send_secret)
        self._send = _SendState(epoch=nxt, key=bytearray(key), iv=bytearray(iv))
        # Only the epoch just left stays, for its grace period: an older one still in its own is erased now (§ 9.5).
        for n, state in list(self._receive.items()):
            if n == epoch:
                state.retire_at = self._now() + R2_DEFAULTS.rekey_grace_seconds * 1000
            else:
                _wipe(state.key, state.iv)
                del self._receive[n]
        rkey, riv = traffic_keys(receive_secret)
        self._receive[nxt] = _ReceiveState(bytearray(rkey), bytearray(riv), _ReceiveWindow(R2_DEFAULTS.receive_window))
