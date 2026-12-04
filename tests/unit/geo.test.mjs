import test from 'node:test';
import assert from 'node:assert/strict';
import {
  distanceMeters,
  bearingDegrees,
  isInChinaMainland,
  wgs84ToGcj02,
} from '../../viewer/geo.js';

test('wgs84ToGcj02 shifts mainland China coordinates accurately (Beijing & Hangzhou)', () => {
  // Tiananmen Square, Beijing (WGS-84)
  const bj = wgs84ToGcj02(39.908722, 116.397496);
  assert.equal(bj.shifted, true);
  assert.ok(Math.abs(bj.lat - 39.91012) < 0.0005, `unexpected Beijing lat: ${bj.lat}`);
  assert.ok(Math.abs(bj.lon - 116.40374) < 0.0005, `unexpected Beijing lon: ${bj.lon}`);
  const bjOffset = distanceMeters({ lat: 39.908722, lon: 116.397496 }, bj);
  assert.ok(bjOffset > 400 && bjOffset < 700, `unexpected Beijing offset meters: ${bjOffset}`);

  // West Lake, Hangzhou (WGS-84)
  const hz = wgs84ToGcj02(30.245123, 120.148912);
  assert.equal(hz.shifted, true);
  assert.ok(hz.lat < 30.245123 && hz.lon > 120.148912);
  const hzOffset = distanceMeters({ lat: 30.245123, lon: 120.148912 }, hz);
  assert.ok(hzOffset > 350 && hzOffset < 700, `unexpected Hangzhou offset meters: ${hzOffset}`);
});

test('wgs84ToGcj02 leaves overseas and Taiwan coordinates unchanged', () => {
  const zurich = wgs84ToGcj02(47.3769, 8.5417);
  assert.deepEqual(zurich, { lat: 47.3769, lon: 8.5417, shifted: false });

  const tokyo = wgs84ToGcj02(35.6762, 139.6503);
  assert.deepEqual(tokyo, { lat: 35.6762, lon: 139.6503, shifted: false });

  const taipei = wgs84ToGcj02(25.0330, 121.5654);
  assert.deepEqual(taipei, { lat: 25.0330, lon: 121.5654, shifted: false });
  assert.equal(isInChinaMainland(25.0330, 121.5654), false);
});

test('distanceMeters and bearingDegrees basic sanity', () => {
  const dist = distanceMeters({ lat: 30, lon: 120 }, { lat: 30, lon: 120.01 });
  assert.ok(dist > 950 && dist < 970);
  const bearing = bearingDegrees({ lat: 30, lon: 120 }, { lat: 31, lon: 120 });
  assert.ok(Math.abs(bearing - 0) < 0.01);
});
