"""
DCP-04 handshake revision 2 (``dcp-a2a/r2``): constants, errors, encodings, the labeled HKDF, the transcript
hash, X-Wing with the two DCP checks, AES-256-GCM, the key schedule, and the record nonce and AAD.
Specification: docs/proposals/a2a-handshake-r2 (§ 5, § 6, § 9, § 10), with the details its first-implementation
contract pins so that every SDK produces the same bytes. Python port of the TypeScript SDK's
src/a2a/r2/primitives.ts.

X-Wing (draft-connolly-cfrg-xwing-kem-11) is composed here from ``pqcrypto``'s ML-KEM-768, the X25519 of
``cryptography`` and ``hashlib.sha3_256``. ``pqcrypto`` has no seeded ML-KEM key generation and no
encapsulation with given randomness, so key generation and encapsulation always use the system CSPRNG: the
private key is kept in its expanded form (the 2400-byte ML-KEM decapsulation key and the 32-byte X25519 key),
as the draft (§ 5.5.1) and the proposal (§ 5.2) allow for a key pair the party generated itself. The wire
format, decapsulation and the combiner are exactly the draft's.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import re
import secrets
from datetime import datetime, timezone
from typing import Any

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from pqcrypto.kem import ml_kem_768

from dcp_ai.v2.canonicalize import canonicalize_v2
from dcp_ai.v2.session_nonce import rfc3339_epoch_ms
from dcp_ai.v2.v1_ingress import _ingest_json_unit
from dcp_ai.v2.verify import _canonical_b64_bytes

# ── Constants (contract § 2) ──

R2_PROTOCOL = "dcp-a2a/r2"
R2_SUITE = "XWING_SHA256_AES256GCM"
R2_SIGNATURE_SUITE = "ed25519+ml-dsa-65"
#: Security tiers in ascending order.
R2_TIERS: tuple[str, ...] = ("routine", "standard", "elevated", "maximum")


class _Defaults:
    """The defaults of contract § 2 and § 12 (read-only)."""

    __slots__ = ()
    rekey_interval = 1000
    max_record_plaintext_bytes = 2**20
    max_records_per_key = 2**24
    max_plaintext_bytes_per_key = 2**34
    receive_window = 1000
    rekey_grace_seconds = 30
    clock_skew_seconds = 30
    max_revocation_age_seconds = 300
    max_bundle_lifetime_seconds = 86400
    #: A handshake message, before parsing.
    max_handshake_message_bytes = 2**20
    #: A record message, before parsing: room for the base64 of a 2^20-byte plaintext and its tag and the header.
    max_record_message_bytes = 2**21


R2_DEFAULTS = _Defaults()

XWING_PUBLIC_KEY_BYTES = 1216
XWING_CIPHERTEXT_BYTES = 1120
XWING_SEED_BYTES = 32
XWING_ENCAPSULATION_SEED_BYTES = 64
ML_KEM_768_PUBLIC_KEY_BYTES = 1184
ML_KEM_768_SECRET_KEY_BYTES = 2400
ML_KEM_768_CIPHERTEXT_BYTES = 1088

_LABEL_PREFIX = b"dcp-a2a-r2 "
_TRANSCRIPT_LABEL = b"dcp-a2a-r2 transcript"
_RECORD_LABEL = b"dcp-a2a-r2 record"
_REKEY_LABEL = b"dcp-a2a-r2 rekey"
_XWING_LABEL = bytes([0x5C, 0x2E, 0x2F, 0x2F, 0x5E, 0x5C])

#: The labels of the key schedule, without the prefix.
R2_HKDF_LABELS: tuple[str, ...] = (
    "i hs traffic",
    "r hs traffic",
    "derived",
    "i ap traffic",
    "r ap traffic",
    "session id",
    "key",
    "iv",
    "finished",
)

# ── Errors ──

#: The reasons of A2A_REJECT, which are also the codes of every handshake failure.
R2_REJECT_REASONS: tuple[str, ...] = (
    "unsupported_protocol",
    "unsupported_suite",
    "unknown_agent",
    "busy",
    "authentication_failed",
    "admission_failed",
    "mandate_verification_failed",
)

#: The codes of R2SessionError (contract § 12.4).
R2_SESSION_ERROR_CODES: tuple[str, ...] = (
    # Refused before decryption; the session stays open.
    "wrong_session",
    "malformed_record",
    "record_too_large",
    "bad_sequence",
    "unknown_epoch",
    "outside_window",
    "replayed_record",
    # The session closes.
    "record_authentication_failed",
    "malformed_plaintext",
    "protocol_violation",
    # State errors.
    "session_closed",
    "session_expired",
    "revocation_stale",
    "key_limit",
    "rekey_state",
)


class R2HandshakeError(Exception):
    """A failed handshake. ``code`` is one of R2_REJECT_REASONS; ``from_peer`` is True when the peer's
    A2A_REJECT carried the code."""

    def __init__(self, code: str, message: str, from_peer: bool = False) -> None:
        super().__init__(f"{code}: {message}")
        self.code = code
        self.from_peer = from_peer


class R2SessionError(Exception):
    """A record refused, or a session in a state that does not allow the call. ``code`` is one of
    R2_SESSION_ERROR_CODES."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(f"{code}: {message}")
        self.code = code


