// Pure-offline geographic region, mountain peak, smart naming, and compact map outlines
// for Annual Trail Recap (zero network requests, lazy-loaded with recap studio).

import { formatElevation, isImperial } from './format.js?v=aa8ce130';
import { getOfflinePeaks, getOfflineRegions } from './recap-peaks.js?v=aa8ce130';
import {
  cleanTrackTitle,
  isBannedAdminPlaceName,
  isCommercialPoiName,
  isGenericTrackTitle,
  isHashOrRandomId,
  sanitizeCloudRouteName,
} from './track-name-policy.js?v=aa8ce130';

export {
  cleanTrackTitle,
  isBannedAdminPlaceName,
  isCommercialPoiName,
  isHashOrRandomId,
  sanitizeCloudRouteName,
};

/** @typedef {import('./recap-peaks.js?v=aa8ce130').GazetteerEntry} RegionEntry */
/** @typedef {import('./recap-peaks.js?v=aa8ce130').GazetteerEntry} PeakEntry */

function haversineKm(lat1, lon1, lat2, lon2) {
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const a = Math.min(1, Math.sin(dLat / 2) ** 2
    + Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2);
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Compute tiered effective matching radius for an offline peak entry:
 * large mountain ranges / massifs (>=35km) cap at 24km, major mountains (>=24km) cap at 18km,
 * while compact/suburban hills remain capped at 12km to prevent neighboring-peak bleed.
 * @param {PeakEntry} entry
 */
function effectivePeakRadiusKm(entry) {
  const raw = Number(entry?.radiusKm) || 10;
  if (raw >= 35) return Math.min(raw, 24);
  if (raw >= 24) return Math.min(raw, 18);
  return Math.min(raw, 12);
}

/**
 * Resolve a track coordinate to the nearest known mountain peak / iconic trail hub.
 * Uses tiered radius caps and normalized-distance ranking so tighter local peaks win
 * over overlapping parent massifs while large ranges still catch long traverses.
 * @param {number} lat
 * @param {number} lon
 */
export function lookupOfflinePeak(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  let best = null;
  let bestDist = Infinity;
  let bestRank = Infinity;
  const cosLat = Math.max(0.05, Math.cos((lat * Math.PI) / 180));
  for (const entry of getOfflinePeaks()) {
    const maxR = effectivePeakRadiusKm(entry);
    let dLon = Math.abs(lon - entry.lon);
    if (dLon > 180) dLon = 360 - dLon;
    if (Math.abs(lat - entry.lat) > maxR / 100 || dLon * cosLat > maxR / 100) continue;
    const d = haversineKm(lat, lon, entry.lat, entry.lon);
    if (d <= maxR) {
      // Favor tighter local peaks when overlapping (normalized ratio + raw distance tie-break)
      const rank = (d / maxR) + d * 0.015;
      if (rank < bestRank) {
        bestRank = rank;
        bestDist = d;
        best = entry;
      }
    }
  }
  if (!best) return null;
  return {
    key: `${best.provinceEn}:${best.en}`,
    zh: best.zh,
    en: best.en,
    provinceZh: best.provinceZh,
    provinceEn: best.provinceEn,
    distKm: Math.round(bestDist),
    exactDistKm: bestDist,
  };
}

/**
 * Multi-point offline peak lookup across peakPoint, centroid, start/end, and mid-route samples.
 * Gives a slight priority bonus to peakPoint so summits win over trailhead foothills.
 * @param {Array<{ lat: number, lon: number, priority?: boolean } | null | undefined>} points
 */
export function lookupOfflinePeakMultiPoint(points) {
  if (!Array.isArray(points) || points.length === 0) return null;
  let best = null;
  let bestScore = Infinity;
  for (const pt of points) {
    if (!pt || !Number.isFinite(pt.lat) || !Number.isFinite(pt.lon)) continue;
    const hit = lookupOfflinePeak(pt.lat, pt.lon);
    if (!hit) continue;
    const rawDist = Number.isFinite(hit.exactDistKm) ? hit.exactDistKm : hit.distKm;
    const score = pt.priority ? Math.max(0, rawDist - 1.5) : rawDist;
    if (score < bestScore) {
      bestScore = score;
      best = hit;
    }
  }
  return best;
}

/**
 * Resolve a track centroid to the nearest offline region label, or null if far from all hubs.
 * @param {number} lat
 * @param {number} lon
 */
export function lookupOfflineRegion(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  let best = null;
  let bestDist = Infinity;
  for (const entry of getOfflineRegions()) {
    const maxR = entry.radiusKm || 90;
    if (Math.abs(lat - entry.lat) > 3.2 || Math.abs(lon - entry.lon) > 4.2) continue;
    const d = haversineKm(lat, lon, entry.lat, entry.lon);
    if (d <= maxR && d < bestDist) {
      bestDist = d;
      best = entry;
    }
  }
  if (!best) return null;
  return {
    key: `${best.provinceEn}:${best.en}`,
    zh: best.zh,
    en: best.en,
    provinceZh: best.provinceZh,
    provinceEn: best.provinceEn,
    distKm: Math.round(bestDist),
  };
}

const MOUNTAIN_KEYWORD_RE = /[山峰岭顶尖巅脊谷峡垭坪寨洞湾岩崖梁关口道径线穿环沟措]|[Mm]ount|[Mm]t\.|[Pp]eak|[Tt]rail|[Rr]idge|[Ll]oop/;

/**
 * Extract a concise mountain/route hint from a GPX/KML track description or comment field.
 * @param {string} desc
 */
export function extractDescPeakHint(desc) {
  const raw = String(desc || '').trim();
  if (!raw || raw.length < 2) return null;
  const firstLine = raw.split(/[\r\n|｜,，。;；]/)[0].trim();
  if (!firstLine || firstLine.length > 24) return null;
  const cleaned = cleanTrackTitle(firstLine);
  if (!cleaned || cleaned.length < 2 || cleaned.length > 16) return null;
  if (isBannedAdminPlaceName(cleaned) || isGenericTrackTitle(cleaned)) return null;
  if (MOUNTAIN_KEYWORD_RE.test(cleaned)) return cleaned;
  return null;
}

/**
 * Build an evocative, uniform-length situational outdoor label when no specific peak is known.
 * E.g. "咸宁 · 环线", "安庆 · 千爬", "阿坝 · 4280m", "武汉 · 轻徒".
 * @param {string} baseRegion
 * @param {{ isLoop?: boolean, ascent?: number, distanceMeters?: number, maxEle?: number | null }} stats
 * @param {boolean} zh
 */
export function buildSituationalLabel(baseRegion, stats, zh = true) {
  const base = String(baseRegion || '').trim() || (zh ? '山野' : 'Backcountry');
  const maxEle = stats?.maxEle;
  const ascent = stats?.ascent || 0;
  const distKm = (stats?.distanceMeters || 0) / 1000;
  const isLoop = Boolean(stats?.isLoop);

  if (typeof maxEle === 'number' && Number.isFinite(maxEle) && maxEle >= 3500) {
    return `${base} · ${formatElevation(maxEle).replace(/[\s,]+/g, '')}`;
  }
  if (ascent >= 1000) {
    if (zh) return `${base} · 千爬`;
    return isImperial() ? `${base} · ${formatElevation(ascent).replace(/\s+/g, '')} Climb` : `${base} · 1,000m+ Climb`;
  }
  if (isLoop) {
    return zh ? `${base} · 环线` : `${base} · Loop`;
  }
  if (distKm > 0 && distKm < 10 && ascent < 400) {
    return zh ? `${base} · 轻徒` : `${base} · Easy Hike`;
  }
  return zh ? `${base} · 穿越` : `${base} · Trail`;
}

const CORE_SUFFIX_STRIP_RE = /(?:[\s·_-]*(?:D\d+(?:[-–]\d+)?|Day\s*\d+|第[一二三四五六七八九十\d]+天|\d+天\d*晚?|\d+日游?)|(?:八字环线|八字环|小环线|大环线|环线|AB线|[OABC]线|[东南西北][线坡]|大朝台|小朝台|朝台|大穿越|小穿越|反穿|正穿|全穿|速穿|穿越|转山|经典线|精华线|驴友线|全线|全程|野线|风景线|徒步道|往返|登顶|刷山|拉练|打卡|重装|轻装|夜爬|一日游|两日游|二日游|三日游|徒步|登山|爬山|路线|轨迹))$/iu;
const CORE_LEADING_MODIFIER_RE = /^(?:夜爬|重装|轻装|徒步|登顶)(?=[\u4e00-\u9fa5]{2,})/u;
const CORE_TRAILING_CJK_CODE_RE = /^([\u4e00-\u9fa5]{2,8}(?:山|峰|岭|顶|尖|巅|脊|寨|峡|沟|湾|洲|岛|谷|坪))[\s_-]*[A-Z]{1,2}$/u;

/**
 * Extract a concise core mountain/scenic name from a longer route title (for cluster peer-learning & highlights).
 * E.g. "双峰山小环线" -> "双峰山", "武功山重装反穿D1" -> "武功山", "天堂寨八字环线" -> "天堂寨".
 * @param {string} title
 */
export function extractCoreMountainName(title) {
  let s = String(title || '').trim()
    .replace(/\s*[（([【][^）)\]】]{1,20}[）)\]】]\s*$/u, '')
    .replace(/(?:[\s·_-]*D\d+(?:[-–]\d+)?|[\s·_-]*Day\s*\d+|第[一二三四五六七八九十\d]+天)$/iu, '')
    .trim();
  const leadStripped = s.replace(CORE_LEADING_MODIFIER_RE, '').trim();
  if (leadStripped.length >= 2 && MOUNTAIN_KEYWORD_RE.test(leadStripped)) {
    s = leadStripped;
  }
  const m = s.match(/^([\u4e00-\u9fa5]{1,6}(?:大峡谷|森林公园|风景区|峡谷|古道|山|峰|岭|顶|尖|巅|脊|寨|峡|沟))(?:八字环线|八字环|小环线|大环线|环线|AB线|[OABC]线|[东南西北][线坡]|大朝台|小朝台|朝台|大穿越|小穿越|连穿|反穿|正穿|全穿|速穿|穿越|全程|全线|往返|登顶|刷山|拉练|打卡|重装|轻装|夜爬|一日游|两日游|二日游|三日游|徒步|登山|爬山|路线|轨迹|[\u4e00-\u9fa5]{1,4}线)/u);
  if (m && m[1].length >= 2) return m[1];
  const codeMatch = s.match(CORE_TRAILING_CJK_CODE_RE);
  if (codeMatch && codeMatch[1].length >= 2) return codeMatch[1];
  let cur = s;
  for (let i = 0; i < 4; i += 1) {
    const next = cur.replace(CORE_SUFFIX_STRIP_RE, '').trim();
    if (!next || next === cur || next.length < 2) break;
    cur = next;
  }
  return cur;
}

