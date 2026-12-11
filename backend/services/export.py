"""Visual recording helpers (Stage 6).

The recording path intentionally captures only the visualizer window. Audio is
not recorded or redistributed: PIXELWAVE observes playback, it does not copy
music.

On X11 an ffmpeg x11grab command is enough. On Wayland, use the desktop
portal's ScreenCast pipeline (or OBS) and pass the resulting feed to ffmpeg.
"""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path
from typing import Sequence


def ffmpeg_available() -> bool:
    return shutil.which("ffmpeg") is not None


def build_x11_command(
    output: str | Path,
    x: int,
    y: int,
    width: int,
    height: int,
    fps: int = 60,
    duration: float | None = None,
    display: str = ":0.0",
) -> list[str]:
    cmd = [
        "ffmpeg",
        "-y",
        "-f",
        "x11grab",
        "-framerate",
        str(fps),
        "-video_size",
        f"{width}x{height}",
        "-i",
        f"{display}+{x},{y}",
    ]
    if duration:
        cmd += ["-t", str(duration)]
    cmd += [
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "18",
        "-pix_fmt",
        "yuv420p",
        str(output),
    ]
    return cmd


def record_region(
    output: str | Path,
    x: int,
    y: int,
    width: int,
    height: int,
    fps: int = 60,
    duration: float | None = None,
    display: str = ":0.0",
) -> subprocess.Popen:
    """Start an ffmpeg recording of a screen region. Caller owns the process."""
    if not ffmpeg_available():
        raise RuntimeError("ffmpeg was not found on PATH.")
    cmd = build_x11_command(output, x, y, width, height, fps, duration, display)
    return subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def ensure_output_dir(paths: Sequence[str | Path]) -> None:
    for path in paths:
        Path(path).parent.mkdir(parents=True, exist_ok=True)
