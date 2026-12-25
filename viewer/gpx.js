// Parses GPX 1.0 and 1.1 with DOMParser and computes the summary shown in the info box.
// Elements are matched by local name, so files with or without the GPX namespace both work.

import { t } from './i18n.js';
import { cleanWaypointDescription } from './waypoint-description.js';
export { summarize } from './track-summary.js';

/** @typedef {import('./types.js').TrackPoint} TrackPoint */
/** @typedef {import('./types.js').ParsedTrack} ParsedTrack */
/** @typedef {import('./types.js').TrackSummary} TrackSummary */

export class GpxError extends Error {
  constructor(message) {
    super(message);
    this.name = 'GpxError';
  }
}

/** An absolute HTTPS URL with no whitespace -- safe to load as a remote photo or hand to the browser. */
const MEDIA_URL_RE = /^https:\/\/[^\s<>"]+$/i;
const IMAGE_EXT_RE = /\.(?:jpe?g|png|gif|webp|avif|bmp|heic|heif)$/i;
const IMAGE_LINK_TEXT_RE = /^(?:media|photo|image|img|picture)$/i;
const MAX_IMAGES = 9;

function isImageLinkElement(linkEl, href) {
  if (!MEDIA_URL_RE.test(href)) return false;
  const linkType = childText(linkEl, 'type');
  if (linkType && /^image\//i.test(linkType)) return true;
  const linkText = childText(linkEl, 'text');
  if (linkText && IMAGE_LINK_TEXT_RE.test(linkText)) return true;
  const pathPart = href.split(/[?#]/)[0];
  return IMAGE_EXT_RE.test(pathPart);
}

function children(parent, name) {
  if (!parent) return [];
  return Array.from(parent.children).filter((el) => el.localName === name);
}

function childText(parent, name) {
  const el = children(parent, name)[0];
  const text = el?.textContent.trim();
  return text || null;
}

function extensionHeartRate(extensions) {
  for (const extension of extensions) {
    for (const node of extension.getElementsByTagName('*')) {
      const name = node.localName.toLowerCase();
      if (name !== 'hr' && name !== 'heartrate' && name !== 'heartratebpm') continue;
      const raw = name === 'heartratebpm'
        ? Array.from(node.children).find((el) => el.localName.toLowerCase() === 'value')?.textContent.trim() || null
        : node.textContent.trim();
      const value = Number(raw);
      if (Number.isFinite(value) && value > 0 && value < 255) return value;
    }
  }
  return null;
}

function parseStrictNumber(raw) {
  if (raw === null || raw === undefined) return NaN;
  const trimmed = String(raw).trim();
  return trimmed === '' ? NaN : Number(trimmed);
}

/** @returns {TrackPoint | null} */
function readPoint(el) {
  const lat = parseStrictNumber(el.getAttribute('lat'));
  const lon = parseStrictNumber(el.getAttribute('lon'));
  if (!Number.isFinite(lat) || !Number.isFinite(lon)
      || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return null;
  }
  const point = { lat, lon };
  const direct = new Map();
  const extensions = [];
  const imageLinks = [];
  for (const child of el.children) {
    if (child.localName === 'extensions') extensions.push(child);
    if (child.localName === 'link') {
      const href = (child.getAttribute('href') || '').trim();
      if (isImageLinkElement(child, href)) imageLinks.push(href);
    }
    if (!direct.has(child.localName)) direct.set(child.localName, child.textContent.trim());
  }
  const text = (name) => direct.get(name) || null;
  // Some exporters (2bulu) put the photo URL into <desc> as its only content. That is not a remark:
  // lift it into point.images so the waypoint behaves like any other photo waypoint.
  const urlOnly = (value) => {
    if (value === null) return null;
    const parts = value.split(/\s+/).filter(Boolean);
    return parts.length > 0 && parts.every((part) => MEDIA_URL_RE.test(part)) ? parts : null;
  };
  let rawDescValue = text('desc');
  let rawCmtValue = text('cmt');
  const descUrls = urlOnly(rawDescValue);
  if (descUrls) { imageLinks.push(...descUrls); rawDescValue = null; }
  const cmtUrls = urlOnly(rawCmtValue);
  if (cmtUrls) { imageLinks.push(...cmtUrls); rawCmtValue = null; }
  if (imageLinks.length > 0) point.images = [...new Set(imageLinks)].slice(0, MAX_IMAGES);
  const ele = text('ele');
  if (ele !== null && Number.isFinite(Number(ele))) point.ele = Number(ele);
  const time = text('time');
  if (time !== null && !Number.isNaN(Date.parse(time))) point.time = new Date(time);
  const name = text('name');
  if (name !== null) point.name = name;
  const rawDesc = rawDescValue;
  const rawCmt = rawCmtValue;
  if (rawDesc !== null || rawCmt !== null) {
    const cleanedDesc = rawDesc !== null ? cleanWaypointDescription(rawDesc, { html: false, lon: point.lon }) : null;
    const cleanedCmt = !cleanedDesc?.text && rawCmt !== null && rawCmt !== rawDesc
      ? cleanWaypointDescription(rawCmt, { html: false, lon: point.lon })
      : null;
    const description = cleanedDesc?.text || cleanedCmt?.text || null;
    if (description !== null) {
      point.description = description;
      point.insightText = description;
    }
    const fallbackTime = cleanedDesc?.time || cleanedCmt?.time;
    if (!point.time && fallbackTime) point.time = fallbackTime;
  }
  const symbol = text('sym');
  if (symbol !== null) point.icon = symbol;
  const heartRate = extensionHeartRate(extensions);
  if (heartRate !== null) point.heartRate = heartRate;
  return point;
}

/**
 * @param {Element} parent
 * @param {string} name
 * @returns {TrackPoint[]}
 */
function readPoints(parent, name) {
  /** @type {TrackPoint[]} */
  const points = [];
  for (const el of children(parent, name)) {
    const pt = readPoint(el);
    if (pt) points.push(pt);
  }
  return points;
}

export { distanceMeters } from './geo.js';

/** Parses XML text once, for either format. Throws GpxError when the text is not well-formed XML. */
export function parseXml(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const error = doc.getElementsByTagName('parsererror')[0];
  if (error) {
    // Chromium puts the parser message in a <div> inside <parsererror>.
    const detail = (error.querySelector('div')?.textContent || error.textContent || '').trim().split('\n')[0];
    throw new GpxError(t('error.notXml', { detail }));
  }
  return doc;
}

const FAST_GPX_MIN_BYTES = 180_000;
const TRK_RE = /<((?:[\w.-]+:)?trk)\b([^>]*)>([\s\S]*?)<\/\1>/g;
const TRKSEG_RE = /<(?:[\w.-]+:)?trkseg\b[^>]*?(?<!\/)>([\s\S]*?)<\/(?:[\w.-]+:)?trkseg>/g;
const TRKPT_RE = /<(?:[\w.-]+:)?trkpt\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[\w.-]+:)?trkpt>)/g;
const LAT_ATTR_RE = /(?:^|\s)lat\s*=\s*(?:"([^"]+)"|'([^']+)')/;
const LON_ATTR_RE = /(?:^|\s)lon\s*=\s*(?:"([^"]+)"|'([^']+)')/;
const ELE_TAG_RE = /<(?:[\w.-]+:)?ele\b[^>]*>([^<]+)<\/(?:[\w.-]+:)?ele>/;
const TIME_TAG_RE = /<(?:[\w.-]+:)?time\b[^>]*>([^<]+)<\/(?:[\w.-]+:)?time>/;
const EXTENSIONS_TAG_RE = /<(?:[\w.-]+:)?extensions\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?extensions>/i;
const EXTENSIONS_STRIP_RE = /<(?:[\w.-]+:)?extensions\b[^>]*>[\s\S]*?<\/(?:[\w.-]+:)?extensions>/gi;
const BARE_AMP_RE = /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);)/i;
const OPEN_TRKPT_COUNT_RE = /<(?:[\w.-]+:)?trkpt\b/g;
const HR_TAG_RE = /<(?:[\w.-]+:)?(?:hr|heartrate)\b[^>]*>([^<]+)<\/(?:[\w.-]+:)?(?:hr|heartrate)>/i;
const COMPLEX_TRKPT_RE = /<(?:[\w.-]+:)?(?:link|desc|cmt|name|sym|heartratebpm)\b/i;

