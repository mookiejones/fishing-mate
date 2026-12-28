"""LiTime reader settings loaded from gitignored local-config/."""

from __future__ import annotations

import os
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
from fishing_mate.litime.discovery import (
    DEFAULT_CACHE_UNREACHABLE_S,
    DEFAULT_NAME_PATTERN,
    DEFAULT_PREFERRED_PREFIX,
)

DEFAULT_INTERVAL_S = 90.0
MIN_INTERVAL_S = 60.0
MAX_INTERVAL_S = 120.0
DEFAULT_ADAPTER = "hci0"
DEFAULT_STALE_AFTER = 2
DEFAULT_DEFER_S = 5.0
DEFAULT_ACTIVITY_URL = "http://127.0.0.1:8000/api/ipilot/activity"
LIVE_MODE_ENV = "FISHING_MATE_LITIME_MODE"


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
        "name": None,
        "address": None,
        "name_pattern": DEFAULT_NAME_PATTERN,
        "preferred_prefix": DEFAULT_PREFERRED_PREFIX,
        "adapter": DEFAULT_ADAPTER,
        "poll_interval_s": DEFAULT_INTERVAL_S,
        "stale_after_misses": DEFAULT_STALE_AFTER,
        "defer_s": DEFAULT_DEFER_S,
        "activity_url": DEFAULT_ACTIVITY_URL,
        "nominal_voltage_v": 38.4,
        "connect_timeout_s": 8.0,
        "response_timeout_s": 2.0,
        "scan_timeout_s": 5.0,
        "cache_unreachable_s": DEFAULT_CACHE_UNREACHABLE_S,
    }


@dataclass(frozen=True, slots=True)
class LiTimeSettings:
    enabled: bool
    mock: bool
    name: str | None
    address: str | None
    name_pattern: str
    preferred_prefix: str | None
    adapter: str
    poll_interval_s: float
    stale_after_misses: int
    defer_s: float
    activity_url: str
    nominal_voltage_v: float
    connect_timeout_s: float
    response_timeout_s: float
    scan_timeout_s: float
    cache_unreachable_s: float
    signalk_udp_host: str
    signalk_udp_port: int
    signalk_enabled: bool
    config_path: Path

    @property
    def config_dir(self) -> Path:
        return self.config_path.parent


def _env_forces_live() -> bool:
    value = (os.environ.get(LIVE_MODE_ENV) or "").strip().lower()
    return value in {"live", "boat", "1", "true", "yes"}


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
    mode = str(raw.get("mode") or "mock")
    if mock is True:
        use_mock = True
    elif mock is False:
        use_mock = False
    elif _env_forces_live():
        use_mock = False
    else:
        use_mock = mode != "live"
    name = raw.get("name")
    name_s = str(name).strip() if name else None
    prefix = raw.get("preferred_prefix")
    prefix_s = str(prefix).strip() if prefix else None
    return LiTimeSettings(
        enabled=bool(raw.get("enabled", True)),
        mock=use_mock,
        name=name_s or None,
        address=address,
        name_pattern=str(raw.get("name_pattern") or DEFAULT_NAME_PATTERN),
        preferred_prefix=prefix_s or None,
        adapter=str(raw.get("adapter") or DEFAULT_ADAPTER),
        poll_interval_s=clamp_interval_s(float(raw.get("poll_interval_s") or DEFAULT_INTERVAL_S)),
        stale_after_misses=max(1, int(raw.get("stale_after_misses") or DEFAULT_STALE_AFTER)),
        defer_s=max(1.0, float(raw.get("defer_s") or DEFAULT_DEFER_S)),
        activity_url=str(raw.get("activity_url") or DEFAULT_ACTIVITY_URL),
        nominal_voltage_v=float(raw.get("nominal_voltage_v") or 38.4),
        connect_timeout_s=float(raw.get("connect_timeout_s") or 8.0),
        response_timeout_s=float(raw.get("response_timeout_s") or 2.0),
        scan_timeout_s=float(raw.get("scan_timeout_s") or 5.0),
        cache_unreachable_s=float(
            raw.get("cache_unreachable_s") or DEFAULT_CACHE_UNREACHABLE_S
        ),
        signalk_udp_host=str(sk.get("udp_host") or "127.0.0.1"),
        signalk_udp_port=int(sk.get("udp_port") or 8375),
        signalk_enabled=bool(sk.get("enabled", True)),
        config_path=loaded.path,
    )
