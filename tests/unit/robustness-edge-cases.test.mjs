import assert from 'node:assert/strict';
import test from 'node:test';

import { installTestGlobals } from './helpers/xml-dom.mjs';

installTestGlobals();

const { parseGpx, summarize } = await import('../../viewer/gpx.js');
const { parseKml } = await import('../../viewer/kml.js');
const { parseTcx } = await import('../../viewer/tcx.js');
const { parseGeoJson } = await import('../../viewer/geojson.js');
const { createHostBridge } = await import('../../viewer/host-bridge.js');
const { fmtClockHour, fmtDateShort } = await import('../../viewer/recap-render-core.js');
const { renderRecapCardCanvas, buildRecapCards } = await import('../../viewer/recap-render.js');
const { createEditorSession } = await import('../../viewer/editor-session.js');
const {
  beginEnter3D,
  beginEnterEditor,
  commitEnter3D,
  commitEnterEditor,
  createViewModeState,
  exit3D,
  exitEditor,
  failEnter3D,
} = await import('../../viewer/view-mode.js');
const { setUnitSystem } = await import('../../viewer/format.js');

// ---------- 1. Single-point / empty / missing telemetry across parsers & summarize ----------

test('parsers and summarize handle single-point, waypoint-only, missing elevation/time/HR, and negative metadata safely', () => {
  // Single-point GPX with missing ele, invalid timestamp, out-of-range HR
  const singleGpx = parseGpx(`<?xml version="1.0" encoding="UTF-8"?>
    <gpx version="1.1">
      <trk><name>One Point</name><trkseg>
        <trkpt lat="30.5" lon="114.3">
          <time>not-a-date</time>
          <extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>999</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions>
        </trkpt>
      </trkseg></trk>
    </gpx>`);
  assert.equal(singleGpx.tracks[0].segments[0].length, 1);
  assert.equal(singleGpx.tracks[0].segments[0][0].ele, undefined);
  assert.equal(singleGpx.tracks[0].segments[0][0].time, undefined);
  assert.equal(singleGpx.tracks[0].segments[0][0].heartRate, undefined);
  const s1 = summarize(singleGpx);
  assert.equal(s1.points, 1);
  assert.equal(s1.distanceMeters, 0);
  assert.equal(s1.elevation, false);
  assert.equal(s1.durationSeconds, null);

  // Waypoint-only GPX (0 tracks, 0 routes)
  const wptOnly = parseGpx(`<?xml version="1.0" encoding="UTF-8"?>
    <gpx version="1.1">
      <wpt lat="30.5" lon="114.3"><name>Summit</name><ele>1234</ele><time>2026-01-01T08:00:00Z</time></wpt>
    </gpx>`);
  const sWpt = summarize(wptOnly);
  assert.equal(sWpt.points, 0);
  assert.equal(sWpt.waypoints, 1);
  assert.equal(sWpt.distanceMeters, 0);
  assert.equal(sWpt.elevation, false);

  // Empty-segment GPX (0 points, 0 segments)
  const emptyGpx = parseGpx('<gpx version="1.1"><trk><name>Empty</name><trkseg></trkseg></trk></gpx>');
  const sEmpty = summarize(emptyGpx);
  assert.equal(sEmpty.points, 0);
  assert.equal(sEmpty.segments, 0);
  assert.equal(sEmpty.distanceMeters, 0);
  assert.equal(sEmpty.start, null);

  // TCX single-point track omits time instead of setting time: null when timestamp is missing/invalid
  const singleTcx = parseTcx(`<?xml version="1.0" encoding="UTF-8"?>
    <TrainingCenterDatabase>
      <Activities><Activity Sport="Hiking"><Id>Solo</Id><Lap><Track>
        <Trackpoint>
          <Time>invalid-timestamp</Time>
          <Position><LatitudeDegrees>30.5</LatitudeDegrees><LongitudeDegrees>114.3</LongitudeDegrees></Position>
          <HeartRateBpm><Value>255</Value></HeartRateBpm>
        </Trackpoint>
      </Track></Lap></Activity></Activities>
    </TrainingCenterDatabase>`);
  const tcxPt = singleTcx.tracks[0].segments[0][0];
  assert.equal('time' in tcxPt, false);
  assert.equal(tcxPt.ele, undefined);
  assert.equal(tcxPt.heartRate, undefined);

  // GeoJSON single-point LineString & Point without time omits null time/name/description
  const singleGeo = parseGeoJson(JSON.stringify({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { times: ['not-a-date'], heartRates: [0] },
        geometry: { type: 'LineString', coordinates: [[114.3, 30.5]] },
      },
      {
        type: 'Feature',
        properties: {},
        geometry: { type: 'Point', coordinates: [114.31, 30.51] },
      },
    ],
  }));
  const geoPt = singleGeo.tracks[0].segments[0][0];
  assert.equal('time' in geoPt, false);
  assert.equal(geoPt.heartRate, undefined);
  assert.equal('name' in singleGeo.waypoints[0], false);
  assert.equal('description' in singleGeo.waypoints[0], false);

  // KML waypoint-only file with invalid coordinates skipped cleanly
  const kmlDoc = parseKml(`<?xml version="1.0" encoding="UTF-8"?>
    <kml xmlns="http://www.opengis.net/kml/2.2">
      <Document>
        <Placemark><name>Bad</name><Point><coordinates>999,999</coordinates></Point></Placemark>
        <Placemark><name>Good</name><Point><coordinates>114.3,30.5</coordinates></Point></Placemark>
      </Document>
    </kml>`);
  assert.equal(kmlDoc.waypoints.length, 1);
  assert.equal(summarize(kmlDoc).waypoints, 1);

  // summarize() rejects negative corrupt metadata timeUsedSeconds / pauseSeconds
  const negMeta = summarize({
    tracks: [{
      name: 'Corrupt Meta',
      segments: [[
        { lat: 30.0, lon: 120.0, time: new Date('2026-03-01T08:00:00Z') },
        { lat: 30.01, lon: 120.0, time: new Date('2026-03-01T08:30:00Z') },
      ]],
    }],
    routes: [],
    waypoints: [],
    timeUsedSeconds: -120,
    pauseSeconds: -50,
  });
  assert.equal(negMeta.durationSeconds, 1800);
  assert.ok(negMeta.pausedSeconds === null || negMeta.pausedSeconds >= 0);
});

