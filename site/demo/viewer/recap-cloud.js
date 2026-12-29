// Tier 2 server-matched community route consensus client for Annual Trail Recap & single-track preview
// (backed by Cloudflare Workers + D1 + private KV at https://routes.wtod.tech).
// Full route geometry shards never leave the backend; clients send head/tail 250m-trimmed
// shape-preserving fingerprints to POST /v1/match (batched up to 50) and cache matched names locally.

import { anonymizeRouteFingerprint } from './recap-fingerprint.js?v=84f55edf';
import { extractCoreMountainName, isBannedAdminPlaceName, sanitizeCloudRouteName } from './recap-regions.js?v=84f55edf';

/** @type {((lon: number, lat: number) => { id?: number | string } | null) | null} */
let chinaProvinceFinder = null;
/** @type {Promise<((lon: number, lat: number) => { id?: number | string } | null)> | null} */
let chinaProvinceLoader = null;

/**
 * Lazily load China provincial polygon lookup so single-track previews never pull the 175 KB map bundle eagerly.
 */
export async function ensureChinaProvinceFinder() {
  if (chinaProvinceFinder) return chinaProvinceFinder;
  if (!chinaProvinceLoader) {
    chinaProvinceLoader = import('./recap-china-map.js?v=84f55edf').then((mod) => {
      chinaProvinceFinder = mod.findChinaProvince;
      return mod.findChinaProvince;
    });
  }
  return chinaProvinceLoader;
}

export const DEFAULT_CLOUD_API_BASE = 'https://routes.wtod.tech';
const MATCH_CACHE_KEY = 'trailviewer.recap.cloudMatches.v2';
const SENT_SIGS_KEY = 'trailviewer.recap.cloudSent.v1';
const VOTER_STORAGE_KEY = 'trailviewer.recap.cloudVoter.v1';
const SHARE_OPTIN_KEY = 'trailviewer.recap.cloudShare.v1';
const SHARE_PROMPTED_KEY = 'trailviewer.recap.cloudPrompted.v1';
const MATCH_BATCH_SIZE = 50;
const FETCH_TIMEOUT_MS = 6000;
const MAX_CACHED_MATCHES = 1000;
const MAX_SENT_SIGS = 800;
const CLOUD_API_PROTOCOL_VERSION = 2;
const HIT_TTL_MS = 7 * 24 * 3600 * 1000;
const MISS_TTL_MS = 12 * 3600 * 1000;
const CLOUD_MATCH_MIN_DIST_KM = 0.5;
const CLOUD_MATCH_MAX_DIST_KM = 2000;

/**
 * @typedef {{ name: string, core: string, tier: 'exact' | 'core', score: number, votes: number, ts?: number }} CachedCloudMatch
 * @typedef {{ miss: true, ts: number }} CachedCloudMiss
 * @typedef {CachedCloudMatch | CachedCloudMiss} CloudCacheRecord
 */

/** @type {Record<string, CloudCacheRecord> | null} */
let memoryMatches = null;
/** @type {Record<string, string> | null} */
let memorySent = null;
/** @type {((cache: Record<string, string>) => void) | null} */
let persistSentHook = null;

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
    if (params.get('recapShare') === '1') {
      try { win?.localStorage?.setItem(SHARE_OPTIN_KEY, '1'); } catch { /* ignore */ }
      return true;
    }
    return false;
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

export function hasPromptedCloudShare() {
  const win = getWindow();
  try {
    const search = win?.location?.search || '';
    const params = new URLSearchParams(search);
    if (params.get('cloudPrompted') === '1') {
      try { win?.localStorage?.setItem(SHARE_PROMPTED_KEY, '1'); } catch { /* ignore */ }
      return true;
    }
  } catch {
    // Ignore URL parse errors
  }
  try {
    return win?.localStorage?.getItem(SHARE_PROMPTED_KEY) === '1';
  } catch {
    return true;
  }
}

