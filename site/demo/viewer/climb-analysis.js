import {
  elevationGain,
  groundRuns,
  runsFromCells,
  sliceCurveByDistance,
  smooth,
  splitProfileSegments,
} from './profile.js?v=84f55edf';
import { MOVEMENT_RULES, isSparseMovingInterval, isValidHeartRate } from './track-analysis.js?v=84f55edf';

const DEFAULT_MIN_LENGTH = 300;
const DEFAULT_MIN_ASCENT = 30;
const DEFAULT_MIN_AVG_GRADE = 0.04;
const BRIDGE_MAX_GAP_METERS = 150;
const BRIDGE_MAX_DROP_METERS = 10;

function isClimbGrade(grade) {
  return grade === 'up' || grade === 'steepUp';
}

function interpolateEleAt(samples, target) {
  if (!samples || samples.length === 0) return null;
  if (target <= samples[0].along) return samples[0].ele;
  if (target >= samples[samples.length - 1].along) return samples[samples.length - 1].ele;
  let low = 0;
  let high = samples.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (samples[mid].along <= target) low = mid;
    else high = mid - 1;
  }
  const a = samples[low];
  const b = samples[low + 1] || a;
  const span = b.along - a.along;
  const t = span > 0 ? Math.min(1, Math.max(0, (target - a.along) / span)) : 0;
  return a.ele + (b.ele - a.ele) * t;
}

function maxLocalGrade(sliced, cells, from, to) {
  let peak = 0;
  if (Array.isArray(cells)) {
    for (const cell of cells) {
      if (cell.to >= from && cell.from <= to && cell.slope > peak) peak = cell.slope;
    }
  }
  if (peak > 0) return peak;
  for (let i = 0; i < sliced.length; i += 1) {
    let j = i + 1;
    while (j < sliced.length && sliced[j].along - sliced[i].along < 50) j += 1;
    if (j < sliced.length) {
      const span = sliced[j].along - sliced[i].along;
      if (span > 0) peak = Math.max(peak, (sliced[j].ele - sliced[i].ele) / span);
    }
  }
  return peak;
}

function detectSegmentClimbs(samples, segCells, { minLength, minAscent, minAvgGrade }) {
  if (!Array.isArray(samples) || samples.length < 2) return [];
  const runs = Array.isArray(segCells) && segCells.length > 0 && typeof segCells[0]?.grade === 'string'
    ? runsFromCells(segCells)
    : groundRuns(samples);
  const spans = [];
  for (const run of runs) {
    if (isClimbGrade(run.grade)) {
      const prev = spans[spans.length - 1];
      if (prev && prev.open) {
        prev.to = run.to;
      } else {
        spans.push({ from: run.from, to: run.to, open: true });
      }
      continue;
    }
    const prev = spans[spans.length - 1];
    if (!prev || !prev.open) continue;
    const gap = run.to - run.from;
    if (run.grade === 'flat' && gap <= BRIDGE_MAX_GAP_METERS) {
      const eleStart = interpolateEleAt(samples, run.from);
      const eleEnd = interpolateEleAt(samples, run.to);
      if (eleStart !== null && eleEnd !== null && eleStart - eleEnd <= BRIDGE_MAX_DROP_METERS) {
        continue;
      }
    }
    prev.open = false;
  }

  const merged = [];
  for (const span of spans) {
    const prev = merged[merged.length - 1];
    if (prev && span.from - prev.to <= BRIDGE_MAX_GAP_METERS) {
      const eleStart = interpolateEleAt(samples, prev.to);
      const eleEnd = interpolateEleAt(samples, span.from);
      if (eleStart !== null && eleEnd !== null && eleStart - eleEnd <= BRIDGE_MAX_DROP_METERS) {
        prev.to = span.to;
        continue;
      }
    }
    merged.push({ from: span.from, to: span.to });
  }

  const climbs = [];
  for (const span of merged) {
    const lengthMeters = span.to - span.from;
    if (lengthMeters < minLength) continue;
    const sliced = sliceCurveByDistance(samples, span.from, span.to);
    if (sliced.length < 2) continue;
    const gain = elevationGain(smooth(sliced.map((point) => point.ele)));
    const netRise = sliced[sliced.length - 1].ele - sliced[0].ele;
    const ascent = Math.round(Math.max(gain.ascent, netRise));
    const avgGrade = netRise / lengthMeters;
    if (ascent < minAscent || avgGrade < minAvgGrade) continue;
    const maxGrade = Math.max(avgGrade, maxLocalGrade(sliced, segCells, span.from, span.to));
    climbs.push({
      fromMeters: span.from,
      toMeters: span.to,
      lengthMeters,
      ascent,
      avgGrade,
      maxGrade,
    });
  }
  return climbs;
}

