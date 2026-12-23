// Pure-local NOAA solar position calculator for sunrise, sunset, and civil dusk (-6°).
// Zero network calls; handles polar day / polar night cleanly without NaN.

import { estimateTimezoneHours } from './geo.js';

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;
const SUNRISE_ALT_DEG = -0.833;
const CIVIL_TWILIGHT_ALT_DEG = -6.0;
const MS_PER_DAY = 86400000;

function julianDayFromUtcNoon(year, month, day) {
  const utcNoonMs = Date.UTC(year, month - 1, day, 12, 0, 0);
  return utcNoonMs / MS_PER_DAY + 2440587.5;
}

function solarParamsForJulianDay(jd) {
  const jc = (jd - 2451545.0) / 36525.0;
  const geomMeanLongSun = (280.46646 + jc * (36000.76983 + jc * 0.0003032)) % 360;
  const geomMeanAnomSun = 357.52911 + jc * (35999.05029 - 0.0001537 * jc);
  const eccentEarthOrbit = 0.016708634 - jc * (0.000042037 + 0.0000001267 * jc);
  const sunEqOfCtr = Math.sin(geomMeanAnomSun * RAD) * (1.914602 - jc * (0.004817 + 0.000014 * jc))
    + Math.sin(2 * geomMeanAnomSun * RAD) * (0.019993 - 0.000101 * jc)
    + Math.sin(3 * geomMeanAnomSun * RAD) * 0.000289;
  const sunTrueLong = geomMeanLongSun + sunEqOfCtr;
  const sunAppLong = sunTrueLong - 0.00569 - 0.00478 * Math.sin((125.04 - 1934.136 * jc) * RAD);
  const meanObliqEcliptic = 23 + (26 + ((21.448 - jc * (46.815 + jc * (0.00059 - jc * 0.001813))) / 60)) / 60;
  const obliqCorr = meanObliqEcliptic + 0.00256 * Math.cos((125.04 - 1934.136 * jc) * RAD);
  const declRad = Math.asin(Math.sin(obliqCorr * RAD) * Math.sin(sunAppLong * RAD));
  const y = Math.tan((obliqCorr / 2) * RAD) ** 2;
  const eqOfTimeMinutes = 4 * DEG * (
    y * Math.sin(2 * geomMeanLongSun * RAD)
    - 2 * eccentEarthOrbit * Math.sin(geomMeanAnomSun * RAD)
    + 4 * eccentEarthOrbit * y * Math.sin(geomMeanAnomSun * RAD) * Math.cos(2 * geomMeanLongSun * RAD)
    - 0.5 * y * y * Math.sin(4 * geomMeanLongSun * RAD)
    - 1.25 * eccentEarthOrbit * eccentEarthOrbit * Math.sin(2 * geomMeanAnomSun * RAD)
  );
  return { declRad, eqOfTimeMinutes };
}

function solveEventMinutesUtc(latRad, lonDeg, baseJd, altDeg, isRising) {
  const approxUtcMinutes = 720 - 4 * lonDeg;
  let jd = baseJd + (approxUtcMinutes - 720) / 1440;
  let lastMinutes = null;

  // Two passes refine declination and equation of time to the actual event moment (< 1 min error).
  for (let pass = 0; pass < 2; pass++) {
    const { declRad, eqOfTimeMinutes } = solarParamsForJulianDay(jd);
    const cosH = (Math.sin(altDeg * RAD) - Math.sin(latRad) * Math.sin(declRad))
      / (Math.cos(latRad) * Math.cos(declRad));
    if (cosH > 1) return { state: 'polar-night', minutesUtc: null };
    if (cosH < -1) return { state: 'polar-day', minutesUtc: null };
    const haDeg = Math.acos(cosH) * DEG;
    const noonMinutesUtc = 720 - 4 * lonDeg - eqOfTimeMinutes;
    lastMinutes = isRising ? noonMinutesUtc - 4 * haDeg : noonMinutesUtc + 4 * haDeg;
    jd = baseJd + (lastMinutes - 720) / 1440;
  }

  return { state: 'normal', minutesUtc: lastMinutes };
}

