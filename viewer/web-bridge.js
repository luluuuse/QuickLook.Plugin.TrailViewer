// Browser-only track ingestion bridge for MV3 browser extensions (new-tab & in-page iframe embed).
// Never registered when running inside the QuickLook desktop WebView2 host.

export const BRIDGE_CHANNEL = 'trailviewer-bridge';
export const BRIDGE_VERSION = 1;
export const MAX_PAYLOAD_BYTES = 32 * 1024 * 1024;
export const EMBED_ALLOWED_ORIGINS = new Set([
  'https://www.2bulu.com',
  'https://2bulu.com',
]);

const ALLOWED_FORMATS = new Set(['kml', 'gpx', 'geojson', 'tcx', 'fit']);

/**
 * Returns the active web bridge mode ('ext' or 'embed') or null when not in bridge mode.
 * @param {URLSearchParams | null | undefined} params
 * @returns {'ext' | 'embed' | null}
 */
export function getWebBridgeMode(params) {
  const mode = String(params?.get('mode') || '').trim().toLowerCase();
  if (mode === 'ext' || mode === 'embed') return mode;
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
  if (/\.(?:kml|gpx|geojson|tcx|fit)$/i.test(base)) return base;
  return `${base}.${safeFormat}`;
}

/**
 * Validates origin, source window, channel, and protocol version for an incoming bridge MessageEvent.
 * @param {any} event
 * @param {'ext' | 'embed'} mode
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
 *   mode: 'ext' | 'embed',
 *   timeoutMs?: number,
 *   win?: any,
 * }} opts
 * @returns {Promise<{
 *   bytes: Uint8Array,
 *   fileName: string,
 *   format: string,
 *   requestId: string,
 *   source: any,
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
      const replyOrigin = mode === 'ext' ? currentOrigin : event.origin;
      const requestId = typeof data.requestId === 'string' ? data.requestId : '';

      if (typeof data.content !== 'string' || data.content.trim().length === 0) {
        reply(replyTarget, replyOrigin, {
          type: 'trailviewer:error',
          requestId,
          message: 'Empty track payload.',
        });
        return;
      }

      const bytes = new TextEncoder().encode(data.content);
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_PAYLOAD_BYTES) {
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

      settled = true;
      cleanup();
      resolve({
        bytes,
        fileName,
        format,
        requestId,
        source,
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
