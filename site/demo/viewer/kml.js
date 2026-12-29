// Parses KML 2.0-2.3 into the same model the GPX parser produces, so one drawing path covers both files.
// Handles LineString, gx:Track, MultiGeometry, nested Folder/Document, Point and Polygon.
// KML writes coordinates as "lon,lat,alt" - the opposite order of GPX - which is the easiest thing to get wrong here.

import { parseXml } from './gpx.js?v=aa8ce130';
import { t } from './i18n.js?v=aa8ce130';
import { cleanWaypointDescription } from './waypoint-description.js?v=aa8ce130';

/** @typedef {import('./types.js?v=aa8ce130').TrackPoint} TrackPoint */
/** @typedef {import('./types.js?v=aa8ce130').ParsedTrack} ParsedTrack */

export class KmlError extends Error {
  constructor(message) {
    super(message);
    this.name = 'KmlError';
  }
}

const MAX_DESCRIPTION = 200;
const MEDIA_URL_RE = /^https:\/\/[^\s<>"]+$/i;
const MAX_INSIGHT_TEXT = 12000;
// Enough for an album, few enough that a pathological description cannot queue hundreds of requests.
const MAX_IMAGES = 9;
// Two pins closer than this are the same place: several apps write an automatic start/end pin next to the named one.
const PIN_PRECISION = 5;

function children(parent, name) {
  if (!parent) return [];
  return Array.from(parent.children).filter((el) => el.localName === name);
}

function child(parent, name) {
  return children(parent, name)[0] || null;
}

function textOf(el) {
  const text = el?.textContent.trim();
  return text || null;
}

function childText(parent, name) {
  return textOf(child(parent, name));
}

/** Some exporters carry measured totals beside the geometry. TwoBulu uses milliseconds for these values. */
function metricNumber(container, name) {
  if (!container) return undefined;
  for (const data of Array.from(container.getElementsByTagName('Data'))) {
    if (data.getAttribute('name') !== name) continue;
    const value = Number(childText(data, 'value'));
    if (Number.isFinite(value) && value >= 0) return value;
  }
  return undefined;
}

/** TimeUsed and PauseTime are milliseconds; newer network exports also include duration_seconds. */
function metricSeconds(container, name) {
  const value = metricNumber(container, name);
  return value === undefined ? undefined : value / 1000;
}

function isRouteNetwork(segmentCount, durationSeconds, distanceMeters) {
  if (!(segmentCount >= 20)) return false;
  if (!(durationSeconds > 0)) return true;
  return distanceMeters > 0 && durationSeconds / (distanceMeters / 1000) > 24 * 3600;
}

function isLatLon(lat, lon) {
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}

/** <coordinates> holds "lon,lat[,alt]" tuples separated by whitespace. */
/** @returns {TrackPoint[]} */
function parseCoordinates(raw) {
  const points = [];
  for (const tuple of (raw || '').trim().split(/\s+/)) {
    if (!tuple) continue;
    const parts = tuple.split(',');
    const rawLon = parts[0]?.trim() ?? '';
    const rawLat = parts[1]?.trim() ?? '';
    if (rawLon === '' || rawLat === '') continue;
    const lon = Number(rawLon);
    const lat = Number(rawLat);
    if (!isLatLon(lat, lon)) continue;
    const point = { lat, lon };
    const alt = Number(parts[2]);
    if (parts[2] !== undefined && parts[2].trim() !== '' && Number.isFinite(alt)) point.ele = alt;
    points.push(point);
  }
  return points;
}

/** gx:coord holds "lon lat alt", space separated. */
function parseGxCoord(raw, { skipElevation = false } = {}) {
  const parts = (raw || '').trim().split(/\s+/);
  const rawLon = parts[0]?.trim() ?? '';
  const rawLat = parts[1]?.trim() ?? '';
  if (rawLon === '' || rawLat === '') return null;
  const lon = Number(rawLon);
  const lat = Number(rawLat);
  if (!isLatLon(lat, lon)) return null;
  const point = { lat, lon };
  const alt = Number(parts[2]);
  if (!skipElevation && parts[2] !== undefined && parts[2].trim() !== '' && Number.isFinite(alt))
    point.ele = alt;
  return point;
}

function readExtendedTime(placemark) {
  const extended = child(placemark, 'ExtendedData');
  if (!extended) return undefined;
  for (const data of children(extended, 'Data')) {
    const key = (data.getAttribute('name') || '').toLowerCase();
    if (key !== 'time' && key !== 'timestamp') continue;
    const raw = childText(data, 'value');
    if (!raw) continue;
    if (/^\d+(?:\.\d+)?$/.test(raw)) {
      const num = Number(raw);
      if (num >= 1e11 && num <= 8.64e15) {
        const time = new Date(num);
        if (!Number.isNaN(time.getTime())) return time;
      } else if (num >= 1e8 && num < 1e11) {
        const time = new Date(num * 1000);
        if (!Number.isNaN(time.getTime())) return time;
      }
      continue;
    }
    const parsed = Date.parse(raw);
    if (!Number.isNaN(parsed)) return new Date(parsed);
  }
  return undefined;
}

function readTime(placemark) {
  const stamp = child(placemark, 'TimeStamp');
  const when = stamp && childText(stamp, 'when');
  if (when) {
    const time = Date.parse(when);
    if (!Number.isNaN(time)) return new Date(time);
  }
  const span = child(placemark, 'TimeSpan');
  const begin = span && childText(span, 'begin');
  if (begin) {
    const time = Date.parse(begin);
    if (!Number.isNaN(time)) return new Date(time);
  }
  return readExtendedTime(placemark);
}

/**
 * A description may carry HTML with photos. The text is flattened to plain text and the photo links are
 * kept apart, so the viewer can show them as images instead of guessing at markup.
 */
function readDescription(placemark) {
  const raw = childText(placemark, 'description');
  const extraImages = readExtendedMediaLinks(placemark);
  if (!raw) {
    return {
      text: undefined,
      insightText: undefined,
      images: [...new Set(extraImages)].slice(0, MAX_IMAGES),
      time: undefined,
    };
  }
  const pointNode = child(placemark, 'Point');
  const pointCoordText = pointNode ? childText(pointNode, 'coordinates') : null;
  const firstLon = pointCoordText ? Number(pointCoordText.trim().split(/[\s,]+/)[0]) : Number.NaN;
  const lon = Number.isFinite(firstLon) && Math.abs(firstLon) <= 180 ? firstLon : null;
  const { text: cleaned, time } = cleanWaypointDescription(raw, { html: true, lon });
  // A description that is nothing but attachment URLs (2bulu exports, or a GPX re-saved as KML) is not a
  // remark: treat the URLs as waypoint photos so they open directly in the photo card and viewer.
  const urlParts = cleaned ? cleaned.split(/\s+/).filter(Boolean) : [];
  const urlOnly = urlParts.length > 0 && urlParts.every((part) => MEDIA_URL_RE.test(part));
  const plain = urlOnly ? undefined : cleaned;
  const insightText = plain
    ? (plain.length > MAX_INSIGHT_TEXT ? `${plain.slice(0, MAX_INSIGHT_TEXT - 1)}…` : plain)
    : undefined;
  const images = [...new Set([...readImages(raw), ...(urlOnly ? urlParts : []), ...extraImages])].slice(0, MAX_IMAGES);
  return {
    text: plain ? (plain.length > MAX_DESCRIPTION ? `${plain.slice(0, MAX_DESCRIPTION - 1)}…` : plain) : undefined,
    insightText,
    images,
    time,
  };
}

/** Attachment links the viewer itself writes as <ExtendedData><Data name="mediaLink">. */
function readExtendedMediaLinks(placemark) {
  const links = [];
  const extended = child(placemark, 'ExtendedData');
  if (!extended) return links;
  for (const data of children(extended, 'Data')) {
    if ((data.getAttribute('name') || '') !== 'mediaLink') continue;
    const value = (childText(data, 'value') || '').trim();
    if (MEDIA_URL_RE.test(value)) links.push(value);
  }
  return links;
}

/**
 * Photo links in document order. Absolute URLs, data URIs and paths relative to the document are kept;
 * any other scheme is dropped, so a description can never smuggle a javascript: or file: URL into the page.
 */
function readImages(raw) {
  const seen = new Set();
  const images = [];
  for (const match of raw.matchAll(/<img\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi)) {
    const url = match[1].trim().replace(/&amp;/g, '&');
    if (url === '' || seen.has(url)) continue;
    // Align with index.html CSP (img-src 'self' data: blob: https:): allow HTTPS, raster data URIs,
    // and local relative paths; reject plain HTTP, SVG data URIs, and protocol-relative URLs.
    if (!/^(?:https:\/\/|data:image\/(?:png|jpe?g|gif|webp|bmp|avif);|\/(?!\/)|[^:/?#]+(?:[/?#]|$))/i.test(url)) continue;
    seen.add(url);
    images.push(url);
    if (images.length === MAX_IMAGES) break;
  }
  return images;
}

/** Reads per-point heart rate samples from gx:SimpleArrayData inside a gx:Track. */
function readTrackHeartRates(track) {
  const extended = child(track, 'ExtendedData');
  if (!extended) return [];
  for (const node of Array.from(extended.getElementsByTagName('*'))) {
    if (node.localName !== 'SimpleArrayData') continue;
    const name = (node.getAttribute('name') || '').trim().toLowerCase();
    if (name !== 'heartrate' && name !== 'heart_rate' && name !== 'hr') continue;
    return children(node, 'value').map((el) => {
      const raw = el.textContent.trim();
      if (!raw) return null;
      const value = Number(raw);
      return Number.isFinite(value) && value > 0 && value < 255 ? value : null;
    });
  }
  return [];
}

/** A gx:Track keeps its times and its coordinates in two parallel lists that are matched by index. */
function readTrack(track, { skipTime = false, skipElevation = false } = {}) {
  const times = skipTime ? [] : children(track, 'when').map((when) => Date.parse(when.textContent.trim()));
  const heartRates = readTrackHeartRates(track);
  const coords = [];
  // Keep the time index tied to the original coordinate without carrying stale timestamps across empty <when/> slots.
  children(track, 'coord').forEach((coord, i) => {
    const point = parseGxCoord(coord.textContent, { skipElevation });
    if (!point) return;
    if (Number.isFinite(times[i])) point.time = new Date(times[i]);
    if (heartRates[i] != null) point.heartRate = heartRates[i];
    coords.push(point);
  });
  return coords;
}

/** First ring is the outline, the rest are holes; Leaflet draws a list of rings exactly that way. */
function readPolygon(polygon) {
  const rings = [];
  for (const boundary of ['outerBoundaryIs', 'innerBoundaryIs']) {
    for (const container of children(polygon, boundary)) {
      const ring = child(container, 'LinearRing');
      const points = ring ? parseCoordinates(childText(ring, 'coordinates') || '') : [];
      if (points.length > 2) rings.push(points);
    }
  }
  return rings;
}

function addWaypoint(waypoints, seen, point) {
  const key = `${point.lat.toFixed(PIN_PRECISION)},${point.lon.toFixed(PIN_PRECISION)}`;
  const existing = seen.get(key);
  if (!existing) {
    seen.set(key, point);
    waypoints.push(point);
    return;
  }
  // Same spot, two pins: keep the one that actually says something. Photos beat a bare name.
  const weight = (p) => (p.images && p.images.length > 0 ? 2 : 0) + (p.description ? 1 : 0);
  if (weight(point) > weight(existing)) {
    waypoints[waypoints.indexOf(existing)] = point;
    seen.set(key, point);
  }
}

function readPlacemark(placemark, out, styles, { skipTime = false, skipElevation = false } = {}) {
  const name = childText(placemark, 'name');
  const { text: description, insightText, images, time: descriptionTime } = readDescription(placemark);
  const time = skipTime ? undefined : (readTime(placemark) || descriptionTime);
  const styleUrl = childText(placemark, 'styleUrl');
  const inlineStyle = child(placemark, 'Style');
  const inlineIcon = inlineStyle && child(child(inlineStyle, 'IconStyle') || inlineStyle, 'Icon');
  const inlineHref = inlineIcon && child(inlineIcon, 'href');
  const icon = textOf(inlineHref)
    || styles.get((styleUrl || '').replace(/^#/, ''))
    || styleUrl
    || readDocumentData(placemark, ['icon']);

  const collect = (node) => {
    for (const geometry of node.children) {
      switch (geometry.localName) {
        case 'LineString': {
          const points = parseCoordinates(childText(geometry, 'coordinates') || '');
          if (points.length > 0) out.segments.push(points);
          break;
        }
        case 'Track': {
          const points = readTrack(geometry, { skipTime, skipElevation });
          if (points.length > 0) out.segments.push(points);
          break;
        }
        case 'MultiGeometry':
        case 'MultiTrack':
          collect(geometry);
          break;
        case 'Polygon': {
          const rings = readPolygon(geometry);
          if (rings.length > 0) out.areas.push({ name, rings });
          break;
        }
        case 'LinearRing': {
          const points = parseCoordinates(childText(geometry, 'coordinates') || '');
          if (points.length > 2) out.areas.push({ name, rings: [points] });
          break;
        }
        case 'Point': {
          const point = parseCoordinates(childText(geometry, 'coordinates') || '')[0];
          if (point) {
            out.points.push({
              ...point,
              name: name || undefined,
              time,
              description,
              insightText,
              images,
              icon: icon || undefined,
            });
          }
          break;
        }
        default:
          break;
      }
    }
  };

  collect(placemark);
}

function readDocumentData(container, names) {
  if (!container) return null;
  const extended = child(container, 'ExtendedData');
  if (!extended) return null;
  const lowered = new Set(names.map((n) => n.toLowerCase()));
  for (const data of children(extended, 'Data')) {
    const key = (data.getAttribute('name') || '').toLowerCase();
    if (!lowered.has(key)) continue;
    const val = childText(data, 'value');
    if (val) return val;
  }
  return null;
}

function cleanDocumentDescription(raw) {
  if (!raw) return null;
  const text = String(raw)
    .replace(/\r\n?/g, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text || null;
}

/** Parses an already parsed KML document. Throws KmlError with a readable message. */
/** @returns {ParsedTrack} */
export function parseKmlDocument(doc) {
  const root = doc?.documentElement;
  if (!root || root.localName !== 'kml') throw new KmlError(t('error.notKml'));
  const documentNode = child(root, 'Document');
  const documentName = documentNode ? childText(documentNode, 'name') : null;
  const rawDocDesc = documentNode ? childText(documentNode, 'description') : null;
  const documentDescription = cleanDocumentDescription(rawDocDesc);
  const extended = documentNode || root;
  const activityType = readDocumentData(extended, ['activityType', 'activity_type', 'sport', 'type']);
  const segmentCount = metricNumber(extended, 'segment_count');
  const durationSeconds = metricNumber(extended, 'duration_seconds');
  const namedDistance = metricNumber(extended, 'distance_meters');
  const network = isRouteNetwork(segmentCount, durationSeconds, namedDistance);

  const tracks = [];
  const areas = [];
  const waypoints = [];
  const seen = new Map();
  const styles = new Map();
  for (const style of Array.from(doc.getElementsByTagName('*'))) {
    if (style.localName !== 'Style' || !style.id) continue;
    const iconStyle = child(style, 'IconStyle');
    const icon = (iconStyle && child(iconStyle, 'Icon')) || child(style, 'Icon');
    const href = icon && child(icon, 'href');
    if (href) styles.set(style.id, textOf(href));
  }

  const visit = (node, folderPath = '') => {
    for (const element of node.children) {
      if (element.localName === 'Placemark') {
        /** @type {{ segments: any[], areas: any[], points: any[] }} */
        const found = { segments: [], areas: [], points: [] };
        readPlacemark(element, found, styles, { skipTime: network, skipElevation: network });
        if (found.segments.length > 0) {
          const track = { name: childText(element, 'name'), segments: found.segments };
          if (folderPath) track.folder = folderPath;
          tracks.push(track);
        }
        areas.push(...found.areas);
        for (const point of found.points) {
          if (folderPath) point.folder = folderPath;
          addWaypoint(waypoints, seen, point);
        }
      } else if (element.localName === 'Folder') {
        const name = childText(element, 'name');
        const nextFolder = name ? (folderPath ? `${folderPath}/${name}` : name) : folderPath;
        visit(element, nextFolder);
      } else if (element.localName === 'Document' || element.localName === 'kml') {
        visit(element, folderPath);
      }
    }
  };
  visit(root);

  return {
    version: '2.2',
    // Same rule as the GPX parser: the document's own name, else the name of its only track.
    name: documentName
      || (tracks.length === 1 && areas.length === 0 ? tracks[0].name : null)
      || null,
    description: documentDescription,
    activityType,
    tracks,
    routes: [],
    waypoints,
    areas,
    network,
    timeUsedSeconds: metricSeconds(extended, 'TimeUsed'),
    pauseSeconds: metricSeconds(extended, 'PauseTime'),
  };
}

/** Parses KML text; the XML itself is parsed by gpx.js so both formats report errors the same way. */
export function parseKml(text) {
  return parseKmlDocument(parseXml(text));
}
