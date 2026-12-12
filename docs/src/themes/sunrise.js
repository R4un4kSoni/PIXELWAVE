// Sunrise — first light over the valley.
// Soft morning blue at the top, warm peach at the horizon, green hills and a
// cottage with a still-dim window.

export default {
  id: 'sunrise',
  name: 'Sunrise',
  key: '1',
  blurb: 'first light over the valley',
  seed: 101,
  ui: {
    accent: '#ffd27a',
    accent2: '#8fc7a4',
    ink: '#fff1cf',
    panel: '#14100f',
    line: '#47392b',
  },
  sky: ['#405d86', '#7590a8', '#cba08f', '#f4c28b', '#ffe3ae'],
  horizon: 132,
  celestial: {
    type: 'sun',
    x: 300,
    y: 100,
    r: 19,
    color: '#fff0b8',
    glow: '#ffc873',
    alpha: 0.92,
  },
  clouds: {
    count: 5,
    color: '#ffe0cd',
    shade: '#d9a49b',
    speed: 1.1,
    yMin: 28,
    yMax: 94,
    scale: 0.9,
  },
  stars: { count: 0 },
  mountains: [
    {
      color: '#8994a8',
      shade: '#6d788e',
      snow: '#e7edf1',
      peaks: [
        [0, 132], [26, 103], [54, 124], [92, 88], [128, 121],
        [168, 96], [204, 125], [244, 101], [282, 119], [320, 95],
        [354, 121], [384, 132],
      ],
    },
    {
      color: '#5d6b80',
      shade: '#4a566a',
      peaks: [
        [0, 132], [40, 114], [78, 127], [118, 104], [154, 129],
        [196, 111], [238, 130], [280, 109], [322, 129], [360, 113],
        [384, 132],
      ],
    },
  ],
  hills: [
    { color: '#3f6b55', light: '#5f8f66', y: 140, amp: 5, freq: 1.0 },
    { color: '#2c5244', light: '#477659', y: 154, amp: 9, freq: 1.6 },
  ],
  ground: {
    base: '#2a4a3a',
    light: '#4c7852',
    dark: '#1c3329',
    dirt: '#7a6044',
  },
  trees: { color: '#22483a', dark: '#18362c', count: 14 },
  house: {
    body: '#e6cfa9',
    shade: '#c3a17d',
    roof: '#b45a4f',
    roofDark: '#8a3e3b',
    window: '#ffe3a3',
    glow: '#ffcf7a',
    door: '#7b5138',
    trim: '#7b5c42',
  },
  wheel: {
    bg: '#3a4f66',
    deep: '#665166',
    mid: '#d58a72',
    light: '#f6c78f',
    accent: '#fff1b8',
  },
  dais: { stone: '#6d7166', light: '#8d9081', dark: '#4a4e47' },
  weather: { rain: 0, fireflies: 0, birds: 4, town: false, shooting: false },
  flowers: 22,
};
