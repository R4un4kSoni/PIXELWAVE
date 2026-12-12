// Shared pixel and colour helpers.
// Everything is integer-aligned so the 384x216 scene stays crisp when scaled.

export const TAU = Math.PI * 2;

export const clamp = (value, min = 0, max = 1) =>
  Math.min(max, Math.max(min, value));

export const lerp = (a, b, t) => a + (b - a) * t;

export function hashString(value) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rgbCache = new Map();

export function hexToRgb(hex) {
  const cached = rgbCache.get(hex);
  if (cached) return cached;
  let value = hex.replace('#', '');
  if (value.length === 3) {
    value = value
      .split('')
      .map((c) => c + c)
      .join('');
  }
  const rgb = [
    parseInt(value.slice(0, 2), 16),
    parseInt(value.slice(2, 4), 16),
    parseInt(value.slice(4, 6), 16),
  ];
  rgbCache.set(hex, rgb);
  return rgb;
}

export function rgbToHex(rgb) {
  return `#${rgb
    .map((c) => clamp(Math.round(c), 0, 255).toString(16).padStart(2, '0'))
    .join('')}`;
}

export function mix(colorA, colorB, t) {
  const a = hexToRgb(colorA);
  const b = hexToRgb(colorB);
  const k = clamp(t);
  return rgbToHex([
    lerp(a[0], b[0], k),
    lerp(a[1], b[1], k),
    lerp(a[2], b[2], k),
  ]);
}

export function rgba(hex, alpha) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${clamp(alpha, 0, 1)})`;
}

export function px(ctx, x, y, w = 1, h = 1, color = '#fff') {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
}

/** Filled pixel disc. `step` is the vertical run height. */
export function disc(ctx, cx, cy, radius, color, step = 2) {
  ctx.fillStyle = color;
  const r = Math.max(1, radius);
  for (let y = -r; y <= r; y += step) {
    const half = Math.sqrt(Math.max(0, r * r - y * y));
    if (half <= 0.4) continue;
    ctx.fillRect(
      Math.round(cx - half),
      Math.round(cy + y),
      Math.max(1, Math.round(half * 2)),
      Math.min(step, Math.round(r - y) || 1)
    );
  }
}

/** Filled pixel ellipse; useful for daises, puddles and shadows. */
export function ellipse(ctx, cx, cy, rx, ry, color, step = 2) {
  ctx.fillStyle = color;
  for (let y = -ry; y <= ry; y += step) {
    const k = 1 - (y * y) / (ry * ry);
    if (k <= 0) continue;
    const half = rx * Math.sqrt(k);
    ctx.fillRect(
      Math.round(cx - half),
      Math.round(cy + y),
      Math.max(1, Math.round(half * 2)),
      step
    );
  }
}

/** One-pixel-wide (or sized) Bresenham line. */
export function line(ctx, x0, y0, x1, y1, size = 1, color = '#fff') {
  let x = Math.round(x0);
  let y = Math.round(y0);
  const tx = Math.round(x1);
  const ty = Math.round(y1);
  const dx = Math.abs(tx - x);
  const dy = -Math.abs(ty - y);
  const sx = x < tx ? 1 : -1;
  const sy = y < ty ? 1 : -1;
  let err = dx + dy;
  for (let guard = 0; guard < 512; guard += 1) {
    px(ctx, x, y, size, size, color);
    if (x === tx && y === ty) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
}

/** 4x4 ordered dither threshold, 0..1. */
export const BAYER = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

export function bayer(x, y) {
  return BAYER[y & 3][x & 3] / 16;
}

/** Apply a sparse ordered-dither texture inside a rect. */
export function ditherRect(ctx, x, y, w, h, color, density = 0.35, cell = 2) {
  ctx.fillStyle = color;
  for (let yy = 0; yy < h; yy += cell) {
    for (let xx = 0; xx < w; xx += cell) {
      if (bayer(xx / cell, yy / cell) < density) {
        ctx.fillRect(x + xx, y + yy, cell, cell);
      }
    }
  }
}

export function createCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}
