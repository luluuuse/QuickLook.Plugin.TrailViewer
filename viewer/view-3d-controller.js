import { isMobilePlatform } from './mobile-compat.js';
import {
  beginEnter3D,
  commitEnter3D,
  exit3D,
  failEnter3D,
  get3DController,
  is3DActive,
  is3DBusy,
  is3DSessionActive,
  is3DSessionPending,
} from './view-mode.js';

function stripHtml(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(/<[^>]*>/g, '')
    .replace(/&copy;/gi, '\u00a9')
    .replace(/&mdash;/gi, '\u2014')
    .replace(/\s+/g, ' ')
    .trim();
}

export function describe3DBaseLayer(spec, t) {
  if (!spec || spec.key === 'none' || !spec.provider) {
    return {
      shortName: t('layer.none'),
      fullAttrib: `${t('layer.none')} \u00b7 MapLibre GL \u00b7 AWS Terrarium DEM`,
    };
  }
  const provider = spec.provider;
  const shortName = provider.label
    ? t(provider.label)
    : (provider.custom ? t('layer.custom') : spec.key);
  const rawAttrib = provider.custom
    ? (provider.custom.attribution || '')
    : (provider.options?.attribution || provider.layers?.[0]?.options?.attribution || '');
  const overlayAttribs = (spec.overlays || [])
    .map((o) => stripHtml(o.options?.attribution || ''))
    .filter(Boolean);
  const parts = ['MapLibre GL', stripHtml(rawAttrib), ...overlayAttribs, 'AWS Terrarium DEM'].filter(Boolean);
  return {
    shortName,
    fullAttrib: parts.join(' \u00b7 '),
  };
}

/**
 * Orchestrates 3D terrain view lifecycle, HUD elements (scale + collapsible attribution),
 * base layer / track / highlight synchronization, waypoint popups, and stale-session guards.
 */