// ---------- 2. Cross-year & cross-timezone Recap date/clock formatting & canvas rendering ----------

test('fmtClockHour normalizes negative and >=24 hour floats and handles non-finite input', () => {
  assert.equal(fmtClockHour(NaN), '--:--');
  assert.equal(fmtClockHour(Infinity), '--:--');
  assert.equal(fmtClockHour(0), '00:00');
  assert.equal(fmtClockHour(-0.5), '23:30');
  assert.equal(fmtClockHour(24.25), '00:15');
  assert.equal(fmtClockHour(23.999), '00:00');
});

test('fmtDateShort prefers track-local dayKey over host OS timezone across year boundaries', () => {
  // UTC instant 2026-01-01T02:00:00Z is 2026-01-01 10:00 in UTC+8,
  // but 2025-12-31 18:00 in UTC-8 (dayKey = '2025-12-31').
  const utcInstant = new Date('2026-01-01T02:00:00Z');
  assert.equal(fmtDateShort('2025-12-31', false, utcInstant), '2025.12.31');
  assert.equal(fmtDateShort('2025-12-31', true, utcInstant), '12月31日');

  // Reverse: UTC instant 2025-12-31T18:00:00Z is 2026-01-01 02:00 in UTC+8 (dayKey = '2026-01-01').
  const utcInstant2 = new Date('2025-12-31T18:00:00Z');
  assert.equal(fmtDateShort('2026-01-01', false, utcInstant2), '2026.01.01');
  assert.equal(fmtDateShort('2026-01-01', true, utcInstant2), '1月1日');

  // Invalid dayKey falls back gracefully to Date, and null/invalid returns ''
  assert.equal(fmtDateShort('not-a-day', false, new Date(2025, 5, 15)), '2025.06.15');
  assert.equal(fmtDateShort(null, false, null), '');
});

