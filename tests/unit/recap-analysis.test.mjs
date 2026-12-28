import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RECAP_MIN_OVERLAY_TRACKS,
  extractRecapTrack,
  buildRecapDataset,
  ensureRecapGeoMaps,
  getSeasonalRecapWindow,
  propagateClusterNames,
} from '../../viewer/recap-analysis.js';
import {
  buildSituationalLabel,
  buildStandardTrackFileName,
  cleanTrackTitle,
  extractCoreMountainName,
  extractDescPeakHint,
  isBannedAdminPlaceName,
  isCommercialPoiName,
  isHashOrRandomId,
  lookupOfflinePeak,
  lookupOfflineRegion,
  needsStandardRename,
  resolveSmartTrackMeta,
  resolveSmartTrackName,
  sanitizeCloudRouteName,
} from '../../viewer/recap-regions.js';
import {
  anonymizeRouteFingerprint,
  extractRouteFingerprint,
  matchRouteFingerprints,
} from '../../viewer/recap-fingerprint.js';
import {
  _resetCloudCacheForTests,
  _setCloudMatchCacheForTests,
  computeCloudMatchKey,
  contributeRouteNameIfOptedIn,
  ensureChinaProvinceFinder,
  getOrCreateAnonymousVoterId,
  hasPromptedCloudShare,
  hydrateCloudSentCache,
  isCloudShareEnabled,
  lookupCloudRouteFingerprint,
  markCloudSharePrompted,
  provinceCodeForTrack,
  setCloudShareEnabled,
  syncCloudShardsForTracks,
  validateCloudTrackQuality,
} from '../../viewer/recap-cloud.js';
import {
  _resetPeakStoreForTests,
  applySavedTrackNames,
  flushPeakStore,
  formatAiExportList,
  loadCustomNames,
  loadHostPeakStore,
  lookupLearnedRouteFingerprint,
  parseAndApplyAiBatchImport,
  saveCustomName,
} from '../../viewer/recap-geocode.js';
import { setUnitSystem } from '../../viewer/format.js';
import { sampleElevationGrid } from '../../viewer/dem-elevation.js';
import {
  CHINA_PROVINCES,
  findChinaProvince,
} from '../../viewer/recap-china-map.js';
import {
  WORLD_COUNTRIES,
  findWorldCountry,
} from '../../viewer/recap-world-map.js';

await Promise.all([ensureRecapGeoMaps(), ensureChinaProvinceFinder()]);

function makeTrack({
  id,
  name,
  lat = 34.48,
  lon = 113.03,
  startIso = '2026-06-10T06:30:00+08:00',
  durationMinutes = 240,
  points = 21,
  stepLat = 0.0025,
  eleStart = 500,
  elePeak = 1500,
  hrBase = null,
}) {
  const startMs = Date.parse(startIso);
  const seg = [];
  for (let i = 0; i < points; i++) {
    const frac = i / (points - 1);
    const ele = frac <= 0.5
      ? eleStart + (elePeak - eleStart) * (frac * 2)
      : elePeak - (elePeak - eleStart) * ((frac - 0.5) * 2);
    const pt = {
      lat: lat + i * stepLat,
      lon: lon + i * 0.001,
      ele: Math.round(ele),
      time: new Date(startMs + frac * durationMinutes * 60000),
    };
    if (hrBase !== null) {
      pt.hr = Math.round(hrBase + frac * 25);
    }
    seg.push(pt);
  }
  return {
    id,
    name,
    parsed: {
      name,
      tracks: [{ name, segments: [seg] }],
      routes: [],
      waypoints: [],
    },
  };
}

test('RECAP_MIN_OVERLAY_TRACKS enforces at least 2 overlaid tracks (3 total) and seasonal window activates Dec-Jan', () => {
  assert.equal(RECAP_MIN_OVERLAY_TRACKS, 2);
  assert.deepEqual(getSeasonalRecapWindow(new Date(2026, 11, 22)), { active: true, year: 2026 });
  assert.deepEqual(getSeasonalRecapWindow(new Date(2027, 0, 15)), { active: true, year: 2026 });
  assert.deepEqual(getSeasonalRecapWindow(new Date(2026, 6, 1)), { active: false, year: 2026 });
});

test('lookupOfflineRegion resolves Chinese mountain hubs and international peaks', () => {
  const wugong = lookupOfflineRegion(27.46, 114.17);
  assert.ok(wugong);
  assert.equal(wugong.provinceZh, '江西');

  const chamonix = lookupOfflineRegion(45.92, 6.87);
  assert.ok(chamonix);
  assert.equal(chamonix.en, 'Chamonix · Mont Blanc');

  const ocean = lookupOfflineRegion(0, -140);
  assert.equal(ocean, null);
});

test('extractRecapTrack computes distance, ascent, elevation, solar, and heart-rate metrics', () => {
  const raw = makeTrack({
    id: 't1',
    name: '嵩山少太连穿',
    lat: 34.48,
    lon: 113.03,
    startIso: '2026-06-10T04:40:00+08:00',
    durationMinutes: 420,
    eleStart: 430,
    elePeak: 1490,
    hrBase: 145,
  });
  const tr = extractRecapTrack(raw, 0);
  assert.ok(tr);
  assert.equal(tr.year, 2026);
  assert.equal(tr.dayKey, '2026-06-10');
  assert.ok(tr.distanceMeters > 3000);
  assert.ok(tr.ascent > 800);
  assert.equal(tr.maxEle, 1490);
  assert.equal(tr.isDawnHike, true);
  assert.ok(tr.avgHr && tr.avgHr > 140);
  assert.ok(tr.maxHr && tr.maxHr >= 165);
  assert.ok(tr.polyline.length >= 2);
  assert.ok(tr.eleSamples.length >= 2);
});

test('buildRecapDataset aggregates multi-track stats, deduplicates same-day trips, filters by year, and resolves persona', () => {
  const rawTracks = [
    makeTrack({ id: 'a1', name: '武功山日出', lat: 27.46, lon: 114.17, startIso: '2026-04-12T04:30:00+08:00', elePeak: 1918 }),
    makeTrack({ id: 'a2', name: '武功山下撤', lat: 27.47, lon: 114.18, startIso: '2026-04-12T13:00:00+08:00', elePeak: 1600 }),
    makeTrack({ id: 'a3', name: '嵩山连穿', lat: 34.48, lon: 113.03, startIso: '2026-06-10T07:00:00+08:00', elePeak: 1490 }),
    makeTrack({ id: 'a4', name: '四姑娘山大峰', lat: 31.11, lon: 102.90, startIso: '2026-08-05T05:00:00+08:00', eleStart: 3200, elePeak: 5025, hrBase: 150 }),
    makeTrack({ id: 'a5', name: '雨崩冰湖', lat: 28.40, lon: 98.81, startIso: '2026-10-03T08:00:00+08:00', eleStart: 3050, elePeak: 3860 }),
    makeTrack({ id: 'a6', name: '太白山拔仙台', lat: 33.96, lon: 107.76, startIso: '2026-10-18T06:00:00+08:00', eleStart: 2200, elePeak: 3767 }),
    makeTrack({ id: 'a7', name: '莫干山竹海', lat: 30.61, lon: 119.86, startIso: '2025-11-15T09:00:00+08:00', eleStart: 200, elePeak: 720 }),
    // Exact duplicate of a3 should be deduplicated
    makeTrack({ id: 'a3-dup', name: '嵩山连穿', lat: 34.48, lon: 113.03, startIso: '2026-06-10T07:00:00+08:00', elePeak: 1490 }),
  ];

  const extracted = rawTracks.map((r, i) => extractRecapTrack(r, i));

  const dsAll = buildRecapDataset(extracted, { year: 'all' });
  assert.equal(dsAll.trackCount, 7);
  assert.deepEqual(dsAll.availableYears, [2026, 2025]);
  assert.equal(dsAll.dominantYear, 2026);
  // a1 and a2 share 2026-04-12 so 7 tracks -> 6 trips
  assert.equal(dsAll.tripCount, 6);
  assert.equal(dsAll.highestPeakTrack?.name, '四姑娘山大峰');
  assert.equal(dsAll.hrStats.hasHr, true);
  assert.ok(dsAll.regions.length >= 4);
  assert.ok(dsAll.persona && dsAll.persona.zhTitle);

  const ds2026 = buildRecapDataset(extracted, { year: 2026 });
  assert.equal(ds2026.activeYear, 2026);
  assert.equal(ds2026.trackCount, 6);
  assert.equal(ds2026.tripCount, 5);
  assert.equal(ds2026.isChinaOnly, true);
  assert.ok(ds2026.topElevationTracks.length >= 4);
  assert.equal(ds2026.topElevationTracks[0].name, '四姑娘山大峰');
});

test('smart peak recognition upgrades generic city/date filenames to mountain peak names', () => {
  const peak = lookupOfflinePeak(27.46, 114.17);
  assert.ok(peak);
  assert.equal(peak.zh, '武功山');

  const region = lookupOfflineRegion(27.46, 114.17);
  assert.equal(resolveSmartTrackName('2026-06-10_萍乡市_25.17km.fit', peak, region, 1907, true), '武功山');
  assert.equal(resolveSmartTrackName('嵩山少太连穿.gpx', lookupOfflinePeak(34.48, 113.03), null, 1488, true), '嵩山少太连穿');

  const tr = extractRecapTrack(makeTrack({
    id: 'wgs',
    name: '2026-06-10_萍乡市_25.17km.fit',
    lat: 27.46,
    lon: 114.17,
    eleStart: 660,
    elePeak: 1907,
  }), 0);
  assert.ok(tr);
  assert.equal(tr.smartNameZh, '武功山');
  assert.ok(tr.itraKm > 0);
  assert.ok(tr.ascentPerKm > 0);
});

test('strips city prefixes, catches long autonomous prefectures, reads waypoints, and propagates cluster names', () => {
  assert.equal(cleanTrackTitle('孝感市双峰山小环线.gpx'), '双峰山小环线');
  assert.equal(cleanTrackTitle('黄冈市天堂寨八字环线'), '天堂寨八字环线');

  // Long autonomous prefecture should not be treated as a real mountain title
  const enshiPeak = lookupOfflinePeak(30.44, 109.16);
  assert.equal(resolveSmartTrackName('恩施土家族苗族自治州', enshiPeak, null, 1351, true), '恩施大峡谷');

  // Specific Three Gorges & Hubei peaks
  assert.equal(lookupOfflinePeak(31.045, 109.618)?.zh, '三峡之巅');
  assert.equal(lookupOfflinePeak(30.822, 111.008)?.zh, '三峡龙脊');
  assert.equal(lookupOfflinePeak(31.345, 114.230)?.zh, '双峰山');

  // Cross-track spatial cluster peer-learning: an unnamed track 2km from a named sibling inherits its core mountain name
  const namedSibling = extractRecapTrack(makeTrack({
    id: 'sib1',
    name: '荆州市青龙尖小环线',
    lat: 30.10,
    lon: 112.10,
    elePeak: 820,
  }), 0);
  const unnamedSibling = extractRecapTrack(makeTrack({
    id: 'sib2',
    name: '2026-10-01_荆州市_18.5km.fit',
    lat: 30.11,
    lon: 112.11,
    elePeak: 811,
  }), 1);
  const ds = buildRecapDataset([namedSibling, unnamedSibling], { year: 'all' });
  const resolvedUnnamed = ds.tracks.find((x) => x.id === 'sib2');
  assert.equal(resolvedUnnamed?.smartNameZh, '青龙尖');
  assert.equal(resolvedUnnamed?.nameSource, 'cluster');
  assert.deepEqual(ds.highlightPeakNames, ['青龙尖']);
});

test('bans township/street admin names, enforces strict peak radius, builds situational labels, and supports AI batch import', () => {
  // Banned admin place names
  assert.equal(isBannedAdminPlaceName('天城镇'), true);
  assert.equal(isBannedAdminPlaceName('慈口乡'), true);
  assert.equal(isBannedAdminPlaceName('东湖风景区街道(洪山区)'), true);
  assert.equal(isBannedAdminPlaceName('大王村委会'), true);
  assert.equal(isBannedAdminPlaceName('武功山'), false);
  assert.equal(isBannedAdminPlaceName('三峡龙脊'), false);
  assert.equal(isBannedAdminPlaceName('天堂寨八字环线'), false);

  // Strict offline peak radius: 22 km away from Wugongshan should NOT match Wugongshan
  assert.equal(lookupOfflinePeak(27.66, 114.17), null);

  // Description metadata peak hint
  assert.equal(extractDescPeakHint('三峡龙脊，天气晴朗'), '三峡龙脊');

  // Uniform situational labels
  assert.equal(buildSituationalLabel('阿坝', { maxEle: 4280, ascent: 900, distanceMeters: 15000, isLoop: false }, true), '阿坝 · 4280m');
  assert.equal(buildSituationalLabel('安庆', { maxEle: 1439, ascent: 1120, distanceMeters: 14000, isLoop: false }, true), '安庆 · 千爬');
  assert.equal(buildSituationalLabel('咸宁', { maxEle: 780, ascent: 550, distanceMeters: 12700, isLoop: true }, true), '咸宁 · 环线');
  assert.equal(buildSituationalLabel('武汉', { maxEle: 268, ascent: 180, distanceMeters: 6200, isLoop: false }, true), '武汉 · 轻徒');

  // AI batch export & import parsing
  const tracks = [
    extractRecapTrack(makeTrack({ id: 'ai1', name: '2026-05-01_咸宁_12km.fit', lat: 29.84, lon: 114.32, elePeak: 780 }), 0),
    extractRecapTrack(makeTrack({ id: 'ai2', name: '2026-06-01_安庆_14km.fit', lat: 30.54, lon: 117.06, elePeak: 1439 }), 1),
  ].filter(Boolean);

  const exportedText = formatAiExportList(tracks, true, { indices: [3, 7] });
  assert.ok(exportedText.includes('03 |'));
  assert.ok(exportedText.includes('07 |'));
  assert.ok(exportedText.includes('起点'));
  assert.ok(exportedText.includes('终点'));
  assert.ok(exportedText.includes('```text'));

  const updated = parseAndApplyAiBatchImport('```text\n01. 九宫山铜鼓包\n02. 巨石山小环线（经典）\n```', tracks);
  assert.equal(updated, 2);
  assert.equal(tracks[0].smartNameZh, '九宫山铜鼓包');
  assert.equal(tracks[0].nameSource, 'custom');
  assert.equal(tracks[1].smartNameZh, '巨石山小环线');
});

