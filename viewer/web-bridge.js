// Browser-only track ingestion bridge for MV3 browser extensions (new-tab & in-page iframe embed).
// Never registered when running inside the QuickLook desktop WebView2 host.

export const BRIDGE_CHANNEL = 'trailviewer-bridge';
export const BRIDGE_VERSION = 1;
export const MAX_PAYLOAD_BYTES = 32 * 1024 * 1024;
export const MAX_LOCAL_PAYLOAD_BYTES = 128 * 1024 * 1024;
export const EMBED_ALLOWED_ORIGINS = new Set([
  'https://www.2bulu.com',
  'https://2bulu.com',
]);

const ALLOWED_FORMATS = new Set(['kml', 'kmz', 'gpx', 'geojson', 'tcx', 'fit']);

/**
 * Returns the active web bridge mode ('ext', 'embed', or 'local') or null when not in bridge mode.
 * @param {URLSearchParams | null | undefined} params
 * @returns {'ext' | 'embed' | 'local' | null}
 */
export function getWebBridgeMode(params) {
  const mode = String(params?.get('mode') || '').trim().toLowerCase();
  if (mode === 'ext' || mode === 'embed' || mode === 'local') return mode;
  return null;
}

function stripControlChars(text) {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    out += code < 0x20 || code === 0x7f ? ' ' : text[i];
  }
  return out;
}

/**
 * Sanitizes an incoming track filename and guarantees a valid track extension.
 * @param {string | null | undefined} raw
 * @param {string | null | undefined} [format]
 * @returns {string}
 */
