// Lazy-loaded track editor session orchestrator extracted from app.js.
// Handles dynamic loading of editor store/overlay/shell/ops, edit entry/exit lifecycle,
// and overwrite-save synchronization back to the preview state.

import { ensureI18nDomain } from './i18n.js';
import { ensureStylesheet } from './lazy-css.js';
import { createRouteModel } from './route-model.js';
import { summarize } from './track-summary.js';
import { gradeAwareHikeSeconds } from './track-analysis.js';
import { splitCount } from './split-analysis.js';
import { coordinateTargets } from './coordinates.js';
import { createTrackColorControl, savedTrackColor } from './track-color-control.js';
import { notifyParentDraftClear, notifyParentDraftSave } from './web-bridge.js';
import {
  abortEnterEditor,
  beginEnterEditor,
  commitEnterEditor,
  exitEditor,
  isEditorBusy,
} from './view-mode.js';

/**
 * @param {{
 *   L: any,
 *   el: (tag: string, cls?: string, text?: string) => any,
 *   t: (key: string, vars?: any) => string,
 *   params: URLSearchParams,
 *   formatDistance: (meters: number) => string,
 *   distanceStepMeters: () => number,
 *   hasQuickLookHost: boolean,
 *   hostBridge: any,
 *   profileController: any,
 *   trackLayer: any,
 *   waypointController: any,
 *   waypointContent: any,
 *   photoViewer: any,
 *   splitController: any,
 *   renderInfo: (...args: any[]) => void,
 *   syncHostTitleMeta: (...args: any[]) => void,
 *   setTrackTimezoneByLongitude: (lon: any, lat: any) => void,
 *   clearActiveHighlight: () => void,
 *   bindPlaybackToProfile: (profile: any, scrub: any) => void,
 *   clearComparisonTrack: (opts?: any) => void,
 *   syncPreferences: () => void,
 *   showToast: (text: string, hold?: number, tone?: string, options?: any) => void,
 *   getContext: () => any,
 *   getCurrentEditedGpx: () => any,
 *   setCurrentEditedGpx: (next: any) => void,
 *   getViewMode: () => any,
 *   setViewMode: (next: any) => void,
 *   getMapInstance: () => any,
 *   getActiveProfile: () => any,
 *   setActiveProfile: (next: any) => void,
 *   getActiveScrub: () => any,
 *   setActiveScrub: (next: any) => void,
 *   getActiveTrackLayer: () => any,
 *   setActiveTrackLayer: (next: any) => void,
 *   getTrackColorControl: () => any,
 *   setTrackColorControl: (next: any) => void,
 *   getMapViewController: () => any,
 *   getTrackViewController: () => any,
 *   getMeasurementController: () => any,
 *   getOverlayExport: () => any,
 *   getToolboxController: () => any,
 *   getLayerSwitch: () => any,
 *   getPlaybackController: () => any,
 *   getUpdatePhotoAttachments: () => ((gpx: any) => void) | null,
 *   resetSplitData: () => void,
 *   exit3DView: (opts?: any) => void,
 *   sync3DTracks: () => void,
 *   pruneLocalized?: () => void,
 * }} deps
 */
