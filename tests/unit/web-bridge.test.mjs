import assert from 'node:assert/strict';
import test from 'node:test';

import {
  BRIDGE_CHANNEL,
  BRIDGE_VERSION,
  getWebBridgeMode,
  isAllowedBridgeEvent,
  isNativeAppShell,
  normalizeBridgeCloudShare,
  notifyParentDraftClear,
  notifyParentDraftSave,
  notifyParentImageSheet,
  notifyParentNativeFileAction,
  notifyParentOpenExternal,
  notifyParentOpenLocalFiles,
  notifyParentRequestSafeArea,
  notifyParentThemeSync,
  registerParentSafeAreaHandler,
  sanitizeBridgeFileName,
  waitForWebBridgeTrack,
} from '../../viewer/web-bridge.js';

function createMockWindow(origin, parent = null) {
  const listeners = new Set();
  const posted = [];
  const win = {
    location: { origin },
    parent: null,
    posted,
    addEventListener(type, fn) {
      if (type === 'message') listeners.add(fn);
    },
    removeEventListener(type, fn) {
      if (type === 'message') listeners.delete(fn);
    },
    postMessage(data, targetOrigin) {
      posted.push({ data, targetOrigin });
    },
    emitMessage(event) {
      for (const fn of [...listeners]) fn(event);
    },
    listenerCount() {
      return listeners.size;
    },
  };
  win.parent = parent || win;
  return win;
}

test('getWebBridgeMode only recognizes ext, embed, and local modes', () => {
  assert.equal(getWebBridgeMode(new URLSearchParams('mode=ext')), 'ext');
  assert.equal(getWebBridgeMode(new URLSearchParams('mode=EMBED')), 'embed');
  assert.equal(getWebBridgeMode(new URLSearchParams('mode=local')), 'local');
  assert.equal(getWebBridgeMode(new URLSearchParams('mode=other')), null);
  assert.equal(getWebBridgeMode(new URLSearchParams('')), null);
});

test('sanitizeBridgeFileName cleans unsafe characters and ensures a track extension', () => {
  assert.equal(sanitizeBridgeFileName('九真山小环线', 'kml'), '九真山小环线.kml');
  assert.equal(sanitizeBridgeFileName('..\\..\\evil/a:b*c?.gpx', 'kml'), 'a b c.gpx');
  assert.equal(sanitizeBridgeFileName('foo:bar/baz<>name', 'gpx'), 'baz name.gpx');
  assert.equal(sanitizeBridgeFileName('', 'geojson'), 'track.geojson');
  assert.equal(sanitizeBridgeFileName('demo.KML', 'gpx'), 'demo.KML');
});

test('isAllowedBridgeEvent enforces strict origin and source matrix', () => {
  const selfWin = {};
  const parentWin = {};
  const otherWin = {};
  const baseData = { channel: BRIDGE_CHANNEL, version: BRIDGE_VERSION, type: 'trailviewer:load' };

  assert.equal(
    isAllowedBridgeEvent({ origin: 'https://wtod.tech', source: selfWin, data: baseData }, 'ext', 'https://wtod.tech', selfWin, selfWin),
    true,
  );
  assert.equal(
    isAllowedBridgeEvent({ origin: 'https://evil.example', source: selfWin, data: baseData }, 'ext', 'https://wtod.tech', selfWin, selfWin),
    false,
  );
  assert.equal(
    isAllowedBridgeEvent({ origin: 'https://wtod.tech', source: otherWin, data: baseData }, 'ext', 'https://wtod.tech', selfWin, selfWin),
    false,
  );

  assert.equal(
    isAllowedBridgeEvent({ origin: 'https://www.2bulu.com', source: parentWin, data: baseData }, 'embed', 'https://wtod.tech', selfWin, parentWin),
    true,
  );
  assert.equal(
    isAllowedBridgeEvent({ origin: 'https://2bulu.com', source: parentWin, data: baseData }, 'embed', 'https://wtod.tech', selfWin, parentWin),
    true,
  );
  assert.equal(
    isAllowedBridgeEvent({ origin: 'https://evil.example', source: parentWin, data: baseData }, 'embed', 'https://wtod.tech', selfWin, parentWin),
    false,
  );
  assert.equal(
    isAllowedBridgeEvent({ origin: 'https://www.2bulu.com', source: selfWin, data: baseData }, 'embed', 'https://wtod.tech', selfWin, parentWin),
    false,
  );
  assert.equal(
    isAllowedBridgeEvent({ origin: 'https://www.2bulu.com', source: parentWin, data: { ...baseData, version: 2 } }, 'embed', 'https://wtod.tech', selfWin, parentWin),
    false,
  );
});

