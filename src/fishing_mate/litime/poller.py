"""Occasional connect / one 0x13 read / disconnect poller.

Never holds a persistent BLE connection. Never pipelines requests. Defers
when the i-Pilot is steering or handling control traffic. Read-only.
Auto-discovers the battery when no device is configured.
"""

from __future__ import annotations

import time
from collections.abc import Callable
from dataclasses import dataclass, field, replace
from typing import Any

from fishing_mate.daemon.signalk import SignalKBridge
from fishing_mate.litime.activity import ActivityDecision, should_defer_battery_read
from fishing_mate.litime.config import LiTimeSettings
from fishing_mate.litime.discovery import (
    DeviceChoice,
    clear_cached_device,
    discover_device,
    load_cached_device,
    save_cached_device,
    write_discovery_status,
)
from fishing_mate.litime.protocol import (
    BatteryStatus,
    FrameError,
    PasswordRequiredError,
    assemble_frames,
    decode_status,
    looks_like_password_frame,
    status_request,
)
from fishing_mate.litime.signalk import battery_delta, discovery_delta, stale_delta
from fishing_mate.litime.transport import (
    BatteryTransport,
    BleakBatteryTransport,
    MockBatteryTransport,
    SimulatedBattery,
    TransportError,
)

ActivityFn = Callable[[], ActivityDecision]
SleepFn = Callable[[float], None]


@dataclass
class PollerState:
    last_status: BatteryStatus | None = None
    last_error: str | None = None
    misses: int = 0
    stale: bool = False
    unavailable: bool = False
    deferred: int = 0
    reads: int = 0
    password_required: bool = False
    last_delta: dict[str, Any] | None = field(default=None)
    last_battery_public: dict[str, Any] | None = None
    discovery_state: str = "searching"
    device_name: str | None = None
    device_address: str | None = None
    last_success_monotonic: float = 0.0
    unreachable_since: float = 0.0


