"""Local HTTP server for PIXELWAVE.

Serves the front-end, exposes the current MPRIS track, streams analysed audio
state over SSE, and proxies synced-lyrics lookups. Everything stays on
127.0.0.1 by default; system audio is read locally and never uploaded.
"""

from __future__ import annotations

import json
import queue
import threading
import time
import urllib.parse
import urllib.request
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from platforms import audio_provider, media_provider, platform_name

from . import __version__
from .audio.analyzer import AudioAnalyzer
from .config import load_config
from .lyrics.lyrics_provider import fetch_lyrics
from .metadata.musicbrainz import lookup_track

ROOT = Path(__file__).resolve().parents[1]
FRONTEND = ROOT / "frontend"
MAX_ARTWORK_BYTES = 8 * 1024 * 1024
CONFIG = load_config()


class AudioHub:
    """One capture thread, many SSE subscribers."""

    def __init__(
        self,
        enabled: bool = True,
        rate: int = 44100,
        channels: int = 2,
        chunk: int = 1024,
    ) -> None:
        self.enabled = enabled
        self.latest: dict | None = None
        self.error: str | None = None
        self.device: str | None = None
        self.provider: str = "unavailable"
        self.running = False
        self.rate = rate
        self.channels = channels
        self.chunk = chunk
        self._lock = threading.Lock()
        self._subscribers: set[queue.Queue] = set()
        self._thread: threading.Thread | None = None
        self._stop = threading.Event()
        self._analyzer = AudioAnalyzer(rate=rate)
        self._capture = None

    def configure_audio(self, options: dict) -> None:
        """Apply the config file's audio block before the thread starts."""
        if not isinstance(options, dict):
            return
        self.rate = int(options.get("rate", self.rate))
        self.channels = int(options.get("channels", self.channels))
        self.chunk = int(options.get("chunk", self.chunk))
        self._analyzer = AudioAnalyzer(rate=self.rate)

    def start(self) -> None:
        if not self.enabled or self._thread is not None:
            return
        self._thread = threading.Thread(
            target=self._run, name="pixelwave-audio", daemon=True
        )
        self._thread.start()

    def _run(self) -> None:
        # Retry on startup and when the output device disappears. This matters
        # for an autostarted service: PipeWire, Bluetooth sinks and players can
        # come up after login, and the wheel should recover without a restart.
        while not self._stop.is_set():
            capture = None
            try:
                capture = audio_provider(
                    rate=self.rate, channels=self.channels, chunk=self.chunk
                )
                self._capture = capture
                self.provider = getattr(capture, "name", "unavailable")
                self.device = capture.start()
                self.error = None
                self.running = True
            except Exception as exc:  # pragma: no cover - host dependent
                self.running = False
                self.error = str(exc)
                self._capture = None
                if self._stop.wait(3.0):
                    break
                continue

            try:
                while not self._stop.is_set():
                    frame = capture.read()
                    if frame is None:
                        self.error = "Audio capture ended; reconnecting."
                        break
                    state = self._analyzer.analyze(frame)
                    state["device"] = self.device
                    state["ts"] = round(time.time(), 3)
                    self.latest = state
                    self._publish(state)
            except Exception as exc:  # pragma: no cover
                self.error = str(exc)
            finally:
                self.running = False
                self.latest = None
                try:
                    capture.stop()
                except Exception:
                    pass
                self._capture = None

            if self._stop.wait(2.0):
                break

    def _publish(self, state: dict) -> None:
        with self._lock:
            subscribers = list(self._subscribers)
        dead: list[queue.Queue] = []
        for q in subscribers:
            try:
                q.put_nowait(state)
            except queue.Full:
                try:
                    q.get_nowait()
                except queue.Empty:
                    pass
                try:
                    q.put_nowait(state)
                except queue.Full:
                    dead.append(q)
        if dead:
            with self._lock:
                for q in dead:
                    self._subscribers.discard(q)

    def subscribe(self) -> queue.Queue:
        q: queue.Queue = queue.Queue(maxsize=8)
        with self._lock:
            self._subscribers.add(q)
        return q

    def unsubscribe(self, q: queue.Queue) -> None:
        with self._lock:
            self._subscribers.discard(q)

    def snapshot(self, wait: float = 0.2) -> dict | None:
        if self.latest is not None:
            return self.latest
        deadline = time.monotonic() + wait
        while time.monotonic() < deadline and self.error is None:
            time.sleep(0.02)
        return self.latest

    def status(self) -> dict:
        with self._lock:
            subscribers = len(self._subscribers)
        return {
            "enabled": self.enabled,
            "running": self.running,
            "provider": self.provider,
            "platform": platform_name(),
            "device": self.device,
            "error": self.error,
            "has_state": self.latest is not None,
            "subscribers": subscribers,
            "rate": self.rate,
            "channels": self.channels,
            "chunk": self.chunk,
        }

    def stop(self) -> None:
        self._stop.set()
        if self._capture is not None:
            self._capture.stop()


