// Community route fingerprint shard sync, local matching, and opt-in anonymized contribution
// for Annual Trail Recap (backed by Cloudflare Workers + D1 + KV at https://routes.wtod.tech).
// Zero startup cost (lazy-loaded with recap studio); silent offline degradation.

import { findChinaProvince } from './recap-china-map.js';
import { anonymizeRouteFingerprint, matchRouteFingerprints, normalizeRouteFingerprint } from './recap-fingerprint.js';
import { cleanTrackTitle, extractCoreMountainName, isBannedAdminPlaceName } from './recap-regions.js';

export const DEFAULT_CLOUD_API_BASE = 'https://routes.wtod.tech';
const SHARDS_STORAGE_KEY = 'trailviewer.recap.cloudShards.v1';
const VOTER_STORAGE_KEY = 'trailviewer.recap.cloudVoter.v1';
const SHARE_OPTIN_KEY = 'trailviewer.recap.cloudShare.v1';
const SYNC_CONCURRENCY = 4;
const FETCH_TIMEOUT_MS = 5500;
const MAX_CACHED_PROVINCES = 40;
const TEMP_NON_ROUTE_RE = /^(?:测试|试走|拉练|打卡|随便走走|热身|溜达|散步|记录|未命名|test|demo|temp)[\s_-]*\d*$/iu;

/**
 * @typedef {{ name: string, core: string, votes: number, pts: number[], distKm: number, asc: number, maxEle: number | null, loop: boolean }} CloudRouteEntry
 * @typedef {{ ver: string, updatedAt?: string, routes: CloudRouteEntry[] }} CachedProvinceShard
 */

/** @type {Record<string, CachedProvinceShard> | null} */
let memoryShards = null;

function getWindow() {
  return typeof window !== 'undefined' ? window : null;
}

function createTimedAbort(externalSignal, timeoutMs) {
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener('abort', onAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return {
    signal: controller.signal,
    cleanup() {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onAbort);
    },
  };
}

/**
 * Read whether the user has explicitly opted in to anonymous route-name sharing (default: false).
 */
export function isCloudShareEnabled() {
  const win = getWindow();
  try {
    const stored = win?.localStorage?.getItem(SHARE_OPTIN_KEY);
    if (stored === '1') return true;
    if (stored === '0') return false;
  } catch {
    // Ignore storage errors
  }
  try {
    const search = win?.location?.search || '';
    const params = new URLSearchParams(search);
    return params.get('recapShare') === '1';
  } catch {
    return false;
  }
}

/**
 * Persist the user's opt-in preference for anonymous route-name sharing.
 * @param {boolean} enabled
 */
export function setCloudShareEnabled(enabled) {
  const win = getWindow();
  try {
    win?.localStorage?.setItem(SHARE_OPTIN_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage errors
  }
}

/**
 * Return a locally generated random anonymous voter token (never tied to hardware or user identity).
 */
export function getOrCreateAnonymousVoterId() {
  const win = getWindow();
  try {
    const existing = win?.localStorage?.getItem(VOTER_STORAGE_KEY);
    if (existing && existing.length >= 16) return existing;
  } catch {
    // Ignore
  }
  let id = '';
  try {
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    id = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    id = `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 14)}`;
  }
  try {
    win?.localStorage?.setItem(VOTER_STORAGE_KEY, id);
  } catch {
    // Ignore
  }
  return id;
}

function loadShardCache() {
  if (memoryShards) return memoryShards;
  const win = getWindow();
  /** @type {Record<string, CachedProvinceShard>} */
  const out = {};
  try {
    const raw = win?.localStorage?.getItem(SHARDS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const [prov, shard] of Object.entries(parsed)) {
          if (shard && typeof shard === 'object' && Array.isArray(shard.routes)) {
            out[prov] = {
              ver: String(shard.ver || ''),
              updatedAt: typeof shard.updatedAt === 'string' ? shard.updatedAt : '',
              routes: shard.routes,
            };
          }
        }
      }
    }
  } catch {
    // Ignore corrupt cache
  }
  memoryShards = out;
  return memoryShards;
}

function saveShardCache(cache) {
  const keys = Object.keys(cache);
  if (keys.length > MAX_CACHED_PROVINCES) {
    for (let i = 0; i < keys.length - MAX_CACHED_PROVINCES; i += 1) {
      delete cache[keys[i]];
    }
  }
  const win = getWindow();
  try {
    win?.localStorage?.setItem(SHARDS_STORAGE_KEY, JSON.stringify(cache));
  } catch {
    // Ignore quota errors
  }
}

