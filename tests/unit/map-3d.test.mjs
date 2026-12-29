import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_EXAGGERATION,
  EXAGGERATION_LEVELS,
  TERRARIUM_DEM_URL,
  buildColorReliefLayer,
  buildHillshadePaint,
  buildRasterSourcesAndLayers,
  buildSkyConfig,
  buildTrackGeoJson,
  computeScaleMetrics,
  expandSubdomains,
  formatCompassHeading,
  is3DRotateTrigger,
  leafletZoomToMapLibre,
  mapLibreZoomToLeaflet,
  normalizeExaggeration,
  stepRotationInertia,
} from '../../viewer/map-3d.js';

test('normalizeExaggeration clamps bounds and handles invalid inputs', () => {
  assert.deepEqual([...EXAGGERATION_LEVELS], [1.0, 1.3, 1.8]);
  assert.equal(DEFAULT_EXAGGERATION, 1.0);
  assert.equal(normalizeExaggeration(undefined), DEFAULT_EXAGGERATION);
  assert.equal(normalizeExaggeration('abc'), DEFAULT_EXAGGERATION);
  assert.equal(normalizeExaggeration(NaN), DEFAULT_EXAGGERATION);
  assert.equal(normalizeExaggeration(0.1), 0.5);
  assert.equal(normalizeExaggeration(9.5), 3.0);
  assert.equal(normalizeExaggeration(1.8), 1.8);
  assert.equal(normalizeExaggeration('1.3'), 1.3);
});

test('expandSubdomains expands Leaflet {s} templates cleanly', () => {
  assert.deepEqual(expandSubdomains('', 'abc'), []);
  assert.deepEqual(
    expandSubdomains('https://tile.openstreetmap.org/{z}/{x}/{y}.png'),
    ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
  );
  assert.deepEqual(
    expandSubdomains('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', 'abc'),
    [
      'https://a.tile.opentopomap.org/{z}/{x}/{y}.png',
      'https://b.tile.opentopomap.org/{z}/{x}/{y}.png',
      'https://c.tile.opentopomap.org/{z}/{x}/{y}.png',
    ],
  );
  const tdt = expandSubdomains('https://t{s}.tianditu.gov.cn/img_w/wmts?TILEMATRIX={z}', '01234567');
  assert.equal(tdt.length, 8);
  assert.equal(tdt[0], 'https://t0.tianditu.gov.cn/img_w/wmts?TILEMATRIX={z}');
  assert.equal(tdt[7], 'https://t7.tianditu.gov.cn/img_w/wmts?TILEMATRIX={z}');
});

