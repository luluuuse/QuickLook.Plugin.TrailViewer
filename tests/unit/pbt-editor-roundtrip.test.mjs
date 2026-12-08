import assert from 'node:assert/strict';
import test from 'node:test';
import fc from 'fast-check';

import { GeoJsonError, parseGeoJson } from '../../viewer/geojson.js';
import { createTrackEditorStore } from '../../viewer/track-editor-store.js';
import {
  addWaypoint,
  appendExternalTrack,
  cropTrack,
  deleteWaypoint,
  mergeTrackSegments,
  reverseTrack,
  shiftTrackTimestamps,
  simplifyTrack,
  smoothTrackElevation,
  splitTrackAt,
  trackTotalDistance,
  updateWaypoint,
} from '../../viewer/track-ops.js';
import { serializeGeoJson, serializeKml } from '../../viewer/track-serializers.js';

const BASE_TIME_MS = Date.parse('2026-06-01T06:00:00Z');
const SEED = 20260402;

/**
 * Generates a valid single-track route with finite coordinates, elevation, timestamps, and waypoints.
 */
const arbTrack = fc.record({
  name: fc.string({ minLength: 1, maxLength: 24 }).filter((s) => s.trim().length > 0),
  steps: fc.array(
    fc.record({
      dLat: fc.double({ min: 0.0002, max: 0.002, noNaN: true, noDefaultInfinity: true }),
      dLon: fc.double({ min: -0.001, max: 0.001, noNaN: true, noDefaultInfinity: true }),
      ele: fc.double({ min: 100, max: 4500, noNaN: true, noDefaultInfinity: true }),
      dtSec: fc.integer({ min: 10, max: 180 }),
    }),
    { minLength: 6, maxLength: 35 },
  ),
  waypoints: fc.array(
    fc.record({
      name: fc.string({ minLength: 1, maxLength: 16 }).filter((s) => s.trim().length > 0),
      description: fc.oneof(
        fc.constant(''),
        fc.constant('Line 1\nLine 2'),
        fc.string({ minLength: 1, maxLength: 30 }),
      ),
      lat: fc.double({ min: 30, max: 40, noNaN: true, noDefaultInfinity: true }),
      lon: fc.double({ min: 100, max: 120, noNaN: true, noDefaultInfinity: true }),
      ele: fc.double({ min: 100, max: 4000, noNaN: true, noDefaultInfinity: true }),
    }),
    { minLength: 0, maxLength: 5 },
  ),
}).map(({ name, steps, waypoints }) => {
  let lat = 35.0;
  let lon = 110.0;
  let tMs = BASE_TIME_MS;
  const pts = steps.map((s, idx) => {
    if (idx > 0) {
      lat += s.dLat;
      lon += s.dLon;
      tMs += s.dtSec * 1000;
    }
    return {
      lat: Number(lat.toFixed(6)),
      lon: Number(lon.toFixed(6)),
      ele: Number(s.ele.toFixed(1)),
      time: new Date(tMs),
    };
  });
  return {
    name: name.trim(),
    tracks: [{ name: 'Main', segments: [pts] }],
    routes: [],
    waypoints: waypoints.map((w) => ({
      name: w.name.trim(),
      description: w.description,
      lat: Number(w.lat.toFixed(6)),
      lon: Number(w.lon.toFixed(6)),
      ele: Number(w.ele.toFixed(1)),
    })),
    areas: [],
  };
});

function assertTrackInvariants(track) {
  assert.ok(Array.isArray(track.tracks));
  for (const trk of track.tracks) {
    assert.ok(Array.isArray(trk.segments));
    for (const seg of trk.segments) {
      assert.ok(seg.length > 0, 'segment must never be empty');
      for (const pt of seg) {
        assert.ok(Number.isFinite(pt.lat) && pt.lat >= -90 && pt.lat <= 90);
        assert.ok(Number.isFinite(pt.lon) && pt.lon >= -180 && pt.lon <= 180);
        if (pt.ele !== undefined) assert.ok(Number.isFinite(pt.ele));
      }
    }
  }
  assert.ok(Array.isArray(track.waypoints));
  for (const wpt of track.waypoints) {
    assert.ok(Number.isFinite(wpt.lat) && wpt.lat >= -90 && wpt.lat <= 90);
    assert.ok(Number.isFinite(wpt.lon) && wpt.lon >= -180 && wpt.lon <= 180);
  }
}

function trackFingerprint(track) {
  return {
    trackCount: track.tracks.length,
    segmentLengths: track.tracks.map((t) => t.segments.map((s) => s.length)),
    firstPoint: track.tracks[0]?.segments[0]?.[0]
      ? [track.tracks[0].segments[0][0].lat, track.tracks[0].segments[0][0].lon]
      : null,
    lastPoint: (() => {
      const lastTrack = track.tracks.at(-1);
      const lastSeg = lastTrack?.segments.at(-1);
      const lastPt = lastSeg?.at(-1);
      return lastPt ? [lastPt.lat, lastPt.lon] : null;
    })(),
    waypointCount: track.waypoints.length,
    waypointNames: track.waypoints.map((w) => w.name),
  };
}

