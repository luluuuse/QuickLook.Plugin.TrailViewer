import { KNOWN_ACTIVITY_TYPES, matchActivityType } from './activity-presets.js';
import { summariseRange } from './climb-analysis.js';
import { createEditorDrawers } from './editor-drawers.js';
import { FEET_PER_METER, isImperial } from './format.js';
import { findGarminWaypointWarnings } from './gpx-serializer.js';
import { iconElement } from './icons.js';
import { canNativeShareFiles, isMobilePlatform } from './mobile-compat.js';
import { EXPORT_FORMATS, hasTrackTimestamps, serializeTrack } from './track-serializers.js';
import {
  ACTIVITY_TYPE_PRESETS,
  cloneParsedTrack,
  createSegmentColorResolver,
  deleteTrackVertex,
  deleteWaypoint,
  matchActivityPreset,
  normalizedTracks,
  sortWaypointsByRoute,
  splitTrackAt,
  trackTotalDistance,
  updateTrackMetadata,
} from './track-ops.js';

const RAIL_TOOLS = [
  { id: 'crop', icon: 'editor-crop', labelKey: 'editor.rail.crop', group: 'geometry', defaultSubMode: 'crop' },
  { id: 'draw', icon: 'edit', labelKey: 'editor.rail.draw', group: 'geometry', defaultSubMode: 'draw' },
  { id: 'topology', icon: 'editor-reverse', labelKey: 'editor.rail.topology', group: 'geometry', defaultSubMode: 'topology' },
  { id: 'clean', icon: 'editor-clean', labelKey: 'editor.rail.clean', group: 'data', defaultSubMode: 'clean' },
  { id: 'waypoint', icon: 'editor-waypoint-add', labelKey: 'editor.rail.waypoint', group: 'data', defaultSubMode: '' },
  { id: 'time', icon: 'editor-time', labelKey: 'editor.rail.time', group: 'data', defaultSubMode: '' },
];

/**
 * Four-zone editor workbench UI (Topbar + Left Rail + Contextual Drawer + Profile Crop Overlay + Context Menu).
 * @param {{
 *   el: Function,
 *   t: Function,
 *   formatDistance: (meters: number) => string,
 *   store: any,
 *   overlay: any,
 *   getTrackName: () => string,
 *   getProfileState: () => any,
 *   getSourceFormat?: (() => string) | null,
 *   isGpxSource?: () => boolean,
 *   supportsHostSave?: boolean,
 *   onSaveTrack: (opts: { id: string, fileName: string, xml: string, content?: string, format?: string, overwrite: boolean, share?: boolean, packRemoteImages?: boolean, onProgress?: (info: { completed: number, total: number, failed: number }) => void }) => Promise<any>,
 *   onListSiblingTracks?: (() => Promise<Array<{ name: string, size: number }>>) | null,
 *   onImportExternalTrack?: ((opts: { mode?: string, name?: string }) => Promise<any>) | null,
 *   onExit: (info?: { overwroteOriginal?: boolean, savedInWeb?: boolean, committed?: any }) => void,
 *   onToggleLayers?: () => void,
 *   isLayersOpen?: () => boolean,
 *   onTogglePins?: () => void,
 *   onShowPins?: () => void,
 *   isPinsVisible?: () => boolean,
 *   getWaypointPhotos?: (wpt: any) => string[],
 *   onOpenWaypointPhotos?: (wpt: any, index?: number, sourceEl?: HTMLElement | null) => void,
 *   onLayoutChange?: () => void,
 *   showToast?: (msg: string, ms?: number) => void,
 * }} opts
 */