HUB = AudioHub(enabled=False)
MEDIA = media_provider()
_np_cache: dict = {"at": 0.0, "value": None}


def _sniff_image(data: bytes) -> str | None:
    """Return an image MIME type only when the bytes really look like one."""
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "image/gif"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data[:2] == b"BM":
        return "image/bmp"
    return None


def current_track(enrich: bool = False) -> dict | None:
    now = time.monotonic()
    if now - float(_np_cache["at"]) < 1.0:
        return _np_cache["value"]
    try:
        value = MEDIA.now_playing()
    except Exception:
        value = None
    _np_cache.update({"at": now, "value": value})
    return value


class PixelwaveHandler(SimpleHTTPRequestHandler):
    server_version = f"PIXELWAVE/{__version__}"

    def __init__(self, *args, **kwargs) -> None:
        super().__init__(*args, directory=str(FRONTEND), **kwargs)

    # Keep the console readable; errors still surface through responses.
    def log_message(self, fmt: str, *args) -> None:  # noqa: A003
        pass

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    # ------------------------------------------------------------------ GET

    def do_GET(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        path = parsed.path
        query = parse_qs(parsed.query)

        if path == "/api/now-playing":
            return self._json(current_track() or {"playing": False})
        if path == "/api/players":
            try:
                return self._json(MEDIA.players())
            except Exception as exc:
                return self._json({"error": str(exc)}, status=500)
        if path == "/api/artwork":
            return self._artwork(query)
        if path == "/api/lyrics":
            return self._lyrics(query)
        if path == "/api/metadata":
            return self._metadata(query)
        if path == "/api/events":
            return self._events()
        if path == "/api/config":
            return self._json(CONFIG)
        if path == "/api/health":
            media_status = MEDIA.status()
            return self._json(
                {
                    "ok": True,
                    "version": __version__,
                    "platform": platform_name(),
                    "audio": HUB.status(),
                    "media": media_status,
                    "mpris": {
                        "available": media_status.get("available", False),
                        "error": media_status.get("error"),
                    },
                }
            )

        self.path = path
        return super().do_GET()

    # -------------------------------------------------------------- helpers

    def _json(self, payload, status: int = 200) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    # ------------------------------------------------------------- artwork

    def _artwork(self, query: dict) -> None:
        """Proxy local or remote album art so the browser can display it.

        MPRIS players often report ``file://`` artwork, which an HTTP page is
        not allowed to load. This route returns only sniffed image bytes and
        caps the response size.
        """
        raw = (query.get("url") or [""])[0].strip()
        if not raw:
            return self._json({"error": "url required"}, 400)
        try:
            data = self._load_artwork(raw)
        except Exception as exc:
            return self._json({"error": str(exc)}, 404)

        content_type = _sniff_image(data)
        if content_type is None:
            return self._json({"error": "not an image"}, 415)

        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        try:
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):
            pass

    @staticmethod
    def _load_artwork(raw: str) -> bytes:
        parsed = urllib.parse.urlparse(raw)
        if parsed.scheme == "file":
            path = Path(
                urllib.request.url2pathname(urllib.parse.unquote(parsed.path))
            )
            if not path.is_file():
                raise FileNotFoundError("artwork file not found")
            if path.stat().st_size > MAX_ARTWORK_BYTES:
                raise ValueError("artwork too large")
            return path.read_bytes()

        if parsed.scheme in ("http", "https"):
            request = urllib.request.Request(
                raw,
                headers={
                    "User-Agent": "PIXELWAVE/0.1 (local artwork proxy)",
                    "Accept": "image/*",
                },
            )
            with urllib.request.urlopen(request, timeout=6.0) as response:
                final = urllib.parse.urlparse(response.geturl())
                if final.scheme not in ("http", "https"):
                    raise ValueError("artwork redirect rejected")
                data = response.read(MAX_ARTWORK_BYTES + 1)
            if len(data) > MAX_ARTWORK_BYTES:
                raise ValueError("artwork too large")
            return data

        raise ValueError("unsupported artwork URL scheme")

    def _metadata(self, query: dict) -> None:
        title = (query.get("title") or [""])[0]
        artist = (query.get("artist") or [""])[0]
        if not title:
            return self._json({"error": "title required"}, 400)
        try:
            return self._json(lookup_track(title, artist) or {})
        except Exception as exc:
            return self._json({"error": str(exc)}, 502)

    def _lyrics(self, query: dict) -> None:
        title = (query.get("title") or [""])[0]
        artist = (query.get("artist") or [""])[0]
        duration_raw = (query.get("duration") or [""])[0]
        try:
            duration = float(duration_raw) if duration_raw else None
        except ValueError:
            duration = None
        if not title:
            return self._json({"synced": [], "plain": "", "error": "title required"}, 400)
        try:
            return self._json(fetch_lyrics(title, artist, duration))
        except Exception as exc:
            return self._json({"synced": [], "plain": "", "error": str(exc)}, 502)

    def _events(self) -> None:
        if HUB.error and HUB.latest is None:
            return self._json({"error": HUB.error}, 503)

        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Connection", "keep-alive")
        self.send_header("X-Accel-Buffering", "no")
        self.end_headers()

        q = HUB.subscribe()
        try:
            snapshot = HUB.snapshot(wait=0.5)
            if snapshot is not None:
                self._sse_write(snapshot)
            while True:
                try:
                    state = q.get(timeout=15)
                    self._sse_write(state)
                except queue.Empty:
                    self.wfile.write(b": ping\n\n")
                    self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, OSError):
            pass
        finally:
            HUB.unsubscribe(q)

    def _sse_write(self, payload: dict) -> None:
        data = json.dumps(payload, separators=(",", ":"), ensure_ascii=False)
        self.wfile.write(f"data: {data}\n\n".encode("utf-8"))
        self.wfile.flush()


def run_server(
    host: str = "127.0.0.1",
    port: int = 8765,
    open_browser: bool = True,
    capture_audio: bool = True,
    config: dict | None = None,
) -> None:
    global CONFIG
    if config:
        CONFIG = config
    HUB.configure_audio(CONFIG.get("audio", {}))
    HUB.enabled = capture_audio
    if capture_audio:
        HUB.start()

    server = ThreadingHTTPServer((host, port), PixelwaveHandler)
    server.daemon_threads = True
    url = f"http://{host}:{port}/"

    print("  PIXELWAVE")
    print(f"  serving   {url}")
    if capture_audio:
        time.sleep(0.25)
        status = HUB.status()
        if status["error"]:
            print(f"  audio     unavailable: {status['error']}")
            print("            the front-end will use the simulated demo source")
        else:
            print(f"  audio     monitoring {status['device'] or 'default monitor'}")
    else:
        print("  audio     capture disabled (--no-capture)")

    if open_browser:
        threading.Timer(0.5, lambda: webbrowser.open(url)).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n  shutting down")
    finally:
        HUB.stop()
        server.server_close()


if __name__ == "__main__":  # pragma: no cover
    run_server()
