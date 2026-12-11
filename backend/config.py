"""Load ``config/default.json`` with safe defaults.

The file is optional. Every value falls back to the defaults below so a fresh
checkout, a corrupt file or a missing config directory still starts.
"""

from __future__ import annotations

import copy
import json
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
CONFIG_PATH = ROOT / "config" / "default.json"

DEFAULTS: dict[str, Any] = {
    "server": {"host": "127.0.0.1", "port": 8765},
    "audio": {"rate": 44100, "channels": 2, "chunk": 1024},
    "visuals": {
        "default_theme": "sunset",
        "themes": ["sunrise", "sunset", "moon", "evening", "rainy"],
    },
    "metadata": {"cache_ttl_hours": 168},
}


def _merge(base: dict[str, Any], update: dict[str, Any]) -> None:
    for key, value in update.items():
        if isinstance(value, dict) and isinstance(base.get(key), dict):
            _merge(base[key], value)
        else:
            base[key] = value


def load_config(path: str | Path | None = None) -> dict[str, Any]:
    """Return the merged config. Unknown keys are preserved."""
    data = copy.deepcopy(DEFAULTS)
    try:
        raw = json.loads(Path(path or CONFIG_PATH).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return data
    if isinstance(raw, dict):
        _merge(data, raw)
    return data