class BatteryPoller:
    def __init__(
        self,
        settings: LiTimeSettings,
        *,
        transport: BatteryTransport | None = None,
        signalk: SignalKBridge | None = None,
        activity: ActivityFn | None = None,
        sleeper: SleepFn | None = None,
        scanner: Callable[[float], list] | None = None,
    ) -> None:
        self.settings = settings
        self.transport = transport or default_transport(settings)
        self.signalk = signalk
        self.activity = activity or (
            lambda: should_defer_battery_read(settings.activity_url)
        )
        self.sleeper = sleeper or time.sleep
        self.scanner = scanner
        self._owns_transport = transport is None
        self.state = PollerState()
        self._publish_discovery("searching")

    def read_once(self) -> BatteryStatus:
        request = status_request()
        chunks = self.transport.read_frames(
            request, timeout_s=self.settings.response_timeout_s
        )
        buffer = bytearray()
        frames: list[bytes] = []
        for chunk in chunks:
            frames.extend(assemble_frames(buffer, chunk))
        if buffer:
            raise FrameError("incomplete LiTime notification stream")
        if any(looks_like_password_frame(frame) for frame in frames):
            self.state.password_required = True
            raise PasswordRequiredError(
                "battery requires the optional connection password; "
                "Fishing Mate reports this and does not write a password"
            )
        status_frames = [frame for frame in frames if len(frame) >= 8 and frame[4] == 0x13]
        if not status_frames:
            raise FrameError("no 0x13 status frame in the notification stream")
        status = decode_status(status_frames[-1])
        self.state.last_status = status
        self.state.last_error = None
        self.state.misses = 0
        self.state.stale = False
        self.state.unavailable = False
        self.state.reads += 1
        self.state.last_success_monotonic = time.monotonic()
        self.state.unreachable_since = 0.0
        self.state.last_battery_public = _battery_public(status, discovery_state="connected")
        self._publish_discovery("connected")
        self._publish(battery_delta(status, nominal_voltage_v=self.settings.nominal_voltage_v))
        return status

    def cycle(self) -> BatteryStatus | None:
        """One poller cycle: maybe defer, otherwise discover if needed and read."""
        decision = self.activity()
        if decision.defer:
            self.state.deferred += 1
            self.state.last_error = f"deferred: {decision.reason}"
            return None
        try:
            self._ensure_device()
            if self.state.password_required:
                self._publish_discovery("password-protected")
                raise PasswordRequiredError(
                    "battery advertisement reports the optional connection password; "
                    "Fishing Mate detects this and does not write a password"
                )
            return self.read_once()
        except PasswordRequiredError as exc:
            self.state.password_required = True
            self._publish_discovery("password-protected")
            self._mark_miss(str(exc))
            return None
        except (TransportError, FrameError, OSError) as exc:
            self._mark_miss(str(exc))
            return None
        finally:
            try:
                self.transport.close()
            except Exception:
                pass
            if self._owns_transport and not self.settings.mock:
                self.transport = default_transport(self._settings_with_device())

    def run_forever(self, *, stop: Callable[[], bool] | None = None) -> None:
        should_stop = stop or (lambda: False)
        while not should_stop():
            result = self.cycle()
            if result is None and self.state.last_error and self.state.last_error.startswith("deferred:"):
                self.sleeper(self.settings.defer_s)
                continue
            wait = self.settings.poll_interval_s
            if self.state.misses:
                wait = min(
                    self.settings.poll_interval_s * (1 + self.state.misses),
                    120.0,
                )
                wait = max(wait, self.settings.poll_interval_s)
            self.sleeper(wait)

    def _settings_with_device(self) -> LiTimeSettings:
        return replace(
            self.settings,
            name=self.state.device_name or self.settings.name,
            address=self.state.device_address or self.settings.address,
        )

    def _ensure_device(self) -> None:
        if self.settings.mock:
            self.state.device_name = self.settings.name or "L-36050BNN100-B02817"
            self.state.device_address = self.settings.address
            self._publish_discovery("found")
            return
        if self.settings.address:
            self.state.device_name = self.settings.name
            self.state.device_address = self.settings.address
            self._publish_discovery("found")
            if self._owns_transport:
                self.transport = default_transport(self._settings_with_device())
            return
        cached = load_cached_device(self.settings.config_dir)
        if cached and not self._cache_expired():
            self.state.device_name = cached.get("name")
            self.state.device_address = cached.get("address")
            self.state.password_required = bool(cached.get("password_required"))
            self._publish_discovery(
                "password-protected" if self.state.password_required else "found"
            )
            if self._owns_transport:
                self.transport = default_transport(self._settings_with_device())
            return
        self._publish_discovery("searching")
        scanner = self.scanner or self.transport.scan
        choice = discover_device(
            scanner,
            pattern=self.settings.name_pattern,
            preferred_prefix=self.settings.preferred_prefix,
            timeout_s=self.settings.scan_timeout_s,
        )
        if choice is None:
            raise TransportError("no LiTime advertisement matched the name pattern")
        self._apply_choice(choice)

    def _apply_choice(self, choice: DeviceChoice) -> None:
        self.state.device_name = choice.name
        self.state.device_address = choice.address
        self.state.password_required = choice.password_required
        save_cached_device(self.settings.config_dir, choice)
        self._publish_discovery(
            "password-protected" if choice.password_required else "found",
            reason=choice.reason,
            rssi=choice.rssi,
            match_count=choice.match_count,
        )
        if self._owns_transport:
            self.transport = default_transport(self._settings_with_device())

    def _cache_expired(self) -> bool:
        if self.state.unreachable_since <= 0:
            return False
        return (time.monotonic() - self.state.unreachable_since) >= self.settings.cache_unreachable_s

    def _mark_miss(self, error: str) -> None:
        self.state.misses += 1
        self.state.last_error = error
        if self.state.unreachable_since <= 0:
            self.state.unreachable_since = time.monotonic()
        if self._cache_expired() and not self.settings.address:
            clear_cached_device(self.settings.config_dir)
            self.state.device_address = None
        stale = self.state.misses >= self.settings.stale_after_misses
        unavailable = self.state.misses >= self.settings.stale_after_misses + 1
        self.state.stale = stale
        self.state.unavailable = unavailable
        if self.state.password_required:
            self._publish_discovery("password-protected")
        elif stale:
            self._publish_discovery("stale")
            self._publish(stale_delta(unavailable=unavailable))
        elif self.state.device_address:
            self._publish_discovery("found")
        else:
            self._publish_discovery("searching")

    def _publish_discovery(
        self,
        state: str,
        *,
        reason: str | None = None,
        rssi: int | None = None,
        match_count: int | None = None,
    ) -> None:
        self.state.discovery_state = state
        payload = {
            "state": state,
            "name": self.state.device_name,
            "address": self.state.device_address,
            "reason": reason,
            "rssi": rssi,
            "password_required": self.state.password_required,
            "match_count": match_count,
            "stale": self.state.stale,
            "mock": self.settings.mock,
            "battery": self.state.last_battery_public,
        }
        try:
            write_discovery_status(self.settings.config_dir, payload)
        except OSError:
            pass
        self._publish(discovery_delta(state, name=self.state.device_name))

    def _publish(self, delta: dict[str, Any]) -> None:
        self.state.last_delta = delta
        if self.signalk is not None:
            self.signalk.publish(delta)


def _battery_public(status: BatteryStatus, *, discovery_state: str) -> dict[str, Any]:
    live = status.live_cells_v
    voltage = status.battery_voltage_v
    current = status.current_a
    return {
        "voltage": voltage,
        "percent": status.soc_percent,
        "current": current,
        "power_w": voltage * current,
        "remaining_ah": status.remaining_ah,
        "full_ah": status.full_ah,
        "cell_min_v": min(live) if live else None,
        "cell_max_v": max(live) if live else None,
        "temperature_c": status.cell_temperature_c,
        "cycles": status.discharge_cycles,
        "protection": list(status.protection_flags),
        "alarm": status.alarm_active,
        "fault": status.fault_active,
        "discovery_state": discovery_state,
        "charging": current > 0.05,
        "discharging": current < -0.05,
    }


def default_transport(settings: LiTimeSettings) -> BatteryTransport:
    if settings.mock:
        return MockBatteryTransport(
            SimulatedBattery(name=settings.name or "L-36050BNN100-B02817")
        )
    return BleakBatteryTransport(
        address=settings.address,
        name=settings.name,
        adapter=settings.adapter,
        connect_timeout_s=settings.connect_timeout_s,
    )
