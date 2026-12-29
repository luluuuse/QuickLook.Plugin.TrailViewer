import { distanceMeters } from './geo.js?v=84f55edf';
import {
  adaptiveDistanceIntervals,
  directionSamples,
  findTrackGaps,
  pathDistance,
  routeDirectionSamples,
  sliceRouteByDistance,
} from './track-analysis.js?v=84f55edf';
import { METERS_PER_MILE, formatDistance, isImperial } from './format.js?v=84f55edf';
import { iconMarkup, symbolMarkup } from './icons.js?v=84f55edf';
import { createRouteModel } from './route-model.js?v=84f55edf';
import {
  computeColorSegments,
  normalizeTrackColorMode,
  trackColorCapabilities,
  trackColorRange,
} from './track-color.js?v=84f55edf';

const COLORS = ['#df2b1d', '#297bb8', '#d98a1c', '#9c3ce6', '#249e58', '#d9367a', '#0c9ea8', '#e67e22'];
const THEME_PALETTES = {
  classic: ['#3b9eff', '#f59e0b', '#34d399', '#ec4899', '#a855f7', '#38bdf8', '#fb7185', '#eab308'],
  slate: ['#f04b3d', '#58aeed', '#f59e0b', '#34d399', '#a855f7', '#ec4899', '#38bdf8', '#eab308'],
  ios: ['#007aff', '#34c759', '#ff9500', '#af52de', '#ff2d55', '#5ac8fa', '#ff3b30', '#5856d6'],
  forest: ['#34d399', '#f3c46b', '#5ac8fa', '#ff7a59', '#b388ff', '#26c6da', '#ff5252', '#ffd54f'],
  nordic: ['#1b65c4', '#0f766e', '#d97706', '#7c3aed', '#e11d48', '#0284c7', '#16a34a', '#ea580c'],
  desert: ['#f59e38', '#f2cf78', '#5ec8e5', '#6fd49a', '#e86f52', '#c49aef', '#ff9aa4', '#81cabe'],
};
const ROUTE_COLOR = '#ffffff';
const NETWORK_LOD_PIXELS = 0.75;
const NETWORK_VIEW_PADDING = 0.25;
const NETWORK_MOVE_THRESHOLD_PX = 120;
const NETWORK_ZOOM_CACHE_LIMIT = 6;
const LONG_TRACK_CANVAS_POINTS = 3000;
const LONG_TRACK_LOD_POINTS = 3000;
const LONG_TRACK_LOD_MAX_ZOOM = 16;
const LONG_TRACK_LOD_PIXELS = 0.75;
const LONG_TRACK_SMOOTH_FACTOR = 1.5;
const LONG_TRACK_CASING_SMOOTH_FACTOR = 2.0;
const CANVAS_BUFFER_PADDING = 0.5;
const MAX_CANVAS_PIXELS = 12_000_000;
const ZOOM_DEBOUNCE_MS = 100;
export const ENDPOINT_STITCH_METERS = 500;

/**
 * Computes viewport-adaptive Canvas buffer padding and physical pixel scale so fullscreen
 * high-DPI viewports stay sharp without allocating huge (>100 MB) GPU canvas backing stores.
 * @param {number} viewportWidth
 * @param {number} viewportHeight
 * @param {number} [devicePixelRatio]
 * @param {number} [basePadding]
 */
export function computeAdaptiveCanvasMetrics(
  viewportWidth,
  viewportHeight,
  devicePixelRatio = 1,
  basePadding = CANVAS_BUFFER_PADDING,
) {
  const maxDim = Math.max(viewportWidth || 0, viewportHeight || 0);
  const padding = maxDim >= 1800
    ? Math.min(basePadding, 0.18)
    : maxDim >= 1300
      ? Math.min(basePadding, 0.3)
      : basePadding;
  const cssW = Math.max(1, Math.round((viewportWidth || 1) * (1 + padding * 2)));
  const cssH = Math.max(1, Math.round((viewportHeight || 1) * (1 + padding * 2)));
  const rawDpr = Math.min(2, Math.max(1, Number.isFinite(devicePixelRatio) ? devicePixelRatio : 1));
  const maxScale = Math.sqrt(MAX_CANVAS_PIXELS / Math.max(1, cssW * cssH));
  const scale = Math.max(1, Math.min(rawDpr, maxScale));
  return { padding, scale };
}

export function createAdaptiveCanvas(L, basePadding = CANVAS_BUFFER_PADDING) {
  const renderer = L.canvas({ padding: basePadding });
  if (!renderer || typeof renderer._update !== 'function' || !L?.Renderer?.prototype?._update) {
    return renderer;
  }
  renderer._update = function updateAdaptiveCanvas() {
    if (this._map?._animatingZoom && this._bounds) return;
    const mapSize = this._map?.getSize?.();
    const dpr = typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1;
    const { padding, scale } = computeAdaptiveCanvasMetrics(
      mapSize?.x || 0,
      mapSize?.y || 0,
      dpr,
      basePadding,
    );
    this.options.padding = padding;
    L.Renderer.prototype._update.call(this);
    const bounds = this._bounds;
    const container = this._container;
    if (!bounds || !container || !this._ctx) return;
    const size = bounds.getSize();
    const width = Math.max(1, Math.round(size.x * scale));
    const height = Math.max(1, Math.round(size.y * scale));
    L.DomUtil.setPosition(container, bounds.min);
    container.width = width;
    container.height = height;
    container.style.width = `${size.x}px`;
    container.style.height = `${size.y}px`;
    this._ctx.setTransform(width / Math.max(1, size.x), 0, 0, height / Math.max(1, size.y), 0, 0);
    this._ctx.translate(-bounds.min.x, -bounds.min.y);
    this.fire('update');
  };
  return renderer;
}

/**
 * Zoom-aware Douglas-Peucker simplification that preserves original point objects
 * (including ele/time/hr) and exact start/end points for colored track modes.
 */
export function lodColorPoints(points, zoom, {
  minPoints = LONG_TRACK_LOD_POINTS,
  maxZoom = LONG_TRACK_LOD_MAX_ZOOM,
  pixelTolerance = LONG_TRACK_LOD_PIXELS,
} = {}) {
  if (!Array.isArray(points) || points.length < minPoints || zoom > maxZoom) {
    return points || [];
  }
  const n = points.length;
  const midLat = points[n >> 1]?.lat || 0;
  const cosLat = Math.max(0.1, Math.cos((midLat * Math.PI) / 180));
  const metersPerPixel = (156543.03392 * cosLat) / (2 ** Math.max(0, zoom));
  const tolMeters = Math.max(1.5, metersPerPixel * pixelTolerance);
  const tolSq = tolMeters * tolMeters;
  const kx = 111320 * cosLat;
  const ky = 111195;
  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    const pt = points[i];
    xs[i] = pt.lon * kx;
    ys[i] = pt.lat * ky;
  }
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack = new Int32Array(n * 2);
  let top = 0;
  stack[top++] = 0;
  stack[top++] = n - 1;
  while (top > 0) {
    const end = stack[--top];
    const start = stack[--top];
    if (end <= start + 1) continue;
    let maxDistSq = -1;
    let maxIdx = -1;
    const ax = xs[start];
    const ay = ys[start];
    const dx = xs[end] - ax;
    const dy = ys[end] - ay;
    const lenSq = dx * dx + dy * dy;
    if (lenSq <= 0) {
      for (let i = start + 1; i < end; i += 1) {
        const rx = xs[i] - ax;
        const ry = ys[i] - ay;
        const dSq = rx * rx + ry * ry;
        if (dSq > maxDistSq) {
          maxDistSq = dSq;
          maxIdx = i;
        }
      }
    } else {
      const invLenSq = 1 / lenSq;
      for (let i = start + 1; i < end; i += 1) {
        const rx = xs[i] - ax;
        const ry = ys[i] - ay;
        let t = (rx * dx + ry * dy) * invLenSq;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
        const ex = rx - t * dx;
        const ey = ry - t * dy;
        const dSq = ex * ex + ey * ey;
        if (dSq > maxDistSq) {
          maxDistSq = dSq;
          maxIdx = i;
        }
      }
    }
    if (maxIdx > start && maxDistSq > tolSq) {
      keep[maxIdx] = 1;
      stack[top++] = start;
      stack[top++] = maxIdx;
      stack[top++] = maxIdx;
      stack[top++] = end;
    }
  }
  const out = [];
  for (let i = 0; i < n; i += 1) {
    if (keep[i]) out.push(points[i]);
  }
  return out.length >= 2 ? out : [points[0], points[n - 1]];
}