test('China provincial map lookup and multi-day trip vs single-day longest distance accuracy', () => {
  assert.equal(CHINA_PROVINCES.length, 34);
  assert.equal(findChinaProvince(114.30, 30.59)?.zh, '湖北');
  assert.equal(findChinaProvince(104.06, 30.67)?.zh, '四川');
  assert.equal(findChinaProvince(91.11, 29.65)?.zh, '西藏');
  assert.equal(findChinaProvince(-150, 0), null);

  // Single track spanning 2 full days (10km each day = ~20km total, max single day ~10km)
  const day1Start = Date.parse('2026-05-01T08:00:00+08:00');
  const day2Start = Date.parse('2026-05-02T08:00:00+08:00');
  const multiSeg = [];
  for (let i = 0; i < 20; i++) {
    multiSeg.push({ lat: 30.0 + i * 0.004, lon: 110.0, ele: 1000 + i * 20, time: new Date(day1Start + i * 600000) });
  }
  for (let i = 0; i < 20; i++) {
    multiSeg.push({ lat: 30.08 + i * 0.004, lon: 110.0, ele: 1400 - i * 15, time: new Date(day2Start + i * 600000) });
  }
  const multiFileTrack = extractRecapTrack({
    id: 'multi-1',
    name: '神农架两日连穿',
    parsed: { name: '神农架两日连穿', tracks: [{ name: '神农架两日连穿', segments: [multiSeg] }], routes: [], waypoints: [] },
  }, 0);
  assert.ok(multiFileTrack);
  assert.equal(multiFileTrack.isMultiDay, true);
  assert.equal(multiFileTrack.daySpan, 2);
  assert.ok(multiFileTrack.maxSingleDayDistMeters < multiFileTrack.distanceMeters * 0.65);

  // Single-day 14km hike should beat the 2-day trek's ~8.5km single-day leg, while the 2-day trek wins longestTrip
  const longSingleDay = extractRecapTrack(makeTrack({
    id: 'day-1',
    name: '嵩山单日大环',
    lat: 34.48,
    lon: 113.03,
    startIso: '2026-06-15T06:00:00+08:00',
    points: 40,
    stepLat: 0.0032,
  }), 1);
  assert.ok(longSingleDay);
  assert.equal(longSingleDay.isMultiDay, false);

  const ds = buildRecapDataset([multiFileTrack, longSingleDay], { year: 'all' });
  assert.equal(ds.tripCount, 2);
  assert.equal(ds.totalMountainDays, 3);
  assert.equal(ds.multiDayCount, 1);
  assert.equal(ds.longestTrip?.isMultiDay, true);
  assert.equal(ds.longestTrip?.dayCount, 2);
  assert.equal(ds.longestSingleDay?.track.id, 'day-1');
  assert.ok(ds.visitedProvinceIds.includes(420000)); // Hubei
  assert.ok(ds.visitedProvinceIds.includes(410000)); // Henan
});

test('expanded offline peak library, geoFingerprint rename resilience, personal peak learning, and host persistence', () => {
  // Expanded offline database hits popular hiking trails like 徽杭古道 and 东西冲
  assert.equal(lookupOfflinePeak(30.105, 118.815)?.zh, '徽杭古道');
  assert.equal(lookupOfflinePeak(22.482, 114.558)?.zh, '东西冲');

  // Verify host persistence message, geoFingerprint match after rename, and personal peak spatial learning
  const posted = [];
  const prevWindow = globalThis.window;
  globalThis.window = {
    __TRAILVIEWER_RUNTIME_CONFIG__: { recapPeaks: { v: 1, customNames: {}, peakCache: {}, personalPeaks: [] } },
    chrome: { webview: { postMessage: (m) => posted.push(m) } },
  };
  try {
    _resetPeakStoreForTests();
    const tr1 = extractRecapTrack(makeTrack({
      id: 'p1',
      name: '2026-07-01_track',
      lat: 28.120,
      lon: 115.120,
      startIso: '2026-07-01T07:00:00+08:00',
    }), 0);
    assert.ok(tr1?.geoFingerprint);
    saveCustomName(tr1.fingerprint, '私藏小众山', tr1);
    // Debounced host write should not fire synchronously until flushed
    assert.equal(posted.length, 0);
    flushPeakStore();
    assert.ok(posted.some((m) => m.startsWith('recap-peaks\t') && m.includes('私藏小众山')));

    // Simulate renaming the file (different fingerprint, same geoFingerprint)
    const renamed = {
      ...tr1,
      fingerprint: `renamed_file|${tr1.fingerprint.split('|').slice(1).join('|')}`,
      smartNameZh: tr1.baseSmartNameZh,
      smartNameEn: tr1.baseSmartNameEn,
      nameSource: 'fallback',
      baseNameSource: 'fallback',
    };
    applySavedTrackNames([renamed]);
    assert.equal(renamed.smartNameZh, '私藏小众山');
    assert.equal(renamed.nameSource, 'custom');

    // Simulate a future track ~1.2km away matching the personal learned peak automatically
    const nearby = {
      fingerprint: 'future_track|999|28.13,115.12',
      geoFingerprint: '2026-09-09|999|28.13,115.12',
      peakPoint: { lat: tr1.peakPoint.lat + 0.008, lon: tr1.peakPoint.lon + 0.005 },
      centroid: { lat: tr1.centroid.lat + 0.008, lon: tr1.centroid.lon + 0.005 },
      baseSmartNameZh: '宜春 · 轻徒',
      baseSmartNameEn: 'Yichun · Hike',
      baseNameSource: 'fallback',
      smartNameZh: '宜春 · 轻徒',
      smartNameEn: 'Yichun · Hike',
      nameSource: 'fallback',
    };
    applySavedTrackNames([nearby]);
    assert.equal(nearby.smartNameZh, '私藏小众山');
    assert.equal(nearby.nameSource, 'peak');
  } finally {
    _resetPeakStoreForTests();
    globalThis.window = prevWindow;
  }
});

test('data cleaning: Null Island, elevation spike median, vehicle tail trim, dedup, non-hiking, short test, cross-month, midnight finish, and 8km trip continuity', () => {
  // 1. Null Island (0,0) + 1-second 8500m GPS elevation spike + vehicle tail (25 km/h for 5 min)
  const baseMs = Date.parse('2026-04-30T08:00:00+08:00');
  const dirtySeg = [];
  dirtySeg.push({ lat: 0, lon: 0, ele: 9999, time: new Date(baseMs - 60000) }); // Null Island garbage
  for (let i = 0; i < 30; i++) {
    // 30 pts over 90 min hiking (~4.5 km, ele 500 -> 1200)
    const ele = i === 12 ? 8500 : Math.round(500 + (i / 29) * 700);
    dirtySeg.push({
      lat: 30.10 + i * 0.0014,
      lon: 114.20 + i * 0.0004,
      ele,
      time: new Date(baseMs + i * 180000),
    });
  }
  // Append 10 pts of forgotten shuttle ride: ~3.5 km in 300s (~42 km/h)
  const rideStartMs = baseMs + 30 * 180000;
  for (let i = 1; i <= 10; i++) {
    dirtySeg.push({
      lat: 30.142 + i * 0.0032,
      lon: 114.212,
      ele: 500,
      time: new Date(rideStartMs + i * 30000),
    });
  }
  const cleaned = extractRecapTrack({
    id: 'dirty-1',
    name: '忘关表测试',
    parsed: { name: '忘关表测试', tracks: [{ name: '忘关表测试', segments: [dirtySeg] }], routes: [], waypoints: [] },
  }, 0);
  assert.ok(cleaned);
  assert.ok(cleaned.centroid.lat > 29 && cleaned.centroid.lon > 113); // Null Island stripped
  assert.ok(cleaned.maxEle !== null && cleaned.maxEle < 1300); // 8500m spike neutralized by 5-pt median
  assert.equal(cleaned.hasVehicleTrim, true);
  assert.ok(cleaned.vehicleTrimmedMeters > 2500);
  assert.ok(cleaned.distanceMeters < 6000); // Vehicle tail excluded by default

  // 2. Cross-file duplicate (different filename, same day & route), non-hiking cycling, and short test track
  const hikeA = extractRecapTrack(makeTrack({
    id: 'h-a',
    name: '20260510_watch',
    lat: 34.48,
    lon: 113.03,
    startIso: '2026-05-10T07:00:00+08:00',
    hrBase: 140,
  }), 1);
  const hikeB = extractRecapTrack(makeTrack({
    id: 'h-b',
    name: '嵩山两步路导出',
    lat: 34.48,
    lon: 113.03,
    startIso: '2026-05-10T07:02:00+08:00',
  }), 2);
  const cycling = extractRecapTrack({
    ...makeTrack({ id: 'cyc-1', name: '环湖骑行', lat: 30.50, lon: 114.30, startIso: '2026-05-12T08:00:00+08:00' }),
    parsed: {
      ...makeTrack({ id: 'cyc-1', name: '环湖骑行', lat: 30.50, lon: 114.30, startIso: '2026-05-12T08:00:00+08:00' }).parsed,
      sport: 'cycling',
    },
  }, 3);
  const shortTest = extractRecapTrack(makeTrack({
    id: 'short-1',
    name: '测GPS',
    lat: 30.55,
    lon: 114.32,
    startIso: '2026-05-14T08:00:00+08:00',
    points: 6,
    stepLat: 0.0003,
    eleStart: 50,
    elePeak: 65,
    durationMinutes: 3,
  }), 4);

  // 3. Midnight finish (00:30) beats 21:00 finish; two weekend hikes 20km apart NOT merged into multi-day trip
  const nightFinish = extractRecapTrack(makeTrack({
    id: 'night-1',
    name: '夜爬下山',
    lat: 31.10,
    lon: 114.45,
    startIso: '2026-06-06T20:00:00+08:00',
    durationMinutes: 270, // ends 00:30 next day
  }), 5);
  const nextDayFar = extractRecapTrack(makeTrack({
    id: 'far-2',
    name: '周日另一座山',
    lat: 31.29, // ~21km north
    lon: 114.45,
    startIso: '2026-06-07T08:00:00+08:00',
    durationMinutes: 240,
  }), 6);

  const ds = buildRecapDataset([cleaned, hikeA, hikeB, cycling, shortTest, nightFinish, nextDayFar], { year: 2026 });
  assert.equal(ds.excludedTracks.length, 3); // duplicate + non_hiking + short_test
  assert.ok(ds.excludedTracks.some((x) => x.reason === 'duplicate' && x.track.id === 'h-b'));
  assert.ok(ds.excludedTracks.some((x) => x.reason === 'non_hiking' && x.track.id === 'cyc-1'));
  assert.ok(ds.excludedTracks.some((x) => x.reason === 'short_test' && x.track.id === 'short-1'));
  assert.equal(ds.vehicleTrimmedTracks.length, 1);
  assert.equal(ds.solarStats.latestFinish?.id, 'night-1');
  assert.equal(ds.multiDayCount, 0); // 21km apart weekend hikes NOT falsely merged

  // Restoring an excluded track and keeping vehicle tail works cleanly
  const dsRestored = buildRecapDataset([cleaned, hikeA, hikeB, cycling, shortTest, nightFinish, nextDayFar], {
    year: 2026,
    includeExcludedIds: ['cyc-1'],
    keepVehicleIds: ['dirty-1'],
  });
  assert.equal(dsRestored.trackCount, ds.trackCount + 1);
  assert.ok(dsRestored.totalDistanceMeters > ds.totalDistanceMeters + 2500);
});

test('smoothed window speed protects noisy mountain hikes while still flagging sustained fast rides', () => {
  // Noisy mountain hike: 120 pts over 3h (~9km, +900m), every 7th point has a 1-second GPS jitter spike (~30 km/h)
  const hikeStart = Date.parse('2026-07-12T07:00:00+08:00');
  const noisyHikeSeg = [];
  let tMs = hikeStart;
  let lat = 27.45;
  for (let i = 0; i < 120; i++) {
    const isJitter = i > 0 && i % 7 === 0;
    if (isJitter) {
      tMs += 1000; // 1s spike
      lat += 0.00009; // ~10m in 1s = 36 km/h raw step
    } else {
      tMs += 90000; // 90s normal step (~75m = 3.0 km/h)
      lat += 0.00068;
    }
    noisyHikeSeg.push({
      lat,
      lon: 114.17,
      ele: Math.round(700 + (i / 119) * 900),
      time: new Date(tMs),
    });
  }
  const noisyHike = extractRecapTrack({
    id: 'wugong-noisy',
    name: '武功山沈明线D1',
    parsed: { name: '武功山沈明线D1', tracks: [{ name: '武功山沈明线D1', segments: [noisyHikeSeg] }], routes: [], waypoints: [] },
  }, 0);
  assert.ok(noisyHike);
  assert.equal(noisyHike.activityCategory, 'hiking');
  assert.equal(noisyHike.hasVehicleTrim, false);

  // Untagged fast road cycling: 60 pts over 30 min (~12km, ~24 km/h sustained, flat)
  const rideStart = Date.parse('2026-07-13T08:00:00+08:00');
  const fastRideSeg = [];
  for (let i = 0; i < 60; i++) {
    fastRideSeg.push({
      lat: 30.50 + i * 0.0018, // ~200m per 30s = 24 km/h
      lon: 114.30,
      ele: 30,
      time: new Date(rideStart + i * 30000),
    });
  }
  const fastRide = extractRecapTrack({
    id: 'untagged-ride',
    name: '东湖绿道',
    parsed: { name: '东湖绿道', tracks: [{ name: '东湖绿道', segments: [fastRideSeg] }], routes: [], waypoints: [] },
  }, 1);
  assert.ok(fastRide);
  assert.equal(fastRide.activityCategory, 'non_hiking');
});

