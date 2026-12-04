import test from 'node:test';
import assert from 'node:assert/strict';

Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: { languages: ['en-US'], language: 'en-US' },
});
globalThis.localStorage = {
  getItem: () => null,
  setItem: () => {},
};

const format = await import('../../viewer/format.js');
const i18n = await import('../../viewer/i18n.js');

test('distances switch to kilometres at one thousand metres', () => {
  i18n.setLang('en');
  assert.equal(format.formatDistance(999), '999 m');
  assert.equal(format.formatDistance(1000), '1.00 km');
});

test('durations preserve sub-minute seconds', () => {
  i18n.setLang('en');
  assert.equal(format.formatDuration(12), '12 s');
  assert.equal(format.formatDuration(65), '1 min 5 s');
});

test('split timers use stopwatch notation', () => {
  assert.equal(format.formatTimer(925), '15:25');
  assert.equal(format.formatTimer(26383, true), '7:19:43');
  assert.equal(format.formatTimer(3600), '1:00:00');
});

test('missing elevation is a dash rather than zero', () => {
  assert.equal(format.formatElevation(null), '\u2014');
});


test('imperial unit system converts distance, elevation, speed, and resets cleanly to metric', () => {
  i18n.setLang('en');
  format.setUnitSystem('imperial');
  try {
    assert.equal(format.isImperial(), true);
    assert.equal(format.formatDistance(100), '328 ft');
    assert.equal(format.formatDistance(1609.344), '1.00 mi');
    assert.equal(format.formatElevation(1000), '3,281 ft');
    assert.equal(format.formatSpeed(10), '22.4 mph');
    assert.ok(Math.abs(format.distanceStepMeters() - 1609.344) < 0.001);
  } finally {
    format.setUnitSystem('metric');
  }
  assert.equal(format.isImperial(), false);
  assert.equal(format.formatDistance(1000), '1.00 km');
  assert.equal(format.formatElevation(1000), '1,000 m');
  assert.equal(format.distanceStepMeters(), 1000);
});
