// Zero-DOM-invasion macOS-style overlay scrollbars + stepless smooth mouse-wheel scrolling.
// Keeps native layout width at 0px, supports mouse always-show vs trackpad auto-hide,
// edge-proximity expand with rail reveal, small-container thumb ratio clamping,
// and viewport-bottom-sticky horizontal scrollbars.

const EDGE_PROXIMITY_PX = 16;
const TRACKPAD_HIDE_MS = 1100;
const SMALL_TRACK_THRESHOLD_PX = 360;
const SMALL_MIN_THUMB_PX = 28;
const LARGE_MIN_THUMB_PX = 32;
const SMALL_MAX_RATIO = 0.65;
const LARGE_MAX_RATIO = 0.85;
const SMOOTH_LAMBDA = 15;

/**
 * Pure thumb geometry calculation for overlay scrollbars.
 * Clamps small-container thumbs to [28px, 65% of track] and large-container thumbs to [32px, 85%].
 * @param {{ contentSize: number, viewSize: number, trackLength: number, scrollOffset: number }} params
 * @returns {{ scrollable: boolean, thumbLength: number, thumbOffset: number }}
 */
export function computeOverlayThumbMetrics({ contentSize, viewSize, trackLength, scrollOffset }) {
  if (!Number.isFinite(contentSize) || !Number.isFinite(viewSize) || !Number.isFinite(trackLength)) {
    return { scrollable: false, thumbLength: 0, thumbOffset: 0 };
  }
  if (contentSize <= viewSize + 2 || viewSize <= 0 || trackLength <= 8) {
    return { scrollable: false, thumbLength: 0, thumbOffset: 0 };
  }
  const isSmall = trackLength <= SMALL_TRACK_THRESHOLD_PX;
  const minLen = isSmall ? SMALL_MIN_THUMB_PX : LARGE_MIN_THUMB_PX;
  const maxLen = Math.max(minLen, Math.round(trackLength * (isSmall ? SMALL_MAX_RATIO : LARGE_MAX_RATIO)));
  const rawLen = Math.round((viewSize / contentSize) * trackLength);
  const thumbLength = Math.max(minLen, Math.min(maxLen, rawLen));
  const maxScroll = Math.max(1, contentSize - viewSize);
  const offset = Number(scrollOffset) || 0;
  const maxOffset = Math.max(0, trackLength - thumbLength);
  let thumbOffset;
  if (offset <= 0.5) {
    thumbOffset = 0;
  } else if (offset >= maxScroll - 0.5) {
    thumbOffset = maxOffset;
  } else {
    const ratio = Math.max(0, Math.min(1, offset / maxScroll));
    thumbOffset = Math.round(ratio * maxOffset);
  }
  return {
    scrollable: true,
    thumbLength,
    thumbOffset,
  };
}

/**
 * Heuristic classification of wheel input into trackpad (native smooth) vs stepped mouse wheel.
 * @param {{ deltaY: number, deltaX: number, deltaMode: number }} evt
 * @returns {'trackpad' | 'mouse' | 'unknown'}
 */
export function classifyWheelInput({ deltaY, deltaX, deltaMode }) {
  const absY = Math.abs(Number(deltaY) || 0);
  const absX = Math.abs(Number(deltaX) || 0);
  if (deltaMode === 1 || deltaMode === 2) return 'mouse';
  if (deltaMode === 0) {
    if (absX > 0 || (absY > 0 && absY < 48)) return 'trackpad';
    if (absY >= 48 && absX === 0) return 'mouse';
  }
  return 'unknown';
}

/**
 * Single exponential-damping step for stepless smooth scrolling.
 * @param {number} current
 * @param {number} target
 * @param {number} dtSeconds
 * @returns {{ value: number, done: boolean }}
 */
export function stepSmoothScroll(current, target, dtSeconds) {
  const diff = target - current;
  if (Math.abs(diff) <= 0.5) {
    return { value: target, done: true };
  }
  const dt = Math.max(0.001, Math.min(0.05, Number(dtSeconds) || 0.016));
  const factor = 1 - Math.exp(-dt * SMOOTH_LAMBDA);
  const next = current + diff * factor;
  if (Math.abs(target - next) <= 0.5) {
    return { value: target, done: true };
  }
  return { value: next, done: false };
}