export function createEditorSession(deps) {
  const {
    L,
    el,
    t,
    params,
    formatDistance,
    distanceStepMeters,
    hasQuickLookHost,
    hostBridge,
    profileController,
    trackLayer,
    waypointController,
    waypointContent,
    photoViewer,
    splitController,
    renderInfo,
    syncHostTitleMeta,
    setTrackTimezoneByLongitude,
    clearActiveHighlight,
    bindPlaybackToProfile,
    clearComparisonTrack,
    syncPreferences,
    showToast,
    getContext,
    getCurrentEditedGpx,
    setCurrentEditedGpx,
    getViewMode,
    setViewMode,
    getMapInstance,
    getActiveProfile,
    setActiveProfile,
    getActiveScrub,
    setActiveScrub,
    getActiveTrackLayer,
    setActiveTrackLayer,
    getTrackColorControl,
    setTrackColorControl,
    getMapViewController,
    getTrackViewController,
    getMeasurementController,
    getOverlayExport,
    getToolboxController,
    getLayerSwitch,
    getPlaybackController,
    getUpdatePhotoAttachments,
    resetSplitData,
    exit3DView,
    sync3DTracks,
    pruneLocalized,
  } = deps;

  /** @type {any} */
  let editorStore = null;
  /** @type {any} */
  let editorOverlay = null;
  /** @type {any} */
  let editorShell = null;
  /** @type {Promise<void> | null} */
  let editorLoadPromise = null;
  /** @type {string | null} */
  let savedColorModeBeforeEdit = null;
  /** @type {((parsed: any, opts?: any) => string) | null} */
  let serializeDraftGpx = null;
  /** @type {ReturnType<typeof setTimeout> | 0} */
  let draftSaveTimer = 0;
  let draftEditCount = 0;
  /** @type {AbortController | null} */
  let draftFlushLifecycle = null;

  function sourceFormatOf(ctx) {
    const clean = (ctx?.fileName || ctx?.src || '').split(/[?#]/)[0];
    const match = clean.match(/\.(gpx|kml|kmz|fit|tcx|geojson)$/i);
    return match ? match[1].toLowerCase() : 'gpx';
  }

  function flushDraftNow() {
    if (hasQuickLookHost || !serializeDraftGpx || !editorStore?.isActive?.() || !editorStore?.isDirty?.()) {
      return;
    }
    const current = editorStore.getCurrent?.();
    const ctx = getContext();
    if (!current || !ctx) return;
    try {
      const xml = serializeDraftGpx(current, { watchFriendly: false });
      if (!xml) return;
      notifyParentDraftSave({
        fileName: ctx.fileName || 'track.gpx',
        sourceFormat: sourceFormatOf(ctx),
        xml,
        savedAt: Date.now(),
        editCount: Math.max(1, draftEditCount),
      });
    } catch {
      // Ignore draft serialization errors.
    }
  }

  function cancelDraftTimer({ clearRemote = false } = {}) {
    if (draftSaveTimer) {
      clearTimeout(draftSaveTimer);
      draftSaveTimer = 0;
    }
    if (clearRemote && !hasQuickLookHost) {
      draftEditCount = 0;
      notifyParentDraftClear();
    }
  }

  function scheduleDraftSave() {
    if (hasQuickLookHost) return;
    draftEditCount += 1;
    if (draftSaveTimer) clearTimeout(draftSaveTimer);
    draftSaveTimer = setTimeout(() => {
      draftSaveTimer = 0;
      flushDraftNow();
    }, 1500);
  }

  function attachDraftFlushGuards() {
    if (hasQuickLookHost) return;
    draftFlushLifecycle?.abort();
    draftFlushLifecycle = new AbortController();
    const flush = () => {
      if (draftSaveTimer) {
        clearTimeout(draftSaveTimer);
        draftSaveTimer = 0;
      }
      flushDraftNow();
    };
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flush();
    }, { signal: draftFlushLifecycle.signal });
    window.addEventListener('pagehide', flush, { signal: draftFlushLifecycle.signal });
  }

  function detachDraftFlushGuards() {
    draftFlushLifecycle?.abort();
    draftFlushLifecycle = null;
  }

  function notifyEmbedEditorState(editing) {
    if (hasQuickLookHost) return;
    if (typeof window === 'undefined' || !window.parent || window.parent === window) return;
    try {
      window.parent.postMessage({
        channel: 'trailviewer-bridge',
        version: 1,
        type: 'trailviewer:ui',
        editing: Boolean(editing),
      }, '*');
    } catch {
      // Ignore postMessage failures when parent frame is unavailable.
    }
  }

  async function ensureEditorLoaded() {
    if (editorShell && editorStore && editorOverlay) return;
    if (!editorLoadPromise) {
      editorLoadPromise = (async () => {
        try {
          const [
            storeMod,
            overlayMod,
            shellMod,
            opsMod,
            gpxSerMod,
          ] = await Promise.all([
            import('./track-editor-store.js'),
            import('./editor-overlay.js'),
            import('./editor-shell.js'),
            import('./track-ops.js'),
            import('./gpx-serializer.js'),
            ensureStylesheet('css/editor.css', { id: 'editor-stylesheet' }),
            ensureI18nDomain('editor'),
          ]);
          serializeDraftGpx = gpxSerMod.serializeGpx;
          const ctx = getContext();
          if (!ctx) return;
          editorStore = storeMod.createTrackEditorStore({
            onChange: (nextParsed) => {
              setCurrentEditedGpx(nextParsed);
              const nextModel = createRouteModel(nextParsed);
              const nextProfile = profileController.read(nextParsed, nextModel);
              const profileBox = document.getElementById('profile');
              if (profileBox) profileBox.textContent = '';
              getActiveScrub()?.destroy?.();
              setActiveScrub(null);
              getActiveProfile()?.destroy?.();
              setActiveProfile(null);
              if (nextProfile) {
                if (profileBox) profileBox.hidden = false;
                document.body.classList.add('with-profile');
                const rendered = profileController.render(nextParsed, nextProfile);
                setActiveProfile(rendered);
                const mapInstance = getMapInstance();
                if (mapInstance) setActiveScrub(profileController.attach(mapInstance, rendered));
              } else {
                setActiveProfile(null);
                if (profileBox) profileBox.hidden = true;
                document.body.classList.remove('with-profile');
                document.documentElement.style.setProperty('--profile-height', '0px');
              }
              getActiveTrackLayer()?.updateDistancePaths?.(nextParsed);
              editorShell?.refresh();
              if (editorStore?.isDirty?.()) {
                scheduleDraftSave();
              }
            },
            onStateChange: (state) => {
              if (state.active) getPlaybackController()?.stop();
              if (state.active && !state.dirty) {
                cancelDraftTimer({ clearRemote: true });
              }
              hostBridge.setEditorState(state.active);
              hostBridge.setEditorDirty(state.dirty);
            },
          });
          editorOverlay = overlayMod.createEditorOverlay({
            L,
            map: ctx.map,
            el,
            t,
            formatDistance,
            onSplitAt: (splitMeters) => {
              const current = editorStore.getCurrent();
              if (!current) return;
              editorStore.apply('split', opsMod.splitTrackAt(current, splitMeters));
            },
            onSplitHover: (meters) => editorShell?.setSplitHover?.(meters),
            onPickWaypointLocation: (loc, opts) => editorShell?.pickWaypointLocation(loc, opts),
            onSelectWaypoint: (idx) => editorShell?.selectWaypoint(idx),
            onMoveWaypoint: (idx, lat, lon) => {
              const current = editorStore.getCurrent();
              if (!current) return;
              editorStore.apply('move-waypoint', opsMod.moveWaypoint(current, idx, lat, lon));
            },
            onRotateLoopStart: (alongMeters) => {
              const current = editorStore.getCurrent();
              if (!current) return;
              const { track, rotated, timestampsCleared } = opsMod.rotateLoopStart(current, alongMeters);
              if (rotated) {
                editorStore.apply('rotate-loop', track);
                showToast(t(timestampsCleared ? 'editor.topology.loopStartCleared' : 'editor.topology.loopStartDone'));
              }
            },
            onBoxErase: (bounds) => {
              const current = editorStore.getCurrent();
              if (!current) return;
              const { track, removedCount, removedWaypointCount } = opsMod.eraseTrackPointsInBounds(current, bounds);
              if (removedCount > 0 || removedWaypointCount > 0) {
                editorStore.apply('box-erase', track);
                if (removedCount > 0 && removedWaypointCount > 0) {
                  showToast(t('editor.clean.boxDoneWithWpts', { count: removedCount, wptCount: removedWaypointCount }));
                } else if (removedCount > 0) {
                  showToast(t('editor.clean.boxDone', { count: removedCount }));
                } else {
                  showToast(t('editor.clean.boxDoneWptsOnly', { wptCount: removedWaypointCount }));
                }
              } else {
                showToast(t('editor.clean.boxNone'));
              }
            },
            onMoveVertex: (flatSegIndex, ptIndex, lat, lon) => {
              const current = editorStore.getCurrent();
              if (!current) return;
              editorStore.apply('move-vertex', opsMod.moveTrackVertex(current, flatSegIndex, ptIndex, lat, lon));
            },
            onInsertVertex: (flatSegIndex, afterIndex, lat, lon, ele) => {
              const current = editorStore.getCurrent();
              if (!current) return;
              editorStore.apply('insert-vertex', opsMod.insertTrackVertex(current, flatSegIndex, afterIndex, lat, lon, ele));
            },
            onViewportChange: () => editorShell?.refreshVertexStatus?.(),
            onDrawChange: () => editorShell?.refreshDrawStatus?.(),
            onContextMenu: (info) => editorShell?.showContextMenu(info),
            onFocusBounds: (bounds, options) => getMapViewController()?.focusBounds(bounds, options),
          });
          editorShell = shellMod.createEditorShell({
            el,
            t,
            formatDistance,
            store: editorStore,
            overlay: editorOverlay,
            getTrackName: () => ctx.fileName,
            getProfileState: () => getActiveProfile(),
            getSourceFormat: () => {
              const clean = (ctx.fileName || ctx.src || '').split(/[?#]/)[0];
              const match = clean.match(/\.(gpx|kml|kmz)$/i);
              return match ? match[1].toLowerCase() : '';
            },
            isGpxSource: () => /\.gpx$/i.test((ctx.fileName || ctx.src || '').split(/[?#]/)[0]),
            supportsHostSave: hasQuickLookHost,
            onSaveTrack: ({ id, fileName: outName, xml, content, format, overwrite, share, packRemoteImages, onProgress }) =>
              hostBridge.saveTrackGpx({
                id,
                fileName: outName,
                xml,
                content: content ?? xml,
                format,
                overwrite,
                share,
                packRemoteImages,
                onProgress,
              }),
            onListSiblingTracks: hasQuickLookHost ? () => hostBridge.listSiblingTracks() : null,
            onImportExternalTrack: hasQuickLookHost ? (opts) => hostBridge.importExternalTrack(opts) : null,
            onToggleLayers: () => getLayerSwitch()?.toggle?.(),
            isLayersOpen: () => Boolean(getLayerSwitch()?.isOpen?.()),
            onTogglePins: () => waypointController?.toggle?.(),
            onShowPins: () => waypointController?.show?.(),
            isPinsVisible: () => Boolean(waypointController?.visible?.()),
            getWaypointPhotos: (wpt) => waypointContent.photosOf(wpt),
            onOpenWaypointPhotos: (wpt, index = 0, sourceEl = null) => {
              const urls = waypointContent.photosOf(wpt);
              if (urls.length > 0) {
                photoViewer.show(urls, wpt?.name || t('label.photo'), wpt, index, { sourceEl });
              }
            },
            onExit: ({ overwroteOriginal = false, savedInWeb = false, committed = null } = {}) => {
              detachDraftFlushGuards();
              cancelDraftTimer({ clearRemote: true });
              notifyEmbedEditorState(false);
              setViewMode(exitEditor(getViewMode()));
              let routeUpdated = false;
              if ((overwroteOriginal || savedInWeb) && committed) {
                ctx.gpx = committed;
                setCurrentEditedGpx(committed);
                const nextModel = createRouteModel(committed);
                const nextSummary = summarize(committed, nextModel);
                const nextElevations = nextSummary.elevation ? profileController.read(committed, nextModel) : null;
                ctx.elevations = nextElevations;
                const nextHikeEstimate = nextElevations ? gradeAwareHikeSeconds({
                  distance: nextSummary.distanceMeters,
                  ascent: nextElevations.ascent,
                  descent: nextElevations.descent,
                  bins: nextElevations.slopeBins,
                }) : null;
                const committedTargets = coordinateTargets(committed);
                const committedAnchor = committedTargets.start || committedTargets.center;
                setTrackTimezoneByLongitude(committedAnchor?.lon, committedAnchor?.lat);
                renderInfo(committed, nextSummary, nextElevations, nextHikeEstimate);
                resetSplitData();
                const nextSplitPreview = {
                  count: splitCount(nextSummary.distanceMeters, distanceStepMeters()),
                  available: nextSummary.points > 0 && nextSummary.start !== null && nextSummary.end !== null,
                };
                if (ctx.liveState) {
                  Object.assign(ctx.liveState, {
                    gpx: committed,
                    routeModel: nextModel,
                    summary: nextSummary,
                    elevations: nextElevations,
                    hikeEstimate: nextHikeEstimate,
                    splitPreview: nextSplitPreview,
                  });
                }
                splitController.render(nextSummary, { reset: true, ...nextSplitPreview });
                getTrackViewController()?.syncSource(committed, nextModel);
                getUpdatePhotoAttachments()?.(committed);
                syncHostTitleMeta(nextSummary, nextElevations);
                clearActiveHighlight();
                getActiveTrackLayer()?.destroy?.();
                waypointController.destroy();
                const newTracks = trackLayer.draw(ctx.map, committed, nextModel);
                setActiveTrackLayer(newTracks);
                const wpBounds = waypointController.draw(
                  ctx.map, committed, newTracks.segments, newTracks.navigationMarks, nextModel, newTracks.annotationCount,
                );
                newTracks.bounds.extend(wpBounds);
                newTracks.refreshDistanceMarks();
                waypointController.createControl(ctx.map);
                waypointController.setEditingSuspended?.(false);
                waypointController.refreshMapMarks();
                newTracks.setAnnotationMarkersVisible(waypointController.visible());
                getMeasurementController()?.updateData?.({ gpx: committed, segments: newTracks.segments });
                getOverlayExport()?.updateData?.({
                  gpx: committed,
                  summary: nextSummary,
                  elevations: nextElevations,
                  routeModel: nextModel,
                });
                const existingColorCtrl = getTrackColorControl();
                if (existingColorCtrl) {
                  existingColorCtrl.setTracks?.(newTracks);
                } else if (!committed.network && newTracks.segments.length > 0) {
                  const createdColorCtrl = createTrackColorControl({
                    L,
                    map: ctx.map,
                    el,
                    t,
                    tracks: newTracks,
                    initialMode: savedTrackColor(params),
                    showToast,
                    onChange: () => {
                      syncPreferences();
                      sync3DTracks();
                    },
                  });
                  createdColorCtrl.mount();
                  setTrackColorControl(createdColorCtrl);
                }
                savedColorModeBeforeEdit = null;
                getMapViewController()?.setRoute(newTracks.bounds);
                routeUpdated = Boolean(newTracks.bounds?.isValid());
              } else {
                setCurrentEditedGpx(ctx.gpx);
                const activeLayer = getActiveTrackLayer();
                if (savedColorModeBeforeEdit) {
                  activeLayer?.setColorMode?.(savedColorModeBeforeEdit);
                  savedColorModeBeforeEdit = null;
                }
                activeLayer?.updateDistancePaths?.(ctx.gpx);
                activeLayer?.setBaseVisible?.(true);
                activeLayer?.setAnnotationMarkersVisible?.(waypointController.visible());
                waypointController?.setEditingSuspended?.(false);
              }
              const profileBox = document.getElementById('profile');
              if (profileBox) profileBox.textContent = '';
              getActiveScrub()?.destroy?.();
              setActiveScrub(null);
              getActiveProfile()?.destroy?.();
              setActiveProfile(null);
              if (ctx.elevations) {
                if (profileBox) profileBox.hidden = false;
                document.body.classList.add('with-profile');
                const rendered = profileController.render(ctx.gpx, ctx.elevations);
                const scrub = profileController.attach(ctx.map, rendered);
                setActiveProfile(rendered);
                setActiveScrub(scrub);
                bindPlaybackToProfile(rendered, scrub);
              } else {
                setActiveProfile(null);
                bindPlaybackToProfile(null, null);
                if (profileBox) profileBox.hidden = true;
                document.body.classList.remove('with-profile');
                document.documentElement.style.setProperty('--profile-height', '0px');
              }
              if (routeUpdated) {
                getMapViewController()?.fit({ animate: true });
              }
              pruneLocalized?.();
              getMapViewController()?.refreshControls({ refitHome: routeUpdated, revealFocus: false });
            },
            onLayoutChange: () => getMapViewController()?.refreshControls({ refitHome: false, revealFocus: false }),
            showToast,
          });
        } catch (err) {
          editorLoadPromise = null;
          throw err;
        }
      })();
    }
    await editorLoadPromise;
  }

  /**
   * @param {{ initialTool?: string, initialSubMode?: any, cropRange?: any }} [opts]
   */
  async function openTrackEditor({ initialTool = 'crop', initialSubMode = null, cropRange = null } = {}) {
    clearComparisonTrack({ silent: true });
    const source = getCurrentEditedGpx();
    if (!source || source.network || isEditorBusy(getViewMode()) || editorStore?.isActive()) return;
    exit3DView({ syncCamera: true });
    const entering = beginEnterEditor(getViewMode());
    if (!entering) return;
    setViewMode(entering.state);
    const { session } = entering;
    let committed = false;
    let hiddenBaseTrack = false;
    try {
      await ensureEditorLoaded();
      if (!editorShell || !editorOverlay || editorStore?.isActive()) return;
      const nextMode = commitEnterEditor(getViewMode(), session);
      if (!nextMode) return;
      setViewMode(nextMode);
      committed = true;

      const measurementController = getMeasurementController();
      if (measurementController?.active()) measurementController.stop();
      getTrackViewController()?.reset();
      getActiveScrub()?.clearRange?.();
      getActiveScrub()?.unpin?.();
      getActiveProfile()?.clearSplitFocus?.();
      clearActiveHighlight();
      getToolboxController()?.close();
      getLayerSwitch()?.close();
      savedColorModeBeforeEdit = getTrackColorControl()?.mode() || null;
      const activeLayer = getActiveTrackLayer();
      if (savedColorModeBeforeEdit && savedColorModeBeforeEdit !== 'single') {
        activeLayer?.setColorMode?.('single');
      }
      activeLayer?.setBaseVisible?.(false);
      activeLayer?.setAnnotationMarkersVisible?.(false);
      waypointController?.setEditingSuspended?.(true);
      hiddenBaseTrack = true;
      editorOverlay.setWaypointsVisible(waypointController?.visible?.() ?? true);
      editorShell.open({ parsed: source, initialTool, initialSubMode, cropRange });
      attachDraftFlushGuards();
      notifyEmbedEditorState(true);
      requestAnimationFrame(() => {
        getMapViewController()?.refreshControls({ refitHome: true, revealFocus: false });
      });
    } catch (err) {
      if (committed) {
        notifyEmbedEditorState(false);
        setViewMode(exitEditor(getViewMode()));
      }
      if (hiddenBaseTrack) {
        const activeLayer = getActiveTrackLayer();
        if (savedColorModeBeforeEdit) {
          activeLayer?.setColorMode?.(savedColorModeBeforeEdit);
          savedColorModeBeforeEdit = null;
        }
        activeLayer?.setBaseVisible?.(true);
        activeLayer?.setAnnotationMarkersVisible?.(waypointController?.visible?.() ?? true);
        waypointController?.setEditingSuspended?.(false);
      }
      throw err;
    } finally {
      if (!committed) {
        setViewMode(abortEnterEditor(getViewMode(), session));
      }
    }
  }

  return {
    openTrackEditor,
    getStore: () => editorStore,
    getShell: () => editorShell,
    getOverlay: () => editorOverlay,
    isActive: () => Boolean(editorStore?.isActive()),
    isDirty: () => Boolean(editorStore?.isDirty()),
  };
}
