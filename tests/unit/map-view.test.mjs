import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeWheelZoomDelta,
  createCameraState,
  createMapView,
  isCameraAtHome,
  isCameraFitting,
  mergeLayoutSchedule,
  mergeRevealSchedule,
  normalizeWheelDelta,
  stepCriticallyDampedSpring,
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
    Element: globalThis.Element,
    HTMLElement: globalThis.HTMLElement,
  };

  let rafId = 0;
  const rafQueue = new Map();
  let nowMs = 1000;

  globalThis.Element = class {};
  globalThis.HTMLElement = class extends globalThis.Element {};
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

test('stepless wheel delta normalization and fine mode scale smoothly and clamp spikes', () => {
  assert.equal(normalizeWheelDelta(0, 0), 0);
  assert.equal(normalizeWheelDelta(NaN, 0), 0);
  assert.equal(normalizeWheelDelta(100, 0), 100);
  assert.equal(normalizeWheelDelta(3, 1), 96);
  assert.equal(normalizeWheelDelta(1, 2), 360);
  assert.equal(normalizeWheelDelta(-9999, 0), -360);

  const plain = computeWheelZoomDelta(-100, 0, false);
  const fine = computeWheelZoomDelta(-100, 0, true);
  assert.ok(plain > 0.5 && plain < 0.8, `unexpected plain wheel delta: ${plain}`);
  assert.ok(fine > 0.1 && fine < plain * 0.5, `unexpected fine wheel delta: ${fine}`);
  assert.equal(computeWheelZoomDelta(100, 0, false), -plain);
});

test('critically damped wheel spring eases in smoothly, never overshoots, and is framerate-independent', () => {
  const dz = 0.625;
  const firstFrame = stepCriticallyDampedSpring(15, 15 + dz, 0, 0.016);
  const firstPct = (firstFrame.value - 15) / dz;
  assert.ok(firstPct > 0.05 && firstPct < 0.16, `expected gentle ease-in on frame 1, got ${(firstPct * 100).toFixed(1)}%`);

  // Framerate independence: one 16ms step must match two 8ms steps analytically.
  const half1 = stepCriticallyDampedSpring(15, 15 + dz, 0, 0.008);
  const half2 = stepCriticallyDampedSpring(half1.value, 15 + dz, half1.velocity, 0.008);
  assert.ok(Math.abs(half2.value - firstFrame.value) < 1e-12);
  assert.ok(Math.abs(half2.velocity - firstFrame.velocity) < 1e-12);

  // Monotonic convergence without overshoot, settling cleanly under 210ms.
  let z = 15;
  let v = 0;
  let elapsedMs = 0;
  for (let i = 0; i < 30; i += 1) {
    const next = stepCriticallyDampedSpring(z, 15 + dz, v, 0.016);
    elapsedMs += 16;
    assert.ok(next.value >= z, 'spring must advance monotonically');
    assert.ok(next.value <= 15 + dz + 1e-12, 'critically damped spring must not overshoot');
    z = next.value;
    v = next.velocity;
    if (Math.abs(15 + dz - z) <= 0.008 && Math.abs(v) <= 0.2) break;
  }
  assert.ok(elapsedMs <= 210, `expected crisp settle <= 210ms, took ${elapsedMs}ms`);
});

