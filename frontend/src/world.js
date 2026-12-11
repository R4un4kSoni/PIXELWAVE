// World
// -----
// Draws the low-resolution pixel landscape shared by the landing page and the
// visualizer. Each theme changes sky, weather, lighting, architecture and
// particles. Theme changes dissolve through an ordered pixel dither.

import {
  TAU,
  clamp,
  mix,
  rgba,
  px,
  disc,
  ellipse,
  line,
  bayer,
  mulberry32,
  hashString,
  createCanvas,
} from './pixel.js';

export const SCENE_W = 384;
export const SCENE_H = 216;

export const APP_WHEEL = { cx: 158, cy: 105, r: 52 };

function sampleGradient(stops, t) {
  const k = clamp(t) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(k));
  return mix(stops[i], stops[i + 1], k - i);
}

function mod(value, size) {
  return ((value % size) + size) % size;
}

// --------------------------------------------------------------------- sky

function drawSky(ctx, theme) {
  const horizon = theme.horizon;
  const bands = 44;
  for (let i = 0; i < bands; i += 1) {
    const k = i / (bands - 1);
    const y = Math.floor(k * horizon);
    const h = Math.ceil(horizon / bands) + 1;
    ctx.fillStyle = sampleGradient(theme.sky, k);
    ctx.fillRect(0, y, SCENE_W, h);
  }

  // Ordered dither seams between bands, so the gradient reads as pixel art
  // rather than a smooth CSS gradient.
  for (let i = 1; i < bands; i += 2) {
    const k = i / (bands - 1);
    const y = Math.floor(k * horizon);
    const color = sampleGradient(theme.sky, k);
    for (let x = 0; x < SCENE_W; x += 2) {
      if (bayer(x / 2, i) < 0.3) {
        ctx.fillStyle = rgba(color, 0.35);
        ctx.fillRect(x, y, 2, 1);
      }
    }
  }

  // A warm haze right above the ridge.
  const haze = theme.sky[theme.sky.length - 1];
  for (let y = horizon - 18; y < horizon; y += 2) {
    const k = (y - (horizon - 18)) / 18;
    ctx.fillStyle = rgba(haze, 0.04 + k * 0.12);
    ctx.fillRect(0, y, SCENE_W, 2);
  }
}

// ---------------------------------------------------------------- mountains

function ridgeHeight(points, x, fallback) {
  for (let i = 1; i < points.length; i += 1) {
    const [x0, y0] = points[i - 1];
    const [x1, y1] = points[i];
    if (x >= x0 && x <= x1) {
      const t = x1 === x0 ? 0 : (x - x0) / (x1 - x0);
      return y0 + (y1 - y0) * t;
    }
  }
  return fallback;
}

function drawMountainLayer(ctx, layer, horizon) {
  const points = layer.peaks;

  // Rasterise the ridge column-by-column. Filling a polygon would let the
  // canvas antialias the silhouette; integer columns stay pixel-crisp.
  const tops = [];
  ctx.fillStyle = layer.color;
  for (let x = 0; x < SCENE_W; x += 2) {
    const top = Math.round(ridgeHeight(points, x + 1, horizon));
    tops.push(top);
    ctx.fillRect(x, top, 2, horizon - top);
  }

  // Sparse shading inside the ridge.
  for (let i = 0; i < tops.length; i += 1) {
    const x = i * 2;
    const minY = tops[i];
    for (let y = minY; y < horizon; y += 3) {
      if (bayer(x / 2, y / 3) < 0.11) {
        px(ctx, x, y, 2, 1, layer.shade);
      }
    }
  }

  // Snow caps on the taller peaks.
  if (layer.snow) {
    for (let i = 2; i < points.length - 2; i += 2) {
      const [x, y] = points[i];
      if (y > horizon - 10) continue;
      for (let row = 0; row < 7; row += 1) {
        const half = 1 + row * 1.1;
        for (let dx = -half; dx <= half; dx += 2) {
          if (bayer(row, dx + 8) < 0.22) continue;
          px(ctx, x + dx, y + row, 2, 1, layer.snow);
        }
      }
    }
  }
}

function drawMountains(ctx, theme) {
  for (const layer of theme.mountains) {
    drawMountainLayer(ctx, layer, theme.horizon);
  }
}

// -------------------------------------------------------------------- hills

function drawHillLayer(ctx, layer, seed) {
  for (let x = 0; x < SCENE_W; x += 2) {
    const top =
      layer.y -
      Math.sin(x * 0.031 * layer.freq + seed) * layer.amp -
      Math.sin(x * 0.011 * layer.freq - seed * 0.7) * layer.amp * 0.55;
    const y = Math.round(top);
    ctx.fillStyle = layer.color;
    ctx.fillRect(x, y, 2, SCENE_H - y);
    if (bayer(x / 2, y) < 0.24) {
      px(ctx, x, y, 2, 1, layer.light);
    }
  }
}

