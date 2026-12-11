// Front-end unit tests for pure data and maths. Run with:
//
//     node --test tests/
//
// Modules that need a DOM or canvas are verified separately in the browser.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  THEMES,
  DEFAULT_THEME,
  themeById,
  themeByKey,
} from '../frontend/src/themes/index.js';
import {
  TAU,
  clamp,
  hashString,
  mulberry32,
  hexToRgb,
  bayer,
} from '../frontend/src/pixel.js';

const WHEEL_KEYS = ['bg', 'deep', 'mid', 'light', 'accent'];

test('exactly five themes in number-key order', () => {
  assert.equal(THEMES.length, 5);
  assert.deepEqual(
    THEMES.map((theme) => theme.id),
    ['sunrise', 'sunset', 'moon', 'evening', 'rainy']
  );
  assert.deepEqual(
    THEMES.map((theme) => theme.key),
    ['1', '2', '3', '4', '5']
  );
});

test('theme lookups are safe', () => {
  assert.equal(DEFAULT_THEME, 'sunset');
  assert.equal(themeById('moon').id, 'moon');
  assert.equal(themeById('nope').id, DEFAULT_THEME);
  assert.equal(themeByKey('5').id, 'rainy');
  assert.equal(themeByKey('9'), null);
});

test('every theme defines the full scene contract', () => {
  for (const theme of THEMES) {
    assert.equal(typeof theme.name, 'string');
    assert.ok(Array.isArray(theme.sky) && theme.sky.length >= 4, theme.id);
    assert.ok(theme.horizon > 0 && theme.horizon < 216, theme.id);
    assert.ok(
      theme.celestial === null ||
        (theme.celestial && typeof theme.celestial.type === 'string'),
      theme.id
    );
    assert.ok(theme.clouds && theme.clouds.count >= 0, theme.id);
    assert.ok(Array.isArray(theme.mountains), theme.id);
    assert.ok(theme.house && theme.house.body, theme.id);
    assert.ok(theme.ground && theme.ground.base, theme.id);
    assert.ok(theme.weather && typeof theme.weather.rain === 'number', theme.id);
    for (const key of ['accent', 'accent2', 'ink', 'panel', 'line']) {
      assert.match(theme.ui[key], /^#[0-9a-f]{6}$/i, `${theme.id} ui.${key}`);
    }
    for (const key of WHEEL_KEYS) {
      assert.match(theme.wheel[key], /^#[0-9a-f]{6}$/i, `${theme.id} wheel.${key}`);
    }
  }
});

test('theme ids and wheel palettes are unique', () => {
  assert.equal(new Set(THEMES.map((theme) => theme.id)).size, THEMES.length);
  const signatures = THEMES.map((theme) => WHEEL_KEYS.map((k) => theme.wheel[k]).join('|'));
  assert.equal(new Set(signatures).size, THEMES.length);
});

test('pixel helpers behave', () => {
  assert.equal(clamp(2), 1);
  assert.equal(clamp(-1), 0);
  assert.equal(clamp(0.4, 0, 1), 0.4);
  assert.ok(Math.abs(TAU - Math.PI * 2) < 1e-12);

  assert.equal(hashString('pixelwave'), hashString('pixelwave'));
  assert.notEqual(hashString('a'), hashString('b'));

  const random = mulberry32(42);
  for (let i = 0; i < 100; i += 1) {
    const value = random();
    assert.ok(value >= 0 && value < 1);
  }

  assert.deepEqual(hexToRgb('#ff8800'), [255, 136, 0]);
  assert.deepEqual(hexToRgb('abc'), [170, 187, 204]);

  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 8; x += 1) {
      const threshold = bayer(x, y);
      assert.ok(threshold >= 0 && threshold <= 1);
    }
  }
});
