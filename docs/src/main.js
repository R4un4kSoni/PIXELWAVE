// PIXELWAVE — front-end orchestration.
// The title screen, the visualizer, theme switching, overlays, recording and
// the bridge to the local MPRIS / PipeWire backend all live here.

import { AudioEngine } from './audio.js';
import { Wheel } from './wheel.js';
import { World, APP_WHEEL } from './world.js';
import { ParticleSystem } from './particles.js';
import { PixelWipe } from './transition.js';
import { CanvasRecorder } from './recorder.js';
import { drawCover } from './cover.js';
import { hashString } from './pixel.js';
import {
  THEMES,
  DEFAULT_THEME,
  themeById,
  themeByKey,
} from './themes/index.js';

const $ = (id) => document.getElementById(id);

const params = new URLSearchParams(window.location.search);
const PREFS_KEY = 'pixelwave.preferences.v1';
let savedPreferences = {};
try {
  savedPreferences = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') || {};
} catch {
  savedPreferences = {};
}
const hash = window.location.hash.replace('#', '').toLowerCase();
const initialView = hash === 'play' || hash === 'app' || hash === 'visualizer'
  ? 'app'
  : 'landing';

const engine = new AudioEngine();
const wheel = new Wheel();
engine.sensitivity.bass = Math.min(2, Math.max(0.5, Number(savedPreferences.bassSensitivity) || 1));
engine.sensitivity.treble = Math.min(2, Math.max(0.5, Number(savedPreferences.trebleSensitivity) || 1));
engine.smoothMotion = Boolean(savedPreferences.smoothMotion);
if (Number.isInteger(savedPreferences.wheelEffect)) {
  wheel.effectIndex = Math.min(Wheel.EFFECTS.length - 1, Math.max(0, savedPreferences.wheelEffect));
}
const world = new World();
const particles = new ParticleSystem(240);
const wipe = new PixelWipe($('pixel-wipe'));

const scene = $('scene');
const ctx = scene.getContext('2d', { alpha: false });
ctx.imageSmoothingEnabled = false;

const ui = {
  landing: $('landing-view'),
  app: $('app-view'),
  themeRail: $('theme-rail'),
  sessionStatus: $('session-status'),
  sessionDot: $('session-dot'),
  sessionText: $('session-text'),
  art: $('np-art'),
  artImg: $('np-art-img'),
  npSource: $('np-source'),
  npTitle: $('np-title'),
  npArtist: $('np-artist'),
  npAlbum: $('np-album'),
  npMeta: $('np-meta'),
  npProgress: $('np-progress'),
  npTime: $('np-time'),
  npDuration: $('np-duration'),
  lyricStrip: $('lyric-strip'),
  lyricCurrent: $('lyric-current'),
  lyricNext: $('lyric-next'),
  pauseBtn: $('pause-btn'),
  browserAudioBtn: $('browser-audio-btn'),
  recordBtn: $('record-btn'),
  recChip: $('rec-chip'),
  pausedChip: $('paused-chip'),
  fullscreenBtn: $('fullscreen-btn'),
  keysBtn: $('keys-btn'),
  settingsBtn: $('settings-btn'),
  bassSensitivity: $('bass-sensitivity'),
  bassValue: $('bass-value'),
  trebleSensitivity: $('treble-sensitivity'),
  trebleValue: $('treble-value'),
  smoothMotion: $('smooth-motion'),
  saveImageBtn: $('save-image-btn'),
  clipBtn: $('clip-btn'),
  toast: $('toast'),
  visitBtn: $('visit-btn'),
  aboutBtn: $('about-btn'),
  aboutVisit: $('about-visit'),
  homeBtn: $('home-btn'),
};

const state = {
  view: initialView,
  theme: themeById(params.get('theme') || savedPreferences.theme || DEFAULT_THEME),
  paused: false,
  audio: engine.state,
  live: null,
  liveLyrics: [],
  meta: null,
  backendOnline: null,
  trackKey: '',
  lyricIndex: -1,
  artKey: '',
  artRequest: null,
  positionBase: 0,
  positionAt: 0,
  uiClock: 0,
  beatArmed: true,
  snareArmed: true,
  toastTimer: 0,
  activeOverlay: null,
  lastFocus: null,
  stream: null,
  pollTimer: null,
  clipTimer: null,
  clipRecording: false,
  reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
};