const arbEditorAction = fc.oneof(
  fc.record({ type: fc.constant('reverse') }),
  fc.record({ type: fc.constant('merge') }),
  fc.record({
    type: fc.constant('crop'),
    fromRatio: fc.double({ min: 0.05, max: 0.4, noNaN: true, noDefaultInfinity: true }),
    toRatio: fc.double({ min: 0.6, max: 0.95, noNaN: true, noDefaultInfinity: true }),
  }),
  fc.record({
    type: fc.constant('split'),
    ratio: fc.double({ min: 0.2, max: 0.8, noNaN: true, noDefaultInfinity: true }),
  }),
  fc.record({
    type: fc.constant('simplify'),
    tol: fc.double({ min: 2, max: 30, noNaN: true, noDefaultInfinity: true }),
  }),
  fc.record({ type: fc.constant('smooth') }),
  fc.record({
    type: fc.constant('shift'),
    offsetSec: fc.integer({ min: -3600, max: 3600 }),
  }),
  fc.record({
    type: fc.constant('addWpt'),
    name: fc.constantFrom('Camp', 'Water', 'Pass'),
  }),
  fc.record({
    type: fc.constant('renameWpt'),
    name: fc.constantFrom('Renamed A', 'Renamed B'),
  }),
  fc.record({ type: fc.constant('deleteWpt') }),
);

test('PBT: random editor operation sequences preserve model invariants and fully invert under undo/redo', () => {
  fc.assert(
    fc.property(
      arbTrack,
      fc.array(arbEditorAction, { minLength: 1, maxLength: 16 }),
      (initial, actions) => {
        const store = createTrackEditorStore({ maxHistory: 50 });
        store.enter(initial);
        const initialFp = trackFingerprint(store.getCurrent());

        let appliedCount = 0;
        for (const action of actions) {
          const cur = store.getCurrent();
          let next = null;

          if (action.type === 'reverse') {
            next = reverseTrack(cur).track;
          } else if (action.type === 'merge') {
            if (cur.tracks.length > 1 || (cur.tracks[0]?.segments.length || 0) > 1) {
              next = mergeTrackSegments(cur).track;
            }
          } else if (action.type === 'crop') {
            const total = trackTotalDistance(cur);
            if (total > 200) {
              next = cropTrack(cur, total * action.fromRatio, total * action.toRatio);
            }
          } else if (action.type === 'split') {
            const total = trackTotalDistance(cur);
            if (total > 200 && cur.tracks.length < 4) {
              next = splitTrackAt(cur, total * action.ratio);
            }
          } else if (action.type === 'simplify') {
            next = simplifyTrack(cur, action.tol).track;
          } else if (action.type === 'smooth') {
            next = smoothTrackElevation(cur).track;
          } else if (action.type === 'shift') {
            next = shiftTrackTimestamps(cur, action.offsetSec).track;
          } else if (action.type === 'addWpt') {
            next = addWaypoint(cur, { lat: 35.01, lon: 110.01, name: action.name });
          } else if (action.type === 'renameWpt' && cur.waypoints.length > 0) {
            next = updateWaypoint(cur, 0, { name: action.name });
          } else if (action.type === 'deleteWpt' && cur.waypoints.length > 0) {
            next = deleteWaypoint(cur, 0);
          }

          if (next) {
            assertTrackInvariants(next);
            store.apply(action.type, next);
            appliedCount += 1;
          }
        }

        const endFp = trackFingerprint(store.getCurrent());

        // Undo every applied step and verify exact restoration of initial state
        for (let i = 0; i < appliedCount; i += 1) {
          assert.equal(store.undo(), true);
          assertTrackInvariants(store.getCurrent());
        }
        assert.deepEqual(trackFingerprint(store.getCurrent()), initialFp);
        assert.equal(store.isDirty(), false);

        // Redo every step and verify exact restoration of final state
        for (let i = 0; i < appliedCount; i += 1) {
          assert.equal(store.redo(), true);
        }
        assert.deepEqual(trackFingerprint(store.getCurrent()), endFp);
      },
    ),
    { seed: SEED, numRuns: 80 },
  );
});

