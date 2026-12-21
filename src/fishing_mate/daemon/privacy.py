"""MAC and credential scrubbing for logs, inspector events, and flight records."""

from __future__ import annotations

import re
from typing import Any

MAC_RE = re.compile(r"\b(?:[0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}\b")
PLACEHOLDER_MAC = "AA:BB:CC:DD:EE:FF"
SECRET_KEYS = frozenset(
    {
        "password",
        "passwd",
        "secret",
        "token",
        "api_key",
        "apikey",
        "credential",
        "credentials",
        "camera_password",
    }
)


def scrub_macs(text: str) -> str:
    """Replace Bluetooth MAC addresses with the documentation placeholder."""
    return MAC_RE.sub(PLACEHOLDER_MAC, text)


def scrub_value(value: Any) -> Any:
    """Recursively scrub MAC addresses and redact secret-looking keys."""
    if isinstance(value, str):
        return scrub_macs(value)
    if isinstance(value, dict):
        out: dict[str, Any] = {}
        for key, item in value.items():
            if str(key).lower() in SECRET_KEYS:
                out[key] = "***"
            else:
                out[key] = scrub_value(item)
        return out
    if isinstance(value, list):
        return [scrub_value(item) for item in value]
    if isinstance(value, tuple):
        return tuple(scrub_value(item) for item in value)
    return value
