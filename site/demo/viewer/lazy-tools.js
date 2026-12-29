// Lazy proxies for on-demand secondary tools (overlay export & distance measurement).
// Keeps first-screen bundle light while preserving synchronous façade APIs for app.js and toolbox.

import { readStored } from './storage.js?v=f794fad3';
import { savePlaybackMarkerStyle } from './playback-marker-meta.js?v=f794fad3';

/**
 * @param {{
 *   el: (tag: string, cls?: string, text?: string) => any,
 *   t: (key: string, vars?: any) => string,
 *   post: (msg: string) => void,
 *   showToast: (text: string, hold?: number, tone?: string, options?: any) => void,
 *   params: URLSearchParams,
 *   gpx: any,
 *   summary: any,
 *   elevations: any,
 *   routeModel: any,
 *   fileName: string,
 *   onSettingsChange: () => void,
 *   waitOverlayClipboard: () => Promise<any>,
 * }} deps
 */
export function createLazyOverlayExport(deps) {
  const {
    el,
    t,
    post,
    showToast,
    params,
    fileName,
    onSettingsChange,
    waitOverlayClipboard,
  } = deps;

  /** @type {any} */
  let overlayInstance = null;
  /** @type {Promise<any> | null} */
  let overlayPromise = null;
  let overlayConfig = {
    gpx: deps.gpx,
    summary: deps.summary,
    elevations: deps.elevations,
    routeModel: deps.routeModel,
  };
  /** @type {HTMLElement | null} */
  let overlayMountNode = null;
  /** @type {any} */
  let overlayPanelHandle = null;

  /**
   * @param {string} param
   * @param {string} key
   * @param {string[]} choices
   * @param {string} fallback
   */
  const pickExportChoice = (param, key, choices, fallback) => {
    const raw = params.get(param) || readStored(key);
    return raw && choices.includes(raw) ? raw : fallback;
  };

  const fallbackOverlaySettings = () => ({
    size: pickExportChoice('exportSize', 'exportSize', ['1:1', '9:16', '4:3'], '4:3'),
    ink: pickExportChoice('exportInk', 'exportInk', ['black', 'white', 'swiss'], 'black'),
    scrim: pickExportChoice('exportScrim', 'exportScrim', ['none', 'soft'], 'none'),
    content: pickExportChoice('exportContent', 'exportContent', ['full', 'track'], 'full'),
    profile: pickExportChoice('exportProfile', 'exportProfile', ['ele', 'off'], 'off'),
    format: pickExportChoice('exportFormat', 'exportFormat', ['png', 'svg'], 'png'),
    side: pickExportChoice('exportSide', 'exportSide', ['right', 'left'], 'right'),
  });

  const ensureOverlayExport = () => {
    if (overlayInstance) return Promise.resolve(overlayInstance);
    if (!overlayPromise) {
      overlayPromise = import('./overlay-export.js?v=f794fad3').then(({ createOverlayExport }) => {
        overlayInstance = createOverlayExport({
          el,
          t,
          post,
          showToast,
          params,
          gpx: overlayConfig.gpx,
          summary: overlayConfig.summary,
          elevations: overlayConfig.elevations,
          routeModel: overlayConfig.routeModel,
          fileName,
          onSettingsChange,
          waitOverlayClipboard,
        });
        if (overlayMountNode) {
          overlayPanelHandle = overlayInstance.mount(overlayMountNode);
        }
        return overlayInstance;
      }).catch((err) => {
        overlayPromise = null;
        throw err;
      });
    }
    return overlayPromise;
  };

  return {
    available: () => Boolean(overlayConfig.routeModel?.lines?.length > 0),
    settings: () => (overlayInstance ? overlayInstance.settings() : fallbackOverlaySettings()),
    save: () => ensureOverlayExport().then((exp) => exp.save()),
    build: (/** @type {any} */ options) => ensureOverlayExport().then((exp) => exp.build(options)),
    mount(/** @type {HTMLElement} */ node) {
      overlayMountNode = node;
      if (overlayInstance) {
        overlayPanelHandle = overlayInstance.mount(node);
      } else {
        void ensureOverlayExport();
      }
      return {
        focus: () => {
          if (overlayPanelHandle) overlayPanelHandle.focus();
          else void ensureOverlayExport().then(() => overlayPanelHandle?.focus());
        },
        relabel: () => overlayPanelHandle?.relabel(),
      };
    },
    focus: () => overlayPanelHandle?.focus(),
    relabel: () => overlayInstance?.relabel(),
    updateData(next = {}) {
      overlayConfig = { ...overlayConfig, ...next };
      overlayInstance?.updateData(next);
    },
  };
}

