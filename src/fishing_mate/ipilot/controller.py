"""Thread-safe i-Pilot controller: handshake, poll loop, and gated commands."""

from __future__ import annotations

import threading
import time
from collections import deque
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from typing import Final

from fishing_mate.ipilot.protocol import (
    FRAME_HEADER_LEN,
    HANDSHAKE_ACK_SEQ,
    HANDSHAKE_CHALLENGE_LEN,
    Cmd,
    Frame,
    FrameType,
    MotorStatus,
    Op,
    ProtocolError,
    SteerDirection,
    VersionInfo,
    build_command_frame,
    compute_handshake_response,
    decode_header,
    handshake_request_frame,
    handshake_response_frame,
    next_seq,
    parse_status_records,
    parse_version_record,
)
from fishing_mate.ipilot.transport import Transport, TransportError

StatusCallback = Callable[[MotorStatus], None]
ConnectionCallback = Callable[[bool, str], None]
TransportFactory = Callable[[], Transport]

DEFAULT_POLL_INTERVAL_S: Final = 0.5
DEFAULT_HEADER_TIMEOUT_S: Final = 2.0
DEFAULT_PAYLOAD_TIMEOUT_S: Final = 0.5
DEFAULT_LINK_WATCHDOG_S: Final = 1.25
DEFAULT_RECONNECT_WAIT_S: Final = 1.7
DEFAULT_HSB_POLL_DELAY_S: Final = 1.0
DEFAULT_COMMAND_GAP_S: Final = 0.005
DEFAULT_MAX_STEER_HOLD_S: Final = 8.0
DEFAULT_STATUS_FRESH_S: Final = 1.25
MAX_FRAMES_PER_MESSAGE: Final = 16


class ControllerError(RuntimeError):
    """Raised when the controller cannot complete a requested operation."""


class ReadOnlyError(ControllerError):
    """Raised when a control command is requested in read-only mode."""


class StaleStatusError(ControllerError):
    """Raised when an idempotent helper cannot trust the latest motor status."""


@dataclass(frozen=True, slots=True)
class ControllerConfig:
    poll_interval_s: float = DEFAULT_POLL_INTERVAL_S
    header_timeout_s: float = DEFAULT_HEADER_TIMEOUT_S
    payload_timeout_s: float = DEFAULT_PAYLOAD_TIMEOUT_S
    link_watchdog_s: float = DEFAULT_LINK_WATCHDOG_S
    reconnect_wait_s: float = DEFAULT_RECONNECT_WAIT_S
    hsb_poll_delay_s: float = DEFAULT_HSB_POLL_DELAY_S
    command_gap_s: float = DEFAULT_COMMAND_GAP_S
    max_steer_hold_s: float = DEFAULT_MAX_STEER_HOLD_S
    status_fresh_s: float = DEFAULT_STATUS_FRESH_S
    read_only: bool = False
    auto_reconnect: bool = True


@dataclass(slots=True)
class _QueuedCommand:
    op: int
    cmd: int
    done: threading.Event
    error: list[BaseException]


