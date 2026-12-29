// Pure data-mining engine for the Annual Trail Recap (Phase 1 offline MVP).
// Zero DOM access; deterministic and unit-testable.

import { FEET_PER_METER, METERS_PER_MILE, formatDistance, formatElevation, formatSpeed, isImperial } from './format.js?v=aa8ce130';
import { distanceMeters, estimateTimezoneHours } from './geo.js?v=aa8ce130';
import { computeSunTimes } from './sun-times.js?v=aa8ce130';
import {
  extractCoreMountainName,
  extractDescPeakHint,
  lookupOfflinePeakMultiPoint,
  lookupOfflineRegion,
  resolveSmartTrackMeta,
} from './recap-regions.js?v=aa8ce130';
import { extractRouteFingerprint, matchRouteFingerprints } from './recap-fingerprint.js?v=aa8ce130';

/** @type {((lon: number, lat: number) => { id: number | string, zh?: string, en?: string } | null) | null} */
let chinaProvinceFinder = null;
/** @type {((lon: number, lat: number) => { id: number | string, zh?: string, en?: string } | null) | null} */
let worldCountryFinder = null;
/** @type {Promise<void> | null} */
let geoMapsLoader = null;

/**
 * Lazily load China province and world country polygon datasets before building Annual Recap datasets.
 */
export async function ensureRecapGeoMaps() {
  if (chinaProvinceFinder && worldCountryFinder) return;
  if (!geoMapsLoader) {
    geoMapsLoader = Promise.all([
      import('./recap-china-map.js?v=aa8ce130'),
      import('./recap-world-map.js?v=aa8ce130'),
    ]).then(([cnMod, worldMod]) => {
      chinaProvinceFinder = cnMod.findChinaProvince;
      worldCountryFinder = worldMod.findWorldCountry;
    }).catch((err) => {
      geoMapsLoader = null;
      throw err;
    });
  }
  await geoMapsLoader;
}

export const RECAP_MIN_OVERLAY_TRACKS = 2;

/**
 * Determine whether the seasonal Annual Trail Recap promotional entry should be shown.
 * Active from Dec 1 through Jan 31 each season (Dec shows current year; Jan shows previous year).
 * @param {Date} [now]
 * @returns {{ active: boolean, year: number }}
 */
export function getSeasonalRecapWindow(now = new Date()) {
  const month = now.getMonth();
  const y = now.getFullYear();
  if (month === 11) return { active: true, year: y };
  if (month === 0) return { active: true, year: y - 1 };
  return { active: false, year: y };
}
const EVEREST_METERS = 8848.86;
const MAX_POLYLINE_POINTS = 180;
const MAX_PROFILE_SAMPLES = 150;
const MIN_VALID_YEAR = 2000;
const STATIONARY_SPEED_MS = 0.35;
const STATIONARY_STEP_M = 8;
const VEHICLE_SPEED_MS = 7.0; // ~25.2 km/h sustained vehicle speed
const VEHICLE_BRIDGE_SPEED_MS = 4.2; // ~15.1 km/h mountain switchback climb between two confirmed vehicle runs
const VEHICLE_BRIDGE_MAX_WALL_SEC = 3600; // max 60 min gap to bridge two confirmed vehicle runs
const VEHICLE_MIN_SECONDS = 180;
const VEHICLE_MIN_METERS = 1200;
const SPEED_WINDOW_MIN_SECONDS = 30;
const SPEED_WINDOW_MIN_METERS = 50;
const NON_HIKING_SPORT_RE = /\b(?:cycl\w*|bik\w*|ride|riding|driving|auto\w*|car|motor\w*|ski\w*|snowboard\w*|swim\w*|kayak\w*|row\w*|sail\w*|boat\w*|flight|golf)\b|骑行|自行车|公路车|山地车|自驾|开车|驾车|滑雪|游泳|划船|皮划艇|帆船/i;
const HIKING_SPORT_RE = /\b(?:hik\w*|walk\w*|mountaineer\w*|trek\w*|trail\w*|climb\w*|backcountry|foot)\b|徒步|登山|爬山|穿越|越野跑|步行|健行/i;

function isValidCoord(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return false;
  if (Math.abs(lat) < 0.001 && Math.abs(lon) < 0.001) return false;
  return true;
}

function isValidTimestamp(d) {
  if (!(d instanceof Date)) return false;
  const ms = d.getTime();
  if (!Number.isFinite(ms)) return false;
  if (d.getUTCFullYear() < MIN_VALID_YEAR) return false;
  if (ms > Date.now() + 86400000) return false;
  return true;
}

function medianOf(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function percentileNum(arr, p) {
  if (!arr.length) return 0;
  const sorted = arr.slice().sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, (sorted.length - 1) * p));
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return lo === hi ? sorted[lo] : sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

/**
 * Compute rolling-window smoothed speed (m/s) for each step (>= 30s or >= 50m) to reject single-point GPS spikes.
 * @param {Array<{ d: number, dt: number | null, speedMs: number | null }>} steps
 * @returns {Array<number | null>}
 */
function computeSmoothedStepSpeeds(steps) {
  const n = steps.length;
  /** @type {Array<number | null>} */
  const out = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    const cur = steps[i];
    if (cur.dt === null || cur.dt <= 0 || cur.dt > 300 || cur.d >= 2500) continue;
    let winSec = cur.dt;
    let winDist = cur.d;
    let lo = i;
    let hi = i;
    while (winSec < SPEED_WINDOW_MIN_SECONDS && winDist < SPEED_WINDOW_MIN_METERS) {
      let expanded = false;
      if (lo > 0) {
        const prev = steps[lo - 1];
        if (prev.dt !== null && prev.dt > 0 && prev.dt <= 300 && prev.d < 2500) {
          lo -= 1;
          winSec += prev.dt;
          winDist += prev.d;
          expanded = true;
        }
      }
      if (winSec >= SPEED_WINDOW_MIN_SECONDS || winDist >= SPEED_WINDOW_MIN_METERS) break;
      if (hi + 1 < n) {
        const next = steps[hi + 1];
        if (next.dt !== null && next.dt > 0 && next.dt <= 300 && next.d < 2500) {
          hi += 1;
          winSec += next.dt;
          winDist += next.d;
          expanded = true;
        }
      }
      if (!expanded || winSec >= 90) break;
    }
    out[i] = winSec > 0 ? winDist / winSec : cur.speedMs;
  }
  return out;
}

/**
 * Collect smoothed window speeds (km/h, each bucket >= 30s or >= 50m) for robust non-hiking speed percentiles.
 * @param {Array<{ d: number, dt: number | null, speedMs: number | null }>} steps
 * @param {boolean[]} vehicleFlags
 * @param {boolean} excludeVehicle
 * @param {number[]} target
 */
function collectWindowSpeedsKmh(steps, vehicleFlags, excludeVehicle, target) {
  let winDist = 0;
  let winSec = 0;
  for (let i = 0; i < steps.length; i++) {
    const { d, dt, speedMs } = steps[i];
    const isVehicle = vehicleFlags[i];
    const isStationary = dt !== null && speedMs !== null && speedMs < STATIONARY_SPEED_MS && d < STATIONARY_STEP_M;
    const isValid = d > 0 && d < 2500 && dt !== null && dt > 0 && dt <= 300 && !isStationary && !(excludeVehicle && isVehicle);
    if (!isValid) {
      if (winSec >= SPEED_WINDOW_MIN_SECONDS || (winDist >= SPEED_WINDOW_MIN_METERS && winSec > 0)) {
        target.push((winDist / winSec) * 3.6);
      }
      winDist = 0;
      winSec = 0;
      continue;
    }
    winDist += d;
    winSec += dt;
    if (winSec >= SPEED_WINDOW_MIN_SECONDS || winDist >= SPEED_WINDOW_MIN_METERS) {
      target.push((winDist / winSec) * 3.6);
      winDist = 0;
      winSec = 0;
    }
  }
  if (winSec >= SPEED_WINDOW_MIN_SECONDS || (winDist >= SPEED_WINDOW_MIN_METERS && winSec > 0)) {
    target.push((winDist / winSec) * 3.6);
  }
}

/**
 * Mark sustained vehicle/shuttle runs (smoothed speed >= 25.2 km/h for >= 3 min and >= 1.2 km) inside a segment's step list.
 * Allows brief (< 15s) slowdowns inside a run (e.g. traffic stops).
 * @param {Array<{ prev?: any, pt?: any, d: number, dt: number | null, speedMs: number | null }>} steps
 * @param {Array<number | null>} smoothedSpeeds
 * @returns {boolean[]}
 */
function detectVehicleSteps(steps, smoothedSpeeds) {
  const n = steps.length;
  const flags = new Array(n).fill(false);
  /** @type {Array<{ start: number, end: number }>} */
  const confirmedRuns = [];
  let i = 0;
  while (i < n) {
    const st = steps[i];
    const effSpeed = smoothedSpeeds[i] ?? st.speedMs;
    if (effSpeed !== null && effSpeed >= VEHICLE_SPEED_MS && st.dt !== null && st.dt > 0 && st.dt <= 300) {
      let j = i;
      let runSec = 0;
      let runDist = 0;
      let slowGapSec = 0;
      let lastFastIdx = i;
      while (j < n) {
        const cur = steps[j];
        if (cur.dt === null || cur.dt <= 0 || cur.dt > 300) break;
        const curSpeed = smoothedSpeeds[j] ?? cur.speedMs;
        if (curSpeed !== null && curSpeed >= VEHICLE_SPEED_MS) {
          runSec += cur.dt;
          runDist += cur.d;
          slowGapSec = 0;
          lastFastIdx = j;
          j += 1;
        } else if (slowGapSec + cur.dt <= 15) {
          slowGapSec += cur.dt;
          runSec += cur.dt;
          runDist += cur.d;
          j += 1;
        } else {
          break;
        }
      }
      if (runSec >= VEHICLE_MIN_SECONDS && runDist >= VEHICLE_MIN_METERS) {
        for (let k = i; k <= lastFastIdx; k++) flags[k] = true;
        confirmedRuns.push({ start: i, end: lastFastIdx });
      }
      i = Math.max(i + 1, lastFastIdx + 1);
    } else {
      i += 1;
    }
  }

  // Bridge intermediate mountain-switchback / slow-climb gaps sandwiched between two confirmed vehicle runs
  for (let r = 0; r < confirmedRuns.length - 1; r++) {
    const gapStart = confirmedRuns[r].end + 1;
    const gapEnd = confirmedRuns[r + 1].start - 1;
    if (gapStart > gapEnd) continue;
    const prevEndTime = steps[confirmedRuns[r].end]?.pt?.time;
    const nextStartTime = steps[confirmedRuns[r + 1].start]?.prev?.time;
    let wallSec = null;
    if (prevEndTime && nextStartTime) {
      wallSec = (nextStartTime.getTime() - prevEndTime.getTime()) / 1000;
      if (wallSec <= 0 || wallSec > VEHICLE_BRIDGE_MAX_WALL_SEC) continue;
    }
    let gapDist = 0;
    let gapSec = 0;
    for (let k = gapStart; k <= gapEnd; k++) {
      const st = steps[k];
      if (st.dt !== null && st.dt > 0) {
        if (st.d > 0 && st.d < 2500) gapDist += st.d;
        gapSec += st.dt;
      }
    }
    const denomSec = wallSec !== null ? Math.max(gapSec, wallSec) : gapSec;
    if (gapSec > 0 && denomSec > 0 && gapDist / denomSec >= VEHICLE_BRIDGE_SPEED_MS) {
      for (let k = gapStart; k <= gapEnd; k++) flags[k] = true;
    }
  }

  return flags;
}

/**
 * Downsample an array uniformly while preserving first and last points.
 * @template T
 * @param {readonly T[]} arr
 * @param {number} maxCount
 * @returns {T[]}
 */
function downsampleUniform(arr, maxCount) {
  if (!Array.isArray(arr) || arr.length <= maxCount) return Array.isArray(arr) ? arr.slice() : [];
  const out = [];
  const step = (arr.length - 1) / (maxCount - 1);
  for (let i = 0; i < maxCount; i++) {
    out.push(arr[Math.round(i * step)]);
  }
  return out;
}

/**
 * Downsample synchronized heart-rate + elevation points by distance into a compact sparkline
 * while gently smoothing HR jitter and preserving the true peak HR bucket.
 * @param {Array<{ dist: number, hr: number, ele: number | null }>} samples
 * @param {number} [targetCount]
 * @returns {Array<{ hr: number, ele: number | null }> | null}
 */
function buildHrEleSparkline(samples, targetCount = 48) {
  if (!Array.isArray(samples) || samples.length < 2) return null;
  const n = samples.length;
  if (n <= targetCount) {
    return samples.map((s) => ({
      hr: Math.round(s.hr),
      ele: s.ele !== null ? Math.round(s.ele) : null,
    }));
  }

  const startDist = samples[0].dist;
  const endDist = samples[n - 1].dist;
  const spanDist = endDist - startDist;
  const useDist = Number.isFinite(spanDist) && spanDist > 50;

  const buckets = Array.from({ length: targetCount }, () => ({
    hrSum: 0,
    hrCount: 0,
    eleSum: 0,
    eleCount: 0,
  }));

  for (let i = 0; i < n; i++) {
    const s = samples[i];
    const ratio = useDist ? (s.dist - startDist) / spanDist : i / (n - 1);
    const bi = Math.max(0, Math.min(targetCount - 1, Math.floor(ratio * targetCount)));
    const b = buckets[bi];
    b.hrSum += s.hr;
    b.hrCount += 1;
    if (s.ele !== null) {
      b.eleSum += s.ele;
      b.eleCount += 1;
    }
  }

  /** @type {Array<{ hr: number, ele: number | null }>} */
  const rawSeries = [];
  for (let i = 0; i < targetCount; i++) {
    const b = buckets[i];
    if (b.hrCount === 0) continue;
    rawSeries.push({
      hr: b.hrSum / b.hrCount,
      ele: b.eleCount > 0 ? b.eleSum / b.eleCount : null,
    });
  }
  if (rawSeries.length < 2) return null;

  // Uniform 3-point HR smoothing so single-second spikes never squash the overall climb curve
  return rawSeries.map((pt, idx) => {
    const prevHr = idx > 0 ? rawSeries[idx - 1].hr : pt.hr;
    const nextHr = idx + 1 < rawSeries.length ? rawSeries[idx + 1].hr : pt.hr;
    const smoothHr = prevHr * 0.25 + pt.hr * 0.5 + nextHr * 0.25;
    return {
      hr: Math.round(smoothHr),
      ele: pt.ele !== null ? Math.round(pt.ele) : null,
    };
  });
}

/**
 * Convert a Date to local year/month/day/hour using track coordinate timezone estimate.
 * @param {Date} date
 * @param {number | null} tzHours
 */
function toLocalParts(date, tzHours) {
  const offsetHours = Number.isFinite(tzHours) ? /** @type {number} */ (tzHours) : Math.round(-date.getTimezoneOffset() / 60);
  const shifted = new Date(date.getTime() + offsetHours * 3600000);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth(); // 0..11
  const day = shifted.getUTCDate();
  const hour = shifted.getUTCHours() + shifted.getUTCMinutes() / 60;
  const dayKey = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { year, month, day, hour, dayKey, offsetHours };
}

function createEleAccumulator(initialEle, deadband = 2.0, maxStep = 220) {
  let smoothEle = initialEle;
  /** @type {number | null} */
  let pendingJumpEle = null;
  let ascent = 0;
  let descent = 0;
  return {
    push(ele) {
      if (ele === null || ele === undefined) return;
      if (smoothEle === null) {
        smoothEle = ele;
        pendingJumpEle = null;
        return;
      }
      const delta = ele - smoothEle;
      if (Math.abs(delta) <= maxStep) {
        pendingJumpEle = null;
        if (Math.abs(delta) >= deadband) {
          if (delta > 0) ascent += delta;
          else descent += -delta;
          smoothEle = ele;
        }
      } else if (pendingJumpEle !== null && Math.abs(ele - pendingJumpEle) <= maxStep) {
        // Two consecutive points confirm a real elevation level shift (e.g. barometer reset / sparse route);
        // re-anchor without counting the discontinuity as ascent/descent so subsequent climb still accumulates.
        smoothEle = ele;
        pendingJumpEle = null;
      } else {
        pendingJumpEle = ele;
      }
    },
    reset(ele) {
      smoothEle = ele;
      pendingJumpEle = null;
    },
    get ascent() { return ascent; },
    get descent() { return descent; },
  };
}

