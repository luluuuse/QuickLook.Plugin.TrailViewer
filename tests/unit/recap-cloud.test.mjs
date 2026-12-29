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
import { findChinaProvince } from '../../viewer/recap-china-map.js';
import { sanitizeCloudRouteName } from '../../viewer/track-name-policy.js';
import { extractCoreMountainName } from '../../viewer/recap-regions.js';
import {
  _resetCloudCacheForTests,
  contributeRouteNameIfOptedIn,
  ensureChinaProvinceFinder,
  isCloudShareEnabled,
  lookupCloudRouteFingerprint,
  provinceCodeForTrack,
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

test('syncCloudShardsForTracks caches omitted unmatched keys as local negative misses', async () => {
  store.clear();
  _resetCloudCacheForTests();
  setCloudShareEnabled(true);

  const prevFetch = globalThis.fetch;
  const track = makeSampleTrack(30.45, 119.95);
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    // Server omits unmatched item ids rather than returning explicit null
    return new Response(JSON.stringify({ ok: true, matches: {} }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  try {
    const first = await syncCloudShardsForTracks([track], { baseUrl: 'https://mock.test' });
    assert.equal(first.totalRoutes, 0);
    assert.equal(calls, 1);
    assert.equal(lookupCloudRouteFingerprint(track), null);

    // Second sync must reuse the 12h negative cache and issue 0 requests
    const second = await syncCloudShardsForTracks([track], { baseUrl: 'https://mock.test' });
    assert.equal(second.totalRoutes, 0);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('cross-repo name sanitization and core mountain extraction alignment corpus', () => {
  assert.equal(sanitizeCloudRouteName('武功山<script>'), '');
  assert.equal(sanitizeCloudRouteName('武功山\u0007穿越'), '');
  assert.equal(sanitizeCloudRouteName('武功山反穿(实走完整)'), '武功山反穿');
  assert.equal(sanitizeCloudRouteName('三清山环线（精选）'), '三清山环线');
  assert.equal(sanitizeCloudRouteName('龙王山穿越（推荐）'), '龙王山穿越');
  assert.equal(sanitizeCloudRouteName('九宫山环线（太美了！）'), '九宫山环线');

  assert.equal(extractCoreMountainName('五台山大朝台'), '五台山');
  assert.equal(extractCoreMountainName('冈仁波齐转山'), '冈仁波齐');
  assert.equal(extractCoreMountainName('武功山经典线'), '武功山');
  assert.equal(extractCoreMountainName('三清山精华线'), '三清山');
  assert.equal(extractCoreMountainName('黄山驴友线'), '黄山');
  assert.equal(extractCoreMountainName('太白山全线'), '太白山');
  assert.equal(extractCoreMountainName('云蒙山野线'), '云蒙山');
  assert.equal(extractCoreMountainName('神农架风景线'), '神农架');
  assert.equal(extractCoreMountainName('麦理浩径徒步道'), '麦理浩径');
  assert.equal(extractCoreMountainName('三清山风景区小环线'), '三清山风景区');
  assert.equal(extractCoreMountainName('半月湾桥咀洲全程'), '半月湾桥咀洲');
  assert.equal(extractCoreMountainName('船底顶DA'), '船底顶');
  assert.equal(extractCoreMountainName('EBC+Gokyo小环线'), 'EBC+Gokyo');
});

test('findChinaProvince and provinceCodeForTrack resolve coastal/offshore islands while keeping foreign border hikes intl', async () => {
  await ensureChinaProvinceFinder();
  const islandCases = [
    [114.293, 22.362, 'cn_810000'], // HK Sharp Island (桥咀洲)
    [114.115, 22.212, 'cn_810000'], // HK Lamma Island (南丫岛)
    [114.028, 22.208, 'cn_810000'], // HK Cheung Chau (长洲)
    [114.436, 22.544, 'cn_810000'], // HK Tung Ping Chau (东平洲)
    [114.262, 22.165, 'cn_810000'], // HK Po Toi (蒲台岛)
    [114.032, 22.099, 'cn_440000'], // GD Wailingding (外伶仃岛)
    [113.713, 22.019, 'cn_440000'], // GD Dong'ao (东澳岛)
    [109.115, 21.045, 'cn_450000'], // GX Weizhou (涠洲岛)
    [122.388, 30.008, 'cn_330000'], // ZJ Putuoshan (普陀山)
    [122.690, 30.195, 'cn_330000'], // ZJ Dongji (东极岛)
    [118.067, 24.445, 'cn_350000'], // FJ Gulangyu (鼓浪屿)
    [120.168, 35.762, 'cn_370000'], // SD Lingshan (灵山岛)
    [122.365, 39.180, 'cn_210000'], // LN Guanglu (广鹿岛)
    [119.575, 23.570, 'cn_710000'], // TW Penghu (澎湖)
    [121.488, 22.662, 'cn_710000'], // TW Green Island (绿岛)
  ];
  for (const [lon, lat, expected] of islandCases) {
    const prov = findChinaProvince(lon, lat);
    assert.equal(prov ? `cn_${prov.id}` : 'intl', expected, `island (${lon}, ${lat})`);
    assert.equal(provinceCodeForTrack({ centroid: { lat, lon } }), expected);
  }

  const foreignCases = [
    [86.7609, 27.8594], // Nepal EBC (19km from Tibet)
    [122.990, 24.460],  // Japan Yonaguni
    [121.970, 20.450],  // Philippines Batanes
    [107.180, 20.910],  // Vietnam Ha Long Bay
    [124.400, 40.090],  // North Korea Sinuiju
    [126.530, 33.360],  // South Korea Jeju
    [6.866, 45.924],    // France/Italy/Switzerland TMB
  ];
  for (const [lon, lat] of foreignCases) {
    assert.equal(findChinaProvince(lon, lat), null, `foreign (${lon}, ${lat})`);
    assert.equal(provinceCodeForTrack({ centroid: { lat, lon } }), 'intl');
  }
});

test('syncCloudShardsForTracks does not retry 429 and contributeRouteNameIfOptedIn deduplicates 400 in session', async () => {
  store.clear();
  _resetCloudCacheForTests();
  setCloudShareEnabled(true);

  const prevFetch = globalThis.fetch;
  const track = {
    ...makeSampleTrack(30.65, 119.25),
    distanceMeters: 12500,
    startTime: new Date('2026-05-01T08:00:00Z'),
    endTime: new Date('2026-05-01T12:00:00Z'),
  };
  let matchCalls = 0;
  let contribCalls = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes('/v1/match')) {
      matchCalls += 1;
      return new Response('rate limited', { status: 429 });
    }
    contribCalls += 1;
    return new Response('bad request', { status: 400 });
  };
  try {
    await syncCloudShardsForTracks([track], { baseUrl: 'https://mock.test' });
    assert.equal(matchCalls, 1);

    const first = await contributeRouteNameIfOptedIn('龙王山穿越', track, { baseUrl: 'https://mock.test' });
    assert.equal(first.sent, false);
    assert.equal(first.status, 400);
    assert.equal(contribCalls, 1);

    const second = await contributeRouteNameIfOptedIn('龙王山穿越', track, { baseUrl: 'https://mock.test' });
    assert.equal(second.sent, false);
    assert.equal(second.reason, 'rejected_cached');
    assert.equal(contribCalls, 1);
  } finally {
    globalThis.fetch = prevFetch;
  }
});
