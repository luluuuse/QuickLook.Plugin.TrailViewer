// Compact, shape-preserving route geometry fingerprint & bidirectional point-to-segment matcher
// for Annual Trail Recap (high-precision ~10m local matching + 250m head/tail privacy trimming for cloud).

import { distanceMeters } from './geo.js?v=aa8ce130';

export const FINGERPRINT_MIN_POINTS = 8;
export const FINGERPRINT_MAX_POINTS = 150;
export const FINGERPRINT_TARGET_MAX_POINTS = 120;
export const CLOUD_PRIVACY_TRIM_M = 250;
export const CLOUD_MIN_DIST_KM = 1.5;
const DP_BASE_TOLERANCE_M = 15;
const MAX_STEP_METERS = 1500; // isolate vehicle/transit gaps (>1.5 km jump)
const MIN_ROUTE_METERS = 300;
const BBOX_PAD_DEG = 0.025; // ~2.8 km fast bounding-box filter
export const FULL_MATCH_DIST_M = 200; // legacy <=24pt equidistant fingerprints
export const ZERO_MATCH_DIST_M = 740;
const HIRES_FULL_MATCH_DIST_M = 120; // shape-preserving >24pt (~10m precision) fingerprints
const HIRES_ZERO_MATCH_DIST_M = 450;
const HIRES_BRANCH_DIVERGE_M = 280;
const LEGACY_BRANCH_DIVERGE_M = 340;
const ENDPOINT_FORK_SPLIT_M = 1200; // bidirectional endpoint divergence threshold to separate distinct trailhead branches

/**
 * @typedef {{
 *   pts: number[],
 *   distKm: number,
 *   asc: number,
 *   maxEle: number | null,
 *   loop: boolean,
 * }} RouteFingerprint
 *
 * @typedef {{
 *   score: number,
 *   tier: 'exact' | 'core' | 'none',
 *   direction: 'forward' | 'reverse' | 'none',
 *   avgErrorM: number,
 * }} FingerprintMatchResult
 */

function roundCoord4(val) {
  return Number(val.toFixed(4));
}

/**
 * Remove consecutive vertices that collapse to the exact same 4-decimal coordinate.
 * @param {Array<{ lat: number, lon: number }>} list
 * @returns {Array<{ lat: number, lon: number }>}
 */
function dedupeRoundedVertices(list) {
  /** @type {Array<{ lat: number, lon: number }>} */
  const out = [];
  let prevLat = NaN;
  let prevLon = NaN;
  for (const pt of list) {
    const rLat = roundCoord4(pt.lat);
    const rLon = roundCoord4(pt.lon);
    if (rLat === prevLat && rLon === prevLon) continue;
    out.push({ lat: rLat, lon: rLon });
    prevLat = rLat;
    prevLon = rLon;
  }
  return out;
}

function wrapLon180(lon) {
  let x = lon;
  while (x > 180) x -= 360;
  while (x < -180) x += 360;
  return x;
}

function isValidPointCount(n) {
  return Number.isInteger(n) && n >= FINGERPRINT_MIN_POINTS && n <= FINGERPRINT_MAX_POINTS;
}

/**
 * Iterative Douglas-Peucker simplification on a single continuous segment using precomputed
 * local-meter projected coordinates and squared-distance comparisons (zero per-node allocations).
 * @param {Array<{ lat: number, lon: number }>} seg
 * @param {Float64Array} xs
 * @param {Float64Array} ys
 * @param {number} tolM
 * @returns {Array<{ lat: number, lon: number }>}
 */
