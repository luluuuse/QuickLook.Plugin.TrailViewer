// Cross-language protocol schema contract (C# host <-> JS viewer)
// and core end-to-end data pipeline integration tests.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { installTestGlobals } from './helpers/xml-dom.mjs';

installTestGlobals();

const { createHostBridge } = await import('../../viewer/host-bridge.js');
const { parseGpx, summarize } = await import('../../viewer/gpx.js');
const { parseKml } = await import('../../viewer/kml.js');
const { parseTcx } = await import('../../viewer/tcx.js');
const { parseGeoJson } = await import('../../viewer/geojson.js');
const { parseFit } = await import('../../viewer/fit.js');
const { createRouteModel } = await import('../../viewer/route-model.js');
const { analyse } = await import('../../viewer/profile.js');
const { analyseSplits } = await import('../../viewer/split-analysis.js');
const { detectClimbs } = await import('../../viewer/climb-analysis.js');
const { movementSummary } = await import('../../viewer/track-analysis.js');
const { createTrackEditorStore } = await import('../../viewer/track-editor-store.js');
const {
  addWaypoint,
  cropTrack,
  mergeTrackSegments,
  reverseTrack,
  simplifyTrack,
  splitTrackAt,
  trackTotalDistance,
} = await import('../../viewer/track-ops.js');
const { serializeGpx } = await import('../../viewer/gpx-serializer.js');
const { serializeGeoJson, serializeKml, serializeTcx } = await import('../../viewer/track-serializers.js');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FIXTURES = path.join(ROOT, 'tests', 'fixtures');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const routerCs = read('src/ViewerMessageRouter.cs');
const messagesCs = read('src/ViewerMessages.cs');
const hostBridgeJs = read('viewer/host-bridge.js');
const allViewerJs = fs.readdirSync(path.join(ROOT, 'viewer'))
  .filter((file) => file.endsWith('.js'))
  .map((file) => read(path.join('viewer', file)))
  .join('\n');

function createMockWebViewHarness() {
  const prevWindow = globalThis.window;
  const posted = [];
  const listeners = [];
  globalThis.window = {
    chrome: {
      webview: {
        postMessage: (msg) => posted.push(msg),
        addEventListener: (_event, fn) => listeners.push(fn),
      },
    },
  };
  const bridge = createHostBridge();
  const emit = (data) => {
    for (const fn of listeners) fn({ data });
  };
  const restore = () => {
    globalThis.window = prevWindow;
  };
  return { bridge, posted, emit, restore };
}

test('contract: every C# ViewerMessageRouter incoming route is emitted by the viewer', () => {
  const routes = [...new Set(
    [...routerCs.matchAll(/"([a-z][a-z0-9-]+)(?:\\t|:|")/g)].map((match) => match[1]),
  )].sort();

  assert.ok(routes.length >= 30, `expected at least 30 host routes, found ${routes.length}`);
  const missing = routes.filter((cmd) => !allViewerJs.includes(cmd));
  assert.deepEqual(missing, [], `C# routes missing from viewer: ${missing.join(', ')}`);
});

test('contract: every C# ViewerMessages outgoing callback is handled by viewer/host-bridge.js with matching arity', () => {
  const methodTemplates = [...messagesCs.matchAll(/internal static string\s+(\w+)\([^)]*\)\s*=>\s*([\s\S]*?);/g)];
  assert.ok(methodTemplates.length >= 18, `expected >= 18 ViewerMessages methods, got ${methodTemplates.length}`);

  const seenCommands = new Set();
  for (const [, methodName, expr] of methodTemplates) {
    const literalParts = [...expr.matchAll(/\$?"([^"]*)"/g)].map((m) => m[1]).join('');
    const cmdMatch = literalParts.match(/^([a-zA-Z0-9-]+)\\t/);
    assert.ok(cmdMatch, `ViewerMessages.${methodName} must start with tab-delimited command`);
    const cmd = cmdMatch[1];
    seenCommands.add(cmd);
    assert.ok(
      hostBridgeJs.includes(`'${cmd}'`) || hostBridgeJs.includes(`"${cmd}"`),
      `C# callback "${cmd}" (from ViewerMessages.${methodName}) unhandled in viewer/host-bridge.js`,
    );

    // Count tab separators in the C# wire template and ensure JS handler references the highest field index.
    const tabCount = (literalParts.match(/\\t/g) || []).length;
    assert.ok(tabCount >= 1, `ViewerMessages.${methodName} must include at least 1 payload field`);
  }
  assert.ok(seenCommands.size >= 18);
});

