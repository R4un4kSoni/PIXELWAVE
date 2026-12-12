// The signature wheel: a circular pixel instrument that floats above the
// landscape. It is drawn in scene coordinates so it shares the same pixel grid
// as the world around it.

import { TAU, clamp, mix, px, disc, line, bayer, rgba } from './pixel.js';

function findSpectrumPeaks(spectrum, limit = 16) {
  if (!spectrum || spectrum.length === 0) return new Map();
  let maximum = 0;
  for (let i = 0; i < spectrum.length; i += 1) maximum = Math.max(maximum, spectrum[i] || 0);
  const floor = Math.max(0.12, maximum * 0.46);
  const peaks = [];
  for (let i = 1; i < spectrum.length - 1; i += 1) {
    const value = spectrum[i] || 0;
    if (value >= floor && value >= (spectrum[i - 1] || 0) && value > (spectrum[i + 1] || 0)) {
      peaks.push([i, value]);
    }
  }
  peaks.sort((a, b) => b[1] - a[1]);
  return new Map(peaks.slice(0, limit));
}

export class Wheel {
  static EFFECTS = ['ORBIT', 'PULSE', 'HELIX', 'HALO', 'CASCADE', 'WAVE', 'GEAR'];

  constructor() {
    this.t = 0;
    this.rotation = 0;
    this.effectIndex = 0;
    this.lastBeat = 0;
    this.shockwaves = [];
  }

  get effectName() {
    return Wheel.EFFECTS[this.effectIndex];
  }

  cycleEffect() {
    this.effectIndex = (this.effectIndex + 1) % Wheel.EFFECTS.length;
    return this.effectName;
  }

  update(dt, audio = {}) {
    this.t += dt;
    // One full turn per 16 beats. The analyser's BPM estimate follows the
    // playing audio; energy eases the turn in and out during quiet sections.
    const bpm = clamp(Number(audio.bpm) || 112, 70, 200);
    const energy = clamp(audio.energy || 0);
    const beat = clamp(audio.beat || 0);
    const audible = 0.18 + energy * 0.82;
    this.rotation = (this.rotation + dt * (bpm / 60) * (Math.PI / 8) * audible) % TAU;

    if (beat > 0.72 && this.lastBeat <= 0.72) {
      this.shockwaves.push({ age: 0, strength: clamp(0.55 + energy * 0.45) });
      if (this.shockwaves.length > 3) this.shockwaves.shift();
    }
    this.lastBeat = beat;
    for (const wave of this.shockwaves) wave.age += dt;
    this.shockwaves = this.shockwaves.filter((wave) => wave.age < 0.82);
  }

