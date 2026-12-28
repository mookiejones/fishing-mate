"""Signal K delta formatting, UDP publish, and optional WebSocket subscribe."""

from __future__ import annotations

import json
import math
import socket
import threading
import time
from collections.abc import Callable
from datetime import datetime, timezone
from typing import Any

DeltaCallback = Callable[[dict[str, Any]], None]


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def deg_to_rad(deg: float) -> float:
    return math.radians(deg)


def mph_to_mps(mph: float) -> float:
    return mph * 0.44704


def format_delta(
    values: list[dict[str, Any]],
    *,
    source_label: str = "fishing-mate",
    context: str = "vessels.self",
) -> dict[str, Any]:
    """Build a Signal K delta message."""
    return {
        "context": context,
        "updates": [
            {
                "source": {"label": source_label, "type": "fishing-mate"},
                "timestamp": utc_now_iso(),
                "values": values,
            }
        ],
    }


def _reading_live(state: dict[str, Any], name: str) -> bool:
    freshness = (state.get("freshness") or {}).get(name)
    if not isinstance(freshness, dict):
        return True
    return bool(freshness.get("live"))


def boat_telemetry_delta(state: dict[str, Any]) -> dict[str, Any]:
    """Map daemon state onto Signal K paths used by the Helm gauges.

    Live-mode readings that are unsourced or stale are omitted so Signal K
    never rebroadcasts a frozen sim default as if it were the boat.
    """
    boat = state.get("boat") or {}
    motor = state.get("motor") or {}
    pole = state.get("power_pole") or {}
    env = state.get("environment") or {}
    values: list[dict[str, Any]] = []
    if _reading_live(state, "position"):
        values.append(
            {
                "path": "navigation.position",
                "value": {
                    "latitude": boat.get("lat"),
                    "longitude": boat.get("lon"),
                },
            }
        )
    if _reading_live(state, "heading"):
        values.append(
            {"path": "navigation.headingTrue", "value": deg_to_rad(float(boat.get("heading_deg") or 0.0))}
        )
        values.append(
            {
                "path": "fishingMate.motor.heading",
                "value": deg_to_rad(float(motor.get("heading_deg") or boat.get("heading_deg") or 0.0)),
            }
        )
    if _reading_live(state, "cog"):
        values.append(
            {
                "path": "navigation.courseOverGroundTrue",
                "value": deg_to_rad(float(boat.get("cog_deg") or 0.0)),
            }
        )
    if _reading_live(state, "sog"):
        values.append(
            {
                "path": "navigation.speedOverGround",
                "value": float(boat.get("sog_mps") or 0.0),
            }
        )
    if _reading_live(state, "depth"):
        values.append(
            {
                "path": "environment.depth.belowTransducer",
                "value": float(boat.get("depth_m") or 0.0),
            }
        )
    if _reading_live(state, "wind"):
        values.extend(
            [
                {
                    "path": "environment.wind.speedTrue",
                    "value": float(env.get("wind_speed_mps") or 0.0),
                },
                {
                    "path": "environment.wind.directionTrue",
                    "value": deg_to_rad(float(env.get("wind_from_deg") or 0.0)),
                },
            ]
        )
    if _reading_live(state, "current"):
        values.extend(
            [
                {
                    "path": "environment.current.drift",
                    "value": float(env.get("current_speed_mps") or 0.0),
                },
                {
                    "path": "environment.current.setTrue",
                    "value": deg_to_rad(float(env.get("current_to_deg") or 0.0)),
                },
            ]
        )
    values.extend(
        [
            {
                "path": "propulsion.trolling.state",
                "value": "started" if motor.get("prop_on") else "stopped",
            },
            {
                "path": "propulsion.trolling.revolutions",
                "value": float(motor.get("speed") or 0.0),
            },
            {
                "path": "steering.autopilot.state",
                "value": "enabled" if motor.get("autopilot_on") else "disabled",
            },
            {
                "path": "fishingMate.motor.spotLock",
                "value": bool(motor.get("spot_lock")),
            },
            {
                "path": "fishingMate.control.armed",
                "value": bool(state.get("armed")),
            },
        ]
    )
    if _reading_live(state, "power_pole"):
        values.extend(
            [
                {
                    "path": "fishingMate.powerPole.angle",
                    "value": deg_to_rad(float(pole.get("angle_deg") or 0.0)),
                },
                {
                    "path": "fishingMate.powerPole.state",
                    "value": pole.get("state") or "stowed",
                },
            ]
        )
    return format_delta(values)


class SignalKBridge:
    """Publish deltas over UDP and optionally subscribe to a Signal K WebSocket."""

    def __init__(
        self,
        *,
        url: str,
        udp_host: str,
        udp_port: int,
        enabled: bool = True,
        on_delta: DeltaCallback | None = None,
    ) -> None:
        self.url = url
        self.udp_host = udp_host
        self.udp_port = udp_port
        self.enabled = enabled
        self.on_delta = on_delta
        self.connected = False
        self.last_error: str | None = None
        self._sock: socket.socket | None = None
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._lock = threading.Lock()

    def start(self) -> None:
        if not self.enabled:
            return
        self._stop.clear()
        self._sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self._thread = threading.Thread(target=self._subscribe_loop, name="signalk-sub", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._thread is not None and self._thread.is_alive():
            self._thread.join(timeout=1.5)
        self._thread = None
        if self._sock is not None:
            try:
                self._sock.close()
            except OSError:
                pass
            self._sock = None
        self.connected = False

    def publish(self, delta: dict[str, Any]) -> None:
        if not self.enabled:
            return
        payload = json.dumps(delta, separators=(",", ":")).encode("utf-8")
        sock = self._sock
        if sock is None:
            return
        try:
            sock.sendto(payload, (self.udp_host, int(self.udp_port)))
        except OSError as exc:
            self.last_error = str(exc)

    def _subscribe_loop(self) -> None:
        try:
            import asyncio

            import websockets
        except ImportError:
            self.last_error = "websockets package is not installed"
            return

        async def _run() -> None:
            while not self._stop.is_set():
                try:
                    async with websockets.connect(self.url, open_timeout=2, close_timeout=1) as ws:
                        self.connected = True
                        self.last_error = None
                        while not self._stop.is_set():
                            try:
                                raw = await asyncio.wait_for(ws.recv(), timeout=0.5)
                            except TimeoutError:
                                continue
                            except Exception:
                                break
                            try:
                                message = json.loads(raw)
                            except json.JSONDecodeError:
                                continue
                            if self.on_delta is not None and isinstance(message, dict):
                                self.on_delta(message)
                except Exception as exc:
                    self.connected = False
                    self.last_error = str(exc)
                    await asyncio.sleep(1.5)

        try:
            asyncio.run(_run())
        except Exception as exc:
            self.last_error = str(exc)
            self.connected = False
