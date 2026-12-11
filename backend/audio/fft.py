"""FFT helpers for the audio pipeline."""

from __future__ import annotations

import numpy as np

BANDS = ("bass", "mid", "treble")
BAND_RANGES = {"bass": (30.0, 200.0), "mid": (200.0, 2200.0), "treble": (2200.0, 10000.0)}


def to_mono(samples: np.ndarray) -> np.ndarray:
    """Downmix anything shaped (frames, channels) to mono float32."""
    if samples.ndim == 1:
        return samples.astype(np.float32, copy=False)
    return samples.mean(axis=1).astype(np.float32, copy=False)


def _db_to_unit(db: np.ndarray | float) -> np.ndarray | float:
    """Map roughly -70 dB .. -15 dB onto 0 .. 1."""
    return np.clip((np.asarray(db) + 70.0) / 55.0, 0.0, 1.0)


def magnitude_spectrum(
    samples: np.ndarray, rate: int, fft_size: int = 2048
) -> tuple[np.ndarray, np.ndarray]:
    """Return (frequencies, normalised magnitudes 0..1) for a mono frame."""
    mono = to_mono(samples)
    if mono.size < fft_size:
        mono = np.pad(mono, (0, fft_size - mono.size))
    elif mono.size > fft_size:
        mono = mono[-fft_size:]

    window = np.hanning(fft_size).astype(np.float32)
    # Dividing by the window sum makes a full-scale sine land near 1.0.
    spectrum = np.abs(np.fft.rfft(mono * window)) / (window.sum() / 2.0 + 1e-9)
    freqs = np.fft.rfftfreq(fft_size, d=1.0 / rate)

    db = 20.0 * np.log10(spectrum + 1e-9)
    return freqs, _db_to_unit(db).astype(np.float32)


def log_spectrum(
    freqs: np.ndarray,
    magnitudes: np.ndarray,
    bins: int = 64,
    fmin: float = 30.0,
    fmax: float = 12000.0,
) -> np.ndarray:
    """Resample a linear magnitude spectrum into log-spaced bins."""
    max_freq = min(fmax, float(freqs[-1]))
    if max_freq <= fmin:
        return np.zeros(bins, dtype=np.float32)

    edges = np.geomspace(fmin, max_freq, bins + 1)
    out = np.zeros(bins, dtype=np.float32)
    for i in range(bins):
        lo, hi = edges[i], edges[i + 1]
        mask = (freqs >= lo) & (freqs < hi)
        if not mask.any():
            idx = int(np.clip(np.searchsorted(freqs, lo), 0, len(freqs) - 1))
            out[i] = magnitudes[idx]
        else:
            out[i] = float(magnitudes[mask].max())
    return out


def band_energies(
    freqs: np.ndarray, magnitudes: np.ndarray
) -> dict[str, float]:
    """Average energy in the bass, mid and treble ranges."""
    energies: dict[str, float] = {}
    for name, (lo, hi) in BAND_RANGES.items():
        mask = (freqs >= lo) & (freqs < hi)
        energies[name] = float(magnitudes[mask].mean()) if mask.any() else 0.0
    return energies


def rms(samples: np.ndarray) -> float:
    mono = to_mono(samples)
    if mono.size == 0:
        return 0.0
    return float(np.sqrt(np.mean(np.square(mono, dtype=np.float64))) )
