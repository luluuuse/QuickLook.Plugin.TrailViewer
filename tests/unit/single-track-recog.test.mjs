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