const lyricCache = new Map();
const metaCache = new Map();
world.reducedMotion = state.reducedMotion;

function savePreferences() {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({
      theme: state.theme.id,
      wheelEffect: wheel.effectIndex,
      bassSensitivity: engine.sensitivity.bass,
      trebleSensitivity: engine.sensitivity.treble,
      smoothMotion: engine.smoothMotion,
    }));
  } catch {
    /* Preferences are optional when storage is unavailable. */
  }
}

ui.bassSensitivity.value = String(engine.sensitivity.bass);
ui.bassValue.value = `${engine.sensitivity.bass.toFixed(1)}×`;
ui.trebleSensitivity.value = String(engine.sensitivity.treble);
ui.trebleValue.value = `${engine.sensitivity.treble.toFixed(1)}×`;
ui.smoothMotion.checked = engine.smoothMotion;

const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
motionQuery.addEventListener('change', (event) => {
  state.reducedMotion = event.matches;
  world.reducedMotion = event.matches;
  if (event.matches) particles.clear();
});

const recorder = new CanvasRecorder(
  (active) => {
    ui.recChip.hidden = !active;
    ui.recordBtn.textContent = active ? 'STOP' : 'REC';
    ui.recordBtn.classList.toggle('is-recording', active);
    ui.recordBtn.setAttribute('aria-pressed', String(active));
    ui.clipBtn.textContent = state.clipRecording && active ? 'STOP CLIP' : '15 SEC CLIP';
  },
  (blob) => {
    showToast(
      blob ? 'Recording saved as WebM.' : 'Recording ended with no frames.',
      !blob
    );
  }
);

// ------------------------------------------------------------------ helpers

function setText(element, value) {
  if (element && element.textContent !== value) element.textContent = value;
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '--:--';
  const minutes = Math.floor(seconds / 60);
  const rest = Math.floor(seconds % 60);
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

function playerLabel(player) {
  if (!player) return 'MEDIA';
  const name = player.replace(/^org\.mpris\.MediaPlayer2\./, '').split('.')[0];
  if (name.toLowerCase() === 'vlc') return 'VLC';
  if (name.toLowerCase() === 'firefox') return 'FIREFOX';
  return name.replace(/[_-]+/g, ' ').slice(0, 16).toUpperCase();
}

function audioSourceLabel() {
  if (engine.mode === 'system') return 'BROWSER AUDIO';
  if (engine.mode === 'stream') return 'PIPEWIRE MONITOR';
  return 'SIMULATED SIGNAL';
}

function liveStatus() {
  if (!state.live) return 'NO MEDIA SESSION';
  if (state.live.playing) return 'PLAYING';
  return (state.live.status || 'PAUSED').toUpperCase();
}

function currentPosition() {
  if (!state.live) return 0;
  if (!state.live.playing || state.paused) return state.positionBase;
  return state.positionBase + (performance.now() - state.positionAt) / 1000;
}

function showToast(message, isError = false, duration = 3600) {
  setText(ui.toast, message);
  ui.toast.classList.toggle('is-error', isError);
  ui.toast.hidden = false;
  clearTimeout(state.toastTimer);
  state.toastTimer = window.setTimeout(() => {
    ui.toast.hidden = true;
  }, duration);
}

function setBackendOnline(online) {
  if (state.backendOnline === online) return;
  state.backendOnline = online;
  if (state.view === 'app') updateUI();
}

async function checkBackend() {
  if (window.location.protocol === 'file:') {
    setBackendOnline(false);
    return;
  }
  try {
    const response = await fetch('/api/health', { cache: 'no-store' });
    setBackendOnline(response.ok);
  } catch {
    setBackendOnline(false);
  }
}

// ------------------------------------------------------------- theme setup

function applyThemeVars(theme) {
  const root = document.documentElement;
  root.style.setProperty('--ui-accent', theme.ui.accent);
  root.style.setProperty('--ui-accent-2', theme.ui.accent2);
  root.style.setProperty('--ui-ink', theme.ui.ink);
  root.style.setProperty('--ui-panel', theme.ui.panel);
  root.style.setProperty('--ui-line', theme.ui.line);
  document.body.dataset.theme = theme.id;
}

function buildThemeRail() {
  ui.themeRail.innerHTML = '';
  for (const theme of THEMES) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'theme-option';
    button.dataset.theme = theme.id;
    button.title = `${theme.name} — ${theme.blurb} (${theme.key})`;
    button.setAttribute('aria-pressed', 'false');

    const number = document.createElement('span');
    number.className = 'num';
    number.textContent = theme.key;

    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = theme.name;

    button.append(number, name);
    button.addEventListener('click', () => setTheme(theme));
    ui.themeRail.appendChild(button);
  }
  updateThemeRail();
}

