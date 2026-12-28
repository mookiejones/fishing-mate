"""BLE transports for the read-only LiTime battery reader.

Live GATT uses ``bleak`` (optional extra). Tests and Mac/sim runs use the
in-memory mock. Every write is checked against the read-only allowlist.
"""

from __future__ import annotations

import asyncio
from dataclasses import dataclass, field
from typing import Protocol

from fishing_mate.daemon.privacy import PLACEHOLDER_MAC, scrub_macs
from fishing_mate.litime.protocol import (
    NOTIFY_UUID,
    SERVICE_UUID,
    WRITE_UUID,
    FrameError,
    PasswordRequiredError,
    assemble_frames,
    assert_read_only_request,
    encode_status_frame,
    is_litime_name,
    looks_like_password_frame,
    password_required_from_manufacturer,
)


class TransportError(RuntimeError):
    """Raised when a BLE connect, write, or notify wait fails."""


@dataclass(frozen=True, slots=True)
class ScanResult:
    name: str
    address: str
    rssi: int | None = None
    password_required: bool = False
    advertises_ffe0: bool = False

    def public_dict(self) -> dict[str, object]:
        return {
            "name": self.name,
            "address": PLACEHOLDER_MAC,
            "rssi": self.rssi,
            "password_required": self.password_required,
            "advertises_ffe0": self.advertises_ffe0,
        }


class BatteryTransport(Protocol):
    def scan(self, timeout_s: float = 5.0) -> list[ScanResult]: ...

    def read_frames(self, request: bytes, timeout_s: float = 2.0) -> list[bytes]: ...

    def close(self) -> None: ...


@dataclass
class SimulatedBattery:
    """In-memory 36V 12S pack used by mock mode and tests."""

    name: str = "L-36050BNN100-B02817"
    address: str = PLACEHOLDER_MAC
    variant: str = "v1"
    voltage_v: float = 40.2
    current_a: float = 0.0
    soc_percent: int = 99
    remaining_ah: float = 49.5
    password_required: bool = False
    notify_chunks: int = 3
    fail_next: bool = False
    last_request: bytes | None = None
    requests: list[bytes] = field(default_factory=list)

    def status_frame(self) -> bytes:
        cells = tuple(self.voltage_v / 12.0 for _ in range(12))
        return encode_status_frame(
            variant=self.variant,
            output_voltage_v=self.voltage_v,
            battery_voltage_v=self.voltage_v,
            cell_voltages_v=cells,
            current_a=self.current_a,
            remaining_ah=self.remaining_ah,
            soc_percent=self.soc_percent,
        )


class MockBatteryTransport:
    """No-radio transport that answers allowlisted queries with synthetic frames."""

    def __init__(self, battery: SimulatedBattery | None = None) -> None:
        self.battery = battery or SimulatedBattery()
        self.closed = False

    def scan(self, timeout_s: float = 5.0) -> list[ScanResult]:
        del timeout_s
        return [
            ScanResult(
                name=self.battery.name,
                address=self.battery.address,
                rssi=-62,
                password_required=self.battery.password_required,
                advertises_ffe0=True,
            )
        ]

    def read_frames(self, request: bytes, timeout_s: float = 2.0) -> list[bytes]:
        del timeout_s
        self.closed = False
        assert_read_only_request(request)
        self.battery.last_request = request
        self.battery.requests.append(request)
        if self.battery.fail_next:
            self.battery.fail_next = False
            raise TransportError("simulated battery timeout")
        if self.battery.password_required:
            raise PasswordRequiredError(
                "simulated advertisement reports the connection-password feature; "
                "Fishing Mate does not write passwords"
            )
        return _chunk_frame(self.battery.status_frame(), self.battery.notify_chunks)

    def close(self) -> None:
        self.closed = True


