import { formatDuration, formatElevation, formatSpeed, isImperial, METERS_PER_MILE } from './format.js';
import { countElevationCoverage, fillTrackElevationFromDem } from './dem-elevation.js';
import { iconElement } from './icons.js';
import { hasTrackTimestamps } from './track-serializers.js';
import { parseGpx } from './gpx.js';
import { parseKml } from './kml.js';
import { configureTrackFileInput, isMobilePlatform, partitionTrackFiles } from './mobile-compat.js';
import {
  addWaypoint,
  appendExternalTrack,
  applyDrawnPath,
  cleanAnomalies,
  closeLoop,
  cropTrack,
  dedupeWaypoints,
  deleteTrackSegment,
  deleteWaypoint,
  detectAnomalyPoints,
  generateMilestoneWaypoints,
  generateVirtualTimeline,
  isTrackClosedLoop,
  makeOutAndBack,
  mergeTrackSegments,
  normalizedTracks,
  reverseTrack,
  shiftTrackTimestamps,
  simplifyTrack,
  smoothTrackElevation,
  sortWaypointsAlongTrack,
  sortWaypointsByRoute,
  trackTotalDistance,
  updateWaypoint,
} from './track-ops.js';

const WAYPOINT_SYMS = ['pin', 'water', 'supply', 'camp', 'summit', 'danger', 'junction'];

/** @type {WeakMap<object, Map<string, any>>} */
const anomalyCacheByTrack = new WeakMap();
/** @type {WeakMap<object, Map<number, any>>} */
const smoothCacheByTrack = new WeakMap();

function getMemoizedAnomalies(track, sensitivity) {
  if (!track || typeof track !== 'object') return detectAnomalyPoints(track, { sensitivity });
  let bySens = anomalyCacheByTrack.get(track);
  if (!bySens) {
    bySens = new Map();
    anomalyCacheByTrack.set(track, bySens);
  }
  if (!bySens.has(sensitivity)) {
    bySens.set(sensitivity, detectAnomalyPoints(track, { sensitivity }));
  }
  return bySens.get(sensitivity);
}

function getMemoizedSmoothPreview(track, windowSize) {
  if (!track || typeof track !== 'object') return smoothTrackElevation(track, { windowSize });
  let byWin = smoothCacheByTrack.get(track);
  if (!byWin) {
    byWin = new Map();
    smoothCacheByTrack.set(track, byWin);
  }
  if (!byWin.has(windowSize)) {
    byWin.set(windowSize, smoothTrackElevation(track, { windowSize }));
  }
  return byWin.get(windowSize);
}

