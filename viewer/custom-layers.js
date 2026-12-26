// User-defined raster sources. The plugin ships no third-party endpoint: the URL template, its availability and
// its licence are the user's own responsibility. Everything here is local validation and local rendering.
import { wgs84ToGcj02 } from './geo.js';

const STORAGE_KEY = 'customLayers';
const MAX_ENTRIES = 20;
const MAX_URL_LENGTH = 2048;
const MAX_NAME_LENGTH = 60;
const MAX_ATTRIBUTION_LENGTH = 200;

const TILE_SIZES = Object.freeze([256, 512]);
const MIN_ZOOM = 0;
const MAX_ZOOM_LIMIT = 22;

export const CUSTOM_CATEGORIES = Object.freeze(['road', 'terrain', 'satellite', 'custom']);

/** @param {unknown} raw */
export function normalizeCustomCategory(raw) {
  const value = String(raw || '').trim().toLowerCase();
  return CUSTOM_CATEGORIES.includes(value) ? value : 'custom';
}

const PRESET_DEFAULT_CATEGORIES = Object.freeze({
  'amap-road': 'road',
  'tianditu-road': 'road',
  'hk-landsd': 'road',
  'at-basemap': 'road',
  'nl-pdok': 'road',
  'carto-dark': 'road',
  'carto-light': 'road',
  gsi: 'terrain',
  rudy: 'terrain',
  swisstopo: 'terrain',
  'fr-ign': 'terrain',
  'no-kartverket': 'terrain',
  'es-ign': 'terrain',
  'eu-freemap': 'terrain',
  'de-bkg': 'terrain',
  usgs: 'terrain',
  'usgs-classic': 'terrain',
  'ca-nrcan': 'terrain',
  'au-nsw': 'terrain',
  'google-terrain': 'terrain',
  'esri-natgeo': 'terrain',
  tracestrack: 'terrain',
  thunderforest: 'terrain',
  stadia: 'terrain',
  'stadia-outdoors': 'terrain',
  maptiler: 'terrain',
  'mapy-outdoor': 'terrain',
  'nz-linz': 'terrain',
  'gsi-photo': 'satellite',
  'amap-sat': 'satellite',
  swissimage: 'satellite',
  'google-sat': 'satellite',
  'google-hybrid': 'satellite',
  'esri-clarity': 'satellite',
  'eox-s2': 'satellite',
  'tianditu-sat': 'satellite',
});

/** @param {string} presetId */
export function presetDefaultCategory(presetId) {
  if (!presetId) return 'custom';
  return Object.hasOwn(PRESET_DEFAULT_CATEGORIES, presetId)
    ? PRESET_DEFAULT_CATEGORIES[presetId]
    : 'custom';
}

/** Placeholders Leaflet needs to build a tile address. */
const REQUIRED_TOKENS = Object.freeze(['{z}', '{x}', '{y}']);

