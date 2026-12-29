// Durable host-backed & localStorage persistence for Annual Trail Recap:
// custom route names, personal peak library learning, learned route fingerprints, and AI batch export/import helpers.
// Lazy-loaded on demand (zero first-screen cost for normal single-track previews).

import { formatDistance, formatElevation } from './format.js?v=84f55edf';
import { distanceMeters } from './geo.js?v=84f55edf';
import { cleanTrackTitle, extractCoreMountainName, isBannedAdminPlaceName, isCommercialPoiName } from './recap-regions.js?v=84f55edf';

function isBlockedPlaceOrPoiName(name) {
  return isBannedAdminPlaceName(name) || isCommercialPoiName(name);
}
import { matchRouteFingerprints, normalizeRouteFingerprint } from './recap-fingerprint.js?v=84f55edf';
import {
  contributeRouteNameIfOptedIn,
  hydrateCloudSentCache,
  lookupCloudRouteFingerprint,
  setCloudSentPersistHook,
} from './recap-cloud.js?v=84f55edf';

const CUSTOM_NAMES_KEY = 'trailviewer.recap.customNames.v1';
const PERSONAL_PEAKS_KEY = 'trailviewer.recap.personalPeaks.v1';
const ROUTE_FINGERPRINTS_KEY = 'trailviewer.recap.routeFingerprints.v1';
const PERSONAL_PEAK_MATCH_METERS = 2500;
const PERSONAL_PEAK_MERGE_METERS = 2000;
const MAX_PERSONAL_PEAKS = 600;
const MAX_ROUTE_FINGERPRINTS = 400;
const MAX_CUSTOM_NAMES = 1200;
const MAX_HOST_JSON_BYTES = 430 * 1024; // Leave safe headroom below C# RecapPeakStore 512 KB cap
const TEMP_NON_ROUTE_RE = /^(?:测试|试走|拉练|打卡|随便走走|热身|溜达|散步|记录|未命名|test|demo|temp)[\s_-]*\d*$/iu;

/**
 * @typedef {{ zh: string, lat: number, lon: number }} PersonalPeakEntry
 * @typedef {{ name: string, core: string, pts: number[], distKm: number, asc: number, maxEle: number | null, loop: boolean }} RouteFingerprintEntry
 * @typedef {{ v: number, customNames: Record<string, string>, personalPeaks: PersonalPeakEntry[], routeFingerprints: RouteFingerprintEntry[], cloudSent?: Record<string, string> }} RecapPeakStoreState
 */

/** @type {RecapPeakStoreState | null} */
let cachedState = null;
/** @type {ReturnType<typeof setTimeout> | null} */
let hostPersistTimer = null;
let hostPersistDirty = false;
let hostHydrated = false;
/** @type {Promise<void> | null} */
let hostLoadPromise = null;
/** @type {((ev: any) => void) | null} */
let hostLateListener = null;
/** @type {Set<string>} */
const deletedCustomNames = new Set();
const HOST_PERSIST_DEBOUNCE_MS = 350;

function hasHostBridge(win) {
  return Boolean(win?.chrome?.webview?.postMessage && typeof win.addEventListener === 'function');
}

function canPersistToHost() {
  const win = getWindow();
  return Boolean(win?.chrome?.webview?.postMessage) && hostHydrated;
}

function getWindow() {
  return typeof window !== 'undefined' ? window : null;
}