function simplifySegmentDPProjected(seg, xs, ys, tolM) {
  const len = seg.length;
  if (len <= 2) return seg.slice();
  const tolSq = tolM * tolM;
  const keep = new Uint8Array(len);
  keep[0] = 1;
  keep[len - 1] = 1;
  const stack = new Int32Array(len * 2);
  let top = 0;
  stack[top++] = 0;
  stack[top++] = len - 1;
  while (top > 0) {
    const end = stack[--top];
    const start = stack[--top];
    if (end - start <= 1) continue;
    const ax = xs[start];
    const ay = ys[start];
    const bx = xs[end] - ax;
    const by = ys[end] - ay;
    const lenSq = bx * bx + by * by;
    let maxDistSq = -1;
    let maxIdx = -1;
    if (lenSq < 1e-6) {
      for (let i = start + 1; i < end; i += 1) {
        const px = xs[i] - ax;
        const py = ys[i] - ay;
        const dSq = px * px + py * py;
        if (dSq > maxDistSq) {
          maxDistSq = dSq;
          maxIdx = i;
        }
      }
    } else {
      const invLenSq = 1 / lenSq;
      for (let i = start + 1; i < end; i += 1) {
        const px = xs[i] - ax;
        const py = ys[i] - ay;
        let t = (px * bx + py * by) * invLenSq;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
        const dx = px - t * bx;
        const dy = py - t * by;
        const dSq = dx * dx + dy * dy;
        if (dSq > maxDistSq) {
          maxDistSq = dSq;
          maxIdx = i;
        }
      }
    }
    if (maxDistSq > tolSq && maxIdx > start && maxIdx < end) {
      keep[maxIdx] = 1;
      stack[top++] = start;
      stack[top++] = maxIdx;
      stack[top++] = maxIdx;
      stack[top++] = end;
    }
  }
  /** @type {Array<{ lat: number, lon: number }>} */
  const out = [];
  for (let i = 0; i < len; i += 1) {
    if (keep[i]) out.push(seg[i]);
  }
  return out;
}

/**
 * Ensure a simplified polyline has at least `minCount` vertices by subdividing longest segments
 * without altering the polyline geometry.
 * @param {Array<{ lat: number, lon: number }>} list
 * @param {number} minCount
 * @param {number} cosLat
 * @returns {Array<{ lat: number, lon: number }>}
 */
function ensureMinVertices(list, minCount, cosLat) {
  if (list.length >= minCount || list.length < 2) return list;
  const out = list.slice();
  while (out.length < minCount) {
    let bestIdx = 0;
    let bestLen = -1;
    for (let i = 0; i < out.length - 1; i += 1) {
      const d = fastDistM(out[i].lat, out[i].lon, out[i + 1].lat, out[i + 1].lon, cosLat);
      if (d > bestLen) {
        bestLen = d;
        bestIdx = i;
      }
    }
    if (bestLen <= 1e-3) break;
    const a = out[bestIdx];
    const b = out[bestIdx + 1];
    out.splice(bestIdx + 1, 0, {
      lat: (a.lat + b.lat) * 0.5,
      lon: wrapLon180(a.lon + wrapDeltaLon(b.lon, a.lon) * 0.5),
    });
  }
  return out;
}

/**
 * Extract a shape-preserving Douglas-Peucker route geometry fingerprint (~10m precision, 8–120 points)
 * from cleaned track points, isolating transit gaps (>1.5 km jumps) before simplification.
 * @param {Array<{ lat: number, lon: number, segId?: number }>} points
 * @param {{ distanceMeters?: number, ascent?: number, maxEle?: number | null, isLoop?: boolean }} [meta]
 * @returns {RouteFingerprint | null}
 */