  draw(ctx, center, audio, palette, t) {
    if (this.effectIndex !== 0) {
      this._drawDistinctWheel(ctx, center, audio, palette, t);
      return;
    }

    const { cx, cy, r } = center;
    const bass = clamp(audio.bass || 0);
    const mid = clamp(audio.mid || 0);
    const treble = clamp(audio.treble || 0);
    const energy = clamp(audio.energy || 0);
    const beat = clamp(audio.beat || 0);
    const spectrum = audio.spectrum || [];
    const peaks = findSpectrumPeaks(spectrum, 22);

    this._groundGlow(ctx, cx, cy, r, palette, energy, beat);
    this._aura(ctx, cx, cy, r, palette, treble, energy, t);

    const spin = this.rotation;
    const bassR = r * 0.92 + bass * r * 0.055 + beat * 2;

    // Outer bass ring.
    for (let i = 0; i < 80; i += 1) {
      const a = spin * 0.4 + (i / 80) * TAU;
      const wobble = Math.sin(i * 1.7 + t * 2.2) * 0.5 + 0.5;
      if (wobble < 0.64 - bass * 0.2) continue;
      px(
        ctx,
        cx + Math.cos(a) * bassR,
        cy + Math.sin(a) * bassR,
        1,
        1,
        wobble > 0.8 ? palette.accent : palette.mid
      );
    }

    // Spectrum bars.
    const bars = 64;
    const inner = r * 0.56;
    const maxLen = r * 0.32;
    for (const [bin, value] of peaks) {
      const a = -Math.PI / 2 + (bin / bars) * TAU + spin;
      const length = 2 + value * maxLen + bass * 2;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      for (let d = 0; d < length; d += 1) {
        const k = d / Math.max(1, length);
        px(
          ctx,
          cx + cos * (inner + d),
          cy + sin * (inner + d),
          1,
          1,
          k < 0.4 ? palette.mid : k < 0.76 ? palette.light : palette.accent
        );
      }
    }

    // Inner ring, controlled by the mids.
    for (let i = 0; i < 64; i += 1) {
      const a = (i / 64) * TAU - t * 0.28;
      const lit = Math.abs(Math.sin(i * 1.6 + t * 1.9));
      if (i % 4 !== 0 || lit < 0.66 - mid * 0.25) continue;
      const ringR = r * 0.48 + mid * r * 0.045;
      px(
        ctx,
        cx + Math.cos(a) * ringR,
        cy + Math.sin(a) * ringR,
        1,
        1,
        lit > 0.82 ? palette.light : palette.deep
      );
    }

    this._core(ctx, cx, cy, r, audio, palette, t);

    // Tiny cardinal runes.
    for (let i = 0; i < 4; i += 1) {
      const a = -Math.PI / 2 + (i / 4) * TAU + spin * 0.2;
      const rx = cx + Math.cos(a) * (r * 1.02);
      const ry = cy + Math.sin(a) * (r * 1.02);
      px(ctx, rx - 1, ry - 3, 1, 1, palette.accent);
      px(ctx, rx - 3, ry - 1, 1, 1, palette.accent);
      px(ctx, rx + 1, ry - 1, 1, 1, palette.accent);
      px(ctx, rx - 1, ry + 1, 1, 1, palette.accent);
    }

    // Beat flare.
    if (beat > 0.18) {
      const alpha = beat * 0.7;
      for (let i = 0; i < 8; i += 1) {
        const a = (i / 8) * TAU + spin;
        const length = r * (0.08 + beat * 0.16);
        line(
          ctx,
          cx + Math.cos(a) * (r + 4),
          cy + Math.sin(a) * (r + 4),
          cx + Math.cos(a) * (r + 4 + length),
          cy + Math.sin(a) * (r + 4 + length),
          1,
          rgba(palette.accent, alpha)
        );
      }
    }

    // A slow sweep line, like a radar.
    const sweep = t * 0.55;
    for (let d = r * 0.2; d < r * 1.0; d += 3) {
      px(
        ctx,
        cx + Math.cos(sweep) * d,
        cy + Math.sin(sweep) * d,
        1,
        1,
        rgba(palette.light, 0.18 + energy * 0.18)
      );
    }

    this._orbitingMotes(ctx, cx, cy, r, palette, energy, treble, t);
  }

