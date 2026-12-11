"""MPRIS music detection over D-Bus.

PIXELWAVE never asks the user to search for a track. On Linux the standard
media-session interface is MPRIS (Media Player Remote Interfacing
Specification), exposed on the session bus. Any player that implements it
(Spotify, VLC, mpv, Firefox, Strawberry, ...) can be observed here.

The primary implementation uses ``dbus-next``. If that package is missing or
the session bus is unreachable, we fall back to the ``playerctl`` CLI, which
is itself an MPRIS client.

Public API
----------
    client = MPRISClient()
    client.now_playing()      -> dict | None
    client.players()          -> list[dict]
"""

from __future__ import annotations

import asyncio
import shutil
import subprocess
import threading
from dataclasses import asdict, dataclass, field
from typing import Any

try:  # pragma: no cover - availability depends on the host
    from dbus_next import Message, Variant
    from dbus_next.aio import MessageClient

    DBUS_AVAILABLE = True
except Exception:  # pragma: no cover
    DBUS_AVAILABLE = False
    Message = Variant = MessageClient = None  # type: ignore[assignment]

MPRIS_PREFIX = "org.mpris.MediaPlayer2."
PLAYER_PATH = "/org/mpris/MediaPlayer2"
PLAYER_IFACE = "org.mpris.MediaPlayer2.Player"
PROPS_IFACE = "org.freedesktop.DBus.Properties"


@dataclass
class TrackInfo:
    player: str
    status: str = "Stopped"
    title: str = ""
    artist: str = ""
    album: str = ""
    art_url: str = ""
    duration: float = 0.0  # seconds
    position: float = 0.0  # seconds
    track_id: str = ""
    extra: dict[str, Any] = field(default_factory=dict)

    @property
    def playing(self) -> bool:
        return self.status == "Playing"

    def to_dict(self) -> dict[str, Any]:
        data = asdict(self)
        data["playing"] = self.playing
        return data


def _variant_value(value: Any, default: Any = None) -> Any:
    if isinstance(value, Variant):
        return value.value
    return default if value is None else value


def _pick_player(candidates: list[TrackInfo]) -> TrackInfo | None:
    if not candidates:
        return None
    order = {"Playing": 0, "Paused": 1}
    return sorted(candidates, key=lambda t: order.get(t.status, 2))[0]