function updateThemeRail() {
  for (const button of ui.themeRail.querySelectorAll('.theme-option')) {
    const active = button.dataset.theme === state.theme.id;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  }
}

function setTheme(theme) {
  if (!theme || state.theme.id === theme.id) return;
  state.theme = theme;
  world.setTheme(theme, world.reducedMotion);
  applyThemeVars(theme);
  updateThemeRail();
  drawArtwork();
  savePreferences();
}

// ----------------------------------------------------------------- artwork

function drawArtwork() {
  const seed = hashString(
    `${state.live ? state.live.title : 'no-session'}|${
      state.live ? state.live.artist : ''
    }|${state.theme.id}`
  );
  drawCover(ui.art, seed, state.theme);
}

function updateArtwork() {
  const url = (state.live && state.live.art_url) || '';
  const key = url || 'none';
  drawArtwork();
  if (state.artKey === key) return;
  state.artKey = key;

  if (!url || window.location.protocol === 'file:') {
    state.artRequest = null;
    ui.artImg.hidden = true;
    ui.artImg.removeAttribute('src');
    return;
  }

  const source = `/api/artwork?url=${encodeURIComponent(url)}`;
  state.artRequest = source;
  ui.artImg.hidden = true;
  ui.artImg.onload = () => {
    if (state.artRequest === source) ui.artImg.hidden = false;
  };
  ui.artImg.onerror = () => {
    if (state.artRequest === source) {
      ui.artImg.hidden = true;
      ui.artImg.removeAttribute('src');
    }
  };
  ui.artImg.src = source;
}

// -------------------------------------------------------------- media state

async function pollNowPlaying() {
  clearTimeout(state.pollTimer);
  if (state.view !== 'app' || window.location.protocol === 'file:') return;
  try {
    const response = await fetch('/api/now-playing', { cache: 'no-store' });
    if (!response.ok) throw new Error('unavailable');
    const data = await response.json();
    setBackendOnline(true);
    applyLive(data && data.title ? data : null);
  } catch {
    setBackendOnline(false);
    applyLive(null);
  } finally {
    if (state.view === 'app') {
      state.pollTimer = window.setTimeout(pollNowPlaying, 2500);
    }
  }
}

function applyLive(data) {
  const next = data && data.title ? data : null;
  const key = next
    ? `${next.title}|${next.artist || ''}|${next.album || ''}`
    : '';
  const changed = key !== state.trackKey;

  state.live = next;
  if (next) {
    state.positionBase = Number.isFinite(next.position) ? next.position : 0;
    state.positionAt = performance.now();
  } else {
    state.positionBase = 0;
  }

  if (changed) {
    state.trackKey = key;
    state.liveLyrics = [];
    state.lyricIndex = -1;
    state.meta = null;
    ui.lyricStrip.hidden = true;
    updateArtwork();
    if (next) {
      fetchLyrics(next);
      fetchMetadata(next);
    }
  }

  updateUI();
}