function computeSunTimesForYmd(lat, lon, year, month, day) {
  if (lat === null || lat === '' || typeof lat === 'boolean'
    || lon === null || lon === '' || typeof lon === 'boolean') {
    return { civilDawn: null, sunrise: null, sunset: null, civilDusk: null, polarState: null };
  }
  const numLat = Number(lat);
  const numLon = Number(lon);
  if (!Number.isFinite(numLat) || !Number.isFinite(numLon)) {
    return { civilDawn: null, sunrise: null, sunset: null, civilDusk: null, polarState: null };
  }
  const utcDayStartMs = Date.UTC(year, month - 1, day, 0, 0, 0);
  const baseJd = julianDayFromUtcNoon(year, month, day);
  const clampedLat = Math.max(-89.9, Math.min(89.9, numLat));
  const latRad = clampedLat * RAD;

  const dawn = solveEventMinutesUtc(latRad, numLon, baseJd, CIVIL_TWILIGHT_ALT_DEG, true);
  const rise = solveEventMinutesUtc(latRad, numLon, baseJd, SUNRISE_ALT_DEG, true);
  const set = solveEventMinutesUtc(latRad, numLon, baseJd, SUNRISE_ALT_DEG, false);
  const dusk = solveEventMinutesUtc(latRad, numLon, baseJd, CIVIL_TWILIGHT_ALT_DEG, false);

  const toDate = (minutesUtc) => (
    minutesUtc !== null && Number.isFinite(minutesUtc)
      ? new Date(utcDayStartMs + Math.round(minutesUtc * 60000))
      : null
  );

  const polarState = rise.state !== 'normal' ? rise.state : (set.state !== 'normal' ? set.state : null);
  return {
    civilDawn: toDate(dawn.minutesUtc),
    sunrise: toDate(rise.minutesUtc),
    sunset: toDate(set.minutesUtc),
    civilDusk: toDate(dusk.minutesUtc),
    polarState,
  };
}

/**
 * @param {number | null | undefined} lon
 * @param {number | null | undefined} [lat]
 */
function estimatedTzHours(lon, lat = null) {
  return estimateTimezoneHours(lat, lon);
}

/**
 * Returns a compact timezone label (e.g. "UTC+1", "UTC-7") when the coordinate's
 * standard timezone differs from the host PC's timezone; otherwise returns ''.
 * @param {number | null | undefined} lon
 * @param {Date} [date]
 * @param {number | null | undefined} [lat]
 */
/**
 * @param {number | null | undefined} lon
 * @param {Date | number} [date]
 * @param {number | null | undefined} [lat]
 */
export function formatSunTzLabel(lon, date = new Date(), lat = null) {
  if (!Number.isFinite(lon)) return '';
  const ref = date instanceof Date && Number.isFinite(date.getTime()) ? date : new Date();
  const tzHours = estimatedTzHours(lon, lat);
  if (tzHours === null) return '';
  const hostTzHours = Math.round(-ref.getTimezoneOffset() / 60);
  if (tzHours === hostTzHours) return '';
  return `UTC${tzHours >= 0 ? `+${tzHours}` : tzHours}`;
}

/**
 * Computes sunrise, sunset, and civil dusk (-6°) for a given latitude, longitude, and calendar date.
 * @param {number} lat
 * @param {number} lon
 * @param {Date} [date]
 */
export function computeSunTimes(lat, lon, date = new Date()) {
  const refDate = date instanceof Date && Number.isFinite(date.getTime()) ? date : new Date();
  if (Number.isFinite(lon)) {
    const tzHours = estimatedTzHours(lon, lat);
    const hostTzHours = Math.round(-refDate.getTimezoneOffset() / 60);
    if (tzHours !== null && tzHours !== hostTzHours) {
      const shifted = new Date(refDate.getTime() + tzHours * 3600000);
      return computeSunTimesForYmd(lat, lon, shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, shifted.getUTCDate());
    }
  }
  return computeSunTimesForYmd(lat, lon, refDate.getFullYear(), refDate.getMonth() + 1, refDate.getDate());
}

/** Formats a Date as HH:mm (24-hour) in the trail's estimated local timezone (or host timezone if lon is omitted). */
/**
 * @param {Date | number} date
 * @param {number | null | undefined} [lon]
 * @param {number | null | undefined} [lat]
 */