export function create3DViewController(deps) {
  const {
    el,
    t,
    map,
    switcher,
    liveState,
    getTheme,
    compassCtrl,
    waypointController,
    measurement,
    photosOf,
    photoPreview,
    renderPointPopup,
    createCollapsibleAttribution,
    showToast,
    getViewMode,
    setViewMode,
    getMap3dControl,
    getEditorStore,
    getToolboxController,
    getLayerSwitch,
    getTrackViewController,
    getTrackColorControl,
    getComparisonRefEntries,
    getActiveHighlightSegments,
    loadMap3DModule = () => import('./map-3d.js'),
  } = deps;

  let map3dModulePromise = null;
  let map3dHudLeft = null;
  let map3dAttrib = null;
  let map3dFadeTimer = 0;
  let map3dClosingController = null;
  let followHoldHandler = null;

  const active3D = () => get3DController(getViewMode());

  function build3DLayerSpec() {
    const spec = switcher.getLayerSpec();
    const styles = getComputedStyle(document.documentElement);
    const noMapBg = styles.getPropertyValue('--no-map-bg').trim() || '#181a1f';
    const isDark = styles.colorScheme === 'dark';
    return { ...spec, noMapBg, isDark };
  }

  function ensure3DHudLeft() {
    if (map3dHudLeft) return map3dHudLeft;
    const wrap = el('div', 'map3d-hud-left');
    wrap.hidden = true;

    const scaleBox = el('div', 'map3d-scale leaflet-control-scale');
    const scaleLine = el('div', 'map3d-scale-line leaflet-control-scale-line');
    const scaleRatio = el('span', 'swiss-scale-ratio');
    scaleRatio.setAttribute('aria-hidden', 'true');
    scaleRatio.hidden = true;
    scaleBox.append(scaleLine, scaleRatio);

    wrap.append(scaleBox);
    document.body.append(wrap);

    let lastHidden = null;
    let lastWidth = '';
    let lastLabel = '';
    let lastRatio = '';
    let lastRatioHidden = null;

    map3dHudLeft = {
      node: wrap,
      updateScale(metrics) {
        const shouldHide = !metrics || !metrics.label || !metrics.widthPx;
        if (shouldHide) {
          if (lastHidden !== true) {
            lastHidden = true;
            scaleBox.hidden = true;
          }
          return;
        }
        if (lastHidden !== false) {
          lastHidden = false;
          scaleBox.hidden = false;
        }
        const widthStr = `${metrics.widthPx}px`;
        if (lastWidth !== widthStr) {
          lastWidth = widthStr;
          scaleLine.style.width = widthStr;
        }
        if (lastLabel !== metrics.label) {
          lastLabel = metrics.label;
          scaleLine.textContent = metrics.label;
        }
        const ratioText = metrics.ratioText || '';
        if (lastRatio !== ratioText) {
          lastRatio = ratioText;
          scaleRatio.textContent = ratioText;
        }
        const ratioHidden = !ratioText;
        if (lastRatioHidden !== ratioHidden) {
          lastRatioHidden = ratioHidden;
          scaleRatio.hidden = ratioHidden;
        }
      },
    };
    return map3dHudLeft;
  }

  function ensure3DAttrib() {
    if (map3dAttrib) return map3dAttrib;
    const pill = el('div', 'map3d-attrib');
    pill.hidden = true;
    const text = el('span', 'map3d-attrib-text');
    document.body.append(pill);
    const collapsible = createCollapsibleAttribution({
      pill,
      contentNode: text,
      el,
      t,
      mode: '3d',
    });
    const update = () => {
      const info = describe3DBaseLayer(switcher.getLayerSpec(), t);
      text.textContent = `${info.shortName} \u00b7 ${t('map3d.terrainTag')}`;
      text.title = info.fullAttrib;
    };
    map3dAttrib = {
      node: pill,
      update,
      reveal: () => collapsible.reveal(),
      relabel() {
        update();
        collapsible.relabel();
      },
      destroy() {
        collapsible.destroy();
        pill.remove();
      },
    };
    update();
    return map3dAttrib;
  }

  function syncBaseLayer() {
    const ctrl3d = active3D();
    if (!ctrl3d) return;
    ctrl3d.updateBaseLayer(build3DLayerSpec());
    map3dAttrib?.update();
    map3dAttrib?.reveal();
  }

  function syncTracks() {
    const ctrl3d = active3D();
    if (!ctrl3d) return;
    const drawOptions = getTrackViewController?.()?.getDrawOptions?.() || {};
    ctrl3d.updateTracks(liveState.gpx, {
      theme: getTheme(),
      colorMode: getTrackColorControl?.()?.activeMode?.() || 'single',
      trackColorStartIndex: drawOptions.trackColorStartIndex || 0,
      referenceTracks: [...(drawOptions.referenceTracks || []), ...(getComparisonRefEntries?.() || [])],
    });
  }

  function openWaypointCard(point, { focus = true } = {}) {
    const ctrl3d = active3D();
    if (!ctrl3d || !point) return;
    const closePopup = () => active3D()?.closePopup?.();
    const photos = photosOf(point);
    let card;
    if (photos.length > 0) {
      const photoStops = waypointController.photoStops();
      const at = photoStops.findIndex((stop) => stop.point === point);
      const step3DPhoto = (delta) => {
        if (photoStops.length < 2) return;
        const base = at >= 0 ? at : 0;
        const neighbour = photoStops[(base + delta + photoStops.length) % photoStops.length];
        if (!neighbour) return;
        const stopIdx = waypointController.stops().indexOf(neighbour);
        if (stopIdx >= 0) waypointController.focus(stopIdx);
        openWaypointCard(neighbour.point, { focus: true });
      };
      card = photoPreview(photos, point, closePopup, {
        onPrev: photoStops.length > 1 ? () => step3DPhoto(-1) : null,
        onNext: photoStops.length > 1 ? () => step3DPhoto(1) : null,
        position: at >= 0 ? at + 1 : 0,
        total: photoStops.length,
      });
    } else {
      card = renderPointPopup(point, point.name || t('label.waypoint'), el, closePopup);
    }
    ctrl3d.showWaypointPopup(point.lat, point.lon, card, { focus });
  }

  let userInteractHandler = null;

  function setPlaybackPose(pose) {
    const ctrl3d = get3DController(getViewMode());
    ctrl3d?.setPlaybackPose?.(pose);
  }

  function clearPlaybackPose() {
    const ctrl3d = get3DController(getViewMode());
    ctrl3d?.clearPlaybackPose?.();
  }

  function setPlaybackMarkerStyle(styleId) {
    const ctrl3d = get3DController(getViewMode());
    ctrl3d?.setPlaybackMarkerStyle?.(styleId);
  }

  function setUserInteractHandler(fn) {
    userInteractHandler = typeof fn === 'function' ? fn : null;
  }

  function setFollowHoldHandler(fn) {
    followHoldHandler = typeof fn === 'function' ? fn : null;
  }

  let reveal3dFallbackTimer = 0;

  function clear3DFadeTimer() {
    if (map3dFadeTimer) {
      clearTimeout(map3dFadeTimer);
      map3dFadeTimer = 0;
    }
    if (reveal3dFallbackTimer) {
      clearTimeout(reveal3dFallbackTimer);
      reveal3dFallbackTimer = 0;
    }
    if (map3dClosingController) {
      map3dClosingController.destroy?.();
      map3dClosingController = null;
    }
  }

  function is3DMotionReduced() {
    if (document.documentElement.classList.contains('is-window-resizing')) return true;
    return typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function exit({ syncCamera = true, animate = syncCamera } = {}) {
    clear3DFadeTimer();
    const container3d = document.getElementById('map-3d');
    const exited = exit3D(getViewMode());
    setViewMode(exited.state);
    if (!exited.exited) {
      if (container3d) {
        container3d.classList.remove('is-fading');
        container3d.hidden = true;
      }
      document.body.classList.remove('is-3d');
      getMap3dControl?.()?.setActive(false);
      return;
    }
    const ctrl = exited.controller;
    const cam = syncCamera ? ctrl?.getCamera?.() : null;
    if (map3dHudLeft) map3dHudLeft.node.hidden = true;
    if (map3dAttrib) map3dAttrib.node.hidden = true;
    compassCtrl.setVisible(false);
    document.body.classList.remove('is-3d');
    getMap3dControl?.()?.setActive(false);
    map.invalidateSize({ animate: false });
    if (cam && Number.isFinite(cam.center?.lat) && Number.isFinite(cam.center?.lng)) {
      const minZoom = typeof map.getMinZoom === 'function' ? map.getMinZoom() : 1;
      const maxZoom = typeof map.getMaxZoom === 'function' ? map.getMaxZoom() : 19;
      const targetZoom = Number.isFinite(cam.zoom)
        ? Math.max(minZoom, Math.min(maxZoom, cam.zoom))
        : map.getZoom();
      map.setView([cam.center.lat, cam.center.lng], targetZoom, { animate: false });
    }
    if (animate && container3d && !container3d.hidden && !is3DMotionReduced()) {
      map3dClosingController = ctrl;
      container3d.classList.add('is-fading');
      map3dFadeTimer = setTimeout(() => {
        map3dFadeTimer = 0;
        if (map3dClosingController === ctrl) map3dClosingController = null;
        ctrl?.destroy?.();
        container3d.hidden = true;
        container3d.classList.remove('is-fading');
      }, 140);
      return;
    }
    ctrl?.destroy?.();
    if (container3d) {
      container3d.classList.remove('is-fading');
      container3d.hidden = true;
    }
  }

  async function enter() {
    const editorStore = getEditorStore?.();
    if (editorStore?.isActive?.()) return;
    const entering = beginEnter3D(getViewMode());
    if (!entering) return;
    const container3d = document.getElementById('map-3d');
    if (!container3d) return;
    clear3DFadeTimer();
    setViewMode(entering.state);
    const { session } = entering;
    getMap3dControl?.()?.setLoading(true);
    let pendingController = null;
    const isStale = () => !is3DSessionPending(getViewMode(), session) || Boolean(getEditorStore?.()?.isActive?.());
    try {
      getToolboxController?.()?.close();
      getLayerSwitch?.()?.close();
      waypointController.closeOverview(false);
      if (measurement.active()) measurement.stop();

      if (!map3dModulePromise) {
        map3dModulePromise = loadMap3DModule().catch((err) => {
          map3dModulePromise = null;
          throw err;
        });
      }
      const mod = await map3dModulePromise;
      if (isStale()) {
        const failed = failEnter3D(getViewMode(), session);
        setViewMode(failed.state);
        return;
      }

      const controller = mod.createMap3D();
      pendingController = controller;
      const center = map.getCenter();
      const zoom = map.getZoom();

      const animateIn = !is3DMotionReduced();
      container3d.classList.add('is-fading');
      container3d.hidden = false;
      const hudLeft = ensure3DHudLeft();
      const attrib3d = ensure3DAttrib();
      attrib3d.update();
      const drawOptions = getTrackViewController?.()?.getDrawOptions?.() || {};
      let revealed3d = false;
      const reveal3D = () => {
        if (revealed3d) return;
        if (!is3DSessionActive(getViewMode(), session)) return;
        revealed3d = true;
        if (reveal3dFallbackTimer) {
          clearTimeout(reveal3dFallbackTimer);
          reveal3dFallbackTimer = 0;
        }
        hudLeft.node.hidden = false;
        attrib3d.node.hidden = false;
        attrib3d.reveal();
        compassCtrl.setVisible(true);
        if (animateIn) {
          requestAnimationFrame(() => {
            if (!is3DSessionActive(getViewMode(), session)) return;
            container3d.classList.remove('is-fading');
          });
          map3dFadeTimer = setTimeout(() => {
            map3dFadeTimer = 0;
            if (is3DSessionActive(getViewMode(), session)) {
              document.body.classList.add('is-3d');
            }
          }, 160);
        } else {
          container3d.classList.remove('is-fading');
          document.body.classList.add('is-3d');
        }
      };
      await controller.mount(container3d, {
        center: { lat: center.lat, lng: center.lng },
        zoom,
        gpx: liveState.gpx,
        layerSpec: build3DLayerSpec(),
        theme: getTheme(),
        colorMode: getTrackColorControl?.()?.activeMode?.() || 'single',
        trackColorStartIndex: drawOptions.trackColorStartIndex || 0,
        referenceTracks: [...(drawOptions.referenceTracks || []), ...(getComparisonRefEntries?.() || [])],
        exaggeration: 1.0,
        waypointsVisible: waypointController.visible(),
        onUserInteract: () => userInteractHandler?.(),
        onFollowHoldChange: (holding) => followHoldHandler?.(holding),
        onWaypointClick: (hit) => {
          if (hit.kind === 'start' || hit.kind === 'end') {
            openWaypointCard({
              lat: hit.lat,
              lon: hit.lon,
              ele: hit.ele,
              time: hit.time,
              name: t(hit.kind === 'start' ? 'label.start' : 'label.end'),
            }, { focus: true });
            return;
          }
          const wpt = liveState.gpx?.waypoints?.[hit.index];
          if (wpt) {
            const stopIdx = waypointController.stops().findIndex((stop) => stop.point === wpt);
            if (stopIdx >= 0) waypointController.focus(stopIdx);
            openWaypointCard(wpt, { focus: true });
          }
        },
        onScaleChange: (metrics) => hudLeft.updateScale(metrics),
        onCompassChange: (state) => compassCtrl.update(state),
        onFirstFrame: reveal3D,
      });
      const editorActive = Boolean(getEditorStore?.()?.isActive?.());
      let committed;
      if (editorActive) {
        const failed = failEnter3D(getViewMode(), session);
        setViewMode(failed.state);
        committed = { ok: false, state: failed.state };
      } else {
        committed = commitEnter3D(getViewMode(), session, controller);
      }
      if (!committed.ok) {
        controller.destroy();
        pendingController = null;
        if (!is3DBusy(getViewMode())) {
          container3d.classList.remove('is-fading');
          container3d.hidden = true;
          document.body.classList.remove('is-3d');
          getMap3dControl?.()?.setActive(false);
        }
        return;
      }
      pendingController = null;
      setViewMode(committed.state);
      getMap3dControl?.()?.setActive(true);
      const activeHighlightSegments = getActiveHighlightSegments?.();
      if (activeHighlightSegments) controller.setHighlightRange?.(activeHighlightSegments);
      reveal3dFallbackTimer = setTimeout(reveal3D, 650);
      if (isMobilePlatform() && typeof showToast === 'function' && !document.body.dataset.tv3dTouchHintShown) {
        document.body.dataset.tv3dTouchHintShown = '1';
        showToast(t('mobile.map3dTouchHint'), 3200);
      }
    } catch (err) {
      pendingController?.destroy?.();
      pendingController = null;
      const failed = failEnter3D(getViewMode(), session);
      setViewMode(failed.state);
      if (failed.stale) return;
      container3d.classList.remove('is-fading');
      container3d.hidden = true;
      document.body.classList.remove('is-3d');
      getMap3dControl?.()?.setActive(false);
      if (err?.name === 'WebGLUnsupportedError') {
        showToast(t('map3d.webglUnsupported'), 4500);
      } else {
        showToast(t('map3d.loadFailed'), 4000);
      }
    } finally {
      if (getViewMode().mode !== 'entering-3d') {
        getMap3dControl?.()?.setLoading(false);
      }
    }
  }

  function toggle() {
    if (is3DActive(getViewMode())) exit({ syncCamera: true });
    else void enter();
  }

  function relabel() {
    map3dAttrib?.relabel();
  }

  function destroy() {
    exit({ syncCamera: false });
    map3dAttrib?.destroy?.();
    map3dAttrib = null;
    map3dHudLeft?.node?.remove?.();
    map3dHudLeft = null;
  }

  return {
    enter,
    exit,
    toggle,
    syncBaseLayer,
    syncTracks,
    openWaypointCard,
    setPlaybackPose,
    clearPlaybackPose,
    setPlaybackMarkerStyle,
    setUserInteractHandler,
    setFollowHoldHandler,
    relabel,
    destroy,
  };
}
