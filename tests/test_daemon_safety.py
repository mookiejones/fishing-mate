"""Passive boot, Arm Control, E-Stop / remote override, and Power-Pole interlock."""

from __future__ import annotations

import time
from collections.abc import Callable, Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from fishing_mate.daemon.app import create_app
from fishing_mate.daemon.config import load_config
from fishing_mate.daemon.runtime import Runtime, SafetyError
from fishing_mate.ipilot.protocol import Cmd, Op


def wait_until(predicate: Callable[[], bool], timeout: float = 3.0) -> None:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if predicate():
            return
        time.sleep(0.02)
    raise AssertionError("condition not reached before timeout")


@pytest.fixture
def runtime(tmp_path: Path) -> Iterator[Runtime]:
    config = load_config(tmp_path / "config.yaml")
    rt = Runtime(config=config, mock=True, enable_signalk=False, physics_hz=30.0)
    rt.start()
    try:
        yield rt
    finally:
        rt.stop()


@pytest.fixture
def client(tmp_path: Path) -> Iterator[TestClient]:
    config = load_config(tmp_path / "config.yaml")
    rt = Runtime(config=config, mock=True, enable_signalk=False, physics_hz=30.0)
    app = create_app(rt)
    rt.start()
    with TestClient(app) as test_client:
        yield test_client
    rt.stop()


def control_cmds(runtime: Runtime) -> list[int]:
    assert runtime.motor_sim is not None
    return [cmd for _seq, op, cmd in runtime.motor_sim.command_log if op == Op.CONTROL]


def test_passive_boot_rejects_actuation(runtime: Runtime) -> None:
    state = runtime.snapshot()
    assert state["armed"] is False
    assert state["mode"] == "passive"
    assert state["connected"] is True
    with pytest.raises(SafetyError, match="disarmed"):
        runtime.steer("left")
    with pytest.raises(SafetyError, match="disarmed"):
        runtime.motor_command("prop")
    assert Cmd.STEER_LEFT not in control_cmds(runtime)
    assert Cmd.PROP_TOGGLE not in control_cmds(runtime)
    assert Cmd.STATUS_POLL in control_cmds(runtime)


def test_arm_control_allows_motor_commands(runtime: Runtime) -> None:
    runtime.arm()
    assert runtime.armed is True
    runtime.motor_command("speed-up")
    wait_until(lambda: runtime.motor_sim is not None and runtime.motor_sim.speed_half_steps >= 1)
    runtime.motor_command("prop")
    wait_until(lambda: runtime.motor_sim is not None and runtime.motor_sim.prop_on is True)
    runtime.steer("left")
    wait_until(lambda: runtime.motor_sim is not None and runtime.motor_sim.steering == 1)
    runtime.steer_heartbeat()
    runtime.steer_release()
    wait_until(lambda: runtime.motor_sim is not None and runtime.motor_sim.steering == 0)
    assert Cmd.STEER_RELEASE in control_cmds(runtime)


def test_estop_sends_release_and_disarms(runtime: Runtime) -> None:
    runtime.arm()
    runtime.motor_command("prop")
    wait_until(lambda: runtime.motor_sim is not None and runtime.motor_sim.prop_on is True)
    runtime.steer("right")
    wait_until(lambda: runtime.motor_sim is not None and runtime.motor_sim.steering == 2)
    runtime.estop()
    wait_until(lambda: runtime.motor_sim is not None and runtime.motor_sim.steering == 0)
    wait_until(lambda: runtime.motor_sim is not None and runtime.motor_sim.prop_on is False)
    assert runtime.armed is False
    assert runtime.estop_latched is True
    assert Cmd.STEER_RELEASE in control_cmds(runtime)
    with pytest.raises(SafetyError, match="E-Stop"):
        runtime.arm()
    runtime.clear_estop()
    runtime.arm()
    assert runtime.armed is True


