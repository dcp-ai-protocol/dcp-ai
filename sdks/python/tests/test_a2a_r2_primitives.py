"""
The building blocks of DCP-04 handshake revision 2: X-Wing with the two DCP checks, the labeled HKDF, the
transcript hash, AES-256-GCM, the record nonce and AAD, times and the bytes ingress. Mirrors
sdks/typescript/src/__tests__/a2a-r2-primitives.test.ts; the shared vectors are in test_a2a_r2_vectors.py.
"""

from __future__ import annotations

import hashlib

import pytest
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey
from pqcrypto.kem import ml_kem_768

from dcp_ai.v2.a2a_r2.primitives import (
    R2_DEFAULTS,
    R2KemError,
    R2Transcript,
    XWingPrivateKey,
    aead_open,
    aead_seal,
    canonical_base64,
    constant_time_equal,
    hkdf_expand,
    hkdf_expand_label,
    hkdf_extract,
    hkdf_label_info,
    ingest_message,
    is_lower_hex64,
    ml_kem_encapsulation_key_valid,
    record_aad,
    record_nonce,
    rekey_transcript_hash,
    rfc3339_seconds,
    transcript_hash,
    utc_instant_ms,
    x25519_encapsulate_part,
    xwing_combiner,
    xwing_encapsulate,
)

# ── X-Wing ──


def test_xwing_round_trip_and_sizes():
    key = XWingPrivateKey.generate()
    assert len(key.public_key) == 1216
    ct, ss = xwing_encapsulate(key.public_key)
    assert len(ct) == 1120 and len(ss) == 32
    assert key.decapsulate(ct) == ss
    # Fresh randomness each time.
    ct2, ss2 = xwing_encapsulate(key.public_key)
    assert ct2 != ct and ss2 != ss and key.decapsulate(ct2) == ss2


def test_xwing_is_the_draft_combiner_over_ml_kem_and_x25519():
    key = XWingPrivateKey.generate()
    ct, ss = xwing_encapsulate(key.public_key)
    ss_m = ml_kem_768.decaps(bytes(key._dk_m), ct[:1088])
    ss_x = X25519PrivateKey.from_private_bytes(bytes(key._sk_x)).exchange(X25519PublicKey.from_public_bytes(ct[1088:]))
    expected = hashlib.sha3_256(ss_m + ss_x + ct[1088:] + key.public_key[1184:] + b"\\.//^\\").digest()
    assert ss == expected == xwing_combiner(ss_m, ss_x, ct[1088:], key.public_key[1184:])


def test_xwing_refuses_wrong_sizes():
    key = XWingPrivateKey.generate()
    for bad in (key.public_key[:-1], key.public_key + b"\x00", b"", "text"):
        with pytest.raises(R2KemError) as caught:
            xwing_encapsulate(bad)  # type: ignore[arg-type]
        assert caught.value.code == "wrong_size"
    ct, _ = xwing_encapsulate(key.public_key)
    for bad in (ct[:-1], ct + b"\x00"):
        with pytest.raises(R2KemError) as caught:
            key.decapsulate(bad)
        assert caught.value.code == "wrong_size"
    with pytest.raises(R2KemError):
        XWingPrivateKey(bytes(2399), bytes(32))


def test_ml_kem_modulus_check():
    key = XWingPrivateKey.generate()
    pk_m = bytearray(key.public_key[:1184])
    assert ml_kem_encapsulation_key_valid(bytes(pk_m))
    # The first coefficient set to q - 1 (valid), then to q (invalid); likewise the second of a pair.
    pk_m[0], pk_m[1] = 3328 & 0xFF, (pk_m[1] & 0xF0) | (3328 >> 8)
    assert ml_kem_encapsulation_key_valid(bytes(pk_m))
    pk_m[0], pk_m[1] = 3329 & 0xFF, (pk_m[1] & 0xF0) | (3329 >> 8)
    assert not ml_kem_encapsulation_key_valid(bytes(pk_m))
    with pytest.raises(R2KemError) as caught:
        xwing_encapsulate(bytes(pk_m) + key.public_key[1184:])
    assert caught.value.code == "encapsulation_key_check"
    other = bytearray(key.public_key[:1184])
    other[1149], other[1150] = (other[1149] & 0x0F) | 0xF0, 0xFF  # the last coefficient of t̂: 0xFFF
    assert not ml_kem_encapsulation_key_valid(bytes(other))
    # rho (the last 32 bytes) is not checked.
    rho = bytearray(key.public_key[:1184])
    rho[-32:] = b"\xff" * 32
    assert ml_kem_encapsulation_key_valid(bytes(rho))
    assert not ml_kem_encapsulation_key_valid(bytes(1183))


