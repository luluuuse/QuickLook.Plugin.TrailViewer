/** Common outdoor activity type presets shown as quick-pick chips in the metadata editor. */
export const ACTIVITY_TYPE_PRESETS = Object.freeze([
  'hiking',
  'mountaineering',
  'trail_running',
  'cycling',
  'camping',
  'other',
]);

/** All canonical activity types with built-in localized labels (editor presets + common FIT/TCX sports). */
export const KNOWN_ACTIVITY_TYPES = Object.freeze([
  ...ACTIVITY_TYPE_PRESETS,
  'running',
  'walking',
  'swimming',
  'cross_country_skiing',
  'alpine_skiing',
  'snowboarding',
  'rowing',
  'paddling',
  'e_biking',
  'rock_climbing',
  'snowshoeing',
  'stand_up_paddleboarding',
  'kayaking',
]);

/**
 * Normalizes an activity type label into canonical snake_case.
 * @param {string | null | undefined} value
 * @returns {string}
 */
function normalizeActivityKey(value) {
  if (!value) return '';
  return String(value).trim().toLowerCase().replace(/[\s-]+/g, '_');
}

/**
 * Returns the canonical preset key if value matches one of the editor's quick-pick presets, otherwise null.
 * @param {string | null | undefined} value
 * @returns {string | null}
 */
export function matchActivityPreset(value) {
  const normalized = normalizeActivityKey(value);
  return normalized && ACTIVITY_TYPE_PRESETS.includes(normalized) ? normalized : null;
}

/**
 * Returns the canonical key if value matches any known localized activity type, otherwise null.
 * @param {string | null | undefined} value
 * @returns {string | null}
 */
export function matchActivityType(value) {
  const normalized = normalizeActivityKey(value);
  return normalized && KNOWN_ACTIVITY_TYPES.includes(normalized) ? normalized : null;
}