  _drawDistinctWheel(ctx, center, audio, palette, t) {
    const { cx, cy, r } = center;
    const bass = clamp(audio.bass || 0);
    const mid = clamp(audio.mid || 0);
    const treble = clamp(audio.treble || 0);
    const energy = clamp(audio.energy || 0);
    const beat = clamp(audio.beat || 0);
    const spectrum = audio.spectrum || [];
    const peaks = findSpectrumPeaks(spectrum, 16);
    const spin = this.rotation;

    this._groundGlow(ctx, cx, cy, r, palette, energy, beat);

    if (this.effectIndex === 1) {
      // PULSE: concentric shock rings with bass-driven radial flares.
      this._aura(ctx, cx, cy, r, palette, treble, energy, t);
      for (let ring = 0; ring < 3; ring += 1) {
        const radius = r * (0.36 + ring * 0.18) + beat * (2 + ring * 1.5) + bass * 2;
        for (let i = 0; i < 48; i += 1) {
          if ((i + ring) % 3 === 0) continue;
          const angle = (i / 48) * TAU + spin * (ring % 2 ? -0.18 : 0.18);
          const color = ring === 2 ? palette.accent : ring % 2 ? palette.light : palette.mid;
          px(ctx, cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius, 1, 1, color);
        }
      }
      for (let i = 0; i < 24; i += 1) {
        if (!peaks.has(i * 2)) continue;
        const angle = (i / 24) * TAU + spin * 0.3;
        const value = clamp(spectrum[i * 2] || 0);
        const length = 3 + value * r * 0.25 + beat * 5 + bass * 3;
        line(ctx, cx + Math.cos(angle) * r * 0.78, cy + Math.sin(angle) * r * 0.78,
          cx + Math.cos(angle) * (r * 0.78 + length), cy + Math.sin(angle) * (r * 0.78 + length),
          1, value > 0.55 ? palette.accent : palette.light);
      }
      this._core(ctx, cx, cy, r, audio, palette, t);
      this._shockwaves(ctx, cx, cy, r, palette);
      return;
    }

    if (this.effectIndex === 2) {
      // HELIX: two counter-rotating pixel spirals wrap around the core.
      disc(ctx, cx, cy, r * 0.28 + 4, palette.bg, 2);
      for (let strand = 0; strand < 2; strand += 1) {
        for (let i = 0; i < 144; i += 1) {
          if (i % 3 === 1) continue;
          const progress = i / 143;
          const angle = progress * TAU * 2.2 + spin * (strand ? -0.32 : 0.48) + strand * Math.PI;
          const radius = r * (0.22 + progress * 0.7) + Math.sin(angle * 2 + t * 2) * (1 + mid * 3);
          const x = cx + Math.cos(angle) * radius;
          const y = cy + Math.sin(angle) * radius;
          const color = i % 11 === 0 ? palette.accent : strand ? palette.light : palette.mid;
          px(ctx, x, y, i % 11 === 0 ? 2 : 1, 1, rgba(color, 0.5 + energy * 0.5));
        }
      }
      for (let i = 0; i < 32; i += 1) {
        const angle = (i / 32) * TAU - spin * 0.2;
        const radius = r * (0.92 + (i % 4 === 0 ? beat * 0.08 : 0));
        px(ctx, cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius, 1, 1,
          i % 4 === 0 ? palette.accent : palette.deep);
      }
      this._core(ctx, cx, cy, r, audio, palette, t);
      return;
    }

    if (this.effectIndex === 3) {
      // HALO: a solid central lens with orbiting segmented coronas.
      this._aura(ctx, cx, cy, r, palette, treble, energy, t);
      for (let ring = 0; ring < 3; ring += 1) {
        const radius = r * (0.48 + ring * 0.2) + mid * 2 + beat * (ring + 1);
        for (let i = 0; i < 96; i += 1) {
          const bin = Math.floor((i / 96) * 64);
          if (!peaks.has(bin) && i % 24 !== 0) continue;
          const value = clamp(spectrum[bin] || 0);
          const angle = (i / 96) * TAU + spin * (ring % 2 ? -0.16 : 0.12) * (ring + 1);
          const color = value > 0.55 || i % 24 === 0 ? palette.accent : ring === 1 ? palette.light : palette.mid;
          px(ctx, cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius, 1, 1, color);
        }
      }
      disc(ctx, cx, cy, r * (0.37 + bass * 0.04 + beat * 0.025), palette.bg, 1);
      disc(ctx, cx, cy, r * (0.31 + bass * 0.04), palette.deep, 1);
      this._core(ctx, cx, cy, r * 0.82, audio, palette, t * 0.72);
      return;
    }

    if (this.effectIndex === 5) {
      // WAVE: sparse frequency peaks bend a circular oscilloscope trace.
      this._aura(ctx, cx, cy, r, palette, treble, energy, t);
      for (const [bin, value] of peaks) {
        const angle = (bin / 64) * TAU - Math.PI / 2 + spin * 0.18;
        const innerRadius = r * 0.38;
        const outerRadius = innerRadius + 8 + value * r * 0.34 + bass * 4;
        const color = value > 0.62 ? palette.accent : value > 0.35 ? palette.light : palette.mid;
        line(ctx, cx + Math.cos(angle) * innerRadius, cy + Math.sin(angle) * innerRadius,
          cx + Math.cos(angle) * outerRadius, cy + Math.sin(angle) * outerRadius,
          1, color);
      }
      for (let i = 0; i < 64; i += 1) {
        const angle = (i / 64) * TAU + spin * 0.12;
        if (i % 8 === 0) {
          const radius = r * (0.82 + beat * 0.05);
          px(ctx, cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius, 1, 1, palette.accent);
        }
      }
      this._core(ctx, cx, cy, r, audio, palette, t);
      return;
    }

    if (this.effectIndex === 6) {
      // GEAR: twelve audio-driven teeth surround a rotating mechanical hub.
      const teeth = 16;
      for (let i = 0; i < teeth; i += 1) {
        const angle = (i / teeth) * TAU + spin * 0.22;
        const value = clamp(spectrum[Math.floor((i / teeth) * 64)] || 0);
        if (value < 0.22 && i % 4 !== 0) continue;
        const innerRadius = r * 0.66;
        const outerRadius = r * (0.83 + value * 0.13 + bass * 0.05 + beat * 0.08);
        const color = value > 0.5 || i % 3 === 0 ? palette.accent : palette.mid;
        line(ctx, cx + Math.cos(angle) * innerRadius, cy + Math.sin(angle) * innerRadius,
          cx + Math.cos(angle) * outerRadius, cy + Math.sin(angle) * outerRadius,
          i % 4 === 0 ? 2 : 1, color);
      }
      for (let i = 0; i < 24; i += 1) {
        if (i % 2 === 0) continue;
        const angle = (i / 24) * TAU - spin * 0.35;
        const radius = r * 0.58;
        px(ctx, cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius, 1, 1, palette.light);
      }
      this._core(ctx, cx, cy, r, audio, palette, t);
      return;
    }

    // CASCADE: a rotating field of independent spectrum columns and falling
    // pixels, arranged as a stepped circular waterfall.
    this._aura(ctx, cx, cy, r, palette, treble, energy, t);
    for (const [bin, value] of peaks) {
      if (value < 0.16) continue;
      const angle = (bin / 64) * TAU + spin * 0.16;
      const steps = 1 + Math.floor(value * 3);
      for (let step = 0; step < steps; step += 1) {
        const radius = r * (0.42 + step * 0.105) + bass * 3;
        const x = cx + Math.cos(angle) * radius;
        const y = cy + Math.sin(angle) * radius;
        const color = step === steps - 1 ? palette.accent : step % 2 ? palette.light : palette.mid;
        px(ctx, x, y, 1, 1, color);
      }
    }
    this._core(ctx, cx, cy, r, audio, palette, t);
  }

