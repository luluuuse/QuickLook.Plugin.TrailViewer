// Golden snapshot tests for real parsers (GPX, KML, FIT, TCX, GeoJSON),
// analytics (route-model, profile, splits, climbs, movement), and serializers.
// Run with UPDATE_SNAPSHOTS=1 to intentionally regenerate tests/fixtures/golden-snapshots.json.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { installTestGlobals } from './helpers/xml-dom.mjs';

installTestGlobals();

const { parseGpx, summarize } = await import('../../viewer/gpx.js');
const { parseKml } = await import('../../viewer/kml.js');
const { parseFit } = await import('../../viewer/fit.js');
const { parseTcx } = await import('../../viewer/tcx.js');
const { parseGeoJson } = await import('../../viewer/geojson.js');
const { createRouteModel } = await import('../../viewer/route-model.js');
const { analyse } = await import('../../viewer/profile.js');
const { analyseSplits } = await import('../../viewer/split-analysis.js');
const { detectClimbs } = await import('../../viewer/climb-analysis.js');
const { movementSummary } = await import('../../viewer/track-analysis.js');
const { serializeGpx } = await import('../../viewer/gpx-serializer.js');
const { serializeGeoJson, serializeKml, serializeTcx } = await import('../../viewer/track-serializers.js');

const FIXTURES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');
const SNAPSHOT_PATH = path.join(FIXTURES, 'golden-snapshots.json');
const UPDATE_SNAPSHOTS = process.env.UPDATE_SNAPSHOTS === '1';

function round(value, digits = 1) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function buildElevationSamples(routeModel) {
  const samples = [];
  const source = routeModel.tracks.length > 0 ? routeModel.tracks : routeModel.routes;
  for (let segIdx = 0; segIdx < source.length; segIdx += 1) {
    const line = source[segIdx];
    for (let i = 0; i < line.points.length; i += 1) {
      const pt = line.points[i];
      if (typeof pt.ele === 'number' && Number.isFinite(pt.ele)) {
        samples.push({
          along: line.startMeters + (line.cumulative[i] || 0),
          ele: pt.ele,
          segmentIndex: segIdx,
        });
      }
    }
  }
  return samples;
}

function snapshotTrackDocument(doc) {
  const route = createRouteModel(doc);
  const summary = summarize(doc, route);
  const eleSamples = buildElevationSamples(route);
  const profile = eleSamples.length >= 2 ? analyse(eleSamples) : null;
  const splits = analyseSplits(doc);
  const climbs = profile ? detectClimbs(profile.samples) : [];
  const move = movementSummary(doc.tracks);

  let heartRatePoints = 0;
  for (const track of doc.tracks || []) {
    for (const seg of track.segments || []) {
      for (const pt of seg) {
        if (typeof pt.heartRate === 'number' && Number.isFinite(pt.heartRate)) {
          heartRatePoints += 1;
        }
      }
    }
  }

  return {
    tracks: summary.tracks,
    segments: summary.segments,
    routes: summary.routes,
    waypoints: summary.waypoints,
    areas: summary.areas || 0,
    points: summary.points,
    distanceMeters: round(summary.distanceMeters, 1),
    elevation: Boolean(summary.elevation),
    heartRatePoints,
    profile: profile ? {
      min: round(profile.min, 1),
      max: round(profile.max, 1),
      ascent: profile.ascent,
      descent: profile.descent,
      rawAscent: profile.rawAscent,
      rawDescent: profile.rawDescent,
      breaks: profile.breaks.length,
    } : null,
    splits: {
      count: splits.splits.length,
      first: splits.splits[0] ? {
        distanceMeters: round(splits.splits[0].distanceMeters, 1),
        ascentMeters: round(splits.splits[0].ascentMeters, 1),
        descentMeters: round(splits.splits[0].descentMeters, 1),
        movingSeconds: splits.splits[0].movingSeconds ?? null,
      } : null,
    },
    climbs: climbs.map((c) => ({
      ascent: Math.round(c.ascent),
      lengthMeters: Math.round(c.lengthMeters),
      avgGradePercent: round(c.avgGrade * 100, 1),
    })),
    movement: move ? {
      observedSeconds: Math.round(move.observedSeconds || 0),
      movingDurationSeconds: move.movingDurationSeconds != null ? Math.round(move.movingDurationSeconds) : null,
      pausedSeconds: Math.round(move.pausedSeconds || 0),
      stops: move.stops || 0,
      gaps: move.gaps || 0,
      anomalies: move.anomalies || 0,
    } : null,
  };
}

