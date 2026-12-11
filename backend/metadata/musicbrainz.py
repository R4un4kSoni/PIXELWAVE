"""MusicBrainz lookups for release / artist metadata."""

from __future__ import annotations

import json
import urllib.parse
import urllib.request
from typing import Any

from ..services.cache import JsonCache

USER_AGENT = "PIXELWAVE/0.1 (local music visualizer)"
API = "https://musicbrainz.org/ws/2/recording"
_cache = JsonCache("musicbrainz.json", ttl=60 * 60 * 24 * 7)


def _get(url: str, timeout: float = 5.0) -> dict[str, Any] | None:
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return json.load(response)
    except Exception:
        return None


def lookup_track(title: str, artist: str = "") -> dict[str, Any] | None:
    """Look up a recording and return a compact metadata dictionary."""
    title = (title or "").strip()
    artist = (artist or "").strip()
    if not title:
        return None

    key = f"{title.lower()}|{artist.lower()}"
    cached = _cache.get(key)
    if cached is not None:
        return cached

    query = f'recording:"{title}"'
    if artist:
        query += f' AND artist:"{artist}"'
    params = urllib.parse.urlencode({"query": query, "fmt": "json", "limit": 1})
    payload = _get(f"{API}?{params}")
    if not payload:
        return None
    recordings = payload.get("recordings") or []
    if not recordings:
        return None

    recording = recordings[0]
    credits = recording.get("artist-credit") or []
    artists = "".join(
        str(credit.get("name", "")) + str(credit.get("joinphrase", ""))
        for credit in credits
    ).strip()
    releases = recording.get("releases") or []
    release = releases[0] if releases else {}
    release_date = release.get("date") or recording.get("first-release-date") or ""
    genres = [
        item.get("name", "")
        for item in (recording.get("genres") or [])
        if item.get("name")
    ]
    if not genres:
        genres = [
            item.get("name", "")
            for item in (recording.get("tags") or [])
            if item.get("name")
        ]

    result = {
        "title": recording.get("title") or title,
        "artist": artists or artist,
        "album": release.get("title") or "",
        "release_date": release_date,
        "year": release_date[:4],
        "genres": genres[:3],
        "recording_mbid": recording.get("id", ""),
        "release_mbid": release.get("id", ""),
        "score": recording.get("score"),
        "source": "MusicBrainz",
    }
    _cache.set(key, result)
    return result
