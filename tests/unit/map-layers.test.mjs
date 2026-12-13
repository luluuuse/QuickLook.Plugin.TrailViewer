import assert from 'node:assert/strict';
import test from 'node:test';
import { URLSearchParams } from 'node:url';
import {
  DEFAULT_OVERLAY_OPACITY,
  MAP_OVERLAYS,
} from '../../viewer/layer-registry.js';
import {
  loadOverlayOpacity,
  normalizeOverlayOpacity,
  saveOverlayOpacity,
} from '../../viewer/layer-nodes.js';
import {
  BASE_LAYER_TRANSITION_Z_INDEX,
  BASE_LAYER_Z_INDEX,
  LAYERS,
  applyTiandituKey,
  createLayerMenuState,
  createNodeProbeState,
  createTiandituKeyState,
  finishNodeProbe,
  isLayerCustomView,
  isLayerMenuOpen,
  isLayerSettingsView,
  normalizeLayer,
  normalizeTiandituKey,
  rejectTiandituKey,
  requestTiandituProvider,
  resolveMapTone,
  savedTileCache,
  startNodeProbe,
  swapBaseTileLayer,
  transitionAttributionState,
  transitionLayerMenu,
  transitionMap3DControl,
} from '../../viewer/map-controls.js';

test('legacy layer categories map to the new grouped providers', () => {
  assert.equal(normalizeLayer('map'), 'road.osm');
  assert.equal(normalizeLayer('terrain'), 'terrain.cyclosm');
  assert.equal(normalizeLayer('satellite'), 'satellite.esri');
  assert.equal(normalizeLayer('none'), 'none');
  assert.equal(normalizeLayer('road.esriLight'), 'road.osm');
  assert.equal(normalizeLayer('road.esriDark'), 'road.osm');
  assert.equal(normalizeLayer('terrain.esriTopo'), 'terrain.openTopo');
  assert.equal(normalizeLayer('terrain.esriNatGeo'), 'terrain.openTopo');
});

test('terrain offers CyclOSM, OpenHikingMap and OpenTopoMap', () => {
  assert.deepEqual(Object.keys(LAYERS.terrain.providers), ['cyclosm', 'openHiking', 'openTopo']);
  assert.equal(normalizeLayer('terrain.openHiking'), 'terrain.openHiking');
  assert.equal(normalizeLayer('terrain.openTopo'), 'terrain.openTopo');
  assert.equal(
    LAYERS.terrain.providers.openHiking.url,
    'https://tile.openmaps.fr/openhikingmap/{z}/{x}/{y}.png',
  );
  assert.equal(
    LAYERS.terrain.providers.openTopo.url,
    'https://tile.openmaps.fr/opentopomap/{z}/{x}/{y}.png',
  );
  assert.equal(LAYERS.terrain.providers.openTopo.options.maxNativeZoom, 18);
});

test('the former map category now belongs to the road group', () => {
  assert.equal(LAYERS.road.providers.osm.key, 'road.osm');
  assert.equal(LAYERS.road.providers.osm.url, 'https://tile.openstreetmap.org/{z}/{x}/{y}.png');
});

test('Tianditu sources describe official WMTS layer pairs without embedded keys', () => {
  assert.deepEqual(Object.keys(LAYERS.road.providers), ['osm', 'tianditu']);
  assert.deepEqual(Object.keys(LAYERS.satellite.providers), ['esri', 'esriClarity', 'eoxS2', 'tianditu']);
  assert.deepEqual(LAYERS.road.providers.tianditu.layers.map((layer) => layer.layer), ['vec', 'cva']);
  assert.deepEqual(LAYERS.satellite.providers.tianditu.layers.map((layer) => layer.layer), ['img', 'cia']);
  const specs = [
    ...LAYERS.road.providers.tianditu.layers,
    ...LAYERS.satellite.providers.tianditu.layers,
  ];
  assert.equal(specs.every((layer) => !('url' in layer) && !('hostLayer' in layer)), true);
});

