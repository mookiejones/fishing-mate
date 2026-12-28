"""Live-mode telemetry must come from i-Pilot / Signal K, never frozen sim defaults."""

from __future__ import annotations

import math
import time
from collections.abc import Callable, Iterator
from pathlib import Path

import pytest

from fishing_mate.daemon.config import load_config
from fishing_mate.daemon.runtime import Runtime
from fishing_mate.daemon.signalk import boat_telemetry_delta
from fishing_mate.daemon.telemetry import LiveTelemetry
from fishing_mate.ipilot.protocol import parse_status_records
from fishing_mate.ipilot.transport import MockTransport, SimulatedMotor


def wait_until(predicate: Callable[[], bool], timeout: float = 3.0) -> None:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if predicate():
            return
        time.sleep(0.02)
    raise AssertionError("condition not reached before timeout")


@pytest.fixture
def live_runtime(tmp_path: Path) -> Iterator[tuple[Runtime, SimulatedMotor]]:
    motor = SimulatedMotor(heading_deg=211, sog_tenths=17, cog_deg=198.5)
    config = load_config(tmp_path / "config.yaml")
    rt = Runtime(
        config=config,
        mock=False,
        enable_signalk=False,
        physics_hz=30.0,
        transport_factory=lambda: MockTransport(motor),
    )
    rt.start()
    try:
        yield rt, motor
    finally:
        rt.stop()


def test_live_mode_uses_ipilot_heading_speed_and_course(live_runtime: tuple[Runtime, SimulatedMotor]) -> None:
    rt, motor = live_runtime
    wait_until(lambda: rt.snapshot()["boat"]["heading_deg"] == 211)
    state = rt.snapshot()
    assert state["mock"] is False
    assert state["boat"]["heading_deg"] == 211
    assert state["boat"]["sog_mph"] == pytest.approx(1.7)
    assert state["boat"]["cog_deg"] == pytest.approx(198.5)
    assert state["freshness"]["heading"]["source"] == "ipilot"
    assert state["freshness"]["heading"]["live"] is True
    # Sim physics starts at heading 90. Live mode must not keep showing that.
    assert state["boat"]["heading_deg"] != 90

    motor.heading_deg = 45
    motor.sog_tenths = 32
    wait_until(lambda: rt.snapshot()["boat"]["heading_deg"] == 45)
    assert rt.snapshot()["boat"]["sog_mph"] == pytest.approx(3.2)


def test_live_mode_marks_unsourced_depth_position_and_pole_unavailable(
    live_runtime: tuple[Runtime, SimulatedMotor],
) -> None:
    rt, _motor = live_runtime
    state = rt.snapshot()
    assert state["freshness"]["depth"]["available"] is False
    assert state["freshness"]["depth"]["live"] is False
    assert state["freshness"]["position"]["live"] is False
    assert state["freshness"]["power_pole"]["live"] is False
    assert state["power_pole"]["available"] is False
    assert "Power-Pole angle unavailable." in state["warnings"]
    # Frozen sim defaults must not be published as live Signal K values.
    paths = {item["path"] for item in boat_telemetry_delta(state)["updates"][0]["values"]}
    assert "environment.depth.belowTransducer" not in paths
    assert "navigation.position" not in paths
    assert "fishingMate.powerPole.angle" not in paths
    assert "navigation.headingTrue" in paths


def test_live_mode_ingests_signalk_position_depth_and_pole(
    live_runtime: tuple[Runtime, SimulatedMotor],
) -> None:
    rt, _motor = live_runtime
    rt._on_signalk_delta(
        {
            "updates": [
                {
                    "source": {"label": "nmea2000", "type": "NMEA2000"},
                    "values": [
                        {"path": "navigation.position", "value": {"latitude": 28.41, "longitude": -80.61}},
                        {"path": "environment.depth.belowTransducer", "value": 1.8},
                        {"path": "fishingMate.powerPole.angle", "value": math.radians(82.0)},
                    ],
                }
            ]
        }
    )
    state = rt.snapshot()
    assert state["boat"]["lat"] == pytest.approx(28.41)
    assert state["boat"]["lon"] == pytest.approx(-80.61)
    assert state["boat"]["depth_m"] == pytest.approx(1.8)
    assert state["power_pole"]["angle_deg"] == pytest.approx(82.0)
    assert state["power_pole"]["interlock_active"] is True
    assert state["freshness"]["position"]["source"] == "signalk"
    assert state["freshness"]["depth"]["live"] is True
    assert state["freshness"]["power_pole"]["live"] is True
    paths = {item["path"] for item in boat_telemetry_delta(state)["updates"][0]["values"]}
    assert "navigation.position" in paths
    assert "environment.depth.belowTransducer" in paths


def test_own_signalk_echo_is_ignored() -> None:
    live = LiveTelemetry()
    live.ingest_signalk(
        {
            "updates": [
                {
                    "source": {"label": "fishing-mate"},
                    "values": [{"path": "environment.depth.belowTransducer", "value": 9.9}],
                }
            ]
        }
    )
    assert live.sample("depth") is None


def test_stale_ipilot_heading_is_not_live() -> None:
    live = LiveTelemetry()
    rec1 = SimulatedMotor(heading_deg=123).status_record1()
    rec2 = SimulatedMotor().status_record2()
    status = parse_status_records(rec1, rec2, received_monotonic=1.0)
    live.update_from_ipilot(status, now=10.0)
    fresh = live.freshness(now=11.0)
    assert fresh["heading"]["live"] is True
    stale = live.freshness(now=13.0)
    assert stale["heading"]["available"] is True
    assert stale["heading"]["stale"] is True
    assert stale["heading"]["live"] is False
    assert stale["heading"]["age_s"] == pytest.approx(3.0)


def test_mock_mode_still_reports_sim_readings_as_live(tmp_path: Path) -> None:
    config = load_config(tmp_path / "config.yaml")
    rt = Runtime(config=config, mock=True, enable_signalk=False, physics_hz=30.0)
    rt.start()
    try:
        state = rt.snapshot()
        assert state["mock"] is True
        assert state["freshness"]["heading"]["source"] == "sim"
        assert state["freshness"]["depth"]["live"] is True
        assert state["power_pole"]["available"] is True
        assert "Power-Pole angle unavailable." not in state["warnings"]
    finally:
        rt.stop()
