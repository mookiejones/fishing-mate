"""Minn Kota i-Pilot Bluetooth Classic SPP framing, handshake, and status decode.

All multi-byte integers are little-endian. Frames have no checksum.
See ``docs/protocol.md`` for the full specification and confidence tags.
"""

from __future__ import annotations

import hashlib
import struct
from dataclasses import dataclass
from datetime import datetime, timezone
from enum import IntEnum
from typing import Final

FRAME_START: Final = 0x50
FRAME_HEADER_LEN: Final = 4
MAX_PAYLOAD_LEN: Final = 1024

HANDSHAKE_CHALLENGE_LEN: Final = 128
HANDSHAKE_RESPONSE_LEN: Final = 20
HANDSHAKE_ACK_SEQ: Final = 0x04
COMMAND_PAYLOAD_LEN: Final = 8
STATUS_RECORD_LEN: Final = 20
VERSION_RECORD_LEN: Final = 16

# 48-byte table T from com.joi.iPilot v2.83 (verified 9/9).
HANDSHAKE_TABLE: Final = bytes.fromhex(
    "2fd3bb8f8f83eb413cca5a55aed4e44b"
    "d175760f6990427ab38f3904b41dd790"
    "f10ea6aad40243897ed97c208bb17c37"
)

SPP_UUID: Final = "00001101-0000-1000-8000-00805F9B34FB"

# Firmware-update opcodes documented in docs/protocol.md and never emitted.
FIRMWARE_OP_START: Final = 0x11
FIRMWARE_OP_END: Final = 0x44
FIRMWARE_FRAME_TYPE: Final = 0x06


class FrameType(IntEnum):
    COMMAND = 0x01
    END_OF_MESSAGE = 0x02
    STATUS = 0x03
    HANDSHAKE = 0x04
    VERSION = 0x05
    FIRMWARE_BLOCK = 0x06


class Op(IntEnum):
    CONTROL = 0x15
    SESSION = 0xF3


class Cmd(IntEnum):
    STEER_LEFT = 0x11
    STEER_RIGHT = 0x22
    STEER_HOLD = 0xFE
    STEER_RELEASE = 0xFF
    SPEED_UP = 0x33
    SPEED_DOWN = 0x44
    PROP_TOGGLE = 0x55
    SPOT_LOCK_TOGGLE = 0x99
    AUTOPILOT_TOGGLE = 0xBB
    HIGH_SPEED_BYPASS_TOGGLE = 0x69
    STATUS_POLL = 0xF1
    SESSION_START = 0x00


class SteerDirection(IntEnum):
    NONE = 0
    LEFT = 1
    RIGHT = 2


class StowState(IntEnum):
    UNKNOWN = 0
    STOWED = 1
    DEPLOYED = 3


CONTROL_COMMANDS: Final = frozenset(
    {
        Cmd.STEER_LEFT,
        Cmd.STEER_RIGHT,
        Cmd.STEER_HOLD,
        Cmd.STEER_RELEASE,
        Cmd.SPEED_UP,
        Cmd.SPEED_DOWN,
        Cmd.PROP_TOGGLE,
        Cmd.SPOT_LOCK_TOGGLE,
        Cmd.AUTOPILOT_TOGGLE,
        Cmd.HIGH_SPEED_BYPASS_TOGGLE,
        Cmd.STATUS_POLL,
    }
)

# Commands the controller is allowed to put on the wire.
ALLOWED_SESSION_COMMANDS: Final = frozenset({Cmd.SESSION_START})


class ProtocolError(ValueError):
    """Raised when a frame, handshake, or status payload is malformed."""


@dataclass(frozen=True, slots=True)
class Frame:
    type: int
    payload: bytes

    @property
    def length(self) -> int:
        return len(self.payload)


@dataclass(frozen=True, slots=True)
class VersionInfo:
    """``0x05`` version/info record: four little-endian uint32 values."""

    unknown_0: int
    controller_firmware_milli: int
    unknown_8: int
    remote_firmware_milli: int
    raw: bytes

    @property
    def controller_firmware(self) -> float:
        return self.controller_firmware_milli / 1000.0

    @property
    def remote_firmware(self) -> float:
        return self.remote_firmware_milli / 1000.0


@dataclass(frozen=True, slots=True)
class StatusRecord1:
    record_index: int
    spot_lock_alt: bool
    steering: SteerDirection
    mode: int
    spot_lock: bool
    speed_half_steps: int
    speed: float
    prop_on: bool
    sog_mph: float
    autopilot_on: bool
    autopilot_alt: bool
    high_speed_bypass: bool
    spot_lock_related: bool
    autopilot_active_prop_off: bool
    heading_deg: int
    stow_state: int
    stowed: bool
    deployed: bool
    cog_deg: float
    autopilot_locked_heading_deg: int
    raw: bytes