async function fetchLyrics(track) {
  if (!track || !track.title || window.location.protocol === 'file:') return;
  const key = `${track.artist || ''}|${track.title}`;
  if (lyricCache.has(key)) {
    state.liveLyrics = lyricCache.get(key);
    state.lyricIndex = -1;
    return;
  }

  const query = new URLSearchParams({
    title: track.title,
    artist: track.artist || '',
  });
  if (track.duration) query.set('duration', String(Math.round(track.duration)));

  try {
    const response = await fetch(`/api/lyrics?${query.toString()}`, {
      cache: 'no-store',
    });
    if (!response.ok) return;
    const data = await response.json();
    const lines = Array.isArray(data.synced) ? data.synced : [];
    lyricCache.set(key, lines);
    if (
      state.live &&
      `${state.live.artist || ''}|${state.live.title}` === key
    ) {
      state.liveLyrics = lines;
      state.lyricIndex = -1;
    }
  } catch {
    /* lyrics are optional; playback continues */
  }
}

async function fetchMetadata(track) {
  if (!track || !track.title || window.location.protocol === 'file:') return;
  const key = `${track.artist || ''}|${track.title}`;
  if (metaCache.has(key)) {
    state.meta = metaCache.get(key);
    updateUI();
    return;
  }

  const query = new URLSearchParams({
    title: track.title,
    artist: track.artist || '',
  });
  try {
    const response = await fetch(`/api/metadata?${query.toString()}`, {
      cache: 'no-store',
    });
    if (!response.ok) return;
    const data = await response.json();
    const useful =
      data && (data.release_date || data.year || (data.genres || []).length)
        ? data
        : null;
    metaCache.set(key, useful);
    if (
      state.live &&
      `${state.live.artist || ''}|${state.live.title}` === key
    ) {
      state.meta = useful;
      updateUI();
    }
  } catch {
    /* MusicBrainz is optional; the player's own metadata still shows */
  }
}

// --------------------------------------------------------- backend streams

function connectAudioStream() {
  if (state.stream || window.location.protocol === 'file:') return;
  if (typeof EventSource === 'undefined') return;
  try {
    const source = new EventSource('/api/events');
    source.onmessage = (event) => {
      try {
        engine.useStreamState(JSON.parse(event.data));
      } catch {
        /* ignore a malformed frame */
      }
    };
    source.onerror = () => {
      if (engine.mode === 'stream') engine.stopStream();
    };
    state.stream = source;
  } catch {
    /* the simulated source is always available */
  }
}

// ------------------------------------------------------------------- views

async function enterApp() {
  if (state.view === 'app' || wipe.running) return;
  closeOverlay();
  await wipe.play(() => {
    state.view = 'app';
    document.body.dataset.view = 'app';
    ui.landing.hidden = true;
    ui.app.hidden = false;
    world.setMode('app');
    particles.clear();
    try {
      history.replaceState(null, '', '#play');
    } catch {
      /* file:// can reject history changes */
    }
    connectAudioStream();
    checkBackend();
    pollNowPlaying();
  });
}

async function enterLanding() {
  if (state.view === 'landing' || wipe.running) return;
  closeOverlay();
  await wipe.play(() => {
    state.view = 'landing';
    document.body.dataset.view = 'landing';
    ui.app.hidden = true;
    ui.landing.hidden = false;
    world.setMode('landing');
    particles.clear();
    clearTimeout(state.pollTimer);
    // Keep the PipeWire event stream open across views: reconnecting an
    // EventSource on every visit makes Firefox log a spurious network error and
    // needlessly restarts audio analysis. Browser audio capture is still
    // released here because it is an explicit, visible permission.
    engine.disableSystemAudio();
    state.live = null;
    state.liveLyrics = [];
    state.meta = null;
    state.trackKey = '';
    state.lyricIndex = -1;
    try {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    } catch {
      /* ignore */
    }
  });
}

// ---------------------------------------------------------------- overlays

