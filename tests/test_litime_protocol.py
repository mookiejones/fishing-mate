"""Synthetic-frame tests for the LiTime read-only protocol."""

from __future__ import annotations

import inspect

import pytest

from fishing_mate.litime import protocol
from fishing_mate.litime.protocol import (
    FORBIDDEN_WRITE_COMMANDS,
    READ_ONLY_COMMANDS,
    FrameError,
    PasswordRequiredError,
    ReadOnlyError,
    assemble_frames,
    assert_read_only_request,
    build_read_request,
    checksum,
    decode_protection_flags,
    decode_status,
    encode_status_frame,
    password_required_from_manufacturer,
    status_request,
)


def test_status_request_matches_documented_bytes() -> None:
    assert status_request() == bytes.fromhex("000004011355aa17")
    assert build_read_request(0x16) == bytes.fromhex("000004011655aa1a")
    assert build_read_request(0x43) == bytes.fromhex("000004014355aa47")
    assert build_read_request(0x10) == bytes.fromhex("000004011055aa14")
    assert build_read_request(0x41) == bytes.fromhex("000004014155aa45")


def test_checksum_skips_address_byte() -> None:
    frame = status_request()
    assert checksum(frame) == 0x17
    assert frame[-1] == 0x17


@pytest.mark.parametrize("cmd", sorted(FORBIDDEN_WRITE_COMMANDS))
def test_allowlist_refuses_every_write_command(cmd: int) -> None:
    with pytest.raises(ReadOnlyError):
        build_read_request(cmd)


def test_public_api_cannot_build_control_commands() -> None:
    public = {
        name
        for name, value in inspect.getmembers(protocol)
        if not name.startswith("_") and callable(value)
    }
    assert "build_read_request" in public
    assert "build_command" not in public
    assert "build_write" not in public
    source = inspect.getsource(protocol)
    for opcode in ("0x0C", "0x0D", "0x60"):
        # Opcodes may appear in the forbidden set / comments, never as a builder.
        assert f"build_read_request({opcode}" not in source
    crafted = bytes.fromhex("000004010d55aa11")
    with pytest.raises(ReadOnlyError):
        assert_read_only_request(crafted)
    for cmd in READ_ONLY_COMMANDS:
        assert_read_only_request(build_read_request(cmd))


def test_reassembly_uses_length_field_not_v1_marker() -> None:
    v1 = encode_status_frame(variant="v1")
    v2 = encode_status_frame(variant="v2", battery_voltage_v=51.2, cell_voltages_v=(3.2,) * 16)
    assert len(v1) == 105
    assert v1[2] == 0x65
    assert len(v2) == 153
    assert v2[2] == 0x95
    buf = bytearray()
    frames = assemble_frames(buf, v1[:40])
    assert frames == []
    frames = assemble_frames(buf, v1[40:] + v2[:10])
    assert frames == [v1]
    frames = assemble_frames(buf, v2[10:])
    assert frames == [v2]
    assert buf == bytearray()


def test_checksum_rejection() -> None:
    frame = bytearray(encode_status_frame())
    frame[-1] ^= 0xFF
    with pytest.raises(FrameError, match="checksum"):
        decode_status(bytes(frame))


def test_v1_decode_scaling_signed_current_and_twelve_cells() -> None:
    cells = tuple(3.35 for _ in range(12))
    frame = encode_status_frame(
        variant="v1",
        battery_voltage_v=40.2,
        output_voltage_v=40.1,
        cell_voltages_v=cells,
        current_a=-12.5,
        temperatures_c=(23.0, 27.0, 0.0, 0.0, 0.0),
        remaining_ah=49.5,
        full_ah=50.0,
        nominal_ah=50.0,
        soc_percent=99,
        soh_percent=100,
        discharge_cycles=7,
        protect_status=0x00000020,
        other_info=0x80,
    )
    status = decode_status(frame)
    assert status.variant == "v1"
    assert status.frame_len == 105
    assert status.battery_voltage_v == pytest.approx(40.2)
    assert status.current_a == pytest.approx(-12.5)
    assert status.soc_percent == 99
    assert status.remaining_ah == pytest.approx(49.5)
    assert status.live_cells_v == pytest.approx(cells)
    assert len(status.cell_voltages_v) == 16
    assert status.cell_voltages_v[12:] == (0.0, 0.0, 0.0, 0.0)
    assert status.cell_temperature_c == 23.0
    assert status.mosfet_temperature_c == 27.0
    assert status.discharge_cycles == 7
    assert status.protection_flags == ("over_discharge",)
    assert status.discharge_enabled is False


def test_v2_decode_uses_shifted_offsets() -> None:
    frame = encode_status_frame(
        variant="v2",
        battery_voltage_v=51.2,
        cell_voltages_v=tuple(3.2 for _ in range(16)),
        current_a=4.25,
        temperatures_c=(18.0, 21.0) + (0.0,) * 11,
        remaining_ah=80.0,
        soc_percent=80,
        discharge_cycles=3,
    )
    status = decode_status(frame)
    assert status.variant == "v2"
    assert status.frame_len == 153
    assert status.battery_voltage_v == pytest.approx(51.2)
    assert status.current_a == pytest.approx(4.25)
    assert len(status.cell_voltages_v) == 32
    assert status.soc_percent == 80
    assert status.discharge_cycles == 3


def test_nonzero_status_byte_is_rejected() -> None:
    frame = encode_status_frame(status_byte=0x01)
    with pytest.raises(FrameError, match="status byte"):
        decode_status(frame)


def test_password_frame_is_detected_not_parsed_as_status() -> None:
    buf = bytearray()
    frames = assemble_frames(buf, bytes((0xFB, 0x01, 0x02, 0xBB)))
    assert frames == [bytes((0xFB, 0x01, 0x02, 0xBB))]
    with pytest.raises(PasswordRequiredError):
        decode_status(frames[0])


def test_password_advertisement_flag() -> None:
    payload = bytes((0, 0, 0, 0, 0, 0, 0x50, 0))
    assert password_required_from_manufacturer({0xB0B4: payload}) is True
    assert password_required_from_manufacturer({0xB0B4: payload[:6]}) is False
    assert password_required_from_manufacturer({}) is False


def test_protection_bits_match_app_table() -> None:
    mask = 0x00000004 | 0x00000100 | 0x00004000
    assert decode_protection_flags(mask) == ("over_charge", "high_temp", "short_circuit")
