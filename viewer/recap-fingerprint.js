// Compact, adaptive-resolution route geometry fingerprint & bidirectional point-to-segment matcher
// for Annual Trail Recap (high-precision local matching + 200m anonymization helper for future cloud sharing).

import { distanceMeters } from './geo.js';

export const FINGERPRINT_ALLOWED_COUNTS = [16, 24, 32];
export const LOCAL_GRID_DEG = 0.0005; // ~55m local precision
export const ANON_GRID_DEG = 0.002; // ~200m cloud-upload anonymization
const MAX_STEP_METERS = 1500; // isolate vehicle/transit gaps (>1.5 km jump)
const MIN_ROUTE_METERS = 300;
const BBOX_PAD_DEG = 0.025; // ~2.8 km fast bounding-box filter
const FULL_MATCH_DIST_M = 180;
const ZERO_MATCH_DIST_M = 700;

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

function quantizeCoord(val, gridDeg, decimals) {
  const q = Math.round(val / gridDeg) * gridDeg;
  return Number(q.toFixed(decimals));
}

function choosePointCount(distKm) {
  if (distKm >= 80) return 32;
  if (distKm >= 35) return 24;
  return 16;
}

/**
 * Extract an adaptive-resolution (16 / 24 / 32 points) equidistant geometry fingerprint from cleaned track points.
 * Uses ~55m local precision and isolates transit gaps (>1.5 km jumps) so false chords are never synthesized.
 * @param {Array<{ lat: number, lon: number, segId?: number }>} points
 * @param {{ distanceMeters?: number, ascent?: number, maxEle?: number | null, isLoop?: boolean }} [meta]
 * @returns {RouteFingerprint | null}
 */
export function extractRouteFingerprint(points, meta = {}) {
  if (!Array.isArray(points) || points.length < 2) return null;

  /** @type {number[]} */
  const cumDist = [0];
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1];
    const curr = points[i];
    const segChanged = prev.segId !== undefined && curr.segId !== undefined && prev.segId !== curr.segId;
    const d = segChanged ? 0 : distanceMeters(prev, curr);
    if (Number.isFinite(d) && d > 0 && d <= MAX_STEP_METERS) {
      total += d;
    }
    cumDist.push(total);
  }

  const effectiveDist = Number.isFinite(meta.distanceMeters) && /** @type {number} */ (meta.distanceMeters) > 0
    ? /** @type {number} */ (meta.distanceMeters)
    : total;
  if (total < MIN_ROUTE_METERS && effectiveDist < MIN_ROUTE_METERS) return null;

  const distKm = Number((effectiveDist / 1000).toFixed(1));
  const count = choosePointCount(distKm);

  /** @type {number[]} */
  const pts = [];
  const lastIdx = points.length - 1;
  let segIdx = 0;
  for (let k = 0; k < count; k += 1) {
    const target = total > 0 ? (total * k) / (count - 1) : 0;
    let lat = points[0].lat;
    let lon = points[0].lon;
    if (total <= 0) {
      const idx = Math.min(lastIdx, Math.round((lastIdx * k) / (count - 1)));
      lat = points[idx].lat;
      lon = points[idx].lon;
    } else if (k === count - 1) {
      lat = points[lastIdx].lat;
      lon = points[lastIdx].lon;
    } else {
      while (segIdx < lastIdx - 1 && cumDist[segIdx + 1] < target) {
        segIdx += 1;
      }
      const d0 = cumDist[segIdx];
      const d1 = cumDist[segIdx + 1];
      const span = d1 - d0;
      if (span > 1e-6) {
        const t = Math.max(0, Math.min(1, (target - d0) / span));
        lat = points[segIdx].lat + (points[segIdx + 1].lat - points[segIdx].lat) * t;
        lon = points[segIdx].lon + (points[segIdx + 1].lon - points[segIdx].lon) * t;
      } else {
        lat = points[segIdx].lat;
        lon = points[segIdx].lon;
      }
    }
    pts.push(quantizeCoord(lat, LOCAL_GRID_DEG, 4), quantizeCoord(lon, LOCAL_GRID_DEG, 4));
  }

  return {
    pts,
    distKm,
    asc: Math.max(0, Math.round(Number(meta.ascent) || 0)),
    maxEle: Number.isFinite(meta.maxEle) ? Math.round(/** @type {number} */ (meta.maxEle)) : null,
    loop: Boolean(meta.isLoop),
  };
}

/**
 * Produce a 200m-quantized privacy-preserving copy of a route fingerprint for optional cloud sharing.
 * @param {RouteFingerprint | null | undefined} fp
 * @returns {RouteFingerprint | null}
 */
export function anonymizeRouteFingerprint(fp) {
  const norm = normalizeRouteFingerprint(fp);
  if (!norm) return null;
  return {
    ...norm,
    pts: norm.pts.map((v) => quantizeCoord(v, ANON_GRID_DEG, 3)),
  };
}

/**
 * Validate and normalize a deserialized route fingerprint object (supports 16 / 24 / 32 points).
 * @param {any} raw
 * @returns {RouteFingerprint | null}
 */