test('unknown and missing layer values are rejected', () => {
  assert.equal(normalizeLayer('track'), null);
  assert.equal(normalizeLayer(null), null);
  assert.equal(normalizeLayer(undefined), null);
});

test('savedTileCache defaults cleanly, preserves unlimited 0 MB, and rejects removed 1024 MB', () => {
  assert.deepEqual(
    savedTileCache(new URLSearchParams()),
    { enabled: true, maxMb: 512, maxAgeDays: 30 },
  );
  assert.deepEqual(
    savedTileCache(new URLSearchParams('tileCache=1&tileCacheMaxMb=0&tileCacheDays=0')),
    { enabled: true, maxMb: 0, maxAgeDays: 0 },
  );
  assert.deepEqual(
    savedTileCache(new URLSearchParams('tileCacheMaxMb=1024')),
    { enabled: true, maxMb: 512, maxAgeDays: 30 },
  );
  assert.deepEqual(
    savedTileCache(
      new URLSearchParams('tileCacheMaxMb=256'),
      { enabled: false, maxMb: 0, maxAgeDays: 90 },
    ),
    { enabled: false, maxMb: 0, maxAgeDays: 90 },
  );
  assert.deepEqual(
    savedTileCache(new URLSearchParams('tileCache=1&tileCacheMaxMb=2048&tileCacheDays=7')),
    { enabled: true, maxMb: 2048, maxAgeDays: 7 },
  );
});

test('LayerMenuState transitions keep menu, settings, and tab state structurally consistent', () => {
  let state = createLayerMenuState();
  assert.deepEqual(state, { view: 'closed' });
  assert.equal(isLayerMenuOpen(state), false);
  assert.equal(isLayerSettingsView(state), false);
  assert.equal(isLayerCustomView(state), false);

  // Selecting a settings tab while closed cannot open settings or custom view.
  state = transitionLayerMenu(state, { type: 'selectSettingsTab', tab: 'nodes' });
  assert.deepEqual(state, { view: 'closed' });

  state = transitionLayerMenu(state, { type: 'openLayers' });
  assert.deepEqual(state, { view: 'layers' });
  assert.equal(isLayerMenuOpen(state), true);
  assert.equal(isLayerSettingsView(state), false);
  assert.equal(isLayerCustomView(state), false);

  // Selecting a settings tab while in layers view is a no-op.
  state = transitionLayerMenu(state, { type: 'selectSettingsTab', tab: 'general' });
  assert.deepEqual(state, { view: 'layers' });

  // Opening settings defaults to the general tab (which hosts custom sources).
  state = transitionLayerMenu(state, { type: 'openSettings' });
  assert.deepEqual(state, { view: 'settings', tab: 'general' });
  assert.equal(isLayerSettingsView(state), true);
  assert.equal(isLayerCustomView(state), true);

  // Switching to nodes tab clears custom view without leaving settings.
  state = transitionLayerMenu(state, { type: 'selectSettingsTab', tab: 'nodes' });
  assert.deepEqual(state, { view: 'settings', tab: 'nodes' });
  assert.equal(isLayerSettingsView(state), true);
  assert.equal(isLayerCustomView(state), false);

  state = transitionLayerMenu(state, { type: 'close' });
  assert.deepEqual(state, { view: 'closed' });
  assert.equal(isLayerMenuOpen(state), false);
  assert.equal(isLayerSettingsView(state), false);
  assert.equal(isLayerCustomView(state), false);
});

