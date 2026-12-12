// AudioEngine
// -----------
// Three sources feed the same state shape:
//   sim    — deterministic procedural audio (landing / demo fallback)
//   system — loopback capture through the browser's getDisplayMedia picker
//   stream — the local backend's PipeWire analyser, delivered over SSE
//
// PIXELWAVE never routes audio to speakers. The analyser is a listener only.

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

function approach(current, target, dt, up = 18, down = 7) {
  const rate = target > current ? up : down;
  return current + (target - current) * Math.min(1, dt * rate);
}

export class AudioEngine {
  constructor() {
    this.mode = 'sim';
    this.state = {
      bass: 0,
      mid: 0,
      treble: 0,
      volume: 0,
      beat: 0,
      snare: 0,
      energy: 0,
      spectrum: new Float32Array(64),
      bpm: 112,
    };

    this.sim = { t: 0, beatIndex: -1, snareIndex: -1 };
    this.smooth = { bass: 0, mid: 0, treble: 0, volume: 0, energy: 0 };
    this.energyHistory = [];
    this.lastBeatAt = -1;
    this.lastSnareAt = -1;
    this.beatIntervals = [];

    this.ctx = null;
    this.analyser = null;
    this.stream = null;
    this.timeData = null;
    this.freqData = null;
    this.onSourceEnded = null;
    this.lastStreamAt = 0;
    this.sensitivity = { bass: 1, treble: 1 };
    this.smoothMotion = false;
    this.signalLevel = 0;
  }

  get sourceLabel() {
    if (this.mode === 'system') return 'BROWSER AUDIO';
    if (this.mode === 'stream') return 'PIPEWIRE MONITOR';
    return 'DEMO SIGNAL';
  }

  // ------------------------------------------------------- server-side audio

  // Called with the JSON payload from the backend's /api/events SSE stream.
  // Explicit browser capture always wins over the server monitor.
  useStreamState(payload) {
    if (!payload || this.mode === 'system') return;
    this.mode = 'stream';
    this.lastStreamAt = performance.now();

    const spectrum = this.state.spectrum;
    const incoming = payload.spectrum || [];
    for (let i = 0; i < 64; i += 1) {
      spectrum[i] = clamp(incoming[i] || 0);
    }
    this.state.bass = clamp((payload.bass || 0) * this.sensitivity.bass);
    this.state.mid = clamp(payload.mid || 0);
    this.state.treble = clamp((payload.treble || 0) * this.sensitivity.treble);
    this.state.volume = clamp(payload.volume || 0);
    this.state.energy = clamp(payload.energy || 0);
    this.state.beat = clamp(payload.beat || 0);
    this.state.snare = clamp(payload.snare || 0);
    this.state.bpm = payload.bpm || 0;
    this.signalLevel = this.state.volume;

    this.smooth.bass = this.state.bass;
    this.smooth.mid = this.state.mid;
    this.smooth.treble = this.state.treble;
    this.smooth.volume = this.state.volume;
    this.smooth.energy = this.state.energy;
  }

  stopStream() {
    if (this.mode === 'stream') this.mode = 'sim';
  }

  // ---------------------------------------------------------------- capture

