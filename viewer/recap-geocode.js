// On-demand online peak & trail name resolver + persistent local cache & custom name store.
// Lazy-loaded exclusively inside Annual Trail Recap studio (zero first-screen cost).

import { distanceMeters } from './geo.js';

const PEAK_CACHE_KEY = 'trailviewer.recap.peakCache.v1';
const CUSTOM_NAMES_KEY = 'trailviewer.recap.customNames.v1';

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const SCENIC_CUE_RE = /[山峰岭顶尖巅脊谷峡垭坪寨洞湾岩崖梁关口道径线公园景区]|Peak|Mount|Mt\.|Trail|Ridge|Gorge/i;

function readJsonStorage(key) {
  try {
    const raw = window.localStorage?.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeJsonStorage(key, obj) {
  try {
    window.localStorage?.setItem(key, JSON.stringify(obj));
  } catch {
    // Ignore storage quota or sandbox restrictions.
  }
}

export function coordCacheKey(pt) {
  if (!pt || !Number.isFinite(pt.lat) || !Number.isFinite(pt.lon)) return '';
  return `${pt.lat.toFixed(3)},${pt.lon.toFixed(3)}`;
}

export function loadPeakCache() {
  return readJsonStorage(PEAK_CACHE_KEY);
}

export function savePeakCache(cache) {
  writeJsonStorage(PEAK_CACHE_KEY, cache);
}

export function loadCustomNames() {
  return readJsonStorage(CUSTOM_NAMES_KEY);
}

export function saveCustomName(fingerprint, customName) {
  if (!fingerprint) return;
  const map = loadCustomNames();
  const trimmed = String(customName || '').trim();
  if (trimmed) map[fingerprint] = trimmed;
  else delete map[fingerprint];
  writeJsonStorage(CUSTOM_NAMES_KEY, map);
}

/**
 * Apply persistent custom names and cached online peak names to extracted tracks in place.
 * Priority: custom > title/waypoint/offline peak > online cached peak > fallback.
 * @param {any[]} tracks
 */
export function applySavedTrackNames(tracks) {
  const customMap = loadCustomNames();
  const peakCache = loadPeakCache();
  for (const tr of tracks) {
    if (!tr) continue;
    // Reset to base offline values first
    tr.smartNameZh = tr.baseSmartNameZh || tr.smartNameZh;
    tr.smartNameEn = tr.baseSmartNameEn || tr.smartNameEn;
    tr.nameSource = tr.baseNameSource || tr.nameSource;

    const custom = tr.fingerprint ? customMap[tr.fingerprint] : null;
    if (custom) {
      tr.smartNameZh = custom;
      tr.smartNameEn = custom;
      tr.nameSource = 'custom';
      continue;
    }

    if (tr.nameSource === 'fallback') {
      const key = coordCacheKey(tr.peakPoint || tr.centroid);
      const cached = key ? peakCache[key] : null;
      if (cached && cached.zh) {
        tr.smartNameZh = cached.zh;
        tr.smartNameEn = cached.en || cached.zh;
        tr.nameSource = 'online';
      }
    }
  }
}

function cleanOsmName(name) {
  return String(name || '')
    .replace(/(?:国家森林公园|国家级风景名胜区|风景名胜区|风景区|旅游景区|旅游区|景区|观景台|自然保护区)$/u, '')
    .trim() || String(name || '').trim();
}

function scoreOsmElement(el, targetPt) {
  const tags = el?.tags || {};
  const zhName = tags['name:zh'] || tags['name:zh-Hans'] || tags.name || '';
  const enName = tags['name:en'] || tags.name || zhName;
  if (!zhName || zhName.length < 2) return null;

  const lat = Number.isFinite(el.lat) ? el.lat : el.center?.lat;
  const lon = Number.isFinite(el.lon) ? el.lon : el.center?.lon;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  const distM = distanceMeters(targetPt, { lat, lon });
  if (distM > 4500) return null;

  let score = Math.max(0, 4500 - distM) / 500;
  if (tags.natural === 'peak') score += 10;
  else if (tags.route === 'hiking') score += 9;
  else if (tags.tourism === 'viewpoint' || tags.tourism === 'attraction') score += 8;
  else if (tags.boundary === 'national_park' || tags.leisure === 'nature_reserve') score += 7;

  if (SCENIC_CUE_RE.test(zhName)) score += 4;
  if (/[\u4e00-\u9fa5]/.test(zhName)) score += 3;

  return {
    score,
    zh: cleanOsmName(zhName),
    en: cleanOsmName(enName),
  };
}

async function queryOverpassBatch(targets) {
  if (!targets.length) return [];
  const clauses = targets.map(({ pt }) => {
    const lat = pt.lat.toFixed(5);
    const lon = pt.lon.toFixed(5);
    return [
      `node(around:3500,${lat},${lon})["natural"="peak"]["name"];`,
      `nwr(around:3200,${lat},${lon})["tourism"~"attraction|viewpoint"]["name"];`,
      `nwr(around:4000,${lat},${lon})["leisure"="nature_reserve"]["name"];`,
      `nwr(around:4000,${lat},${lon})["boundary"="national_park"]["name"];`,
      `relation(around:2500,${lat},${lon})["route"="hiking"]["name"];`,
    ].join('\n');
  }).join('\n');

  const query = `[out:json][timeout:18];\n(\n${clauses}\n);\nout center tags;`;

  for (const endpoint of OVERPASS_ENDPOINTS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 16000);
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: `data=${encodeURIComponent(query)}`,
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!resp.ok) continue;
      const json = await resp.json();
      if (Array.isArray(json?.elements)) return json.elements;
    } catch {
      clearTimeout(timer);
    }
  }
  return [];
}

