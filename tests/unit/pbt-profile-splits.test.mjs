import assert from 'node:assert/strict';
import test from 'node:test';
import fc from 'fast-check';

import {
  analyse,
  elevationGain,
  profileSamples,
  rawElevationGain,
  sliceCurveByDistance,
  splitProfileSegments,
} from '../../viewer/profile.js';
import { analyseSplits } from '../../viewer/split-analysis.js';
import { computeRobustBarScale } from '../../viewer/split-view.js';

const BASE_TIME_MS = Date.parse('2026-01-01T08:00:00Z');
const SEED = 20260403;

/**
 * Generates an ordered, realistic elevation profile sample list with optional
 * multi-segment boundaries and elevation spikes.
 */
const arbProfileSamples = fc.array(
  fc.record({
    stepMeters: fc.double({ min: 5, max: 120, noNaN: true, noDefaultInfinity: true }),
    ele: fc.double({ min: -200, max: 6000, noNaN: true, noDefaultInfinity: true }),
    newSeg: fc.boolean(),
  }),
  { minLength: 2, maxLength: 140 },
).map((items) => {
  let along = 0;
  let segmentIndex = 0;
  return items.map((item, idx) => {
    if (idx > 0) {
      along += item.stepMeters;
      if (item.newSeg) segmentIndex += 1;
    }
    return { along, ele: item.ele, segmentIndex };
  });
});

test('PBT: profile analyse invariants hold across arbitrary multi-segment elevation series', () => {
  fc.assert(
    fc.property(arbProfileSamples, (samples) => {
      const result = analyse(samples);

      assert.ok(Number.isFinite(result.min) && Number.isFinite(result.max));
      assert.ok(result.min <= result.max);
      assert.ok(Number.isInteger(result.ascent) && result.ascent >= 0);
      assert.ok(Number.isInteger(result.descent) && result.descent >= 0);
      assert.ok(Number.isInteger(result.rawAscent) && result.rawAscent >= 0);
      assert.ok(Number.isInteger(result.rawDescent) && result.rawDescent >= 0);
      assert.ok(Number.isInteger(result.breakAscent) && result.breakAscent >= 0);
      assert.ok(Number.isInteger(result.breakDescent) && result.breakDescent >= 0);
      assert.equal(result.samples.length, samples.length);

      const segPointSum = result.segments.reduce((sum, seg) => sum + seg.length, 0);
      assert.equal(segPointSum, result.samples.length);
      assert.equal(result.breaks.length, result.segments.length - 1);
      assert.equal(result.breakAscentCount + result.breakDescentCount, result.breaks.length);
    }),
    { seed: SEED, numRuns: 150 },
  );
});

test('PBT: cross-segment elevation jumps never leak into cumulative ascent or descent', () => {
  const arbSegment = fc.array(
    fc.record({
      step: fc.integer({ min: 15, max: 80 }),
      deltaEle: fc.integer({ min: -12, max: 12 }).map((v) => v * 0.5),
    }),
    { minLength: 6, maxLength: 35 },
  );

  fc.assert(
    fc.property(
      arbSegment,
      arbSegment,
      fc.integer({ min: 500, max: 3000 }),
      fc.integer({ min: 100, max: 2000 }),
      fc.boolean(),
      (segA, segB, startEle, jumpMagnitude, jumpUp) => {
        const build = (offset) => {
          const out = [];
          let along = 0;
          let ele = startEle;
          for (let i = 0; i < segA.length; i += 1) {
            if (i > 0) {
              along += segA[i].step;
              ele += segA[i].deltaEle;
            }
            out.push({ along, ele, segmentIndex: 0 });
          }
          let eleB = ele + offset;
          for (let i = 0; i < segB.length; i += 1) {
            along += segB[i].step;
            if (i > 0) eleB += segB[i].deltaEle;
            out.push({ along, ele: eleB, segmentIndex: 1 });
          }
          return out;
        };

        const smallBreak = analyse(build(jumpUp ? 100 : -100));
        const largeBreak = analyse(build(jumpUp ? 100 + jumpMagnitude : -(100 + jumpMagnitude)));

        assert.ok(Math.abs(largeBreak.ascent - smallBreak.ascent) <= 1);
        assert.ok(Math.abs(largeBreak.descent - smallBreak.descent) <= 1);
        assert.equal(largeBreak.breaks.length, smallBreak.breaks.length);
        if (jumpUp) {
          assert.ok(Math.abs(largeBreak.breakAscent - smallBreak.breakAscent - Math.round(jumpMagnitude)) <= 1);
        } else {
          assert.ok(Math.abs(largeBreak.breakDescent - smallBreak.breakDescent - Math.round(jumpMagnitude)) <= 1);
        }
      },
    ),
    { seed: SEED + 1, numRuns: 100 },
  );
});