function drawHills(ctx, theme) {
  const seed = (theme.seed % 31) * 0.7;
  for (const layer of theme.hills) {
    drawHillLayer(ctx, layer, seed);
  }
}

// ------------------------------------------------------------------- ground

function drawGround(ctx, theme) {
  const { horizon } = theme;
  const bands = 26;
  for (let i = 0; i < bands; i += 1) {
    const k = i / (bands - 1);
    const y = Math.floor(horizon + k * (SCENE_H - horizon));
    const h = Math.ceil((SCENE_H - horizon) / bands) + 1;
    ctx.fillStyle = mix(theme.ground.base, theme.ground.dark, k * 0.75);
    ctx.fillRect(0, y, SCENE_W, h);
  }

  // Grass flecks.
  const rnd = mulberry32(theme.seed + 91);
  for (let i = 0; i < 220; i += 1) {
    const x = Math.floor(rnd() * SCENE_W);
    const y = horizon + 10 + Math.floor(rnd() * (SCENE_H - horizon - 10));
    if (rnd() < 0.5) px(ctx, x, y, 1, 1, theme.ground.light);
    else px(ctx, x, y, 1, 1, theme.ground.dark);
  }
}

// --------------------------------------------------------------------- town

function drawTown(ctx, theme) {
  const rnd = mulberry32(theme.seed + 17);
  const base = theme.horizon + 1;
  let x = 18;
  while (x < 168) {
    const w = 6 + Math.floor(rnd() * 8);
    const h = 7 + Math.floor(rnd() * 15);
    px(ctx, x, base - h, w, h, '#232132');
    px(ctx, x, base - h, w, 1, '#2f2c42');
    // Roof.
    for (let row = 0; row < 3; row += 1) {
      px(ctx, x + row, base - h - 3 + row, Math.max(1, w - row * 2), 1, '#2b283c');
    }
    // Lit windows.
    for (let wy = base - h + 3; wy < base - 2; wy += 4) {
      for (let wx = x + 2; wx < x + w - 2; wx += 4) {
        if (rnd() < 0.55) px(ctx, wx, wy, 1, 1, rgba(theme.house.glow, 0.8));
      }
    }
    x += w + 3 + Math.floor(rnd() * 5);
  }
}

// -------------------------------------------------------------------- trees

function drawPine(ctx, x, baseY, height, color, dark) {
  const trunk = Math.max(1, Math.round(height * 0.08));
  px(ctx, x - trunk, baseY - height * 0.25, trunk * 2, height * 0.25, dark);
  const layers = 4;
  for (let l = 0; l < layers; l += 1) {
    const k = l / layers;
    const half = Math.max(1, Math.round(height * 0.28 * (1 - k)));
    const y = baseY - height * 0.22 - l * (height * 0.19);
    for (let row = 0; row < 3; row += 1) {
      px(ctx, x - half + row, y - row, half * 2 - row * 2, 1, color);
    }
    px(ctx, x - half, y, 1, Math.max(1, height * 0.08), color);
  }
  px(ctx, x - 1, baseY - height * 0.95, 2, 2, dark);
}

function drawTrees(ctx, theme) {
  const rnd = mulberry32(theme.seed + 53);
  for (let i = 0; i < theme.trees.count; i += 1) {
    const x = 8 + Math.floor(rnd() * (SCENE_W - 16));
    // Leave the house and the wheel clearing readable.
    if (x > 238 && x < 348) continue;
    if (x > 112 && x < 206 && rnd() < 0.55) continue;
    const h = 9 + Math.floor(rnd() * 11);
    const y = theme.horizon + 12 + Math.floor(rnd() * 12);
    drawPine(ctx, x, y, h, theme.trees.color, theme.trees.dark);
  }
}

// --------------------------------------------------------------------- house

function houseGeometry(mode) {
  if (mode === 'landing') {
    return { x: 294, baseY: 183, scale: 1.36 };
  }
  return { x: 306, baseY: 177, scale: 1.03 };
}