function computeSafeEleExtrema(elePoints) {
  let maxEle = -Infinity;
  let minEle = Infinity;
  /** @type {{ lat: number, lon: number } | null} */
  let peakPoint = null;
  if (elePoints.length >= 5) {
    for (let i = 0; i < elePoints.length; i++) {
      const lo = Math.max(0, i - 2);
      const hi = Math.min(elePoints.length - 1, i + 2);
      const win = [];
      for (let k = lo; k <= hi; k++) win.push(elePoints[k].ele);
      const rawE = elePoints[i].ele;
      const med = medianOf(win);
      const safeE = Math.abs(rawE - med) > 120 ? med : rawE;
      if (safeE > maxEle) {
        maxEle = safeE;
        peakPoint = { lat: elePoints[i].lat, lon: elePoints[i].lon };
      }
      if (safeE < minEle) minEle = safeE;
    }
  } else {
    for (const p of elePoints) {
      const e = p.ele;
      if (e > maxEle) {
        maxEle = e;
        peakPoint = { lat: p.lat, lon: p.lon };
      }
      if (e < minEle) minEle = e;
    }
  }
  return { maxEle, minEle, peakPoint };
}

/**
 * Extract normalized metrics and compact vector shapes from a single parsed track entry.
 * @param {{ id?: string, sourceId?: string | null, rawFileName?: string, name?: string, parsed: any, summary?: any, ascent?: number | null, isPrimary?: boolean }} item
 * @param {number} index
 */
