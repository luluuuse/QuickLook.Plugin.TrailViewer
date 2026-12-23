import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: (k) => { store.delete(k); },
  clear: () => { store.clear(); },
};
globalThis.window = {
  localStorage: globalThis.localStorage,
  location: { search: '' },
};

import { extractRouteFingerprint } from '../../viewer/recap-fingerprint.js';
import {
  _resetCloudCacheForTests,
  contributeRouteNameIfOptedIn,
  isCloudShareEnabled,
  lookupCloudRouteFingerprint,
  setCloudShareEnabled,
  syncCloudShardsForTracks,
} from '../../viewer/recap-cloud.js';

function makeSampleTrack(lat0 = 30.25, lon0 = 120.15) {
  const pts = Array.from({ length: 120 }, (_, i) => ({
    lat: lat0 + i * 0.0008,
    lon: lon0 + i * 0.0006,
    ele: 200 + Math.sin((i / 119) * Math.PI) * 500,
  }));
  const routeFingerprint = extractRouteFingerprint(pts, { distKm: 12.5, ascentM: 720, maxEleM: 880 });
  return {
    id: 'trk-1',
    name: '龙王山穿越',
    provinceCode: 'cn_330000',
    province: '浙江',
    distKm: 12.5,
    ascentM: 720,
    maxEleM: 880,
    centroid: { lat: lat0 + 0.04, lon: lon0 + 0.03 },
    routeFingerprint,
    points: pts,
  };
}

test('cloud share is disabled by default and sends zero network requests when opted out', async () => {
  store.clear();
  _resetCloudCacheForTests();
  assert.equal(isCloudShareEnabled(), false);

  const prevFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    return new Response(JSON.stringify({ ok: true, matches: {} }), { status: 200 });
  };
  try {
    const track = makeSampleTrack();
    const syncRes = await syncCloudShardsForTracks([track], { baseUrl: 'https://mock.test' });
    assert.equal(fetchCalls, 0);
    assert.equal(syncRes.totalRoutes, 0);

    const contribRes = await contributeRouteNameIfOptedIn('龙王山穿越', track, { baseUrl: 'https://mock.test' });
    assert.equal(fetchCalls, 0);
    assert.equal(contribRes.sent, false);
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('syncCloudShardsForTracks deduplicates tracks, caches matches, and degrades cleanly on 5xx', async () => {
  store.clear();
  _resetCloudCacheForTests();
  setCloudShareEnabled(true);

  const prevFetch = globalThis.fetch;
  const t1 = makeSampleTrack(30.25, 120.15);
  const t2 = makeSampleTrack(30.25, 120.15);
  let requests = [];

  try {
    // 1. 5xx failure degrades cleanly without throwing and deduplicates identical fingerprints
    globalThis.fetch = async (url, init) => {
      requests.push({ url, body: init?.body ? JSON.parse(init.body) : null });
      return new Response('server error', { status: 503 });
    };
    const failRes = await syncCloudShardsForTracks([t1, t2], { baseUrl: 'https://mock.test' });
    assert.equal(failRes.totalRoutes, 0);
    assert.ok(requests.length >= 1);
    assert.equal(requests[0].body.items.length, 1);

    // 2. Successful match populates lookupCloudRouteFingerprint cache
    _resetCloudCacheForTests();
    requests = [];
    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body);
      requests.push({ url, body });
      const matches = {};
      for (const item of body.items) {
        matches[item.id] = { name: '龙王山经典环线', core: '龙王山', tier: 'exact', votes: 18, score: 93 };
      }
      return new Response(JSON.stringify({ ok: true, matches }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const okRes = await syncCloudShardsForTracks([t1], { baseUrl: 'https://mock.test' });
    assert.equal(okRes.totalRoutes, 1);
    const hit = lookupCloudRouteFingerprint(t1);
    assert.ok(hit);
    assert.equal(hit.name, '龙王山经典环线');
    assert.equal(hit.votes, 18);

    // 3. Second sync hits cache and issues 0 additional network requests
    const prevCalls = requests.length;
    await syncCloudShardsForTracks([t1], { baseUrl: 'https://mock.test' });
    assert.equal(requests.length, prevCalls);
  } finally {
    globalThis.fetch = prevFetch;
  }
});
