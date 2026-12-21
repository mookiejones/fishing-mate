"""Pluggable SPP transports and an in-memory i-Pilot motor simulator.

Runtime Bluetooth I/O uses the Python standard library only:
macOS serial devices via ``os`` / ``termios`` / ``select``, and Linux/Jetson
RFCOMM via ``socket.AF_BLUETOOTH``.
"""

from __future__ import annotations

import glob
import os
import re
import select
import socket
import subprocess
import sys
import threading
import time
from collections import deque
from typing import Protocol, runtime_checkable

from fishing_mate.ipilot.protocol import (
    COMMAND_PAYLOAD_LEN,
    HANDSHAKE_ACK_SEQ,
    HANDSHAKE_CHALLENGE_LEN,
    HANDSHAKE_RESPONSE_LEN,
    Cmd,
    Frame,
    FrameDecoder,
    FrameType,
    Op,
    ProtocolError,
    StowState,
    compute_handshake_response,
    encode_frame,
    encode_status_record1,
    encode_status_record2,
    encode_version_record,
    end_of_message_frame,
    parse_command_payload,
)

SPP_UUID = "00001101-0000-1000-8000-00805F9B34FB"


class TransportError(ConnectionError):
    """Raised when a transport cannot open, read, or write."""


@runtime_checkable
class Transport(Protocol):
    """Byte-stream transport used by ``IPilotController``."""

    def open(self) -> None:
        """Open or reopen the underlying link."""

    def send(self, data: bytes) -> None:
        """Write *data* to the motor."""

    def recv_exact(self, n: int, timeout: float) -> bytes:
        """Read exactly *n* bytes or raise ``TimeoutError`` / ``ConnectionError``."""

    def close(self) -> None:
        """Close the link. Safe to call more than once."""

    @property
    def connected(self) -> bool:
        """True while the link is open."""


def find_macos_ipilot_port() -> str | None:
    """Return the first ``/dev/cu.*iPilot*`` or ``/dev/cu.*i-Pilot*`` device."""
    candidates = sorted(
        glob.glob("/dev/cu.*iPilot*") + glob.glob("/dev/cu.*i-Pilot*")
    )
    # Skip i-Pilot Link devices, matching the Android app's device filter.
    filtered = [
        path
        for path in candidates
        if "Link" not in os.path.basename(path) and "link" not in os.path.basename(path)
    ]
    return filtered[0] if filtered else None


def find_linux_spp_channel(addr: str) -> int:
    """Look up the Serial Port Profile RFCOMM channel via ``sdptool``.

    Falls back to channel 1 when SDP lookup is unavailable.
    """
    try:
        out = subprocess.check_output(
            ["sdptool", "search", "--bdaddr", addr, "SP"],
            stderr=subprocess.STDOUT,
            text=True,
            timeout=10,
        )
        match = re.search(r"Channel:\s*(\d+)", out)
        if match:
            return int(match.group(1))
    except (OSError, subprocess.SubprocessError):
        pass
    return 1


class MacSerialTransport:
    """macOS / POSIX raw serial transport for ``/dev/cu.*iPilot*`` devices."""

    def __init__(self, device: str | None = None) -> None:
        self.device = device
        self._fd: int | None = None

    def open(self) -> None:
        self.close()
        path = self.device or find_macos_ipilot_port()
        if not path:
            ports = sorted(glob.glob("/dev/cu.*"))
            listed = "\n  ".join(ports) if ports else "(none)"
            raise TransportError(
                "No /dev/cu.*iPilot* port found. Pair the motor, then pass --device. "
                f"Available /dev/cu.* ports:\n  {listed}"
            )
        self.device = path
        fd = os.open(path, os.O_RDWR | os.O_NOCTTY | os.O_NONBLOCK)
        try:
            import termios

            attrs = termios.tcgetattr(fd)
            attrs[0] = 0
            attrs[1] = 0
            attrs[2] = (attrs[2] & ~(termios.CSIZE | termios.PARENB)) | (
                termios.CS8 | termios.CREAD | termios.CLOCAL
            )
            attrs[3] = 0
            termios.tcsetattr(fd, termios.TCSANOW, attrs)
        except Exception:
            os.close(fd)
            raise
        self._fd = fd

    def send(self, data: bytes) -> None:
        fd = self._require_fd()
        view = memoryview(data)
        sent = 0
        deadline = time.monotonic() + 5.0
        while sent < len(data):
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise TimeoutError("Timed out writing to serial port")
            _, writable, _ = select.select([], [fd], [], remaining)
            if not writable:
                continue
            sent += os.write(fd, view[sent:])

    def recv_exact(self, n: int, timeout: float) -> bytes:
        fd = self._require_fd()
        buf = bytearray()
        deadline = time.monotonic() + timeout
        while len(buf) < n:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise TimeoutError(f"Timed out waiting for {n} bytes (got {len(buf)})")
            readable, _, _ = select.select([fd], [], [], remaining)
            if not readable:
                continue
            chunk = os.read(fd, n - len(buf))
            if not chunk:
                raise TransportError("Serial port closed")
            buf.extend(chunk)
        return bytes(buf)

    def close(self) -> None:
        if self._fd is not None:
            try:
                os.close(self._fd)
            except OSError:
                pass
            self._fd = None

    @property
    def connected(self) -> bool:
        return self._fd is not None

    def _require_fd(self) -> int:
        if self._fd is None:
            raise TransportError("Serial port is not open")
        return self._fd