export function extractRecapTrack(item, index = 0) {
  const parsed = item?.parsed;
  if (!parsed) return null;

  const rawSegments = [
    ...(Array.isArray(parsed.tracks) ? parsed.tracks.flatMap((tr) => tr.segments || []) : []),
    ...(Array.isArray(parsed.routes) ? parsed.routes.map((rt) => rt.points || []) : []),
  ].filter((seg) => Array.isArray(seg) && seg.length >= 2);

  if (rawSegments.length === 0) return null;

  const allPoints = [];
  /** @type {Array<Array<{ lat: number, lon: number, ele: number | null, time: Date | null, hr: number | null }>>} */
  const cleanSegments = [];
  let latSum = 0;
  let lonSinSum = 0;
  let lonCosSum = 0;
  let startTime = null;
  let endTime = null;
  let hrSum = 0;
  let hrCount = 0;
  let maxHr = 0;
  /** @type {number[]} */
  const hrSeriesRaw = [];
  /** @type {Record<number, number>} */
  const hrCountBins = {};

  for (const seg of rawSegments) {
    /** @type {Array<{ lat: number, lon: number, ele: number | null, time: Date | null, hr: number | null }>} */
    const cleaned = [];
    for (const pt of seg) {
      if (!pt || !isValidCoord(pt.lat, pt.lon)) continue;
      const tVal = isValidTimestamp(pt.time) ? pt.time : null;
      const ele = Number.isFinite(pt.ele) && pt.ele >= -430 && pt.ele <= 9000 ? pt.ele : null;
      const rawHr = Number.isFinite(pt.heartRate) ? pt.heartRate : pt.hr;
      const hr = Number.isFinite(rawHr) && rawHr > 35 && rawHr < 235 ? rawHr : null;
      const norm = { lat: pt.lat, lon: pt.lon, ele, time: tVal, hr };
      cleaned.push(norm);
      allPoints.push(norm);
      latSum += pt.lat;
      const lonRad = (pt.lon * Math.PI) / 180;
      lonSinSum += Math.sin(lonRad);
      lonCosSum += Math.cos(lonRad);
      if (tVal) {
        if (!startTime || tVal < startTime) startTime = tVal;
        if (!endTime || tVal > endTime) endTime = tVal;
      }
      if (hr !== null) {
        hrSum += hr;
        hrCount += 1;
        hrSeriesRaw.push(hr);
        if (hr > maxHr) maxHr = hr;
        const binKey = Math.round(hr);
        hrCountBins[binKey] = (hrCountBins[binKey] || 0) + 1;
      }
    }
    if (cleaned.length >= 2) cleanSegments.push(cleaned);
  }

  if (allPoints.length < 2 || cleanSegments.length === 0) return null;

  // Spike-aware 5-point median filter: preserves true sharp summits while neutralizing isolated GPS altitude spikes (>120m jump)
  let maxEle = -Infinity;
  let minEle = Infinity;
  /** @type {{ lat: number, lon: number } | null} */
  let peakPoint = null;
  const eleIndexed = allPoints.filter((p) => p.ele !== null);
  if (eleIndexed.length >= 5) {
    for (let i = 0; i < eleIndexed.length; i++) {
      const lo = Math.max(0, i - 2);
      const hi = Math.min(eleIndexed.length - 1, i + 2);
      const win = [];
      for (let k = lo; k <= hi; k++) win.push(/** @type {number} */ (eleIndexed[k].ele));
      const rawE = /** @type {number} */ (eleIndexed[i].ele);
      const med = medianOf(win);
      const safeE = Math.abs(rawE - med) > 120 ? med : rawE;
      if (safeE > maxEle) {
        maxEle = safeE;
        peakPoint = { lat: eleIndexed[i].lat, lon: eleIndexed[i].lon };
      }
      if (safeE < minEle) minEle = safeE;
    }
  } else {
    for (const p of eleIndexed) {
      const e = /** @type {number} */ (p.ele);
      if (e > maxEle) {
        maxEle = e;
        peakPoint = { lat: p.lat, lon: p.lon };
      }
      if (e < minEle) minEle = e;
    }
  }

  const centroidLon = (lonSinSum === 0 && lonCosSum === 0)
    ? allPoints[0].lon
    : (Math.atan2(lonSinSum, lonCosSum) * 180) / Math.PI;
  const centroid = {
    lat: latSum / allPoints.length,
    lon: centroidLon,
  };
  const tzHours = estimateTimezoneHours(centroid.lat, centroid.lon);

  let rawDistTotal = 0;
  let rawAscent = 0;
  let rawDescent = 0;
  let rawMovingSeconds = 0;

  let cleanDistTotal = 0;
  let cleanAscent = 0;
  let cleanDescent = 0;
  let cleanMovingSeconds = 0;
  let maxGrade = 0;

  /** @type {number[]} */
  const allWindowSpeedsKmh = [];
  /** @type {number[]} */
  const cleanWindowSpeedsKmh = [];
  /** @type {Array<{ start: Date, end: Date }>} */
  const vehicleSpans = [];
  /** @type {{ dist: number, ele: number, grade: number, segId?: number }[]} */
  let rawEleSamples = [];
  /** @type {{ lat: number, lon: number, ele: number | null, dist: number, segId?: number }[]} */
  let rawRoutePts = [];
  /** @type {{ dist: number, ele: number, grade: number, segId?: number }[]} */
  const allEleSamples = [];
  /** @type {{ lat: number, lon: number, ele: number | null, dist: number, segId?: number }[]} */
  const allRoutePts = [];
  /** @type {Map<string, { dayKey: string, year: number, month: number, distanceMeters: number, ascent: number, firstMs: number, lastMs: number }>} */
  const dayBuckets = new Map();
  /** @type {Map<string, { dayKey: string, year: number, month: number, distanceMeters: number, ascent: number, firstMs: number, lastMs: number }>} */
  const rawDayBuckets = new Map();
  /** @type {Array<{ lat: number, lon: number, ele: number }>} */
  const cleanElePoints = [];
  /** @type {Date | null} */
  let cleanStartTime = null;
  /** @type {Date | null} */
  let cleanEndTime = null;
  const eleGainDeadband = 2.0;
  /** @type {Record<number, number>} */
  const hrTimeBins = {};
  let hrTimedSeconds = 0;
  let hrTimedSum = 0;
  let hrTotalBeats = 0;
  const slopeHr = { upSum: 0, upW: 0, flatSum: 0, flatW: 0, downSum: 0, downW: 0 };
  /** @type {Array<{ dist: number, hr: number, ele: number | null, time: Date | null }>} */
  const rawHrProfileSamples = [];

  const touchDayBucket = (map, time, tz) => {
    const lp = toLocalParts(time, tz);
    const ms = time.getTime();
    let b = map.get(lp.dayKey);
    if (!b) {
      b = { dayKey: lp.dayKey, year: lp.year, month: lp.month, distanceMeters: 0, ascent: 0, firstMs: ms, lastMs: ms };
      map.set(lp.dayKey, b);
    } else {
      if (ms < b.firstMs) b.firstMs = ms;
      if (ms > b.lastMs) b.lastMs = ms;
    }
    return b;
  };

  let rawSegId = 0;
  let cleanSegId = 0;
  for (const seg of cleanSegments) {
    rawSegId += 1;
    cleanSegId += 1;
    let prevWasVehicle = false;
    /** @type {Array<{ prev: any, pt: any, d: number, dt: number | null, speedMs: number | null }>} */
    const steps = [];
    for (let i = 1; i < seg.length; i++) {
      const prev = seg[i - 1];
      const pt = seg[i];
      const d = distanceMeters(prev, pt);
      const dt = prev.time && pt.time ? (pt.time.getTime() - prev.time.getTime()) / 1000 : null;
      const validDt = dt !== null && dt > 0 && dt <= 600 ? dt : null;
      const speedMs = validDt !== null ? d / validDt : null;
      steps.push({ prev, pt, d, dt: validDt, speedMs });
    }
    const smoothedSpeeds = computeSmoothedStepSpeeds(steps);
    const vehicleFlags = detectVehicleSteps(steps, smoothedSpeeds);
    collectWindowSpeedsKmh(steps, vehicleFlags, false, allWindowSpeedsKmh);
    collectWindowSpeedsKmh(steps, vehicleFlags, true, cleanWindowSpeedsKmh);

    for (let sIdx = 0; sIdx < vehicleFlags.length; sIdx++) {
      if (!vehicleFlags[sIdx]) continue;
      const spanStart = sIdx;
      while (sIdx + 1 < vehicleFlags.length && vehicleFlags[sIdx + 1]) sIdx += 1;
      const stTime = steps[spanStart]?.prev?.time;
      const enTime = steps[sIdx]?.pt?.time;
      if (stTime instanceof Date && enTime instanceof Date) {
        vehicleSpans.push({ start: stTime, end: enTime });
      }
    }

    // Seed first point of segment
    const first = seg[0];
    const rawEleAcc = createEleAccumulator(first.ele, eleGainDeadband);
    const cleanEleAcc = createEleAccumulator(first.ele, eleGainDeadband);
    const dayEleAcc = createEleAccumulator(first.ele, eleGainDeadband);
    const rawDayEleAcc = createEleAccumulator(first.ele, eleGainDeadband);
    const firstIsVehicle = steps.length > 0 && vehicleFlags[0];
    if (first.ele !== null) {
      if (!firstIsVehicle) {
        rawEleSamples.push({ dist: cleanDistTotal, ele: first.ele, grade: 0, segId: cleanSegId });
        cleanElePoints.push({ lat: first.lat, lon: first.lon, ele: first.ele });
      }
      allEleSamples.push({ dist: rawDistTotal, ele: first.ele, grade: 0, segId: rawSegId });
    }
    if (!firstIsVehicle) {
      rawRoutePts.push({ lat: first.lat, lon: first.lon, ele: first.ele, dist: cleanDistTotal, segId: cleanSegId });
      if (first.hr !== null) {
        rawHrProfileSamples.push({ dist: cleanDistTotal, hr: first.hr, ele: first.ele, time: first.time });
      }
    }
    allRoutePts.push({ lat: first.lat, lon: first.lon, ele: first.ele, dist: rawDistTotal, segId: rawSegId });
    if (first.time) {
      touchDayBucket(rawDayBuckets, first.time, tzHours);
      if (!firstIsVehicle) {
        touchDayBucket(dayBuckets, first.time, tzHours);
        if (!cleanStartTime || first.time < cleanStartTime) cleanStartTime = first.time;
        if (!cleanEndTime || first.time > cleanEndTime) cleanEndTime = first.time;
      }
    }

    let slopeWinDist = 0;
    /** @type {number | null} */
    let slopeWinStartEle = null;
    let slopeWinHrSum = 0;
    let slopeWinW = 0;
    const resetSlopeWin = () => {
      slopeWinDist = 0;
      slopeWinStartEle = null;
      slopeWinHrSum = 0;
      slopeWinW = 0;
    };
    const flushSlopeWin = (endEle) => {
      if (slopeWinDist >= 30 && slopeWinStartEle !== null && endEle !== null && slopeWinW > 0) {
        const winGrade = (endEle - slopeWinStartEle) / slopeWinDist;
        if (winGrade >= 0.03) {
          slopeHr.upSum += slopeWinHrSum;
          slopeHr.upW += slopeWinW;
        } else if (winGrade <= -0.03) {
          slopeHr.downSum += slopeWinHrSum;
          slopeHr.downW += slopeWinW;
        } else {
          slopeHr.flatSum += slopeWinHrSum;
          slopeHr.flatW += slopeWinW;
        }
      }
      resetSlopeWin();
    };

    for (let i = 0; i < steps.length; i++) {
      const { pt, d, dt, speedMs } = steps[i];
      const isVehicle = vehicleFlags[i];
      const isStationaryJitter = dt !== null && speedMs !== null && speedMs < STATIONARY_SPEED_MS && d < STATIONARY_STEP_M;
      const isValidStep = d > 0 && d < 2500 && !isStationaryJitter;

      if (isValidStep) {
        rawDistTotal += d;
        if (dt !== null && speedMs !== null && speedMs >= 0.2 && speedMs <= 25) {
          rawMovingSeconds += dt;
        }
        if (pt.ele !== null) {
          const prevAsc = rawEleAcc.ascent;
          const prevDesc = rawEleAcc.descent;
          rawEleAcc.push(pt.ele);
          rawAscent += rawEleAcc.ascent - prevAsc;
          rawDescent += rawEleAcc.descent - prevDesc;
        }

        if (!isVehicle) {
          cleanDistTotal += d;
          if (dt !== null && speedMs !== null && speedMs >= 0.2 && speedMs <= 6.5) {
            cleanMovingSeconds += dt;
          }
          if (pt.ele !== null) {
            const prevAsc = cleanEleAcc.ascent;
            const prevDesc = cleanEleAcc.descent;
            cleanEleAcc.push(pt.ele);
            cleanAscent += cleanEleAcc.ascent - prevAsc;
            cleanDescent += cleanEleAcc.descent - prevDesc;
          }
        }
      }

      if (pt.time) {
        const rb = touchDayBucket(rawDayBuckets, pt.time, tzHours);
        if (isValidStep) {
          rb.distanceMeters += d;
          if (pt.ele !== null) {
            const prevAsc = rawDayEleAcc.ascent;
            rawDayEleAcc.push(pt.ele);
            rb.ascent += rawDayEleAcc.ascent - prevAsc;
          }
        }
      }

      if (!isVehicle) {
        const prevPt = steps[i].prev;
        if (prevPt && prevPt.hr !== null && pt.hr !== null) {
          const stepHr = (prevPt.hr + pt.hr) / 2;
          const validDt = dt !== null && dt > 0 && dt <= 300 ? dt : null;
          if (validDt !== null) {
            const binKey = Math.round(stepHr);
            hrTimeBins[binKey] = (hrTimeBins[binKey] || 0) + validDt;
            hrTimedSeconds += validDt;
            hrTimedSum += stepHr * validDt;
            hrTotalBeats += (stepHr * validDt) / 60;
          }
          const canAccumSlope = isValidStep
            && prevPt.ele !== null
            && pt.ele !== null
            && (dt === null || (dt > 0 && dt <= 300));
          if (canAccumSlope) {
            if (slopeWinStartEle === null) slopeWinStartEle = prevPt.ele;
            const w = validDt !== null ? validDt : 1;
            slopeWinDist += d;
            slopeWinHrSum += stepHr * w;
            slopeWinW += w;
            if (slopeWinDist >= 30) {
              flushSlopeWin(pt.ele);
            }
          } else {
            resetSlopeWin();
          }
        } else {
          resetSlopeWin();
        }
        if (pt.hr !== null) {
          rawHrProfileSamples.push({ dist: cleanDistTotal, hr: pt.hr, ele: pt.ele, time: pt.time });
        }
        if (pt.ele !== null) {
          cleanElePoints.push({ lat: pt.lat, lon: pt.lon, ele: pt.ele });
        }
        if (pt.time) {
          if (!cleanStartTime || pt.time < cleanStartTime) cleanStartTime = pt.time;
          if (!cleanEndTime || pt.time > cleanEndTime) cleanEndTime = pt.time;
          const b = touchDayBucket(dayBuckets, pt.time, tzHours);
          if (isValidStep) {
            b.distanceMeters += d;
            if (pt.ele !== null) {
              const prevAsc = dayEleAcc.ascent;
              dayEleAcc.push(pt.ele);
              b.ascent += dayEleAcc.ascent - prevAsc;
            }
          }
        }
      } else if (pt.ele !== null) {
        dayEleAcc.reset(pt.ele);
        cleanEleAcc.reset(pt.ele);
      }

      if (isVehicle) {
        resetSlopeWin();
        prevWasVehicle = true;
      } else if (prevWasVehicle) {
        cleanSegId += 1;
        prevWasVehicle = false;
      }

      if (pt.ele !== null) {
        allEleSamples.push({ dist: rawDistTotal, ele: pt.ele, grade: 0, segId: rawSegId });
        if (!isVehicle) {
          rawEleSamples.push({ dist: cleanDistTotal, ele: pt.ele, grade: 0, segId: cleanSegId });
        }
      }
      allRoutePts.push({ lat: pt.lat, lon: pt.lon, ele: pt.ele, dist: rawDistTotal, segId: rawSegId });
      if (!isVehicle) {
        rawRoutePts.push({ lat: pt.lat, lon: pt.lon, ele: pt.ele, dist: cleanDistTotal, segId: cleanSegId });
      }
    }
  }

  const vehicleTrimmedMeters = Math.max(0, Math.round(rawDistTotal - cleanDistTotal));
  const hasVehicleTrim = vehicleTrimmedMeters >= VEHICLE_MIN_METERS && cleanDistTotal >= 500;
  if (!hasVehicleTrim) {
    rawEleSamples = allEleSamples;
    rawRoutePts = allRoutePts;
  }

  const rawMaxEleVal = Number.isFinite(maxEle) ? Math.round(maxEle) : null;
  const rawMinEleVal = Number.isFinite(minEle) ? Math.round(minEle) : null;
  const rawPeakPoint = peakPoint;
  if (hasVehicleTrim && cleanElePoints.length > 0) {
    const cleanExtrema = computeSafeEleExtrema(cleanElePoints);
    if (Number.isFinite(cleanExtrema.maxEle)) {
      maxEle = cleanExtrema.maxEle;
      minEle = cleanExtrema.minEle;
      peakPoint = cleanExtrema.peakPoint || peakPoint;
    }
  }

  // Prefer summary distance/ascent ONLY when no vehicle segment was trimmed
  const summaryDist = Number(item?.summary?.distanceMeters);
  const effectiveRawDist = Number.isFinite(summaryDist) && summaryDist > 0 ? summaryDist : rawDistTotal;
  const effectiveRawAscent = Number.isFinite(item?.ascent) && Number(item?.ascent) >= 0
    ? Number(item.ascent)
    : Math.round(rawAscent);

  const finalDist = hasVehicleTrim ? cleanDistTotal : effectiveRawDist;
  const finalAscent = hasVehicleTrim ? Math.round(cleanAscent) : effectiveRawAscent;
  const finalDescent = Math.round(hasVehicleTrim ? cleanDescent : rawDescent);
  const movingSeconds = hasVehicleTrim ? cleanMovingSeconds : rawMovingSeconds;

  const rawSummaryStart = isValidTimestamp(item?.summary?.start) ? item.summary.start : startTime;
  const rawSummaryEnd = isValidTimestamp(item?.summary?.end) ? item.summary.end : endTime;
  const summaryStart = hasVehicleTrim && cleanStartTime ? cleanStartTime : rawSummaryStart;
  const summaryEnd = hasVehicleTrim && cleanEndTime ? cleanEndTime : rawSummaryEnd;

  const startParts = summaryStart ? toLocalParts(summaryStart, tzHours) : null;
  const endParts = summaryEnd ? toLocalParts(summaryEnd, tzHours) : null;

  // Compute solar context for start/end
  let preDawnMinutes = 0;
  let afterDuskMinutes = 0;
  let isDawnHike = false;
  let isNightFinish = false;
  let localSunriseHour = null;
  let localSunsetHour = null;

  if (summaryStart && startParts) {
    const sun = computeSunTimes(centroid.lat, centroid.lon, summaryStart);
    if (sun.sunrise instanceof Date) {
      localSunriseHour = toLocalParts(sun.sunrise, tzHours)?.hour ?? null;
      const diffMin = Math.round((sun.sunrise.getTime() - summaryStart.getTime()) / 60000);
      if (diffMin >= 15 && diffMin <= 360) {
        preDawnMinutes = diffMin;
        isDawnHike = true;
      }
    }
    if (sun.sunset instanceof Date) {
      localSunsetHour = toLocalParts(sun.sunset, tzHours)?.hour ?? null;
    }
  }
  if (summaryEnd && endParts) {
    const sunRefDate = endParts.hour < 4
      ? new Date(summaryEnd.getTime() - 86400000)
      : summaryEnd;
    const sunEnd = computeSunTimes(centroid.lat, centroid.lon, sunRefDate);
    if (sunEnd.sunset instanceof Date) {
      if (localSunsetHour === null) {
        localSunsetHour = toLocalParts(sunEnd.sunset, tzHours)?.hour ?? null;
      }
      const diffMin = Math.round((summaryEnd.getTime() - sunEnd.sunset.getTime()) / 60000);
      if (diffMin >= 15 && diffMin <= 540) {
        afterDuskMinutes = diffMin;
        isNightFinish = true;
      }
    }
  }

  // Compute sustained max grade over a rolling distance window (120m window + 98th percentile to avoid GPS cliff spikes)
  if (rawEleSamples.length >= 2) {
    const totalEleDist = rawEleSamples[rawEleSamples.length - 1].dist - rawEleSamples[0].dist;
    const gradeWindowM = totalEleDist >= 180 ? 120 : 25;
    /** @type {number[]} */
    const gradeSamples = [];
    let left = 0;
    for (let right = 1; right < rawEleSamples.length; right++) {
      if (rawEleSamples[right].segId !== rawEleSamples[right - 1].segId) {
        left = right;
        continue;
      }
      while (left + 1 < right && rawEleSamples[right].dist - rawEleSamples[left + 1].dist >= gradeWindowM) {
        left++;
      }
      const dd = rawEleSamples[right].dist - rawEleSamples[left].dist;
      if (dd >= gradeWindowM * 0.8) {
        const g = Math.abs((rawEleSamples[right].ele - rawEleSamples[left].ele) / dd);
        if (g < 0.72) gradeSamples.push(g);
      }
    }
    if (gradeSamples.length >= 10) {
      maxGrade = percentileNum(gradeSamples, 0.98);
    } else if (gradeSamples.length > 0) {
      maxGrade = Math.max(...gradeSamples);
    }
  }

  // Compute elevation profile samples with smoothed grade (5-point centered window, never crossing segment breaks)
  const sampledEle = downsampleUniform(rawEleSamples, MAX_PROFILE_SAMPLES);
  for (let i = 0; i < sampledEle.length; i++) {
    const segId = sampledEle[i].segId;
    let lo = i;
    while (lo > Math.max(0, i - 2) && sampledEle[lo - 1].segId === segId) lo--;
    let hi = i;
    while (hi < Math.min(sampledEle.length - 1, i + 2) && sampledEle[hi + 1].segId === segId) hi++;
    const dd = sampledEle[hi].dist - sampledEle[lo].dist;
    const de = sampledEle[hi].ele - sampledEle[lo].ele;
    sampledEle[i].grade = dd > 10 ? Math.max(-0.5, Math.min(0.5, de / dd)) : 0;
  }

  const sampledRoute = downsampleUniform(rawRoutePts, MAX_POLYLINE_POINTS);
  const polyline = sampledRoute.map((p, idx) => {
    const segId = p.segId;
    let lo = idx;
    while (lo > Math.max(0, idx - 2) && sampledRoute[lo - 1].segId === segId) lo--;
    let hi = idx;
    while (hi < Math.min(sampledRoute.length - 1, idx + 2) && sampledRoute[hi + 1].segId === segId) hi++;
    const dd = sampledRoute[hi].dist - sampledRoute[lo].dist;
    const eLo = sampledRoute[lo].ele;
    const eHi = sampledRoute[hi].ele;
    const grade = dd > 10 && eLo !== null && eHi !== null
      ? Math.max(-0.5, Math.min(0.5, (eHi - eLo) / dd))
      : 0;
    return {
      lat: p.lat,
      lon: p.lon,
      dist: p.dist,
      ele: p.ele,
      grade,
    };
  });

  const durationSeconds = summaryStart && summaryEnd && summaryEnd > summaryStart
    ? Math.round((summaryEnd.getTime() - summaryStart.getTime()) / 1000)
    : (Number(item?.summary?.durationSeconds) || 0);
  const effectiveMoving = movingSeconds > 60 ? Math.round(movingSeconds) : Math.round(durationSeconds * 0.78);

  // Filter midnight tail noise (< 500m & < 10min) and short overnight-crossing single hikes (< 12h total)
  const activeDayBuckets = hasVehicleTrim ? dayBuckets : rawDayBuckets;
  let dayList = [...activeDayBuckets.values()].sort((a, b) => a.dayKey.localeCompare(b.dayKey));
  if (dayList.length >= 2) {
    const filtered = dayList.filter((b) => b.distanceMeters >= 500 || (b.lastMs - b.firstMs) >= 600000);
    if (filtered.length >= 1) dayList = filtered;
  }
  if (dayList.length === 2 && durationSeconds > 0 && durationSeconds < 12 * 3600) {
    const minDay = dayList[0].distanceMeters <= dayList[1].distanceMeters ? dayList[0] : dayList[1];
    if (minDay.distanceMeters < 2000 || (minDay.lastMs - minDay.firstMs) < 7200000) {
      dayList = [dayList[0].distanceMeters >= dayList[1].distanceMeters ? dayList[0] : dayList[1]];
    }
  }
  const activeDays = dayList.map((b) => b.dayKey);
  const daySpan = Math.max(1, activeDays.length);
  const isMultiDay = daySpan >= 2;
  let maxSingleDayDistMeters = finalDist;
  let maxSingleDayKey = startParts ? startParts.dayKey : null;
  let maxSingleDayAscent = finalAscent;
  let maxSingleDayAscentKey = startParts ? startParts.dayKey : null;
  /** @type {Array<{ dayKey: string, year: number, month: number, distanceMeters: number, ascent: number }>} */
  let dayBreakdown = [];
  if (dayList.length >= 2) {
    const rawBucketDistTotal = dayList.reduce((acc, b) => acc + b.distanceMeters, 0);
    const distScale = rawBucketDistTotal > 100 ? finalDist / rawBucketDistTotal : 1;
    const rawBucketAscTotal = dayList.reduce((acc, b) => acc + b.ascent, 0);
    const ascScale = rawBucketAscTotal > 10 ? finalAscent / rawBucketAscTotal : 1;
    dayBreakdown = dayList.map((b) => ({
      dayKey: b.dayKey,
      year: b.year,
      month: b.month,
      distanceMeters: Math.round(b.distanceMeters * distScale),
      ascent: Math.round(b.ascent * ascScale),
    }));
    let bestDistDay = dayBreakdown[0];
    let bestAscDay = dayBreakdown[0];
    for (const b of dayBreakdown) {
      if (b.distanceMeters > bestDistDay.distanceMeters) bestDistDay = b;
      if (b.ascent > bestAscDay.ascent) bestAscDay = b;
    }
    maxSingleDayDistMeters = bestDistDay.distanceMeters;
    maxSingleDayKey = bestDistDay.dayKey;
    maxSingleDayAscent = Math.min(finalAscent, bestAscDay.ascent);
    maxSingleDayAscentKey = bestAscDay.dayKey;
  } else if (dayList.length === 1) {
    dayBreakdown = [{
      dayKey: dayList[0].dayKey,
      year: dayList[0].year,
      month: dayList[0].month,
      distanceMeters: Math.round(finalDist),
      ascent: finalAscent,
    }];
  }

  const cleanName = String(item?.name || parsed.name || `Track ${index + 1}`)
    .replace(/\.(gpx|kml|kmz|fit|tcx|geojson)$/i, '')
    .replace(/\s*-\s*\d{10,}$/, '')
    .trim();

  // Sport type & kinematic non-hiking detection (smoothed rolling windows + mountain hike protection)
  const rawSportHint = [
    parsed.sport,
    parsed.type,
    parsed.tracks?.[0]?.type,
    parsed.tracks?.[0]?.sport,
    item?.summary?.sport,
  ].filter(Boolean).join(' ');
  const distKm = finalDist / 1000;
  const ascentPerKm = distKm > 0.2 ? Math.round(finalAscent / distKm) : 0;
  const avgSpeedKmh = effectiveMoving > 60 ? distKm / (effectiveMoving / 3600) : null;
  const speedSeries = hasVehicleTrim ? cleanWindowSpeedsKmh : allWindowSpeedsKmh;
  const p50SpeedKmh = speedSeries.length >= 4 ? percentileNum(speedSeries, 0.5) : 0;
  const p90SpeedKmh = speedSeries.length >= 6 ? percentileNum(speedSeries, 0.9) : 0;
  let activityCategory = 'hiking';
  if (rawSportHint && NON_HIKING_SPORT_RE.test(rawSportHint) && !HIKING_SPORT_RE.test(rawSportHint)) {
    activityCategory = 'non_hiking';
  } else if (!HIKING_SPORT_RE.test(rawSportHint)) {
    const rawAvgKmh = rawMovingSeconds > 60 ? (effectiveRawDist / 1000) / (rawMovingSeconds / 3600) : 0;
    const isProtectedMountainHike = (avgSpeedKmh !== null && avgSpeedKmh < 11)
      || (ascentPerKm >= 45 && (avgSpeedKmh === null || avgSpeedKmh < 14));
    const isWholeTrackVehicle = !hasVehicleTrim && !isProtectedMountainHike && finalDist >= 5000 && (
      (avgSpeedKmh !== null && avgSpeedKmh >= 13 && p50SpeedKmh >= 12 && p90SpeedKmh >= 22)
      || (cleanDistTotal < 500 && rawAvgKmh >= 16)
    );
    if (isWholeTrackVehicle) {
      activityCategory = 'non_hiking';
    }
  }
  const isShortTest = (finalDist < 1000 && finalAscent < 50)
    || (allPoints.length < 15 && durationSeconds > 0 && durationSeconds < 300 && finalDist < 1500);

  // Road-network / route-collection / planning pack detection (prevents multi-branch route maps from polluting hiking stats)
  const ROAD_NETWORK_NAME_RE = /路网|合订|合集|路线集|轨迹集|全集|汇总|总图|大全|导航图|road\s*network|trail\s*network|route\s*collection|combined\s*trails/i;
  const hasRealHikeTime = Boolean(startTime && endTime && durationSeconds >= 300);
  const implausibleTimeRatio = durationSeconds > 0 && (distKm / (durationSeconds / 3600)) > 40;
  const isRoadNetwork = (ROAD_NETWORK_NAME_RE.test(cleanName) && (!hasRealHikeTime || implausibleTimeRatio))
    || (!hasRealHikeTime && (cleanSegments.length >= 12 || (cleanSegments.length >= 4 && distKm >= 120) || distKm >= 250))
    || (distKm >= 150 && finalAscent === 0 && (!hasRealHikeTime || durationSeconds < 3600));

  const region = lookupOfflineRegion(centroid.lat, centroid.lon);
  const effectivePeakPoint = peakPoint || centroid;
  const nPts = allPoints.length;
  const probePoints = [
    { lat: effectivePeakPoint.lat, lon: effectivePeakPoint.lon, priority: true },
    centroid,
    allPoints[0],
    allPoints[nPts - 1],
    allPoints[Math.floor(nPts * 0.25)],
    allPoints[Math.floor(nPts * 0.5)],
    allPoints[Math.floor(nPts * 0.75)],
  ];
  const peak = lookupOfflinePeakMultiPoint(probePoints);
  const resolvedMaxEle = Number.isFinite(maxEle) ? Math.round(maxEle) : null;
  const startEndDist = distanceMeters(allPoints[0], allPoints[allPoints.length - 1]);
  const isLoop = finalDist >= 1000 && startEndDist <= Math.max(400, finalDist * 0.12);
  const descHint = extractDescPeakHint(
    parsed.description || parsed.tracks?.[0]?.desc || parsed.tracks?.[0]?.cmt || '',
  );
  const fallbackTitles = [
    parsed.name,
    parsed.tracks?.[0]?.name,
    parsed.routes?.[0]?.name,
  ].filter((v, i, arr) => typeof v === 'string' && v.trim() && v.trim() !== cleanName && arr.indexOf(v) === i);
  const extraMeta = { isLoop, ascent: finalAscent, distanceMeters: finalDist, descHint, fallbackTitles };
  const zhMeta = resolveSmartTrackMeta(cleanName, peak, region, resolvedMaxEle, true, null, extraMeta);
  const enMeta = resolveSmartTrackMeta(cleanName, peak, region, resolvedMaxEle, false, null, extraMeta);
  const EN_MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const fmtHm = (hr) => {
    const totalMin = Math.max(0, Math.round(hr * 60));
    const hh = String(Math.floor(totalMin / 60) % 24).padStart(2, '0');
    const mm = String(totalMin % 60).padStart(2, '0');
    return `${hh}:${mm}`;
  };
  const vehicleTrimSummaryZh = hasVehicleTrim && vehicleSpans.length > 0
    ? vehicleSpans.map((sp) => {
      const s = toLocalParts(sp.start, tzHours);
      const e = toLocalParts(sp.end, tzHours);
      return `${s.month + 1}月${s.day}日 ${fmtHm(s.hour)}–${fmtHm(e.hour)}`;
    }).join('、')
    : '';
  const vehicleTrimSummaryEn = hasVehicleTrim && vehicleSpans.length > 0
    ? vehicleSpans.map((sp) => {
      const s = toLocalParts(sp.start, tzHours);
      const e = toLocalParts(sp.end, tzHours);
      return `${EN_MON[s.month]} ${s.day} ${fmtHm(s.hour)}–${fmtHm(e.hour)}`;
    }).join(', ')
    : '';
  const itraKm = Number((distKm + finalAscent / 100).toFixed(1));
  const estKcal = Math.round(distKm * 58 + finalAscent * 0.65);
  const fingerprint = `${cleanName}|${Math.round(finalDist / 25)}|${centroid.lat.toFixed(2)},${centroid.lon.toFixed(2)}`;
  const geoFingerprint = `${startParts ? startParts.dayKey : ''}|${Math.round(finalDist / 25)}|${centroid.lat.toFixed(2)},${centroid.lon.toFixed(2)}`;
  const routeFingerprint = extractRouteFingerprint(rawRoutePts, {
    distanceMeters: finalDist,
    ascent: finalAscent,
    maxEle: resolvedMaxEle,
    isLoop,
  });

  const { resolvedMaxHr, peakMoment } = (() => {
    if (hrCount < 5) return { resolvedMaxHr: null, peakMoment: null };
    const src = rawHrProfileSamples.length >= 5 ? rawHrProfileSamples : hrSeriesRaw.map((hr) => ({ dist: 0, hr, ele: null, time: null }));
    let peakVal = 0;
    let peakIdx = 0;
    if (src.length < 15) {
      for (let i = 0; i < src.length; i++) {
        if (src[i].hr > peakVal) {
          peakVal = src[i].hr;
          peakIdx = i;
        }
      }
    } else {
      // 5-point sliding median filters isolated 1-2s optical HR glitches while keeping sustained climb peaks
      for (let i = 0; i < src.length; i++) {
        const lo = Math.max(0, i - 2);
        const hi = Math.min(src.length - 1, i + 2);
        const win = [];
        for (let k = lo; k <= hi; k++) win.push(src[k].hr);
        const med = medianOf(win);
        if (med > peakVal) {
          peakVal = med;
          peakIdx = i;
        }
      }
    }
    const finalPeak = Math.round(peakVal || maxHr);
    if (rawHrProfileSamples.length < 5) {
      return { resolvedMaxHr: finalPeak, peakMoment: null };
    }
    const pk = rawHrProfileSamples[peakIdx];
    let localGrade = null;
    if (pk.ele !== null) {
      let loIdx = peakIdx;
      while (loIdx > 0 && pk.dist - rawHrProfileSamples[loIdx].dist < 30) loIdx -= 1;
      let hiIdx = peakIdx;
      while (hiIdx < rawHrProfileSamples.length - 1 && rawHrProfileSamples[hiIdx].dist - pk.dist < 30) hiIdx += 1;
      const before = rawHrProfileSamples[loIdx];
      const after = rawHrProfileSamples[hiIdx];
      const spanDist = after.dist - before.dist;
      if (spanDist >= 25 && before.ele !== null && after.ele !== null) {
        const rawG = (after.ele - before.ele) / spanDist;
        if (Number.isFinite(rawG) && Math.abs(rawG) <= 0.6) {
          localGrade = Number(rawG.toFixed(3));
        }
      }
    }
    return {
      resolvedMaxHr: finalPeak,
      peakMoment: {
        distanceMeters: finalDist > 0 ? Math.round(pk.dist) : null,
        ele: pk.ele !== null ? Math.round(pk.ele) : null,
        grade: localGrade,
        localHour: pk.time ? toLocalParts(pk.time, tzHours).hour : null,
      },
    };
  })();

  return {
    id: item?.id || `track-${index}`,
    sourceId: item?.sourceId || null,
    rawFileName: item?.rawFileName || item?.name || '',
    fingerprint,
    geoFingerprint,
    routeFingerprint,
    fingerprintMatch: null,
    name: cleanName || `Track ${index + 1}`,
    smartNameZh: zhMeta.name,
    smartNameEn: enMeta.name,
    baseSmartNameZh: zhMeta.name,
    baseSmartNameEn: enMeta.name,
    nameSource: zhMeta.source,
    baseNameSource: zhMeta.source,
    peak,
    peakPoint: effectivePeakPoint,
    isPrimary: Boolean(item?.isPrimary),
    isLoop,
    distanceMeters: finalDist,
    ascent: finalAscent,
    descent: finalDescent,
    maxEle: resolvedMaxEle,
    minEle: Number.isFinite(minEle) ? Math.round(minEle) : null,
    maxGrade: Number(maxGrade.toFixed(3)),
    itraKm,
    ascentPerKm,
    estKcal,
    durationSeconds,
    movingSeconds: effectiveMoving,
    avgSpeedKmh,
    p90SpeedKmh: Number(p90SpeedKmh.toFixed(1)),
    activityCategory,
    isShortTest,
    isRoadNetwork,
    segmentCount: cleanSegments.length,
    hasVehicleTrim,
    vehicleTrimmedMeters,
    vehicleTrimSummaryZh,
    vehicleTrimSummaryEn,
    rawMetrics: hasVehicleTrim ? {
      distanceMeters: effectiveRawDist,
      ascent: effectiveRawAscent,
      descent: Math.round(rawDescent),
      movingSeconds: rawMovingSeconds > 60 ? Math.round(rawMovingSeconds) : effectiveMoving,
      maxEle: rawMaxEleVal,
      minEle: rawMinEleVal,
      peakPoint: rawPeakPoint,
      startTime: rawSummaryStart,
      endTime: rawSummaryEnd,
      dayBreakdown: [...rawDayBuckets.values()]
        .sort((a, b) => a.dayKey.localeCompare(b.dayKey))
        .map((b) => ({
          dayKey: b.dayKey,
          year: b.year,
          month: b.month,
          distanceMeters: Math.round(b.distanceMeters),
          ascent: Math.round(b.ascent),
        })),
    } : null,
    pointCount: allPoints.length,
    hasHr: hrCount >= 5,
    avgHr: hrCount >= 5 ? Math.round(hrTimedSeconds > 0 ? hrTimedSum / hrTimedSeconds : hrSum / hrCount) : null,
    maxHr: resolvedMaxHr,
    hrDetail: hrCount >= 5 ? {
      durationSeconds: Math.round(hrTimedSeconds),
      totalBeats: Math.round(hrTotalBeats),
      weightedAvgHr: hrTimedSeconds > 0 ? hrTimedSum / hrTimedSeconds : hrSum / hrCount,
      bins: hrTimedSeconds > 0 ? hrTimeBins : hrCountBins,
      isTimed: hrTimedSeconds > 0,
      slope: slopeHr,
      profile: buildHrEleSparkline(rawHrProfileSamples, 48),
      peakMoment,
    } : null,
    startTime: summaryStart,
    endTime: summaryEnd,
    year: startParts ? startParts.year : null,
    month: startParts ? startParts.month : null,
    dayKey: startParts ? startParts.dayKey : null,
    localStartHour: startParts ? startParts.hour : null,
    localEndHour: endParts ? endParts.hour : null,
    localSunriseHour,
    localSunsetHour,
    daySpan,
    isMultiDay,
    activeDays,
    dayBreakdown,
    endDayKey: activeDays.length ? activeDays[activeDays.length - 1] : (endParts ? endParts.dayKey : (startParts ? startParts.dayKey : null)),
    maxSingleDayDistMeters,
    maxSingleDayKey,
    maxSingleDayAscent,
    maxSingleDayAscentKey,
    preDawnMinutes,
    afterDuskMinutes,
    isDawnHike,
    isNightFinish,
    centroid,
    startPoint: { lat: allPoints[0].lat, lon: allPoints[0].lon },
    endPoint: { lat: allPoints[allPoints.length - 1].lat, lon: allPoints[allPoints.length - 1].lon },
    region,
    polyline,
    eleSamples: sampledEle,
  };
}