/**
 * Identifies major ClimbPro-style climbing stretches from elevation samples.
 * @param {Array<{ along: number, ele: number }>} samples
 * @param {Array<{ from: number, to: number, slope: number, grade?: string }> | null} [cells]
 * @param {{ minLength?: number, minAscent?: number, minAvgGrade?: number, segments?: Array<Array<{ along: number, ele: number }>> | null }} [options]
 */
export function detectClimbs(samples, cells = null, {
  minLength = DEFAULT_MIN_LENGTH,
  minAscent = DEFAULT_MIN_ASCENT,
  minAvgGrade = DEFAULT_MIN_AVG_GRADE,
  segments: preSplitSegments = null,
} = {}) {
  if (!Array.isArray(samples) || samples.length < 2) return [];
  const segments = Array.isArray(preSplitSegments) && preSplitSegments.length > 0
    ? preSplitSegments
    : splitProfileSegments(samples).segments;
  const climbs = [];
  const hasCells = Array.isArray(cells) && cells.length > 0;
  let cellCursor = 0;
  for (const segment of segments) {
    if (segment.length < 2) continue;
    let segCells = cells;
    if (hasCells && segments.length > 1) {
      const segStart = segment[0].along;
      const segEnd = segment[segment.length - 1].along;
      while (cellCursor < cells.length && cells[cellCursor].to < segStart - 1e-6) cellCursor += 1;
      const slicedCells = [];
      let k = cellCursor;
      while (k < cells.length && cells[k].to <= segEnd + 1e-6) {
        if (slicedCells.length > 0 && cells[k].from >= segEnd - 1e-6) break;
        if (cells[k].from >= segStart - 1e-6) {
          slicedCells.push(cells[k]);
        }
        k += 1;
      }
      cellCursor = k;
      segCells = slicedCells.length > 0 ? slicedCells : null;
    }
    const segClimbs = detectSegmentClimbs(segment, segCells, { minLength, minAscent, minAvgGrade });
    for (const climb of segClimbs) {
      climbs.push({ index: climbs.length + 1, ...climb });
    }
  }
  return climbs;
}

function interpolateTimeMs(a, b, targetAlong) {
  if (!(a?.time instanceof Date) || !(b?.time instanceof Date)) return null;
  const aMs = a.time.getTime();
  const bMs = b.time.getTime();
  if (!Number.isFinite(aMs) || !Number.isFinite(bMs)) return null;
  const span = b.along - a.along;
  const ratio = span > 0 ? Math.min(1, Math.max(0, (targetAlong - a.along) / span)) : 0;
  return aMs + (bMs - aMs) * ratio;
}

/**
 * Computes distance, ascent/descent, average grade, duration, speed and heart rate for [fromMeters, toMeters].
 * @param {Array<{ along: number, time?: Date, heartRate?: number, segmentIndex?: number }>} points
 * @param {Array<{ along: number, ele: number }>} samples
 * @param {number} fromMeters
 * @param {number} toMeters
 * @param {{ segments?: Array<Array<{ along: number, ele: number }>> | null }} [options]
 */