test('PBT: profileSamples preserves endpoints, ordering, and global extrema even on non-zero-start sub-segments', () => {
  fc.assert(
    fc.property(
      fc.double({ min: 0, max: 50000, noNaN: true, noDefaultInfinity: true }),
      fc.array(
        fc.record({
          step: fc.double({ min: 1, max: 50, noNaN: true, noDefaultInfinity: true }),
          ele: fc.double({ min: -100, max: 8000, noNaN: true, noDefaultInfinity: true }),
        }),
        { minLength: 5, maxLength: 400 },
      ),
      fc.integer({ min: 8, max: 120 }),
      (startAlong, items, width) => {
        let along = startAlong;
        const samples = items.map((item, idx) => {
          if (idx > 0) along += item.step;
          return { along, ele: item.ele };
        });

        const kept = profileSamples(samples, width);
        assert.ok(kept.length <= Math.min(samples.length, width * 2 + 2));
        assert.equal(kept[0].along, samples[0].along);
        assert.equal(kept.at(-1).along, samples.at(-1).along);

        for (let i = 1; i < kept.length; i += 1) {
          assert.ok(kept[i].along >= kept[i - 1].along);
          assert.ok(kept[i].along >= samples[0].along && kept[i].along <= samples.at(-1).along);
        }

        let minEle = Infinity;
        let maxEle = -Infinity;
        for (const s of samples) {
          if (s.ele < minEle) minEle = s.ele;
          if (s.ele > maxEle) maxEle = s.ele;
        }
        assert.ok(kept.some((s) => s.ele === minEle));
        assert.ok(kept.some((s) => s.ele === maxEle));
      },
    ),
    { seed: SEED + 2, numRuns: 120 },
  );
});

test('PBT: elevationGain never exceeds rawElevationGain and stays finite for any series', () => {
  fc.assert(
    fc.property(
      fc.array(fc.double({ min: -500, max: 9000, noNaN: true, noDefaultInfinity: true }), {
        minLength: 0,
        maxLength: 150,
      }),
      fc.double({ min: 0, max: 20, noNaN: true, noDefaultInfinity: true }),
      (values, threshold) => {
        const filtered = elevationGain(values, threshold);
        const raw = rawElevationGain(values);

        assert.ok(Number.isFinite(filtered.ascent) && filtered.ascent >= 0);
        assert.ok(Number.isFinite(filtered.descent) && filtered.descent >= 0);
        assert.ok(filtered.ascent <= raw.ascent + 1e-6);
        assert.ok(filtered.descent <= raw.descent + 1e-6);
      },
    ),
    { seed: SEED + 3, numRuns: 150 },
  );
});

test('PBT: sliceCurveByDistance outputs strictly bounded, ordered slices', () => {
  fc.assert(
    fc.property(
      fc.array(
        fc.record({
          step: fc.double({ min: 10, max: 200, noNaN: true, noDefaultInfinity: true }),
          ele: fc.double({ min: 0, max: 4000, noNaN: true, noDefaultInfinity: true }),
        }),
        { minLength: 2, maxLength: 60 },
      ),
      fc.double({ min: -500, max: 8000, noNaN: true, noDefaultInfinity: true }),
      fc.double({ min: -500, max: 8000, noNaN: true, noDefaultInfinity: true }),
      (items, a, b) => {
        let along = 0;
        const curve = items.map((item, idx) => {
          if (idx > 0) along += item.step;
          return { along, ele: item.ele };
        });
        const from = Math.min(a, b);
        const to = Math.max(a, b);
        const sliced = sliceCurveByDistance(curve, from, to);

        for (let i = 0; i < sliced.length; i += 1) {
          assert.ok(sliced[i].along >= Math.max(0, from) - 1e-9);
          assert.ok(sliced[i].along <= Math.min(along, to) + 1e-9);
          assert.ok(Number.isFinite(sliced[i].ele));
          if (i > 0) assert.ok(sliced[i].along >= sliced[i - 1].along - 1e-9);
        }
      },
    ),
    { seed: SEED + 4, numRuns: 120 },
  );
});