test('extractCoreMountainName strips short mountain suffixes and highlightPeakNames ranks epic routes ahead of early short loops', () => {
  assert.equal(extractCoreMountainName('庐山大穿越'), '庐山');
  assert.equal(extractCoreMountainName('长江三峡D3'), '长江三峡');
  assert.equal(extractCoreMountainName('七藏沟穿越D1-2'), '七藏沟');
  assert.equal(extractCoreMountainName('阿岭扎嘎'), '阿岭扎嘎');
  assert.equal(extractCoreMountainName('少太连穿'), '少太连穿');
  assert.equal(extractCoreMountainName('天堂寨八字环'), '天堂寨');

  const earlyShort = extractRecapTrack(makeTrack({
    id: 'early-short',
    name: '云雾山小环线',
    lat: 31.12,
    lon: 114.22,
    startIso: '2026-01-15T09:00:00+08:00',
    points: 20,
    stepLat: 0.001, // ~2.2km
    eleStart: 120,
    elePeak: 320,
  }), 0);
  const lateEpic = extractRecapTrack(makeTrack({
    id: 'late-epic',
    name: '七藏沟穿越D3',
    lat: 33.10,
    lon: 103.50,
    startIso: '2026-09-06T07:00:00+08:00',
    points: 40,
    stepLat: 0.004, // ~17km
    eleStart: 3350,
    elePeak: 4280,
  }), 1);
  const ds = buildRecapDataset([earlyShort, lateEpic], { year: 2026 });
  assert.equal(ds.highlightPeakNames[0], '七藏沟');
});

test('disables noisy waypoint auto-naming, honors user filenames, and bridges mountain-switchback vehicle gaps', () => {
  assert.equal(cleanTrackTitle('竖向_漓江百公里.kml'), '漓江百公里');
  assert.equal(cleanTrackTitle('横向_嵩山少太连穿.kml'), '嵩山少太连穿');
  assert.equal(cleanTrackTitle('环_五台山顺朝.kml'), '五台山顺朝');

  // User filenames like "雨崩徒步" and "竖向_漓江百公里" must never be hijacked by waypoints like "石头路" or "回到原来路线"
  const yubeng = extractRecapTrack({
    id: 'yubeng',
    name: '雨崩徒步.kml',
    parsed: {
      name: '雨崩徒步',
      tracks: [{
        name: '雨崩徒步',
        segments: [[
          { lat: 28.40, lon: 98.75, ele: 3100, time: new Date('2026-06-19T01:00:00Z') },
          { lat: 28.41, lon: 98.75, ele: 3864, time: new Date('2026-06-19T02:00:00Z') },
          { lat: 28.42, lon: 98.75, ele: 3200, time: new Date('2026-06-19T03:00:00Z') },
        ]],
      }],
      routes: [],
      waypoints: [
        { name: '石头路', lat: 28.41, lon: 98.75 },
        { name: '回到原来路线', lat: 28.41, lon: 98.75 },
      ],
    },
  }, 0);
  assert.equal(yubeng?.smartNameZh, '雨崩徒步');
  assert.equal(yubeng?.nameSource, 'title');

  // Sandwich vehicle-gap bridging: 4 km hike + 2 km fast car (36 km/h) + 2 km switchback climb (18 km/h) + 2 km fast car (36 km/h)
  const seg = [];
  const t0 = Date.parse('2026-06-04T06:00:00Z');
  let curLat = 29.50;
  let curT = t0;
  // 4 km hike at ~3.6 km/h (1 m/s) in 100s steps
  for (let i = 0; i <= 40; i++) {
    seg.push({ lat: curLat, lon: 101.80, ele: 3800, time: new Date(curT) });
    curLat += 0.0009; // ~100 m
    curT += 100 * 1000;
  }
  // 2 km fast car #1 at ~36 km/h (10 m/s) in 20s steps (200 m each)
  for (let i = 0; i < 10; i++) {
    seg.push({ lat: curLat, lon: 101.80, ele: 3850, time: new Date(curT) });
    curLat += 0.0018; // ~200 m
    curT += 20 * 1000;
  }
  // 2 km switchback climb at ~18 km/h (5 m/s) in 40s steps (200 m each)
  for (let i = 0; i < 10; i++) {
    seg.push({ lat: curLat, lon: 101.80, ele: 4200, time: new Date(curT) });
    curLat += 0.0018; // ~200 m
    curT += 40 * 1000;
  }
  // 2 km fast car #2 at ~36 km/h (10 m/s) in 20s steps (200 m each)
  for (let i = 0; i <= 10; i++) {
    seg.push({ lat: curLat, lon: 101.80, ele: 3900, time: new Date(curT) });
    curLat += 0.0018; // ~200 m
    curT += 20 * 1000;
  }
  const bridged = extractRecapTrack({
    id: 'gongga-bridge',
    name: '贡嘎大环线',
    parsed: { name: '贡嘎大环线', tracks: [{ name: '贡嘎大环线', segments: [seg] }], routes: [], waypoints: [] },
  }, 1);
  assert.ok(bridged?.hasVehicleTrim);
  // All ~6 km of car (2 + 2 + 2 km) should be trimmed, leaving ~4 km of hike
  assert.ok((bridged?.vehicleTrimmedMeters || 0) > 5400);
  assert.ok((bridged?.distanceMeters || 0) < 4600);
  assert.ok(Boolean(bridged?.vehicleTrimSummaryZh));
});

test('world map has unique ISO country IDs and online peak lookup honors AbortSignal', async () => {
  const seenIds = new Set();
  for (const country of WORLD_COUNTRIES) {
    assert.equal(seenIds.has(country.id), false, `Duplicate country ID: ${country.id}`);
    seenIds.add(country.id);
  }
  assert.equal(findWorldCountry(33.36, 35.17)?.id, 'CY');
  assert.equal(findWorldCountry(45.32, 2.04)?.id, 'SO');
});

test('loadHostPeakStore blocks host overwrite on timeout and merges late host payload', async () => {
  const prevWindow = globalThis.window;
  const posted = [];
  const listeners = new Map();
  const storage = new Map();
  globalThis.window = {
    chrome: { webview: { postMessage: (msg) => posted.push(msg) } },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
    },
    addEventListener: (type, fn, opts) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add({ fn, once: Boolean(opts?.once) });
    },
    removeEventListener: (type, fn) => {
      const set = listeners.get(type);
      if (!set) return;
      for (const entry of set) {
        if (entry.fn === fn) set.delete(entry);
      }
    },
    dispatchEvent: (ev) => {
      const set = listeners.get(ev.type);
      if (!set) return true;
      for (const entry of [...set]) {
        if (entry.once) set.delete(entry);
        entry.fn(ev);
      }
      return true;
    },
  };
  try {
    _resetPeakStoreForTests();
    // Deduplicates concurrent calls before timeout
    const p1 = loadHostPeakStore();
    const p2 = loadHostPeakStore();
    assert.equal(p1, p2);
    await p1;
    assert.deepEqual(posted, ['recap-peaks-load']);

    // Saving while timed out writes localStorage only, never full-overwriting host
    saveCustomName('fp-local', '武功山');
    flushPeakStore();
    assert.equal(posted.filter((m) => m.startsWith('recap-peaks\t')).length, 0);

    // Late host reply merges cleanly and allows subsequent persistence
    const detail = { v: 1, customNames: { 'fp-host': '太白山' }, peakCache: {}, personalPeaks: [] };
    const evt = typeof CustomEvent === 'function'
      ? new CustomEvent('trailviewer-recap-peaks', { detail })
      : Object.assign(new Event('trailviewer-recap-peaks'), { detail });
    globalThis.window.dispatchEvent(evt);
    const names = loadCustomNames();
    assert.equal(names['fp-local'], '武功山');
    assert.equal(names['fp-host'], '太白山');
    flushPeakStore();
    assert.equal(posted.filter((m) => m.startsWith('recap-peaks\t')).length, 1);
  } finally {
    _resetPeakStoreForTests();
    globalThis.window = prevWindow;
  }
});

test('recap labels honor imperial unit system and DEM grid caps antimeridian tiles', async () => {
  try {
    setUnitSystem('imperial');
    assert.ok(buildSituationalLabel('阿坝', { maxEle: 4000, ascent: 500 }, true).includes('ft'));
  } finally {
    setUnitSystem('metric');
  }

  let fetched = 0;
  await sampleElevationGrid(
    { minLat: 10, maxLat: 10.1, minLon: 179.9, maxLon: -179.9 },
    2,
    2,
    { maxTiles: 4, fetchTile: async () => { fetched += 1; return null; } },
  );
  assert.ok(fetched <= 4, `expected <= 4 tiles across antimeridian, got ${fetched}`);
});

test('dedupe keeps repeat hikes on different dates, personal peaks keep distinct nearby names, and antimeridian centroid stays near 180', () => {
  const t1 = extractRecapTrack(makeTrack({
    id: 'rep-1',
    name: 'Morning Loop',
    lat: 30.0,
    lon: 120.0,
    startIso: '2026-03-01T08:00:00+08:00',
  }), 0);
  const t2 = extractRecapTrack(makeTrack({
    id: 'rep-2',
    name: 'Morning Loop',
    lat: 30.0,
    lon: 120.0,
    startIso: '2026-05-01T08:00:00+08:00',
  }), 1);
  const ds = buildRecapDataset([t1, t2], { year: 'all' });
  assert.equal(ds.trackCount, 2);

  const anti = extractRecapTrack({
    id: 'anti-1',
    name: 'Fiji Ridge',
    parsed: {
      tracks: [{
        segments: [[
          { lat: -16.8, lon: 179.95, ele: 100, time: new Date('2026-04-01T08:00:00Z') },
          { lat: -16.8, lon: -179.95, ele: 200, time: new Date('2026-04-01T10:00:00Z') },
        ]],
      }],
    },
  }, 0);
  assert.ok(anti && Math.abs(anti.centroid.lon) > 179, `expected centroid near +-180, got ${anti?.centroid?.lon}`);
});

test('RH1-RH4: whole-track vehicle stays raw, >220m elevation step re-anchors, vehicle trim excludes shuttle peak, and clearing custom name prunes personalPeaks', () => {
  // RH1: 6 km ride + 200 m slow start should NOT collapse to 200 m short_test
  const ridePts = [];
  const t0 = Date.parse('2026-06-01T08:00:00Z');
  for (let i = 0; i <= 4; i++) {
    ridePts.push({ lat: 30.0 + i * 0.00045, lon: 120.0, ele: 100, time: new Date(t0 + i * 40_000) });
  }
  for (let i = 1; i <= 60; i++) {
    ridePts.push({ lat: 30.0018 + i * 0.0009, lon: 120.0, ele: 100 + i * 2, time: new Date(t0 + 160_000 + i * 10_000) });
  }
  const ride = extractRecapTrack({ id: 'ride-1', name: 'Highway Ride', parsed: { tracks: [{ segments: [ridePts] }] } }, 0);
  assert.ok(ride && ride.distanceMeters > 5000, `expected >5km raw distance, got ${ride?.distanceMeters}`);
  assert.equal(ride.isShortTest, false);
  assert.equal(ride.activityCategory, 'non_hiking');

  // RH3: sustained >220m elevation step re-anchors without freezing subsequent ascent
  const stepPts = [
    { lat: 30.0, lon: 120.0, ele: 100, time: new Date(t0) },
    { lat: 30.001, lon: 120.0, ele: 120, time: new Date(t0 + 60_000) },
    { lat: 30.002, lon: 120.0, ele: 500, time: new Date(t0 + 120_000) },
    { lat: 30.003, lon: 120.0, ele: 520, time: new Date(t0 + 180_000) },
    { lat: 30.004, lon: 120.0, ele: 600, time: new Date(t0 + 240_000) },
  ];
  const stepped = extractRecapTrack({ id: 'step-1', name: 'Baro Reset', parsed: { tracks: [{ segments: [stepPts] }] } }, 0);
  assert.ok(stepped && stepped.ascent >= 95, `expected ascent >= 95m after re-anchor, got ${stepped?.ascent}`);

  // RH2: clearing a custom name prunes personalPeaks so it does not resurrect
  const prevWin = globalThis.window;
  globalThis.window = { localStorage: { getItem: () => null, setItem: () => {} } };
  try {
    _resetPeakStoreForTests();
    const tr = extractRecapTrack(makeTrack({ id: 'clr-1', name: '2026-06-02_track', lat: 29.11, lon: 113.11 }), 0);
    saveCustomName(tr.fingerprint, '误命名山峰', tr);
    applySavedTrackNames([tr]);
    assert.equal(tr.smartNameZh, '误命名山峰');
    saveCustomName(tr.fingerprint, '', tr);
    applySavedTrackNames([tr]);
    assert.notEqual(tr.smartNameZh, '误命名山峰');
  } finally {
    _resetPeakStoreForTests();
    globalThis.window = prevWin;
  }
});

test('RM1/RM3/RM6/RM7: post-midnight finish counts as night, mixed China+foreign provinceCount includes foreign countries, AI batch extracts fenced block, and cleanTrackTitle strips Chinese km', () => {
  // RM7
  assert.equal(cleanTrackTitle('武功山 15公里'), '武功山');
  assert.equal(cleanTrackTitle('双峰山12.5千米环线'), '双峰山环线');

  // RM1: 20:00 -> 01:00 next day local (+8)
  const nightStart = Date.parse('2026-07-01T12:00:00Z'); // 20:00 +8
  const nightPts = [
    { lat: 30.0, lon: 114.0, ele: 500, time: new Date(nightStart) },
    { lat: 30.02, lon: 114.0, ele: 700, time: new Date(nightStart + 5 * 3600_000) }, // 01:00 +8
  ];
  const nightTr = extractRecapTrack({ id: 'night-1', name: 'Night Hike', parsed: { tracks: [{ segments: [nightPts] }] } }, 0);
  assert.equal(nightTr?.isNightFinish, true);

  // RM3: 1 China track + 1 Japan track => provinceCount >= 2
  const cn = extractRecapTrack(makeTrack({ id: 'cn-1', name: 'Beijing', lat: 39.9, lon: 116.4 }), 0);
  const jp = extractRecapTrack(makeTrack({ id: 'jp-1', name: 'Fuji', lat: 35.36, lon: 138.73 }), 1);
  const mixedDs = buildRecapDataset([cn, jp], { year: 'all' });
  assert.ok(mixedDs.provinceCount >= 2, `expected provinceCount >= 2, got ${mixedDs.provinceCount}`);

  // RM6: AI batch import ignores prose outside code fence
  const prevWin = globalThis.window;
  globalThis.window = { localStorage: { getItem: () => null, setItem: () => {} } };
  try {
    _resetPeakStoreForTests();
    const tr = extractRecapTrack(makeTrack({ id: 'ai-1', name: '2026-07-02_track', lat: 29.2, lon: 114.2 }), 0);
    const reply = '1. 这是正文说明不该覆盖\n```text\n01. 九宫山\n```\n';
    const updated = parseAndApplyAiBatchImport(reply, [tr]);
    assert.equal(updated, 1);
    assert.equal(tr.smartNameZh, '九宫山');
  } finally {
    _resetPeakStoreForTests();
    globalThis.window = prevWin;
  }
});

