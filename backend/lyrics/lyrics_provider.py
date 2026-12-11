"""Lyrics lookup via LRCLIB (https://lrclib.net).

LRCLIB is a community database of plain and synced (LRC) lyrics exposed
through a free HTTP API. PIXELWAVE only fetches lyrics on demand for the
track that is already playing; it does not scrape or redistribute lyrics.

If no synced lyrics exist, playback of the visualizer continues normally.
"""

from __future__ import annotations

import json
import re
import urllib.error
import urllib.parse
import urllib.request

from ..config import load_config
from ..services.cache import JsonCache

USER_AGENT = "PIXELWAVE/0.1 (local music visualizer)"
GET_URL = "https://lrclib.net/api/get"
SEARCH_URL = "https://lrclib.net/api/search"

_TTL_HOURS = float(load_config()["metadata"].get("cache_ttl_hours", 168) or 168)
_cache = JsonCache("lyrics.json", ttl=max(1.0, _TTL_HOURS) * 3600)

# [mm:ss.xx] or [mm:ss:xx] timestamps.
LRC_TIME = re.compile(r"\[(\d{1,3}):(\d{2}(?:[.:]\d{1,3})?)\]")
LRC_META = re.compile(r"^\[[a-zA-Z#]+:.*\]$")


def parse_lrc(text: str) -> list[dict]:
    """Parse an LRC document into [{t: seconds, text: str}, ...]."""
    lines: list[dict] = []
    for raw in (text or "").splitlines():
        raw = raw.strip()
        if not raw or LRC_META.match(raw):
            continue
        stamps = LRC_TIME.findall(raw)
        if not stamps:
            continue
        content = LRC_TIME.sub("", raw).strip()
        for minutes, seconds in stamps:
            try:
                stamp = int(minutes) * 60 + float(seconds.replace(":", "."))
            except ValueError:
                continue
            lines.append({"t": round(stamp, 3), "text": content})
    lines.sort(key=lambda item: item["t"])
    # Drop duplicate timestamps that some LRC files contain.
    deduped: list[dict] = []
    for line in lines:
        if deduped and abs(deduped[-1]["t"] - line["t"]) < 1e-6:
            continue
        deduped.append(line)
    return deduped


def _fetch_json(url: str, timeout: float = 6.0) -> dict | list | None:
    request = urllib.request.Request(
        url,
        headers={"User-Agent": USER_AGENT, "Accept": "application/json"},
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return json.load(response)
    except (urllib.error.HTTPError, urllib.error.URLError, ValueError, OSError):
        return None


def fetch_lyrics(
    title: str, artist: str = "", duration: float | None = None
) -> dict:
    """Return {"synced": [...], "plain": str, "source": "LRCLIB"}."""
    title = (title or "").strip()
    artist = (artist or "").strip()
    empty = {"synced": [], "plain": "", "source": "LRCLIB", "instrumental": False}
    if not title:
        return empty

    key = f"{title.lower()}|{artist.lower()}|{int(duration or 0)}"
    cached = _cache.get(key)
    if cached is not None:
        return cached

    params = {"track_name": title, "artist_name": artist}
    if duration:
        params["duration"] = str(int(round(duration)))
    url = f"{GET_URL}?{urllib.parse.urlencode(params)}"
    data = _fetch_json(url)

    if not data or not isinstance(data, dict):
        search_params = {"track_name": title, "artist_name": artist}
        results = _fetch_json(f"{SEARCH_URL}?{urllib.parse.urlencode(search_params)}")
        if isinstance(results, list):
            candidates = [r for r in results if r.get("syncedLyrics")]
            if not candidates:
                candidates = [r for r in results if r.get("plainLyrics")]
            if candidates:
                data = candidates[0]

    if not data or not isinstance(data, dict):
        _cache.set(key, empty)
        return empty

    synced = parse_lrc(data.get("syncedLyrics") or "")
    plain = data.get("plainLyrics") or ""
    result = {
        "synced": synced,
        "plain": plain,
        "instrumental": bool(data.get("instrumental")),
        "source": "LRCLIB",
        "match": {
            "title": data.get("trackName") or title,
            "artist": data.get("artistName") or artist,
            "album": data.get("albumName") or "",
            "duration": data.get("duration"),
        },
    }
    _cache.set(key, result)
    return result
