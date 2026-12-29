import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSingleTrackRecog,
} from '../../viewer/single-track-recog.js';
import {
  isMeaningfulTrackName,
  isUnnamedTrackFile,
  resolveSummaryHeading,
} from '../../viewer/track-name-policy.js';

function flushAsync() {
  return new Promise((resolve) => setTimeout(resolve, 10));
}

function createHarness({
  fileName = '2026-05-01_1420.gpx',
  cloudOptIn = false,
  hasHost = true,
  hasPrompted = false,
  extractedTrack = null,
  personalMatch = null,
  cloudMatch = null,
  sanitizeResult = '',
  needsRename = true,
  contributeResult = { sent: true, status: 200 },
} = {}) {
  let optIn = cloudOptIn;
  let prompted = hasPrompted;
  let currentFile = fileName;
  const liveState = {
    fileName,
    gpx: { name: fileName.replace(/\.\w+$/, '') },
    summary: { distanceMeters: 12400 },
  };
  const calls = {
    loadModules: 0,
    syncCloud: 0,
    contribute: [],
    saveCustom: [],
    suggestions: [],
    invites: [],
    toasts: [],
    renamedTo: [],
  };

  const mockModules = {
    analysisMod: {
      extractRecapTrack: () => extractedTrack || {
        fingerprint: 'fp-1',
        dayKey: '2026-05-01',
        distanceMeters: 12400,
        baseNameSource: sanitizeResult ? 'title' : 'fallback',
        nameSource: sanitizeResult ? 'title' : 'fallback',
        smartNameZh: sanitizeResult || '咸宁 · 环线',
        smartNameEn: sanitizeResult || 'Xianning · Loop',
        fingerprintMatch: null,
      },
    },
    geocodeMod: {
      loadHostPeakStore: async () => {},
      applySavedTrackNames: ([tr]) => {
        if (calls.syncCloud > 0 && cloudMatch) {
          tr.smartNameZh = cloudMatch.name;
          tr.smartNameEn = cloudMatch.name;
          tr.nameSource = 'cloud';
          tr.fingerprintMatch = { tier: 'exact', origin: 'cloud', score: cloudMatch.score, votes: cloudMatch.votes };
        } else if (personalMatch) {
          tr.smartNameZh = personalMatch.name;
          tr.smartNameEn = personalMatch.name;
          tr.nameSource = 'peak';
          tr.fingerprintMatch = { tier: 'exact', origin: 'personal', score: personalMatch.score };
        }
      },
      saveCustomName: (fp, name, tr) => {
        calls.saveCustom.push({ fp, name, tr });
      },
    },
    cloudMod: {
      hasPromptedCloudShare: () => prompted,
      markCloudSharePrompted: () => { prompted = true; },
      contributeRouteNameIfOptedIn: async (name, tr, opts) => {
        calls.contribute.push({ name, tr, opts });
        return contributeResult;
      },
      syncCloudShardsForTracks: async () => {
        calls.syncCloud += 1;
        return { updatedProvinces: cloudMatch ? 1 : 0, totalRoutes: cloudMatch ? 1 : 0 };
      },
    },
    regionsMod: {
      sanitizeCloudRouteName: () => sanitizeResult,
      needsStandardRename: () => needsRename,
      cleanTrackTitle: (raw) => raw.trim(),
      buildStandardTrackFileName: (_cur, name) => ({
        baseName: `2026-05-01_${name.trim()}_12.4km`,
        fileName: `2026-05-01_${name.trim()}_12.4km.gpx`,
        ext: '.gpx',
      }),
    },
  };

  const renderInfo = {
    setRouteSuggestion: (s) => calls.suggestions.push(s),
    showShareInvite: (h) => calls.invites.push(h),
    setFileName: (next) => { currentFile = next; },
  };

  const hostBridge = {
    hasHost,
    renameTracks: async ([req]) => {
      calls.renamedTo.push(req.newBaseName);
      return [{ status: 'renamed', newName: `${req.newBaseName}.gpx` }];
    },
  };

  const recog = createSingleTrackRecog({
    hostBridge,
    t: (key, vals) => (vals ? `${key}:${JSON.stringify(vals)}` : key),
    isChinese: () => true,
    showToast: (msg) => calls.toasts.push(msg),
    getFileName: () => currentFile,
    getLiveState: () => liveState,
    getEditedGpx: () => liveState.gpx,
    renderInfo,
    readCloudShareOptIn: () => optIn,
    writeCloudShareOptIn: (next) => { optIn = next; },
    delayMs: 0,
    loadModules: async () => {
      calls.loadModules += 1;
      return mockModules;
    },
  });

  return {
    recog,
    liveState,
    calls,
    setOptIn: (v) => { optIn = v; },
    getOptIn: () => optIn,
    isPrompted: () => prompted,
  };
}