export function normalizeRouteFingerprint(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const rawPts = raw.pts;
  if (!Array.isArray(rawPts) || !FINGERPRINT_ALLOWED_COUNTS.includes(rawPts.length / 2)) return null;
  /** @type {number[]} */
  const pts = [];
  for (let i = 0; i < rawPts.length; i += 2) {
    const lat = Number(rawPts[i]);
    const lon = Number(rawPts[i + 1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
    pts.push(Number(lat.toFixed(4)), Number(lon.toFixed(4)));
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

function distToSoftScore(distM) {
  if (distM <= FULL_MATCH_DIST_M) return 1;
  if (distM >= ZERO_MATCH_DIST_M) return 0;
  return (ZERO_MATCH_DIST_M - distM) / (ZERO_MATCH_DIST_M - FULL_MATCH_DIST_M);
}

/**
 * Compute point-to-polyline coverage of srcPts against dstPts (skipping transit gap chords).
 */
function coverageScores(srcPts, dstPts, dstDistKm, cosLat) {
  const nSrc = srcPts.length / 2;
  const nDst = dstPts.length / 2;
  const nominalStepM = ((dstDistKm || 1) * 1000) / Math.max(1, nDst - 1);
  const maxValidSegM = Math.max(2200, nominalStepM * 2.4);

  /** @type {boolean[]} */
  const segValid = new Array(Math.max(0, nDst - 1));
  for (let j = 0; j < nDst - 1; j += 1) {
    const segLen = fastDistM(dstPts[j * 2], dstPts[j * 2 + 1], dstPts[(j + 1) * 2], dstPts[(j + 1) * 2 + 1], cosLat);
    segValid[j] = segLen <= maxValidSegM;
  }

  /** @type {number[]} */
  const scores = new Array(nSrc);
  let sum = 0;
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
    const sc = distToSoftScore(minD);
    scores[i] = sc;
    sum += sc;
  }

  scores.sort((a, b) => b - a);
  const coreCount = Math.max(1, Math.round(nSrc * 0.82));
  let coreSum = 0;
  for (let i = 0; i < coreCount; i += 1) coreSum += scores[i];
  return {
    all: sum / nSrc,
    core: coreSum / coreCount,
  };
}

function trimmedSequenceDistM(ptsA, ptsB, reverse, cosLat) {
  const nA = ptsA.length / 2;
  const nB = ptsB.length / 2;
  /** @type {number[]} */
  const dists = new Array(nA);
  for (let i = 0; i < nA; i += 1) {
    const mapped = Math.round((i / Math.max(1, nA - 1)) * (nB - 1));
    const j = reverse ? (nB - 1 - mapped) : mapped;
    dists[i] = fastDistM(ptsA[i * 2], ptsA[i * 2 + 1], ptsB[j * 2], ptsB[j * 2 + 1], cosLat);
  }
  dists.sort((a, b) => a - b);
  const coreCount = Math.max(1, Math.round(nA * 0.82));
  let sum = 0;
  for (let i = 0; i < coreCount; i += 1) sum += dists[i];
  return sum / coreCount;
}

function computeLatSpan(pts) {
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (let i = 0; i < pts.length; i += 2) {
    if (pts[i] < minLat) minLat = pts[i];
    if (pts[i] > maxLat) maxLat = pts[i];
  }
  return { minLat, maxLat };
}

/**
 * Compare two adaptive route fingerprints with point-to-segment distance, forward/reverse alignment,
 * ascent/elevation guards, and two-tier classification ('exact' route match vs 'core' mountain overlap vs 'none').
 * @param {RouteFingerprint | null | undefined} fpA
 * @param {RouteFingerprint | null | undefined} fpB
 * @returns {FingerprintMatchResult}
 */
export function matchRouteFingerprints(fpA, fpB) {
  if (!fpA?.pts || !fpB?.pts
    || !FINGERPRINT_ALLOWED_COUNTS.includes(fpA.pts.length / 2)
    || !FINGERPRINT_ALLOWED_COUNTS.includes(fpB.pts.length / 2)) {
    return { score: 0, tier: 'none', direction: 'none', avgErrorM: Infinity };
  }

  const latA = computeLatSpan(fpA.pts);
  const latB = computeLatSpan(fpB.pts);
  if (latA.maxLat + BBOX_PAD_DEG < latB.minLat || latB.maxLat + BBOX_PAD_DEG < latA.minLat) {
    return { score: 0, tier: 'none', direction: 'none', avgErrorM: Infinity };
  }

  const midLat = (latA.minLat + latA.maxLat + latB.minLat + latB.maxLat) * 0.25;
  const cosLat = Math.max(0.05, Math.cos((midLat * Math.PI) / 180));

  // Quick antimeridian-safe center distance rejection before O(N*M) segment scan
  const maxSpanM = (Math.max(fpA.distKm || 1, fpB.distKm || 1) * 1000) * 0.65 + 3500;
  const midIdxA = Math.floor(fpA.pts.length / 4) * 2;
  const midIdxB = Math.floor(fpB.pts.length / 4) * 2;
  const centerDistM = fastDistM(fpA.pts[midIdxA], fpA.pts[midIdxA + 1], fpB.pts[midIdxB], fpB.pts[midIdxB + 1], cosLat);
  if (centerDistM > maxSpanM * 2) {
    return { score: 0, tier: 'none', direction: 'none', avgErrorM: Infinity };
  }

  const covA = coverageScores(fpA.pts, fpB.pts, fpB.distKm, cosLat);
  const covB = coverageScores(fpB.pts, fpA.pts, fpA.distKm, cosLat);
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

  if (exactRaw >= 0.75 && distRatio >= 0.795 && symOverlap >= 0.60 && !ascMismatch) {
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