function readJsonStorage(key, fallback) {
  const win = getWindow();
  try {
    const raw = win?.localStorage?.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (Array.isArray(fallback)) {
      return Array.isArray(parsed) ? parsed : fallback;
    }
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function writeJsonStorage(key, value) {
  const win = getWindow();
  try {
    win?.localStorage?.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or sandbox restrictions.
  }
}

function postStateToHost(state) {
  const win = getWindow();
  try {
    win?.chrome?.webview?.postMessage(`recap-peaks\t${JSON.stringify(state)}`);
  } catch {
    // Ignore in browser/non-WebView2 environments.
  }
}

/**
 * Sanitize and merge personal peaks list, deduplicating nearby entries with the same name.
 * @param {any[]} list
 * @returns {PersonalPeakEntry[]}
 */
function normalizePersonalPeaks(list) {
  /** @type {PersonalPeakEntry[]} */
  const out = [];
  if (!Array.isArray(list)) return out;
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const zh = String(item.zh || '').trim();
    const lat = Number(item.lat);
    const lon = Number(item.lon);
    if (zh.length < 2 || isBlockedPlaceOrPoiName(zh) || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) continue;
    const dup = out.find((e) => e.zh === zh && distanceMeters(e, { lat, lon }) < PERSONAL_PEAK_MERGE_METERS);
    if (!dup) {
      out.push({ zh, lat: Number(lat.toFixed(4)), lon: Number(lon.toFixed(4)) });
      if (out.length >= MAX_PERSONAL_PEAKS) break;
    }
  }
  return out;
}

/**
 * Sanitize and deduplicate stored route fingerprint entries.
 * @param {any[]} list
 * @returns {RouteFingerprintEntry[]}
 */
function normalizeRouteFingerprintEntries(list) {
  /** @type {RouteFingerprintEntry[]} */
  const out = [];
  if (!Array.isArray(list)) return out;
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const name = String(item.name || '').trim();
    if (name.length < 2 || name.length > 60 || isBlockedPlaceOrPoiName(name)) continue;
    const norm = normalizeRouteFingerprint(item);
    if (!norm) continue;
    const rawCore = String(item.core || '').trim();
    const core = (rawCore.length >= 2 ? rawCore : extractCoreMountainName(name)) || name;
    const dup = out.some((e) => e.name === name && matchRouteFingerprints(e, norm).score >= 88);
    if (!dup) {
      out.push({ name, core, ...norm });
      if (out.length >= MAX_ROUTE_FINGERPRINTS) break;
    }
  }
  return out;
}

function mergeHostDataIntoState(state, hostData) {
  if (!hostData || typeof hostData !== 'object') return;
  if (hostData.customNames && typeof hostData.customNames === 'object') {
    for (const [k, v] of Object.entries(hostData.customNames)) {
      const val = String(v || '').trim();
      if (k && val && !isCommercialPoiName(val) && !deletedCustomNames.has(k) && !state.customNames[k]) {
        state.customNames[k] = val;
      }
    }
  }
  if (Array.isArray(hostData.personalPeaks)) {
    for (const entry of normalizePersonalPeaks(hostData.personalPeaks)) {
      const exists = state.personalPeaks.some(
        (e) => e.zh === entry.zh && distanceMeters(e, entry) < PERSONAL_PEAK_MERGE_METERS,
      );
      if (!exists && state.personalPeaks.length < MAX_PERSONAL_PEAKS) {
        state.personalPeaks.push(entry);
      }
    }
  }
  if (Array.isArray(hostData.routeFingerprints)) {
    for (const entry of normalizeRouteFingerprintEntries(hostData.routeFingerprints)) {
      const exists = state.routeFingerprints.some(
        (e) => e.name === entry.name && matchRouteFingerprints(e, entry).score >= 88,
      );
      if (!exists && state.routeFingerprints.length < MAX_ROUTE_FINGERPRINTS) {
        state.routeFingerprints.push(entry);
      }
    }
  }
  if (hostData.cloudSent && typeof hostData.cloudSent === 'object' && !Array.isArray(hostData.cloudSent)) {
    state.cloudSent = state.cloudSent || {};
    for (const [k, v] of Object.entries(hostData.cloudSent)) {
      const val = String(v || '').trim();
      if (k && val && !state.cloudSent[k]) {
        state.cloudSent[k] = val;
      }
    }
    hydrateCloudSentCache(state.cloudSent);
  }
}

/**
 * Hydrate unified store from host-provided durable config + localStorage (migrating localStorage to host on first read).
 * @returns {RecapPeakStoreState}
 */