test('waitForWebBridgeTrack handles ext ping/load/ack lifecycle and ignores untrusted messages', async () => {
  const win = createMockWindow('https://wtod.tech');
  const pending = waitForWebBridgeTrack({ mode: 'ext', timeoutMs: 2000, win });

  assert.equal(win.posted.length, 1);
  assert.deepEqual(win.posted[0], {
    data: {
      channel: BRIDGE_CHANNEL,
      version: BRIDGE_VERSION,
      type: 'trailviewer:ready',
      mode: 'ext',
    },
    targetOrigin: 'https://wtod.tech',
  });

  // Untrusted origin is silently ignored.
  win.emitMessage({
    origin: 'https://evil.example',
    source: win,
    data: {
      channel: BRIDGE_CHANNEL,
      version: BRIDGE_VERSION,
      type: 'trailviewer:load',
      fileName: 'evil.kml',
      format: 'kml',
      content: '<kml/>',
    },
  });
  assert.equal(win.listenerCount(), 1);

  // Same-origin ping triggers another ready announcement.
  win.emitMessage({
    origin: 'https://wtod.tech',
    source: win,
    data: {
      channel: BRIDGE_CHANNEL,
      version: BRIDGE_VERSION,
      type: 'trailviewer:ping',
    },
  });
  assert.equal(win.posted.length, 2);

  // Empty payload replies with error and stays waiting.
  win.emitMessage({
    origin: 'https://wtod.tech',
    source: win,
    data: {
      channel: BRIDGE_CHANNEL,
      version: BRIDGE_VERSION,
      type: 'trailviewer:load',
      requestId: 'req-empty',
      fileName: 'empty.kml',
      content: '   ',
    },
  });
  assert.equal(win.posted[2].data.type, 'trailviewer:error');
  assert.equal(win.posted[2].data.requestId, 'req-empty');
  assert.equal(win.listenerCount(), 1);

  // Valid payload resolves and cleans up listener.
  win.emitMessage({
    origin: 'https://wtod.tech',
    source: win,
    data: {
      channel: BRIDGE_CHANNEL,
      version: BRIDGE_VERSION,
      type: 'trailviewer:load',
      requestId: 'req-1',
      fileName: '九真山小环线',
      format: 'kml',
      content: '<kml><Document/></kml>',
      source: { site: '2bulu', trackId: 'enc123' },
    },
  });

  const payload = await pending;
  assert.equal(win.listenerCount(), 0);
  assert.equal(payload.fileName, '九真山小环线.kml');
  assert.equal(new TextDecoder().decode(payload.bytes), '<kml><Document/></kml>');
  assert.deepEqual(payload.source, { site: '2bulu', trackId: 'enc123' });

  payload.ack({ points: 1247, waypoints: 82 });
  assert.deepEqual(win.posted[3], {
    data: {
      channel: BRIDGE_CHANNEL,
      version: BRIDGE_VERSION,
      type: 'trailviewer:ack',
      requestId: 'req-1',
      ok: true,
      stats: { points: 1247, waypoints: 82 },
    },
    targetOrigin: 'https://wtod.tech',
  });
});

test('waitForWebBridgeTrack handles embed mode with parent allowlist and timeout', async () => {
  const parent = createMockWindow('https://www.2bulu.com');
  const iframeWin = createMockWindow('https://wtod.tech', parent);

  const pending = waitForWebBridgeTrack({ mode: 'embed', timeoutMs: 2000, win: iframeWin });
  assert.equal(parent.posted.length, 1);
  assert.equal(parent.posted[0].data.type, 'trailviewer:ready');
  assert.equal(parent.posted[0].data.mode, 'embed');

  iframeWin.emitMessage({
    origin: 'https://www.2bulu.com',
    source: parent,
    data: {
      channel: BRIDGE_CHANNEL,
      version: BRIDGE_VERSION,
      type: 'trailviewer:load',
      requestId: 'emb-1',
      fileName: 'loop.kml',
      format: 'kml',
      content: '<kml/>',
    },
  });

  const payload = await pending;
  payload.fail('bad xml');
  assert.deepEqual(parent.posted[1], {
    data: {
      channel: BRIDGE_CHANNEL,
      version: BRIDGE_VERSION,
      type: 'trailviewer:error',
      requestId: 'emb-1',
      message: 'bad xml',
    },
    targetOrigin: 'https://www.2bulu.com',
  });

  const timeoutWin = createMockWindow('https://wtod.tech');
  await assert.rejects(
    () => waitForWebBridgeTrack({ mode: 'ext', timeoutMs: 500, win: timeoutWin }),
    (err) => err?.code === 'timeout',
  );
  assert.equal(timeoutWin.listenerCount(), 0);
});

