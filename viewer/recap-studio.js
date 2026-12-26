// Lazy-loaded Annual Trail Recap studio modal.
// Handles preview carousel, year/skin/cover-label/privacy controls,
// visual "看图识线" naming workbench with AI batch copy/paste, and PNG export.

import { formatDistance, formatElevation, formatSpeed, getUnitSystem } from './format.js';
import { ensureStylesheet } from './lazy-css.js';
import { iconElement } from './icons.js';
import { buildRecapDataset, ensureRecapGeoMaps, extractRecapTrack } from './recap-analysis.js';
import { buildStandardTrackFileName, needsStandardRename } from './recap-regions.js';
import {
  applySavedTrackNames,
  flushPeakStore,
  formatAiExportList,
  loadHostPeakStore,
  parseAndApplyAiBatchImport,
  saveCustomName,
} from './recap-geocode.js';
import {
  hasPromptedCloudShare,
  isCloudShareEnabled,
  markCloudSharePrompted,
  setCloudShareEnabled,
  syncCloudShardsForTracks,
} from './recap-cloud.js';
import { buildRecapCards, clearRecapRenderCaches, ensureHardestTrackDem, renderRecapCardCanvas } from './recap-render.js';

const RECAP_CSS_ID = 'recap-stylesheet';
const CLOSE_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>';
const PREV_ICON = '<svg viewBox="0 0 16 16" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3.5L5.5 8 10 12.5"/></svg>';
const NEXT_ICON = '<svg viewBox="0 0 16 16" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3.5L10.5 8 6 12.5"/></svg>';
const SAVE_ONE_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.5v7.5m0 0L5.2 7.2M8 10l2.8-2.8M3 12.8h10"/></svg>';
const SAVE_ALL_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="4.5" width="9" height="9" rx="1.6"/><path d="M5.5 4.5V3.1A1.6 1.6 0 0 1 7.1 1.5h5.8a1.6 1.6 0 0 1 1.6 1.6v5.8a1.6 1.6 0 0 1-1.6 1.6h-1.4"/></svg>';

let activeClose = null;
/** @type {(() => boolean) | null} */
let activeEscapeHandler = null;
/** @type {((opts?: { zh?: boolean }) => void) | null} */
let activeRefreshHandler = null;
let openToken = 0;
/** @type {WeakMap<object, { key: string, value: any }>} */
const extractedTrackCache = new WeakMap();

function yieldFrame() {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve(undefined));
    else setTimeout(() => resolve(undefined), 0);
  });
}

function getOrExtractTrack(item, idx) {
  const parsed = item?.parsed;
  const cacheKey = `${item?.id ?? ''}|${item?.name ?? ''}|${item?.isPrimary ? '1' : '0'}`;
  if (parsed && typeof parsed === 'object') {
    const cached = extractedTrackCache.get(parsed);
    if (cached && cached.key === cacheKey) return cached.value;
    const extracted = extractRecapTrack(item, idx);
    extractedTrackCache.set(parsed, { key: cacheKey, value: extracted });
    return extracted;
  }
  return extractRecapTrack(item, idx);
}

export function isRecapStudioOpen() {
  return typeof activeClose === 'function';
}

export function handleRecapEscape() {
  return typeof activeEscapeHandler === 'function' ? activeEscapeHandler() : false;
}

export function refreshRecapStudio(opts = {}) {
  activeRefreshHandler?.(opts);
}

function base64Of(bytes) {
  let text = '';
  const step = 0x8000;
  for (let index = 0; index < bytes.length; index += step) {
    text += String.fromCharCode.apply(null, bytes.subarray(index, index + step));
  }
  return btoa(text);
}