export function extractRouteFingerprint(points, meta = {}) {
  if (!Array.isArray(points) || points.length < 2) return null;

  const validPoints = [];
  for (let i = 0; i < points.length; i += 1) {
    const p = points[i];
    if (Number.isFinite(p?.lat) && Number.isFinite(p?.lon)) {
      validPoints.push(p);
    }
  }
  if (validPoints.length < 2) return null;

  /** @type {Array<Array<{ lat: number, lon: number }>>} */
  const segments = [];
  /** @type {Array<{ lat: number, lon: number }>} */
  let curSeg = [{ lat: validPoints[0].lat, lon: validPoints[0].lon }];
  let total = 0;
  let latSum = validPoints[0].lat;
  let latCount = 1;

  for (let i = 1; i < validPoints.length; i += 1) {
    const prev = validPoints[i - 1];
    const curr = validPoints[i];
    latSum += curr.lat;
    latCount += 1;
    const segChanged = prev.segId !== undefined && curr.segId !== undefined && prev.segId !== curr.segId;
    const d = segChanged ? Infinity : distanceMeters(prev, curr);
    if (segChanged || !Number.isFinite(d) || d > MAX_STEP_METERS) {
      if (curSeg.length >= 2) segments.push(curSeg);
      curSeg = [{ lat: curr.lat, lon: curr.lon }];
    } else {
      if (d > 0) total += d;
      curSeg.push({ lat: curr.lat, lon: curr.lon });
    }
  }
  if (curSeg.length >= 2) segments.push(curSeg);

  const effectiveDist = Number.isFinite(meta.distanceMeters) && /** @type {number} */ (meta.distanceMeters) > 0
    ? /** @type {number} */ (meta.distanceMeters)
    : total;
  if (total < MIN_ROUTE_METERS && effectiveDist < MIN_ROUTE_METERS) return null;

  const avgLat = latCount > 0 ? latSum / latCount : 30;
  const cosLat = Math.max(0.05, Math.cos((avgLat * Math.PI) / 180));
  const workSegments = segments.length > 0 ? segments : [points.map((p) => ({ lat: p.lat, lon: p.lon }))];

  const lonScale = 111320 * cosLat;
  const projectedSegments = workSegments.map((seg) => {
    const len = seg.length;
    const xs = new Float64Array(len);
    const ys = new Float64Array(len);
    if (len > 0) {
      const originLat = seg[0].lat;
      const originLon = seg[0].lon;
      for (let i = 0; i < len; i += 1) {
        xs[i] = wrapDeltaLon(seg[i].lon, originLon) * lonScale;
        ys[i] = (seg[i].lat - originLat) * 111320;
      }
    }
    return { seg, xs, ys };
  });

  let tolM = DP_BASE_TOLERANCE_M;
  /** @type {Array<{ lat: number, lon: number }>} */
  let simplified = [];
  for (let attempt = 0; attempt < 12; attempt += 1) {
    simplified = [];
    for (const { seg, xs, ys } of projectedSegments) {
      const simpSeg = simplifySegmentDPProjected(seg, xs, ys, tolM);
      for (let i = 0; i < simpSeg.length; i += 1) {
        const pt = simpSeg[i];
        const last = simplified[simplified.length - 1];
        if (last && Math.abs(last.lat - pt.lat) < 1e-6 && Math.abs(last.lon - pt.lon) < 1e-6) continue;
        simplified.push(pt);
      }
    }
    if (simplified.length <= FINGERPRINT_TARGET_MAX_POINTS) break;
    tolM *= 1.35;
  }

  // Fallback decimation if an extreme multi-segment track still exceeds target cap
  if (simplified.length > FINGERPRINT_TARGET_MAX_POINTS) {
    const capped = [];
    const lastIdx = simplified.length - 1;
    for (let k = 0; k < FINGERPRINT_TARGET_MAX_POINTS; k += 1) {
      const idx = Math.round((lastIdx * k) / (FINGERPRINT_TARGET_MAX_POINTS - 1));
      capped.push(simplified[idx]);
    }
    simplified = capped;
  }

  simplified = dedupeRoundedVertices(simplified);
  simplified = ensureMinVertices(simplified, FINGERPRINT_MIN_POINTS, cosLat);
  if (simplified.length < FINGERPRINT_MIN_POINTS) return null;

  /** @type {number[]} */
  const pts = [];
  for (const pt of simplified) {
    pts.push(roundCoord4(pt.lat), roundCoord4(pt.lon));
  }

  const distKm = Number((effectiveDist / 1000).toFixed(1));
  return {
    pts,
    distKm,
    asc: Math.max(0, Math.round(Number(meta.ascent) || 0)),
    maxEle: Number.isFinite(meta.maxEle) ? Math.round(/** @type {number} */ (meta.maxEle)) : null,
    loop: Boolean(meta.isLoop),
  };
}

/**
 * Trim `trimM` meters from both head and tail along a polyline's arc length.
 * @param {Array<{ lat: number, lon: number }>} vertices
 * @param {number} trimM
 * @param {number} cosLat
 * @returns {Array<{ lat: number, lon: number }> | null}
 */
