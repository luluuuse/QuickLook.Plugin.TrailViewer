import { distanceMeters } from './geo.js';
import { isMobilePlatform } from './mobile-compat.js';
import { createSnapIndicator } from './snap-indicator.js';
import { createPointIndex } from './spatial.js';

export const SNAP_PIXELS = 14;

const SNAP_PRIORITY = Object.freeze({
  marker: 3,
  measure: 2,
  track: 1,
});

/**
 * @param {{lat:number, lon:number}[][]} sections
 */
export function measurementSummary(sections) {
  const segmentMeters = sections.map((points) => {
    let total = 0;
    for (let index = 1; index < points.length; index += 1) {
      total += distanceMeters(points[index - 1], points[index]);
    }
    return total;
  });
  return {
    segmentMeters,
    totalMeters: segmentMeters.reduce((sum, value) => sum + value, 0),
    pointCount: sections.reduce((sum, points) => sum + points.length, 0),
    sectionCount: sections.filter((points) => points.length > 0).length,
  };
}

/**
 * Pick the closest target within the snap radius. Exact ties follow marker > measure > track so
 * explicit waypoints win over measured vertices, which win over dense track samples.
 *
 * @template {{ kind: string, distancePixels: number }} T
 * @param {T[]} candidates
 * @returns {T | null}
 */
export function chooseSnap(candidates) {
  let best = null;
  for (const candidate of candidates) {
    if (!(candidate.distancePixels <= SNAP_PIXELS)) continue;
    const rank = SNAP_PRIORITY[candidate.kind] || 0;
    const bestRank = best ? (SNAP_PRIORITY[best.kind] || 0) : -1;
    if (!best
      || candidate.distancePixels < best.distancePixels
      || (candidate.distancePixels === best.distancePixels && rank > bestRank)) {
      best = candidate;
    }
  }
  return best;
}

/**
 * Draws the user-created measurement sections and owns snapping. Map panning and wheel zoom stay entirely
 * with Leaflet; only the context menu commits a point.
 */