class LinuxRfcommTransport:
    """Linux/Jetson Bluetooth Classic RFCOMM socket (SPP)."""

    def __init__(self, mac: str, channel: int | None = None) -> None:
        self.mac = mac
        self.channel = channel
        self._sock: socket.socket | None = None

    def open(self) -> None:
        self.close()
        if not hasattr(socket, "AF_BLUETOOTH") or not hasattr(socket, "BTPROTO_RFCOMM"):
            raise TransportError(
                "This Python build does not support Bluetooth RFCOMM sockets"
            )
        channel = self.channel if self.channel is not None else find_linux_spp_channel(self.mac)
        self.channel = channel
        sock = socket.socket(socket.AF_BLUETOOTH, socket.SOCK_STREAM, socket.BTPROTO_RFCOMM)
        sock.settimeout(10.0)
        try:
            sock.connect((self.mac, channel))
        except OSError as exc:
            sock.close()
            raise TransportError(
                f"RFCOMM connect to {self.mac} channel {channel} failed: {exc}"
            ) from exc
        self._sock = sock

    def send(self, data: bytes) -> None:
        sock = self._require_sock()
        sock.sendall(data)

    def recv_exact(self, n: int, timeout: float) -> bytes:
        sock = self._require_sock()
        sock.settimeout(timeout)
        buf = bytearray()
        deadline = time.monotonic() + timeout
        while len(buf) < n:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise TimeoutError(f"Timed out waiting for {n} bytes (got {len(buf)})")
            sock.settimeout(remaining)
            try:
                chunk = sock.recv(n - len(buf))
            except socket.timeout as exc:
                raise TimeoutError(
                    f"Timed out waiting for {n} bytes (got {len(buf)})"
                ) from exc
            if not chunk:
                raise TransportError("RFCOMM connection closed by motor")
            buf.extend(chunk)
        return bytes(buf)

    def close(self) -> None:
        if self._sock is not None:
            try:
                self._sock.close()
            except OSError:
                pass
            self._sock = None

    @property
    def connected(self) -> bool:
        return self._sock is not None

    def _require_sock(self) -> socket.socket:
        if self._sock is None:
            raise TransportError("RFCOMM socket is not open")
        return self._sock