test('single wheel notch avoids frosted-glass flicker and preloads crossed tile level, while multi-notch enables drag degradation', () => {
  const dom = createFakeDom();
  try {
    const preloadCalls = [];
    const fakeTileLayer = {
      _levels: { 15: {} },
      _setView(center, z, noPrune, noUpdate) {
        preloadCalls.push({ z, noPrune, noUpdate });
      },
    };
    const { map } = createFakeMap({ extraLayers: [fakeTileLayer] });
    let wheelHandler = null;
    map.getContainer().addEventListener = (type, fn) => {
      if (type === 'wheel') wheelHandler = fn;
    };
    let currentZoom = 15;
    map.getZoom = () => currentZoom;
    map.getMinZoom = () => 1;
    map.getMaxZoom = () => 19;
    map.stop = () => {};
    map._moveStart = (zoomChanged, noMoveStart) => {
      if (zoomChanged) map.fire('zoomstart');
      if (!noMoveStart) map.fire('movestart');
    };
    map._move = (_center, z) => {
      currentZoom = z;
    };
    map._moveEnd = (zoomChanged) => {
      if (zoomChanged) map.fire('zoomend');
      map.fire('moveend');
    };

    createMapView({ map, isChromeHidden: () => false });
    assert.ok(wheelHandler, 'wheel listener must be attached');

    // Single notch: should NOT toggle is-map-dragging, should preload zoom-16 level mid-flight, and settle cleanly.
    let prevented = false;
    wheelHandler({
      deltaY: -100,
      deltaMode: 0,
      altKey: false,
      defaultPrevented: false,
      target: null,
      preventDefault() { prevented = true; },
    });
    assert.equal(prevented, true);
    assert.equal(dom.classes.has('is-map-dragging'), false, 'single wheel notch must not flash is-map-dragging');

    for (let i = 0; i < 20 && dom.pendingFrames() > 0; i += 1) {
      dom.flushFrame(16);
      assert.equal(dom.classes.has('is-map-dragging'), false);
    }
    assert.equal(map._wheelZooming, false);
    assert.ok(preloadCalls.length === 1, `expected 1 early tile preload on crossing z15.5, got ${preloadCalls.length}`);
    assert.equal(preloadCalls[0].noPrune, true);
    assert.equal(preloadCalls[0].noUpdate, false);

    // Sustained multi-notch: 2nd tick activates is-map-dragging until settle.
    wheelHandler({
      deltaY: -100, deltaMode: 0, altKey: false, defaultPrevented: false, target: null, preventDefault() {},
    });
    assert.equal(dom.classes.has('is-map-dragging'), false);
    dom.flushFrame(16);
    wheelHandler({
      deltaY: -100, deltaMode: 0, altKey: false, defaultPrevented: false, target: null, preventDefault() {},
    });
    assert.equal(dom.classes.has('is-map-dragging'), true, 'multi-notch burst should activate is-map-dragging');
    for (let i = 0; i < 30 && dom.pendingFrames() > 0; i += 1) {
      dom.flushFrame(16);
    }
    assert.equal(dom.classes.has('is-map-dragging'), false);
    assert.equal(dom.classes.has('is-map-zooming'), false);
    assert.equal(map._wheelZoomTarget, null);
  } finally {
    dom.restore();
  }
});

test('zooming out immediately preloads lower tile zoom on early frames and toggles is-map-zooming cleanly', () => {
  const dom = createFakeDom();
  try {
    const preloadCalls = [];
    let transformRestores = 0;
    const fakeTileLayer = {
      _levels: { 14: {} },
      _setView(center, z, noPrune, noUpdate) {
        preloadCalls.push({ z, noPrune, noUpdate });
      },
      _setZoomTransforms() {
        transformRestores += 1;
      },
    };
    const { map } = createFakeMap({ extraLayers: [fakeTileLayer] });
    let wheelHandler = null;
    map.getContainer().addEventListener = (type, fn) => {
      if (type === 'wheel') wheelHandler = fn;
    };
    let currentZoom = 14.08;
    map.getZoom = () => currentZoom;
    map.getMinZoom = () => 1;
    map.getMaxZoom = () => 19;
    map.stop = () => {};
    map._moveStart = (zoomChanged, noMoveStart) => {
      if (zoomChanged) map.fire('zoomstart');
      if (!noMoveStart) map.fire('movestart');
    };
    map._move = (_center, z) => {
      currentZoom = z;
    };
    map._moveEnd = (zoomChanged) => {
      if (zoomChanged) map.fire('zoomend');
      map.fire('moveend');
    };

    createMapView({ map, isChromeHidden: () => false });
    wheelHandler({
      deltaY: 100, deltaMode: 0, altKey: false, defaultPrevented: false, target: null, preventDefault() {},
    });
    assert.equal(dom.classes.has('is-map-zooming'), true);
    assert.ok(map._wheelZoomTarget < 14);

    // Within 2 frames (when nextZoom drops below 14.0), lower tile level 13 must preload immediately.
    dom.flushFrame(16);
    dom.flushFrame(16);
    assert.equal(preloadCalls.length, 1);
    assert.equal(preloadCalls[0].z, 13);
    assert.equal(preloadCalls[0].noPrune, true);
    assert.equal(preloadCalls[0].noUpdate, false);
    assert.equal(transformRestores, 1);

    for (let i = 0; i < 25 && dom.pendingFrames() > 0; i += 1) {
      dom.flushFrame(16);
    }
    assert.equal(dom.classes.has('is-map-zooming'), false);
    assert.equal(map._wheelZoomTarget, null);
  } finally {
    dom.restore();
  }
});

