// Shared 2D & 3D playback marker catalog (6 frameless outdoor icons), GPU animations, and preference persistence.

const STORAGE_KEY = 'trailviewer.playbackMarker';

/**
 * @typedef {{
 *   id: string,
 *   labelKey: string,
 *   rotatesWhole: boolean,
 * }} PlaybackMarkerStyle
 */

/** @type {ReadonlyArray<PlaybackMarkerStyle>} */
export const PLAYBACK_MARKER_STYLES = Object.freeze([
  { id: 'pulse', labelKey: 'playback.marker.pulse', rotatesWhole: true },
  { id: 'hiker', labelKey: 'playback.marker.hiker', rotatesWhole: false },
  { id: 'runner', labelKey: 'playback.marker.runner', rotatesWhole: false },
  { id: 'cyclist', labelKey: 'playback.marker.cyclist', rotatesWhole: false },
  { id: 'eagle', labelKey: 'playback.marker.eagle', rotatesWhole: true },
  { id: 'suv', labelKey: 'playback.marker.suv', rotatesWhole: true },
]);

const STYLE_MAP = new Map(PLAYBACK_MARKER_STYLES.map((item) => [item.id, item]));

export function normalizePlaybackMarkerStyle(id) {
  if (id === 'plane') return 'eagle';
  return STYLE_MAP.has(id) ? id : 'pulse';
}

export function getPlaybackMarkerMeta(id) {
  return STYLE_MAP.get(normalizePlaybackMarkerStyle(id)) || PLAYBACK_MARKER_STYLES[0];
}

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
 * Returns trusted static SVG markup for the requested frameless playback marker style.
 * Rotation uses `--playback-bearing`; horizontal facing for side-view figures uses `--playback-flip`.
 * @param {string} styleId
 * @param {{ size?: number, staticPreview?: boolean }} [options]
 */