function drawHouse(ctx, theme, geom) {
  const { x: cx, baseY: by, scale: s } = geom;
  const h = theme.house;
  const fill = (x, y, w, hh, color) =>
    px(ctx, cx + x * s, by + y * s, w * s, hh * s, color);
  const rowH = Math.max(1, Math.ceil(s));

  // Ground shadow.
  ellipse(ctx, cx, by + 1, 34 * s, 6 * s, rgba(theme.ground.dark, 0.55), 2);

  // Chimney behind the roof.
  fill(11, -50, 8, 18, h.roofDark);
  fill(10, -52, 10, 3, h.trim);

  // Cottage body.
  fill(-23, -27, 46, 27, h.body);
  fill(12, -27, 11, 27, h.shade);
  fill(-23, -27, 1, 27, h.trim);
  fill(21, -27, 1, 27, h.trim);
  fill(-23, -20, 46, 1, h.trim);
  fill(-23, -10, 46, 1, h.trim);
  fill(-11, -20, 1, 10, h.trim);
  fill(11, -20, 1, 10, h.trim);

  // Roof, stepped one row at a time.
  for (let i = 0; i < 20; i += 1) {
    const half = 29 - i * 1.45;
    const color = i % 3 === 0 ? h.roofDark : h.roof;
    const y = -27 - i * 1.35;
    px(ctx, cx - half * s, by + y * s, half * 2 * s, rowH, color);
    if (bayer(i, 1) < 0.25) {
      px(ctx, cx - half * 0.55 * s, by + (y + 0.55) * s, half * 1.1 * s, 1, h.roofDark);
    }
  }
  fill(-30, -28, 60, 2, h.roofDark);

  // Attic window.
  fill(-2, -38, 4, 4, h.trim);
  fill(-1, -37, 2, 2, h.window);

  // Door.
  fill(-7, -17, 10, 17, h.door);
  fill(-8, -18, 12, 2, h.trim);
  fill(-7, -17, 1, 17, h.trim);
  fill(2, -17, 1, 17, h.trim);
  fill(1, -9, 2, 2, h.window);
  fill(-8, -1, 12, 2, h.shade);

  // Windows.
  const windows = [];
  const drawWindow = (wx, wy) => {
    fill(wx - 1, wy - 1, 11, 10, h.trim);
    fill(wx, wy, 9, 8, h.window);
    fill(wx + 4, wy, 1, 8, h.trim);
    fill(wx, wy + 3, 9, 1, h.trim);
    fill(wx - 2, wy + 9, 13, 2, h.shade);
    windows.push({
      x: cx + wx * s,
      y: by + wy * s,
      w: 9 * s,
      h: 8 * s,
    });
    // Flower box.
    fill(wx - 2, wy + 10, 13, 2, h.door);
    fill(wx, wy + 10, 1, 1, h.roof);
    fill(wx + 4, wy + 9, 1, 2, h.roof);
    fill(wx + 8, wy + 10, 1, 1, h.window);
  };
  drawWindow(-19, -24);
  drawWindow(9, -24);

  // Foundation.
  fill(-24, -2, 48, 3, h.shade);
  fill(-25, 0, 50, 2, h.roofDark);
  fill(-9, 0, 14, 2, h.trim);

  // Little porch lamp.
  fill(6, -16, 2, 3, h.window);
  fill(6, -13, 2, 1, h.trim);

  return {
    geom,
    windows,
    chimney: { x: cx + 15 * s, y: by - 52 * s },
    glowStrength:
      theme.id === 'sunrise' ? 0.35 : theme.id === 'rainy' ? 0.95 : 0.8,
  };
}

function drawFence(ctx, theme, geom) {
  const { x: cx, baseY: by, scale: s } = geom;
  const h = theme.house;
  const x0 = cx - 58 * s;
  const x1 = cx - 30 * s;
  for (let x = x0; x < x1; x += 8 * s) {
    px(ctx, x, by - 9 * s, 2, 10 * s, h.trim);
    px(ctx, x - 1, by - 10 * s, 4, 2, h.shade);
  }
  px(ctx, x0, by - 7 * s, x1 - x0, 2, h.shade);
  px(ctx, x0, by - 3 * s, x1 - x0, 2, h.trim);
}

function drawBushes(ctx, theme, geom) {
  const { x: cx, baseY: by, scale: s } = geom;
  const dark = mix(theme.ground.dark, theme.ground.base, 0.45);
  const light = mix(theme.ground.light, theme.ground.base, 0.4);
  const bushes = [
    [cx - 19 * s, by - 3 * s, 9 * s],
    [cx + 20 * s, by - 4 * s, 10 * s],
    [cx + 31 * s, by - 2 * s, 7 * s],
  ];
  for (const [x, y, r] of bushes) {
    disc(ctx, x, y, r, dark, 2);
    disc(ctx, x - 1, y - 1, r * 0.72, light, 2);
    px(ctx, x - r * 0.3, y - r * 0.45, 1, 1, theme.house.window);
  }
}

// --------------------------------------------------------------------- path

function drawPath(ctx, theme, geom) {
  const { x: cx, baseY: by, scale: s } = geom;
  const door = cx - 2 * s;
  const y0 = by + 1;
  const leftTop = door - 10 * s;
  const rightTop = door + 11 * s;
  const leftBottom = door - 42 * s;
  const rightBottom = door + 42 * s;
  const rnd = mulberry32(theme.seed + 8);

  for (let y = y0; y < SCENE_H; y += 2) {
    const k = (y - y0) / (SCENE_H - y0);
    const left = leftTop + (leftBottom - leftTop) * k;
    const right = rightTop + (rightBottom - rightTop) * k;
    ctx.fillStyle = mix(theme.ground.dirt, theme.ground.dark, k * 0.55);
    ctx.fillRect(Math.round(left), y, Math.max(1, Math.round(right - left)), 2);
  }

  // Stones.
  for (let i = 0; i < 30; i += 1) {
    const k = rnd();
    const y = y0 + k * (SCENE_H - y0);
    const spread = 8 * s + k * 22 * s;
    const x = door + (rnd() - 0.5) * spread * 2;
    const color = rnd() < 0.5 ? theme.ground.light : theme.ground.dark;
    px(ctx, x, y, 1 + Math.round(rnd() * 2), 1, rgba(color, 0.55));
  }
}

