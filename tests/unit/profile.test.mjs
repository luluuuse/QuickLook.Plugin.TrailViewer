import test from 'node:test';
import assert from 'node:assert/strict';

import {
  analyse,
  elevationGain,
  groundRuns,
  profileSamples,
  rawElevationGain,
  seriesSamples,
  sliceCurveByDistance,
  slopeBins,
  slopeColor,
  SLOPE_FULL,
  smooth,
  splitProfileSegments,
} from '../../viewer/profile.js';
import { heartRateData } from '../../viewer/profile-controller.js';

test('elevationGain settles a monotonic climb and descent', () => {
  assert.deepEqual(elevationGain([0, 100]), { ascent: 100, descent: 0 });
  assert.deepEqual(elevationGain([100, 0]), { ascent: 0, descent: 100 });
});

test('profileSamples preserves endpoints and a one-sample summit', () => {
  const samples = Array.from({ length: 10000 }, (_, index) => ({
    along: index,
    ele: index === 5123 ? 9999 : index % 17,
  }));
  const kept = profileSamples(samples, 600);
  assert.ok(kept.length <= 1202);
  assert.equal(kept[0].along, 0);
  assert.equal(kept.at(-1).along, 9999);
  assert.ok(kept.some((sample) => sample.ele === 9999));
});

test('seriesSamples preserves a one-sample heart-rate spike', () => {
  const samples = Array.from({ length: 10000 }, (_, index) => ({
    along: index,
    heartRate: index === 5123 ? 205 : 120 + (index % 7),
  }));
  const kept = seriesSamples(samples, 600, (sample) => sample.heartRate);
  assert.ok(kept.length <= 1202);
  assert.equal(kept[0].along, 0);
  assert.equal(kept.at(-1).along, 9999);
  assert.ok(kept.some((sample) => sample.heartRate === 205));
});

test('heartRateData summarizes 200,000 readings without argument spreading', () => {
  const points = Array.from({ length: 200000 }, (_, index) => ({
    along: index,
    segmentIndex: 0,
    heartRate: 90 + (index % 50),
  }));
  const data = heartRateData(points);
  assert.equal(data.count, 200000);
  assert.equal(data.dataMin, 90);
  assert.equal(data.dataMax, 139);
  assert.ok(Math.abs(data.average - 114.5) < 1e-9);
});

test('short alternating runs collapse into one contiguous run', () => {
  const samples = Array.from({ length: 81 }, (_, index) => ({
    along: index * 25,
    ele: index % 2 === 0 ? 0 : 20,
  }));
  assert.deepEqual(groundRuns(samples), [{ grade: 'flat', from: 0, to: 2000 }]);
});

test('slope colours saturate at the documented limit', () => {
  assert.equal(slopeColor(0.9), slopeColor(SLOPE_FULL));
});

test('raw elevation gain exposes noise removed by the filtered total', () => {
  assert.deepEqual(rawElevationGain([100, 102, 100, 104]), { ascent: 6, descent: 2 });
  assert.deepEqual(elevationGain([100, 102, 100, 104], 3), { ascent: 4, descent: 0 });
});

test('slope bins separate flat, gentle and steep ascent and descent', () => {
  const bins = slopeBins([
    { from: 0, to: 100, slope: 0.01 },
    { from: 100, to: 200, slope: 0.1 },
    { from: 200, to: 300, slope: 0.3 },
    { from: 300, to: 400, slope: -0.1 },
    { from: 400, to: 500, slope: -0.3 },
  ]);
  assert.ok(Math.abs(bins.flatUp - 1) < 1e-9);
  assert.ok(Math.abs(bins.gentleUp - 10) < 1e-9);
  assert.ok(Math.abs(bins.steepUp - 30) < 1e-9);
  assert.ok(Math.abs(bins.gentleDown - 10) < 1e-9);
  assert.ok(Math.abs(bins.steepDown - 30) < 1e-9);
});