test('buildRasterSourcesAndLayers handles Esri ArcGIS, Tianditu dual-layer, overlays and no-map', () => {
  assert.ok(TERRARIUM_DEM_URL.includes('/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'));

  // Esri ArcGIS {z}/{y}/{x}
  const esri = buildRasterSourcesAndLayers({
    key: 'satellite.esri',
    provider: {
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      options: { maxZoom: 19 },
    },
    overlays: [{
      id: 'hiking',
      url: 'https://tile.waymarkedtrails.org/hiking/{z}/{x}/{y}.png',
      options: { maxZoom: 18, opacity: 0.85 },
    }],
  });
  assert.equal(esri.noMap, false);
  assert.deepEqual(esri.sources['tv-base-0'].tiles, [
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  ]);
  assert.equal(esri.sources['tv-overlay-0'].tiles[0], 'https://tile.waymarkedtrails.org/hiking/{z}/{x}/{y}.png');
  assert.equal(esri.layers.length, 2);

  // Dual-layer custom source (e.g. Tianditu Satellite + label overlay)
  const tdt = buildRasterSourcesAndLayers({
    key: 'custom.tdtSat',
    provider: {
      custom: {
        name: '中国 · 天地图卫星',
        url: 'https://t{s}.tianditu.gov.cn/img_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=img&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk=TEST_KEY',
        overlayUrl: 'https://t{s}.tianditu.gov.cn/cia_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=cia&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk=TEST_KEY',
        subdomains: '01234567',
        tileSize: 256,
        minZoom: 1,
        maxZoom: 18,
      },
    },
  });
  assert.equal(tdt.noMap, false);
  assert.equal(Object.keys(tdt.sources).length, 2);
  assert.equal(tdt.sources['tv-base-0'].tiles.length, 8);
  assert.ok(tdt.sources['tv-base-0'].tiles[0].includes('LAYER=img'));
  assert.ok(tdt.sources['tv-base-1'].tiles[0].includes('LAYER=cia'));

  // Custom source (e.g. Google Satellite preset & 512px TMS source)
  const google = buildRasterSourcesAndLayers({
    key: 'custom.google',
    provider: {
      custom: {
        url: 'https://mt{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
        subdomains: '0123',
        tileSize: 256,
        minZoom: 1,
        maxZoom: 20,
        tms: false,
      },
    },
  });
  assert.equal(google.noMap, false);
  assert.equal(google.isSatellite, true);
  assert.equal(google.isDarkBasemap, false);
  assert.equal(google.sources['tv-base-0'].tiles.length, 4);

  const esriDark = buildRasterSourcesAndLayers({
    key: 'road.esriDark',
    provider: {
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
      options: { maxZoom: 16 },
    },
  });
  assert.equal(esriDark.isDarkBasemap, true);
  assert.equal(esriDark.isSatellite, false);
  assert.equal(google.sources['tv-base-0'].tiles[0], 'https://mt0.google.com/vt/lyrs=s&x={x}&y={y}&z={z}');
  assert.equal(google.sources['tv-base-0'].maxzoom, 20);
  assert.equal(google.sources['tv-base-0'].scheme, undefined);

  const tmsCustom = buildRasterSourcesAndLayers({
    key: 'custom.tms512',
    provider: {
      custom: {
        url: 'https://tiles.example.com/{z}/{x}/{y}@2x.png',
        subdomains: '',
        tileSize: 512,
        minZoom: 2,
        maxZoom: 18,
        tms: true,
      },
    },
  });
  assert.equal(tmsCustom.sources['tv-base-0'].tileSize, 512);
  assert.equal(tmsCustom.sources['tv-base-0'].scheme, 'tms');

  // No-map mode
  const none = buildRasterSourcesAndLayers({ key: 'none', noMapBg: '#f1eee5' });
  assert.equal(none.noMap, true);
  assert.equal(none.backgroundColor, '#f1eee5');
  assert.equal(none.layers.length, 0);
});