// ------------------------------------------------------------------- flowers

function drawFlowers(ctx, theme) {
  const rnd = mulberry32(theme.seed + 221);
  const palette = [
    theme.house.window,
    theme.wheel.accent,
    mix(theme.wheel.light, '#ffffff', 0.25),
    theme.ui.accent2,
  ];
  for (let i = 0; i < theme.flowers; i += 1) {
    const x = 6 + Math.floor(rnd() * (SCENE_W - 12));
    const y = 183 + Math.floor(rnd() * 26);
    if (x > 250 && x < 354 && y < 200) continue;
    const color = palette[Math.floor(rnd() * palette.length)];
    const sway = rnd() < 0.3 ? 1 : 0;
    px(ctx, x, y - 3, 1, 4, theme.ground.light);
    px(ctx, x - 1 + sway, y - 5, 2, 2, color);
    if (rnd() < 0.5) px(ctx, x + 1, y - 3, 1, 1, theme.ground.dark);
  }
}

// ----------------------------------------------------------------- foreground

function drawForeground(ctx, theme) {
  const topBase = 196;
  for (let x = 0; x < SCENE_W; x += 2) {
    const top =
      topBase -
      Math.sin(x * 0.09 + theme.seed) * 3 -
      Math.sin(x * 0.031 + theme.seed * 0.4) * 2;
    const y = Math.round(top);
    ctx.fillStyle = theme.ground.dark;
    ctx.fillRect(x, y, 2, SCENE_H - y);
    if (bayer(x / 2, 1) < 0.18) px(ctx, x, y, 2, 1, theme.ground.base);
  }

  const rnd = mulberry32(theme.seed + 11);
  for (let i = 0; i < 52; i += 1) {
    const x = Math.floor(rnd() * SCENE_W);
    const y = topBase - 2 + Math.floor(rnd() * 8);
    const h = 2 + Math.floor(rnd() * 6);
    px(ctx, x, y - h, 1, h, rnd() < 0.5 ? theme.ground.light : theme.ground.base);
  }
}

// -------------------------------------------------------------------- puddles

function buildPuddles(theme) {
  if (!theme.weather.rain) return [];
  const rnd = mulberry32(theme.seed + 404);
  const puddles = [];
  for (let i = 0; i < 5; i += 1) {
    const x = 28 + Math.floor(rnd() * (SCENE_W - 56));
    const y = 178 + Math.floor(rnd() * 18);
    if (x > 250 && y < 194) continue;
    puddles.push({ x, y, rx: 9 + Math.floor(rnd() * 17), ry: 2 + Math.floor(rnd() * 2) });
  }
  return puddles;
}

function drawPuddles(ctx, theme, puddles) {
  for (const p of puddles) {
    ellipse(ctx, p.x, p.y + 1, p.rx + 2, p.ry + 2, rgba(theme.ground.dark, 0.5), 1);
    ellipse(ctx, p.x, p.y, p.rx, p.ry, mix(theme.sky[2], theme.ground.dark, 0.5), 1);
    ellipse(ctx, p.x - 2, p.y - 1, Math.max(2, p.rx * 0.6), Math.max(1, p.ry - 1), rgba(theme.sky[theme.sky.length - 1], 0.35), 1);
    // Warm window reflection.
    px(ctx, p.x + 2, p.y, 3, 1, rgba(theme.house.glow, 0.25));
  }
}

// ---------------------------------------------------------------------- dais

function drawDais(ctx, theme, wheel) {
  const cx = wheel.cx;
  const base = 172;
  ellipse(ctx, cx, base + 4, 44, 7, rgba(theme.ground.dark, 0.7), 2);
  ellipse(ctx, cx, base, 41, 8, theme.dais.dark, 2);
  ellipse(ctx, cx, base - 2, 37, 7, theme.dais.stone, 2);
  ellipse(ctx, cx, base - 4, 32, 5, theme.dais.light, 2);
  ellipse(ctx, cx, base - 4, 22, 3, theme.dais.stone, 2);

  for (let i = 0; i < 26; i += 1) {
    const a = (i / 26) * TAU;
    const x = cx + Math.cos(a) * 35;
    const y = base - 2 + Math.sin(a) * 6.5;
    if (i % 2 === 0) px(ctx, x, y, 1, 1, rgba(theme.wheel.accent, 0.55));
    else if (i % 5 === 0) px(ctx, x, y, 1, 1, rgba(theme.wheel.light, 0.35));
  }

  // Moss.
  const rnd = mulberry32(theme.seed + 73);
  for (let i = 0; i < 18; i += 1) {
    const a = rnd() * TAU;
    const x = cx + Math.cos(a) * (30 + rnd() * 8);
    const y = base + Math.sin(a) * 5;
    px(ctx, x, y, 1, 1, rgba(theme.ground.light, 0.45));
  }
}

