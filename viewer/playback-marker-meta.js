// Lightweight playback marker metadata, preference persistence, and bearing transform helper.
// Kept separate from playback-marker.js so the ~22 KB SVG template catalog loads only when playback starts.

const STORAGE_KEY = 'trailviewer.playbackMarker';

/**
 * @typedef {{
 *   id: string,
 *   labelKey: string,
 *   rotatesWhole: boolean,
 *   aerial: boolean,
 *   bankWeight: number,
 *   slopeWeight: number,
 *   groundLiftPx: number,
 *   originY: string,
 * }} PlaybackMarkerStyle
 */

/** @type {ReadonlyArray<PlaybackMarkerStyle>} */
export const PLAYBACK_MARKER_STYLES = Object.freeze([
  { id: 'pulse', labelKey: 'playback.marker.pulse', rotatesWhole: true, aerial: false, bankWeight: 0.45, slopeWeight: 0, groundLiftPx: -1.5, originY: '54%' },
  { id: 'hiker', labelKey: 'playback.marker.hiker', rotatesWhole: false, aerial: false, bankWeight: 0.35, slopeWeight: 0.85, groundLiftPx: -11, originY: '77%' },
  { id: 'runner', labelKey: 'playback.marker.runner', rotatesWhole: false, aerial: false, bankWeight: 0.4, slopeWeight: 0.9, groundLiftPx: -10, originY: '75%' },
  { id: 'cyclist', labelKey: 'playback.marker.cyclist', rotatesWhole: false, aerial: false, bankWeight: 1.0, slopeWeight: 0.95, groundLiftPx: -12, originY: '80%' },
  { id: 'ufo', labelKey: 'playback.marker.ufo', rotatesWhole: false, aerial: true, bankWeight: 1.0, slopeWeight: 0.35, groundLiftPx: 0, originY: '54%' },
  { id: 'suv', labelKey: 'playback.marker.suv', rotatesWhole: true, aerial: false, bankWeight: 0.5, slopeWeight: 0, groundLiftPx: 0, originY: '50%' },
]);

const STYLE_MAP = new Map(PLAYBACK_MARKER_STYLES.map((item) => [item.id, item]));

export function normalizePlaybackMarkerStyle(id) {
  if (id === 'plane' || id === 'eagle') return 'ufo';
  return STYLE_MAP.has(id) ? id : 'pulse';
}

export function getPlaybackMarkerMeta(id) {
  return STYLE_MAP.get(normalizePlaybackMarkerStyle(id)) || PLAYBACK_MARKER_STYLES[0];
}

/**
 * Maps playback speed multiplier (0.5x–8x) to a smooth, non-frantic CSS animation rate [0.7, 2.35].
 * @param {number} speed
 */
export function mapPlaybackAnimSpeed(speed) {
  const s = Number.isFinite(speed) && speed > 0 ? speed : 1;
  if (s <= 1) return Number((0.72 + (s - 0.5) * 0.56).toFixed(2));
  return Number(Math.min(2.35, 1 + Math.log2(s) * 0.45).toFixed(2));
}

/** @param {URLSearchParams | null} [params] */
export function getSavedPlaybackMarkerStyle(params = null) {
  try {
    const query = params && typeof params.get === 'function'
      ? params
      : (typeof window !== 'undefined' && window.location?.search
        ? new URLSearchParams(window.location.search)
        : null);
    const fromUrl = query?.get('playbackMarker');
    if (fromUrl) return normalizePlaybackMarkerStyle(fromUrl);
  } catch {
    // Ignore malformed query string
  }
  try {
    return normalizePlaybackMarkerStyle(window.localStorage?.getItem(STORAGE_KEY));
  } catch {
    return 'pulse';
  }
}

export function savePlaybackMarkerStyle(id) {
  const safe = normalizePlaybackMarkerStyle(id);
  try {
    window.localStorage?.setItem(STORAGE_KEY, safe);
  } catch {
    // Ignore storage restriction in private/locked WebView2 profiles
  }
  return safe;
}

/**
 * Updates rotation (`--playback-bearing`) and horizontal facing (`--playback-flip`) CSS vars.
 * @param {HTMLElement | null} rootEl
 * @param {number} bearingDeg
 */
export function updatePlaybackMarkerBearing(rootEl, bearingDeg) {
  if (!rootEl) return;
  const deg = Number.isFinite(bearingDeg) ? bearingDeg : 0;
  const norm = ((deg % 360) + 360) % 360;
  rootEl.style.setProperty('--playback-bearing', `${deg.toFixed(1)}deg`);
  rootEl.style.setProperty('--playback-flip', norm > 180 ? '-1' : '1');
}