export function createEditorShell({
  el,
  t,
  formatDistance,
  store,
  overlay,
  getTrackName,
  getProfileState,
  getSourceFormat = null,
  isGpxSource = () => true,
  supportsHostSave = true,
  onSaveTrack,
  onListSiblingTracks = null,
  onImportExternalTrack = null,
  onExit,
  onToggleLayers = () => {},
  isLayersOpen = () => false,
  onTogglePins = () => {},
  onShowPins = () => {},
  isPinsVisible = () => true,
  getWaypointPhotos = () => [],
  onOpenWaypointPhotos = () => {},
  onLayoutChange = () => {},
  showToast = () => {},
}) {
  /** @returns {string} */
  const resolveSourceFormat = () => {
    if (typeof getSourceFormat === 'function') {
      const explicit = String(getSourceFormat() || '').trim().toLowerCase();
      if (explicit === 'gpx' || explicit === 'kml' || explicit === 'kmz') return explicit;
      return '';
    }
    const clean = String(getTrackName?.() || '').split(/[?#]/)[0];
    const match = clean.match(/\.(gpx|kml|kmz)$/i);
    if (match) return match[1].toLowerCase();
    return isGpxSource() ? 'gpx' : '';
  };
  /** @type {() => void} */
  const handleLayoutChange = onLayoutChange;
  /** @type {(msg: string, ms?: number, tone?: string, options?: any) => void} */
  const notifyToast = showToast;
  let root = null;
  let topbar = null;
  let titleBtn = null;
  let nameEl = null;
  let metaPopover = null;
  let diffEl = null;
  let undoBtn = null;
  let redoBtn = null;
  let resetBtn = null;
  let layersBtn = null;
  let pinsBtn = null;
  let saveBtn = null;
  let saveOptsBtn = null;
  let savePopover = null;
  let saveProgress = null;
  let saveProgressText = null;
  let saveProgressFill = null;
  let exitBtn = null;
  let exitGuard = null;
  let mobileSaveSheet = null;
  let rail = null;
  let dock = null;
  let rightControls = null;
  let drawer = null;
  let drawerTitle = null;
  let drawerHelp = null;
  let drawerTooltip = null;
  let helpTooltipPinned = false;
  let helpHideTimer = 0;
  let drawerBody = null;
  let wptNoteOpen = false;
  let contextMenu = null;
  let modeHint = null;
  let cropOverlay = null;
  let cropDimLeft = null;
  let cropDimRight = null;
  let cropHandleLeft = null;
  let cropHandleRight = null;
  let splitOverlay = null;
  let splitBandsLayer = null;
  let splitHoverLine = null;
  let splitHoverPill = null;

  const railButtons = new Map();
  let activeTool = 'crop';
  let activeSubMode = 'crop';
  let drawerOpen = true;
  let cropFromMeters = 0;
  let cropToMeters = 0;
  let selectedSegIndex = -1;
  let hoveredSegIndex = -1;
  const segmentColorResolver = createSegmentColorResolver();
  let splitFocusLine = null;
  let selectedWptIndex = -1;
  let pendingWptCoords = null;
  let watchFriendly = true;
  let exportFormat = 'gpx';
  let packRemoteImages = false;
  let overwriteOriginal = false;
  let sessionOverwroteOriginal = false;
  let sessionSavedInWeb = false;
  let lastSavedWebTrack = null;
  let lastOverwrittenTrack = null;
  let isSaving = false;
  let saveSequence = 0;
  let sessionId = 0;
  let shellLifecycle = null;
  let cachedTotalMeters = 0;
  let cropRangeLabelEl = null;
  let cropAscentLabelEl = null;
  /** @type {((dirty: boolean) => void) | null} */
  let onCropDirtyChange = null;
  let excludedAnomalyKeys = new Set();
  let excludedAnomalyTrackRef = null;
  let anomalySensitivity = 'standard';
  let inspectedAnomalyKey = '';
  let smoothWindow = 5;
  let gradeAdjusted = true;
  let appendMergeSingle = false;
  let wptBatchOpen = false;
  let milestoneKm = 5;
  let milestoneSummit = true;
  let siblingTracks = [];
  let wptListScrollTop = 0;
  let scrollWptIntoView = false;

  function updateCropStatTexts() {
    if (!cropRangeLabelEl || !cropAscentLabelEl) return;
    const pState = getProfileState?.();
    const summary = pState
      ? summariseRange(pState.points, pState.samples, cropFromMeters, cropToMeters, {
        segments: pState.segments,
      })
      : null;
    cropRangeLabelEl.textContent = t('editor.crop.range', {
      from: formatDistance(cropFromMeters),
      to: formatDistance(cropToMeters),
    });
    const eleUnit = t(isImperial() ? 'unit.ft' : 'unit.m');
    const ascentVal = summary?.ascent != null
      ? `+${Math.round(isImperial() ? summary.ascent * FEET_PER_METER : summary.ascent)} ${eleUnit}`
      : '—';
    cropAscentLabelEl.textContent = t('editor.crop.ascent', { ascent: ascentVal });
    if (onCropDirtyChange) {
      const curTotal = trackTotalDistance(store.getCurrent());
      const dirty = curTotal > 0 && (cropFromMeters > 0.5 || cropToMeters < curTotal - 0.5);
      onCropDirtyChange(dirty);
    }
  }

  function makeBtn(className, iconName, labelText, onClick) {
    const btn = el('button', className);
    btn.type = 'button';
    if (iconName) btn.append(iconElement(iconName, { size: 14 }));
    if (labelText) {
      const span = el('span', 'editor-btn-label', labelText);
      btn.append(span);
    }
    btn.addEventListener('click', onClick);
    return btn;
  }

  function closeContextMenu() {
    if (contextMenu) contextMenu.hidden = true;
  }

  function hideExitGuard() {
    closeMobileSaveSheet();
    if (exitGuard) exitGuard.hidden = true;
  }

  function updateCropOverlayPositions() {
    if (!cropOverlay || cropOverlay.hidden) return;
    const current = store.getCurrent();
    const total = Math.max(1, trackTotalDistance(current));
    const width = cropOverlay.clientWidth;
    if (width <= 0) return;

    const leftRatio = Math.max(0, Math.min(1, cropFromMeters / total));
    const rightRatio = Math.max(leftRatio, Math.min(1, cropToMeters / total));
    const leftPx = leftRatio * width;
    const rightPx = rightRatio * width;

    cropDimLeft.style.width = `${leftPx.toFixed(1)}px`;
    cropDimRight.style.width = `${Math.max(0, width - rightPx).toFixed(1)}px`;
    cropHandleLeft.style.transform = `translate3d(${leftPx.toFixed(1)}px, 0, 0)`;
    cropHandleRight.style.transform = `translate3d(${rightPx.toFixed(1)}px, 0, 0)`;
  }

  function updateSplitHoverDisplay(alongMeters) {
    if (!splitOverlay || !splitHoverLine || !splitHoverPill) return;
    if (alongMeters == null || !Number.isFinite(alongMeters) || !store.isActive()
      || activeTool !== 'crop' || activeSubMode !== 'split') {
      splitHoverLine.hidden = true;
      splitHoverPill.hidden = true;
      return;
    }
    const total = Math.max(1, trackTotalDistance(store.getCurrent()));
    const width = splitOverlay.clientWidth;
    if (width <= 0) {
      splitHoverLine.hidden = true;
      splitHoverPill.hidden = true;
      return;
    }
    const ratio = Math.max(0, Math.min(1, alongMeters / total));
    const px = ratio * width;
    splitHoverLine.style.transform = `translate3d(${px.toFixed(1)}px, 0, 0)`;
    splitHoverLine.hidden = false;
    splitHoverPill.textContent = formatDistance(alongMeters);
    const pillClamped = Math.max(36, Math.min(width - 36, px));
    splitHoverPill.style.transform = `translate3d(${pillClamped.toFixed(1)}px, 0, 0) translateX(-50%)`;
    splitHoverPill.hidden = false;
  }

  function getSplitBoundaryMeters(parsed) {
    const tracks = normalizedTracks(parsed);
    if (tracks.length <= 1) return [];
    const boundaries = [];
    let acc = 0;
    for (let i = 0; i < tracks.length - 1; i += 1) {
      acc += trackTotalDistance({ name: '', tracks: [tracks[i]], routes: [], waypoints: [] });
      boundaries.push(acc);
    }
    return boundaries;
  }

  function highlightSnappedDivider(snappedMeters) {
    if (!splitBandsLayer) return;
    for (const node of splitBandsLayer.querySelectorAll('.editor-split-divider')) {
      const m = Number(node.dataset.meters);
      const hit = snappedMeters != null && Math.abs(m - snappedMeters) < 0.5;
      node.classList.toggle('is-snapped', hit);
    }
  }

  function updateSplitProfileHighlight(activeIdx) {
    if (!splitBandsLayer) return;
    const hasActive = activeIdx >= 0;
    let activeBand = null;
    for (const node of splitBandsLayer.querySelectorAll('.editor-split-band')) {
      const idx = Number(node.dataset.segIndex);
      const isHit = hasActive && idx === activeIdx;
      node.classList.toggle('is-highlighted', isHit);
      node.classList.toggle('is-dimmed', hasActive && !isHit);
      if (isHit) activeBand = node;
    }
    const focusedDividers = [];
    for (const div of splitBandsLayer.querySelectorAll('.editor-split-divider')) {
      const leftSeg = Number(div.dataset.leftSeg);
      const rightSeg = Number(div.dataset.rightSeg);
      const isFocused = hasActive && (leftSeg === activeIdx || rightSeg === activeIdx);
      div.classList.toggle('is-focused', isFocused);
      div.classList.remove('is-flip-left');
      if (isFocused) focusedDividers.push(div);
    }
    if (focusedDividers.length === 2) {
      const px0 = Number(focusedDividers[0].dataset.px);
      const px1 = Number(focusedDividers[1].dataset.px);
      if (Math.abs(px1 - px0) < 54) {
        focusedDividers[0].classList.add('is-flip-left');
      }
    }
    if (splitFocusLine) {
      if (activeBand) {
        splitFocusLine.style.left = `${activeBand.dataset.midPx || '0'}px`;
        splitFocusLine.style.setProperty('--split-color', activeBand.dataset.color || 'var(--editor-keep)');
        splitFocusLine.hidden = false;
      } else {
        splitFocusLine.hidden = true;
      }
    }
  }

  function syncSegmentHighlight() {
    const activeIdx = hoveredSegIndex >= 0 ? hoveredSegIndex : selectedSegIndex;
    overlay.setHighlightedSegment?.(activeIdx);
    updateSplitProfileHighlight(activeIdx);
  }

  function renderSplitProfileMarkers() {
    if (!splitOverlay || !splitBandsLayer || splitOverlay.hidden) return;
    splitBandsLayer.textContent = '';
    splitFocusLine = null;
    const current = store.getCurrent();
    const tracks = normalizedTracks(current);
    if (tracks.length <= 1) return;
    const total = trackTotalDistance(current);
    const width = splitOverlay.clientWidth;
    if (!(total > 0) || width <= 0) return;

    const colors = segmentColorResolver.resolve(tracks);
    const MIN_DIVIDER_TAG_GAP_PX = 54;
    let lastTagPx = -Infinity;
    let acc = 0;
    tracks.forEach((trk, idx) => {
      const len = trackTotalDistance({ name: '', tracks: [trk], routes: [], waypoints: [] });
      const startPx = (acc / total) * width;
      const endPx = ((acc + len) / total) * width;
      const color = colors[idx];
      const bandWidth = Math.max(4, endPx - startPx);
      const bandLeft = Math.min(startPx, Math.max(0, width - bandWidth));
      const midPx = Math.max(2, Math.min(width - 2, (startPx + endPx) * 0.5));

      const band = el('div', 'editor-split-band');
      band.style.left = `${bandLeft.toFixed(1)}px`;
      band.style.width = `${bandWidth.toFixed(1)}px`;
      band.style.setProperty('--split-color', color);
      band.dataset.segIndex = String(idx);
      band.dataset.midPx = midPx.toFixed(1);
      band.dataset.color = color;
      splitBandsLayer.append(band);

      if (idx > 0) {
        const divider = el('div', 'editor-split-divider');
        divider.style.left = `${startPx.toFixed(1)}px`;
        divider.dataset.meters = String(acc);
        divider.dataset.px = startPx.toFixed(1);
        divider.dataset.leftSeg = String(idx - 1);
        divider.dataset.rightSeg = String(idx);
        const crowded = (startPx - lastTagPx < MIN_DIVIDER_TAG_GAP_PX) || (width - startPx < 48);
        if (crowded) {
          divider.classList.add('is-crowded');
        } else {
          lastTagPx = startPx;
        }
        const tag = el('span', 'editor-split-divider-tag', formatDistance(acc));
        divider.append(tag);
        splitBandsLayer.append(divider);
      }
      acc += len;
    });

    splitFocusLine = el('div', 'editor-split-focus-line');
    splitFocusLine.hidden = true;
    splitBandsLayer.append(splitFocusLine);
    const activeIdx = hoveredSegIndex >= 0 ? hoveredSegIndex : selectedSegIndex;
    updateSplitProfileHighlight(activeIdx);
  }

  function mountSplitOverlay(plot) {
    if (!plot) return;
    if (!splitOverlay || splitOverlay.parentElement !== plot) {
      splitOverlay = el('div', 'editor-split-overlay');
      splitOverlay.hidden = true;
      splitBandsLayer = el('div', 'editor-split-bands');
      splitHoverLine = el('div', 'editor-split-hover-line');
      splitHoverLine.hidden = true;
      splitHoverPill = el('span', 'editor-split-hover-pill');
      splitHoverPill.hidden = true;
      splitOverlay.append(splitBandsLayer, splitHoverLine, splitHoverPill);

      const metersAtEvent = (event) => {
        const rect = splitOverlay.getBoundingClientRect();
        const total = trackTotalDistance(store.getCurrent());
        if (rect.width <= 0 || !(total > 0)) return null;
        const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
        return ratio * total;
      };
      splitOverlay.addEventListener('pointermove', (event) => {
        if (!store.isActive() || activeTool !== 'crop' || activeSubMode !== 'split') return;
        const meters = metersAtEvent(event);
        if (meters == null) return;
        updateSplitHoverDisplay(meters);
        overlay.showSplitPreviewAt?.(meters);
      });
      splitOverlay.addEventListener('pointerleave', () => {
        updateSplitHoverDisplay(null);
        overlay.showSplitPreviewAt?.(null);
      });
      splitOverlay.addEventListener('click', (event) => {
        if (!store.isActive() || activeTool !== 'crop' || activeSubMode !== 'split') return;
        event.preventDefault();
        event.stopPropagation();
        const meters = metersAtEvent(event);
        if (meters == null) return;
        const current = store.getCurrent();
        const total = trackTotalDistance(current);
        if (!(meters > 0 && meters < total)) return;
        updateSplitHoverDisplay(null);
        overlay.showSplitPreviewAt?.(null);
        store.apply('split', splitTrackAt(current, meters), { owned: true });
      });
      plot.append(splitOverlay);
    }
    const isSplitInteractive = store.isActive() && activeTool === 'crop' && activeSubMode === 'split';
    const hasMultipleTracks = store.isActive() && normalizedTracks(store.getCurrent()).length > 1;
    splitOverlay.classList.toggle('is-interactive', isSplitInteractive);
    splitOverlay.hidden = !(isSplitInteractive || hasMultipleTracks);
    if (!isSplitInteractive) updateSplitHoverDisplay(null);
    if (!splitOverlay.hidden) renderSplitProfileMarkers();
  }

  let cropResizeObserver = null;

  function mountCropOverlay() {
    const pState = getProfileState?.();
    const plot = pState?.chart || pState?.plot;
    if (!plot) return;
    if (!cropOverlay || cropOverlay.parentElement !== plot) {
      cropResizeObserver?.disconnect();
      cropResizeObserver = null;
      cropOverlay = el('div', 'editor-crop-overlay');
      cropOverlay.hidden = true;
      cropDimLeft = el('div', 'editor-crop-dim editor-crop-dim-left');
      cropDimRight = el('div', 'editor-crop-dim editor-crop-dim-right');
      cropHandleLeft = el('div', 'editor-crop-handle');
      cropHandleLeft.append(el('span', 'editor-crop-handle-pill'));
      cropHandleRight = el('div', 'editor-crop-handle');
      cropHandleRight.append(el('span', 'editor-crop-handle-pill'));
      cropOverlay.append(cropDimLeft, cropDimRight, cropHandleLeft, cropHandleRight);

      const bindDrag = (handle, isLeft) => {
        handle.addEventListener('pointerdown', (event) => {
          event.preventDefault();
          event.stopPropagation();
          handle.setPointerCapture?.(event.pointerId);
          const current = store.getCurrent();
          cachedTotalMeters = trackTotalDistance(current);
          const snapNodes = getSplitBoundaryMeters(current);
          let dragFrame = 0;
          let latestClientX = event.clientX;
          let latestAltKey = event.altKey;
          const flushDrag = () => {
            dragFrame = 0;
            const rect = cropOverlay.getBoundingClientRect();
            if (rect.width <= 0 || cachedTotalMeters <= 0) return;
            const rawRatio = (latestClientX - rect.left) / rect.width;
            const ratio = Math.max(0, Math.min(1, rawRatio));
            let meters = ratio * cachedTotalMeters;
            const minSpan = Math.min(cachedTotalMeters * 0.02, 50);
            let snappedNode = null;
            const atEdge = isLeft ? rawRatio <= 0 : rawRatio >= 1;
            const edgeMeters = isLeft ? 0 : cachedTotalMeters;
            if (!latestAltKey && !atEdge && snapNodes.length > 0) {
              const snapRadiusMeters = (5 / rect.width) * cachedTotalMeters;
              const edgeDist = Math.abs(meters - edgeMeters);
              let bestDist = Math.min(snapRadiusMeters, edgeDist);
              for (const node of snapNodes) {
                const valid = isLeft
                  ? node <= cropToMeters - minSpan
                  : node >= cropFromMeters + minSpan;
                if (!valid) continue;
                const d = Math.abs(node - meters);
                if (d < bestDist) {
                  bestDist = d;
                  snappedNode = node;
                }
              }
              if (snappedNode != null) meters = snappedNode;
            }
            if (!latestAltKey && snappedNode == null) {
              const edgeSnapMeters = (4 / rect.width) * cachedTotalMeters;
              if (Math.abs(meters - edgeMeters) <= edgeSnapMeters) {
                meters = edgeMeters;
              }
            }
            handle.classList.toggle('is-snapped', snappedNode != null);
            highlightSnappedDivider(snappedNode);
            if (isLeft) {
              cropFromMeters = Math.min(meters, cropToMeters - minSpan);
            } else {
              cropToMeters = Math.max(meters, cropFromMeters + minSpan);
            }
            overlay.setCropRange(cropFromMeters, cropToMeters);
            updateCropOverlayPositions();
            updateCropStatTexts();
          };
          const onMove = (moveEvent) => {
            latestClientX = moveEvent.clientX;
            latestAltKey = moveEvent.altKey;
            if (!dragFrame) dragFrame = requestAnimationFrame(flushDrag);
          };
          const onUp = () => {
            if (dragFrame) {
              cancelAnimationFrame(dragFrame);
              flushDrag();
            }
            handle.classList.remove('is-snapped');
            highlightSnappedDivider(null);
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
          };
          const dragSignal = shellLifecycle?.signal;
          window.addEventListener('pointermove', onMove, { signal: dragSignal });
          window.addEventListener('pointerup', onUp, { signal: dragSignal });
          window.addEventListener('pointercancel', onUp, { signal: dragSignal });
        });
      };
      bindDrag(cropHandleLeft, true);
      bindDrag(cropHandleRight, false);
      plot.append(cropOverlay);
      if (typeof ResizeObserver === 'function') {
        cropResizeObserver = new ResizeObserver(() => {
          updateCropOverlayPositions();
          renderSplitProfileMarkers();
        });
        cropResizeObserver.observe(plot);
      }
    }
    const needsProfile = store.isActive()
      && activeTool === 'crop'
      && (activeSubMode === 'crop' || activeSubMode === 'split');
    if (needsProfile && pState.isCollapsed?.()) {
      pState.setCollapsed?.(false, { instant: true });
    }
    const showHandles = store.isActive() && activeTool === 'crop' && activeSubMode === 'crop';
    cropOverlay.hidden = !showHandles;
    if (showHandles) updateCropOverlayPositions();
    mountSplitOverlay(plot);
  }

  function updateTopbar() {
    if (!topbar || !store.isActive()) return;
    const snap = store.snapshot();
    topbar.classList.toggle('is-dirty', snap.dirty);
    const current = store.getCurrent();
    const displayName = current?.name || getTrackName() || t('file.untitled');
    nameEl.textContent = displayName;
    if (titleBtn) {
      titleBtn.title = `${displayName} · ${t('editor.meta.editTitle')}`;
      titleBtn.setAttribute('aria-label', `${t('editor.meta.editTitle')}: ${displayName}`);
    }
    undoBtn.disabled = !snap.canUndo;
    redoBtn.disabled = !snap.canRedo;
    resetBtn.disabled = !snap.dirty && !snap.canUndo;

    const diff = store.diffSummary();
    if (diff) {
      const dist = formatDistance(diff.currentDistanceMeters);
      const delta = diff.distanceDeltaMeters;
      const deltaText = Math.abs(delta) >= 10
        ? ` (${delta > 0 ? '+' : '-'}${formatDistance(Math.abs(delta))})`
        : '';
      diffEl.textContent = `${dist}${deltaText}`;
    }
    requestAnimationFrame(() => handleLayoutChange());
  }

  function updateModeHint() {
    if (!modeHint) return;
    if (!store.isActive()) {
      modeHint.hidden = true;
      document.documentElement.style.setProperty('--editor-hint-offset', '0px');
      return;
    }
    if (isMobilePlatform()) {
      modeHint.classList.remove('is-interactive');
      if (document.body?.classList.contains('mobile-hud') && drawerOpen) {
        modeHint.hidden = true;
        document.documentElement.style.setProperty('--editor-hint-offset', '0px');
        return;
      }
      if (activeTool === 'draw' && activeSubMode === 'box-erase' && typeof overlay.setBoxTouchPan === 'function') {
        const panOn = Boolean(overlay.isBoxTouchPan?.());
        const textNode = el('span', '', t(panOn ? 'editor.touchHint.boxPan' : 'editor.touchHint.boxErase'));
        const toggleBtn = el(
          'button',
          'editor-mode-hint-btn',
          t(panOn ? 'editor.touch.boxToggleErase' : 'editor.touch.boxTogglePan'),
        );
        toggleBtn.type = 'button';
        toggleBtn.addEventListener('click', (event) => {
          event.stopPropagation();
          overlay.setBoxTouchPan(!panOn);
          updateModeHint();
        });
        modeHint.classList.add('is-interactive');
        modeHint.replaceChildren(textNode, toggleBtn);
        modeHint.hidden = false;
        document.documentElement.style.setProperty('--editor-hint-offset', '42px');
        return;
      }
      let touchKey = '';
      if (activeTool === 'draw' && (activeSubMode === 'draw' || activeSubMode === '')) {
        touchKey = 'editor.touchHint.draw';
      } else if (activeTool === 'draw' && activeSubMode === 'box-erase') {
        touchKey = overlay.isBoxTouchPan?.() ? 'editor.touchHint.boxPan' : 'editor.touchHint.boxErase';
      } else if (activeTool === 'draw' && activeSubMode === 'vertex') {
        touchKey = 'editor.touchHint.vertex';
      } else if (activeTool === 'crop' && activeSubMode === 'split') {
        touchKey = 'editor.touchHint.split';
      } else if (activeTool === 'topology' && activeSubMode === 'loop-start') {
        touchKey = 'editor.touchHint.loopStart';
      } else if (activeTool === 'waypoint') {
        touchKey = overlay.isWaypointOffTrack?.() ? 'editor.touchHint.waypointFree' : 'editor.touchHint.waypointSnap';
      }
      if (!touchKey) {
        modeHint.hidden = true;
        document.documentElement.style.setProperty('--editor-hint-offset', '0px');
        return;
      }
      modeHint.textContent = t(touchKey);
      modeHint.hidden = false;
      document.documentElement.style.setProperty('--editor-hint-offset', '36px');
      return;
    }
    /** @type {Array<[string, string, boolean?, boolean?]> | null} */
    let items = null;
    if (activeTool === 'draw' && (activeSubMode === 'draw' || activeSubMode === '')) {
      items = [
        [t('editor.keyHint.leftClick'), t('editor.keyHint.drawAdd'), false],
        [t('editor.keyHint.rightDrag'), t('editor.keyHint.pan'), true],
        ['Backspace', t('editor.keyHint.undo'), false],
      ];
    } else if (activeTool === 'draw' && activeSubMode === 'box-erase') {
      items = [
        [t('editor.keyHint.leftDrag'), t('editor.keyHint.boxErase'), false],
        [t('editor.keyHint.rightDrag'), t('editor.keyHint.pan'), true],
      ];
    } else if (activeTool === 'draw' && activeSubMode === 'vertex') {
      items = [
        [t('editor.keyHint.leftDrag'), t('editor.keyHint.dragVertex'), false],
        ['+', t('editor.keyHint.insertVertex'), false],
        [t('editor.keyHint.rightClick'), t('editor.keyHint.deleteVertex'), true],
      ];
    } else if (activeTool === 'crop' && activeSubMode === 'split') {
      items = [
        [t('editor.keyHint.leftClick'), t('editor.keyHint.split'), false],
        [t('editor.keyHint.leftDrag'), t('editor.keyHint.pan'), true],
      ];
    } else if (activeTool === 'topology' && activeSubMode === 'loop-start') {
      items = [
        [t('editor.keyHint.leftClick'), t('editor.keyHint.loopStart'), false],
        [t('editor.keyHint.leftDrag'), t('editor.keyHint.pan'), true],
      ];
    } else if (activeTool === 'waypoint') {
      items = [
        [t('editor.keyHint.leftClick'), t('editor.keyHint.addWaypoint'), false],
        [t('editor.keyHint.altClick'), t('editor.keyHint.addWaypointOffTrack'), false],
      ];
    }
    if (!items) {
      modeHint.hidden = true;
      document.documentElement.style.setProperty('--editor-hint-offset', '0px');
      return;
    }
    const frag = document.createDocumentFragment();
    items.forEach(([keyLabel, actionLabel, secondary], idx) => {
      if (idx > 0) {
        const sep = el('span', secondary ? 'editor-mode-hint-sep is-secondary' : 'editor-mode-hint-sep', '\u00b7');
        frag.append(sep);
      }
      const item = el('span', secondary ? 'editor-mode-hint-item is-secondary' : 'editor-mode-hint-item');
      item.append(el('kbd', 'control-key', keyLabel), el('span', null, actionLabel));
      frag.append(item);
    });
    modeHint.replaceChildren(frag);
    modeHint.hidden = false;
    document.documentElement.style.setProperty('--editor-hint-offset', '40px');
  }

  function syncEditorNeedsProfile() {
    const needsProfile = store.isActive()
      && activeTool === 'crop'
      && (activeSubMode === 'crop' || activeSubMode === '');
    document.body?.classList.toggle('editor-needs-profile', needsProfile);
  }

  function updateRail() {
    for (const [id, btn] of railButtons.entries()) {
      const pressed = id === activeTool;
      btn.setAttribute('aria-pressed', String(pressed));
    }
    if (drawer) drawer.hidden = !drawerOpen;
    if (dock) dock.classList.toggle('is-collapsed', !drawerOpen);
    syncEditorNeedsProfile();
    updateModeHint();
    handleLayoutChange();
  }

  function setPendingWaypointCoords(coords, { animate = false } = {}) {
    pendingWptCoords = coords || null;
    overlay.setPendingWaypoint?.(pendingWptCoords, { animate });
  }

  function ensureWaypointVisibility() {
    if (activeTool !== 'waypoint') return;
    if (!isPinsVisible()) {
      onShowPins();
      overlay.setWaypointsVisible?.(true);
      syncTopbarMapControls();
    }
  }

  function ensureWaypointSelection() {
    if (document.body?.classList.contains('mobile-hud')) return;
    if (activeTool !== 'waypoint' || selectedWptIndex >= 0 || pendingWptCoords) return;
    const ordered = sortWaypointsByRoute(store.getCurrent());
    if (ordered.length > 0) {
      selectedWptIndex = ordered[0].index;
      overlay.setSelectedWaypoint(selectedWptIndex);
    }
  }

  const drawers = createEditorDrawers({
    el,
    t,
    formatDistance,
    makeBtn,
    store,
    overlay,
    notifyToast,
    getDrawerBody: () => drawerBody,
    mountCropOverlay,
    updateCropOverlayPositions,
    updateCropStatTexts,
    renderDrawer: (opts) => renderDrawer(opts),
    getWaypointPhotos,
    onOpenWaypointPhotos,
    hasProfileChart: () => Boolean(getProfileState?.()?.chart || getProfileState?.()?.plot),
    setCropStatEls: (rangeEl, ascentEl, onDirty = null) => {
      cropRangeLabelEl = rangeEl;
      cropAscentLabelEl = ascentEl;
      onCropDirtyChange = typeof onDirty === 'function' ? onDirty : null;
    },
    state: {
      getSubMode: () => activeSubMode,
      refreshModeHint: () => updateModeHint(),
      setDrawerOpen: (open) => {
        drawerOpen = Boolean(open);
        updateRail();
      },
      setSubMode: (mode) => {
        activeSubMode = mode;
        if (mode !== 'split' && mode !== 'crop') {
          selectedSegIndex = -1;
          hoveredSegIndex = -1;
          syncSegmentHighlight();
        }
        syncEditorNeedsProfile();
        updateModeHint();
      },
      getSegmentColors: (tracks) => segmentColorResolver.resolve(tracks),
      getSelectedSegIndex: () => selectedSegIndex,
      setSelectedSegIndex: (idx) => {
        selectedSegIndex = Number.isInteger(idx) ? idx : -1;
        syncSegmentHighlight();
      },
      setHoveredSegIndex: (idx) => {
        hoveredSegIndex = Number.isInteger(idx) ? idx : -1;
        syncSegmentHighlight();
      },
      getCropRange: () => ({ from: cropFromMeters, to: cropToMeters }),
      setCropRange: (from, to) => { cropFromMeters = from; cropToMeters = to; },
      getSelectedWptIndex: () => selectedWptIndex,
      setSelectedWptIndex: (idx) => { selectedWptIndex = idx; },
      getPendingWptCoords: () => pendingWptCoords,
      setPendingWptCoords: (coords) => { setPendingWaypointCoords(coords, { animate: false }); },
      getWptNoteOpen: () => wptNoteOpen,
      setWptNoteOpen: (openVal) => { wptNoteOpen = openVal; },
      getWptScrollTop: () => wptListScrollTop,
      consumeScrollWptIntoView: () => {
        const val = scrollWptIntoView;
        scrollWptIntoView = false;
        return val;
      },
      getExcludedAnomalyKeys: () => excludedAnomalyKeys,
      getAnomalySensitivity: () => anomalySensitivity,
      setAnomalySensitivity: (mode) => {
        const next = mode === 'strict' || mode === 'relaxed' ? mode : 'standard';
        anomalySensitivity = next;
        inspectedAnomalyKey = '';
        overlay.setAnomalySensitivity?.(next);
      },
      getInspectedAnomalyKey: () => inspectedAnomalyKey,
      setInspectedAnomalyKey: (key) => { inspectedAnomalyKey = key || ''; },
      getSmoothWindow: () => smoothWindow,
      setSmoothWindow: (win) => { smoothWindow = win; },
      getGradeAdjusted: () => gradeAdjusted,
      setGradeAdjusted: (val) => { gradeAdjusted = Boolean(val); },
      getAppendMergeSingle: () => appendMergeSingle,
      setAppendMergeSingle: (val) => { appendMergeSingle = Boolean(val); },
      getWptBatchOpen: () => wptBatchOpen,
      setWptBatchOpen: (val) => { wptBatchOpen = Boolean(val); },
      getMilestoneKm: () => milestoneKm,
      setMilestoneKm: (val) => { milestoneKm = Number(val) || 5; },
      getMilestoneSummit: () => milestoneSummit,
      setMilestoneSummit: (val) => { milestoneSummit = Boolean(val); },
      getSiblingTracks: () => siblingTracks,
    },
    onImportExternalTrack,
  });

  function closeSavePopover() {
    if (savePopover) savePopover.hidden = true;
    saveOptsBtn?.setAttribute('aria-expanded', 'false');
  }

  function closeMetaPopover() {
    if (metaPopover) metaPopover.hidden = true;
    titleBtn?.setAttribute('aria-expanded', 'false');
  }

  function resolveActivityInput(rawValue) {
    const trimmed = String(rawValue || '').trim();
    if (!trimmed) return null;
    const direct = matchActivityType(trimmed);
    if (direct) return direct;
    const lowered = trimmed.toLowerCase();
    for (const key of KNOWN_ACTIVITY_TYPES) {
      if (t(`activity.${key}`).trim().toLowerCase() === lowered) return key;
    }
    return trimmed;
  }

  function buildMetaPopoverContent() {
    if (!metaPopover) return;
    metaPopover.textContent = '';
    const current = store.getCurrent();
    const initialName = current?.name || '';
    const initialDesc = current?.description || '';
    const initialActivity = current?.activityType || '';
    const initialKnown = matchActivityType(initialActivity);
    const initialPreset = matchActivityPreset(initialActivity);

    const head = el('div', 'editor-meta-header');
    head.append(el('strong', 'editor-meta-title', t('editor.meta.title')));
    metaPopover.append(head);

    const nameField = el('label', 'editor-meta-field');
    nameField.append(el('span', 'editor-meta-label', t('editor.meta.name')));
    const nameInput = el('input', 'editor-input');
    nameInput.type = 'text';
    nameInput.dataset.metaField = 'name';
    nameInput.value = initialName;
    nameInput.placeholder = getTrackName() || t('editor.meta.namePlaceholder');
    nameField.append(nameInput);
    metaPopover.append(nameField);

    const actField = el('div', 'editor-meta-field');
    actField.append(el('span', 'editor-meta-label', t('editor.meta.activityType')));
    const presetRow = el('div', 'editor-meta-presets');
    const actInput = el('input', 'editor-input');
    actInput.type = 'text';
    actInput.dataset.metaField = 'activityType';
    actInput.value = initialKnown ? t(`activity.${initialKnown}`) : initialActivity;
    actInput.placeholder = t('editor.meta.activityPlaceholder');

    const presetBtns = new Map();
    const syncPresetChips = () => {
      const matched = matchActivityPreset(resolveActivityInput(actInput.value));
      for (const [key, btn] of presetBtns.entries()) {
        const active = matched === key;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
      }
    };
    for (const preset of ACTIVITY_TYPE_PRESETS) {
      const chip = el('button', 'editor-meta-preset', t(`activity.${preset}`));
      chip.type = 'button';
      chip.dataset.activityPreset = preset;
      chip.setAttribute('aria-pressed', String(initialPreset === preset));
      chip.classList.toggle('is-active', initialPreset === preset);
      chip.addEventListener('click', () => {
        const currentResolved = resolveActivityInput(actInput.value);
        actInput.value = currentResolved === preset ? '' : t(`activity.${preset}`);
        syncPresetChips();
      });
      presetBtns.set(preset, chip);
      presetRow.append(chip);
    }
    actInput.addEventListener('input', syncPresetChips);
    actField.append(presetRow, actInput);
    metaPopover.append(actField);

    const descField = el('label', 'editor-meta-field');
    descField.append(el('span', 'editor-meta-label', t('editor.meta.description')));
    const descInput = el('textarea', 'editor-input editor-meta-textarea');
    descInput.rows = 3;
    descInput.dataset.metaField = 'description';
    descInput.value = initialDesc;
    descInput.placeholder = t('editor.meta.descriptionPlaceholder');
    descField.append(descInput);
    metaPopover.append(descField);

    const applyChanges = () => {
      const nextName = nameInput.value.trim() || null;
      const nextDesc = descInput.value.trim() || null;
      const nextActivity = resolveActivityInput(actInput.value);
      const cur = store.getCurrent();
      const unchanged = (cur?.name || null) === nextName
        && (cur?.description || null) === nextDesc
        && (cur?.activityType || null) === nextActivity;
      if (!unchanged) {
        store.apply('metadata', updateTrackMetadata(cur, {
          name: nextName,
          description: nextDesc,
          activityType: nextActivity,
        }), { owned: true });
      }
      closeMetaPopover();
      titleBtn?.focus({ preventScroll: true });
    };

    const actions = el('div', 'editor-meta-actions');
    const cancelBtn = makeBtn('editor-btn', null, t('editor.cancel'), () => {
      closeMetaPopover();
      titleBtn?.focus({ preventScroll: true });
    });
    const applyBtn = makeBtn('editor-btn editor-btn-primary', null, t('editor.meta.apply'), applyChanges);
    applyBtn.dataset.metaAction = 'apply';
    actions.append(cancelBtn, applyBtn);
    metaPopover.append(actions);

    requestAnimationFrame(() => nameInput.focus({ preventScroll: true }));
  }

  function syncSaveButtonLabel() {
    if (!saveBtn) return;
    const fmtMeta = EXPORT_FORMATS.find((item) => item.id === exportFormat) || EXPORT_FORMATS[0];
    const shortFormat = fmtMeta.id === 'geojson' ? 'GeoJSON' : fmtMeta.id.toUpperCase();
    const srcFmt = resolveSourceFormat();
    const isOverwrite = Boolean(overwriteOriginal && (srcFmt === 'gpx' || srcFmt === 'kml' || srcFmt === 'kmz') && fmtMeta.id === srcFmt);
    const label = t(isOverwrite ? 'editor.overwriteFormat' : 'editor.saveFormat', { format: shortFormat });
    const span = saveBtn.querySelector('.editor-btn-label');
    if (span) span.textContent = label;
    saveBtn.classList.toggle('is-overwrite', isOverwrite);
    saveBtn.title = `${label} (Ctrl+S)`;
    saveBtn.setAttribute('aria-label', label);
  }

  function buildSavePopoverContent() {
    if (!savePopover) return;
    savePopover.textContent = '';

    const availableFormats = supportsHostSave
      ? EXPORT_FORMATS
      : EXPORT_FORMATS.filter((item) => item.id !== 'kmz');
    if (!supportsHostSave && exportFormat === 'kmz') exportFormat = 'kml';

    const fmtRow = el('label', 'editor-save-format-row');
    const fmtLabel = el('span', 'editor-save-format-label', t('editor.save.format'));
    const fmtSelect = el('select', 'editor-save-format-select');
    for (const item of availableFormats) {
      const opt = el('option', '', item.label);
      opt.value = item.id;
      if (item.id === exportFormat) opt.selected = true;
      fmtSelect.append(opt);
    }
    fmtRow.append(fmtLabel, fmtSelect);

    const wfRow = el('label', 'editor-check-row');
    const wfCheck = el('input');
    wfCheck.type = 'checkbox';
    wfCheck.checked = watchFriendly;
    wfCheck.addEventListener('change', () => { watchFriendly = wfCheck.checked; });
    wfRow.append(wfCheck, el('span', '', t('editor.save.watchFriendly')));

    const owRow = el('label', 'editor-check-row');
    const owCheck = el('input');
    owCheck.type = 'checkbox';
    const owLabel = el('span', '');
    owRow.append(owCheck, owLabel);

    const owNote = el('div', 'editor-save-note', t('editor.save.overwriteKmlNote'));
    owNote.dataset.saveOption = 'overwrite-kml-note';
    owNote.hidden = true;

    const tcxNote = el('div', 'editor-save-note', t('editor.save.tcxNoTimestampsNote'));
    tcxNote.dataset.saveOption = 'tcx-no-time-note';
    tcxNote.hidden = true;

    const kmzRemoteRow = el('label', 'editor-check-row');
    kmzRemoteRow.dataset.saveOption = 'kmz-remote';
    const kmzRemoteCheck = el('input');
    kmzRemoteCheck.type = 'checkbox';
    kmzRemoteCheck.checked = packRemoteImages;
    kmzRemoteCheck.addEventListener('change', () => { packRemoteImages = kmzRemoteCheck.checked; });
    kmzRemoteRow.append(kmzRemoteCheck, el('span', '', t('editor.save.kmzPackRemote')));

    const syncSavePopoverState = () => {
      if (!supportsHostSave && exportFormat === 'kmz') exportFormat = 'kml';
      const isGpxFmt = exportFormat === 'gpx';
      const isKmzFmt = supportsHostSave && exportFormat === 'kmz';
      const srcFmt = resolveSourceFormat();
      const isOverwritableSource = supportsHostSave && (srcFmt === 'gpx' || srcFmt === 'kml' || srcFmt === 'kmz');
      wfCheck.disabled = !isGpxFmt;
      wfRow.classList.toggle('is-disabled', !isGpxFmt);

      const allowOverwrite = supportsHostSave && isOverwritableSource && exportFormat === srcFmt;
      if (!allowOverwrite) overwriteOriginal = false;
      owRow.hidden = !supportsHostSave;
      owCheck.checked = allowOverwrite && overwriteOriginal;
      owCheck.disabled = !allowOverwrite;
      owRow.classList.toggle('is-disabled', !allowOverwrite);
      owLabel.textContent = t(allowOverwrite
        ? 'editor.save.overwrite'
        : (isOverwritableSource ? 'editor.save.overwriteSameFormatOnly' : 'editor.save.overwriteUnsupported'));

      const showKmlNote = allowOverwrite && overwriteOriginal && (exportFormat === 'kml' || exportFormat === 'kmz');
      owNote.hidden = !showKmlNote;

      const showTcxNote = exportFormat === 'tcx' && !hasTrackTimestamps(store.getCurrent());
      tcxNote.hidden = !showTcxNote;

      kmzRemoteRow.hidden = !isKmzFmt;
      if (!isKmzFmt) packRemoteImages = false;
      kmzRemoteCheck.checked = packRemoteImages;
      syncSaveButtonLabel();
    };

    owCheck.addEventListener('change', () => {
      overwriteOriginal = owCheck.checked;
      syncSavePopoverState();
    });

    fmtSelect.addEventListener('change', () => {
      exportFormat = fmtSelect.value || 'gpx';
      syncSavePopoverState();
    });
    syncSavePopoverState();

    savePopover.append(fmtRow, tcxNote, wfRow, owRow, owNote, kmzRemoteRow);
  }

  function renderDrawer({ preserveWptScroll = false } = {}) {
    if (!drawerBody || !store.isActive()) return;
    const prevList = drawerBody.querySelector('.editor-wpt-list');
    if (prevList) wptListScrollTop = prevList.scrollTop;
    else if (activeTool !== 'waypoint' || !preserveWptScroll) wptListScrollTop = 0;
    drawerBody.textContent = '';
    const toolMeta = RAIL_TOOLS.find((item) => item.id === activeTool) || RAIL_TOOLS[0];
    drawerTitle.textContent = t(toolMeta.labelKey);
    if (drawerHelp) {
      const helpLabel = t('editor.help.buttonTitle');
      drawerHelp.hidden = false;
      drawerHelp.title = helpLabel;
      drawerHelp.setAttribute('aria-label', helpLabel);
      if (drawerTooltip && !drawerTooltip.hidden) {
        if (!drawerOpen || drawerTooltip.dataset.tool !== toolMeta.id) {
          closeHelpTooltip();
        } else {
          buildHelpTooltipContent(toolMeta);
          positionHelpTooltip();
        }
      }
    }

    if (activeTool === 'crop') drawers.renderCropDrawer();
    else if (activeTool === 'clean') drawers.renderCleanDrawer();
    else if (activeTool === 'topology') drawers.renderTopologyDrawer();
    else if (activeTool === 'draw') drawers.renderDrawDrawer();
    else if (activeTool === 'waypoint') drawers.renderWaypointDrawer();
    else if (activeTool === 'time') drawers.renderTimeDrawer();

    handleLayoutChange();
  }

  function setSaveProgressUi(info) {
    if (!saveProgress || !saveProgressText || !saveProgressFill) return;
    if (!info || !(info.total > 0)) {
      saveProgress.hidden = true;
      saveProgressFill.style.transform = 'scaleX(0)';
      return;
    }
    const { completed, total, failed } = info;
    const ratio = Math.max(0, Math.min(1, completed / total));
    saveProgress.hidden = false;
    saveProgressFill.style.transform = `scaleX(${ratio})`;
    if (completed >= total) {
      saveProgressText.textContent = t('editor.save.kmzWriting');
    } else if (failed > 0) {
      saveProgressText.textContent = t('editor.save.kmzProgressWithFail', { completed, total, failed });
    } else {
      saveProgressText.textContent = t('editor.save.kmzProgress', { completed, total });
    }
  }

  function closeMobileSaveSheet() {
    if (mobileSaveSheet) {
      mobileSaveSheet.remove();
      mobileSaveSheet = null;
    }
  }

  function defaultEditedBaseName(current) {
    const rawName = (current?.name && String(current.name).trim()) || getTrackName() || 'track';
    const cleaned = rawName
      .replace(/\.[^.]+$/, '')
      .replace(/[\\/:*?"<>|]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || 'track';
    return `${cleaned}-edited`;
  }

  function openMobileSaveSheet() {
    const current = store.getCurrent();
    if (!current) return;
    closeMobileSaveSheet();
    closeSavePopover();
    closeMetaPopover();
    closeHelpTooltip();

    const backdrop = el('div', 'editor-mobile-save-backdrop');
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    const card = el('div', 'editor-mobile-save-card');

    const head = el('div', 'editor-mobile-save-head');
    head.append(el('strong', '', t('mobile.saveSheetTitle')));
    const closeBtn = makeBtn('editor-btn', 'close', null, closeMobileSaveSheet);
    closeBtn.setAttribute('aria-label', t('mobile.closePreview'));
    head.append(closeBtn);

    const nameRow = el('label', 'editor-mobile-save-field');
    nameRow.append(el('span', '', t('mobile.saveFileName')));
    const nameInput = el('input', 'editor-input');
    nameInput.type = 'text';
    nameInput.value = defaultEditedBaseName(current);
    nameRow.append(nameInput);

    const fmtRow = el('label', 'editor-mobile-save-field');
    fmtRow.append(el('span', '', t('editor.save.format')));
    const fmtSelect = el('select', 'editor-select');
    const availableFormats = EXPORT_FORMATS.filter((item) => item.id !== 'kmz');
    for (const item of availableFormats) {
      const opt = el('option', '', item.label);
      opt.value = item.id;
      if (item.id === exportFormat) opt.selected = true;
      fmtSelect.append(opt);
    }
    fmtSelect.addEventListener('change', () => {
      exportFormat = fmtSelect.value || 'gpx';
      syncSaveButtonLabel();
    });
    fmtRow.append(fmtSelect);

    const actions = el('div', 'editor-mobile-save-actions');
    const downloadBtn = makeBtn('editor-btn editor-btn-primary', 'editor-save', t('mobile.saveDownload'), async () => {
      const customBaseName = nameInput.value.trim();
      closeMobileSaveSheet();
      await triggerSave({ customBaseName, share: false, skipMobileSheet: true });
    });
    actions.append(downloadBtn);

    const shareBtn = makeBtn('editor-btn editor-btn-outline', null, t('mobile.saveShare'), async () => {
      const customBaseName = nameInput.value.trim();
      closeMobileSaveSheet();
      await triggerSave({ customBaseName, share: true, skipMobileSheet: true });
    });
    actions.append(shareBtn);

    const hint = el('p', 'editor-mobile-save-hint', '');
    const mimeByFormat = {
      gpx: 'application/gpx+xml',
      kml: 'application/vnd.google-earth.kml+xml',
      geojson: 'application/geo+json',
      tcx: 'application/vnd.garmin.tcx+xml',
    };
    const syncShareVisibility = () => {
      const fmtMeta = availableFormats.find((item) => item.id === exportFormat) || availableFormats[0];
      const probeName = `track${fmtMeta.ext}`;
      const mime = mimeByFormat[fmtMeta.id] || 'application/octet-stream';
      const canShareFormat = canNativeShareFiles(probeName, mime)
        || canNativeShareFiles(probeName, 'text/xml')
        || canNativeShareFiles(probeName, 'application/octet-stream');
      shareBtn.hidden = !canShareFormat;
      hint.textContent = t(canShareFormat ? 'mobile.savePathHint' : 'mobile.savePathHintNoShare');
    };
    fmtSelect.addEventListener('change', syncShareVisibility);
    syncShareVisibility();

    card.append(head, nameRow, fmtRow, actions, hint);
    backdrop.append(card);
    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) closeMobileSaveSheet();
    });
    document.body.append(backdrop);
    mobileSaveSheet = backdrop;
  }

  async function triggerSave({ customBaseName = '', share = false, skipMobileSheet = false } = {}) {
    if (isSaving) return false;
    const current = store.getCurrent();
    if (!current) return false;
    if (!supportsHostSave && isMobilePlatform() && !skipMobileSheet) {
      openMobileSaveSheet();
      return false;
    }
    const mySession = sessionId;
    isSaving = true;
    if (saveBtn) saveBtn.disabled = true;
    let lastProgress = { completed: 0, total: 0, failed: 0 };
    try {
      const customClean = String(customBaseName || '')
        .replace(/\.[^.]+$/, '')
        .replace(/[\\/:*?"<>|]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const baseWithSuffix = customClean || defaultEditedBaseName(current);
      const srcFmt = resolveSourceFormat();
      const savingVersion = store.getVersion();
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const availableFormats = supportsHostSave
          ? EXPORT_FORMATS
          : EXPORT_FORMATS.filter((item) => item.id !== 'kmz');
        const fmtMeta = availableFormats.find((item) => item.id === exportFormat) || availableFormats[0];
        const fmt = fmtMeta.id;
        if (fmt === 'gpx' && watchFriendly) {
          const warn = findGarminWaypointWarnings(current.waypoints);
          if (warn.tooLongCount > 0) {
            notifyToast(t('editor.save.garminWarn', { count: warn.tooLongCount }), 3200, 'warn');
          }
        } else if (fmt === 'tcx' && !hasTrackTimestamps(current)) {
          notifyToast(t('editor.save.tcxNoTime'), 3500, 'warn');
        }
        const content = serializeTrack(current, fmt, { watchFriendly });
        saveSequence += 1;
        const id = `save-${saveSequence}`;
        const fileName = `${baseWithSuffix}${fmtMeta.ext}`;
        const allowOverwrite = supportsHostSave
          && (srcFmt === 'gpx' || srcFmt === 'kml' || srcFmt === 'kmz')
          && fmt === srcFmt;
        const didOverwrite = attempt === 0 && allowOverwrite && overwriteOriginal;
        const result = await onSaveTrack({
          id,
          fileName,
          xml: content,
          content,
          format: fmt,
          overwrite: didOverwrite,
          share,
          packRemoteImages: supportsHostSave && fmt === 'kmz' && packRemoteImages,
          onProgress: (info) => {
            if (mySession !== sessionId || !store.isActive()) return;
            lastProgress = info;
            setSaveProgressUi(info);
          },
        });
        if (mySession !== sessionId || !store.isActive()) return false;
        if (result?.resubmit && result?.format && attempt === 0) {
          const nextMeta = EXPORT_FORMATS.find((item) => item.id === result.format);
          if (nextMeta) {
            exportFormat = nextMeta.id;
            syncSaveButtonLabel();
            continue;
          }
        }
        if (result?.ok) {
          const overwroteOriginal = Boolean(allowOverwrite && (didOverwrite || result?.overwrote));
          if (overwroteOriginal) {
            sessionOverwroteOriginal = true;
            lastOverwrittenTrack = cloneParsedTrack(current);
            store.markSaved(savingVersion);
          } else if (!supportsHostSave) {
            sessionSavedInWeb = true;
            lastSavedWebTrack = cloneParsedTrack(current);
            store.markSaved(savingVersion);
          }
          updateTopbar();
          const savedPath = result.path || fileName;
          if (lastProgress.total > 0) {
            const packed = Math.max(0, lastProgress.total - lastProgress.failed);
            notifyToast(
              lastProgress.failed > 0
                ? t('editor.save.okWithRemotePartial', {
                  path: savedPath,
                  packed,
                  total: lastProgress.total,
                  failed: lastProgress.failed,
                })
                : t('editor.save.okWithRemote', { path: savedPath, packed }),
              3200,
              lastProgress.failed > 0 ? 'warn' : 'success',
            );
          } else if (result.inAppBrowserWarn) {
            notifyToast(t('mobile.inAppDownloadHint', { name: savedPath }), 5000, 'warn');
          } else {
            notifyToast(t('editor.save.ok', { path: savedPath }), 2000, 'success');
          }
          return true;
        }
        if (result?.cancelled) return false;
        notifyToast(t('editor.save.fail', { detail: result?.detail || 'error' }), 3500, 'error');
        return false;
      }
      return false;
    } finally {
      if (mySession === sessionId) {
        isSaving = false;
        setSaveProgressUi(null);
        if (saveBtn) saveBtn.disabled = false;
      }
    }
  }

  function clearHelpHideTimer() {
    if (helpHideTimer) {
      clearTimeout(helpHideTimer);
      helpHideTimer = 0;
    }
  }

  function closeHelpTooltip() {
    clearHelpHideTimer();
    helpTooltipPinned = false;
    if (drawerTooltip) {
      drawerTooltip.hidden = true;
      drawerTooltip.classList.remove('is-pinned');
    }
    if (drawerHelp) {
      drawerHelp.classList.remove('is-active');
      drawerHelp.setAttribute('aria-expanded', 'false');
    }
  }

  function buildHelpTooltipContent(toolMeta) {
    if (!drawerTooltip || !toolMeta) return;
    drawerTooltip.textContent = '';
    drawerTooltip.dataset.tool = toolMeta.id;

    const head = el('div', 'editor-help-head');
    head.append(
      iconElement(toolMeta.icon, { size: 14 }),
      el('strong', 'editor-help-title', t(toolMeta.labelKey)),
    );
    if (isMobilePlatform()) {
      const tipClose = makeBtn('editor-btn editor-help-close', 'close', null, closeHelpTooltip);
      tipClose.setAttribute('aria-label', t('mobile.closePreview'));
      head.append(tipClose);
    }

    const whenBlock = el('div', 'editor-help-block');
    whenBlock.append(
      el('div', 'editor-help-label', t('editor.help.when')),
      el('p', 'editor-help-when', t(`editor.guide.${toolMeta.id}.when`)),
    );

    const mobile = isMobilePlatform();
    const featBlock = el('div', 'editor-help-block');
    featBlock.append(el('div', 'editor-help-label', t('editor.help.features')));
    const list = el('ul', 'editor-help-list');
    const itemsKey = mobile && toolMeta.id === 'draw' ? 'editor.guide.draw.itemsTouch' : `editor.guide.${toolMeta.id}.items`;
    const rawItems = String(t(itemsKey) || '').split('\n').filter(Boolean);
    for (const line of rawItems) {
      const sepIdx = line.indexOf('::');
      const li = el('li', 'editor-help-item');
      if (sepIdx > 0) {
        li.append(
          el('strong', 'editor-help-item-name', line.slice(0, sepIdx)),
          el('span', 'editor-help-item-desc', line.slice(sepIdx + 2)),
        );
      } else {
        li.append(el('span', 'editor-help-item-desc', line));
      }
      list.append(li);
    }
    featBlock.append(list);

    const tipKey = mobile && (toolMeta.id === 'crop' || toolMeta.id === 'waypoint')
      ? `editor.guide.${toolMeta.id}.tipTouch`
      : `editor.guide.${toolMeta.id}.tip`;
    const tipBox = el('div', 'editor-help-tip');
    tipBox.append(
      el('span', 'editor-help-tip-tag', t('editor.help.tip')),
      el('span', 'editor-help-tip-text', t(tipKey)),
    );

    drawerTooltip.append(head, whenBlock, featBlock, tipBox);
  }

  function positionHelpTooltip() {
    if (!drawerTooltip || drawerTooltip.hidden) return;
    const drawerRect = drawer?.getBoundingClientRect();
    const helpRect = drawerHelp?.getBoundingClientRect();
    const tipWidth = drawerTooltip.offsetWidth || 292;
    const tipHeight = drawerTooltip.offsetHeight || 260;
    const profileEl = document.getElementById('profile');
    const profileH = profileEl && !profileEl.hidden ? profileEl.getBoundingClientRect().height : 0;
    const maxBottom = innerHeight - profileH - 14;
    const anchorRight = drawerRect ? drawerRect.right + 10 : (helpRect ? helpRect.right + 10 : 320);
    const left = Math.max(10, Math.min(innerWidth - tipWidth - 12, anchorRight));
    const preferredTop = drawerRect ? drawerRect.top : (helpRect ? helpRect.top - 8 : 64);
    const top = Math.max(56, Math.min(Math.max(56, maxBottom - tipHeight), preferredTop));
    drawerTooltip.style.left = `${Math.round(left)}px`;
    drawerTooltip.style.top = `${Math.round(top)}px`;
  }

  function openHelpTooltip({ pin = false } = {}) {
    if (!drawerHelp || !drawerTooltip || drawerHelp.hidden || !drawerOpen) return;
    clearHelpHideTimer();
    const toolMeta = RAIL_TOOLS.find((item) => item.id === activeTool) || RAIL_TOOLS[0];
    buildHelpTooltipContent(toolMeta);
    drawerTooltip.hidden = false;
    if (pin) {
      helpTooltipPinned = true;
      drawerTooltip.classList.add('is-pinned');
      drawerHelp.classList.add('is-active');
      drawerHelp.setAttribute('aria-expanded', 'true');
    }
    positionHelpTooltip();
  }

  function scheduleHelpHide() {
    if (helpTooltipPinned) return;
    clearHelpHideTimer();
    helpHideTimer = setTimeout(() => {
      helpHideTimer = 0;
      if (!helpTooltipPinned) closeHelpTooltip();
    }, 120);
  }

  function requestExit() {
    if (!store.isActive() || isSaving) return;
    if (mobileSaveSheet) {
      closeMobileSaveSheet();
      return;
    }
    closeSavePopover();
    closeMetaPopover();
    closeHelpTooltip();
    setSaveProgressUi(null);
    closeContextMenu();
    if (!store.isDirty()) {
      close();
      return;
    }
    exitGuard.hidden = false;
  }

  function buildDom() {
    if (root) return;
    root = el('div', 'editor-shell');
    root.hidden = true;

    topbar = el('div', 'editor-topbar');
    topbar.id = 'editor-topbar';
    titleBtn = el('button', 'editor-topbar-title editor-topbar-title-btn');
    titleBtn.type = 'button';
    titleBtn.dataset.editorControl = 'metadata';
    titleBtn.setAttribute('aria-haspopup', 'dialog');
    titleBtn.setAttribute('aria-expanded', 'false');
    titleBtn.append(el('span', 'editor-dirty-dot'));
    nameEl = el('span', 'editor-topbar-name');
    titleBtn.append(nameEl, iconElement('edit', { size: 12, className: 'editor-topbar-edit-icon' }));
    titleBtn.addEventListener('click', () => {
      if (!metaPopover) return;
      const nextOpen = metaPopover.hidden;
      closeSavePopover();
      if (nextOpen) {
        buildMetaPopoverContent();
        const rect = titleBtn.getBoundingClientRect();
        metaPopover.style.left = `${Math.min(innerWidth - 312, Math.max(8, rect.left))}px`;
        metaPopover.style.transform = 'none';
      }
      metaPopover.hidden = !nextOpen;
      titleBtn.setAttribute('aria-expanded', String(nextOpen));
    });

    diffEl = el('span', 'editor-diff-pill');
    undoBtn = makeBtn('editor-btn', 'undo', t('editor.undo'), () => store.undo());
    redoBtn = makeBtn('editor-btn', 'redo', t('editor.redo'), () => store.redo());
    resetBtn = makeBtn('editor-btn editor-reset-btn', 'reset', t('editor.reset'), () => store.reset());
    layersBtn = makeBtn('editor-btn editor-topbar-icon-btn', 'layers', null, () => {
      closeSavePopover();
      closeMetaPopover();
      onToggleLayers();
      syncTopbarMapControls();
    });
    layersBtn.title = t('layer.menuTitle');
    layersBtn.setAttribute('aria-label', t('layer.menuTitle'));
    layersBtn.dataset.editorControl = 'layers';
    pinsBtn = makeBtn('editor-btn editor-topbar-icon-btn', 'pin', null, () => {
      onTogglePins();
      syncTopbarMapControls();
    });
    pinsBtn.title = t('pins.label');
    pinsBtn.setAttribute('aria-label', t('pins.label'));
    pinsBtn.dataset.editorControl = 'pins';
    saveBtn = makeBtn('editor-btn editor-btn-primary', 'editor-save', t('editor.save'), () => { triggerSave(); });
    saveOptsBtn = makeBtn('editor-btn editor-right-btn editor-save-opts-btn', 'settings', null, () => {
      if (!savePopover) return;
      const nextOpen = savePopover.hidden;
      closeMetaPopover();
      if (nextOpen && isLayersOpen()) {
        onToggleLayers();
        syncTopbarMapControls();
      }
      if (nextOpen) {
        buildSavePopoverContent();
        const rect = saveOptsBtn.getBoundingClientRect();
        const popW = 264;
        const left = Math.max(8, Math.min(innerWidth - popW - 52, rect.left - popW - 8));
        const top = Math.max(56, Math.min(innerHeight - 240, rect.top - 4));
        savePopover.style.left = `${Math.round(left)}px`;
        savePopover.style.top = `${Math.round(top)}px`;
        savePopover.style.transform = 'none';
      }
      savePopover.hidden = !nextOpen;
      saveOptsBtn.setAttribute('aria-expanded', String(nextOpen));
    });
    saveOptsBtn.setAttribute('aria-expanded', 'false');
    exitBtn = makeBtn('editor-btn', 'close', t('editor.exit'), requestExit);

    topbar.append(
      titleBtn,
      diffEl,
      el('span', 'editor-topbar-sep'),
      undoBtn,
      redoBtn,
      resetBtn,
      el('span', 'editor-topbar-sep'),
      saveBtn,
      exitBtn,
    );

    rightControls = el('div', 'editor-right-controls');
    rightControls.id = 'editor-right-controls';
    rightControls.setAttribute('role', 'toolbar');
    layersBtn.className = 'editor-btn editor-right-btn';
    pinsBtn.className = 'editor-btn editor-right-btn';
    rightControls.append(layersBtn, pinsBtn, saveOptsBtn);

    metaPopover = el('div', 'editor-meta-popover');
    metaPopover.hidden = true;
    metaPopover.setAttribute('role', 'dialog');
    metaPopover.setAttribute('aria-modal', 'false');

    savePopover = el('div', 'editor-save-popover');
    savePopover.hidden = true;

    saveProgress = el('div', 'editor-save-progress');
    saveProgress.hidden = true;
    saveProgressText = el('span', 'editor-save-progress-text', '');
    const progressBar = el('div', 'editor-save-progress-bar');
    saveProgressFill = el('div', 'editor-save-progress-fill');
    progressBar.append(saveProgressFill);
    saveProgress.append(saveProgressText, progressBar);

    exitGuard = el('div', 'editor-exit-guard');
    exitGuard.hidden = true;
    exitGuard.setAttribute('role', 'dialog');
    exitGuard.setAttribute('aria-modal', 'true');
    const exitGuardTitle = el('span', 'editor-exit-guard-title', t('editor.exitGuard'));
    const exitGuardSub = el('p', 'editor-exit-guard-sub', t('mobile.exitGuardSub'));
    const exitGuardActions = el('div', 'editor-exit-guard-actions');
    exitGuardActions.append(makeBtn('editor-btn editor-btn-danger', null, t('editor.discard'), () => {
      hideExitGuard();
      close();
    }));
    exitGuardActions.append(makeBtn('editor-btn editor-btn-primary', null, t('editor.saveAndExit'), async () => {
      const ok = await triggerSave({ skipMobileSheet: true });
      if (ok) {
        hideExitGuard();
        close();
      }
    }));
    exitGuardActions.append(makeBtn('editor-btn', null, t('editor.keepEditing'), hideExitGuard));
    exitGuard.append(exitGuardTitle, exitGuardSub, exitGuardActions);

    rail = el('div', 'editor-rail');
    rail.id = 'editor-rail';
    rail.setAttribute('role', 'toolbar');
    let lastGroup = null;
    RAIL_TOOLS.forEach((tool, index) => {
      if (lastGroup && tool.group !== lastGroup) {
        const sep = el('div', 'editor-rail-sep');
        sep.setAttribute('role', 'separator');
        rail.append(sep);
      }
      lastGroup = tool.group;
      const btn = el('button', 'editor-rail-btn');
      btn.type = 'button';
      btn.dataset.editorTool = tool.id;
      const toolTitle = `${t(tool.labelKey)} (${index + 1})`;
      btn.title = toolTitle;
      btn.setAttribute('aria-label', toolTitle);
      btn.setAttribute('aria-pressed', 'false');
      btn.append(iconElement(tool.icon, { size: 16 }));
      btn.addEventListener('click', () => {
        if (activeTool === tool.id) {
          drawerOpen = !drawerOpen;
          overlay.setTool(activeTool, activeSubMode);
        } else {
          if (tool.id !== 'waypoint') setPendingWaypointCoords(null);
          activeTool = tool.id;
          activeSubMode = tool.defaultSubMode ?? '';
          drawerOpen = true;
          ensureWaypointSelection();
          overlay.setTool(activeTool, activeSubMode);
          ensureWaypointVisibility();
        }
        mountCropOverlay();
        updateRail();
        renderDrawer();
      });
      railButtons.set(tool.id, btn);
      rail.append(btn);
    });

    drawer = el('aside', 'editor-drawer');
    drawer.id = 'editor-drawer';
    const head = el('div', 'editor-drawer-head');
    drawerTitle = el('h2', 'editor-drawer-title');
    const headActions = el('div', 'editor-drawer-head-actions');
    drawerHelp = el('button', 'editor-drawer-help', '?');
    drawerHelp.type = 'button';
    drawerHelp.hidden = false;
    drawerHelp.setAttribute('aria-haspopup', 'dialog');
    drawerHelp.setAttribute('aria-expanded', 'false');
    drawerHelp.setAttribute('aria-controls', 'editor-drawer-tooltip');
    drawerTooltip = el('div', 'editor-drawer-tooltip');
    drawerTooltip.id = 'editor-drawer-tooltip';
    drawerTooltip.setAttribute('role', 'tooltip');
    drawerTooltip.hidden = true;
    drawerHelp.addEventListener('mouseenter', () => openHelpTooltip());
    drawerHelp.addEventListener('focus', () => openHelpTooltip());
    drawerHelp.addEventListener('mouseleave', scheduleHelpHide);
    drawerHelp.addEventListener('blur', scheduleHelpHide);
    drawerHelp.addEventListener('click', (event) => {
      event.stopPropagation();
      if (helpTooltipPinned) closeHelpTooltip();
      else openHelpTooltip({ pin: true });
    });
    drawerTooltip.addEventListener('mouseenter', clearHelpHideTimer);
    drawerTooltip.addEventListener('mouseleave', scheduleHelpHide);
    const collapseBtn = makeBtn('editor-btn', 'chevron-left', null, () => {
      closeHelpTooltip();
      drawerOpen = false;
      updateRail();
    });
    headActions.append(drawerHelp, collapseBtn);
    head.append(drawerTitle, headActions);
    drawerBody = el('div', 'editor-drawer-section');
    drawer.append(head, drawerBody);

    dock = el('div', 'editor-dock');
    dock.id = 'editor-dock';
    dock.append(rail, drawer);

    contextMenu = el('div', 'editor-context-menu');
    contextMenu.hidden = true;

    modeHint = el('div', 'editor-mode-hint');
    modeHint.hidden = true;
    modeHint.setAttribute('aria-live', 'polite');

    root.append(topbar, rightControls, metaPopover, savePopover, saveProgress, exitGuard, dock, drawerTooltip, contextMenu, modeHint);
    document.body.append(root);
  }

  function syncTopbarMapControls() {
    if (layersBtn) {
      const openMenu = Boolean(isLayersOpen());
      layersBtn.classList.toggle('is-active', openMenu);
      layersBtn.setAttribute('aria-expanded', String(openMenu));
    }
    if (pinsBtn) {
      const active = Boolean(isPinsVisible());
      pinsBtn.classList.toggle('is-active', active);
      pinsBtn.setAttribute('aria-pressed', String(active));
    }
  }

  function showContextMenu({ clientX, clientY, lat, lon, ele, splitMeters, waypointIndex = -1, vertexTarget = null }) {
    closeContextMenu();
    const targetWptIndex = Number.isInteger(waypointIndex) ? waypointIndex : -1;
    if (splitMeters == null && targetWptIndex < 0 && !vertexTarget) return;
    contextMenu.textContent = '';
    if (splitMeters != null) {
      const splitItem = makeBtn('editor-context-item', 'editor-split', t('editor.ctx.splitHere'), () => {
        closeContextMenu();
        activeTool = 'crop';
        activeSubMode = 'split';
        drawerOpen = true;
        overlay.setTool('crop', 'split');
        mountCropOverlay();
        updateRail();
        store.apply('split', splitTrackAt(store.getCurrent(), splitMeters), { owned: true });
      });
      contextMenu.append(splitItem);
      const addWptItem = makeBtn('editor-context-item', 'editor-waypoint-add', t('editor.ctx.addWaypoint'), () => {
        closeContextMenu();
        activeTool = 'waypoint';
        activeSubMode = '';
        drawerOpen = true;
        wptBatchOpen = false;
        selectedWptIndex = -1;
        ensureWaypointVisibility();
        overlay.setTool('waypoint', '');
        overlay.setSelectedWaypoint(-1);
        setPendingWaypointCoords({ lat, lon, ele, snapped: splitMeters != null }, { animate: true });
        mountCropOverlay();
        updateRail();
        renderDrawer();
      });
      contextMenu.append(addWptItem);
    }
    if (targetWptIndex >= 0) {
      const delItem = makeBtn('editor-context-item is-danger', 'clear', t('editor.ctx.deleteWaypoint'), () => {
        closeContextMenu();
        const next = deleteWaypoint(store.getCurrent(), targetWptIndex);
        selectedWptIndex = -1;
        overlay.setSelectedWaypoint(-1);
        store.apply('delete-waypoint', next, { owned: true });
        notifyToast(t('toast.editorWaypointDeleted'), 5000, 'info', {
          actionLabel: t('toast.undo'),
          onAction: () => store.undo(),
        });
      });
      contextMenu.append(delItem);
    }
    const vertex = /** @type {{ flatSegIndex: number, ptIndex: number } | null} */ (vertexTarget);
    if (vertex) {
      const delVertexItem = makeBtn('editor-context-item is-danger', 'clear', t('editor.ctx.deleteVertex'), () => {
        closeContextMenu();
        const before = store.getCurrent();
        const beforePts = before?.tracks?.reduce((n, trk) => n + (trk.segments || []).reduce((m, s) => m + s.length, 0), 0) || 0;
        const next = deleteTrackVertex(before, vertex.flatSegIndex, vertex.ptIndex);
        const afterPts = next?.tracks?.reduce((n, trk) => n + (trk.segments || []).reduce((m, s) => m + s.length, 0), 0) || 0;
        if (afterPts !== beforePts) {
          store.apply('delete-vertex', next, { owned: true });
        }
      });
      contextMenu.append(delVertexItem);
    }
    contextMenu.style.left = `${Math.min(innerWidth - 180, Math.max(8, clientX))}px`;
    contextMenu.style.top = `${Math.min(innerHeight - 130, Math.max(8, clientY))}px`;
    contextMenu.hidden = false;
  }

  function relabelStaticDom() {
    const setBtnLabel = (btn, label) => {
      const span = btn?.querySelector('span');
      if (span) span.textContent = label;
    };
    setBtnLabel(undoBtn, t('editor.undo'));
    setBtnLabel(redoBtn, t('editor.redo'));
    setBtnLabel(resetBtn, t('editor.reset'));
    syncSaveButtonLabel();
    setBtnLabel(exitBtn, t('editor.exit'));
    if (layersBtn) {
      layersBtn.title = t('layer.menuTitle');
      layersBtn.setAttribute('aria-label', t('layer.menuTitle'));
    }
    if (pinsBtn) {
      pinsBtn.title = t('pins.label');
      pinsBtn.setAttribute('aria-label', t('pins.label'));
    }
    if (drawerHelp) {
      const helpLabel = t('editor.help.buttonTitle');
      drawerHelp.title = helpLabel;
      drawerHelp.setAttribute('aria-label', helpLabel);
    }
    RAIL_TOOLS.forEach((tool, index) => {
      const btn = railButtons.get(tool.id);
      if (btn) {
        const toolTitle = `${t(tool.labelKey)} (${index + 1})`;
        btn.title = toolTitle;
        btn.setAttribute('aria-label', toolTitle);
      }
    });
    if (exitGuard) {
      const guardSpan = exitGuard.querySelector('.editor-exit-guard-title');
      if (guardSpan) guardSpan.textContent = t('editor.exitGuard');
      const guardSub = exitGuard.querySelector('.editor-exit-guard-sub');
      if (guardSub) guardSub.textContent = t('mobile.exitGuardSub');
      const guardBtns = exitGuard.querySelectorAll('button');
      if (guardBtns[0]) setBtnLabel(guardBtns[0], t('editor.discard'));
      if (guardBtns[1]) setBtnLabel(guardBtns[1], t('editor.saveAndExit'));
      if (guardBtns[2]) setBtnLabel(guardBtns[2], t('editor.keepEditing'));
    }
  }

  /** @param {{ parsed: any, initialTool?: string, initialSubMode?: string | null, cropRange?: [number, number] | null }} opts */
  function open({ parsed, initialTool = 'crop', initialSubMode = null, cropRange = null }) {
    buildDom();
    relabelStaticDom();
    if (shellLifecycle) shellLifecycle.abort();
    shellLifecycle = new AbortController();
    const signal = shellLifecycle.signal;

    store.enter(parsed);
    const total = trackTotalDistance(parsed);
    cropFromMeters = cropRange ? Math.max(0, cropRange[0]) : 0;
    cropToMeters = cropRange ? Math.min(total, cropRange[1]) : total;
    if (!(cropToMeters > cropFromMeters)) {
      cropFromMeters = 0;
      cropToMeters = total;
    }
    const initialMeta = RAIL_TOOLS.find((item) => item.id === initialTool) || RAIL_TOOLS[0];
    activeTool = initialMeta.id;
    activeSubMode = initialSubMode !== null && initialSubMode !== undefined
      ? initialSubMode
      : (initialMeta.defaultSubMode ?? '');
    drawerOpen = true;
    selectedSegIndex = -1;
    hoveredSegIndex = -1;
    segmentColorResolver.reset();
    overlay.setSegmentColorResolver?.((tracks) => segmentColorResolver.resolve(tracks));
    selectedWptIndex = -1;
    pendingWptCoords = null;
    wptNoteOpen = false;
    sessionId += 1;
    isSaving = false;
    if (saveBtn) saveBtn.disabled = false;
    const initialFmt = resolveSourceFormat() || 'gpx';
    exportFormat = !supportsHostSave && initialFmt === 'kmz' ? 'kml' : initialFmt;
    overwriteOriginal = false;
    syncSaveButtonLabel();
    packRemoteImages = false;
    sessionOverwroteOriginal = false;
    sessionSavedInWeb = false;
    lastSavedWebTrack = null;
    lastOverwrittenTrack = null;
    excludedAnomalyKeys = new Set();
    excludedAnomalyTrackRef = store.getCurrent();
    anomalySensitivity = 'standard';
    inspectedAnomalyKey = '';
    overlay.setAnomalySensitivity?.('standard', { render: false });
    overlay.setOnToggleAnomaly?.((key) => {
      if (!store.isActive() || !key) return;
      if (excludedAnomalyKeys.has(key)) excludedAnomalyKeys.delete(key);
      else excludedAnomalyKeys.add(key);
      inspectedAnomalyKey = key;
      overlay.setExcludedAnomalyKeys?.(excludedAnomalyKeys);
      if (activeTool === 'clean' && drawerOpen) renderDrawer();
    });

    if (closeAnimTimer) {
      clearTimeout(closeAnimTimer);
      closeAnimTimer = 0;
    }
    returnFocusEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.classList.add('is-editing');
    root.classList.remove('is-closing');
    modeHint?.classList.remove('is-closing');
    root.hidden = false;
    hideExitGuard();
    closeSavePopover();
    closeMetaPopover();
    closeHelpTooltip();
    setSaveProgressUi(null);
    closeContextMenu();

    overlay.mount(store.getCurrent());
    ensureWaypointSelection();
    overlay.setTool(activeTool, activeSubMode);
    ensureWaypointVisibility();
    overlay.setCropRange(cropFromMeters, cropToMeters);

    mountCropOverlay();
    updateTopbar();
    syncTopbarMapControls();
    updateRail();
    renderDrawer();

    document.addEventListener('pointerdown', (event) => {
      if (contextMenu && !contextMenu.hidden && event.target instanceof Node && !contextMenu.contains(event.target)) {
        closeContextMenu();
      }
      if (savePopover && !savePopover.hidden && event.target instanceof Node
        && !savePopover.contains(event.target) && !saveOptsBtn?.contains(event.target)) {
        closeSavePopover();
      }
      if (metaPopover && !metaPopover.hidden && event.target instanceof Node
        && !metaPopover.contains(event.target) && !titleBtn?.contains(event.target)) {
        closeMetaPopover();
      }
      if (drawerTooltip && !drawerTooltip.hidden && event.target instanceof Node
        && !drawerTooltip.contains(event.target) && !drawerHelp?.contains(event.target)) {
        closeHelpTooltip();
      }
      requestAnimationFrame(syncTopbarMapControls);
    }, { signal, capture: true });

    window.addEventListener('resize', () => {
      updateCropOverlayPositions();
      renderSplitProfileMarkers();
      if (drawerTooltip && !drawerTooltip.hidden) positionHelpTooltip();
    }, { signal });
    siblingTracks = [];
    if (typeof onListSiblingTracks === 'function') {
      void Promise.resolve(onListSiblingTracks()).then((items) => {
        if (signal.aborted || !store.isActive()) return;
        siblingTracks = Array.isArray(items) ? items : [];
        if (activeTool === 'crop' && activeSubMode === 'append' && drawerOpen) renderDrawer();
      });
    }
    requestAnimationFrame(() => handleLayoutChange());
  }

  let closeAnimTimer = 0;
  let returnFocusEl = null;

  function prefersReducedMotion() {
    if (document.documentElement.classList.contains('is-window-resizing')) return true;
    return typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function finalizeClose() {
    if (closeAnimTimer) {
      clearTimeout(closeAnimTimer);
      closeAnimTimer = 0;
    }
    sessionId += 1;
    isSaving = false;
    if (saveBtn) saveBtn.disabled = false;
    if (shellLifecycle) {
      shellLifecycle.abort();
      shellLifecycle = null;
    }
    cropResizeObserver?.disconnect();
    cropResizeObserver = null;
    closeSavePopover();
    closeMetaPopover();
    closeHelpTooltip();
    setSaveProgressUi(null);
    closeContextMenu();
    if (cropOverlay) cropOverlay.hidden = true;
    if (splitOverlay) {
      updateSplitHoverDisplay(null);
      splitOverlay.hidden = true;
    }
    if (root) {
      root.classList.remove('is-closing');
      root.hidden = true;
    }
    if (modeHint) {
      modeHint.classList.remove('is-closing');
      modeHint.hidden = true;
    }
    document.documentElement.style.setProperty('--editor-hint-offset', '0px');
    document.body.classList.remove('is-editing', 'editor-needs-profile');
    const committed = sessionOverwroteOriginal
      ? lastOverwrittenTrack
      : (sessionSavedInWeb ? lastSavedWebTrack : null);
    lastOverwrittenTrack = null;
    lastSavedWebTrack = null;
    drawers.cancelDemFill?.();
    overlay.unmount();
    store.exit();
    onExit({ overwroteOriginal: sessionOverwroteOriginal, savedInWeb: sessionSavedInWeb, committed });
    const target = returnFocusEl;
    returnFocusEl = null;
    requestAnimationFrame(() => {
      window.dispatchEvent(new Event('resize'));
      if (target && target.isConnected && target.getClientRects().length > 0) {
        target.focus({ preventScroll: true });
      } else {
        document.getElementById('map')?.focus({ preventScroll: true });
      }
    });
  }

  function close() {
    if (closeAnimTimer) {
      finalizeClose();
      return;
    }
    if (root && !root.hidden && !prefersReducedMotion()) {
      hideExitGuard();
      closeSavePopover();
      closeMetaPopover();
      closeHelpTooltip();
      closeContextMenu();
      root.classList.add('is-closing');
      if (modeHint && !modeHint.hidden) modeHint.classList.add('is-closing');
      closeAnimTimer = setTimeout(finalizeClose, 110);
      return;
    }
    finalizeClose();
  }

  return {
    open,
    close,
    requestExit,
    triggerSave,
    refresh() {
      if (!store.isActive()) return;
      closeContextMenu();
      const current = store.getCurrent();
      const total = trackTotalDistance(current);
      cachedTotalMeters = total;
      cropFromMeters = 0;
      cropToMeters = total;
      selectedSegIndex = -1;
      hoveredSegIndex = -1;
      const wptCount = current?.waypoints?.length || 0;
      if (selectedWptIndex >= wptCount) {
        selectedWptIndex = -1;
        overlay.setSelectedWaypoint(-1);
      }
      if (excludedAnomalyTrackRef !== current) {
        excludedAnomalyKeys = new Set();
        excludedAnomalyTrackRef = current;
        inspectedAnomalyKey = '';
        overlay.setExcludedAnomalyKeys?.(excludedAnomalyKeys, { render: false });
        overlay.setHoveredAnomalyKey?.('');
      }
      if (pendingWptCoords) setPendingWaypointCoords(null);
      ensureWaypointSelection();
      overlay.setTrack(current);
      overlay.setCropRange(0, total);
      mountCropOverlay();
      updateTopbar();
      renderDrawer();
    },
    showContextMenu,
    pickWaypointLocation(loc, { fromDrag = false } = {}) {
      const keepForm = Boolean(pendingWptCoords)
        && selectedWptIndex < 0
        && !wptBatchOpen
        && activeTool === 'waypoint'
        && drawerOpen;
      if (keepForm) {
        setPendingWaypointCoords(loc, { animate: !fromDrag });
        return;
      }
      selectedWptIndex = -1;
      wptBatchOpen = false;
      if (!drawerOpen) {
        drawerOpen = true;
        updateRail();
      }
      overlay.setSelectedWaypoint(-1);
      setPendingWaypointCoords(loc, { animate: !fromDrag });
      renderDrawer();
    },
    selectWaypoint(index) {
      setPendingWaypointCoords(null);
      selectedWptIndex = index;
      wptBatchOpen = false;
      scrollWptIntoView = true;
      if (activeTool !== 'waypoint' || !drawerOpen) {
        activeTool = 'waypoint';
        activeSubMode = '';
        drawerOpen = true;
        overlay.setTool('waypoint', '');
        ensureWaypointVisibility();
        mountCropOverlay();
        updateRail();
      }
      renderDrawer();
    },
    refreshVertexStatus() {
      if (activeTool === 'draw' && activeSubMode === 'vertex' && drawerOpen) renderDrawer();
    },
    refreshDrawStatus() {
      if (activeTool === 'draw' && (activeSubMode === 'draw' || activeSubMode === '') && drawerOpen) renderDrawer();
    },
    selectToolByIndex(index) {
      if (!store.isActive()) return false;
      const tool = RAIL_TOOLS[index];
      if (!tool) return false;
      if (activeTool === tool.id) {
        if (!drawerOpen) {
          drawerOpen = true;
          overlay.setTool(activeTool, activeSubMode);
        }
      } else {
        if (tool.id !== 'waypoint') setPendingWaypointCoords(null);
        activeTool = tool.id;
        activeSubMode = tool.defaultSubMode ?? '';
        drawerOpen = true;
        ensureWaypointSelection();
        overlay.setTool(activeTool, activeSubMode);
        ensureWaypointVisibility();
      }
      mountCropOverlay();
      updateRail();
      renderDrawer();
      return true;
    },
    toggleDrawer() {
      if (!store.isActive()) return false;
      drawerOpen = !drawerOpen;
      if (!drawerOpen) closeHelpTooltip();
      overlay.setTool(activeTool, activeSubMode);
      mountCropOverlay();
      updateRail();
      return true;
    },
    listTools() {
      return RAIL_TOOLS.map((tool, index) => ({
        id: tool.id,
        index,
        label: t(tool.labelKey),
        active: activeTool === tool.id,
      }));
    },
    handleKeyDown(event) {
      if (!store.isActive()) return false;
      if (event.key === 'Escape' && drawerTooltip && !drawerTooltip.hidden) {
        event.preventDefault();
        closeHelpTooltip();
        return true;
      }
      if (activeTool !== 'draw' || (activeSubMode !== 'draw' && activeSubMode !== '')) {
        return false;
      }
      const draft = overlay.getDrawDraft?.();
      const count = draft?.points?.length || 0;
      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if ((event.key === 'Backspace' || (mod && key === 'z' && !event.shiftKey)) && count > 0) {
        event.preventDefault();
        overlay.undoDrawPoint?.();
        return true;
      }
      return false;
    },
    setSplitHover(alongMeters) {
      updateSplitHoverDisplay(alongMeters);
    },
  };
}