/**
 * @param {{
 *   L: any,
 *   map: any,
 *   t: (key: string, vars?: any) => string,
 *   formatDistance: (meters: number) => string,
 *   gpx: any,
 *   segments: any,
 *   waypointIndex: () => any,
 *   onLayoutChange: () => void,
 * }} deps
 */
export function createLazyMeasurement(deps) {
  const { L, map, t, formatDistance, gpx, segments, waypointIndex, onLayoutChange } = deps;

  /** @type {any} */
  let realMeasurement = null;
  /** @type {Promise<any> | null} */
  let measurementPromise = null;
  let pendingMeasureActive = false;
  /** @type {Set<() => void>} */
  const measureSubscribers = new Set();
  /** @type {Array<(m: any) => void>} */
  const pendingMeasureOps = [];

  const emptyMeasureSummary = () => ({
    active: pendingMeasureActive,
    pointCount: 0,
    sectionCount: 0,
    totalMeters: 0,
    activeSectionMeters: 0,
    segments: [],
  });

  const notifyMeasureSubscribers = () => {
    for (const fn of measureSubscribers) fn();
  };

  const ensureMeasurement = () => {
    if (realMeasurement) return Promise.resolve(realMeasurement);
    if (!measurementPromise) {
      measurementPromise = import('./measure.js?v=f794fad3').then(({ createMeasurement }) => {
        realMeasurement = createMeasurement({
          L,
          map,
          t,
          formatDistance,
          gpx,
          segments,
          waypointIndex,
          onLayoutChange,
        });
        for (const fn of measureSubscribers) realMeasurement.subscribe(fn);
        if (pendingMeasureActive) {
          pendingMeasureActive = false;
          realMeasurement.start();
        }
        while (pendingMeasureOps.length > 0) {
          const op = pendingMeasureOps.shift();
          if (op) op(realMeasurement);
        }
        return realMeasurement;
      }).catch((err) => {
        measurementPromise = null;
        throw err;
      });
    }
    return measurementPromise;
  };

  return {
    active: () => (realMeasurement ? realMeasurement.active() : pendingMeasureActive),
    indexed: () => (realMeasurement ? realMeasurement.indexed() : false),
    summary: () => (realMeasurement ? realMeasurement.summary() : emptyMeasureSummary()),
    sections: () => (realMeasurement ? realMeasurement.sections() : []),
    canEndSection: () => (realMeasurement ? realMeasurement.canEndSection() : false),
    canUndo: () => (realMeasurement ? realMeasurement.canUndo() : false),
    canRedo: () => (realMeasurement ? realMeasurement.canRedo() : false),
    start() {
      if (realMeasurement) {
        realMeasurement.start();
        return;
      }
      pendingMeasureActive = true;
      notifyMeasureSubscribers();
      return ensureMeasurement().then(() => undefined).catch(() => undefined);
    },
    stop() {
      if (realMeasurement) {
        realMeasurement.stop();
        return;
      }
      pendingMeasureActive = false;
      pendingMeasureOps.length = 0;
      notifyMeasureSubscribers();
    },
    addAt(/** @type {any} */ latlng) {
      if (realMeasurement) return realMeasurement.addAt(latlng);
      pendingMeasureOps.push((m) => m.addAt(latlng));
      ensureMeasurement().catch(() => {});
      return undefined;
    },
    endSection() {
      if (realMeasurement) return realMeasurement.endSection();
      pendingMeasureOps.push((m) => m.endSection());
      ensureMeasurement().catch(() => {});
      return false;
    },
    undo() { return realMeasurement ? realMeasurement.undo() : false; },
    redo() { return realMeasurement ? realMeasurement.redo() : false; },
    clear() { return realMeasurement ? realMeasurement.clear() : false; },
    relabel() { realMeasurement?.relabel(); },
    refreshTheme() { realMeasurement?.refreshTheme?.(); },
    updateData(/** @type {any} */ next) { realMeasurement?.updateData?.(next); },
    snapAt(/** @type {any} */ latlng) { return realMeasurement ? realMeasurement.snapAt(latlng) : null; },
    ensureLoaded: () => ensureMeasurement().then(() => true),
    snapCoordinate(/** @type {any} */ latlng) {
      if (realMeasurement) return realMeasurement.snapCoordinate(latlng);
      ensureMeasurement().catch(() => {});
      return null;
    },
    subscribe(/** @type {() => void} */ fn) {
      measureSubscribers.add(fn);
      if (realMeasurement) return realMeasurement.subscribe(fn);
      return () => { measureSubscribers.delete(fn); };
    },
  };
}

