// Track viewer page: loads the file from ?src=, draws it with Leaflet and reports "ready\t<summary>" or
// "error:<text>" to the plugin (window.chrome.webview). Works in any browser through a local web server.
// FIT is recognised by its binary signature. GPX and KML are recognised by their root element, so a
// mis-named text track still opens.
import { GpxError, parseGpxDocument, parseXml, summarize } from './gpx.js';
import { KmlError, parseKmlDocument } from './kml.js';
import { FitError, isFit, parseFit } from './fit.js';
import { createRouteModel } from './route-model.js';
import { getLang, isChinese, onLangChange, setLang, t, units } from './i18n.js';
import { THEMES, getTheme, initTheme, onThemeChange, setTheme } from './theme.js';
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
  savedLayer,
  savedTileCache,
} from './map-controls.js';
import {
  distanceStepMeters,
  formatCoord,
  formatDistance,
  formatElevation,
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
  abortEnterEditor,
  beginEnter3D,
  beginEnterEditor,
  commitEnter3D,
  commitEnterEditor,
  createViewModeState,
  exit3D,
  exitEditor,
  failEnter3D,
  get3DController,
  is3DActive,
  is3DBusy,
  is3DSessionActive,
  is3DSessionPending,
  isEditorBusy,
} from './view-mode.js';
import { getDiagnostics, recordDiagnostic } from './diagnostics.js';
import { createSummaryView, trackSummaryText } from './summary-view.js';
import { analyseSplits, splitCount } from './split-analysis.js';
import { createSplitsView } from './split-view.js';
import { createTrackLayer } from './track-layer.js';
import { createTrackViewController } from './track-view-controller.js';
import { createTrackColorControl, savedTrackColor } from './track-color-control.js';
import { createWaypointController } from './waypoint-controller.js';
import { createKeyboardController } from './keyboard-controller.js';
import { createCommandPalette } from './command-palette.js';
import { MAP_OVERLAYS } from './layer-registry.js';
import { customEntryDisplayName } from './custom-layers.js';
import {
  dismissRegionalPreset,
  loadDismissedRegionalPresets,
  matchRegionalPreset,
} from './regional-presets.js';
import { createMapView } from './map-view.js';
import { createUiFeedback } from './ui-feedback.js';
import { createMeasurement } from './measure.js';
import { createToolbox } from './toolbox.js';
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
import { installLeafletIcons } from './icons.js';
import { gradeAwareHikeSeconds } from './track-analysis.js';
import { readStored, writeStored } from './storage.js';
import { computeSunTimes } from './sun-times.js';
import { estimateTimezoneHours } from './geo.js';
import { coordinateTargets } from './coordinates.js';
import { createHostBridge } from './host-bridge.js';
import { createTestApi } from './test-api.js';

const L = window.L;
const params = new URLSearchParams(location.search);
const src = params.get('src');
const fileName = params.get('name') || fileNameFromSource(src);
const appVersion = params.get('ver') || '';
const timing = {
  parseMs: null,
  prepareMs: null,
  readyMs: null,
  firstPaintMs: null,
  splitFirstOpenMs: null,
};
const hostBridge = createHostBridge();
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
let runtimeTiandituKey = runtimeConfig.direct === true
  && /^[0-9a-fA-F]{32}$/.test(runtimeConfig.tiandituKey || '')
  ? runtimeConfig.tiandituKey
  : '';
const initialDirectTiandituKey = runtimeTiandituKey;
let tiandituTransientShown = false;
let tiandituRejectedShown = false;
let photoAttachments = [];
let buildAttachmentItems = null;
let attachmentExporter = null;

