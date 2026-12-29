// A separate, collapsed-by-default split panel below the route summary. Only the entry is in the DOM until
// the user asks for the per-kilometre data; the full SplitData model is prepared for the detailed phase.
import { iconElement } from './icons.js?v=84f55edf';
import {
  distanceStepMeters,
  formatElevation,
  formatVerticalSpeed,
  isImperial,
  METERS_PER_MILE,
} from './format.js?v=84f55edf';

const BASIC_COLUMNS = Object.freeze(['index', 'time', 'ascent', 'movingSpeed']);

const COLUMN_WIDTHS = Object.freeze({
  index: 30,
  time: 54,
  cumulativeTime: 60,
  ascent: 44,
  descent: 44,
  heartRate: 56,
  movingSpeed: 64,
  verticalSpeed: 72,
});

export const DETAIL_COLUMNS = Object.freeze([
  'index',
  'time',
  'cumulativeTime',
  'ascent',
  'descent',
  'heartRate',
  'movingSpeed',
  'verticalSpeed',
]);

const BAR_COLUMNS = new Set([
  'distance',
  'time',
  'ascent',
  'descent',
  'heartRate',
  'movingSpeed',
  'verticalSpeed',
]);

const ROBUST_BAR_COLUMNS = new Set([
  'time',
  'movingSpeed',
  'verticalSpeed',
]);

