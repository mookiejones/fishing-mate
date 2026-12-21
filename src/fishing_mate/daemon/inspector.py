"""Fan-out bus for live i-Pilot frames, Signal K deltas, and daemon events."""

from __future__ import annotations

import threading
import time
from collections import deque
from collections.abc import Callable
from typing import Any

from fishing_mate.daemon.privacy import scrub_value

Listener = Callable[[dict[str, Any]], None]


class InspectorBus:
    def __init__(self, maxlen: int = 400) -> None:
        self._events: deque[dict[str, Any]] = deque(maxlen=maxlen)
        self._listeners: list[Listener] = []
        self._lock = threading.Lock()

    def subscribe(self, listener: Listener) -> None:
        with self._lock:
            self._listeners.append(listener)

    def unsubscribe(self, listener: Listener) -> None:
        with self._lock:
            if listener in self._listeners:
                self._listeners.remove(listener)

    def emit(self, event_type: str, **payload: Any) -> dict[str, Any]:
        event = scrub_value(
            {
                "type": event_type,
                "ts": time.time(),
                **payload,
            }
        )
        with self._lock:
            self._events.append(event)
            listeners = list(self._listeners)
        for listener in listeners:
            try:
                listener(event)
            except Exception:
                pass
        return event

    def recent(self, limit: int = 80) -> list[dict[str, Any]]:
        with self._lock:
            items = list(self._events)
        return items[-limit:]
