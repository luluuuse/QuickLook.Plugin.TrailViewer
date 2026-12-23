import { CUSTOM_LIMITS, validateTemplate } from './custom-layers.js';

export const PRESET_REGIONS = Object.freeze([
  { id: 'all', labelKey: 'layer.region.all' },
  { id: 'eastAsia', labelKey: 'layer.region.eastAsia' },
  { id: 'europe', labelKey: 'layer.region.europe' },
  { id: 'northAmerica', labelKey: 'layer.region.northAmerica' },
  { id: 'oceania', labelKey: 'layer.region.oceania' },
  { id: 'global', labelKey: 'layer.region.global' },
]);

export const REGIONAL_PRESETS = Object.freeze([
  {
    id: 'gsi',
    region: 'eastAsia',
    labelKey: 'layer.preset.gsi',
    url: 'https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png',
    tileSize: 256,
    minZoom: 4,
    maxZoom: 18,
    subdomains: '',
    attribution: 'GSI Japan',
    tms: false,
  },
  {
    id: 'gsi-photo',
    region: 'eastAsia',
    labelKey: 'layer.preset.gsiPhoto',
    url: 'https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg',
    tileSize: 256,
    minZoom: 2,
    maxZoom: 18,
    subdomains: '',
    attribution: 'GSI Japan',
    tms: false,
  },
  {
    id: 'rudy',
    region: 'eastAsia',
    labelKey: 'layer.preset.rudy',
    url: 'https://tile.happyman.idv.tw/map/moi_osm/{z}/{x}/{y}.png',
    tileSize: 256,
    minZoom: 6,
    maxZoom: 18,
    subdomains: '',
    attribution: 'Taiwan TOPO / OpenStreetMap',
    tms: false,
  },
  {
    id: 'hk-landsd',
    region: 'eastAsia',
    labelKey: 'layer.preset.hkLandsd',
    url: 'https://mapapi.geodata.gov.hk/gs/api/v1.0.0/xyz/basemap/wgs84/{z}/{x}/{y}.png',
    tileSize: 256,
    minZoom: 10,
    maxZoom: 20,
    subdomains: '',
    attribution: 'Lands Department, HKSAR',
    tms: false,
  },
  {
    id: 'amap-road',
    region: 'eastAsia',
    labelKey: 'layer.preset.amapRoad',
    url: 'https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}',
    tileSize: 256,
    minZoom: 3,
    maxZoom: 18,
    subdomains: '1234',
    attribution: '© 高德地图 (GCJ-02)',
    tms: false,
    crs: 'gcj02',
  },
  {
    id: 'amap-sat',
    region: 'eastAsia',
    labelKey: 'layer.preset.amapSat',
    url: 'https://webst0{s}.is.autonavi.com/appmaptile?style=6&x={x}&y={y}&z={z}',
    tileSize: 256,
    minZoom: 3,
    maxZoom: 18,
    subdomains: '1234',
    attribution: '© 高德地图 (GCJ-02)',
    tms: false,
    crs: 'gcj02',
  },
  {
    id: 'swisstopo',
    region: 'europe',
    labelKey: 'layer.preset.swisstopo',
    url: 'https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.pixelkarte-farbe/default/current/3857/{z}/{x}/{y}.jpeg',
    tileSize: 256,
    minZoom: 2,
    maxZoom: 18,
    subdomains: '',
    attribution: 'swisstopo',
    tms: false,
  },
  {
    id: 'swissimage',
    region: 'europe',
    labelKey: 'layer.preset.swissimage',
    url: 'https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/{z}/{x}/{y}.jpeg',
    tileSize: 256,
    minZoom: 2,
    maxZoom: 19,
    subdomains: '',
    attribution: 'swisstopo',
    tms: false,
  },
  {
    id: 'fr-ign',
    region: 'europe',
    labelKey: 'layer.preset.frIgn',
    url: 'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&TILEMATRIXSET=PM&FORMAT=image/png&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}',
    tileSize: 256,
    minZoom: 2,
    maxZoom: 18,
    subdomains: '',
    attribution: 'IGN France',
    tms: false,
  },
  {
    id: 'no-kartverket',
    region: 'europe',
    labelKey: 'layer.preset.noKartverket',
    url: 'https://cache.kartverket.no/v1/wmts/1.0.0/topo/default/webmercator/{z}/{y}/{x}.png',
    tileSize: 256,
    minZoom: 2,
    maxZoom: 18,
    subdomains: '',
    attribution: 'Kartverket',
    tms: false,
  },
  {
    id: 'es-ign',
    region: 'europe',
    labelKey: 'layer.preset.esIgn',
    url: 'https://www.ign.es/wmts/mapa-raster?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=MTN&STYLE=default&TILEMATRIXSET=GoogleMapsCompatible&FORMAT=image/jpeg&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}',
    tileSize: 256,
    minZoom: 2,
    maxZoom: 18,
    subdomains: '',
    attribution: 'IGN Spain',
    tms: false,
  },
  {
    id: 'at-basemap',
    region: 'europe',
    labelKey: 'layer.preset.atBasemap',
    url: 'https://mapsneu.wien.gv.at/basemap/bmaphidpi/normal/google3857/{z}/{y}/{x}.jpeg',
    tileSize: 512,
    minZoom: 2,
    maxZoom: 19,
    subdomains: '',
    attribution: 'basemap.at',
    tms: false,
  },
  {
    id: 'eu-freemap',
    region: 'europe',
    labelKey: 'layer.preset.euFreemap',
    url: 'https://outdoor.tiles.freemap.sk/{z}/{x}/{y}',
    tileSize: 256,
    minZoom: 6,
    maxZoom: 19,
    subdomains: '',
    attribution: 'Freemap Slovakia / OpenStreetMap',
    tms: false,
  },
  {
    id: 'nl-pdok',
    region: 'europe',
    labelKey: 'layer.preset.nlPdok',
    url: 'https://service.pdok.nl/brt/achtergrondkaart/wmts/v2_0/standaard/EPSG:3857/{z}/{x}/{y}.png',
    tileSize: 256,
    minZoom: 6,
    maxZoom: 19,
    subdomains: '',
    attribution: 'PDOK / Kadaster',
    tms: false,
  },
  {
    id: 'de-bkg',
    region: 'europe',
    labelKey: 'layer.preset.deBkg',
    url: 'https://sgx.geodatenzentrum.de/wmts_topplus_open/tile/1.0.0/web/default/WEBMERCATOR/{z}/{y}/{x}.png',
    tileSize: 256,
    minZoom: 1,
    maxZoom: 18,
    subdomains: '',
    attribution: 'BKG / dl-de/by-2-0',
    tms: false,
  },
  {
    id: 'usgs',
    region: 'northAmerica',
    labelKey: 'layer.preset.usgs',
    url: 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}',
    tileSize: 256,
    minZoom: 1,
    maxZoom: 16,
    subdomains: '',
    attribution: 'USGS The National Map',
    tms: false,
  },
  {
    id: 'usgs-classic',
    region: 'northAmerica',
    labelKey: 'layer.preset.usgsClassic',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/USA_Topo_Maps/MapServer/tile/{z}/{y}/{x}',
    tileSize: 256,
    minZoom: 1,
    maxZoom: 15,
    subdomains: '',
    attribution: 'USGS / National Geographic / Esri',
    tms: false,
  },
  {
    id: 'ca-nrcan',
    region: 'northAmerica',
    labelKey: 'layer.preset.caNrcan',
    url: 'https://maps-cartes.services.geo.ca/server2_serveur2/rest/services/BaseMaps/CBMT_CBCT_GEOM_3857/MapServer/tile/{z}/{y}/{x}',
    tileSize: 256,
    minZoom: 2,
    maxZoom: 17,
    subdomains: '',
    attribution: 'Natural Resources Canada',
    tms: false,
  },
  {
    id: 'au-nsw',
    region: 'oceania',
    labelKey: 'layer.preset.auNsw',
    url: 'https://maps.six.nsw.gov.au/arcgis/rest/services/public/NSW_Base_Map/MapServer/tile/{z}/{y}/{x}',
    tileSize: 256,
    minZoom: 6,
    maxZoom: 18,
    subdomains: '',
    attribution: 'NSW Spatial Services',
    tms: false,
  },
  {
    id: 'google-sat',
    region: 'global',
    labelKey: 'layer.preset.googleSat',
    url: 'https://mt{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
    tileSize: 256,
    minZoom: 1,
    maxZoom: 20,
    subdomains: '0123',
    attribution: 'Google',
    tms: false,
  },
  {
    id: 'google-hybrid',
    region: 'global',
    labelKey: 'layer.preset.googleHybrid',
    url: 'https://mt{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}',
    tileSize: 256,
    minZoom: 1,
    maxZoom: 20,
    subdomains: '0123',
    attribution: 'Google',
    tms: false,
  },
  {
    id: 'google-terrain',
    region: 'global',
    labelKey: 'layer.preset.googleTerrain',
    url: 'https://mt{s}.google.com/vt/lyrs=p&x={x}&y={y}&z={z}',
    tileSize: 256,
    minZoom: 1,
    maxZoom: 16,
    subdomains: '0123',
    attribution: 'Google',
    tms: false,
  },
  {
    id: 'carto-dark',
    region: 'global',
    labelKey: 'layer.preset.cartoDark',
    url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png',
    tileSize: 256,
    minZoom: 1,
    maxZoom: 20,
    subdomains: 'abcd',
    attribution: '© OpenStreetMap contributors, © CARTO',
    tms: false,
  },
  {
    id: 'carto-light',
    region: 'global',
    labelKey: 'layer.preset.cartoLight',
    url: 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}@2x.png',
    tileSize: 256,
    minZoom: 1,
    maxZoom: 20,
    subdomains: 'abcd',
    attribution: '© OpenStreetMap contributors, © CARTO',
    tms: false,
  },
]);