/**
 * Determine the unified 5D outdoor DNA radar scores, dominant persona archetype,
 * data-backed summary subtitle, and top-3 real trait badges from aggregated annual metrics.
 * @param {any} stats
 */
function resolvePersona(stats) {
  const totalKm = (stats.totalDistanceMeters || 0) / 1000;
  const totalAscent = stats.totalAscent || 0;
  const ascentPerKm = totalKm > 1 ? Math.round(totalAscent / totalKm) : 0;
  const activeSeasons = (stats.seasonCounts || []).filter((c) => c > 0).length;
  const activeMonths = (stats.monthlyCounts || []).filter((c) => c > 0).length;
  const multiDayCount = stats.multiDayCount || 0;
  const totalHours = (stats.totalMovingSeconds || 0) / 3600;
  const maxEle = stats.highestPeakTrack?.maxEle || 0;
  const maxSingleDayKm = (stats.longestSingleDay?.distanceMeters || stats.longestTrack?.distanceMeters || 0) / 1000;
  const provinceCount = stats.provinceCount || 0;
  const regionCount = (stats.regions || []).length;
  const spanKm = stats.spanKm || 0;
  const totalDays = stats.totalMountainDays || stats.tripCount || 0;
  const tracks = stats.tracks || [];
  const trips = stats.trips || [];
  const avgDistKm = stats.tripCount > 0 ? totalKm / stats.tripCount : 0;

  const percentile = (arr, p) => {
    if (!arr.length) return 0;
    const sorted = arr.slice().sort((a, b) => a - b);
    const idx = Math.min(sorted.length - 1, Math.max(0, (sorted.length - 1) * p));
    const lo = Math.floor(idx);
    const hi = Math.ceil(idx);
    return lo === hi ? sorted[lo] : sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
  };

  // Deduplicate high-altitude metrics at Trip level (prevents one multi-file plateau trip from hijacking the year)
  const tripMaxEles = trips.length > 0
    ? trips.map((trip) => Math.max(0, ...(trip.tracks || []).map((tr) => tr.maxEle || 0))).filter((e) => e > 0)
    : tracks.map((tr) => tr.maxEle || 0).filter((e) => e > 0);
  const p75TripEle = percentile(tripMaxEles, 0.75);
  const highAltTripCount = tripMaxEles.filter((e) => e >= 3000).length;
  const highAltTripRatio = tripMaxEles.length > 0 ? highAltTripCount / tripMaxEles.length : 0;

  // Recurring climb intensity metrics (resistant to single-day outliers)
  const validAscentPerKm = tracks
    .filter((tr) => (tr.distanceMeters || 0) >= 2000 && (tr.ascentPerKm || 0) > 0)
    .map((tr) => tr.ascentPerKm);
  const medianAscentPerKm = validAscentPerKm.length > 0
    ? Math.round(percentile(validAscentPerKm, 0.5))
    : ascentPerKm;
  const bigClimbCount = Number.isFinite(stats.bigClimbDaysCount)
    ? stats.bigClimbDaysCount
    : tracks.filter((tr) => (tr.ascent || 0) >= 1500).length;

  let speedWeightedSum = 0;
  let speedTimeSum = 0;
  for (const tr of tracks) {
    if (tr.avgSpeedKmh && tr.avgSpeedKmh > 0.5 && tr.avgSpeedKmh < 20 && tr.movingSeconds > 600) {
      speedWeightedSum += tr.avgSpeedKmh * tr.movingSeconds;
      speedTimeSum += tr.movingSeconds;
    }
  }
  const avgSpeedKmh = speedTimeSum > 0 ? speedWeightedSum / speedTimeSum : 0;

  // Calibrated concave benchmark curve for active-to-elite outdoor hikers
  // (entry ~20-40, active ~45-65, hardcore ~65-85, elite ~86-98)
  const normPow = (x, cap, gamma = 0.68) => (
    x > 0 && cap > 0 ? Math.min(100, Math.pow(Math.max(0, x) / cap, gamma) * 100) : 0
  );
  const clampAxis = (v) => Math.round(Math.max(tracks.length > 0 ? 10 : 0, Math.min(98, v)));

  const verticalScore = clampAxis(
    normPow(medianAscentPerKm, 85, 0.68) * 0.35
    + normPow(totalAscent, 42000, 0.66) * 0.35
    + normPow(bigClimbCount, 8, 0.66) * 0.30,
  );
  const enduranceScore = clampAxis(
    normPow(totalKm, 800, 0.66) * 0.25
    + normPow(maxSingleDayKm, 55, 0.68) * 0.25
    + normPow(multiDayCount, 8, 0.66) * 0.25
    + normPow(totalHours, 180, 0.66) * 0.25,
  );
  const altitudeScore = clampAxis(
    normPow(p75TripEle, 3600, 0.76) * 0.40
    + normPow(highAltTripRatio, 0.35, 0.68) * 0.35
    + normPow(maxEle, 5400, 0.74) * 0.25,
  );
  const consistencyScore = clampAxis(
    normPow(totalDays, 52, 0.75) * 0.75
    + normPow(activeMonths, 12, 1.2) * 0.25,
  );
  const explorationScore = clampAxis(
    normPow(provinceCount, 12, 0.68) * 0.42
    + normPow(regionCount, 14, 0.68) * 0.28
    + normPow(spanKm, 2400, 0.68) * 0.30,
  );

  const radar = [
    { key: 'vertical', zh: '爬升', en: 'CLIMB', score: verticalScore },
    { key: 'endurance', zh: '耐力', en: 'ENDUR', score: enduranceScore },
    { key: 'altitude', zh: '海拔', en: 'ALT', score: altitudeScore },
    { key: 'consistency', zh: '频次', en: 'FREQ', score: consistencyScore },
    { key: 'exploration', zh: '版图', en: 'RANGE', score: explorationScore },
  ];

  const sortedAxes = radar.slice().sort((a, b) => b.score - a.score);
  const topAxis = sortedAxes[0];
  const minAxis = sortedAxes[sortedAxes.length - 1];

  const dawnTotal = (stats.solarStats?.dawnStartCount || 0) + (stats.solarStats?.nightFinishCount || 0);
  const dawnRatio = tracks.length > 0 ? dawnTotal / tracks.length : 0;

  let id = 'weekend-hiker';
  let zhTitle = '周末轻徒步派';
  let enTitle = 'Weekend Hiker';

  const isChinaOnly = Boolean(stats.isChinaOnly);
  const hasVisitedChinaProvinces = Array.isArray(stats.visitedProvinceIds) && stats.visitedProvinceIds.length > 0;
  const foreignCountryCount = Number(stats.foreignCountryCount) || 0;
  const geoScopeKind = isChinaOnly
    ? 'province'
    : (!hasVisitedChinaProvinces && foreignCountryCount > 0 ? 'country' : 'region');

  if (minAxis.score >= 78 && (topAxis.score - minAxis.score) <= 14) {
    id = 'all-rounder';
    zhTitle = '全能进阶派';
    enTitle = 'All-Rounder';
  } else if (avgSpeedKmh >= 5.5 && totalKm >= 100) {
    id = 'fastpacker';
    zhTitle = '轻装速穿派';
    enTitle = 'Fastpacker';
  } else if (dawnTotal >= 5 && dawnRatio >= 0.35) {
    id = 'dawn-chaser';
    zhTitle = '晨光早行派';
    enTitle = 'Dawn Starter';
  } else if (topAxis.key === 'altitude' && maxEle >= 3200 && (highAltTripCount >= 3 || highAltTripRatio >= 0.25)) {
    id = 'alpine-climber';
    zhTitle = '高海拔攀登派';
    enTitle = 'Alpine Climber';
  } else if (topAxis.key === 'vertical' && (medianAscentPerKm >= 48 || bigClimbCount >= 3 || totalAscent >= 10000)) {
    id = 'vertical-alpinist';
    zhTitle = '硬核爬升派';
    enTitle = 'Vertical Climber';
  } else if (topAxis.key === 'endurance' && multiDayCount >= 2) {
    id = 'backcountry-nomad';
    zhTitle = '重装长线派';
    enTitle = 'Thru-Hiker';
  } else if (topAxis.key === 'endurance' && (totalKm >= 200 || maxSingleDayKm >= 22)) {
    id = 'endurance-hiker';
    zhTitle = '长距离耐力派';
    enTitle = 'Endurance Hiker';
  } else if (topAxis.key === 'exploration' && (provinceCount >= 3 || spanKm >= 600)) {
    id = 'horizon-roamer';
    zhTitle = geoScopeKind === 'province'
      ? '跨省远行派'
      : (foreignCountryCount > 0 ? '跨国远行派' : '山野远行派');
    enTitle = 'Range Explorer';
  } else if (activeSeasons === 4 && totalDays >= 12) {
    id = 'all-season';
    zhTitle = '四季常行派';
    enTitle = 'All-Season Hiker';
  } else if (totalAscent >= 12000 || medianAscentPerKm >= 52) {
    id = 'vertical-alpinist';
    zhTitle = '硬核爬升派';
    enTitle = 'Vertical Climber';
  } else if (multiDayCount >= 2) {
    id = 'backcountry-nomad';
    zhTitle = '重装长线派';
    enTitle = 'Thru-Hiker';
  }

  // Dynamic data-backed evidence subtitle (prioritizing recurring habits over 1-off outliers)
  const fmtRate = (mPerKm) => (isImperial()
    ? `${Math.round(mPerKm * FEET_PER_METER * (METERS_PER_MILE / 1000))} ft/mi`
    : `${mPerKm} m/km`);
  const fmtEleTight = (m) => formatElevation(m).replace(/\s+/g, '');
  const fmtDistKm = (km) => formatDistance(km * 1000);
  const geoUnitEn = (count, capitalize = false) => {
    const pair = geoScopeKind === 'province'
      ? (capitalize ? ['Province', 'Provinces'] : ['province', 'provinces'])
      : (geoScopeKind === 'country'
        ? (capitalize ? ['Country', 'Countries'] : ['country', 'countries'])
        : (capitalize ? ['Region', 'Regions'] : ['region', 'regions']));
    return count === 1 ? pair[0] : pair[1];
  };
  const geoUnitZh = geoScopeKind === 'province' ? '省市' : '个国家/地区';
  const subPartsZh = [];
  const subPartsEn = [];
  const usedSubTopics = new Set();
  if (medianAscentPerKm >= 40) {
    subPartsZh.push(`平均爬升强度 ${fmtRate(medianAscentPerKm)}`);
    subPartsEn.push(`Median ${fmtRate(medianAscentPerKm)} climb`);
    usedSubTopics.add('climbRate');
  }
  if (bigClimbCount >= 3) {
    subPartsZh.push(`${bigClimbCount} 次单日爬升超 ${fmtEleTight(1500)}`);
    subPartsEn.push(`${bigClimbCount} days with +${fmtEleTight(1500)} climb`);
    usedSubTopics.add('bigClimb');
  } else if (highAltTripCount >= 2 && maxEle >= 3000) {
    subPartsZh.push(`${highAltTripCount} 趟 ${fmtEleTight(3000)}+ 高海拔`);
    subPartsEn.push(`${highAltTripCount} high-altitude trips`);
    usedSubTopics.add('alt');
  } else if (multiDayCount >= 2) {
    subPartsZh.push(`${multiDayCount} 次多日连穿`);
    subPartsEn.push(`${multiDayCount} multi-day trips`);
    usedSubTopics.add('multiDay');
  } else if (provinceCount >= 3) {
    subPartsZh.push(`足迹跨 ${provinceCount} ${geoUnitZh}`);
    subPartsEn.push(`${provinceCount} ${geoUnitEn(provinceCount, false)}`);
    usedSubTopics.add('province');
  } else if (activeSeasons === 4) {
    subPartsZh.push('全年四季保持出行');
    subPartsEn.push('Active all 4 seasons');
    usedSubTopics.add('seasons');
  } else if (avgDistKm >= 8) {
    subPartsZh.push(`场均 ${fmtDistKm(avgDistKm)}`);
    subPartsEn.push(`Avg ${fmtDistKm(avgDistKm)}/trip`);
    usedSubTopics.add('dist');
  }

  const zhSub = subPartsZh.length
    ? subPartsZh.slice(0, 2).join('，')
    : `全年累计 ${fmtDistKm(totalKm)}，保持稳定的户外节奏`;
  const enSub = subPartsEn.length
    ? subPartsEn.slice(0, 2).join(' · ')
    : `${fmtDistKm(totalKm)} logged with steady trail rhythm`;

  // Dynamic Top-3 real trait pill badges (avoid duplicating metrics already stated in subtitle)
  /** @type {{ topic: string, priority: number, zh: string, en: string }[]} */
  const candidates = [];
  if (medianAscentPerKm >= 48) {
    candidates.push({ topic: 'climbRate', priority: 86 + medianAscentPerKm * 0.4, zh: `${fmtRate(medianAscentPerKm)} 高爬升`, en: `${fmtRate(medianAscentPerKm)} Climb` });
  }
  if (bigClimbCount >= 3) {
    candidates.push({ topic: 'bigClimb', priority: 82 + bigClimbCount * 3, zh: `${bigClimbCount} 次 ${fmtEleTight(1500)}+ 爬升`, en: `${bigClimbCount}× ${fmtEleTight(1500)}+ Climb` });
  }
  if (multiDayCount >= 2) {
    candidates.push({ topic: 'multiDay', priority: 74 + multiDayCount * 3, zh: `${multiDayCount} 次多日重装`, en: `${multiDayCount} Multi-Day` });
  }
  if (provinceCount >= 3) {
    candidates.push({ topic: 'province', priority: 66 + provinceCount * 3, zh: `跨 ${provinceCount} ${geoUnitZh}`, en: `${provinceCount} ${geoUnitEn(provinceCount, true)}` });
  }
  if (maxEle >= 3000) {
    const altPriority = highAltTripCount >= 2 ? (80 + maxEle / 120) : (60 + maxEle / 180);
    candidates.push({ topic: 'alt', priority: altPriority, zh: `最高 ${fmtEleTight(maxEle)}`, en: `Peak ${fmtEleTight(maxEle)}` });
  }
  if (activeSeasons === 4) {
    candidates.push({ topic: 'seasons', priority: 68, zh: '四季不断档', en: '4-Season Active' });
  }
  if (avgSpeedKmh >= 5.2) {
    candidates.push({ topic: 'speed', priority: 68 + avgSpeedKmh * 2, zh: `均速 ${formatSpeed(avgSpeedKmh / 3.6)}`, en: `${formatSpeed(avgSpeedKmh / 3.6)} Avg` });
  }
  if (avgDistKm >= 12) {
    candidates.push({ topic: 'dist', priority: 58 + avgDistKm, zh: `场均 ${fmtDistKm(avgDistKm)}`, en: `${fmtDistKm(avgDistKm)} Avg` });
  }
  if (spanKm >= 800) {
    const spanStr = isImperial()
      ? `${Math.round((spanKm * 1000) / METERS_PER_MILE).toLocaleString()}mi`
      : `${Math.round(spanKm).toLocaleString()}km`;
    candidates.push({ topic: 'span', priority: 56 + spanKm / 60, zh: `${spanStr} 跨度`, en: `${spanStr} Span` });
  }
  if (totalDays >= 10) {
    candidates.push({ topic: 'days', priority: 50 + totalDays * 0.8, zh: `${totalDays} 个户外日`, en: `${totalDays} Trail Days` });
  }
  candidates.sort((a, b) => {
    const aDup = usedSubTopics.has(a.topic) ? 1 : 0;
    const bDup = usedSubTopics.has(b.topic) ? 1 : 0;
    if (aDup !== bDup) return aDup - bDup;
    return b.priority - a.priority;
  });
  const topTags = candidates.slice(0, 3);

  return {
    id,
    zhTitle,
    enTitle,
    zhSub,
    enSub,
    radar,
    tagsZh: topTags.map((t) => t.zh),
    tagsEn: topTags.map((t) => t.en),
  };
}