test('PBT: forward-appending an earlier-timestamped track never leaves backward-jumping timestamps', () => {
  fc.assert(
    fc.property(
      arbTrack,
      arbTrack,
      fc.integer({ min: 3600, max: 86400 * 10 }),
      (trackA, trackB, earlierSeconds) => {
        const shiftedB = shiftTrackTimestamps(trackB, -earlierSeconds).track;
        const appended = appendExternalTrack(trackA, shiftedB, {
          mergeIntoSingle: true,
          maxMergeGapMeters: 1e7,
        });
        assertTrackInvariants(appended.track);
        assert.equal(appended.merged, true);

        const allPts = appended.track.tracks.flatMap((t) => t.segments.flat());
        let lastTime = -Infinity;
        for (const pt of allPts) {
          if (pt.time instanceof Date && Number.isFinite(pt.time.getTime())) {
            assert.ok(
              pt.time.getTime() >= lastTime,
              `backward timestamp after forward append: ${pt.time.toISOString()} < ${new Date(lastTime).toISOString()}`,
            );
            lastTime = pt.time.getTime();
          }
        }
      },
    ),
    { seed: SEED + 1, numRuns: 60 },
  );
});

test('PBT: simplifyTrack never increases point count, preserves endpoints, and protects prominent summits', () => {
  fc.assert(
    fc.property(
      fc.integer({ min: 12, max: 40 }),
      fc.double({ min: 5, max: 40, noNaN: true, noDefaultInfinity: true }),
      fc.double({ min: 120, max: 600, noNaN: true, noDefaultInfinity: true }),
      (count, tolerance, peakHeight) => {
        const summitIdx = Math.floor(count / 2);
        const pts = Array.from({ length: count }, (_, i) => ({
          lat: 39.9 + i * 0.0005,
          lon: 116.3,
          ele: i === summitIdx ? 1000 + peakHeight : 1000 + (i <= summitIdx ? i * 2 : (count - i) * 2),
        }));
        const source = {
          name: 'Ridge',
          tracks: [{ name: 'Main', segments: [pts] }],
          routes: [],
          waypoints: [],
          areas: [],
        };

        const { track } = simplifyTrack(source, tolerance);
        const out = track.tracks[0].segments[0];

        assert.ok(out.length >= 2 && out.length <= pts.length);
        assert.equal(out[0].lat, pts[0].lat);
        assert.equal(out.at(-1).lat, pts.at(-1).lat);
        assert.ok(
          out.some((p) => p.ele === 1000 + peakHeight),
          'prominent elevation summit must survive simplification',
        );
      },
    ),
    { seed: SEED + 2, numRuns: 100 },
  );
});

test('PBT: GeoJSON serialize -> parse round-trip preserves tracks, elevations, waypoints, and areas', () => {
  const arbArea = fc.record({
    name: fc.constantFrom('Zone A', 'Camp B'),
    baseLat: fc.double({ min: 25, max: 45, noNaN: true, noDefaultInfinity: true }),
    baseLon: fc.double({ min: 100, max: 125, noNaN: true, noDefaultInfinity: true }),
    size: fc.double({ min: 0.002, max: 0.02, noNaN: true, noDefaultInfinity: true }),
  }).map(({ name, baseLat, baseLon, size }) => ({
    name,
    rings: [[
      { lat: Number(baseLat.toFixed(5)), lon: Number(baseLon.toFixed(5)) },
      { lat: Number(baseLat.toFixed(5)), lon: Number((baseLon + size).toFixed(5)) },
      { lat: Number((baseLat + size).toFixed(5)), lon: Number((baseLon + size).toFixed(5)) },
      { lat: Number((baseLat + size).toFixed(5)), lon: Number(baseLon.toFixed(5)) },
    ]],
  }));

  fc.assert(
    fc.property(
      arbTrack,
      fc.array(arbArea, { minLength: 0, maxLength: 2 }),
      (source, areas) => {
        const input = { ...source, areas };
        const serialized = serializeGeoJson(input);
        const parsed = parseGeoJson(serialized);

        assert.equal(parsed.tracks.length, input.tracks.length);
        assert.equal(parsed.tracks[0].segments.length, input.tracks[0].segments.length);

        const inPts = input.tracks[0].segments[0];
        const outPts = parsed.tracks[0].segments[0];
        assert.equal(outPts.length, inPts.length);
        assert.ok(Math.abs(outPts[0].lat - inPts[0].lat) < 1e-5);
        assert.ok(Math.abs(outPts[0].lon - inPts[0].lon) < 1e-5);
        assert.ok(Math.abs(outPts[0].ele - inPts[0].ele) < 0.2);
        assert.ok(Math.abs(outPts.at(-1).lat - inPts.at(-1).lat) < 1e-5);

        assert.equal(parsed.waypoints.length, input.waypoints.length);
        for (let i = 0; i < input.waypoints.length; i += 1) {
          assert.equal(parsed.waypoints[i].name, input.waypoints[i].name);
          assert.equal(parsed.waypoints[i].description || '', input.waypoints[i].description || '');
        }
        assert.equal(parsed.areas.length, input.areas.length);
      },
    ),
    { seed: SEED + 3, numRuns: 80 },
  );
});