function quantile(sorted, p) {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/**
 * Computes a bar-chart 100% scale that resists isolated outliers (e.g. a few car-ride or long-rest splits)
 * while keeping normal distributions linearly scaled to their true maximum.
 * @param {number[]} values Positive magnitudes for one column.
 * @returns {{ scale: number, capped: boolean }}
 */
export function computeRobustBarScale(values) {
  const sorted = values.filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
  if (sorted.length === 0) return { scale: 0, capped: false };
  const maxVal = sorted[sorted.length - 1];
  if (sorted.length < 4) return { scale: maxVal, capped: false };

  const q1 = quantile(sorted, 0.25);
  const median = quantile(sorted, 0.5);
  const q3 = quantile(sorted, 0.75);
  const iqr = Math.max(0, q3 - q1);
  // If >25% of splits are outliers (e.g. a long shuttle/car ride on a multi-day hike), Q3 itself falls inside
  // the outlier cluster. Anchor the fence to the clean lower half around the median when Q3 jumps >2.5x median.
  let fence;
  if (median > 0 && q3 > median * 2.5) {
    const lowerSpread = Math.max(median - q1, median * 0.25);
    fence = Math.max(median + 3 * lowerSpread, median * 2.2);
  } else {
    fence = Math.max(q3 + 1.5 * iqr, q3 * 1.35, median * 1.6);
  }

  if (!(fence > 0) || maxVal <= fence * 1.25) {
    return { scale: maxVal, capped: false };
  }

  let maxInlier = 0;
  for (let i = sorted.length - 1; i >= 0; i -= 1) {
    if (sorted[i] <= fence) {
      maxInlier = sorted[i];
      break;
    }
  }
  const scale = maxInlier > 0 ? maxInlier : fence;
  return { scale, capped: scale < maxVal };
}

function splitMetric(split, column) {
  if (column === 'index') return split.index;
  if (column === 'distance') return split.distanceMeters;
  if (column === 'time') return split.elapsedSeconds;
  if (column === 'cumulativeTime') return split.cumulativeSeconds;
  if (column === 'ascent') return split.ascentMeters;
  if (column === 'descent') return split.descentMeters;
  if (column === 'heartRate') return split.averageHeartRate;
  if (column === 'movingSpeed') return split.averageSpeedMps;
  if (column === 'verticalSpeed') return split.verticalSpeedMps;
  return null;
}

function headerCell(el, kind, label) {
  const cell = el('th');
  cell.scope = 'col';
  cell.className = `split-column split-${kind}`;
  cell.append(el('span', 'split-column-label', label));
  return cell;
}

function timeText(seconds, formatTimer, forceHours = false) {
  return seconds === null || seconds === undefined ? '\u2014' : formatTimer(seconds, forceHours);
}

function speedText(speed, formatSpeed) {
  return speed === null || speed === undefined ? '\u2014' : formatSpeed(speed);
}

function splitDistanceText(meters, t) {
  if (isImperial()) {
    return `${(meters / METERS_PER_MILE).toFixed(2)} ${t('unit.mi')}`;
  }
  return `${(meters / 1000).toFixed(2)} ${t('unit.km')}`;
}

function elevationText(meters, _t) {
  return Number.isFinite(meters) ? formatElevation(meters) : '\u2014';
}

function heartRateText(rate) {
  return Number.isFinite(rate) ? `${Math.round(rate)} bpm` : '\u2014';
}

function verticalSpeedText(speed, _t) {
  return formatVerticalSpeed(speed);
}

/**
 * @param {{ el: Function, t: Function, formatSpeed: Function, formatTimer: Function, loadData: Function, onLayoutChange?: Function, onSelect?: Function }} deps
 */
export function createSplitsView({
  el,
  t,
  formatSpeed,
  formatTimer,
  loadData,
  onLayoutChange,
  onSelect,
}) {
  const rawPanel = document.getElementById('splits');
  const panel = /** @type {HTMLElement} */ (rawPanel || el('section'));
  let data = null;
  let summary = null;
  let expectedCount = 0;
  let previewAvailable = false;
  let expanded = false;
  let selectedIndex = null;
  let mode = 'basic';
  let sortColumn = null;
  let sortDirection = 'desc';
  let focusActivatedIndex = null;
  let headerEl = null;
  let toggleEl = null;
  let titleTextEl = null;
  let countEl = null;
  let compactCountEl = null;
  let modeToggleEl = null;
  let bodyEl = null;
  let bodyInnerEl = null;
  let collapseTimer = null;
  /** @type {ResizeObserver | null} */
  let scrollFadeObserver = null;

  function clearScrollFadeObserver() {
    if (scrollFadeObserver) {
      scrollFadeObserver.disconnect();
      scrollFadeObserver = null;
    }
  }

  function prefersReducedMotion() {
    return typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function clearCollapseTimer() {
    if (collapseTimer !== null) {
      clearTimeout(collapseTimer);
      collapseTimer = null;
    }
  }

  function unmountBody() {
    clearCollapseTimer();
    clearScrollFadeObserver();
    if (bodyEl) {
      bodyEl.remove();
      bodyEl = null;
      bodyInnerEl = null;
    }
  }

  function ensureHeader() {
    if (headerEl && panel.contains(headerEl)) return;
    headerEl = el('div', 'split-panel-header');
    toggleEl = el('button', 'split-toggle');
    toggleEl.type = 'button';
    toggleEl.id = 'splits-toggle';
    toggleEl.setAttribute('aria-controls', 'splits-content');

    const label = el('span', 'split-toggle-label');
    label.id = 'splits-title';
    titleTextEl = el('span', null, '');
    label.append(iconElement('route', { className: 'split-icon' }), titleTextEl);

    countEl = el('span', 'split-toggle-count', '');
    compactCountEl = el('span', 'split-toggle-count-compact', '');
    toggleEl.append(label, countEl, compactCountEl, iconElement('chevron-down', { className: 'split-chevron' }));
    toggleEl.addEventListener('click', () => setExpanded(!expanded));

    modeToggleEl = el('button', 'split-mode-toggle', '');
    modeToggleEl.type = 'button';
    modeToggleEl.hidden = true;
    modeToggleEl.addEventListener('click', () => setMode(mode === 'detailed' ? 'basic' : 'detailed'));

    headerEl.append(toggleEl, modeToggleEl);
    panel.setAttribute('aria-labelledby', 'splits-title');
    panel.prepend(headerEl);
  }

  function ensureBody() {
    if (bodyEl && panel.contains(bodyEl)) return false;
    bodyEl = el('div', 'split-body');
    bodyInnerEl = el('div', 'split-body-inner');
    bodyEl.append(bodyInnerEl);
    panel.append(bodyEl);
    return true;
  }

  function ensureData() {
    if (!data) data = loadData();
    return data;
  }

  function updateSelectionRows() {
    for (const row of panel.querySelectorAll('.splits-table tbody tr')) {
      const selected = Number(row.getAttribute('data-split-index')) === selectedIndex;
      row.classList.toggle('selected', selected);
      row.setAttribute('aria-selected', String(selected));
    }
  }

  function clearSelection(notify = true) {
    if (selectedIndex === null) return;
    selectedIndex = null;
    updateSelectionRows();
    if (notify) onSelect?.(null);
  }

  function select(index) {
    selectedIndex = index;
    updateSelectionRows();
    onSelect?.(data.splits[index - 1]);
  }

  function choose(index) {
    const next = selectedIndex === index ? null : index;
    selectedIndex = next;
    updateSelectionRows();
    onSelect?.(next === null ? null : data.splits[next - 1]);
  }

  function renderTable() {
    const content = el('div', 'split-content');
    content.id = 'splits-content';

    const frame = el('div', 'splits-frame');
    const headerWrap = el('div', 'splits-header-wrap');
    const scroller = el('div', 'splits-scroll');
    const headTable = el('table', 'splits-table splits-head-table');
    const table = el('table', 'splits-table splits-body-table');
    const modeClasses = [mode, data.hasHeartRate ? 'with-heart' : 'without-heart'];
    headTable.classList.add(...modeClasses);
    table.classList.add(...modeClasses);
    const caption = el('caption', 'visually-hidden', t('splits.caption'));
    const head = el('thead');
    const headRow = el('tr');
    const labels = {
      index: t(isImperial() ? 'splits.indexImperial' : 'splits.index'),
      distance: t('splits.distance'),
      time: t('splits.time'),
      cumulativeTime: t('splits.cumulativeTime'),
      ascent: t('splits.ascent'),
      descent: t('splits.descent'),
      heartRate: t('splits.heartRate'),
      movingSpeed: t('splits.movingSpeed'),
      verticalSpeed: t('splits.verticalSpeed'),
    };
    const tooltipLabels = {
      index: t('splits.indexTitle'),
      distance: t('splits.distance'),
      time: t('splits.time'),
      cumulativeTime: t('splits.cumulativeTimeTitle'),
      ascent: t('splits.ascentTitle'),
      descent: t('splits.descentTitle'),
      heartRate: t('splits.heartRateTitle'),
      movingSpeed: t('splits.movingSpeedTitle'),
      verticalSpeed: t('splits.verticalSpeedTitle'),
    };
    const columns = mode === 'detailed'
      ? DETAIL_COLUMNS.filter((column) => column !== 'heartRate' || data.hasHeartRate)
      : BASIC_COLUMNS;
    const tableWidth = columns.reduce((sum, column) => sum + COLUMN_WIDTHS[column], 0);
    const buildColgroup = () => {
      const colgroup = el('colgroup');
      for (const column of columns) {
        const col = el('col', `split-column-${column}`);
        if (mode === 'detailed') {
          col.style.width = `${COLUMN_WIDTHS[column]}px`;
        } else {
          col.style.width = `${((COLUMN_WIDTHS[column] / Math.max(1, tableWidth)) * 100).toFixed(2)}%`;
        }
        colgroup.append(col);
      }
      return colgroup;
    };
    const headColgroup = buildColgroup();
    const colgroup = buildColgroup();
    if (mode === 'detailed') {
      headTable.style.width = `${tableWidth}px`;
      headTable.style.minWidth = '100%';
      table.style.width = `${tableWidth}px`;
      table.style.minWidth = '100%';
    } else {
      headTable.style.width = '100%';
      table.style.width = '100%';
    }
    panel.style.setProperty('--split-table-width', `${tableWidth}px`);
    for (const column of columns) {
      const cell = headerCell(el, column, labels[column]);
      cell.classList.add('sortable');
      cell.tabIndex = 0;
      const active = sortColumn === column;
      cell.setAttribute('aria-sort', active ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none');
      const fullLabel = tooltipLabels[column] || labels[column];
      const hint = t('splits.sortHint', { label: fullLabel });
      cell.title = column === 'heartRate' ? `${t('splits.heartRateTitle')} · ${t('splits.sortHint', { label: labels[column] })}` : hint;
      cell.setAttribute('aria-label', cell.title);
      const toggleSort = () => {
        if (sortColumn !== column) {
          sortColumn = column;
          sortDirection = column === 'index' ? 'asc' : 'desc';
        } else if (sortDirection === (column === 'index' ? 'asc' : 'desc')) {
          sortDirection = column === 'index' ? 'desc' : 'asc';
        } else {
          sortColumn = null;
          sortDirection = 'desc';
        }
        draw();
      };
      cell.addEventListener('click', toggleSort);
      cell.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        toggleSort();
      });
      headRow.append(cell);
    }
    head.append(headRow);

    const barScale = {};
    for (const column of columns) {
      if (!BAR_COLUMNS.has(column)) continue;
      const magnitudes = [];
      let maxVal = 0;
      for (const split of data.splits) {
        const raw = splitMetric(split, column);
        const val = column === 'verticalSpeed' && Number.isFinite(raw) ? Math.abs(raw) : raw;
        if (Number.isFinite(val) && val > 0) {
          magnitudes.push(val);
          if (val > maxVal) maxVal = val;
        }
      }
      barScale[column] = ROBUST_BAR_COLUMNS.has(column)
        ? computeRobustBarScale(magnitudes)
        : { scale: maxVal, capped: false };
    }

    const isPartialSplit = (split) =>
      split.index === data.splits.length && split.distanceMeters < distanceStepMeters() - 5;

    const orderedSplits = sortColumn
      ? [...data.splits].sort((a, b) => {
        if (sortColumn !== 'index') {
          const aPartial = isPartialSplit(a);
          const bPartial = isPartialSplit(b);
          if (aPartial !== bPartial) return aPartial ? 1 : -1;
        }
        const av = splitMetric(a, sortColumn);
        const bv = splitMetric(b, sortColumn);
        const aOk = Number.isFinite(av);
        const bOk = Number.isFinite(bv);
        if (!aOk && !bOk) return a.index - b.index;
        if (!aOk) return 1;
        if (!bOk) return -1;
        if (av === bv) return a.index - b.index;
        return sortDirection === 'asc' ? av - bv : bv - av;
      })
      : data.splits;

    const body = el('tbody');
    for (const split of orderedSplits) {
      const isPartialLast = isPartialSplit(split);
      const row = el('tr');
      row.classList.toggle('fastest', split.index === data.fastestIndex);
      row.classList.toggle('selected', split.index === selectedIndex);
      row.dataset.splitIndex = String(split.index);
      row.tabIndex = 0;
      row.setAttribute('aria-selected', String(split.index === selectedIndex));
      row.title = t('splits.rowHint', {
        index: split.index,
        distance: splitDistanceText(split.distanceMeters, t),
        time: timeText(split.elapsedSeconds, formatTimer),
        speed: speedText(split.averageSpeedMps, formatSpeed),
      });

      for (const column of columns) {
        const cell = el('td', column === 'index' ? 'split-number' : `split-${column}`);
        if (column === 'index') {
          cell.textContent = isPartialLast ? `${split.index}*` : String(split.index);
          if (isPartialLast) {
            cell.classList.add('is-partial');
            cell.title = row.title;
          }
        } else if (column === 'time') cell.textContent = timeText(split.elapsedSeconds, formatTimer);
        else if (column === 'cumulativeTime') cell.textContent = timeText(split.cumulativeSeconds, formatTimer);
        else if (column === 'ascent') cell.textContent = elevationText(split.ascentMeters, t);
        else if (column === 'descent') cell.textContent = elevationText(split.descentMeters, t);
        else if (column === 'heartRate') cell.textContent = heartRateText(split.averageHeartRate);
        else if (column === 'verticalSpeed') cell.textContent = verticalSpeedText(split.verticalSpeedMps, t);
        else {
          cell.classList.add('split-speed');
          const value = el('span', null, speedText(split.averageSpeedMps, formatSpeed));
          value.title = t('splits.speedHint');
          cell.append(value);
        }
        const scaleInfo = barScale[column];
        const maxVal = scaleInfo?.scale || 0;
        const metricVal = maxVal > 0 ? splitMetric(split, column) : null;
        if (Number.isFinite(metricVal) && metricVal !== 0) {
          const absVal = Math.abs(metricVal);
          const isCapped = Boolean(scaleInfo?.capped && absVal > maxVal);
          const pct = isCapped ? 100 : Math.min(100, Math.max(0, (absVal / maxVal) * 100));
          cell.classList.add('has-bar');
          if (metricVal < 0) cell.classList.add('is-negative');
          if (isCapped) {
            cell.classList.add('is-capped');
            cell.title = cell.title
              ? `${cell.title} · ${t('splits.cappedHint')}`
              : t('splits.cappedHint');
          }
          cell.style.setProperty('--split-bar', `${pct.toFixed(1)}%`);
        }
        row.append(cell);
      }
      row.addEventListener('focus', () => {
        if (selectedIndex !== split.index) {
          select(split.index);
          focusActivatedIndex = split.index;
        }
      });
      row.addEventListener('blur', () => {
        if (focusActivatedIndex === split.index) focusActivatedIndex = null;
      });
      row.addEventListener('click', () => {
        // Moving focus into an unselected row already selected it. Consume that focus-generated click so the
        // pointer action does not immediately toggle the new selection back off.
        if (focusActivatedIndex === split.index) {
          focusActivatedIndex = null;
          return;
        }
        choose(split.index);
      });
      body.append(row);
    }

    headTable.append(headColgroup, head);
    headerWrap.append(headTable);
    table.append(caption, colgroup, body);
    scroller.append(table);
    const syncScrollFade = () => {
      if (!scroller.isConnected) return;
      const maxY = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      scroller.dataset.fadeTop = scroller.scrollTop > 2 ? '1' : '0';
      scroller.dataset.fadeBottom = maxY - scroller.scrollTop > 2 ? '1' : '0';
      const maxX = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
      frame.classList.toggle('is-scrolled-x', scroller.scrollLeft > 1);
      frame.dataset.fadeRight = mode === 'detailed' && maxX - scroller.scrollLeft > 2 ? '1' : '0';
    };
    scroller.addEventListener('scroll', () => {
      if (headerWrap.scrollLeft !== scroller.scrollLeft) {
        headerWrap.scrollLeft = scroller.scrollLeft;
      }
      syncScrollFade();
    }, { passive: true });
    clearScrollFadeObserver();
    if (typeof ResizeObserver === 'function') {
      scrollFadeObserver = new ResizeObserver(syncScrollFade);
      scrollFadeObserver.observe(scroller);
    }
    requestAnimationFrame(syncScrollFade);
    frame.append(headerWrap, scroller);
    content.append(frame);

    const totals = el('div', `splits-totals ${mode}`);
    const totalCell = el('div', 'split-total');
    totalCell.append(
      el('strong', null, timeText(summary.durationSeconds, formatTimer, true)),
      el('span', null, t('splits.totalTime')),
    );
    const movingCell = el('div', 'split-total');
    movingCell.append(
      el('strong', null, timeText(summary.movingDurationSeconds, formatTimer, true)),
      el('span', null, t('splits.movingTime')),
    );
    totals.append(totalCell, movingCell);
    if (mode === 'detailed') {
      const recordedRest = summary.pausedSeconds;
      const derivedRest = summary.durationSeconds !== null && summary.movingDurationSeconds !== null
        ? Math.max(0, summary.durationSeconds - summary.movingDurationSeconds)
        : null;
      const restCell = el('div', 'split-total');
      restCell.append(
        el('strong', null, timeText(
          Number.isFinite(recordedRest) ? recordedRest : derivedRest,
          formatTimer,
          true,
        )),
        el('span', null, t('splits.restTime')),
      );
      totals.append(restCell);
    }
    content.append(totals);
    return content;
  }

  function draw({ immediate = false } = {}) {
    const loaded = expanded ? ensureData() : data;
    const available = loaded
      ? loaded.splits.length > 0 && loaded.splits.some((split) => split.elapsedSeconds !== null)
      : previewAvailable && expectedCount > 0;
    panel.hidden = !available;
    panel.dataset.mode = mode;
    if (!available) {
      unmountBody();
      panel.classList.remove('expanded');
      panel.replaceChildren();
      headerEl = null;
      toggleEl = null;
      titleTextEl = null;
      countEl = null;
      compactCountEl = null;
      modeToggleEl = null;
      return;
    }

    ensureHeader();
    toggleEl.setAttribute('aria-expanded', String(expanded));
    toggleEl.title = t(expanded ? 'splits.closeTitle' : 'splits.openTitle');
    toggleEl.setAttribute('aria-label', toggleEl.title);
    titleTextEl.textContent = t(isImperial() ? 'splits.titleImperial' : 'splits.title');
    const splitCountValue = loaded?.splits.length || expectedCount;
    countEl.textContent = t('splits.count', { count: splitCountValue });
    compactCountEl.textContent = String(splitCountValue);

    modeToggleEl.hidden = !expanded;
    if (expanded) {
      modeToggleEl.textContent = t(mode === 'detailed' ? 'splits.basic' : 'splits.detailed');
      modeToggleEl.setAttribute('aria-pressed', String(mode === 'detailed'));
      modeToggleEl.title = t(mode === 'detailed' ? 'splits.basicTitle' : 'splits.detailedTitle');
      modeToggleEl.setAttribute('aria-label', modeToggleEl.title);
    }

    if (expanded) {
      clearCollapseTimer();
      const wasExpanded = panel.classList.contains('expanded');
      const newlyMounted = ensureBody();
      bodyEl.inert = false;
      bodyEl.removeAttribute('aria-hidden');
      bodyInnerEl.replaceChildren(renderTable());
      if (!wasExpanded && newlyMounted && !immediate && !prefersReducedMotion()) {
        // Flush 0fr starting state before adding .expanded so grid-template-rows animates smoothly.
        void bodyEl.offsetHeight;
      }
      panel.classList.add('expanded');
      updateSelectionRows();
      return;
    }

    const wasExpanded = panel.classList.contains('expanded');
    panel.classList.remove('expanded');
    if (bodyEl) {
      if (immediate || !wasExpanded || prefersReducedMotion()) {
        unmountBody();
      } else {
        const targetBody = bodyEl;
        targetBody.inert = true;
        targetBody.setAttribute('aria-hidden', 'true');
        clearCollapseTimer();
        const finalize = () => {
          if (expanded || bodyEl !== targetBody) return;
          unmountBody();
          onLayoutChange?.();
        };
        const onEnd = (event) => {
          if (event.target !== targetBody || event.propertyName !== 'grid-template-rows') return;
          targetBody.removeEventListener('transitionend', onEnd);
          finalize();
        };
        targetBody.addEventListener('transitionend', onEnd);
        collapseTimer = setTimeout(() => {
          targetBody.removeEventListener('transitionend', onEnd);
          finalize();
        }, 210);
      }
    }
  }

  function setExpanded(next) {
    if (!next) {
      clearSelection();
    }
    expanded = Boolean(next);
    draw();
    requestAnimationFrame(() => onLayoutChange?.());
  }

  function setMode(next) {
    if (!(next === 'basic' || next === 'detailed') || next === mode) return;
    mode = next;
    draw();
    requestAnimationFrame(() => onLayoutChange?.());
  }

  return {
    /**
     * @param {import('./types.js?v=84f55edf').TrackSummary | null} nextSummary
     * @param {import('./types.js?v=84f55edf').SplitRenderOptions} [opts]
     */
    render(nextSummary, opts = {}) {
      const { reset = false, invalidate = false, count = 0, available = false } = opts;
      if (reset) {
        clearSelection(false);
        expanded = false;
        mode = 'basic';
        sortColumn = null;
        sortDirection = 'desc';
        data = null;
      } else if (invalidate) {
        data = null;
        if (selectedIndex !== null) clearSelection(true);
      }
      summary = nextSummary;
      expectedCount = count;
      previewAvailable = available;
      draw({ immediate: reset });
      if (reset) onSelect?.(null);
    },
    open: () => setExpanded(true),
    close: () => setExpanded(false),
    toggle: () => setExpanded(!expanded),
    isOpen: () => expanded,
    select: (index) => {
      if (Number.isInteger(index) && index >= 1 && index <= (data?.splits.length || 0)) choose(index);
    },
    clearSelection: () => clearSelection(false),
    selected: () => selectedIndex,
    loaded: () => Boolean(data),
    mode: () => mode,
    setMode,
    toggleMode: () => setMode(mode === 'detailed' ? 'basic' : 'detailed'),
  };
}
