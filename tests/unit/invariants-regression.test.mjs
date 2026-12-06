import test from 'node:test';
import assert from 'node:assert/strict';

import { detectJourneyDays } from '../../viewer/day-analysis.js';
import { latLonToTilePixel, sampleElevationAt } from '../../viewer/dem-elevation.js';
import { movementSummary, routeDirectionSamples } from '../../viewer/track-analysis.js';
import { createPointIndex } from '../../viewer/spatial.js';
import { coordinateTargets } from '../../viewer/coordinates.js';
import { computeSunTimes, analyseSolarProfile } from '../../viewer/sun-times.js';
import { sampleScreenPoints } from '../../viewer/waypoint-sampling.js';
import { summarize } from '../../viewer/gpx.js';
import { parseGeoJson } from '../../viewer/geojson.js';
import { trackColorCapabilities, trackColorRange } from '../../viewer/track-color.js';
import { sortWaypointsAlongTrack, sortWaypointsByRoute } from '../../viewer/track-ops-waypoints.js';
import { createTrackEditorStore } from '../../viewer/track-editor-store.js';
import { loadCustomLayers, normalizeEntry } from '../../viewer/custom-layers.js';
import { readStored } from '../../viewer/storage.js';
import { createHostBridge } from '../../viewer/host-bridge.js';

test('day-analysis recognizes high-confidence camp waypoints from classifyWaypoint', () => {
  const points = [];
  const samples = [];
  const total = 16000;
  for (let i = 0; i <= 160; i += 1) {
    const along = i * 100;
    points.push({ lat: 30 + i * 0.0009, lon: 120, along });
    samples.push({ along, ele: 1000 });
  }
  // Name matches waypoint-insights camp rule ('Tent Site') but not CAMP_NAME_POSITIVE.
  const waypoints = [{ lat: 30 + 80 * 0.0009, lon: 120, name: 'Tent Site Alpha', description: '' }];
  const result = detectJourneyDays(points, samples, total, waypoints);
  assert.ok(result, 'should detect 2 journey days using classifyWaypoint camp fallback');
  assert.equal(result.days.length, 2);
});

test('dem-elevation latLonToTilePixel terminates on huge longitude and rejects null coords', async () => {
  const tile = latLonToTilePixel(30, 1e19, 12);
  assert.ok(Number.isFinite(tile.x) && tile.x >= 0 && tile.x < 4096);
  assert.ok(Number.isFinite(tile.y) && tile.y >= 0 && tile.y < 4096);
  const nullSample = await sampleElevationAt(null, null);
  assert.equal(nullSample, null);
});

test('track-analysis routeDirectionSamples terminates on sub-ulp interval and clears segment boundary', () => {
  const samples = routeDirectionSamples([[{ lat: 0, lon: 0 }, { lat: 0, lon: 0.01 }]], { interval: 1e-13 });
  assert.ok(Array.isArray(samples));

  const tracks = [{
    name: 'T',
    segments: [
      [
        { lat: 0, lon: 0, time: new Date(0) },
        { lat: 0, lon: 0.0001, time: new Date(10000) },
      ],
      [
        { lat: 0, lon: 0.0001, time: new Date(10000) },
        { lat: 0, lon: 0.0005, time: new Date(20000) },
      ],
    ],
  }];
  const summary = movementSummary(tracks);
  assert.equal(summary.movingDurationSeconds, 20);
  assert.equal(summary.pausedSeconds, 0);
});

test('spatial k-d tree ignores NaN points instead of hiding valid points', () => {
  const idx = createPointIndex([{ lat: 30, lon: 120 }, { lat: 30, lon: Number.NaN }]);
  const found = idx.within({ south: 29, west: 119, north: 31, east: 121 });
  assert.equal(found.length, 1);
  assert.equal(found[0].lon, 120);
});

test('coordinates and sun-times reject null coordinates and capture multi-day solar transitions', () => {
  const targets = coordinateTargets({
    tracks: [{ name: 'T', segments: [[{ lat: null, lon: null }]] }],
    routes: [],
    waypoints: [],
  });
  assert.equal(targets.start, null);
  assert.equal(targets.center, null);

  const nullSun = computeSunTimes(null, null, new Date('2026-06-01T00:00:00Z'));
  assert.equal(nullSun.sunrise, null);

  const profile = analyseSolarProfile([
    { lat: 30, lon: 0, along: 0, time: new Date('2026-06-01T10:00:00Z') },
    { lat: 30, lon: 0, along: 1000, time: new Date('2026-06-03T10:00:00Z') },
  ], 1000);
  assert.ok(profile && profile.events.length >= 6, 'should include intermediate day solar events');
});

test('waypoint-sampling skips non-finite projected points', () => {
  const accepted = sampleScreenPoints(
    [{ id: 'bad' }, { id: 'ok' }],
    (item) => (item.id === 'bad' ? { x: Number.NaN, y: Number.NaN } : { x: 10, y: 10 }),
    { bounds: { x: 800, y: 600 }, occupied: [] },
  );
  assert.equal(accepted.length, 1);
  assert.equal(accepted[0].item.id, 'ok');
});

