# PIXELWAVE

**A pixel-art world shaped by the music you are already playing.**

Share the audio from a music tab in your browser. PIXELWAVE analyzes that
sound locally and turns it into a living 16-bit landscape with a reactive
circular wheel. The browser share does not include track title or artist.

> PIXELWAVE never plays, downloads, records or uploads music. It only observes
> playback that another app is already producing.

```
        ┌──────────────────────────────────────────────┐
        │  PIXELWAVE                     SYSTEM AUDIO  │
        │                                              │
        │        ▄▄▄▄▄  pixel signal wheel  ▄▄▄▄▄      │
        │      ▄█████████████████████████████████▄     │
        │     ███  ·  ·   ·   NOW PLAYING   ·  ·  ███  │
        │      ▀█████████████████████████████████▀     │
        │                                              │
        │  cottage · hills · weather · synced lyrics   │
        └──────────────────────────────────────────────┘
```

---

## Status

- [x] Title screen: full-screen pixel landscape, title, tagline, **VISIT** and **ABOUT**
- [x] Block-wipe transition between the title screen and the visualizer
- [x] 384×216 scene canvas with nearest-neighbour scaling and limited palettes
- [x] Five environment themes, switchable live with `1`–`5`
- [x] Audio-reactive wheel in every theme (bass ring, spectrum spokes, mid ring, core)
- [x] Seven wheel designs, sensitivity and smoothing controls, saved browser preferences
- [x] Browser audio level indicator, PNG snapshots and timed 15-second clips
- [x] Beat, snare and treble particle effects
- [x] Automatic PipeWire/PulseAudio analysis streamed over SSE (works in Firefox)
- [x] Optional in-browser system-audio capture for Chromium-based browsers
- [x] MPRIS / D-Bus track detection with a `playerctl` fallback
- [x] Non-blocking MusicBrainz release date / genre enrichment
- [x] Artwork proxy for `file://` and remote player artwork
- [x] Synced lyrics from LRCLIB, highlighted line by line; optional and non-blocking
- [x] Canvas recording to WebM (video only), explicit user action only
- [x] Retro keyboard-shortcuts overlay, About dialog, pause, fullscreen
- [x] Honest **NO MEDIA SESSION** state when no player is detected
- [x] `prefers-reduced-motion` support
- [x] Platform provider layer: Linux implemented, Windows/macOS scaffolded
- [ ] Native packaging (Flatpak / AppImage / installer)
- [ ] Audio fingerprinting fallback (intentionally out of scope for now)

---

## Using PIXELWAVE as a desktop app (Linux)

For regular use, install the app menu launcher and its local audio bridge once:

```bash
./install.sh
```

After that, open **PIXELWAVE** from your desktop app menu. The bridge starts
with your login, so the visualizer can read the active MPRIS track and system
audio without opening a terminal each time. To remove the launcher and bridge,
run `./install.sh --uninstall`.

PIXELWAVE needs this small local bridge because browsers do not let ordinary
websites inspect desktop media sessions or capture system output silently. A
website opened by itself can only analyze audio after the user chooses a tab or
screen and grants the browser's audio-sharing permission; it cannot reliably
read the desktop track title or start listening automatically.

## Developer quick start

Requirements: Linux (Fedora/KDE tested), Python 3.10+, NumPy, `parec`, a browser.

```bash
cd PIXELWAVE
./run.sh
```

The server starts at <http://127.0.0.1:8765/> and opens your browser. If your
desktop blocks automatic opening, visit the URL manually.

```bash
# Optional flags
./run.sh --no-browser
./run.sh --no-capture        # skip the server-side PipeWire monitor
./run.sh --port 9000
```

### Public website audio sharing

When PIXELWAVE is hosted on HTTPS, visitors can click **SHARE AUDIO**, choose
the browser tab playing music, and enable **Share tab audio** in the browser's
picker. The wheel responds to that tab's sound. The browser does not provide
the desktop track title or artist through this connection. Audio is analyzed
in the browser and is not uploaded.