/**
 * @typedef {{
 *   el: HTMLElement,
 *   yTrack: HTMLDivElement,
 *   yThumb: HTMLDivElement,
 *   xTrack: HTMLDivElement,
 *   xThumb: HTMLDivElement,
 *   hideTimer: ReturnType<typeof setTimeout> | null,
 *   smooth: { currentY: number, currentX: number, targetY: number, targetX: number, rafId: number, lastTs: number } | null,
 * }} OverlayScrollEntry
 */

/**
 * Check whether an element is an eligible UI scroll container (excludes map canvases and native selects).
 * @param {EventTarget | null} node
 * @returns {node is HTMLElement}
 */
function isScrollableElement(node) {
  if (!(node instanceof HTMLElement)) return false;
  const tag = node.tagName;
  if (tag === 'HTML' || tag === 'BODY' || tag === 'SELECT' || tag === 'TEXTAREA') return false;
  if (node.id === 'map' || node.id === 'map-3d' || node.dataset.osb === 'none' || node.classList.contains('osb-track') || node.classList.contains('osb-layer')) {
    return false;
  }
  const style = window.getComputedStyle(node);
  const oy = style.overflowY;
  const ox = style.overflowX;
  const allowsY = oy === 'auto' || oy === 'scroll';
  const allowsX = ox === 'auto' || ox === 'scroll';
  if (!allowsY && !allowsX) return false;
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  return (allowsY && node.scrollHeight > node.clientHeight + 2)
    || (allowsX && node.scrollWidth > node.clientWidth + 2);
}

/**
 * Walk ancestors from an event target to find the nearest scrollable container on the requested axis.
 * @param {EventTarget | null} start
 * @param {'y' | 'x'} axis
 * @param {number} delta
 * @returns {HTMLElement | null}
 */
function findScrollTarget(start, axis, delta) {
  let cur = start instanceof Element ? start : null;
  while (cur && cur instanceof HTMLElement) {
    if (cur.id === 'map' || cur.id === 'map-3d') return null;
    if (isScrollableElement(cur)) {
      const style = window.getComputedStyle(cur);
      if (axis === 'y' && (style.overflowY === 'auto' || style.overflowY === 'scroll')) {
        const maxY = cur.scrollHeight - cur.clientHeight;
        if (maxY > 1) {
          const atTop = cur.scrollTop <= 0.5 && delta < 0;
          const atBottom = cur.scrollTop >= maxY - 0.5 && delta > 0;
          if (!atTop && !atBottom) return cur;
        }
      } else if (axis === 'x' && (style.overflowX === 'auto' || style.overflowX === 'scroll')) {
        const maxX = cur.scrollWidth - cur.clientWidth;
        if (maxX > 1) {
          const atLeft = cur.scrollLeft <= 0.5 && delta < 0;
          const atRight = cur.scrollLeft >= maxX - 0.5 && delta > 0;
          if (!atLeft && !atRight) return cur;
        }
      }
    }
    cur = cur.parentElement;
  }
  return null;
}

/**
 * Install the global overlay scrollbar & stepless smooth-scroll controller on `document.body`.
 * Safe to call once at viewer startup.
 */