/**
 * Peer-learning across tracks in the same recap: if a fallback-named track sits within 6 km
 * of a high-confidence sibling track (custom/title/cloud/peak), inherit its core mountain name.
 * @param {any[]} tracks
 */
export function propagateClusterNames(tracks) {
  if (!Array.isArray(tracks) || tracks.length < 2) return;
  const authoritative = tracks.filter((tr) => tr && tr.nameSource !== 'fallback' && tr.nameSource !== 'cluster');
  if (authoritative.length === 0) return;

  // Spatial grid index (~0.1 deg cells) so peer lookup stays O(N) on large libraries
  const CELL = 0.1;
  const LON_WRAP = Math.round(360 / CELL);
  const wrapLonCell = (c) => ((c % LON_WRAP) + LON_WRAP) % LON_WRAP;
  /** @type {Map<string, any[]>} */
  const grid = new Map();
  const addPoint = (pt, peer) => {
    if (!pt || !Number.isFinite(pt.lat) || !Number.isFinite(pt.lon)) return;
    const key = `${Math.floor(pt.lat / CELL)},${wrapLonCell(Math.floor(pt.lon / CELL))}`;
    let bucket = grid.get(key);
    if (!bucket) {
      bucket = [];
      grid.set(key, bucket);
    }
    bucket.push(peer);
  };
  for (const peer of authoritative) {
    addPoint(peer.peakPoint, peer);
    addPoint(peer.centroid, peer);
  }

  for (const tr of tracks) {
    if (!tr || tr.nameSource !== 'fallback') continue;
    const candidates = new Set();
    const probePoints = [tr.peakPoint, tr.centroid].filter(
      (pt) => pt && Number.isFinite(pt.lat) && Number.isFinite(pt.lon),
    );
    for (const pt of probePoints) {
      const latC = Math.floor(pt.lat / CELL);
      const lonC = Math.floor(pt.lon / CELL);
      const cosLat = Math.max(0.08, Math.cos((pt.lat * Math.PI) / 180));
      const lonRad = Math.min(8, Math.max(1, Math.ceil((0.06 / cosLat) / CELL)));
      for (let dLat = -1; dLat <= 1; dLat++) {
        for (let dLon = -lonRad; dLon <= lonRad; dLon++) {
          const bucket = grid.get(`${latC + dLat},${wrapLonCell(lonC + dLon)}`);
          if (!bucket) continue;
          for (const peer of bucket) candidates.add(peer);
        }
      }
    }

    const SOURCE_RANK = { custom: 4, title: 3, cloud: 3, peak: 2 };
    const peerRank = (p) => SOURCE_RANK[p?.nameSource] || 0;
    let bestFpPeer = null;
    let bestFpRes = null;
    let bestPeer = null;
    let bestDist = Infinity;
    for (const peer of candidates) {
      if (peer === tr) continue;
      if (tr.routeFingerprint && peer.routeFingerprint) {
        const fpRes = matchRouteFingerprints(tr.routeFingerprint, peer.routeFingerprint);
        if (fpRes.tier !== 'none') {
          const isBetter = !bestFpRes
            || (fpRes.tier === 'exact' && bestFpRes.tier !== 'exact')
            || (fpRes.tier === bestFpRes.tier && (
              fpRes.score > bestFpRes.score + 3
              || (Math.abs(fpRes.score - bestFpRes.score) <= 3 && peerRank(peer) > peerRank(bestFpPeer))
              || (Math.abs(fpRes.score - bestFpRes.score) <= 3 && peerRank(peer) === peerRank(bestFpPeer) && fpRes.score > bestFpRes.score)
            ));
          if (isBetter) {
            bestFpRes = fpRes;
            bestFpPeer = peer;
          }
        }
      }
      const dPeak = tr.peakPoint && peer.peakPoint
        ? distanceMeters(tr.peakPoint, peer.peakPoint)
        : Infinity;
      const dCent = tr.centroid && peer.centroid
        ? distanceMeters(tr.centroid, peer.centroid)
        : Infinity;
      const d = Math.min(dPeak, dCent);
      const bothHighAlpine = Number.isFinite(tr.maxEle) && Number.isFinite(peer.maxEle)
        && tr.maxEle >= 2500 && peer.maxEle >= 2500;
      const bothLowHill = Number.isFinite(tr.maxEle) && Number.isFinite(peer.maxEle)
        && tr.maxEle < 1500 && peer.maxEle < 1500;
      const maxRadius = bothHighAlpine ? 4500 : (bothLowHill ? 3000 : 3500);
      if (d > maxRadius) continue;
      if (Number.isFinite(tr.maxEle) && Number.isFinite(peer.maxEle)
        && Math.abs(tr.maxEle - peer.maxEle) > 800 && dPeak > 1500) {
        continue;
      }
      if (d < bestDist) {
        bestDist = d;
        bestPeer = peer;
      }
    }
    if (bestFpPeer && bestFpRes) {
      const useExact = bestFpRes.tier === 'exact';
      const chosenZh = useExact ? bestFpPeer.smartNameZh : extractCoreMountainName(bestFpPeer.smartNameZh);
      const rawEn = String(bestFpPeer.smartNameEn || chosenZh || '')
        .replace(/(?:[\s·_-]*D\d+(?:[-–]\d+)?|[\s·_-]*Day\s*\d+)$/iu, '')
        .trim();
      const chosenEn = useExact ? (bestFpPeer.smartNameEn || chosenZh) : (rawEn || chosenZh);
      if (chosenZh && chosenZh.length >= 2) {
        tr.smartNameZh = chosenZh;
        tr.smartNameEn = chosenEn;
        tr.nameSource = 'cluster';
        tr.fingerprintMatch = { tier: bestFpRes.tier, score: bestFpRes.score, direction: bestFpRes.direction };
        continue;
      }
    }
    if (bestPeer) {
      const coreZh = extractCoreMountainName(bestPeer.smartNameZh);
      const rawEn = String(bestPeer.smartNameEn || coreZh || '')
        .replace(/(?:[\s·_-]*D\d+(?:[-–]\d+)?|[\s·_-]*Day\s*\d+)$/iu, '')
        .trim();
      const coreEn = rawEn || coreZh;
      if (coreZh && coreZh.length >= 2) {
        tr.smartNameZh = coreZh;
        tr.smartNameEn = coreEn;
        tr.nameSource = 'cluster';
      }
    }
  }
}