function trimPolylineEnds(vertices, trimM, cosLat) {
  const n = vertices.length;
  if (n < 2) return null;
  const cum = new Array(n);
  cum[0] = 0;
  let total = 0;
  for (let i = 1; i < n; i += 1) {
    const d = fastDistM(vertices[i - 1].lat, vertices[i - 1].lon, vertices[i].lat, vertices[i].lon, cosLat);
    if (Number.isFinite(d) && d > 0 && d <= MAX_STEP_METERS * 4) {
      total += d;
    }
    cum[i] = total;
  }
  const startDist = trimM;
  const endDist = total - trimM;
  if (endDist - startDist < 200) return null;

  /**
   * @param {number} target
   */
  const sampleAt = (target) => {
    for (let i = 0; i < n - 1; i += 1) {
      if (cum[i + 1] >= target) {
        const span = cum[i + 1] - cum[i];
        const t = span > 1e-6 ? Math.max(0, Math.min(1, (target - cum[i]) / span)) : 0;
        return {
          lat: vertices[i].lat + (vertices[i + 1].lat - vertices[i].lat) * t,
          lon: wrapLon180(vertices[i].lon + wrapDeltaLon(vertices[i + 1].lon, vertices[i].lon) * t),
        };
      }
    }
    return vertices[n - 1];
  };

  /** @type {Array<{ lat: number, lon: number }>} */
  const trimmed = [sampleAt(startDist)];
  for (let i = 1; i < n - 1; i += 1) {
    if (cum[i] > startDist && cum[i] < endDist) {
      trimmed.push(vertices[i]);
    }
  }
  trimmed.push(sampleAt(endDist));
  return trimmed;
}

/**
 * Produce a privacy-preserving copy of a route fingerprint for cloud matching/sharing:
 * trims 250m from both start and end (rejecting tracks < 1.5 km) while retaining ~10m mountain-trail precision.
 * @param {RouteFingerprint | null | undefined} fp
 * @returns {RouteFingerprint | null}
 */
export function anonymizeRouteFingerprint(fp) {
  const norm = normalizeRouteFingerprint(fp);
  if (!norm) return null;
  if (norm.distKm < CLOUD_MIN_DIST_KM) return null;

  const n = norm.pts.length / 2;
  /** @type {Array<{ lat: number, lon: number }>} */
  const vertices = new Array(n);
  let latSum = 0;
  for (let i = 0; i < n; i += 1) {
    const lat = norm.pts[i * 2];
    const lon = norm.pts[i * 2 + 1];
    vertices[i] = { lat, lon };
    latSum += lat;
  }
  const cosLat = Math.max(0.05, Math.cos(((latSum / n) * Math.PI) / 180));

  const trimmed = trimPolylineEnds(vertices, CLOUD_PRIVACY_TRIM_M, cosLat);
  if (!trimmed) return null;
  const deduped = dedupeRoundedVertices(trimmed);
  const padded = ensureMinVertices(deduped, FINGERPRINT_MIN_POINTS, cosLat);
  if (padded.length < FINGERPRINT_MIN_POINTS) return null;

  /** @type {number[]} */
  const pts = [];
  for (const pt of padded) {
    pts.push(roundCoord4(pt.lat), roundCoord4(pt.lon));
  }
  return {
    ...norm,
    pts,
  };
}

/**
 * Validate and normalize a deserialized route fingerprint object (supports variable 8–150 points,
 * including legacy 16 / 24 / 32 equidistant fingerprints).
 * @param {any} raw
 * @returns {RouteFingerprint | null}
 */
export function normalizeRouteFingerprint(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const rawPts = raw.pts;
  if (!Array.isArray(rawPts) || rawPts.length % 2 !== 0 || !isValidPointCount(rawPts.length / 2)) return null;
  /** @type {number[]} */
  const pts = [];
  for (let i = 0; i < rawPts.length; i += 2) {
    const lat = Number(rawPts[i]);
    const lon = Number(rawPts[i + 1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
    pts.push(roundCoord4(lat), roundCoord4(lon));
  }
  const distKm = Number(raw.distKm);
  if (!Number.isFinite(distKm) || distKm < 0.2 || distKm > 5000) return null;
  const asc = Math.max(0, Math.min(100000, Math.round(Number(raw.asc) || 0)));
  const maxEle = raw.maxEle !== null && raw.maxEle !== undefined && Number.isFinite(Number(raw.maxEle))
    ? Math.max(-500, Math.min(9000, Math.round(Number(raw.maxEle))))
    : null;
  return {
    pts,
    distKm: Number(distKm.toFixed(1)),
    asc,
    maxEle,
    loop: Boolean(raw.loop),
  };
}

function wrapDeltaLon(lon1, lon2) {
  let d = lon1 - lon2;
  if (d > 180) d -= 360;
  else if (d < -180) d += 360;
  return d;
}

function fastDistM(lat1, lon1, lat2, lon2, cosLat) {
  const dLat = (lat1 - lat2) * 111320;
  const dLon = wrapDeltaLon(lon1, lon2) * 111320 * cosLat;
  return Math.hypot(dLat, dLon);
}

/**
 * Perpendicular distance in meters from point P to segment AB in local equirectangular projection.
 */
function pointToSegmentDistM(pLat, pLon, aLat, aLon, bLat, bLon, cosLat) {
  const ax = 0;
  const ay = 0;
  const bx = wrapDeltaLon(bLon, aLon) * 111320 * cosLat;
  const by = (bLat - aLat) * 111320;
  const px = wrapDeltaLon(pLon, aLon) * 111320 * cosLat;
  const py = (pLat - aLat) * 111320;
  const lenSq = bx * bx + by * by;
  if (lenSq < 1e-4) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, (px * bx + py * by) / lenSq));
  const projX = ax + t * bx;
  const projY = ay + t * by;
  return Math.hypot(px - projX, py - projY);
}

