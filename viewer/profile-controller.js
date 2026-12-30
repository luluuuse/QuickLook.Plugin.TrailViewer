import { analyse } from './profile.js';
import { detectClimbs, summariseRange } from './climb-analysis.js';
import { FEET_PER_METER, isImperial } from './format.js';
import { createProfileChart } from './profile-chart.js';
import { isValidHeartRate } from './track-analysis.js';
import { createRouteModel } from './route-model.js';
import {
  getSavedPlaybackMarkerStyle,
  mapPlaybackAnimSpeed,
  normalizePlaybackMarkerStyle,
  updatePlaybackMarkerBearing,
} from './playback-marker-meta.js';

function trackPoints(model) {
  const points = [];
  let segmentIndex = 0;
  for (const line of model.tracks) {
    for (let index = 0; index < line.points.length; index += 1) {
      const point = line.points[index];
      points.push({
        along: line.startMeters + line.cumulative[index],
        lat: point.lat,
        lon: point.lon,
        ele: point.ele,
        time: point.time,
        heartRate: point.heartRate,
        segmentIndex,
      });
    }
    segmentIndex += 1;
  }
  return points;
}

export function heartRateData(points) {
  const segments = [];
  let run = [];
  let segmentIndex = -1;
  const flush = () => {
    if (run.length >= 2) segments.push(run);
    run = [];
  };
  for (const point of points) {
    if (point.segmentIndex !== segmentIndex) {
      flush();
      segmentIndex = point.segmentIndex;
    }
    const rate = point.heartRate;
    if (!isValidHeartRate(rate)) {
      flush();
      continue;
    }
    run.push({ along: point.along, heartRate: rate });
  }
  flush();
  let count = 0;
  let dataMin = Infinity;
  let dataMax = -Infinity;
  let total = 0;
  for (const segment of segments) {
    for (const point of segment) {
      count += 1;
      total += point.heartRate;
      if (point.heartRate < dataMin) dataMin = point.heartRate;
      if (point.heartRate > dataMax) dataMax = point.heartRate;
    }
  }
  if (count < 2) return null;
  const average = total / count;
  const spread = Math.max(10, dataMax - dataMin);
  const min = Math.max(0, Math.floor((dataMin - Math.max(5, spread * 0.08)) / 10) * 10);
  const max = Math.max(min + 10, Math.ceil((dataMax + Math.max(5, spread * 0.08)) / 10) * 10);
  return { segments, min, max, dataMin, dataMax, average, count };
}

function pointNear(points, distance) {
  let low = 0;
  let high = points.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (points[middle].along <= distance) low = middle;
    else high = middle - 1;
  }
  return points[low];
}

