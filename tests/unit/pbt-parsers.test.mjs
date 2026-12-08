// Property-based fuzzing for binary FIT, GeoJSON, and XML GPX parsers using fast-check.
// Verifies malformed, truncated, or adversarial inputs never hang or leak NaN/out-of-range coordinates.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';

import { FitError, isFit, parseFit } from '../../viewer/fit.js';
import { GeoJsonError, parseGeoJson } from '../../viewer/geojson.js';

const FIXTURES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');
const validFitBytes = fs.readFileSync(path.join(FIXTURES, 'synthetic.fit'));

function assertValidGeometry(doc) {
  for (const track of doc.tracks || []) {
    for (const seg of track.segments || []) {
      for (const pt of seg) {
        assert.ok(Number.isFinite(pt.lat) && pt.lat >= -90 && pt.lat <= 90, `invalid lat ${pt.lat}`);
        assert.ok(Number.isFinite(pt.lon) && pt.lon >= -180 && pt.lon <= 180, `invalid lon ${pt.lon}`);
      }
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
    { numRuns: 200 },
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
    { numRuns: 200 },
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
    { numRuns: 200 },
  );
});

test('fuzz: parseGeoJson filters or rejects out-of-range / non-numeric coordinates cleanly', () => {
  const coordArb = fc.tuple(
    fc.oneof(fc.double({ noDefaultInfinity: false, noNaN: false }), fc.constant(null), fc.string({ maxLength: 5 })),
    fc.oneof(fc.double({ noDefaultInfinity: false, noNaN: false }), fc.constant(null), fc.string({ maxLength: 5 })),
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
    { numRuns: 150 },
  );
});