function trackQualityScore(tr) {
  let score = 0;
  if (tr.nameSource === 'custom') score += 10;
  if (tr.hasHr) score += 4;
  if ((tr.pointCount || 0) >= 100) score += 2;
  if (tr.maxEle !== null) score += 1;
  return score;
}

function isDuplicateTrackPair(a, b) {
  const dCent = a.centroid && b.centroid ? distanceMeters(a.centroid, b.centroid) : Infinity;
  const dStart = a.startPoint && b.startPoint ? distanceMeters(a.startPoint, b.startPoint) : Infinity;
  const dEnd = a.endPoint && b.endPoint ? distanceMeters(a.endPoint, b.endPoint) : Infinity;
  const spatiallySame = (dStart <= 500 && dEnd <= 500) || dCent <= 800;

  if (a.name === b.name && Math.abs(a.distanceMeters - b.distanceMeters) < 30) {
    if (a.dayKey && b.dayKey) return a.dayKey === b.dayKey;
    if (!a.dayKey && !b.dayKey) return spatiallySame;
    return false;
  }
  if (!a.dayKey || !b.dayKey || a.dayKey !== b.dayKey) return false;
  const maxDist = Math.max(a.distanceMeters, b.distanceMeters, 1);
  if (Math.abs(a.distanceMeters - b.distanceMeters) / maxDist > 0.12) return false;

  // Require spatial proximity so two distinct tracks recorded at the same time in different places never collide
  if (!spatiallySame) return false;

  if (dStart <= 500 && dEnd <= 500) return true;

  // Check time overlap >= 70% when centroids are close
  if (a.startTime instanceof Date && a.endTime instanceof Date
    && b.startTime instanceof Date && b.endTime instanceof Date) {
    const a0 = a.startTime.getTime();
    const a1 = a.endTime.getTime();
    const b0 = b.startTime.getTime();
    const b1 = b.endTime.getTime();
    const overlap = Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
    const minSpan = Math.min(a1 - a0, b1 - b0);
    if (minSpan > 300000 && overlap / minSpan >= 0.7) return true;
  }
  return false;
}

function toNightOrderHour(h) {
  return h < 4 ? h + 24 : h;
}

/**
 * Aggregate an array of extracted recap tracks for a chosen year (or 'all').
 * Supports transparent data cleaning (spatiotemporal dedup, non-hiking isolation, short-test filtering,
 * and vehicle-tail trimming) with per-track override sets.
 * @param {readonly any[]} allExtracted
 * @param {{ year?: number | 'all', includeExcludedIds?: Set<string> | string[] | null, keepVehicleIds?: Set<string> | string[] | null }} [options]
 */