/**
 * Reset in-memory cloud shard cache (for unit tests).
 */
export function _resetCloudCacheForTests() {
  memoryShards = null;
}

/**
 * Seed in-memory cloud shard cache directly (for unit tests).
 * @param {Record<string, CachedProvinceShard>} data
 */
export function _setCloudCacheForTests(data) {
  memoryShards = data ? { ...data } : {};
}

/**
 * Resolve the provincial shard key for a track ('cn_420000' etc., or 'intl').
 * @param {any} tr
 */
export function provinceCodeForTrack(tr) {
  const pt = tr?.peakPoint || tr?.centroid;
  if (!pt || !Number.isFinite(pt.lat) || !Number.isFinite(pt.lon)) return 'intl';
  const prov = findChinaProvince(pt.lon, pt.lat);
  return prov?.id ? `cn_${prov.id}` : 'intl';
}

function sanitizeShardRoutes(rawRoutes) {
  if (!Array.isArray(rawRoutes)) return [];
  /** @type {CloudRouteEntry[]} */
  const out = [];
  for (const item of rawRoutes) {
    if (!item || typeof item !== 'object') continue;
    const name = String(item.name || '').trim();
    if (name.length < 2 || name.length > 40 || isBannedAdminPlaceName(name)) continue;
    const norm = normalizeRouteFingerprint(item);
    if (!norm) continue;
    const rawCore = String(item.core || '').trim();
    const core = (rawCore.length >= 2 ? rawCore : extractCoreMountainName(name)) || name;
    const votes = Math.max(1, Math.round(Number(item.votes) || 1));
    out.push({ name, core, votes, ...norm });
  }
  return out;
}

/**
 * Incrementally sync provincial consensus route shards needed by the given tracks.
 * Silently degrades on offline / network / timeout errors without throwing.
 * @param {any[]} tracks
 * @param {{ signal?: AbortSignal, baseUrl?: string }} [options]
 * @returns {Promise<{ updatedProvinces: number, totalRoutes: number }>}
 */
export async function syncCloudShardsForTracks(tracks, options = {}) {
  const signal = options.signal;
  if (signal?.aborted || !Array.isArray(tracks) || tracks.length === 0) {
    return { updatedProvinces: 0, totalRoutes: 0 };
  }
  const baseUrl = (options.baseUrl || DEFAULT_CLOUD_API_BASE).replace(/\/+$/, '');
  const needed = new Set();
  for (const tr of tracks) {
    if (!tr?.routeFingerprint) continue;
    needed.add(provinceCodeForTrack(tr));
  }
  if (needed.size === 0) return { updatedProvinces: 0, totalRoutes: 0 };

  const cache = loadShardCache();
  let manifest = null;
  const manifestAbort = createTimedAbort(signal, FETCH_TIMEOUT_MS);
  try {
    const resp = await fetch(`${baseUrl}/v1/manifest.json`, { signal: manifestAbort.signal });
    if (!resp.ok) return { updatedProvinces: 0, totalRoutes: 0 };
    manifest = await resp.json();
  } catch {
    return { updatedProvinces: 0, totalRoutes: 0 };
  } finally {
    manifestAbort.cleanup();
  }

  const remoteShards = manifest?.shards;
  if (!remoteShards || typeof remoteShards !== 'object') {
    return { updatedProvinces: 0, totalRoutes: 0 };
  }

  /** @type {Array<{ prov: string, ver: string }>} */
  const toFetch = [];
  for (const prov of needed) {
    const meta = remoteShards[prov];
    if (!meta || !meta.ver || Number(meta.count) <= 0) continue;
    if (cache[prov]?.ver === String(meta.ver)) continue;
    toFetch.push({ prov, ver: String(meta.ver) });
  }
  if (toFetch.length === 0) {
    return { updatedProvinces: 0, totalRoutes: 0 };
  }

  let updatedProvinces = 0;
  let totalRoutes = 0;
  let cursor = 0;
  async function worker() {
    while (cursor < toFetch.length) {
      if (signal?.aborted) return;
      const item = toFetch[cursor++];
      const shardAbort = createTimedAbort(signal, FETCH_TIMEOUT_MS);
      try {
        const resp = await fetch(`${baseUrl}/v1/shards/${encodeURIComponent(item.prov)}.json`, {
          signal: shardAbort.signal,
        });
        if (!resp.ok) continue;
        const json = await resp.json();
        const routes = sanitizeShardRoutes(json?.routes);
        cache[item.prov] = {
          ver: item.ver,
          updatedAt: typeof json?.updatedAt === 'string' ? json.updatedAt : '',
          routes,
        };
        updatedProvinces += 1;
        totalRoutes += routes.length;
      } catch {
        // Silent fallback on offline or timeout
      } finally {
        shardAbort.cleanup();
      }
    }
  }

  const workers = Array.from({ length: Math.min(SYNC_CONCURRENCY, toFetch.length) }, () => worker());
  await Promise.all(workers);
  if (updatedProvinces > 0) {
    saveShardCache(cache);
  }
  return { updatedProvinces, totalRoutes };
}

