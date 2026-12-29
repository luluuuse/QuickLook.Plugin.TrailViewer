import { estimateTimezoneHours } from './geo.js?v=f794fad3';
import { getLang, t } from './i18n.js?v=f794fad3';
import { readStored, writeStored } from './storage.js?v=f794fad3';

const LOCALES = { en: 'en-US', zh: 'zh-CN' };
export const FEET_PER_METER = 3.280839895013123;
export const METERS_PER_MILE = 1609.344;
export const MPH_PER_MPS = 2.2369362920544;

/** @type {'metric' | 'imperial'} */
let currentUnitSystem = 'metric';

export function normalizeUnitSystem(value) {
  return value === 'imperial' ? 'imperial' : 'metric';
}

export function getUnitSystem() {
  return currentUnitSystem;
}

export function isImperial() {
  return currentUnitSystem === 'imperial';
}

/** @param {URLSearchParams | null} [params] */
export function initUnitSystem(params = null) {
  const fromParam = params?.get?.('unitSystem');
  const raw = fromParam || readStored('unitSystem');
  currentUnitSystem = normalizeUnitSystem(raw);
  return currentUnitSystem;
}

export function setUnitSystem(next) {
  const normalized = normalizeUnitSystem(next);
  currentUnitSystem = normalized;
  writeStored('unitSystem', normalized);
  return normalized;
}

export function distanceStepMeters() {
  return isImperial() ? METERS_PER_MILE : 1000;
}

/** @type {number | null} */
let currentTrackTzHours = null;

export function setTrackTimezoneByLongitude(lon, lat = null) {
  currentTrackTzHours = estimateTimezoneHours(lat, lon);
  return currentTrackTzHours;
}

export function getTrackTimezoneHours() {
  return currentTrackTzHours;
}

export function trackTimezoneLabel(refDate = new Date()) {
  if (currentTrackTzHours === null) return '';
  const ref = refDate instanceof Date && Number.isFinite(refDate.getTime()) ? refDate : new Date();
  const hostTzHours = Math.round(-ref.getTimezoneOffset() / 60);
  if (currentTrackTzHours === hostTzHours) return '';
  return `UTC${currentTrackTzHours >= 0 ? `+${currentTrackTzHours}` : currentTrackTzHours}`;
}

function activeTimeZoneOption() {
  if (currentTrackTzHours === null) return undefined;
  if (currentTrackTzHours === 0) return 'Etc/GMT';
  return currentTrackTzHours > 0 ? `Etc/GMT-${currentTrackTzHours}` : `Etc/GMT+${-currentTrackTzHours}`;
}

export const formatters = (() => {
  const cache = new Map();
  return () => {
    const locale = LOCALES[getLang()];
    const tzOption = activeTimeZoneOption();
    const tz = tzOption ? { timeZone: tzOption } : {};
    const key = `${locale}|${tzOption || 'local'}`;
    let set = cache.get(key);
    if (!set) {
      set = {
        date: new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', day: 'numeric', ...tz }),
        time: new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', ...tz }),
        full: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'medium', ...tz }),
        // The photo card has one line for time and elevation, so seconds are dropped: they were never useful on
        // a pin, and the shorter form leaves room for the elevation that answers "how high was this".
        short: new Intl.DateTimeFormat(locale, {
          year: 'numeric', month: '2-digit', day: '2-digit',
          hour: '2-digit', minute: '2-digit', hour12: false, ...tz,
        }),
      };
      cache.set(key, set);
    }
    return set;
  };
})();

function sameDay(a, b, dateFormat) {
  if (currentTrackTzHours !== null) {
    return dateFormat.format(a) === dateFormat.format(b);
  }
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export function formatRange(start, end) {
  if (!start) return null;
  const { date: dateFormat, time: timeFormat } = formatters();
  const tzLabel = trackTimezoneLabel(start);
  const tzSuffix = tzLabel ? ` (${tzLabel})` : '';
  if (sameDay(start, end, dateFormat)) {
    return `${dateFormat.format(start)}, ${timeFormat.format(start)} \u2013 ${timeFormat.format(end)}${tzSuffix}`;
  }
  return `${dateFormat.format(start)} ${timeFormat.format(start)} \u2013 ${dateFormat.format(end)} ${timeFormat.format(end)}${tzSuffix}`;
}

export function formatDistance(meters) {
  if (isImperial()) {
    const miles = meters / METERS_PER_MILE;
    if (miles < 0.2) {
      return `${Math.round(meters * FEET_PER_METER)} ${t('unit.ft')}`;
    }
    return `${miles.toFixed(miles < 100 ? 2 : 1)} ${t('unit.mi')}`;
  }
  if (meters < 1000) return `${Math.round(meters)} ${t('unit.m')}`;
  return `${(meters / 1000).toFixed(meters < 100000 ? 2 : 1)} ${t('unit.km')}`;
}

export function formatSpeed(metersPerSecond) {
  if (isImperial()) {
    return `${(metersPerSecond * MPH_PER_MPS).toFixed(1)} ${t('unit.mph')}`;
  }
  return `${(metersPerSecond * 3.6).toFixed(1)} ${t('unit.kmh')}`;
}

export function formatElevation(meters) {
  if (meters === null || meters === undefined) return '\u2014';
  if (isImperial()) {
    return `${Math.round(meters * FEET_PER_METER).toLocaleString()} ${t('unit.ft')}`;
  }
  return `${Math.round(meters).toLocaleString()} ${t('unit.m')}`;
}

export function formatVerticalSpeed(metersPerSecond) {
  if (!Number.isFinite(metersPerSecond)) return '\u2014';
  if (isImperial()) {
    return `${Math.round(metersPerSecond * 3600 * FEET_PER_METER)} ${t('unit.ftPerHour')}`;
  }
  return `${Math.round(metersPerSecond * 3600)} ${t('unit.mPerHour')}`;
}

export function formatDuration(seconds) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const trailingSeconds = seconds % 60;
  const unit = (value, key) => `${value} ${t(key)}`;
  if (hours >= 24) {
    return `${unit(Math.floor(hours / 24), 'unit.day')} ${unit(hours % 24, 'unit.hour')} ${unit(minutes, 'unit.minute')}`;
  }
  if (hours > 0) return `${unit(hours, 'unit.hour')} ${unit(minutes, 'unit.minute')}`;
  return minutes > 0
    ? `${unit(minutes, 'unit.minute')} ${unit(trailingSeconds, 'unit.second')}`
    : unit(trailingSeconds, 'unit.second');
}

export function formatCoord(point) {
  return `${point.lat.toFixed(6)}, ${point.lon.toFixed(6)}`;
}

/** "8.16 公里" as a number and a unit, so export can set them at two sizes on one baseline. */
export function splitUnit(text) {
  const gap = text.lastIndexOf(' ');
  return gap < 0 ? { value: text, unit: '' } : { value: text.slice(0, gap), unit: text.slice(gap + 1) };
}

export function clock(seconds) {
  const pad = (number) => String(number).padStart(2, '0');
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return `${pad(hours)}:${pad(minutes)}:${pad(Math.floor(seconds % 60))}`;
}

/** Stopwatch notation for split rows: 15:25 under an hour, and 7:19:43 when hours matter. */
export function formatTimer(seconds, forceHours = false) {
  const total = Math.max(0, Math.round(seconds));
  const pad = (number) => String(number).padStart(2, '0');
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const trailingSeconds = total % 60;
  if (hours > 0 || forceHours) return `${hours}:${pad(minutes)}:${pad(trailingSeconds)}`;
  return `${minutes}:${pad(trailingSeconds)}`;
}