test('isUnnamedTrackFile / isMeaningfulTrackName unified corpus distinguishes route names from noise', () => {
  const unnamedCases = [
    '2026.kml',
    '111',
    '2026-05-01_1420.gpx',
    'activity_18293746.fit',
    'Track_001.gpx',
    'a1b2c3d4e5f67890.kml',
    '2026-05-01_户外徒步_12.4km.gpx',
    '武汉市徒步.gpx',
    '2026 - 副本.kml',
    '2026 - 副本 (2).kml',
    '轨迹备份.kml',
    '轨迹片段1',
    'Active Log',
    '山韵土菜馆.gpx',
    '全季酒店',
    '武汉市',
  ];
  for (const name of unnamedCases) {
    assert.equal(isUnnamedTrackFile(name), true, `Expected unnamed: ${name}`);
  }

  const meaningfulCases = [
    '武功山环线.gpx',
    '2026-05-01_双峰山小环线_12.4km.gpx',
    '2026-04-05_少太_31.86km.kml',
    'Mt_Fuji_Yoshida_Loop.gpx',
    'Synthetic hike',
    '嵩山少太连穿经典线',
    '2026-04-05_少太连穿 - 副本.kml',
  ];
  for (const name of meaningfulCases) {
    assert.equal(isMeaningfulTrackName(name), true, `Expected meaningful: ${name}`);
  }
});

test('Cloud share OFF + normal filename skips module loading completely', async () => {
  const h = createHarness({
    fileName: '2026-05-01_武功山环线_18.2km.gpx',
    cloudOptIn: false,
    sanitizeResult: '武功山环线',
  });
  h.recog.schedule({ gpx: h.liveState.gpx, summary: h.liveState.summary, elevations: null, liveState: h.liveState });
  await flushAsync();

  assert.equal(h.calls.loadModules, 0);
  assert.equal(h.calls.syncCloud, 0);
  assert.equal(h.calls.suggestions.length, 0);
});

test('Cloud share OFF + unnamed filename matches personal route fingerprint with zero cloud requests', async () => {
  const h = createHarness({
    fileName: '2026-05-01_1420.gpx',
    cloudOptIn: false,
    personalMatch: { name: '双峰山小环线', score: 96 },
  });
  h.recog.schedule({ gpx: h.liveState.gpx, summary: h.liveState.summary, elevations: null, liveState: h.liveState });
  await flushAsync();

  assert.equal(h.calls.loadModules, 1);
  assert.equal(h.calls.syncCloud, 0);
  assert.equal(h.calls.suggestions.length, 1);
  assert.equal(h.calls.suggestions[0].mode, 'match');
  assert.equal(h.calls.suggestions[0].name, '双峰山小环线');
});

test('Cloud share OFF + unnamed filename shows rename guide and triggers one-time opt-in invite after rename', async () => {
  const h = createHarness({
    fileName: 'activity_123456.fit',
    cloudOptIn: false,
  });
  h.recog.schedule({ gpx: h.liveState.gpx, summary: h.liveState.summary, elevations: null, liveState: h.liveState });
  await flushAsync();

  assert.equal(h.calls.syncCloud, 0);
  assert.equal(h.calls.suggestions.length, 1);
  assert.equal(h.calls.suggestions[0].mode, 'guide');

  const ok = await h.recog.renamePrimary('明堂山环线', 'guide');
  assert.equal(ok, true);
  assert.equal(h.calls.saveCustom.length, 1);
  assert.equal(h.calls.saveCustom[0].name, '明堂山环线');
  assert.equal(h.calls.invites.length, 1);

  h.calls.invites[0].onEnable();
  assert.equal(h.getOptIn(), true);
  assert.equal(h.isPrompted(), true);
  assert.equal(h.calls.contribute.length, 1);
  assert.equal(h.calls.contribute[0].name, '明堂山环线');
});