test('buildTrackGeoJson converts tracks, colored elevation segments, routes, references and waypoints', () => {
  const sampleGpx = {
    tracks: [{
      segments: [[
        { lat: 31.1, lon: 102.9, ele: 3200 },
        { lat: 31.2, lon: 103.0, ele: 3800 },
        { lat: 31.3, lon: 103.1, ele: 4400 },
      ]],
    }],
    routes: [{
      points: [
        { lat: 31.0, lon: 102.8 },
        { lat: 31.05, lon: 102.85 },
      ],
    }],
    waypoints: [
      { lat: 31.2, lon: 103.0, name: '营地' },
      { lat: NaN, lon: 103.0, name: 'invalid' },
    ],
  };

  const single = buildTrackGeoJson(sampleGpx, {
    theme: 'swiss',
    colorMode: 'single',
    trackColorStartIndex: 1,
    referenceTracks: [
      { track: { segments: [[{ lat: 31.0, lon: 102.7 }, { lat: 31.1, lon: 102.8 }]] }, colorIndex: 0 },
    ],
  });
  assert.equal(single.tracks.features.length, 2);
  assert.equal(single.tracks.features[0].properties.color, '#297bb8');
  assert.deepEqual(single.tracks.features[0].geometry.coordinates[0], [102.9, 31.1]);
  assert.equal(single.references.features.length, 1);
  assert.equal(single.waypoints.features.length, 1);
  assert.equal(single.waypoints.features[0].properties.name, '营地');
  assert.equal(single.endpoints.features.length, 2);
  assert.deepEqual(
    single.endpoints.features.map((f) => f.properties.kind).sort(),
    ['end', 'start'],
  );

  const elev = buildTrackGeoJson(sampleGpx, { theme: 'classic', colorMode: 'elevation' });
  assert.ok(elev.tracks.features.length >= 2);
  assert.match(elev.tracks.features[0].properties.color, /^(#|rgb\()/);
});

test('zoom conversion between Leaflet and MapLibre round-trips cleanly', () => {
  assert.equal(leafletZoomToMapLibre(14), 13);
  assert.equal(mapLibreZoomToLeaflet(13), 14);
  assert.equal(leafletZoomToMapLibre(0), 0);
  assert.equal(mapLibreZoomToLeaflet(25), 20);
});

test('computeScaleMetrics produces rounded metric labels and Swiss ratio', () => {
  const m = computeScaleMetrics(10, 100);
  assert.equal(m.label, '1 km');
  assert.equal(m.widthPx, 100);
  assert.ok(m.ratioText.startsWith('1 : '));

  const sub = computeScaleMetrics(2.4, 100);
  assert.equal(sub.label, '200 m');
  assert.ok(sub.widthPx >= 60 && sub.widthPx <= 100);

  const empty = computeScaleMetrics(0, 100);
  assert.equal(empty.label, '');
});

test('formatCompassHeading normalizes bearing into heading, cardinal and needle rotation', () => {
  assert.deepEqual(formatCompassHeading(0), { heading: 0, dir: 'N', needleDeg: -0, isRotated: false });
  assert.deepEqual(formatCompassHeading(45), { heading: 45, dir: 'NE', needleDeg: -45, isRotated: true });
  assert.deepEqual(formatCompassHeading(-90), { heading: 270, dir: 'W', needleDeg: 90, isRotated: true });
  assert.deepEqual(formatCompassHeading(180), { heading: 180, dir: 'S', needleDeg: -180, isRotated: true });
  assert.equal(formatCompassHeading(359.8).isRotated, false);
});

test('buildSkyConfig follows basemap brightness rather than dark UI themes', () => {
  const dayUiDayMap = buildSkyConfig({ noMap: false, isDark: false, isDarkBasemap: false });
  const darkUiDayMap = buildSkyConfig({ noMap: false, isDark: true, isDarkBasemap: false });
  const darkMap = buildSkyConfig({ noMap: false, isDark: false, isDarkBasemap: true });
  const darkNoMap = buildSkyConfig({ noMap: true, isDark: true, isDarkBasemap: false });
  const lightNoMap = buildSkyConfig({ noMap: true, isDark: false, isDarkBasemap: false });
  assert.equal(darkUiDayMap['sky-color'], dayUiDayMap['sky-color']);
  assert.notEqual(darkMap['sky-color'], dayUiDayMap['sky-color']);
  assert.equal(darkNoMap['sky-color'], darkMap['sky-color']);
  assert.notEqual(lightNoMap['sky-color'], darkNoMap['sky-color']);
  assert.notEqual(lightNoMap['sky-color'], dayUiDayMap['sky-color']);
});

test('buildHillshadePaint locks illumination to map and configures 4-way arrays for no-map mode', () => {
  const topo = buildHillshadePaint({ noMap: false, isSatellite: false });
  const sat = buildHillshadePaint({ noMap: false, isSatellite: true });
  const noMap = buildHillshadePaint({ noMap: true, isSatellite: false });
  assert.equal(topo['hillshade-method'], 'igor');
  assert.equal(topo['hillshade-illumination-anchor'], 'map');
  assert.equal(topo['hillshade-illumination-direction'], 335);
  assert.equal(topo['hillshade-illumination-altitude'], 45);
  assert.equal('hillshade-accent-color' in topo, false);
  assert.equal(sat['hillshade-method'], 'igor');
  assert.ok(sat['hillshade-exaggeration'] < topo['hillshade-exaggeration']);
  assert.equal(noMap['hillshade-method'], 'multidirectional');
  assert.equal(noMap['hillshade-illumination-anchor'], 'map');
  assert.equal(noMap['hillshade-illumination-direction'].length, 4);
  assert.equal(noMap['hillshade-illumination-altitude'].length, 4);
  assert.equal(noMap['hillshade-shadow-color'].length, 4);
  assert.equal(noMap['hillshade-highlight-color'].length, 4);
});

test('buildColorReliefLayer toggles visibility for no-map 3D terrain', () => {
  const hidden = buildColorReliefLayer({ noMap: false });
  const visible = buildColorReliefLayer({ noMap: true });
  assert.equal(hidden.type, 'color-relief');
  assert.equal(hidden.source, 'hillshade-dem');
  assert.equal(hidden.layout.visibility, 'none');
  assert.equal(visible.layout.visibility, 'visible');
  assert.equal(visible.paint['color-relief-opacity'], 0.72);
  assert.ok(Array.isArray(visible.paint['color-relief-color']));
});

test('host TileCache whitelists AWS Terrarium DEM and sets CORS header for WebGL fetches', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const tileCacheCs = fs.readFileSync(path.join(root, 'src', 'TileCache.cs'), 'utf8');
  const tilesCs = fs.readFileSync(path.join(root, 'src', 'TrailViewerPanel.Tiles.cs'), 'utf8');
  assert.ok(tileCacheCs.includes('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/*'));
  assert.ok(tileCacheCs.includes('/elevation-tiles-prod/terrarium/'));
  assert.ok(tilesCs.includes('CoreWebView2WebResourceContext.All'));
  assert.ok(tilesCs.includes('Access-Control-Allow-Origin: *'));
  assert.ok(tilesCs.includes('"private, max-age=60"'));
  assert.ok(tilesCs.includes('"no-store"'));
  assert.ok(tilesCs.includes('CoreWebView2BrowsingDataKinds.DiskCache'));
});

test('stepRotationInertia damps angular velocity, clamps pitch, and stops below threshold', () => {
  const state = { bearing: 10, pitch: 50, bearingVel: 120, pitchVel: 40, dtSec: 0.016 };
  const first = stepRotationInertia(state);
  assert.equal(first.active, true);
  assert.ok(first.bearing > 10);
  assert.ok(first.pitch > 50 && first.pitch <= 70);
  assert.ok(first.bearingVel < 120 && first.bearingVel > 0);

  // Clamping at MAX_PITCH zeroes pitch velocity immediately.
  const clamped = stepRotationInertia({ bearing: 0, pitch: 69.8, bearingVel: 0, pitchVel: 80, dtSec: 0.016 });
  assert.equal(clamped.pitch, 70);
  assert.equal(clamped.pitchVel, 0);
  assert.equal(clamped.active, false);

  // Stepping repeatedly decays to rest cleanly.
  let cur = first;
  for (let i = 0; i < 120 && cur.active; i += 1) {
    cur = stepRotationInertia({ ...cur, dtSec: 0.016 });
  }
  assert.equal(cur.active, false);
  assert.equal(cur.bearingVel, 0);
  assert.equal(cur.pitchVel, 0);
});

test('3D mounts on style.load with capped pixelRatio and preserves is-map-dragging across rotation inertia', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const map3dJs = fs.readFileSync(path.join(root, 'viewer', 'map-3d.js'), 'utf8');
  assert.ok(map3dJs.includes("map.once('style.load'"));
  assert.ok(map3dJs.includes('pixelRatio: Math.min(2'));
  assert.ok(map3dJs.includes("map.on('movestart', on3DInteractStart)"));
  assert.ok(map3dJs.includes('!rotateInertiaActive'));
});

