// Deterministic property-based fuzzing for binary FIT, GeoJSON, GPX, KML, and TCX parsers + serializers.
// Verifies malformed, truncated, or adversarial inputs never hang, crash with unhandled errors,
// or leak NaN / out-of-range coordinates.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';

import { installTestGlobals } from './helpers/xml-dom.mjs';

installTestGlobals();

const { FitError, isFit, parseFit } = await import('../../viewer/fit.js');
const { GeoJsonError, parseGeoJson } = await import('../../viewer/geojson.js');
const { GpxError, parseGpx } = await import('../../viewer/gpx.js');
const { KmlError, parseKml } = await import('../../viewer/kml.js');
const { TcxError, parseTcx } = await import('../../viewer/tcx.js');
const { serializeGpx } = await import('../../viewer/gpx-serializer.js');
const { serializeKml, serializeTcx } = await import('../../viewer/track-serializers.js');

const SEED = 20260401;
const FIXTURES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');
const validFitBytes = fs.readFileSync(path.join(FIXTURES, 'synthetic.fit'));

function assertValidGeometry(doc) {
  assert.ok(doc && typeof doc === 'object');
  for (const track of doc.tracks || []) {
    for (const seg of track.segments || []) {
      for (const pt of seg) {
        assert.ok(Number.isFinite(pt.lat) && pt.lat >= -90 && pt.lat <= 90, `invalid lat ${pt.lat}`);
        assert.ok(Number.isFinite(pt.lon) && pt.lon >= -180 && pt.lon <= 180, `invalid lon ${pt.lon}`);
        if (pt.ele !== undefined) assert.ok(Number.isFinite(pt.ele), `invalid ele ${pt.ele}`);
      }
    }
  }
  for (const route of doc.routes || []) {
    for (const pt of route.points || []) {
      assert.ok(Number.isFinite(pt.lat) && pt.lat >= -90 && pt.lat <= 90, `invalid rte lat ${pt.lat}`);
      assert.ok(Number.isFinite(pt.lon) && pt.lon >= -180 && pt.lon <= 180, `invalid rte lon ${pt.lon}`);
    }
  }
  for (const wpt of doc.waypoints || []) {
    assert.ok(Number.isFinite(wpt.lat) && wpt.lat >= -90 && wpt.lat <= 90, `invalid wpt lat ${wpt.lat}`);
    assert.ok(Number.isFinite(wpt.lon) && wpt.lon >= -180 && wpt.lon <= 180, `invalid wpt lon ${wpt.lon}`);
  }
}

test('fuzz: parseFit never crashes with unhandled errors on arbitrary byte arrays', () => {
  fc.assert(
    fc.property(fc.uint8Array({ minLength: 0, maxLength: 512 }), (bytes) => {
      const detected = isFit(bytes);
      assert.equal(typeof detected, 'boolean');
      try {
        const doc = parseFit(bytes);
        assertValidGeometry(doc);
      } catch (error) {
        assert.ok(error instanceof FitError, `expected FitError, got ${error?.constructor?.name}: ${error?.message}`);
      }
    }),
    { seed: SEED, numRuns: 200 },
  );
});

test('fuzz: parseFit handles random byte mutations and truncations of a valid FIT file cleanly', () => {
  fc.assert(
    fc.property(
      fc.integer({ min: 0, max: validFitBytes.length }),
      fc.array(fc.tuple(fc.integer({ min: 0, max: validFitBytes.length - 1 }), fc.integer({ min: 0, max: 255 })), {
        minLength: 0,
        maxLength: 8,
      }),
      (cutLen, mutations) => {
        const copy = new Uint8Array(validFitBytes.subarray(0, cutLen));
        for (const [idx, val] of mutations) {
          if (idx < copy.length) copy[idx] = val;
        }
        try {
          const doc = parseFit(copy);
          assertValidGeometry(doc);
        } catch (error) {
          assert.ok(error instanceof FitError, `expected FitError, got ${error?.constructor?.name}: ${error?.message}`);
        }
      },
    ),
    { seed: SEED + 1, numRuns: 200 },
  );
});