/**
 * Generates a realistic timed GPX-like track with variable hiking intervals and
 * optional stationary pauses or recording gaps.
 */
const arbTimedTrack = fc.array(
  fc.record({
    distMeters: fc.double({ min: 20, max: 350, noNaN: true, noDefaultInfinity: true }),
    speedMps: fc.double({ min: 0.6, max: 3.5, noNaN: true, noDefaultInfinity: true }),
    deltaEle: fc.double({ min: -12, max: 12, noNaN: true, noDefaultInfinity: true }),
    pauseSeconds: fc.oneof(
      fc.constant(0),
      fc.constant(0),
      fc.integer({ min: 60, max: 1800 }),
    ),
  }),
  { minLength: 3, maxLength: 60 },
).map((steps) => {
  const points = [];
  let lat = 39.9;
  let ele = 500;
  let tMs = BASE_TIME_MS;
  points.push({ lat, lon: 116.3, ele, time: new Date(tMs) });
  for (const s of steps) {
    if (s.pauseSeconds > 0) {
      tMs += s.pauseSeconds * 1000;
      points.push({ lat, lon: 116.3, ele, time: new Date(tMs) });
    }
    const dt = Math.max(1, Math.round(s.distMeters / s.speedMps));
    lat += s.distMeters / 111195;
    ele += s.deltaEle;
    tMs += dt * 1000;
    points.push({ lat, lon: 116.3, ele, time: new Date(tMs) });
  }
  return { tracks: [{ segments: [points] }] };
});

test('PBT: analyseSplits conserves total distance across metric and imperial steps and stays bounded', () => {
  fc.assert(
    fc.property(
      arbTimedTrack,
      fc.constantFrom(1000, 1609.344),
      (track, stepMeters) => {
        const data = analyseSplits(track, null, null, stepMeters);
        assert.ok(data.splits.length >= 1);

        const sumDist = data.splits.reduce((sum, s) => sum + s.distanceMeters, 0);
        assert.ok(Math.abs(sumDist - data.totalDistanceMeters) < 1e-6);

        for (let i = 0; i < data.splits.length; i += 1) {
          const split = data.splits[i];
          assert.equal(split.index, i + 1);
          if (i < data.splits.length - 1) {
            assert.ok(Math.abs(split.distanceMeters - stepMeters) < 1e-6);
          } else {
            assert.ok(split.distanceMeters > 0 && split.distanceMeters <= stepMeters + 1e-6);
          }
          if (split.averageSpeedMps !== null) {
            assert.ok(Number.isFinite(split.averageSpeedMps) && split.averageSpeedMps > 0);
            // Input speeds are <= 3.5 m/s; moving speed must never inflate wildly above real pace
            assert.ok(split.averageSpeedMps < 5.0, `inflated split speed: ${split.averageSpeedMps}`);
          }
          assert.ok(split.ascentMeters >= 0 && split.descentMeters >= 0);
        }
      },
    ),
    { seed: SEED + 5, numRuns: 100 },
  );
});

