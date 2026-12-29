import { distanceMeters } from './geo.js?v=aa8ce130';
import { ensureStylesheet } from './lazy-css.js?v=aa8ce130';
import { formatScaleDenominator, roundScaleDenominator } from './swiss-scale.js?v=aa8ce130';
import { isImperial, FEET_PER_METER, METERS_PER_MILE } from './format.js?v=aa8ce130';
import { computeColorSegments, normalizeTrackColorMode } from './track-color.js?v=aa8ce130';
import {
  lodColorPoints,
  mergeAdjacentColorSegments,
  resolveTrackEndpoints,
  trackColorForIndex,
} from './track-layer.js?v=aa8ce130';
import {
  PLAYBACK_SPRITE_FRAME_COUNT,
  getPlaybackMarkerMeta,
  getSavedPlaybackMarkerStyle,
  mapPlaybackAnimSpeed,
  normalizePlaybackMarkerStyle,
  playbackMarkerSvgMarkup,
} from './playback-marker.js?v=aa8ce130';

export const TERRARIUM_DEM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
export const EXAGGERATION_LEVELS = Object.freeze([1.0, 1.3, 1.8]);
export const DEFAULT_EXAGGERATION = 1.0;

/**
 * Computes an optimal one-shot 3D follow zoom combining:
 * 1) Log-distance adaptive forward visual span (short tracks closer, ultras wider),
 * 2) Viewport-height & latitude Mercator projection so valley perspective stays consistent,
 * 3) Basemap native maxzoom cap to avoid upscaling blurry tiles.
 * @param {{ totalDistanceMeters?: number, lat?: number, viewportHeightPx?: number, baseMaxZoom?: number }} [opts]
 */
export function computeOptimalFollowZoom({
  totalDistanceMeters = 10000,
  lat = 30,
  viewportHeightPx = 800,
  baseMaxZoom = 18,
} = {}) {
  const km = Math.max(0.5, (Number.isFinite(totalDistanceMeters) && totalDistanceMeters > 0 ? totalDistanceMeters : 10000) / 1000);
  const spanMeters = Math.max(480, Math.min(3600, 380 + Math.log2(km + 0.5) * 420));
  const refPx = Math.max(360, (Number.isFinite(viewportHeightPx) && viewportHeightPx > 0 ? viewportHeightPx : 800) * 0.72);
  const mpp = spanMeters / refPx;
  const safeLat = Number.isFinite(lat) ? Math.max(-75, Math.min(75, lat)) : 30;
  const cosLat = Math.max(0.25, Math.cos((safeLat * Math.PI) / 180));
  const rawZoom = Math.log2((78271.51696 * cosLat) / mpp);
  const cap = Number.isFinite(baseMaxZoom) && baseMaxZoom > 0 ? Math.min(16.2, baseMaxZoom) : 16.2;
  const clamped = Math.max(13.2, Math.min(cap, rawZoom));
  return Number(clamped.toFixed(2));
}
export const DEFAULT_PITCH = 55;
export const MAX_PITCH = 70;
export const DEFAULT_BEARING = 0;
export const ROTATE_BEARING_SENSITIVITY = 0.22;
export const ROTATE_PITCH_SENSITIVITY = 0.18;

/**
 * Determines whether a pointerdown event should start 3D camera rotation/pitch.
 * Supports right-drag, middle-drag (gesture-safe in browsers), and Ctrl/Meta/Shift + left-drag.
 * @param {{ button?: number, ctrlKey?: boolean, metaKey?: boolean, shiftKey?: boolean } | null | undefined} event
 * @returns {boolean}
 */
export function is3DRotateTrigger(event) {
  if (!event) return false;
  if (event.button === 2 || event.button === 1) return true;
  return event.button === 0 && Boolean(event.ctrlKey || event.metaKey || event.shiftKey);
}
const ROTATE_INERTIA_DECAY = 6.5;
const ROTATE_INERTIA_MIN_START_DEG_PER_SEC = 12;
const ROTATE_INERTIA_STOP_DEG_PER_SEC = 4;
const ROTATE_INERTIA_MAX_VEL_DEG_PER_SEC = 280;
const SCALE_THROTTLE_MS = 130;

/**
 * Advances 3D rotation inertia by one damped frame step and clamps pitch within [0, maxPitch].
 * @param {{ bearing: number, pitch: number, bearingVel: number, pitchVel: number, dtSec: number, maxPitch?: number }} state
 */
export function stepRotationInertia({
  bearing,
  pitch,
  bearingVel,
  pitchVel,
  dtSec,
  maxPitch = MAX_PITCH,
}) {
  const dt = Math.max(0.001, Math.min(0.08, Number.isFinite(dtSec) ? dtSec : 0.016));
  const decay = Math.exp(-dt * ROTATE_INERTIA_DECAY);
  const nextBearing = bearing + bearingVel * dt;
  const rawPitch = pitch + pitchVel * dt;
  const clampedPitch = Math.max(0, Math.min(maxPitch, rawPitch));
  const nextBearingVel = bearingVel * decay;
  const nextPitchVel = rawPitch === clampedPitch ? pitchVel * decay : 0;
  const active = Math.hypot(nextBearingVel, nextPitchVel) >= ROTATE_INERTIA_STOP_DEG_PER_SEC;
  return {
    bearing: nextBearing,
    pitch: clampedPitch,
    bearingVel: active ? nextBearingVel : 0,
    pitchVel: active ? nextPitchVel : 0,
    active,
  };
}

const MIN_EXAGGERATION = 0.5;
const MAX_EXAGGERATION = 3.0;
const EMPTY_FC = Object.freeze({ type: 'FeatureCollection', features: [] });

let maplibreLoadPromise = null;

/** Clamp and normalize terrain exaggeration into a safe numeric range. */
export function normalizeExaggeration(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_EXAGGERATION;
  return Math.round(Math.min(MAX_EXAGGERATION, Math.max(MIN_EXAGGERATION, num)) * 100) / 100;
}

/** Expand Leaflet-style `{s}` subdomain placeholders into concrete tile URLs for MapLibre. */
export function expandSubdomains(url, subdomains) {
  if (!url || typeof url !== 'string') return [];
  if (!url.includes('{s}')) return [url];
  const chars = typeof subdomains === 'string' && subdomains.length > 0
    ? [...subdomains]
    : Array.isArray(subdomains) && subdomains.length > 0
      ? subdomains.map(String)
      : ['a', 'b', 'c'];
  return chars.map((sub) => url.replace(/\{s\}/g, sub));
}

/**
 * Convert the active 2D layer specification into MapLibre raster sources and layers.
 * Supports single-layer XYZ/ArcGIS, dual-layer custom sources (base + label overlay), overlays, and no-map mode.
 */
export function buildRasterSourcesAndLayers(layerSpec) {
  const sources = {};
  const layers = [];
  const key = layerSpec?.key || 'none';
  const provider = layerSpec?.provider || null;
  const overlays = Array.isArray(layerSpec?.overlays) ? layerSpec.overlays : [];
  const noMap = key === 'none' || !provider;
  const customMeta = `${provider?.custom?.name || ''} ${provider?.custom?.url || ''}`;
  const isSatellite = key.startsWith('satellite.')
    || /sat|imagery|aerial|hybrid|swissimage|lyrs=[syh]|卫星|影像/i.test(`${key} ${customMeta}`);
  const isDarkBasemap = !noMap
    && (key === 'road.esriDark' || /dark|night|暗色|夜/i.test(`${key} ${customMeta}`));
  const backgroundColor = noMap
    ? ((layerSpec?.noMapBg || '').trim() || '#181a1f')
    : (isDarkBasemap ? '#181d26' : (isSatellite ? '#3a463c' : '#dcdad2'));

  if (!noMap) {
    if (provider.custom?.url) {
      const custom = provider.custom;
      const sourceId = 'tv-base-0';
      const tileSize = Number(custom.tileSize) === 512 ? 512 : 256;
      const maxzoom = Number.isFinite(Number(custom.maxZoom)) ? Number(custom.maxZoom) : 19;
      const minzoom = Number.isFinite(Number(custom.minZoom)) ? Math.max(0, Number(custom.minZoom)) : 0;
      sources[sourceId] = {
        type: 'raster',
        tiles: expandSubdomains(custom.url, custom.subdomains),
        tileSize,
        minzoom,
        maxzoom,
        ...(custom.tms === true ? { scheme: 'tms' } : {}),
      };
      layers.push({
        id: sourceId,
        type: 'raster',
        source: sourceId,
        paint: { 'raster-fade-duration': 0 },
      });
      if (custom.overlayUrl) {
        const labelSourceId = 'tv-base-1';
        sources[labelSourceId] = {
          type: 'raster',
          tiles: expandSubdomains(custom.overlayUrl, custom.subdomains),
          tileSize,
          minzoom,
          maxzoom,
          ...(custom.tms === true ? { scheme: 'tms' } : {}),
        };
        layers.push({
          id: labelSourceId,
          type: 'raster',
          source: labelSourceId,
          paint: { 'raster-fade-duration': 0 },
        });
      }
    } else if (provider.url) {
      const sourceId = 'tv-base-0';
      const maxzoom = provider.options?.maxNativeZoom || provider.options?.maxZoom || 18;
      sources[sourceId] = {
        type: 'raster',
        tiles: expandSubdomains(provider.url, provider.options?.subdomains),
        tileSize: 256,
        maxzoom,
      };
      layers.push({
        id: sourceId,
        type: 'raster',
        source: sourceId,
        paint: { 'raster-fade-duration': 0 },
      });
    }
  }

  overlays.forEach((overlay, index) => {
    if (!overlay?.url) return;
    const sourceId = `tv-overlay-${index}`;
    const maxzoom = overlay.options?.maxNativeZoom || overlay.options?.maxZoom || 18;
    const opacity = Number.isFinite(overlay.options?.opacity) ? overlay.options.opacity : 0.85;
    sources[sourceId] = {
      type: 'raster',
      tiles: expandSubdomains(overlay.url, overlay.options?.subdomains),
      tileSize: 256,
      maxzoom,
    };
    layers.push({
      id: sourceId,
      type: 'raster',
      source: sourceId,
      paint: {
        'raster-opacity': opacity,
        'raster-fade-duration': 0,
      },
    });
  });

  return {
    sources,
    layers,
    noMap: noMap || Object.keys(sources).length === 0,
    isSatellite,
    isDarkBasemap,
    backgroundColor,
  };
}

function segmentPoints(segment) {
  return Array.isArray(segment) ? segment : (segment?.points || []);
}

function toCoordinates(points) {
  const coords = [];
  for (const pt of points || []) {
    if (!pt || !Number.isFinite(pt.lon) || !Number.isFinite(pt.lat)) continue;
    coords.push([pt.lon, pt.lat]);
  }
  return coords;
}

/**
 * Convert parsed GPX/KML/FIT track data into GeoJSON FeatureCollections for 3D rendering.
 * @param {any} gpx
 * @param {{ theme?: string, colorMode?: string, trackColorStartIndex?: number, referenceTracks?: any[] }} [opts]
 */