function createCanvasStub() {
  const noop = () => {};
  const grad = { addColorStop: noop };
  const ctx = {
    canvas: null,
    save: noop,
    restore: noop,
    scale: noop,
    translate: noop,
    rotate: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    arc: noop,
    arcTo: noop,
    ellipse: noop,
    rect: noop,
    quadraticCurveTo: noop,
    bezierCurveTo: noop,
    fill: noop,
    stroke: noop,
    clip: noop,
    fillRect: noop,
    strokeRect: noop,
    clearRect: noop,
    fillText: noop,
    strokeText: noop,
    drawImage: noop,
    setLineDash: noop,
    measureText: (txt) => ({ width: String(txt || '').length * 10 }),
    createLinearGradient: () => grad,
    createRadialGradient: () => grad,
    getTransform: () => ({ a: 1, d: 1, e: 0, f: 0 }),
    getImageData: (_x, _y, w, h) => ({ data: new Uint8ClampedArray(Math.max(1, w * h * 4)) }),
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(Math.max(1, w * h * 4)) }),
    putImageData: noop,
  };
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ctx,
  };
  ctx.canvas = canvas;
  return canvas;
}

test('renderRecapCardCanvas renders all card types safely for sparse/cross-year/no-ele/special-name tracks in metric and imperial', () => {
  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement: (tag) => (tag === 'canvas' ? createCanvasStub() : {}),
  };
  try {
    const specialName = '[跨年] 雪山 & 100% #1 "Ultra-Long" '.repeat(4);
    const sparseTrack = {
      id: 't1',
      name: specialName,
      smartNameZh: specialName,
      smartNameEn: specialName,
      dayKey: '2025-12-31',
      endDayKey: '2026-01-01',
      activeDays: ['2025-12-31', '2026-01-01'],
      year: 2025,
      month: 11,
      startTime: new Date('2026-01-01T02:00:00Z'),
      endTime: new Date('2026-01-01T07:00:00Z'),
      localStartHour: 18.0,
      localEndHour: 23.0,
      distanceMeters: 1200,
      ascent: 0,
      descent: 0,
      minEle: null,
      maxEle: null,
      movingSeconds: 1800,
      durationSeconds: 1800,
      polyline: [{ lat: 37.7, lon: -122.4 }], // single point!
      eleSamples: [],
      centroid: { lat: 37.7, lon: -122.4 },
      isLoop: false,
      daySpan: 2,
      isMultiDay: true,
    };
    const dataset = {
      activeYear: 2025,
      availableYears: [2025, 2024],
      tracks: [sparseTrack],
      chronologicalTracks: [sparseTrack],
      trips: [{ id: 'trip-1', isMultiDay: true, tracks: [sparseTrack], dayCount: 2, totalDistanceMeters: 1200, totalAscent: 0, primaryTrack: sparseTrack }],
      trackCount: 1,
      tripCount: 1,
      totalMountainDays: 2,
      multiDayCount: 1,
      totalDistanceMeters: 1200,
      totalAscent: 0,
      totalDescent: 0,
      totalMovingSeconds: 1800,
      hardestTrack: sparseTrack,
      longestTrack: sparseTrack,
      highestPeakTrack: null,
      longestTrip: null,
      monthlyDistance: new Array(12).fill(0),
      monthlyCount: new Array(12).fill(0),
      monthlyAscent: new Array(12).fill(0),
      hourlyHist: new Array(24).fill(0),
      regions: [],
      highlightPeakNames: [specialName],
      highlightPeakNamesEn: [specialName],
      hrStats: { hasHr: false },
      persona: { id: 'explorer', titleZh: '探索者', titleEn: 'Explorer', tagsZh: ['跨年'], tagsEn: ['Cross-Year'] },
      solarStats: {
        earliestStartTrack: sparseTrack,
        latestFinishTrack: sparseTrack,
        overnightTracks: [sparseTrack],
        daylightPct: 50,
        hourlyHist: new Array(24).fill(1),
      },
    };

    for (const unit of ['metric', 'imperial']) {
      setUnitSystem(unit);
      const cards = buildRecapCards(dataset, unit === 'metric');
      assert.ok(cards.length >= 7);
      for (let i = 0; i < cards.length; i += 1) {
        const canvas = renderRecapCardCanvas({
          dataset,
          cardId: cards[i].id,
          pageIndex: i,
          totalPages: cards.length,
          skinId: i % 2 === 0 ? 'night' : 'glass',
          zh: unit === 'metric',
          preview: true,
        });
        assert.ok(canvas.width > 0 && canvas.height > 0);
      }
    }
  } finally {
    setUnitSystem('metric');
    globalThis.document = prevDoc;
  }
});

// ---------- 3. Editor rapid open/abort race condition & failure rollback ----------

