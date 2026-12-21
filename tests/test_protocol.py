"""Frame encoding/decoding and malformed-header coverage."""

from __future__ import annotations

import pytest

from fishing_mate.ipilot.protocol import (
    Cmd,
    FrameDecoder,
    FrameType,
    Op,
    ProtocolError,
    build_command_frame,
    decode_frame,
    decode_header,
    encode_frame,
    handshake_request_frame,
    parse_command_payload,
)


def test_encode_decode_command_frame() -> None:
    raw = build_command_frame(2, Op.CONTROL, Cmd.STATUS_POLL)
    assert raw == bytes.fromhex("50 01 08 00 02 15 f1 00 00 00 00 00")
    frame = decode_frame(raw)
    assert frame.type == FrameType.COMMAND
    assert parse_command_payload(frame.payload) == (2, Op.CONTROL, Cmd.STATUS_POLL)


def test_handshake_request_is_empty_type_04() -> None:
    assert handshake_request_frame() == bytes.fromhex("50 04 00 00")


def test_length_is_little_endian() -> None:
    payload = bytes(range(20))
    raw = encode_frame(FrameType.STATUS, payload)
    assert raw[:4] == bytes.fromhex("50 03 14 00")
    assert decode_frame(raw).payload == payload


def test_decode_header_rejects_bad_start_byte() -> None:
    with pytest.raises(ProtocolError, match="bad frame start"):
        decode_header(bytes.fromhex("51 01 08 00"))


def test_decode_header_rejects_truncated_header() -> None:
    with pytest.raises(ProtocolError, match="header must be 4 bytes"):
        decode_header(bytes.fromhex("50 01 08"))


def test_decode_header_rejects_oversized_payload() -> None:
    with pytest.raises(ProtocolError, match="exceeds"):
        decode_header(bytes.fromhex("50 03 ff 7f"))


def test_decode_frame_rejects_truncated_payload() -> None:
    with pytest.raises(ProtocolError, match="truncated frame payload"):
        decode_frame(bytes.fromhex("50 01 08 00 00 15"))


def test_incremental_decoder_handles_split_frames() -> None:
    decoder = FrameDecoder()
    raw = encode_frame(FrameType.STATUS, bytes(20)) + encode_frame(
        FrameType.END_OF_MESSAGE, b"\x01"
    )
    assert decoder.feed(raw[:3]) == []
    frames = decoder.feed(raw[3:])
    assert [frame.type for frame in frames] == [FrameType.STATUS, FrameType.END_OF_MESSAGE]
    assert frames[1].payload == b"\x01"


def test_incremental_decoder_rejects_malformed_header() -> None:
    decoder = FrameDecoder()
    with pytest.raises(ProtocolError, match="bad frame start"):
        decoder.feed(bytes.fromhex("00 03 14 00"))


def test_command_builder_refuses_firmware_session_commands() -> None:
    with pytest.raises(ProtocolError, match="refusing to emit"):
        build_command_frame(0, Op.SESSION, 0x11)
    with pytest.raises(ProtocolError, match="refusing to emit"):
        build_command_frame(0, Op.SESSION, 0x44)


def test_session_start_command_bytes() -> None:
    raw = build_command_frame(0, Op.SESSION, Cmd.SESSION_START)
    assert raw == bytes.fromhex("50 01 08 00 00 f3 00 00 00 00 00 00")