test('Cloud share ON + normal filename contributes silently without rename nag', async () => {
  const h = createHarness({
    fileName: '2026-05-01_武功山环线_18.2km.gpx',
    cloudOptIn: true,
    sanitizeResult: '武功山环线',
  });
  h.recog.schedule({ gpx: h.liveState.gpx, summary: h.liveState.summary, elevations: null, liveState: h.liveState });
  await flushAsync();

  assert.equal(h.calls.loadModules, 1);
  assert.equal(h.calls.contribute.length, 1);
  assert.equal(h.calls.contribute[0].name, '武功山环线');
  assert.equal(h.calls.suggestions.length, 0);
});

test('Cloud share ON + unnamed filename syncs community shards and suggests community route', async () => {
  const h = createHarness({
    fileName: '2026-05-01_1420.gpx',
    cloudOptIn: true,
    cloudMatch: { name: '三峡龙脊', score: 94, votes: 7 },
  });
  h.recog.schedule({ gpx: h.liveState.gpx, summary: h.liveState.summary, elevations: null, liveState: h.liveState });
  await flushAsync();

  assert.equal(h.calls.syncCloud, 1);
  assert.equal(h.calls.suggestions.length, 1);
  assert.equal(h.calls.suggestions[0].mode, 'match');
  assert.equal(h.calls.suggestions[0].name, '三峡龙脊');
});

test('Toggling cloud share ON mid-preview re-evaluates active normal track and contributes immediately', async () => {
  const h = createHarness({
    fileName: '2026-05-01_武功山环线_18.2km.gpx',
    cloudOptIn: false,
    sanitizeResult: '武功山环线',
  });
  h.recog.schedule({ gpx: h.liveState.gpx, summary: h.liveState.summary, elevations: null, liveState: h.liveState });
  await flushAsync();
  assert.equal(h.calls.loadModules, 0);

  h.setOptIn(true);
  h.recog.onCloudShareToggled(true);
  await flushAsync();

  assert.equal(h.calls.loadModules, 1);
  assert.equal(h.calls.contribute.length, 1);
  assert.equal(h.calls.contribute[0].name, '武功山环线');
});

test('Unnamed file hitting offline peak library still shows naming guide instead of dropping silently', async () => {
  const h = createHarness({
    fileName: '2026.kml',
    cloudOptIn: false,
    extractedTrack: {
      fingerprint: 'fp-peak',
      dayKey: '2026-12-24',
      distanceMeters: 31860,
      baseNameSource: 'peak',
      nameSource: 'peak',
      smartNameZh: '南太行',
      smartNameEn: 'South Taihang',
      fingerprintMatch: null,
    },
  });
  h.recog.schedule({ gpx: h.liveState.gpx, summary: h.liveState.summary, elevations: null, liveState: h.liveState });
  await flushAsync();

  assert.equal(h.calls.loadModules, 1);
  assert.equal(h.calls.syncCloud, 0);
  assert.equal(h.calls.suggestions.length, 1);
  assert.equal(h.calls.suggestions[0].mode, 'guide');
});

test('Unnamed file matching locally saved custom name shows one-click rename match suggestion', async () => {
  const h = createHarness({
    fileName: '2026.kml',
    cloudOptIn: false,
    extractedTrack: {
      fingerprint: 'fp-custom',
      dayKey: '2026-12-24',
      distanceMeters: 31860,
      baseNameSource: 'fallback',
      nameSource: 'custom',
      smartNameZh: '双峰山小环线',
      smartNameEn: '双峰山小环线',
      fingerprintMatch: null,
    },
  });
  h.recog.schedule({ gpx: h.liveState.gpx, summary: h.liveState.summary, elevations: null, liveState: h.liveState });
  await flushAsync();

  assert.equal(h.calls.loadModules, 1);
  assert.equal(h.calls.syncCloud, 0);
  assert.equal(h.calls.suggestions.length, 1);
  assert.equal(h.calls.suggestions[0].mode, 'match');
  assert.equal(h.calls.suggestions[0].name, '双峰山小环线');
  assert.equal(h.calls.suggestions[0].hint, 'route.matchCustom');
});

test('Unnamed disk file (2026.kml) with KML description hint still shows naming guide', async () => {
  const h = createHarness({
    fileName: '2026.kml',
    cloudOptIn: false,
    sanitizeResult: '',
    extractedTrack: {
      fingerprint: 'fp-desc',
      dayKey: '2026-04-05',
      distanceMeters: 31860,
      baseNameSource: 'title',
      nameSource: 'title',
      smartNameZh: '节假日的嵩山',
      smartNameEn: '节假日的嵩山',
      fingerprintMatch: null,
    },
  });
  h.recog.schedule({ gpx: h.liveState.gpx, summary: h.liveState.summary, elevations: null, liveState: h.liveState });
  await flushAsync();

  assert.equal(h.calls.loadModules, 1);
  assert.equal(h.calls.contribute.length, 0);
  assert.equal(h.calls.suggestions.length, 1);
  assert.equal(h.calls.suggestions[0].mode, 'guide');
});

