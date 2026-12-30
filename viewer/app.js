// Track viewer page: loads the file from ?src=, draws it with Leaflet and reports "ready\t<summary>" or
// "error:<text>" to the plugin (window.chrome.webview). Works in any browser through a local web server.
// FIT is recognised by its binary signature. GPX and KML are recognised by their root element, so a
// mis-named text track still opens.
import { summarize } from './track-summary.js';
import { createRouteModel } from './route-model.js';
import { ensureI18nDomain, getLang, isChinese, onLangChange, setLang, t, units } from './i18n.js';
import { ensureStylesheet } from './lazy-css.js';
import { createSingleTrackRecog } from './single-track-recog.js';
import { createLazyMeasurement, createLazyOverlayExport, createLazyPlaybackBinding } from './lazy-tools.js';
import { THEMES, formatGlassTint, getGlassTint, getTheme, initTheme, onGlassTintChange, onThemeChange, setGlassTint, setTheme, syncGlassTint } from './theme.js';
import { createLiquidGlassController } from './liquid-glass.js';
import { attachSwissScaleRatio } from './swiss-scale.js';
import { installSpaceGuard } from './focus.js';
import { createProfileController } from './profile-controller.js';
import {
  LAYERS,
  attachMapAttribution,
  createCollapsibleAttribution,
  createLayerSwitcher,
  loadCustomProviders,
  createLocateControl,
  createCompassControl,
  createMap3DControl,
  createMobileGpsControl,
  savedLayer,
  savedTileCache,
} from './map-controls.js';
import {
  distanceStepMeters,
  formatCoord,
  formatDistance,
  formatDuration,
  formatElevation,
  formatRange,
  formatSpeed,
  formatTimer,
  formatters,
  getUnitSystem,
  initUnitSystem,
  isImperial,
  setTrackTimezoneByLongitude,
  setUnitSystem,
} from './format.js';
import { createWaypointContent, renderPointPopup } from './waypoint-content.js';
import {
  createViewModeState,
  get3DController,
  is3DActive,
} from './view-mode.js';
import { create3DViewController } from './view-3d-controller.js';
import { getDiagnostics, recordDiagnostic } from './diagnostics.js';
import { createSummaryView, trackSummaryText } from './summary-view.js';
import { matchActivityType } from './activity-presets.js';
import { analyseSplits, splitCount } from './split-analysis.js';
import { createTrackLayer } from './track-layer.js';
import { createTrackViewController } from './track-view-controller.js';
import { createTrackColorControl, savedTrackColor } from './track-color-control.js';
import { createWaypointController } from './waypoint-controller.js';
import { createKeyboardController } from './keyboard-controller.js';
import { getSavedPlaybackMarkerStyle } from './playback-marker-meta.js';
import { MAP_OVERLAYS } from './layer-registry.js';
import { customEntryDisplayName } from './custom-layers.js';
import {
  dismissRegionalPreset,
  loadDismissedRegionalPresets,
  matchRegionalPreset,
} from './regional-presets.js';
import { createMapView } from './map-view.js';
import { createUiFeedback } from './ui-feedback.js';
import { createToolbox } from './toolbox.js';
import { installOverlayScrollbars } from './overlay-scrollbars.js';
import {
  TERRAIN_PROVIDERS,
  WEATHER_CATEGORIES,
  WEATHER_PROVIDERS,
  WEATHER_TARGETS,
  availableTargets,
  normalizeAnyWeatherProvider,
  openExternal,
  saveProviderForCategory,
  saveWeatherCategory,
  savedActiveWeatherProvider,
  savedProviderForCategory,
  savedWeatherCategory,
  weatherTargetPoint,
  weatherUrl,
  zoomFor,
} from './weather.js';
import { iconElement, installLeafletIcons } from './icons.js';
import { gradeAwareHikeSeconds } from './track-analysis.js';
import { readStored, writeStored } from './storage.js';
import { computeSunTimes } from './sun-times.js';
import { estimateTimezoneHours } from './geo.js';
import { coordinateTargets } from './coordinates.js';
import { createHostBridge } from './host-bridge.js';
import { createTestApi } from './test-api.js';
import {
  getWebBridgeMode,
  notifyParentOpenLocalFiles,
  notifyParentRequestSafeArea,
  registerParentBackHandler,
  registerParentSafeAreaHandler,
  waitForWebBridgeTrack,
} from './web-bridge.js';
import {
  configureTrackFileInput,
  isMobilePlatform,
  partitionTrackFiles,
  shareTrackFileForBrowser,
  triggerBlobDownload,
} from './mobile-compat.js';

const L = window.L;
const params = new URLSearchParams(location.search);
const src = params.get('src');
let fileName = params.get('name') || fileNameFromSource(src);
const appVersion = params.get('ver') || '';
const forceMobileHud = params.get('mobileHud') === '1';

let landscapeCollapsedProfile = false;
let activeProfile = null;
let mobileShell = null;

function computeMobileLandscapeActive() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (window.chrome?.webview) return false;
  return isMobilePlatform() && window.innerWidth > window.innerHeight && window.innerHeight <= 520;
}

function computeMobileHudActive() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (window.chrome?.webview) return false;
  return forceMobileHud
    || (isMobilePlatform() && window.innerWidth <= 520)
    || computeMobileLandscapeActive();
}

function syncMobileHudClass() {
  if (typeof document === 'undefined') return false;
  const active = computeMobileHudActive();
  const landscape = computeMobileLandscapeActive();
  const prevHud = document.body.classList.contains('mobile-hud');
  const prevLandscape = document.body.classList.contains('mobile-landscape');
  let changed = false;
  if (active !== prevHud) {
    document.body.classList.toggle('mobile-hud', active);
    changed = true;
  }
  if (landscape !== prevLandscape) {
    document.body.classList.toggle('mobile-landscape', landscape);
    if (landscape && activeProfile && !activeProfile.isCollapsed?.() && !document.body.classList.contains('mobile-shell-active')) {
      landscapeCollapsedProfile = true;
      activeProfile.setCollapsed?.(true, { instant: true });
    } else if (!landscape && landscapeCollapsedProfile && activeProfile?.isCollapsed?.()) {
      landscapeCollapsedProfile = false;
      activeProfile.setCollapsed?.(false, { instant: true });
    }
    changed = true;
  }
  if (changed) syncMobileProfileTriggers();
  return changed;
}

/** Keeps compact mobile triggers for splits & multi-track synced inside the bottom profile bar. */
function syncMobileProfileTriggers() {
  if (typeof document === 'undefined') return;
  const labelRow = document.querySelector('#profile .label');
  if (!labelRow) return;
  if (!document.body.classList.contains('mobile-hud') || document.body.classList.contains('mobile-shell-active')) {
    labelRow.querySelector('.profile-mobile-splits')?.remove();
    labelRow.querySelector('.profile-mobile-tracks')?.remove();
    return;
  }
  const playbackToggle = labelRow.querySelector('.profile-playback-toggle');
  const insertAnchor = playbackToggle || labelRow.querySelector('.split-focus-badge') || null;

  const syncChip = ({ className, sourceId, toggleSel, countSel, iconName }) => {
    const source = document.getElementById(sourceId);
    let btn = /** @type {HTMLButtonElement | null} */ (labelRow.querySelector(`.${className}`));
    if (!source || source.hidden) {
      btn?.remove();
      return;
    }
    if (!btn) {
      btn = /** @type {HTMLButtonElement} */ (el('button', `profile-climbs-toggle ${className}`));
      btn.type = 'button';
      btn.append(
        iconElement(iconName, { size: 14, className: 'profile-toggle-icon' }),
        el('span', 'profile-toggle-badge', ''),
      );
      btn.addEventListener('click', () => {
        const target = /** @type {HTMLButtonElement | null} */ (document.querySelector(`#${sourceId} ${toggleSel}`));
        target?.click();
      });
      if (insertAnchor && insertAnchor.parentElement === labelRow) {
        labelRow.insertBefore(btn, insertAnchor);
      } else {
        labelRow.append(btn);
      }
    }
    const expanded = source.classList.contains('expanded');
    const filtered = source.classList.contains('filtered');
    const sourceToggle = source.querySelector(toggleSel);
    const countText = source.querySelector(countSel)?.textContent?.trim() || '';
    const badge = btn.querySelector('.profile-toggle-badge');
    if (badge) badge.textContent = countText;
    btn.classList.toggle('is-active', expanded || filtered);
    btn.setAttribute('aria-expanded', String(expanded));
    const tip = sourceToggle?.getAttribute('title') || sourceToggle?.getAttribute('aria-label') || '';
    if (tip) {
      btn.title = tip;
      btn.setAttribute('aria-label', tip);
    }
  };

  syncChip({
    className: 'profile-mobile-splits',
    sourceId: 'splits',
    toggleSel: '.split-toggle',
    countSel: '.split-toggle-count-compact',
    iconName: 'route',
  });
  syncChip({
    className: 'profile-mobile-tracks',
    sourceId: 'track-selector',
    toggleSel: '.track-selector-toggle',
    countSel: '.track-selector-count-compact',
    iconName: 'multi-track',
  });
}

syncMobileHudClass();
const timing = {
  /** @type {number | null} */
  parseMs: null,
  /** @type {number | null} */
  prepareMs: null,
  /** @type {number | null} */
  readyMs: null,
  /** @type {number | null} */
  firstPaintMs: null,
  /** @type {number | null} */
  splitFirstOpenMs: null,
};
const hostBridge = createHostBridge();
hostBridge.bufferEarlyMessages();
const {
  hasHost: hasQuickLookHost,
  post,
  decodeMessage,
  copyText,
  clipboardResult,
  persistCustomSources,
  installViewerMessages,
  installTextInputReporting,
} = hostBridge;
if (hasQuickLookHost) document.body.classList.add('ql-host');
const runtimeConfig = window.__TRAILVIEWER_RUNTIME_CONFIG__ || {};
const initialTileCache = savedTileCache(params, runtimeConfig.tileCache);
let photoAttachments = [];
let buildAttachmentItems = null;
let attachmentExporter = null;

