import { distanceMeters } from './geo.js?v=84f55edf';
import { iconElement } from './icons.js?v=84f55edf';
import { trackColorForIndex } from './track-layer.js?v=84f55edf';

export const WAYPOINT_MATCH_METERS = 350;
export const WAYPOINT_SHARED_METERS = 20;
export const WAYPOINT_COMPETE_MARGIN_METERS = 15;
export const WAYPOINT_TIME_PADDING_MS = 10 * 60 * 1000;

function toTimestampMs(value) {
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : NaN;
  }
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
  if (typeof value === 'string' && value.trim()) {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : NaN;
  }
  return NaN;
}

function trackTimeRange(track) {
  let startMs = Infinity;
  let endMs = -Infinity;
  for (const segment of track?.segments || []) {
    for (const point of segment) {
      const ms = toTimestampMs(point?.time);
      if (!Number.isFinite(ms)) continue;
      if (ms < startMs) startMs = ms;
      if (ms > endMs) endMs = ms;
    }
  }
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return null;
  return { startMs, endMs };
}

function timeInTrackRange(timeMs, range, paddingMs = WAYPOINT_TIME_PADDING_MS) {
  return Boolean(range)
    && Number.isFinite(timeMs)
    && timeMs >= range.startMs - paddingMs
    && timeMs <= range.endMs + paddingMs;
}

function pointToSegmentMeters(point, a, b) {
  const cosLat = Math.cos(((point.lat + a.lat) * 0.5 * Math.PI) / 180) || 1;
  const ax = (a.lon - point.lon) * cosLat;
  const ay = a.lat - point.lat;
  const bx = (b.lon - point.lon) * cosLat;
  const by = b.lat - point.lat;
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-18) return distanceMeters(point, a);
  const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lenSq));
  const proj = { lat: a.lat + t * (b.lat - a.lat), lon: a.lon + t * (b.lon - a.lon) };
  return distanceMeters(point, proj);
}

function trackBounds(track) {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  for (const segment of track.segments || []) {
    for (const point of segment) {
      if (point.lat < minLat) minLat = point.lat;
      if (point.lat > maxLat) maxLat = point.lat;
      if (point.lon < minLon) minLon = point.lon;
      if (point.lon > maxLon) maxLon = point.lon;
    }
  }
  return { minLat, maxLat, minLon, maxLon };
}

const INDEX_CELL_METERS = 400;
const MAX_CELLS_PER_EDGE = 64;
const trackIndexCache = new WeakMap();

function getTrackSpatialIndex(track) {
  const cached = trackIndexCache.get(track);
  const segCount = track.segments?.length || 0;
  const firstLen = segCount > 0 ? track.segments[0].length : 0;
  if (cached && cached.segmentsRef === track.segments && cached.segCount === segCount && cached.firstLen === firstLen) {
    return cached;
  }

  const bounds = trackBounds(track);
  if (!Number.isFinite(bounds.minLat)) {
    const empty = {
      segmentsRef: track.segments,
      segCount,
      firstLen,
      bounds,
      latStep: 1,
      lonStep: 1,
      grid: new Map(),
      oversized: [],
      singles: [],
    };
    trackIndexCache.set(track, empty);
    return empty;
  }

  const maxAbsLat = Math.max(Math.abs(bounds.minLat), Math.abs(bounds.maxLat));
  const latStep = INDEX_CELL_METERS / 110540;
  const cosLat = Math.max(0.05, Math.cos((Math.min(89.5, maxAbsLat) * Math.PI) / 180));
  const lonStep = INDEX_CELL_METERS / (111320 * cosLat);

  /** @type {Map<number, Array<[any, any]>>} */
  const grid = new Map();
  /** @type {Array<[any, any]>} */
  const oversized = [];
  /** @type {any[]} */
  const singles = [];

  for (const segment of track.segments || []) {
    if (segment.length === 1) {
      singles.push(segment[0]);
      continue;
    }
    for (let i = 1; i < segment.length; i += 1) {
      const a = segment[i - 1];
      const b = segment[i];
      const minLat = a.lat < b.lat ? a.lat : b.lat;
      const maxLat = a.lat > b.lat ? a.lat : b.lat;
      const minLon = a.lon < b.lon ? a.lon : b.lon;
      const maxLon = a.lon > b.lon ? a.lon : b.lon;
      const x0 = Math.floor(minLat / latStep);
      const x1 = Math.floor(maxLat / latStep);
      const y0 = Math.floor(minLon / lonStep);
      const y1 = Math.floor(maxLon / lonStep);
      /** @type {[any, any]} */
      const edge = [a, b];
      if ((x1 - x0 + 1) * (y1 - y0 + 1) > MAX_CELLS_PER_EDGE) {
        oversized.push(edge);
        continue;
      }
      for (let gx = x0; gx <= x1; gx += 1) {
        const rowBase = (gx + 1048576) * 2097152;
        for (let gy = y0; gy <= y1; gy += 1) {
          const key = rowBase + (gy + 1048576);
          let bucket = grid.get(key);
          if (!bucket) {
            bucket = [];
            grid.set(key, bucket);
          }
          bucket.push(edge);
        }
      }
    }
  }

  const index = {
    segmentsRef: track.segments,
    segCount,
    firstLen,
    bounds,
    latStep,
    lonStep,
    grid,
    oversized,
    singles,
  };
  trackIndexCache.set(track, index);
  return index;
}

