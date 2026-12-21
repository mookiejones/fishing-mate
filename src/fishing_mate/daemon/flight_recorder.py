"""Toggleable MAC-scrubbed JSONL flight recorder."""

from __future__ import annotations

import json
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fishing_mate.daemon.privacy import scrub_value


class FlightRecorder:
    def __init__(self, directory: Path) -> None:
        self.directory = directory
        self.enabled = False
        self.path: Path | None = None
        self._lock = threading.Lock()
        self._fh: Any = None

    def start(self) -> Path:
        with self._lock:
            self.directory.mkdir(parents=True, exist_ok=True)
            stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
            self.path = self.directory / f"session-{stamp}.jsonl"
            self._fh = self.path.open("a", encoding="utf-8")
            self.enabled = True
            self._write_unlocked({"type": "session_start"})
            return self.path

    def stop(self) -> None:
        with self._lock:
            if self.enabled:
                self._write_unlocked({"type": "session_stop"})
            self.enabled = False
            if self._fh is not None:
                try:
                    self._fh.close()
                except OSError:
                    pass
                self._fh = None

    def record(self, event: dict[str, Any]) -> None:
        if not self.enabled:
            return
        with self._lock:
            self._write_unlocked(event)

    def _write_unlocked(self, event: dict[str, Any]) -> None:
        if self._fh is None:
            return
        payload = scrub_value(
            {
                "ts": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
                **event,
            }
        )
        self._fh.write(json.dumps(payload, separators=(",", ":")) + "\n")
        self._fh.flush()

    def status(self) -> dict[str, Any]:
        return {
            "enabled": self.enabled,
            "path": str(self.path) if self.path else None,
        }