test('normalizeBridgeCloudShare enforces conservative private-track hard block', () => {
  assert.deepEqual(normalizeBridgeCloudShare(null, null), {
    optedIn: null,
    isPrivate: false,
    eligible: null,
    reason: '',
    alreadyContributed: false,
  });

  assert.deepEqual(
    normalizeBridgeCloudShare(
      { optedIn: true, isPrivate: false, eligible: true, reason: '', alreadyContributed: true },
      { site: '2bulu', isPrivate: false },
    ),
    {
      optedIn: true,
      isPrivate: false,
      eligible: true,
      reason: '',
      alreadyContributed: true,
    },
  );

  // If either cloudShare.isPrivate or source.isPrivate is true, eligible & alreadyContributed are forced false.
  assert.deepEqual(
    normalizeBridgeCloudShare(
      { optedIn: true, isPrivate: false, eligible: true, alreadyContributed: true },
      { site: '2bulu', isPrivate: true },
    ),
    {
      optedIn: true,
      isPrivate: true,
      eligible: false,
      reason: 'private_track',
      alreadyContributed: false,
    },
  );

  assert.deepEqual(
    normalizeBridgeCloudShare(
      { optedIn: true, isPrivate: true, eligible: true, reason: 'dom_private_badge' },
      null,
    ),
    {
      optedIn: true,
      isPrivate: true,
      eligible: false,
      reason: 'dom_private_badge',
      alreadyContributed: false,
    },
  );
});

test('waitForWebBridgeTrack relays cloudShare metadata, status notifications, and validated live sync', async () => {
  const parent = createMockWindow('https://www.2bulu.com');
  const iframeWin = createMockWindow('https://wtod.tech', parent);

  const pending = waitForWebBridgeTrack({ mode: 'embed', timeoutMs: 2000, win: iframeWin });
  iframeWin.emitMessage({
    origin: 'https://www.2bulu.com',
    source: parent,
    data: {
      channel: BRIDGE_CHANNEL,
      version: BRIDGE_VERSION,
      type: 'trailviewer:load',
      requestId: 'emb-cs-1',
      fileName: '梅里内转雨崩5天全线.kml',
      format: 'kml',
      content: '<kml><Document/></kml>',
      source: { site: '2bulu', trackId: 'enc-public', isPrivate: false },
      cloudShare: { optedIn: true, isPrivate: false, eligible: true, alreadyContributed: false },
    },
  });

  const session = await pending;
  assert.deepEqual(session.cloudShare, {
    optedIn: true,
    isPrivate: false,
    eligible: true,
    reason: '',
    alreadyContributed: false,
  });

  session.notifyCloudStatus({ status: 'contributed', routeName: '梅里内转雨崩5天全线', reason: '' });
  session.notifyCloudShareChanged(false);

  assert.deepEqual(parent.posted[1], {
    data: {
      channel: BRIDGE_CHANNEL,
      version: BRIDGE_VERSION,
      type: 'trailviewer:cloud-status',
      status: 'contributed',
      routeName: '梅里内转雨崩5天全线',
      reason: '',
    },
    targetOrigin: 'https://www.2bulu.com',
  });
  assert.deepEqual(parent.posted[2], {
    data: {
      channel: BRIDGE_CHANNEL,
      version: BRIDGE_VERSION,
      type: 'trailviewer:cloud-share-changed',
      optedIn: false,
    },
    targetOrigin: 'https://www.2bulu.com',
  });

  const syncedValues = [];
  const unsub = session.onCloudShareSync((v) => syncedValues.push(v));
  assert.equal(iframeWin.listenerCount(), 1);

  // Untrusted origin ignored
  iframeWin.emitMessage({
    origin: 'https://evil.example',
    source: parent,
    data: { channel: BRIDGE_CHANNEL, version: BRIDGE_VERSION, type: 'trailviewer:cloud-share', optedIn: true },
  });
  // Non-boolean optedIn ignored
  iframeWin.emitMessage({
    origin: 'https://www.2bulu.com',
    source: parent,
    data: { channel: BRIDGE_CHANNEL, version: BRIDGE_VERSION, type: 'trailviewer:cloud-share', optedIn: 'yes' },
  });
  // Valid live toggle accepted
  iframeWin.emitMessage({
    origin: 'https://www.2bulu.com',
    source: parent,
    data: { channel: BRIDGE_CHANNEL, version: BRIDGE_VERSION, type: 'trailviewer:cloud-share', optedIn: true },
  });
  assert.deepEqual(syncedValues, [true]);

  unsub();
  assert.equal(iframeWin.listenerCount(), 0);
});

