// AWS Terrarium DEM elevation sampler shared by single-point coordinate lookup and full-track
// elevation backfill. Tiles hit the host's local TileCache automatically via the standard HTTPS URL.

export const TERRARIUM_TILE_TEMPLATE = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const TILE_SIZE = 256;
const MAX_MERCATOR_LAT = 85.05112878;
const DEFAULT_ZOOM = 12;
const MIN_FALLBACK_ZOOM = 9;
const DEFAULT_MAX_TILES = 32;
const MAX_MEMORY_TILES = 64;
const FETCH_CONCURRENCY = 4;

/** @typedef {{ width: number, height: number, data: Uint8ClampedArray }} DecodedTile */

/** @type {Map<string, DecodedTile>} */
const decodedTileCache = new Map();
/** @type {Map<string, Promise<DecodedTile | null>>} */
const inflightTiles = new Map();

/** Decodes a single Terrarium RGB pixel into metres above sea level. */
export function decodeTerrariumRgb(r, g, b) {
  return (r * 256 + g + b / 256) - 32768;
}

/** Encodes metres into Terrarium RGB (useful for unit tests). */
export function encodeTerrariumRgb(meters) {
  const shifted = Math.max(0, Math.min(65535.996, meters + 32768));
  const r = Math.floor(shifted / 256);
  const g = Math.floor(shifted - r * 256);
  const b = Math.round((shifted - r * 256 - g) * 256);
  return [
    Math.min(255, Math.max(0, r)),
    Math.min(255, Math.max(0, g)),
    Math.min(255, Math.max(0, b)),
  ];
}

/** Converts WGS-84 lat/lon into tile indices and sub-pixel coordinates within a 256x256 tile. */
export function latLonToTilePixel(lat, lon, zoom = DEFAULT_ZOOM) {
  const numLat = Number(lat);
  const numLon = Number(lon);
  const safeZoom = Number.isFinite(zoom) ? Math.max(0, Math.min(22, Math.floor(zoom))) : DEFAULT_ZOOM;
  const clampedLat = Number.isFinite(numLat)
    ? Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, numLat))
    : 0;
  const normLon = Number.isFinite(numLon)
    ? ((((numLon + 180) % 360) + 360) % 360) - 180
    : 0;

  const n = 2 ** safeZoom;
  const xFloat = ((normLon + 180) / 360) * n;
  const latRad = (clampedLat * Math.PI) / 180;
  const yFloat = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;

  const x = Math.min(n - 1, Math.max(0, Math.floor(xFloat)));
  const y = Math.min(n - 1, Math.max(0, Math.floor(yFloat)));
  const px = Math.min(TILE_SIZE - 1, Math.max(0, (xFloat - x) * TILE_SIZE));
  const py = Math.min(TILE_SIZE - 1, Math.max(0, (yFloat - y) * TILE_SIZE));
  return { z: safeZoom, x, y, px, py };
}

/** Bilinearly samples a decoded RGBA Terrarium tile at sub-pixel coordinates (px, py). */
export function sampleTileBilinear(tile, px, py) {
  if (!tile || !tile.data || tile.width <= 0 || tile.height <= 0) return null;
  const maxX = tile.width - 1;
  const maxY = tile.height - 1;
  const cx = Math.min(maxX, Math.max(0, px));
  const cy = Math.min(maxY, Math.max(0, py));
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = Math.min(maxX, x0 + 1);
  const y1 = Math.min(maxY, y0 + 1);
  const fx = cx - x0;
  const fy = cy - y0;

  const at = (ix, iy) => {
    const idx = (iy * tile.width + ix) * 4;
    return decodeTerrariumRgb(tile.data[idx], tile.data[idx + 1], tile.data[idx + 2]);
  };

  const e00 = at(x0, y0);
  const e10 = at(x1, y0);
  const e01 = at(x0, y1);
  const e11 = at(x1, y1);
  const top = e00 + (e10 - e00) * fx;
  const bottom = e01 + (e11 - e01) * fx;
  const value = top + (bottom - top) * fy;
  return Number.isFinite(value) ? Math.round(value * 10) / 10 : null;
}

