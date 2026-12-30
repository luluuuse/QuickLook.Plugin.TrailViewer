// Mobile & in-app browser compatibility helpers for browser-mode (/app/ and embedded) usage.

import {
  isNativeAppShell,
  notifyParentImageSheet,
  notifyParentNativeFileAction,
  notifyParentOpenExternal,
} from './web-bridge.js';

export const TRACK_EXTENSIONS = new Set(['gpx', 'kml', 'kmz', 'fit', 'tcx', 'geojson']);
const ANDROID_DOC_ACCEPT = 'application/*,text/*,.gpx,.kml,.kmz,.fit,.tcx,.geojson';

/**
 * Returns the lowercase file extension without a leading dot, or empty string.
 * @param {string | null | undefined} name
 * @returns {string}
 */
function extOf(name) {
  const leaf = String(name || '').trim();
  const dot = leaf.lastIndexOf('.');
  return dot > 0 && dot < leaf.length - 1 ? leaf.slice(dot + 1).toLowerCase() : '';
}

/**
 * Detects iOS / iPadOS devices (including desktop-mode iPad Safari).
 * @param {{ userAgent?: string, maxTouchPoints?: number } | null} [nav]
 * @returns {boolean}
 */
export function isIosPlatform(nav = typeof navigator !== 'undefined' ? navigator : null) {
  const ua = String(nav?.userAgent || '');
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  return /Macintosh/i.test(ua) && Number(nav?.maxTouchPoints || 0) > 1;
}

/**
 * Detects Android / HarmonyOS devices.
 * @param {{ userAgent?: string } | null} [nav]
 * @returns {boolean}
 */
export function isAndroidPlatform(nav = typeof navigator !== 'undefined' ? navigator : null) {
  return /Android|HarmonyOS/i.test(String(nav?.userAgent || ''));
}

/**
 * Detects mobile touch platforms (iOS / Android / HarmonyOS / coarse pointer).
 * @param {{ userAgent?: string, maxTouchPoints?: number } | null} [nav]
 * @param {{ matchMedia?: (q: string) => { matches: boolean } } | null} [win]
 * @returns {boolean}
 */
export function isMobilePlatform(
  nav = typeof navigator !== 'undefined' ? navigator : null,
  win = typeof window !== 'undefined' ? window : null,
) {
  const ua = String(nav?.userAgent || '');
  if (/iPhone|iPad|iPod|Android|Mobile|HarmonyOS/i.test(ua) || isIosPlatform(nav)) return true;
  try {
    return Boolean(win?.matchMedia?.('(pointer: coarse)')?.matches);
  } catch {
    return false;
  }
}

/**
 * Detects WeChat or QQ in-app WebViews where direct Blob downloads are commonly blocked.
 * @param {{ userAgent?: string } | null} [nav]
 * @returns {boolean}
 */
export function isInAppBrowser(nav = typeof navigator !== 'undefined' ? navigator : null) {
  const ua = String(nav?.userAgent || '');
  return /MicroMessenger|QQ\/|MQQBrowser/i.test(ua);
}

/**
 * Returns true when Web Share Level 2 file sharing is available on a non-in-app mobile browser.
 * @param {string} [fileName]
 * @param {string} [mimeType]
 * @param {any} [nav]
 * @returns {boolean}
 */
export function canNativeShareFiles(
  fileName = 'track.png',
  mimeType = 'image/png',
  nav = typeof navigator !== 'undefined' ? navigator : null,
) {
  if (isNativeAppShell()) return true;
  if (!nav || typeof nav.share !== 'function' || typeof nav.canShare !== 'function') return false;
  if (typeof File !== 'function' || isInAppBrowser(nav)) return false;
  try {
    const probe = new File(['x'], fileName, { type: mimeType });
    return Boolean(nav.canShare({ files: [probe] }));
  } catch {
    return false;
  }
}

