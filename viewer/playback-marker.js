// Shared 2D & 3D playback marker catalog (6 miniature 3D-shaded outdoor icons), pure-GPU animations, and preference persistence.

const STORAGE_KEY = 'trailviewer.playbackMarker';
let svgUid = 0;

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
 * Returns trusted static SVG markup for the requested miniature 3D-shaded playback marker style.
 * Rotation uses `--playback-bearing`; horizontal facing for side-view figures uses `--playback-flip`.
 * @param {string} styleId
 * @param {{ size?: number, staticPreview?: boolean }} [options]
 */
export function playbackMarkerHtml(styleId, { size = 36, staticPreview = false } = {}) {
  const id = normalizePlaybackMarkerStyle(styleId);
  svgUid = (svgUid + 1) % 100000;
  const p = `pbm_${svgUid}_`;

  if (id === 'pulse') {
    const cBeam = staticPreview ? '' : 'pb-anim-beam';
    const cRing = staticPreview ? '' : 'pb-anim-ring';
    return `<div class="playback-marker-wrap" style="width:${size}px;height:${size}px">`
      + `<svg class="playback-marker-rot" width="${size}" height="${size}" viewBox="0 0 96 96" aria-hidden="true">`
      + '<defs>'
      + `<linearGradient id="${p}beam" x1="0" y1="1" x2="0" y2="0">`
      + '<stop offset="0%" stop-color="#38bdf8" stop-opacity="0.72"/>'
      + '<stop offset="100%" stop-color="#38bdf8" stop-opacity="0"/>'
      + '</linearGradient>'
      + `<radialGradient id="${p}orb" cx="35%" cy="30%" r="72%">`
      + '<stop offset="0%" stop-color="#f0f9ff"/>'
      + '<stop offset="38%" stop-color="#38bdf8"/>'
      + '<stop offset="100%" stop-color="#0284c7"/>'
      + '</radialGradient>'
      + '</defs>'
      + `<path class="${cBeam}" d="M48 52 L20 10 Q48 2 76 10 Z" fill="url(#${p}beam)"/>`
      + `<circle class="${cRing}" cx="48" cy="52" r="15" fill="none" stroke="#38bdf8" stroke-width="2.4"/>`
      + '<path d="M48 26 L55 39 L41 39 Z" fill="#38bdf8" stroke="#ffffff" stroke-width="2" stroke-linejoin="round"/>'
      + `<circle cx="48" cy="52" r="12.5" fill="url(#${p}orb)" stroke="#ffffff" stroke-width="2.8"/>`
      + '<ellipse cx="44" cy="47.5" rx="3.4" ry="2.2" transform="rotate(-25 44 47.5)" fill="rgba(255,255,255,0.85)"/>'
      + '</svg></div>';
  }

  if (id === 'hiker') {
    const cBob = staticPreview ? '' : 'pb-anim-bob';
    const cLegB = staticPreview ? '' : 'pb-anim-leg-b';
    const cLegF = staticPreview ? '' : 'pb-anim-leg-f';
    const cPole = staticPreview ? '' : 'pb-anim-pole';
    return `<div class="playback-marker-wrap playback-marker-flip" style="width:${size}px;height:${size}px">`
      + `<svg width="${size}" height="${size}" viewBox="0 0 96 96" aria-hidden="true">`
      + '<defs>'
      + `<linearGradient id="${p}pack" x1="0" y1="0" x2="1" y2="1">`
      + '<stop offset="0%" stop-color="#fb923c"/>'
      + '<stop offset="100%" stop-color="#c2410c"/>'
      + '</linearGradient>'
      + `<linearGradient id="${p}coat" x1="0" y1="0" x2="1" y2="1">`
      + '<stop offset="0%" stop-color="#38bdf8"/>'
      + '<stop offset="100%" stop-color="#0369a1"/>'
      + '</linearGradient>'
      + '</defs>'
      + `<g class="${cBob}">`
      + `<g class="${cLegB}">`
      + '<path d="M47 51 L41 72 L36 74" stroke="#334155" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" fill="none"/>'
      + '<path d="M35 74 L42 74" stroke="#78350f" stroke-width="4.2" stroke-linecap="round"/>'
      + '</g>'
      + `<g class="${cLegF}">`
      + '<path d="M49 51 L57 72 L62 74" stroke="#0f172a" stroke-width="6.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>'
      + '<path d="M56 74 L64 74" stroke="#b45309" stroke-width="4.4" stroke-linecap="round"/>'
      + '</g>'
      + `<rect x="30" y="29" width="13.5" height="22" rx="5.5" fill="url(#${p}pack)" stroke="#ffffff" stroke-width="1.6"/>`
      + '<rect x="31.5" y="25.5" width="10.5" height="4.5" rx="2.2" fill="#fde047" stroke="#ffffff" stroke-width="1"/>'
      + `<path d="M43 30 C52 30, 57 36, 55.5 52 L43 52 Z" fill="url(#${p}coat)" stroke="#ffffff" stroke-width="1.6" stroke-linejoin="round"/>`
      + '<circle cx="50.5" cy="22" r="6.2" fill="#fde68a" stroke="#ffffff" stroke-width="1.5"/>'
      + '<path d="M44 20 C46 14.5, 55 14.5, 58 20.5 L44 20.5 Z" fill="#0284c7" stroke="#ffffff" stroke-width="1"/>'
      + `<g class="${cPole}">`
      + '<path d="M52 36 L63 43.5" stroke="#38bdf8" stroke-width="4.5" stroke-linecap="round"/>'
      + '<line x1="63" y1="39.5" x2="68.5" y2="75.5" stroke="#f8fafc" stroke-width="2.4" stroke-linecap="round"/>'
      + '<line x1="65.5" y1="70" x2="70.5" y2="69.5" stroke="#38bdf8" stroke-width="2.4" stroke-linecap="round"/>'
      + '</g></g></svg></div>';
  }

  if (id === 'runner') {
    const cBob = staticPreview ? '' : 'pb-anim-bob';
    const cRunB = staticPreview ? '' : 'pb-anim-run-b';
    const cRunF = staticPreview ? '' : 'pb-anim-run-f';
    const cArmF = staticPreview ? '' : 'pb-anim-arm-f';
    const cW1 = staticPreview ? '' : 'pb-anim-wind-1';
    const cW2 = staticPreview ? '' : 'pb-anim-wind-2';
    const cW3 = staticPreview ? '' : 'pb-anim-wind-3';
    const wind = staticPreview
      ? ''
      : `<line class="${cW1}" x1="12" y1="38" x2="29" y2="38" stroke="#7dd3fc" stroke-width="2.2" stroke-linecap="round"/>`
        + `<line class="${cW2}" x1="9" y1="49" x2="27" y2="49" stroke="#38bdf8" stroke-width="1.8" stroke-linecap="round"/>`
        + `<line class="${cW3}" x1="15" y1="60" x2="28" y2="60" stroke="#bae6fd" stroke-width="1.6" stroke-linecap="round"/>`;
    return `<div class="playback-marker-wrap playback-marker-flip" style="width:${size}px;height:${size}px">`
      + `<svg width="${size}" height="${size}" viewBox="0 0 96 96" aria-hidden="true">`
      + '<defs>'
      + `<linearGradient id="${p}vest" x1="0" y1="0" x2="1" y2="1">`
      + '<stop offset="0%" stop-color="#4ade80"/>'
      + '<stop offset="100%" stop-color="#15803d"/>'
      + '</linearGradient>'
      + '</defs>'
      + wind
      + `<g class="${cBob}">`
      + `<g class="${cRunB}">`
      + '<path d="M46 50 L36 61 L26 67" stroke="#334155" stroke-width="5.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/>'
      + '<path d="M23 67 L29 66" stroke="#f97316" stroke-width="4" stroke-linecap="round"/>'
      + '</g>'
      + `<g class="${cRunF}">`
      + '<path d="M50 50 L62 59 L66 72" stroke="#0f172a" stroke-width="5.8" stroke-linecap="round" stroke-linejoin="round" fill="none"/>'
      + '<path d="M64 72 L71 72" stroke="#fb923c" stroke-width="4.2" stroke-linecap="round"/>'
      + '</g>'
      + '<path d="M46 37 L35 43" stroke="#16a34a" stroke-width="4.2" stroke-linecap="round"/>'
      + `<path d="M44 31 L58 34 L53 51 L41 49 Z" fill="url(#${p}vest)" stroke="#ffffff" stroke-width="1.6" stroke-linejoin="round"/>`
      + '<path d="M46 32 L51 33 L49 46 L44 45 Z" fill="#0f172a" opacity="0.72"/>'
      + `<g class="${cArmF}">`
      + '<path d="M54 36 L66 42 L70 36" stroke="#4ade80" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>'
      + '</g>'
      + '<circle cx="57" cy="22.5" r="6" fill="#fde68a" stroke="#ffffff" stroke-width="1.5"/>'
      + '<path d="M52 19.5 L64 19.5" stroke="#ef4444" stroke-width="2.4" stroke-linecap="round"/>'
      + '</g></svg></div>';
  }

  if (id === 'cyclist') {
    const cBike = staticPreview ? '' : 'pb-anim-bike';
    const cWL = staticPreview ? '' : 'pb-anim-wheel-l';
    const cWR = staticPreview ? '' : 'pb-anim-wheel-r';
    return `<div class="playback-marker-wrap playback-marker-flip" style="width:${size}px;height:${size}px">`
      + `<svg width="${size}" height="${size}" viewBox="0 0 96 96" aria-hidden="true">`
      + '<defs>'
      + `<linearGradient id="${p}jersey" x1="0" y1="0" x2="1" y2="1">`
      + '<stop offset="0%" stop-color="#38bdf8"/>'
      + '<stop offset="100%" stop-color="#1d4ed8"/>'
      + '</linearGradient>'
      + '</defs>'
      + `<g class="${cBike}">`
      + `<g class="${cWL}">`
      + '<circle cx="28" cy="63" r="13.5" fill="rgba(15,23,42,0.28)" stroke="#0f172a" stroke-width="4"/>'
      + '<circle cx="28" cy="63" r="11.2" fill="none" stroke="#e2e8f0" stroke-width="1.6"/>'
      + '<line x1="28" y1="51.5" x2="28" y2="74.5" stroke="#cbd5e1" stroke-width="1.4"/>'
      + '<line x1="16.5" y1="63" x2="39.5" y2="63" stroke="#cbd5e1" stroke-width="1.4"/>'
      + '</g>'
      + `<g class="${cWR}">`
      + '<circle cx="68" cy="63" r="13.5" fill="rgba(15,23,42,0.28)" stroke="#0f172a" stroke-width="4"/>'
      + '<circle cx="68" cy="63" r="11.2" fill="none" stroke="#e2e8f0" stroke-width="1.6"/>'
      + '<line x1="68" y1="51.5" x2="68" y2="74.5" stroke="#cbd5e1" stroke-width="1.4"/>'
      + '<line x1="56.5" y1="63" x2="79.5" y2="63" stroke="#cbd5e1" stroke-width="1.4"/>'
      + '</g>'
      + '<path d="M28 63 L45 45 L61 45 L68 63 M45 45 L47 63 L28 63 M58 41 L64 41" fill="none" stroke="#f97316" stroke-width="3.2" stroke-linejoin="round" stroke-linecap="round"/>'
      + '<circle cx="47" cy="63" r="3.4" fill="#f8fafc" stroke="#0f172a" stroke-width="1.2"/>'
      + `<path d="M40 43 L52 31 L63 40" fill="none" stroke="url(#${p}jersey)" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/>`
      + '<path d="M41 44 L48 53 L47 62" fill="none" stroke="#0f172a" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"/>'
      + '<circle cx="57" cy="26.5" r="5.5" fill="#fde68a" stroke="#ffffff" stroke-width="1.3"/>'
      + '<path d="M50.5 25 C53 18.5, 63 19, 65.5 25.5 Z" fill="#ef4444" stroke="#ffffff" stroke-width="1.1"/>'
      + '</g></svg></div>';
  }

  if (id === 'ufo') {
    const cUfo = staticPreview ? '' : 'pb-anim-ufo';
    const cBeam = staticPreview ? '' : 'pb-anim-ufo-beam';
    const cAlien = staticPreview ? '' : 'pb-anim-alien';
    const cL1 = staticPreview ? '' : 'pb-anim-ufo-l1';
    const cL2 = staticPreview ? '' : 'pb-anim-ufo-l2';
    const beam = staticPreview
      ? ''
      : `<polygon class="${cBeam}" points="37,57 59,57 71,84 25,84" fill="url(#${p}beam)"/>`;
    return `<div class="playback-marker-wrap" style="width:${size}px;height:${size}px">`
      + `<svg width="${size}" height="${size}" viewBox="0 0 96 96" aria-hidden="true">`
      + '<defs>'
      + `<radialGradient id="${p}dome" cx="35%" cy="28%" r="70%">`
      + '<stop offset="0%" stop-color="#e0f2fe" stop-opacity="0.95"/>'
      + '<stop offset="55%" stop-color="#38bdf8" stop-opacity="0.58"/>'
      + '<stop offset="100%" stop-color="#0369a1" stop-opacity="0.72"/>'
      + '</radialGradient>'
      + `<linearGradient id="${p}saucer" x1="0" y1="0" x2="0" y2="1">`
      + '<stop offset="0%" stop-color="#f8fafc"/>'
      + '<stop offset="45%" stop-color="#cbd5e1"/>'
      + '<stop offset="100%" stop-color="#64748b"/>'
      + '</linearGradient>'
      + `<linearGradient id="${p}rim" x1="0" y1="0" x2="1" y2="0">`
      + '<stop offset="0%" stop-color="#6366f1"/>'
      + '<stop offset="50%" stop-color="#a855f7"/>'
      + '<stop offset="100%" stop-color="#6366f1"/>'
      + '</linearGradient>'
      + `<linearGradient id="${p}beam" x1="0" y1="0" x2="0" y2="1">`
      + '<stop offset="0%" stop-color="#22d3ee" stop-opacity="0.65"/>'
      + '<stop offset="100%" stop-color="#22d3ee" stop-opacity="0"/>'
      + '</linearGradient>'
      + '</defs>'
      + `<g class="${cUfo}">`
      + beam
      + '<ellipse cx="48" cy="56.5" rx="18" ry="5.5" fill="#334155" stroke="#94a3b8" stroke-width="1.2"/>'
      + '<ellipse cx="48" cy="57.5" rx="9" ry="2.8" fill="#22d3ee"/>'
      + `<ellipse cx="48" cy="48.5" rx="34" ry="12.5" fill="url(#${p}saucer)" stroke="#ffffff" stroke-width="1.8"/>`
      + `<path d="M16 48.5 Q48 59.5 80 48.5 Q48 54.5 16 48.5 Z" fill="url(#${p}rim)"/>`
      + `<g class="${cAlien}">`
      + '<ellipse cx="48" cy="39" rx="7.5" ry="6.8" fill="#4ade80" stroke="#15803d" stroke-width="1.1"/>'
      + '<line x1="48" y1="32.2" x2="48" y2="27.5" stroke="#4ade80" stroke-width="1.6" stroke-linecap="round"/>'
      + '<circle cx="48" cy="26.8" r="1.8" fill="#fde047"/>'
      + '<ellipse cx="45" cy="38.5" rx="2.1" ry="2.6" fill="#0f172a"/>'
      + '<ellipse cx="51" cy="38.5" rx="2.1" ry="2.6" fill="#0f172a"/>'
      + '<circle cx="45.6" cy="37.6" r="0.75" fill="#ffffff"/>'
      + '<circle cx="51.6" cy="37.6" r="0.75" fill="#ffffff"/>'
      + '</g>'
      + `<path d="M29 44.5 C29 29, 37.5 21.5, 48 21.5 C58.5 21.5, 67 29, 67 44.5 Q48 49.5 29 44.5 Z" fill="url(#${p}dome)" stroke="#e0f2fe" stroke-width="1.6"/>`
      + '<path d="M35 31 C37 26.5, 41 24.5, 45 24" fill="none" stroke="rgba(255,255,255,0.75)" stroke-width="2.4" stroke-linecap="round"/>'
      + `<circle class="${cL1}" cx="24" cy="49.5" r="2.7" fill="#fde047" stroke="#ffffff" stroke-width="0.7"/>`
      + `<circle class="${cL2}" cx="35.5" cy="53" r="2.7" fill="#38bdf8" stroke="#ffffff" stroke-width="0.7"/>`
      + `<circle class="${cL1}" cx="48" cy="54.2" r="2.7" fill="#fde047" stroke="#ffffff" stroke-width="0.7"/>`
      + `<circle class="${cL2}" cx="60.5" cy="53" r="2.7" fill="#38bdf8" stroke="#ffffff" stroke-width="0.7"/>`
      + `<circle class="${cL1}" cx="72" cy="49.5" r="2.7" fill="#fde047" stroke="#ffffff" stroke-width="0.7"/>`
      + '</g></svg></div>';
  }

  // suv
  const cSuv = staticPreview ? '' : 'pb-anim-suv';
  const cD1 = staticPreview ? '' : 'pb-anim-dust-1';
  const cD2 = staticPreview ? '' : 'pb-anim-dust-2';
  const dust = staticPreview
    ? ''
    : `<circle class="${cD1}" cx="40" cy="76" r="4.8" fill="rgba(226,232,240,0.52)"/>`
      + `<circle class="${cD2}" cx="56" cy="77" r="5.2" fill="rgba(226,232,240,0.44)"/>`;
  return `<div class="playback-marker-wrap" style="width:${size}px;height:${size}px">`
    + `<svg class="playback-marker-rot" width="${size}" height="${size}" viewBox="0 0 96 96" aria-hidden="true">`
    + '<defs>'
    + `<linearGradient id="${p}car" x1="0" y1="0" x2="0" y2="1">`
    + '<stop offset="0%" stop-color="#f87171"/>'
    + '<stop offset="48%" stop-color="#dc2626"/>'
    + '<stop offset="100%" stop-color="#7f1d1d"/>'
    + '</linearGradient>'
    + `<linearGradient id="${p}win" x1="0" y1="0" x2="1" y2="1">`
    + '<stop offset="0%" stop-color="#e0f2fe"/>'
    + '<stop offset="55%" stop-color="#38bdf8"/>'
    + '<stop offset="100%" stop-color="#0f172a"/>'
    + '</linearGradient>'
    + '</defs>'
    + dust
    + `<g class="${cSuv}">`
    + '<rect x="26.5" y="25" width="4.5" height="12" rx="2" fill="#0f172a"/>'
    + '<rect x="65" y="25" width="4.5" height="12" rx="2" fill="#0f172a"/>'
    + '<rect x="26.5" y="53" width="4.5" height="12" rx="2" fill="#0f172a"/>'
    + '<rect x="65" y="53" width="4.5" height="12" rx="2" fill="#0f172a"/>'
    + `<rect x="30" y="18" width="36" height="53" rx="8.5" fill="url(#${p}car)" stroke="#ffffff" stroke-width="1.6"/>`
    + '<line x1="39" y1="21" x2="39" y2="28" stroke="rgba(255,255,255,0.3)" stroke-width="1.2"/>'
    + '<line x1="57" y1="21" x2="57" y2="28" stroke="rgba(255,255,255,0.3)" stroke-width="1.2"/>'
    + `<rect x="34.5" y="28.5" width="27" height="11.5" rx="3" fill="url(#${p}win)"/>`
    + '<rect x="34.5" y="42" width="27" height="20" rx="3.5" fill="#ef4444" stroke="rgba(255,255,255,0.45)" stroke-width="1"/>'
    + '<line x1="38" y1="45" x2="58" y2="45" stroke="#1e293b" stroke-width="1.8" stroke-linecap="round"/>'
    + '<line x1="38" y1="52" x2="58" y2="52" stroke="#1e293b" stroke-width="1.8" stroke-linecap="round"/>'
    + '<line x1="38" y1="59" x2="58" y2="59" stroke="#1e293b" stroke-width="1.8" stroke-linecap="round"/>'
    + '<rect x="42" y="70.5" width="12" height="5.5" rx="2.2" fill="#1e293b" stroke="#cbd5e1" stroke-width="1"/>'
    + '<rect x="33" y="19.5" width="7.5" height="3" rx="1.4" fill="#fef08a"/>'
    + '<rect x="55.5" y="19.5" width="7.5" height="3" rx="1.4" fill="#fef08a"/>'
    + '<rect x="33" y="67.5" width="6.5" height="2.4" rx="1" fill="#fca5a5"/>'
    + '<rect x="56.5" y="67.5" width="6.5" height="2.4" rx="1" fill="#fca5a5"/>'
    + '</g></svg></div>';
}

