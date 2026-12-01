import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import test from 'node:test';

import { analyseSplits } from '../../viewer/split-analysis.js';
import { computeRobustBarScale } from '../../viewer/split-view.js';

const START = new Date('2026-01-01T09:00:00Z');

function at(seconds) {
  return new Date(START.getTime() + seconds * 1000);
}

function point(lat, seconds, extra = {}) {
  return { lat, lon: 0, time: seconds === null ? undefined : at(seconds), ...extra };
}

test('splits cut a timed route at whole kilometres and keep the final remainder', () => {
  const points = Array.from({ length: 7 }, (_, index) => point(
    index * 0.0045,
    index * 120,
    { ele: 100 + index * 10, heartRate: 110 + index },
  ));
  const data = analyseSplits({ tracks: [{ segments: [points] }] });

  assert.equal(data.splits.length, 4);
  assert.ok(data.splits.slice(0, 3).every((split) => Math.abs(split.distanceMeters - 1000) < 1e-6));
  assert.ok(data.splits[3].distanceMeters > 0 && data.splits[3].distanceMeters < 1000);
  assert.ok(Math.abs(data.splits.reduce((sum, split) => sum + split.distanceMeters, 0)
    - data.totalDistanceMeters) < 1e-6);
  assert.equal(data.splits[0].elapsedSeconds > 0, true);
  assert.equal(data.splits[0].averageSpeedMps > 0, true);
  assert.equal(data.splits.at(-1).cumulativeSeconds, 720);
  assert.equal(data.totalTimeSeconds, 720);
  assert.ok(data.movingTimeSeconds > 700);
  assert.equal(data.hasHeartRate, true);
  assert.equal(data.splits[0].averageHeartRate, 110.5);
  assert.ok(data.splits[0].ascentMeters > 0);
  assert.ok(data.fastestIndex >= 1 && data.fastestIndex <= data.splits.length);
});

test('stationary time stays in elapsed time but is excluded from moving speed', () => {
  const points = [
    point(0, 0),
    point(0.002, 50),
    point(0.002, 300),
    point(0.00675, 350),
  ];
  const data = analyseSplits({ tracks: [{ segments: [points] }] });
  const split = data.splits[0];

  assert.equal(split.elapsedSeconds, 350);
  assert.equal(split.movingSeconds, 100);
  assert.ok(Math.abs(split.averageSpeedMps - split.distanceMeters / 100) < 1e-9);
  assert.equal(data.totalTimeSeconds, 350);
  assert.equal(data.movingTimeSeconds, 100);
});

test('a recorded global pause total keeps per-split moving time from real timestamps', () => {
  const points = [
    point(0, 0),
    point(0.002, 50),
    point(0.002, 300),
    point(0.00675, 350),
  ];
  const data = analyseSplits(
    { tracks: [{ segments: [points] }] },
    {
      movingTimeSource: 'metadata',
      durationSeconds: 350,
      movingDurationSeconds: 200,
    },
  );

  assert.equal(data.splits[0].elapsedSeconds, 350);
  assert.equal(data.splits[0].movingSeconds, 100);
  assert.equal(data.movingTimeSeconds, 200);
});

test('a new recorded segment resets movement without counting its boundary as stopped time', () => {
  const points = [
    [point(0, 0), point(0.001, 10)],
    [point(0.001, 20), point(0.00107, 120)],
  ];
  const data = analyseSplits({ tracks: [{ segments: points }] });
  const split = data.splits[0];

  assert.equal(split.elapsedSeconds, 120);
  assert.equal(split.movingSeconds, 10);
  assert.equal(data.totalTimeSeconds, 120);
  assert.equal(data.movingTimeSeconds, 10);
});

test('a route without timestamps yields no displayable split table but keeps distance rows', () => {
  const points = [point(0, null), point(0.0045, null), point(0.009, null)];
  const data = analyseSplits({ tracks: [{ segments: [points] }] });

  assert.ok(data.totalDistanceMeters > 0);
  assert.ok(data.splits.length >= 1);
  assert.ok(data.splits.every((split) => split.elapsedSeconds === null && split.averageSpeedMps === null));
});