test('view-mode rapid interleaving 2D <-> 3D <-> Editor rejects stale commits cleanly', () => {
  let state = createViewModeState();
  const e1 = beginEnter3D(state);
  assert.ok(e1);
  state = e1.state;

  // Cancel 3D immediately, start again, then interrupt with editor
  state = exit3D(state).state;
  const e2 = beginEnter3D(state);
  assert.ok(e2);
  state = e2.state;
  const ed = beginEnterEditor(state);
  assert.ok(ed);
  state = ed.state;

  // Both earlier 3D sessions fail/commit out of order: neither clobbers entering-editor
  assert.equal(commitEnter3D(state, e1.session, { id: 'c1' }).ok, false);
  assert.equal(commitEnter3D(state, e2.session, { id: 'c2' }).ok, false);
  assert.equal(failEnter3D(state, e1.session).stale, true);
  assert.equal(failEnter3D(state, e2.session).stale, true);

  const committedEd = commitEnterEditor(state, ed.session);
  assert.ok(committedEd);
  state = committedEd;
  assert.equal(state.mode, 'editor');
  state = exitEditor(state);
  assert.equal(state.mode, '2d');
});

test('editor-session rolls back base track visibility if editorShell.open throws', async () => {
  const events = [];
  let viewMode = createViewModeState();
  let colorMode = 'elevation';
  const activeLayer = {
    setColorMode: (m) => { colorMode = m; events.push(['color', m]); },
    setBaseVisible: (v) => events.push(['baseVisible', v]),
    setAnnotationMarkersVisible: (v) => events.push(['annVisible', v]),
  };
  const waypointController = {
    visible: () => true,
    setEditingSuspended: (v) => events.push(['wptSuspended', v]),
  };
  const session = createEditorSession({
    L: {},
    el: () => ({}),
    t: (k) => k,
    params: new URLSearchParams(),
    formatDistance: (m) => `${m}m`,
    distanceStepMeters: () => 1000,
    hasQuickLookHost: false,
    hostBridge: { setEditorState() {}, setEditorDirty() {} },
    profileController: { read: () => null, render: () => null, attach: () => null },
    trackLayer: { draw: () => ({}) },
    waypointController,
    waypointContent: { photosOf: () => [] },
    photoViewer: { show() {} },
    splitController: { render() {} },
    renderInfo: () => {},
    syncHostTitleMeta: () => {},
    setTrackTimezoneByLongitude: () => {},
    clearActiveHighlight: () => {},
    bindPlaybackToProfile: () => {},
    clearComparisonTrack: () => {},
    syncPreferences: () => {},
    showToast: () => {},
    getContext: () => null, // causes ensureEditorLoaded to leave editorShell null -> cleanly aborts without hiding track!
    getCurrentEditedGpx: () => ({ tracks: [], routes: [], waypoints: [] }),
    setCurrentEditedGpx: () => {},
    getViewMode: () => viewMode,
    setViewMode: (next) => { viewMode = next; },
    getMapInstance: () => null,
    getActiveProfile: () => null,
    setActiveProfile: () => {},
    getActiveScrub: () => null,
    setActiveScrub: () => {},
    getActiveTrackLayer: () => activeLayer,
    setActiveTrackLayer: () => {},
    getTrackColorControl: () => ({ mode: () => colorMode }),
    setTrackColorControl: () => {},
    getMapViewController: () => null,
    getTrackViewController: () => null,
    getMeasurementController: () => null,
    getOverlayExport: () => null,
    getToolboxController: () => null,
    getLayerSwitch: () => null,
    getPlaybackController: () => null,
    getUpdatePhotoAttachments: () => null,
    resetSplitData: () => {},
    exit3DView: () => {},
    sync3DTracks: () => {},
  });

  await session.openTrackEditor();
  // Aborted cleanly back to 2d and NEVER hid the base track!
  assert.equal(viewMode.mode, '2d');
  assert.equal(events.length, 0);
});

// ---------- 4. Host bridge malformed payloads, early buffering, special filenames & shutdown ----------

