import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NEUTRAL_COLOR,
  computeColorSegments,
  normalizeTrackColorMode,
  trackColorCapabilities,
  trackColorRange,
} from '../../viewer/track-color.js';

function timedPoint(lat, lon, ele, seconds, hr = null) {
  return {
    lat,
    lon,
    ele,
    time: seconds === null ? null : new Date(1700000000000 + seconds * 1000),
    heartRate: hr,
  };
}

test('normalizeTrackColorMode accepts known modes and falls back to single', () => {
  assert.equal(normalizeTrackColorMode('elevation'), 'elevation');
  assert.equal(normalizeTrackColorMode('speed'), 'speed');
  assert.equal(normalizeTrackColorMode('heartRate'), 'heartRate');
  assert.equal(normalizeTrackColorMode('unknown'), 'single');
  assert.equal(normalizeTrackColorMode(null), 'single');
});

test('trackColorCapabilities detects elevation, speed, and heartRate independently', () => {
  const basic = trackColorCapabilities({
    tracks: [{ segments: [{ points: [{ lat: 46.5, lon: 7.9, ele: 500, time: null }] }] }],
  });
  assert.deepEqual(basic, { elevation: true, speed: false, heartRate: false });

  const full = trackColorCapabilities({
    tracks: [{
      segments: [{
        points: [
          timedPoint(46.5, 7.9, 500, 0, 120),
          timedPoint(46.501, 7.9, 520, 30, 145),
        ],
      }],
    }],
  });
  assert.deepEqual(full, { elevation: true, speed: true, heartRate: true });
});

test('computeColorSegments produces distinct elevation colors and merges matching buckets', () => {
  const points = [
    timedPoint(46.5, 7.9, 100, 0),
    timedPoint(46.501, 7.9, 100, 30),
    timedPoint(46.502, 7.9, 500, 60),
    timedPoint(46.503, 7.9, 1000, 90),
    timedPoint(46.504, 7.9, 1000, 120),
  ];
  const result = computeColorSegments(points, 'elevation');
  assert.equal(result.valid, true);
  assert.equal(result.min, 100);
  assert.equal(result.max, 1000);
  assert.ok(result.segments.length >= 2 && result.segments.length <= points.length - 1);
  assert.notEqual(result.segments[0].color, result.segments[result.segments.length - 1].color);
});

test('computeColorSegments falls back to neutral color when speed or heartRate data is missing', () => {
  const points = [
    timedPoint(46.5, 7.9, 500, null, null),
    timedPoint(46.501, 7.9, 520, null, null),
  ];
  const speedResult = computeColorSegments(points, 'speed');
  assert.equal(speedResult.valid, false);
  assert.equal(speedResult.segments[0].color, NEUTRAL_COLOR);

  const hrResult = computeColorSegments(points, 'heartRate');
  assert.equal(hrResult.valid, false);
  assert.equal(hrResult.segments[0].color, NEUTRAL_COLOR);
});

test('trackColorRange aggregates min and max across multiple tracks', () => {
  const tracks = [
    { segments: [{ points: [timedPoint(46.5, 7.9, 200, 0, 110), timedPoint(46.501, 7.9, 300, 30, 130)] }] },
    { segments: [{ points: [timedPoint(46.502, 7.9, 800, 60, 170), timedPoint(46.503, 7.9, 900, 90, 170)] }] },
  ];
  const eleRange = trackColorRange(tracks, 'elevation');
  assert.equal(eleRange.valid, true);
  assert.equal(eleRange.min, 250);
  assert.equal(eleRange.max, 850);

  const hrRange = trackColorRange(tracks, 'heartRate');
  assert.equal(hrRange.valid, true);
  assert.equal(hrRange.min, 120);
  assert.equal(hrRange.max, 170);
});

test('trackColorRange uses robust P5-P95 quantiles so a 25 m/s GPS spike does not flatten hiking speed colors', () => {
  // 30 normal hiking steps alternating ~0.8 m/s and ~1.6 m/s + 1 GPS spike at 25 m/s.
  const pts = [timedPoint(46.5, 7.9, 500, 0, null)];
  let lat = 46.5;
  let t = 0;
  for (let i = 1; i <= 30; i += 1) {
    const speed = i === 15 ? 25 : (i % 2 === 0 ? 1.6 : 0.8);
    const dt = 10;
    lat += (speed * dt) / 111195;
    t += dt;
    pts.push(timedPoint(lat, 7.9, 500, t, null));
  }
  const range = trackColorRange([{ segments: [{ points: pts }] }], 'speed');
  assert.equal(range.valid, true);
  assert.ok(range.max < 3.0, `expected spike excluded from speed max, got ${range.max}`);
  assert.ok(range.max > range.min, 'expected meaningful speed color spread');
});