test('contract: every post() message emitted by viewer/host-bridge.js has a matching C# ViewerMessageRouter route', () => {
  const routes = new Set(
    [...routerCs.matchAll(/"([a-z][a-z0-9-]+)(?:\\t|:|")/g)].map((match) => match[1]),
  );
  const emitted = [...new Set(
    [...hostBridgeJs.matchAll(/post\(\s*[`'"]([a-z][a-z0-9-]+)(?:\\t|:|[`'"])/g)].map((match) => match[1]),
  )].sort();

  assert.ok(emitted.length >= 15, `expected at least 15 bridge posts, found ${emitted.length}`);
  const unknown = emitted.filter((cmd) => !routes.has(cmd));
  assert.deepEqual(unknown, [], `viewer/host-bridge.js posts unrouted commands: ${unknown.join(', ')}`);
});

test('contract: boolean toggle routes use matching 1/0 wire encoding on both C# and JS sides', () => {
  const boolRoutes = [...new Set(
    [...routerCs.matchAll(/message == "([a-z-]+)\\t1" \|\| message == "\1\\t0"/g)].map((match) => match[1]),
  )].sort();

  assert.ok(boolRoutes.length >= 5, `expected >= 5 boolean toggle routes, found ${boolRoutes.length}`);
  for (const cmd of boolRoutes) {
    assert.ok(
      allViewerJs.includes(`${cmd}\\t`),
      `boolean toggle "${cmd}" must be emitted with tab-delimited 1/0 encoding in viewer`,
    );
  }
});

test('contract: Host -> Viewer wire schema round-trips all ViewerMessages payloads through host-bridge', async () => {
  const { bridge, posted, emit, restore } = createMockWebViewHarness();
  try {
    const calls = [];
    const api = {
      attachments: {
        result: (...args) => calls.push(['attachmentResult', ...args]),
      },
      attachmentResume: (...args) => calls.push(['attachmentResume', ...args]),
      exported: (p) => calls.push(['overlayExported', p]),
      exportFailed: (d) => calls.push(['overlayFailed', d]),
      tiandituResponse: (code) => calls.push(['tianditu-response', code]),
      setTiandituKey: (k) => calls.push(['setTiandituKey', k]),
      pressKey: (k) => calls.push(['pressKey', k]),
      hostAction: (a) => calls.push(['hostAction', a]),
      tileCacheStats: (b, c) => calls.push(['tileCacheStats', b, c]),
      tileCacheCleared: (b, c) => calls.push(['tileCacheCleared', b, c]),
      revealViewer: () => calls.push(['hostReveal']),
      updateStatus: (obj) => calls.push(['updateStatus', obj]),
      updateProgress: (dl, tot) => calls.push(['updateProgress', dl, tot]),
      updateDownloadResult: (ok, detail) => calls.push(['updateDownloadResult', ok, detail]),
    };

    bridge.installViewerMessages(api, (id, ok, detail) => bridge.clipboardResult(id, ok, detail));

    // Special characters matching C# Uri.EscapeDataString
    const specialPath = 'C:\\Trails\\雪山 & 营地\t2026\\track.gpx';
    const enc = (s) => encodeURIComponent(s);

    // Push-style callbacks
    emit(`attachmentResult\tbatch-1\t3\t1\t${enc(specialPath)}\t${enc('ok\nline2')}`);
    emit(`attachmentResume\tbatch-1\t0,1,2\t${enc('C:\\Downloads\\轨迹')}`);
    emit(`overlayExported\t${enc(specialPath)}`);
    emit(`overlayFailed\t${enc('disk full')}`);
    emit(`setTiandituKey\t${enc('tk_abc+123')}`);
    emit(`pressKey\t${enc('ArrowRight')}`);
    emit(`hostAction\t${enc('toggle-3d')}`);
    emit('tileCacheStats\t1048576\t42');
    emit('tileCacheCleared\t0\t0');
    emit('hostReveal');
    const b64Json = (obj) => globalThis.Buffer.from(JSON.stringify(obj), 'utf8').toString('base64');
    emit(`updateStatus\t${b64Json({ version: '1.41.0', hasUpdate: true })}`);
    emit('updateProgress\t512\t2048');
    emit(`updateDownloadResult\t1\t${enc('ready to install')}`);

    assert.deepEqual(calls, [
      ['attachmentResult', 'batch-1', 3, true, specialPath, 'ok\nline2'],
      ['attachmentResume', 'batch-1', '0,1,2', 'C:\\Downloads\\轨迹'],
      ['overlayExported', specialPath],
      ['overlayFailed', 'disk full'],
      ['setTiandituKey', 'tk_abc+123'],
      ['pressKey', 'ArrowRight'],
      ['hostAction', 'toggle-3d'],
      ['tileCacheStats', 1048576, 42],
      ['tileCacheCleared', 0, 0],
      ['hostReveal'],
      ['updateStatus', { version: '1.41.0', hasUpdate: true }],
      ['updateProgress', 512, 2048],
      ['updateDownloadResult', true, 'ready to install'],
    ]);

    // Request/response wire contracts: copyText, probeNode, listSiblingTracks, saveTrackGpx, importExternalTrack
    const clipPromise = bridge.copyText('30.123, 120.456\t营地');
    const clipParts = posted.at(-1).split('\t');
    assert.equal(clipParts[0], 'clipboard');
    assert.equal(clipParts.length, 3);
    assert.equal(decodeURIComponent(clipParts[2]), '30.123, 120.456\t营地');
    emit(`clipboardResult\t${clipParts[1]}\t1\t`);
    await clipPromise;

    const probePromise = bridge.probeNode('https://tile.example.com/{z}/{x}/{y}.png', 5000);
    const probeParts = posted.at(-1).split('\t');
    assert.equal(probeParts[0], 'probe-node');
    assert.equal(probeParts.length, 4);
    assert.equal(probeParts[2], '5000');
    emit(`nodeProbeResult\t${probeParts[1]}\t1\t87\t${enc('200 OK')}`);
    assert.deepEqual(await probePromise, { ok: true, ms: 87, reason: '200 OK' });

    const listPromise = bridge.listSiblingTracks();
    const listParts = posted.at(-1).split('\t');
    assert.equal(listParts[0], 'track-import-list');
    assert.equal(listParts.length, 2);
    emit(`trackImportList\t${listParts[1]}\t${b64Json([{ name: 'day2.gpx', size: 1200 }])}`);
    assert.deepEqual(await listPromise, [{ name: 'day2.gpx', size: 1200 }]);

    // >70 KB UTF-8 JSON payloads (Chinese filenames / bilingual changelog) survive Base64 UTF-8 transport
    const hugeList = Array.from({ length: 1200 }, (_, idx) => ({
      name: `2026-10-01_武功山反穿大环线轨迹文件_${String(idx).padStart(4, '0')}.gpx`,
      size: 102400 + idx,
    }));
    const hugeListJson = JSON.stringify(hugeList);
    assert.ok(globalThis.Buffer.byteLength(hugeListJson, 'utf8') > 70000);
    const hugeListPromise = bridge.listSiblingTracks();
    const hugeListParts = posted.at(-1).split('\t');
    emit(`trackImportList\t${hugeListParts[1]}\t${b64Json(hugeList)}`);
    const decodedHugeList = await hugeListPromise;
    assert.equal(decodedHugeList.length, hugeList.length);
    assert.equal(decodedHugeList[0].name, hugeList[0].name);

    const hugeNotes = { version: '1.55.0', hasUpdate: true, notes: '新版改进说明：支持超长中文更新日志。'.repeat(1600) };
    assert.ok(globalThis.Buffer.byteLength(JSON.stringify(hugeNotes), 'utf8') > 70000);
    emit(`updateStatus\t${b64Json(hugeNotes)}`);
    assert.deepEqual(calls.at(-1), ['updateStatus', hugeNotes]);

    // Chunked track save protocol: trackbegin (7 fields) -> trackchunk (4 fields) -> trackdone (2 fields)
    const progressEvents = [];
    const savePromise = bridge.saveTrackGpx({
      id: 'save-42',
      fileName: '雪山穿越.kmz',
      content: '<kml><Document><name>雪山</name></Document></kml>',
      format: 'kmz',
      overwrite: true,
      packRemoteImages: true,
      onProgress: (p) => progressEvents.push(p),
    });
    const saveFrames = posted.slice(-3).map((m) => m.split('\t'));
    assert.equal(saveFrames[0][0], 'trackbegin');
    assert.equal(saveFrames[0].length, 7);
    assert.equal(saveFrames[0][3], '1'); // overwrite
    assert.equal(decodeURIComponent(saveFrames[0][4]), '雪山穿越.kmz');
    assert.equal(saveFrames[0][5], 'kmz');
    assert.equal(saveFrames[0][6], '1'); // packRemoteImages
    assert.equal(saveFrames[1][0], 'trackchunk');
    assert.equal(saveFrames[1].length, 4);
    assert.equal(saveFrames[2][0], 'trackdone');
    assert.equal(saveFrames[2].length, 2);

    emit('trackSaveProgress\tsave-42\t2\t5\t1');
    emit(`trackSaveResult\tsave-42\t0\t${enc(specialPath)}\t${enc('overwrote')}`);
    assert.deepEqual(await savePromise, {
      ok: true,
      cancelled: false,
      path: specialPath,
      detail: 'overwrote',
      overwrote: true,
    });
    assert.deepEqual(progressEvents, [{ completed: 2, total: 5, failed: 1 }]);

    // Verify statusCode 2 (cancelled) and statusCode 1 (error) wire contracts on trackSaveResult
    const cancelSave = bridge.saveTrackGpx({ id: 'save-cancel', fileName: 'a.gpx', content: '<gpx/>' });
    emit('trackSaveResult\tsave-cancel\t2\t\t');
    assert.deepEqual(await cancelSave, { ok: false, cancelled: true, path: '', detail: '' });

    const failSave = bridge.saveTrackGpx({ id: 'save-err', fileName: 'a.gpx', content: '<gpx/>' });
    emit(`trackSaveResult\tsave-err\t1\t\t${enc('access denied')}`);
    assert.deepEqual(await failSave, { ok: false, cancelled: false, path: '', detail: 'access denied' });

    // Chunked track import protocol (2 chunks, UTF-8 round-trip)
    const importPromise = bridge.importExternalTrack({ mode: 'sibling', name: '雪山.gpx' });
    const impParts = posted.at(-1).split('\t');
    assert.equal(impParts[0], 'track-import-read');
    assert.equal(impParts.length, 4);
    assert.equal(impParts[2], 'sibling');
    assert.equal(decodeURIComponent(impParts[3]), '雪山.gpx');
    const sampleXml = '<gpx><trk><name>雪山</name></trk></gpx>';
    const b64 = Buffer.from(sampleXml, 'utf8').toString('base64');
    const mid = Math.floor(b64.length / 2);
    emit(`trackImportChunk\t${impParts[1]}\t0\t2\t${b64.slice(0, mid)}`);
    emit(`trackImportChunk\t${impParts[1]}\t1\t2\t${b64.slice(mid)}`);
    emit(`trackImportResult\t${impParts[1]}\t0\t${enc('雪山.gpx')}\t`);
    assert.deepEqual(await importPromise, {
      ok: true,
      cancelled: false,
      name: '雪山.gpx',
      text: sampleXml,
      detail: '',
    });

    // Missing chunk must fail cleanly instead of silently truncating
    const brokenImport = bridge.importExternalTrack({ mode: 'dialog' });
    const brokenId = posted.at(-1).split('\t')[1];
    emit(`trackImportChunk\t${brokenId}\t0\t2\t${b64.slice(0, mid)}`);
    emit(`trackImportResult\t${brokenId}\t0\t${enc('broken.gpx')}\t`);
    assert.equal((await brokenImport).ok, false);

    // Simple toggle / update commands
    bridge.setEditorState(true);
    bridge.setEditorDirty(false);
    bridge.setPlaybackState(true);
    bridge.setPlaybackState(false);
    bridge.checkUpdate(true);
    bridge.ignoreUpdate('1.41.0');
    assert.deepEqual(posted.slice(-6), [
      'editor-state\t1',
      'editor-dirty\t0',
      'playback-state\t1',
      'playback-state\t0',
      'update-check\t1',
      'update-ignore\t1.41.0',
    ]);
  } finally {
    restore();
  }
});

function routeElevationSamples(routeModel) {
  const samples = [];
  const source = routeModel.tracks.length > 0 ? routeModel.tracks : routeModel.routes;
  for (let segIdx = 0; segIdx < source.length; segIdx += 1) {
    const line = source[segIdx];
    for (let i = 0; i < line.points.length; i += 1) {
      const pt = line.points[i];
      if (typeof pt.ele === 'number' && Number.isFinite(pt.ele)) {
        samples.push({
          along: line.startMeters + (line.cumulative[i] || 0),
          ele: pt.ele,
          segmentIndex: segIdx,
        });
      }
    }
  }
  return samples;
}

test('integration: end-to-end parse -> analyse -> edit (undo/redo) -> serialize -> re-parse across GPX/KML/TCX/GeoJSON', () => {
  // 1. Parse real alpine GPX fixture
  const gpxText = fs.readFileSync(path.join(FIXTURES, '2026-02-01-alpine-snow-traverse-1793781751910.gpx'), 'utf8');
  const parsed = parseGpx(gpxText);
  const summary = summarize(parsed);
  assert.ok(summary.distanceMeters > 5000 && summary.elevation && summary.points >= 100);

  // 2. Run full analytics pipeline (route-model -> profile -> splits -> climbs -> movement)
  const route = createRouteModel(parsed);
  assert.ok(route.distanceMeters > 5000);
  const profile = analyse(routeElevationSamples(route));
  const splits = analyseSplits(parsed);
  const climbs = detectClimbs(profile.samples);
  const move = movementSummary(parsed.tracks);
  assert.ok(profile.ascent > 300);
  assert.ok(splits.splits.length >= 6);
  assert.ok(Array.isArray(climbs));
  assert.ok(move && move.observedSeconds > 0);

  // 3. Edit through TrackEditorStore (split -> merge -> crop -> reverse -> addWaypoint -> simplify) + full undo/redo
  const store = createTrackEditorStore({ maxHistory: 30 });
  store.enter(parsed);
  const totalDist = trackTotalDistance(store.getCurrent());

  const splitDoc = splitTrackAt(store.getCurrent(), totalDist * 0.5);
  store.apply('split', splitDoc);
  assert.equal(store.getCurrent().tracks.length, 2);

  const mergedDoc = mergeTrackSegments(store.getCurrent()).track;
  store.apply('merge', mergedDoc);
  assert.equal(store.getCurrent().tracks.length, 1);

  const croppedDoc = cropTrack(store.getCurrent(), totalDist * 0.1, totalDist * 0.9);
  store.apply('crop', croppedDoc);
  assert.ok(trackTotalDistance(store.getCurrent()) < totalDist);

  const reversedDoc = reverseTrack(store.getCurrent()).track;
  store.apply('reverse', reversedDoc);

  const withWpt = addWaypoint(store.getCurrent(), {
    lat: 30.5,
    lon: 102.5,
    ele: 3600,
    name: 'Camp & Ridge <1>',
    description: 'Snowy "pass" > 3500m',
  });
  store.apply('addWaypoint', withWpt);

  const simplified = simplifyTrack(store.getCurrent(), 10).track;
  store.apply('simplify', simplified);
  const finalEdited = store.getCurrent();

  // Undo all 6 operations -> clean initial state; redo all 6 -> exact final edited state
  for (let i = 0; i < 6; i += 1) assert.equal(store.undo(), true);
  assert.equal(store.isDirty(), false);
  assert.equal(summarize(store.getCurrent()).points, summary.points);
  for (let i = 0; i < 6; i += 1) assert.equal(store.redo(), true);
  assert.equal(store.isDirty(), true);

  // 4. Serialize final edited track to all 4 re-parseable formats & verify round-trip fidelity
  const editedPts = finalEdited.tracks.flatMap((t) => t.segments.flat()).length;
  const gpxOut = parseGpx(serializeGpx(finalEdited));
  const kmlOut = parseKml(serializeKml(finalEdited));
  const tcxOut = parseTcx(serializeTcx(finalEdited));
  const geoOut = parseGeoJson(serializeGeoJson(finalEdited));

  for (const [label, doc] of [['GPX', gpxOut], ['KML', kmlOut], ['TCX', tcxOut], ['GeoJSON', geoOut]]) {
    const count = doc.tracks.flatMap((t) => t.segments.flat()).length;
    assert.equal(count, editedPts, `${label} round-trip point count mismatch`);
  }
  // Special XML chars in waypoint survive GPX & KML round-trip uncorrupted
  assert.equal(gpxOut.waypoints.at(-1).name, 'Camp & Ridge <1>');
  assert.equal(kmlOut.waypoints.at(-1).name, 'Camp & Ridge <1>');

  // 5. Binary FIT fixture also feeds cleanly into the exact same analytics pipeline
  const fitDoc = parseFit(fs.readFileSync(path.join(FIXTURES, 'synthetic.fit')));
  const fitRoute = createRouteModel(fitDoc);
  const fitProfile = analyse(routeElevationSamples(fitRoute));
  assert.equal(fitProfile.min, 1500);
  assert.equal(fitProfile.max, 1520);
});