export function createMeasurement({
  L,
  map,
  t,
  formatDistance,
  gpx,
  segments,
  waypointIndex: sharedWaypointIndex,
  onLayoutChange,
}) {
  let waypointIndex = null;
  let trackIndex = null;
  const layer = L.layerGroup().addTo(map);
  const previewLayer = L.layerGroup().addTo(map);
  const snapIndicator = createSnapIndicator({
    L,
    map,
    t,
    labelClassName: 'snap-label measure-snap-label',
  });
  const listeners = new Set();
  let sections = [];
  let current = null;
  let active = false;
  let hover = null;
  let hoverLine = null;
  let hoverLineColor = '';
  let moveFrame = 0;
  const undoStack = [];
  let redoStack = [];

  function getWaypointIndex() {
    const live = sharedWaypointIndex?.();
    if (live) return live;
    if (!waypointIndex) {
      waypointIndex = createPointIndex(gpx.waypoints || []);
    }
    return waypointIndex;
  }

  function getTrackIndex() {
    if (!trackIndex) {
      const trackPoints = [];
      for (const segment of segments) {
        for (const point of segment.points) trackPoints.push(point);
      }
      trackIndex = createPointIndex(trackPoints);
    }
    return trackIndex;
  }

  function snapshot() {
    return {
      sections: sections.map((section) => section.points.map((point) => ({ ...point }))),
      currentIndex: current ? sections.indexOf(current) : -1,
    };
  }

  function restore(state) {
    sections = state.sections.map((points) => ({ points }));
    current = state.currentIndex >= 0 ? sections[state.currentIndex] : null;
  }

  function remember() {
    undoStack.push(snapshot());
    redoStack = [];
  }

  function notify() {
    const summary = measurementSummary(sections.map((section) => section.points));
    for (const listener of listeners) listener(summary);
    onLayoutChange?.();
  }

  function sectionLabel(points, currentSection) {
    const last = points[points.length - 1];
    if (!last) return null;
    const meter = measurementSummary([points]).totalMeters;
    return L.marker([last.lat, last.lon], {
      interactive: false,
      keyboard: false,
      icon: L.divIcon({
        className: currentSection ? 'measure-section-label current' : 'measure-section-label',
        html: `<span>${formatDistance(meter)}</span>`,
        iconAnchor: [-10, 2],
      }),
    });
  }

  function measurePalette() {
    const root = typeof document !== 'undefined' ? document.documentElement : null;
    const theme = root?.dataset?.theme || '';
    const isLight = theme === 'swiss' || theme === 'nordic'
      || (theme === 'ios' && root?.dataset?.mapTone === 'light');
    if (isLight) {
      return {
        line: '#0369a1',
        preview: '#0284c7',
        casing: '#ffffff',
        snap: '#d97706',
      };
    }
    return {
      line: '#72e7ff',
      preview: '#bdf4ff',
      casing: '#07141a',
      snap: '#fff2a8',
    };
  }

  function draw() {
    layer.clearLayers();
    const pal = measurePalette();
    sections.forEach((section) => {
      const points = section.points;
      if (points.length > 1) {
        const latLngs = points.map((point) => [point.lat, point.lon]);
        L.polyline(latLngs, {
          color: pal.casing,
          weight: 7,
          opacity: 0.82,
          interactive: false,
          className: 'measure-line',
        }).addTo(layer);
        L.polyline(latLngs, {
          color: pal.line,
          weight: 3,
          opacity: 1,
          interactive: false,
          className: 'measure-line',
        }).addTo(layer);
        sectionLabel(points, section === current)?.addTo(layer);
      }
      points.forEach((point, pointIndex) => {
        const snapped = point.kind !== 'free';
        L.circleMarker([point.lat, point.lon], {
          radius: snapped ? 5 : 4,
          color: snapped ? pal.snap : pal.casing,
          weight: snapped ? 2.5 : 2,
          fillColor: pal.line,
          fillOpacity: 1,
          interactive: false,
          className: 'measure-vertex',
          pane: 'markerPane',
        }).addTo(layer);
        if (pointIndex === points.length - 1) {
          L.circleMarker([point.lat, point.lon], {
            radius: 10,
            color: pal.line,
            weight: 1.5,
            opacity: 0.7,
            fill: false,
            interactive: false,
            pane: 'markerPane',
          }).addTo(layer);
        }
      });
    });
    if (hover) paintHover(hover);
  }

  function nearest(index, latlng, kind) {
    if (!index) return null;
    const lon = Number(latlng.lng ?? latlng.lon);
    const point = index.nearest({ lat: Number(latlng.lat), lon });
    if (!point) return null;
    const target = map.latLngToContainerPoint(latlng);
    const pointScreen = map.latLngToContainerPoint([point.lat, point.lon]);
    return {
      lat: point.lat,
      lon: point.lon,
      ele: point.ele,
      kind,
      distancePixels: target.distanceTo(pointScreen),
    };
  }

  function nearestMeasured(latlng) {
    if (sections.length === 0) return null;
    const lat = Number(latlng.lat);
    const lon = Number(latlng.lng ?? latlng.lon);
    const targetScreen = map.latLngToContainerPoint([lat, lon]);
    const last = current?.points.length ? current.points[current.points.length - 1] : null;
    let best = null;
    for (const section of sections) {
      for (const point of section.points) {
        if (last && distanceMeters(last, point) < 0.01) continue;
        const pointScreen = map.latLngToContainerPoint([point.lat, point.lon]);
        const distancePixels = targetScreen.distanceTo(pointScreen);
        if (!best || distancePixels < best.distancePixels) {
          best = {
            lat: point.lat,
            lon: point.lon,
            ele: point.ele,
            kind: 'measure',
            distancePixels,
          };
        }
      }
    }
    return best;
  }

  function snapAt(latlng) {
    const candidates = [
      nearest(getWaypointIndex(), latlng, 'marker'),
      nearestMeasured(latlng),
      nearest(getTrackIndex(), latlng, 'track'),
    ].filter((c) => c !== null);
    return chooseSnap(candidates) || {
      lat: Number(latlng.lat),
      lon: Number(latlng.lng ?? latlng.lon),
      kind: 'free',
      distancePixels: Infinity,
    };
  }

  function snapMarkerAt(latlng) {
    const marker = nearest(getWaypointIndex(), latlng, 'marker');
    return chooseSnap(marker ? [marker] : []) || {
      lat: Number(latlng.lat),
      lon: Number(latlng.lng ?? latlng.lon),
      kind: 'free',
      distancePixels: Infinity,
    };
  }

  function snapCoordinateAt(latlng) {
    const candidates = [
      nearest(getWaypointIndex(), latlng, 'marker'),
      nearest(getTrackIndex(), latlng, 'track'),
    ].filter((c) => c !== null);
    return chooseSnap(candidates) || {
      lat: Number(latlng.lat),
      lon: Number(latlng.lng ?? latlng.lon),
      kind: 'free',
      distancePixels: Infinity,
    };
  }

  function hideHover() {
    if (moveFrame) {
      cancelAnimationFrame(moveFrame);
      moveFrame = 0;
    }
    hover = null;
    if (hoverLine) {
      previewLayer.removeLayer(hoverLine);
    }
    snapIndicator.hide();
  }

  function paintHover(target) {
    if (!active) return;
    hover = target;
    if (current?.points.length) {
      const last = current.points[current.points.length - 1];
      const pal = measurePalette();
      const latLngs = [[last.lat, last.lon], [target.lat, target.lon]];
      if (!hoverLine) {
        hoverLineColor = pal.preview;
        hoverLine = L.polyline(latLngs, {
          color: pal.preview,
          weight: 2,
          opacity: 0.85,
          dashArray: '5 6',
          interactive: false,
          className: 'measure-preview',
        }).addTo(previewLayer);
      } else {
        if (hoverLineColor !== pal.preview) {
          hoverLineColor = pal.preview;
          hoverLine.setStyle({ color: pal.preview });
        }
        hoverLine.setLatLngs(latLngs);
        if (!previewLayer.hasLayer(hoverLine)) hoverLine.addTo(previewLayer);
      }
    } else if (hoverLine) {
      previewLayer.removeLayer(hoverLine);
    }
    snapIndicator.show(target);
  }

  function addAt(latlng) {
    if (!active || !latlng) return null;
    const target = snapAt(latlng);
    const previous = current?.points[current.points.length - 1];
    if (previous && distanceMeters(previous, target) < 0.01) return previous;
    remember();
    if (!current) {
      current = { points: [] };
      sections.push(current);
    }
    current.points.push(target);
    hideHover();
    draw();
    notify();
    return target;
  }

  let panState = null;
  let touchTracker = null;
  let lastMapGestureEnd = 0;

  function onContainerClick(event) {
    if (!active || event.button !== 0) return;
    if (event.target instanceof Element
      && event.target.closest('.leaflet-control, .leaflet-control-container')) {
      return;
    }
    if (isMobilePlatform()) {
      if (Date.now() - lastMapGestureEnd < 200) return;
      if (touchTracker && (touchTracker.moved || touchTracker.multi)) {
        touchTracker = null;
        return;
      }
      touchTracker = null;
    }
    event.preventDefault();
    event.stopPropagation();
    addAt(map.mouseEventToLatLng(event));
  }

  function onContextMenu(event) {
    if (!active) return;
    L.DomEvent.preventDefault(event.originalEvent);
  }

  function flushPan() {
    if (!panState) return;
    panState.frameId = 0;
    const dx = panState.dx;
    const dy = panState.dy;
    if (dx === 0 && dy === 0) return;
    panState.dx = 0;
    panState.dy = 0;
    if (typeof map._rawPanBy === 'function') {
      if (!panState.started) {
        panState.started = true;
        document.body.classList.add('is-map-dragging');
        map.fire('movestart');
      }
      map._rawPanBy([dx, dy]);
      map.fire('move');
    } else {
      map.panBy([dx, dy], { animate: false });
    }
  }

  function clearPan() {
    if (!panState) return;
    const state = panState;
    if (state.frameId) {
      cancelAnimationFrame(state.frameId);
      state.frameId = 0;
    }
    flushPan();
    panState = null;
    map.getContainer().style.cursor = '';
    if (state.started) {
      if (!map._wheelZooming && !map._animatingZoom && !map._panAnim?._inProgress) {
        document.body.classList.remove('is-map-dragging');
      }
      map.fire('moveend');
    }
  }

  const domLifecycle = new AbortController();
  const container = map.getContainer();
  container.addEventListener('click', onContainerClick, { capture: true, signal: domLifecycle.signal });
  container.addEventListener('touchstart', (event) => {
    if (!active) return;
    if (event.touches.length >= 2) {
      touchTracker = { x: 0, y: 0, moved: true, multi: true };
    }
  }, { passive: true, signal: domLifecycle.signal });
  container.addEventListener('pointerdown', (event) => {
    if (!active) return;
    if (event.pointerType === 'touch') {
      if (!event.isPrimary) {
        touchTracker = { x: event.clientX, y: event.clientY, moved: true, multi: true };
      } else {
        touchTracker = { x: event.clientX, y: event.clientY, moved: false, multi: false };
      }
      return;
    }
    if (event.button !== 2 && event.button !== 1) return;
    if (event.target instanceof Element && event.target.closest('.leaflet-control, .leaflet-control-container')) {
      return;
    }
    event.preventDefault();
    panState = { x: event.clientX, y: event.clientY, dx: 0, dy: 0, frameId: 0, started: false };
    hideHover();
    container.style.cursor = 'grabbing';
  }, { signal: domLifecycle.signal });
  window.addEventListener('pointermove', (event) => {
    if (active && event.pointerType === 'touch' && touchTracker && !touchTracker.moved) {
      if (Math.hypot(event.clientX - touchTracker.x, event.clientY - touchTracker.y) > 8) {
        touchTracker.moved = true;
      }
    }
    if (!panState) return;
    const dx = panState.x - event.clientX;
    const dy = panState.y - event.clientY;
    panState.x = event.clientX;
    panState.y = event.clientY;
    if (dx === 0 && dy === 0) return;
    panState.dx += dx;
    panState.dy += dy;
    if (!panState.frameId) {
      panState.frameId = requestAnimationFrame(flushPan);
    }
  }, { signal: domLifecycle.signal });
  window.addEventListener('pointerup', clearPan, { signal: domLifecycle.signal });
  window.addEventListener('pointercancel', clearPan, { signal: domLifecycle.signal });
  window.addEventListener('blur', clearPan, { signal: domLifecycle.signal });

  let pendingHoverLatLng = null;
  function onMouseMove(event) {
    if (!active || panState) return;
    if (event.originalEvent?.target?.closest?.('.leaflet-control')) {
      pendingHoverLatLng = null;
      hideHover();
      return;
    }
    pendingHoverLatLng = event.latlng;
    if (moveFrame) return;
    moveFrame = requestAnimationFrame(() => {
      moveFrame = 0;
      const latlng = pendingHoverLatLng;
      pendingHoverLatLng = null;
      if (active && !panState && latlng) paintHover(snapAt(latlng));
    });
  }

  const onGestureEnd = () => { lastMapGestureEnd = Date.now(); };
  map.on('contextmenu', onContextMenu);
  map.on('mousemove', onMouseMove);
  map.on('mouseout', hideHover);
  map.on('movestart zoomstart', hideHover);
  map.on('moveend zoomend', onGestureEnd);

  function start() {
    getTrackIndex();
    active = true;
    map.closePopup();
    if (map.dragging && !isMobilePlatform()) map.dragging.disable();
    document.body.classList.add('measuring');
    notify();
  }

  function stop() {
    active = false;
    clearPan();
    if (map.dragging) map.dragging.enable();
    document.body.classList.remove('measuring');
    hideHover();
    notify();
  }

  function endSection() {
    if (!current || current.points.length < 2) return false;
    remember();
    current = null;
    hideHover();
    draw();
    notify();
    return true;
  }

  function undo() {
    if (undoStack.length === 0) return false;
    redoStack.push(snapshot());
    restore(undoStack.pop());
    hideHover();
    draw();
    notify();
    return true;
  }

  function redo() {
    if (redoStack.length === 0) return false;
    undoStack.push(snapshot());
    restore(redoStack.pop());
    hideHover();
    draw();
    notify();
    return true;
  }

  function clear() {
    if (sections.length === 0) return false;
    remember();
    sections = [];
    current = null;
    hideHover();
    draw();
    notify();
    return true;
  }

  function relabel() {
    draw();
    snapIndicator.relabel();
    notify();
  }

  function destroy() {
    stop();
    if (moveFrame) {
      cancelAnimationFrame(moveFrame);
      moveFrame = 0;
    }
    pendingHoverLatLng = null;
    domLifecycle.abort();
    map.off('contextmenu', onContextMenu);
    map.off('mousemove', onMouseMove);
    map.off('mouseout', hideHover);
    map.off('movestart zoomstart', hideHover);
    map.off('moveend zoomend', onGestureEnd);
    hoverLine = null;
    hoverLineColor = '';
    layer.remove();
    previewLayer.remove();
    listeners.clear();
  }

  return {
    start,
    stop,
    destroy,
    addAt,
    endSection,
    undo,
    redo,
    clear,
    relabel,
    refreshTheme() {
      if (sections.length) draw();
      if (hover) paintHover(hover);
    },
    /** @param {{ gpx?: any, segments?: any }} [next] */
    updateData(next = {}) {
      const { gpx: nextGpx, segments: nextSegments } = next;
      if (nextGpx) gpx = nextGpx;
      if (nextSegments) segments = nextSegments;
      waypointIndex = null;
      trackIndex = null;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    active: () => active,
    summary: () => measurementSummary(sections.map((section) => section.points)),
    sections: () => sections.map((section) => section.points.map((point) => ({ ...point }))),
    canEndSection: () => Boolean(current && current.points.length >= 2),
    canUndo: () => undoStack.length > 0,
    canRedo: () => redoStack.length > 0,
    indexed: () => Boolean(trackIndex),
    snapAt,
    snapMarker: snapMarkerAt,
    snapCoordinate: snapCoordinateAt,
  };
}
