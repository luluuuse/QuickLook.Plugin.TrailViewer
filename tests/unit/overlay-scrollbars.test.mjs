import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyWheelInput,
  computeOverlayThumbMetrics,
  stepSmoothScroll,
} from '../../viewer/overlay-scrollbars.js';

test('computeOverlayThumbMetrics clamps small-container thumbs to [28px, 65%] and large-container thumbs to [32px, 85%]', () => {
  // Non-scrollable returns scrollable: false
  assert.deepEqual(
    computeOverlayThumbMetrics({ contentSize: 200, viewSize: 200, trackLength: 196, scrollOffset: 0 }),
    { scrollable: false, thumbLength: 0, thumbOffset: 0 },
  );

  // Small menu container (track <= 360px): nearly-full content still clamped to <= 65%
  const smallMax = computeOverlayThumbMetrics({
    contentSize: 260,
    viewSize: 240,
    trackLength: 240,
    scrollOffset: 20,
  });
  assert.equal(smallMax.scrollable, true);
  assert.equal(smallMax.thumbLength, Math.round(240 * 0.65));
  assert.equal(smallMax.thumbOffset, 240 - smallMax.thumbLength);

  // Small menu container with huge content retains 28px minimum thumb
  const smallMin = computeOverlayThumbMetrics({
    contentSize: 20000,
    viewSize: 200,
    trackLength: 200,
    scrollOffset: 0,
  });
  assert.equal(smallMin.scrollable, true);
  assert.equal(smallMin.thumbLength, 28);
  assert.equal(smallMin.thumbOffset, 0);

  // Large container (track > 360px): clamps to [32px, 85%]
  const largeMax = computeOverlayThumbMetrics({
    contentSize: 620,
    viewSize: 600,
    trackLength: 600,
    scrollOffset: 10,
  });
  assert.equal(largeMax.scrollable, true);
  assert.equal(largeMax.thumbLength, Math.round(600 * 0.85));
  assert.equal(largeMax.thumbOffset, Math.round(0.5 * (600 - largeMax.thumbLength)));
});

test('classifyWheelInput distinguishes stepped mouse wheel from smooth trackpad gestures', () => {
  assert.equal(classifyWheelInput({ deltaY: 100, deltaX: 0, deltaMode: 0 }), 'mouse');
  assert.equal(classifyWheelInput({ deltaY: 3, deltaX: 0, deltaMode: 1 }), 'mouse');
  assert.equal(classifyWheelInput({ deltaY: 12, deltaX: 0, deltaMode: 0 }), 'trackpad');
  assert.equal(classifyWheelInput({ deltaY: 0, deltaX: 16, deltaMode: 0 }), 'trackpad');
  assert.equal(classifyWheelInput({ deltaY: 0, deltaX: 0, deltaMode: 0 }), 'unknown');
});

test('stepSmoothScroll converges exponentially and snaps cleanly within 0.5px', () => {
  let pos = 0;
  const target = 200;
  let steps = 0;
  let done = false;
  while (!done && steps < 120) {
    const res = stepSmoothScroll(pos, target, 0.016);
    assert.ok(res.value > pos && res.value <= target);
    pos = res.value;
    done = res.done;
    steps += 1;
  }
  assert.equal(done, true);
  assert.equal(pos, target);
  assert.ok(steps > 5 && steps < 45);
});
