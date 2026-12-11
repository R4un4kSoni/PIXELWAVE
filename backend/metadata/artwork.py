"""Album artwork helpers.

Two sources are supported:
  * the art URL already supplied by MPRIS (often a local file or remote URL),
  * the Cover Art Archive, keyed by a MusicBrainz release id.
"""

from __future__ import annotations

import urllib.parse
import urllib.request

from .musicbrainz import USER_AGENT
from ..services.cache import JsonCache

_cache = JsonCache("artwork.json", ttl=60 * 60 * 24 * 7)

CAA_FRONT = "https://coverartarchive.org/release/{mbid}/front-250"


def cover_art_url(release_mbid: str) -> str | None:
    """Return a Cover Art Archive URL if the release has a front image."""
    if not release_mbid:
        return None
    cached = _cache.get(release_mbid)
    if cached is not None:
        return cached or None

    url = CAA_FRONT.format(mbid=urllib.parse.quote(release_mbid))
    request = urllib.request.Request(
        url, method="HEAD", headers={"User-Agent": USER_AGENT}
    )
    try:
        with urllib.request.urlopen(request, timeout=5.0) as response:
            # The archive redirects to the actual image host.
            final_url = response.geturl()
        _cache.set(release_mbid, final_url)
        return final_url
    except Exception:
        _cache.set(release_mbid, "")
        return None


def artwork_for(now_playing: dict) -> str:
    """Pick the best artwork URL available for an MPRIS track."""
    art = (now_playing or {}).get("art_url") or ""
    if art:
        return art
    release_mbid = (
        (now_playing or {}).get("extra", {}).get("release_mbid") or ""
    )
    if release_mbid:
        return cover_art_url(release_mbid) or ""
    return ""