function attachScrub({
  L,
  map,
  state,
  formatters,
  formatDistance,
  formatSpeed,
  formatTimer,
  t,
  getStops,
  focusStop,
  revealPoint,
  onHighlight,
  onRangeSelect,
  onCropRange,
  isEditingSuspended = () => false,
}) {
  const { points, samples, total, svg, plot, chart, guide, dot, readout, value, meta, yOf, heart, box } = state;
  function scrubMarkerStyle() {
    const rootStyle = typeof document !== 'undefined' && document.documentElement
      ? getComputedStyle(document.documentElement)
      : null;
    const fillColor = rootStyle?.getPropertyValue('--profile-dot-bg').trim() || '#e5243b';
    const color = rootStyle?.getPropertyValue('--profile-dot-ring').trim() || '#1b1b1b';
    return { color, fillColor };
  }
  const initialScrubStyle = scrubMarkerStyle();
  const marker = L.circleMarker([0, 0], {
    radius: 7,
    color: initialScrubStyle.color,
    weight: 1.5,
    fillColor: initialScrubStyle.fillColor,
    fillOpacity: 1,
    interactive: false,
    className: 'scrub-marker',
  });
  const HOVER_REVEAL_DELAY_MS = 120;
  const HOVER_HORIZONTAL_ARM_PX = 12;
  const HOVER_HORIZONTAL_RATIO = 2.2;
  let pinned = false;
  let onMap = false;
  let current = null;
  let frame = 0;
  let queued = null;
  let hoverRevealArmed = false;
  let hoverRevealTimer = 0;
  let lastHoverPos = null;
  let hoverTravelX = 0;
  let hoverTravelY = 0;
  let chartRect = chart.getBoundingClientRect();
  let readoutKey = '';
  let readoutWidth = 0;
  let readoutHeight = 0;
  let readoutMeasuredLen = 0;

  function resetHoverGate() {
    if (hoverRevealTimer) {
      clearTimeout(hoverRevealTimer);
      hoverRevealTimer = 0;
    }
    hoverRevealArmed = false;
    lastHoverPos = null;
    hoverTravelX = 0;
    hoverTravelY = 0;
  }

  function updateHoverGate(clientX, clientY) {
    if (hoverRevealArmed) return;
    if (!lastHoverPos) {
      lastHoverPos = { x: clientX, y: clientY };
      hoverRevealTimer = setTimeout(() => {
        hoverRevealTimer = 0;
        if (drag || pinned || !current) return;
        hoverRevealArmed = true;
        revealPoint?.([current.lat, current.lon], { remember: false, follow: true });
      }, HOVER_REVEAL_DELAY_MS);
      return;
    }
    hoverTravelX += Math.abs(clientX - lastHoverPos.x);
    hoverTravelY += Math.abs(clientY - lastHoverPos.y);
    lastHoverPos = { x: clientX, y: clientY };
    if (hoverTravelX >= HOVER_HORIZONTAL_ARM_PX
      && hoverTravelX >= hoverTravelY * HOVER_HORIZONTAL_RATIO) {
      if (hoverRevealTimer) {
        clearTimeout(hoverRevealTimer);
        hoverRevealTimer = 0;
      }
      hoverRevealArmed = true;
    }
  }

  function measureChart() {
    chartRect = chart.getBoundingClientRect();
    readoutWidth = 0;
    readoutHeight = 0;
  }

  const chartResize = typeof ResizeObserver === 'function'
    ? new ResizeObserver(measureChart)
    : null;
  chartResize?.observe(chart);
  addEventListener('resize', measureChart);

  for (const pin of state.pins || []) {
    pin.node.addEventListener('click', (event) => {
      event.stopPropagation();
      const stops = getStops();
      const index = stops.findIndex((stop) => stop.point === pin.point);
      if (index < 0) return;
      focusStop(index);
      const stop = stops[index];
      if (!stop.marker.isPopupOpen()) stop.marker.openPopup();
    });
  }

  function distanceAt(clientX) {
    const ratio = chartRect.width > 0 ? (clientX - chartRect.left) / chartRect.width : 0;
    return Math.min(total, Math.max(0, ratio * total));
  }

  let lastSolarCacheKey = '';
  let lastSolarInfo = null;

  function describePointSolarCached(point) {
    if (!state.solar?.describePoint) return null;
    const ms = point.time instanceof Date ? point.time.getTime() : NaN;
    if (!Number.isFinite(ms)) return state.solar.describePoint(point) || null;
    const key = `${Math.floor(ms / 60000)}:${Math.round(point.lat * 10)}:${Math.round(point.lon * 10)}`;
    if (key === lastSolarCacheKey) return lastSolarInfo;
    lastSolarCacheKey = key;
    lastSolarInfo = state.solar.describePoint(point) || null;
    return lastSolarInfo;
  }

  function place(distance, { reveal = true, highlight = true, deferMeasure = false } = {}) {
    const point = pointNear(points, Math.max(0, Math.min(total, distance)));
    current = point;
    const x = total > 0 ? (point.along / total) * chartRect.width : 0;
    guide.style.transform = `translate3d(${x}px, 0, 0)`;
    guide.hidden = false;
    let y = chartRect.height - 6;
    if (point.ele !== undefined) {
      y = (yOf(point.ele) / 100) * chartRect.height;
      dot.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      dot.hidden = false;
    } else {
      dot.hidden = true;
    }
    if (heart?.enabled() && Number.isFinite(point.heartRate)) {
      const heartY = (heart.yOf(point.heartRate) / 100) * chartRect.height;
      heart.dot.style.transform = `translate3d(${x}px, ${heartY}px, 0)`;
      heart.dot.hidden = false;
      heart.value.hidden = false;
    } else if (heart) {
      heart.dot.hidden = true;
      heart.value.hidden = true;
    }

    const eleUnit = t(isImperial() ? 'unit.ft' : 'unit.m');
    const eleVal = (meters) => Math.round(isImperial() ? meters * FEET_PER_METER : meters);
    const valueText = point.ele !== undefined ? `${eleVal(point.ele)} ${eleUnit}` : '';
    const parts = [formatDistance(point.along)];
    if (point.time) parts.push(formatters().time.format(point.time));
    const solarInfo = describePointSolarCached(point);
    if (solarInfo) {
      const fmtLeft = (mins) => (mins >= 60
        ? `${Math.floor(mins / 60)}h${mins % 60 ? `${mins % 60}m` : ''}`
        : `${mins}m`);
      const phaseKey = solarInfo.phase === 'night'
        ? 'sun.phaseNight'
        : (solarInfo.phase === 'dawn'
          ? 'sun.phaseDawn'
          : (solarInfo.phase === 'dusk' ? 'sun.phaseDusk' : 'sun.phaseDay'));
      parts.push(t(phaseKey));
      if (solarInfo.untilDuskMin !== null && solarInfo.untilDuskMin <= 180) {
        parts.push(t('sun.untilDusk', { left: fmtLeft(solarInfo.untilDuskMin) }));
      } else if (solarInfo.untilDawnMin !== null && solarInfo.untilDawnMin <= 180) {
        parts.push(t('sun.untilDawn', { left: fmtLeft(solarInfo.untilDawnMin) }));
      }
    }
    const metaText = parts.join(' \u00b7 ');
    const heartText = heart?.enabled() && Number.isFinite(point.heartRate)
      ? `${Math.round(point.heartRate)} bpm`
      : '';
    const nextReadoutKey = `${valueText}\u0000${metaText}\u0000${heartText}`;
    readout.hidden = false;
    if (nextReadoutKey !== readoutKey) {
      value.textContent = valueText;
      value.hidden = valueText === '';
      meta.textContent = metaText;
      if (heart) {
        heart.value.textContent = heartText;
        heart.value.hidden = heartText === '';
      }
      const lenThreshold = deferMeasure ? 3 : 2;
      if (readoutWidth <= 0 || readoutHeight <= 0 || Math.abs(nextReadoutKey.length - readoutMeasuredLen) >= lenThreshold) {
        readoutWidth = readout.offsetWidth;
        readoutHeight = readout.offsetHeight;
        readoutMeasuredLen = nextReadoutKey.length;
      }
      readoutKey = nextReadoutKey;
    }

    const half = readoutWidth / 2 + 2;
    const left = chartRect.width <= readoutWidth
      ? chartRect.width / 2
      : Math.min(Math.max(x, half), chartRect.width - half);
    const top = Math.max(0, y - readoutHeight - 12);
    readout.style.transform = `translate3d(${left}px, ${top}px, 0) translateX(-50%)`;

    if (highlight) {
      const latlng = [point.lat, point.lon];
      marker.setLatLng(latlng);
      if (!onMap) {
        marker.addTo(map);
        onMap = true;
      }
      onHighlight?.(point.lat, point.lon);
      if (reveal) revealPoint?.(latlng, { remember: pinned, follow: true });
    }
  }

  function clear() {
    cancelTouchAutoClear();
    touchReadoutVisible = false;
    resetHoverGate();
    revealPoint?.(null, { follow: true });
    if (frame) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
    queued = null;
    guide.hidden = true;
    dot.hidden = true;
    if (heart) heart.dot.hidden = true;
    if (heart) heart.value.hidden = true;
    readout.hidden = true;
    if (onMap) {
      marker.remove();
      onMap = false;
    }
    onHighlight?.(null, null);
    current = null;
  }

  function schedule(clientX, clientY) {
    updateHoverGate(clientX, clientY);
    queued = clientX;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (queued !== null) place(distanceAt(queued), { reveal: hoverRevealArmed });
      queued = null;
    });
  }

  function formatRangeStats(stats) {
    if (!stats) return '';
    const parts = [formatDistance(stats.distanceMeters)];
    if (stats.ascent !== null && stats.descent !== null) {
      const eleUnit = t(isImperial() ? 'unit.ft' : 'unit.m');
      const toEle = (meters) => Math.round(isImperial() ? meters * FEET_PER_METER : meters);
      const ascentVal = toEle(stats.ascent);
      const descentVal = toEle(stats.descent);
      if (ascentVal > 0 && descentVal > 0) parts.push(`+${ascentVal} / -${descentVal} ${eleUnit}`);
      else if (ascentVal > 0) parts.push(`+${ascentVal} ${eleUnit}`);
      else if (descentVal > 0) parts.push(`-${descentVal} ${eleUnit}`);
    }
    if (stats.avgGrade !== null) {
      const sign = stats.avgGrade > 0 ? '+' : '';
      parts.push(`${sign}${(stats.avgGrade * 100).toFixed(1)}%`);
    }
    if (stats.durationSeconds !== null) parts.push(formatTimer(stats.durationSeconds));
    if (stats.avgSpeedMps !== null) parts.push(formatSpeed(stats.avgSpeedMps));
    if (stats.avgHeartRate !== null) parts.push(`${stats.avgHeartRate} bpm`);
    return parts.join(' \u00b7 ');
  }

  let activeRange = null;
  function clearRange() {
    if (!activeRange && !state.hasActiveRange?.()) return;
    activeRange = null;
    state.clearSplitFocus();
    onRangeSelect?.(null);
  }

  state.setBrushCropHandler?.((fromMeters, toMeters) => {
    clearRange();
    onCropRange?.(fromMeters, toMeters);
  });

  state.setClimbHandler?.((climb) => {
    if (isEditingSuspended()) return;
    if (!climb) {
      clearRange();
      return;
    }
    const stats = summariseRange(points, samples, climb.fromMeters, climb.toMeters, {
      segments: state.segments,
    });
    activeRange = { fromMeters: climb.fromMeters, toMeters: climb.toMeters, source: 'climb', index: climb.index, climb };
    state.setClimbFocus?.(climb, formatRangeStats(stats), clearRange);
    onRangeSelect?.({ ...climb, source: 'climb', focusMap: true });
  });

  state.setDayHandler?.((day) => {
    if (isEditingSuspended()) return;
    if (!day) {
      clearRange();
      return;
    }
    activeRange = { fromMeters: day.fromMeters, toMeters: day.toMeters, source: 'day', index: day.index };
    state.setDayFocus?.(day, '', clearRange);
    onRangeSelect?.({ fromMeters: day.fromMeters, toMeters: day.toMeters, source: 'day', index: day.index, focusMap: true });
  });

  let drag = null;
  let brushFrame = 0;
  let queuedBrushX = null;
  let touchLongPressTimer = 0;
  let touchAutoClearTimer = 0;
  let touchReadoutVisible = false;
  const TOUCH_SCRUB_DISMISS_MS = 1200;
  const TOUCH_TAP_DISMISS_MS = 2500;

  function cancelTouchAutoClear() {
    if (touchAutoClearTimer) {
      clearTimeout(touchAutoClearTimer);
      touchAutoClearTimer = 0;
    }
  }

  function scheduleTouchAutoClear(delayMs) {
    cancelTouchAutoClear();
    touchReadoutVisible = true;
    touchAutoClearTimer = setTimeout(() => {
      touchAutoClearTimer = 0;
      touchReadoutVisible = false;
      if (!drag && !pinned) clear();
    }, delayMs);
  }

  function cancelTouchLongPress() {
    if (touchLongPressTimer) {
      clearTimeout(touchLongPressTimer);
      touchLongPressTimer = 0;
    }
    plot.classList.remove('is-touch-brushing');
  }

  function cancelBrushFrame() {
    if (brushFrame) {
      cancelAnimationFrame(brushFrame);
      brushFrame = 0;
    }
    queuedBrushX = null;
  }

  function applyBrush(startDist, endDist, finalize) {
    const from = Math.min(startDist, endDist);
    const to = Math.max(startDist, endDist);
    const stats = summariseRange(points, samples, from, to, {
      segments: state.segments,
    });
    if (!stats) return false;
    activeRange = { fromMeters: stats.fromMeters, toMeters: stats.toMeters, source: 'brush' };
    state.setBrushFocus?.(stats, formatRangeStats(stats), clearRange);
    if (finalize) {
      onRangeSelect?.({ fromMeters: stats.fromMeters, toMeters: stats.toMeters, source: 'brush', focusMap: false });
    }
    return true;
  }

  const onWindowPointerMove = (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const dx = Math.abs(event.clientX - drag.startX);
    if (drag.isTouch) {
      if (drag.detailScroll) {
        if (dx >= 8 || Math.abs(event.clientY - drag.startY) >= 8) {
          drag.scrollCancelled = true;
        }
        return;
      }
      if (drag.touchMode === 'pending' && dx >= 6) {
        cancelTouchLongPress();
        drag.touchMode = 'scrub';
        clearRange();
      }
      if (drag.touchMode === 'scrub') {
        queuedBrushX = event.clientX;
        if (!brushFrame) {
          brushFrame = requestAnimationFrame(() => {
            brushFrame = 0;
            if (drag?.touchMode === 'scrub' && queuedBrushX !== null) {
              place(distanceAt(queuedBrushX), { reveal: true });
            }
            queuedBrushX = null;
          });
        }
        return;
      }
      if (drag.touchMode === 'brush') {
        queuedBrushX = event.clientX;
        if (!brushFrame) {
          brushFrame = requestAnimationFrame(() => {
            brushFrame = 0;
            if (drag?.touchMode === 'brush' && queuedBrushX !== null) {
              applyBrush(drag.startDist, distanceAt(queuedBrushX), false);
            }
            queuedBrushX = null;
          });
        }
      }
      return;
    }
    if (!drag.active && dx >= 6) {
      drag.active = true;
      pinned = false;
      plot.classList.remove('pinned');
      clear();
    }
    if (drag.active) {
      queuedBrushX = event.clientX;
      if (!brushFrame) {
        brushFrame = requestAnimationFrame(() => {
          brushFrame = 0;
          if (drag?.active && queuedBrushX !== null) {
            applyBrush(drag.startDist, distanceAt(queuedBrushX), false);
          }
          queuedBrushX = null;
        });
      }
    }
  };

  const onWindowPointerUp = (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const finished = drag;
    drag = null;
    cancelTouchLongPress();
    cancelBrushFrame();
    removeEventListener('pointermove', onWindowPointerMove);
    removeEventListener('pointerup', onWindowPointerUp);
    removeEventListener('pointercancel', onWindowPointerUp);
    if (finished.isTouch) {
      if (finished.detailScroll) {
        if (event.type === 'pointercancel' || finished.scrollCancelled) return;
        measureChart();
        if (finished.hadTouchReadout) {
          pinned = false;
          plot.classList.remove('pinned');
          clear();
          return;
        }
        place(distanceAt(event.clientX), { reveal: true });
        pinned = false;
        plot.classList.remove('pinned');
        scheduleTouchAutoClear(TOUCH_TAP_DISMISS_MS);
        return;
      }
      if (event.type === 'pointercancel') {
        clear();
        return;
      }
      if (finished.touchMode === 'brush') {
        const endDist = distanceAt(event.clientX);
        if (Math.abs(event.clientX - finished.startX) >= 6 && applyBrush(finished.startDist, endDist, true)) {
          return;
        }
        clearRange();
        place(finished.startDist, { reveal: true });
        pinned = false;
        plot.classList.remove('pinned');
        scheduleTouchAutoClear(TOUCH_TAP_DISMISS_MS);
        return;
      }
      if (finished.touchMode === 'scrub') {
        place(distanceAt(event.clientX), { reveal: true });
        pinned = false;
        plot.classList.remove('pinned');
        scheduleTouchAutoClear(TOUCH_SCRUB_DISMISS_MS);
        return;
      }
      if (finished.hadTouchReadout) {
        pinned = false;
        plot.classList.remove('pinned');
        clear();
        return;
      }
      place(distanceAt(event.clientX), { reveal: true });
      pinned = false;
      plot.classList.remove('pinned');
      scheduleTouchAutoClear(TOUCH_TAP_DISMISS_MS);
      return;
    }
    if (finished.active) {
      const endDist = distanceAt(event.clientX);
      if (Math.abs(event.clientX - finished.startX) >= 6 && applyBrush(finished.startDist, endDist, true)) {
        return;
      }
      clearRange();
      return;
    }
    if (event.type === 'pointercancel') return;
    place(distanceAt(event.clientX));
    pinned = !pinned;
    plot.classList.toggle('pinned', pinned);
  };

  const OUTSIDE_CONTROL_SELECTOR = [
    '.leaflet-control',
    '.leaflet-popup',
    '.map-attrib-pill',
    '.toolbox-panel',
    '.layer-source-menu',
    '.waypoint-overview',
    '#info',
    '#splits',
    '#track-selector',
    '.photo-viewer',
    '.map3d-popup',
    '.compare-banner',
  ].join(', ');
  const OUTSIDE_TAP_MAX_PX = 5;
  let outsideTap = null;

  const onDocumentPointerDown = (event) => {
    outsideTap = null;
    if (event.button !== 0 || !state.hasActiveRange?.()) return;
    if (!(event.target instanceof Node)) return;
    if (box && box.contains(event.target)) return;
    if (event.target instanceof Element && event.target.closest(OUTSIDE_CONTROL_SELECTOR)) return;
    outsideTap = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
  };

  const onDocumentPointerMove = (event) => {
    if (!outsideTap || event.pointerId !== outsideTap.pointerId) return;
    if (Math.hypot(event.clientX - outsideTap.x, event.clientY - outsideTap.y) >= OUTSIDE_TAP_MAX_PX) {
      outsideTap = null;
    }
  };

  const onDocumentPointerUp = (event) => {
    if (!outsideTap || event.pointerId !== outsideTap.pointerId) return;
    const dist = Math.hypot(event.clientX - outsideTap.x, event.clientY - outsideTap.y);
    outsideTap = null;
    if (dist < OUTSIDE_TAP_MAX_PX && state.hasActiveRange?.()) {
      clearRange();
    }
  };

  const onDocumentPointerCancel = (event) => {
    if (outsideTap && event.pointerId === outsideTap.pointerId) outsideTap = null;
  };

  const onDocumentKeyDown = (event) => {
    if (event.key === 'Escape' && state.hasActiveRange?.()) {
      event.preventDefault();
      clearRange();
    }
  };

  document.addEventListener('pointerdown', onDocumentPointerDown);
  document.addEventListener('pointermove', onDocumentPointerMove);
  document.addEventListener('pointerup', onDocumentPointerUp);
  document.addEventListener('pointercancel', onDocumentPointerCancel);
  document.addEventListener('keydown', onDocumentKeyDown);

  /** @type {{ isActive: () => boolean, onSeekStart: (() => void) | null, onSeek: ((dist: number) => void) | null, onSeekEnd: (() => void) | null }} */
  let playbackScrubHandlers = {
    isActive: () => false,
    onSeekStart: null,
    onSeek: null,
    onSeekEnd: null,
  };
  let playbackDragPointerId = null;
  let playbackDragFrame = 0;
  let queuedPlaybackDragX = null;

  function cancelPlaybackDragFrame() {
    if (playbackDragFrame) {
      cancelAnimationFrame(playbackDragFrame);
      playbackDragFrame = 0;
    }
    queuedPlaybackDragX = null;
  }

  const onPlaybackDragMove = (event) => {
    if (playbackDragPointerId === null || event.pointerId !== playbackDragPointerId) return;
    queuedPlaybackDragX = event.clientX;
    if (!playbackDragFrame) {
      playbackDragFrame = requestAnimationFrame(() => {
        playbackDragFrame = 0;
        if (playbackDragPointerId !== null && queuedPlaybackDragX !== null) {
          playbackScrubHandlers.onSeek?.(distanceAt(queuedPlaybackDragX));
        }
        queuedPlaybackDragX = null;
      });
    }
  };

  const onPlaybackDragUp = (event) => {
    if (playbackDragPointerId === null || event.pointerId !== playbackDragPointerId) return;
    const finalX = queuedPlaybackDragX;
    playbackDragPointerId = null;
    cancelPlaybackDragFrame();
    removeEventListener('pointermove', onPlaybackDragMove);
    removeEventListener('pointerup', onPlaybackDragUp);
    removeEventListener('pointercancel', onPlaybackDragUp);
    if (finalX !== null) playbackScrubHandlers.onSeek?.(distanceAt(finalX));
    playbackScrubHandlers.onSeekEnd?.();
  };

  svg.addEventListener('pointermove', (event) => {
    if (!drag && !pinned && !playbackScrubHandlers.isActive()) schedule(event.clientX, event.clientY);
  });
  svg.addEventListener('pointerleave', () => {
    resetHoverGate();
    if (!drag && !pinned && !playbackScrubHandlers.isActive()) clear();
  });
  svg.addEventListener('pointerdown', (event) => {
    if (isEditingSuspended()) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    measureChart();
    const isTouch = event.pointerType === 'touch';
    const detailScroll = isTouch && Boolean(box?.classList.contains('is-mobile-detail-scroll'));
    if (!detailScroll) event.preventDefault();
    if (playbackScrubHandlers.isActive()) {
      playbackDragPointerId = event.pointerId;
      playbackScrubHandlers.onSeekStart?.();
      playbackScrubHandlers.onSeek?.(distanceAt(event.clientX));
      addEventListener('pointermove', onPlaybackDragMove);
      addEventListener('pointerup', onPlaybackDragUp);
      addEventListener('pointercancel', onPlaybackDragUp);
      return;
    }
    const startDist = distanceAt(event.clientX);
    const hadTouchReadout = isTouch && touchReadoutVisible;
    if (isTouch) cancelTouchAutoClear();
    drag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startDist,
      active: false,
      isTouch,
      detailScroll,
      scrollCancelled: false,
      hadTouchReadout,
      touchMode: isTouch ? 'pending' : 'mouse',
    };
    if (isTouch && !detailScroll) {
      touchReadoutVisible = true;
      place(startDist, { reveal: true });
      cancelTouchLongPress();
      const pointerId = event.pointerId;
      touchLongPressTimer = setTimeout(() => {
        touchLongPressTimer = 0;
        if (!drag || drag.pointerId !== pointerId || drag.touchMode !== 'pending') return;
        drag.touchMode = 'brush';
        drag.active = true;
        pinned = false;
        plot.classList.remove('pinned');
        plot.classList.add('is-touch-brushing');
        clear();
        try { navigator.vibrate?.(15); } catch { /* ignore */ }
      }, 320);
    }
    addEventListener('pointermove', onWindowPointerMove);
    addEventListener('pointerup', onWindowPointerUp);
    addEventListener('pointercancel', onWindowPointerUp);
  });

  let playbackArrow = null;
  let playbackArrowOnMap = false;
  let userCameraHandler = null;
  const onUserMapMoveStart = () => {
    if (playbackArrowOnMap) userCameraHandler?.();
    if (touchReadoutVisible && !drag) clear();
  };
  const onMapClickDismissTouch = () => {
    if (touchReadoutVisible && !drag) clear();
  };
  map.on('dragstart', onUserMapMoveStart);
  map.on('zoomstart', onUserMapMoveStart);
  map.on('click', onMapClickDismissTouch);

  function hidePlaybackArrow() {
    if (playbackFollowActive) {
      playbackFollowActive = false;
      revealPoint?.(null, { follow: true });
    }
    if (playbackArrow && playbackArrowOnMap) {
      playbackArrow.remove();
      playbackArrowOnMap = false;
    }
  }

  let playbackFollowActive = false;
  let playbackMarkerStyle = getSavedPlaybackMarkerStyle();
  let lastPlaybackBearing = 0;
  let lastPlaybackSpeed = 1;
  let lastPlaybackPlaying = false;
  let lastAppliedSpeedStr = '';
  let lastAppliedPaused = null;
  let lastAppliedNode = null;

  function syncPlaybackElementState(elNode) {
    if (!elNode) return;
    const speedStr = String(mapPlaybackAnimSpeed(lastPlaybackSpeed));
    const paused = !lastPlaybackPlaying;
    if (elNode !== lastAppliedNode || speedStr !== lastAppliedSpeedStr) {
      elNode.style.setProperty('--pb-speed', speedStr);
      lastAppliedSpeedStr = speedStr;
    }
    if (elNode !== lastAppliedNode || paused !== lastAppliedPaused) {
      elNode.classList.toggle('is-paused', paused);
      lastAppliedPaused = paused;
    }
    lastAppliedNode = elNode;
  }

  /** @type {((styleId: string, opts?: any) => string) | null} */
  let renderMarkerHtml = null;
  let markerModulePromise = null;
  function ensureMarkerRenderer() {
    if (renderMarkerHtml) return Promise.resolve(renderMarkerHtml);
    if (!markerModulePromise) {
      markerModulePromise = import('./playback-marker.js').then((mod) => {
        renderMarkerHtml = mod.playbackMarkerHtml;
        if (playbackArrow && playbackArrowOnMap) {
          playbackArrow.setIcon(buildPlaybackDivIcon(playbackMarkerStyle));
          const elNode = playbackArrow.getElement();
          updatePlaybackMarkerBearing(elNode, lastPlaybackBearing);
          syncPlaybackElementState(elNode);
        }
        return renderMarkerHtml;
      }).catch(() => {
        markerModulePromise = null;
        return null;
      });
    }
    return markerModulePromise;
  }

  function buildPlaybackDivIcon(styleId) {
    if (!renderMarkerHtml) ensureMarkerRenderer();
    return L.divIcon({
      className: 'playback-map-arrow',
      html: renderMarkerHtml ? renderMarkerHtml(styleId, { size: 36 }) : '<span class="playback-marker-loading"></span>',
      iconSize: [36, 36],
      iconAnchor: [18, 18],
    });
  }

  function setPlaybackPlaying(isPlaying) {
    lastPlaybackPlaying = Boolean(isPlaying);
    syncPlaybackElementState(playbackArrow?.getElement?.());
  }

  function setPlaybackMarkerStyle(styleId) {
    playbackMarkerStyle = normalizePlaybackMarkerStyle(styleId);
    if (playbackArrow) {
      playbackArrow.setIcon(buildPlaybackDivIcon(playbackMarkerStyle));
      const elNode = playbackArrow.getElement();
      updatePlaybackMarkerBearing(elNode, lastPlaybackBearing);
      syncPlaybackElementState(elNode);
    }
  }

  function showPlaybackAt(
    distanceMeters,
    {
      lat = null,
      lon = null,
      ele = null,
      bearingDeg = 0,
      speed = 1,
      follow = false,
      active2D = true,
      isPlaying = true,
      profileHidden = false,
    } = {},
  ) {
    if (pinned) {
      pinned = false;
      plot.classList.remove('pinned');
    }
    if (!profileHidden) {
      place(distanceMeters, { reveal: false, highlight: false, deferMeasure: true });
      // Override profile guide/dot with continuous interpolated position so cursor glides smoothly
      if (total > 0 && chartRect.width > 0) {
        const clampedDist = Math.max(0, Math.min(total, distanceMeters));
        const x = (clampedDist / total) * chartRect.width;
        guide.style.transform = `translate3d(${x}px, 0, 0)`;
        if (Number.isFinite(ele)) {
          const y = (yOf(ele) / 100) * chartRect.height;
          dot.style.transform = `translate3d(${x}px, ${y}px, 0)`;
          dot.hidden = false;
        }
      }
    }
    const hasInterpLatLng = Number.isFinite(lat) && Number.isFinite(lon);
    if ((!hasInterpLatLng && !current) || !active2D) {
      hidePlaybackArrow();
      return;
    }
    if (onMap) {
      marker.remove();
      onMap = false;
    }
    const latlng = hasInterpLatLng ? [lat, lon] : [current.lat, current.lon];
    if (!playbackArrow) {
      playbackArrow = L.marker(latlng, {
        interactive: false,
        keyboard: false,
        zIndexOffset: 900,
        icon: buildPlaybackDivIcon(playbackMarkerStyle),
      });
    } else {
      playbackArrow.setLatLng(latlng);
    }
    if (!playbackArrowOnMap) {
      playbackArrow.addTo(map);
      playbackArrowOnMap = true;
    }
    lastPlaybackBearing = Number(bearingDeg || 0);
    lastPlaybackSpeed = Number.isFinite(speed) && speed > 0 ? speed : 1;
    lastPlaybackPlaying = Boolean(isPlaying);
    const elNode = playbackArrow.getElement();
    updatePlaybackMarkerBearing(elNode, lastPlaybackBearing);
    syncPlaybackElementState(elNode);
    if (follow && !map._animatingZoom && !map._wheelZooming) {
      playbackFollowActive = true;
      revealPoint?.(latlng, { remember: false, follow: true });
    } else if (playbackFollowActive) {
      playbackFollowActive = false;
      revealPoint?.(null, { follow: true });
    }
  }

  return {
    at: (meters) => place(meters),
    hide: () => {
      hidePlaybackArrow();
      clear();
    },
    unpin: () => {
      pinned = false;
      plot.classList.remove('pinned');
      hidePlaybackArrow();
      clear();
    },
    point: () => current,
    pinned: () => pinned,
    brushRange: () => activeRange,
    clearRange,
    showPlaybackAt,
    setPlaybackPlaying,
    setPlaybackMarkerStyle,
    clearPlayback: () => {
      if (pinned) {
        pinned = false;
        plot.classList.remove('pinned');
      }
      playbackFollowActive = false;
      hidePlaybackArrow();
      clear();
    },
    setUserCameraHandler: (fn) => {
      userCameraHandler = typeof fn === 'function' ? fn : null;
    },
    setPlaybackScrubHandlers: (handlers = {}) => {
      playbackScrubHandlers = {
        isActive: typeof handlers.isActive === 'function' ? handlers.isActive : () => false,
        onSeekStart: typeof handlers.onSeekStart === 'function' ? handlers.onSeekStart : null,
        onSeek: typeof handlers.onSeek === 'function' ? handlers.onSeek : null,
        onSeekEnd: typeof handlers.onSeekEnd === 'function' ? handlers.onSeekEnd : null,
      };
    },
    refresh: () => {
      measureChart();
      if (current) place(current.along);
      if (activeRange && (activeRange.source === 'brush' || activeRange.source === 'climb')) {
        const stats = summariseRange(points, samples, activeRange.fromMeters, activeRange.toMeters, {
          segments: state.segments,
        });
        if (stats) {
          if (activeRange.source === 'brush') {
            state.setBrushFocus?.(stats, formatRangeStats(stats), clearRange);
          } else if (activeRange.climb) {
            state.setClimbFocus?.(activeRange.climb, formatRangeStats(stats), clearRange);
          }
        }
      }
    },
    refreshTheme: () => {
      readoutWidth = 0;
      readoutHeight = 0;
      marker.setStyle(scrubMarkerStyle());
    },
    destroy: () => {
      map.off('dragstart', onUserMapMoveStart);
      map.off('zoomstart', onUserMapMoveStart);
      map.off('click', onMapClickDismissTouch);
      cancelTouchAutoClear();
      cancelTouchLongPress();
      cancelBrushFrame();
      cancelPlaybackDragFrame();
      removeEventListener('pointermove', onPlaybackDragMove);
      removeEventListener('pointerup', onPlaybackDragUp);
      removeEventListener('pointercancel', onPlaybackDragUp);
      playbackDragPointerId = null;
      drag = null;
      lastSolarCacheKey = '';
      lastSolarInfo = null;
      hidePlaybackArrow();
      playbackArrow = null;
      if (frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
      queued = null;
      clear();
      if (onMap) {
        marker.remove();
        onMap = false;
      }
      chartResize?.disconnect();
      removeEventListener('resize', measureChart);
      removeEventListener('pointermove', onWindowPointerMove);
      removeEventListener('pointerup', onWindowPointerUp);
      removeEventListener('pointercancel', onWindowPointerUp);
      document.removeEventListener('pointerdown', onDocumentPointerDown);
      document.removeEventListener('pointermove', onDocumentPointerMove);
      document.removeEventListener('pointerup', onDocumentPointerUp);
      document.removeEventListener('pointercancel', onDocumentPointerCancel);
      document.removeEventListener('keydown', onDocumentKeyDown);
    },
  };
}