function loadGoldenFixture(fileName) {
  const fullPath = path.join(FIXTURES, fileName);
  if (fileName.endsWith('.fit')) return parseFit(fs.readFileSync(fullPath));
  if (fileName.endsWith('.kml')) return parseKml(fs.readFileSync(fullPath, 'utf8'));
  return parseGpx(fs.readFileSync(fullPath, 'utf8'));
}

const GOLDEN_FIXTURES = [
  '2026-02-01-alpine-snow-traverse-1793781751910.gpx',
  'steep-climb.gpx',
  'multi-segment.gpx',
  'heart-rate.gpx',
  'kml-gxtrack.kml',
  'synthetic.fit',
];

function computeAllSnapshots() {
  const fixtures = {};
  for (const name of GOLDEN_FIXTURES) {
    fixtures[name] = snapshotTrackDocument(loadGoldenFixture(name));
  }

  // Canonical multi-format serializer round-trip snapshot
  const canonicalDoc = {
    name: 'Golden Ridge & Pass',
    tracks: [{
      name: 'Main Ridge',
      segments: [[
        { lat: 30.1000, lon: 102.2000, ele: 2400.5, heartRate: 132, time: new Date('2026-05-01T00:00:00Z') },
        { lat: 30.1045, lon: 102.2030, ele: 2520.0, heartRate: 148, time: new Date('2026-05-01T00:10:00Z') },
        { lat: 30.1090, lon: 102.2060, ele: 2680.5, heartRate: 156, time: new Date('2026-05-01T00:22:00Z') },
        { lat: 30.1135, lon: 102.2090, ele: 2590.0, heartRate: 141, time: new Date('2026-05-01T00:34:00Z') },
      ]],
    }],
    routes: [],
    waypoints: [
      { lat: 30.1090, lon: 102.2060, ele: 2680.5, name: 'Pass <A&B>', description: 'Windy "col"' },
    ],
    areas: [{
      name: 'Camp Zone',
      rings: [[
        { lat: 30.100, lon: 102.200 },
        { lat: 30.100, lon: 102.202 },
        { lat: 30.102, lon: 102.202 },
        { lat: 30.102, lon: 102.200 },
      ]],
    }],
  };

  const serializers = {
    gpx: snapshotTrackDocument(parseGpx(serializeGpx(canonicalDoc))),
    kml: snapshotTrackDocument(parseKml(serializeKml(canonicalDoc))),
    tcx: snapshotTrackDocument(parseTcx(serializeTcx(canonicalDoc))),
    geojson: snapshotTrackDocument(parseGeoJson(serializeGeoJson(canonicalDoc))),
  };

  return { fixtures, serializers };
}

test('golden: parser, analytics, and multi-format serializer snapshots match tests/fixtures/golden-snapshots.json', () => {
  const actual = computeAllSnapshots();
  if (UPDATE_SNAPSHOTS || !fs.existsSync(SNAPSHOT_PATH)) {
    fs.writeFileSync(SNAPSHOT_PATH, `${JSON.stringify(actual, null, 2)}\n`, 'utf8');
  }
  const expected = JSON.parse(fs.readFileSync(SNAPSHOT_PATH, 'utf8'));
  assert.deepEqual(actual, expected);
});

test('golden: steep-climb.gpx and flat-city.gpx preserve ascent contrast with real parseGpx', () => {
  const steep = snapshotTrackDocument(loadGoldenFixture('steep-climb.gpx'));
  const flat = snapshotTrackDocument(loadGoldenFixture('flat-city.gpx'));
  assert.ok(steep.points >= 2 && flat.points >= 2);
  assert.ok(
    steep.profile.ascent > flat.profile.ascent,
    `steep (${steep.profile.ascent}) should exceed flat (${flat.profile.ascent})`,
  );
});