/** Built-in preset metadata used to keep unrenamed preset sources localized across language switches. */
const KNOWN_PRESETS = Object.freeze([
  { id: 'gsi', labelKey: 'layer.preset.gsi', urlMatch: 'cyberjapandata.gsi.go.jp/xyz/std/' },
  { id: 'gsi-photo', labelKey: 'layer.preset.gsiPhoto', urlMatch: 'cyberjapandata.gsi.go.jp/xyz/seamlessphoto/' },
  { id: 'rudy', labelKey: 'layer.preset.rudy', urlMatch: 'tile.happyman.idv.tw/' },
  { id: 'hk-landsd', labelKey: 'layer.preset.hkLandsd', urlMatch: 'mapapi.geodata.gov.hk/gs/api/v1.0.0/xyz/basemap/wgs84/' },
  { id: 'amap-road', labelKey: 'layer.preset.amapRoad', urlMatch: 'is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8' },
  { id: 'amap-sat', labelKey: 'layer.preset.amapSat', urlMatch: 'is.autonavi.com/appmaptile?style=6' },
  { id: 'fr-ign', labelKey: 'layer.preset.frIgn', urlMatch: 'data.geopf.fr/wmts' },
  { id: 'no-kartverket', labelKey: 'layer.preset.noKartverket', urlMatch: 'cache.kartverket.no/v1/wmts/1.0.0/topo/' },
  { id: 'es-ign', labelKey: 'layer.preset.esIgn', urlMatch: 'www.ign.es/wmts/mapa-raster' },
  { id: 'at-basemap', labelKey: 'layer.preset.atBasemap', urlMatch: 'mapsneu.wien.gv.at/basemap/bmaphidpi/' },
  { id: 'eu-freemap', labelKey: 'layer.preset.euFreemap', urlMatch: 'outdoor.tiles.freemap.sk/' },
  { id: 'nl-pdok', labelKey: 'layer.preset.nlPdok', urlMatch: 'service.pdok.nl/brt/achtergrondkaart/' },
  { id: 'de-bkg', labelKey: 'layer.preset.deBkg', urlMatch: 'sgx.geodatenzentrum.de/wmts_topplus_open/' },
  { id: 'usgs', labelKey: 'layer.preset.usgs', urlMatch: 'basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/' },
  { id: 'usgs-classic', labelKey: 'layer.preset.usgsClassic', urlMatch: 'server.arcgisonline.com/ArcGIS/rest/services/USA_Topo_Maps/' },
  { id: 'ca-nrcan', labelKey: 'layer.preset.caNrcan', urlMatch: 'maps-cartes.services.geo.ca/server2_serveur2/rest/services/BaseMaps/CBMT_CBCT_GEOM_3857/' },
  { id: 'au-nsw', labelKey: 'layer.preset.auNsw', urlMatch: 'maps.six.nsw.gov.au/arcgis/rest/services/public/NSW_Base_Map/' },
  { id: 'swisstopo', labelKey: 'layer.preset.swisstopo', urlMatch: 'wmts.geo.admin.ch/1.0.0/ch.swisstopo.pixelkarte-farbe/' },
  { id: 'swissimage', labelKey: 'layer.preset.swissimage', urlMatch: 'wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/' },
  { id: 'google-sat', labelKey: 'layer.preset.googleSat', urlMatch: 'google.com/vt/lyrs=s' },
  { id: 'google-hybrid', labelKey: 'layer.preset.googleHybrid', urlMatch: 'google.com/vt/lyrs=y' },
  { id: 'google-terrain', labelKey: 'layer.preset.googleTerrain', urlMatch: 'google.com/vt/lyrs=p' },
  { id: 'carto-dark', labelKey: 'layer.preset.cartoDark', urlMatch: 'basemaps.cartocdn.com/dark_all/' },
  { id: 'carto-light', labelKey: 'layer.preset.cartoLight', urlMatch: 'basemaps.cartocdn.com/light_all/' },
  { id: 'esri-clarity', labelKey: 'layer.preset.esriClarity', urlMatch: 'clarity.maptiles.arcgis.com/arcgis/rest/services/world_imagery/' },
  { id: 'eox-s2', labelKey: 'layer.preset.eoxS2', urlMatch: 'tiles.maps.eox.at/wmts/1.0.0/s2cloudless' },
  { id: 'esri-natgeo', labelKey: 'layer.preset.esriNatGeo', urlMatch: 'server.arcgisonline.com/arcgis/rest/services/natgeo_world_map/' },
  { id: 'tianditu-road', labelKey: 'layer.preset.tiandituRoad', urlMatch: 'tianditu.gov.cn/vec_w/' },
  { id: 'tianditu-sat', labelKey: 'layer.preset.tiandituSat', urlMatch: 'tianditu.gov.cn/img_w/' },
  { id: 'tracestrack', labelKey: 'layer.preset.tracestrack', urlMatch: 'tile.tracestrack.com/' },
  { id: 'thunderforest', labelKey: 'layer.preset.thunderforest', urlMatch: 'api.thunderforest.com/' },
  { id: 'stadia', labelKey: 'layer.preset.stadia', urlMatch: 'tiles.stadiamaps.com/tiles/stamen_terrain/' },
  { id: 'stadia-outdoors', labelKey: 'layer.preset.stadiaOutdoors', urlMatch: 'tiles.stadiamaps.com/tiles/outdoors/' },
  { id: 'maptiler', labelKey: 'layer.preset.maptiler', urlMatch: 'api.maptiler.com/' },
  { id: 'mapy-outdoor', labelKey: 'layer.preset.mapyOutdoor', urlMatch: 'api.mapy.com/v1/maptiles/outdoor/' },
  { id: 'nz-linz', labelKey: 'layer.preset.nzLinz', urlMatch: 'data-cdn.linz.govt.nz/' },
]);

