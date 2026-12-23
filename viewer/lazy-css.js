// On-demand stylesheet loader for secondary panels (layer settings, photo viewer, command palette, editor, recap, 3D).
// Ensures each stylesheet is injected once, resolves when ready, and cleans up on error so retries succeed.

/** @type {Map<string, Promise<void>>} */
const loadedHrefs = new Map();

/**
 * @param {string} href
 * @param {{ id?: string, dataAttr?: string }} [opts]
 * @returns {Promise<void>}
 */
export function ensureStylesheet(href, opts = {}) {
  if (typeof document === 'undefined') return Promise.resolve();
  const cached = loadedHrefs.get(href);
  if (cached) return cached;
  const existing = (opts.id ? document.getElementById(opts.id) : null)
    || document.querySelector(`link[rel="stylesheet"][href="${href}"]`);
  if (existing) {
    const done = Promise.resolve();
    loadedHrefs.set(href, done);
    return done;
  }
  /** @type {Promise<void>} */
  const promise = new Promise((resolve) => {
    const link = document.createElement('link');
    if (opts.id) link.id = opts.id;
    if (opts.dataAttr) link.dataset[opts.dataAttr] = '1';
    link.rel = 'stylesheet';
    link.href = href;
    link.onload = () => resolve();
    link.onerror = () => {
      loadedHrefs.delete(href);
      link.remove();
      resolve();
    };
    document.head.append(link);
  });
  loadedHrefs.set(href, promise);
  return promise;
}
