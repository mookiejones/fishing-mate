"""LiTime reader settings loaded from gitignored local-config/."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any

from fishing_mate.daemon.config import (
    LocalConfig,
    default_config_path,
    load_config,
    validate_mac,
)
from fishing_mate.daemon.privacy import PLACEHOLDER_MAC

DEFAULT_INTERVAL_S = 90.0
MIN_INTERVAL_S = 60.0
MAX_INTERVAL_S = 120.0
DEFAULT_ADAPTER = "hci0"
DEFAULT_NAME = "L-36050BNN100-B02817"
DEFAULT_STALE_AFTER = 2
DEFAULT_DEFER_S = 5.0
DEFAULT_ACTIVITY_URL = "http://127.0.0.1:8000/api/ipilot/activity"


def clamp_interval_s(value: float) -> float:
    interval = float(value)
    if interval < MIN_INTERVAL_S:
        return MIN_INTERVAL_S
    if interval > MAX_INTERVAL_S:
        return MAX_INTERVAL_S
    return interval


def default_litime_dict() -> dict[str, Any]:
    return {
        "enabled": True,
        "mode": "mock",
        "name": DEFAULT_NAME,
        "address": None,
        "adapter": DEFAULT_ADAPTER,
        "poll_interval_s": DEFAULT_INTERVAL_S,
        "stale_after_misses": DEFAULT_STALE_AFTER,
        "defer_s": DEFAULT_DEFER_S,
        "activity_url": DEFAULT_ACTIVITY_URL,
        "nominal_voltage_v": 38.4,
        "connect_timeout_s": 8.0,
        "response_timeout_s": 2.0,
    }


@dataclass(frozen=True, slots=True)
class LiTimeSettings:
    enabled: bool
    mock: bool
    name: str | None
    address: str | None
    adapter: str
    poll_interval_s: float
    stale_after_misses: int
    defer_s: float
    activity_url: str
    nominal_voltage_v: float
    connect_timeout_s: float
    response_timeout_s: float
    signalk_udp_host: str
    signalk_udp_port: int
    signalk_enabled: bool
    config_path: Path


def settings_from_config(
    config: LocalConfig | None = None,
    *,
    mock: bool | None = None,
    path: Path | None = None,
) -> LiTimeSettings:
    loaded = config or load_config(path or default_config_path())
    raw = dict(default_litime_dict())
    overlay = loaded.data.get("litime") or {}
    if isinstance(overlay, dict):
        raw.update(overlay)
    sk = loaded.data.get("signalk") or {}
    address = raw.get("address")
    if isinstance(address, str):
        address = validate_mac(address)
    else:
        address = None
    if address == PLACEHOLDER_MAC:
        address = None
    mode = str(raw.get("mode") or loaded.mode or "mock")
    use_mock = bool(mock) if mock is not None else mode == "mock" or not (
        address or raw.get("name")
    )
    # A configured name with mock mode still stays mock unless live is requested.
    if mock is False:
        use_mock = False
    name = raw.get("name")
    name_s = str(name).strip() if name else None
    return LiTimeSettings(
        enabled=bool(raw.get("enabled", True)),
        mock=use_mock,
        name=name_s or None,
        address=address,
        adapter=str(raw.get("adapter") or DEFAULT_ADAPTER),
        poll_interval_s=clamp_interval_s(float(raw.get("poll_interval_s") or DEFAULT_INTERVAL_S)),
        stale_after_misses=max(1, int(raw.get("stale_after_misses") or DEFAULT_STALE_AFTER)),
        defer_s=max(1.0, float(raw.get("defer_s") or DEFAULT_DEFER_S)),
        activity_url=str(raw.get("activity_url") or DEFAULT_ACTIVITY_URL),
        nominal_voltage_v=float(raw.get("nominal_voltage_v") or 38.4),
        connect_timeout_s=float(raw.get("connect_timeout_s") or 8.0),
        response_timeout_s=float(raw.get("response_timeout_s") or 2.0),
        signalk_udp_host=str(sk.get("udp_host") or "127.0.0.1"),
        signalk_udp_port=int(sk.get("udp_port") or 8375),
        signalk_enabled=bool(sk.get("enabled", True)),
        config_path=loaded.path,
    )
