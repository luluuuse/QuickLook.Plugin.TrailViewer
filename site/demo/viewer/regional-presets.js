import { REGIONAL_PRESETS } from './regional-presets-data.js?v=aa8ce130';
import { readStored, writeStored } from './storage.js?v=aa8ce130';

const DISMISSED_KEY = 'dismissedRegionalPresets';

/**
 * Specific-to-broad bounding boxes for built-in key-free regional topo presets.
 * Ordered so smaller jurisdictions (Hong Kong, Taiwan, Switzerland, Austria, Netherlands) win over neighbors.
 */
const REGIONAL_BOUNDS = Object.freeze([
  { presetId: 'hk-landsd', regionKey: 'region.name.hk', minLat: 22.13, maxLat: 22.58, minLon: 113.82, maxLon: 114.45 },
  { presetId: 'rudy', regionKey: 'region.name.tw', minLat: 21.85, maxLat: 25.35, minLon: 119.3, maxLon: 122.1 },
  { presetId: 'swisstopo', regionKey: 'region.name.ch', minLat: 45.8, maxLat: 47.85, minLon: 5.95, maxLon: 10.55 },
  { presetId: 'at-basemap', regionKey: 'region.name.at', minLat: 46.35, maxLat: 49.05, minLon: 9.5, maxLon: 17.2 },
  { presetId: 'nl-pdok', regionKey: 'region.name.nl', minLat: 50.75, maxLat: 53.6, minLon: 3.3, maxLon: 7.25 },
  { presetId: 'de-bkg', regionKey: 'region.name.de', minLat: 47.27, maxLat: 55.06, minLon: 5.87, maxLon: 15.04 },
  { presetId: 'eu-freemap', regionKey: 'region.name.euCentral', minLat: 47.7, maxLat: 49.65, minLon: 16.8, maxLon: 22.6 },
  { presetId: 'gsi', regionKey: 'region.name.jp', minLat: 24.0, maxLat: 45.6, minLon: 122.9, maxLon: 146.0 },
  { presetId: 'fr-ign', regionKey: 'region.name.fr', minLat: 42.3, maxLat: 51.1, minLon: -5.2, maxLon: 8.3 },
  { presetId: 'es-ign', regionKey: 'region.name.es', minLat: 35.9, maxLat: 43.8, minLon: -9.35, maxLon: 4.35 },
  { presetId: 'no-kartverket', regionKey: 'region.name.no', minLat: 57.9, maxLat: 71.2, minLon: 4.5, maxLon: 31.2 },
  { presetId: 'au-nsw', regionKey: 'region.name.auNsw', minLat: -37.55, maxLat: -28.15, minLon: 140.95, maxLon: 153.65 },
  { presetId: 'usgs', regionKey: 'region.name.us', minLat: 24.5, maxLat: 49.0, minLon: -125.0, maxLon: -66.9 },
  { presetId: 'ca-nrcan', regionKey: 'region.name.ca', minLat: 49.0, maxLat: 70.0, minLon: -141.0, maxLon: -52.6 },
]);

const PRESET_MAP = new Map(REGIONAL_PRESETS.map((item) => [item.id, item]));

/**
 * Match a geographic point (lat, lon) to a verified key-free regional topo preset.
 * @param {number} lat
 * @param {number} lon
 */
export function matchRegionalPreset(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  for (const box of REGIONAL_BOUNDS) {
    if (lat >= box.minLat && lat <= box.maxLat && lon >= box.minLon && lon <= box.maxLon) {
      const preset = PRESET_MAP.get(box.presetId);
      if (!preset) continue;
      return { preset, regionKey: box.regionKey };
    }
  }
  return null;
}

export function loadDismissedRegionalPresets() {
  try {
    const raw = readStored(DISMISSED_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((item) => typeof item === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

export function dismissRegionalPreset(presetId) {
  if (!presetId) return;
  const set = loadDismissedRegionalPresets();
  set.add(presetId);
  writeStored(DISMISSED_KEY, JSON.stringify([...set]));
}
