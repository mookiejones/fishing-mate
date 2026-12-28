"""Controller loop, safety, reconnect, and idempotent helpers against MockTransport."""

from __future__ import annotations

import time
from collections.abc import Callable

import pytest

from fishing_mate.ipilot.controller import (
    ControllerConfig,
    IPilotController,
    ReadOnlyError,
    StaleStatusError,
)
from fishing_mate.ipilot.protocol import Cmd, Op
from fishing_mate.ipilot.transport import MockTransport, SimulatedMotor


def wait_until(predicate: Callable[[], bool], timeout: float = 3.0) -> None:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if predicate():
            return
        time.sleep(0.01)
    raise AssertionError("condition not reached before timeout")


def make_controller(
    motor: SimulatedMotor | None = None,
    **config_kwargs: object,
) -> tuple[IPilotController, SimulatedMotor]:
    motor = motor or SimulatedMotor()
    defaults: dict[str, object] = {
        "poll_interval_s": 0.05,
        "header_timeout_s": 0.3,
        "payload_timeout_s": 0.2,
        "link_watchdog_s": 1.25,
        "reconnect_wait_s": 0.05,
        "hsb_poll_delay_s": 0.25,
        "command_gap_s": 0.005,
        "max_steer_hold_s": 8.0,
        "status_fresh_s": 1.25,
        "auto_reconnect": True,
    }
    defaults.update(config_kwargs)
    controller = IPilotController(
        lambda: MockTransport(motor),
        config=ControllerConfig(**defaults),  # type: ignore[arg-type]
    )
    return controller, motor


def control_cmds(motor: SimulatedMotor) -> list[int]:
    return [cmd for _seq, op, cmd in motor.command_log if op == Op.CONTROL]


def test_connect_handshake_and_status_poll() -> None:
    controller, motor = make_controller()
    try:
        controller.connect()
        status = controller.wait_for_status()
        assert controller.connected
        assert controller.version is not None
        assert controller.version.controller_firmware == 1.350
        assert status.heading_deg == 177
        assert status.gps_unix_time == 1_797_512_423
        assert any(op == Op.SESSION and cmd == Cmd.SESSION_START for _s, op, cmd in motor.command_log)
        assert Cmd.STATUS_POLL in control_cmds(motor)
    finally:
        controller.disconnect()


def test_rolling_sequence_wraps_0_to_3() -> None:
    controller, motor = make_controller()
    try:
        controller.connect()
        controller.wait_for_status()
        wait_until(lambda: len(motor.command_log) >= 8)
        seqs = [seq for seq, _op, _cmd in motor.command_log]
        assert seqs[0] == 0
        for prev, cur in zip(seqs, seqs[1:], strict=False):
            assert cur == (prev + 1) & 0x03
        assert set(seqs) == {0, 1, 2, 3}
    finally:
        controller.disconnect()


def test_command_queue_speed_and_toggles() -> None:
    controller, motor = make_controller()
    try:
        controller.connect()
        controller.wait_for_status()
        controller.speed_up()
        controller.speed_up()
        controller.speed_down()
        wait_until(lambda: motor.speed_half_steps == 1)
        controller.toggle_prop()
        wait_until(lambda: motor.prop_on is True)
        controller.toggle_spot_lock()
        wait_until(lambda: motor.mode == 3)
        controller.toggle_autopilot()
        wait_until(lambda: motor.autopilot_on is True)
        cmds = control_cmds(motor)
        assert cmds.count(Cmd.SPEED_UP) == 2
        assert cmds.count(Cmd.SPEED_DOWN) == 1
        assert Cmd.PROP_TOGGLE in cmds
        assert Cmd.SPOT_LOCK_TOGGLE in cmds
        assert Cmd.AUTOPILOT_TOGGLE in cmds
    finally:
        controller.disconnect()


def test_steer_hold_sends_fe_and_release_sends_ff() -> None:
    controller, motor = make_controller(poll_interval_s=0.08)
    try:
        controller.connect()
        controller.wait_for_status()
        controller.steer_left()
        wait_until(lambda: motor.steering == 1)
        wait_until(lambda: Cmd.STEER_HOLD in control_cmds(motor), timeout=1.0)
        assert controller.steer_held
        controller.steer_release()
        wait_until(lambda: motor.steering == 0)
        assert Cmd.STEER_RELEASE in control_cmds(motor)
        assert controller.steer_held is False
    finally:
        controller.disconnect()


def test_steer_hold_watchdog_releases() -> None:
    controller, motor = make_controller(max_steer_hold_s=0.25, poll_interval_s=0.05)
    try:
        controller.connect()
        controller.wait_for_status()
        controller.steer_right()
        wait_until(lambda: motor.steering == 2)
        wait_until(lambda: motor.steering == 0, timeout=2.0)
        assert Cmd.STEER_RELEASE in control_cmds(motor)
        assert controller.steer_held is False
    finally:
        controller.disconnect()


def test_disconnect_releases_held_steer() -> None:
    controller, motor = make_controller()
    controller.connect()
    controller.wait_for_status()
    controller.steer_left()
    wait_until(lambda: motor.steering == 1)
    controller.disconnect()
    assert Cmd.STEER_RELEASE in control_cmds(motor)