/**
 * Converts a Blob into a base64 Data URI so WeChat / QQ native long-press Save & Forward menus
 * can access the image payload without relying on JS-only `blob:` object URLs.
 * @param {Blob} blob
 * @returns {Promise<string>}
 */
export function blobToDataUrl(blob) {
  if (typeof FileReader !== 'function') {
    return Promise.resolve(URL.createObjectURL(blob));
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('FileReader failed'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Configures a track `<input type="file">`.
 * - Desktop keeps exact extension/MIME filtering.
 * - Android / HarmonyOS uses `application/*,text/*` + extensions so the OS opens the Files app directly
 *   (skipping Camera / Camcorder intents) without graying out `.fit`/`.gpx`/`.kml`/`.tcx`.
 * - iOS / iPadOS omits `accept` because iOS Files grays out unregistered trail extensions when `accept` is set.
 * @param {HTMLInputElement} input
 * @param {string} desktopAccept
 * @param {{ userAgent?: string, maxTouchPoints?: number } | null} [nav]
 * @param {{ matchMedia?: (q: string) => { matches: boolean } } | null} [win]
 */
export function configureTrackFileInput(
  input,
  desktopAccept,
  nav = typeof navigator !== 'undefined' ? navigator : null,
  win = typeof window !== 'undefined' ? window : null,
) {
  if (!input) return;
  if (isAndroidPlatform(nav)) {
    input.accept = desktopAccept && !desktopAccept.includes('.fit')
      ? `application/*,text/*,${desktopAccept}`
      : ANDROID_DOC_ACCEPT;
  } else if (isMobilePlatform(nav, win)) {
    input.removeAttribute('accept');
  } else if (desktopAccept) {
    input.accept = desktopAccept;
  }
}

/**
 * Partitions selected files into supported and unsupported lists based on extension.
 * @template {{ name?: string }} T
 * @param {Iterable<T> | null | undefined} files
 * @param {Set<string>} [allowedExts]
 * @returns {{ valid: T[], invalid: T[] }}
 */
export function partitionTrackFiles(files, allowedExts = TRACK_EXTENSIONS) {
  /** @type {T[]} */
  const valid = [];
  /** @type {T[]} */
  const invalid = [];
  for (const file of files || []) {
    if (!file) continue;
    if (allowedExts.has(extOf(file.name))) valid.push(file);
    else invalid.push(file);
  }
  return { valid, invalid };
}

async function blobToRawBase64(blob) {
  const dataUrl = await blobToDataUrl(blob);
  const comma = dataUrl.indexOf(',');
  return comma >= 0 ? dataUrl.slice(comma + 1) : '';
}

/**
 * Standard browser Blob download helper (delegates to native Android MediaStore inside the APK wrapper).
 * @param {Blob} blob
 * @param {string} fileName
 */
export function triggerBlobDownload(blob, fileName) {
  if (isNativeAppShell()) {
    void blobToRawBase64(blob).then((base64) => {
      if (base64) {
        notifyParentNativeFileAction({
          action: 'save',
          fileName,
          mimeType: blob.type || 'application/octet-stream',
          base64,
        });
      }
    }).catch(() => {});
    return;
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body?.append(link);
  link.click();
  setTimeout(() => {
    link.remove();
    URL.revokeObjectURL(url);
  }, 60000);
}

/**
 * Presents a full-screen long-press-to-save sheet using a Data URI for in-app browsers (WeChat / QQ)
 * and iOS fallback. Delegates to the same-origin top-level `/app/` shell when embedded so Android WeChat
 * XWeb sees a top-level `<img>` instead of an iframe-nested one.
 * @param {Blob} blob
 * @param {string} fileName
 * @param {{ saveHint: string, fallbackHint?: string, closeLabel: string }} labels
 */
async function openImageSaveSheet(blob, fileName, { saveHint, fallbackHint = '', closeLabel }) {
  if (typeof document === 'undefined') return;
  let dataUrl = '';
  try {
    dataUrl = await blobToDataUrl(blob);
  } catch {
    dataUrl = URL.createObjectURL(blob);
  }
  const isObjectUrl = dataUrl.startsWith('blob:');

  if (!isObjectUrl && notifyParentImageSheet({ dataUrl, fileName, saveHint, fallbackHint, closeLabel })) {
    return;
  }

  const existing = document.getElementById('mobile-save-sheet');
  if (existing) existing.remove();

  const backdrop = document.createElement('div');
  backdrop.id = 'mobile-save-sheet';
  backdrop.className = 'mobile-save-sheet';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');

  const card = document.createElement('div');
  card.className = 'mobile-save-sheet-card';

  const head = document.createElement('div');
  head.className = 'mobile-save-sheet-head';
  const hint = document.createElement('span');
  hint.className = 'mobile-save-sheet-hint';
  hint.textContent = saveHint;
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'mobile-save-sheet-close';
  closeBtn.textContent = closeLabel;
  head.append(hint, closeBtn);

  const imgWrap = document.createElement('div');
  imgWrap.className = 'mobile-save-sheet-body';
  const img = document.createElement('img');
  img.className = 'mobile-save-sheet-img';
  img.src = dataUrl;
  img.alt = fileName;
  imgWrap.append(img);

  card.append(head, imgWrap);
  if (fallbackHint) {
    const foot = document.createElement('div');
    foot.className = 'mobile-save-sheet-foot';
    foot.textContent = fallbackHint;
    card.append(foot);
  }
  backdrop.append(card);

  const cleanup = () => {
    backdrop.remove();
    window.removeEventListener('keydown', onKeyDown);
    if (isObjectUrl) setTimeout(() => URL.revokeObjectURL(dataUrl), 1000);
  };
  const onKeyDown = (event) => {
    if (event.key === 'Escape') cleanup();
  };
  closeBtn.addEventListener('click', cleanup);
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) cleanup();
  });
  window.addEventListener('keydown', onKeyDown);
  document.body?.append(backdrop);
}

/**
 * Exports an image in browser mode with platform-appropriate defaults:
 * - WeChat/QQ in-app browsers: open a Data URI long-press-to-save sheet.
 * - Android/HarmonyOS browsers (`preferShare: 'auto'`): direct download so MediaStore indexes into Gallery.
 * - iOS/iPadOS Safari (`preferShare: 'auto'`): native Web Share sheet ("Save Image" -> Photos), falling back to long-press sheet.
 * - Explicit `preferShare: 'share'`: invoke native Web Share sheet on supported mobile browsers.
 * - Desktop & fallback: standard Blob file download.
 * @param {Blob} blob
 * @param {string} fileName
 * @param {{
 *   title?: string,
 *   saveHint?: string,
 *   fallbackHint?: string,
 *   closeLabel?: string,
 *   allowShare?: boolean,
 *   preferShare?: 'auto' | 'share' | 'download',
 * }} [options]
 * @returns {Promise<'shared' | 'preview' | 'downloaded'>}
 */
export async function exportImageForBrowser(blob, fileName, options = {}) {
  const {
    title = fileName,
    saveHint = '长按图片保存到相册',
    fallbackHint = '',
    closeLabel = '关闭',
    allowShare = true,
    preferShare = 'auto',
  } = options;

  if (isNativeAppShell()) {
    const base64 = await blobToRawBase64(blob);
    const action = preferShare === 'share' ? 'share' : 'save';
    if (base64 && notifyParentNativeFileAction({
      action,
      fileName,
      mimeType: blob.type || 'image/png',
      base64,
    })) {
      return action === 'share' ? 'shared' : 'downloaded';
    }
  }

  if (isInAppBrowser()) {
    await openImageSaveSheet(blob, fileName, { saveHint, fallbackHint, closeLabel });
    return 'preview';
  }

  const wantsShare = preferShare === 'share'
    || (preferShare === 'auto' && allowShare && isIosPlatform());

  if (
    wantsShare
    && isMobilePlatform()
    && typeof navigator !== 'undefined'
    && typeof navigator.share === 'function'
    && typeof navigator.canShare === 'function'
    && typeof File === 'function'
  ) {
    try {
      const file = new File([blob], fileName, { type: blob.type || 'image/png' });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title });
        return 'shared';
      }
    } catch (err) {
      if (err && typeof err === 'object' && 'name' in err && err.name === 'AbortError') {
        return 'shared';
      }
      if (isIosPlatform()) {
        await openImageSaveSheet(blob, fileName, { saveHint, fallbackHint, closeLabel });
        return 'preview';
      }
    }
  }

  if (preferShare === 'auto' && isIosPlatform()) {
    await openImageSaveSheet(blob, fileName, { saveHint, fallbackHint, closeLabel });
    return 'preview';
  }

  triggerBlobDownload(blob, fileName);
  return 'downloaded';
}