export function formatSunClock(date, lon = null, lat = null) {
  if (!(date instanceof Date) || !Number.isFinite(date.getTime())) return '—';
  if (Number.isFinite(lon)) {
    const tzHours = estimatedTzHours(lon, lat);
    const hostTzHours = Math.round(-date.getTimezoneOffset() / 60);
    if (tzHours !== null && tzHours !== hostTzHours) {
      const shifted = new Date(date.getTime() + tzHours * 3600000);
      const hh = String(shifted.getUTCHours()).padStart(2, '0');
      const mm = String(shifted.getUTCMinutes()).padStart(2, '0');
      return `${hh}:${mm}`;
    }
  }
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Computes the true solar altitude (degrees) and whether the sun is rising at a given UTC timestamp.
 * Completely independent of the host computer's local timezone.
 */
function solarAltitudeAt(lat, lon, ms) {
  const clampedLat = Math.max(-89.9, Math.min(89.9, lat));
  const latRad = clampedLat * RAD;
  const jd = ms / MS_PER_DAY + 2440587.5;
  const { declRad, eqOfTimeMinutes } = solarParamsForJulianDay(jd);
  const utcMinutes = (((ms % MS_PER_DAY) + MS_PER_DAY) % MS_PER_DAY) / 60000;
  const trueSolarMin = (((utcMinutes + eqOfTimeMinutes + 4 * lon) % 1440) + 1440) % 1440;
  const haDeg = trueSolarMin / 4 - 180;
  const sinAlt = Math.sin(latRad) * Math.sin(declRad)
    + Math.cos(latRad) * Math.cos(declRad) * Math.cos(haDeg * RAD);
  const altDeg = Math.asin(Math.max(-1, Math.min(1, sinAlt))) * DEG;
  return { altDeg, isRising: haDeg < 0 };
}

function solarPhaseAtPoint(lat, lon, ms) {
  const { altDeg, isRising } = solarAltitudeAt(lat, lon, ms);
  if (altDeg >= SUNRISE_ALT_DEG) return 'day';
  if (altDeg >= CIVIL_TWILIGHT_ALT_DEG) return isRising ? 'dawn' : 'dusk';
  return 'night';
}

function localSolarYmd(lon, ms, dayOffset = 0) {
  const d = new Date(ms + Math.round(lon * 4 * 60000) + dayOffset * MS_PER_DAY);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

/**
 * Analyses daylight/twilight/night spans and exact solar transition milestones along a timed route.
 * Pure local calculation (zero network, host-timezone independent); returns null without timestamps.
 * @param {Array<{ lat: number, lon: number, along: number, time?: Date }>} points
 * @param {number} totalDistanceMeters
 */
export function analyseSolarProfile(points, totalDistanceMeters) {
  if (!Array.isArray(points) || points.length < 2 || !(totalDistanceMeters > 0)) return null;

  /** @type {Array<{ lat: number, lon: number, along: number, ms: number, date: Date }>} */
  const timed = [];
  for (let i = 0; i < points.length; i += 1) {
    const pt = points[i];
    if (!pt || !(pt.time instanceof Date) || !Number.isFinite(pt.time.getTime())) continue;
    if (!Number.isFinite(pt.lat) || !Number.isFinite(pt.lon) || !Number.isFinite(pt.along)) continue;
    timed.push({ lat: pt.lat, lon: pt.lon, along: pt.along, ms: pt.time.getTime(), date: pt.time });
  }
  if (timed.length < 2) return null;

  /** @type {Map<string, ReturnType<typeof computeSunTimesForYmd>>} */
  const dayCache = new Map();
  const sunForSolarDay = (lat, lon, ms, dayOffset = 0) => {
    const { year, month, day } = localSolarYmd(lon, ms, dayOffset);
    const key = `${year}-${month}-${day}`;
    let cached = dayCache.get(key);
    if (!cached) {
      cached = computeSunTimesForYmd(lat, lon, year, month, day);
      dayCache.set(key, cached);
    }
    return cached;
  };

  /** @type {Array<{ phase: 'night' | 'dawn' | 'day' | 'dusk', fromAlong: number, toAlong: number, fromRatio: number, toRatio: number }>} */
  const spans = [];
  /** @type {Array<{ kind: 'dawn' | 'sunrise' | 'sunset' | 'dusk', along: number, ratio: number, time: Date }>} */
  const events = [];
  const pushSpan = (phase, fromAlong, toAlong) => {
    if (toAlong <= fromAlong) return;
    const fromRatio = Math.max(0, Math.min(1, fromAlong / totalDistanceMeters));
    const toRatio = Math.max(0, Math.min(1, toAlong / totalDistanceMeters));
    const last = spans[spans.length - 1];
    if (last && last.phase === phase && Math.abs(last.toAlong - fromAlong) < 1e-6) {
      last.toAlong = toAlong;
      last.toRatio = toRatio;
    } else {
      spans.push({ phase, fromAlong, toAlong, fromRatio, toRatio });
    }
  };

  let hasNonDay = false;
  for (let i = 1; i < timed.length; i += 1) {
    const a = timed[i - 1];
    const b = timed[i];
    if (b.along <= a.along) continue;
    const midLat = (a.lat + b.lat) * 0.5;
    const midLon = (a.lon + b.lon) * 0.5;
    const dt = b.ms - a.ms;

    // Collect any solar transition timestamps falling strictly within (a.ms, b.ms]
    /** @type {Array<{ kind: 'dawn' | 'sunrise' | 'sunset' | 'dusk', ms: number, date: Date }>} */
    const crossings = [];
    if (dt > 0) {
      const candidates = [];
      const addFrom = (sun) => {
        if (sun.civilDawn) candidates.push({ kind: /** @type {const} */ ('dawn'), date: sun.civilDawn, ms: sun.civilDawn.getTime() });
        if (sun.sunrise) candidates.push({ kind: /** @type {const} */ ('sunrise'), date: sun.sunrise, ms: sun.sunrise.getTime() });
        if (sun.sunset) candidates.push({ kind: /** @type {const} */ ('sunset'), date: sun.sunset, ms: sun.sunset.getTime() });
        if (sun.civilDusk) candidates.push({ kind: /** @type {const} */ ('dusk'), date: sun.civilDusk, ms: sun.civilDusk.getTime() });
      };
      const ymdA = localSolarYmd(a.lon, a.ms, 0);
      const ymdB = localSolarYmd(b.lon, b.ms, 0);
      const dayStartA = Date.UTC(ymdA.year, ymdA.month - 1, ymdA.day);
      const dayStartB = Date.UTC(ymdB.year, ymdB.month - 1, ymdB.day);
      const daySpan = Math.min(30, Math.max(0, Math.round((dayStartB - dayStartA) / 86400000)));
      for (let d = 0; d <= daySpan; d += 1) {
        const frac = daySpan > 0 ? d / daySpan : 0;
        const sampleLat = a.lat + (b.lat - a.lat) * frac;
        const sampleLon = a.lon + (b.lon - a.lon) * frac;
        const sampleMs = a.ms + d * 86400000;
        addFrom(sunForSolarDay(sampleLat, sampleLon, Math.min(sampleMs, b.ms), 0));
      }
      const seenMs = new Set();
      for (const c of candidates) {
        if (c.ms > a.ms && c.ms <= b.ms && !seenMs.has(c.ms)) {
          seenMs.add(c.ms);
          crossings.push(c);
        }
      }
      crossings.sort((x, y) => x.ms - y.ms);
    }

    let cursorAlong = a.along;
    let cursorMs = a.ms;
    for (const cross of crossings) {
      const frac = Math.max(0, Math.min(1, (cross.ms - a.ms) / dt));
      const crossAlong = a.along + (b.along - a.along) * frac;
      const phase = solarPhaseAtPoint(midLat, midLon, (cursorMs + cross.ms) * 0.5);
      if (phase !== 'day') hasNonDay = true;
      pushSpan(phase, cursorAlong, crossAlong);
      events.push({
        kind: cross.kind,
        along: crossAlong,
        ratio: Math.max(0, Math.min(1, crossAlong / totalDistanceMeters)),
        time: cross.date,
      });
      hasNonDay = true;
      cursorAlong = crossAlong;
      cursorMs = cross.ms;
    }

    const tailPhase = solarPhaseAtPoint(midLat, midLon, (cursorMs + b.ms) * 0.5);
    if (tailPhase !== 'day') hasNonDay = true;
    pushSpan(tailPhase, cursorAlong, b.along);
  }

  if (spans.length === 0) return null;

  /**
   * Describes the solar phase and countdown to dusk/dawn for any hovered track point.
   * @param {{ lat: number, lon: number, time?: Date }} point
   */
  function describePoint(point) {
    if (!point || !(point.time instanceof Date) || !Number.isFinite(point.time.getTime())) return null;
    if (!Number.isFinite(point.lat) || !Number.isFinite(point.lon)) return null;
    const ms = point.time.getTime();
    const phase = solarPhaseAtPoint(point.lat, point.lon, ms);
    let untilDuskMin = null;
    let untilDawnMin = null;
    if (phase === 'day' || phase === 'dusk') {
      for (const offset of [0, 1]) {
        const dusk = sunForSolarDay(point.lat, point.lon, ms, offset).civilDusk;
        if (dusk && dusk.getTime() > ms) {
          untilDuskMin = Math.max(1, Math.round((dusk.getTime() - ms) / 60000));
          break;
        }
      }
    } else if (phase === 'night') {
      for (const offset of [0, 1]) {
        const dawn = sunForSolarDay(point.lat, point.lon, ms, offset).civilDawn;
        if (dawn && dawn.getTime() > ms) {
          untilDawnMin = Math.max(1, Math.round((dawn.getTime() - ms) / 60000));
          break;
        }
      }
    }
    return { phase, untilDuskMin, untilDawnMin };
  }

  return { hasNonDay, spans, events, describePoint };
}
