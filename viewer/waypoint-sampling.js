/**
 * Keeps pins that do not collide at the current zoom. Protected points are supplied first as occupied positions;
 * the remaining route-order points fill the gaps. Zooming changes the projections and therefore the sample.
 * @template T
 * @param {T[]} items
 * @param {(item: T) => { x: number, y: number } | null | undefined} project
 * @param {{ minDistance?: number, bounds?: { x: number, y: number } | null, margin?: number, occupied?: Array<{ x: number, y: number }> }} [options]
 */
export function sampleScreenPoints(items, project, {
  minDistance = 34,
  bounds = null,
  margin = 36,
  occupied = [],
} = {}) {
  const accepted = [];
  const placed = occupied.slice();
  for (const item of items) {
    const point = project(item);
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    if (bounds && (point.x < -margin || point.y < -margin
      || point.x > bounds.x + margin || point.y > bounds.y + margin)) continue;
    if (placed.some((other) => Math.hypot(point.x - other.x, point.y - other.y) < minDistance)) continue;
    accepted.push({ item, point });
    placed.push(point);
  }
  return accepted;
}
