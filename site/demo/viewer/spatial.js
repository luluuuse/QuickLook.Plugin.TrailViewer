// A small static 2D k-d tree for the profile's waypoint lookup. The viewer has thousands of samples but
// usually few waypoints; scanning every sample for every pin was O(points × waypoints) and could stall a KML
// with many placemarks. The metric is deliberately the same raw degree-squared distance the old linear scan
// used, so this changes speed without changing which sample wins.

/** @typedef {import('./types.js?v=f794fad3').TrackPoint} TrackPoint */

function swap(arr, i, j) {
  const tmp = arr[i];
  arr[i] = arr[j];
  arr[j] = tmp;
}

/**
 * In-place quickselect partitioning indices[left..right] around kth smallest by (vals[idx], idx).
 * Uses deterministic pseudo-random median-of-three pivot + two-pointer partition to guarantee
 * O(N) expected time per level on all track geometries (sorted, closed loops, out-and-back, duplicates).
 */
function selectKth(indices, vals, left, right, k) {
  let lo = left;
  let hi = right;
  let rng = (((right - left + 1) ^ Math.imul(k + 1, 2654435761) ^ 0x9e3779b9) >>> 0) || 1;
  while (hi > lo) {
    const span = hi - lo + 1;
    let pivotPos;
    if (span >= 8) {
      rng ^= rng << 13; rng ^= rng >>> 17; rng ^= rng << 5;
      const a = lo + ((rng >>> 0) % span);
      rng ^= rng << 13; rng ^= rng >>> 17; rng ^= rng << 5;
      const b = lo + ((rng >>> 0) % span);
      rng ^= rng << 13; rng ^= rng >>> 17; rng ^= rng << 5;
      const c = lo + ((rng >>> 0) % span);
      const ia = indices[a]; const va = vals[ia];
      const ib = indices[b]; const vb = vals[ib];
      const ic = indices[c]; const vc = vals[ic];
      const ab = va < vb || (va === vb && ia < ib);
      const bc = vb < vc || (vb === vc && ib < ic);
      const ac = va < vc || (va === vc && ia < ic);
      if (ab) {
        pivotPos = bc ? b : (ac ? c : a);
      } else {
        pivotPos = !bc ? b : (!ac ? c : a);
      }
    } else {
      pivotPos = (lo + hi) >> 1;
    }

    const pivotIdx = indices[pivotPos];
    const pivotVal = vals[pivotIdx];
    if (pivotPos !== hi) swap(indices, pivotPos, hi);

    let i = lo;
    let j = hi - 1;
    for (;;) {
      while (i <= j) {
        const idx = indices[i];
        const v = vals[idx];
        if (v > pivotVal || (v === pivotVal && idx > pivotIdx)) break;
        i += 1;
      }
      while (j >= i) {
        const idx = indices[j];
        const v = vals[idx];
        if (v < pivotVal || (v === pivotVal && idx < pivotIdx)) break;
        j -= 1;
      }
      if (i >= j) break;
      swap(indices, i, j);
      i += 1;
      j -= 1;
    }
    swap(indices, i, hi);
    if (i === k) return;
    if (i < k) lo = i + 1;
    else hi = i - 1;
  }
}

function build(indices, lons, lats, left, right, depth) {
  if (left > right) return null;
  const isLon = (depth & 1) === 0;
  const axis = isLon ? 'lon' : 'lat';
  const middle = (left + right) >> 1;
  if (left < right) {
    selectKth(indices, isLon ? lons : lats, left, right, middle);
  }
  const idx = indices[middle];
  const leftNode = build(indices, lons, lats, left, middle - 1, depth + 1);
  const rightNode = build(indices, lons, lats, middle + 1, right, depth + 1);
  const lon = lons[idx];
  const lat = lats[idx];
  return {
    index: idx,
    axis,
    left: leftNode,
    right: rightNode,
    minLon: Math.min(lon, leftNode?.minLon ?? Infinity, rightNode?.minLon ?? Infinity),
    maxLon: Math.max(lon, leftNode?.maxLon ?? -Infinity, rightNode?.maxLon ?? -Infinity),
    minLat: Math.min(lat, leftNode?.minLat ?? Infinity, rightNode?.minLat ?? Infinity),
    maxLat: Math.max(lat, leftNode?.maxLat ?? -Infinity, rightNode?.maxLat ?? -Infinity),
  };
}

