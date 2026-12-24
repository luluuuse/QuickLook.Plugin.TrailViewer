// Leaflet controls. Layer definitions and tile construction live in dedicated modules.

import { readStored, writeStored } from './storage.js';
import { setIcon } from './icons.js';
import { loadCustomLayers } from './custom-layers.js';
import { syncGlassTint } from './theme.js';
import {
  CATEGORY_ICONS,
  LAYERS,
  LAYER_KEY,
  MAP_OVERLAYS,
  PROVIDERS,
  PROVIDER_NODES,
  SINGLE_NODE_SOURCES,
  defaultProvider,
  normalizeLayer,
  registerCustomProvider,
  resolveProvider,
  unregisterCustomProvider,
} from './layer-registry.js';
import {
  DEFAULT_PROBE_TIMEOUT_MS,
  PROBE_CONCURRENCY,
  loadNodePreferences,
  loadOverlayOpacity,
  loadOverlayPreferences,
  normalizeOverlayOpacity,
  probeTileNode,
  probeUrlFor,
  runWithConcurrency,
  saveNodePreferences,
  saveOverlayOpacity,
  saveOverlayPreferences,
} from './layer-nodes.js';
import { createProviderLayer } from './layer-providers.js';
import { createLayerSettingsView } from './layer-settings-view.js';
import { ensureStylesheet } from './lazy-css.js';
import { createCustomSourceManager } from './layer-custom-manager.js';
import {
  relabelLayerSwitcher,
  renderLayerMenu,
  renderTileCacheSettings,
  updateChoiceButtons,
  updateMenuButton as renderMenuButton,
  updateNoMapButton as renderNoMapButton,
} from './layer-menu-render.js';

export { LAYERS, loadCustomProviders, normalizeLayer } from './layer-registry.js';

export const DEFAULT_LAYER = 'satellite.esri';

/**
 * @typedef {{ view: 'closed' }
 *   | { view: 'layers' }
 *   | { view: 'settings', tab: 'general' | 'nodes' }} LayerMenuState
 */

/**
 * @typedef {{ type: 'openLayers' }
 *   | { type: 'openSettings', tab?: 'general' | 'nodes' }
 *   | { type: 'selectSettingsTab', tab: 'general' | 'nodes' }
 *   | { type: 'close' }} LayerMenuEvent
 */

/** @returns {LayerMenuState} */
export function createLayerMenuState() {
  return { view: 'closed' };
}

/**
 * @param {LayerMenuState} state
 * @param {LayerMenuEvent} event
 * @returns {LayerMenuState}
 */
export function transitionLayerMenu(state, event) {
  switch (event.type) {
    case 'openLayers':
      return { view: 'layers' };
    case 'openSettings':
      return { view: 'settings', tab: event.tab === 'nodes' ? 'nodes' : 'general' };
    case 'selectSettingsTab':
      if (state.view !== 'settings') return state;
      return { view: 'settings', tab: event.tab === 'nodes' ? 'nodes' : 'general' };
    case 'close':
      return { view: 'closed' };
    default:
      return state;
  }
}

/** @param {LayerMenuState} state */
export function isLayerMenuOpen(state) {
  return state.view !== 'closed';
}

/** @param {LayerMenuState} state */
export function isLayerSettingsView(state) {
  return state.view === 'settings';
}

/** @param {LayerMenuState} state */
export function isLayerCustomView(state) {
  return state.view === 'settings' && state.tab === 'general';
}

/**
 * @typedef {{ status: 'ready', key: string }
 *   | { status: 'missing', pendingProvider: string | null }} TiandituKeyState
 */

/** @param {unknown} rawKey */
export function normalizeTiandituKey(rawKey) {
  return typeof rawKey === 'string' && /^[0-9a-fA-F]{32}$/.test(rawKey) ? rawKey : '';
}

/**
 * @param {unknown} rawKey
 * @returns {TiandituKeyState}
 */
export function createTiandituKeyState(rawKey) {
  const key = normalizeTiandituKey(rawKey);
  return key ? { status: 'ready', key } : { status: 'missing', pendingProvider: null };
}

/**
 * @param {TiandituKeyState} state
 * @param {string} providerKey
 * @returns {TiandituKeyState}
 */
export function requestTiandituProvider(state, providerKey) {
  if (state.status === 'ready') return state;
  return { status: 'missing', pendingProvider: providerKey || null };
}

/**
 * @param {TiandituKeyState} state
 * @param {unknown} rawKey
 * @returns {{ state: TiandituKeyState, activateProvider: string | null }}
 */
export function applyTiandituKey(state, rawKey) {
  const key = normalizeTiandituKey(rawKey);
  if (!key) {
    return { state: { status: 'missing', pendingProvider: null }, activateProvider: null };
  }
  const activateProvider = state.status === 'missing' ? state.pendingProvider : null;
  return { state: { status: 'ready', key }, activateProvider };
}

/** @returns {TiandituKeyState} */
export function rejectTiandituKey() {
  return { status: 'missing', pendingProvider: null };
}

/**
 * @typedef {{ status: 'idle', runId: number }
 *   | { status: 'probing', runId: number }} NodeProbeState
 */

/** @returns {NodeProbeState} */
export function createNodeProbeState() {
  return { status: 'idle', runId: 0 };
}

/**
 * @param {NodeProbeState} state
 * @returns {NodeProbeState | null}
 */
export function startNodeProbe(state) {
  if (state.status === 'probing') return null;
  return { status: 'probing', runId: state.runId + 1 };
}

/**
 * @param {NodeProbeState} state
 * @param {number} runId
 * @returns {NodeProbeState}
 */
export function finishNodeProbe(state, runId) {
  if (state.status !== 'probing' || state.runId !== runId) return state;
  return { status: 'idle', runId };
}

/** @typedef {'inactive' | 'loading' | 'active'} Map3DControlState */

/**
 * @param {Map3DControlState} state
 * @param {{ type: 'setActive', value: boolean } | { type: 'setLoading', value: boolean }} event
 * @returns {Map3DControlState}
 */
export function transitionMap3DControl(state, event) {
  if (event.type === 'setActive') {
    return event.value ? 'active' : 'inactive';
  }
  if (event.type === 'setLoading') {
    if (event.value) return 'loading';
    return state === 'loading' ? 'inactive' : state;
  }
  return state;
}

export function resolveMapTone(target, key) {
  if (!target) return 'dark';
  if (target.category === 'satellite' || target.category === 'none') return 'dark';
  const provider = target.provider || {};
  const custom = provider.custom && typeof provider.custom === 'object' ? provider.custom : {};
  const hint = `${key || ''} ${provider.name || ''} ${provider.label || ''} ${custom.name || ''} ${custom.presetId || ''} ${custom.id || ''}`.toLowerCase();
  const urlHint = `${provider.url || ''} ${custom.url || ''} ${Array.isArray(provider.urls) ? provider.urls.join(' ') : ''}`.toLowerCase();
  if (/(dark|night|暗色|夜)/.test(hint) || /[/_.-](dark|night)[/_.-]/.test(urlHint)) return 'dark';
  if (target.category === 'road' || target.category === 'terrain') return 'light';
  if (/(satellite|imagery|aerial|hybrid|earth|ortho|googlesat|\bsat\b|卫星|影像|航拍|实景)/.test(hint)) return 'dark';
  return /(satellite|imagery|aerial|hybrid|world_imagery|lyrs=[syh]|style=6\b|img_[wc]\b|\/sat(?:ellite)?\/|\/ortho\/|\/earth\/)/.test(urlHint)
    ? 'dark'
    : 'light';
}