export function markCloudSharePrompted() {
  const win = getWindow();
  try {
    win?.localStorage?.setItem(SHARE_PROMPTED_KEY, '1');
  } catch {
    // Ignore
  }
  try {
    if (win && typeof win.dispatchEvent === 'function' && typeof Event === 'function') {
      win.dispatchEvent(new Event('trailviewer-cloud-pref-changed'));
    }
  } catch {
    // Ignore
  }
}

/**
 * Return a durable random anonymous voter token (preferring host-persisted URL param across upgrades,
 * never tied to hardware or user identity).
 */
export function getOrCreateAnonymousVoterId() {
  const win = getWindow();
  try {
    const search = win?.location?.search || '';
    const params = new URLSearchParams(search);
    const fromHost = (params.get('cloudVoter') || '').trim();
    if (fromHost.length >= 16 && /^[0-9a-f]{16,48}$/i.test(fromHost)) {
      try { win?.localStorage?.setItem(VOTER_STORAGE_KEY, fromHost); } catch { /* ignore */ }
      return fromHost;
    }
  } catch {
    // Ignore URL parse errors
  }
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

/**
 * Compute a deterministic direction-invariant cache key for an anonymized route fingerprint.
 * @param {{ pts: number[], distKm: number, loop?: boolean } | null | undefined} anonFp
 */
export function computeCloudMatchKey(anonFp) {
  if (!anonFp?.pts || anonFp.pts.length < 4) return '';
  const n = anonFp.pts.length / 2;
  const fmtAt = (idx) => `${anonFp.pts[idx * 2].toFixed(3)},${anonFp.pts[idx * 2 + 1].toFixed(3)}`;
  const p0 = fmtAt(0);
  const pEnd = fmtAt(n - 1);
  const q1Idx = Math.max(0, Math.min(n - 1, Math.floor((n - 1) * 0.25)));
  const q3Idx = (n - 1) - q1Idx;
  const q1 = fmtAt(q1Idx);
  const q3 = fmtAt(q3Idx);
  let midLat;
  let midLon;
  if (n % 2 === 0) {
    const i1 = (n / 2 - 1) * 2;
    const i2 = (n / 2) * 2;
    midLat = (anonFp.pts[i1] + anonFp.pts[i2]) / 2;
    midLon = (anonFp.pts[i1 + 1] + anonFp.pts[i2 + 1]) / 2;
  } else {
    const midIdx = Math.floor(n / 2) * 2;
    midLat = anonFp.pts[midIdx];
    midLon = anonFp.pts[midIdx + 1];
  }
  const pMid = `${midLat.toFixed(3)},${midLon.toFixed(3)}`;
  const fwd = `${p0}|${q1}|${pMid}|${q3}|${pEnd}`;
  const rev = `${pEnd}|${q3}|${pMid}|${q1}|${p0}`;
  const geom = fwd <= rev ? fwd : rev;
  // Local 0.5 km cache bucket (independent of server-side 2 km voter dedup signature)
  const distBucket = Math.round((anonFp.distKm || 0) * 2) / 2;
  return `${geom}|${distBucket}|${anonFp.loop ? 1 : 0}`;
}

function loadMatchCache() {
  if (memoryMatches) return memoryMatches;
  const win = getWindow();
  /** @type {Record<string, CloudCacheRecord>} */
  const out = {};
  try {
    const raw = win?.localStorage?.getItem(MATCH_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        Object.assign(out, parsed);
      }
    }
  } catch {
    // Ignore corrupt cache
  }
  memoryMatches = out;
  return memoryMatches;
}

