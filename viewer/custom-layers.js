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

/** Placeholders Leaflet needs to build a tile address. */
const REQUIRED_TOKENS = Object.freeze(['{z}', '{x}', '{y}']);

/** Built-in preset metadata used to keep unrenamed preset sources localized across language switches. */
const KNOWN_PRESETS = Object.freeze([
  {
    id: 'gsi',
    labelKey: 'layer.preset.gsi',
    urlMatch: 'cyberjapandata.gsi.go.jp/xyz/std/',
    defaultNames: ['Japan GSI', 'Japan · GSI Topo', '日本 GSI 地形', '日本 · 国土地理院 (GSI)'],
  },
  {
    id: 'gsi-photo',
    labelKey: 'layer.preset.gsiPhoto',
    urlMatch: 'cyberjapandata.gsi.go.jp/xyz/seamlessphoto/',
    defaultNames: ['Japan · GSI Imagery', '日本 · 国土地理院航拍'],
  },
  {
    id: 'rudy',
    labelKey: 'layer.preset.rudy',
    urlMatch: 'tile.happyman.idv.tw/',
    defaultNames: ['Taiwan RudyMap', 'Taiwan · RudyMap', '台湾鲁地图', '台湾 · 鲁地图 (RudyMap)'],
  },
  {
    id: 'hk-landsd',
    labelKey: 'layer.preset.hkLandsd',
    urlMatch: 'mapapi.geodata.gov.hk/gs/api/v1.0.0/xyz/basemap/wgs84/',
    defaultNames: ['Hong Kong · LandsD', '香港 · 地政总署'],
  },
  {
    id: 'amap-road',
    labelKey: 'layer.preset.amapRoad',
    urlMatch: 'is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8',
    defaultNames: ['China · Amap Road (GCJ-02)', '中国 · 高德路网 (GCJ-02)'],
  },
  {
    id: 'amap-sat',
    labelKey: 'layer.preset.amapSat',
    urlMatch: 'is.autonavi.com/appmaptile?style=6',
    defaultNames: ['China · Amap Satellite (GCJ-02)', '中国 · 高德卫星 (GCJ-02)'],
  },
  {
    id: 'fr-ign',
    labelKey: 'layer.preset.frIgn',
    urlMatch: 'data.geopf.fr/wmts',
    defaultNames: ['France · IGN Plan v2', '法国 · IGN 地形'],
  },
  {
    id: 'no-kartverket',
    labelKey: 'layer.preset.noKartverket',
    urlMatch: 'cache.kartverket.no/v1/wmts/1.0.0/topo/',
    defaultNames: ['Norway · Kartverket Topo', '挪威 · Kartverket 地形'],
  },
  {
    id: 'es-ign',
    labelKey: 'layer.preset.esIgn',
    urlMatch: 'www.ign.es/wmts/mapa-raster',
    defaultNames: ['Spain · IGN MTN Topo', '西班牙 · IGN 地形'],
  },
  {
    id: 'at-basemap',
    labelKey: 'layer.preset.atBasemap',
    urlMatch: 'mapsneu.wien.gv.at/basemap/bmaphidpi/',
    defaultNames: ['Austria · basemap.at', '奥地利 · basemap.at'],
  },
  {
    id: 'eu-freemap',
    labelKey: 'layer.preset.euFreemap',
    urlMatch: 'outdoor.tiles.freemap.sk/',
    defaultNames: ['Central Europe · Freemap Outdoor', '中欧 · Freemap 户外'],
  },
  {
    id: 'nl-pdok',
    labelKey: 'layer.preset.nlPdok',
    urlMatch: 'service.pdok.nl/brt/achtergrondkaart/',
    defaultNames: ['Netherlands · PDOK BRT', '荷兰 · PDOK 地形'],
  },
  {
    id: 'de-bkg',
    labelKey: 'layer.preset.deBkg',
    urlMatch: 'sgx.geodatenzentrum.de/wmts_topplus_open/',
    defaultNames: ['Germany · BKG TopPlusOpen', '德国 · BKG 地形'],
  },
  {
    id: 'usgs',
    labelKey: 'layer.preset.usgs',
    urlMatch: 'basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/',
    defaultNames: ['US USGS Topo', 'US · USGS Topo', '美国 USGS 新版', '美国 · USGS 地形'],
  },
  {
    id: 'usgs-classic',
    labelKey: 'layer.preset.usgsClassic',
    urlMatch: 'server.arcgisonline.com/ArcGIS/rest/services/USA_Topo_Maps/',
    defaultNames: ['US USGS Classic (Esri)', 'US · USGS Classic (Esri)', '美国 USGS 经典 (镜像)', '美国 · USGS 经典 (Esri)'],
  },
  {
    id: 'ca-nrcan',
    labelKey: 'layer.preset.caNrcan',
    urlMatch: 'maps-cartes.services.geo.ca/server2_serveur2/rest/services/BaseMaps/CBMT_CBCT_GEOM_3857/',
    defaultNames: ['Canada · NRCan CBMT', '加拿大 · NRCan 地形'],
  },
  {
    id: 'au-nsw',
    labelKey: 'layer.preset.auNsw',
    urlMatch: 'maps.six.nsw.gov.au/arcgis/rest/services/public/NSW_Base_Map/',
    defaultNames: ['Australia · NSW Topo', '澳大利亚 · 新州地形'],
  },
  {
    id: 'swisstopo',
    labelKey: 'layer.preset.swisstopo',
    urlMatch: 'wmts.geo.admin.ch/1.0.0/ch.swisstopo.pixelkarte-farbe/',
    defaultNames: ['Swiss swisstopo Topo', 'Switzerland · swisstopo Topo', '瑞士 swisstopo 地形', '瑞士 · swisstopo 地形'],
  },
  {
    id: 'swissimage',
    labelKey: 'layer.preset.swissimage',
    urlMatch: 'wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/',
    defaultNames: ['Swiss swisstopo Imagery', 'Switzerland · swisstopo Imagery', '瑞士 swisstopo 航拍', '瑞士 · swisstopo 航拍'],
  },
  {
    id: 'google-sat',
    labelKey: 'layer.preset.googleSat',
    urlMatch: 'google.com/vt/lyrs=s',
    defaultNames: ['Google Satellite', 'Global · Google Satellite', 'Google 卫星', '全球 · Google 卫星'],
  },
  {
    id: 'google-hybrid',
    labelKey: 'layer.preset.googleHybrid',
    urlMatch: 'google.com/vt/lyrs=y',
    defaultNames: ['Global · Google Hybrid', '全球 · Google 卫星混合'],
  },
  {
    id: 'google-terrain',
    labelKey: 'layer.preset.googleTerrain',
    urlMatch: 'google.com/vt/lyrs=p',
    defaultNames: ['Global · Google Terrain', '全球 · Google 地形'],
  },
  {
    id: 'carto-dark',
    labelKey: 'layer.preset.cartoDark',
    urlMatch: 'basemaps.cartocdn.com/dark_all/',
    defaultNames: ['Global · Carto Dark Matter', '全球 · Carto 极简暗色'],
  },
  {
    id: 'carto-light',
    labelKey: 'layer.preset.cartoLight',
    urlMatch: 'basemaps.cartocdn.com/light_all/',
    defaultNames: ['Global · Carto Positron Light', '全球 · Carto 极简浅色'],
  },
  {
    id: 'esri-clarity',
    labelKey: 'layer.preset.esriClarity',
    urlMatch: 'clarity.maptiles.arcgis.com/arcgis/rest/services/world_imagery/',
    defaultNames: ['Global · Esri Clarity Imagery', '全球 · Esri 无云卫星'],
  },
  {
    id: 'eox-s2',
    labelKey: 'layer.preset.eoxS2',
    urlMatch: 'tiles.maps.eox.at/wmts/1.0.0/s2cloudless',
    defaultNames: ['Global · Sentinel-2 Cloudless', '全球 · Sentinel-2 无云卫星'],
  },
  {
    id: 'esri-natgeo',
    labelKey: 'layer.preset.esriNatGeo',
    urlMatch: 'server.arcgisonline.com/arcgis/rest/services/natgeo_world_map/',
    defaultNames: ['Global · Esri NatGeo', '全球 · Esri 国家地理'],
  },
  {
    id: 'tracestrack',
    labelKey: 'layer.preset.tracestrack',
    urlMatch: 'tile.tracestrack.com/',
    defaultNames: ['Tracestrack Topo'],
  },
  {
    id: 'thunderforest',
    labelKey: 'layer.preset.thunderforest',
    urlMatch: 'api.thunderforest.com/',
    defaultNames: ['Thunderforest Outdoors'],
  },
  {
    id: 'stadia',
    labelKey: 'layer.preset.stadia',
    urlMatch: 'tiles.stadiamaps.com/tiles/stamen_terrain/',
    defaultNames: ['Stadia Stamen Terrain'],
  },
  {
    id: 'stadia-outdoors',
    labelKey: 'layer.preset.stadiaOutdoors',
    urlMatch: 'tiles.stadiamaps.com/tiles/outdoors/',
    defaultNames: ['Stadia Outdoors', 'Stadia 户外'],
  },
  {
    id: 'maptiler',
    labelKey: 'layer.preset.maptiler',
    urlMatch: 'api.maptiler.com/',
    defaultNames: ['MapTiler Outdoor'],
  },
  {
    id: 'mapy-outdoor',
    labelKey: 'layer.preset.mapyOutdoor',
    urlMatch: 'api.mapy.com/v1/maptiles/outdoor/',
    defaultNames: ['Mapy.com Outdoor', 'Mapy.com 户外'],
  },
  {
    id: 'nz-linz',
    labelKey: 'layer.preset.nzLinz',
    urlMatch: 'data-cdn.linz.govt.nz/',
    defaultNames: ['New Zealand · LINZ Topo50', '新西兰 · LINZ 地形'],
  },
]);