test('a 3,300-kilometre route completes without a split-by-interval quadratic scan', () => {
  const points = Array.from({ length: 30001 }, (_, index) => point(
    index * 0.0009,
    index * 10,
    { ele: 100 + index % 20 },
  ));
  const started = performance.now();
  const data = analyseSplits({ tracks: [{ segments: [points] }] });
  const elapsed = performance.now() - started;

  assert.ok(data.splits.length >= 3000);
  assert.ok(elapsed < 2000, `split analysis took ${elapsed.toFixed(1)} ms`);
});

test('computeRobustBarScale resists car-ride speed outliers while preserving linear normal distributions', () => {
  // 20 normal hiking splits (1.8..6.7 km/h) + 2 car-ride splits (58.6, 60.3 km/h)
  const withCar = [
    1.8, 2.5, 3.2, 3.6, 4.0, 4.2, 4.5, 4.8, 5.0, 5.1,
    5.3, 5.5, 5.7, 5.9, 6.0, 6.1, 6.3, 6.5, 6.6, 6.7,
    58.6, 60.3,
  ];
  const carScale = computeRobustBarScale(withCar);
  assert.equal(carScale.capped, true);
  assert.equal(carScale.scale, 6.7);

  // Normal hiking splits without outliers use the true maximum linearly
  const normalHike = [2.4, 3.1, 3.8, 4.2, 4.6, 5.0, 5.4, 6.2, 6.8];
  const normalScale = computeRobustBarScale(normalHike);
  assert.equal(normalScale.capped, false);
  assert.equal(normalScale.scale, 6.8);

  // Normal cycling track (18..42 km/h) is never misclassified by any fixed threshold
  const cycling = [18, 22, 24, 26, 28, 30, 32, 35, 38, 42];
  const cycleScale = computeRobustBarScale(cycling);
  assert.equal(cycleScale.capped, false);
  assert.equal(cycleScale.scale, 42);

  // Bimodal hike + long car-ride (>25% outlier splits contaminating Q3) still caps cleanly at hiking pace
  const longShuttle = [
    ...Array.from({ length: 63 }, (_, i) => 1.8 + (i % 15) * 0.2),
    ...Array.from({ length: 38 }, (_, i) => 28 + (i % 15)),
  ];
  const shuttleScale = computeRobustBarScale(longShuttle);
  assert.equal(shuttleScale.capped, true);
  assert.ok(shuttleScale.scale <= 6.5, `expected hiking scale <= 6.5, got ${shuttleScale.scale}`);
});

test('a recording gap inside a split does not inflate its moving speed', () => {
  // 400 m walked at 1.0 m/s (400 s), followed by a 590 m 30-min gap (1800 s, excluded from moving).
  const points = [
    point(0, 0),
    point(400 / 111195, 400),
    point(990 / 111195, 2200),
  ];
  const data = analyseSplits({ tracks: [{ segments: [points] }] });
  assert.equal(data.splits.length, 1);
  const split = data.splits[0];
  assert.ok(split.averageSpeedMps < 1.2 && split.averageSpeedMps > 0.8,
    `expected ~1.0 m/s, got ${split.averageSpeedMps}`);
});

test('sparse simplified hiking intervals (5–20 min at plausible pace) still count as moving', () => {
  // 2 intervals of 495 m in 500 s each (~1.0 m/s = 3.6 km/h, > 5 min gap but sparse steady walking).
  const points = [
    point(0, 0),
    point(495 / 111195, 500),
    point(990 / 111195, 1000),
  ];
  const data = analyseSplits({ tracks: [{ segments: [points] }] });
  assert.equal(data.splits.length, 1);
  assert.equal(Math.round(data.splits[0].movingSeconds), 1000);
  assert.ok(Math.abs(data.splits[0].averageSpeedMps - 0.99) < 0.05);
});

test('per-km splits denoise elevation jitter and exclude isolated 500m spikes', () => {
  // 1 km gentle climb (+50 m) with +-2m GPS jitter and a single 500 m barometer spike in the middle.
  const points = Array.from({ length: 41 }, (_, i) => {
    const baseEle = 1000 + i * 1.25;
    const jitter = (i % 2 === 0 ? 1.8 : -1.8);
    const ele = i === 20 ? baseEle + 500 : baseEle + jitter;
    return point((i * 24) / 111195, i * 25, { ele });
  });
  const data = analyseSplits({ tracks: [{ segments: [points] }] });
  assert.equal(data.splits.length, 1);
  assert.ok(data.splits[0].ascentMeters < 90, `expected denoised ascent < 90 m, got ${data.splits[0].ascentMeters}`);
});