test('resolveSummaryHeading prefers meaningful internal name, falls back to disk name when internal is junk', () => {
  assert.equal(resolveSummaryHeading('111', '2026-04-05_少太_31.86km.kml'), '2026-04-05_少太_31.86km');
  assert.equal(resolveSummaryHeading('轨迹片段1', '2026-04-05_少太连穿_31.86km.kml'), '2026-04-05_少太连穿_31.86km');
  assert.equal(resolveSummaryHeading('嵩山少太连穿经典线', '嵩山.gpx'), '嵩山少太连穿经典线');
  assert.equal(resolveSummaryHeading('Synthetic hike', 'track-time-ele.gpx'), 'Synthetic hike');
  assert.equal(resolveSummaryHeading('嵩山少太连穿', '2026.kml'), '嵩山少太连穿');
  assert.equal(resolveSummaryHeading('111', '2026.kml'), '2026');
});

test('Private track policy hard-blocks contribution and cloud lookup even when cloud share is ON or toggled ON', async () => {
  const statuses = [];
  const h = createHarness({
    fileName: '梅里内转雨崩5天全线.kml',
    cloudOptIn: true,
    hasHost: false,
    sanitizeResult: '梅里内转雨崩5天全线',
  });
  h.recog.schedule({
    gpx: h.liveState.gpx,
    summary: h.liveState.summary,
    elevations: null,
    liveState: h.liveState,
    cloudSharePolicy: {
      isPrivate: true,
      eligible: false,
      reason: 'dom_private_badge',
      onStatus: (info) => statuses.push(info),
    },
  });
  await flushAsync();

  assert.equal(h.calls.loadModules, 0);
  assert.equal(h.calls.contribute.length, 0);
  assert.equal(h.calls.syncCloud, 0);
  assert.deepEqual(statuses, [{ status: 'blocked_private', reason: 'dom_private_badge' }]);

  // Toggling OFF -> ON must still hard-block the private track.
  h.setOptIn(false);
  h.recog.onCloudShareToggled(false);
  h.setOptIn(true);
  h.recog.onCloudShareToggled(true);
  await flushAsync();

  assert.equal(h.calls.loadModules, 0);
  assert.equal(h.calls.contribute.length, 0);
  assert.equal(h.calls.syncCloud, 0);
  assert.deepEqual(statuses.at(-1), { status: 'blocked_private', reason: 'dom_private_badge' });
});

test('Private unnamed track in web viewer never queries cloud shards', async () => {
  const statuses = [];
  const h = createHarness({
    fileName: '2026-05-01_1420.kml',
    cloudOptIn: true,
    hasHost: false,
    cloudMatch: { name: '三峡龙脊', score: 95, votes: 8 },
  });
  h.recog.schedule({
    gpx: h.liveState.gpx,
    summary: h.liveState.summary,
    elevations: null,
    liveState: h.liveState,
    cloudSharePolicy: {
      isPrivate: true,
      eligible: false,
      reason: 'private_track',
      onStatus: (info) => statuses.push(info),
    },
  });
  await flushAsync();

  assert.equal(h.calls.loadModules, 0);
  assert.equal(h.calls.contribute.length, 0);
  assert.equal(h.calls.syncCloud, 0);
  assert.deepEqual(statuses, [{ status: 'blocked_private', reason: 'private_track' }]);
});

test('Extension casual-title filter prevents contribution and emits filtered_name', async () => {
  const statuses = [];
  const h = createHarness({
    fileName: '2025-10-01 随便溜达.kml',
    cloudOptIn: true,
    hasHost: false,
    sanitizeResult: '随便溜达',
  });
  h.recog.schedule({
    gpx: h.liveState.gpx,
    summary: h.liveState.summary,
    elevations: null,
    liveState: h.liveState,
    cloudSharePolicy: {
      isPrivate: false,
      eligible: false,
      reason: 'casual_title',
      onStatus: (info) => statuses.push(info),
    },
  });
  await flushAsync();

  assert.equal(h.calls.contribute.length, 0);
  assert.deepEqual(statuses, [{ status: 'filtered_name', reason: 'casual_title' }]);
});

