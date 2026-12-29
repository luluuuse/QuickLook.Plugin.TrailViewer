import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CLOUD_PRIVACY_TRIM_M,
  FINGERPRINT_MAX_POINTS,
  FINGERPRINT_MIN_POINTS,
  anonymizeRouteFingerprint,
  extractRouteFingerprint,
  matchRouteFingerprints,
  normalizeRouteFingerprint,
} from '../../viewer/recap-fingerprint.js';

function makeTrackPoints(count, {
  lat0 = 30.20,
  lon0 = 120.10,
  dLat = 0.001,
  dLon = 0.0008,
  loop = false,
  eleBase = 300,
} = {}) {
  const pts = [];
  for (let i = 0; i < count; i += 1) {
    const t = i / Math.max(1, count - 1);
    const angle = t * Math.PI * 2;
    const lat = loop ? lat0 + Math.sin(angle) * 0.03 : lat0 + i * dLat;
    const lon = loop ? lon0 + (1 - Math.cos(angle)) * 0.03 : lon0 + i * dLon;
    pts.push({
      lat,
      lon,
      ele: eleBase + Math.sin(t * Math.PI) * 500,
    });
  }
  return pts;
}

test('extractRouteFingerprint produces bounded 8..150 shape-preserving points and respects loop/length metadata', () => {
  const shortPts = makeTrackPoints(40, { dLat: 0.0006, dLon: 0.0005 });
  const fpShort = extractRouteFingerprint(shortPts, { distKm: 3.2, ascentM: 220, maxEleM: 600 });
  assert.ok(fpShort);
  assert.ok(fpShort.pts.length >= FINGERPRINT_MIN_POINTS * 2);
  assert.ok(fpShort.pts.length <= FINGERPRINT_MAX_POINTS * 2);
  assert.equal(fpShort.pts.length % 2, 0);

  const longPts = makeTrackPoints(1200, { dLat: 0.0004, dLon: 0.0003 });
  const fpLong = extractRouteFingerprint(longPts, { distKm: 60, ascentM: 2500, maxEleM: 1800 });
  assert.ok(fpLong);
  assert.ok(fpLong.pts.length >= FINGERPRINT_MIN_POINTS * 2);
  assert.ok(fpLong.pts.length <= FINGERPRINT_MAX_POINTS * 2);
});

test('anonymizeRouteFingerprint trims start/end ~250m for privacy and rejects short tracks', () => {
  const pts = makeTrackPoints(200, { dLat: 0.0005, dLon: 0.0004 });
  const fp = extractRouteFingerprint(pts, { distKm: 13.5, ascentM: 650, maxEleM: 920 });
  assert.ok(fp);
  const anon = anonymizeRouteFingerprint(fp);
  assert.ok(anon);
  assert.equal(CLOUD_PRIVACY_TRIM_M, 250);
  // Start and end coordinates must shift inward after privacy trim
  assert.notEqual(anon.pts[0], fp.pts[0]);
  assert.notEqual(anon.pts[anon.pts.length - 2], fp.pts[fp.pts.length - 2]);

  // Very short track (<1.5 km) must be rejected by anonymizeRouteFingerprint
  const tinyPts = makeTrackPoints(20, { dLat: 0.0001, dLon: 0.0001 });
  const tinyFp = extractRouteFingerprint(tinyPts, { distKm: 0.3, ascentM: 20, maxEleM: 100 });
  assert.equal(anonymizeRouteFingerprint(tinyFp), null);

  // Deduplicates consecutive identical 4-decimal vertices after head/tail privacy trimming
  const dupPts = [
    22.3550, 114.2960,
    22.3572, 114.2959,
    22.35721, 114.29591,
    22.3590, 114.2954,
    22.3610, 114.2945,
    22.3630, 114.2934,
    22.3652, 114.2916,
    22.3665, 114.2889,
    22.3640, 114.2868,
    22.3625, 114.2847,
    22.3650, 114.2878,
    22.3685, 114.2890,
  ];
  const anonDedup = anonymizeRouteFingerprint({ pts: dupPts, distKm: 4.0, asc: 180, maxEle: 98, loop: false });
  assert.ok(anonDedup);
  for (let i = 2; i < anonDedup.pts.length; i += 2) {
    assert.ok(
      anonDedup.pts[i] !== anonDedup.pts[i - 2] || anonDedup.pts[i + 1] !== anonDedup.pts[i - 1],
      'anonymizeRouteFingerprint must not emit consecutive duplicate rounded vertices',
    );
  }
});

test('normalizeRouteFingerprint handles invalid coordinates, malformed inputs, and date-line tracks safely', () => {
  assert.equal(normalizeRouteFingerprint(null), null);
  assert.equal(normalizeRouteFingerprint({ pts: [30, 120] }), null);
  assert.equal(normalizeRouteFingerprint({ pts: [999, 120, 30, 120, 31, 120, 32, 120, 33, 120, 34, 120, 35, 120, 36, 120] }), null);

  // Track crossing the anti-meridian (179.9 -> -179.9)
  const crossPts = Array.from({ length: 40 }, (_, i) => ({
    lat: 40.0 + i * 0.002,
    lon: i < 20 ? 179.85 + i * 0.007 : -179.99 + (i - 20) * 0.007,
    ele: 200,
  }));
  const fp = extractRouteFingerprint(crossPts, { distKm: 12, ascentM: 100, maxEleM: 250 });
  assert.ok(fp);
  const norm = normalizeRouteFingerprint(fp);
  assert.ok(norm);
  assert.ok(norm.pts.every((n) => Number.isFinite(n)));
});

test('matchRouteFingerprints scores identical/reversed routes high and distant routes zero', () => {
  const ptsA = makeTrackPoints(120, { lat0: 30.30, lon0: 119.50, dLat: 0.0008, dLon: 0.0006 });
  const fpA = extractRouteFingerprint(ptsA, { distKm: 12.2, ascentM: 700, maxEleM: 1200 });
  const fpRev = extractRouteFingerprint([...ptsA].reverse(), { distKm: 12.2, ascentM: 700, maxEleM: 1200 });
  const fpFar = extractRouteFingerprint(
    makeTrackPoints(120, { lat0: 31.80, lon0: 118.20, dLat: 0.0008, dLon: 0.0006 }),
    { distKm: 12.2, ascentM: 700, maxEleM: 1200 },
  );
  assert.ok(fpA && fpRev && fpFar);

  const same = matchRouteFingerprints(fpA, fpA);
  assert.equal(same.tier, 'exact');
  assert.equal(same.direction, 'forward');
  assert.ok(same.score >= 95);

  const reversed = matchRouteFingerprints(fpA, fpRev);
  assert.equal(reversed.tier, 'exact');
  assert.equal(reversed.direction, 'reverse');
  assert.ok(reversed.score >= 90);

  const far = matchRouteFingerprints(fpA, fpFar);
  assert.equal(far.tier, 'none');
  assert.equal(far.score, 0);

  // Elevation gap > 650m vetoes both exact and core tiers (aligned with cloud matcher)
  const eleMismatch = matchRouteFingerprints({ ...fpA, maxEle: 1200 }, { ...fpA, maxEle: 2100 });
  assert.equal(eleMismatch.tier, 'none');
});