function distToSoftScore(distM, fullDistM = FULL_MATCH_DIST_M, zeroDistM = ZERO_MATCH_DIST_M) {
  if (distM <= fullDistM) return 1;
  if (distM >= zeroDistM) return 0;
  return (zeroDistM - distM) / (zeroDistM - fullDistM);
}

/**
 * Compute point-to-polyline coverage of srcPts against dstPts (skipping transit gap chords).
 */
function coverageScores(srcPts, dstPts, dstDistKm, cosLat, opts = {}) {
  const fullDistM = opts.fullDistM ?? FULL_MATCH_DIST_M;
  const zeroDistM = opts.zeroDistM ?? ZERO_MATCH_DIST_M;
  const branchDistM = opts.branchDistM ?? LEGACY_BRANCH_DIVERGE_M;
  const nSrc = srcPts.length / 2;
  const nDst = dstPts.length / 2;
  const nominalStepM = ((dstDistKm || 1) * 1000) / Math.max(1, nDst - 1);
  const maxValidSegM = Math.max(3000, nominalStepM * 3.5);

  /** @type {boolean[]} */
  const segValid = new Array(Math.max(0, nDst - 1));
  for (let j = 0; j < nDst - 1; j += 1) {
    const segLen = fastDistM(dstPts[j * 2], dstPts[j * 2 + 1], dstPts[(j + 1) * 2], dstPts[(j + 1) * 2 + 1], cosLat);
    segValid[j] = segLen <= maxValidSegM;
  }

  /** @type {number[]} */
  const scores = new Array(nSrc);
  let sum = 0;
  let offCount = 0;
  let intOffCount = 0;
  let maxDistM = 0;
  let maxIntDistM = 0;
  let curRunPts = 0;
  let curRunDistM = 0;
  let curRunMaxDistM = 0;
  let curRunTouchesEdge = false;
  let maxRunPts = 0;
  let maxRunDistM = 0;
  let maxIntRunPts = 0;
  let maxIntRunDistM = 0;
  const finishRun = () => {
    if (curRunPts > 0) {
      if (curRunPts > maxRunPts) maxRunPts = curRunPts;
      if (curRunDistM > maxRunDistM) maxRunDistM = curRunDistM;
      if (!curRunTouchesEdge) {
        intOffCount += curRunPts;
        if (curRunMaxDistM > maxIntDistM) maxIntDistM = curRunMaxDistM;
        if (curRunPts > maxIntRunPts) maxIntRunPts = curRunPts;
        if (curRunDistM > maxIntRunDistM) maxIntRunDistM = curRunDistM;
      }
      curRunPts = 0;
      curRunDistM = 0;
      curRunMaxDistM = 0;
      curRunTouchesEdge = false;
    }
  };
  for (let i = 0; i < nSrc; i += 1) {
    const lat = srcPts[i * 2];
    const lon = srcPts[i * 2 + 1];
    let minD = Infinity;
    for (let j = 0; j < nDst; j += 1) {
      const dp = fastDistM(lat, lon, dstPts[j * 2], dstPts[j * 2 + 1], cosLat);
      if (dp < minD) minD = dp;
      if (j < nDst - 1 && segValid[j]) {
        const ds = pointToSegmentDistM(
          lat,
          lon,
          dstPts[j * 2],
          dstPts[j * 2 + 1],
          dstPts[(j + 1) * 2],
          dstPts[(j + 1) * 2 + 1],
          cosLat,
        );
        if (ds < minD) minD = ds;
      }
    }
    if (minD > maxDistM) maxDistM = minD;
    const isEdge = i === 0 || i === nSrc - 1;
    if (minD > branchDistM) {
      offCount += 1;
      if (curRunPts > 0 && i > 0) {
        const stepM = fastDistM(srcPts[(i - 1) * 2], srcPts[(i - 1) * 2 + 1], lat, lon, cosLat);
        if (stepM <= 3000) curRunDistM += stepM;
      }
      if (isEdge) curRunTouchesEdge = true;
      if (minD > curRunMaxDistM) curRunMaxDistM = minD;
      curRunPts += 1;
    } else {
      finishRun();
    }
    const sc = distToSoftScore(minD, fullDistM, zeroDistM);
    scores[i] = sc;
    sum += sc;
  }
  finishRun();

  scores.sort((a, b) => b - a);
  const coreCount = Math.max(1, Math.round(nSrc * 0.82));
  let coreSum = 0;
  for (let i = 0; i < coreCount; i += 1) coreSum += scores[i];

  // Maximum distance from src's head/tail endpoints to dst's polyline (detects distinct trailhead branches)
  const endpointDist = (lat, lon) => {
    let minD = Infinity;
    for (let j = 0; j < nDst; j += 1) {
      const dp = fastDistM(lat, lon, dstPts[j * 2], dstPts[j * 2 + 1], cosLat);
      if (dp < minD) minD = dp;
      if (j < nDst - 1 && segValid[j]) {
        const ds = pointToSegmentDistM(
          lat, lon,
          dstPts[j * 2], dstPts[j * 2 + 1],
          dstPts[(j + 1) * 2], dstPts[(j + 1) * 2 + 1],
          cosLat,
        );
        if (ds < minD) minD = ds;
      }
    }
    return minD;
  };
  const maxEndOffM = Math.max(
    endpointDist(srcPts[0], srcPts[1]),
    endpointDist(srcPts[(nSrc - 1) * 2], srcPts[(nSrc - 1) * 2 + 1]),
  );

  return {
    all: sum / nSrc,
    core: coreSum / coreCount,
    maxEndOffM,
    offRatio: offCount / nSrc,
    intOffRatio: intOffCount / nSrc,
    maxDistM,
    maxIntDistM,
    maxRunRatio: maxRunPts / nSrc,
    maxRunDistM,
    maxIntRunRatio: maxIntRunPts / nSrc,
    maxIntRunDistM,
  };
}

