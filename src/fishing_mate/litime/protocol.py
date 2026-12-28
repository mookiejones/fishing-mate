"""LiTime / PowerQueen / Redodo BLE frame builder, reassembly, and status decode.

Read-only. The public API can build only the allowlisted query commands
documented in ``docs/litime-battery-ble.md``. Control writes (MOSFET,
shutdown, heating, OTA, password) are rejected before a frame is produced.

Multi-byte length is big-endian. Multi-byte payload fields are little-endian.
Checksum is the 8-bit sum of every byte except the address and the checksum.
"""

from __future__ import annotations

import re
import struct
from dataclasses import dataclass, field
from typing import Final

SERVICE_UUID: Final = "0000ffe0-0000-1000-8000-00805f9b34fb"
NOTIFY_UUID: Final = "0000ffe1-0000-1000-8000-00805f9b34fb"
WRITE_UUID: Final = "0000ffe2-0000-1000-8000-00805f9b34fb"

CMD_SERIAL: Final = 0x10
CMD_STATUS: Final = 0x13
CMD_VERSION: Final = 0x16
CMD_SOH: Final = 0x41
CMD_CAPACITY: Final = 0x43

# Only these queries may ever be built or sent.
READ_ONLY_COMMANDS: Final = frozenset(
    {CMD_SERIAL, CMD_STATUS, CMD_VERSION, CMD_SOH, CMD_CAPACITY}
)

# Documented control / write opcodes. Kept here so tests can assert refusal.
FORBIDDEN_WRITE_COMMANDS: Final = frozenset(
    {
        0x01,  # product registration
        0x02,  # disconnect registration
        0x0A,  # charge MOSFET on
        0x0B,  # charge MOSFET off
        0x0C,  # discharge MOSFET on
        0x0D,  # discharge MOSFET off
        0x17,  # heating
        0x18,
        0x19,
        0x1A,
        0x20,  # set BMS clock
        0x40,  # set SOC/SOH
        0x60,  # shutdown
        0x64,  # sleep
        0x67,  # parallel settings
        0x71,  # OTA
        0x75,
        0x76,
        0x77,
        0x78,
    }
)

V1_FRAME_LEN: Final = 105
V2_FRAME_LEN: Final = 153
V1_CELL_SLOTS: Final = 16
V2_CELL_SLOTS: Final = 32
V1_TEMP_SLOTS: Final = 5
V2_TEMP_SLOTS: Final = 13

PASSWORD_FRAME_START: Final = 0xFB
PASSWORD_FRAME_END: Final = 0xBB
MANUFACTURER_COMPANY_ID: Final = 0xB0B4
PASSWORD_ADVERT_FLAG: Final = 0x50

NOMINAL_PACK_VOLTAGE_V: Final = 38.4  # 12S LiFePO4
CELSIUS_TO_KELVIN: Final = 273.15

# App scan patterns from docs/litime-battery-ble.md.
LITIME_NAME_RE: Final = re.compile(r"^LT-|^L-[0-9A-Za-z]{11}-[A-Z][0-9]{5}$")

PROTECTION_BITS: Final = (
    (0x00000004, "over_charge"),
    (0x00000020, "over_discharge"),
    (0x00000040, "charge_over_current"),
    (0x00000080, "discharge_over_current"),
    (0x00000100, "high_temp"),
    (0x00000200, "high_temp"),
    (0x00000400, "low_temp"),
    (0x00000800, "low_temp"),
    (0x00004000, "short_circuit"),
)

DISCHARGE_DISABLED_BIT: Final = 0x80
HEATER_ERROR_BIT: Final = 0x02


class FrameError(ValueError):
    """Raised when a LiTime frame is truncated, corrupt, or unexpected."""


class ReadOnlyError(RuntimeError):
    """Raised when a caller asks to build or send a non-read command."""


class PasswordRequiredError(RuntimeError):
    """Raised when the battery advertisement or reply indicates a password."""


@dataclass(frozen=True, slots=True)
class BatteryStatus:
    """Decoded ``0x13`` status. Voltages in volts, current in amps, temps in °C."""

    frame_len: int
    variant: str
    output_voltage_v: float
    battery_voltage_v: float
    cell_voltages_v: tuple[float, ...]
    current_a: float
    temperatures_c: tuple[float, ...]
    remaining_ah: float
    full_ah: float
    nominal_ah: float
    other_info: int
    alarm_status: int
    protect_status: int
    fault_status: int
    balance_status: int
    battery_status: int
    soc_percent: float
    soh_percent: float
    discharge_cycles: int
    total_discharge_ah: float
    discharge_enabled: bool
    heater_error: bool
    protection_flags: tuple[str, ...] = field(default_factory=tuple)
    alarm_active: bool = False
    fault_active: bool = False

    @property
    def live_cells_v(self) -> tuple[float, ...]:
        return tuple(v for v in self.cell_voltages_v if v > 0.0)

    @property
    def cell_temperature_c(self) -> float | None:
        return self.temperatures_c[0] if self.temperatures_c else None

    @property
    def mosfet_temperature_c(self) -> float | None:
        return self.temperatures_c[1] if len(self.temperatures_c) > 1 else None