export function playbackMarkerHtml(styleId, { size = 34, staticPreview = false } = {}) {
  const id = normalizePlaybackMarkerStyle(styleId);
  if (id === 'pulse') {
    const halo = staticPreview ? '' : '<span class="playback-marker-halo" aria-hidden="true"></span>';
    return `<div class="playback-marker-wrap" style="width:${size}px;height:${size}px">`
      + halo
      + `<svg class="playback-marker-rot" width="${size}" height="${size}" viewBox="0 0 28 28" aria-hidden="true">`
      + '<path d="M14 2.4 L18.5 9.8 L9.5 9.8 Z" fill="#38bdf8" stroke="#ffffff" stroke-width="1.2" stroke-linejoin="round"/>'
      + '<circle cx="14" cy="15.2" r="7.4" fill="#38bdf8" stroke="#ffffff" stroke-width="2"/>'
      + '<circle cx="14" cy="15.2" r="2.6" fill="#ffffff"/>'
      + '</svg></div>';
  }
  if (id === 'hiker') {
    const clsBody = staticPreview ? '' : 'pb-anim-hike';
    const clsPole = staticPreview ? '' : 'pb-anim-pole';
    return `<div class="playback-marker-wrap playback-marker-flip" style="width:${size}px;height:${size}px">`
      + `<svg width="${size}" height="${size}" viewBox="0 0 28 28" aria-hidden="true">`
      + `<g class="${clsBody}">`
      + '<g stroke="#ffffff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" fill="none">'
      + '<circle cx="15" cy="5.8" r="2.5" fill="#ffffff"/>'
      + '<rect x="6.5" y="9" width="4.8" height="8.2" rx="2" fill="#ffffff"/>'
      + '<path d="M12.5 9.8 L15.8 10.6 L15 16.5 L18.2 23.4 M13.8 16.5 L9.8 23.4 M15.2 11.8 L19.6 14.2"/>'
      + '</g>'
      + '<circle cx="15" cy="5.8" r="2.3" fill="#fde68a" stroke="#1e293b" stroke-width="0.6"/>'
      + '<rect x="6.5" y="9" width="4.8" height="8.2" rx="2" fill="#f97316"/>'
      + '<path d="M12 9.6 C12 8.9 12.6 8.5 13.4 8.7 L16 9.3 C16.6 9.5 17 10.1 16.9 10.8 L15.8 16.8 L12.2 16.8 Z" fill="#10b981"/>'
      + '<path d="M15 16.4 L18.2 23.4 M13.6 16.4 L9.8 23.4" stroke="#1e293b" stroke-width="2.3" stroke-linecap="round"/>'
      + '<path d="M15.4 11.4 L19.6 14.2" stroke="#10b981" stroke-width="2.1" stroke-linecap="round"/>'
      + `<g class="${clsPole}">`
      + '<path d="M20.2 12 L22.2 24" stroke="#ffffff" stroke-width="2.6" stroke-linecap="round"/>'
      + '<path d="M20.2 11.8 L22.2 24" stroke="#cbd5e1" stroke-width="1.35" stroke-linecap="round"/>'
      + '</g></g></svg></div>';
  }
  if (id === 'runner') {
    const cls = staticPreview ? '' : 'pb-anim-run';
    return `<div class="playback-marker-wrap playback-marker-flip" style="width:${size}px;height:${size}px">`
      + `<svg width="${size}" height="${size}" viewBox="0 0 28 28" aria-hidden="true">`
      + `<g class="${cls}">`
      + '<g stroke="#ffffff" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" fill="none">'
      + '<circle cx="17.8" cy="5.8" r="2.3" fill="#ffffff"/>'
      + '<path d="M9 12.8 L13.4 10.2 L16.8 11.6 L20.8 9.4 M15.4 10.8 L13.2 16.2 L19.4 18.4 L17.6 23.8 M13.2 16.2 L7.4 20.6"/>'
      + '</g>'
      + '<circle cx="17.8" cy="5.8" r="2.2" fill="#fde68a" stroke="#1e293b" stroke-width="0.6"/>'
      + '<path d="M9 12.8 L13.4 10.2 L16.8 11.6 L20.8 9.4" stroke="#f97316" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" fill="none"/>'
      + '<path d="M15.4 10.8 L13.2 16.2" stroke="#f97316" stroke-width="3.2" stroke-linecap="round"/>'
      + '<path d="M13.2 16.2 L19.4 18.4 L17.6 23.8 M13.2 16.2 L7.4 20.6" stroke="#1e293b" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" fill="none"/>'
      + '<circle cx="17.6" cy="23.8" r="1.2" fill="#ef4444"/>'
      + '<circle cx="7.4" cy="20.6" r="1.2" fill="#ef4444"/>'
      + '</g></svg></div>';
  }
  if (id === 'cyclist') {
    const clsBike = staticPreview ? '' : 'pb-anim-bike';
    const clsWL = staticPreview ? '' : 'pb-anim-wheel-l';
    const clsWR = staticPreview ? '' : 'pb-anim-wheel-r';
    return `<div class="playback-marker-wrap playback-marker-flip" style="width:${size}px;height:${size}px">`
      + `<svg width="${size}" height="${size}" viewBox="0 0 28 28" aria-hidden="true">`
      + `<g class="${clsBike}">`
      + '<g stroke="#ffffff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" fill="none">'
      + '<circle cx="7.4" cy="19.6" r="4.2"/>'
      + '<circle cx="20.6" cy="19.6" r="4.2"/>'
      + '<path d="M7.4 19.6 L13 13 L18.8 13.6 L20.6 19.6 M13 13 L14.8 19.6 M18.8 13.6 L19.6 10.8 L21.4 10.8"/>'
      + '<circle cx="17.2" cy="6.6" r="2.1" fill="#ffffff"/>'
      + '<path d="M12.2 11.6 L16.2 9.4 L19.4 11.2 M12.2 11.6 L15 15.6 L14.4 19.2"/>'
      + '</g>'
      + '<circle cx="7.4" cy="19.6" r="4.1" stroke="#1e293b" stroke-width="1.7" fill="rgba(255,255,255,0.2)"/>'
      + `<g class="${clsWL}"><path d="M4.2 19.6 L10.6 19.6 M7.4 16.4 L7.4 22.8" stroke="#cbd5e1" stroke-width="0.9"/></g>`
      + '<circle cx="20.6" cy="19.6" r="4.1" stroke="#1e293b" stroke-width="1.7" fill="rgba(255,255,255,0.2)"/>'
      + `<g class="${clsWR}"><path d="M17.4 19.6 L23.8 19.6 M20.6 16.4 L20.6 22.8" stroke="#cbd5e1" stroke-width="0.9"/></g>`
      + '<path d="M7.4 19.6 L13 13 L18.8 13.6 L20.6 19.6 M13 13 L14.8 19.6 M18.8 13.6 L19.6 10.8 L21.4 10.8" stroke="#38bdf8" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" fill="none"/>'
      + '<circle cx="17.2" cy="6.6" r="2" fill="#2563eb"/>'
      + '<path d="M12.2 11.6 L16.2 9.4 L19.4 11.2" stroke="#2563eb" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>'
      + '<path d="M12.2 11.6 L15 15.6 L14.4 19.2" stroke="#1e293b" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" fill="none"/>'
      + '</g></svg></div>';
  }
  if (id === 'eagle') {
    const wl = staticPreview ? '' : 'pb-anim-wing-l';
    const wr = staticPreview ? '' : 'pb-anim-wing-r';
    return `<div class="playback-marker-wrap" style="width:${size}px;height:${size}px">`
      + `<svg class="playback-marker-rot" width="${size}" height="${size}" viewBox="0 0 28 28" aria-hidden="true">`
      + `<path class="${wl}" d="M14 9 L3.4 12.2 C2.4 12.6 2.8 14.3 4.3 14.5 L12.5 14.8 Z" fill="#f59e0b" stroke="#ffffff" stroke-width="1.25" stroke-linejoin="round"/>`
      + `<path class="${wr}" d="M14 9 L24.6 12.2 C25.6 12.6 25.2 14.3 23.7 14.5 L15.5 14.8 Z" fill="#fbbf24" stroke="#ffffff" stroke-width="1.25" stroke-linejoin="round"/>`
      + '<path d="M14 4.4 C15.2 4.4 15.9 6.6 16 10 L15.4 19.2 L18.2 22.8 L14 21.3 L9.8 22.8 L12.6 19.2 L12 10 C12.1 6.6 12.8 4.4 14 4.4 Z" fill="#d97706" stroke="#ffffff" stroke-width="1.3" stroke-linejoin="round"/>'
      + '<path d="M14 4.4 L15.3 7.4 L12.7 7.4 Z" fill="#ffffff"/>'
      + '</svg></div>';
  }
  // suv
  const clsSuv = staticPreview ? '' : 'pb-anim-suv';
  const clsBeam = staticPreview ? '' : 'pb-anim-beam';
  return `<div class="playback-marker-wrap ${clsSuv}" style="width:${size}px;height:${size}px">`
    + `<svg class="playback-marker-rot" width="${size}" height="${size}" viewBox="0 0 28 28" aria-hidden="true">`
    + `<path class="${clsBeam}" d="M9.6 4.8 L6.8 0.8 L12.2 3.8 Z M18.4 4.8 L21.2 0.8 L15.8 3.8 Z" fill="#fef08a"/>`
    + '<rect x="7.4" y="4.8" width="13.2" height="19.2" rx="3.4" fill="#eab308" stroke="#ffffff" stroke-width="1.5"/>'
    + '<rect x="9.5" y="8.2" width="9" height="4.4" rx="1.2" fill="#0f172a"/>'
    + '<rect x="9.8" y="13.8" width="8.4" height="5.2" rx="1.1" fill="#ca8a04" stroke="#fef08a" stroke-width="1"/>'
    + '<rect x="10.2" y="20.1" width="7.6" height="2" rx="0.8" fill="#0f172a"/>'
    + '</svg></div>';
}

