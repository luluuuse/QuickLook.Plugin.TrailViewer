// On-demand stylesheet loader for secondary panels (layer settings, photo viewer, command palette).
// Ensures each stylesheet is injected once and resolves when ready so panels open without FOUC.

const loadedHrefs = new Map();

/** @param {string} href */
export function ensureStylesheet(href) {
  if (typeof document === 'undefined') return Promise.resolve();
  if (loadedHrefs.has(href)) return loadedHrefs.get(href);
  const existing = document.querySelector(`link[rel="stylesheet"][href="${href}"]`);
  if (existing) {
    const done = Promise.resolve();
    loadedHrefs.set(href, done);
    return done;
  }
  /** @type {Promise<void>} */
  const promise = new Promise((resolve) => {
    const link = document.createElement('link');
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