def checksum(frame: bytes | bytearray) -> int:
    """8-bit sum of every byte except address (byte 0) and the checksum itself."""
    if len(frame) < 2:
        raise FrameError("frame too short for checksum")
    return sum(frame[1:-1]) & 0xFF


def verify_checksum(frame: bytes) -> None:
    if not frame:
        raise FrameError("empty frame")
    expected = checksum(frame)
    if frame[-1] != expected:
        raise FrameError(
            f"checksum mismatch: got 0x{frame[-1]:02x}, expected 0x{expected:02x}"
        )


def build_read_request(cmd: int) -> bytes:
    """Build an 8-byte read-only query. Refuses every command not on the allowlist."""
    opcode = int(cmd) & 0xFF
    if opcode not in READ_ONLY_COMMANDS:
        raise ReadOnlyError(
            f"command 0x{opcode:02x} is not a read-only LiTime query; "
            "control writes are not implementable through this API"
        )
    body = bytes((0x00, 0x00, 0x04, 0x01, opcode, 0x55, 0xAA))
    return body + bytes((sum(body[1:]) & 0xFF,))


def assert_read_only_request(frame: bytes) -> int:
    """Validate a request frame and return its command id. Used by transports."""
    if len(frame) != 8:
        raise ReadOnlyError("LiTime requests must be the 8-byte read query")
    if frame[0] != 0x00 or frame[1:3] != b"\x00\x04" or frame[3] != 0x01:
        raise ReadOnlyError("LiTime request header is not a read query")
    if frame[5:7] != b"\x55\xaa":
        raise ReadOnlyError("LiTime request marker is not 55 AA")
    verify_checksum(frame)
    cmd = frame[4]
    if cmd not in READ_ONLY_COMMANDS:
        raise ReadOnlyError(
            f"refusing to send command 0x{cmd:02x}; only read-only queries are allowed"
        )
    return cmd


def status_request() -> bytes:
    return build_read_request(CMD_STATUS)


def looks_like_password_frame(data: bytes) -> bool:
    return bool(data) and data[0] == PASSWORD_FRAME_START


def password_required_from_manufacturer(
    manufacturer_data: dict[int, bytes] | None,
) -> bool:
    """True when company 0xB0B4 payload is ≥ 8 bytes and byte index 6 is 0x50."""
    if not manufacturer_data:
        return False
    payload = manufacturer_data.get(MANUFACTURER_COMPANY_ID)
    if payload is None:
        # Some stacks include the company id in the value; accept either form.
        for company, value in manufacturer_data.items():
            if int(company) == MANUFACTURER_COMPANY_ID:
                payload = value
                break
    if not payload or len(payload) < 8:
        return False
    return payload[6] == PASSWORD_ADVERT_FLAG


def is_litime_name(name: str | None) -> bool:
    if not name:
        return False
    return LITIME_NAME_RE.match(name.strip()) is not None


def frame_total_length(header: bytes) -> int:
    if len(header) < 3:
        raise FrameError("need 3 header bytes to read the length field")
    length_field = (header[1] << 8) | header[2]
    total = length_field + 4
    if total < 8 or total > 256:
        raise FrameError(f"implausible frame length {total}")
    return total


def assemble_frames(buffer: bytearray, chunk: bytes) -> list[bytes]:
    """Append *chunk* and pop complete frames using the length field.

    Password frames (``0xFB`` … ``0xBB``) are returned intact so the caller can
    detect the optional connection-password flow. Incomplete tails stay in
    *buffer*.
    """
    buffer.extend(chunk)
    frames: list[bytes] = []
    while buffer:
        if buffer[0] == PASSWORD_FRAME_START:
            end = buffer.find(bytes((PASSWORD_FRAME_END,)), 1)
            if end < 0:
                break
            frames.append(bytes(buffer[: end + 1]))
            del buffer[: end + 1]
            continue
        if buffer[0] != 0x00:
            # Resync: drop a stray byte rather than stalling the reader.
            del buffer[0]
            continue
        if len(buffer) < 3:
            break
        try:
            total = frame_total_length(buffer)
        except FrameError:
            del buffer[0]
            continue
        if len(buffer) < total:
            break
        frames.append(bytes(buffer[:total]))
        del buffer[:total]
    return frames


