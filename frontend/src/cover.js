// Procedural pixel album art.
// When a media session supplies artwork the real cover is shown instead; this
// deterministic little landscape is the fallback and the no-session state.

import { mulberry32, mix, px } from './pixel.js';

export function drawCover(canvas, seed, theme) {
  const palette = theme.wheel;
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  const rnd = mulberry32((seed || 1) ^ 0x9e3779b9);

  ctx.clearRect(0, 0, W, H);
  ctx.imageSmoothingEnabled = false;

  // Sky bands, quantised to the theme ramp.
  const bands = 12;
  for (let i = 0; i < bands; i += 1) {
    const k = i / (bands - 1);
    ctx.fillStyle = mix(palette.bg, palette.deep, Math.pow(k, 1.5));
    ctx.fillRect(0, Math.floor((i * H) / bands), W, Math.ceil(H / bands) + 1);
  }

  // Stars.
  for (let i = 0; i < 26; i += 1) {
    if (rnd() < 0.45) continue;
    const x = Math.floor((rnd() * W) / 2) * 2;
    const y = Math.floor((rnd() * H * 0.5) / 2) * 2;
    px(ctx, x, y, rnd() > 0.84 ? 2 : 1, rnd() > 0.5 ? palette.light : palette.accent);
  }

  // Sun or moon.
  const sunX = Math.floor((0.36 + rnd() * 0.3) * W);
  const sunY = Math.floor((0.28 + rnd() * 0.12) * H);
  const sunR = Math.floor((0.13 + rnd() * 0.06) * W);
  for (let y = -sunR; y <= sunR; y += 2) {
    if (y > 0 && Math.floor((y + sunR) / 5) % 2 === 0) continue;
    const half = Math.sqrt(Math.max(0, sunR * sunR - y * y));
    ctx.fillStyle =
      y < -sunR * 0.35
        ? palette.accent
        : mix(palette.light, palette.mid, 0.3 + (y / sunR) * 0.3);
    ctx.fillRect(Math.floor(sunX - half), sunY + y, Math.ceil(half * 2), 2);
  }

  // Two crisp ridge lines.
  const ridge = (baseY, amp, color, phase) => {
    ctx.fillStyle = color;
    for (let x = 0; x < W; x += 2) {
      const h =
        Math.abs(Math.sin(x * 0.045 + phase)) * amp +
        Math.abs(Math.sin(x * 0.017 - phase * 1.7)) * amp * 0.6;
      const top = Math.floor(baseY - h);
      ctx.fillRect(x, top, 2, H - top);
    }
  };
  ridge(H * 0.66, H * 0.1, mix(palette.bg, palette.deep, 0.9), rnd() * 6);
  ridge(H * 0.77, H * 0.13, mix(palette.bg, palette.deep, 0.55), rnd() * 6);

  // Tiny cottage silhouette with a lit window.
  const hx = Math.floor(W * (0.22 + rnd() * 0.2));
  const hy = Math.floor(H * 0.82);
  px(ctx, hx, hy - 9, 13, 9, mix(palette.bg, palette.mid, 0.35));
  px(ctx, hx + 1, hy - 8, 3, 3, theme.house.window);
  for (let row = 0; row < 4; row += 1) {
    px(ctx, hx + row - 2, hy - 9 - (4 - row), 17 - row * 3, 1, mix(palette.deep, palette.mid, 0.5));
  }

  // Ground.
  ctx.fillStyle = mix(palette.bg, palette.deep, 0.7);
  ctx.fillRect(0, Math.floor(H * 0.85), W, Math.ceil(H * 0.15));

  // Frame ticks, like a tiny CRT bezel.
  ctx.fillStyle = mix(palette.bg, palette.light, 0.25);
  for (let i = 0; i < W; i += 8) {
    ctx.fillRect(i, 0, 2, 1);
    ctx.fillRect(i, H - 1, 2, 1);
  }
}
