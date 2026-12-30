// Pure local IndexedDB store for https://wtod.tech/app/
// Persists recent local tracks (metadata + binary bytes split across stores for instant startup)
// and the latest unsaved editor draft. Zero network uploads; gracefully degrades in private mode.

export const DB_NAME = 'trailviewer-local-workbench';
export const DB_VERSION = 1;
export const META_STORE = 'recent_meta';
export const BLOB_STORE = 'recent_blobs';
export const DRAFT_STORE = 'editor_draft';
export const ACTIVE_DRAFT_KEY = 'active';

export const MAX_RECENT_ITEMS = 8;
export const MAX_ITEM_BYTES = 20 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 40 * 1024 * 1024;
export const MAX_DRAFT_BYTES = 16 * 1024 * 1024;

/**
 * Normalizes a buffer-like value into a Uint8Array copy safe for structured cloning.
 * @param {Uint8Array | ArrayBuffer | null | undefined} input
 * @returns {Uint8Array}
 */
function toUint8(input) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  return new Uint8Array(0);
}

/**
 * Computes total binary size in bytes for a track entry (primary + optional compare extraFiles).
 * @param {{ bytes?: Uint8Array | ArrayBuffer, extraFiles?: Array<{ name?: string, bytes?: Uint8Array | ArrayBuffer }> }} entry
 * @returns {number}
 */
export function computeEntryBytes(entry) {
  let total = entry?.bytes ? toUint8(entry.bytes).byteLength : 0;
  if (Array.isArray(entry?.extraFiles)) {
    for (const extra of entry.extraFiles) {
      if (extra?.bytes) total += toUint8(extra.bytes).byteLength;
    }
  }
  return total;
}

/**
 * Builds a deterministic deduplication key for a local track load.
 * @param {{ fileName: string, byteLength: number, extraNames?: string[] }} info
 * @returns {string}
 */
export function recentEntryId({ fileName, byteLength, extraNames = [] }) {
  const base = String(fileName || 'track.gpx').trim().toLowerCase();
  const extras = Array.isArray(extraNames)
    ? extraNames.map((n) => String(n || '').trim().toLowerCase()).sort().join('|')
    : '';
  return `${base}::${Math.max(0, Number(byteLength) || 0)}::${extras}`;
}

/**
 * Plans which recent track metadata records to keep and which to evict so item count
 * and total byte budget never exceed limits.
 * @param {Array<{ id: string, byteLength: number, openedAt: number }>} existing
 * @param {{ id: string, byteLength: number, openedAt: number }} incoming
 * @param {{ maxItems?: number, maxTotalBytes?: number }} [limits]
 * @returns {{ keep: Array<{ id: string, byteLength: number, openedAt: number }>, removeIds: string[] }}
 */
export function planRecentEviction(
  existing,
  incoming,
  { maxItems = MAX_RECENT_ITEMS, maxTotalBytes = MAX_TOTAL_BYTES } = {},
) {
  const merged = [
    incoming,
    ...(Array.isArray(existing) ? existing.filter((item) => item && item.id !== incoming.id) : []),
  ].sort((a, b) => (b.openedAt || 0) - (a.openedAt || 0));

  const keep = [];
  const removeIds = [];
  let runningBytes = 0;

  for (let i = 0; i < merged.length; i += 1) {
    const item = merged[i];
    const size = Math.max(0, Number(item.byteLength) || 0);
    const fitsCount = keep.length < maxItems;
    const fitsBudget = keep.length === 0 || (runningBytes + size <= maxTotalBytes);
    if (fitsCount && fitsBudget) {
      keep.push(item);
      runningBytes += size;
    } else if (item.id !== incoming.id) {
      removeIds.push(item.id);
    }
  }
  return { keep, removeIds };
}

/**
 * Formats byte count into a short human-readable string.
 * @param {number} bytes
 * @returns {string}
 */