/**
 * Returns trusted static SVG markup for a shape-matched terrain silhouette shadow in 3D.
 * @param {string} styleId
 */
export function playback3DShadowHtml(styleId) {
  const id = normalizePlaybackMarkerStyle(styleId);
  let shape = '';
  if (id === 'eagle') {
    shape = '<svg class="playback-marker-rot" width="36" height="36" viewBox="0 0 28 28" aria-hidden="true">'
      + '<path class="pb3d-silhouette-fill" d="M14 4.4 C15.2 4.4 15.9 6.6 16 8.8 L24.6 12.2 C25.6 12.6 25.2 14.3 23.7 14.5 L16 14.8 L15.4 19.2 L18.2 22.8 L14 21.3 L9.8 22.8 L12.6 19.2 L12 14.8 L4.3 14.5 C2.8 14.3 2.4 12.6 3.4 12.2 L12 8.8 C12.1 6.6 12.8 4.4 14 4.4 Z"/>'
      + '</svg>';
  } else if (id === 'suv') {
    shape = '<svg class="playback-marker-rot" width="34" height="34" viewBox="0 0 28 28" aria-hidden="true">'
      + '<rect class="pb3d-silhouette-fill" x="7.4" y="4.8" width="13.2" height="19.2" rx="3.4"/>'
      + '</svg>';
  } else if (id === 'pulse') {
    shape = '<svg class="playback-marker-rot" width="32" height="32" viewBox="0 0 28 28" aria-hidden="true">'
      + '<path class="pb3d-silhouette-fill" d="M14 2.4 L18.5 9.8 L9.5 9.8 Z"/>'
      + '<circle class="pb3d-silhouette-fill" cx="14" cy="15.2" r="7.4"/>'
      + '</svg>';
  } else if (id === 'hiker') {
    shape = '<svg class="playback-marker-flip" width="34" height="34" viewBox="0 0 28 28" aria-hidden="true">'
      + '<g class="pb3d-silhouette-fill" stroke="var(--panel-solid)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">'
      + '<circle cx="15" cy="5.8" r="2.4"/>'
      + '<rect x="6.5" y="9" width="4.8" height="8.2" rx="2"/>'
      + '<path d="M12.5 9.8 L15.8 10.6 L15 16.5 L18.2 23.4 M13.8 16.5 L9.8 23.4 M15.2 11.8 L19.6 14.2 M20.2 12 L22.2 24" fill="none"/>'
      + '</g></svg>';
  } else if (id === 'runner') {
    shape = '<svg class="playback-marker-flip" width="34" height="34" viewBox="0 0 28 28" aria-hidden="true">'
      + '<g class="pb3d-silhouette-fill" stroke="var(--panel-solid)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">'
      + '<circle cx="17.8" cy="5.8" r="2.3"/>'
      + '<path d="M9 12.8 L13.4 10.2 L16.8 11.6 L20.8 9.4 M15.4 10.8 L13.2 16.2 L19.4 18.4 L17.6 23.8 M13.2 16.2 L7.4 20.6" fill="none"/>'
      + '</g></svg>';
  } else {
    // cyclist
    shape = '<svg class="playback-marker-flip" width="34" height="34" viewBox="0 0 28 28" aria-hidden="true">'
      + '<g stroke="var(--panel-solid)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none">'
      + '<circle cx="7.4" cy="19.6" r="4.1"/><circle cx="20.6" cy="19.6" r="4.1"/>'
      + '<path d="M7.4 19.6 L13 13 L18.8 13.6 L20.6 19.6 M12.2 11.6 L16.2 9.4 L19.4 11.2"/>'
      + '<circle class="pb3d-silhouette-fill" cx="17.2" cy="6.6" r="2"/>'
      + '</g></svg>';
  }
  return `<div class="pb3d-shadow-wrap">${shape}</div>`;
}

/**
 * Returns trusted static SVG markup for the clean frameless 3D playback actor.
 * @param {string} styleId
 */
export function playback3DActorHtml(styleId) {
  return `<div class="pb3d-actor-float">${playbackMarkerHtml(styleId, { size: 36, staticPreview: false })}</div>`;
}

/**
 * Updates both rotation (`--playback-bearing`) and horizontal facing (`--playback-flip`) CSS vars.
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
