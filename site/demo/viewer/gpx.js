// Parses GPX 1.0 and 1.1 with DOMParser and computes the summary shown in the info box.
// Elements are matched by local name, so files with or without the GPX namespace both work.

import { t } from './i18n.js?v=aa8ce130';
import { cleanWaypointDescription } from './waypoint-description.js?v=aa8ce130';
export { summarize } from './track-summary.js?v=aa8ce130';

/** @typedef {import('./types.js?v=aa8ce130').TrackPoint} TrackPoint */
/** @typedef {import('./types.js?v=aa8ce130').ParsedTrack} ParsedTrack */
/** @typedef {import('./types.js?v=aa8ce130').TrackSummary} TrackSummary */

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
  if (typeof raw === 'string') {
    const len = raw.length;
    if (len === 0) return NaN;
    const first = raw.charCodeAt(0);
    const last = raw.charCodeAt(len - 1);
    if (first > 32 && first < 127 && last > 32 && last < 127) return Number(raw);
    const trimmed = raw.trim();
    return trimmed === '' ? NaN : Number(trimmed);
  }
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

export { distanceMeters } from './geo.js?v=aa8ce130';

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

const FAST_GPX_MIN_BYTES = 65_536;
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
 * Fast ISO-8601 UTC timestamp parser (e.g. "2026-05-01T06:00:00Z" or "2026-05-01T06:00:00.123Z").
 * Falls back to Date.parse for timezone offsets or non-standard formats.
 */
function parseIsoTimestampMs(raw) {
  const s = raw.trim();
  const len = s.length;
  if (len >= 20 && len <= 27
      && s.charCodeAt(4) === 45 && s.charCodeAt(7) === 45
      && s.charCodeAt(10) === 84 && s.charCodeAt(13) === 58
      && s.charCodeAt(16) === 58 && s.charCodeAt(len - 1) === 90) {
    const y0 = s.charCodeAt(0) - 48;
    const y1 = s.charCodeAt(1) - 48;
    const y2 = s.charCodeAt(2) - 48;
    const y3 = s.charCodeAt(3) - 48;
    const mo0 = s.charCodeAt(5) - 48;
    const mo1 = s.charCodeAt(6) - 48;
    const d0 = s.charCodeAt(8) - 48;
    const d1 = s.charCodeAt(9) - 48;
    const h0 = s.charCodeAt(11) - 48;
    const h1 = s.charCodeAt(12) - 48;
    const mi0 = s.charCodeAt(14) - 48;
    const mi1 = s.charCodeAt(15) - 48;
    const s0 = s.charCodeAt(17) - 48;
    const s1 = s.charCodeAt(18) - 48;
    if ((y0 | y1 | y2 | y3 | mo0 | mo1 | d0 | d1 | h0 | h1 | mi0 | mi1 | s0 | s1) >= 0
        && y0 <= 9 && y1 <= 9 && y2 <= 9 && y3 <= 9
        && mo0 <= 9 && mo1 <= 9 && d0 <= 9 && d1 <= 9
        && h0 <= 9 && h1 <= 9 && mi0 <= 9 && mi1 <= 9 && s0 <= 9 && s1 <= 9) {
      const y = y0 * 1000 + y1 * 100 + y2 * 10 + y3;
      const mo = mo0 * 10 + mo1;
      const d = d0 * 10 + d1;
      const h = h0 * 10 + h1;
      const mi = mi0 * 10 + mi1;
      const sec = s0 * 10 + s1;
      if (y >= 1970 && y <= 2999 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31
          && h >= 0 && h <= 23 && mi >= 0 && mi <= 59 && sec >= 0 && sec <= 59) {
        let ms = 0;
        if (len === 20) {
          return Date.UTC(y, mo - 1, d, h, mi, sec, 0);
        }
        if (s.charCodeAt(19) === 46) {
          const fracLen = len - 21;
          if (fracLen >= 1 && fracLen <= 6) {
            let valid = true;
            let frac = 0;
            for (let i = 0; i < fracLen; i += 1) {
              const c = s.charCodeAt(20 + i) - 48;
              if (c < 0 || c > 9) { valid = false; break; }
              if (i < 3) frac = frac * 10 + c;
            }
            if (valid) {
              if (fracLen === 1) ms = frac * 100;
              else if (fracLen === 2) ms = frac * 10;
              else ms = frac;
              return Date.UTC(y, mo - 1, d, h, mi, sec, ms);
            }
          }
        }
      }
    }
  }
  return Date.parse(s);
}