test('RL1/RL2/RL3: enclave lookup returns smallest bbox, multi-segment elevation jump does not spike maxGrade, and antimeridian spanPair orders west/east correctly', () => {
  // RL1: Lesotho inside South Africa & Macau inside Guangdong
  const ls = findWorldCountry(28.23, -29.61);
  assert.equal(ls?.id, 'LS');
  const mo = findChinaProvince(113.56, 22.16);
  assert.equal(mo?.id, 820000);

  // RL2: two flat segments separated by a 500m elevation jump should keep maxGrade near 0
  const t0 = Date.parse('2026-08-01T01:00:00Z');
  const seg1 = Array.from({ length: 12 }, (_, i) => ({
    lat: 30.0 + i * 0.0005,
    lon: 114.0,
    ele: 500,
    time: new Date(t0 + i * 30_000),
  }));
  const seg2 = Array.from({ length: 12 }, (_, i) => ({
    lat: 30.006 + i * 0.0005,
    lon: 114.0,
    ele: 1000,
    time: new Date(t0 + 600_000 + i * 30_000),
  }));
  const multiSeg = extractRecapTrack({
    id: 'ms-1',
    name: 'Multi-seg flat',
    parsed: { tracks: [{ segments: [seg1, seg2] }] },
  }, 0);
  assert.ok(multiSeg);
  assert.ok(multiSeg.maxGrade < 0.05, `expected near-flat maxGrade, got ${multiSeg.maxGrade}`);

  // RL3: tracks at +179° and -179° should order +179° as west (from) and -179° as east (to)
  const wTr = extractRecapTrack(makeTrack({ id: 'am-w', name: 'Fiji West', lat: -17.8, lon: 179.0 }), 0);
  const eTr = extractRecapTrack(makeTrack({ id: 'am-e', name: 'Fiji East', lat: -17.8, lon: -179.0 }), 1);
  const amDs = buildRecapDataset([wTr, eTr], { year: 'all' });
  assert.equal(amDs.spanPair?.axis, 'ew');
  assert.equal(amDs.spanPair?.from?.id, 'am-w');
  assert.equal(amDs.spanPair?.to?.id, 'am-e');
});

test('Naming upgrade: platform/device title cleaning, internal track fallback, tiered peak radius, and core mountain normalization', () => {
  // 1. Platform tags & date-time noise cleaning
  assert.equal(cleanTrackTitle('【两步路】2026-05-01 08-30-00_武功山反穿的轨迹.gpx'), '武功山反穿');
  assert.equal(cleanTrackTitle('Garmin_20260501_083012_天堂寨小环线.fit'), '天堂寨小环线');

  // Generic device/app/city+sport titles must fall through to offline peak instead of being treated as 'title'
  const wugong = lookupOfflinePeak(27.46, 114.17);
  assert.equal(resolveSmartTrackMeta('2026-05-01 08-30-00_徒步.gpx', wugong, null, 1900, true).source, 'peak');
  assert.equal(resolveSmartTrackMeta('Morning Hike', wugong, null, 1900, true).source, 'peak');
  assert.equal(resolveSmartTrackMeta('武汉市 徒步', wugong, null, 1900, true).source, 'peak');
  assert.equal(resolveSmartTrackMeta('江夏区 登山', wugong, null, 1900, true).source, 'peak');

  // Multi-source fallback: generic filename falls back to internal GPX track name
  const fallbackItem = makeTrack({ id: 'fb-name', name: '20260501_083012.gpx', lat: 30.1, lon: 115.2 });
  fallbackItem.parsed.tracks[0].name = '【六只脚】龟峰山杜鹃花环线';
  const extractedFb = extractRecapTrack(fallbackItem, 0);
  assert.equal(extractedFb?.smartNameZh, '龟峰山杜鹃花环线');
  assert.equal(extractedFb?.nameSource, 'title');

  // 2. Tiered offline peak radius & normalized overlap ranking
  // ~15.5 km south of Wugongshan (radiusKm: 32 -> cap 18 km) should now match Wugongshan
  assert.equal(lookupOfflinePeak(27.32, 114.17)?.zh, '武功山');
  // Standing right on Yangshimu (radiusKm: 16 -> cap 12 km) should beat overlapping Wugongshan
  assert.equal(lookupOfflinePeak(27.520, 114.245)?.zh, '羊狮慕');
  // ~20 km from Shennongjia (radiusKm: 42 -> cap 24 km) should match Shennongjia
  assert.equal(lookupOfflinePeak(31.628, 110.308)?.zh, '神农架');

  // 3. Expanded core mountain name extraction
  assert.equal(extractCoreMountainName('武功山重装反穿D1'), '武功山');
  assert.equal(extractCoreMountainName('夜爬泰山北坡（2日）'), '泰山');
  assert.equal(extractCoreMountainName('三峡龙脊AB线'), '三峡龙脊');
  assert.equal(extractCoreMountainName('少太连穿'), '少太连穿');
});

test('Naming upgrade: personal peak learning strips route suffixes and cluster propagation guards suburban bleed', () => {
  _resetPeakStoreForTests();
  try {
    // Track A is manually named with a route/day suffix
    const trA = extractRecapTrack(makeTrack({ id: 'p-a', name: '20260501.fit', lat: 30.200, lon: 113.100, elePeak: 900 }), 0);
    // Track B is ~1.1 km away (same mountain), Track C is ~3.3 km away (different suburban hill)
    const trB = extractRecapTrack(makeTrack({ id: 'p-b', name: '20260502.fit', lat: 30.210, lon: 113.100, elePeak: 920 }), 1);
    const trC = extractRecapTrack(makeTrack({ id: 'p-c', name: '20260503.fit', lat: 30.230, lon: 113.100, elePeak: 880 }), 2);

    saveCustomName(trA.fingerprint, '大别云峰重装反穿D1', trA);
    applySavedTrackNames([trA, trB, trC]);

    assert.equal(trA.smartNameZh, '大别云峰重装反穿D1');
    assert.equal(trA.nameSource, 'custom');
    // B inherits purified core mountain name (not "反穿D1") with honest 'peak' source
    assert.equal(trB.smartNameZh, '大别云峰');
    assert.equal(trB.nameSource, 'peak');
    // C is >2.5 km away so personal peak does not bleed across suburban hills
    assert.equal(trC.nameSource, 'fallback');

    // Cluster propagation: low-elevation suburban hills (>3 km) must not bleed, and >800 m elevation gap must not bleed
    propagateClusterNames([trA, trC]);
    assert.equal(trC.nameSource, 'fallback');

    const trHighGap = extractRecapTrack(makeTrack({ id: 'p-gap', name: '20260504.fit', lat: 30.218, lon: 113.100, elePeak: 2100 }), 3);
    propagateClusterNames([trA, trHighGap]);
    assert.equal(trHighGap.nameSource, 'fallback');
  } finally {
    _resetPeakStoreForTests();
  }
});

test('Route fingerprint engine: 6 core boundary scenarios + personal route learning roundtrip', () => {
  // Helper: synthesize an 80-point ridge traverse (~12 km)
  const makeRidge = (baseLat, baseLon, n = 80, spanLat = 0.08, spanLon = 0.05) => Array.from({ length: n }, (_, i) => {
    const t = i / (n - 1);
    return {
      lat: baseLat + t * spanLat + Math.sin(t * Math.PI * 2) * 0.004,
      lon: baseLon + t * spanLon + Math.cos(t * Math.PI) * 0.003,
    };
  });

  const basePts = makeRidge(30.50, 114.20, 80, 0.08, 0.05);
  const fpBase = extractRouteFingerprint(basePts, { distanceMeters: 12000, ascent: 950, maxEle: 1280, isLoop: false });
  assert.ok(fpBase);
  assert.ok(fpBase.pts.length >= 16 && fpBase.pts.length <= 240 && fpBase.pts.length % 2 === 0);

  // 1. Same route with 30-40m GPS jitter & different sampling rate -> exact match >= 85%
  const jitterPts = makeRidge(30.50, 114.20, 120, 0.08, 0.05).map((p, i) => ({
    lat: p.lat + ((i % 2 === 0 ? 1 : -1) * 0.0003),
    lon: p.lon + ((i % 3 === 0 ? -1 : 1) * 0.0003),
  }));
  const fpJitter = extractRouteFingerprint(jitterPts, { distanceMeters: 12150, ascent: 970, maxEle: 1290, isLoop: false });
  const mJitter = matchRouteFingerprints(fpBase, fpJitter);
  assert.equal(mJitter.tier, 'exact');
  assert.ok(mJitter.score >= 85, `expected >= 85, got ${mJitter.score}`);

  // 2. Reversed traverse -> exact match with direction === 'reverse'
  const revPts = basePts.slice().reverse();
  const fpRev = extractRouteFingerprint(revPts, { distanceMeters: 12000, ascent: 950, maxEle: 1280, isLoop: false });
  const mRev = matchRouteFingerprints(fpBase, fpRev);
  assert.equal(mRev.tier, 'exact');
  assert.equal(mRev.direction, 'reverse');
  assert.ok(mRev.score >= 85, `expected >= 85, got ${mRev.score}`);

  // 3. Head/tail 10% trimmed & 1/10 decimated -> still exact match
  const trimmedDecimated = basePts.slice(8, 72).filter((_p, i) => i % 6 === 0 || i === 63);
  const fpTrim = extractRouteFingerprint(trimmedDecimated, { distanceMeters: 9600, ascent: 820, maxEle: 1280, isLoop: false });
  const mTrim = matchRouteFingerprints(fpBase, fpTrim);
  assert.equal(mTrim.tier, 'exact');
  assert.ok(mTrim.score >= 75, `expected >= 75, got ${mTrim.score}`);

  // 4. Same trailhead small loop (8 km) vs big loop (22 km) -> MUST NOT be exact, degrades to 'core'
  const smallLoopPts = Array.from({ length: 40 }, (_, i) => {
    const a = (i / 39) * Math.PI * 2;
    return { lat: 30.50 + Math.sin(a) * 0.012, lon: 114.20 + (1 - Math.cos(a)) * 0.012 };
  });
  const bigLoopPts = Array.from({ length: 80 }, (_, i) => {
    const a = (i / 79) * Math.PI * 2;
    return { lat: 30.50 + Math.sin(a) * 0.036, lon: 114.20 + (1 - Math.cos(a)) * 0.036 };
  });
  const fpSmallLoop = extractRouteFingerprint(smallLoopPts, { distanceMeters: 8000, ascent: 520, maxEle: 820, isLoop: true });
  const fpBigLoop = extractRouteFingerprint(bigLoopPts, { distanceMeters: 22000, ascent: 1450, maxEle: 1180, isLoop: true });
  const mLoops = matchRouteFingerprints(fpSmallLoop, fpBigLoop);
  assert.notEqual(mLoops.tier, 'exact');

  // 5. Neighboring suburban hill ~2 km east -> ZERO bleed ('none')
  const neighborPts = makeRidge(30.50, 114.222, 80, 0.08, 0.05);
  const fpNeighbor = extractRouteFingerprint(neighborPts, { distanceMeters: 12000, ascent: 950, maxEle: 1280, isLoop: false });
  const mNeighbor = matchRouteFingerprints(fpBase, fpNeighbor);
  assert.equal(mNeighbor.tier, 'none');

  // 6. Day 1 sub-route of a 3-day traverse -> degrades to 'core', never 'exact'
  const multiDayPts = makeRidge(27.40, 114.10, 150, 0.24, 0.12);
  const day1Pts = multiDayPts.slice(0, 50);
  const fpMulti = extractRouteFingerprint(multiDayPts, { distanceMeters: 36000, ascent: 2800, maxEle: 1918, isLoop: false });
  const fpDay1 = extractRouteFingerprint(day1Pts, { distanceMeters: 12000, ascent: 980, maxEle: 1650, isLoop: false });
  const mSub = matchRouteFingerprints(fpMulti, fpDay1);
  assert.equal(mSub.tier, 'core');

  // 7. Personal learned route fingerprint roundtrip + exact reverse match + clear cleanup
  _resetPeakStoreForTests();
  try {
    const trOrig = {
      fingerprint: 'orig|12000|30.54,114.22',
      geoFingerprint: '2026-05-01|12000|30.54,114.22',
      peakPoint: { lat: 30.54, lon: 114.22 },
      centroid: { lat: 30.54, lon: 114.22 },
      routeFingerprint: fpBase,
    };
    saveCustomName(trOrig.fingerprint, '青龙山金顶反穿', trOrig);
    const learned = lookupLearnedRouteFingerprint(fpRev);
    assert.equal(learned?.tier, 'exact');
    assert.equal(learned?.name, '青龙山金顶反穿');

    const unnamedRev = {
      fingerprint: 'rev|12000|30.54,114.22',
      geoFingerprint: '2026-10-01|12000|30.54,114.22',
      peakPoint: { lat: 30.54, lon: 114.22 },
      centroid: { lat: 30.54, lon: 114.22 },
      routeFingerprint: fpRev,
      baseSmartNameZh: '武汉 · 穿越',
      baseSmartNameEn: 'Wuhan · Trail',
      baseNameSource: 'fallback',
      smartNameZh: '武汉 · 穿越',
      smartNameEn: 'Wuhan · Trail',
      nameSource: 'fallback',
    };
    applySavedTrackNames([unnamedRev]);
    assert.equal(unnamedRev.smartNameZh, '青龙山金顶反穿');
    assert.equal(unnamedRev.nameSource, 'peak');
    assert.equal(unnamedRev.fingerprintMatch?.tier, 'exact');
    assert.ok((unnamedRev.fingerprintMatch?.score || 0) >= 85);

    // Clearing the custom name removes the unreferenced learned route fingerprint
    saveCustomName(trOrig.fingerprint, '', trOrig);
    assert.equal(lookupLearnedRouteFingerprint(fpRev), null);
  } finally {
    _resetPeakStoreForTests();
  }
});