function ensureState() {
  if (cachedState) return cachedState;

  const win = getWindow();
  const hostData = win?.__TRAILVIEWER_RECAP_PEAKS__ || win?.__TRAILVIEWER_RUNTIME_CONFIG__?.recapPeaks;

  /** @type {Record<string, string>} */
  const customNames = {};
  /** @type {PersonalPeakEntry[]} */
  const mergedPersonal = [];
  /** @type {RouteFingerprintEntry[]} */
  const mergedRouteFps = [];
  /** @type {Record<string, string>} */
  const cloudSent = {};

  if (hostData && typeof hostData === 'object') {
    hostHydrated = true;
    if (hostData.customNames && typeof hostData.customNames === 'object') {
      for (const [k, v] of Object.entries(hostData.customNames)) {
        const val = String(v || '').trim();
        if (k && val && !isCommercialPoiName(val)) customNames[k] = val;
      }
    }
    if (Array.isArray(hostData.personalPeaks)) {
      mergedPersonal.push(...normalizePersonalPeaks(hostData.personalPeaks));
    }
    if (Array.isArray(hostData.routeFingerprints)) {
      mergedRouteFps.push(...normalizeRouteFingerprintEntries(hostData.routeFingerprints));
    }
    if (hostData.cloudSent && typeof hostData.cloudSent === 'object' && !Array.isArray(hostData.cloudSent)) {
      for (const [k, v] of Object.entries(hostData.cloudSent)) {
        const val = String(v || '').trim();
        if (k && val) cloudSent[k] = val;
      }
    }
  }

  let migratedFromLocal = false;
  const localCustom = readJsonStorage(CUSTOM_NAMES_KEY, {});
  for (const [k, v] of Object.entries(localCustom)) {
    const val = String(v || '').trim();
    if (k && val && !isCommercialPoiName(val) && !customNames[k]) {
      customNames[k] = val;
      migratedFromLocal = true;
    }
  }
  const localPersonal = normalizePersonalPeaks(readJsonStorage(PERSONAL_PEAKS_KEY, []));
  for (const entry of localPersonal) {
    const exists = mergedPersonal.some(
      (e) => e.zh === entry.zh && distanceMeters(e, entry) < PERSONAL_PEAK_MERGE_METERS,
    );
    if (!exists && mergedPersonal.length < MAX_PERSONAL_PEAKS) {
      mergedPersonal.push(entry);
      migratedFromLocal = true;
    }
  }

  const localRouteFps = normalizeRouteFingerprintEntries(readJsonStorage(ROUTE_FINGERPRINTS_KEY, []));
  for (const entry of localRouteFps) {
    const exists = mergedRouteFps.some(
      (e) => e.name === entry.name && matchRouteFingerprints(e, entry).score >= 88,
    );
    if (!exists && mergedRouteFps.length < MAX_ROUTE_FINGERPRINTS) {
      mergedRouteFps.push(entry);
      migratedFromLocal = true;
    }
  }

  cachedState = {
    v: 1,
    customNames,
    personalPeaks: mergedPersonal,
    routeFingerprints: mergedRouteFps,
    cloudSent,
  };

  hydrateCloudSentCache(cloudSent);
  setCloudSentPersistHook((sentMap) => {
    if (!cachedState) return;
    cachedState.cloudSent = { ...sentMap };
    if (canPersistToHost()) {
      scheduleHostPersist(false);
    }
  });

  if (migratedFromLocal && canPersistToHost()) {
    scheduleHostPersist(false);
  }
  return cachedState;
}

function applyIncomingHostData(win, data) {
  if (!data || typeof data !== 'object') return false;
  hostHydrated = true;
  if (cachedState) {
    mergeHostDataIntoState(cachedState, data);
  } else {
    win.__TRAILVIEWER_RECAP_PEAKS__ = data;
    ensureState();
  }
  deletedCustomNames.clear();
  if (hostPersistDirty && cachedState) {
    scheduleHostPersist(false);
  }
  return true;
}

function detachLateHostListener(win) {
  if (hostLateListener && win?.removeEventListener) {
    win.removeEventListener('trailviewer-recap-peaks', hostLateListener);
  }
  hostLateListener = null;
}

/**
 * On-demand host peak store loader called when opening the Annual Trail Recap studio.
 * Keeps normal single-track startup completely free of recap disk I/O and inline payload injection.
 * @returns {Promise<void>}
 */
export function loadHostPeakStore() {
  if (hostHydrated) return Promise.resolve();
  const win = getWindow();
  if (!win || !hasHostBridge(win)) {
    hostHydrated = true;
    return Promise.resolve();
  }
  if (win.__TRAILVIEWER_RECAP_PEAKS__ || win.__TRAILVIEWER_RUNTIME_CONFIG__?.recapPeaks) {
    hostHydrated = true;
    ensureState();
    return Promise.resolve();
  }
  if (hostLoadPromise) return hostLoadPromise;

  hostLoadPromise = new Promise((resolve) => {
    let settled = false;
    const onLateData = (ev) => {
      if (applyIncomingHostData(win, ev?.detail ?? null)) {
        detachLateHostListener(win);
      }
    };
    const finish = (data, timedOut = false) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      win.removeEventListener('trailviewer-recap-peaks', onData);
      hostLoadPromise = null;
      if (applyIncomingHostData(win, data)) {
        detachLateHostListener(win);
      } else {
        ensureState();
        if (timedOut) {
          console.warn('[recap-geocode] host peak store hydration timed out after 600ms; deferring late merge');
          if (!hostLateListener) {
            hostLateListener = onLateData;
            win.addEventListener('trailviewer-recap-peaks', onLateData);
          }
        }
      }
      resolve();
    };
    const onData = (ev) => finish(ev?.detail ?? null, false);
    const timer = setTimeout(() => finish(null, true), 600);
    detachLateHostListener(win);
    win.addEventListener('trailviewer-recap-peaks', onData, { once: true });
    try {
      win.chrome?.webview?.postMessage('recap-peaks-load');
    } catch {
      finish(null, false);
    }
  });
  return hostLoadPromise;
}

