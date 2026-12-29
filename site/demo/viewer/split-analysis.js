// Per-kilometre route statistics. The first UI phase reads only distance, elapsed time and moving speed;
// the remaining fields are calculated here so the detailed split view can be added without changing the
// source model or duplicating the route walk.

import { MOVEMENT_RULES, averageHeartRate, isSparseMovingInterval, isValidHeartRate } from './track-analysis.js?v=f794fad3';
import { cleanElevationSpikes, smooth } from './profile.js?v=f794fad3';
import { createRouteModel } from './route-model.js?v=f794fad3';

const EPSILON = 1e-6;
const STEP_JUMP_MIN_ELE = 50;
const STEP_JUMP_MIN_GRADE = 1.2;

/** @typedef {import('./types.js?v=f794fad3').ParsedTrack} ParsedTrack */
/** @typedef {import('./types.js?v=f794fad3').TrackSummary} TrackSummary */
/** @typedef {import('./types.js?v=f794fad3').SplitData} SplitData */

function secondsBetween(start, end) {
  if (!(start instanceof Date) || !(end instanceof Date)) return null;
  const seconds = (end.getTime() - start.getTime()) / 1000;
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
}

function denoiseLineElevations(line) {
  const n = line.points.length;
  /** @type {(number | undefined)[]} */
  const smoothed = new Array(n).fill(undefined);
  /** @type {Set<number>} */
  const breakIndices = new Set();
  const validIndices = [];
  const rawSamples = [];
  for (let i = 0; i < n; i += 1) {
    const ele = line.points[i].ele;
    if (Number.isFinite(ele)) {
      validIndices.push(i);
      rawSamples.push({ along: line.startMeters + line.cumulative[i], ele });
    }
  }
  if (rawSamples.length === 0) return { smoothed, breakIndices };
  const cleaned = cleanElevationSpikes(rawSamples);
  let runStart = 0;
  const flushRun = (runEnd) => {
    const vals = [];
    for (let k = runStart; k <= runEnd; k += 1) vals.push(cleaned[k].ele);
    const filt = vals.length >= 3 ? smooth(vals) : vals;
    for (let k = runStart; k <= runEnd; k += 1) {
      smoothed[validIndices[k]] = filt[k - runStart];
    }
  };
  for (let k = 1; k < cleaned.length; k += 1) {
    const da = Math.max(cleaned[k].along - cleaned[k - 1].along, 1);
    const de = cleaned[k].ele - cleaned[k - 1].ele;
    if (Math.abs(de) >= STEP_JUMP_MIN_ELE && Math.abs(de) / da > STEP_JUMP_MIN_GRADE) {
      flushRun(k - 1);
      breakIndices.add(validIndices[k]);
      runStart = k;
    }
  }
  flushRun(cleaned.length - 1);
  return { smoothed, breakIndices };
}

function traversal(model) {
  const intervals = [];
  const heartSamples = [];
  let lineIndex = -1;

  for (const line of model.tracks) {
    lineIndex += 1;
    const { smoothed, breakIndices } = denoiseLineElevations(line);
    for (let index = 0; index < line.points.length; index += 1) {
      const point = line.points[index];
      if (index > 0) {
        const previous = line.points[index - 1];
        const from = line.startMeters + line.cumulative[index - 1];
        const to = line.startMeters + line.cumulative[index];
        const metres = to - from;
        intervals.push({
          from,
          to,
          metres,
          startTime: previous.time,
          endTime: point.time,
          startEle: smoothed[index - 1],
          endEle: smoothed[index],
          eleBreak: breakIndices.has(index),
          moving: false,
          segmentIndex: lineIndex,
        });
      }
      if (isValidHeartRate(point.heartRate)) {
        heartSamples.push({
          along: line.startMeters + line.cumulative[index],
          heartRate: point.heartRate,
        });
      }
    }
  }
  return { intervals, heartSamples, total: model.trackDistanceMeters };
}

function markMoving(intervals) {
  let moving = false;
  let segmentIndex = -1;
  for (const interval of intervals) {
    if (interval.segmentIndex !== segmentIndex) {
      moving = false;
      segmentIndex = interval.segmentIndex;
    }
    const seconds = secondsBetween(interval.startTime, interval.endTime);
    if (seconds === null || !(seconds > 0)) {
      moving = false;
      continue;
    }
    if (seconds > MOVEMENT_RULES.maxGapSeconds) {
      if (isSparseMovingInterval(interval.metres, seconds)) {
        moving = true;
        interval.moving = true;
      } else {
        moving = false;
      }
      continue;
    }
    const speed = interval.metres / seconds;
    if (!moving && speed >= MOVEMENT_RULES.startSpeed) moving = true;
    else if (moving && speed < MOVEMENT_RULES.stopSpeed) {
      moving = false;
      continue;
    }
    interval.moving = moving;
  }
}