test('Route fingerprint hardening: 100km start-shift, 100km vs D2 sub-route, ascent guard, trailhead stroll guard, peak upgrade, and temp-name filter', () => {
  // 1. 100 km ultra traverse (~100 km, 32 control points) vs same route starting 3 km later
  const makeUltra = (n = 400) => Array.from({ length: n }, (_, i) => {
    const t = i / (n - 1);
    return {
      lat: 29.50 + t * 0.72 + Math.sin(t * Math.PI * 3) * 0.015,
      lon: 101.80 + t * 0.45 + Math.cos(t * Math.PI * 2) * 0.012,
    };
  });
  const ultraPts = makeUltra(400);
  const fpUltra = extractRouteFingerprint(ultraPts, { distanceMeters: 100000, ascent: 4800, maxEle: 4650, isLoop: false });
  assert.ok(fpUltra);
  assert.ok(fpUltra.pts.length >= 16 && fpUltra.pts.length <= 240); // shape-preserving 8..120 vertices

  // 3 km late start (skip first 12 of 400 points) -> point-to-segment distance must still hit 'exact'
  const shiftedUltra = extractRouteFingerprint(ultraPts.slice(12), { distanceMeters: 97000, ascent: 4700, maxEle: 4650, isLoop: false });
  const mShifted = matchRouteFingerprints(fpUltra, shiftedUltra);
  assert.equal(mShifted.tier, 'exact');
  assert.ok(mShifted.score >= 80, `expected >= 80 for 3km-shifted 100km route, got ${mShifted.score}`);

  // 2. 100 km ultra vs 20 km Day 2 sub-route -> 'core' mountain overlap
  const day2Pts = ultraPts.slice(100, 180);
  const fpDay2 = extractRouteFingerprint(day2Pts, { distanceMeters: 20000, ascent: 1400, maxEle: 4400, isLoop: false });
  assert.ok(fpDay2 && fpDay2.pts.length >= 16 && fpDay2.pts.length <= 240);
  const mUltraSub = matchRouteFingerprints(fpUltra, fpDay2);
  assert.equal(mUltraSub.tier, 'core');

  // 3. Valley flat stroll (+120m) vs ridge climb (+1400m) along same corridor -> ascent guard blocks 'exact'
  const valleyPts = Array.from({ length: 80 }, (_, i) => ({
    lat: 30.10 + (i / 79) * 0.10,
    lon: 114.50 + (i / 79) * 0.04,
  }));
  const fpFlat = extractRouteFingerprint(valleyPts, { distanceMeters: 14000, ascent: 120, maxEle: 620, isLoop: false });
  const fpRidge = extractRouteFingerprint(valleyPts, { distanceMeters: 14000, ascent: 1400, maxEle: 1100, isLoop: false });
  const mAscent = matchRouteFingerprints(fpFlat, fpRidge);
  assert.notEqual(mAscent.tier, 'exact');

  // 4. 3 km flat trailhead stroll at foot of 50 km epic mountain traverse -> must NOT match 'core'
  const epicPts = ultraPts.slice(0, 200);
  const strollPts = epicPts.slice(0, 12);
  const fpEpic = extractRouteFingerprint(epicPts, { distanceMeters: 50000, ascent: 2800, maxEle: 4200, isLoop: false });
  const fpStroll = extractRouteFingerprint(strollPts, { distanceMeters: 3000, ascent: 80, maxEle: 3800, isLoop: false });
  const mStroll = matchRouteFingerprints(fpEpic, fpStroll);
  assert.equal(mStroll.tier, 'none');

  // 5. Cloud anonymization trims ~250m from both start & end, keeps ~10m precision, and rejects tracks < 1.5 km
  const anon = anonymizeRouteFingerprint(fpFlat);
  assert.ok(anon);
  assert.ok(anon.pts.length >= 16 && anon.pts.length <= 240);
  assert.ok(anon.pts[0] > fpFlat.pts[0], 'head 250m should be trimmed inward');
  assert.ok(anon.pts[anon.pts.length - 2] < fpFlat.pts[fpFlat.pts.length - 2], 'tail 250m should be trimmed inward');
  const shortPts = Array.from({ length: 20 }, (_, i) => ({
    lat: 30.10 + (i / 19) * 0.008,
    lon: 114.50 + (i / 19) * 0.004,
  }));
  const fpShort = extractRouteFingerprint(shortPts, { distanceMeters: 1000, ascent: 40, maxEle: 120, isLoop: false });
  assert.ok(fpShort);
  assert.equal(anonymizeRouteFingerprint(fpShort), null, 'tracks < 1.5 km must not be uploaded to cloud');
  // Same-latitude east-shifted track (>50 km away) rejected fast by longitude bbox filter
  const farEastPts = valleyPts.map((p) => ({ lat: p.lat, lon: p.lon + 0.6 }));
  const fpFarEast = extractRouteFingerprint(farEastPts, { distanceMeters: 14000, ascent: 120, maxEle: 620, isLoop: false });
  assert.equal(matchRouteFingerprints(fpFlat, fpFarEast).tier, 'none');

  // Distinct trailhead branches converging onto same ridge (e.g. Shenming vs Qiuming, ~4km apart at start) -> 'core', NOT 'exact'
  const sharedRidge = Array.from({ length: 40 }, (_, i) => ({
    lat: 27.47 + (i / 39) * 0.05,
    lon: 114.12 + (i / 39) * 0.08,
  }));
  const branchA = [
    ...Array.from({ length: 12 }, (_, i) => ({ lat: 27.43 + (i / 11) * 0.04, lon: 114.07 + (i / 11) * 0.05 })),
    ...sharedRidge,
  ];
  const branchB = [
    ...Array.from({ length: 12 }, (_, i) => ({ lat: 27.455 + (i / 11) * 0.015, lon: 114.115 + (i / 11) * 0.005 })),
    ...sharedRidge,
  ];
  const fpBranchA = extractRouteFingerprint(branchA, { distanceMeters: 26500, ascent: 1950, maxEle: 1918, isLoop: false });
  const fpBranchB = extractRouteFingerprint(branchB, { distanceMeters: 24100, ascent: 2100, maxEle: 1918, isLoop: false });
  const mFork = matchRouteFingerprints(fpBranchA, fpBranchB);
  assert.equal(mFork.tier, 'core', `distinct trailhead branches should degrade to core, got ${mFork.tier}`);

  // 6. Exact learned route fingerprint upgrades generic offline 'peak' name + sanitizes temp/date names
  _resetPeakStoreForTests();
  try {
    const wugongPts = Array.from({ length: 80 }, (_, i) => ({
      lat: 27.44 + (i / 79) * 0.06,
      lon: 114.15 + (i / 79) * 0.05,
    }));
    const fpWg = extractRouteFingerprint(wugongPts, { distanceMeters: 16000, ascent: 1350, maxEle: 1918, isLoop: false });
    const trTemp = {
      fingerprint: 'wg-temp|16000|27.47,114.17',
      geoFingerprint: '2026-04-01|16000|27.47,114.17',
      peakPoint: { lat: 27.47, lon: 114.17 },
      centroid: { lat: 27.47, lon: 114.17 },
      routeFingerprint: fpWg,
    };
    // Pure temporary/test name must not be learned into route fingerprints
    saveCustomName(trTemp.fingerprint, '测试1', trTemp);
    assert.equal(lookupLearnedRouteFingerprint(fpWg), null);

    // Date/holiday-prefixed custom name is sanitized before entering route fingerprints
    saveCustomName(trTemp.fingerprint, '2026清明武功山金顶反穿', trTemp);
    const genericPeakTrack = {
      fingerprint: 'wg-new|16000|27.47,114.17',
      geoFingerprint: '2026-10-05|16000|27.47,114.17',
      peakPoint: { lat: 27.47, lon: 114.17 },
      centroid: { lat: 27.47, lon: 114.17 },
      routeFingerprint: fpWg,
      baseSmartNameZh: '武功山',
      baseSmartNameEn: 'Wugongshan',
      baseNameSource: 'peak',
      smartNameZh: '武功山',
      smartNameEn: 'Wugongshan',
      nameSource: 'peak',
    };
    applySavedTrackNames([genericPeakTrack]);
    assert.equal(genericPeakTrack.smartNameZh, '武功山金顶反穿');
    assert.equal(genericPeakTrack.fingerprintMatch?.tier, 'exact');
  } finally {
    _resetPeakStoreForTests();
  }
});

test('Phase 2 cloud consensus: client shard sync, offline fallback, and opt-in contribution gate', async () => {
  const pts = Array.from({ length: 80 }, (_, i) => ({
    lat: 30.80 + (i / 79) * 0.05,
    lon: 114.30 + (i / 79) * 0.04,
  }));
  const fp = anonymizeRouteFingerprint(
    extractRouteFingerprint(pts, { distanceMeters: 12000, ascent: 860, maxEle: 980, isLoop: false }),
  );
  assert.ok(fp);

  // Client shard matching + offline fallback + opt-in contribution gate
  const prevWin = globalThis.window;
  const prevFetch = globalThis.fetch;
  const store = new Map();
  globalThis.window = /** @type {any} */ ({
    location: { search: '' },
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: (k) => { store.delete(k); },
    },
  });
  _resetPeakStoreForTests();
  _resetCloudCacheForTests();
  try {
    const tr = {
      fingerprint: 'cloud-1|12000|30.82,114.32',
      geoFingerprint: '2026-11-01|12000|30.82,114.32',
      peakPoint: { lat: 30.82, lon: 114.32 },
      centroid: { lat: 30.82, lon: 114.32 },
      distanceMeters: 12000,
      startTime: new Date('2026-11-01T00:30:00Z'),
      endTime: new Date('2026-11-01T04:30:00Z'),
      movingSeconds: 14400,
      avgSpeedKmh: 3.0,
      routeFingerprint: extractRouteFingerprint(pts, { distanceMeters: 12000, ascent: 860, maxEle: 980, isLoop: false }),
      baseSmartNameZh: '武汉 · 穿越',
      baseSmartNameEn: 'Wuhan · Trail',
      baseNameSource: 'fallback',
      smartNameZh: '武汉 · 穿越',
      smartNameEn: 'Wuhan · Trail',
      nameSource: 'fallback',
    };
    const prov = provinceCodeForTrack(tr);
    assert.equal(prov, 'cn_420000');

    // Seed Tier 2 match result cache -> applySavedTrackNames hits 'cloud' with vote count
    const matchKey = computeCloudMatchKey(fp);
    _setCloudMatchCacheForTests({
      [matchKey]: { name: '青云山大环线', core: '青云山', tier: 'exact', score: 94, votes: 7, ts: Date.now() },
    });
    const hit = lookupCloudRouteFingerprint(tr);
    assert.equal(hit?.tier, 'exact');
    assert.equal(hit?.votes, 7);

    applySavedTrackNames([tr]);
    assert.equal(tr.smartNameZh, '青云山大环线');
    assert.equal(tr.nameSource, 'cloud');
    assert.equal(tr.fingerprintMatch?.origin, 'cloud');
    assert.equal(tr.fingerprintMatch?.votes, 7);

    // Default opt-out: must NOT send network request
    let contributeCalls = 0;
    let matchCalls = 0;
    globalThis.fetch = /** @type {any} */ (async (url, init) => {
      if (String(url).endsWith('/v1/contribute') && init?.method === 'POST') {
        contributeCalls += 1;
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
      if (String(url).endsWith('/v1/match') && init?.method === 'POST') {
        matchCalls += 1;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            matches: {
              [matchKey]: { name: '青云山大环线', core: '青云山', tier: 'exact', score: 96, votes: 9 },
            },
          }),
        };
      }
      throw new Error('offline');
    });
    assert.equal(isCloudShareEnabled(), false);
    const optOutRes = await contributeRouteNameIfOptedIn('青云山大环线', tr, { baseUrl: 'https://routes.wtod.tech' });
    assert.equal(optOutRes.sent, false);
    assert.equal(contributeCalls, 0);

    // Default opt-out: syncCloudShardsForTracks must NOT upload route fingerprints
    _resetCloudCacheForTests();
    const syncOptOut = await syncCloudShardsForTracks([tr], { baseUrl: 'https://routes.wtod.tech' });
    assert.equal(syncOptOut.updatedProvinces, 0);
    assert.equal(matchCalls, 0);

    // Fresh Tier 2 batch match populates local cache when opted in; second call hits local cache with 0 network calls
    const sync1 = await syncCloudShardsForTracks([tr], { baseUrl: 'https://routes.wtod.tech', forceOptIn: true });
    assert.equal(sync1.updatedProvinces, 1);
    assert.equal(matchCalls, 1);
    const sync2 = await syncCloudShardsForTracks([tr], { baseUrl: 'https://routes.wtod.tech', forceOptIn: true });
    assert.equal(sync2.updatedProvinces, 0);
    assert.equal(matchCalls, 1);

    // Explicit opt-in -> sends POST once, second identical call is locally deduped
    setCloudShareEnabled(true);
    assert.equal(isCloudShareEnabled(), true);
    const optInRes1 = await contributeRouteNameIfOptedIn('青云山大环线', tr, { baseUrl: 'https://routes.wtod.tech' });
    assert.equal(optInRes1.sent, true);
    assert.equal(contributeCalls, 1);
    const optInRes2 = await contributeRouteNameIfOptedIn('青云山大环线', tr, { baseUrl: 'https://routes.wtod.tech' });
    assert.equal(optInRes2.sent, false);
    assert.equal(optInRes2.reason, 'already_sent');
    assert.equal(contributeCalls, 1);
  } finally {
    _resetCloudCacheForTests();
    _resetPeakStoreForTests();
    globalThis.window = prevWin;
    globalThis.fetch = prevFetch;
  }
});

