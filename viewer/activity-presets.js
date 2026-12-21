/** Common outdoor activity type presets (stored as canonical keys; custom free text is also accepted). */
export const ACTIVITY_TYPE_PRESETS = Object.freeze([
  'hiking',
  'mountaineering',
  'trail_running',
  'cycling',
  'camping',
  'other',
]);

/**
 * Returns the canonical preset key if value matches a known activity preset, otherwise null.
 * @param {string | null | undefined} value
 * @returns {string | null}
 */
export function matchActivityPreset(value) {
  if (!value) return null;
  const normalized = String(value).trim().toLowerCase().replace(/[\s-]+/g, '_');
  return ACTIVITY_TYPE_PRESETS.includes(normalized) ? normalized : null;
}