Browser capture requires a user click and permission; a public page cannot
start it automatically. Browser support varies, and the page explains when
audio sharing is unavailable.

### Local system audio

By default the local backend captures the default PipeWire/PulseAudio monitor,
analyses it with NumPy, and streams the result to the UI over SSE. The
front-end switches to that source automatically and shows
**PIPEWIRE MONITOR** in the source chip. This path works in **any browser**,
including Firefox, because audio never has to pass through `getDisplayMedia`.

Press `C` to optionally capture audio inside the browser instead. Pick a **tab**
or **screen** and enable **Share audio**. Chromium-based browsers can capture
tab audio; Firefox cannot, so use the automatic backend stream there.

No audio is written to disk, routed to an output device, or uploaded. The
analyser lives in memory only.

### MPRIS track detection

The local server polls MPRIS over D-Bus and exposes the current track at
`/api/now-playing`. The UI moves from the no-session state to the live track as
soon as a player reports one: title, artist, album, duration, position and
artwork.

A separate `/api/metadata` lookup adds the MusicBrainz release date and genres
when they exist. It runs in the background after the track changes, so a slow
or rate-limited lookup never delays playback, artwork or the visualizer.

Test it without the UI:

```bash
python3 -m backend.main --track
python3 -m backend.main --probe --seconds 6
python3 -m backend.main --lyrics "Song Title" "Artist Name"
```

`--probe` prints a live bass/mid/treble meter from the default monitor.

---

## Controls

| Key | Action |
| --- | --- |
| `1`–`5` | Switch theme: Sunrise, Sunset, Moon, Evening, Rainy |
| `P` | Cycle wheel effect: Orbit, Pulse, Helix, Halo, Cascade, Wave, Gear |
| `Ctrl` + `/` | Open or close the keyboard-shortcuts sheet |
| `Esc` | Close any open panel |
| `Space` | Pause / resume the scene and signal |
| `F` | Fullscreen |
| `R` | Start / stop WebM recording of the canvas |
| `C` | Optional browser audio capture |
| `B` | Return to the title screen |
| `?` | Open the shortcuts sheet |

Shortcuts never fire while you are typing in a field. Theme changes dissolve
between palettes and never restart audio monitoring or reset the track.

Click **SET** to adjust bass and treble response, enable smoother motion, save
a PNG still, or record a timed 15-second WebM clip. Theme, wheel design and
visualizer settings are remembered in this browser.

### Reduced motion

When the operating system asks for reduced motion, the title-to-visualizer wipe
is instant, ambient scenery (clouds, rain, fireflies, shimmer) freezes, theme
changes swap immediately instead of dissolving, and decorative particles stop.
The audio wheel still answers the music, because that is the purpose of the
visualizer.

---

## Configuration

`config/default.json` is optional; any missing key falls back to a built-in
default, so a fresh checkout starts even without the file.

| Key | Used for |
| --- | --- |
| `server.host`, `server.port` | CLI defaults; `--host` / `--port` still override |
| `audio.rate`, `audio.channels`, `audio.chunk` | monitor capture and FFT frame size |
| `visuals.default_theme` | theme shown on first load (`?theme=moon` overrides) |
| `metadata.cache_ttl_hours` | how long lyrics lookups are cached |

The front-end reads the same file through `/api/config`, so changing the default
theme does not require editing JavaScript.

### Development checks

```bash
./scripts/check.sh
```

This runs `node --check` and `py_compile` over the source, then both test
suites: `node --test tests/` for theme data and pixel maths, and
`python3 -m unittest discover -s tests` for LRC parsing, FFT bands, the
analyzer, artwork sniffing and config merging. None of the tests need a
network connection, a player or an audio device.

---

## Themes

| Key | Theme | Scene |
| --- | --- | --- |
| `1` | **Sunrise** | cool morning blue, peach horizon, bright low sun, birds, flowers |
| `2` | **Sunset** | the postcard scene: big low sun, warm clouds, dark ridge, lit cottage |
| `3` | **Moon** | deep navy, pixel moon, dense stars, fireflies, quiet house |
| `4` | **Evening** | muted twilight, distant town lights, early stars, long shadows |
| `5` | **Rainy** | overcast grey-blue, heavy clouds, rain, puddle ripples, warm window |