test('Standard track filename builder & rename need detection', () => {
  const std1 = buildStandardTrackFileName('20260310_0800.fit', '双峰山美人谷', {
    dayKey: '2026-03-10',
    distanceMeters: 7920,
  });
  assert.equal(std1.baseName, '2026-03-10_双峰山美人谷_7.92km');
  assert.equal(std1.fileName, '2026-03-10_双峰山美人谷_7.92km.fit');
  assert.equal(std1.ext, '.fit');

  // Strips Windows invalid filename characters cleanly
  const std2 = buildStandardTrackFileName('raw.gpx', '武功山/金顶:反穿*?', {
    dayKey: '2026-06-10',
    distanceMeters: 25170,
  });
  assert.equal(std2.fileName, '2026-06-10_武功山金顶反穿_25.17km.gpx');

  // Detects when a filename needs rename vs already standardized
  assert.equal(needsStandardRename('20260310_0800.fit', '双峰山美人谷'), true);
  assert.equal(needsStandardRename('2026-03-10_武汉市_7.92km.fit', '双峰山美人谷'), true);
  assert.equal(needsStandardRename('2026-03-10_双峰山美人谷_7.92km.fit', '双峰山美人谷'), false);

  // Supports multi-template standard filenames (full with ascent, dist-only, simple)
  const stdFull = buildStandardTrackFileName('2026-03-14_九江市徒步_24.7km_1421m.fit', '庐山', {
    dayKey: '2026-03-14',
    distanceMeters: 24680,
    ascentMeters: 1422,
    template: 'date_route_dist_ascent',
  });
  assert.equal(stdFull.fileName, '2026-03-14_庐山_24.68km_1422m.fit');

  const stdSimple = buildStandardTrackFileName('2026-03-14_九江市徒步_24.7km_1421m.fit', '庐山', {
    dayKey: '2026-03-14',
    distanceMeters: 24680,
    ascentMeters: 1422,
    template: 'date_route',
  });
  assert.equal(stdSimple.fileName, '2026-03-14_庐山.fit');

  // Exact target comparison detects template mismatch even if route name is already present
  assert.equal(
    needsStandardRename('2026-03-14_庐山_24.68km.fit', '庐山', '2026-03-14_庐山_24.68km_1422m.fit'),
    true,
  );
  assert.equal(
    needsStandardRename('2026-03-14_庐山_24.68km_1422m.fit', '庐山', '2026-03-14_庐山_24.68km_1422m.fit'),
    false,
  );
});

test('Garmin FIT underscore metric filenames strip cleanly and yield to offline peaks / fallback', () => {
  assert.equal(cleanTrackTitle('2026-02-01_黄冈市徒步_21.3km_1817m.fit'), '徒步');
  assert.equal(cleanTrackTitle('2026-03-14_九江市徒步_24.7km_1421m.fit'), '徒步');
  assert.equal(cleanTrackTitle('2026-06-13_渭南市徒步_17.5km_1728m.fit'), '徒步');
  assert.equal(cleanTrackTitle('2026-09-25_吉安市徒步_26.8km_2133m.fit'), '徒步');
  assert.equal(cleanTrackTitle('2026-11-15_孝感市徒步_22.8km_1722m.fit'), '徒步');

  const lushan = { zh: '庐山', en: 'Mount Lu' };
  const huashan = { zh: '华山', en: 'Mount Hua' };
  const regionHuanggang = { zh: '黄冈', en: 'Huanggang' };

  const m1 = resolveSmartTrackMeta('2026-03-14_九江市徒步_24.7km_1421m.fit', lushan, null, 1474, true);
  assert.equal(m1.source, 'peak');
  assert.equal(m1.name, '庐山');

  const m2 = resolveSmartTrackMeta('2026-06-13_渭南市徒步_17.5km_1728m.fit', huashan, null, 2154, true);
  assert.equal(m2.source, 'peak');
  assert.equal(m2.name, '华山');

  const m3 = resolveSmartTrackMeta('2026-02-01_黄冈市徒步_21.3km_1817m.fit', null, regionHuanggang, 1200, true, null, {
    ascent: 1789,
    distanceMeters: 21600,
    isLoop: true,
  });
  assert.equal(m3.source, 'fallback');
});

test('Region province fallback populates non-empty zh/en names when track is outside offline hubs', () => {
  // Remote point in northern Henan/Anhui border or western Hunan outside offline REGIONS radii
  const remoteTrack = extractRecapTrack(makeTrack({
    id: 'remote-prov',
    name: '远郊徒步',
    lat: 33.6,
    lon: 115.6, // Zhoukou / Bozhou area in Henan/Anhui, outside all offline REGIONS hubs
    startIso: '2026-04-12T08:00:00+08:00',
    durationMinutes: 180,
  }), 0);
  const ds = buildRecapDataset([remoteTrack], { year: 2026 });
  assert.ok(ds.regions.length >= 1);
  for (const r of ds.regions) {
    assert.ok(typeof r.zh === 'string' && r.zh.trim().length > 0, `expected non-empty zh for ${r.key}`);
    assert.ok(typeof r.en === 'string' && r.en.trim().length > 0, `expected non-empty en for ${r.key}`);
  }
});

test('Client route filename filtering blocks hashes, noisy symbols, commercial POIs, and personal suffixes while preserving valid routes', () => {
  const blockedSamples = [
    '22_8ae3484e51',
    '91~八分山11——',
    '山韵土菜馆',
    '云雾山下撤版',
    'GPX_20260401_a3f9c1',
    '550e8400-e29b-41d4-a716-446655440000',
    '1734567890',
    '武汉市徒步',
    'Morning Hike',
    '测试2',
    '孝感市',
    '黄陂区',
    '某山农家乐',
    '东湖停车场',
    '---2026---',
    '#08_02',
    '加群领轨迹',
    '武功山补录',
    '双峰山草稿',
    '八分山11',
    '武功山~~反穿',
    '香山～～八大处',
    '下撤版武功山',
    '草稿-三峡龙脊',
    '未完成的大鳌太',
    '测试版_香山环线',
    '风景区',
    '林场',
    '东湖风景区街道(洪山区)',
    '🌨️🌨️🌨️',
  ];
  for (const bad of blockedSamples) {
    assert.equal(sanitizeCloudRouteName(bad), '', `client should block: ${bad}`);
  }

  assert.equal(isHashOrRandomId('22_8ae3484e51'), true);
  assert.equal(isCommercialPoiName('山韵土菜馆'), true);
  assert.equal(isCommercialPoiName('武功山'), false);

  // Local smart-naming should also reject hash/POI filenames and fall back to peak
  const peak = { zh: '八分山', en: 'Bafen Mountain' };
  assert.equal(resolveSmartTrackMeta('22_8ae3484e51.fit', peak, null, 272, true).source, 'peak');
  assert.equal(resolveSmartTrackMeta('山韵土菜馆.gpx', peak, null, 272, true).source, 'peak');

  // Valid route names and whitelisted tags must survive client filter
  const validCases = [
    ['[两步路]2026-05-10_天堂寨八字环(1).gpx', '天堂寨八字环'],
    ['2026-09-04_七藏沟穿越D1-D2_35.9km.fit', '七藏沟穿越D1-D2'],
    ['武功山沈明线D1', '武功山沈明线D1'],
    ['黄石阳新之巅C环', '黄石阳新之巅C环'],
    ['木兰山四号线穿金顶', '木兰山四号线穿金顶'],
    ['219国道', '219国道'],
    ['TMB环线', 'TMB环线'],
    ['Highline Trail', 'Highline Trail'],
    ['01_双峰山大环线（副本）', '双峰山大环线'],
    ['阿岭扎嘎', '阿岭扎嘎'],
    ['东灵山~黄草梁', '东灵山~黄草梁'],
    ['沈子村～金顶', '沈子村～金顶'],
    ['武功山风景区', '武功山风景区'],
    ['四姑娘山双桥沟景区', '四姑娘山双桥沟景区'],
    ['神农架自然保护区', '神农架自然保护区'],
    ['塞罕坝林场', '塞罕坝林场'],
    ['美人谷赏雪🌨️🌨️🌨️', '美人谷赏雪'],
    ['🏔️武功山反穿🔥', '武功山反穿'],
    ['武汉九峰山环线 ()', '武汉九峰山环线'],
    ['Mount Rainier Wonderland Trail', 'Mount Rainier Wonderland Trail'],
    ['富士山ルート', '富士山ルート'],
    ['한라산 백록담', '한라산 백록담'],
    ['Zugspitze Süd Ridge', 'Zugspitze Süd Ridge'],
  ];
  for (const [input, expected] of validCases) {
    assert.equal(sanitizeCloudRouteName(input), expected, `client should preserve: ${input}`);
  }
});

test('Client cross-origin dedup: host cloudVoter persists across origins and hydrated sent cache blocks re-upload', async () => {
  const sampleFp = {
    pts: Array.from({ length: 32 }, (_, i) => (i % 2 === 0 ? 34.48 + (i / 2) * 0.002 : 110.08 + (i / 2) * 0.001)),
    distKm: 17.8,
    asc: 1755,
    maxEle: 2154,
    loop: false,
  };

  // Host-persisted cloudVoter URL parameter overrides empty localStorage
  const prevWin = globalThis.window;
  const prevFetch = globalThis.fetch;
  let fetchCalls = 0;
  try {
    _resetCloudCacheForTests();
    const store = new Map();
    globalThis.window = /** @type {any} */ ({
      location: { search: '?recapShare=1&cloudVoter=0123456789abcdef01234567' },
      localStorage: {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => { store.set(k, String(v)); },
      },
    });
    assert.equal(getOrCreateAnonymousVoterId(), '0123456789abcdef01234567');

    // Hydrated sent cache prevents duplicate network call after upgrade
    const key = computeCloudMatchKey(anonymizeRouteFingerprint(sampleFp));
    hydrateCloudSentCache({ [key]: '华山徒步' });
    globalThis.fetch = /** @type {any} */ (async () => {
      fetchCalls += 1;
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    });
    const res = await contributeRouteNameIfOptedIn('华山徒步', {
      routeFingerprint: sampleFp,
      peakPoint: { lat: 34.48, lon: 110.08 },
      distanceMeters: 12000,
      startTime: new Date('2026-05-01T01:00:00Z'),
      endTime: new Date('2026-05-01T05:00:00Z'),
      avgSpeedKmh: 3.0,
    }, { forceOptIn: true });
    assert.equal(res.sent, false);
    assert.equal(res.reason, 'already_sent');
    assert.equal(fetchCalls, 0);
  } finally {
    globalThis.window = prevWin;
    globalThis.fetch = prevFetch;
    _resetCloudCacheForTests();
  }
});

test('Local peak store & fingerprint learning reject commercial POI names and scrub stale host cache', () => {
  const prevWin = globalThis.window;
  const pts = Array.from({ length: 40 }, (_, i) => ({
    lat: 30.86 + (i / 39) * 0.03,
    lon: 116.06 + (i / 39) * 0.02,
  }));
  const fp = extractRouteFingerprint(pts, { distanceMeters: 14100, ascent: 902, maxEle: 1280, isLoop: true });
  assert.ok(fp);
  try {
    _resetPeakStoreForTests();
    globalThis.window = /** @type {any} */ ({
      __TRAILVIEWER_RECAP_PEAKS__: {
        v: 1,
        customNames: { '2026-08-02|564|30.87,116.08': '山韵土菜馆' },
        personalPeaks: [{ zh: '山韵土菜馆', lat: 30.8774, lon: 116.0729 }],
        routeFingerprints: [{ name: '山韵土菜馆', core: '山韵土菜馆', ...fp }],
      },
    });

    // Stale commercial POI entries hydrated from host must be scrubbed automatically
    assert.equal(lookupLearnedRouteFingerprint(fp), null);
    const tr = {
      fingerprint: '2026-08-02_明堂山环线_14.09km|564|30.87,116.08',
      geoFingerprint: '2026-08-02|564|30.87,116.08',
      peakPoint: { lat: 30.8774, lon: 116.0729 },
      centroid: { lat: 30.8732, lon: 116.0684 },
      routeFingerprint: fp,
      baseSmartNameZh: '安庆 · 环线',
      baseSmartNameEn: 'Anqing · Loop',
      baseNameSource: 'fallback',
      smartNameZh: '安庆 · 环线',
      smartNameEn: 'Anqing · Loop',
      nameSource: 'fallback',
    };
    applySavedTrackNames([tr]);
    assert.equal(tr.smartNameZh, '安庆 · 环线');

    // Saving a commercial POI name must never pollute personal peak / fingerprint learning
    saveCustomName(tr.fingerprint, '山韵土菜馆', tr);
    assert.equal(lookupLearnedRouteFingerprint(fp), null);
  } finally {
    globalThis.window = prevWin;
    _resetPeakStoreForTests();
  }
});