export function buildTrackGeoJson(gpx, {
  theme = '',
  colorMode = 'single',
  trackColorStartIndex = 0,
  referenceTracks = [],
} = {}) {
  const normalizedMode = normalizeTrackColorMode(colorMode);
  const startIndex = Number.isInteger(trackColorStartIndex) ? trackColorStartIndex : 0;
  const trackFeatures = [];
  const referenceFeatures = [];
  const waypointFeatures = [];
  const endpointFeatures = [];

  const tracks = Array.isArray(gpx?.tracks) ? gpx.tracks : [];
  const trackGroups = [];
  tracks.forEach((track, trackIndex) => {
    const baseColor = trackColorForIndex(startIndex + trackIndex, theme);
    const segments = Array.isArray(track?.segments) ? track.segments : [];
    const groupSegs = [];
    for (const segment of segments) {
      const rawPoints = segmentPoints(segment);
      if (rawPoints.length < 2) continue;
      groupSegs.push({ points: rawPoints });
      const points = rawPoints.length >= 3000
        ? lodColorPoints(rawPoints, 15, { minPoints: 3000, maxZoom: 16, pixelTolerance: 1.0 })
        : rawPoints;

      if (normalizedMode !== 'single') {
        const colored = mergeAdjacentColorSegments(computeColorSegments(points, normalizedMode)?.segments || []);
        if (colored.length > 0) {
          for (const run of colored) {
            const coords = toCoordinates(run.points);
            if (coords.length < 2) continue;
            trackFeatures.push({
              type: 'Feature',
              properties: { color: run.color },
              geometry: { type: 'LineString', coordinates: coords },
            });
          }
          continue;
        }
      }

      const coords = toCoordinates(points);
      if (coords.length < 2) continue;
      trackFeatures.push({
        type: 'Feature',
        properties: { color: baseColor },
        geometry: { type: 'LineString', coordinates: coords },
      });
    }
    if (groupSegs.length > 0) trackGroups.push({ segments: groupSegs });
  });

  if (!gpx?.network && trackGroups.length > 0 && trackGroups.length <= 20) {
    const resolved = resolveTrackEndpoints(trackGroups);
    for (const ep of resolved) {
      if (ep.last && ep.showEnd && Number.isFinite(ep.last.lon) && Number.isFinite(ep.last.lat)) {
        endpointFeatures.push({
          type: 'Feature',
          properties: {
            kind: 'end',
            ele: Number.isFinite(ep.last.ele) ? ep.last.ele : null,
            timeMs: ep.last.time instanceof Date ? ep.last.time.getTime() : null,
          },
          geometry: { type: 'Point', coordinates: [ep.last.lon, ep.last.lat] },
        });
      }
      if (ep.first && ep.showStart && Number.isFinite(ep.first.lon) && Number.isFinite(ep.first.lat)) {
        endpointFeatures.push({
          type: 'Feature',
          properties: {
            kind: 'start',
            ele: Number.isFinite(ep.first.ele) ? ep.first.ele : null,
            timeMs: ep.first.time instanceof Date ? ep.first.time.getTime() : null,
          },
          geometry: { type: 'Point', coordinates: [ep.first.lon, ep.first.lat] },
        });
      }
    }
  }

  const routes = Array.isArray(gpx?.routes) ? gpx.routes : [];
  routes.forEach((route, routeIndex) => {
    const coords = toCoordinates(route?.points || []);
    if (coords.length < 2) return;
    trackFeatures.push({
      type: 'Feature',
      properties: { color: trackColorForIndex(tracks.length + routeIndex, theme) },
      geometry: { type: 'LineString', coordinates: coords },
    });
  });

  for (const refEntry of referenceTracks || []) {
    const refTrack = refEntry?.track || refEntry;
    const refColor = typeof refEntry?.color === 'string' && refEntry.color ? refEntry.color : null;
    const segments = Array.isArray(refTrack?.segments) ? refTrack.segments : [];
    for (const segment of segments) {
      const rawPoints = segmentPoints(segment);
      if (rawPoints.length < 2) continue;
      const points = rawPoints.length >= 3000
        ? lodColorPoints(rawPoints, 15, { minPoints: 3000, maxZoom: 16, pixelTolerance: 1.0 })
        : rawPoints;
      const coords = toCoordinates(points);
      if (coords.length < 2) continue;
      referenceFeatures.push({
        type: 'Feature',
        properties: refColor ? { color: refColor, opacity: 0.85 } : {},
        geometry: { type: 'LineString', coordinates: coords },
      });
    }
  }

  (gpx?.waypoints || []).forEach((wpt, index) => {
    if (!wpt || !Number.isFinite(wpt.lon) || !Number.isFinite(wpt.lat)) return;
    waypointFeatures.push({
      type: 'Feature',
      properties: {
        index,
        name: wpt.name || '',
        hasPhoto: Array.isArray(wpt.images) && wpt.images.length > 0,
      },
      geometry: {
        type: 'Point',
        coordinates: [wpt.lon, wpt.lat],
      },
    });
  });

  return {
    tracks: { type: 'FeatureCollection', features: trackFeatures },
    references: { type: 'FeatureCollection', features: referenceFeatures },
    waypoints: { type: 'FeatureCollection', features: waypointFeatures },
    endpoints: { type: 'FeatureCollection', features: endpointFeatures },
  };
}

/** Check whether WebGL2 is available in the current browser environment. */
export function isWebGL2Supported() {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return false;
    gl.getExtension?.('WEBGL_lose_context')?.loseContext?.();
    return true;
  } catch {
    return false;
  }
}

/** Lazily load local MapLibre GL JS and CSS on first 3D activation. Resets cache on failure. */
export function loadMapLibre() {
  const win = /** @type {any} */ (typeof window !== 'undefined' ? window : null);
  if (win?.maplibregl) {
    void ensureStylesheet('vendor/maplibre/maplibre-gl.css?v=aa8ce130', { dataAttr: 'maplibreCss' });
    return Promise.resolve(win.maplibregl);
  }
  if (!maplibreLoadPromise) {
    maplibreLoadPromise = new Promise((resolve, reject) => {
      void ensureStylesheet('vendor/maplibre/maplibre-gl.css?v=aa8ce130', { dataAttr: 'maplibreCss' });
      const existing = document.querySelector('script[data-maplibre-js]');
      if (existing) existing.remove();
      const script = document.createElement('script');
      script.src = 'vendor/maplibre/maplibre-gl.js?v=aa8ce130';
      script.async = true;
      script.dataset.maplibreJs = '1';
      script.onload = () => {
        const loaded = /** @type {any} */ (window).maplibregl;
        if (loaded) resolve(loaded);
        else {
          maplibreLoadPromise = null;
          reject(new Error('MapLibre GL JS loaded without window.maplibregl'));
        }
      };
      script.onerror = () => {
        script.remove();
        maplibreLoadPromise = null;
        reject(new Error('Failed to load local MapLibre GL JS'));
      };
      document.head.appendChild(script);
    });
  }
  return maplibreLoadPromise;
}

function readCssVar(name, fallback) {
  if (typeof document === 'undefined') return fallback;
  const val = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return val || fallback;
}

/** Leaflet uses 256px world tiles while MapLibre uses 512px world scale (offset by 1 zoom level). */
export function leafletZoomToMapLibre(zoom) {
  const z = Number(zoom);
  const safe = Number.isFinite(z) ? z : 2;
  return Math.max(0, Math.min(20, safe - 1));
}

export function mapLibreZoomToLeaflet(zoom) {
  const z = Number(zoom);
  const safe = Number.isFinite(z) ? z : 1;
  return Math.max(1, Math.min(20, safe + 1));
}