function openOverlay(id) {
  const overlay = $(id);
  if (!overlay) return;
  if (state.activeOverlay && state.activeOverlay !== id) closeOverlay();
  state.lastFocus = document.activeElement;
  state.activeOverlay = id;
  overlay.hidden = false;
  document.body.classList.add('has-overlay');
  const focusTarget = overlay.querySelector('.close-btn');
  if (focusTarget) {
    window.setTimeout(() => focusTarget.focus(), 0);
  }
}

function closeOverlay() {
  if (!state.activeOverlay) return;
  const overlay = $(state.activeOverlay);
  if (overlay) overlay.hidden = true;
  state.activeOverlay = null;
  document.body.classList.remove('has-overlay');
  if (
    state.lastFocus &&
    state.lastFocus instanceof HTMLElement &&
    document.contains(state.lastFocus)
  ) {
    state.lastFocus.focus({ preventScroll: true });
  }
  state.lastFocus = null;
}

function toggleOverlay(id) {
  if (state.activeOverlay === id) closeOverlay();
  else openOverlay(id);
}

// ----------------------------------------------------------------- actions

function togglePause() {
  state.paused = !state.paused;
  ui.pauseBtn.textContent = state.paused ? 'RESUME' : 'PAUSE';
  ui.pauseBtn.setAttribute('aria-pressed', String(state.paused));
  ui.pausedChip.hidden = !state.paused;
}

function toggleFullscreen() {
  const root = document.documentElement;
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
    return;
  }
  const request =
    root.requestFullscreen ||
    root.webkitRequestFullscreen ||
    root.mozRequestFullScreen;
  if (!request) {
    showToast('Fullscreen is unavailable in this browser.', true);
    return;
  }
  request
    .call(root)
    .catch(() => showToast('Fullscreen is unavailable here.', true));
}

async function toggleRecording() {
  if (recorder.active) {
    state.clipRecording = false;
    clearTimeout(state.clipTimer);
    state.clipTimer = null;
    await recorder.stop();
    return;
  }
  state.clipRecording = false;
  try {
    recorder.start(scene, `pixelwave-${state.theme.id}`);
    showToast('Recording the canvas as WebM (video only). Press R to stop.');
  } catch (error) {
    showToast(error && error.message ? error.message : 'Recording failed.', true);
  }
}

function saveSceneImage() {
  try {
    const link = document.createElement('a');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    link.download = `pixelwave-${state.theme.id}-${stamp}.png`;
    link.href = scene.toDataURL('image/png');
    document.body.appendChild(link);
    link.click();
    link.remove();
    showToast('Scene image saved as PNG.');
  } catch {
    showToast('Could not save the scene image in this browser.', true);
  }
}

function toggleShortClip() {
  if (recorder.active) {
    state.clipRecording = false;
    clearTimeout(state.clipTimer);
    state.clipTimer = null;
    recorder.stop();
    return;
  }
  try {
    state.clipRecording = true;
    recorder.start(scene, `pixelwave-${state.theme.id}`);
    showToast('Recording a 15-second canvas clip.');
    state.clipTimer = window.setTimeout(() => {
      state.clipRecording = false;
      state.clipTimer = null;
      if (recorder.active) recorder.stop();
    }, 15000);
  } catch (error) {
    state.clipRecording = false;
    showToast(error && error.message ? error.message : 'Clip recording failed.', true);
  }
}

async function toggleBrowserAudio() {
  if (engine.mode === 'system') {
    engine.disableSystemAudio();
    updateUI();
    showToast('Browser audio capture stopped.');
    return;
  }
  if (engine.mode === 'stream' && state.backendOnline !== false) {
    showToast('System audio is already connected.');
    return;
  }
  try {
    await engine.captureSystemAudio();
    engine.onSourceEnded = () => {
      showToast('Audio sharing ended. Back to the fallback source.');
      updateUI();
    };
    updateUI();
    showToast('Tab audio is live. Play music in the tab you shared.');
  } catch (error) {
    showToast(
      error && error.message
        ? error.message
        : 'Could not capture audio. Try a Chromium-based browser.',
      true
    );
  }
}