def _chunk_frame(frame: bytes, chunks: int) -> list[bytes]:
    if chunks <= 1 or len(frame) < chunks:
        return [frame]
    size = max(1, len(frame) // chunks)
    parts = [frame[i : i + size] for i in range(0, len(frame), size)]
    return parts


class BleakBatteryTransport:
    """Live BLE GATT session: connect, one query, disconnect. No pairing."""

    def __init__(
        self,
        *,
        address: str | None,
        name: str | None,
        adapter: str = "hci0",
        connect_timeout_s: float = 8.0,
    ) -> None:
        self.address = address
        self.name = name
        self.adapter = adapter
        self.connect_timeout_s = connect_timeout_s
        self._client = None

    def scan(self, timeout_s: float = 5.0) -> list[ScanResult]:
        return asyncio.run(self._scan(timeout_s))

    def read_frames(self, request: bytes, timeout_s: float = 2.0) -> list[bytes]:
        assert_read_only_request(request)
        return asyncio.run(self._read_frames(request, timeout_s))

    def close(self) -> None:
        if self._client is not None:
            try:
                asyncio.run(self._disconnect())
            except Exception:
                pass
            self._client = None

    async def _scan(self, timeout_s: float) -> list[ScanResult]:
        bleak = _import_bleak()
        kwargs: dict[str, object] = {"timeout": timeout_s}
        if self.adapter:
            kwargs["adapter"] = self.adapter
        try:
            discovered = await bleak.BleakScanner.discover(**kwargs, return_adv=True)
        except TypeError:
            devices = await bleak.BleakScanner.discover(timeout=timeout_s)
            discovered = {d.address: (d, None) for d in devices}

        results: list[ScanResult] = []
        items = discovered.items() if isinstance(discovered, dict) else []
        if not items and isinstance(discovered, list):
            items = [(getattr(d, "address", ""), (d, None)) for d in discovered]
        for _addr, payload in items:
            if isinstance(payload, tuple):
                device, adv = payload
            else:
                device, adv = payload, None
            name = getattr(device, "name", None) or getattr(adv, "local_name", None) or ""
            address = getattr(device, "address", "") or ""
            manufacturer = getattr(adv, "manufacturer_data", None) if adv is not None else None
            uuids = []
            if adv is not None:
                uuids = [str(u).lower() for u in (getattr(adv, "service_uuids", None) or [])]
            results.append(
                ScanResult(
                    name=str(name),
                    address=str(address),
                    rssi=getattr(adv, "rssi", None) if adv is not None else getattr(device, "rssi", None),
                    password_required=password_required_from_manufacturer(manufacturer),
                    advertises_ffe0=any(SERVICE_UUID in u or u.endswith("ffe0") for u in uuids),
                )
            )
        return results

    async def _resolve_address(self) -> tuple[str, bool]:
        if self.address:
            # Still scan briefly so we can report the password advertisement flag.
            password = False
            try:
                for item in await self._scan(min(4.0, self.connect_timeout_s)):
                    if item.address.upper() == self.address.upper():
                        password = item.password_required
                        break
            except Exception:
                password = False
            return self.address, password
        if not self.name:
            raise TransportError("live LiTime read needs a configured BLE name or address")
        matches = [
            item
            for item in await self._scan(self.connect_timeout_s)
            if item.name == self.name or (is_litime_name(item.name) and item.name == self.name)
        ]
        if not matches:
            # Fall back to any device whose advertised name equals the configured name.
            matches = [item for item in await self._scan(self.connect_timeout_s) if item.name == self.name]
        if not matches:
            raise TransportError(f"no BLE advertisement matched name {self.name!r}")
        chosen = matches[0]
        return chosen.address, chosen.password_required

    async def _read_frames(self, request: bytes, timeout_s: float) -> list[bytes]:
        bleak = _import_bleak()
        address, password = await self._resolve_address()
        if password:
            raise PasswordRequiredError(
                "battery advertisement reports the optional connection password; "
                "Fishing Mate detects this and does not write a password"
            )
        client_kwargs: dict[str, object] = {"timeout": self.connect_timeout_s}
        if self.adapter:
            client_kwargs["adapter"] = self.adapter
        client = bleak.BleakClient(address, **client_kwargs)
        self._client = client
        notes: list[bytes] = []
        assembled: list[bytes] = []
        buffer = bytearray()
        done = asyncio.Event()

        def _on_notify(_handle: int, data: bytearray) -> None:
            chunk = bytes(data)
            notes.append(chunk)
            assembled.extend(assemble_frames(buffer, chunk))
            if assembled:
                done.set()

        try:
            await client.connect()
            write_uuid = WRITE_UUID
            services = client.services
            chars = []
            if services is not None:
                for service in services:
                    chars.extend(str(c.uuid).lower() for c in service.characteristics)
            if WRITE_UUID not in chars and NOTIFY_UUID in chars:
                write_uuid = NOTIFY_UUID
            await client.start_notify(NOTIFY_UUID, _on_notify)
            await client.write_gatt_char(write_uuid, request, response=True)
            try:
                await asyncio.wait_for(done.wait(), timeout=timeout_s)
            except TimeoutError as exc:
                raise TransportError("timed out waiting for LiTime status notification") from exc
            if any(looks_like_password_frame(frame) for frame in assembled):
                raise PasswordRequiredError(
                    "battery replied with a password frame; Fishing Mate does not write passwords"
                )
            if not assembled:
                raise FrameError("no complete LiTime frame after notifications")
            return assembled
        finally:
            try:
                await client.stop_notify(NOTIFY_UUID)
            except Exception:
                pass
            try:
                await client.disconnect()
            except Exception:
                pass
            self._client = None

    async def _disconnect(self) -> None:
        client = self._client
        if client is None:
            return
        try:
            await client.disconnect()
        except Exception:
            pass


def _import_bleak():
    try:
        import bleak
    except ImportError as exc:
        raise TransportError(
            "bleak is required for live LiTime BLE reads; pip install 'fishing-mate[ble]'"
        ) from exc
    return bleak


def redact_scan_line(item: ScanResult) -> str:
    rssi = f" rssi={item.rssi}" if item.rssi is not None else ""
    pw = " password=required" if item.password_required else " password=off"
    ffe0 = " ffe0=yes" if item.advertises_ffe0 else " ffe0=no"
    # Live CLI may show the address locally; logs and repo stay scrubbed.
    return f"{item.name or '(no name)'}  {scrub_macs(item.address)}{rssi}{pw}{ffe0}"