export function sanitizeBridgeFileName(raw, format = 'kml') {
  const safeFormat = ALLOWED_FORMATS.has(String(format || '').toLowerCase())
    ? String(format).toLowerCase()
    : 'kml';
  const leaf = String(raw || '').split(/[\\/]/).pop() || '';
  const cleaned = stripControlChars(leaf)
    .replace(/[<>:"|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s+\.(kml|gpx|geojson|tcx|fit)$/i, '.$1')
    .trim();
  const base = cleaned || 'track';
  if (/\.(?:kml|kmz|gpx|geojson|tcx|fit)$/i.test(base)) return base;
  return `${base}.${safeFormat}`;
}

/**
 * Validates origin, source window, channel, and protocol version for an incoming bridge MessageEvent.
 * @param {any} event
 * @param {'ext' | 'embed' | 'local'} mode
 * @param {string} currentOrigin
 * @param {any} selfWindow
 * @param {any} parentWindow
 * @returns {boolean}
 */
export function isAllowedBridgeEvent(event, mode, currentOrigin, selfWindow, parentWindow) {
  const data = event?.data;
  if (!data || typeof data !== 'object') return false;
  if (data.channel !== BRIDGE_CHANNEL || data.version !== BRIDGE_VERSION) return false;
  if (mode === 'ext') {
    return Boolean(currentOrigin && event.origin === currentOrigin && event.source === selfWindow);
  }
  if (mode === 'local') {
    return Boolean(
      currentOrigin
      && currentOrigin !== 'null'
      && parentWindow
      && parentWindow !== selfWindow
      && event.source === parentWindow
      && event.origin === currentOrigin,
    );
  }
  if (mode === 'embed') {
    return Boolean(
      parentWindow
      && parentWindow !== selfWindow
      && event.source === parentWindow
      && EMBED_ALLOWED_ORIGINS.has(event.origin),
    );
  }
  return false;
}

/**
 * Notifies a same-origin parent shell (e.g., `/app/` or landing hero) to open newly dropped/picked local files.
 * @param {Array<{ name?: string, fileName?: string, bytes: Uint8Array }>} files
 * @param {any} [win]
 * @returns {boolean}
 */
export function notifyParentOpenLocalFiles(files, win = window) {
  const currentOrigin = String(win?.location?.origin || '');
  const parentWindow = win?.parent || null;
  if (!currentOrigin || currentOrigin === 'null' || !parentWindow || parentWindow === win) return false;
  if (!Array.isArray(files) || files.length === 0) return false;
  try {
    parentWindow.postMessage({
      channel: BRIDGE_CHANNEL,
      version: BRIDGE_VERSION,
      type: 'trailviewer:open-local',
      files,
    }, currentOrigin);
    return true;
  } catch {
    return false;
  }
}

/**
 * Returns true only when embedded inside the `/app/` web workbench shell (`?app=1`),
 * which listens for top-level image-sheet and external-app-launch bridge messages.
 * Embedded landing-page previews (`site/index.html`) do not set `app=1` and must use local fallbacks.
 * @param {any} [win]
 * @returns {boolean}
 */
function isAppShellFrame(win = window) {
  try {
    return new URLSearchParams(String(win?.location?.search || '')).get('app') === '1';
  } catch {
    return false;
  }
}

/**
 * Delegates rendering a Data URI long-press image save sheet to the same-origin `/app/` top-level shell
 * (improves native long-press save/forward reliability inside Android WeChat XWeb).
 * @param {{ dataUrl: string, fileName: string, saveHint: string, fallbackHint?: string, closeLabel: string }} payload
 * @param {any} [win]
 * @returns {boolean}
 */
export function notifyParentImageSheet(payload, win = window) {
  const currentOrigin = String(win?.location?.origin || '');
  const parentWindow = win?.parent || null;
  if (!isAppShellFrame(win)) return false;
  if (!currentOrigin || currentOrigin === 'null' || !parentWindow || parentWindow === win) return false;
  if (!payload || !payload.dataUrl) return false;
  try {
    parentWindow.postMessage({
      channel: BRIDGE_CHANNEL,
      version: BRIDGE_VERSION,
      type: 'trailviewer:open-image-sheet',
      ...payload,
    }, currentOrigin);
    return true;
  } catch {
    return false;
  }
}

/**
 * Delegates opening an external URL or mobile native app deep link to the same-origin `/app/` top-level shell
 * so mobile browsers do not block custom schemes or intents initiated from inside an iframe.
 * @param {{ url: string, nativeUrls?: string[] }} payload
 * @param {any} [win]
 * @returns {boolean}
 */
export function notifyParentOpenExternal(payload, win = window) {
  const currentOrigin = String(win?.location?.origin || '');
  const parentWindow = win?.parent || null;
  if (!isAppShellFrame(win)) return false;
  if (!currentOrigin || currentOrigin === 'null' || !parentWindow || parentWindow === win) return false;
  if (!payload || !payload.url) return false;
  try {
    parentWindow.postMessage({
      channel: BRIDGE_CHANNEL,
      version: BRIDGE_VERSION,
      type: 'trailviewer:open-external',
      url: payload.url,
      nativeUrls: Array.isArray(payload.nativeUrls) ? payload.nativeUrls : [],
    }, currentOrigin);
    return true;
  } catch {
    return false;
  }
}

/**
 * Persists an unsaved editor draft (serialized GPX XML) to the same-origin `/app/` workbench shell
 * so mobile users never lose edits when the browser tab is evicted in the background.
 * @param {{ fileName: string, sourceFormat?: string, xml: string, savedAt?: number, editCount?: number }} payload
 * @param {any} [win]
 * @returns {boolean}
 */
export function notifyParentDraftSave(payload, win = window) {
  const currentOrigin = String(win?.location?.origin || '');
  const parentWindow = win?.parent || null;
  if (!isAppShellFrame(win)) return false;
  if (!currentOrigin || currentOrigin === 'null' || !parentWindow || parentWindow === win) return false;
  if (!payload || typeof payload.xml !== 'string' || !payload.xml) return false;
  try {
    parentWindow.postMessage({
      channel: BRIDGE_CHANNEL,
      version: BRIDGE_VERSION,
      type: 'trailviewer:draft-save',
      fileName: String(payload.fileName || 'track.gpx'),
      sourceFormat: String(payload.sourceFormat || 'gpx'),
      xml: payload.xml,
      savedAt: Number(payload.savedAt) || Date.now(),
      editCount: Math.max(1, Number(payload.editCount) || 1),
    }, currentOrigin);
    return true;
  } catch {
    return false;
  }
}

/**
 * Clears any stored unsaved editor draft in the same-origin `/app/` workbench shell
 * (called after explicit save/export, reset/undo to clean, or discard on exit).
 * @param {any} [win]
 * @returns {boolean}
 */
export function notifyParentDraftClear(win = window) {
  const currentOrigin = String(win?.location?.origin || '');
  const parentWindow = win?.parent || null;
  if (!isAppShellFrame(win)) return false;
  if (!currentOrigin || currentOrigin === 'null' || !parentWindow || parentWindow === win) return false;
  try {
    parentWindow.postMessage({
      channel: BRIDGE_CHANNEL,
      version: BRIDGE_VERSION,
      type: 'trailviewer:draft-clear',
    }, currentOrigin);
    return true;
  } catch {
    return false;
  }
}

/**
 * Syncs the active viewer theme tone and system bar color to the same-origin `/app/` workbench shell
 * so full-screen mobile status bar and gesture navigation bar match the current map theme.
 * @param {{ dark: boolean, color: string }} payload
 * @param {any} [win]
 * @returns {boolean}
 */
export function notifyParentThemeSync(payload, win = window) {
  const currentOrigin = String(win?.location?.origin || '');
  const parentWindow = win?.parent || null;
  if (!isAppShellFrame(win)) return false;
  if (!currentOrigin || currentOrigin === 'null' || !parentWindow || parentWindow === win) return false;
  if (!payload || typeof payload.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(payload.color)) return false;
  try {
    parentWindow.postMessage({
      channel: BRIDGE_CHANNEL,
      version: BRIDGE_VERSION,
      type: 'trailviewer:theme-sync',
      dark: Boolean(payload.dark),
      color: payload.color,
    }, currentOrigin);
    return true;
  } catch {
    return false;
  }
}

/**
 * Listens for safe-area inset measurements forwarded from the same-origin `/app/` top-level shell.
 * Needed because Chromium/WebKit only populate `env(safe-area-inset-*)` on the primary main frame,
 * not inside child iframes.
 * @param {(insets: { top: number, right: number, bottom: number, left: number }) => void} handler
 * @param {any} [win]
 * @returns {() => void}
 */
export function registerParentSafeAreaHandler(handler, win = window) {
  const currentOrigin = String(win?.location?.origin || '');
  const parentWindow = win?.parent || null;
  if (!isAppShellFrame(win)) return () => {};
  if (!currentOrigin || currentOrigin === 'null' || !parentWindow || parentWindow === win || typeof handler !== 'function') {
    return () => {};
  }
  const clampInset = (v) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.min(160, Math.round(n)) : 0;
  };
  /** @param {any} event */
  const onMessage = (event) => {
    if (event.origin !== currentOrigin || event.source !== parentWindow) return;
    const data = event.data;
    if (!data || data.channel !== BRIDGE_CHANNEL || data.version !== BRIDGE_VERSION) return;
    if (data.type !== 'trailviewer:safe-area') return;
    try {
      handler({
        top: clampInset(data.top),
        right: clampInset(data.right),
        bottom: clampInset(data.bottom),
        left: clampInset(data.left),
      });
    } catch {
      // Ignore handler errors.
    }
  };
  win.addEventListener('message', onMessage);
  return () => win.removeEventListener('message', onMessage);
}

/**
 * Requests live safe-area inset measurements from the same-origin `/app/` top-level shell
 * once the viewer's listener is active, preventing startup race conditions.
 * @param {any} [win]
 * @returns {boolean}
 */
export function notifyParentRequestSafeArea(win = window) {
  const currentOrigin = String(win?.location?.origin || '');
  const parentWindow = win?.parent || null;
  if (!isAppShellFrame(win)) return false;
  if (!currentOrigin || currentOrigin === 'null' || !parentWindow || parentWindow === win) return false;
  try {
    parentWindow.postMessage({
      channel: BRIDGE_CHANNEL,
      version: BRIDGE_VERSION,
      type: 'trailviewer:safe-area-request',
    }, currentOrigin);
    return true;
  } catch {
    return false;
  }
}

/**
 * Returns true when running inside the native Android WebView wrapper (`?app=1&native=1`).
 * @param {any} [win]
 * @returns {boolean}
 */
export function isNativeAppShell(win = typeof window !== 'undefined' ? window : null) {
  try {
    const search = new URLSearchParams(String(win?.location?.search || ''));
    return search.get('app') === '1' && search.get('native') === '1';
  } catch {
    return false;
  }
}

/**
 * Delegates saving or sharing a binary file (Base64) to the native Android wrapper shell
 * (MediaStore Pictures/Downloads or Android FileProvider Share Sheet).
 * @param {{ action: 'save' | 'share', fileName: string, mimeType: string, base64: string }} payload
 * @param {any} [win]
 * @returns {boolean}
 */
export function notifyParentNativeFileAction(payload, win = window) {
  const currentOrigin = String(win?.location?.origin || '');
  const parentWindow = win?.parent || null;
  if (!isNativeAppShell(win)) return false;
  if (!currentOrigin || currentOrigin === 'null' || !parentWindow || parentWindow === win) return false;
  if (!payload || typeof payload.base64 !== 'string' || !payload.base64) return false;
  try {
    parentWindow.postMessage({
      channel: BRIDGE_CHANNEL,
      version: BRIDGE_VERSION,
      type: 'trailviewer:native-file',
      action: payload.action === 'share' ? 'share' : 'save',
      fileName: String(payload.fileName || 'track.gpx'),
      mimeType: String(payload.mimeType || 'application/octet-stream'),
      base64: payload.base64,
    }, currentOrigin);
    return true;
  } catch {
    return false;
  }
}

/**
 * Listens for mobile back-gesture requests from the same-origin parent shell (`/app/`),
 * letting the viewer close active overlays or show the dirty-editor exit guard before closing the workspace.
 * @param {() => boolean} handler Returns true if the back press was consumed inside the viewer.
 * @param {any} [win]
 * @returns {() => void}
 */
export function registerParentBackHandler(handler, win = window) {
  const currentOrigin = String(win?.location?.origin || '');
  const parentWindow = win?.parent || null;
  if (!currentOrigin || currentOrigin === 'null' || !parentWindow || parentWindow === win || typeof handler !== 'function') {
    return () => {};
  }
  /** @param {any} event */
  const onMessage = (event) => {
    if (event.origin !== currentOrigin || event.source !== parentWindow) return;
    const data = event.data;
    if (!data || data.channel !== BRIDGE_CHANNEL || data.version !== BRIDGE_VERSION) return;
    if (data.type !== 'trailviewer:back-request') return;
    let handled = false;
    try {
      handled = Boolean(handler());
    } catch {
      handled = false;
    }
    try {
      parentWindow.postMessage({
        channel: BRIDGE_CHANNEL,
        version: BRIDGE_VERSION,
        type: 'trailviewer:back-result',
        requestId: data.requestId || '',
        handled,
      }, currentOrigin);
    } catch {
      // Ignore postMessage failures when parent is unavailable.
    }
  };
  win.addEventListener('message', onMessage);
  return () => win.removeEventListener('message', onMessage);
}

/**
 * Normalizes optional cloud-share metadata attached to a `trailviewer:load` bridge message.
 * Privacy rule: if either `cloudShare.isPrivate` or `source.isPrivate` is truthy, the track
 * is strictly marked private (`eligible: false`) regardless of any other flag.
 * @param {any} rawCloudShare
 * @param {any} [rawSource]
 * @returns {{
 *   optedIn: boolean | null,
 *   isPrivate: boolean,
 *   eligible: boolean | null,
 *   reason: string,
 *   alreadyContributed: boolean,
 * }}
 */
export function normalizeBridgeCloudShare(rawCloudShare, rawSource = null) {
  const cs = rawCloudShare && typeof rawCloudShare === 'object' ? rawCloudShare : null;
  const src = rawSource && typeof rawSource === 'object' ? rawSource : null;
  const isPrivate = Boolean(cs?.isPrivate || src?.isPrivate);
  const optedIn = typeof cs?.optedIn === 'boolean' ? cs.optedIn : null;
  const rawEligible = typeof cs?.eligible === 'boolean'
    ? cs.eligible
    : (typeof src?.shareEligible === 'boolean' ? src.shareEligible : null);
  const eligible = isPrivate ? false : rawEligible;
  const rawReason = typeof cs?.reason === 'string' && cs.reason.trim()
    ? cs.reason.trim()
    : (typeof src?.shareReason === 'string' && src.shareReason.trim() ? src.shareReason.trim() : '');
  const reason = isPrivate ? (rawReason || 'private_track') : rawReason;
  const alreadyContributed = !isPrivate && Boolean(cs?.alreadyContributed);
  return { optedIn, isPrivate, eligible, reason, alreadyContributed };
}

/**
 * Announces readiness to the extension bridge and waits for a single validated `trailviewer:load` payload.
 * @param {{
 *   mode: 'ext' | 'embed' | 'local',
 *   timeoutMs?: number,
 *   win?: any,
 * }} opts
 * @returns {Promise<{
 *   bytes: Uint8Array,
 *   fileName: string,
 *   format: string,
 *   requestId: string,
 *   source: any,
 *   extraFiles: Array<{ name: string, bytes: Uint8Array }>,
 *   cloudShare: {
 *     optedIn: boolean | null,
 *     isPrivate: boolean,
 *     eligible: boolean | null,
 *     reason: string,
 *     alreadyContributed: boolean,
 *   },
 *   ack: (stats?: { points?: number, waypoints?: number }) => void,
 *   fail: (message: string) => void,
 *   notifyCloudShareChanged: (optedIn: boolean) => void,
 *   notifyCloudStatus: (info: { status: string, routeName?: string, reason?: string }) => void,
 *   onCloudShareSync: (handler: (optedIn: boolean) => void) => () => void,
 * }>}
 */
export function waitForWebBridgeTrack({ mode, timeoutMs = 10000, win = window }) {
  const currentOrigin = String(win?.location?.origin || '');
  const parentWindow = win?.parent || null;

  const postReady = (targetOrigin = null) => {
    const readyMessage = {
      channel: BRIDGE_CHANNEL,
      version: BRIDGE_VERSION,
      type: 'trailviewer:ready',
      mode,
    };
    try {
      if (mode === 'ext' && currentOrigin && currentOrigin !== 'null') {
        win.postMessage(readyMessage, currentOrigin);
      } else if (mode === 'local' && currentOrigin && currentOrigin !== 'null' && parentWindow && parentWindow !== win) {
        parentWindow.postMessage(readyMessage, currentOrigin);
      } else if (mode === 'embed' && parentWindow && parentWindow !== win) {
        parentWindow.postMessage(readyMessage, targetOrigin || '*');
      }
    } catch {
      // Ignore postMessage failures when parent/window is unavailable.
    }
  };

  return new Promise((resolve, reject) => {
    let settled = false;
    let timer = 0;

    const cleanup = () => {
      if (timer) {
        clearTimeout(timer);
        timer = 0;
      }
      win.removeEventListener('message', onMessage);
    };

    const reply = (targetWin, targetOrigin, payload) => {
      if (!targetWin || !targetOrigin || targetOrigin === 'null') return;
      try {
        targetWin.postMessage({
          channel: BRIDGE_CHANNEL,
          version: BRIDGE_VERSION,
          ...payload,
        }, targetOrigin);
      } catch {
        // Ignore reply transport failures.
      }
    };

    /** @param {any} event */
    function onMessage(event) {
      if (settled) return;
      if (!isAllowedBridgeEvent(event, mode, currentOrigin, win, parentWindow)) return;
      const data = event.data;
      if (data.type === 'trailviewer:ping') {
        postReady(mode === 'embed' ? event.origin : currentOrigin);
        return;
      }
      if (data.type !== 'trailviewer:load') return;

      const replyTarget = mode === 'ext' ? win : parentWindow;
      const replyOrigin = mode === 'ext' || mode === 'local' ? currentOrigin : event.origin;
      const requestId = typeof data.requestId === 'string' ? data.requestId : '';
      const maxBytes = mode === 'local' ? MAX_LOCAL_PAYLOAD_BYTES : MAX_PAYLOAD_BYTES;

      /** @type {Uint8Array | null} */
      let bytes = null;
      if (mode === 'local' && data.bytes instanceof Uint8Array) {
        bytes = data.bytes;
      } else if (mode === 'local' && data.bytes instanceof ArrayBuffer) {
        bytes = new Uint8Array(data.bytes);
      } else if (typeof data.content === 'string' && data.content.trim().length > 0) {
        bytes = new TextEncoder().encode(data.content);
      }

      if (!bytes || bytes.byteLength === 0) {
        reply(replyTarget, replyOrigin, {
          type: 'trailviewer:error',
          requestId,
          message: 'Empty track payload.',
        });
        return;
      }

      if (bytes.byteLength > maxBytes) {
        reply(replyTarget, replyOrigin, {
          type: 'trailviewer:error',
          requestId,
          message: 'Track payload exceeds size limit.',
        });
        return;
      }

      const format = ALLOWED_FORMATS.has(String(data.format || '').toLowerCase())
        ? String(data.format).toLowerCase()
        : 'kml';
      const fileName = sanitizeBridgeFileName(data.fileName, format);
      const source = data.source && typeof data.source === 'object' ? data.source : null;
      const cloudShare = normalizeBridgeCloudShare(data.cloudShare, source);
      /** @type {Array<{ name: string, bytes: Uint8Array }>} */
      const extraFiles = [];
      if (mode === 'local' && Array.isArray(data.extraFiles)) {
        for (const item of data.extraFiles) {
          if (!item || typeof item !== 'object') continue;
          const itemBytes = item.bytes instanceof Uint8Array
            ? item.bytes
            : (item.bytes instanceof ArrayBuffer ? new Uint8Array(item.bytes) : null);
          if (!itemBytes || itemBytes.byteLength === 0 || itemBytes.byteLength > MAX_LOCAL_PAYLOAD_BYTES) continue;
          extraFiles.push({
            name: sanitizeBridgeFileName(item.fileName || item.name, 'gpx'),
            bytes: itemBytes,
          });
        }
      }

      settled = true;
      cleanup();
      resolve({
        bytes,
        fileName,
        format,
        requestId,
        source,
        extraFiles,
        cloudShare,
        ack: (stats = {}) => {
          reply(replyTarget, replyOrigin, {
            type: 'trailviewer:ack',
            requestId,
            ok: true,
            stats: {
              points: Number(stats?.points) || 0,
              waypoints: Number(stats?.waypoints) || 0,
            },
          });
        },
        fail: (message) => {
          reply(replyTarget, replyOrigin, {
            type: 'trailviewer:error',
            requestId,
            message: String(message || 'Track parse failed'),
          });
        },
        notifyCloudShareChanged: (optedIn) => {
          reply(replyTarget, replyOrigin, {
            type: 'trailviewer:cloud-share-changed',
            optedIn: Boolean(optedIn),
          });
        },
        notifyCloudStatus: (info) => {
          if (!info || typeof info !== 'object') return;
          reply(replyTarget, replyOrigin, {
            type: 'trailviewer:cloud-status',
            status: String(info.status || ''),
            routeName: typeof info.routeName === 'string' ? info.routeName : '',
            reason: typeof info.reason === 'string' ? info.reason : '',
          });
        },
        onCloudShareSync: (handler) => {
          if (typeof handler !== 'function') return () => {};
          /** @param {any} syncEvent */
          const onSyncMessage = (syncEvent) => {
            if (!isAllowedBridgeEvent(syncEvent, mode, currentOrigin, win, parentWindow)) return;
            const syncData = syncEvent.data;
            if (syncData.type !== 'trailviewer:cloud-share') return;
            if (typeof syncData.optedIn !== 'boolean') return;
            handler(syncData.optedIn);
          };
          win.addEventListener('message', onSyncMessage);
          return () => {
            win.removeEventListener('message', onSyncMessage);
          };
        },
      });
    }

    win.addEventListener('message', onMessage);
    timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      const err = new Error('Timed out waiting for extension track payload.');
      /** @type {any} */ (err).code = 'timeout';
      reject(err);
    }, Math.max(500, Number(timeoutMs) || 10000));

    postReady();
  });
}