export function buildRecapDataset(allExtracted, {
  year = 'all',
  includeExcludedIds = null,
  keepVehicleIds = null,
} = {}) {
  const includeSet = includeExcludedIds instanceof Set
    ? includeExcludedIds
    : new Set(Array.isArray(includeExcludedIds) ? includeExcludedIds : []);
  const keepVehSet = keepVehicleIds instanceof Set
    ? keepVehicleIds
    : new Set(Array.isArray(keepVehicleIds) ? keepVehicleIds : []);

  const valid = (Array.isArray(allExtracted) ? allExtracted : [])
    .filter(Boolean)
    .map((tr) => {
      if (tr.hasVehicleTrim && tr.rawMetrics && keepVehSet.has(tr.id)) {
        const rawDist = tr.rawMetrics.distanceMeters;
        const rawAsc = tr.rawMetrics.ascent;
        const rawMov = tr.rawMetrics.movingSeconds;
        const distKm = rawDist / 1000;
        const restoredDays = Array.isArray(tr.rawMetrics.dayBreakdown) && tr.rawMetrics.dayBreakdown.length > 0
          ? tr.rawMetrics.dayBreakdown
          : tr.dayBreakdown;
        let maxDayDist = rawDist;
        let maxDayAsc = rawAsc;
        let maxDayKey = tr.maxSingleDayKey;
        let maxAscKey = tr.maxSingleDayAscentKey;
        if (Array.isArray(restoredDays) && restoredDays.length > 0) {
          let bestDist = restoredDays[0];
          let bestAsc = restoredDays[0];
          for (const db of restoredDays) {
            if ((db.distanceMeters || 0) > (bestDist.distanceMeters || 0)) bestDist = db;
            if ((db.ascent || 0) > (bestAsc.ascent || 0)) bestAsc = db;
          }
          maxDayDist = bestDist.distanceMeters || rawDist;
          maxDayKey = bestDist.dayKey || maxDayKey;
          maxDayAsc = bestAsc.ascent || rawAsc;
          maxAscKey = bestAsc.dayKey || maxAscKey;
        }
        const restoredItraKm = Number((distKm + rawAsc / 100).toFixed(1));
        const restoredKcal = Math.round(distKm * 58 + rawAsc * 0.45);
        return {
          ...tr,
          distanceMeters: rawDist,
          ascent: rawAsc,
          descent: tr.rawMetrics.descent,
          movingSeconds: rawMov,
          maxEle: tr.rawMetrics.maxEle !== undefined ? tr.rawMetrics.maxEle : tr.maxEle,
          minEle: tr.rawMetrics.minEle !== undefined ? tr.rawMetrics.minEle : tr.minEle,
          peakPoint: tr.rawMetrics.peakPoint || tr.peakPoint,
          startTime: tr.rawMetrics.startTime || tr.startTime,
          endTime: tr.rawMetrics.endTime || tr.endTime,
          itraKm: restoredItraKm,
          estKcal: restoredKcal,
          avgSpeedKmh: rawMov > 60 ? distKm / (rawMov / 3600) : tr.avgSpeedKmh,
          ascentPerKm: distKm > 0.2 ? Math.round(rawAsc / distKm) : 0,
          dayBreakdown: restoredDays,
          maxSingleDayDistMeters: maxDayDist,
          maxSingleDayKey: maxDayKey,
          maxSingleDayAscent: maxDayAsc,
          maxSingleDayAscentKey: maxAscKey,
          vehicleRestored: true,
        };
      }
      return tr;
    });

  // 1. Spatiotemporal cross-file deduplication + quality-based winner selection (bucketed by dayKey)
  /** @type {any[]} */
  const keptAfterDedup = [];
  /** @type {Map<string, number[]>} */
  const dedupBuckets = new Map();
  /** @type {Array<{ track: any, reason: 'duplicate' | 'non_hiking' | 'short_test' | 'road_network', restored: boolean }>} */
  const allCleaningItems = [];

  for (const tr of valid) {
    const bucketKey = tr.dayKey || '__undated__';
    let bucket = dedupBuckets.get(bucketKey);
    let dupIdx = -1;
    if (bucket) {
      for (const idx of bucket) {
        if (isDuplicateTrackPair(keptAfterDedup[idx], tr)) {
          dupIdx = idx;
          break;
        }
      }
    }
    if (dupIdx < 0) {
      const newIdx = keptAfterDedup.length;
      keptAfterDedup.push(tr);
      if (!bucket) {
        bucket = [];
        dedupBuckets.set(bucketKey, bucket);
      }
      bucket.push(newIdx);
    } else {
      const existing = keptAfterDedup[dupIdx];
      let dropped = tr;
      if (trackQualityScore(tr) > trackQualityScore(existing)) {
        keptAfterDedup[dupIdx] = tr;
        dropped = existing;
      }
      const restored = includeSet.has(dropped.id);
      allCleaningItems.push({ track: dropped, reason: 'duplicate', restored });
      if (restored) {
        const newIdx = keptAfterDedup.length;
        keptAfterDedup.push(dropped);
        if (bucket) bucket.push(newIdx);
      }
    }
  }

  // 2. Non-hiking & short/test track isolation (transparent & restorable)
  const recordedCleanIds = new Set(allCleaningItems.map((it) => it.track.id));
  /** @type {any[]} */
  const deduped = [];
  for (const tr of keptAfterDedup) {
    if (recordedCleanIds.has(tr.id)) {
      deduped.push(tr);
      continue;
    }
    if (tr.isRoadNetwork) {
      const restored = includeSet.has(tr.id);
      allCleaningItems.push({ track: tr, reason: 'road_network', restored });
      if (restored) deduped.push(tr);
      continue;
    }
    if (tr.activityCategory === 'non_hiking') {
      const restored = includeSet.has(tr.id);
      allCleaningItems.push({ track: tr, reason: 'non_hiking', restored });
      if (restored) deduped.push(tr);
      continue;
    }
    if (tr.isShortTest) {
      const restored = includeSet.has(tr.id);
      allCleaningItems.push({ track: tr, reason: 'short_test', restored });
      if (restored) deduped.push(tr);
      continue;
    }
    deduped.push(tr);
  }

  // Safety fallback: if EVERY track in the folder was filtered (e.g. a pure cycling or short-walk folder),
  // keep all non-duplicate tracks so the recap is never empty and mark them as active/restored in the drawer.
  if (deduped.length === 0 && keptAfterDedup.length > 0) {
    const rescuedIds = new Set(keptAfterDedup.map((tr) => tr.id));
    for (const tr of keptAfterDedup) deduped.push(tr);
    for (const item of allCleaningItems) {
      if (item.reason !== 'duplicate' && rescuedIds.has(item.track.id)) {
        item.restored = true;
      }
    }
  }

  // Run cross-track spatial cluster peer-learning so unnamed tracks near known peaks inherit them
  propagateClusterNames(deduped);

  // Collect available years sorted descending
  const yearCounts = new Map();
  for (const tr of deduped) {
    if (Number.isInteger(tr.year)) {
      yearCounts.set(tr.year, (yearCounts.get(tr.year) || 0) + 1);
    }
  }
  const availableYears = [...yearCounts.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([y]) => y);

  // Pick default year when not explicitly specified
  let activeYear = year;
  if (activeYear !== 'all' && !yearCounts.has(activeYear)) {
    activeYear = 'all';
  }

  const tracks = activeYear === 'all'
    ? deduped
    : deduped.filter((tr) => tr.year === activeYear);

  const otherYearTracks = activeYear === 'all'
    ? []
    : deduped.filter((tr) => Number.isInteger(tr.year) && tr.year !== activeYear);
  const undatedExcludedTracks = activeYear === 'all'
    ? []
    : deduped.filter((tr) => !Number.isInteger(tr.year));

  const excludedTracks = allCleaningItems.filter((item) => (
    activeYear === 'all' || item.track.year === activeYear || !Number.isInteger(item.track.year)
  ));
  const vehicleTrimmedTracks = tracks.filter((tr) => tr.hasVehicleTrim);

  const dayKeyToEpochDay = (dk) => {
    if (!dk || !/^\d{4}-\d{2}-\d{2}$/.test(dk)) return null;
    const ms = Date.parse(`${dk}T00:00:00Z`);
    return Number.isFinite(ms) ? Math.floor(ms / 86400000) : null;
  };

  // Group same-day or consecutive-day nearby tracks into logical trips (handles multi-day split files AND single multi-day files)
  const datedTracks = tracks
    .filter((tr) => Boolean(tr.dayKey))
    .sort((a, b) => {
      const ta = a.startTime instanceof Date ? a.startTime.getTime() : 0;
      const tb = b.startTime instanceof Date ? b.startTime.getTime() : 0;
      return ta - tb;
    });
  const undatedTracks = tracks.filter((tr) => !tr.dayKey);

  /** @type {Array<{ id: string, tracks: any[], daySet: Set<string>, startDay: string | null, endDay: string | null, dayCount: number, totalDistanceMeters: number, totalAscent: number, maxEle: number, isMultiDay: boolean, primaryTrack: any }>} */
  const trips = [];
  for (const tr of datedTracks) {
    const trDays = Array.isArray(tr.activeDays) && tr.activeDays.length ? tr.activeDays : [tr.dayKey];
    const trStartEpoch = dayKeyToEpochDay(trDays[0]);
    const prevTrip = trips[trips.length - 1];
    let mergeIntoPrev = false;
    if (prevTrip && prevTrip.endDay && trStartEpoch !== null) {
      const prevEndEpoch = dayKeyToEpochDay(prevTrip.endDay);
      if (prevEndEpoch !== null) {
        const dayGap = trStartEpoch - prevEndEpoch;
        const lastTr = prevTrip.tracks[prevTrip.tracks.length - 1];
        const dEndStart = lastTr.endPoint && tr.startPoint ? distanceMeters(lastTr.endPoint, tr.startPoint) : Infinity;
        const dCent = lastTr.centroid && tr.centroid ? distanceMeters(lastTr.centroid, tr.centroid) : Infinity;
        if (dayGap <= 0) {
          // Same day or overlapping day: merge if spatially in same area (<= 25 km)
          if (Math.min(dEndStart, dCent) <= 25000) {
            mergeIntoPrev = true;
          }
        } else if (dayGap === 1) {
          // Consecutive calendar day: require tight endpoint continuity (<= 8 km)
          // or same recognized peak with < 20h overnight gap (prevents merging two different weekend mountains).
          const timeGapMs = lastTr.endTime instanceof Date && tr.startTime instanceof Date
            ? tr.startTime.getTime() - lastTr.endTime.getTime()
            : Infinity;
          const samePeak = Boolean(lastTr.peak?.key && tr.peak?.key && lastTr.peak.key === tr.peak.key);
          if (dEndStart <= 8000 || (samePeak && timeGapMs >= 0 && timeGapMs <= 72000000)) {
            mergeIntoPrev = true;
          }
        }
      }
    }
    if (mergeIntoPrev && prevTrip) {
      prevTrip.tracks.push(tr);
      for (const dk of trDays) prevTrip.daySet.add(dk);
      const sortedDays = [...prevTrip.daySet].sort();
      prevTrip.startDay = sortedDays[0];
      prevTrip.endDay = sortedDays[sortedDays.length - 1];
      prevTrip.dayCount = Math.max(prevTrip.daySet.size, prevTrip.tracks.reduce((m, x) => Math.max(m, x.daySpan || 1), 1));
      prevTrip.totalDistanceMeters += tr.distanceMeters;
      prevTrip.totalAscent += tr.ascent;
      prevTrip.maxEle = Math.max(prevTrip.maxEle, tr.maxEle || 0);
      prevTrip.isMultiDay = prevTrip.dayCount >= 2;
      if (tr.distanceMeters > prevTrip.primaryTrack.distanceMeters) prevTrip.primaryTrack = tr;
    } else {
      const daySet = new Set(trDays);
      const sortedDays = [...daySet].sort();
      const dayCount = Math.max(daySet.size, tr.daySpan || 1);
      trips.push({
        id: `trip-${trips.length + 1}`,
        tracks: [tr],
        daySet,
        startDay: sortedDays[0] || null,
        endDay: sortedDays[sortedDays.length - 1] || null,
        dayCount,
        totalDistanceMeters: tr.distanceMeters,
        totalAscent: tr.ascent,
        maxEle: tr.maxEle || 0,
        isMultiDay: dayCount >= 2,
        primaryTrack: tr,
      });
    }
  }
  for (const tr of undatedTracks) {
    const dayCount = tr.daySpan || 1;
    trips.push({
      id: `trip-${trips.length + 1}`,
      tracks: [tr],
      daySet: new Set(),
      startDay: null,
      endDay: null,
      dayCount,
      totalDistanceMeters: tr.distanceMeters,
      totalAscent: tr.ascent,
      maxEle: tr.maxEle || 0,
      isMultiDay: dayCount >= 2,
      primaryTrack: tr,
    });
  }

  const allActiveDays = new Set();
  for (const tr of datedTracks) {
    if (Array.isArray(tr.dayBreakdown) && tr.dayBreakdown.length > 0) {
      for (const db of tr.dayBreakdown) {
        if (db.dayKey && (activeYear === 'all' || db.year === activeYear)) {
          allActiveDays.add(db.dayKey);
        }
      }
    } else if (tr.dayKey && (activeYear === 'all' || tr.year === activeYear)) {
      allActiveDays.add(tr.dayKey);
    }
  }
  const totalMountainDays = allActiveDays.size + undatedTracks.length;
  const tripCount = trips.length;
  const multiDayCount = trips.filter((tp) => tp.isMultiDay).length;

  let longestTrip = null;
  for (const tp of trips) {
    if (!longestTrip || tp.totalDistanceMeters > longestTrip.totalDistanceMeters) {
      longestTrip = tp;
    }
  }

  let totalDistanceMeters = 0;
  let totalAscent = 0;
  let totalDescent = 0;
  let totalMovingSeconds = 0;

  let highestPeakTrack = null;
  let longestTrack = null;
  let longestSingleDay = null;
  let biggestSingleDayAscent = null;
  let biggestAscentTrack = null;
  let hardestTrack = null;
  let hardestScore = -1;

  // Aggregate per-day distance & ascent across same-day split tracks AND multi-day single files
  /** @type {Map<string, { dayKey: string, distanceMeters: number, ascent: number, leadDistTrack: any, leadDistVal: number, leadAscTrack: any, leadAscVal: number }>} */
  const dailyAggregate = new Map();

  const monthlyCounts = new Array(12).fill(0);
  const monthlyDistKm = new Array(12).fill(0);
  // Seasons: 0=Spring(3-5), 1=Summer(6-8), 2=Autumn(9-11), 3=Winter(12,1,2)
  const seasonCounts = [0, 0, 0, 0];
  const seasonDistKm = [0, 0, 0, 0];
  const hourHistogram = new Array(24).fill(0);

  let dawnStartCount = 0;
  let nightFinishCount = 0;
  let earliestStart = null;
  let latestFinish = null;
  let overnightCount = 0;
  let overnightTrack = null;

  let hrTrackCount = 0;
  let hrAvgSum = 0;
  let maxHr = 0;
  /** @type {any} */
  let maxHrTrack = null;
  /** @type {any[]} */
  const hrTracks = [];
  let hrTotalDurationSeconds = 0;
  let hrTotalBeats = 0;
  let hrWeightedSum = 0;
  let hrWeightedDur = 0;
  const aggSlopeHr = { upSum: 0, upW: 0, flatSum: 0, flatW: 0, downSum: 0, downW: 0 };

  const regionMap = new Map();
  const visitedProvinceIds = new Set();
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  let northTrack = null;
  let southTrack = null;
  let eastTrack = null;
  let westTrack = null;

  for (const tr of tracks) {
    totalDistanceMeters += tr.distanceMeters;
    totalAscent += tr.ascent;
    totalDescent += tr.descent;
    totalMovingSeconds += tr.movingSeconds;

    if (tr.maxEle !== null && (!highestPeakTrack || tr.maxEle > highestPeakTrack.maxEle)) {
      highestPeakTrack = tr;
    }
    if (!longestTrack || tr.distanceMeters > longestTrack.distanceMeters) {
      longestTrack = tr;
    }

    if (Array.isArray(tr.dayBreakdown) && tr.dayBreakdown.length > 0) {
      for (const db of tr.dayBreakdown) {
        if (!db.dayKey || (activeYear !== 'all' && db.year !== activeYear)) continue;
        let agg = dailyAggregate.get(db.dayKey);
        if (!agg) {
          agg = {
            dayKey: db.dayKey,
            distanceMeters: 0,
            ascent: 0,
            leadDistTrack: tr,
            leadDistVal: -1,
            leadAscTrack: tr,
            leadAscVal: -1,
          };
          dailyAggregate.set(db.dayKey, agg);
        }
        agg.distanceMeters += db.distanceMeters;
        agg.ascent += db.ascent;
        if (db.distanceMeters > agg.leadDistVal) {
          agg.leadDistVal = db.distanceMeters;
          agg.leadDistTrack = tr;
        }
        if (db.ascent > agg.leadAscVal) {
          agg.leadAscVal = db.ascent;
          agg.leadAscTrack = tr;
        }
      }
    } else {
      const singleDayDist = Number.isFinite(tr.maxSingleDayDistMeters) ? tr.maxSingleDayDistMeters : tr.distanceMeters;
      if (!longestSingleDay || singleDayDist > longestSingleDay.distanceMeters) {
        longestSingleDay = {
          track: tr,
          distanceMeters: singleDayDist,
          dayKey: tr.maxSingleDayKey || tr.dayKey || null,
        };
      }
      const singleDayAsc = Number.isFinite(tr.maxSingleDayAscent) ? tr.maxSingleDayAscent : tr.ascent;
      if (!biggestSingleDayAscent || singleDayAsc > biggestSingleDayAscent.ascent) {
        biggestSingleDayAscent = {
          track: tr,
          ascent: singleDayAsc,
          dayKey: tr.maxSingleDayAscentKey || tr.dayKey || null,
        };
      }
    }

    if (!biggestAscentTrack || tr.ascent > biggestAscentTrack.ascent) {
      biggestAscentTrack = tr;
    }
    const prov = chinaProvinceFinder ? chinaProvinceFinder(tr.centroid.lon, tr.centroid.lat) : null;
    if (prov) visitedProvinceIds.add(prov.id);
    const score = (tr.distanceMeters / 1000) + (tr.ascent / 100) * 1.35 + (tr.maxGrade * 20);
    if (score > hardestScore) {
      hardestScore = score;
      hardestTrack = tr;
    }

    // Distribute multi-day cross-month mileage accurately across each day's actual month
    if (Array.isArray(tr.dayBreakdown) && tr.dayBreakdown.length >= 2) {
      const countedMonths = new Set();
      const countedSeasons = new Set();
      for (const db of tr.dayBreakdown) {
        if (db.month >= 0 && db.month < 12 && (activeYear === 'all' || db.year === activeYear)) {
          monthlyDistKm[db.month] += db.distanceMeters / 1000;
          if (!countedMonths.has(db.month)) {
            countedMonths.add(db.month);
            monthlyCounts[db.month] += 1;
          }
          const seasonIdx = db.month >= 2 && db.month <= 4
            ? 0
            : (db.month >= 5 && db.month <= 7 ? 1 : (db.month >= 8 && db.month <= 10 ? 2 : 3));
          seasonDistKm[seasonIdx] += db.distanceMeters / 1000;
          if (!countedSeasons.has(seasonIdx)) {
            countedSeasons.add(seasonIdx);
            seasonCounts[seasonIdx] += 1;
          }
        }
      }
    } else if (tr.month !== null && tr.month >= 0 && tr.month < 12) {
      monthlyCounts[tr.month] += 1;
      monthlyDistKm[tr.month] += tr.distanceMeters / 1000;
      const seasonIdx = tr.month >= 2 && tr.month <= 4
        ? 0
        : (tr.month >= 5 && tr.month <= 7 ? 1 : (tr.month >= 8 && tr.month <= 10 ? 2 : 3));
      seasonCounts[seasonIdx] += 1;
      seasonDistKm[seasonIdx] += tr.distanceMeters / 1000;
    }

    const isOvernight = tr.localStartHour !== null && tr.localEndHour !== null
      && tr.localStartHour >= 19 && tr.localEndHour < 13 && tr.localEndHour < tr.localStartHour;
    if (isOvernight) {
      overnightCount += 1;
      if (!overnightTrack || (tr.distanceMeters || 0) > (overnightTrack.distanceMeters || 0)) {
        overnightTrack = tr;
      }
    }

    if (tr.localStartHour !== null) {
      const startH = Math.floor(tr.localStartHour) % 24;
      const spanH = Math.max(1, Math.min(14, Math.ceil((tr.movingSeconds || 7200) / 3600)));
      for (let h = 0; h < spanH; h++) {
        hourHistogram[(startH + h) % 24] += 1;
      }
      if (!isOvernight && (!earliestStart || tr.localStartHour < earliestStart.localStartHour)) {
        earliestStart = tr;
      }
    }
    if (tr.localEndHour !== null) {
      const isDawnOvernight = isOvernight && tr.localEndHour >= 4;
      if (!isDawnOvernight && (!latestFinish || toNightOrderHour(tr.localEndHour) > toNightOrderHour(latestFinish.localEndHour))) {
        latestFinish = tr;
      }
    }
    if (tr.isDawnHike) dawnStartCount += 1;
    if (tr.isNightFinish || isOvernight) nightFinishCount += 1;

    if (tr.hasHr) {
      hrTrackCount += 1;
      hrAvgSum += tr.avgHr;
      hrTracks.push(tr);
      if (tr.maxHr > maxHr) {
        maxHr = tr.maxHr;
        maxHrTrack = tr;
      }
      const hd = tr.hrDetail;
      if (hd) {
        if (hd.isTimed && hd.durationSeconds > 0) {
          hrTotalDurationSeconds += hd.durationSeconds;
          hrTotalBeats += hd.totalBeats;
          hrWeightedSum += hd.weightedAvgHr * hd.durationSeconds;
          hrWeightedDur += hd.durationSeconds;
        }
        if (hd.slope) {
          aggSlopeHr.upSum += hd.slope.upSum || 0;
          aggSlopeHr.upW += hd.slope.upW || 0;
          aggSlopeHr.flatSum += hd.slope.flatSum || 0;
          aggSlopeHr.flatW += hd.slope.flatW || 0;
          aggSlopeHr.downSum += hd.slope.downSum || 0;
          aggSlopeHr.downW += hd.slope.downW || 0;
        }
      }
    }

    const regionEntry = tr.region || (() => {
      if (!tr.centroid) return null;
      const prov = chinaProvinceFinder ? chinaProvinceFinder(tr.centroid.lon, tr.centroid.lat) : null;
      if (!prov || (!prov.zh && !prov.en)) return null;
      const zhName = prov.zh || prov.en;
      const enName = prov.en || prov.zh;
      return {
        key: `prov:${prov.id}`,
        zh: zhName,
        en: enName,
        provinceZh: zhName,
        provinceEn: enName,
      };
    })();
    if (regionEntry && (regionEntry.zh || regionEntry.en)) {
      const prev = regionMap.get(regionEntry.key);
      if (prev) {
        prev.count += 1;
        prev.distanceMeters = (prev.distanceMeters || 0) + (tr.distanceMeters || 0);
      } else {
        regionMap.set(regionEntry.key, { ...regionEntry, count: 1, distanceMeters: tr.distanceMeters || 0 });
      }
    }

    if (tr.centroid.lat > maxLat) { maxLat = tr.centroid.lat; northTrack = tr; }
    if (tr.centroid.lat < minLat) { minLat = tr.centroid.lat; southTrack = tr; }
    if (tr.centroid.lon > maxLon) { maxLon = tr.centroid.lon; eastTrack = tr; }
    if (tr.centroid.lon < minLon) { minLon = tr.centroid.lon; westTrack = tr; }
  }

  for (const agg of dailyAggregate.values()) {
    if (!longestSingleDay || agg.distanceMeters > longestSingleDay.distanceMeters) {
      longestSingleDay = {
        track: agg.leadDistTrack,
        distanceMeters: agg.distanceMeters,
        dayKey: agg.dayKey,
      };
    }
    if (!biggestSingleDayAscent || agg.ascent > biggestSingleDayAscent.ascent) {
      biggestSingleDayAscent = {
        track: agg.leadAscTrack,
        ascent: agg.ascent,
        dayKey: agg.dayKey,
      };
    }
  }
  if (biggestSingleDayAscent?.track) {
    biggestAscentTrack = biggestSingleDayAscent.track;
  }

  let peakMonthIndex = -1;
  let peakMonthCount = 0;
  let peakMonthByDistIndex = -1;
  let peakMonthDist = 0;
  for (let m = 0; m < 12; m++) {
    if (monthlyDistKm[m] > peakMonthDist) {
      peakMonthDist = monthlyDistKm[m];
      peakMonthByDistIndex = m;
    }
    if (
      monthlyCounts[m] > peakMonthCount
      || (monthlyCounts[m] === peakMonthCount && monthlyCounts[m] > 0 && monthlyDistKm[m] > (peakMonthIndex >= 0 ? monthlyDistKm[peakMonthIndex] : -1))
    ) {
      peakMonthCount = monthlyCounts[m];
      peakMonthIndex = m;
    }
  }
  const peakMonthTieCount = peakMonthCount > 0
    ? monthlyCounts.filter((c) => c === peakMonthCount).length
    : 0;

  let peakSeasonIndex = -1;
  let peakSeasonCount = 0;
  for (let s = 0; s < 4; s++) {
    if (
      seasonCounts[s] > peakSeasonCount
      || (seasonCounts[s] === peakSeasonCount && seasonCounts[s] > 0 && seasonDistKm[s] > (peakSeasonIndex >= 0 ? seasonDistKm[peakSeasonIndex] : -1))
    ) {
      peakSeasonCount = seasonCounts[s];
      peakSeasonIndex = s;
    }
  }

  if (!earliestStart && overnightTrack) earliestStart = overnightTrack;
  if (!latestFinish && overnightTrack) latestFinish = overnightTrack;

  const regions = [...regionMap.values()].sort(
    (a, b) => (b.count - a.count) || ((b.distanceMeters || 0) - (a.distanceMeters || 0)),
  );
  const provinces = new Set(regions.map((r) => r.provinceEn));
  const foreignCountries = new Set();
  for (const tr of tracks) {
    if (!tr.centroid || (chinaProvinceFinder && chinaProvinceFinder(tr.centroid.lon, tr.centroid.lat))) continue;
    const country = worldCountryFinder ? worldCountryFinder(tr.centroid.lon, tr.centroid.lat) : null;
    if (country && country.id !== 'CN' && country.id !== 'TW') {
      foreignCountries.add(country.id);
    }
  }
  const provinceCount = visitedProvinceIds.size > 0
    ? visitedProvinceIds.size + foreignCountries.size
    : Math.max(provinces.size, foreignCountries.size);
  let maxSpanMeters = 0;
  let spanPair = null;
  const geoTracks = tracks.filter(
    (tr) => tr.centroid && Number.isFinite(tr.centroid.lat) && Number.isFinite(tr.centroid.lon),
  );
  // For large collections, pre-filter to directional extremes on the unit sphere (O(N), antimeridian-safe)
  let spanCandidates = geoTracks;
  if (geoTracks.length > 120) {
    const dirs = [];
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          if (dx === 0 && dy === 0 && dz === 0) continue;
          dirs.push([dx, dy, dz]);
        }
      }
    }
    const maxScore = new Float64Array(dirs.length).fill(-Infinity);
    const maxTrack = new Array(dirs.length);
    for (const tr of geoTracks) {
      const latR = (tr.centroid.lat * Math.PI) / 180;
      const lonR = (tr.centroid.lon * Math.PI) / 180;
      const cosLat = Math.cos(latR);
      const x = cosLat * Math.cos(lonR);
      const y = cosLat * Math.sin(lonR);
      const z = Math.sin(latR);
      for (let k = 0; k < dirs.length; k++) {
        const [dx, dy, dz] = dirs[k];
        const s = x * dx + y * dy + z * dz;
        if (s > maxScore[k]) {
          maxScore[k] = s;
          maxTrack[k] = tr;
        }
      }
    }
    spanCandidates = [...new Set(maxTrack.filter(Boolean))];
  }
  for (let i = 0; i < spanCandidates.length; i++) {
    const a = spanCandidates[i];
    for (let j = i + 1; j < spanCandidates.length; j++) {
      const b = spanCandidates[j];
      const d = distanceMeters(a.centroid, b.centroid);
      if (d > maxSpanMeters) {
        maxSpanMeters = d;
        const midLatRad = (((a.centroid.lat + b.centroid.lat) / 2) * Math.PI) / 180;
        let dLon = Math.abs(a.centroid.lon - b.centroid.lon);
        if (dLon > 180) dLon = 360 - dLon;
        const ewSpan = dLon * Math.cos(midLatRad);
        const nsSpan = Math.abs(a.centroid.lat - b.centroid.lat);
        if (ewSpan >= nsSpan) {
          const signedDelta = (((b.centroid.lon - a.centroid.lon) + 540) % 360) - 180;
          const [west, east] = signedDelta >= 0 ? [a, b] : [b, a];
          spanPair = { from: west, to: east, axis: 'ew' };
        } else {
          const [north, south] = a.centroid.lat >= b.centroid.lat ? [a, b] : [b, a];
          spanPair = { from: north, to: south, axis: 'ns' };
        }
      }
    }
  }
  const spanKm = Math.round(maxSpanMeters / 1000);

  // Top 10 distinct peaks by max elevation for the Elevation Range Ruler (TOP 8 + headroom)
  const eleSorted = tracks
    .filter((tr) => Number.isFinite(tr.maxEle))
    .sort((a, b) => (b.maxEle || 0) - (a.maxEle || 0));
  const topElevationTracks = [];
  const seenPeakNames = new Set();
  for (const tr of eleSorted) {
    const key = tr.peak?.key || tr.smartNameZh;
    if (seenPeakNames.has(key)) continue;
    seenPeakNames.add(key);
    topElevationTracks.push(tr);
    if (topElevationTracks.length >= 10) break;
  }
  if (topElevationTracks.length < 10) {
    for (const tr of eleSorted) {
      if (topElevationTracks.includes(tr)) continue;
      topElevationTracks.push(tr);
      if (topElevationTracks.length >= 10) break;
    }
  }

  const isChinaOnly = tracks.length > 0
    && foreignCountries.size === 0
    && (!chinaProvinceFinder || visitedProvinceIds.size > 0)
    && tracks.every((tr) => (
      tr.centroid.lat >= 17.5 && tr.centroid.lat <= 54.5
      && tr.centroid.lon >= 72.5 && tr.centroid.lon <= 136.0
    ));

  const chronologicalTracks = tracks.slice().sort((a, b) => {
    const ta = a.startTime instanceof Date ? a.startTime.getTime() : 0;
    const tb = b.startTime instanceof Date ? b.startTime.getTime() : 0;
    return ta - tb;
  });

  // High-confidence recognized mountain/trail names ranked by 5D route prestige weight
  const CONFIDENT_SOURCES = new Set(['custom', 'title', 'cloud', 'peak']);
  const homeLat = tracks.length > 0 ? medianOf(tracks.map((tr) => tr.centroid.lat)) : 0;
  let homeLon = 0;
  if (tracks.length > 0) {
    let sinSum = 0;
    let cosSum = 0;
    for (const tr of tracks) {
      const rad = (tr.centroid.lon * Math.PI) / 180;
      sinSum += Math.sin(rad);
      cosSum += Math.cos(rad);
    }
    homeLon = (Math.abs(sinSum) < 1e-9 && Math.abs(cosSum) < 1e-9)
      ? medianOf(tracks.map((tr) => tr.centroid.lon))
      : (Math.atan2(sinSum, cosSum) * 180) / Math.PI;
  }
  const honorTrackIds = new Set([
    hardestTrack?.id,
    highestPeakTrack?.id,
    biggestSingleDayAscent?.track?.id,
    longestTrip?.primaryTrack?.id,
  ].filter(Boolean));
  const multiDayTrackIds = new Set();
  for (const trip of trips) {
    if (!trip.isMultiDay) continue;
    for (const tr of trip.tracks || []) multiDayTrackIds.add(tr.id);
  }

  /** @type {Map<string, { coreZh: string, en: string, bestItra: number, sumItra: number, maxEle: number, days: Set<string>, hasMultiDay: boolean, honorHits: number, maxHomeKm: number, trackCount: number }>} */
  const routeGroups = new Map();
  for (const tr of chronologicalTracks) {
    if (!CONFIDENT_SOURCES.has(tr.nameSource)) continue;
    const coreZh = extractCoreMountainName(tr.smartNameZh);
    if (!coreZh || coreZh.length < 2) continue;
    let grp = routeGroups.get(coreZh);
    if (!grp) {
      grp = {
        coreZh,
        en: tr.smartNameEn || coreZh,
        bestItra: 0,
        sumItra: 0,
        maxEle: 0,
        days: new Set(),
        hasMultiDay: false,
        honorHits: 0,
        maxHomeKm: 0,
        trackCount: 0,
      };
      routeGroups.set(coreZh, grp);
    }
    const itra = Number(tr.itraKm) || ((tr.distanceMeters || 0) / 1000 + (tr.ascent || 0) / 100);
    if (itra > grp.bestItra) grp.bestItra = itra;
    grp.sumItra += itra;
    if ((tr.maxEle || 0) > grp.maxEle) grp.maxEle = tr.maxEle || 0;
    const dKeys = Array.isArray(tr.activeDays) && tr.activeDays.length ? tr.activeDays : (tr.dayKey ? [tr.dayKey] : []);
    for (const dk of dKeys) grp.days.add(dk);
    if (tr.isMultiDay || multiDayTrackIds.has(tr.id)) grp.hasMultiDay = true;
    if (honorTrackIds.has(tr.id)) grp.honorHits += 1;
    const homeKm = distanceMeters(tr.centroid, { lat: homeLat, lon: homeLon }) / 1000;
    if (homeKm > grp.maxHomeKm) grp.maxHomeKm = homeKm;
    grp.trackCount += 1;
  }

  const rankedHighlights = [...routeGroups.values()]
    .map((g) => {
      const intensityScore = g.bestItra + Math.min(25, Math.max(0, g.sumItra - g.bestItra) * 0.25);
      const altBonus = g.maxEle >= 4000 ? 35 : (g.maxEle >= 3000 ? 20 : (g.maxEle >= 1500 ? 8 : 0));
      const honorBonus = g.honorHits > 0 ? Math.min(35, 25 + (g.honorHits - 1) * 10) : 0;
      const multiDays = Math.max(g.days.size, g.trackCount);
      const repeatBonus = Math.min(25, Math.max(0, multiDays - 1) * 10 + (g.hasMultiDay ? 8 : 0));
      const expeditionBonus = g.maxHomeKm >= 250 ? 8 : 0;
      return { ...g, weight: intensityScore + altBonus + honorBonus + repeatBonus + expeditionBonus };
    })
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 10);

  const highlightPeakNames = rankedHighlights.map((g) => g.coreZh);
  const highlightPeakNamesEn = rankedHighlights.map((g) => g.en);

  let bigClimbDaysCount = 0;
  for (const agg of dailyAggregate.values()) {
    if ((agg.ascent || 0) >= 1500) bigClimbDaysCount += 1;
  }
  for (const tr of tracks) {
    if ((!Array.isArray(tr.dayBreakdown) || tr.dayBreakdown.length === 0) && (tr.ascent || 0) >= 1500) {
      bigClimbDaysCount += 1;
    }
  }

  const hrStats = (() => {
    if (hrTrackCount === 0) {
      return {
        hasHr: false,
        trackCount: 0,
        avgHr: null,
        maxHr: null,
        maxHrTrack: null,
        maxHrMoment: null,
        refMaxHr: null,
        totalDurationSeconds: 0,
        totalBeats: 0,
        zones: [],
        highIntensitySeconds: 0,
        highIntensityPct: 0,
        topTracks: [],
        slopeHr: { uphillAvg: null, flatAvg: null, downhillAvg: null, uphillDelta: null },
      };
    }

    const refMaxHr = Math.max(maxHr, 150);
    const z2Min = Math.round(refMaxHr * 0.60);
    const z3Min = Math.round(refMaxHr * 0.70);
    const z4Min = Math.round(refMaxHr * 0.80);
    const z5Min = Math.round(refMaxHr * 0.90);

    const zoneDefs = [
      { id: 'Z1', minBpm: null, maxBpm: z2Min - 1 },
      { id: 'Z2', minBpm: z2Min, maxBpm: z3Min - 1 },
      { id: 'Z3', minBpm: z3Min, maxBpm: z4Min - 1 },
      { id: 'Z4', minBpm: z4Min, maxBpm: z5Min - 1 },
      { id: 'Z5', minBpm: z5Min, maxBpm: null },
    ];
    const zoneIndexOf = (bpm) => {
      if (bpm < z2Min) return 0;
      if (bpm < z3Min) return 1;
      if (bpm < z4Min) return 2;
      if (bpm < z5Min) return 3;
      return 4;
    };

    const zoneSeconds = [0, 0, 0, 0, 0];
    const zoneWeights = [0, 0, 0, 0, 0];
    const hasAnyTimed = hrTotalDurationSeconds > 0;

    for (const tr of hrTracks) {
      const hd = tr.hrDetail;
      if (!hd?.bins) continue;
      const useTimed = hasAnyTimed ? hd.isTimed : true;
      for (const [bpmStr, rawWeight] of Object.entries(hd.bins)) {
        const bpm = Number(bpmStr);
        const w = Number(rawWeight);
        if (!Number.isFinite(bpm) || !Number.isFinite(w) || w <= 0) continue;
        const zi = zoneIndexOf(bpm);
        if (hd.isTimed) zoneSeconds[zi] += w;
        if (useTimed) zoneWeights[zi] += w;
      }
    }

    const totalWeight = zoneWeights.reduce((a, b) => a + b, 0);
    /** @type {number[]} */
    const rawPcts = totalWeight > 0 ? zoneWeights.map((w) => (w / totalWeight) * 100) : [0, 0, 0, 0, 0];
    const floorPcts = rawPcts.map((p) => Math.floor(p));
    const remainder = totalWeight > 0 ? Math.max(0, 100 - floorPcts.reduce((a, b) => a + b, 0)) : 0;
    const orderByFrac = rawPcts
      .map((p, idx) => ({ idx, frac: p - floorPcts[idx], w: zoneWeights[idx] }))
      .sort((a, b) => (b.frac - a.frac) || (b.w - a.w));
    for (let k = 0; k < remainder && k < orderByFrac.length; k++) {
      if (orderByFrac[k].w > 0) floorPcts[orderByFrac[k].idx] += 1;
    }

    const zones = zoneDefs.map((def, idx) => ({
      ...def,
      seconds: Math.round(zoneSeconds[idx]),
      pct: floorPcts[idx],
    }));
    const highIntensitySeconds = zones[3].seconds + zones[4].seconds;
    const highIntensityPct = zones[3].pct + zones[4].pct;

    const topTracks = hrTracks
      .map((tr) => {
        const hd = tr.hrDetail;
        let trTotalW = 0;
        let trHighW = 0;
        if (hd?.bins) {
          for (const [bpmStr, rawWeight] of Object.entries(hd.bins)) {
            const bpm = Number(bpmStr);
            const w = Number(rawWeight);
            if (!Number.isFinite(bpm) || !Number.isFinite(w) || w <= 0) continue;
            trTotalW += w;
            if (bpm >= z4Min) trHighW += w;
          }
        }
        const highIntensityPct = trTotalW > 0 ? Math.round((trHighW / trTotalW) * 100) : 0;
        const highIntensityMinutes = hd?.isTimed ? trHighW / 60 : 0;
        // Composite cardiovascular load score: rewards sustained Z4+ time & high avg HR over brief single-second spikes
        const loadScore = hd?.isTimed
          ? highIntensityMinutes * 1.8 + Math.max(0, (tr.avgHr || 0) - 95) * 1.2 + highIntensityPct * 0.8 + Math.max(0, (tr.maxHr || 0) - 140) * 0.25
          : Math.max(0, (tr.avgHr || 0) - 95) * 1.5 + highIntensityPct * 1.0 + Math.max(0, (tr.maxHr || 0) - 140) * 0.35;
        return {
          track: tr,
          avgHr: tr.avgHr,
          maxHr: tr.maxHr,
          highIntensityPct,
          highIntensitySeconds: Math.round(hd?.isTimed ? trHighW : 0),
          loadScore,
          isPeak: tr === maxHrTrack,
        };
      })
      .sort((a, b) => (b.loadScore - a.loadScore) || (b.avgHr - a.avgHr) || (b.maxHr - a.maxHr))
      .slice(0, 5);

    const uphillAvg = aggSlopeHr.upW > 0 ? Math.round(aggSlopeHr.upSum / aggSlopeHr.upW) : null;
    const flatAvg = aggSlopeHr.flatW > 0 ? Math.round(aggSlopeHr.flatSum / aggSlopeHr.flatW) : null;
    const downhillAvg = aggSlopeHr.downW > 0 ? Math.round(aggSlopeHr.downSum / aggSlopeHr.downW) : null;
    const uphillDelta = uphillAvg !== null && downhillAvg !== null ? uphillAvg - downhillAvg : null;

    return {
      hasHr: true,
      trackCount: hrTrackCount,
      avgHr: hrWeightedDur > 0 ? Math.round(hrWeightedSum / hrWeightedDur) : Math.round(hrAvgSum / hrTrackCount),
      maxHr: maxHr > 0 ? maxHr : null,
      maxHrTrack,
      maxHrMoment: maxHrTrack?.hrDetail?.peakMoment || null,
      refMaxHr,
      totalDurationSeconds: Math.round(hrTotalDurationSeconds),
      totalBeats: Math.round(hrTotalBeats),
      zones,
      highIntensitySeconds,
      highIntensityPct,
      topTracks,
      slopeHr: { uphillAvg, flatAvg, downhillAvg, uphillDelta },
    };
  })();

  const stats = {
    activeYear,
    availableYears,
    dominantYear: availableYears[0] || null,
    tracks,
    chronologicalTracks,
    topElevationTracks,
    highlightPeakNames,
    highlightPeakNamesEn,
    isChinaOnly,
    trackCount: tracks.length,
    tripCount,
    totalMountainDays,
    bigClimbDaysCount,
    trips,
    multiDayCount,
    totalDistanceMeters,
    totalAscent: Math.round(totalAscent),
    totalDescent: Math.round(totalDescent),
    everestRatio: totalAscent / EVEREST_METERS,
    totalMovingSeconds,
    highestPeakTrack,
    longestTrack,
    longestTrip,
    longestSingleDay,
    biggestSingleDayAscent,
    biggestAscentTrack,
    excludedTracks,
    otherYearTracks,
    undatedExcludedTracks,
    totalExtractedCount: valid.length,
    vehicleTrimmedTracks,
    hardestTrack,
    monthlyCounts,
    monthlyDistKm,
    peakMonthIndex,
    peakMonthCount,
    peakMonthTieCount,
    peakMonthByDistIndex,
    seasonCounts,
    seasonDistKm,
    peakSeasonIndex,
    regions,
    provinceCount,
    foreignCountryCount: foreignCountries.size,
    visitedProvinceIds: [...visitedProvinceIds],
    spanKm,
    spanPair,
    extremes: { northTrack, southTrack, eastTrack, westTrack },
    solarStats: {
      hasTimes: earliestStart !== null || overnightTrack !== null,
      dawnStartCount,
      nightFinishCount,
      earliestStart,
      latestFinish,
      overnightCount,
      overnightTrack,
      hourHistogram,
    },
    hrStats,
  };

  return {
    ...stats,
    persona: resolvePersona(stats),
  };
}