export function formatByteSize(bytes) {
  const n = Math.max(0, Number(bytes) || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Formats a timestamp relative to `nowMs` in Chinese or English.
 * @param {number} timestampMs
 * @param {number} [nowMs]
 * @param {'zh' | 'en'} [lang]
 * @returns {string}
 */
export function formatRelativeTime(timestampMs, nowMs = Date.now(), lang = 'zh') {
  const ts = Number(timestampMs) || 0;
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  const isEn = lang === 'en';
  if (diffSec < 60) return isEn ? 'Just now' : '刚刚';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return isEn ? `${diffMin}m ago` : `${diffMin} 分钟前`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return isEn ? `${diffHour}h ago` : `${diffHour} 小时前`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay === 1) return isEn ? 'Yesterday' : '昨天';
  if (diffDay < 7) return isEn ? `${diffDay}d ago` : `${diffDay} 天前`;
  const d = new Date(ts);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${m}-${day}`;
}

/** @type {Promise<IDBDatabase | null> | null} */
let dbPromise = null;

function openDb() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(META_STORE)) {
          db.createObjectStore(META_STORE, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(BLOB_STORE)) {
          db.createObjectStore(BLOB_STORE, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(DRAFT_STORE)) {
          db.createObjectStore(DRAFT_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
      req.onblocked = () => {
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });
  return dbPromise;
}

function idbReq(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB request failed'));
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
  });
}

/**
 * Lists recent track metadata sorted by most recently opened first.
 * @returns {Promise<Array<{ id: string, fileName: string, format: string, byteLength: number, extraCount: number, openedAt: number }>>}
 */
export async function listRecentTracks() {
  const db = await openDb();
  if (!db) return [];
  try {
    const tx = db.transaction(META_STORE, 'readonly');
    const all = await idbReq(tx.objectStore(META_STORE).getAll());
    return (Array.isArray(all) ? all : [])
      .filter((item) => item && item.id && item.fileName)
      .sort((a, b) => (b.openedAt || 0) - (a.openedAt || 0));
  } catch {
    return [];
  }
}

/**
 * Persists a locally opened track (and any compare extras) in IndexedDB with automatic eviction.
 * @param {{
 *   fileName: string,
 *   format: string,
 *   bytes: Uint8Array | ArrayBuffer,
 *   extraFiles?: Array<{ name: string, bytes: Uint8Array | ArrayBuffer }>,
 *   openedAt?: number,
 * }} entry
 */
export async function saveRecentTrack(entry) {
  const primaryBytes = toUint8(entry?.bytes);
  const extraFiles = Array.isArray(entry?.extraFiles)
    ? entry.extraFiles
      .filter((item) => item && item.bytes)
      .map((item) => ({ name: String(item.name || 'track.gpx'), bytes: toUint8(item.bytes) }))
    : [];
  const byteLength = computeEntryBytes({ bytes: primaryBytes, extraFiles });
  if (byteLength <= 0) return { saved: false, reason: 'empty' };
  if (byteLength > MAX_ITEM_BYTES) return { saved: false, reason: 'too_large' };

  const db = await openDb();
  if (!db) return { saved: false, reason: 'unavailable' };

  const fileName = String(entry.fileName || 'track.gpx');
  const format = String(entry.format || 'gpx').toLowerCase();
  const openedAt = Number(entry.openedAt) || Date.now();
  const id = recentEntryId({
    fileName,
    byteLength,
    extraNames: extraFiles.map((f) => f.name),
  });

  const metaRecord = {
    id,
    fileName,
    format,
    byteLength,
    extraCount: extraFiles.length,
    openedAt,
  };
  const blobRecord = {
    id,
    bytes: primaryBytes,
    extraFiles,
  };

  try {
    const existing = await listRecentTracks();
    const { removeIds } = planRecentEviction(existing, metaRecord);

    const tx = db.transaction([META_STORE, BLOB_STORE], 'readwrite');
    const metaStore = tx.objectStore(META_STORE);
    const blobStore = tx.objectStore(BLOB_STORE);
    metaStore.put(metaRecord);
    blobStore.put(blobRecord);
    for (const oldId of removeIds) {
      metaStore.delete(oldId);
      blobStore.delete(oldId);
    }
    await txDone(tx);
    return { saved: true, id };
  } catch (err) {
    const name = String(err?.name || '');
    return { saved: false, reason: name === 'QuotaExceededError' ? 'quota' : 'error' };
  }
}

/**
 * Loads a persisted recent track including its binary payload and bumps its openedAt timestamp.
 * @param {string} id
 */
export async function getRecentTrack(id) {
  const db = await openDb();
  if (!db || !id) return null;
  try {
    const tx = db.transaction([META_STORE, BLOB_STORE], 'readonly');
    const [meta, blob] = await Promise.all([
      idbReq(tx.objectStore(META_STORE).get(id)),
      idbReq(tx.objectStore(BLOB_STORE).get(id)),
    ]);
    if (!meta || !blob || !blob.bytes) return null;
    const primaryBytes = toUint8(blob.bytes);
    if (primaryBytes.byteLength === 0) return null;
    const extraFiles = Array.isArray(blob.extraFiles)
      ? blob.extraFiles
        .filter((f) => f && f.bytes)
        .map((f) => ({ name: String(f.name || 'track.gpx'), bytes: toUint8(f.bytes) }))
      : [];
    // Touch openedAt asynchronously so the tapped item bubbles to the top next visit.
    try {
      const writeTx = db.transaction(META_STORE, 'readwrite');
      writeTx.objectStore(META_STORE).put({ ...meta, openedAt: Date.now() });
    } catch {
      // Ignore touch error.
    }
    return {
      id: meta.id,
      fileName: meta.fileName,
      format: meta.format,
      byteLength: meta.byteLength,
      openedAt: meta.openedAt,
      bytes: primaryBytes,
      extraFiles,
    };
  } catch {
    return null;
  }
}

/**
 * Removes a single recent track by id.
 * @param {string} id
 */
export async function deleteRecentTrack(id) {
  const db = await openDb();
  if (!db || !id) return false;
  try {
    const tx = db.transaction([META_STORE, BLOB_STORE], 'readwrite');
    tx.objectStore(META_STORE).delete(id);
    tx.objectStore(BLOB_STORE).delete(id);
    await txDone(tx);
    return true;
  } catch {
    return false;
  }
}

/**
 * Clears all recent tracks from local IndexedDB.
 */
export async function clearRecentTracks() {
  const db = await openDb();
  if (!db) return false;
  try {
    const tx = db.transaction([META_STORE, BLOB_STORE], 'readwrite');
    tx.objectStore(META_STORE).clear();
    tx.objectStore(BLOB_STORE).clear();
    await txDone(tx);
    return true;
  } catch {
    return false;
  }
}

/**
 * Saves or updates the single active unsaved editor draft (serialized GPX XML).
 * @param {{ fileName: string, sourceFormat?: string, xml: string, savedAt?: number, editCount?: number }} draft
 */
export async function saveEditorDraft(draft) {
  const xml = typeof draft?.xml === 'string' ? draft.xml : '';
  if (!xml) return { saved: false, reason: 'empty' };
  const byteLength = new TextEncoder().encode(xml).byteLength;
  if (byteLength > MAX_DRAFT_BYTES) return { saved: false, reason: 'too_large' };

  const db = await openDb();
  if (!db) return { saved: false, reason: 'unavailable' };

  const record = {
    id: ACTIVE_DRAFT_KEY,
    fileName: String(draft.fileName || 'track.gpx'),
    sourceFormat: String(draft.sourceFormat || 'gpx').toLowerCase(),
    xml,
    byteLength,
    savedAt: Number(draft.savedAt) || Date.now(),
    editCount: Math.max(1, Number(draft.editCount) || 1),
  };

  try {
    const tx = db.transaction(DRAFT_STORE, 'readwrite');
    tx.objectStore(DRAFT_STORE).put(record);
    await txDone(tx);
    return { saved: true };
  } catch {
    return { saved: false, reason: 'error' };
  }
}

/**
 * Reads the currently stored unsaved editor draft, or null if none exists.
 */
export async function getEditorDraft() {
  const db = await openDb();
  if (!db) return null;
  try {
    const tx = db.transaction(DRAFT_STORE, 'readonly');
    const record = await idbReq(tx.objectStore(DRAFT_STORE).get(ACTIVE_DRAFT_KEY));
    if (!record || typeof record.xml !== 'string' || !record.xml) return null;
    return record;
  } catch {
    return null;
  }
}

/**
 * Clears the stored unsaved editor draft (called on explicit save or discard).
 */
export async function clearEditorDraft() {
  const db = await openDb();
  if (!db) return false;
  try {
    const tx = db.transaction(DRAFT_STORE, 'readwrite');
    tx.objectStore(DRAFT_STORE).delete(ACTIVE_DRAFT_KEY);
    await txDone(tx);
    return true;
  } catch {
    return false;
  }
}
