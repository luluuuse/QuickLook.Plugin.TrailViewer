import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PLAYBACK_SPEEDS,
  createPlaybackController,
  samplePositionAtDistance,
  shortestAngleDelta,
} from '../../viewer/playback-controller.js';

function makeStraightSamples(count = 21, stepMeters = 100) {
  return Array.from({ length: count }, (_, i) => ({
    lat: 30.0 + (i * stepMeters) / 111195,
    lon: 114.0,
    distanceMeters: i * stepMeters,
    ele: 100 + i * 5,
  }));
}

test('shortestAngleDelta wraps cleanly across 0/360 boundary', () => {
  assert.equal(shortestAngleDelta(350, 10), 20);
  assert.equal(shortestAngleDelta(10, 350), -20);
  assert.equal(shortestAngleDelta(90, 90), 0);
});

test('samplePositionAtDistance interpolates smoothly and clamps endpoints', () => {
  const samples = makeStraightSamples(3, 100);
  const start = samplePositionAtDistance(samples, -50);
  assert.equal(start.lat, samples[0].lat);
  const mid = samplePositionAtDistance(samples, 50);
  assert.ok(Math.abs(mid.lat - (samples[0].lat + samples[1].lat) / 2) < 1e-9);
  const end = samplePositionAtDistance(samples, 999);
  assert.equal(end.lat, samples[2].lat);
});

test('playbackController advances with speed multiplier and pauses cleanly at route end', () => {
  let nowMs = 1000;
  /** @type {Array<(ts: number) => void>} */
  const queue = [];
  const frames = [];
  const states = [];
  const ctrl = createPlaybackController({
    samples: makeStraightSamples(21, 100), // 2000m total
    now: () => nowMs,
    raf: (cb) => { queue.push(cb); return queue.length; },
    cancelRaf: () => {},
    onFrame: (f) => frames.push(f),
    onStateChange: (s) => states.push(s),
  });

  assert.equal(ctrl.getState().canPlay, true);
  assert.equal(ctrl.play(), true);
  assert.equal(ctrl.getState().status, 'playing');

  // Step 100ms at 1x
  nowMs += 100;
  queue.shift()(nowMs);
  const dist1x = ctrl.getState().distanceMeters;
  assert.ok(dist1x > 0 && dist1x < 2000);
  assert.ok(frames[frames.length - 1].bearingDeg >= 359 || frames[frames.length - 1].bearingDeg <= 1);

  // Switch to 20x and advance until completion
  ctrl.setSpeed(20);
  assert.equal(ctrl.getState().speed, 20);
  for (let i = 0; i < 60 && ctrl.getState().status === 'playing'; i += 1) {
    nowMs += 100;
    const fn = queue.shift();
    if (fn) fn(nowMs);
  }
  assert.equal(ctrl.getState().status, 'paused');
  assert.equal(ctrl.getState().distanceMeters, 2000);

  // Playing again from the end restarts from 0
  ctrl.play();
  assert.equal(ctrl.getState().status, 'playing');
  assert.equal(ctrl.getState().distanceMeters, 0);

  // Speed stepping stays within PLAYBACK_SPEEDS bounds
  assert.equal(ctrl.stepSpeed(1), PLAYBACK_SPEEDS[PLAYBACK_SPEEDS.length - 1]);
  assert.equal(ctrl.stepSpeed(-1), PLAYBACK_SPEEDS[PLAYBACK_SPEEDS.length - 2]);

  // Toggle follow & stop clean up state
  assert.equal(ctrl.toggleFollow(), true);
  ctrl.stop();
  assert.equal(ctrl.getState().status, 'idle');
  assert.equal(ctrl.getState().distanceMeters, 0);
  assert.ok(states.length > 0);
  ctrl.destroy();
});

test('playbackController accepts profile samples using along distance field', () => {
  const ctrl = createPlaybackController({
    samples: [
      { lat: 30.0, lon: 114.0, along: 0, ele: 100 },
      { lat: 30.01, lon: 114.0, along: 1112, ele: 200 },
    ],
  });
  assert.equal(ctrl.getState().canPlay, true);
  assert.equal(ctrl.getState().totalDistanceMeters, 1112);
  ctrl.destroy();
});

test('3D camera pose clamps sharp hairpin turn rate and smooths center', () => {
  // Sharp 180-degree hairpin turn: North 500m then South 500m
  const hairpin = [
    { lat: 30.000, lon: 114.000, along: 0 },
    { lat: 30.0045, lon: 114.000, along: 500 },
    { lat: 30.000, lon: 114.0005, along: 1000 },
  ];
  let nowMs = 0;
  const queue = [];
  const frames = [];
  const ctrl = createPlaybackController({
    samples: hairpin,
    now: () => nowMs,
    raf: (cb) => { queue.push(cb); return queue.length; },
    cancelRaf: () => {},
    onFrame: (f) => frames.push(f),
  });
  ctrl.setSpeed(10);
  ctrl.play();
  for (let i = 0; i < 30 && ctrl.getState().status === 'playing'; i += 1) {
    nowMs += 50; // 50ms per frame -> max 28 deg/s * 0.05s = 1.4 deg per frame
    const fn = queue.shift();
    if (fn) fn(nowMs);
  }
  assert.ok(frames.length > 5);
  for (let i = 1; i < frames.length; i += 1) {
    const turn = Math.abs(shortestAngleDelta(frames[i - 1].camBearingDeg, frames[i].camBearingDeg));
    assert.ok(turn <= 1.5, `expected damped 3D camera turn <= 1.5 deg per 50ms frame, got ${turn}`);
  }
  ctrl.destroy();
});
