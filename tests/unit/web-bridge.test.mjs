import assert from 'node:assert/strict';
import test from 'node:test';

import {
  BRIDGE_CHANNEL,
  BRIDGE_VERSION,
  getWebBridgeMode,
  isAllowedBridgeEvent,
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

test('getWebBridgeMode only recognizes ext and embed modes', () => {
  assert.equal(getWebBridgeMode(new URLSearchParams('mode=ext')), 'ext');
  assert.equal(getWebBridgeMode(new URLSearchParams('mode=EMBED')), 'embed');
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
    isAllowedBridgeEvent({ origin: 'https://1.wtod.fun', source: selfWin, data: baseData }, 'ext', 'https://1.wtod.fun', selfWin, selfWin),
    true,
  );
  assert.equal(
    isAllowedBridgeEvent({ origin: 'https://evil.example', source: selfWin, data: baseData }, 'ext', 'https://1.wtod.fun', selfWin, selfWin),
    false,
  );
  assert.equal(
    isAllowedBridgeEvent({ origin: 'https://1.wtod.fun', source: otherWin, data: baseData }, 'ext', 'https://1.wtod.fun', selfWin, selfWin),
    false,
  );

  assert.equal(
    isAllowedBridgeEvent({ origin: 'https://www.2bulu.com', source: parentWin, data: baseData }, 'embed', 'https://1.wtod.fun', selfWin, parentWin),
    true,
  );
  assert.equal(
    isAllowedBridgeEvent({ origin: 'https://2bulu.com', source: parentWin, data: baseData }, 'embed', 'https://1.wtod.fun', selfWin, parentWin),
    true,
  );
  assert.equal(
    isAllowedBridgeEvent({ origin: 'https://evil.example', source: parentWin, data: baseData }, 'embed', 'https://1.wtod.fun', selfWin, parentWin),
    false,
  );
  assert.equal(
    isAllowedBridgeEvent({ origin: 'https://www.2bulu.com', source: selfWin, data: baseData }, 'embed', 'https://1.wtod.fun', selfWin, parentWin),
    false,
  );
  assert.equal(
    isAllowedBridgeEvent({ origin: 'https://www.2bulu.com', source: parentWin, data: { ...baseData, version: 2 } }, 'embed', 'https://1.wtod.fun', selfWin, parentWin),
    false,
  );
});

test('waitForWebBridgeTrack handles ext ping/load/ack lifecycle and ignores untrusted messages', async () => {
  const win = createMockWindow('https://1.wtod.fun');
  const pending = waitForWebBridgeTrack({ mode: 'ext', timeoutMs: 2000, win });

  assert.equal(win.posted.length, 1);
  assert.deepEqual(win.posted[0], {
    data: {
      channel: BRIDGE_CHANNEL,
      version: BRIDGE_VERSION,
      type: 'trailviewer:ready',
      mode: 'ext',
    },
    targetOrigin: 'https://1.wtod.fun',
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
    origin: 'https://1.wtod.fun',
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
    origin: 'https://1.wtod.fun',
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
    origin: 'https://1.wtod.fun',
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
    targetOrigin: 'https://1.wtod.fun',
  });
});

test('waitForWebBridgeTrack handles embed mode with parent allowlist and timeout', async () => {
  const parent = createMockWindow('https://www.2bulu.com');
  const iframeWin = createMockWindow('https://1.wtod.fun', parent);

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

  const timeoutWin = createMockWindow('https://1.wtod.fun');
  await assert.rejects(
    () => waitForWebBridgeTrack({ mode: 'ext', timeoutMs: 500, win: timeoutWin }),
    (err) => err?.code === 'timeout',
  );
  assert.equal(timeoutWin.listenerCount(), 0);
});
