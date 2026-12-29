import { createCustomLayer, enhanceTileLayer } from './custom-layers.js?v=f794fad3';

export const DEFAULT_TILE_LAYER_OPTIONS = Object.freeze({
  keepBuffer: 2,
  updateWhenZooming: false,
  updateInterval: 90,
});

function graticule(L, map) {
  const group = L.layerGroup();
  const steps = [0.0001, 0.0002, 0.0005, 0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30];
  const style = {
    color: '#ffffff',
    opacity: 0.12,
    weight: 1,
    interactive: false,
    className: 'no-map-graticule',
  };

  function redraw() {
    group.clearLayers();
    const bounds = map.getBounds();
    const span = Math.max(bounds.getNorth() - bounds.getSouth(), 1e-6);
    const step = steps.find((candidate) => span / candidate <= 10) ?? 30;
    const south = Math.max(-90, bounds.getSouth());
    const north = Math.min(90, bounds.getNorth());
    for (let lat = Math.ceil(south / step) * step; lat <= north; lat += step) {
      group.addLayer(L.polyline([[lat, bounds.getWest()], [lat, bounds.getEast()]], style));
    }
    for (let lon = Math.ceil(bounds.getWest() / step) * step; lon <= bounds.getEast(); lon += step) {
      group.addLayer(L.polyline([[south, lon], [north, lon]], style));
    }
  }

  group.on('add', () => {
    map.on('moveend', redraw);
    redraw();
  });
  group.on('remove', () => map.off('moveend', redraw));
  return group;
}

export function createProviderLayer(L, map, provider) {
  if (provider.custom) return createCustomLayer(L, provider.custom);
  if (!provider.url) return graticule(L, map);
  return enhanceTileLayer(
    L,
    L.tileLayer(provider.url, { ...DEFAULT_TILE_LAYER_OPTIONS, ...(provider.options || {}) }),
    { retainAncestors: true },
  );
}
