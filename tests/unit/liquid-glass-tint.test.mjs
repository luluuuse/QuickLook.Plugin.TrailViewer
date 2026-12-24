import test from 'node:test';
import assert from 'node:assert/strict';

import {
  GLASS_TINT_DEFAULT,
  GLASS_TINT_MAX,
  GLASS_TINT_MIN,
  formatGlassTint,
  getGlassTint,
  initTheme,
  normalizeGlassTint,
  setGlassTint,
  syncGlassTint,
} from '../../viewer/theme.js';

function createMockDom(initialTone = 'dark') {
  const props = new Map();
  const classes = new Set();
  const root = {
    dataset: { mapTone: initialTone },
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
    },
    style: {
      setProperty: (k, v) => props.set(k, v),
      getPropertyValue: (k) => props.get(k) || '',
    },
  };
  return { documentElement: root, props };
}

test('normalizeGlassTint clamps to [0, 1.5] and rejects non-numeric inputs', () => {
  assert.equal(normalizeGlassTint(null), null);
  assert.equal(normalizeGlassTint(undefined), null);
  assert.equal(normalizeGlassTint(''), null);
  assert.equal(normalizeGlassTint('abc'), null);
  assert.equal(normalizeGlassTint(Number.NaN), null);
  assert.equal(normalizeGlassTint(-0.5), GLASS_TINT_MIN);
  assert.equal(normalizeGlassTint(0), 0);
  assert.equal(normalizeGlassTint(1), GLASS_TINT_DEFAULT);
  assert.equal(normalizeGlassTint('1.236'), 1.24);
  assert.equal(normalizeGlassTint(2.8), GLASS_TINT_MAX);
  assert.equal(formatGlassTint(0.75), '0.75');
  assert.equal(formatGlassTint(1), '1');
});

test('glassTintLight and glassTintDark persist independently and glide on mapTone change', () => {
  const prevDoc = globalThis.document;
  const mock = createMockDom('dark');
  globalThis.document = /** @type {any} */ ({ documentElement: mock.documentElement });
  try {
    const params = new URLSearchParams({
      theme: 'ios',
      glassTintLight: '0.65',
      glassTintDark: '1.35',
    });
    initTheme(params);
    assert.equal(getGlassTint('light'), 0.65);
    assert.equal(getGlassTint('dark'), 1.35);
    assert.equal(mock.props.get('--lg-tint-scale'), '1.35');

    mock.documentElement.dataset.mapTone = 'light';
    syncGlassTint('light');
    assert.equal(mock.props.get('--lg-tint-scale'), '0.65');

    assert.equal(setGlassTint('light', 0.25, { remember: false }), true);
    assert.equal(getGlassTint('light'), 0.25);
    assert.equal(getGlassTint('dark'), 1.35);
    assert.equal(mock.props.get('--lg-tint-scale'), '0.25');

    assert.equal(setGlassTint('dark', 0, { remember: false }), true);
    assert.equal(getGlassTint('dark'), 0);
    // Active tone is still light, so light value stays active until mapTone flips back to dark.
    assert.equal(mock.props.get('--lg-tint-scale'), '0.25');

    mock.documentElement.dataset.mapTone = 'dark';
    syncGlassTint('dark');
    assert.equal(mock.props.get('--lg-tint-scale'), '0');
  } finally {
    globalThis.document = prevDoc;
  }
});