function timeAt(intervals, distance, total, side = 'start') {
  let low = 0;
  let high = intervals.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (intervals[middle].to < distance - EPSILON) low = middle + 1;
    else high = middle;
  }
  const containing = intervals[low];
  if (containing) {
    const hasTimes = containing.startTime instanceof Date && containing.endTime instanceof Date;
    if (hasTimes && distance > containing.from + EPSILON && distance < containing.to - EPSILON
        && containing.metres > 0) {
      const ratio = Math.min(1, Math.max(0, (distance - containing.from) / containing.metres));
      const milliseconds = containing.startTime.getTime()
        + (containing.endTime.getTime() - containing.startTime.getTime()) * ratio;
      const value = new Date(milliseconds);
      if (!Number.isNaN(value.getTime())) return value;
    }
  }

  let earliestStart = null;
  let earliestEnd = null;
  let latestStart = null;
  let latestEnd = null;
  for (let index = Math.max(0, low - 1);
    index < intervals.length && intervals[index].from <= distance + EPSILON;
    index += 1) {
    const interval = intervals[index];
    if (Math.abs(distance - interval.from) <= EPSILON && interval.startTime instanceof Date) {
      if (!earliestStart || interval.startTime < earliestStart) earliestStart = interval.startTime;
      if (!latestStart || interval.startTime > latestStart) latestStart = interval.startTime;
    }
    if (Math.abs(distance - interval.to) <= EPSILON && interval.endTime instanceof Date) {
      if (!earliestEnd || interval.endTime < earliestEnd) earliestEnd = interval.endTime;
      if (!latestEnd || interval.endTime > latestEnd) latestEnd = interval.endTime;
    }
    if (interval.from > distance + EPSILON) break;
  }
  const earliest = earliestStart || earliestEnd;
  const latest = latestEnd || latestStart;
  if (distance <= EPSILON) return earliest;
  if (distance >= total - EPSILON) return latest;
  return side === 'end'
    ? earliestEnd || earliestStart
    : latestStart || latestEnd;
}

export function splitCount(distance, stepMeters = 1000) {
  const step = Number.isFinite(stepMeters) && stepMeters > 0 ? stepMeters : 1000;
  return distance > EPSILON ? Math.max(1, Math.ceil((distance - EPSILON) / step)) : 0;
}

function splitMetrics(intervals, from, to, state) {
  let movingSeconds = 0;
  let movingDistance = 0;
  let ascent = 0;
  let descent = 0;

  while (state.index < intervals.length && intervals[state.index].to <= from + EPSILON) {
    state.index += 1;
  }
  for (let index = state.index; index < intervals.length; index += 1) {
    const interval = intervals[index];
    if (interval.from > to - EPSILON) break;
    const overlap = Math.min(to, interval.to) - Math.max(from, interval.from);
    if (!(overlap > 0)) continue;
    const fraction = interval.metres > 0 ? overlap / interval.metres : 0;

    const seconds = secondsBetween(interval.startTime, interval.endTime);
    if (interval.moving && seconds !== null && seconds > 0) {
      movingSeconds += seconds * fraction;
      movingDistance += overlap;
    }

    if (!interval.eleBreak && Number.isFinite(interval.startEle) && Number.isFinite(interval.endEle)) {
      const change = (interval.endEle - interval.startEle) * fraction;
      if (change > 0) ascent += change;
      else descent -= change;
    }
  }

  return {
    movingSeconds,
    movingDistance,
    ascent,
    descent,
  };
}

function heartRateAverageIn(samples, from, to, includeEnd) {
  let low = 0;
  let high = samples.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (samples[middle].along < from - EPSILON) low = middle + 1;
    else high = middle;
  }
  const rates = [];
  for (let index = low; index < samples.length; index += 1) {
    const sample = samples[index];
    if (sample.along > to + EPSILON || (!includeEnd && sample.along >= to - EPSILON)) break;
    rates.push(sample.heartRate);
  }
  return averageHeartRate(rates);
}

