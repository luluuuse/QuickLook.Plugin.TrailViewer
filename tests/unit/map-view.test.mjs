import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createCameraState,
  createMapView,
  isCameraAtHome,
  isCameraFitting,
  mergeLayoutSchedule,
  mergeRevealSchedule,
  syncCameraAfterMove,
} from '../../viewer/map-view.js';

function createFakeDom() {
  const classes = new Set();
  const prev = {
    document: globalThis.document,
    window: globalThis.window,
    innerWidth: globalThis.innerWidth,
    innerHeight: globalThis.innerHeight,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
    matchMedia: globalThis.matchMedia,
    getComputedStyle: globalThis.getComputedStyle,
    HTMLElement: globalThis.HTMLElement,
  };

  let rafId = 0;
  const rafQueue = new Map();
  let nowMs = 1000;

  globalThis.HTMLElement = class {};
  globalThis.innerWidth = 1000;
  globalThis.innerHeight = 800;
  globalThis.matchMedia = () => ({ matches: false });
  globalThis.getComputedStyle = () => ({ display: 'block', visibility: 'visible' });
  globalThis.document = {
    body: {
      classList: {
        add: (c) => classes.add(c),
        remove: (c) => classes.delete(c),
        contains: (c) => classes.has(c),
      },
    },
    documentElement: {
      style: { setProperty() {} },
    },
    getElementById: () => null,
    querySelector: () => null,
  };
  globalThis.window = globalThis;
  globalThis.requestAnimationFrame = (cb) => {
    rafId += 1;
    rafQueue.set(rafId, cb);
    return rafId;
  };
  globalThis.cancelAnimationFrame = (id) => {
    rafQueue.delete(id);
  };

  return {
    classes,
    flushFrame(stepMs = 16) {
      nowMs += stepMs;
      const entries = [...rafQueue.entries()];
      rafQueue.clear();
      for (const [, cb] of entries) cb(nowMs);
    },
    pendingFrames: () => rafQueue.size,
    restore() {
      for (const [key, value] of Object.entries(prev)) {
        if (value === undefined) delete globalThis[key];
        else globalThis[key] = value;
      }
    },
  };
}

function createFakeMap({ extraLayers = [] } = {}) {
  const listeners = new Map();
  const events = [];
  const rawPans = [];
  const panBys = [];
  let center = { lat: 0, lng: 0 };
  let zoom = 16;
  let originX = 0;
  let originY = 0;

  const container = {
    clientWidth: 1000,
    clientHeight: 800,
    addEventListener() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 1000, bottom: 800, width: 1000, height: 800 }),
  };

  const map = {
    options: { renderer: null },
    _animatingZoom: false,
    setView() {},
    getContainer: () => container,
    getSize: () => ({ x: 1000, y: 800 }),
    getCenter: () => center,
    getZoom: () => zoom,
    getBounds: () => ({ isValid: () => true, contains: () => false }),
    latLngToContainerPoint: (latlng) => {
      const lat = Array.isArray(latlng) ? latlng[0] : latlng.lat;
      const lng = Array.isArray(latlng) ? latlng[1] : latlng.lng;
      return {
        x: 500 + (lng - center.lng) * 10000 - originX,
        y: 400 - (lat - center.lat) * 10000 - originY,
      };
    },
    containerPointToLayerPoint: ([x, y]) => ({ x: x + originX, y: y + originY }),
    _rawPanBy([dx, dy]) {
      rawPans.push([dx, dy]);
      originX += dx;
      originY += dy;
    },
    panBy([dx, dy]) {
      panBys.push([dx, dy]);
      map.fire('movestart');
      originX += dx;
      originY += dy;
      map.fire('move');
      map.fire('moveend');
    },
    eachLayer(fn) {
      for (const layer of extraLayers) fn(layer);
    },
    on(name, fn) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(fn);
    },
    once(name, fn) {
      const wrapped = (...args) => {
        map.off(name, wrapped);
        fn(...args);
      };
      map.on(name, wrapped);
    },
    off(name, fn) {
      listeners.get(name)?.delete(fn);
    },
    fire(name, payload) {
      events.push(name);
      for (const fn of [...(listeners.get(name) || [])]) fn(payload);
    },
    setZoomLevel(nextZoom) {
      zoom = nextZoom;
    },
    setCenterPos(nextCenter) {
      center = nextCenter;
    },
  };

  return { map, events, rawPans, panBys };
}

test('follow stays idle inside the 55% comfort zone and smoothly recenters once outside', () => {
  const dom = createFakeDom();
  try {
    const { map, events, rawPans, panBys } = createFakeMap();
    const view = createMapView({ map, isChromeHidden: () => false });
    // Leave home state so follow panning is active.
    view.focusSelection([0, 0], { animate: false });
    events.length = 0;
    rawPans.length = 0;
    panBys.length = 0;

    // 120 px east of center is inside the 55% comfort box (±275 px) -> map stays still.
    view.revealPoint([0, 0.012], { follow: true, remember: false });
    dom.flushFrame(16);
    assert.equal(events.length, 0);
    assert.equal(rawPans.length, 0);

    // 320 px east of center exits the comfort box -> starts a single continuous _rawPanBy session.
    view.revealPoint([0, 0.032], { follow: true, remember: false });
    dom.flushFrame(16);
    dom.flushFrame(16);
    dom.flushFrame(16);

    assert.equal(events.filter((e) => e === 'movestart').length, 1);
    assert.equal(events.filter((e) => e === 'move').length, 3);
    assert.equal(events.filter((e) => e === 'moveend').length, 0);
    assert.equal(rawPans.length, 3);
    assert.equal(panBys.length, 0);
    assert.equal(dom.classes.has('is-map-dragging'), false);

    // Stopping follow emits exactly one moveend and clears dragging class.
    view.revealPoint(null, { follow: true });
    assert.equal(events.filter((e) => e === 'moveend').length, 1);
    assert.equal(dom.classes.has('is-map-dragging'), false);
  } finally {
    dom.restore();
  }
});