// --------------------------------------------------------------------- UI

function formatMeta(meta) {
  if (!meta) return '';
  const parts = [];
  const date = meta.release_date || meta.year;
  if (date) parts.push(String(date).slice(0, 10));
  if (Array.isArray(meta.genres) && meta.genres.length > 0) {
    parts.push(meta.genres.slice(0, 2).join(' / ').toUpperCase());
  }
  return parts.join(' · ');
}

function updateUI() {
  const live = state.live;
  const theme = state.theme;
  const browserAudio = engine.mode === 'system';
  const offline = state.backendOnline === false && !live && !browserAudio;
  if (ui.browserAudioBtn) {
    const active = browserAudio;
    ui.browserAudioBtn.textContent = active ? 'STOP AUDIO' : 'SHARE AUDIO';
    ui.browserAudioBtn.setAttribute('aria-pressed', String(active));
  }
  if (offline) {
    setText(ui.sessionText, 'SHARE TAB AUDIO TO START');
    ui.sessionStatus.classList.remove('is-live');
    setText(ui.npSource, 'BROWSER AUDIO');
    setText(ui.npTitle, 'Share a music tab');
    setText(ui.npArtist, 'Click SHARE AUDIO and enable tab audio');
    setText(ui.npAlbum, 'PIXELWAVE only analyzes audio you choose to share.');
    ui.npAlbum.hidden = false;
    setText(ui.npMeta, '');
    ui.npMeta.hidden = true;
    ui.npProgress.style.width = '0%';
    setText(ui.npTime, '--:--');
    setText(ui.npDuration, '--:--');
    ui.lyricStrip.hidden = true;
    document.body.dataset.theme = theme.id;
    return;
  }
  const source = audioSourceLabel();
  const player = live ? playerLabel(live.player) : '';
  const status = liveStatus();

  setText(
    ui.sessionText,
    live ? `${status} · ${player}` : browserAudio
      ? engine.signalLevel > 0.035 ? 'AUDIO RECEIVED' : 'WAITING FOR TAB AUDIO'
      : `${source} · NO TRACK`
  );
  ui.sessionStatus.classList.toggle('is-live', Boolean((live && live.playing) || browserAudio));

  setText(ui.npSource, live ? `MPRIS · ${player}` : source);
  setText(ui.npTitle, live ? live.title : browserAudio ? 'Tab audio is live' : 'No media session');
  setText(
    ui.npArtist,
    live
      ? live.artist || 'Unknown artist'
      : browserAudio
        ? 'Tab audio shared — play music in that tab'
        : engine.mode === 'stream'
        ? 'Monitoring output — start a player'
        : 'Demo signal — start a player'
  );
  setText(ui.npAlbum, live ? live.album || '' : '');
  ui.npAlbum.hidden = !(live && live.album);
  const metaLine = live ? formatMeta(state.meta) : '';
  setText(ui.npMeta, metaLine);
  ui.npMeta.hidden = !metaLine;

  if (live) {
    const position = currentPosition();
    const duration = Number(live.duration) || 0;
    const ratio = duration > 0 ? Math.min(1, Math.max(0, position / duration)) : 0;
    ui.npProgress.style.width = `${(ratio * 100).toFixed(1)}%`;
    setText(ui.npTime, formatTime(position));
    setText(ui.npDuration, formatTime(duration));
  } else {
    ui.npProgress.style.width = '0%';
    setText(ui.npTime, '--:--');
    setText(ui.npDuration, '--:--');
  }

  updateLyrics();
  document.body.dataset.theme = theme.id;
}

