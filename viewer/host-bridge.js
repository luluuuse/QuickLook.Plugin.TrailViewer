import { recordDiagnostic } from './diagnostics.js';
import { isInAppBrowser, shareTrackFileForBrowser } from './mobile-compat.js';

/** WebView2 message and clipboard bridge. Keeps host calls serialized and independent of viewer state. */
export function createHostBridge() {
  let clipboardSequence = 0;
  let probeSequence = 0;
  let importSequence = 0;
  let clipboardWriting = false;
  let queuedClipboardWrite = null;
  const pendingClipboard = new Map();
  const pendingOverlayClipboard = new Map();
  const pendingTrackSaves = new Map();
  const pendingNodeProbes = new Map();
  const pendingTrackImportLists = new Map();
  const pendingTrackImports = new Map();
  const pendingTrackRenames = new Map();
  let renameSequence = 0;
  /** @type {{ resolve: (path: string) => void, reject: (err: Error) => void, timer: ReturnType<typeof setTimeout> } | null} */
  let pendingOverlayExport = null;

  function awaitOverlayExport(timeoutMs = 20000) {
    if (pendingOverlayExport) {
      clearTimeout(pendingOverlayExport.timer);
      pendingOverlayExport.reject(new Error('superseded by another export'));
      pendingOverlayExport = null;
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pendingOverlayExport = null;
        reject(new Error('export timed out'));
      }, timeoutMs);
      pendingOverlayExport = { resolve, reject, timer };
    });
  }

  function settleOverlayExport(ok, detail) {
    if (!pendingOverlayExport) return false;
    const pending = pendingOverlayExport;
    pendingOverlayExport = null;
    clearTimeout(pending.timer);
    if (ok) pending.resolve(detail);
    else pending.reject(new Error(detail || 'export failed'));
    return true;
  }
  const hasHost = Boolean(
    window.chrome?.webview?.postMessage && window.chrome.webview.addEventListener,
  );
  let destroyed = false;
  /** @type {((event: any) => void) | null} */
  let activeMessageListener = null;
  /** @type {((event: any) => void) | null} */
  let earlyBufferListener = null;
  /** @type {any[]} */
  const earlyMessageQueue = [];
  const MAX_EARLY_MESSAGES = 64;
  /** @type {Array<() => void>} */
  const teardownCallbacks = [];

  function post(message) {
    if (destroyed) return false;
    try {
      const target = window.chrome?.webview;
      if (!target?.postMessage) return false;
      target.postMessage(message);
      return true;
    } catch (err) {
      recordDiagnostic('protocol', 'post-message-failed', {
        error: err instanceof Error ? err.message : String(err),
      });
      return false;
    }
  }

  /**
   * Parses a required integer wire field strictly so empty strings ("") never coerce to 0.
   * @param {string | undefined} raw
   */
  function parseStrictInt(raw) {
    if (typeof raw !== 'string') return NaN;
    const trimmed = raw.trim();
    if (!/^-?\d+$/.test(trimmed)) return NaN;
    const num = Number(trimmed);
    return Number.isSafeInteger(num) ? num : NaN;
  }

  function decodeMessage(value) {
    try {
      return decodeURIComponent(value || '');
    } catch {
      return value || '';
    }
  }

  function clipboardResult(id, ok, detail = '') {
    const pending = pendingClipboard.get(id);
    if (!pending) return;
    pendingClipboard.delete(id);
    clearTimeout(pending.timer);
    if (ok) pending.resolve();
    else pending.reject(new Error(decodeMessage(detail) || 'clipboard write failed'));
  }

  function overlayClipboardResult(id, ok) {
    const pending = pendingOverlayClipboard.get(id);
    if (!pending) return;
    pendingOverlayClipboard.delete(id);
    clearTimeout(pending.timer);
    pending.resolve(Boolean(ok));
  }

  function waitOverlayClipboard(id, timeoutMs = 800) {
    if (!hasHost || !id) return Promise.resolve(false);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        pendingOverlayClipboard.delete(id);
        resolve(false);
      }, timeoutMs);
      pendingOverlayClipboard.set(id, { resolve, timer });
    });
  }

  function writeHostClipboard(text) {
    const id = `${Date.now().toString(36)}-${(clipboardSequence += 1).toString(36)}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pendingClipboard.delete(id);
        reject(new Error('the clipboard did not respond'));
      }, 4000);
      pendingClipboard.set(id, { resolve, reject, timer });
      if (!post(`clipboard\t${id}\t${encodeURIComponent(text)}`)) {
        clearTimeout(timer);
        pendingClipboard.delete(id);
        reject(new Error('host bridge is unavailable'));
      }
    });
  }

  async function drainClipboard() {
    try {
      while (queuedClipboardWrite) {
        const current = queuedClipboardWrite;
        queuedClipboardWrite = null;
        try {
          await writeHostClipboard(current.text);
          current.resolve();
        } catch (error) {
          current.reject(error);
        }
      }
    } finally {
      clipboardWriting = false;
    }
  }

  async function copyText(text) {
    if (!hasHost) {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard access is unavailable');
      await navigator.clipboard.writeText(text);
      return;
    }
    if (text.length > 32000) throw new Error('the copied text is too large');

    if (queuedClipboardWrite) {
      queuedClipboardWrite.text = text;
      return queuedClipboardWrite.promise;
    }

    let resolve;
    let reject;
    const write = { text, resolve, reject };
    write.promise = new Promise((accept, decline) => {
      resolve = accept;
      reject = decline;
    });
    write.resolve = resolve;
    write.reject = reject;
    queuedClipboardWrite = write;
    if (!clipboardWriting) {
      clipboardWriting = true;
      drainClipboard();
    }
    return write.promise;
  }

  function persistCustomSources(entries) {
    if (hasHost) post(`custom-sources\t${JSON.stringify(entries)}`);
  }

  function setEditorState(active) {
    if (hasHost) post(`editor-state\t${active ? '1' : '0'}`);
  }

  function setEditorDirty(dirty) {
    if (hasHost) post(`editor-dirty\t${dirty ? '1' : '0'}`);
  }

  function setPlaybackState(active) {
    if (hasHost) post(`playback-state\t${active ? '1' : '0'}`);
  }

  function trackSaveResult(id, statusCode, path = '', detail = '') {
    const pending = pendingTrackSaves.get(id);
    if (!pending) return;
    pendingTrackSaves.delete(id);
    clearTimeout(pending.timer);
    if (statusCode === 0) {
      const decodedDetail = decodeMessage(detail);
      pending.resolve({
        ok: true,
        cancelled: false,
        path: decodeMessage(path),
        detail: decodedDetail,
        overwrote: decodedDetail === 'overwrote',
      });
    } else if (statusCode === 2) {
      pending.resolve({ ok: false, cancelled: true, path: '', detail: '' });
    } else if (statusCode === 3) {
      pending.resolve({
        ok: false,
        cancelled: false,
        resubmit: true,
        path: decodeMessage(path),
        format: decodeMessage(detail),
        detail: '',
      });
    } else {
      pending.resolve({ ok: false, cancelled: false, path: '', detail: decodeMessage(detail) });
    }
  }

  function trackSaveProgress(id, completed = 0, total = 0, failed = 0) {
    const pending = pendingTrackSaves.get(id);
    if (!pending || typeof pending.onProgress !== 'function') return;
    pending.onProgress({
      completed: Math.max(0, Number(completed) || 0),
      total: Math.max(0, Number(total) || 0),
      failed: Math.max(0, Number(failed) || 0),
    });
  }

  /**
   * Builds a Blob for a serialized track payload.
   * @param {string} text
   * @param {string} format
   * @returns {Blob}
   */
  function buildTrackBlob(text, format) {
    const mimeByFormat = {
      gpx: 'application/gpx+xml;charset=utf-8',
      kml: 'application/vnd.google-earth.kml+xml;charset=utf-8',
      geojson: 'application/geo+json;charset=utf-8',
      tcx: 'application/vnd.garmin.tcx+xml;charset=utf-8',
      csv: 'text/csv;charset=utf-8',
    };
    return new Blob([text], { type: mimeByFormat[format] || 'application/octet-stream' });
  }

  /**
   * Triggers a standalone browser file download when no desktop host is attached.
   * @param {string} outName
   * @param {string} text
   * @param {string} format
   * @returns {boolean}
   */
  function triggerBrowserDownload(outName, text, format) {
    if (typeof document === 'undefined'
      || typeof Blob === 'undefined'
      || typeof URL === 'undefined'
      || typeof URL.createObjectURL !== 'function') {
      return false;
    }
    const blob = buildTrackBlob(text, format);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = outName || 'track.gpx';
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body?.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return true;
  }

  /**
   * Sends a serialized track payload in chunks to the host for saving.
   * @param {{ id: string, fileName: string, xml?: string, content?: string, format?: string, overwrite?: boolean, share?: boolean, packRemoteImages?: boolean, onProgress?: ((info: { completed: number, total: number, failed: number }) => void) | null }} opts
   */
  function saveTrackGpx({
    id,
    fileName,
    xml = '',
    content,
    format = 'gpx',
    overwrite = false,
    share = false,
    packRemoteImages = false,
    onProgress = null,
  }) {
    const safeFormat = String(format || 'gpx').toLowerCase();
    const text = content ?? xml ?? '';
    if (!hasHost) {
      if (share && typeof Blob !== 'undefined') {
        const blob = buildTrackBlob(text, safeFormat);
        return shareTrackFileForBrowser(blob, fileName || 'track.gpx', fileName || 'track.gpx').then((mode) => {
          if (mode === 'shared') {
            return { ok: true, cancelled: false, overwrote: false, path: fileName, detail: '' };
          }
          if (mode === 'cancelled') {
            return { ok: false, cancelled: true, overwrote: false, path: '', detail: '' };
          }
          const downloaded = triggerBrowserDownload(fileName, text, safeFormat);
          const res = {
            ok: downloaded,
            cancelled: false,
            overwrote: false,
            path: downloaded ? fileName : '',
            detail: downloaded ? '' : 'download unavailable',
          };
          if (downloaded && isInAppBrowser()) res.inAppBrowserWarn = true;
          return res;
        });
      }
      const downloaded = triggerBrowserDownload(fileName, text, safeFormat);
      const res = {
        ok: true,
        cancelled: false,
        path: fileName,
        detail: downloaded ? 'browser-download' : 'browser-preview',
      };
      if (isInAppBrowser()) res.inAppBrowserWarn = true;
      return Promise.resolve(res);
    }
    const effectiveOverwrite = (safeFormat === 'gpx' || safeFormat === 'kml' || safeFormat === 'kmz')
      && Boolean(overwrite);
    const effectivePackRemote = safeFormat === 'kmz' && Boolean(packRemoteImages);
    const bytes = new TextEncoder().encode(text);
    let binary = '';
    const sliceSize = 0x8000;
    for (let i = 0; i < bytes.length; i += sliceSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + sliceSize));
    }
    const base64 = btoa(binary);
    const chunkSize = 196608;
    const totalChunks = Math.max(1, Math.ceil(base64.length / chunkSize));

    return new Promise((resolve) => {
      const existing = pendingTrackSaves.get(id);
      if (existing) {
        clearTimeout(existing.timer);
        pendingTrackSaves.delete(id);
        existing.resolve({ ok: false, cancelled: true, path: '', detail: 'superseded' });
      }
      const timer = setTimeout(() => {
        pendingTrackSaves.delete(id);
        resolve({ ok: false, cancelled: false, path: '', detail: 'save timed out' });
      }, effectivePackRemote ? 600000 : (effectiveOverwrite ? 30000 : 300000));
      pendingTrackSaves.set(id, { resolve, timer, onProgress });
      let ok = post(
        `trackbegin\t${id}\t${totalChunks}\t${effectiveOverwrite ? '1' : '0'}`
        + `\t${encodeURIComponent(fileName)}\t${safeFormat}\t${effectivePackRemote ? '1' : '0'}`,
      );
      for (let i = 0; ok && i < totalChunks; i += 1) {
        const chunk = base64.slice(i * chunkSize, (i + 1) * chunkSize);
        ok = post(`trackchunk\t${id}\t${i}\t${chunk}`);
      }
      if (ok) ok = post(`trackdone\t${id}`);
      if (!ok) {
        clearTimeout(timer);
        pendingTrackSaves.delete(id);
        resolve({ ok: false, cancelled: false, path: '', detail: 'host bridge is unavailable' });
      }
    });
  }

  function nodeProbeResult(id, ok, ms = 0, reason = '') {
    const pending = pendingNodeProbes.get(id);
    if (!pending) return;
    pendingNodeProbes.delete(id);
    clearTimeout(pending.timer);
    pending.resolve({
      ok: Boolean(ok),
      ms: Math.max(0, Math.round(Number(ms) || 0)),
      reason: decodeMessage(reason) || (ok ? 'ok' : 'error'),
    });
  }

  function probeNode(url, timeoutMs = 10000) {
    if (!hasHost) return Promise.resolve(null);
    const id = `${Date.now().toString(36)}-${(probeSequence += 1).toString(36)}`;
    const boundedTimeout = Math.max(1000, Math.min(30000, Math.round(Number(timeoutMs) || 10000)));
    return new Promise((resolve) => {
      const started = performance.now();
      const timer = setTimeout(() => {
        pendingNodeProbes.delete(id);
        resolve({
          ok: false,
          ms: Math.max(1, Math.round(performance.now() - started)),
          reason: 'timeout',
        });
      }, boundedTimeout + 2000);
      pendingNodeProbes.set(id, { resolve, timer });
      if (!post(`probe-node\t${id}\t${boundedTimeout}\t${encodeURIComponent(url)}`)) {
        clearTimeout(timer);
        pendingNodeProbes.delete(id);
        resolve({ ok: false, ms: 0, reason: 'host-unavailable' });
      }
    });
  }

  function decodeBase64Utf8(base64) {
    if (!base64) return '';
    const bytes = decodeBase64Bytes(base64);
    return bytes.length > 0 ? new TextDecoder('utf-8').decode(bytes) : '';
  }

  function trackImportListResult(id, encodedJson = '') {
    const pending = pendingTrackImportLists.get(id);
    if (!pending) return;
    pendingTrackImportLists.delete(id);
    clearTimeout(pending.timer);
    try {
      const parsed = JSON.parse(decodeBase64Utf8(encodedJson) || '[]');
      pending.resolve(Array.isArray(parsed) ? parsed : []);
    } catch {
      pending.resolve([]);
    }
  }

  function listSiblingTracks() {
    if (!hasHost) return Promise.resolve([]);
    const id = `${Date.now().toString(36)}-${(importSequence += 1).toString(36)}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        pendingTrackImportLists.delete(id);
        resolve([]);
      }, 5000);
      pendingTrackImportLists.set(id, { resolve, timer });
      if (!post(`track-import-list\t${id}`)) {
        clearTimeout(timer);
        pendingTrackImportLists.delete(id);
        resolve([]);
      }
    });
  }

  function decodeBase64Bytes(base64) {
    if (!base64) return new Uint8Array(0);
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  const MAX_IMPORT_CHUNKS = 4096;

  function refreshImportTimeout(id, pending) {
    if (!pending || !pending.timeoutMs) return;
    clearTimeout(pending.timer);
    pending.timer = setTimeout(() => {
      pendingTrackImports.delete(id);
      pending.resolve({ ok: false, cancelled: false, name: '', text: '', detail: 'import timed out' });
    }, pending.timeoutMs);
  }

  function trackImportChunk(id, index, total, chunk = '') {
    const pending = pendingTrackImports.get(id);
    if (!pending) return;
    refreshImportTimeout(id, pending);
    if (!Number.isInteger(index) || index < 0 || index >= MAX_IMPORT_CHUNKS) return;
    if (!Number.isInteger(total) || total < 1 || total > MAX_IMPORT_CHUNKS) return;
    if (!pending.chunks) {
      pending.chunks = new Array(Math.max(total, index + 1));
    } else if (total > pending.chunks.length || index >= pending.chunks.length) {
      // Dynamically grow when KMZ ZIP header under-reports uncompressed length.
      pending.chunks.length = Math.min(MAX_IMPORT_CHUNKS, Math.max(total, index + 1));
    }
    if (index < pending.chunks.length) {
      pending.chunks[index] = chunk;
    }
  }

  function trackImportItem(id, index, total, statusCode, encodedName = '', encodedSourceId = '', encodedDetail = '') {
    const pending = pendingTrackImports.get(id);
    if (!pending) return;
    refreshImportTimeout(id, pending);
    const chunks = pending.chunks;
    pending.chunks = null;
    const name = decodeMessage(encodedName);
    const sourceId = decodeMessage(encodedSourceId);
    let item;
    if (statusCode === 0) {
      try {
        if (!chunks || chunks.length === 0) {
          throw new Error('missing chunks');
        }
        for (let i = 0; i < chunks.length; i += 1) {
          if (typeof chunks[i] !== 'string') {
            throw new Error(`missing chunk ${i}`);
          }
        }
        const bytes = decodeBase64Bytes(chunks.join(''));
        item = { ok: true, index, total, name, sourceId, bytes, detail: '' };
      } catch {
        item = { ok: false, index, total, name, sourceId, bytes: null, detail: 'decode failed' };
      }
    } else {
      item = { ok: false, index, total, name, sourceId, bytes: null, detail: decodeMessage(encodedDetail) };
    }
    if (typeof pending.onItem === 'function') {
      try {
        pending.onItem(item);
      } catch {
        // Ignore consumer callback errors so subsequent streamed items still deliver.
      }
    } else {
      if (!pending.items) pending.items = [];
      pending.items.push(item);
    }
  }

  function trackImportResult(id, statusCode, encodedName = '', encodedDetail = '') {
    const pending = pendingTrackImports.get(id);
    if (!pending) return;
    pendingTrackImports.delete(id);
    clearTimeout(pending.timer);
    if (statusCode === 0) {
      try {
        const decodedName = decodeMessage(encodedName);
        if (decodedName === '__stream__') {
          pending.resolve({
            ok: true,
            cancelled: false,
            name: decodedName,
            text: '',
            items: pending.items || [],
            detail: '',
          });
          return;
        }
        const chunks = pending.chunks;
        if (chunks) {
          for (let i = 0; i < chunks.length; i += 1) {
            if (typeof chunks[i] !== 'string') {
              throw new Error(`missing chunk ${i}`);
            }
          }
        }
        const joined = (chunks || []).join('');
        let bytes = null;
        let text = '';
        if (decodedName === '__multi__') {
          text = joined;
        } else {
          bytes = decodeBase64Bytes(joined);
          text = bytes.length > 0 ? new TextDecoder('utf-8').decode(bytes) : '';
        }
        const payload = {
          ok: true,
          cancelled: false,
          name: decodedName,
          text,
          detail: '',
        };
        if (pending.mode === 'compare' && bytes) payload.bytes = bytes;
        pending.resolve(payload);
      } catch {
        pending.resolve({
          ok: false,
          cancelled: false,
          name: decodeMessage(encodedName),
          text: '',
          detail: 'decode failed',
        });
      }
    } else if (statusCode === 2) {
      pending.resolve({ ok: false, cancelled: true, name: '', text: '', detail: '' });
    } else {
      pending.resolve({
        ok: false,
        cancelled: false,
        name: decodeMessage(encodedName),
        text: '',
        detail: decodeMessage(encodedDetail),
      });
    }
  }

  function importExternalTrack({ mode = 'dialog', name = '', onItem = null } = {}) {
    if (!hasHost) return Promise.resolve(null);
    const id = `${Date.now().toString(36)}-${(importSequence += 1).toString(36)}`;
    const timeoutMs = (mode === 'dialog' || mode === 'compare' || mode === 'recap') ? 300000 : 15000;
    return new Promise((resolve) => {
      const pending = { resolve, timer: null, timeoutMs, mode, onItem };
      pendingTrackImports.set(id, pending);
      refreshImportTimeout(id, pending);
      if (!post(`track-import-read\t${id}\t${mode}\t${encodeURIComponent(name || '')}`)) {
        if (pending.timer !== null) clearTimeout(pending.timer);
        pendingTrackImports.delete(id);
        resolve({ ok: false, cancelled: false, name: '', text: '', detail: 'host bridge is unavailable' });
      }
    });
  }

  function checkUpdate(force = false) {
    if (!hasHost) return false;
    post(`update-check\t${force ? '1' : '0'}`);
    return true;
  }

  function downloadUpdate(assetUrl, assetName) {
    if (!hasHost || !assetUrl) return false;
    post(`update-download\t${encodeURIComponent(assetUrl)}\t${encodeURIComponent(assetName || '')}`);
    return true;
  }

  function ignoreUpdate(version) {
    if (!hasHost || !version) return false;
    post(`update-ignore\t${encodeURIComponent(version)}`);
    return true;
  }

  function openUpdateRelease(url) {
    if (!hasHost) return false;
    post(`update-open\t${encodeURIComponent(url || '')}`);
    return true;
  }

  function bufferEarlyMessages() {
    if (!hasHost || destroyed || activeMessageListener || earlyBufferListener) return;
    earlyBufferListener = (event) => {
      if (earlyMessageQueue.length >= MAX_EARLY_MESSAGES) earlyMessageQueue.shift();
      earlyMessageQueue.push(event);
    };
    window.chrome?.webview?.addEventListener('message', earlyBufferListener);
  }

  function installViewerMessages(api, clipboardResultHandler) {
    if (destroyed) return;
    const webview = /** @type {any} */ (window.chrome?.webview);
    if (earlyBufferListener) {
      webview?.removeEventListener?.('message', earlyBufferListener);
      earlyBufferListener = null;
    }
    if (activeMessageListener) {
      webview?.removeEventListener?.('message', activeMessageListener);
      activeMessageListener = null;
    }
    const handleEvent = (event) => {
      if (destroyed) return;
      if (typeof event?.data !== 'string') {
        recordDiagnostic('protocol', 'non-string-host-message', { type: typeof event?.data });
        return;
      }
      const parts = event.data.split('\t');
      if (parts[0] === 'clipboardResult') {
        clipboardResultHandler(parts[1], parts[2] === '1', parts[3]);
      } else if (parts[0] === 'attachmentResult') {
        api.attachments.result(
          parts[1],
          parseStrictInt(parts[2]),
          parts[3] === '1',
          decodeMessage(parts[4]),
          decodeMessage(parts[5]),
        );
      } else if (parts[0] === 'attachmentResume') {
        api.attachmentResume(parts[1], parts[2], decodeMessage(parts[3]));
      } else if (parts[0] === 'overlayExported') {
        const exportedPath = decodeMessage(parts[1]);
        if (!settleOverlayExport(true, exportedPath)) {
          api.exported?.(exportedPath);
        }
      } else if (parts[0] === 'overlayFailed') {
        const errDetail = decodeMessage(parts[1]);
        if (!settleOverlayExport(false, errDetail)) {
          api.exportFailed?.(errDetail);
        }
      } else if (parts[0] === 'overlayClipboardResult') {
        overlayClipboardResult(parts[1], parts[2] === '1');
      } else if (parts[0] === 'pressKey') {
        api.pressKey?.(decodeMessage(parts[1]));
      } else if (parts[0] === 'hostAction') {
        api.hostAction?.(decodeMessage(parts[1]));
      } else if (parts[0] === 'tileCacheStats') {
        const bytes = parseStrictInt(parts[1]);
        const count = parseStrictInt(parts[2]);
        if (Number.isFinite(bytes) && Number.isFinite(count)) api.tileCacheStats?.(bytes, count);
      } else if (parts[0] === 'tileCacheCleared') {
        const bytes = parseStrictInt(parts[1]);
        const count = parseStrictInt(parts[2]);
        if (Number.isFinite(bytes) && Number.isFinite(count)) api.tileCacheCleared?.(bytes, count);
      } else if (parts[0] === 'trackSaveResult') {
        trackSaveResult(parts[1], parseStrictInt(parts[2]), parts[3], parts[4]);
      } else if (parts[0] === 'trackSaveProgress') {
        trackSaveProgress(parts[1], parseStrictInt(parts[2]), parseStrictInt(parts[3]), parseStrictInt(parts[4]));
      } else if (parts[0] === 'hostReveal') {
        api.revealViewer?.();
      } else if (parts[0] === 'nodeProbeResult') {
        nodeProbeResult(parts[1], parts[2] === '1', parseStrictInt(parts[3]), parts[4]);
      } else if (parts[0] === 'trackImportList') {
        trackImportListResult(parts[1], parts[2]);
      } else if (parts[0] === 'trackImportChunk') {
        trackImportChunk(parts[1], parseStrictInt(parts[2]), parseStrictInt(parts[3]), parts[4]);
      } else if (parts[0] === 'trackImportItem') {
        trackImportItem(
          parts[1],
          parseStrictInt(parts[2]),
          parseStrictInt(parts[3]),
          parseStrictInt(parts[4]),
          parts[5],
          parts[6],
          parts[7],
        );
      } else if (parts[0] === 'trackImportResult') {
        trackImportResult(parts[1], parseStrictInt(parts[2]), parts[3], parts[4]);
      } else if (parts[0] === 'updateStatus') {
        let parsed = null;
        try {
          const text = decodeBase64Utf8(parts[1] || '');
          parsed = text ? JSON.parse(text) : null;
        } catch (err) {
          recordDiagnostic('protocol', 'malformed-update-status', {
            error: err instanceof Error ? err.message : String(err),
          });
          parsed = null;
        }
        if (parsed) api.updateStatus?.(parsed);
      } else if (parts[0] === 'updateProgress') {
        const done = parseStrictInt(parts[1]);
        const total = parseStrictInt(parts[2]);
        if (Number.isFinite(done) && Number.isFinite(total)) api.updateProgress?.(done, total);
      } else if (parts[0] === 'updateDownloadResult') {
        api.updateDownloadResult?.(parts[1] === '1', decodeMessage(parts[2]));
      } else if (parts[0] === 'recapPeaksData') {
        let parsed = null;
        try {
          const bytes = decodeBase64Bytes(parts[1] || '');
          const text = bytes.length > 0 ? new TextDecoder('utf-8').decode(bytes) : '';
          parsed = text ? JSON.parse(text) : null;
        } catch {
          parsed = null;
        }
        window.__TRAILVIEWER_RECAP_PEAKS__ = parsed;
        window.dispatchEvent?.(new CustomEvent('trailviewer-recap-peaks', { detail: parsed }));
      } else if (parts[0] === 'trackRenameResult') {
        let parsed = null;
        try {
          const bytes = decodeBase64Bytes(parts[1] || '');
          const text = bytes.length > 0 ? new TextDecoder('utf-8').decode(bytes) : '';
          parsed = text ? JSON.parse(text) : null;
        } catch {
          parsed = null;
        }
        if (parsed?.id) {
          const pending = pendingTrackRenames.get(parsed.id);
          if (pending) {
            pendingTrackRenames.delete(parsed.id);
            clearTimeout(pending.timer);
            pending.resolve(Array.isArray(parsed.results) ? parsed.results : []);
          }
        }
      } else {
        recordDiagnostic('protocol', 'unknown-host-message', {
          prefix: parts[0] || '',
          partCount: parts.length,
        });
      }
    };
    activeMessageListener = handleEvent;
    webview?.addEventListener('message', handleEvent);
    if (earlyMessageQueue.length > 0) {
      const queued = earlyMessageQueue.splice(0, earlyMessageQueue.length);
      for (const ev of queued) handleEvent(ev);
    }
  }

  let syncTextInputFn = () => {};

  function installTextInputReporting(isTextField) {
    let reported = null;
    let composingReported = false;
    /** @type {any} */
    let activeTextField = null;
    let observer = null;
    let syncQueued = false;
    const stopObserving = () => {
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      syncQueued = false;
    };
    const startObserving = () => {
      if (observer || typeof MutationObserver !== 'function') return;
      const root = document.body || document.documentElement;
      if (!root) return;
      observer = new MutationObserver(() => {
        if (syncQueued || reported !== true) return;
        syncQueued = true;
        queueMicrotask(() => {
          syncQueued = false;
          if (reported === true) syncTextInputFn();
        });
      });
      observer.observe(root, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['hidden', 'style', 'class', 'disabled'],
      });
    };
    const report = (active) => {
      if (active === reported) return;
      reported = active;
      if (active) startObserving();
      else stopObserving();
      post(`text-input\t${active ? '1' : '0'}`);
    };
    const reportComposing = (active) => {
      if (active === composingReported) return;
      composingReported = active;
      post(`text-composing\t${active ? '1' : '0'}`);
    };
    const isVisibleConnectedTextField = (node) => {
      if (!node || !isTextField(node)) return false;
      if (node.isConnected === false || node.disabled) return false;
      if (typeof node.closest === 'function' && node.closest('[hidden]')) return false;
      if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
        try {
          const style = window.getComputedStyle(node);
          if (style && (style.display === 'none' || style.visibility === 'hidden')) return false;
        } catch {
          // Ignore detached or non-Element nodes in test stubs.
        }
      }
      return true;
    };
    syncTextInputFn = () => {
      const current = document.activeElement;
      const active = isVisibleConnectedTextField(current);
      if (!active) {
        activeTextField = null;
        reportComposing(false);
      } else if (current !== activeTextField) {
        activeTextField = current;
        reportComposing(false);
      }
      report(active);
    };
    const onFocusIn = (event) => {
      const target = event?.target || null;
      const active = isVisibleConnectedTextField(target);
      if (!active) {
        activeTextField = null;
        reportComposing(false);
        report(false);
        return;
      }
      if (target !== activeTextField) {
        activeTextField = target;
        reportComposing(false);
      }
      report(true);
    };
    const onFocusOut = (event) => {
      const related = event?.relatedTarget || null;
      if (related !== event?.target) {
        reportComposing(false);
      }
      if (!isVisibleConnectedTextField(related)) {
        activeTextField = null;
        reportComposing(false);
        report(false);
      } else {
        activeTextField = related;
      }
    };
    const onWindowBlur = () => {
      activeTextField = null;
      reportComposing(false);
      report(false);
    };
    const onCompositionStart = (event) => {
      if (isVisibleConnectedTextField(event.target)) {
        activeTextField = event.target;
        report(true);
        reportComposing(true);
      }
    };
    const onCompositionEnd = (event) => {
      if (event?.target && activeTextField && event.target !== activeTextField) return;
      reportComposing(false);
    };
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    window.addEventListener?.('blur', onWindowBlur);
    document.addEventListener('compositionstart', onCompositionStart);
    document.addEventListener('compositionend', onCompositionEnd);
    teardownCallbacks.push(() => {
      stopObserving();
      document.removeEventListener?.('focusin', onFocusIn);
      document.removeEventListener?.('focusout', onFocusOut);
      window.removeEventListener?.('blur', onWindowBlur);
      document.removeEventListener?.('compositionstart', onCompositionStart);
      document.removeEventListener?.('compositionend', onCompositionEnd);
    });
  }

  function syncTextInput() {
    syncTextInputFn();
  }

  function renameTracks(items) {
    if (!hasHost || !Array.isArray(items) || items.length === 0) {
      return Promise.resolve([]);
    }
    const id = `${Date.now().toString(36)}-${(renameSequence += 1).toString(36)}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pendingTrackRenames.delete(id);
        reject(new Error('rename timed out'));
      }, 15000);
      pendingTrackRenames.set(id, { resolve, reject, timer });
      if (!post(`rename-tracks\t${JSON.stringify({ id, items })}`)) {
        clearTimeout(timer);
        pendingTrackRenames.delete(id);
        reject(new Error('host bridge is unavailable'));
      }
    });
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    const webview = /** @type {any} */ (window.chrome?.webview);
    if (earlyBufferListener) {
      webview?.removeEventListener?.('message', earlyBufferListener);
      earlyBufferListener = null;
    }
    if (activeMessageListener) {
      webview?.removeEventListener?.('message', activeMessageListener);
      activeMessageListener = null;
    }
    earlyMessageQueue.length = 0;
    while (teardownCallbacks.length > 0) {
      try { teardownCallbacks.pop()?.(); } catch { /* ignore */ }
    }
    if (queuedClipboardWrite) {
      const q = queuedClipboardWrite;
      queuedClipboardWrite = null;
      q.reject(new Error('viewer closing'));
    }
    for (const p of pendingClipboard.values()) {
      clearTimeout(p.timer);
      p.reject(new Error('viewer closing'));
    }
    pendingClipboard.clear();
    for (const p of pendingOverlayClipboard.values()) {
      clearTimeout(p.timer);
      p.resolve(false);
    }
    pendingOverlayClipboard.clear();
    if (pendingOverlayExport) {
      const p = pendingOverlayExport;
      pendingOverlayExport = null;
      clearTimeout(p.timer);
      p.reject(new Error('viewer closing'));
    }
    for (const p of pendingTrackSaves.values()) {
      clearTimeout(p.timer);
      p.resolve({ ok: false, cancelled: true, path: '', detail: 'viewer closing' });
    }
    pendingTrackSaves.clear();
    for (const p of pendingNodeProbes.values()) {
      clearTimeout(p.timer);
      p.resolve({ ok: false, ms: 0, reason: 'closed' });
    }
    pendingNodeProbes.clear();
    for (const p of pendingTrackImportLists.values()) {
      clearTimeout(p.timer);
      p.resolve([]);
    }
    pendingTrackImportLists.clear();
    for (const p of pendingTrackImports.values()) {
      clearTimeout(p.timer);
      p.resolve({ ok: false, cancelled: true, name: '', text: '', detail: 'viewer closing' });
    }
    pendingTrackImports.clear();
    for (const p of pendingTrackRenames.values()) {
      clearTimeout(p.timer);
      p.reject(new Error('viewer closing'));
    }
    pendingTrackRenames.clear();
  }

  return {
    hasHost,
    post,
    decodeMessage,
    copyText,
    clipboardResult,
    waitOverlayClipboard,
    awaitOverlayExport,
    syncTextInput,
    persistCustomSources,
    setEditorState,
    setEditorDirty,
    setPlaybackState,
    saveTrackGpx,
    probeNode,
    listSiblingTracks,
    importExternalTrack,
    renameTracks,
    checkUpdate,
    downloadUpdate,
    ignoreUpdate,
    openUpdateRelease,
    bufferEarlyMessages,
    installViewerMessages,
    installTextInputReporting,
    destroy,
  };
}