export function installOverlayScrollbars() {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { refresh() {}, destroy() {} };
  }

  const isMac = /Mac|iPhone|iPad/i.test(globalThis.navigator?.platform || globalThis.navigator?.userAgent || '');
  const finePointer = Boolean(window.matchMedia && window.matchMedia('(pointer: fine)').matches);
  let trackpadMode = isMac || !finePointer;

  const layer = document.createElement('div');
  layer.className = 'osb-layer';
  layer.setAttribute('aria-hidden', 'true');
  document.body.append(layer);

  /** @type {Map<HTMLElement, OverlayScrollEntry>} */
  const entries = new Map();
  /** @type {{ entry: OverlayScrollEntry, axis: 'y' | 'x', startCoord: number, startScroll: number } | null} */
  let dragState = null;
  let syncRafId = 0;
  let moveRafId = 0;
  let lastMouseX = -1;
  let lastMouseY = -1;
  let scanTimer = /** @type {ReturnType<typeof setTimeout> | null} */ (null);
  /** @type {Set<HTMLElement> | null} */
  let pendingScanRoots = null;
  let pendingFullScan = false;
  /** @type {Map<HTMLElement, DOMRect>} */
  const cachedRects = new Map();

  /** @param {'y' | 'x'} axis */
  function createTrack(axis) {
    const track = document.createElement('div');
    track.className = `osb-track osb-${axis}`;
    const rail = document.createElement('div');
    rail.className = 'osb-rail';
    const thumb = document.createElement('div');
    thumb.className = 'osb-thumb';
    track.append(rail, thumb);
    layer.append(track);
    return { track, thumb };
  }

  /** @param {OverlayScrollEntry} entry */
  function cancelSmooth(entry) {
    if (entry.smooth) {
      cancelAnimationFrame(entry.smooth.rafId);
      entry.smooth = null;
    }
  }

  /** @param {OverlayScrollEntry} entry */
  function removeEntry(entry) {
    cancelSmooth(entry);
    if (entry.hideTimer) clearTimeout(entry.hideTimer);
    entry.yTrack.remove();
    entry.xTrack.remove();
    cachedRects.delete(entry.el);
    entries.delete(entry.el);
  }

  /** @param {OverlayScrollEntry} entry */
  function pulseEntry(entry) {
    entry.yTrack.classList.add('is-visible');
    entry.xTrack.classList.add('is-visible');
    if (entry.hideTimer) clearTimeout(entry.hideTimer);
    if (trackpadMode) {
      entry.hideTimer = setTimeout(() => {
        if (dragState?.entry !== entry) {
          entry.yTrack.classList.remove('is-visible');
          entry.xTrack.classList.remove('is-visible');
        }
      }, TRACKPAD_HIDE_MS);
    }
  }

  function hasVisibleModalOverlay() {
    const modals = document.querySelectorAll('.recap-backdrop, .cmd-palette-backdrop, .photo-modal, .photo-viewer');
    for (const m of modals) {
      if (!(m instanceof HTMLElement) || m.hidden) continue;
      const st = window.getComputedStyle(m);
      if (st.display !== 'none' && st.visibility !== 'hidden' && Number(st.opacity) > 0) {
        return true;
      }
    }
    return false;
  }

  /**
   * Check whether a visible container is currently occluded by a higher-z-index modal/backdrop
   * (so lower-layer scrollbars never bleed through full-screen overlays like Annual Recap or Command Palette).
   * @param {HTMLElement} el
   * @param {number} visLeft
   * @param {number} visTop
   * @param {number} visRight
   * @param {number} visBottom
   */
  function isOccludedByHigherLayer(el, visLeft, visTop, visRight, visBottom) {
    if (typeof document.elementFromPoint !== 'function') return false;
    if (!hasVisibleModalOverlay()) return false;
    const pts = [
      [(visLeft + visRight) * 0.5, (visTop + visBottom) * 0.5],
      [Math.max(visLeft + 4, visRight - 20), Math.min(visBottom - 4, visTop + 20)],
    ];
    for (const [x, y] of pts) {
      const hit = document.elementFromPoint(x, y);
      if (!hit) continue;
      if (hit === el || el.contains(hit) || hit.closest('.osb-layer')) return false;
    }
    return true;
  }

  /** @param {OverlayScrollEntry} entry */
  function syncEntry(entry) {
    const el = entry.el;
    if (!el.isConnected) {
      removeEntry(entry);
      return;
    }
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
      entry.yTrack.classList.remove('is-scrollable', 'is-visible', 'is-edge');
      entry.xTrack.classList.remove('is-scrollable', 'is-visible', 'is-edge');
      return;
    }
    const rect = el.getBoundingClientRect();
    cachedRects.set(el, rect);
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let visLeft = Math.max(0, rect.left);
    let visTop = Math.max(0, rect.top);
    let visRight = Math.min(vw, rect.right);
    let visBottom = Math.min(vh, rect.bottom);
    let ancestor = el.parentElement;
    while (ancestor && ancestor !== document.body && ancestor !== document.documentElement) {
      const aStyle = window.getComputedStyle(ancestor);
      const clipsY = aStyle.overflowY === 'hidden' || aStyle.overflowY === 'auto' || aStyle.overflowY === 'scroll' || aStyle.overflowY === 'clip';
      const clipsX = aStyle.overflowX === 'hidden' || aStyle.overflowX === 'auto' || aStyle.overflowX === 'scroll' || aStyle.overflowX === 'clip';
      if (clipsY || clipsX) {
        const aRect = ancestor.getBoundingClientRect();
        if (clipsX) {
          visLeft = Math.max(visLeft, aRect.left);
          visRight = Math.min(visRight, aRect.right);
        }
        if (clipsY) {
          visTop = Math.max(visTop, aRect.top);
          visBottom = Math.min(visBottom, aRect.bottom);
        }
      }
      ancestor = ancestor.parentElement;
    }
    const visW = visRight - visLeft;
    const visH = visBottom - visTop;

    if (visW <= 16 || visH <= 16 || isOccludedByHigherLayer(el, visLeft, visTop, visRight, visBottom)) {
      entry.yTrack.classList.remove('is-scrollable', 'is-visible', 'is-edge');
      entry.xTrack.classList.remove('is-scrollable', 'is-visible', 'is-edge');
      return;
    }

    const allowsY = style.overflowY === 'auto' || style.overflowY === 'scroll';
    const allowsX = style.overflowX === 'auto' || style.overflowX === 'scroll';
    const yLenRaw = Math.max(0, visH - (allowsX && el.scrollWidth > el.clientWidth + 1 ? 16 : 4));
    const xLenRaw = Math.max(0, visW - (allowsY && el.scrollHeight > el.clientHeight + 1 ? 16 : 4));

    const yMetrics = allowsY
      ? computeOverlayThumbMetrics({
        contentSize: el.scrollHeight,
        viewSize: el.clientHeight,
        trackLength: yLenRaw,
        scrollOffset: el.scrollTop,
      })
      : { scrollable: false, thumbLength: 0, thumbOffset: 0 };

    const xMetrics = allowsX
      ? computeOverlayThumbMetrics({
        contentSize: el.scrollWidth,
        viewSize: el.clientWidth,
        trackLength: xLenRaw,
        scrollOffset: el.scrollLeft,
      })
      : { scrollable: false, thumbLength: 0, thumbOffset: 0 };

    entry.yTrack.classList.toggle('is-scrollable', yMetrics.scrollable);
    entry.xTrack.classList.toggle('is-scrollable', xMetrics.scrollable);

    if (yMetrics.scrollable) {
      entry.yTrack.style.top = `${Math.round(visTop + 2)}px`;
      entry.yTrack.style.left = `${Math.round(visRight - 13)}px`;
      entry.yTrack.style.height = `${Math.round(yLenRaw)}px`;
      entry.yThumb.style.height = `${yMetrics.thumbLength}px`;
      entry.yThumb.style.transform = `translateY(${yMetrics.thumbOffset}px)`;
    }
    if (xMetrics.scrollable) {
      // Horizontal scrollbar always sticks to the bottom of the visible viewport slice
      entry.xTrack.style.top = `${Math.round(visBottom - 13)}px`;
      entry.xTrack.style.left = `${Math.round(visLeft + 2)}px`;
      entry.xTrack.style.width = `${Math.round(xLenRaw)}px`;
      entry.xThumb.style.width = `${xMetrics.thumbLength}px`;
      entry.xThumb.style.transform = `translateX(${xMetrics.thumbOffset}px)`;
    }

    if (!trackpadMode) {
      entry.yTrack.classList.toggle('is-visible', yMetrics.scrollable);
      entry.xTrack.classList.toggle('is-visible', xMetrics.scrollable);
    }
  }

  /** @param {HTMLElement} el */
  function ensureEntry(el) {
    const existing = entries.get(el);
    if (existing) return existing;
    const y = createTrack('y');
    const x = createTrack('x');
    /** @type {OverlayScrollEntry} */
    const entry = {
      el,
      yTrack: y.track,
      yThumb: y.thumb,
      xTrack: x.track,
      xThumb: x.thumb,
      hideTimer: null,
      smooth: null,
    };

    /** @param {'y' | 'x'} axis @param {HTMLDivElement} track @param {HTMLDivElement} thumb */
    const bindTrack = (axis, track, thumb) => {
      thumb.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        cancelSmooth(entry);
        dragState = {
          entry,
          axis,
          startCoord: axis === 'y' ? e.clientY : e.clientX,
          startScroll: axis === 'y' ? el.scrollTop : el.scrollLeft,
        };
        track.classList.add('is-drag');
        document.body.classList.add('osb-dragging');
      });
      track.addEventListener('mousedown', (e) => {
        if (e.target === thumb) return;
        e.preventDefault();
        cancelSmooth(entry);
        const rect = track.getBoundingClientRect();
        if (axis === 'y') {
          const ratio = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
          el.scrollTop = ratio * Math.max(0, el.scrollHeight - el.clientHeight);
        } else {
          const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
          el.scrollLeft = ratio * Math.max(0, el.scrollWidth - el.clientWidth);
        }
        syncEntry(entry);
        pulseEntry(entry);
      });
    };
    bindTrack('y', y.track, y.thumb);
    bindTrack('x', x.track, x.thumb);

    entries.set(el, entry);
    syncEntry(entry);
    return entry;
  }

  function syncAll() {
    syncRafId = 0;
    for (const entry of [...entries.values()]) {
      syncEntry(entry);
    }
  }

  function scheduleSync() {
    if (syncRafId) return;
    syncRafId = requestAnimationFrame(syncAll);
  }

  /** @param {Iterable<HTMLElement> | null} [roots] */
  function scanScrollables(roots = null) {
    const selector = 'div, section, ul, nav, aside';
    /** @type {Set<HTMLElement>} */
    const visited = new Set();
    const checkNode = (node) => {
      if (!(node instanceof HTMLElement) || visited.has(node)) return;
      if (node === layer || layer.contains(node)) return;
      visited.add(node);
      if (isScrollableElement(node)) {
        const entry = ensureEntry(node);
        syncEntry(entry);
      }
    };
    if (roots) {
      for (const root of roots) {
        if (!root?.isConnected || root === layer || layer.contains(root)) continue;
        checkNode(root);
        for (const node of root.querySelectorAll(selector)) {
          checkNode(node);
        }
      }
      return;
    }
    for (const node of document.querySelectorAll(selector)) {
      checkNode(node);
    }
  }

  /** @param {Iterable<HTMLElement> | null} [roots] */
  function scheduleScan(roots = null) {
    if (!roots) {
      pendingFullScan = true;
      pendingScanRoots = null;
    } else if (!pendingFullScan) {
      if (!pendingScanRoots) pendingScanRoots = new Set();
      for (const r of roots) {
        if (r === document.body || r === document.documentElement) {
          pendingFullScan = true;
          pendingScanRoots = null;
          break;
        }
        pendingScanRoots.add(r);
      }
    }
    if (scanTimer) clearTimeout(scanTimer);
    scanTimer = setTimeout(() => {
      scanTimer = null;
      const runFull = pendingFullScan || !pendingScanRoots;
      const batchRoots = pendingScanRoots;
      pendingFullScan = false;
      pendingScanRoots = null;
      scanScrollables(runFull ? null : batchRoots);
      syncAll();
    }, 120);
  }

  /** @param {HTMLElement} el @param {'y' | 'x'} axis @param {number} deltaPx */
  function enqueueSmoothWheel(el, axis, deltaPx) {
    const entry = ensureEntry(el);
    const maxY = Math.max(0, el.scrollHeight - el.clientHeight);
    const maxX = Math.max(0, el.scrollWidth - el.clientWidth);
    if (!entry.smooth) {
      entry.smooth = {
        currentY: el.scrollTop,
        currentX: el.scrollLeft,
        targetY: el.scrollTop,
        targetX: el.scrollLeft,
        rafId: 0,
        lastTs: performance.now(),
      };
    }
    if (axis === 'y') {
      entry.smooth.targetY = Math.max(0, Math.min(maxY, entry.smooth.targetY + deltaPx));
    } else {
      entry.smooth.targetX = Math.max(0, Math.min(maxX, entry.smooth.targetX + deltaPx));
    }
    if (entry.smooth.rafId) return;

    const tick = (now) => {
      const s = entry.smooth;
      if (!s || !el.isConnected) {
        if (entry.smooth) entry.smooth = null;
        return;
      }
      const dt = (now - s.lastTs) / 1000;
      s.lastTs = now;
      const curMaxY = Math.max(0, el.scrollHeight - el.clientHeight);
      const curMaxX = Math.max(0, el.scrollWidth - el.clientWidth);
      s.targetY = Math.max(0, Math.min(curMaxY, s.targetY));
      s.targetX = Math.max(0, Math.min(curMaxX, s.targetX));
      const stepY = stepSmoothScroll(s.currentY, s.targetY, dt);
      const stepX = stepSmoothScroll(s.currentX, s.targetX, dt);
      s.currentY = stepY.value;
      s.currentX = stepX.value;
      el.scrollTop = Math.round(stepY.value);
      el.scrollLeft = Math.round(stepX.value);
      syncEntry(entry);
      pulseEntry(entry);
      if (stepY.done && stepX.done) {
        el.scrollTop = Math.round(s.targetY);
        el.scrollLeft = Math.round(s.targetX);
        syncEntry(entry);
        entry.smooth = null;
      } else {
        s.rafId = requestAnimationFrame(tick);
      }
    };
    entry.smooth.rafId = requestAnimationFrame(tick);
  }

  /** @param {Event} e */
  const onCaptureScroll = (e) => {
    if (isScrollableElement(e.target)) {
      const entry = ensureEntry(e.target);
      syncEntry(entry);
      pulseEntry(entry);
      if (entries.size > 1) scheduleSync();
    } else {
      scheduleSync();
    }
  };

  /** @param {WheelEvent} e */
  const onCaptureWheel = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const kind = classifyWheelInput({ deltaY: e.deltaY, deltaX: e.deltaX, deltaMode: e.deltaMode });
    if (kind === 'trackpad' && !trackpadMode) {
      trackpadMode = true;
      scheduleSync();
    } else if (kind === 'mouse' && trackpadMode && !isMac) {
      trackpadMode = false;
      scheduleSync();
    }

    const reducedMotion = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (reducedMotion || kind !== 'mouse') return;

    const axis = e.shiftKey ? 'x' : 'y';
    const rawDelta = axis === 'x' && e.deltaX !== 0 ? e.deltaX : e.deltaY;
    const unitPx = e.deltaMode === 1 ? 32 : (e.deltaMode === 2 ? window.innerHeight * 0.85 : 1);
    const deltaPx = rawDelta * unitPx;
    if (!Number.isFinite(deltaPx) || Math.abs(deltaPx) < 1) return;

    const target = findScrollTarget(e.target, axis, deltaPx);
    if (!target) return;

    e.preventDefault();
    enqueueSmoothWheel(target, axis, deltaPx);
  };

  const flushHoverProximity = () => {
    moveRafId = 0;
    if (dragState) return;
    for (const entry of entries.values()) {
      const rect = cachedRects.get(entry.el) || entry.el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      const inVert = lastMouseY >= rect.top && lastMouseY <= rect.bottom;
      const inHoriz = lastMouseX >= rect.left && lastMouseX <= rect.right;
      const nearRight = inVert && lastMouseX >= rect.right - EDGE_PROXIMITY_PX && lastMouseX <= rect.right + 4;
      const nearBottom = inHoriz && lastMouseY >= rect.bottom - EDGE_PROXIMITY_PX && lastMouseY <= rect.bottom + 4;
      entry.yTrack.classList.toggle('is-edge', nearRight);
      entry.xTrack.classList.toggle('is-edge', nearBottom);
    }
  };

  /** @param {MouseEvent} e */
  const onMouseMove = (e) => {
    if (dragState) {
      const { entry, axis, startCoord, startScroll } = dragState;
      const el = entry.el;
      if (axis === 'y') {
        const trackLen = Math.max(1, entry.yTrack.clientHeight);
        const thumbLen = entry.yThumb.offsetHeight || SMALL_MIN_THUMB_PX;
        const maxPos = Math.max(1, trackLen - thumbLen);
        const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
        el.scrollTop = startScroll + ((e.clientY - startCoord) / maxPos) * maxScroll;
      } else {
        const trackLen = Math.max(1, entry.xTrack.clientWidth);
        const thumbLen = entry.xThumb.offsetWidth || SMALL_MIN_THUMB_PX;
        const maxPos = Math.max(1, trackLen - thumbLen);
        const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
        el.scrollLeft = startScroll + ((e.clientX - startCoord) / maxPos) * maxScroll;
      }
      syncEntry(entry);
      return;
    }

    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
    if (!moveRafId) {
      moveRafId = requestAnimationFrame(flushHoverProximity);
    }
  };

  const onMouseUp = () => {
    if (!dragState) return;
    const { entry } = dragState;
    dragState = null;
    entry.yTrack.classList.remove('is-drag');
    entry.xTrack.classList.remove('is-drag');
    document.body.classList.remove('osb-dragging');
    pulseEntry(entry);
  };

  const onDocLeave = () => {
    if (dragState) return;
    for (const entry of entries.values()) {
      entry.yTrack.classList.remove('is-edge');
      entry.xTrack.classList.remove('is-edge');
    }
  };

  /** @param {Event} e */
  const onMotionEnd = (e) => {
    const target = e.target;
    if (target instanceof Node && (target === layer || layer.contains(target))) return;
    scheduleSync();
    scheduleScan(target instanceof HTMLElement ? [target] : null);
  };

  document.addEventListener('scroll', onCaptureScroll, { capture: true, passive: true });
  document.addEventListener('wheel', onCaptureWheel, { capture: true, passive: false });
  document.addEventListener('transitionend', onMotionEnd, { capture: true, passive: true });
  document.addEventListener('animationend', onMotionEnd, { capture: true, passive: true });
  window.addEventListener('mousemove', onMouseMove, { passive: true });
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('blur', onMouseUp);
  document.addEventListener('mouseleave', onDocLeave);
  window.addEventListener('resize', scheduleSync, { passive: true });

  const mo = typeof MutationObserver === 'function'
    ? new MutationObserver((mutations) => {
      /** @type {Set<HTMLElement>} */
      const roots = new Set();
      let hasExternal = false;
      for (const m of mutations) {
        const target = m.target;
        if (!target || target === layer || (target instanceof Node && layer.contains(target))) continue;
        // Skip high-frequency map pan/zoom transform mutations inside Leaflet panes.
        if (target instanceof Element && target.closest('.leaflet-pane')) continue;
        hasExternal = true;
        if (m.type === 'childList') {
          for (const added of m.addedNodes) {
            if (added instanceof HTMLElement && added !== layer && !layer.contains(added)) {
              roots.add(added);
            }
          }
        }
        if (target instanceof HTMLElement) {
          roots.add(target);
        }
      }
      if (!hasExternal) return;
      scheduleScan(roots.size > 0 ? roots : null);
    })
    : null;
  if (mo) {
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'class', 'style'] });
  }

  scheduleScan();

  return {
    refresh() {
      scanScrollables();
      syncAll();
    },
    destroy() {
      if (scanTimer) clearTimeout(scanTimer);
      if (syncRafId) {
        cancelAnimationFrame(syncRafId);
        syncRafId = 0;
      }
      if (moveRafId) {
        cancelAnimationFrame(moveRafId);
        moveRafId = 0;
      }
      dragState = null;
      document.body.classList.remove('osb-dragging');
      mo?.disconnect();
      document.removeEventListener('scroll', onCaptureScroll, true);
      document.removeEventListener('wheel', onCaptureWheel, true);
      document.removeEventListener('transitionend', onMotionEnd, true);
      document.removeEventListener('animationend', onMotionEnd, true);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('blur', onMouseUp);
      document.removeEventListener('mouseleave', onDocLeave);
      window.removeEventListener('resize', scheduleSync);
      for (const entry of [...entries.values()]) removeEntry(entry);
      cachedRects.clear();
      layer.remove();
    },
  };
}