function saveMatchCache(cache) {
  const now = Date.now();
  let keys = Object.keys(cache);
  if (keys.length > MAX_CACHED_MATCHES) {
    // Evict expired entries first, then oldest timestamps (LRU) rather than pure insertion order.
    for (const k of keys) {
      if (!isCacheFresh(cache[k], now)) delete cache[k];
    }
    keys = Object.keys(cache);
    if (keys.length > MAX_CACHED_MATCHES) {
      keys.sort((a, b) => (Number(cache[a]?.ts) || 0) - (Number(cache[b]?.ts) || 0));
      for (let i = 0; i < keys.length - MAX_CACHED_MATCHES; i += 1) {
        delete cache[keys[i]];
      }
    }
  }
  const win = getWindow();
  try {
    win?.localStorage?.setItem(MATCH_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Ignore quota errors
  }
}

function loadSentCache() {
  if (memorySent) return memorySent;
  const win = getWindow();
  /** @type {Record<string, string>} */
  const out = {};
  try {
    const raw = win?.localStorage?.getItem(SENT_SIGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        Object.assign(out, parsed);
      }
    }
  } catch {
    // Ignore
  }
  memorySent = out;
  return memorySent;
}

function saveSentCache(cache) {
  const keys = Object.keys(cache);
  if (keys.length > MAX_SENT_SIGS) {
    for (let i = 0; i < keys.length - MAX_SENT_SIGS; i += 1) {
      delete cache[keys[i]];
    }
  }
  const win = getWindow();
  try {
    win?.localStorage?.setItem(SENT_SIGS_KEY, JSON.stringify(cache));
  } catch {
    // Ignore
  }
  try {
    persistSentHook?.(cache);
  } catch {
    // Ignore host sync errors
  }
}

/**
 * Hydrate the sent-signature deduplication cache from host-persisted storage so upgrades don't re-submit.
 * @param {Record<string, string> | null | undefined} hostSent
 */
export function hydrateCloudSentCache(hostSent) {
  if (!hostSent || typeof hostSent !== 'object' || Array.isArray(hostSent)) return;
  const cache = loadSentCache();
  let changed = false;
  for (const [k, v] of Object.entries(hostSent)) {
    const val = String(v || '').trim();
    if (k && val && !cache[k]) {
      cache[k] = val;
      changed = true;
    }
  }
  if (changed) {
    const win = getWindow();
    try {
      win?.localStorage?.setItem(SENT_SIGS_KEY, JSON.stringify(cache));
    } catch {
      // Ignore
    }
  }
}

/**
 * Register a callback to mirror sent-signature updates into durable host storage.
 * @param {((cache: Record<string, string>) => void) | null} fn
 */
export function setCloudSentPersistHook(fn) {
  persistSentHook = typeof fn === 'function' ? fn : null;
}

/**
 * Reset in-memory cloud caches (for unit tests).
 */
export function _resetCloudCacheForTests() {
  memoryMatches = null;
  memorySent = null;
  persistSentHook = null;
  rejectedContributeKeys.clear();
}

/**
 * Seed in-memory match cache directly (for unit tests).
 * @param {Record<string, CloudCacheRecord>} data
 */
export function _setCloudMatchCacheForTests(data) {
  memoryMatches = data ? { ...data } : {};
}

/**
 * Resolve the provincial shard key for a track ('cn_420000' etc., or 'intl').
 * @param {any} tr
 */
export function provinceCodeForTrack(tr) {
  const pt = tr?.peakPoint || tr?.centroid;
  if (!pt || !Number.isFinite(pt.lat) || !Number.isFinite(pt.lon)) return 'intl';
  const prov = chinaProvinceFinder ? chinaProvinceFinder(pt.lon, pt.lat) : null;
  return prov?.id ? `cn_${prov.id}` : 'intl';
}

function isCacheFresh(entry, now) {
  if (!entry || typeof entry !== 'object') return false;
  const ts = Number(entry.ts) || 0;
  if ('miss' in entry && entry.miss) {
    return now - ts < MISS_TTL_MS;
  }
  return Boolean(entry.name) && (ts === 0 || now - ts < HIT_TTL_MS);
}

