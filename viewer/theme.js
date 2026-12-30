import { readStored, writeStored } from './storage.js';
import { notifyParentThemeSync } from './web-bridge.js';

export const THEME_KEY = 'theme';
export const THEMES = Object.freeze(['classic', 'ios', 'nordic', 'forest', 'slate', 'desert', 'swiss']);
export const DEFAULT_THEME = 'classic';

export const GLASS_TINT_LIGHT_KEY = 'glassTintLight';
export const GLASS_TINT_DARK_KEY = 'glassTintDark';
export const GLASS_TINT_MIN = 0;
export const GLASS_TINT_MAX = 1.5;
export const GLASS_TINT_DEFAULT = 1;

/** @param {string | null | undefined} value */
export function normalizeTheme(value) {
  return typeof value === 'string' && THEMES.includes(value) ? value : null;
}

/** @param {string | number | null | undefined} value */
export function normalizeGlassTint(value) {
  if (value === null || value === undefined || value === '') return null;
  const num = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isFinite(num)) return null;
  const clamped = Math.min(GLASS_TINT_MAX, Math.max(GLASS_TINT_MIN, num));
  return Math.round(clamped * 100) / 100;
}

/** @param {number} value */
export function formatGlassTint(value) {
  const normalized = normalizeGlassTint(value);
  return String(normalized ?? GLASS_TINT_DEFAULT);
}

/** @param {'light' | 'dark' | string} tone */
function normalizeTone(tone) {
  return tone === 'light' ? 'light' : 'dark';
}

/** @param {URLSearchParams | null} [params] */
export function savedTheme(params = null) {
  const fromHost = normalizeTheme(params?.get(THEME_KEY));
  if (fromHost) return fromHost;
  return normalizeTheme(readStored(THEME_KEY)) || DEFAULT_THEME;
}

/** @param {'light' | 'dark'} tone @param {URLSearchParams | null} [params] */
export function savedGlassTint(tone, params = null) {
  const key = normalizeTone(tone) === 'light' ? GLASS_TINT_LIGHT_KEY : GLASS_TINT_DARK_KEY;
  const fromHost = normalizeGlassTint(params?.get(key));
  if (fromHost !== null) return fromHost;
  const fromStorage = normalizeGlassTint(readStored(key));
  return fromStorage !== null ? fromStorage : GLASS_TINT_DEFAULT;
}

let activeTheme = DEFAULT_THEME;
const activeGlassTint = {
  light: GLASS_TINT_DEFAULT,
  dark: GLASS_TINT_DEFAULT,
};
let themeSwitchTimer = 0;
const listeners = new Set();
const glassTintListeners = new Set();

export function getTheme() {
  return activeTheme;
}

/** @param {'light' | 'dark' | string} tone */
export function getGlassTint(tone) {
  return activeGlassTint[normalizeTone(tone)];
}

const LIGHT_THEMES = new Set(['swiss', 'nordic']);
const SHELL_THEME_CHROME = Object.freeze({
  swiss: { dark: false, color: '#f7f5ef' },
  nordic: { dark: false, color: '#f6f8fb' },
  slate: { dark: true, color: '#0f141c' },
  classic: { dark: true, color: '#101319' },
  forest: { dark: true, color: '#0e1512' },
  desert: { dark: true, color: '#171310' },
});

function syncViewerColorScheme(theme, mapTone) {
  const isLight = LIGHT_THEMES.has(theme) || (theme === 'ios' && mapTone === 'light');
  if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
    const scheme = isLight ? 'only light' : 'dark';
    const meta = document.getElementById('viewerColorScheme');
    if (meta) meta.setAttribute('content', scheme);
  }
  if (typeof window !== 'undefined' && !window.chrome?.webview) {
    const edgeTop = typeof document !== 'undefined' && document.documentElement?.dataset?.edgeTop === '1';
    let spec;
    if (edgeTop) {
      // In transparent edge-to-edge mode the live map sits directly behind the status bar:
      // match status-bar icon contrast to the basemap luminance (white icons on satellite, dark on topo/road).
      spec = mapTone === 'light'
        ? { dark: false, color: '#f7f5ef' }
        : { dark: true, color: '#0f141c' };
    } else if (theme === 'ios') {
      spec = isLight ? { dark: false, color: '#f5f7fa' } : { dark: true, color: '#10141c' };
    } else {
      spec = SHELL_THEME_CHROME[theme] || SHELL_THEME_CHROME.classic;
    }
    notifyParentThemeSync(spec);
  }
}

/** @param {'light' | 'dark' | string | null} [toneOverride] */
export function syncGlassTint(toneOverride = null) {
  if (typeof document === 'undefined' || !document.documentElement) return;
  const tone = normalizeTone(toneOverride || document.documentElement.dataset.mapTone || 'dark');
  document.documentElement.style.setProperty('--lg-tint-scale', formatGlassTint(activeGlassTint[tone]));
  syncViewerColorScheme(activeTheme, tone);
}

/** @param {string} theme */
export function applyTheme(theme) {
  const resolved = normalizeTheme(theme) || DEFAULT_THEME;
  activeTheme = resolved;
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.dataset.theme = resolved;
  }
  syncGlassTint();
  return resolved;
}

/** @param {URLSearchParams | null} [params] */
export function initTheme(params = null) {
  activeGlassTint.light = savedGlassTint('light', params);
  activeGlassTint.dark = savedGlassTint('dark', params);
  return applyTheme(savedTheme(params));
}

/** @param {'light' | 'dark' | string} tone @param {string | number} next @param {{ remember?: boolean }} [options] */
export function setGlassTint(tone, next, { remember = true } = {}) {
  const targetTone = normalizeTone(tone);
  const resolved = normalizeGlassTint(next);
  if (resolved === null) return false;
  if (resolved === activeGlassTint[targetTone]) {
    syncGlassTint();
    return false;
  }
  activeGlassTint[targetTone] = resolved;
  if (remember) {
    const key = targetTone === 'light' ? GLASS_TINT_LIGHT_KEY : GLASS_TINT_DARK_KEY;
    writeStored(key, formatGlassTint(resolved));
  }
  syncGlassTint();
  for (const listener of glassTintListeners) listener(targetTone, resolved);
  return true;
}

/** @param {(tone: 'light' | 'dark', value: number) => void} listener */
export function onGlassTintChange(listener) {
  glassTintListeners.add(listener);
  return () => glassTintListeners.delete(listener);
}

/** @param {string} next @param {{ remember?: boolean }} [options] */
export function setTheme(next, { remember = true } = {}) {
  const resolved = normalizeTheme(next);
  if (!resolved || resolved === activeTheme) return false;
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.classList.add('is-theme-switching');
    clearTimeout(themeSwitchTimer);
    themeSwitchTimer = setTimeout(() => {
      document.documentElement.classList.remove('is-theme-switching');
      themeSwitchTimer = 0;
    }, 180);
  }
  applyTheme(resolved);
  if (remember) writeStored(THEME_KEY, resolved);
  for (const listener of listeners) listener(resolved);
  return true;
}

/** @param {(theme: string) => void} listener */
export function onThemeChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
