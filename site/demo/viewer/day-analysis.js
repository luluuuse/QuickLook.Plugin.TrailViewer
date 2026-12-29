import { distanceMeters, isInChinaMainland } from './geo.js?v=84f55edf';
import { summariseRange } from './climb-analysis.js?v=84f55edf';
import { classifyWaypoint } from './waypoint-insights.js?v=84f55edf';

const MIN_TIMED_JOURNEY_METERS = 2000;
const MIN_TIMED_SPAN_MS = 14 * 3600 * 1000;
const MIN_CAMP_PAUSE_MS = 3 * 3600 * 1000;
const LONG_REST_MS = 5 * 3600 * 1000;
const MIN_UNTIMED_JOURNEY_METERS = 12000;
const MAX_WAYPOINT_OFF_TRACK_METERS = 400;
const MAX_DAYS = 15;

const CAMP_NAME_POSITIVE = /(?:^|[\s_\-([])(?:c\s*\d+|camp\s*\d*|d\s*\d+|day\s*\d+|第\s*[一二三四五六七八九十\d]+\s*天)|营地|扎营|宿营|露营点|山屋|客栈|bivouac|campsite|campground|refuge|hut/i;
const CAMP_NAME_PRIORITY = /(?:^|[\s_\-([])(?:c\s*\d+|camp\s*\d+|d\s*\d+|day\s*\d+|第\s*[一二三四五六七八九十\d]+\s*天)|[一二三四五六七八九十\d]+号营地/i;
const CAMP_NEGATIVE = /禁止扎营|不可露营|无营地|废弃营地|no\s*camp|camping\s*prohibited/i;

/**
 * @param {number} lon
 * @param {number | null} [lat]
 */
function localDayOffsetMs(lon, lat = null) {
  if (typeof lat === 'number' && Number.isFinite(lat) && Number.isFinite(lon) && isInChinaMainland(lat, lon)) {
    return 8 * 3600000;
  }
  return Number.isFinite(lon) ? Math.round(lon * 4 * 60000) : 0;
}

/**
 * @param {number} lon
 * @param {number} ms
 * @param {number | null} [lat]
 */
function localSolarDayKey(lon, ms, lat = null) {
  const offsetMs = localDayOffsetMs(lon, lat);
  const d = new Date(ms + offsetMs);
  return `${d.getUTCFullYear()}-${d.getUTCMonth() + 1}-${d.getUTCDate()}`;
}

/**
 * @param {number} lon
 * @param {number} ms
 * @param {number | null} [lat]
 */
function localSolarDateLabel(lon, ms, lat = null) {
  const offsetMs = localDayOffsetMs(lon, lat);
  const d = new Date(ms + offsetMs);
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${mm}-${dd}`;
}

function projectWaypointAlong(waypoint, points) {
  if (!waypoint || !Number.isFinite(waypoint.lat) || !Number.isFinite(waypoint.lon)) return null;
  let bestDist = Infinity;
  let bestAlong = 0;
  // Stride coarse scan first for huge tracks, then refine around the minimum
  const stride = points.length > 4000 ? Math.max(1, Math.floor(points.length / 2000)) : 1;
  let bestIdx = 0;
  for (let i = 0; i < points.length; i += stride) {
    const pt = points[i];
    const d = distanceMeters(waypoint, pt);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
      bestAlong = pt.along;
    }
  }
  if (stride > 1) {
    const lo = Math.max(0, bestIdx - stride * 2);
    const hi = Math.min(points.length - 1, bestIdx + stride * 2);
    for (let i = lo; i <= hi; i += 1) {
      const pt = points[i];
      const d = distanceMeters(waypoint, pt);
      if (d < bestDist) {
        bestDist = d;
        bestAlong = pt.along;
      }
    }
  }
  return { distMeters: bestDist, along: bestAlong };
}

function isCampWaypoint(wpt) {
  if (!wpt) return false;
  const name = String(wpt.name || '').trim();
  const desc = String(wpt.description || '').trim();
  const combined = `${name} ${desc}`;
  if (CAMP_NEGATIVE.test(combined)) return false;
  if (CAMP_NAME_POSITIVE.test(name)) return true;
  const insight = classifyWaypoint(wpt);
  return Boolean(insight?.categories?.some((category) => category.key === 'camp' && category.confidence === 'high'));
}

function nearestCampName(alongMeters, projectedCamps, maxGapMeters = 600) {
  let best = null;
  let bestDelta = maxGapMeters;
  for (const item of projectedCamps) {
    const delta = Math.abs(item.along - alongMeters);
    if (delta <= bestDelta) {
      bestDelta = delta;
      best = item.name;
    }
  }
  return best;
}

function detectTimedCampBoundaries(points, totalDistanceMeters) {
  /** @type {Array<{ lat: number, lon: number, along: number, ms: number }>} */
  const timed = [];
  for (let i = 0; i < points.length; i += 1) {
    const pt = points[i];
    if (!pt || !(pt.time instanceof Date) || !Number.isFinite(pt.time.getTime())) continue;
    if (!Number.isFinite(pt.along)) continue;
    timed.push({ lat: pt.lat, lon: pt.lon, along: pt.along, ms: pt.time.getTime() });
  }
  if (timed.length < 2) return [];
  const totalSpanMs = timed[timed.length - 1].ms - timed[0].ms;
  if (totalSpanMs < MIN_TIMED_SPAN_MS) return [];

  const minEdge = Math.max(500, totalDistanceMeters * 0.03);
  const minDayGap = Math.max(1000, totalDistanceMeters * 0.04);

  /** @type {Array<{ along: number, beforeMs: number, afterMs: number }>} */
  const rawCuts = [];

  // 1a. Explicit multi-hour pauses or recording gaps crossing a solar day (or >= 5h stationary rest)
  for (let i = 1; i < timed.length; i += 1) {
    const a = timed[i - 1];
    const b = timed[i];
    const dt = b.ms - a.ms;
    if (dt < MIN_CAMP_PAUSE_MS) continue;
    const da = Math.max(0, b.along - a.along);
    const speedMps = da / (dt / 1000);
    const crossesSolarDay = localSolarDayKey(a.lon, a.ms, a.lat) !== localSolarDayKey(b.lon, b.ms, b.lat);
    const isStationaryLongRest = dt >= LONG_REST_MS && speedMps < 0.35;
    if (!crossesSolarDay && !isStationaryLongRest) continue;
    rawCuts.push({ along: (a.along + b.along) * 0.5, beforeMs: a.ms, afterMs: b.ms });
  }

  // 1b. Continuous-recording camp window fallback: GPS left running at camp overnight (>= 3h within 400m crossing solar day)
  if (rawCuts.length === 0 && totalSpanMs >= 20 * 3600 * 1000) {
    let left = 0;
    let lastCutMs = -Infinity;
    for (let right = 1; right < timed.length; right += 1) {
      while (left < right && timed[right].along - timed[left].along > 400) left += 1;
      const dt = timed[right].ms - timed[left].ms;
      if (dt >= MIN_CAMP_PAUSE_MS && timed[right].ms - lastCutMs >= 8 * 3600 * 1000) {
        const crosses = localSolarDayKey(timed[left].lon, timed[left].ms, timed[left].lat)
          !== localSolarDayKey(timed[right].lon, timed[right].ms, timed[right].lat);
        if (crosses) {
          rawCuts.push({ along: timed[right].along, beforeMs: timed[left].ms, afterMs: timed[right].ms });
          lastCutMs = timed[right].ms;
        }
      }
    }
  }

  // Deduplicate and enforce edge/minimum day spacing
  const cuts = [];
  for (const cut of rawCuts) {
    if (cut.along < minEdge || totalDistanceMeters - cut.along < minEdge) continue;
    if (cuts.length > 0 && cut.along - cuts[cuts.length - 1].along < minDayGap) continue;
    cuts.push(cut);
  }
  return cuts.slice(0, MAX_DAYS - 1);
}

function detectCampWaypointBoundaries(projectedCamps, totalDistanceMeters) {
  if (totalDistanceMeters < MIN_UNTIMED_JOURNEY_METERS || projectedCamps.length === 0) return [];
  const minEdge = Math.max(1500, totalDistanceMeters * 0.08);
  const clusterGap = Math.max(2500, totalDistanceMeters * 0.08);

  const valid = projectedCamps
    .filter((c) => c.along >= minEdge && totalDistanceMeters - c.along >= minEdge)
    .sort((a, b) => a.along - b.along);

  /** @type {Array<{ along: number, name: string, priority: boolean }>} */
  const clustered = [];
  for (const item of valid) {
    const prev = clustered[clustered.length - 1];
    if (prev && item.along - prev.along < clusterGap) {
      if (item.priority && !prev.priority) clustered[clustered.length - 1] = item;
    } else {
      clustered.push(item);
    }
  }
  return clustered.slice(0, MAX_DAYS - 1);
}

/**
 * Intelligently detects multi-day backpacking stages (Day 1, Day 2, ...) for long routes.
 * Tier 1: Camp-priority timestamp breaks (>=3h overnight pause/gap; continuous midnight hiking stays one day).
 * Tier 2: Camp waypoints along untimed long routes (>=12 km).
 * Tier 3: Returns null instead of fabricating fake days when neither signal exists.
 *
 * @param {Array<{ lat: number, lon: number, along: number, time?: Date }>} points
 * @param {Array<{ along: number, ele: number }>} samples
 * @param {number} totalDistanceMeters
 * @param {Array<{ lat: number, lon: number, name?: string, description?: string, icon?: string }>} [waypoints]
 * @param {{ segments?: Array<Array<{ along: number, ele: number }>> | null }} [options]
 */
export function detectJourneyDays(points, samples, totalDistanceMeters, waypoints = [], { segments = null } = {}) {
  if (!Array.isArray(points) || points.length < 2 || !(totalDistanceMeters >= MIN_TIMED_JOURNEY_METERS)) {
    return null;
  }

  // Project candidate camp waypoints once (used both for naming camp ends and Tier 2 untimed splitting)
  /** @type {Array<{ along: number, name: string, priority: boolean }>} */
  const projectedCamps = [];
  if (Array.isArray(waypoints) && waypoints.length > 0) {
    for (const wpt of waypoints) {
      if (!isCampWaypoint(wpt)) continue;
      const proj = projectWaypointAlong(wpt, points);
      if (!proj || proj.distMeters > MAX_WAYPOINT_OFF_TRACK_METERS) continue;
      const name = String(wpt.name || '').trim();
      projectedCamps.push({
        along: proj.along,
        name,
        priority: CAMP_NAME_PRIORITY.test(name),
      });
    }
  }

  const timedPointCount = points.reduce((acc, pt) => (
    pt && pt.time instanceof Date && Number.isFinite(pt.time.getTime()) ? acc + 1 : acc
  ), 0);
  const hasTimestamps = timedPointCount >= 2;
  const timedCuts = hasTimestamps ? detectTimedCampBoundaries(points, totalDistanceMeters) : [];
  /** @type {'camp-stop' | 'camp-waypoint' | null} */
  let source = null;
  /** @type {Array<{ along: number, campName: string | null, beforeMs: number | null, afterMs: number | null }>} */
  let boundaries = [];

  if (timedCuts.length > 0) {
    source = 'camp-stop';
    boundaries = timedCuts.map((c) => ({
      along: c.along,
      campName: nearestCampName(c.along, projectedCamps),
      beforeMs: c.beforeMs,
      afterMs: c.afterMs,
    }));
  } else if (!hasTimestamps) {
    // Tier 2 camp-waypoint splitting applies ONLY to untimed planning routes;
    // timed single-day hikes passing roadside inns/camps must never be fabricated into multi-day trips.
    const campCuts = detectCampWaypointBoundaries(projectedCamps, totalDistanceMeters);
    if (campCuts.length > 0) {
      source = 'camp-waypoint';
      boundaries = campCuts.map((c) => ({
        along: c.along,
        campName: c.name || null,
        beforeMs: null,
        afterMs: null,
      }));
    }
  }

  if (!source || boundaries.length === 0) return null;

  const edges = [0, ...boundaries.map((b) => b.along), totalDistanceMeters];
  const days = [];
  for (let i = 0; i < edges.length - 1; i += 1) {
    const fromMeters = edges[i];
    const toMeters = edges[i + 1];
    const distanceMetersDay = Math.max(0, toMeters - fromMeters);
    const prevBoundary = i > 0 ? boundaries[i - 1] : null;
    const nextBoundary = i < boundaries.length ? boundaries[i] : null;

    // Reuse the exact same range summary calculation used when clicking a day so hover & click always match.
    const rangeStats = summariseRange(points, samples, fromMeters, toMeters, { segments });
    const ascentMeters = rangeStats?.ascent ?? 0;
    const descentMeters = rangeStats?.descent ?? 0;
    const durationSeconds = rangeStats?.durationSeconds ?? null;

    // Pick the first timed point strictly belonging to this day (after previous overnight pause if present)
    let startPt = null;
    for (let pi = 0; pi < points.length; pi += 1) {
      const pt = points[pi];
      if (pt.along < fromMeters - 1e-6) continue;
      if (pt.along > toMeters + 1e-6) break;
      if (!(pt.time instanceof Date) || !Number.isFinite(pt.time.getTime())) continue;
      const ms = pt.time.getTime();
      if (prevBoundary?.afterMs !== null && prevBoundary?.afterMs !== undefined && ms < prevBoundary.afterMs) {
        continue;
      }
      if (nextBoundary?.beforeMs !== null && nextBoundary?.beforeMs !== undefined && ms > nextBoundary.beforeMs) {
        break;
      }
      startPt = pt;
      break;
    }
    const dateLabel = startPt && startPt.time
      ? localSolarDateLabel(startPt.lon, startPt.time.getTime(), startPt.lat)
      : null;

    days.push({
      index: i + 1,
      fromMeters,
      toMeters,
      fromRatio: Math.max(0, Math.min(1, fromMeters / totalDistanceMeters)),
      toRatio: Math.max(0, Math.min(1, toMeters / totalDistanceMeters)),
      distanceMeters: distanceMetersDay,
      ascentMeters,
      descentMeters,
      durationSeconds,
      dateLabel,
      endCampName: nextBoundary?.campName || null,
      boundaryMeters: nextBoundary ? nextBoundary.along : null,
      boundaryRatio: nextBoundary ? Math.max(0, Math.min(1, nextBoundary.along / totalDistanceMeters)) : null,
    });
  }

  return {
    source,
    count: days.length,
    days,
  };
}
