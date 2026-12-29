import { t } from './i18n.js?v=aa8ce130';
import { isValidHeartRate } from './track-analysis.js?v=aa8ce130';

export class GeoJsonError extends Error {
  constructor(message) {
    super(message);
    this.name = 'GeoJsonError';
  }
}

export function isGeoJsonText(text) {
  if (typeof text !== 'string') return false;
  const trimmed = text.replace(/^\uFEFF/, '').trimStart();
  return trimmed.startsWith('{');
}

function parseDate(value) {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

function parseFiniteCoord(value) {
  if (value === null || value === undefined || typeof value === 'boolean') return NaN;
  if (typeof value === 'string' && value.trim() === '') return NaN;
  return Number(value);
}

function parseCoord(coord, extra = {}) {
  if (!Array.isArray(coord) || coord.length < 2) return null;
  const lon = parseFiniteCoord(coord[0]);
  const lat = parseFiniteCoord(coord[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return null;
  }
  const rawEle = coord.length >= 3 && coord[2] !== null && coord[2] !== undefined
    ? parseFiniteCoord(coord[2])
    : (extra.ele !== null && extra.ele !== undefined ? parseFiniteCoord(extra.ele) : NaN);
  const ele = Number.isFinite(rawEle) ? rawEle : undefined;
  const time = extra.time ? parseDate(extra.time) : null;
  /** @type {import('./types.js?v=aa8ce130').TrackPoint} */
  const pt = { lat, lon };
  if (time !== null) pt.time = time;
  if (ele !== undefined) pt.ele = ele;
  if (extra.heartRate !== undefined && extra.heartRate !== null) {
    const hr = Number(extra.heartRate);
    if (isValidHeartRate(hr)) pt.heartRate = Math.round(hr);
  }
  return pt;
}

function readSeriesAt(series, index) {
  return Array.isArray(series) && index < series.length ? series[index] : null;
}

function parseLineCoords(coords, timesSeries, hrSeries) {
  const seg = [];
  if (!Array.isArray(coords)) return seg;
  for (let i = 0; i < coords.length; i++) {
    const pt = parseCoord(coords[i], {
      time: readSeriesAt(timesSeries, i),
      heartRate: readSeriesAt(hrSeries, i),
    });
    if (pt) seg.push(pt);
  }
  return seg;
}

function collectGeometry(geometry, props, out) {
  if (!geometry || typeof geometry !== 'object') return;
  const name = props?.name || props?.title || null;
  const description = props?.description || props?.desc || null;
  const icon = props?.icon || null;
  const timeSeries = props?.times || props?.coordTimes || null;
  const hrSeries = props?.heartRates || null;

  switch (geometry.type) {
    case 'LineString': {
      const seg = parseLineCoords(geometry.coordinates, timeSeries, hrSeries);
      if (seg.length > 0) {
        out.tracks.push({ name: name ? String(name) : null, segments: [seg] });
      }
      break;
    }
    case 'MultiLineString': {
      const segments = [];
      const lines = Array.isArray(geometry.coordinates) ? geometry.coordinates : [];
      for (let i = 0; i < lines.length; i++) {
        const lineTimes = Array.isArray(timeSeries?.[i]) ? timeSeries[i] : null;
        const lineHrs = Array.isArray(hrSeries?.[i]) ? hrSeries[i] : null;
        const seg = parseLineCoords(lines[i], lineTimes, lineHrs);
        if (seg.length > 0) segments.push(seg);
      }
      if (segments.length > 0) {
        out.tracks.push({ name: name ? String(name) : null, segments });
      }
      break;
    }
    case 'Point': {
      const pt = parseCoord(geometry.coordinates, {
        ele: props?.ele,
        time: props?.time,
      });
      if (pt) {
        out.waypoints.push({
          ...pt,
          ...(name ? { name: String(name) } : {}),
          ...(description ? { description: String(description) } : {}),
          ...(icon ? { icon: String(icon) } : {}),
        });
      }
      break;
    }
    case 'MultiPoint': {
      const pts = Array.isArray(geometry.coordinates) ? geometry.coordinates : [];
      for (const coord of pts) {
        const pt = parseCoord(coord, { ele: props?.ele, time: props?.time });
        if (pt) {
          out.waypoints.push({
            ...pt,
            ...(name ? { name: String(name) } : {}),
            ...(description ? { description: String(description) } : {}),
            ...(icon ? { icon: String(icon) } : {}),
          });
        }
      }
      break;
    }
    case 'Polygon': {
      const rings = (Array.isArray(geometry.coordinates) ? geometry.coordinates : [])
        .map((ring) => (Array.isArray(ring) ? ring.map((c) => parseCoord(c)).filter(Boolean) : []))
        .filter((ring) => ring.length >= 3);
      if (rings.length > 0) {
        out.areas.push({ name: name ? String(name) : null, rings });
      }
      break;
    }
    case 'MultiPolygon': {
      for (const poly of Array.isArray(geometry.coordinates) ? geometry.coordinates : []) {
        const rings = (Array.isArray(poly) ? poly : [])
          .map((ring) => (Array.isArray(ring) ? ring.map((c) => parseCoord(c)).filter(Boolean) : []))
          .filter((ring) => ring.length >= 3);
        if (rings.length > 0) {
          out.areas.push({ name: name ? String(name) : null, rings });
        }
      }
      break;
    }
    case 'GeometryCollection': {
      for (const child of Array.isArray(geometry.geometries) ? geometry.geometries : []) {
        collectGeometry(child, props, out);
      }
      break;
    }
    default:
      break;
  }
}

/**
 * Parses an RFC 7946 GeoJSON string (FeatureCollection, Feature, or raw Geometry)
 * into a standard ParsedTrack.
 * @returns {import('./types.js?v=aa8ce130').ParsedTrack}
 */
export function parseGeoJson(rawText) {
  let root;
  try {
    root = JSON.parse(String(rawText || '').replace(/^\uFEFF/, ''));
  } catch (err) {
    throw new GeoJsonError(t('error.invalidGeoJson', { detail: err.message }));
  }
  if (!root || typeof root !== 'object' || typeof root.type !== 'string') {
    throw new GeoJsonError(t('error.notGeoJson'));
  }

  const out = {
    format: 'geojson',
    name: root.name ? String(root.name) : null,
    description: root.description ? String(root.description) : null,
    activityType: root.activityType ? String(root.activityType) : null,
    network: false,
    /** @type {import('./types.js?v=aa8ce130').Track[]} */
    tracks: [],
    /** @type {import('./types.js?v=aa8ce130').Route[]} */
    routes: [],
    /** @type {import('./types.js?v=aa8ce130').TrackPoint[]} */
    waypoints: [],
    /** @type {import('./types.js?v=aa8ce130').Area[]} */
    areas: [],
  };

  if (root.type === 'FeatureCollection') {
    for (const feature of Array.isArray(root.features) ? root.features : []) {
      if (feature && feature.type === 'Feature') {
        collectGeometry(feature.geometry, feature.properties || {}, out);
      }
    }
  } else if (root.type === 'Feature') {
    if (!out.name && root.properties?.name) out.name = String(root.properties.name);
    collectGeometry(root.geometry, root.properties || {}, out);
  } else {
    collectGeometry(root, {}, out);
  }

  if (out.tracks.length === 0 && out.waypoints.length === 0 && out.areas.length === 0) {
    throw new GeoJsonError(t('error.geoJsonEmpty'));
  }

  if (!out.name) {
    out.name = out.tracks[0]?.name || out.waypoints[0]?.name || out.areas[0]?.name || null;
  }

  return out;
}
