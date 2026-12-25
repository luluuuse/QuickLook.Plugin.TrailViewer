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

  // Switch to 8x and advance until completion
  ctrl.setSpeed(8);
  assert.equal(ctrl.getState().speed, 8);
  for (let i = 0; i < 80 && ctrl.getState().status === 'playing'; i += 1) {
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
  ctrl.setSpeed(8);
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

test('playbackController supports loop, stepByRatio, restart and elevation interpolation', () => {
  let nowMs = 0;
  const queue = [];
  const frames = [];
  const ctrl = createPlaybackController({
    samples: makeStraightSamples(11, 100), // 1000m, ele 100..150
    now: () => nowMs,
    raf: (cb) => { queue.push(cb); return queue.length; },
    cancelRaf: () => {},
    onFrame: (f) => frames.push(f),
  });
  ctrl.setLoop(true);
  assert.equal(ctrl.getState().loop, true);
  ctrl.seek(500);
  assert.equal(frames[frames.length - 1].ele, 125);
  ctrl.stepByRatio(0.1);
  assert.equal(ctrl.getState().distanceMeters, 600);
  ctrl.stepByRatio(-0.2);
  assert.equal(ctrl.getState().distanceMeters, 400);
  ctrl.restart();
  assert.equal(ctrl.getState().distanceMeters, 0);
  assert.equal(ctrl.getState().status, 'paused');

  // Loop wraps seamlessly back to 0 instead of pausing
  ctrl.setSpeed(8);
  ctrl.play();
  let wrapped = false;
  for (let i = 0; i < 80; i += 1) {
    const prev = ctrl.getState().distanceMeters;
    nowMs += 100;
    const fn = queue.shift();
    if (fn) fn(nowMs);
    if (prev > 500 && ctrl.getState().distanceMeters === 0) {
      wrapped = true;
      break;
    }
  }
  assert.equal(wrapped, true);
  assert.equal(ctrl.getState().status, 'playing');
  ctrl.destroy();
});

test('playbackController supports DaVinci-style H/J/K shuttle forward, decelerate, reverse and loop', () => {
  let nowMs = 0;
  const queue = [];
  const ctrl = createPlaybackController({
    samples: makeStraightSamples(11, 100), // 1000m
    now: () => nowMs,
    raf: (cb) => { queue.push(cb); return queue.length; },
    cancelRaf: () => {},
  });

  // Default speed is 1x forward; 0.5x is available via stepSpeed(-1)
  assert.deepEqual(PLAYBACK_SPEEDS, [0.5, 1, 2, 4, 8]);
  assert.equal(ctrl.getState().signedSpeed, 1);

  // K starts at +1x and accelerates through 2x -> 4x -> 8x
  ctrl.shuttleForward();
  assert.equal(ctrl.getState().status, 'playing');
  assert.equal(ctrl.getState().signedSpeed, 1);
  ctrl.shuttleForward();
  assert.equal(ctrl.getState().signedSpeed, 2);
  ctrl.shuttleForward();
  assert.equal(ctrl.getState().signedSpeed, 4);
  ctrl.shuttleForward();
  assert.equal(ctrl.getState().signedSpeed, 8);
  ctrl.shuttleForward();
  assert.equal(ctrl.getState().signedSpeed, 8);

  // Advance forward into the middle
  for (let i = 0; i < 10; i += 1) {
    nowMs += 100;
    const fn = queue.shift();
    if (fn) fn(nowMs);
  }
  const midDist = ctrl.getState().distanceMeters;
  assert.ok(midDist > 0 && midDist < 1000);

  // H decelerates +8x -> +4x -> +2x -> +1x -> -1x -> -2x
  ctrl.shuttleReverse();
  assert.equal(ctrl.getState().signedSpeed, 4);
  ctrl.shuttleReverse();
  assert.equal(ctrl.getState().signedSpeed, 2);
  ctrl.shuttleReverse();
  assert.equal(ctrl.getState().signedSpeed, 1);
  ctrl.shuttleReverse();
  assert.equal(ctrl.getState().signedSpeed, -1);
  ctrl.shuttleReverse();
  assert.equal(ctrl.getState().signedSpeed, -2);

  // Tick moves backward cleanly and flips bearing to South (~180 deg) on Northbound track
  const reverseFrames = [];
  const revCtrl = createPlaybackController({
    samples: makeStraightSamples(11, 100), // Northbound (0 deg)
    now: () => nowMs,
    raf: (cb) => { queue.push(cb); return queue.length; },
    cancelRaf: () => {},
    onFrame: (f) => reverseFrames.push(f),
  });
  revCtrl.seek(500);
  const fwdBearing = reverseFrames[reverseFrames.length - 1].bearingDeg;
  assert.ok(fwdBearing >= 359 || fwdBearing <= 1, `expected North (~0 deg), got ${fwdBearing}`);
  revCtrl.shuttleReverse();
  const revBearing = reverseFrames[reverseFrames.length - 1].bearingDeg;
  assert.ok(Math.abs(revBearing - 180) <= 1, `expected South (~180 deg) when reversing, got ${revBearing}`);
  revCtrl.destroy();

  nowMs += 100;
  queue.shift()(nowMs);
  assert.ok(ctrl.getState().distanceMeters < midDist);

  // Reverse to start clamps at 0 and pauses when loop is off
  ctrl.setSpeed(8);
  for (let i = 0; i < 80 && ctrl.getState().status === 'playing'; i += 1) {
    nowMs += 100;
    const fn = queue.shift();
    if (fn) fn(nowMs);
  }
  assert.equal(ctrl.getState().distanceMeters, 0);
  assert.equal(ctrl.getState().status, 'paused');

  // Reverse from start with loop enabled jumps to end and plays backward
  ctrl.setLoop(true);
  ctrl.shuttleReverse();
  assert.equal(ctrl.getState().status, 'playing');
  assert.equal(ctrl.getState().distanceMeters, 1000);
  assert.equal(ctrl.getState().signedSpeed, -1);

  // J pauses, stop resets direction and speed back to +1x
  ctrl.toggle();
  assert.equal(ctrl.getState().status, 'paused');
  ctrl.stop();
  assert.equal(ctrl.getState().status, 'idle');
  assert.equal(ctrl.getState().signedSpeed, 1);
  ctrl.destroy();
});

test('playbackController interpolates continuous grade and timestamp along route', () => {
  const t0 = new Date('2026-06-01T08:00:00Z');
  const t1 = new Date('2026-06-01T09:00:00Z');
  const frames = [];
  const ctrl = createPlaybackController({
    samples: [
      { lat: 30.0, lon: 114.0, along: 0, ele: 100, time: t0 },
      { lat: 30.01, lon: 114.0, along: 1000, ele: 200, time: t1 },
    ],
    onFrame: (f) => frames.push(f),
  });
  ctrl.seek(500);
  const f = frames[frames.length - 1];
  assert.ok(Math.abs(f.grade - 0.1) < 1e-6, `expected +10% grade, got ${f.grade}`);
  assert.equal(f.time.getTime(), (t0.getTime() + t1.getTime()) / 2);
  ctrl.destroy();
});

test('playbackController emitCurrentFrame re-emits when paused and is a no-op when idle', () => {
  const frames = [];
  const ctrl = createPlaybackController({
    samples: makeStraightSamples(11, 100),
    onFrame: (f) => frames.push(f),
  });
  // Idle: no-op
  assert.equal(ctrl.emitCurrentFrame(), false);
  assert.equal(frames.length, 0);

  // Paused: re-emits current position without changing status or distance
  ctrl.seek(450);
  const beforeCount = frames.length;
  assert.equal(ctrl.getState().status, 'paused');
  assert.equal(ctrl.emitCurrentFrame(), true);
  assert.equal(frames.length, beforeCount + 1);
  assert.equal(frames[frames.length - 1].distanceMeters, 450);
  assert.equal(ctrl.getState().status, 'paused');
  assert.equal(ctrl.getState().distanceMeters, 450);
  ctrl.destroy();
});

test('samplePositionAtDistance with hintIndex matches exact binary search forward and backward', () => {
  const samples = makeStraightSamples(100, 50);
  let hint = -1;
  for (let d = 0; d <= 4950; d += 37) {
    const exact = samplePositionAtDistance(samples, d);
    const hinted = samplePositionAtDistance(samples, d, hint);
    assert.deepEqual(hinted, exact);
    hint = hinted.index;
  }
  for (let d = 4950; d >= 0; d -= 43) {
    const exact = samplePositionAtDistance(samples, d);
    const hinted = samplePositionAtDistance(samples, d, hint);
    assert.deepEqual(hinted, exact);
    hint = hinted.index;
  }
});
