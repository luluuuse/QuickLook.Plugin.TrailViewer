import { iconElement } from './icons.js';
import { ensureStylesheet } from './lazy-css.js';
import {
  formatDistance,
  formatDuration,
  formatElevation,
  formatSpeed,
} from './format.js';

const SUSPEND_CLASSES = ['is-editing', 'mobile-coord-picking', 'mobile-measuring', 'is-recap-open'];

/**
 * Isolated mobile touch web workbench shell (Option 2):
 * - Portrait: minimalist top capsule + draggable unified bottom sheet (peek / half / full)
 *   + 3 floating right-edge map buttons (Layers / 3D / GPS).
 * - Landscape: collapsible left side-drawer (316px) + unobstructed right map + 3 bottom-right map buttons.
 * - Zero impact on desktop QuickLook or desktop web (lazy-loaded only when mobile-hud activates).
 */
export function createMobileShell({
  el,
  t,
  map,
  getLiveState,
  getActiveProfile,
  getSplitController,
  getWaypointController,
  getToolboxController,
  getLayerSwitcher,
  onFitTrack,
  canShareTrack,
  onShareTrack,
  onLayoutChange,
}) {
  ensureStylesheet('css/mobile-shell.css');

  /** @typedef {'profile' | 'splits' | 'waypoints' | 'tools'} TabId */
  /** @typedef {'peek' | 'half' | 'full'} SnapState */

  let active = false;
  let suspended = false;
  let destroyed = false;
  /** @type {TabId} */
  let activeTab = 'profile';
  /** @type {SnapState} */
  let snap = 'half';
  let landscapeCollapsed = false;
  let currentHeightPx = 320;
  let lastLandscape = false;

  /** @type {Map<HTMLElement, { parent: Node, nextSibling: Node | null }>} */
  const originalAnchors = new Map();

  function rememberAnchor(node) {
    if (!node || originalAnchors.has(node) || !node.parentNode) return;
    originalAnchors.set(node, { parent: node.parentNode, nextSibling: node.nextSibling });
  }

  function restoreNode(node) {
    if (!node) return;
    const anchor = originalAnchors.get(node);
    if (!anchor) return;
    if (node.parentNode !== anchor.parent) {
      if (anchor.nextSibling && anchor.nextSibling.parentNode === anchor.parent) {
        anchor.parent.insertBefore(node, anchor.nextSibling);
      } else {
        anchor.parent.appendChild(node);
      }
    }
    node.classList.remove('mobile-shell-hosted');
  }

  function hostNode(node, container) {
    if (!node || !container) return;
    rememberAnchor(node);
    node.classList.add('mobile-shell-hosted');
    if (node.parentNode !== container) {
      container.appendChild(node);
    }
  }

  // --- Shell DOM ---
  const root = el('div', 'mobile-shell');
  root.id = 'mobile-shell';
  root.hidden = true;

  // Minimalist Top Capsule (Left: landscape reopen + track title pill; Right reserved for .web-local-open-control)
  const topbar = el('div', 'mobile-shell-topbar');
  const topLeft = el('div', 'mobile-shell-top-left');

  const reopenBtn = /** @type {HTMLButtonElement} */ (el('button', 'mobile-shell-reopen-btn'));
  reopenBtn.type = 'button';
  reopenBtn.hidden = true;
  reopenBtn.append(iconElement('list', { size: 16 }));
  reopenBtn.addEventListener('click', () => {
    landscapeCollapsed = false;
    applyGeometry();
    onLayoutChange?.();
  });

  const trackPill = /** @type {HTMLButtonElement} */ (el('button', 'mobile-shell-track-pill'));
  trackPill.type = 'button';
  trackPill.setAttribute('aria-expanded', 'false');
  const trackDot = el('span', 'mobile-shell-track-dot');
  const trackTitle = el('span', 'mobile-shell-track-title', '');
  const trackChevron = iconElement('chevron-down', { size: 12, className: 'mobile-shell-track-chevron' });
  trackPill.append(trackDot, trackTitle, trackChevron);
  trackPill.addEventListener('click', () => {
    const infoBox = document.getElementById('info');
    const infoPill = /** @type {HTMLButtonElement | null} */ (infoBox?.querySelector('.info-narrow-pill'));
    if (infoPill) {
      infoPill.click();
      syncInfoPopoverState();
    }
  });

  topLeft.append(reopenBtn, trackPill);
  topbar.append(topLeft);

  // Unified Sheet (Portrait Bottom Sheet <-> Landscape Left Collapsible Drawer)
  const sheet = el('section', 'mobile-shell-sheet');
  sheet.id = 'mobile-shell-sheet';
  sheet.setAttribute('aria-label', t('mobileShell.sheetLabel'));

  const handleArea = el('div', 'mobile-shell-handle');
  const dragBar = el('div', 'mobile-shell-drag-bar');
  const headRow = el('div', 'mobile-shell-head-row');

  const headlineStats = el('div', 'mobile-shell-headline');
  const headDist = el('span', 'mobile-shell-stat-primary', '');
  const headAscent = el('span', 'mobile-shell-stat-accent', '');
  const headDuration = el('span', 'mobile-shell-stat-muted', '');
  headlineStats.append(headDist, headAscent, headDuration);

  const headActions = el('div', 'mobile-shell-head-actions');

  const fitBtn = /** @type {HTMLButtonElement} */ (el('button', 'mobile-shell-quick-btn mobile-shell-fit-btn'));
  fitBtn.type = 'button';
  fitBtn.dataset.mobileAction = 'fit';
  fitBtn.append(iconElement('locate', { size: 14 }));
  fitBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    if (!isLandscape() && snap === 'full') {
      snap = 'half';
      applyGeometry();
    }
    onFitTrack?.();
  });

  const shareBtn = /** @type {HTMLButtonElement} */ (el('button', 'mobile-shell-quick-btn mobile-shell-share-btn'));
  shareBtn.type = 'button';
  shareBtn.dataset.mobileAction = 'share';
  const shareLabel = el('span', '', t('mobileShell.shareShort'));
  shareBtn.append(iconElement('share', { size: 12 }), shareLabel);
  shareBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    onShareTrack?.();
  });

  const landCloseBtn = /** @type {HTMLButtonElement} */ (el('button', 'mobile-shell-quick-btn mobile-shell-land-close'));
  landCloseBtn.type = 'button';
  landCloseBtn.dataset.mobileAction = 'collapse-drawer';
  landCloseBtn.append(iconElement('close', { size: 14 }));
  landCloseBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    landscapeCollapsed = true;
    applyGeometry();
    onLayoutChange?.();
  });

  headActions.append(fitBtn, shareBtn, landCloseBtn);
  headRow.append(headlineStats, headActions);
  handleArea.append(dragBar, headRow);

  // Unified 4-Tab Bar
  const tabBar = el('div', 'mobile-shell-tabs');
  tabBar.setAttribute('role', 'tablist');
  /** @type {Record<TabId, HTMLButtonElement>} */
  const tabButtons = /** @type {any} */ ({});
  /** @type {Record<TabId, HTMLElement>} */
  const panes = /** @type {any} */ ({});

  const tabDefs = /** @type {const} */ ([
    { id: 'profile', key: 'mobileShell.tabProfile' },
    { id: 'splits', key: 'mobileShell.tabSplits' },
    { id: 'waypoints', key: 'mobileShell.tabWaypoints' },
    { id: 'tools', key: 'mobileShell.tabTools' },
  ]);

  const bodyWrap = el('div', 'mobile-shell-body');

  for (const def of tabDefs) {
    const btn = /** @type {HTMLButtonElement} */ (el('button', 'mobile-shell-tab', t(def.key)));
    btn.type = 'button';
    btn.setAttribute('role', 'tab');
    btn.dataset.mobileTab = def.id;
    btn.addEventListener('click', () => {
      if (!isLandscape() && snap === 'peek') {
        snap = 'half';
      }
      setTab(def.id);
    });
    tabButtons[def.id] = btn;
    tabBar.append(btn);

    const pane = el('div', 'mobile-shell-pane');
    pane.dataset.mobilePane = def.id;
    pane.hidden = def.id !== activeTab;
    panes[def.id] = pane;
    bodyWrap.append(pane);
  }

  // Profile pane internals: hosted #profile slot + multi-track slot + compact 6-metric card
  const profileSlot = el('div', 'mobile-shell-slot mobile-shell-profile-slot');
  const trackSelectorSlot = el('div', 'mobile-shell-slot mobile-shell-tracks-slot');
  const metricsCard = el('div', 'mobile-shell-metrics');
  panes.profile.append(profileSlot, trackSelectorSlot, metricsCard);

  // Splits pane internals: hosted #splits slot
  const splitsSlot = el('div', 'mobile-shell-slot mobile-shell-splits-slot');
  panes.splits.append(splitsSlot);

  // Waypoints pane internals: map-pins toggle row + hosted .waypoint-overview slot
  const pinsRow = el('div', 'mobile-shell-pins-row');
  const pinsLabelWrap = el('div', 'mobile-shell-pins-label');
  const pinsLabelText = el('span', '', t('mobileShell.showMapPins'));
  pinsLabelWrap.append(iconElement('pin', { size: 14, className: 'mobile-shell-pins-icon' }), pinsLabelText);
  const pinsToggle = /** @type {HTMLButtonElement} */ (el('button', 'mobile-shell-switch'));
  pinsToggle.type = 'button';
  pinsToggle.dataset.mobileAction = 'toggle-pins';
  pinsToggle.setAttribute('role', 'switch');
  pinsToggle.setAttribute('aria-checked', 'true');
  const pinsKnob = el('span', 'mobile-shell-switch-knob');
  pinsToggle.append(pinsKnob);
  pinsToggle.addEventListener('click', () => {
    const wc = getWaypointController?.();
    if (!wc) return;
    wc.toggle?.();
    syncPinsSwitch();
  });
  pinsRow.append(pinsLabelWrap, pinsToggle);

  const waypointsSlot = el('div', 'mobile-shell-slot mobile-shell-waypoints-slot');
  // Auto-snap portrait sheet from full -> half when user picks a waypoint row so the map focus is visible
  waypointsSlot.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    if (target.closest('.waypoint-overview-item') && !isLandscape() && snap === 'full') {
      snap = 'half';
      applyGeometry();
    }
  });
  panes.waypoints.append(pinsRow, waypointsSlot);

  // Tools pane internals: hosted #toolbox-panel slot
  const toolsSlot = el('div', 'mobile-shell-slot mobile-shell-tools-slot');
  panes.tools.append(toolsSlot);

  sheet.append(handleArea, tabBar, bodyWrap);
  root.append(topbar, sheet);
  document.body.append(root);

  function isLandscape() {
    return document.body.classList.contains('mobile-landscape');
  }

  function isSuspendedByBody() {
    return SUSPEND_CLASSES.some((cls) => document.body.classList.contains(cls));
  }

  function readCssPx(varName, fallback = 0) {
    try {
      const val = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
      const parsed = parseFloat(val);
      return Number.isFinite(parsed) ? parsed : fallback;
    } catch {
      return fallback;
    }
  }

  function snapHeights() {
    const vh = Math.max(320, window.innerHeight || 740);
    const safeBottom = readCssPx('--safe-bottom', 0);
    const safeTop = readCssPx('--safe-top', 0);
    const peek = Math.round(108 + safeBottom);
    const half = Math.round(Math.max(276, Math.min(368, vh * 0.44)) + safeBottom * 0.35);
    const full = Math.round(Math.max(half + 90, vh - 68 - safeTop));
    return { peek, half, full, vh };
  }

  function syncPinsSwitch() {
    const wc = getWaypointController?.();
    const visible = Boolean(wc?.visible?.());
    pinsToggle.classList.toggle('is-on', visible);
    pinsToggle.setAttribute('aria-checked', String(visible));
    pinsToggle.setAttribute('aria-label', t('mobileShell.showMapPins'));
  }

  function syncInfoPopoverState() {
    const infoBox = document.getElementById('info');
    const expanded = Boolean(infoBox?.classList.contains('narrow-expanded'));
    trackPill.setAttribute('aria-expanded', String(expanded));
    trackPill.classList.toggle('is-open', expanded);
  }

  function syncTabAvailability() {
    const splitsEl = document.getElementById('splits');
    const hasSplits = Boolean(splitsEl && !splitsEl.hidden);
    tabButtons.splits.hidden = !hasSplits;

    const wc = getWaypointController?.();
    const wptCount = Number(wc?.count?.() || 0);
    const hasWaypoints = wptCount > 0 && Boolean(wc?.hasOverview?.());
    tabButtons.waypoints.hidden = !hasWaypoints;
    tabButtons.waypoints.textContent = wptCount > 0
      ? `${t('mobileShell.tabWaypoints')} ${wptCount}`
      : t('mobileShell.tabWaypoints');

    if ((activeTab === 'splits' && !hasSplits) || (activeTab === 'waypoints' && !hasWaypoints)) {
      activeTab = 'profile';
    }
    syncPinsSwitch();
  }

  function mountActiveHosts() {
    if (!active || suspended || destroyed) return;

    // Always host #profile inside profile pane and ensure it stays expanded inside the tab
    const profileEl = document.getElementById('profile');
    if (profileEl && !profileEl.hidden) {
      hostNode(profileEl, profileSlot);
      const prof = getActiveProfile?.();
      if (prof?.isCollapsed?.()) {
        prof.setCollapsed?.(false, { instant: true });
      }
    }

    // Host #track-selector when multi-track is active
    const trackSelEl = document.getElementById('track-selector');
    if (trackSelEl && !trackSelEl.hidden) {
      hostNode(trackSelEl, trackSelectorSlot);
    } else if (trackSelEl) {
      restoreNode(trackSelEl);
    }

    // Splits tab host
    const splitsEl = document.getElementById('splits');
    const sc = getSplitController?.();
    if (activeTab === 'splits' && splitsEl && !splitsEl.hidden) {
      hostNode(splitsEl, splitsSlot);
      if (sc && !sc.isOpen?.()) sc.open?.();
    } else if (splitsEl && splitsEl.parentNode === splitsSlot) {
      if (sc?.isOpen?.()) sc.close?.();
    }

    // Waypoints tab host
    const wc = getWaypointController?.();
    if (activeTab === 'waypoints' && wc?.hasOverview?.()) {
      if (!wc.overviewOpen?.()) wc.openOverview?.();
      const overviewEl = /** @type {HTMLElement | null} */ (document.querySelector('.waypoint-overview'));
      if (overviewEl) hostNode(overviewEl, waypointsSlot);
      syncPinsSwitch();
    } else if (wc?.overviewOpen?.()) {
      wc.closeOverview?.(false);
    }

    // Tools tab host
    const tc = getToolboxController?.();
    if (activeTab === 'tools' && tc) {
      if (!tc.isOpen?.()) tc.open?.();
      const panelEl = document.getElementById('toolbox-panel');
      if (panelEl) hostNode(panelEl, toolsSlot);
    } else if (tc?.isOpen?.() && !isSuspendedByBody()) {
      tc.close?.();
    }
  }

  function restoreAllHosts() {
    for (const node of Array.from(originalAnchors.keys())) {
      restoreNode(node);
    }
  }

  /** @param {TabId} nextTab */
  function setTab(nextTab) {
    syncTabAvailability();
    if (tabButtons[nextTab]?.hidden) nextTab = 'profile';
    activeTab = nextTab;

    for (const def of tabDefs) {
      const isCur = def.id === activeTab;
      tabButtons[def.id].classList.toggle('is-active', isCur);
      tabButtons[def.id].setAttribute('aria-selected', String(isCur));
      panes[def.id].hidden = !isCur;
    }

    // Close layer menu when switching tabs to keep canvas clean
    getLayerSwitcher?.()?.close?.();
    mountActiveHosts();
    applyGeometry();
    bodyWrap.scrollTop = 0;

    // Ensure profile chart recalculates width when returning to profile tab
    if (activeTab === 'profile') {
      requestAnimationFrame(() => {
        window.dispatchEvent(new Event('resize'));
      });
    }
    onLayoutChange?.();
  }

  /** @param {number | null} [dragHeightPx] */
  function applyGeometry(dragHeightPx = null) {
    const rootStyle = document.documentElement.style;
    if (!active || suspended || destroyed) {
      rootStyle.removeProperty('--mobile-sheet-height');
      rootStyle.removeProperty('--mobile-drawer-offset');
      document.body.classList.remove('mobile-shell-full', 'mobile-shell-land-collapsed');
      return;
    }

    const land = isLandscape();
    document.body.classList.toggle('mobile-shell-landscape', land);

    if (land) {
      const drawerW = Math.round(Math.min(324, Math.max(272, (window.innerWidth || 844) * 0.40)));
      sheet.style.height = '';
      sheet.style.width = `${drawerW}px`;
      sheet.dataset.snap = landscapeCollapsed ? 'collapsed' : 'drawer';
      document.body.classList.remove('mobile-shell-full');
      document.body.classList.toggle('mobile-shell-land-collapsed', landscapeCollapsed);
      reopenBtn.hidden = !landscapeCollapsed;
      trackPill.hidden = !landscapeCollapsed;
      rootStyle.setProperty('--mobile-sheet-height', '0px');
      rootStyle.setProperty('--mobile-drawer-offset', landscapeCollapsed ? '0px' : `${drawerW + 10}px`);
    } else {
      const { peek, half, full } = snapHeights();
      const targetH = dragHeightPx !== null
        ? Math.max(Math.min(peek - 16, 92), Math.min(full + 16, Math.round(dragHeightPx)))
        : (snap === 'peek' ? peek : (snap === 'full' ? full : half));
      currentHeightPx = targetH;
      sheet.style.width = '';
      sheet.style.height = `${targetH}px`;
      sheet.dataset.snap = snap;
      const isFull = dragHeightPx !== null ? targetH > (half + full) * 0.55 : snap === 'full';
      document.body.classList.toggle('mobile-shell-full', isFull);
      document.body.classList.remove('mobile-shell-land-collapsed');
      reopenBtn.hidden = true;
      trackPill.hidden = false;
      const clampedFloatH = Math.min(targetH, half + 64);
      rootStyle.setProperty('--mobile-sheet-height', `${clampedFloatH}px`);
      rootStyle.setProperty('--mobile-drawer-offset', '0px');
    }
  }

  function refreshMetrics() {
    const live = getLiveState?.();
    if (!live || !live.summary) return;
    const { gpx, summary, elevations, fileName } = live;

    // Top capsule title
    const title = (gpx?.name || fileName || '').trim();
    trackTitle.textContent = title || t('mobileShell.untitledTrack');
    trackPill.title = title;

    // Headline row
    headDist.textContent = summary.distanceMeters > 0 ? formatDistance(summary.distanceMeters) : '';
    headAscent.textContent = elevations && summary.elevation
      ? `+${formatElevation(elevations.ascent)}`
      : '';
    if (summary.durationSeconds !== null && summary.durationSeconds > 0) {
      const totalMin = Math.max(1, Math.round(summary.durationSeconds / 60));
      const days = Math.floor(totalMin / 1440);
      const hours = Math.floor((totalMin % 1440) / 60);
      const mins = totalMin % 60;
      headDuration.textContent = days > 0
        ? (hours > 0 ? `${days}d${hours}h` : `${days}d`)
        : (hours > 0 ? (mins > 0 ? `${hours}h${mins}m` : `${hours}h`) : `${mins}m`);
    } else {
      headDuration.textContent = '';
    }

    shareBtn.hidden = !canShareTrack?.();

    // Compact 6-metric grid inside Profile tab
    /** @type {Array<{ label: string, value: string, accent?: boolean }>} */
    const cells = [];
    if (elevations && summary.elevation) {
      cells.push({ label: t('info.ascent'), value: `+${formatElevation(elevations.ascent)}`, accent: true });
      cells.push({ label: t('info.descent'), value: `-${formatElevation(elevations.descent)}` });
      cells.push({ label: t('summary.peak'), value: formatElevation(elevations.max) });
    }
    if (summary.durationSeconds !== null && summary.durationSeconds > 0) {
      cells.push({ label: t('info.totalTime'), value: formatDuration(summary.durationSeconds) });
    }
    const speedSecs = summary.movingDurationSeconds || summary.durationSeconds;
    const speedDist = summary.movingDurationSeconds && summary.movingDistanceMeters > 0
      ? summary.movingDistanceMeters
      : summary.distanceMeters;
    if (speedSecs > 0 && speedDist > 0) {
      cells.push({
        label: t(summary.movingDurationSeconds ? 'info.movingSpeed' : 'info.speed'),
        value: formatSpeed(speedDist / speedSecs),
      });
    }
    if (elevations && summary.elevation) {
      cells.push({ label: t('mobileShell.minEle'), value: formatElevation(elevations.min) });
    }

    metricsCard.replaceChildren();
    metricsCard.hidden = cells.length === 0;
    for (const item of cells.slice(0, 6)) {
      const cell = el('div', 'mobile-shell-metric-cell');
      const k = el('span', 'mobile-shell-metric-label', item.label);
      const v = el('strong', item.accent ? 'mobile-shell-metric-value is-accent' : 'mobile-shell-metric-value', item.value);
      cell.append(k, v);
      metricsCard.append(cell);
    }

    syncTabAvailability();
  }

  function relabel() {
    sheet.setAttribute('aria-label', t('mobileShell.sheetLabel'));
    reopenBtn.title = t('mobileShell.openDrawer');
    reopenBtn.setAttribute('aria-label', t('mobileShell.openDrawer'));
    fitBtn.title = t('locate.title');
    fitBtn.setAttribute('aria-label', t('locate.title'));
    shareBtn.title = t('mobile.shareTrack');
    shareBtn.setAttribute('aria-label', t('mobile.shareTrack'));
    shareLabel.textContent = t('mobileShell.shareShort');
    landCloseBtn.title = t('mobileShell.collapseDrawer');
    landCloseBtn.setAttribute('aria-label', t('mobileShell.collapseDrawer'));
    pinsLabelText.textContent = t('mobileShell.showMapPins');
    for (const def of tabDefs) {
      tabButtons[def.id].textContent = t(def.key);
    }
    refreshMetrics();
  }

  // --- Portrait Drag Gesture on Handle ---
  /** @type {{ pointerId: number, startY: number, startH: number, lastY: number, lastTime: number, velocity: number, moved: boolean } | null} */
  let dragState = null;

  handleArea.addEventListener('pointerdown', (event) => {
    if (!active || suspended || isLandscape()) return;
    if (event.target instanceof Element && event.target.closest('button')) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    dragState = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startH: sheet.getBoundingClientRect().height || currentHeightPx,
      lastY: event.clientY,
      lastTime: performance.now(),
      velocity: 0,
      moved: false,
    };
    sheet.classList.add('is-dragging');
    document.body.classList.add('mobile-shell-dragging');
    try { handleArea.setPointerCapture(event.pointerId); } catch { /* ignore */ }
  });

  handleArea.addEventListener('pointermove', (event) => {
    if (!dragState || event.pointerId !== dragState.pointerId) return;
    const now = performance.now();
    const dt = Math.max(1, now - dragState.lastTime);
    const dyTotal = dragState.startY - event.clientY;
    if (Math.abs(dyTotal) >= 5) dragState.moved = true;
    dragState.velocity = (dragState.lastY - event.clientY) / dt; // positive = dragging up
    dragState.lastY = event.clientY;
    dragState.lastTime = now;
    if (!dragState.moved) return;
    event.preventDefault();
    applyGeometry(dragState.startH + dyTotal);
  });

  const finishDrag = (event) => {
    if (!dragState || event.pointerId !== dragState.pointerId) return;
    const finished = dragState;
    dragState = null;
    sheet.classList.remove('is-dragging');
    document.body.classList.remove('mobile-shell-dragging');
    try { handleArea.releasePointerCapture(event.pointerId); } catch { /* ignore */ }

    if (!finished.moved) {
      // Tap on handle cycles peek <-> half (or full -> half)
      snap = snap === 'peek' ? 'half' : (snap === 'full' ? 'half' : 'peek');
      applyGeometry();
      onLayoutChange?.();
      return;
    }

    const { peek, half, full } = snapHeights();
    const h = sheet.getBoundingClientRect().height || currentHeightPx;
    if (finished.velocity > 0.45) {
      snap = h < half ? 'half' : 'full';
    } else if (finished.velocity < -0.45) {
      snap = h > half ? 'half' : 'peek';
    } else {
      const distPeek = Math.abs(h - peek);
      const distHalf = Math.abs(h - half);
      const distFull = Math.abs(h - full);
      snap = distPeek <= distHalf && distPeek <= distFull
        ? 'peek'
        : (distFull < distHalf ? 'full' : 'half');
    }
    applyGeometry();
    onLayoutChange?.();
  };
  handleArea.addEventListener('pointerup', finishDrag);
  handleArea.addEventListener('pointercancel', finishDrag);

  // Tapping map while sheet is in full state gracefully returns sheet to half, and closes #info popover
  const onMapClick = () => {
    if (!active || suspended) return;
    const infoBox = document.getElementById('info');
    if (infoBox?.classList.contains('narrow-expanded')) {
      const infoPill = /** @type {HTMLButtonElement | null} */ (infoBox.querySelector('.info-narrow-pill'));
      infoPill?.click();
      syncInfoPopoverState();
    }
    if (!isLandscape() && snap === 'full') {
      snap = 'half';
      applyGeometry();
      onLayoutChange?.();
    }
  };
  map?.on?.('click', onMapClick);

  function sync() {
    if (destroyed) return;
    const wantActive = document.body.classList.contains('mobile-hud');
    const wantSuspended = wantActive && isSuspendedByBody();
    const land = isLandscape();

    if (wantActive !== active) {
      active = wantActive;
      if (!active) {
        document.body.classList.remove('mobile-shell-active', 'mobile-shell-animated', 'mobile-shell-suspended', 'mobile-shell-landscape', 'mobile-shell-full', 'mobile-shell-land-collapsed');
        root.hidden = true;
        restoreAllHosts();
        applyGeometry();
        return;
      }
      lastLandscape = land;
      if (land) landscapeCollapsed = false;
      applyGeometry();
      document.body.classList.add('mobile-shell-active');
    }

    if (!active) return;

    if (wantSuspended !== suspended) {
      suspended = wantSuspended;
      document.body.classList.toggle('mobile-shell-suspended', suspended);
      if (suspended) {
        root.hidden = true;
        restoreAllHosts();
        applyGeometry();
        return;
      }
      root.hidden = false;
      setTab(activeTab);
      refreshMetrics();
      return;
    }

    if (suspended) {
      root.hidden = true;
      return;
    }

    if (land !== lastLandscape) {
      lastLandscape = land;
      if (land) landscapeCollapsed = false;
    }

    root.hidden = false;
    refreshMetrics();
    mountActiveHosts();
    applyGeometry();
    syncInfoPopoverState();
  }

  // Observe body class mutations for editing / coord-picking / measuring / recap / landscape transitions
  const bodyObserver = new MutationObserver(() => {
    if (destroyed) return;
    const wantSuspended = active && isSuspendedByBody();
    if (wantSuspended !== suspended || isLandscape() !== lastLandscape) {
      sync();
    }
  });
  bodyObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });

  // Observe #info class mutations to keep top track pill aria-expanded synced
  const infoEl = document.getElementById('info');
  const infoObserver = infoEl
    ? new MutationObserver(() => syncInfoPopoverState())
    : null;
  if (infoEl) infoObserver?.observe(infoEl, { attributes: true, attributeFilter: ['class'] });

  const onResize = () => {
    if (!active || suspended || destroyed) return;
    applyGeometry();
  };
  window.addEventListener('resize', onResize, { passive: true });

  relabel();
  sync();
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (!destroyed && active) document.body.classList.add('mobile-shell-animated');
    });
  });

  return {
    sync,
    relabel,
    refreshMetrics,
    setTab,
    /** @param {SnapState} nextSnap */
    setSnap(nextSnap) {
      if (!['peek', 'half', 'full'].includes(nextSnap)) return;
      snap = nextSnap;
      applyGeometry();
      onLayoutChange?.();
    },
    getSnap: () => snap,
    getTab: () => activeTab,
    isActive: () => active && !suspended,
    handleBack() {
      if (!active || suspended) return false;
      const infoBox = document.getElementById('info');
      if (infoBox?.classList.contains('narrow-expanded')) {
        const infoPill = /** @type {HTMLButtonElement | null} */ (infoBox.querySelector('.info-narrow-pill'));
        infoPill?.click();
        syncInfoPopoverState();
        return true;
      }
      if (!isLandscape() && snap === 'full') {
        snap = 'half';
        applyGeometry();
        onLayoutChange?.();
        return true;
      }
      if (activeTab !== 'profile') {
        setTab('profile');
        return true;
      }
      if (isLandscape() && !landscapeCollapsed) {
        landscapeCollapsed = true;
        applyGeometry();
        onLayoutChange?.();
        return true;
      }
      return false;
    },
    destroy() {
      destroyed = true;
      bodyObserver.disconnect();
      infoObserver?.disconnect();
      window.removeEventListener('resize', onResize);
      map?.off?.('click', onMapClick);
      restoreAllHosts();
      root.remove();
      document.body.classList.remove(
        'mobile-shell-active',
        'mobile-shell-animated',
        'mobile-shell-suspended',
        'mobile-shell-landscape',
        'mobile-shell-full',
        'mobile-shell-land-collapsed',
        'mobile-shell-dragging',
      );
      document.documentElement.style.removeProperty('--mobile-sheet-height');
      document.documentElement.style.removeProperty('--mobile-drawer-offset');
    },
  };
}
