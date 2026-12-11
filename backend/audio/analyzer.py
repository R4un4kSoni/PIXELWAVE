"""Real-time FFT analysis of system audio.

The analyzer consumes mono float32 frames from a PipeWire/PulseAudio monitor
and produces the same shape of state the front-end uses for the simulated
source, so visuals do not care where the audio came from.
"""

from __future__ import annotations

import time
from collections import deque

import numpy as np

from .fft import band_energies, log_spectrum, magnitude_spectrum, rms


def _approach(current: float, target: float, dt: float, up: float, down: float) -> float:
    rate = up if target > current else down
    return current + (target - current) * min(1.0, dt * rate)


class AudioAnalyzer:
    def __init__(self, rate: int = 44100, fft_size: int = 2048, bins: int = 64) -> None:
        self.rate = rate
        self.fft_size = fft_size
        self.bins = bins
        self.history: deque[float] = deque(maxlen=48)
        self.smooth = {"bass": 0.0, "mid": 0.0, "treble": 0.0, "volume": 0.0, "energy": 0.0}
        self.beat = 0.0
        self.snare = 0.0
        self._last_beat = 0.0
        self._last_snare = 0.0
        self._last_spectrum = np.zeros(bins, dtype=np.float32)

    def analyze(self, samples: np.ndarray) -> dict:
        dt = max(1e-3, float(np.asarray(samples).shape[0]) / self.rate)

        freqs, magnitudes = magnitude_spectrum(samples, self.rate, self.fft_size)
        bands = band_energies(freqs, magnitudes)
        spectrum = log_spectrum(freqs, magnitudes, self.bins)

        # Smooth the display spectrum slightly; the renderer smooths further.
        spectrum = self._last_spectrum * 0.35 + spectrum * 0.65
        self._last_spectrum = spectrum

        volume = min(1.0, rms(samples) * 3.2)
        energy = bands["bass"] * 0.55 + bands["mid"] * 0.3 + bands["treble"] * 0.15

        self.history.append(energy)
        baseline = sum(self.history) / len(self.history)

        now = time.monotonic()
        if (
            energy > baseline * 1.24
            and energy > 0.08
            and now - self._last_beat > 0.14
        ):
            self.beat = 1.0
            self._last_beat = now
        if (
            bands["mid"] + bands["treble"] > 0.5
            and bands["mid"] + bands["treble"] > bands["bass"] * 1.4
            and now - self._last_snare > 0.16
        ):
            self.snare = 1.0
            self._last_snare = now

        self.smooth["bass"] = _approach(self.smooth["bass"], bands["bass"], dt, 24, 9)
        self.smooth["mid"] = _approach(self.smooth["mid"], bands["mid"], dt, 20, 8)
        self.smooth["treble"] = _approach(self.smooth["treble"], bands["treble"], dt, 20, 8)
        self.smooth["volume"] = _approach(self.smooth["volume"], volume, dt, 18, 6)
        self.smooth["energy"] = _approach(self.smooth["energy"], energy, dt, 18, 5)

        self.beat = max(0.0, self.beat - dt * 4.5)
        self.snare = max(0.0, self.snare - dt * 6.0)

        return {
            "bass": round(self.smooth["bass"], 4),
            "mid": round(self.smooth["mid"], 4),
            "treble": round(self.smooth["treble"], 4),
            "volume": round(self.smooth["volume"], 4),
            "energy": round(self.smooth["energy"], 4),
            "beat": round(self.beat, 4),
            "snare": round(self.snare, 4),
            "spectrum": [round(float(v), 4) for v in spectrum],
            "bpm": 0,
        }
