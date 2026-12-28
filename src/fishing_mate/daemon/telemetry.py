"""Live-mode telemetry: source real inputs, never present sim defaults as live."""

from __future__ import annotations

import math
import threading
import time
from dataclasses import dataclass
from typing import Any

from fishing_mate.daemon.physics import mph_to_mps
from fishing_mate.ipilot.protocol import MotorStatus

# i-Pilot polls every 0.5 s; 2 s matches the Helm NO DATA window.
IPILOT_STALE_S = 2.0
# Signal K / NMEA 2000 can be slower than the motor poll.
SIGNALK_STALE_S = 5.0
OWN_SIGNALK_LABELS = frozenset({"fishing-mate", "fishing-mate-litime"})


def _rad_to_deg(rad: float) -> float:
    return math.degrees(rad) % 360.0


def _mps_to_mph(mps: float) -> float:
    return mps * 2.2369362920544


def latlon_to_xy(
    lat: float,
    lon: float,
    origin_lat: float,
    origin_lon: float,
) -> tuple[float, float]:
    y_m = (lat - origin_lat) * 111_320.0
    meters_per_deg = 111_320.0 * max(math.cos(math.radians(origin_lat)), 0.2)
    x_m = (lon - origin_lon) * meters_per_deg
    return x_m, y_m


@dataclass
class Sample:
    value: Any
    source: str
    updated_at: float
    stale_after_s: float

    def age_s(self, now: float) -> float:
        return max(0.0, now - self.updated_at)

    def stale(self, now: float) -> bool:
        return self.age_s(now) > self.stale_after_s

    def live(self, now: float) -> bool:
        return not self.stale(now)

    def as_dict(self, now: float) -> dict[str, Any]:
        age = self.age_s(now)
        stale = age > self.stale_after_s
        return {
            "available": True,
            "stale": stale,
            "live": not stale,
            "source": self.source,
            "updated_at": self.updated_at,
            "age_s": age,
        }


def unavailable_freshness() -> dict[str, Any]:
    return {
        "available": False,
        "stale": True,
        "live": False,
        "source": None,
        "updated_at": None,
        "age_s": None,
    }


def sim_freshness(now: float | None = None) -> dict[str, Any]:
    stamp = time.time() if now is None else now
    return {
        "available": True,
        "stale": False,
        "live": True,
        "source": "sim",
        "updated_at": stamp,
        "age_s": 0.0,
    }


