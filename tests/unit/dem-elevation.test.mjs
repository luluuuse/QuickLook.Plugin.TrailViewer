import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeTerrariumRgb,
  encodeTerrariumRgb,
  latLonToTilePixel,
  sampleTileBilinear,
  sampleElevationAt,
  fillTrackElevationFromDem,
  clearDemTileCache,
} from '../../viewer/dem-elevation.js';

function makeRampTile(width = 256, height = 256, baseEle = 1000, stepX = 1, stepY = 2) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const ele = baseEle + x * stepX + y * stepY;
      const [r, g, b] = encodeTerrariumRgb(ele);
      const idx = (y * width + x) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 255;
    }
  }
  return { width, height, data };
}

test('Terrarium RGB encode/decode round-trip covers negative, sea level and high peaks', () => {
  for (const ele of [-418.5, 0, 123.4, 8848.86]) {
    const [r, g, b] = encodeTerrariumRgb(ele);
    const decoded = decodeTerrariumRgb(r, g, b);
    assert.ok(Math.abs(decoded - ele) < 0.01, `expected ${ele}, got ${decoded}`);
  }
});

test('sampleTileBilinear interpolates sub-pixel elevations accurately', () => {
  const tile = makeRampTile(16, 16, 500, 10, 20);
  // At (2.5, 3.25) -> 500 + 25 + 65 = 590
  const ele = sampleTileBilinear(tile, 2.5, 3.25);
  assert.equal(ele, 590);
});

test('sampleElevationAt queries single point via injected tile fetcher', async () => {
  clearDemTileCache();
  const tile = makeRampTile(256, 256, 1200, 0, 0);
  let calls = 0;
  const ele = await sampleElevationAt(30.25, 120.15, {
    zoom: 12,
    fetchTile: async () => {
      calls += 1;
      return tile;
    },
  });
  assert.equal(calls, 1);
  assert.equal(ele, 1200);
});

test('fillTrackElevationFromDem fills missing points immutably and downgrades zoom when tiles exceed limit', async () => {
  clearDemTileCache();
  const parsed = {
    name: 'Test',
    tracks: [
      {
        name: 'T1',
        segments: [[
          { lat: 30.25, lon: 120.15, ele: null },
          { lat: 30.26, lon: 120.16, ele: 0 },
          { lat: 30.27, lon: 120.17, ele: 456.7 },
        ]],
      },
    ],
    routes: [],
    waypoints: [],
  };

  const constantTile = makeRampTile(256, 256, 888.8, 0, 0);
  const onlyMissingResult = await fillTrackElevationFromDem(parsed, {
    onlyMissing: true,
    fetchTile: async () => constantTile,
  });

  assert.equal(onlyMissingResult.filledCount, 2);
  assert.equal(parsed.tracks[0].segments[0][0].ele, null);
  assert.equal(onlyMissingResult.parsed.tracks[0].segments[0][0].ele, 888.8);
  assert.equal(onlyMissingResult.parsed.tracks[0].segments[0][1].ele, 888.8);
  assert.equal(onlyMissingResult.parsed.tracks[0].segments[0][2].ele, 456.7);

  // Full overwrite updates all 3 points
  const overwriteResult = await fillTrackElevationFromDem(parsed, {
    onlyMissing: false,
    fetchTile: async () => constantTile,
  });
  assert.equal(overwriteResult.filledCount, 3);
  assert.equal(overwriteResult.parsed.tracks[0].segments[0][2].ele, 888.8);

  // Zoom downgrade when tile count exceeds maxTiles=1 across wide span
  const wideTrack = {
    tracks: [{
      segments: [[
        { lat: 30.0, lon: 120.0, ele: null },
        { lat: 31.0, lon: 121.0, ele: null },
      ]],
    }],
    routes: [],
    waypoints: [],
  };
  const downgraded = await fillTrackElevationFromDem(wideTrack, {
    zoom: 12,
    maxTiles: 1,
    fetchTile: async () => constantTile,
  });
  assert.ok(downgraded.zoom < 12, `expected zoom downgrade, got ${downgraded.zoom}`);
  assert.equal(latLonToTilePixel(30.0, 120.0, 12).z, 12);
});
