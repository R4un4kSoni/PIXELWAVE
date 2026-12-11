"""macOS providers (scaffolded, not yet implemented in this build).

The intended native bridges are:

  * media: the system Now Playing information
    (``MPNowPlayingInfoCenter`` / MediaRemote)
  * audio: ScreenCaptureKit audio capture of system output

Both require a macOS host and the relevant entitlements. The adapters below
report an honest unavailable status so the front-end falls back to its simulated
signal instead of silently pretending to monitor anything.
"""

from __future__ import annotations

from typing import Any

from .base import UnavailableAudioProvider, UnavailableMediaProvider

_MEDIA_REASON = (
    "macOS Now Playing detection is scaffolded but not bundled in this build. "
    "Implement the MediaRemote provider in platforms/macos.py."
)
_AUDIO_REASON = (
    "macOS ScreenCaptureKit audio capture is scaffolded but not bundled in this "
    "build. Implement the loopback provider in platforms/macos.py."
)


class MacOSMediaProvider(UnavailableMediaProvider):
    def __init__(self) -> None:
        super().__init__(_MEDIA_REASON, provider="macos-now-playing")


class MacOSAudioProvider(UnavailableAudioProvider):
    def __init__(
        self,
        device: str | None = None,
        rate: int = 44100,
        channels: int = 2,
        chunk: int = 1024,
    ) -> None:
        super().__init__(_AUDIO_REASON, provider="macos-screencapturekit")
        self.device = device
        self.rate = rate
        self.channels = channels
        self.chunk = chunk


def session_debug() -> dict[str, Any]:
    """Placeholder for a future Now Playing diagnostics command."""
    return {"provider": "macos-now-playing", "available": False, "reason": _MEDIA_REASON}
