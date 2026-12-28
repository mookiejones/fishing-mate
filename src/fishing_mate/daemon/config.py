"""Untracked local boat configuration.

Boat-specific settings (optional motor MAC, camera URLs, Power-Pole
calibration) live in a gitignored ``local-config/`` volume. The daemon
defaults to mock/sim mode when that file is missing.
"""

from __future__ import annotations

import os
from copy import deepcopy
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import yaml

from fishing_mate.daemon.privacy import PLACEHOLDER_MAC, scrub_macs

DEFAULT_CONFIG_DIRNAME = "local-config"
DEFAULT_CONFIG_FILENAME = "config.yaml"


def default_config_dir() -> Path:
    env = os.environ.get("FISHING_MATE_CONFIG_DIR")
    if env:
        return Path(env)
    return Path.cwd() / DEFAULT_CONFIG_DIRNAME


def default_config_path() -> Path:
    return default_config_dir() / DEFAULT_CONFIG_FILENAME


DEFAULT_CAMERAS: list[dict[str, Any]] = [
    {
        "id": "port-environment",
        "role": "port-environment",
        "label": "Port environment (Power-Pole)",
        "url": "synthetic://port-environment",
        "enabled": True,
    },
    {
        "id": "bow",
        "role": "bow",
        "label": "Bow / trolling motor",
        "url": "synthetic://bow",
        "enabled": True,
    },
    {
        "id": "stern",
        "role": "stern",
        "label": "Stern / engine",
        "url": "synthetic://stern",
        "enabled": True,
    },
    {
        "id": "poling-platform",
        "role": "poling-platform",
        "label": "Poling platform",
        "url": "synthetic://poling-platform",
        "enabled": True,
    },
]


def default_config_dict() -> dict[str, Any]:
    return {
        "mode": "mock",
        "device": None,
        "mac": None,
        "channel": None,
        "signalk": {
            "url": "ws://127.0.0.1:3000/signalk/v1/stream",
            "admin_url": "http://127.0.0.1:3000/admin/",
            "udp_host": "127.0.0.1",
            "udp_port": 8375,
            "enabled": True,
        },
        "timeouts": {
            "poll_interval_s": 0.5,
            "link_watchdog_s": 1.25,
            "reconnect_wait_s": 1.7,
            "steer_heartbeat_s": 0.45,
            "max_steer_hold_s": 8.0,
        },
        "cameras": deepcopy(DEFAULT_CAMERAS),
        "power_pole": {
            "camera_role": "port-environment",
            "pivot": {"x": 0.22, "y": 0.78},
            "roi": {"x": 0.05, "y": 0.35, "w": 0.45, "h": 0.55},
            "stowed_max_deg": 15.0,
            "deployed_min_deg": 70.0,
            "travel_s": 3.0,
        },
        "recorder": {
            "enabled": False,
            "directory": "flight-logs",
        },
        "sim": {
            "origin_lat": 27.76,
            "origin_lon": -82.63,
            "depth_m": 1.4,
        },
        "interlock": {
            "soft_lock_override": False,
        },
        "litime": {
            "enabled": True,
            "mode": "mock",
            "name": None,
            "address": None,
            "name_pattern": "^(LT-|L-)",
            "preferred_prefix": "L-36050BNN100-",
            "adapter": "hci0",
            "poll_interval_s": 90,
            "stale_after_misses": 2,
            "defer_s": 5,
            "activity_url": "http://127.0.0.1:8000/api/ipilot/activity",
            "nominal_voltage_v": 38.4,
            "connect_timeout_s": 8.0,
            "response_timeout_s": 2.0,
            "scan_timeout_s": 5.0,
            "cache_unreachable_s": 600,
        },
    }


@dataclass
class LocalConfig:
    data: dict[str, Any] = field(default_factory=default_config_dict)
    path: Path = field(default_factory=default_config_path)

    @property
    def mode(self) -> str:
        return str(self.data.get("mode") or "mock")

    @property
    def mock(self) -> bool:
        return self.mode == "mock" or not (self.data.get("device") or self.data.get("mac"))

    def public_dict(self) -> dict[str, Any]:
        """Config safe to send to the UI: MAC is shown only if locally stored."""
        payload = deepcopy(self.data)
        mac = payload.get("mac")
        if isinstance(mac, str) and mac:
            payload["mac"] = mac
        payload["configured"] = self.path.exists()
        payload["config_path"] = str(self.path)
        payload["placeholder_mac"] = PLACEHOLDER_MAC
        return payload

    def redacted_dict(self) -> dict[str, Any]:
        payload = deepcopy(self.data)
        if payload.get("mac"):
            payload["mac"] = PLACEHOLDER_MAC
        return payload


def _deep_merge(base: dict[str, Any], overlay: dict[str, Any]) -> dict[str, Any]:
    merged = deepcopy(base)
    for key, value in overlay.items():
        if isinstance(value, dict) and isinstance(merged.get(key), dict):
            merged[key] = _deep_merge(merged[key], value)
        else:
            merged[key] = deepcopy(value)
    return merged


def load_config(path: Path | None = None) -> LocalConfig:
    config_path = path or default_config_path()
    data = default_config_dict()
    if config_path.exists():
        raw = yaml.safe_load(config_path.read_text(encoding="utf-8")) or {}
        if not isinstance(raw, dict):
            raise ValueError(f"config file {config_path} must contain a mapping")
        data = _deep_merge(data, raw)
    if not data.get("mode"):
        data["mode"] = "mock"
    if data.get("mac") in {"", PLACEHOLDER_MAC}:
        # Placeholder is documentation-only; treat as unset.
        if data.get("mac") == PLACEHOLDER_MAC:
            data["mac"] = None
    return LocalConfig(data=data, path=config_path)


def save_config(config: LocalConfig) -> Path:
    config.path.parent.mkdir(parents=True, exist_ok=True)
    payload = deepcopy(config.data)
    text = yaml.safe_dump(payload, sort_keys=False, default_flow_style=False)
    # Never write a documentation placeholder as if it were a real address.
    if payload.get("mac") == PLACEHOLDER_MAC:
        payload["mac"] = None
        text = yaml.safe_dump(payload, sort_keys=False, default_flow_style=False)
    config.path.write_text(text, encoding="utf-8")
    return config.path


def validate_mac(mac: str | None) -> str | None:
    if mac is None:
        return None
    cleaned = mac.strip()
    if not cleaned or cleaned.upper() == PLACEHOLDER_MAC:
        return None
    parts = cleaned.split(":")
    if len(parts) != 6 or any(len(p) != 2 for p in parts):
        raise ValueError("MAC must look like AA:BB:CC:DD:EE:FF")
    try:
        bytes(int(p, 16) for p in parts)
    except ValueError as exc:
        raise ValueError("MAC must look like AA:BB:CC:DD:EE:FF") from exc
    return cleaned.upper()


def example_config_text() -> str:
    example = default_config_dict()
    example["mac"] = None
    example["mode"] = "mock"
    return yaml.safe_dump(example, sort_keys=False, default_flow_style=False)


def scrub_config_for_log(config: LocalConfig) -> dict[str, Any]:
    return scrub_macs(str(config.redacted_dict()))  # type: ignore[return-value]
