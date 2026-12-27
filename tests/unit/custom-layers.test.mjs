import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CUSTOM_LIMITS,
  computeAdaptiveKeepBuffer,
  createCustomLayer,
  enhanceTileLayer,
  loadCustomLayers,
  normalizeEntry,
  saveCustomLayers,
  validateTemplate,
} from '../../viewer/custom-layers.js';

const readStored = (value) => () => value;
const writeStored = () => {
  const box = { value: null };
  return { box, write: (name, data) => { box.value = data; } };
};

test('a template needs HTTPS and the three tile tokens', () => {
  assert.equal(validateTemplate('https://host/{z}/{x}/{y}.png').ok, true);
  assert.equal(validateTemplate('http://host/{z}/{x}/{y}.png').code, 'scheme');
  assert.equal(validateTemplate('').code, 'empty');
  assert.equal(validateTemplate('ftp://host/{z}/{x}/{y}.png').code, 'scheme');
  assert.equal(validateTemplate('javascript:alert(1)').code, 'scheme');
  assert.equal(validateTemplate('https://host/tiles.png').code, 'token');
  assert.equal(validateTemplate('https://host/{z}/{x}.png').code, 'token');
  assert.equal(validateTemplate('https://host/{z}/{x}/{y}.png extra').code, 'space');
  assert.equal(validateTemplate('https://[bad/{z}/{x}/{y}.png').code, 'syntax');
});

test('two-step navigation placeholders are normalised for Leaflet', () => {
  const checked = validateTemplate(
    'https://mts1.google.com/vt/lyrs=y&hl=zh-CN&gl=cn&scale=2&x={$x}&y={$y}&z={$z}',
  );
  assert.equal(checked.ok, true);
  assert.match(checked.url, /\{[xyz]\}/);
  assert.doesNotMatch(checked.url, /\{\$/);
});

test('an entry is normalised with sensible defaults', () => {
  const entry = normalizeEntry({ url: 'https://host/{z}/{x}/{y}.png', name: ' Hills ' });
  assert.equal(entry.name, 'Hills');
  assert.equal(entry.tileSize, 256);
  assert.equal(entry.minZoom, 1);
  assert.equal(entry.maxZoom, 19);
  assert.equal(entry.tms, false);
  assert.ok(entry.id.startsWith('custom.'));
});

test('zoom bounds are clamped and ordered', () => {
  const entry = normalizeEntry({ url: 'https://h/{z}/{x}/{y}.png', minZoom: 18, maxZoom: 3 });
  assert.equal(entry.minZoom, 3);
  assert.equal(entry.maxZoom, 18);
  const wild = normalizeEntry({ url: 'https://h/{z}/{x}/{y}.png', minZoom: -5, maxZoom: 99 });
  assert.equal(wild.minZoom, 0);
  assert.equal(wild.maxZoom, 22);
});

test('only the documented tile sizes survive', () => {
  assert.equal(normalizeEntry({ url: 'https://h/{z}/{x}/{y}.png', tileSize: 512 }).tileSize, 512);
  assert.equal(normalizeEntry({ url: 'https://h/{z}/{x}/{y}.png', tileSize: 300 }).tileSize, 256);
  assert.deepEqual([...CUSTOM_LIMITS.tileSizes], [256, 512]);
});

test('the Windy outdoor 512 px template is accepted', () => {
  const entry = normalizeEntry({
    name: 'Windy',
    url: 'https://tiles.windy.com/v1/maptiles/outdoor/256%402x/{z}/{x}/{y}/?lang=en',
    tileSize: 512,
    minZoom: 1,
    maxZoom: 20,
  });
  assert.equal(entry.tileSize, 512);
  assert.equal(entry.minZoom, 1);
  assert.equal(entry.maxZoom, 20);
});

test('entries without a usable template are dropped', () => {
  assert.equal(normalizeEntry({ url: '' }), null);
  assert.equal(normalizeEntry({ url: 'not a url' }), null);
  assert.equal(normalizeEntry(null), null);
});

test('stored JSON is filtered on read, including corrupt input', () => {
  const good = JSON.stringify([
    { url: 'https://h/{z}/{x}/{y}.png', name: 'A' },
    { url: 'broken', name: 'B' },
  ]);
  const list = loadCustomLayers(readStored(good));
  assert.equal(list.length, 1);
  assert.equal(list[0].name, 'A');
  assert.deepEqual(loadCustomLayers(readStored('not json')), []);
  assert.deepEqual(loadCustomLayers(readStored('{"a":1}')), []);
  assert.deepEqual(loadCustomLayers(readStored('')), []);
});

test('host-owned sources survive the versioned browser origin and win over local fallback', () => {
  const local = JSON.stringify([{ id: 'custom.local', name: 'Local', url: 'https://local/{z}/{x}/{y}' }]);
  const hosted = [{ id: 'custom.host', name: 'Hosted', url: 'https://host/{z}/{x}/{y}' }];
  const entries = loadCustomLayers(readStored(local), hosted);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].id, 'custom.host');
  assert.deepEqual(loadCustomLayers(readStored(local), []), []);
});