test('PBT: inserting a stationary camp rest never changes per-split moving time or speed', () => {
  fc.assert(
    fc.property(
      fc.array(
        fc.record({
          distMeters: fc.double({ min: 80, max: 250, noNaN: true, noDefaultInfinity: true }),
          speedMps: fc.double({ min: 1.0, max: 2.5, noNaN: true, noDefaultInfinity: true }),
        }),
        { minLength: 6, maxLength: 24 },
      ),
      fc.integer({ min: 1, max: 5 }),
      fc.integer({ min: 600, max: 7200 }),
      (steps, pauseAtRaw, pauseSeconds) => {
        const pauseAt = Math.min(pauseAtRaw, steps.length - 1);
        const build = (extraPause) => {
          const pts = [];
          let lat = 39.9;
          let tMs = BASE_TIME_MS;
          pts.push({ lat, lon: 116.3, ele: 500, time: new Date(tMs) });
          for (let i = 0; i < steps.length; i += 1) {
            if (i === pauseAt && extraPause > 0) {
              tMs += extraPause * 1000;
              pts.push({ lat, lon: 116.3, ele: 500, time: new Date(tMs) });
            }
            const dt = Math.max(5, Math.round(steps[i].distMeters / steps[i].speedMps));
            lat += steps[i].distMeters / 111195;
            tMs += dt * 1000;
            pts.push({ lat, lon: 116.3, ele: 500, time: new Date(tMs) });
          }
          return { tracks: [{ segments: [pts] }] };
        };

        const base = analyseSplits(build(0));
        const paused = analyseSplits(build(pauseSeconds));

        assert.equal(paused.splits.length, base.splits.length);
        for (let i = 0; i < base.splits.length; i += 1) {
          assert.equal(paused.splits[i].movingSeconds, base.splits[i].movingSeconds);
          if (base.splits[i].averageSpeedMps !== null) {
            assert.ok(
              Math.abs(paused.splits[i].averageSpeedMps - base.splits[i].averageSpeedMps) < 1e-9,
            );
          }
        }
      },
    ),
    { seed: SEED + 6, numRuns: 80 },
  );
});

test('PBT: computeRobustBarScale always returns a finite positive scale and caps bimodal shuttle outliers', () => {
  fc.assert(
    fc.property(
      fc.array(fc.double({ min: 0.1, max: 120, noNaN: true, noDefaultInfinity: true }), {
        minLength: 1,
        maxLength: 80,
      }),
      (values) => {
        const res = computeRobustBarScale(values);
        assert.ok(Number.isFinite(res.scale) && res.scale > 0);
        assert.equal(typeof res.capped, 'boolean');
        const maxVal = Math.max(...values);
        assert.ok(res.scale <= maxVal + 1e-9);
      },
    ),
    { seed: SEED + 7, numRuns: 150 },
  );

  // Bimodal hiking (2-6 km/h) + 26%-40% shuttle car-ride (35-70 km/h) must always cap below shuttle pace
  fc.assert(
    fc.property(
      fc.array(fc.double({ min: 2.0, max: 6.0, noNaN: true, noDefaultInfinity: true }), {
        minLength: 15,
        maxLength: 40,
      }),
      fc.array(fc.double({ min: 35.0, max: 70.0, noNaN: true, noDefaultInfinity: true }), {
        minLength: 6,
        maxLength: 12,
      }),
      (hike, shuttle) => {
        // Ensure hiking is the majority (>55%) while shuttle can exceed 25%
        fc.pre(hike.length > shuttle.length * 1.4);
        const res = computeRobustBarScale([...hike, ...shuttle]);
        assert.equal(res.capped, true);
        assert.ok(res.scale <= 15, `expected capped scale <= 15, got ${res.scale}`);
      },
    ),
    { seed: SEED + 8, numRuns: 100 },
  );
});

test('PBT: splitProfileSegments never drops points or produces empty segments', () => {
  fc.assert(
    fc.property(arbProfileSamples, (samples) => {
      const { cleaned, segments, breaks } = splitProfileSegments(samples);
      assert.equal(cleaned.length, samples.length);
      assert.ok(segments.length >= 1);
      assert.equal(breaks.length, segments.length - 1);
      for (const seg of segments) {
        assert.ok(seg.length >= 1);
      }
      assert.equal(
        segments.reduce((acc, s) => acc + s.length, 0),
        samples.length,
      );
    }),
    { seed: SEED + 9, numRuns: 150 },
  );
});
