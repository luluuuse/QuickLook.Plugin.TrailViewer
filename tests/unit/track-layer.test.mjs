import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ENDPOINT_STITCH_METERS,
  batchColorSegments,
  computeAdaptiveCanvasMetrics,
  lodColorPoints,
  mergeAdjacentColorSegments,
  resolveTrackEndpoints,
} from '../../viewer/track-layer.js';

function groupOf(points) {
  return { segments: [{ points }] };
}

test('single track keeps both start and end markers', () => {
  const result = resolveTrackEndpoints([
    groupOf([{ lat: 25.27, lon: 110.29 }, { lat: 25.28, lon: 110.30 }]),
  ]);
  assert.equal(result.length, 1);
  assert.equal(result[0].showStart, true);
  assert.equal(result[0].showEnd, true);
});

test('consecutive stitched tracks within 500 m suppress intermediate start/end markers', () => {
  // ~111 m per 0.001 deg latitude; gaps here are ~30 m and ~220 m (both <= 500 m).
  const result = resolveTrackEndpoints([
    groupOf([{ lat: 25.2700, lon: 110.29 }, { lat: 25.2600, lon: 110.29 }]),
    groupOf([{ lat: 25.2597, lon: 110.29 }, { lat: 25.2500, lon: 110.29 }]),
    groupOf([{ lat: 25.2480, lon: 110.29 }, { lat: 25.2400, lon: 110.29 }]),
  ]);
  assert.deepEqual(
    result.map(({ showStart, showEnd }) => ({ showStart, showEnd })),
    [
      { showStart: true, showEnd: false },
      { showStart: false, showEnd: false },
      { showStart: false, showEnd: true },
    ],
  );
  assert.equal(ENDPOINT_STITCH_METERS, 500);
});

test('independent tracks separated by more than 500 m keep their own start and end markers', () => {
  // Gap between track 1 end (25.26) and track 2 start (25.24) is ~2.2 km (> 500 m).
  const result = resolveTrackEndpoints([
    groupOf([{ lat: 25.27, lon: 110.29 }, { lat: 25.26, lon: 110.29 }]),
    groupOf([{ lat: 25.24, lon: 110.29 }, { lat: 25.23, lon: 110.29 }]),
  ]);
  assert.deepEqual(
    result.map(({ showStart, showEnd }) => ({ showStart, showEnd })),
    [
      { showStart: true, showEnd: true },
      { showStart: true, showEnd: true },
    ],
  );
});

test('lodColorPoints simplifies long tracks at low zoom while preserving endpoints and metadata', () => {
  const points = Array.from({ length: 4000 }, (_, i) => ({
    lat: 30 + i * 0.0001,
    lon: 114 + Math.sin(i / 200) * 0.002,
    ele: 500 + (i % 100),
    hr: 120 + (i % 40),
  }));
  const lowZoom = lodColorPoints(points, 10);
  const highZoom = lodColorPoints(points, 17);
  assert.ok(lowZoom.length < points.length / 4, `expected strong LOD reduction at z10, got ${lowZoom.length}`);
  assert.equal(lowZoom[0], points[0]);
  assert.equal(lowZoom[lowZoom.length - 1], points[points.length - 1]);
  assert.equal(lowZoom[0].ele, points[0].ele);
  assert.equal(lowZoom[0].hr, points[0].hr);
  assert.equal(highZoom.length, points.length);
});

test('mergeAdjacentColorSegments collapses consecutive same-color runs without duplicating shared vertices', () => {
  const merged = mergeAdjacentColorSegments([
    { color: '#22c55e', points: [{ lat: 30, lon: 114 }, { lat: 30.001, lon: 114 }] },
    { color: '#22c55e', points: [{ lat: 30.001, lon: 114 }, { lat: 30.002, lon: 114 }] },
    { color: '#ef4444', points: [{ lat: 30.002, lon: 114 }, { lat: 30.003, lon: 114 }] },
  ]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].color, '#22c55e');
  assert.equal(merged[0].points.length, 3);
  assert.equal(merged[1].color, '#ef4444');
});

test('batchColorSegments groups non-adjacent same-color runs into one MultiPolyline bucket per color', () => {
  const input = [
    { color: '#22c55e', latLngs: [[30, 114], [30.001, 114]] },
    { color: '#ef4444', latLngs: [[30.001, 114], [30.002, 114]] },
    { color: '#22c55e', latLngs: [[30.002, 114], [30.003, 114]] },
    { color: '#ef4444', latLngs: [[30.003, 114], [30.004, 114]] },
    { color: '#22c55e', latLngs: [[30.004, 114]] }, // invalid single-point segment ignored
  ];
  const buckets = batchColorSegments(input);
  assert.equal(buckets.length, 2);
  const byColor = new Map(buckets.map((b) => [b.color, b.multiLatLngs]));
  assert.equal(byColor.get('#22c55e')?.length, 2);
  assert.equal(byColor.get('#ef4444')?.length, 2);
});

test('computeAdaptiveCanvasMetrics trims fullscreen padding and caps backing-store pixel budget', () => {
  const compact = computeAdaptiveCanvasMetrics(1000, 700, 1.5);
  assert.equal(compact.padding, 0.5);
  assert.equal(compact.scale, 1.5);

  const fullscreen = computeAdaptiveCanvasMetrics(2560, 1440, 2);
  assert.equal(fullscreen.padding, 0.18);
  const cssW = Math.round(2560 * (1 + fullscreen.padding * 2));
  const cssH = Math.round(1440 * (1 + fullscreen.padding * 2));
  const physPixels = Math.round(cssW * fullscreen.scale) * Math.round(cssH * fullscreen.scale);
  assert.ok(physPixels <= 12_200_000, `expected fullscreen canvas <= 12.2M px, got ${physPixels}`);
  assert.ok(fullscreen.scale >= 1 && fullscreen.scale < 2);
});