@dataclass(frozen=True, slots=True)
class StatusRecord2:
    record_index: int
    gps_unix_time: int
    gps_utc: datetime | None
    byte14: int
    byte15: int
    raw: bytes


@dataclass(frozen=True, slots=True)
class MotorStatus:
    """Combined snapshot of the two ``0x03`` status records from one poll."""

    record1: StatusRecord1
    record2: StatusRecord2
    received_monotonic: float

    @property
    def steering(self) -> SteerDirection:
        return self.record1.steering

    @property
    def spot_lock(self) -> bool:
        return self.record1.spot_lock

    @property
    def speed_half_steps(self) -> int:
        return self.record1.speed_half_steps

    @property
    def speed(self) -> float:
        return self.record1.speed

    @property
    def prop_on(self) -> bool:
        return self.record1.prop_on

    @property
    def sog_mph(self) -> float:
        return self.record1.sog_mph

    @property
    def autopilot_on(self) -> bool:
        return self.record1.autopilot_on

    @property
    def high_speed_bypass(self) -> bool:
        return self.record1.high_speed_bypass

    @property
    def heading_deg(self) -> int:
        return self.record1.heading_deg

    @property
    def stow_state(self) -> int:
        return self.record1.stow_state

    @property
    def cog_deg(self) -> float:
        return self.record1.cog_deg

    @property
    def gps_unix_time(self) -> int:
        return self.record2.gps_unix_time

    @property
    def gps_utc(self) -> datetime | None:
        return self.record2.gps_utc


def encode_frame(frame_type: int, payload: bytes = b"") -> bytes:
    """Encode ``50 <type> <len16 LE> <payload>``."""
    if not 0 <= frame_type <= 0xFF:
        raise ProtocolError(f"frame type out of range: {frame_type}")
    if len(payload) > 0xFFFF:
        raise ProtocolError(f"payload too long: {len(payload)}")
    return struct.pack("<BBH", FRAME_START, frame_type, len(payload)) + payload


def decode_header(header: bytes) -> tuple[int, int]:
    """Return ``(frame_type, payload_length)`` from a 4-byte header.

    Raises ``ProtocolError`` if the header is truncated or does not start with ``0x50``.
    """
    if len(header) != FRAME_HEADER_LEN:
        raise ProtocolError(f"header must be {FRAME_HEADER_LEN} bytes, got {len(header)}")
    start, frame_type, length = struct.unpack("<BBH", header)
    if start != FRAME_START:
        raise ProtocolError(f"bad frame start byte: 0x{start:02x}")
    if length > MAX_PAYLOAD_LEN:
        raise ProtocolError(f"payload length {length} exceeds {MAX_PAYLOAD_LEN}")
    return frame_type, length


def decode_frame(data: bytes) -> Frame:
    """Decode a single complete frame from *data*."""
    if len(data) < FRAME_HEADER_LEN:
        raise ProtocolError("truncated frame header")
    frame_type, length = decode_header(data[:FRAME_HEADER_LEN])
    end = FRAME_HEADER_LEN + length
    if len(data) < end:
        raise ProtocolError("truncated frame payload")
    if len(data) > end:
        raise ProtocolError("extra bytes after frame")
    return Frame(frame_type, data[FRAME_HEADER_LEN:end])


class FrameDecoder:
    """Incremental decoder that yields complete frames from a byte stream."""

    def __init__(self) -> None:
        self._buf = bytearray()

    def feed(self, data: bytes) -> list[Frame]:
        self._buf.extend(data)
        frames: list[Frame] = []
        while True:
            if len(self._buf) < FRAME_HEADER_LEN:
                break
            frame_type, length = decode_header(bytes(self._buf[:FRAME_HEADER_LEN]))
            total = FRAME_HEADER_LEN + length
            if len(self._buf) < total:
                break
            payload = bytes(self._buf[FRAME_HEADER_LEN:total])
            del self._buf[:total]
            frames.append(Frame(frame_type, payload))
        return frames

    def reset(self) -> None:
        self._buf.clear()

    @property
    def pending(self) -> bytes:
        return bytes(self._buf)


def compute_handshake_response(challenge: bytes) -> bytes:
    """Compute the 20-byte handshake response for a 128-byte challenge.

    ``off = (chal[0] >> 1) & 0x0F``
    ``resp = SHA1(chal[79:120] + T[off:off+32] + chal[3:49]) XOR chal[57:77]``
    """
    if len(challenge) != HANDSHAKE_CHALLENGE_LEN:
        raise ProtocolError(
            f"challenge must be {HANDSHAKE_CHALLENGE_LEN} bytes, got {len(challenge)}"
        )
    off = (challenge[0] >> 1) & 0x0F
    digest = hashlib.sha1(
        challenge[79:120] + HANDSHAKE_TABLE[off : off + 32] + challenge[3:49]
    ).digest()
    return bytes(a ^ b for a, b in zip(digest, challenge[57:77], strict=True))