export const KEYED_PRESETS = Object.freeze([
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

  // --- Mode 1: Regional key-free presets (search + region tabs + 1-click quick add) ---
  const regionalPane = el('div', 'layer-custom-mode-pane');
  regionalPane.dataset.customPane = 'regional';

  const searchInput = /** @type {HTMLInputElement} */ (el('input', 'layer-custom-search'));
  searchInput.type = 'search';
  searchInput.placeholder = t('layer.customSearchPlaceholder');
  searchInput.setAttribute('aria-label', t('layer.customSearchPlaceholder'));
  searchInput.dataset.customPresetSearch = '';

  const regionBar = el('div', 'layer-custom-region-tabs');
  regionBar.setAttribute('role', 'tablist');
  const regionButtons = [];
  for (const region of PRESET_REGIONS) {
    const tab = el('button', `layer-custom-region-tab${region.id === activeRegion ? ' active' : ''}`, t(region.labelKey));
    tab.type = 'button';
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', String(region.id === activeRegion));
    tab.dataset.regionTab = region.id;
    tab.dataset.labelKey = region.labelKey;
    tab.addEventListener('click', () => {
      activeRegion = region.id;
      filterRegionalRows();
    });
    regionButtons.push(tab);
    regionBar.append(tab);
  }

  const regionalList = el('div', 'layer-custom-preset-rows');
  const regionalEmpty = el('p', 'layer-custom-preset-empty', t('layer.customSearchEmpty'));
  regionalEmpty.dataset.labelKey = 'layer.customSearchEmpty';
  regionalEmpty.hidden = true;
  const regionalRows = [];
  for (const preset of REGIONAL_PRESETS) {
    const row = el('div', 'layer-custom-preset-row');
    row.dataset.region = preset.region;
    row.dataset.presetId = preset.id;
    const labelEl = el('span', 'layer-custom-preset-row-name', t(preset.labelKey));
    labelEl.dataset.labelKey = preset.labelKey;
    const addBtn = /** @type {HTMLButtonElement} */ (el('button', 'layer-custom-preset-add', t('layer.customQuickAdd')));
    addBtn.type = 'button';
    addBtn.dataset.presetQuickAdd = preset.id;
    addBtn.addEventListener('click', () => {
      if (addBtn.disabled) return;
      if (typeof onQuickAdd === 'function') {
        const ok = onQuickAdd({ ...preset, presetId: preset.id, name: t(preset.labelKey) });
        if (ok === false) showError('limit');
      } else {
        fillEntry({ ...preset, presetId: preset.id, name: t(preset.labelKey) });
        setMode('manual');
      }
    });
    row.append(labelEl, addBtn);
    regionalRows.push({ row, preset, labelEl, addBtn });
    regionalList.append(row);
  }
  searchInput.addEventListener('input', () => filterRegionalRows());
  regionalPane.append(searchInput, regionBar, regionalList, regionalEmpty);
  form.append(regionalPane);

  function refreshQuickAddStates() {
    const saved = getSavedPresetIds?.() || new Set();
    for (const item of regionalRows) {
      const exists = saved.has(item.preset.id);
      item.addBtn.disabled = exists;
      item.addBtn.textContent = t(exists ? 'layer.customQuickAdded' : 'layer.customQuickAdd');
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
      const text = `${item.labelEl.textContent || ''} ${item.preset.id} ${item.preset.attribution || ''}`.toLocaleLowerCase();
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
    const resolvedUrl = rawKey
      ? activeKeyedPreset.url.replace('YOUR_KEY', encodeURIComponent(rawKey))
      : activeKeyedPreset.url;
    fillEntry({
      ...activeKeyedPreset,
      presetId: activeKeyedPreset.id,
      name: t(activeKeyedPreset.labelKey),
      url: resolvedUrl,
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
  const advancedSummary = el('summary', 'layer-custom-advanced-summary', t('layer.customAdvanced'));
  advancedSummary.dataset.labelKey = 'layer.customAdvanced';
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
    activeRegion = 'all';
    for (const field of form.querySelectorAll('input')) {
      if (field.type === 'checkbox') field.checked = false;
      else if (field.type === 'radio') field.checked = field.value === '256';
      else if (field.name === 'minZoom') field.value = '1';
      else if (field.name === 'maxZoom') field.value = '19';
      else field.value = '';
    }
    urlStatus.hidden = true;
    urlField.input.removeAttribute('data-invalid');
    error.hidden = true;
    modeBar.hidden = false;
    setMode('regional');
  }

  function fillEntry(entry) {
    activePresetId = entry.presetId || '';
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
    return {
      id: editingId || undefined,
      presetId: activePresetId || undefined,
      name: value('name').trim(),
      url: value('url').trim(),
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
    refreshQuickAddStates();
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
