import assert from 'node:assert/strict';
import test from 'node:test';

Object.defineProperty(globalThis, 'navigator', { configurable: true, value: undefined });

import { overlayComposerUrl, overlayFileName } from '../../viewer/overlay-export.js';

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