def next_seq(seq: int) -> int:
    """Return the next rolling sequence value in ``0..3``."""
    return (seq + 1) & 0x03


def build_command_frame(seq: int, op: int, cmd: int) -> bytes:
    """Build a ``0x01`` command frame. Parameter bytes ``p0..p4`` are always zero."""
    if op == Op.SESSION and cmd not in ALLOWED_SESSION_COMMANDS:
        raise ProtocolError(
            f"refusing to emit session/firmware command op=0x{op:02x} cmd=0x{cmd:02x}"
        )
    if op == Op.CONTROL and cmd not in CONTROL_COMMANDS:
        raise ProtocolError(f"unknown control command 0x{cmd:02x}")
    if op not in (Op.CONTROL, Op.SESSION):
        raise ProtocolError(f"unsupported op 0x{op:02x}")
    payload = bytes([seq & 0x03, op & 0xFF, cmd & 0xFF, 0, 0, 0, 0, 0])
    return encode_frame(FrameType.COMMAND, payload)


def parse_command_payload(payload: bytes) -> tuple[int, int, int]:
    """Return ``(seq, op, cmd)`` from an 8-byte command payload."""
    if len(payload) != COMMAND_PAYLOAD_LEN:
        raise ProtocolError(
            f"command payload must be {COMMAND_PAYLOAD_LEN} bytes, got {len(payload)}"
        )
    seq, op, cmd = payload[0], payload[1], payload[2]
    if any(payload[3:]):
        raise ProtocolError("command parameter bytes must be zero")
    return seq & 0x03, op, cmd


def parse_version_record(payload: bytes) -> VersionInfo:
    """Parse a 16-byte ``0x05`` version/info record."""
    if len(payload) != VERSION_RECORD_LEN:
        raise ProtocolError(
            f"version record must be {VERSION_RECORD_LEN} bytes, got {len(payload)}"
        )
    unknown_0, controller, unknown_8, remote = struct.unpack("<IIII", payload)
    return VersionInfo(
        unknown_0=unknown_0,
        controller_firmware_milli=controller,
        unknown_8=unknown_8,
        remote_firmware_milli=remote,
        raw=payload,
    )


def encode_version_record(
    unknown_0: int = 543,
    controller_firmware_milli: int = 1350,
    unknown_8: int = 454,
    remote_firmware_milli: int = 2040,
) -> bytes:
    return struct.pack(
        "<IIII",
        unknown_0,
        controller_firmware_milli,
        unknown_8,
        remote_firmware_milli,
    )


def parse_status_record1(payload: bytes) -> StatusRecord1:
    """Decode Status Record 1 (20 bytes)."""
    if len(payload) != STATUS_RECORD_LEN:
        raise ProtocolError(
            f"status record must be {STATUS_RECORD_LEN} bytes, got {len(payload)}"
        )
    record_index = payload[0] & 0x03
    if record_index != 1:
        raise ProtocolError(f"expected status record index 1, got {record_index}")
    steer_code = payload[1] & 0x03
    try:
        steering = SteerDirection(steer_code)
    except ValueError:
        steering = SteerDirection.NONE
    mode = (payload[1] >> 4) & 0x0F
    speed_half_steps = payload[2] & 0x1F
    heading = ((payload[9] >> 4) & 0x0F) | ((payload[10] & 0x1F) << 4)
    stow_state = payload[13] & 0x07
    cog_raw = struct.unpack_from("<H", payload, 14)[0]
    ap_heading = struct.unpack_from("<H", payload, 16)[0]
    return StatusRecord1(
        record_index=record_index,
        spot_lock_alt=bool(payload[0] & 0x10),
        steering=steering,
        mode=mode,
        spot_lock=mode == 3,
        speed_half_steps=speed_half_steps,
        speed=speed_half_steps / 2.0,
        prop_on=bool(payload[2] & 0x40),
        sog_mph=payload[3] / 10.0,
        autopilot_on=bool(payload[5] & 0x04),
        autopilot_alt=bool(payload[5] & 0x08),
        high_speed_bypass=bool(payload[7] & 0x10),
        spot_lock_related=bool(payload[7] & 0x20),
        autopilot_active_prop_off=bool(payload[7] & 0x80),
        heading_deg=heading,
        stow_state=stow_state,
        stowed=stow_state == StowState.STOWED,
        deployed=stow_state == StowState.DEPLOYED,
        cog_deg=cog_raw / 16.0,
        autopilot_locked_heading_deg=ap_heading,
        raw=payload,
    )