test('sliceCurveByDistance interpolates exact split boundaries and clamps out-of-range ends', () => {
  const curve = [
    { along: 0, ele: 100 },
    { along: 1000, ele: 200 },
    { along: 2500, ele: 500 },
    { along: 4000, ele: 350 },
  ];
  assert.deepEqual(sliceCurveByDistance(curve, 500, 2000), [
    { along: 500, ele: 150 },
    { along: 1000, ele: 200 },
    { along: 2000, ele: 400 },
  ]);
  assert.deepEqual(sliceCurveByDistance(curve, -200, 5000), curve);
  assert.deepEqual(sliceCurveByDistance(curve, 2000, 2000), []);
  assert.deepEqual(sliceCurveByDistance(curve, 4500, 5000), []);
});

test('analyse cleans isolated spikes and isolates cross-segment and step-jump breaks', () => {
  const samples = [];
  // Segment 0: gentle climb 1000 -> 1100 m over 1000 m, with a single-point 900 m spike at 500 m
  for (let d = 0; d <= 1000; d += 25) {
    const ele = d === 500 ? 1950 : 1000 + d * 0.1;
    samples.push({ along: d, ele, segmentIndex: 0 });
  }
  // Segment 1: starts at 2300 m (cross-segment jump +1200 m at along=1000), climbs 100 m over 1000 m
  for (let d = 1000; d <= 2000; d += 25) {
    samples.push({ along: d, ele: 2300 + (d - 1000) * 0.1, segmentIndex: 1 });
  }
  // In-segment step jump at along=2001 from 2400 -> 1400 m, then climbs 50 m over 500 m
  for (let d = 2001; d <= 2501; d += 25) {
    samples.push({ along: d, ele: 1400 + (d - 2001) * 0.1, segmentIndex: 1 });
  }

  const { segments, breaks } = splitProfileSegments(samples);
  assert.equal(segments.length, 3);
  assert.equal(breaks.length, 2);

  const result = analyse(samples);
  assert.ok(result.max <= 2405, `expected spike cleaned, got max=${result.max}`);
  assert.ok(result.ascent >= 230 && result.ascent <= 270, `expected real ascent ~250, got ${result.ascent}`);
  assert.ok(result.steep.maxSlope < 0.2, `expected no jump slope, got ${result.steep.maxSlope}`);
});

test('seriesSamples buckets non-zero-start sub-segments across their own span', () => {
  const samples = Array.from({ length: 400 }, (_, i) => ({
    along: 90000 + i * 25,
    ele: 1000 + Math.sin(i / 8) * 120,
  }));
  const sampled = seriesSamples(samples, 60, (s) => s.ele);
  assert.ok(sampled.length >= 60, `expected >= 60 evenly distributed samples, got ${sampled.length}`);
  const firstHalf = sampled.filter((s) => s.along < 95000).length;
  const secondHalf = sampled.filter((s) => s.along >= 95000).length;
  assert.ok(firstHalf >= 25 && secondHalf >= 25, `expected balanced buckets, got ${firstHalf}/${secondHalf}`);
});

test('cleanElevationSpikes repairs cold-start zero elevation at segment start without creating a break', () => {
  const samples = [
    { along: 0, ele: 0, segmentIndex: 0 },
    { along: 20, ele: 1200, segmentIndex: 0 },
    { along: 40, ele: 1205, segmentIndex: 0 },
    { along: 60, ele: 1210, segmentIndex: 0 },
    { along: 80, ele: 1215, segmentIndex: 0 },
  ];
  const { cleaned, segments, breaks, spikeCount } = splitProfileSegments(samples);
  assert.equal(breaks.length, 0);
  assert.equal(segments.length, 1);
  assert.equal(spikeCount, 1);
  assert.ok(cleaned[0].ele >= 1200 && cleaned[0].ele <= 1215, `expected fixed start ele ~1205, got ${cleaned[0].ele}`);
});

test('smooth does not poison subsequent finite windows when an earlier element is NaN', () => {
  const out = smooth([NaN, 10, 20, 30, 40], 3);
  assert.ok(Number.isNaN(out[0]));
  assert.ok(Number.isNaN(out[1]));
  assert.equal(out[2], 20);
  assert.equal(out[3], 30);
  assert.equal(out[4], 35);
});