  _shockwaves(ctx, cx, cy, r, palette) {
    for (const wave of this.shockwaves) {
      const progress = wave.age / 0.82;
      const radius = r * (0.42 + progress * 0.78);
      const alpha = wave.strength * (1 - progress) * 0.68;
      const segments = 48;
      for (let i = 0; i < segments; i += 1) {
        if ((i + Math.floor(progress * 8)) % 3 === 0) continue;
        const angle = (i / segments) * TAU + this.rotation * 0.12;
        const x = cx + Math.cos(angle) * radius;
        const y = cy + Math.sin(angle) * radius;
        px(ctx, x, y, 1, 1, rgba(palette.accent, alpha));
        if (wave.strength > 0.78 && i % 4 === 0) {
          px(ctx, x + Math.cos(angle) * 2, y + Math.sin(angle) * 2, 1, 1, rgba(palette.light, alpha * 0.7));
        }
      }
    }
  }

  _orbitingMotes(ctx, cx, cy, r, palette, energy, treble, t) {
    if (energy < 0.035) return;
    const orbitR = r * (0.69 + treble * 0.12);
    for (let i = 0; i < 8; i += 1) {
      const angle = (i / 8) * TAU - t * (0.42 + treble * 0.5);
      const wobble = Math.sin(t * 2 + i * 2.1) * (1 + energy * 2);
      const x = cx + Math.cos(angle) * orbitR;
      const y = cy + Math.sin(angle) * orbitR + wobble;
      const color = (i + Math.floor(t * 3)) % 3 === 0 ? palette.accent : palette.light;
      px(ctx, x, y, 1, 1, rgba(color, 0.28 + energy * 0.68));
      if (treble > 0.3 && i % 2 === 0) {
        px(ctx, x - Math.cos(angle) * 3, y - Math.sin(angle) * 3, 1, 1, rgba(palette.accent, treble * 0.55));
      }
    }
  }

  _groundGlow(ctx, cx, cy, r, palette, energy, beat) {
    const gy = cy + r + 8;
    const glow = 0.08 + energy * 0.16 + beat * 0.12;
    for (let i = 0; i < 4; i += 1) {
      const rx = r * (0.52 + i * 0.14) + beat * 2;
      px(
        ctx,
        cx - rx,
        gy + i,
        rx * 2,
        1,
        rgba(palette.accent, glow * (1 - i * 0.2))
      );
    }
  }