def parse_status_record2(payload: bytes) -> StatusRecord2:
    """Decode Status Record 2 (20 bytes)."""
    if len(payload) != STATUS_RECORD_LEN:
        raise ProtocolError(
            f"status record must be {STATUS_RECORD_LEN} bytes, got {len(payload)}"
        )
    record_index = payload[0] & 0x03
    if record_index != 2:
        raise ProtocolError(f"expected status record index 2, got {record_index}")
    gps_unix_time = struct.unpack_from("<I", payload, 4)[0]
    gps_utc: datetime | None
    if gps_unix_time:
        gps_utc = datetime.fromtimestamp(gps_unix_time, tz=timezone.utc)
    else:
        gps_utc = None
    return StatusRecord2(
        record_index=record_index,
        gps_unix_time=gps_unix_time,
        gps_utc=gps_utc,
        byte14=payload[14],
        byte15=payload[15],
        raw=payload,
    )


def parse_status_records(
    record1: bytes, record2: bytes, received_monotonic: float
) -> MotorStatus:
    return MotorStatus(
        record1=parse_status_record1(record1),
        record2=parse_status_record2(record2),
        received_monotonic=received_monotonic,
    )


def encode_heading(heading_deg: int) -> tuple[int, int]:
    """Pack a 9-bit heading into the high nibble of byte 9 and low 5 bits of byte 10."""
    heading = heading_deg % 360
    b9_hi = heading & 0x0F
    b10_lo = (heading >> 4) & 0x1F
    return b9_hi, b10_lo


def encode_status_record1(
    *,
    steering: int = 0,
    mode: int = 0,
    speed_half_steps: int = 0,
    prop_on: bool = False,
    sog_tenths: int = 0,
    autopilot_on: bool = False,
    autopilot_alt: bool = False,
    high_speed_bypass: bool = False,
    spot_lock_related: bool = False,
    autopilot_active_prop_off: bool = False,
    heading_deg: int = 0,
    stow_state: int = StowState.DEPLOYED,
    cog_deg: float = 0.0,
    autopilot_locked_heading_deg: int = 0,
    spot_lock_alt: bool = False,
    byte5_other: int = 0x40,
    byte9_low: int = 0,
    byte10_high: int = 0,
    byte11: int = 0,
) -> bytes:
    """Encode a Status Record 1 payload. Used by the motor simulator and tests."""
    rec = bytearray(STATUS_RECORD_LEN)
    rec[0] = 0x01 | (0x10 if spot_lock_alt else 0)
    rec[1] = (steering & 0x03) | ((mode & 0x0F) << 4)
    rec[2] = (speed_half_steps & 0x1F) | (0x40 if prop_on else 0)
    rec[3] = sog_tenths & 0xFF
    rec[5] = (byte5_other & ~0x0C) | (0x04 if autopilot_on else 0) | (
        0x08 if autopilot_alt else 0
    )
    rec[7] = (
        (0x10 if high_speed_bypass else 0)
        | (0x20 if spot_lock_related else 0)
        | (0x80 if autopilot_active_prop_off else 0)
    )
    b9_hi, b10_lo = encode_heading(heading_deg)
    rec[9] = (byte9_low & 0x0F) | (b9_hi << 4)
    rec[10] = (b10_lo & 0x1F) | (byte10_high & 0xE0)
    rec[11] = byte11 & 0xFF
    rec[13] = stow_state & 0x07
    cog_raw = int(round(cog_deg * 16.0)) & 0xFFFF
    struct.pack_into("<H", rec, 14, cog_raw)
    struct.pack_into("<H", rec, 16, autopilot_locked_heading_deg & 0xFFFF)
    return bytes(rec)


def encode_status_record2(
    *,
    gps_unix_time: int = 0,
    byte14: int = 0,
    byte15: int = 0,
) -> bytes:
    rec = bytearray(STATUS_RECORD_LEN)
    rec[0] = 0x02
    struct.pack_into("<I", rec, 4, gps_unix_time & 0xFFFFFFFF)
    rec[14] = byte14 & 0xFF
    rec[15] = byte15 & 0xFF
    return bytes(rec)


def handshake_request_frame() -> bytes:
    return encode_frame(FrameType.HANDSHAKE)


def handshake_response_frame(response: bytes) -> bytes:
    if len(response) != HANDSHAKE_RESPONSE_LEN:
        raise ProtocolError(
            f"handshake response must be {HANDSHAKE_RESPONSE_LEN} bytes, got {len(response)}"
        )
    return encode_frame(FrameType.HANDSHAKE, response)


def end_of_message_frame(seq: int) -> bytes:
    return encode_frame(FrameType.END_OF_MESSAGE, bytes([seq & 0xFF]))
