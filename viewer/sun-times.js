// Pure-local NOAA solar position calculator for sunrise, sunset, and civil dusk (-6°).
// Zero network calls; handles polar day / polar night cleanly without NaN.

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

/**
 * Computes sunrise, sunset, and civil dusk (-6°) for a given latitude, longitude, and calendar date.
 * @param {number} lat
 * @param {number} lon
 * @param {Date} [date]
 */
export function computeSunTimes(lat, lon, date = new Date()) {
  const numLat = Number(lat);
  const numLon = Number(lon);
  if (!Number.isFinite(numLat) || !Number.isFinite(numLon)) {
    return { sunrise: null, sunset: null, civilDusk: null, polarState: null };
  }
  const refDate = date instanceof Date && Number.isFinite(date.getTime()) ? date : new Date();
  const year = refDate.getFullYear();
  const month = refDate.getMonth() + 1;
  const day = refDate.getDate();
  const utcDayStartMs = Date.UTC(year, month - 1, day, 0, 0, 0);
  const baseJd = julianDayFromUtcNoon(year, month, day);
  const clampedLat = Math.max(-89.9, Math.min(89.9, numLat));
  const latRad = clampedLat * RAD;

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
    sunrise: toDate(rise.minutesUtc),
    sunset: toDate(set.minutesUtc),
    civilDusk: toDate(dusk.minutesUtc),
    polarState,
  };
}

/** Formats a Date as local HH:mm (24-hour). */
export function formatSunClock(date) {
  if (!(date instanceof Date) || !Number.isFinite(date.getTime())) return '—';
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}