function updateLyrics() {
  if (!state.live || state.liveLyrics.length === 0) {
    ui.lyricStrip.hidden = true;
    state.lyricIndex = -1;
    return;
  }

  const position = currentPosition();
  let index = -1;
  for (let i = 0; i < state.liveLyrics.length; i += 1) {
    if (position >= state.liveLyrics[i].t) index = i;
    else break;
  }

  if (index < 0) {
    ui.lyricStrip.hidden = true;
    state.lyricIndex = -1;
    return;
  }

  ui.lyricStrip.hidden = false;
  if (index !== state.lyricIndex) {
    state.lyricIndex = index;
    const line = state.liveLyrics[index];
    const next = state.liveLyrics[index + 1];
    setText(ui.lyricCurrent, line.text || '♪');
    setText(ui.lyricNext, next ? next.text : '');
    ui.lyricCurrent.classList.remove('is-new');
    void ui.lyricCurrent.offsetWidth;
    ui.lyricCurrent.classList.add('is-new');
  }
}

// ------------------------------------------------------------ particles

function emitParticles(audio) {
  if (!wheelIsActive() || wheel.drive < 0.15) return;
  const palette = state.theme.wheel;
  if (audio.beat > 0.72) {
    if (state.beatArmed) {
      particles.beat(APP_WHEEL.cx, APP_WHEEL.cy, palette, APP_WHEEL.r * 0.86);
      state.beatArmed = false;
    }
  } else if (audio.beat < 0.28) {
    state.beatArmed = true;
  }

  if (audio.snare > 0.68) {
    if (state.snareArmed) {
      particles.snare(APP_WHEEL.cx, APP_WHEEL.cy, palette, APP_WHEEL.r * 0.62);
      state.snareArmed = false;
    }
  } else if (audio.snare < 0.24) {
    state.snareArmed = true;
  }
}

// ------------------------------------------------------------------ events

function onKeyDown(event) {
  const target = event.target;
  const typing =
    target instanceof HTMLElement &&
    (target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.tagName === 'SELECT' ||
      target.isContentEditable);
  if (typing) return;
  if (event.repeat) return;

  if ((event.ctrlKey || event.metaKey) && (event.key === '/' || event.code === 'Slash')) {
    event.preventDefault();
    toggleOverlay('keys-overlay');
    return;
  }

  if (event.key === 'Escape') {
    if (state.activeOverlay) {
      event.preventDefault();
      closeOverlay();
    }
    return;
  }

  if (event.metaKey || event.ctrlKey || event.altKey) return;
  if (state.activeOverlay) return;

  const key = event.key.toLowerCase();

  if (key >= '1' && key <= '5') {
    const theme = themeByKey(key);
    if (theme) {
      event.preventDefault();
      setTheme(theme);
    }
    return;
  }

  if (key === ' ') {
    if (state.view === 'app') {
      event.preventDefault();
      togglePause();
    }
    return;
  }

  if (key === '?') {
    event.preventDefault();
    openOverlay('keys-overlay');
    return;
  }

  if (state.view !== 'app') return;

  switch (key) {
    case 'f':
      event.preventDefault();
      toggleFullscreen();
      break;
    case 'r':
      event.preventDefault();
      toggleRecording();
      break;
    case 'p':
      event.preventDefault();
      showToast(`Wheel effect: ${wheel.cycleEffect()}`, false, 2400);
      savePreferences();
      break;
    case 'c':
      event.preventDefault();
      toggleBrowserAudio();
      break;
    case 'b':
      event.preventDefault();
      enterLanding();
      break;
    default:
      break;
  }
}

