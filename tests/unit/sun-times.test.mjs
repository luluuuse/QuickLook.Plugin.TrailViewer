import test from 'node:test';
import assert from 'node:assert/strict';
import { analyseSolarProfile, computeSunTimes, formatSunClock, formatSunTzLabel } from '../../viewer/sun-times.js';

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

test('analyseSolarProfile returns null without timestamps and stays quiet on daytime-only routes', () => {
  const noTime = [
    { lat: 39.9, lon: 116.4, along: 0 },
    { lat: 39.91, lon: 116.4, along: 1000 },
  ];
  assert.equal(analyseSolarProfile(noTime, 1000), null);

  // Beijing spring noon: 10:00 -> 14:00 UTC+8 (02:00 -> 06:00 UTC)
  const daytime = [
    { lat: 39.9, lon: 116.4, along: 0, time: new Date('2026-03-20T02:00:00Z') },
    { lat: 39.95, lon: 116.4, along: 5000, time: new Date('2026-03-20T04:00:00Z') },
    { lat: 40.0, lon: 116.4, along: 10000, time: new Date('2026-03-20T06:00:00Z') },
  ];
  const dayResult = analyseSolarProfile(daytime, 10000);
  assert.ok(dayResult);
  assert.equal(dayResult.hasNonDay, false);
  assert.equal(dayResult.events.length, 0);
  assert.equal(dayResult.spans.length, 1);
  assert.equal(dayResult.spans[0].phase, 'day');
});

test('analyseSolarProfile detects dawn, sunrise, sunset, and dusk transitions across a full-day route', () => {
  // Beijing equinox: 04:30 -> 20:00 UTC+8 (2026-03-19T20:30Z -> 2026-03-20T12:00Z)
  const startMs = Date.parse('2026-03-19T20:30:00Z');
  const totalDist = 20000;
  const pts = Array.from({ length: 32 }, (_, i) => ({
    lat: 39.9 + i * 0.004,
    lon: 116.4,
    along: (totalDist * i) / 31,
    time: new Date(startMs + i * 30 * 60000),
  }));

  const solar = analyseSolarProfile(pts, totalDist);
  assert.ok(solar);
  assert.equal(solar.hasNonDay, true);
  assert.deepEqual(solar.events.map((e) => e.kind), ['dawn', 'sunrise', 'sunset', 'dusk']);
  assert.deepEqual(solar.spans.map((s) => s.phase), ['night', 'dawn', 'day', 'dusk', 'night']);
  assert.ok(solar.events[0].ratio < solar.events[1].ratio);
  assert.ok(solar.events[1].ratio < solar.events[2].ratio);
  assert.ok(solar.events[2].ratio < solar.events[3].ratio);

  const preDawn = solar.describePoint(pts[0]);
  assert.equal(preDawn.phase, 'night');
  assert.ok(preDawn.untilDawnMin > 0);

  const afternoon = solar.describePoint(pts[24]);
  assert.equal(afternoon.phase, 'day');
  assert.ok(afternoon.untilDuskMin > 0);
});

test('analyseSolarProfile stays accurate for Western Hemisphere routes regardless of host timezone', () => {
  // Glacier National Park, Montana (48.75, -113.72, MDT = UTC-6):
  // Local 08:23 -> 15:58 on 2025-08-09 = 2025-08-09T14:23Z -> 2025-08-09T21:58Z
  // (Which is 22:23 -> 05:58 next day in Beijing UTC+8, crossing host midnight!)
  const startMs = Date.parse('2025-08-09T14:23:00Z');
  const totalDist = 22470;
  const glacierDay = Array.from({ length: 16 }, (_, i) => ({
    lat: 48.75 + i * 0.005,
    lon: -113.72 - i * 0.005,
    along: (totalDist * i) / 15,
    time: new Date(startMs + i * 30 * 60000),
  }));

  const daySolar = analyseSolarProfile(glacierDay, totalDist);
  assert.ok(daySolar);
  assert.equal(daySolar.hasNonDay, false, 'daytime Montana hike must never be misclassified as night');
  assert.equal(daySolar.events.length, 0);
  assert.equal(daySolar.spans.length, 1);
  assert.equal(daySolar.spans[0].phase, 'day');
  assert.equal(daySolar.describePoint(glacierDay[4]).phase, 'day');

  // Same location hiking across local sunset & civil dusk (19:30 -> 22:30 MDT = 01:30 -> 04:30 UTC next day)
  const duskStartMs = Date.parse('2025-08-10T01:30:00Z');
  const glacierDusk = Array.from({ length: 13 }, (_, i) => ({
    lat: 48.75 + i * 0.004,
    lon: -113.72,
    along: (12000 * i) / 12,
    time: new Date(duskStartMs + i * 15 * 60000),
  }));
  const duskSolar = analyseSolarProfile(glacierDusk, 12000);
  assert.ok(duskSolar);
  assert.equal(duskSolar.hasNonDay, true);
  assert.deepEqual(duskSolar.events.map((e) => e.kind), ['sunset', 'dusk']);
  assert.deepEqual(duskSolar.spans.map((s) => s.phase), ['day', 'dusk', 'night']);
});

test('western China coordinates format sunrise/sunset in Beijing Time (UTC+8)', () => {
  const refDate = new Date('2026-03-20T04:00:00Z');
  const spots = [
    { name: 'Western Sichuan', lat: 31.1, lon: 102.9, expectedRise: '07:12' },
    { name: 'Lhasa', lat: 29.65, lon: 91.1, expectedRise: '07:59' },
    { name: 'Xinjiang Wusun', lat: 42.8, lon: 81.2, expectedRise: '08:38' },
  ];

  for (const spot of spots) {
    const times = computeSunTimes(spot.lat, spot.lon, refDate);
    assert.ok(times.sunrise, `${spot.name} sunrise should exist`);
    const clock = formatSunClock(times.sunrise, spot.lon, spot.lat);
    const [hh, mm] = clock.split(':').map(Number);
    assertMinutesNear(hh * 60 + mm, spot.expectedRise, 4, `${spot.name} Beijing-time sunrise`);
    const hostTzHours = Math.round(-refDate.getTimezoneOffset() / 60);
    assert.equal(
      formatSunTzLabel(spot.lon, refDate, spot.lat),
      hostTzHours === 8 ? '' : 'UTC+8',
      `${spot.name} timezone label should resolve to UTC+8`,
    );
  }
});

test('analyseSolarProfile stays fast and accurate on dense 30000-point timed tracks', () => {
  const n = 30000;
  const startMs = Date.UTC(2026, 0, 1, 0, 0, 0);
  const points = Array.from({ length: n }, (_, i) => {
    const a = (2 * Math.PI * i) / n;
    return {
      lat: 46.5 + 0.05 * Math.sin(a),
      lon: 8 + 0.07 * Math.cos(a),
      along: i * 1.2,
      time: new Date(startMs + i * 1000),
    };
  });
  const started = performance.now();
  const profile = analyseSolarProfile(points, (n - 1) * 1.2);
  const elapsedMs = performance.now() - started;
  assert.ok(profile, 'should return solar profile');
  assert.equal(profile.hasNonDay, true);
  assert.deepEqual(profile.events.map((e) => e.kind), ['dawn', 'sunrise']);
  assert.deepEqual(profile.spans.map((s) => s.phase), ['night', 'dawn', 'day']);
  assert.ok(elapsedMs < 150, `30k solar analysis took ${elapsedMs.toFixed(1)}ms (expected < 150ms)`);
});