/**
 * Fast hybrid GPX parser for large tracks (>= 180 KB).
 * Parses <trkpt> elements inside <trkseg> without constructing hundreds of thousands of XML DOM nodes,
 * while delegating the tiny document skeleton (metadata, waypoints, routes, track headers) to DOMParser.
 * Returns null to fall back cleanly to full DOMParser on comments, CDATA, truncated XML, or complex <trkpt>.
 *
 * @param {string} text
 * @returns {ParsedTrack | null}
 */
export function tryFastParseGpx(text) {
  if (typeof text !== 'string' || text.length < FAST_GPX_MIN_BYTES) return null;
  const head = text.slice(0, 2048);
  if (!/<(?:[\w.-]+:)?gpx\b/i.test(head)) return null;
  if (!/<\/(?:[\w.-]+:)?gpx>\s*$/i.test(text.slice(-512))) return null;
  if (text.includes('<!--') || text.includes('<![CDATA[')) return null;

  /** @type {TrackPoint[][]} */
  const fastSegments = [];
  let aborted = false;

  const skeleton = text.replace(TRK_RE, (trkFull, trkTag, trkAttrs, trkInner) => {
    if (aborted) return trkFull;
    const replacedInner = trkInner.replace(TRKSEG_RE, (fullMatch, inner) => {
      if (aborted) return fullMatch;
      if (COMPLEX_TRKPT_RE.test(inner) || BARE_AMP_RE.test(inner)) {
        aborted = true;
        return fullMatch;
      }
      /** @type {TrackPoint[]} */
      const pts = [];
      let matchedTrkptCount = 0;
      TRKPT_RE.lastIndex = 0;
      let m;
      while ((m = TRKPT_RE.exec(inner)) !== null) {
        matchedTrkptCount += 1;
        const attrs = m[1];
        const body = m[2] || '';
        const latM = LAT_ATTR_RE.exec(attrs);
        const lonM = LON_ATTR_RE.exec(attrs);
        if (!latM || !lonM) continue;
        const lat = parseStrictNumber(latM[1] ?? latM[2]);
        const lon = parseStrictNumber(lonM[1] ?? lonM[2]);
        if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
        /** @type {TrackPoint} */
        const pt = { lat, lon };
        if (body.length > 0) {
          let directBody = body;
          if (body.includes('extensions')) {
            const extM = EXTENSIONS_TAG_RE.exec(body);
            if (extM) {
              const hrM = HR_TAG_RE.exec(extM[1]);
              if (hrM) {
                const hr = Number(hrM[1]);
                if (Number.isFinite(hr) && hr > 0 && hr < 255) pt.heartRate = hr;
              }
            }
            directBody = body.replace(EXTENSIONS_STRIP_RE, '');
          }
          const eleM = ELE_TAG_RE.exec(directBody);
          if (eleM) {
            const ele = parseStrictNumber(eleM[1]);
            if (Number.isFinite(ele)) pt.ele = ele;
          }
          const timeM = TIME_TAG_RE.exec(directBody);
          if (timeM) {
            const ms = Date.parse(timeM[1].trim());
            if (!Number.isNaN(ms)) pt.time = new Date(ms);
          }
        }
        pts.push(pt);
      }
      const openMatches = inner.match(OPEN_TRKPT_COUNT_RE);
      if ((openMatches ? openMatches.length : 0) !== matchedTrkptCount) {
        aborted = true;
        return fullMatch;
      }
      const idx = fastSegments.length;
      fastSegments.push(pts);
      return `<trkseg data-fast-seg="${idx}"/>`;
    });
    return `<${trkTag}${trkAttrs}>${replacedInner}</${trkTag}>`;
  });

  if (aborted || fastSegments.length === 0) return null;

  try {
    const doc = parseXml(skeleton);
    return parseGpxDocument(doc, fastSegments);
  } catch {
    return null;
  }
}