test('TiandituKeyState enforces valid 32-hex keys and atomic pending-provider activation', () => {
  const validKey = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
  assert.equal(normalizeTiandituKey('short'), '');
  assert.equal(normalizeTiandituKey(validKey), validKey);

  let state = createTiandituKeyState('invalid-key');
  assert.deepEqual(state, { status: 'missing', pendingProvider: null });

  state = requestTiandituProvider(state, 'road.tianditu');
  assert.deepEqual(state, { status: 'missing', pendingProvider: 'road.tianditu' });

  // Applying a valid key transitions to ready and atomically consumes pendingProvider.
  const applied = applyTiandituKey(state, validKey);
  assert.deepEqual(applied.state, { status: 'ready', key: validKey });
  assert.equal(applied.activateProvider, 'road.tianditu');

  // Once ready, requesting a provider does not create a pendingProvider.
  const unchanged = requestTiandituProvider(applied.state, 'satellite.tianditu');
  assert.deepEqual(unchanged, { status: 'ready', key: validKey });

  // Clearing or rejecting returns to missing with no pendingProvider.
  const cleared = applyTiandituKey(applied.state, '');
  assert.deepEqual(cleared.state, { status: 'missing', pendingProvider: null });
  assert.equal(cleared.activateProvider, null);
  assert.deepEqual(rejectTiandituKey(), { status: 'missing', pendingProvider: null });
});

test('NodeProbeState prevents overlapping runs and ignores stale completions', () => {
  const idle = createNodeProbeState();
  const run1 = startNodeProbe(idle);
  assert.deepEqual(run1, { status: 'probing', runId: 1 });
  assert.equal(startNodeProbe(run1), null);

  // Stale runId completion is ignored.
  assert.deepEqual(finishNodeProbe(run1, 999), run1);

  const done1 = finishNodeProbe(run1, 1);
  assert.deepEqual(done1, { status: 'idle', runId: 1 });

  const run2 = startNodeProbe(done1);
  assert.deepEqual(run2, { status: 'probing', runId: 2 });
});

test('Map3DControlState keeps inactive, loading, and active mutually exclusive', () => {
  let state = /** @type {'inactive' | 'loading' | 'active'} */ ('inactive');
  state = transitionMap3DControl(state, { type: 'setLoading', value: true });
  assert.equal(state, 'loading');

  // Entering 3D succeeds: setActive(true) then finally setLoading(false) stays active.
  state = transitionMap3DControl(state, { type: 'setActive', value: true });
  assert.equal(state, 'active');
  state = transitionMap3DControl(state, { type: 'setLoading', value: false });
  assert.equal(state, 'active');

  // Exiting 3D returns to inactive.
  state = transitionMap3DControl(state, { type: 'setActive', value: false });
  assert.equal(state, 'inactive');

  // Aborted/failed 3D load: loading -> setLoading(false) returns to inactive.
  state = transitionMap3DControl(state, { type: 'setLoading', value: true });
  state = transitionMap3DControl(state, { type: 'setLoading', value: false });
  assert.equal(state, 'inactive');
});