/**
 * Multi-tier smart track naming returning both display name and confidence source:
 * 'title' | 'peak' | 'fallback'
 * @param {string} rawName
 * @param {{ zh: string, en: string } | null} peak
 * @param {{ zh: string, en: string } | null} region
 * @param {number | null} maxEle
 * @param {boolean} zh
 * @param {string | null} [_waypointHint]
 * @param {{ isLoop?: boolean, ascent?: number, distanceMeters?: number, descHint?: string | null, fallbackTitles?: string[] }} [extra]
 * @returns {{ name: string, source: 'title' | 'peak' | 'fallback' }}
 */
export function resolveSmartTrackMeta(rawName, peak, region, maxEle, zh = true, _waypointHint = null, extra = {}) {
  const candidateRaws = [rawName, ...(Array.isArray(extra?.fallbackTitles) ? extra.fallbackTitles : [])];
  let primaryCleaned = '';
  let primaryIsAdmin = false;

  // 1. Explicit user-named route title from filename or internal GPX/KML track name
  for (let i = 0; i < candidateRaws.length; i += 1) {
    const cleaned = cleanTrackTitle(candidateRaws[i]);
    const isAdmin = isBannedAdminPlaceName(cleaned);
    const isGeneric = isGenericTrackTitle(cleaned);
    if (i === 0) {
      primaryCleaned = cleaned;
      primaryIsAdmin = isAdmin;
    }
    if (!isAdmin && !isGeneric && cleaned.length >= 2) {
      return { name: cleaned, source: 'title' };
    }
  }

  // 2. Description hint from GPX/KML metadata (e.g. 2bulu / SixFoot route title).
  // Marked as 'peak' rather than 'title' so exact route fingerprints can still upgrade it and disk-rename checks aren't fooled.
  if (extra?.descHint && !isBannedAdminPlaceName(extra.descHint) && !isGenericTrackTitle(extra.descHint)) {
    return { name: extra.descHint, source: 'peak' };
  }

  // 3. Tiered-radius offline mountain peak match
  if (peak) {
    return { name: zh ? peak.zh : peak.en, source: 'peak' };
  }

  // 4. Clean situational outdoor label (zero ugly township/street names!)
  const sitStats = {
    isLoop: extra?.isLoop,
    ascent: extra?.ascent,
    distanceMeters: extra?.distanceMeters,
    maxEle,
  };
  if (region) {
    const base = (zh ? region.zh : region.en).split(' · ')[0];
    return { name: buildSituationalLabel(base, sitStats, zh), source: 'fallback' };
  }

  if (primaryIsAdmin && primaryCleaned) {
    const shortAdmin = primaryCleaned.replace(/(?:土家族苗族|藏族羌族|彝族|苗族侗族|布依族苗族|哈尼族彝族|傣族|白族|回族|维吾尔|蒙古族)?(?:自治区|自治州|特别行政区|地区|市|县|区|州|镇|乡|街道)$/u, '');
    return { name: buildSituationalLabel(shortAdmin || primaryCleaned, sitStats, zh), source: 'fallback' };
  }

  return { name: buildSituationalLabel('', sitStats, zh), source: 'fallback' };
}