function scheduleHostPersist(immediate = false) {
  hostPersistDirty = true;
  if (!canPersistToHost()) return;
  if (immediate) {
    if (hostPersistTimer) {
      clearTimeout(hostPersistTimer);
      hostPersistTimer = null;
    }
    hostPersistDirty = false;
    if (cachedState) postStateToHost(cachedState);
    return;
  }
  if (hostPersistTimer) clearTimeout(hostPersistTimer);
  hostPersistTimer = setTimeout(() => {
    hostPersistTimer = null;
    if (hostPersistDirty && cachedState && canPersistToHost()) {
      hostPersistDirty = false;
      postStateToHost(cachedState);
    }
  }, HOST_PERSIST_DEBOUNCE_MS);
}

/**
 * Immediately flush any pending debounced peak-store persistence to the host.
 */
export function flushPeakStore() {
  if (hostPersistTimer) {
    clearTimeout(hostPersistTimer);
    hostPersistTimer = null;
  }
  if (hostPersistDirty && cachedState && canPersistToHost()) {
    hostPersistDirty = false;
    postStateToHost(cachedState);
  }
}

function trimObjectCap(obj, maxKeys) {
  const keys = Object.keys(obj);
  if (keys.length <= maxKeys) return;
  const excess = keys.length - maxKeys;
  for (let i = 0; i < excess; i += 1) {
    delete obj[keys[i]];
  }
}

const TEXT_ENCODER = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

function utf8ByteLength(str) {
  if (TEXT_ENCODER) {
    return TEXT_ENCODER.encode(str).length;
  }
  return str.length * 3;
}

/**
 * Ensure serialized host payload never exceeds RecapPeakStore's 512 KB cap.
 * Evicts oldest routeFingerprints -> personalPeaks while preserving customNames intact.
 * @param {RecapPeakStoreState} state
 */
function enforceHostByteBudget(state) {
  for (let pass = 0; pass < 12; pass += 1) {
    const bytes = utf8ByteLength(JSON.stringify(state));
    if (bytes <= MAX_HOST_JSON_BYTES) return;
    if (state.routeFingerprints.length > 0) {
      const keep = Math.floor(state.routeFingerprints.length * 0.75);
      state.routeFingerprints.length = keep;
      continue;
    }
    if (state.personalPeaks.length > 0) {
      const keep = Math.floor(state.personalPeaks.length * 0.75);
      state.personalPeaks.length = keep;
      continue;
    }
    break;
  }
}

function persistState(immediate = false) {
  const state = ensureState();
  trimObjectCap(state.customNames, MAX_CUSTOM_NAMES);
  enforceHostByteBudget(state);
  writeJsonStorage(CUSTOM_NAMES_KEY, state.customNames);
  writeJsonStorage(PERSONAL_PEAKS_KEY, state.personalPeaks);
  writeJsonStorage(ROUTE_FINGERPRINTS_KEY, state.routeFingerprints);
  scheduleHostPersist(immediate);
}

/**
 * Reset in-memory cache (for unit tests).
 */
export function _resetPeakStoreForTests() {
  if (hostPersistTimer) {
    clearTimeout(hostPersistTimer);
    hostPersistTimer = null;
  }
  hostPersistDirty = false;
  hostHydrated = false;
  hostLoadPromise = null;
  detachLateHostListener(getWindow());
  deletedCustomNames.clear();
  cachedState = null;
}

/**
 * Record a user-confirmed peak name into the personal learned peak library.
 * @param {string} name
 * @param {{ lat: number, lon: number } | null | undefined} pt
 */
