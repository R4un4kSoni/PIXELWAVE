"""Windows providers (scaffolded, not yet implemented in this build).

The intended native bridges are:

  * media: Global System Media Transport Controls (GSMTC) via WinRT
    (``Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager``)
  * audio: WASAPI loopback capture of the default render endpoint

Both require a Windows host. The adapters below report an honest unavailable
status so the front-end falls back to its simulated signal instead of silently
pretending to monitor anything.
"""

from __future__ import annotations

from typing import Any

from .base import UnavailableAudioProvider, UnavailableMediaProvider

_MEDIA_REASON = (
    "Windows media detection is scaffolded but not bundled in this build. "
    "Implement the GSMTC provider in platforms/windows.py."
)
_AUDIO_REASON = (
    "Windows WASAPI loopback capture is scaffolded but not bundled in this build. "
    "Implement the loopback provider in platforms/windows.py."
)


class WindowsMediaProvider(UnavailableMediaProvider):
    def __init__(self) -> None:
        super().__init__(_MEDIA_REASON, provider="windows-gsmtc")


class WindowsAudioProvider(UnavailableAudioProvider):
    def __init__(
        self,
        device: str | None = None,
        rate: int = 44100,
        channels: int = 2,
        chunk: int = 1024,
    ) -> None:
        super().__init__(_AUDIO_REASON, provider="windows-wasapi")
        self.device = device
        self.rate = rate
        self.channels = channels
        self.chunk = chunk


def session_debug() -> dict[str, Any]:
    """Placeholder for a future GSMTC diagnostics command."""
    return {"provider": "windows-gsmtc", "available": False, "reason": _MEDIA_REASON}