// ------------------------------------------------------------------- caches

function buildCache(theme, mode) {
  const sky = createCanvas(SCENE_W, SCENE_H);
  const skyCtx = sky.getContext('2d');
  drawSky(skyCtx, theme);

  const fg = createCanvas(SCENE_W, SCENE_H);
  const ctx = fg.getContext('2d');
  const geom = houseGeometry(mode);
  const wheel = mode === 'app' ? APP_WHEEL : null;

  drawMountains(ctx, theme);
  if (theme.weather.town) drawTown(ctx, theme);
  drawGround(ctx, theme);
  drawHills(ctx, theme);

  const puddles = buildPuddles(theme);
  if (puddles.length) {
    drawPuddles(ctx, theme, puddles);
  }

  drawPath(ctx, theme, geom);
  drawTrees(ctx, theme);
  const house = drawHouse(ctx, theme, geom);
  drawFence(ctx, theme, geom);
  drawBushes(ctx, theme, geom);
  if (wheel) drawDais(ctx, theme, wheel);
  drawForeground(ctx, theme);
  drawFlowers(ctx, theme);

  // Clouds & stars are geometry-only data, so they can live beside the cache.
  const clouds = buildClouds(theme);
  const stars = buildStars(theme);
  const rain = buildRain(theme);
  const fireflies = buildFireflies(theme);

  return {
    sky,
    fg,
    puddles,
    clouds,
    stars,
    rain,
    fireflies,
    house,
    wheel,
  };
}

function buildClouds(theme) {
  const rnd = mulberry32(theme.seed + 303);
  const clouds = [];
  for (let i = 0; i < theme.clouds.count; i += 1) {
    const scale = theme.clouds.scale * (0.72 + rnd() * 0.55);
    const runs = [];
    const puffs = 4 + Math.floor(rnd() * 4);
    for (let p = 0; p < puffs; p += 1) {
      const px0 = (p - (puffs - 1) / 2) * 8 * scale;
      const py0 = -rnd() * 4 * scale;
      const r = (4.5 + rnd() * 5.5) * scale;
      for (let y = -r; y <= r; y += 2) {
        const half = Math.sqrt(Math.max(0, r * r - y * y));
        if (half < 1) continue;
        runs.push([px0 - half, py0 + y, half * 2, 2]);
      }
    }
    clouds.push({
      baseX: rnd() * (SCENE_W + 110) - 55,
      baseY: theme.clouds.yMin + rnd() * (theme.clouds.yMax - theme.clouds.yMin),
      speed: theme.clouds.speed * (0.55 + rnd() * 0.9),
      runs,
    });
  }
  return clouds;
}

function buildStars(theme) {
  const rnd = mulberry32(theme.seed + 501);
  const stars = [];
  for (let i = 0; i < theme.stars.count; i += 1) {
    stars.push({
      x: Math.floor(rnd() * SCENE_W),
      y: Math.floor(rnd() * (theme.horizon - 12)),
      phase: rnd() * TAU,
      speed: 0.5 + rnd() * 1.8,
      size: rnd() > 0.86 ? 2 : 1,
    });
  }
  return stars;
}

function buildRain(theme) {
  if (!theme.weather.rain) return [];
  const rnd = mulberry32(theme.seed + 901);
  const drops = [];
  for (let i = 0; i < 82; i += 1) {
    drops.push({
      x: rnd() * SCENE_W,
      offset: rnd() * (SCENE_H + 20),
      speed: 110 + rnd() * 110,
      length: 2 + Math.floor(rnd() * 4),
      alpha: 0.22 + rnd() * 0.3,
    });
  }
  return drops;
}

function buildFireflies(theme) {
  const count = theme.weather.fireflies || 0;
  const rnd = mulberry32(theme.seed + 77);
  return Array.from({ length: count }, () => ({
    x: 12 + rnd() * (SCENE_W - 24),
    y: 148 + rnd() * 42,
    phase: rnd() * TAU,
    speed: 0.4 + rnd() * 0.9,
  }));
}

// ------------------------------------------------------------- dynamic layers

