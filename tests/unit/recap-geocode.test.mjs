import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: (k) => { store.delete(k); },
  clear: () => { store.clear(); },
};

import {
  _resetPeakStoreForTests,
  applySavedTrackNames,
  coordCacheKey,
  parseAndApplyAiBatchImport,
  saveCustomName,
} from '../../viewer/recap-geocode.js';
import { extractRouteFingerprint } from '../../viewer/recap-fingerprint.js';

test('coordCacheKey quantizes nearby coordinates consistently and ignores invalid input', () => {
  assert.equal(coordCacheKey(null), '');
  assert.equal(coordCacheKey({ lat: NaN, lon: 120 }), '');
  const k1 = coordCacheKey({ lat: 30.25001, lon: 120.15001 });
  const k2 = coordCacheKey({ lat: 30.25004, lon: 120.15004 });
  assert.ok(k1.length > 0);
  assert.equal(k1, k2);
});

test('saveCustomName persists custom route name and applySavedTrackNames restores it while filtering commercial POIs', () => {
  store.clear();
  _resetPeakStoreForTests();

  const pts = Array.from({ length: 100 }, (_, i) => ({
    lat: 30.40 + i * 0.0007,
    lon: 119.60 + i * 0.0005,
    ele: 400 + i * 3,
  }));
  const routeFingerprint = extractRouteFingerprint(pts, { distKm: 9.8, ascentM: 520, maxEleM: 980 });
  const track = {
    fingerprint: 'track-fp-alpha',
    baseSmartNameZh: '未命名轨迹',
    baseSmartNameEn: 'Untitled Track',
    baseNameSource: 'fallback',
    smartNameZh: '未命名轨迹',
    smartNameEn: 'Untitled Track',
    nameSource: 'fallback',
    routeFingerprint,
  };

  saveCustomName(track.fingerprint, '清凉峰北坡穿越', track);
  const reloaded = [{ ...track }];
  applySavedTrackNames(reloaded);
  assert.equal(reloaded[0].smartNameZh, '清凉峰北坡穿越');
  assert.equal(reloaded[0].nameSource, 'custom');

  // Commercial POI name should be filtered out on apply
  saveCustomName('track-fp-poi', '全季酒店', { fingerprint: 'track-fp-poi' });
  const poiTrack = [{
    fingerprint: 'track-fp-poi',
    baseSmartNameZh: '西湖群山',
    baseSmartNameEn: 'West Lake Hills',
    baseNameSource: 'peak',
    smartNameZh: '西湖群山',
    smartNameEn: 'West Lake Hills',
    nameSource: 'peak',
  }];
  applySavedTrackNames(poiTrack);
  assert.equal(poiTrack[0].smartNameZh, '西湖群山');
  assert.equal(poiTrack[0].nameSource, 'peak');
});

test('parseAndApplyAiBatchImport parses numbered responses and skips commercial POI entries', () => {
  store.clear();
  _resetPeakStoreForTests();

  const tracks = [
    { fingerprint: 'fp-a', smartNameZh: '2026-01-01', smartNameEn: '2026-01-01', nameSource: 'fallback' },
    { fingerprint: 'fp-b', smartNameZh: '2026-02-01', smartNameEn: '2026-02-01', nameSource: 'fallback' },
    { fingerprint: 'fp-c', smartNameZh: '2026-03-01', smartNameEn: '2026-03-01', nameSource: 'fallback' },
  ];
  const raw = [
    '1. 莫干山大环线',
    '2. 武功山反穿',
    '3. 星巴克咖啡',
  ].join('\n');

  const updated = parseAndApplyAiBatchImport(raw, tracks);
  assert.equal(updated, 2);
  assert.equal(tracks[0].smartNameZh, '莫干山大环线');
  assert.equal(tracks[1].smartNameZh, '武功山反穿');
  assert.equal(tracks[2].smartNameZh, '2026-03-01');
});