/**
 * Query the Tier 2 server-side batch matching API (POST /v1/match) for tracks without a fresh local match.
 * Full route geometry stays private on the server; only matched names, scores, and vote counts are returned.
 * Silently degrades on offline / network / timeout errors without throwing.
 * @param {any[]} tracks
 * @param {{ signal?: AbortSignal, baseUrl?: string, forceOptIn?: boolean }} [options]
 * @returns {Promise<{ updatedProvinces: number, totalRoutes: number }>}
 */
export async function syncCloudShardsForTracks(tracks, options = {}) {
  const signal = options.signal;
  if (signal?.aborted || !Array.isArray(tracks) || tracks.length === 0) {
    return { updatedProvinces: 0, totalRoutes: 0 };
  }
  if (!options.forceOptIn && !isCloudShareEnabled()) {
    return { updatedProvinces: 0, totalRoutes: 0 };
  }
  await ensureChinaProvinceFinder();
  if (signal?.aborted) {
    return { updatedProvinces: 0, totalRoutes: 0 };
  }
  const baseUrl = (options.baseUrl || DEFAULT_CLOUD_API_BASE).replace(/\/+$/, '');
  const cache = loadMatchCache();
  const now = Date.now();

  /** @type {Array<{ id: string, province: string, fp: any }>} */
  const toQuery = [];
  const queuedKeys = new Set();

  for (const tr of tracks) {
    if (!tr?.routeFingerprint) continue;
    const anonFp = anonymizeRouteFingerprint(tr.routeFingerprint);
    if (!anonFp) continue;
    const distKm = Number(anonFp.distKm);
    if (!Number.isFinite(distKm) || distKm < CLOUD_MATCH_MIN_DIST_KM || distKm > CLOUD_MATCH_MAX_DIST_KM) continue;
    const key = computeCloudMatchKey(anonFp);
    if (!key || queuedKeys.has(key)) continue;
    if (isCacheFresh(cache[key], now)) continue;
    queuedKeys.add(key);
    toQuery.push({
      id: key,
      province: provinceCodeForTrack(tr),
      fp: anonFp,
    });
  }

  if (toQuery.length === 0) {
    return { updatedProvinces: 0, totalRoutes: 0 };
  }

  let matchedCount = 0;
  let anySettled = false;

  for (let i = 0; i < toQuery.length; i += MATCH_BATCH_SIZE) {
    if (signal?.aborted) break;
    const batch = toQuery.slice(i, i + MATCH_BATCH_SIZE);
    let resp = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (signal?.aborted) break;
      const timed = createTimedAbort(signal, FETCH_TIMEOUT_MS);
      try {
        resp = await fetch(`${baseUrl}/v1/match`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ v: CLOUD_API_PROTOCOL_VERSION, items: batch }),
          signal: timed.signal,
        });
        // Do not retry HTTP 429 after 250ms (server rate-limit window is 60s); retry transient 5xx only.
        const retryable = resp.status >= 500 && resp.status < 600;
        if (!retryable || attempt === 1) break;
      } catch {
        resp = null;
        if (attempt === 1) break;
      } finally {
        timed.cleanup();
      }
      if (!signal?.aborted) {
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    }
    if (!resp || !resp.ok) continue;
    try {
      const json = await resp.json();
      if (!json || typeof json !== 'object' || json.ok === false
          || !json.matches || typeof json.matches !== 'object' || Array.isArray(json.matches)) {
        continue;
      }
      const matches = json.matches;
      const stamp = Date.now();
      for (const item of batch) {
        if (!Object.prototype.hasOwnProperty.call(matches, item.id)) {
          // Server omits unmatched keys to keep response compact; cache valid-province misses locally.
          if (typeof item.province === 'string' && /^(?:cn_\d{6}|intl)$/.test(item.province)) {
            cache[item.id] = { miss: true, ts: stamp };
          }
          continue;
        }
        const hit = matches[item.id];
        if (hit && typeof hit.name === 'string' && hit.name.trim().length >= 2 && !isBannedAdminPlaceName(hit.name)) {
          cache[item.id] = {
            name: hit.name.trim(),
            core: (typeof hit.core === 'string' && hit.core.trim().length >= 2 ? hit.core.trim() : hit.name.trim()),
            tier: hit.tier === 'exact' ? 'exact' : 'core',
            score: Math.max(0, Math.min(100, Math.round(Number(hit.score) || 0))),
            votes: Math.max(1, Math.round(Number(hit.votes) || 1)),
            ts: stamp,
          };
          matchedCount += 1;
        } else if (hit === null) {
          cache[item.id] = { miss: true, ts: stamp };
        }
      }
      anySettled = true;
    } catch {
      // Silent fallback on malformed JSON
    }
  }

  if (anySettled) {
    saveMatchCache(cache);
  }
  return { updatedProvinces: matchedCount, totalRoutes: matchedCount };
}

