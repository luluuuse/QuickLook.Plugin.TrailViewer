import assert from 'node:assert/strict';
import test from 'node:test';
import { detectClimbs, summariseRange } from '../../viewer/climb-analysis.js';
import { analyse } from '../../viewer/profile.js';

test('detectClimbs finds sustained ClimbPro climbs and ignores small bumps', () => {
  const samples = [];
  for (let d = 0; d <= 3000; d += 25) {
    let ele = 100;
    if (d <= 400) ele = 100 + (d / 400) * 10; // small 10 m bump -> ignored
    else if (d <= 1400) ele = 110 + ((d - 400) / 1000) * 120; // 1 km, +120 m (12%) -> Climb #1
    else if (d <= 1800) ele = 230 - ((d - 1400) / 400) * 30; // descent -> ignored
    else if (d <= 2700) ele = 200 + ((d - 1800) / 900) * 90; // 900 m, +90 m (10%) -> Climb #2
    else ele = 290;
    samples.push({ along: d, ele });
  }

  const climbs = detectClimbs(samples);
  assert.equal(climbs.length, 2);
  assert.equal(climbs[0].index, 1);
  assert.ok(climbs[0].lengthMeters >= 800 && climbs[0].ascent >= 90);
  assert.ok(climbs[0].avgGrade >= 0.08 && climbs[0].maxGrade >= climbs[0].avgGrade);
  assert.equal(climbs[1].index, 2);
  assert.ok(climbs[1].ascent >= 70);
});

test('summariseRange computes distance, elevation gain, grade, duration, speed and HR', () => {
  const startMs = Date.parse('2026-11-20T08:00:00Z');
  const points = [];
  for (let i = 0; i <= 20; i += 1) {
    const along = i * 100;
    points.push({
      along,
      ele: 100 + i * 10, // +200 m over 2000 m = 10%
      time: new Date(startMs + i * 60_000), // 1200 s over 2000 m = 6.0 km/h
      heartRate: 140 + (i % 3) * 5,
      segmentIndex: 0,
    });
  }
  const stats = summariseRange(points, points, 500, 1500);
  assert.ok(stats);
  assert.equal(stats.distanceMeters, 1000);
  assert.equal(stats.ascent, 100);
  assert.equal(stats.descent, 0);
  assert.ok(Math.abs(stats.avgGrade - 0.1) < 1e-6);
  assert.equal(stats.durationSeconds, 600);
  assert.ok(Math.abs(stats.avgSpeedMps - 1000 / 600) < 1e-6);
  assert.ok(stats.avgHeartRate >= 140 && stats.avgHeartRate <= 150);
  assert.equal(summariseRange(points, points, 500, 500), null);
});

test('detectClimbs does not bridge or report fake climbs across elevation breaks', () => {
  const samples = [];
  for (let d = 0; d <= 500; d += 25) {
    samples.push({ along: d, ele: 1000, segmentIndex: 0 });
  }
  for (let d = 500; d <= 1000; d += 25) {
    samples.push({ along: d, ele: 2200, segmentIndex: 1 });
  }
  assert.deepEqual(detectClimbs(samples), []);
});

test('summariseRange computes speed from timed moving distance across half-timed and resting ranges', () => {
  // Half-timed, half-untimed 1000 m range: first 500 m timed at 1.0 m/s (500 s), second 500 m untimed.
  const halfTimed = [
    { along: 0, ele: 100, time: new Date('2026-01-01T09:00:00Z'), segmentIndex: 0 },
    { along: 500, ele: 100, time: new Date('2026-01-01T09:08:20Z'), segmentIndex: 0 },
    { along: 1000, ele: 100, time: undefined, segmentIndex: 0 },
  ];
  const halfStats = summariseRange(halfTimed, halfTimed, 0, 1000);
  assert.ok(halfStats);
  assert.equal(halfStats.durationSeconds, 500);
  assert.ok(Math.abs(halfStats.avgSpeedMps - 1.0) < 0.05,
    `expected ~1.0 m/s for timed half, got ${halfStats.avgSpeedMps}`);

  // Range containing a 20-minute stationary rest (1200 s over 2 m) + 500 m walking at 1.0 m/s (500 s).
  const withRest = [
    { along: 0, ele: 100, time: new Date('2026-01-01T09:00:00Z'), segmentIndex: 0 },
    { along: 250, ele: 100, time: new Date('2026-01-01T09:04:10Z'), segmentIndex: 0 },
    { along: 252, ele: 100, time: new Date('2026-01-01T09:24:10Z'), segmentIndex: 0 },
    { along: 502, ele: 100, time: new Date('2026-01-01T09:28:20Z'), segmentIndex: 0 },
  ];
  const restStats = summariseRange(withRest, withRest, 0, 502);
  assert.ok(restStats);
  assert.equal(restStats.durationSeconds, 1700);
  assert.ok(Math.abs(restStats.avgSpeedMps - 1.0) < 0.05,
    `expected ~1.0 m/s moving speed excluding 20m rest, got ${restStats.avgSpeedMps}`);
});

test('detectClimbs with precomputed cells preserves exact climb bounds on touching multi-segment breaks', () => {
  const pts = [];
  for (let d = 0; d <= 1000; d += 10) {
    pts.push({ along: d, ele: 100, segmentIndex: 0 });
  }
  // Exact 400m climb at 10% (+40m) starting at the touching segment boundary (along = 1000).
  for (let d = 0; d <= 400; d += 10) {
    pts.push({ along: 1000 + d, ele: 200 + d * 0.1, segmentIndex: 1 });
  }
  const analysed = analyse(pts);
  assert.equal(analysed.segments.length, 2);
  const withoutCells = detectClimbs(analysed.samples, null);
  const withCells = detectClimbs(analysed.samples, analysed.cells, { segments: analysed.segments });
  assert.equal(withCells.length, 1);
  assert.equal(withCells[0].fromMeters, withoutCells[0].fromMeters);
  assert.equal(withCells[0].toMeters, withoutCells[0].toMeters);
  assert.equal(withCells[0].lengthMeters, withoutCells[0].lengthMeters);
  assert.equal(withCells[0].ascent, withoutCells[0].ascent);
});