const PRESET_BY_ID = new Map(KNOWN_PRESETS.map((item) => [item.id, item]));

function detectPresetId(rawPresetId, url) {
  if (rawPresetId === '') return '';
  if (rawPresetId && PRESET_BY_ID.has(rawPresetId)) return rawPresetId;
  const lowerUrl = (url || '').toLocaleLowerCase();
  for (const preset of KNOWN_PRESETS) {
    if (lowerUrl.includes(preset.urlMatch.toLocaleLowerCase())) return preset.id;
  }
  return '';
}

export function customEntryLabelKey(entry) {
  if (!entry) return '';
  const preset = entry.presetId ? PRESET_BY_ID.get(entry.presetId) : null;
  return preset ? preset.labelKey : '';
}

export function customEntryDisplayName(entry, t) {
  const key = customEntryLabelKey(entry);
  return key ? t(key) : (entry?.name || '');
}

function clampInt(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.round(number)));
}

function cleanText(value, max) {
  // Strip C0 controls one code point at a time; a character class would trip no-control-regex.
  let text = String(value ?? '');
  for (let code = 0; code < 0x20; code += 1) {
    text = text.split(String.fromCharCode(code)).join(' ');
  }
  return text.trim().slice(0, max);
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[character]));
}

/**
 * Only HTTPS templates are accepted because the viewer CSP permits HTTPS images only. A javascript: or data:
 * template would either be blocked or, worse, be a way to smuggle something else in.
 */