export const BASE_LAYER_Z_INDEX = 1;
export const BASE_LAYER_TRANSITION_Z_INDEX = 12;

/**
 * Swap two basemap layers without calling bringToFront(), keeping single-layer
 * basemaps strictly below thematic overlays (zIndex 25-27) while letting them
 * cross-fade above both single basemaps (1) and Tianditu layer groups (5/10).
 */
export function swapBaseTileLayer({
  map,
  prevLayer,
  nextLayer,
  prevKey,
  nextKey,
  isCurrentPrevLayer = () => false,
  onCleanupChange = (_expected, _next) => {},
}) {
  const setSingleZIndex = (layer, zIndex) => {
    if (layer && typeof layer.setZIndex === 'function') {
      layer.setZIndex(zIndex);
    }
  };
  if (!prevLayer || prevKey === 'none' || nextKey === 'none' || typeof nextLayer.once !== 'function') {
    if (prevLayer && map.hasLayer(prevLayer)) map.removeLayer(prevLayer);
    nextLayer.addTo(map);
    setSingleZIndex(nextLayer, BASE_LAYER_Z_INDEX);
    return null;
  }
  setSingleZIndex(prevLayer, BASE_LAYER_Z_INDEX);
  nextLayer.addTo(map);
  setSingleZIndex(nextLayer, BASE_LAYER_TRANSITION_Z_INDEX);
  let done = false;
  let settleTimer = 0;
  const finish = () => {
    if (done) return;
    done = true;
    clearTimeout(fallbackTimer);
    clearTimeout(settleTimer);
    if (typeof nextLayer.off === 'function') {
      nextLayer.off('load', onLoad);
      nextLayer.off('tileload', onFirstTile);
    }
    onCleanupChange(finish, null);
    if (!isCurrentPrevLayer() && map.hasLayer(prevLayer)) {
      map.removeLayer(prevLayer);
    }
    setSingleZIndex(nextLayer, BASE_LAYER_Z_INDEX);
  };
  const onLoad = () => finish();
  const onFirstTile = () => {
    if (settleTimer) return;
    settleTimer = setTimeout(finish, 260);
  };
  const fallbackTimer = setTimeout(finish, 1800);
  nextLayer.once('load', onLoad);
  nextLayer.once('tileload', onFirstTile);
  onCleanupChange(null, finish);
  return finish;
}

export function savedLayer(params) {
  const fromHost = normalizeLayer(params.get('layer'));
  if (fromHost) return fromHost;
  return normalizeLayer(readStored(LAYER_KEY)) || DEFAULT_LAYER;
}

const TILE_CACHE_LIMITS = [256, 512, 2048, 0];
const TILE_CACHE_DAYS = [0, 7, 30, 90];

function parseAllowedNumber(value, allowed) {
  if (value === null || value === undefined || value === '') return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) && allowed.includes(numeric) ? numeric : null;
}

/**
 * @param {URLSearchParams | null | undefined} params
 * @param {{ enabled?: boolean, maxMb?: number, maxAgeDays?: number } | null} [hosted]
 */
export function savedTileCache(params, hosted = null) {
  const hostedEnabled = typeof hosted?.enabled === 'boolean' ? hosted.enabled : null;
  const hostedMb = parseAllowedNumber(hosted?.maxMb, TILE_CACHE_LIMITS);
  const hostedDays = parseAllowedNumber(hosted?.maxAgeDays, TILE_CACHE_DAYS);
  const paramEnabled = params?.get('tileCache');
  const paramMb = parseAllowedNumber(params?.get('tileCacheMaxMb'), TILE_CACHE_LIMITS);
  const paramDays = parseAllowedNumber(params?.get('tileCacheDays'), TILE_CACHE_DAYS);
  const storedEnabled = readStored('tileCache');
  const storedMb = parseAllowedNumber(readStored('tileCacheMaxMb'), TILE_CACHE_LIMITS);
  const storedDays = parseAllowedNumber(readStored('tileCacheDays'), TILE_CACHE_DAYS);

  const enabled = hostedEnabled !== null
    ? hostedEnabled
    : paramEnabled === '0' || paramEnabled === '1'
      ? paramEnabled !== '0'
      : storedEnabled === '0' || storedEnabled === '1'
        ? storedEnabled !== '0'
        : true;
  const maxMb = hostedMb ?? paramMb ?? storedMb ?? 512;
  const maxAgeDays = hostedDays ?? paramDays ?? storedDays ?? 30;
  return { enabled, maxMb, maxAgeDays };
}

/**
 * @param {{
 *   L: any, map: any, el: any, t: any, initial: any, onRemember: any,
 *   onLayerChange?: (() => void) | null, tiandituDirectKey?: string,
 *   onConfigureTianditu?: () => void, onRemoveTianditu?: () => void,
 *   onTiandituDirectError?: () => void, onCustomError?: () => void,
 *   onOpen?: () => void, onCustomSave?: any, customSources?: any,
 *   hasHost?: boolean, tileCacheConfig?: { enabled?: boolean, maxMb?: number, maxAgeDays?: number } | null,
 *   onTileCacheChange?: any, onRequestTileCacheStats?: any, onClearTileCache?: any,
 *   onProbeNode?: ((...args: any[]) => any) | null,
 *   showToast?: ((...args: any[]) => any) | null,
 *   onFirstTileLoad?: ((...args: any[]) => any) | null,
 *   onTileErrorAlert?: ((...args: any[]) => any) | null,
 *   getRegionalSuggestion?: ((...args: any[]) => any) | null,
 * }} opts
 */