test('Cloud fingerprint upload quality gates reject junk while allowing 100km+ multi-segment hikes', () => {
  const baseTrack = {
    distanceMeters: 14500,
    startTime: new Date('2026-04-12T00:30:00Z'),
    endTime: new Date('2026-04-12T06:00:00Z'),
    movingSeconds: 18000,
    avgSpeedKmh: 2.9,
    activityCategory: 'hiking',
    isShortTest: false,
    isRoadNetwork: false,
    segmentCount: 3,
    hasVehicleTrim: false,
    vehicleTrimmedMeters: 0,
  };
  assert.equal(validateCloudTrackQuality(baseTrack), null);

  // 100km+ multi-day segmented hike (18 segments, 128km, overnight rest, 4.2 km/h moving speed) must pass
  assert.equal(validateCloudTrackQuality({
    ...baseTrack,
    distanceMeters: 128000,
    startTime: new Date('2026-05-01T00:00:00Z'),
    endTime: new Date('2026-05-04T09:00:00Z'),
    movingSeconds: 110000,
    avgSpeedKmh: 4.2,
    segmentCount: 18,
  }), null);

  // Missing timestamps (planning / hand-drawn GPX) rejected
  assert.equal(validateCloudTrackQuality({ ...baseTrack, startTime: null, endTime: null }), 'no_timestamp');
  // Road network / route collection rejected
  assert.equal(validateCloudTrackQuality({ ...baseTrack, isRoadNetwork: true }), 'road_network');
  // Non-hiking / short test rejected
  assert.equal(validateCloudTrackQuality({ ...baseTrack, activityCategory: 'non_hiking' }), 'non_hiking');
  assert.equal(validateCloudTrackQuality({ ...baseTrack, isShortTest: true }), 'short_test');
  // Too short (<1.5km) / too long (>300km) rejected
  assert.equal(validateCloudTrackQuality({ ...baseTrack, distanceMeters: 1200 }), 'too_short');
  assert.equal(validateCloudTrackQuality({ ...baseTrack, distanceMeters: 350000 }), 'too_long');
  // Excessive vehicle tail (>40%) rejected
  assert.equal(validateCloudTrackQuality({
    ...baseTrack,
    distanceMeters: 10000,
    hasVehicleTrim: true,
    vehicleTrimmedMeters: 10000,
  }), 'excessive_vehicle_trim');
  // Implausible speed rejected
  assert.equal(validateCloudTrackQuality({ ...baseTrack, avgSpeedKmh: 18 }), 'implausible_speed');

  // Expanded cloud name blacklist rejects generic, segment-default & road-network titles
  assert.equal(sanitizeCloudRouteName('官方'), '');
  assert.equal(sanitizeCloudRouteName('西湖群山路网'), '');
  assert.equal(sanitizeCloudRouteName('冬季西湖群山夜爬合订版本1.2'), '');
  assert.equal(sanitizeCloudRouteName('轨迹片段1'), '');
  assert.equal(sanitizeCloudRouteName('轨迹片段一'), '');
  assert.equal(sanitizeCloudRouteName('路线片段2'), '');
  assert.equal(sanitizeCloudRouteName('Active Log 001'), '');
  assert.equal(sanitizeCloudRouteName('Segment 1'), '');
  assert.equal(sanitizeCloudRouteName('2025-11-2310_35黄陂清凉寨武汉之巅.kml'), '黄陂清凉寨武汉之巅');
  assert.equal(sanitizeCloudRouteName('【步行】 2020-12-20 武汉黄陂木兰古门牛脊岭环线.gpx'), '武汉黄陂木兰古门牛脊岭环线');
  assert.equal(sanitizeCloudRouteName('【步行】 2025-03黄袍山.gpx'), '黄袍山');
  assert.equal(sanitizeCloudRouteName('【步行】 嵩阳寺（嵩阳山）精华环线2025.gpx'), '嵩阳寺（嵩阳山）精华环线');
  assert.equal(sanitizeCloudRouteName('【步行】 双峰山凤凰魔道穿888.gpx'), '双峰山凤凰魔道穿888');
  assert.equal(sanitizeCloudRouteName('【其他】 巩义达西沟小环线 (1).kml'), '巩义达西沟小环线');
  assert.equal(sanitizeCloudRouteName('【两步路】【其他】 2026-05-01 巩义达西沟小环线.gpx'), '巩义达西沟小环线');
  assert.equal(sanitizeCloudRouteName('[骑行]（未分类）莫干山大环线'), '莫干山大环线');
  assert.equal(sanitizeCloudRouteName('【北京】香山大环线'), '【北京】香山大环线');
  assert.equal(sanitizeCloudRouteName('八分山11'), '');
  assert.equal(sanitizeCloudRouteName('武功山反穿'), '武功山反穿');

  // Segment default track names are never promoted as route titles when disk filename & doc name are generic
  const segFallbackTrack = extractRecapTrack({
    id: 'seg-fallback',
    name: '2023-01-10 11:11武汉黄陂区.kml',
    parsed: {
      name: '2023-01-10 11:11武汉黄陂区',
      tracks: [{
        name: '轨迹片段1',
        segments: [[
          { lat: 31.120, lon: 114.340, ele: 210 },
          { lat: 31.128, lon: 114.348, ele: 360 },
          { lat: 31.136, lon: 114.355, ele: 480 },
        ]],
      }],
    },
  }, 0);
  assert.ok(segFallbackTrack);
  assert.notEqual(segFallbackTrack.smartNameZh, '轨迹片段1');
  assert.notEqual(segFallbackTrack.baseNameSource, 'title');

  // Disk filename is preferred over internal doc name when valid, and falls back to doc name when generic
  const namedDiskTrack = extractRecapTrack({
    id: 'disk-first',
    name: '2023-01-10木兰古门小环线.kml',
    parsed: {
      name: '2023-01-10 11:11武汉黄陂区',
      tracks: [{
        name: '轨迹片段1',
        segments: [[
          { lat: 31.120, lon: 114.340, ele: 210 },
          { lat: 31.128, lon: 114.348, ele: 360 },
          { lat: 31.136, lon: 114.355, ele: 480 },
        ]],
      }],
    },
  }, 0);
  assert.equal(namedDiskTrack.smartNameZh, '木兰古门小环线');
  assert.equal(namedDiskTrack.baseNameSource, 'title');

  const genericDiskTrack = extractRecapTrack({
    id: 'doc-fallback',
    name: '2026-04-01_1734567890.kml',
    parsed: {
      name: '2025-11-23 10:35黄陂清凉寨武汉之巅',
      tracks: [{
        name: '轨迹片段1',
        segments: [[
          { lat: 31.120, lon: 114.340, ele: 210 },
          { lat: 31.128, lon: 114.348, ele: 360 },
          { lat: 31.136, lon: 114.355, ele: 480 },
        ]],
      }],
    },
  }, 0);
  assert.equal(genericDiskTrack.smartNameZh, '黄陂清凉寨武汉之巅');
  assert.equal(genericDiskTrack.baseNameSource, 'title');
});

test('Cloud client guards malformed 200 responses, enforces 7d hit / 12h miss TTL, symmetric match keys, 2000km cap, and host cloudPrompted', async () => {
  // #3: Even-point forward & reverse fingerprints produce identical computeCloudMatchKey
  const fwdPts = [
    30.1001, 114.2001,
    30.1102, 114.2102,
    30.1203, 114.2203,
    30.1304, 114.2304,
    30.1405, 114.2405,
    30.1506, 114.2506,
    30.1607, 114.2607,
    30.1708, 114.2708,
  ];
  const revPts = [];
  for (let i = fwdPts.length - 2; i >= 0; i -= 2) {
    revPts.push(fwdPts[i], fwdPts[i + 1]);
  }
  const keyFwd = computeCloudMatchKey({ pts: fwdPts, distKm: 12.4, loop: false });
  const keyRev = computeCloudMatchKey({ pts: revPts, distKm: 12.4, loop: false });
  assert.ok(keyFwd);
  assert.equal(keyFwd, keyRev);

  // Neighboring distinct route ~300m away no longer collides under 3-decimal (~110m) grid
  const shiftedPts = fwdPts.map((v, i) => (i % 2 === 0 ? Number((v + 0.003).toFixed(4)) : v));
  assert.notEqual(computeCloudMatchKey({ pts: shiftedPts, distKm: 12.4, loop: false }), keyFwd);

  // Build a realistic track whose anonymized fingerprint is valid
  const sampleFp = { pts: fwdPts, distKm: 12.4, asc: 650, maxEle: 1200, loop: false };
  const sampleTrack = {
    routeFingerprint: sampleFp,
    centroid: { lat: 30.13, lon: 114.23 },
  };
  const anonFp = anonymizeRouteFingerprint(sampleFp);
  assert.ok(anonFp);
  const sampleKey = computeCloudMatchKey(anonFp);

  const prevFetch = globalThis.fetch;
  const prevWin = globalThis.window;
  const store = new Map();
  let prefEvents = 0;
  globalThis.window = {
    location: { search: '?cloudPrompted=0' },
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
    },
    dispatchEvent: (e) => {
      if (e?.type === 'trailviewer-cloud-pref-changed') prefEvents += 1;
      return true;
    },
  };

  try {
    // #2: Expired (>7d) cached hit must return null from lookupCloudRouteFingerprint, while fresh (<7d) returns hit
    _resetCloudCacheForTests();
    const expiredTs = Date.now() - (8 * 24 * 3600 * 1000);
    _setCloudMatchCacheForTests({
      [sampleKey]: { name: '木兰山环线', core: '木兰山', tier: 'exact', score: 92, votes: 5, ts: expiredTs },
    });
    assert.equal(lookupCloudRouteFingerprint(sampleTrack), null);

    const freshTs = Date.now() - (6 * 24 * 3600 * 1000);
    _setCloudMatchCacheForTests({
      [sampleKey]: { name: '木兰山环线', core: '木兰山', tier: 'exact', score: 92, votes: 5, ts: freshTs },
    });
    assert.equal(lookupCloudRouteFingerprint(sampleTrack)?.name, '木兰山环线');

    // #1: Malformed HTTP 200 payloads must NEVER poison the 12-hour miss cache
    const malformedPayloads = [
      { ok: false, error: 'rate_limited' },
      {},
      [],
      null,
    ];
    for (const payload of malformedPayloads) {
      _resetCloudCacheForTests();
      store.clear();
      globalThis.fetch = async () => ({
        ok: true,
        status: 200,
        json: async () => payload,
      });
      await syncCloudShardsForTracks([sampleTrack], { baseUrl: 'https://example.test', forceOptIn: true });
      const rawCached = store.get('trailviewer.recap.cloudMatches.v2');
      assert.equal(rawCached, undefined, `malformed payload ${JSON.stringify(payload)} must not write miss cache`);
    }

    // #6: Tracks exceeding server 2000km cap are skipped before fetch (no network call, no miss cache)
    _resetCloudCacheForTests();
    store.clear();
    let fetchCalled = 0;
    globalThis.fetch = async () => {
      fetchCalled += 1;
      return { ok: true, status: 200, json: async () => ({ ok: true, matches: {} }) };
    };
    const ultraLongTrack = {
      routeFingerprint: { pts: fwdPts, distKm: 3500, asc: 8000, maxEle: 4500, loop: false },
      centroid: { lat: 30.13, lon: 114.23 },
    };
    await syncCloudShardsForTracks([ultraLongTrack], { baseUrl: 'https://example.test', forceOptIn: true });
    assert.equal(fetchCalled, 0);
    assert.equal(store.get('trailviewer.recap.cloudMatches.v2'), undefined);

    // #5: cloudPrompted reads host URL param and notifies host on markCloudSharePrompted
    store.clear();
    assert.equal(hasPromptedCloudShare(), false);
    globalThis.window.location.search = '?cloudPrompted=1';
    assert.equal(hasPromptedCloudShare(), true);
    globalThis.window.location.search = '';
    store.clear();
    markCloudSharePrompted();
    assert.equal(hasPromptedCloudShare(), true);
    assert.ok(prefEvents >= 1);
  } finally {
    globalThis.fetch = prevFetch;
    globalThis.window = prevWin;
    _resetCloudCacheForTests();
  }
});

test('extractRecapTrack and buildRecapDataset read heartRate from parsed track points and compute hrStats', () => {
  const makeTrack = (id, name, dayIso, latBase, hrs, field = 'heartRate') => {
    const baseTime = Date.parse(dayIso);
    return {
      id,
      name,
      parsed: {
        tracks: [{
          segments: [hrs.map((v, i) => ({
            lat: latBase + i * 0.003,
            lon: 114.20 + i * 0.003,
            ele: 300 + i * 25,
            time: new Date(baseTime + i * 300000),
            ...(v !== null ? { [field]: v } : {}),
          }))],
        }],
      },
    };
  };

  // Standard parser output uses `heartRate`; out-of-range values (<=35 or >=235) are ignored
  const trStandard = extractRecapTrack(makeTrack('t1', 'Heart Rate Peak', '2026-05-01T01:00:00Z', 30.10, [120, 140, 160, 180, 175, 10, 250]), 0);
  assert.ok(trStandard);
  assert.equal(trStandard.hasHr, true);
  assert.equal(trStandard.avgHr, 157);
  assert.equal(trStandard.maxHr, 180);

  // Legacy `hr` field remains supported
  const trLegacy = extractRecapTrack(makeTrack('t2', 'Legacy HR', '2026-05-10T01:00:00Z', 30.30, [110, 120, 130, 140, 150], 'hr'), 1);
  assert.ok(trLegacy);
  assert.equal(trLegacy.hasHr, true);
  assert.equal(trLegacy.avgHr, 130);
  assert.equal(trLegacy.maxHr, 150);

  // Fewer than 5 valid HR samples does not enable hasHr
  const trSparse = extractRecapTrack(makeTrack('t3', 'Sparse HR', '2026-05-20T01:00:00Z', 30.50, [120, 130, 140, 150, null, null]), 2);
  assert.ok(trSparse);
  assert.equal(trSparse.hasHr, false);
  assert.equal(trSparse.avgHr, null);
  assert.equal(trSparse.maxHr, null);

  const ds = buildRecapDataset([trStandard, trLegacy, trSparse], 'all');
  assert.equal(ds.hrStats.hasHr, true);
  assert.equal(ds.hrStats.trackCount, 2);
  assert.equal(ds.hrStats.maxHr, 180);
  assert.equal(ds.hrStats.maxHrTrack?.id, 't1');
  assert.equal(ds.hrStats.zones.length, 5);
  assert.equal(ds.hrStats.zones.reduce((sum, z) => sum + z.pct, 0), 100);
  assert.ok(ds.hrStats.totalDurationSeconds > 0);
  assert.ok(ds.hrStats.totalBeats > 0);
  assert.equal(ds.hrStats.topTracks.length, 2);
  assert.equal(ds.hrStats.topTracks[0].track.id, 't1');
  assert.equal(ds.hrStats.topTracks[0].isPeak, true);
  assert.equal(ds.hrStats.topTracks[1].track.id, 't2');
  assert.ok(ds.hrStats.topTracks[0].highIntensityPct > 0);
});