test('3D range highlight dims actual track layers and updateTracks refreshes highlight theme paints', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const map3dJs = fs.readFileSync(path.join(root, 'viewer', 'map-3d.js'), 'utf8');
  assert.ok(map3dJs.includes("id: 'tv-track-line'"));
  assert.ok(map3dJs.includes("id: 'tv-track-casing'"));
  assert.equal(map3dJs.includes('tv-tracks-line'), false);
  assert.equal(map3dJs.includes('tv-tracks-casing'), false);
  assert.ok(map3dJs.includes("map.setPaintProperty('tv-track-line', 'line-opacity'"));
  assert.ok(map3dJs.includes("map.setPaintProperty('tv-track-casing', 'line-opacity'"));
  assert.ok(map3dJs.includes("map.setPaintProperty('tv-range-highlight-casing', 'line-color'"));
  assert.ok(map3dJs.includes("map.setPaintProperty('tv-range-highlight-line', 'line-color'"));
  assert.ok(map3dJs.includes("map.setPaintProperty('tv-highlight-circle', 'circle-color'"));
  assert.ok(map3dJs.includes("map.setPaintProperty('tv-highlight-circle', 'circle-stroke-color'"));
});

test('is3DRotateTrigger supports middle-drag, right-drag, and Ctrl/Meta/Shift+left-drag while ignoring plain left-drag', () => {
  assert.equal(is3DRotateTrigger(null), false);
  assert.equal(is3DRotateTrigger({ button: 0 }), false);
  assert.equal(is3DRotateTrigger({ button: 0, altKey: true }), false);
  assert.equal(is3DRotateTrigger({ button: 1 }), true);
  assert.equal(is3DRotateTrigger({ button: 2 }), true);
  assert.equal(is3DRotateTrigger({ button: 0, ctrlKey: true }), true);
  assert.equal(is3DRotateTrigger({ button: 0, metaKey: true }), true);
  assert.equal(is3DRotateTrigger({ button: 0, shiftKey: true }), true);

  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const map3dJs = fs.readFileSync(path.join(root, 'viewer', 'map-3d.js'), 'utf8');
  assert.ok(map3dJs.includes('boxZoom: false'));
  assert.ok(map3dJs.includes("canvas.addEventListener('mousedown'"));
  assert.ok(map3dJs.includes("canvas.addEventListener('auxclick'"));
});
