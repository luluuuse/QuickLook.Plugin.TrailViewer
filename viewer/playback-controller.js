import { bearingDegrees } from './geo.js';

export const PLAYBACK_SPEEDS = Object.freeze([1, 2, 5, 10, 20]);

/**
 * Computes shortest signed angular delta in degrees in [-180, 180).
 * @param {number} fromDeg
 * @param {number} toDeg
 */
export function shortestAngleDelta(fromDeg, toDeg) {
  return ((((toDeg - fromDeg) % 360) + 540) % 360) - 180;
}

/**
 * Interpolates lat/lon at a target cumulative distance along sorted distance samples.
 * @param {Array<{ lat: number, lon: number, distanceMeters: number, ele?: number | null, time?: Date | null }>} samples
 * @param {number} targetMeters
 */
export function samplePositionAtDistance(samples, targetMeters) {
  if (!Array.isArray(samples) || samples.length === 0) return null;
  if (samples.length === 1 || targetMeters <= samples[0].distanceMeters) {
    return { lat: samples[0].lat, lon: samples[0].lon, index: 0, distanceMeters: samples[0].distanceMeters };
  }
  const lastIdx = samples.length - 1;
  if (targetMeters >= samples[lastIdx].distanceMeters) {
    return { lat: samples[lastIdx].lat, lon: samples[lastIdx].lon, index: lastIdx, distanceMeters: samples[lastIdx].distanceMeters };
  }
  let lo = 0;
  let hi = lastIdx;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].distanceMeters <= targetMeters) lo = mid;
    else hi = mid;
  }
  const a = samples[lo];
  const b = samples[hi];
  const span = b.distanceMeters - a.distanceMeters;
  const ratio = span > 0 ? Math.max(0, Math.min(1, (targetMeters - a.distanceMeters) / span)) : 0;
  return {
    lat: a.lat + (b.lat - a.lat) * ratio,
    lon: a.lon + (b.lon - a.lon) * ratio,
    index: ratio >= 0.5 ? hi : lo,
    distanceMeters: targetMeters,
  };
}

/**
 * Pure, DOM-free track playback engine driving 2D/3D/profile synchronization.
 * @param {{
 *   samples?: Array<{ lat: number, lon: number, distanceMeters: number, ele?: number | null, time?: Date | null }>,
 *   onFrame?: (frame: any) => void,
 *   onStateChange?: (state: any) => void,
 *   raf?: (cb: (ts: number) => void) => number,
 *   cancelRaf?: (id: number) => void,
 *   now?: () => number,
 * }} [options]
 */
