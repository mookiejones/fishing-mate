"""Status Record 1 / Record 2 and version-record decoding."""

from __future__ import annotations

from datetime import datetime, timezone

import pytest

from fishing_mate.ipilot.protocol import (
    ProtocolError,
    SteerDirection,
    encode_status_record1,
    parse_status_record1,
    parse_status_record2,
    parse_status_records,
    parse_version_record,
)

RECORD1_EXAMPLE = bytes.fromhex("09 00 00 02 00 40 00 20 00 10 0b 50 00 03 f6 0e 00 00 00 00")
RECORD2_EXAMPLE = bytes.fromhex("02 00 00 00 e7 dc 23 6b 00 00 00 00 00 00 09 09 00 00 00 00")


def test_status_record1_example_payload() -> None:
    rec = parse_status_record1(RECORD1_EXAMPLE)
    assert rec.record_index == 1
    assert rec.spot_lock_alt is False
    assert rec.steering == SteerDirection.NONE
    assert rec.mode == 0
    assert rec.spot_lock is False
    assert rec.speed_half_steps == 0
    assert rec.speed == 0.0
    assert rec.prop_on is False
    assert rec.sog_mph == 0.2
    assert rec.autopilot_on is False
    assert rec.autopilot_alt is False
    assert rec.high_speed_bypass is False
    assert rec.spot_lock_related is True
    assert rec.autopilot_active_prop_off is False
    assert rec.heading_deg == 177
    assert rec.stow_state == 3
    assert rec.deployed is True
    assert rec.stowed is False
    assert rec.cog_deg == 239.375
    assert rec.autopilot_locked_heading_deg == 0
    assert rec.raw == RECORD1_EXAMPLE


def test_status_record2_example_payload() -> None:
    rec = parse_status_record2(RECORD2_EXAMPLE)
    assert rec.record_index == 2
    assert rec.gps_unix_time == 1_797_512_423
    assert rec.gps_utc == datetime(2026, 12, 17, 13, 0, 23, tzinfo=timezone.utc)
    assert rec.byte14 == 9
    assert rec.byte15 == 9
    assert rec.raw == RECORD2_EXAMPLE


def test_combined_status_snapshot() -> None:
    status = parse_status_records(RECORD1_EXAMPLE, RECORD2_EXAMPLE, received_monotonic=12.5)
    assert status.heading_deg == 177
    assert status.cog_deg == 239.375
    assert status.sog_mph == 0.2
    assert status.gps_unix_time == 1_797_512_423
    assert status.received_monotonic == 12.5


def test_status_record1_control_bits() -> None:
    payload = encode_status_record1(
        steering=2,
        mode=3,
        speed_half_steps=15,
        prop_on=True,
        sog_tenths=34,
        autopilot_on=True,
        autopilot_alt=True,
        high_speed_bypass=True,
        spot_lock_related=True,
        autopilot_active_prop_off=True,
        heading_deg=359,
        stow_state=1,
        cog_deg=12.5,
        autopilot_locked_heading_deg=180,
        spot_lock_alt=True,
    )
    rec = parse_status_record1(payload)
    assert rec.steering == SteerDirection.RIGHT
    assert rec.spot_lock is True
    assert rec.spot_lock_alt is True
    assert rec.speed_half_steps == 15
    assert rec.speed == 7.5
    assert rec.prop_on is True
    assert rec.sog_mph == 3.4
    assert rec.autopilot_on is True
    assert rec.autopilot_alt is True
    assert rec.high_speed_bypass is True
    assert rec.autopilot_active_prop_off is True
    assert rec.heading_deg == 359
    assert rec.stowed is True
    assert rec.cog_deg == 12.5
    assert rec.autopilot_locked_heading_deg == 180


def test_speed_half_steps_span_0_to_20() -> None:
    for steps in (0, 1, 10, 20):
        rec = parse_status_record1(encode_status_record1(speed_half_steps=steps))
        assert rec.speed_half_steps == steps
        assert rec.speed == steps / 2.0


def test_status_rejects_wrong_record_index() -> None:
    bad = bytearray(RECORD1_EXAMPLE)
    bad[0] = 0x02
    with pytest.raises(ProtocolError, match="record index 1"):
        parse_status_record1(bytes(bad))
    with pytest.raises(ProtocolError, match="record index 2"):
        parse_status_record2(RECORD1_EXAMPLE)


def test_status_rejects_wrong_length() -> None:
    with pytest.raises(ProtocolError, match="20 bytes"):
        parse_status_record1(b"\x01\x00")


def test_version_record_parser() -> None:
    payload = (543).to_bytes(4, "little") + (1350).to_bytes(4, "little") + (
        454
    ).to_bytes(4, "little") + (2040).to_bytes(4, "little")
    info = parse_version_record(payload)
    assert info.unknown_0 == 543
    assert info.controller_firmware_milli == 1350
    assert info.controller_firmware == 1.350
    assert info.unknown_8 == 454
    assert info.remote_firmware_milli == 2040
    assert info.remote_firmware == 2.040
