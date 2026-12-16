import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RECAP_MIN_OVERLAY_TRACKS,
  extractRecapTrack,
  buildRecapDataset,
} from '../../viewer/recap-analysis.js';
import {
  buildSituationalLabel,
  cleanTrackTitle,
  extractDescPeakHint,
  extractWaypointPeakHint,
  isBannedAdminPlaceName,
  lookupOfflinePeak,
  lookupOfflineRegion,
  resolveSmartTrackName,
} from '../../viewer/recap-regions.js';
import {
  formatAiExportList,
  parseAndApplyAiBatchImport,
} from '../../viewer/recap-geocode.js';
import {
  CHINA_PROVINCES,
  findChinaProvince,
} from '../../viewer/recap-china-map.js';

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

test('RECAP_MIN_OVERLAY_TRACKS enforces at least 7 overlaid tracks', () => {
  assert.equal(RECAP_MIN_OVERLAY_TRACKS, 7);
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

  // Waypoint summit hint extraction
  const wptHint = extractWaypointPeakHint([
    { name: '起点', lat: 30.0, lon: 110.0 },
    { name: '三峡之巅观景台', lat: 30.01, lon: 110.01 },
  ], { lat: 30.01, lon: 110.01 });
  assert.equal(wptHint, '三峡之巅');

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