class R2KemError(ValueError):
    """An X-Wing input refused before or during a KEM operation: ``code`` is ``wrong_size``,
    ``encapsulation_key_check`` (FIPS 203 § 7.2) or ``x25519_zero`` (an all-zero X25519 output)."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(f"{code}: {message}")
        self.code = code


# ── Encodings ──


def b64(data: bytes) -> str:
    return base64.b64encode(bytes(data)).decode("ascii")


def canonical_base64(value: Any, length: int | None = None, max_bytes: int | None = None) -> bytes | None:
    """The bytes of canonical padded base64 of exactly ``length`` bytes (any length when None, at most
    ``max_bytes`` when given), or None. The text's length is checked before anything is decoded."""
    if not isinstance(value, str):
        return None
    if length is not None and len(value) != 4 * ((length + 2) // 3):
        return None
    if max_bytes is not None and len(value) > 4 * ((max_bytes + 2) // 3):
        return None
    raw = _canonical_b64_bytes(value)
    if raw is None or (length is not None and len(raw) != length) or (max_bytes is not None and len(raw) > max_bytes):
        return None
    return raw


_LOWER_HEX_64 = re.compile(r"[0-9a-f]{64}")


def is_lower_hex64(value: Any) -> bool:
    return isinstance(value, str) and _LOWER_HEX_64.fullmatch(value) is not None


def canonical_bytes(value: Any) -> bytes:
    """``C(x)``: the dcp-jcs-v1 canonical UTF-8 bytes of a JSON value."""
    return canonicalize_v2(value).encode("utf-8")


def sha256(*parts: bytes) -> bytes:
    h = hashlib.sha256()
    for p in parts:
        h.update(p)
    return h.digest()


def _u8(n: int) -> bytes:
    return n.to_bytes(1, "big")


def _u16be(n: int) -> bytes:
    return n.to_bytes(2, "big")


def _u32be(n: int) -> bytes:
    return n.to_bytes(4, "big")


def _u64be(n: int) -> bytes:
    return n.to_bytes(8, "big")


def constant_time_equal(a: bytes, b: bytes) -> bool:
    """Constant-time equality of two byte strings (False when the lengths differ)."""
    return len(a) == len(b) and hmac.compare_digest(bytes(a), bytes(b))


def wipe(*buffers: Any) -> None:
    """Best-effort erasure of secrets held in a ``bytearray``. Python gives no guarantee that no copy
    remains (``bytes`` are immutable, and libraries copy their inputs)."""
    for b in buffers:
        if isinstance(b, bytearray):
            b[:] = bytes(len(b))


def rfc3339_seconds(ms: int | float) -> str:
    """An instant as RFC 3339 UTC with whole seconds (``2026-12-01T10:00:00Z``), rounded down."""
    seconds = int(ms // 1000)
    return datetime.fromtimestamp(seconds, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


_RFC3339_UTC = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,9})?Z")


def utc_instant_ms(value: Any) -> int | None:
    """Milliseconds since the epoch of an RFC 3339 UTC time with the ``Z`` designator (fractions allowed,
    ``+00:00`` refused: contract § 12.1), or None."""
    if not isinstance(value, str) or _RFC3339_UTC.fullmatch(value) is None:
        return None
    return rfc3339_epoch_ms(value)


def ingest_message(data: Any, max_bytes: int) -> tuple[Any, bytes] | None:
    """One message from its bytes, through the SDK's bytes ingress (scanner, portable integers, parser
    comparison), after a size check. Returns (parsed value, canonical bytes), or None."""
    if isinstance(data, memoryview):
        if data.format != "B" or data.ndim != 1 or data.nbytes > max_bytes:
            return None
    elif not isinstance(data, (bytes, bytearray)) or len(data) > max_bytes:
        return None
    unit = bytes(data)  # a private copy, taken only once the size is known to be within the limit
    result = _ingest_json_unit(unit)
    if not result["accepted"]:
        return None
    return result["value"], result["canonical"]


# ── HKDF-SHA256 with labels (§ 6.2) ──


def hkdf_extract(salt: bytes, ikm: bytes) -> bytes:
    return hmac.new(bytes(salt), bytes(ikm), hashlib.sha256).digest()


def hkdf_expand(prk: bytes, info: bytes, length: int) -> bytes:
    if isinstance(length, bool) or not isinstance(length, int) or length < 1 or length > 255 * 32:
        raise ValueError("HKDF-Expand: bad length")
    out = bytearray()
    t = b""
    i = 1
    while len(out) < length:
        t = hmac.new(bytes(prk), t + bytes(info) + _u8(i), hashlib.sha256).digest()
        out += t
        i += 1
    return bytes(out[:length])


def hkdf_label_info(label: str, context: bytes, length: int) -> bytes:
    """``u16be(N) ∥ u8(len(P ∥ L)) ∥ P ∥ L ∥ u8(len(Ctx)) ∥ Ctx``, with P = "dcp-a2a-r2 "."""
    full = _LABEL_PREFIX + label.encode("utf-8")
    if len(full) > 255 or len(context) > 255 or length > 0xFFFF:
        raise ValueError("HKDF label too long")
    return _u16be(length) + _u8(len(full)) + full + _u8(len(context)) + bytes(context)


def hkdf_expand_label(secret: bytes, label: str, context: bytes, length: int) -> bytes:
    return hkdf_expand(secret, hkdf_label_info(label, context, length), length)


def derive_secret(secret: bytes, label: str, transcript_hash: bytes) -> bytes:
    return hkdf_expand_label(secret, label, transcript_hash, 32)


def traffic_keys(secret: bytes) -> tuple[bytes, bytes]:
    """``Traffic(S)``: (key, iv)."""
    return hkdf_expand_label(secret, "key", b"", 32), hkdf_expand_label(secret, "iv", b"", 12)


def finished_key(secret: bytes) -> bytes:
    return hkdf_expand_label(secret, "finished", b"", 32)


def finished_mac(secret: bytes, transcript_hash: bytes) -> bytes:
    """HMAC-SHA256(Finished-Key(secret), transcript_hash)."""
    return hmac.new(finished_key(secret), bytes(transcript_hash), hashlib.sha256).digest()


# ── Transcript (§ 6.1) ──


def transcript_hash(entries: list[bytes] | tuple[bytes, ...]) -> bytes:
    """TH over a list of entries: SHA-256("dcp-a2a-r2 transcript" ∥ 0x00 ∥ Σ u32be(len(e)) ∥ e)."""
    h = hashlib.sha256(_TRANSCRIPT_LABEL + b"\x00")
    for e in entries:
        h.update(_u32be(len(e)))
        h.update(e)
    return h.digest()


class R2Transcript:
    """The running transcript of one handshake."""

    __slots__ = ("_entries",)

    def __init__(self) -> None:
        self._entries: list[bytes] = []

    def add(self, entry: bytes) -> bytes:
        """Appends an entry and returns TH(k), k being the new number of entries."""
        self._entries.append(bytes(entry))
        return self.hash()

    def hash(self, k: int | None = None) -> bytes:
        """TH(k); by default k = every entry so far."""
        return transcript_hash(self._entries if k is None else self._entries[:k])

    def __len__(self) -> int:
        return len(self._entries)

    def entries(self) -> list[bytes]:
        return list(self._entries)


# ── X-Wing (§ 5.2): draft-connolly-cfrg-xwing-kem, with the DCP checks ──

_ML_KEM_Q = 3329
#: 384·k bytes of the ML-KEM-768 encapsulation key hold the 12-bit coefficients of t̂; the last 32 are rho.
_ML_KEM_768_T_BYTES = 1152


def ml_kem_encapsulation_key_valid(pk_m: bytes) -> bool:
    """FIPS 203 § 7.2 modulus check on pk_M: ByteEncode12(ByteDecode12(ek[0:384k])) = ek[0:384k], that is,
    every 12-bit coefficient is below q = 3329. Run here, before any library sees the key."""
    if len(pk_m) != ML_KEM_768_PUBLIC_KEY_BYTES:
        return False
    for i in range(0, _ML_KEM_768_T_BYTES, 3):
        c0 = pk_m[i] | ((pk_m[i + 1] & 0x0F) << 8)
        c1 = (pk_m[i + 1] >> 4) | (pk_m[i + 2] << 4)
        if c0 >= _ML_KEM_Q or c1 >= _ML_KEM_Q:
            return False
    return True


def xwing_combiner(ss_m: bytes, ss_x: bytes, ct_x: bytes, pk_x: bytes) -> bytes:
    """The X-Wing combiner: SHA3-256(ss_M ∥ ss_X ∥ ct_X ∥ pk_X ∥ "\\.//^\\")."""
    return hashlib.sha3_256(bytes(ss_m) + bytes(ss_x) + bytes(ct_x) + bytes(pk_x) + _XWING_LABEL).digest()


def _x25519(private: bytes, peer: bytes) -> bytes:
    """X25519(private, peer), refusing an all-zero output (R2KemError x25519_zero). ``cryptography`` refuses
    it too (ValueError); the explicit check does not depend on that."""
    try:
        shared = X25519PrivateKey.from_private_bytes(bytes(private)).exchange(
            X25519PublicKey.from_public_bytes(bytes(peer))
        )
    except ValueError:
        raise R2KemError("x25519_zero", "the X25519 output is all zeros") from None
    if not any(shared):
        raise R2KemError("x25519_zero", "the X25519 output is all zeros")
    return shared


def _x25519_public(private: bytes) -> bytes:
    return X25519PrivateKey.from_private_bytes(bytes(private)).public_key().public_bytes_raw()


def x25519_encapsulate_part(ek_x: bytes, pk_x: bytes) -> tuple[bytes, bytes]:
    """The X25519 half of an X-Wing encapsulation with the given 32 bytes ``ek_X``: (ct_X, ss_X). Refuses an
    all-zero output."""
    if len(ek_x) != 32 or len(pk_x) != 32:
        raise R2KemError("wrong_size", "X25519 keys are 32 bytes")
    return _x25519_public(ek_x), _x25519(ek_x, pk_x)


class XWingPrivateKey:
    """An X-Wing private key in expanded form: the ML-KEM-768 decapsulation key (2400 bytes, FIPS 203) and
    the X25519 private key (32 bytes, before clamping). ``public_key`` is pk_M ∥ pk_X (1216 bytes), pk_M
    being the encapsulation key inside the decapsulation key."""

    __slots__ = ("_dk_m", "_sk_x", "_erased", "public_key")

    def __init__(self, ml_kem_dk: bytes, x25519_sk: bytes) -> None:
        if len(ml_kem_dk) != ML_KEM_768_SECRET_KEY_BYTES or len(x25519_sk) != 32:
            raise R2KemError("wrong_size", "an X-Wing private key is a 2400-byte ML-KEM key and a 32-byte X25519 key")
        self._dk_m = bytearray(ml_kem_dk)
        self._sk_x = bytearray(x25519_sk)
        self._erased = False
        pk_m = bytes(ml_kem_dk[1152 : 1152 + ML_KEM_768_PUBLIC_KEY_BYTES])
        self.public_key = pk_m + _x25519_public(x25519_sk)

    @classmethod
    def generate(cls) -> XWingPrivateKey:
        """A fresh key pair from the system CSPRNG (``pqcrypto`` and ``secrets``)."""
        _pk_m, dk_m = ml_kem_768.keygen()
        return cls(dk_m, secrets.token_bytes(32))

    def decapsulate(self, ciphertext: bytes) -> bytes:
        """The shared secret of a 1120-byte X-Wing ciphertext. Refuses an all-zero X25519 output."""
        if not isinstance(ciphertext, (bytes, bytearray)) or len(ciphertext) != XWING_CIPHERTEXT_BYTES:
            raise R2KemError("wrong_size", "the X-Wing ciphertext is not 1120 bytes")
        if self._erased:
            raise ValueError("the X-Wing private key has been erased")
        ct_m = bytes(ciphertext[:ML_KEM_768_CIPHERTEXT_BYTES])
        ct_x = bytes(ciphertext[ML_KEM_768_CIPHERTEXT_BYTES:])
        ss_x = _x25519(self._sk_x, ct_x)
        ss_m = ml_kem_768.decaps(bytes(self._dk_m), ct_m)
        return xwing_combiner(ss_m, ss_x, ct_x, self.public_key[ML_KEM_768_PUBLIC_KEY_BYTES:])

    def wipe(self) -> None:
        wipe(self._dk_m, self._sk_x)
        self._erased = True


def check_xwing_public_key(public_key: Any) -> bytes:
    """The checks before encapsulating: 1216 bytes and the FIPS 203 § 7.2 check on pk_M (R2KemError)."""
    if not isinstance(public_key, (bytes, bytearray)) or len(public_key) != XWING_PUBLIC_KEY_BYTES:
        raise R2KemError("wrong_size", "the X-Wing public key is not 1216 bytes")
    pk = bytes(public_key)
    if not ml_kem_encapsulation_key_valid(pk[:ML_KEM_768_PUBLIC_KEY_BYTES]):
        raise R2KemError("encapsulation_key_check", "the ML-KEM encapsulation key fails the FIPS 203 § 7.2 check")
    return pk


def xwing_encapsulate(public_key: bytes) -> tuple[bytes, bytes]:
    """Encapsulation to ``public_key`` with fresh randomness: (ciphertext, shared secret). Runs the FIPS 203
    § 7.2 check on pk_M and refuses an all-zero X25519 output (R2KemError)."""
    pk = check_xwing_public_key(public_key)
    pk_m, pk_x = pk[:ML_KEM_768_PUBLIC_KEY_BYTES], pk[ML_KEM_768_PUBLIC_KEY_BYTES:]
    ek_x = bytearray(secrets.token_bytes(32))
    try:
        ct_x, ss_x = x25519_encapsulate_part(ek_x, pk_x)
    finally:
        wipe(ek_x)
    ct_m, ss_m = ml_kem_768.encaps(pk_m)
    return ct_m + ct_x, xwing_combiner(ss_m, ss_x, ct_x, pk_x)


def xwing_decapsulate(ciphertext: bytes, private_key: XWingPrivateKey) -> bytes:
    """Decapsulation of ``ciphertext`` with ``private_key``. Refuses an all-zero X25519 output."""
    return private_key.decapsulate(ciphertext)


# ── AES-256-GCM ──


def aead_seal(key: bytes, nonce: bytes, aad: bytes, plaintext: bytes) -> bytes:
    """ct ∥ tag (16 bytes)."""
    return AESGCM(bytes(key)).encrypt(bytes(nonce), bytes(plaintext), bytes(aad))


def aead_open(key: bytes, nonce: bytes, aad: bytes, sealed: bytes) -> bytes | None:
    """The plaintext, or None when the tag does not verify."""
    if len(sealed) < 16:
        return None
    try:
        return AESGCM(bytes(key)).decrypt(bytes(nonce), bytes(sealed), bytes(aad))
    except InvalidTag:
        return None


# ── Key schedule (§ 6.3, § 10) ──

_ZEROS_32 = bytes(32)
_EMPTY_HASH = hashlib.sha256(b"").digest()


def handshake_secrets(shared_secret: bytes, th2: bytes) -> tuple[bytes, bytes, bytes]:
    """(HS, hs_i2r, hs_r2i): HS = HKDF-Extract(0^32, ss), hs_* = Derive-Secret(HS, "i|r hs traffic", TH(2))."""
    hs = hkdf_extract(_ZEROS_32, shared_secret)
    return hs, derive_secret(hs, "i hs traffic", th2), derive_secret(hs, "r hs traffic", th2)


def next_extract(secret: bytes, ikm: bytes) -> tuple[bytes, bytes]:
    """(salt, HKDF-Extract(salt, ikm)) with salt = Derive-Secret(secret, "derived", H(""))."""
    salt = derive_secret(secret, "derived", _EMPTY_HASH)
    return salt, hkdf_extract(salt, ikm)


def master_secret(handshake_secret: bytes) -> bytes:
    """MS = HKDF-Extract(Derive-Secret(HS, "derived", H("")), 0^32)."""
    return next_extract(handshake_secret, _ZEROS_32)[1]


def application_secrets(master: bytes, th: bytes) -> tuple[bytes, bytes]:
    """(ap_i2r, ap_r2i) = Derive-Secret(MS, "i ap traffic" | "r ap traffic", TH)."""
    return derive_secret(master, "i ap traffic", th), derive_secret(master, "r ap traffic", th)


def session_id_bytes(master: bytes, th9: bytes) -> bytes:
    """sid = Derive-Secret(MS, "session id", TH(9)) (32 bytes; session_id is its hex)."""
    return derive_secret(master, "session id", th9)


def rekey_transcript_hash(sid: bytes, next_epoch: int, rekey_plaintext: bytes, response_plaintext: bytes) -> bytes:
    """TH_rk = SHA-256("dcp-a2a-r2 rekey" ∥ 0x00 ∥ sid ∥ u32be(n+1) ∥ u32be(len(C(rekey))) ∥ C(rekey)
    ∥ u32be(len(C(rekey_response))) ∥ C(rekey_response))."""
    return sha256(
        _REKEY_LABEL,
        b"\x00",
        bytes(sid),
        _u32be(next_epoch),
        _u32be(len(rekey_plaintext)),
        bytes(rekey_plaintext),
        _u32be(len(response_plaintext)),
        bytes(response_plaintext),
    )


def rekey_secrets(master: bytes, shared_secret: bytes, th_rk: bytes) -> tuple[bytes, bytes, bytes]:
    """(MS[n+1], ap_i2r[n+1], ap_r2i[n+1])."""
    nxt = next_extract(master, shared_secret)[1]
    i2r, r2i = application_secrets(nxt, th_rk)
    return nxt, i2r, r2i


# ── Records (§ 9.1, § 9.2) ──

R2_DIRECTION: dict[str, int] = {"i2r": 0x01, "r2i": 0x02}


def record_nonce(iv: bytes, seq: int) -> bytes:
    """iv XOR (0^32 ∥ u64be(seq))."""
    nonce = bytearray(iv)
    for i, b in enumerate(_u64be(seq)):
        nonce[4 + i] ^= b
    return bytes(nonce)


def record_aad(sid: bytes, direction: str, epoch: int, seq: int) -> bytes:
    """"dcp-a2a-r2 record" ∥ 0x00 ∥ sid ∥ u8(direction) ∥ u32be(epoch) ∥ u64be(seq)."""
    return _RECORD_LABEL + b"\x00" + bytes(sid) + _u8(R2_DIRECTION[direction]) + _u32be(epoch) + _u64be(seq)
