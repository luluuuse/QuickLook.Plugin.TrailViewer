// On-demand online peak & scenic name resolver (Chinese Wikipedia Geosearch + strict OSM Overpass)
// + persistent local cache, custom name store, and AI batch export/import helpers.
// Lazy-loaded exclusively inside Annual Trail Recap studio (zero first-screen cost).

import { distanceMeters } from './geo.js';
import { isBannedAdminPlaceName } from './recap-regions.js';

const PEAK_CACHE_KEY = 'trailviewer.recap.peakCache.v2';
const CUSTOM_NAMES_KEY = 'trailviewer.recap.customNames.v1';

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const SCENIC_CUE_RE = /[山峰岭顶尖巅脊谷峡垭坪寨洞湾岩崖梁关口道径线公园景区湖措寺观]|Peak|Mount|Mt\.|Trail|Ridge|Gorge/i;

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
      if (cached && cached.zh && !isBannedAdminPlaceName(cached.zh)) {
        tr.smartNameZh = cached.zh;
        tr.smartNameEn = cached.en || cached.zh;
        tr.nameSource = 'online';
      }
    }
  }
}

function cleanScenicName(name) {
  return String(name || '')
    .replace(/\s*[（(][^）)]*[）)]$/u, '')
    .replace(/(?:国家森林公园|国家级风景名胜区|风景名胜区|风景区|旅游景区|旅游区|景区|观景台|自然保护区)$/u, '')
    .trim();
}

/**
 * Query Chinese Wikipedia Geosearch API (free, CORS-enabled, no key) for real mountains/scenic spots.
 * Strictly filters out administrative townships, streets, stations, and non-outdoor articles.
 * @param {{ lat: number, lon: number }} pt
 */
async function queryZhWikiGeo(pt) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const url = `https://zh.wikipedia.org/w/api.php?action=query&list=geosearch&gscoord=${pt.lat.toFixed(5)}|${pt.lon.toFixed(5)}&gsradius=6000&gslimit=10&format=json&origin=*`;
    const resp = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!resp.ok) return null;
    const data = await resp.json();
    const list = data?.query?.geosearch;
    if (!Array.isArray(list) || list.length === 0) return null;

    let best = null;
    let bestScore = -1;
    for (const item of list) {
      const rawTitle = String(item?.title || '').trim();
      const cleaned = cleanScenicName(rawTitle);
      if (!cleaned || cleaned.length < 2 || cleaned.length > 14) continue;
      if (isBannedAdminPlaceName(cleaned)) continue;
      if (!SCENIC_CUE_RE.test(cleaned)) continue;
      if (/(?:站|大学|学院|中学|小学|医院|大桥|隧道|水库|电站|机场|高速公路)/.test(rawTitle)) continue;

      const dist = Number(item.dist) || 6000;
      const score = Math.max(0, 6000 - dist) / 400 + (/[山峰岭顶尖巅脊峡谷]/.test(cleaned) ? 8 : 4);
      if (score > bestScore) {
        bestScore = score;
        best = { zh: cleaned, en: cleaned };
      }
    }
    return best;
  } catch {
    clearTimeout(timer);
    return null;
  }
}

function scoreOsmElement(el, targetPt) {
  const tags = el?.tags || {};
  const zhName = tags['name:zh'] || tags['name:zh-Hans'] || tags.name || '';
  const enName = tags['name:en'] || tags.name || zhName;
  const cleanedZh = cleanScenicName(zhName);
  if (!cleanedZh || cleanedZh.length < 2 || isBannedAdminPlaceName(cleanedZh)) return null;

  const lat = Number.isFinite(el.lat) ? el.lat : el.center?.lat;
  const lon = Number.isFinite(el.lon) ? el.lon : el.center?.lon;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  const distM = distanceMeters(targetPt, { lat, lon });
  if (distM > 3200) return null;

  let score = Math.max(0, 3200 - distM) / 400;
  if (tags.natural === 'peak') score += 10;
  else if (tags.route === 'hiking') score += 9;
  else if (tags.tourism === 'viewpoint' || tags.tourism === 'attraction') score += 7;
  else if (tags.boundary === 'national_park' || tags.leisure === 'nature_reserve') score += 6;

  if (SCENIC_CUE_RE.test(cleanedZh)) score += 5;
  else return null; // Require explicit mountain/scenic cue so random POIs never leak in

  return {
    score,
    zh: cleanedZh,
    en: cleanScenicName(enName) || cleanedZh,
  };
}

