// Track viewer page: loads the file from ?src=, draws it with Leaflet and reports "ready\t<summary>" or
// "error:<text>" to the plugin (window.chrome.webview). Works in any browser through a local web server.
// FIT is recognised by its binary signature. GPX and KML are recognised by their root element, so a
// mis-named text track still opens.
import { summarize } from './track-summary.js';
import { createRouteModel } from './route-model.js';
import { ensureI18nDomain, getLang, isChinese, onLangChange, setLang, t, units } from './i18n.js';
import { ensureStylesheet } from './lazy-css.js';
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
  abortEnterEditor,
  beginEnterEditor,
  commitEnterEditor,
  createViewModeState,
  exitEditor,
  get3DController,
  is3DActive,
  isEditorBusy,
} from './view-mode.js';
import { create3DViewController } from './view-3d-controller.js';
import { getDiagnostics, recordDiagnostic } from './diagnostics.js';
import { createSummaryView, trackSummaryText } from './summary-view.js';
import { matchActivityPreset } from './activity-presets.js';
import { analyseSplits, splitCount } from './split-analysis.js';
import { createSplitsView } from './split-view.js';
import { createTrackLayer } from './track-layer.js';
import { createTrackViewController } from './track-view-controller.js';
import { createTrackColorControl, savedTrackColor } from './track-color-control.js';
import { createWaypointController } from './waypoint-controller.js';
import { createKeyboardController } from './keyboard-controller.js';
import { getSavedPlaybackMarkerStyle, savePlaybackMarkerStyle } from './playback-marker.js';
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
    const preset = matchActivityPreset(details.activityType);
    rows.push([t('info.activityType'), preset ? t(`activity.${preset}`) : String(details.activityType)]);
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
    parts.push(`\u25b2 ${formatElevation(elevations.ascent)}`);
  }
  post(`title-meta\t${parts.length > 0 ? encodeURIComponent(parts.join(' \u00b7 ')) : ''}`);
}

let primaryRecapTrack = null;
let singleTrackRecogTimer = null;

function readCloudShareOptIn() {
  try {
    const stored = window.localStorage?.getItem('trailviewer.recap.cloudShare.v1');
    if (stored === '1') return true;
    if (stored === '0') return false;
  } catch {
    // Ignore storage errors
  }
  return params.get('recapShare') === '1';
}