class SimulatedMotor:
    """Stateful in-memory i-Pilot motor for offline tests and ``--mock`` mode.

    Implements the real handshake, ``F3 00`` version reply, ``15 F1`` two-record
    status replies, toggle commands, speed steps, and steer press/hold/release.
    Fault injection can drop replies, emit a bad header, or disconnect.
    """

    def __init__(
        self,
        *,
        challenge: bytes | None = None,
        gps_unix_time: int = 1_797_512_423,
        heading_deg: int = 177,
        cog_deg: float = 239.375,
        sog_tenths: int = 2,
    ) -> None:
        if challenge is None:
            challenge = bytes((i * 7 + 3) & 0xFF for i in range(HANDSHAKE_CHALLENGE_LEN))
        if len(challenge) != HANDSHAKE_CHALLENGE_LEN:
            raise ValueError("challenge must be 128 bytes")
        self.challenge = challenge
        self.gps_unix_time = gps_unix_time
        self.heading_deg = heading_deg
        self.cog_deg = cog_deg
        self.sog_tenths = sog_tenths

        self.steering = 0
        self.mode = 0
        self.speed_half_steps = 0
        self.prop_on = False
        self.autopilot_on = False
        self.high_speed_bypass = False
        self.spot_lock_related = True
        self.stow_state = int(StowState.DEPLOYED)
        self.autopilot_locked_heading_deg = 0

        self.handshake_complete = False
        self.session_started = False
        self.connected = False
        self.command_log: list[tuple[int, int, int]] = []
        self.frames_in: list[Frame] = []

        self.drop_replies = False
        self.bad_header = False
        self.disconnect_on_next_command = False
        self.reply_delay_s = 0.0
        self.fail_handshake = False

        self._rx = FrameDecoder()
        self._tx: deque[int] = deque()
        self._lock = threading.Lock()
        self._cv = threading.Condition(self._lock)

    def on_host_connect(self) -> None:
        with self._cv:
            self.connected = True
            self.handshake_complete = False
            self.session_started = False
            self.steering = 0
            self._rx.reset()
            self._tx.clear()
            self._cv.notify_all()

    def on_host_disconnect(self) -> None:
        with self._cv:
            self.connected = False
            self.steering = 0
            self._cv.notify_all()

    def feed(self, data: bytes) -> None:
        with self._cv:
            if not self.connected:
                raise TransportError("Simulated motor is not connected")
            try:
                frames = self._rx.feed(data)
            except ProtocolError:
                self.connected = False
                self._cv.notify_all()
                raise
            for frame in frames:
                self.frames_in.append(frame)
                self._handle_frame(frame)
            self._cv.notify_all()

    def read(self, n: int, timeout: float) -> bytes:
        deadline = time.monotonic() + timeout
        with self._cv:
            while len(self._tx) < n:
                if not self.connected:
                    raise TransportError("Simulated motor disconnected")
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise TimeoutError(
                        f"Timed out waiting for {n} bytes (got {len(self._tx)})"
                    )
                self._cv.wait(timeout=remaining)
            out = bytes(self._tx.popleft() for _ in range(n))
            return out

    def status_record1(self) -> bytes:
        ap_blink = self.autopilot_on and not self.prop_on
        return encode_status_record1(
            steering=self.steering,
            mode=self.mode,
            speed_half_steps=self.speed_half_steps,
            prop_on=self.prop_on,
            sog_tenths=self.sog_tenths,
            autopilot_on=self.autopilot_on,
            high_speed_bypass=self.high_speed_bypass,
            spot_lock_related=self.spot_lock_related or self.mode == 3,
            autopilot_active_prop_off=ap_blink,
            heading_deg=self.heading_deg,
            stow_state=self.stow_state,
            cog_deg=self.cog_deg,
            autopilot_locked_heading_deg=(
                self.autopilot_locked_heading_deg if self.autopilot_on else 0
            ),
            spot_lock_alt=self.mode == 3,
        )

    def status_record2(self) -> bytes:
        return encode_status_record2(
            gps_unix_time=self.gps_unix_time,
            byte14=9,
            byte15=9,
        )

    def _handle_frame(self, frame: Frame) -> None:
        if self.reply_delay_s:
            # Delay is applied by the transport reader via drop/timeout injection;
            # a short sleep here keeps the simulator honest without blocking feed
            # under the condition lock for long. Callers that need delay use
            # drop_replies or reply_delay_s on MockTransport.
            pass
        if frame.type == FrameType.HANDSHAKE and len(frame.payload) == 0:
            self._reply_handshake_challenge()
            return
        if frame.type == FrameType.HANDSHAKE and len(frame.payload) == HANDSHAKE_RESPONSE_LEN:
            expected = compute_handshake_response(self.challenge)
            if self.fail_handshake or frame.payload != expected:
                self.handshake_complete = False
                return
            self.handshake_complete = True
            return
        if frame.type == FrameType.COMMAND:
            self._handle_command(frame.payload)
            return
        if frame.type == FrameType.FIRMWARE_BLOCK:
            # Documented only; a real motor would consume this during an update.
            return

    def _handle_command(self, payload: bytes) -> None:
        if len(payload) != COMMAND_PAYLOAD_LEN:
            return
        seq, op, cmd = parse_command_payload(payload)
        self.command_log.append((seq, op, cmd))
        if self.disconnect_on_next_command:
            self.disconnect_on_next_command = False
            self.connected = False
            return
        if self.drop_replies:
            return
        if self.bad_header:
            self._tx.extend(b"\x00\x01\x02\x03")
            return
        if op == Op.SESSION and cmd == Cmd.SESSION_START:
            if not self.handshake_complete:
                return
            self.session_started = True
            self._tx.extend(encode_frame(FrameType.VERSION, encode_version_record()))
            self._tx.extend(end_of_message_frame(seq))
            return
        if op != Op.CONTROL or not self.session_started:
            return
        self._apply_control(cmd)
        if cmd == Cmd.STATUS_POLL:
            self._tx.extend(encode_frame(FrameType.STATUS, self.status_record1()))
            self._tx.extend(encode_frame(FrameType.STATUS, self.status_record2()))
        self._tx.extend(end_of_message_frame(seq))

    def _apply_control(self, cmd: int) -> None:
        if cmd == Cmd.STEER_LEFT:
            self.steering = 1
        elif cmd == Cmd.STEER_RIGHT:
            self.steering = 2
        elif cmd == Cmd.STEER_HOLD:
            pass
        elif cmd == Cmd.STEER_RELEASE:
            self.steering = 0
        elif cmd == Cmd.SPEED_UP:
            self.speed_half_steps = min(20, self.speed_half_steps + 1)
        elif cmd == Cmd.SPEED_DOWN:
            self.speed_half_steps = max(0, self.speed_half_steps - 1)
        elif cmd == Cmd.PROP_TOGGLE:
            self.prop_on = not self.prop_on
        elif cmd == Cmd.SPOT_LOCK_TOGGLE:
            if self.mode == 3:
                self.mode = 0
            else:
                self.mode = 3
        elif cmd == Cmd.AUTOPILOT_TOGGLE:
            self.autopilot_on = not self.autopilot_on
            if self.autopilot_on:
                self.autopilot_locked_heading_deg = self.heading_deg
        elif cmd == Cmd.HIGH_SPEED_BYPASS_TOGGLE:
            self.high_speed_bypass = not self.high_speed_bypass
        elif cmd == Cmd.STATUS_POLL:
            pass

    def _reply_handshake_challenge(self) -> None:
        if self.drop_replies:
            return
        if self.bad_header:
            self._tx.extend(b"\xff\x04\x80\x00")
            return
        self._tx.extend(encode_frame(FrameType.HANDSHAKE, self.challenge))
        self._tx.extend(end_of_message_frame(HANDSHAKE_ACK_SEQ))