function drawStars(ctx, stars, theme, t, audio) {
  if (!stars.length) return;
  const treble = clamp(audio.treble || 0);
  for (const star of stars) {
    const twinkle = 0.35 + 0.65 * Math.abs(Math.sin(t * star.speed + star.phase + treble * 2.4));
    if (twinkle < 0.52 - treble * 0.22) continue;
    const color =
      twinkle > 0.9
        ? theme.wheel.accent
        : twinkle > 0.7
          ? mix(theme.wheel.light, '#ffffff', 0.45)
          : theme.wheel.light;
    px(ctx, star.x, star.y, star.size, star.size, rgba(color, 0.35 + twinkle * 0.65));
  }
}

function drawShootingStar(ctx, theme, t) {
  if (!theme.weather.shooting) return;
  const cycle = 13;
  const phase = t % cycle;
  if (phase > 0.85) return;
  const seed = hashString(`${theme.id}-${Math.floor(t / cycle)}`);
  const rnd = mulberry32(seed);
  const x0 = 70 + rnd() * 180;
  const y0 = 18 + rnd() * 46;
  const k = phase / 0.85;
  const x = x0 + k * 82;
  const y = y0 + k * 28;
  for (let i = 0; i < 18; i += 1) {
    const a = (i / 18) * 0.8;
    px(ctx, x - Math.cos(0.34) * i, y - Math.sin(0.34) * i, 1, 1, rgba(theme.wheel.light, a * 0.7));
  }
  px(ctx, x, y, 2, 2, theme.wheel.accent);
}

function drawCelestial(ctx, theme, t) {
  const body = theme.celestial;
  if (!body) return;
  const pulse = 1 + Math.sin(t * 0.7) * 0.02;
  const r = body.r * pulse;

  // Glow, drawn as ordered rings rather than blur.
  for (let ring = 6; ring >= 1; ring -= 1) {
    const rr = r + ring * 3;
    const alpha = (0.025 + (6 - ring) * 0.012) * body.alpha;
    for (let i = 0; i < 76; i += 1) {
      if (bayer(i, ring) < 0.5) continue;
      const a = (i / 76) * TAU;
      px(ctx, body.x + Math.cos(a) * rr, body.y + Math.sin(a) * rr, 2, 2, rgba(body.glow, alpha));
    }
  }

  disc(ctx, body.x, body.y, r, body.color, 2);

  if (body.type === 'sun') {
    // Subtle horizontal light bands.
    for (let i = 0; i < 5; i += 1) {
      const y = body.y - r + 3 + i * (r * 0.42);
      px(ctx, body.x - r + 1, y, r * 2 - 2, 1, rgba(body.glow, 0.18));
    }
    // A few short rays.
    for (let i = 0; i < 10; i += 1) {
      const a = (i / 10) * TAU + 0.2;
      const x0 = body.x + Math.cos(a) * (r + 4);
      const y0 = body.y + Math.sin(a) * (r + 4);
      const x1 = body.x + Math.cos(a) * (r + 8 + (i % 3) * 2);
      const y1 = body.y + Math.sin(a) * (r + 8 + (i % 3) * 2);
      line(ctx, x0, y0, x1, y1, 1, rgba(body.glow, 0.28));
    }
  } else {
    // Moon craters and a cool rim.
    px(ctx, body.x - 5, body.y - 4, 4, 3, rgba(mix(body.color, body.glow, 0.5), 0.55));
    px(ctx, body.x + 4, body.y + 2, 3, 2, rgba(mix(body.color, body.glow, 0.5), 0.4));
    px(ctx, body.x - 1, body.y + 7, 2, 2, rgba(mix(body.color, body.glow, 0.4), 0.4));
    for (let i = 0; i < 24; i += 1) {
      const a = (i / 24) * TAU;
      if (i % 2) continue;
      px(ctx, body.x + Math.cos(a) * (r + 1), body.y + Math.sin(a) * (r + 1), 1, 1, rgba(body.color, 0.4));
    }
  }
}

function drawClouds(ctx, clouds, theme, t) {
  for (const cloud of clouds) {
    const x = mod(cloud.baseX + t * cloud.speed * 4, SCENE_W + 120) - 60;
    const { baseY, runs } = cloud;
    for (const [rx, ry, w, h] of runs) {
      px(ctx, x + rx, baseY + ry + 1, w, h, rgba(theme.clouds.shade, 0.55));
    }
    for (const [rx, ry, w, h] of runs) {
      px(ctx, x + rx, baseY + ry, w, h, rgba(theme.clouds.color, 0.8));
    }
  }
}

function drawBirds(ctx, theme, t) {
  const count = theme.weather.birds || 0;
  if (!count) return;
  for (let i = 0; i < count; i += 1) {
    const x = mod(20 + i * 89 + t * (4 + i * 0.3), SCENE_W + 60) - 30;
    const y = 44 + (i % 3) * 14 + Math.sin(t * 0.5 + i * 2) * 3;
    const flap = Math.floor(t * 7 + i) % 2;
    const color = rgba(mix(theme.sky[1], theme.ground.dark, 0.55), 0.85);
    if (flap) {
      px(ctx, x - 1, y, 1, 1, color);
      px(ctx, x, y + 1, 1, 1, color);
      px(ctx, x + 1, y, 1, 1, color);
    } else {
      px(ctx, x - 1, y + 1, 1, 1, color);
      px(ctx, x, y, 1, 1, color);
      px(ctx, x + 1, y + 1, 1, 1, color);
    }
  }
}

