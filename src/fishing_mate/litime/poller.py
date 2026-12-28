"""Occasional connect / one 0x13 read / disconnect poller.

Never holds a persistent BLE connection. Never pipelines requests. Defers
when the i-Pilot is steering or handling control traffic. Read-only.
"""

from __future__ import annotations

import time
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from fishing_mate.daemon.signalk import SignalKBridge
from fishing_mate.litime.activity import ActivityDecision, should_defer_battery_read
from fishing_mate.litime.config import LiTimeSettings
from fishing_mate.litime.protocol import (
    BatteryStatus,
    FrameError,
    PasswordRequiredError,
    assemble_frames,
    decode_status,
    looks_like_password_frame,
    status_request,
)
from fishing_mate.litime.signalk import battery_delta, stale_delta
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


class BatteryPoller:
    def __init__(
        self,
        settings: LiTimeSettings,
        *,
        transport: BatteryTransport | None = None,
        signalk: SignalKBridge | None = None,
        activity: ActivityFn | None = None,
        sleeper: SleepFn | None = None,
    ) -> None:
        self.settings = settings
        self.transport = transport or default_transport(settings)
        self.signalk = signalk
        self.activity = activity or (
            lambda: should_defer_battery_read(settings.activity_url)
        )
        self.sleeper = sleeper or time.sleep
        self.state = PollerState()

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
        self._publish(battery_delta(status, nominal_voltage_v=self.settings.nominal_voltage_v))
        return status

    def cycle(self) -> BatteryStatus | None:
        """One poller cycle: maybe defer, otherwise read once. Never blocks i-Pilot."""
        decision = self.activity()
        if decision.defer:
            self.state.deferred += 1
            self.state.last_error = f"deferred: {decision.reason}"
            return None
        try:
            return self.read_once()
        except PasswordRequiredError as exc:
            self.state.password_required = True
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
            # Live BLE disconnects after each read; rebuild so the next cycle
            # can connect again. Mock close is reusable.
            if not self.settings.mock:
                self.transport = default_transport(self.settings)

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

    def _mark_miss(self, error: str) -> None:
        self.state.misses += 1
        self.state.last_error = error
        stale = self.state.misses >= self.settings.stale_after_misses
        unavailable = self.state.misses >= self.settings.stale_after_misses + 1
        self.state.stale = stale
        self.state.unavailable = unavailable
        if stale:
            self._publish(stale_delta(unavailable=unavailable))

    def _publish(self, delta: dict[str, Any]) -> None:
        self.state.last_delta = delta
        if self.signalk is not None:
            self.signalk.publish(delta)


def default_transport(settings: LiTimeSettings) -> BatteryTransport:
    if settings.mock:
        return MockBatteryTransport(SimulatedBattery(name=settings.name or "L-36050BNN100-B02817"))
    return BleakBatteryTransport(
        address=settings.address,
        name=settings.name,
        adapter=settings.adapter,
        connect_timeout_s=settings.connect_timeout_s,
    )