def _u16(frame: bytes, offset: int) -> int:
    return struct.unpack_from("<H", frame, offset)[0]


def _i16(frame: bytes, offset: int) -> int:
    return struct.unpack_from("<h", frame, offset)[0]


def _u32(frame: bytes, offset: int) -> int:
    return struct.unpack_from("<I", frame, offset)[0]


def _i32(frame: bytes, offset: int) -> int:
    return struct.unpack_from("<i", frame, offset)[0]


def decode_protection_flags(mask: int) -> tuple[str, ...]:
    flags: list[str] = []
    seen: set[str] = set()
    for bit, name in PROTECTION_BITS:
        if mask & bit and name not in seen:
            flags.append(name)
            seen.add(name)
    return tuple(flags)


def decode_status(frame: bytes) -> BatteryStatus:
    """Decode a complete ``0x13`` status reply (V1 or V2)."""
    if looks_like_password_frame(frame):
        raise PasswordRequiredError(
            "battery replied with a password frame; Fishing Mate does not write passwords"
        )
    if len(frame) < 8:
        raise FrameError("status frame too short")
    verify_checksum(frame)
    total = frame_total_length(frame)
    if total != len(frame):
        raise FrameError(f"length field {total} does not match frame size {len(frame)}")
    if frame[4] != CMD_STATUS:
        raise FrameError(f"expected status command 0x13, got 0x{frame[4]:02x}")
    if frame[7] != 0x00:
        raise FrameError(f"status byte is 0x{frame[7]:02x}, expected 0x00")

    variant = "v2" if len(frame) == V2_FRAME_LEN else "v1"
    if variant == "v1" and len(frame) < V1_FRAME_LEN:
        raise FrameError(f"V1 status frame is {len(frame)} bytes, expected {V1_FRAME_LEN}")
    if variant == "v2":
        cell_count = V2_CELL_SLOTS
        temp_count = V2_TEMP_SLOTS
        cells_at = 16
        current_at = 80
        temps_at = 84
        remaining_at = 110
        full_at = 112
        nominal_at = 114
        other_at = 116
        alarm_at = 120
        protect_at = 124
        fault_at = 128
        balance_at = 132
        batt_status_at = 136
        soc_at = 138
        soh_at = 140
        cycles_at = 144
        total_ah_at = 148
    else:
        cell_count = V1_CELL_SLOTS
        temp_count = V1_TEMP_SLOTS
        cells_at = 16
        current_at = 48
        temps_at = 52
        remaining_at = 62
        full_at = 64
        nominal_at = 66
        other_at = 68
        alarm_at = 72
        protect_at = 76
        fault_at = 80
        balance_at = 84
        batt_status_at = 88
        soc_at = 90
        soh_at = 92
        cycles_at = 96
        total_ah_at = 100

    cells = tuple(_u16(frame, cells_at + 2 * i) / 1000.0 for i in range(cell_count))
    temps = tuple(float(_i16(frame, temps_at + 2 * i)) for i in range(temp_count))
    other = _u32(frame, other_at)
    alarm = _u32(frame, alarm_at)
    protect = _u32(frame, protect_at)
    fault = _u32(frame, fault_at)
    return BatteryStatus(
        frame_len=len(frame),
        variant=variant,
        output_voltage_v=_u32(frame, 8) / 1000.0,
        battery_voltage_v=_u32(frame, 12) / 1000.0,
        cell_voltages_v=cells,
        current_a=_i32(frame, current_at) / 1000.0,
        temperatures_c=temps,
        remaining_ah=_u16(frame, remaining_at) / 100.0,
        full_ah=_u16(frame, full_at) / 100.0,
        nominal_ah=_u16(frame, nominal_at) / 100.0,
        other_info=other,
        alarm_status=alarm,
        protect_status=protect,
        fault_status=fault,
        balance_status=_u32(frame, balance_at),
        battery_status=_u16(frame, batt_status_at),
        soc_percent=float(_u16(frame, soc_at)),
        soh_percent=float(_u32(frame, soh_at)),
        discharge_cycles=_u32(frame, cycles_at),
        total_discharge_ah=_u32(frame, total_ah_at) / 1000.0,
        discharge_enabled=(other & DISCHARGE_DISABLED_BIT) == 0,
        heater_error=bool(other & HEATER_ERROR_BIT),
        protection_flags=decode_protection_flags(protect),
        alarm_active=alarm != 0,
        fault_active=fault != 0,
    )


