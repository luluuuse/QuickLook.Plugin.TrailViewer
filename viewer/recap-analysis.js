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
            if (Number.isFinite(prev.ele) && d >= 12) {
              const g = Math.abs((ele - prev.ele) / d);
              if (g < 1.0 && g > maxGrade) maxGrade = g;
            }
          }
        }
      } else if (ele !== null) {
        smoothEle = ele;
      }

      if (ele !== null) {
        rawEleSamples.push({ dist: distTotal, ele, grade: 0 });
      }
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

  // Compute elevation profile samples with smoothed grade
  const sampledEle = downsampleUniform(rawEleSamples, MAX_PROFILE_SAMPLES);
  for (let i = 1; i < sampledEle.length; i++) {
    const dd = sampledEle[i].dist - sampledEle[i - 1].dist;
    const de = sampledEle[i].ele - sampledEle[i - 1].ele;
    sampledEle[i].grade = dd > 5 ? Math.max(-0.5, Math.min(0.5, de / dd)) : 0;
  }

  const polyline = downsampleUniform(allPoints, MAX_POLYLINE_POINTS).map((p) => ({
    lat: p.lat,
    lon: p.lon,
  }));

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
 * Determine the dominant outdoor persona from aggregated annual metrics.
 * @param {any} stats
 */
function resolvePersona(stats) {
  const totalKm = stats.totalDistanceMeters / 1000;
  const ascentPerKm = totalKm > 1 ? stats.totalAscent / totalKm : 0;
  const activeSeasons = stats.seasonCounts.filter((c) => c > 0).length;

  if (stats.solarStats.dawnStartCount >= 3 || stats.solarStats.nightFinishCount >= 3) {
    return {
      id: 'dawn-chaser',
      zhTitle: '破晓追光者',
      enTitle: 'Dawn Chaser',
      zhSub: '别人还在梦乡时，你已在山脊迎接第一束光',
      enSub: 'Already on the ridge before the sun breaks the horizon',
    };
  }
  if (stats.totalAscent >= 15000 || ascentPerKm >= 55) {
    return {
      id: 'vertical-alpinist',
      zhTitle: '千升爬坡狂魔',
      enTitle: 'Vertical Alpinist',
      zhSub: '重力从来拦不住你，山越陡，心跳越稳',
      enSub: 'Gravity never slowed you down — steeper ridges only steadied your stride',
    };
  }
  if (stats.multiDayCount >= 2) {
    return {
      id: 'backcountry-nomad',
      zhTitle: '重装荒野行者',
      enTitle: 'Backcountry Nomad',
      zhSub: '把家背在肩上，把星河当做屋檐',
      enSub: 'Carrying camp on your shoulders beneath alpine stars',
    };
  }
  if (stats.regions.length >= 5 || totalKm >= 350) {
    return {
      id: 'horizon-roamer',
      zhTitle: '山河丈量师',
      enTitle: 'Horizon Roamer',
      zhSub: '跨越群山与省界，用双脚把地图走成真实风景',
      enSub: 'Crossing ranges and borders, turning contour lines into memory',
    };
  }
  if (activeSeasons === 4) {
    return {
      id: 'all-season',
      zhTitle: '四季山野常客',
      enTitle: 'All-Season Trailblazer',
      zhSub: '春花秋叶夏风冬雪，山里四季都有你的脚印',
      enSub: 'Spring blooms to winter frost — the trails knew you every season',
    };
  }
  return {
    id: 'ridge-runner',
    zhTitle: '周末山系行者',
    enTitle: 'Weekend Ridge Seeker',
    zhSub: '一有空闲就钻进山里，在起伏之间找回松弛',
    enSub: 'Escaping into the hills whenever the calendar clears',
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