export function summariseRange(points, samples, fromMeters, toMeters, { segments: preSplitSegments = null } = {}) {
  if (!Array.isArray(points) || points.length < 2) return null;
  const total = points[points.length - 1].along;
  const from = Math.max(0, Math.min(total, Number(fromMeters) || 0));
  const to = Math.max(0, Math.min(total, Number(toMeters) || 0));
  const distanceMeters = to - from;
  if (!(distanceMeters > 0)) return null;

  let ascent = null;
  let descent = null;
  let avgGrade = null;
  if (Array.isArray(preSplitSegments) ? preSplitSegments.length > 0 : (Array.isArray(samples) && samples.length >= 2)) {
    const segments = Array.isArray(preSplitSegments) ? preSplitSegments : splitProfileSegments(samples).segments;
    let totalAscent = 0;
    let totalDescent = 0;
    let totalNet = 0;
    let totalSpan = 0;
    for (const segment of segments) {
      const sliced = sliceCurveByDistance(segment, from, to);
      if (sliced.length < 2) continue;
      const gain = elevationGain(smooth(sliced.map((point) => point.ele)));
      const netChange = sliced[sliced.length - 1].ele - sliced[0].ele;
      totalAscent += Math.max(gain.ascent, Math.max(0, netChange));
      totalDescent += Math.max(gain.descent, Math.max(0, -netChange));
      totalNet += netChange;
      totalSpan += sliced[sliced.length - 1].along - sliced[0].along;
    }
    if (totalSpan > 0) {
      ascent = Math.round(totalAscent);
      descent = Math.round(totalDescent);
      avgGrade = totalNet / totalSpan;
    }
  }

  let totalMs = 0;
  let timedDistanceMeters = 0;
  let movingMs = 0;
  let movingDistanceMeters = 0;
  let hasTime = false;
  let hrSum = 0;
  let hrCount = 0;
  for (let i = 0; i < points.length; i += 1) {
    const p = points[i];
    if (p.along >= from && p.along <= to && typeof p.heartRate === 'number' && isValidHeartRate(p.heartRate)) {
      hrSum += p.heartRate;
      hrCount += 1;
    }
    if (i === 0) continue;
    const prev = points[i - 1];
    if (prev.segmentIndex !== p.segmentIndex) continue;
    const segFrom = Math.max(from, prev.along);
    const segTo = Math.min(to, p.along);
    if (!(segTo > segFrom)) continue;
    const t0 = interpolateTimeMs(prev, p, segFrom);
    const t1 = interpolateTimeMs(prev, p, segTo);
    if (t0 !== null && t1 !== null && t1 >= t0) {
      const dtMs = t1 - t0;
      const segDist = segTo - segFrom;
      totalMs += dtMs;
      timedDistanceMeters += segDist;
      hasTime = true;
      const fullDt = prev.time instanceof Date && p.time instanceof Date
        ? (p.time.getTime() - prev.time.getTime()) / 1000
        : dtMs / 1000;
      const fullDist = p.along - prev.along;
      const isMoving = fullDt > 0 && (
        (fullDt <= MOVEMENT_RULES.maxGapSeconds && fullDist / fullDt >= MOVEMENT_RULES.stopSpeed)
        || isSparseMovingInterval(fullDist, fullDt)
      );
      if (isMoving && dtMs > 0) {
        movingMs += dtMs;
        movingDistanceMeters += segDist;
      }
    }
  }

  const durationSeconds = hasTime && totalMs > 0 ? Math.round(totalMs / 1000) : null;
  const avgSpeedMps = movingMs > 0 && movingDistanceMeters > 0
    ? movingDistanceMeters / (movingMs / 1000)
    : (totalMs > 0 && timedDistanceMeters > 0 ? timedDistanceMeters / (totalMs / 1000) : null);
  const avgHeartRate = hrCount > 0 ? Math.round(hrSum / hrCount) : null;

  return {
    fromMeters: from,
    toMeters: to,
    distanceMeters,
    ascent,
    descent,
    avgGrade,
    durationSeconds,
    avgSpeedMps,
    avgHeartRate,
  };
}
