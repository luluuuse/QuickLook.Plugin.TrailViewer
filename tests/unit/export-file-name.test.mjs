import assert from 'node:assert/strict';
import test from 'node:test';

Object.defineProperty(globalThis, 'navigator', { configurable: true, value: undefined });

import { cleanOverlayTitle, overlayComposerUrl, overlayFileName } from '../../viewer/overlay-export.js';

test('overlay file names keep every visual option distinct', () => {
  assert.equal(
    overlayFileName('西湖徒步.gpx', '1:1', 'black', 'none', '轨迹'),
    '西湖徒步-轨迹-1x1-black-none.png',
  );
  assert.equal(
    overlayFileName('西湖徒步.gpx', '1:1', 'white', 'soft', '轨迹'),
    '西湖徒步-轨迹-1x1-white-soft.png',
  );
  assert.notEqual(
    overlayFileName('track', '9:16', 'black', 'none', 'track'),
    overlayFileName('track', '9:16', 'black', 'soft', 'track'),
  );
  assert.equal(
    overlayFileName('track.gpx', '9:16', 'white', 'none', 'track', { content: 'track', profile: 'off' }),
    'track-track-9x16-white-none-bare.png',
  );
  assert.equal(
    overlayFileName('track.gpx', '1:1', 'black', 'soft', 'track', { content: 'full', profile: 'ele' }),
    'track-track-1x1-black-soft-ele.png',
  );
  assert.equal(
    overlayFileName('track.gpx', '4:3', 'white', 'none', 'track', { content: 'track', profile: 'ele' }),
    'track-track-4x3-white-none-bare-ele.png',
  );
  assert.equal(
    overlayFileName('track.gpx', '9:16', 'swiss', 'soft', 'track', { content: 'full', profile: 'ele' }),
    'track-track-9x16-swiss-soft-ele.png',
  );
  assert.equal(
    overlayFileName('track.gpx', '4:3', 'white', 'soft', 'track', { content: 'full', profile: 'ele', format: 'svg' }),
    'track-track-4x3-white-soft-ele.svg',
  );
  assert.equal(
    overlayFileName('track.gpx', '9:16', 'black', 'none', 'track', { side: 'left' }),
    'track-track-9x16-black-none-left.png',
  );
  assert.equal(
    overlayFileName('track.gpx', '4:3', 'black', 'none', 'track', { side: 'left' }),
    'track-track-4x3-black-none.png',
  );
  assert.equal(overlayComposerUrl(true), 'https://overlayimage.app/zh');
  assert.equal(overlayComposerUrl(false), 'https://overlayimage.app/');

  // Safe handling of very long or special-character track names
  const longName = `${'高山大环线穿越轨迹记录'.repeat(20)}.gpx`;
  const longOut = overlayFileName(longName, '9:16', 'black', 'none', '轨迹');
  assert.ok(longOut.endsWith('.png'));
  assert.ok(longOut.includes('9x16-black-none'));
  assert.ok(!/[<>:"/\\|?*]/.test(longOut));
});

test('cleanOverlayTitle strips standard date prefixes and trailing distance/ascent suffixes', () => {
  assert.equal(cleanOverlayTitle('2026-09-25_武功山丘明线D1_26.47km.gpx'), '武功山丘明线D1');
  assert.equal(cleanOverlayTitle('2026-09-25_武功山丘明线D1_26.47km_1951m.gpx'), '武功山丘明线D1');
  assert.equal(cleanOverlayTitle('2026-09-25_武功山丘明线D1'), '武功山丘明线D1');
  assert.equal(cleanOverlayTitle('20260925-Yosemite Loop-12.5mi-3200ft.kml'), 'Yosemite Loop');
  assert.equal(cleanOverlayTitle('2026-09-25.gpx'), '2026-09-25');
  assert.equal(cleanOverlayTitle('天堂寨八字环 - 1793781751910'), '天堂寨八字环');
});