test('resolveMapTone classifies dark/aerial sources as dark while keeping standard road/terrain light', () => {
  assert.equal(
    resolveMapTone({ category: 'custom', provider: { name: '日本 · 国土地理院航拍' } }, 'custom.gsiphoto'),
    'dark',
  );
  assert.equal(
    resolveMapTone({ category: 'custom', provider: { name: 'Dark Vector' } }, 'custom.dark'),
    'dark',
  );
  assert.equal(
    resolveMapTone({ category: 'road', provider: LAYERS.road.providers.osm }, 'road.osm'),
    'light',
  );
  assert.equal(
    resolveMapTone({ category: 'terrain', provider: LAYERS.terrain.providers.openTopo }, 'terrain.openTopo'),
    'light',
  );
  assert.equal(
    resolveMapTone({ category: 'satellite', provider: LAYERS.satellite.providers.esri }, 'satellite.esri'),
    'dark',
  );
  assert.equal(
    resolveMapTone({ category: 'none', provider: LAYERS.none.providers.none }, 'none'),
    'dark',
  );
  assert.equal(
    resolveMapTone({ category: 'custom', provider: { name: 'Night Topo' } }, 'custom.night'),
    'dark',
  );
  assert.equal(
    resolveMapTone({ category: 'custom', provider: { name: 'Clean Light Map' } }, 'custom.light'),
    'light',
  );
  assert.equal(
    resolveMapTone({ category: 'custom', provider: { name: '我的图层', url: 'https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}' } }, 'custom.g1'),
    'dark',
  );
  assert.equal(
    resolveMapTone({ category: 'custom', provider: { name: '自定义', url: 'https://webst01.is.autonavi.com/appmaptile?style=6&x={x}&y={y}&z={z}' } }, 'custom.amap'),
    'dark',
  );
  assert.equal(
    resolveMapTone({ category: 'custom', provider: { name: '自建图源', url: 'https://t0.tianditu.gov.cn/img_w/wmts?z={z}&x={x}&y={y}' } }, 'custom.tdt'),
    'dark',
  );
  assert.equal(
    resolveMapTone({ category: 'custom', provider: { name: '普通路网', url: 'https://tiles.example.com/road/{z}/{x}/{y}.png' } }, 'custom.road'),
    'light',
  );
  assert.equal(
    resolveMapTone({
      category: 'custom',
      provider: {
        key: 'custom.google-sat',
        label: 'layer.customPreset.googleSat',
        custom: { id: 'custom.google-sat', name: '全球 · Google 卫星', url: 'https://mt{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}' },
      },
    }, 'custom.google-sat'),
    'dark',
  );
  assert.equal(
    resolveMapTone({
      category: 'custom',
      provider: {
        key: 'custom.google-terrain',
        label: 'layer.customPreset.googleTerrain',
        custom: { id: 'custom.google-terrain', name: '全球 · Google 地形', url: 'https://mt{s}.google.com/vt/lyrs=p&x={x}&y={y}&z={z}' },
      },
    }, 'custom.google-terrain'),
    'light',
  );
});

test('transitionAttributionState handles reveal, auto-collapse, hover expand, pin toggle, and outside click', () => {
  let state = /** @type {'expanded' | 'hover' | 'pinned' | 'collapsed'} */ ('expanded');
  state = transitionAttributionState(state, 'autoCollapse');
  assert.equal(state, 'collapsed');

  // Hover/focus enters hover state; autoCollapse folds it back when mouse leaves.
  state = transitionAttributionState(state, 'enter');
  assert.equal(state, 'hover');
  state = transitionAttributionState(state, 'autoCollapse');
  assert.equal(state, 'collapsed');

  // Desktop pointer flow: hover expands to 'hover', then clicking the info icon pins it open.
  state = transitionAttributionState(state, 'enter');
  assert.equal(state, 'hover');
  state = transitionAttributionState(state, 'toggle');
  assert.equal(state, 'pinned');
  assert.equal(transitionAttributionState(state, 'autoCollapse'), 'pinned');
  assert.equal(transitionAttributionState(state, 'reveal'), 'pinned');

  // Clicking outside unpins and collapses; direct toggle from collapsed also pins.
  state = transitionAttributionState(state, 'outsideClick');
  assert.equal(state, 'collapsed');
  assert.equal(transitionAttributionState('collapsed', 'toggle'), 'pinned');

  // Clicking toggle during initial timed reveal collapses immediately.
  state = transitionAttributionState(state, 'reveal');
  assert.equal(state, 'expanded');
  state = transitionAttributionState(state, 'toggle');
  assert.equal(state, 'collapsed');
});