def test_hsb_delays_next_poll() -> None:
    controller, motor = make_controller(poll_interval_s=0.05, hsb_poll_delay_s=0.3)
    poll_times: list[float] = []
    original = motor._handle_command

    def wrapped(payload: bytes) -> None:
        if len(payload) >= 3 and payload[2] == Cmd.STATUS_POLL:
            poll_times.append(time.monotonic())
        original(payload)

    motor._handle_command = wrapped  # type: ignore[method-assign]
    try:
        controller.connect()
        controller.wait_for_status()
        wait_until(lambda: len(poll_times) >= 2)
        t_hsb = time.monotonic()
        controller.toggle_high_speed_bypass()
        wait_until(lambda: motor.high_speed_bypass is True)
        wait_until(lambda: any(t > t_hsb for t in poll_times), timeout=2.0)
        first_after = min(t for t in poll_times if t > t_hsb)
        assert first_after - t_hsb >= 0.25
    finally:
        controller.disconnect()


def test_reconnect_after_watchdog_window() -> None:
    """Reconnect wait can exceed the 1.25 s poll watchdog; the first poll must still succeed."""
    controller, motor = make_controller(
        header_timeout_s=0.15,
        payload_timeout_s=0.1,
        reconnect_wait_s=0.05,
        poll_interval_s=0.05,
        link_watchdog_s=0.2,
    )
    try:
        controller.connect()
        controller.wait_for_status()
        motor.drop_replies = True
        wait_until(lambda: controller.connected is False, timeout=2.0)
        time.sleep(0.45)
        motor.drop_replies = False
        wait_until(lambda: controller.connected is True, timeout=2.0)
        wait_until(lambda: controller.latest_status() is not None, timeout=2.0)
        time.sleep(0.3)
        assert controller.connected
    finally:
        controller.disconnect()


def test_reconnect_after_timeout() -> None:
    controller, motor = make_controller(
        header_timeout_s=0.15,
        payload_timeout_s=0.1,
        reconnect_wait_s=0.05,
        poll_interval_s=0.05,
    )
    connections: list[bool] = []
    controller._on_connection = lambda connected, _reason: connections.append(connected)
    try:
        controller.connect()
        controller.wait_for_status()
        motor.drop_replies = True
        wait_until(lambda: controller.connected is False, timeout=2.0)
        motor.drop_replies = False
        wait_until(lambda: controller.connected is True, timeout=2.0)
        wait_until(lambda: controller.latest_status() is not None, timeout=2.0)
        assert False in connections
        assert connections[-1] is True
        session_starts = [
            1
            for _seq, op, cmd in motor.command_log
            if op == Op.SESSION and cmd == Cmd.SESSION_START
        ]
        assert len(session_starts) >= 2
    finally:
        controller.disconnect()


def test_idempotent_set_helpers() -> None:
    controller, motor = make_controller()
    try:
        controller.connect()
        controller.wait_for_status()
        before = control_cmds(motor).count(Cmd.PROP_TOGGLE)
        controller.set_prop(False)
        time.sleep(0.1)
        assert control_cmds(motor).count(Cmd.PROP_TOGGLE) == before
        controller.set_prop(True)
        wait_until(lambda: motor.prop_on is True)
        controller.set_prop(True)
        time.sleep(0.1)
        assert motor.prop_on is True
        assert control_cmds(motor).count(Cmd.PROP_TOGGLE) == before + 1

        controller.set_spot_lock(True)
        wait_until(lambda: motor.mode == 3)
        controller.set_spot_lock(True)
        time.sleep(0.1)
        assert control_cmds(motor).count(Cmd.SPOT_LOCK_TOGGLE) == 1

        controller.set_autopilot(True)
        wait_until(lambda: motor.autopilot_on is True)
        controller.set_high_speed_bypass(True)
        wait_until(lambda: motor.high_speed_bypass is True)
        controller.set_autopilot(True)
        controller.set_high_speed_bypass(True)
        time.sleep(0.15)
        assert control_cmds(motor).count(Cmd.AUTOPILOT_TOGGLE) == 1
        assert control_cmds(motor).count(Cmd.HIGH_SPEED_BYPASS_TOGGLE) == 1
    finally:
        controller.disconnect()


def test_set_helpers_refuse_stale_or_disconnected_status() -> None:
    controller, _motor = make_controller(
        status_fresh_s=0.01, poll_interval_s=1.0, auto_reconnect=False
    )
    controller.connect()
    controller.wait_for_status()
    time.sleep(0.05)
    with pytest.raises(StaleStatusError):
        controller.set_prop(True)
    controller.disconnect()
    with pytest.raises(Exception):
        controller.set_prop(False)


def test_read_only_blocks_control_commands() -> None:
    controller, motor = make_controller(read_only=True)
    try:
        controller.connect()
        controller.wait_for_status()
        with pytest.raises(ReadOnlyError):
            controller.toggle_prop()
        with pytest.raises(ReadOnlyError):
            controller.steer_left()
        assert Cmd.PROP_TOGGLE not in control_cmds(motor)
        assert Cmd.STEER_LEFT not in control_cmds(motor)
        assert Cmd.STATUS_POLL in control_cmds(motor)
    finally:
        controller.disconnect()


def test_controller_never_logs_firmware_commands() -> None:
    controller, motor = make_controller()
    try:
        controller.connect()
        controller.wait_for_status()
        controller.speed_up()
        firmware = [
            (op, cmd)
            for _seq, op, cmd in motor.command_log
            if (op == Op.SESSION and cmd in {0x11, 0x44})
        ]
        assert firmware == []
        assert all(frame.type != 0x06 for frame in motor.frames_in)
    finally:
        controller.disconnect()


def test_steer_pulse_always_releases() -> None:
    controller, motor = make_controller()
    try:
        controller.connect()
        controller.wait_for_status()
        controller.steer_pulse("left", 0.12)
        assert motor.steering == 0
        assert Cmd.STEER_LEFT in control_cmds(motor)
        assert Cmd.STEER_RELEASE in control_cmds(motor)
    finally:
        controller.disconnect()
