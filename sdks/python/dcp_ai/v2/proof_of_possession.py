"""
DCP v2.0 Proof of Possession (PoP) for key registration and rotation.
"""

from __future__ import annotations

import base64
from typing import Any

from dcp_ai.v2.canonicalize import canonicalize_v2
from dcp_ai.v2.composite_sig import SignatureEntry
from dcp_ai.v2.crypto_provider import CryptoProvider, derive_kid
from dcp_ai.v2.crypto_registry import AlgorithmRegistry
from dcp_ai.v2.domain_separation import DCP_CONTEXTS, domain_separated_message
from dcp_ai.v2.verify import _canonical_b64_bytes


async def generate_registration_pop(
    registry: AlgorithmRegistry,
    challenge: dict[str, str],
    alg: str,
    secret_key_b64: str,
) -> SignatureEntry:
    """Generate a proof-of-possession for initial key registration.

    The key signs a challenge payload containing its own kid + agent_id + timestamp
    under the ProofOfPossession context.
    """
    provider = registry.get_signer(alg)
    canonical = canonicalize_v2(challenge)
    dsm = domain_separated_message(
        DCP_CONTEXTS["ProofOfPossession"],
        canonical.encode("utf-8"),
    )
    sig = await provider.sign(dsm, secret_key_b64)

    return SignatureEntry(
        alg=alg,
        kid=challenge["kid"],
        sig_b64=base64.b64encode(sig).decode("ascii"),
    )


async def verify_registration_pop(
    registry: AlgorithmRegistry,
    challenge: dict[str, str],
    pop: SignatureEntry,
    public_key_b64: str,
) -> bool:
    """Verify a proof-of-possession for key registration.

    False without a challenge, or with one whose kid, agent_id, timestamp or nonce
    is missing or empty: a proof over it can be signed in advance.
    """
    required = ("kid", "agent_id", "timestamp", "nonce")
    if not isinstance(challenge, dict) or not all(
        isinstance(challenge.get(k), str) and challenge[k] for k in required
    ):
        return False
    provider = registry.get_signer(pop["alg"])
    canonical = canonicalize_v2(challenge)
    dsm = domain_separated_message(
        DCP_CONTEXTS["ProofOfPossession"],
        canonical.encode("utf-8"),
    )
    sig = base64.b64decode(pop["sig_b64"])
    return await provider.verify(dsm, sig, public_key_b64)


async def create_key_rotation(
    registry: AlgorithmRegistry,
    old_kid: str,
    old_alg: str,
    old_secret_key_b64: str,
    new_kid: str,
    new_alg: str,
    new_secret_key_b64: str,
    new_public_key_b64: str,
    timestamp: str,
    expires_at: str | None = None,
) -> dict[str, Any]:
    """Create a key rotation record with proof-of-possession.

    The new key signs (old_kid + new_kid + timestamp) under KeyRotation context.
    The old key counter-signs to authorize the rotation.
    """
    rotation_payload: dict[str, str] = {
        "old_kid": old_kid,
        "new_kid": new_kid,
        "timestamp": timestamp,
    }
    canonical = canonicalize_v2(rotation_payload)
    dsm = domain_separated_message(
        DCP_CONTEXTS["KeyRotation"],
        canonical.encode("utf-8"),
    )

    new_provider = registry.get_signer(new_alg)
    old_provider = registry.get_signer(old_alg)

    pop_sig = await new_provider.sign(dsm, new_secret_key_b64)
    auth_sig = await old_provider.sign(dsm, old_secret_key_b64)

    return {
        "type": "key_rotation",
        "old_kid": old_kid,
        "new_kid": new_kid,
        "new_key": {
            "kid": new_kid,
            "alg": new_alg,
            "public_key_b64": new_public_key_b64,
            "created_at": timestamp,
            "expires_at": expires_at,
            "status": "active",
        },
        "timestamp": timestamp,
        "proof_of_possession": SignatureEntry(
            alg=new_alg,
            kid=new_kid,
            sig_b64=base64.b64encode(pop_sig).decode("ascii"),
        ),
        "authorization_sig": SignatureEntry(
            alg=old_alg,
            kid=old_kid,
            sig_b64=base64.b64encode(auth_sig).decode("ascii"),
        ),
    }


def _is_kid_of(kid: Any, alg: Any, public_key_b64: Any) -> bool:
    """Whether `kid` identifies this public key under `alg`: canonical base64, and the kid derived from it (V2-13)."""
    raw = _canonical_b64_bytes(public_key_b64)
    return raw is not None and isinstance(alg, str) and derive_kid(alg, raw) == kid


async def verify_key_rotation(
    registry: AlgorithmRegistry,
    record: dict[str, Any],
    old_public_key_b64: str,
    new_public_key_b64: str,
) -> tuple[bool, bool, bool]:
    """Verify a key rotation record (both PoP and authorization signatures).

    The signatures cover {old_kid, new_kid, timestamp}: kids, not keys. So each key
    counts only when the signed kid is derived from it, and the record's ``new_key``
    only when it is the key verified: same kid, algorithm and ``public_key_b64``.
    ``new_key.created_at``, ``expires_at`` and ``status`` are not signed.

    Returns (valid, pop_valid, auth_valid).
    """
    rotation_payload: dict[str, str] = {
        "old_kid": record["old_kid"],
        "new_kid": record["new_kid"],
        "timestamp": record["timestamp"],
    }
    canonical = canonicalize_v2(rotation_payload)
    dsm = domain_separated_message(
        DCP_CONTEXTS["KeyRotation"],
        canonical.encode("utf-8"),
    )

    pop = record["proof_of_possession"]
    auth = record["authorization_sig"]
    new_key = record.get("new_key")
    if not isinstance(new_key, dict):
        new_key = {}

    new_provider = registry.get_signer(pop["alg"])
    old_provider = registry.get_signer(auth["alg"])

    new_key_bound = (
        pop["kid"] == record["new_kid"]
        and new_key.get("kid") == record["new_kid"]
        and new_key.get("alg") == pop["alg"]
        and new_key.get("public_key_b64") == new_public_key_b64
        and _is_kid_of(record["new_kid"], pop["alg"], new_public_key_b64)
    )
    old_key_bound = auth["kid"] == record["old_kid"] and _is_kid_of(record["old_kid"], auth["alg"], old_public_key_b64)

    pop_sig = base64.b64decode(pop["sig_b64"])
    auth_sig = base64.b64decode(auth["sig_b64"])

    pop_valid = new_key_bound and await new_provider.verify(dsm, pop_sig, new_public_key_b64)
    auth_valid = old_key_bound and await old_provider.verify(dsm, auth_sig, old_public_key_b64)

    return (pop_valid and auth_valid, pop_valid, auth_valid)