function buildArcFractions(pts, cosLat) {
  const n = pts.length / 2;
  const frac = new Float64Array(n);
  let total = 0;
  for (let i = 1; i < n; i += 1) {
    const d = fastDistM(pts[(i - 1) * 2], pts[(i - 1) * 2 + 1], pts[i * 2], pts[i * 2 + 1], cosLat);
    if (Number.isFinite(d) && d > 0) total += d;
    frac[i] = total;
  }
  if (total > 1e-6) {
    for (let i = 1; i < n; i += 1) frac[i] /= total;
  } else {
    for (let i = 1; i < n; i += 1) frac[i] = i / Math.max(1, n - 1);
  }
  return frac;
}

function samplePointAtFraction(pts, frac, target) {
  const n = pts.length / 2;
  if (target <= 0) return [pts[0], pts[1]];
  if (target >= 1) return [pts[(n - 1) * 2], pts[(n - 1) * 2 + 1]];
  let lo = 0;
  let hi = n - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (frac[mid] <= target) lo = mid;
    else hi = mid;
  }
  const span = frac[hi] - frac[lo];
  const t = span > 1e-9 ? Math.max(0, Math.min(1, (target - frac[lo]) / span)) : 0;
  return [
    pts[lo * 2] + (pts[hi * 2] - pts[lo * 2]) * t,
    pts[lo * 2 + 1] + wrapDeltaLon(pts[hi * 2 + 1], pts[lo * 2 + 1]) * t,
  ];
}

function trimmedSequenceDistM(ptsA, ptsB, reverse, cosLat) {
  const nA = ptsA.length / 2;
  const fracA = buildArcFractions(ptsA, cosLat);
  const fracB = buildArcFractions(ptsB, cosLat);
  /** @type {number[]} */
  const dists = new Array(nA);
  for (let i = 0; i < nA; i += 1) {
    const target = reverse ? (1 - fracA[i]) : fracA[i];
    const [bLat, bLon] = samplePointAtFraction(ptsB, fracB, target);
    dists[i] = fastDistM(ptsA[i * 2], ptsA[i * 2 + 1], bLat, bLon, cosLat);
  }
  dists.sort((a, b) => a - b);
  const coreCount = Math.max(1, Math.round(nA * 0.82));
  let sum = 0;
  for (let i = 0; i < coreCount; i += 1) sum += dists[i];
  return sum / coreCount;
}