  async captureSystemAudio() {
    if (!window.isSecureContext) {
      throw new Error('Audio sharing requires PIXELWAVE to be opened over HTTPS.');
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      throw new Error('This browser cannot share tab audio. Try a Chromium-based browser.');
    }
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: 5 },
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
      selfBrowserSurface: 'exclude',
    });

    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length === 0) {
      stream.getTracks().forEach((track) => track.stop());
      throw new Error(
        'No audio track was shared. Pick a tab or screen and enable "Share audio".'
      );
    }

    // Video only exists to satisfy the picker.
    stream.getVideoTracks().forEach((track) => track.stop());

    this._teardown();
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    await this.ctx.resume();
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = this.smoothMotion ? 0.88 : 0.72;
    this.analyser.minDecibels = -90;
    this.analyser.maxDecibels = -10;

    const source = this.ctx.createMediaStreamSource(new MediaStream(audioTracks));
    source.connect(this.analyser);
    // Intentionally never connected to ctx.destination.

    this.stream = stream;
    this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
    this.timeData = new Uint8Array(this.analyser.fftSize);
    this.mode = 'system';
    this.energyHistory = [];
    this.signalLevel = 0;

    audioTracks[0].addEventListener('ended', () => {
      this.disableSystemAudio();
      if (this.onSourceEnded) this.onSourceEnded();
    });

    return true;
  }

  disableSystemAudio() {
    this._teardown();
    this.mode = 'sim';
    this.signalLevel = 0;
  }

  _teardown() {
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.analyser = null;
  }

  // ----------------------------------------------------------------- update

  update(dt) {
    if (this.mode === 'system' && this.analyser && this.ctx) {
      this._updateReal(dt);
    } else if (this.mode === 'stream') {
      this._updateStream(dt);
    } else {
      this._updateSimulated(dt);
    }
    return this.state;
  }

  _updateStream(dt) {
    // The backend pushes at ~43 Hz. If it goes quiet, decay transients rather
    // than freezing halfway through a pulse.
    if (performance.now() - this.lastStreamAt > 1500) {
      this.state.beat = Math.max(0, this.state.beat - dt * 3);
      this.state.snare = Math.max(0, this.state.snare - dt * 3);
      this.signalLevel = Math.max(0, this.signalLevel - dt * 2);
    }
  }

  _updateSimulated(dt) {
    const sim = this.sim;
    sim.t += dt;
    const bpm = 112;
    this.state.bpm = bpm;
    const beatDur = 60 / bpm;
    const beat = sim.t / beatDur;
    const beatIndex = Math.floor(beat);
    const phase = beat - beatIndex;
    const bar = Math.floor(beatIndex / 4);
    // Breathe between calm and energetic 8-bar sections.
    const section = Math.floor(bar / 8) % 2;

    const kick = Math.exp(-phase * 5.2);
    const isSnare = beatIndex % 4 === 1 || beatIndex % 4 === 3;
    const snare = isSnare ? Math.exp(-phase * 10) : 0;
    const hat = Math.exp(-((beat * 2) % 1) * 15);
    const melody = 0.5 + 0.5 * Math.sin(sim.t * 2.1 + Math.sin(sim.t * 0.63) * 2.4);
    const shimmer = 0.5 + 0.5 * Math.sin(sim.t * 5.3 + 1.7);

    const bassTarget = 0.14 + (0.6 + section * 0.2) * kick + 0.04 * Math.sin(sim.t * 0.8);
    const midTarget = 0.12 + section * 0.13 + 0.3 * snare + 0.16 * melody * (0.6 + section * 0.4);
    const trebleTarget = 0.07 + 0.24 * hat * (0.5 + section * 0.5) + 0.1 * shimmer * melody;
    const volumeTarget = 0.24 + section * 0.16 + 0.36 * kick;

    if (beatIndex !== sim.beatIndex) {
      sim.beatIndex = beatIndex;
      this.state.beat = 1;
    }
    if (isSnare && beatIndex !== sim.snareIndex) {
      sim.snareIndex = beatIndex;
      this.state.snare = 1;
    }

    this.smooth.bass = approach(this.smooth.bass, bassTarget, dt);
    this.smooth.mid = approach(this.smooth.mid, midTarget, dt);
    this.smooth.treble = approach(this.smooth.treble, trebleTarget, dt);
    this.smooth.volume = approach(this.smooth.volume, volumeTarget, dt);
    this.smooth.energy = approach(this.smooth.energy, 0.32 + section * 0.3 + kick * 0.2, dt);

    const spectrum = this.state.spectrum;
    for (let i = 0; i < 64; i += 1) {
      const f = i / 63;
      let v =
        0.04 +
        0.5 * Math.exp(-f * 2.5) * (0.62 + 0.38 * Math.sin(sim.t * 1.7 + i * 0.47));
      v += kick * 0.78 * Math.exp(-f * 9);
      v += snare * 0.5 * Math.exp(-((f - 0.46) ** 2) * 22);
      v += hat * 0.58 * Math.exp(-((f - 0.86) ** 2) * 30);
      v += 0.06 * Math.sin(sim.t * 3.1 + i * 0.9) * Math.exp(-f * 1.4);
      spectrum[i] = clamp(v, 0, 1);
    }

    this.state.bass = clamp(this.smooth.bass * this.sensitivity.bass);
    this.state.mid = this.smooth.mid;
    this.state.treble = clamp(this.smooth.treble * this.sensitivity.treble);
    this.state.volume = this.smooth.volume;
    this.state.energy = this.smooth.energy;
    this.state.beat = Math.max(0, this.state.beat - dt * (this.smoothMotion ? 2.8 : 4.2));
    this.state.snare = Math.max(0, this.state.snare - dt * (this.smoothMotion ? 3.5 : 5.5));
  }

  _updateReal(dt) {
    const analyser = this.analyser;
    analyser.getByteFrequencyData(this.freqData);
    analyser.getByteTimeDomainData(this.timeData);

    const bins = this.freqData;
    const nyquist = this.ctx.sampleRate / 2;
    const binHz = nyquist / bins.length;

    const band = (lo, hi) => {
      const start = Math.max(0, Math.floor(lo / binHz));
      const end = Math.min(bins.length - 1, Math.ceil(hi / binHz));
      let sum = 0;
      for (let i = start; i <= end; i += 1) sum += bins[i];
      const avg = sum / Math.max(1, end - start + 1) / 255;
      return clamp(Math.pow(avg, 0.78) * 1.45, 0, 1);
    };

    let sumSq = 0;
    for (let i = 0; i < this.timeData.length; i += 1) {
      const v = (this.timeData[i] - 128) / 128;
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / this.timeData.length);

    const bass = band(30, 200);
    const mid = band(200, 2200);
    const treble = band(2200, 9500);

    const spectrum = this.state.spectrum;
    const maxHz = 12000;
    for (let i = 0; i < 64; i += 1) {
      const f0 = 30 * (maxHz / 30) ** (i / 64);
      const f1 = 30 * (maxHz / 30) ** ((i + 1) / 64);
      const b0 = Math.max(0, Math.floor(f0 / binHz));
      const b1 = Math.min(bins.length - 1, Math.ceil(f1 / binHz));
      let peak = 0;
      for (let b = b0; b <= b1; b += 1) peak = Math.max(peak, bins[b]);
      const v = clamp(Math.pow(peak / 255, 0.8) * 1.35, 0, 1);
      const history = this.smoothMotion ? 0.82 : 0.55;
      spectrum[i] = spectrum[i] * history + v * (1 - history);
    }

    const energy = clamp(bass * 0.55 + mid * 0.3 + treble * 0.15);
    this.energyHistory.push(energy);
    if (this.energyHistory.length > 48) this.energyHistory.shift();
    const avgEnergy =
      this.energyHistory.reduce((a, b) => a + b, 0) /
      Math.max(1, this.energyHistory.length);

    const now = performance.now() / 1000;
    if (energy > avgEnergy * 1.24 && energy > 0.08 && now - this.lastBeatAt > 0.14) {
      this.state.beat = 1;
      if (this.lastBeatAt > 0) {
        const interval = now - this.lastBeatAt;
        if (interval >= 0.3 && interval <= 1.2) {
          this.beatIntervals.push(interval);
          if (this.beatIntervals.length > 8) this.beatIntervals.shift();
          const sorted = [...this.beatIntervals].sort((a, b) => a - b);
          const middle = Math.floor(sorted.length / 2);
          const median = sorted.length % 2
            ? sorted[middle]
            : (sorted[middle - 1] + sorted[middle]) / 2;
          this.state.bpm = clamp(60 / median, 50, 200);
        }
      }
      this.lastBeatAt = now;
    }
    if (
      mid + treble > 0.5 &&
      mid + treble > bass * 1.4 &&
      now - this.lastSnareAt > 0.16
    ) {
      this.state.snare = 1;
      this.lastSnareAt = now;
    }

    const attack = this.smoothMotion ? 9 : 24;
    const release = this.smoothMotion ? 4 : 9;
    this.smooth.bass = approach(this.smooth.bass, bass, dt, attack, release);
    this.smooth.mid = approach(this.smooth.mid, mid, dt, attack, release);
    this.smooth.treble = approach(this.smooth.treble, treble, dt, attack, release);
    this.smooth.volume = approach(this.smooth.volume, clamp(rms * 3.2), dt, 18, 6);
    this.smooth.energy = approach(this.smooth.energy, energy, dt, 18, 5);

    this.state.bass = clamp(this.smooth.bass * this.sensitivity.bass);
    this.state.mid = this.smooth.mid;
    this.state.treble = clamp(this.smooth.treble * this.sensitivity.treble);
    this.signalLevel = approach(this.signalLevel, clamp(rms * 6), dt, 12, 4);
    this.state.volume = this.smooth.volume;
    this.state.energy = this.smooth.energy;
    this.state.beat = Math.max(0, this.state.beat - dt * (this.smoothMotion ? 2.8 : 4.5));
    this.state.snare = Math.max(0, this.state.snare - dt * (this.smoothMotion ? 3.5 : 6));
  }
}