function postChunkedPng(post, bytes, fileName) {
  const data = base64Of(bytes);
  const chunk = 1 << 18;
  const chunks = Math.ceil(data.length / chunk);
  const id = `recap-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  post(`export\t${id}\t${chunks}\t${encodeURIComponent(fileName)}`);
  for (let index = 0, offset = 0; offset < data.length; index += 1, offset += chunk) {
    post(`exportchunk\t${id}\t${index}\t${chunks}\t${data.slice(offset, offset + chunk)}`);
  }
  post(`exportdone\t${id}\t${chunks}`);
  return id;
}

function triggerBrowserDownload(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.append(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 1000);
}

function canvasToPngBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to encode PNG'));
    }, 'image/png');
  });
}

async function copyTextSafe(text) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.append(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}

function drawMiniTrackCanvas(polyline, accentColor) {
  const canvas = document.createElement('canvas');
  canvas.className = 'recap-name-thumb';
  const size = 84; // 2x HiDPI for 42x42 CSS box
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx || !Array.isArray(polyline) || polyline.length < 2) return canvas;

  const validPts = polyline.filter((p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lon));
  if (validPts.length < 2) return canvas;

  const unwrapped = [{ ...validPts[0] }];
  let lonOffset = 0;
  for (let i = 1; i < validPts.length; i++) {
    const diff = validPts[i].lon - validPts[i - 1].lon;
    if (diff > 180) lonOffset -= 360;
    else if (diff < -180) lonOffset += 360;
    unwrapped.push({ ...validPts[i], lon: validPts[i].lon + lonOffset });
  }
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  for (const p of unwrapped) {
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lon < minLon) minLon = p.lon;
    if (p.lon > maxLon) maxLon = p.lon;
  }
  const midLat = (minLat + maxLat) / 2;
  const cosLat = Math.max(0.25, Math.cos((midLat * Math.PI) / 180));
  const spanX = Math.max(1e-5, (maxLon - minLon) * cosLat);
  const spanY = Math.max(1e-5, maxLat - minLat);
  const pad = 12;
  const inner = size - pad * 2;
  const scale = Math.min(inner / spanX, inner / spanY);
  const ox = pad + (inner - spanX * scale) / 2;
  const oy = pad + (inner - spanY * scale) / 2;

  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = accentColor || '#38d39f';
  ctx.lineWidth = 4;
  ctx.beginPath();
  unwrapped.forEach((p, idx) => {
    const x = ox + (p.lon - minLon) * cosLat * scale;
    const y = oy + (maxLat - p.lat) * scale;
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
  return canvas;
}

function pickInitialYear(extracted) {
  const yearCounts = new Map();
  for (const tr of extracted) {
    if (Number.isInteger(tr.year)) {
      yearCounts.set(tr.year, (yearCounts.get(tr.year) || 0) + 1);
    }
  }
  if (yearCounts.size === 0) return 'all';
  if (yearCounts.size === 1) return [...yearCounts.keys()][0];
  let bestYear = 'all';
  let bestCount = 0;
  for (const [y, c] of yearCounts.entries()) {
    if (c > bestCount || (c === bestCount && typeof bestYear === 'number' && y > bestYear)) {
      bestYear = y;
      bestCount = c;
    }
  }
  return bestCount >= 3 ? bestYear : 'all';
}

function makeExportStamp() {
  const d = new Date();
  return [
    String(d.getHours()).padStart(2, '0'),
    String(d.getMinutes()).padStart(2, '0'),
    String(d.getSeconds()).padStart(2, '0'),
  ].join('');
}

function makeExportFileName(year, index, cardId, skinId, { coverLabelMode = 'date', showRegions = true, stamp = '' } = {}) {
  const yearTag = year === 'all' ? 'all' : String(year);
  const idx = String(index + 1).padStart(2, '0');
  const parts = [`TrailRecap-${yearTag}-${idx}-${cardId}-${skinId}`];
  if (cardId === 'cover') parts.push(coverLabelMode);
  if (!showRegions) parts.push('privacy');
  if (stamp) parts.push(stamp);
  return `${parts.join('-')}.png`;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

/**
 * Open the fullscreen Annual Trail Recap studio modal.
 * @param {{ tracks: any[], zh: boolean, t: (key: string, vars?: any) => string, post?: ((msg: string) => void) | null, showToast?: ((msg: string, ms?: number) => void) | null, copyText?: ((text: string) => Promise<void>) | null, awaitOverlayExport?: ((timeoutMs?: number) => Promise<string>) | null, syncTextInput?: (() => void) | null, onPreferenceChange?: (() => void) | null, renameTracks?: ((items: Array<{ sourceId: string, newBaseName: string }>) => Promise<any[]>) | null, onTrackRenamed?: ((sourceId: string, newName: string) => void) | null, onClosed?: (() => void) | null }} opts
 */
export async function openRecapStudio({
  tracks,
  zh: initialZh,
  t,
  post = null,
  showToast = null,
  copyText = null,
  awaitOverlayExport = null,
  syncTextInput = null,
  onPreferenceChange = null,
  renameTracks = null,
  onTrackRenamed = null,
  onClosed = null,
}) {
  let zh = Boolean(initialZh);
  const myToken = ++openToken;
  if (typeof activeClose === 'function') {
    activeClose();
    activeClose = null;
  }

  const rawTracks = Array.isArray(tracks) ? tracks : [];
  let uncachedCount = 0;
  for (const item of rawTracks) {
    const parsed = item?.parsed;
    const cacheKey = `${item?.id ?? ''}|${item?.name ?? ''}|${item?.isPrimary ? '1' : '0'}`;
    const cached = parsed && typeof parsed === 'object' ? extractedTrackCache.get(parsed) : null;
    if (!cached || cached.key !== cacheKey) uncachedCount += 1;
  }

  /** @type {HTMLDivElement | null} */
  let loadingBackdrop = null;
  let loadingCancelled = false;
  let loadingTextEl = null;
  const cleanupLoading = () => {
    if (loadingBackdrop) {
      loadingBackdrop.remove();
      loadingBackdrop = null;
    }
    if (activeClose === cancelLoading) activeClose = null;
    if (activeEscapeHandler === escapeLoading) activeEscapeHandler = null;
  };
  const releaseSuspendedMap = () => {
    if (document.body.classList.contains('is-recap-open')) {
      document.body.classList.remove('is-recap-open');
      onClosed?.();
    }
  };
  const cancelLoading = () => {
    loadingCancelled = true;
    cleanupLoading();
    releaseSuspendedMap();
    post?.('recap-state\t0');
  };
  const escapeLoading = () => {
    cancelLoading();
    return true;
  };

  if (uncachedCount > 8) {
    const backdrop = /** @type {HTMLDivElement} */ (createEl('div', 'recap-backdrop'));
    loadingBackdrop = backdrop;
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    const card = createEl('div', 'recap-loading-card');
    const spinner = createEl('div', 'recap-loading-spinner');
    loadingTextEl = createEl('div', 'recap-loading-text', t('recap.preparingProgress', { current: 0, total: rawTracks.length }));
    const cancelBtn = createEl('button', 'recap-toggle-btn recap-loading-cancel', t('recap.preparingCancel'));
    cancelBtn.type = 'button';
    cancelBtn.addEventListener('click', cancelLoading);
    card.append(spinner, loadingTextEl, cancelBtn);
    backdrop.append(card);
    document.body.classList.add('is-recap-open');
    document.body.append(backdrop);
    post?.('recap-state\t1');
    activeClose = cancelLoading;
    activeEscapeHandler = escapeLoading;
  }

  try {
    await Promise.all([ensureStylesheet('css/recap.css', { id: RECAP_CSS_ID }), loadHostPeakStore()]);
  } catch (err) {
    cleanupLoading();
    releaseSuspendedMap();
    post?.('recap-state\t0');
    throw err;
  }
  if (myToken !== openToken || loadingCancelled) {
    cleanupLoading();
    if (myToken === openToken) releaseSuspendedMap();
    return;
  }
  if (typeof activeClose === 'function' && activeClose !== cancelLoading) {
    activeClose();
    activeClose = null;
  }

  const extracted = [];
  /** @type {Array<{ name: string }>} */
  const invalidTracks = [];
  let sliceStart = performance.now();
  for (let idx = 0; idx < rawTracks.length; idx += 1) {
    if (loadingBackdrop && (idx === 0 || (performance.now() - sliceStart) >= 12)) {
      if (loadingTextEl) {
        loadingTextEl.textContent = t('recap.preparingProgress', { current: idx + 1, total: rawTracks.length });
      }
      await yieldFrame();
      sliceStart = performance.now();
      if (myToken !== openToken || loadingCancelled) {
        cleanupLoading();
        return;
      }
    }
    const tr = getOrExtractTrack(rawTracks[idx], idx);
    if (tr) {
      extracted.push(tr);
    } else {
      invalidTracks.push({
        name: String(rawTracks[idx]?.name || rawTracks[idx]?.rawFileName || `Track ${idx + 1}`)
          .replace(/\.(gpx|kml|kmz|fit|tcx|geojson)$/i, ''),
      });
    }
  }
  cleanupLoading();

  if (extracted.length === 0) {
    releaseSuspendedMap();
    post?.('recap-state\t0');
    showToast?.(t('recap.empty'), 3000);
    return;
  }

  // Apply persisted custom names and cached online peak resolutions before initial render
  applySavedTrackNames(extracted);

  let selectedYear = pickInitialYear(extracted);
  /** @type {'night' | 'swiss' | 'navy' | 'glass'} */
  let skinId = 'night';
  /** @type {'date' | 'clean' | 'name'} */
  let coverLabelMode = 'name';
  let showRegions = true;
  let activeIndex = 0;
  let exporting = false;
  let closed = false;
  let posterDirty = false;
  let demPendingRefresh = false;
  const cloudSyncController = new AbortController();
  /** @type {Map<string, HTMLCanvasElement>} */
  const miniThumbCache = new Map();
  let editorOpen = false;
  let cleanDrawerOpen = false;
  let onlyUnnamed = false;
  let batchOpen = false;
  let renameOpen = false;
  let deferredCloudEditorRefresh = false;
  let lightboxOpen = false;
  let zoomScale = 1;
  let panX = 0;
  let panY = 0;
  /** @type {Set<string>} */
  const includeExcludedIds = new Set();
  /** @type {Set<string>} */
  const keepVehicleIds = new Set();

  try {
    await ensureRecapGeoMaps();
  } catch (err) {
    cleanupLoading();
    releaseSuspendedMap();
    post?.('recap-state\t0');
    throw err;
  }
  if (myToken !== openToken || loadingCancelled) {
    cleanupLoading();
    if (myToken === openToken) releaseSuspendedMap();
    return;
  }
  let dataset = buildRecapDataset(extracted, { year: selectedYear, includeExcludedIds, keepVehicleIds });
  selectedYear = dataset.activeYear;
  let cards = buildRecapCards(dataset, zh);

  /** @type {Map<string, HTMLCanvasElement>} */
  const previewCache = new Map();
  /** @type {Map<string, HTMLCanvasElement>} */
  const fullCache = new Map();

  const backdrop = createEl('div', 'recap-backdrop');
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', t('recap.title'));

  const modal = createEl('div', 'recap-modal');

  // --- Header (single compact row: controls + pinned close) ---
  const header = createEl('div', 'recap-header');
  const closeBtn = createEl('button', 'recap-close-btn');
  closeBtn.type = 'button';
  closeBtn.innerHTML = CLOSE_ICON;
  closeBtn.title = t('recap.closeModalTitle');
  closeBtn.setAttribute('aria-label', t('recap.closeModalTitle'));

  const DISPLAY_OPTS_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="7" x2="20" y2="7"/><circle cx="9" cy="7" r="2.2" fill="var(--panel-solid)"/><line x1="4" y1="17" x2="20" y2="17"/><circle cx="15" cy="17" r="2.2" fill="var(--panel-solid)"/></svg>';
  const EDIT_NAMES_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>';
  const PRIVACY_OFF_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>';
  const PRIVACY_ON_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" y1="2" x2="22" y2="22"/></svg>';

  const controls = createEl('div', 'recap-controls');
  const yearGroup = createEl('div', 'recap-seg');
  const skinGroup = createEl('div', 'recap-seg recap-poster-ctrl');
  const divider1 = createEl('span', 'recap-controls-divider recap-display-divider');
  divider1.setAttribute('aria-hidden', 'true');
  const displayGroup = createEl('div', 'recap-display-group');
  const coverModeGroup = createEl('div', 'recap-seg has-cap recap-poster-ctrl');
  coverModeGroup.title = t('recap.coverLabelTitle');

  const regionBtn = createEl('button', 'recap-toggle-btn recap-icon-only-btn recap-poster-ctrl');
  regionBtn.type = 'button';
  displayGroup.append(coverModeGroup, regionBtn);

  let displayPopoverOpen = false;
  const displayTrigger = createEl('button', 'recap-toggle-btn recap-icon-only-btn recap-display-trigger recap-poster-ctrl');
  displayTrigger.type = 'button';
  displayTrigger.innerHTML = DISPLAY_OPTS_ICON;
  displayTrigger.title = t('recap.displaySettings');
  displayTrigger.setAttribute('aria-label', t('recap.displaySettings'));
  displayTrigger.setAttribute('aria-expanded', 'false');

  const displayPopover = createEl('div', 'recap-display-popover');
  displayPopover.hidden = true;

  function closeDisplayPopover() {
    if (!displayPopoverOpen) return;
    displayPopoverOpen = false;
    displayPopover.hidden = true;
    displayTrigger.classList.remove('is-active');
    displayTrigger.setAttribute('aria-expanded', 'false');
    if (coverModeGroup.parentElement === displayPopover) {
      displayGroup.append(coverModeGroup, regionBtn);
    }
  }

  function openDisplayPopover() {
    if (displayPopoverOpen) return;
    displayPopoverOpen = true;
    displayPopover.append(coverModeGroup, regionBtn);
    displayPopover.hidden = false;
    displayTrigger.classList.add('is-active');
    displayTrigger.setAttribute('aria-expanded', 'true');
    const trigRect = displayTrigger.getBoundingClientRect();
    const headRect = header.getBoundingClientRect();
    const left = Math.max(12, Math.min(headRect.width - 240, trigRect.left - headRect.left));
    displayPopover.style.left = `${Math.round(left)}px`;
  }

  displayTrigger.addEventListener('click', (ev) => {
    ev.stopPropagation();
    if (displayPopoverOpen) closeDisplayPopover();
    else openDisplayPopover();
  });

  const divider2 = createEl('span', 'recap-controls-divider');
  divider2.setAttribute('aria-hidden', 'true');

  const namingSplitGroup = createEl('div', 'recap-naming-split');
  const editNamesBtn = createEl('button', 'recap-naming-split-left recap-edit-names-btn');
  editNamesBtn.type = 'button';
  editNamesBtn.innerHTML = EDIT_NAMES_ICON;
  editNamesBtn.append(createEl('span', 'recap-edit-names-label', t('recap.editNames')));
  editNamesBtn.title = t('recap.editNamesTitle');
  editNamesBtn.setAttribute('aria-label', t('recap.editNames'));

  const namingSplitDivider = createEl('span', 'recap-naming-split-div');
  namingSplitDivider.setAttribute('aria-hidden', 'true');

  const cloudShareBtn = createEl('button', 'recap-naming-split-right recap-cloud-share-btn');
  cloudShareBtn.type = 'button';
  const cloudShareIcon = iconElement('route-share', { size: 15, className: 'route-share-icon' });
  const cloudShareReveal = createEl('span', 'recap-cloud-share-reveal', t('toolbox.cloudShare'));
  cloudShareBtn.append(cloudShareIcon, cloudShareReveal);
  function syncCloudShareBtnUi() {
    const enabled = isCloudShareEnabled();
    const stateLabel = t(enabled ? 'toolbox.cloudShareOn' : 'toolbox.cloudShareOff');
    cloudShareBtn.classList.toggle('is-active', enabled);
    cloudShareBtn.setAttribute('aria-pressed', String(enabled));
    cloudShareBtn.title = `${t('toolbox.cloudShare')}: ${stateLabel}\n${t('recap.cloudShareTitle')}`;
    cloudShareBtn.setAttribute('aria-label', `${t('toolbox.cloudShare')}: ${stateLabel}`);
  }
  syncCloudShareBtnUi();

  namingSplitGroup.append(editNamesBtn, namingSplitDivider, cloudShareBtn);
  controls.append(yearGroup, skinGroup, divider1, displayGroup, displayTrigger, divider2, namingSplitGroup);
  header.append(controls, closeBtn, displayPopover);

  // --- Stage ---
  const stage = createEl('div', 'recap-stage');
  const sideBackdrop = createEl('div', 'recap-stage-backdrop');
  const sideLeft = createEl('div', 'recap-side-left');
  sideLeft.setAttribute('aria-hidden', 'true');
  const sideEyebrow = createEl('span', 'recap-side-eyebrow', 'ANNUAL RECAP');
  const sideTitle = createEl('div', 'recap-side-title');
  const sideRule = createEl('span', 'recap-side-rule');
  sideLeft.append(sideEyebrow, sideTitle, sideRule);

  const sideRight = createEl('div', 'recap-side-right');
  const sideYear = createEl('div', 'recap-side-year');
  sideYear.setAttribute('aria-hidden', 'true');
  const sideStats = createEl('div', 'recap-side-stats');
  sideStats.setAttribute('aria-hidden', 'true');
  const sidePage = createEl('div', 'recap-side-page');
  sidePage.setAttribute('aria-hidden', 'true');
  const cleanBtn = createEl('button', 'recap-toggle-btn recap-side-clean-btn');
  cleanBtn.type = 'button';
  cleanBtn.title = t('recap.cleanBtnTitle');
  cleanBtn.hidden = true;
  sideRight.append(sideYear, sideStats, sidePage, cleanBtn);
  sideBackdrop.append(sideLeft, sideRight);
  const prevBtn = createEl('button', 'recap-nav-btn recap-nav-prev');
  prevBtn.type = 'button';
  prevBtn.innerHTML = PREV_ICON;
  prevBtn.title = t('recap.prev');
  prevBtn.setAttribute('aria-label', t('recap.prev'));

  const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
  const canvasFrame = createEl('div', 'recap-canvas-frame');
  const card3d = createEl('div', 'recap-card-3d');
  const stageCanvas = document.createElement('canvas');
  stageCanvas.className = 'recap-stage-canvas';
  const computeStageScale = () => {
    const curDpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    const frameH = canvasFrame.clientHeight || Math.max(480, window.innerHeight - 160);
    const neededPx = frameH * curDpr;
    if (neededPx > 1280) return 1;
    if (neededPx > 860) return 0.75;
    return 0.5;
  };
  let stageScale = computeStageScale();
  stageCanvas.width = Math.round(1080 * stageScale);
  stageCanvas.height = Math.round(1920 * stageScale);
  stageCanvas.title = t('recap.zoomOpenTitle');
  const glareOverlay = createEl('div', 'recap-canvas-glare');
  glareOverlay.setAttribute('aria-hidden', 'true');
  card3d.append(stageCanvas, glareOverlay);
  canvasFrame.append(card3d);

  // Subtle 3D tilt + cursor-following specular glass sheen on preview card (preview-only)
  const reduceMotionQuery = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
  canvasFrame.addEventListener('pointermove', (e) => {
    if (reduceMotionQuery?.matches || editorOpen || cleanDrawerOpen) return;
    const rect = card3d.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const rotY = ((nx - 0.5) * 6.5).toFixed(2);
    const rotX = ((0.5 - ny) * 5.2).toFixed(2);
    card3d.classList.add('is-tilting');
    card3d.style.setProperty('--tilt-x', `${rotX}deg`);
    card3d.style.setProperty('--tilt-y', `${rotY}deg`);
    card3d.style.setProperty('--glare-x', `${(nx * 100).toFixed(1)}%`);
    card3d.style.setProperty('--glare-y', `${(ny * 100).toFixed(1)}%`);
    card3d.style.setProperty('--glare-op', '1');
  });
  canvasFrame.addEventListener('pointerleave', () => {
    card3d.classList.remove('is-tilting');
    card3d.style.setProperty('--tilt-x', '0deg');
    card3d.style.setProperty('--tilt-y', '0deg');
    card3d.style.setProperty('--glare-op', '0');
  });

  const nextBtn = createEl('button', 'recap-nav-btn recap-nav-next');
  nextBtn.type = 'button';
  nextBtn.innerHTML = NEXT_ICON;
  nextBtn.title = t('recap.next');
  nextBtn.setAttribute('aria-label', t('recap.next'));

  // Visual "看图识线" Naming Workbench Drawer (hidden by default)
  const nameEditor = createEl('div', 'recap-name-editor');
  nameEditor.hidden = true;

  const nameEditorHead = createEl('div', 'recap-name-editor-head');
  const nameEditorLead = createEl('div', 'recap-subpanel-lead');
  const nameEditorTitle = createEl('span', 'recap-name-editor-title', t('recap.editNamesHeading'));
  const cloudSummaryPill = createEl('span', 'recap-cloud-summary-pill');
  cloudSummaryPill.hidden = true;
  nameEditorLead.append(nameEditorTitle, cloudSummaryPill);
  const nameEditorTools = createEl('div', 'recap-name-editor-tools');

  const COPY_LIST_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="4" width="12" height="14" rx="2"/><path d="M5 8v10a2 2 0 0 0 2 2h9"/></svg>';
  const PASTE_BATCH_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-3"/><rect x="9" y="2" width="6" height="4" rx="1"/><path d="M9 12h6M9 16h4"/></svg>';
  const RENAME_FILE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>';

  const filterBtn = createEl('button', 'recap-toggle-btn');
  filterBtn.type = 'button';
  const filterSep = createEl('span', 'recap-tools-sep');
  filterSep.setAttribute('aria-hidden', 'true');

  const copyAiBtn = createEl('button', 'recap-toggle-btn');
  copyAiBtn.type = 'button';
  copyAiBtn.title = t('recap.aiCopyTitle');
  const copyAiLabel = createEl('span', null, t('recap.aiCopy'));
  copyAiBtn.innerHTML = COPY_LIST_ICON;
  copyAiBtn.append(copyAiLabel);

  const pasteAiBtn = createEl('button', 'recap-toggle-btn');
  pasteAiBtn.type = 'button';
  pasteAiBtn.title = t('recap.aiPasteTitle');
  pasteAiBtn.innerHTML = PASTE_BATCH_ICON;
  pasteAiBtn.append(createEl('span', null, t('recap.aiPaste')));

  const renameSep = createEl('span', 'recap-tools-sep');
  renameSep.setAttribute('aria-hidden', 'true');
  const renameFilesBtn = createEl('button', 'recap-toggle-btn');
  renameFilesBtn.type = 'button';
  renameFilesBtn.title = t('recap.renameFilesTitle');
  renameFilesBtn.innerHTML = RENAME_FILE_ICON;
  renameFilesBtn.append(createEl('span', null, t('recap.renameFilesBtn')));
  const hideRename = typeof renameTracks !== 'function';
  renameFilesBtn.hidden = hideRename;
  renameSep.hidden = hideRename;

  nameEditorTools.append(filterBtn, filterSep, copyAiBtn, pasteAiBtn, renameSep, renameFilesBtn);
  nameEditorHead.append(nameEditorLead, nameEditorTools);

  // Lightweight one-time inline guide when entering Edit Names with anonymous sharing off
  const shareGuideBar = createEl('div', 'recap-share-guide');
  shareGuideBar.hidden = true;
  const shareGuideLead = createEl('div', 'recap-share-guide-lead');
  const shareGuideIcon = iconElement('route-share', { size: 14, className: 'recap-share-guide-icon' });
  const shareGuideText = createEl('span', 'recap-share-guide-text', t('recap.shareGuideText'));
  shareGuideLead.append(shareGuideIcon, shareGuideText);
  const shareGuideActions = createEl('div', 'recap-share-guide-actions');
  const shareGuideEnableBtn = createEl('button', 'recap-btn recap-btn-primary recap-share-guide-btn', t('recap.shareGuideEnable'));
  shareGuideEnableBtn.type = 'button';
  const shareGuideDismissBtn = createEl('button', 'recap-toggle-btn recap-share-guide-btn', t('recap.shareGuideDismiss'));
  shareGuideDismissBtn.type = 'button';
  shareGuideActions.append(shareGuideEnableBtn, shareGuideDismissBtn);
  shareGuideBar.append(shareGuideLead, shareGuideActions);

  shareGuideEnableBtn.addEventListener('click', () => {
    markCloudSharePrompted();
    setCloudShareEnabled(true);
    syncCloudShareBtnUi();
    shareGuideBar.hidden = true;
    onPreferenceChange?.();
    showRecapToast(t('recap.cloudShareOnToast'), 3200);
    triggerCloudSyncIfOptedIn();
  });
  shareGuideDismissBtn.addEventListener('click', () => {
    markCloudSharePrompted();
    shareGuideBar.hidden = true;
  });

  // Collapsible Source File Batch Rename Preview Panel
  const RENAME_TEMPLATE_KEY = 'trailviewer.recap.renameTemplate';
  const RENAME_TEMPLATES = /** @type {const} */ (['date_route_dist_ascent', 'date_route_dist', 'date_route']);
  /** @type {'date_route_dist_ascent' | 'date_route_dist' | 'date_route'} */
  let renameTemplate = (() => {
    try {
      const saved = window.localStorage?.getItem(RENAME_TEMPLATE_KEY);
      if (saved === 'date_route_dist_ascent' || saved === 'date_route_dist' || saved === 'date_route') return saved;
    } catch { /* ignore */ }
    return 'date_route_dist_ascent';
  })();

  const renameBox = createEl('div', 'recap-ai-batch recap-rename-box');
  renameBox.hidden = true;
  const renameHeaderRow = createEl('div', 'recap-rename-header-row');
  const renameHead = createEl('div', 'recap-rename-head');
  const renameTemplateBar = createEl('div', 'recap-rename-templates');
  /** @type {Map<string, HTMLButtonElement>} */
  const renameTemplateBtns = new Map();
  const templateLabelKey = {
    date_route_dist_ascent: 'recap.renameTplFull',
    date_route_dist: 'recap.renameTplDist',
    date_route: 'recap.renameTplSimple',
  };
  for (const tpl of RENAME_TEMPLATES) {
    const btn = createEl('button', 'recap-rename-tpl-btn', t(templateLabelKey[tpl]));
    btn.type = 'button';
    btn.classList.toggle('is-active', tpl === renameTemplate);
    btn.addEventListener('click', () => {
      if (renameTemplate === tpl) return;
      renameTemplate = tpl;
      try { window.localStorage?.setItem(RENAME_TEMPLATE_KEY, tpl); } catch { /* ignore */ }
      for (const [k, b] of renameTemplateBtns) b.classList.toggle('is-active', k === tpl);
      renderRenamePreview();
    });
    renameTemplateBtns.set(tpl, btn);
    renameTemplateBar.append(btn);
  }
  renameHeaderRow.append(renameHead, renameTemplateBar);
  const renameList = createEl('div', 'recap-rename-list');
  const renameSkipNote = createEl('div', 'recap-rename-skip-note');
  renameSkipNote.hidden = true;
  const renameActions = createEl('div', 'recap-ai-batch-actions');
  const renameUndoBtn = createEl('button', 'recap-btn recap-btn-secondary', t('recap.renameUndoBtn'));
  renameUndoBtn.type = 'button';
  renameUndoBtn.hidden = true;
  const renameCancelBtn = createEl('button', 'recap-btn recap-btn-secondary', t('recap.aiCancel'));
  renameCancelBtn.type = 'button';
  const renameConfirmBtn = createEl('button', 'recap-btn recap-btn-primary', t('recap.renameConfirm', { count: 0 }));
  renameConfirmBtn.type = 'button';
  renameActions.append(renameUndoBtn, renameCancelBtn, renameConfirmBtn);
  renameBox.append(renameHeaderRow, renameList, renameSkipNote, renameActions);

  // Collapsible AI Batch Paste Panel
  const batchBox = createEl('div', 'recap-ai-batch');
  batchBox.hidden = true;
  const batchTextarea = document.createElement('textarea');
  batchTextarea.className = 'recap-ai-textarea';
  batchTextarea.rows = 4;
  batchTextarea.placeholder = t('recap.aiPastePlaceholder');
  const batchActions = createEl('div', 'recap-ai-batch-actions');
  const batchApplyBtn = createEl('button', 'recap-btn recap-btn-primary', t('recap.aiApply'));
  batchApplyBtn.type = 'button';
  const batchCancelBtn = createEl('button', 'recap-btn recap-btn-secondary', t('recap.aiCancel'));
  batchCancelBtn.type = 'button';
  batchActions.append(batchCancelBtn, batchApplyBtn);
  batchBox.append(batchTextarea, batchActions);

  const nameEditorList = createEl('div', 'recap-name-editor-list');
  const nameEditorFooter = createEl('div', 'recap-subpanel-footer');
  const nameEditorDone = createEl('button', 'recap-btn recap-btn-primary recap-subpanel-back', t('recap.subpanelBack'));
  nameEditorDone.type = 'button';
  nameEditorFooter.append(nameEditorDone);
  nameEditor.append(nameEditorHead, shareGuideBar, batchBox, renameBox, nameEditorList, nameEditorFooter);

  // Transparent Data Cleaning Log Drawer (hidden by default)
  const submodeScrim = createEl('div', 'recap-submode-scrim');
  submodeScrim.setAttribute('aria-hidden', 'true');
  submodeScrim.addEventListener('click', () => {
    if (cleanDrawerOpen) {
      cleanDrawerOpen = false;
      cleanDrawer.hidden = true;
      cleanBtn.classList.remove('is-active');
      syncControlContext();
      flushDeferredPosterRefresh();
    } else if (editorOpen) {
      closeNameEditor();
    }
  });

  const cleanDrawer = createEl('div', 'recap-name-editor');
  cleanDrawer.hidden = true;
  const cleanHead = createEl('div', 'recap-name-editor-head');
  const cleanLead = createEl('div', 'recap-subpanel-lead');
  const cleanTitle = createEl('span', 'recap-name-editor-title', t('recap.cleanHeading'));
  cleanLead.append(cleanTitle);
  cleanHead.append(cleanLead);
  const cleanList = createEl('div', 'recap-name-editor-list');
  const cleanFooter = createEl('div', 'recap-subpanel-footer');
  const cleanDoneBtn = createEl('button', 'recap-btn recap-btn-primary recap-subpanel-back', t('recap.subpanelBack'));
  cleanDoneBtn.type = 'button';
  cleanFooter.append(cleanDoneBtn);
  cleanDrawer.append(cleanHead, cleanList, cleanFooter);

  stage.append(sideBackdrop, prevBtn, canvasFrame, nextBtn, submodeScrim, nameEditor, cleanDrawer);

  // --- Footer (single compact row: page info | thumbnails | export actions) ---
  const footer = createEl('div', 'recap-footer');
  const pageInfo = createEl('span', 'recap-page-info');
  const thumbsWrap = createEl('div', 'recap-thumbs');

  const exportBtns = createEl('div', 'recap-export-btns recap-export-split');
  const saveOneBtn = createEl('button', 'recap-export-left');
  saveOneBtn.type = 'button';
  saveOneBtn.innerHTML = SAVE_ONE_ICON;
  const saveOneLabel = createEl('span', 'recap-export-label', t('recap.saveOne'));
  saveOneBtn.append(saveOneLabel);

  const saveAllBtn = createEl('button', 'recap-export-right');
  saveAllBtn.type = 'button';
  saveAllBtn.innerHTML = SAVE_ALL_ICON;
  const saveAllLabel = createEl('span', 'recap-export-label');
  const saveAllCount = createEl('span', 'recap-export-count');
  saveAllBtn.append(saveAllLabel, saveAllCount);
  exportBtns.append(saveOneBtn, saveAllBtn);

  function setSaveAllIdleLabel() {
    const raw = t('recap.saveAll', { count: cards.length });
    saveAllLabel.textContent = raw.replace(/\s*\(\d+\)\s*$/, '').trim();
    saveAllCount.textContent = String(cards.length);
    saveAllCount.hidden = false;
  }

  footer.append(pageInfo, thumbsWrap, exportBtns);
  modal.append(header, stage, footer);

  // --- Fullscreen 1080x1920 High-Res Lightbox ---
  const lightbox = createEl('div', 'recap-lightbox');
  lightbox.hidden = true;

  const lbToolbar = createEl('div', 'recap-lb-toolbar');
  const lbTitle = createEl('span', 'recap-lb-title');
  const lbControls = createEl('div', 'recap-lb-controls');
  const lbPrevBtn = createEl('button', 'recap-lb-btn');
  lbPrevBtn.type = 'button';
  lbPrevBtn.innerHTML = PREV_ICON;
  lbPrevBtn.title = t('recap.prev');
  const lbNextBtn = createEl('button', 'recap-lb-btn');
  lbNextBtn.type = 'button';
  lbNextBtn.innerHTML = NEXT_ICON;
  lbNextBtn.title = t('recap.next');
  const lbZoomOutBtn = createEl('button', 'recap-lb-btn', '−');
  lbZoomOutBtn.type = 'button';
  const lbZoomLabel = createEl('span', 'recap-lb-zoom', '100%');
  const lbZoomInBtn = createEl('button', 'recap-lb-btn', '+');
  lbZoomInBtn.type = 'button';
  const lbFitBtn = createEl('button', 'recap-lb-btn', t('recap.zoomFit'));
  lbFitBtn.type = 'button';
  const lbOneToOneBtn = createEl('button', 'recap-lb-btn', '1:1');
  lbOneToOneBtn.type = 'button';
  const lbCloseBtn = createEl('button', 'recap-lb-btn');
  lbCloseBtn.type = 'button';
  lbCloseBtn.innerHTML = CLOSE_ICON;
  lbCloseBtn.title = t('recap.close');

  lbControls.append(lbPrevBtn, lbNextBtn, lbZoomOutBtn, lbZoomLabel, lbZoomInBtn, lbFitBtn, lbOneToOneBtn, lbCloseBtn);
  lbToolbar.append(lbTitle, lbControls);

  const lbViewport = createEl('div', 'recap-lb-viewport');
  const lbCanvas = document.createElement('canvas');
  lbCanvas.className = 'recap-lb-canvas';
  lbCanvas.width = 1080;
  lbCanvas.height = 1920;
  lbViewport.append(lbCanvas);

  const lbHint = createEl('div', 'recap-lb-hint', t('recap.zoomHint'));
  lightbox.append(lbToolbar, lbViewport, lbHint);

  // Top-layer in-modal toast so feedback is NEVER hidden behind the backdrop or lightbox
  const recapToast = createEl('div', 'recap-toast');
  recapToast.setAttribute('role', 'status');
  recapToast.setAttribute('aria-live', 'polite');
  let toastTimer = null;

  /**
   * @param {string} msg
   * @param {number} [ms]
   * @param {{ label: string, onClick: () => void } | null} [action]
   */
  function showRecapToast(msg, ms = 3200, action = null) {
    if (!msg) return;
    recapToast.replaceChildren();
    recapToast.append(createEl('span', 'recap-toast-text', String(msg)));
    if (action && action.label && typeof action.onClick === 'function') {
      const btn = createEl('button', 'recap-toast-action', action.label);
      btn.type = 'button';
      btn.addEventListener('click', () => {
        recapToast.classList.remove('is-visible', 'has-action');
        if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
        action.onClick();
      });
      recapToast.append(btn);
      recapToast.classList.add('has-action');
    } else {
      recapToast.classList.remove('has-action');
    }
    recapToast.classList.add('is-visible');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      recapToast.classList.remove('is-visible', 'has-action');
      toastTimer = null;
    }, ms);
  }

  /** @type {AbortController | null} */
  let demAbortController = null;
  let thumbRenderToken = 0;

  function blurInside(container) {
    const active = document.activeElement;
    if (active instanceof HTMLElement && container && container.contains(active)) {
      active.blur();
    }
    syncTextInput?.();
  }

  function closeNameEditor() {
    blurInside(nameEditor);
    batchOpen = false;
    batchBox.hidden = true;
    pasteAiBtn.classList.remove('is-active');
    renameOpen = false;
    renameBox.hidden = true;
    renameFilesBtn.classList.remove('is-active');
    editorOpen = false;
    nameEditor.hidden = true;
    editNamesBtn.classList.remove('is-active');
    syncControlContext();
    flushDeferredPosterRefresh();
  }

  /** @type {Array<{ tr: any, sourceId: string, oldName: string, newBaseName: string, newFileName: string, ext: string, checked: boolean }>} */
  let pendingRenamePlan = [];
  /** @type {Array<{ tr: any, sourceId: string, oldBaseName: string, oldFileName: string, newFileName: string }>} */
  let lastRenameBatch = [];

  function syncRenameUndoBtn() {
    renameUndoBtn.hidden = lastRenameBatch.length === 0;
  }

  function closeRenameBox() {
    blurInside(renameBox);
    renameOpen = false;
    renameBox.hidden = true;
    renameFilesBtn.classList.remove('is-active');
    syncTextInput?.();
  }

  function sanitizeInlineBaseName(raw) {
    return [...String(raw || '')]
      .filter((ch) => ch.charCodeAt(0) >= 32)
      .join('')
      .replace(/[<>:"/\\|?*]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/\.+$/, '')
      .slice(0, 120);
  }

  function updateRenameConfirmState() {
    const selectedCount = pendingRenamePlan.filter((p) => p.checked && p.newBaseName.trim().length > 0).length;
    renameConfirmBtn.textContent = t('recap.renameConfirm', { count: selectedCount });
    renameConfirmBtn.disabled = selectedCount === 0;
  }

  function formatRenameSkipReason(r) {
    const label = r.oldName || r.newName || r.sourceId || '';
    const reasonMap = {
      exists: t('recap.renameReasonExists'),
      missing: t('recap.renameReasonMissing'),
      invalid: t('recap.renameReasonInvalid'),
      error: r.detail || t('recap.renameReasonError'),
    };
    const reason = reasonMap[r.status] || r.status || t('recap.renameReasonError');
    return label ? `${label}（${reason}）` : reason;
  }

  function renderRenamePreview() {
    const list = currentOrderedTracks();
    pendingRenamePlan = [];
    let fallbackCount = 0;
    for (const tr of list) {
      if (!tr?.sourceId) continue;
      const routeName = (zh ? tr.smartNameZh : tr.smartNameEn) || '';
      if (!routeName || tr.nameSource === 'fallback') {
        fallbackCount += 1;
        continue;
      }
      const rawOld = tr.rawFileName || tr.name || '';
      const std = buildStandardTrackFileName(rawOld, routeName, {
        dayKey: tr.dayKey,
        distanceMeters: tr.distanceMeters,
        ascentMeters: tr.ascent,
        template: renameTemplate,
      });
      if (!std.baseName || !needsStandardRename(rawOld, routeName, std.fileName)) continue;
      pendingRenamePlan.push({
        tr,
        sourceId: tr.sourceId,
        oldName: rawOld,
        newBaseName: std.baseName,
        newFileName: std.fileName,
        ext: std.ext,
        checked: true,
      });
    }

    syncRenameUndoBtn();
    renameList.replaceChildren();
    if (pendingRenamePlan.length === 0) {
      renameHead.textContent = fallbackCount > 0
        ? t('recap.renamePreviewNeedNames', { count: fallbackCount })
        : t('recap.renamePreviewEmpty');
      renameConfirmBtn.disabled = true;
      renameConfirmBtn.textContent = t('recap.renameConfirm', { count: 0 });
      return;
    }

    renameHead.textContent = t('recap.renamePreviewTitle', { count: pendingRenamePlan.length });
    for (const item of pendingRenamePlan) {
      const row = createEl('div', 'recap-rename-item');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'recap-rename-cb';
      cb.checked = item.checked;
      cb.addEventListener('change', () => {
        item.checked = cb.checked;
        updateRenameConfirmState();
      });
      const oldEl = createEl('span', 'recap-rename-old', item.oldName);
      oldEl.title = item.oldName;
      const arrow = createEl('span', 'recap-rename-arrow', '→');
      const newWrap = createEl('div', 'recap-rename-new-wrap');
      const newInput = document.createElement('input');
      newInput.type = 'text';
      newInput.className = 'recap-rename-input';
      newInput.value = item.newBaseName;
      newInput.title = item.newFileName;
      newInput.addEventListener('input', () => {
        const cleaned = sanitizeInlineBaseName(newInput.value);
        item.newBaseName = cleaned;
        item.newFileName = cleaned ? `${cleaned}${item.ext}` : item.oldName;
        newInput.title = item.newFileName;
        updateRenameConfirmState();
      });
      newInput.addEventListener('blur', () => {
        if (newInput.value !== item.newBaseName) newInput.value = item.newBaseName;
      });
      const extEl = createEl('span', 'recap-rename-ext', item.ext);
      newWrap.append(newInput, extEl);
      row.append(cb, oldEl, arrow, newWrap);
      renameList.append(row);
    }
    updateRenameConfirmState();
  }

  async function handleUndoLastRename() {
    if (typeof renameTracks !== 'function' || lastRenameBatch.length === 0) return;
    const batch = lastRenameBatch.slice();
    renameUndoBtn.disabled = true;
    try {
      const results = await renameTracks(batch.map((b) => ({
        sourceId: b.sourceId,
        newBaseName: b.oldBaseName,
      })));
      let restored = 0;
      const bySource = new Map(batch.map((b) => [b.sourceId, b]));
      for (const r of results || []) {
        const entry = bySource.get(r.sourceId);
        if (r.status === 'renamed' && r.newName) {
          restored += 1;
          if (entry) {
            entry.tr.rawFileName = r.newName;
            entry.tr.name = r.newName.replace(/\.(gpx|kml|kmz|fit|tcx|geojson)$/i, '');
          }
          onTrackRenamed?.(r.sourceId, r.newName);
        }
      }
      lastRenameBatch = [];
      syncRenameUndoBtn();
      if (editorOpen) renderNameEditorList();
      if (renameOpen) renderRenamePreview();
      showRecapToast(
        restored > 0 ? t('recap.renameUndoDone', { count: restored }) : t('recap.renameUndoFailed'),
        3400,
      );
    } catch {
      showRecapToast(t('recap.renameUndoFailed'), 3400);
    } finally {
      renameUndoBtn.disabled = false;
    }
  }

  renameUndoBtn.addEventListener('click', () => { void handleUndoLastRename(); });

  async function handleConfirmBatchRename() {
    if (typeof renameTracks !== 'function') return;
    const selected = pendingRenamePlan.filter((p) => p.checked && p.newBaseName.trim().length > 0);
    if (selected.length === 0) return;
    renameConfirmBtn.disabled = true;
    renameSkipNote.hidden = true;
    try {
      const results = await renameTracks(selected.map((p) => ({
        sourceId: p.sourceId,
        newBaseName: p.newBaseName,
      })));
      let renamed = 0;
      /** @type {string[]} */
      const skipReasons = [];
      /** @type {Array<{ tr: any, sourceId: string, oldBaseName: string, oldFileName: string, newFileName: string }>} */
      const undoEntries = [];
      const bySource = new Map(selected.map((p) => [p.sourceId, p]));
      for (const r of results || []) {
        const plan = bySource.get(r.sourceId);
        if (r.status === 'renamed' && r.newName) {
          renamed += 1;
          if (plan) {
            const oldFileName = r.oldName || plan.oldName;
            const oldBaseName = oldFileName.replace(/\.(gpx|kml|kmz|fit|tcx|geojson)$/i, '');
            undoEntries.push({
              tr: plan.tr,
              sourceId: r.sourceId,
              oldBaseName,
              oldFileName,
              newFileName: r.newName,
            });
            plan.tr.rawFileName = r.newName;
            plan.tr.name = r.newName.replace(/\.(gpx|kml|kmz|fit|tcx|geojson)$/i, '');
          }
          onTrackRenamed?.(r.sourceId, r.newName);
        } else if (r.status !== 'unchanged') {
          skipReasons.push(formatRenameSkipReason(r));
        }
      }
      if (undoEntries.length > 0) {
        lastRenameBatch = undoEntries;
        syncRenameUndoBtn();
      }
      if (skipReasons.length > 0) {
        renameSkipNote.textContent = t('recap.renameSkipDetail', { detail: skipReasons.join('；') });
        renameSkipNote.hidden = false;
        renderRenamePreview();
      } else {
        closeRenameBox();
      }
      if (editorOpen) renderNameEditorList();
      const undoAction = undoEntries.length > 0
        ? { label: t('toast.undo'), onClick: () => { void handleUndoLastRename(); } }
        : null;
      if (skipReasons.length > 0) {
        showRecapToast(
          t('recap.renameDonePartial', { renamed, skipped: skipReasons.length }),
          5200,
          undoAction,
        );
      } else if (renamed > 0) {
        showRecapToast(t('recap.renameDone', { renamed }), 5200, undoAction);
      }
    } catch {
      showRecapToast(t('recap.renameFailed'), 3400);
    } finally {
      updateRenameConfirmState();
    }
  }

  function closeBatchBox() {
    blurInside(batchBox);
    batchOpen = false;
    batchBox.hidden = true;
    pasteAiBtn.classList.remove('is-active');
  }

  backdrop.append(modal, lightbox, recapToast);
  const skipMotion = Boolean(reduceMotionQuery?.matches);
  /** @type {ReturnType<typeof setTimeout> | null} */
  let enterSuspendTimer = null;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let enterCleanupTimer = null;
  /** @type {number | null} */
  let enterRaf1 = null;
  /** @type {number | null} */
  let enterRaf2 = null;
  const suspendMapNow = () => {
    if (enterSuspendTimer) {
      clearTimeout(enterSuspendTimer);
      enterSuspendTimer = null;
    }
    if (!closed) document.body.classList.add('is-recap-open');
  };
  if (skipMotion) {
    document.body.classList.add('is-recap-open');
    document.body.append(backdrop);
  } else {
    backdrop.classList.add('is-enter-prep');
    document.body.append(backdrop);
  }
  post?.('recap-state\t1');

  function clearRenderCaches() {
    thumbRenderToken += 1;
    for (const c of previewCache.values()) { c.width = 0; c.height = 0; }
    for (const c of fullCache.values()) { c.width = 0; c.height = 0; }
    previewCache.clear();
    fullCache.clear();
  }

  const MAX_FULL_CACHE_CANVASES = 4;

  function getFullCanvas(idx) {
    const card = cards[idx];
    if (!card) return null;
    const key = `${selectedYear}|${skinId}|${coverLabelMode}|${showRegions ? '1' : '0'}|${getUnitSystem()}|${card.id}|${idx}/${cards.length}`;
    let cached = fullCache.get(key);
    if (cached) {
      // Refresh LRU recency
      fullCache.delete(key);
      fullCache.set(key, cached);
      return cached;
    }
    cached = renderRecapCardCanvas({
      dataset,
      cardId: card.id,
      pageIndex: idx,
      totalPages: cards.length,
      skinId,
      zh,
      showRegions,
      coverLabelMode,
      preview: false,
    });
    fullCache.set(key, cached);
    while (fullCache.size > MAX_FULL_CACHE_CANVASES) {
      const oldestKey = fullCache.keys().next().value;
      if (oldestKey === undefined) break;
      const oldCanvas = fullCache.get(oldestKey);
      if (oldCanvas) {
        oldCanvas.width = 0;
        oldCanvas.height = 0;
      }
      fullCache.delete(oldestKey);
    }
    return cached;
  }

  function computeFitScale() {
    const vw = Math.max(320, lbViewport.clientWidth || window.innerWidth - 48);
    const vh = Math.max(320, lbViewport.clientHeight || window.innerHeight - 120);
    return Math.min((vw - 32) / 1080, (vh - 24) / 1920);
  }

  function clampLightboxPan() {
    const vw = lbViewport.clientWidth || window.innerWidth;
    const vh = lbViewport.clientHeight || window.innerHeight;
    const maxPanX = Math.max(0, (1080 * zoomScale - vw) / 2 + 48);
    const maxPanY = Math.max(0, (1920 * zoomScale - vh) / 2 + 48);
    panX = Math.max(-maxPanX, Math.min(maxPanX, panX));
    panY = Math.max(-maxPanY, Math.min(maxPanY, panY));
  }

  function applyLightboxTransform() {
    clampLightboxPan();
    lbCanvas.style.transform = `translate(${panX}px, ${panY}px) scale(${zoomScale})`;
    lbZoomLabel.textContent = `${Math.round(zoomScale * 100)}%`;
    lbViewport.classList.toggle('is-zoomed', zoomScale > computeFitScale() * 1.05);
  }

  function renderLightbox() {
    if (!lightboxOpen) return;
    const src = getFullCanvas(activeIndex);
    const ctx = lbCanvas.getContext('2d');
    if (src && ctx) {
      ctx.clearRect(0, 0, lbCanvas.width, lbCanvas.height);
      ctx.drawImage(src, 0, 0, lbCanvas.width, lbCanvas.height);
    }
    const card = cards[activeIndex];
    lbTitle.textContent = `${activeIndex + 1} / ${cards.length} · ${card?.label || ''} (1080×1920)`;
    lbPrevBtn.disabled = activeIndex <= 0;
    lbNextBtn.disabled = activeIndex >= cards.length - 1;
    applyLightboxTransform();
  }

  function openLightbox() {
    lightboxOpen = true;
    lightbox.hidden = false;
    panX = 0;
    panY = 0;
    zoomScale = computeFitScale();
    renderLightbox();
  }

  function closeLightbox() {
    lightboxOpen = false;
    lightbox.hidden = true;
  }

  function setLightboxZoom(nextScale) {
    const minS = Math.min(0.25, computeFitScale() * 0.7);
    zoomScale = Math.max(minS, Math.min(3.0, nextScale));
    if (zoomScale <= computeFitScale() * 1.02) {
      panX = 0;
      panY = 0;
    }
    applyLightboxTransform();
  }

  function syncStageResolution() {
    const nextScale = computeStageScale();
    const nextW = Math.round(1080 * nextScale);
    const nextH = Math.round(1920 * nextScale);
    if (nextScale === stageScale && stageCanvas.width === nextW && stageCanvas.height === nextH) {
      return false;
    }
    if (nextScale !== stageScale) {
      for (const c of previewCache.values()) { c.width = 0; c.height = 0; }
      previewCache.clear();
    }
    stageScale = nextScale;
    stageCanvas.width = nextW;
    stageCanvas.height = nextH;
    return true;
  }

  function getPreviewCanvas(idx) {
    const card = cards[idx];
    if (!card) return null;
    if (stageScale >= 1) return getFullCanvas(idx);
    const key = `${stageScale}|${selectedYear}|${skinId}|${coverLabelMode}|${showRegions ? '1' : '0'}|${getUnitSystem()}|${card.id}|${idx}/${cards.length}`;
    let cached = previewCache.get(key);
    if (!cached) {
      cached = renderRecapCardCanvas({
        dataset,
        cardId: card.id,
        pageIndex: idx,
        totalPages: cards.length,
        skinId,
        zh,
        showRegions,
        coverLabelMode,
        preview: true,
        previewScale: stageScale,
      });
      previewCache.set(key, cached);
    }
    return cached;
  }

  function paintStageCanvas() {
    syncStageResolution();
    const src = getPreviewCanvas(activeIndex);
    const ctx = stageCanvas.getContext('2d');
    if (src && ctx) {
      ctx.clearRect(0, 0, stageCanvas.width, stageCanvas.height);
      ctx.drawImage(src, 0, 0, stageCanvas.width, stageCanvas.height);
    }
  }

  /** @type {number | null} */
  let stageResizeRaf = null;
  function scheduleStageResolutionSync() {
    if (closed || stageResizeRaf !== null) return;
    stageResizeRaf = requestAnimationFrame(() => {
      stageResizeRaf = null;
      if (closed || !stageCanvas.isConnected) return;
      if (syncStageResolution()) {
        paintStageCanvas();
      }
    });
  }

  let lastRenderedIndex = -1;
  /** @type {string} */
  let lastRenderedSkin = skinId;

  function syncScrollFade(el) {
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    el.dataset.fadeLeft = el.scrollLeft > 2 ? '1' : '0';
    el.dataset.fadeRight = maxScroll - el.scrollLeft > 2 ? '1' : '0';
  }
  thumbsWrap.addEventListener('scroll', () => syncScrollFade(thumbsWrap), { passive: true });
  if (typeof ResizeObserver === 'function') {
    const thumbRo = new ResizeObserver(() => syncScrollFade(thumbsWrap));
    thumbRo.observe(thumbsWrap);
    const stageRo = new ResizeObserver(() => scheduleStageResolutionSync());
    stageRo.observe(canvasFrame);
    cloudSyncController.signal.addEventListener('abort', () => {
      thumbRo.disconnect();
      stageRo.disconnect();
      if (stageResizeRaf !== null) {
        cancelAnimationFrame(stageResizeRaf);
        stageResizeRaf = null;
      }
    }, { once: true });
  }

  function renderStage() {
    if (activeIndex < 0) activeIndex = 0;
    if (activeIndex >= cards.length) activeIndex = cards.length - 1;
    const prevIdx = lastRenderedIndex;
    const prevSkin = lastRenderedSkin;
    paintStageCanvas();
    if (prevIdx >= 0 && !reduceMotionQuery?.matches && (activeIndex !== prevIdx || skinId !== prevSkin)) {
      const enterCls = skinId !== prevSkin
        ? 'is-enter-skin'
        : (activeIndex > prevIdx ? 'is-enter-next' : 'is-enter-prev');
      stageCanvas.classList.remove('is-enter-next', 'is-enter-prev', 'is-enter-skin');
      void stageCanvas.offsetWidth;
      stageCanvas.classList.add(enterCls);
      stageCanvas.addEventListener('animationend', () => {
        stageCanvas.classList.remove('is-enter-next', 'is-enter-prev', 'is-enter-skin');
      }, { once: true });
    }
    lastRenderedIndex = activeIndex;
    lastRenderedSkin = skinId;

    const card = cards[activeIndex];
    pageInfo.textContent = `${activeIndex + 1} / ${cards.length} · ${card?.label || ''}`;
    sidePage.textContent = `${String(activeIndex + 1).padStart(2, '0')} / ${String(cards.length).padStart(2, '0')} · ${card?.label || ''}`;
    prevBtn.disabled = activeIndex <= 0;
    nextBtn.disabled = activeIndex >= cards.length - 1;

    const thumbButtons = thumbsWrap.querySelectorAll('.recap-thumb');
    thumbButtons.forEach((btn, idx) => {
      btn.classList.toggle('is-active', idx === activeIndex);
      btn.setAttribute('aria-current', idx === activeIndex ? 'true' : 'false');
    });
    const activeThumb = thumbButtons[activeIndex];
    activeThumb?.scrollIntoView?.({
      block: 'nearest',
      inline: 'nearest',
      behavior: reduceMotionQuery?.matches ? 'auto' : 'smooth',
    });
    requestAnimationFrame(() => syncScrollFade(thumbsWrap));
    syncControlContext();
  }

  function syncControlContext() {
    const submodeActive = editorOpen || cleanDrawerOpen;
    const activeCardId = cards[activeIndex]?.id || 'cover';
    modal.classList.toggle('is-submode', submodeActive);

    // Page-scoped controls stay in place (zero layout shift) and dim/disable off-page
    const coverDisabled = submodeActive || activeCardId !== 'cover';
    const regionDisabled = submodeActive;
    const displayDisabled = submodeActive || (coverDisabled && regionDisabled);
    coverModeGroup.classList.toggle('is-ctx-disabled', coverDisabled);
    regionBtn.classList.toggle('is-ctx-disabled', regionDisabled);
    displayTrigger.classList.toggle('is-ctx-disabled', displayDisabled);
    displayTrigger.disabled = displayDisabled;
    if (displayDisabled && displayPopoverOpen) closeDisplayPopover();

    // Lock poster-only controls while editing names or reviewing cleaned tracks
    for (const btn of skinGroup.querySelectorAll('button')) {
      btn.disabled = submodeActive;
    }
    for (const btn of coverModeGroup.querySelectorAll('button')) {
      btn.disabled = coverDisabled;
    }
    regionBtn.disabled = regionDisabled;
    saveOneBtn.disabled = exporting || submodeActive;
    saveAllBtn.disabled = exporting || submodeActive;
  }

  function renderThumbs({ delayMs = 0 } = {}) {
    const token = ++thumbRenderToken;
    thumbsWrap.replaceChildren();
    /** @type {Array<{ idx: number, mini: HTMLCanvasElement }>} */
    const deferred = [];
    const paintThumb = (idx, mini) => {
      const card = cards[idx];
      if (!card) return;
      const key = `${selectedYear}|${skinId}|${coverLabelMode}|${showRegions ? '1' : '0'}|${getUnitSystem()}|${card.id}|${idx}/${cards.length}`;
      const existingPreview = fullCache.get(key) || previewCache.get(`${stageScale}|${key}`);
      const src = existingPreview || (idx === activeIndex
        ? getPreviewCanvas(idx)
        : renderRecapCardCanvas({
          dataset,
          cardId: card.id,
          pageIndex: idx,
          totalPages: cards.length,
          skinId,
          zh,
          showRegions,
          coverLabelMode,
          preview: true,
          previewScale: 0.22,
        }));
      const ctx = mini.getContext('2d');
      if (src && ctx) {
        ctx.drawImage(src, 0, 0, mini.width, mini.height);
      }
      if (!existingPreview && idx !== activeIndex && src) {
        src.width = 0;
        src.height = 0;
      }
    };
    cards.forEach((card, idx) => {
      const btn = createEl('button', 'recap-thumb');
      btn.type = 'button';
      btn.title = card.label;
      const mini = document.createElement('canvas');
      mini.className = 'recap-thumb-canvas';
      const thumbW = Math.max(54, Math.round(44 * dpr));
      mini.width = thumbW;
      mini.height = Math.round(thumbW * (16 / 9));
      if (idx === activeIndex) {
        paintThumb(idx, mini);
      } else {
        deferred.push({ idx, mini });
      }
      btn.setAttribute('aria-label', card.label);
      btn.append(mini);
      btn.addEventListener('click', () => {
        activeIndex = idx;
        if (editorOpen) {
          closeNameEditor();
        } else if (cleanDrawerOpen) {
          cleanDrawerOpen = false;
          cleanDrawer.hidden = true;
          cleanBtn.classList.remove('is-active');
          syncControlContext();
          flushDeferredPosterRefresh();
        }
        renderStage();
      });
      thumbsWrap.append(btn);
    });
    const scheduleIdle = typeof requestIdleCallback === 'function'
      ? (fn) => requestIdleCallback(fn, { timeout: 120 })
      : (fn) => setTimeout(fn, 24);
    const step = () => {
      if (closed || token !== thumbRenderToken || deferred.length === 0) return;
      const next = deferred.shift();
      if (next && next.mini.isConnected) paintThumb(next.idx, next.mini);
      if (deferred.length > 0) scheduleIdle(step);
    };
    if (deferred.length > 0) {
      if (delayMs > 0) {
        setTimeout(() => {
          if (!closed && token === thumbRenderToken && deferred.length > 0) scheduleIdle(step);
        }, delayMs);
      } else {
        scheduleIdle(step);
      }
    }
    requestAnimationFrame(() => syncScrollFade(thumbsWrap));
  }

  function renderControls() {
    sideTitle.textContent = zh ? '年度\n轨迹\n总结' : 'ANNUAL\nTRAIL\nRECAP';
    sideYear.textContent = dataset.activeYear === 'all' ? (zh ? '全部' : 'ALL') : String(dataset.activeYear);
    sideStats.replaceChildren();
    const s1 = createEl('span', 'recap-side-stat');
    s1.append(createEl('strong', 'recap-side-num', String(dataset.trackCount)), document.createTextNode(zh ? ' 轨迹' : ' TRK'));
    const sep = createEl('span', 'recap-side-sep', '·');
    const s2 = createEl('span', 'recap-side-stat');
    s2.append(createEl('strong', 'recap-side-num is-accent', String(dataset.tripCount)), document.createTextNode(zh ? ' 进山' : ' TRIP'));
    sideStats.append(s1, sep, s2);

    // Year pills
    yearGroup.replaceChildren();
    const topYears = dataset.availableYears.slice(0, 4);
    if (selectedYear !== 'all' && !topYears.includes(selectedYear)) {
      topYears.push(selectedYear);
    }
    const yearOptions = [
      ...topYears.map((y) => ({ value: y, label: String(y) })),
      { value: 'all', label: t('recap.yearAll') },
    ];
    for (const opt of yearOptions) {
      const btn = createEl('button', 'recap-seg-btn', opt.label);
      btn.type = 'button';
      btn.classList.toggle('is-active', selectedYear === opt.value);
      btn.addEventListener('click', () => {
        if (selectedYear === opt.value) return;
        selectedYear = opt.value;
        rebuildDataset();
        if (editorOpen) renderNameEditorList();
      });
      yearGroup.append(btn);
    }

    // Skin pills
    stage.dataset.skin = skinId;
    skinGroup.replaceChildren();
    const skins = [
      { id: /** @type {'night'} */ ('night'), label: t('recap.skinNight') },
      { id: /** @type {'swiss'} */ ('swiss'), label: t('recap.skinSwiss') },
      { id: /** @type {'navy'} */ ('navy'), label: t('recap.skinNavy') },
      { id: /** @type {'glass'} */ ('glass'), label: t('recap.skinGlass') },
    ];
    for (const s of skins) {
      const btn = createEl('button', 'recap-seg-btn recap-skin-btn');
      btn.type = 'button';
      btn.dataset.skin = s.id;
      btn.classList.toggle('is-active', skinId === s.id);
      const swatch = createEl('span', `recap-skin-swatch is-${s.id}`);
      swatch.setAttribute('aria-hidden', 'true');
      btn.title = s.label;
      btn.setAttribute('aria-label', s.label);
      btn.append(swatch);
      btn.addEventListener('click', () => {
        if (skinId === s.id) return;
        skinId = s.id;
        clearRenderCaches();
        renderControls();
        renderThumbs();
        renderStage();
      });
      skinGroup.append(btn);
    }

    // Cover specimen label mode pills (Name / Date / Hide) with full-bleed tinted cap
    coverModeGroup.replaceChildren();
    coverModeGroup.append(createEl('span', 'recap-seg-cap', t('recap.coverLabelPrefix')));
    const coverModes = [
      { id: /** @type {'name'} */ ('name'), label: t('recap.coverName') },
      { id: /** @type {'date'} */ ('date'), label: t('recap.coverDate') },
      { id: /** @type {'clean'} */ ('clean'), label: t('recap.coverClean') },
    ];
    for (const m of coverModes) {
      const btn = createEl('button', 'recap-seg-btn', m.label);
      btn.type = 'button';
      btn.classList.toggle('is-active', coverLabelMode === m.id);
      btn.addEventListener('click', () => {
        if (coverLabelMode === m.id) return;
        coverLabelMode = m.id;
        clearRenderCaches();
        renderControls();
        renderThumbs();
        renderStage();
      });
      coverModeGroup.append(btn);
    }

    const privacyOn = !showRegions;
    regionBtn.innerHTML = `${privacyOn ? PRIVACY_ON_ICON : PRIVACY_OFF_ICON}<span class="recap-privacy-label">${t('recap.privacyMode')}</span>`;
    const privTip = `${t('recap.privacyMode')}: ${t(privacyOn ? 'toolbox.cloudShareOn' : 'toolbox.cloudShareOff')}\n${t('recap.privacyModeTitle')}`;
    regionBtn.title = privTip;
    regionBtn.setAttribute('aria-label', privTip);
    regionBtn.classList.toggle('is-active', privacyOn);
    regionBtn.setAttribute('aria-pressed', String(privacyOn));

    const excludedCount = dataset.excludedTracks?.length || 0;
    const trimmedCount = dataset.vehicleTrimmedTracks?.length || 0;
    const otherYearCount = dataset.otherYearTracks?.length || 0;
    const undatedCount = dataset.undatedExcludedTracks?.length || 0;
    const invalidCount = invalidTracks.length;
    const totalInputCount = rawTracks.length;
    const includedCount = dataset.tracks?.length || 0;
    const detailTotal = excludedCount + trimmedCount + otherYearCount + undatedCount + invalidCount;
    cleanBtn.hidden = detailTotal === 0;
    if (detailTotal > 0) {
      cleanBtn.textContent = includedCount < totalInputCount
        ? t('recap.cleanBtnSummary', { included: includedCount, total: totalInputCount })
        : t('recap.cleanBtn', { count: detailTotal });
      cleanBtn.classList.toggle('is-active', cleanDrawerOpen);
    } else {
      if (cleanDrawerOpen) {
        cleanDrawerOpen = false;
        cleanDrawer.hidden = true;
      }
      cleanBtn.classList.remove('is-active');
    }

    if (!exporting) {
      setSaveAllIdleLabel();
    }
    syncControlContext();
  }

  function renderCleanDrawer() {
    cleanList.replaceChildren();
    const excluded = dataset.excludedTracks || [];
    const trimmed = dataset.vehicleTrimmedTracks || [];
    const otherYears = dataset.otherYearTracks || [];
    const undated = dataset.undatedExcludedTracks || [];

    const appendSectionHeader = (label, withSwitchAll = false) => {
      const sec = createEl('div', 'recap-clean-section');
      sec.append(createEl('span', '', label));
      if (withSwitchAll && selectedYear !== 'all') {
        const switchBtn = createEl('button', 'recap-toggle-btn recap-clean-switch-btn', t('recap.cleanSwitchAll'));
        switchBtn.type = 'button';
        switchBtn.addEventListener('click', () => {
          selectedYear = 'all';
          rebuildDataset();
        });
        sec.append(switchBtn);
      }
      cleanList.append(sec);
    };

    const reasonText = (reason) => {
      if (reason === 'duplicate') return t('recap.cleanReasonDuplicate');
      if (reason === 'road_network') return t('recap.cleanReasonRoadNetwork');
      if (reason === 'non_hiking') return t('recap.cleanReasonNonHiking');
      return t('recap.cleanReasonShort', { dist: formatDistance(1000) });
    };

    if (excluded.length > 0) {
      appendSectionHeader(t('recap.cleanGroupCleaned', { count: excluded.length }));
      for (const item of excluded) {
        const tr = item.track;
        const row = createEl('div', 'recap-clean-row');
        const mainCol = createEl('div', 'recap-name-main');
        const labelText = zh ? (tr.smartNameZh || tr.name) : (tr.smartNameEn || tr.name);
        const title = createEl('span', 'recap-clean-title', labelText);
        title.title = labelText;
        const speedText = Number.isFinite(tr.avgSpeedKmh) ? formatSpeed(tr.avgSpeedKmh / 3.6) : '';
        const subParts = [tr.dayKey || '', formatDistance(tr.distanceMeters), tr.ascent > 0 ? `+${formatElevation(tr.ascent)}` : '', speedText, tr.name].filter(Boolean);
        const sub = createEl('span', 'recap-name-sub', subParts.join(' · '));
        sub.title = subParts.join(' · ');
        mainCol.append(title, sub);

        const badgeText = item.restored
          ? t('recap.cleanReasonRestored', { reason: reasonText(item.reason) })
          : reasonText(item.reason);
        const badge = createEl('span', `recap-name-badge ${item.restored ? 'is-custom' : 'is-fallback'}`, badgeText);
        const actionBtn = createEl('button', 'recap-toggle-btn recap-clean-action', item.restored ? t('recap.cleanReFilter') : t('recap.cleanRestore'));
        actionBtn.type = 'button';
        actionBtn.classList.toggle('is-active', item.restored);
        actionBtn.addEventListener('click', () => {
          if (includeExcludedIds.has(tr.id)) includeExcludedIds.delete(tr.id);
          else includeExcludedIds.add(tr.id);
          rebuildDataset();
        });

        row.append(mainCol, badge, actionBtn);
        cleanList.append(row);
      }
    }

    if (trimmed.length > 0) {
      appendSectionHeader(t('recap.cleanGroupTrimmed', { count: trimmed.length }));
      for (const tr of trimmed) {
        const row = createEl('div', 'recap-clean-row');
        const mainCol = createEl('div', 'recap-name-main');
        const labelText = zh ? (tr.smartNameZh || tr.name) : (tr.smartNameEn || tr.name);
        const title = createEl('span', 'recap-clean-title', labelText);
        title.title = labelText;
        const trimmedDist = formatDistance(tr.vehicleTrimmedMeters || 0);
        const speedText = Number.isFinite(tr.avgSpeedKmh) ? formatSpeed(tr.avgSpeedKmh / 3.6) : '';
        const subParts = [tr.dayKey || '', formatDistance(tr.distanceMeters), tr.ascent > 0 ? `+${formatElevation(tr.ascent)}` : '', speedText, tr.name].filter(Boolean);
        const sub = createEl('span', 'recap-name-sub', subParts.join(' · '));
        sub.title = subParts.join(' · ');
        mainCol.append(title, sub);

        const keptRaw = keepVehicleIds.has(tr.id);
        const badge = createEl(
          'span',
          `recap-name-badge ${keptRaw ? 'is-custom' : 'is-online'}`,
          keptRaw
            ? t('recap.cleanReasonVehicleRestored', { dist: trimmedDist })
            : t('recap.cleanReasonVehicle', { dist: trimmedDist }),
        );
        const trimHint = zh ? tr.vehicleTrimSummaryZh : tr.vehicleTrimSummaryEn;
        if (trimHint) {
          badge.title = zh ? `截断时段：${trimHint}` : `Trimmed: ${trimHint}`;
        }
        const actionBtn = createEl('button', 'recap-toggle-btn recap-clean-action', keptRaw ? t('recap.cleanTrimVehicle') : t('recap.cleanKeepVehicle'));
        actionBtn.type = 'button';
        actionBtn.classList.toggle('is-active', keptRaw);
        actionBtn.addEventListener('click', () => {
          if (keepVehicleIds.has(tr.id)) keepVehicleIds.delete(tr.id);
          else keepVehicleIds.add(tr.id);
          rebuildDataset();
        });

        row.append(mainCol, badge, actionBtn);
        cleanList.append(row);
      }
    }

    if (otherYears.length > 0) {
      appendSectionHeader(t('recap.cleanGroupOtherYear', { count: otherYears.length }), true);
      for (const tr of otherYears) {
        const row = createEl('div', 'recap-clean-row is-info');
        const mainCol = createEl('div', 'recap-name-main');
        const labelText = zh ? (tr.smartNameZh || tr.name) : (tr.smartNameEn || tr.name);
        const title = createEl('span', 'recap-clean-title', labelText);
        title.title = labelText;
        const subParts = [tr.dayKey || '', formatDistance(tr.distanceMeters), tr.ascent > 0 ? `+${formatElevation(tr.ascent)}` : '', tr.name].filter(Boolean);
        const sub = createEl('span', 'recap-name-sub', subParts.join(' · '));
        sub.title = subParts.join(' · ');
        mainCol.append(title, sub);
        const badge = createEl('span', 'recap-name-badge is-online', t('recap.cleanReasonOtherYear', { year: tr.year }));
        row.append(mainCol, badge);
        cleanList.append(row);
      }
    }

    if (undated.length > 0) {
      appendSectionHeader(t('recap.cleanGroupUndated', { count: undated.length }), true);
      for (const tr of undated) {
        const row = createEl('div', 'recap-clean-row is-info');
        const mainCol = createEl('div', 'recap-name-main');
        const labelText = zh ? (tr.smartNameZh || tr.name) : (tr.smartNameEn || tr.name);
        const title = createEl('span', 'recap-clean-title', labelText);
        title.title = labelText;
        const subParts = [formatDistance(tr.distanceMeters), tr.ascent > 0 ? `+${formatElevation(tr.ascent)}` : '', tr.name].filter(Boolean);
        const sub = createEl('span', 'recap-name-sub', subParts.join(' · '));
        sub.title = subParts.join(' · ');
        mainCol.append(title, sub);
        const badge = createEl('span', 'recap-name-badge is-fallback', t('recap.cleanReasonUndated'));
        row.append(mainCol, badge);
        cleanList.append(row);
      }
    }

    if (invalidTracks.length > 0) {
      appendSectionHeader(t('recap.cleanGroupInvalid', { count: invalidTracks.length }));
      for (const item of invalidTracks) {
        const row = createEl('div', 'recap-clean-row is-info');
        const mainCol = createEl('div', 'recap-name-main');
        const title = createEl('span', 'recap-clean-title', item.name);
        title.title = item.name;
        mainCol.append(title);
        const badge = createEl('span', 'recap-name-badge is-fallback', t('recap.cleanReasonInvalid'));
        row.append(mainCol, badge);
        cleanList.append(row);
      }
    }
  }

  function sourceLabel(src) {
    switch (src) {
      case 'custom': return t('recap.srcCustom');
      case 'cloud': return t('recap.srcCloud');
      case 'online': return t('recap.srcOnline');
      case 'peak': return t('recap.srcPeak');
      case 'cluster': return t('recap.srcCluster');
      case 'title': return t('recap.srcTitle');
      default: return t('recap.srcFallback');
    }
  }

  function currentOrderedTracks() {
    return dataset.chronologicalTracks?.length ? dataset.chronologicalTracks : dataset.tracks;
  }

  /** @type {Set<string>} */
  const freshCloudFingerprints = new Set();

  function renderNameEditorList() {
    blurInside(nameEditorList);
    nameEditorList.replaceChildren();
    const allList = currentOrderedTracks();
    const unnamedCount = allList.filter((tr) => tr.nameSource === 'fallback' || tr.nameSource === 'cluster').length;

    const showFilter = unnamedCount > 0 || onlyUnnamed;
    filterBtn.hidden = !showFilter;
    filterSep.hidden = !showFilter;
    filterBtn.textContent = onlyUnnamed
      ? t('recap.filterAll', { count: allList.length })
      : t('recap.filterUnnamed', { count: unnamedCount });
    filterBtn.classList.toggle('is-active', onlyUnnamed);

    const visibleItems = allList
      .map((tr, idx) => ({ tr, idx }))
      .filter(({ tr }) => (!onlyUnnamed || tr.nameSource === 'fallback' || tr.nameSource === 'cluster'));

    if (visibleItems.length === 0) {
      const empty = createEl('div', 'recap-name-empty', t('recap.filterEmpty'));
      nameEditorList.append(empty);
      return;
    }

    const strokePalette = ['#38d39f', '#38bdf8', '#4be3b5'];
    /** @type {HTMLInputElement[]} */
    const inputs = [];

    const cloudMatchedTotal = allList.filter((tr) => tr.nameSource === 'cloud').length;
    cloudSummaryPill.hidden = cloudMatchedTotal === 0;
    if (cloudMatchedTotal > 0) {
      cloudSummaryPill.replaceChildren(
        iconElement('route-share', { size: 13, className: 'recap-cloud-mini-icon' }),
        createEl('span', null, t('recap.cloudMatchedCount', { count: cloudMatchedTotal })),
      );
    }

    visibleItems.forEach(({ tr, idx }, rowPos) => {
      const isCloudRow = tr.nameSource === 'cloud';
      const isFreshCloud = isCloudRow && freshCloudFingerprints.has(tr.fingerprint);
      if (isFreshCloud) freshCloudFingerprints.delete(tr.fingerprint);
      const row = createEl('div', `recap-name-row${isCloudRow ? ' is-cloud-row' : ''}${isFreshCloud ? ' is-cloud-fresh' : ''}`);
      const num = createEl('span', 'recap-name-idx', String(idx + 1).padStart(2, '0'));
      const accent = strokePalette[idx % strokePalette.length];
      const thumbKey = `${tr.fingerprint}|${accent}`;
      let thumb = miniThumbCache.get(thumbKey);
      if (!thumb) {
        thumb = drawMiniTrackCanvas(tr.polyline, accent);
        miniThumbCache.set(thumbKey, thumb);
      }

      const mainCol = createEl('div', 'recap-name-main');
      const primaryRow = createEl('div', 'recap-name-primary');
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'recap-name-input';
      input.value = zh ? (tr.smartNameZh || tr.name) : (tr.smartNameEn || tr.name);
      input.placeholder = tr.name;
      inputs.push(input);

      const badgeLabel = isCloudRow
        ? t('recap.srcCloudShort', { score: tr.fingerprintMatch?.score })
        : sourceLabel(tr.nameSource);
      const badge = createEl('span', `recap-name-badge is-${tr.nameSource || 'fallback'}`);
      if (isCloudRow) {
        badge.append(
          iconElement('route-share', { size: 12, className: 'recap-cloud-mini-icon' }),
          createEl('span', null, badgeLabel),
        );
      } else {
        badge.textContent = badgeLabel;
      }
      if (tr.fingerprintMatch?.score) {
        if (tr.fingerprintMatch.origin === 'cloud') {
          const votes = tr.fingerprintMatch.votes || 3;
          badge.title = tr.fingerprintMatch.tier === 'exact'
            ? t('recap.srcCloudExact', { score: tr.fingerprintMatch.score, votes })
            : t('recap.srcCloudCore', { score: tr.fingerprintMatch.score, votes });
        } else {
          badge.title = tr.fingerprintMatch.tier === 'exact'
            ? t('recap.srcFingerprintExact', { score: tr.fingerprintMatch.score })
            : t('recap.srcFingerprintCore', { score: tr.fingerprintMatch.score });
        }
      }
      primaryRow.append(input, badge);

      const regionText = tr.region ? (zh ? tr.region.zh : tr.region.en) : '';
      const subParts = [tr.dayKey || '', regionText, tr.name].filter(Boolean);
      const sub = createEl('span', 'recap-name-sub', subParts.join(' · '));
      sub.title = tr.name;
      mainCol.append(primaryRow, sub);

      const metricsCol = createEl('div', 'recap-name-metrics');
      const distEl = createEl('span', 'recap-name-metric-dist', formatDistance(tr.distanceMeters));
      const eleText = tr.ascent > 0
        ? `+${formatElevation(tr.ascent)}`
        : (Number.isFinite(tr.maxEle) ? `▲ ${formatElevation(tr.maxEle)}` : '—');
      const eleEl = createEl('span', 'recap-name-metric-ele', eleText);
      if (Number.isFinite(tr.maxEle)) {
        metricsCol.title = zh
          ? `里程 ${formatDistance(tr.distanceMeters)} · 爬升 +${formatElevation(tr.ascent || 0)} · 最高 ${formatElevation(tr.maxEle)}`
          : `Distance ${formatDistance(tr.distanceMeters)} · Ascent +${formatElevation(tr.ascent || 0)} · Peak ${formatElevation(tr.maxEle)}`;
      }
      metricsCol.append(distEl, eleEl);

      const syncRowBadgeInPlace = () => {
        const nextBadge = mainCol.querySelector('.recap-name-badge');
        if (nextBadge instanceof HTMLElement) {
          const isCustom = tr.nameSource === 'custom';
          const isCloud = tr.nameSource === 'cloud';
          nextBadge.className = `recap-name-badge${isCustom ? ' is-custom' : (isCloud ? ' is-cloud' : (tr.nameSource === 'fallback' ? ' is-fallback' : ''))}`;
          nextBadge.textContent = isCustom
            ? (zh ? '已命名' : 'Named')
            : (isCloud ? (zh ? '云端匹配' : 'Cloud') : (tr.nameSource === 'fallback' ? (zh ? '待命名' : 'Unnamed') : (zh ? '已识别' : 'Auto')));
        }
        const shownAfter = zh ? (tr.smartNameZh || tr.name) : (tr.smartNameEn || tr.name);
        if (input.value !== shownAfter) input.value = shownAfter;
      };

      input.dataset.fp = tr.fingerprint;
      let skipNextChange = false;
      input.addEventListener('blur', () => {
        if (deferredCloudEditorRefresh && editorOpen && !nameEditorList.contains(document.activeElement)) {
          deferredCloudEditorRefresh = false;
          renderNameEditorList();
        }
      });
      input.addEventListener('change', () => {
        if (skipNextChange || !input.isConnected) {
          skipNextChange = false;
          return;
        }
        const val = input.value.trim();
        const prevActive = document.activeElement instanceof HTMLInputElement
          ? document.activeElement.dataset.fp
          : null;
        saveCustomName(tr.fingerprint, val, tr);
        applySavedTrackNames(extracted);
        rebuildDataset();
        if (editorOpen) {
          if (onlyUnnamed) {
            renderNameEditorList();
          } else {
            syncRowBadgeInPlace();
          }
          if (renameOpen) renderRenamePreview();
          if (onlyUnnamed && prevActive && prevActive !== tr.fingerprint) {
            const target = [...nameEditorList.querySelectorAll('.recap-name-input')]
              .find((el) => el instanceof HTMLInputElement && el.dataset.fp === prevActive);
            if (target instanceof HTMLInputElement) target.focus();
          }
        }
      });

      input.addEventListener('keydown', (ev) => {
        if (ev.isComposing || ev.keyCode === 229) return;
        if (ev.key === 'Enter') {
          ev.preventDefault();
          const val = input.value.trim();
          const nextInput = inputs[rowPos + 1];
          const currentShown = zh ? (tr.smartNameZh || tr.name) : (tr.smartNameEn || tr.name);
          if (val !== currentShown) {
            skipNextChange = true;
            saveCustomName(tr.fingerprint, val, tr);
            applySavedTrackNames(extracted);
            rebuildDataset();
            if (editorOpen) {
              if (onlyUnnamed) {
                renderNameEditorList();
                const nextEl = nameEditorList.querySelectorAll('.recap-name-input')[rowPos];
                if (nextEl instanceof HTMLInputElement) {
                  nextEl.focus();
                  nextEl.select();
                }
              } else {
                syncRowBadgeInPlace();
                if (renameOpen) renderRenamePreview();
                if (nextInput instanceof HTMLInputElement) {
                  nextInput.focus();
                  nextInput.select();
                }
              }
            }
          } else if (nextInput) {
            nextInput.focus();
            nextInput.select();
          }
        }
      });

      row.append(num, thumb, mainCol, metricsCol);
      nameEditorList.append(row);
    });
  }

  let copyBtnTimer = null;
  let saveOneBtnTimer = null;
  let saveAllBtnTimer = null;

  async function handleCopyAiList() {
    const allList = currentOrderedTracks();
    const targetPairs = allList
      .map((tr, idx) => ({ tr, seq: idx + 1 }))
      .filter(({ tr }) => (!onlyUnnamed || tr.nameSource === 'fallback' || tr.nameSource === 'cluster'));
    const exportTracks = targetPairs.length > 0 ? targetPairs.map((p) => p.tr) : allList;
    const exportIndices = targetPairs.length > 0 ? targetPairs.map((p) => p.seq) : undefined;
    const text = formatAiExportList(exportTracks, zh, { indices: exportIndices });

    // Optimistic immediate UI feedback so clicking feels instant even on large track sets
    showRecapToast(t('recap.aiCopied', { count: exportTracks.length }), 3600);
    copyAiLabel.textContent = `✓ ${t('recap.aiCopiedBtn', { count: exportTracks.length })}`;
    copyAiBtn.classList.add('is-done');
    if (copyBtnTimer) clearTimeout(copyBtnTimer);
    copyBtnTimer = setTimeout(() => {
      copyAiLabel.textContent = t('recap.aiCopy');
      copyAiBtn.classList.remove('is-done');
      copyBtnTimer = null;
    }, 2200);

    let ok = false;
    if (typeof copyText === 'function') {
      try {
        await copyText(text);
        ok = true;
      } catch {
        ok = await copyTextSafe(text);
      }
    } else {
      ok = await copyTextSafe(text);
    }
    if (!ok && !closed) {
      if (copyBtnTimer) clearTimeout(copyBtnTimer);
      copyBtnTimer = null;
      copyAiLabel.textContent = t('recap.aiCopy');
      copyAiBtn.classList.remove('is-done');
      showRecapToast(t('recap.aiCopyFailed'), 3200);
    }
  }

  function handleApplyAiBatch() {
    const raw = batchTextarea.value.trim();
    if (!raw) return;
    const list = currentOrderedTracks();
    const updated = parseAndApplyAiBatchImport(raw, list);
    if (updated > 0) {
      batchTextarea.value = '';
      batchOpen = false;
      batchBox.hidden = true;
      pasteAiBtn.classList.remove('is-active');
      applySavedTrackNames(extracted);
      rebuildDataset();
      if (editorOpen) renderNameEditorList();
      if (renameOpen) renderRenamePreview();
      showRecapToast(t('recap.aiApplied', { count: updated }), 3400);
    } else {
      showRecapToast(t('recap.aiNoMatch'), 3200);
    }
  }

  function flushDeferredPosterRefresh() {
    if (closed || editorOpen || cleanDrawerOpen) return;
    if (!posterDirty && !demPendingRefresh) return;
    const needsDem = posterDirty;
    posterDirty = false;
    demPendingRefresh = false;
    clearRenderCaches();
    renderThumbs();
    renderStage();
    if (lightboxOpen) renderLightbox();
    if (needsDem) scheduleHardestDemRefresh();
  }

  function scheduleHardestDemRefresh() {
    demAbortController?.abort();
    const controller = new AbortController();
    demAbortController = controller;
    const targetDs = dataset;
    ensureHardestTrackDem(targetDs, { signal: controller.signal }).then((loaded) => {
      if (closed || controller.signal.aborted || !loaded || dataset !== targetDs || !stageCanvas.isConnected) return;
      if (editorOpen || cleanDrawerOpen) {
        demPendingRefresh = true;
        return;
      }
      clearRenderCaches();
      renderThumbs();
      renderStage();
      if (lightboxOpen) renderLightbox();
    });
  }

  function rebuildDataset() {
    applySavedTrackNames(extracted);
    dataset = buildRecapDataset(extracted, { year: selectedYear, includeExcludedIds, keepVehicleIds });
    selectedYear = dataset.activeYear;
    const prevId = cards[activeIndex]?.id;
    cards = buildRecapCards(dataset, zh);
    const nextIdx = cards.findIndex((c) => c.id === prevId);
    activeIndex = nextIdx >= 0 ? nextIdx : 0;
    clearRenderCaches();
    renderControls();
    if (cleanDrawerOpen) renderCleanDrawer();
    if (editorOpen || cleanDrawerOpen) {
      posterDirty = true;
      return;
    }
    posterDirty = false;
    demPendingRefresh = false;
    renderThumbs();
    renderStage();
    if (lightboxOpen) renderLightbox();
    scheduleHardestDemRefresh();
  }

  function snapshotExportState() {
    return {
      dataset,
      cards: cards.slice(),
      skinId,
      coverLabelMode,
      showRegions,
    };
  }

  async function exportCardAt(idx, stamp, snap = snapshotExportState()) {
    const card = snap.cards[idx];
    if (!card || closed) return;
    if (card.id === 'hardest') {
      await ensureHardestTrackDem(snap.dataset, { signal: demAbortController?.signal });
      if (closed) return;
    }
    const fullCanvas = renderRecapCardCanvas({
      dataset: snap.dataset,
      cardId: card.id,
      pageIndex: idx,
      totalPages: snap.cards.length,
      skinId: snap.skinId,
      zh,
      showRegions: snap.showRegions,
      coverLabelMode: snap.coverLabelMode,
      preview: false,
    });
    let blob;
    try {
      blob = await canvasToPngBlob(fullCanvas);
    } finally {
      fullCanvas.width = 0;
      fullCanvas.height = 0;
    }
    if (closed) return;
    const fileName = makeExportFileName(snap.dataset.activeYear, idx, card.id, snap.skinId, {
      coverLabelMode: snap.coverLabelMode,
      showRegions: snap.showRegions,
      stamp,
    });
    if (window.chrome?.webview && typeof post === 'function') {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      if (closed) return;
      const ack = typeof awaitOverlayExport === 'function' ? awaitOverlayExport() : null;
      postChunkedPng(post, bytes, fileName);
      if (ack) await ack;
    } else {
      triggerBrowserDownload(blob, fileName);
    }
  }

  async function handleSaveOne() {
    if (exporting || closed) return;
    exporting = true;
    saveOneBtn.disabled = true;
    saveAllBtn.disabled = true;
    try {
      const stamp = makeExportStamp();
      await exportCardAt(activeIndex, stamp);
      if (closed) return;
      showRecapToast(t('recap.savedOne'), 3000);
      saveOneLabel.textContent = `✓ ${t('recap.savedOneBtn')}`;
      saveOneBtn.classList.add('is-done');
      if (saveOneBtnTimer) clearTimeout(saveOneBtnTimer);
      saveOneBtnTimer = setTimeout(() => {
        if (closed) return;
        saveOneLabel.textContent = t('recap.saveOne');
        saveOneBtn.classList.remove('is-done');
        saveOneBtnTimer = null;
      }, 2200);
    } catch (err) {
      if (!closed) {
        showRecapToast(t('recap.exportFailed', { detail: err?.message || String(err) }), 4000);
      }
    } finally {
      exporting = false;
      if (!closed) {
        saveOneBtn.disabled = false;
        saveAllBtn.disabled = false;
      }
    }
  }

  async function handleSaveAll() {
    if (exporting || closed) return;
    exporting = true;
    saveOneBtn.disabled = true;
    saveAllBtn.disabled = true;
    let succeeded = false;
    const snap = snapshotExportState();
    const total = snap.cards.length;
    try {
      const stamp = makeExportStamp();
      for (let i = 0; i < total; i++) {
        if (closed) return;
        saveAllLabel.textContent = t('recap.savingProgress', { current: i + 1, total });
        saveAllCount.hidden = true;
        await exportCardAt(i, stamp, snap);
        if (closed) return;
        if (i < total - 1 && !(window.chrome?.webview && typeof awaitOverlayExport === 'function')) {
          await sleep(140);
        }
      }
      if (closed) return;
      succeeded = true;
      showRecapToast(t('recap.savedAll', { count: total }), 3600);
    } catch (err) {
      if (!closed) {
        showRecapToast(t('recap.exportFailed', { detail: err?.message || String(err) }), 4000);
      }
    } finally {
      exporting = false;
      if (!closed) {
        saveOneBtn.disabled = false;
        saveAllBtn.disabled = false;
        if (succeeded) {
          saveAllLabel.textContent = `✓ ${t('recap.savedAllBtn', { count: total })}`;
          saveAllCount.hidden = true;
          saveAllBtn.classList.add('is-done');
          if (saveAllBtnTimer) clearTimeout(saveAllBtnTimer);
          saveAllBtnTimer = setTimeout(() => {
            if (closed) return;
            setSaveAllIdleLabel();
            saveAllBtn.classList.remove('is-done');
            saveAllBtnTimer = null;
          }, 2400);
        } else {
          setSaveAllIdleLabel();
        }
      }
    }
  }

  function closeModal() {
    if (closed) return;
    closed = true;
    blurInside(backdrop);
    post?.('recap-state\t0');
    thumbRenderToken += 1;
    cloudSyncController.abort();
    demAbortController?.abort();
    demAbortController = null;
    miniThumbCache.clear();
    flushPeakStore();
    if (enterRaf1 !== null) { cancelAnimationFrame(enterRaf1); enterRaf1 = null; }
    if (enterRaf2 !== null) { cancelAnimationFrame(enterRaf2); enterRaf2 = null; }
    if (enterSuspendTimer) { clearTimeout(enterSuspendTimer); enterSuspendTimer = null; }
    if (enterCleanupTimer) { clearTimeout(enterCleanupTimer); enterCleanupTimer = null; }
    if (toastTimer) clearTimeout(toastTimer);
    if (copyBtnTimer) clearTimeout(copyBtnTimer);
    if (saveOneBtnTimer) clearTimeout(saveOneBtnTimer);
    if (saveAllBtnTimer) clearTimeout(saveAllBtnTimer);
    document.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('resize', onLightboxResize);
    window.removeEventListener('resize', onWindowResizeForPopover);
    modal.removeEventListener('pointerdown', onModalPointerDown);
    document.body.classList.remove('is-recap-open');
    syncTextInput?.();
    if (activeClose === closeModal) activeClose = null;
    if (activeEscapeHandler === handleEscapeAction) activeEscapeHandler = null;
    if (activeRefreshHandler === refreshStudio) activeRefreshHandler = null;
    if (reduceMotionQuery?.matches || !backdrop.isConnected) {
      backdrop.remove();
      clearRenderCaches();
      clearRecapRenderCaches();
      onClosed?.();
    } else {
      let removed = false;
      const finishRemove = () => {
        if (removed) return;
        removed = true;
        backdrop.remove();
        clearRenderCaches();
        if (!isRecapStudioOpen()) {
          clearRecapRenderCaches();
          onClosed?.();
        }
      };
      backdrop.classList.remove('is-enter-prep', 'is-entering');
      requestAnimationFrame(() => {
        if (removed) return;
        backdrop.classList.add('is-leaving');
        backdrop.addEventListener('transitionend', (ev) => {
          if (ev.target === backdrop && ev.propertyName === 'opacity') finishRemove();
        });
        setTimeout(finishRemove, 240);
      });
    }
  }

  function refreshStudio(opts = {}) {
    if (closed) return;
    if (typeof opts.zh === 'boolean') zh = opts.zh;
    stageCanvas.title = t('recap.zoomOpenTitle');
    saveOneLabel.textContent = t('recap.saveOne');
    clearRenderCaches();
    rebuildDataset();
    if (editorOpen) renderNameEditorList();
  }

  function handleEscapeAction() {
    if (closed) return false;
    if (displayPopoverOpen) {
      closeDisplayPopover();
    } else if (lightboxOpen) {
      closeLightbox();
    } else if (batchOpen) {
      closeBatchBox();
    } else if (renameOpen) {
      closeRenameBox();
    } else if (cleanDrawerOpen) {
      cleanDrawerOpen = false;
      cleanDrawer.hidden = true;
      cleanBtn.classList.remove('is-active');
      syncControlContext();
      flushDeferredPosterRefresh();
    } else if (editorOpen) {
      closeNameEditor();
    } else {
      closeModal();
    }
    return true;
  }

  function onKeyDown(ev) {
    if (ev.isComposing || ev.keyCode === 229) return;
    const targetTag = ev.target && /** @type {HTMLElement} */ (ev.target).tagName;
    if (targetTag === 'INPUT' || targetTag === 'TEXTAREA') {
      if (ev.key === 'Escape') {
        handleEscapeAction();
        ev.preventDefault();
      }
      return;
    }
    if (ev.key === 'ArrowLeft') {
      if (editorOpen || cleanDrawerOpen) return;
      if (activeIndex > 0) {
        activeIndex -= 1;
        renderStage();
        if (lightboxOpen) renderLightbox();
      }
      ev.preventDefault();
    } else if (ev.key === 'ArrowRight') {
      if (editorOpen || cleanDrawerOpen) return;
      if (activeIndex < cards.length - 1) {
        activeIndex += 1;
        renderStage();
        if (lightboxOpen) renderLightbox();
      }
      ev.preventDefault();
    } else if (ev.key === 'Escape') {
      handleEscapeAction();
      ev.preventDefault();
    }
  }

  // Lightbox interactions: wheel zoom, drag pan, double-click 1:1/fit toggle, blank-area click close
  let dragging = false;
  let pointerDownOnBlank = false;
  let suppressNextBlankClick = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragOrigPanX = 0;
  let dragOrigPanY = 0;

  stageCanvas.addEventListener('click', openLightbox);
  lbCloseBtn.addEventListener('click', closeLightbox);

  cleanBtn.addEventListener('click', () => {
    cleanDrawerOpen = !cleanDrawerOpen;
    if (cleanDrawerOpen && editorOpen) {
      editorOpen = false;
      nameEditor.hidden = true;
      editNamesBtn.classList.remove('is-active');
    }
    cleanDrawer.hidden = !cleanDrawerOpen;
    cleanBtn.classList.toggle('is-active', cleanDrawerOpen);
    if (cleanDrawerOpen) renderCleanDrawer();
    syncControlContext();
  });
  cleanDoneBtn.addEventListener('click', () => {
    cleanDrawerOpen = false;
    cleanDrawer.hidden = true;
    cleanBtn.classList.remove('is-active');
    syncControlContext();
    flushDeferredPosterRefresh();
  });
  lbPrevBtn.addEventListener('click', () => {
    if (activeIndex > 0) {
      activeIndex -= 1;
      renderStage();
      renderLightbox();
    }
  });
  lbNextBtn.addEventListener('click', () => {
    if (activeIndex < cards.length - 1) {
      activeIndex += 1;
      renderStage();
      renderLightbox();
    }
  });
  lbZoomInBtn.addEventListener('click', () => setLightboxZoom(zoomScale * 1.25));
  lbZoomOutBtn.addEventListener('click', () => setLightboxZoom(zoomScale / 1.25));
  lbFitBtn.addEventListener('click', () => {
    panX = 0;
    panY = 0;
    setLightboxZoom(computeFitScale());
  });
  lbOneToOneBtn.addEventListener('click', () => {
    panX = 0;
    panY = 0;
    setLightboxZoom(1);
  });

  lbViewport.addEventListener('wheel', (ev) => {
    if (!lightboxOpen) return;
    ev.preventDefault();
    const factor = ev.deltaY < 0 ? 1.15 : 1 / 1.15;
    setLightboxZoom(zoomScale * factor);
  }, { passive: false });

  lbViewport.addEventListener('dblclick', () => {
    const fit = computeFitScale();
    panX = 0;
    panY = 0;
    if (Math.abs(zoomScale - fit) < 0.08) setLightboxZoom(1);
    else setLightboxZoom(fit);
  });

  lbViewport.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0) return;
    suppressNextBlankClick = false;
    pointerDownOnBlank = ev.target === lbViewport;
    if (pointerDownOnBlank) return;
    if (zoomScale <= computeFitScale() * 1.02) return;
    dragging = true;
    dragStartX = ev.clientX;
    dragStartY = ev.clientY;
    dragOrigPanX = panX;
    dragOrigPanY = panY;
    lbViewport.classList.add('is-dragging');
    try { lbViewport.setPointerCapture(ev.pointerId); } catch { /* ignore */ }
  });

  lbViewport.addEventListener('pointermove', (ev) => {
    if (!dragging) return;
    const dx = ev.clientX - dragStartX;
    const dy = ev.clientY - dragStartY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) suppressNextBlankClick = true;
    panX = dragOrigPanX + dx;
    panY = dragOrigPanY + dy;
    applyLightboxTransform();
  });

  const endLightboxDrag = (ev) => {
    if (!dragging) return;
    dragging = false;
    lbViewport.classList.remove('is-dragging');
    try {
      if (lbViewport.hasPointerCapture?.(ev.pointerId)) {
        lbViewport.releasePointerCapture(ev.pointerId);
      }
    } catch { /* ignore */ }
  };
  lbViewport.addEventListener('pointerup', endLightboxDrag);
  lbViewport.addEventListener('pointercancel', endLightboxDrag);

  lbViewport.addEventListener('click', (ev) => {
    if (!lightboxOpen) return;
    const startedOnBlank = pointerDownOnBlank;
    pointerDownOnBlank = false;
    if (suppressNextBlankClick) {
      suppressNextBlankClick = false;
      return;
    }
    if (startedOnBlank && ev.target === lbViewport) {
      closeLightbox();
    }
  });

  function onLightboxResize() {
    if (!lightboxOpen) return;
    const fit = computeFitScale();
    if (zoomScale <= fit * 1.02) {
      zoomScale = fit;
      panX = 0;
      panY = 0;
    }
    applyLightboxTransform();
  }
  const onModalPointerDown = (ev) => {
    if (!displayPopoverOpen) return;
    if (ev.target instanceof Node && !displayPopover.contains(ev.target) && !displayTrigger.contains(ev.target)) {
      closeDisplayPopover();
    }
  };
  modal.addEventListener('pointerdown', onModalPointerDown);

  window.addEventListener('resize', onLightboxResize);
  const onWindowResizeForPopover = () => {
    if (displayPopoverOpen) closeDisplayPopover();
  };
  window.addEventListener('resize', onWindowResizeForPopover);

  editNamesBtn.addEventListener('click', () => {
    editorOpen = !editorOpen;
    if (editorOpen && cleanDrawerOpen) {
      cleanDrawerOpen = false;
      cleanDrawer.hidden = true;
      cleanBtn.classList.remove('is-active');
    }
    if (!editorOpen) {
      closeNameEditor();
    } else {
      nameEditor.hidden = false;
      editNamesBtn.classList.add('is-active');
      shareGuideBar.hidden = isCloudShareEnabled() || hasPromptedCloudShare();
      renderNameEditorList();
      syncControlContext();
    }
  });

  filterBtn.addEventListener('click', () => {
    onlyUnnamed = !onlyUnnamed;
    renderNameEditorList();
  });

  cloudShareBtn.addEventListener('click', () => {
    const next = !isCloudShareEnabled();
    setCloudShareEnabled(next);
    if (next) {
      markCloudSharePrompted();
      shareGuideBar.hidden = true;
    }
    syncCloudShareBtnUi();
    onPreferenceChange?.();
    showRecapToast(next ? t('recap.cloudShareOnToast') : t('recap.cloudShareOffToast'), 3200);
    if (next) triggerCloudSyncIfOptedIn();
  });

  copyAiBtn.addEventListener('click', () => { void handleCopyAiList(); });

  pasteAiBtn.addEventListener('click', () => {
    if (batchOpen) {
      closeBatchBox();
    } else {
      if (renameOpen) closeRenameBox();
      batchOpen = true;
      batchBox.hidden = false;
      pasteAiBtn.classList.add('is-active');
      batchTextarea.focus();
    }
  });

  renameFilesBtn.addEventListener('click', () => {
    if (renameOpen) {
      closeRenameBox();
    } else {
      if (batchOpen) closeBatchBox();
      renderRenamePreview();
      renameOpen = true;
      renameBox.hidden = false;
      renameFilesBtn.classList.add('is-active');
    }
  });

  renameCancelBtn.addEventListener('click', closeRenameBox);
  renameConfirmBtn.addEventListener('click', () => { void handleConfirmBatchRename(); });

  batchCancelBtn.addEventListener('click', closeBatchBox);

  batchApplyBtn.addEventListener('click', handleApplyAiBatch);

  nameEditorDone.addEventListener('click', closeNameEditor);

  regionBtn.addEventListener('click', () => {
    showRegions = !showRegions;
    clearRenderCaches();
    renderControls();
    renderThumbs();
    renderStage();
  });

  prevBtn.addEventListener('click', () => {
    if (activeIndex > 0) {
      activeIndex -= 1;
      renderStage();
    }
  });

  nextBtn.addEventListener('click', () => {
    if (activeIndex < cards.length - 1) {
      activeIndex += 1;
      renderStage();
    }
  });

  saveOneBtn.addEventListener('click', () => { void handleSaveOne(); });
  saveAllBtn.addEventListener('click', () => { void handleSaveAll(); });
  closeBtn.addEventListener('click', closeModal);

  document.addEventListener('keydown', onKeyDown);
  activeClose = closeModal;
  activeEscapeHandler = handleEscapeAction;
  activeRefreshHandler = refreshStudio;

  renderControls();
  renderThumbs({ delayMs: skipMotion ? 0 : 340 });
  renderStage();
  if (!skipMotion) {
    // Trigger CSS dissolve only after initial poster & controls are painted so frame 0 starts at 60fps.
    enterRaf1 = requestAnimationFrame(() => {
      enterRaf1 = null;
      if (closed) return;
      enterRaf2 = requestAnimationFrame(() => {
        enterRaf2 = null;
        if (closed) return;
        backdrop.classList.remove('is-enter-prep');
        backdrop.classList.add('is-entering');
        if (!document.body.classList.contains('is-recap-open')) {
          const onEnterEnd = (/** @type {TransitionEvent} */ ev) => {
            if (ev.target !== backdrop || ev.propertyName !== 'opacity') return;
            backdrop.removeEventListener('transitionend', onEnterEnd);
            suspendMapNow();
          };
          backdrop.addEventListener('transitionend', onEnterEnd);
          enterSuspendTimer = setTimeout(() => {
            backdrop.removeEventListener('transitionend', onEnterEnd);
            suspendMapNow();
          }, 290);
        }
        enterCleanupTimer = setTimeout(() => {
          enterCleanupTimer = null;
          backdrop.classList.remove('is-entering');
        }, 380);
      });
    });
  }
  scheduleHardestDemRefresh();

  let cloudSyncStarted = false;
  function triggerCloudSyncIfOptedIn() {
    if (cloudSyncStarted || closed || !isCloudShareEnabled()) return;
    cloudSyncStarted = true;
    void syncCloudShardsForTracks(extracted, { signal: cloudSyncController.signal }).then((res) => {
      if (closed || cloudSyncController.signal.aborted || !res.updatedProvinces) return;
      const before = extracted.map((x) => `${x.smartNameZh}|${x.nameSource}`);
      applySavedTrackNames(extracted);
      let newlyCloudMatched = 0;
      const changed = extracted.some((x, i) => {
        const diff = `${x.smartNameZh}|${x.nameSource}` !== before[i];
        if (diff && x.nameSource === 'cloud') {
          newlyCloudMatched += 1;
          if (x.fingerprint) freshCloudFingerprints.add(x.fingerprint);
        }
        return diff;
      });
      if (changed) {
        rebuildDataset();
        if (editorOpen) {
          if (nameEditorList.contains(document.activeElement)) {
            deferredCloudEditorRefresh = true;
          } else {
            renderNameEditorList();
          }
        }
        if (newlyCloudMatched > 0) {
          showRecapToast(t('recap.cloudMatchedToast', { count: newlyCloudMatched }), 3200);
        }
      }
    });
  }

  // Sync community provincial route shards only when the user explicitly opted in to route sharing
  triggerCloudSyncIfOptedIn();
}