test('PBT: serializeKml always emits closed LinearRing coordinates for arbitrary polygons', () => {
  fc.assert(
    fc.property(
      fc.array(
        fc.record({
          lat: fc.double({ min: 20, max: 50, noNaN: true, noDefaultInfinity: true }),
          lon: fc.double({ min: 90, max: 130, noNaN: true, noDefaultInfinity: true }),
        }),
        { minLength: 3, maxLength: 10 },
      ),
      (ring) => {
        const doc = {
          name: 'Area Test',
          tracks: [],
          routes: [],
          waypoints: [],
          areas: [{ name: 'Poly', rings: [ring] }],
        };
        const kml = serializeKml(doc);
        const match = kml.match(/<LinearRing>\s*<coordinates>([^<]+)<\/coordinates>\s*<\/LinearRing>/);
        assert.ok(match, 'expected a LinearRing element in serialized KML');
        const coords = match[1].trim().split(/\s+/);
        assert.ok(coords.length >= 4);
        assert.equal(coords[0], coords.at(-1), 'KML LinearRing must close on its first coordinate');
      },
    ),
    { seed: SEED + 4, numRuns: 80 },
  );
});

test('PBT: parseGeoJson rejects arbitrary malformed strings only with GeoJsonError', () => {
  fc.assert(
    fc.property(fc.string({ minLength: 0, maxLength: 200 }), (raw) => {
      try {
        const res = parseGeoJson(raw);
        assert.ok(res && typeof res === 'object');
      } catch (err) {
        assert.ok(err instanceof GeoJsonError, `unexpected error type: ${err?.name}: ${err?.message}`);
      }
    }),
    { seed: SEED + 5, numRuns: 150 },
  );
});

test('fuzz: track-ops and TrackEditorStore survive degenerate & adversarial inputs without crashing or illegal state', () => {
  const arbBadNumber = fc.oneof(
    fc.constant(Number.NaN),
    fc.constant(Number.POSITIVE_INFINITY),
    fc.constant(Number.NEGATIVE_INFINITY),
    fc.constant(-1e9),
    fc.constant(0),
    fc.constant(1e9),
    fc.double({ min: -5000, max: 50000, noDefaultInfinity: false, noNaN: false }),
  );
  const arbDegenerateTrack = fc.oneof(
    fc.constant({ name: 'Empty', tracks: [], routes: [], waypoints: [], areas: [] }),
    fc.constant({
      name: 'SinglePoint',
      tracks: [{ name: 'T', segments: [[{ lat: 35, lon: 110 }]] }],
      routes: [],
      waypoints: [],
      areas: [],
    }),
    fc.constant({
      name: 'IdenticalPoints',
      tracks: [{
        name: 'T',
        segments: [[
          { lat: 35, lon: 110, ele: 1000, time: new Date(BASE_TIME_MS) },
          { lat: 35, lon: 110, ele: 1000, time: new Date(BASE_TIME_MS) },
          { lat: 35, lon: 110, ele: 1000, time: new Date(BASE_TIME_MS) },
        ]],
      }],
      routes: [],
      waypoints: [{ lat: 35, lon: 110, name: 'W0' }],
      areas: [],
    }),
    arbTrack,
  );

  fc.assert(
    fc.property(
      arbDegenerateTrack,
      arbBadNumber,
      arbBadNumber,
      fc.integer({ min: -10, max: 10 }),
      (doc, numA, numB, wptIndex) => {
        const store = createTrackEditorStore({ maxHistory: 10 });
        store.enter(doc);

        assert.equal(store.undo(), false);
        assert.equal(store.redo(), false);

        const safeOps = [
          () => reverseTrack(doc).track,
          () => mergeTrackSegments(doc).track,
          () => cropTrack(doc, numA, numB),
          () => splitTrackAt(doc, numA),
          () => simplifyTrack(doc, numA).track,
          () => smoothTrackElevation(doc).track,
          () => shiftTrackTimestamps(doc, numA).track,
          () => updateWaypoint(doc, wptIndex, { name: 'X' }),
          () => deleteWaypoint(doc, wptIndex),
        ];

        for (const runOp of safeOps) {
          let result;
          try {
            result = runOp();
          } catch (error) {
            assert.ok(
              !(error instanceof TypeError) && !(error instanceof RangeError),
              `unexpected crash ${error?.constructor?.name}: ${error?.message}`,
            );
            continue;
          }
          if (result) {
            assertTrackInvariants(result);
            store.apply('fuzz', result);
          }
        }

        while (store.undo()) {
          assertTrackInvariants(store.getCurrent());
        }
        assert.equal(store.isDirty(), false);
      },
    ),
    { seed: SEED + 6, numRuns: 100 },
  );
});
