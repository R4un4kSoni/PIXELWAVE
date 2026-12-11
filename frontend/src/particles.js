// Chunky pixel particles around the visualizer wheel.
// Beat -> outward ring, snare -> debris burst, treble -> slow sparkles.

import { TAU, px, mix } from './pixel.js';

export class ParticleSystem {
  constructor(max = 240) {
    this.max = max;
    this.items = [];
  }

  _add(p) {
    if (this.items.length >= this.max) this.items.shift();
    this.items.push(p);
  }

  beat(cx, cy, palette, radius = 58) {
    const count = 8 + Math.floor(Math.random() * 5);
    const offset = Math.random() * TAU;
    for (let i = 0; i < count; i += 1) {
      const a = offset + (i / count) * TAU;
      const speed = 26 + Math.random() * 34;
      this._add({
        x: cx + Math.cos(a) * radius,
        y: cy + Math.sin(a) * radius,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        life: 0.5 + Math.random() * 0.4,
        max: 0.9,
        size: Math.random() > 0.7 ? 2 : 1,
        color: Math.random() > 0.5 ? palette.accent : palette.light,
        drag: 0.9,
      });
    }
  }

  snare(cx, cy, palette, radius = 40) {
    const count = 12 + Math.floor(Math.random() * 7);
    for (let i = 0; i < count; i += 1) {
      const a = Math.random() * TAU;
      const r = radius + (Math.random() - 0.5) * 16;
      const speed = 38 + Math.random() * 72;
      this._add({
        x: cx + Math.cos(a) * r,
        y: cy + Math.sin(a) * r,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - 18,
        life: 0.32 + Math.random() * 0.42,
        max: 0.8,
        size: Math.random() > 0.55 ? 2 : 1,
        color:
          Math.random() > 0.6 ? palette.light : mix(palette.mid, palette.accent, 0.5),
        drag: 0.88,
      });
    }
  }

  sparkle(cx, cy, palette, radius = 62) {
    const a = Math.random() * TAU;
    const r = radius + (Math.random() - 0.5) * 14;
    this._add({
      x: cx + Math.cos(a) * r,
      y: cy + Math.sin(a) * r,
      vx: Math.cos(a) * (5 + Math.random() * 12),
      vy: Math.sin(a) * (5 + Math.random() * 12) - 6,
      life: 0.4 + Math.random() * 0.6,
      max: 1,
      size: 1,
      color: Math.random() > 0.5 ? palette.accent : palette.mid,
      drag: 0.96,
    });
  }

  update(dt) {
    for (let i = this.items.length - 1; i >= 0; i -= 1) {
      const p = this.items[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.items.splice(i, 1);
        continue;
      }
      const drag = Math.pow(p.drag, dt * 60);
      p.vx *= drag;
      p.vy *= drag;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 8 * dt;
    }
  }

  draw(ctx) {
    for (const p of this.items) {
      const k = p.life / p.max;
      ctx.globalAlpha = k > 0.6 ? 1 : k > 0.3 ? 0.6 : 0.25;
      px(ctx, p.x, p.y, p.size, p.size, p.color);
    }
    ctx.globalAlpha = 1;
  }

  clear() {
    this.items.length = 0;
  }
}