export function terrariumTileUrl(z, x, y) {
  return TERRARIUM_TILE_TEMPLATE
    .replace('{z}', String(z))
    .replace('{x}', String(x))
    .replace('{y}', String(y));
}

function tileKey(z, x, y) {
  return `${z}/${x}/${y}`;
}

function rememberTile(key, tile) {
  if (decodedTileCache.has(key)) decodedTileCache.delete(key);
  decodedTileCache.set(key, tile);
  if (decodedTileCache.size > MAX_MEMORY_TILES) {
    const oldest = decodedTileCache.keys().next().value;
    if (oldest !== undefined) decodedTileCache.delete(oldest);
  }
}

async function decodeImageBlobToTile(blob) {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(blob);
    try {
      const canvas = typeof OffscreenCanvas === 'function'
        ? new OffscreenCanvas(bitmap.width, bitmap.height)
        : Object.assign(document.createElement('canvas'), { width: bitmap.width, height: bitmap.height });
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      ctx.drawImage(bitmap, 0, 0);
      const imageData = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
      return { width: imageData.width, height: imageData.height, data: imageData.data };
    } finally {
      bitmap.close?.();
    }
  }
  return null;
}

async function defaultFetchTile(z, x, y, signal) {
  const response = await fetch(terrariumTileUrl(z, x, y), {
    mode: 'cors',
    credentials: 'omit',
    signal,
  });
  if (!response.ok) return null;
  const blob = await response.blob();
  return decodeImageBlobToTile(blob);
}

async function loadTile(z, x, y, { fetchTile = defaultFetchTile, useCache = true, signal = undefined } = {}) {
  const key = tileKey(z, x, y);
  if (useCache && decodedTileCache.has(key)) {
    const hit = decodedTileCache.get(key);
    rememberTile(key, hit);
    return hit;
  }
  if (useCache && inflightTiles.has(key)) {
    return inflightTiles.get(key);
  }

  const task = Promise.resolve()
    .then(() => fetchTile(z, x, y, signal))
    .then((tile) => {
      if (tile && useCache) rememberTile(key, tile);
      return tile || null;
    })
    .catch(() => null)
    .finally(() => {
      if (useCache) inflightTiles.delete(key);
    });

  if (useCache) inflightTiles.set(key, task);
  return task;
}

/**
 * Queries Terrarium DEM elevation for a single WGS-84 coordinate.
 * Returns elevation in metres (rounded to 0.1 m) or null when offline / unavailable.
 */
export async function sampleElevationAt(lat, lon, options = {}) {
  if (lat === null || lat === '' || typeof lat === 'boolean'
    || lon === null || lon === '' || typeof lon === 'boolean'
    || !Number.isFinite(Number(lat)) || !Number.isFinite(Number(lon))) return null;
  const zoom = Number.isFinite(options.zoom) ? options.zoom : DEFAULT_ZOOM;
  const pos = latLonToTilePixel(lat, lon, zoom);
  const tile = await loadTile(pos.z, pos.x, pos.y, {
    fetchTile: options.fetchTile || defaultFetchTile,
    useCache: options.useCache !== false && !options.fetchTile,
    signal: options.signal,
  });
  if (!tile) return null;
  return sampleTileBilinear(tile, pos.px, pos.py);
}

function isMissingElevation(point) {
  if (!point) return true;
  const value = point.ele;
  return value === null || value === undefined || !Number.isFinite(Number(value)) || Number(value) === 0;
}

function collectPointsNeedingDem(parsed, onlyMissing) {
  const points = [];
  for (const track of parsed?.tracks || []) {
    for (const seg of track?.segments || []) {
      for (const pt of seg || []) {
        if (!pt || !Number.isFinite(pt.lat) || !Number.isFinite(pt.lon)) continue;
        if (!onlyMissing || isMissingElevation(pt)) points.push(pt);
      }
    }
  }
  for (const route of parsed?.routes || []) {
    for (const pt of route?.points || []) {
      if (!pt || !Number.isFinite(pt.lat) || !Number.isFinite(pt.lon)) continue;
      if (!onlyMissing || isMissingElevation(pt)) points.push(pt);
    }
  }
  return points;
}

