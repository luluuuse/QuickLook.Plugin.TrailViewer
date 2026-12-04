import test from 'node:test';
import assert from 'node:assert/strict';
import { computeSunTimes, formatSunClock } from '../../viewer/sun-times.js';

function utcMinutesOfDay(date) {
  return date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60;
}

function localMinutesOfDay(date, utcOffsetHours) {
  const total = utcMinutesOfDay(date) + utcOffsetHours * 60;
  return ((total % 1440) + 1440) % 1440;
}

function assertMinutesNear(actual, expectedHHMM, toleranceMin, label) {
  const [h, m] = expectedHHMM.split(':').map(Number);
  const expected = h * 60 + m;
  const diff = Math.abs(actual - expected);
  assert.ok(diff <= toleranceMin, `${label}: expected ~${expectedHHMM}, got ${Math.floor(actual / 60)}:${String(Math.round(actual % 60)).padStart(2, '0')} (diff=${diff.toFixed(1)}m)`);
}

test('computeSunTimes matches equinox & solstices in Beijing, Lhasa, and Zurich within 3 minutes', () => {
  // Beijing (39.9042, 116.4074, UTC+8)
  const bjSpring = computeSunTimes(39.9042, 116.4074, new Date(2026, 2, 20));
  assert.equal(bjSpring.polarState, null);
  assertMinutesNear(localMinutesOfDay(bjSpring.sunrise, 8), '06:18', 3, 'Beijing equinox sunrise');
  assertMinutesNear(localMinutesOfDay(bjSpring.sunset, 8), '18:26', 3, 'Beijing equinox sunset');
  assert.ok(bjSpring.civilDusk.getTime() > bjSpring.sunset.getTime());

  const bjSummer = computeSunTimes(39.9042, 116.4074, new Date(2026, 5, 21));
  assertMinutesNear(localMinutesOfDay(bjSummer.sunrise, 8), '04:45', 3, 'Beijing summer sunrise');
  assertMinutesNear(localMinutesOfDay(bjSummer.sunset, 8), '19:46', 3, 'Beijing summer sunset');

  const bjWinter = computeSunTimes(39.9042, 116.4074, new Date(2026, 11, 21));
  assertMinutesNear(localMinutesOfDay(bjWinter.sunrise, 8), '07:33', 3, 'Beijing winter sunrise');
  assertMinutesNear(localMinutesOfDay(bjWinter.sunset, 8), '16:53', 3, 'Beijing winter sunset');

  // Lhasa (29.6500, 91.1000, UTC+8)
  const lhasaSpring = computeSunTimes(29.65, 91.1, new Date(2026, 2, 20));
  assertMinutesNear(localMinutesOfDay(lhasaSpring.sunrise, 8), '07:59', 3, 'Lhasa equinox sunrise');
  assertMinutesNear(localMinutesOfDay(lhasaSpring.sunset, 8), '20:07', 3, 'Lhasa equinox sunset');

  // Zurich (47.3769, 8.5417, UTC+1 in March, UTC+2 in June)
  const zhSpring = computeSunTimes(47.3769, 8.5417, new Date(2026, 2, 20));
  assertMinutesNear(localMinutesOfDay(zhSpring.sunrise, 1), '06:29', 3, 'Zurich equinox sunrise');
  assertMinutesNear(localMinutesOfDay(zhSpring.sunset, 1), '18:38', 3, 'Zurich equinox sunset');

  const zhSummer = computeSunTimes(47.3769, 8.5417, new Date(2026, 5, 21));
  assertMinutesNear(localMinutesOfDay(zhSummer.sunrise, 2), '05:29', 3, 'Zurich summer sunrise');
  assertMinutesNear(localMinutesOfDay(zhSummer.sunset, 2), '21:26', 3, 'Zurich summer sunset');
});

test('computeSunTimes handles polar day and polar night safely without NaN', () => {
  // Svalbard (78.2232, 15.6267)
  const polarDay = computeSunTimes(78.2232, 15.6267, new Date(2026, 5, 21));
  assert.equal(polarDay.polarState, 'polar-day');
  assert.equal(polarDay.sunrise, null);
  assert.equal(polarDay.sunset, null);
  assert.equal(polarDay.civilDusk, null);

  const polarNight = computeSunTimes(78.2232, 15.6267, new Date(2026, 11, 21));
  assert.equal(polarNight.polarState, 'polar-night');
  assert.equal(polarNight.sunrise, null);
  assert.equal(polarNight.sunset, null);
  assert.equal(polarNight.civilDusk, null);

  assert.equal(formatSunClock(null), '—');
});