class LiveTelemetry:
    """Holds the latest sourced readings for a real (non-mock) motor link."""

    FIELDS = (
        "heading",
        "sog",
        "cog",
        "depth",
        "position",
        "power_pole",
        "wind",
        "current",
    )

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._samples: dict[str, Sample] = {}

    def update_from_ipilot(self, status: MotorStatus, *, now: float | None = None) -> None:
        stamp = time.time() if now is None else now
        with self._lock:
            self._samples["heading"] = Sample(
                float(status.heading_deg), "ipilot", stamp, IPILOT_STALE_S
            )
            self._samples["sog"] = Sample(float(status.sog_mph), "ipilot", stamp, IPILOT_STALE_S)
            self._samples["cog"] = Sample(float(status.cog_deg), "ipilot", stamp, IPILOT_STALE_S)

    def ingest_signalk(self, delta: dict[str, Any], *, now: float | None = None) -> None:
        stamp = time.time() if now is None else now
        updates = delta.get("updates")
        if not isinstance(updates, list):
            return
        for update in updates:
            if not isinstance(update, dict):
                continue
            source = update.get("source") or {}
            label = ""
            if isinstance(source, dict):
                label = str(source.get("label") or source.get("type") or "")
            if label in OWN_SIGNALK_LABELS:
                continue
            values = update.get("values")
            if not isinstance(values, list):
                continue
            for item in values:
                if isinstance(item, dict):
                    self._ingest_value(str(item.get("path") or ""), item.get("value"), stamp)

    def _ingest_value(self, path: str, value: Any, stamp: float) -> None:
        if path == "navigation.headingTrue" and isinstance(value, (int, float)):
            # Prefer a fresh i-Pilot heading; Signal K fills in when the motor is silent.
            self._maybe_set("heading", _rad_to_deg(float(value)), "signalk", stamp, SIGNALK_STALE_S)
            return
        if path == "navigation.courseOverGroundTrue" and isinstance(value, (int, float)):
            self._maybe_set("cog", _rad_to_deg(float(value)), "signalk", stamp, SIGNALK_STALE_S)
            return
        if path == "navigation.speedOverGround" and isinstance(value, (int, float)):
            self._maybe_set("sog", _mps_to_mph(float(value)), "signalk", stamp, SIGNALK_STALE_S)
            return
        if path == "navigation.position" and isinstance(value, dict):
            lat = value.get("latitude")
            lon = value.get("longitude")
            if isinstance(lat, (int, float)) and isinstance(lon, (int, float)):
                self._set("position", {"lat": float(lat), "lon": float(lon)}, "signalk", stamp, SIGNALK_STALE_S)
            return
        if path == "environment.depth.belowTransducer" and isinstance(value, (int, float)):
            self._set("depth", float(value), "signalk", stamp, SIGNALK_STALE_S)
            return
        if path == "environment.depth.belowSurface" and isinstance(value, (int, float)):
            self._maybe_set("depth", float(value), "signalk", stamp, SIGNALK_STALE_S)
            return
        if path in {"fishingMate.powerPole.angle", "fishingMate.powerPole.angleDeg"}:
            angle = _pole_angle_deg(path, value)
            if angle is not None:
                self._set("power_pole", angle, "signalk", stamp, SIGNALK_STALE_S)
            return
        if path == "environment.wind.speedTrue" and isinstance(value, (int, float)):
            current = self._peek("wind") or {"speed_mps": 0.0, "from_deg": 0.0}
            current = dict(current)
            current["speed_mps"] = float(value)
            self._set("wind", current, "signalk", stamp, SIGNALK_STALE_S)
            return
        if path == "environment.wind.directionTrue" and isinstance(value, (int, float)):
            current = self._peek("wind") or {"speed_mps": 0.0, "from_deg": 0.0}
            current = dict(current)
            current["from_deg"] = _rad_to_deg(float(value))
            self._set("wind", current, "signalk", stamp, SIGNALK_STALE_S)
            return
        if path == "environment.current.drift" and isinstance(value, (int, float)):
            current = self._peek("current") or {"speed_mps": 0.0, "to_deg": 0.0}
            current = dict(current)
            current["speed_mps"] = float(value)
            self._set("current", current, "signalk", stamp, SIGNALK_STALE_S)
            return
        if path == "environment.current.setTrue" and isinstance(value, (int, float)):
            current = self._peek("current") or {"speed_mps": 0.0, "to_deg": 0.0}
            current = dict(current)
            current["to_deg"] = _rad_to_deg(float(value))
            self._set("current", current, "signalk", stamp, SIGNALK_STALE_S)

    def _peek(self, name: str) -> Any:
        with self._lock:
            sample = self._samples.get(name)
            return None if sample is None else sample.value

    def _set(self, name: str, value: Any, source: str, stamp: float, stale_after_s: float) -> None:
        with self._lock:
            self._samples[name] = Sample(value, source, stamp, stale_after_s)

    def _maybe_set(self, name: str, value: Any, source: str, stamp: float, stale_after_s: float) -> None:
        with self._lock:
            existing = self._samples.get(name)
            if existing is not None and existing.source == "ipilot" and existing.live(stamp):
                return
            self._samples[name] = Sample(value, source, stamp, stale_after_s)

    def sample(self, name: str) -> Sample | None:
        with self._lock:
            return self._samples.get(name)

    def freshness(self, now: float | None = None) -> dict[str, dict[str, Any]]:
        stamp = time.time() if now is None else now
        out: dict[str, dict[str, Any]] = {}
        with self._lock:
            samples = dict(self._samples)
        for name in self.FIELDS:
            sample = samples.get(name)
            out[name] = unavailable_freshness() if sample is None else sample.as_dict(stamp)
        return out

    def boat_snapshot(
        self,
        *,
        origin_lat: float,
        origin_lon: float,
        now: float | None = None,
    ) -> dict[str, Any]:
        stamp = time.time() if now is None else now
        heading = self.sample("heading")
        sog = self.sample("sog")
        cog = self.sample("cog")
        depth = self.sample("depth")
        position = self.sample("position")

        heading_deg = float(heading.value) if heading is not None else 0.0
        sog_mph = float(sog.value) if sog is not None else 0.0
        cog_deg = float(cog.value) if cog is not None else heading_deg
        depth_m = float(depth.value) if depth is not None else 0.0
        lat = origin_lat
        lon = origin_lon
        x_m = 0.0
        y_m = 0.0
        if position is not None and isinstance(position.value, dict):
            lat = float(position.value["lat"])
            lon = float(position.value["lon"])
            x_m, y_m = latlon_to_xy(lat, lon, origin_lat, origin_lon)

        heading_live = heading is not None and heading.live(stamp)
        sog_live = sog is not None and sog.live(stamp)
        return {
            "x_m": x_m,
            "y_m": y_m,
            "heading_deg": heading_deg,
            "cog_deg": cog_deg,
            "sog_mps": mph_to_mps(sog_mph) if sog is not None else 0.0,
            "sog_mph": sog_mph,
            "depth_m": depth_m,
            "lat": lat,
            "lon": lon,
            "yaw_rate_dps": 0.0,
            "spot_lock_target": None,
            "heading_live": heading_live,
            "sog_live": sog_live,
        }

    def environment_snapshot(self, now: float | None = None) -> dict[str, Any]:
        wind = self.sample("wind")
        current = self.sample("current")
        wind_speed = 0.0
        wind_from = 0.0
        current_speed = 0.0
        current_to = 0.0
        if wind is not None and isinstance(wind.value, dict):
            wind_speed = float(wind.value.get("speed_mps") or 0.0)
            wind_from = float(wind.value.get("from_deg") or 0.0)
        if current is not None and isinstance(current.value, dict):
            current_speed = float(current.value.get("speed_mps") or 0.0)
            current_to = float(current.value.get("to_deg") or 0.0)
        return {
            "wind_speed_mps": wind_speed,
            "wind_from_deg": wind_from,
            "current_speed_mps": current_speed,
            "current_to_deg": current_to,
        }

    def pole_snapshot(
        self,
        *,
        stowed_max_deg: float,
        deployed_min_deg: float,
        now: float | None = None,
    ) -> dict[str, Any]:
        stamp = time.time() if now is None else now
        sample = self.sample("power_pole")
        if sample is None:
            return {
                "angle_deg": 0.0,
                "target_deg": 0.0,
                "state": "stowed",
                "available": False,
                "stale": True,
                "live": False,
                "source": None,
                "updated_at": None,
                "age_s": None,
                "interlock_active": False,
            }
        angle = float(sample.value)
        if angle <= stowed_max_deg:
            state = "stowed"
        elif angle >= deployed_min_deg:
            state = "deployed"
        else:
            state = "deploying"
        stale = sample.stale(stamp)
        return {
            "angle_deg": angle,
            "target_deg": angle,
            "state": state,
            "available": True,
            "stale": stale,
            "live": not stale,
            "source": sample.source,
            "updated_at": sample.updated_at,
            "age_s": sample.age_s(stamp),
            "interlock_active": (not stale) and angle >= deployed_min_deg,
        }


def _pole_angle_deg(path: str, value: Any) -> float | None:
    if not isinstance(value, (int, float)):
        return None
    raw = float(value)
    if path.endswith("angleDeg"):
        return max(0.0, min(90.0, raw))
    # Signal K angles are radians. Values already in 0–90 are treated as degrees
    # so a camera publisher that skipped the conversion still reads correctly.
    if 0.0 <= raw <= 90.0 and raw > (math.pi / 2.0 + 0.01):
        return raw
    degrees = math.degrees(raw)
    if 0.0 <= degrees <= 90.0:
        return degrees
    if 0.0 <= raw <= 90.0:
        return raw
    return None


def mock_freshness() -> dict[str, dict[str, Any]]:
    live = sim_freshness()
    return {name: dict(live) for name in LiveTelemetry.FIELDS}