function learnPersonalPeak(name, pt) {
  const rawZh = String(name || '').trim();
  const coreZh = extractCoreMountainName(rawZh);
  const zh = coreZh && coreZh.length >= 2 ? coreZh : rawZh;
  if (zh.length < 2 || zh.length > 24 || isBlockedPlaceOrPoiName(zh)) return;
  if (!pt || !Number.isFinite(pt.lat) || !Number.isFinite(pt.lon)) return;
  const state = ensureState();
  const rounded = { zh, lat: Number(pt.lat.toFixed(4)), lon: Number(pt.lon.toFixed(4)) };
  const idx = state.personalPeaks.findIndex(
    (e) => e.zh === zh && distanceMeters(e, rounded) < PERSONAL_PEAK_MERGE_METERS,
  );
  if (idx >= 0) {
    state.personalPeaks[idx] = rounded;
  } else {
    state.personalPeaks.unshift(rounded);
    if (state.personalPeaks.length > MAX_PERSONAL_PEAKS) {
      state.personalPeaks.length = MAX_PERSONAL_PEAKS;
    }
  }
}

/**
 * Find the nearest user-learned peak within PERSONAL_PEAK_MATCH_METERS.
 * @param {{ lat: number, lon: number } | null | undefined} pt
 * @returns {PersonalPeakEntry | null}
 */
function lookupPersonalPeak(pt) {
  if (!pt || !Number.isFinite(pt.lat) || !Number.isFinite(pt.lon)) return null;
  const list = ensureState().personalPeaks;
  if (!list.length) return null;
  let best = null;
  let bestDist = Infinity;
  const cosLat = Math.max(0.05, Math.cos((pt.lat * Math.PI) / 180));
  const maxLonDeg = 0.05 / cosLat;
  for (const entry of list) {
    if (Math.abs(pt.lat - entry.lat) > 0.05) continue;
    let dLon = Math.abs(pt.lon - entry.lon);
    if (dLon > 180) dLon = 360 - dLon;
    if (dLon > maxLonDeg) continue;
    const d = distanceMeters(pt, entry);
    if (d <= PERSONAL_PEAK_MATCH_METERS && d < bestDist) {
      bestDist = d;
      best = entry;
    }
  }
  return best;
}

/**
 * Record a user-confirmed route name + 16-point geometry fingerprint into the personal route library.
 * @param {string} name
 * @param {any} routeFp
 */
function learnRouteFingerprint(name, routeFp) {
  const raw = String(name || '').trim();
  const cleaned = cleanTrackTitle(raw)
    .replace(/^(?:20\d{2}年?[\s_-]*)?(?:清明|五一|端午|中秋|国庆|元旦|春节|周末)[\s_-]*/u, '')
    .replace(/^20\d{2}[\s_-]+/u, '')
    .trim();
  const trimmed = cleaned.length >= 2 ? cleaned : raw;
  if (trimmed.length < 2 || trimmed.length > 40 || isBlockedPlaceOrPoiName(trimmed)) return;
  if (TEMP_NON_ROUTE_RE.test(trimmed)) return;
  const norm = normalizeRouteFingerprint(routeFp);
  if (!norm) return;
  const core = extractCoreMountainName(trimmed) || trimmed;
  const state = ensureState();
  const idx = state.routeFingerprints.findIndex((e) => {
    const m = matchRouteFingerprints(e, norm);
    return m.tier === 'exact' && m.score >= 88;
  });
  const entry = { name: trimmed, core, ...norm };
  if (idx >= 0) {
    state.routeFingerprints[idx] = entry;
  } else {
    state.routeFingerprints.unshift(entry);
    if (state.routeFingerprints.length > MAX_ROUTE_FINGERPRINTS) {
      state.routeFingerprints.length = MAX_ROUTE_FINGERPRINTS;
    }
  }
}

/**
 * Match a track's route fingerprint against the personal learned route library.
 * Returns the highest-confidence 'exact' route match, or falls back to a 'core' mountain overlap.
 * @param {any} routeFp
 * @returns {{ name: string, core: string, tier: 'exact' | 'core', score: number, direction: 'forward' | 'reverse' | 'none' } | null}
 */
export function lookupLearnedRouteFingerprint(routeFp) {
  if (!routeFp) return null;
  const list = ensureState().routeFingerprints;
  if (!list.length) return null;
  /** @type {{ name: string, core: string, tier: 'exact' | 'core', score: number, direction: 'forward' | 'reverse' | 'none' } | null} */
  let best = null;
  for (const entry of list) {
    const res = matchRouteFingerprints(routeFp, entry);
    if (res.tier === 'none') continue;
    const isBetter = !best
      || (res.tier === 'exact' && best.tier !== 'exact')
      || (res.tier === best.tier && res.score > best.score);
    if (isBetter) {
      best = {
        name: entry.name,
        core: entry.core || entry.name,
        tier: res.tier,
        score: res.score,
        direction: res.direction,
      };
    }
  }
  return best;
}