async function queryOverpassBatch(targets) {
  if (!targets.length) return [];
  const clauses = targets.map(({ pt }) => {
    const lat = pt.lat.toFixed(5);
    const lon = pt.lon.toFixed(5);
    return [
      `node(around:3000,${lat},${lon})["natural"="peak"]["name"];`,
      `nwr(around:2800,${lat},${lon})["tourism"~"attraction|viewpoint"]["name"];`,
      `nwr(around:3200,${lat},${lon})["boundary"="national_park"]["name"];`,
      `relation(around:2200,${lat},${lon})["route"="hiking"]["name"];`,
    ].join('\n');
  }).join('\n');

  const query = `[out:json][timeout:16];\n(\n${clauses}\n);\nout center tags;`;

  for (const endpoint of OVERPASS_ENDPOINTS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14000);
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

/**
 * Resolve real mountain/trail names online for unresolved ('fallback' / 'cluster') tracks.
 * Uses Chinese Wikipedia Geosearch + strict OSM Overpass (never administrative townships/streets).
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
    if (peakCache[key]?.zh && !isBannedAdminPlaceName(peakCache[key].zh)) {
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

  const batch = candidates.slice(0, 12);
  let resolvedCount = 0;

  // 1. Parallel Chinese Wikipedia Geosearch (fast, clean Chinese mountain/scenic names)
  const wikiResults = await Promise.all(batch.map((item) => queryZhWikiGeo(item.pt)));
  const remaining = [];
  batch.forEach((item, idx) => {
    const hit = wikiResults[idx];
    if (hit) {
      peakCache[item.key] = hit;
      resolvedCount += 1;
    } else {
      remaining.push(item);
    }
  });

  // 2. Batched OSM Overpass only for remaining tracks (strictly scenic/peak filtered)
  if (remaining.length > 0) {
    const elements = await queryOverpassBatch(remaining);
    for (const item of remaining) {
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
      }
    }
  }

  if (resolvedCount > 0) {
    savePeakCache(peakCache);
    applySavedTrackNames(tracks);
  }

  return { resolvedCount, attemptedCount: batch.length };
}

/**
 * Format a compact AI-ready prompt list of tracks for 5-second bulk colloquial route naming.
 * @param {any[]} tracks
 * @param {boolean} zh
 */
export function formatAiExportList(tracks, zh = true) {
  const header = zh
    ? '请根据以下户外轨迹的日期、山顶坐标、里程、海拔与路线形态，推断每条线在户外圈最常用的简称（每行严格按“编号. 路线名”返回，2~6字）：'
    : 'Identify the common hiking trail or mountain name for each track below (reply strictly one per line as "01. Trail Name"):';
  const rows = tracks.map((tr, idx) => {
    const num = String(idx + 1).padStart(2, '0');
    const pt = tr.peakPoint || tr.centroid;
    const coord = pt ? `${pt.lat.toFixed(4)},${pt.lon.toFixed(4)}` : '--';
    const km = `${(tr.distanceMeters / 1000).toFixed(1)}km`;
    const ele = tr.maxEle ? `${zh ? '最高' : 'Max '}${tr.maxEle}m` : '';
    const shape = tr.isLoop ? (zh ? '环线' : 'Loop') : (zh ? '穿越' : 'Trail');
    const date = tr.dayKey || '';
    const cur = zh ? (tr.smartNameZh || tr.name) : (tr.smartNameEn || tr.name);
    return `${num} | ${date} | ${coord} | ${km} | ${ele} | ${shape} | ${tr.name || cur}`;
  });
  return `${header}\n${rows.join('\n')}`;
}

/**
 * Parse pasted "01. 三峡龙脊" / "1: 双峰山" lines and save them to persistent custom names.
 * @param {string} rawText
 * @param {any[]} tracks
 */
export function parseAndApplyAiBatchImport(rawText, tracks) {
  const lines = String(rawText || '').split(/\r?\n/);
  let updated = 0;
  const customMap = loadCustomNames();
  for (const line of lines) {
    const m = line.trim().match(/^#?0*(\d{1,3})\s*[.、:：|\-—\s]\s*(.+)$/);
    if (!m) continue;
    const idx = Number(m[1]) - 1;
    const label = m[2].trim().replace(/^["'「【]|["'」】]$/g, '').trim();
    if (idx < 0 || idx >= tracks.length || !label) continue;
    const tr = tracks[idx];
    if (!tr?.fingerprint) continue;
    customMap[tr.fingerprint] = label;
    tr.smartNameZh = label;
    tr.smartNameEn = label;
    tr.nameSource = 'custom';
    updated += 1;
  }
  if (updated > 0) {
    writeJsonStorage(CUSTOM_NAMES_KEY, customMap);
  }
  return updated;
}