async function queryNominatimFallback(pt) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${pt.lat.toFixed(5)}&lon=${pt.lon.toFixed(5)}&zoom=14&accept-language=zh-CN,en`;
    const resp = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!resp.ok) return null;
    const data = await resp.json();
    const addr = data?.address || {};
    const name = data?.name || addr.tourism || addr.natural || addr.peak || addr.village || addr.town || addr.suburb || addr.county;
    if (!name || String(name).length < 2) return null;
    const clean = cleanOsmName(name);
    return { zh: clean, en: clean };
  } catch {
    clearTimeout(timer);
    return null;
  }
}

/**
 * Resolve real mountain/trail names online for unresolved ('fallback' / 'cluster') tracks.
 * Caches every resolved coordinate permanently in localStorage.
 * @param {any[]} tracks
 * @returns {Promise<{ resolvedCount: number, attemptedCount: number }>}
 */
export async function resolveOnlinePeaksForTracks(tracks) {
  const peakCache = loadPeakCache();
  const candidates = [];
  const seenKeys = new Set();

  for (const tr of tracks) {
    if (!tr) continue;
    if (tr.nameSource !== 'fallback' && tr.nameSource !== 'cluster') continue;
    const pt = tr.peakPoint || tr.centroid;
    const key = coordCacheKey(pt);
    if (!key) continue;
    if (peakCache[key]?.zh) {
      tr.smartNameZh = peakCache[key].zh;
      tr.smartNameEn = peakCache[key].en || peakCache[key].zh;
      tr.nameSource = 'online';
      continue;
    }
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      candidates.push({ key, pt });
    }
  }

  if (candidates.length === 0) {
    return { resolvedCount: 0, attemptedCount: 0 };
  }

  // Batch up to 12 targets per Overpass call
  const batch = candidates.slice(0, 12);
  const elements = await queryOverpassBatch(batch);

  let resolvedCount = 0;
  const unresolvedAfterOverpass = [];

  for (const item of batch) {
    let best = null;
    for (const el of elements) {
      const scored = scoreOsmElement(el, item.pt);
      if (scored && (!best || scored.score > best.score)) {
        best = scored;
      }
    }
    if (best) {
      peakCache[item.key] = { zh: best.zh, en: best.en };
      resolvedCount += 1;
    } else {
      unresolvedAfterOverpass.push(item);
    }
  }

  // Fallback to lightweight Nominatim reverse geocode for up to 4 remaining points
  for (const item of unresolvedAfterOverpass.slice(0, 4)) {
    const nom = await queryNominatimFallback(item.pt);
    if (nom) {
      peakCache[item.key] = nom;
      resolvedCount += 1;
    }
  }

  if (resolvedCount > 0) {
    savePeakCache(peakCache);
    applySavedTrackNames(tracks);
  }

  return { resolvedCount, attemptedCount: batch.length };
}