/** Merges consecutive colored segments that share the exact same color string. */
export function mergeAdjacentColorSegments(segments) {
  if (!Array.isArray(segments) || segments.length <= 1) return segments || [];
  const merged = [];
  for (const seg of segments) {
    if (!seg?.points || seg.points.length < 2) continue;
    const prev = merged[merged.length - 1];
    if (prev && prev.color === seg.color) {
      const tail = prev.points[prev.points.length - 1];
      const head = seg.points[0];
      const startIdx = (tail && head && tail.lat === head.lat && tail.lon === head.lon) ? 1 : 0;
      for (let i = startIdx; i < seg.points.length; i += 1) {
        prev.points.push(seg.points[i]);
      }
    } else {
      merged.push({ color: seg.color, points: seg.points.slice() });
    }
  }
  return merged;
}

/**
 * Groups colored polyline segments by exact color string so Leaflet renders at most one
 * MultiPolyline per color bucket (<= 24 ramp buckets + optional neutral) instead of one layer per run.
 * @param {Array<{ color: string, latLngs: Array<[number, number]> }>} segments
 * @returns {Array<{ color: string, multiLatLngs: Array<Array<[number, number]>> }>}
 */
export function batchColorSegments(segments) {
  if (!Array.isArray(segments) || segments.length === 0) return [];
  /** @type {Map<string, Array<Array<[number, number]>>>} */
  const buckets = new Map();
  for (const seg of segments) {
    if (!seg?.color || !Array.isArray(seg.latLngs) || seg.latLngs.length < 2) continue;
    let group = buckets.get(seg.color);
    if (!group) {
      group = [];
      buckets.set(seg.color, group);
    }
    group.push(seg.latLngs);
  }
  const out = [];
  for (const [color, multiLatLngs] of buckets.entries()) {
    out.push({ color, multiLatLngs });
  }
  return out;
}

function activeThemeName() {
  return typeof document !== 'undefined' ? (document.documentElement?.dataset?.theme || '') : '';
}

export function trackColorForIndex(index, theme = activeThemeName()) {
  const palette = THEME_PALETTES[theme] || COLORS;
  return palette[index % palette.length];
}

/**
 * Resolves which track groups should render start/end markers.
 * Consecutive track groups whose previous end and next start are within maxStitchMeters are treated
 * as one continuous pause/resume route: intermediate junction markers are suppressed so only the
 * chain's overall start and end remain visible.
 */
export function resolveTrackEndpoints(trackGroups, maxStitchMeters = ENDPOINT_STITCH_METERS) {
  const endpoints = trackGroups.map((group) => {
    const first = group.segments[0]?.points[0] || null;
    const lastLine = group.segments[group.segments.length - 1];
    const last = lastLine?.points[lastLine.points.length - 1] || null;
    return { first, last, showStart: Boolean(first), showEnd: Boolean(last) };
  });
  for (let index = 1; index < endpoints.length; index += 1) {
    const previous = endpoints[index - 1];
    const current = endpoints[index];
    if (!previous.last || !current.first) continue;
    if (distanceMeters(previous.last, current.first) <= maxStitchMeters) {
      previous.showEnd = false;
      current.showStart = false;
    }
  }
  return endpoints;
}

function lineBounds(L, points) {
  let south = Infinity;
  let west = Infinity;
  let north = -Infinity;
  let east = -Infinity;
  for (const point of points) {
    if (point.lat < south) south = point.lat;
    if (point.lat > north) north = point.lat;
    if (point.lon < west) west = point.lon;
    if (point.lon > east) east = point.lon;
  }
  return L.latLngBounds([south, west], [north, east]);
}

function networkLatLngs(L, map, points, zoom) {
  const projected = new Array(points.length);
  const scratch = { lat: 0, lng: 0 };
  for (let index = 0; index < points.length; index += 1) {
    const point = points[index];
    scratch.lat = point.lat;
    scratch.lng = point.lon;
    projected[index] = map.project(scratch, zoom);
  }
  // shortcut: LOD uses the current Web Mercator pixel scale, so a route crossing the antimeridian would
  // need segment splitting if such a network appears.
  return L.LineUtil.simplify(projected, NETWORK_LOD_PIXELS)
    .map((point) => map.unproject(point, zoom));
}

function longTrackLatLngs(L, map, points, zoom, cache) {
  const key = zoom > LONG_TRACK_LOD_MAX_ZOOM ? 'full' : zoom;
  if (cache.has(key)) return cache.get(key);
  let result;
  if (key === 'full' || points.length < LONG_TRACK_LOD_POINTS) {
    result = points.map((point) => [point.lat, point.lon]);
  } else {
    const projected = new Array(points.length);
    const scratch = { lat: 0, lng: 0 };
    for (let index = 0; index < points.length; index += 1) {
      const point = points[index];
      scratch.lat = point.lat;
      scratch.lng = point.lon;
      projected[index] = map.project(scratch, zoom);
    }
    const simplified = L.LineUtil.simplify(projected, LONG_TRACK_LOD_PIXELS);
    result = simplified.map((pt) => {
      const ll = map.unproject(pt, zoom);
      return [ll.lat, ll.lng];
    });
  }
  if (cache.size >= 8) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, result);
  return result;
}

function distanceIcon(L, sample) {
  const imperial = isImperial();
  const unitMeters = imperial ? METERS_PER_MILE : 1000;
  const label = sample.kilometre && sample.distanceMeters >= unitMeters * 0.999
    ? `${Math.round(sample.distanceMeters / unitMeters)} ${imperial ? 'mi' : 'km'}`
    : '';
  return L.divIcon({
    className: 'gpx-distance',
    html: `<span class="gpx-direction" style="--bearing:${sample.bearing.toFixed(1)}deg">`
      + symbolMarkup('direction', { width: 12, height: 12, className: 'data-symbol gpx-direction-symbol' })
      + '</span>'
      + (label ? `<span class="gpx-km">${label}</span>` : ''),
    iconSize: [34, 34],
    iconAnchor: [17, 17],
  });
}

function projectedLength(map, paths) {
  const worldWidth = map.getPixelWorldBounds().getSize().x;
  let total = 0;
  for (const points of paths) {
    if (points.length < 2) continue;
    const step = points.length > 600 ? Math.max(1, Math.floor(points.length / 400)) : 1;
    let prev = map.project({ lat: points[0].lat, lng: points[0].lon });
    for (let i = step; i < points.length; i += step) {
      const curr = map.project({ lat: points[i].lat, lng: points[i].lon });
      let dx = curr.x - prev.x;
      if (Math.abs(dx) > worldWidth / 2) dx -= Math.sign(dx) * worldWidth;
      total += Math.hypot(dx, curr.y - prev.y);
      prev = curr;
    }
    const lastIdx = points.length - 1;
    if (lastIdx % step !== 0) {
      const curr = map.project({ lat: points[lastIdx].lat, lng: points[lastIdx].lon });
      let dx = curr.x - prev.x;
      if (Math.abs(dx) > worldWidth / 2) dx -= Math.sign(dx) * worldWidth;
      total += Math.hypot(dx, curr.y - prev.y);
    }
  }
  return total;
}

function samplesForRoute(entries, intervals) {
  const paths = entries.map((entry) => entry.points);
  const labels = new Set(routeDirectionSamples(paths, {
    interval: intervals.labelIntervalMeters,
  }).map((sample) => Math.round(sample.distanceMeters)));
  const arrows = routeDirectionSamples(paths, {
    interval: intervals.arrowIntervalMeters,
  });
  if (arrows.length === 0) {
    return entries.flatMap((entry) => {
      const length = entry.length ?? pathDistance(entry.points);
      if (length < 20) return [];
      return directionSamples(entry.points, {
        interval: length / 2,
        offset: entry.offset - length / 2,
      }).map((sample) => ({ ...sample, kilometre: false }));
    });
  }
  return arrows.map((sample) => ({
    ...sample,
    kilometre: labels.has(Math.round(sample.distanceMeters)),
  }));
}