export function loadCustomNames() {
  return ensureState().customNames;
}

/**
 * Save or clear a custom track name, persisting both fingerprint and rename-resilient geoFingerprint,
 * and learning the coordinate into the personal peak library.
 * @param {string} fingerprint
 * @param {string} customName
 * @param {{ geoFingerprint?: string, peakPoint?: { lat: number, lon: number }, centroid?: { lat: number, lon: number }, routeFingerprint?: any }} [trackMeta]
 */
export function saveCustomName(fingerprint, customName, trackMeta) {
  if (!fingerprint && !trackMeta?.geoFingerprint) return;
  const state = ensureState();
  const trimmed = String(customName || '').trim();
  if (trimmed) {
    if (fingerprint) {
      state.customNames[fingerprint] = trimmed;
      deletedCustomNames.delete(fingerprint);
    }
    if (trackMeta?.geoFingerprint) {
      state.customNames[trackMeta.geoFingerprint] = trimmed;
      deletedCustomNames.delete(trackMeta.geoFingerprint);
    }
    const pt = trackMeta?.peakPoint || trackMeta?.centroid;
    if (pt) learnPersonalPeak(trimmed, pt);
    if (trackMeta?.routeFingerprint) {
      learnRouteFingerprint(trimmed, trackMeta.routeFingerprint);
      void contributeRouteNameIfOptedIn(trimmed, trackMeta);
    }
  } else {
    /** @type {Set<string>} */
    const removedNames = new Set();
    if (fingerprint) {
      if (state.customNames[fingerprint]) removedNames.add(state.customNames[fingerprint]);
      delete state.customNames[fingerprint];
      if (!hostHydrated) deletedCustomNames.add(fingerprint);
    }
    if (trackMeta?.geoFingerprint) {
      if (state.customNames[trackMeta.geoFingerprint]) removedNames.add(state.customNames[trackMeta.geoFingerprint]);
      delete state.customNames[trackMeta.geoFingerprint];
      if (!hostHydrated) deletedCustomNames.add(trackMeta.geoFingerprint);
    }
    const pt = trackMeta?.peakPoint || trackMeta?.centroid;
    if (removedNames.size > 0) {
      const stillReferenced = new Set(Object.values(state.customNames));
      if (pt && state.personalPeaks.length > 0) {
        const removedCores = new Set([...removedNames].map((n) => extractCoreMountainName(n) || n));
        const referencedCores = new Set([...stillReferenced].map((n) => extractCoreMountainName(n) || n));
        state.personalPeaks = state.personalPeaks.filter((entry) => {
          if (!removedNames.has(entry.zh) && !removedCores.has(entry.zh)) return true;
          if (stillReferenced.has(entry.zh) || referencedCores.has(entry.zh)) return true;
          return distanceMeters(entry, pt) >= PERSONAL_PEAK_MERGE_METERS;
        });
      }
      if (trackMeta?.routeFingerprint && state.routeFingerprints.length > 0) {
        state.routeFingerprints = state.routeFingerprints.filter((entry) => {
          if (!removedNames.has(entry.name)) return true;
          if (stillReferenced.has(entry.name)) return true;
          return matchRouteFingerprints(entry, trackMeta.routeFingerprint).tier !== 'exact';
        });
      }
    }
  }
  persistState();
}

/**
 * Apply persistent custom names, learned route fingerprints, and personal learned peaks to extracted tracks in place.
 * Priority: exact custom > geo custom > learned/community route fingerprint > title/waypoint/offline peak > personal learned peak > fallback.
 * @param {any[]} tracks
 */
