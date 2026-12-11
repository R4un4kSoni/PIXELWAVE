"""Tiny JSON cache used for metadata and lyrics lookups."""

from __future__ import annotations

import json
import os
import tempfile
import threading
import time
from pathlib import Path
from typing import Any

DEFAULT_CACHE_DIR = Path(__file__).resolve().parents[2] / "data" / "cache"


class JsonCache:
    def __init__(self, name: str, ttl: float = 86400.0) -> None:
        self.ttl = ttl
        self.path = DEFAULT_CACHE_DIR / name
        self._lock = threading.Lock()
        self._data: dict[str, Any] = {}
        self._load()

    def _load(self) -> None:
        try:
            with self.path.open("r", encoding="utf-8") as fh:
                payload = json.load(fh)
            if isinstance(payload, dict):
                self._data = payload
        except (OSError, ValueError):
            self._data = {}

    def _save(self) -> None:
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            fd, tmp = tempfile.mkstemp(dir=self.path.parent, prefix=".cache-")
            with os.fdopen(fd, "w", encoding="utf-8") as fh:
                json.dump(self._data, fh, ensure_ascii=False, indent=1)
            os.replace(tmp, self.path)
        except OSError:
            pass

    def get(self, key: str) -> Any | None:
        entry = self._data.get(key)
        if not entry:
            return None
        if self.ttl and time.time() - float(entry.get("at", 0)) > self.ttl:
            return None
        return entry.get("value")

    def set(self, key: str, value: Any) -> None:
        with self._lock:
            self._data[key] = {"at": time.time(), "value": value}
            self._save()