export function createPlaybackController(options = {}) {
  const scheduleFrame = options.raf || ((cb) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(cb) : 0));
  const cancelFrame = options.cancelRaf || ((id) => { if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id); });
  const nowFn = options.now || (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
  const onFrame = typeof options.onFrame === 'function' ? options.onFrame : () => {};
  const onStateChange = typeof options.onStateChange === 'function' ? options.onStateChange : () => {};

  let samples = [];
  let totalDistanceMeters = 0;
  let baseDurationSeconds = 40;
  let lookaheadMeters = 50;
  let camLookaheadMeters = 180;
  let distanceMeters = 0;
  /** @type {'idle' | 'playing' | 'paused'} */
  let status = 'idle';
  let speedIndex = 0;
  let follow = false;
  let rafId = 0;
  let lastTickMs = 0;
  let smoothedBearing = null;
  let camLat = null;
  let camLon = null;
  let camBearing = null;
  const MAX_CAM_TURN_DEG_PER_SEC = 28;

  function configureSamples(nextSamples) {
    samples = [];
    if (Array.isArray(nextSamples)) {
      for (const s of nextSamples) {
        const dist = Number.isFinite(s?.distanceMeters) ? s.distanceMeters : s?.along;
        if (Number.isFinite(s?.lat) && Number.isFinite(s?.lon) && Number.isFinite(dist)) {
          samples.push({ ...s, distanceMeters: dist });
        }
      }
    }
    totalDistanceMeters = samples.length >= 2 ? samples[samples.length - 1].distanceMeters : 0;
    // Scale 1x duration smoothly from 20s (short tracks) to 75s (100km+ ultras)
    const km = Math.max(0.5, totalDistanceMeters / 1000);
    baseDurationSeconds = Math.max(20, Math.min(75, 18 + Math.sqrt(km) * 6));
    lookaheadMeters = Math.max(30, Math.min(80, totalDistanceMeters * 0.008));
    camLookaheadMeters = Math.max(120, Math.min(320, totalDistanceMeters * 0.02));
  }

  function rawBearingAt(distMeters, aheadSpan) {
    if (samples.length < 2 || totalDistanceMeters <= 0) return null;
    const curr = samplePositionAtDistance(samples, distMeters);
    const aheadDist = Math.min(totalDistanceMeters, distMeters + aheadSpan);
    const behindDist = Math.max(0, distMeters - aheadSpan);
    const target = aheadDist > distMeters + 1
      ? samplePositionAtDistance(samples, aheadDist)
      : curr;
    const origin = aheadDist > distMeters + 1
      ? curr
      : samplePositionAtDistance(samples, behindDist);
    if (!origin || !target) return null;
    const raw = bearingDegrees(origin, target);
    return Number.isFinite(raw) ? (raw + 360) % 360 : null;
  }

  function computeBearingAt(distMeters, dtSec) {
    const raw = rawBearingAt(distMeters, lookaheadMeters);
    if (raw === null) return smoothedBearing ?? 0;
    if (smoothedBearing === null || !(dtSec > 0)) {
      smoothedBearing = raw;
      return smoothedBearing;
    }
    const alpha = 1 - Math.exp(-Math.min(0.25, dtSec) * 5.5);
    smoothedBearing = (smoothedBearing + shortestAngleDelta(smoothedBearing, raw) * alpha + 360) % 360;
    return smoothedBearing;
  }

  function computeCameraPose(pos, distMeters, dtSec) {
    const clampedDt = Math.min(0.25, Math.max(0, dtSec || 0));
    if (camLat === null || camLon === null || !(clampedDt > 0)) {
      camLat = pos.lat;
      camLon = pos.lon;
    } else {
      const posAlpha = 1 - Math.exp(-clampedDt * 2.8);
      camLat += (pos.lat - camLat) * posAlpha;
      camLon += (pos.lon - camLon) * posAlpha;
    }
    const rawCam = rawBearingAt(distMeters, camLookaheadMeters);
    if (rawCam !== null) {
      if (camBearing === null || !(clampedDt > 0)) {
        camBearing = rawCam;
      } else {
        const delta = shortestAngleDelta(camBearing, rawCam);
        const damped = delta * (1 - Math.exp(-clampedDt * 1.1));
        const maxStep = MAX_CAM_TURN_DEG_PER_SEC * clampedDt;
        const step = Math.max(-maxStep, Math.min(maxStep, damped));
        camBearing = (camBearing + step + 360) % 360;
      }
    }
    return {
      camLat: camLat ?? pos.lat,
      camLon: camLon ?? pos.lon,
      camBearingDeg: camBearing ?? (smoothedBearing ?? 0),
    };
  }

  function resetCameraSmoothing() {
    smoothedBearing = null;
    camLat = null;
    camLon = null;
    camBearing = null;
  }

  function getState() {
    return {
      status,
      speed: PLAYBACK_SPEEDS[speedIndex],
      follow,
      distanceMeters,
      totalDistanceMeters,
      canPlay: samples.length >= 2 && totalDistanceMeters > 0,
    };
  }

  function emitState() {
    onStateChange(getState());
  }

  function emitFrame(dtSec = 0) {
    if (samples.length < 2 || totalDistanceMeters <= 0) return;
    const pos = samplePositionAtDistance(samples, distanceMeters);
    if (!pos) return;
    const bearingDeg = computeBearingAt(distanceMeters, dtSec);
    const camPose = computeCameraPose(pos, distanceMeters, dtSec);
    onFrame({
      distanceMeters,
      totalDistanceMeters,
      progress: totalDistanceMeters > 0 ? distanceMeters / totalDistanceMeters : 0,
      lat: pos.lat,
      lon: pos.lon,
      bearingDeg,
      camLat: camPose.camLat,
      camLon: camPose.camLon,
      camBearingDeg: camPose.camBearingDeg,
      sampleIndex: pos.index,
      status,
      speed: PLAYBACK_SPEEDS[speedIndex],
      follow,
    });
  }

  function cancelLoop() {
    if (rafId) {
      cancelFrame(rafId);
      rafId = 0;
    }
  }

  function tick(ts) {
    rafId = 0;
    if (status !== 'playing') return;
    const now = Number.isFinite(ts) ? ts : nowFn();
    const dtSec = lastTickMs > 0 ? Math.min(0.15, Math.max(0, (now - lastTickMs) / 1000)) : 0;
    lastTickMs = now;
    const metersPerSec = (totalDistanceMeters / baseDurationSeconds) * PLAYBACK_SPEEDS[speedIndex];
    const nextDist = distanceMeters + metersPerSec * dtSec;
    if (nextDist >= totalDistanceMeters) {
      distanceMeters = totalDistanceMeters;
      status = 'paused';
      emitFrame(dtSec);
      emitState();
      return;
    }
    distanceMeters = nextDist;
    emitFrame(dtSec);
    rafId = scheduleFrame(tick);
  }

  function play() {
    if (samples.length < 2 || totalDistanceMeters <= 0) return false;
    if (status === 'playing') return true;
    if (distanceMeters >= totalDistanceMeters) {
      distanceMeters = 0;
      resetCameraSmoothing();
    }
    status = 'playing';
    lastTickMs = nowFn();
    emitFrame(0);
    emitState();
    cancelLoop();
    rafId = scheduleFrame(tick);
    return true;
  }

  function pause() {
    if (status !== 'playing') return false;
    cancelLoop();
    status = 'paused';
    emitState();
    return true;
  }

  function toggle() {
    return status === 'playing' ? pause() : play();
  }

  function stop() {
    cancelLoop();
    const wasActive = status !== 'idle' || distanceMeters !== 0;
    status = 'idle';
    distanceMeters = 0;
    resetCameraSmoothing();
    if (wasActive) emitState();
  }

  function seek(nextMeters, { emit = true } = {}) {
    if (samples.length < 2 || totalDistanceMeters <= 0) return;
    distanceMeters = Math.max(0, Math.min(totalDistanceMeters, Number(nextMeters) || 0));
    resetCameraSmoothing();
    if (status === 'idle' && distanceMeters > 0) status = 'paused';
    if (emit) {
      emitFrame(0);
      emitState();
    }
  }

  function setSpeed(multiplier) {
    const idx = PLAYBACK_SPEEDS.indexOf(Number(multiplier));
    if (idx < 0 || idx === speedIndex) return;
    speedIndex = idx;
    emitState();
  }

  function cycleSpeed() {
    speedIndex = (speedIndex + 1) % PLAYBACK_SPEEDS.length;
    emitState();
    return PLAYBACK_SPEEDS[speedIndex];
  }

  function stepSpeed(delta) {
    const next = Math.max(0, Math.min(PLAYBACK_SPEEDS.length - 1, speedIndex + (delta > 0 ? 1 : -1)));
    if (next === speedIndex) return PLAYBACK_SPEEDS[speedIndex];
    speedIndex = next;
    emitState();
    return PLAYBACK_SPEEDS[speedIndex];
  }

  function setFollow(enabled) {
    const next = Boolean(enabled);
    if (next === follow) return;
    follow = next;
    if (next) resetCameraSmoothing();
    emitState();
    if (status !== 'idle') emitFrame(0);
  }

  function toggleFollow() {
    setFollow(!follow);
    return follow;
  }

  function setSamples(nextSamples) {
    cancelLoop();
    configureSamples(nextSamples);
    status = 'idle';
    distanceMeters = 0;
    resetCameraSmoothing();
    emitState();
  }

  function destroy() {
    cancelLoop();
    status = 'idle';
    samples = [];
    totalDistanceMeters = 0;
    distanceMeters = 0;
    resetCameraSmoothing();
  }

  configureSamples(options.samples || []);

  return {
    play,
    pause,
    toggle,
    stop,
    seek,
    setSpeed,
    cycleSpeed,
    stepSpeed,
    setFollow,
    toggleFollow,
    setSamples,
    getState,
    destroy,
  };
}