const CSS_METERS_PER_PIXEL = 0.0254 / 96;
const CARDINAL_DIRS = Object.freeze(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']);

/** Normalize MapLibre bearing into heading degrees (0..359), cardinal code, needle angle and rotation flag. */
export function formatCompassHeading(bearing) {
  const raw = Number(bearing);
  const safe = Number.isFinite(raw) ? raw : 0;
  const heading = ((Math.round(safe) % 360) + 360) % 360;
  const dir = CARDINAL_DIRS[Math.round(heading / 45) % 8];
  const normalizedSigned = ((safe + 180) % 360 + 360) % 360 - 180;
  return {
    heading,
    dir,
    needleDeg: -safe,
    isRotated: Math.abs(normalizedSigned) >= 0.5,
  };
}

/** Compute a rounded metric scale bar width, label and Swiss-style 1 : N ratio for a ground resolution. */
export function computeScaleMetrics(metersPerPixel, maxWidthPx = 100) {
  if (!Number.isFinite(metersPerPixel) || metersPerPixel <= 0) {
    return { widthPx: 0, label: '', ratioText: '' };
  }
  const maxMeters = metersPerPixel * Math.max(40, maxWidthPx);
  let widthPx;
  let label;
  if (isImperial()) {
    const maxFeet = maxMeters * FEET_PER_METER;
    if (maxFeet >= 5280) {
      const maxMiles = maxMeters / METERS_PER_MILE;
      const pow10 = 10 ** Math.floor(Math.log10(maxMiles));
      const d = maxMiles / pow10;
      const roundedMi = d >= 5 ? 5 * pow10 : d >= 2 ? 2 * pow10 : pow10;
      widthPx = Math.max(24, Math.round((roundedMi * METERS_PER_MILE) / metersPerPixel));
      label = `${roundedMi} mi`;
    } else {
      const pow10 = 10 ** Math.floor(Math.log10(Math.max(1, maxFeet)));
      const d = maxFeet / pow10;
      const roundedFt = d >= 5 ? 5 * pow10 : d >= 2 ? 2 * pow10 : pow10;
      widthPx = Math.max(24, Math.round((roundedFt / FEET_PER_METER) / metersPerPixel));
      label = `${roundedFt} ft`;
    }
  } else {
    const pow10 = 10 ** Math.floor(Math.log10(maxMeters));
    const d = maxMeters / pow10;
    const rounded = d >= 5 ? 5 * pow10 : d >= 2 ? 2 * pow10 : pow10;
    widthPx = Math.max(24, Math.round(rounded / metersPerPixel));
    label = rounded >= 1000 ? `${rounded / 1000} km` : `${rounded} m`;
  }
  const ratioText = formatScaleDenominator(roundScaleDenominator(metersPerPixel / CSS_METERS_PER_PIXEL));
  return { widthPx, label, ratioText };
}

function createPinImageData({
  withPhoto = false,
  fillColor = '#f5c400',
  strokeColor = '#1b1b1b',
  coreColor = '#1b1b1b',
} = {}) {
  if (typeof document === 'undefined') return null;
  const width = 56;
  const height = 60;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Match 2D DATA_SYMBOLS.waypoint (viewBox 0 0 24 32 scaled into 24x27, centered at x=14, tip at y=28.5).
  ctx.save();
  ctx.scale(2, 2);
  ctx.shadowColor = 'rgba(0, 0, 0, 0.34)';
  ctx.shadowBlur = 2.5;
  ctx.shadowOffsetY = 1.2;

  ctx.beginPath();
  ctx.moveTo(14, 2.8);
  ctx.lineTo(21.2, 11.2);
  ctx.lineTo(14, 28.1);
  ctx.lineTo(6.8, 11.2);
  ctx.closePath();
  ctx.fillStyle = fillColor;
  ctx.fill();

  ctx.shadowColor = 'transparent';
  ctx.lineWidth = 1.5;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = strokeColor;
  ctx.stroke();

  // Inner survey core dot matching 2D --pin-core across all themes.
  ctx.beginPath();
  ctx.arc(14, 11.2, 2.9, 0, Math.PI * 2);
  ctx.fillStyle = coreColor;
  ctx.fill();

  if (withPhoto) {
    // Crisp white top-right camera glyph matching 2D .pin-camera.
    ctx.save();
    ctx.translate(16.2, 0.8);
    ctx.scale(11 / 24, 11 / 24);
    ctx.beginPath();
    ctx.moveTo(4, 7);
    ctx.lineTo(8, 7);
    ctx.lineTo(9.5, 5);
    ctx.lineTo(14.5, 5);
    ctx.lineTo(16, 7);
    ctx.lineTo(20, 7);
    ctx.lineTo(20, 19);
    ctx.lineTo(4, 19);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = strokeColor;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(12, 13, 3, 0, Math.PI * 2);
    ctx.lineWidth = 2;
    ctx.strokeStyle = strokeColor;
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();

  return ctx.getImageData(0, 0, width, height);
}

function createSelectedReticleImageData({
  accentColor = '#72e7ff',
  casingColor = '#ffffff',
} = {}) {
  if (typeof document === 'undefined') return null;
  const size = 44;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Match 2D snap-marker diamond reticle centered on the pin anchor coordinate.
  ctx.save();
  ctx.scale(2, 2);
  ctx.beginPath();
  ctx.moveTo(11, 3.2);
  ctx.lineTo(18.8, 11);
  ctx.lineTo(11, 18.8);
  ctx.lineTo(3.2, 11);
  ctx.closePath();
  ctx.lineWidth = 3.4;
  ctx.lineJoin = 'miter';
  ctx.strokeStyle = casingColor;
  ctx.stroke();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = accentColor;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(11, 11, 1.6, 0, Math.PI * 2);
  ctx.fillStyle = accentColor;
  ctx.fill();
  ctx.lineWidth = 0.9;
  ctx.strokeStyle = casingColor;
  ctx.stroke();
  ctx.restore();

  return ctx.getImageData(0, 0, size, size);
}

function registerPinIcons(mapInstance) {
  if (!mapInstance || typeof mapInstance.addImage !== 'function') return;
  const fillColor = readCssVar('--pin-fill', '#f5c400');
  const strokeColor = readCssVar('--pin-stroke', '#1b1b1b');
  const coreColor = readCssVar('--pin-core', strokeColor);
  const accentColor = readCssVar('--snap-accent', '#72e7ff');
  const casingColor = readCssVar('--snap-casing', '#ffffff');
  const plain = createPinImageData({ withPhoto: false, fillColor, strokeColor, coreColor });
  const photo = createPinImageData({ withPhoto: true, fillColor, strokeColor, coreColor });
  const reticle = createSelectedReticleImageData({ accentColor, casingColor });
  if (plain) {
    if (mapInstance.hasImage?.('tv-pin')) mapInstance.removeImage('tv-pin');
    mapInstance.addImage('tv-pin', plain, { pixelRatio: 2 });
  }
  if (photo) {
    if (mapInstance.hasImage?.('tv-pin-photo')) mapInstance.removeImage('tv-pin-photo');
    mapInstance.addImage('tv-pin-photo', photo, { pixelRatio: 2 });
  }
  if (reticle) {
    if (mapInstance.hasImage?.('tv-pin-selected')) mapInstance.removeImage('tv-pin-selected');
    mapInstance.addImage('tv-pin-selected', reticle, { pixelRatio: 2 });
  }
}

const PLAYBACK_SPRITE_SIZE = 96;
const PLAYBACK_SPRITE_FOOT_SHIFT = Object.freeze({
  hiker: 18,
  runner: 20,
  cyclist: 16,
});

function createPlaybackShadowImageData() {
  if (typeof document === 'undefined') return null;
  const size = 72;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(36, 36, 3, 36, 36, 32);
  grad.addColorStop(0, 'rgba(2, 6, 23, 0.82)');
  grad.addColorStop(0.52, 'rgba(2, 6, 23, 0.42)');
  grad.addColorStop(1, 'rgba(2, 6, 23, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(36, 36, 32, 0, Math.PI * 2);
  ctx.fill();
  return ctx.getImageData(0, 0, size, size);
}

function rasterizePlaybackSvg(svgMarkup, { dy = 0, flipX = false } = {}) {
  return new Promise((resolve) => {
    if (typeof document === 'undefined' || typeof Image === 'undefined' || !svgMarkup) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.onload = () => {
      try {
        const size = PLAYBACK_SPRITE_SIZE;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.save();
        ctx.shadowColor = 'rgba(2, 6, 23, 0.42)';
        ctx.shadowBlur = 4;
        ctx.shadowOffsetY = 2;
        if (flipX) {
          ctx.translate(size, 0);
          ctx.scale(-1, 1);
        }
        ctx.drawImage(img, 0, dy, size, size);
        ctx.restore();
        resolve(ctx.getImageData(0, 0, size, size));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;
  });
}

function registerPlaybackShadowIcon(mapInstance) {
  if (!mapInstance || typeof mapInstance.addImage !== 'function') return;
  if (mapInstance.hasImage?.('tv-pb-shadow')) return;
  const shadow = createPlaybackShadowImageData();
  if (shadow) {
    mapInstance.addImage('tv-pb-shadow', shadow, { pixelRatio: 2 });
  }
}

function registerPlaybackStyleSprites(mapInstance, styleId, bakedSet, onReady, isAlive) {
  if (!mapInstance || typeof mapInstance.addImage !== 'function') return;
  const alive = typeof isAlive === 'function' ? isAlive : () => Boolean(mapInstance && !mapInstance._removed);
  const meta = getPlaybackMarkerMeta(styleId);
  if (bakedSet.has(meta.id)) return;
  bakedSet.add(meta.id);
  registerPlaybackShadowIcon(mapInstance);

  const dy = PLAYBACK_SPRITE_FOOT_SHIFT[meta.id] || 0;
  const needsFlip = !meta.rotatesWhole && !meta.aerial;
  const tasks = [];
  const putImage = (id, data) => {
    if (!data || !alive() || !mapInstance.addImage) return false;
    if (mapInstance.hasImage?.(id)) mapInstance.removeImage(id);
    mapInstance.addImage(id, data, { pixelRatio: 2 });
    return true;
  };

  for (let f = 0; f < PLAYBACK_SPRITE_FRAME_COUNT; f++) {
    const svg = playbackMarkerSvgMarkup(meta.id, PLAYBACK_SPRITE_SIZE, f);
    if (!svg) continue;
    if (needsFlip) {
      tasks.push(
        rasterizePlaybackSvg(svg, { dy, flipX: false }).then((data) => putImage(`tv-pb-${meta.id}-r-${f}`, data)),
        rasterizePlaybackSvg(svg, { dy, flipX: true }).then((data) => putImage(`tv-pb-${meta.id}-l-${f}`, data)),
      );
    } else {
      tasks.push(
        rasterizePlaybackSvg(svg, { dy, flipX: false }).then((data) => putImage(`tv-pb-${meta.id}-${f}`, data)),
      );
    }
  }
  Promise.all(tasks).then(() => {
    if (!alive()) {
      bakedSet.delete(meta.id);
      return;
    }
    onReady?.();
  }).catch(() => {
    bakedSet.delete(meta.id);
  });
}

/** Build sky & atmospheric fog colors adapted to basemap brightness and no-map themes. */
export function buildSkyConfig({ noMap = false, isDark = false, isDarkBasemap = false } = {}) {
  if (isDarkBasemap || (noMap && isDark)) {
    return {
      'sky-color': '#111824',
      'sky-horizon-blend': 0.35,
      'horizon-color': '#1d2838',
      'horizon-fog-blend': 0.55,
      'fog-color': '#161e2b',
      'fog-ground-blend': 0.45,
    };
  }
  if (noMap) {
    return {
      'sky-color': '#cfd8e3',
      'sky-horizon-blend': 0.4,
      'horizon-color': '#e8ecf0',
      'horizon-fog-blend': 0.58,
      'fog-color': '#eef1f4',
      'fog-ground-blend': 0.48,
    };
  }
  return {
    'sky-color': '#88b7e6',
    'sky-horizon-blend': 0.4,
    'horizon-color': '#dbe9f6',
    'horizon-fog-blend': 0.58,
    'fog-color': '#e8eff5',
    'fog-ground-blend': 0.48,
  };
}

/** Build v5 hillshade paint properties with map-locked illumination anchor. */
export function buildHillshadePaint({ noMap = false, isSatellite = false } = {}) {
  if (noMap) {
    return {
      'hillshade-method': 'multidirectional',
      'hillshade-illumination-anchor': 'map',
      'hillshade-illumination-direction': [270, 315, 0, 45],
      'hillshade-illumination-altitude': [30, 35, 30, 35],
      'hillshade-exaggeration': 0.55,
      'hillshade-shadow-color': [
        'rgba(15, 25, 40, 0.45)',
        'rgba(15, 25, 40, 0.52)',
        'rgba(15, 25, 40, 0.40)',
        'rgba(15, 25, 40, 0.35)',
      ],
      'hillshade-highlight-color': [
        'rgba(255, 250, 238, 0.36)',
        'rgba(255, 250, 238, 0.42)',
        'rgba(255, 250, 238, 0.32)',
        'rgba(255, 250, 238, 0.28)',
      ],
    };
  }
  return {
    'hillshade-method': 'igor',
    'hillshade-illumination-anchor': 'map',
    'hillshade-illumination-direction': 335,
    'hillshade-illumination-altitude': 45,
    'hillshade-exaggeration': isSatellite ? 0.16 : 0.28,
    'hillshade-shadow-color': 'rgba(15, 25, 40, 0.42)',
    'hillshade-highlight-color': 'rgba(255, 248, 232, 0.28)',
  };
}

/** Build v5 color-relief layer definition shown only in no-map 3D mode. */
export function buildColorReliefLayer({ noMap = false } = {}) {
  return {
    id: 'tv-color-relief',
    type: 'color-relief',
    source: 'hillshade-dem',
    layout: {
      visibility: noMap ? 'visible' : 'none',
    },
    paint: {
      'color-relief-opacity': 0.72,
      'color-relief-color': [
        'interpolate',
        ['linear'],
        ['elevation'],
        0, '#4e7a52',
        300, '#769c63',
        800, '#b3b97a',
        1500, '#cdb380',
        2500, '#b08a65',
        3600, '#9c8f88',
        4800, '#e6e9ed',
      ],
    },
  };
}

function buildStyle({ layerSpec, geojson, exaggeration, waypointsVisible, casingColor, isClassicTheme }) {
  const raster = buildRasterSourcesAndLayers(layerSpec);
  const sources = {
    'terrain-dem': {
      type: 'raster-dem',
      tiles: [TERRARIUM_DEM_URL],
      encoding: 'terrarium',
      tileSize: 256,
      maxzoom: 15,
    },
    'hillshade-dem': {
      type: 'raster-dem',
      tiles: [TERRARIUM_DEM_URL],
      encoding: 'terrarium',
      tileSize: 256,
      maxzoom: 15,
    },
    ...raster.sources,
    'tv-ref-tracks': { type: 'geojson', data: geojson.references, tolerance: 0.2, maxzoom: 19 },
    'tv-tracks': { type: 'geojson', data: geojson.tracks, tolerance: 0.05, maxzoom: 20 },
    'tv-range-highlight': { type: 'geojson', data: EMPTY_FC, tolerance: 0.05, maxzoom: 20 },
    'tv-endpoints': { type: 'geojson', data: geojson.endpoints },
    'tv-waypoints': { type: 'geojson', data: geojson.waypoints },
    'tv-waypoint-selected': { type: 'geojson', data: EMPTY_FC },
    'tv-playback-actor': { type: 'geojson', data: EMPTY_FC },
    'tv-highlight': { type: 'geojson', data: EMPTY_FC },
  };

  const layers = [
    {
      id: 'tv-bg',
      type: 'background',
      paint: {
        'background-color': raster.backgroundColor,
      },
    },
    ...raster.layers,
    buildColorReliefLayer({ noMap: raster.noMap }),
    {
      id: 'tv-hillshade',
      type: 'hillshade',
      source: 'hillshade-dem',
      paint: buildHillshadePaint({ noMap: raster.noMap, isSatellite: raster.isSatellite }),
    },
    {
      id: 'tv-ref-line',
      type: 'line',
      source: 'tv-ref-tracks',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': ['coalesce', ['get', 'color'], '#94a3b8'],
        'line-width': 2.8,
        'line-opacity': ['coalesce', ['get', 'opacity'], 0.55],
      },
    },
    {
      id: 'tv-track-casing',
      type: 'line',
      source: 'tv-tracks',
      layout: {
        'line-join': 'round',
        'line-cap': 'round',
        visibility: isClassicTheme ? 'none' : 'visible',
      },
      paint: {
        'line-color': casingColor,
        'line-width': 6.5,
        'line-opacity': 0.9,
      },
    },
    {
      id: 'tv-track-line',
      type: 'line',
      source: 'tv-tracks',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': ['coalesce', ['get', 'color'], '#df2b1d'],
        'line-width': 4,
        'line-opacity': 0.96,
      },
    },
    {
      id: 'tv-range-highlight-casing',
      type: 'line',
      source: 'tv-range-highlight',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': readCssVar('--snap-casing', '#07141a'),
        'line-width': 10,
        'line-opacity': 0.88,
      },
    },
    {
      id: 'tv-range-highlight-line',
      type: 'line',
      source: 'tv-range-highlight',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': readCssVar('--profile-split-edge', '#72e7ff'),
        'line-width': 6,
        'line-opacity': 1,
      },
    },
    {
      id: 'tv-endpoints-end',
      type: 'circle',
      source: 'tv-endpoints',
      filter: ['==', ['get', 'kind'], 'end'],
      paint: {
        'circle-radius': 7.5,
        'circle-color': '#df2b1d',
        'circle-stroke-color': '#18212b',
        'circle-stroke-width': 1.8,
      },
    },
    {
      id: 'tv-endpoints-start',
      type: 'circle',
      source: 'tv-endpoints',
      filter: ['==', ['get', 'kind'], 'start'],
      paint: {
        'circle-radius': 5.5,
        'circle-color': '#249e58',
        'circle-stroke-color': '#18212b',
        'circle-stroke-width': 1.8,
      },
    },
    {
      id: 'tv-waypoints-plain',
      type: 'symbol',
      source: 'tv-waypoints',
      filter: ['!', ['boolean', ['get', 'hasPhoto'], false]],
      layout: {
        visibility: waypointsVisible ? 'visible' : 'none',
        'icon-image': 'tv-pin',
        'icon-anchor': 'bottom',
        'icon-allow-overlap': false,
        'icon-ignore-placement': false,
        'icon-padding': 4,
      },
    },
    {
      id: 'tv-waypoints-photo',
      type: 'symbol',
      source: 'tv-waypoints',
      filter: ['boolean', ['get', 'hasPhoto'], false],
      layout: {
        visibility: waypointsVisible ? 'visible' : 'none',
        'icon-image': 'tv-pin-photo',
        'icon-anchor': 'bottom',
        'icon-allow-overlap': false,
        'icon-ignore-placement': false,
        'icon-padding': 4,
      },
    },
    {
      id: 'tv-waypoint-selected-reticle',
      type: 'symbol',
      source: 'tv-waypoint-selected',
      layout: {
        visibility: waypointsVisible ? 'visible' : 'none',
        'icon-image': 'tv-pin-selected',
        'icon-anchor': 'center',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
    },
    {
      id: 'tv-highlight-circle',
      type: 'circle',
      source: 'tv-highlight',
      paint: {
        'circle-radius': 7,
        'circle-color': readCssVar('--profile-dot-bg', '#e5243b'),
        'circle-stroke-color': readCssVar('--profile-dot-ring', '#1b1b1b'),
        'circle-stroke-width': 2,
      },
    },
    {
      id: 'tv-playback-shadow',
      type: 'symbol',
      source: 'tv-playback-actor',
      layout: {
        'icon-image': 'tv-pb-shadow',
        'icon-anchor': 'center',
        'icon-pitch-alignment': 'map',
        'icon-rotation-alignment': 'map',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'icon-size': ['coalesce', ['get', 'shadowScale'], 0.85],
      },
      paint: {
        'icon-opacity': ['coalesce', ['get', 'shadowOpacity'], 0.42],
      },
    },
    {
      id: 'tv-playback-map-icon',
      type: 'symbol',
      source: 'tv-playback-actor',
      filter: ['==', ['get', 'align'], 'map'],
      layout: {
        'icon-image': ['get', 'icon'],
        'icon-anchor': 'center',
        'icon-offset': [0, -4],
        'icon-pitch-alignment': 'viewport',
        'icon-rotation-alignment': 'viewport',
        'icon-rotate': ['coalesce', ['get', 'bearing'], 0],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
    },
    {
      id: 'tv-playback-viewport-icon',
      type: 'symbol',
      source: 'tv-playback-actor',
      filter: ['==', ['get', 'align'], 'viewport'],
      layout: {
        'icon-image': ['get', 'icon'],
        'icon-anchor': 'bottom',
        'icon-offset': ['coalesce', ['get', 'offset'], ['literal', [0, 0]]],
        'icon-pitch-alignment': 'viewport',
        'icon-rotation-alignment': 'viewport',
        'icon-rotate': ['coalesce', ['get', 'tilt'], 0],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
    },
  ];

  return {
    version: 8,
    sources,
    layers,
    terrain: {
      source: 'terrain-dem',
      exaggeration,
    },
    sky: buildSkyConfig({
      noMap: raster.noMap,
      isDark: Boolean(layerSpec?.isDark),
      isDarkBasemap: raster.isDarkBasemap,
    }),
  };
}

/**
 * Create a lazy-loaded 3D terrain map controller backed by MapLibre GL JS + AWS Terrarium DEM.
 */
export function createMap3D() {
  let map = null;
  let maplibreLib = null;
  let activePopup = null;
  let interactionAbort = null;
  let hostContainer = null;
  let currentExaggeration = DEFAULT_EXAGGERATION;
  let currentRasterIds = [];
  let refreshScaleFn = null;
  let mounted = false;
  let styleReady = false;
  let pendingActions = [];
  let firstFrameRaf = 0;
  let baseLayerRaf = 0;
  let isFollowJumping = false;
  let cancelRotateInertiaFn = null;

  function runWhenReady(fn) {
    if (!map) return;
    if (styleReady) {
      fn();
    } else {
      pendingActions.push(fn);
    }
  }

  function flushPending() {
    if (!map) return;
    styleReady = true;
    const queue = pendingActions;
    pendingActions = [];
    for (const fn of queue) {
      try { fn(); } catch {}
    }
  }

  function prefersReducedMotion() {
    return typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  /**
   * @param {HTMLElement} container
   * @param {{
   *   center: any,
   *   zoom: number,
   *   pitch?: number,
   *   bearing?: number,
   *   gpx: any,
   *   layerSpec: any,
   *   theme?: string,
   *   colorMode?: string,
   *   trackColorStartIndex?: number,
   *   referenceTracks?: any[],
   *   exaggeration?: number,
   *   waypointsVisible?: boolean,
   *   onWaypointClick?: ((wpt: any) => void) | null,
   *   onScaleChange?: ((...args: any[]) => void) | null,
   *   onCompassChange?: ((...args: any[]) => void) | null,
   *   onUserInteract?: (() => void) | null,
   *   onFollowHoldChange?: ((holding: boolean) => void) | null,
   *   onFirstFrame?: (() => void) | null,
   * }} opts
   */
  async function mount(container, {
    center,
    zoom,
    pitch = DEFAULT_PITCH,
    bearing = DEFAULT_BEARING,
    gpx,
    layerSpec,
    theme = '',
    colorMode = 'single',
    trackColorStartIndex = 0,
    referenceTracks = [],
    exaggeration = currentExaggeration,
    waypointsVisible = true,
    onWaypointClick = null,
    onScaleChange = null,
    onCompassChange = null,
    onUserInteract = null,
    onFollowHoldChange = null,
    onFirstFrame = null,
  }) {
    if (!isWebGL2Supported()) {
      const err = new Error('WebGL2 is not available');
      err.name = 'WebGLUnsupportedError';
      throw err;
    }

    const maplibregl = await loadMapLibre();
    if (map) destroy();
    maplibreLib = maplibregl;

    hostContainer = container;
    hostContainer.textContent = '';
    currentExaggeration = normalizeExaggeration(exaggeration);

    const geojson = buildTrackGeoJson(gpx, {
      theme, colorMode, trackColorStartIndex, referenceTracks,
    });
    const casingColor = readCssVar('--track-casing', '#ffffff');
    const isClassicTheme = theme === 'classic';
    const style = buildStyle({
      layerSpec,
      geojson,
      exaggeration: currentExaggeration,
      waypointsVisible,
      casingColor,
      isClassicTheme,
    });
    currentRasterIds = Object.keys(style.sources)
      .filter((id) => id.startsWith('tv-base-') || id.startsWith('tv-overlay-'));
    currentBaseMaxZoom = extractBaseMaxZoom(style.sources);
    followHoldNotify = typeof onFollowHoldChange === 'function' ? onFollowHoldChange : null;

    const rawLng = Number(center?.lng ?? center?.[1] ?? 0);
    const rawLat = Number(center?.lat ?? center?.[0] ?? 20);
    const lng = Number.isFinite(rawLng) ? rawLng : 0;
    const lat = Number.isFinite(rawLat) ? rawLat : 20;
    const mlZoom = leafletZoomToMapLibre(zoom);

    styleReady = false;
    pendingActions = [];

    map = new maplibregl.Map({
      container: hostContainer,
      style,
      center: [lng, lat],
      zoom: mlZoom,
      pitch: 0,
      bearing: 0,
      maxPitch: MAX_PITCH,
      pixelRatio: Math.min(2, (typeof window !== 'undefined' && Number(window.devicePixelRatio)) || 1),
      anisotropicFilterPitch: 25,
      centerClampedToGround: true,
      fadeDuration: 0,
      maxTileCacheZoomLevels: 5,
      cancelPendingTileRequestsWhileZooming: true,
      attributionControl: false,
      canvasContextAttributes: {
        antialias: true,
        powerPreference: 'high-performance',
      },
      dragRotate: false,
      pitchWithRotate: false,
      boxZoom: false,
    });

    // Calibrated right-drag, middle-drag (browser-gesture safe), and Ctrl/Meta/Shift+left-drag rotation & pitch.
    const canvas = map.getCanvas();
    interactionAbort = new AbortController();
    const { signal } = interactionAbort;
    let rotating = false;
    let activePointerId = null;
    let lastX = 0;
    let lastY = 0;

    canvas.addEventListener('contextmenu', (event) => {
      event.preventDefault();
    }, { signal });
    canvas.addEventListener('mousedown', (event) => {
      // Suppress Windows/Chromium middle-click four-way autoscroll while dragging 3D camera.
      if (event.button === 1) event.preventDefault();
    }, { signal });
    canvas.addEventListener('auxclick', (event) => {
      if (event.button === 1) event.preventDefault();
    }, { signal });

    let rotateMoved = false;
    let rotateRaf = 0;
    let pendingRotateDx = 0;
    let pendingRotateDy = 0;
    let rotateBearingVel = 0;
    let rotatePitchVel = 0;
    let lastRotateMoveMs = 0;
    let rotateInertiaRaf = 0;
    let rotateInertiaActive = false;
    let rotateInertiaLastMs = 0;

    let dragging = false;
    let is3DDragging = false;
    const set3DDragging = (active) => {
      if (is3DDragging === active) return;
      is3DDragging = active;
      if (typeof document === 'undefined' || !document.body) return;
      document.body.classList.toggle('is-map-dragging', active);
    };

    const cancelRotateInertia = () => {
      const wasActive = rotateInertiaActive || Boolean(rotateInertiaRaf);
      if (rotateInertiaRaf) {
        cancelAnimationFrame(rotateInertiaRaf);
        rotateInertiaRaf = 0;
      }
      rotateInertiaActive = false;
      rotateBearingVel = 0;
      rotatePitchVel = 0;
      rotateInertiaLastMs = 0;
      if (wasActive && !rotating) set3DDragging(false);
    };
    cancelRotateInertiaFn = cancelRotateInertia;

    const stepInertiaFrame = (nowMs) => {
      rotateInertiaRaf = 0;
      if (!map || !rotateInertiaActive) {
        rotateInertiaActive = false;
        if (!rotating) set3DDragging(false);
        return;
      }
      const dtSec = rotateInertiaLastMs > 0
        ? Math.max(0.004, Math.min(0.064, (nowMs - rotateInertiaLastMs) / 1000))
        : 0.016;
      rotateInertiaLastMs = nowMs;
      const stepped = stepRotationInertia({
        bearing: map.getBearing(),
        pitch: map.getPitch(),
        bearingVel: rotateBearingVel,
        pitchVel: rotatePitchVel,
        dtSec,
        maxPitch: MAX_PITCH,
      });
      rotateBearingVel = stepped.bearingVel;
      rotatePitchVel = stepped.pitchVel;
      rotateInertiaActive = stepped.active;
      map.jumpTo({ bearing: stepped.bearing, pitch: stepped.pitch });
      if (rotateInertiaActive) {
        rotateInertiaRaf = requestAnimationFrame(stepInertiaFrame);
      } else {
        rotateInertiaLastMs = 0;
        if (!rotating) set3DDragging(false);
      }
    };

    const flushRotate = () => {
      rotateRaf = 0;
      if (!map || (pendingRotateDx === 0 && pendingRotateDy === 0)) return;
      const dx = pendingRotateDx;
      const dy = pendingRotateDy;
      pendingRotateDx = 0;
      pendingRotateDy = 0;
      const nextBearing = map.getBearing() + dx * ROTATE_BEARING_SENSITIVITY;
      const nextPitch = Math.max(0, Math.min(MAX_PITCH, map.getPitch() - dy * ROTATE_PITCH_SENSITIVITY));
      map.jumpTo({ bearing: nextBearing, pitch: nextPitch });
    };
    const cancelRotateRaf = () => {
      if (rotateRaf) {
        cancelAnimationFrame(rotateRaf);
        rotateRaf = 0;
      }
      pendingRotateDx = 0;
      pendingRotateDy = 0;
      cancelRotateInertia();
    };
    signal.addEventListener('abort', cancelRotateRaf, { once: true });
    const releasePointerHold = () => {
      if (!followPointerDown) return;
      followPointerDown = false;
      if (!followUserDragging && !lastPlaybackPlaying && followEnabled && (followEngaging || followManualHoldUntilMs > 0)) {
        schedulePausedFollowTick();
      }
    };
    window.addEventListener('pointerup', releasePointerHold, { signal });
    window.addEventListener('pointercancel', releasePointerHold, { signal });
    window.addEventListener('blur', releasePointerHold, { signal });

    canvas.addEventListener('pointerdown', (event) => {
      cancelRotateInertia();
      if (followEnabled && (event.button === 0 || event.button === 1 || event.button === 2)) {
        // Pause follow jumpTo() immediately on pointerdown so MapLibre's dragPan handler is never cancelled by map.stop()
        followPointerDown = true;
        cancelFollowIdleRaf();
      }
      if (!is3DRotateTrigger(event)) return;
      event.preventDefault();
      event.stopPropagation();
      rotating = true;
      rotateMoved = false;
      rotateBearingVel = 0;
      rotatePitchVel = 0;
      lastRotateMoveMs = 0;
      activePointerId = event.pointerId;
      lastX = event.clientX;
      lastY = event.clientY;
      try { canvas.setPointerCapture(event.pointerId); } catch {}
      canvas.style.cursor = 'grabbing';
    }, { signal });

    canvas.addEventListener('pointermove', (event) => {
      if (!rotating || event.pointerId !== activePointerId || !map) return;
      const dx = event.clientX - lastX;
      const dy = event.clientY - lastY;
      if (!rotateMoved && Math.hypot(dx, dy) < 2) return;
      const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (!rotateMoved) {
        rotateMoved = true;
        set3DDragging(true);
        beginElasticFollowHold();
        onUserInteract?.();
      }
      const dtSec = lastRotateMoveMs > 0
        ? Math.max(0.004, Math.min(0.08, (nowMs - lastRotateMoveMs) / 1000))
        : 0.016;
      const instBearingVel = Math.max(
        -ROTATE_INERTIA_MAX_VEL_DEG_PER_SEC,
        Math.min(ROTATE_INERTIA_MAX_VEL_DEG_PER_SEC, (dx * ROTATE_BEARING_SENSITIVITY) / dtSec),
      );
      const instPitchVel = Math.max(
        -ROTATE_INERTIA_MAX_VEL_DEG_PER_SEC,
        Math.min(ROTATE_INERTIA_MAX_VEL_DEG_PER_SEC, (-dy * ROTATE_PITCH_SENSITIVITY) / dtSec),
      );
      rotateBearingVel = rotateBearingVel * 0.45 + instBearingVel * 0.55;
      rotatePitchVel = rotatePitchVel * 0.45 + instPitchVel * 0.55;
      lastRotateMoveMs = nowMs;
      lastX = event.clientX;
      lastY = event.clientY;
      pendingRotateDx += dx;
      pendingRotateDy += dy;
      if (!rotateRaf) {
        rotateRaf = requestAnimationFrame(flushRotate);
      }
    }, { signal });

    const stopRotate = (event) => {
      if (!rotating || (event && event.pointerId !== activePointerId)) return;
      if (rotateRaf) {
        cancelAnimationFrame(rotateRaf);
        flushRotate();
      }
      let startedInertia = false;
      if (rotateMoved) {
        rotateMoved = false;
        releaseElasticFollowHold();
        const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const fresh = lastRotateMoveMs > 0 && (nowMs - lastRotateMoveMs) < 90;
        if (fresh && !prefersReducedMotion()
          && Math.hypot(rotateBearingVel, rotatePitchVel) >= ROTATE_INERTIA_MIN_START_DEG_PER_SEC) {
          startedInertia = true;
          rotateInertiaActive = true;
          rotateInertiaLastMs = nowMs;
          rotateInertiaRaf = requestAnimationFrame(stepInertiaFrame);
        }
      }
      rotating = false;
      if (!startedInertia) {
        rotateBearingVel = 0;
        rotatePitchVel = 0;
        set3DDragging(false);
      }
      try { canvas.releasePointerCapture(activePointerId); } catch {}
      activePointerId = null;
      canvas.style.cursor = '';
    };
    canvas.addEventListener('pointerup', stopRotate, { signal });
    canvas.addEventListener('pointercancel', stopRotate, { signal });

    // Suppress transient tile/DEM network errors so offline or slow regions degrade gracefully.
    map.on('error', () => {});

    const interactiveLayers = [
      'tv-waypoints-photo', 'tv-waypoints-plain',
      'tv-endpoints-start', 'tv-endpoints-end',
    ];
    for (const layerId of interactiveLayers) {
      map.on('mouseenter', layerId, () => {
        if (!rotating) canvas.style.cursor = 'pointer';
      });
      map.on('mouseleave', layerId, () => {
        if (!rotating) canvas.style.cursor = '';
      });
    }

    map.on('click', (event) => {
      if (!styleReady || !map) return;
      const queryExisting = (geom, ids) => {
        const layers = ids.filter((id) => map?.getLayer?.(id));
        if (layers.length === 0) return [];
        return map?.queryRenderedFeatures?.(geom, { layers }) || [];
      };
      const hitBox = [
        [event.point.x - 8, event.point.y - 8],
        [event.point.x + 8, event.point.y + 8],
      ];
      const photoHits = queryExisting(hitBox, ['tv-waypoints-photo']);
      const wptHits = photoHits.length > 0
        ? photoHits
        : queryExisting(hitBox, ['tv-waypoints-plain']);
      if (wptHits.length > 0) {
        const feature = wptHits[0];
        const index = Number(feature.properties?.index);
        const coords = feature.geometry?.type === 'Point' ? feature.geometry.coordinates : null;
        onWaypointClick?.({
          index,
          lon: coords?.[0],
          lat: coords?.[1],
          name: feature.properties?.name || '',
        });
        return;
      }
      const epHits = queryExisting(event.point, ['tv-endpoints-start', 'tv-endpoints-end']);
      if (epHits.length > 0) {
        const feature = epHits[0];
        const coords = feature.geometry?.type === 'Point' ? feature.geometry.coordinates : null;
        const ele = feature.properties?.ele;
        const timeMs = feature.properties?.timeMs;
        onWaypointClick?.({
          kind: feature.properties?.kind || 'start',
          lon: coords?.[0],
          lat: coords?.[1],
          ele: Number.isFinite(Number(ele)) && ele !== null ? Number(ele) : undefined,
          time: Number.isFinite(Number(timeMs)) && timeMs !== null ? new Date(Number(timeMs)) : undefined,
        });
        return;
      }
      closePopup();
    });

    let scaleFrame = 0;
    let scaleTrailingTimer = 0;
    let lastScaleEmitMs = 0;
    let lastScaleZoom = NaN;
    let lastScalePitch = NaN;
    let lastCompassBearingQ = NaN;
    const clearScaleTimers = () => {
      if (scaleFrame) {
        cancelAnimationFrame(scaleFrame);
        scaleFrame = 0;
      }
      if (scaleTrailingTimer) {
        clearTimeout(scaleTrailingTimer);
        scaleTrailingTimer = 0;
      }
    };
    const emitScale = () => {
      scaleFrame = 0;
      if (!map || !onScaleChange) return;
      lastScaleEmitMs = performance.now();
      lastScaleZoom = map.getZoom();
      lastScalePitch = map.getPitch();
      const w = hostContainer?.clientWidth || 0;
      const h = hostContainer?.clientHeight || 0;
      let metersPerPx = 0;
      if (w >= 200 && h >= 100) {
        try {
          const p1 = map.unproject([w / 2, h / 2]);
          const p2 = map.unproject([w / 2 + 100, h / 2]);
          if (p1 && p2) {
            metersPerPx = distanceMeters({ lat: p1.lat, lon: p1.lng }, { lat: p2.lat, lon: p2.lng }) / 100;
          }
        } catch {}
      }
      if (!Number.isFinite(metersPerPx) || metersPerPx <= 0) {
        const c = map.getCenter();
        const leafZoom = mapLibreZoomToLeaflet(map.getZoom());
        const lat = Math.max(-85, Math.min(85, c?.lat ?? 0));
        metersPerPx = (156543.03392 * Math.cos((lat * Math.PI) / 180)) / (2 ** leafZoom);
      }
      onScaleChange(computeScaleMetrics(metersPerPx));
    };
    const scheduleScaleImmediate = () => {
      if (!onScaleChange) return;
      if (scaleTrailingTimer) {
        clearTimeout(scaleTrailingTimer);
        scaleTrailingTimer = 0;
      }
      if (!scaleFrame) scaleFrame = requestAnimationFrame(emitScale);
    };
    const scheduleScale = () => {
      if (!onScaleChange || scaleFrame) return;
      const now = performance.now();
      const elapsed = now - lastScaleEmitMs;
      if (playbackFollowActive && map) {
        if (
          elapsed < 250
          && Math.abs(map.getZoom() - lastScaleZoom) < 0.05
          && Math.abs(map.getPitch() - lastScalePitch) < 0.5
        ) {
          return;
        }
      } else if (elapsed < SCALE_THROTTLE_MS) {
        if (!scaleTrailingTimer) {
          scaleTrailingTimer = setTimeout(() => {
            scaleTrailingTimer = 0;
            if (!scaleFrame && map) scaleFrame = requestAnimationFrame(emitScale);
          }, Math.max(16, SCALE_THROTTLE_MS - elapsed));
        }
        return;
      }
      scaleFrame = requestAnimationFrame(emitScale);
    };
    if (onScaleChange) {
      refreshScaleFn = emitScale;
      map.on('move', scheduleScale);
      map.on('moveend', scheduleScaleImmediate);
      map.on('resize', scheduleScaleImmediate);
      signal.addEventListener('abort', () => {
        clearScaleTimers();
        refreshScaleFn = null;
      });
    }

    const emitCompass = () => {
      if (!map || !onCompassChange) return;
      const bearing = map.getBearing();
      const roundedQ = Math.round(bearing * 4);
      if (roundedQ === lastCompassBearingQ) return;
      lastCompassBearingQ = roundedQ;
      onCompassChange(formatCompassHeading(bearing));
    };
    const on3DInteractStart = () => {
      if (!isFollowJumping) set3DDragging(true);
    };
    map.on('movestart', on3DInteractStart);
    map.on('dragstart', () => {
      dragging = true;
      cancelRotateInertia();
      set3DDragging(true);
      beginElasticFollowHold();
      onUserInteract?.();
    });
    map.on('dragend', () => {
      dragging = false;
      releaseElasticFollowHold();
      if (!rotating && !rotateInertiaActive && !map.isMoving?.()) {
        set3DDragging(false);
      }
    });
    map.on('zoomstart', on3DInteractStart);
    map.on('rotatestart', on3DInteractStart);
    map.on('pitchstart', on3DInteractStart);
    map.on('moveend', () => {
      if (!dragging && !rotating && !rotateInertiaActive) {
        set3DDragging(false);
      }
    });
    map.on('wheel', () => {
      cancelRotateInertia();
      if (followEnabled) {
        const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
        followWheelPendingUntilMs = nowMs + WHEEL_FOLLOW_GUARD_MS;
      }
      onUserInteract?.();
    });
    map.on('zoomend', () => {
      if (followEnabled && followWheelPendingUntilMs > 0 && map) {
        followWheelPendingUntilMs = 0;
        followUserZoom = map.getZoom();
      }
    });
    if (onCompassChange) {
      map.on('rotate', emitCompass);
      map.on('move', emitCompass);
    }

    const mountedMap = map;
    map.once('style.load', () => {
      if (map !== mountedMap || !map) return;
      registerPinIcons(map);
      bakedPlaybackStyles.clear();
      registerPlaybackStyleSprites(
        mountedMap,
        playbackMarkerStyle,
        bakedPlaybackStyles,
        () => {
          if (map === mountedMap && lastPlaybackLatLon) syncPlaybackSymbolLayer(true);
        },
        () => Boolean(map === mountedMap && mountedMap && !mountedMap._removed),
      );
      flushPending();
      if (pendingPlaybackPose) {
        const latestPose = pendingPlaybackPose;
        pendingPlaybackPose = null;
        applyPlaybackPoseReady(latestPose);
      }
      emitScale();
      emitCompass();
      if (!map) return;
      if (!followEnabled) {
        map.easeTo({
          pitch,
          bearing,
          duration: prefersReducedMotion() ? 0 : 520,
          freezeElevation: true,
        });
      }
      if (onFirstFrame) {
        let notified = false;
        const notify = () => {
          firstFrameRaf = 0;
          if (notified || map !== mountedMap) return;
          notified = true;
          onFirstFrame();
        };
        map.once('render', () => {
          if (map !== mountedMap) return;
          firstFrameRaf = requestAnimationFrame(notify);
        });
        map.triggerRepaint();
      }
    });

    mounted = true;
  }

  function getCamera() {
    if (!map) return null;
    const c = map.getCenter();
    return {
      center: { lat: c.lat, lng: c.lng },
      zoom: mapLibreZoomToLeaflet(map.getZoom()),
      pitch: map.getPitch(),
      bearing: map.getBearing(),
    };
  }

  function setExaggeration(value) {
    currentExaggeration = normalizeExaggeration(value);
    runWhenReady(() => {
      if (!map) return;
      map.setTerrain({ source: 'terrain-dem', exaggeration: currentExaggeration });
    });
    return currentExaggeration;
  }

  function resetNorth() {
    if (!map) return;
    cancelRotateInertiaFn?.();
    map.easeTo({
      bearing: DEFAULT_BEARING,
      pitch: DEFAULT_PITCH,
      duration: prefersReducedMotion() ? 0 : 420,
    });
  }

  function zoomIn() {
    if (!map) return;
    cancelRotateInertiaFn?.();
    map.zoomIn({ duration: prefersReducedMotion() ? 0 : 240 });
  }

  function zoomOut() {
    if (!map) return;
    cancelRotateInertiaFn?.();
    map.zoomOut({ duration: prefersReducedMotion() ? 0 : 240 });
  }

  function fitBounds(bounds, { animate = true } = {}) {
    if (!map || !bounds) return;
    cancelRotateInertiaFn?.();
    const sw = typeof bounds.getSouthWest === 'function' ? bounds.getSouthWest() : null;
    const ne = typeof bounds.getNorthEast === 'function' ? bounds.getNorthEast() : null;
    if (!sw || !ne) return;
    map.fitBounds(
      [[sw.lng, sw.lat], [ne.lng, ne.lat]],
      {
        padding: { top: 64, right: 64, bottom: 130, left: 64 },
        pitch: map.getPitch(),
        bearing: map.getBearing(),
        duration: animate && !prefersReducedMotion() ? 450 : 0,
      },
    );
  }

  let highlightActive = false;

  function setHighlightPoint(lat, lon) {
    const hasPoint = Number.isFinite(lat) && Number.isFinite(lon);
    if (!hasPoint && !highlightActive) return;
    highlightActive = hasPoint;
    runWhenReady(() => {
      const source = map?.getSource('tv-highlight');
      if (!source || typeof source.setData !== 'function') return;
      if (!hasPoint) {
        source.setData(EMPTY_FC);
        return;
      }
      source.setData({
        type: 'FeatureCollection',
        features: [{
          type: 'Feature',
          properties: {},
          geometry: { type: 'Point', coordinates: [lon, lat] },
        }],
      });
    });
  }

  const ELASTIC_FOLLOW_RESUME_MS = 1800;
  const WHEEL_FOLLOW_GUARD_MS = 350;
  let currentBaseMaxZoom = 18;
  let followEnabled = false;
  let followEngaging = false;
  let followPointerDown = false;
  let followUserDragging = false;
  let followManualHoldUntilMs = 0;
  let followHoldingReported = false;
  let followWheelPendingUntilMs = 0;
  let followTargetZoom = null;
  let followUserZoom = null;
  let followLastCamMs = 0;
  let followTargetPose = null;
  let followIdleRaf = 0;
  let followHoldNotify = null;
  let pendingPlaybackPose = null;
  let pendingFollowJustEnabled = false;
  let cachedFollowPadBottom = 0;
  let cachedFollowPadAtMs = 0;

  function getFollowPaddingBottom(nowMs) {
    if (nowMs - cachedFollowPadAtMs < 250) return cachedFollowPadBottom;
    cachedFollowPadAtMs = nowMs;
    if (typeof document === 'undefined') {
      cachedFollowPadBottom = 0;
      return 0;
    }
    const profileEl = document.getElementById('profile');
    if (!profileEl || profileEl.hidden || profileEl.classList.contains('is-collapsed')) {
      cachedFollowPadBottom = 0;
      return 0;
    }
    const rect = profileEl.getBoundingClientRect();
    const vh = hostContainer?.clientHeight || window.innerHeight || 800;
    if (!(rect.height > 40) || rect.top >= vh - 10) {
      cachedFollowPadBottom = 0;
      return 0;
    }
    cachedFollowPadBottom = Math.round(Math.min(Math.max(0, vh * 0.36), rect.height * 0.78));
    return cachedFollowPadBottom;
  }

  function extractBaseMaxZoom(sources) {
    if (!sources || typeof sources !== 'object') return 16.2;
    let best = 0;
    for (const [id, src] of Object.entries(sources)) {
      if (!id.startsWith('tv-base-')) continue;
      const mz = Number(src?.maxzoom);
      if (Number.isFinite(mz) && mz > best) best = mz;
    }
    return best > 0 ? best : 16.2;
  }

  function reportFollowHolding(next) {
    const val = Boolean(next);
    if (val === followHoldingReported) return;
    followHoldingReported = val;
    followHoldNotify?.(val);
  }

  function cancelFollowIdleRaf() {
    if (followIdleRaf) {
      cancelAnimationFrame(followIdleRaf);
      followIdleRaf = 0;
    }
  }

  function beginElasticFollowHold() {
    if (!followEnabled) return;
    followUserDragging = true;
    followEngaging = false;
    followManualHoldUntilMs = Infinity;
    cancelFollowIdleRaf();
    reportFollowHolding(true);
  }

  function releaseElasticFollowHold() {
    if (!followEnabled) return;
    followUserDragging = false;
    followWheelPendingUntilMs = 0;
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    followManualHoldUntilMs = nowMs + ELASTIC_FOLLOW_RESUME_MS;
    reportFollowHolding(true);
    if (!lastPlaybackPlaying) {
      schedulePausedFollowTick();
    }
  }

  function shortestAngleDiff(fromDeg, toDeg) {
    return ((((toDeg - fromDeg) % 360) + 540) % 360) - 180;
  }

  function stepFollowCamera(nowMs) {
    if (!map || !followEnabled || !followTargetPose) return false;
    if (followWheelPendingUntilMs > 0 && nowMs >= followWheelPendingUntilMs) {
      followWheelPendingUntilMs = 0;
      followUserZoom = map.getZoom();
    }
    if (followUserDragging || followPointerDown || followWheelPendingUntilMs > 0) return false;
    if (followManualHoldUntilMs > 0) {
      if (nowMs < followManualHoldUntilMs) return false;
      followManualHoldUntilMs = 0;
      followEngaging = true;
      followLastCamMs = nowMs;
      reportFollowHolding(false);
    }

    const { targetLat, targetLon, targetBearing, targetPitch } = followTargetPose;
    if (!Number.isFinite(targetLat) || !Number.isFinite(targetLon)) return false;

    const dtSec = followLastCamMs > 0
      ? Math.max(0.008, Math.min(0.08, (nowMs - followLastCamMs) / 1000))
      : 0.016;
    followLastCamMs = nowMs;

    const curCenter = map.getCenter();
    const curBearing = map.getBearing();
    const curPitch = map.getPitch();
    const curZoom = map.getZoom();

    const desiredZoom = Number.isFinite(followUserZoom)
      ? followUserZoom
      : (Number.isFinite(followTargetZoom) ? followTargetZoom : curZoom);

    const padBottom = getFollowPaddingBottom(nowMs);
    const followPadding = { top: 24, right: 0, bottom: padBottom, left: 0 };

    // Work around MapLibre v5 bug where easeTo() sets _elevationFreeze = true in _prepareElevation()
    // without clearing it when stopped/finished, and jumpTo({ zoom: float }) queries terrain at a
    // non-integer tile zoom (returning 0m sea level and leaving the camera aimed underground).
    if (map._elevationFreeze) {
      map._elevationFreeze = false;
    }
    const resolveGroundElevation = (lng, lat) => {
      const queried = typeof map.queryTerrainElevation === 'function'
        ? map.queryTerrainElevation([lng, lat])
        : null;
      const curEle = Number(map.transform?.elevation);
      if (Number.isFinite(queried) && (Math.abs(queried) > 0.01 || !(Number.isFinite(curEle) && Math.abs(curEle) > 5))) {
        return queried;
      }
      return Number.isFinite(curEle) ? curEle : undefined;
    };

    // Lightweight screen-safe-zone self-healing: if the actor drifts near or outside the visible frame, re-engage glide
    if (!followEngaging && lastPlaybackLatLon) {
      const projected = map.project?.([lastPlaybackLatLon[1], lastPlaybackLatLon[0]]);
      const vw = hostContainer?.clientWidth || window.innerWidth || 1200;
      const vh = hostContainer?.clientHeight || window.innerHeight || 800;
      const visH = Math.max(140, vh - padBottom);
      if (
        projected
        && Number.isFinite(projected.x)
        && Number.isFinite(projected.y)
        && (
          projected.x < vw * 0.14
          || projected.x > vw * 0.86
          || projected.y < visH * 0.14
          || projected.y > visH * 0.88
        )
      ) {
        followEngaging = true;
      }
    }

    const jumpFollow = (opts) => {
      isFollowJumping = true;
      try {
        map.jumpTo(opts);
      } finally {
        isFollowJumping = false;
      }
    };

    if (followEngaging) {
      const alpha = 1 - Math.exp(-dtSec * 6.8);
      const nextLng = curCenter.lng + shortestAngleDiff(curCenter.lng, targetLon) * alpha;
      const nextLat = curCenter.lat + (targetLat - curCenter.lat) * alpha;
      const bearingDiff = shortestAngleDiff(curBearing, targetBearing);
      const nextBearing = curBearing + bearingDiff * alpha;
      const pitchDiff = targetPitch - curPitch;
      const nextPitch = curPitch + pitchDiff * alpha;
      const zoomDiff = desiredZoom - curZoom;
      const nextZoom = curZoom + zoomDiff * alpha;

      const settled = Math.abs(targetLat - nextLat) < 0.00003
        && Math.abs(targetLon - nextLng) < 0.00003
        && Math.abs(bearingDiff) < 0.6
        && Math.abs(pitchDiff) < 0.5
        && Math.abs(zoomDiff) < 0.03;

      if (settled) {
        followEngaging = false;
        const groundEle = resolveGroundElevation(targetLon, targetLat);
        jumpFollow({
          center: [targetLon, targetLat],
          bearing: targetBearing,
          pitch: targetPitch,
          zoom: desiredZoom,
          padding: followPadding,
          ...(groundEle !== undefined ? { elevation: groundEle } : {}),
        });
        return false;
      }

      const groundEle = resolveGroundElevation(nextLng, nextLat);
      jumpFollow({
        center: [nextLng, nextLat],
        bearing: nextBearing,
        pitch: nextPitch,
        zoom: nextZoom,
        padding: followPadding,
        ...(groundEle !== undefined ? { elevation: groundEle } : {}),
      });
      return true;
    }

    // Locked-in steady follow: zero zoom churn so tile cache stays 100% warm at 60fps
    const groundEle = resolveGroundElevation(targetLon, targetLat);
    jumpFollow({
      center: [targetLon, targetLat],
      bearing: targetBearing,
      pitch: targetPitch,
      padding: followPadding,
      ...(groundEle !== undefined ? { elevation: groundEle } : {}),
    });
    return false;
  }

  function schedulePausedFollowTick() {
    if (followIdleRaf || lastPlaybackPlaying || !followEnabled) return;
    const tick = (ts) => {
      followIdleRaf = 0;
      if (lastPlaybackPlaying || !followEnabled || !map) return;
      const nowMs = Number.isFinite(ts) ? ts : (typeof performance !== 'undefined' ? performance.now() : Date.now());
      if (followUserDragging || followPointerDown) return;
      if (followManualHoldUntilMs > 0 && nowMs < followManualHoldUntilMs) {
        followIdleRaf = requestAnimationFrame(tick);
        return;
      }
      const stillTransitioning = stepFollowCamera(nowMs);
      if (stillTransitioning) {
        followIdleRaf = requestAnimationFrame(tick);
      }
    };
    followIdleRaf = requestAnimationFrame(tick);
  }

  let playbackMarkerStyle = getSavedPlaybackMarkerStyle();
  const bakedPlaybackStyles = new Set();
  let lastPlaybackLatLon = null;
  let lastPlaybackIconBearing = 0;
  let prevPlaybackIconBearing = null;
  let lastPlaybackBearingTimeMs = 0;
  let smoothedBankDeg = 0;
  let smoothedSlopeDeg = 0;
  let lastPlaybackGrade = 0;
  let lastPlaybackDirection = 1;
  let lastPlaybackSpeed = 1;
  let playbackAnimPhase = 0;
  let lastPlaybackPlaying = false;
  let playbackFollowActive = false;
  let lastAppliedSymbolKey = '';
  let playbackRotateHooked = false;

  function syncPlaybackSymbolLayer(force = false) {
    if (!map) return;
    const source = map.getSource?.('tv-playback-actor');
    if (!source || typeof source.setData !== 'function') return;
    if (!lastPlaybackLatLon) {
      if (lastAppliedSymbolKey !== '') {
        lastAppliedSymbolKey = '';
        source.setData(EMPTY_FC);
      }
      return;
    }
    const [lat, lon] = lastPlaybackLatLon;
    const meta = getPlaybackMarkerMeta(playbackMarkerStyle);
    if (!bakedPlaybackStyles.has(meta.id)) {
      const requestedStyle = meta.id;
      const targetMap = map;
      registerPlaybackStyleSprites(
        targetMap,
        requestedStyle,
        bakedPlaybackStyles,
        () => {
          if (map === targetMap && playbackMarkerStyle === requestedStyle && lastPlaybackLatLon) {
            syncPlaybackSymbolLayer(true);
          }
        },
        () => Boolean(map === targetMap && targetMap && !targetMap._removed),
      );
    }
    const screenBearing = lastPlaybackIconBearing - (map.getBearing?.() || 0);
    const normScreen = ((screenBearing % 360) + 360) % 360;
    const flipSign = normScreen > 180 ? -1 : 1;
    const frameIdx = Math.floor(playbackAnimPhase) % PLAYBACK_SPRITE_FRAME_COUNT;

    const icon = (!meta.rotatesWhole && !meta.aerial)
      ? `tv-pb-${meta.id}-${flipSign < 0 ? 'l' : 'r'}-${frameIdx}`
      : `tv-pb-${meta.id}-${frameIdx}`;
    const align = meta.rotatesWhole ? 'map' : 'viewport';

    const slopeContribution = meta.rotatesWhole
      ? 0
      : -smoothedSlopeDeg * meta.slopeWeight * flipSign;
    const bankContribution = smoothedBankDeg * meta.bankWeight;
    const tiltDeg = Math.max(-18, Math.min(18, slopeContribution + bankContribution));
    // Upright viewport-aligned map icons (pulse/suv) rotate smoothly along screen-relative travel heading
    const bearingDeg = normScreen;

    const pitchDeg = Math.max(0, Math.min(68, Number(map.getPitch?.() || 0)));
    const pitchRatio = pitchDeg / 65;
    const climbBoost = meta.aerial ? Math.max(-2.5, Math.min(4.5, lastPlaybackGrade * 12)) : 0;
    const offsetY = meta.aerial ? -(16 + pitchRatio * 4 + climbBoost) : 0;
    const shadowScale = meta.aerial ? (0.9 + pitchRatio * 0.14) : (0.86 + pitchRatio * 0.12);
    const shadowOpacity = meta.aerial ? (0.36 - pitchRatio * 0.06) : (0.46 - pitchRatio * 0.06);

    const symKey = `${lat.toFixed(6)}|${lon.toFixed(6)}|${icon}|${align}|${bearingDeg.toFixed(1)}|${tiltDeg.toFixed(1)}|${offsetY.toFixed(1)}`;
    if (!force && symKey === lastAppliedSymbolKey) return;
    lastAppliedSymbolKey = symKey;

    source.setData({
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        properties: {
          icon,
          align,
          bearing: Number(bearingDeg.toFixed(1)),
          tilt: Number(tiltDeg.toFixed(1)),
          offset: [0, Number(offsetY.toFixed(1))],
          shadowScale: Number(shadowScale.toFixed(2)),
          shadowOpacity: Number(shadowOpacity.toFixed(2)),
        },
        geometry: { type: 'Point', coordinates: [lon, lat] },
      }],
    });
  }

  function handlePlaybackCameraRotate() {
    if (isFollowJumping) return;
    syncPlaybackSymbolLayer(false);
  }

  function clearPlaybackPose() {
    lastPlaybackLatLon = null;
    prevPlaybackIconBearing = null;
    lastPlaybackBearingTimeMs = 0;
    smoothedBankDeg = 0;
    smoothedSlopeDeg = 0;
    lastPlaybackGrade = 0;
    lastPlaybackDirection = 1;
    lastPlaybackSpeed = 1;
    playbackAnimPhase = 0;
    playbackFollowActive = false;
    followEnabled = false;
    followEngaging = false;
    followPointerDown = false;
    followUserDragging = false;
    followManualHoldUntilMs = 0;
    followWheelPendingUntilMs = 0;
    followTargetZoom = null;
    followUserZoom = null;
    followLastCamMs = 0;
    followTargetPose = null;
    pendingPlaybackPose = null;
    pendingFollowJustEnabled = false;
    cancelFollowIdleRaf();
    reportFollowHolding(false);
    if (playbackRotateHooked && map) {
      map.off?.('rotate', handlePlaybackCameraRotate);
      map.off?.('pitch', handlePlaybackCameraRotate);
      playbackRotateHooked = false;
    }
    syncPlaybackSymbolLayer(true);
  }

  function setPlaybackPlaying(isPlaying) {
    lastPlaybackPlaying = Boolean(isPlaying);
    if (!lastPlaybackPlaying) playbackFollowActive = false;
  }

  function setPlaybackMarkerStyle(styleId) {
    playbackMarkerStyle = normalizePlaybackMarkerStyle(styleId);
    if (map && !bakedPlaybackStyles.has(playbackMarkerStyle)) {
      const requestedStyle = playbackMarkerStyle;
      const targetMap = map;
      registerPlaybackStyleSprites(
        targetMap,
        requestedStyle,
        bakedPlaybackStyles,
        () => {
          if (map === targetMap && playbackMarkerStyle === requestedStyle && lastPlaybackLatLon) {
            syncPlaybackSymbolLayer(true);
          }
        },
        () => Boolean(map === targetMap && targetMap && !targetMap._removed),
      );
    }
    if (!lastPlaybackLatLon) return;
    syncPlaybackSymbolLayer(true);
  }

  /** @param {{ lat?: number | null, lon?: number | null, camLat?: number | null, camLon?: number | null, bearing?: number, iconBearing?: number, grade?: number | null, speed?: number, direction?: number, totalDistanceMeters?: number, follow?: boolean, isPlaying?: boolean }} [pose] */
  function setPlaybackPose(pose = {}) {
    const {
      lat,
      lon,
      camLat,
      camLon,
      bearing = 0,
      iconBearing = bearing,
      grade = null,
      speed = 1,
      direction = 1,
      totalDistanceMeters = 10000,
      follow = false,
      isPlaying = true,
    } = pose;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      clearPlaybackPose();
      return;
    }
    // Hide the plain static hover dot while the custom 3D playback actor is active
    setHighlightPoint(null, null);
    lastPlaybackLatLon = [lat, lon];
    const nextBearing = Number.isFinite(iconBearing) ? iconBearing : 0;
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    lastPlaybackSpeed = Number.isFinite(speed) && speed > 0 ? speed : 1;
    if (prevPlaybackIconBearing !== null && lastPlaybackBearingTimeMs > 0) {
      const dtSec = Math.max(0.016, Math.min(0.25, (nowMs - lastPlaybackBearingTimeMs) / 1000));
      const deltaDeg = ((((nextBearing - prevPlaybackIconBearing) % 360) + 540) % 360) - 180;
      const degPerSec = deltaDeg / dtSec;
      const targetBank = isPlaying ? Math.max(-14, Math.min(14, degPerSec * 0.22)) : 0;
      const bankAlpha = 1 - Math.exp(-dtSec * 6.5);
      smoothedBankDeg += (targetBank - smoothedBankDeg) * bankAlpha;
      if (isPlaying) {
        const animRate = mapPlaybackAnimSpeed(lastPlaybackSpeed);
        playbackAnimPhase = (playbackAnimPhase + dtSec * animRate * 5.2) % PLAYBACK_SPRITE_FRAME_COUNT;
      }
    } else {
      smoothedBankDeg = 0;
    }
    prevPlaybackIconBearing = nextBearing;
    lastPlaybackBearingTimeMs = nowMs;

    lastPlaybackIconBearing = nextBearing;
    lastPlaybackDirection = direction < 0 ? -1 : 1;
    lastPlaybackGrade = typeof grade === 'number' && Number.isFinite(grade) ? grade * lastPlaybackDirection : 0;
    const targetSlopeDeg = Math.max(-14, Math.min(14, Math.atan(lastPlaybackGrade) * (180 / Math.PI) * 0.65));
    smoothedSlopeDeg += (targetSlopeDeg - smoothedSlopeDeg) * 0.22;
    lastPlaybackPlaying = Boolean(isPlaying);
    const nextFollow = Boolean(follow);
    const followJustEnabled = nextFollow && !followEnabled;
    if (!nextFollow && followEnabled) {
      followEngaging = false;
      followPointerDown = false;
      followUserDragging = false;
      followManualHoldUntilMs = 0;
      followWheelPendingUntilMs = 0;
      followUserZoom = null;
      followTargetZoom = null;
      pendingFollowJustEnabled = false;
      cancelFollowIdleRaf();
      reportFollowHolding(false);
    }
    if (followJustEnabled) {
      pendingFollowJustEnabled = true;
    }
    followEnabled = nextFollow;
    playbackFollowActive = Boolean(nextFollow && isPlaying);
    if (isPlaying) cancelFollowIdleRaf();

    const targetLat = Number.isFinite(camLat) ? camLat : lat;
    const targetLon = Number.isFinite(camLon) ? camLon : lon;
    const readyPayload = {
      nextFollow,
      targetLat,
      targetLon,
      bearing,
      totalDistanceMeters,
      isPlaying,
      nowMs,
    };
    if (!styleReady || !map) {
      pendingPlaybackPose = readyPayload;
      return;
    }
    applyPlaybackPoseReady(readyPayload);
  }

  function applyPlaybackPoseReady({
    nextFollow,
    targetLat,
    targetLon,
    bearing,
    totalDistanceMeters,
    isPlaying,
    nowMs,
  }) {
    if (!map) return;
    if (nextFollow && Number.isFinite(targetLat) && Number.isFinite(targetLon)) {
      if (pendingFollowJustEnabled) {
        pendingFollowJustEnabled = false;
        followUserZoom = null;
        followManualHoldUntilMs = 0;
        followUserDragging = false;
        followPointerDown = false;
        followWheelPendingUntilMs = 0;
        followEngaging = true;
        followLastCamMs = nowMs;
        reportFollowHolding(false);
        const vh = hostContainer?.clientHeight || window.innerHeight || 800;
        const padBottom = getFollowPaddingBottom(nowMs);
        followTargetZoom = computeOptimalFollowZoom({
          totalDistanceMeters,
          lat: targetLat,
          viewportHeightPx: Math.max(240, vh - padBottom),
          baseMaxZoom: currentBaseMaxZoom,
        });
      }
      const curPitch = map.getPitch() || 0;
      const targetPitch = Math.max(52, Math.min(60, curPitch >= 48 && curPitch <= 64 ? curPitch : 56));
      followTargetPose = {
        targetLat,
        targetLon,
        targetBearing: Number.isFinite(bearing) ? bearing : map.getBearing(),
        targetPitch,
      };
      const stillTransitioning = stepFollowCamera(nowMs);
      if (stillTransitioning && !isPlaying) {
        schedulePausedFollowTick();
      }
    }
    if (!playbackRotateHooked) {
      map.on?.('rotate', handlePlaybackCameraRotate);
      map.on?.('pitch', handlePlaybackCameraRotate);
      playbackRotateHooked = true;
    }
    syncPlaybackSymbolLayer(false);
  }

  function setHighlightRange(segments) {
    runWhenReady(() => {
      const source = map?.getSource('tv-range-highlight');
      if (!source || typeof source.setData !== 'function') return;
      const syncDim = (dimmed) => {
        if (map?.getLayer('tv-track-line')) {
          map.setPaintProperty('tv-track-line', 'line-opacity', dimmed ? 0.58 : 0.96);
        }
        if (map?.getLayer('tv-track-casing')) {
          map.setPaintProperty('tv-track-casing', 'line-opacity', dimmed ? 0.54 : 0.9);
        }
      };
      if (!Array.isArray(segments) || segments.length === 0) {
        source.setData(EMPTY_FC);
        syncDim(false);
        return;
      }
      const features = [];
      for (const pts of segments) {
        if (!Array.isArray(pts) || pts.length < 2) continue;
        const coords = [];
        for (const p of pts) {
          if (Number.isFinite(p?.lon) && Number.isFinite(p?.lat)) {
            coords.push([p.lon, p.lat]);
          }
        }
        if (coords.length >= 2) {
          features.push({
            type: 'Feature',
            properties: {},
            geometry: { type: 'LineString', coordinates: coords },
          });
        }
      }
      source.setData(features.length > 0 ? { type: 'FeatureCollection', features } : EMPTY_FC);
      syncDim(features.length > 0);
    });
  }

  function updateBaseLayer(layerSpec) {
    runWhenReady(() => {
      if (!map) return;
      const raster = buildRasterSourcesAndLayers(layerSpec);
      currentBaseMaxZoom = extractBaseMaxZoom(raster.sources);
      for (const id of currentRasterIds) {
        if (map.getLayer(id)) map.removeLayer(id);
        if (map.getSource(id)) map.removeSource(id);
      }
      currentRasterIds = [];

      if (map.getLayer('tv-bg')) {
        map.setPaintProperty('tv-bg', 'background-color', raster.backgroundColor);
      }
      if (map.getLayer('tv-color-relief')) {
        map.setLayoutProperty('tv-color-relief', 'visibility', raster.noMap ? 'visible' : 'none');
      }
      if (map.getLayer('tv-hillshade')) {
        const hillshadePaint = buildHillshadePaint({ noMap: raster.noMap, isSatellite: raster.isSatellite });
        for (const [prop, value] of Object.entries(hillshadePaint)) {
          map.setPaintProperty('tv-hillshade', prop, value);
        }
      }
      try {
        map.setSky?.(buildSkyConfig({
          noMap: raster.noMap,
          isDark: Boolean(layerSpec?.isDark),
          isDarkBasemap: raster.isDarkBasemap,
        }));
      } catch {}

      const beforeId = map.getLayer('tv-color-relief')
        ? 'tv-color-relief'
        : (map.getLayer('tv-hillshade') ? 'tv-hillshade' : undefined);
      for (const [id, sourceDef] of Object.entries(raster.sources)) {
        map.addSource(id, sourceDef);
        currentRasterIds.push(id);
      }
      for (const layerDef of raster.layers) {
        map.addLayer(layerDef, beforeId);
      }
      // Force MapLibre v5 to discard its stale 3D terrain drape FBO when toggling color-relief / basemaps.
      try {
        if (map.getSource('terrain-dem')) {
          map.setTerrain(null);
          map.setTerrain({ source: 'terrain-dem', exaggeration: currentExaggeration });
        }
      } catch {}
      map.triggerRepaint();
      if (baseLayerRaf) cancelAnimationFrame(baseLayerRaf);
      baseLayerRaf = requestAnimationFrame(() => {
        baseLayerRaf = 0;
        if (!map) return;
        const c = map.getCenter();
        map.jumpTo({
          center: [c.lng, c.lat],
          zoom: map.getZoom(),
          pitch: map.getPitch(),
          bearing: map.getBearing(),
        });
        map.triggerRepaint();
      });
    });
  }

  /**
   * @param {any} gpx
   * @param {{ theme?: string, colorMode?: string, trackColorStartIndex?: number, referenceTracks?: any[] }} [opts]
   */
  function updateTracks(gpx, {
    theme = '',
    colorMode = 'single',
    trackColorStartIndex = 0,
    referenceTracks = [],
  } = {}) {
    runWhenReady(() => {
      if (!map) return;
      const geojson = buildTrackGeoJson(gpx, {
        theme, colorMode, trackColorStartIndex, referenceTracks,
      });
      map.getSource('tv-tracks')?.setData?.(geojson.tracks);
      map.getSource('tv-ref-tracks')?.setData?.(geojson.references);
      map.getSource('tv-endpoints')?.setData?.(geojson.endpoints);
      map.getSource('tv-waypoints')?.setData?.(geojson.waypoints);
      if (map.getLayer('tv-track-casing')) {
        map.setLayoutProperty('tv-track-casing', 'visibility', theme === 'classic' ? 'none' : 'visible');
        map.setPaintProperty('tv-track-casing', 'line-color', readCssVar('--track-casing', '#ffffff'));
      }
      if (map.getLayer('tv-range-highlight-casing')) {
        map.setPaintProperty('tv-range-highlight-casing', 'line-color', readCssVar('--snap-casing', '#07141a'));
      }
      if (map.getLayer('tv-range-highlight-line')) {
        map.setPaintProperty('tv-range-highlight-line', 'line-color', readCssVar('--profile-split-edge', '#72e7ff'));
      }
      if (map.getLayer('tv-highlight-circle')) {
        map.setPaintProperty('tv-highlight-circle', 'circle-color', readCssVar('--profile-dot-bg', '#e5243b'));
        map.setPaintProperty('tv-highlight-circle', 'circle-stroke-color', readCssVar('--profile-dot-ring', '#1b1b1b'));
      }
      registerPinIcons(map);
    });
  }

  function setWaypointsVisible(visible) {
    runWhenReady(() => {
      if (!map) return;
      const value = visible ? 'visible' : 'none';
      for (const layerId of ['tv-waypoints-plain', 'tv-waypoints-photo', 'tv-waypoint-selected-reticle']) {
        if (map.getLayer(layerId)) map.setLayoutProperty(layerId, 'visibility', value);
      }
      if (!visible) closePopup();
    });
  }

  function setSelectedWaypointMarker(lat, lon) {
    const source = map?.getSource('tv-waypoint-selected');
    if (!source || typeof source.setData !== 'function') return;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      source.setData(EMPTY_FC);
      return;
    }
    source.setData({
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        properties: {},
        geometry: { type: 'Point', coordinates: [lon, lat] },
      }],
    });
  }

  function closePopup() {
    if (activePopup) {
      try { activePopup.remove(); } catch {}
      activePopup = null;
    }
    setSelectedWaypointMarker(NaN, NaN);
  }

  function showWaypointPopup(lat, lon, contentNode, { focus = true } = {}) {
    if (!map || !maplibreLib || !Number.isFinite(lat) || !Number.isFinite(lon)) return;
    closePopup();
    setSelectedWaypointMarker(lat, lon);
    activePopup = new maplibreLib.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 14,
      maxWidth: 'none',
      className: 'map3d-popup',
    })
      .setLngLat([lon, lat])
      .setDOMContent(contentNode)
      .addTo(map);

    if (focus) {
      map.easeTo({
        center: [lon, lat],
        zoom: Math.max(map.getZoom(), 13),
        pitch: map.getPitch(),
        bearing: map.getBearing(),
        duration: prefersReducedMotion() ? 0 : 420,
      });
    }
  }

  function resize() {
    map?.resize?.();
  }

  function destroy() {
    closePopup();
    if (firstFrameRaf) {
      cancelAnimationFrame(firstFrameRaf);
      firstFrameRaf = 0;
    }
    if (baseLayerRaf) {
      cancelAnimationFrame(baseLayerRaf);
      baseLayerRaf = 0;
    }
    interactionAbort?.abort();
    interactionAbort = null;
    cancelRotateInertiaFn = null;
    isFollowJumping = false;
    if (typeof document !== 'undefined' && document.body) {
      document.body.classList.remove('is-map-dragging');
    }
    refreshScaleFn = null;
    followHoldNotify = null;
    pendingActions = [];
    styleReady = false;
    mounted = false;
    highlightActive = false;
    cachedFollowPadAtMs = 0;
    currentRasterIds = [];
    bakedPlaybackStyles.clear();
    clearPlaybackPose();
    if (map) {
      try { map.remove(); } catch {}
      map = null;
    }
    maplibreLib = null;
    if (hostContainer) {
      hostContainer.textContent = '';
      hostContainer = null;
    }
  }

  return {
    mount,
    isMounted: () => mounted,
    getCamera,
    setExaggeration,
    getExaggeration: () => currentExaggeration,
    resetNorth,
    zoomIn,
    zoomOut,
    fitBounds,
    setHighlightPoint,
    setPlaybackPose,
    setPlaybackPlaying,
    clearPlaybackPose,
    setPlaybackMarkerStyle,
    setHighlightRange,
    updateBaseLayer,
    updateTracks,
    setWaypointsVisible,
    showWaypointPopup,
    closePopup,
    resize,
    refreshScale: () => refreshScaleFn?.(),
    destroy,
  };
}