test('fuzz: parseGeoJson never leaks invalid coordinates on arbitrary strings or JSON payloads', () => {
  fc.assert(
    fc.property(fc.oneof(fc.string({ maxLength: 300 }), fc.jsonValue().map((v) => JSON.stringify(v))), (text) => {
      try {
        const doc = parseGeoJson(text);
        assertValidGeometry(doc);
      } catch (error) {
        assert.ok(
          error instanceof GeoJsonError,
          `expected GeoJsonError, got ${error?.constructor?.name}: ${error?.message}`,
        );
      }
    }),
    { seed: SEED + 2, numRuns: 200 },
  );
});

test('fuzz: parseGeoJson filters or rejects out-of-range / non-numeric coordinates cleanly', () => {
  const coordArb = fc.tuple(
    fc.oneof(
      fc.constantFrom(-180.5, -180.001, 180.001, 180.5, 116.3),
      fc.double({ noDefaultInfinity: false, noNaN: false }),
      fc.constant(null),
      fc.string({ maxLength: 5 }),
    ),
    fc.oneof(
      fc.constantFrom(-91.5, -90.001, 90.001, 91.5, 39.9),
      fc.double({ noDefaultInfinity: false, noNaN: false }),
      fc.constant(null),
      fc.string({ maxLength: 5 }),
    ),
  );
  fc.assert(
    fc.property(fc.array(coordArb, { minLength: 1, maxLength: 12 }), (coords) => {
      const payload = JSON.stringify({
        type: 'FeatureCollection',
        features: [{ type: 'Feature', properties: { name: 'fuzz' }, geometry: { type: 'LineString', coordinates: coords } }],
      });
      try {
        const doc = parseGeoJson(payload);
        assertValidGeometry(doc);
      } catch (error) {
        assert.ok(error instanceof GeoJsonError);
      }
    }),
    { seed: SEED + 3, numRuns: 150 },
  );
});

const arbAdversarialCoord = fc.oneof(
  fc.double({ min: -250, max: 250, noDefaultInfinity: false, noNaN: false }).map(String),
  fc.constantFrom('', 'NaN', 'Infinity', '-Infinity', 'abc', '90.0001', '-180.5', '35.12345'),
);

test('fuzz: parseGpx rejects malformed XML and filters adversarial coordinates with only GpxError', () => {
  const arbGpxXml = fc.oneof(
    fc.string({ maxLength: 260 }),
    fc.array(
      fc.record({
        lat: arbAdversarialCoord,
        lon: arbAdversarialCoord,
        ele: fc.oneof(fc.constant(''), fc.constant('NaN'), fc.constant('Infinity'), fc.double({ min: -500, max: 9000 }).map(String)),
        time: fc.constantFrom('', 'not-a-date', '2026-01-01T00:00:00Z', '9999-99-99T99:99:99Z'),
      }),
      { minLength: 0, maxLength: 8 },
    ).map((pts) => {
      const body = pts.map((p) => `<trkpt lat="${p.lat}" lon="${p.lon}"><ele>${p.ele}</ele><time>${p.time}</time></trkpt>`).join('');
      return `<?xml version="1.0"?><gpx version="1.1"><trk><trkseg>${body}</trkseg></trk></gpx>`;
    }),
  );

  fc.assert(
    fc.property(arbGpxXml, (xml) => {
      try {
        const doc = parseGpx(xml);
        assertValidGeometry(doc);
      } catch (error) {
        assert.ok(error instanceof GpxError, `expected GpxError, got ${error?.constructor?.name}: ${error?.message}`);
      }
    }),
    { seed: SEED + 4, numRuns: 200 },
  );
});

test('fuzz: parseKml rejects malformed XML and filters adversarial coordinates with only KmlError', () => {
  const arbKmlXml = fc.oneof(
    fc.string({ maxLength: 260 }),
    fc.array(
      fc.tuple(arbAdversarialCoord, arbAdversarialCoord, arbAdversarialCoord),
      { minLength: 0, maxLength: 8 },
    ).map((tuples) => {
      const coords = tuples.map(([lon, lat, ele]) => `${lon},${lat},${ele}`).join(' ');
      return `<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><LineString><coordinates>${coords}</coordinates></LineString></Placemark></Document></kml>`;
    }),
  );

  fc.assert(
    fc.property(arbKmlXml, (xml) => {
      try {
        const doc = parseKml(xml);
        assertValidGeometry(doc);
      } catch (error) {
        assert.ok(
          error instanceof KmlError || error instanceof GpxError,
          `expected KmlError/GpxError, got ${error?.constructor?.name}: ${error?.message}`,
        );
      }
    }),
    { seed: SEED + 5, numRuns: 200 },
  );
});