test('is-map-dragging stays active through inertia glide and zoomstart->zoomend, and clears when idle', () => {
  const dom = createFakeDom();
  try {
    const { map } = createFakeMap();
    createMapView({ map, isChromeHidden: () => false });

    // Drag with inertia active: dragend must keep is-map-dragging until moveend.
    map.fire('dragstart');
    assert.equal(dom.classes.has('is-map-dragging'), true);
    map._panAnim = { _inProgress: true };
    map.fire('dragend');
    assert.equal(dom.classes.has('is-map-dragging'), true);
    map._panAnim = { _inProgress: false };
    map.fire('moveend');
    assert.equal(dom.classes.has('is-map-dragging'), false);

    // Drag without inertia: dragend clears immediately (matches synthetic dragend tests).
    map.fire('dragstart');
    map.fire('dragend');
    assert.equal(dom.classes.has('is-map-dragging'), false);

    // Zoomstart activates degradation until zoomend.
    map.fire('zoomstart');
    assert.equal(dom.classes.has('is-map-dragging'), true);
    map.fire('zoomend');
    assert.equal(dom.classes.has('is-map-dragging'), false);
  } finally {
    dom.restore();
  }
});

test('active vector renderer list is cached across move frames until layeradd/layerremove', () => {
  const dom = createFakeDom();
  try {
    let eachLayerCalls = 0;
    const renderer = {
      options: { padding: 0.5 },
      _bounds: { min: { x: -500, y: -400 }, max: { x: 1500, y: 1200 } },
      _update() {},
    };
    const { map } = createFakeMap({ extraLayers: [renderer] });
    const origEach = map.eachLayer;
    map.eachLayer = (fn) => {
      eachLayerCalls += 1;
      return origEach(fn);
    };
    createMapView({ map, isChromeHidden: () => false });

    map.fire('move');
    map.fire('move');
    map.fire('move');
    assert.equal(eachLayerCalls, 1, 'eachLayer should only scan once before layer changes');

    map.fire('layeradd');
    map.fire('move');
    assert.equal(eachLayerCalls, 2, 'layeradd should invalidate cached renderers');
  } finally {
    dom.restore();
  }
});

test('focusCoordinate centers coordinate inside safeRect in one single setView call', () => {
  const dom = createFakeDom();
  try {
    const { map } = createFakeMap();
    const setViewCalls = [];
    map.setView = (center, z, opts) => {
      setViewCalls.push({ center, zoom: z, opts });
    };
    map.project = (ll) => {
      const lat = Array.isArray(ll) ? ll[0] : ll.lat;
      const lng = Array.isArray(ll) ? ll[1] : ll.lng;
      return { x: lng * 1000, y: -lat * 1000 };
    };
    map.unproject = ([x, y]) => ({ lat: -y / 1000, lng: x / 1000 });
    map.getMinZoom = () => 1;
    map.getMaxZoom = () => 19;

    const view = createMapView({ map, isChromeHidden: () => false });
    setViewCalls.length = 0;

    view.focusCoordinate([30.5, 114.3], { minZoom: 14, animate: true });
    assert.equal(setViewCalls.length, 1);
    assert.equal(setViewCalls[0].zoom, 16);
    assert.ok(Math.abs(setViewCalls[0].center.lat - 30.5) < 0.05);
    assert.ok(Math.abs(setViewCalls[0].center.lng - 114.3) < 0.05);
  } finally {
    dom.restore();
  }
});

