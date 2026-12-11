import sunrise from './sunrise.js';
import sunset from './sunset.js';
import moon from './moon.js';
import evening from './evening.js';
import rainy from './rainy.js';

export const THEMES = [sunrise, sunset, moon, evening, rainy];

export const THEME_BY_ID = Object.fromEntries(
  THEMES.map((theme) => [theme.id, theme])
);

export const DEFAULT_THEME = 'sunset';

export function themeById(id) {
  return THEME_BY_ID[id] || THEME_BY_ID[DEFAULT_THEME];
}

export function themeByKey(key) {
  return THEMES.find((theme) => theme.key === String(key)) || null;
}