function overlaps(box, boxes) {
  return boxes.some((other) => Math.abs(box.x - other.x) < (box.width + other.width) / 2
    && Math.abs(box.y - other.y) < (box.height + other.height) / 2);
}

function gapIcon(L, eventCount) {
  const clustered = eventCount > 1;
  const label = clustered ? `\u00d7${eventCount}` : '!';
  const width = clustered ? Math.max(35, 23 + label.length * 6) : 18;
  return L.divIcon({
    className: clustered ? 'gpx-gap-marker clustered' : 'gpx-gap-marker',
    html: `<span aria-hidden="true">${iconMarkup('warning', { size: 12 })}`
      + `${clustered ? `<b>${label}</b>` : ''}</span>`,
    iconSize: [width, 18],
    iconAnchor: [width / 2, 9],
  });
}

function anomalyWidth(eventCount, detailed) {
  const label = detailed && eventCount > 1 ? `GPS \u00d7${eventCount}` : 'GPS';
  return Math.max(42, 25 + label.length * 6);
}

function anomalyIcon(L, eventCount, detailed) {
  const label = detailed && eventCount > 1 ? `GPS \u00d7${eventCount}` : 'GPS';
  const width = anomalyWidth(eventCount, detailed);
  return L.divIcon({
    className: 'gpx-anomaly-marker',
    html: `<span aria-hidden="true">${iconMarkup('activity', { size: 12 })}<b>${label}</b></span>`,
    iconSize: [width, 18],
    iconAnchor: [width / 2, 9],
  });
}

function gapAnchor(gap) {
  const representative = (gap.rawItems || [gap]).reduce((largest, item) =>
    item.distanceMeters > largest.distanceMeters ? item : largest);
  return representative.distanceMeters >= 10
    ? {
      lat: (representative.from.lat + representative.to.lat) / 2,
      lon: (representative.from.lon + representative.to.lon) / 2,
    }
    : representative.to;
}

function clusterGaps(episodes, map, radiusPixels = 26) {
  const size = map.getSize();
  const clusters = [];
  for (const gap of episodes) {
    const anchor = gapAnchor(gap);
    const point = map.latLngToContainerPoint([anchor.lat, anchor.lon]);
    if (point.x < -30 || point.y < -30 || point.x > size.x + 30 || point.y > size.y + 30) continue;
    const cluster = clusters.find((candidate) =>
      Math.hypot(point.x - candidate.seed.x, point.y - candidate.seed.y) <= radiusPixels);
    if (cluster) {
      cluster.items.push(gap);
      cluster.x = (cluster.x * (cluster.items.length - 1) + point.x) / cluster.items.length;
      cluster.y = (cluster.y * (cluster.items.length - 1) + point.y) / cluster.items.length;
    } else {
      clusters.push({ seed: point, x: point.x, y: point.y, items: [gap] });
    }
  }
  return clusters;
}

function clusterBounds(L, cluster) {
  const bounds = L.latLngBounds([]);
  for (const episode of cluster.items) {
    const points = episode.rawItems?.length
      ? [episode.rawItems[0].from, ...episode.rawItems.map((item) => item.to)]
      : [episode.from, episode.to];
    for (const point of points) {
      if (point) bounds.extend([point.lat, point.lon]);
    }
  }
  return bounds;
}

function activateMarker(marker, action) {
  let boundNode = null;
  const onKeyDown = (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    action();
  };
  marker.on('add', () => {
    const node = marker.getElement();
    if (!node || node === boundNode) return;
    if (boundNode) boundNode.removeEventListener('keydown', onKeyDown);
    boundNode = node;
    node.addEventListener('keydown', onKeyDown);
  });
  marker.on('remove', () => {
    if (boundNode) {
      boundNode.removeEventListener('keydown', onKeyDown);
      boundNode = null;
    }
  });
  marker.on('click', action);
}

/**
 * Draws KML areas, track/route lines and start/end markers; waypoint markers are left to the controller.
 * @param {{
 *   L: any,
 *   el: any,
 *   localized: any,
 *   t: any,
 *   pointPopup: any,
 *   onFocusBounds?: ((bounds: any, options?: any) => void) | null,
 *   getPinPoints?: (() => Array<{ lat: number, lon: number }>) | null,
 * }} opts
 */
