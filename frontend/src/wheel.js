// The signature wheel: a circular pixel instrument that floats above the
// landscape. It is drawn in scene coordinates so it shares the same pixel grid
// as the world around it.

import { TAU, clamp, mix, px, disc, line, bayer, rgba } from './pixel.js';

export class Wheel {
  constructor() {
    this.t = 0;
  }

  update(dt) {
    this.t += dt;
  }

  draw(ctx, center, audio, palette, t) {
    const { cx, cy, r } = center;
    const bass = clamp(audio.bass || 0);
    const mid = clamp(audio.mid || 0);
    const treble = clamp(audio.treble || 0);
    const energy = clamp(audio.energy || 0);
    const beat = clamp(audio.beat || 0);
    const spectrum = audio.spectrum || [];

    this._groundGlow(ctx, cx, cy, r, palette, energy, beat);
    this._aura(ctx, cx, cy, r, palette, treble, energy, t);

    const spin = t * 0.12;
    const bassR = r * 0.92 + bass * r * 0.055 + beat * 2;

    // Outer bass ring.
    for (let i = 0; i < 64; i += 1) {
      const a = spin * 0.4 + (i / 64) * TAU;
      const wobble = Math.sin(i * 1.7 + t * 2.2) * 0.5 + 0.5;
      if (wobble < 0.38 - bass * 0.18) continue;
      px(
        ctx,
        cx + Math.cos(a) * bassR,
        cy + Math.sin(a) * bassR,
        2,
        2,
        wobble > 0.8 ? palette.accent : palette.mid
      );
    }

    // Spectrum bars.
    const bars = 64;
    const inner = r * 0.56;
    const maxLen = r * 0.32;
    for (let i = 0; i < bars; i += 1) {
      const value = clamp(spectrum[Math.floor((i / bars) * 64)] || 0);
      if (value < 0.035) continue;
      const a = -Math.PI / 2 + (i / bars) * TAU + spin;
      const length = 2 + value * maxLen + bass * 2;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      for (let d = 0; d < length; d += 2) {
        const k = d / Math.max(1, length);
        px(
          ctx,
          cx + cos * (inner + d),
          cy + sin * (inner + d),
          2,
          2,
          k < 0.4 ? palette.mid : k < 0.76 ? palette.light : palette.accent
        );
      }
    }

    // Inner ring, controlled by the mids.
    for (let i = 0; i < 40; i += 1) {
      const a = (i / 40) * TAU - t * 0.28;
      const lit = Math.abs(Math.sin(i * 1.6 + t * 1.9));
      if (lit < 0.48 - mid * 0.3) continue;
      const ringR = r * 0.48 + mid * r * 0.045;
      px(
        ctx,
        cx + Math.cos(a) * ringR,
        cy + Math.sin(a) * ringR,
        2,
        2,
        lit > 0.82 ? palette.light : palette.deep
      );
    }

    this._core(ctx, cx, cy, r, audio, palette, t);

    // Tiny cardinal runes.
    for (let i = 0; i < 4; i += 1) {
      const a = -Math.PI / 2 + (i / 4) * TAU + spin * 0.2;
      const rx = cx + Math.cos(a) * (r * 1.02);
      const ry = cy + Math.sin(a) * (r * 1.02);
      px(ctx, rx - 1, ry - 3, 2, 2, palette.accent);
      px(ctx, rx - 3, ry - 1, 2, 2, palette.accent);
      px(ctx, rx + 1, ry - 1, 2, 2, palette.accent);
      px(ctx, rx - 1, ry + 1, 2, 2, palette.accent);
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
          2,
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
    for (let i = 0; i < 60; i += 1) {
      const a = (i / 60) * TAU + t * 0.08;
      const flicker = Math.abs(Math.sin(i * 2.1 + t * 2.5));
      if (flicker < 0.72 - energy * 0.3) continue;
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
    const bass = clamp(audio.bass || 0);
    const mid = clamp(audio.mid || 0);
    const treble = clamp(audio.treble || 0);
    const coreR = r * 0.29 + bass * r * 0.04;

    // Dark socket so the energy orb reads against the landscape.
    disc(ctx, cx, cy, coreR + 3, palette.bg, 2);
    disc(ctx, cx, cy, coreR + 1, palette.deep, 2);

    const cell = Math.max(2, Math.round(r / 26));
    for (let y = -coreR; y <= coreR; y += cell) {
      for (let x = -coreR; x <= coreR; x += cell) {
        const d = Math.hypot(x, y);
        if (d > coreR) continue;
        const angle = Math.atan2(y, x);
        const value =
          0.5 +
          0.5 *
            Math.sin(d * 0.34 - t * 3.2 + angle * 3 + Math.sin(t * 0.8) * 2.1);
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
    px(ctx, cx - 1, cy - 2 + Math.sin(t * 2) * 1, 2, 2, mix(palette.accent, '#ffffff', 0.7));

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
}
