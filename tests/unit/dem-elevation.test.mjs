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

  assert.equal(onlyMissingResult.filledCount, 1);
  assert.equal(parsed.tracks[0].segments[0][0].ele, null);
  assert.equal(onlyMissingResult.parsed.tracks[0].segments[0][0].ele, 888.8);
  // Real 0m coastal point is preserved when the track already has valid non-zero elevations
  assert.equal(onlyMissingResult.parsed.tracks[0].segments[0][1].ele, 0);
  assert.equal(onlyMissingResult.parsed.tracks[0].segments[0][2].ele, 456.7);

  // When every point on the track is 0m (no valid non-zero elevation at all), 0m is treated as missing
  const allZeroTrack = {
    tracks: [{
      segments: [[
        { lat: 30.25, lon: 120.15, ele: 0 },
        { lat: 30.26, lon: 120.16, ele: 0 },
      ]],
    }],
    routes: [],
    waypoints: [],
  };
  const allZeroFilled = await fillTrackElevationFromDem(allZeroTrack, {
    onlyMissing: true,
    fetchTile: async () => constantTile,
  });
  assert.equal(allZeroFilled.filledCount, 2);
  assert.equal(allZeroFilled.parsed.tracks[0].segments[0][0].ele, 888.8);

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

test('aborting one cached DEM lookup does not cancel a concurrent lookup sharing the same tile', async () => {
  clearDemTileCache();
  const tile = makeRampTile(256, 256, 777.7, 0, 0);
  let resolveFetch;
  const fetchPromise = new Promise((resolve) => {
    resolveFetch = resolve;
  });
  let receivedSignal = 'unset';
  const controller = new globalThis.AbortController();

  const first = sampleElevationAt(30.25, 120.15, {
    zoom: 12,
    useCache: true,
    signal: controller.signal,
    fetchTile: async (_z, _x, _y, signal) => {
      receivedSignal = signal;
      return fetchPromise;
    },
  });
  const second = sampleElevationAt(30.25, 120.15, {
    zoom: 12,
    useCache: true,
    fetchTile: async () => tile,
  });

  controller.abort();
  assert.equal(await first, null);
  resolveFetch(tile);
  assert.equal(await second, 777.7);
  assert.equal(receivedSignal, undefined);
});