/** Parses GPX text. Throws GpxError with a readable message when the file cannot be shown. */
export function parseGpx(text) {
  const fast = tryFastParseGpx(text);
  if (fast) return fast;
  return parseGpxDocument(parseXml(text));
}

/** Parses an already parsed GPX document. */
/** @param {Document} doc @param {TrackPoint[][] | null} [fastSegments] @returns {ParsedTrack} */
export function parseGpxDocument(doc, fastSegments = null) {
  const root = doc?.documentElement;
  if (!root || root.localName !== 'gpx') throw new GpxError(t('error.notGpx'));

  const metadata = children(root, 'metadata')[0];
  const tracks = children(root, 'trk').map((trk) => ({
    name: childText(trk, 'name'),
    description: childText(trk, 'desc'),
    type: childText(trk, 'type'),
    segments: children(trk, 'trkseg').map((seg) => {
      if (fastSegments) {
        const fastAttr = seg.getAttribute('data-fast-seg');
        if (fastAttr !== null) {
          const idx = Number(fastAttr);
          if (Number.isInteger(idx) && fastSegments[idx]) return fastSegments[idx];
        }
      }
      return readPoints(seg, 'trkpt');
    }).filter((pts) => pts.length > 0),
  }));
  const routes = children(root, 'rte')
    .map((rte) => ({
      name: childText(rte, 'name'),
      description: childText(rte, 'desc'),
      type: childText(rte, 'type'),
      points: readPoints(rte, 'rtept'),
    }))
    .filter((rte) => rte.points.length > 0);
  const waypoints = readPoints(root, 'wpt');

  const description = (metadata && childText(metadata, 'desc'))
    || childText(root, 'desc')
    || (tracks.length === 1 && routes.length === 0 ? tracks[0].description : null)
    || (routes.length === 1 && tracks.length === 0 ? routes[0].description : null)
    || null;
  const activityType = tracks.find((trk) => trk.type)?.type
    || routes.find((rte) => rte.type)?.type
    || null;

  return {
    version: root.getAttribute('version'),
    // The file's own name, else the name of its only track or route; several tracks show the file name.
    name: (metadata && childText(metadata, 'name')) || childText(root, 'name')
      || (tracks.length === 1 && routes.length === 0 ? tracks[0].name : null)
      || (routes.length === 1 && tracks.length === 0 ? routes[0].name : null),
    description,
    activityType,
    tracks: tracks.map(({ name, segments }) => ({ name, segments })),
    routes: routes.map(({ name, points }) => ({ name, points })),
    waypoints,
  };
}