test('waitForWebBridgeTrack handles local mode binary bytes, extraFiles, and notifyParentOpenLocalFiles', async () => {
  const parent = createMockWindow('https://wtod.tech');
  const iframeWin = createMockWindow('https://wtod.tech', parent);

  const pending = waitForWebBridgeTrack({ mode: 'local', timeoutMs: 2000, win: iframeWin });
  assert.equal(parent.posted.length, 1);
  assert.equal(parent.posted[0].data.type, 'trailviewer:ready');
  assert.equal(parent.posted[0].data.mode, 'local');

  // Cross-origin parent is rejected in local mode.
  iframeWin.emitMessage({
    origin: 'https://www.2bulu.com',
    source: parent,
    data: {
      channel: BRIDGE_CHANNEL,
      version: BRIDGE_VERSION,
      type: 'trailviewer:load',
      fileName: 'evil.gpx',
      bytes: new Uint8Array([1, 2, 3]),
    },
  });
  assert.equal(iframeWin.listenerCount(), 1);

  const primaryBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2]);
  const extraBytes = new TextEncoder().encode('<gpx/>');
  iframeWin.emitMessage({
    origin: 'https://wtod.tech',
    source: parent,
    data: {
      channel: BRIDGE_CHANNEL,
      version: BRIDGE_VERSION,
      type: 'trailviewer:load',
      requestId: 'loc-1',
      fileName: 'album.kmz',
      format: 'kmz',
      bytes: primaryBytes,
      extraFiles: [
        { name: 'compare.gpx', bytes: extraBytes },
      ],
    },
  });

  const payload = await pending;
  assert.equal(payload.fileName, 'album.kmz');
  assert.deepEqual(Array.from(payload.bytes), [0x50, 0x4b, 0x03, 0x04, 1, 2]);
  assert.equal(payload.extraFiles.length, 1);
  assert.equal(payload.extraFiles[0].name, 'compare.gpx');
  assert.equal(new TextDecoder().decode(payload.extraFiles[0].bytes), '<gpx/>');

  assert.equal(notifyParentOpenLocalFiles([{ name: 'next.gpx', bytes: extraBytes }], iframeWin), true);
  assert.equal(parent.posted.length, 2);
  assert.equal(parent.posted[1].data.type, 'trailviewer:open-local');
  assert.equal(parent.posted[1].data.files.length, 1);
  assert.equal(parent.posted[1].targetOrigin, 'https://wtod.tech');
});

test('notifyParentImageSheet and notifyParentOpenExternal only delegate inside ?app=1 workbench shell', () => {
  const parent = createMockWindow('https://wtod.tech');
  const demoWin = createMockWindow('https://wtod.tech', parent);
  demoWin.location.search = '?demo=wugongshan';

  assert.equal(notifyParentImageSheet({ dataUrl: 'data:image/png;base64,AA==' }, demoWin), false);
  assert.equal(notifyParentOpenExternal({ url: 'https://uri.amap.com/marker' }, demoWin), false);
  assert.equal(parent.posted.length, 0);

  const appWin = createMockWindow('https://wtod.tech', parent);
  appWin.location.search = '?app=1&mode=local';

  assert.equal(notifyParentImageSheet({ dataUrl: 'data:image/png;base64,AA==', title: 'poster' }, appWin), true);
  assert.equal(notifyParentOpenExternal({ url: 'https://uri.amap.com/marker', nativeUrls: ['androidamap://viewMap'] }, appWin), true);
  assert.equal(parent.posted.length, 2);
  assert.equal(parent.posted[0].data.type, 'trailviewer:open-image-sheet');
  assert.equal(parent.posted[1].data.type, 'trailviewer:open-external');
});