function computeBBox(pts) {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  let crossesAntimeridian = false;
  for (let i = 0; i < pts.length; i += 2) {
    const lat = pts[i];
    const lon = pts[i + 1];
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (i >= 2 && Math.abs(lon - pts[i - 1]) > 180) {
      crossesAntimeridian = true;
    }
  }
  return { minLat, maxLat, minLon, maxLon, crossesAntimeridian };
}

/**
 * Compare two route fingerprints (shape-preserving or legacy equidistant) with lat/lon bbox pre-filter,
 * point-to-segment distance, arc-length forward/reverse alignment, ascent/elevation guards,
 * and two-tier classification ('exact' route match vs 'core' mountain overlap vs 'none').
 * @param {RouteFingerprint | null | undefined} fpA
 * @param {RouteFingerprint | null | undefined} fpB
 * @returns {FingerprintMatchResult}
 */
export function matchRouteFingerprints(fpA, fpB) {
  if (!fpA?.pts || !fpB?.pts
    || fpA.pts.length % 2 !== 0
    || fpB.pts.length % 2 !== 0
    || !isValidPointCount(fpA.pts.length / 2)
    || !isValidPointCount(fpB.pts.length / 2)) {
    return { score: 0, tier: 'none', direction: 'none', avgErrorM: Infinity };
  }

  const boxA = computeBBox(fpA.pts);
  const boxB = computeBBox(fpB.pts);
  if (boxA.maxLat + BBOX_PAD_DEG < boxB.minLat || boxB.maxLat + BBOX_PAD_DEG < boxA.minLat) {
    return { score: 0, tier: 'none', direction: 'none', avgErrorM: Infinity };
  }

  const midLat = (boxA.minLat + boxA.maxLat + boxB.minLat + boxB.maxLat) * 0.25;
  const cosLat = Math.max(0.05, Math.cos((midLat * Math.PI) / 180));
  if (!boxA.crossesAntimeridian && !boxB.crossesAntimeridian) {
    const lonPadDeg = BBOX_PAD_DEG / cosLat;
    if (boxA.maxLon + lonPadDeg < boxB.minLon || boxB.maxLon + lonPadDeg < boxA.minLon) {
      return { score: 0, tier: 'none', direction: 'none', avgErrorM: Infinity };
    }
  }

  // Quick antimeridian-safe center distance rejection before O(N*M) segment scan
  const maxSpanM = (Math.max(fpA.distKm || 1, fpB.distKm || 1) * 1000) * 0.65 + 3500;
  const midIdxA = Math.floor(fpA.pts.length / 4) * 2;
  const midIdxB = Math.floor(fpB.pts.length / 4) * 2;
  const centerDistM = fastDistM(fpA.pts[midIdxA], fpA.pts[midIdxA + 1], fpB.pts[midIdxB], fpB.pts[midIdxB + 1], cosLat);
  if (centerDistM > maxSpanM * 2) {
    return { score: 0, tier: 'none', direction: 'none', avgErrorM: Infinity };
  }

  const bothHiRes = (fpA.pts.length / 2) > 24 && (fpB.pts.length / 2) > 24;
  const covOpts = {
    fullDistM: bothHiRes ? HIRES_FULL_MATCH_DIST_M : FULL_MATCH_DIST_M,
    zeroDistM: bothHiRes ? HIRES_ZERO_MATCH_DIST_M : ZERO_MATCH_DIST_M,
    branchDistM: bothHiRes ? HIRES_BRANCH_DIVERGE_M : LEGACY_BRANCH_DIVERGE_M,
  };
  const covA = coverageScores(fpA.pts, fpB.pts, fpB.distKm, cosLat, covOpts);
  const covB = coverageScores(fpB.pts, fpA.pts, fpA.distKm, cosLat, covOpts);
  const symOverlap = Math.min(covA.all, covB.all);
  const coreSymOverlap = Math.min(covA.core, covB.core);
  const subOverlap = Math.max(covA.all, covB.all);

  const fwdErr = trimmedSequenceDistM(fpA.pts, fpB.pts, false, cosLat);
  const revErr = trimmedSequenceDistM(fpA.pts, fpB.pts, true, cosLat);
  const direction = revErr + 40 < fwdErr ? 'reverse' : 'forward';
  const avgErrorM = Math.round(Math.min(fwdErr, revErr));

  const distA = fpA.distKm || 0;
  const distB = fpB.distKm || 0;
  const maxDist = Math.max(distA, distB, 0.5);
  const minDist = Math.min(distA, distB);
  const distRatio = minDist / maxDist;
  const distScore = distRatio >= 0.85 ? 1 : Math.max(0, (distRatio - 0.55) / 0.30);

  const loopPenalty = (Boolean(fpA.loop) !== Boolean(fpB.loop) && distRatio < 0.85) ? 0.12 : 0;
  const eleGap = (Number.isFinite(fpA.maxEle) && Number.isFinite(fpB.maxEle))
    ? Math.abs(/** @type {number} */ (fpA.maxEle) - /** @type {number} */ (fpB.maxEle))
    : 0;
  const elePenalty = eleGap > 650 ? 0.25 : 0;

  // Ascent similarity guard: prevent valley flat strolls (+120m) from matching ridge climbs (+1400m)
  const maxAsc = Math.max(fpA.asc || 0, fpB.asc || 0);
  const minAsc = Math.min(fpA.asc || 0, fpB.asc || 0);
  const ascRatio = maxAsc >= 300 ? (minAsc / maxAsc) : 1;
  const ascMismatch = maxAsc >= 300 && ascRatio < 0.45;
  const ascPenalty = ascMismatch ? 0.25 : 0;

  const exactRaw = Math.max(
    0,
    Math.min(1, coreSymOverlap * 0.55 + symOverlap * 0.30 + distScore * 0.15 - loopPenalty - elePenalty - ascPenalty),
  );

  // Bidirectional endpoint & mid-route fork guards: distinct trailhead valleys or contiguous divergent loops
  // stay in 'core' (same mountain) rather than collapsing into 'exact' (same route).
  const endpointForked = Math.min(covA.maxEndOffM, covB.maxEndOffM) > ENDPOINT_FORK_SPLIT_M;
  const bothDiverge = Math.min(covA.maxDistM, covB.maxDistM) >= 350
    && Math.max(covA.offRatio, covB.offRatio) >= 0.15;
  const hasForkBranch = (cov, isLoop) => {
    const runRatio = isLoop ? cov.maxRunRatio : cov.maxIntRunRatio;
    const runDistM = isLoop ? cov.maxRunDistM : cov.maxIntRunDistM;
    const peakM = isLoop ? cov.maxDistM : cov.maxIntDistM;
    const offR = isLoop ? cov.offRatio : cov.intOffRatio;
    return (runRatio >= 0.15 && runDistM >= 1000) || (peakM >= 500 && offR >= 0.15);
  };
  const midForked = bothDiverge || hasForkBranch(covA, Boolean(fpA.loop)) || hasForkBranch(covB, Boolean(fpB.loop));

  if (exactRaw >= 0.75 && distRatio >= 0.795 && symOverlap >= 0.60 && !elePenalty && !ascMismatch && !endpointForked && !midForked) {
    return {
      score: Math.round(exactRaw * 100),
      tier: 'exact',
      direction,
      avgErrorM,
    };
  }

  // Core mountain degradation: require meaningful overlap mileage + elevation/climb sanity
  // so a 3 km flat trailhead stroll never inherits a 50 km mountain traverse name.
  const overlapKmA = covA.all * distA;
  const overlapKmB = covB.all * distB;
  const maxOverlapKm = Math.max(overlapKmA, overlapKmB);
  const shortStrollAtEpicFoot = maxDist >= 20 && minDist < 6 && (ascRatio < 0.35 || subOverlap < 0.8);
  const hasMeaningfulOverlap = minDist >= 2.5
    && maxOverlapKm >= 2.0
    && !shortStrollAtEpicFoot
    && (subOverlap >= 0.55 || symOverlap >= 0.35);

  if (elePenalty === 0 && hasMeaningfulOverlap) {
    const coreRaw = Math.min(0.74, Math.max(symOverlap, subOverlap * 0.72));
    if (coreRaw >= 0.35) {
      return {
        score: Math.round(coreRaw * 100),
        tier: 'core',
        direction,
        avgErrorM,
      };
    }
  }

  return {
    score: Math.round(Math.max(0, exactRaw) * 100),
    tier: 'none',
    direction: 'none',
    avgErrorM,
  };
}
