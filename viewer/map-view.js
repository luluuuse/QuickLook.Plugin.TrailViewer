import {
  focusOffset,
  makeRect,
  pointRect,
  revealOffset,
  safeMapRect,
  unionRects,
} from './map-focus.js';

const GAP = 12;
const LAYOUT_CLASSES = ['layout-inline', 'layout-wrapped', 'layout-docked'];
const NORMAL_WHEEL_PX_PER_ZOOM = 160;
const FINE_WHEEL_PX_PER_ZOOM = 400;
const WHEEL_SPRING_OMEGA = 36;
const WHEEL_SETTLE_EPSILON = 0.008;
const WHEEL_SETTLE_VELOCITY = 0.2;
const WHEEL_DRAG_CLASS_MIN_SPAN = 0.9;
const WHEEL_MAX_STEP_PX = 360;

/**
 * Advances a critically damped spring (exact closed-form solution, zero overshoot, framerate-independent).
 * @param {number} current
 * @param {number} target
 * @param {number} velocity
 * @param {number} dtSec
 * @param {number} [omega]
 * @returns {{ value: number, velocity: number }}
 */
export function stepCriticallyDampedSpring(current, target, velocity, dtSec, omega = WHEEL_SPRING_OMEGA) {
  const x0 = current - target;
  const decay = Math.exp(-omega * dtSec);
  const c2 = velocity + omega * x0;
  const x1 = (x0 + c2 * dtSec) * decay;
  const v1 = (velocity - omega * c2 * dtSec) * decay;
  return {
    value: target + x1,
    velocity: v1,
  };
}

/**
 * Normalizes wheel deltaY across pixel, line and page modes and clamps extreme spikes.
 * @param {number} deltaY
 * @param {number} [deltaMode]
 */
export function normalizeWheelDelta(deltaY, deltaMode = 0) {
  if (!Number.isFinite(deltaY) || deltaY === 0) return 0;
  let scaled = deltaY;
  if (deltaMode === 1) scaled *= 32;
  else if (deltaMode === 2) scaled *= 400;
  return Math.max(-WHEEL_MAX_STEP_PX, Math.min(WHEEL_MAX_STEP_PX, scaled));
}

/**
 * Converts a normalized wheel delta into a continuous fractional zoom delta.
 * @param {number} deltaY
 * @param {number} [deltaMode]
 * @param {boolean} [fine]
 */
export function computeWheelZoomDelta(deltaY, deltaMode = 0, fine = false) {
  const normalized = normalizeWheelDelta(deltaY, deltaMode);
  if (normalized === 0) return 0;
  const pxPerZoom = fine ? FINE_WHEEL_PX_PER_ZOOM : NORMAL_WHEEL_PX_PER_ZOOM;
  return -normalized / pxPerZoom;
}

