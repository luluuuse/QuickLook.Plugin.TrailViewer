import { formatCoord } from './format.js?v=84f55edf';
import { highestPoint } from './weather.js?v=84f55edf';

function valid(point) {
  if (!point || point.lat === null || point.lat === '' || typeof point.lat === 'boolean'
    || point.lon === null || point.lon === '' || typeof point.lon === 'boolean') return null;
  return Number.isFinite(Number(point.lat)) && Number.isFinite(Number(point.lon))
    ? point
    : null;
}

function routeSummary(gpx) {
  let first = null;
  let last = null;
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  let minLon360 = Infinity;
  let maxLon360 = -Infinity;
  const include = (point) => {
    const coordinate = valid(point);
    if (!coordinate) return;
    const lat = Number(coordinate.lat);
    const lon = Number(coordinate.lon);
    const lon360 = lon < 0 ? lon + 360 : lon;
    if (!first) first = coordinate;
    last = coordinate;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lon360 < minLon360) minLon360 = lon360;
    if (lon360 > maxLon360) maxLon360 = lon360;
  };
  for (const track of gpx?.tracks || []) {
    for (const segment of track.segments || []) {
      for (const point of segment || []) include(point);
    }
  }
  for (const route of gpx?.routes || []) {
    for (const point of route.points || []) include(point);
  }
  if (!first) {
    for (const point of gpx?.waypoints || []) include(point);
  }
  let center = null;
  if (first) {
    const spanRaw = maxLon - minLon;
    const span360 = maxLon360 - minLon360;
    let centerLon = (minLon + maxLon) / 2;
    if (span360 < spanRaw) {
      centerLon = (minLon360 + maxLon360) / 2;
      if (centerLon > 180) centerLon -= 360;
    }
    center = { lat: (minLat + maxLat) / 2, lon: centerLon };
  }
  return { first, last, center };
}

/** The four fixed coordinate sources. An arbitrary map point is supplied by the picker itself. */
export function coordinateTargets(gpx) {
  const summary = routeSummary(gpx);
  return {
    start: summary.first,
    end: summary.last,
    highest: valid(highestPoint(gpx)),
    center: summary.center,
  };
}

export function coordinateText(point) {
  return formatCoord(point);
}
