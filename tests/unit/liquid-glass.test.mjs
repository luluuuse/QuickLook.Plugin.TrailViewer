import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildDisplacementPixels,
  computeChromaticScales,
  computeRimOffset,
  computeRimWidth,
} from '../../viewer/liquid-glass.js';

test('computeRimWidth clamps between 4px and 38px based on shortSide / 4', () => {
  assert.equal(computeRimWidth(20, 20), 5);
  assert.equal(computeRimWidth(10, 10), 4);
  assert.equal(computeRimWidth(280, 80), 20);
  assert.equal(computeRimWidth(400, 300), 38);
});

test('computeRimOffset is strongest at edge and eases to 0 at rim inner edge', () => {
  const rim = 25;
  assert.equal(Number(computeRimOffset(0, rim).toFixed(2)), 25);
  assert.ok(computeRimOffset(5, rim) > computeRimOffset(15, rim));
  assert.ok(computeRimOffset(15, rim) > 0);
  assert.equal(computeRimOffset(rim, rim), 0);
  assert.equal(computeRimOffset(rim + 10, rim), 0);
});

test('computeChromaticScales splits red +12% and blue -12% around 2 * maxOffset', () => {
  const scales = computeChromaticScales(20, 0.12);
  assert.equal(scales.green, 40);
  assert.equal(scales.red, 44.8);
  assert.equal(scales.blue, 35.2);
});

test('buildDisplacementPixels bends only the rim and keeps the center flat at 128', () => {
  const w = 64;
  const h = 64;
  const rim = 12;
  const pixels = buildDisplacementPixels(w, h, 10, rim);
  // Center pixel (32, 32) must be completely neutral (128, 128, 128, 255).
  const centerIdx = (32 * w + 32) * 4;
  assert.equal(pixels[centerIdx], 128);
  assert.equal(pixels[centerIdx + 1], 128);
  assert.equal(pixels[centerIdx + 2], 128);
  assert.equal(pixels[centerIdx + 3], 255);

  // Left rim edge (0, 32) bends inward (+X => R > 128, G ~= 128).
  const leftIdx = (32 * w + 0) * 4;
  assert.ok(pixels[leftIdx] > 200, `expected strong +X bend at left edge, got ${pixels[leftIdx]}`);
  assert.equal(pixels[leftIdx + 1], 128);

  // Top rim edge (32, 0) bends inward (+Y => G > 128, R ~= 128).
  const topIdx = (0 * w + 32) * 4;
  assert.equal(pixels[topIdx], 128);
  assert.ok(pixels[topIdx + 1] > 200, `expected strong +Y bend at top edge, got ${pixels[topIdx + 1]}`);
});