function bindEvents() {
  ui.visitBtn.addEventListener('click', enterApp);
  ui.aboutBtn.addEventListener('click', () => openOverlay('about-overlay'));
  ui.aboutVisit.addEventListener('click', enterApp);
  ui.homeBtn.addEventListener('click', enterLanding);
  ui.pauseBtn.addEventListener('click', togglePause);
  ui.browserAudioBtn.addEventListener('click', toggleBrowserAudio);
  ui.recordBtn.addEventListener('click', toggleRecording);
  ui.fullscreenBtn.addEventListener('click', toggleFullscreen);
  ui.keysBtn.addEventListener('click', () => toggleOverlay('keys-overlay'));
  ui.settingsBtn.addEventListener('click', () => openOverlay('settings-overlay'));
  ui.saveImageBtn.addEventListener('click', saveSceneImage);
  ui.clipBtn.addEventListener('click', toggleShortClip);
  ui.bassSensitivity.addEventListener('input', () => {
    engine.sensitivity.bass = Number(ui.bassSensitivity.value);
    ui.bassValue.value = `${engine.sensitivity.bass.toFixed(1)}×`;
    savePreferences();
  });
  ui.trebleSensitivity.addEventListener('input', () => {
    engine.sensitivity.treble = Number(ui.trebleSensitivity.value);
    ui.trebleValue.value = `${engine.sensitivity.treble.toFixed(1)}×`;
    savePreferences();
  });
  ui.smoothMotion.addEventListener('change', () => {
    engine.smoothMotion = ui.smoothMotion.checked;
    if (engine.analyser) engine.analyser.smoothingTimeConstant = engine.smoothMotion ? 0.88 : 0.72;
    savePreferences();
  });

  for (const button of document.querySelectorAll('[data-close]')) {
    button.addEventListener('click', () => closeOverlay());
  }

  for (const overlay of document.querySelectorAll('.overlay')) {
    overlay.addEventListener('pointerdown', (event) => {
      if (event.target === overlay) closeOverlay();
    });
  }

  document.addEventListener('keydown', onKeyDown);

  window.addEventListener('resize', () => {
    ctx.imageSmoothingEnabled = false;
  });

  window.addEventListener('hashchange', () => {
    const next = window.location.hash.replace('#', '').toLowerCase();
    if ((next === 'play' || next === 'app') && state.view !== 'app') enterApp();
    else if (!next && state.view !== 'landing') enterLanding();
  });
}

// -------------------------------------------------------------------- boot

function wheelIsActive() {
  if (state.view !== 'app' || state.paused) return false;
  if (engine.mode === 'system') return engine.signalLevel > 0.015;
  if (state.live && state.live.playing) return true;
  if (engine.mode === 'stream') return engine.signalLevel > 0.015;
  return false; // sim/demo fallback: no tab connected, no song playing
}

function renderFrame(dt, now) {
  if (!state.paused) {
    state.audio = engine.update(dt);
    world.update(dt);
    wheel.update(dt, state.audio, { active: wheelIsActive() });
    if (state.view === 'app' && !state.reducedMotion) emitParticles(state.audio);
    particles.update(dt);
  }

  world.render(ctx, state.audio, wheel);
  if (state.view === 'app') particles.draw(ctx);
  if (recorder.active) recorder.capture();

  state.uiClock += dt;
  if (state.uiClock >= 0.1) {
    state.uiClock = 0;
    updateUI();
  }
  void now;
}

async function loadRemoteConfig() {
  if (window.location.protocol === 'file:' || params.has('theme') || savedPreferences.theme) return;
  try {
    const response = await fetch('/api/config', { cache: 'no-store' });
    if (!response.ok) return;
    const config = await response.json();
    const theme = themeById(config && config.visuals && config.visuals.default_theme);
    if (theme.id === state.theme.id) return;
    // Apply the configured default instantly; this happens before the user
    // interacts, so a dissolve would only look like a flicker.
    state.theme = theme;
    world.setTheme(theme, true);
    applyThemeVars(theme);
    updateThemeRail();
    drawArtwork();
  } catch {
    /* the built-in default theme is always available */
  }
}

function boot() {
  applyThemeVars(state.theme);
  buildThemeRail();
  world.setTheme(state.theme, true);
  world.setMode(state.view === 'app' ? 'app' : 'landing');
  document.body.dataset.view = state.view;
  ui.landing.hidden = state.view !== 'landing';
  ui.app.hidden = state.view !== 'app';
  updateArtwork();
  bindEvents();

  if (state.view === 'app') {
    connectAudioStream();
    checkBackend();
    pollNowPlaying();
  }

  // Paint one frame immediately so headless screenshots and slow loads never
  // show an empty canvas.
  renderFrame(0.016, performance.now());

  let last = performance.now();
  const loop = (now) => {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    renderFrame(dt, now);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  loadRemoteConfig();
}

boot();