  _aura(ctx, cx, cy, r, palette, treble, energy, t) {
    if (energy < 0.18 && treble < 0.2) return;
    const outer = r + 5 + treble * 4;
    for (let i = 0; i < 88; i += 1) {
      const a = (i / 88) * TAU + t * 0.08;
      const flicker = Math.abs(Math.sin(i * 2.1 + t * 2.5));
      if (flicker < 0.79 - energy * 0.24) continue;
      px(
        ctx,
        cx + Math.cos(a) * outer,
        cy + Math.sin(a) * outer,
        1,
        1,
        rgba(palette.accent, 0.12 + flicker * 0.35)
      );
    }
  }

  _core(ctx, cx, cy, r, audio, palette, t) {
    if (this.effectIndex === 1) return this._pulseCore(ctx, cx, cy, r, audio, palette);
    if (this.effectIndex === 2) return this._helixCore(ctx, cx, cy, r, audio, palette, t);
    if (this.effectIndex === 3) return this._haloCore(ctx, cx, cy, r, audio, palette, t);
    if (this.effectIndex === 4) return this._cascadeCore(ctx, cx, cy, r, audio, palette, t);
    if (this.effectIndex === 5) return this._waveCore(ctx, cx, cy, r, audio, palette, t);
    if (this.effectIndex === 6) return this._gearCore(ctx, cx, cy, r, audio, palette, t);

    const bass = clamp(audio.bass || 0);
    const mid = clamp(audio.mid || 0);
    const treble = clamp(audio.treble || 0);
    const coreR = r * 0.29 + bass * r * 0.04;

    // Dark socket so the energy orb reads against the landscape.
    disc(ctx, cx, cy, coreR + 3, palette.bg, 1);
    disc(ctx, cx, cy, coreR + 1, palette.deep, 1);

    const cell = Math.max(1, Math.round(r / 42));
    for (let y = -coreR; y <= coreR; y += cell) {
      for (let x = -coreR; x <= coreR; x += cell) {
        const d = Math.hypot(x, y);
        if (d > coreR) continue;
        const value = 0.5 + 0.5 * Math.sin(d * 0.42 - t * 3.2 + Math.sin(t * 0.8) * 1.4);
        if (value < 0.2 - bass * 0.08) continue;
        if (d > coreR * 0.82 && bayer(x / cell, y / cell) < 0.3) continue;
        const color =
          value < 0.34
            ? palette.deep
            : value < 0.55
              ? palette.mid
              : value < 0.78
                ? palette.light
                : palette.accent;
        px(ctx, cx + x, cy + y, cell, cell, color);
      }
    }

    // Bright inner seed.
    const seedR = Math.max(2, coreR * 0.22 + bass * 2);
    disc(ctx, cx, cy, seedR, palette.accent, 1);
    px(ctx, cx - 1, cy - 2 + Math.sin(t * 2) * 1, 1, 1, mix(palette.accent, '#ffffff', 0.7));

    // Treble sparks around the core.
    for (let i = 0; i < 16; i += 1) {
      if (Math.sin(i * 2.7 + t * 4.1) < 0.55 - treble * 0.4) continue;
      const a = (i / 16) * TAU + t * 0.7;
      const d = coreR + 4 + mid * 4;
      px(
        ctx,
        cx + Math.cos(a) * d,
        cy + Math.sin(a) * d,
        1,
        1,
        palette.light
      );
    }
  }

  _pulseCore(ctx, cx, cy, r, audio, palette) {
    const bass = clamp(audio.bass || 0);
    const beat = clamp(audio.beat || 0);
    const coreR = r * (0.2 + bass * 0.05 + beat * 0.025);
    disc(ctx, cx, cy, coreR + 5, palette.bg, 1);
    disc(ctx, cx, cy, coreR + 2, palette.accent, 1);
    disc(ctx, cx, cy, coreR * 0.56 + 2, palette.deep, 1);
    disc(ctx, cx, cy, Math.max(2, coreR * 0.22), palette.light, 1);
    px(ctx, cx - 1, cy - 1, 1, 1, '#ffffff');
  }