/** Extract a quoted attribute value like lat="30.123" inside attrs. */
function readFastAttr(attrs, attrPrefix) {
  const idx = attrs.indexOf(attrPrefix);
  if (idx < 0) return null;
  if (idx > 0) {
    const prev = attrs.charCodeAt(idx - 1);
    if (prev !== 32 && prev !== 9 && prev !== 10 && prev !== 13) return null;
  }
  const qPos = idx + attrPrefix.length;
  if (qPos >= attrs.length) return null;
  const quote = attrs.charCodeAt(qPos);
  if (quote !== 34 && quote !== 39) return null;
  const qEnd = attrs.indexOf(quote === 34 ? '"' : "'", qPos + 1);
  if (qEnd < 0) return null;
  return attrs.slice(qPos + 1, qEnd);
}

function countOpenTrkpts(inner) {
  let count = 0;
  OPEN_TRKPT_COUNT_RE.lastIndex = 0;
  while (OPEN_TRKPT_COUNT_RE.exec(inner) !== null) count += 1;
  return count;
}

/**
 * Fast zero-regex scanner for standard unprefixed <trkpt lat="..." lon="...">...</trkpt> segments.
 * Returns null if the segment uses namespace prefixes or unusual syntax so caller falls back to regex.
 */
function scanFastPlainTrkseg(inner) {
  if (inner.includes(':trkpt') || inner.includes(':ele') || inner.includes(':time')) return null;
  const hasExtensions = inner.includes('extensions');
  /** @type {TrackPoint[]} */
  const pts = [];
  let pos = 0;
  const len = inner.length;
  while (pos < len) {
    const openPos = inner.indexOf('<trkpt', pos);
    if (openPos < 0) break;
    const afterTag = openPos + 6;
    if (afterTag < len) {
      const ch = inner.charCodeAt(afterTag);
      if (ch !== 32 && ch !== 9 && ch !== 10 && ch !== 13 && ch !== 62 && ch !== 47) {
        pos = afterTag;
        continue;
      }
    }
    const gt = inner.indexOf('>', afterTag);
    if (gt < 0) return null;
    const selfClosing = inner.charCodeAt(gt - 1) === 47;
    const bodyStart = gt + 1;
    let bodyEnd = gt + 1;
    if (selfClosing) {
      pos = gt + 1;
    } else {
      const closePos = inner.indexOf('</trkpt>', bodyStart);
      if (closePos < 0) return null;
      const nextOpen = inner.indexOf('<trkpt', bodyStart);
      if (nextOpen >= 0 && nextOpen < closePos) return null;
      bodyEnd = closePos;
      pos = closePos + 8;
    }

    const attrs = inner.slice(afterTag, selfClosing ? gt - 1 : gt);
    let rawLat = readFastAttr(attrs, 'lat=');
    let rawLon = readFastAttr(attrs, 'lon=');
    if (rawLat === null || rawLon === null) {
      const latM = LAT_ATTR_RE.exec(attrs);
      const lonM = LON_ATTR_RE.exec(attrs);
      if (!latM || !lonM) continue;
      rawLat = latM[1] ?? latM[2];
      rawLon = lonM[1] ?? lonM[2];
    }
    const lat = parseStrictNumber(rawLat);
    const lon = parseStrictNumber(rawLon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)
        || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;

    /** @type {TrackPoint} */
    const pt = { lat, lon };
    if (bodyEnd > bodyStart) {
      const body = inner.slice(bodyStart, bodyEnd);
      if (hasExtensions && body.includes('extensions')) {
        const extM = EXTENSIONS_TAG_RE.exec(body);
        if (extM) {
          const hrM = HR_TAG_RE.exec(extM[1]);
          if (hrM) {
            const hr = Number(hrM[1]);
            if (Number.isFinite(hr) && hr > 0 && hr < 255) pt.heartRate = hr;
          }
        }
        const directBody = body.replace(EXTENSIONS_STRIP_RE, '');
        const eleM = ELE_TAG_RE.exec(directBody);
        if (eleM) {
          const ele = parseStrictNumber(eleM[1]);
          if (Number.isFinite(ele)) pt.ele = ele;
        }
        const timeM = TIME_TAG_RE.exec(directBody);
        if (timeM) {
          const ms = parseIsoTimestampMs(timeM[1]);
          if (!Number.isNaN(ms)) pt.time = new Date(ms);
        }
      } else {
        const eleOpen = body.indexOf('<ele>');
        if (eleOpen >= 0) {
          const eleClose = body.indexOf('</ele>', eleOpen + 5);
          if (eleClose > eleOpen + 5) {
            const ele = parseStrictNumber(body.slice(eleOpen + 5, eleClose));
            if (Number.isFinite(ele)) pt.ele = ele;
          }
        } else if (body.includes('<ele')) {
          const eleM = ELE_TAG_RE.exec(body);
          if (eleM) {
            const ele = parseStrictNumber(eleM[1]);
            if (Number.isFinite(ele)) pt.ele = ele;
          }
        }
        const timeOpen = body.indexOf('<time>');
        if (timeOpen >= 0) {
          const timeClose = body.indexOf('</time>', timeOpen + 6);
          if (timeClose > timeOpen + 6) {
            const ms = parseIsoTimestampMs(body.slice(timeOpen + 6, timeClose));
            if (!Number.isNaN(ms)) pt.time = new Date(ms);
          }
        } else if (body.includes('<time')) {
          const timeM = TIME_TAG_RE.exec(body);
          if (timeM) {
            const ms = parseIsoTimestampMs(timeM[1]);
            if (!Number.isNaN(ms)) pt.time = new Date(ms);
          }
        }
      }
    }
    pts.push(pt);
  }
  return pts;
}

