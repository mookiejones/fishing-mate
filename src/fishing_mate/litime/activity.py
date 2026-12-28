"""Non-blocking check of i-Pilot activity so battery reads yield to the motor.

The battery process never takes an i-Pilot lock and never waits on a motor
command. A short HTTP GET of the daemon activity endpoint is enough. If the
daemon is unreachable the read proceeds: the battery reader still cannot
delay i-Pilot, which lives in a separate process.
"""

from __future__ import annotations

import json
import urllib.error
import urllib.request
from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True, slots=True)
class ActivityDecision:
    defer: bool
    reason: str
    reachable: bool


def activity_blocks_read(payload: dict[str, Any] | None) -> ActivityDecision:
    if not payload:
        return ActivityDecision(False, "no-activity-payload", False)
    if payload.get("defer_battery_read") or payload.get("control_busy"):
        reason = str(payload.get("reason") or "ipilot-busy")
        return ActivityDecision(True, reason, True)
    if payload.get("steer_held") or payload.get("steer_hold"):
        return ActivityDecision(True, "steer-held", True)
    steering = payload.get("steering")
    if steering not in (None, 0, "0", "none"):
        return ActivityDecision(True, "motor-steering", True)
    if payload.get("reconnecting"):
        return ActivityDecision(True, "ipilot-reconnecting", True)
    return ActivityDecision(False, "idle", True)


def fetch_activity(url: str, timeout_s: float = 0.25) -> dict[str, Any] | None:
    """GET daemon activity. Never raises into the poller; timeout stays short."""
    try:
        with urllib.request.urlopen(url, timeout=timeout_s) as response:
            raw = response.read()
    except (urllib.error.URLError, TimeoutError, OSError, ValueError):
        return None
    try:
        payload = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        return None
    return payload if isinstance(payload, dict) else None


def should_defer_battery_read(url: str, timeout_s: float = 0.25) -> ActivityDecision:
    payload = fetch_activity(url, timeout_s=timeout_s)
    if payload is None:
        return ActivityDecision(False, "daemon-unreachable", False)
    return activity_blocks_read(payload)