/**
 * Shares a track file via Web Share Level 2 with MIME fallback (`blob.type` -> `text/xml` -> `application/octet-stream`).
 * @param {Blob} blob
 * @param {string} fileName
 * @param {string} [title]
 * @returns {Promise<'shared' | 'cancelled' | 'unsupported'>}
 */
export async function shareTrackFileForBrowser(blob, fileName, title = fileName) {
  if (isNativeAppShell()) {
    const base64 = await blobToRawBase64(blob);
    if (base64 && notifyParentNativeFileAction({
      action: 'share',
      fileName,
      mimeType: blob.type || 'application/octet-stream',
      base64,
    })) {
      return 'shared';
    }
  }
  if (
    isInAppBrowser()
    || typeof navigator === 'undefined'
    || typeof navigator.share !== 'function'
    || typeof navigator.canShare !== 'function'
    || typeof File !== 'function'
  ) {
    return 'unsupported';
  }
  const mimes = [blob.type, 'text/xml', 'application/octet-stream'].filter(Boolean);
  const tried = new Set();
  for (const mime of mimes) {
    if (tried.has(mime)) continue;
    tried.add(mime);
    try {
      const file = new File([blob], fileName, { type: mime });
      if (!navigator.canShare({ files: [file] })) continue;
      await navigator.share({ files: [file], title });
      return 'shared';
    } catch (err) {
      if (err && typeof err === 'object' && 'name' in err && err.name === 'AbortError') {
        return 'cancelled';
      }
    }
  }
  return 'unsupported';
}