test('Public quality track with cloud share ON contributes with forceOptIn and reports contributed / dedup / quality states', async () => {
  // 1. Fresh contribution succeeds
  const s1 = [];
  const h1 = createHarness({
    fileName: '梅里内转雨崩5天全线.kml',
    cloudOptIn: true,
    hasHost: false,
    sanitizeResult: '梅里内转雨崩5天全线',
    contributeResult: { sent: true, status: 200 },
  });
  h1.recog.schedule({
    gpx: h1.liveState.gpx,
    summary: h1.liveState.summary,
    elevations: null,
    liveState: h1.liveState,
    cloudSharePolicy: {
      isPrivate: false,
      eligible: true,
      alreadyContributed: false,
      onStatus: (info) => s1.push(info),
    },
  });
  await flushAsync();

  assert.equal(h1.calls.contribute.length, 1);
  assert.equal(h1.calls.contribute[0].name, '梅里内转雨崩5天全线');
  assert.deepEqual(h1.calls.contribute[0].opts, { forceOptIn: true });
  assert.deepEqual(s1, [{ status: 'contributed', routeName: '梅里内转雨崩5天全线' }]);

  // 2. Locally deduped via extension storage skips duplicate HTTP upload
  const s2 = [];
  const h2 = createHarness({
    fileName: '梅里内转雨崩5天全线.kml',
    cloudOptIn: true,
    hasHost: false,
    sanitizeResult: '梅里内转雨崩5天全线',
  });
  h2.recog.schedule({
    gpx: h2.liveState.gpx,
    summary: h2.liveState.summary,
    elevations: null,
    liveState: h2.liveState,
    cloudSharePolicy: {
      isPrivate: false,
      eligible: true,
      alreadyContributed: true,
      onStatus: (info) => s2.push(info),
    },
  });
  await flushAsync();

  assert.equal(h2.calls.contribute.length, 0);
  assert.deepEqual(s2, [{ status: 'already_sent', routeName: '梅里内转雨崩5天全线' }]);

  // 3. Quality rejection from recap-cloud reports filtered_quality
  const s3 = [];
  const h3 = createHarness({
    fileName: '短途测试山.kml',
    cloudOptIn: true,
    hasHost: false,
    sanitizeResult: '短途测试山',
    contributeResult: { sent: false, reason: 'too_short' },
  });
  h3.recog.schedule({
    gpx: h3.liveState.gpx,
    summary: h3.liveState.summary,
    elevations: null,
    liveState: h3.liveState,
    cloudSharePolicy: {
      isPrivate: false,
      eligible: true,
      onStatus: (info) => s3.push(info),
    },
  });
  await flushAsync();

  assert.equal(h3.calls.contribute.length, 1);
  assert.deepEqual(s3, [{ status: 'filtered_quality', reason: 'too_short' }]);

  // 4. HTTP 429 / 400 map to distinct network_error / skipped reasons instead of empty reason
  const s4 = [];
  const h4 = createHarness({
    fileName: '梅里内转雨崩5天全线.kml',
    cloudOptIn: true,
    hasHost: false,
    sanitizeResult: '梅里内转雨崩5天全线',
    contributeResult: { sent: false, status: 429 },
  });
  h4.recog.schedule({
    gpx: h4.liveState.gpx,
    summary: h4.liveState.summary,
    elevations: null,
    liveState: h4.liveState,
    cloudSharePolicy: {
      isPrivate: false,
      eligible: true,
      onStatus: (info) => s4.push(info),
    },
  });
  await flushAsync();
  assert.deepEqual(s4, [{ status: 'network_error', reason: 'http_429' }]);

  const s5 = [];
  const h5 = createHarness({
    fileName: '梅里内转雨崩5天全线.kml',
    cloudOptIn: true,
    hasHost: false,
    sanitizeResult: '梅里内转雨崩5天全线',
    contributeResult: { sent: false, status: 400 },
  });
  h5.recog.schedule({
    gpx: h5.liveState.gpx,
    summary: h5.liveState.summary,
    elevations: null,
    liveState: h5.liveState,
    cloudSharePolicy: {
      isPrivate: false,
      eligible: true,
      onStatus: (info) => s5.push(info),
    },
  });
  await flushAsync();
  assert.deepEqual(s5, [{ status: 'skipped', reason: 'http_400' }]);
});