function normalizeLongitude(value) {
  return ((value + 180) % 360 + 360) % 360 - 180;
}

function longitudeRanges(west, east) {
  if (!Number.isFinite(west) || !Number.isFinite(east) || east - west >= 360) return [[-180, 180]];
  const start = normalizeLongitude(west);
  const end = normalizeLongitude(east);
  return start <= end ? [[start, end]] : [[start, 180], [-180, end]];
}

/**
 * @template {TrackPoint} T
 * @param {T[]} points
 * @returns {{
 *   nearest(target: Pick<TrackPoint, 'lat' | 'lon'>): T | null,
 *   within(bounds: { south: number, west: number, north: number, east: number }): T[]
 * }}
 */
export function createPointIndex(points) {
  const n = points.length;
  const lons = new Float64Array(n);
  const lats = new Float64Array(n);
  const rawIndices = new Int32Array(n);
  let validCount = 0;
  for (let i = 0; i < n; i += 1) {
    const pt = points[i];
    if (pt && Number.isFinite(pt.lat) && Number.isFinite(pt.lon)) {
      lons[i] = pt.lon;
      lats[i] = pt.lat;
      rawIndices[validCount] = i;
      validCount += 1;
    }
  }
  const root = validCount > 0 ? build(rawIndices, lons, lats, 0, validCount - 1, 0) : null;

  return {
    within(bounds) {
      const south = Math.min(bounds.south, bounds.north);
      const north = Math.max(bounds.south, bounds.north);
      const ranges = longitudeRanges(bounds.west, bounds.east);
      const found = [];
      const visit = (node) => {
        if (!node || node.maxLat < south || node.minLat > north) return;
        if (!ranges.some(([west, east]) => node.maxLon >= west && node.minLon <= east)) return;
        const point = points[node.index];
        if (point.lat >= south && point.lat <= north
          && ranges.some(([west, east]) => point.lon >= west && point.lon <= east)) {
          found.push(node.index);
        }
        visit(node.left);
        visit(node.right);
      };
      visit(root);
      return found.sort((a, b) => a - b).map((index) => points[index]);
    },
    nearest(target) {
      let bestIndex = -1;
      let bestDistance = Infinity;
      const wrapLonDelta = (lonA, lonB) => {
        let d = lonA - lonB;
        if (d > 180) d -= 360;
        else if (d < -180) d += 360;
        return d;
      };
      const minLonDistToBox = (lon, minLon, maxLon) => {
        if (lon >= minLon && lon <= maxLon) return 0;
        const dMin = Math.abs(wrapLonDelta(lon, minLon));
        const dMax = Math.abs(wrapLonDelta(lon, maxLon));
        return Math.min(dMin, dMax);
      };

      const visit = (node) => {
        if (!node) return;
        const point = points[node.index];
        const dLon = wrapLonDelta(point.lon, target.lon);
        const dLat = point.lat - target.lat;
        const distance = dLon * dLon + dLat * dLat;
        if (distance < bestDistance || (distance === bestDistance && node.index < bestIndex)) {
          bestDistance = distance;
          bestIndex = node.index;
        }

        const delta = node.axis === 'lon'
          ? wrapLonDelta(target.lon, point.lon)
          : (target.lat - point.lat);
        const near = delta < 0 ? node.left : node.right;
        const far = delta < 0 ? node.right : node.left;
        visit(near);
        if (!far) return;
        // Equal distances still matter: the old scan returned the earliest sample on a tie.
        const farMinAxisDist = node.axis === 'lon'
          ? minLonDistToBox(target.lon, far.minLon, far.maxLon)
          : (target.lat < far.minLat ? far.minLat - target.lat : (target.lat > far.maxLat ? target.lat - far.maxLat : 0));
        if (farMinAxisDist * farMinAxisDist <= bestDistance) visit(far);
      };

      visit(root);
      return bestIndex >= 0 ? points[bestIndex] : null;
    },
  };
}
