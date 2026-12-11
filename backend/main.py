"""PIXELWAVE command line entry point.

Usage
-----
    python3 -m backend.main --serve          # start the local app (default)
    python3 -m backend.main --probe          # live MPRIS + audio band meter
    python3 -m backend.main --track          # print the current track as JSON
    python3 -m backend.main --lyrics "Title" "Artist"
"""

from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.request
import webbrowser

from platforms import audio_provider, media_provider

from .audio.analyzer import AudioAnalyzer
from .config import load_config
from .lyrics.lyrics_provider import fetch_lyrics
from .server import run_server


def _bar(value: float, width: int = 22) -> str:
    filled = int(round(max(0.0, min(1.0, value)) * width))
    return "#" * filled + "." * (width - filled)


def _running_url(host: str, port: int) -> str | None:
    """Return the base URL when a PIXELWAVE server is already answering."""
    probe_host = "127.0.0.1" if host in ("", "0.0.0.0", "::") else host
    url = f"http://{probe_host}:{port}/api/health"
    try:
        with urllib.request.urlopen(url, timeout=0.6) as response:
            payload = json.load(response)
    except Exception:
        return None
    if isinstance(payload, dict) and payload.get("ok"):
        return f"http://{probe_host}:{port}/"
    return None


def probe(seconds: float = 8.0, device: str | None = None) -> int:
    media = media_provider()
    track = media.now_playing()
    if track:
        print(f"track  {track['artist']} - {track['title']} [{track['status']}]")
    else:
        status = media.status()
        detail = status.get("error") or "no media session found"
        print(f"track  {detail}")

    capture = audio_provider(device)
    try:
        source = capture.start()
    except Exception as exc:
        print(f"audio  unavailable: {exc}")
        return 1

    print(f"audio  monitoring {source}")
    analyzer = AudioAnalyzer()
    started = time.monotonic()
    last_track = time.monotonic()
    try:
        while time.monotonic() - started < seconds:
            frame = capture.read()
            if frame is None:
                print("audio  capture ended")
                break
            state = analyzer.analyze(frame)

            if time.monotonic() - last_track > 1.0:
                last_track = time.monotonic()
                fresh = media.now_playing()
                if fresh and fresh.get("title"):
                    track = fresh

            sys.stdout.write(
                "\rBASS {}  MID {}  TREB {}  VOL {}  {}".format(
                    _bar(state["bass"]),
                    _bar(state["mid"]),
                    _bar(state["treble"]),
                    _bar(state["volume"]),
                    (track or {}).get("title", "")[:28].ljust(28),
                )
            )
            sys.stdout.flush()
    except KeyboardInterrupt:
        pass
    finally:
        capture.stop()
        print()
    return 0


def main(argv: list[str] | None = None) -> int:
    config = load_config()
    parser = argparse.ArgumentParser(
        prog="pixelwave", description="PIXELWAVE — real-time pixel music companion"
    )
    parser.add_argument("--serve", action="store_true", help="start the local app")
    parser.add_argument("--probe", action="store_true", help="print a live band meter")
    parser.add_argument("--track", action="store_true", help="print current MPRIS track")
    parser.add_argument(
        "--lyrics",
        nargs=2,
        metavar=("TITLE", "ARTIST"),
        help="look up synced lyrics and print a summary",
    )
    parser.add_argument("--seconds", type=float, default=8.0, help="probe duration")
    parser.add_argument("--device", help="force a specific monitor source")
    parser.add_argument("--host", default=config["server"]["host"])
    parser.add_argument("--port", type=int, default=int(config["server"]["port"]))
    parser.add_argument("--no-browser", action="store_true")
    parser.add_argument("--no-capture", action="store_true")
    args = parser.parse_args(argv)

    if args.track:
        print(
            json.dumps(
                media_provider().now_playing(), indent=2, ensure_ascii=False
            )
        )
        return 0

    if args.lyrics:
        title, artist = args.lyrics
        result = fetch_lyrics(title, artist)
        print(f"source  {result.get('source')}")
        print(f"synced  {len(result.get('synced') or [])} lines")
        for line in (result.get("synced") or [])[:5]:
            print(f"  {line['t']:7.2f}s  {line['text']}")
        if not result.get("synced"):
            print(f"plain   {len(result.get('plain') or '')} characters")
        return 0

    if args.probe:
        return probe(args.seconds, args.device)

    existing = _running_url(args.host, args.port)
    if existing:
        print(f"PIXELWAVE is already running at {existing}")
        if not args.no_browser:
            webbrowser.open(existing)
        return 0

    run_server(
        host=args.host,
        port=args.port,
        open_browser=not args.no_browser,
        capture_audio=not args.no_capture,
        config=config,
    )
    return 0


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main())