const PRESET_BY_ID = new Map(KNOWN_PRESETS.map((item) => [item.id, item]));

function detectPresetId(rawPresetId, url, name) {
  const lowerName = (name || '').trim().toLocaleLowerCase();
  const explicit = rawPresetId ? PRESET_BY_ID.get(rawPresetId) : null;
  if (explicit && explicit.defaultNames.some((n) => n.toLocaleLowerCase() === lowerName)) {
    return explicit.id;
  }
  const lowerUrl = (url || '').toLocaleLowerCase();
  for (const preset of KNOWN_PRESETS) {
    if (!lowerUrl.includes(preset.urlMatch.toLocaleLowerCase())) continue;
    if (preset.defaultNames.some((n) => n.toLocaleLowerCase() === lowerName)) {
      return preset.id;
    }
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
  const checked = validateTemplate(raw.url);
  if (!checked.ok) return null;
  const name = cleanText(raw.name, MAX_NAME_LENGTH) || `Source ${index + 1}`;
  const presetId = detectPresetId(cleanText(raw.presetId, 40), checked.url, name);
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
  };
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
  if (entry.crs === 'gcj02' && typeof L?.TileLayer?.extend === 'function') {
    return createGcj02TileLayer(L, entry.url, options);
  }
  return L.tileLayer(entry.url, options);
}

export const CUSTOM_LIMITS = Object.freeze({
  maxEntries: MAX_ENTRIES,
  maxUrlLength: MAX_URL_LENGTH,
  maxNameLength: MAX_NAME_LENGTH,
  maxAttributionLength: MAX_ATTRIBUTION_LENGTH,
  tileSizes: TILE_SIZES,
});