test('partial missing elevation in GeoJSON and null ele does not poison summarize() elevation flag', () => {
  const geo = parseGeoJson(JSON.stringify({
    type: 'LineString',
    coordinates: [[120.0, 30.0, 500], [120.01, 30.01], [120.02, 30.02, 800]],
  }));
  const geoSummary = summarize(geo);
  assert.equal(geoSummary.elevation, true);

  const nullEleSummary = summarize({
    tracks: [{
      name: 'T',
      segments: [[
        { lat: 30.0, lon: 120.0, ele: 500 },
        { lat: 30.01, lon: 120.01, ele: null },
        { lat: 30.02, lon: 120.02, ele: 800 },
      ]],
    }],
    routes: [],
    waypoints: [],
  });
  assert.equal(nullEleSummary.elevation, true);
});

test('track-color excludes Garmin 255 heart-rate sentinel', () => {
  const gpx = {
    tracks: [{
      name: 'T',
      segments: [[
        { lat: 30, lon: 120, heartRate: 255 },
        { lat: 30.001, lon: 120, heartRate: 255 },
      ]],
    }],
  };
  assert.equal(trackColorCapabilities(gpx).heartRate, false);
  assert.equal(trackColorRange(gpx.tracks, 'heartRate').valid, false);
});

test('sortWaypointsAlongTrack does not poison routeSortCache with stale indices', () => {
  const parsed = {
    tracks: [{ name: 'T', segments: [[{ lat: 30.0, lon: 120.0 }, { lat: 30.01, lon: 120.0 }]] }],
    routes: [],
    waypoints: [
      { lat: 30.01, lon: 120.0, name: 'End' },
      { lat: 30.0, lon: 120.0, name: 'Start' },
    ],
  };
  const { track } = sortWaypointsAlongTrack(parsed);
  const reordered = sortWaypointsByRoute(track);
  assert.equal(reordered[0].wpt.name, 'Start');
  assert.equal(reordered[0].index, 0);
  assert.equal(reordered[1].wpt.name, 'End');
  assert.equal(reordered[1].index, 1);
});

test('track-editor-store reset clears dirty flag when unsaved', () => {
  const original = {
    name: 'T',
    tracks: [{ name: 'T', segments: [[{ lat: 30, lon: 120 }, { lat: 30.01, lon: 120 }]] }],
    routes: [],
    waypoints: [],
  };
  const edited = {
    name: 'T',
    tracks: [{ name: 'T', segments: [[{ lat: 30, lon: 120 }, { lat: 30.02, lon: 120 }]] }],
    routes: [],
    waypoints: [],
  };
  const store = createTrackEditorStore();
  store.enter(original);
  store.apply('edit', edited);
  assert.equal(store.isDirty(), true);
  assert.equal(store.reset(), true);
  assert.equal(store.isDirty(), false);
  assert.equal(store.reset(), false);
});

test('custom-layers prefixes built-in IDs and deduplicates entries', () => {
  const normalized = normalizeEntry({ id: 'road.osm', name: 'Hijack', url: 'https://example.com/{z}/{x}/{y}.png' });
  assert.ok(normalized && normalized.id.startsWith('custom.'));
  const loaded = loadCustomLayers(() => '[]', [
    { id: 'custom.dup', name: 'First', url: 'https://a.example.com/{z}/{x}/{y}.png' },
    { id: 'custom.dup', name: 'Second', url: 'https://b.example.com/{z}/{x}/{y}.png' },
  ]);
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].name, 'First');
});

test('storage readStored preserves legacy value when setItem throws quota error', () => {
  const prevStorage = globalThis.localStorage;
  const legacyKey = `${['gpx', 'viewer'].join('')}.pref`;
  try {
    globalThis.localStorage = {
      getItem: (k) => (k === legacyKey ? 'saved-value' : null),
      setItem: () => { throw new Error('QuotaExceededError'); },
      removeItem: () => {},
    };
    assert.equal(readStored('pref'), 'saved-value');
  } finally {
    globalThis.localStorage = prevStorage;
  }
});

test('host-bridge trackImportResult rejects missing chunks instead of silently truncating', async () => {
  const prevWindow = globalThis.window;
  const posted = [];
  const listeners = [];
  try {
    globalThis.window = {
      chrome: {
        webview: {
          postMessage: (m) => posted.push(m),
          addEventListener: (_ev, fn) => listeners.push(fn),
        },
      },
    };
    const bridge = createHostBridge();
    bridge.installViewerMessages({});
    const emit = (data) => listeners.forEach((fn) => fn({ data }));
    const promise = bridge.importExternalTrack({ mode: 'dialog' });
    const id = posted[0].split('\t')[1];
    emit(`trackImportChunk\t${id}\t0\t2\tAAAA`);
    // Intentionally omit chunk 1
    emit(`trackImportResult\t${id}\t0\ttest.gpx\t`);
    const res = await promise;
    assert.equal(res.ok, false);
    assert.equal(res.detail, 'decode failed');
  } finally {
    globalThis.window = prevWindow;
  }
});
