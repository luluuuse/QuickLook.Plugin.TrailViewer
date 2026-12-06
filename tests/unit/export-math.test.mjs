import test from 'node:test';
import assert from 'node:assert/strict';

import { buildOverlaySvg, mercator, simplifyPath, splitSvgColor, unwrapLongitude } from '../../viewer/export.js';

test('mercator remains finite at valid polar latitudes', () => {
  assert.ok(Number.isFinite(mercator({ lat: 90, lon: 0 }).y));
  assert.ok(Number.isFinite(mercator({ lat: -90, lon: 0 }).y));
});

test('date-line longitudes take the short way', () => {
  assert.equal(unwrapLongitude(-179, 179), 181);
  assert.equal(unwrapLongitude(179, -179), -181);
});

test('path simplification keeps endpoints and a real corner', () => {
  const points = Array.from({ length: 100 }, (_, index) => ({
    xy: [index, index < 50 ? 0 : 100],
  }));
  const kept = simplifyPath(points, 0.35);
  assert.equal(kept.length, 4);
  assert.deepEqual(kept[0].xy, [0, 0]);
  assert.deepEqual(kept.at(-1).xy, [99, 100]);
  assert.ok(kept[1].xy[0] === 49 || kept[1].xy[0] === 50);
});

test('splitSvgColor and buildOverlaySvg emit SVG 1.1 color + opacity pairs without rgba()', () => {
  assert.deepEqual(splitSvgColor('rgba(255, 255, 255, 0.72)'), {
    color: 'rgb(255,255,255)',
    opacity: '0.72',
  });
  assert.deepEqual(splitSvgColor('#ffffff'), { color: '#ffffff', opacity: null });

  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement: () => ({
      getContext: () => ({
        font: '',
        measureText: (txt) => ({ width: String(txt || '').length * 12 }),
      }),
    }),
  };
  try {
    const sampleSeg = [[
      { lat: 30.25, lon: 120.14, ele: 100 },
      { lat: 30.26, lon: 120.15, ele: 350 },
      { lat: 30.27, lon: 120.16, ele: 520 },
    ]];
    const elevation = [
      { along: 0, ele: 100 },
      { along: 1500, ele: 350 },
      { along: 3000, ele: 520 },
    ];
    for (const ink of ['black', 'white', 'swiss']) {
      const svg = buildOverlaySvg({
        segments: sampleSeg,
        rows: [
          { label: 'Distance', value: '3.00', unit: 'km' },
          { label: 'Ascent', value: '420', unit: 'm' },
        ],
        ends: { start: 'S', end: 'E' },
        title: 'Ridge Trail',
        meta: '2026.10.01',
        size: '9:16',
        scrim: 'soft',
        ink,
        profile: 'ele',
        elevation,
      });
      assert.ok(!svg.includes('rgba('), `${ink} SVG must not contain rgba()`);
      assert.match(svg, /stop-opacity="[0-9.]+"/);
      assert.match(svg, /stroke-opacity="[0-9.]+"/);
      if (ink !== 'swiss') {
        assert.match(svg, /fill-opacity="[0-9.]+"/);
      }
      if (ink === 'white') {
        assert.match(svg, /flood-color="rgb\(0,0,0\)" flood-opacity="0\.5"/);
      }
    }
  } finally {
    globalThis.document = prevDoc;
  }
});
