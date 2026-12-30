// Leaflet controls. Layer definitions and tile construction live in dedicated modules.

import { readStored, writeStored } from './storage.js';
import { distanceMeters } from './geo.js';
import { iconElement, setIcon } from './icons.js';
import { isMobilePlatform } from './mobile-compat.js';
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
  resolveProvider,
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
import { DEFAULT_TILE_LAYER_OPTIONS, createProviderLayer } from './layer-providers.js';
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
 *   onLayerChange?: (() => void) | null,
 *   onCustomError?: () => void,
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
  L, map, el, t, initial, onRemember, onLayerChange = null,
  onCustomError = () => {},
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
  const nodePrefs = loadNodePreferences(readStored);
  const activeOverlays = loadOverlayPreferences(readStored);
  let overlayOpacity = loadOverlayOpacity(readStored);
  const overlayLayers = {};
  for (const overlay of MAP_OVERLAYS) {
    overlayLayers[overlay.id] = L.tileLayer(overlay.url, {
      ...DEFAULT_TILE_LAYER_OPTIONS,
      ...overlay.options,
      opacity: overlayOpacity,
    });
    if (activeOverlays.has(overlay.id)) overlayLayers[overlay.id].addTo(map);
  }
  const layers = {};
  for (const definition of Object.values(LAYERS)) {
    for (const provider of Object.values(definition.providers)) {
      if (provider.custom) continue;
      layers[provider.key] = createProviderLayer(L, map, resolveProvider(provider, nodePrefs));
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
  let sourceSection;
  let sourceEmpty;
  let providerList;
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
      if (nodesUi.customRefreshButton) {
        nodesUi.customRefreshButton.disabled = probing;
        nodesUi.customRefreshButton.classList.toggle('is-probing', probing);
        nodesUi.customRefreshButton.title = t(probing ? 'layer.nodesChecking' : 'layer.nodesCheckTitle');
        nodesUi.customRefreshButton.setAttribute('aria-label', nodesUi.customRefreshButton.title);
      }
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
      layers[key] = createProviderLayer(L, map, resolveProvider(provider, nodePrefs));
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
    renderNodes();
    const jobs = [];
    for (const [providerKey, nodes] of Object.entries(PROVIDER_NODES)) {
      const chosenId = nodePrefs[providerKey] || nodes[0]?.id;
      for (const node of nodes) {
        const statusKey = `${providerKey}:${node.id}`;
        setNodeStatus(statusKey, 'testing', '…');
        if (node.id === chosenId) customManager.setProviderStatus(providerKey, 'loading');
        jobs.push({ statusKey, providerKey: node.id === chosenId ? providerKey : '', url: probeUrlFor(node) });
      }
    }
    for (const src of SINGLE_NODE_SOURCES) {
      const statusKey = `single:${src.id}`;
      setNodeStatus(statusKey, 'testing', '…');
      const isBaseProvider = Boolean(PROVIDERS[src.id]);
      if (isBaseProvider) customManager.setProviderStatus(src.id, 'loading');
      jobs.push({ statusKey, providerKey: isBaseProvider ? src.id : '', url: probeUrlFor(src) });
    }
    for (const entry of customManager.entries()) {
      const statusKey = `custom:${entry.id}`;
      setNodeStatus(statusKey, 'testing', '…');
      customManager.setProviderStatus(entry.id, 'loading');
      jobs.push({
        statusKey,
        providerKey: entry.id,
        url: probeUrlFor({ url: entry.url, subdomains: entry.subdomains, presetId: entry.presetId }),
      });
    }
    await runWithConcurrency(jobs, PROBE_CONCURRENCY, async ({ statusKey, providerKey, url }) => {
      if (probeState.status !== 'probing' || probeState.runId !== runId) return;
      const result = url
        ? await probeTileNode(url, { timeoutMs: DEFAULT_PROBE_TIMEOUT_MS, hostProbe: onProbeNode })
        : { ok: false, ms: 0, reason: 'error' };
      if (probeState.status !== 'probing' || probeState.runId !== runId) return;
      const failText = result.reason === 'timeout' ? t('layer.node.timeout') : t('layer.node.failed');
      const lat = result.ok ? latencyState(result.ms) : 'fail';
      const detail = result.ok ? `${result.ms} ms` : failText;
      setNodeStatus(
        statusKey,
        lat,
        result.ok ? formatProbeLatency(result.ms) : failText,
        detail,
      );
      if (providerKey) {
        const mapped = !result.ok ? 'error' : (lat === 'slow' ? 'limited' : 'ready');
        customManager.setProviderStatus(providerKey, mapped, detail);
      }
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
    onEntriesChanged: (list) => {
      nodesUi?.syncCustomSingleNodes?.(list);
      renderNodes();
    },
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
    layer._tvHealthBound = true;
    const bindTarget = (target) => {
      if (!target || typeof target.on !== 'function') return;
      target.on('tileload', () => {
        if (!PROVIDERS[key]?.provider?.custom) customManager.setProviderStatus(key, 'ready');
        if (current !== key) return;
        tileErrorCount = 0;
        if (tileErrorNotifiedKey === key) tileErrorNotifiedKey = '';
        if (!firstTileNotified) {
          firstTileNotified = true;
          onFirstTileLoad?.(key);
        }
      });
      target.on('tileerror', () => {
        if (current !== key) return;
        tileErrorCount += 1;
        if (!PROVIDERS[key]?.provider?.custom && tileErrorCount >= 4) {
          customManager.setProviderStatus(key, 'error');
        }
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
    const changed = key !== current;
    if (changed) {
      if (target.provider.custom) customManager.ensureLayer(key);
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
      else customManager.addButton()?.focus({ preventScroll: true });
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
      currentCategory, providers: PROVIDERS, providerButtons, providerList,
      sourceEmpty, sourceSection,
      updateChoiceButtons: () => updateChoiceButtons({
        categoryButtons, providerButtons, providerLabels, currentCategory, current,
      }),
      renderCustomList: customManager.renderList,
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
    if (currentCategory === 'custom' && Object.keys(LAYERS.custom.providers).length === 0) {
      showCustomView({ focus });
    } else {
      showLayers({ focus, instantLens: true });
      requestAnimationFrame(() => {
        providerList?.querySelector?.('button.selected')?.scrollIntoView?.({ block: 'nearest' });
      });
    }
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
          if (category === 'custom' && Object.keys(LAYERS.custom.providers).length === 0) {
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
        customRefreshButton: view.customRefreshButton,
        nodeButtons: view.nodeButtons,
        nodeStatuses: view.nodeStatuses,
        setSingleNodesExpanded: view.setSingleNodesExpanded,
        updateSingleNodesSummary: view.updateSingleNodesSummary,
        syncCustomSingleNodes: view.syncCustomSingleNodes,
      };
      nodesUi?.syncCustomSingleNodes?.(customManager.entries());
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
  select(initialKey, false);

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
        updateMenuButton, renderTileCache,
        renderMenu: () => renderMenu({ instantLens: true }),
      });
      nodesUi?.syncCustomSingleNodes?.(customManager.entries());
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
  let lastVisible = null;
  let lastNeedle = '';
  let lastReadout = '';
  let lastRotated = null;
  let lastTitleKey = '';

  function render(forceTitle = false) {
    if (!bar || !button) return;
    if (lastVisible !== visible) {
      lastVisible = visible;
      bar.hidden = !visible;
    }
    if (needle) {
      const nextNeedle = `rotate(${latest.needleDeg.toFixed(1)} 18 18)`;
      if (nextNeedle !== lastNeedle) {
        lastNeedle = nextNeedle;
        needle.setAttribute('transform', nextNeedle);
      }
    }
    const rotated = Boolean(latest.isRotated);
    if (readout) {
      const nextReadout = rotated ? `${latest.heading}°` : 'N';
      if (nextReadout !== lastReadout) {
        lastReadout = nextReadout;
        readout.textContent = nextReadout;
      }
    }
    if (lastRotated !== rotated) {
      lastRotated = rotated;
      button.classList.toggle('is-rotated', rotated);
    }
    const nextTitleKey = rotated ? `${latest.dir}:${latest.heading}` : 'N';
    if (forceTitle || nextTitleKey !== lastTitleKey) {
      lastTitleKey = nextTitleKey;
      const dirName = t(`map3d.dir.${latest.dir}`);
      const title = isMobilePlatform()
        ? t('mobile.map3dCompassTouch')
        : (rotated
          ? t('map3d.compassHeading', { dir: dirName, deg: latest.heading })
          : t('map3d.compassNorth'));
      button.title = title;
      button.setAttribute('aria-label', title);
    }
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
      render(true);
      return bar;
    },
  });
  control = new Control();
  map.addControl(control);

  return {
    setVisible(next) {
      visible = Boolean(next);
      render(false);
    },
    update(state) {
      if (!state) return;
      latest = state;
      render(false);
    },
    relabel: () => render(true),
    destroy() {
      control?.remove();
      control = null;
      bar = null;
      button = null;
      needle = null;
      readout = null;
      lastVisible = null;
      lastNeedle = '';
      lastReadout = '';
      lastRotated = null;
      lastTitleKey = '';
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
  toggle.append(iconElement('info', { size: 12 }));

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

/**
 * Normalizes a compass heading angle into `[0, 360)`.
 * @param {number} raw
 * @returns {number | null}
 */
export function normalizeHeadingDeg(raw) {
  if (!Number.isFinite(raw)) return null;
  const mod = raw % 360;
  return mod < 0 ? mod + 360 : mod;
}

/**
 * Exponentially smooths compass heading angles across the 0/360 degree wraparound boundary.
 * @param {number | null} prev
 * @param {number} next
 * @param {number} [alpha]
 * @returns {number}
 */
export function smoothHeadingDeg(prev, next, alpha = 0.28) {
  const target = normalizeHeadingDeg(next) ?? 0;
  if (prev === null || !Number.isFinite(prev)) return target;
  const cur = normalizeHeadingDeg(prev) ?? 0;
  const delta = ((target - cur + 540) % 360) - 180;
  return normalizeHeadingDeg(cur + delta * alpha) ?? target;
}

/**
 * Computes distance to the closest point on the route and remaining distance to the route finish.
 * Uses coarse-to-fine sampling on very dense tracks so updates stay sub-millisecond on mobile.
 * @param {number} lat
 * @param {number} lon
 * @param {{ tracks?: Array<{ points: Array<{ lat: number, lon: number }>, cumulative?: number[], startMeters?: number }>, totalMeters?: number } | null | undefined} routeModel
 * @param {{ hasProgressed?: boolean }} [options]
 * @returns {{ offRouteMeters: number, alongMeters: number, remainingMeters: number, totalMeters: number, isOffRoute: boolean } | null}
 */
export function computeGpsRouteMetrics(lat, lon, routeModel, { hasProgressed = false } = {}) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !routeModel || !Array.isArray(routeModel.tracks)) {
    return null;
  }
  const totalMeters = Math.max(0, Number(routeModel.totalMeters) || 0);
  const pos = { lat, lon };
  let totalPoints = 0;
  for (const trk of routeModel.tracks) totalPoints += trk?.points?.length || 0;
  if (totalPoints === 0) return null;

  const stride = totalPoints > 2400 ? Math.max(1, Math.floor(totalPoints / 1200)) : 1;
  let bestDist = Infinity;
  let bestTrackIdx = -1;
  let bestPtIdx = -1;

  for (let ti = 0; ti < routeModel.tracks.length; ti += 1) {
    const pts = routeModel.tracks[ti]?.points;
    if (!pts || pts.length === 0) continue;
    for (let pi = 0; pi < pts.length; pi += stride) {
      const d = distanceMeters(pos, pts[pi]);
      if (d < bestDist) {
        bestDist = d;
        bestTrackIdx = ti;
        bestPtIdx = pi;
      }
    }
    const lastIdx = pts.length - 1;
    if (lastIdx % stride !== 0) {
      const d = distanceMeters(pos, pts[lastIdx]);
      if (d < bestDist) {
        bestDist = d;
        bestTrackIdx = ti;
        bestPtIdx = lastIdx;
      }
    }
  }

  if (bestTrackIdx < 0 || bestPtIdx < 0 || !Number.isFinite(bestDist)) return null;

  if (stride > 1) {
    const pts = routeModel.tracks[bestTrackIdx].points;
    const from = Math.max(0, bestPtIdx - stride);
    const to = Math.min(pts.length - 1, bestPtIdx + stride);
    for (let pi = from; pi <= to; pi += 1) {
      const d = distanceMeters(pos, pts[pi]);
      if (d < bestDist) {
        bestDist = d;
        bestPtIdx = pi;
      }
    }
  }

  const bestTrack = routeModel.tracks[bestTrackIdx];
  const startMeters = Number(bestTrack.startMeters) || 0;
  const cum = Array.isArray(bestTrack.cumulative) ? Number(bestTrack.cumulative[bestPtIdx]) || 0 : 0;
  let alongMeters = Math.max(0, Math.min(totalMeters, startMeters + cum));
  let remainingMeters = Math.max(0, totalMeters - alongMeters);
  let offRouteMeters = bestDist;

  // On closed-loop routes, a GPS fix right at the trailhead can drift slightly closer to the finish point
  // than the start point; avoid prematurely reporting "near finish" before the hiker has actually left start.
  if (!hasProgressed && totalMeters >= 300 && remainingMeters <= 45) {
    const firstPt = routeModel.tracks.find((trk) => trk?.points?.length > 0)?.points?.[0];
    if (firstPt) {
      const distToStart = distanceMeters(pos, firstPt);
      if (distToStart <= 45) {
        alongMeters = 0;
        remainingMeters = totalMeters;
        offRouteMeters = distToStart;
      }
    }
  }

  return {
    offRouteMeters,
    alongMeters,
    remainingMeters,
    totalMeters,
    isOffRoute: offRouteMeters >= 50,
  };
}

/**
 * Mobile web live GPS location control ("My Location") using `navigator.geolocation.watchPosition`.
 * Cycles between Off -> Locate -> Follow + Compass Heading Cone, shows off-route & remaining distance,
 * and keeps the screen awake via Screen Wake Lock while active.
 *
 * @param {{
 *   L: any,
 *   map: any,
 *   el: any,
 *   t: any,
 *   formatDistance?: ((meters: number) => string) | null,
 *   getRouteModel?: (() => any) | null,
 *   showToast?: any,
 *   onBeforeStart?: (() => void) | null,
 * }} options
 */
export function createMobileGpsControl({
  L,
  map,
  el,
  t,
  formatDistance = null,
  getRouteModel = null,
  showToast,
  onBeforeStart = null,
}) {
  /** @type {'off' | 'locate' | 'follow'} */
  let mode = 'off';
  let watchId = null;
  let centeredOnce = false;
  let hasLeftStart = false;
  let button = null;
  let group = null;
  let halo = null;
  let dotMarker = null;
  let hudPill = null;
  let hudDot = null;
  let hudText = null;
  let hudClose = null;
  let lastCoords = null;
  /** @type {number | null} */
  let smoothedHeading = null;
  /** @type {AbortController | null} */
  let compassLifecycle = null;
  /** @type {any} */
  let wakeLockSentinel = null;
  /** @type {AbortController | null} */
  let wakeLifecycle = null;

  function syncButton() {
    if (!button) return;
    const active = mode !== 'off';
    const following = mode === 'follow';
    button.classList.toggle('active', active);
    button.classList.toggle('is-following', following);
    button.classList.toggle('is-locating', active && !centeredOnce);
    button.setAttribute('aria-pressed', String(active));
    setIcon(button, following ? 'navigation' : 'center-point', { size: 16 });
    const labelKey = mode === 'follow'
      ? 'mobile.gpsFollowTitle'
      : (mode === 'locate' ? 'mobile.gpsLocateTitle' : 'mobile.gpsTitle');
    const label = t(labelKey);
    button.title = label;
    button.setAttribute('aria-label', label);
  }

  function applyHeadingToMarker() {
    const markerEl = dotMarker?.getElement?.();
    if (!markerEl) return;
    const cone = markerEl.querySelector('.mobile-gps-cone');
    if (!cone) return;
    if (smoothedHeading === null) {
      cone.classList.remove('is-visible');
      return;
    }
    cone.style.setProperty('--gps-heading', `${smoothedHeading.toFixed(1)}deg`);
    cone.classList.add('is-visible');
  }

  function renderHud() {
    if (!hudPill || !hudText || !hudDot) return;
    if (mode === 'off' || !lastCoords) {
      hudPill.hidden = true;
      return;
    }
    const routeModel = getRouteModel?.();
    const metrics = computeGpsRouteMetrics(lastCoords.lat, lastCoords.lon, routeModel, { hasProgressed: hasLeftStart });
    if (!metrics || !formatDistance) {
      hudPill.hidden = true;
      return;
    }
    if (!hasLeftStart && metrics.alongMeters >= 150 && metrics.remainingMeters >= 150) {
      hasLeftStart = true;
    }
    hudPill.classList.toggle('is-off-route', metrics.isOffRoute);
    if (metrics.remainingMeters <= 35 && !metrics.isOffRoute) {
      hudText.textContent = t('mobile.gpsArrived');
    } else {
      const key = metrics.isOffRoute ? 'mobile.gpsOffRoute' : 'mobile.gpsOnRoute';
      hudText.textContent = t(key, {
        off: formatDistance(metrics.offRouteMeters),
        rem: formatDistance(metrics.remainingMeters),
      });
    }
    hudPill.hidden = false;
  }

  function ensureHud() {
    if (hudPill || typeof document === 'undefined') return;
    hudPill = el('div', 'mobile-gps-hud');
    hudPill.hidden = true;
    hudDot = el('span', 'mobile-gps-hud-dot');
    hudDot.setAttribute('aria-hidden', 'true');
    hudText = el('span', 'mobile-gps-hud-text');
    hudClose = el('button', 'mobile-gps-hud-close');
    hudClose.type = 'button';
    hudClose.append(iconElement('close', { size: 12 }));
    hudClose.title = t('mobile.gpsActiveTitle');
    hudClose.setAttribute('aria-label', t('mobile.gpsActiveTitle'));
    hudClose.addEventListener('click', (event) => {
      event.stopPropagation();
      stop(true);
    });
    hudPill.append(hudDot, hudText, hudClose);
    document.body.append(hudPill);
  }

  const isModeOff = () => mode === 'off';

  async function acquireWakeLock() {
    if (isModeOff() || typeof navigator === 'undefined') return;
    const wl = /** @type {any} */ (navigator).wakeLock;
    if (!wl || typeof wl.request !== 'function' || wakeLockSentinel) return;
    try {
      const sentinel = await wl.request('screen');
      if (isModeOff()) {
        sentinel.release?.().catch(() => {});
        return;
      }
      wakeLockSentinel = sentinel;
      sentinel.addEventListener?.('release', () => {
        if (wakeLockSentinel === sentinel) wakeLockSentinel = null;
      }, { once: true });
    } catch {
      // Ignore wake lock rejection on unsupported browsers or low-battery mode.
    }
  }

  function releaseWakeLock() {
    wakeLifecycle?.abort();
    wakeLifecycle = null;
    if (wakeLockSentinel) {
      const s = wakeLockSentinel;
      wakeLockSentinel = null;
      s.release?.().catch(() => {});
    }
  }

  function startWakeLock() {
    if (wakeLifecycle) return;
    wakeLifecycle = new AbortController();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && mode !== 'off') {
        void acquireWakeLock();
      }
    }, { signal: wakeLifecycle.signal });
    void acquireWakeLock();
  }

  function handleCompassEvent(event) {
    if (mode === 'off') return;
    let raw = null;
    if (typeof event.webkitCompassHeading === 'number' && Number.isFinite(event.webkitCompassHeading)) {
      raw = event.webkitCompassHeading;
    } else if (typeof event.alpha === 'number' && Number.isFinite(event.alpha)) {
      const screenAngle = Number(window.screen?.orientation?.angle ?? 0) || 0;
      raw = 360 - event.alpha + screenAngle;
    }
    const normalized = normalizeHeadingDeg(raw);
    if (normalized === null) return;
    smoothedHeading = smoothHeadingDeg(smoothedHeading, normalized);
    applyHeadingToMarker();
  }

  function startCompassListeners() {
    if (compassLifecycle || typeof window === 'undefined') return;
    compassLifecycle = new AbortController();
    const sig = compassLifecycle.signal;
    const onAbs = (event) => handleCompassEvent(event);
    const onRel = (event) => {
      if (event.absolute === true || typeof event.webkitCompassHeading === 'number') {
        handleCompassEvent(event);
      }
    };
    window.addEventListener('deviceorientationabsolute', onAbs, { passive: true, signal: sig });
    window.addEventListener('deviceorientation', onRel, { passive: true, signal: sig });
  }

  function requestCompassIfNeeded() {
    if (typeof window === 'undefined') return;
    const DevOri = /** @type {any} */ (window.DeviceOrientationEvent);
    if (DevOri && typeof DevOri.requestPermission === 'function') {
      DevOri.requestPermission()
        .then((res) => { if (res === 'granted' && mode !== 'off') startCompassListeners(); })
        .catch(() => {});
    } else {
      startCompassListeners();
    }
  }

  function stopCompassListeners() {
    compassLifecycle?.abort();
    compassLifecycle = null;
    smoothedHeading = null;
  }

  function clearLayers() {
    if (group) {
      map.removeLayer(group);
      group = null;
      halo = null;
      dotMarker = null;
    }
  }

  const onMapDragStart = () => {
    if (mode !== 'follow') return;
    mode = 'locate';
    syncButton();
    showToast?.(t('mobile.gpsFollowPaused'), 2000);
  };

  function stop(notify = false) {
    if (watchId !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchId);
    }
    watchId = null;
    const wasActive = mode !== 'off';
    mode = 'off';
    centeredOnce = false;
    hasLeftStart = false;
    lastCoords = null;
    map.off('dragstart', onMapDragStart);
    stopCompassListeners();
    releaseWakeLock();
    clearLayers();
    if (hudPill) hudPill.hidden = true;
    syncButton();
    if (notify && wasActive) {
      showToast?.(t('mobile.gpsStopped'), 2000);
    }
  }

  function updateMarker(lat, lon, accuracy, gpsHeading) {
    lastCoords = { lat, lon };
    if (smoothedHeading === null && Number.isFinite(gpsHeading) && gpsHeading >= 0) {
      smoothedHeading = normalizeHeadingDeg(gpsHeading);
    }
    if (!group) {
      group = L.layerGroup().addTo(map);
      halo = L.circle([lat, lon], {
        radius: Math.max(8, Math.min(accuracy || 20, 2000)),
        color: '#2563eb',
        weight: 1,
        opacity: 0.32,
        fillColor: '#3b82f6',
        fillOpacity: 0.14,
        interactive: false,
      }).addTo(group);
      const icon = L.divIcon({
        className: 'mobile-gps-marker',
        html: '<span class="mobile-gps-cone" aria-hidden="true"></span><span class="mobile-gps-dot" aria-hidden="true"></span>',
        iconSize: [48, 48],
        iconAnchor: [24, 24],
      });
      dotMarker = L.marker([lat, lon], {
        icon,
        interactive: false,
        keyboard: false,
        zIndexOffset: 900,
      }).addTo(group);
    } else {
      halo?.setLatLng([lat, lon]);
      if (Number.isFinite(accuracy) && accuracy > 0) {
        halo?.setRadius(Math.max(8, Math.min(accuracy, 2000)));
      }
      dotMarker?.setLatLng([lat, lon]);
    }
    applyHeadingToMarker();
    ensureHud();
    renderHud();
  }

  function startWatch() {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      showToast?.(t('mobile.gpsUnsupported'), 3200, 'warn');
      return false;
    }
    onBeforeStart?.();
    centeredOnce = false;
    map.on('dragstart', onMapDragStart);
    startWakeLock();
    requestCompassIfNeeded();
    showToast?.(t('mobile.gpsLocating'), 2200);
    watchId = navigator.geolocation.watchPosition(
      (pos) => {
        if (mode === 'off') return;
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
        updateMarker(lat, lon, pos.coords.accuracy, pos.coords.heading);
        if (!centeredOnce || mode === 'follow') {
          const isFirst = !centeredOnce;
          centeredOnce = true;
          syncButton();
          const targetZoom = isFirst ? Math.max(map.getZoom(), 15) : map.getZoom();
          map.setView([lat, lon], targetZoom, { animate: true });
        }
      },
      (err) => {
        stop(false);
        const denied = err && err.code === 1;
        showToast?.(t(denied ? 'mobile.gpsDenied' : 'mobile.gpsFailed'), 3800, 'warn');
      },
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 15000 },
    );
    return true;
  }

  function cycleMode() {
    if (mode === 'off') {
      mode = 'locate';
      syncButton();
      if (!startWatch()) {
        mode = 'off';
        syncButton();
      }
      return;
    }
    if (mode === 'locate') {
      mode = 'follow';
      requestCompassIfNeeded();
      syncButton();
      if (lastCoords) {
        map.setView([lastCoords.lat, lastCoords.lon], Math.max(map.getZoom(), 15), { animate: true });
      }
      showToast?.(t('mobile.gpsFollowOn'), 2600);
      return;
    }
    stop(true);
  }

  const Control = L.Control.extend({
    options: { position: 'topleft' },
    onAdd() {
      const bar = el('div', 'locate-switch leaflet-bar mobile-gps-switch');
      button = el('button', 'mobile-gps-btn');
      button.type = 'button';
      button.append(iconElement('center-point', { size: 16 }));
      button.addEventListener('click', (event) => {
        L.DomEvent.stop(event);
        cycleMode();
      });
      syncButton();
      bar.append(button);
      L.DomEvent.disableClickPropagation(bar);
      L.DomEvent.disableScrollPropagation(bar);
      return bar;
    },
  });

  const control = new Control().addTo(map);
  return {
    control,
    relabel() {
      syncButton();
      if (hudClose) {
        const label = t('mobile.gpsActiveTitle');
        hudClose.title = label;
        hudClose.setAttribute('aria-label', label);
      }
      renderHud();
    },
    refreshUnits: renderHud,
    stop: () => stop(false),
    destroy() {
      stop(false);
      hudPill?.remove();
      hudPill = null;
      map.removeControl(control);
    },
  };
}