test('notifyParentDraftSave and notifyParentDraftClear only post inside ?app=1 workbench shell', () => {
  const parent = createMockWindow('https://wtod.tech');
  const demoWin = createMockWindow('https://wtod.tech', parent);
  demoWin.location.search = '?demo=wugongshan';

  assert.equal(notifyParentDraftSave({ fileName: 'a.gpx', xml: '<gpx/>' }, demoWin), false);
  assert.equal(notifyParentDraftClear(demoWin), false);
  assert.equal(parent.posted.length, 0);

  const appWin = createMockWindow('https://wtod.tech', parent);
  appWin.location.search = '?app=1&mode=local';

  assert.equal(notifyParentDraftSave({ fileName: 'a.gpx', xml: '' }, appWin), false);
  assert.equal(notifyParentDraftSave({ fileName: 'wutai.kml', sourceFormat: 'kml', xml: '<gpx/>', editCount: 3 }, appWin), true);
  assert.equal(notifyParentDraftClear(appWin), true);
  assert.equal(parent.posted.length, 2);
  assert.equal(parent.posted[0].data.type, 'trailviewer:draft-save');
  assert.equal(parent.posted[0].data.fileName, 'wutai.kml');
  assert.equal(parent.posted[0].data.sourceFormat, 'kml');
  assert.equal(parent.posted[0].data.editCount, 3);
  assert.equal(parent.posted[1].data.type, 'trailviewer:draft-clear');
});

test('notifyParentThemeSync only posts valid hex theme colors inside ?app=1 workbench shell', () => {
  const parent = createMockWindow('https://wtod.tech');
  const demoWin = createMockWindow('https://wtod.tech', parent);
  demoWin.location.search = '?demo=wugongshan';
  assert.equal(notifyParentThemeSync({ dark: true, color: '#0f141c' }, demoWin), false);

  const appWin = createMockWindow('https://wtod.tech', parent);
  appWin.location.search = '?app=1&mode=local';
  assert.equal(notifyParentThemeSync({ dark: true, color: 'red' }, appWin), false);
  assert.equal(notifyParentThemeSync({ dark: true, color: '#0f141c' }, appWin), true);
  assert.equal(parent.posted.length, 1);
  assert.deepEqual(parent.posted[0].data, {
    channel: BRIDGE_CHANNEL,
    version: BRIDGE_VERSION,
    type: 'trailviewer:theme-sync',
    dark: true,
    color: '#0f141c',
  });
});

test('registerParentSafeAreaHandler receives clamped insets only from same-origin parent in ?app=1 frame', () => {
  const parent = createMockWindow('https://wtod.tech');
  const appWin = createMockWindow('https://wtod.tech', parent);
  appWin.location.search = '?app=1&mode=local';
  const received = [];
  const off = registerParentSafeAreaHandler((insets) => received.push(insets), appWin);

  appWin.emitMessage({
    origin: 'https://evil.example',
    source: parent,
    data: { channel: BRIDGE_CHANNEL, version: BRIDGE_VERSION, type: 'trailviewer:safe-area', top: 40, bottom: 20 },
  });
  assert.equal(received.length, 0);

  appWin.emitMessage({
    origin: 'https://wtod.tech',
    source: parent,
    data: { channel: BRIDGE_CHANNEL, version: BRIDGE_VERSION, type: 'trailviewer:safe-area', top: 36, right: 0, bottom: 24, left: -5 },
  });
  assert.deepEqual(received, [{ top: 36, right: 0, bottom: 24, left: 0 }]);

  off();
  assert.equal(appWin.listenerCount(), 0);
  assert.equal(notifyParentRequestSafeArea(appWin), true);
  assert.equal(parent.posted.length, 1);
  assert.equal(parent.posted[0].data.type, 'trailviewer:safe-area-request');

  assert.equal(isNativeAppShell(appWin), false);
  assert.equal(notifyParentNativeFileAction({ action: 'save', fileName: 'a.png', mimeType: 'image/png', base64: 'AA==' }, appWin), false);

  const nativeWin = createMockWindow('https://wtod.tech', parent);
  nativeWin.location.search = '?app=1&native=1&mode=local';
  assert.equal(isNativeAppShell(nativeWin), true);
  assert.equal(notifyParentNativeFileAction({ action: 'share', fileName: 'a.gpx', mimeType: 'application/gpx+xml', base64: 'PGdweC8+' }, nativeWin), true);
  assert.equal(parent.posted[1].data.type, 'trailviewer:native-file');
  assert.equal(parent.posted[1].data.action, 'share');
});
