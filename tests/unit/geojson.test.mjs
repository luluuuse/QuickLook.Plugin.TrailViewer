import test from 'node:test';
import assert from 'node:assert/strict';
import { parseGeoJson, GeoJsonError, isGeoJsonText } from '../../viewer/geojson.js';
import { serializeGeoJson } from '../../viewer/track-serializers.js';

test('parseGeoJson round-trips serializeGeoJson with tracks, waypoints, and areas', () => {
  const source = {
    name: 'West Lake Loop',
    description: 'Morning trail run',
    activityType: 'trail_running',
    tracks: [
      {
        name: 'Main Loop',
        segments: [
          [
            { lat: 30.2512, lon: 120.1411, ele: 42.5, time: new Date('2026-10-01T08:00:00Z') },
            { lat: 30.2588, lon: 120.1499, ele: 128.2, time: new Date('2026-10-01T08:12:00Z') },
          ],
          [
            { lat: 30.2610, lon: 120.1550, ele: 95.0, time: new Date('2026-10-01T08:20:00Z') },
            { lat: 30.2650, lon: 120.1600, ele: 60.0, time: new Date('2026-10-01T08:30:00Z') },
          ],
        ],
      },
    ],
    routes: [],
    waypoints: [
      {
        lat: 30.2588,
        lon: 120.1499,
        ele: 128.2,
        name: 'Summit Pavilion',
        description: 'Great view',
        time: new Date('2026-10-01T08:12:00Z'),
      },
    ],
    areas: [
      {
        name: 'Camp Zone',
        rings: [[
          { lat: 30.25, lon: 120.14 },
          { lat: 30.25, lon: 120.15 },
          { lat: 30.26, lon: 120.15 },
        ]],
      },
    ],
  };

  const jsonText = serializeGeoJson(source);
  assert.equal(isGeoJsonText(jsonText), true);

  const parsed = parseGeoJson(jsonText);
  assert.equal(parsed.format, 'geojson');
  assert.equal(parsed.name, 'West Lake Loop');
  assert.equal(parsed.activityType, 'trail_running');
  assert.equal(parsed.tracks.length, 1);
  assert.equal(parsed.tracks[0].segments.length, 2);
  assert.equal(parsed.tracks[0].segments[0][1].ele, 128.2);
  assert.equal(parsed.waypoints.length, 1);
  assert.equal(parsed.waypoints[0].name, 'Summit Pavilion');
  assert.equal(parsed.waypoints[0].ele, 128.2);
  assert.equal(parsed.areas.length, 1);
  assert.equal(parsed.areas[0].name, 'Camp Zone');
});

test('parseGeoJson supports bare geometry, coordTimes, heartRates, and rejects invalid inputs', () => {
  const feature = JSON.stringify({
    type: 'Feature',
    properties: {
      name: 'Ridge Line',
      times: ['2026-10-01T06:00:00Z', '2026-10-01T06:05:00Z'],
      heartRates: [132, 148],
    },
    geometry: {
      type: 'LineString',
      coordinates: [[120.1, 30.2, 500], [120.12, 30.22, 620]],
    },
  });
  const parsed = parseGeoJson(feature);
  assert.equal(parsed.tracks[0].segments[0][0].heartRate, 132);
  assert.equal(parsed.tracks[0].segments[0][1].heartRate, 148);
  assert.equal(parsed.tracks[0].segments[0][0].time.toISOString(), '2026-10-01T06:00:00.000Z');

  const bare = parseGeoJson(JSON.stringify({
    type: 'LineString',
    coordinates: [[120.1, 30.2], [120.2, 30.3]],
  }));
  assert.equal(bare.tracks.length, 1);

  assert.throws(() => parseGeoJson('not json'), GeoJsonError);
  assert.throws(() => parseGeoJson('{"type":"FeatureCollection","features":[]}'), GeoJsonError);

  // Malformed/partial geometries must be safely ignored or throw GeoJsonError, never TypeError.
  const partial = parseGeoJson(JSON.stringify({
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', properties: null, geometry: null },
      { type: 'Feature', properties: { name: 'Bad coords' }, geometry: { type: 'LineString', coordinates: 'invalid' } },
      { type: 'Feature', properties: { name: 'Valid' }, geometry: { type: 'LineString', coordinates: [[120.1, 30.2], [120.2, 30.3]] } },
    ],
  }));
  assert.equal(partial.tracks.length, 1);
});