test('saving writes the normalised list only', () => {
  const { box, write } = writeStored();
  const saved = saveCustomLayers(write, [
    { url: 'https://h/{z}/{x}/{y}.png', name: 'A' },
    { url: 'nope' },
  ]);
  assert.equal(saved.length, 1);
  const stored = JSON.parse(box.value);
  assert.equal(stored.length, 1);
  assert.equal(stored[0].name, 'A');
});

test('a 512 px source becomes a retina layer with a zoom offset', () => {
  const calls = [];
  const L = { tileLayer: (url, options) => { calls.push({ url, options }); return { url, options }; } };
  const layer = createCustomLayer(L, normalizeEntry({
    url: 'https://h/{z}/{x}/{y}.png', tileSize: 512, minZoom: 2, maxZoom: 18,
  }));
  assert.equal(layer.options.zoomOffset, -1);
  assert.equal(layer.options.tileSize, 512);
  assert.equal(layer.options.minZoom, 2);
  assert.equal(layer.options.maxZoom, 18);
});

test('a 256 px source has no zoom offset', () => {
  const L = { tileLayer: (url, options) => ({ url, options }) };
  const layer = createCustomLayer(L, normalizeEntry({ url: 'https://h/{z}/{x}/{y}.png' }));
  assert.equal(layer.options.zoomOffset, undefined);
  assert.equal(layer.options.tileSize, 256);
});

test('user attribution is rendered as text, not markup', () => {
  const L = { tileLayer: (url, options) => ({ url, options }) };
  const layer = createCustomLayer(L, normalizeEntry({
    url: 'https://h/{z}/{x}/{y}.png',
    attribution: '<img src=x onerror=alert(1)>',
  }));
  assert.equal(layer.options.attribution, '&lt;img src=x onerror=alert(1)&gt;');
});

test('similar-domain presets detect distinct presetIds without prefix collision', () => {
  const gsiTopo = normalizeEntry({
    name: '日本 · 国土地理院 (GSI)',
    url: 'https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png',
  });
  const gsiPhoto = normalizeEntry({
    name: '日本 · 国土地理院航拍',
    url: 'https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg',
  });
  const stadiaTerrain = normalizeEntry({
    name: 'Stadia Stamen Terrain',
    url: 'https://tiles.stadiamaps.com/tiles/stamen_terrain/{z}/{x}/{y}@2x.png?api_key=abc',
  });
  const stadiaOutdoors = normalizeEntry({
    name: 'Stadia 户外',
    url: 'https://tiles.stadiamaps.com/tiles/outdoors/{z}/{x}/{y}@2x.png?api_key=abc',
  });
  const googleSat = normalizeEntry({
    name: '全球 · Google 卫星',
    url: 'https://mt{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
  });
  const googleHybrid = normalizeEntry({
    name: '全球 · Google 卫星混合',
    url: 'https://mt{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}',
  });
  assert.equal(gsiTopo.presetId, 'gsi');
  assert.equal(gsiPhoto.presetId, 'gsi-photo');
  assert.equal(stadiaTerrain.presetId, 'stadia');
  assert.equal(stadiaOutdoors.presetId, 'stadia-outdoors');
  assert.equal(googleSat.presetId, 'google-sat');
  assert.equal(googleHybrid.presetId, 'google-hybrid');
});

