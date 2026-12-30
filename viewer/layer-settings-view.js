import { customEntryDisplayName } from './custom-layers.js';
import { iconElement, iconMarkup, setIcon } from './icons.js';
import { MAP_OVERLAYS, PROVIDER_NODES, SINGLE_NODE_SOURCES } from './layer-registry.js';
import { isMobilePlatform } from './mobile-compat.js';

const MULTI_NODE_PROVIDERS = [
  { key: 'road.osm', labelKey: 'layer.osm' },
  { key: 'terrain.openTopo', labelKey: 'layer.openTopo' },
  { key: 'satellite.esri', labelKey: 'layer.esri' },
];

/** Owns the layer menu DOM and returns the controls that the switcher updates. */
export function createLayerSettingsView({
  el, t, layers, categoryIcons,
  onToggle, onBack, onSettings, onNoMap, onClose, onCategory,
  onCustomAdd, onClearCustom, onSubmitCustom, onQuickAddCustom, getSavedPresetIds,
  onToggleTileCache, onSelectTileCacheMaxMb, onSelectTileCacheDays, onClearTileCache,
  onSelectProviderNode, onCheckProviderNodes, onToggleOverlay,
  onToggleOverlayOpacity, onStepOverlayOpacity, onChangeOverlayOpacity, onSelectSettingsTab,
}) {
  const bar = el('div', 'layer-switch leaflet-bar');
  const menuToggle = el('button', 'layer-menu-toggle');
  menuToggle.type = 'button';
  menuToggle.dataset.layer = 'menu';
  menuToggle.setAttribute('aria-haspopup', 'dialog');
  menuToggle.setAttribute('aria-expanded', 'false');
  menuToggle.setAttribute('aria-controls', 'layer-source-menu');
  menuToggle.innerHTML = iconMarkup('layers');
  const menuIcon = menuToggle.firstElementChild;
  const menuLabel = el('span', 'layer-menu-label');
  const menuChevron = iconElement('chevron-down', { size: 12 });
  menuChevron.classList.add('layer-menu-chevron');
  menuToggle.append(menuLabel, menuChevron);
  menuToggle.addEventListener('click', onToggle);
  bar.append(menuToggle);

  const menu = el('div', 'layer-source-menu');
  menu.id = 'layer-source-menu';
  menu.hidden = true;
  menu.setAttribute('role', 'dialog');
  const headingId = 'layer-source-heading';
  menu.setAttribute('aria-labelledby', headingId);
  const header = el('div', 'layer-menu-header');
  const backButton = el('button', 'layer-menu-icon-button layer-menu-back');
  backButton.type = 'button';
  setIcon(backButton, 'chevron-left');
  backButton.hidden = true;
  backButton.title = t('layer.backToLayers');
  backButton.setAttribute('aria-label', t('layer.backToLayers'));
  backButton.addEventListener('click', onBack);
  const menuHeading = el('strong', 'layer-source-heading', t('layer.menuTitle'));
  menuHeading.id = headingId;
  const headerActions = el('div', 'layer-menu-header-actions');
  const settingsButton = el('button', 'layer-menu-icon-button layer-settings-button');
  settingsButton.type = 'button';
  settingsButton.title = t('layer.openSettings');
  settingsButton.setAttribute('aria-label', t('layer.openSettings'));
  setIcon(settingsButton, 'settings');
  settingsButton.addEventListener('click', onSettings);
  const noMapButton = el('button', 'layer-menu-icon-button layer-nomap-button');
  noMapButton.type = 'button';
  noMapButton.dataset.noMap = '';
  noMapButton.setAttribute('role', 'switch');
  noMapButton.setAttribute('aria-checked', 'false');
  noMapButton.title = t('layer.noMapModeHint');
  noMapButton.setAttribute('aria-label', t('layer.noMapMode'));
  setIcon(noMapButton, 'map-grid');
  noMapButton.addEventListener('click', onNoMap);
  const closeButton = el('button', 'layer-menu-icon-button layer-menu-close');
  closeButton.type = 'button';
  setIcon(closeButton, 'close');
  closeButton.title = t('layer.closeMenu');
  closeButton.setAttribute('aria-label', t('layer.closeMenu'));
  closeButton.addEventListener('click', onClose);
  headerActions.append(noMapButton, settingsButton, closeButton);
  header.append(backButton, menuHeading, headerActions);
  menu.append(header);

  const mainView = el('div', 'layer-main-view');
  const typeSection = el('section', 'layer-menu-section');
  const typeHeading = el('span', 'layer-section-label', t('layer.typeHeading'));
  typeHeading.dataset.labelKey = 'layer.typeHeading';
  const typeHeadingRow = el('div', 'layer-section-heading-row');
  const categoryKey = el('kbd', 'control-key', 'Q / E');
  categoryKey.title = t('layer.switchHint');
  categoryKey.setAttribute('aria-label', categoryKey.title);
  typeHeadingRow.append(typeHeading, categoryKey);
  typeSection.append(typeHeadingRow);
  const categoryGrid = el('div', 'layer-category-grid');
  categoryGrid.setAttribute('role', 'radiogroup');
  categoryGrid.setAttribute('aria-label', t('layer.typeHeading'));
  const categoryLens = el('span', 'layer-category-lens');
  categoryLens.setAttribute('aria-hidden', 'true');
  categoryLens.hidden = true;
  categoryGrid.append(categoryLens);
  const categoryButtons = {};
  const categoryLabels = {};
  let lensRaf = 0;

  function syncCategoryLens(activeCategory, { instant = false } = {}) {
    const btn = categoryButtons[activeCategory];
    if (!btn || btn.offsetWidth === 0) {
      categoryLens.hidden = true;
      return;
    }
    const reduced = document.documentElement.classList.contains('is-window-resizing')
      || (typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const shouldSnap = instant || categoryLens.hidden || reduced;
    if (lensRaf) {
      cancelAnimationFrame(lensRaf);
      lensRaf = 0;
    }
    if (shouldSnap) categoryLens.classList.add('is-instant');
    else categoryLens.classList.remove('is-instant');
    categoryLens.hidden = false;
    const maxWidth = categoryGrid.clientWidth;
    const lensLeft = Math.max(0, btn.offsetLeft);
    const lensWidth = maxWidth > 0 ? Math.min(btn.offsetWidth, Math.max(0, maxWidth - lensLeft)) : btn.offsetWidth;
    categoryLens.style.width = `${lensWidth}px`;
    categoryLens.style.transform = `translate3d(${lensLeft}px, 0, 0)`;
    if (shouldSnap) {
      void categoryLens.offsetWidth;
      lensRaf = requestAnimationFrame(() => {
        lensRaf = 0;
        categoryLens.classList.remove('is-instant');
      });
    }
  }
  for (const [category, definition] of Object.entries(layers)) {
    if (definition.settingsOnly) continue;
    const button = el('button', 'layer-category-button');
    button.type = 'button';
    button.setAttribute('role', 'radio');
    button.setAttribute('aria-checked', 'false');
    button.setAttribute('aria-label', t(definition.title));
    button.title = t(definition.title);
    button.dataset.layer = category;
    button.innerHTML = iconMarkup(categoryIcons[category]);
    const label = el('span', 'layer-category-label', t(definition.label));
    button.append(label);
    button.addEventListener('click', () => onCategory(category));
    categoryButtons[category] = button;
    categoryLabels[category] = label;
    categoryGrid.append(button);
  }
  typeSection.append(categoryGrid);
  mainView.append(typeSection);

  const sourceSection = el('section', 'layer-menu-section layer-source-section');
  const sourceHeading = el('span', 'layer-section-label', t('layer.sourceHeading'));
  sourceHeading.dataset.labelKey = 'layer.sourceHeading';
  const sourceHeadingRow = el('div', 'layer-section-heading-row');
  sourceHeadingRow.append(sourceHeading);
  sourceSection.append(sourceHeadingRow);
  const providerList = el('div', 'layer-provider-list');
  providerList.setAttribute('role', 'radiogroup');
  providerList.setAttribute('aria-label', t('layer.sourceHeading'));
  const sourceEmpty = el('p', 'layer-source-empty', t('layer.noMapHint'));
  sourceEmpty.dataset.labelKey = 'layer.noMapHint';
  sourceEmpty.hidden = true;
  sourceSection.append(providerList, sourceEmpty);
  mainView.append(sourceSection);

  const overlaysSection = el('section', 'layer-menu-section layer-overlays-section');
  const overlayRow = el('div', 'layer-overlay-row');
  const overlayLeft = el('div', 'layer-overlay-left');
  const overlayList = el('div', 'layer-overlay-list');
  overlayList.setAttribute('role', 'group');
  overlayList.setAttribute('aria-label', t('layer.overlaysHeading'));
  const overlayButtons = {};
  for (const overlay of MAP_OVERLAYS) {
    const shortKey = `layer.overlay.short.${overlay.id}`;
    const btn = el('button', 'layer-overlay-chip');
    btn.type = 'button';
    btn.dataset.overlay = overlay.id;
    btn.title = t(overlay.labelKey);
    btn.setAttribute('aria-label', btn.title);
    btn.setAttribute('aria-pressed', 'false');
    const icon = iconElement(`overlay-${overlay.id}`, { size: 14, className: 'layer-overlay-icon' });
    const label = el('span', 'layer-overlay-label', t(shortKey));
    label.dataset.labelKey = shortKey;
    btn.append(icon, label);
    btn.addEventListener('click', () => onToggleOverlay?.(overlay.id));
    overlayButtons[overlay.id] = btn;
    overlayList.append(btn);
  }
  const overlayOpacityRow = el('div', 'layer-overlay-opacity');
  overlayOpacityRow.setAttribute('aria-hidden', 'true');
  overlayOpacityRow.inert = true;
  const overlayOpacitySlider = /** @type {HTMLInputElement} */ (el('input', 'layer-overlay-opacity-slider'));
  overlayOpacitySlider.type = 'range';
  overlayOpacitySlider.min = '20';
  overlayOpacitySlider.max = '100';
  overlayOpacitySlider.step = '5';
  overlayOpacitySlider.value = '55';
  overlayOpacitySlider.setAttribute('aria-label', t('layer.overlayOpacity'));
  overlayOpacitySlider.addEventListener('pointerdown', (event) => event.stopPropagation());
  overlayOpacitySlider.addEventListener('input', () => {
    onChangeOverlayOpacity?.(Number(overlayOpacitySlider.value) / 100);
  });
  overlayOpacityRow.append(overlayOpacitySlider);
  overlayLeft.append(overlayList, overlayOpacityRow);

  const overlayOpacityDivider = el('span', 'layer-overlay-divider');
  overlayOpacityDivider.hidden = true;
  overlayOpacityDivider.setAttribute('aria-hidden', 'true');
  const overlayOpacityToggle = el('button', 'layer-overlay-opacity-toggle');
  overlayOpacityToggle.type = 'button';
  overlayOpacityToggle.hidden = true;
  overlayOpacityToggle.title = isMobilePlatform() ? t('layer.overlayOpacity') : t('layer.overlayOpacityHint');
  overlayOpacityToggle.setAttribute('aria-label', t('layer.overlayOpacity'));
  overlayOpacityToggle.setAttribute('aria-expanded', 'false');
  const opacityIcon = iconElement('overlay-opacity', { size: 12, className: 'layer-overlay-icon' });
  const overlayOpacityToggleValue = el('span', 'layer-overlay-opacity-pct', '55%');
  overlayOpacityToggle.append(opacityIcon, overlayOpacityToggleValue);
  overlayOpacityToggle.addEventListener('click', () => onToggleOverlayOpacity?.());
  overlayOpacityToggle.addEventListener('wheel', (event) => {
    event.preventDefault();
    event.stopPropagation();
    onStepOverlayOpacity?.(event.deltaY < 0 ? 0.05 : -0.05);
  }, { passive: false });
  overlayRow.append(overlayLeft, overlayOpacityDivider, overlayOpacityToggle);
  overlaysSection.append(overlayRow);
  mainView.append(overlaysSection);
  menu.append(mainView);

  const settingsView = el('section', 'layer-settings-view');
  settingsView.hidden = true;

  const cacheSection = el('section', 'layer-settings-section layer-cache-section');
  const cacheHeader = el('div', 'layer-cache-header');
  const cacheHeading = el('span', 'layer-cache-heading', t('layer.cacheHeading'));
  cacheHeading.dataset.labelKey = 'layer.cacheHeading';
  const tileCacheToggle = el('button', 'layer-cache-toggle');
  tileCacheToggle.type = 'button';
  tileCacheToggle.dataset.tileCache = 'toggle';
  tileCacheToggle.setAttribute('role', 'switch');
  tileCacheToggle.setAttribute('aria-checked', 'true');
  tileCacheToggle.title = t('layer.cacheToggleHint');
  tileCacheToggle.setAttribute('aria-label', t('layer.cacheToggleHint'));
  tileCacheToggle.addEventListener('click', () => onToggleTileCache?.());
  cacheHeader.append(cacheHeading, tileCacheToggle);

  const tileCacheOptions = el('div', 'layer-cache-options');

  const limitRow = el('div', 'layer-cache-row');
  const limitLabel = el('span', 'layer-cache-label', t('layer.cacheLimit'));
  limitLabel.dataset.labelKey = 'layer.cacheLimit';
  const limitChoices = el('div', 'layer-cache-choices');
  limitChoices.setAttribute('role', 'radiogroup');
  limitChoices.setAttribute('aria-label', t('layer.cacheLimit'));
  const tileCacheLimitButtons = {};
  for (const [mb, text] of [['256', '256 MB'], ['512', '512 MB'], ['2048', '2 GB'], ['0', '\u221e']]) {
    const button = el('button', 'layer-cache-choice', text);
    button.type = 'button';
    button.setAttribute('role', 'radio');
    button.dataset.tileCacheMb = mb;
    button.setAttribute('aria-checked', 'false');
    button.addEventListener('click', () => onSelectTileCacheMaxMb?.(Number(mb)));
    tileCacheLimitButtons[mb] = button;
    limitChoices.append(button);
  }
  limitRow.append(limitLabel, limitChoices);

  const daysRow = el('div', 'layer-cache-row');
  const daysLabel = el('span', 'layer-cache-label', t('layer.cacheRetention'));
  daysLabel.dataset.labelKey = 'layer.cacheRetention';
  const daysChoices = el('div', 'layer-cache-choices');
  daysChoices.setAttribute('role', 'radiogroup');
  daysChoices.setAttribute('aria-label', t('layer.cacheRetention'));
  const tileCacheDaysButtons = {};
  for (const days of ['7', '30', '90', '0']) {
    const button = el('button', 'layer-cache-choice');
    button.type = 'button';
    button.setAttribute('role', 'radio');
    button.dataset.tileCacheDays = days;
    button.setAttribute('aria-checked', 'false');
    button.addEventListener('click', () => onSelectTileCacheDays?.(Number(days)));
    tileCacheDaysButtons[days] = button;
    daysChoices.append(button);
  }
  daysRow.append(daysLabel, daysChoices);
  tileCacheOptions.append(limitRow, daysRow);

  const cacheFooter = el('div', 'layer-cache-footer');
  const tileCacheStatus = el('span', 'layer-cache-status', t('layer.cacheLoading'));
  const tileCacheClearButton = el('button', 'layer-cache-clear');
  tileCacheClearButton.type = 'button';
  tileCacheClearButton.dataset.tileCache = 'clear';
  tileCacheClearButton.title = t('layer.cacheClearTitle');
  tileCacheClearButton.setAttribute('aria-label', t('layer.cacheClearTitle'));
  const tileCacheClearLabel = el('span', 'layer-cache-clear-label', t('layer.cacheClear'));
  tileCacheClearButton.append(iconElement('clear', { size: 12 }), tileCacheClearLabel);
  tileCacheClearButton.addEventListener('click', () => onClearTileCache?.());
  cacheFooter.append(tileCacheStatus, tileCacheClearButton);

  cacheSection.append(cacheHeader, tileCacheOptions, cacheFooter);

  const nodesSection = el('section', 'layer-settings-section layer-nodes-section');
  const nodesHeader = el('div', 'layer-nodes-header');
  const nodesHeading = el('span', 'layer-cache-heading', t('layer.nodesHeading'));
  nodesHeading.dataset.labelKey = 'layer.nodesHeading';
  const nodesCheckButton = el('button', 'layer-nodes-check', t('layer.nodesCheck'));
  nodesCheckButton.type = 'button';
  nodesCheckButton.dataset.nodesCheck = '1';
  nodesCheckButton.title = t('layer.nodesCheckTitle');
  nodesCheckButton.setAttribute('aria-label', nodesCheckButton.title);
  nodesCheckButton.addEventListener('click', () => onCheckProviderNodes?.());
  nodesHeader.append(nodesHeading, nodesCheckButton);

  const nodesBody = el('div', 'layer-nodes-body');
  const nodeButtons = {};
  const nodeStatuses = {};
  for (const group of MULTI_NODE_PROVIDERS) {
    const row = el('div', 'layer-node-group');
    const title = el('span', 'layer-node-group-label', t(group.labelKey));
    title.dataset.labelKey = group.labelKey;
    const nodes = PROVIDER_NODES[group.key] || [];
    const choices = el('div', 'layer-node-choices');
    choices.style.setProperty('--node-cols', String(Math.max(1, nodes.length)));
    choices.setAttribute('role', 'radiogroup');
    nodeButtons[group.key] = {};
    for (const node of nodes) {
      const statusKey = `${group.key}:${node.id}`;
      const descKey = `layer.node.desc.${statusKey}`;
      const btn = el('button', 'layer-node-choice');
      btn.type = 'button';
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', 'false');
      btn.dataset.nodeProvider = group.key;
      btn.dataset.nodeId = node.id;
      btn.title = t(descKey);
      const dot = el('span', 'layer-node-dot');
      dot.dataset.state = 'idle';
      const label = el('span', 'layer-node-label', t(node.labelKey));
      label.dataset.labelKey = node.labelKey;
      const metric = el('span', 'layer-node-metric');
      btn.append(dot, label, metric);
      btn.addEventListener('click', () => onSelectProviderNode?.(group.key, node.id));
      nodeButtons[group.key][node.id] = btn;
      nodeStatuses[statusKey] = { dot, metric, target: btn, descKey };
      choices.append(btn);
    }
    row.append(title, choices);
    nodesBody.append(row);
  }

  const singleRow = el('div', 'layer-node-single-row');
  let singleExpanded = false;
  const singleToggle = el('button', 'layer-node-single-toggle');
  singleToggle.type = 'button';
  singleToggle.setAttribute('aria-expanded', 'false');
  const singleHeading = el(
    'span',
    'layer-node-single-title',
    t('layer.nodesSingleHeading', { count: SINGLE_NODE_SOURCES.length }),
  );
  const singleSummary = el('span', 'layer-node-single-summary', t('layer.nodesSingleIdle'));
  const singleChevron = iconElement('chevron-down', { size: 12, className: 'layer-node-single-chevron' });
  const singleRight = el('span', 'layer-node-single-right');
  singleRight.append(singleSummary, singleChevron);
  singleToggle.append(singleHeading, singleRight);

  const singleList = el('div', 'layer-node-single-list');
  singleList.hidden = true;
  for (const src of SINGLE_NODE_SOURCES) {
    const statusKey = `single:${src.id}`;
    const descKey = `layer.node.desc.${statusKey}`;
    const shortKey = `layer.node.short.${src.id}`;
    const shortText = t(shortKey);
    const labelKey = shortText !== shortKey ? shortKey : src.labelKey;
    const pill = el('div', 'layer-node-single-pill');
    pill.title = t(descKey);
    const label = el('span', 'layer-node-label', t(labelKey));
    label.dataset.labelKey = labelKey;
    const statusWrap = el('span', 'layer-node-single-status');
    const dot = el('span', 'layer-node-dot');
    dot.dataset.state = 'idle';
    const metric = el('span', 'layer-node-metric');
    statusWrap.append(dot, metric);
    pill.append(label, statusWrap);
    nodeStatuses[statusKey] = { dot, metric, target: pill, descKey };
    singleList.append(pill);
  }
  /** @type {string[]} */
  let customSingleKeys = [];
  function syncCustomSingleNodes(customEntries = []) {
    for (const key of customSingleKeys) {
      nodeStatuses[key]?.target?.remove?.();
      delete nodeStatuses[key];
    }
    customSingleKeys = [];
    for (const entry of customEntries || []) {
      if (!entry?.id) continue;
      const statusKey = `custom:${entry.id}`;
      const displayName = customEntryDisplayName(entry, t);
      const pill = el('div', 'layer-node-single-pill');
      pill.dataset.customNode = entry.id;
      let host = '';
      try { host = new URL(entry.url.replaceAll('{s}', 'a')).host; } catch { host = entry.url; }
      pill.title = `${displayName} · ${host}`;
      const label = el('span', 'layer-node-label', displayName);
      const statusWrap = el('span', 'layer-node-single-status');
      const dot = el('span', 'layer-node-dot');
      dot.dataset.state = 'idle';
      const metric = el('span', 'layer-node-metric');
      statusWrap.append(dot, metric);
      pill.append(label, statusWrap);
      nodeStatuses[statusKey] = { dot, metric, target: pill, descKey: '' };
      customSingleKeys.push(statusKey);
      singleList.append(pill);
    }
    updateSingleNodesSummary(false);
  }
  function setSingleNodesExpanded(next) {
    singleExpanded = Boolean(next);
    singleList.hidden = !singleExpanded;
    singleToggle.setAttribute('aria-expanded', String(singleExpanded));
    singleRow.classList.toggle('is-expanded', singleExpanded);
  }
  function updateSingleNodesSummary(probing = false) {
    const allSingleKeys = [
      ...SINGLE_NODE_SOURCES.map((src) => `single:${src.id}`),
      ...customSingleKeys,
    ];
    singleHeading.textContent = t('layer.nodesSingleHeading', { count: allSingleKeys.length });
    if (probing) {
      singleSummary.textContent = t('layer.nodesChecking');
      singleSummary.dataset.state = 'testing';
      return { ok: 0, fail: 0, tested: 0 };
    }
    let ok = 0;
    let fail = 0;
    let tested = 0;
    for (const statusKey of allSingleKeys) {
      const state = nodeStatuses[statusKey]?.dot?.dataset?.state;
      if (state === 'ok' || state === 'warn' || state === 'slow') {
        ok += 1;
        tested += 1;
      } else if (state === 'fail') {
        fail += 1;
        tested += 1;
      }
    }
    if (tested === 0) {
      singleSummary.textContent = t('layer.nodesSingleIdle');
      singleSummary.dataset.state = 'idle';
    } else if (fail > 0) {
      singleSummary.textContent = t('layer.nodesSingleMixed', { ok, fail });
      singleSummary.dataset.state = 'fail';
    } else {
      singleSummary.textContent = t('layer.nodesSingleOk', { ok });
      singleSummary.dataset.state = 'ok';
    }
    return { ok, fail, tested };
  }
  singleToggle.addEventListener('click', () => setSingleNodesExpanded(!singleExpanded));
  singleRow.append(singleToggle, singleList);
  nodesBody.append(singleRow);
  nodesSection.append(nodesHeader, nodesBody);

  const customView = el('section', 'layer-custom-view');
  customView.hidden = true;
  const customHeader = el('div', 'layer-custom-header');
  const customHeaderTitle = el('div', 'layer-custom-header-title');
  const customHeading = el('span', 'layer-section-label', t('layer.customHeading'));
  customHeading.dataset.labelKey = 'layer.customHeading';
  const customCount = el('span', 'layer-custom-count');
  customHeaderTitle.append(customHeading, customCount);
  const customHeaderActions = el('div', 'layer-custom-header-actions');
  const customRefreshButton = /** @type {HTMLButtonElement} */ (el('button', 'layer-custom-refresh-btn'));
  customRefreshButton.type = 'button';
  customRefreshButton.dataset.customRefresh = '';
  customRefreshButton.title = t('layer.nodesCheckTitle');
  customRefreshButton.setAttribute('aria-label', customRefreshButton.title);
  customRefreshButton.append(iconElement('refresh-cw', { size: 12 }));
  customRefreshButton.addEventListener('click', () => onCheckProviderNodes?.());
  const customAddButton = el('button', 'layer-custom-add-btn');
  customAddButton.type = 'button';
  customAddButton.dataset.customAdd = '';
  customAddButton.title = t('layer.customAdd');
  customAddButton.setAttribute('aria-label', customAddButton.title);
  const customAddLabel = el('span', null, t('layer.customAdd'));
  customAddLabel.dataset.labelKey = 'layer.customAdd';
  customAddButton.append(iconElement('plus', { size: 12 }), customAddLabel);
  customAddButton.addEventListener('click', onCustomAdd);
  customHeaderActions.append(customRefreshButton, customAddButton);
  customHeader.append(customHeaderTitle, customHeaderActions);

  const customSection = el('section', 'layer-custom-section');
  const customEmpty = el('div', 'layer-custom-empty');
  const emptyIcon = el('span', 'layer-custom-empty-icon');
  emptyIcon.append(iconElement('layers', { size: 16 }));
  const emptyText = el('p', null, t('layer.customEmpty'));
  emptyText.dataset.labelKey = 'layer.customEmpty';
  const customEmptyAction = el('button', 'layer-custom-empty-action', t('layer.customAdd'));
  customEmptyAction.type = 'button';
  customEmptyAction.dataset.labelKey = 'layer.customAdd';
  customEmptyAction.addEventListener('click', onCustomAdd);
  customEmpty.append(emptyIcon, emptyText, customEmptyAction);
  const customList = el('div', 'layer-custom-list');
  customList.setAttribute('role', 'radiogroup');
  const customFormHost = el('div', 'layer-custom-form-host');
  customFormHost.hidden = true;
  let realCustomForm = null;
  let customFormPromise = null;
  let pendingCustomEntry = null;
  let pendingCustomMode = null;
  let pendingCustomFocus = false;
  function ensureCustomForm() {
    if (realCustomForm) return Promise.resolve(realCustomForm);
    if (!customFormPromise) {
      customFormPromise = import('./layer-custom-form.js').then(({ createCustomSourceForm }) => {
        realCustomForm = createCustomSourceForm({
          el,
          t,
          onCancel: onClearCustom,
          onSubmit: onSubmitCustom,
          onQuickAdd: onQuickAddCustom,
          getSavedPresetIds,
        });
        realCustomForm.form.hidden = false;
        customFormHost.replaceChildren(realCustomForm.form);
        realCustomForm.relabel();
        if (pendingCustomEntry) {
          const entry = pendingCustomEntry;
          pendingCustomEntry = null;
          realCustomForm.setEntry(entry);
        } else if (pendingCustomMode) {
          const mode = pendingCustomMode;
          pendingCustomMode = null;
          realCustomForm.setMode(mode);
        }
        if (pendingCustomFocus && !customFormHost.hidden) {
          pendingCustomFocus = false;
          requestAnimationFrame(() => realCustomForm?.focusName());
        }
        return realCustomForm;
      }).catch((err) => {
        customFormPromise = null;
        throw err;
      });
    }
    return customFormPromise;
  }
  const customForm = {
    form: customFormHost,
    ensureLoaded: () => ensureCustomForm(),
    reset() {
      pendingCustomEntry = null;
      pendingCustomFocus = false;
      realCustomForm?.reset();
    },
    read: (editingId) => (realCustomForm ? realCustomForm.read(editingId) : { name: '', url: '', subdomains: '', crs: 'wgs84' }),
    check: () => (realCustomForm ? realCustomForm.check() : { ok: false, code: 'empty' }),
    setEntry(entry) {
      if (realCustomForm) {
        realCustomForm.setEntry(entry);
      } else {
        pendingCustomEntry = entry;
        ensureCustomForm().catch(() => {});
      }
    },
    setMode(mode) {
      if (realCustomForm) {
        realCustomForm.setMode(mode);
      } else {
        pendingCustomMode = mode;
        ensureCustomForm().catch(() => {});
      }
    },
    showError(code) { realCustomForm?.showError(code); },
    relabel() { realCustomForm?.relabel(); },
    refreshQuickAddStates() { realCustomForm?.refreshQuickAddStates(); },
    focusName() {
      if (realCustomForm) {
        realCustomForm.focusName();
      } else {
        pendingCustomFocus = true;
        ensureCustomForm().catch(() => {});
      }
    },
  };
  customSection.append(customEmpty, customList, customForm.form);
  customView.append(customHeader, customSection);

  const settingsTabs = el('div', 'layer-settings-tabs has-indicator');
  settingsTabs.setAttribute('role', 'tablist');
  const tabIndicator = el('span', 'layer-settings-tab-indicator');
  tabIndicator.setAttribute('aria-hidden', 'true');
  const generalTab = el('button', 'layer-settings-tab active', t('layer.settingsTabGeneral'));
  generalTab.type = 'button';
  generalTab.setAttribute('role', 'tab');
  generalTab.setAttribute('aria-selected', 'true');
  generalTab.dataset.settingsTab = 'general';
  generalTab.dataset.labelKey = 'layer.settingsTabGeneral';
  const nodesTab = el('button', 'layer-settings-tab', t('layer.settingsTabNodes'));
  nodesTab.type = 'button';
  nodesTab.setAttribute('role', 'tab');
  nodesTab.setAttribute('aria-selected', 'false');
  nodesTab.dataset.settingsTab = 'nodes';
  nodesTab.dataset.labelKey = 'layer.settingsTabNodes';
  settingsTabs.append(tabIndicator, generalTab, nodesTab);

  const generalPane = el('div', 'layer-settings-pane');
  generalPane.setAttribute('role', 'tabpanel');
  generalPane.dataset.settingsPane = 'general';
  generalPane.append(customView);

  const nodesPane = el('div', 'layer-settings-pane');
  nodesPane.setAttribute('role', 'tabpanel');
  nodesPane.dataset.settingsPane = 'nodes';
  nodesPane.hidden = true;
  nodesPane.append(nodesSection, cacheSection);

  let activeSettingsTabIndex = 0;
  let tabIndicatorAnim = null;

  function tabShift(idx) {
    return idx === 0 ? 'translateX(0px)' : `translateX(calc(${idx * 100}% + ${idx * 3}px))`;
  }

  function animateTabIndicator(prevIdx, nextIdx) {
    const toX = tabShift(nextIdx);
    if (tabIndicatorAnim) {
      try { tabIndicatorAnim.cancel(); } catch { /* ignore */ }
      tabIndicatorAnim = null;
    }
    tabIndicator.style.transform = toX;
    const reduced = document.documentElement.classList.contains('is-window-resizing')
      || (typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (prevIdx === nextIdx || reduced || typeof tabIndicator.animate !== 'function') return;
    const fromX = tabShift(prevIdx);
    const midPct = ((prevIdx + nextIdx) / 2) * 100;
    const midGap = ((prevIdx + nextIdx) / 2) * 3;
    const midX = `translateX(calc(${midPct}% + ${midGap}px))`;
    const anim = tabIndicator.animate(
      [
        { transform: `${fromX} scaleX(1) scaleY(1)` },
        { transform: `${midX} scaleX(1.08) scaleY(0.86)`, offset: 0.45 },
        { transform: `${toX} scaleX(1) scaleY(1)` },
      ],
      { duration: 180, easing: 'cubic-bezier(0.32, 0.72, 0, 1)', fill: 'none' },
    );
    tabIndicatorAnim = anim;
    const done = () => { if (tabIndicatorAnim === anim) tabIndicatorAnim = null; };
    anim.addEventListener('finish', done, { once: true });
    anim.addEventListener('cancel', done, { once: true });
  }

  function selectSettingsTab(tab) {
    const isGeneral = tab !== 'nodes';
    const nextIdx = isGeneral ? 0 : 1;
    const prevIdx = activeSettingsTabIndex;
    activeSettingsTabIndex = nextIdx;
    generalTab.classList.toggle('active', isGeneral);
    generalTab.setAttribute('aria-selected', String(isGeneral));
    nodesTab.classList.toggle('active', !isGeneral);
    nodesTab.setAttribute('aria-selected', String(!isGeneral));
    animateTabIndicator(prevIdx, nextIdx);
    generalPane.hidden = !isGeneral;
    nodesPane.hidden = isGeneral;
    customView.hidden = !isGeneral;
  }
  generalTab.addEventListener('click', () => {
    selectSettingsTab('general');
    onSelectSettingsTab?.('general');
  });
  nodesTab.addEventListener('click', () => {
    selectSettingsTab('nodes');
    onSelectSettingsTab?.('nodes');
  });

  settingsView.append(settingsTabs, generalPane, nodesPane);
  menu.append(settingsView);
  bar.append(menu);

  return {
    bar, menuToggle, menuIcon, menuLabel, menu, mainView, settingsView, customView,
    menuHeading, backButton, settingsButton, closeButton, noMapButton, categoryKey,
    categoryButtons, categoryLabels, syncCategoryLens, sourceSection, sourceEmpty, providerList,
    customHeader, customCount, customEmpty, customList, customAddButton, customRefreshButton,
    settingsTabs, selectSettingsTab,
    customForm,
    customFormView: customForm,
    tileCacheToggle, tileCacheOptions, tileCacheLimitButtons, tileCacheDaysButtons,
    tileCacheStatus, tileCacheClearButton, tileCacheClearLabel,
    nodesCheckButton, nodeButtons, nodeStatuses, overlayButtons,
    overlayRow, overlayList, overlayOpacityDivider, overlayOpacityToggle, overlayOpacityToggleValue,
    overlayOpacityRow, overlayOpacitySlider,
    setSingleNodesExpanded, updateSingleNodesSummary, syncCustomSingleNodes,
  };
}