/**
 * Match a track's route fingerprint against locally cached community provincial shards.
 * @param {any} tr
 * @returns {{ name: string, core: string, tier: 'exact' | 'core', score: number, direction: 'forward' | 'reverse' | 'none', votes: number } | null}
 */
export function lookupCloudRouteFingerprint(tr) {
  if (!tr?.routeFingerprint) return null;
  const cache = loadShardCache();
  const prov = provinceCodeForTrack(tr);
  const shard = cache[prov];
  if (!shard?.routes?.length) return null;

  /** @type {{ name: string, core: string, tier: 'exact' | 'core', score: number, direction: 'forward' | 'reverse' | 'none', votes: number } | null} */
  let best = null;
  for (const entry of shard.routes) {
    const res = matchRouteFingerprints(tr.routeFingerprint, entry);
    if (res.tier === 'none') continue;
    const isBetter = !best
      || (res.tier === 'exact' && best.tier !== 'exact')
      || (res.tier === best.tier && (
        res.score > best.score + 3
        || (Math.abs(res.score - best.score) <= 3 && entry.votes > best.votes)
        || (Math.abs(res.score - best.score) <= 3 && entry.votes === best.votes && res.score > best.score)
      ));
    if (isBetter) {
      best = {
        name: entry.name,
        core: entry.core || entry.name,
        tier: res.tier,
        score: res.score,
        direction: res.direction,
        votes: entry.votes || 1,
      };
    }
  }
  return best;
}

/**
 * Submit an anonymized 200m-quantized route fingerprint + cleaned route name to the community consensus Worker.
 * Strictly gated behind explicit user opt-in (isCloudShareEnabled() === true).
 * @param {string} rawName
 * @param {any} trackMeta
 * @param {{ baseUrl?: string, forceOptIn?: boolean }} [options]
 */
export async function contributeRouteNameIfOptedIn(rawName, trackMeta, options = {}) {
  if (!options.forceOptIn && !isCloudShareEnabled()) {
    return { sent: false, reason: 'opt_out' };
  }
  if (!trackMeta?.routeFingerprint) {
    return { sent: false, reason: 'no_fingerprint' };
  }
  const cleaned = cleanTrackTitle(String(rawName || '').trim())
    .replace(/^(?:20\d{2}年?[\s_-]*)?(?:清明|五一|端午|中秋|国庆|元旦|春节|周末)[\s_-]*/u, '')
    .replace(/^20\d{2}[\s_-]+/u, '')
    .trim();
  const name = cleaned.length >= 2 ? cleaned : String(rawName || '').trim();
  if (name.length < 2 || name.length > 28 || isBannedAdminPlaceName(name) || TEMP_NON_ROUTE_RE.test(name)) {
    return { sent: false, reason: 'invalid_name' };
  }
  const anonFp = anonymizeRouteFingerprint(trackMeta.routeFingerprint);
  if (!anonFp) {
    return { sent: false, reason: 'invalid_fingerprint' };
  }
  const core = extractCoreMountainName(name) || name;
  const province = provinceCodeForTrack(trackMeta);
  const voter = getOrCreateAnonymousVoterId();
  const baseUrl = (options.baseUrl || DEFAULT_CLOUD_API_BASE).replace(/\/+$/, '');

  const timed = createTimedAbort(null, FETCH_TIMEOUT_MS);
  try {
    const resp = await fetch(`${baseUrl}/v1/contribute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ province, name, core, voter, fp: anonFp }),
      signal: timed.signal,
    });
    return { sent: resp.ok, status: resp.status };
  } catch {
    return { sent: false, reason: 'network_error' };
  } finally {
    timed.cleanup();
  }
}