export const PLAYBACK_SPRITE_FRAME_COUNT = 4;

/**
 * Returns standalone SVG markup (with xmlns) for a specific animation keyframe (0..3),
 * suitable for baking into crisp 2x WebGL symbol sprites in 3D mode.
 * @param {string} styleId
 * @param {number} [size]
 * @param {number} [frame]
 */
export function playbackMarkerSvgMarkup(styleId, size = 96, frame = 0) {
  const id = normalizePlaybackMarkerStyle(styleId);
  const f = ((Math.floor(Number(frame) || 0) % PLAYBACK_SPRITE_FRAME_COUNT) + PLAYBACK_SPRITE_FRAME_COUNT) % PLAYBACK_SPRITE_FRAME_COUNT;
  const html = playbackMarkerHtml(id, { size, staticPreview: false });
  const start = html.indexOf('<svg');
  const end = html.lastIndexOf('</svg>');
  if (start < 0 || end < 0) return '';
  let raw = html.slice(start, end + 6);
  if (!raw.includes('xmlns=')) {
    raw = raw.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  }

  // Inject deterministic per-frame SVG transforms/opacities so 3D WebGL sprites stay lively at 0 CSS cost.
  if (id === 'hiker') {
    const bob = [0, -2.4, 0, -2.4][f];
    const legF = [14, 0, -14, 0][f];
    const legB = [-14, 0, 14, 0][f];
    const pole = [11, 0, -10, 0][f];
    raw = raw
      .replace('class="pb-anim-bob"', `transform="translate(0 ${bob})"`)
      .replace('class="pb-anim-leg-f"', `transform="rotate(${legF} 48 51)"`)
      .replace('class="pb-anim-leg-b"', `transform="rotate(${legB} 48 51)"`)
      .replace('class="pb-anim-pole"', `transform="rotate(${pole} 52 36)"`);
  } else if (id === 'runner') {
    const bob = [-0.8, -3.4, -0.8, -3.4][f];
    const runF = [20, 0, -20, 0][f];
    const runB = [-22, 0, 22, 0][f];
    const armF = [-16, 0, 16, 0][f];
    const w1 = [0.85, 0.25, 0.65, 0.15][f];
    const w2 = [0.25, 0.85, 0.2, 0.65][f];
    const w3 = [0.6, 0.2, 0.85, 0.3][f];
    const wx = [-2, -6, -1, -5][f];
    raw = raw
      .replace('class="pb-anim-bob"', `transform="translate(0 ${bob})"`)
      .replace('class="pb-anim-run-f"', `transform="rotate(${runF} 49 50)"`)
      .replace('class="pb-anim-run-b"', `transform="rotate(${runB} 47 50)"`)
      .replace('class="pb-anim-arm-f"', `transform="rotate(${armF} 54 36)"`)
      .replace('class="pb-anim-wind-1"', `opacity="${w1}" transform="translate(${wx} 0)"`)
      .replace('class="pb-anim-wind-2"', `opacity="${w2}" transform="translate(${wx - 2} 0)"`)
      .replace('class="pb-anim-wind-3"', `opacity="${w3}" transform="translate(${wx + 1} 0)"`);
  } else if (id === 'cyclist') {
    const deg = f * 22.5;
    const bounce = [0, -1.2, 0, -0.8][f];
    raw = raw
      .replace('class="pb-anim-bike"', `transform="translate(0 ${bounce})"`)
      .replace('class="pb-anim-wheel-l"', `transform="rotate(${deg} 28 63)"`)
      .replace('class="pb-anim-wheel-r"', `transform="rotate(${deg} 68 63)"`);
  } else if (id === 'ufo') {
    const hover = [-2.2, 0, 2.2, 0][f];
    const beamOp = [0.85, 0.55, 0.32, 0.62][f];
    const alienY = [-1.6, 0, -1.6, 0.4][f];
    const l1Op = [1, 0.45, 0.35, 0.85][f];
    const l2Op = [0.35, 0.9, 1, 0.45][f];
    raw = raw
      .replace('class="pb-anim-ufo"', `transform="translate(0 ${hover})"`)
      .replace('class="pb-anim-ufo-beam"', `opacity="${beamOp}"`)
      .replace('class="pb-anim-alien"', `transform="translate(0 ${alienY})"`)
      .replaceAll('class="pb-anim-ufo-l1"', `opacity="${l1Op}"`)
      .replaceAll('class="pb-anim-ufo-l2"', `opacity="${l2Op}"`);
  } else if (id === 'pulse') {
    const beamOp = [0.92, 0.74, 0.56, 0.78][f];
    const ringR = [15, 19.5, 24, 28][f];
    const ringOp = [0.86, 0.56, 0.28, 0.08][f];
    raw = raw
      .replace('class="pb-anim-beam"', `opacity="${beamOp}"`)
      .replace('class="pb-anim-ring" cx="48" cy="52" r="15"', `cx="48" cy="52" r="${ringR}" opacity="${ringOp}"`);
  } else if (id === 'suv') {
    const bounce = [0, -1.3, 0.6, -0.9][f];
    const d1Op = [0.65, 0.35, 0.15, 0.48][f];
    const d2Op = [0.22, 0.58, 0.4, 0.14][f];
    const d1Y = [0, 3, 6, 1.5][f];
    const d2Y = [4, 0, 2.5, 5.5][f];
    raw = raw
      .replace('class="pb-anim-suv"', `transform="translate(0 ${bounce})"`)
      .replace('class="pb-anim-dust-1"', `opacity="${d1Op}" transform="translate(0 ${d1Y})"`)
      .replace('class="pb-anim-dust-2"', `opacity="${d2Op}" transform="translate(0 ${d2Y})"`);
  }
  return raw;
}

/**
 * Returns trusted static markup for a GPU-composited soft radial terrain shadow in 3D (zero blur filter).
 * @param {string} styleId
 */
export function playback3DShadowHtml(styleId) {
  const meta = getPlaybackMarkerMeta(styleId);
  const aerialClass = meta.aerial ? ' is-aerial' : '';
  return `<div class="pb3d-shadow-wrap${aerialClass}"><div class="pb3d-shadow-oval"></div></div>`;
}

/**
 * Returns trusted static SVG markup for the clean frameless 3D playback actor.
 * @param {string} styleId
 */
export function playback3DActorHtml(styleId) {
  const meta = getPlaybackMarkerMeta(styleId);
  const modeClass = meta.aerial ? ' is-aerial' : ' is-grounded';
  return `<div class="pb3d-actor-pose${modeClass}"><div class="pb3d-actor-float">${playbackMarkerHtml(styleId, { size: 40, staticPreview: false })}</div></div>`;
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