/**
 * Look up a track's cached community match result in O(1) (0 ms local lookup).
 * @param {any} tr
 * @returns {{ name: string, core: string, tier: 'exact' | 'core', score: number, direction: 'forward' | 'reverse' | 'none', votes: number } | null}
 */
export function lookupCloudRouteFingerprint(tr) {
  if (!tr?.routeFingerprint) return null;
  const anonFp = anonymizeRouteFingerprint(tr.routeFingerprint);
  const key = computeCloudMatchKey(anonFp);
  if (!key) return null;
  const cache = loadMatchCache();
  const entry = cache[key];
  if (!isCacheFresh(entry, Date.now())) return null;
  if (!entry || 'miss' in entry) return null;
  if (!entry.name || isBannedAdminPlaceName(entry.name)) return null;
  return {
    name: entry.name,
    core: entry.core || entry.name,
    tier: entry.tier === 'exact' ? 'exact' : 'core',
    score: entry.score || 80,
    direction: 'none',
    votes: entry.votes || 1,
  };
}

const MIN_CLOUD_DIST_METERS = 1500;
const MAX_CLOUD_DIST_METERS = 300000;
const MIN_CLOUD_DURATION_SECONDS = 600;
const MIN_CLOUD_SPEED_KMH = 0.5;
const MAX_CLOUD_SPEED_KMH = 12;
const MAX_CLOUD_VEHICLE_RATIO = 0.4;

/**
 * Validate that a track represents a genuine hiking record before contributing its fingerprint.
 * Does NOT cap segment counts so multi-day / 100km+ segmented hikes pass cleanly.
 * @param {any} trackMeta
 * @returns {string | null} rejection reason code, or null when eligible
 */
export function validateCloudTrackQuality(trackMeta) {
  if (!trackMeta || typeof trackMeta !== 'object') return 'invalid_track';
  if (trackMeta.isRoadNetwork) return 'road_network';
  if (trackMeta.activityCategory === 'non_hiking') return 'non_hiking';
  if (trackMeta.isShortTest) return 'short_test';

  const distMeters = Number.isFinite(trackMeta.distanceMeters)
    ? trackMeta.distanceMeters
    : (Number.isFinite(trackMeta.routeFingerprint?.distKm) ? trackMeta.routeFingerprint.distKm * 1000 : NaN);
  if (!Number.isFinite(distMeters) || distMeters < MIN_CLOUD_DIST_METERS) return 'too_short';
  if (distMeters > MAX_CLOUD_DIST_METERS) return 'too_long';

  const startMs = trackMeta.startTime instanceof Date
    ? trackMeta.startTime.getTime()
    : (trackMeta.startTime ? Date.parse(String(trackMeta.startTime)) : NaN);
  const endMs = trackMeta.endTime instanceof Date
    ? trackMeta.endTime.getTime()
    : (trackMeta.endTime ? Date.parse(String(trackMeta.endTime)) : NaN);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return 'no_timestamp';
  }
  const durationSeconds = (endMs - startMs) / 1000;
  if (durationSeconds < MIN_CLOUD_DURATION_SECONDS) {
    return 'duration_too_short';
  }

  const distKm = distMeters / 1000;
  const movingSpeedKmh = Number.isFinite(trackMeta.avgSpeedKmh)
    ? trackMeta.avgSpeedKmh
    : (Number.isFinite(trackMeta.movingSeconds) && trackMeta.movingSeconds >= 300
      ? distKm / (trackMeta.movingSeconds / 3600)
      : (durationSeconds <= 86400 ? distKm / (durationSeconds / 3600) : null));
  if (Number.isFinite(movingSpeedKmh) && (movingSpeedKmh < MIN_CLOUD_SPEED_KMH || movingSpeedKmh > MAX_CLOUD_SPEED_KMH)) {
    return 'implausible_speed';
  }

  if (trackMeta.hasVehicleTrim && Number.isFinite(trackMeta.vehicleTrimmedMeters) && trackMeta.vehicleTrimmedMeters > 0) {
    const rawTotal = distMeters + trackMeta.vehicleTrimmedMeters;
    if (rawTotal > 0 && (trackMeta.vehicleTrimmedMeters / rawTotal) > MAX_CLOUD_VEHICLE_RATIO) {
      return 'excessive_vehicle_trim';
    }
  }

  return null;
}

