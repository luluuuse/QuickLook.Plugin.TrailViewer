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

  let fineWheel = false;
  let fineTimer = 0;
  const wheelStep = (fine) => {
    map.options.zoomSnap = fine ? 0.5 : 1;
    map.options.wheelPxPerZoomLevel = fine ? 120 : 60;
  };
  container.addEventListener('wheel', (event) => {
    if (event.altKey !== fineWheel) {
      fineWheel = event.altKey;
      wheelStep(fineWheel);
      const wheel = map.scrollWheelZoom;
      if (wheel) {
        clearTimeout(wheel._timer);
        wheel._timer = null;
        wheel._startTime = null;
        wheel._delta = 0;
      }
    }
    clearTimeout(fineTimer);
    fineTimer = setTimeout(() => {
      fineWheel = false;
      wheelStep(false);
    }, 300);
  }, { capture: true });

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
    if (!root || typeof root.getPropertyValue !== 'function') return;
    if (root.getPropertyValue(name) !== value) root.setProperty(name, value);
  }

  /**
   * The three states are content-driven. Inline keeps the original top band; wrapped lets the
   * right-hand switches use two rows while zoom stays beside the card; docked gives zoom and tools
   * their own band below the card.
   */
  function placeControls(snapshot) {
    const card = snapshot.info;
    const splits = snapshot.splits;
    const zoom = snapshot.zoom;
    if (!zoom) return;
    const zoomWidth = zoom?.width || 30;
    const row = controlWidths(snapshot.toolChildren);
    const infoCompact = document.body.classList.contains('info-compact')
      && !document.body.classList.contains('is-editing');
    // The zoom/locate column belongs to the summary card normally, and tucks beneath #splits in compact mode.
    const zoomLeft = infoCompact ? 10 : (card ? card.right + 8 : 10);
    const zoomRight = infoCompact ? (card ? card.right + 8 : 10) : (zoomLeft + zoomWidth);
    const inlineRoom = innerWidth - zoomRight - 22;
    const inline = !snapshot.tools || row.total <= inlineRoom;
    // A wrapped tool bar needs enough room for at least the compact waypoint group and language chip.
    // Below that the controls belong in the measured docked band rather than stacking one per row.
    const minWrapped = Math.max(168, row.widest + 12);
    const wrappedRoom = Math.max(0, innerWidth - zoomRight - 22);
    const wrapped = !inline && wrappedRoom >= minWrapped && innerWidth > 419;
    const next = inline ? 'inline' : wrapped ? 'wrapped' : 'docked';
    const splitWouldMeetZoom = !infoCompact && splits && zoom
      && splits.right > zoomLeft - 6;
    const splitTop = Math.max(
      (card?.bottom || 0) + (infoCompact ? 6 : 8),
      snapshot.splitElement?.classList.contains('expanded') && splitWouldMeetZoom
        ? (zoom?.bottom || 0) + 8
        : 0,
      10,
    );
    setVariable('--splits-top', cssPixels(splitTop || 10));
    const splitsHeight = splits ? splits.height : 0;
    const trackSelectorTop = splitsHeight > 0
      ? splitTop + splitsHeight + (infoCompact ? 6 : 8)
      : splitTop;

    const layoutClass = `layout-${next}`;
    if (next !== layoutState || !document.body.classList.contains(layoutClass)) {
      layoutState = next;
      document.body.classList.remove(...LAYOUT_CLASSES);
      document.body.classList.add(layoutClass);
      document.body.classList.toggle('stepped', layoutState === 'docked');
    }

    if (infoCompact) {
      const trackSelectorHeight = snapshot.trackSelector ? snapshot.trackSelector.height : 0;
      const leftStackBottom = trackSelectorHeight > 0
        ? trackSelectorTop + trackSelectorHeight
        : (splitsHeight > 0 ? splitTop + splitsHeight : (card?.bottom || 8));
      const underSplitsTop = leftStackBottom + 6;
      setVariable('--zoom-left', '10px');
      setVariable('--zoom-top', cssPixels(underSplitsTop));
      setVariable('--tools-left', 'auto');
      setVariable('--tools-right', '0px');
      setVariable('--tools-top', layoutState === 'docked' ? cssPixels((card?.bottom || 8) + 6) : '0px');
      setVariable('--tools-max-width', cssPixels(layoutState === 'wrapped'
        ? Math.max(minWrapped, wrappedRoom)
        : Math.max(120, innerWidth - 20)));
    } else if (layoutState === 'docked') {
      const cardBottom = card?.bottom || 8;
      const toolsRoom = Math.max(0, innerWidth - zoomWidth - 32);
      const toolsBelowZoom = toolsRoom < minWrapped;
      setVariable('--zoom-left', '0px');
      setVariable('--zoom-top', cssPixels(cardBottom));
      setVariable('--tools-left', 'auto');
      setVariable('--tools-right', '0px');
      setVariable('--tools-top', cssPixels(cardBottom + (toolsBelowZoom ? (zoom?.height || 0) + 6 : 0)));
      setVariable('--tools-max-width', cssPixels(toolsBelowZoom ? innerWidth - 20 : toolsRoom));
    } else {
      setVariable('--zoom-left', cssPixels(zoomLeft));
      setVariable('--zoom-top', '0px');
      setVariable('--tools-left', 'auto');
      setVariable('--tools-right', '0px');
      setVariable('--tools-top', '0px');
      setVariable('--tools-max-width', cssPixels(layoutState === 'wrapped'
        ? Math.max(minWrapped, wrappedRoom)
        : Math.max(120, innerWidth - 20)));
    }

    if (document.body.classList.contains('is-editing')) {
      const editorTopbar = document.getElementById('editor-topbar');
      const topbarRect = editorTopbar && !editorTopbar.hidden ? editorTopbar.getBoundingClientRect() : null;
      if (topbarRect && topbarRect.width > 0) {
        if (topbarRect.left < 10 + zoomWidth + 8) {
          setVariable('--zoom-left', '10px');
          setVariable('--zoom-top', cssPixels(Math.ceil(topbarRect.bottom)));
        } else {
          setVariable('--zoom-left', '10px');
          setVariable('--zoom-top', '0px');
        }
        if (row.total > 0) {
          const toolsLeftEdge = innerWidth - row.total - 10;
          if (topbarRect.right + 8 > toolsLeftEdge) {
            setVariable('--tools-top', cssPixels(Math.max(0, Math.ceil(topbarRect.bottom))));
            setVariable('--tools-left', 'auto');
            setVariable('--tools-right', '0px');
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
    setVariable('--editor-rail-top', cssPixels(editorRailTop));
  }

  function prefersReducedMotion() {
    return typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function measureSafeRect(snapshot) {
    const width = snapshot.width;
    const height = snapshot.height;
    // Top-left floating panels (#info, #splits, zoom/locate) sit in the corner and should not
    // push the entire top safe boundary down across the full width of the map.
    const topBoxes = [
      snapshot.tools,
      snapshot.exportPanel,
      snapshot.toolbox,
      snapshot.editorTopbar,
    ].filter(Boolean);
    let top = topBoxes.reduce((largest, rect) => Math.max(largest, rect.bottom), 0);

    const bottomBoxes = [
      snapshot.profile,
      snapshot.scale,
      snapshot.attribution,
    ].filter(Boolean);
    let bottom = bottomBoxes.reduce((smallest, rect) => Math.min(smallest, rect.top), height);
    let right = 0;

    const overview = snapshot.overview;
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
    const infoCompact = document.body.classList.contains('info-compact')
      && !document.body.classList.contains('is-editing');
    const zoomLeft = infoCompact ? 10 : (card ? card.right + 8 : 10);
    const splitWouldMeetZoom = !infoCompact && splits && zoom && splits.right > zoomLeft - 6;
    const splitTop = Math.max(
      (card?.bottom || 0) + (infoCompact ? 6 : 8),
      snapshot.splitElement?.classList.contains('expanded') && splitWouldMeetZoom
        ? (zoom?.bottom || 0) + 8
        : 0,
      10,
    );
    setVariable('--splits-top', cssPixels(splitTop));
    const trackSelectorTop = splits
      ? splitTop + splits.height + (infoCompact ? 6 : 8)
      : splitTop;
    if (infoCompact && zoom) {
      const leftStackBottom = trackSelector
        ? trackSelectorTop + trackSelector.height
        : (splits ? splitTop + splits.height : (card?.bottom || 8));
      setVariable('--zoom-top', cssPixels(leftStackBottom + 6));
    }
    const toolsBottom = snapshot.tools?.bottom || 0;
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
      placeControls(readLayoutSnapshot());
      finishLayout(readLayoutSnapshot());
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
    placeControls(readLayoutSnapshot());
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
    try {
      map.fitBounds(bounds, {
        paddingTopLeft: [safeRect.left, safeRect.top],
        paddingBottomRight: [width - safeRect.right, height - safeRect.bottom],
        maxZoom,
        animate: useAnimate,
        duration: useAnimate ? duration : undefined,
        easeLinearity: 0.25,
      });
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

  let panVectorFrame = 0;
  function needsVectorBufferRefresh(renderer) {
    const vectorBounds = renderer?._bounds;
    if (!vectorBounds?.min || !vectorBounds?.max || map._animatingZoom) return false;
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
    const seen = new Set();
    const list = [];
    const add = (candidate) => {
      if (!candidate || seen.has(candidate)) return;
      if (typeof candidate._update !== 'function') return;
      const b = candidate._bounds;
      if (!b?.min || !b?.max || !Number.isFinite(b.min.x) || !Number.isFinite(b.max.x)) return;
      seen.add(candidate);
      list.push(candidate);
    };
    add(map.options?.renderer);
    if (typeof map.eachLayer === 'function') {
      map.eachLayer((layer) => add(layer));
    }
    return list;
  }

  map.on('dragstart', () => {
    stopFollow({ emitMoveEnd: false });
    document.body.classList.add('is-map-dragging');
  });
  map.on('dragend', () => document.body.classList.remove('is-map-dragging'));
  map.on('zoomstart', () => stopFollow({ emitMoveEnd: false }));
  map.on('popupclose', () => {
    if (lastFocus?.options?.popup) clearFocus();
  });
  map.on('move', () => {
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
    document.body.classList.remove('is-map-dragging');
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
    revealPoint,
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
      placeControls(readLayoutSnapshot());
      const refined = refineDependentVariables(readLayoutSnapshot());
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