export function createLayerSwitcher({
  L, map, el, t, initial, onRemember, onLayerChange = null, tiandituDirectKey = '',
  onConfigureTianditu = () => {}, onRemoveTianditu = () => {},
  onTiandituDirectError = () => {}, onCustomError = () => {},
  onOpen = () => {}, onCustomSave, customSources = null,
  hasHost = false, tileCacheConfig = null,
  onTileCacheChange = () => {}, onRequestTileCacheStats = () => {}, onClearTileCache = () => {},
  onProbeNode = null,
  showToast = null,
  onFirstTileLoad = null,
  onTileErrorAlert = null,
  getRegionalSuggestion = null,
}) {
  const lifecycle = new AbortController();
  let keyState = createTiandituKeyState(tiandituDirectKey);
  const directKey = () => (keyState.status === 'ready' ? keyState.key : '');
  const isKeyReady = () => keyState.status === 'ready';
  const nodePrefs = loadNodePreferences(readStored);
  const activeOverlays = loadOverlayPreferences(readStored);
  let overlayOpacity = loadOverlayOpacity(readStored);
  const overlayLayers = {};
  for (const overlay of MAP_OVERLAYS) {
    overlayLayers[overlay.id] = L.tileLayer(overlay.url, { ...overlay.options, opacity: overlayOpacity });
    if (activeOverlays.has(overlay.id)) overlayLayers[overlay.id].addTo(map);
  }
  const layers = {};
  const keyedProviders = Object.entries(PROVIDERS)
    .filter(([, entry]) => entry.provider.requiresKey === 'tianditu');
  for (const definition of Object.values(LAYERS)) {
    for (const provider of Object.values(definition.providers)) {
      if (provider.custom) continue;
      layers[provider.key] = createProviderLayer(
        L, map, resolveProvider(provider, nodePrefs), directKey(), onTiandituDirectError,
      );
    }
  }
  const initialKey = normalizeLayer(initial) || DEFAULT_LAYER;
  let current = null;
  let currentCategory = PROVIDERS[initialKey].category;
  let menuState = createLayerMenuState();
  const categoryButtons = {};
  const categoryLabels = {};
  const providerButtons = {};
  const providerLabels = {};
  const lastProvider = {};
  for (const category of Object.keys(LAYERS)) lastProvider[category] = defaultProvider(category);
  let menuToggle;
  let menuIcon;
  let menuLabel;
  let menu;
  let mainView;
  let settingsView;
  let menuHeading;
  let categoryKey;
  let backButton;
  let settingsButton;
  let closeButton;
  let noMapButton;
  let keyStatus;
  let sourceSection;
  let sourceEmpty;
  let providerList;
  let configureButton;
  let removeButton;
  let tileCacheUi = null;
  let nodesUi = null;
  let overlayButtons = null;
  let overlayOpacityUi = null;
  let overlayOpacityExpanded = false;
  let probeState = createNodeProbeState();
  let customView;
  let selectSettingsTab = null;
  let syncCategoryLens = null;
  let noMapReturn = 'road.osm';
  const tileCacheState = {
    enabled: tileCacheConfig?.enabled ?? true,
    maxMb: parseAllowedNumber(tileCacheConfig?.maxMb, TILE_CACHE_LIMITS) ?? 512,
    maxAgeDays: parseAllowedNumber(tileCacheConfig?.maxAgeDays, TILE_CACHE_DAYS) ?? 30,
    stats: { totalBytes: 0, tileCount: 0 },
    statsLoaded: false,
    clearArmed: false,
  };
  function renderTileCache() {
    if (!tileCacheUi) return;
    renderTileCacheSettings({ ...tileCacheUi, state: tileCacheState, hasHost, t });
  }
  function renderNodes() {
    if (!nodesUi) return;
    for (const [providerKey, buttons] of Object.entries(nodesUi.nodeButtons)) {
      const nodes = PROVIDER_NODES[providerKey] || [];
      const activeId = nodePrefs[providerKey] || nodes[0]?.id;
      for (const [nodeId, btn] of Object.entries(buttons)) {
        const active = nodeId === activeId;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-checked', String(active));
      }
    }
    if (nodesUi.nodesCheckButton) {
      const probing = probeState.status === 'probing';
      nodesUi.nodesCheckButton.disabled = probing;
      nodesUi.nodesCheckButton.textContent = t(probing ? 'layer.nodesChecking' : 'layer.nodesCheck');
      nodesUi.nodesCheckButton.title = t('layer.nodesCheckTitle');
      nodesUi.nodesCheckButton.setAttribute('aria-label', nodesUi.nodesCheckButton.title);
      nodesUi.updateSingleNodesSummary?.(probing);
    }
  }
  function formatProbeLatency(ms) {
    if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`;
    return `${ms}ms`;
  }
  function latencyState(ms) {
    if (ms < 800) return 'ok';
    if (ms <= 2000) return 'warn';
    return 'slow';
  }
  function setNodeStatus(statusKey, state, text = '', detail = '') {
    const slot = nodesUi?.nodeStatuses?.[statusKey];
    if (!slot) return;
    slot.dot.dataset.state = state;
    slot.metric.textContent = text;
    if (slot.target && slot.descKey) {
      const desc = t(slot.descKey);
      slot.target.title = detail ? `${desc} · ${detail}` : desc;
    }
    if (statusKey.startsWith('single:')) {
      nodesUi?.updateSingleNodesSummary?.(probeState.status === 'probing');
    }
  }
  function renderOverlays() {
    if (!overlayButtons) return;
    for (const [id, btn] of Object.entries(overlayButtons)) {
      const on = activeOverlays.has(id);
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', String(on));
    }
    const hasActive = activeOverlays.size > 0;
    if (!hasActive) overlayOpacityExpanded = false;
    if (overlayOpacityUi) {
      const pct = Math.round(overlayOpacity * 100);
      const showSlider = hasActive && overlayOpacityExpanded;
      overlayOpacityUi.rail.classList.toggle('is-opacity-open', showSlider);
      overlayOpacityUi.chipsList.setAttribute('aria-hidden', String(showSlider));
      overlayOpacityUi.chipsList.inert = showSlider;
      overlayOpacityUi.divider.hidden = !hasActive;
      overlayOpacityUi.toggle.hidden = !hasActive;
      overlayOpacityUi.toggle.classList.toggle('active', overlayOpacityExpanded);
      overlayOpacityUi.toggle.setAttribute('aria-expanded', String(overlayOpacityExpanded));
      overlayOpacityUi.toggle.title = t('layer.overlayOpacityHint');
      overlayOpacityUi.toggle.setAttribute('aria-label', `${t('layer.overlayOpacity')} ${pct}%`);
      overlayOpacityUi.toggle.style.setProperty('--overlay-opacity-pct', `${pct}%`);
      overlayOpacityUi.toggleValue.textContent = `${pct}%`;
      overlayOpacityUi.row.setAttribute('aria-hidden', String(!showSlider));
      overlayOpacityUi.row.inert = !showSlider;
      overlayOpacityUi.slider.value = String(pct);
      overlayOpacityUi.slider.setAttribute('aria-label', t('layer.overlayOpacity'));
    }
  }
  function toggleOverlayOpacityPanel() {
    if (activeOverlays.size === 0) return;
    overlayOpacityExpanded = !overlayOpacityExpanded;
    renderOverlays();
  }
  function stepOverlayOpacity(delta) {
    if (activeOverlays.size === 0) return;
    setOverlayOpacity(overlayOpacity + delta);
  }
  function setOverlayOpacity(nextValue) {
    overlayOpacity = normalizeOverlayOpacity(nextValue);
    for (const layer of Object.values(overlayLayers)) {
      layer?.setOpacity?.(overlayOpacity);
    }
    saveOverlayOpacity(writeStored, overlayOpacity);
    renderOverlays();
    onLayerChange?.();
  }
  function toggleOverlay(id) {
    const layer = overlayLayers[id];
    if (!layer) return;
    if (activeOverlays.has(id)) {
      activeOverlays.delete(id);
      map.removeLayer(layer);
    } else {
      activeOverlays.add(id);
      layer.addTo(map);
    }
    saveOverlayPreferences(writeStored, activeOverlays);
    renderOverlays();
    onLayerChange?.();
  }
  function selectProviderNode(providerKey, nodeId) {
    const nodes = PROVIDER_NODES[providerKey];
    if (!nodes || !nodes.some((node) => node.id === nodeId)) return;
    const activeId = nodePrefs[providerKey] || nodes[0].id;
    if (activeId === nodeId) return;
    nodePrefs[providerKey] = nodeId;
    saveNodePreferences(writeStored, nodePrefs);
    for (const [key, entry] of Object.entries(PROVIDERS)) {
      const provider = entry?.provider;
      if (!provider || provider.custom) continue;
      if ((provider.nodeGroup || provider.key) !== providerKey) continue;
      const wasActive = current === key;
      if (wasActive && layers[key]) map.removeLayer(layers[key]);
      layers[key] = createProviderLayer(
        L, map, resolveProvider(provider, nodePrefs), directKey(), onTiandituDirectError,
      );
      if (wasActive) {
        layers[key].addTo(map);
        attachTileHealth(layers[key], key);
      }
    }
    renderNodes();
    onLayerChange?.();
  }
  async function checkAllProviderNodes() {
    if (!nodesUi) return;
    const nextProbe = startNodeProbe(probeState);
    if (!nextProbe) return;
    probeState = nextProbe;
    const { runId } = nextProbe;
    const key = directKey();
    renderNodes();
    const jobs = [];
    for (const [providerKey, nodes] of Object.entries(PROVIDER_NODES)) {
      for (const node of nodes) {
        const statusKey = `${providerKey}:${node.id}`;
        setNodeStatus(statusKey, 'testing', '…');
        jobs.push({ statusKey, url: probeUrlFor(node, key) });
      }
    }
    for (const src of SINGLE_NODE_SOURCES) {
      const statusKey = `single:${src.id}`;
      if (src.requiresKey === 'tianditu' && !key) {
        setNodeStatus(statusKey, 'idle', t('layer.node.noKey'));
        continue;
      }
      setNodeStatus(statusKey, 'testing', '…');
      jobs.push({ statusKey, url: probeUrlFor(src, key) });
    }
    await runWithConcurrency(jobs, PROBE_CONCURRENCY, async ({ statusKey, url }) => {
      if (probeState.status !== 'probing' || probeState.runId !== runId) return;
      const result = url
        ? await probeTileNode(url, { timeoutMs: DEFAULT_PROBE_TIMEOUT_MS, hostProbe: onProbeNode })
        : { ok: false, ms: 0, reason: 'error' };
      if (probeState.status !== 'probing' || probeState.runId !== runId) return;
      const failText = result.reason === 'timeout' ? t('layer.node.timeout') : t('layer.node.failed');
      setNodeStatus(
        statusKey,
        result.ok ? latencyState(result.ms) : 'fail',
        result.ok ? formatProbeLatency(result.ms) : failText,
        result.ok ? `${result.ms} ms` : failText,
      );
    });
    if (probeState.status !== 'probing' || probeState.runId !== runId) return;
    probeState = finishNodeProbe(probeState, runId);
    renderNodes();
    const summary = nodesUi.updateSingleNodesSummary?.(false);
    if (summary && summary.fail > 0) {
      nodesUi.setSingleNodesExpanded?.(true);
    }
    onLayerChange?.();
  }
  function persistTileCacheSettings() {
    writeStored('tileCache', tileCacheState.enabled ? '1' : '0');
    writeStored('tileCacheMaxMb', String(tileCacheState.maxMb));
    writeStored('tileCacheDays', String(tileCacheState.maxAgeDays));
    onTileCacheChange?.();
  }
  const customManager = createCustomSourceManager({
    L,
    el,
    t,
    map,
    LAYERS,
    PROVIDERS,
    layers,
    initialEntries: customSources || loadCustomLayers(readStored),
    registerProvider: registerCustomProvider,
    unregisterProvider: unregisterCustomProvider,
    getCurrent: () => current,
    getCurrentCategory: () => currentCategory,
    getNoMapReturn: () => noMapReturn,
    setNoMapReturn: (value) => { noMapReturn = value; },
    select,
    renderMenu,
    getMenuOpen: () => isLayerMenuOpen(menuState),
    updateMenuButton,
    showCustomView,
    onCustomSave,
    onCustomError,
    showToast,
  });
  function updateMenuButton() {
    menuIcon = renderMenuButton({
      menuToggle, menuLabel, menuIcon, current, currentCategory,
      providers: PROVIDERS, layers: LAYERS, categoryIcons: CATEGORY_ICONS, t,
    });
  }
  let tileErrorCount = 0;
  let tileErrorNotifiedKey = '';
  let firstTileNotified = false;
  let pendingSwapCleanup = null;

  function flushPendingSwap() {
    if (!pendingSwapCleanup) return;
    const cleanup = pendingSwapCleanup;
    pendingSwapCleanup = null;
    cleanup();
  }

  function attachTileHealth(layer, key) {
    if (!layer || layer._tvHealthBound || key === 'none') return;
    const hasDedicatedErrorFlow = Boolean(PROVIDERS[key]?.provider?.requiresKey);
    layer._tvHealthBound = true;
    const bindTarget = (target) => {
      if (!target || typeof target.on !== 'function') return;
      target.on('tileload', () => {
        if (current !== key) return;
        tileErrorCount = 0;
        if (tileErrorNotifiedKey === key) tileErrorNotifiedKey = '';
        if (!firstTileNotified) {
          firstTileNotified = true;
          onFirstTileLoad?.(key);
        }
      });
      if (hasDedicatedErrorFlow) return;
      target.on('tileerror', () => {
        if (current !== key) return;
        tileErrorCount += 1;
        if (tileErrorCount >= 4 && tileErrorNotifiedKey !== key && typeof showToast === 'function') {
          tileErrorNotifiedKey = key;
          onTileErrorAlert?.(key);
          const regional = getRegionalSuggestion?.(key);
          showToast(t('layer.tileErrorToast'), 7000, 'warn', {
            actionLabel: t('layer.switchNoMapAction'),
            onAction: () => toggleNoMap(true),
            secondaryLabel: regional
              ? t('layer.tryRegionalAction', { name: regional.name })
              : t('layer.switchSourceAction'),
            onSecondary: regional
              ? () => regional.activate()
              : () => openMenu({ focus: true }),
          });
        }
      });
    };
    if (typeof layer.eachLayer === 'function') {
      layer.eachLayer(bindTarget);
    } else {
      bindTarget(layer);
    }
  }

  function swapBaseLayer(prevLayer, nextLayer, prevKey, nextKey) {
    flushPendingSwap();
    attachTileHealth(nextLayer, nextKey);
    swapBaseTileLayer({
      map,
      prevLayer,
      nextLayer,
      prevKey,
      nextKey,
      isCurrentPrevLayer: () => prevLayer === layers[current],
      onCleanupChange: (expected, next) => {
        if (expected === null || pendingSwapCleanup === expected) {
          pendingSwapCleanup = next;
        }
      },
    });
  }

  function select(value, remember, { keepMenu = false, restoreFocus = false } = {}) {
    const category = typeof value === 'string' && Object.hasOwn(LAYERS, value) ? value : null;
    const cachedKey = category ? lastProvider[category] : null;
    const key = category
      ? (cachedKey && Object.hasOwn(PROVIDERS, cachedKey) ? cachedKey : defaultProvider(category))
      : normalizeLayer(value);
    if (!key || !Object.hasOwn(PROVIDERS, key)) return false;
    const target = PROVIDERS[key];
    if (!target) return false;
    if (target.provider.requiresKey && !isKeyReady()) {
      keyState = requestTiandituProvider(keyState, key);
      openMenu({ focus: false });
      showSettings({ focus: true });
      return false;
    }
    const changed = key !== current;
    if (changed) {
      if (target.category === 'custom') customManager.ensureLayer(key);
      if (!layers[key]) return false;
      const prevKey = current;
      const prevLayer = prevKey ? layers[prevKey] : null;
      tileErrorCount = 0;
      tileErrorNotifiedKey = '';
      swapBaseLayer(prevLayer, layers[key], prevKey, key);
      document.body.classList.toggle('no-map', key === 'none');
      if (key !== 'none') noMapReturn = key;
    }
    if (typeof document !== 'undefined' && document.documentElement) {
      const nextTone = resolveMapTone(target, key);
      document.documentElement.dataset.mapTone = nextTone;
      syncGlassTint(nextTone);
    }
    lastProvider[target.category] = key;
    if (remember) {
      writeStored(LAYER_KEY, key);
    }
    let stayedOpen = false;
    if (isLayerMenuOpen(menuState)) {
      if (keepMenu) stayedOpen = true;
      else closeMenu({ restoreFocus });
    }
    current = key;
    currentCategory = target.category;
    if (remember) onRemember?.(key);
    updateChoiceButtons({ categoryButtons, providerButtons, providerLabels, currentCategory, current });
    updateMenuButton();
    renderNoMapButton({ noMapButton, current, t });
    if (stayedOpen) renderMenu();
    onLayerChange?.();
    return true;
  }
  function closeMenu({ restoreFocus = false } = {}) {
    if (!menu || !isLayerMenuOpen(menuState)) return;
    const focusWasInside = menu.contains(document.activeElement);
    menuState = transitionLayerMenu(menuState, { type: 'close' });
    tileCacheState.clearArmed = false;
    overlayOpacityExpanded = false;
    renderOverlays();
    menu.hidden = true;
    menuToggle?.setAttribute('aria-expanded', 'false');
    if ((restoreFocus || focusWasInside) && menuToggle?.getClientRects().length > 0) {
      menuToggle.focus({ preventScroll: true });
    }
  }
  function showLayers({ focus = true, focusSettings = false, instantLens = false } = {}) {
    if (!mainView || !settingsView) return;
    menuState = transitionLayerMenu(menuState, { type: 'openLayers' });
    mainView.hidden = false;
    settingsView.hidden = true;
    if (customView) customView.hidden = true;
    backButton.hidden = true;
    settingsButton.hidden = false;
    menuHeading.textContent = t('layer.menuTitle');
    renderMenu({ instantLens });
    if (focus) {
      (focusSettings
        ? settingsButton
        : categoryButtons[currentCategory] || noMapButton)?.focus({ preventScroll: true });
    }
  }

  function showSettings({ focus = true, tab = 'general', focusAdd = false } = {}) {
    if (!mainView || !settingsView) return;
    const resolvedTab = tab === 'nodes' ? 'nodes' : 'general';
    menuState = transitionLayerMenu(menuState, { type: 'openSettings', tab: resolvedTab });
    tileCacheState.clearArmed = false;
    mainView.hidden = true;
    settingsView.hidden = false;
    selectSettingsTab?.(resolvedTab);
    backButton.hidden = false;
    settingsButton.hidden = true;
    menuHeading.textContent = t(customManager.isEditing()
      ? customManager.headingKey() : 'layer.settingsTitle');
    renderMenu();
    if (hasHost) onRequestTileCacheStats?.();
    if (focus) {
      if (focusAdd) customManager.focusAdd();
      else configureButton?.focus({ preventScroll: true });
    }
  }

  function showCustomView({ focus = true } = {}) {
    showSettings({ focus, tab: 'general', focusAdd: focus });
  }

  function backFromCurrentView() {
    tileCacheState.clearArmed = false;
    if (customManager.isEditing()) {
      customManager.clearForm();
      customManager.focusAdd();
      return;
    }
    showLayers({ focus: true, focusSettings: true });
  }

  function renderMenu({ instantLens = false } = {}) {
    if (!menu) return;
    renderLayerMenu({
      currentCategory, keyReady: isKeyReady(), providers: PROVIDERS, providerButtons, providerList,
      sourceEmpty, sourceSection, keyStatus, removeButton,
      relabelKeyActions,
      updateChoiceButtons: () => updateChoiceButtons({
        categoryButtons, providerButtons, providerLabels, currentCategory, current,
      }),
      renderCustomList: customManager.renderList,
      t,
    });
    syncCategoryLens?.(currentCategory, { instant: instantLens });
    renderTileCache();
  }

  function openMenu({ focus = true } = {}) {
    if (!menu) return;
    onOpen?.();
    ensureStylesheet('css/layer-settings.css');
    menu.hidden = false;
    menuToggle?.setAttribute('aria-expanded', 'true');
    if (currentCategory === 'custom' && customManager.entries().length === 0) {
      showCustomView({ focus });
    } else {
      showLayers({ focus, instantLens: true });
      requestAnimationFrame(() => {
        providerList?.querySelector?.('button.selected')?.scrollIntoView?.({ block: 'nearest' });
      });
    }
  }

  function relabelKeyActions() {
    const ready = isKeyReady();
    if (configureButton) {
      setIcon(configureButton, ready ? 'edit' : 'plus');
      configureButton.title = t(ready ? 'layer.changeTiandituKey' : 'layer.configureTiandituKey');
      configureButton.setAttribute('aria-label', configureButton.title);
    }
    if (removeButton) {
      removeButton.title = t('layer.removeTiandituKey');
      removeButton.setAttribute('aria-label', removeButton.title);
    }
  }

  function rebuildKeyedProviders() {
    const key = directKey();
    for (const [providerKey, entry] of keyedProviders) {
      const previous = layers[providerKey];
      const active = current === providerKey && previous && map.hasLayer(previous);
      if (active) map.removeLayer(previous);
      layers[providerKey] = createProviderLayer(L, map, entry.provider, key, onTiandituDirectError);
      if (active) {
        layers[providerKey].addTo(map);
        attachTileHealth(layers[providerKey], providerKey);
      }
    }
  }

  function setDirectKey(rawKey) {
    const transition = applyTiandituKey(keyState, rawKey);
    keyState = transition.state;
    rebuildKeyedProviders();
    if (!isKeyReady() && current && PROVIDERS[current]?.provider?.requiresKey) {
      select(defaultProvider(currentCategory), true);
    } else if (isKeyReady() && current && PROVIDERS[current]?.provider?.requiresKey) {
      onLayerChange?.();
    }
    if (transition.activateProvider) {
      select(transition.activateProvider, true);
    }
    if (isLayerMenuOpen(menuState)) renderMenu();
    else relabelKeyActions();
  }

  function toggleNoMap(enabled) {
    if (enabled) {
      if (current !== 'none') noMapReturn = current;
      select('none', true, { keepMenu: true });
    } else {
      select(noMapReturn || 'road.osm', true, { keepMenu: true });
    }
  }

  const Control = L.Control.extend({
    options: { position: 'topright' },
    onAdd() {
      const view = createLayerSettingsView({
        el,
        t,
        layers: LAYERS,
        categoryIcons: CATEGORY_ICONS,
        onToggle: () => {
          if (isLayerMenuOpen(menuState)) closeMenu({ restoreFocus: true });
          else openMenu();
        },
        onBack: backFromCurrentView,
        onSettings: () => showSettings(),
        onNoMap: () => toggleNoMap(current !== 'none'),
        onClose: () => closeMenu({ restoreFocus: true }),
        onCategory: (category) => {
          if (category === 'custom' && customManager.entries().length === 0) {
            showCustomView();
            return;
          }
          select(category, true, { keepMenu: true });
        },
        onCustomAdd: () => customManager.add(),
        onClearCustom: () => customManager.clearForm(),
        onSubmitCustom: () => customManager.submit(),
        onQuickAddCustom: (preset) => customManager.quickAdd(preset),
        getSavedPresetIds: () => customManager.savedPresetIds(),
        onConfigureTianditu: () => onConfigureTianditu(),
        onRemoveTianditu: () => onRemoveTianditu(),
        onToggleTileCache: () => {
          tileCacheState.enabled = !tileCacheState.enabled;
          tileCacheState.clearArmed = false;
          persistTileCacheSettings();
          renderTileCache();
        },
        onSelectTileCacheMaxMb: (mb) => {
          if (!TILE_CACHE_LIMITS.includes(mb) || tileCacheState.maxMb === mb) return;
          tileCacheState.maxMb = mb;
          tileCacheState.clearArmed = false;
          persistTileCacheSettings();
          renderTileCache();
        },
        onSelectTileCacheDays: (days) => {
          if (!TILE_CACHE_DAYS.includes(days) || tileCacheState.maxAgeDays === days) return;
          tileCacheState.maxAgeDays = days;
          tileCacheState.clearArmed = false;
          persistTileCacheSettings();
          renderTileCache();
        },
        onClearTileCache: () => {
          if (!hasHost) {
            onClearTileCache?.();
            return;
          }
          if (tileCacheState.clearing) return;
          if (!tileCacheState.clearArmed) {
            tileCacheState.clearArmed = true;
            renderTileCache();
            return;
          }
          tileCacheState.clearArmed = false;
          tileCacheState.clearing = true;
          renderTileCache();
          onClearTileCache?.();
        },
        onSelectProviderNode: selectProviderNode,
        onCheckProviderNodes: () => { void checkAllProviderNodes(); },
        onToggleOverlay: toggleOverlay,
        onToggleOverlayOpacity: toggleOverlayOpacityPanel,
        onStepOverlayOpacity: stepOverlayOpacity,
        onChangeOverlayOpacity: setOverlayOpacity,
        onSelectSettingsTab: (tab) => {
          menuState = transitionLayerMenu(menuState, { type: 'selectSettingsTab', tab });
        },
      });
      const bar = view.bar;
      menuToggle = view.menuToggle;
      menuIcon = view.menuIcon;
      menuLabel = view.menuLabel;
      menu = view.menu;
      mainView = view.mainView;
      settingsView = view.settingsView;
      customView = view.customView;
      selectSettingsTab = view.selectSettingsTab;
      syncCategoryLens = view.syncCategoryLens;
      menuHeading = view.menuHeading;
      backButton = view.backButton;
      settingsButton = view.settingsButton;
      closeButton = view.closeButton;
      noMapButton = view.noMapButton;
      categoryKey = view.categoryKey;
      Object.assign(categoryButtons, view.categoryButtons);
      Object.assign(categoryLabels, view.categoryLabels);
      sourceSection = view.sourceSection;
      sourceEmpty = view.sourceEmpty;
      providerList = view.providerList;
      configureButton = view.configureButton;
      removeButton = view.removeButton;
      keyStatus = view.keyStatus;
      tileCacheUi = {
        tileCacheToggle: view.tileCacheToggle,
        tileCacheOptions: view.tileCacheOptions,
        tileCacheLimitButtons: view.tileCacheLimitButtons,
        tileCacheDaysButtons: view.tileCacheDaysButtons,
        tileCacheStatus: view.tileCacheStatus,
        tileCacheClearButton: view.tileCacheClearButton,
        tileCacheClearLabel: view.tileCacheClearLabel,
      };
      renderTileCache();
      nodesUi = {
        nodesCheckButton: view.nodesCheckButton,
        nodeButtons: view.nodeButtons,
        nodeStatuses: view.nodeStatuses,
        setSingleNodesExpanded: view.setSingleNodesExpanded,
        updateSingleNodesSummary: view.updateSingleNodesSummary,
      };
      renderNodes();
      overlayButtons = view.overlayButtons;
      overlayOpacityUi = {
        rail: view.overlayRow,
        chipsList: view.overlayList,
        divider: view.overlayOpacityDivider,
        toggle: view.overlayOpacityToggle,
        toggleValue: view.overlayOpacityToggleValue,
        row: view.overlayOpacityRow,
        slider: view.overlayOpacitySlider,
      };
      renderOverlays();
      customManager.bind({
        formView: view.customFormView,
        form: view.customForm.form,
        list: view.customList,
        empty: view.customEmpty,
        count: view.customCount,
        customHeader: view.customHeader,
        keySection: view.keySection,
        settingsTabs: view.settingsTabs,
        addButton: view.customAddButton,
        menuHeading,
        providerList,
        providerButtons,
        providerLabels,
        isCustomView: () => isLayerCustomView(menuState),
      });
      bar.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape' || !isLayerMenuOpen(menuState)) return;
        event.preventDefault();
        event.stopPropagation();
        if (isLayerSettingsView(menuState)) backFromCurrentView();
        else closeMenu({ restoreFocus: true });
      }, { signal: lifecycle.signal });
      bar.append(menu);
      L.DomEvent.disableClickPropagation(bar);
      L.DomEvent.disableScrollPropagation(bar);
      // Close on the initial map press. A text selection can begin inside the form and end over the map, which
      // produces a click on the map; that completion click must not dismiss the editor mid-drag.
      map.getContainer().addEventListener('pointerdown', (event) => {
        if (!event.target.closest('.leaflet-control')) closeMenu();
      }, { signal: lifecycle.signal });
      return bar;
    },
  });
  map.addControl(new Control());
  const safeInitial = PROVIDERS[initialKey].provider.requiresKey && !isKeyReady()
    ? defaultProvider(PROVIDERS[initialKey].category)
    : initialKey;
  select(safeInitial, false);

  return {
    select,
    close: () => closeMenu(),
    toggle: () => (isLayerMenuOpen(menuState) ? closeMenu() : openMenu({ focus: false })),
    isOpen: () => isLayerMenuOpen(menuState),
    resumeMap: () => select(noMapReturn || 'road.osm', true),
    toggleNoMap: () => toggleNoMap(current !== 'none'),
    toggleOverlay,
    activeOverlays: () => new Set(activeOverlays),
    listProviders() {
      const items = [];
      for (const [category, definition] of Object.entries(LAYERS)) {
        if (definition.settingsOnly) continue;
        for (const provider of Object.values(definition.providers)) {
          items.push({ key: provider.key, category, provider });
        }
      }
      return items;
    },
    activateCustomPreset: (preset) => customManager.ensurePresetActive(preset),
    customEntries: () => customManager.entries(),
    setDirectKey,
    keyRejected() {
      keyState = rejectTiandituKey();
      rebuildKeyedProviders();
      if (current && PROVIDERS[current]?.provider?.requiresKey) {
        select(defaultProvider(currentCategory), true);
      }
      if (isLayerMenuOpen(menuState)) renderMenu();
      else relabelKeyActions();
    },
    current: () => current,
    currentCategory: () => currentCategory,
    getLayerSpec() {
      const entry = current && current !== 'none' ? PROVIDERS[current] : null;
      const provider = entry?.provider
        ? (entry.provider.custom ? entry.provider : resolveProvider(entry.provider, nodePrefs))
        : null;
      const overlays = MAP_OVERLAYS
        .filter((overlay) => activeOverlays.has(overlay.id))
        .map((overlay) => ({ ...overlay, options: { ...overlay.options, opacity: overlayOpacity } }));
      return {
        key: current || 'none',
        provider,
        directKey: directKey(),
        overlays,
      };
    },
    setTileCacheStats(totalBytes, tileCount, { cleared = false } = {}) {
      if (tileCacheState.clearing && !cleared) return;
      const wasClearing = Boolean(tileCacheState.clearing);
      tileCacheState.clearing = false;
      tileCacheState.stats = {
        totalBytes: Math.max(0, Number(totalBytes) || 0),
        tileCount: Math.max(0, Math.round(Number(tileCount) || 0)),
      };
      tileCacheState.statsLoaded = true;
      tileCacheState.clearArmed = false;
      renderTileCache();
      if (cleared || wasClearing) showToast?.(t('layer.cacheCleared'), 2400, 'success');
    },
    tileCacheSettings: () => ({
      enabled: tileCacheState.enabled,
      maxMb: tileCacheState.maxMb,
      maxAgeDays: tileCacheState.maxAgeDays,
      stats: { ...tileCacheState.stats },
      statsLoaded: tileCacheState.statsLoaded,
      clearArmed: tileCacheState.clearArmed,
    }),
    destroy() {
      flushPendingSwap();
      lifecycle.abort();
      closeMenu();
      menu?.remove();
    },
    relabel() {
      relabelLayerSwitcher({
        categoryButtons, categoryLabels, layers: LAYERS, t, menuHeading,
        customManager, inSettingsView: isLayerSettingsView(menuState), backButton, settingsButton, closeButton,
        providerButtons, providerLabels, providers: PROVIDERS, menu, sourceEmpty, categoryKey,
        updateNoMapButton: () => renderNoMapButton({ noMapButton, current, t }),
        updateMenuButton, relabelKeyActions, renderTileCache,
        renderMenu: () => renderMenu({ instantLens: true }),
      });
      renderNodes();
      renderOverlays();
    },
  };
}

export function createLocateControl({ L, map, el, t, onLocate }) {
  let button = null;
  const Control = L.Control.extend({
    options: { position: 'topleft' },
    onAdd() {
      const bar = el('div', 'locate-switch leaflet-bar');
      button = el('button');
      button.type = 'button';
      button.title = t('locate.title');
      button.setAttribute('aria-label', t('locate.title'));
      button.dataset.locate = 'route';
      setIcon(button, 'locate');
      button.addEventListener('click', () => onLocate());
      bar.append(button);
      L.DomEvent.disableClickPropagation(bar);
      return bar;
    },
  });
  map.addControl(new Control());

  return {
    relabel() {
      if (!button) return;
      button.title = t('locate.title');
      button.setAttribute('aria-label', t('locate.title'));
    },
  };
}

export function createCompassControl({ L, map, el, t, onReset }) {
  let bar = null;
  let button = null;
  let needle = null;
  let readout = null;
  let control = null;
  let visible = false;
  let latest = { heading: 0, dir: 'N', needleDeg: 0, isRotated: false };

  function render() {
    if (!bar || !button) return;
    bar.hidden = !visible;
    if (needle) {
      needle.setAttribute('transform', `rotate(${latest.needleDeg.toFixed(1)} 18 18)`);
    }
    if (readout) {
      readout.textContent = latest.isRotated ? `${latest.heading}°` : 'N';
    }
    button.classList.toggle('is-rotated', Boolean(latest.isRotated));
    const dirName = t(`map3d.dir.${latest.dir}`);
    const title = latest.isRotated
      ? t('map3d.compassHeading', { dir: dirName, deg: latest.heading })
      : t('map3d.compassNorth');
    button.title = title;
    button.setAttribute('aria-label', title);
  }

  const Control = L.Control.extend({
    options: { position: 'topleft' },
    onAdd() {
      bar = el('div', 'compass-switch leaflet-bar');
      bar.hidden = !visible;
      button = el('button', 'compass-toggle');
      button.type = 'button';
      button.dataset.map3dAction = 'north';
      button.innerHTML = '<svg class="compass-dial" viewBox="0 0 36 36" width="34" height="34" aria-hidden="true">'
        + '<circle cx="18" cy="18" r="14.5" fill="none" stroke="currentColor" stroke-opacity="0.16" stroke-width="1.4"/>'
        + '<g class="compass-needle">'
        + '<path d="M18 1.6 L21.4 6.6 L14.6 6.6 Z" fill="#ef4444"/>'
        + '</g>'
        + '<text class="compass-readout" x="18" y="21.5" text-anchor="middle" fill="currentColor" '
        + 'font-size="9.5" font-weight="700">N</text>'
        + '</svg>';
      needle = button.querySelector('.compass-needle');
      readout = button.querySelector('.compass-readout');
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        onReset?.();
      });
      bar.append(button);
      L.DomEvent.disableClickPropagation(bar);
      L.DomEvent.disableScrollPropagation(bar);
      render();
      return bar;
    },
  });
  control = new Control();
  map.addControl(control);

  return {
    setVisible(next) {
      visible = Boolean(next);
      render();
    },
    update(state) {
      if (!state) return;
      latest = state;
      render();
    },
    relabel: render,
    destroy() {
      control?.remove();
      control = null;
      bar = null;
      button = null;
      needle = null;
      readout = null;
    },
  };
}

export function createMap3DControl({ L, map, el, t, onToggle }) {
  let button = null;
  let control = null;
  /** @type {Map3DControlState} */
  let state = 'inactive';

  function update() {
    if (!button) return;
    const active = state === 'active';
    const loading = state === 'loading';
    button.classList.toggle('active', active);
    button.classList.toggle('loading', loading);
    button.setAttribute('aria-pressed', String(active));
    button.disabled = loading;
    const label = active ? t('map3d.exitTitle') : t('map3d.enterTitle');
    button.title = label;
    button.setAttribute('aria-label', label);
  }

  const Control = L.Control.extend({
    options: { position: 'topright' },
    onAdd() {
      const bar = el('div', 'map3d-switch leaflet-bar');
      button = el('button', 'map3d-toggle', '3D');
      button.type = 'button';
      button.dataset.map3d = 'toggle';
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        onToggle?.();
      });
      bar.append(button);
      L.DomEvent.disableClickPropagation(bar);
      L.DomEvent.disableScrollPropagation(bar);
      update();
      return bar;
    },
  });
  control = new Control();
  map.addControl(control);

  return {
    setActive(next) {
      state = transitionMap3DControl(state, { type: 'setActive', value: Boolean(next) });
      update();
    },
    setLoading(next) {
      state = transitionMap3DControl(state, { type: 'setLoading', value: Boolean(next) });
      update();
    },
    relabel: update,
    destroy() {
      control?.remove();
      control = null;
      button = null;
    },
  };
}

/** @typedef {'expanded' | 'hover' | 'pinned' | 'collapsed'} AttributionState */

/**
 * Pure state machine for the auto-collapsing bottom-right map attribution pill.
 * @param {AttributionState} state
 * @param {'reveal' | 'autoCollapse' | 'enter' | 'toggle' | 'outsideClick'} event
 * @returns {AttributionState}
 */
export function transitionAttributionState(state, event) {
  switch (event) {
    case 'reveal':
      return state === 'pinned' ? 'pinned' : 'expanded';
    case 'autoCollapse':
      return (state === 'expanded' || state === 'hover') ? 'collapsed' : state;
    case 'enter':
      return state === 'collapsed' ? 'hover' : state;
    case 'toggle':
      return (state === 'collapsed' || state === 'hover') ? 'pinned' : 'collapsed';
    case 'outsideClick':
      return state === 'pinned' ? 'collapsed' : state;
    default:
      return state;
  }
}

/**
 * Attaches auto-collapse behavior (4s initial/change reveal -> compact `i` icon,
 * expand on hover/focus/click, collapse immediately on leave) to a bottom-right attribution pill.
 */
export function createCollapsibleAttribution({
  pill, contentNode, el, t, mode = '2d',
  autoCollapseMs = 4000, hoverCollapseMs = 0,
}) {
  const lifecycle = new AbortController();
  pill.classList.add('map-attrib-pill');
  pill.dataset.attrib = mode;

  const contentWrap = el('div', 'map-attrib-content');
  contentWrap.append(contentNode);

  const toggle = el('button', 'map-attrib-toggle');
  toggle.type = 'button';
  toggle.dataset.attribToggle = mode;
  toggle.innerHTML = '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" '
    + 'stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<circle cx="8" cy="4.4" r="0.7" fill="currentColor" stroke="none"/>'
    + '<path d="M8 7.2v4.6"/>'
    + '</svg>';

  pill.append(contentWrap, toggle);

  /** @type {AttributionState} */
  let state = 'expanded';
  let timer = 0;
  let hovered = false;
  let focused = false;

  function clearTimer() {
    if (!timer) return;
    clearTimeout(timer);
    timer = 0;
  }

  function render() {
    const collapsed = state === 'collapsed';
    pill.classList.toggle('is-collapsed', collapsed);
    pill.classList.toggle('is-pinned', state === 'pinned');
    toggle.setAttribute('aria-expanded', String(!collapsed));
    const label = t('attrib.toggleTitle');
    toggle.title = label;
    toggle.setAttribute('aria-label', label);
  }

  function scheduleCollapse(delayMs) {
    clearTimer();
    if ((state !== 'expanded' && state !== 'hover') || hovered || focused) return;
    if (delayMs <= 0) {
      state = transitionAttributionState(state, 'autoCollapse');
      render();
      return;
    }
    timer = setTimeout(() => {
      timer = 0;
      if (hovered || focused) return;
      state = transitionAttributionState(state, 'autoCollapse');
      render();
    }, delayMs);
  }

  function reveal(delayMs = autoCollapseMs) {
    state = transitionAttributionState(state, 'reveal');
    render();
    scheduleCollapse(delayMs);
  }

  function collapse() {
    clearTimer();
    state = 'collapsed';
    render();
  }

  pill.addEventListener('pointerenter', () => {
    hovered = true;
    clearTimer();
    state = transitionAttributionState(state, 'enter');
    render();
  }, { signal: lifecycle.signal });

  pill.addEventListener('pointerleave', () => {
    hovered = false;
    scheduleCollapse(hoverCollapseMs);
  }, { signal: lifecycle.signal });

  pill.addEventListener('focusin', () => {
    focused = true;
    clearTimer();
    state = transitionAttributionState(state, 'enter');
    render();
  }, { signal: lifecycle.signal });

  pill.addEventListener('focusout', (event) => {
    if (event.relatedTarget && pill.contains(event.relatedTarget)) return;
    focused = false;
    scheduleCollapse(hoverCollapseMs);
  }, { signal: lifecycle.signal });

  toggle.addEventListener('click', (event) => {
    event.stopPropagation();
    clearTimer();
    state = transitionAttributionState(state, 'toggle');
    render();
  }, { signal: lifecycle.signal });

  document.addEventListener('pointerdown', (event) => {
    if (state !== 'pinned') return;
    if (event.target instanceof Node && pill.contains(event.target)) return;
    clearTimer();
    state = transitionAttributionState(state, 'outsideClick');
    render();
  }, { signal: lifecycle.signal });

  reveal(autoCollapseMs);

  return {
    node: pill,
    reveal,
    collapse,
    relabel: render,
    state: () => state,
    destroy() {
      clearTimer();
      lifecycle.abort();
    },
  };
}

/** Wraps Leaflet's attribution control in the unified fixed bottom-right auto-collapsing pill. */
export function attachMapAttribution({ L, map, el, t }) {
  const attribEl = map.attributionControl?.getContainer?.();
  if (!attribEl || !attribEl.parentNode) return null;
  const pill = el('div', 'map2d-attrib');
  document.body.append(pill);
  L.DomEvent.disableClickPropagation(pill);
  L.DomEvent.disableScrollPropagation(pill);
  const controller = createCollapsibleAttribution({ pill, contentNode: attribEl, el, t, mode: '2d' });
  const baseDestroy = controller.destroy;
  controller.destroy = () => {
    baseDestroy();
    pill.remove();
  };
  return controller;
}
