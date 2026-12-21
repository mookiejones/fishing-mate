"""Deterministic handshake response vectors."""

from __future__ import annotations

import hashlib

import pytest

from fishing_mate.ipilot.protocol import (
    HANDSHAKE_TABLE,
    ProtocolError,
    compute_handshake_response,
)


def _challenge(seed: int) -> bytes:
    return bytes((seed * 17 + i * 13 + 5) & 0xFF for i in range(128))


# Precomputed with the verified formula:
# off = (chal[0] >> 1) & 0x0F
# resp = SHA1(chal[79:120] + T[off:off+32] + chal[3:49]) XOR chal[57:77]
VECTORS = [
    (0, "430007f1fba2c4812bca584d441c44d6a656eae5"),
    (1, "c53dd9603cc90f7dfb8f9f173052fc04b33734d0"),
    (7, "362541c0ec0071b8a0ef4667f30a8c915cbd62a1"),
    (15, "40e7ddc2572f9c5db0bfce958644b02a2a80d5c1"),
    (31, "1886cba81fb1102a434307caa0014f8329ca1946"),
    (165, "59bd6509d1a580ccb6d7b556cb26dd2b57422653"),
]


@pytest.mark.parametrize(("seed", "expected_hex"), VECTORS)
def test_handshake_vectors(seed: int, expected_hex: str) -> None:
    challenge = _challenge(seed)
    response = compute_handshake_response(challenge)
    assert response.hex() == expected_hex
    assert len(response) == 20


def test_handshake_table_is_48_bytes() -> None:
    assert len(HANDSHAKE_TABLE) == 48
    assert HANDSHAKE_TABLE.hex() == (
        "2fd3bb8f8f83eb413cca5a55aed4e44bd175760f6990427ab38f3904b41dd790"
        "f10ea6aad40243897ed97c208bb17c37"
    )


def test_handshake_matches_independent_sha1() -> None:
    challenge = bytes(range(128))
    off = (challenge[0] >> 1) & 0x0F
    digest = hashlib.sha1(
        challenge[79:120] + HANDSHAKE_TABLE[off : off + 32] + challenge[3:49]
    ).digest()
    expected = bytes(a ^ b for a, b in zip(digest, challenge[57:77], strict=True))
    assert compute_handshake_response(challenge) == expected
    assert expected.hex() == "04e33f60dc8b21315325660700d44191943b2944"


def test_handshake_rejects_wrong_challenge_length() -> None:
    with pytest.raises(ProtocolError, match="128 bytes"):
        compute_handshake_response(b"\x00" * 127)


def test_offset_uses_challenge_byte0() -> None:
    zeros = compute_handshake_response(bytes(128))
    ones = compute_handshake_response(bytes([0xFF]) + bytes(127))
    assert zeros != ones
    assert zeros.hex() == "2a8faf213becb18e8876fa063714e1354bfa123d"
