"""System audio capture via a PipeWire / PulseAudio monitor source.

On Linux, ``parec`` can record the monitor of an output sink. That is exactly
what PIXELWAVE needs: a copy of what the machine is playing, without touching
the player itself.

This module only captures audio. It never writes audio to disk.
"""

from __future__ import annotations

import shutil
import subprocess
from typing import Iterable

import numpy as np


def _pactl(*args: str, timeout: float = 2.0) -> str:
    proc = subprocess.run(
        ["pactl", *args],
        capture_output=True,
        text=True,
        timeout=timeout,
        check=False,
    )
    return proc.stdout.strip()


def list_monitors() -> list[str]:
    """Return every available monitor source name."""
    if shutil.which("pactl") is None:
        return []
    try:
        lines = _pactl("list", "short", "sources").splitlines()
    except Exception:
        return []
    sources: list[str] = []
    for line in lines:
        parts = line.split("\t")
        if len(parts) >= 2:
            sources.append(parts[1])
    return [s for s in sources if s.endswith(".monitor")]


def resolve_monitor(device: str | None = None) -> str:
    """Find the monitor source that corresponds to the default output sink."""
    if device:
        return device
    if shutil.which("pactl") is None:
        raise RuntimeError(
            "pactl was not found. Install pipewire-pulse or pulseaudio-utils."
        )

    try:
        sink = _pactl("get-default-sink")
    except Exception:
        sink = ""

    monitor = f"{sink}.monitor" if sink else ""
    monitors = list_monitors()
    if monitor and monitor in monitors:
        return monitor
    if monitors:
        return monitors[0]
    raise RuntimeError(
        "No monitor source found. Check that PipeWire/PulseAudio is running and "
        "that an output sink is active."
    )


class MonitorCapture:
    """Blocking reader that yields mono float32 frames from a monitor source."""

    def __init__(
        self,
        rate: int = 44100,
        channels: int = 2,
        chunk: int = 1024,
        device: str | None = None,
    ) -> None:
        self.rate = rate
        self.channels = channels
        self.chunk = chunk
        self.device = device
        self.proc: subprocess.Popen[bytes] | None = None
        self._chunk_bytes = chunk * channels * 4

    def start(self) -> str:
        if shutil.which("parec") is None:
            raise RuntimeError(
                "parec was not found. Install pulseaudio-utils or pipewire-pulse."
            )
        device = resolve_monitor(self.device)
        self.device = device
        cmd = [
            "parec",
            f"--device={device}",
            "--format=float32le",
            f"--rate={self.rate}",
            f"--channels={self.channels}",
            "--latency-msec=30",
            "--client-name=PIXELWAVE",
        ]
        self.proc = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            bufsize=0,
        )
        return device

    def read(self) -> np.ndarray | None:
        """Read one chunk and return mono float32 samples, or None on EOF."""
        if self.proc is None or self.proc.stdout is None:
            raise RuntimeError("MonitorCapture.start() must be called first.")

        buffer = bytearray()
        while len(buffer) < self._chunk_bytes:
            data = self.proc.stdout.read(self._chunk_bytes - len(buffer))
            if not data:
                return None
            buffer.extend(data)

        frames = np.frombuffer(bytes(buffer), dtype="<f4")
        if frames.size % self.channels != 0:
            frames = frames[: frames.size - (frames.size % self.channels)]
        frames = frames.reshape(-1, self.channels)
        return frames.mean(axis=1).astype(np.float32, copy=False)

    def stop(self) -> None:
        if self.proc is not None:
            try:
                self.proc.terminate()
                self.proc.wait(timeout=1.0)
            except Exception:
                try:
                    self.proc.kill()
                except Exception:
                    pass
            self.proc = None

    def __enter__(self) -> "MonitorCapture":
        self.start()
        return self

    def __exit__(self, *exc: object) -> None:
        self.stop()

    def __iter__(self) -> Iterable[np.ndarray]:
        while True:
            frame = self.read()
            if frame is None:
                return
            yield frame
