"""Platform provider selection.

Import ``media_provider`` and ``audio_provider`` from here rather than reaching
into a platform module. Adding a real Windows or macOS bridge only requires
filling in the corresponding module and wiring it in this switch.
"""

from __future__ import annotations

import sys

from .base import AudioProvider, MediaProvider, UnavailableAudioProvider, UnavailableMediaProvider

__all__ = [
    "AudioProvider",
    "MediaProvider",
    "media_provider",
    "audio_provider",
    "platform_name",
]


def platform_name() -> str:
    if sys.platform.startswith("linux"):
        return "linux"
    if sys.platform == "win32":
        return "windows"
    if sys.platform == "darwin":
        return "macos"
    return sys.platform


def media_provider() -> MediaProvider:
    platform = platform_name()
    if platform == "linux":
        from .linux import LinuxMediaProvider

        return LinuxMediaProvider()
    if platform == "windows":
        from .windows import WindowsMediaProvider

        return WindowsMediaProvider()
    if platform == "macos":
        from .macos import MacOSMediaProvider

        return MacOSMediaProvider()
    return UnavailableMediaProvider(
        f"No media provider for {sys.platform}.", provider="unavailable"
    )


def audio_provider(
    device: str | None = None,
    rate: int = 44100,
    channels: int = 2,
    chunk: int = 1024,
) -> AudioProvider:
    platform = platform_name()
    options = {
        "device": device,
        "rate": rate,
        "channels": channels,
        "chunk": chunk,
    }
    if platform == "linux":
        from .linux import LinuxAudioProvider

        return LinuxAudioProvider(**options)
    if platform == "windows":
        from .windows import WindowsAudioProvider

        return WindowsAudioProvider(**options)
    if platform == "macos":
        from .macos import MacOSAudioProvider

        return MacOSAudioProvider(**options)
    return UnavailableAudioProvider(
        f"No audio capture provider for {sys.platform}.", provider="unavailable"
    )