class MockTransport:
    """In-memory transport that talks to a ``SimulatedMotor``."""

    def __init__(self, motor: SimulatedMotor | None = None) -> None:
        self.motor = motor if motor is not None else SimulatedMotor()
        self._open = False

    def open(self) -> None:
        self.close()
        self.motor.on_host_connect()
        self._open = True

    def send(self, data: bytes) -> None:
        if not self._open:
            raise TransportError("Mock transport is not open")
        if self.motor.reply_delay_s:
            time.sleep(self.motor.reply_delay_s)
        self.motor.feed(data)

    def recv_exact(self, n: int, timeout: float) -> bytes:
        if not self._open:
            raise TransportError("Mock transport is not open")
        return self.motor.read(n, timeout)

    def close(self) -> None:
        if self._open:
            self.motor.on_host_disconnect()
        self._open = False

    @property
    def connected(self) -> bool:
        return self._open and self.motor.connected


def default_transport(
    *,
    mock: bool = False,
    device: str | None = None,
    mac: str | None = None,
    channel: int | None = None,
    motor: SimulatedMotor | None = None,
) -> Transport:
    """Build the transport matching CLI flags and the current platform."""
    if mock:
        return MockTransport(motor)
    if device:
        return MacSerialTransport(device)
    if mac:
        return LinuxRfcommTransport(mac, channel)
    if sys.platform == "darwin":
        return MacSerialTransport(None)
    raise TransportError(
        "Linux/Jetson requires --mac with the motor Bluetooth address "
        "(placeholder AA:BB:CC:DD:EE:FF). Pair with bluetoothctl first."
    )


# Re-export helpers used by older scripts and tests.
__all__ = [
    "LinuxRfcommTransport",
    "MacSerialTransport",
    "MockTransport",
    "SPP_UUID",
    "SimulatedMotor",
    "Transport",
    "TransportError",
    "default_transport",
    "find_linux_spp_channel",
    "find_macos_ipilot_port",
]