/**
 * Backward-compatible helper returning only the resolved smart track name string.
 * @param {string} rawName
 * @param {{ zh: string, en: string } | null} peak
 * @param {{ zh: string, en: string } | null} region
 * @param {number | null} maxEle
 * @param {boolean} zh
 */
export function resolveSmartTrackName(rawName, peak, region, maxEle, zh = true) {
  return resolveSmartTrackMeta(rawName, peak, region, maxEle, zh).name;
}

const INVALID_FILENAME_CHARS_RE = /[<>:"/\\|?*]/g;
const TRACK_EXT_RE = /\.(gpx|kml|kmz|fit|tcx|geojson)$/i;

/**
 * Build a standardized track filename according to template:
 * - 'date_route_dist_ascent': "YYYY-MM-DD_RouteName_12.34km_1234m.ext"
 * - 'date_route_dist' (default): "YYYY-MM-DD_RouteName_12.34km.ext"
 * - 'date_route': "YYYY-MM-DD_RouteName.ext"
 * Preserves the original extension and strips invalid Windows filename characters.
 * @param {string} rawFileName
 * @param {string} routeName
 * @param {{ dayKey?: string | null, distanceMeters?: number | null, ascentMeters?: number | null, template?: 'date_route_dist_ascent' | 'date_route_dist' | 'date_route' }} [meta]
 * @returns {{ baseName: string, fileName: string, ext: string }}
 */
export function buildStandardTrackFileName(rawFileName, routeName, meta = {}) {
  const raw = String(rawFileName || '').trim();
  const extMatch = raw.match(TRACK_EXT_RE);
  const ext = extMatch ? extMatch[0].toLowerCase() : '.gpx';
  const safeRoute = [...String(routeName || '')]
    .filter((ch) => ch.charCodeAt(0) >= 32)
    .join('')
    .replace(INVALID_FILENAME_CHARS_RE, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.+$/, '');
  const template = meta?.template || 'date_route_dist';
  const parts = [];
  const dayKey = typeof meta.dayKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(meta.dayKey) ? meta.dayKey : '';
  if (dayKey) parts.push(dayKey);
  if (safeRoute) parts.push(safeRoute);
  if (template === 'date_route_dist' || template === 'date_route_dist_ascent') {
    const distM = Number(meta.distanceMeters);
    if (Number.isFinite(distM) && distM >= 50) {
      parts.push(`${(distM / 1000).toFixed(2)}km`);
    }
  }
  if (template === 'date_route_dist_ascent') {
    const ascM = Number(meta.ascentMeters);
    if (Number.isFinite(ascM) && ascM >= 10) {
      parts.push(`${Math.round(ascM)}m`);
    }
  }
  const baseName = parts.join('_').slice(0, 120).replace(/[. ]+$/, '');
  return {
    baseName,
    fileName: baseName ? `${baseName}${ext}` : raw,
    ext,
  };
}

/**
 * Returns true when a raw track filename should be renamed.
 * When targetFileName is supplied, compares against the exact target filename (case-insensitive);
 * otherwise checks whether rawFileName already carries the recognized route name.
 * @param {string} rawFileName
 * @param {string} routeName
 * @param {string | null} [targetFileName]
 */
export function needsStandardRename(rawFileName, routeName, targetFileName = null) {
  const route = String(routeName || '').trim();
  if (route.length < 2) return false;
  if (typeof targetFileName === 'string' && targetFileName.trim().length > 0) {
    return String(rawFileName || '').trim().toLowerCase() !== targetFileName.trim().toLowerCase();
  }
  const cleaned = cleanTrackTitle(rawFileName);
  if (!cleaned) return true;
  if (isBannedAdminPlaceName(cleaned) || isGenericTrackTitle(cleaned)) return true;
  const normRaw = String(rawFileName || '').toLowerCase();
  const normRoute = route.toLowerCase();
  return !normRaw.includes(normRoute);
}
