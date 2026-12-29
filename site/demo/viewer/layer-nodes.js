import {
  DEFAULT_OVERLAY_OPACITY,
  MAP_OVERLAYS,
  MAX_OVERLAY_OPACITY,
  MIN_OVERLAY_OPACITY,
  PROVIDER_NODES,
} from './layer-registry.js?v=f794fad3';
import { REGIONAL_PRESETS } from './regional-presets-data.js?v=f794fad3';

const DEFAULT_PROBE_TILE = Object.freeze([10, 832, 404]);
const PRESET_PROBE_BY_ID = new Map(
  REGIONAL_PRESETS.filter((p) => Array.isArray(p.probeTile)).map((p) => [p.id, p.probeTile]),
);
const PRESET_PROBE_BY_PREFIX = REGIONAL_PRESETS
  .filter((p) => Array.isArray(p.probeTile))
  .map((p) => ({ prefix: p.url.split('{')[0].toLowerCase(), tile: p.probeTile }));

function resolveProbeTile(spec) {
  if (Array.isArray(spec?.probeTile) && spec.probeTile.length === 3) return spec.probeTile;
  if (spec?.presetId && PRESET_PROBE_BY_ID.has(spec.presetId)) return PRESET_PROBE_BY_ID.get(spec.presetId);
  const lowered = String(spec?.url || '').toLowerCase();
  if (lowered) {
    const matched = PRESET_PROBE_BY_PREFIX.find((item) => lowered.startsWith(item.prefix));
    if (matched) return matched.tile;
  }
  return DEFAULT_PROBE_TILE;
}

const STORAGE_KEY = 'layerNodes';
const OVERLAYS_STORAGE_KEY = 'layerOverlays';
const OVERLAY_OPACITY_STORAGE_KEY = 'layerOverlayOpacity';

/** Clamps a raw overlay opacity value into [0.2, 1.0], falling back to the soft default. */
export function normalizeOverlayOpacity(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return DEFAULT_OVERLAY_OPACITY;
  const clamped = Math.min(MAX_OVERLAY_OPACITY, Math.max(MIN_OVERLAY_OPACITY, numeric));
  return Math.round(clamped * 100) / 100;
}

/** Reads saved overlay opacity preference from storage. */
export function loadOverlayOpacity(read) {
  try {
    const raw = read?.(OVERLAY_OPACITY_STORAGE_KEY);
    if (raw === null || raw === undefined || raw === '') return DEFAULT_OVERLAY_OPACITY;
    return normalizeOverlayOpacity(raw);
  } catch {
    return DEFAULT_OVERLAY_OPACITY;
  }
}

/** Persists overlay opacity preference. */
export function saveOverlayOpacity(write, opacity) {
  try {
    write?.(OVERLAY_OPACITY_STORAGE_KEY, String(normalizeOverlayOpacity(opacity)));
  } catch {
    // Storage may be unavailable in restricted contexts.
  }
}

/** Reads enabled transparent overlay IDs from storage. */
export function loadOverlayPreferences(read) {
  try {
    const raw = read?.(OVERLAYS_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    const validIds = new Set(MAP_OVERLAYS.map((o) => o.id));
    return new Set(parsed.filter((id) => typeof id === 'string' && validIds.has(id)));
  } catch {
    return new Set();
  }
}

/** Persists enabled transparent overlay IDs. */
export function saveOverlayPreferences(write, activeSet) {
  try {
    write?.(OVERLAYS_STORAGE_KEY, JSON.stringify([...(activeSet || [])]));
  } catch {
    // Storage may be unavailable in restricted contexts.
  }
}

/** Reads saved per-provider node selections, keeping only known provider/node IDs. */
export function loadNodePreferences(read) {
  try {
    const raw = read?.(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const out = {};
    for (const [providerKey, nodes] of Object.entries(PROVIDER_NODES)) {
      const value = parsed[providerKey];
      if (typeof value === 'string' && nodes.some((node) => node.id === value)) {
        out[providerKey] = value;
      }
    }
    return out;
  } catch {
    return {};
  }
}

/** Persists per-provider node selections. */
export function saveNodePreferences(write, prefs) {
  try {
    write?.(STORAGE_KEY, JSON.stringify(prefs || {}));
  } catch {
    // Storage may be unavailable in restricted contexts.
  }
}

/** Builds one concrete tile URL for connectivity probing using regional coordinates when applicable. */
export function probeUrlFor(spec) {
  const template = spec?.url;
  if (!template) return null;
  const rawSubs = spec?.subdomains || spec?.options?.subdomains;
  const sub = Array.isArray(rawSubs)
    ? String(rawSubs[0] || 'a')
    : (typeof rawSubs === 'string' && rawSubs.length > 0 ? rawSubs[0] : 'a');
  const [z, x, y] = resolveProbeTile(spec);
  return template
    .replace(/\{s\}/gi, sub)
    .replace('{z}', String(z))
    .replace('{x}', String(x))
    .replace('{y}', String(y));
}

export const DEFAULT_PROBE_TIMEOUT_MS = 10000;
export const PROBE_CONCURRENCY = 4;

/**
 * Runs async work over items with a bounded number of concurrent workers.
 * @template T
 * @param {T[]} items
 * @param {number} concurrency
 * @param {(item: T) => Promise<void>} worker
 */
export async function runWithConcurrency(items, concurrency, worker) {
  if (!Array.isArray(items) || items.length === 0) return;
  const limit = Math.max(1, Math.min(items.length, Math.floor(concurrency) || 1));
  let cursor = 0;
  const workers = Array.from({ length: limit }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      await worker(items[index]);
    }
  });
  await Promise.all(workers);
}

/**
 * Probes one tile endpoint. Uses the host direct prober when available (bypassing both browser and disk tile caches),
 * and falls back to browser image loading in standalone web preview mode.
 * @param {string} url
 * @param {{ timeoutMs?: number, hostProbe?: ((url: string, timeoutMs: number) => Promise<{ ok: boolean, ms: number, reason?: string } | null>) | null }} [options]
 * @returns {Promise<{ ok: boolean, ms: number, reason: string }>}
 */
export async function probeTileNode(url, { timeoutMs = DEFAULT_PROBE_TIMEOUT_MS, hostProbe = null } = {}) {
  if (typeof hostProbe === 'function') {
    const hosted = await hostProbe(url, timeoutMs);
    if (hosted && typeof hosted === 'object') {
      return {
        ok: Boolean(hosted.ok),
        ms: Math.max(0, Math.round(Number(hosted.ms) || 0)),
        reason: hosted.reason || (hosted.ok ? 'ok' : 'error'),
      };
    }
  }
  return new Promise((resolve) => {
    const started = performance.now();
    const img = new Image();
    let settled = false;
    const finish = (ok, reason) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      img.src = '';
      resolve({ ok, ms: Math.max(1, Math.round(performance.now() - started)), reason });
    };
    const timer = setTimeout(() => finish(false, 'timeout'), timeoutMs);
    img.onload = () => finish(true, 'ok');
    img.onerror = () => finish(false, 'error');
    img.referrerPolicy = 'no-referrer';
    img.src = url;
  });
}