def encode_status_frame(
    *,
    variant: str = "v1",
    output_voltage_v: float = 40.2,
    battery_voltage_v: float = 40.2,
    cell_voltages_v: tuple[float, ...] | None = None,
    current_a: float = 0.0,
    temperatures_c: tuple[float, ...] | None = None,
    remaining_ah: float = 49.5,
    full_ah: float = 50.0,
    nominal_ah: float = 50.0,
    other_info: int = 0,
    alarm_status: int = 0,
    protect_status: int = 0,
    fault_status: int = 0,
    balance_status: int = 0,
    battery_status: int = 0,
    soc_percent: int = 99,
    soh_percent: int = 100,
    discharge_cycles: int = 12,
    total_discharge_ah: float = 120.0,
    info_byte: int = 0x01,
    status_byte: int = 0x00,
) -> bytes:
    """Build a synthetic status reply for tests and the mock transport.

    This encodes a *response*, never a control request.
    """
    if variant == "v2":
        length = V2_FRAME_LEN
        cell_slots = V2_CELL_SLOTS
        temp_slots = V2_TEMP_SLOTS
        current_at = 80
        temps_at = 84
        remaining_at = 110
        full_at = 112
        nominal_at = 114
        other_at = 116
        alarm_at = 120
        protect_at = 124
        fault_at = 128
        balance_at = 132
        batt_status_at = 136
        soc_at = 138
        soh_at = 140
        cycles_at = 144
        total_ah_at = 148
    elif variant == "v1":
        length = V1_FRAME_LEN
        cell_slots = V1_CELL_SLOTS
        temp_slots = V1_TEMP_SLOTS
        current_at = 48
        temps_at = 52
        remaining_at = 62
        full_at = 64
        nominal_at = 66
        other_at = 68
        alarm_at = 72
        protect_at = 76
        fault_at = 80
        balance_at = 84
        batt_status_at = 88
        soc_at = 90
        soh_at = 92
        cycles_at = 96
        total_ah_at = 100
    else:
        raise ValueError("variant must be 'v1' or 'v2'")

    if cell_voltages_v is None:
        live = 12 if variant == "v1" else 16
        cell_voltages_v = tuple(battery_voltage_v / live for _ in range(live))
    if temperatures_c is None:
        temperatures_c = (24.0, 26.0) + (0.0,) * (temp_slots - 2)

    frame = bytearray(length)
    frame[0] = 0x00
    length_field = length - 4
    frame[1] = (length_field >> 8) & 0xFF
    frame[2] = length_field & 0xFF
    frame[3] = info_byte & 0xFF
    frame[4] = CMD_STATUS
    frame[5] = 0x55
    frame[6] = 0xAA
    frame[7] = status_byte & 0xFF
    struct.pack_into("<I", frame, 8, int(round(output_voltage_v * 1000)))
    struct.pack_into("<I", frame, 12, int(round(battery_voltage_v * 1000)))
    for i in range(cell_slots):
        volts = cell_voltages_v[i] if i < len(cell_voltages_v) else 0.0
        struct.pack_into("<H", frame, 16 + 2 * i, int(round(volts * 1000)))
    struct.pack_into("<i", frame, current_at, int(round(current_a * 1000)))
    for i in range(temp_slots):
        temp = temperatures_c[i] if i < len(temperatures_c) else 0.0
        struct.pack_into("<h", frame, temps_at + 2 * i, int(round(temp)))
    struct.pack_into("<H", frame, remaining_at, int(round(remaining_ah * 100)))
    struct.pack_into("<H", frame, full_at, int(round(full_ah * 100)))
    struct.pack_into("<H", frame, nominal_at, int(round(nominal_ah * 100)))
    struct.pack_into("<I", frame, other_at, other_info & 0xFFFFFFFF)
    struct.pack_into("<I", frame, alarm_at, alarm_status & 0xFFFFFFFF)
    struct.pack_into("<I", frame, protect_at, protect_status & 0xFFFFFFFF)
    struct.pack_into("<I", frame, fault_at, fault_status & 0xFFFFFFFF)
    struct.pack_into("<I", frame, balance_at, balance_status & 0xFFFFFFFF)
    struct.pack_into("<H", frame, batt_status_at, battery_status & 0xFFFF)
    struct.pack_into("<H", frame, soc_at, int(soc_percent) & 0xFFFF)
    struct.pack_into("<I", frame, soh_at, int(soh_percent) & 0xFFFFFFFF)
    struct.pack_into("<I", frame, cycles_at, int(discharge_cycles) & 0xFFFFFFFF)
    struct.pack_into("<I", frame, total_ah_at, int(round(total_discharge_ah * 1000)))
    frame[-1] = checksum(frame)
    return bytes(frame)


def celsius_to_kelvin(temp_c: float) -> float:
    return float(temp_c) + CELSIUS_TO_KELVIN


def amp_hours_to_joules(amp_hours: float, nominal_v: float = NOMINAL_PACK_VOLTAGE_V) -> float:
    return float(amp_hours) * 3600.0 * float(nominal_v)