function fileNameFromSource(source) {
  if (!source) return t('file.untitled');
  const leaf = source.split(/[?#]/)[0].split('/').pop() || '';
  try {
    return decodeURIComponent(leaf) || t('file.untitled');
  } catch {
    return leaf || t('file.untitled');
  }
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function formatErrorTemperature(minC, avgC, maxC) {
  const toDisplay = (c) => (isImperial() ? Math.round((c * 9) / 5 + 32) : Math.round(c));
  const unit = isImperial() ? '°F' : '°C';
  if (Number.isFinite(minC) && Number.isFinite(maxC)) {
    const lo = toDisplay(minC);
    const hi = toDisplay(maxC);
    return lo === hi ? `${lo} ${unit}` : `${lo}–${hi} ${unit}`;
  }
  if (Number.isFinite(avgC)) return `${toDisplay(avgC)} ${unit}`;
  return null;
}

function buildNoGpsSummaryRows(details) {
  if (!details) return [];
  /** @type {Array<[string, string]>} */
  const rows = [];
  if (details.activityType) {
    const matched = matchActivityType(details.activityType);
    rows.push([t('info.activityType'), matched ? t(`activity.${matched}`) : String(details.activityType)]);
  }
  const range = formatRange(details.start, details.end);
  if (range) rows.push([t('info.date'), range]);
  if (Number.isFinite(details.distanceMeters) && details.distanceMeters > 0) {
    rows.push([t('info.distance'), formatDistance(details.distanceMeters)]);
  }
  if (Number.isFinite(details.elapsedSeconds) && details.elapsedSeconds > 0) {
    rows.push([t('info.totalTime'), formatDuration(details.elapsedSeconds)]);
  }
  if (Number.isFinite(details.timerSeconds) && details.timerSeconds > 0
    && details.timerSeconds !== details.elapsedSeconds) {
    rows.push([t('info.movingTime'), formatDuration(details.timerSeconds)]);
  }
  if (Number.isFinite(details.ascentMeters) && details.ascentMeters > 0) {
    rows.push([t('info.ascent'), formatElevation(details.ascentMeters)]);
  }
  if (Number.isFinite(details.descentMeters) && details.descentMeters > 0) {
    rows.push([t('info.descent'), formatElevation(details.descentMeters)]);
  }
  if (Number.isFinite(details.avgHeartRate) || Number.isFinite(details.maxHeartRate)) {
    const hr = Number.isFinite(details.avgHeartRate) && Number.isFinite(details.maxHeartRate)
      ? `${details.avgHeartRate} / ${details.maxHeartRate} bpm`
      : `${details.avgHeartRate ?? details.maxHeartRate} bpm`;
    rows.push([t('info.heartRate'), hr]);
  }
  if (Number.isFinite(details.calories) && details.calories > 0) {
    rows.push([t('info.calories'), `${details.calories} kcal`]);
  }
  const temp = formatErrorTemperature(details.minTempC, details.avgTempC, details.maxTempC);
  if (temp) rows.push([t('info.temperature'), temp]);
  return rows;
}

function showError(text, activityDetails = null) {
  document.body.classList.add('failed');
  const box = document.getElementById('message');
  if (!box) {
    post(`error:${text}`);
    return;
  }
  const summaryRows = buildNoGpsSummaryRows(activityDetails);
  const hasActivitySummary = summaryRows.length > 0;
  box.classList.toggle('has-activity-summary', hasActivitySummary);
  const copyBtn = /** @type {HTMLButtonElement} */ (el('button', 'error-copy-btn', t('error.copyDetail')));
  copyBtn.type = 'button';
  copyBtn.addEventListener('click', async () => {
    const summaryLines = summaryRows.map(([label, value]) => `${label}: ${value}`);
    const payload = [
      `File: ${fileName}`,
      `Error: ${text}`,
      ...summaryLines,
    ].join('\n');
    try {
      await copyText(payload);
      copyBtn.textContent = t('error.copied');
      setTimeout(() => {
        if (copyBtn.isConnected) copyBtn.textContent = t('error.copyDetail');
      }, 2000);
    } catch {
      // Ignore clipboard failures on error screen.
    }
  });
  const actions = el('div', 'error-actions');
  actions.append(copyBtn);
  const nodes = [
    el('h1', null, hasActivitySummary ? t('error.fitIndoorNoGpsTitle') : t('error.title')),
    el('p', 'file', fileName),
    el('p', 'detail', text),
  ];
  if (hasActivitySummary) {
    const grid = el('dl', 'error-summary-grid');
    for (const [label, value] of summaryRows) {
      const item = el('div', 'error-summary-item');
      item.append(el('dt', null, label), el('dd', null, value));
      grid.append(item);
    }
    nodes.push(grid);
  } else {
    nodes.push(el('p', 'error-hint', t('error.supportedHint')));
  }
  nodes.push(actions);
  box.replaceChildren(...nodes);
  box.hidden = false;
  post(`error:${text}`);
}

function showBridgeWaiting() {
  document.body.classList.remove('failed');
  const box = document.getElementById('message');
  if (!box) return;
  box.classList.remove('has-activity-summary');
  box.replaceChildren(
    el('h1', null, t('webBridge.waitingTitle')),
    el('p', 'detail', t('webBridge.waitingDetail')),
  );
  box.hidden = false;
}

function hideMessageBox() {
  const box = document.getElementById('message');
  if (!box) return;
  box.hidden = true;
  box.replaceChildren();
}

const pointPopup = (point, title, close) => renderPointPopup(point, title, el, close);

// Built on first use: photo-viewer.js is only fetched when the user opens a photo lightbox.
let photoViewerInstance = null;
let photoViewerPromise = null;
function ensurePhotoViewer() {
  if (photoViewerInstance) return Promise.resolve(photoViewerInstance);
  if (!photoViewerPromise) {
    photoViewerPromise = Promise.all([
      import('./photo-viewer.js'),
      ensureStylesheet('css/photos.css'),
    ]).then(([{ createPhotoViewer }]) => {
      photoViewerInstance = createPhotoViewer({
        el,
        formatters,
        formatCoord,
        t,
        onNavigate: (delta) => waypointController?.stepPhoto?.(delta),
        getStopPosition: (point) => waypointController?.photoPositionOf?.(point) || { position: 0, total: 0 },
      });
      return photoViewerInstance;
    }).catch((err) => {
      photoViewerPromise = null;
      throw err;
    });
  }
  return photoViewerPromise;
}
let photoShowToken = 0;
const photoViewer = {
  show(...args) {
    const token = ++photoShowToken;
    if (photoViewerInstance) return photoViewerInstance.show(...args);
    return ensurePhotoViewer().then((viewer) => {
      if (token !== photoShowToken) return;
      return viewer.show(...args);
    });
  },
  hide() {
    photoShowToken += 1;
    photoViewerInstance?.hide();
  },
  relabel() { photoViewerInstance?.relabel(); },
  destroy() { photoViewerInstance?.destroy?.(); },
  stepWithin(delta) { return photoViewerInstance ? photoViewerInstance.stepWithin(delta) : false; },
  current: () => (photoViewerInstance ? photoViewerInstance.current() : null),
  isOpen: () => Boolean(photoViewerInstance && photoViewerInstance.isOpen()),
  count: () => (photoViewerInstance ? photoViewerInstance.count() : 0),
};
const waypointContent = createWaypointContent({ el, src, photoViewer });
const { photosOf, photoPreview } = waypointContent;

// ---------- info box and elevation profile ----------

// Text that lives on the map as long as the file is open (tooltips, the profile's range line). A language
// switch repaints these in place instead of rebuilding the map.
const localizedNodes = [];

function localized(node, fill, attribute = null) {
  if (attribute) node.setAttribute(attribute, fill());
  else node.textContent = fill();
  localizedNodes.push({ node, fill, attribute });
  return node;
}

function pruneLocalized() {
  let write = 0;
  for (let i = 0; i < localizedNodes.length; i += 1) {
    const entry = localizedNodes[i];
    if (!entry.node?.isConnected) continue;
    localizedNodes[write++] = entry;
  }
  localizedNodes.length = write;
}

function repaintLocalized() {
  let write = 0;
  for (let i = 0; i < localizedNodes.length; i += 1) {
    const entry = localizedNodes[i];
    if (!entry.node?.isConnected) continue;
    if (entry.attribute) entry.node.setAttribute(entry.attribute, entry.fill());
    else entry.node.textContent = entry.fill();
    localizedNodes[write++] = entry;
  }
  localizedNodes.length = write;
}

let splitData = null;
let loadSplitsData = () => null;
const splitPanelEl = /** @type {HTMLElement | null} */ (document.getElementById('splits'));
let realSplitController = null;
let splitControllerPromise = null;
let latestSplitSummary = null;
/** @type {import('./types.js').SplitRenderOptions | null} */
let latestSplitOpts = null;
/**
 * @param {import('./types.js').TrackSummary | null} nextSummary
 * @param {import('./types.js').SplitRenderOptions} [opts]
 */
function renderSplitPlaceholder(nextSummary, opts = {}) {
  if (!splitPanelEl) return;
  const count = typeof opts.count === 'number' && Number.isFinite(opts.count) ? opts.count : 0;
  const available = Boolean(opts.available) && count > 0;
  splitPanelEl.hidden = !available;
  splitPanelEl.dataset.mode = 'basic';
  splitPanelEl.classList.remove('expanded');
  if (!available) {
    splitPanelEl.replaceChildren();
    return;
  }
  let toggleEl = /** @type {HTMLButtonElement | null} */ (splitPanelEl.querySelector('#splits-toggle'));
  if (!toggleEl) {
    const headerEl = el('div', 'split-panel-header');
    toggleEl = /** @type {HTMLButtonElement} */ (el('button', 'split-toggle'));
    toggleEl.type = 'button';
    toggleEl.id = 'splits-toggle';
    toggleEl.setAttribute('aria-controls', 'splits-content');
    const label = el('span', 'split-toggle-label');
    label.id = 'splits-title';
    const titleTextEl = el('span', 'split-title-text', '');
    label.append(iconElement('route', { className: 'split-icon' }), titleTextEl);
    const countEl = el('span', 'split-toggle-count', '');
    const compactCountEl = el('span', 'split-toggle-count-compact', '');
    toggleEl.append(label, countEl, compactCountEl, iconElement('chevron-down', { className: 'split-chevron' }));
    toggleEl.addEventListener('click', () => { void splitController.open(); });
    headerEl.append(toggleEl);
    splitPanelEl.setAttribute('aria-labelledby', 'splits-title');
    splitPanelEl.replaceChildren(headerEl);
  }
  toggleEl.setAttribute('aria-expanded', 'false');
  const openTitle = t('splits.openTitle');
  toggleEl.title = openTitle;
  toggleEl.setAttribute('aria-label', openTitle);
  const titleNode = splitPanelEl.querySelector('.split-title-text');
  if (titleNode) titleNode.textContent = t(isImperial() ? 'splits.titleImperial' : 'splits.title');
  const countNode = splitPanelEl.querySelector('.split-toggle-count');
  if (countNode) countNode.textContent = t('splits.count', { count });
  const compactNode = splitPanelEl.querySelector('.split-toggle-count-compact');
  if (compactNode) compactNode.textContent = String(count);
}
function ensureSplitController() {
  if (realSplitController) return Promise.resolve(realSplitController);
  if (!splitControllerPromise) {
    splitControllerPromise = import('./split-view.js').then(({ createSplitsView }) => {
      splitPanelEl?.replaceChildren();
      realSplitController = createSplitsView({
        el,
        t,
        formatSpeed,
        formatTimer,
        loadData: () => loadSplitsData(),
        onLayoutChange: () => mapViewController?.refreshControls({ refitHome: false }),
        onSelect: (split) => focusSplit(split),
      });
      if (latestSplitSummary) {
        realSplitController.render(latestSplitSummary, latestSplitOpts || { reset: true });
      }
      return realSplitController;
    }).catch((err) => {
      splitControllerPromise = null;
      throw err;
    });
  }
  return splitControllerPromise;
}
const splitController = {
  /**
   * @param {import('./types.js').TrackSummary | null} nextSummary
   * @param {import('./types.js').SplitRenderOptions} [opts]
   */
  render(nextSummary, opts = {}) {
    latestSplitSummary = nextSummary;
    latestSplitOpts = opts;
    if (realSplitController) {
      realSplitController.render(nextSummary, opts);
    } else {
      renderSplitPlaceholder(nextSummary, opts);
    }
  },
  open: () => (realSplitController ? realSplitController.open() : ensureSplitController().then((ctrl) => ctrl.open())),
  close: () => { realSplitController?.close(); },
  toggle: () => (realSplitController ? realSplitController.toggle() : ensureSplitController().then((ctrl) => ctrl.open())),
  isOpen: () => Boolean(realSplitController?.isOpen()),
  select: (index) => (realSplitController ? realSplitController.select(index) : ensureSplitController().then((ctrl) => { ctrl.open(); ctrl.select(index); })),
  clearSelection: () => { realSplitController?.clearSelection(); },
  selected: () => (realSplitController ? realSplitController.selected() : null),
  loaded: () => Boolean(realSplitController?.loaded()),
  mode: () => (realSplitController ? realSplitController.mode() : 'basic'),
  setMode: (mode) => (realSplitController ? realSplitController.setMode(mode) : ensureSplitController().then((ctrl) => ctrl.setMode(mode))),
  toggleMode: () => (realSplitController ? realSplitController.toggleMode() : ensureSplitController().then((ctrl) => ctrl.toggleMode())),
};
async function copySummaryText(text) {
  try {
    await copyText(text);
    showToast(t('summary.copied'), 2500);
  } catch (error) {
    showToast(t('summary.copyFailed', { detail: error.message }), 4000);
    throw error;
  }
}

function syncHostTitleMeta(summary, elevations) {
  const parts = [];
  if (summary && Number.isFinite(summary.distanceMeters) && summary.distanceMeters > 0) {
    parts.push(formatDistance(summary.distanceMeters));
  }
  if (elevations && summary?.elevation && Number.isFinite(elevations.ascent) && elevations.ascent > 0) {
    parts.push(`\u25b2 ${formatElevation(elevations.ascent)}`);
  }
  post(`title-meta\t${parts.length > 0 ? encodeURIComponent(parts.join(' \u00b7 ')) : ''}`);
}

let currentLiveState = null;
let currentEditedGpx = null;
/** @type {ReturnType<typeof createSingleTrackRecog> | null} */
let singleTrackRecog = null;

/** @type {boolean | null} */
let memoryCloudShareOptIn = null;
/** @type {Awaited<ReturnType<typeof waitForWebBridgeTrack>> | null} */
let activeBridgeSession = null;

function readCloudShareOptIn() {
  if (memoryCloudShareOptIn !== null) return memoryCloudShareOptIn;
  try {
    const stored = window.localStorage?.getItem('trailviewer.recap.cloudShare.v1');
    if (stored === '1') return true;
    if (stored === '0') return false;
  } catch {
    // Ignore storage errors
  }
  return params.get('recapShare') === '1';
}

/**
 * @param {boolean} enabled
 * @param {{ notifyBridge?: boolean }} [opts]
 */
function writeCloudShareOptIn(enabled, opts = {}) {
  const next = Boolean(enabled);
  memoryCloudShareOptIn = next;
  try {
    window.localStorage?.setItem('trailviewer.recap.cloudShare.v1', next ? '1' : '0');
  } catch {
    // Ignore storage errors (e.g., third-party iframe storage partitioning)
  }
  syncPreferences();
  toolboxController?.render?.();
  if (opts.notifyBridge !== false && !hasQuickLookHost) {
    activeBridgeSession?.notifyCloudShareChanged(next);
  }
}

window.addEventListener('trailviewer-cloud-pref-changed', () => {
  syncPreferences();
});

const renderInfo = createSummaryView({
  el,
  fileName,
  photosOf,
  onCopySummary: copySummaryText,
  onLayoutChange: () => {
    mapViewController?.refreshControls();
    if (!mapViewController) layoutCompareBanner();
  },
  onRepairIntent: (kind) => {
    if (kind === 'anomalies') {
      void openTrackEditor({ initialTool: 'clean', initialSubMode: 'clean' });
    } else if (kind === 'elevation') {
      void openTrackEditor({ initialTool: 'clean', initialSubMode: 'smooth-ele' });
    } else if (kind === 'timeline') {
      void openTrackEditor({ initialTool: 'time', initialSubMode: '' });
    }
  },
  onRenamePrimary: (rawInput, mode = 'match') => singleTrackRecog?.renamePrimary(rawInput, mode) ?? Promise.resolve(false),
});
singleTrackRecog = createSingleTrackRecog({
  hostBridge,
  t,
  isChinese,
  showToast: (text, hold, tone, options) => showToast(text, hold, tone, options),
  getFileName: () => fileName,
  getLiveState: () => currentLiveState,
  getEditedGpx: () => currentEditedGpx,
  renderInfo,
  readCloudShareOptIn,
  writeCloudShareOptIn,
});

// There used to be a bar of key hints across the top of the map. It took the widest part of the window and
// pushed the summary and the corner switches apart, so the keys now live where their own control is: the
// tooltip of the button they stand for (Q/E on the backgrounds, W on the markers, C on the fit button). Keys
// with no button of their own -- the arrows, A/D, S -- are left unsaid.

// ---------- map ----------

let profilePins = [];
const trackLayer = createTrackLayer({
  L,
  el,
  localized,
  t,
  pointPopup,
  onFocusBounds: (bounds, options) => mapViewController?.focusBounds(bounds, options),
  getPinPoints: () => waypointController.renderedPinPoints(),
});
let activeTrackLayer = null;
let trackViewController = null;
let updatePhotoAttachments = null;
let activeHighlightSegments = null;
function clearActiveHighlight() {
  activeHighlightSegments = null;
  activeTrackLayer?.clearSplitHighlight?.();
  active3D()?.setHighlightRange?.(null);
}
function focusSplit(split) {
  if (!split) {
    clearActiveHighlight();
    activeProfile?.clearSplitFocus();
    return;
  }
  const highlight = activeTrackLayer?.highlightRange(split.fromMeters, split.toMeters);
  activeHighlightSegments = highlight?.segments || null;
  active3D()?.setHighlightRange?.(activeHighlightSegments);
  activeProfile?.setSplitFocus(split);
  if (highlight?.bounds.isValid()) {
    const ctrl3d = active3D();
    if (ctrl3d) ctrl3d.fitBounds?.(highlight.bounds, { animate: true });
    else mapViewController?.focusBounds(highlight.bounds, { maxZoom: 16, animate: true });
  }
}
function focusProfileRange(range) {
  if (!range) {
    clearActiveHighlight();
    return;
  }
  splitController.clearSelection?.();
  const highlight = activeTrackLayer?.highlightRange(range.fromMeters, range.toMeters);
  activeHighlightSegments = highlight?.segments || null;
  active3D()?.setHighlightRange?.(activeHighlightSegments);
  if (range.focusMap && highlight?.bounds.isValid()) {
    const ctrl3d = active3D();
    if (ctrl3d) ctrl3d.fitBounds?.(highlight.bounds, { animate: true });
    else mapViewController?.focusBounds(highlight.bounds, { maxZoom: 16, animate: true });
  }
}
const waypointController = createWaypointController({
  L,
  el,
  t,
  units,
  localized,
  photosOf,
  photoPreview,
  pointPopup,
  photoViewer,
  params,
  onPreferenceChange: () => syncPreferences(),
  onVisibilityChange: (visible) => {
    if (!editorSession?.isActive()) {
      activeTrackLayer?.setAnnotationMarkersVisible(visible);
    }
    editorSession?.getOverlay()?.setWaypointsVisible?.(visible);
    active3D()?.setWaypointsVisible?.(visible);
    mobileShell?.syncPinsState?.();
  },
  onFocus: (stop, popup, opts) => {
    if (is3DActive(viewMode) && stop?.point) {
      open3DWaypointCard(stop.point, { focus: true });
      return;
    }
    mapViewController?.focusSelection(
      [stop.point.lat, stop.point.lon],
      { popup, gentle: Boolean(opts?.gentle), popupEl: opts?.popupEl || null },
    );
  },
  onLayoutChange: () => {
    if (!is3DActive(viewMode)) {
      mapViewController?.refreshControls({ refitHome: true, animate: true });
    }
  },
  onOverviewOpen: () => {
    toolboxController?.close();
    layerSwitch?.close();
  },
  setProfilePinsVisible: (visible) => {
    for (const pin of profilePins) pin.node.hidden = !visible;
  },
});
const profileController = createProfileController({
  L,
  el,
  localized,
  t,
  formatters,
  formatDistance,
  formatSpeed,
  formatTimer,
  photosOf,
  getPinsShown: () => waypointController.visible(),
  setProfilePins: (pins) => { profilePins = pins; },
  getStops: () => waypointController.stops(),
  focusStop: (index) => {
    if (!editorSession?.isActive()) waypointController.focus(index);
  },
  revealPoint: (latlng, options) => {
    if (!is3DActive(viewMode)) mapViewController?.revealPoint(latlng, options);
  },
  onHighlight: (lat, lon) => {
    active3D()?.setHighlightPoint?.(lat, lon);
  },
  onLayoutChange: () => {
    if (!is3DActive(viewMode)) {
      mapViewController?.refreshControls({ refitHome: true, animate: true });
    }
  },
  onRangeSelect: (range) => focusProfileRange(range),
  onCropRange: (fromMeters, toMeters) => openTrackEditor({ initialTool: 'crop', cropRange: [fromMeters, toMeters] }),
  isEditingSuspended: () => Boolean(editorSession?.isActive()),
});
let overlayExport = null;
let toolboxController = null;
let measurementController = null;
let mapViewController = null;
let layerSwitch = null;
let trackColorControl = null;
let activeScrub = null;
let playbackController = null;
let currentPlaybackMarker = '';
let isWindowResizing = false;
let pending3DPlaybackPose = null;
/** @type {(pose: any) => void} */
let set3DPlaybackPose = () => {};
/** @type {(fn: (() => void) | null) => void} */
let set3DUserInteractHandler = () => {};
/** @type {(fn: ((holding: boolean) => void) | null) => void} */
let set3DFollowHoldHandler = () => {};
let userDisabled3DFollow = false;

function bindPlaybackToProfile(prof, scrub) {
  playbackController?.destroy?.();
  playbackController = null;
  hostBridge.setPlaybackState(false);
  if (!prof || !Array.isArray(prof.samples) || prof.samples.length < 2) return;
  playbackController = createLazyPlaybackBinding({
    prof,
    scrub,
    hostBridge,
    getActiveProfile: () => activeProfile,
    getActiveScrub: () => activeScrub,
    getActive3D: () => active3D(),
    getIsWindowResizing: () => isWindowResizing,
    setPending3DPlaybackPose: (pose) => { pending3DPlaybackPose = pose; },
    set3DPlaybackPose: (pose) => set3DPlaybackPose(pose),
    set3DUserInteractHandler: (fn) => set3DUserInteractHandler(fn),
    set3DFollowHoldHandler: (fn) => set3DFollowHoldHandler(fn),
    getUserDisabled3DFollow: () => userDisabled3DFollow,
    setUserDisabled3DFollow: (v) => { userDisabled3DFollow = v; },
    setCurrentPlaybackMarker: (safe) => { currentPlaybackMarker = safe; },
    syncPreferences: () => syncPreferences(),
  });
}
let mapInstance = null;
let editorSession = null;
let editorContext = null;
let currentCoordSystem = (params.get('coordSystem') || readStored('coordSystem')) === 'gcj02' ? 'gcj02' : 'wgs84';

function formatTrackParseError(err) {
  if (err?.name === 'FitError') {
    if (err.code === 'noGps' && err.details) {
      return t('error.fitIndoorNoGps');
    }
    const key = {
      notFit: 'error.notFit',
      truncated: 'error.fitTruncated',
      crc: 'error.fitCrc',
      corrupt: 'error.fitCorrupt',
      noGps: 'error.fitNoGps',
      workoutNoGps: 'error.fitWorkoutNoGps',
      unsupported: 'error.fitUnsupported',
    }[err.code] || 'error.fitCorrupt';
    return t(key);
  }
  const known = err?.name === 'GpxError' || err?.name === 'KmlError'
    || err?.name === 'TcxError' || err?.name === 'GeoJsonError';
  return known ? err.message : t('error.unexpected', { detail: err?.message || String(err) });
}

let realCompareSession = null;
let compareSessionPromise = null;
let seasonalRecapFallbackCtrl = null;
function getSeasonalRecapWindowFallback() {
  const now = new Date();
  const month = now.getMonth();
  if (month === 11) return { active: true, year: now.getFullYear() };
  if (month === 0) return { active: true, year: now.getFullYear() - 1 };
  return { active: false, year: now.getFullYear() };
}
function ensureCompareSession() {
  if (realCompareSession) return Promise.resolve(realCompareSession);
  if (!compareSessionPromise) {
    compareSessionPromise = import('./compare-session.js').then(({ createCompareSession }) => {
      realCompareSession = createCompareSession({
        el,
        t,
        isChinese,
        ensureI18nDomain,
        formatDistance,
        formatElevation,
        showToast: (text, hold, tone, options) => showToast(text, hold, tone, options),
        post,
        hostBridge,
        parseTrackBytes,
        formatTrackParseError,
        profileController,
        getTheme,
        getFileName: () => fileName,
        getLiveState: () => currentLiveState,
        getEditedGpx: () => currentEditedGpx,
        getActiveTrackLayer: () => activeTrackLayer,
        getToolboxController: () => toolboxController,
        getTrackViewController: () => trackViewController,
        getTrackColorControl: () => trackColorControl,
        getActive3D: () => active3D(),
        getEditorStore: () => editorSession?.getStore(),
        renderInfo,
        syncPreferences: () => syncPreferences(),
        onRecapClosed: () => {
          requestAnimationFrame(() => {
            mapInstance?.invalidateSize?.({ animate: false, pan: false });
            mapViewController?.refreshControls({ refitHome: false, revealFocus: false });
            if (is3DActive(viewMode)) active3D()?.resize?.();
            layoutCompareBanner();
          });
        },
      });
      return realCompareSession;
    }).catch((err) => {
      compareSessionPromise = null;
      throw err;
    });
  }
  return compareSessionPromise;
}
const compareSession = {
  getTracks: () => (realCompareSession ? realCompareSession.getTracks() : []),
  getCount: () => (realCompareSession ? realCompareSession.getCount() : 0),
  getFirstTrackName: () => (realCompareSession ? realCompareSession.getFirstTrackName() : ''),
  comparisonRefEntries: () => (realCompareSession ? realCompareSession.comparisonRefEntries() : []),
  renderCompareBanner: () => { realCompareSession?.renderCompareBanner(); },
  layoutCompareBanner: () => { realCompareSession?.layoutCompareBanner(); },
  clearComparisonTrack: (opts) => { realCompareSession?.clearComparisonTrack(opts); },
  pickComparisonTrack: () => ensureCompareSession().then((s) => s.pickComparisonTrack()),
  triggerAnnualRecapFlow: () => ensureCompareSession().then((s) => s.triggerAnnualRecapFlow()),
  mountSeasonalRecapControl(LRef, mapRef) {
    if (realCompareSession) return realCompareSession.mountSeasonalRecapControl(LRef, mapRef);
    const info = getSeasonalRecapWindowFallback();
    const dismissKey = 'trailviewer.recap.promoDismissed.v1';
    if (!info.active || readStored(dismissKey) === String(info.year)) return null;
    let wrap = null;
    let labelEl = null;
    let mainBtn = null;
    let closeBtn = null;
    const updateLabels = () => {
      if (!mainBtn || !labelEl || !closeBtn) return;
      labelEl.textContent = t('recap.promoLabel');
      const title = t('recap.promoTitle', { year: info.year });
      mainBtn.title = title;
      mainBtn.setAttribute('aria-label', title);
      const dismissText = t('recap.promoDismiss');
      closeBtn.title = dismissText;
      closeBtn.setAttribute('aria-label', dismissText);
    };
    const Control = LRef.Control.extend({
      options: { position: 'topright' },
      onAdd() {
        const container = el('div', 'leaflet-control recap-promo-switch');
        wrap = container;
        LRef.DomEvent.disableClickPropagation(container);
        LRef.DomEvent.disableScrollPropagation(container);
        mainBtn = el('button', 'recap-promo-btn');
        mainBtn.type = 'button';
        const star = el('span', 'recap-promo-star', '\u2726');
        star.setAttribute('aria-hidden', 'true');
        const yearEl = el('span', 'recap-promo-year', String(info.year));
        labelEl = el('span', 'recap-promo-label', t('recap.promoLabel'));
        mainBtn.append(star, yearEl, labelEl);
        mainBtn.addEventListener('click', () => { void compareSession.triggerAnnualRecapFlow(); });
        closeBtn = el('button', 'recap-promo-close', '\u00d7');
        closeBtn.type = 'button';
        closeBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          writeStored(dismissKey, String(info.year));
          if (wrap) wrap.hidden = true;
          compareSession.layoutCompareBanner();
        });
        container.append(mainBtn, closeBtn);
        updateLabels();
        return container;
      },
    });
    new Control().addTo(mapRef);
    seasonalRecapFallbackCtrl = { relabel: updateLabels };
    return seasonalRecapFallbackCtrl;
  },
  relabelSeasonalRecap: () => {
    realCompareSession?.relabelSeasonalRecap();
    seasonalRecapFallbackCtrl?.relabel();
  },
  isRecapStudioOpen: () => Boolean(realCompareSession?.isRecapStudioOpen()),
  handleRecapEscape: () => Boolean(realCompareSession?.handleRecapEscape()),
  refreshRecapStudio: (opts) => { realCompareSession?.refreshRecapStudio(opts); },
  addComparisonItems: (items) => ensureCompareSession().then((session) => session.addComparisonItems(items)),
};
const {
  comparisonRefEntries,
  renderCompareBanner,
  layoutCompareBanner,
  clearComparisonTrack,
  pickComparisonTrack,
  triggerAnnualRecapFlow,
} = compareSession;
let viewMode = createViewModeState();
const active3D = () => get3DController(viewMode);
let map3dControl = null;
let exit3DView = (/** @type {{ syncCamera?: boolean, animate?: boolean }} */ _opts = {}) => {};
let toggle3DView = () => {};
let sync3DTracks = () => {};
let open3DWaypointCard = (/** @type {any} */ _point, /** @type {{ focus?: boolean }} */ _opts = {}) => {};

let realEditorSession = null;
let editorSessionPromise = null;
function ensureEditorSession() {
  if (realEditorSession) return Promise.resolve(realEditorSession);
  if (!editorSessionPromise) {
    editorSessionPromise = import('./editor-session.js').then(({ createEditorSession }) => {
      realEditorSession = createEditorSession({
        L,
        el,
        t,
        params,
        formatDistance,
        distanceStepMeters,
        hasQuickLookHost,
        hostBridge,
        profileController,
        trackLayer,
        waypointController,
        waypointContent,
        photoViewer,
        splitController,
        renderInfo,
        syncHostTitleMeta,
        setTrackTimezoneByLongitude,
        clearActiveHighlight,
        bindPlaybackToProfile,
        clearComparisonTrack,
        syncPreferences: () => syncPreferences(),
        showToast: (text, hold, tone, options) => showToast(text, hold, tone, options),
        getContext: () => editorContext,
        getCurrentEditedGpx: () => currentEditedGpx,
        setCurrentEditedGpx: (next) => { currentEditedGpx = next; },
        getViewMode: () => viewMode,
        setViewMode: (next) => { viewMode = next; },
        getMapInstance: () => mapInstance,
        getActiveProfile: () => activeProfile,
        setActiveProfile: (next) => {
          activeProfile = next;
          mobileShell?.sync?.();
        },
        getActiveScrub: () => activeScrub,
        setActiveScrub: (next) => { activeScrub = next; },
        getActiveTrackLayer: () => activeTrackLayer,
        setActiveTrackLayer: (next) => { activeTrackLayer = next; },
        getTrackColorControl: () => trackColorControl,
        setTrackColorControl: (next) => { trackColorControl = next; },
        getMapViewController: () => mapViewController,
        getTrackViewController: () => trackViewController,
        getMeasurementController: () => measurementController,
        getOverlayExport: () => overlayExport,
        getToolboxController: () => toolboxController,
        getLayerSwitch: () => layerSwitch,
        getPlaybackController: () => playbackController,
        getUpdatePhotoAttachments: () => updatePhotoAttachments,
        resetSplitData: () => { splitData = null; },
        exit3DView: (opts) => exit3DView(opts),
        sync3DTracks: () => sync3DTracks(),
        pruneLocalized,
      });
      return realEditorSession;
    }).catch((err) => {
      editorSessionPromise = null;
      throw err;
    });
  }
  return editorSessionPromise;
}
editorSession = {
  isActive: () => Boolean(realEditorSession?.isActive()),
  getStore: () => realEditorSession?.getStore() || null,
  getShell: () => realEditorSession?.getShell() || null,
  getOverlay: () => realEditorSession?.getOverlay() || null,
  openTrackEditor: (opts) => ensureEditorSession().then((session) => session.openTrackEditor(opts)),
};
const openTrackEditor = (opts) => editorSession.openTrackEditor(opts);
const uiFeedback = createUiFeedback({
  t,
  toolbox: () => toolboxController,
  afterShow: () => mapViewController?.refreshControls(),
});
const showToast = uiFeedback.showToast;
const toggleChrome = uiFeedback.toggle;
let commandPalette = null;
const keyboardController = createKeyboardController({
  LAYERS,
  photoViewer,
  waypointController,
  measurement: () => measurementController,
  layerSwitch: () => layerSwitch,
  toolbox: () => toolboxController,
  trackColor: () => trackColorControl,
  profile: () => activeProfile,
  playback: () => ({
    toggle: () => playbackController?.toggle(),
    shuttleForward: () => playbackController?.shuttleForward(),
    shuttleReverse: () => playbackController?.shuttleReverse(),
    stepSpeed: (delta) => playbackController?.stepSpeed(delta),
    isActive: () => Boolean(playbackController && playbackController.getState().status !== 'idle'),
    stop: () => playbackController?.stop(),
  }),
  commandPalette: () => commandPalette,
  recap: () => ({
    isOpen: () => compareSession.isRecapStudioOpen(),
    handleEscape: () => compareSession.handleRecapEscape(),
  }),
  editor: () => ({
    isActive: () => Boolean(editorSession?.isActive()),
    undo: () => editorSession?.getStore()?.undo(),
    redo: () => editorSession?.getStore()?.redo(),
    save: () => editorSession?.getShell()?.triggerSave(),
    selectToolByIndex: (index) => editorSession?.getShell()?.selectToolByIndex?.(index),
    toggleDrawer: () => editorSession?.getShell()?.toggleDrawer?.(),
    requestExit: () => editorSession?.getShell()?.requestExit?.(),
  }),
  fit: () => {
    const ctrl3d = active3D();
    if (ctrl3d && activeTrackLayer?.bounds?.isValid?.()) {
      ctrl3d.fitBounds?.(activeTrackLayer.bounds, { animate: true });
      return;
    }
    mapViewController?.fit({ animate: true });
  },
  zoomIn: () => {
    const ctrl3d = active3D();
    if (ctrl3d) {
      ctrl3d.zoomIn?.();
      return;
    }
    mapViewController?.zoomBy?.(1);
  },
  zoomOut: () => {
    const ctrl3d = active3D();
    if (ctrl3d) {
      ctrl3d.zoomOut?.();
      return;
    }
    mapViewController?.zoomBy?.(-1);
  },
  toggleChrome,
  toggle3d: () => {
    if (editorSession?.isActive()) return;
    void toggle3DView();
  },
  onReloadBlocked: () => showToast(t('host.reloadBlocked'), 3000),
  onEditGuardBlocked: () => showToast(t('host.editGuardBlocked'), 3000),
});
const pressKey = keyboardController.pressKey;
const onKeyDown = keyboardController.onKeyDown;

/** Keep the host's origin-independent copy in step with what the page is showing. */
function syncPreferences(layerOverride = null) {
  const settings = overlayExport?.settings()
    || { size: '9:16', ink: 'black', scrim: 'none', content: 'full', profile: 'off' };
  const tileCache = layerSwitch?.tileCacheSettings() || initialTileCache;
  const activeLayer = typeof layerOverride === 'string' && layerOverride
    ? layerOverride
    : (layerSwitch?.current() || savedLayer(params));
  const values = new URLSearchParams({
    lang: getLang(),
    theme: getTheme(),
    glassTintLight: formatGlassTint(getGlassTint('light')),
    glassTintDark: formatGlassTint(getGlassTint('dark')),
    layer: activeLayer,
    pins: waypointController.visible() ? '1' : '0',
    exportSize: settings.size,
    exportInk: settings.ink,
    exportScrim: settings.scrim,
    tileCache: tileCache.enabled ? '1' : '0',
    tileCacheMaxMb: String(tileCache.maxMb),
    tileCacheDays: String(tileCache.maxAgeDays),
    exportContent: settings.content || 'full',
    exportProfile: settings.profile || 'off',
    exportFormat: settings.format || 'png',
    exportSide: settings.side || 'right',
    trackColor: trackColorControl?.mode() || savedTrackColor(params),
    coordSystem: currentCoordSystem,
    unitSystem: getUnitSystem(),
    playbackMarker: currentPlaybackMarker || getSavedPlaybackMarkerStyle(params),
    recapShare: (() => {
      try {
        const stored = window.localStorage?.getItem('trailviewer.recap.cloudShare.v1');
        if (stored === '1') return '1';
        if (stored === '0') return '0';
      } catch {
        // Ignore storage restrictions
      }
      return params.get('recapShare') === '1' ? '1' : '0';
    })(),
    cloudPrompted: (() => {
      try {
        if (window.localStorage?.getItem('trailviewer.recap.cloudPrompted.v1') === '1') return '1';
      } catch {
        // Ignore storage restrictions
      }
      return params.get('cloudPrompted') === '1' ? '1' : '0';
    })(),
  });
  post(`settings\t${values.toString()}`);
}

/** Keeps the host-language hints (spell check, screen readers, window title) in step with the interface. */
function applyPageLanguage() {
  document.documentElement.lang = isChinese() ? 'zh-CN' : 'en';
  document.title = t('page.title');
}

/** The plugin logs the ready line as it arrives, so it keeps one machine-readable shape in both languages. */
function distanceLog(meters) {
  return meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(2)} km`;
}

function looksLikeFitBytes(bytes) {
  return Boolean(
    bytes && bytes.length >= 14
    && bytes[8] === 0x2e && bytes[9] === 0x46 && bytes[10] === 0x49 && bytes[11] === 0x54,
  );
}

function looksLikeZipBytes(bytes) {
  return Boolean(
    bytes && bytes.length >= 4
    && bytes[0] === 0x50 && bytes[1] === 0x4b
    && ((bytes[2] === 0x03 && bytes[3] === 0x04)
      || (bytes[2] === 0x05 && bytes[3] === 0x06)
      || (bytes[2] === 0x07 && bytes[3] === 0x08)),
  );
}

async function parseTrackBytes(bytes) {
  if (looksLikeFitBytes(bytes)) {
    const { parseFit } = await import('./fit.js');
    return parseFit(bytes);
  }
  if (looksLikeZipBytes(bytes)) {
    const { extractKmz, resolveKmzWaypointImages } = await import('./kmz-browser.js');
    const { kmlText, embeddedImages } = await extractKmz(bytes);
    const doc = new DOMParser().parseFromString(kmlText, 'application/xml');
    const parserError = doc.getElementsByTagName('parsererror')[0];
    if (parserError) {
      const err = new Error(t('error.notXml', { detail: parserError.textContent?.trim().slice(0, 120) || '' }));
      err.name = 'KmlError';
      throw err;
    }
    const { parseKmlDocument } = await import('./kml.js');
    const parsed = parseKmlDocument(doc);
    resolveKmzWaypointImages(parsed, embeddedImages);
    return parsed;
  }
  const text = new TextDecoder().decode(bytes);
  const trimmed = text.replace(/^\uFEFF/, '').trimStart();
  if (trimmed.startsWith('{')) {
    const { parseGeoJson } = await import('./geojson.js');
    return parseGeoJson(text);
  }
  const head = trimmed.slice(0, 1024);
  if (/<gpx[\s>]/i.test(head)) {
    const { parseGpxDocument, parseXml, tryFastParseGpx } = await import('./gpx.js');
    const fastGpx = tryFastParseGpx(text);
    if (fastGpx) return fastGpx;
    const doc = parseXml(text);
    const rootName = doc.documentElement?.localName;
    if (rootName === 'gpx') return parseGpxDocument(doc);
    if (rootName === 'kml') {
      const { parseKmlDocument } = await import('./kml.js');
      return parseKmlDocument(doc);
    }
    if (rootName === 'TrainingCenterDatabase') {
      const { parseTcxDocument } = await import('./tcx.js');
      return parseTcxDocument(doc);
    }
  } else {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    const parserError = doc.getElementsByTagName('parsererror')[0];
    if (parserError) {
      const err = new Error(t('error.notXml', { detail: parserError.textContent?.trim().slice(0, 120) || '' }));
      err.name = 'GpxError';
      throw err;
    }
    const rootName = doc.documentElement?.localName;
    if (rootName === 'kml') {
      const { parseKmlDocument } = await import('./kml.js');
      return parseKmlDocument(doc);
    }
    if (rootName === 'gpx') {
      const { parseGpxDocument } = await import('./gpx.js');
      return parseGpxDocument(doc);
    }
    if (rootName === 'TrainingCenterDatabase') {
      const { parseTcxDocument } = await import('./tcx.js');
      return parseTcxDocument(doc);
    }
  }
  const err = new Error(t('error.notTrack'));
  err.name = 'KmlError';
  throw err;
}

async function main() {
  const started = performance.now();
  if (!hasQuickLookHost && params.get('standalone') === '1') {
    document.documentElement.classList.add('is-pwa-standalone');
  }
  let lastForwardedSafeTop = -1;
  let lastForwardedSafeRight = -1;
  let lastForwardedSafeBottom = -1;
  let lastForwardedSafeLeft = -1;
  const applyForwardedSafeArea = (rawTop, rawBottom, rawLeft = 0, rawRight = 0) => {
    const clampPx = (v) => {
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 ? Math.min(160, Math.round(n)) : 0;
    };
    const nextTop = clampPx(rawTop);
    const nextRight = clampPx(rawRight);
    const nextLeft = clampPx(rawLeft);
    const standaloneFloor = document.documentElement.classList.contains('is-pwa-standalone') ? 12 : 0;
    const nextBottom = Math.max(standaloneFloor, clampPx(rawBottom));
    if (
      nextTop === lastForwardedSafeTop
      && nextRight === lastForwardedSafeRight
      && nextBottom === lastForwardedSafeBottom
      && nextLeft === lastForwardedSafeLeft
    ) return;
    const edgeChanged = (nextTop > 0) !== (lastForwardedSafeTop > 0);
    lastForwardedSafeTop = nextTop;
    lastForwardedSafeRight = nextRight;
    lastForwardedSafeBottom = nextBottom;
    lastForwardedSafeLeft = nextLeft;
    const rootStyle = document.documentElement.style;
    rootStyle.setProperty('--safe-top', `max(env(safe-area-inset-top, 0px), ${nextTop}px)`);
    rootStyle.setProperty('--safe-right', `max(env(safe-area-inset-right, 0px), ${nextRight}px)`);
    rootStyle.setProperty('--safe-bottom', `max(env(safe-area-inset-bottom, 0px), ${nextBottom}px)`);
    rootStyle.setProperty('--safe-left', `max(env(safe-area-inset-left, 0px), ${nextLeft}px)`);
    document.documentElement.dataset.edgeTop = nextTop > 0 ? '1' : '0';
    if (edgeChanged) syncGlassTint();
    mapViewController?.refreshControls({ refitHome: false });
  };
  if (!hasQuickLookHost && (params.has('safeTop') || params.has('safeBottom') || params.has('safeLeft') || params.has('safeRight'))) {
    applyForwardedSafeArea(
      Number(params.get('safeTop') || 0),
      Number(params.get('safeBottom') || 0),
      Number(params.get('safeLeft') || 0),
      Number(params.get('safeRight') || 0),
    );
  }
  const unregisterParentSafeArea = !hasQuickLookHost
    ? registerParentSafeAreaHandler((insets) =>
      applyForwardedSafeArea(insets.top, insets.bottom, insets.left, insets.right))
    : null;
  if (!hasQuickLookHost) notifyParentRequestSafeArea();
  initTheme(params);
  initUnitSystem(params);
  applyPageLanguage();
  let bytes;
  let bridgeSession = null;
  let activeBridgeMode = null;
  /** @type {(() => void) | null} */
  let unsubscribeBridgeCloudShare = null;
  if (!src) {
    const bridgeMode = !hasQuickLookHost ? getWebBridgeMode(params) : null;
    if (!bridgeMode) {
      showError(t('error.noFile'));
      return;
    }
    activeBridgeMode = bridgeMode;
    showBridgeWaiting();
    try {
      bridgeSession = await waitForWebBridgeTrack({
        mode: bridgeMode,
        timeoutMs: bridgeMode === 'local' ? 15000 : 10000,
      });
      activeBridgeSession = bridgeSession;
      if (bridgeSession.cloudShare.optedIn !== null) {
        writeCloudShareOptIn(bridgeSession.cloudShare.optedIn, { notifyBridge: false });
      }
      // Subscribe immediately before async track parsing / lazy imports so rapid consent clicks are never missed.
      unsubscribeBridgeCloudShare = bridgeSession.onCloudShareSync((optedIn) => {
        if (readCloudShareOptIn() === optedIn) return;
        writeCloudShareOptIn(optedIn, { notifyBridge: false });
        singleTrackRecog?.onCloudShareToggled(optedIn);
      });
      bytes = bridgeSession.bytes;
      fileName = bridgeSession.fileName;
      renderInfo.setFileName(fileName);
      hideMessageBox();
    } catch {
      showError(t('webBridge.timeout'));
      return;
    }
  } else {
    try {
      const response = await fetch(src);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      // FIT is binary. Reading the response as bytes first also lets a FIT file keep working if it was renamed;
      // GPX and KML are decoded only after the FIT signature check fails.
      bytes = new Uint8Array(await response.arrayBuffer());
    } catch (e) {
      showError(t('error.read', { detail: e.message }));
      return;
    }
  }
  let gpx;
  let routeModel;
  let summary;
  try {
    gpx = await parseTrackBytes(bytes);
    routeModel = createRouteModel(gpx);
    summary = summarize(gpx, routeModel);
    const hasWaypoints = (gpx.waypoints || []).length > 0;
    const hasWaypointPhotos = hasWaypoints && (gpx.waypoints || []).some((wpt) => photosOf(wpt).length > 0);
    if (hasWaypoints) {
      ensureStylesheet('css/photos.css');
    }
    if (hasWaypointPhotos) {
      const { attachmentItems, createAttachmentExporter } = await import('./attachments.js');
      buildAttachmentItems = attachmentItems;
      photoAttachments = attachmentItems(gpx, photosOf, src);
      attachmentExporter = createAttachmentExporter({ post, hasHost: hasQuickLookHost });
    } else {
      buildAttachmentItems = null;
      photoAttachments = [];
      let lazyExporter = null;
      let lazyExporterPromise = null;
      const ensureExporter = () => {
        if (lazyExporter) return Promise.resolve(lazyExporter);
        if (!lazyExporterPromise) {
          lazyExporterPromise = import('./attachments.js').then(({ createAttachmentExporter }) => {
            lazyExporter = createAttachmentExporter({ post, hasHost: hasQuickLookHost });
            return lazyExporter;
          }).catch((err) => {
            lazyExporterPromise = null;
            throw err;
          });
        }
        return lazyExporterPromise;
      };
      attachmentExporter = {
        exportAll: (...args) => ensureExporter().then((exp) => exp.exportAll(...args)),
        result: (...args) => { lazyExporter?.result(...args); },
        resumeResult: (...args) => { lazyExporter?.resumeResult(...args); },
      };
    }
    timing.parseMs = performance.now() - started;
  } catch (e) {
    const fitDetails = e?.name === 'FitError' && e.code === 'noGps' ? e.details : null;
    const message = formatTrackParseError(e);
    bridgeSession?.fail(message);
    unsubscribeBridgeCloudShare?.();
    unsubscribeBridgeCloudShare = null;
    activeBridgeSession = null;
    showError(message, fitDetails);
    return;
  }
  bridgeSession?.ack({
    points: summary.points,
    waypoints: summary.waypoints,
  });
  const initialTargets = coordinateTargets(gpx);
  const initialAnchor = initialTargets.start || initialTargets.center;
  setTrackTimezoneByLongitude(initialAnchor?.lon, /** @type {any} */ (initialAnchor?.lat));
  // Worked out once: the summary box and the profile read the same numbers, and neither recomputes on a
  // language switch.
  const elevations = summary.elevation ? profileController.read(gpx, /** @type {any} */ (routeModel)) : null;
  const hikeEstimate = elevations ? gradeAwareHikeSeconds({
    distance: summary.distanceMeters,
    ascent: elevations.ascent,
    descent: elevations.descent,
    bins: elevations.slopeBins,
  }) : null;
  splitData = null;
  const splitPreview = {
    count: splitCount(summary.distanceMeters, distanceStepMeters()),
    available: summary.points > 0 && summary.start !== null && summary.end !== null,
  };
  const liveState = {
    gpx,
    fileName,
    routeModel,
    summary,
    elevations,
    hikeEstimate,
    splitPreview,
  };
  currentLiveState = liveState;
  loadSplitsData = () => {
    if (!splitData) {
      const splitStarted = performance.now();
      splitData = analyseSplits(liveState.gpx, liveState.summary, /** @type {any} */ (liveState.routeModel), distanceStepMeters());
      timing.splitFirstOpenMs = performance.now() - splitStarted;
    }
    return splitData;
  };
  const bridgeCloudSharePolicy = !hasQuickLookHost && bridgeSession
    ? {
      isPrivate: bridgeSession.cloudShare.isPrivate,
      eligible: bridgeSession.cloudShare.eligible,
      reason: bridgeSession.cloudShare.reason,
      alreadyContributed: bridgeSession.cloudShare.alreadyContributed,
      onStatus: (info) => {
        bridgeSession?.notifyCloudStatus(info);
      },
    }
    : null;
  renderInfo(gpx, summary, elevations, hikeEstimate);
  singleTrackRecog?.schedule({ gpx, summary, elevations, liveState, cloudSharePolicy: bridgeCloudSharePolicy });
  splitController.render(summary, { reset: true, ...splitPreview });
  // Drawn before the map: the fit below needs to know whether the panel is there, and the panel's own height
  // is fixed in CSS, so the map never has to be told its size changed.
  const profile = elevations ? profileController.render(gpx, elevations) : null;
  activeProfile = profile;
  if (document.body.classList.contains('mobile-landscape') && activeProfile && !activeProfile.isCollapsed?.()) {
    landscapeCollapsedProfile = true;
    activeProfile.setCollapsed?.(true, { instant: true });
  }
  const rawTrackBytes = bytes;
  timing.prepareMs = performance.now() - started;
  const vectorRenderer = L.svg({ padding: 0.25 });
  const map = L.map('map', {
    keyboard: false,
    worldCopyJump: false,
    renderer: vectorRenderer,
    scrollWheelZoom: false,
    zoomSnap: 0,
    zoomDelta: 1,
    inertiaDeceleration: 2000,
    easeLinearity: 0.3,
  });
  mapInstance = map;
  currentEditedGpx = gpx;
  editorContext = { map, gpx, fileName, src, elevations, liveState };
  map.getContainer().tabIndex = -1;
  installLeafletIcons(map, { closeLabel: () => t('tool.close') });
  map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank">Leaflet</a>');
  const mapAttrib2D = attachMapAttribution({ L, map, el, t });
  let scaleControl = L.control.scale({
    metric: !isImperial(),
    imperial: isImperial(),
    position: 'bottomleft',
  }).addTo(map);
  mapViewController = createMapView({
    map,
    isChromeHidden: uiFeedback.isHidden,
    onControlsPlaced: () => {
      layoutCompareBanner();
      syncMobileProfileTriggers();
    },
  });
  let swissScaleRatio = attachSwissScaleRatio(map, scaleControl);
  function rebuildScaleControl() {
    swissScaleRatio?.destroy?.();
    scaleControl?.remove?.();
    scaleControl = L.control.scale({
      metric: !isImperial(),
      imperial: isImperial(),
      position: 'bottomleft',
    }).addTo(map);
    swissScaleRatio = attachSwissScaleRatio(map, scaleControl);
  }
  function applyUnitSystemChange() {
    syncPreferences();
    splitData = null;
    if (liveState.splitPreview && liveState.summary) {
      liveState.splitPreview = {
        ...liveState.splitPreview,
        count: splitCount(liveState.summary.distanceMeters, distanceStepMeters()),
      };
    }
    rebuildScaleControl();
    renderInfo(liveState.gpx, liveState.summary, liveState.elevations, liveState.hikeEstimate);
    splitController.render(liveState.summary, { reset: false, invalidate: true, ...liveState.splitPreview });
    syncHostTitleMeta(liveState.summary, liveState.elevations);
    measurement.relabel();
    toolboxController.relabel();
    commandPalette?.relabel?.();
    waypointController.relabel();
    trackViewController?.relabel?.();
    repaintLocalized();
    renderCompareBanner();
    activeProfile?.refreshUnits?.();
    activeTrackLayer?.refreshDistanceMarks();
    if (activeScrub?.point() || activeScrub?.brushRange?.()) activeScrub.refresh();
    const open = waypointController.openStop();
    if (open) {
      open.marker.closePopup();
      open.marker.openPopup();
    }
    overlayExport?.relabel();
    mobileGpsCtrl?.refreshUnits?.();
    mobileShell?.refreshMetrics?.();
    compareSession.relabelSeasonalRecap();
    compareSession.refreshRecapStudio({ zh: isChinese() });
    editorSession?.getShell()?.refresh?.();
    active3D()?.refreshScale?.();
    requestAnimationFrame(() => mapViewController.refreshControls());
  }
  const tracks = trackLayer.draw(map, gpx, /** @type {any} */ (routeModel));
  activeTrackLayer = tracks;
  const waypointBounds = waypointController.draw(
    map, gpx, tracks.segments, tracks.navigationMarks, /** @type {any} */ (routeModel), tracks.annotationCount,
  );
  tracks.bounds.extend(waypointBounds);
  const bounds = tracks.bounds;
  mapViewController.setRoute(bounds);
  if (bounds?.isValid?.()) mapViewController.fit();
  tracks.setAnnotationMarkersVisible(waypointController.visible());
  overlayExport = createLazyOverlayExport({
    el,
    t,
    post,
    showToast: (text, hold, tone, options) => showToast(text, hold, tone, options),
    params,
    gpx,
    summary,
    elevations,
    routeModel,
    fileName,
    onSettingsChange: syncPreferences,
    waitOverlayClipboard: hostBridge.waitOverlayClipboard,
  });
  const measurement = createLazyMeasurement({
    L,
    map,
    t,
    formatDistance,
    gpx,
    segments: tracks.segments,
    waypointIndex: () => waypointController.waypointIndex(),
    onLayoutChange: () => mapViewController?.refreshControls({ refitHome: false, revealFocus: false }),
  });
  measurementController = measurement;
  let reportedMeasurementActive = null;
  const reportMeasurementState = () => {
    const active = measurement.active();
    if (active) exit3DView({ syncCamera: true });
    if (active === reportedMeasurementActive) return;
    reportedMeasurementActive = active;
    post(`measure-state\t${active ? '1' : '0'}`);
  };
  measurement.subscribe(reportMeasurementState);
  reportMeasurementState();
  // Seasonal limited-time Annual Trail Recap pill (Dec 1 - Jan 31), leftmost of all top-right controls.
  compareSession.mountSeasonalRecapControl(L, map);
  if (!gpx.network && tracks.segments.length > 0) {
    trackColorControl = createTrackColorControl({
      L,
      map,
      el,
      t,
      tracks,
      initialMode: savedTrackColor(params),
      showToast: (text, hold, tone, options) => showToast(text, hold, tone, options),
      onChange: () => {
        syncPreferences();
        sync3DTracks();
      },
    });
    trackColorControl.mount();
  }
  updatePhotoAttachments = (targetGpx) => {
    const nextItems = buildAttachmentItems ? buildAttachmentItems(targetGpx, photosOf, src) : [];
    photoAttachments.splice(0, photoAttachments.length, ...nextItems);
    toolboxController?.render?.();
  };
  trackViewController = createTrackViewController({
    map,
    node: document.getElementById('track-selector'),
    el,
    t,
    formatDistance,
    initialGpx: gpx,
    initialModel: routeModel,
    trackLayer,
    waypointController,
    profileController,
    splitController,
    renderInfo,
    getActiveTrackLayer: () => activeTrackLayer,
    setActiveTrackLayer: (next) => { activeTrackLayer = next; },
    getActiveProfile: () => activeProfile,
    setActiveProfile: (next) => { activeProfile = next; },
    getActiveScrub: () => activeScrub,
    setActiveScrub: (next) => {
      activeScrub = next;
      bindPlaybackToProfile(activeProfile, activeScrub);
    },
    getTrackColorControl: () => trackColorControl,
    getMeasurementController: () => measurementController,
    getOverlayExport: () => overlayExport,
    getMapViewController: () => mapViewController,
    onViewDataApplied: ({
      viewGpx, viewModel, viewSummary, viewElevations, viewHikeEstimate, viewSplitPreview,
    }) => {
      Object.assign(liveState, {
        gpx: viewGpx,
        routeModel: viewModel,
        summary: viewSummary,
        elevations: viewElevations,
        hikeEstimate: viewHikeEstimate,
        splitPreview: viewSplitPreview,
      });
      if (editorContext) editorContext.elevations = viewElevations;
      splitData = null;
      clearActiveHighlight();
      updatePhotoAttachments?.(viewGpx);
      syncHostTitleMeta(viewSummary, viewElevations);
      mobileShell?.sync?.();
    },
    onTrackViewChanged: ({ bounds: nextBounds, fit }) => {
      if (compareSession.getCount() > 0) {
        activeTrackLayer?.setComparisonTracks?.(compareSession.getTracks());
      }
      const ctrl3d = active3D();
      if (!ctrl3d) return;
      sync3DTracks();
      if (fit && nextBounds?.isValid?.()) {
        ctrl3d.fitBounds?.(nextBounds, { animate: true });
      }
    },
    pruneLocalized,
  });
  async function shareCurrentTrackFile() {
    const outBase = String(liveState.fileName || fileName || 'track.gpx');
    const ext = (outBase.match(/\.([a-z0-9]+)$/i)?.[1] || 'gpx').toLowerCase();
    const mimeMap = {
      gpx: 'application/gpx+xml',
      kml: 'application/vnd.google-earth.kml+xml',
      kmz: 'application/vnd.google-earth.kmz',
      fit: 'application/octet-stream',
      tcx: 'application/vnd.garmin.tcx+xml',
      geojson: 'application/geo+json',
    };
    let blob;
    let outName = outBase;
    if (liveState.gpx && liveState.gpx !== gpx) {
      const { serializeGpx } = await import('./gpx-serializer.js');
      const xml = serializeGpx(liveState.gpx);
      blob = new Blob([xml], { type: 'application/gpx+xml' });
      outName = outBase.replace(/\.[^.]+$/, '') + '.gpx';
    } else if (rawTrackBytes?.byteLength) {
      blob = new Blob([new Uint8Array(rawTrackBytes)], { type: mimeMap[ext] || 'application/octet-stream' });
    } else {
      return;
    }
    const status = await shareTrackFileForBrowser(blob, outName, outName);
    if (status === 'unsupported') {
      triggerBlobDownload(blob, outName);
      showToast(t('mobile.shareTrackFallback'), 3400);
    }
  }
  toolboxController = createToolbox({
    L,
    map,
    el,
    t,
    formatDistance,
    measurement,
    copyText,
    showToast: (text, hold, tone, options) => showToast(text, hold, tone, options),
    coordinatePoints: () => coordinateTargets(liveState.gpx),
    focusCoordinate: (point) => {
      mapViewController.focusCoordinate([point.lat, point.lon], { minZoom: 14, animate: true });
    },
    onCoordinateWeather: (point) => {
      const provider = savedActiveWeatherProvider();
      const url = weatherUrl(point, provider, zoomFor('start', provider));
      if (!url) {
        showToast(t('weather.unavailable'), 4000);
        return;
      }
      openExternal(url);
      showToast(t('weather.opened', { provider: t(`weather.provider.${provider}`) }), 3500);
    },
    coordSystem: () => currentCoordSystem,
    setCoordSystem: (next) => {
      currentCoordSystem = next === 'gcj02' ? 'gcj02' : 'wgs84';
      writeStored('coordSystem', currentCoordSystem);
      syncPreferences();
    },
    openExternal,
    attachmentItems: hasQuickLookHost ? photoAttachments : [],
    onExportAttachments: (includeExternal, onProgress) =>
      attachmentExporter.exportAll(photoAttachments, includeExternal, onProgress),
    exportAvailable: overlayExport.available,
    mountExportView: overlayExport.mount,
    weatherAvailable: () => availableTargets(liveState.gpx).length > 0,
    weatherModes: [...WEATHER_TARGETS],
    weatherCategories: [...WEATHER_CATEGORIES],
    weatherProvidersByCategory: {
      weather: [...WEATHER_PROVIDERS],
      terrain: [...TERRAIN_PROVIDERS],
    },
    weatherCategory: savedWeatherCategory,
    setWeatherCategory: saveWeatherCategory,
    weatherProviderForCategory: savedProviderForCategory,
    weatherProvider: savedActiveWeatherProvider,
    setWeatherProvider: saveProviderForCategory,
    weatherHasElevation: () => availableTargets(liveState.gpx).includes('highest'),
    sunTimes: () => {
      const targets = coordinateTargets(liveState.gpx);
      const anchor = targets.start || targets.center;
      if (!anchor) return null;
      const trackStart = liveState.summary?.start;
      const hasTrackDate = trackStart instanceof Date && Number.isFinite(trackStart.getTime());
      const refDate = hasTrackDate ? trackStart : new Date();
      const times = computeSunTimes(anchor.lat, anchor.lon, refDate);
      const localTzHours = estimateTimezoneHours(anchor.lat, anchor.lon) ?? 0;
      const localRef = new Date(refDate.getTime() + localTzHours * 3600000);
      const dateLabel = `${localRef.getUTCFullYear()}-${String(localRef.getUTCMonth() + 1).padStart(2, '0')}-${String(localRef.getUTCDate()).padStart(2, '0')}`;
      return { times, dateLabel, isToday: !hasTrackDate, lat: anchor.lat, lon: anchor.lon, refDate };
    },
    lang: getLang,
    setLang,
    theme: getTheme,
    setTheme,
    themeModes: [...THEMES],
    glassTint: getGlassTint,
    setGlassTint,
    unitSystem: getUnitSystem,
    cloudShareEnabled: readCloudShareOptIn,
    onToggleCloudShare: () => {
      const next = !readCloudShareOptIn();
      writeCloudShareOptIn(next);
      showToast(t(next ? 'recap.cloudShareOnToast' : 'recap.cloudShareOffToast'), 3200);
      singleTrackRecog?.onCloudShareToggled(next);
    },
    onToggleUnitSystem: () => {
      const next = isImperial() ? 'metric' : 'imperial';
      setUnitSystem(next);
      applyUnitSystemChange();
      showToast(t('units.switched', { mode: t(`units.${next}`) }), 2500);
    },
    editAvailable: () => Boolean(liveState.gpx && !liveState.gpx.network),
    onEdit: () => openTrackEditor({ initialTool: 'crop' }),
    compareAvailable: () => Boolean(liveState.gpx && !editorSession?.isActive()),
    compareCount: () => compareSession.getCount(),
    compareLabel: () => compareSession.getFirstTrackName(),
    onCompareTrack: () => { void pickComparisonTrack(); },
    shareTrackAvailable: () => !hasQuickLookHost && isMobilePlatform() && Boolean(rawTrackBytes?.byteLength),
    onShareTrack: () => { void shareCurrentTrackFile(); },
    trackColorMode: () => trackColorControl?.activeMode?.() || 'single',
    trackColorModes: () => trackColorControl?.availableModes?.() || ['single'],
    onSetTrackColor: (mode) => { trackColorControl?.setMode?.(mode); },
    currentVersion: appVersion,
    hasHost: hostBridge.hasHost,
    onCheckUpdate: (force) => hostBridge.checkUpdate(force),
    onDownloadUpdate: (url, name) => hostBridge.downloadUpdate(url, name),
    onIgnoreUpdate: (version) => hostBridge.ignoreUpdate(version),
    onOpenUpdateRelease: (url) => hostBridge.openUpdateRelease(url),
    onWeather: (mode, provider) => {
      const activeProvider = normalizeAnyWeatherProvider(provider || savedActiveWeatherProvider());
      const target = weatherTargetPoint(liveState.gpx, mode);
      const url = weatherUrl(target, activeProvider, zoomFor(mode, activeProvider));
      if (!url) {
        showToast(t(mode === 'highest' ? 'weather.noElevation' : 'weather.unavailable'), 4000);
        return;
      }
      openExternal(url);
      showToast(t('weather.opened', { provider: t(`weather.provider.${activeProvider}`) }), 3500);
    },
    onOpen: () => {
      measurement.ensureLoaded().catch(() => {});
      waypointController.closeOverview(false);
      layerSwitch?.close();
    },
    onLayoutChange: () => mapViewController?.refreshControls({ refitHome: false, revealFocus: false }),
    onExit3d: () => {
      exit3DView({ syncCamera: true });
    },
  });
  // First of the corner controls, so it stands leftmost: "where the map looks" before "what the map shows".
  const locateCtrl = createLocateControl({
    L,
    map,
    el,
    t,
    onLocate: () => {
      const ctrl3d = active3D();
      if (ctrl3d && activeTrackLayer?.bounds?.isValid?.()) {
        ctrl3d.fitBounds?.(activeTrackLayer.bounds, { animate: true });
        return;
      }
      mapViewController.fit({ animate: true });
    },
  });
  const mobileGpsCtrl = (!hasQuickLookHost && isMobilePlatform())
    ? createMobileGpsControl({
      L,
      map,
      el,
      t,
      formatDistance,
      getRouteModel: () => liveState.routeModel,
      showToast,
      onBeforeStart: () => {
        if (is3DActive(viewMode)) view3d.exit?.();
      },
    })
    : null;
  const compassCtrl = createCompassControl({
    L,
    map,
    el,
    t,
    onReset: () => active3D()?.resetNorth?.(),
  });
  let regionalSuggestDone = false;
  let regionalSuggestSuppressed = false;
  // The user's own sources must be registered before the switcher builds its provider list. The host file wins;
  // ordinary browser runs keep using localStorage.
  const initialCustomSources = loadCustomProviders(undefined, /** @type {any} */ (runtimeConfig.customSources));
  if (hasQuickLookHost && runtimeConfig.customSources === undefined && initialCustomSources.length > 0) {
    persistCustomSources(initialCustomSources);
  }
  const switcher = createLayerSwitcher({
    L,
    map,
    el,
    t,
    initial: savedLayer(params),
    onRemember: syncPreferences,
    onLayerChange: () => {
      if (is3DActive(viewMode)) {
        sync3DBaseLayer();
        sync3DTracks();
      } else {
        mapAttrib2D?.reveal();
      }
      toolboxController?.refreshTheme?.();
      activeTrackLayer?.refreshTheme?.();
      trackViewController?.refreshTheme?.();
    },
    onCustomError: () => showToast(t('layer.customError'), 5000),
    onOpen: () => {
      if (!document.body.classList.contains('mobile-shell-active')) {
        toolboxController?.close();
        waypointController.closeOverview(false);
      }
    },
    onCustomSave: persistCustomSources,
    customSources: initialCustomSources,
    hasHost: hasQuickLookHost,
    tileCacheConfig: initialTileCache,
    onTileCacheChange: () => syncPreferences(),
    onRequestTileCacheStats: () => {
      if (hasQuickLookHost) post('tile-cache\tstats');
    },
    onClearTileCache: () => {
      if (hasQuickLookHost) post('tile-cache\tclear');
      else showToast(t('layer.cacheHostOnlyToast'), 4000);
    },
    onProbeNode: hasQuickLookHost ? hostBridge.probeNode : null,
    showToast: (text, hold, tone, options) => showToast(text, hold, tone, options),
    onFirstTileLoad: () => maybeSuggestRegionalPreset(),
    onTileErrorAlert: () => { regionalSuggestSuppressed = true; },
    getRegionalSuggestion: () => resolveRegionalSuggestion(),
  }); // after the view is set: the grid needs the map bounds
  layerSwitch = switcher;

  const view3d = create3DViewController({
    el,
    t,
    map,
    switcher,
    liveState,
    getTheme,
    compassCtrl,
    waypointController,
    measurement,
    photosOf,
    photoPreview,
    renderPointPopup,
    createCollapsibleAttribution,
    showToast: (text, hold, tone, options) => showToast(text, hold, tone, options),
    getViewMode: () => viewMode,
    setViewMode: (next) => {
      const was3D = is3DActive(viewMode);
      viewMode = next;
      const now3D = is3DActive(viewMode);
      if (was3D !== now3D) {
        if (now3D && playbackController && !userDisabled3DFollow) {
          const st = playbackController.getState();
          if (st.status !== 'idle' && !st.follow) {
            playbackController.setFollow(true);
            return;
          }
        }
        playbackController?.emitCurrentFrame?.();
      }
    },
    getMap3dControl: () => map3dControl,
    getEditorStore: () => editorSession?.getStore(),
    getToolboxController: () => toolboxController,
    getLayerSwitch: () => layerSwitch,
    getTrackViewController: () => trackViewController,
    getTrackColorControl: () => trackColorControl,
    getComparisonRefEntries: () => comparisonRefEntries(),
    getActiveHighlightSegments: () => activeHighlightSegments,
  });
  const sync3DBaseLayer = () => view3d.syncBaseLayer();
  sync3DTracks = () => view3d.syncTracks();
  open3DWaypointCard = (point, opts) => view3d.openWaypointCard(point, opts);
  exit3DView = (opts) => view3d.exit(opts);
  toggle3DView = () => view3d.toggle();
  set3DPlaybackPose = (pose) => view3d.setPlaybackPose(pose);
  set3DUserInteractHandler = (fn) => view3d.setUserInteractHandler(fn);
  set3DFollowHoldHandler = (fn) => view3d.setFollowHoldHandler(fn);

  map3dControl = createMap3DControl({
    L,
    map,
    el,
    t,
    onToggle: () => toggle3DView(),
  });
  const zoomContainer = map.zoomControl?.getContainer?.();
  if (zoomContainer) {
    for (const anchor of zoomContainer.querySelectorAll('a')) {
      anchor.setAttribute('draggable', 'false');
    }
    zoomContainer.addEventListener('dragstart', (event) => event.preventDefault());
  }
  zoomContainer?.addEventListener('click', (event) => {
    const ctrl3d = active3D();
    if (!ctrl3d) return;
    const btn = event.target instanceof Element ? event.target.closest('a') : null;
    if (!btn) return;
    event.preventDefault();
    event.stopPropagation();
    if (btn.classList.contains('leaflet-control-zoom-in')) ctrl3d.zoomIn?.();
    else if (btn.classList.contains('leaflet-control-zoom-out')) ctrl3d.zoomOut?.();
  }, { capture: true });
  document.getElementById('map-3d')?.addEventListener('pointerdown', (event) => {
    if (event.target instanceof Element && event.target.closest('.map3d-popup')) return;
    layerSwitch?.close();
    toolboxController?.close();
    waypointController.closeOverview(false);
  });
  // A file that draws no dots and has no waypoints gets no switch: there is nothing for it to show or hide.
  waypointController.createControl(map);
  const isWebWorkbench = !hasQuickLookHost && (activeBridgeMode === 'local' || params.get('app') === '1');
  /** @type {(() => void) | null} */
  let relabelLocalOpen = null;
  /** @type {(() => void) | null} */
  let relabelDropOverlay = null;
  if (isWebWorkbench) {
    const LocalOpenControl = L.Control.extend({
      options: { position: 'topleft' },
      onAdd() {
        const container = el('div', 'locate-switch leaflet-bar web-local-open-control');
        const btn = /** @type {HTMLButtonElement} */ (el('button', 'web-local-open-btn'));
        btn.type = 'button';
        btn.appendChild(iconElement('folder-open', { size: 15 }));
        const syncLabel = () => {
          const label = t('webLocal.openFile');
          btn.title = label;
          btn.setAttribute('aria-label', label);
        };
        syncLabel();
        relabelLocalOpen = syncLabel;
        L.DomEvent.disableClickPropagation(container);
        L.DomEvent.disableScrollPropagation(container);
        btn.addEventListener('click', (event) => {
          event.preventDefault();
          const input = document.createElement('input');
          input.type = 'file';
          input.multiple = true;
          configureTrackFileInput(
            input,
            '.gpx,.kml,.kmz,.fit,.tcx,.geojson,application/gpx+xml,application/vnd.google-earth.kml+xml,application/vnd.google-earth.kmz,application/geo+json',
          );
          input.addEventListener('change', async () => {
            const files = Array.from(input.files || []);
            if (files.length === 0) return;
            const { valid, invalid } = partitionTrackFiles(files);
            if (valid.length === 0) {
              showToast(t('mobile.unsupportedFiles'), 3600, 'warn');
              return;
            }
            if (invalid.length > 0) {
              showToast(t('mobile.unsupportedFiles'), 3200, 'warn');
            }
            const loaded = [];
            for (const f of valid) {
              loaded.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
            }
            notifyParentOpenLocalFiles(loaded);
          }, { once: true });
          input.click();
        });
        container.append(btn);
        return container;
      },
    });
    new LocalOpenControl().addTo(map);
  }
  if (!hasQuickLookHost) {
    const dropOverlay = el('div', '', '');
    dropOverlay.id = 'web-drop-overlay';
    dropOverlay.hidden = true;
    const dropCard = el('div', 'web-drop-card', '');
    const dropTitle = el('div', 'web-drop-title', t('webLocal.dropHint'));
    const dropSub = el('div', 'web-drop-sub', t('webLocal.dropSub'));
    dropCard.append(dropTitle, dropSub);
    dropOverlay.appendChild(dropCard);
    document.body.appendChild(dropOverlay);
    relabelDropOverlay = () => {
      dropTitle.textContent = t('webLocal.dropHint');
      dropSub.textContent = t('webLocal.dropSub');
    };
    let dragDepth = 0;
    const hasFileDrag = (event) => Array.from(event.dataTransfer?.types || []).includes('Files');
    window.addEventListener('dragenter', (event) => {
      if (!hasFileDrag(event)) return;
      event.preventDefault();
      dragDepth += 1;
      dropOverlay.hidden = false;
    });
    window.addEventListener('dragover', (event) => {
      if (!hasFileDrag(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    });
    window.addEventListener('dragleave', (event) => {
      if (!hasFileDrag(event)) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) dropOverlay.hidden = true;
    });
    window.addEventListener('drop', async (event) => {
      if (!hasFileDrag(event)) return;
      event.preventDefault();
      dragDepth = 0;
      dropOverlay.hidden = true;
      const files = Array.from(event.dataTransfer?.files || []);
      if (files.length === 0) return;
      const loaded = [];
      for (const f of files) {
        loaded.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
      }
      if (isWebWorkbench) {
        notifyParentOpenLocalFiles(loaded);
      } else {
        await compareSession.addComparisonItems(loaded);
      }
    });
  }
  if (bridgeSession?.extraFiles?.length) {
    void compareSession.addComparisonItems(bridgeSession.extraFiles);
  }
  mapViewController.observeControls();
  mapViewController.fit();
  tracks.refreshDistanceMarks();
  waypointController.refreshMapMarks();
  document.fonts?.ready.then(() => mapViewController.refreshControls());
  const scrub = profile ? profileController.attach(map, profile) : null;
  activeScrub = scrub;
  bindPlaybackToProfile(profile, scrub);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) playbackController?.pause();
  });
  installSpaceGuard();
  const nonTextInputTypes = new Set([
    'button', 'checkbox', 'color', 'file', 'image', 'radio', 'range', 'reset', 'submit',
  ]);
  const textFieldOf = (node) => {
    if (!(node instanceof Element)) return false;
    const field = node.closest('input, textarea, select, [contenteditable="true"]');
    if (!field) return false;
    if (field instanceof HTMLInputElement && nonTextInputTypes.has((field.type || '').toLowerCase())) {
      return false;
    }
    return true;
  };
  document.addEventListener('keydown', (event) => {
    if (compareSession.isRecapStudioOpen()) {
      return;
    }
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (mod && !event.altKey && !event.shiftKey && key === 'k') {
      event.preventDefault();
      if (!event.repeat) pressKey('ctrl+k');
      return;
    }
    if (commandPalette?.isOpen?.()) {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        commandPalette.close();
      }
      return;
    }
    if (editorSession?.isActive()) {
      const activeEditorStore = editorSession.getStore();
      const activeEditorShell = editorSession.getShell();
      if (!textFieldOf(event.target) && activeEditorShell?.handleKeyDown?.(event)) {
        return;
      }
      if (mod && key === 'z') {
        if (textFieldOf(event.target)) return;
        event.preventDefault();
        if (event.shiftKey) activeEditorStore?.redo();
        else activeEditorStore?.undo();
        return;
      }
      if (mod && key === 's') {
        event.preventDefault();
        activeEditorShell?.triggerSave();
        return;
      }
      if (event.key === 'Escape') {
        if (event.isComposing || event.keyCode === 229) return;
        if (layerSwitch?.isOpen?.()) {
          event.preventDefault();
          layerSwitch.close();
          return;
        }
        event.preventDefault();
        activeEditorShell?.requestExit();
        return;
      }
    }
    onKeyDown(event);
  });
  installTextInputReporting(textFieldOf);
  const unregisterParentBack = !hasQuickLookHost
    ? registerParentBackHandler(() => {
      const saveSheet = document.getElementById('mobile-save-sheet');
      if (saveSheet) {
        saveSheet.remove();
        return true;
      }
      if (photoViewer.isOpen()) {
        photoViewer.hide();
        return true;
      }
      if (compareSession.isRecapStudioOpen()) {
        compareSession.handleRecapEscape();
        return true;
      }
      if (editorSession?.isActive()) {
        editorSession.getShell()?.requestExit?.();
        return true;
      }
      if (layerSwitch?.isOpen?.()) {
        layerSwitch.close();
        return true;
      }
      if (mobileShell?.handleBack?.()) {
        return true;
      }
      if (toolboxController?.isOpen?.()) {
        toolboxController.close();
        return true;
      }
      if (document.querySelector('.waypoint-overview:not([hidden])')) {
        waypointController.closeOverview(false);
        return true;
      }
      const infoNode = document.getElementById('info');
      if (infoNode?.classList.contains('narrow-expanded')) {
        infoNode.classList.remove('narrow-expanded');
        infoNode.querySelector('.info-narrow-pill')?.setAttribute('aria-expanded', 'false');
        return true;
      }
      return false;
    })
    : null;
  // A language switch repaints the page where it stands: same map, same view, same selection. Everything
  // that is generated from that state is rebuilt from the same values, so nothing has to be reparsed.
  onLangChange(() => {
    applyPageLanguage();
    syncPreferences();
    renderInfo(liveState.gpx, liveState.summary, liveState.elevations, liveState.hikeEstimate);
    splitController.render(liveState.summary, liveState.splitPreview);
    trackViewController?.relabel();
    syncHostTitleMeta(liveState.summary, liveState.elevations);
    switcher.relabel();
    commandPalette?.relabel?.();
    locateCtrl.relabel();
    mobileGpsCtrl?.relabel();
    mobileShell?.relabel?.();
    compassCtrl.relabel();
    map3dControl?.relabel();
    mapAttrib2D?.relabel();
    view3d.relabel();
    measurement.relabel();
    toolboxController.relabel();
    trackColorControl?.relabel();
    waypointController.relabel();
    repaintLocalized();
    renderCompareBanner();
    activeProfile?.refreshSplitFocus();
    activeTrackLayer?.refreshDistanceMarks();
    if (activeScrub?.point() || activeScrub?.brushRange?.()) activeScrub.refresh();
    // Popup content is built on open, so the open one is closed and opened again to be typed in the new
    // language; the pin stays selected and the card lands where it already was.
    const open = waypointController.openStop();
    if (open) {
      open.marker.closePopup();
      open.marker.openPopup();
    }
    photoViewer.relabel();
    overlayExport?.relabel();
    compareSession.relabelSeasonalRecap();
    compareSession.refreshRecapStudio({ zh: isChinese() });
    relabelLocalOpen?.();
    relabelDropOverlay?.();
    // The switch labels grew or shrank with the language, so whether the corner still holds them is a new
    // question -- and the card may not have changed width at all, leaving the observer silent.
    requestAnimationFrame(() => mapViewController.refreshControls());
  });
  const liquidGlassController = createLiquidGlassController({ getTheme });
  onThemeChange(() => {
    syncPreferences();
    liquidGlassController.refresh();
    toolboxController?.refreshTheme?.();
    activeTrackLayer?.refreshTheme?.();
    trackViewController?.refreshTheme?.();
    activeScrub?.refreshTheme?.();
    measurement?.refreshTheme?.();
    editorSession?.getOverlay()?.refreshTheme?.();
    sync3DBaseLayer();
    sync3DTracks();
  });
  onGlassTintChange(() => {
    syncPreferences();
    toolboxController?.refreshTheme?.();
  });
  const api = createTestApi({
    gpx, summary, map, scrub, photoViewer, hikeEstimate, tracks, timing, loadSplitsData,
    localizedNodes, splitController, elevations, waypointController, switcher,
    mapViewController, pressKey, overlayExport,
    toolboxController, showToast, t, fileName, clipboardResult, copyText, photoAttachments,
    attachmentExporter, decodeMessage, measurement,
    theme: { get: getTheme, set: setTheme, modes: [...THEMES] },
  });
  let viewerRevealed = !hasQuickLookHost;
  let revealFallbackTimer = 0;
  function revealViewer() {
    if (viewerRevealed) return;
    viewerRevealed = true;
    if (revealFallbackTimer) {
      clearTimeout(revealFallbackTimer);
      revealFallbackTimer = 0;
    }
    activeProfile?.refit?.();
    mapViewController?.settleAndFit?.();
    activeTrackLayer?.refreshDistanceMarks?.();
    waypointController?.refreshMapMarks?.();
    document.body.classList.add('revealed');
  }
  let realCommandPalette = null;
  let commandPalettePromise = null;
  const ensureCommandPalette = () => {
    if (realCommandPalette) return Promise.resolve(realCommandPalette);
    if (!commandPalettePromise) {
      commandPalettePromise = Promise.all([
        import('./command-palette.js'),
        import('./palette-commands.js'),
        ensureStylesheet('css/command-palette.css'),
      ]).then(([{ createCommandPalette }, { buildPaletteCommands }]) => {
        realCommandPalette = createCommandPalette({
          el,
          t,
          onOpen: () => {
            switcher.close();
            toolboxController?.close?.();
            waypointController.closeOverview(false);
          },
          getCommands: () => buildPaletteCommands({
            t,
            isEditing: Boolean(editorSession?.isActive()),
            editorShell: editorSession?.getShell(),
            editorStore: editorSession?.getStore(),
            is3DActive: is3DActive(viewMode),
            toggle3DView,
            switcher,
            customEntryDisplayName,
            mapOverlays: MAP_OVERLAYS,
            trackColorControl,
            activeProfile,
            waypointController,
            pressKey,
            toolboxController,
            gpx: liveState.gpx,
            openTrackEditor,
            pickComparisonTrack,
            openAnnualRecap: triggerAnnualRecapFlow,
            copySummary: () => copySummaryText(trackSummaryText(liveState.gpx, liveState.summary, liveState.elevations, liveState.fileName || fileName)),
            toggleChrome,
            isImperial: isImperial(),
            toggleUnits: () => {
              const next = isImperial() ? 'metric' : 'imperial';
              setUnitSystem(next);
              applyUnitSystemChange();
              showToast(t('units.switched', { mode: t(`units.${next}`) }), 2500);
            },
            lang: getLang(),
            toggleLang: () => { setLang(getLang() === 'zh' ? 'en' : 'zh'); },
            themes: THEMES,
            currentTheme: getTheme(),
            setTheme,
            formatDistance,
          }),
        });
        return realCommandPalette;
      }).catch((err) => {
        commandPalettePromise = null;
        throw err;
      });
    }
    return commandPalettePromise;
  };
  commandPalette = {
    isOpen: () => Boolean(realCommandPalette?.isOpen()),
    open: () => { ensureCommandPalette().then((p) => p.open()).catch(() => {}); },
    close: () => { realCommandPalette?.close(); },
    toggle: () => {
      if (realCommandPalette) {
        realCommandPalette.toggle();
      } else {
        ensureCommandPalette().then((p) => p.open()).catch(() => {});
      }
    },
    relabel: () => { realCommandPalette?.relabel(); },
    destroy: () => { realCommandPalette?.destroy(); },
  };

  function trackCentroid(parsed) {
    let latSum = 0;
    let lonSum = 0;
    let count = 0;
    const add = (pt) => {
      if (!pt || !Number.isFinite(pt.lat) || !Number.isFinite(pt.lon)) return;
      latSum += pt.lat;
      lonSum += pt.lon;
      count += 1;
    };
    for (const trk of parsed?.tracks || []) {
      for (const seg of trk.segments || []) {
        const step = Math.max(1, Math.floor(seg.length / 20));
        for (let i = 0; i < seg.length; i += step) add(seg[i]);
      }
    }
    if (count === 0) {
      for (const r of parsed?.routes || []) {
        for (const pt of r.points || []) add(pt);
      }
    }
    if (count === 0) {
      for (const w of parsed?.waypoints || []) add(w);
    }
    return count > 0 ? { lat: latSum / count, lon: lonSum / count } : null;
  }

  function resolveRegionalSuggestion() {
    if (params.get('suggestRegion') === '0') return null;
    if (switcher.current() === 'none' || editorSession?.isActive()) return null;
    const center = trackCentroid(liveState.gpx);
    if (!center) return null;
    const match = matchRegionalPreset(center.lat, center.lon);
    if (!match) return null;
    const { preset, regionKey } = match;
    if (loadDismissedRegionalPresets().has(preset.id)) return null;
    const activeSpec = switcher.getLayerSpec?.();
    if (activeSpec?.provider?.custom?.presetId === preset.id) return null;
    const presetName = t(preset.labelKey);
    return {
      preset,
      regionKey,
      name: presetName,
      activate: () => {
        regionalSuggestDone = true;
        const activated = switcher.activateCustomPreset?.({
          presetId: preset.id,
          name: presetName,
          url: preset.url,
          tileSize: preset.tileSize,
          minZoom: preset.minZoom,
          maxZoom: preset.maxZoom,
          subdomains: preset.subdomains,
          attribution: preset.attribution,
          tms: preset.tms,
        });
        if (activated) showToast(t('region.switched', { name: presetName }), 2400, 'success');
      },
    };
  }

  function maybeSuggestRegionalPreset() {
    if (regionalSuggestDone || regionalSuggestSuppressed) return;
    const suggestion = resolveRegionalSuggestion();
    if (!suggestion) return;
    const toastNode = document.getElementById('toast');
    if (toastNode && !toastNode.hidden) return;
    regionalSuggestDone = true;
    showToast(
      t('region.suggest', { region: t(suggestion.regionKey), name: suggestion.name }),
      8000,
      'info',
      {
        actionLabel: t('region.switch'),
        onAction: suggestion.activate,
        secondaryLabel: t('region.dismiss'),
        onSecondary: () => { dismissRegionalPreset(suggestion.preset.id); },
      },
    );
  }

  api.revealViewer = revealViewer;
  api.hostAction = (action) => {
    if (editorSession?.isActive?.()) {
      showToast(t('host.exitEditFirst'), 2500);
      return;
    }
    if (action === 'copySummary') {
      void copySummaryText(trackSummaryText(liveState.gpx, liveState.summary, liveState.elevations, liveState.fileName || fileName));
    } else if (action === 'openExport') {
      toolboxController?.openView?.('export');
    } else if (action === 'openAttachments') {
      toolboxController?.openView?.('attachments');
    }
  };
  let resizeMotionTimer = 0;
  let lastViewportWidth = window.innerWidth;
  let lastViewportHeight = window.innerHeight;
  let mobileShellPromise = null;
  const ensureMobileShell = () => {
    if (hasQuickLookHost) return Promise.resolve(null);
    if (!document.body.classList.contains('mobile-hud')) {
      mobileShell?.sync?.();
      return Promise.resolve(mobileShell);
    }
    if (mobileShell) {
      mobileShell.sync();
      return Promise.resolve(mobileShell);
    }
    if (!mobileShellPromise) {
      mobileShellPromise = Promise.all([
        import('./mobile-shell.js'),
        ensureStylesheet('css/mobile-shell.css'),
      ]).then(([{ createMobileShell }]) => {
        mobileShell = createMobileShell({
          el,
          t,
          map,
          getLiveState: () => liveState,
          getActiveProfile: () => activeProfile,
          getSplitController: () => splitController,
          getWaypointController: () => waypointController,
          getToolboxController: () => toolboxController,
          getLayerSwitcher: () => layerSwitch,
          onFitTrack: () => {
            if (is3DActive(viewMode)) active3D()?.fitRoute?.();
            else mapViewController?.fit?.();
          },
          canShareTrack: () => !hasQuickLookHost && isMobilePlatform(),
          onShareTrack: () => { void shareCurrentTrackFile(); },
          onLayoutChange: () => {
            mapViewController?.refreshControls({ refitHome: false });
          },
        });
        if (bounds?.isValid?.() && !is3DActive(viewMode)) {
          requestAnimationFrame(() => mapViewController?.fit?.());
        }
        return mobileShell;
      }).catch((err) => {
        mobileShellPromise = null;
        recordDiagnostic('runtime', 'mobile-shell-load-failed', {
          message: err instanceof Error ? err.message : String(err ?? ''),
        });
        return null;
      });
    }
    return mobileShellPromise;
  };
  if (!hasQuickLookHost && document.body.classList.contains('mobile-hud')) {
    void ensureMobileShell();
  }

  function onWindowResizeMotionGuard(event) {
    if (syncMobileHudClass()) {
      void ensureMobileShell();
      mapViewController?.refreshControls({ refitHome: false });
      syncMobileProfileTriggers();
    }
    const nextWidth = window.innerWidth;
    const nextHeight = window.innerHeight;
    if (event?.isTrusted === false && nextWidth === lastViewportWidth && nextHeight === lastViewportHeight) {
      return;
    }
    if (nextWidth === lastViewportWidth && nextHeight === lastViewportHeight) {
      return;
    }
    lastViewportWidth = nextWidth;
    lastViewportHeight = nextHeight;
    isWindowResizing = true;
    document.documentElement.classList.add('is-window-resizing');
    if (!compareSession.isRecapStudioOpen()) layoutCompareBanner();
    if (resizeMotionTimer) clearTimeout(resizeMotionTimer);
    resizeMotionTimer = setTimeout(() => {
      resizeMotionTimer = 0;
      isWindowResizing = false;
      document.documentElement.classList.remove('is-window-resizing');
      if (!compareSession.isRecapStudioOpen()) layoutCompareBanner();
      if (pending3DPlaybackPose && is3DActive(viewMode)) {
        const pose = pending3DPlaybackPose;
        pending3DPlaybackPose = null;
        set3DPlaybackPose(pose);
      }
    }, 180);
  }
  window.addEventListener('error', (event) => {
    recordDiagnostic('runtime', 'uncaught-error', {
      message: event.message || '',
      file: event.filename || '',
      line: event.lineno || 0,
    });
  });
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    recordDiagnostic('runtime', 'unhandled-rejection', {
      message: reason instanceof Error ? reason.message : String(reason ?? ''),
    });
  });
  api.diagnostics = getDiagnostics;
  window.addEventListener('resize', onWindowResizeMotionGuard, { passive: true });
  window.trailViewer = api;
  let startupUpdateCheckTimer = 0;
  window.addEventListener('pagehide', () => {
    singleTrackRecog?.cancel();
    unsubscribeBridgeCloudShare?.();
    activeBridgeSession = null;
    if (startupUpdateCheckTimer) {
      clearTimeout(startupUpdateCheckTimer);
      startupUpdateCheckTimer = 0;
    }
    window.removeEventListener('resize', onWindowResizeMotionGuard);
    if (resizeMotionTimer) {
      clearTimeout(resizeMotionTimer);
      resizeMotionTimer = 0;
    }
    document.documentElement.classList.remove('is-window-resizing');
    if (revealFallbackTimer) {
      clearTimeout(revealFallbackTimer);
      revealFallbackTimer = 0;
    }
    swissScaleRatio?.destroy?.();
    view3d.destroy();
    map3dControl?.destroy?.();
    compassCtrl.destroy();
    mobileGpsCtrl?.destroy();
    mobileShell?.destroy?.();
    unregisterParentSafeArea?.();
    unregisterParentBack?.();
    mapAttrib2D?.destroy?.();
    toolboxController?.destroy();
    commandPalette?.destroy?.();
    layerSwitch?.destroy();
    trackColorControl?.destroy();
    waypointController.destroy();
    photoViewer.destroy();
    overlayScrollbars?.destroy?.();
    hostBridge.destroy();
  }, { once: true });
  const overlayScrollbars = installOverlayScrollbars();
  installViewerMessages(api, clipboardResult);
  document.body.classList.add('loaded');
  if (!hasQuickLookHost && params.get('draft') === '1') {
    setTimeout(() => showToast(t('mobile.draftRestored'), 4200), 250);
  }
  if (!hasQuickLookHost) {
    let prewarmed3D = false;
    const prewarm3DAssets = (includeModule = false) => {
      if (prewarmed3D) return;
      prewarmed3D = true;
      const addPrefetch = (href, asType) => {
        if (document.querySelector(`link[rel="prefetch"][href="${href}"]`)) return;
        const link = document.createElement('link');
        link.rel = 'prefetch';
        link.as = asType;
        link.href = href;
        document.head.appendChild(link);
      };
      addPrefetch('vendor/maplibre/maplibre-gl.js', 'script');
      addPrefetch('vendor/maplibre/maplibre-gl.css', 'style');
      if (includeModule) {
        import('./map-3d.js').catch(() => {});
      }
    };
    const btn3D = document.querySelector('.map3d-switch button');
    btn3D?.addEventListener('pointerenter', () => prewarm3DAssets(true), { once: true });
    btn3D?.addEventListener('focus', () => prewarm3DAssets(true), { once: true });
    const scheduleIdlePrewarm = () => {
      if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(() => prewarm3DAssets(false), { timeout: 3000 });
      } else {
        prewarm3DAssets(false);
      }
    };
    setTimeout(scheduleIdlePrewarm, 1500);
  }
  timing.readyMs = performance.now() - started;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    timing.firstPaintMs = performance.now() - started;
  }));
  syncHostTitleMeta(summary, elevations);
  post(`ready\t${summary.points} points, ${distanceLog(summary.distanceMeters)}`);
  if (hasQuickLookHost && !viewerRevealed) {
    revealFallbackTimer = setTimeout(revealViewer, 180);
  }
  if (hostBridge.hasHost) {
    startupUpdateCheckTimer = setTimeout(() => {
      startupUpdateCheckTimer = 0;
      hostBridge.checkUpdate(false);
    }, 1200);
  }
}

main().catch((error) => showError(t('error.unexpected', { detail: error.message })));