function drawWindowGlow(ctx, theme, house, t, audio) {
  const pulse = 0.82 + 0.18 * Math.sin(t * 2.1) + clamp(audio.energy || 0) * 0.06;
  const strength = house.glowStrength * pulse;
  for (let w = 0; w < house.windows.length; w += 1) {
    const win = house.windows[w];
    for (let ring = 3; ring >= 1; ring -= 1) {
      const alpha = (0.04 + (3 - ring) * 0.02) * strength;
      ctx.fillStyle = rgba(theme.house.glow, alpha);
      ctx.fillRect(
        Math.round(win.x - ring * 3),
        Math.round(win.y - ring * 3),
        Math.round(win.w + ring * 6),
        Math.round(win.h + ring * 6)
      );
    }
    px(ctx, win.x, win.y, win.w, win.h, rgba(theme.house.window, 0.24 * strength));
  }

  // Warm spill on the porch.
  const g = house.geom;
  ellipse(
    ctx,
    g.x,
    g.baseY - 1,
    28 * g.scale,
    5 * g.scale,
    rgba(theme.house.glow, 0.055 * strength),
    2
  );
}

function drawSmoke(ctx, house, theme, t) {
  if (!house) return;
  const origin = house.chimney;
  for (let i = 0; i < 6; i += 1) {
    const age = (t * 0.16 + i / 6) % 1;
    const x = origin.x + Math.sin(age * 7 + i) * 4 + age * 10;
    const y = origin.y - age * 30;
    const r = 1 + age * 3;
    const alpha = 0.08 * (1 - age) * (theme.id === 'rainy' ? 1.2 : 0.8);
    disc(ctx, x, y, r, rgba(theme.clouds.color, alpha), 1);
  }
}

function drawFireflies(ctx, fireflies, theme, t, audio) {
  if (!fireflies.length) return;
  const treble = clamp(audio.treble || 0);
  for (const f of fireflies) {
    const x = f.x + Math.sin(t * f.speed + f.phase) * 7;
    const y = f.y + Math.cos(t * f.speed * 0.8 + f.phase) * 4;
    const glow = 0.25 + 0.75 * Math.abs(Math.sin(t * 1.6 + f.phase));
    if (glow < 0.45 - treble * 0.2) continue;
    px(ctx, x, y, 1, 1, rgba(theme.wheel.accent, glow));
    if (glow > 0.85) px(ctx, x - 2, y, 1, 1, rgba(theme.wheel.light, 0.5));
  }
}

function drawRain(ctx, rain, theme, t) {
  for (let i = 0; i < rain.length; i += 1) {
    const drop = rain[i];
    const raw = t * drop.speed + drop.offset;
    const y = mod(raw, SCENE_H + 24) - 12;
    const x = mod(drop.x + raw * 0.13, SCENE_W);
    px(ctx, x, y, 1, drop.length, rgba('#cfe6e8', drop.alpha));
    if (y > 180 && i % 4 === 0) {
      px(ctx, x - 1, y + drop.length, 3, 1, rgba('#d9eef0', 0.18));
    }
  }
}

function drawPuddleRipples(ctx, puddles, theme, t) {
  for (let i = 0; i < puddles.length; i += 1) {
    const p = puddles[i];
    const phase = (t * 0.6 + i * 0.27) % 1;
    const w = 3 + phase * p.rx * 0.6;
    px(ctx, p.x - w, p.y - 1, w * 2, 1, rgba(theme.sky[theme.sky.length - 1], 0.35 * (1 - phase)));
  }
}

function drawPedestalGlow(ctx, wheel, theme, audio) {
  const strength = 0.035 + clamp(audio.energy || 0) * 0.08;
  for (let y = wheel.cy + wheel.r; y < 171; y += 2) {
    const k = 1 - (y - (wheel.cy + wheel.r)) / 20;
    ctx.fillStyle = rgba(theme.wheel.accent, strength * k);
    ctx.fillRect(wheel.cx - 12 - k * 6, y, 24 + k * 12, 2);
  }
}

function drawFog(ctx, theme, t) {
  if (theme.id !== 'rainy' && theme.id !== 'evening') return;
  const alpha = theme.id === 'rainy' ? 0.055 : 0.03;
  for (let i = 0; i < 2; i += 1) {
    const y = theme.horizon - 5 + i * 7;
    const shift = Math.sin(t * 0.12 + i) * 8;
    ctx.fillStyle = rgba(theme.sky[theme.sky.length - 1], alpha);
    ctx.fillRect(0, y, SCENE_W, 5);
    ctx.fillRect(shift + 20, y + 3, 160, 3);
  }
}