class MPRISClient:
    """Persistent MPRIS reader with a lazily-created asyncio loop."""

    def __init__(self, timeout: float = 2.5) -> None:
        self.timeout = timeout
        self._loop: asyncio.AbstractEventLoop | None = None
        self._thread: threading.Thread | None = None
        self._client: Any = None
        self._lock = threading.Lock()
        self._last_error: str | None = None

    # ------------------------------------------------------------- lifecycle

    def _ensure_loop(self) -> asyncio.AbstractEventLoop:
        if self._loop is not None and self._loop.is_running():
            return self._loop
        with self._lock:
            if self._loop is None or not self._loop.is_running():
                loop = asyncio.new_event_loop()
                thread = threading.Thread(
                    target=loop.run_forever,
                    name="pixelwave-mpris",
                    daemon=True,
                )
                thread.start()
                self._loop = loop
                self._thread = thread
        return self._loop

    async def _get_client(self) -> Any:
        if self._client is None:
            self._client = MessageClient()
            await self._client.connect()
        return self._client

    def _reset_client(self) -> None:
        client, self._client = self._client, None
        if client is not None:
            try:
                client.disconnect()
            except Exception:
                pass

    # ---------------------------------------------------------------- reading

    async def _fetch(self) -> list[TrackInfo]:
        client = await self._get_client()
        reply = await client.call(
            Message(
                destination="org.freedesktop.DBus",
                path="/org/freedesktop/DBus",
                interface="org.freedesktop.DBus",
                member="ListNames",
            )
        )
        names = [n for n in reply.body[0] if n.startswith(MPRIS_PREFIX)]

        tracks: list[TrackInfo] = []
        for name in names:
            try:
                tracks.append(await self._read_player(client, name))
            except Exception:
                continue
        return tracks

    async def _read_player(self, client: Any, name: str) -> TrackInfo:
        reply = await client.call(
            Message(
                destination=name,
                path=PLAYER_PATH,
                interface=PROPS_IFACE,
                member="GetAll",
                signature="s",
                body=[PLAYER_IFACE],
            )
        )
        props: dict[str, Any] = reply.body[0] if reply.body else {}

        metadata = _variant_value(props.get("Metadata"), {}) or {}
        status = _variant_value(props.get("PlaybackStatus"), "Stopped") or "Stopped"

        title = str(_variant_value(metadata.get("xesam:title"), "") or "")
        artists = _variant_value(metadata.get("xesam:artist"), []) or []
        if isinstance(artists, str):
            artists = [artists]
        artist = ", ".join(str(a) for a in artists)
        album = str(_variant_value(metadata.get("xesam:album"), "") or "")
        art_url = str(_variant_value(metadata.get("mpris:artUrl"), "") or "")
        track_id = str(_variant_value(metadata.get("mpris:trackid"), "") or "")

        length_us = _variant_value(metadata.get("mpris:length"), 0) or 0
        duration = float(length_us) / 1_000_000 if length_us else 0.0

        position = 0.0
        try:
            pos_reply = await client.call(
                Message(
                    destination=name,
                    path=PLAYER_PATH,
                    interface=PROPS_IFACE,
                    member="Get",
                    signature="ss",
                    body=[PLAYER_IFACE, "Position"],
                )
            )
            position = float(pos_reply.body[0]) / 1_000_000
        except Exception:
            # Some players do not implement Position; not fatal.
            pass

        return TrackInfo(
            player=name[len(MPRIS_PREFIX) :],
            status=str(status),
            title=title,
            artist=artist,
            album=album,
            art_url=art_url,
            duration=round(duration, 3),
            position=round(position, 3),
            track_id=track_id,
            extra={
                "genre": _variant_value(metadata.get("xesam:genre"), []) or [],
                "track_number": _variant_value(metadata.get("xesam:trackNumber"), 0),
            },
        )

    async def _fetch_best(self) -> dict[str, Any] | None:
        tracks = await self._fetch()
        best = _pick_player(tracks)
        return best.to_dict() if best else None

    # ----------------------------------------------------------------- public

    def now_playing(self) -> dict[str, Any] | None:
        """Return the most relevant active track, or None."""
        if DBUS_AVAILABLE:
            try:
                loop = self._ensure_loop()
                future = asyncio.run_coroutine_threadsafe(self._fetch_best(), loop)
                return future.result(timeout=self.timeout)
            except Exception as exc:  # pragma: no cover - host dependent
                self._last_error = str(exc)
                self._reset_client()
        return playerctl_now_playing()

    def players(self) -> list[dict[str, Any]]:
        """Return every visible MPRIS player (for debugging)."""
        if DBUS_AVAILABLE:
            try:
                loop = self._ensure_loop()
                future = asyncio.run_coroutine_threadsafe(self._fetch(), loop)
                return [t.to_dict() for t in future.result(timeout=self.timeout)]
            except Exception as exc:  # pragma: no cover
                self._last_error = str(exc)
                self._reset_client()
        fallback = playerctl_now_playing()
        return [fallback] if fallback else []

    @property
    def last_error(self) -> str | None:
        return self._last_error


# --------------------------------------------------------------- playerctl fallback


def _playerctl(*args: str, timeout: float = 2.0) -> str:
    proc = subprocess.run(
        ["playerctl", *args],
        capture_output=True,
        text=True,
        timeout=timeout,
        check=False,
    )
    return proc.stdout.strip()


def playerctl_now_playing() -> dict[str, Any] | None:
    """Fallback detection using the playerctl CLI (still MPRIS underneath)."""
    if shutil.which("playerctl") is None:
        return None
    try:
        players = [p for p in _playerctl("-l").splitlines() if p.strip()]
    except Exception:
        return None

    fmt = "\t".join(
        [
            "{{status}}",
            "{{title}}",
            "{{artist}}",
            "{{album}}",
            "{{mpris:artUrl}}",
            "{{mpris:length}}",
            "{{position}}",
        ]
    )

    best: dict[str, Any] | None = None
    for player in players:
        try:
            raw = _playerctl("-p", player, "metadata", "--format", fmt)
        except Exception:
            continue
        parts = raw.split("\t")
        if len(parts) < 5:
            continue
        parts += [""] * (7 - len(parts))
        status, title, artist, album, art_url, length_raw, position_raw = parts[:7]

        def _micro(value: str) -> float:
            try:
                number = float(value)
            except (TypeError, ValueError):
                return 0.0
            return number / 1_000_000 if number > 100_000 else number

        data = {
            "player": player,
            "status": status or "Stopped",
            "title": title,
            "artist": artist,
            "album": album,
            "art_url": art_url,
            "duration": round(_micro(length_raw), 3),
            "position": round(_micro(position_raw), 3),
            "track_id": "",
            "extra": {},
            "playing": (status or "") == "Playing",
        }
        if best is None or (data["playing"] and not best["playing"]):
            best = data
    return best


if __name__ == "__main__":  # pragma: no cover
    import json

    print(json.dumps(MPRISClient().now_playing(), indent=2))