function formatLocalDatetimeInput(ms) {
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function isDefaultWaypointName(name) {
  const trimmed = (name || '').trim();
  return !trimmed || /^(?:航点|Waypoint)\s*#?\d+$/i.test(trimmed);
}

/**
 * Creates pure drawer body renderers for the track editor shell.
 * @param {any} ctx
 */
export function createEditorDrawers(ctx) {
  const {
    el,
    t,
    formatDistance,
    makeBtn,
    store,
    overlay,
    notifyToast,
    getDrawerBody,
    state,
    mountCropOverlay,
    hasProfileChart,
    updateCropOverlayPositions,
    updateCropStatTexts,
    renderDrawer,
    setCropStatEls,
    getWaypointPhotos = () => [],
    onOpenWaypointPhotos = () => {},
    onImportExternalTrack = null,
  } = ctx;

  let cachedWptOrderTrack = null;
  let cachedWptOrder = [];
  let listChunkFrame = 0;
  const lastSegmentedIndex = new Map();

  function segmentedShift(idx) {
    return idx === 0 ? 'translateX(0px)' : `translateX(calc(${idx * 100}% + ${idx * 3}px))`;
  }

  function attachSegmentedIndicator(container, groupKey, activeIndex) {
    container.classList.add('has-indicator');
    const indicator = el('span', 'editor-segmented-indicator');
    indicator.setAttribute('aria-hidden', 'true');
    const toX = segmentedShift(activeIndex);
    indicator.style.transform = toX;
    container.prepend(indicator);

    const prevIndex = lastSegmentedIndex.get(groupKey);
    lastSegmentedIndex.set(groupKey, activeIndex);
    const reduced = document.documentElement.classList.contains('is-window-resizing')
      || (typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (prevIndex === undefined || prevIndex === activeIndex || reduced || typeof indicator.animate !== 'function') {
      return;
    }
    const fromX = segmentedShift(prevIndex);
    const midPct = ((prevIndex + activeIndex) / 2) * 100;
    const midGap = ((prevIndex + activeIndex) / 2) * 3;
    const midX = `translateX(calc(${midPct}% + ${midGap}px))`;
    indicator.animate(
      [
        { transform: `${fromX} scaleX(1) scaleY(1)` },
        { transform: `${midX} scaleX(1.08) scaleY(0.86)`, offset: 0.45 },
        { transform: `${toX} scaleX(1) scaleY(1)` },
      ],
      { duration: 180, easing: 'cubic-bezier(0.32, 0.72, 0, 1)', fill: 'none' },
    );
  }

  function getOrderedWaypoints(current) {
    if (cachedWptOrderTrack !== current) {
      cachedWptOrderTrack = current;
      cachedWptOrder = sortWaypointsByRoute(current);
    }
    return cachedWptOrder;
  }

  let demBusy = false;
  let demOnlyMissing = null;
  let demProgressText = '';
  /** @type {HTMLElement | null} */
  let demHintEl = null;
  /** @type {AbortController | null} */
  let demAbortController = null;

  function cancelDemFill() {
    if (demAbortController) {
      demAbortController.abort();
      demAbortController = null;
    }
    demBusy = false;
    demProgressText = '';
    demHintEl = null;
  }

  function renderCropDrawer() {
    const drawerBody = getDrawerBody();
    const activeSubMode = state.getSubMode();
    const isSplit = activeSubMode === 'split';
    const isAppend = activeSubMode === 'append';
    const isCrop = !isSplit && !isAppend;
    const modeList = el('div', 'editor-segmented-tabs');
    const cropModeBtn = el('button', `editor-segmented-tab${isCrop ? ' is-active' : ''}`);
    cropModeBtn.type = 'button';
    cropModeBtn.textContent = t('editor.crop.mode');
    cropModeBtn.addEventListener('click', () => {
      state.setSubMode('crop');
      overlay.setTool('crop', 'crop');
      mountCropOverlay();
      renderDrawer();
    });

    const splitModeBtn = el('button', `editor-segmented-tab${isSplit ? ' is-active' : ''}`);
    splitModeBtn.type = 'button';
    splitModeBtn.textContent = t('editor.split.mode');
    splitModeBtn.addEventListener('click', () => {
      state.setSubMode('split');
      overlay.setTool('crop', 'split');
      mountCropOverlay();
      renderDrawer();
    });

    const appendModeBtn = el('button', `editor-segmented-tab${isAppend ? ' is-active' : ''}`);
    appendModeBtn.type = 'button';
    appendModeBtn.textContent = t('editor.topology.appendTitle');
    appendModeBtn.addEventListener('click', () => {
      state.setSubMode('append');
      overlay.setTool('crop', 'append');
      mountCropOverlay();
      renderDrawer();
    });

    modeList.append(cropModeBtn, splitModeBtn, appendModeBtn);
    attachSegmentedIndicator(modeList, 'crop-mode', isCrop ? 0 : (isSplit ? 1 : 2));
    drawerBody.append(modeList, el('div', 'editor-tab-divider'));

    const current = store.getCurrent();
    setCropStatEls(null, null);
    if (isAppend) {
      const appendBox = el('div', 'editor-stat-box editor-append-box');
      const mergeRow = el('label', 'editor-list-row');
      const mergeChk = el('input');
      mergeChk.type = 'checkbox';
      mergeChk.checked = Boolean(state.getAppendMergeSingle?.());
      mergeChk.addEventListener('change', () => {
        state.setAppendMergeSingle?.(mergeChk.checked);
      });
      mergeRow.append(mergeChk, el('span', 'editor-list-row-main', t('editor.topology.appendMerge')));

      let fallbackFileInput = null;
      if (typeof onImportExternalTrack !== 'function') {
        fallbackFileInput = el('input');
        fallbackFileInput.type = 'file';
        configureTrackFileInput(fallbackFileInput, '.gpx,.kml');
        fallbackFileInput.hidden = true;
        fallbackFileInput.addEventListener('change', () => {
          const file = fallbackFileInput.files?.[0];
          fallbackFileInput.value = '';
          if (!file) return;
          const { valid } = partitionTrackFiles([file], new Set(['gpx', 'kml']));
          if (valid.length === 0) {
            notifyToast(t('mobile.unsupportedGpxKml'), 3200, 'warn');
            return;
          }
          void importExternalFile(valid[0]);
        });
      }

      const appendLabel = typeof onImportExternalTrack !== 'function' && isMobilePlatform()
        ? t('editor.topology.appendBtnMobile')
        : t('editor.topology.appendBtn');
      const appendBtn = makeBtn('editor-btn editor-btn-primary', 'editor-merge', appendLabel, () => {
        if (typeof onImportExternalTrack === 'function') {
          void importFromHost({ mode: 'dialog' });
        } else {
          fallbackFileInput?.click();
        }
      });
      appendBox.append(mergeRow, appendBtn);
      if (typeof onImportExternalTrack !== 'function' && isMobilePlatform()) {
        appendBox.append(el('span', 'editor-drawer-hint', t('editor.topology.appendHintMobile')));
      }
      if (fallbackFileInput) appendBox.append(fallbackFileInput);

      const siblings = state.getSiblingTracks?.() || [];
      if (siblings.length > 0 && typeof onImportExternalTrack === 'function') {
        appendBox.append(el('span', 'editor-drawer-hint', t('editor.topology.appendSiblings')));
        const sibList = el('div', 'editor-seg-list editor-sibling-list');
        for (const item of siblings) {
          const row = el('div', 'editor-list-row');
          const label = el('span', 'editor-list-row-main', item.name);
          label.title = item.name;
          const joinBtn = makeBtn('editor-btn', null, t('editor.topology.appendOne'), () => {
            void importFromHost({ mode: 'sibling', name: item.name });
          });
          row.append(label, joinBtn);
          sibList.append(row);
        }
        appendBox.append(sibList);
      }
      drawerBody.append(appendBox);
      return;
    }
    const renderSegmentSection = (target, trackData) => {
      const tracks = normalizedTracks(trackData);
      const segColors = state.getSegmentColors ? state.getSegmentColors(tracks) : [];
      const selectedSeg = state.getSelectedSegIndex ? state.getSelectedSegIndex() : -1;
      const segHeader = el('div', 'editor-seg-header');
      const segTitle = el('div', 'editor-stat-label', t('editor.split.segments', { count: tracks.length }));
      segHeader.append(segTitle);
      const totalSegments = tracks.reduce((n, trk) => n + (trk.segments?.length || 0), 0);
      if (totalSegments > 1) {
        const mergeBtn = makeBtn('editor-btn editor-btn-primary editor-seg-merge-btn', 'editor-merge', t('editor.split.merge'), () => {
          const { track, reorderedByTime, timestampsCleared, maxGapMeters } = mergeTrackSegments(store.getCurrent());
          store.apply('merge', track);
          if (maxGapMeters > 500) {
            notifyToast(t('editor.split.mergeGap', { dist: formatDistance(maxGapMeters) }), 2600, 'warn');
          } else if (timestampsCleared) {
            notifyToast(t('editor.split.mergeCleared'));
          } else if (reorderedByTime) {
            notifyToast(t('editor.split.mergeReordered'));
          }
        });
        segHeader.append(mergeBtn);
      }
      const segList = el('div', 'editor-seg-list is-compact');
      tracks.forEach((trk, idx) => {
        const row = el('div', `editor-list-row editor-seg-row${idx === selectedSeg ? ' is-selected' : ''}`);
        row.dataset.segIndex = String(idx);
        const swatch = el('span', 'editor-seg-swatch');
        swatch.style.background = segColors[idx] || 'var(--editor-keep)';
        const label = trk.name || `#${idx + 1}`;
        const segMeters = trackTotalDistance({ name: '', tracks: [trk], routes: [], waypoints: [] });
        const distText = formatDistance(segMeters);
        const main = el('span', 'editor-list-row-main editor-seg-main');
        main.title = `${label} · ${distText}`;
        const info = el('span', 'editor-seg-info');
        const nameSpan = el('span', 'editor-seg-name', label);
        const distSpan = el('span', 'editor-seg-dist', distText);
        info.append(nameSpan, distSpan);
        main.append(swatch, info);
        main.addEventListener('click', () => {
          const currentSelected = state.getSelectedSegIndex ? state.getSelectedSegIndex() : -1;
          const nextIdx = currentSelected === idx ? -1 : idx;
          state.setSelectedSegIndex?.(nextIdx);
          for (const item of segList.querySelectorAll('.editor-list-row')) {
            item.classList.toggle('is-selected', Number(item.dataset.segIndex) === nextIdx);
          }
          if (nextIdx >= 0) overlay.focusTrackSegment?.(nextIdx);
        });
        row.addEventListener('pointerenter', () => {
          state.setHoveredSegIndex?.(idx);
        });
        row.addEventListener('pointerleave', () => {
          state.setHoveredSegIndex?.(-1);
        });
        row.append(main);
        if (tracks.length > 1) {
          const del = makeBtn('editor-btn editor-btn-danger editor-seg-del-btn', null, t('editor.split.deleteSeg'), () => {
            state.setHoveredSegIndex?.(-1);
            state.setSelectedSegIndex?.(-1);
            store.apply('delete-segment', deleteTrackSegment(store.getCurrent(), idx));
            notifyToast(t('toast.editorSegmentDeleted'), 5000, 'info', {
              actionLabel: t('toast.undo'),
              onAction: () => store.undo(),
            });
          });
          row.append(del);
        }
        segList.append(row);
      });
      target.append(segHeader, segList);
    };

    if (isCrop) {
      const statsBox = el('div', 'editor-stat-box');
      const rangeRow = el('div', 'editor-stat-row');
      const rangeLabelEl = el('span', 'editor-stat-label', '');
      rangeRow.append(rangeLabelEl);
      const ascentRow = el('div', 'editor-stat-row');
      const ascentLabelEl = el('span', 'editor-stat-label', '');
      ascentRow.append(ascentLabelEl);
      statsBox.append(rangeRow, ascentRow);

      if (!hasProfileChart?.()) {
        const totalDist = Math.max(0, trackTotalDistance(current));
        if (totalDist > 0) {
          const { from, to } = state.getCropRange();
          const minSpan = Math.min(totalDist * 0.02, 50);
          const sliderWrap = el('div', 'editor-crop-sliders');
          const startSlider = el('input');
          startSlider.type = 'range';
          startSlider.min = '0';
          startSlider.max = String(Math.round(totalDist));
          startSlider.step = '1';
          startSlider.value = String(Math.round(from));
          const endSlider = el('input');
          endSlider.type = 'range';
          endSlider.min = '0';
          endSlider.max = String(Math.round(totalDist));
          endSlider.step = '1';
          endSlider.value = String(Math.round(to));
          const syncSliders = (isStart) => {
            let nextFrom = Number(startSlider.value);
            let nextTo = Number(endSlider.value);
            if (isStart) {
              nextFrom = Math.min(nextFrom, nextTo - minSpan);
              startSlider.value = String(Math.round(nextFrom));
            } else {
              nextTo = Math.max(nextTo, nextFrom + minSpan);
              endSlider.value = String(Math.round(nextTo));
            }
            state.setCropRange(nextFrom, nextTo);
            overlay.setCropRange(nextFrom, nextTo);
            updateCropStatTexts();
          };
          startSlider.addEventListener('input', () => syncSliders(true));
          endSlider.addEventListener('input', () => syncSliders(false));
          sliderWrap.append(startSlider, endSlider);
          statsBox.append(sliderWrap);
        }
      }

      const actions = el('div', 'editor-drawer-actions');
      const applyBtn = makeBtn('editor-btn editor-btn-success', null, t('editor.crop.apply'), () => {
        const { from, to } = state.getCropRange();
        const curTrack = store.getCurrent();
        const curTotal = trackTotalDistance(curTrack);
        if (curTotal <= 0 || (from <= 0.5 && to >= curTotal - 0.5)) return;
        const next = cropTrack(curTrack, from, to);
        store.apply('crop', next);
        const total = trackTotalDistance(next);
        state.setCropRange(0, total);
        overlay.setCropRange(0, total);
        mountCropOverlay();
      });
      const cancelBtn = makeBtn('editor-btn', null, t('editor.cancel'), () => {
        const total = trackTotalDistance(store.getCurrent());
        state.setCropRange(0, total);
        overlay.setCropRange(0, total);
        updateCropOverlayPositions();
        updateCropStatTexts();
      });
      setCropStatEls(rangeLabelEl, ascentLabelEl, (dirty) => {
        applyBtn.disabled = !dirty;
        cancelBtn.disabled = !dirty;
      });
      updateCropStatTexts();
      if (hasProfileChart?.()) {
        statsBox.append(el('span', 'editor-card-sub', t('editor.crop.guide')));
      }
      actions.append(applyBtn, cancelBtn);
      statsBox.append(actions);
      drawerBody.append(statsBox);
      renderSegmentSection(drawerBody, current);
    } else {
      const splitGuide = el('div', 'editor-stat-box');
      splitGuide.append(el('span', 'editor-card-sub', t('editor.split.guide')));
      drawerBody.append(splitGuide);
      renderSegmentSection(drawerBody, current);
    }
  }

  function renderCleanDrawer() {
    const drawerBody = getDrawerBody();
    const current = store.getCurrent();

    // Card 1: Anomaly detection & one-click clean (memoized by track snapshot + sensitivity)
    const anomalyCard = el('div', 'editor-stat-box');
    const excludedKeys = state.getExcludedAnomalyKeys();
    const sensitivity = state.getAnomalySensitivity?.() || 'standard';
    const inspectedKey = state.getInspectedAnomalyKey?.() || '';
    const anomalies = getMemoizedAnomalies(current, sensitivity);
    const anomalyHead = el('div', 'editor-card-head');
    anomalyHead.append(
      el('strong', 'editor-section-title', t('editor.clean.autoMode')),
      el(
        'span',
        `editor-card-badge${anomalies.length === 0 ? ' is-ok' : ''}`,
        anomalies.length === 0 ? t('editor.clean.statusClean') : t('editor.clean.statusFound', { count: anomalies.length }),
      ),
    );
    anomalyCard.append(anomalyHead);

    const sensRow = el('div', 'editor-segmented-tabs');
    const sensModes = [
      ['strict', 'editor.clean.sensitivityStrict'],
      ['standard', 'editor.clean.sensitivityStandard'],
      ['relaxed', 'editor.clean.sensitivityRelaxed'],
    ];
    let activeSensIdx = 1;
    for (let i = 0; i < sensModes.length; i += 1) {
      const [mode, key] = sensModes[i];
      if (sensitivity === mode) activeSensIdx = i;
      const btn = makeBtn(
        `editor-segmented-tab${sensitivity === mode ? ' is-active' : ''}`,
        null,
        t(key),
        () => {
          if (sensitivity === mode) return;
          state.setAnomalySensitivity?.(mode);
          overlay.setHoveredAnomalyKey?.('');
          renderDrawer();
        },
      );
      sensRow.append(btn);
    }
    attachSegmentedIndicator(sensRow, 'anomaly-sens', activeSensIdx);
    anomalyCard.append(sensRow);

    if (anomalies.length === 0) {
      anomalyCard.append(el('span', 'editor-card-sub', t('editor.clean.none')));
    } else {
      const countSelected = () => anomalies.reduce((n, item) => n + (excludedKeys.has(item.key) ? 0 : 1), 0);
      const list = el('div', 'editor-anomaly-list');
      /** @type {Array<{ row: HTMLElement, chk: HTMLInputElement, item: any }>} */
      const rowRefs = [];
      let currentInspectedIdx = anomalies.findIndex((item) => item.key === inspectedKey);

      const applyBtn = makeBtn('editor-btn editor-btn-primary', null, '', () => {
        const { track, removedCount } = cleanAnomalies(store.getCurrent(), excludedKeys, { sensitivity });
        if (removedCount > 0) {
          store.apply('clean', track);
          notifyToast(t('editor.clean.done', { count: removedCount }));
        }
      });

      const toolbar = el('div', 'editor-anomaly-toolbar');
      const selectGroup = el('div', 'editor-anomaly-toolbar-group');
      const toggleAllBtn = makeBtn('editor-btn editor-anomaly-tool-btn', null, '', () => {
        const allSelected = countSelected() === anomalies.length;
        if (allSelected) {
          for (const item of anomalies) excludedKeys.add(item.key);
        } else {
          for (const item of anomalies) excludedKeys.delete(item.key);
        }
        for (const ref of rowRefs) {
          ref.chk.checked = !excludedKeys.has(ref.item.key);
        }
        overlay.setExcludedAnomalyKeys?.(excludedKeys);
        syncSelectionUi();
      });
      selectGroup.append(toggleAllBtn);

      const navGroup = el('div', 'editor-anomaly-toolbar-group');
      const navPos = el('span', 'editor-anomaly-nav-pos', '');
      const focusAnomalyAt = (nextIdx) => {
        if (anomalies.length === 0) return;
        const wrapped = ((nextIdx % anomalies.length) + anomalies.length) % anomalies.length;
        currentInspectedIdx = wrapped;
        const target = anomalies[wrapped];
        state.setInspectedAnomalyKey?.(target.key);
        overlay.setHoveredAnomalyKey?.(target.key);
        overlay.focusLatLon?.(target.lat, target.lon, { minZoom: 15 });
        for (let i = 0; i < rowRefs.length; i += 1) {
          rowRefs[i].row.classList.toggle('is-inspected', i === wrapped);
        }
        rowRefs[wrapped]?.row.scrollIntoView({ block: 'nearest' });
        syncNavUi();
      };
      const prevBtn = makeBtn('editor-btn editor-anomaly-tool-btn editor-anomaly-nav-btn', 'chevron-left', null, () => {
        focusAnomalyAt(currentInspectedIdx <= 0 ? anomalies.length - 1 : currentInspectedIdx - 1);
      });
      prevBtn.title = t('editor.clean.prevSpike');
      prevBtn.setAttribute('aria-label', t('editor.clean.prevSpike'));
      const nextBtn = makeBtn('editor-btn editor-anomaly-tool-btn editor-anomaly-nav-btn', 'chevron-right', null, () => {
        focusAnomalyAt(currentInspectedIdx < 0 ? 0 : currentInspectedIdx + 1);
      });
      nextBtn.title = t('editor.clean.nextSpike');
      nextBtn.setAttribute('aria-label', t('editor.clean.nextSpike'));
      navGroup.append(prevBtn, navPos, nextBtn);
      toolbar.append(selectGroup, navGroup);

      const syncNavUi = () => {
        navPos.textContent = currentInspectedIdx >= 0
          ? `${currentInspectedIdx + 1}/${anomalies.length}`
          : `-/${anomalies.length}`;
      };
      const syncSelectionUi = () => {
        const selected = countSelected();
        applyBtn.disabled = selected === 0;
        const applySpan = applyBtn.querySelector('span');
        const label = t('editor.clean.applyCount', { selected, total: anomalies.length });
        if (applySpan) applySpan.textContent = label;
        else applyBtn.textContent = label;
        const toggleSpan = toggleAllBtn.querySelector('span');
        const toggleLabel = selected === anomalies.length
          ? t('editor.clean.clearSelection')
          : t('editor.clean.selectAll');
        if (toggleSpan) toggleSpan.textContent = toggleLabel;
        else toggleAllBtn.textContent = toggleLabel;
      };

      anomalies.forEach((item, idx) => {
        const row = el('div', `editor-list-row${idx === currentInspectedIdx ? ' is-inspected' : ''}`);
        const chk = el('input');
        chk.type = 'checkbox';
        chk.checked = !excludedKeys.has(item.key);
        chk.addEventListener('change', () => {
          if (chk.checked) excludedKeys.delete(item.key);
          else excludedKeys.add(item.key);
          overlay.setExcludedAnomalyKeys?.(excludedKeys);
          syncSelectionUi();
        });
        const speedText = item.speedMps ? ` · ${formatSpeed(item.speedMps)}` : '';
        const label = el('span', 'editor-list-row-main', `#${idx + 1} · ${formatDistance(item.distanceMeters)}${speedText}`);
        label.addEventListener('click', () => focusAnomalyAt(idx));
        const reasonTag = el(
          'span',
          `editor-anomaly-reason${item.reason === 'geometry' ? ' is-geometry' : ''}`,
          t(item.reason === 'geometry' ? 'editor.clean.reasonGeometry' : 'editor.clean.reasonSpeed'),
        );
        row.addEventListener('pointerenter', () => overlay.setHoveredAnomalyKey?.(item.key));
        row.addEventListener('pointerleave', () => {
          const activeKey = currentInspectedIdx >= 0 ? anomalies[currentInspectedIdx]?.key : '';
          overlay.setHoveredAnomalyKey?.(activeKey || '');
        });
        row.append(chk, label, reasonTag);
        list.append(row);
        rowRefs.push({ row, chk, item });
      });

      syncSelectionUi();
      syncNavUi();
      anomalyCard.append(toolbar, list, applyBtn);
    }

    // Card 2: Elevation smoothing + DEM elevation fill
    const { total, missing } = countElevationCoverage(current);
    if (demOnlyMissing === null) {
      demOnlyMissing = missing > 0 && missing < total;
    } else if (missing === 0 && demOnlyMissing) {
      demOnlyMissing = false;
    }
    const eleCard = el('div', 'editor-stat-box');
    const windowSize = state.getSmoothWindow?.() || 5;
    const preview = getMemoizedSmoothPreview(current, windowSize);
    const levelRow = el('div', 'editor-segmented-tabs');
    const smoothLevels = [[3, 'editor.clean.smoothLight'], [5, 'editor.clean.smoothStandard'], [9, 'editor.clean.smoothStrong']];
    let activeSmoothIdx = 1;
    for (let i = 0; i < smoothLevels.length; i += 1) {
      const [win, key] = smoothLevels[i];
      if (windowSize === win) activeSmoothIdx = i;
      const btn = makeBtn(
        `editor-segmented-tab${windowSize === win ? ' is-active' : ''}`,
        null,
        t(key),
        () => {
          state.setSmoothWindow?.(win);
          renderDrawer();
        },
      );
      levelRow.append(btn);
    }
    attachSegmentedIndicator(levelRow, 'smooth-level', activeSmoothIdx);
    const previewText = preview.adjustedCount > 0
      ? t('editor.clean.smoothPreview', {
        before: formatElevation(preview.beforeAscent),
        after: formatElevation(preview.afterAscent),
      })
      : t('editor.clean.smoothNoChange');
    const smoothApplyBtn = makeBtn(
      'editor-btn editor-btn-primary',
      null,
      t('editor.clean.smoothApply'),
      () => {
        const res = smoothTrackElevation(store.getCurrent(), { windowSize: state.getSmoothWindow?.() || 5 });
        if (res.adjustedCount > 0) {
          store.apply('smooth-ele', res.track);
          notifyToast(t('editor.clean.smoothDone', {
            before: formatElevation(res.beforeAscent),
            after: formatElevation(res.afterAscent),
          }));
        } else {
          notifyToast(t('editor.clean.smoothNoChange'));
        }
      },
    );
    smoothApplyBtn.disabled = preview.adjustedCount === 0;

    const demModeRow = el('div', 'editor-segmented-tabs is-two');
    const missingBtn = makeBtn(
      `editor-segmented-tab${demOnlyMissing ? ' is-active' : ''}`,
      null,
      t('editor.clean.demMissing'),
      () => {
        if (demBusy || missing === 0) return;
        demOnlyMissing = true;
        renderDrawer();
      },
    );
    const overwriteBtn = makeBtn(
      `editor-segmented-tab${!demOnlyMissing ? ' is-active' : ''}`,
      null,
      t('editor.clean.demOverwrite'),
      () => {
        if (demBusy) return;
        demOnlyMissing = false;
        renderDrawer();
      },
    );
    missingBtn.disabled = demBusy || missing === 0;
    overwriteBtn.disabled = demBusy;
    demModeRow.append(missingBtn, overwriteBtn);
    attachSegmentedIndicator(demModeRow, 'dem-mode', demOnlyMissing ? 0 : 1);

    const demHintText = demBusy
      ? (demProgressText || t('editor.clean.demLoading', { done: 0, total: 1 }))
      : (missing > 0
        ? t('editor.clean.demStatsMissing', { missing, total })
        : t('editor.clean.demStatsComplete', { total }));
    const demBtn = makeBtn(
      'editor-btn editor-btn-primary',
      null,
      demBusy ? t('editor.clean.demBusy') : t('editor.clean.demApply'),
      async () => {
        if (demBusy || !store.isActive()) return;
        const startTrackRef = store.getCurrent();
        const controller = new AbortController();
        demAbortController = controller;
        demBusy = true;
        demProgressText = t('editor.clean.demLoading', { done: 0, total: 1 });
        renderDrawer();
        try {
          const res = await fillTrackElevationFromDem(startTrackRef, {
            onlyMissing: Boolean(demOnlyMissing),
            signal: controller.signal,
            onProgress: ({ completed, total: tileTotal }) => {
              if (controller.signal.aborted || !store.isActive() || store.getCurrent() !== startTrackRef) return;
              demProgressText = t('editor.clean.demLoading', { done: completed, total: Math.max(1, tileTotal) });
              if (demHintEl && demHintEl.isConnected) {
                demHintEl.textContent = demProgressText;
              }
            },
          });
          if (controller.signal.aborted || !store.isActive() || store.getCurrent() !== startTrackRef) return;
          if (res.filledCount > 0) {
            store.apply('dem-ele', res.parsed);
            notifyToast(t('editor.clean.demDone', { count: res.filledCount, zoom: res.zoom }));
          } else if (res.totalPoints === 0) {
            notifyToast(t('editor.clean.demNoneMissing'));
          } else {
            notifyToast(t('editor.clean.demFailed'));
          }
        } catch {
          if (!controller.signal.aborted && store.isActive() && store.getCurrent() === startTrackRef) {
            notifyToast(t('editor.clean.demFailed'));
          }
        } finally {
          if (demAbortController === controller) {
            demAbortController = null;
            demBusy = false;
            demProgressText = '';
            if (store.isActive()) renderDrawer();
          }
        }
      },
    );
    demBtn.disabled = demBusy || total === 0 || (demOnlyMissing && missing === 0);
    demHintEl = el('span', 'editor-card-sub', demHintText);
    eleCard.append(
      el('strong', 'editor-section-title', t('editor.clean.smoothTitle')),
      levelRow,
      el('span', 'editor-card-sub', previewText),
      smoothApplyBtn,
      el('div', 'editor-tab-divider'),
      el('strong', 'editor-section-title', t('editor.clean.demTitle')),
      demModeRow,
      demHintEl,
      demBtn,
    );

    // Card 3: Simplify track points
    const simplifyCard = el('div', 'editor-stat-box');
    const tolRow = el('div', 'editor-wpt-row');
    const tolSelect = el('select');
    const tolPresets = [
      [3, 'editor.clean.simplifyTagFine'],
      [5, 'editor.clean.simplifyTagHiking'],
      [10, 'editor.clean.simplifyTagCycling'],
      [20, 'editor.clean.simplifyTagLight'],
    ];
    for (const [meters, tagKey] of tolPresets) {
      const opt = el('option', '', `${formatDistance(meters)} · ${t(tagKey)}`);
      opt.value = String(meters);
      if (meters === 5) opt.selected = true;
      tolSelect.append(opt);
    }
    const simBtn = makeBtn('editor-btn editor-btn-primary', 'editor-simplify', t('editor.topology.simplifyApply'), () => {
      const tol = Number(tolSelect.value) || 5;
      const { track, beforeCount, afterCount } = simplifyTrack(store.getCurrent(), tol);
      if (afterCount < beforeCount) {
        store.apply('simplify', track);
        notifyToast(t('editor.topology.simplifyDone', { before: beforeCount, after: afterCount }));
      } else {
        notifyToast(t('editor.topology.simplifyNone'));
      }
    });
    tolRow.append(tolSelect, simBtn);
    simplifyCard.append(
      el('strong', 'editor-section-title', t('editor.topology.simplify')),
      el('span', 'editor-card-sub', t('editor.clean.simplifyDesc')),
      tolRow,
    );

    drawerBody.append(anomalyCard, eleCard, simplifyCard);
  }

  function renderTopologyDrawer() {
    const drawerBody = getDrawerBody();
    const current = store.getCurrent();
    const subMode = state.getSubMode();
    const isLoopStart = subMode === 'loop-start';

    const strictlyClosed = isTrackClosedLoop(current, 0.5);
    const loopReady = isTrackClosedLoop(current, 50);
    const list = el('div', 'editor-mode-list');

    const buildActionCard = ({ icon, title, desc, badge = '', active = false, disabled = false, onClick }) => {
      const btn = el('button', `editor-mode-btn editor-action-card${active ? ' is-active' : ''}`);
      btn.type = 'button';
      btn.disabled = disabled;
      const head = el('div', 'editor-card-head');
      const titleWrap = el('span', 'editor-action-card-title');
      titleWrap.append(iconElement(icon, { size: 14 }), el('span', null, title));
      head.append(titleWrap);
      if (badge) {
        head.append(el('span', `editor-card-badge${active ? '' : ' is-muted'}`, badge));
      }
      btn.append(head, el('span', 'editor-card-sub', desc));
      btn.addEventListener('click', onClick);
      return btn;
    };

    const revBtn = buildActionCard({
      icon: 'editor-reverse',
      title: t('editor.topology.reverse'),
      desc: t('editor.topology.reverseDesc'),
      onClick: () => {
        const { track, clearedTimestamps } = reverseTrack(store.getCurrent());
        store.apply('reverse', track);
        if (clearedTimestamps) notifyToast(t('editor.topology.reverseCleared'));
      },
    });
    const rtBtn = buildActionCard({
      icon: 'editor-roundtrip',
      title: t('editor.topology.roundtrip'),
      desc: t('editor.topology.roundtripDesc'),
      onClick: () => {
        const { track } = makeOutAndBack(store.getCurrent());
        store.apply('roundtrip', track);
      },
    });
    const loopBtn = buildActionCard({
      icon: 'editor-loop-start',
      title: t('editor.topology.closeLoop'),
      desc: strictlyClosed ? t('editor.topology.alreadyClosedDesc') : t('editor.topology.closeLoopDesc'),
      badge: strictlyClosed ? t('editor.topology.alreadyClosed') : '',
      disabled: strictlyClosed,
      onClick: () => {
        const { track, closureMeters } = closeLoop(store.getCurrent());
        if (closureMeters <= 0.5) return;
        store.apply('close-loop', track);
        notifyToast(t('editor.topology.closed', { dist: formatDistance(closureMeters) }));
      },
    });
    const loopStartBtn = buildActionCard({
      icon: 'center-point',
      title: t('editor.topology.loopStart'),
      desc: loopReady
        ? t('editor.topology.loopStartDesc')
        : t('editor.topology.loopStartDisabled', { dist: formatDistance(50) }),
      badge: isLoopStart ? t('editor.draw.activeBadge') : '',
      active: isLoopStart,
      disabled: !loopReady,
      onClick: () => {
        const nextSub = isLoopStart ? 'topology' : 'loop-start';
        state.setSubMode(nextSub);
        overlay.setTool('topology', nextSub);
        renderDrawer();
      },
    });

    list.append(revBtn, rtBtn, loopBtn, loopStartBtn);
    drawerBody.append(list);
  }

  function importExternalPayload(name, text) {
    if (!store.isActive()) return false;
    const isKml = /\.kml$/i.test(String(name || ''));
    const isGpx = /\.gpx$/i.test(String(name || ''));
    if (!isGpx && !isKml) {
      notifyToast(t('editor.topology.appendUnsupported'), 3000);
      return false;
    }
    try {
      const incoming = isKml ? parseKml(text) : parseGpx(text);
      const mergeIntoSingle = Boolean(state.getAppendMergeSingle?.());
      const res = appendExternalTrack(store.getCurrent(), incoming, {
        mergeIntoSingle,
        mergeWaypoints: true,
      });
      if (res.addedSegments === 0 && res.addedWaypoints === 0) {
        notifyToast(t('editor.topology.appendEmpty'), 3000);
        return false;
      }
      store.apply('append-track', res.track);
      if (res.skippedMergeGapMeters > 0) {
        notifyToast(t('editor.topology.appendSkippedMerge', {
          gap: formatDistance(res.skippedMergeGapMeters),
        }), 3800);
      } else if (res.merged) {
        notifyToast(t(res.reversedIncoming ? 'editor.topology.appendMergedRev' : 'editor.topology.appendMerged'));
      } else {
        notifyToast(t('editor.topology.appendDone', {
          segs: res.addedSegments,
          wpts: res.addedWaypoints,
        }));
      }
      return true;
    } catch {
      notifyToast(t('editor.topology.appendFail'), 3200, 'error');
      return false;
    }
  }

  async function importFromHost(opts) {
    if (typeof onImportExternalTrack !== 'function') return false;
    const res = await onImportExternalTrack(opts);
    if (!res || res.cancelled) return false;
    if (!res.ok) {
      notifyToast(t('editor.topology.appendFail'), 3200, 'error');
      return false;
    }
    return importExternalPayload(res.name, res.text);
  }

  async function importExternalFile(file) {
    if (!file || !store.isActive()) return false;
    try {
      const text = await file.text();
      return importExternalPayload(file.name, text);
    } catch {
      notifyToast(t('editor.topology.appendFail'), 3200, 'error');
      return false;
    }
  }

  function renderTimeDrawer() {
    const drawerBody = getDrawerBody();
    const current = store.getCurrent();
    const hasTimestamps = hasTrackTimestamps(current);
    const imperial = isImperial();
    const speedUnit = t(imperial ? 'unit.mph' : 'unit.kmh');

    // Card 0: Timeline status overview
    const statusCard = el('div', 'editor-stat-box');
    const statusHead = el('div', 'editor-card-head');
    statusHead.append(
      el('strong', 'editor-section-title', t('editor.time.statusTitle')),
      el(
        'span',
        `editor-card-badge${hasTimestamps ? ' is-ok' : ' is-muted'}`,
        t(hasTimestamps ? 'editor.time.statusHas' : 'editor.time.statusNone'),
      ),
    );
    statusCard.append(statusHead);
    if (hasTimestamps) {
      let minMs = Infinity;
      let maxMs = -Infinity;
      for (const trk of normalizedTracks(current)) {
        for (const seg of trk.segments || []) {
          for (const pt of seg) {
            if (pt?.time) {
              const ms = Date.parse(pt.time);
              if (Number.isFinite(ms)) {
                if (ms < minMs) minMs = ms;
                if (ms > maxMs) maxMs = ms;
              }
            }
          }
        }
      }
      if (Number.isFinite(minMs) && Number.isFinite(maxMs)) {
        const d = new Date(minMs);
        const startStr = `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
        const durSec = Math.max(0, Math.round((maxMs - minMs) / 1000));
        const kpi = el('div', 'editor-kpi-grid');
        const k1 = el('div', 'editor-kpi-cell');
        k1.append(el('span', 'editor-kpi-label', t('editor.time.startLabel')), el('span', 'editor-kpi-value', startStr));
        const k2 = el('div', 'editor-kpi-cell');
        k2.append(el('span', 'editor-kpi-label', t('editor.time.durationLabel')), el('span', 'editor-kpi-value', formatDuration(durSec)));
        kpi.append(k1, k2);
        statusCard.append(kpi);
      }
    } else {
      statusCard.append(el('span', 'editor-card-sub', t('editor.time.noTimestamps')));
    }

    const shiftBox = el('div', `editor-stat-box${hasTimestamps ? '' : ' is-muted'}`);
    const shiftRow = el('div', 'editor-wpt-row');
    const shiftWrap = el('div', 'editor-input-unit-wrap');
    const shiftInput = el('input');
    shiftInput.type = 'number';
    shiftInput.value = '0';
    shiftInput.step = '5';
    shiftInput.disabled = !hasTimestamps;
    shiftWrap.append(shiftInput, el('span', 'editor-input-unit', t('editor.time.shiftUnit')));
    const shiftBtn = makeBtn('editor-btn editor-btn-primary', null, t('editor.time.shiftApply'), () => {
      const mins = Number(shiftInput.value) || 0;
      if (mins === 0) return;
      const { track, shiftedCount } = shiftTrackTimestamps(store.getCurrent(), mins * 60);
      if (shiftedCount > 0) {
        store.apply('shift-time', track);
        notifyToast(t('editor.time.shiftDone', { count: shiftedCount }));
      } else {
        notifyToast(t('editor.time.shiftNone'));
      }
    });
    const syncShiftDisabled = () => {
      const mins = Number(shiftInput.value) || 0;
      shiftBtn.disabled = !hasTimestamps || mins === 0;
    };
    shiftInput.addEventListener('input', syncShiftDisabled);
    syncShiftDisabled();
    shiftRow.append(shiftWrap, shiftBtn);
    shiftBox.append(el('strong', 'editor-section-title', t('editor.time.shiftTitle')), shiftRow);

    const virtBox = el('div', 'editor-stat-box');
    const startInput = el('input');
    startInput.type = 'datetime-local';
    startInput.value = formatLocalDatetimeInput(Date.now());
    const virtRow = el('div', 'editor-wpt-row');
    const speedWrap = el('div', 'editor-input-unit-wrap');
    const speedInput = el('input');
    speedInput.type = 'number';
    speedInput.value = imperial ? '2.5' : '4.0';
    speedInput.min = imperial ? '0.3' : '0.5';
    speedInput.max = imperial ? '25' : '40';
    speedInput.step = '0.5';
    speedWrap.append(speedInput, el('span', 'editor-input-unit', speedUnit));
    const gradeRow = el('label', 'editor-list-row');
    const gradeChk = el('input');
    gradeChk.type = 'checkbox';
    gradeChk.checked = state.getGradeAdjusted ? state.getGradeAdjusted() : true;
    gradeChk.addEventListener('change', () => {
      state.setGradeAdjusted?.(gradeChk.checked);
    });
    gradeRow.append(gradeChk, el('span', 'editor-list-row-main', t('editor.time.gradeAdjusted')));

    const virtBtn = makeBtn(
      'editor-btn editor-btn-success',
      null,
      t('editor.time.virtualApply'),
      () => {
        const rawSpeed = Number(speedInput.value) || (imperial ? 2.5 : 4.0);
        const speedMps = imperial ? rawSpeed * 0.44704 : (rawSpeed * 1000) / 3600;
        const parsedStart = Date.parse(startInput.value);
        const startMs = Number.isFinite(parsedStart) ? parsedStart : Date.now();
        const { track, durationSeconds, pointCount } = generateVirtualTimeline(
          store.getCurrent(),
          startMs,
          speedMps,
          { gradeAdjusted: gradeChk.checked },
        );
        if (pointCount > 0) {
          store.apply('virtual-time', track);
          notifyToast(t('editor.time.virtualDone', { duration: formatDuration(durationSeconds) }));
        }
      },
    );
    virtRow.append(speedWrap, virtBtn);
    virtBox.append(el('strong', 'editor-section-title', t('editor.time.virtualTitle')), startInput, gradeRow, virtRow);
    if (hasTimestamps) {
      drawerBody.append(statusCard, shiftBox, virtBox);
    } else {
      drawerBody.append(statusCard, virtBox, shiftBox);
    }
  }

  function commitDrawDraft() {
    const draft = overlay.getDrawDraft?.();
    if (!draft || draft.points.length < 2) return false;
    const res = applyDrawnPath(store.getCurrent(), draft.points, {
      startSnap: draft.startSnap,
      endSnap: draft.endSnap,
    });
    if (res.mode === 'noop') return false;
    overlay.clearDrawDraft?.();
    store.apply('draw', res.track);
    if (res.mode === 'close-loop') {
      notifyToast(t(res.timestampsCleared ? 'editor.draw.doneCloseLoopCleared' : 'editor.draw.doneCloseLoop'));
    } else if (res.mode === 'replace') {
      notifyToast(t(res.timestampsCleared ? 'editor.draw.doneReplaceCleared' : 'editor.draw.doneReplace'));
    } else if (res.mode === 'extend-start' || res.mode === 'extend-end') {
      notifyToast(t('editor.draw.doneExtend'));
    } else {
      notifyToast(t('editor.draw.doneBranch'));
    }
    return true;
  }

  function renderDrawDrawer() {
    const drawerBody = getDrawerBody();
    const subMode = state.getSubMode();
    const isVertex = subMode === 'vertex';
    const isBox = subMode === 'box-erase';
    const isDraw = !isVertex && !isBox;

    const activateSub = (nextSub) => {
      if (state.getSubMode() === nextSub) return;
      if (nextSub === 'box-erase' && isMobilePlatform() && typeof overlay.setBoxTouchPan === 'function') {
        overlay.setBoxTouchPan(true);
      }
      state.setSubMode(nextSub);
      overlay.setTool('draw', nextSub);
      renderDrawer();
    };

    const buildModeCard = ({ active, icon, title, desc, onSelect }) => {
      const card = el('div', `editor-stat-box editor-mode-card${active ? ' is-active' : ''}`);
      card.setAttribute('role', 'button');
      card.tabIndex = 0;
      const head = el('div', 'editor-card-head');
      const titleWrap = el('span', 'editor-action-card-title');
      titleWrap.append(iconElement(icon, { size: 14 }), el('strong', 'editor-section-title', title));
      head.append(
        titleWrap,
        el('span', `editor-card-badge${active ? '' : ' is-muted'}`, t(active ? 'editor.draw.activeBadge' : 'editor.draw.switchBadge')),
      );
      card.append(head, el('span', 'editor-card-sub', desc));
      card.addEventListener('click', (event) => {
        if (event.target instanceof Element && event.target.closest('button, input, select')) return;
        onSelect();
      });
      card.addEventListener('keydown', (event) => {
        if (event.target instanceof Element && event.target.closest('button, input, select')) return;
        if (event.key === 'Enter') {
          event.preventDefault();
          onSelect();
        }
      });
      return card;
    };

    const mobile = isMobilePlatform();
    // Card 1: Freehand draw
    const drawCard = buildModeCard({
      active: isDraw,
      icon: 'edit',
      title: t('editor.draw.tabDraw'),
      desc: t(mobile ? 'editor.draw.drawDescTouch' : 'editor.draw.drawDesc'),
      onSelect: () => activateSub('draw'),
    });
    if (isDraw) {
      const draft = overlay.getDrawDraft?.() || { points: [], startSnap: null, endSnap: null, distanceMeters: 0 };
      const count = draft.points.length;
      const kpi = el('div', 'editor-kpi-grid');
      const k1 = el('div', 'editor-kpi-cell');
      k1.append(el('span', 'editor-kpi-label', t('editor.draw.points', { count })));
      const k2 = el('div', 'editor-kpi-cell');
      k2.append(el('span', 'editor-kpi-value', formatDistance(draft.distanceMeters)));
      kpi.append(k1, k2);
      const applyBtn = makeBtn('editor-btn editor-btn-success editor-btn-block', null, t('editor.draw.apply'), () => {
        commitDrawDraft();
      });
      applyBtn.disabled = count < 2;
      const subActions = el('div', 'editor-draw-subactions');
      const undoBtn = makeBtn('editor-btn', 'undo', t('editor.draw.undoPoint'), () => {
        overlay.undoDrawPoint?.();
      });
      undoBtn.disabled = count < 1;
      const clearBtn = makeBtn('editor-btn', 'clear', t('editor.draw.clear'), () => {
        overlay.clearDrawDraft?.();
      });
      clearBtn.disabled = count < 1;
      subActions.append(undoBtn, clearBtn);
      drawCard.append(kpi, applyBtn, subActions);
    }

    // Card 2: Vertex refine
    const vertexCard = buildModeCard({
      active: isVertex,
      icon: 'editor-vertex',
      title: t('editor.rail.vertex'),
      desc: t(mobile ? 'editor.draw.vertexDescTouch' : 'editor.draw.vertexDesc'),
      onSelect: () => activateSub('vertex'),
    });
    if (isVertex) {
      const status = overlay.getVertexStatus?.() || { zoom: 0, visibleCount: 0, hiddenMidpoints: false };
      if (status.zoom < 15) {
        vertexCard.append(el('span', 'editor-card-sub is-emphasis', t('editor.vertex.zoomNeeded', { zoom: Math.round(status.zoom) })));
      } else {
        vertexCard.append(el('span', 'editor-card-sub is-emphasis', t('editor.vertex.visible', { count: status.visibleCount })));
        if (status.hiddenMidpoints) {
          vertexCard.append(el('span', 'editor-card-sub', t('editor.vertex.zoomForInsert')));
        }
      }
    }

    // Card 3: Box erase
    const cur = store.getCurrent();
    const ptCount = normalizedTracks(cur).reduce(
      (sum, trk) => sum + (trk.segments || []).reduce((s, seg) => s + seg.length, 0),
      0,
    );
    const wptCount = cur?.waypoints?.length || 0;
    const boxCard = buildModeCard({
      active: isBox,
      icon: 'editor-box-erase',
      title: t('editor.clean.boxMode'),
      desc: t(mobile ? 'editor.draw.boxDescTouch' : 'editor.draw.boxDesc'),
      onSelect: () => activateSub('box-erase'),
    });
    if (isBox && mobile && typeof overlay.setBoxTouchPan === 'function') {
      const boxPanOn = Boolean(overlay.isBoxTouchPan?.());
      const boxToggle = el('div', 'editor-segmented-tabs is-two editor-touch-mode-toggle');
      const eraseModeBtn = makeBtn(
        `editor-segmented-tab${!boxPanOn ? ' is-active' : ''}`,
        null,
        t('editor.touch.boxToggleErase'),
        () => {
          overlay.setBoxTouchPan(false);
          if (document.body?.classList.contains('mobile-hud')) {
            state.setDrawerOpen?.(false);
          } else {
            state.refreshModeHint?.();
            renderDrawer();
          }
        },
      );
      const panModeBtn = makeBtn(
        `editor-segmented-tab${boxPanOn ? ' is-active' : ''}`,
        null,
        t('editor.touch.boxTogglePan'),
        () => {
          overlay.setBoxTouchPan(true);
          state.refreshModeHint?.();
          renderDrawer();
        },
      );
      boxToggle.append(eraseModeBtn, panModeBtn);
      boxCard.append(boxToggle);
    }
    boxCard.append(el('span', 'editor-card-sub', t('editor.draw.boxReady', { points: ptCount, waypoints: wptCount })));

    drawerBody.append(drawCard, vertexCard, boxCard);
  }

  function renderWaypointDrawer() {
    const drawerBody = getDrawerBody();
    const current = store.getCurrent();
    const wpts = current?.waypoints || [];
    const batchOpen = Boolean(state.getWptBatchOpen?.());

    const tabs = el('div', 'editor-segmented-tabs is-two');
    const listTabBtn = makeBtn(
      `editor-segmented-tab${!batchOpen ? ' is-active' : ''}`,
      null,
      wpts.length > 0 ? t('editor.wpt.listTabCount', { count: wpts.length }) : t('editor.wpt.listTab'),
      () => {
        state.setWptBatchOpen?.(false);
        renderDrawer();
      },
    );
    const batchTabBtn = makeBtn(
      `editor-segmented-tab${batchOpen ? ' is-active' : ''}`,
      null,
      t('editor.wpt.batchTitle'),
      () => {
        state.setPendingWptCoords(null);
        state.setWptBatchOpen?.(true);
        renderDrawer();
      },
    );
    const isMobileHud = Boolean(document.body?.classList.contains('mobile-hud'));
    const selectedWptIndex = state.getSelectedWptIndex();
    const pendingWptCoords = state.getPendingWptCoords();
    const wptNoteOpen = state.getWptNoteOpen();
    const editingWpt = selectedWptIndex >= 0 && selectedWptIndex < wpts.length ? wpts[selectedWptIndex] : null;
    const hasActiveForm = Boolean(editingWpt || pendingWptCoords);
    const mobileDetailView = isMobileHud && !batchOpen && hasActiveForm;

    if (!mobileDetailView) {
      tabs.append(listTabBtn, batchTabBtn);
      attachSegmentedIndicator(tabs, 'wpt-mode', batchOpen ? 1 : 0);
      drawerBody.append(tabs, el('div', 'editor-tab-divider'));
    }

    if (!batchOpen && !mobileDetailView && isMobilePlatform() && typeof overlay.setWaypointOffTrack === 'function') {
      const offTrack = Boolean(overlay.isWaypointOffTrack?.());
      const snapRow = el('div', 'editor-wpt-snap-bar');
      snapRow.append(el('span', 'editor-wpt-snap-label', t('editor.touch.wptAddMode')));
      const pillGroup = el('div', 'editor-wpt-snap-pills');
      const snapBtn = makeBtn(
        `editor-wpt-snap-pill${!offTrack ? ' is-active' : ''}`,
        null,
        t('editor.touch.wptSnap'),
        () => {
          overlay.setWaypointOffTrack(false);
          state.refreshModeHint?.();
          renderDrawer();
        },
      );
      const freeBtn = makeBtn(
        `editor-wpt-snap-pill${offTrack ? ' is-active' : ''}`,
        null,
        t('editor.touch.wptFree'),
        () => {
          overlay.setWaypointOffTrack(true);
          state.refreshModeHint?.();
          renderDrawer();
        },
      );
      pillGroup.append(snapBtn, freeBtn);
      snapRow.append(pillGroup);
      drawerBody.append(snapRow);
    }

    if (batchOpen) {
      const organizeBox = el('div', 'editor-stat-box');
      const quickRow = el('div', 'editor-wpt-batch-grid');
      const sortBtn = makeBtn('editor-btn editor-btn-outline', 'editor-reverse', t('editor.wpt.batchSort'), () => {
        const res = sortWaypointsAlongTrack(store.getCurrent());
        if (res.changed) {
          state.setSelectedWptIndex(-1);
          overlay.setSelectedWaypoint(-1);
          store.apply('sort-waypoints', res.track);
          notifyToast(t('editor.wpt.batchSortDone'));
        } else {
          notifyToast(t('editor.wpt.batchSortNone'));
        }
      });
      sortBtn.disabled = wpts.length < 2;
      const dedupeBtn = makeBtn('editor-btn editor-btn-outline', 'clear', t('editor.wpt.batchDedupe', { dist: formatDistance(20) }), () => {
        const res = dedupeWaypoints(store.getCurrent(), { radiusMeters: 20 });
        if (res.removedCount > 0) {
          state.setSelectedWptIndex(-1);
          overlay.setSelectedWaypoint(-1);
          store.apply('dedupe-waypoints', res.track);
          notifyToast(t('editor.wpt.batchDedupeDone', { count: res.removedCount }));
        } else {
          notifyToast(t('editor.wpt.batchDedupeNone', { dist: formatDistance(20) }));
        }
      });
      dedupeBtn.disabled = wpts.length < 2;
      quickRow.append(sortBtn, dedupeBtn);
      organizeBox.append(
        el('strong', 'editor-section-title', t('editor.wpt.batchOrganize')),
        el('span', 'editor-card-sub', t('editor.wpt.batchOrganizeDesc')),
        quickRow,
      );

      const mileBox = el('div', 'editor-stat-box');
      const mileRow = el('div', 'editor-wpt-mile-row');
      const kmSelect = el('select');
      const selectedKm = state.getMilestoneKm?.() || 5;
      const imperial = isImperial();
      const unitText = imperial ? t('unit.mi') : t('unit.km');
      for (const stepVal of [1, 2, 5, 10]) {
        const opt = el('option', '', `${stepVal} ${unitText}`);
        opt.value = String(stepVal);
        if (stepVal === selectedKm) opt.selected = true;
        kmSelect.append(opt);
      }
      kmSelect.addEventListener('change', () => {
        state.setMilestoneKm?.(Number(kmSelect.value) || 5);
      });
      const summitLabel = el('label', 'editor-wpt-mile-check');
      const summitChk = el('input');
      summitChk.type = 'checkbox';
      summitChk.checked = state.getMilestoneSummit ? state.getMilestoneSummit() : true;
      summitChk.addEventListener('change', () => {
        state.setMilestoneSummit?.(summitChk.checked);
      });
      summitLabel.append(summitChk, el('span', null, t('editor.wpt.batchSummit')));
      mileRow.append(kmSelect, summitLabel);

      const genBtn = makeBtn('editor-btn editor-btn-primary', null, t('editor.wpt.batchGen'), () => {
        const intervalVal = Number(kmSelect.value) || 5;
        const useImperial = isImperial();
        const res = generateMilestoneWaypoints(store.getCurrent(), {
          intervalKm: intervalVal,
          stepMeters: useImperial ? intervalVal * METERS_PER_MILE : intervalVal * 1000,
          includeSummit: summitChk.checked,
          minDistanceMeters: 50,
          formatKmLabel: (val) => `${val} ${useImperial ? t('unit.mi') : t('unit.km')}`,
          summitLabel: t('editor.wpt.summitName'),
        });
        if (res.addedCount > 0) {
          store.apply('milestone-waypoints', res.track);
          notifyToast(t('editor.wpt.batchGenDone', { count: res.addedCount }));
        } else {
          notifyToast(t('editor.wpt.batchGenNone'));
        }
      });
      mileBox.append(
        el('strong', 'editor-section-title', t('editor.wpt.batchMilestones')),
        el('span', 'editor-card-sub', t('editor.wpt.batchMilestonesDesc')),
        mileRow,
        genBtn,
      );
      drawerBody.append(organizeBox, mileBox);
      return;
    }

    /** @type {HTMLInputElement | null} */
    let nameInput = null;
    /** @type {HTMLInputElement | null} */
    let descInput = null;
    /** @type {((value: string) => void) | null} */
    let setSymDisplay = null;
    /** @type {((wpt: any) => void) | null} */
    let renderPhotoChip = null;
    /** @type {(() => void) | null} */
    let syncWptDirty = null;

    if (!isMobileHud || hasActiveForm) {
      if (mobileDetailView) {
        const detailHead = el('div', 'editor-wpt-detail-head');
        const backBtn = makeBtn('editor-btn editor-wpt-back-btn', 'arrow-left', t('editor.touch.wptBackToList'), () => {
          state.setSelectedWptIndex(-1);
          state.setPendingWptCoords(null);
          overlay.setSelectedWaypoint(-1);
          renderDrawer({ preserveWptScroll: true });
        });
        const detailTitle = el(
          'span',
          'editor-wpt-detail-title',
          editingWpt ? `#${selectedWptIndex + 1}` : t('editor.touch.wptNewTitle'),
        );
        detailHead.append(backBtn, detailTitle);
        drawerBody.append(detailHead);
      }

      const form = el('div', 'editor-drawer-section editor-wpt-form');
      const topRow = el('div', 'editor-wpt-row');
      const nameField = /** @type {HTMLInputElement} */ (el('input'));
      nameField.type = 'text';
      nameField.placeholder = t('editor.wpt.name');
      nameField.setAttribute('aria-label', t('editor.wpt.name'));
      nameField.value = editingWpt?.name || (pendingWptCoords ? t('editor.wpt.defaultName', { index: wpts.length + 1 }) : '');
      nameField.disabled = !hasActiveForm;
      nameInput = nameField;

      const symSelect = el('select');
      symSelect.setAttribute('aria-label', t('editor.wpt.sym'));
      let symDirty = false;
      symSelect.addEventListener('change', () => { symDirty = true; });
      setSymDisplay = (value) => {
        symSelect.value = WAYPOINT_SYMS.includes(value) ? value : 'pin';
        symDirty = false;
      };
      for (const sym of WAYPOINT_SYMS) {
        const opt = el('option', '', t(`editor.wpt.sym.${sym}`));
        opt.value = sym;
        symSelect.append(opt);
      }
      setSymDisplay(editingWpt?.icon || 'pin');
      symSelect.disabled = !hasActiveForm;
      topRow.append(nameField, symSelect);

      const noteBox = el('div', 'editor-field editor-wpt-note-box');
      noteBox.hidden = !wptNoteOpen;
      const descField = /** @type {HTMLInputElement} */ (el('input'));
      descField.type = 'text';
      descField.placeholder = t('editor.wpt.desc');
      descField.setAttribute('aria-label', t('editor.wpt.desc'));
      descField.value = editingWpt?.description || '';
      descField.disabled = !hasActiveForm;
      descInput = descField;
      noteBox.append(descField);

      const actions = el('div', 'editor-drawer-actions editor-wpt-actions');
      const noteToggle = el('button', `editor-wpt-note-toggle${wptNoteOpen ? ' is-active' : ''}`);
      noteToggle.type = 'button';
      noteToggle.setAttribute('aria-expanded', String(wptNoteOpen));
      noteToggle.append(iconElement('edit', { size: 12 }), el('span', null, t('editor.wpt.noteToggle')));
      const noteDot = el('span', 'editor-wpt-note-dot');
      noteDot.hidden = !(editingWpt?.description && editingWpt.description.trim());
      noteToggle.append(noteDot);
      noteToggle.addEventListener('click', () => {
        const nextOpen = !state.getWptNoteOpen();
        state.setWptNoteOpen(nextOpen);
        noteBox.hidden = !nextOpen;
        noteToggle.classList.toggle('is-active', nextOpen);
        noteToggle.setAttribute('aria-expanded', String(nextOpen));
        if (nextOpen && !descField.disabled) descField.focus();
      });
      actions.append(noteToggle);
      const photoChip = el('button', 'editor-wpt-photo-chip');
      photoChip.type = 'button';
      photoChip.hidden = true;
      /** @type {any} */
      let photoChipWpt = null;
      photoChip.addEventListener('click', (event) => {
        event.stopPropagation();
        if (photoChipWpt) onOpenWaypointPhotos(photoChipWpt, 0, photoChip);
      });
      renderPhotoChip = (wpt) => {
        photoChipWpt = wpt || null;
        photoChip.replaceChildren();
        const urls = wpt ? getWaypointPhotos(wpt) : [];
        if (!urls || urls.length === 0) {
          photoChip.hidden = true;
          return;
        }
        photoChip.hidden = false;
        const tip = t('photo.openSingle');
        photoChip.title = tip;
        photoChip.setAttribute('aria-label', `${tip} (${urls.length})`);
        const img = el('img');
        img.src = urls[0];
        img.alt = '';
        img.loading = 'lazy';
        img.decoding = 'async';
        img.referrerPolicy = 'no-referrer';
        const labelText = urls.length > 1
          ? t('editor.wpt.photosCount', { count: urls.length })
          : t('editor.wpt.photo');
        const label = el('span', 'editor-wpt-photo-count', labelText);
        photoChip.append(img, label);
      };
      renderPhotoChip(editingWpt);
      actions.append(photoChip);
      const spacer = el('span', 'editor-wpt-spacer');
      actions.append(spacer);

      /** @type {HTMLButtonElement | null} */
      let updateWptBtn = null;
      syncWptDirty = () => {
        noteDot.hidden = !descField.value.trim();
        if (!updateWptBtn) return;
        const activeIdx = state.getSelectedWptIndex();
        const target = store.getCurrent()?.waypoints?.[activeIdx];
        if (!target) {
          updateWptBtn.disabled = true;
          return;
        }
        const origName = (target.name || '').trim();
        const origDesc = (target.description || '').trim();
        const origSym = WAYPOINT_SYMS.includes(target.icon) ? target.icon : 'pin';
        const changed = nameField.value.trim() !== origName
          || descField.value.trim() !== origDesc
          || (symDirty && symSelect.value !== origSym);
        updateWptBtn.disabled = !changed;
      };
      nameField.addEventListener('input', syncWptDirty);
      descField.addEventListener('input', syncWptDirty);
      symSelect.addEventListener('change', syncWptDirty);

      if (editingWpt) {
        const delBtn = makeBtn('editor-btn editor-wpt-del-btn', 'clear', null, () => {
          const activeIdx = state.getSelectedWptIndex();
          const next = deleteWaypoint(store.getCurrent(), activeIdx);
          state.setSelectedWptIndex(-1);
          overlay.setSelectedWaypoint(-1);
          store.apply('delete-waypoint', next);
          notifyToast(t('toast.editorWaypointDeleted'), 5000, 'info', {
            actionLabel: t('toast.undo'),
            onAction: () => store.undo(),
          });
        });
        delBtn.title = t('editor.wpt.delete');
        delBtn.setAttribute('aria-label', t('editor.wpt.delete'));
        updateWptBtn = makeBtn('editor-btn editor-btn-primary', null, t('editor.wpt.update'), () => {
          const activeIdx = state.getSelectedWptIndex();
          const existingWpt = store.getCurrent()?.waypoints?.[activeIdx];
          const nextIcon = (!symDirty && existingWpt?.icon && !WAYPOINT_SYMS.includes(existingWpt.icon))
            ? existingWpt.icon
            : symSelect.value;
          const next = updateWaypoint(store.getCurrent(), activeIdx, {
            name: (nameInput?.value || '').trim(),
            icon: nextIcon,
            description: (descInput?.value || '').trim(),
          });
          store.apply('update-waypoint', next);
        });
        syncWptDirty();
        actions.append(delBtn, updateWptBtn);
      } else if (pendingWptCoords) {
        actions.append(makeBtn('editor-btn', null, t('editor.cancel'), () => {
          state.setPendingWptCoords(null);
          renderDrawer();
        }));
        actions.append(makeBtn('editor-btn editor-btn-success', null, t('editor.wpt.add'), () => {
          const latestPending = state.getPendingWptCoords();
          if (!latestPending) return;
          const next = addWaypoint(store.getCurrent(), {
            lat: latestPending.lat,
            lon: latestPending.lon,
            ele: latestPending.ele,
            name: (nameInput?.value || '').trim() || t('editor.wpt.defaultName', { index: wpts.length + 1 }),
            icon: symSelect.value,
            description: (descInput?.value || '').trim(),
          });
          state.setPendingWptCoords(null);
          const addedIndex = next.waypoints.length - 1;
          state.setSelectedWptIndex(addedIndex);
          overlay.setSelectedWaypoint(addedIndex);
          store.apply('add-waypoint', next);
        }));
      } else {
        const placeholderAdd = makeBtn('editor-btn editor-btn-primary', null, t('editor.wpt.add'), () => {});
        placeholderAdd.disabled = true;
        actions.append(placeholderAdd);
      }
      form.append(topRow, noteBox, actions);
      drawerBody.append(form);
    }

    if (listChunkFrame) {
      cancelAnimationFrame(listChunkFrame);
      listChunkFrame = 0;
    }
    if (!mobileDetailView && wpts.length > 0) {
      const list = el('div', 'editor-wpt-list');
      /** @type {HTMLElement | null} */
      let selectedRow = null;
      const ordered = getOrderedWaypoints(current);
      const buildRow = ({ wpt, index: idx }, displayIdx) => {
        const isSelected = idx === selectedWptIndex;
        const photoCount = Array.isArray(wpt.images) ? wpt.images.length : 0;
        const hasNote = Boolean(wpt.description && wpt.description.trim());
        const isCustom = !isDefaultWaypointName(wpt.name);
        const kindClass = photoCount > 0
          ? 'is-wpt-photo'
          : hasNote
            ? 'is-wpt-note'
            : isCustom
              ? 'is-wpt-custom'
              : 'is-wpt-default';
        const row = el('div', `editor-list-row ${kindClass}${isSelected ? ' is-selected' : ''}`);
        const left = el('span', 'editor-wpt-row-left');
        const indexEl = el('span', 'editor-list-row-index', String(displayIdx + 1));
        const label = el('span', 'editor-list-row-main', wpt.name || t('editor.wpt.defaultName', { index: displayIdx + 1 }));
        left.append(indexEl, label);
        row.addEventListener('click', () => {
          const hadPending = Boolean(state.getPendingWptCoords());
          state.setPendingWptCoords(null);
          state.setSelectedWptIndex(idx);
          overlay.setSelectedWaypoint(idx);
          overlay.focusWaypoint?.(idx);
          if (!isMobileHud && editingWpt && !hadPending && nameInput && descInput) {
            if (selectedRow && selectedRow !== row) selectedRow.classList.remove('is-selected');
            row.classList.add('is-selected');
            selectedRow = row;
            nameInput.value = wpt.name || '';
            setSymDisplay?.(wpt.icon || 'pin');
            descInput.value = wpt.description || '';
            renderPhotoChip?.(wpt);
            syncWptDirty?.();
          } else {
            renderDrawer({ preserveWptScroll: true });
          }
        });
        const right = el('span', 'editor-wpt-row-actions');
        if (photoCount > 0 || hasNote || isCustom) {
          const meta = el('span', 'editor-wpt-row-meta');
          if (photoCount > 0) {
            const photoTag = el('button', 'editor-wpt-meta-tag is-photo is-clickable');
            photoTag.type = 'button';
            photoTag.title = t('photo.openSingle');
            photoTag.setAttribute('aria-label', photoTag.title);
            photoTag.append(iconElement('photo-export', { size: 12 }), document.createTextNode(String(photoCount)));
            photoTag.addEventListener('click', (event) => {
              event.stopPropagation();
              onOpenWaypointPhotos(wpt, 0, photoTag);
            });
            meta.append(photoTag);
          }
          if (hasNote) {
            const noteTag = el('span', 'editor-wpt-meta-tag is-note');
            noteTag.append(iconElement('edit', { size: 12 }));
            meta.append(noteTag);
          }
          if (isCustom) {
            const customTag = el('span', 'editor-wpt-meta-tag is-custom');
            customTag.append(iconElement('text-title', { size: 12 }));
            meta.append(customTag);
          }
          right.append(meta);
        }
        right.append(makeBtn('editor-btn editor-btn-danger', 'close', null, (event) => {
          event?.stopPropagation?.();
          const curSel = state.getSelectedWptIndex();
          const next = deleteWaypoint(store.getCurrent(), idx);
          if (curSel === idx) state.setSelectedWptIndex(-1);
          else if (curSel > idx) state.setSelectedWptIndex(curSel - 1);
          overlay.setSelectedWaypoint(state.getSelectedWptIndex());
          store.apply('delete-waypoint', next);
          notifyToast(t('toast.editorWaypointDeleted'), 5000, 'info', {
            actionLabel: t('toast.undo'),
            onAction: () => store.undo(),
          });
        }));
        row.append(left, right);
        if (isSelected) selectedRow = row;
        return row;
      };

      const selectedDisplayIdx = ordered.findIndex((item) => item.index === selectedWptIndex);
      const initialLimit = Math.min(ordered.length, Math.max(30, selectedDisplayIdx >= 0 ? selectedDisplayIdx + 8 : 30));
      const initialFrag = document.createDocumentFragment();
      for (let i = 0; i < initialLimit; i += 1) {
        initialFrag.append(buildRow(ordered[i], i));
      }
      list.append(initialFrag);
      drawerBody.append(list);
      let pendingScrollTop = state.getWptScrollTop();
      if (pendingScrollTop > 0) {
        list.scrollTop = pendingScrollTop;
        if (list.scrollTop >= pendingScrollTop - 1) pendingScrollTop = 0;
      }
      if (selectedRow && state.consumeScrollWptIntoView()) {
        pendingScrollTop = 0;
        requestAnimationFrame(() => selectedRow?.scrollIntoView({ block: 'nearest' }));
      }

      if (initialLimit < ordered.length) {
        let cursor = initialLimit;
        const appendNextChunk = () => {
          listChunkFrame = 0;
          if (!list.isConnected) return;
          const end = Math.min(ordered.length, cursor + 45);
          const frag = document.createDocumentFragment();
          for (let i = cursor; i < end; i += 1) {
            frag.append(buildRow(ordered[i], i));
          }
          list.append(frag);
          if (pendingScrollTop > 0) {
            list.scrollTop = pendingScrollTop;
            if (list.scrollTop >= pendingScrollTop - 1) pendingScrollTop = 0;
          }
          cursor = end;
          if (cursor < ordered.length) {
            listChunkFrame = requestAnimationFrame(appendNextChunk);
          }
        };
        listChunkFrame = requestAnimationFrame(appendNextChunk);
      }
    }
  }

  return {
    renderCropDrawer,
    renderCleanDrawer,
    renderTopologyDrawer,
    renderDrawDrawer,
    commitDrawDraft,
    importExternalFile,
    renderTimeDrawer,
    renderWaypointDrawer,
    cancelDemFill,
  };
}