/**
 * Submit a privacy-trimmed (250m head/tail removed) route fingerprint + cleaned route name to the consensus Worker.
 * Strictly gated behind explicit user opt-in (isCloudShareEnabled() === true), track quality checks, and local deduplication.
 * @param {string} rawName
 * @param {any} trackMeta
 * @param {{ baseUrl?: string, forceOptIn?: boolean }} [options]
 */
/** @type {Set<string>} */
const rejectedContributeKeys = new Set();

export async function contributeRouteNameIfOptedIn(rawName, trackMeta, options = {}) {
  if (!options.forceOptIn && !isCloudShareEnabled()) {
    return { sent: false, reason: 'opt_out' };
  }
  if (!trackMeta?.routeFingerprint) {
    return { sent: false, reason: 'no_fingerprint' };
  }
  const qualityReject = validateCloudTrackQuality(trackMeta);
  if (qualityReject) {
    return { sent: false, reason: qualityReject };
  }
  const name = sanitizeCloudRouteName(rawName);
  if (!name) {
    return { sent: false, reason: 'invalid_name' };
  }
  const anonFp = anonymizeRouteFingerprint(trackMeta.routeFingerprint);
  if (!anonFp) {
    return { sent: false, reason: 'invalid_fingerprint' };
  }
  const routeKey = computeCloudMatchKey(anonFp);
  const rejectKey = routeKey ? `${routeKey}\t${name}` : '';
  if (rejectKey && rejectedContributeKeys.has(rejectKey)) {
    return { sent: false, reason: 'rejected_cached' };
  }
  const sentCache = loadSentCache();
  if (routeKey && sentCache[routeKey] === name) {
    return { sent: false, reason: 'already_sent' };
  }

  const core = extractCoreMountainName(name) || name;
  await ensureChinaProvinceFinder();
  const province = provinceCodeForTrack(trackMeta);
  const voter = getOrCreateAnonymousVoterId();
  const baseUrl = (options.baseUrl || DEFAULT_CLOUD_API_BASE).replace(/\/+$/, '');

  const timed = createTimedAbort(null, FETCH_TIMEOUT_MS);
  try {
    const resp = await fetch(`${baseUrl}/v1/contribute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ v: CLOUD_API_PROTOCOL_VERSION, province, name, core, voter, fp: anonFp }),
      signal: timed.signal,
    });
    if (resp.ok && routeKey) {
      sentCache[routeKey] = name;
      saveSentCache(sentCache);
    } else if (resp.status === 400 && rejectKey) {
      rejectedContributeKeys.add(rejectKey);
    }
    return { sent: resp.ok, status: resp.status };
  } catch {
    return { sent: false, reason: 'network_error' };
  } finally {
    timed.cleanup();
  }
}