test('swapBaseTileLayer keeps basemaps below thematic overlays (zIndex 25+) and above Tianditu during transition', () => {
  const active = new Set();
  const map = {
    hasLayer: (layer) => active.has(layer),
    removeLayer: (layer) => active.delete(layer),
  };
  const makeTileLayer = (initialZ = 1) => {
    const handlers = new Map();
    const layer = {
      zIndex: initialZ,
      bringToFrontCalled: false,
      addTo() {
        active.add(layer);
        return layer;
      },
      setZIndex(z) {
        layer.zIndex = z;
      },
      bringToFront() {
        layer.bringToFrontCalled = true;
        layer.zIndex = 26;
      },
      once(event, fn) {
        handlers.set(event, fn);
      },
      off(event, fn) {
        if (handlers.get(event) === fn) handlers.delete(event);
      },
      emit(event) {
        const fn = handlers.get(event);
        if (fn) {
          handlers.delete(event);
          fn();
        }
      },
    };
    return layer;
  };

  // Overlay sits at zIndex 25 in the same tilePane.
  const hikingOverlayZ = 25;
  const osm = makeTileLayer(1);
  const topo = makeTileLayer(1);
  const esri = makeTileLayer(1);
  active.add(osm);

  // Swap OSM -> OpenTopoMap: never calls bringToFront, stays below overlay (25), settles back to 1.
  swapBaseTileLayer({
    map,
    prevLayer: osm,
    nextLayer: topo,
    prevKey: 'road.osm',
    nextKey: 'terrain.openTopo',
  });
  assert.equal(topo.bringToFrontCalled, false);
  assert.equal(osm.zIndex, BASE_LAYER_Z_INDEX);
  assert.equal(topo.zIndex, BASE_LAYER_TRANSITION_Z_INDEX);
  assert.ok(topo.zIndex < hikingOverlayZ);
  topo.emit('load');
  assert.equal(topo.zIndex, BASE_LAYER_Z_INDEX);
  assert.equal(active.has(osm), false);
  assert.equal(active.has(topo), true);

  // Swap from Tianditu LayerGroup (no setZIndex, internal vec=5/cva=10) -> Esri single layer.
  const tiandituGroup = {
    childrenZ: [5, 10],
    addTo() {
      active.add(tiandituGroup);
      return tiandituGroup;
    },
  };
  active.add(tiandituGroup);
  swapBaseTileLayer({
    map,
    prevLayer: tiandituGroup,
    nextLayer: esri,
    prevKey: 'road.tianditu',
    nextKey: 'satellite.esri',
  });
  assert.ok(esri.zIndex > Math.max(...tiandituGroup.childrenZ));
  assert.ok(esri.zIndex < hikingOverlayZ);
  esri.emit('load');
  assert.equal(esri.zIndex, BASE_LAYER_Z_INDEX);
  assert.equal(active.has(tiandituGroup), false);

  // Direct branch (from 'none') resets any stale high zIndex back to 1.
  const stale = makeTileLayer(28);
  swapBaseTileLayer({
    map,
    prevLayer: null,
    nextLayer: stale,
    prevKey: 'none',
    nextKey: 'road.osm',
  });
  assert.equal(stale.zIndex, BASE_LAYER_Z_INDEX);
});

test('thematic overlays default to softened 0.55 opacity with desaturation class and persist clamped opacity', () => {
  for (const overlay of MAP_OVERLAYS) {
    assert.equal(overlay.options.opacity, DEFAULT_OVERLAY_OPACITY);
    assert.equal(overlay.options.className, 'map-overlay-tile');
  }
  assert.equal(normalizeOverlayOpacity(0.1), 0.2);
  assert.equal(normalizeOverlayOpacity(1.5), 1);
  assert.equal(normalizeOverlayOpacity('invalid'), DEFAULT_OVERLAY_OPACITY);

  const store = new Map();
  const read = (k) => store.get(k) ?? null;
  const write = (k, v) => store.set(k, v);
  assert.equal(loadOverlayOpacity(read), DEFAULT_OVERLAY_OPACITY);
  saveOverlayOpacity(write, 0.75);
  assert.equal(loadOverlayOpacity(read), 0.75);
  saveOverlayOpacity(write, 0.05);
  assert.equal(loadOverlayOpacity(read), 0.2);
});