/**
 * Lazy-loaded playback controller binding for the elevation profile & 2D/3D camera sync.
 * @param {{
 *   prof: any,
 *   scrub: any,
 *   hostBridge: any,
 *   getActiveProfile: () => any,
 *   getActiveScrub: () => any,
 *   getActive3D: () => any,
 *   getIsWindowResizing: () => boolean,
 *   setPending3DPlaybackPose: (pose: any) => void,
 *   set3DPlaybackPose: (pose: any) => void,
 *   set3DUserInteractHandler: (fn: (() => void) | null) => void,
 *   set3DFollowHoldHandler: (fn: ((holding: boolean) => void) | null) => void,
 *   getUserDisabled3DFollow: () => boolean,
 *   setUserDisabled3DFollow: (v: boolean) => void,
 *   setCurrentPlaybackMarker: (styleId: string) => void,
 *   syncPreferences: () => void,
 * }} deps
 */
export function createLazyPlaybackBinding(deps) {
  const {
    prof,
    scrub,
    hostBridge,
    getActiveProfile,
    getActiveScrub,
    getActive3D,
    getIsWindowResizing,
    setPending3DPlaybackPose,
    set3DPlaybackPose,
    set3DUserInteractHandler,
    set3DFollowHoldHandler,
    getUserDisabled3DFollow,
    setUserDisabled3DFollow,
    setCurrentPlaybackMarker,
    syncPreferences,
  } = deps;

  setUserDisabled3DFollow(false);
  let lastPlaybackStatus = 'idle';
  /** @type {any} */
  let realPlayback = null;
  /** @type {Promise<any> | null} */
  let playbackPromise = null;
  let playbackDestroyed = false;

  const lastSample = prof.samples[prof.samples.length - 1];
  const totalDist = Number.isFinite(lastSample?.distanceMeters)
    ? lastSample.distanceMeters
    : (Number.isFinite(lastSample?.along) ? lastSample.along : 0);

  const idleState = () => ({
    status: 'idle',
    speed: 1,
    direction: 1,
    signedSpeed: 1,
    loop: false,
    follow: false,
    distanceMeters: 0,
    totalDistanceMeters: totalDist,
    canPlay: prof.samples.length >= 2 && totalDist > 0,
    followHolding: false,
  });

  const ensurePlayback = () => {
    if (realPlayback) return Promise.resolve(realPlayback);
    if (!playbackPromise) {
      playbackPromise = import('./playback-controller.js?v=f794fad3').then(({ createPlaybackController }) => {
        if (playbackDestroyed) return null;
        realPlayback = createPlaybackController({
          samples: prof.samples,
          onFrame: (frame) => {
            getActiveProfile()?.setPlaybackFrame?.(frame);
            const in3D = Boolean(getActive3D());
            getActiveScrub()?.showPlaybackAt?.(frame.distanceMeters, {
              lat: frame.lat,
              lon: frame.lon,
              ele: frame.ele,
              bearingDeg: frame.bearingDeg,
              speed: frame.speed,
              follow: frame.follow,
              active2D: !in3D,
              isPlaying: frame.status === 'playing',
              profileHidden: Boolean(getActiveProfile()?.isCollapsed?.()),
            });
            if (in3D) {
              const pose = {
                lat: frame.lat,
                lon: frame.lon,
                camLat: frame.camLat,
                camLon: frame.camLon,
                bearing: frame.camBearingDeg,
                iconBearing: frame.bearingDeg,
                grade: frame.grade,
                speed: frame.speed,
                totalDistanceMeters: frame.totalDistanceMeters,
                follow: frame.follow,
                isPlaying: frame.status === 'playing',
                direction: frame.direction,
              };
              if (getIsWindowResizing()) {
                setPending3DPlaybackPose(pose);
              } else {
                setPending3DPlaybackPose(null);
                set3DPlaybackPose(pose);
              }
            }
          },
          onStateChange: (state) => {
            const prevStatus = lastPlaybackStatus;
            lastPlaybackStatus = state.status;
            hostBridge.setPlaybackState(state.status !== 'idle');
            if (state.status === 'idle') {
              setUserDisabled3DFollow(false);
              getActiveProfile()?.setPlaybackState?.({ ...state, followHolding: false });
              setPending3DPlaybackPose(null);
              getActiveScrub()?.clearPlayback?.();
              getActive3D()?.clearPlaybackPose?.();
              getActive3D()?.setHighlightPoint?.(null, null);
            } else {
              if (prevStatus === 'idle' && state.status === 'playing' && getActive3D() && !getUserDisabled3DFollow() && !state.follow) {
                realPlayback?.setFollow?.(true);
                return;
              }
              getActiveProfile()?.setPlaybackState?.(state);
              getActiveScrub()?.setPlaybackPlaying?.(state.status === 'playing');
              getActive3D()?.setPlaybackPlaying?.(state.status === 'playing');
            }
          },
        });
        return realPlayback;
      }).catch((err) => {
        playbackPromise = null;
        throw err;
      });
    }
    return playbackPromise;
  };

  /** @param {(ctrl: any) => any} fn */
  const callPlayback = (fn) => {
    if (realPlayback) return fn(realPlayback);
    return ensurePlayback().then((ctrl) => (ctrl ? fn(ctrl) : undefined)).catch(() => {});
  };

  const controller = {
    getState: () => (realPlayback ? realPlayback.getState() : idleState()),
    toggle: () => callPlayback((c) => c.toggle()),
    play: () => callPlayback((c) => c.play()),
    pause: () => { realPlayback?.pause(); },
    stop: () => { realPlayback?.stop(); },
    restart: () => callPlayback((c) => c.restart()),
    shuttleReverse: () => callPlayback((c) => c.shuttleReverse()),
    shuttleForward: () => callPlayback((c) => c.shuttleForward()),
    seek: (/** @type {number} */ m) => callPlayback((c) => c.seek(m)),
    cycleSpeed: () => callPlayback((c) => c.cycleSpeed()),
    toggleLoop: () => callPlayback((c) => c.toggleLoop()),
    toggleFollow: () => (realPlayback ? realPlayback.toggleFollow() : (callPlayback((c) => c.toggleFollow()), false)),
    setFollow: (/** @type {boolean} */ v) => { realPlayback?.setFollow(v); },
    destroy: () => {
      playbackDestroyed = true;
      realPlayback?.destroy();
    },
  };

  let resumeAfterScrub = false;
  let resumeAfterSlider = false;
  prof.setPlaybackHandlers?.({
    onToggle: () => controller.toggle(),
    onPause: () => controller.pause(),
    onRestart: () => controller.restart(),
    onShuttleReverse: () => controller.shuttleReverse(),
    onShuttleForward: () => controller.shuttleForward(),
    onScrubStart: () => {
      resumeAfterSlider = controller.getState().status === 'playing';
      if (resumeAfterSlider) controller.pause();
    },
    onScrub: (/** @type {number} */ ratio) => {
      const st = controller.getState();
      if (!st || !(st.totalDistanceMeters > 0)) return;
      controller.seek(st.totalDistanceMeters * ratio);
    },
    onScrubEnd: () => {
      if (resumeAfterSlider) {
        resumeAfterSlider = false;
        controller.play();
      }
    },
    onCycleSpeed: () => controller.cycleSpeed(),
    onToggleLoop: () => controller.toggleLoop(),
    onToggleFollow: () => {
      const nextFollow = controller.toggleFollow();
      if (getActive3D()) setUserDisabled3DFollow(!nextFollow);
    },
    onSelectMarkerStyle: (/** @type {string} */ styleId) => {
      const safe = savePlaybackMarkerStyle(styleId);
      setCurrentPlaybackMarker(safe);
      getActiveScrub()?.setPlaybackMarkerStyle?.(safe);
      getActive3D()?.setPlaybackMarkerStyle?.(safe);
      syncPreferences();
    },
    onStop: () => controller.stop(),
  });
  prof.setPlaybackState?.(controller.getState());
  scrub?.setUserCameraHandler?.(() => controller.setFollow(false));
  scrub?.setPlaybackScrubHandlers?.({
    isActive: () => controller.getState().status !== 'idle',
    onSeekStart: () => {
      resumeAfterScrub = controller.getState().status === 'playing';
      if (resumeAfterScrub) controller.pause();
    },
    onSeek: (/** @type {number} */ meters) => controller.seek(meters),
    onSeekEnd: () => {
      if (resumeAfterScrub) {
        resumeAfterScrub = false;
        controller.play();
      }
    },
  });
  set3DUserInteractHandler(null);
  set3DFollowHoldHandler((holding) => {
    getActiveProfile()?.setPlaybackState?.({ followHolding: Boolean(holding) });
  });

  return controller;
}