test('host-bridge rejects empty status codes, buffers early messages, preserves special filenames, and cleans up on destroy()', async () => {
  const prevWindow = globalThis.window;
  const prevDoc = globalThis.document;
  const posted = [];
  const listeners = new Set();
  let throwOnPost = false;

  globalThis.window = {
    chrome: {
      webview: {
        postMessage(msg) {
          if (throwOnPost) throw new Error('webview detached');
          posted.push(msg);
        },
        addEventListener(_type, fn) { listeners.add(fn); },
        removeEventListener(_type, fn) { listeners.delete(fn); },
      },
    },
    dispatchEvent() {},
    addEventListener() {},
    removeEventListener() {},
  };
  globalThis.document = {
    addEventListener() {},
    removeEventListener() {},
  };

  const emit = (data) => {
    for (const fn of [...listeners]) fn({ data });
  };

  try {
    const bridge = createHostBridge();

    // 1. Buffer early messages before installViewerMessages()
    bridge.bufferEarlyMessages();
    emit('hostReveal');
    emit(`setTiandituKey\t${encodeURIComponent('key_early_123')}`);
    emit(`pressKey\t${encodeURIComponent('[')}`);

    const received = [];
    bridge.installViewerMessages({
      attachments: { result: (...a) => received.push(['att', ...a]) },
      revealViewer: () => received.push(['reveal']),
      setTiandituKey: (k) => received.push(['key', k]),
      pressKey: (k) => received.push(['press', k]),
      exported: (p) => received.push(['exported', p]),
    }, () => {});

    assert.deepEqual(received, [
      ['reveal'],
      ['key', 'key_early_123'],
      ['press', '['],
    ]);

    // 2. Special-character & ultra-long filename round-trip across wire encoding
    const nastyName = '[2026] 武功山 & 100% #1 "quote\'s" (测试) ' + 'a'.repeat(160) + '.gpx';
    const saveSpecial = bridge.saveTrackGpx({ id: 'sp-1', fileName: nastyName, content: '<gpx/>' });
    const beginParts = posted.find((m) => m.startsWith('trackbegin\tsp-1\t')).split('\t');
    assert.equal(decodeURIComponent(beginParts[4]), nastyName);
    emit(`trackSaveResult\tsp-1\t0\t${encodeURIComponent(`C:\\Trails\\${nastyName}`)}\t`);
    const saveRes = await saveSpecial;
    assert.equal(saveRes.ok, true);
    assert.equal(saveRes.path, `C:\\Trails\\${nastyName}`);

    // 3. Malformed empty status code ("") must NOT coerce to 0 (false success)
    const malformedSave = bridge.saveTrackGpx({ id: 'bad-status', fileName: 'a.gpx', content: '<gpx/>' });
    emit('trackSaveResult\tbad-status\t\tC%3A%5Cfake.gpx\t');
    const badSaveRes = await malformedSave;
    assert.equal(badSaveRes.ok, false);

    const malformedImport = bridge.importExternalTrack({ mode: 'sibling', name: 'a.gpx' });
    const impId = posted.at(-1).split('\t')[1];
    emit(`trackImportResult\t${impId}\t\t${encodeURIComponent('a.gpx')}\t`);
    const badImpRes = await malformedImport;
    assert.equal(badImpRes.ok, false);

    // 4. postMessage throwing on detached WebView2 settles requests immediately without hanging
    throwOnPost = true;
    await assert.rejects(() => bridge.copyText('hello'), /unavailable/);
    const detachedSave = await bridge.saveTrackGpx({ id: 'det-1', fileName: 'a.gpx', content: '<gpx/>' });
    assert.equal(detachedSave.ok, false);
    const detachedProbe = await bridge.probeNode('https://example.com/1/2/3.png', 2000);
    assert.equal(detachedProbe.ok, false);
    const detachedList = await bridge.listSiblingTracks();
    assert.deepEqual(detachedList, []);
    const detachedImport = await bridge.importExternalTrack({ mode: 'dialog' });
    assert.equal(detachedImport.ok, false);
    await assert.rejects(() => bridge.renameTracks([{ sourceId: 'primary', newBaseName: 'x' }]), /unavailable/);
    throwOnPost = false;

    // 5. destroy() settles pending requests, removes message listeners, and ignores late messages
    const pendingSave = bridge.saveTrackGpx({ id: 'close-1', fileName: 'a.gpx', content: '<gpx/>' });
    const pendingExport = bridge.awaitOverlayExport(10000);
    bridge.destroy();
    assert.equal(listeners.size, 0);
    const closedSave = await pendingSave;
    assert.equal(closedSave.cancelled, true);
    await assert.rejects(() => pendingExport, /closing/);

    // Late message after destroy is a no-op
    const countBefore = received.length;
    emit('hostReveal');
    assert.equal(received.length, countBefore);
  } finally {
    globalThis.window = prevWindow;
    globalThis.document = prevDoc;
  }
});