class IPilotController:
    """Background poll/command loop for a Minn Kota i-Pilot motor.

    Safety:
    - One ``0x01`` frame is in flight at a time; each waits for ``0x02``.
    - Steer hold sends ``0xFE`` on each poll tick and ``0xFF`` on release,
      cancel, stop, disconnect, max-hold timeout, or link loss.
    - Firmware update commands are never queued or sent.
    """

    def __init__(
        self,
        transport_factory: TransportFactory,
        *,
        config: ControllerConfig | None = None,
        on_status: StatusCallback | None = None,
        on_connection: ConnectionCallback | None = None,
    ) -> None:
        self._factory = transport_factory
        self.config = config or ControllerConfig()
        self._on_status = on_status
        self._on_connection = on_connection

        self._transport: Transport | None = None
        self._thread: threading.Thread | None = None
        self._stop = threading.Event()
        self._connected = threading.Event()
        self._lock = threading.RLock()
        self._queue: deque[_QueuedCommand] = deque()
        self._queue_cv = threading.Condition(self._lock)

        self._seq = 0
        self._status: MotorStatus | None = None
        self._version: VersionInfo | None = None
        self._last_poll_monotonic = 0.0
        self._steer_held = False
        self._steer_direction = 0
        self._steer_hold_started = 0.0
        self._hsb_hold_poll_until = 0.0
        self._last_error: str | None = None
        self._in_flight = False
        self._control_in_flight = False
        self._reconnecting = False

    # ------------------------------------------------------------------
    # Lifecycle
    # ------------------------------------------------------------------

    def connect(self) -> None:
        """Open the transport, handshake, start the session, and begin polling."""
        with self._lock:
            if self._thread is not None and self._thread.is_alive():
                raise ControllerError("controller is already connected")
            self._stop.clear()
            self._seq = 0
            self._status = None
            self._version = None
            self._last_poll_monotonic = 0.0
            self._steer_held = False
            self._steer_direction = 0
            self._hsb_hold_poll_until = 0.0
            self._last_error = None
        self._open_and_handshake()
        thread = threading.Thread(
            target=self._run_loop, name="ipilot-controller", daemon=True
        )
        self._thread = thread
        thread.start()

    def disconnect(self) -> None:
        """Stop the loop, release steering, and close the socket."""
        self._stop.set()
        with self._queue_cv:
            self._queue_cv.notify_all()
        thread = self._thread
        if thread is not None and thread.is_alive() and thread is not threading.current_thread():
            thread.join(timeout=5.0)
        self._thread = None
        self._shutdown_link(send_release=True, reason="disconnect")

    def __enter__(self) -> IPilotController:
        self.connect()
        return self

    def __exit__(self, *exc: object) -> None:
        self.disconnect()

    # ------------------------------------------------------------------
    # Snapshots
    # ------------------------------------------------------------------

    @property
    def connected(self) -> bool:
        return self._connected.is_set()

    @property
    def read_only(self) -> bool:
        return self.config.read_only

    @property
    def last_error(self) -> str | None:
        with self._lock:
            return self._last_error

    @property
    def version(self) -> VersionInfo | None:
        with self._lock:
            return self._version

    @property
    def steer_held(self) -> bool:
        with self._lock:
            return self._steer_held

    def activity_snapshot(self) -> dict[str, bool | int | str]:
        """Read-only view used by the LiTime poller. Never blocks motor I/O.

        Regular 0.5 s status polls are *not* busy: the battery reader only
        yields while steering, a control command is queued or in flight, or
        the link is reconnecting.
        """
        with self._lock:
            held = self._steer_held
            queued = bool(self._queue)
            control_in_flight = self._control_in_flight
            reconnecting = self._reconnecting
            status = self._status
        steering = int(status.steering) if status is not None else 0
        motor_steering = steering != int(SteerDirection.NONE)
        reasons: list[str] = []
        if held:
            reasons.append("steer-held")
        if queued or control_in_flight:
            reasons.append("control-traffic")
        if reconnecting:
            reasons.append("reconnecting")
        if motor_steering:
            reasons.append("motor-steering")
        busy = bool(reasons)
        return {
            "connected": self.connected,
            "steer_held": held,
            "steering": steering,
            "control_busy": busy,
            "reconnecting": reconnecting,
            "defer_battery_read": busy,
            "reason": ",".join(reasons) if reasons else "idle",
        }

    def latest_status(self) -> MotorStatus | None:
        with self._lock:
            return self._status

    def wait_for_status(self, timeout: float = 3.0) -> MotorStatus:
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            status = self.latest_status()
            if status is not None:
                return status
            if self._stop.is_set():
                break
            time.sleep(0.01)
        raise ControllerError("timed out waiting for motor status")

    # ------------------------------------------------------------------
    # High-level commands
    # ------------------------------------------------------------------

    def steer_left(self) -> None:
        self._begin_steer(int(Cmd.STEER_LEFT), direction=1)

    def steer_right(self) -> None:
        self._begin_steer(int(Cmd.STEER_RIGHT), direction=2)

    def steer_release(self) -> None:
        self._require_control()
        with self._lock:
            held = self._steer_held
            self._steer_held = False
            self._steer_direction = 0
        if held or self.connected:
            self._enqueue_and_wait(Op.CONTROL, Cmd.STEER_RELEASE)

    def steer_pulse(self, direction: str, duration_s: float) -> None:
        """Hold steer for *duration_s*, then always release."""
        if duration_s < 0:
            raise ValueError("duration_s must be >= 0")
        starter = self.steer_left if direction.lower() in {"left", "l", "1"} else None
        if starter is None:
            if direction.lower() in {"right", "r", "2"}:
                starter = self.steer_right
            else:
                raise ValueError("direction must be 'left' or 'right'")
        starter()
        try:
            time.sleep(duration_s)
        finally:
            self.steer_release()

    @contextmanager
    def steering(self, direction: str) -> Iterator[None]:
        """Context manager that holds steer and releases on exit."""
        if direction.lower() in {"left", "l", "1"}:
            self.steer_left()
        elif direction.lower() in {"right", "r", "2"}:
            self.steer_right()
        else:
            raise ValueError("direction must be 'left' or 'right'")
        try:
            yield
        finally:
            self.steer_release()

    def speed_up(self) -> None:
        self._control(Cmd.SPEED_UP)

    def speed_down(self) -> None:
        self._control(Cmd.SPEED_DOWN)

    def toggle_prop(self) -> None:
        self._control(Cmd.PROP_TOGGLE)

    def toggle_spot_lock(self) -> None:
        self._control(Cmd.SPOT_LOCK_TOGGLE)

    def toggle_autopilot(self) -> None:
        self._control(Cmd.AUTOPILOT_TOGGLE)

    def toggle_high_speed_bypass(self) -> None:
        self._control(Cmd.HIGH_SPEED_BYPASS_TOGGLE)

    def set_prop(self, on: bool) -> None:
        self._set_flag(on, current=lambda status: status.prop_on, toggle=self.toggle_prop, name="prop")

    def set_spot_lock(self, on: bool) -> None:
        self._set_flag(
            on, current=lambda status: status.spot_lock, toggle=self.toggle_spot_lock, name="spot-lock"
        )

    def set_autopilot(self, on: bool) -> None:
        self._set_flag(
            on,
            current=lambda status: status.autopilot_on,
            toggle=self.toggle_autopilot,
            name="heading-lock",
        )

    def set_high_speed_bypass(self, on: bool) -> None:
        self._set_flag(
            on,
            current=lambda status: status.high_speed_bypass,
            toggle=self.toggle_high_speed_bypass,
            name="high-speed",
        )

    def _set_flag(
        self,
        on: bool,
        *,
        current: Callable[[MotorStatus], bool],
        toggle: Callable[[], None],
        name: str,
    ) -> None:
        """Toggle only when needed, then confirm the motor reports the new state.

        Each toggle is one queued frame that waits for its ``0x02`` ack. Frames
        are never pipelined.
        """
        status = self._require_fresh_status()
        if current(status) == on:
            return
        toggle()
        status = self._require_fresh_status()
        if current(status) != on:
            raise ControllerError(f"{name} did not confirm {'on' if on else 'off'}")

    # ------------------------------------------------------------------
    # Internals
    # ------------------------------------------------------------------

    def _require_control(self) -> None:
        if self.config.read_only:
            raise ReadOnlyError("controller is in read-only mode")
        if not self.connected:
            raise ControllerError("controller is not connected")

    def _control(self, cmd: Cmd) -> None:
        self._require_control()
        self._enqueue_and_wait(Op.CONTROL, cmd)

    def _begin_steer(self, cmd: int, direction: int) -> None:
        self._require_control()
        with self._lock:
            self._steer_held = True
            self._steer_direction = direction
            self._steer_hold_started = time.monotonic()
        try:
            self._enqueue_and_wait(Op.CONTROL, cmd)
        except Exception:
            with self._lock:
                self._steer_held = False
                self._steer_direction = 0
            raise

    def _require_fresh_status(self) -> MotorStatus:
        self._require_control()
        status = self.latest_status()
        if status is None:
            raise StaleStatusError("no motor status available")
        age = time.monotonic() - status.received_monotonic
        if age > self.config.status_fresh_s:
            raise StaleStatusError(
                f"motor status is stale ({age:.3f}s > {self.config.status_fresh_s:.3f}s)"
            )
        if not self.connected:
            raise StaleStatusError("controller is disconnected")
        return status

    def _enqueue_and_wait(self, op: int, cmd: int, timeout: float = 5.0) -> None:
        if op == Op.SESSION and cmd != Cmd.SESSION_START:
            raise ControllerError("firmware/session commands other than F3 00 are forbidden")
        if cmd in {0x11, 0x44} and op == Op.SESSION:
            raise ControllerError("firmware update commands are forbidden")
        item = _QueuedCommand(op=int(op), cmd=int(cmd), done=threading.Event(), error=[])
        with self._queue_cv:
            if self._stop.is_set():
                raise ControllerError("controller is stopping")
            self._queue.append(item)
            self._queue_cv.notify_all()
        if not item.done.wait(timeout):
            raise ControllerError(f"timed out waiting for command 0x{int(cmd):02x}")
        if item.error:
            raise ControllerError(str(item.error[0])) from item.error[0]

    def _open_and_handshake(self) -> None:
        transport = self._factory()
        transport.open()
        self._transport = transport
        try:
            self._handshake_and_session()
        except Exception:
            transport.close()
            self._transport = None
            self._connected.clear()
            raise
        self._connected.set()
        self._notify_connection(True, "connected")

    def _handshake_and_session(self) -> None:
        transport = self._require_transport()
        transport.send(handshake_request_frame())
        frames = self._read_message()
        challenge = next(
            (
                frame.payload
                for frame in frames
                if frame.type == FrameType.HANDSHAKE
                and len(frame.payload) == HANDSHAKE_CHALLENGE_LEN
            ),
            None,
        )
        if challenge is None:
            raise ProtocolError("handshake challenge missing")
        ack = frames[-1]
        if ack.type != FrameType.END_OF_MESSAGE or not ack.payload:
            raise ProtocolError("handshake ack missing")
        if ack.payload[0] != HANDSHAKE_ACK_SEQ:
            raise ProtocolError(
                f"handshake ack seq 0x{ack.payload[0]:02x}, expected 0x{HANDSHAKE_ACK_SEQ:02x}"
            )
        response = compute_handshake_response(challenge)
        transport.send(handshake_response_frame(response))
        seq = self._take_seq()
        transport.send(build_command_frame(seq, Op.SESSION, Cmd.SESSION_START))
        start_frames = self._read_message()
        version_payload = next(
            (frame.payload for frame in start_frames if frame.type == FrameType.VERSION),
            None,
        )
        if version_payload is None:
            raise ProtocolError("version record missing after F3 00")
        self._expect_ack(start_frames, seq)
        version = parse_version_record(version_payload)
        with self._lock:
            self._version = version
            # Handshake can take longer than the 1.25 s poll watchdog after a
            # reconnect wait (~1.7 s). Treat session start as a fresh link.
            self._last_poll_monotonic = time.monotonic()

    def _run_loop(self) -> None:
        next_poll = time.monotonic()
        try:
            # First poll immediately so callers get a snapshot quickly.
            self._poll_once()
            next_poll = time.monotonic() + self.config.poll_interval_s
            while not self._stop.is_set():
                self._enforce_steer_watchdog()
                drained = self._drain_commands()
                now = time.monotonic()
                if drained:
                    if time.monotonic() < self._hsb_hold_poll_until:
                        next_poll = self._hsb_hold_poll_until
                    else:
                        next_poll = time.monotonic() + self.config.poll_interval_s
                    continue
                if now >= self._hsb_hold_poll_until and now >= next_poll:
                    self._poll_once()
                    next_poll = time.monotonic() + self.config.poll_interval_s
                    continue
                wait = 0.02
                with self._queue_cv:
                    if not self._queue and not self._stop.is_set():
                        self._queue_cv.wait(timeout=wait)
        except Exception as exc:
            self._set_error(str(exc))
            if self.config.auto_reconnect and not self._stop.is_set():
                self._reconnect_after_loss(str(exc))
                if not self._stop.is_set() and self.connected:
                    self._run_loop()
                    return
        finally:
            if self._stop.is_set():
                self._release_steer_best_effort()

    def _drain_commands(self) -> bool:
        drained = False
        while not self._stop.is_set():
            with self._lock:
                if not self._queue:
                    break
                item = self._queue.popleft()
            drained = True
            try:
                self._send_command(item.op, item.cmd)
                if item.cmd == Cmd.HIGH_SPEED_BYPASS_TOGGLE:
                    self._hsb_hold_poll_until = time.monotonic() + self.config.hsb_poll_delay_s
                    self._wait_until(self._hsb_hold_poll_until)
                self._poll_once(ignore_watchdog=item.cmd == Cmd.HIGH_SPEED_BYPASS_TOGGLE)
            except Exception as exc:
                item.error.append(exc)
                item.done.set()
                raise
            item.done.set()
            with self._lock:
                more = bool(self._queue)
            if more:
                time.sleep(self.config.command_gap_s)
        return drained

    def _wait_until(self, deadline: float) -> None:
        while not self._stop.is_set():
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                return
            time.sleep(min(0.02, remaining))

    def _poll_once(self, *, ignore_watchdog: bool = False) -> None:
        if not ignore_watchdog:
            self._check_link_watchdog()
        with self._lock:
            held = self._steer_held
        if held:
            self._send_command(Op.CONTROL, Cmd.STEER_HOLD)
        frames = self._send_command(Op.CONTROL, Cmd.STATUS_POLL)
        records = [frame.payload for frame in frames if frame.type == FrameType.STATUS]
        if len(records) < 2:
            raise ProtocolError(f"status poll returned {len(records)} records, expected 2")
        status = parse_status_records(records[0], records[1], time.monotonic())
        with self._lock:
            self._status = status
            self._last_poll_monotonic = status.received_monotonic
            self._hsb_hold_poll_until = 0.0
        if self._on_status is not None:
            self._on_status(status)

    def _send_command(self, op: int, cmd: int) -> list[Frame]:
        if self._in_flight:
            raise ControllerError("refusing to pipeline 0x01 frames")
        if op == Op.SESSION and cmd != Cmd.SESSION_START:
            raise ControllerError("firmware update commands are forbidden")
        transport = self._require_transport()
        seq = self._take_seq()
        frame = build_command_frame(seq, op, cmd)
        self._in_flight = True
        control = op == Op.CONTROL and cmd != Cmd.STATUS_POLL
        if control:
            with self._lock:
                self._control_in_flight = True
        try:
            transport.send(frame)
            frames = self._read_message()
            self._expect_ack(frames, seq)
            return frames
        finally:
            self._in_flight = False
            if control:
                with self._lock:
                    self._control_in_flight = False

    def _read_message(self) -> list[Frame]:
        transport = self._require_transport()
        frames: list[Frame] = []
        while True:
            if len(frames) >= MAX_FRAMES_PER_MESSAGE:
                raise ProtocolError("too many frames before end-of-message")
            header = transport.recv_exact(FRAME_HEADER_LEN, self.config.header_timeout_s)
            frame_type, length = decode_header(header)
            payload = (
                transport.recv_exact(length, self.config.payload_timeout_s) if length else b""
            )
            frames.append(Frame(frame_type, payload))
            if frame_type == FrameType.END_OF_MESSAGE:
                return frames

    def _expect_ack(self, frames: list[Frame], seq: int) -> None:
        if not frames or frames[-1].type != FrameType.END_OF_MESSAGE:
            raise ProtocolError("missing end-of-message ack")
        payload = frames[-1].payload
        if len(payload) != 1:
            raise ProtocolError("ack payload must be 1 byte")
        if payload[0] != (seq & 0x03):
            raise ProtocolError(
                f"ack seq 0x{payload[0]:02x} does not match sent seq 0x{seq:02x}"
            )

    def _take_seq(self) -> int:
        with self._lock:
            seq = self._seq
            self._seq = next_seq(self._seq)
            return seq

    def _enforce_steer_watchdog(self) -> None:
        with self._lock:
            held = self._steer_held
            started = self._steer_hold_started
        if held and (time.monotonic() - started) > self.config.max_steer_hold_s:
            try:
                self._send_command(Op.CONTROL, Cmd.STEER_RELEASE)
            finally:
                with self._lock:
                    self._steer_held = False
                    self._steer_direction = 0

    def _check_link_watchdog(self) -> None:
        with self._lock:
            last = self._last_poll_monotonic
        if last <= 0:
            return
        age = time.monotonic() - last
        if age > self.config.link_watchdog_s:
            raise TimeoutError(f"link watchdog: {age:.3f}s without a successful poll")

    def _reconnect_after_loss(self, reason: str) -> None:
        with self._lock:
            self._reconnecting = True
        self._notify_connection(False, reason)
        self._shutdown_link(send_release=True, reason=reason)
        while not self._stop.is_set():
            time.sleep(self.config.reconnect_wait_s)
            if self._stop.is_set():
                with self._lock:
                    self._reconnecting = False
                return
            try:
                with self._lock:
                    self._seq = 0
                    self._steer_held = False
                    self._steer_direction = 0
                self._open_and_handshake()
                self._poll_once()
                with self._lock:
                    self._reconnecting = False
                return
            except Exception as exc:
                self._set_error(str(exc))
                self._shutdown_link(send_release=False, reason=str(exc))
        with self._lock:
            self._reconnecting = False

    def _release_steer_best_effort(self) -> None:
        with self._lock:
            held = self._steer_held
            self._steer_held = False
            self._steer_direction = 0
        transport = self._transport
        if transport is None or not transport.connected:
            return
        try:
            seq = self._take_seq()
            transport.send(build_command_frame(seq, Op.CONTROL, Cmd.STEER_RELEASE))
            frames = self._read_message()
            self._expect_ack(frames, seq)
        except Exception:
            pass

    def _shutdown_link(self, *, send_release: bool, reason: str) -> None:
        if send_release:
            self._release_steer_best_effort()
        with self._lock:
            self._steer_held = False
            self._steer_direction = 0
            transport = self._transport
            self._transport = None
        if transport is not None:
            try:
                transport.close()
            except Exception:
                pass
        was_connected = self._connected.is_set()
        self._connected.clear()
        if was_connected:
            self._notify_connection(False, reason)

    def _require_transport(self) -> Transport:
        transport = self._transport
        if transport is None or not transport.connected:
            raise TransportError("transport is not connected")
        return transport

    def _notify_connection(self, connected: bool, reason: str) -> None:
        if self._on_connection is not None:
            try:
                self._on_connection(connected, reason)
            except Exception:
                pass

    def _set_error(self, message: str) -> None:
        with self._lock:
            self._last_error = message