export function validateTemplate(url) {
  const text = cleanText(url, MAX_URL_LENGTH)
    .replace(/\{\s*\$([xyz])\s*\}/gi, (_, token) => `{${token.toLowerCase()}}`);
  if (!text) return { ok: false, code: 'empty' };
  if (!/^https:\/\//i.test(text)) return { ok: false, code: 'scheme' };
  for (const token of REQUIRED_TOKENS) {
    if (!text.includes(token)) return { ok: false, code: 'token' };
  }
  if (/\s/.test(text)) return { ok: false, code: 'space' };
  try {
    const sample = text
      .replaceAll('{z}', '1')
      .replaceAll('{x}', '2')
      .replaceAll('{y}', '3')
      .replaceAll('{s}', 'a');
    new URL(sample);
  } catch {
    return { ok: false, code: 'syntax' };
  }
  return { ok: true, url: text };
}

const GCJ02_HOST_RE = /(?:^https:\/\/[^/]*(?:autonavi\.com|amap\.com|map\.gtimg\.com)(?:\/|$))/i;

/** Infer tile coordinate system; explicit user choice wins, legacy Amap/Tencent entries auto-upgrade to GCJ-02. */
export function inferCustomCrs(rawCrs, url = '') {
  const normalized = cleanText(rawCrs, 16).toLowerCase();
  if (normalized === 'gcj02') return 'gcj02';
  if (normalized === 'wgs84') return 'wgs84';
  return GCJ02_HOST_RE.test(String(url || '')) ? 'gcj02' : 'wgs84';
}

/** Normalises one stored or submitted entry; returns null when the entry cannot be rendered. */
export function normalizeEntry(raw, index = 0) {
  if (!raw || typeof raw !== 'object') return null;
  const rawUrl = typeof raw.url === 'string'
    ? raw.url.replace('mapapi.geodata.gov.hk/gs/api/v1.0.0/xyz/basemap/wgs84/', 'mapapi.geodata.gov.hk/gs/api/v1.0.0/xyz/basemap/WGS84/')
    : raw.url;
  const checked = validateTemplate(rawUrl);
  if (!checked.ok) return null;
  const name = cleanText(raw.name, MAX_NAME_LENGTH) || `Source ${index + 1}`;
  const rawPresetId = raw.presetId === '' ? '' : cleanText(raw.presetId, 40) || undefined;
  const presetId = detectPresetId(rawPresetId, checked.url);
  const tileSize = TILE_SIZES.includes(Number(raw.tileSize)) ? Number(raw.tileSize) : 256;
  const minZoom = clampInt(raw.minZoom, MIN_ZOOM, MAX_ZOOM_LIMIT, 1);
  const maxZoom = clampInt(raw.maxZoom, MIN_ZOOM, MAX_ZOOM_LIMIT, 19);
  const rawId = cleanText(raw.id, 40);
  const safeId = rawId
    ? (rawId.startsWith('custom.') ? rawId : `custom.${rawId.slice(0, 33)}`)
    : `custom.${Date.now().toString(36)}${index}`;
  const entry = {
    id: safeId,
    name,
    url: checked.url,
    tileSize,
    minZoom: Math.min(minZoom, maxZoom),
    maxZoom: Math.max(minZoom, maxZoom),
    subdomains: cleanText(raw.subdomains, 16).replace(/[^A-Za-z0-9]/g, ''),
    attribution: cleanText(raw.attribution, MAX_ATTRIBUTION_LENGTH),
    tms: raw.tms === true,
    crs: inferCustomCrs(raw.crs, checked.url),
    category: normalizeCustomCategory(raw.category),
  };
  if (raw.overlayUrl) {
    const overlayChecked = validateTemplate(raw.overlayUrl);
    if (overlayChecked.ok) entry.overlayUrl = overlayChecked.url;
  }
  if (presetId) entry.presetId = presetId;
  return entry;
}

function dedupeCustomEntries(rawList) {
  const seen = new Set();
  const out = [];
  for (let i = 0; i < rawList.length && out.length < MAX_ENTRIES; i += 1) {
    const entry = normalizeEntry(rawList[i], i);
    if (!entry || seen.has(entry.id)) continue;
    seen.add(entry.id);
    out.push(entry);
  }
  return out;
}

/** Reads the host's durable list when supplied, otherwise the legacy browser storage fallback. */
export function loadCustomLayers(readStored, hosted = null) {
  let parsed = null;
  if (Array.isArray(hosted)) {
    parsed = hosted;
  } else {
    try {
      parsed = JSON.parse(readStored(STORAGE_KEY) || '[]');
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];
  return dedupeCustomEntries(parsed);
}

export function saveCustomLayers(writeStored, entries) {
  const list = dedupeCustomEntries(entries || []);
  writeStored(STORAGE_KEY, JSON.stringify(list));
  return list;
}

/**
 * Compute integer pixel shift (GCJ-02 minus WGS-84) at a given WGS-84 center and Leaflet zoom.
 * Subtracting this shift when positioning GCJ-02 tiles aligns roads & terrain onto WGS-84 tracks with zero seams.
 */
export function computeGcj02PixelShift(map, center, zoom) {
  if (!map || !center || !Number.isFinite(zoom)) return { x: 0, y: 0 };
  const gcj = wgs84ToGcj02(center.lat, center.lng);
  if (gcj.lat === center.lat && gcj.lon === center.lng) return { x: 0, y: 0 };
  const wgsPx = map.project([center.lat, center.lng], zoom);
  const gcjPx = map.project([gcj.lat, gcj.lon], zoom);
  return {
    x: Math.round(gcjPx.x - wgsPx.x),
    y: Math.round(gcjPx.y - wgsPx.y),
  };
}

function createGcj02TileLayer(L, url, options) {
  const GcjTileLayer = L.TileLayer.extend({
    onAdd(map) {
      this._gcjShifts = Object.create(null);
      L.TileLayer.prototype.onAdd.call(this, map);
      this._onGcjMoveEnd = () => {
        if (!this._map) return;
        const z = this._tileZoom;
        if (!Number.isFinite(z)) return;
        const prev = this._gcjShifts?.[z];
        const next = computeGcj02PixelShift(this._map, this._map.getCenter(), z);
        if (prev && (Math.abs(next.x - prev.x) > 3 || Math.abs(next.y - prev.y) > 3)) {
          this._gcjShifts[z] = next;
          this.redraw();
        }
      };
      map.on('moveend', this._onGcjMoveEnd);
    },

    onRemove(map) {
      if (this._onGcjMoveEnd) {
        map.off('moveend', this._onGcjMoveEnd);
        this._onGcjMoveEnd = null;
      }
      this._gcjShifts = null;
      L.TileLayer.prototype.onRemove.call(this, map);
    },

    _getShiftForZoom(zoom, center) {
      if (!this._map || !Number.isFinite(zoom)) return L.point(0, 0);
      if (!this._gcjShifts) this._gcjShifts = Object.create(null);
      if (!this._gcjShifts[zoom]) {
        const ref = center || this._map.getCenter();
        this._gcjShifts[zoom] = computeGcj02PixelShift(this._map, ref, zoom);
      }
      const s = this._gcjShifts[zoom];
      return L.point(s.x, s.y);
    },

    _getTiledPixelBounds(center) {
      const bounds = L.TileLayer.prototype._getTiledPixelBounds.call(this, center);
      const shift = this._getShiftForZoom(this._tileZoom, center);
      if (shift.x === 0 && shift.y === 0) return bounds;
      return L.bounds(bounds.min.add(shift), bounds.max.add(shift));
    },

    _getTilePos(coords) {
      const pos = L.TileLayer.prototype._getTilePos.call(this, coords);
      const shift = this._getShiftForZoom(coords.z);
      if (shift.x === 0 && shift.y === 0) return pos;
      return pos.subtract(shift);
    },

    redraw() {
      this._gcjShifts = Object.create(null);
      return L.TileLayer.prototype.redraw.call(this);
    },
  });
  return new GcjTileLayer(url, options);
}

/** A Leaflet layer for one entry. Retina-sized tiles need a negative zoom offset to stay 1:1 on screen. */
export function createCustomLayer(L, entry) {
  const options = {
    minZoom: entry.minZoom,
    maxZoom: entry.maxZoom,
    attribution: escapeHtml(entry.attribution || ''),
    tms: entry.tms,
    tileSize: entry.tileSize,
  };
  if (entry.subdomains) options.subdomains = entry.subdomains;
  if (entry.tileSize === 512) options.zoomOffset = -1;
  /**
   * @param {string} url
   * @param {Record<string, any> | null} [extra]
   */
  const makeLayer = (url, extra = null) => {
    const layerOpts = extra ? { ...options, ...extra } : options;
    if (entry.crs === 'gcj02' && typeof L?.TileLayer?.extend === 'function') {
      return createGcj02TileLayer(L, url, layerOpts);
    }
    return L.tileLayer(url, layerOpts);
  };
  const baseLayer = makeLayer(entry.url);
  if (entry.overlayUrl && typeof L?.layerGroup === 'function') {
    const overlayLayer = makeLayer(entry.overlayUrl, { attribution: '', zIndex: 10 });
    return L.layerGroup([baseLayer, overlayLayer]);
  }
  return baseLayer;
}

export const CUSTOM_LIMITS = Object.freeze({
  maxEntries: MAX_ENTRIES,
  maxUrlLength: MAX_URL_LENGTH,
  maxNameLength: MAX_NAME_LENGTH,
  maxAttributionLength: MAX_ATTRIBUTION_LENGTH,
  tileSizes: TILE_SIZES,
});