export function createTrackLayer({ L, el, localized, t, pointPopup, onFocusBounds, getPinPoints = null }) {
  return {
    draw(map, gpx, routeModel = null, options = {}) {
      const model = routeModel || createRouteModel(gpx);
      const network = Boolean(gpx.network);
      const bounds = L.latLngBounds([]);
      const segments = [];
      const navigationMarks = [];
      let distancePaths = [];
      const networkEntries = [];
      const referenceLayer = L.layerGroup().addTo(map);
      const comparisonLayer = L.layerGroup().addTo(map);
      let comparisonRenderer = null;
      const referenceEntries = [];
      const baseLayer = L.layerGroup().addTo(map);
      const distanceLayer = L.layerGroup().addTo(map);
      const anomalyLineLayer = L.layerGroup().addTo(map);
      const anomalyMarkerLayer = L.layerGroup();
      const gapLineLayer = L.layerGroup().addTo(map);
      const gapMarkerLayer = L.layerGroup();
      const splitHighlightLayer = L.layerGroup().addTo(map);
      const singleLineLayer = L.layerGroup().addTo(map);
      const colorOverlayGroup = L.layerGroup();
      const canvasPadding = CANVAS_BUFFER_PADDING;
      const colorRenderer = createAdaptiveCanvas(L, canvasPadding);
      let refRenderer = null;
      const singleTrackEntries = [];
      const lodTrackEntries = [];
      const cullableTrackEntries = [];
      let activeLongTrackLodZoom = null;
      let zoomDebounceTimer = 0;
      let colorMode = 'single';
      let baseVisible = true;
      let anomalyEpisodes = [];
      let gapEpisodes = [];
      let colorIndex = Number.isInteger(options.trackColorStartIndex) ? options.trackColorStartIndex : 0;
      let distanceOffset = 0;
      const showEnds = !network && model.trackGroups.length <= 20;
      let distanceCache = null;
      let lastDistanceOrigin = null;
      let lastAnnotationOrigin = null;
      /** @type {Map<string, { marker: any, km: boolean }>} */
      const renderedDistanceMarks = new Map();
      let renderedDistanceImperial = isImperial();
      let renderedDistanceZoom = null;
      let networkLayer = null;
      let networkStats = null;

      function createNetworkLayer() {
        const renderer = createAdaptiveCanvas(L, canvasPadding);
        const layer = L.layerGroup().addTo(map);
        const rendered = new Map();
        /** @type {Map<number, Map<any, any>>} */
        const simplifiedByZoom = new Map();
        const totalSourcePoints = networkEntries.reduce((sum, entry) => sum + entry.points.length, 0);
        let lodZoom = null;
        let lastNetworkOrigin = null;
        let pending = 0;
        let renderCount = 0;

        function getZoomCache(zoom) {
          let cache = simplifiedByZoom.get(zoom);
          if (cache) {
            // Refresh LRU order on hit.
            simplifiedByZoom.delete(zoom);
            simplifiedByZoom.set(zoom, cache);
            return cache;
          }
          if (simplifiedByZoom.size >= NETWORK_ZOOM_CACHE_LIMIT) {
            const oldestZoom = simplifiedByZoom.keys().next().value;
            if (oldestZoom !== undefined) simplifiedByZoom.delete(oldestZoom);
          }
          cache = new Map();
          simplifiedByZoom.set(zoom, cache);
          return cache;
        }

        function refresh() {
          pending = 0;
          if (map._animatingZoom || map._wheelZooming) return;
          const zoom = Math.round(map.getZoom());
          lastNetworkOrigin = map.containerPointToLayerPoint([0, 0]);
          if (zoom !== lodZoom) {
            layer.clearLayers();
            rendered.clear();
            lodZoom = zoom;
          }
          const simplified = getZoomCache(zoom);
          const visibleBounds = map.getBounds().pad(NETWORK_VIEW_PADDING);
          const visible = networkEntries.filter((entry) => visibleBounds.intersects(entry.bounds));
          const wanted = new Set(visible);
          for (const entry of rendered.keys()) {
            if (wanted.has(entry)) continue;
            layer.removeLayer(rendered.get(entry));
            rendered.delete(entry);
          }
          let renderedPoints = 0;
          for (const entry of visible) {
            let latlngs = simplified.get(entry);
            if (!latlngs) {
              latlngs = networkLatLngs(L, map, entry.points, zoom);
              simplified.set(entry, latlngs);
            }
            renderedPoints += latlngs.length;
            if (rendered.has(entry)) continue;
            const line = L.polyline(latlngs, {
              color: entry.color,
              weight: entry.weight,
              opacity: 0.9,
              dashArray: entry.dashArray,
              className: entry.className,
              renderer,
              smoothFactor: 0,
            });
            if (entry.tooltip) line.bindTooltip(entry.tooltip, { sticky: true });
            line.addTo(layer);
            rendered.set(entry, line);
          }
          networkStats = {
            zoom,
            renderCount: ++renderCount,
            totalLines: networkEntries.length,
            visibleLines: visible.length,
            renderedLines: rendered.size,
            sourcePoints: totalSourcePoints,
            renderedPoints,
          };
        }

        function schedule() {
          if (pending) return;
          pending = requestAnimationFrame(refresh);
        }

        function onNetworkMove() {
          if (map._animatingZoom || map._wheelZooming) return;
          const origin = map.containerPointToLayerPoint([0, 0]);
          if (!lastNetworkOrigin
            || Math.hypot(origin.x - lastNetworkOrigin.x, origin.y - lastNetworkOrigin.y) >= NETWORK_MOVE_THRESHOLD_PX) {
            schedule();
          }
        }

        map.on('move', onNetworkMove);
        map.on('moveend zoomend resize', schedule);
        refresh();
        layer.refreshColors = (theme) => {
          for (const [entry, line] of rendered.entries()) {
            if (typeof entry.colorIndex !== 'number') continue;
            entry.color = trackColorForIndex(entry.colorIndex, theme);
            line.setStyle({ color: entry.color });
          }
        };
        layer.destroy = () => {
          if (pending) {
            cancelAnimationFrame(pending);
            pending = 0;
          }
          map.off('move', onNetworkMove);
          map.off('moveend zoomend resize', schedule);
          simplifiedByZoom.clear();
          rendered.clear();
          layer.remove();
        };
        return layer;
      }

      function clearDistanceMarks() {
        distanceLayer.clearLayers();
        renderedDistanceMarks.clear();
      }

      function renderDistanceMarks() {
        if (network || distancePaths.length === 0) return;
        lastDistanceOrigin = map.containerPointToLayerPoint([0, 0]);
        const zoom = Math.round(map.getZoom());
        const imperial = isImperial();
        if (imperial !== renderedDistanceImperial || zoom !== renderedDistanceZoom) {
          renderedDistanceImperial = imperial;
          renderedDistanceZoom = zoom;
          clearDistanceMarks();
        }
        if (!distanceCache || distanceCache.zoom !== zoom || distanceCache.imperial !== imperial) {
          const paths = distancePaths.map((entry) => entry.points);
          const intervals = adaptiveDistanceIntervals(distanceOffset, projectedLength(map, paths), {
            unitMeters: imperial ? METERS_PER_MILE : 1000,
          });
          const sameIntervals = distanceCache
            && distanceCache.imperial === imperial
            && distanceCache.labelIntervalMeters === intervals.labelIntervalMeters
            && distanceCache.arrowIntervalMeters === intervals.arrowIntervalMeters;
          distanceCache = {
            zoom,
            imperial,
            labelIntervalMeters: intervals.labelIntervalMeters,
            arrowIntervalMeters: intervals.arrowIntervalMeters,
            samples: sameIntervals ? distanceCache.samples : samplesForRoute(distancePaths, intervals),
          };
        }
        if (distanceCache.samples.length === 0) {
          clearDistanceMarks();
          return;
        }
        const size = map.getSize();
        const visibleSamples = [];
        let hasVisibleKm = false;
        for (const sample of distanceCache.samples) {
          const projected = map.latLngToContainerPoint([sample.point.lat, sample.point.lon]);
          if (projected.x < -40 || projected.y < -40
            || projected.x > size.x + 40 || projected.y > size.y + 40) continue;
          visibleSamples.push({ sample, projected });
          if (sample.kilometre) hasVisibleKm = true;
        }
        if (visibleSamples.length === 0) {
          clearDistanceMarks();
          return;
        }
        /** @type {Array<{ x: number, y: number }>} */
        const pinCentres = [];
        if (hasVisibleKm && typeof getPinPoints === 'function') {
          const pins = getPinPoints() || [];
          for (let i = 0; i < pins.length; i += 1) {
            const pt = pins[i];
            if (!pt || !Number.isFinite(pt.lat) || !Number.isFinite(pt.lon)) continue;
            const px = map.latLngToContainerPoint([pt.lat, pt.lon]);
            // Pin icon is 24x27 anchored at bottom tip [12, 27], so visual center sits 13.5px above anchor.
            pinCentres.push({ x: px.x, y: px.y - 13.5 });
          }
        }
        const arrowBoxes = [];
        const labelBoxes = [];
        const firstPath = distancePaths[0]?.points;
        const lastPath = distancePaths[distancePaths.length - 1]?.points;
        const routeEnds = hasVisibleKm
          ? [firstPath?.[0], lastPath?.[lastPath.length - 1]]
            .filter(Boolean)
            .map((point) => map.latLngToContainerPoint([point.lat, point.lon]))
          : [];
        let lastCapsule = null;
        /** @type {Map<string, { sample: any, kilometre: boolean }>} */
        const desired = new Map();
        for (const { sample, projected } of visibleSamples) {
          const arrowBox = { x: projected.x, y: projected.y, width: 13, height: 15 };
          if (overlaps(arrowBox, arrowBoxes)) continue;
          arrowBoxes.push(arrowBox);
          let kilometre = sample.kilometre;
          if (kilometre) {
            if (pinCentres.some((pin) => Math.hypot(pin.x - projected.x, pin.y - projected.y) < 24)) {
              kilometre = false;
            }
            const capsule = { x: projected.x, y: projected.y + 14 };
            if (routeEnds.some((end) => Math.hypot(end.x - capsule.x, end.y - capsule.y) < 28)
              || (lastCapsule && Math.hypot(lastCapsule.x - capsule.x, lastCapsule.y - capsule.y) < 36)) {
              kilometre = false;
            }
            const labelBox = { x: projected.x, y: projected.y + 14, width: 48, height: 17 };
            if (kilometre && overlaps(labelBox, labelBoxes)) kilometre = false;
            if (kilometre) {
              labelBoxes.push(labelBox);
              lastCapsule = capsule;
            }
          }
          const key = `${Math.round(sample.distanceMeters)}:${sample.point.lat.toFixed(5)}:${sample.point.lon.toFixed(5)}:${sample.bearing.toFixed(1)}`;
          desired.set(key, { sample, kilometre });
        }
        for (const [key, existing] of renderedDistanceMarks.entries()) {
          const next = desired.get(key);
          if (!next || next.kilometre !== existing.km) {
            distanceLayer.removeLayer(existing.marker);
            renderedDistanceMarks.delete(key);
          }
        }
        for (const [key, { sample, kilometre }] of desired.entries()) {
          if (renderedDistanceMarks.has(key)) continue;
          const marker = L.marker([sample.point.lat, sample.point.lon], {
            icon: distanceIcon(L, { ...sample, kilometre }),
            interactive: false,
            keyboard: false,
          }).addTo(distanceLayer);
          renderedDistanceMarks.set(key, { marker, km: kilometre });
        }
      }

      function renderAnnotationMarks() {
        anomalyLineLayer.clearLayers();
        anomalyMarkerLayer.clearLayers();
        gapLineLayer.clearLayers();
        gapMarkerLayer.clearLayers();
        if (network || (anomalyEpisodes.length === 0 && gapEpisodes.length === 0)) return;
        lastAnnotationOrigin = map.containerPointToLayerPoint([0, 0]);
        const zoom = map.getZoom();
        const size = map.getSize();
        const anomalyRadius = zoom <= 12 ? 120 : zoom <= 14 ? 72 : 30;
        const anomalyLabels = [];
        for (const cluster of clusterGaps(anomalyEpisodes, map, anomalyRadius)) {
          const eventCount = cluster.items.reduce((sum, gap) => sum + gap.rawCount, 0);
          const affectedDistance = cluster.items.reduce((sum, gap) => sum + gap.distanceMeters, 0);
          for (const gap of cluster.items) {
            const points = gap.rawItems?.length
              ? [gap.rawItems[0].from, ...gap.rawItems.map((item) => item.to)]
              : [gap.from, gap.to];
            const latLngs = points.map((point) => [point.lat, point.lon]);
            L.polyline(latLngs, {
              color: '#07191c',
              weight: 6,
              opacity: 0.9,
              dashArray: '3 7',
              interactive: false,
              className: 'gpx-anomaly-segment',
            }).addTo(anomalyLineLayer);
            L.polyline(latLngs, {
              color: '#4ee4ee',
              weight: 3,
              opacity: 1,
              dashArray: '3 7',
              interactive: false,
              className: 'gpx-anomaly-segment',
            }).addTo(anomalyLineLayer);
          }
          const detailed = zoom > 12;
          const labelWidth = anomalyWidth(eventCount, detailed);
          const labelX = Math.max(28, Math.min(size.x - 28, cluster.x + 22));
          const labelBox = { x: labelX, y: cluster.y, width: labelWidth, height: 18 };
          if (overlaps(labelBox, anomalyLabels) || (zoom <= 12 && anomalyLabels.length >= 3)) continue;
          anomalyLabels.push(labelBox);
          const marker = L.marker(map.containerPointToLatLng([labelX, cluster.y]), {
            icon: anomalyIcon(L, eventCount, detailed),
            interactive: true,
            keyboard: true,
            title: t('map.anomalyHint', {
              count: eventCount,
              distance: formatDistance(affectedDistance),
            }),
            zIndexOffset: 350,
          });
          marker.bindTooltip(() => {
            const span = el('span');
            span.textContent = t('map.anomalyHint', {
              count: eventCount,
              distance: formatDistance(affectedDistance),
            });
            return span;
          }, { direction: 'top', offset: [0, -10] });
          const focus = clusterBounds(L, cluster);
          activateMarker(marker, () => onFocusBounds?.(focus, { maxZoom: 18, minZoomGain: 2 }));
          marker.addTo(anomalyMarkerLayer);
        }

        for (const cluster of clusterGaps(gapEpisodes, map)) {
          const eventCount = cluster.items.reduce((sum, gap) => sum + gap.rawCount, 0);
          const missingDistance = cluster.items.reduce((sum, gap) => sum + gap.distanceMeters, 0);
          const representative = cluster.items.reduce((largest, gap) =>
            gap.distanceMeters > largest.distanceMeters ? gap : largest);
          if (representative.distanceMeters >= 10) {
            L.polyline([
              [representative.from.lat, representative.from.lon],
              [representative.to.lat, representative.to.lon],
            ], {
              color: '#ff6b5e',
              weight: 2,
              opacity: 0.8,
              dashArray: '3 9',
              interactive: false,
              className: 'gpx-gap',
            }).addTo(gapLineLayer);
          }
          const marker = L.marker(map.containerPointToLatLng([cluster.x, cluster.y]), {
            icon: gapIcon(L, eventCount),
            interactive: true,
            keyboard: true,
            title: t('map.gapHint', {
              count: eventCount,
              distance: formatDistance(missingDistance),
            }),
            zIndexOffset: 400,
          });
          marker.bindTooltip(() => {
            const span = el('span');
            span.textContent = t('map.gapHint', {
              count: eventCount,
              distance: formatDistance(missingDistance),
            });
            return span;
          }, { direction: 'top', offset: [0, -10] });
          const focus = clusterBounds(L, cluster);
          activateMarker(marker, () => onFocusBounds?.(focus, { maxZoom: 18, minZoomGain: 2 }));
          marker.addTo(gapMarkerLayer);
        }
      }

      let pendingDistanceRender = 0;
      let pendingAnnotationRender = 0;
      const scheduleDistanceMarks = () => {
        if (pendingDistanceRender) return;
        pendingDistanceRender = requestAnimationFrame(() => {
          pendingDistanceRender = 0;
          renderDistanceMarks();
        });
      };
      const scheduleAnnotationMarks = () => {
        if (pendingAnnotationRender) return;
        pendingAnnotationRender = requestAnimationFrame(() => {
          pendingAnnotationRender = 0;
          renderAnnotationMarks();
        });
      };
      function syncLongTrackViewportCulling() {
        if (cullableTrackEntries.length <= 1 || map._animatingZoom || map._wheelZooming) return;
        const view = map.getBounds();
        if (!view?.isValid()) return;
        const cullBounds = view.pad(canvasPadding + 0.3);
        for (const entry of cullableTrackEntries) {
          const shouldMount = !entry.bounds?.isValid() || cullBounds.intersects(entry.bounds);
          if (shouldMount === entry.mounted) continue;
          if (shouldMount) {
            singleLineLayer.addLayer(entry.casing);
            singleLineLayer.addLayer(entry.polyline);
          } else {
            singleLineLayer.removeLayer(entry.casing);
            singleLineLayer.removeLayer(entry.polyline);
          }
          entry.mounted = shouldMount;
        }
      }

      const onMapMove = () => {
        if (network || map._animatingZoom || map._wheelZooming) return;
        const origin = map.containerPointToLayerPoint([0, 0]);
        if (distancePaths.length > 0 && (!lastDistanceOrigin
          || Math.hypot(origin.x - lastDistanceOrigin.x, origin.y - lastDistanceOrigin.y) >= 120)) {
          scheduleDistanceMarks();
        }
        if ((anomalyEpisodes.length > 0 || gapEpisodes.length > 0) && (!lastAnnotationOrigin
          || Math.hypot(origin.x - lastAnnotationOrigin.x, origin.y - lastAnnotationOrigin.y) >= 120)) {
          scheduleAnnotationMarks();
        }
      };
      function syncLongTrackLod() {
        if (map._animatingZoom || map._wheelZooming || !baseVisible) return;
        const zoom = Math.round(map.getZoom());
        if (colorMode === 'single') {
          if (lodTrackEntries.length === 0 || zoom === activeLongTrackLodZoom) return;
          activeLongTrackLodZoom = zoom;
          for (const entry of lodTrackEntries) {
            const nextLatLngs = longTrackLatLngs(L, map, entry.points, zoom, entry.lodCache);
            entry.casing.setLatLngs(nextLatLngs);
            entry.polyline.setLatLngs(nextLatLngs);
          }
          return;
        }
        const zoomKey = zoom > LONG_TRACK_LOD_MAX_ZOOM ? 'full' : zoom;
        if (zoomKey === activeColorLodZoom) return;
        if (!singleTrackEntries.some((entry) => entry.points.length >= LONG_TRACK_LOD_POINTS)) return;
        if (zoomDebounceTimer) clearTimeout(zoomDebounceTimer);
        zoomDebounceTimer = setTimeout(() => {
          zoomDebounceTimer = 0;
          if (!map || map._animatingZoom || map._wheelZooming || !baseVisible || colorMode === 'single') return;
          renderColorOverlay(colorMode, Math.round(map.getZoom()));
        }, ZOOM_DEBOUNCE_MS);
      }

      const onMapViewportChange = () => {
        syncLongTrackViewportCulling();
        scheduleDistanceMarks();
        scheduleAnnotationMarks();
      };
      const onMapZoomEnd = () => {
        syncLongTrackLod();
        syncLongTrackViewportCulling();
        scheduleDistanceMarks();
        scheduleAnnotationMarks();
      };
      map.on('move', onMapMove);
      map.on('zoomend', onMapZoomEnd);
      map.on('moveend', onMapViewportChange);
      map.on('resize', onMapViewportChange);
      map.on('vectorbufferrefresh', syncLongTrackViewportCulling);

      for (const area of gpx.areas || []) {
        const shape = L.polygon(area.rings.map((ring) => ring.map((point) => [point.lat, point.lon])), {
          color: '#378ADD',
          weight: 2,
          opacity: 0.8,
          fillColor: '#378ADD',
          fillOpacity: 0.06,
          className: 'kml-area',
        }).addTo(baseLayer);
        if (area.name) shape.bindTooltip(el('span', null, area.name), { sticky: true });
        bounds.extend(shape.getBounds());
      }

      const totalSingleTrackPoints = network
        ? 0
        : model.trackGroups.reduce((sum, group) => sum
          + group.segments.reduce((segSum, segmentLine) => segSum + segmentLine.points.length, 0), 0);
      const longTrackRenderer = !network && totalSingleTrackPoints >= LONG_TRACK_CANVAS_POINTS
        ? createAdaptiveCanvas(L, canvasPadding)
        : null;
      const canvasCasingLines = [];
      function readCanvasCasingStyle() {
        const root = typeof document !== 'undefined' ? document.documentElement : null;
        const theme = root?.dataset?.theme || '';
        const noMap = Boolean(typeof document !== 'undefined' && document.body?.classList.contains('no-map'));
        const raw = root && typeof getComputedStyle === 'function'
          ? getComputedStyle(root).getPropertyValue('--track-casing').trim()
          : '';
        if (theme === 'classic' || noMap || raw === 'transparent') {
          return { color: '#ffffff', opacity: 0 };
        }
        return raw
          ? { color: raw, opacity: 1 }
          : { color: '#ffffff', opacity: 0.82 };
      }
      let activeSplitRange = null;
      function setBaseTrackDimmed(dimmed) {
        const container = map.getContainer?.();
        if (container) container.classList.toggle('has-split-highlight', dimmed);
        if (longTrackRenderer) {
          for (const entry of singleTrackEntries) {
            entry.polyline.setStyle({ opacity: dimmed ? 0.58 : 0.92 });
          }
          if (canvasCasingLines.length > 0) {
            const style = readCanvasCasingStyle();
            for (const casing of canvasCasingLines) {
              casing.setStyle({
                color: style.color,
                opacity: dimmed ? style.opacity * 0.6 : style.opacity,
              });
            }
          }
        }
      }
      function paintSplitHighlight(paths) {
        splitHighlightLayer.clearLayers();
        const rootStyle = typeof document !== 'undefined' && document.documentElement
          ? getComputedStyle(document.documentElement)
          : null;
        const splitColor = rootStyle?.getPropertyValue('--profile-split-edge').trim() || '#72e7ff';
        const splitCasing = rootStyle?.getPropertyValue('--snap-casing').trim() || '#07141a';
        for (const points of paths) {
          const latLngs = points.map((point) => [point.lat, point.lon]);
          L.polyline(latLngs, {
            color: splitCasing,
            weight: 10,
            opacity: 0.88,
            interactive: false,
            className: 'gpx-split-highlight',
          }).addTo(splitHighlightLayer);
          L.polyline(latLngs, {
            color: splitColor,
            weight: 6,
            opacity: 1,
            interactive: false,
            className: 'gpx-split-highlight',
          }).addTo(splitHighlightLayer);
        }
      }
      function refreshTheme() {
        const theme = activeThemeName();
        if (canvasCasingLines.length > 0) {
          const style = readCanvasCasingStyle();
          const dimmed = Boolean(activeSplitRange);
          for (const casing of canvasCasingLines) {
            casing.setStyle({
              color: style.color,
              opacity: dimmed ? style.opacity * 0.6 : style.opacity,
            });
          }
        }
        for (const entry of singleTrackEntries) {
          const nextColor = trackColorForIndex(entry.colorIndex, theme);
          entry.polyline.setStyle({ color: nextColor });
        }
        for (const entry of referenceEntries) {
          const nextColor = trackColorForIndex(entry.colorIndex, theme);
          entry.polyline.setStyle({ color: nextColor });
        }
        if (networkEntries.length > 0) {
          for (const entry of networkEntries) {
            if (typeof entry.colorIndex === 'number') {
              entry.color = trackColorForIndex(entry.colorIndex, theme);
            }
          }
          networkLayer?.refreshColors?.(theme);
        }
        if (activeSplitRange) {
          const paths = sliceRouteByDistance(
            distancePaths.map((entry) => entry.points),
            activeSplitRange,
          );
          if (paths.length > 0) paintSplitHighlight(paths);
        }
      }
      const initialTheme = activeThemeName();
      if (!network && Array.isArray(options.referenceTracks) && options.referenceTracks.length > 0) {
        refRenderer = createAdaptiveCanvas(L, canvasPadding);
        for (const ref of options.referenceTracks) {
          let refColorIndex = Number.isInteger(ref.colorIndex) ? ref.colorIndex : 0;
          for (const segPoints of ref.track?.segments || []) {
            if (!segPoints || segPoints.length < 2) continue;
            const refColor = trackColorForIndex(refColorIndex, initialTheme);
            const polyline = L.polyline(segPoints.map((point) => [point.lat, point.lon]), {
              color: refColor,
              weight: 2.5,
              opacity: 0.24,
              lineCap: 'round',
              lineJoin: 'round',
              interactive: false,
              renderer: refRenderer,
              className: 'gpx-track-reference',
            }).addTo(referenceLayer);
            referenceEntries.push({ polyline, colorIndex: refColorIndex });
            refColorIndex += 1;
          }
        }
      }
      const initialCanvasCasingStyle = longTrackRenderer ? readCanvasCasingStyle() : null;
      const resolvedEndpoints = showEnds ? resolveTrackEndpoints(model.trackGroups) : [];
      model.trackGroups.forEach((group, groupIndex) => {
        const track = group.track;
        group.segments.forEach((segmentLine, segmentIndex) => {
          const points = segmentLine.points;
          const entryColorIndex = colorIndex++;
          const color = trackColorForIndex(entryColorIndex, initialTheme);
          const title = track.name
            ? (number) => (track.segments.length > 1
              ? t('point.segment', { name: track.name, segment: number })
              : track.name)
            : null;
          const lineBoundsValue = lineBounds(L, points);
          bounds.extend(lineBoundsValue);
          segments.push({ points, color, track });
          if (network) {
            networkEntries.push({
              points,
              bounds: lineBoundsValue,
              color,
              colorIndex: entryColorIndex,
              weight: 4,
              className: 'gpx-track gpx-network-track',
              tooltip: title
                ? localized(el('span'), () => title(segmentIndex + 1))
                : null,
            });
          } else {
            const useLod = points.length >= LONG_TRACK_LOD_POINTS;
            const lodCache = useLod ? new Map() : null;
            const initialZoom = Math.round(map.getZoom());
            if (useLod) activeLongTrackLodZoom = initialZoom;
            const latLngs = useLod
              ? longTrackLatLngs(L, map, points, initialZoom, lodCache)
              : points.map((point) => [point.lat, point.lon]);
            const rendererOption = longTrackRenderer ? { renderer: longTrackRenderer } : {};
            const casing = L.polyline(latLngs, {
              color: initialCanvasCasingStyle ? initialCanvasCasingStyle.color : '#ffffff',
              weight: 6.5,
              opacity: initialCanvasCasingStyle ? initialCanvasCasingStyle.opacity : 0.82,
              interactive: false,
              smoothFactor: longTrackRenderer ? LONG_TRACK_CASING_SMOOTH_FACTOR : 1,
              className: 'gpx-track-casing',
              ...rendererOption,
            }).addTo(singleLineLayer);
            if (longTrackRenderer) canvasCasingLines.push(casing);
            const tooltipNode = title ? localized(el('span'), () => title(segmentIndex + 1)) : null;
            const polyline = L.polyline(latLngs, {
              color,
              weight: 4,
              opacity: 0.9,
              smoothFactor: longTrackRenderer ? LONG_TRACK_SMOOTH_FACTOR : 1,
              className: 'gpx-track',
              ...rendererOption,
            }).addTo(singleLineLayer);
            if (tooltipNode) {
              polyline.bindTooltip(tooltipNode, { sticky: true });
            }
            if (useLod && lodCache) {
              lodTrackEntries.push({ points, casing, polyline, lodCache });
            }
            if (longTrackRenderer) {
              cullableTrackEntries.push({
                bounds: lineBoundsValue,
                casing,
                polyline,
                mounted: true,
              });
            }
            singleTrackEntries.push({ points, polyline, tooltipNode, colorIndex: entryColorIndex });
            distancePaths.push({
              points,
              offset: distanceOffset,
              length: segmentLine.length,
            });
            distanceOffset += segmentLine.length;
          }
        });

        const endpoint = resolvedEndpoints[groupIndex];
        const first = endpoint?.first;
        const last = endpoint?.last;
        if (last && endpoint?.showEnd) {
          const marker = L.circleMarker([last.lat, last.lon], {
            radius: 7.5,
            color: '#18212b',
            weight: 1.5,
            fillColor: '#df2b1d',
            fillOpacity: 1,
            className: 'gpx-end',
          }).bindPopup(() => pointPopup(last, t('label.end'))).addTo(baseLayer);
          navigationMarks.push({ kind: 'end', marker, point: last });
        }
        if (first && endpoint?.showStart) {
          const marker = L.circleMarker([first.lat, first.lon], {
            radius: 5.5,
            color: '#18212b',
            weight: 1.5,
            fillColor: '#249e58',
            fillOpacity: 1,
            className: 'gpx-start',
          }).bindPopup(() => pointPopup(first, t('label.start'))).addTo(baseLayer);
          navigationMarks.push({ kind: 'start', marker, point: first });
        }
      });

      for (const routeLine of model.routes) {
        const route = routeLine.route;
        const lineBoundsValue = lineBounds(L, routeLine.points);
        bounds.extend(lineBoundsValue);
        if (network) {
          networkEntries.push({
            points: routeLine.points,
            bounds: lineBoundsValue,
            color: ROUTE_COLOR,
            weight: 3,
            dashArray: '8 8',
            className: 'gpx-route gpx-network-route',
            tooltip: route.name ? el('span', null, route.name) : null,
          });
        } else {
          const line = L.polyline(routeLine.points.map((point) => [point.lat, point.lon]), {
            color: ROUTE_COLOR,
            weight: 3,
            opacity: 0.9,
            dashArray: '8 8',
            className: 'gpx-route',
          }).addTo(baseLayer);
          if (route.name) line.bindTooltip(el('span', null, route.name), { sticky: true });
          distancePaths.push({
            points: routeLine.points,
            offset: distanceOffset,
            length: routeLine.length,
          });
          distanceOffset += routeLine.length;
        }
      }
      if (network) networkLayer = createNetworkLayer();

      const recordings = network
        ? { episodes: [] }
        : findTrackGaps(gpx.tracks);
      anomalyEpisodes = recordings.episodes.filter((gap) => gap.kind === 'jump');
      gapEpisodes = recordings.episodes.filter((gap) => gap.kind === 'segment');

      const capabilities = trackColorCapabilities(gpx);
      const colorLodCache = new Map();
      let activeColorLodZoom = null;

      function getColorEntrySegments(entry, mode, range, zoom) {
        const zoomKey = zoom > LONG_TRACK_LOD_MAX_ZOOM || entry.points.length < LONG_TRACK_LOD_POINTS
          ? 'full'
          : zoom;
        const cacheKey = `${mode}:${zoomKey}`;
        let entryCache = colorLodCache.get(entry);
        if (!entryCache) {
          entryCache = new Map();
          colorLodCache.set(entry, entryCache);
        }
        if (entryCache.has(cacheKey)) return entryCache.get(cacheKey);
        const lodPts = zoomKey === 'full' ? entry.points : lodColorPoints(entry.points, zoom);
        const colored = computeColorSegments(lodPts, mode, range);
        const segmentsMerged = mergeAdjacentColorSegments(colored.segments);
        const fullLatLngs = (mode === 'heartRate' || entry.tooltipNode)
          ? lodPts.map((pt) => [pt.lat, pt.lon])
          : null;
        const packed = {
          haloLatLngs: mode === 'heartRate' ? fullLatLngs : null,
          hitLatLngs: entry.tooltipNode ? fullLatLngs : null,
          segments: segmentsMerged.map((sub) => ({
            color: sub.color,
            latLngs: sub.points.map((pt) => [pt.lat, pt.lon]),
          })),
        };
        if (entryCache.size >= 8) {
          const oldest = entryCache.keys().next().value;
          if (oldest !== undefined) entryCache.delete(oldest);
        }
        entryCache.set(cacheKey, packed);
        return packed;
      }

      function renderColorOverlay(resolved, zoom) {
        colorOverlayGroup.clearLayers();
        activeColorLodZoom = zoom > LONG_TRACK_LOD_MAX_ZOOM ? 'full' : zoom;
        const range = trackColorRange(gpx.tracks, resolved);
        const segWeight = resolved === 'speed' ? 4.5 : 4.2;
        const allColoredSegments = [];
        const hitEntries = [];
        for (const entry of singleTrackEntries) {
          const packed = getColorEntrySegments(entry, resolved, range, zoom);
          if (resolved === 'heartRate' && packed.haloLatLngs && packed.haloLatLngs.length >= 2) {
            L.polyline(packed.haloLatLngs, {
              color: '#ff4757',
              weight: 10,
              opacity: 0.24,
              renderer: colorRenderer,
              interactive: false,
              className: 'gpx-track-halo',
            }).addTo(colorOverlayGroup);
          }
          for (const sub of packed.segments) {
            allColoredSegments.push(sub);
          }
          if (entry.tooltipNode && packed.hitLatLngs && packed.hitLatLngs.length >= 2) {
            hitEntries.push({ latLngs: packed.hitLatLngs, tooltipNode: entry.tooltipNode });
          }
        }
        for (const bucket of batchColorSegments(allColoredSegments)) {
          L.polyline(bucket.multiLatLngs, {
            color: bucket.color,
            weight: segWeight,
            opacity: 0.94,
            renderer: colorRenderer,
            interactive: false,
            className: 'gpx-track gpx-track-colored',
          }).addTo(colorOverlayGroup);
        }
        for (const hit of hitEntries) {
          const hitLine = L.polyline(hit.latLngs, {
            color: '#000000',
            weight: Math.max(12, segWeight + 6),
            opacity: 0,
            renderer: colorRenderer,
            interactive: true,
            className: 'gpx-track-hit',
          }).addTo(colorOverlayGroup);
          hitLine.bindTooltip(hit.tooltipNode, { sticky: true });
        }
      }

      function setColorMode(nextMode) {
        const normalized = normalizeTrackColorMode(nextMode);
        const resolved = normalized !== 'single' && !capabilities[normalized] ? 'single' : normalized;
        colorMode = resolved;
        if (network || resolved === 'single') {
          activeColorLodZoom = null;
          colorOverlayGroup.clearLayers();
          colorOverlayGroup.remove();
          if (baseVisible && !map.hasLayer(singleLineLayer)) {
            singleLineLayer.addTo(map);
          }
          if (baseVisible) syncLongTrackLod();
          return resolved;
        }
        singleLineLayer.remove();
        renderColorOverlay(resolved, Math.round(map.getZoom()));
        if (baseVisible) colorOverlayGroup.addTo(map);
        return resolved;
      }

      return {
        bounds,
        segments,
        navigationMarks,
        annotationCount: anomalyEpisodes.length + gapEpisodes.length,
        networkStats: () => networkLayer ? networkStats : null,
        colorMode: () => colorMode,
        colorCapabilities: () => ({ ...capabilities }),
        colorRange: (mode) => trackColorRange(gpx.tracks, mode),
        setColorMode,
        refreshTheme,
        refreshDistanceMarks() {
          if (network) return;
          renderDistanceMarks();
          renderAnnotationMarks();
        },
        highlightRange(from, to) {
          const paths = sliceRouteByDistance(
            distancePaths.map((entry) => entry.points),
            { from, to },
          );
          activeSplitRange = paths.length > 0 ? { from, to } : null;
          setBaseTrackDimmed(paths.length > 0);
          paintSplitHighlight(paths);
          const bounds = L.latLngBounds([]);
          for (const points of paths) {
            for (const point of points) bounds.extend([point.lat, point.lon]);
          }
          return {
            bounds,
            segments: paths,
            paths: paths.length,
            points: paths.reduce((sum, points) => sum + points.length, 0),
          };
        },
        clearSplitHighlight() {
          activeSplitRange = null;
          setBaseTrackDimmed(false);
          splitHighlightLayer.clearLayers();
        },
        setAnnotationMarkersVisible(visible) {
          if (visible) {
            anomalyMarkerLayer.addTo(map);
            gapMarkerLayer.addTo(map);
          } else {
            anomalyMarkerLayer.remove();
            gapMarkerLayer.remove();
          }
        },
        setComparisonTracks(items) {
          comparisonLayer.clearLayers();
          if (comparisonRenderer) {
            comparisonRenderer.remove();
            comparisonRenderer = null;
          }
          if (!Array.isArray(items) || items.length === 0) return;
          comparisonRenderer = createAdaptiveCanvas(L, canvasPadding);
          const fallbackPalette = ['#f59e0b', '#14b8a6', '#ec4899', '#a855f7', '#eab308', '#38bdf8'];
          const crowded = items.length >= 10;
          const maxPtsPerSeg = crowded
            ? Math.max(120, Math.min(450, Math.floor(24000 / Math.max(1, items.length))))
            : 1200;
          const simplifySeg = (pts) => {
            if (!pts || pts.length <= maxPtsPerSeg) return pts;
            const step = (pts.length - 1) / (maxPtsPerSeg - 1);
            const out = new Array(maxPtsPerSeg);
            for (let i = 0; i < maxPtsPerSeg - 1; i += 1) {
              out[i] = pts[Math.round(i * step)];
            }
            out[maxPtsPerSeg - 1] = pts[pts.length - 1];
            return out;
          };
          items.forEach((rawItem, idx) => {
            const parsedItem = rawItem?.parsed || rawItem;
            const cmpColor = rawItem?.color || fallbackPalette[idx % fallbackPalette.length];
            const drawLine = (pts) => {
              if (!pts || pts.length < 2) return;
              const sampled = simplifySeg(pts);
              const latlngs = sampled.map((pt) => [pt.lat, pt.lon]);
              if (crowded) {
                L.polyline(latlngs, {
                  color: cmpColor,
                  weight: 2.6,
                  opacity: 0.78,
                  lineCap: 'round',
                  lineJoin: 'round',
                  interactive: false,
                  renderer: comparisonRenderer,
                  className: 'gpx-track-comparison',
                }).addTo(comparisonLayer);
                return;
              }
              // Subtle dark halo keeps dashed comparison tracks readable over both satellite and light topo maps.
              L.polyline(latlngs, {
                color: '#0b1220',
                weight: 5,
                opacity: 0.34,
                lineCap: 'round',
                lineJoin: 'round',
                interactive: false,
                renderer: comparisonRenderer,
                className: 'gpx-track-comparison-casing',
              }).addTo(comparisonLayer);
              L.polyline(latlngs, {
                color: cmpColor,
                weight: 3,
                opacity: 0.86,
                dashArray: '8 6',
                lineCap: 'round',
                lineJoin: 'round',
                interactive: false,
                renderer: comparisonRenderer,
                className: 'gpx-track-comparison',
              }).addTo(comparisonLayer);
            };
            for (const trk of parsedItem?.tracks || []) {
              for (const seg of trk?.segments || []) drawLine(seg);
            }
            for (const route of parsedItem?.routes || []) {
              drawLine(route?.points);
            }
          });
        },
        setBaseVisible(visible) {
          baseVisible = Boolean(visible);
          if (baseVisible) {
            referenceLayer.addTo(map);
            comparisonLayer.addTo(map);
            baseLayer.addTo(map);
            if (network || colorMode === 'single') {
              singleLineLayer.addTo(map);
              colorOverlayGroup.remove();
              syncLongTrackLod();
            } else {
              singleLineLayer.remove();
              colorOverlayGroup.addTo(map);
            }
            anomalyLineLayer.addTo(map);
            gapLineLayer.addTo(map);
          } else {
            referenceLayer.remove();
            comparisonLayer.remove();
            baseLayer.remove();
            singleLineLayer.remove();
            colorOverlayGroup.remove();
            anomalyLineLayer.remove();
            gapLineLayer.remove();
          }
        },
        updateDistancePaths(nextParsed) {
          if (network) return;
          const nextModel = createRouteModel(nextParsed);
          const nextPaths = [];
          let nextOffset = 0;
          for (const grp of nextModel.trackGroups) {
            for (const segmentLine of grp.segments) {
              nextPaths.push({
                points: segmentLine.points,
                offset: nextOffset,
                length: segmentLine.length,
              });
              nextOffset += segmentLine.length;
            }
          }
          for (const routeLine of nextModel.routes) {
            nextPaths.push({
              points: routeLine.points,
              offset: nextOffset,
              length: routeLine.length,
            });
            nextOffset += routeLine.length;
          }
          distancePaths = nextPaths;
          distanceOffset = nextOffset;
          distanceCache = null;
          clearDistanceMarks();
          renderDistanceMarks();
          const nextRecordings = findTrackGaps(nextParsed?.tracks || []);
          anomalyEpisodes = nextRecordings.episodes.filter((gap) => gap.kind === 'jump');
          gapEpisodes = nextRecordings.episodes.filter((gap) => gap.kind === 'segment');
          lastAnnotationOrigin = null;
          renderAnnotationMarks();
        },
        destroy() {
          activeSplitRange = null;
          setBaseTrackDimmed(false);
          if (pendingDistanceRender) {
            cancelAnimationFrame(pendingDistanceRender);
            pendingDistanceRender = 0;
          }
          if (pendingAnnotationRender) {
            cancelAnimationFrame(pendingAnnotationRender);
            pendingAnnotationRender = 0;
          }
          if (zoomDebounceTimer) {
            clearTimeout(zoomDebounceTimer);
            zoomDebounceTimer = 0;
          }
          map.off('move', onMapMove);
          map.off('zoomend', onMapZoomEnd);
          map.off('moveend', onMapViewportChange);
          map.off('resize', onMapViewportChange);
          map.off('vectorbufferrefresh', syncLongTrackViewportCulling);
          referenceLayer.remove();
          comparisonLayer.remove();
          comparisonRenderer?.remove();
          baseLayer.remove();
          singleLineLayer.remove();
          networkLayer?.destroy?.();
          networkLayer?.remove?.();
          clearDistanceMarks();
          distanceLayer.remove();
          colorOverlayGroup.remove();
          colorLodCache.clear();
          for (const entry of lodTrackEntries) entry.lodCache.clear();
          lodTrackEntries.length = 0;
          singleTrackEntries.length = 0;
          cullableTrackEntries.length = 0;
          referenceEntries.length = 0;
          canvasCasingLines.length = 0;
          distancePaths = [];
          distanceCache = null;
          activeColorLodZoom = null;
          anomalyLineLayer.remove();
          gapLineLayer.remove();
          anomalyMarkerLayer.remove();
          gapMarkerLayer.remove();
          splitHighlightLayer.remove();
          colorRenderer.remove();
          longTrackRenderer?.remove();
          refRenderer?.remove();
        },
      };
    },
  };
}