test('user dragstart or zoomstart interrupts follow without duplicate moveend', () => {
  const dom = createFakeDom();
  try {
    const { map, events } = createFakeMap();
    const view = createMapView({ map, isChromeHidden: () => false });
    view.focusSelection([0, 0], { animate: false });
    events.length = 0;

    view.revealPoint([0, 0.032], { follow: true, remember: false });
    dom.flushFrame(16);
    assert.equal(events.filter((e) => e === 'movestart').length, 1);
    assert.equal(events.filter((e) => e === 'moveend').length, 0);

    map.fire('dragstart');
    assert.equal(events.filter((e) => e === 'moveend').length, 0);
    assert.equal(dom.pendingFrames(), 0);

    // Start again and interrupt with zoomstart.
    events.length = 0;
    view.revealPoint([0, 0.035], { follow: true, remember: false });
    dom.flushFrame(16);
    map.fire('zoomstart');
    assert.equal(events.filter((e) => e === 'moveend').length, 0);
    assert.equal(dom.pendingFrames(), 0);
  } finally {
    dom.restore();
  }
});

test('move refreshes independent Canvas renderers only when viewport approaches buffer edge', () => {
  const dom = createFakeDom();
  try {
    let updates = 0;
    const canvasRenderer = {
      options: { padding: 0.5 },
      _bounds: { min: { x: -500, y: -400 }, max: { x: 1500, y: 1200 } },
      _update() {
        updates += 1;
      },
    };
    const { map } = createFakeMap({ extraLayers: [canvasRenderer] });
    createMapView({ map, isChromeHidden: () => false });

    // Half-screen pan (300 px -> right edge 1300 < 1500 - 36) stays inside buffer, no mid-drag redraw.
    map._rawPanBy([300, 0]);
    map.fire('move');
    dom.flushFrame(16);
    assert.equal(updates, 0);

    // Pan close to the true edge (300 + 180 + 1000 = 1480 > 1464) -> refreshes once.
    map._rawPanBy([180, 0]);
    map.fire('move');
    map.fire('move');
    dom.flushFrame(16);
    assert.equal(updates, 1);
  } finally {
    dom.restore();
  }
});

test('large-jump follow (> 2x viewport width) uses one continuous _rawPanBy session without mid-flight moveend', () => {
  const dom = createFakeDom();
  try {
    const { map, events, rawPans, panBys } = createFakeMap();
    const view = createMapView({ map, isChromeHidden: () => false });
    view.focusSelection([0, 0], { animate: false });
    events.length = 0;
    rawPans.length = 0;
    panBys.length = 0;

    // 2200 px east (> 2 * 1000 px viewport width)
    view.revealPoint([0, 0.22], { follow: true, remember: false });
    for (let i = 0; i < 60 && dom.pendingFrames() > 0; i += 1) {
      dom.flushFrame(16);
    }
    assert.equal(panBys.length, 0, 'expected continuous _rawPanBy instead of per-frame panBy');
    assert.ok(rawPans.length > 5, `expected multi-frame smooth pan, got ${rawPans.length}`);
    assert.equal(events.filter((e) => e === 'movestart').length, 1);
    assert.equal(events.filter((e) => e === 'moveend').length, 1);
  } finally {
    dom.restore();
  }
});

test('CameraState and layout/reveal schedulers preserve state-machine invariants', () => {
  const initial = createCameraState();
  assert.equal(isCameraAtHome(initial), true);
  assert.equal(isCameraFitting(initial), false);

  const homeView = { lat: 30.5, lng: 114.3, zoom: 14 };
  const home = /** @type {const} */ ({ status: 'home', homeView });
  const pannedAway = syncCameraAfterMove(home, { lat: 30.6, lng: 114.4, zoom: 15 });
  assert.equal(pannedAway.status, 'custom');
  assert.equal(isCameraAtHome(pannedAway), false);

  // Panning back to the recorded home view restores home cleanly.
  const pannedBack = syncCameraAfterMove(pannedAway, homeView);
  assert.equal(pannedBack.status, 'home');
  assert.equal(isCameraAtHome(pannedBack), true);

  // Custom camera without homeView stays custom.
  const detached = syncCameraAfterMove({ status: 'custom', homeView: null }, homeView);
  assert.deepEqual(detached, { status: 'custom', homeView: null });

  // Layout schedule merges refitHome (OR), revealFocus (AND), animate (OR) without losing frameId.
  let layout = mergeLayoutSchedule({ status: 'idle' }, { refitHome: false, revealFocus: true, animate: false }, 7);
  layout = mergeLayoutSchedule(layout, { refitHome: true, revealFocus: false, animate: true }, 99);
  assert.deepEqual(layout, {
    status: 'scheduled',
    frameId: 7,
    refitHome: true,
    revealFocus: false,
    animate: true,
  });

  // Reveal schedule marks repeat only when coalesced onto an active frame.
  let reveal = mergeRevealSchedule({ status: 'idle' }, false, 11);
  assert.deepEqual(reveal, { status: 'scheduled', frameId: 11, animate: false, repeat: false });
  reveal = mergeRevealSchedule(reveal, true, 12);
  assert.deepEqual(reveal, { status: 'scheduled', frameId: 11, animate: true, repeat: true });
});
