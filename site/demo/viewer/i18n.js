// Interface language. Every word the viewer writes for the user comes from here, so a switch is one flag:
// the page re-renders its own text and the map keeps its view.
//
// Dictionaries are split by language (en/zh) and feature domain (core/editor/recap) so first paint only
// loads the active language's core table. Secondary domains load on demand before their UI mounts.

import { readStored, writeStored } from './storage.js?v=aa8ce130';

const STORAGE_KEY = 'lang';
const LANGS = ['en', 'zh'];

/**
 * A language named in itself, not in the interface language: "English" stays English on a Chinese page and
 * "中文" stays Chinese on an English one.
 */
export const LANG_NAMES = { zh: '中文', en: 'English' };

const DICT = { en: {}, zh: {} };
const loadedCore = new Set();
const loadedDomainLang = new Set();
const activeDomains = new Set();
let langSwitchToken = 0;

function loadDictChunk(domain, code) {
  if (domain === 'core') {
    return code === 'zh' ? import('./i18n-core-zh.js?v=aa8ce130') : import('./i18n-core-en.js?v=aa8ce130');
  }
  if (domain === 'editor') {
    return code === 'zh' ? import('./i18n-editor-zh.js?v=aa8ce130') : import('./i18n-editor-en.js?v=aa8ce130');
  }
  if (domain === 'recap') {
    return code === 'zh' ? import('./i18n-recap-zh.js?v=aa8ce130') : import('./i18n-recap-en.js?v=aa8ce130');
  }
  return Promise.resolve({ default: {} });
}

async function ensureCore(code) {
  if (loadedCore.has(code)) return;
  const mod = await loadDictChunk('core', code);
  Object.assign(DICT[code], mod.default || {});
  loadedCore.add(code);
}

async function ensureDomainForLang(domain, code) {
  const key = `${domain}:${code}`;
  if (loadedDomainLang.has(key)) return;
  const mod = await loadDictChunk(domain, code);
  Object.assign(DICT[code], mod.default || {});
  loadedDomainLang.add(key);
}

export async function ensureI18nDomain(domain) {
  if (domain !== 'editor' && domain !== 'recap') return;
  activeDomains.add(domain);
  await ensureDomainForLang(domain, lang);
}

// English counts as the fallback for anything a translation forgets, so a missing key never shows up raw.
const COUNTS = {
  en: {
    track: ['track', 'tracks'], segment: ['segment', 'segments'], route: ['route', 'routes'],
    area: ['area', 'areas'], waypoint: ['waypoint', 'waypoints'], photo: ['photo', 'photos'],
    pin: ['waypoint', 'waypoints'],
  },
  zh: {
    track: ['条轨迹', '条轨迹'], segment: ['段', '段'], route: ['条路线', '条路线'],
    area: ['个区域', '个区域'], waypoint: ['个航点', '个航点'], photo: ['张照片', '张照片'],
    pin: ['个航点', '个航点'],
  },
};

function detect() {
  // The host passes its durable preference in the URL because localStorage is per origin, and the viewer
  // origin changes with every release.
  try {
    const fromHost = new URLSearchParams(location.search).get('lang');
    if (fromHost && LANGS.includes(fromHost)) return fromHost;
  } catch {
    // Keep the normal detection below.
  }
  const saved = readStored(STORAGE_KEY);
  if (saved && LANGS.includes(saved)) return saved;
  const languages = typeof navigator === 'undefined'
    ? []
    : navigator.languages || [navigator.language || ''];
  for (const tag of languages) {
    if (typeof tag === 'string' && tag.toLowerCase().startsWith('zh')) return 'zh';
  }
  return 'en';
}

let lang = detect();
const listeners = new Set();

// Load only the initial language's core dictionary before first paint.
await ensureCore(lang);

export const getLang = () => lang;
export const isChinese = () => lang === 'zh';

export function onLangChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function setLang(next) {
  if (!LANGS.includes(next) || next === lang) return false;
  writeStored(STORAGE_KEY, next);
  const allLoaded = loadedCore.has(next)
    && [...activeDomains].every((d) => loadedDomainLang.has(`${d}:${next}`));
  if (allLoaded) {
    lang = next;
    for (const fn of listeners) fn(lang);
    return true;
  }
  const token = ++langSwitchToken;
  const tasks = [ensureCore(next), ...[...activeDomains].map((d) => ensureDomainForLang(d, next))];
  Promise.all(tasks).then(() => {
    if (token !== langSwitchToken) return;
    lang = next;
    for (const fn of listeners) fn(lang);
  }).catch(() => {
    // Keep current language if dynamic chunk fails to load.
  });
  return true;
}

/** Looks the text up; a function value gets the values, a string has {placeholders} filled in. */
export function t(key, values) {
  const table = DICT[lang] || DICT.en;
  const entry = Object.hasOwn(table, key)
    ? table[key]
    : (Object.hasOwn(DICT.en, key) ? DICT.en[key] : undefined);
  if (entry === undefined) return key;
  if (typeof entry === 'function') return entry(values || {});
  if (!values) return entry;
  return entry.replace(/\{(\w+)\}/g, (whole, name) => (Object.hasOwn(values, name) ? String(values[name]) : whole));
}

/** "3 photos" / "3 张照片" - the plural lives in the dictionary, not in a suffix rule. */
export function units(n, kind) {
  const langCounts = COUNTS[lang] || COUNTS.en;
  const pair = (Object.hasOwn(langCounts, kind) ? langCounts[kind] : null)
    || (Object.hasOwn(COUNTS.en, kind) ? COUNTS.en[kind] : null)
    || [kind, kind];
  return `${n.toLocaleString()} ${pair[n === 1 ? 0 : 1]}`;
}
