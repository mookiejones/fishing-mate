"""Zero-touch LiTime device discovery, selection, and gitignored cache.

Scans only when no cached device is usable. Selection is deterministic:
exactly one match wins; otherwise a preferred prefix, then strongest RSSI.
Addresses stay in gitignored local-config/. Logs and daemon status scrub MACs.
"""

from __future__ import annotations

import json
import logging
import re
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from fishing_mate.daemon.privacy import PLACEHOLDER_MAC, scrub_macs
from fishing_mate.litime.transport import ScanResult

log = logging.getLogger("fishing_mate.litime.discovery")

DEFAULT_NAME_PATTERN = r"^(LT-|L-)"
DEFAULT_PREFERRED_PREFIX = "L-36050BNN100-"
CACHE_FILENAME = "litime-device.json"
STATUS_FILENAME = "litime-status.json"
DEFAULT_CACHE_UNREACHABLE_S = 600.0

DISCOVERY_STATES = (
    "searching",
    "found",
    "connected",
    "stale",
    "password-protected",
)

Scanner = Callable[[float], Sequence[ScanResult]]


@dataclass(frozen=True, slots=True)
class DeviceChoice:
    name: str
    address: str
    rssi: int | None
    password_required: bool
    reason: str
    match_count: int


def compile_name_pattern(pattern: str | None) -> re.Pattern[str]:
    text = (pattern or DEFAULT_NAME_PATTERN).strip() or DEFAULT_NAME_PATTERN
    return re.compile(text)


def name_matches(name: str | None, pattern: str | re.Pattern[str] | None = None) -> bool:
    if not name:
        return False
    compiled = pattern if isinstance(pattern, re.Pattern) else compile_name_pattern(pattern)
    return compiled.search(name.strip()) is not None


def matching_results(
    results: Sequence[ScanResult],
    *,
    pattern: str | None = None,
) -> list[ScanResult]:
    compiled = compile_name_pattern(pattern)
    matched: list[ScanResult] = []
    for item in results:
        if name_matches(item.name, compiled):
            matched.append(item)
    return matched


def _rssi_key(item: ScanResult) -> int:
    return int(item.rssi) if item.rssi is not None else -999


def select_device(
    results: Sequence[ScanResult],
    *,
    pattern: str | None = None,
    preferred_prefix: str | None = None,
) -> DeviceChoice | None:
    """Pick one battery from scan results. Returns None when nothing matches."""
    matched = matching_results(results, pattern=pattern)
    if not matched:
        return None
    if len(matched) == 1:
        chosen = matched[0]
        return DeviceChoice(
            name=chosen.name,
            address=chosen.address,
            rssi=chosen.rssi,
            password_required=chosen.password_required,
            reason="only-match",
            match_count=1,
        )
    prefix = (preferred_prefix or "").strip()
    if prefix:
        preferred = [item for item in matched if item.name.startswith(prefix)]
        if len(preferred) == 1:
            chosen = preferred[0]
            return DeviceChoice(
                name=chosen.name,
                address=chosen.address,
                rssi=chosen.rssi,
                password_required=chosen.password_required,
                reason="preferred-prefix",
                match_count=len(matched),
            )
        if len(preferred) > 1:
            matched = preferred
            reason = "preferred-prefix-rssi"
        else:
            reason = "strongest-rssi"
    else:
        reason = "strongest-rssi"
    chosen = max(matched, key=_rssi_key)
    return DeviceChoice(
        name=chosen.name,
        address=chosen.address,
        rssi=chosen.rssi,
        password_required=chosen.password_required,
        reason=reason,
        match_count=len(matching_results(results, pattern=pattern)),
    )


def cache_path(config_dir: Path) -> Path:
    return Path(config_dir) / CACHE_FILENAME


def status_path(config_dir: Path) -> Path:
    return Path(config_dir) / STATUS_FILENAME


def load_cached_device(config_dir: Path) -> dict[str, Any] | None:
    path = cache_path(config_dir)
    if not path.exists():
        return None
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    if not isinstance(payload, dict):
        return None
    address = str(payload.get("address") or "").strip()
    name = str(payload.get("name") or "").strip()
    if not address:
        return None
    return {
        "name": name or None,
        "address": address,
        "rssi": payload.get("rssi"),
        "reason": payload.get("reason"),
        "password_required": bool(payload.get("password_required")),
        "cached_at": payload.get("cached_at"),
    }


def save_cached_device(config_dir: Path, choice: DeviceChoice) -> Path:
    path = cache_path(config_dir)
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "name": choice.name,
        "address": choice.address,
        "rssi": choice.rssi,
        "reason": choice.reason,
        "password_required": choice.password_required,
        "cached_at": time.time(),
    }
    path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    return path


def clear_cached_device(config_dir: Path) -> None:
    path = cache_path(config_dir)
    try:
        path.unlink()
    except FileNotFoundError:
        return


def public_discovery_status(payload: dict[str, Any] | None) -> dict[str, Any]:
    """Daemon/UI view: never include a real Bluetooth address."""
    data = dict(payload or {})
    state = str(data.get("state") or "searching")
    if state not in DISCOVERY_STATES:
        state = "searching"
    address = data.get("address")
    return {
        "state": state,
        "name": data.get("name"),
        "address": PLACEHOLDER_MAC if address else None,
        "reason": data.get("reason"),
        "rssi": data.get("rssi"),
        "password_required": bool(data.get("password_required")),
        "match_count": data.get("match_count"),
        "updated_at": data.get("updated_at"),
        "stale": bool(data.get("stale")),
        "mock": bool(data.get("mock")),
        "battery": data.get("battery") if isinstance(data.get("battery"), dict) else None,
    }


def write_discovery_status(config_dir: Path, payload: dict[str, Any]) -> Path:
    path = status_path(config_dir)
    path.parent.mkdir(parents=True, exist_ok=True)
    body = dict(payload)
    body["updated_at"] = time.time()
    # Status file is gitignored with local-config/, but still scrub logs.
    path.write_text(json.dumps(body, indent=2) + "\n", encoding="utf-8")
    return path


def read_discovery_status(config_dir: Path) -> dict[str, Any]:
    path = status_path(config_dir)
    if not path.exists():
        return public_discovery_status({"state": "searching"})
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return public_discovery_status({"state": "searching"})
    if not isinstance(payload, dict):
        return public_discovery_status({"state": "searching"})
    return public_discovery_status(payload)


def log_choice(choice: DeviceChoice) -> None:
    log.info(
        "LiTime discovery chose %s (%s, matches=%s, rssi=%s, reason=%s)",
        choice.name,
        scrub_macs(choice.address),
        choice.match_count,
        choice.rssi,
        choice.reason,
    )


def discover_device(
    scanner: Scanner,
    *,
    pattern: str | None = None,
    preferred_prefix: str | None = None,
    timeout_s: float = 5.0,
) -> DeviceChoice | None:
    results = list(scanner(timeout_s))
    choice = select_device(
        results, pattern=pattern, preferred_prefix=preferred_prefix
    )
    if choice is None:
        log.info("LiTime discovery found no matching advertisement")
        return None
    log_choice(choice)
    return choice