export function applySavedTrackNames(tracks) {
  const state = ensureState();
  const customMap = state.customNames;

  for (const tr of tracks) {
    if (!tr) continue;
    tr.smartNameZh = tr.baseSmartNameZh || tr.smartNameZh;
    tr.smartNameEn = tr.baseSmartNameEn || tr.smartNameEn;
    tr.nameSource = tr.baseNameSource || tr.nameSource;
    tr.fingerprintMatch = null;

    const custom = (tr.fingerprint && customMap[tr.fingerprint])
      || (tr.geoFingerprint && customMap[tr.geoFingerprint])
      || null;
    if (custom && !isCommercialPoiName(custom)) {
      tr.smartNameZh = custom;
      tr.smartNameEn = custom;
      tr.nameSource = 'custom';
      continue;
    }

    // Exact learned personal or community route fingerprint upgrades even generic offline/online peak names
    if (tr.nameSource === 'peak' || tr.nameSource === 'online' || tr.nameSource === 'fallback' || tr.nameSource === 'cluster') {
      const fpMatch = lookupLearnedRouteFingerprint(tr.routeFingerprint);
      if (fpMatch?.tier === 'exact' && fpMatch.name && !isBlockedPlaceOrPoiName(fpMatch.name)) {
        tr.smartNameZh = fpMatch.name;
        tr.smartNameEn = fpMatch.name;
        tr.nameSource = 'peak';
        tr.fingerprintMatch = { tier: 'exact', score: fpMatch.score, direction: fpMatch.direction, origin: 'personal' };
        continue;
      }

      const cloudMatch = lookupCloudRouteFingerprint(tr);
      if (cloudMatch?.tier === 'exact' && cloudMatch.name && !isBlockedPlaceOrPoiName(cloudMatch.name)) {
        tr.smartNameZh = cloudMatch.name;
        tr.smartNameEn = cloudMatch.name;
        tr.nameSource = 'cloud';
        tr.fingerprintMatch = {
          tier: 'exact',
          score: cloudMatch.score,
          direction: cloudMatch.direction,
          votes: cloudMatch.votes,
          origin: 'cloud',
        };
        continue;
      }

      if (tr.nameSource === 'fallback' || tr.nameSource === 'cluster') {
        if (fpMatch?.tier === 'core' && fpMatch.core && !isBlockedPlaceOrPoiName(fpMatch.core)) {
          tr.smartNameZh = fpMatch.core;
          tr.smartNameEn = fpMatch.core;
          tr.nameSource = 'peak';
          tr.fingerprintMatch = { tier: 'core', score: fpMatch.score, direction: fpMatch.direction, origin: 'personal' };
          continue;
        }
        if (cloudMatch?.tier === 'core' && cloudMatch.core && !isBlockedPlaceOrPoiName(cloudMatch.core)) {
          tr.smartNameZh = cloudMatch.core;
          tr.smartNameEn = cloudMatch.core;
          tr.nameSource = 'cloud';
          tr.fingerprintMatch = {
            tier: 'core',
            score: cloudMatch.score,
            direction: cloudMatch.direction,
            votes: cloudMatch.votes,
            origin: 'cloud',
          };
          continue;
        }
      }
    }

    if (tr.nameSource === 'fallback' || tr.nameSource === 'cluster') {
      const pt = tr.peakPoint || tr.centroid;
      const personal = lookupPersonalPeak(pt) || lookupPersonalPeak(tr.centroid);
      if (personal && personal.zh && !isBlockedPlaceOrPoiName(personal.zh)) {
        tr.smartNameZh = personal.zh;
        tr.smartNameEn = personal.zh;
        tr.nameSource = 'peak';
      }
    }
  }
}

/**
 * Format a compact AI-ready prompt list of tracks with start/peak/end coordinates
 * and strict copyable code-block output requirements.
 * @param {any[]} tracks
 * @param {boolean} zh
 * @param {{ indices?: number[] }} [options] Optional 1-based original row numbers when filtered
 */
