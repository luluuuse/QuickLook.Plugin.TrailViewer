// Pure data-mining engine for the Annual Trail Recap (Phase 1 offline MVP).
// Zero DOM access; deterministic and unit-testable.

import { distanceMeters, estimateTimezoneHours } from './geo.js';
import { computeSunTimes } from './sun-times.js';
import { findChinaProvince } from './recap-china-map.js';
import {
  extractCoreMountainName,
  extractDescPeakHint,
  extractWaypointPeakHint,
  lookupOfflinePeak,
  lookupOfflineRegion,
  resolveSmartTrackMeta,
} from './recap-regions.js';

export const RECAP_MIN_OVERLAY_TRACKS = 7;
const EVEREST_METERS = 8848.86;
const MAX_POLYLINE_POINTS = 180;
const MAX_PROFILE_SAMPLES = 150;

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

/**
 * Extract normalized metrics and compact vector shapes from a single parsed track entry.
 * @param {{ id?: string, name?: string, parsed: any, summary?: any, ascent?: number | null, isPrimary?: boolean }} item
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
  let distTotal = 0;
  let ascent = 0;
  let descent = 0;
  let maxEle = -Infinity;
  let minEle = Infinity;
  /** @type {{ lat: number, lon: number } | null} */
  let peakPoint = null;
  let maxGrade = 0;
  let movingSeconds = 0;
  let hrSum = 0;
  let hrCount = 0;
  let maxHr = 0;
  let latSum = 0;
  let lonSum = 0;
  let startTime = null;
  let endTime = null;

  /** @type {{ dist: number, ele: number, grade: number }[]} */
  const rawEleSamples = [];
  /** @type {{ lat: number, lon: number, ele: number | null, dist: number }[]} */
  const rawRoutePts = [];
  const eleGainDeadband = 2.0;

  for (const seg of rawSegments) {
    let prev = null;
    let smoothEle = null;
    for (const pt of seg) {
      if (!pt || !Number.isFinite(pt.lat) || !Number.isFinite(pt.lon)) continue;
      allPoints.push(pt);
      latSum += pt.lat;
      lonSum += pt.lon;

      const tVal = pt.time instanceof Date && Number.isFinite(pt.time.getTime()) ? pt.time : null;
      if (tVal) {
        if (!startTime || tVal < startTime) startTime = tVal;
        if (!endTime || tVal > endTime) endTime = tVal;
      }

      if (Number.isFinite(pt.hr) && pt.hr > 35 && pt.hr < 235) {
        hrSum += pt.hr;
        hrCount += 1;
        if (pt.hr > maxHr) maxHr = pt.hr;
      }

      const ele = Number.isFinite(pt.ele) ? pt.ele : null;
      if (ele !== null) {
        if (ele > maxEle) {
          maxEle = ele;
          peakPoint = { lat: pt.lat, lon: pt.lon };
        }
        if (ele < minEle) minEle = ele;
      }

      if (prev) {
        const d = distanceMeters(prev, pt);
        if (d > 0 && d < 2500) {
          distTotal += d;
          if (tVal && prev.time instanceof Date && Number.isFinite(prev.time.getTime())) {
            const dt = (tVal.getTime() - prev.time.getTime()) / 1000;
            if (dt > 0 && dt <= 600) {
              const speedMs = d / dt;
              if (speedMs >= 0.2 && speedMs <= 25) movingSeconds += dt;
            }
          }
          if (ele !== null) {
            if (smoothEle === null) {
              smoothEle = ele;
            } else {
              const delta = ele - smoothEle;
              if (Math.abs(delta) >= eleGainDeadband && Math.abs(delta) <= 220) {
                if (delta > 0) ascent += delta;
                else descent += -delta;
                smoothEle = ele;
              }
            }
          }
        }
      } else if (ele !== null) {
        smoothEle = ele;
      }

      if (ele !== null) {
        rawEleSamples.push({ dist: distTotal, ele, grade: 0 });
      }
      rawRoutePts.push({ lat: pt.lat, lon: pt.lon, ele, dist: distTotal });
      prev = pt;
    }
  }

  if (allPoints.length < 2) return null;

  // Prefer summary distance if available and sane
  const summaryDist = Number(item?.summary?.distanceMeters);
  const finalDist = Number.isFinite(summaryDist) && summaryDist > 0 ? summaryDist : distTotal;
  const finalAscent = Number.isFinite(item?.ascent) && item.ascent >= 0
    ? Number(item.ascent)
    : Math.round(ascent);

  const centroid = {
    lat: latSum / allPoints.length,
    lon: lonSum / allPoints.length,
  };
  const tzHours = estimateTimezoneHours(centroid.lat, centroid.lon);

  const summaryStart = item?.summary?.start instanceof Date && Number.isFinite(item.summary.start.getTime())
    ? item.summary.start
    : startTime;
  const summaryEnd = item?.summary?.end instanceof Date && Number.isFinite(item.summary.end.getTime())
    ? item.summary.end
    : endTime;

  const startParts = summaryStart ? toLocalParts(summaryStart, tzHours) : null;
  const endParts = summaryEnd ? toLocalParts(summaryEnd, tzHours) : null;

  // Compute solar context for start/end
  let preDawnMinutes = 0;
  let afterDuskMinutes = 0;
  let isDawnHike = false;
  let isNightFinish = false;

  if (summaryStart && startParts) {
    const sun = computeSunTimes(centroid.lat, centroid.lon, summaryStart);
    if (sun.sunrise instanceof Date) {
      const diffMin = Math.round((sun.sunrise.getTime() - summaryStart.getTime()) / 60000);
      if (diffMin >= 15 && diffMin <= 360) {
        preDawnMinutes = diffMin;
        isDawnHike = true;
      }
    }
  }
  if (summaryEnd && endParts) {
    const sunEnd = computeSunTimes(centroid.lat, centroid.lon, summaryEnd);
    if (sunEnd.sunset instanceof Date) {
      const diffMin = Math.round((summaryEnd.getTime() - sunEnd.sunset.getTime()) / 60000);
      if (diffMin >= 15 && diffMin <= 360) {
        afterDuskMinutes = diffMin;
        isNightFinish = true;
      }
    }
  }

  // Compute sustained max grade over a rolling distance window (handles 1Hz dense GPS)
  if (rawEleSamples.length >= 2) {
    const totalEleDist = rawEleSamples[rawEleSamples.length - 1].dist - rawEleSamples[0].dist;
    const gradeWindowM = totalEleDist >= 120 ? 80 : 25;
    let left = 0;
    for (let right = 1; right < rawEleSamples.length; right++) {
      while (left + 1 < right && rawEleSamples[right].dist - rawEleSamples[left + 1].dist >= gradeWindowM) {
        left++;
      }
      const dd = rawEleSamples[right].dist - rawEleSamples[left].dist;
      if (dd >= gradeWindowM * 0.8) {
        const g = Math.abs((rawEleSamples[right].ele - rawEleSamples[left].ele) / dd);
        if (g < 0.75 && g > maxGrade) maxGrade = g;
      }
    }
  }

  // Compute elevation profile samples with smoothed grade (5-point centered window)
  const sampledEle = downsampleUniform(rawEleSamples, MAX_PROFILE_SAMPLES);
  for (let i = 0; i < sampledEle.length; i++) {
    const lo = Math.max(0, i - 2);
    const hi = Math.min(sampledEle.length - 1, i + 2);
    const dd = sampledEle[hi].dist - sampledEle[lo].dist;
    const de = sampledEle[hi].ele - sampledEle[lo].ele;
    sampledEle[i].grade = dd > 10 ? Math.max(-0.5, Math.min(0.5, de / dd)) : 0;
  }

  const sampledRoute = downsampleUniform(rawRoutePts, MAX_POLYLINE_POINTS);
  const polyline = sampledRoute.map((p, idx) => {
    const lo = Math.max(0, idx - 2);
    const hi = Math.min(sampledRoute.length - 1, idx + 2);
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

  // Accurate per-local-day breakdown across ALL timed points (filters midnight tail noise < 500m & < 10min)
  /** @type {Map<string, { dayKey: string, distanceMeters: number, firstMs: number, lastMs: number }>} */
  const dayBuckets = new Map();
  let prevTimedPt = null;
  for (const p of allPoints) {
    if (p.time instanceof Date && Number.isFinite(p.time.getTime())) {
      const ms = p.time.getTime();
      const dk = toLocalParts(p.time, tzHours).dayKey;
      let bucket = dayBuckets.get(dk);
      if (!bucket) {
        bucket = { dayKey: dk, distanceMeters: 0, firstMs: ms, lastMs: ms };
        dayBuckets.set(dk, bucket);
      } else {
        if (ms < bucket.firstMs) bucket.firstMs = ms;
        if (ms > bucket.lastMs) bucket.lastMs = ms;
      }
      if (prevTimedPt) {
        const segD = distanceMeters(prevTimedPt, p);
        if (segD > 0 && segD < 2500) {
          bucket.distanceMeters += segD;
        }
      }
      prevTimedPt = p;
    }
  }

  let dayList = [...dayBuckets.values()].sort((a, b) => a.dayKey.localeCompare(b.dayKey));
  if (dayList.length >= 2) {
    const filtered = dayList.filter((b) => b.distanceMeters >= 500 || (b.lastMs - b.firstMs) >= 600000);
    if (filtered.length >= 1) dayList = filtered;
  }
  const activeDays = dayList.map((b) => b.dayKey);
  const daySpan = Math.max(1, activeDays.length);
  const isMultiDay = daySpan >= 2;
  let maxSingleDayDistMeters = finalDist;
  let maxSingleDayKey = startParts ? startParts.dayKey : null;
  if (dayList.length >= 2) {
    const rawBucketTotal = dayList.reduce((acc, b) => acc + b.distanceMeters, 0);
    const scaleRatio = rawBucketTotal > 100 ? finalDist / rawBucketTotal : 1;
    let bestDay = dayList[0];
    for (const b of dayList) {
      if (b.distanceMeters > bestDay.distanceMeters) bestDay = b;
    }
    maxSingleDayDistMeters = Math.round(bestDay.distanceMeters * scaleRatio);
    maxSingleDayKey = bestDay.dayKey;
  }

  const cleanName = String(item?.name || parsed.name || `Track ${index + 1}`)
    .replace(/\.(gpx|kml|kmz|fit|tcx|geojson)$/i, '')
    .replace(/\s*-\s*\d{10,}$/, '')
    .trim();

  const region = lookupOfflineRegion(centroid.lat, centroid.lon);
  const effectivePeakPoint = peakPoint || centroid;
  const peak = lookupOfflinePeak(effectivePeakPoint.lat, effectivePeakPoint.lon)
    || lookupOfflinePeak(centroid.lat, centroid.lon);
  const resolvedMaxEle = Number.isFinite(maxEle) ? Math.round(maxEle) : null;
  const startEndDist = distanceMeters(allPoints[0], allPoints[allPoints.length - 1]);
  const isLoop = finalDist >= 1000 && startEndDist <= Math.max(400, finalDist * 0.12);
  const waypointHint = extractWaypointPeakHint(parsed.waypoints || [], effectivePeakPoint);
  const descHint = extractDescPeakHint(
    parsed.description || parsed.tracks?.[0]?.desc || parsed.tracks?.[0]?.cmt || '',
  );
  const extraMeta = { isLoop, ascent: finalAscent, distanceMeters: finalDist, descHint };
  const zhMeta = resolveSmartTrackMeta(cleanName, peak, region, resolvedMaxEle, true, waypointHint, extraMeta);
  const enMeta = resolveSmartTrackMeta(cleanName, peak, region, resolvedMaxEle, false, waypointHint, extraMeta);
  const distKm = finalDist / 1000;
  const itraKm = Number((distKm + finalAscent / 100).toFixed(1));
  const ascentPerKm = distKm > 0.2 ? Math.round(finalAscent / distKm) : 0;
  const estKcal = Math.round(distKm * 58 + finalAscent * 0.65);
  const fingerprint = `${cleanName}|${Math.round(finalDist / 25)}|${centroid.lat.toFixed(2)},${centroid.lon.toFixed(2)}`;

  return {
    id: item?.id || `track-${index}`,
    fingerprint,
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
    descent: Math.round(descent),
    maxEle: resolvedMaxEle,
    minEle: Number.isFinite(minEle) ? Math.round(minEle) : null,
    maxGrade: Number(maxGrade.toFixed(3)),
    itraKm,
    ascentPerKm,
    estKcal,
    durationSeconds,
    movingSeconds: effectiveMoving,
    avgSpeedKmh: effectiveMoving > 60 ? (finalDist / 1000) / (effectiveMoving / 3600) : null,
    hasHr: hrCount >= 5,
    avgHr: hrCount >= 5 ? Math.round(hrSum / hrCount) : null,
    maxHr: hrCount >= 5 ? Math.round(maxHr) : null,
    startTime: summaryStart,
    endTime: summaryEnd,
    year: startParts ? startParts.year : null,
    month: startParts ? startParts.month : null,
    dayKey: startParts ? startParts.dayKey : null,
    localStartHour: startParts ? startParts.hour : null,
    localEndHour: endParts ? endParts.hour : null,
    daySpan,
    isMultiDay,
    activeDays,
    endDayKey: activeDays.length ? activeDays[activeDays.length - 1] : (endParts ? endParts.dayKey : (startParts ? startParts.dayKey : null)),
    maxSingleDayDistMeters,
    maxSingleDayKey,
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
  const bigClimbCount = tracks.filter((tr) => (tr.ascent || 0) >= 1500).length;

  let speedWeightedSum = 0;
  let speedTimeSum = 0;
  for (const tr of tracks) {
    if (tr.avgSpeedKmh && tr.avgSpeedKmh > 0.5 && tr.avgSpeedKmh < 20 && tr.movingSeconds > 600) {
      speedWeightedSum += tr.avgSpeedKmh * tr.movingSeconds;
      speedTimeSum += tr.movingSeconds;
    }
  }
  const avgSpeedKmh = speedTimeSum > 0 ? speedWeightedSum / speedTimeSum : 0;

  // Calibrated concave benchmark curve against true elite outdoor ceilings
  // (entry ~15-35, intermediate ~40-65, hardcore ~65-82, elite ~85-98)
  const normPow = (x, cap, gamma = 0.72) => (
    x > 0 && cap > 0 ? Math.min(100, Math.pow(Math.max(0, x) / cap, gamma) * 100) : 0
  );
  const clampAxis = (v) => Math.round(Math.max(tracks.length > 0 ? 8 : 0, Math.min(98, v)));

  const verticalScore = clampAxis(
    normPow(medianAscentPerKm, 95, 0.76) * 0.35
    + normPow(totalAscent, 85000, 0.72) * 0.35
    + normPow(bigClimbCount, 12, 0.72) * 0.30,
  );
  const enduranceScore = clampAxis(
    normPow(totalKm, 1500, 0.72) * 0.25
    + normPow(maxSingleDayKm, 85, 0.72) * 0.25
    + normPow(multiDayCount, 12, 0.72) * 0.25
    + normPow(totalHours, 300, 0.72) * 0.25,
  );
  const altitudeScore = clampAxis(
    normPow(p75TripEle, 4800, 0.85) * 0.40
    + normPow(highAltTripRatio, 0.50, 0.75) * 0.35
    + normPow(maxEle, 6200, 0.82) * 0.25,
  );
  const consistencyScore = clampAxis(
    normPow(totalDays, 90, 0.88) * 0.75
    + normPow(activeMonths, 12, 1.5) * 0.25,
  );
  const explorationScore = clampAxis(
    normPow(provinceCount, 18, 0.72) * 0.42
    + normPow(regionCount, 20, 0.72) * 0.28
    + normPow(spanKm, 3600, 0.72) * 0.30,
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
    zhTitle = '跨省远行派';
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
  const subPartsZh = [];
  const subPartsEn = [];
  if (medianAscentPerKm >= 40) {
    subPartsZh.push(`中位含爬 ${medianAscentPerKm} m/km`);
    subPartsEn.push(`Median ${medianAscentPerKm} m/km climb`);
  }
  if (bigClimbCount >= 3) {
    subPartsZh.push(`${bigClimbCount} 次单日爬升超 1,500m`);
    subPartsEn.push(`${bigClimbCount} days with +1,500m climb`);
  } else if (highAltTripCount >= 2 && maxEle >= 3000) {
    subPartsZh.push(`${highAltTripCount} 趟 3,000m+ 高海拔`);
    subPartsEn.push(`${highAltTripCount} high-altitude trips`);
  } else if (multiDayCount >= 2) {
    subPartsZh.push(`${multiDayCount} 次多日连穿`);
    subPartsEn.push(`${multiDayCount} multi-day trips`);
  } else if (provinceCount >= 3) {
    subPartsZh.push(`足迹跨 ${provinceCount} 省市`);
    subPartsEn.push(`${provinceCount} provinces`);
  } else if (activeSeasons === 4) {
    subPartsZh.push('全年四季保持出行');
    subPartsEn.push('Active all 4 seasons');
  } else if (avgDistKm >= 8) {
    subPartsZh.push(`场均 ${avgDistKm.toFixed(1)} km`);
    subPartsEn.push(`Avg ${avgDistKm.toFixed(1)} km/trip`);
  }

  const zhSub = subPartsZh.length
    ? subPartsZh.slice(0, 2).join('，')
    : `全年累计 ${totalKm.toFixed(1)} km，保持稳定的户外节奏`;
  const enSub = subPartsEn.length
    ? subPartsEn.slice(0, 2).join(' · ')
    : `${totalKm.toFixed(1)} km logged with steady trail rhythm`;

  // Dynamic Top-3 real trait pill badges (recurring traits weighted above 1-off trips)
  /** @type {{ priority: number, zh: string, en: string }[]} */
  const candidates = [];
  if (medianAscentPerKm >= 48) {
    candidates.push({ priority: 86 + medianAscentPerKm * 0.4, zh: `${medianAscentPerKm} m/km 高含爬`, en: `${medianAscentPerKm} m/km Climb` });
  }
  if (bigClimbCount >= 3) {
    candidates.push({ priority: 82 + bigClimbCount * 3, zh: `${bigClimbCount} 次 1500m+ 爬升`, en: `${bigClimbCount}× 1500m+ Climb` });
  }
  if (multiDayCount >= 2) {
    candidates.push({ priority: 74 + multiDayCount * 3, zh: `${multiDayCount} 次多日重装`, en: `${multiDayCount} Multi-Day` });
  }
  if (provinceCount >= 3) {
    candidates.push({ priority: 66 + provinceCount * 3, zh: `跨 ${provinceCount} 省市`, en: `${provinceCount} Provinces` });
  }
  if (maxEle >= 3000) {
    const altPriority = highAltTripCount >= 2 ? (80 + maxEle / 120) : (60 + maxEle / 180);
    candidates.push({ priority: altPriority, zh: `最高 ${maxEle.toLocaleString()}m`, en: `Peak ${maxEle.toLocaleString()}m` });
  }
  if (activeSeasons === 4) {
    candidates.push({ priority: 68, zh: '四季不断档', en: '4-Season Active' });
  }
  if (avgSpeedKmh >= 5.2) {
    candidates.push({ priority: 68 + avgSpeedKmh * 2, zh: `均速 ${avgSpeedKmh.toFixed(1)} km/h`, en: `${avgSpeedKmh.toFixed(1)} km/h Avg` });
  }
  if (avgDistKm >= 12) {
    candidates.push({ priority: 58 + avgDistKm, zh: `场均 ${avgDistKm.toFixed(1)} km`, en: `${avgDistKm.toFixed(1)} km Avg` });
  }
  if (spanKm >= 800) {
    candidates.push({ priority: 56 + spanKm / 60, zh: `${Math.round(spanKm).toLocaleString()}km 跨度`, en: `${Math.round(spanKm)}km Span` });
  }
  if (totalDays >= 10) {
    candidates.push({ priority: 50 + totalDays * 0.8, zh: `${totalDays} 个户外日`, en: `${totalDays} Trail Days` });
  }
  candidates.sort((a, b) => b.priority - a.priority);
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
 * of a high-confidence sibling track (custom/title/waypoint/peak/online), inherit its core mountain name.
 * @param {any[]} tracks
 */
export function propagateClusterNames(tracks) {
  if (!Array.isArray(tracks) || tracks.length < 2) return;
  const authoritative = tracks.filter((tr) => tr && tr.nameSource !== 'fallback' && tr.nameSource !== 'cluster');
  if (authoritative.length === 0) return;

  for (const tr of tracks) {
    if (!tr || tr.nameSource !== 'fallback') continue;
    let bestPeer = null;
    let bestDist = Infinity;
    for (const peer of authoritative) {
      if (peer === tr) continue;
      const dPeak = tr.peakPoint && peer.peakPoint
        ? distanceMeters(tr.peakPoint, peer.peakPoint)
        : Infinity;
      const dCent = tr.centroid && peer.centroid
        ? distanceMeters(tr.centroid, peer.centroid)
        : Infinity;
      const d = Math.min(dPeak, dCent);
      if (d <= 6000 && d < bestDist) {
        bestDist = d;
        bestPeer = peer;
      }
    }
    if (bestPeer) {
      const coreZh = extractCoreMountainName(bestPeer.smartNameZh);
      const coreEn = bestPeer.smartNameEn || coreZh;
      if (coreZh && coreZh.length >= 2) {
        tr.smartNameZh = coreZh;
        tr.smartNameEn = coreEn;
        tr.nameSource = 'cluster';
      }
    }
  }
}

/**
 * Aggregate an array of extracted recap tracks for a chosen year (or 'all').
 * @param {readonly any[]} allExtracted
 * @param {{ year?: number | 'all' }} [options]
 */
export function buildRecapDataset(allExtracted, { year = 'all' } = {}) {
  const valid = (Array.isArray(allExtracted) ? allExtracted : []).filter(Boolean);

  // Deduplicate tracks that look identical (same name + nearly identical distance)
  const deduped = [];
  for (const tr of valid) {
    const dup = deduped.find((e) => e.name === tr.name && Math.abs(e.distanceMeters - tr.distanceMeters) < 30);
    if (!dup) deduped.push(tr);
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
        if (dayGap <= 0) {
          // Same day or overlapping day
          mergeIntoPrev = true;
        } else if (dayGap === 1) {
          // Consecutive calendar day: merge if spatially close (<= 25 km between endpoints or centroids)
          const lastTr = prevTrip.tracks[prevTrip.tracks.length - 1];
          const dEndStart = lastTr.endPoint && tr.startPoint ? distanceMeters(lastTr.endPoint, tr.startPoint) : Infinity;
          const dCent = lastTr.centroid && tr.centroid ? distanceMeters(lastTr.centroid, tr.centroid) : Infinity;
          if (Math.min(dEndStart, dCent) <= 25000) {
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
    const days = Array.isArray(tr.activeDays) && tr.activeDays.length ? tr.activeDays : [tr.dayKey];
    for (const dk of days) if (dk) allActiveDays.add(dk);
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
  let biggestAscentTrack = null;
  let hardestTrack = null;
  let hardestScore = -1;

  const monthlyCounts = new Array(12).fill(0);
  const monthlyDistKm = new Array(12).fill(0);
  // Seasons: 0=Spring(3-5), 1=Summer(6-8), 2=Autumn(9-11), 3=Winter(12,1,2)
  const seasonCounts = [0, 0, 0, 0];
  const hourHistogram = new Array(24).fill(0);

  let dawnStartCount = 0;
  let nightFinishCount = 0;
  let earliestStart = null;
  let latestFinish = null;

  let hrTrackCount = 0;
  let hrAvgSum = 0;
  let maxHr = 0;
  let maxHrTrack = null;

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
    const singleDayDist = Number.isFinite(tr.maxSingleDayDistMeters) ? tr.maxSingleDayDistMeters : tr.distanceMeters;
    if (!longestSingleDay || singleDayDist > longestSingleDay.distanceMeters) {
      longestSingleDay = {
        track: tr,
        distanceMeters: singleDayDist,
        dayKey: tr.maxSingleDayKey || tr.dayKey || null,
      };
    }
    if (!biggestAscentTrack || tr.ascent > biggestAscentTrack.ascent) {
      biggestAscentTrack = tr;
    }
    const prov = findChinaProvince(tr.centroid.lon, tr.centroid.lat);
    if (prov) visitedProvinceIds.add(prov.id);
    const score = (tr.distanceMeters / 1000) + (tr.ascent / 100) * 1.35 + (tr.maxGrade * 20);
    if (score > hardestScore) {
      hardestScore = score;
      hardestTrack = tr;
    }

    if (tr.month !== null && tr.month >= 0 && tr.month < 12) {
      monthlyCounts[tr.month] += 1;
      monthlyDistKm[tr.month] += tr.distanceMeters / 1000;
      const seasonIdx = tr.month >= 2 && tr.month <= 4
        ? 0
        : (tr.month >= 5 && tr.month <= 7 ? 1 : (tr.month >= 8 && tr.month <= 10 ? 2 : 3));
      seasonCounts[seasonIdx] += 1;
    }

    if (tr.localStartHour !== null) {
      const startH = Math.floor(tr.localStartHour) % 24;
      const spanH = Math.max(1, Math.min(14, Math.ceil((tr.movingSeconds || 7200) / 3600)));
      for (let h = 0; h < spanH; h++) {
        hourHistogram[(startH + h) % 24] += 1;
      }
      if (!earliestStart || tr.localStartHour < earliestStart.localStartHour) {
        earliestStart = tr;
      }
    }
    if (tr.localEndHour !== null) {
      if (!latestFinish || tr.localEndHour > latestFinish.localEndHour) {
        latestFinish = tr;
      }
    }
    if (tr.isDawnHike) dawnStartCount += 1;
    if (tr.isNightFinish) nightFinishCount += 1;

    if (tr.hasHr) {
      hrTrackCount += 1;
      hrAvgSum += tr.avgHr;
      if (tr.maxHr > maxHr) {
        maxHr = tr.maxHr;
        maxHrTrack = tr;
      }
    }

    if (tr.region) {
      const prev = regionMap.get(tr.region.key);
      if (prev) prev.count += 1;
      else regionMap.set(tr.region.key, { ...tr.region, count: 1 });
    }

    if (tr.centroid.lat > maxLat) { maxLat = tr.centroid.lat; northTrack = tr; }
    if (tr.centroid.lat < minLat) { minLat = tr.centroid.lat; southTrack = tr; }
    if (tr.centroid.lon > maxLon) { maxLon = tr.centroid.lon; eastTrack = tr; }
    if (tr.centroid.lon < minLon) { minLon = tr.centroid.lon; westTrack = tr; }
  }

  let peakMonthIndex = -1;
  let peakMonthCount = 0;
  for (let m = 0; m < 12; m++) {
    if (monthlyCounts[m] > peakMonthCount) {
      peakMonthCount = monthlyCounts[m];
      peakMonthIndex = m;
    }
  }

  const regions = [...regionMap.values()].sort((a, b) => b.count - a.count);
  const provinces = new Set(regions.map((r) => r.provinceEn));
  const provinceCount = visitedProvinceIds.size > 0 ? visitedProvinceIds.size : provinces.size;
  const spanKm = Number.isFinite(minLat) && Number.isFinite(maxLat)
    ? Math.round(distanceMeters({ lat: minLat, lon: minLon }, { lat: maxLat, lon: maxLon }) / 1000)
    : 0;

  // Top 5 distinct peaks by max elevation for the Elevation Skyline chart
  const eleSorted = tracks
    .filter((tr) => tr.maxEle !== null && tr.maxEle > 0)
    .sort((a, b) => (b.maxEle || 0) - (a.maxEle || 0));
  const topElevationTracks = [];
  const seenPeakNames = new Set();
  for (const tr of eleSorted) {
    const key = tr.peak?.key || tr.smartNameZh;
    if (seenPeakNames.has(key)) continue;
    seenPeakNames.add(key);
    topElevationTracks.push(tr);
    if (topElevationTracks.length >= 5) break;
  }
  if (topElevationTracks.length < 5) {
    for (const tr of eleSorted) {
      if (topElevationTracks.includes(tr)) continue;
      topElevationTracks.push(tr);
      if (topElevationTracks.length >= 5) break;
    }
  }

  const isChinaOnly = tracks.length > 0 && tracks.every((tr) => (
    tr.centroid.lat >= 17.5 && tr.centroid.lat <= 54.5
    && tr.centroid.lon >= 72.5 && tr.centroid.lon <= 136.0
  ));

  const chronologicalTracks = tracks.slice().sort((a, b) => {
    const ta = a.startTime instanceof Date ? a.startTime.getTime() : 0;
    const tb = b.startTime instanceof Date ? b.startTime.getTime() : 0;
    return ta - tb;
  });

  // High-confidence recognized mountain/trail names for the Cover editorial highlight ribbon
  const CONFIDENT_SOURCES = new Set(['custom', 'title', 'waypoint', 'peak', 'online']);
  const highlightPeakNames = [];
  const highlightPeakNamesEn = [];
  const seenHighlights = new Set();
  for (const tr of chronologicalTracks) {
    if (!CONFIDENT_SOURCES.has(tr.nameSource)) continue;
    const coreZh = extractCoreMountainName(tr.smartNameZh);
    if (!coreZh || coreZh.length < 2 || seenHighlights.has(coreZh)) continue;
    seenHighlights.add(coreZh);
    highlightPeakNames.push(coreZh);
    highlightPeakNamesEn.push(tr.smartNameEn || coreZh);
    if (highlightPeakNames.length >= 10) break;
  }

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
    biggestAscentTrack,
    hardestTrack,
    monthlyCounts,
    monthlyDistKm,
    peakMonthIndex,
    peakMonthCount,
    seasonCounts,
    regions,
    provinceCount,
    visitedProvinceIds: [...visitedProvinceIds],
    spanKm,
    extremes: { northTrack, southTrack, eastTrack, westTrack },
    solarStats: {
      hasTimes: earliestStart !== null,
      dawnStartCount,
      nightFinishCount,
      earliestStart,
      latestFinish,
      hourHistogram,
    },
    hrStats: {
      hasHr: hrTrackCount > 0,
      trackCount: hrTrackCount,
      avgHr: hrTrackCount > 0 ? Math.round(hrAvgSum / hrTrackCount) : null,
      maxHr: maxHr > 0 ? maxHr : null,
      maxHrTrack,
    },
  };

  return {
    ...stats,
    persona: resolvePersona(stats),
  };
}