function writeCloudShareOptIn(enabled) {
  try {
    window.localStorage?.setItem('trailviewer.recap.cloudShare.v1', enabled ? '1' : '0');
  } catch {
    // Ignore storage errors
  }
  syncPreferences();
  toolboxController?.render?.();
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
  onRenamePrimary: async (rawInput, mode = 'match') => {
    if (!hostBridge.hasHost) return false;
    try {
      const currentFile = currentLiveState?.fileName || fileName;
      let newBaseName = rawInput;
      let cleanRouteName = rawInput;
      const [regionsMod, geocodeMod, cloudMod] = await Promise.all([
        import('./recap-regions.js'),
        import('./recap-geocode.js'),
        import('./recap-cloud.js'),
      ]);
      if (mode === 'guide') {
        const std = regionsMod.buildStandardTrackFileName(currentFile, rawInput, {
          dayKey: primaryRecapTrack?.dayKey || null,
          distanceMeters: primaryRecapTrack?.distanceMeters || currentLiveState?.summary?.distanceMeters || null,
        });
        if (!std.baseName) return false;
        newBaseName = std.baseName;
        cleanRouteName = rawInput.trim();
      } else {
        cleanRouteName = regionsMod.cleanTrackTitle(rawInput) || rawInput;
      }

      const results = await hostBridge.renameTracks([{ sourceId: 'primary', newBaseName }]);
      const hit = results?.[0];
      if (!hit) return false;
      if (hit.status === 'renamed' && hit.newName) {
        const nextBase = hit.newName.replace(/\.(gpx|kml|kmz|fit|tcx|geojson)$/i, '');
        if (currentLiveState) {
          currentLiveState.fileName = hit.newName;
          if (currentLiveState.gpx) currentLiveState.gpx.name = nextBase;
        }
        if (currentEditedGpx) currentEditedGpx.name = nextBase;
        renderInfo.setFileName(hit.newName, { updateTitle: true });
        document.title = nextBase;
        if (primaryRecapTrack && cleanRouteName.length >= 2) {
          geocodeMod.saveCustomName(primaryRecapTrack.fingerprint, cleanRouteName, primaryRecapTrack);
          if (!readCloudShareOptIn() && !cloudMod.hasPromptedCloudShare()) {
            renderInfo.showShareInvite({
              onEnable: () => {
                cloudMod.markCloudSharePrompted();
                writeCloudShareOptIn(true);
                void cloudMod.contributeRouteNameIfOptedIn(cleanRouteName, primaryRecapTrack, { forceOptIn: true });
                showToast(t('recap.cloudShareOnToast'), 3200);
              },
              onDismiss: () => {
                cloudMod.markCloudSharePrompted();
              },
            });
          }
        }
        showToast(t('route.renameSuccess', { name: hit.newName }), 3200);
        return true;
      }
      if (hit.status === 'exists') {
        showToast(t('route.renameExists', { name: hit.newName || newBaseName }), 3400);
        return false;
      }
      if (hit.status === 'unchanged') return true;
      showToast(t('route.renameError'), 3200);
      return false;
    } catch {
      showToast(t('route.renameError'), 3200);
      return false;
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
    if (!editorStore?.isActive()) waypointController.focus(index);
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
  isEditingSuspended: () => Boolean(editorStore?.isActive()),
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
  userDisabled3DFollow = false;
  let lastPlaybackStatus = 'idle';
  let realPlayback = null;
  let playbackPromise = null;
  let playbackDestroyed = false;
  const lastSample = prof.samples[prof.samples.length - 1];
  const totalDist = Number.isFinite(lastSample?.distanceMeters)
    ? lastSample.distanceMeters
    : (Number.isFinite(lastSample?.along) ? lastSample.along : 0);
  const idleState = () => ({
    status: 'idle',
    speed: 1,
    direction: 1,
    signedSpeed: 1,
    loop: false,
    follow: false,
    distanceMeters: 0,
    totalDistanceMeters: totalDist,
    canPlay: prof.samples.length >= 2 && totalDist > 0,
    followHolding: false,
  });
  const ensurePlayback = () => {
    if (realPlayback) return Promise.resolve(realPlayback);
    if (!playbackPromise) {
      playbackPromise = import('./playback-controller.js').then(({ createPlaybackController }) => {
        if (playbackDestroyed) return null;
        realPlayback = createPlaybackController({
          samples: prof.samples,
          onFrame: (frame) => {
            activeProfile?.setPlaybackFrame?.(frame);
            const in3D = Boolean(active3D());
            activeScrub?.showPlaybackAt?.(frame.distanceMeters, {
              lat: frame.lat,
              lon: frame.lon,
              ele: frame.ele,
              bearingDeg: frame.bearingDeg,
              speed: frame.speed,
              follow: frame.follow,
              active2D: !in3D,
              isPlaying: frame.status === 'playing',
              profileHidden: Boolean(activeProfile?.isCollapsed?.()),
            });
            if (in3D) {
              const pose = {
                lat: frame.lat,
                lon: frame.lon,
                camLat: frame.camLat,
                camLon: frame.camLon,
                bearing: frame.camBearingDeg,
                iconBearing: frame.bearingDeg,
                grade: frame.grade,
                speed: frame.speed,
                totalDistanceMeters: frame.totalDistanceMeters,
                follow: frame.follow,
                isPlaying: frame.status === 'playing',
                direction: frame.direction,
              };
              if (isWindowResizing) {
                pending3DPlaybackPose = pose;
              } else {
                pending3DPlaybackPose = null;
                set3DPlaybackPose(pose);
              }
            }
          },
          onStateChange: (state) => {
            const prevStatus = lastPlaybackStatus;
            lastPlaybackStatus = state.status;
            hostBridge.setPlaybackState(state.status !== 'idle');
            if (state.status === 'idle') {
              userDisabled3DFollow = false;
              activeProfile?.setPlaybackState?.({ ...state, followHolding: false });
              pending3DPlaybackPose = null;
              activeScrub?.clearPlayback?.();
              active3D()?.clearPlaybackPose?.();
              active3D()?.setHighlightPoint?.(null, null);
            } else {
              // Default follow ON when starting playback in 3D mode (unless user explicitly disabled it this session)
              if (prevStatus === 'idle' && state.status === 'playing' && active3D() && !userDisabled3DFollow && !state.follow) {
                realPlayback?.setFollow?.(true);
                return;
              }
              activeProfile?.setPlaybackState?.(state);
              activeScrub?.setPlaybackPlaying?.(state.status === 'playing');
              active3D()?.setPlaybackPlaying?.(state.status === 'playing');
            }
          },
        });
        return realPlayback;
      }).catch((err) => {
        playbackPromise = null;
        throw err;
      });
    }
    return playbackPromise;
  };
  const callPlayback = (fn) => {
    if (realPlayback) return fn(realPlayback);
    return ensurePlayback().then((ctrl) => (ctrl ? fn(ctrl) : undefined)).catch(() => {});
  };
  playbackController = {
    getState: () => (realPlayback ? realPlayback.getState() : idleState()),
    toggle: () => callPlayback((c) => c.toggle()),
    play: () => callPlayback((c) => c.play()),
    pause: () => { realPlayback?.pause(); },
    stop: () => { realPlayback?.stop(); },
    restart: () => callPlayback((c) => c.restart()),
    shuttleReverse: () => callPlayback((c) => c.shuttleReverse()),
    shuttleForward: () => callPlayback((c) => c.shuttleForward()),
    seek: (m) => callPlayback((c) => c.seek(m)),
    cycleSpeed: () => callPlayback((c) => c.cycleSpeed()),
    toggleLoop: () => callPlayback((c) => c.toggleLoop()),
    toggleFollow: () => (realPlayback ? realPlayback.toggleFollow() : (callPlayback((c) => c.toggleFollow()), false)),
    setFollow: (v) => { realPlayback?.setFollow(v); },
    destroy: () => {
      playbackDestroyed = true;
      realPlayback?.destroy();
    },
  };
  let resumeAfterScrub = false;
  let resumeAfterSlider = false;
  prof.setPlaybackHandlers?.({
    onToggle: () => playbackController?.toggle(),
    onPause: () => playbackController?.pause(),
    onRestart: () => playbackController?.restart(),
    onShuttleReverse: () => playbackController?.shuttleReverse(),
    onShuttleForward: () => playbackController?.shuttleForward(),
    onScrubStart: () => {
      resumeAfterSlider = playbackController?.getState().status === 'playing';
      if (resumeAfterSlider) playbackController?.pause();
    },
    onScrub: (ratio) => {
      const st = playbackController?.getState();
      if (!st || !(st.totalDistanceMeters > 0)) return;
      playbackController?.seek(st.totalDistanceMeters * ratio);
    },
    onScrubEnd: () => {
      if (resumeAfterSlider) {
        resumeAfterSlider = false;
        playbackController?.play();
      }
    },
    onCycleSpeed: () => playbackController?.cycleSpeed(),
    onToggleLoop: () => playbackController?.toggleLoop(),
    onToggleFollow: () => {
      const nextFollow = playbackController?.toggleFollow?.();
      if (active3D()) userDisabled3DFollow = !nextFollow;
    },
    onSelectMarkerStyle: (styleId) => {
      const safe = savePlaybackMarkerStyle(styleId);
      currentPlaybackMarker = safe;
      activeScrub?.setPlaybackMarkerStyle?.(safe);
      active3D()?.setPlaybackMarkerStyle?.(safe);
      syncPreferences();
    },
    onStop: () => playbackController?.stop(),
  });
  prof.setPlaybackState?.(playbackController.getState());
  scrub?.setUserCameraHandler?.(() => playbackController?.setFollow(false));
  scrub?.setPlaybackScrubHandlers?.({
    isActive: () => Boolean(playbackController && playbackController.getState().status !== 'idle'),
    onSeekStart: () => {
      resumeAfterScrub = playbackController?.getState().status === 'playing';
      if (resumeAfterScrub) playbackController?.pause();
    },
    onSeek: (meters) => playbackController?.seek(meters),
    onSeekEnd: () => {
      if (resumeAfterScrub) {
        resumeAfterScrub = false;
        playbackController?.play();
      }
    },
  });
  set3DUserInteractHandler(null);
  set3DFollowHoldHandler((holding) => {
    activeProfile?.setPlaybackState?.({ followHolding: Boolean(holding) });
  });
}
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
/** @type {Array<{ id: string, sourceId?: string | null, rawFileName?: string, name: string, color: string, parsed: any, summary: any, ascent: number | null }>} */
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
  const maxPts = comparisonTracks.length >= 8
    ? Math.max(120, Math.min(400, Math.floor(18000 / comparisonTracks.length)))
    : 1200;
  const simplifySeg = (pts) => {
    if (!Array.isArray(pts) || pts.length <= maxPts) return pts;
    const step = (pts.length - 1) / (maxPts - 1);
    const out = new Array(maxPts);
    for (let i = 0; i < maxPts - 1; i += 1) {
      out[i] = pts[Math.round(i * step)];
    }
    out[maxPts - 1] = pts[pts.length - 1];
    return out;
  };
  for (const item of comparisonTracks) {
    for (const trk of item.parsed?.tracks || []) {
      if (trk?.segments?.length) {
        entries.push({
          track: { ...trk, segments: trk.segments.map(simplifySeg) },
          color: item.color,
        });
      }
    }
    for (const route of item.parsed?.routes || []) {
      if (route?.points?.length >= 2) {
        entries.push({ track: { name: route.name, segments: [simplifySeg(route.points)] }, color: item.color });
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

const RECAP_MIN_OVERLAY_TRACKS = 2;
const RECAP_PROMO_DISMISSED_KEY = 'trailviewer.recap.promoDismissed.v1';
/** @type {{ isRecapStudioOpen: () => boolean, handleRecapEscape: () => boolean, refreshRecapStudio?: (opts?: { zh?: boolean }) => void } | null} */
let recapModuleRef = null;
/** @type {{ relabel: () => void, refreshVisibility: () => void } | null} */
let seasonalRecapCtrl = null;

function getSeasonalRecapInfo(now = new Date()) {
  const month = now.getMonth();
  const year = now.getFullYear();
  if (month === 11) return { active: true, year };
  if (month === 0) return { active: true, year: year - 1 };
  return { active: false, year };
}

function isSeasonalRecapDismissed(year) {
  try {
    return window.localStorage?.getItem(RECAP_PROMO_DISMISSED_KEY) === String(year);
  } catch {
    return false;
  }
}

function dismissSeasonalRecap(year) {
  try {
    window.localStorage?.setItem(RECAP_PROMO_DISMISSED_KEY, String(year));
  } catch {
    // Ignore storage errors
  }
}

async function triggerAnnualRecapFlow() {
  if (comparisonTracks.length >= RECAP_MIN_OVERLAY_TRACKS) {
    await openAnnualRecap();
    return;
  }
  const need = Math.max(1, RECAP_MIN_OVERLAY_TRACKS - comparisonTracks.length);
  const res = await pickComparisonTrack({ mode: 'recap', minNeed: need });
  if (comparisonTracks.length >= RECAP_MIN_OVERLAY_TRACKS) {
    if (!res?.openedRecap) await openAnnualRecap();
  } else if (res && !res.cancelled) {
    const stillNeed = Math.max(1, RECAP_MIN_OVERLAY_TRACKS - comparisonTracks.length);
    showToast(t('recap.pickMoreHint', { need: stillNeed }), 3600);
  }
}

function createSeasonalRecapControl(L, map) {
  const info = getSeasonalRecapInfo();
  if (!info.active || isSeasonalRecapDismissed(info.year)) {
    return { relabel() {}, refreshVisibility() {} };
  }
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

  const refreshVisibility = () => {
    if (!wrap) return;
    const hide = isSeasonalRecapDismissed(info.year) || comparisonTracks.length >= RECAP_MIN_OVERLAY_TRACKS;
    wrap.hidden = hide;
  };

  const Control = L.Control.extend({
    options: { position: 'topright' },
    onAdd() {
      wrap = el('div', 'leaflet-control recap-promo-switch');
      L.DomEvent.disableClickPropagation(wrap);
      L.DomEvent.disableScrollPropagation(wrap);
      mainBtn = el('button', 'recap-promo-btn');
      mainBtn.type = 'button';
      const star = el('span', 'recap-promo-star', '✦');
      star.setAttribute('aria-hidden', 'true');
      const yearEl = el('span', 'recap-promo-year', String(info.year));
      labelEl = el('span', 'recap-promo-label', t('recap.promoLabel'));
      mainBtn.append(star, yearEl, labelEl);
      mainBtn.addEventListener('click', () => { void triggerAnnualRecapFlow(); });

      closeBtn = el('button', 'recap-promo-close', '×');
      closeBtn.type = 'button';
      closeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        dismissSeasonalRecap(info.year);
        if (wrap) wrap.hidden = true;
        layoutCompareBanner();
      });

      wrap.append(mainBtn, closeBtn);
      updateLabels();
      refreshVisibility();
      return wrap;
    },
  });
  new Control().addTo(map);
  return { relabel: updateLabels, refreshVisibility };
}

async function openAnnualRecap() {
  try {
    const [mod] = await Promise.all([
      import('./recap-studio.js'),
      ensureI18nDomain('recap'),
    ]);
    recapModuleRef = mod;
    const primaryGpx = currentEditedGpx || currentLiveState?.gpx;
    const allTracks = [];
    if (primaryGpx) {
      allTracks.push({
        id: 'primary',
        sourceId: 'primary',
        rawFileName: currentLiveState?.fileName || fileName,
        name: primaryGpx.name || currentLiveState?.fileName || 'Track',
        parsed: primaryGpx,
        summary: currentLiveState?.summary || null,
        isPrimary: true,
      });
    }
    for (const item of comparisonTracks) {
      allTracks.push({
        id: item.id,
        sourceId: item.sourceId || null,
        rawFileName: item.rawFileName || item.name,
        name: item.name,
        parsed: item.parsed,
        summary: item.summary,
        isPrimary: false,
      });
    }
    await mod.openRecapStudio({
      tracks: allTracks,
      zh: isChinese(),
      t,
      post,
      showToast,
      copyText: hostBridge.copyText,
      awaitOverlayExport: hostBridge.awaitOverlayExport,
      syncTextInput: hostBridge.syncTextInput,
      onPreferenceChange: () => syncPreferences(),
      renameTracks: hostBridge.hasHost ? hostBridge.renameTracks : null,
      onTrackRenamed: (sourceId, newName) => {
        const nextBase = newName.replace(/\.(gpx|kml|kmz|fit|tcx|geojson)$/i, '');
        if (sourceId === 'primary') {
          if (currentLiveState) {
            currentLiveState.fileName = newName;
            if (currentLiveState.gpx) currentLiveState.gpx.name = nextBase;
          }
          if (currentEditedGpx) currentEditedGpx.name = nextBase;
          renderInfo.setRouteSuggestion(null);
          renderInfo.setFileName(newName, { updateTitle: true });
          document.title = nextBase;
          return;
        }
        const match = comparisonTracks.find((c) => c.sourceId === sourceId);
        if (match) {
          match.rawFileName = newName;
          match.name = nextBase;
          renderCompareBanner();
        }
      },
    });
  } catch (err) {
    showToast(t('recap.openFailed', { detail: err?.message || String(err) }), 4000);
  }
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
  if (comparisonTracks.length >= RECAP_MIN_OVERLAY_TRACKS) {
    const recapBtn = el('button', 'compare-banner-recap', `✦ ${t('recap.entry')}`);
    recapBtn.type = 'button';
    recapBtn.title = t('recap.entryTitle');
    recapBtn.setAttribute('aria-label', t('recap.entryTitle'));
    recapBtn.addEventListener('click', () => { void openAnnualRecap(); });
    head.append(swatches, titleEl, compactCountEl, sep, recapBtn, toggleBtn, clearAllBtn);
  } else {
    head.append(swatches, titleEl, compactCountEl, sep, toggleBtn, clearAllBtn);
  }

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
  seasonalRecapCtrl?.refreshVisibility?.();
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

function yieldToFrame() {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve());
    else setTimeout(resolve, 0);
  });
}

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

function formatCompareError(rawDetail) {
  const text = typeof rawDetail === 'string' ? rawDetail.trim() : '';
  if (!text) return t('compare.err.unknown');
  const largeMatch = /^code:file_too_large:(\d+)$/.exec(text);
  if (largeMatch) return t('compare.err.fileTooLarge', { limitMb: Number(largeMatch[1]) });
  if (text === 'code:unsupported_format') return t('compare.err.unsupportedFormat');
  if (text === 'code:file_not_found') return t('compare.err.fileNotFound');
  if (text === 'code:kmz_no_kml') return t('compare.err.kmzNoKml');
  if (text === 'code:no_supported_files' || text === 'no supported track files selected' || text === 'no valid track files') {
    return t('compare.err.noSupportedFiles');
  }
  if (text === 'code:read_failed') return t('compare.err.readFailed');
  if (text === 'selected compare tracks exceed size limit' || text === 'track file exceeds size limit') {
    return t('compare.err.sizeLimit');
  }
  if (text === 'import timed out') return t('compare.err.timedOut');
  if (text === 'decode failed') return t('compare.err.decodeFailed');
  if (text === 'unknown error') return t('compare.err.unknown');
  return text;
}

async function ingestComparisonEntry(entry) {
  const parsed = await parseTrackBytes(entry.bytes);
  const model = createRouteModel(parsed);
  const refSummary = summarize(parsed, model);
  const refAscent = refSummary.elevation ? (profileController.read(parsed, model)?.ascent ?? null) : null;
  const displayName = (entry.name || parsed.name || 'Reference').replace(/\.(gpx|kml|kmz|fit|tcx|geojson)$/i, '');
  const existingIdx = comparisonTracks.findIndex((item) => item.name === displayName);
  if (existingIdx >= 0) {
    comparisonTracks[existingIdx] = {
      ...comparisonTracks[existingIdx],
      sourceId: entry.sourceId || comparisonTracks[existingIdx].sourceId || null,
      rawFileName: entry.name || comparisonTracks[existingIdx].rawFileName || displayName,
      parsed,
      summary: refSummary,
      ascent: refAscent,
    };
  } else {
    comparisonTracks.push({
      id: `cmp-${++compareSequence}`,
      sourceId: entry.sourceId || null,
      rawFileName: entry.name || displayName,
      name: displayName,
      color: nextComparisonColor(),
      parsed,
      summary: refSummary,
      ascent: refAscent,
    });
  }
  return displayName;
}

function finalizeComparisonImport({ added, skipped, firstErrorDetail, lastName }) {
  if (added === 0) {
    if (skipped > 0) {
      const detail = firstErrorDetail || t('compare.err.unknown');
      showToast(
        skipped > 1
          ? t('compare.failedAll', { skipped, detail })
          : t('compare.failed', { detail }),
        4500,
      );
    } else {
      showToast(t('compare.failed', { detail: t('compare.err.noSupportedFiles') }), 4000);
    }
    return;
  }
  // Keep multi-track banner collapsed by default so overlaying dozens of tracks stays lightweight
  if (comparisonTracks.length > 1) compareBannerExpanded = false;
  syncComparisonLayer();
  if (skipped > 0) {
    const detail = (firstErrorDetail || t('compare.err.unknown')).replace(/[。.]$/, '');
    showToast(
      added > 1
        ? t('compare.loadedPartial', { count: added, skipped, detail })
        : t('compare.loadedPartialSingle', { name: lastName, skipped, detail }),
      4500,
    );
  } else {
    showToast(
      added > 1
        ? t('compare.loadedMulti', { count: added })
        : t('compare.loaded', { name: lastName }),
      3000,
    );
  }
}

async function addComparisonItems(entries) {
  let added = 0;
  let skipped = 0;
  let firstErrorDetail = '';
  let lastName = '';
  const total = Array.isArray(entries) ? entries.length : 0;
  const showProgress = total > 2;
  for (let i = 0; i < total; i += 1) {
    const entry = entries[i];
    if (showProgress) {
      showToast(t('compare.importingProgress', { current: i + 1, total }), 0, 'info', { replaceInPlace: true });
      if (i === 0 || i % 3 === 0) await yieldToFrame();
    }
    try {
      lastName = await ingestComparisonEntry(entry);
      added += 1;
    } catch (err) {
      skipped += 1;
      if (!firstErrorDetail) firstErrorDetail = formatTrackParseError(err);
    }
  }
  finalizeComparisonImport({ added, skipped, firstErrorDetail, lastName });
}

/** @param {{ mode?: string, minNeed?: number }} [options] */
async function pickComparisonTrack({ mode = 'compare', minNeed } = {}) {
  const effectiveNeed = Math.max(1, Number(minNeed) || Math.max(1, RECAP_MIN_OVERLAY_TRACKS - comparisonTracks.length));
  try {
    if (hostBridge.hasHost) {
      let streamAdded = 0;
      let streamSkipped = 0;
      let streamFirstError = '';
      let streamLastName = '';
      let streamQueue = Promise.resolve();

      const res = await hostBridge.importExternalTrack({
        mode,
        name: String(effectiveNeed),
        onItem: (item) => {
          streamQueue = streamQueue.then(async () => {
            const total = Number(item?.total) || 0;
            const idx = Number(item?.index) || 0;
            if (total > 2) {
              showToast(t('compare.importingProgress', { current: idx + 1, total }), 0, 'info', { replaceInPlace: true });
              if (idx === 0 || idx % 3 === 0) await yieldToFrame();
            }
            if (!item || !item.ok || !(item.bytes instanceof Uint8Array) || item.bytes.length === 0) {
              streamSkipped += 1;
              if (!streamFirstError) streamFirstError = formatCompareError(item?.detail);
              return;
            }
            try {
              streamLastName = await ingestComparisonEntry(item);
              streamAdded += 1;
            } catch (err) {
              streamSkipped += 1;
              if (!streamFirstError) streamFirstError = formatTrackParseError(err);
            } finally {
              item.bytes = null;
            }
          });
        },
      });
      await streamQueue;
      if (!res || res.cancelled) return { cancelled: true, openedRecap: false };
      if (!res.ok) {
        showToast(t('compare.failed', { detail: formatCompareError(res.detail || res.error) }), 4000);
        return { cancelled: false, openedRecap: false };
      }
      if (res.name === '__stream__' || res.name === '__stream_recap__') {
        finalizeComparisonImport({
          added: streamAdded,
          skipped: streamSkipped,
          firstErrorDetail: streamFirstError,
          lastName: streamLastName,
        });
        if (res.name === '__stream_recap__' && comparisonTracks.length >= RECAP_MIN_OVERLAY_TRACKS) {
          await openAnnualRecap();
          return { cancelled: false, openedRecap: true };
        }
        return { cancelled: false, openedRecap: false };
      }
      if (res.name === '__multi__' && res.text) {
        const list = JSON.parse(res.text);
        const entries = (Array.isArray(list) ? list : [])
          .filter((item) => item && typeof item.base64 === 'string' && item.base64.length > 0)
          .map((item) => ({
            name: item.name || 'Reference',
            sourceId: item.sourceId || null,
            bytes: decodeBase64Bytes(item.base64),
          }));
        if (entries.length === 0) {
          showToast(t('compare.failed', { detail: formatCompareError('no valid track files') }), 4000);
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
        showToast(t('compare.failed', { detail: formatCompareError(res.detail || res.error) }), 4000);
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
        const detail = err?.name === 'FitError' ? formatTrackParseError(err) : (err?.message || String(err));
        showToast(t('compare.failed', { detail }), 4000);
      }
    });
    input.click();
  } catch (err) {
    const detail = err?.name === 'FitError' ? formatTrackParseError(err) : (err?.message || String(err));
    showToast(t('compare.failed', { detail }), 4000);
  }
}
let viewMode = createViewModeState();
const active3D = () => get3DController(viewMode);
let map3dControl = null;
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
          ensureI18nDomain('editor'),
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
            if (state.active) playbackController?.stop();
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
              bindPlaybackToProfile(activeProfile, activeScrub);
            } else {
              activeProfile = null;
              bindPlaybackToProfile(null, null);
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
    isOpen: () => Boolean(recapModuleRef?.isRecapStudioOpen?.()),
    handleEscape: () => Boolean(recapModuleRef?.handleRecapEscape?.()),
  }),
  editor: () => ({
    isActive: () => Boolean(editorStore?.isActive()),
    undo: () => editorStore?.undo(),
    redo: () => editorStore?.redo(),
    save: () => editorShell?.triggerSave(),
    selectToolByIndex: (index) => editorShell?.selectToolByIndex?.(index),
    toggleDrawer: () => editorShell?.toggleDrawer?.(),
    requestExit: () => editorShell?.requestExit?.(),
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

async function parseTrackBytes(bytes) {
  if (looksLikeFitBytes(bytes)) {
    const { parseFit } = await import('./fit.js');
    return parseFit(bytes);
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
    showError(formatTrackParseError(e), fitDetails);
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
      splitData = analyseSplits(liveState.gpx, liveState.summary, liveState.routeModel, distanceStepMeters());
      timing.splitFirstOpenMs = performance.now() - splitStarted;
    }
    return splitData;
  };
  renderInfo(gpx, summary, elevations, hikeEstimate);
  // Deferred single-track route recognition (zero startup cost, lazy-loaded after first paint)
  if (singleTrackRecogTimer !== null) {
    clearTimeout(singleTrackRecogTimer);
    singleTrackRecogTimer = null;
  }
  const expectedLiveState = liveState;
  const initialFileName = currentLiveState?.fileName || fileName;
  // Skip eager recap module loading on single-track preview unless cloud route sharing is explicitly enabled.
  if (readCloudShareOptIn()) {
    singleTrackRecogTimer = setTimeout(() => {
    singleTrackRecogTimer = null;
    void (async () => {
      try {
        const isStaleTrack = () => currentLiveState !== expectedLiveState
          || (currentLiveState?.fileName || fileName) !== initialFileName;
        if (isStaleTrack()) return;
        const [analysisMod, geocodeMod, cloudMod, regionsMod] = await Promise.all([
          import('./recap-analysis.js'),
          import('./recap-geocode.js'),
          import('./recap-cloud.js'),
          import('./recap-regions.js'),
        ]);
        await geocodeMod.loadHostPeakStore();
        if (isStaleTrack()) return;
        const liveFileAtExtract = currentLiveState?.fileName || fileName;
        const tr = analysisMod.extractRecapTrack({
          id: 'primary',
          name: liveFileAtExtract || gpx.name,
          rawFileName: liveFileAtExtract,
          parsed: gpx,
          summary,
          ascent: elevations?.ascent ?? null,
          isPrimary: true,
        }, 0);
        if (!tr || isStaleTrack()) return;
        primaryRecapTrack = tr;

        // If user opted in to anonymous sharing and this file already has a clean route name, contribute once
        if (readCloudShareOptIn() && tr.baseNameSource === 'title' && tr.smartNameZh) {
          void cloudMod.contributeRouteNameIfOptedIn(tr.smartNameZh, tr);
        }

        const applyAndShow = (allowGuide = false) => {
          if (isStaleTrack()) return false;
          const currentFile = currentLiveState?.fileName || fileName;
          // If the filename already contains a clean, valid route name (e.g. 明堂山环线), never nag to rename it.
          if (tr.baseNameSource === 'title' || Boolean(regionsMod.sanitizeCloudRouteName(currentFile))) {
            return false;
          }
          geocodeMod.applySavedTrackNames([tr]);
          const matchedName = isChinese() ? tr.smartNameZh : tr.smartNameEn;
          // Single-track auto-rename only trusts full-track geometry fingerprint exact matches (cloud or personal),
          // never single-point coordinate guesses or stale nearby POI caches.
          const isExactFingerprint = tr.fingerprintMatch?.tier === 'exact'
            && (tr.fingerprintMatch.origin === 'cloud' || tr.fingerprintMatch.origin === 'personal');
          if (isExactFingerprint && matchedName && regionsMod.needsStandardRename(currentFile, matchedName)) {
            const std = regionsMod.buildStandardTrackFileName(currentFile, matchedName, {
              dayKey: tr.dayKey,
              distanceMeters: tr.distanceMeters,
            });
            if (!std.baseName) return false;
            const hint = tr.fingerprintMatch.origin === 'cloud'
              ? t('route.matchCloud', { score: tr.fingerprintMatch.score, votes: tr.fingerprintMatch.votes || 3 })
              : t('route.matchPersonal', { score: tr.fingerprintMatch.score });
            renderInfo.setRouteSuggestion({
              mode: 'match',
              name: matchedName,
              hint,
              suggestedBaseName: std.baseName,
              suggestedFileName: std.fileName,
              ext: std.ext,
              canRename: hostBridge.hasHost,
            });
            return true;
          }
          if (allowGuide && hostBridge.hasHost && tr.nameSource === 'fallback') {
            renderInfo.setRouteSuggestion({
              mode: 'guide',
              name: t('route.nameThisTrack'),
              hint: t('route.nameGuideHint'),
              suggestedBaseName: '',
              suggestedFileName: '',
              ext: '',
              canRename: true,
            });
            return true;
          }
          return false;
        };

        const shownLocally = applyAndShow(false);
        const syncRes = readCloudShareOptIn()
          ? await cloudMod.syncCloudShardsForTracks([tr])
          : { updatedProvinces: 0, totalRoutes: 0 };
        if (isStaleTrack()) return;
        if (syncRes.updatedProvinces > 0) {
          applyAndShow(true);
        } else if (!shownLocally) {
          applyAndShow(true);
        }
      } catch {
        // Silent background degradation
      }
    })();
  }, 450);
  }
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
    if (activeScrub?.point() || activeScrub?.brushRange?.()) activeScrub.refresh();
    const open = waypointController.openStop();
    if (open) {
      open.marker.closePopup();
      open.marker.openPopup();
    }
    overlayExport?.relabel();
    seasonalRecapCtrl?.relabel();
    recapModuleRef?.refreshRecapStudio?.({ zh: isChinese() });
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
  if (bounds?.isValid?.()) mapViewController.fit();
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
  let realMeasurement = null;
  let measurementPromise = null;
  let pendingMeasureActive = false;
  const measureSubscribers = new Set();
  const pendingMeasureOps = [];
  const emptyMeasureSummary = () => ({
    active: pendingMeasureActive,
    pointCount: 0,
    sectionCount: 0,
    totalMeters: 0,
    activeSectionMeters: 0,
    segments: [],
  });
  const notifyMeasureSubscribers = () => {
    for (const fn of measureSubscribers) fn();
  };
  const ensureMeasurement = () => {
    if (realMeasurement) return Promise.resolve(realMeasurement);
    if (!measurementPromise) {
      measurementPromise = import('./measure.js').then(({ createMeasurement }) => {
        realMeasurement = createMeasurement({
          L,
          map,
          t,
          formatDistance,
          gpx,
          segments: tracks.segments,
          waypointIndex: () => waypointController.waypointIndex(),
          onLayoutChange: () => mapViewController?.refreshControls({ refitHome: false, revealFocus: false }),
        });
        for (const fn of measureSubscribers) realMeasurement.subscribe(fn);
        if (pendingMeasureActive) {
          pendingMeasureActive = false;
          realMeasurement.start();
        }
        while (pendingMeasureOps.length > 0) {
          const op = pendingMeasureOps.shift();
          op(realMeasurement);
        }
        return realMeasurement;
      }).catch((err) => {
        measurementPromise = null;
        throw err;
      });
    }
    return measurementPromise;
  };
  const measurement = {
    active: () => (realMeasurement ? realMeasurement.active() : pendingMeasureActive),
    indexed: () => (realMeasurement ? realMeasurement.indexed() : false),
    summary: () => (realMeasurement ? realMeasurement.summary() : emptyMeasureSummary()),
    sections: () => (realMeasurement ? realMeasurement.sections() : []),
    canEndSection: () => (realMeasurement ? realMeasurement.canEndSection() : false),
    canUndo: () => (realMeasurement ? realMeasurement.canUndo() : false),
    canRedo: () => (realMeasurement ? realMeasurement.canRedo() : false),
    start() {
      if (realMeasurement) {
        realMeasurement.start();
        return;
      }
      pendingMeasureActive = true;
      notifyMeasureSubscribers();
      ensureMeasurement().catch(() => {});
    },
    stop() {
      if (realMeasurement) {
        realMeasurement.stop();
        return;
      }
      pendingMeasureActive = false;
      pendingMeasureOps.length = 0;
      notifyMeasureSubscribers();
    },
    addAt(latlng) {
      if (realMeasurement) return realMeasurement.addAt(latlng);
      pendingMeasureOps.push((m) => m.addAt(latlng));
      ensureMeasurement().catch(() => {});
      return undefined;
    },
    endSection() {
      if (realMeasurement) return realMeasurement.endSection();
      pendingMeasureOps.push((m) => m.endSection());
      ensureMeasurement().catch(() => {});
      return false;
    },
    undo() { return realMeasurement ? realMeasurement.undo() : false; },
    redo() { return realMeasurement ? realMeasurement.redo() : false; },
    clear() { return realMeasurement ? realMeasurement.clear() : false; },
    relabel() { realMeasurement?.relabel(); },
    snapAt(latlng) { return realMeasurement ? realMeasurement.snapAt(latlng) : null; },
    ensureLoaded: () => ensureMeasurement().then(() => true),
    snapCoordinate(latlng) {
      if (realMeasurement) return realMeasurement.snapCoordinate(latlng);
      ensureMeasurement().catch(() => {});
      return null;
    },
    subscribe(fn) {
      measureSubscribers.add(fn);
      if (realMeasurement) return realMeasurement.subscribe(fn);
      return () => { measureSubscribers.delete(fn); };
    },
  };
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
  seasonalRecapCtrl = createSeasonalRecapControl(L, map);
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
    cloudShareEnabled: readCloudShareOptIn,
    onToggleCloudShare: () => {
      const next = !readCloudShareOptIn();
      writeCloudShareOptIn(next);
      showToast(t(next ? 'recap.cloudShareOnToast' : 'recap.cloudShareOffToast'), 3200);
      if (next && primaryRecapTrack?.baseNameSource === 'title' && primaryRecapTrack?.smartNameZh) {
        void import('./recap-cloud.js').then((m) => m.contributeRouteNameIfOptedIn(primaryRecapTrack.smartNameZh, primaryRecapTrack, { forceOptIn: true }));
      }
    },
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
      ensureMeasurement().catch(() => {});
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
    showToast,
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
    getEditorStore: () => editorStore,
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
    if (recapModuleRef?.isRecapStudioOpen?.()) {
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
    seasonalRecapCtrl?.relabel();
    recapModuleRef?.refreshRecapStudio?.({ zh: isChinese() });
    // The switch labels grew or shrank with the language, so whether the corner still holds them is a new
    // question -- and the card may not have changed width at all, leaving the observer silent.
    requestAnimationFrame(() => mapViewController.refreshControls());
  });
  onThemeChange(() => {
    syncPreferences();
    toolboxController?.refreshTheme?.();
    activeTrackLayer?.refreshTheme?.();
    trackViewController?.refreshTheme?.();
    activeScrub?.refreshTheme?.();
    measurement?.refreshTheme?.();
    editorOverlay?.refreshTheme?.();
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
            isEditing: Boolean(editorStore?.isActive()),
            editorShell,
            editorStore,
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
            copySummary: () => copySummaryText(trackSummaryText(liveState.gpx, liveState.summary, liveState.elevations, fileName)),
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
    isWindowResizing = true;
    document.documentElement.classList.add('is-window-resizing');
    layoutCompareBanner();
    if (resizeMotionTimer) clearTimeout(resizeMotionTimer);
    resizeMotionTimer = setTimeout(() => {
      resizeMotionTimer = 0;
      isWindowResizing = false;
      document.documentElement.classList.remove('is-window-resizing');
      layoutCompareBanner();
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
    if (singleTrackRecogTimer !== null) {
      clearTimeout(singleTrackRecogTimer);
      singleTrackRecogTimer = null;
    }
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
    mapAttrib2D?.destroy?.();
    toolboxController?.destroy();
    commandPalette?.destroy?.();
    layerSwitch?.destroy();
    trackColorControl?.destroy();
    waypointController.destroy();
    photoViewer.destroy();
    overlayScrollbars?.destroy?.();
  }, { once: true });
  const overlayScrollbars = installOverlayScrollbars();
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
    startupUpdateCheckTimer = setTimeout(() => {
      startupUpdateCheckTimer = 0;
      hostBridge.checkUpdate(false);
    }, 1200);
  }
}

main().catch((error) => showError(t('error.unexpected', { detail: error.message })));