/**
 * Fast hybrid GPX parser for large tracks (>= 64 KB).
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

  const parseTrksegInner = (fullMatch, inner) => {
    if (aborted) return fullMatch;
    if (COMPLEX_TRKPT_RE.test(inner) || (inner.includes('&') && BARE_AMP_RE.test(inner))) {
      aborted = true;
      return fullMatch;
    }
    const fastPts = scanFastPlainTrkseg(inner);
    if (fastPts !== null) {
      const idx = fastSegments.length;
      fastSegments.push(fastPts);
      return `<trkseg data-fast-seg="${idx}"/>`;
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
          const ms = parseIsoTimestampMs(timeM[1]);
          if (!Number.isNaN(ms)) pt.time = new Date(ms);
        }
      }
      pts.push(pt);
    }
    if (countOpenTrkpts(inner) !== matchedTrkptCount) {
      aborted = true;
      return fullMatch;
    }
    const idx = fastSegments.length;
    fastSegments.push(pts);
    return `<trkseg data-fast-seg="${idx}"/>`;
  };

  let skeleton = '';
  if (!text.includes(':trk') && text.includes('<trkseg')) {
    // Zero-backtracking linear scan scoped strictly to unprefixed <trk>...</trk> blocks
    const parts = [];
    let cursor = 0;
    while (cursor < text.length && !aborted) {
      const trkOpen = text.indexOf('<trk', cursor);
      if (trkOpen < 0) {
        parts.push(text.slice(cursor));
        break;
      }
      const afterTrk = trkOpen + 4;
      const tch = text.charCodeAt(afterTrk);
      if (tch !== 62 && tch !== 32 && tch !== 9 && tch !== 10 && tch !== 13) {
        parts.push(text.slice(cursor, afterTrk));
        cursor = afterTrk;
        continue;
      }
      const trkGt = text.indexOf('>', afterTrk);
      if (trkGt < 0) { aborted = true; break; }
      if (text.charCodeAt(trkGt - 1) === 47) {
        parts.push(text.slice(cursor, trkGt + 1));
        cursor = trkGt + 1;
        continue;
      }
      const trkClose = text.indexOf('</trk>', trkGt + 1);
      if (trkClose < 0) { aborted = true; break; }
      parts.push(text.slice(cursor, trkGt + 1));
      let segCursor = trkGt + 1;
      while (segCursor < trkClose && !aborted) {
        const segOpen = text.indexOf('<trkseg', segCursor);
        if (segOpen < 0 || segOpen >= trkClose) {
          break;
        }
        const after = segOpen + 7;
        const ch = text.charCodeAt(after);
        if (ch !== 62 && ch !== 32 && ch !== 9 && ch !== 10 && ch !== 13 && ch !== 47) {
          parts.push(text.slice(segCursor, after));
          segCursor = after;
          continue;
        }
        const gt = text.indexOf('>', after);
        if (gt < 0 || gt >= trkClose) { aborted = true; break; }
        if (text.charCodeAt(gt - 1) === 47) {
          parts.push(text.slice(segCursor, gt + 1));
          segCursor = gt + 1;
          continue;
        }
        const segClose = text.indexOf('</trkseg>', gt + 1);
        if (segClose < 0 || segClose >= trkClose) { aborted = true; break; }
        parts.push(text.slice(segCursor, segOpen));
        const inner = text.slice(gt + 1, segClose);
        parts.push(parseTrksegInner(text.slice(segOpen, segClose + 9), inner));
        segCursor = segClose + 9;
      }
      if (!aborted) {
        parts.push(text.slice(segCursor, trkClose + 6));
      }
      cursor = trkClose + 6;
    }
    skeleton = aborted ? '' : parts.join('');
  } else {
    skeleton = text.replace(TRK_RE, (trkFull, trkTag, trkAttrs, trkInner) => {
      if (aborted) return trkFull;
      const replacedInner = trkInner.replace(TRKSEG_RE, parseTrksegInner);
      return `<${trkTag}${trkAttrs}>${replacedInner}</${trkTag}>`;
    });
  }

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