Every theme defines its own sky, celestial body, mountains, hills, ground,
house, wheel palette, dais, weather and small animations. That means the wheel
stays visible and the scenery changes completely when you press a number key.

The renderer is deliberately restricted:

- a 384×216 canvas, scaled up with nearest-neighbour sampling
- quantised colour ramps per theme
- ordered dither (`bayer`) instead of blurred gradients
- integer-aligned pixels, 2 px strokes, square UI edges
- no glass panels, purple gradients, equaliser bars or bloom

---

## Project layout

```
PIXELWAVE/
├── frontend/
│   ├── index.html            title screen, visualizer, About and shortcuts
│   ├── styles/main.css       pixel UI styling and responsive layout
│   ├── assets/fonts/         Press Start 2P, Silkscreen, VT323
│   └── src/
│       ├── main.js           orchestration: views, keys, MPRIS, lyrics, UI
│       ├── world.js          384×216 landscape renderer + theme transition
│       ├── wheel.js          audio-reactive circular wheel
│       ├── themes/           five theme definitions and palettes
│       ├── audio.js          simulated / browser / SSE audio sources
│       ├── particles.js      beat, snare and sparkle particles
│       ├── cover.js          procedural fallback album artwork
│       ├── recorder.js       canvas → WebM recorder
│       ├── transition.js     diagonal block wipe between views
│       └── pixel.js          shared pixel, colour and dither helpers
├── backend/
│   ├── main.py               CLI (--serve / --probe / --track / --lyrics)
│   ├── server.py             HTTP + SSE + artwork proxy + lyrics API
│   ├── detection/mpris.py    D-Bus MPRIS reader, playerctl fallback
│   ├── audio/
│   │   ├── capture.py        parec monitor capture
│   │   ├── analyzer.py       bands, spectrum, beat/snare detection
│   │   └── fft.py            NumPy FFT helpers
│   ├── metadata/             MusicBrainz + Cover Art Archive helpers
│   ├── lyrics/               LRCLIB provider (LRC parser)
│   └── services/             local cache + ffmpeg export helper
├── platforms/
│   ├── __init__.py           provider selection for the host platform
│   ├── base.py               MediaProvider / AudioProvider contracts
│   ├── linux.py              MPRIS + PipeWire (implemented)
│   ├── windows.py            GSMTC + WASAPI (scaffolded, honest unavailable)
│   └── macos.py              Now Playing + ScreenCaptureKit (scaffolded)
├── desktop/shell.py          optional PySide6/QtWebEngine window
├── config/default.json       host/port, audio frame size, default theme, cache TTL
├── tests/                    backend unit tests + front-end data/maths tests
├── scripts/check.sh          syntax checks and both test suites
├── requirements.txt
└── run.sh
```

The front-end never imports the backend. They talk over plain HTTP on
localhost, which keeps the visual engine portable and leaves room for a native
shell later.

---

## Audio pipeline

Front-end capture (optional, Chromium browsers):

```
system output ── WebAudio getDisplayMedia ── AnalyserNode ── bands + 64-bin spectrum
                                                             │
                                               rAF render loop (world, wheel, particles)
```

Backend capture (automatic when served locally):

```
PipeWire sink ── parec (float32) ── NumPy FFT ── bass/mid/treble + spectrum
                                                └─ SSE stream at ~43 Hz
                                                   └─ front-end selects it automatically
```

Both sources produce the same state shape:

```json
{
  "bass": 0.82,
  "mid": 0.41,
  "treble": 0.63,
  "volume": 0.77,
  "energy": 0.68,
  "beat": 0.0,
  "snare": 0.0,
  "spectrum": [64 values 0..1]
}
```