export function createProfileController({
  L,
  el,
  localized,
  t,
  formatters,
  formatDistance,
  formatSpeed,
  formatTimer,
  photosOf,
  getPinsShown,
  setProfilePins,
  getStops,
  focusStop,
  revealPoint,
  onHighlight,
  onLayoutChange,
  onRangeSelect,
  onCropRange,
  isEditingSuspended = () => false,
}) {
  const renderProfile = createProfileChart({
    el,
    localized,
    t,
    formatDistance,
    photosOf,
    getPinsShown,
    setPins: setProfilePins,
    onLayoutChange,
  });

  return {
    read(gpx, routeModel = null) {
      const model = routeModel || createRouteModel(gpx);
      const points = trackPoints(model);
      const samples = points.filter((point) => point.ele !== undefined);
      if (samples.length < 2) return null;
      const analysed = analyse(samples);
      return {
        points,
        ...analysed,
        heartRate: heartRateData(points),
        climbs: detectClimbs(analysed.samples, analysed.cells, { segments: analysed.segments }),
      };
    },
    render(gpx, data) {
      return renderProfile(gpx, data);
    },
    attach(map, state) {
      return attachScrub({
        L,
        map,
        state,
        formatters,
        formatDistance,
        formatSpeed,
        formatTimer,
        t,
        getStops,
        focusStop,
        revealPoint,
        onHighlight,
        onRangeSelect,
        onCropRange,
        isEditingSuspended,
      });
    },
  };
}
