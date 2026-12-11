"""Linux providers: MPRIS over D-Bus and a PipeWire/PulseAudio monitor."""

from __future__ import annotations

from typing import Any

from backend.audio.capture import MonitorCapture
from backend.detection.mpris import MPRISClient


class LinuxMediaProvider:
    name = "linux-mpris"

    def __init__(self) -> None:
        self.client = MPRISClient()

    def available(self) -> bool:
        # MPRIS is a session-bus standard; the client also has a playerctl
        # fallback, so availability is reported from the last probe instead of
        # claiming success up front.
        try:
            return self.client.now_playing() is not None or self.client.last_error is None
        except Exception:
            return False

    def now_playing(self) -> dict[str, Any] | None:
        return self.client.now_playing()

    def players(self) -> list[dict[str, Any]]:
        return self.client.players()

    def status(self) -> dict[str, Any]:
        return {
            "provider": self.name,
            "available": self.client.last_error is None,
            "error": self.client.last_error,
        }


class LinuxAudioProvider:
    name = "linux-pipewire"

    def __init__(
        self,
        device: str | None = None,
        rate: int = 44100,
        channels: int = 2,
        chunk: int = 1024,
    ) -> None:
        self.capture = MonitorCapture(
            rate=rate, channels=channels, chunk=chunk, device=device
        )
        self.device = device

    def start(self) -> str:
        source = self.capture.start()
        self.device = source
        return source

    def read(self) -> Any:
        return self.capture.read()

    def stop(self) -> None:
        self.capture.stop()