def test_disarm_releases_steer_and_stops_the_prop(runtime: Runtime) -> None:
    runtime.arm()
    runtime.motor_command("prop")
    wait_until(lambda: runtime.motor_sim is not None and runtime.motor_sim.prop_on is True)
    runtime.steer("left")
    wait_until(lambda: runtime.motor_sim is not None and runtime.motor_sim.steering == 1)
    runtime.disarm()
    assert runtime.armed is False
    assert runtime.motor_sim is not None
    assert runtime.motor_sim.steering == 0
    assert runtime.motor_sim.prop_on is False
    cmds = control_cmds(runtime)
    assert Cmd.STEER_RELEASE in cmds
    assert cmds.count(Cmd.PROP_TOGGLE) >= 2  # on, then confirmed off
    # One command at a time: steer release is sent, then the prop-off toggle.
    first_release = min(i for i, cmd in enumerate(cmds) if cmd == Cmd.STEER_RELEASE)
    prop_off_at = max(i for i, cmd in enumerate(cmds) if cmd == Cmd.PROP_TOGGLE)
    assert first_release < prop_off_at


def test_estop_disengages_heading_lock_and_high_speed(runtime: Runtime) -> None:
    runtime.arm()
    runtime.motor_command("prop")
    wait_until(lambda: runtime.motor_sim is not None and runtime.motor_sim.prop_on is True)
    runtime.motor_command("autopilot")
    wait_until(lambda: runtime.motor_sim is not None and runtime.motor_sim.autopilot_on is True)
    runtime.motor_command("hsb")
    wait_until(lambda: runtime.motor_sim is not None and runtime.motor_sim.high_speed_bypass is True)
    runtime.motor_command("spot-lock")
    wait_until(lambda: runtime.motor_sim is not None and runtime.motor_sim.mode == 3)
    runtime.steer("right")
    wait_until(lambda: runtime.motor_sim is not None and runtime.motor_sim.steering == 2)
    runtime.estop()
    assert runtime.motor_sim is not None
    assert runtime.motor_sim.steering == 0
    assert runtime.motor_sim.prop_on is False
    assert runtime.motor_sim.mode == 0
    assert runtime.motor_sim.autopilot_on is False
    assert runtime.motor_sim.high_speed_bypass is False
    assert runtime.armed is False
    assert runtime.estop_latched is True
    cmds = control_cmds(runtime)
    assert Cmd.AUTOPILOT_TOGGLE in cmds
    assert Cmd.HIGH_SPEED_BYPASS_TOGGLE in cmds
    assert Cmd.SPOT_LOCK_TOGGLE in cmds


def test_remote_override_releases_and_drops_to_passive(runtime: Runtime) -> None:
    runtime.arm()
    runtime.steer("left")
    wait_until(lambda: runtime.motor_sim is not None and runtime.motor_sim.steering == 1)
    runtime.simulate_remote_override()
    wait_until(lambda: Cmd.STEER_RELEASE in control_cmds(runtime))
    assert runtime.armed is False
    assert runtime.remote_override is True
    with pytest.raises(SafetyError, match="disarmed"):
        runtime.motor_command("speed-up")


def test_power_pole_interlock_blocks_prop_until_override(runtime: Runtime) -> None:
    runtime.physics.power_pole.angle_deg = 90.0
    runtime.physics.power_pole.target_deg = 90.0
    runtime.arm()
    assert runtime.snapshot()["power_pole"]["interlock_active"] is True
    with pytest.raises(SafetyError, match="interlock"):
        runtime.motor_command("prop")
    assert runtime.motor_sim is not None
    assert runtime.motor_sim.prop_on is False
    runtime.set_soft_lock_override(True)
    runtime.motor_command("prop")
    wait_until(lambda: runtime.motor_sim is not None and runtime.motor_sim.prop_on is True)


def test_sim_link_loss_restores_after_watchdog(runtime: Runtime) -> None:
    runtime.simulate_link_loss(True)
    wait_until(lambda: runtime.snapshot()["connected"] is False, timeout=2.0)
    time.sleep(1.4)
    runtime.simulate_link_loss(False)
    wait_until(lambda: runtime.snapshot()["connected"] is True, timeout=8.0)
    assert runtime.snapshot()["connected"] is True


def test_api_passive_boot_and_arm(client: TestClient) -> None:
    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.json()["armed"] is False
    denied = client.post("/api/motor", json={"name": "prop"})
    assert denied.status_code == 409
    armed = client.post("/api/arm")
    assert armed.status_code == 200
    assert armed.json()["armed"] is True
    estop = client.post("/api/estop")
    assert estop.status_code == 200
    assert estop.json()["armed"] is False
    assert estop.json()["estop"] is True
