// Multi-track comparison overlay, floating banner, streaming import, and Annual Trail Recap entry coordinator.
import { createRouteModel } from './route-model.js';
import { iconElement, iconMarkup } from './icons.js';
import { summarize } from './track-summary.js';
import { readStored, writeStored } from './storage.js';
import { configureTrackFileInput, partitionTrackFiles } from './mobile-compat.js';

const COMPARISON_PALETTE = Object.freeze([
  '#f59e0b', '#14b8a6', '#ec4899', '#a855f7', '#eab308', '#38bdf8',
]);
const RECAP_MIN_OVERLAY_TRACKS = 2;
const RECAP_PROMO_DISMISSED_KEY = 'trailviewer.recap.promoDismissed.v1';

/** @param {string} base64 */
function decodeBase64Bytes(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function yieldToFrame() {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve(undefined));
    else setTimeout(() => resolve(undefined), 0);
  });
}

function getSeasonalRecapInfo(now = new Date()) {
  const month = now.getMonth();
  const year = now.getFullYear();
  if (month === 11) return { active: true, year };
  if (month === 0) return { active: true, year: year - 1 };
  return { active: false, year };
}

/** @param {number} year */
function isSeasonalRecapDismissed(year) {
  try {
    return readStored(RECAP_PROMO_DISMISSED_KEY) === String(year);
  } catch {
    return false;
  }
}

/** @param {number} year */
function dismissSeasonalRecap(year) {
  try {
    writeStored(RECAP_PROMO_DISMISSED_KEY, String(year));
  } catch {
    // Ignore storage error
  }
}

/**
 * @param {{
 *   el: (tag: string, className?: string | null, text?: string) => any,
 *   t: (key: string, values?: any) => string,
 *   isChinese: () => boolean,
 *   ensureI18nDomain: (domain: string) => Promise<void>,
 *   formatDistance: (meters: number) => string,
 *   formatElevation: (meters: number) => string,
 *   showToast: (msg: string, ms?: number, kind?: string, opts?: any) => void,
 *   post: (message: string) => void,
 *   hostBridge: any,
 *   parseTrackBytes: (bytes: Uint8Array) => Promise<any>,
 *   formatTrackParseError: (err: any) => string,
 *   profileController: any,
 *   getTheme: () => string,
 *   getFileName: () => string,
 *   getLiveState: () => any,
 *   getEditedGpx: () => any,
 *   getActiveTrackLayer: () => any,
 *   getToolboxController: () => any,
 *   getTrackViewController: () => any,
 *   getTrackColorControl: () => any,
 *   getActive3D: () => any,
 *   getEditorStore: () => any,
 *   renderInfo: any,
 *   syncPreferences: () => void,
 *   onRecapClosed?: (() => void) | null,
 * }} deps
 */
