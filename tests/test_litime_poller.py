"""Poller deferral, mock reads, stale Signal K, and allowlisted writes."""

from __future__ import annotations

from pathlib import Path

import pytest

from fishing_mate.daemon.config import load_config
from fishing_mate.daemon.runtime import Runtime
from fishing_mate.litime.activity import ActivityDecision, activity_blocks_read
from fishing_mate.litime.config import clamp_interval_s, settings_from_config
from fishing_mate.litime.poller import BatteryPoller
from fishing_mate.litime.protocol import ReadOnlyError, build_read_request
from fishing_mate.litime.signalk import battery_delta
from fishing_mate.litime.transport import MockBatteryTransport, SimulatedBattery


def _settings(tmp_path: Path, **_kwargs):
    return settings_from_config(load_config(tmp_path / "config.yaml"), mock=True)


def test_interval_clamped_to_60_120() -> None:
    assert clamp_interval_s(5) == 60
    assert clamp_interval_s(90) == 90
    assert clamp_interval_s(300) == 120


def test_mock_read_publishes_si_units(tmp_path: Path) -> None:
    settings = _settings(tmp_path)
    battery = SimulatedBattery()
    poller = BatteryPoller(
        settings,
        transport=MockBatteryTransport(battery),
        activity=lambda: ActivityDecision(False, "idle", True),
    )
    status = poller.read_once()
    assert status.frame_len == 105
    assert status.battery_voltage_v == pytest.approx(40.2)
    assert battery.last_request == bytes.fromhex("000004011355aa17")
    delta = poller.state.last_delta
    assert delta is not None
    paths = {item["path"]: item["value"] for item in delta["updates"][0]["values"]}
    assert paths["electrical.batteries.bow.voltage"] == pytest.approx(40.2)
    assert paths["electrical.batteries.bow.capacity.stateOfCharge"] == pytest.approx(0.99)
    assert paths["electrical.batteries.bow.temperature"] == pytest.approx(24.0 + 273.15)
    remaining_j = 49.5 * 3600 * 38.4
    assert paths["electrical.batteries.bow.capacity.remaining"] == pytest.approx(remaining_j)
    assert paths["electrical.batteries.bow.cells.1.voltage"] == pytest.approx(40.2 / 12)
    assert "electrical.batteries.bow.cells.13.voltage" not in paths


def test_cycle_defers_while_ipilot_busy_and_does_not_read(tmp_path: Path) -> None:
    settings = _settings(tmp_path)
    battery = SimulatedBattery()
    poller = BatteryPoller(
        settings,
        transport=MockBatteryTransport(battery),
        activity=lambda: ActivityDecision(True, "steer-held", True),
    )
    assert poller.cycle() is None
    assert battery.requests == []
    assert poller.state.deferred == 1


def test_missed_reads_mark_stale_then_unavailable(tmp_path: Path) -> None:
    settings = _settings(tmp_path)
    battery = SimulatedBattery()
    transport = MockBatteryTransport(battery)
    poller = BatteryPoller(
        settings,
        transport=transport,
        activity=lambda: ActivityDecision(False, "idle", True),
    )
    battery.fail_next = True
    assert poller.cycle() is None
    assert poller.state.stale is False
    battery.fail_next = True
    assert poller.cycle() is None
    assert poller.state.stale is True
    paths = {item["path"]: item["value"] for item in poller.state.last_delta["updates"][0]["values"]}
    assert paths["fishingMate.batteries.bow.stale"] is True
    battery.fail_next = True
    poller.cycle()
    assert poller.state.unavailable is True


def test_password_advertisement_is_reported_without_writes(tmp_path: Path) -> None:
    settings = _settings(tmp_path)
    battery = SimulatedBattery(password_required=True)
    poller = BatteryPoller(
        settings,
        transport=MockBatteryTransport(battery),
        activity=lambda: ActivityDecision(False, "idle", True),
    )
    assert poller.cycle() is None
    assert poller.state.password_required is True
    assert battery.requests == [bytes.fromhex("000004011355aa17")]


def test_transport_refuses_discharge_off_frame() -> None:
    transport = MockBatteryTransport()
    with pytest.raises(ReadOnlyError):
        transport.read_frames(bytes.fromhex("000004010d55aa11"))
    transport.read_frames(build_read_request(0x13))


def test_activity_payload_defers_on_steer_not_on_idle() -> None:
    idle = activity_blocks_read({"control_busy": False, "steering": 0, "steer_held": False})
    assert idle.defer is False
    busy = activity_blocks_read({"steer_held": True, "reason": "steer-held"})
    assert busy.defer is True
    steering = activity_blocks_read({"steering": 1})
    assert steering.defer is True


def test_runtime_activity_endpoint_reports_steer_hold(tmp_path: Path) -> None:
    config = load_config(tmp_path / "config.yaml")
    rt = Runtime(config=config, mock=True, enable_signalk=False)
    rt.start()
    try:
        idle = rt.ipilot_activity()
        assert idle["defer_battery_read"] is False
        rt.arm()
        rt.steer("left")
        busy = rt.ipilot_activity()
        assert busy["defer_battery_read"] is True
        assert busy["steer_held"] is True
        rt.steer_release()
    finally:
        rt.stop()


def test_battery_delta_uses_signalk_shape() -> None:
    from fishing_mate.litime.protocol import decode_status, encode_status_frame

    status = decode_status(encode_status_frame())
    delta = battery_delta(status)
    assert delta["context"] == "vessels.self"
    assert delta["updates"][0]["source"]["label"] == "fishing-mate-litime"