/**
 * @param {any} waypoint
 * @param {any} track
 * @param {number} [maxMeters]
 * @param {{ minLat: number, maxLat: number, minLon: number, maxLon: number } | null} [bounds]
 */
export function waypointDistanceToTrack(waypoint, track, maxMeters = WAYPOINT_MATCH_METERS, bounds = null) {
  if (!waypoint || !track?.segments?.length) return Infinity;
  const index = getTrackSpatialIndex(track);
  const box = bounds || index.bounds;
  if (!Number.isFinite(box.minLat)) return Infinity;
  const latPad = maxMeters / 110540;
  const cosLat = Math.max(0.1, Math.cos((waypoint.lat * Math.PI) / 180));
  const lonPad = maxMeters / (111320 * cosLat);
  if (waypoint.lat < box.minLat - latPad || waypoint.lat > box.maxLat + latPad
    || waypoint.lon < box.minLon - lonPad || waypoint.lon > box.maxLon + lonPad) {
    return Infinity;
  }

  let best = Infinity;
  for (let i = 0; i < index.singles.length; i += 1) {
    const d = distanceMeters(waypoint, index.singles[i]);
    if (d < best) best = d;
  }

  if (maxMeters <= INDEX_CELL_METERS) {
    const gx = Math.floor(waypoint.lat / index.latStep);
    const gy = Math.floor(waypoint.lon / index.lonStep);
    for (let dx = -1; dx <= 1; dx += 1) {
      const rowBase = (gx + dx + 1048576) * 2097152;
      for (let dy = -1; dy <= 1; dy += 1) {
        const bucket = index.grid.get(rowBase + (gy + dy + 1048576));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i += 1) {
          const [a, b] = bucket[i];
          const segMinLat = a.lat < b.lat ? a.lat : b.lat;
          const segMaxLat = a.lat > b.lat ? a.lat : b.lat;
          if (waypoint.lat < segMinLat - latPad || waypoint.lat > segMaxLat + latPad) continue;
          const segMinLon = a.lon < b.lon ? a.lon : b.lon;
          const segMaxLon = a.lon > b.lon ? a.lon : b.lon;
          if (waypoint.lon < segMinLon - lonPad || waypoint.lon > segMaxLon + lonPad) continue;
          const d = pointToSegmentMeters(waypoint, a, b);
          if (d < best) best = d;
        }
      }
    }
    for (let i = 0; i < index.oversized.length; i += 1) {
      const [a, b] = index.oversized[i];
      const d = pointToSegmentMeters(waypoint, a, b);
      if (d < best) best = d;
    }
    return best <= maxMeters ? best : Infinity;
  }

  for (const segment of track.segments) {
    if (segment.length === 1) continue;
    for (let i = 1; i < segment.length; i += 1) {
      const a = segment[i - 1];
      const b = segment[i];
      const segMinLat = a.lat < b.lat ? a.lat : b.lat;
      const segMaxLat = a.lat > b.lat ? a.lat : b.lat;
      if (waypoint.lat < segMinLat - latPad || waypoint.lat > segMaxLat + latPad) continue;
      const segMinLon = a.lon < b.lon ? a.lon : b.lon;
      const segMaxLon = a.lon > b.lon ? a.lon : b.lon;
      if (waypoint.lon < segMinLon - lonPad || waypoint.lon > segMaxLon + lonPad) continue;
      const d = pointToSegmentMeters(waypoint, a, b);
      if (d < best) best = d;
    }
  }
  return best <= maxMeters ? best : Infinity;
}