export function createCompareSession(deps) {
  const {
    el,
    t,
    isChinese,
    ensureI18nDomain,
    formatDistance,
    formatElevation,
    showToast,
    post,
    hostBridge,
    parseTrackBytes,
    formatTrackParseError,
    profileController,
    getTheme,
    getFileName,
    getLiveState,
    getEditedGpx,
    getActiveTrackLayer,
    getToolboxController,
    getTrackViewController,
    getTrackColorControl,
    getActive3D,
    getEditorStore,
    renderInfo,
    syncPreferences,
    onRecapClosed,
  } = deps;

  /** @type {any[]} */
  let comparisonTracks = [];
  let compareSequence = 0;
  /** @type {HTMLElement | null} */
  let compareBanner = null;
  let compareBannerExpanded = false;
  /** @type {{ isRecapStudioOpen: () => boolean, handleRecapEscape: () => boolean, refreshRecapStudio?: (opts?: { zh?: boolean }) => void } | null} */
  let recapModuleRef = null;
  /** @type {{ relabel: () => void, refreshVisibility: () => void } | null} */
  let seasonalRecapCtrl = null;
  let recapOpening = false;

  function nextComparisonColor() {
    const used = new Set(comparisonTracks.map((item) => item.color));
    for (const color of COMPARISON_PALETTE) {
      if (!used.has(color)) return color;
    }
    return COMPARISON_PALETTE[comparisonTracks.length % COMPARISON_PALETTE.length];
  }

  function comparisonRefEntries() {
    if (comparisonTracks.length === 0) return [];
    const entries = [];
    const maxPts = comparisonTracks.length >= 8
      ? Math.max(120, Math.min(400, Math.floor(18000 / comparisonTracks.length)))
      : 1200;
    const simplifySeg = (pts) => {
      if (!Array.isArray(pts) || pts.length <= maxPts) return pts;
      const step = (pts.length - 1) / (maxPts - 1);
      const out = new Array(maxPts);
      for (let i = 0; i < maxPts - 1; i += 1) {
        out[i] = pts[Math.round(i * step)];
      }
      out[maxPts - 1] = pts[pts.length - 1];
      return out;
    };
    for (const item of comparisonTracks) {
      for (const trk of item.parsed?.tracks || []) {
        if (trk?.segments?.length) {
          entries.push({
            track: { ...trk, segments: trk.segments.map(simplifySeg) },
            color: item.color,
          });
        }
      }
      for (const route of item.parsed?.routes || []) {
        if (route?.points?.length >= 2) {
          entries.push({ track: { name: route.name, segments: [simplifySeg(route.points)] }, color: item.color });
        }
      }
    }
    return entries;
  }

  function formatSignedDistanceDelta(deltaMeters) {
    const safe = Number.isFinite(deltaMeters) ? deltaMeters : 0;
    const sign = safe >= 0 ? '+' : '-';
    return `${sign}${formatDistance(Math.abs(safe))}`;
  }

  function formatSignedElevationDelta(deltaMeters) {
    const safe = Number.isFinite(deltaMeters) ? deltaMeters : 0;
    const sign = safe >= 0 ? '+' : '-';
    return `${sign}${formatElevation(Math.abs(safe))}`;
  }

  function comparisonMetricsText(item) {
    const liveState = getLiveState();
    const mainDist = Number(liveState?.summary?.distanceMeters) || 0;
    const refDist = Number(item.summary?.distanceMeters) || 0;
    const parts = [
      t('compare.distanceDelta', { delta: formatSignedDistanceDelta(mainDist - refDist) }),
    ];
    const mainAsc = liveState?.elevations?.ascent;
    const refAsc = item.ascent;
    if (Number.isFinite(mainAsc) && Number.isFinite(refAsc)) {
      parts.push(t('compare.ascentDelta', { delta: formatSignedElevationDelta(mainAsc - refAsc) }));
    }
    return parts.join(' · ');
  }

  function formatCompareError(rawDetail) {
    const text = typeof rawDetail === 'string' ? rawDetail.trim() : '';
    if (!text) return t('compare.err.unknown');
    const largeMatch = /^code:file_too_large:(\d+)$/.exec(text);
    if (largeMatch) return t('compare.err.fileTooLarge', { limitMb: Number(largeMatch[1]) });
    if (text === 'code:unsupported_format') return t('compare.err.unsupportedFormat');
    if (text === 'code:file_not_found') return t('compare.err.fileNotFound');
    if (text === 'code:kmz_no_kml') return t('compare.err.kmzNoKml');
    if (text === 'code:no_supported_files' || text === 'no supported track files selected' || text === 'no valid track files') {
      return t('compare.err.noSupportedFiles');
    }
    if (text === 'code:read_failed') return t('compare.err.readFailed');
    if (text === 'selected compare tracks exceed size limit' || text === 'track file exceeds size limit') {
      return t('compare.err.sizeLimit');
    }
    if (text === 'import timed out') return t('compare.err.timedOut');
    if (text === 'decode failed') return t('compare.err.decodeFailed');
    if (text === 'unknown error') return t('compare.err.unknown');
    return text;
  }

  function layoutCompareBanner() {
    const banner = compareBanner;
    if (!banner || banner.hidden) return;
    const vw = window.innerWidth;
    if (!vw) return;
    const infoEl = document.getElementById('info');
    const leftBar = document.querySelector('.leaflet-top.leaflet-left');
    const rightBar = document.querySelector('.leaflet-top.leaflet-right');
    const infoRect = infoEl && !infoEl.hidden ? infoEl.getBoundingClientRect() : null;

    let leftMaxRight = 0;
    let leftTopRowBottom = 44;
    if (infoRect && infoRect.width > 0 && infoRect.height > 0 && infoRect.top < 56) {
      leftMaxRight = Math.max(leftMaxRight, infoRect.right);
      if (infoRect.height <= 56) leftTopRowBottom = Math.max(leftTopRowBottom, infoRect.bottom);
    }
    if (leftBar) {
      for (const child of leftBar.children) {
        const r = child.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        if (r.top < 56) {
          leftMaxRight = Math.max(leftMaxRight, r.right);
        }
      }
    }

    let rightMinLeft = vw - 12;
    let rightMaxBottom = 46;
    if (rightBar) {
      for (const child of rightBar.children) {
        const r = child.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        if (r.top < 56) {
          if (r.left < rightMinLeft) rightMinLeft = r.left;
          if (r.bottom > rightMaxBottom) rightMaxBottom = r.bottom;
        }
      }
    }

    const leftEdge = leftMaxRight > 0 ? leftMaxRight + 10 : 12;
    const rightEdge = rightMinLeft - 10;
    const gapWidth = Math.max(0, rightEdge - leftEdge);

    const placeWithinRange = (width, minLeft, maxRight) => {
      const clampedCenter = Math.max(minLeft + width / 2, Math.min(maxRight - width / 2, vw / 2));
      if (Math.abs(clampedCenter - vw / 2) < 1) {
        banner.style.removeProperty('--compare-left');
      } else {
        banner.style.setProperty('--compare-left', `${Math.round(clampedCenter)}px`);
      }
    };

    banner.classList.remove('is-compact', 'is-stacked');
    banner.style.removeProperty('--compare-left');
    banner.style.removeProperty('--compare-max-width');
    banner.style.removeProperty('--compare-stacked-top');

    if (document.body?.classList.contains('mobile-hud')) {
      banner.classList.add('is-stacked');
      return;
    }

    const fullWidth = banner.getBoundingClientRect().width;
    if (fullWidth <= gapWidth) {
      placeWithinRange(fullWidth, leftEdge, rightEdge);
      return;
    }

    // Keep expanded list pinned on the top row by capping list width to the available gap
    // so expanding/collapsing never causes a vertical jump.
    if (compareBannerExpanded && gapWidth >= 240) {
      banner.style.setProperty('--compare-max-width', `${Math.min(560, Math.floor(gapWidth))}px`);
      const headEl = banner.querySelector('.compare-banner-head');
      const cappedWidth = banner.getBoundingClientRect().width;
      const headFits = !headEl || headEl.scrollWidth <= headEl.clientWidth + 2;
      if (headFits && cappedWidth <= gapWidth + 1) {
        placeWithinRange(cappedWidth, leftEdge, rightEdge);
        return;
      }
      banner.style.removeProperty('--compare-max-width');
    }

    // Stage 2: collapse to minimal pill on the top row when space is tight.
    if (!compareBannerExpanded) {
      banner.classList.add('is-compact');
      const compactWidth = banner.getBoundingClientRect().width;
      if (compactWidth <= gapWidth) {
        placeWithinRange(compactWidth, leftEdge, rightEdge);
        return;
      }
      banner.classList.remove('is-compact');
    }

    // Stage 3: even minimal pill collides with left/right chrome -> drop cleanly below top controls.
    const topRowBottom = Math.max(rightMaxBottom, leftTopRowBottom);
    banner.style.setProperty('--compare-stacked-top', `${Math.round(topRowBottom + 8)}px`);
    banner.classList.add('is-stacked');

    if (infoRect && infoRect.height > 56 && leftMaxRight > 0) {
      const stackedLeftEdge = leftMaxRight + 10;
      const stackedMaxRight = vw - 12;
      const stackedAvail = Math.max(0, stackedMaxRight - stackedLeftEdge);
      if (stackedAvail >= 280) {
        banner.style.setProperty('--compare-max-width', `${Math.min(560, Math.floor(stackedAvail))}px`);
        const stackedWidth = banner.getBoundingClientRect().width;
        placeWithinRange(stackedWidth, stackedLeftEdge, stackedMaxRight);
      } else {
        banner.style.setProperty('--compare-stacked-top', `${Math.round(Math.max(topRowBottom, infoRect.bottom) + 8)}px`);
      }
    }
  }

  function renderCompareBanner() {
    let banner = compareBanner;
    if (!banner) {
      banner = /** @type {HTMLElement} */ (el('div', 'compare-banner'));
      banner.hidden = true;
      document.body.append(banner);
      compareBanner = banner;
    }
    if (comparisonTracks.length === 0) {
      banner.hidden = true;
      banner.replaceChildren();
      compareBannerExpanded = false;
      return;
    }

    if (comparisonTracks.length === 1) {
      const item = comparisonTracks[0];
      const metrics = comparisonMetricsText(item);
      const head = el('div', 'compare-banner-head');
      const swatch = el('span', 'compare-banner-swatch');
      swatch.style.setProperty('--compare-color', item.color);
      swatch.setAttribute('aria-hidden', 'true');
      const nameEl = el('span', 'compare-banner-name', t('compare.label', { name: item.name }));
      nameEl.title = metrics ? `${item.name} · ${metrics}` : item.name;
      const metricsEl = el('span', 'compare-banner-metrics', metrics);
      const clearBtn = el('button', 'compare-banner-clear');
      clearBtn.type = 'button';
      clearBtn.append(iconElement('close', { size: 12 }));
      clearBtn.title = t('compare.clear');
      clearBtn.setAttribute('aria-label', t('compare.clear'));
      clearBtn.addEventListener('click', () => clearComparisonTrack());
      head.append(swatch, nameEl, metricsEl, clearBtn);
      banner.replaceChildren(head);
      banner.hidden = false;
      layoutCompareBanner();
      return;
    }

    const head = el('div', 'compare-banner-head');
    const swatches = el('span', 'compare-banner-swatches');
    swatches.setAttribute('aria-hidden', 'true');
    for (const item of comparisonTracks.slice(0, 5)) {
      const dot = el('span', 'compare-banner-dot');
      dot.style.setProperty('--compare-color', item.color);
      swatches.append(dot);
    }
    const fullLabel = t('compare.multiLabel', { count: comparisonTracks.length });
    const titleEl = el('span', 'compare-banner-name', fullLabel);
    titleEl.title = fullLabel;
    const compactCountEl = el('span', 'compare-banner-count', String(comparisonTracks.length));
    compactCountEl.title = fullLabel;
    const sep = el('span', 'compare-banner-sep');
    sep.setAttribute('aria-hidden', 'true');
    const toggleBtn = el('button', 'compare-banner-toggle');
    toggleBtn.type = 'button';
    toggleBtn.setAttribute('aria-expanded', String(compareBannerExpanded));
    toggleBtn.title = t(compareBannerExpanded ? 'compare.collapse' : 'compare.expand');
    toggleBtn.innerHTML = `<span class="compare-banner-toggle-label">${t(compareBannerExpanded ? 'compare.collapse' : 'compare.expand')}</span>`
      + `<span class="compare-banner-caret" aria-hidden="true">${iconMarkup(compareBannerExpanded ? 'chevron-up' : 'chevron-down', { size: 12 })}</span>`;
    toggleBtn.addEventListener('click', () => {
      compareBannerExpanded = !compareBannerExpanded;
      renderCompareBanner();
    });
    const clearAllBtn = el('button', 'compare-banner-clear');
    clearAllBtn.type = 'button';
    clearAllBtn.append(iconElement('close', { size: 12 }));
    clearAllBtn.title = t('compare.clearAll');
    clearAllBtn.setAttribute('aria-label', t('compare.clearAll'));
    clearAllBtn.addEventListener('click', () => clearComparisonTrack());
    head.append(swatches, titleEl, compactCountEl, sep);
    if (comparisonTracks.length >= RECAP_MIN_OVERLAY_TRACKS) {
      const recapBtn = el('button', 'compare-banner-recap', t('recap.entry'));
      recapBtn.type = 'button';
      recapBtn.title = t('recap.entryTitle');
      recapBtn.setAttribute('aria-label', t('recap.entryTitle'));
      recapBtn.addEventListener('click', () => { void openAnnualRecap(); });
      head.append(recapBtn);
    }
    head.append(toggleBtn, clearAllBtn);

    if (!compareBannerExpanded) {
      banner.replaceChildren(head);
    } else {
      const list = el('div', 'compare-banner-list');
      for (const item of comparisonTracks) {
        const row = el('div', 'compare-banner-row');
        const dot = el('span', 'compare-banner-swatch');
        dot.style.setProperty('--compare-color', item.color);
        dot.setAttribute('aria-hidden', 'true');
        const rowName = el('span', 'compare-banner-row-name', item.name);
        rowName.title = item.name;
        const rowMetrics = el('span', 'compare-banner-row-metrics', comparisonMetricsText(item));
        const rmBtn = el('button', 'compare-banner-row-remove');
        rmBtn.type = 'button';
        rmBtn.append(iconElement('close', { size: 12 }));
        rmBtn.title = t('compare.removeOne', { name: item.name });
        rmBtn.setAttribute('aria-label', t('compare.removeOne', { name: item.name }));
        rmBtn.addEventListener('click', () => removeComparisonTrack(item.id));
        row.append(dot, rowName, rowMetrics, rmBtn);
        list.append(row);
      }
      banner.replaceChildren(head, list);
    }
    banner.hidden = false;
    layoutCompareBanner();
  }

  function syncComparisonLayer() {
    getActiveTrackLayer()?.setComparisonTracks?.(comparisonTracks);
    seasonalRecapCtrl?.refreshVisibility?.();
    renderCompareBanner();
    getToolboxController()?.render?.();
    const ctrl3d = getActive3D();
    const liveState = getLiveState();
    if (ctrl3d && liveState?.gpx) {
      const drawOptions = getTrackViewController()?.getDrawOptions?.() || {};
      ctrl3d.updateTracks?.(liveState.gpx, {
        theme: getTheme(),
        colorMode: getTrackColorControl()?.activeMode?.() || 'single',
        trackColorStartIndex: drawOptions.trackColorStartIndex || 0,
        referenceTracks: [...(drawOptions.referenceTracks || []), ...comparisonRefEntries()],
      });
    }
  }

  function clearComparisonTrack({ silent = false } = {}) {
    if (comparisonTracks.length === 0) return;
    const snapshot = comparisonTracks.slice();
    const prevExpanded = compareBannerExpanded;
    comparisonTracks = [];
    compareBannerExpanded = false;
    syncComparisonLayer();
    if (!silent) {
      const label = snapshot.length === 1
        ? t('toast.compareRemoved', { name: snapshot[0].name })
        : t('toast.compareCleared', { count: snapshot.length });
      showToast(label, 5000, 'info', {
        actionLabel: t('toast.undo'),
        onAction: () => {
          if (getEditorStore()?.isActive()) return;
          comparisonTracks = snapshot;
          compareBannerExpanded = prevExpanded;
          syncComparisonLayer();
        },
      });
    }
  }

  function removeComparisonTrack(id) {
    const index = comparisonTracks.findIndex((item) => item.id === id);
    if (index < 0) return;
    const removed = comparisonTracks[index];
    comparisonTracks = comparisonTracks.filter((item) => item.id !== id);
    if (comparisonTracks.length <= 1) compareBannerExpanded = false;
    syncComparisonLayer();
    showToast(t('toast.compareRemoved', { name: removed.name }), 5000, 'info', {
      actionLabel: t('toast.undo'),
      onAction: () => {
        if (getEditorStore()?.isActive()) return;
        if (comparisonTracks.some((item) => item.id === removed.id)) return;
        const next = comparisonTracks.slice();
        next.splice(Math.max(0, Math.min(index, next.length)), 0, removed);
        comparisonTracks = next;
        syncComparisonLayer();
      },
    });
  }

  async function ingestComparisonEntry(entry) {
    const parsed = await parseTrackBytes(entry.bytes);
    const model = createRouteModel(parsed);
    const refSummary = summarize(parsed, model);
    const refAscent = refSummary.elevation ? (profileController.read(parsed, model)?.ascent ?? null) : null;
    const displayName = (entry.name || parsed.name || 'Reference').replace(/\.(gpx|kml|kmz|fit|tcx|geojson)$/i, '');
    const existingIdx = entry.sourceId
      ? comparisonTracks.findIndex((item) => item.sourceId === entry.sourceId)
      : comparisonTracks.findIndex((item) => !item.sourceId && item.name === displayName);
    if (existingIdx >= 0) {
      comparisonTracks[existingIdx] = {
        ...comparisonTracks[existingIdx],
        sourceId: entry.sourceId || comparisonTracks[existingIdx].sourceId || null,
        rawFileName: entry.name || comparisonTracks[existingIdx].rawFileName || displayName,
        parsed,
        summary: refSummary,
        ascent: refAscent,
      };
    } else {
      comparisonTracks.push({
        id: `cmp-${++compareSequence}`,
        sourceId: entry.sourceId || null,
        rawFileName: entry.name || displayName,
        name: displayName,
        color: nextComparisonColor(),
        parsed,
        summary: refSummary,
        ascent: refAscent,
      });
    }
    return displayName;
  }

  function finalizeComparisonImport({ added, skipped, firstErrorDetail, lastName }) {
    if (added === 0) {
      if (skipped > 0) {
        const detail = firstErrorDetail || t('compare.err.unknown');
        showToast(
          skipped > 1
            ? t('compare.failedAll', { skipped, detail })
            : t('compare.failed', { detail }),
          4500,
        );
      } else {
        showToast(t('compare.failed', { detail: t('compare.err.noSupportedFiles') }), 4000);
      }
      return;
    }
    if (comparisonTracks.length > 1) compareBannerExpanded = false;
    renderInfo?.collapseToMinimal?.();
    syncComparisonLayer();
    if (skipped > 0) {
      const detail = (firstErrorDetail || t('compare.err.unknown')).replace(/[。.]$/, '');
      showToast(
        added > 1
          ? t('compare.loadedPartial', { count: added, skipped, detail })
          : t('compare.loadedPartialSingle', { name: lastName, skipped, detail }),
        4500,
      );
    } else {
      showToast(
        added > 1
          ? t('compare.loadedMulti', { count: added })
          : t('compare.loaded', { name: lastName }),
        3000,
      );
    }
  }

  async function addComparisonItems(entries) {
    let added = 0;
    let skipped = 0;
    let firstErrorDetail = '';
    let lastName = '';
    const total = Array.isArray(entries) ? entries.length : 0;
    const showProgress = total > 2;
    for (let i = 0; i < total; i += 1) {
      const entry = entries[i];
      if (showProgress) {
        showToast(t('compare.importingProgress', { current: i + 1, total }), 0, 'info', { replaceInPlace: true });
        if (i === 0 || i % 3 === 0) await yieldToFrame();
      }
      try {
        lastName = await ingestComparisonEntry(entry);
        added += 1;
      } catch (err) {
        skipped += 1;
        if (!firstErrorDetail) firstErrorDetail = formatTrackParseError(err);
      }
    }
    finalizeComparisonImport({ added, skipped, firstErrorDetail, lastName });
  }

  async function openAnnualRecap() {
    if (recapOpening) return;
    recapOpening = true;
    try {
      const [mod] = await Promise.all([
        import('./recap-studio.js'),
        ensureI18nDomain('recap'),
      ]);
      recapModuleRef = mod;
      const liveState = getLiveState();
      const primaryGpx = getEditedGpx() || liveState?.gpx;
      const allTracks = [];
      if (primaryGpx) {
        allTracks.push({
          id: 'primary',
          sourceId: 'primary',
          rawFileName: liveState?.fileName || getFileName(),
          name: primaryGpx.name || liveState?.fileName || 'Track',
          parsed: primaryGpx,
          summary: liveState?.summary || null,
          isPrimary: true,
        });
      }
      for (const item of comparisonTracks) {
        allTracks.push({
          id: item.id,
          sourceId: item.sourceId || null,
          rawFileName: item.rawFileName || item.name,
          name: item.name,
          parsed: item.parsed,
          summary: item.summary,
          isPrimary: false,
        });
      }
      await mod.openRecapStudio({
        tracks: allTracks,
        zh: isChinese(),
        t,
        post,
        showToast,
        copyText: hostBridge.copyText,
        awaitOverlayExport: hostBridge.awaitOverlayExport,
        syncTextInput: hostBridge.syncTextInput,
        onPreferenceChange: () => syncPreferences(),
        onClosed: () => onRecapClosed?.(),
        renameTracks: hostBridge.hasHost ? hostBridge.renameTracks : null,
        onTrackRenamed: (sourceId, newName) => {
          const nextBase = newName.replace(/\.(gpx|kml|kmz|fit|tcx|geojson)$/i, '');
          if (sourceId === 'primary') {
            const curLive = getLiveState();
            if (curLive) {
              curLive.fileName = newName;
              if (curLive.gpx) curLive.gpx.name = nextBase;
            }
            const curEdited = getEditedGpx();
            if (curEdited) curEdited.name = nextBase;
            renderInfo.setRouteSuggestion(null);
            renderInfo.setFileName(newName, { updateTitle: true });
            document.title = nextBase;
            return;
          }
          const match = comparisonTracks.find((c) => c.sourceId === sourceId);
          if (match) {
            match.rawFileName = newName;
            match.name = nextBase;
            renderCompareBanner();
          }
        },
      });
    } catch (err) {
      showToast(t('recap.openFailed', { detail: err?.message || String(err) }), 4000);
    } finally {
      recapOpening = false;
    }
  }

  /** @param {{ mode?: string, minNeed?: number }} [options] */
  async function pickComparisonTrack({ mode = 'compare', minNeed } = {}) {
    const effectiveNeed = Math.max(1, Number(minNeed) || Math.max(1, RECAP_MIN_OVERLAY_TRACKS - comparisonTracks.length));
    try {
      if (hostBridge.hasHost) {
        let streamAdded = 0;
        let streamSkipped = 0;
        let streamFirstError = '';
        let streamLastName = '';
        let streamQueue = Promise.resolve();

        const res = await hostBridge.importExternalTrack({
          mode,
          name: String(effectiveNeed),
          onItem: (item) => {
            streamQueue = streamQueue.then(async () => {
              if (getEditorStore()?.isActive()) return;
              const total = Number(item?.total) || 0;
              const idx = Number(item?.index) || 0;
              if (total > 2) {
                showToast(t('compare.importingProgress', { current: idx + 1, total }), 0, 'info', { replaceInPlace: true });
                if (idx === 0 || idx % 3 === 0) await yieldToFrame();
              }
              if (!item || !item.ok || !(item.bytes instanceof Uint8Array) || item.bytes.length === 0) {
                streamSkipped += 1;
                if (!streamFirstError) streamFirstError = formatCompareError(item?.detail);
                return;
              }
              try {
                streamLastName = await ingestComparisonEntry(item);
                streamAdded += 1;
              } catch (err) {
                streamSkipped += 1;
                if (!streamFirstError) streamFirstError = formatTrackParseError(err);
              } finally {
                item.bytes = null;
              }
            });
          },
        });
        await streamQueue;
        if (getEditorStore()?.isActive()) return { cancelled: true, openedRecap: false };
        if (!res || res.cancelled) return { cancelled: true, openedRecap: false };
        if (!res.ok) {
          showToast(t('compare.failed', { detail: formatCompareError(res.detail || res.error) }), 4000);
          return { cancelled: false, openedRecap: false };
        }
        if (res.name === '__stream__' || res.name === '__stream_recap__') {
          finalizeComparisonImport({
            added: streamAdded,
            skipped: streamSkipped,
            firstErrorDetail: streamFirstError,
            lastName: streamLastName,
          });
          if (res.name === '__stream_recap__' && comparisonTracks.length >= RECAP_MIN_OVERLAY_TRACKS) {
            await openAnnualRecap();
            return { cancelled: false, openedRecap: true };
          }
          return { cancelled: false, openedRecap: false };
        }
        if (res.name === '__multi__' && res.text) {
          const list = JSON.parse(res.text);
          const entries = [];
          for (const item of Array.isArray(list) ? list : []) {
            if (!item || typeof item.base64 !== 'string' || item.base64.length === 0) continue;
            try {
              entries.push({
                name: item.name || 'Reference',
                sourceId: item.sourceId || null,
                bytes: decodeBase64Bytes(item.base64),
              });
            } catch {
              // Skip malformed base64 entry without aborting the remaining tracks.
            }
          }
          if (entries.length === 0) {
            showToast(t('compare.failed', { detail: formatCompareError('no valid track files') }), 4000);
            return { cancelled: false, openedRecap: false };
          }
          await addComparisonItems(entries);
          return { cancelled: false, openedRecap: false };
        }
        const bytes = res.bytes instanceof Uint8Array && res.bytes.length > 0
          ? res.bytes
          : (res.base64
            ? decodeBase64Bytes(res.base64)
            : (res.text ? new TextEncoder().encode(res.text) : null));
        if (!bytes || bytes.length === 0) {
          showToast(t('compare.failed', { detail: formatCompareError(res.detail || res.error) }), 4000);
          return { cancelled: false, openedRecap: false };
        }
        await addComparisonItems([{ name: res.name || 'Reference', bytes }]);
        return { cancelled: false, openedRecap: false };
      }
      // Browser / dev harness fallback (supports multi-file selection)
      const input = document.createElement('input');
      input.type = 'file';
      input.multiple = true;
      configureTrackFileInput(input, '.gpx,.kml,.kmz,.fit,.tcx,.geojson');
      input.addEventListener('change', async () => {
        const files = Array.from(input.files || []);
        if (files.length === 0) return;
        const { valid, invalid } = partitionTrackFiles(files);
        if (valid.length === 0) {
          showToast(t('mobile.unsupportedFiles'), 3600);
          return;
        }
        if (invalid.length > 0) {
          showToast(t('mobile.unsupportedFiles'), 3200);
        }
        try {
          const entries = await Promise.all(valid.map(async (file) => ({
            name: file.name,
            bytes: new Uint8Array(await file.arrayBuffer()),
          })));
          await addComparisonItems(entries);
          if (mode === 'recap') {
            if (comparisonTracks.length >= RECAP_MIN_OVERLAY_TRACKS) {
              await openAnnualRecap();
            } else {
              showToast(t('recap.pickMoreHint', { need: RECAP_MIN_OVERLAY_TRACKS - comparisonTracks.length }), 3500);
            }
          }
        } catch (err) {
          const detail = err?.name === 'FitError' ? formatTrackParseError(err) : (err?.message || String(err));
          showToast(t('compare.failed', { detail }), 4000);
        }
      });
      input.click();
      return { cancelled: false, openedRecap: false };
    } catch (err) {
      const detail = err?.name === 'FitError' ? formatTrackParseError(err) : (err?.message || String(err));
      showToast(t('compare.failed', { detail }), 4000);
      return { cancelled: false, openedRecap: false };
    }
  }

  async function triggerAnnualRecapFlow() {
    if (comparisonTracks.length >= RECAP_MIN_OVERLAY_TRACKS) {
      await openAnnualRecap();
      return;
    }
    const need = Math.max(1, RECAP_MIN_OVERLAY_TRACKS - comparisonTracks.length);
    const res = await pickComparisonTrack({ mode: 'recap', minNeed: need });
    if (res?.cancelled || res?.openedRecap) return;
    if (comparisonTracks.length >= RECAP_MIN_OVERLAY_TRACKS) {
      await openAnnualRecap();
    } else if (hostBridge.hasHost) {
      showToast(t('recap.pickMoreHint', { need: RECAP_MIN_OVERLAY_TRACKS - comparisonTracks.length }), 3500);
    }
  }

  function mountSeasonalRecapControl(L, map) {
    const info = getSeasonalRecapInfo();
    if (!info.active || isSeasonalRecapDismissed(info.year)) return null;
    /** @type {HTMLElement | null} */
    let wrap = null;
    /** @type {HTMLElement | null} */
    let labelEl = null;
    /** @type {HTMLButtonElement | null} */
    let mainBtn = null;
    /** @type {HTMLButtonElement | null} */
    let closeBtn = null;
    const updateLabels = () => {
      if (!mainBtn || !labelEl || !closeBtn) return;
      labelEl.textContent = t('recap.promoLabel');
      const title = t('recap.promoTitle', { year: info.year });
      mainBtn.title = title;
      mainBtn.setAttribute('aria-label', title);
      const dismissText = t('recap.promoDismiss');
      closeBtn.title = dismissText;
      closeBtn.setAttribute('aria-label', dismissText);
    };
    const refreshVisibility = () => {
      if (!wrap) return;
      wrap.hidden = isSeasonalRecapDismissed(info.year) || comparisonTracks.length >= RECAP_MIN_OVERLAY_TRACKS;
    };
    const Control = L.Control.extend({
      options: { position: 'topright' },
      onAdd() {
        const container = /** @type {HTMLElement} */ (el('div', 'leaflet-control recap-promo-switch'));
        wrap = container;
        L.DomEvent.disableClickPropagation(container);
        L.DomEvent.disableScrollPropagation(container);
        mainBtn = /** @type {HTMLButtonElement} */ (el('button', 'recap-promo-btn'));
        mainBtn.type = 'button';
        const star = el('span', 'recap-promo-star', '✦');
        star.setAttribute('aria-hidden', 'true');
        const yearEl = el('span', 'recap-promo-year', String(info.year));
        const labelSpan = /** @type {HTMLElement} */ (el('span', 'recap-promo-label', t('recap.promoLabel')));
        labelEl = labelSpan;
        mainBtn.append(star, yearEl, labelSpan);
        mainBtn.addEventListener('click', () => { void triggerAnnualRecapFlow(); });
        closeBtn = /** @type {HTMLButtonElement} */ (el('button', 'recap-promo-close'));
        closeBtn.type = 'button';
        closeBtn.append(iconElement('close', { size: 12 }));
        closeBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          dismissSeasonalRecap(info.year);
          if (wrap) wrap.hidden = true;
          layoutCompareBanner();
        });
        container.append(mainBtn, closeBtn);
        updateLabels();
        refreshVisibility();
        return container;
      },
    });
    new Control().addTo(map);
    seasonalRecapCtrl = { relabel: updateLabels, refreshVisibility };
    return seasonalRecapCtrl;
  }

  return {
    getTracks: () => comparisonTracks,
    getCount: () => comparisonTracks.length,
    getFirstTrackName: () => comparisonTracks[0]?.name || '',
    comparisonRefEntries,
    renderCompareBanner,
    layoutCompareBanner,
    syncComparisonLayer,
    clearComparisonTrack,
    removeComparisonTrack,
    addComparisonItems,
    pickComparisonTrack,
    openAnnualRecap,
    triggerAnnualRecapFlow,
    mountSeasonalRecapControl,
    relabelSeasonalRecap: () => seasonalRecapCtrl?.relabel(),
    isRecapStudioOpen: () => Boolean(recapModuleRef?.isRecapStudioOpen?.()),
    handleRecapEscape: () => Boolean(recapModuleRef?.handleRecapEscape?.()),
    refreshRecapStudio: (opts) => recapModuleRef?.refreshRecapStudio?.(opts),
  };
}
