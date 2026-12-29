import {
  CUSTOM_CATEGORIES,
  CUSTOM_LIMITS,
  normalizeCustomCategory,
  presetDefaultCategory,
  validateTemplate,
} from './custom-layers.js?v=aa8ce130';
import { readStored, writeStored } from './storage.js?v=aa8ce130';
import { isChinese } from './i18n.js?v=aa8ce130';
import { iconElement } from './icons.js?v=aa8ce130';
import { BUILTIN_PROVIDERS } from './layer-registry.js?v=aa8ce130';
import { PRESET_REGIONS, REGIONAL_PRESETS } from './regional-presets-data.js?v=aa8ce130';
export { PRESET_REGIONS, REGIONAL_PRESETS };

const AUTO_CAT_STORAGE_KEY = 'customAutoCategorize';

function resolvePresetAttribution(preset) {
  if (!preset) return '';
  if (!isChinese() && 'attributionEn' in preset && preset.attributionEn) {
    return preset.attributionEn;
  }
  return preset.attribution || '';
}

export const KEYED_PRESETS = Object.freeze([
  {
    id: 'tianditu-road',
    labelKey: 'layer.preset.tiandituRoad',
    url: 'https://t{s}.tianditu.gov.cn/vec_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=vec&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk=YOUR_KEY',
    overlayUrl: 'https://t{s}.tianditu.gov.cn/cva_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=cva&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk=YOUR_KEY',
    tileSize: 256,
    minZoom: 1,
    maxZoom: 18,
    subdomains: '01234567',
    attribution: '天地图 · GS(2024)0568号',
    attributionEn: 'Tianditu · GS(2024)0568',
    tms: false,
  },
  {
    id: 'tianditu-sat',
    labelKey: 'layer.preset.tiandituSat',
    url: 'https://t{s}.tianditu.gov.cn/img_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=img&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk=YOUR_KEY',
    overlayUrl: 'https://t{s}.tianditu.gov.cn/cia_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=cia&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk=YOUR_KEY',
    tileSize: 256,
    minZoom: 1,
    maxZoom: 18,
    subdomains: '01234567',
    attribution: '天地图 · GS(2024)0568号',
    attributionEn: 'Tianditu · GS(2024)0568',
    tms: false,
  },
  {
    id: 'tracestrack',
    labelKey: 'layer.preset.tracestrack',
    url: 'https://tile.tracestrack.com/topo__/{z}/{x}/{y}.png?key=YOUR_KEY',
    tileSize: 256,
    minZoom: 1,
    maxZoom: 18,
    subdomains: '',
    attribution: 'Tracestrack / OpenStreetMap',
    tms: false,
  },
  {
    id: 'thunderforest',
    labelKey: 'layer.preset.thunderforest',
    url: 'https://api.thunderforest.com/outdoors/{z}/{x}/{y}.png?apikey=YOUR_KEY',
    tileSize: 256,
    minZoom: 1,
    maxZoom: 19,
    subdomains: '',
    attribution: 'Thunderforest / OpenStreetMap',
    tms: false,
  },
  {
    id: 'stadia',
    labelKey: 'layer.preset.stadia',
    url: 'https://tiles.stadiamaps.com/tiles/stamen_terrain/{z}/{x}/{y}@2x.png?api_key=YOUR_KEY',
    tileSize: 512,
    minZoom: 1,
    maxZoom: 20,
    subdomains: '',
    attribution: 'Stadia Maps / Stamen / OpenStreetMap',
    tms: false,
  },
  {
    id: 'stadia-outdoors',
    labelKey: 'layer.preset.stadiaOutdoors',
    url: 'https://tiles.stadiamaps.com/tiles/outdoors/{z}/{x}/{y}@2x.png?api_key=YOUR_KEY',
    tileSize: 512,
    minZoom: 1,
    maxZoom: 20,
    subdomains: '',
    attribution: 'Stadia Maps / OpenStreetMap',
    tms: false,
  },
  {
    id: 'maptiler',
    labelKey: 'layer.preset.maptiler',
    url: 'https://api.maptiler.com/maps/outdoor/{z}/{x}/{y}.png?key=YOUR_KEY',
    tileSize: 256,
    minZoom: 1,
    maxZoom: 19,
    subdomains: '',
    attribution: 'MapTiler / OpenStreetMap',
    tms: false,
  },
  {
    id: 'mapy-outdoor',
    labelKey: 'layer.preset.mapyOutdoor',
    url: 'https://api.mapy.com/v1/maptiles/outdoor/256/{z}/{x}/{y}?apikey=YOUR_KEY',
    tileSize: 256,
    minZoom: 1,
    maxZoom: 19,
    subdomains: '',
    attribution: 'Mapy.com / Seznam.cz',
    tms: false,
  },
  {
    id: 'nz-linz',
    labelKey: 'layer.preset.nzLinz',
    url: 'https://tiles-a.data-cdn.linz.govt.nz/services;key=YOUR_KEY/tiles/v4/layer=50767/EPSG:3857/{z}/{x}/{y}.png',
    tileSize: 256,
    minZoom: 5,
    maxZoom: 16,
    subdomains: '',
    attribution: 'LINZ',
    tms: false,
  },
]);