test('wheel zoom suppresses intermediate move events, settles renderer on dragstart, and never strands is-map-dragging', () => {
  const dom = createFakeDom();
  try {
    let rendererUpdates = 0;
    let rendererPathUpdates = 0;
    const renderer = {
      options: { padding: 0.5 },
      _bounds: { min: { x: -500, y: -400 }, max: { x: 1500, y: 1200 } },
      _update() { rendererUpdates += 1; },
      _updatePaths() { rendererPathUpdates += 1; },
    };
    const fakeTileLayer = { _update() {} };
    const { map, events } = createFakeMap({ extraLayers: [renderer, fakeTileLayer] });
    const moveCalls = [];
    let currentZoom = 15;
    map.getZoom = () => currentZoom;
    map.getMinZoom = () => 1;
    map.getMaxZoom = () => 19;
    map.stop = () => {};
    map._moveStart = (zoomChanged, noMoveStart) => {
      if (zoomChanged) map.fire('zoomstart');
      if (!noMoveStart) map.fire('movestart');
    };
    map._move = (center, z, data, suppressMove) => {
      currentZoom = z;
      moveCalls.push({ z, data, suppressMove });
    };
    map._moveEnd = (zoomChanged) => {
      if (zoomChanged) map.fire('zoomend');
      map.fire('moveend');
    };

    const view = createMapView({ map, isChromeHidden: () => false });

    // Start zoom via zoomBy -> intermediate RAF step must pass suppressMove=true to map._move.
    view.zoomBy(1);
    assert.equal(dom.classes.has('is-map-dragging'), true);
    dom.flushFrame(16);
    assert.equal(moveCalls.length, 1);
    assert.equal(moveCalls[0].data?.pinch, true);
    assert.equal(moveCalls[0].suppressMove, true);

    // Interrupt mid-wheel-zoom with dragstart: must settle zoomend + re-sync renderer once, keeping is-map-dragging until dragend.
    events.length = 0;
    rendererUpdates = 0;
    rendererPathUpdates = 0;
    map.fire('dragstart');
    assert.equal(map._wheelZooming, false);
    assert.ok(events.includes('zoomend'), 'dragstart during wheel zoom must fire zoomend to reproject vectors');
    assert.equal(events.includes('moveend'), false, 'dragstart interruption should not emit premature moveend');
    assert.equal(rendererUpdates, 1);
    assert.equal(rendererPathUpdates, 0, 'renderer._update already dispatches update/_updatePaths in Leaflet');
    assert.equal(dom.classes.has('is-map-dragging'), true);
    map.fire('dragend');
    assert.equal(dom.classes.has('is-map-dragging'), false);

    // Start zoom again, then interrupt with a no-op focusSelection (center already inside safeRect -> no panBy/moveend).
    view.zoomBy(1);
    dom.flushFrame(16);
    assert.equal(dom.classes.has('is-map-dragging'), true);
    events.length = 0;
    view.focusSelection([0, 0], { gentle: true, animate: false });
    assert.equal(map._wheelZooming, false);
    assert.ok(events.includes('zoomend'));
    assert.ok(events.includes('moveend'), 'no-op focusSelection interrupting wheel zoom must emit closing moveend');
    assert.equal(dom.classes.has('is-map-dragging'), false, 'no-op focusSelection must not strand is-map-dragging');

    // Wheel zoom starting while Leaflet CSS _animatingZoom is active must finalize it cleanly first.
    let transitionEnds = 0;
    map._animatingZoom = true;
    map._onZoomTransitionEnd = () => {
      transitionEnds += 1;
      map._animatingZoom = false;
      currentZoom = 16;
    };
    view.zoomBy(0.5);
    assert.equal(transitionEnds, 1, 'expected active _animatingZoom to be finalized before starting wheel spring');
    assert.equal(map._animatingZoom, false);
    assert.equal(map._wheelZoomTarget, 16.5);
  } finally {
    dom.restore();
  }
});