export function waypointMatchesTrack(waypoint, track, maxMeters = WAYPOINT_MATCH_METERS, bounds = null) {
  return waypointDistanceToTrack(waypoint, track, maxMeters, bounds) <= maxMeters;
}

/**
 * Projects a multi-track document onto a single selected track while filtering waypoints to those
 * belonging to the selected track (folder match, timestamp window, or closest track within threshold).
 */
export function buildTrackViewGpx(sourceGpx, selectedIndex) {
  if (!sourceGpx || selectedIndex === null || selectedIndex === undefined) return sourceGpx;
  const tracks = sourceGpx.tracks || [];
  if (tracks.length < 2 || selectedIndex < 0 || selectedIndex >= tracks.length) return sourceGpx;
  const track = tracks[selectedIndex];
  const bounds = trackBounds(track);
  const selectedRange = trackTimeRange(track);
  const trackFolder = track.folder || '';
  const otherTrackFolders = new Set();
  const otherTracks = [];
  tracks.forEach((other, index) => {
    if (index === selectedIndex) return;
    if (other.folder && other.folder !== trackFolder) {
      otherTrackFolders.add(other.folder);
    }
    otherTracks.push({
      track: other,
      bounds: trackBounds(other),
      timeRange: trackTimeRange(other),
    });
  });
  const waypoints = (sourceGpx.waypoints || []).filter((waypoint) => {
    const wpFolder = waypoint.folder || '';
    if (trackFolder && wpFolder === trackFolder) return true;
    if (wpFolder && otherTrackFolders.has(wpFolder)) return false;
    const selectedDist = waypointDistanceToTrack(waypoint, track, WAYPOINT_MATCH_METERS, bounds);
    if (selectedDist > WAYPOINT_MATCH_METERS) return false;

    const wpTimeMs = toTimestampMs(waypoint.time);
    if (Number.isFinite(wpTimeMs) && selectedRange) {
      const inSelectedTime = timeInTrackRange(wpTimeMs, selectedRange);
      const inOtherTime = otherTracks.some((other) => timeInTrackRange(wpTimeMs, other.timeRange)
        && waypointDistanceToTrack(waypoint, other.track, WAYPOINT_MATCH_METERS, other.bounds) <= WAYPOINT_MATCH_METERS);
      if (inSelectedTime && !inOtherTime) return true;
      if (!inSelectedTime && inOtherTime) return false;
    }

    if (selectedDist <= WAYPOINT_SHARED_METERS) return true;
    const competeCap = selectedDist - WAYPOINT_COMPETE_MARGIN_METERS;
    if (competeCap <= 0) return true;
    for (const other of otherTracks) {
      const otherDist = waypointDistanceToTrack(waypoint, other.track, competeCap, other.bounds);
      if (otherDist < competeCap) return false;
    }
    return true;
  });
  return {
    ...sourceGpx,
    name: track.name || sourceGpx.name,
    tracks: [track],
    routes: [],
    waypoints,
  };
}

/** Returns per-track metadata with matching map palette indices. */
export function extractTrackChoices(sourceGpx, sourceModel) {
  const groups = sourceModel?.trackGroups || [];
  const choices = [];
  let colorIndex = 0;
  groups.forEach((group, index) => {
    const distance = group.segments.reduce((sum, segment) => sum + (segment.length || 0), 0);
    choices.push({
      index,
      name: group.track?.name || '',
      distanceMeters: distance,
      colorIndex,
      segmentCount: group.segments.length,
    });
    colorIndex += group.segments.length;
  });
  return choices;
}