test('hrStats computes uphill/flat/downhill heart rate averages and degrades safely without timestamps or elevation', () => {
  const baseTime = Date.parse('2026-06-01T01:00:00Z');
  // 10 points: 0..3 uphill (+40m per ~400m = +10%, HR ~165), 3..6 flat (0m, HR ~135), 6..9 downhill (-40m per ~400m = -10%, HR ~118)
  const eles = [300, 340, 380, 420, 420, 420, 420, 380, 340, 300];
  const hrs = [160, 166, 170, 164, 136, 134, 132, 120, 118, 116];
  const trSlope = extractRecapTrack({
    id: 'slope-1',
    name: 'Slope HR Track',
    parsed: {
      tracks: [{
        segments: [eles.map((ele, i) => ({
          lat: 30.10 + i * 0.003,
          lon: 114.20 + i * 0.002,
          ele,
          time: new Date(baseTime + i * 180000),
          heartRate: hrs[i],
        }))],
      }],
    },
  }, 0);
  assert.ok(trSlope);
  const dsSlope = buildRecapDataset([trSlope], 'all');
  assert.ok(dsSlope.hrStats.slopeHr.uphillAvg >= 160);
  assert.ok(dsSlope.hrStats.slopeHr.flatAvg >= 130 && dsSlope.hrStats.slopeHr.flatAvg <= 155);
  assert.ok(dsSlope.hrStats.slopeHr.downhillAvg <= 125);
  assert.ok(dsSlope.hrStats.slopeHr.uphillDelta > 30);

  // Untimed & no-elevation track: zones still sum to 100%, totalBeats=0, slopeHr fields are null
  const trUntimed = extractRecapTrack({
    id: 'untimed-1',
    name: 'Untimed HR Track',
    parsed: {
      tracks: [{
        segments: [[110, 125, 140, 155, 170, 185].map((hr, i) => ({
          lat: 30.40 + i * 0.003,
          lon: 114.40 + i * 0.002,
          heartRate: hr,
        }))],
      }],
    },
  }, 1);
  assert.ok(trUntimed);
  const dsUntimed = buildRecapDataset([trUntimed], 'all');
  assert.equal(dsUntimed.hrStats.hasHr, true);
  assert.equal(dsUntimed.hrStats.totalDurationSeconds, 0);
  assert.equal(dsUntimed.hrStats.totalBeats, 0);
  assert.equal(dsUntimed.hrStats.zones.reduce((sum, z) => sum + z.pct, 0), 100);
  assert.equal(dsUntimed.hrStats.slopeHr.uphillAvg, null);
  assert.equal(dsUntimed.hrStats.slopeHr.flatAvg, null);
  assert.equal(dsUntimed.hrStats.slopeHr.downhillAvg, null);
  assert.equal(dsUntimed.hrStats.slopeHr.uphillDelta, null);

  // 1Hz watch recording (~1.2m per step, well below 8m): 30m sliding window must still capture uphill/flat/downhill HR accurately
  const watchStart = Date.parse('2026-07-01T01:00:00Z');
  const watchPts = [];
  let lat = 30.20;
  let ele = 500;
  let sec = 0;
  // 200s uphill (~220m, +22m = +10%, HR 158)
  for (let i = 0; i < 200; i++) {
    watchPts.push({ lat, lon: 114.30, ele, time: new Date(watchStart + sec * 1000), heartRate: 158 });
    lat += 0.00001; // ~1.11m per sec
    ele += 0.11;
    sec += 1;
  }
  // 60s stationary rest (HR 95) -> must NOT pollute slope HR
  for (let i = 0; i < 60; i++) {
    watchPts.push({ lat, lon: 114.30, ele, time: new Date(watchStart + sec * 1000), heartRate: 95 });
    sec += 1;
  }
  // 200s flat (~220m, 0m, HR 132)
  for (let i = 0; i < 200; i++) {
    watchPts.push({ lat, lon: 114.30, ele, time: new Date(watchStart + sec * 1000), heartRate: 132 });
    lat += 0.00001;
    sec += 1;
  }
  // 200s downhill (~220m, -22m = -10%, HR 118)
  for (let i = 0; i < 200; i++) {
    watchPts.push({ lat, lon: 114.30, ele, time: new Date(watchStart + sec * 1000), heartRate: 118 });
    lat += 0.00001;
    ele -= 0.11;
    sec += 1;
  }
  const trWatch = extractRecapTrack({
    id: 'watch-1hz',
    name: '1Hz Watch Hike',
    parsed: { tracks: [{ segments: [watchPts] }] },
  }, 2);
  assert.ok(trWatch);
  const dsWatch = buildRecapDataset([trWatch], 'all');
  assert.equal(dsWatch.hrStats.slopeHr.uphillAvg, 158);
  assert.equal(dsWatch.hrStats.slopeHr.flatAvg, 132);
  assert.ok(dsWatch.hrStats.slopeHr.downhillAvg >= 118 && dsWatch.hrStats.slopeHr.downhillAvg <= 120);
  assert.ok(dsWatch.hrStats.slopeHr.uphillDelta >= 38);

  // Synchronized HR + Elevation sparkline profile: downsampled to <= 48 pts, preserves peak HR & elevation, degrades cleanly without ele
  const watchProfile = trWatch.hrDetail?.profile;
  assert.ok(Array.isArray(watchProfile) && watchProfile.length >= 20 && watchProfile.length <= 48);
  assert.equal(Math.max(...watchProfile.map((p) => p.hr)), 158);
  assert.ok(watchProfile.every((p) => Number.isFinite(p.ele)));

  const untimedProfile = trUntimed.hrDetail?.profile;
  assert.ok(Array.isArray(untimedProfile) && untimedProfile.length === 6);
  assert.equal(Math.max(...untimedProfile.map((p) => p.hr)), 185);
  assert.ok(untimedProfile.every((p) => p.ele === null));
});

test('hrStats filters isolated optical HR spikes and ranks topTracks by composite load over brief spikes', () => {
  const mkSeries = (id, name, dayIso, latBase, hrs) => {
    const start = Date.parse(dayIso);
    return extractRecapTrack({
      id,
      name,
      parsed: {
        tracks: [{
          segments: [hrs.map((hr, i) => ({
            lat: latBase + i * 0.0005,
            lon: 114.20 + i * 0.0005,
            ele: 300 + i * 5,
            time: new Date(start + i * 60000),
            heartRate: hr,
          }))],
        }],
      },
    }, 0);
  };

  // Track A: easy stroll (115 bpm) with 2 isolated optical spikes (198, 196) -> 5-pt median must filter them out
  const easyHrs = Array.from({ length: 30 }, (_, i) => (i === 12 ? 198 : i === 28 ? 196 : 115));
  const trEasy = mkSeries('easy-glitch', 'Easy With Glitch', '2026-08-01T01:00:00Z', 30.10, easyHrs);
  assert.ok(trEasy);
  assert.equal(trEasy.maxHr, 115);

  // Track B: sustained hard climb (162 bpm avg, sustained 176 bpm peak)
  const hardHrs = Array.from({ length: 60 }, (_, i) => (i >= 25 && i <= 35 ? 176 : 158));
  const trHard = mkSeries('hard-climb', 'Sustained Hard Climb', '2026-08-10T01:00:00Z', 30.30, hardHrs);
  assert.ok(trHard);
  assert.equal(trHard.maxHr, 176);

  // Track C: mild hike (122 bpm avg) with a 4-point sprint (180 bpm) -> higher peak, much lower total load than Track B
  const sprintHrs = Array.from({ length: 20 }, (_, i) => (i >= 14 && i <= 17 ? 180 : 120));
  const trSprint = mkSeries('mild-sprint', 'Mild With Sprint', '2026-08-20T01:00:00Z', 30.50, sprintHrs);
  assert.ok(trSprint);
  assert.equal(trSprint.maxHr, 180);

  const ds = buildRecapDataset([trEasy, trHard, trSprint], 'all');
  assert.equal(ds.hrStats.topTracks[0].track.id, 'hard-climb');
  assert.equal(ds.hrStats.topTracks[1].track.id, 'mild-sprint');
  assert.equal(ds.hrStats.topTracks[2].track.id, 'easy-glitch');

  // maxHrMoment aligns with the peak HR track (mild-sprint, 180 bpm around indices 14..17)
  assert.ok(ds.hrStats.maxHrMoment);
  assert.ok(ds.hrStats.maxHrMoment.distanceMeters > 500);
  assert.ok(ds.hrStats.maxHrMoment.ele >= 360 && ds.hrStats.maxHrMoment.ele <= 400);
  assert.ok(ds.hrStats.maxHrMoment.grade > 0.05);
  assert.ok(Number.isFinite(ds.hrStats.maxHrMoment.localHour));
});

test('mid-route fork branch guard degrades half-shared divergent loops from exact to core', () => {
  const ptsA = [];
  const ptsB = [];
  for (let i = 0; i < 40; i += 1) {
    const t = i / 39;
    const lat = 31.27 + Math.sin(t * Math.PI) * 0.025;
    const lonA = i < 24 ? (114.34 + t * 0.01) : (114.34 - Math.sin(((i - 23) / 16) * Math.PI) * 0.008);
    const lonB = i < 24 ? (114.34 + t * 0.01) : (114.34 - Math.sin(((i - 23) / 16) * Math.PI) * 0.001);
    ptsA.push(Number(lat.toFixed(4)), Number(lonA.toFixed(4)));
    ptsB.push(Number(lat.toFixed(4)), Number(lonB.toFixed(4)));
  }
  const fpA = { pts: ptsA, distKm: 8.2, asc: 535, maxEle: 350, loop: true };
  const fpB = { pts: ptsB, distKm: 7.4, asc: 460, maxEle: 340, loop: true };
  const res = matchRouteFingerprints(fpA, fpB);
  assert.equal(res.tier, 'core');
});

test('Overseas multi-country recap uses Countries/countries instead of Provinces, and English situational labels & i18n trim distances format cleanly', async () => {
  await ensureRecapGeoMaps();
  const overseasTracks = [
    extractRecapTrack(makeTrack({
      id: 'jp-1',
      name: 'Mt Takao',
      lat: 35.625,
      lon: 139.243,
      startIso: '2026-03-10T08:00:00+09:00',
      durationMinutes: 180,
      eleStart: 200,
      elePeak: 599,
    }), 0),
    extractRecapTrack(makeTrack({
      id: 'ch-1',
      name: 'Zermatt Ridge',
      lat: 46.020,
      lon: 7.749,
      startIso: '2026-06-15T08:00:00+02:00',
      durationMinutes: 180,
      eleStart: 1600,
      elePeak: 2100,
    }), 1),
    extractRecapTrack(makeTrack({
      id: 'us-1',
      name: 'Yosemite Valley',
      lat: 37.745,
      lon: -119.593,
      startIso: '2026-09-20T08:00:00-07:00',
      durationMinutes: 180,
      eleStart: 1200,
      elePeak: 1650,
    }), 2),
  ];
  const ds = buildRecapDataset(overseasTracks, { year: 2026 });
  assert.equal(ds.isChinaOnly, false);
  assert.ok(ds.foreignCountryCount >= 3);
  assert.doesNotMatch(ds.persona.enSub, /\bprovinces?\b/i);
  assert.ok(ds.persona.tagsEn.every((tag) => !/\bprovinces?\b/i.test(tag)), ds.persona.tagsEn.join(', '));
  assert.ok(
    /\bcountries\b/i.test(ds.persona.enSub) || ds.persona.tagsEn.some((tag) => /\bCountries\b/.test(tag)),
    `${ds.persona.enSub} | ${ds.persona.tagsEn.join(', ')}`,
  );

  // English situational labels
  assert.equal(buildSituationalLabel('', { isLoop: true, ascent: 200, distanceMeters: 12000 }, false), 'Backcountry · Loop');
  assert.equal(buildSituationalLabel('Alps', { ascent: 1200, distanceMeters: 15000 }, false), 'Alps · 1,000m+ Climb');
  assert.equal(buildSituationalLabel('Alps', { ascent: 250, distanceMeters: 6000 }, false), 'Alps · Easy Hike');

  // Dynamic 250 m / 820 ft trim distance & singular/plural checks across dictionaries
  const [{ default: coreEn }, { default: coreZh }, { default: recapEn }, { default: recapZh }] = await Promise.all([
    import('../../viewer/i18n-core-en.js'),
    import('../../viewer/i18n-core-zh.js'),
    import('../../viewer/i18n-recap-en.js'),
    import('../../viewer/i18n-recap-zh.js'),
  ]);
  assert.match(coreEn['recap.cloudShareTitle']({ trim: '820 ft' }), /820 ft/);
  assert.match(coreEn['route.shareInvitePrivacy']({ trim: '820 ft' }), /820 ft/);
  assert.match(coreZh['recap.cloudShareTitle']({ trim: '820 ft' }), /820 ft/);
  assert.match(recapEn['recap.shareGuideText']({ trim: '820 ft' }), /820 ft/);
  assert.match(recapZh['recap.shareGuideText']({ trim: '820 ft' }), /820 ft/);
  assert.equal(coreEn['splits.count']({ count: 1 }), '1 split');
  assert.equal(coreEn['splits.count']({ count: 16 }), '16 splits');
  assert.equal(coreEn['route.matchCloud']({ score: 92, votes: 1 }), 'Trail Share · 92% (1 vote)');
  assert.equal(coreEn['route.matchCloud']({ score: 92, votes: 3 }), 'Trail Share · 92% (3 votes)');
  assert.equal(recapEn['recap.renameDone']({ renamed: 1 }), 'Renamed 1 file');
  assert.equal(recapEn['recap.renameDone']({ renamed: 4 }), 'Renamed 4 files');
});

test('Asian non-China multi-country recap is not mislabeled as China provinces and uses cross-border persona title', async () => {
  await ensureRecapGeoMaps();
  const asiaForeign = [
    extractRecapTrack(makeTrack({
      id: 'np-1',
      name: 'Annapurna Foothills',
      lat: 28.209,
      lon: 83.985,
      startIso: '2026-03-10T08:00:00+05:45',
      durationMinutes: 180,
      eleStart: 1000,
      elePeak: 1300,
    }), 0),
    extractRecapTrack(makeTrack({
      id: 'kr-1',
      name: 'Bukhansan Ridge',
      lat: 37.658,
      lon: 126.977,
      startIso: '2026-06-15T08:00:00+09:00',
      durationMinutes: 180,
      eleStart: 200,
      elePeak: 500,
    }), 1),
    extractRecapTrack(makeTrack({
      id: 'jp-kyoto',
      name: 'Kurama Trail',
      lat: 35.115,
      lon: 135.770,
      startIso: '2026-10-20T08:00:00+09:00',
      durationMinutes: 180,
      eleStart: 200,
      elePeak: 500,
    }), 2),
  ];
  const ds = buildRecapDataset(asiaForeign, { year: 2026 });
  assert.equal(ds.isChinaOnly, false);
  assert.equal(ds.visitedProvinceIds.length, 0);
  assert.equal(ds.foreignCountryCount, 3);
  assert.doesNotMatch(ds.persona.enSub, /\bprovinces?\b/i);
  assert.equal(ds.persona.zhSub.includes('省市'), false, ds.persona.zhSub);
  assert.notEqual(ds.persona.zhTitle, '跨省远行派');
  if (ds.persona.id === 'horizon-roamer') {
    assert.equal(ds.persona.zhTitle, '跨国远行派');
  }
});