function shown(node) {
  if (!node || node.hidden) return false;
  const style = getComputedStyle(node);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  const rect = node.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function sameNumber(a, b) {
  return Math.abs(a - b) < 0.5;
}

function sameView(a, b) {
  return Boolean(a && b)
    && Math.abs(a.lat - b.lat) < 1e-4
    && Math.abs(a.lng - b.lng) < 1e-4
    && Math.abs(a.zoom - b.zoom) < 0.05;
}

function cssPixels(value) {
  return `${Math.max(0, Math.round(value))}px`;
}

function storedLatLng(latlng) {
  if (Array.isArray(latlng)) return { lat: Number(latlng[0]), lng: Number(latlng[1]) };
  return { lat: Number(latlng.lat), lng: Number(latlng.lng) };
}

/**
 * @typedef {{ status: 'initial' }
 *   | { status: 'fitting', pendingFitEnd: (() => void) | null }
 *   | { status: 'home', homeView: { lat: number, lng: number, zoom: number } }
 *   | { status: 'custom', homeView: { lat: number, lng: number, zoom: number } | null }} CameraState
 */

/**
 * @typedef {{ status: 'idle' }
 *   | { status: 'scheduled', frameId: number, refitHome: boolean, revealFocus: boolean, animate: boolean }} LayoutScheduleState
 */

/**
 * @typedef {{ status: 'idle' }
 *   | { status: 'scheduled', frameId: number, animate: boolean, repeat: boolean }} RevealScheduleState
 */

/**
 * @typedef {{ status: 'idle' }
 *   | { status: 'active', frameId: number, target: any, lastTime: number, rawPanActive: boolean }} FollowState
 */

/** @returns {CameraState} */
export function createCameraState() {
  return { status: 'initial' };
}

/** @param {CameraState} state */
export function isCameraAtHome(state) {
  return state.status === 'initial' || state.status === 'home';
}

/** @param {CameraState} state */
export function isCameraFitting(state) {
  return state.status === 'fitting';
}

/**
 * Updates camera state on user pan/zoom completion without losing the recorded home view.
 * @param {CameraState} state
 * @param {{ lat: number, lng: number, zoom: number }} currentView
 * @returns {CameraState}
 */
export function syncCameraAfterMove(state, currentView) {
  if (state.status !== 'home' && state.status !== 'custom') return state;
  if (!state.homeView) return state;
  return sameView(currentView, state.homeView)
    ? { status: 'home', homeView: state.homeView }
    : { status: 'custom', homeView: state.homeView };
}

/**
 * Merges a new layout refresh request into the current schedule.
 * @param {LayoutScheduleState} state
 * @param {{ refitHome: boolean, revealFocus: boolean, animate: boolean }} next
 * @param {number} [frameId]
 * @returns {LayoutScheduleState}
 */
export function mergeLayoutSchedule(state, next, frameId = 0) {
  if (state.status === 'scheduled') {
    return {
      status: 'scheduled',
      frameId: state.frameId,
      refitHome: state.refitHome || next.refitHome,
      revealFocus: state.revealFocus && next.revealFocus,
      animate: state.animate || next.animate,
    };
  }
  return {
    status: 'scheduled',
    frameId,
    refitHome: next.refitHome,
    revealFocus: next.revealFocus,
    animate: next.animate,
  };
}

/**
 * Merges a reveal request into the current reveal schedule.
 * @param {RevealScheduleState} state
 * @param {boolean} animate
 * @param {number} [frameId]
 * @returns {RevealScheduleState}
 */
export function mergeRevealSchedule(state, animate, frameId = 0) {
  if (state.status === 'scheduled') {
    return {
      status: 'scheduled',
      frameId: state.frameId,
      animate: state.animate || animate,
      repeat: true,
    };
  }
  return {
    status: 'scheduled',
    frameId,
    animate,
    repeat: false,
  };
}

/**
 * Owns wheel zoom, the unobstructed map frame, route fitting and corner-control placement.
 * @param {{ map: any, isChromeHidden: () => boolean, onControlsPlaced?: (() => void) | null }} opts
 */
export function createMapView({ map, isChromeHidden, onControlsPlaced = null }) {
  const container = map.getContainer();

  map.scrollWheelZoom?.disable?.();
  if (map.options) {
    map.options.zoomSnap = 0;
    map.options.zoomDelta = 1;
  }

  /** @type {{ active: boolean, frameId: number, currentZoom: number, targetZoom: number, startZoom: number, velocity: number, ticks: number, lastTime: number, lastTileZoom: number, anchorPt: any, anchorLatLng: any }} */
  const wheelState = {
    active: false,
    frameId: 0,
    currentZoom: 0,
    targetZoom: 0,
    startZoom: 0,
    velocity: 0,
    ticks: 0,
    lastTime: 0,
    lastTileZoom: 0,
    anchorPt: null,
    anchorLatLng: null,
  };

  function clampMapZoom(value) {
    const min = typeof map.getMinZoom === 'function' ? map.getMinZoom() : 0;
    const max = typeof map.getMaxZoom === 'function' ? map.getMaxZoom() : 19;
    return Math.max(min, Math.min(max, value));
  }

  function preloadTileLayers(center, tileZoom, displayZoom = tileZoom) {
    if (typeof map.eachLayer !== 'function') return;
    const visit = (layer) => {
      if (!layer) return;
      if (typeof layer._setView === 'function' && layer._levels) {
        layer._setView(center, tileZoom, true, false);
        if (displayZoom !== tileZoom && typeof layer._setZoomTransforms === 'function') {
          layer._setZoomTransforms(center, displayZoom);
        }
      } else if (typeof layer.eachLayer === 'function') {
        layer.eachLayer(visit);
      }
    };
    map.eachLayer(visit);
  }

  function computeZoomAroundCenter(anchorLatLng, anchorPt, zoom) {
    if (!anchorLatLng || !anchorPt || typeof map.project !== 'function' || typeof map.unproject !== 'function') {
      return map.getCenter();
    }
    const size = map.getSize();
    const halfX = size.x / 2;
    const halfY = size.y / 2;
    const projected = map.project(anchorLatLng, zoom);
    return map.unproject([projected.x - (anchorPt.x - halfX), projected.y - (anchorPt.y - halfY)], zoom);
  }

  function clearDraggingClassIfIdle() {
    if (map._animatingZoom || map._wheelZooming || map._panAnim?._inProgress) return;
    if (map.dragging?._draggable?._moving) return;
    document.body.classList.remove('is-map-dragging');
  }

  let startingWheelZoom = false;

  function cancelWheelZoom({ settle = false, keepDragging = false, emitMoveEnd = !keepDragging } = {}) {
    if (!wheelState.active) return;
    if (wheelState.frameId) {
      cancelAnimationFrame(wheelState.frameId);
      wheelState.frameId = 0;
    }
    wheelState.active = false;
    wheelState.velocity = 0;
    wheelState.ticks = 0;
    map._wheelZooming = false;
    map._wheelZoomTarget = null;
    document.body.classList.remove('is-map-zooming');
    if (settle) {
      const center = map.getCenter();
      const zoom = map.getZoom();
      if (typeof map._move === 'function') {
        map._move(center, zoom, { round: false });
      }
      if (emitMoveEnd) {
        if (typeof map._moveEnd === 'function') {
          map._moveEnd(true);
        } else {
          map.fire?.('zoomend');
          map.fire?.('moveend');
        }
      } else {
        map.fire?.('zoomend');
      }
      for (const renderer of collectActiveRenderers()) {
        if (typeof renderer._update === 'function') {
          renderer._update();
        }
      }
    }
    if (!keepDragging) {
      clearDraggingClassIfIdle();
    }
  }

  function finishWheelZoom() {
    const finalZoom = clampMapZoom(wheelState.targetZoom);
    const finalCenter = computeZoomAroundCenter(wheelState.anchorLatLng, wheelState.anchorPt, finalZoom);
    wheelState.active = false;
    wheelState.frameId = 0;
    wheelState.velocity = 0;
    wheelState.ticks = 0;
    map._wheelZooming = false;
    map._wheelZoomTarget = null;
    document.body.classList.remove('is-map-zooming');
    if (typeof map._move === 'function') {
      map._move(finalCenter, finalZoom, { round: false });
      map._moveEnd?.(true);
    } else {
      map.setView(finalCenter, finalZoom, { animate: false });
    }
    clearDraggingClassIfIdle();
  }

  function stepWheelZoom(now) {
    wheelState.frameId = 0;
    if (!wheelState.active) return;
    const dtMs = wheelState.lastTime ? Math.min(64, Math.max(4, now - wheelState.lastTime)) : 12;
    wheelState.lastTime = now;
    const spring = stepCriticallyDampedSpring(
      wheelState.currentZoom,
      wheelState.targetZoom,
      wheelState.velocity,
      dtMs / 1000,
    );
    const nextZoom = clampMapZoom(spring.value);
    const nextVelocity = nextZoom === spring.value ? spring.velocity : 0;
    const remaining = Math.abs(wheelState.targetZoom - nextZoom);
    if (remaining <= WHEEL_SETTLE_EPSILON && Math.abs(nextVelocity) <= WHEEL_SETTLE_VELOCITY) {
      finishWheelZoom();
      return;
    }
    wheelState.currentZoom = nextZoom;
    wheelState.velocity = nextVelocity;
    const nextCenter = computeZoomAroundCenter(wheelState.anchorLatLng, wheelState.anchorPt, nextZoom);
    const zoomingOut = wheelState.targetZoom < nextZoom;
    if (typeof map._move === 'function') {
      map._move(nextCenter, nextZoom, { pinch: true, round: false }, true);
      if (zoomingOut) {
        const lowerTileZoom = Math.max(
          typeof map.getMinZoom === 'function' ? map.getMinZoom() : 0,
          Math.floor(nextZoom),
        );
        if (lowerTileZoom < wheelState.lastTileZoom && Math.abs(nextZoom - lowerTileZoom) <= 1) {
          wheelState.lastTileZoom = lowerTileZoom;
          preloadTileLayers(nextCenter, lowerTileZoom, nextZoom);
        }
      } else {
        const rounded = Math.round(nextZoom);
        const levelDelta = Math.abs(rounded - wheelState.lastTileZoom);
        if ((wheelState.ticks === 1 && levelDelta >= 1) || levelDelta >= 2) {
          wheelState.lastTileZoom = rounded;
          preloadTileLayers(nextCenter, rounded, nextZoom);
        }
      }
    } else {
      map.setView(nextCenter, nextZoom, { animate: false });
    }
    if (wheelState.active) {
      wheelState.frameId = requestAnimationFrame(stepWheelZoom);
    }
  }

  function startOrAccumulateZoom(zoomDelta, anchorPt) {
    if (!Number.isFinite(zoomDelta) || zoomDelta === 0) return;
    if (!wheelState.active && map._animatingZoom && typeof map._onZoomTransitionEnd === 'function') {
      map._onZoomTransitionEnd();
    }
    const current = wheelState.active ? wheelState.currentZoom : map.getZoom();
    const baseTarget = wheelState.active ? wheelState.targetZoom : current;
    const nextTarget = clampMapZoom(baseTarget + zoomDelta);
    if (!wheelState.active && Math.abs(nextTarget - current) < 1e-4) return;

    const pt = anchorPt || (() => {
      const size = map.getSize();
      return { x: size.x / 2, y: size.y / 2 };
    })();
    if (!wheelState.active || !wheelState.anchorPt
      || Math.hypot(pt.x - wheelState.anchorPt.x, pt.y - wheelState.anchorPt.y) >= 1) {
      wheelState.anchorPt = { x: pt.x, y: pt.y };
      wheelState.anchorLatLng = typeof map.containerPointToLatLng === 'function'
        ? map.containerPointToLatLng([pt.x, pt.y])
        : map.getCenter();
    }
    if (wheelState.active && wheelState.velocity !== 0
      && Math.sign(nextTarget - current) !== Math.sign(wheelState.velocity)) {
      wheelState.velocity *= 0.25;
    }
    wheelState.targetZoom = nextTarget;
    map._wheelZoomTarget = nextTarget;

    if (prefersReducedMotion()) {
      stopFollow({ emitMoveEnd: false });
      map.stop?.();
      if (!wheelState.active) {
        startingWheelZoom = true;
        try {
          map._moveStart?.(true, false);
        } finally {
          startingWheelZoom = false;
        }
      }
      finishWheelZoom();
      return;
    }

    if (!wheelState.active) {
      stopFollow({ emitMoveEnd: false });
      map.stop?.();
      wheelState.active = true;
      wheelState.currentZoom = current;
      wheelState.startZoom = current;
      wheelState.velocity = 0;
      wheelState.ticks = 1;
      wheelState.lastTileZoom = Math.round(current);
      wheelState.lastTime = 0;
      map._wheelZooming = true;
      document.body.classList.add('is-map-zooming');
      if (Math.abs(nextTarget - current) >= WHEEL_DRAG_CLASS_MIN_SPAN) {
        document.body.classList.add('is-map-dragging');
      }
      startingWheelZoom = true;
      try {
        map._moveStart?.(true, false);
      } finally {
        startingWheelZoom = false;
      }
      wheelState.frameId = requestAnimationFrame(stepWheelZoom);
    } else {
      wheelState.ticks += 1;
      if (wheelState.ticks >= 2 || Math.abs(nextTarget - wheelState.startZoom) >= WHEEL_DRAG_CLASS_MIN_SPAN) {
        document.body.classList.add('is-map-dragging');
      }
    }
  }

  container.addEventListener('wheel', (event) => {
    if (event.defaultPrevented) return;
    if (event.target instanceof Element
      && event.target.closest('.leaflet-control, .leaflet-popup')) {
      return;
    }
    const zoomDelta = computeWheelZoomDelta(event.deltaY, event.deltaMode, Boolean(event.altKey));
    if (zoomDelta === 0) return;
    event.preventDefault();
    const pt = typeof map.mouseEventToContainerPoint === 'function'
      ? map.mouseEventToContainerPoint(event)
      : null;
    startOrAccumulateZoom(zoomDelta, pt);
  }, { passive: false });

  map.setView([20, 0], 2);

  let bounds = null;
  let layoutState = 'inline';
  let safeRect = makeRect(0, 0, container.clientWidth, container.clientHeight);
  /** @type {LayoutScheduleState} */
  let layoutSchedule = { status: 'idle' };
  /** @type {RevealScheduleState} */
  let revealSchedule = { status: 'idle' };
  let layoutSignature = '';
  let lastFittedSignature = '';
  /** @type {CameraState} */
  let cameraState = createCameraState();
  let lastFocus = null;
  let initialRoutePending = false;
  let lastContainerWidth = container.clientWidth;
  let lastContainerHeight = container.clientHeight;
  const observed = new WeakSet();
  let observer = null;

  function mapRect(node) {
    if (!shown(node)) return null;
    const base = container.getBoundingClientRect();
    return rectWithin(node, base);
  }

  function rectWithin(node, base) {
    if (!node || node.hidden) return null;
    const style = getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden') return null;
    const rect = node.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return makeRect(
      rect.left - base.left,
      rect.top - base.top,
      rect.right - base.left,
      rect.bottom - base.top,
    );
  }

  function readLayoutSnapshot() {
    const base = container.getBoundingClientRect();
    const infoNode = document.getElementById('info');
    const splitNode = document.getElementById('splits');
    const trackSelectorNode = document.getElementById('track-selector');
    const zoomNode = map.zoomControl?.getContainer().closest('.leaflet-top.leaflet-left');
    const toolsNode = document.querySelector('#map .leaflet-top.leaflet-right');
    const hidden = isChromeHidden();
    const toolChildren = toolsNode
      ? [...toolsNode.children].map((node) => rectWithin(node, base)).filter(Boolean)
      : [];
    return {
      width: container.clientWidth,
      height: container.clientHeight,
      hidden,
      info: hidden ? null : rectWithin(infoNode, base),
      splitElement: splitNode,
      splits: hidden ? null : rectWithin(splitNode, base),
      trackSelector: hidden ? null : rectWithin(trackSelectorNode, base),
      zoom: rectWithin(zoomNode, base),
      tools: rectWithin(toolsNode, base),
      toolChildren,
      profile: rectWithin(document.getElementById('profile'), base),
      mobileSheet: rectWithin(document.getElementById('mobile-shell-sheet'), base),
      exportPanel: rectWithin(document.getElementById('export'), base),
      toolbox: rectWithin(document.getElementById('toolbox-panel'), base),
      overview: rectWithin(document.querySelector('.waypoint-overview'), base),
      editorTopbar: rectWithin(document.getElementById('editor-topbar'), base),
      editorRail: rectWithin(document.getElementById('editor-rail'), base),
      editorDrawer: rectWithin(document.getElementById('editor-drawer'), base),
      scale: rectWithin(document.querySelector('.leaflet-control-scale'), base),
      attribution: rectWithin(document.querySelector('.leaflet-control-attribution'), base),
    };
  }

  function addObserved(node) {
    if (!node || !observer || observed.has(node)) return;
    observed.add(node);
    observer.observe(node);
  }

  function observeLayoutNodes() {
    addObserved(container);
    for (const selector of [
      '#info',
      '#left-panel-stack',
      '#splits',
      '#track-selector',
      '#profile',
      '#toolbox-panel',
      '.waypoint-overview',
      '#editor-topbar',
      '#editor-rail',
      '#editor-drawer',
      '.leaflet-top.leaflet-left',
      '.leaflet-top.leaflet-right',
    ]) {
      addObserved(document.querySelector(selector));
    }
  }

  function controlWidths(children) {
    const widths = children.map((rect) => rect.width);
    return {
      total: widths.reduce((sum, width) => sum + width + 10, 10),
      widest: widths.length > 0 ? Math.max(...widths) : 0,
    };
  }

  function setVariable(name, value) {
    const root = document.documentElement?.style;
    if (!root || typeof root.getPropertyValue !== 'function') return false;
    if (root.getPropertyValue(name) !== value) {
      root.setProperty(name, value);
      return true;
    }
    return false;
  }

  /**
   * The three states are content-driven. Inline keeps the original top band; wrapped lets the
   * right-hand switches use two rows while zoom stays beside the card; docked gives zoom and tools
   * their own band below the card.
   */
  function placeControls(snapshot) {
    const card = snapshot.info;
    const splits = snapshot.splits;
    const trackSelector = snapshot.trackSelector;
    const zoom = snapshot.zoom;
    if (!zoom) return false;
    let layoutChanged = false;
    const zoomWidth = zoom?.width || 30;
    const row = controlWidths(snapshot.toolChildren);
    const isEditing = document.body.classList.contains('is-editing');
    const mobileHud = document.body.classList.contains('mobile-hud') && !isEditing;
    const infoCompact = document.body.classList.contains('info-compact') && !isEditing;

    if (mobileHud) {
      const hasOpenBtn = Boolean(document.querySelector('#map .web-local-open-control'));
      const hasOverviewBtn = Boolean(document.querySelector('#map .waypoint-overview-switch'));
      const toolboxRight = hasOpenBtn ? 56 : 10;
      const overviewRight = toolboxRight + 46;
      const infoRight = 10 + (hasOpenBtn ? 46 : 0) + 46 + (hasOverviewBtn ? 46 : 0);
      if (setVariable('--mobile-info-left', '10px')) layoutChanged = true;
      if (setVariable('--mobile-toolbox-right', `${toolboxRight}px`)) layoutChanged = true;
      if (setVariable('--mobile-overview-right', `${overviewRight}px`)) layoutChanged = true;
      if (setVariable('--mobile-info-right', `${infoRight}px`)) layoutChanged = true;
      if (setVariable('--floating-panel-top', 'calc(58px + var(--safe-top))')) layoutChanged = true;
      const profileHeight = snapshot.profile?.height || 0;
      const infoCeiling = Math.max(140, Math.min(innerHeight * 0.52, innerHeight - profileHeight - 96));
      setVariable('--info-max-height', cssPixels(infoCeiling));
      return layoutChanged;
    }
    // The zoom/locate column belongs to the summary card normally, and tucks beneath #splits in compact mode.
    const zoomLeft = infoCompact ? 10 : (card ? card.right + 8 : 10);
    const zoomRight = infoCompact ? (card ? card.right + 8 : 10) : (zoomLeft + zoomWidth);
    const inlineRoom = innerWidth - zoomRight - 22;
    const inline = !snapshot.tools || row.total <= inlineRoom;
    // A wrapped tool bar needs enough room for at least the compact waypoint group and language chip.
    // Below that the controls belong in the measured docked band rather than stacking one per row.
    const minWrapped = Math.max(168, row.widest + 12);
    const wrappedRoom = Math.max(0, innerWidth - zoomRight - 22);
    const wrapped = !inline && wrappedRoom >= minWrapped && innerWidth > 480;
    const next = inline ? 'inline' : wrapped ? 'wrapped' : 'docked';

    const layoutClass = `layout-${next}`;
    if (next !== layoutState || !document.body.classList.contains(layoutClass)) {
      layoutState = next;
      document.body.classList.remove(...LAYOUT_CLASSES);
      document.body.classList.add(layoutClass);
      document.body.classList.toggle('stepped', layoutState === 'docked');
      layoutChanged = true;
    }

    const dockedBand = layoutState === 'docked'
      && (infoCompact || Boolean(splits) || Boolean(trackSelector));
    const dockedToolsTop = (card?.bottom || 8) + 6;
    const dockedToolsBottom = snapshot.tools
      ? (snapshot.tools.top >= dockedToolsTop - 2
        ? snapshot.tools.bottom
        : dockedToolsTop + snapshot.tools.height)
      : dockedToolsTop;

    const splitWouldMeetZoom = !infoCompact && !dockedBand && splits && zoom
      && splits.right > zoomLeft - 6;
    const splitTop = dockedBand
      ? Math.max((snapshot.tools ? dockedToolsBottom : (card?.bottom || 8)) + 6, 10)
      : Math.max(
        (card?.bottom || 0) + (infoCompact ? 6 : 8),
        snapshot.splitElement?.classList.contains('expanded') && splitWouldMeetZoom
          ? (zoom?.bottom || 0) + 8
          : 0,
        10,
      );
    if (setVariable('--splits-top', cssPixels(splitTop || 10))) layoutChanged = true;
    const splitsHeight = splits ? splits.height : 0;
    const trackSelectorTop = splitsHeight > 0
      ? splitTop + splitsHeight + (infoCompact || dockedBand ? 6 : 8)
      : splitTop;

    if (dockedBand) {
      const trackSelectorHeight = trackSelector ? trackSelector.height : 0;
      const bandBase = snapshot.tools ? dockedToolsBottom : (card?.bottom || 8);
      const leftStackBottom = trackSelectorHeight > 0
        ? trackSelectorTop + trackSelectorHeight
        : (splitsHeight > 0 ? splitTop + splitsHeight : bandBase);
      if (setVariable('--zoom-left', '10px')) layoutChanged = true;
      if (setVariable('--zoom-top', cssPixels(leftStackBottom + 6))) layoutChanged = true;
      if (setVariable('--tools-left', 'auto')) layoutChanged = true;
      if (setVariable('--tools-right', '0px')) layoutChanged = true;
      if (setVariable('--tools-top', cssPixels(dockedToolsTop))) layoutChanged = true;
      if (setVariable('--tools-max-width', cssPixels(Math.max(120, innerWidth - 10)))) {
        layoutChanged = true;
      }
    } else if (infoCompact) {
      const trackSelectorHeight = trackSelector ? trackSelector.height : 0;
      const leftStackBottom = trackSelectorHeight > 0
        ? trackSelectorTop + trackSelectorHeight
        : (splitsHeight > 0 ? splitTop + splitsHeight : (card?.bottom || 8));
      const underSplitsTop = leftStackBottom + 6;
      if (setVariable('--zoom-left', '10px')) layoutChanged = true;
      if (setVariable('--zoom-top', cssPixels(underSplitsTop))) layoutChanged = true;
      if (setVariable('--tools-left', 'auto')) layoutChanged = true;
      if (setVariable('--tools-right', '0px')) layoutChanged = true;
      if (setVariable('--tools-top', '0px')) layoutChanged = true;
      if (setVariable('--tools-max-width', cssPixels(layoutState === 'wrapped'
        ? Math.max(minWrapped, wrappedRoom)
        : Math.max(120, innerWidth - 20)))) {
        layoutChanged = true;
      }
    } else if (layoutState === 'docked') {
      const cardBottom = (card?.bottom || 8) + 8;
      const toolsRoom = Math.max(0, innerWidth - zoomWidth - 28);
      const toolsBelowZoom = toolsRoom < minWrapped;
      if (setVariable('--zoom-left', '10px')) layoutChanged = true;
      if (setVariable('--zoom-top', cssPixels(cardBottom))) layoutChanged = true;
      if (setVariable('--tools-left', 'auto')) layoutChanged = true;
      if (setVariable('--tools-right', '0px')) layoutChanged = true;
      if (setVariable('--tools-top', cssPixels(cardBottom + (toolsBelowZoom ? (zoom?.height || 0) + 6 : 0)))) {
        layoutChanged = true;
      }
      if (setVariable('--tools-max-width', cssPixels(toolsBelowZoom ? Math.max(120, innerWidth - 10) : toolsRoom))) {
        layoutChanged = true;
      }
    } else {
      if (setVariable('--zoom-left', cssPixels(zoomLeft))) layoutChanged = true;
      if (setVariable('--zoom-top', '0px')) layoutChanged = true;
      if (setVariable('--tools-left', 'auto')) layoutChanged = true;
      if (setVariable('--tools-right', '0px')) layoutChanged = true;
      if (setVariable('--tools-top', '0px')) layoutChanged = true;
      if (setVariable('--tools-max-width', cssPixels(layoutState === 'wrapped'
        ? Math.max(minWrapped, wrappedRoom)
        : Math.max(120, innerWidth - 20)))) {
        layoutChanged = true;
      }
    }

    if (document.body.classList.contains('is-editing')) {
      const topbarRect = snapshot.editorTopbar;
      if (topbarRect && topbarRect.width > 0) {
        if (topbarRect.left < 10 + zoomWidth + 8) {
          if (setVariable('--zoom-left', '10px')) layoutChanged = true;
          if (setVariable('--zoom-top', cssPixels(Math.ceil(topbarRect.bottom)))) layoutChanged = true;
        } else {
          if (setVariable('--zoom-left', '10px')) layoutChanged = true;
          if (setVariable('--zoom-top', '0px')) layoutChanged = true;
        }
        if (row.total > 0) {
          const toolsLeftEdge = innerWidth - row.total - 10;
          if (topbarRect.right + 8 > toolsLeftEdge) {
            if (setVariable('--tools-top', cssPixels(Math.max(0, Math.ceil(topbarRect.bottom))))) layoutChanged = true;
            if (setVariable('--tools-left', 'auto')) layoutChanged = true;
            if (setVariable('--tools-right', '0px')) layoutChanged = true;
          }
        }
      }
    }
    const profileHeight = snapshot.profile?.height || 0;
    const infoCeiling = Math.max(120, Math.min(innerHeight * 0.48, innerHeight - profileHeight - 120));
    setVariable('--info-max-height', cssPixels(infoCeiling));
    const editorRailTop = snapshot.editorRail
      ? Math.max(68, Math.ceil((zoom?.bottom || 0) + 8))
      : 68;
    if (setVariable('--editor-rail-top', cssPixels(editorRailTop))) layoutChanged = true;
    return layoutChanged;
  }

  function prefersReducedMotion() {
    return typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function measureSafeRect(snapshot) {
    const width = snapshot.width;
    const height = snapshot.height;
    const mobileShellActive = document.body.classList.contains('mobile-shell-active')
      && !document.body.classList.contains('mobile-shell-suspended');
    const mobileShellLandscape = mobileShellActive
      && document.body.classList.contains('mobile-shell-landscape');
    const mobileHud = document.body.classList.contains('mobile-hud')
      && !document.body.classList.contains('is-editing');
    // Top-left floating panels (#info, #splits, zoom/locate) sit in the corner and should not
    // push the entire top safe boundary down across the full width of the map.
    const topBoxes = mobileShellActive
      ? []
      : (mobileHud
        ? [snapshot.info, snapshot.exportPanel, snapshot.toolbox].filter(Boolean)
        : [
          snapshot.tools,
          snapshot.exportPanel,
          snapshot.toolbox,
          snapshot.editorTopbar,
        ].filter(Boolean));
    let top = topBoxes.reduce((largest, rect) => Math.max(largest, rect.bottom), mobileHud ? 54 : 0);

    const bottomBoxes = mobileShellActive
      ? [
        !mobileShellLandscape ? snapshot.mobileSheet : null,
        snapshot.scale,
      ].filter(Boolean)
      : [
        snapshot.profile,
        snapshot.scale,
        snapshot.attribution,
      ].filter(Boolean);
    let bottom = bottomBoxes.reduce((smallest, rect) => Math.min(smallest, rect.top), height);
    if (mobileShellActive && !mobileShellLandscape && snapshot.mobileSheet) {
      bottom = Math.max(bottom, Math.round(height * 0.45));
    }
    let right = mobileHud ? 52 : 0;

    const overview = mobileShellActive ? null : snapshot.overview;
    if (overview) {
      if (overview.left > width * 0.45 && overview.width <= 360) {
        right = Math.max(right, width - overview.left);
      } else {
        bottom = Math.min(bottom, overview.top);
      }
    }

    top = top > 0 ? top + GAP : GAP;
    bottom = Number.isFinite(bottom) ? height - bottom + GAP : GAP;
    right = right > 0 ? right + GAP : GAP;
    const leftBoxes = [
      snapshot.editorRail,
      width >= 760 ? snapshot.editorDrawer : null,
      mobileShellLandscape && !document.body.classList.contains('mobile-shell-land-collapsed')
        ? snapshot.mobileSheet
        : null,
    ].filter(Boolean);
    const left = Math.max(GAP, leftBoxes.reduce((largest, rect) => Math.max(largest, rect.right + GAP), GAP));
    const measured = safeMapRect(width, height, { left, top, right, bottom });
    if (measured.width >= 80 && measured.height >= 80) return measured;

    // Keep a navigable rectangle at extreme sizes; reveal then clamps into what remains.
    return safeMapRect(width, height, {
      left: Math.min(GAP, width / 8),
      top: Math.min(top, height / 4),
      right: Math.min(right, width / 4),
      bottom: Math.min(bottom, height / 3),
    });
  }

  function currentSignature() {
    return [innerWidth, innerHeight, layoutState, safeRect.left, safeRect.top, safeRect.right, safeRect.bottom]
      .map((value) => (typeof value === 'number' ? Math.round(value) : value)).join(':');
  }

  /**
   * Re-applies the current selection after the layout moved (summary expanded, window resized). This uses
   * focusSelection rather than revealPoint: revealPoint only nudges a card that is partly off screen, which
   * leaves a card taller than the safe band straddling the summary. focusSelection knows to align such a card
   * to the safe top, so the card reads from its heading down.
   */
  function scheduleReveal({ animate = false } = {}) {
    if (!lastFocus) return;
    if (revealSchedule.status === 'scheduled') {
      revealSchedule = mergeRevealSchedule(revealSchedule, animate);
      return;
    }
    const frameId = requestAnimationFrame(() => {
      const innerId = requestAnimationFrame(() => {
        const scheduled = revealSchedule;
        revealSchedule = { status: 'idle' };
        if (scheduled.status !== 'scheduled') return;
        const useAnimate = scheduled.animate;
        focusSelection(lastFocus.latlng, { ...lastFocus.options, animate: useAnimate });
        if (scheduled.repeat) {
          scheduleReveal({ animate: useAnimate });
        }
      });
      if (revealSchedule.status === 'scheduled') {
        revealSchedule = { ...revealSchedule, frameId: innerId };
      }
    });
    revealSchedule = mergeRevealSchedule(revealSchedule, animate, frameId);
  }

  function cancelScheduledReveal() {
    if (revealSchedule.status !== 'scheduled') return;
    cancelAnimationFrame(revealSchedule.frameId);
    revealSchedule = { status: 'idle' };
  }

  function refineDependentVariables(snapshot) {
    const card = snapshot.info;
    const splits = snapshot.splits;
    const trackSelector = snapshot.trackSelector;
    const zoom = snapshot.zoom;
    const isEditing = document.body.classList.contains('is-editing');
    const mobileHud = document.body.classList.contains('mobile-hud') && !isEditing;
    if (mobileHud) {
      const hasOpenBtn = Boolean(document.querySelector('#map .web-local-open-control'));
      const hasOverviewBtn = Boolean(document.querySelector('#map .waypoint-overview-switch'));
      const toolboxRight = hasOpenBtn ? 56 : 10;
      const overviewRight = toolboxRight + 46;
      const infoRight = 10 + (hasOpenBtn ? 46 : 0) + 46 + (hasOverviewBtn ? 46 : 0);
      setVariable('--mobile-info-left', '10px');
      setVariable('--mobile-toolbox-right', `${toolboxRight}px`);
      setVariable('--mobile-overview-right', `${overviewRight}px`);
      setVariable('--mobile-info-right', `${infoRight}px`);
      setVariable('--floating-panel-top', 'calc(58px + var(--safe-top))');
      const pinsBar = document.querySelector('#map .leaflet-top.leaflet-right > .pins-switch');
      const overviewBar = document.querySelector('#map .leaflet-top.leaflet-right > .waypoint-overview-switch');
      pinsBar?.classList.remove('joined-left');
      overviewBar?.classList.remove('joined-right');
      return snapshot;
    }
    const infoCompact = document.body.classList.contains('info-compact') && !isEditing;
    const dockedBand = layoutState === 'docked' && !isEditing
      && (infoCompact || Boolean(splits) || Boolean(trackSelector));
    const toolsBottom = snapshot.tools?.bottom || 0;
    const zoomLeft = infoCompact ? 10 : (card ? card.right + 8 : 10);
    const splitWouldMeetZoom = !infoCompact && !dockedBand && splits && zoom && splits.right > zoomLeft - 6;
    const bandBase = toolsBottom > 0 ? toolsBottom : (card?.bottom || 8);
    const splitTop = dockedBand
      ? Math.max(bandBase + 6, 10)
      : Math.max(
        (card?.bottom || 0) + (infoCompact ? 6 : 8),
        snapshot.splitElement?.classList.contains('expanded') && splitWouldMeetZoom
          ? (zoom?.bottom || 0) + 8
          : 0,
        10,
      );
    setVariable('--splits-top', cssPixels(splitTop));
    const trackSelectorTop = splits
      ? splitTop + splits.height + (infoCompact || dockedBand ? 6 : 8)
      : splitTop;
    if ((infoCompact || dockedBand) && zoom) {
      const leftStackBottom = trackSelector
        ? trackSelectorTop + trackSelector.height
        : (splits ? splitTop + splits.height : (dockedBand ? bandBase : (card?.bottom || 8)));
      setVariable('--zoom-top', cssPixels(leftStackBottom + 6));
    }
    const pinsBar = document.querySelector('#map .leaflet-top.leaflet-right > .pins-switch');
    const overviewBar = document.querySelector('#map .leaflet-top.leaflet-right > .waypoint-overview-switch');
    if (pinsBar && overviewBar) {
      const pr = pinsBar.getBoundingClientRect();
      const or = overviewBar.getBoundingClientRect();
      const sameRow = pr.height > 0 && or.height > 0 && Math.abs(pr.top - or.top) <= 2;
      pinsBar.classList.toggle('joined-left', sameRow);
      overviewBar.classList.toggle('joined-right', sameRow);
    }
    setVariable('--floating-panel-top', cssPixels(Math.max(54, toolsBottom + 4)));
    if (!splits || sameNumber(splits.top, splitTop)) return snapshot;
    return {
      ...snapshot,
      splits: {
        ...splits,
        top: splitTop,
        bottom: splitTop + splits.height,
      },
    };
  }

  function finishLayout(snapshot) {
    const refined = refineDependentVariables(snapshot);
    safeRect = measureSafeRect(refined);
    onControlsPlaced?.();
    const signature = currentSignature();
    const fitInitialRoute = initialRoutePending;
    initialRoutePending = false;
    const scheduled = layoutSchedule.status === 'scheduled'
      ? layoutSchedule
      : { refitHome: true, revealFocus: true, animate: false };
    layoutSchedule = { status: 'idle' };
    if (signature === layoutSignature) return;
    layoutSignature = signature;
    const atHome = isCameraAtHome(cameraState);
    if (fitInitialRoute && atHome && bounds?.isValid()) fit();
    else if (!atHome && lastFocus && scheduled.revealFocus) scheduleReveal({ animate: scheduled.animate });
    else if (scheduled.refitHome && atHome && signature !== lastFittedSignature) {
      fit({ animate: scheduled.animate });
    }
  }

  function scheduleRefresh({ refitHome = true, revealFocus = true, animate = false } = {}) {
    if (!revealFocus) cancelScheduledReveal();
    if (layoutSchedule.status === 'scheduled') {
      layoutSchedule = mergeLayoutSchedule(layoutSchedule, { refitHome, revealFocus, animate });
      return;
    }
    const frameId = requestAnimationFrame(() => {
      observeLayoutNodes();
      const firstSnapshot = readLayoutSnapshot();
      const changed = placeControls(firstSnapshot);
      finishLayout(changed ? readLayoutSnapshot() : firstSnapshot);
    });
    layoutSchedule = mergeLayoutSchedule(layoutSchedule, { refitHome, revealFocus, animate }, frameId);
  }

  function settleAndFit() {
    if (layoutSchedule.status === 'scheduled') {
      cancelAnimationFrame(layoutSchedule.frameId);
      layoutSchedule = { status: 'idle' };
    }
    initialRoutePending = false;
    observeLayoutNodes();
    const snap = readLayoutSnapshot();
    placeControls(snap);
    map.invalidateSize({ animate: false, pan: false });
    fitRoute({ animate: false });
    onControlsPlaced?.();
  }

  function syncSafeRect() {
    if (container.clientWidth <= 0 || container.clientHeight <= 0) return;
    const refined = refineDependentVariables(readLayoutSnapshot());
    safeRect = measureSafeRect(refined);
  }

  function clearPendingFitEnd() {
    if (cameraState.status !== 'fitting' || !cameraState.pendingFitEnd) return;
    map.off('moveend', cameraState.pendingFitEnd);
    cameraState = { status: 'fitting', pendingFitEnd: null };
  }

  function clearFocus() {
    lastFocus = null;
    cancelScheduledReveal();
  }

  function fitRoute({ animate = false, maxZoom = 16, duration = 0.35 } = {}) {
    if (!bounds?.isValid()) return;
    initialRoutePending = false;
    clearFocus();
    syncSafeRect();
    clearPendingFitEnd();
    cancelWheelZoom({ settle: true });
    map.stop();
    const width = container.clientWidth;
    const height = container.clientHeight;
    const useAnimate = Boolean(animate) && !prefersReducedMotion();
    const recordHome = () => {
      const center = map.getCenter();
      cameraState = {
        status: 'home',
        homeView: { lat: center.lat, lng: center.lng, zoom: map.getZoom() },
      };
      lastContainerWidth = container.clientWidth;
      lastContainerHeight = container.clientHeight;
      lastFittedSignature = currentSignature();
      layoutSignature = lastFittedSignature;
    };
    let pendingFitEnd = null;
    let startedMove = false;
    const onMoveStart = () => { startedMove = true; };
    if (useAnimate) {
      map.once('movestart', onMoveStart);
      pendingFitEnd = () => {
        recordHome();
      };
      map.once('moveend', pendingFitEnd);
    }
    cameraState = { status: 'fitting', pendingFitEnd };
    const availW = Math.max(0, safeRect.width);
    const availH = Math.max(0, safeRect.height);
    const extraX = availW > 120 ? Math.min(16, (availW - 80) / 4) : 0;
    const extraY = availH > 120 ? Math.min(24, (availH - 80) / 4) : 0;
    const padLeft = safeRect.left + extraX;
    const padTop = safeRect.top + extraY;
    const padRight = (width - safeRect.right) + extraX;
    const padBottom = (height - safeRect.bottom) + extraY;
    try {
      if (typeof map.getBoundsZoom === 'function'
        && typeof map.project === 'function'
        && typeof map.unproject === 'function') {
        const rawZoom = map.getBoundsZoom(bounds, false, [padLeft + padRight, padTop + padBottom]);
        const clamped = Number.isFinite(rawZoom) ? Math.min(maxZoom, rawZoom) : maxZoom;
        // Quantize downward to 0.01 so repeated home fits are bitwise identical regardless of starting zoom.
        const targetZoom = clampMapZoom(Math.floor(clamped * 100) / 100);
        const swPt = map.project(bounds.getSouthWest(), targetZoom);
        const nePt = map.project(bounds.getNorthEast(), targetZoom);
        const offsetX = (padRight - padLeft) / 2;
        const offsetY = (padBottom - padTop) / 2;
        const center = map.unproject(
          [(swPt.x + nePt.x) / 2 + offsetX, (swPt.y + nePt.y) / 2 + offsetY],
          targetZoom,
        );
        map.setView(center, targetZoom, {
          animate: useAnimate,
          duration: useAnimate ? duration : undefined,
          easeLinearity: 0.25,
        });
      } else {
        map.fitBounds(bounds, {
          paddingTopLeft: [padLeft, padTop],
          paddingBottomRight: [padRight, padBottom],
          maxZoom,
          animate: useAnimate,
          duration: useAnimate ? duration : undefined,
          easeLinearity: 0.25,
        });
      }
    } finally {
      if (useAnimate) {
        map.off('movestart', onMoveStart);
        if (!startedMove) {
          clearPendingFitEnd();
          recordHome();
        }
      } else {
        recordHome();
      }
    }
  }

  function fit(options) {
    fitRoute(options);
  }

  function focusBounds(nextBounds, options = {}) {
    if (!nextBounds?.isValid()) return;
    clearFocus();
    syncSafeRect();
    clearPendingFitEnd();
    cancelWheelZoom({ settle: true });
    map.stop?.();
    const width = container.clientWidth;
    const height = container.clientHeight;
    const before = map.getZoom();
    const useAnimate = (options.animate ?? true) && !prefersReducedMotion();
    const duration = options.duration ?? 0.38;
    map.fitBounds(nextBounds, {
      paddingTopLeft: [safeRect.left, safeRect.top],
      paddingBottomRight: [width - safeRect.right, height - safeRect.bottom],
      maxZoom: options.maxZoom ?? 15,
      animate: useAnimate,
      duration: useAnimate ? duration : undefined,
      easeLinearity: 0.25,
    });
    const gain = options.minZoomGain ?? 0;
    if (gain > 0 && map.getZoom() < before + gain) {
      map.setView(nextBounds.getCenter(), Math.min(options.maxZoom ?? 15, before + gain), {
        animate: useAnimate,
        duration: useAnimate ? duration : undefined,
        easeLinearity: 0.25,
      });
    }
    cameraState = { status: 'custom', homeView: null };
  }

  /** @param {boolean} open @param {HTMLElement | null} [popupEl] */
  function popupRect(open, popupEl = null) {
    if (!open) return null;
    const popup = (popupEl instanceof HTMLElement && popupEl.isConnected)
      ? popupEl
      : (map?._popup?.isOpen?.() ? map._popup.getElement?.() : null);
    if (!popup) return null;
    const content = popup.querySelector('.leaflet-popup-content');
    // Both pin cards size themselves: the photo one from its 4:3 frame, the plain one from its own text box,
    // which scrolls internally. Clamping the popup content here cut the facts and the next arrow off the
    // bottom of a portrait card, so the limit stays for text popups that have no card of their own.
    const isPinCard = popup.classList.contains('photo-popup') || popup.classList.contains('place-popup');
    if (content instanceof HTMLElement && !isPinCard) {
      const limit = Math.max(48, safeRect.height - 96);
      content.style.maxHeight = `${Math.round(limit)}px`;
      content.style.overflowY = 'auto';
    }
    return mapRect(popup);
  }

  const FOLLOW_COMFORT_RATIO = 0.55;
  /** @type {FollowState} */
  let followState = { status: 'idle' };

  function isInFollowComfort(at) {
    if (safeRect.width <= 0 || safeRect.height <= 0) return true;
    const insetX = (safeRect.width * (1 - FOLLOW_COMFORT_RATIO)) / 2;
    const insetY = (safeRect.height * (1 - FOLLOW_COMFORT_RATIO)) / 2;
    return at.x >= safeRect.left + insetX
      && at.x <= safeRect.right - insetX
      && at.y >= safeRect.top + insetY
      && at.y <= safeRect.bottom - insetY;
  }

  function stopFollow({ emitMoveEnd = true } = {}) {
    if (followState.status !== 'active') return;
    const prev = followState;
    followState = { status: 'idle' };
    if (prev.frameId) cancelAnimationFrame(prev.frameId);
    if (prev.rawPanActive && emitMoveEnd) {
      map.fire('moveend');
    }
  }

  function isRouteOverview() {
    if (isCameraAtHome(cameraState)) return true;
    if (bounds?.isValid()) {
      const view = map.getBounds();
      if (view?.isValid() && view.contains(bounds)) return true;
    }
    return false;
  }

  function stepFollow(now) {
    if (followState.status !== 'active') return;
    followState.frameId = 0;
    if (!followState.target || isRouteOverview()) {
      stopFollow({ emitMoveEnd: true });
      return;
    }
    const at = map.latLngToContainerPoint(followState.target);
    const centerX = safeRect.left + safeRect.width / 2;
    const centerY = safeRect.top + safeRect.height / 2;
    const dx = at.x - centerX;
    const dy = at.y - centerY;
    const dist = Math.hypot(dx, dy);
    if (dist < 1) {
      if (dist >= 0.25) {
        if (followState.rawPanActive && typeof map._rawPanBy === 'function') {
          map._rawPanBy([dx, dy]);
          map.fire('move');
        } else {
          map.panBy([dx, dy], { animate: false });
        }
      }
      stopFollow({ emitMoveEnd: true });
      return;
    }
    const dt = followState.lastTime ? Math.min(64, Math.max(8, now - followState.lastTime)) : 16;
    followState.lastTime = now;
    const alpha = 1 - Math.exp(-dt / 85);
    const stepAxis = (delta) => {
      if (Math.abs(delta) < 1) return 0;
      const raw = delta * alpha;
      return Math.abs(raw) < 1 ? Math.sign(delta) : Math.round(raw);
    };
    const stepX = stepAxis(dx);
    const stepY = stepAxis(dy);
    if (stepX === 0 && stepY === 0) {
      stopFollow({ emitMoveEnd: true });
      return;
    }
    const size = map.getSize();
    const largeJump = (size.x > 0 && Math.abs(stepX) > size.x) || (size.y > 0 && Math.abs(stepY) > size.y);
    if (largeJump || typeof map._rawPanBy !== 'function') {
      if (followState.rawPanActive) {
        followState.rawPanActive = false;
        map.fire('moveend');
      }
      map.panBy([stepX, stepY], { animate: false });
    } else {
      if (!followState.rawPanActive) {
        followState.rawPanActive = true;
        map.fire('movestart');
      }
      map._rawPanBy([stepX, stepY]);
      map.fire('move');
    }
    if (followState.status === 'active') {
      followState.frameId = requestAnimationFrame(stepFollow);
    }
  }

  function revealPoint(latlng, options = {}) {
    if (!latlng) {
      if (options.follow) stopFollow();
      return;
    }
    if (options.follow) {
      if (isRouteOverview()) {
        stopFollow({ emitMoveEnd: true });
        return;
      }
      const at = map.latLngToContainerPoint(latlng);
      if (followState.status === 'idle' && isInFollowComfort(at)) {
        if (options.remember !== false) {
          lastFocus = { latlng: storedLatLng(latlng), options: { popup: Boolean(options.popup), animate: false } };
        }
        return;
      }
      if (prefersReducedMotion()) {
        stopFollow({ emitMoveEnd: true });
        const centerX = safeRect.left + safeRect.width / 2;
        const centerY = safeRect.top + safeRect.height / 2;
        const dx = at.x - centerX;
        const dy = at.y - centerY;
        if (Math.hypot(dx, dy) >= 1) map.panBy([dx, dy], { animate: false });
      } else if (followState.status === 'active') {
        followState.target = latlng;
        if (!followState.frameId) {
          followState.lastTime = 0;
          followState.frameId = requestAnimationFrame(stepFollow);
        }
      } else {
        followState = {
          status: 'active',
          frameId: requestAnimationFrame(stepFollow),
          target: latlng,
          lastTime: 0,
          rawPanActive: false,
        };
      }
      if (options.remember !== false) {
        lastFocus = { latlng: storedLatLng(latlng), options: { popup: Boolean(options.popup), animate: false } };
      }
      return;
    }
    const at = map.latLngToContainerPoint(latlng);
    const focus = unionRects([pointRect(at.x, at.y, 34), options.popup ? popupRect(true, options.popupEl) : null]);
    const offset = revealOffset(focus, safeRect);
    if (offset.needed) map.panBy([-offset.x, -offset.y], { animate: options.animate ?? false });
    if (options.remember !== false) {
      lastFocus = { latlng: storedLatLng(latlng), options: { popup: Boolean(options.popup), animate: false } };
    }
  }

  function focusSelection(latlng, options = {}) {
    if (!latlng) return;
    cancelScheduledReveal();
    syncSafeRect();
    clearPendingFitEnd();
    cancelWheelZoom({ settle: true });
    map.stop?.();
    const at = map.latLngToContainerPoint(latlng);
    const focus = unionRects([pointRect(at.x, at.y, 38), options.popup ? popupRect(true, options.popupEl) : null]);
    const offset = options.gentle ? revealOffset(focus, safeRect) : focusOffset(focus, safeRect);
    const useAnimate = (options.animate ?? true) && !prefersReducedMotion();
    if (offset.needed) {
      map.panBy([-offset.x, -offset.y], {
        animate: useAnimate,
        duration: useAnimate ? (options.duration ?? 0.35) : undefined,
        easeLinearity: 0.25,
      });
    }
    cameraState = { status: 'custom', homeView: null };
    lastFocus = {
      latlng: storedLatLng(latlng),
      options: { popup: Boolean(options.popup), gentle: Boolean(options.gentle), animate: false },
    };
  }

  /** Centers a geographic coordinate inside the unobstructed safe rectangle in a single move. */
  function focusCoordinate(latlng, { minZoom = 14, animate = true, duration = 0.35 } = {}) {
    if (!latlng) return;
    cancelScheduledReveal();
    syncSafeRect();
    clearPendingFitEnd();
    cancelWheelZoom({ settle: true });
    map.stop?.();
    const targetZoom = clampMapZoom(Math.max(map.getZoom(), minZoom));
    const useAnimate = Boolean(animate) && !prefersReducedMotion();
    let targetCenter = latlng;
    if (typeof map.project === 'function' && typeof map.unproject === 'function') {
      const size = map.getSize();
      const safeCenterX = safeRect.left + safeRect.width / 2;
      const safeCenterY = safeRect.top + safeRect.height / 2;
      const offsetX = safeCenterX - size.x / 2;
      const offsetY = safeCenterY - size.y / 2;
      const projected = map.project(latlng, targetZoom);
      targetCenter = map.unproject([projected.x - offsetX, projected.y - offsetY], targetZoom);
    }
    map.setView(targetCenter, targetZoom, {
      animate: useAnimate,
      duration: useAnimate ? duration : undefined,
      easeLinearity: 0.25,
    });
    cameraState = { status: 'custom', homeView: null };
    lastFocus = {
      latlng: storedLatLng(latlng),
      options: { popup: false, gentle: false, animate: false },
    };
  }

  let panVectorFrame = 0;
  let cachedRenderers = [];
  let renderersDirty = true;

  function invalidateRendererCache() {
    renderersDirty = true;
  }

  function needsVectorBufferRefresh(renderer) {
    const vectorBounds = renderer?._bounds;
    if (!vectorBounds?.min || !vectorBounds?.max || map._animatingZoom || map._wheelZooming) return false;
    if (!Number.isFinite(vectorBounds.min.x) || !Number.isFinite(vectorBounds.max.x)) return false;
    const size = map.getSize();
    if (size.x <= 0 || size.y <= 0) return false;
    const topLeft = map.containerPointToLayerPoint([0, 0]);
    const pad = Number(renderer.options?.padding) || 0;
    const marginX = Math.min(36, size.x * pad * 0.12);
    const marginY = Math.min(36, size.y * pad * 0.12);
    return topLeft.x < vectorBounds.min.x + marginX
      || topLeft.y < vectorBounds.min.y + marginY
      || topLeft.x + size.x > vectorBounds.max.x - marginX
      || topLeft.y + size.y > vectorBounds.max.y - marginY;
  }

  function collectActiveRenderers() {
    if (!renderersDirty) return cachedRenderers;
    renderersDirty = false;
    const seen = new Set();
    const list = [];
    const add = (candidate) => {
      if (!candidate || seen.has(candidate)) return;
      if (typeof candidate._update !== 'function') return;
      if (typeof candidate._updatePaths !== 'function'
        && !(candidate._bounds?.min && candidate._bounds?.max)) {
        return;
      }
      seen.add(candidate);
      list.push(candidate);
    };
    add(map.options?.renderer);
    if (typeof map.eachLayer === 'function') {
      map.eachLayer((layer) => add(layer));
    }
    cachedRenderers = list;
    return list;
  }

  map.on('layeradd', invalidateRendererCache);
  map.on('layerremove', invalidateRendererCache);
  map.on('viewprereset', () => cancelWheelZoom({ settle: false, keepDragging: true }));
  map.on('zoomanim', () => cancelWheelZoom({ settle: false, keepDragging: true }));
  map.on('movestart', () => {
    if (!startingWheelZoom && wheelState.active) {
      cancelWheelZoom({ settle: true, keepDragging: true });
    }
  });
  map.on('dragstart', () => {
    cancelWheelZoom({ settle: true, keepDragging: true });
    stopFollow({ emitMoveEnd: false });
    document.body.classList.add('is-map-dragging');
  });
  map.on('dragend', () => {
    // Keep is-map-dragging active through inertia glide until moveend; drop immediately if no inertia runs.
    if (!map._panAnim?._inProgress && !map._animatingZoom && !map._wheelZooming) {
      document.body.classList.remove('is-map-dragging');
    }
  });
  map.on('zoomstart', () => {
    if (!startingWheelZoom && wheelState.active) {
      cancelWheelZoom({ settle: false, keepDragging: true });
    }
    stopFollow({ emitMoveEnd: false });
    if (!startingWheelZoom) {
      document.body.classList.add('is-map-dragging');
    }
  });
  map.on('zoomend', clearDraggingClassIfIdle);
  map.on('popupclose', () => {
    if (lastFocus?.options?.popup) clearFocus();
  });
  map.on('move', () => {
    if (map._animatingZoom || map._wheelZooming) return;
    const renderers = collectActiveRenderers();
    if (renderers.length === 0) return;
    if (panVectorFrame || !renderers.some((renderer) => needsVectorBufferRefresh(renderer))) return;
    panVectorFrame = requestAnimationFrame(() => {
      panVectorFrame = 0;
      const stale = collectActiveRenderers().filter((renderer) => needsVectorBufferRefresh(renderer));
      if (stale.length === 0) return;
      map.fire('vectorbufferrefresh');
      for (const renderer of stale) renderer._update();
    });
  });
  map.on('moveend', () => {
    clearDraggingClassIfIdle();
    if (isCameraFitting(cameraState) || initialRoutePending) return;
    const sizeChanged = container.clientWidth !== lastContainerWidth
      || container.clientHeight !== lastContainerHeight;
    if (sizeChanged) {
      lastContainerWidth = container.clientWidth;
      lastContainerHeight = container.clientHeight;
      if (isCameraAtHome(cameraState)) scheduleRefresh({ refitHome: true });
      return;
    }
    cameraState = syncCameraAfterMove(cameraState, {
      lat: map.getCenter().lat,
      lng: map.getCenter().lng,
      zoom: map.getZoom(),
    });
  });
  map.on('resize', () => {
    lastContainerWidth = container.clientWidth;
    lastContainerHeight = container.clientHeight;
    scheduleRefresh({ refitHome: true });
    if (!isCameraAtHome(cameraState)) scheduleReveal();
  });

  return {
    map,
    setRoute(nextBounds) {
      bounds = nextBounds;
      initialRoutePending = Boolean(nextBounds?.isValid());
    },
    fit,
    fitRoute,
    settleAndFit,
    focusBounds,
    focusSelection,
    focusCoordinate,
    revealPoint,
    zoomBy(delta) {
      startOrAccumulateZoom(delta, null);
    },
    observeControls() {
      observer = new ResizeObserver((entries) => {
        const containerResized = entries.some((entry) => entry.target === container);
        const toolboxOnly = entries.length > 0
          && entries.every((entry) => entry.target.id === 'toolbox-panel');
        if (containerResized) {
          map.invalidateSize({ animate: false, pan: false });
        }
        scheduleRefresh({ refitHome: containerResized, revealFocus: !toolboxOnly });
      });
      observeLayoutNodes();
      const firstSnap = readLayoutSnapshot();
      const changed = placeControls(firstSnap);
      const refined = refineDependentVariables(changed ? readLayoutSnapshot() : firstSnap);
      safeRect = measureSafeRect(refined);
      onControlsPlaced?.();
      layoutSignature = currentSignature();
      addEventListener('resize', () => scheduleRefresh({ refitHome: true }));
      scheduleRefresh({ refitHome: true });
    },
    refreshControls({ refitHome = true, revealFocus = true, animate = false } = {}) {
      scheduleRefresh({ refitHome, revealFocus, animate });
    },
    safeRect: () => ({ ...safeRect }),
    layoutState: () => layoutState,
    isHome: () => isCameraAtHome(cameraState),
    focusState: () => lastFocus ? {
      latlng: [lastFocus.latlng.lat, lastFocus.latlng.lng],
      popup: lastFocus.options.popup,
    } : null,
  };
}