LOW_ORDER = [
    bytes(32),
    bytes([1]) + bytes(31),
    bytes.fromhex("e0eb7a7c3b41b8ae1656e3faf19fc46ada098deb9c32b1fd866205165f49b800"),
    bytes.fromhex("5f9c95bca3508c24b1d0b1559c83ef5b04445cc4581c8e86d8224eddd09f1157"),
    bytes.fromhex("ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f"),
    bytes.fromhex("edffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f"),
    bytes.fromhex("eeffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f"),
]


@pytest.mark.parametrize("point", LOW_ORDER, ids=lambda p: p[:4].hex())
def test_all_zero_x25519_output_is_refused_both_ways(point):
    key = XWingPrivateKey.generate()
    with pytest.raises(R2KemError) as caught:
        xwing_encapsulate(key.public_key[:1184] + point)
    assert caught.value.code == "x25519_zero"
    ct, _ = xwing_encapsulate(key.public_key)
    with pytest.raises(R2KemError) as caught:
        key.decapsulate(ct[:1088] + point)
    assert caught.value.code == "x25519_zero"
    with pytest.raises(R2KemError):
        x25519_encapsulate_part(b"\x07" * 32, point)


def test_the_x25519_library_refuses_an_all_zero_output_itself():
    """`cryptography` (OpenSSL) raises on an all-zero shared secret; the module checks it explicitly too."""
    with pytest.raises(ValueError):
        X25519PrivateKey.generate().exchange(X25519PublicKey.from_public_bytes(bytes(32)))


def test_a_ct_x_with_the_high_bit_set_changes_ss():
    key = XWingPrivateKey.generate()
    ct, ss = xwing_encapsulate(key.public_key)
    flipped = bytearray(ct)
    flipped[-1] ^= 0x80
    other = key.decapsulate(bytes(flipped))
    assert other != ss  # X25519 masks the bit, but ct_X enters the combiner as sent


def test_an_erased_key_does_not_decapsulate():
    key = XWingPrivateKey.generate()
    ct, _ = xwing_encapsulate(key.public_key)
    key.wipe()
    assert not any(key._dk_m) and not any(key._sk_x)
    with pytest.raises(ValueError):
        key.decapsulate(ct)


# ── HKDF ──


def test_hkdf_rfc5869_case_1():
    ikm = bytes([0x0B] * 22)
    salt = bytes(range(13))
    info = bytes(range(0xF0, 0xFA))
    prk = hkdf_extract(salt, ikm)
    assert prk.hex() == "077709362c2e32df0ddc3f0dc47bba6390b6c73bb50f9c3122ec844ad7c2b3e5"
    assert hkdf_expand(prk, info, 42).hex() == (
        "3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865"
    )
    for bad in (0, 255 * 32 + 1, True):
        with pytest.raises(ValueError):
            hkdf_expand(prk, info, bad)


def test_hkdf_label_layout():
    info = hkdf_label_info("key", b"", 32)
    assert info == b"\x00\x20" + bytes([len(b"dcp-a2a-r2 key")]) + b"dcp-a2a-r2 key" + b"\x00"
    assert len(hkdf_expand_label(bytes(32), "iv", b"", 12)) == 12
    with pytest.raises(ValueError):
        hkdf_label_info("x" * 250, b"", 32)
    with pytest.raises(ValueError):
        hkdf_label_info("key", bytes(256), 32)


# ── Transcript, records, AEAD ──


def test_transcript_is_length_prefixed_and_running():
    t = R2Transcript()
    entries = [b"one", b"", b"three"]
    hashes = [t.add(e) for e in entries]
    assert hashes == [transcript_hash(entries[:k]) for k in (1, 2, 3)]
    assert t.hash(0) == hashlib.sha256(b"dcp-a2a-r2 transcript\x00").digest()
    assert transcript_hash([b"ab", b"c"]) != transcript_hash([b"a", b"bc"])
    assert len(t) == 3 and t.entries() == entries