function selectZoomAndTiles(points, initialZoom, maxTiles) {
  let zoom = Number.isFinite(initialZoom) ? Math.max(MIN_FALLBACK_ZOOM, Math.floor(initialZoom)) : DEFAULT_ZOOM;
  while (true) {
    /** @type {Map<string, { z: number, x: number, y: number }>} */
    const tiles = new Map();
    for (const pt of points) {
      const pos = latLonToTilePixel(pt.lat, pt.lon, zoom);
      const key = tileKey(pos.z, pos.x, pos.y);
      if (!tiles.has(key)) tiles.set(key, { z: pos.z, x: pos.x, y: pos.y });
    }
    if (tiles.size <= maxTiles || zoom <= MIN_FALLBACK_ZOOM) {
      return { zoom, tiles };
    }
    zoom -= 1;
  }
}

/**
 * Backfills track/route elevations from AWS Terrarium DEM tiles.
 * Returns an immutable new ParsedTrack alongside summary statistics.
 */
export async function fillTrackElevationFromDem(parsed, options = {}) {
  const initialZoom = options.zoom ?? DEFAULT_ZOOM;
  const onlyMissing = Boolean(options.onlyMissing);
  const maxTiles = options.maxTiles ?? DEFAULT_MAX_TILES;
  const fetchTile = options.fetchTile || defaultFetchTile;
  const useCache = options.useCache !== false && !options.fetchTile;
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;
  const signal = options.signal;

  const targetPoints = collectPointsNeedingDem(parsed, onlyMissing);
  if (targetPoints.length === 0) {
    return {
      parsed,
      filledCount: 0,
      totalPoints: 0,
      tilesLoaded: 0,
      tilesFailed: 0,
      zoom: initialZoom,
    };
  }

  const { zoom, tiles } = selectZoomAndTiles(targetPoints, initialZoom, maxTiles);
  const tileList = [...tiles.values()];
  /** @type {Map<string, DecodedTile>} */
  const loaded = new Map();
  let completed = 0;
  let tilesFailed = 0;

  onProgress?.({ completed: 0, total: tileList.length, zoom });

  let cursor = 0;
  async function worker() {
    while (cursor < tileList.length) {
      if (signal?.aborted) return;
      const item = tileList[cursor];
      cursor += 1;
      const tile = await loadTile(item.z, item.x, item.y, { fetchTile, useCache, signal });
      completed += 1;
      if (tile) loaded.set(tileKey(item.z, item.x, item.y), tile);
      else tilesFailed += 1;
      onProgress?.({ completed, total: tileList.length, zoom });
    }
  }

  const workers = Array.from({ length: Math.min(FETCH_CONCURRENCY, tileList.length) }, () => worker());
  await Promise.all(workers);

  if (signal?.aborted || loaded.size === 0) {
    return {
      parsed,
      filledCount: 0,
      totalPoints: targetPoints.length,
      tilesLoaded: loaded.size,
      tilesFailed,
      zoom,
    };
  }

  let filledCount = 0;
  const updatePoint = (pt) => {
    if (!pt || !Number.isFinite(pt.lat) || !Number.isFinite(pt.lon)) return pt;
    if (onlyMissing && !isMissingElevation(pt)) return pt;
    const pos = latLonToTilePixel(pt.lat, pt.lon, zoom);
    const tile = loaded.get(tileKey(pos.z, pos.x, pos.y));
    if (!tile) return pt;
    const ele = sampleTileBilinear(tile, pos.px, pos.py);
    if (ele === null) return pt;
    filledCount += 1;
    return { ...pt, ele };
  };

  const nextTracks = (parsed?.tracks || []).map((track) => ({
    ...track,
    segments: (track?.segments || []).map((seg) => (seg || []).map(updatePoint)),
  }));
  const nextRoutes = (parsed?.routes || []).map((route) => ({
    ...route,
    points: (route?.points || []).map(updatePoint),
  }));

  return {
    parsed: {
      ...parsed,
      tracks: nextTracks,
      routes: nextRoutes,
    },
    filledCount,
    totalPoints: targetPoints.length,
    tilesLoaded: loaded.size,
    tilesFailed,
    zoom,
  };
}

/** Clears the in-memory decoded DEM tile cache (primarily for tests). */
export function clearDemTileCache() {
  decodedTileCache.clear();
  inflightTiles.clear();
}