test('fuzz: parseTcx rejects malformed XML and filters adversarial trackpoints with only TcxError', () => {
  const arbTcxXml = fc.oneof(
    fc.string({ maxLength: 260 }),
    fc.array(
      fc.record({
        lat: arbAdversarialCoord,
        lon: arbAdversarialCoord,
        ele: arbAdversarialCoord,
        hr: fc.constantFrom('', '0', '145', '255', '-10', 'NaN'),
      }),
      { minLength: 0, maxLength: 8 },
    ).map((pts) => {
      const tps = pts.map((p) => (
        `<Trackpoint><Position><LatitudeDegrees>${p.lat}</LatitudeDegrees><LongitudeDegrees>${p.lon}</LongitudeDegrees></Position>`
        + `<AltitudeMeters>${p.ele}</AltitudeMeters><HeartRateBpm><Value>${p.hr}</Value></HeartRateBpm></Trackpoint>`
      )).join('');
      return `<?xml version="1.0"?><TrainingCenterDatabase><Activities><Activity Sport="Hiking"><Lap><Track>${tps}</Track></Lap></Activity></Activities></TrainingCenterDatabase>`;
    }),
  );

  fc.assert(
    fc.property(arbTcxXml, (xml) => {
      try {
        const doc = parseTcx(xml);
        assertValidGeometry(doc);
      } catch (error) {
        assert.ok(
          error instanceof TcxError || error instanceof GpxError,
          `expected TcxError/GpxError, got ${error?.constructor?.name}: ${error?.message}`,
        );
      }
    }),
    { seed: SEED + 6, numRuns: 200 },
  );
});

test('PBT: GPX, KML, and TCX serialize -> parse round-trips survive XML special characters and preserve valid geometry', () => {
  const arbXmlText = fc.constantFrom(
    'Ridge & Camp',
    'Pass <1> "High"',
    "Snow's Col > 3000m",
    '雪山营地 & 补给点',
  );
  const arbSafeDoc = fc.record({
    name: arbXmlText,
    pts: fc.array(
      fc.record({
        lat: fc.double({ min: 25, max: 45, noNaN: true, noDefaultInfinity: true }).map((v) => Number(v.toFixed(5))),
        lon: fc.double({ min: 95, max: 125, noNaN: true, noDefaultInfinity: true }).map((v) => Number(v.toFixed(5))),
        ele: fc.double({ min: 100, max: 5000, noNaN: true, noDefaultInfinity: true }).map((v) => Number(v.toFixed(1))),
      }),
      { minLength: 2, maxLength: 12 },
    ),
    wptName: arbXmlText,
    wptDesc: arbXmlText,
  }).map(({ name, pts, wptName, wptDesc }) => {
    const baseMs = Date.parse('2026-06-01T00:00:00Z');
    return {
      name,
      tracks: [{
        name,
        segments: [pts.map((p, i) => ({ ...p, time: new Date(baseMs + i * 60000) }))],
      }],
      routes: [],
      waypoints: [{ lat: pts[0].lat, lon: pts[0].lon, ele: pts[0].ele, name: wptName, description: wptDesc }],
      areas: [],
    };
  });

  fc.assert(
    fc.property(arbSafeDoc, (doc) => {
      const gpxParsed = parseGpx(serializeGpx(doc));
      const kmlParsed = parseKml(serializeKml(doc));
      const tcxParsed = parseTcx(serializeTcx(doc));

      for (const parsed of [gpxParsed, kmlParsed, tcxParsed]) {
        assertValidGeometry(parsed);
        assert.equal(parsed.tracks[0].segments[0].length, doc.tracks[0].segments[0].length);
      }
      assert.equal(gpxParsed.waypoints[0].name, doc.waypoints[0].name);
      assert.equal(kmlParsed.waypoints[0].name, doc.waypoints[0].name);
    }),
    { seed: SEED + 7, numRuns: 80 },
  );
});
