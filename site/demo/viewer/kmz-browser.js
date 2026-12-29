// Zero-dependency browser ZIP/KMZ extractor for standalone web mode.
// Supports ZIP store (method 0) and deflate (method 8 via native DecompressionStream('deflate-raw')).

const EOCD_SIG = 0x06054b50;
const CD_SIG = 0x02014b50;
const LFH_SIG = 0x04034b50;
const MAX_ENTRIES = 500;
const MAX_KML_BYTES = 48 * 1024 * 1024;
const MAX_TOTAL_BYTES = 128 * 1024 * 1024;

const IMAGE_MIME_BY_EXT = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  avif: 'image/avif',
};

/**
 * Checks whether a byte buffer starts with a ZIP local-file or empty-archive signature.
 * @param {Uint8Array | null | undefined} bytes
 * @returns {boolean}
 */
export function isZipBytes(bytes) {
  return Boolean(
    bytes
    && bytes.length >= 22
    && bytes[0] === 0x50
    && bytes[1] === 0x4b
    && (bytes[2] === 0x03 || bytes[2] === 0x05)
    && (bytes[3] === 0x04 || bytes[3] === 0x06),
  );
}

/**
 * Normalizes a relative path inside a KMZ archive and rejects path traversal segments.
 * @param {string} raw
 * @returns {string}
 */
export function normalizeKmzEntryPath(raw) {
  const cleaned = String(raw || '')
    .replace(/\\/g, '/')
    .replace(/^\.\/+/, '')
    .replace(/^\/+/, '')
    .trim();
  if (!cleaned) return '';
  const parts = cleaned.split('/').filter(Boolean);
  if (parts.some((p) => p === '..' || p === '.')) return '';
  return parts.join('/');
}

/**
 * @param {Uint8Array} bytes
 * @returns {number}
 */
function findEocdOffset(bytes) {
  const minOffset = Math.max(0, bytes.length - 65557);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let pos = bytes.length - 22; pos >= minOffset; pos -= 1) {
    if (view.getUint32(pos, true) === EOCD_SIG) {
      const commentLen = view.getUint16(pos + 20, true);
      if (pos + 22 + commentLen === bytes.length) return pos;
    }
  }
  return -1;
}

/**
 * @param {Uint8Array} compressed
 * @param {number} maxBytes
 * @returns {Promise<Uint8Array>}
 */