/**
 * Cuts recorded tracks into whole-kilometre splits, with the final row holding the remainder.
 * Distances between recorded segments are not invented; time still spans the real timestamps at a split
 * boundary, while moving time only counts plausible movement intervals.
 * @param {ParsedTrack} gpx
 * @param {TrackSummary | null} [summary]
 * @returns {SplitData}
 */
export function analyseSplits(gpx, summary = null, routeModel = null, stepMeters = 1000) {
  const step = Number.isFinite(stepMeters) && stepMeters > 0 ? stepMeters : 1000;
  const model = routeModel || createRouteModel(gpx);
  const { intervals, heartSamples, total } = traversal(model);
  if (!(total > 0) || intervals.length === 0) {
    return {
      splits: [],
      totalDistanceMeters: 0,
      totalTimeSeconds: null,
      movingTimeSeconds: null,
      fastestIndex: null,
      hasHeartRate: false,
    };
  }

  markMoving(intervals);
  const recordedStart = timeAt(intervals, 0, total, 'start');
  const splits = [];
  const count = splitCount(total, step);
  const metricsState = { index: 0 };
  for (let from = 0, index = 1; index <= count; from += step, index += 1) {
    const to = Math.min(total, from + step);
    const distance = to - from;
    const startTime = timeAt(intervals, from, total, 'start');
    const endTime = timeAt(intervals, to, total, 'end');
    const elapsed = secondsBetween(startTime, endTime);
    const metrics = splitMetrics(intervals, from, to, metricsState);
    const metadataRatio = summary?.movingTimeSource === 'metadata'
      && typeof summary.durationSeconds === 'number'
      && summary.durationSeconds > 0
      && summary.movingDurationSeconds !== null
      ? Math.min(1, Math.max(0, summary.movingDurationSeconds / summary.durationSeconds))
      : null;
    const hasPointMoving = metrics.movingSeconds > 0 && metrics.movingDistance > 0;
    const movingSeconds = hasPointMoving
      ? metrics.movingSeconds
      : (metadataRatio !== null && elapsed !== null ? elapsed * metadataRatio : metrics.movingSeconds);
    const movingDistance = hasPointMoving ? metrics.movingDistance : distance;
    const useMoving = movingSeconds > 0 && movingDistance > 0;
    const averageSpeedMps = useMoving
      ? movingDistance / movingSeconds
      : (elapsed !== null && elapsed > 0 ? distance / elapsed : null);
    const cumulativeSeconds = secondsBetween(recordedStart, endTime);
    const verticalSpeedMps = movingSeconds > 0
      ? (metrics.ascent - metrics.descent) / movingSeconds
      : null;

    splits.push({
      index,
      fromMeters: from,
      toMeters: to,
      distanceMeters: distance,
      elapsedSeconds: elapsed === null ? null : Math.round(elapsed),
      movingSeconds: movingSeconds > 0 ? Math.round(movingSeconds) : null,
      cumulativeSeconds: cumulativeSeconds === null ? null : Math.round(cumulativeSeconds),
      averageSpeedMps,
      ascentMeters: metrics.ascent,
      descentMeters: metrics.descent,
      verticalSpeedMps,
      averageHeartRate: heartRateAverageIn(heartSamples, from, to, index === count),
    });
  }

  const totalEnd = timeAt(intervals, total, total, 'end');
  const totalTime = secondsBetween(recordedStart, totalEnd);
  const splitMovingTime = splits.reduce((sum, split) => sum + (split.movingSeconds || 0), 0);
  const summaryMoving = summary && typeof summary.movingDurationSeconds === 'number'
    && Number.isFinite(summary.movingDurationSeconds)
    ? summary.movingDurationSeconds
    : null;
  const movingTime = summaryMoving ?? (totalTime === null
    ? splitMovingTime
    : Math.min(splitMovingTime, totalTime));
  let fastestIndex = null;
  let fastestSpeed = -Infinity;
  for (const split of splits) {
    if (split.averageSpeedMps !== null && split.averageSpeedMps > fastestSpeed) {
      fastestSpeed = split.averageSpeedMps;
      fastestIndex = split.index;
    }
  }

  return {
    splits,
    totalDistanceMeters: total,
    totalTimeSeconds: summary && typeof summary.durationSeconds === 'number' && Number.isFinite(summary.durationSeconds)
      ? Math.round(summary.durationSeconds)
      : totalTime === null ? null : Math.round(totalTime),
    movingTimeSeconds: movingTime > 0 ? Math.round(movingTime) : null,
    fastestIndex,
    hasHeartRate: splits.some((split) => split.averageHeartRate !== null),
  };
}