/** Collapsible multi-track switcher stacked under the summary/splits card on the left. */
export function createTrackSelector({
  node, el, t, formatDistance, onSelect, onLayoutChange,
}) {
  let expanded = false;
  let currentGpx = null;
  let currentChoices = [];
  let selected = null;
  let totalDistanceMeters = 0;
  let headerEl = null;
  let toggleEl = null;
  let labelEl = null;
  let countEl = null;
  let compactCountEl = null;
  let bodyEl = null;
  let bodyInnerEl = null;
  let collapseTimer = null;
  /** @type {ResizeObserver | null} */
  let scrollFadeObserver = null;

  function clearScrollFadeObserver() {
    if (scrollFadeObserver) {
      scrollFadeObserver.disconnect();
      scrollFadeObserver = null;
    }
  }

  function prefersReducedMotion() {
    return typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function clearCollapseTimer() {
    if (collapseTimer !== null) {
      clearTimeout(collapseTimer);
      collapseTimer = null;
    }
  }

  function unmountBody() {
    clearCollapseTimer();
    clearScrollFadeObserver();
    if (bodyEl) {
      bodyEl.remove();
      bodyEl = null;
      bodyInnerEl = null;
    }
  }

  function ensureHeader() {
    if (headerEl && node.contains(headerEl)) return;
    headerEl = el('div', 'track-selector-header');
    toggleEl = el('button', 'track-selector-toggle');
    toggleEl.type = 'button';
    labelEl = el('span', 'track-selector-label');
    countEl = el('span', 'track-selector-count', '');
    compactCountEl = el('span', 'track-selector-count-compact', '');
    toggleEl.append(labelEl, countEl, compactCountEl, iconElement('chevron-down', { className: 'track-selector-chevron' }));
    toggleEl.addEventListener('click', () => {
      expanded = !expanded;
      paint();
    });
    headerEl.append(toggleEl);
    node.prepend(headerEl);
  }

  function ensureBody() {
    if (bodyEl && node.contains(bodyEl)) return false;
    bodyEl = el('div', 'track-selector-body');
    bodyInnerEl = el('div', 'track-selector-body-inner');
    bodyEl.append(bodyInnerEl);
    node.append(bodyEl);
    return true;
  }

  function labelFor(choice) {
    return choice.name || t('tracks.unnamed', { n: choice.index + 1 });
  }

  function paint({ immediate = false } = {}) {
    if (!node) return;
    if (!currentGpx || currentGpx.network || currentChoices.length < 2) {
      unmountBody();
      node.hidden = true;
      node.classList.remove('expanded', 'filtered');
      node.textContent = '';
      headerEl = null;
      toggleEl = null;
      labelEl = null;
      countEl = null;
      compactCountEl = null;
      onLayoutChange?.();
      return;
    }

    node.hidden = false;
    node.classList.toggle('filtered', selected !== null);

    ensureHeader();
    toggleEl.setAttribute('aria-expanded', String(expanded));
    toggleEl.title = t('tracks.toggleTitle');
    toggleEl.setAttribute('aria-label', t('tracks.toggleTitle'));

    const activeChoice = selected !== null ? currentChoices[selected] : null;
    if (activeChoice) {
      const dot = el('span', 'track-selector-dot');
      dot.style.backgroundColor = trackColorForIndex(activeChoice.colorIndex);
      labelEl.replaceChildren(dot, el('span', 'track-selector-name', labelFor(activeChoice)));
    } else {
      labelEl.replaceChildren(
        iconElement('multi-track', { className: 'track-selector-icon' }),
        el('span', 'track-selector-name', t('tracks.title')),
      );
    }

    const countText = activeChoice
      ? `${selected + 1}/${currentChoices.length}`
      : t('tracks.count', { n: currentChoices.length });
    countEl.textContent = countText;
    compactCountEl.textContent = String(currentChoices.length);

    if (!expanded) {
      const wasExpanded = node.classList.contains('expanded');
      node.classList.remove('expanded');
      if (bodyEl) {
        if (immediate || !wasExpanded || prefersReducedMotion()) {
          unmountBody();
        } else {
          const targetBody = bodyEl;
          targetBody.inert = true;
          targetBody.setAttribute('aria-hidden', 'true');
          clearCollapseTimer();
          const finalize = () => {
            if (expanded || bodyEl !== targetBody) return;
            unmountBody();
            onLayoutChange?.();
          };
          const onEnd = (event) => {
            if (event.target !== targetBody || event.propertyName !== 'grid-template-rows') return;
            targetBody.removeEventListener('transitionend', onEnd);
            finalize();
          };
          targetBody.addEventListener('transitionend', onEnd);
          collapseTimer = setTimeout(() => {
            targetBody.removeEventListener('transitionend', onEnd);
            finalize();
          }, 210);
        }
      }
      onLayoutChange?.();
      return;
    }

    const prevList = node.querySelector('.track-selector-list');
    const prevScrollTop = prevList ? prevList.scrollTop : 0;
    const activeEl = document.activeElement;
    let prevFocusKey = null;
    if (activeEl instanceof HTMLElement && prevList?.contains(activeEl)) {
      prevFocusKey = activeEl.dataset.trackIndex ?? 'all';
    }

    const list = el('div', 'track-selector-list');
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', t('tracks.title'));

    const allBtn = el('button', selected === null ? 'track-selector-item selected' : 'track-selector-item');
    allBtn.type = 'button';
    allBtn.setAttribute('role', 'option');
    allBtn.setAttribute('aria-selected', String(selected === null));
    allBtn.dataset.trackIndex = 'all';
    allBtn.append(
      el('span', 'track-selector-dot is-all'),
      el('span', 'track-selector-item-name', t('tracks.all')),
      el('span', 'track-selector-item-meta', formatDistance(totalDistanceMeters)),
    );
    allBtn.addEventListener('click', () => {
      if (selected === null) return;
      selected = null;
      onSelect?.(null);
      paint();
    });
    list.append(allBtn);

    for (const choice of currentChoices) {
      const isSelected = selected === choice.index;
      const item = el('button', isSelected ? 'track-selector-item selected' : 'track-selector-item');
      item.type = 'button';
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(isSelected));
      item.dataset.trackIndex = String(choice.index);
      const dot = el('span', 'track-selector-dot');
      dot.style.backgroundColor = trackColorForIndex(choice.colorIndex);
      const nameSpan = el('span', 'track-selector-item-name', labelFor(choice));
      nameSpan.title = labelFor(choice);
      const meta = el('span', 'track-selector-item-meta', formatDistance(choice.distanceMeters));
      item.append(dot, nameSpan, meta);
      item.addEventListener('click', () => {
        const next = isSelected ? null : choice.index;
        selected = next;
        onSelect?.(next);
        paint();
      });
      list.append(item);
    }

    const content = el('div', 'track-selector-content');
    content.append(list);

    const syncListFade = () => {
      if (!list.isConnected) return;
      const maxY = Math.max(0, list.scrollHeight - list.clientHeight);
      list.dataset.fadeTop = list.scrollTop > 2 ? '1' : '0';
      list.dataset.fadeBottom = maxY - list.scrollTop > 2 ? '1' : '0';
    };
    list.addEventListener('scroll', syncListFade, { passive: true });

    clearCollapseTimer();
    clearScrollFadeObserver();
    const wasExpanded = node.classList.contains('expanded');
    const newlyMounted = ensureBody();
    bodyEl.inert = false;
    bodyEl.removeAttribute('aria-hidden');
    bodyInnerEl.replaceChildren(content);
    if (!wasExpanded && newlyMounted && !immediate && !prefersReducedMotion()) {
      void bodyEl.offsetHeight;
    }
    node.classList.add('expanded');
    if (prevScrollTop > 0) list.scrollTop = prevScrollTop;
    if (typeof ResizeObserver === 'function') {
      scrollFadeObserver = new ResizeObserver(syncListFade);
      scrollFadeObserver.observe(list);
    }
    requestAnimationFrame(syncListFade);
    if (prevFocusKey !== null) {
      const target = list.querySelector(`.track-selector-item[data-track-index="${prevFocusKey}"]`);
      if (target instanceof HTMLElement) target.focus({ preventScroll: true });
    }
    onLayoutChange?.();
  }

  return {
    render(sourceGpx, sourceModel, selectedIndex = null) {
      currentGpx = sourceGpx;
      currentChoices = extractTrackChoices(sourceGpx, sourceModel);
      totalDistanceMeters = sourceModel?.trackDistanceMeters || 0;
      selected = selectedIndex !== null && selectedIndex >= 0 && selectedIndex < currentChoices.length
        ? selectedIndex
        : null;
      if (currentChoices.length < 2) expanded = false;
      paint({ immediate: true });
    },
    setSelected(selectedIndex) {
      selected = selectedIndex !== null && selectedIndex >= 0 && selectedIndex < currentChoices.length
        ? selectedIndex
        : null;
      paint();
    },
    relabel() {
      paint();
    },
    refreshTheme() {
      paint();
    },
    isOpen: () => expanded,
    selectedIndex: () => selected,
    choices: () => currentChoices,
    open() {
      if (currentChoices.length < 2) return;
      expanded = true;
      paint();
    },
    close() {
      if (!expanded) return;
      expanded = false;
      paint();
    },
  };
}
