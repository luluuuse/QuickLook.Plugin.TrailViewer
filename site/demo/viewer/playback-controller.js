import { bearingDegrees } from './geo.js?v=84f55edf';

export const PLAYBACK_SPEEDS = Object.freeze([0.5, 1, 2, 4, 8]);
const DEFAULT_SPEED_INDEX = 1; // 1x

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
export function samplePositionAtDistance(samples, targetMeters, hintIndex = -1) {
  if (!Array.isArray(samples) || samples.length === 0) return null;
  if (samples.length === 1 || targetMeters <= samples[0].distanceMeters) {
    return {
      lat: samples[0].lat,
      lon: samples[0].lon,
      ele: Number.isFinite(samples[0].ele) ? samples[0].ele : null,
      time: samples[0].time instanceof Date ? samples[0].time : null,
      index: 0,
      distanceMeters: samples[0].distanceMeters,
    };
  }
  const lastIdx = samples.length - 1;
  if (targetMeters >= samples[lastIdx].distanceMeters) {
    return {
      lat: samples[lastIdx].lat,
      lon: samples[lastIdx].lon,
      ele: Number.isFinite(samples[lastIdx].ele) ? samples[lastIdx].ele : null,
      time: samples[lastIdx].time instanceof Date ? samples[lastIdx].time : null,
      index: lastIdx,
      distanceMeters: samples[lastIdx].distanceMeters,
    };
  }
  let lo = 0;
  let hi = lastIdx;
  if (hintIndex >= 0 && hintIndex < lastIdx) {
    if (samples[hintIndex].distanceMeters <= targetMeters) {
      let cur = hintIndex;
      const limit = Math.min(lastIdx - 1, hintIndex + 8);
      while (cur < limit && samples[cur + 1].distanceMeters <= targetMeters) cur += 1;
      if (samples[cur + 1].distanceMeters >= targetMeters) {
        lo = cur;
        hi = cur + 1;
      } else {
        lo = cur;
      }
    } else {
      let cur = hintIndex;
      const limit = Math.max(0, hintIndex - 8);
      while (cur > limit && samples[cur].distanceMeters > targetMeters) cur -= 1;
      if (samples[cur].distanceMeters <= targetMeters) {
        lo = cur;
        hi = cur + 1;
      } else {
        hi = cur;
      }
    }
  }
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].distanceMeters <= targetMeters) lo = mid;
    else hi = mid;
  }
  const a = samples[lo];
  const b = samples[hi];
  const span = b.distanceMeters - a.distanceMeters;
  const ratio = span > 0 ? Math.max(0, Math.min(1, (targetMeters - a.distanceMeters) / span)) : 0;
  const aEle = typeof a.ele === 'number' && Number.isFinite(a.ele) ? a.ele : null;
  const bEle = typeof b.ele === 'number' && Number.isFinite(b.ele) ? b.ele : null;
  const ele = aEle !== null && bEle !== null
    ? aEle + (bEle - aEle) * ratio
    : (aEle !== null ? aEle : bEle);
  const time = a.time instanceof Date && b.time instanceof Date
    ? new Date(a.time.getTime() + (b.time.getTime() - a.time.getTime()) * ratio)
    : (a.time instanceof Date ? a.time : (b.time instanceof Date ? b.time : null));
  return {
    lat: a.lat + (b.lat - a.lat) * ratio,
    lon: a.lon + (b.lon - a.lon) * ratio,
    ele,
    time,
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
  let baseDurationSeconds = 50;
  let lookaheadMeters = 50;
  let camLookaheadMeters = 180;
  let gradeHalfSpanMeters = 25;
  let distanceMeters = 0;
  /** @type {'idle' | 'playing' | 'paused'} */
  let status = 'idle';
  let speedIndex = DEFAULT_SPEED_INDEX;
  /** @type {1 | -1} */
  let direction = 1;
  let follow = false;
  let loop = false;
  let rafId = 0;
  let lastTickMs = 0;
  let lastSampleIdx = -1;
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
    lastSampleIdx = -1;
    // Scale 1x duration smoothly from 30s (short tracks) to 120s (100km+ ultras)
    const km = Math.max(0.5, totalDistanceMeters / 1000);
    baseDurationSeconds = Math.max(30, Math.min(120, 18 + Math.sqrt(km) * 10));
    lookaheadMeters = Math.max(30, Math.min(80, totalDistanceMeters * 0.008));
    camLookaheadMeters = Math.max(120, Math.min(320, totalDistanceMeters * 0.02));
    gradeHalfSpanMeters = Math.max(15, Math.min(45, totalDistanceMeters * 0.004));
  }

  function computeGradeAt(distMeters, hintIdx = -1) {
    if (samples.length < 2 || totalDistanceMeters <= 0) return null;
    const dA = Math.max(0, distMeters - gradeHalfSpanMeters);
    const dB = Math.min(totalDistanceMeters, distMeters + gradeHalfSpanMeters);
    const run = dB - dA;
    if (!(run > 1)) return null;
    const pA = samplePositionAtDistance(samples, dA, hintIdx);
    const pB = samplePositionAtDistance(samples, dB, hintIdx);
    if (!pA || !pB || typeof pA.ele !== 'number' || !Number.isFinite(pA.ele) || typeof pB.ele !== 'number' || !Number.isFinite(pB.ele)) return null;
    return Math.max(-0.99, Math.min(0.99, (pB.ele - pA.ele) / run));
  }

  /**
   * @param {number} distMeters
   * @param {number} aheadSpan
   * @param {number} [dir]
   * @param {any} [currPos]
   * @param {number} [hintIdx]
   */
  function rawBearingAt(distMeters, aheadSpan, dir = direction, currPos = null, hintIdx = -1) {
    if (samples.length < 2 || totalDistanceMeters <= 0) return null;
    const curr = currPos || samplePositionAtDistance(samples, distMeters, hintIdx);
    const idx = curr ? curr.index : hintIdx;
    if (dir < 0) {
      const behindDist = Math.max(0, distMeters - aheadSpan);
      const aheadDist = Math.min(totalDistanceMeters, distMeters + aheadSpan);
      const target = distMeters - behindDist > 1
        ? samplePositionAtDistance(samples, behindDist, idx)
        : curr;
      const origin = distMeters - behindDist > 1
        ? curr
        : samplePositionAtDistance(samples, aheadDist, idx);
      if (!origin || !target) return null;
      const raw = bearingDegrees(origin, target);
      return Number.isFinite(raw) ? (raw + 360) % 360 : null;
    }
    const aheadDist = Math.min(totalDistanceMeters, distMeters + aheadSpan);
    const behindDist = Math.max(0, distMeters - aheadSpan);
    const target = aheadDist > distMeters + 1
      ? samplePositionAtDistance(samples, aheadDist, idx)
      : curr;
    const origin = aheadDist > distMeters + 1
      ? curr
      : samplePositionAtDistance(samples, behindDist, idx);
    if (!origin || !target) return null;
    const raw = bearingDegrees(origin, target);
    return Number.isFinite(raw) ? (raw + 360) % 360 : null;
  }

  /**
   * @param {number} distMeters
   * @param {number} dtSec
   * @param {any} [currPos]
   */
  function computeBearingAt(distMeters, dtSec, currPos = null) {
    const raw = rawBearingAt(distMeters, lookaheadMeters, direction, currPos, lastSampleIdx);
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
    const rawCam = rawBearingAt(distMeters, camLookaheadMeters, direction, pos, lastSampleIdx);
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
    const speed = PLAYBACK_SPEEDS[speedIndex];
    return {
      status,
      speed,
      direction,
      signedSpeed: direction * speed,
      follow,
      loop,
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
    const pos = samplePositionAtDistance(samples, distanceMeters, lastSampleIdx);
    if (!pos) return;
    lastSampleIdx = pos.index;
    const bearingDeg = computeBearingAt(distanceMeters, dtSec, pos);
    const camPose = computeCameraPose(pos, distanceMeters, dtSec);
    const grade = computeGradeAt(distanceMeters, lastSampleIdx);
    onFrame({
      distanceMeters,
      totalDistanceMeters,
      progress: totalDistanceMeters > 0 ? distanceMeters / totalDistanceMeters : 0,
      lat: pos.lat,
      lon: pos.lon,
      ele: pos.ele,
      grade,
      time: pos.time,
      bearingDeg,
      camLat: camPose.camLat,
      camLon: camPose.camLon,
      camBearingDeg: camPose.camBearingDeg,
      sampleIndex: pos.index,
      status,
      speed: PLAYBACK_SPEEDS[speedIndex],
      direction,
      signedSpeed: direction * PLAYBACK_SPEEDS[speedIndex],
      follow,
      loop,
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
    const dtSec = lastTickMs > 0 ? Math.min(0.06, Math.max(0, (now - lastTickMs) / 1000)) : 0;
    lastTickMs = now;
    const metersPerSec = (totalDistanceMeters / baseDurationSeconds) * PLAYBACK_SPEEDS[speedIndex];
    const nextDist = distanceMeters + direction * metersPerSec * dtSec;
    if (direction > 0 && nextDist >= totalDistanceMeters) {
      if (loop) {
        distanceMeters = 0;
        resetCameraSmoothing();
        emitFrame(0);
        emitState();
        rafId = scheduleFrame(tick);
        return;
      }
      distanceMeters = totalDistanceMeters;
      status = 'paused';
      emitFrame(dtSec);
      emitState();
      return;
    }
    if (direction < 0 && nextDist <= 0) {
      if (loop) {
        distanceMeters = totalDistanceMeters;
        resetCameraSmoothing();
        emitFrame(0);
        emitState();
        rafId = scheduleFrame(tick);
        return;
      }
      distanceMeters = 0;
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
    if (direction > 0 && distanceMeters >= totalDistanceMeters) {
      distanceMeters = 0;
      resetCameraSmoothing();
    } else if (direction < 0 && distanceMeters <= 0) {
      distanceMeters = totalDistanceMeters;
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

  function shuttleForward() {
    if (samples.length < 2 || totalDistanceMeters <= 0) return false;
    if (status !== 'playing') {
      if (direction !== 1) smoothedBearing = null;
      direction = 1;
      speedIndex = DEFAULT_SPEED_INDEX;
      if (distanceMeters >= totalDistanceMeters - 0.5) {
        distanceMeters = 0;
        resetCameraSmoothing();
      }
      return play();
    }
    if (direction > 0) {
      if (speedIndex < PLAYBACK_SPEEDS.length - 1) {
        speedIndex += 1;
        emitState();
      }
      return true;
    }
    // Currently reversing: decelerate down to -1x, then flip to +1x
    if (speedIndex > DEFAULT_SPEED_INDEX) {
      speedIndex -= 1;
    } else {
      direction = 1;
      speedIndex = DEFAULT_SPEED_INDEX;
      smoothedBearing = null;
      emitFrame(0);
    }
    emitState();
    return true;
  }

  function shuttleReverse() {
    if (samples.length < 2 || totalDistanceMeters <= 0) return false;
    if (status !== 'playing') {
      if (direction !== -1) smoothedBearing = null;
      direction = -1;
      speedIndex = DEFAULT_SPEED_INDEX;
      if (distanceMeters <= 0.5) {
        distanceMeters = totalDistanceMeters;
        resetCameraSmoothing();
      }
      return play();
    }
    if (direction < 0) {
      if (speedIndex < PLAYBACK_SPEEDS.length - 1) {
        speedIndex += 1;
        emitState();
      }
      return true;
    }
    // Currently going forward: decelerate down to +1x, then flip to -1x
    if (speedIndex > DEFAULT_SPEED_INDEX) {
      speedIndex -= 1;
    } else {
      direction = -1;
      speedIndex = DEFAULT_SPEED_INDEX;
      smoothedBearing = null;
      emitFrame(0);
    }
    emitState();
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
    const wasActive = status !== 'idle' || distanceMeters !== 0 || direction !== 1 || speedIndex !== DEFAULT_SPEED_INDEX;
    status = 'idle';
    distanceMeters = 0;
    lastSampleIdx = -1;
    direction = 1;
    speedIndex = DEFAULT_SPEED_INDEX;
    resetCameraSmoothing();
    if (wasActive) emitState();
  }

  function seek(nextMeters, { emit = true } = {}) {
    if (samples.length < 2 || totalDistanceMeters <= 0) return;
    distanceMeters = Math.max(0, Math.min(totalDistanceMeters, Number(nextMeters) || 0));
    lastSampleIdx = -1;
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

  function restart() {
    if (samples.length < 2 || totalDistanceMeters <= 0) return;
    distanceMeters = 0;
    direction = 1;
    resetCameraSmoothing();
    if (status === 'idle') status = 'paused';
    emitFrame(0);
    emitState();
  }

  function stepByRatio(deltaRatio) {
    if (samples.length < 2 || totalDistanceMeters <= 0) return;
    const nextDist = Math.max(0, Math.min(totalDistanceMeters, distanceMeters + totalDistanceMeters * deltaRatio));
    seek(nextDist);
  }

  function setLoop(enabled) {
    const next = Boolean(enabled);
    if (next === loop) return;
    loop = next;
    emitState();
  }

  function toggleLoop() {
    setLoop(!loop);
    return loop;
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
    direction = 1;
    speedIndex = DEFAULT_SPEED_INDEX;
    resetCameraSmoothing();
    emitState();
  }

  function emitCurrentFrame() {
    if (status === 'idle') return false;
    emitFrame(0);
    return true;
  }

  function destroy() {
    cancelLoop();
    status = 'idle';
    samples = [];
    totalDistanceMeters = 0;
    distanceMeters = 0;
    lastSampleIdx = -1;
    resetCameraSmoothing();
  }

  configureSamples(options.samples || []);

  return {
    play,
    pause,
    toggle,
    shuttleForward,
    shuttleReverse,
    stop,
    restart,
    seek,
    stepByRatio,
    setSpeed,
    cycleSpeed,
    stepSpeed,
    setLoop,
    toggleLoop,
    setFollow,
    toggleFollow,
    setSamples,
    emitCurrentFrame,
    getState,
    destroy,
  };
}