/**
 * Custom tile-source form. Keeps field normalisation and validation separate from layer selection state.
 * @param {{
 *   el: any, t: any, onCancel: any, onSubmit: any,
 *   onQuickAdd?: ((preset: any) => boolean | void) | null,
 *   getSavedPresetIds?: (() => Set<string>) | null,
 * }} opts
 */
export function createCustomSourceForm({ el, t, onCancel, onSubmit, onQuickAdd = null, getSavedPresetIds = null }) {
  const form = el('form', 'layer-custom-form');
  form.hidden = true;

  let activePresetId = '';
  let initialPresetName = '';
  let activeOverlayUrl = '';
  let activeCategory = 'custom';
  let autoCategorize = readStored(AUTO_CAT_STORAGE_KEY) !== '0';
  let activeRegion = 'all';
  let activeMode = 'regional';
  let activeKeyedPreset = KEYED_PRESETS[0];

  const modeBar = el('div', 'layer-custom-mode-tabs');
  modeBar.setAttribute('role', 'tablist');
  const modeButtons = {};
  for (const [id, labelKey] of [
    ['regional', 'layer.customModeRegional'],
    ['keyed', 'layer.customModeKeyed'],
    ['manual', 'layer.customModeManual'],
  ]) {
    const btn = el('button', `layer-custom-mode-tab${id === activeMode ? ' active' : ''}`, t(labelKey));
    btn.type = 'button';
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', String(id === activeMode));
    btn.dataset.customMode = id;
    btn.dataset.labelKey = labelKey;
    btn.addEventListener('click', () => setMode(id));
    modeButtons[id] = btn;
    modeBar.append(btn);
  }
  form.append(modeBar);

  // --- Mode 1: Regional key-free presets (search + auto-categorize pill + region tabs + 1-click quick add) ---
  const regionalPane = el('div', 'layer-custom-mode-pane');
  regionalPane.dataset.customPane = 'regional';

  const searchRow = el('div', 'layer-custom-search-row');
  const searchInput = /** @type {HTMLInputElement} */ (el('input', 'layer-custom-search'));
  searchInput.type = 'search';
  searchInput.placeholder = t('layer.customSearchPlaceholder');
  searchInput.setAttribute('aria-label', t('layer.customSearchPlaceholder'));
  searchInput.dataset.placeholderKey = 'layer.customSearchPlaceholder';
  searchInput.dataset.customPresetSearch = '';

  const autoCatBtn = el('button', 'layer-custom-autocat-pill');
  autoCatBtn.type = 'button';
  autoCatBtn.dataset.customAutoCategorize = '';
  const autoCatDot = el('span', 'layer-custom-autocat-dot');
  autoCatDot.setAttribute('aria-hidden', 'true');
  const autoCatLabel = el('span', null, t('layer.customAutoCategorizeShort'));
  autoCatLabel.dataset.labelKey = 'layer.customAutoCategorizeShort';
  autoCatBtn.append(autoCatDot, autoCatLabel);
  function syncAutoCatUi() {
    autoCatBtn.classList.toggle('active', autoCategorize);
    autoCatBtn.setAttribute('aria-pressed', String(autoCategorize));
    autoCatBtn.title = t('layer.customAutoCategorize');
  }
  syncAutoCatUi();
  autoCatBtn.addEventListener('click', () => {
    autoCategorize = !autoCategorize;
    writeStored(AUTO_CAT_STORAGE_KEY, autoCategorize ? '1' : '0');
    syncAutoCatUi();
  });
  searchRow.append(searchInput, autoCatBtn);

  const regionBar = el('div', 'layer-custom-region-tabs');
  regionBar.setAttribute('role', 'tablist');
  regionBar.dataset.osb = 'none';
  const regionButtons = [];
  const allRegions = [
    PRESET_REGIONS[0],
    { id: 'builtin', labelKey: 'layer.region.builtin' },
    ...PRESET_REGIONS.slice(1),
  ];
  const syncRegionBarFade = () => {
    const maxScroll = regionBar.scrollWidth - regionBar.clientWidth;
    regionBar.dataset.fadeLeft = regionBar.scrollLeft > 2 ? '1' : '0';
    regionBar.dataset.fadeRight = maxScroll > 2 && regionBar.scrollLeft < maxScroll - 2 ? '1' : '0';
  };
  regionBar.addEventListener('scroll', syncRegionBarFade, { passive: true });
  regionBar.addEventListener('pointerenter', syncRegionBarFade, { passive: true });
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(syncRegionBarFade).observe(regionBar);
  }
  regionBar.addEventListener('wheel', (event) => {
    if (regionBar.scrollWidth <= regionBar.clientWidth + 1) return;
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    if (!delta) return;
    event.preventDefault();
    event.stopPropagation();
    regionBar.scrollLeft += delta;
    syncRegionBarFade();
  }, { passive: false });

  let dragPointerId = null;
  let dragStartX = 0;
  let dragStartScroll = 0;
  let dragged = false;
  let suppressTabClick = false;
  const endRegionDrag = (event) => {
    if (dragPointerId === null || (event && dragPointerId !== event.pointerId)) return;
    if (dragged) {
      suppressTabClick = true;
      setTimeout(() => { suppressTabClick = false; }, 0);
    }
    const prevId = dragPointerId;
    dragPointerId = null;
    dragged = false;
    regionBar.classList.remove('is-dragging');
    window.removeEventListener('pointerup', endRegionDrag);
    window.removeEventListener('pointercancel', endRegionDrag);
    try {
      if (regionBar.hasPointerCapture?.(prevId)) {
        regionBar.releasePointerCapture(prevId);
      }
    } catch {}
  };
  regionBar.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || regionBar.scrollWidth <= regionBar.clientWidth + 1) return;
    dragPointerId = event.pointerId;
    dragStartX = event.clientX;
    dragStartScroll = regionBar.scrollLeft;
    dragged = false;
    window.addEventListener('pointerup', endRegionDrag);
    window.addEventListener('pointercancel', endRegionDrag);
  });
  regionBar.addEventListener('pointermove', (event) => {
    if (dragPointerId !== event.pointerId) return;
    if ((event.buttons & 1) === 0) {
      endRegionDrag(event);
      return;
    }
    const dx = event.clientX - dragStartX;
    if (!dragged && Math.abs(dx) >= 4) {
      dragged = true;
      regionBar.classList.add('is-dragging');
      try { regionBar.setPointerCapture?.(event.pointerId); } catch {}
    }
    if (dragged) {
      regionBar.scrollLeft = dragStartScroll - dx;
      syncRegionBarFade();
    }
  });
  regionBar.addEventListener('pointerup', endRegionDrag);
  regionBar.addEventListener('pointercancel', endRegionDrag);
  regionBar.addEventListener('click', (event) => {
    if (!suppressTabClick) return;
    event.preventDefault();
    event.stopPropagation();
  }, true);

  for (const region of allRegions) {
    const tab = el('button', `layer-custom-region-tab${region.id === activeRegion ? ' active' : ''}`, t(region.labelKey));
    tab.type = 'button';
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', String(region.id === activeRegion));
    tab.dataset.regionTab = region.id;
    tab.dataset.labelKey = region.labelKey;
    tab.addEventListener('click', () => {
      activeRegion = region.id;
      filterRegionalRows();
      tab.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      syncRegionBarFade();
    });
    regionButtons.push(tab);
    regionBar.append(tab);
  }

  const regionalList = el('div', 'layer-custom-preset-rows');
  const regionalEmpty = el('p', 'layer-custom-preset-empty', t('layer.customSearchEmpty'));
  regionalEmpty.dataset.labelKey = 'layer.customSearchEmpty';
  regionalEmpty.hidden = true;
  const regionalRows = [];
  for (const builtin of BUILTIN_PROVIDERS) {
    const row = el('div', 'layer-custom-preset-row');
    row.dataset.region = 'builtin';
    row.dataset.presetId = builtin.key;
    const labelEl = el('span', 'layer-custom-preset-row-name', t(builtin.provider.label));
    labelEl.dataset.labelKey = builtin.provider.label;
    const addBtn = /** @type {HTMLButtonElement} */ (el('button', 'layer-custom-preset-add', t('layer.customQuickAdd')));
    addBtn.type = 'button';
    addBtn.dataset.presetQuickAdd = builtin.key;
    addBtn.dataset.labelKey = 'layer.customQuickAdd';
    addBtn.addEventListener('click', () => {
      if (addBtn.disabled) return;
      const category = autoCategorize ? builtin.defaultCategory : 'custom';
      if (typeof onQuickAdd === 'function') {
        const ok = onQuickAdd({ builtinKey: builtin.key, category });
        if (ok !== false) refreshQuickAddStates();
      }
    });
    row.append(labelEl, addBtn);
    regionalRows.push({
      row,
      preset: { id: builtin.key, region: 'builtin', attribution: 'Built-in' },
      labelEl,
      addBtn,
    });
    regionalList.append(row);
  }
  for (const preset of REGIONAL_PRESETS) {
    const row = el('div', 'layer-custom-preset-row');
    row.dataset.region = preset.region;
    row.dataset.presetId = preset.id;
    const labelEl = el('span', 'layer-custom-preset-row-name', t(preset.labelKey));
    labelEl.dataset.labelKey = preset.labelKey;
    const addBtn = /** @type {HTMLButtonElement} */ (el('button', 'layer-custom-preset-add', t('layer.customQuickAdd')));
    addBtn.type = 'button';
    addBtn.dataset.presetQuickAdd = preset.id;
    addBtn.dataset.labelKey = 'layer.customQuickAdd';
    addBtn.addEventListener('click', () => {
      if (addBtn.disabled) return;
      const category = autoCategorize ? presetDefaultCategory(preset.id) : 'custom';
      const attribution = resolvePresetAttribution(preset);
      if (typeof onQuickAdd === 'function') {
        const ok = onQuickAdd({ ...preset, presetId: preset.id, name: t(preset.labelKey), attribution, category });
        if (ok === false) showError('limit');
        else refreshQuickAddStates();
      } else {
        fillEntry({ ...preset, presetId: preset.id, name: t(preset.labelKey), attribution, category });
        setMode('manual');
      }
    });
    row.append(labelEl, addBtn);
    regionalRows.push({ row, preset, labelEl, addBtn });
    regionalList.append(row);
  }
  searchInput.addEventListener('input', () => filterRegionalRows());
  regionalPane.append(searchRow, regionBar, regionalList, regionalEmpty);
  form.append(regionalPane);

  function refreshQuickAddStates() {
    const saved = getSavedPresetIds?.() || new Set();
    for (const item of regionalRows) {
      const exists = saved.has(item.preset.id);
      const labelKey = exists ? 'layer.customQuickAdded' : 'layer.customQuickAdd';
      item.addBtn.disabled = exists;
      item.addBtn.dataset.labelKey = labelKey;
      item.addBtn.textContent = t(labelKey);
      item.addBtn.classList.toggle('is-added', exists);
    }
  }

  function filterRegionalRows() {
    const query = searchInput.value.trim().toLocaleLowerCase();
    for (const btn of regionButtons) {
      const isCurrent = btn.dataset.regionTab === activeRegion;
      btn.classList.toggle('active', isCurrent);
      btn.setAttribute('aria-selected', String(isCurrent));
    }
    let visibleCount = 0;
    for (const item of regionalRows) {
      const regionMatch = activeRegion === 'all' || item.preset.region === activeRegion;
      const attribEn = 'attributionEn' in item.preset ? (item.preset.attributionEn || '') : '';
      const text = `${item.labelEl.textContent || ''} ${item.preset.id} ${item.preset.attribution || ''} ${attribEn}`.toLocaleLowerCase();
      const queryMatch = !query || text.includes(query);
      const show = regionMatch && queryMatch;
      item.row.hidden = !show;
      if (show) visibleCount += 1;
    }
    regionalEmpty.hidden = visibleCount > 0;
  }

  // --- Mode 2: Keyed professional API presets (pick preset + paste single API key) ---
  const keyedPane = el('div', 'layer-custom-mode-pane');
  keyedPane.dataset.customPane = 'keyed';
  keyedPane.hidden = true;

  const keyedChipRow = el('div', 'layer-custom-preset-list');
  const keyedChips = [];
  for (const preset of KEYED_PRESETS) {
    const chip = el('button', 'layer-custom-preset-chip', t(preset.labelKey));
    chip.type = 'button';
    chip.dataset.customPreset = preset.id;
    chip.dataset.labelKey = preset.labelKey;
    chip.addEventListener('click', () => {
      selectKeyedPreset(preset);
      apiKeyInput.focus({ preventScroll: true });
    });
    keyedChips.push({ chip, preset });
    keyedChipRow.append(chip);
  }

  const apiKeyWrap = el('label', 'layer-custom-field');
  const apiKeyLabel = el('span', null, t('layer.customApiKeyLabel'));
  apiKeyLabel.dataset.labelKey = 'layer.customApiKeyLabel';
  const apiKeyInput = /** @type {HTMLInputElement} */ (el('input'));
  apiKeyInput.type = 'text';
  apiKeyInput.autocomplete = 'off';
  apiKeyInput.spellcheck = false;
  apiKeyInput.dataset.customApiKey = '';
  apiKeyInput.placeholder = t('layer.customApiKeyPlaceholder');
  apiKeyWrap.append(apiKeyLabel, apiKeyInput);
  const keyedHint = el('p', 'layer-setting-note', t('layer.customApiKeyHint'));
  keyedHint.dataset.labelKey = 'layer.customApiKeyHint';
  keyedPane.append(keyedChipRow, apiKeyWrap, keyedHint);
  form.append(keyedPane);

  function syncKeyedUrl() {
    if (!activeKeyedPreset) return;
    const rawKey = apiKeyInput.value.trim();
    const encodedKey = rawKey ? encodeURIComponent(rawKey) : '';
    const resolvedUrl = encodedKey
      ? activeKeyedPreset.url.replace('YOUR_KEY', encodedKey)
      : activeKeyedPreset.url;
    const rawOverlay = 'overlayUrl' in activeKeyedPreset && typeof activeKeyedPreset.overlayUrl === 'string'
      ? activeKeyedPreset.overlayUrl
      : '';
    const resolvedOverlay = rawOverlay
      ? (encodedKey ? rawOverlay.replace('YOUR_KEY', encodedKey) : rawOverlay)
      : '';
    fillEntry({
      ...activeKeyedPreset,
      presetId: activeKeyedPreset.id,
      name: t(activeKeyedPreset.labelKey),
      attribution: resolvePresetAttribution(activeKeyedPreset),
      url: resolvedUrl,
      overlayUrl: resolvedOverlay,
      category: autoCategorize ? presetDefaultCategory(activeKeyedPreset.id) : 'custom',
    });
    error.hidden = true;
  }

  function selectKeyedPreset(preset) {
    activeKeyedPreset = preset;
    for (const item of keyedChips) {
      const selected = item.preset.id === preset.id;
      item.chip.classList.toggle('active', selected);
      item.chip.setAttribute('aria-pressed', String(selected));
    }
    syncKeyedUrl();
  }
  apiKeyInput.addEventListener('input', syncKeyedUrl);

  // --- Mode 3: Manual custom URL configuration ---
  const manualPane = el('div', 'layer-custom-mode-pane');
  manualPane.dataset.customPane = 'manual';
  manualPane.hidden = true;

  const buildField = (name, labelKey, type = 'text', extra = {}) => {
    const wrap = el('label', 'layer-custom-field');
    const label = el('span', null, t(labelKey));
    label.dataset.labelKey = labelKey;
    const input = el('input');
    input.type = type;
    input.name = name;
    for (const [key, value] of Object.entries(extra)) input.setAttribute(key, value);
    wrap.append(label, input);
    return { wrap, input, label };
  };

  const nameField = buildField('name', 'layer.customName', 'text', {
    maxlength: String(CUSTOM_LIMITS.maxNameLength), required: '',
  });
  const urlField = buildField('url', 'layer.customUrl', 'url', {
    maxlength: String(CUSTOM_LIMITS.maxUrlLength),
    placeholder: 'https://host/{z}/{x}/{y}.png',
    required: '',
  });
  manualPane.append(nameField.wrap, urlField.wrap);

  const categoryWrap = el('div', 'layer-custom-field');
  const categoryLabel = el('span', null, t('layer.customCategoryLabel'));
  categoryLabel.dataset.labelKey = 'layer.customCategoryLabel';
  const categorySeg = el('div', 'layer-custom-cat-seg');
  categorySeg.setAttribute('role', 'radiogroup');
  const categoryButtons = {};
  const categoryLabelKeys = {
    road: 'layer.road',
    terrain: 'layer.terrain',
    satellite: 'layer.satellite',
    custom: 'layer.custom',
  };
  function syncCategoryButtons() {
    for (const [cat, btn] of Object.entries(categoryButtons)) {
      const selected = cat === activeCategory;
      btn.classList.toggle('active', selected);
      btn.setAttribute('aria-checked', String(selected));
    }
  }
  for (const cat of CUSTOM_CATEGORIES) {
    const btn = el('button', 'layer-custom-cat-btn', t(categoryLabelKeys[cat]));
    btn.type = 'button';
    btn.setAttribute('role', 'radio');
    btn.dataset.customCategory = cat;
    btn.dataset.labelKey = categoryLabelKeys[cat];
    btn.addEventListener('click', () => {
      activeCategory = cat;
      syncCategoryButtons();
    });
    categoryButtons[cat] = btn;
    categorySeg.append(btn);
  }
  syncCategoryButtons();
  categoryWrap.append(categoryLabel, categorySeg);
  manualPane.append(categoryWrap);

  const urlHint = el('p', 'layer-setting-note', t('layer.customUrlHint'));
  urlHint.dataset.labelKey = 'layer.customUrlHint';
  manualPane.append(urlHint);

  const urlStatus = el('p', 'layer-custom-url-status');
  urlStatus.dataset.customUrlStatus = '';
  urlStatus.hidden = true;
  manualPane.append(urlStatus);
  form.append(manualPane);
  const error = el('p', 'layer-custom-error', '');
  error.hidden = true;
  error.dataset.customError = '';

  function checkUrl({ autoTileSize = true } = {}) {
    const raw = urlField.input.value.trim();
    if (!raw) {
      urlStatus.hidden = true;
      urlField.input.removeAttribute('data-invalid');
      return null;
    }
    const result = validateTemplate(raw);
    if (result.ok && result.url) {
      urlStatus.hidden = true;
      urlField.input.removeAttribute('data-invalid');
      if (result.url !== raw) urlField.input.value = result.url;
      if (autoTileSize && /(?:%40|@)2x/i.test(result.url)) {
        form.querySelector('[name="tileSize"][value="512"]').checked = true;
      }
      if (autoTileSize && /(?:autonavi\.com|amap\.com|map\.gtimg\.com)/i.test(result.url)) {
        const gcjField = form.querySelector('[name="gcj02"]');
        if (gcjField) gcjField.checked = true;
      }
      return result;
    }
    urlStatus.hidden = false;
    urlStatus.textContent = t({
      empty: 'layer.customInvalidEmpty',
      scheme: 'layer.customInvalidScheme',
      token: 'layer.customInvalidToken',
      space: 'layer.customInvalidSpace',
      syntax: 'layer.customInvalidSyntax',
    }[result.code] || 'layer.customInvalidToken');
    urlField.input.setAttribute('data-invalid', 'true');
    return result;
  }
  urlField.input.addEventListener('input', checkUrl);
  urlField.input.addEventListener('blur', checkUrl);

  const sizeWrap = el('div', 'layer-custom-field');
  const sizeLabel = el('span', null, t('layer.customTileSize'));
  sizeLabel.dataset.labelKey = 'layer.customTileSize';
  sizeWrap.append(sizeLabel);
  const sizeGroup = el('div', 'layer-custom-inline');
  for (const size of CUSTOM_LIMITS.tileSizes) {
    const option = el('label', 'layer-custom-radio');
    const radio = el('input');
    radio.type = 'radio';
    radio.name = 'tileSize';
    radio.value = String(size);
    radio.checked = size === 256;
    option.append(radio, el('span', null, String(size)));
    sizeGroup.append(option);
  }
  sizeWrap.append(sizeGroup);

  const zoomWrap = el('div', 'layer-custom-field');
  const zoomLabel = el('span', null, t('layer.customZoom'));
  zoomLabel.dataset.labelKey = 'layer.customZoom';
  zoomWrap.append(zoomLabel);
  const zoomInline = el('div', 'layer-custom-inline');
  const minZoom = el('input');
  minZoom.type = 'number';
  minZoom.name = 'minZoom';
  minZoom.min = '0';
  minZoom.max = '22';
  minZoom.value = '1';
  const maxZoom = el('input');
  maxZoom.type = 'number';
  maxZoom.name = 'maxZoom';
  maxZoom.min = '0';
  maxZoom.max = '22';
  maxZoom.value = '19';
  zoomInline.append(minZoom, el('span', 'layer-custom-dash', '–'), maxZoom);
  zoomWrap.append(zoomInline);

  const advanced = el('details', 'layer-custom-advanced');
  const advancedSummary = el('summary', 'layer-custom-advanced-summary');
  const advancedChevron = iconElement('chevron-right', { size: 12, className: 'layer-custom-advanced-chevron' });
  const advancedLabel = el('span', 'layer-custom-advanced-label', t('layer.customAdvanced'));
  advancedLabel.dataset.labelKey = 'layer.customAdvanced';
  advancedSummary.append(advancedChevron, advancedLabel);
  const advancedBody = el('div', 'layer-custom-advanced-body');
  advancedBody.append(buildField('subdomains', 'layer.customSubdomains', 'text', {
    maxlength: '16', placeholder: t('layer.customSubdomainsHint'),
  }).wrap);
  advancedBody.append(buildField('attribution', 'layer.customAttribution', 'text', {
    maxlength: String(CUSTOM_LIMITS.maxAttributionLength),
    placeholder: t('layer.customAttributionHint'),
  }).wrap);
  const tmsWrap = el('label', 'layer-custom-field layer-custom-toggle');
  const tmsBox = el('input');
  tmsBox.type = 'checkbox';
  tmsBox.name = 'tms';
  const tmsLabel = el('span', null, t('layer.customTms'));
  tmsLabel.dataset.labelKey = 'layer.customTms';
  tmsWrap.append(tmsBox, tmsLabel);
  const gcjWrap = el('label', 'layer-custom-field layer-custom-toggle');
  const gcjBox = el('input');
  gcjBox.type = 'checkbox';
  gcjBox.name = 'gcj02';
  const gcjLabel = el('span', null, t('layer.customGcj02'));
  gcjLabel.dataset.labelKey = 'layer.customGcj02';
  gcjWrap.append(gcjBox, gcjLabel);
  advancedBody.append(tmsWrap, gcjWrap);
  advanced.append(advancedSummary, advancedBody);

  const basics = el('div', 'layer-custom-basics');
  basics.append(sizeWrap, zoomWrap);
  manualPane.append(basics, advanced);
  form.append(error);

  const formActions = el('div', 'layer-custom-form-actions');
  const saveButton = el('button', 'layer-custom-save', t('layer.customSave'));
  saveButton.type = 'submit';
  saveButton.dataset.customSave = '';
  saveButton.dataset.labelKey = 'layer.customSave';
  const cancelButton = el('button', 'layer-custom-cancel', t('layer.customCancel'));
  cancelButton.type = 'button';
  cancelButton.dataset.labelKey = 'layer.customCancel';
  cancelButton.addEventListener('click', onCancel);
  formActions.append(cancelButton, saveButton);
  form.append(formActions);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (activeMode === 'keyed') {
      if (!apiKeyInput.value.trim()) {
        showError('apikey');
        apiKeyInput.focus({ preventScroll: true });
        return;
      }
      syncKeyedUrl();
    }
    onSubmit();
  });

  function setMode(nextMode) {
    activeMode = nextMode;
    for (const [id, btn] of Object.entries(modeButtons)) {
      const selected = id === activeMode;
      btn.classList.toggle('active', selected);
      btn.setAttribute('aria-selected', String(selected));
    }
    regionalPane.hidden = activeMode !== 'regional';
    keyedPane.hidden = activeMode !== 'keyed';
    manualPane.hidden = activeMode !== 'manual';
    saveButton.hidden = activeMode === 'regional';
    formActions.classList.toggle('is-single', activeMode === 'regional');
    error.hidden = true;
    if (activeMode === 'regional') {
      refreshQuickAddStates();
      filterRegionalRows();
    } else if (activeMode === 'keyed') {
      selectKeyedPreset(activeKeyedPreset || KEYED_PRESETS[0]);
    }
  }

  function value(name) {
    return form.querySelector(`[name="${name}"]`)?.value ?? '';
  }

  function reset() {
    activePresetId = '';
    initialPresetName = '';
    activeOverlayUrl = '';
    activeCategory = 'custom';
    activeRegion = 'all';
    for (const field of form.querySelectorAll('input')) {
      if (field.type === 'checkbox') field.checked = false;
      else if (field.type === 'radio') field.checked = field.value === '256';
      else if (field.name === 'minZoom') field.value = '1';
      else if (field.name === 'maxZoom') field.value = '19';
      else field.value = '';
    }
    syncAutoCatUi();
    syncCategoryButtons();
    urlStatus.hidden = true;
    urlField.input.removeAttribute('data-invalid');
    error.hidden = true;
    modeBar.hidden = false;
    setMode('regional');
    requestAnimationFrame(syncRegionBarFade);
  }

  function fillEntry(entry) {
    activePresetId = entry.presetId || '';
    initialPresetName = activePresetId ? String(entry.name || '').trim() : '';
    activeOverlayUrl = entry.overlayUrl || '';
    activeCategory = normalizeCustomCategory(entry.category);
    syncCategoryButtons();
    const set = (name, next) => {
      const field = form.querySelector(`[name="${name}"]`);
      if (field) field.value = next;
    };
    set('name', entry.name);
    set('url', entry.url);
    set('minZoom', String(entry.minZoom));
    set('maxZoom', String(entry.maxZoom));
    set('subdomains', entry.subdomains);
    set('attribution', entry.attribution);
    const size = form.querySelector(`[name="tileSize"][value="${entry.tileSize}"]`);
    if (size) size.checked = true;
    const tms = form.querySelector('[name="tms"]');
    if (tms) tms.checked = entry.tms;
    const gcj = form.querySelector('[name="gcj02"]');
    if (gcj) gcj.checked = entry.crs === 'gcj02';
    checkUrl({ autoTileSize: false });
  }

  function setEntry(entry) {
    modeBar.hidden = true;
    setMode('manual');
    fillEntry(entry);
  }

  function read(editingId) {
    const url = value('url').trim();
    let overlayUrl = activeOverlayUrl;
    // If editing a paired Tianditu source manually and updating tk=, sync the token into its label overlay URL too.
    if (overlayUrl && /[?&]tk=([^&]+)/i.test(url) && /[?&]tk=([^&]+)/i.test(overlayUrl)) {
      const nextTk = url.match(/[?&]tk=([^&]+)/i)?.[1] || '';
      if (nextTk) overlayUrl = overlayUrl.replace(/([?&]tk=)[^&]+/i, `$1${nextTk}`);
    }
    const name = value('name').trim();
    const renamedPreset = Boolean(activePresetId && initialPresetName && name !== initialPresetName);
    return {
      id: editingId || undefined,
      presetId: renamedPreset ? '' : (activePresetId || undefined),
      name,
      url,
      overlayUrl: overlayUrl || undefined,
      category: activeCategory,
      tileSize: Number(form.querySelector('[name="tileSize"]:checked')?.value || 256),
      minZoom: Number(value('minZoom') || 1),
      maxZoom: Number(value('maxZoom') || 19),
      subdomains: value('subdomains').trim(),
      attribution: value('attribution').trim(),
      tms: Boolean(form.querySelector('[name="tms"]')?.checked),
      crs: form.querySelector('[name="gcj02"]')?.checked ? 'gcj02' : 'wgs84',
    };
  }

  function showError(code) {
    const key = {
      empty: 'layer.customInvalidEmpty',
      scheme: 'layer.customInvalidScheme',
      token: 'layer.customInvalidToken',
      space: 'layer.customInvalidSpace',
      syntax: 'layer.customInvalidSyntax',
      subdomain: 'layer.customSubdomainRequired',
      duplicate: 'layer.customDuplicate',
      name: 'layer.customInvalidName',
      limit: 'layer.customLimit',
      apikey: 'layer.customApiKeyRequired',
    }[code] || 'layer.customInvalidToken';
    error.textContent = t(key);
    error.hidden = false;
  }

  function relabel() {
    searchInput.placeholder = t('layer.customSearchPlaceholder');
    searchInput.setAttribute('aria-label', t('layer.customSearchPlaceholder'));
    apiKeyInput.placeholder = t('layer.customApiKeyPlaceholder');
    syncAutoCatUi();
    refreshQuickAddStates();
    if (activeMode === 'keyed') syncKeyedUrl();
  }

  return {
    form,
    urlStatus,
    error,
    reset,
    read,
    setEntry,
    setMode,
    showError,
    relabel,
    refreshQuickAddStates,
    check: checkUrl,
    focusName: () => {
      if (activeMode === 'regional') searchInput.focus({ preventScroll: true });
      else if (activeMode === 'keyed') apiKeyInput.focus({ preventScroll: true });
      else nameField.input.focus({ preventScroll: true });
    },
  };
}