Bass expands the wheel's outer ring, beats flare it and throw a particle ring,
snares burst debris, mids drive the inner ring, treble sparkles, and overall
energy controls intensity. The audio pipeline is independent of metadata: the
world reacts even when nothing is known about the track.

### Platform providers

Detection and audio capture are selected once by `platforms/__init__.py`:

- **Linux** — MPRIS over D-Bus, `playerctl` fallback, `parec` monitor capture.
- **Windows** — GSMTC and WASAPI loopback are scaffolded. They report an
  explicit unavailable status instead of pretending to work.
- **macOS** — Now Playing and ScreenCaptureKit are scaffolded in the same way.

Adding a real platform bridge only requires filling in its module; the server,
providers and front-end see the same contract.

---

## API

| Route | Purpose |
| --- | --- |
| `GET /` | Front-end |
| `GET /api/now-playing` | Current media session (1 s cache) |
| `GET /api/players` | Every visible media player |
| `GET /api/artwork?url=` | Bounded, image-sniffed proxy for local/remote artwork |
| `GET /api/lyrics?title=&artist=&duration=` | Synced lyrics via LRCLIB |
| `GET /api/metadata?title=&artist=` | MusicBrainz release date / genres (optional) |
| `GET /api/events` | SSE stream of analysed audio state |
| `GET /api/config` | `config/default.json` as merged with built-in defaults |
| `GET /api/health` | Server, platform, capture and media status |

---

## Recording

Press `R` (or the **REC** button) to record the 384×216 scene to a WebM file at
3× scale. Recording is video only: the analyser never connects to an output
device, so there is no audio track to capture. A blinking **REC** chip and a
**STOP** button show the active state, and the file downloads when recording
stops. Nothing is saved without that explicit action.
The **SET** panel also provides a one-click PNG snapshot and a timed 15-second
clip option.

---

## Privacy and licensing notes

- System audio is processed locally in memory. Nothing is uploaded or stored.
- The server binds to `127.0.0.1` by default.
- MPRIS metadata stays on the session bus.
- The artwork proxy accepts only `file:`, `http:` and `https:` sources, caps
  responses at 8 MB and returns only bytes that sniff as an image.
- Synced lyrics are fetched on demand from LRCLIB, a community lyrics database.
  Lyrics are copyrighted by their authors; only display them where you have the
  right to do so. If no lyrics are available, the visualizer keeps running.

---

## Troubleshooting

**"No monitor source found"**
PipeWire/PulseAudio may not be running, or no output sink is active. Check with
`pactl info` and `pactl list short sources` (monitor sources end in `.monitor`).
Force a device with `python3 -m backend.main --probe --device NAME`.

**`parec` missing**
Install `pulseaudio-utils` or `pipewire-pulse`.

**MPRIS returns nothing**
Not every player exposes a media session. Spotify, VLC, mpv, Firefox and
Strawberry generally do. Check `playerctl -l` and `playerctl status`. If no
player is running, PIXELWAVE shows **NO MEDIA SESSION** and keeps reacting to
system audio.

**No audio when capturing in the browser**
Enable "Share audio" in the picker, and prefer a Chromium-based browser. Some
Wayland/driver combinations only expose audio for entire screens, not tabs.
Use the automatic backend stream if your browser cannot share audio.

**Visuals stutter**
The scene is fixed at 384×216; cost scales with the display size, not the
render resolution. Reduce the window size or close other GPU-heavy tabs.

---

## Roadmap

1. **Pixel visualizer** — title screen, five themes, wheel, particles ✅
2. **System audio capture + FFT** — backend and browser paths ✅
3. **Automatic media detection** — MPRIS on Linux, provider contracts ✅
4. **Metadata, artwork, lyrics** — artwork proxy, LRCLIB synced lyrics ✅
5. **Recording and transitions** — WebM recording, pixel wipe ✅
6. **Native bridges and packaging** — Windows/macOS providers, Flatpak/AppImage ○

The audio pipeline, media bridge, lyrics lookup and visualizer are live
end-to-end. The next meaningful step is completing the native Windows/macOS
providers and packaging a desktop build.
# PIXELWAVE