function fileNameFromSource(source) {
  if (!source) return t('file.untitled');
  const leaf = source.split('?')[0].split('/').pop() || '';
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

function showError(text) {
  document.body.classList.add('failed');
  const box = document.getElementById('message');
  const copyBtn = /** @type {HTMLButtonElement} */ (el('button', 'error-copy-btn', t('error.copyDetail')));
  copyBtn.type = 'button';
  copyBtn.addEventListener('click', async () => {
    const payload = `File: ${fileName}\nError: ${text}`;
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
  box.replaceChildren(
    el('h1', null, t('error.title')),
    el('p', 'file', fileName),
    el('p', 'detail', text),
    el('p', 'error-hint', t('error.supportedHint')),
    actions,
  );
  box.hidden = false;
  post(`error:${text}`);
}

const pointPopup = (point, title, close) => renderPointPopup(point, title, el, close);

// Built on first use: photo-viewer.js is only fetched when the user opens a photo lightbox.
let photoViewerInstance = null;
let photoViewerPromise = null;
function ensurePhotoViewer() {
  if (photoViewerInstance) return Promise.resolve(photoViewerInstance);
  if (!photoViewerPromise) {
    photoViewerPromise = import('./photo-viewer.js').then(({ createPhotoViewer }) => {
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
const splitController = createSplitsView({
  el,
  t,
  formatSpeed,
  formatTimer,
  loadData: () => loadSplitsData(),
  onLayoutChange: () => mapViewController?.refreshControls({ refitHome: false }),
  onSelect: (split) => focusSplit(split),
});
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
    parts.push(`\u25b2 ${Math.round(elevations.ascent).toLocaleString('en-US')} m`);
  }
  post(`title-meta\t${parts.length > 0 ? encodeURIComponent(parts.join(' \u00b7 ')) : ''}`);
}

const renderInfo = createSummaryView({
  el,
  fileName,
  photosOf,
  onCopySummary: copySummaryText,
  onLayoutChange: () => {
    mapViewController?.refreshControls();
    layoutCompareBanner();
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
});
let activeTrackLayer = null;
let trackViewController = null;
let updatePhotoAttachments = null;
let activeProfile = null;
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
    if (!editorStore?.isActive()) {
      activeTrackLayer?.setAnnotationMarkersVisible(visible);
    }
    editorOverlay?.setWaypointsVisible?.(visible);
    active3D()?.setWaypointsVisible?.(visible);
  },
  onFocus: (stop, popup) => {
    if (is3DActive(viewMode) && stop?.point) {
      open3DWaypointCard(stop.point, { focus: true });
      return;
    }
    mapViewController?.focusSelection(
      [stop.point.lat, stop.point.lon],
      { popup },
    );
  },
  onLayoutChange: () => mapViewController?.refreshControls({ refitHome: true, animate: true }),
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
    if (!editorStore?.isActive()) waypointController.focus(index);
  },
  revealPoint: (latlng, options) => {
    if (!is3DActive(viewMode)) mapViewController?.revealPoint(latlng, options);
  },
  onHighlight: (lat, lon) => {
    active3D()?.setHighlightPoint?.(lat, lon);
  },
  onLayoutChange: () => mapViewController?.refreshControls({ refitHome: true, animate: true }),
  onRangeSelect: (range) => focusProfileRange(range),
  onCropRange: (fromMeters, toMeters) => openTrackEditor({ initialTool: 'crop', cropRange: [fromMeters, toMeters] }),
  isEditingSuspended: () => Boolean(editorStore?.isActive()),
});
let overlayExport = null;
let toolboxController = null;
let measurementController = null;
let mapViewController = null;
let layerSwitch = null;
let trackColorControl = null;
let activeScrub = null;
let mapInstance = null;
let editorStore = null;
let editorOverlay = null;
let editorShell = null;
let editorLoadPromise = null;
let editorContext = null;
let currentEditedGpx = null;
let savedColorModeBeforeEdit = null;
let currentCoordSystem = (params.get('coordSystem') || readStored('coordSystem')) === 'gcj02' ? 'gcj02' : 'wgs84';
const COMPARISON_PALETTE = Object.freeze([
  '#f59e0b',
  '#14b8a6',
  '#ec4899',
  '#a855f7',
  '#eab308',
  '#38bdf8',
]);
/** @type {Array<{ id: string, name: string, color: string, parsed: any, summary: any, ascent: number | null }>} */
let comparisonTracks = [];
let compareBannerExpanded = false;
let compareBanner = null;
let currentLiveState = null;
let compareSequence = 0;

function decodeBase64Bytes(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function nextComparisonColor() {
  const used = new Set(comparisonTracks.map((item) => item.color));
  for (const color of COMPARISON_PALETTE) {
    if (!used.has(color)) return color;
  }
  return COMPARISON_PALETTE[comparisonTracks.length % COMPARISON_PALETTE.length];
}

function comparisonRefEntries() {
  if (comparisonTracks.length === 0) return [];
  const entries = [];
  for (const item of comparisonTracks) {
    for (const trk of item.parsed?.tracks || []) {
      if (trk?.segments?.length) entries.push({ track: trk, color: item.color });
    }
    for (const route of item.parsed?.routes || []) {
      if (route?.points?.length >= 2) {
        entries.push({ track: { name: route.name, segments: [route.points] }, color: item.color });
      }
    }
  }
  return entries;
}

function formatSignedDistanceDelta(deltaMeters) {
  const sign = deltaMeters >= 0 ? '+' : '-';
  return `${sign}${formatDistance(Math.abs(deltaMeters))}`;
}

function formatSignedElevationDelta(deltaMeters) {
  const sign = deltaMeters >= 0 ? '+' : '-';
  return `${sign}${formatElevation(Math.abs(deltaMeters))}`;
}

function comparisonMetricsText(item) {
  const mainDist = Number(currentLiveState?.summary?.distanceMeters) || 0;
  const refDist = Number(item.summary?.distanceMeters) || 0;
  const parts = [
    t('compare.distanceDelta', { delta: formatSignedDistanceDelta(mainDist - refDist) }),
  ];
  const mainAsc = currentLiveState?.elevations?.ascent;
  const refAsc = item.ascent;
  if (Number.isFinite(mainAsc) && Number.isFinite(refAsc)) {
    parts.push(t('compare.ascentDelta', { delta: formatSignedElevationDelta(mainAsc - refAsc) }));
  }
  return parts.join(' · ');
}

const COMPARE_CLOSE_ICON = '<svg viewBox="0 0 16 16" width="10" height="10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>';

function renderCompareBanner() {
  if (!compareBanner) {
    compareBanner = el('div', 'compare-banner');
    compareBanner.hidden = true;
    document.body.append(compareBanner);
  }
  if (comparisonTracks.length === 0) {
    compareBanner.hidden = true;
    compareBanner.replaceChildren();
    compareBannerExpanded = false;
    return;
  }

  if (comparisonTracks.length === 1) {
    const item = comparisonTracks[0];
    const metrics = comparisonMetricsText(item);
    const head = el('div', 'compare-banner-head');
    const swatch = el('span', 'compare-banner-swatch');
    swatch.style.setProperty('--compare-color', item.color);
    swatch.setAttribute('aria-hidden', 'true');
    const nameEl = el('span', 'compare-banner-name', t('compare.label', { name: item.name }));
    nameEl.title = metrics ? `${item.name} · ${metrics}` : item.name;
    const metricsEl = el('span', 'compare-banner-metrics', metrics);
    const clearBtn = el('button', 'compare-banner-clear');
    clearBtn.type = 'button';
    clearBtn.innerHTML = COMPARE_CLOSE_ICON;
    clearBtn.title = t('compare.clear');
    clearBtn.setAttribute('aria-label', t('compare.clear'));
    clearBtn.addEventListener('click', () => clearComparisonTrack());
    head.append(swatch, nameEl, metricsEl, clearBtn);
    compareBanner.replaceChildren(head);
    compareBanner.hidden = false;
    layoutCompareBanner();
    return;
  }

  const head = el('div', 'compare-banner-head');
  const swatches = el('span', 'compare-banner-swatches');
  swatches.setAttribute('aria-hidden', 'true');
  for (const item of comparisonTracks.slice(0, 5)) {
    const dot = el('span', 'compare-banner-dot');
    dot.style.setProperty('--compare-color', item.color);
    swatches.append(dot);
  }
  const fullLabel = t('compare.multiLabel', { count: comparisonTracks.length });
  const titleEl = el('span', 'compare-banner-name', fullLabel);
  titleEl.title = fullLabel;
  const compactCountEl = el('span', 'compare-banner-count', String(comparisonTracks.length));
  compactCountEl.title = fullLabel;
  const sep = el('span', 'compare-banner-sep');
  sep.setAttribute('aria-hidden', 'true');
  const toggleBtn = el('button', 'compare-banner-toggle');
  toggleBtn.type = 'button';
  toggleBtn.setAttribute('aria-expanded', String(compareBannerExpanded));
  toggleBtn.title = t(compareBannerExpanded ? 'compare.collapse' : 'compare.expand');
  toggleBtn.innerHTML = `<span class="compare-banner-toggle-label">${t(compareBannerExpanded ? 'compare.collapse' : 'compare.expand')}</span>`
    + `<span class="compare-banner-caret" aria-hidden="true">${compareBannerExpanded ? '▴' : '▾'}</span>`;
  toggleBtn.addEventListener('click', () => {
    compareBannerExpanded = !compareBannerExpanded;
    renderCompareBanner();
  });
  const clearAllBtn = el('button', 'compare-banner-clear');
  clearAllBtn.type = 'button';
  clearAllBtn.innerHTML = COMPARE_CLOSE_ICON;
  clearAllBtn.title = t('compare.clearAll');
  clearAllBtn.setAttribute('aria-label', t('compare.clearAll'));
  clearAllBtn.addEventListener('click', () => clearComparisonTrack());
  head.append(swatches, titleEl, compactCountEl, sep, toggleBtn, clearAllBtn);

  const listEl = el('div', 'compare-banner-list');
  listEl.hidden = !compareBannerExpanded;
  for (const item of comparisonTracks) {
    const row = el('div', 'compare-banner-row');
    const swatch = el('span', 'compare-banner-swatch');
    swatch.style.setProperty('--compare-color', item.color);
    swatch.setAttribute('aria-hidden', 'true');
    const nameEl = el('span', 'compare-banner-name', item.name);
    nameEl.title = item.name;
    const metricsEl = el('span', 'compare-banner-metrics', comparisonMetricsText(item));
    const removeBtn = el('button', 'compare-banner-clear');
    removeBtn.type = 'button';
    removeBtn.innerHTML = COMPARE_CLOSE_ICON;
    removeBtn.title = t('compare.removeOne', { name: item.name });
    removeBtn.setAttribute('aria-label', removeBtn.title);
    removeBtn.addEventListener('click', () => removeComparisonTrack(item.id));
    row.append(swatch, nameEl, metricsEl, removeBtn);
    listEl.append(row);
  }

  compareBanner.replaceChildren(head, listEl);
  compareBanner.hidden = false;
  layoutCompareBanner();
}

function layoutCompareBanner() {
  if (!compareBanner || compareBanner.hidden) return;
  const vw = window.innerWidth;
  if (!vw) return;
  const infoEl = document.getElementById('info');
  const rightBar = document.querySelector('.leaflet-top.leaflet-right');
  const infoRect = infoEl && !infoEl.hidden ? infoEl.getBoundingClientRect() : null;
  let rightMinLeft = vw - 12;
  let rightMaxBottom = 46;
  if (rightBar) {
    for (const child of rightBar.children) {
      const r = child.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      if (r.top < 56) {
        if (r.left < rightMinLeft) rightMinLeft = r.left;
        if (r.bottom > rightMaxBottom) rightMaxBottom = r.bottom;
      }
    }
  }
  const leftEdge = infoRect && infoRect.width > 0 ? infoRect.right + 10 : 12;
  const rightEdge = rightMinLeft - 10;
  const centeredAvail = Math.max(0, 2 * Math.min(vw / 2 - leftEdge, rightEdge - vw / 2));

  compareBanner.classList.remove('is-compact', 'is-stacked');
  const fullWidth = compareBanner.getBoundingClientRect().width;
  if (fullWidth <= centeredAvail) {
    compareBanner.style.removeProperty('--compare-stacked-top');
    return;
  }

  // Stage 2: first collapse to minimal pill on the top row when space is tight.
  if (!compareBannerExpanded) {
    compareBanner.classList.add('is-compact');
    const compactWidth = compareBanner.getBoundingClientRect().width;
    if (compactWidth <= centeredAvail) {
      compareBanner.style.removeProperty('--compare-stacked-top');
      return;
    }
    compareBanner.classList.remove('is-compact');
  }

  // Stage 3: even minimal pill collides with left/right chrome -> drop cleanly below top controls.
  const topRowBottom = Math.max(
    rightMaxBottom,
    infoRect && infoRect.height <= 56 ? infoRect.bottom : 44,
  );
  compareBanner.style.setProperty('--compare-stacked-top', `${Math.round(topRowBottom + 8)}px`);
  compareBanner.classList.add('is-stacked');
}

function syncComparisonLayer() {
  activeTrackLayer?.setComparisonTracks?.(comparisonTracks);
  renderCompareBanner();
  toolboxController?.render?.();
  const ctrl3d = active3D();
  if (ctrl3d && currentLiveState?.gpx) {
    const drawOptions = trackViewController?.getDrawOptions?.() || {};
    ctrl3d.updateTracks?.(currentLiveState.gpx, {
      theme: getTheme(),
      colorMode: trackColorControl?.activeMode?.() || 'single',
      trackColorStartIndex: drawOptions.trackColorStartIndex || 0,
      referenceTracks: [...(drawOptions.referenceTracks || []), ...comparisonRefEntries()],
    });
  }
}

function clearComparisonTrack({ silent = false } = {}) {
  if (comparisonTracks.length === 0) return;
  const snapshot = comparisonTracks.slice();
  const prevExpanded = compareBannerExpanded;
  comparisonTracks = [];
  compareBannerExpanded = false;
  syncComparisonLayer();
  if (!silent) {
    const label = snapshot.length === 1
      ? t('toast.compareRemoved', { name: snapshot[0].name })
      : t('toast.compareCleared', { count: snapshot.length });
    showToast(label, 5000, 'info', {
      actionLabel: t('toast.undo'),
      onAction: () => {
        if (editorStore?.isActive()) return;
        comparisonTracks = snapshot;
        compareBannerExpanded = prevExpanded;
        syncComparisonLayer();
      },
    });
  }
}

function removeComparisonTrack(id) {
  const index = comparisonTracks.findIndex((item) => item.id === id);
  if (index < 0) return;
  const removed = comparisonTracks[index];
  comparisonTracks = comparisonTracks.filter((item) => item.id !== id);
  if (comparisonTracks.length <= 1) compareBannerExpanded = false;
  syncComparisonLayer();
  showToast(t('toast.compareRemoved', { name: removed.name }), 5000, 'info', {
    actionLabel: t('toast.undo'),
    onAction: () => {
      if (editorStore?.isActive()) return;
      if (comparisonTracks.some((item) => item.id === removed.id)) return;
      const next = comparisonTracks.slice();
      next.splice(Math.max(0, Math.min(index, next.length)), 0, removed);
      comparisonTracks = next;
      syncComparisonLayer();
    },
  });
}

async function addComparisonItems(entries) {
  let added = 0;
  let lastName = '';
  for (const entry of entries) {
    const parsed = await parseTrackBytes(entry.bytes);
    const model = createRouteModel(parsed);
    const refSummary = summarize(parsed, model);
    const refAscent = refSummary.elevation ? (profileController.read(parsed, model)?.ascent ?? null) : null;
    const displayName = (entry.name || parsed.name || 'Reference').replace(/\.(gpx|kml|kmz|fit|tcx|geojson)$/i, '');
    const existingIdx = comparisonTracks.findIndex((item) => item.name === displayName);
    if (existingIdx >= 0) {
      comparisonTracks[existingIdx] = {
        ...comparisonTracks[existingIdx],
        parsed,
        summary: refSummary,
        ascent: refAscent,
      };
    } else {
      comparisonTracks.push({
        id: `cmp-${++compareSequence}`,
        name: displayName,
        color: nextComparisonColor(),
        parsed,
        summary: refSummary,
        ascent: refAscent,
      });
    }
    added += 1;
    lastName = displayName;
  }
  if (added === 0) return;
  if (comparisonTracks.length > 1) compareBannerExpanded = true;
  syncComparisonLayer();
  showToast(
    added > 1
      ? t('compare.loadedMulti', { count: added })
      : t('compare.loaded', { name: lastName }),
    3000,
  );
}

async function pickComparisonTrack() {
  try {
    if (hostBridge.hasHost) {
      const res = await hostBridge.importExternalTrack({ mode: 'compare' });
      if (!res || res.cancelled) return;
      if (!res.ok) {
        showToast(t('compare.failed', { detail: res.detail || res.error || 'unknown error' }), 4000);
        return;
      }
      if (res.name === '__multi__' && res.text) {
        const list = JSON.parse(res.text);
        const entries = (Array.isArray(list) ? list : [])
          .filter((item) => item && typeof item.base64 === 'string' && item.base64.length > 0)
          .map((item) => ({ name: item.name || 'Reference', bytes: decodeBase64Bytes(item.base64) }));
        if (entries.length === 0) {
          showToast(t('compare.failed', { detail: 'no valid track files' }), 4000);
          return;
        }
        await addComparisonItems(entries);
        return;
      }
      const bytes = res.bytes instanceof Uint8Array && res.bytes.length > 0
        ? res.bytes
        : (res.base64
          ? decodeBase64Bytes(res.base64)
          : (res.text ? new TextEncoder().encode(res.text) : null));
      if (!bytes || bytes.length === 0) {
        showToast(t('compare.failed', { detail: res.detail || res.error || 'unknown error' }), 4000);
        return;
      }
      await addComparisonItems([{ name: res.name || 'Reference', bytes }]);
      return;
    }
    // Browser / dev harness fallback (supports multi-file selection)
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = '.gpx,.kml,.fit,.tcx,.geojson';
    input.addEventListener('change', async () => {
      const files = Array.from(input.files || []);
      if (files.length === 0) return;
      try {
        const entries = await Promise.all(files.map(async (file) => ({
          name: file.name,
          bytes: new Uint8Array(await file.arrayBuffer()),
        })));
        await addComparisonItems(entries);
      } catch (err) {
        showToast(t('compare.failed', { detail: err?.message || String(err) }), 4000);
      }
    });
    input.click();
  } catch (err) {
    showToast(t('compare.failed', { detail: err?.message || String(err) }), 4000);
  }
}
let viewMode = createViewModeState();
const active3D = () => get3DController(viewMode);
let map3dModulePromise = null;
let map3dControl = null;
let map3dHudLeft = null;
let map3dAttrib = null;
let exit3DView = (/** @type {{ syncCamera?: boolean, animate?: boolean }} */ _opts = {}) => {};
let toggle3DView = () => {};
let sync3DTracks = () => {};
let open3DWaypointCard = (/** @type {any} */ _point, /** @type {{ focus?: boolean }} */ _opts = {}) => {};

function ensureEditorCss() {
  if (document.getElementById('editor-stylesheet')) return Promise.resolve();
  return new Promise((resolve) => {
    const link = document.createElement('link');
    link.id = 'editor-stylesheet';
    link.rel = 'stylesheet';
    link.href = 'css/editor.css';
    link.addEventListener('load', () => resolve(), { once: true });
    link.addEventListener('error', () => resolve(), { once: true });
    document.head.append(link);
  });
}

async function ensureEditorLoaded() {
  if (editorShell && editorStore && editorOverlay) return;
  if (!editorLoadPromise) {
    editorLoadPromise = (async () => {
      try {
        const [
          storeMod,
          overlayMod,
          shellMod,
          opsMod,
        ] = await Promise.all([
          import('./track-editor-store.js'),
          import('./editor-overlay.js'),
          import('./editor-shell.js'),
          import('./track-ops.js'),
          ensureEditorCss(),
        ]);
        const ctx = editorContext;
        if (!ctx) return;
        editorStore = storeMod.createTrackEditorStore({
          onChange: (nextParsed) => {
            currentEditedGpx = nextParsed;
            const nextModel = createRouteModel(nextParsed);
            const nextProfile = profileController.read(nextParsed, nextModel);
            const profileBox = document.getElementById('profile');
            if (profileBox) profileBox.textContent = '';
            activeScrub?.destroy?.();
            activeScrub = null;
            activeProfile?.destroy?.();
            activeProfile = null;
            if (nextProfile) {
              if (profileBox) profileBox.hidden = false;
              document.body.classList.add('with-profile');
              activeProfile = profileController.render(nextParsed, nextProfile);
              if (mapInstance) activeScrub = profileController.attach(mapInstance, activeProfile);
            } else {
              activeProfile = null;
              if (profileBox) profileBox.hidden = true;
              document.body.classList.remove('with-profile');
              document.documentElement.style.setProperty('--profile-height', '0px');
            }
            activeTrackLayer?.updateDistancePaths?.(nextParsed);
            editorShell?.refresh();
          },
          onStateChange: (state) => {
            hostBridge.setEditorState(state.active);
            hostBridge.setEditorDirty(state.dirty);
          },
        });
        editorOverlay = overlayMod.createEditorOverlay({
          L,
          map: ctx.map,
          el,
          t,
          formatDistance,
          onSplitAt: (splitMeters) => {
            const current = editorStore.getCurrent();
            if (!current) return;
            editorStore.apply('split', opsMod.splitTrackAt(current, splitMeters));
          },
          onSplitHover: (meters) => editorShell?.setSplitHover?.(meters),
          onPickWaypointLocation: (loc, opts) => editorShell?.pickWaypointLocation(loc, opts),
          onSelectWaypoint: (idx) => editorShell?.selectWaypoint(idx),
          onMoveWaypoint: (idx, lat, lon) => {
            const current = editorStore.getCurrent();
            if (!current) return;
            editorStore.apply('move-waypoint', opsMod.moveWaypoint(current, idx, lat, lon));
          },
          onRotateLoopStart: (alongMeters) => {
            const current = editorStore.getCurrent();
            if (!current) return;
            const { track, rotated, timestampsCleared } = opsMod.rotateLoopStart(current, alongMeters);
            if (rotated) {
              editorStore.apply('rotate-loop', track);
              showToast?.(t(timestampsCleared ? 'editor.topology.loopStartCleared' : 'editor.topology.loopStartDone'));
            }
          },
          onBoxErase: (bounds) => {
            const current = editorStore.getCurrent();
            if (!current) return;
            const { track, removedCount, removedWaypointCount } = opsMod.eraseTrackPointsInBounds(current, bounds);
            if (removedCount > 0 || removedWaypointCount > 0) {
              editorStore.apply('box-erase', track);
              if (removedCount > 0 && removedWaypointCount > 0) {
                showToast?.(t('editor.clean.boxDoneWithWpts', { count: removedCount, wptCount: removedWaypointCount }));
              } else if (removedCount > 0) {
                showToast?.(t('editor.clean.boxDone', { count: removedCount }));
              } else {
                showToast?.(t('editor.clean.boxDoneWptsOnly', { wptCount: removedWaypointCount }));
              }
            } else {
              showToast?.(t('editor.clean.boxNone'));
            }
          },
          onMoveVertex: (flatSegIndex, ptIndex, lat, lon) => {
            const current = editorStore.getCurrent();
            if (!current) return;
            editorStore.apply('move-vertex', opsMod.moveTrackVertex(current, flatSegIndex, ptIndex, lat, lon));
          },
          onInsertVertex: (flatSegIndex, afterIndex, lat, lon, ele) => {
            const current = editorStore.getCurrent();
            if (!current) return;
            editorStore.apply('insert-vertex', opsMod.insertTrackVertex(current, flatSegIndex, afterIndex, lat, lon, ele));
          },
          onViewportChange: () => editorShell?.refreshVertexStatus?.(),
          onDrawChange: () => editorShell?.refreshDrawStatus?.(),
          onContextMenu: (info) => editorShell?.showContextMenu(info),
          onFocusBounds: (bounds, options) => mapViewController?.focusBounds(bounds, options),
        });
        editorShell = shellMod.createEditorShell({
          el,
          t,
          formatDistance,
          store: editorStore,
          overlay: editorOverlay,
          getTrackName: () => ctx.fileName,
          getProfileState: () => activeProfile,
          getSourceFormat: () => {
            const clean = (ctx.fileName || ctx.src || '').split(/[?#]/)[0];
            const match = clean.match(/\.(gpx|kml|kmz)$/i);
            return match ? match[1].toLowerCase() : '';
          },
          isGpxSource: () => /\.gpx$/i.test((ctx.fileName || ctx.src || '').split(/[?#]/)[0]),
          onSaveTrack: ({ id, fileName: outName, xml, content, format, overwrite, packRemoteImages, onProgress }) =>
            hostBridge.saveTrackGpx({
              id,
              fileName: outName,
              xml,
              content: content ?? xml,
              format,
              overwrite,
              packRemoteImages,
              onProgress,
            }),
          onListSiblingTracks: hasQuickLookHost ? () => hostBridge.listSiblingTracks() : null,
          onImportExternalTrack: hasQuickLookHost ? (opts) => hostBridge.importExternalTrack(opts) : null,
          onToggleLayers: () => layerSwitch?.toggle?.(),
          isLayersOpen: () => Boolean(layerSwitch?.isOpen?.()),
          onTogglePins: () => waypointController?.toggle?.(),
          onShowPins: () => waypointController?.show?.(),
          isPinsVisible: () => Boolean(waypointController?.visible?.()),
          getWaypointPhotos: (wpt) => waypointContent.photosOf(wpt),
          onOpenWaypointPhotos: (wpt, index = 0, sourceEl = null) => {
            const urls = waypointContent.photosOf(wpt);
            if (urls.length > 0) {
              photoViewer.show(urls, wpt?.name || t('label.photo'), wpt, index, { sourceEl });
            }
          },
          onExit: ({ overwroteOriginal = false, committed = null } = {}) => {
            viewMode = exitEditor(viewMode);
            let routeUpdated = false;
            if (overwroteOriginal && committed) {
              ctx.gpx = committed;
              currentEditedGpx = committed;
              const nextModel = createRouteModel(committed);
              const nextSummary = summarize(committed, nextModel);
              const nextElevations = nextSummary.elevation ? profileController.read(committed, nextModel) : null;
              ctx.elevations = nextElevations;
              const nextHikeEstimate = nextElevations ? gradeAwareHikeSeconds({
                distance: nextSummary.distanceMeters,
                ascent: nextElevations.ascent,
                descent: nextElevations.descent,
                bins: nextElevations.slopeBins,
              }) : null;
              const committedTargets = coordinateTargets(committed);
              const committedAnchor = committedTargets.start || committedTargets.center;
              setTrackTimezoneByLongitude(committedAnchor?.lon, committedAnchor?.lat);
              renderInfo(committed, nextSummary, nextElevations, nextHikeEstimate);
              splitData = null;
              const nextSplitPreview = {
                count: splitCount(nextSummary.distanceMeters, distanceStepMeters()),
                available: nextSummary.points > 0 && nextSummary.start !== null && nextSummary.end !== null,
              };
              if (editorContext?.liveState) {
                Object.assign(editorContext.liveState, {
                  gpx: committed,
                  routeModel: nextModel,
                  summary: nextSummary,
                  elevations: nextElevations,
                  hikeEstimate: nextHikeEstimate,
                  splitPreview: nextSplitPreview,
                });
              }
              splitController.render(nextSummary, { reset: true, ...nextSplitPreview });
              trackViewController?.syncSource(committed, nextModel);
              updatePhotoAttachments?.(committed);
              syncHostTitleMeta(nextSummary, nextElevations);
              clearActiveHighlight();
              activeTrackLayer?.destroy?.();
              waypointController.destroy();
              const newTracks = trackLayer.draw(ctx.map, committed, nextModel);
              activeTrackLayer = newTracks;
              const wpBounds = waypointController.draw(
                ctx.map, committed, newTracks.segments, newTracks.navigationMarks, nextModel, newTracks.annotationCount,
              );
              newTracks.bounds.extend(wpBounds);
              newTracks.refreshDistanceMarks();
              waypointController.createControl(ctx.map);
              waypointController.setEditingSuspended?.(false);
              waypointController.refreshMapMarks();
              newTracks.setAnnotationMarkersVisible(waypointController.visible());
              measurementController?.updateData?.({ gpx: committed, segments: newTracks.segments });
              overlayExport?.updateData?.({
                gpx: committed,
                summary: nextSummary,
                elevations: nextElevations,
                routeModel: nextModel,
              });
              if (trackColorControl) {
                trackColorControl.setTracks?.(newTracks);
              } else if (!committed.network && newTracks.segments.length > 0) {
                trackColorControl = createTrackColorControl({
                  L,
                  map: ctx.map,
                  el,
                  t,
                  tracks: newTracks,
                  initialMode: savedTrackColor(params),
                  showToast,
                  onChange: () => {
                    syncPreferences();
                    sync3DTracks();
                  },
                });
                trackColorControl.mount();
              }
              savedColorModeBeforeEdit = null;
              mapViewController?.setRoute(newTracks.bounds);
              routeUpdated = Boolean(newTracks.bounds?.isValid());
            } else {
              currentEditedGpx = ctx.gpx;
              if (savedColorModeBeforeEdit) {
                activeTrackLayer?.setColorMode?.(savedColorModeBeforeEdit);
                savedColorModeBeforeEdit = null;
              }
              activeTrackLayer?.updateDistancePaths?.(ctx.gpx);
              activeTrackLayer?.setBaseVisible?.(true);
              activeTrackLayer?.setAnnotationMarkersVisible?.(waypointController.visible());
              waypointController?.setEditingSuspended?.(false);
            }
            const profileBox = document.getElementById('profile');
            if (profileBox) profileBox.textContent = '';
            activeScrub?.destroy?.();
            activeScrub = null;
            activeProfile?.destroy?.();
            activeProfile = null;
            if (ctx.elevations) {
              if (profileBox) profileBox.hidden = false;
              document.body.classList.add('with-profile');
              activeProfile = profileController.render(ctx.gpx, ctx.elevations);
              activeScrub = profileController.attach(ctx.map, activeProfile);
            } else {
              activeProfile = null;
              if (profileBox) profileBox.hidden = true;
              document.body.classList.remove('with-profile');
            }
            if (routeUpdated) {
              mapViewController?.fit({ animate: true });
            }
            mapViewController?.refreshControls({ refitHome: routeUpdated, revealFocus: false });
          },
          onLayoutChange: () => mapViewController?.refreshControls({ refitHome: false, revealFocus: false }),
          showToast,
        });
      } catch (err) {
        editorLoadPromise = null;
        throw err;
      }
    })();
  }
  await editorLoadPromise;
}

async function openTrackEditor({ initialTool = 'crop', initialSubMode = null, cropRange = null } = {}) {
  clearComparisonTrack({ silent: true });
  const source = currentEditedGpx;
  if (!source || source.network || isEditorBusy(viewMode) || editorStore?.isActive()) return;
  exit3DView({ syncCamera: true });
  const entering = beginEnterEditor(viewMode);
  if (!entering) return;
  viewMode = entering.state;
  const { session } = entering;
  let committed = false;
  try {
    await ensureEditorLoaded();
    if (!editorShell || !editorOverlay || editorStore?.isActive()) return;
    if (measurementController?.active()) measurementController.stop();
    trackViewController?.reset();
    activeScrub?.clearRange?.();
    activeScrub?.unpin?.();
    activeProfile?.clearSplitFocus?.();
    clearActiveHighlight();
    toolboxController?.close();
    layerSwitch?.close();
    savedColorModeBeforeEdit = trackColorControl?.mode() || null;
    if (savedColorModeBeforeEdit && savedColorModeBeforeEdit !== 'single') {
      activeTrackLayer?.setColorMode?.('single');
    }
    activeTrackLayer?.setBaseVisible?.(false);
    activeTrackLayer?.setAnnotationMarkersVisible?.(false);
    waypointController?.setEditingSuspended?.(true);
    editorOverlay.setWaypointsVisible(waypointController?.visible?.() ?? true);
    const nextMode = commitEnterEditor(viewMode, session);
    if (!nextMode) return;
    viewMode = nextMode;
    committed = true;
    editorShell.open({ parsed: source, initialTool, initialSubMode, cropRange });
    requestAnimationFrame(() => {
      mapViewController?.refreshControls({ refitHome: true, revealFocus: false });
    });
  } finally {
    if (!committed) {
      viewMode = abortEnterEditor(viewMode, session);
    }
  }
}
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
  commandPalette: () => commandPalette,
  editor: () => ({
    isActive: () => Boolean(editorStore?.isActive()),
    undo: () => editorStore?.undo(),
    redo: () => editorStore?.redo(),
    save: () => editorShell?.triggerSave(),
    selectToolByIndex: (index) => editorShell?.selectToolByIndex?.(index),
    toggleDrawer: () => editorShell?.toggleDrawer?.(),
  }),
  fit: () => {
    const ctrl3d = active3D();
    if (ctrl3d && activeTrackLayer?.bounds?.isValid?.()) {
      ctrl3d.fitBounds?.(activeTrackLayer.bounds, { animate: true });
      return;
    }
    mapViewController?.fit({ animate: true });
  },
  toggleChrome,
  toggle3d: () => {
    if (editorStore?.isActive()) return;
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

async function parseTrackBytes(bytes) {
  if (isFit(bytes)) {
    return parseFit(bytes);
  }
  const text = new TextDecoder().decode(bytes);
  const trimmed = text.replace(/^\uFEFF/, '').trimStart();
  if (trimmed.startsWith('{')) {
    const { parseGeoJson } = await import('./geojson.js');
    return parseGeoJson(text);
  }
  const doc = parseXml(text);
  const rootName = doc.documentElement?.localName;
  if (rootName === 'kml') return parseKmlDocument(doc);
  if (rootName === 'gpx') return parseGpxDocument(doc);
  if (rootName === 'TrainingCenterDatabase') {
    const { parseTcxDocument } = await import('./tcx.js');
    return parseTcxDocument(doc);
  }
  throw new KmlError(t('error.notTrack'));
}

async function main() {
  const started = performance.now();
  initTheme(params);
  initUnitSystem(params);
  applyPageLanguage();
  if (!src) {
    showError(t('error.noFile'));
    return;
  }
  let bytes;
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
  let gpx;
  let routeModel;
  let summary;
  try {
    gpx = await parseTrackBytes(bytes);
    routeModel = createRouteModel(gpx);
    summary = summarize(gpx, routeModel);
    const hasWaypointPhotos = (gpx.waypoints || []).some((wpt) => photosOf(wpt).length > 0);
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
    if (e instanceof FitError) {
      const key = {
        notFit: 'error.notFit',
        truncated: 'error.fitTruncated',
        crc: 'error.fitCrc',
        corrupt: 'error.fitCorrupt',
        noGps: 'error.fitNoGps',
        workoutNoGps: 'error.fitWorkoutNoGps',
        unsupported: 'error.fitUnsupported',
      }[e.code] || 'error.fitCorrupt';
      showError(t(key));
      return;
    }
    const known = e instanceof GpxError || e instanceof KmlError
      || e?.name === 'TcxError' || e?.name === 'GeoJsonError';
    showError(known ? e.message : t('error.unexpected', { detail: e.message }));
    return;
  }
  const initialTargets = coordinateTargets(gpx);
  const initialAnchor = initialTargets.start || initialTargets.center;
  setTrackTimezoneByLongitude(initialAnchor?.lon, initialAnchor?.lat);
  // Worked out once: the summary box and the profile read the same numbers, and neither recomputes on a
  // language switch.
  const elevations = summary.elevation ? profileController.read(gpx, routeModel) : null;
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
      splitData = analyseSplits(liveState.gpx, liveState.summary, liveState.routeModel, distanceStepMeters());
      timing.splitFirstOpenMs = performance.now() - splitStarted;
    }
    return splitData;
  };
  renderInfo(gpx, summary, elevations, hikeEstimate);
  splitController.render(summary, { reset: true, ...splitPreview });
  // Drawn before the map: the fit below needs to know whether the panel is there, and the panel's own height
  // is fixed in CSS, so the map never has to be told its size changed.
  const profile = elevations ? profileController.render(gpx, elevations) : null;
  activeProfile = profile;
  timing.prepareMs = performance.now() - started;
  const vectorRenderer = L.svg({ padding: 1 });
  const map = L.map('map', {
    keyboard: false,
    worldCopyJump: false,
    renderer: vectorRenderer,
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
  mapViewController = createMapView({ map, isChromeHidden: uiFeedback.isHidden });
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
    waypointController.relabel();
    trackViewController?.relabel?.();
    repaintLocalized();
    renderCompareBanner();
    activeProfile?.refreshUnits?.();
    activeTrackLayer?.refreshDistanceMarks();
    if (activeScrub?.point()) activeScrub.refresh();
    const open = waypointController.openStop();
    if (open) {
      open.marker.closePopup();
      open.marker.openPopup();
    }
    overlayExport?.relabel();
    editorShell?.refresh?.();
    active3D()?.refreshScale?.();
    requestAnimationFrame(() => mapViewController.refreshControls());
  }
  const tracks = trackLayer.draw(map, gpx, routeModel);
  activeTrackLayer = tracks;
  const waypointBounds = waypointController.draw(
    map, gpx, tracks.segments, tracks.navigationMarks, routeModel, tracks.annotationCount,
  );
  tracks.bounds.extend(waypointBounds);
  const bounds = tracks.bounds;
  mapViewController.setRoute(bounds);
  tracks.setAnnotationMarkersVisible(waypointController.visible());
  let overlayInstance = null;
  let overlayPromise = null;
  let overlayConfig = { gpx, summary, elevations, routeModel };
  let overlayMountNode = null;
  let overlayPanelHandle = null;
  const pickExportChoice = (param, key, choices, fallback) => {
    const raw = params.get(param) || readStored(key);
    return choices.includes(raw) ? raw : fallback;
  };
  const fallbackOverlaySettings = () => ({
    size: pickExportChoice('exportSize', 'exportSize', ['1:1', '9:16', '4:3'], '4:3'),
    ink: pickExportChoice('exportInk', 'exportInk', ['black', 'white', 'swiss'], 'black'),
    scrim: pickExportChoice('exportScrim', 'exportScrim', ['none', 'soft'], 'none'),
    content: pickExportChoice('exportContent', 'exportContent', ['full', 'track'], 'full'),
    profile: pickExportChoice('exportProfile', 'exportProfile', ['ele', 'off'], 'off'),
    format: pickExportChoice('exportFormat', 'exportFormat', ['png', 'svg'], 'png'),
    side: pickExportChoice('exportSide', 'exportSide', ['right', 'left'], 'right'),
  });
  const ensureOverlayExport = () => {
    if (overlayInstance) return Promise.resolve(overlayInstance);
    if (!overlayPromise) {
      overlayPromise = import('./overlay-export.js').then(({ createOverlayExport }) => {
        overlayInstance = createOverlayExport({
          el,
          t,
          post,
          showToast,
          params,
          gpx: overlayConfig.gpx,
          summary: overlayConfig.summary,
          elevations: overlayConfig.elevations,
          routeModel: overlayConfig.routeModel,
          fileName,
          onSettingsChange: syncPreferences,
          waitOverlayClipboard: hostBridge.waitOverlayClipboard,
        });
        if (overlayMountNode) {
          overlayPanelHandle = overlayInstance.mount(overlayMountNode);
        }
        return overlayInstance;
      }).catch((err) => {
        overlayPromise = null;
        throw err;
      });
    }
    return overlayPromise;
  };
  overlayExport = {
    available: () => Boolean(overlayConfig.routeModel?.lines?.length > 0),
    settings: () => (overlayInstance ? overlayInstance.settings() : fallbackOverlaySettings()),
    save: () => ensureOverlayExport().then((exp) => exp.save()),
    build: (options) => ensureOverlayExport().then((exp) => exp.build(options)),
    mount(node) {
      overlayMountNode = node;
      if (overlayInstance) {
        overlayPanelHandle = overlayInstance.mount(node);
      } else {
        void ensureOverlayExport();
      }
      return {
        focus: () => {
          if (overlayPanelHandle) overlayPanelHandle.focus();
          else void ensureOverlayExport().then(() => overlayPanelHandle?.focus());
        },
        relabel: () => overlayPanelHandle?.relabel(),
      };
    },
    focus: () => overlayPanelHandle?.focus(),
    relabel: () => overlayInstance?.relabel(),
    updateData(next = {}) {
      overlayConfig = { ...overlayConfig, ...next };
      overlayInstance?.updateData(next);
    },
  };
  const measurement = createMeasurement({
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
  if (!gpx.network && tracks.segments.length > 0) {
    trackColorControl = createTrackColorControl({
      L,
      map,
      el,
      t,
      tracks,
      initialMode: savedTrackColor(params),
      showToast,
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
    setActiveScrub: (next) => { activeScrub = next; },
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
    },
    onTrackViewChanged: ({ bounds: nextBounds, fit }) => {
      if (comparisonTracks.length > 0) {
        activeTrackLayer?.setComparisonTracks?.(comparisonTracks);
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
  let pendingCoordinateMove = null;
  toolboxController = createToolbox({
    L,
    map,
    el,
    t,
    formatDistance,
    measurement,
    copyText,
    showToast,
    coordinatePoints: () => coordinateTargets(liveState.gpx),
    focusCoordinate: (point) => {
      const latlng = [point.lat, point.lon];
      if (pendingCoordinateMove) {
        map.off('moveend', pendingCoordinateMove);
        pendingCoordinateMove = null;
      }
      map.stop();
      const targetZoom = Math.max(map.getZoom(), 14);
      const curCenter = map.getCenter();
      if (Math.abs(curCenter.lat - point.lat) < 1e-6 && Math.abs(curCenter.lng - point.lon) < 1e-6
        && map.getZoom() === targetZoom) {
        mapViewController.focusSelection(latlng, { animate: true });
        return;
      }
      pendingCoordinateMove = () => {
        pendingCoordinateMove = null;
        mapViewController.focusSelection(latlng, { animate: true });
      };
      map.once('moveend', pendingCoordinateMove);
      map.setView(latlng, targetZoom, { animate: true });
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
    attachmentItems: photoAttachments,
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
    unitSystem: getUnitSystem,
    onToggleUnitSystem: () => {
      const next = isImperial() ? 'metric' : 'imperial';
      setUnitSystem(next);
      applyUnitSystemChange();
      showToast(t('units.switched', { mode: t(`units.${next}`) }), 2500);
    },
    editAvailable: () => Boolean(liveState.gpx && !liveState.gpx.network),
    onEdit: () => openTrackEditor({ initialTool: 'crop' }),
    compareAvailable: () => Boolean(liveState.gpx && !editorStore?.isActive()),
    compareCount: () => comparisonTracks.length,
    compareLabel: () => comparisonTracks[0]?.name || '',
    onCompareTrack: () => { void pickComparisonTrack(); },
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
  const compassCtrl = createCompassControl({
    L,
    map,
    el,
    t,
    onReset: () => active3D()?.resetNorth?.(),
  });
  let regionalSuggestDone = false;
  let regionalSuggestSuppressed = false;
  const warnTiandituTemporarily = () => {
    regionalSuggestSuppressed = true;
    if (tiandituTransientShown) return;
    tiandituTransientShown = true;
    showToast(t('layer.tiandituUnavailable'), 5000);
  };
  const rejectTiandituKey = () => {
    if (tiandituRejectedShown) return;
    tiandituRejectedShown = true;
    runtimeTiandituKey = '';
    layerSwitch?.keyRejected();
    showToast(t('layer.tiandituRejected'), 5000);
  };
  // The user's own sources must be registered before the switcher builds its provider list. The host file wins;
  // ordinary browser runs keep using localStorage.
  const initialCustomSources = loadCustomProviders(undefined, runtimeConfig.customSources);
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
      if (is3DActive(viewMode)) sync3DBaseLayer();
      else mapAttrib2D?.reveal();
    },
    tiandituDirectKey: initialDirectTiandituKey,
    onTiandituDirectError: () => queueMicrotask(warnTiandituTemporarily),
    onCustomError: () => showToast(t('layer.customError'), 5000),
    onOpen: () => {
      toolboxController?.close();
      waypointController.closeOverview(false);
    },
    onCustomSave: persistCustomSources,
    customSources: initialCustomSources,
    onConfigureTianditu: () => {
      if (hasQuickLookHost) post(`tianditu-key\tconfigure\t${getLang()}`);
      else showToast(t('layer.tiandituHostOnly'), 5000);
    },
    onRemoveTianditu: () => {
      if (hasQuickLookHost) post(`tianditu-key\tremove\t${getLang()}`);
    },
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
    showToast,
    onFirstTileLoad: () => maybeSuggestRegionalPreset(),
    onTileErrorAlert: () => { regionalSuggestSuppressed = true; },
    getRegionalSuggestion: () => resolveRegionalSuggestion(),
  }); // after the view is set: the grid needs the map bounds
  layerSwitch = switcher;

  function build3DLayerSpec() {
    const spec = switcher.getLayerSpec();
    const styles = getComputedStyle(document.documentElement);
    const noMapBg = styles.getPropertyValue('--no-map-bg').trim() || '#181a1f';
    const isDark = styles.colorScheme === 'dark';
    return { ...spec, noMapBg, isDark };
  }

  function stripHtml(raw) {
    if (!raw || typeof raw !== 'string') return '';
    return raw.replace(/<[^>]*>/g, '').replace(/&copy;/gi, '\u00a9').replace(/&mdash;/gi, '\u2014').replace(/\s+/g, ' ').trim();
  }

  function describe3DBaseLayer(spec) {
    if (!spec || spec.key === 'none' || !spec.provider) {
      return {
        shortName: t('layer.none'),
        fullAttrib: `${t('layer.none')} \u00b7 MapLibre GL \u00b7 AWS Terrarium DEM`,
      };
    }
    const provider = spec.provider;
    const shortName = provider.label
      ? t(provider.label)
      : (provider.custom ? t('layer.custom') : spec.key);
    const rawAttrib = provider.custom
      ? (provider.custom.attribution || '')
      : (provider.options?.attribution || provider.layers?.[0]?.options?.attribution || '');
    const overlayAttribs = (spec.overlays || [])
      .map((o) => stripHtml(o.options?.attribution || ''))
      .filter(Boolean);
    const parts = ['MapLibre GL', stripHtml(rawAttrib), ...overlayAttribs, 'AWS Terrarium DEM'].filter(Boolean);
    return {
      shortName,
      fullAttrib: parts.join(' \u00b7 '),
    };
  }

  function ensure3DHudLeft() {
    if (map3dHudLeft) return map3dHudLeft;
    const wrap = el('div', 'map3d-hud-left');
    wrap.hidden = true;

    const scaleBox = el('div', 'map3d-scale leaflet-control-scale');
    const scaleLine = el('div', 'map3d-scale-line leaflet-control-scale-line');
    const scaleRatio = el('span', 'swiss-scale-ratio');
    scaleRatio.setAttribute('aria-hidden', 'true');
    scaleRatio.hidden = true;
    scaleBox.append(scaleLine, scaleRatio);

    wrap.append(scaleBox);
    document.body.append(wrap);

    map3dHudLeft = {
      node: wrap,
      updateScale(metrics) {
        if (!metrics || !metrics.label || !metrics.widthPx) {
          scaleBox.hidden = true;
          return;
        }
        scaleBox.hidden = false;
        scaleLine.style.width = `${metrics.widthPx}px`;
        scaleLine.textContent = metrics.label;
        scaleRatio.textContent = metrics.ratioText || '';
        scaleRatio.hidden = !metrics.ratioText;
      },
    };
    return map3dHudLeft;
  }

  function ensure3DAttrib() {
    if (map3dAttrib) return map3dAttrib;
    const pill = el('div', 'map3d-attrib');
    pill.hidden = true;
    const text = el('span', 'map3d-attrib-text');
    document.body.append(pill);
    const collapsible = createCollapsibleAttribution({
      pill,
      contentNode: text,
      el,
      t,
      mode: '3d',
    });
    const update = () => {
      const info = describe3DBaseLayer(switcher.getLayerSpec());
      text.textContent = `${info.shortName} \u00b7 ${t('map3d.terrainTag')}`;
      text.title = info.fullAttrib;
    };
    map3dAttrib = {
      node: pill,
      update,
      reveal: () => collapsible.reveal(),
      relabel() {
        update();
        collapsible.relabel();
      },
      destroy() {
        collapsible.destroy();
        pill.remove();
      },
    };
    update();
    return map3dAttrib;
  }

  function sync3DBaseLayer() {
    const ctrl3d = active3D();
    if (!ctrl3d) return;
    ctrl3d.updateBaseLayer(build3DLayerSpec());
    map3dAttrib?.update();
    map3dAttrib?.reveal();
  }

  sync3DTracks = () => {
    const ctrl3d = active3D();
    if (!ctrl3d) return;
    const drawOptions = trackViewController?.getDrawOptions?.() || {};
    ctrl3d.updateTracks(liveState.gpx, {
      theme: getTheme(),
      colorMode: trackColorControl?.activeMode?.() || 'single',
      trackColorStartIndex: drawOptions.trackColorStartIndex || 0,
      referenceTracks: [...(drawOptions.referenceTracks || []), ...comparisonRefEntries()],
    });
  };

  open3DWaypointCard = (point, { focus = true } = {}) => {
    const ctrl3d = active3D();
    if (!ctrl3d || !point) return;
    const closePopup = () => active3D()?.closePopup?.();
    const photos = photosOf(point);
    let card;
    if (photos.length > 0) {
      const photoStops = waypointController.photoStops();
      const at = photoStops.findIndex((stop) => stop.point === point);
      const step3DPhoto = (delta) => {
        if (photoStops.length < 2) return;
        const base = at >= 0 ? at : 0;
        const neighbour = photoStops[(base + delta + photoStops.length) % photoStops.length];
        if (!neighbour) return;
        const stopIdx = waypointController.stops().indexOf(neighbour);
        if (stopIdx >= 0) waypointController.focus(stopIdx);
        open3DWaypointCard(neighbour.point, { focus: true });
      };
      card = photoPreview(photos, point, closePopup, {
        onPrev: photoStops.length > 1 ? () => step3DPhoto(-1) : null,
        onNext: photoStops.length > 1 ? () => step3DPhoto(1) : null,
        position: at >= 0 ? at + 1 : 0,
        total: photoStops.length,
      });
    } else {
      card = renderPointPopup(point, point.name || t('label.waypoint'), el, closePopup);
    }
    ctrl3d.showWaypointPopup(point.lat, point.lon, card, { focus });
  };

  let map3dFadeTimer = 0;
  let map3dClosingController = null;

  function clear3DFadeTimer() {
    if (map3dFadeTimer) {
      clearTimeout(map3dFadeTimer);
      map3dFadeTimer = 0;
    }
    if (map3dClosingController) {
      map3dClosingController.destroy?.();
      map3dClosingController = null;
    }
  }

  function is3DMotionReduced() {
    if (document.documentElement.classList.contains('is-window-resizing')) return true;
    return typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  exit3DView = ({ syncCamera = true, animate = syncCamera } = {}) => {
    clear3DFadeTimer();
    const container3d = document.getElementById('map-3d');
    const exited = exit3D(viewMode);
    viewMode = exited.state;
    if (!exited.exited) {
      if (container3d) {
        container3d.classList.remove('is-fading');
        container3d.hidden = true;
      }
      document.body.classList.remove('is-3d');
      map3dControl?.setActive(false);
      return;
    }
    const ctrl = exited.controller;
    const cam = syncCamera ? ctrl?.getCamera?.() : null;
    if (map3dHudLeft) map3dHudLeft.node.hidden = true;
    if (map3dAttrib) map3dAttrib.node.hidden = true;
    compassCtrl.setVisible(false);
    document.body.classList.remove('is-3d');
    map3dControl?.setActive(false);
    map.invalidateSize({ animate: false });
    if (cam && Number.isFinite(cam.center?.lat) && Number.isFinite(cam.center?.lng)) {
      map.setView([cam.center.lat, cam.center.lng], cam.zoom, { animate: false });
    }
    if (animate && container3d && !container3d.hidden && !is3DMotionReduced()) {
      map3dClosingController = ctrl;
      container3d.classList.add('is-fading');
      map3dFadeTimer = setTimeout(() => {
        map3dFadeTimer = 0;
        if (map3dClosingController === ctrl) map3dClosingController = null;
        ctrl?.destroy?.();
        container3d.hidden = true;
        container3d.classList.remove('is-fading');
      }, 140);
      return;
    }
    ctrl?.destroy?.();
    if (container3d) {
      container3d.classList.remove('is-fading');
      container3d.hidden = true;
    }
  };

  async function enter3DView() {
    if (editorStore?.isActive?.()) return;
    const entering = beginEnter3D(viewMode);
    if (!entering) return;
    const container3d = document.getElementById('map-3d');
    if (!container3d) return;
    clear3DFadeTimer();
    viewMode = entering.state;
    const { session } = entering;
    map3dControl?.setLoading(true);
    let pendingController = null;
    const isStale = () => !is3DSessionPending(viewMode, session) || Boolean(editorStore?.isActive?.());
    try {
      toolboxController?.close();
      layerSwitch?.close();
      waypointController.closeOverview(false);
      if (measurement.active()) measurement.stop();

      if (!map3dModulePromise) {
        map3dModulePromise = import('./map-3d.js').catch((err) => {
          map3dModulePromise = null;
          throw err;
        });
      }
      const mod = await map3dModulePromise;
      if (isStale()) return;

      const controller = mod.createMap3D();
      pendingController = controller;
      const center = map.getCenter();
      const zoom = map.getZoom();

      const animateIn = !is3DMotionReduced();
      container3d.classList.add('is-fading');
      container3d.hidden = false;
      const hudLeft = ensure3DHudLeft();
      const attrib3d = ensure3DAttrib();
      attrib3d.update();
      const drawOptions = trackViewController?.getDrawOptions?.() || {};
      let revealed3d = false;
      let reveal3dFallback = 0;
      const reveal3D = () => {
        if (revealed3d) return;
        revealed3d = true;
        if (reveal3dFallback) {
          clearTimeout(reveal3dFallback);
          reveal3dFallback = 0;
        }
        if (!is3DSessionActive(viewMode, session)) return;
        hudLeft.node.hidden = false;
        attrib3d.node.hidden = false;
        attrib3d.reveal();
        compassCtrl.setVisible(true);
        if (animateIn) {
          requestAnimationFrame(() => {
            if (!is3DSessionActive(viewMode, session)) return;
            container3d.classList.remove('is-fading');
          });
          map3dFadeTimer = setTimeout(() => {
            map3dFadeTimer = 0;
            if (is3DSessionActive(viewMode, session)) {
              document.body.classList.add('is-3d');
            }
          }, 160);
        } else {
          container3d.classList.remove('is-fading');
          document.body.classList.add('is-3d');
        }
      };
      await controller.mount(container3d, {
        center: { lat: center.lat, lng: center.lng },
        zoom,
        gpx: liveState.gpx,
        layerSpec: build3DLayerSpec(),
        theme: getTheme(),
        colorMode: trackColorControl?.activeMode?.() || 'single',
        trackColorStartIndex: drawOptions.trackColorStartIndex || 0,
        referenceTracks: [...(drawOptions.referenceTracks || []), ...comparisonRefEntries()],
        exaggeration: 1.0,
        waypointsVisible: waypointController.visible(),
        onWaypointClick: (hit) => {
          if (hit.kind === 'start' || hit.kind === 'end') {
            open3DWaypointCard({
              lat: hit.lat,
              lon: hit.lon,
              ele: hit.ele,
              time: hit.time,
              name: t(hit.kind === 'start' ? 'label.start' : 'label.end'),
            }, { focus: true });
            return;
          }
          const wpt = liveState.gpx?.waypoints?.[hit.index];
          if (wpt) {
            const stopIdx = waypointController.stops().findIndex((stop) => stop.point === wpt);
            if (stopIdx >= 0) waypointController.focus(stopIdx);
            open3DWaypointCard(wpt, { focus: true });
          }
        },
        onScaleChange: (metrics) => hudLeft.updateScale(metrics),
        onCompassChange: (state) => compassCtrl.update(state),
        onFirstFrame: reveal3D,
      });
      const committed = !editorStore?.isActive?.()
        ? commitEnter3D(viewMode, session, controller)
        : { ok: false, state: viewMode };
      if (!committed.ok) {
        controller.destroy();
        pendingController = null;
        if (!is3DBusy(viewMode)) {
          container3d.classList.remove('is-fading');
          container3d.hidden = true;
          document.body.classList.remove('is-3d');
          map3dControl?.setActive(false);
        }
        return;
      }
      pendingController = null;
      viewMode = committed.state;
      map3dControl?.setActive(true);
      if (activeHighlightSegments) controller.setHighlightRange?.(activeHighlightSegments);
      reveal3dFallback = setTimeout(reveal3D, 650);
    } catch (err) {
      pendingController?.destroy?.();
      pendingController = null;
      const failed = failEnter3D(viewMode, session);
      viewMode = failed.state;
      if (failed.stale) return;
      container3d.classList.remove('is-fading');
      container3d.hidden = true;
      document.body.classList.remove('is-3d');
      map3dControl?.setActive(false);
      if (err?.name === 'WebGLUnsupportedError') {
        showToast(t('map3d.webglUnsupported'), 4500);
      } else {
        showToast(t('map3d.loadFailed'), 4000);
      }
    } finally {
      if (viewMode.mode !== 'entering-3d') {
        map3dControl?.setLoading(false);
      }
    }
  }

  toggle3DView = () => {
    if (is3DActive(viewMode)) exit3DView({ syncCamera: true });
    else void enter3DView();
  };

  map3dControl = createMap3DControl({
    L,
    map,
    el,
    t,
    onToggle: () => toggle3DView(),
  });
  const zoomContainer = map.zoomControl?.getContainer?.();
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
  mapViewController.observeControls();
  mapViewController.fit();
  tracks.refreshDistanceMarks();
  waypointController.refreshMapMarks();
  document.fonts?.ready.then(() => mapViewController.refreshControls());
  const scrub = profile ? profileController.attach(map, profile) : null;
  activeScrub = scrub;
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
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (mod && !event.altKey && !event.shiftKey && key === 'k') {
      event.preventDefault();
      if (!event.repeat) pressKey('ctrl+k');
      return;
    }
    if (commandPalette?.isOpen?.()) {
      if (event.key === 'Escape') {
        event.preventDefault();
        commandPalette.close();
      }
      return;
    }
    if (editorStore?.isActive()) {
      if (!textFieldOf(event.target) && editorShell?.handleKeyDown?.(event)) {
        return;
      }
      if (mod && key === 'z') {
        if (textFieldOf(event.target)) return;
        event.preventDefault();
        if (event.shiftKey) editorStore.redo();
        else editorStore.undo();
        return;
      }
      if (mod && key === 's') {
        event.preventDefault();
        editorShell?.triggerSave();
        return;
      }
      if (event.key === 'Escape') {
        if (layerSwitch?.isOpen?.()) {
          event.preventDefault();
          layerSwitch.close();
          return;
        }
        event.preventDefault();
        editorShell?.requestExit();
        return;
      }
    }
    onKeyDown(event);
  });
  installTextInputReporting(textFieldOf);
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
    compassCtrl.relabel();
    map3dControl?.relabel();
    mapAttrib2D?.relabel();
    map3dAttrib?.relabel();
    measurement.relabel();
    toolboxController.relabel();
    trackColorControl?.relabel();
    waypointController.relabel();
    repaintLocalized();
    renderCompareBanner();
    activeProfile?.refreshSplitFocus();
    activeTrackLayer?.refreshDistanceMarks();
    if (activeScrub?.point()) activeScrub.refresh();
    // Popup content is built on open, so the open one is closed and opened again to be typed in the new
    // language; the pin stays selected and the card lands where it already was.
    const open = waypointController.openStop();
    if (open) {
      open.marker.closePopup();
      open.marker.openPopup();
    }
    photoViewer.relabel();
    overlayExport?.relabel();
    // The switch labels grew or shrank with the language, so whether the corner still holds them is a new
    // question -- and the card may not have changed width at all, leaving the observer silent.
    requestAnimationFrame(() => mapViewController.refreshControls());
  });
  onThemeChange(() => {
    syncPreferences();
    toolboxController?.refreshTheme?.();
    activeTrackLayer?.refreshTheme?.();
    trackViewController?.refreshTheme?.();
    sync3DBaseLayer();
    sync3DTracks();
  });
  const api = createTestApi({
    gpx, summary, map, scrub, photoViewer, hikeEstimate, tracks, timing, loadSplitsData,
    localizedNodes, splitController, elevations, waypointController, switcher,
    getRuntimeTiandituKey: () => runtimeTiandituKey,
    setRuntimeTiandituKey: (key) => { runtimeTiandituKey = key; },
    clearTiandituFlags: () => {
      tiandituTransientShown = false;
      tiandituRejectedShown = false;
    },
    warnTiandituTemporarily, rejectTiandituKey, mapViewController, pressKey, overlayExport,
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
  function buildPaletteCommands() {
    const items = [];
    const editing = Boolean(editorStore?.isActive());

    if (editing && editorShell) {
      const group = t('palette.group.editor');
      const tools = editorShell.listTools?.() || [];
      for (const tool of tools) {
        items.push({
          id: `editor.tool.${tool.id}`,
          group,
          label: tool.label,
          keywords: `editor ${tool.id} ${tool.index + 1}`,
          shortcut: String(tool.index + 1),
          badge: tool.active ? t('palette.active') : '',
          active: tool.active,
          run: () => editorShell.selectToolByIndex?.(tool.index),
        });
      }
      items.push(
        {
          id: 'editor.drawer',
          group,
          label: t('editor.shortcut.drawer'),
          keywords: 'drawer sidebar collapse expand',
          shortcut: '[',
          run: () => editorShell.toggleDrawer?.(),
        },
        {
          id: 'editor.undo',
          group,
          label: t('editor.undo'),
          keywords: 'undo back',
          shortcut: 'Ctrl+Z',
          run: () => editorStore?.undo(),
        },
        {
          id: 'editor.redo',
          group,
          label: t('editor.redo'),
          keywords: 'redo',
          shortcut: 'Ctrl+Shift+Z',
          run: () => editorStore?.redo(),
        },
        {
          id: 'editor.save',
          group,
          label: t('editor.save'),
          keywords: 'save export gpx kml kmz',
          shortcut: 'Ctrl+S',
          run: () => editorShell?.triggerSave(),
        },
      );
    } else {
      const group = t('palette.group.actions');
      items.push(
        {
          id: 'action.fit',
          group,
          label: t('palette.action.fit'),
          keywords: 'fit center zoom reset view',
          shortcut: 'C',
          run: () => pressKey('c'),
        },
        {
          id: 'action.toggle3d',
          group,
          label: t('palette.action.toggle3d'),
          keywords: '3d terrain elevation maplibre',
          shortcut: '3',
          badge: is3DActive(viewMode) ? t('palette.active') : '',
          active: is3DActive(viewMode),
          run: () => { void toggle3DView(); },
        },
        {
          id: 'action.noMap',
          group,
          label: t('palette.action.noMap'),
          keywords: 'nomap grid offline blank',
          shortcut: 'X',
          badge: switcher.current() === 'none' ? t('palette.active') : '',
          active: switcher.current() === 'none',
          run: () => switcher.toggleNoMap(),
        },
        {
          id: 'action.colorMode',
          group,
          label: t('palette.action.colorMode'),
          keywords: 'color heatmap pace elevation heart rate',
          shortcut: 'L',
          run: () => trackColorControl?.cycle?.(),
        },
      );
      if (activeProfile) {
        items.push({
          id: 'action.profile',
          group,
          label: t('palette.action.profile'),
          keywords: 'profile elevation chart climb',
          shortcut: 'P',
          run: () => activeProfile?.toggleCollapsed?.(),
        });
      }
      if (waypointController.hasControl()) {
        items.push({
          id: 'action.waypoints',
          group,
          label: t('palette.action.waypoints'),
          keywords: 'waypoints pins markers toggle',
          shortcut: 'W',
          run: () => waypointController.toggle(),
        });
      }
      if (waypointController.hasOverview()) {
        items.push({
          id: 'action.waypointList',
          group,
          label: t('palette.action.waypointList'),
          keywords: 'waypoints list overview filter',
          run: () => waypointController.openOverview(),
        });
      }
      items.push(
        {
          id: 'action.measure',
          group,
          label: t('palette.action.measure'),
          keywords: 'measure ruler distance',
          shortcut: 'M',
          run: () => pressKey('m'),
        },
        {
          id: 'action.coordinates',
          group,
          label: t('palette.action.coordinates'),
          keywords: 'coordinates lat lon gps wgs84 gcj02',
          run: () => toolboxController?.openView?.('coordinate'),
        },
      );
      if (liveState.gpx && !liveState.gpx.network) {
        items.push({
          id: 'action.edit',
          group,
          label: t('palette.action.edit'),
          keywords: 'edit track crop split clean dem',
          run: () => { void openTrackEditor({ initialTool: 'crop' }); },
        });
      }
      items.push(
        {
          id: 'action.compare',
          group,
          label: t('palette.action.compare'),
          keywords: 'compare reference overlay track',
          run: () => { void pickComparisonTrack(); },
        },
        {
          id: 'action.export',
          group,
          label: t('palette.action.export'),
          keywords: 'export png overlay transparent',
          run: () => toolboxController?.openView?.('export'),
        },
        {
          id: 'action.attachments',
          group,
          label: t('palette.action.attachments'),
          keywords: 'attachments photos images export',
          run: () => toolboxController?.openView?.('attachments'),
        },
        {
          id: 'action.copySummary',
          group,
          label: t('palette.action.copySummary'),
          keywords: 'copy summary stats text',
          run: () => { void copySummaryText(trackSummaryText(liveState.gpx, liveState.summary, liveState.elevations, fileName)); },
        },
        {
          id: 'action.chrome',
          group,
          label: t('palette.action.chrome'),
          keywords: 'hide show ui chrome clean',
          shortcut: 'S',
          run: () => toggleChrome(),
        },
        {
          id: 'action.toggleUnits',
          group,
          label: t('palette.action.toggleUnits'),
          keywords: 'units metric imperial km mi ft',
          badge: t(isImperial() ? 'units.imperial' : 'units.metric'),
          run: () => {
            const next = isImperial() ? 'metric' : 'imperial';
            setUnitSystem(next);
            applyUnitSystemChange();
            showToast(t('units.switched', { mode: t(`units.${next}`) }), 2500);
          },
        },
        {
          id: 'action.toggleLang',
          group,
          label: t('palette.action.toggleLang'),
          keywords: 'language english chinese 中文 英文',
          badge: getLang() === 'zh' ? '中文' : 'EN',
          run: () => { setLang(getLang() === 'zh' ? 'en' : 'zh'); },
        },
      );
    }

    // Basemaps & overlays (available in both preview and editor)
    const layerGroup = t('palette.group.layers');
    const activeLayerKey = switcher.current();
    for (const entry of switcher.listProviders?.() || []) {
      const label = entry.provider.custom
        ? customEntryDisplayName(entry.provider.custom, t)
        : t(entry.provider.label);
      const isActive = entry.key === activeLayerKey;
      items.push({
        id: `layer.${entry.key}`,
        group: layerGroup,
        label,
        keywords: `map basemap layer ${entry.category} ${entry.key}`,
        badge: isActive ? t('palette.active') : '',
        active: isActive,
        run: () => switcher.select(entry.key, true),
      });
    }
    const activeOverlays = switcher.activeOverlays?.() || new Set();
    for (const overlay of MAP_OVERLAYS) {
      const isOn = activeOverlays.has(overlay.id);
      items.push({
        id: `overlay.${overlay.id}`,
        group: layerGroup,
        label: t(overlay.labelKey),
        keywords: `overlay trail ${overlay.id}`,
        badge: t(isOn ? 'palette.overlayOn' : 'palette.overlayOff'),
        active: isOn,
        run: () => switcher.toggleOverlay?.(overlay.id),
      });
    }

    // Themes
    const themeGroup = t('palette.group.themes');
    const currentTheme = getTheme();
    for (const mode of THEMES) {
      const isActive = mode === currentTheme;
      items.push({
        id: `theme.${mode}`,
        group: themeGroup,
        label: t(`theme.${mode}`),
        keywords: `theme appearance color ${mode}`,
        badge: isActive ? t('palette.active') : '',
        active: isActive,
        run: () => { setTheme(mode); },
      });
    }

    // Waypoints (preview only, cap at 50 for snappy scrolling)
    if (!editing) {
      const wptGroup = t('palette.group.waypoints');
      const stops = waypointController.stops?.() || [];
      for (let i = 0; i < stops.length && i < 50; i += 1) {
        const stop = stops[i];
        const name = stop.point?.name || `${t('label.waypoint')} #${i + 1}`;
        const distBadge = Number.isFinite(stop.along) ? formatDistance(stop.along) : '';
        items.push({
          id: `waypoint.${i}`,
          group: wptGroup,
          label: name,
          keywords: `waypoint pin ${stop.point?.description || ''}`,
          badge: distBadge,
          run: () => {
            if (!waypointController.visible()) waypointController.show();
            waypointController.select(i);
          },
        });
      }
    }

    return items;
  }

  commandPalette = createCommandPalette({
    el,
    t,
    onOpen: () => {
      switcher.close();
      toolboxController?.close?.();
      waypointController.closeOverview(false);
    },
    getCommands: buildPaletteCommands,
  });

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
    if (switcher.current() === 'none' || editorStore?.isActive()) return null;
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
    if (editorStore?.isActive?.()) {
      showToast(t('host.exitEditFirst'), 2500);
      return;
    }
    if (action === 'copySummary') {
      void copySummaryText(trackSummaryText(liveState.gpx, liveState.summary, liveState.elevations, fileName));
    } else if (action === 'openExport') {
      toolboxController?.openView?.('export');
    } else if (action === 'openAttachments') {
      toolboxController?.openView?.('attachments');
    }
  };
  let resizeMotionTimer = 0;
  let lastViewportWidth = window.innerWidth;
  let lastViewportHeight = window.innerHeight;
  function onWindowResizeMotionGuard(event) {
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
    document.documentElement.classList.add('is-window-resizing');
    layoutCompareBanner();
    if (resizeMotionTimer) clearTimeout(resizeMotionTimer);
    resizeMotionTimer = setTimeout(() => {
      resizeMotionTimer = 0;
      document.documentElement.classList.remove('is-window-resizing');
      layoutCompareBanner();
    }, 140);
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
  window.addEventListener('pagehide', () => {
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
    exit3DView({ syncCamera: false });
    map3dControl?.destroy?.();
    compassCtrl.destroy();
    mapAttrib2D?.destroy?.();
    map3dAttrib?.destroy?.();
    map3dHudLeft?.node?.remove?.();
    toolboxController?.destroy();
    commandPalette?.destroy?.();
    layerSwitch?.destroy();
    trackColorControl?.destroy();
    waypointController.destroy();
    photoViewer.destroy();
  }, { once: true });
  installViewerMessages(api, clipboardResult);
  document.body.classList.add('loaded');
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
    setTimeout(() => hostBridge.checkUpdate(false), 1200);
  }
}

main().catch((error) => showError(t('error.unexpected', { detail: error.message })));