  _helixCore(ctx, cx, cy, r, audio, palette, t) {
    const bass = clamp(audio.bass || 0);
    const radius = r * (0.19 + bass * 0.04);
    disc(ctx, cx, cy, radius + 5, palette.bg, 1);
    disc(ctx, cx, cy, radius + 2, palette.deep, 1);
    for (let arm = 0; arm < 4; arm += 1) {
      const angle = (arm / 4) * TAU + t * (arm % 2 ? -0.8 : 0.8);
      const x = cx + Math.cos(angle) * radius * 0.62;
      const y = cy + Math.sin(angle) * radius * 0.62;
      px(ctx, x, y, 2, 2, arm % 2 ? palette.light : palette.accent);
    }
    disc(ctx, cx, cy, Math.max(2, radius * 0.2), palette.mid, 1);
  }

  _haloCore(ctx, cx, cy, r, audio, palette, t) {
    const mid = clamp(audio.mid || 0);
    const radius = r * (0.17 + mid * 0.025);
    disc(ctx, cx, cy, radius + 7, palette.bg, 1);
    for (let arm = 0; arm < 8; arm += 1) {
      const angle = (arm / 8) * TAU + t * 0.18;
      const inner = radius * 0.45;
      const outer = radius + (arm % 2 ? 3 : 7);
      line(ctx, cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner,
        cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer,
        arm % 2 ? 1 : 2, arm % 2 ? palette.light : palette.accent);
    }
    disc(ctx, cx, cy, Math.max(2, radius * 0.28), palette.light, 1);
  }

  _cascadeCore(ctx, cx, cy, r, audio, palette, t) {
    const spectrum = audio.spectrum || [];
    const bass = clamp(audio.bass || 0);
    const radius = r * (0.23 + bass * 0.035);
    disc(ctx, cx, cy, radius + 4, palette.bg, 1);
    for (let i = 0; i < 8; i += 1) {
      const value = clamp(spectrum[i * 8] || 0);
      const angle = (i / 8) * TAU - t * 0.38;
      const orbit = radius * (0.55 + value * 0.32);
      const x = cx + Math.cos(angle) * orbit;
      const y = cy + Math.sin(angle) * orbit;
      px(ctx, x, y, value > 0.52 ? 2 : 1, value > 0.52 ? 2 : 1,
        value > 0.52 ? palette.accent : palette.light);
    }
    disc(ctx, cx, cy, Math.max(2, radius * 0.2), palette.deep, 1);
  }

  _gearCore(ctx, cx, cy, r, audio, palette, t) {
    const bass = clamp(audio.bass || 0);
    const radius = r * (0.2 + bass * 0.035);
    disc(ctx, cx, cy, radius + 5, palette.bg, 1);
    disc(ctx, cx, cy, radius + 2, palette.accent, 1);
    disc(ctx, cx, cy, radius * 0.48 + 1, palette.deep, 1);
    for (let tooth = 0; tooth < 8; tooth += 1) {
      const angle = (tooth / 8) * TAU + t * 0.35;
      const x = cx + Math.cos(angle) * radius * 0.72;
      const y = cy + Math.sin(angle) * radius * 0.72;
      px(ctx, x, y, 2, 2, tooth % 2 ? palette.light : palette.accent);
    }
    disc(ctx, cx, cy, Math.max(2, radius * 0.2), palette.mid, 1);
  }

  _waveCore(ctx, cx, cy, r, audio, palette, t) {
    const spectrum = audio.spectrum || [];
    const bass = clamp(audio.bass || 0);
    const halfWidth = r * (0.2 + bass * 0.035);
    const height = r * 0.12;
    disc(ctx, cx, cy, r * 0.28, palette.bg, 1);
    for (let i = 0; i < 12; i += 1) {
      const x0 = cx - halfWidth + (i / 12) * halfWidth * 2;
      const x1 = cx - halfWidth + ((i + 1) / 12) * halfWidth * 2;
      const a = Math.sin(t * 3 + i * 0.7) * height * (0.25 + clamp(spectrum[i * 5] || 0));
      const b = Math.sin(t * 3 + (i + 1) * 0.7) * height * (0.25 + clamp(spectrum[(i + 1) * 5] || 0));
      line(ctx, x0, cy + a, x1, cy + b, 1, i % 4 === 0 ? palette.accent : palette.light);
    }
    disc(ctx, cx, cy, 2 + bass * 2, palette.mid, 1);
  }
}