def test_record_nonce_and_aad():
    iv = bytes(range(12))
    assert record_nonce(iv, 0) == iv
    assert record_nonce(iv, 1)[-1] == iv[-1] ^ 1 and record_nonce(iv, 1)[:4] == iv[:4]
    assert record_nonce(iv, 2**24 - 1)[-3:] == bytes(b ^ 0xFF for b in iv[-3:])
    aad = record_aad(bytes(32), "r2i", 7, 999)
    assert len(aad) == len(b"dcp-a2a-r2 record") + 1 + 32 + 1 + 4 + 8
    assert aad.endswith(b"\x02" + (7).to_bytes(4, "big") + (999).to_bytes(8, "big"))
    assert record_aad(bytes(32), "i2r", 0, 0) != record_aad(bytes(32), "r2i", 0, 0)


def test_aead():
    key, nonce, aad = bytes(32), bytes(12), b"aad"
    sealed = aead_seal(key, nonce, aad, b"plaintext")
    assert len(sealed) == len(b"plaintext") + 16
    assert aead_open(key, nonce, aad, sealed) == b"plaintext"
    flipped = bytearray(sealed)
    flipped[0] ^= 1
    assert aead_open(key, nonce, aad, bytes(flipped)) is None
    assert aead_open(key, nonce, b"other", sealed) is None
    assert aead_open(key, nonce, aad, sealed[:15]) is None


def test_rekey_transcript_hash_binds_epoch_and_both_plaintexts():
    base = rekey_transcript_hash(bytes(32), 1, b"a", b"b")
    assert base != rekey_transcript_hash(bytes(32), 2, b"a", b"b")
    assert base != rekey_transcript_hash(bytes(32), 1, b"ab", b"")
    assert base == hashlib.sha256(
        b"dcp-a2a-r2 rekey\x00" + bytes(32) + (1).to_bytes(4, "big") + (1).to_bytes(4, "big") + b"a"
        + (1).to_bytes(4, "big") + b"b"
    ).digest()


# ── Encodings, times, ingress ──


def test_encodings():
    assert canonical_base64("AAAA", 3) == bytes(3)
    assert canonical_base64("AAAA", 2) is None
    assert canonical_base64("AAB=") is None  # non-zero trailing bits
    assert canonical_base64("AA") is None and canonical_base64(7) is None
    assert is_lower_hex64("a" * 64) and not is_lower_hex64("A" * 64) and not is_lower_hex64("a" * 63)
    assert not is_lower_hex64("a" * 64 + "\n")
    assert constant_time_equal(b"abc", b"abc") and not constant_time_equal(b"abc", b"abd")
    assert not constant_time_equal(b"abc", b"abcd")


def test_times():
    ms = utc_instant_ms("2026-12-01T10:00:00Z")
    assert rfc3339_seconds(ms) == "2026-12-01T10:00:00Z"
    assert rfc3339_seconds(ms + 999) == "2026-12-01T10:00:00Z"  # rounded down
    assert utc_instant_ms("2026-12-01T10:00:00.5Z") == ms + 500
    assert utc_instant_ms("2026-12-01T10:00:00.123456789Z") == ms + 123
    for bad in ("2026-12-01T10:00:00+00:00", "2026-12-01T10:00:00z", "2026-12-01T10:00:00", "2026-12-01T10:00:00Z\n",
                "2026-13-01T10:00:00Z", "２026-12-01T10:00:00Z", 0, None):
        assert utc_instant_ms(bad) is None, bad


def test_ingest_message():
    assert ingest_message(b'{"b":1,"a":[true,null]}', 100) == ({"b": 1, "a": [True, None]}, b'{"a":[true,null],"b":1}')
    assert ingest_message(bytearray(b"{}"), 2) is not None and ingest_message(memoryview(b"{}"), 2) is not None
    for bad in (b'{"a":1,"a":2}', b'{"a":"\\ud800"}', b'{"a":1.0}', b'{"a":-0}', b'{"a":1e2}', b"\xef\xbb\xbf{}",
                b"{} {}", b"\xff", b'{"a":9007199254740992}'):
        assert ingest_message(bad, 100) is None, bad
    assert ingest_message(b"{}", 1) is None  # over the size limit
    assert ingest_message("{}", 10) is None  # type: ignore[arg-type]
    assert R2_DEFAULTS.max_handshake_message_bytes == 2**20 and R2_DEFAULTS.max_record_message_bytes == 2**21
