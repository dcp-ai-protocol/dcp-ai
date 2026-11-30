"""Key rotation records (spec/DCP-AI-v2.0.md § 11.1): the shared vectors every SDK must
agree on (tests/interop/v2/key_rotation_vectors.json), and a record the typed vectors
cannot hold."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from dcp_ai.providers.ed25519_provider import Ed25519Provider
from dcp_ai.providers.ml_dsa_65_provider import MlDsa65Provider
from dcp_ai.v2 import verify_key_rotation
from dcp_ai.v2.crypto_registry import AlgorithmRegistry

VECTORS_PATH = Path(__file__).resolve().parent.parent.parent.parent / "tests" / "interop" / "v2" / "key_rotation_vectors.json"
REFUSED = {"valid": False, "pop_valid": False, "auth_valid": True}


@pytest.fixture(scope="module")
def V():
    with open(VECTORS_PATH) as f:
        return json.load(f)


@pytest.fixture(scope="module")
def registry():
    r = AlgorithmRegistry()
    r.register_signer(Ed25519Provider())
    r.register_signer(MlDsa65Provider())
    return r


async def outcome(registry, record, old_key, new_key):
    try:
        valid, pop_valid, auth_valid = await verify_key_rotation(registry, record, old_key, new_key)
    except Exception as e:  # a vector must give a result
        return f"raised {type(e).__name__}: {e}"
    return {"valid": valid, "pop_valid": pop_valid, "auth_valid": auth_valid}


@pytest.mark.asyncio
async def test_every_case(V, registry):
    assert len(V["cases"]) == 23
    wrong = []
    for c in V["cases"]:
        got = await outcome(registry, c["record"], c["old_public_key_b64"], c["new_public_key_b64"])
        if got != c["expect"]:
            wrong.append(f"{c['name']}: got {got}, want {c['expect']}")
    assert wrong == []


def test_every_group(V):
    assert {c["group"] for c in V["cases"]} == {"controls", "substitution", "record", "derivation", "encoding"}


@pytest.mark.asyncio
async def test_a_record_without_the_new_key_it_would_register_is_refused(V, registry):
    c = next(x for x in V["cases"] if x["name"] == "ed25519_to_ed25519")
    keys = (c["old_public_key_b64"], c["new_public_key_b64"])
    without = {k: v for k, v in c["record"].items() if k != "new_key"}
    assert await outcome(registry, without, *keys) == REFUSED
    assert await outcome(registry, {**c["record"], "new_key": None}, *keys) == REFUSED
