"""Backend unit tests that need no network, no player and no audio device.

Run with::

    python3 -m unittest discover -s tests -p 'test_*.py'
"""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import json
import tempfile

from backend.audio.analyzer import AudioAnalyzer
from backend.audio.fft import band_energies, magnitude_spectrum, rms, to_mono
from backend.config import load_config
from backend.lyrics.lyrics_provider import parse_lrc
from backend.server import _sniff_image


def tone(freq: float, rate: int = 44100, frames: int = 2048, amp: float = 0.6):
    t = np.arange(frames, dtype=np.float32) / rate
    return (amp * np.sin(2 * np.pi * freq * t)).astype(np.float32)


class LrcTests(unittest.TestCase):
    def test_sorted_stamped_lines(self) -> None:
        text = "\n".join(
            [
                "[ar:Someone]",
                "[00:12.50]Second line",
                "[00:01.00]First line",
                "[00:20]Third line",
            ]
        )
        lines = parse_lrc(text)
        self.assertEqual([line["text"] for line in lines], ["First line", "Second line", "Third line"])
        self.assertAlmostEqual(lines[0]["t"], 1.0)
        self.assertAlmostEqual(lines[1]["t"], 12.5)
        self.assertAlmostEqual(lines[2]["t"], 20.0)

    def test_duplicate_stamps_are_dropped(self) -> None:
        lines = parse_lrc("[00:05.00]Echo\n[00:05.00]Echo")
        self.assertEqual(len(lines), 1)

    def test_metadata_and_plain_text_ignored(self) -> None:
        self.assertEqual(parse_lrc("[ti:Song]\nno timestamps here"), [])

    def test_colon_milliseconds(self) -> None:
        lines = parse_lrc("[01:02:50]Colon form")
        self.assertAlmostEqual(lines[0]["t"], 62.5)


class FftTests(unittest.TestCase):
    def test_to_mono_downmixes(self) -> None:
        stereo = np.array([[1.0, 3.0], [2.0, 4.0]], dtype=np.float32)
        np.testing.assert_allclose(to_mono(stereo), [2.0, 3.0])

    def test_bass_tone_lands_in_bass_band(self) -> None:
        freqs, magnitudes = magnitude_spectrum(tone(80), 44100)
        bands = band_energies(freqs, magnitudes)
        self.assertGreater(bands["bass"], bands["mid"])
        self.assertGreater(bands["bass"], bands["treble"])

    def test_treble_tone_lands_in_treble_band(self) -> None:
        freqs, magnitudes = magnitude_spectrum(tone(6000), 44100)
        bands = band_energies(freqs, magnitudes)
        self.assertGreater(bands["treble"], bands["bass"])

    def test_silence_has_no_energy(self) -> None:
        freqs, magnitudes = magnitude_spectrum(np.zeros(2048, dtype=np.float32), 44100)
        bands = band_energies(freqs, magnitudes)
        for name in ("bass", "mid", "treble"):
            self.assertLess(bands[name], 0.02)
        self.assertLess(rms(np.zeros(512, dtype=np.float32)), 1e-9)


class AnalyzerTests(unittest.TestCase):
    def test_state_shape_and_range(self) -> None:
        analyzer = AudioAnalyzer()
        state = analyzer.analyze(tone(120))
        for key in ("bass", "mid", "treble", "volume", "energy", "beat", "snare"):
            self.assertIn(key, state)
            self.assertGreaterEqual(state[key], 0.0)
            self.assertLessEqual(state[key], 1.0)
        self.assertEqual(len(state["spectrum"]), 64)

    def test_follows_bass_then_treble(self) -> None:
        analyzer = AudioAnalyzer()
        for _ in range(24):
            analyzer.analyze(tone(90))
        bass_heavy = analyzer.analyze(tone(90))
        self.assertGreater(bass_heavy["bass"], bass_heavy["treble"])

        analyzer = AudioAnalyzer()
        for _ in range(24):
            analyzer.analyze(tone(7000))
        treble_heavy = analyzer.analyze(tone(7000))
        self.assertGreater(treble_heavy["treble"], treble_heavy["bass"])


class ConfigTests(unittest.TestCase):
    def test_missing_file_uses_defaults(self) -> None:
        config = load_config("/nonexistent/pixelwave.json")
        self.assertEqual(config["server"]["host"], "127.0.0.1")
        self.assertEqual(config["audio"]["rate"], 44100)
        self.assertEqual(config["visuals"]["default_theme"], "sunset")

    def test_partial_file_is_merged(self) -> None:
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as handle:
            json.dump({"server": {"port": 9000}, "audio": {"chunk": 2048}}, handle)
            path = handle.name
        try:
            config = load_config(path)
        finally:
            Path(path).unlink(missing_ok=True)
        self.assertEqual(config["server"]["port"], 9000)
        self.assertEqual(config["server"]["host"], "127.0.0.1")
        self.assertEqual(config["audio"]["chunk"], 2048)
        self.assertEqual(config["audio"]["rate"], 44100)


class ArtworkSniffTests(unittest.TestCase):
    def test_known_image_signatures(self) -> None:
        self.assertEqual(_sniff_image(b"\x89PNG\r\n\x1a\n" + b"\0" * 16), "image/png")
        self.assertEqual(_sniff_image(b"\xff\xd8\xff\xe0" + b"\0" * 16), "image/jpeg")
        self.assertEqual(_sniff_image(b"GIF89a" + b"\0" * 16), "image/gif")
        self.assertEqual(_sniff_image(b"RIFF\0\0\0\0WEBPVP8 "), "image/webp")

    def test_non_images_rejected(self) -> None:
        self.assertIsNone(_sniff_image(b"<html>not an image</html>"))
        self.assertIsNone(_sniff_image(b""))


if __name__ == "__main__":
    unittest.main()