/**
 * Opens an external URL on mobile browsers, optionally trying native app deep links first
 * and falling back cleanly to the HTTPS web URL if the app is not installed.
 * Delegates to the top-level `/app/` shell when embedded inside an iframe.
 * @param {string} fallbackUrl
 * @param {{ nativeUrls?: string[] }} [options]
 */
export function openExternalMobile(fallbackUrl, { nativeUrls = [] } = {}) {
  const safeNative = isInAppBrowser() || !isMobilePlatform() ? [] : nativeUrls.filter(Boolean);
  if (notifyParentOpenExternal({ url: fallbackUrl, nativeUrls: safeNative })) {
    return;
  }
  if (safeNative.length > 0 && typeof window !== 'undefined' && typeof document !== 'undefined') {
    const primaryNative = safeNative[0];
    if (/^intent:\/\//i.test(primaryNative)) {
      window.location.href = primaryNative;
      return;
    }
    let settled = false;
    const onHide = () => {
      if (document.visibilityState === 'hidden') {
        settled = true;
        cleanup();
      }
    };
    const cleanup = () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onHide);
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onHide);
    setTimeout(() => {
      cleanup();
      if (!settled) {
        window.open(fallbackUrl, '_blank', 'noopener,noreferrer');
      }
    }, 1200);
    window.location.href = primaryNative;
    return;
  }
  window.open(fallbackUrl, '_blank', 'noopener,noreferrer');
}