async function inflateRawBytes(compressed, maxBytes) {
  if (typeof DecompressionStream !== 'function') {
    throw new Error('Browser does not support deflate decompression for KMZ.');
  }
  const stream = new DecompressionStream('deflate-raw');
  const writer = stream.writable.getWriter();
  const writePromise = writer.write(/** @type {BufferSource} */ (compressed)).then(() => writer.close());
  const reader = stream.readable.getReader();
  /** @type {Uint8Array[]} */
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        total += value.byteLength;
        if (total > maxBytes) {
          throw new Error('KMZ entry exceeds size limit.');
        }
        chunks.push(value);
      }
    }
  } finally {
    await writePromise.catch(() => {});
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/**
 * Extracts raw bytes for one central-directory entry.
 * @param {Uint8Array} bytes
 * @param {{ method: number, compSize: number, uncompSize: number, localOffset: number }} entry
 * @param {number} maxBytes
 * @returns {Promise<Uint8Array>}
 */
async function readEntryBytes(bytes, entry, maxBytes) {
  if (entry.localOffset < 0 || entry.localOffset + 30 > bytes.length) {
    throw new Error('KMZ local header is out of bounds.');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(entry.localOffset, true) !== LFH_SIG) {
    throw new Error('Invalid KMZ local header signature.');
  }
  const nameLen = view.getUint16(entry.localOffset + 26, true);
  const extraLen = view.getUint16(entry.localOffset + 28, true);
  const dataStart = entry.localOffset + 30 + nameLen + extraLen;
  const dataEnd = dataStart + entry.compSize;
  if (dataEnd > bytes.length || dataStart < 0) {
    throw new Error('KMZ entry payload is truncated.');
  }
  const slice = bytes.subarray(dataStart, dataEnd);
  if (entry.method === 0) {
    if (slice.byteLength > maxBytes) throw new Error('KMZ entry exceeds size limit.');
    return slice;
  }
  if (entry.method === 8) {
    return inflateRawBytes(slice, maxBytes);
  }
  throw new Error(`Unsupported KMZ compression method (${entry.method}).`);
}

/**
 * Converts embedded image bytes to a browser Blob URL (or data URI fallback in Node tests).
 * @param {Uint8Array} imgBytes
 * @param {string} mime
 * @returns {string}
 */
function toImageUrl(imgBytes, mime) {
  if (typeof Blob === 'function' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    return URL.createObjectURL(new Blob([/** @type {BlobPart} */ (imgBytes)], { type: mime }));
  }
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < imgBytes.length; i += step) {
    binary += String.fromCharCode(...imgBytes.subarray(i, i + step));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

/**
 * Extracts the primary KML document and any embedded raster images from a KMZ archive.
 * @param {Uint8Array} bytes
 * @returns {Promise<{ kmlText: string, kmlEntry: string, embeddedImages: Map<string, string> }>}
 */
export async function extractKmz(bytes) {
  if (!isZipBytes(bytes)) {
    throw new Error('Not a valid KMZ archive.');
  }
  const eocdOffset = findEocdOffset(bytes);
  if (eocdOffset < 0) {
    throw new Error('KMZ archive is truncated or corrupt.');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  if (totalEntries > MAX_ENTRIES) {
    throw new Error('KMZ archive contains too many entries.');
  }
  if (cdOffset + cdSize > bytes.length) {
    throw new Error('KMZ central directory is truncated.');
  }

  const utf8 = new TextDecoder('utf-8');
  /** @type {Array<{ path: string, lower: string, method: number, compSize: number, uncompSize: number, localOffset: number }>} */
  const entries = [];
  let cursor = cdOffset;
  for (let i = 0; i < totalEntries; i += 1) {
    if (cursor + 46 > bytes.length || view.getUint32(cursor, true) !== CD_SIG) {
      throw new Error('KMZ central directory is corrupt.');
    }
    const method = view.getUint16(cursor + 10, true);
    const compSize = view.getUint32(cursor + 20, true);
    const uncompSize = view.getUint32(cursor + 24, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const nameEnd = cursor + 46 + nameLen;
    if (nameEnd > bytes.length) throw new Error('KMZ entry name is truncated.');
    const rawName = utf8.decode(bytes.subarray(cursor + 46, nameEnd));
    cursor = nameEnd + extraLen + commentLen;
    if (rawName.endsWith('/')) continue;
    const norm = normalizeKmzEntryPath(rawName);
    if (!norm) continue;
    entries.push({
      path: norm,
      lower: norm.toLowerCase(),
      method,
      compSize,
      uncompSize,
      localOffset,
    });
  }

  const kmlEntry = entries.find((e) => e.lower === 'doc.kml')
    || entries.find((e) => e.lower.endsWith('/doc.kml'))
    || entries.find((e) => e.lower.endsWith('.kml'));
  if (!kmlEntry) {
    throw new Error('code:kmz_no_kml');
  }

  const kmlBytes = await readEntryBytes(bytes, kmlEntry, MAX_KML_BYTES);
  const kmlText = utf8.decode(kmlBytes);
  let extractedTotal = kmlBytes.byteLength;

  /** @type {Map<string, string>} */
  const embeddedImages = new Map();
  for (const entry of entries) {
    if (entry === kmlEntry) continue;
    const extMatch = /\.([a-z0-9]+)$/i.exec(entry.lower);
    const mime = extMatch ? IMAGE_MIME_BY_EXT[extMatch[1]] : null;
    if (!mime) continue;
    const remaining = MAX_TOTAL_BYTES - extractedTotal;
    if (remaining <= 0) break;
    try {
      const imgBytes = await readEntryBytes(bytes, entry, Math.min(20 * 1024 * 1024, remaining));
      extractedTotal += imgBytes.byteLength;
      const url = toImageUrl(imgBytes, mime);
      embeddedImages.set(entry.lower, url);
      const baseName = entry.lower.split('/').pop();
      if (baseName && !embeddedImages.has(baseName)) {
        embeddedImages.set(baseName, url);
      }
    } catch {
      // Skip unreadable optional image entries rather than failing the whole track.
    }
  }

  return { kmlText, kmlEntry: kmlEntry.path, embeddedImages };
}

/**
 * Resolves relative image paths on parsed KML waypoints to extracted in-memory KMZ image URLs.
 * @param {any} parsed
 * @param {Map<string, string>} embeddedImages
 */
export function resolveKmzWaypointImages(parsed, embeddedImages) {
  if (!parsed || !embeddedImages || embeddedImages.size === 0) return;
  for (const wpt of parsed.waypoints || []) {
    if (!Array.isArray(wpt?.images) || wpt.images.length === 0) continue;
    wpt.images = wpt.images.map((raw) => {
      if (typeof raw !== 'string') return raw;
      if (/^(?:https?:|data:|blob:)/i.test(raw)) return raw;
      const decoded = (() => {
        try { return decodeURIComponent(raw); } catch { return raw; }
      })();
      const norm = normalizeKmzEntryPath(decoded).toLowerCase();
      if (norm && embeddedImages.has(norm)) return embeddedImages.get(norm);
      const leaf = norm.split('/').pop() || '';
      if (leaf && embeddedImages.has(leaf)) return embeddedImages.get(leaf);
      return raw;
    });
  }
}
