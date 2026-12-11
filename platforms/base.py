"""Provider contracts for PIXELWAVE.

The visualizer is platform-neutral. Detection and audio capture are supplied by
one media provider and one audio provider so Linux, Windows and macOS can be
implemented without touching the HTTP server or the front-end.

A provider is intentionally small:

    media.now_playing()  -> the same dict shape the MPRIS client returns, or None
    media.players()      -> list of visible sessions
    media.status()       -> {"provider", "available", "error"}
    audio.start()        -> human-readable source name
    audio.read()         -> one mono float32 frame, or None at EOF
    audio.stop()         -> release the capture device

PIXELWAVE only listens. Providers must never route audio to an output device,
write it to disk, or upload it.
"""

from __future__ import annotations

from typing import Any, Protocol, runtime_checkable


@runtime_checkable
class MediaProvider(Protocol):
    name: str

    def available(self) -> bool: ...

    def now_playing(self) -> dict[str, Any] | None: ...

    def players(self) -> list[dict[str, Any]]: ...

    def status(self) -> dict[str, Any]: ...


@runtime_checkable
class AudioProvider(Protocol):
    name: str

    def start(self) -> str: ...

    def read(self) -> Any: ...

    def stop(self) -> None: ...


class UnavailableMediaProvider:
    """A provider that reports why this platform cannot detect sessions yet."""

    name = "unavailable"

    def __init__(self, reason: str, provider: str = "unavailable") -> None:
        self.reason = reason
        self.name = provider

    def available(self) -> bool:
        return False

    def now_playing(self) -> dict[str, Any] | None:
        return None

    def players(self) -> list[dict[str, Any]]:
        return []

    def status(self) -> dict[str, Any]:
        return {"provider": self.name, "available": False, "error": self.reason}


class UnavailableAudioProvider:
    """A capture provider that explains which native bridge is missing."""

    name = "unavailable"

    def __init__(self, reason: str, provider: str = "unavailable") -> None:
        self.reason = reason
        self.name = provider

    def start(self) -> str:
        raise RuntimeError(self.reason)

    def read(self) -> Any:
        raise RuntimeError(self.reason)

    def stop(self) -> None:
        return None