export function formatAiExportList(tracks, zh = true, options = {}) {
  const customIndices = Array.isArray(options?.indices) ? options.indices : null;
  const header = zh
    ? [
        '请根据以下户外轨迹的起点、最高点、终点坐标以及里程、海拔和形态，推断每条线在户外圈（两步路/六只脚/小红书）最常用的路线简称（2~8字，如“三峡龙脊”“双峰山小环线”）。',
        '',
        '【严格输出要求】',
        '1. 必须将最终结果放在一个独立的纯文本代码块中（```text ... ```），方便我一键复制；',
        '2. 代码块内每行只保留“编号. 路线名”，不要附加任何说明、括号备注或海拔里程；',
        '3. 编号必须与下方清单保持一致；实在无法确认的小众线，请结合起终点所在乡镇/山谷给出最贴切的民间路线名。',
        '',
        '【输出示例】',
        '```text',
        '01. 三峡龙脊',
        '02. 双峰山小环线',
        '```',
        '',
        '【待识别轨迹清单】',
      ].join('\n')
    : [
        'Identify the most common hiking trail or mountain name (2-5 words) for each track below using its start, peak, and end coordinates plus distance and elevation.',
        '',
        '[STRICT OUTPUT FORMAT]',
        '1. Put the final answer inside a single plain-text code block (```text ... ```) so I can copy it in one click;',
        '2. One line per track strictly as "01. Trail Name" with NO extra notes, parentheses, or metrics inside the code block;',
        '3. Keep the exact track numbers from the list below.',
        '',
        '[EXAMPLE]',
        '```text',
        '01. Three Gorges Ridge',
        '02. Shuangfeng Loop',
        '```',
        '',
        '[TRACK LIST]',
      ].join('\n');

  const fmtPt = (pt) => (pt && Number.isFinite(pt.lat) && Number.isFinite(pt.lon)
    ? `${pt.lat.toFixed(4)},${pt.lon.toFixed(4)}`
    : '--');

  const rows = tracks.map((tr, idx) => {
    const seq = customIndices && Number.isInteger(customIndices[idx]) ? customIndices[idx] : idx + 1;
    const num = String(seq).padStart(2, '0');
    const startCoord = fmtPt(tr.startPoint || tr.centroid);
    const peakCoord = fmtPt(tr.peakPoint || tr.centroid);
    const endCoord = fmtPt(tr.endPoint || tr.centroid);
    const km = formatDistance(tr.distanceMeters);
    const asc = tr.ascent > 0 ? ` +${formatElevation(tr.ascent)}` : '';
    const ele = Number.isFinite(tr.maxEle) ? `(${formatElevation(tr.maxEle)})` : '';
    const shape = tr.isMultiDay
      ? (zh ? `${tr.daySpan}天穿越` : `${tr.daySpan}d trek`)
      : (tr.isLoop ? (zh ? '环线' : 'Loop') : (zh ? '穿越' : 'Trail'));
    const date = tr.dayKey || '';
    const region = tr.region ? (zh ? tr.region.zh : tr.region.en).split(' · ')[0] : '';
    const raw = tr.name || (zh ? tr.smartNameZh : tr.smartNameEn) || '';
    if (zh) {
      return `${num} | ${date} | 起点 ${startCoord} | 最高 ${peakCoord}${ele} | 终点 ${endCoord} | ${km}${asc} | ${shape}${region ? ` | ${region}` : ''} | 原名: ${raw}`;
    }
    return `${num} | ${date} | Start ${startCoord} | Peak ${peakCoord}${ele} | End ${endCoord} | ${km}${asc} | ${shape}${region ? ` | ${region}` : ''} | Raw: ${raw}`;
  });
  return `${header}\n${rows.join('\n')}`;
}

/**
 * Parse pasted "01. 三峡龙脊" / "1: 双峰山" lines (tolerant of Markdown code fences),
 * save them to durable host storage + localStorage, and learn coordinates into the personal peak library.
 * @param {string} rawText
 * @param {any[]} tracks
 */
export function parseAndApplyAiBatchImport(rawText, tracks) {
  const raw = String(rawText || '');
  const fenceMatch = raw.match(/```[^\r\n]*\r?\n([\s\S]*?)```/);
  const sourceText = fenceMatch ? fenceMatch[1] : raw;
  const lines = sourceText.split(/\r?\n/);
  let updated = 0;
  const state = ensureState();
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('```')) continue;
    const m = trimmed.match(/^#?0*(\d{1,5})\s*[.、:：|\-—)\]]\s*(.+)$/);
    if (!m) continue;
    const idx = Number(m[1]) - 1;
    const label = m[2]
      .trim()
      .replace(/^["'「【]|["'」】]$/g, '')
      .replace(/\s*[（(][^）)]{1,24}[）)]\s*$/, '')
      .trim();
    if (idx < 0 || idx >= tracks.length || !label || isBlockedPlaceOrPoiName(label)) continue;
    const tr = tracks[idx];
    if (!tr?.fingerprint && !tr?.geoFingerprint) continue;
    if (tr.fingerprint) {
      state.customNames[tr.fingerprint] = label;
      deletedCustomNames.delete(tr.fingerprint);
    }
    if (tr.geoFingerprint) {
      state.customNames[tr.geoFingerprint] = label;
      deletedCustomNames.delete(tr.geoFingerprint);
    }
    learnPersonalPeak(label, tr.peakPoint || tr.centroid);
    if (tr.routeFingerprint) {
      learnRouteFingerprint(label, tr.routeFingerprint);
      void contributeRouteNameIfOptedIn(label, tr);
    }
    tr.smartNameZh = label;
    tr.smartNameEn = label;
    tr.nameSource = 'custom';
    updated += 1;
  }
  if (updated > 0) {
    persistState(true);
  }
  return updated;
}