// ------------------------------------------------------------------- render

function renderWorld(ctx, theme, cache, mode, t, audio, wheel) {
  ctx.clearRect(0, 0, SCENE_W, SCENE_H);
  ctx.drawImage(cache.sky, 0, 0);
  drawStars(ctx, cache.stars, theme, t, audio);
  drawShootingStar(ctx, theme, t);
  drawCelestial(ctx, theme, t);
  drawClouds(ctx, cache.clouds, theme, t);
  drawBirds(ctx, theme, t);
  ctx.drawImage(cache.fg, 0, 0);
  drawFog(ctx, theme, t);
  drawWindowGlow(ctx, theme, cache.house, t, audio);
  drawSmoke(ctx, cache.house, theme, t);
  if (mode === 'app' && cache.wheel) {
    drawPedestalGlow(ctx, cache.wheel, theme, audio);
    wheel.draw(ctx, cache.wheel, audio, theme.wheel, t);
  }
  drawFireflies(ctx, cache.fireflies, theme, t, audio);
  if (cache.puddles.length) {
    drawPuddleRipples(ctx, cache.puddles, theme, t);
    drawRain(ctx, cache.rain, theme, t);
  }
}

export class World {
  constructor() {
    this.canvas = createCanvas(SCENE_W, SCENE_H);
    this.ctx = this.canvas.getContext('2d', { alpha: false });
    this.bufferA = createCanvas(SCENE_W, SCENE_H);
    this.bufferB = createCanvas(SCENE_W, SCENE_H);
    this.ctxA = this.bufferA.getContext('2d', { alpha: false });
    this.ctxB = this.bufferB.getContext('2d', { alpha: false });
    for (const c of [this.ctx, this.ctxA, this.ctxB]) c.imageSmoothingEnabled = false;

    this.caches = new Map();
    this.theme = null;
    this.previous = null;
    this.mode = 'landing';
    this.time = 0;
    this.transition = 1;
    this.transitionDuration = 0.72;
    this.reducedMotion = false;
  }

  setMode(mode) {
    if (this.mode === mode) return;
    this.mode = mode;
    this.previous = null;
    this.transition = 1;
  }

  setTheme(theme, instant = false) {
    if (this.theme && this.theme.id === theme.id) return;
    if (!this.theme || instant || this.reducedMotion) {
      this.theme = theme;
      this.previous = null;
      this.transition = 1;
      return;
    }
    this.previous = this.theme;
    this.theme = theme;
    this.transition = 0;
  }

  update(dt) {
    // Ambient motion (clouds, rain, fireflies, shimmer) freezes when the user
    // prefers reduced motion. The wheel still answers live audio, which is the
    // point of the visualizer.
    if (!this.reducedMotion) this.time += dt;
    if (this.transition < 1) {
      this.transition = Math.min(1, this.transition + dt / this.transitionDuration);
      if (this.transition >= 1) this.previous = null;
    }
  }

  _cache(theme, mode) {
    const key = `${mode}:${theme.id}`;
    let cache = this.caches.get(key);
    if (!cache) {
      cache = buildCache(theme, mode);
      this.caches.set(key, cache);
    }
    return cache;
  }

  render(targetCtx, audio, wheel) {
    if (!this.theme) return;
    targetCtx.imageSmoothingEnabled = false;

    if (this.previous && this.transition < 1) {
      const prevCache = this._cache(this.previous, this.mode);
      const nextCache = this._cache(this.theme, this.mode);
      renderWorld(this.ctxA, this.previous, prevCache, this.mode, this.time, audio, wheel);
      renderWorld(this.ctxB, this.theme, nextCache, this.mode, this.time, audio, wheel);
      targetCtx.drawImage(this.bufferA, 0, 0);

      // 12px blocks + ordered dither make the theme change feel like a
      // palette swap in an old adventure game.
      const block = 12;
      for (let y = 0; y < SCENE_H; y += block) {
        for (let x = 0; x < SCENE_W; x += block) {
          const threshold = bayer(x / block, y / block);
          if (this.transition > 0.02 + threshold * 0.96) {
            targetCtx.drawImage(
              this.bufferB,
              x,
              y,
              Math.min(block, SCENE_W - x),
              Math.min(block, SCENE_H - y),
              x,
              y,
              Math.min(block, SCENE_W - x),
              Math.min(block, SCENE_H - y)
            );
          }
        }
      }
      return;
    }

    renderWorld(
      this.ctx,
      this.theme,
      this._cache(this.theme, this.mode),
      this.mode,
      this.time,
      audio,
      wheel
    );
    targetCtx.drawImage(this.canvas, 0, 0);
  }
}
