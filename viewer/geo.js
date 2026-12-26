const EARTH_RADIUS_M = 6371008.8;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const GCJ_A = 6378245.0;
const GCJ_EE = 0.006693421622965943;

/** Great-circle distance between two track points, in metres. */
export function distanceMeters(a, b) {
  const dLat = (b.lat - a.lat) * DEG_TO_RAD;
  const dLon = (b.lon - a.lon) * DEG_TO_RAD;
  const sinLat = Math.sin(dLat * 0.5);
  const sinLon = Math.sin(dLon * 0.5);
  const h = sinLat * sinLat
    + Math.cos(a.lat * DEG_TO_RAD) * Math.cos(b.lat * DEG_TO_RAD) * sinLon * sinLon;
  return 2 * EARTH_RADIUS_M * Math.asin(h >= 1 ? 1 : Math.sqrt(h));
}

/** Compass bearing from north, clockwise, in degrees. */
export function bearingDegrees(a, b) {
  const lat1 = a.lat * DEG_TO_RAD;
  const lat2 = b.lat * DEG_TO_RAD;
  const dLon = (b.lon - a.lon) * DEG_TO_RAD;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2)
    - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return (Math.atan2(y, x) * RAD_TO_DEG + 360) % 360;
}

/**
 * Rough bounding check for mainland China where GCJ-02 offset applies.
 * Coordinates outside this envelope (and Taiwan Island) are left unchanged.
 */
export function isInChinaMainland(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  if (lon < 72.004 || lon > 137.8347 || lat < 0.8293 || lat > 55.8271) return false;
  // Exclude Taiwan Island where maps use WGS-84 directly.
  if (lat >= 21.8 && lat <= 25.4 && lon >= 119.9 && lon <= 122.1) return false;
  return true;
}

/**
 * Estimates the standard UTC offset (in whole hours) for a coordinate.
 * Mainland China uses unified Beijing Time (UTC+8) nationwide regardless of longitude.
 */
export function estimateTimezoneHours(lat, lon) {
  if (!Number.isFinite(lon)) return null;
  if (Number.isFinite(lat) && isInChinaMainland(lat, lon)) return 8;
  return Math.max(-12, Math.min(14, Math.round(lon / 15)));
}

function transformGcjLat(x, y) {
  let ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(y * Math.PI) + 40.0 * Math.sin((y / 3.0) * Math.PI)) * 2.0) / 3.0;
  ret += ((160.0 * Math.sin((y / 12.0) * Math.PI) + 320.0 * Math.sin((y * Math.PI) / 30.0)) * 2.0) / 3.0;
  return ret;
}

function transformGcjLon(x, y) {
  let ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(x * Math.PI) + 40.0 * Math.sin((x / 3.0) * Math.PI)) * 2.0) / 3.0;
  ret += ((150.0 * Math.sin((x / 12.0) * Math.PI) + 300.0 * Math.sin((x / 30.0) * Math.PI)) * 2.0) / 3.0;
  return ret;
}

/**
 * Converts WGS-84 coordinates to GCJ-02 ("Mars" coordinates) inside mainland China.
 * Coordinates outside mainland China are returned unchanged with `shifted: false`.
 */
export function wgs84ToGcj02(lat, lon) {
  const numLat = Number(lat);
  const numLon = Number(lon);
  if (!isInChinaMainland(numLat, numLon)) {
    return { lat: numLat, lon: numLon, shifted: false };
  }
  const dLatRaw = transformGcjLat(numLon - 105.0, numLat - 35.0);
  const dLonRaw = transformGcjLon(numLon - 105.0, numLat - 35.0);
  const radLat = (numLat / 180.0) * Math.PI;
  let magic = Math.sin(radLat);
  magic = 1 - GCJ_EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  const dLat = (dLatRaw * 180.0) / (((GCJ_A * (1 - GCJ_EE)) / (magic * sqrtMagic)) * Math.PI);
  const dLon = (dLonRaw * 180.0) / ((GCJ_A / sqrtMagic) * Math.cos(radLat) * Math.PI);
  return {
    lat: numLat + dLat,
    lon: numLon + dLon,
    shifted: true,
  };
}
