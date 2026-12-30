// Mobile & in-app browser compatibility helpers for browser-mode (/app/ and embedded) usage.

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
 * Detects mobile touch platforms (iOS / Android / HarmonyOS / coarse pointer).
 * @param {{ userAgent?: string } | null} [nav]
 * @param {{ matchMedia?: (q: string) => { matches: boolean } } | null} [win]
 * @returns {boolean}
 */
export function isMobilePlatform(
  nav = typeof navigator !== 'undefined' ? navigator : null,
  win = typeof window !== 'undefined' ? window : null,
) {
  const ua = String(nav?.userAgent || '');
  if (/iPhone|iPad|iPod|Android|Mobile|HarmonyOS/i.test(ua)) return true;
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
 * Detects Android / HarmonyOS devices so file pickers can exclude camera intents while keeping trail files selectable.
 * @param {{ userAgent?: string } | null} [nav]
 * @returns {boolean}
 */
function isAndroidPlatform(nav = typeof navigator !== 'undefined' ? navigator : null) {
  return /Android|HarmonyOS/i.test(String(nav?.userAgent || ''));
}

/**
 * Configures a track `<input type="file">`.
 * - Desktop keeps exact extension/MIME filtering.
 * - Android / HarmonyOS uses `application/*,text/*` + extensions so the OS opens the Files app directly
 *   (skipping Camera / Camcorder intents) without graying out `.fit`/`.gpx`/`.kml`/`.tcx`.
 * - iOS / iPadOS omits `accept` because iOS Files grays out unregistered trail extensions when `accept` is set.
 * @param {HTMLInputElement} input
 * @param {string} desktopAccept
 * @param {{ userAgent?: string } | null} [nav]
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

/**
 * Standard browser Blob download helper.
 * @param {Blob} blob
 * @param {string} fileName
 */
function triggerBlobDownload(blob, fileName) {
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
 * Presents a full-screen long-press-to-save sheet for in-app browsers (WeChat / QQ)
 * where `<a download>` is blocked or swallowed silently.
 * @param {Blob} blob
 * @param {string} fileName
 * @param {{ saveHint: string, closeLabel: string }} labels
 */
function openImageSaveSheet(blob, fileName, { saveHint, closeLabel }) {
  if (typeof document === 'undefined') return;
  const existing = document.getElementById('mobile-save-sheet');
  if (existing) existing.remove();

  const url = URL.createObjectURL(blob);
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
  img.src = url;
  img.alt = fileName;
  imgWrap.append(img);

  card.append(head, imgWrap);
  backdrop.append(card);

  const cleanup = () => {
    backdrop.remove();
    window.removeEventListener('keydown', onKeyDown);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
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
 * Exports an image in browser mode with mobile/in-app browser fallbacks:
 * - WeChat/QQ in-app browsers: open a long-press-to-save sheet.
 * - Mobile browsers with Web Share Level 2 file sharing: invoke native share sheet (Save to Photos / Share).
 * - Desktop & fallback: standard Blob file download.
 * @param {Blob} blob
 * @param {string} fileName
 * @param {{
 *   title?: string,
 *   saveHint?: string,
 *   closeLabel?: string,
 *   allowShare?: boolean,
 * }} [options]
 * @returns {Promise<'shared' | 'preview' | 'downloaded'>}
 */
export async function exportImageForBrowser(blob, fileName, options = {}) {
  const {
    title = fileName,
    saveHint = '长按图片保存到相册',
    closeLabel = '关闭',
    allowShare = true,
  } = options;

  if (isInAppBrowser()) {
    openImageSaveSheet(blob, fileName, { saveHint, closeLabel });
    return 'preview';
  }

  if (
    allowShare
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
      // Fall through to standard download if native share failed.
    }
  }

  triggerBlobDownload(blob, fileName);
  return 'downloaded';
}