test('enhanceTileLayer adapts keepBuffer, expands zoom-out bounds, and retains bounded coarse ancestors', () => {
  assert.equal(computeAdaptiveKeepBuffer(1000, 700), 3);
  assert.equal(computeAdaptiveKeepBuffer(2560, 1440), 2);

  const removed = [];
  const makePt = (x, y) => ({
    x,
    y,
    subtract: (o) => makePt(x - o.x, y - o.y),
    add: (o) => makePt(x + o.x, y + o.y),
    divideBy: (k) => makePt(x / k, y / k),
    multiplyBy: (k) => makePt(x * k, y * k),
  });
  const fakeL = {
    bounds: (min, max) => ({
      min,
      max,
      getCenter: () => makePt((min.x + max.x) / 2, (min.y + max.y) / 2),
      getSize: () => makePt(max.x - min.x, max.y - min.y),
    }),
  };

  const layer = {
    options: { minZoom: 1, maxZoom: 19, keepBuffer: 4 },
    _tileZoom: 15,
    _map: {
      _wheelZoomTarget: 13.8,
      getSize: () => ({ x: 2560, y: 1440 }),
      getZoom: () => 14.5,
      getCenter: () => ({ lat: 30, lng: 114 }),
      getZoomScale: (to, from) => 2 ** (to - from),
      project: () => ({ x: 1000, y: 1000 }),
    },
    _tiles: {
      'cur': { coords: { x: 4, y: 4, z: 15 }, current: true, active: true, loaded: 1, retain: false },
      'anc1': { coords: { x: 2, y: 2, z: 14 }, current: false, active: true, loaded: 1, retain: false },
      'anc2': { coords: { x: 1, y: 1, z: 13 }, current: false, active: true, loaded: 1, retain: false },
      'tooDeep': { coords: { x: 0, y: 0, z: 10 }, current: false, active: true, loaded: 1, retain: false },
      'child': { coords: { x: 8, y: 8, z: 16 }, current: false, active: true, loaded: 1, retain: false },
    },
    getTileSize: () => ({ x: 256, y: 256 }),
    _update() {},
    _getTiledPixelBounds: () => fakeL.bounds(makePt(0, 0), makePt(100, 100)),
    _pruneTiles() {},
    _retainParent: () => false,
    _retainChildren: () => false,
    _removeAllTiles() {},
    _removeTile(key) {
      removed.push(key);
      delete this._tiles[key];
    },
  };

  enhanceTileLayer(fakeL, layer, { retainAncestors: true });
  layer._update();
  assert.equal(layer.options.keepBuffer, 2);

  // During zoom-out (target 13.8 < cur 14.5), tiled pixel bounds expand around center.
  const expanded = layer._getTiledPixelBounds();
  assert.ok(expanded.getSize().x > 100, 'zoom-out should expand prefetch bounds');

  // During zoom-in (target 16 > cur 14.5), tiled pixel bounds stay unchanged.
  layer._map._wheelZoomTarget = 16;
  const unchanged = layer._getTiledPixelBounds();
  assert.equal(unchanged.getSize().x, 100);

  // Pruning retains coarse ancestors (z14, z13) while still removing too-deep (z10) and stale child (z16).
  layer._pruneTiles();
  assert.ok(layer._tiles.cur && layer._tiles.anc1 && layer._tiles.anc2);
  assert.ok(removed.includes('tooDeep'));
  assert.ok(removed.includes('child'));
});

