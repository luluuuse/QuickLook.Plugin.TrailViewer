// Lightweight structured diagnostic ring buffer and runtime invariant assertions.
// Never throws and truncates payloads so boundary failures stay locatable without leaking large data.

const MAX_DIAGNOSTICS = 50;
const MAX_STRING_LENGTH = 160;

/**
 * @typedef {{
 *   ts: string,
 *   category: string,
 *   code: string,
 *   context: Record<string, string | number | boolean | null>,
 * }} DiagnosticEntry
 */

/** @type {DiagnosticEntry[]} */
const entries = [];

/**
 * @param {unknown} value
 * @returns {string | number | boolean | null}
 */
function sanitizeValue(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : String(value);
  const text = String(value);
  return text.length > MAX_STRING_LENGTH ? `${text.slice(0, MAX_STRING_LENGTH)}…` : text;
}

/**
 * @param {Record<string, unknown> | undefined} context
 * @returns {Record<string, string | number | boolean | null>}
 */
function sanitizeContext(context) {
  /** @type {Record<string, string | number | boolean | null>} */
  const out = {};
  if (!context || typeof context !== 'object') return out;
  for (const [key, value] of Object.entries(context)) {
    out[key] = sanitizeValue(value);
  }
  return out;
}

/**
 * Records a structured diagnostic event into the bounded in-memory ring buffer.
 * @param {string} category
 * @param {string} code
 * @param {Record<string, unknown>} [context]
 * @returns {DiagnosticEntry}
 */
export function recordDiagnostic(category, code, context) {
  const entry = {
    ts: new Date().toISOString(),
    category: String(category || 'runtime'),
    code: String(code || 'unknown'),
    context: sanitizeContext(context),
  };
  entries.push(entry);
  if (entries.length > MAX_DIAGNOSTICS) {
    entries.splice(0, entries.length - MAX_DIAGNOSTICS);
  }
  return entry;
}

/**
 * Checks a runtime invariant. Records a structured diagnostic on violation without crashing preview rendering.
 * @param {unknown} condition
 * @param {string} code
 * @param {Record<string, unknown>} [context]
 * @returns {boolean}
 */
export function assertInvariant(condition, code, context) {
  if (condition) return true;
  const entry = recordDiagnostic('invariant', code, context);
  if (typeof console !== 'undefined' && typeof console.warn === 'function') {
    console.warn(`[TrailViewer:${entry.category}] ${entry.code}`, entry.context);
  }
  return false;
}

/** @returns {DiagnosticEntry[]} */
export function getDiagnostics() {
  return entries.map((entry) => ({ ...entry, context: { ...entry.context } }));
}

export function clearDiagnostics() {
  entries.length = 0;
}
