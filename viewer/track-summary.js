// Track summary totals for the info box. Kept separate from gpx.js so GPX/KML/FIT parsers
// can all be dynamically imported on demand without pulling the GPX parser into the entry chunk.
import { createRouteModel } from './route-model.js';
import { findTrackGaps, movementSummary } from './track-analysis.js';

/**
 * @typedef {import('./types.js').ParsedTrack} ParsedTrack
 * @typedef {import('./types.js').TrackSummary} TrackSummary
 */

/** Totals for the info box. Distance is the track length, or the route length when there are no tracks. */
/** @param {ParsedTrack} gpx @param {ReturnType<typeof createRouteModel> | null} [routeModel] @returns {TrackSummary} */
export function summarize(gpx, routeModel = null) {
  let segmentCount = 0;
  let trackPointCount = 0;
  let lowest = Infinity;
  let highest = -Infinity;
  let trackStart = null;
  let trackEnd = null;
  let routeStart = null;
  let routeEnd = null;
  let waypointStart = null;
  let waypointEnd = null;
  const model = routeModel || createRouteModel(gpx);
  if (gpx.network) {
    const points = model.tracks.reduce((sum, line) => sum + line.points.length, 0);
    return {
      tracks: gpx.tracks.length,
      segments: model.tracks.length,
      routes: gpx.routes.length,
      waypoints: gpx.waypoints.length,
      areas: gpx.areas?.length || 0,
      points,
      distanceMeters: model.distanceMeters,
      start: null,
      end: null,
      durationSeconds: null,
      movingDurationSeconds: null,
      movingDistanceMeters: null,
      pausedSeconds: null,
      movingTimeSource: 'network',
      stops: 0,
      gaps: 0,
      gapEvents: 0,
      gapDistanceMeters: 0,
      anomalies: 0,
      anomalyEvents: 0,
      anomalyDistanceMeters: 0,
      elevation: false,
      network: true,
    };
  }
  for (const line of model.tracks) {
    segmentCount += 1;
    trackPointCount += line.points.length;
    for (const point of line.points) {
      const t = point.time;
      if (t instanceof Date && Number.isFinite(t.getTime())) {
        if (!trackStart || t < trackStart) trackStart = t;
        if (!trackEnd || t > trackEnd) trackEnd = t;
      }
      if (typeof point.ele !== 'number' || !Number.isFinite(point.ele)) continue;
      if (point.ele < lowest) lowest = point.ele;
      if (point.ele > highest) highest = point.ele;
    }
  }
  for (const line of model.routes) {
    for (const point of line.points) {
      const t = point.time;
      if (t instanceof Date && Number.isFinite(t.getTime())) {
        if (!routeStart || t < routeStart) routeStart = t;
        if (!routeEnd || t > routeEnd) routeEnd = t;
      }
    }
  }
  for (const point of gpx.waypoints) {
    const t = point.time;
    if (!(t instanceof Date && Number.isFinite(t.getTime()))) continue;
    if (!waypointStart || t < waypointStart) waypointStart = t;
    if (!waypointEnd || t > waypointEnd) waypointEnd = t;
  }

  const distance = model.distanceMeters;

  // Use the measured route first, without flattening its points into temporary arrays. Waypoint timestamps
  // often describe a planned stop and can sit outside the recording.
  const timeline = trackPointCount > 0 ? 'track' : model.routes.length > 0 ? 'route' : 'waypoint';
  const start = timeline === 'track' ? trackStart : timeline === 'route' ? routeStart : waypointStart;
  const end = timeline === 'track' ? trackEnd : timeline === 'route' ? routeEnd : waypointEnd;
  const movement = movementSummary(gpx.tracks);
  const gaps = findTrackGaps(gpx.tracks);
  const measuredDuration = start && end
    ? Math.round((end.getTime() - start.getTime()) / 1000)
    : null;
  const duration = typeof gpx.timeUsedSeconds === 'number' && Number.isFinite(gpx.timeUsedSeconds)
    ? Math.round(gpx.timeUsedSeconds)
    : measuredDuration;
  const metadataPause = typeof gpx.pauseSeconds === 'number' && Number.isFinite(gpx.pauseSeconds) && duration !== null
    ? Math.min(duration, Math.max(0, Math.round(gpx.pauseSeconds)))
    : null;
  const movingDuration = metadataPause !== null && duration !== null
    ? duration - metadataPause
    : movement.movingDurationSeconds;
  const pausedDuration = duration !== null && movingDuration !== null
    ? Math.max(0, duration - movingDuration)
    : movement.pausedSeconds;

  return {
    tracks: gpx.tracks.length,
    segments: segmentCount,
    routes: gpx.routes.length,
    waypoints: gpx.waypoints.length,
    areas: gpx.areas?.length || 0,
    points: trackPointCount,
    distanceMeters: distance,
    start,
    end,
    durationSeconds: duration,
    movingDurationSeconds: movingDuration,
    movingDistanceMeters: metadataPause !== null ? distance : movement.movingDistanceMeters,
    pausedSeconds: pausedDuration,
    movingTimeSource: metadataPause !== null ? 'metadata' : 'estimated',
    stops: movement.stops + movement.timeGaps,
    gaps: gaps.segmentCount,
    gapEvents: gaps.items.filter((item) => item.kind === 'segment').length,
    gapDistanceMeters: gaps.segmentDistanceMeters,
    anomalies: gaps.jumpCount,
    anomalyEvents: gaps.items.filter((item) => item.kind === 'jump').length,
    anomalyDistanceMeters: gaps.jumpDistanceMeters,
    elevation: Number.isFinite(lowest) && Number.isFinite(highest) && highest - lowest >= 1,
  };
}
