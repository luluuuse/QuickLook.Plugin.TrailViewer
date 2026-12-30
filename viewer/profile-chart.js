import {
  profileSamples,
  seriesSamples,
  sliceCurveByDistance,
  SLOPE_FULL,
  slopeColor,
} from './profile.js';
import { createPointIndex } from './spatial.js';
import { iconElement } from './icons.js';
import { analyseSolarProfile, formatSunClock, formatSunTzLabel } from './sun-times.js';
import { detectJourneyDays } from './day-analysis.js';
import {
  FEET_PER_METER,
  formatElevation,
  formatTimer,
  isImperial,
  METERS_PER_MILE,
} from './format.js';
import {
  PLAYBACK_MARKER_STYLES,
  getSavedPlaybackMarkerStyle,
  normalizePlaybackMarkerStyle,
} from './playback-marker-meta.js';

function niceDistanceTicks(totalMeters, imperial, targetCount = 3.5) {
  if (!Number.isFinite(totalMeters) || totalMeters <= 0) return [];
  const unitMeters = imperial ? METERS_PER_MILE : 1000;
  const useSmallUnit = imperial ? totalMeters < METERS_PER_MILE * 0.5 : totalMeters < 1000;
  const displayUnitMeters = useSmallUnit ? (imperial ? 1 / FEET_PER_METER : 1) : unitMeters;
  const totalDisplay = totalMeters / displayUnitMeters;
  const candidates = useSmallUnit
    ? [10, 20, 25, 50, 100, 200, 250, 500, 1000]
    : [0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5, 10, 20, 25, 50, 100, 200, 250, 500];
  const minTicks = targetCount > 5 ? 4 : 2;
  const maxTicks = targetCount > 5 ? Math.max(12, Math.round(targetCount * 1.6)) : 5;
  const edgeLo = targetCount > 5 ? 0.03 : 0.08;
  const edgeHi = targetCount > 5 ? 0.97 : 0.92;

  let best = [];
  let bestScore = Infinity;
  for (const step of candidates) {
    const ticks = [];
    for (let v = step; v < totalDisplay; v += step) {
      const ratio = v / totalDisplay;
      if (ratio >= edgeLo && ratio <= edgeHi) {
        ticks.push({ value: v, meters: v * displayUnitMeters, ratio, useSmallUnit });
      }
    }
    if (ticks.length < minTicks || ticks.length > maxTicks) continue;
    const score = Math.abs(ticks.length - targetCount);
    if (score < bestScore) {
      bestScore = score;
      best = ticks;
    }
  }
  if (best.length > 0) return best;
  return [0.25, 0.5, 0.75].map((ratio) => ({
    value: (totalMeters * ratio) / displayUnitMeters,
    meters: totalMeters * ratio,
    ratio,
    useSmallUnit,
  }));
}

function niceElevationTicks(minMeters, maxMeters, imperial) {
  const span = maxMeters - minMeters;
  if (!Number.isFinite(span) || span <= 0) return [];
  const factor = imperial ? FEET_PER_METER : 1;
  const minDisp = minMeters * factor;
  const maxDisp = maxMeters * factor;
  const lowBound = minDisp + (maxDisp - minDisp) * 0.22;
  const highBound = maxDisp - (maxDisp - minDisp) * 0.22;
  const candidates = [10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500];

  for (const step of candidates) {
    const first = Math.ceil(lowBound / step) * step;
    const ticks = [];
    for (let v = first; v <= highBound + 1e-6; v += step) {
      ticks.push({ displayValue: Math.round(v), meters: v / factor });
    }
    if (ticks.length >= 1 && ticks.length <= 2) return ticks;
  }
  return [];
}

function formatKmMark(meters) {
  const unitValue = isImperial() ? meters / METERS_PER_MILE : meters / 1000;
  const rounded = Math.round(unitValue);
  if (Math.abs(unitValue - rounded) < 0.005) return String(rounded);
  return unitValue.toFixed(2).replace(/\.?0+$/, '');
}

/**
 * Builds the SVG elevation panel. Map dragging remains in app.js; this module owns only the chart and its
 * language-aware labels.
 */
export function createProfileChart({
  el,
  localized,
  t,
  formatDistance,
  photosOf,
  getPinsShown,
  setPins,
  onLayoutChange,
}) {
  function gradeLegend(steep) {
    const item = el('span', 'profile-grade-item');
    item.append(
      localized(el('span', 'key'), () => t('grade.maxShort')),
      el('span', 'value', `${Math.round(steep.maxSlope * 100)}%`),
    );
    localized(item, () => {
      const steepPart = steep.metres >= 20
        ? `${t('grade.steep')} ${formatDistance(steep.metres)}`
        : t('grade.noSteep');
      const maxPart = `${t('grade.steepest')} ${Math.round(steep.maxSlope * 100)}%`;
      return `${steepPart} · ${maxPart} — ${t('grade.steepHint')}`;
    }, 'title');
    return item;
  }

  /** @param {import('./types.js').ParsedTrack} gpx @param {import('./types.js').ProfileData} data */
  return function renderProfile(gpx, data) {
    const rawBox = document.getElementById('profile');
    if (!rawBox) return null;
    const box = rawBox;
    const { points, samples, min, max, total, cells, steep, heartRate } = data;
    const segments = Array.isArray(data.segments) && data.segments.length ? data.segments : [samples];
    const breaks = Array.isArray(data.breaks) ? data.breaks : [];
    const climbs = data.climbs || [];
    const solar = analyseSolarProfile(points, total);
    const showSolar = Boolean(solar?.hasNonDay);
    const journey = detectJourneyDays(points, samples, total, gpx?.waypoints || [], { segments });
    const days = journey?.days || [];
    const width = 600;
    const height = 100;
    const curves = [];
    for (const seg of segments) {
      if (!seg || seg.length < 2) continue;
      const segSpan = seg[seg.length - 1].along - seg[0].along;
      const segWidth = Math.max(4, Math.round(width * (segSpan / Math.max(total, 1))));
      curves.push(profileSamples(seg, segWidth));
    }
    const sampleIndex = createPointIndex(samples);
    const span = max - min || 1;
    const at = (distance) => (distance / Math.max(total, 1)) * width;
    const yOf = (elevation) => height - ((elevation - min) / span) * (height - 8) - 4;
    const heartSpan = heartRate ? Math.max(1, heartRate.max - heartRate.min) : 1;
    const heartYOf = heartRate
      ? (rate) => height - ((rate - heartRate.min) / heartSpan) * (height - 8) - 4
      : null;

    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.setAttribute('preserveAspectRatio', 'none');

    const BUCKETS = 24;
    const bucketOf = (slope) => Math.round(
      Math.max(0, Math.min(SLOPE_FULL, Math.abs(slope))) / (SLOPE_FULL / BUCKETS),
    );
    const defs = document.createElementNS(ns, 'defs');
    svg.append(defs);
    const fillRuns = [];
    for (const cell of cells) {
      const bucket = bucketOf(cell.slope);
      const previous = fillRuns[fillRuns.length - 1];
      if (previous && previous.bucket === bucket) previous.to = cell.to;
      else fillRuns.push({ bucket, from: cell.from, to: cell.to });
    }
    const fillGradient = document.createElementNS(ns, 'linearGradient');
    fillGradient.setAttribute('id', 'slope-fill');
    fillGradient.setAttribute('gradientUnits', 'userSpaceOnUse');
    fillGradient.setAttribute('x1', '0');
    fillGradient.setAttribute('x2', String(width));
    fillGradient.setAttribute('y1', '0');
    fillGradient.setAttribute('y2', '0');
    let previousColour = null;
    const addStop = (x, colour) => {
      const stop = document.createElementNS(ns, 'stop');
      stop.setAttribute('offset', String(Math.min(1, Math.max(0, x / width))));
      stop.setAttribute('stop-color', colour);
      fillGradient.append(stop);
    };
    for (const run of fillRuns) {
      const left = at(run.from);
      const right = at(run.to);
      const colour = slopeColor((run.bucket * SLOPE_FULL) / BUCKETS);
      if (previousColour) addStop(left, previousColour);
      else addStop(0, colour);
      addStop(right, colour);
      previousColour = colour;
    }
    if (fillRuns.length === 0) addStop(0, slopeColor(0));
    defs.append(fillGradient);

    const areaParts = [];
    const lineParts = [];
    for (const segCurve of curves) {
      const coords = segCurve.map((point) => `${at(point.along).toFixed(1)},${yOf(point.ele).toFixed(1)}`);
      const startX = at(segCurve[0].along).toFixed(1);
      const endX = at(segCurve[segCurve.length - 1].along).toFixed(1);
      areaParts.push(`M${startX},${height} L${coords.join(' L')} L${endX},${height} Z`);
      lineParts.push(`M${coords.join(' L')}`);
    }

    const area = document.createElementNS(ns, 'path');
    area.setAttribute('class', 'area');
    area.setAttribute('fill', 'url(#slope-fill)');
    area.setAttribute('d', areaParts.join(' '));

    const areaFadeGrad = document.createElementNS(ns, 'linearGradient');
    areaFadeGrad.setAttribute('id', 'profile-area-fade');
    areaFadeGrad.setAttribute('x1', '0');
    areaFadeGrad.setAttribute('y1', '0');
    areaFadeGrad.setAttribute('x2', '0');
    areaFadeGrad.setAttribute('y2', '1');
    for (const [offset, cls] of [
      ['8%', 'area-fade-top'],
      ['58%', 'area-fade-mid'],
      ['100%', 'area-fade-bottom'],
    ]) {
      const stop = document.createElementNS(ns, 'stop');
      stop.setAttribute('offset', offset);
      stop.setAttribute('class', cls);
      areaFadeGrad.append(stop);
    }
    defs.append(areaFadeGrad);

    const areaFade = document.createElementNS(ns, 'path');
    areaFade.setAttribute('class', 'area-fade');
    areaFade.setAttribute('fill', 'url(#profile-area-fade)');
    areaFade.setAttribute('d', areaParts.join(' '));
    if (showSolar) {
      const addVerticalGrad = (id, stops) => {
        const grad = document.createElementNS(ns, 'linearGradient');
        grad.setAttribute('id', id);
        grad.setAttribute('x1', '0');
        grad.setAttribute('y1', '0');
        grad.setAttribute('x2', '0');
        grad.setAttribute('y2', '1');
        for (const [offset, cls] of stops) {
          const st = document.createElementNS(ns, 'stop');
          st.setAttribute('offset', offset);
          st.setAttribute('class', cls);
          grad.append(st);
        }
        defs.append(grad);
      };
      addVerticalGrad('profile-night-sky', [
        ['0%', 'solar-stop-night-top'],
        ['72%', 'solar-stop-night-mid'],
        ['100%', 'solar-stop-night-bot'],
      ]);
      addVerticalGrad('profile-twilight-sky', [
        ['0%', 'solar-stop-twilight-top'],
        ['100%', 'solar-stop-twilight-bot'],
      ]);
      const backdropGroup = document.createElementNS(ns, 'g');
      backdropGroup.setAttribute('class', 'profile-solar-backdrop');
      for (const spanItem of solar?.spans || []) {
        if (spanItem.phase === 'day') continue;
        const x1 = spanItem.fromRatio * width;
        const x2 = spanItem.toRatio * width;
        if (x2 - x1 < 0.5) continue;
        const rect = document.createElementNS(ns, 'rect');
        rect.setAttribute('class', `profile-solar-shade is-${spanItem.phase}`);
        rect.setAttribute('x', x1.toFixed(1));
        rect.setAttribute('y', '0');
        rect.setAttribute('width', (x2 - x1).toFixed(1));
        rect.setAttribute('height', String(height));
        rect.setAttribute('fill', spanItem.phase === 'night' ? 'url(#profile-night-sky)' : 'url(#profile-twilight-sky)');
        backdropGroup.append(rect);
      }
      svg.append(backdropGroup);
    }
    svg.append(area, areaFade);

    let imperialNow = isImperial();
    let distTicks = niceDistanceTicks(total, imperialNow);
    let eleTicks = niceElevationTicks(min, max, imperialNow);

    const gridGroup = document.createElementNS(ns, 'g');
    gridGroup.setAttribute('class', 'distance-grid');
    function populateGridLines() {
      gridGroup.replaceChildren();
      for (const tick of distTicks) {
        const tickLine = document.createElementNS(ns, 'line');
        tickLine.setAttribute('class', 'distance-grid-line');
        tickLine.setAttribute('x1', (width * tick.ratio).toFixed(1));
        tickLine.setAttribute('x2', (width * tick.ratio).toFixed(1));
        tickLine.setAttribute('y1', '0');
        tickLine.setAttribute('y2', String(height));
        gridGroup.append(tickLine);
      }
      for (const tick of eleTicks) {
        const y = yOf(tick.meters).toFixed(1);
        const eleLine = document.createElementNS(ns, 'line');
        eleLine.setAttribute('class', 'elevation-grid-line');
        eleLine.setAttribute('x1', '0');
        eleLine.setAttribute('x2', String(width));
        eleLine.setAttribute('y1', y);
        eleLine.setAttribute('y2', y);
        gridGroup.append(eleLine);
      }
    }
    populateGridLines();
    svg.append(gridGroup);

    let solarLinesGroup = null;
    if (showSolar && solar && solar.events.length > 0) {
      solarLinesGroup = document.createElementNS(ns, 'g');
      solarLinesGroup.setAttribute('class', 'profile-solar-lines');
      let lastRatio = -1;
      for (const ev of solar.events) {
        if (ev.kind === 'dawn') continue;
        if (ev.ratio - lastRatio < 0.02) continue;
        lastRatio = ev.ratio;
        const x = (ev.ratio * width).toFixed(1);
        const evLine = document.createElementNS(ns, 'line');
        evLine.setAttribute('class', `profile-solar-line is-${ev.kind}`);
        evLine.setAttribute('x1', x);
        evLine.setAttribute('x2', x);
        evLine.setAttribute('y1', '4');
        evLine.setAttribute('y2', String(height));
        solarLinesGroup.append(evLine);
      }
      svg.append(solarLinesGroup);
    }

    const line = document.createElementNS(ns, 'path');
    line.setAttribute('class', 'line');
    line.setAttribute('d', lineParts.join(' '));
    svg.append(line);

    let dayDividersGroup = null;
    if (days.length >= 2) {
      dayDividersGroup = document.createElementNS(ns, 'g');
      dayDividersGroup.setAttribute('class', 'profile-day-dividers');
      dayDividersGroup.style.display = 'none';
      for (const day of days) {
        if (day.boundaryRatio === null) continue;
        const x = (day.boundaryRatio * width).toFixed(1);
        const divLine = document.createElementNS(ns, 'line');
        divLine.setAttribute('class', 'profile-day-divider');
        divLine.setAttribute('x1', x);
        divLine.setAttribute('x2', x);
        divLine.setAttribute('y1', '0');
        divLine.setAttribute('y2', String(height));
        dayDividersGroup.append(divLine);
      }
      svg.append(dayDividersGroup);
    }

    if (breaks.length > 0) {
      const breakGroup = document.createElementNS(ns, 'g');
      breakGroup.setAttribute('class', 'profile-breaks');
      for (const brk of breaks) {
        const breakLine = document.createElementNS(ns, 'line');
        breakLine.setAttribute('class', 'profile-break-line');
        breakLine.setAttribute('x1', at(brk.fromAlong).toFixed(1));
        breakLine.setAttribute('y1', yOf(brk.fromEle).toFixed(1));
        breakLine.setAttribute('x2', at(brk.toAlong).toFixed(1));
        breakLine.setAttribute('y2', yOf(brk.toEle).toFixed(1));
        breakGroup.append(breakLine);
      }
      svg.append(breakGroup);
    }

    const splitFocusCasing = document.createElementNS(ns, 'path');
    splitFocusCasing.setAttribute('class', 'split-focus-casing');
    splitFocusCasing.style.display = 'none';
    const splitFocusLine = document.createElementNS(ns, 'path');
    splitFocusLine.setAttribute('class', 'split-focus-line');
    splitFocusLine.style.display = 'none';
    svg.append(splitFocusCasing, splitFocusLine);

    let heartGroup = null;
    if (heartRate && heartYOf) {
      heartGroup = document.createElementNS(ns, 'g');
      heartGroup.setAttribute('class', 'heart-rate-layer');
      for (const segment of heartRate.segments) {
        const values = seriesSamples(segment, width, (point) => point.heartRate);
        if (values.length < 2) continue;
        const path = document.createElementNS(ns, 'path');
        path.setAttribute('class', 'heart-line');
        path.setAttribute('d', values.map((point, index) => `${index === 0 ? 'M' : 'L'}`
          + `${at(point.along).toFixed(1)},${heartYOf(point.heartRate).toFixed(1)}`).join(' '));
        heartGroup.append(path);
      }
      const averageLine = document.createElementNS(ns, 'line');
      averageLine.setAttribute('class', 'heart-average-line');
      averageLine.setAttribute('x1', '0');
      averageLine.setAttribute('x2', String(width));
      averageLine.setAttribute('y1', heartYOf(heartRate.average).toFixed(1));
      averageLine.setAttribute('y2', heartYOf(heartRate.average).toFixed(1));
      heartGroup.append(averageLine);
      heartGroup.style.display = 'none';
      svg.append(heartGroup);
    }

    const chartLifecycle = new AbortController();
    const guide = el('div', 'guide');
    const dot = el('div', 'dot');
    const heartDot = el('div', 'heart-dot');
    guide.hidden = true;
    dot.hidden = true;
    heartDot.hidden = true;
    const chart = el('div', 'chart');
    let splitFocusData = null;
    const splitFocus = el('div', 'split-focus');
    splitFocus.hidden = true;
    const splitDimLeft = el('div', 'split-focus-dim left');
    const splitDimRight = el('div', 'split-focus-dim right');
    const splitBand = el('div', 'split-focus-band');
    splitFocus.append(splitDimLeft, splitDimRight, splitBand);
    const brushStats = el('div', 'brush-stats');
    brushStats.hidden = true;
    const brushStatsTag = el('span', 'brush-stats-tag');
    brushStatsTag.hidden = true;
    const brushStatsText = el('span', 'brush-stats-text');
    let brushCropHandler = null;
    const brushStatsCrop = el('button', 'brush-stats-crop');
    brushStatsCrop.type = 'button';
    brushStatsCrop.hidden = true;
    brushStatsCrop.append(iconElement('editor-crop', { size: 12 }));
    localized(brushStatsCrop, () => t('profile.cropSelection'), 'title');
    localized(brushStatsCrop, () => t('profile.cropSelection'), 'aria-label');
    brushStatsCrop.addEventListener('click', (event) => {
      event.stopPropagation();
      if (splitFocusData) brushCropHandler?.(splitFocusData.from, splitFocusData.to);
    });
    const brushStatsClose = el('button', 'brush-stats-close');
    brushStatsClose.type = 'button';
    brushStatsClose.append(iconElement('close', { size: 12 }));
    localized(brushStatsClose, () => t('profile.brushClear'), 'title');
    localized(brushStatsClose, () => t('profile.brushClear'), 'aria-label');
    brushStats.append(brushStatsTag, brushStatsText, brushStatsCrop, brushStatsClose);
    brushStats.addEventListener('pointerdown', (event) => event.stopPropagation());
    let brushClearHandler = null;
    brushStatsClose.addEventListener('click', (event) => {
      event.stopPropagation();
      brushClearHandler?.();
    });
    chart.append(svg, splitFocus, heartDot);

    let heartAxis = null;
    let heartAverage = null;
    if (heartRate && heartYOf) {
      heartAxis = el('div', 'heart-axis');
      heartAxis.append(
        localized(el('span', 'top'), () => `${heartRate.max} bpm`),
        localized(el('span', 'bottom'), () => `${heartRate.min} bpm`),
      );
      heartAxis.hidden = true;
      chart.append(heartAxis);
      heartAverage = localized(el('span', 'heart-average'), () =>
        t('profile.heartRateAverage', { rate: Math.round(heartRate.average) }));
      heartAverage.style.top = `${(heartYOf(heartRate.average) / height) * 100}%`;
      heartAverage.hidden = true;
      chart.append(heartAverage);
    }

    const gutter = el('div', 'gutter');
    gutter.append(
      localized(el('span', 'axis top'), () => formatElevation(max)),
      localized(el('span', 'axis bottom'), () => formatElevation(min)),
    );
    function populateElevationMidTicks() {
      for (const existing of gutter.querySelectorAll('.axis-mid')) existing.remove();
      for (const tick of eleTicks) {
        const mid = localized(el('span', 'axis-mid'), () => formatElevation(tick.meters));
        mid.style.top = `${((yOf(tick.meters) / height) * 100).toFixed(2)}%`;
        gutter.append(mid);
      }
    }
    populateElevationMidTicks();
    const plot = el('div', 'plot');
    plot.append(gutter, chart);

    const pins = [];
    const placedPins = [];
    const denseWaypoints = (gpx.waypoints?.length || 0) > 100;
    for (const waypoint of gpx.waypoints || []) {
      const near = sampleIndex.nearest(waypoint);
      if (!near) continue;
      const hasPhoto = photosOf(waypoint).length > 0;
      const across = near.along / Math.max(total, 1);
      const x = across * width;
      const y = yOf(near.ele);
      if (denseWaypoints && !hasPhoto
        && placedPins.some((other) => Math.hypot(other.x - x, other.y - y) < 4)) continue;
      placedPins.push({ x, y });
      const pin = el('span', hasPhoto ? 'pin photo' : 'pin');
      pin.style.left = `${across * 100}%`;
      pin.style.top = `${(yOf(near.ele) / height) * 100}%`;
      pin.hidden = !getPinsShown();
      localized(pin, () => waypoint.name || t('label.waypoint'), 'title');
      pins.push({ node: pin, point: waypoint });
      chart.append(pin);
    }
    setPins(pins);

    const highest = samples.reduce((best, sample) => (sample.ele > best.ele ? sample : best), samples[0]);
    const lowest = samples.reduce((best, sample) => (sample.ele < best.ele ? sample : best), samples[0]);
    /** @type {Array<[import('./types.js').ElevationSample, 'high' | 'low']>} */
    const extrema = [[highest, 'high'], [lowest, 'low']];
    for (const [sample, kind] of extrema) {
      const tag = localized(el('span', `extremum ${kind}`),
        () => t(kind === 'high' ? 'profile.high' : 'profile.low'), 'title');
      tag.append(localized(el('b'), () => formatElevation(sample.ele)));
      const across = sample.along / Math.max(total, 1);
      const down = yOf(sample.ele) / height;
      tag.style.left = `${(across * 100).toFixed(2)}%`;
      if (across < 0.05) tag.classList.add('left');
      else if (across > 0.95) tag.classList.add('right');
      if (kind === 'high' && down < 0.2) tag.classList.add('below');
      else if (kind === 'low' && down > 0.82) tag.classList.add('above');
      tag.style.top = `${(down * 100).toFixed(2)}%`;
      chart.append(tag);
    }

    chart.append(guide, dot);
    const value = el('b', 'ele');
    const heartRateValue = el('b', 'heart');
    const meta = el('span', 'meta');
    const readout = el('span', 'readout');
    heartRateValue.hidden = true;
    readout.append(value, heartRateValue, meta);
    readout.hidden = true;
    chart.append(readout);

    const label = el('div', 'label');
    const gradeItem = gradeLegend(steep);
    let heartEnabled = false;
    let heartToggle = null;
    if (heartRate) {
      heartToggle = el('button', 'profile-heart-toggle');
      heartToggle.type = 'button';
      heartToggle.dataset.profileHeart = 'toggle';
      heartToggle.setAttribute('aria-pressed', 'false');
      const title = () => t(heartEnabled ? 'profile.heartRateHide' : 'profile.heartRateShow');
      localized(heartToggle, title, 'title');
      localized(heartToggle, title, 'aria-label');
      heartToggle.append(
        iconElement('heart', { size: 14, className: 'profile-heart-icon' }),
      );
    }
    function focusBadgeText() {
      if (!splitFocusData) return '';
      const range = `${formatKmMark(splitFocusData.from)}\u2013${formatKmMark(splitFocusData.to)} ${t(isImperial() ? 'unit.mi' : 'unit.km')}`;
      if (splitFocusData.kind === 'climb') {
        return t('profile.climbLabel', { index: splitFocusData.index, range });
      }
      if (splitFocusData.kind === 'day') return '';
      if (splitFocusData.kind === 'brush') return range;
      return t('profile.splitFocus', { index: splitFocusData.index, range });
    }
    const splitBadge = localized(el('span', 'split-focus-badge'), focusBadgeText);
    splitBadge.hidden = true;
    localized(brushStatsTag, focusBadgeText);

    let climbsOpen = false;
    let activeClimbIndex = null;
    let climbSelectHandler = null;
    let climbToggle = null;
    let climbDrawer = null;
    const climbChips = new Map();
    let daysVisible = false;
    let activeDayIndex = null;
    let daySelectHandler = null;
    let daysToggle = null;
    let dayStrip = null;
    const dayPills = new Map();
    let setClimbsOpen = null;
    let setDaysOpen = null;
    let setPlaybackOpen = null;

    if (climbs.length > 0) {
      climbToggle = el('button', 'profile-climbs-toggle');
      climbToggle.type = 'button';
      climbToggle.dataset.profileClimbs = 'toggle';
      climbToggle.setAttribute('aria-expanded', 'false');
      localized(climbToggle, () => t('profile.climbsTitle'), 'title');
      localized(climbToggle, () => t('profile.climbsTitle'), 'aria-label');
      climbToggle.append(
        iconElement('climb-peak', { size: 14, className: 'profile-toggle-icon' }),
        el('span', 'profile-toggle-badge', String(climbs.length)),
      );
      label.append(climbToggle);
    }

    if (days.length >= 2) {
      daysToggle = el('button', 'profile-climbs-toggle profile-days-toggle');
      daysToggle.type = 'button';
      daysToggle.dataset.profileDays = 'toggle';
      daysToggle.setAttribute('aria-expanded', 'false');
      const daysTitle = () => t(daysVisible ? 'profile.daysHide' : 'profile.daysShow', { count: days.length });
      localized(daysToggle, daysTitle, 'title');
      localized(daysToggle, daysTitle, 'aria-label');
      daysToggle.append(
        iconElement('stage-calendar', { size: 14, className: 'profile-toggle-icon' }),
        el('span', 'profile-toggle-badge', String(days.length)),
      );
      label.append(daysToggle);

      const maxDayDist = Math.max(...days.map((d) => d.distanceMeters), 1);
      dayStrip = el('div', 'climb-drawer profile-day-strip');
      dayStrip.hidden = true;
      for (const day of days) {
        const pill = el('button', 'climb-chip day-chip');
        pill.type = 'button';
        pill.dataset.dayIndex = String(day.index);
        pill.setAttribute('aria-pressed', 'false');
        const buildDayTip = () => {
          const parts = [
            t('profile.dayLabel', { index: day.index }) + (day.dateLabel ? ` (${day.dateLabel})` : ''),
            formatDistance(day.distanceMeters),
            `▲ ${formatElevation(day.ascentMeters)}`,
            `▼ ${formatElevation(day.descentMeters)}`,
          ];
          if (day.durationSeconds) parts.push(formatTimer(day.durationSeconds));
          if (day.endCampName) parts.push(t('profile.dayCamp', { name: day.endCampName }));
          return parts.join(' · ');
        };
        localized(pill, buildDayTip, 'title');
        localized(pill, buildDayTip, 'aria-label');
        pill.append(
          el('span', 'climb-chip-index', `D${day.index}`),
          localized(el('span', 'climb-chip-ascent'), () => formatDistance(day.distanceMeters)),
        );
        const descentDominates = day.descentMeters >= 150 && day.descentMeters >= day.ascentMeters * 1.5;
        if (descentDominates) {
          pill.append(localized(el('span', 'climb-chip-dist is-descent'), () => `-${formatElevation(day.descentMeters)}`));
        } else if (day.ascentMeters > 0) {
          pill.append(localized(el('span', 'climb-chip-dist'), () => `+${formatElevation(day.ascentMeters)}`));
        } else if (day.descentMeters > 0) {
          pill.append(localized(el('span', 'climb-chip-dist is-descent'), () => `-${formatElevation(day.descentMeters)}`));
        }
        if (day.endCampName) {
          pill.append(el('span', 'day-chip-camp', day.endCampName));
        }
        const barTrack = el('span', 'climb-chip-bar');
        barTrack.setAttribute('aria-hidden', 'true');
        const barFill = el('span', 'climb-chip-bar-fill is-day');
        barFill.style.width = `${Math.max(12, Math.round((day.distanceMeters / maxDayDist) * 100))}%`;
        barTrack.append(barFill);
        pill.append(barTrack);

        pill.addEventListener('click', () => {
          const next = activeDayIndex === day.index ? null : day;
          daySelectHandler?.(next);
        });
        dayPills.set(day.index, pill);
        dayStrip.append(pill);
      }

      setDaysOpen = (next, { notify = true } = {}) => {
        const target = Boolean(next);
        if (target === daysVisible) return;
        if (target && collapsed) setCollapsed(false, { instant: true });
        if (target && climbsOpen) setClimbsOpen?.(false, { notify: false });
        if (target && playbackOpen) {
          playbackHandlers.onPause?.();
          setPlaybackOpen?.(false, { notify: false });
        }
        daysVisible = target;
        dayStrip.hidden = !daysVisible;
        if (dayDividersGroup) dayDividersGroup.style.display = daysVisible ? '' : 'none';
        if (solarLinesGroup) solarLinesGroup.style.display = daysVisible ? 'none' : '';
        daysToggle.classList.toggle('active', daysVisible);
        daysToggle.setAttribute('aria-expanded', String(daysVisible));
        const nextTitle = daysTitle();
        daysToggle.title = nextTitle;
        daysToggle.setAttribute('aria-label', nextTitle);
        if (!daysVisible && activeDayIndex !== null) {
          daySelectHandler?.(null);
        }
        if (notify) {
          document.documentElement.style.setProperty('--profile-height', `${box.offsetHeight}px`);
          onLayoutChange?.();
        }
      };

      daysToggle.addEventListener('click', () => setDaysOpen(!daysVisible));
    }

    let noteOff = false;
    let noteVe = 3;
    const veString = () => (noteVe >= 10 ? String(Math.round(noteVe)) : noteVe.toFixed(1));
    const scaleNote = localized(el('span', 'scale'), () => (noteOff ? `×${veString()}` : ''));
    localized(scaleNote, () => (noteOff ? t('profile.scale', { n: veString() }) : ''), 'title');
    scaleNote.hidden = true;
    let collapsed = false;
    const collapseButton = el('button', 'profile-collapse-toggle');
    collapseButton.type = 'button';
    collapseButton.dataset.profileCollapse = 'toggle';
    collapseButton.setAttribute('aria-expanded', 'true');
    const collapseTitle = () => t(collapsed ? 'profile.expandTitle' : 'profile.collapseTitle');
    localized(collapseButton, collapseTitle, 'title');
    localized(collapseButton, collapseTitle, 'aria-label');
    collapseButton.append(iconElement('chevron-down', { size: 12, className: 'profile-collapse-icon' }));
    /** @type {Record<string, ((...args: any[]) => any) | null>} */
    let playbackHandlers = {
      onToggle: null,
      onPause: null,
      onRestart: null,
      onShuttleReverse: null,
      onShuttleForward: null,
      onScrubStart: null,
      onScrub: null,
      onScrubEnd: null,
      onCycleSpeed: null,
      onToggleLoop: null,
      onToggleFollow: null,
      onSelectMarkerStyle: null,
      onStop: null,
    };
    let playbackState = {
      status: 'idle',
      canPlay: false,
      speed: 1,
      direction: 1,
      loop: false,
      follow: true,
      distanceMeters: 0,
      totalDistanceMeters: total,
    };
    let playbackOpen = false;
    let prevPlaybackActive = false;
    let playbackSliderDragging = false;
    let playbackScrubPointerId = null;
    let playbackLastFrame = { ele: null, grade: null, time: null };
    const playbackHasEle = samples.some((s) => Number.isFinite(s?.ele));

    const playbackToggle = el('button', 'profile-climbs-toggle profile-playback-toggle');
    playbackToggle.type = 'button';
    playbackToggle.dataset.playback = 'toggle';
    playbackToggle.hidden = true;
    playbackToggle.setAttribute('aria-expanded', 'false');
    playbackToggle.append(
      iconElement('play', { size: 14, className: 'profile-toggle-icon' }),
    );
    label.append(playbackToggle);

    const playbackDrawer = el('div', 'climb-drawer playback-drawer');
    playbackDrawer.hidden = true;

    const pbTransportGroup = el('div', 'playback-group');
    const pbRestartBtn = el('button', 'playback-btn is-icon');
    pbRestartBtn.type = 'button';
    pbRestartBtn.dataset.playback = 'restart';
    pbRestartBtn.append(iconElement('skip-start', { size: 12 }));
    localized(pbRestartBtn, () => t('playback.restartTitle'), 'title');
    localized(pbRestartBtn, () => t('playback.restartTitle'), 'aria-label');

    const pbShuttleCapsule = el('div', 'playback-shuttle-capsule');
    const pbRevBtn = el('button', 'playback-btn is-icon is-shuttle');
    pbRevBtn.type = 'button';
    pbRevBtn.dataset.playback = 'shuttle-reverse';
    pbRevBtn.setAttribute('aria-pressed', 'false');
    pbRevBtn.append(iconElement('step-back', { size: 12 }));
    localized(pbRevBtn, () => t('playback.shuttleReverseTitle'), 'title');
    localized(pbRevBtn, () => t('playback.shuttleReverseTitle'), 'aria-label');

    const pbPlayBtn = el('button', 'playback-btn is-primary is-shuttle');
    pbPlayBtn.type = 'button';
    pbPlayBtn.dataset.playback = 'dock-toggle';
    pbPlayBtn.append(iconElement('play', { size: 12 }));

    const pbFwdBtn = el('button', 'playback-btn is-icon is-shuttle');
    pbFwdBtn.type = 'button';
    pbFwdBtn.dataset.playback = 'shuttle-forward';
    pbFwdBtn.setAttribute('aria-pressed', 'false');
    pbFwdBtn.append(iconElement('step-forward', { size: 12 }));
    localized(pbFwdBtn, () => t('playback.shuttleForwardTitle'), 'title');
    localized(pbFwdBtn, () => t('playback.shuttleForwardTitle'), 'aria-label');
    pbShuttleCapsule.append(pbRevBtn, pbPlayBtn, pbFwdBtn);
    pbTransportGroup.append(pbRestartBtn, pbShuttleCapsule);

    const pbScrubTrack = el('div', 'playback-scrub');
    pbScrubTrack.setAttribute('role', 'slider');
    pbScrubTrack.setAttribute('tabindex', '0');
    pbScrubTrack.setAttribute('aria-valuemin', '0');
    pbScrubTrack.setAttribute('aria-valuemax', '100');
    pbScrubTrack.setAttribute('aria-valuenow', '0');
    localized(pbScrubTrack, () => t('playback.scrubLabel'), 'aria-label');
    const pbScrubRail = el('div', 'playback-scrub-rail');
    const pbScrubFill = el('div', 'playback-scrub-fill');
    const pbScrubThumbTrack = el('div', 'playback-scrub-thumb-track');
    const pbScrubThumb = el('div', 'playback-scrub-thumb');
    pbScrubRail.append(pbScrubFill);
    pbScrubThumbTrack.append(pbScrubThumb);
    pbScrubTrack.append(pbScrubRail, pbScrubThumbTrack);

    const pbTelemetry = el('span', 'playback-telemetry');
    const pbDistCur = el('span', 'playback-dist-cur');
    const pbDistSep = el('span', 'playback-dist-sep', '/');
    const pbDistTotal = el('span', 'playback-dist-total');
    const pbTeleSep = el('span', 'playback-sep playback-tele-sep');
    pbTeleSep.hidden = !playbackHasEle;
    const pbEleWrap = el('span', 'playback-ele-wrap');
    pbEleWrap.hidden = !playbackHasEle;
    const pbGradeBadge = el('span', 'playback-grade-badge');
    pbGradeBadge.hidden = !playbackHasEle;
    const pbTimeSlot = el('span', 'playback-time-slot');
    pbTelemetry.append(pbDistCur, pbDistSep, pbDistTotal, pbTeleSep, pbEleWrap, pbGradeBadge, pbTimeSlot);

    const pbModeGroup = el('div', 'playback-group');
    const pbSpeedBtn = el('button', 'playback-btn playback-speed', '1×');
    pbSpeedBtn.type = 'button';
    pbSpeedBtn.dataset.playback = 'speed';
    localized(pbSpeedBtn, () => t('playback.speedTitle'), 'title');
    localized(pbSpeedBtn, () => t('playback.speedTitle'), 'aria-label');

    const pbLoopBtn = el('button', 'playback-btn playback-mode-btn');
    pbLoopBtn.type = 'button';
    pbLoopBtn.dataset.playback = 'loop';
    pbLoopBtn.setAttribute('aria-pressed', 'false');
    pbLoopBtn.append(
      iconElement('repeat', { size: 12 }),
      localized(el('span', 'playback-btn-label'), () => t('playback.loop')),
    );

    const pbFollowBtn = el('button', 'playback-btn playback-mode-btn');
    pbFollowBtn.type = 'button';
    pbFollowBtn.dataset.playback = 'follow';
    pbFollowBtn.setAttribute('aria-pressed', 'false');
    pbFollowBtn.append(
      iconElement('follow', { size: 12 }),
      localized(el('span', 'playback-btn-label'), () => t('playback.follow')),
    );

    let playbackMarkerStyle = getSavedPlaybackMarkerStyle();
    let markerMenuOpen = false;
    const pbMarkerBtn = el('button', 'playback-btn is-icon playback-marker-btn');
    pbMarkerBtn.type = 'button';
    pbMarkerBtn.dataset.playback = 'marker-style';
    pbMarkerBtn.setAttribute('aria-expanded', 'false');
    pbMarkerBtn.setAttribute('aria-haspopup', 'menu');
    localized(pbMarkerBtn, () => t('playback.markerTitle'), 'title');
    localized(pbMarkerBtn, () => t('playback.markerTitle'), 'aria-label');

    const pbMarkerMenu = el('div', 'playback-marker-menu');
    pbMarkerMenu.hidden = true;
    pbMarkerMenu.setAttribute('role', 'menu');
    /** @type {((styleId: string, opts?: any) => string) | null} */
    let renderMarkerHtml = null;
    let markerModulePromise = null;
    const pbMarkerPreviews = new Map();
    const pbMarkerOptions = new Map();
    function ensureMarkerRenderer() {
      if (renderMarkerHtml) return Promise.resolve(renderMarkerHtml);
      if (!markerModulePromise) {
        markerModulePromise = import('./playback-marker.js').then((mod) => {
          renderMarkerHtml = mod.playbackMarkerHtml;
          for (const [id, previewEl] of pbMarkerPreviews.entries()) {
            previewEl.innerHTML = renderMarkerHtml(id, { size: 24, staticPreview: true });
          }
          pbMarkerBtn.innerHTML = renderMarkerHtml(playbackMarkerStyle, { size: 17, staticPreview: true });
          return renderMarkerHtml;
        }).catch(() => {
          markerModulePromise = null;
          return null;
        });
      }
      return markerModulePromise;
    }
    for (const styleItem of PLAYBACK_MARKER_STYLES) {
      const opt = el('button', 'playback-marker-option');
      opt.type = 'button';
      opt.setAttribute('role', 'menuitemradio');
      opt.dataset.markerStyle = styleItem.id;
      const preview = el('span', 'playback-marker-preview');
      pbMarkerPreviews.set(styleItem.id, preview);
      const optLabel = localized(el('span', 'playback-marker-name'), () => t(styleItem.labelKey));
      opt.append(preview, optLabel);
      opt.addEventListener('click', () => {
        setMarkerStyleUi(styleItem.id);
        playbackHandlers.onSelectMarkerStyle?.(styleItem.id);
        closeMarkerMenu();
      });
      pbMarkerOptions.set(styleItem.id, opt);
      pbMarkerMenu.append(opt);
    }

    function setMarkerStyleUi(styleId) {
      playbackMarkerStyle = normalizePlaybackMarkerStyle(styleId);
      if (renderMarkerHtml) {
        pbMarkerBtn.innerHTML = renderMarkerHtml(playbackMarkerStyle, { size: 17, staticPreview: true });
      } else if (playbackOpen) {
        ensureMarkerRenderer();
      }
      for (const [id, opt] of pbMarkerOptions.entries()) {
        const active = id === playbackMarkerStyle;
        opt.classList.toggle('selected', active);
        opt.setAttribute('aria-checked', String(active));
      }
    }

    function positionMarkerMenu() {
      const rect = pbMarkerBtn.getBoundingClientRect();
      const menuWidth = pbMarkerMenu.offsetWidth || 264;
      const left = Math.max(10, Math.min(window.innerWidth - menuWidth - 10, rect.right - menuWidth));
      pbMarkerMenu.style.left = `${Math.round(left)}px`;
      pbMarkerMenu.style.bottom = `${Math.round(window.innerHeight - rect.top + 8)}px`;
    }

    function closeMarkerMenu() {
      if (!markerMenuOpen) return;
      markerMenuOpen = false;
      pbMarkerMenu.hidden = true;
      pbMarkerBtn.classList.remove('active');
      pbMarkerBtn.setAttribute('aria-expanded', 'false');
    }

    function openMarkerMenu() {
      if (markerMenuOpen) return;
      if (!pbMarkerMenu.isConnected) document.body.append(pbMarkerMenu);
      markerMenuOpen = true;
      pbMarkerMenu.hidden = false;
      pbMarkerBtn.classList.add('active');
      pbMarkerBtn.setAttribute('aria-expanded', 'true');
      positionMarkerMenu();
    }

    pbMarkerBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      if (markerMenuOpen) closeMarkerMenu();
      else openMarkerMenu();
    });
    document.addEventListener('pointerdown', (event) => {
      if (!markerMenuOpen) return;
      const target = event.target;
      if (target instanceof Node && (pbMarkerMenu.contains(target) || pbMarkerBtn.contains(target))) return;
      closeMarkerMenu();
    }, { signal: chartLifecycle.signal });
    window.addEventListener('resize', closeMarkerMenu, { signal: chartLifecycle.signal });
    setMarkerStyleUi(playbackMarkerStyle);
    pbModeGroup.append(pbSpeedBtn, pbLoopBtn, pbFollowBtn, pbMarkerBtn);

    playbackDrawer.append(
      pbTransportGroup,
      el('span', 'playback-sep'),
      pbScrubTrack,
      pbTelemetry,
      el('span', 'playback-sep'),
      pbModeGroup,
    );

    let lastScrubKey = '';
    let lastScrubAria = '';
    const setScrubVisual = (ratio) => {
      const clamped = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
      const key = clamped.toFixed(4);
      if (key !== lastScrubKey) {
        lastScrubKey = key;
        pbScrubFill.style.transform = `scaleX(${key})`;
        pbScrubThumbTrack.style.transform = `translate3d(${(clamped * 100).toFixed(3)}%, 0, 0)`;
      }
      const ariaVal = String(Math.round(clamped * 100));
      if (ariaVal !== lastScrubAria) {
        lastScrubAria = ariaVal;
        pbScrubTrack.setAttribute('aria-valuenow', ariaVal);
      }
    };
    /** @type {DOMRect | null} */
    let pbScrubRect = null;
    let pbScrubFrame = 0;
    /** @type {number | null} */
    let queuedPbScrubRatio = null;
    const cancelPbScrubFrame = () => {
      if (pbScrubFrame) {
        cancelAnimationFrame(pbScrubFrame);
        pbScrubFrame = 0;
      }
      queuedPbScrubRatio = null;
    };
    /** @param {PointerEvent} event @param {DOMRect | null} [cachedRect] */
    const ratioFromScrubPointer = (event, cachedRect = null) => {
      const rect = cachedRect && cachedRect.width > 0 ? cachedRect : pbScrubTrack.getBoundingClientRect();
      if (!(rect.width > 0)) return 0;
      return Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    };

    pbScrubTrack.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      playbackSliderDragging = true;
      playbackScrubPointerId = event.pointerId;
      pbScrubRect = pbScrubTrack.getBoundingClientRect();
      pbScrubTrack.classList.add('is-dragging');
      pbScrubTrack.setPointerCapture?.(event.pointerId);
      playbackHandlers.onScrubStart?.();
      const ratio = ratioFromScrubPointer(event, pbScrubRect);
      setScrubVisual(ratio);
      playbackHandlers.onScrub?.(ratio);
    });
    pbScrubTrack.addEventListener('pointermove', (event) => {
      if (!playbackSliderDragging || event.pointerId !== playbackScrubPointerId) return;
      const ratio = ratioFromScrubPointer(event, pbScrubRect);
      setScrubVisual(ratio);
      queuedPbScrubRatio = ratio;
      if (!pbScrubFrame) {
        pbScrubFrame = requestAnimationFrame(() => {
          pbScrubFrame = 0;
          if (playbackSliderDragging && queuedPbScrubRatio !== null) {
            playbackHandlers.onScrub?.(queuedPbScrubRatio);
          }
          queuedPbScrubRatio = null;
        });
      }
    });
    const finishPbSliderDrag = (event) => {
      if (!playbackSliderDragging) return;
      if (event && playbackScrubPointerId !== null && event.pointerId !== playbackScrubPointerId) return;
      const finalRatio = queuedPbScrubRatio;
      playbackSliderDragging = false;
      playbackScrubPointerId = null;
      pbScrubRect = null;
      cancelPbScrubFrame();
      pbScrubTrack.classList.remove('is-dragging');
      if (finalRatio !== null) playbackHandlers.onScrub?.(finalRatio);
      playbackHandlers.onScrubEnd?.();
    };
    pbScrubTrack.addEventListener('pointerup', finishPbSliderDrag);
    pbScrubTrack.addEventListener('pointercancel', finishPbSliderDrag);
    pbScrubTrack.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      const curRatio = playbackState.totalDistanceMeters > 0
        ? playbackState.distanceMeters / playbackState.totalDistanceMeters
        : 0;
      const nextRatio = Math.max(0, Math.min(1, curRatio + (event.key === 'ArrowRight' ? 0.02 : -0.02)));
      setScrubVisual(nextRatio);
      playbackHandlers.onScrub?.(nextRatio);
    });

    pbRestartBtn.addEventListener('click', () => playbackHandlers.onRestart?.());
    pbRevBtn.addEventListener('click', () => playbackHandlers.onShuttleReverse?.());
    pbPlayBtn.addEventListener('click', () => playbackHandlers.onToggle?.());
    pbFwdBtn.addEventListener('click', () => playbackHandlers.onShuttleForward?.());
    pbSpeedBtn.addEventListener('click', () => playbackHandlers.onCycleSpeed?.());
    pbLoopBtn.addEventListener('click', () => playbackHandlers.onToggleLoop?.());
    pbFollowBtn.addEventListener('click', () => playbackHandlers.onToggleFollow?.());

    const pad2 = (n) => String(n).padStart(2, '0');
    let lastDistCurText = '';
    let lastDistTotalText = '';
    let lastEleText = '';
    let lastGradeText = '';
    let lastGradeBand = '';
    let lastTimeText = '';
    function updatePlaybackTelemetry(dist, totalMeters, frameMeta = playbackLastFrame) {
      const safeTotal = Number.isFinite(totalMeters) && totalMeters > 0 ? totalMeters : total;
      const safeDist = Number.isFinite(dist) ? Math.max(0, Math.min(safeTotal, dist)) : 0;
      const ratio = safeTotal > 0 ? safeDist / safeTotal : 0;
      const distCurText = formatDistance(safeDist);
      if (distCurText !== lastDistCurText) {
        lastDistCurText = distCurText;
        pbDistCur.textContent = distCurText;
      }
      const distTotalText = formatDistance(safeTotal);
      if (distTotalText !== lastDistTotalText) {
        lastDistTotalText = distTotalText;
        pbDistTotal.textContent = distTotalText;
      }
      if (playbackHasEle) {
        const ele = frameMeta?.ele;
        const eleText = Number.isFinite(ele) ? formatElevation(ele) : '—';
        if (eleText !== lastEleText) {
          lastEleText = eleText;
          pbEleWrap.textContent = eleText;
        }
        const grade = frameMeta?.grade;
        let gradeText = '0%';
        let gradeBand = 'easy';
        if (typeof grade === 'number' && Number.isFinite(grade)) {
          const pct = Math.round(grade * 100);
          const absPct = Math.abs(pct);
          gradeText = `${pct > 0 ? '+' : ''}${pct}%`;
          gradeBand = absPct >= 12 ? 'steep' : (absPct >= 6 ? 'mod' : 'easy');
        }
        if (gradeText !== lastGradeText) {
          lastGradeText = gradeText;
          pbGradeBadge.textContent = gradeText;
        }
        if (gradeBand !== lastGradeBand) {
          lastGradeBand = gradeBand;
          pbGradeBadge.classList.toggle('is-steep', gradeBand === 'steep');
          pbGradeBadge.classList.toggle('is-mod', gradeBand === 'mod');
          pbGradeBadge.classList.toggle('is-easy', gradeBand === 'easy');
        }
      }
      /** @type {any} */
      const frameTime = frameMeta?.time;
      const timeText = frameTime instanceof Date && !Number.isNaN(frameTime.getTime())
        ? `${pad2(frameTime.getHours())}:${pad2(frameTime.getMinutes())}`
        : `${Math.round(ratio * 100)}%`;
      if (timeText !== lastTimeText) {
        lastTimeText = timeText;
        pbTimeSlot.textContent = timeText;
      }
      if (!playbackSliderDragging) {
        setScrubVisual(ratio);
      }
    }

    setPlaybackOpen = (next, { notify = true, expandProfile = false } = {}) => {
      const target = Boolean(next);
      if (target && expandProfile && collapsed) setCollapsed(false, { instant: true });
      if (target === playbackOpen) return;
      if (target && climbsOpen) setClimbsOpen?.(false, { notify: false });
      if (target && daysVisible) setDaysOpen?.(false, { notify: false });
      playbackOpen = target;
      if (playbackOpen) ensureMarkerRenderer();
      if (!playbackOpen) closeMarkerMenu();
      playbackDrawer.hidden = !playbackOpen;
      playbackToggle.classList.toggle('active', playbackOpen);
      playbackToggle.setAttribute('aria-expanded', String(playbackOpen));
      if (notify && !collapsed) {
        document.documentElement.style.setProperty('--profile-height', `${box.offsetHeight}px`);
        onLayoutChange?.();
      }
    };

    playbackToggle.addEventListener('click', () => {
      if (playbackOpen && !collapsed) {
        playbackHandlers.onStop?.();
        setPlaybackOpen(false);
      } else {
        setPlaybackOpen(true, { expandProfile: true });
        if (playbackState.status === 'idle') playbackHandlers.onToggle?.();
      }
    });

    let lastPlayIconPlaying = null;
    function syncPlaybackUi() {
      const { status, canPlay, speed, direction, loop, follow, followHolding, distanceMeters, totalDistanceMeters } = playbackState;
      const isPlaying = status === 'playing';
      const isActive = status !== 'idle' && canPlay;
      const isFollowOn = Boolean(follow && isActive);
      const isFollowHold = Boolean(isFollowOn && followHolding);
      const atEnd = direction >= 0 && totalDistanceMeters > 0 && distanceMeters >= totalDistanceMeters - 0.5;
      playbackToggle.hidden = !canPlay;
      const toggleTitle = t(playbackOpen ? 'playback.stopTitle' : 'playback.playTitle');
      playbackToggle.title = toggleTitle;
      playbackToggle.setAttribute('aria-label', toggleTitle);
      playbackToggle.classList.toggle('is-follow-active', isFollowOn);
      playbackToggle.classList.toggle('is-follow-holding', isFollowHold);

      if ((isPlaying || (isActive && !prevPlaybackActive)) && !playbackOpen) {
        setPlaybackOpen?.(true, { expandProfile: false });
      } else if (!isActive && playbackOpen) {
        setPlaybackOpen?.(false);
      }
      prevPlaybackActive = isActive;

      const isReversing = isPlaying && direction < 0;
      const isFastForward = isPlaying && direction >= 0 && (speed || 1) > 1;
      pbRevBtn.classList.toggle('is-rev-active', isReversing);
      pbRevBtn.setAttribute('aria-pressed', String(isReversing));
      if (isPlaying !== lastPlayIconPlaying) {
        lastPlayIconPlaying = isPlaying;
        pbPlayBtn.replaceChildren(iconElement(isPlaying ? 'pause' : 'play', { size: 12 }));
      }
      pbPlayBtn.classList.toggle('active', isPlaying && !isReversing && !isFastForward);
      pbPlayBtn.classList.toggle('is-follow-active', isFollowOn && !isReversing);
      pbPlayBtn.classList.toggle('is-follow-holding', isFollowHold && !isReversing);
      pbPlayBtn.setAttribute('aria-pressed', String(isPlaying));
      const playTitle = t(isPlaying ? 'playback.pauseTitle' : (atEnd ? 'playback.replayTitle' : 'playback.playTitle'));
      pbPlayBtn.title = playTitle;
      pbPlayBtn.setAttribute('aria-label', playTitle);
      pbFwdBtn.classList.toggle('active', isFastForward);
      pbFwdBtn.setAttribute('aria-pressed', String(isFastForward));

      const speedPrefix = direction < 0 ? '-' : '';
      pbSpeedBtn.textContent = `${speedPrefix}${speed || 1}×`;

      pbLoopBtn.classList.toggle('active', Boolean(loop));
      pbLoopBtn.setAttribute('aria-pressed', String(Boolean(loop)));
      const loopTitle = t(loop ? 'playback.loopOnTitle' : 'playback.loopOffTitle');
      pbLoopBtn.title = loopTitle;
      pbLoopBtn.setAttribute('aria-label', loopTitle);

      pbFollowBtn.classList.toggle('active', Boolean(follow));
      pbFollowBtn.classList.toggle('is-follow-active', Boolean(follow));
      pbFollowBtn.classList.toggle('is-follow-holding', isFollowHold);
      pbFollowBtn.setAttribute('aria-pressed', String(Boolean(follow)));
      const followTitle = t(follow ? 'playback.followOnTitle' : 'playback.followOffTitle');
      pbFollowBtn.title = followTitle;
      pbFollowBtn.setAttribute('aria-label', followTitle);

      if (isActive) {
        updatePlaybackTelemetry(distanceMeters, totalDistanceMeters, playbackLastFrame);
      }
    }
    localized(playbackToggle, () => {
      syncPlaybackUi();
      return t(playbackOpen ? 'playback.stopTitle' : 'playback.playTitle');
    }, 'title');

    const headRight = el('span', 'profile-head-right');
    headRight.append(gradeItem, scaleNote, collapseButton);
    if (heartToggle) label.append(heartToggle);
    label.append(splitBadge, brushStats, headRight);

    function setHeartEnabled(enabled) {
      if (!heartRate || !heartGroup || !heartAxis || !heartToggle) return;
      heartEnabled = enabled;
      heartGroup.style.display = enabled ? '' : 'none';
      heartAxis.hidden = !enabled;
      heartAverage.hidden = !enabled;
      heartDot.hidden = true;
      heartRateValue.hidden = true;
      heartToggle.classList.toggle('active', enabled);
      heartToggle.setAttribute('aria-pressed', String(enabled));
      const title = t(enabled ? 'profile.heartRateHide' : 'profile.heartRateShow');
      heartToggle.title = title;
      heartToggle.setAttribute('aria-label', title);
    }

    if (heartToggle) {
      heartToggle.addEventListener('click', () => setHeartEnabled(!heartEnabled));
    }

    const formatNiceDistanceTick = (tick) => {
      if (isImperial() !== imperialNow) return formatDistance(tick.meters);
      const num = Math.abs(tick.value - Math.round(tick.value)) < 0.005
        ? String(Math.round(tick.value))
        : tick.value.toFixed(2).replace(/\.?0+$/, '');
      if (tick.useSmallUnit) return `${num} ${t(imperialNow ? 'unit.ft' : 'unit.m')}`;
      return `${num} ${t(imperialNow ? 'unit.mi' : 'unit.km')}`;
    };
    const distanceAxis = el('div', 'distance-axis');
    distanceAxis.setAttribute('aria-hidden', 'true');
    if (showSolar && solar) {
      distanceAxis.classList.add('has-solar-band');
      const phaseColor = {
        night: 'var(--solar-night)',
        dawn: 'var(--solar-twilight)',
        day: 'var(--solar-day)',
        dusk: 'var(--solar-dusk)',
      };
      const stops = [];
      const feather = 0.65;
      for (let i = 0; i < solar.spans.length; i += 1) {
        const spanItem = solar.spans[i];
        const c = phaseColor[spanItem.phase] || phaseColor.day;
        const rawFrom = spanItem.fromRatio * 100;
        const rawTo = spanItem.toRatio * 100;
        const widthPct = rawTo - rawFrom;
        const inset = Math.min(feather, widthPct * 0.28);
        const startPct = i === 0 ? rawFrom : rawFrom + inset;
        const endPct = i === solar.spans.length - 1 ? rawTo : rawTo - inset;
        stops.push(`${c} ${startPct.toFixed(2)}%`, `${c} ${Math.max(startPct, endPct).toFixed(2)}%`);
      }
      const solarBand = el('div', 'solar-band');
      if (stops.length > 0) {
        solarBand.style.background = `linear-gradient(90deg, ${stops.join(', ')})`;
      }
      const solarAnchor = points.find((pt) => Number.isFinite(pt?.lon)) || null;
      const solarLon = solarAnchor?.lon ?? null;
      const solarLat = solarAnchor && Number.isFinite(solarAnchor.lat) ? solarAnchor.lat : null;
      let lastDotRatio = -1;
      for (const ev of solar.events) {
        if (ev.kind === 'dawn') continue;
        if (ev.ratio - lastDotRatio < 0.02) continue;
        lastDotRatio = ev.ratio;
        const dotEl = el('span', `solar-band-dot is-${ev.kind}`);
        dotEl.style.left = `${(ev.ratio * 100).toFixed(2)}%`;
        const evTz = formatSunTzLabel(solarLon, ev.time, solarLat ?? undefined);
        const evClock = `${formatSunClock(ev.time, solarLon, solarLat ?? undefined)}${evTz ? ` ${evTz}` : ''}`;
        localized(dotEl, () => `${t(`sun.${ev.kind}`, { time: evClock })} · ${formatDistance(ev.along)}`, 'title');
        solarBand.append(dotEl);
      }
      distanceAxis.append(solarBand);
    }
    function populateDistanceTicks() {
      for (const existing of distanceAxis.querySelectorAll('.distance-tick')) existing.remove();
      for (const tick of distTicks) {
        const node = localized(el('span', 'distance-tick'), () => formatNiceDistanceTick(tick));
        node.style.left = `${(tick.ratio * 100).toFixed(2)}%`;
        distanceAxis.append(node);
      }
    }
    populateDistanceTicks();

    let mobileDetailMode = false;

    function computeDetailWidth() {
      const vpW = Math.max(260, scrollViewport.clientWidth || 320);
      const densityW = Math.round((total / 1000) * 34);
      return Math.max(Math.round(vpW * 1.75), Math.min(1800, densityW));
    }

    function detailTickTarget(canvasW) {
      return Math.max(5, Math.min(14, Math.round(canvasW / 90)));
    }

    function refreshUnits() {
      imperialNow = isImperial();
      const targetTicks = mobileDetailMode ? detailTickTarget(computeDetailWidth()) : 3.5;
      distTicks = niceDistanceTicks(total, imperialNow, targetTicks);
      eleTicks = niceElevationTicks(min, max, imperialNow);
      populateGridLines();
      populateElevationMidTicks();
      populateDistanceTicks();
      positionSplitFocus();
      if (playbackState.status !== 'idle') {
        updatePlaybackTelemetry(playbackState.distanceMeters, playbackState.totalDistanceMeters, playbackLastFrame);
      }
    }

    const attachDrawerScroll = (drawer) => {
      drawer.addEventListener('wheel', (event) => {
        if (drawer.scrollWidth <= drawer.clientWidth) return;
        const delta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
        if (!delta) return;
        event.preventDefault();
        event.stopPropagation();
        drawer.scrollLeft += delta;
      }, { passive: false });
      let dragPointerId = null;
      let dragStartX = 0;
      let dragStartScroll = 0;
      let dragged = false;
      let suppressClick = false;
      let suppressClickTimer = 0;
      chartLifecycle.signal.addEventListener('abort', () => {
        if (suppressClickTimer) {
          clearTimeout(suppressClickTimer);
          suppressClickTimer = 0;
        }
      }, { once: true });
      drawer.addEventListener('pointerdown', (event) => {
        if (event.button !== 0 || event.pointerType === 'touch') return;
        event.stopPropagation();
        dragPointerId = event.pointerId;
        dragStartX = event.clientX;
        dragStartScroll = drawer.scrollLeft;
        dragged = false;
        suppressClick = false;
      });
      window.addEventListener('pointermove', (event) => {
        if (event.pointerId !== dragPointerId) return;
        const dx = event.clientX - dragStartX;
        if (!dragged && Math.abs(dx) < 4) return;
        if (!dragged) {
          dragged = true;
          drawer.classList.add('dragging');
        }
        drawer.scrollLeft = dragStartScroll - dx;
      }, { signal: chartLifecycle.signal });
      const finishDrawerDrag = (event) => {
        if (event.pointerId !== dragPointerId) return;
        dragPointerId = null;
        drawer.classList.remove('dragging');
        if (dragged) {
          suppressClick = true;
          dragged = false;
          if (suppressClickTimer) clearTimeout(suppressClickTimer);
          suppressClickTimer = setTimeout(() => {
            suppressClickTimer = 0;
            suppressClick = false;
          }, 0);
        }
      };
      window.addEventListener('pointerup', finishDrawerDrag, { signal: chartLifecycle.signal });
      window.addEventListener('pointercancel', finishDrawerDrag, { signal: chartLifecycle.signal });
      drawer.addEventListener('click', (event) => {
        if (!suppressClick) return;
        suppressClick = false;
        event.preventDefault();
        event.stopPropagation();
      }, true);
    };

    if (dayStrip) attachDrawerScroll(dayStrip);
    if (climbs.length > 0) {
      climbDrawer = el('div', 'climb-drawer');
      climbDrawer.hidden = true;
      attachDrawerScroll(climbDrawer);
      const TOP_CLIMBS_LIMIT = 5;
      const maxClimbAscent = Math.max(...climbs.map((c) => c.ascent), 1);
      const maxClimbDist = Math.max(...climbs.map((c) => c.lengthMeters), 1);
      const maxClimbGrade = Math.max(...climbs.map((c) => c.avgGrade), 0);
      const coreClimbIds = climbs.length > TOP_CLIMBS_LIMIT
        ? new Set(
          [...climbs]
            .sort((a, b) => (b.ascent - a.ascent) || (b.lengthMeters - a.lengthMeters) || (a.index - b.index))
            .slice(0, TOP_CLIMBS_LIMIT)
            .map((c) => c.index),
        )
        : new Set(climbs.map((c) => c.index));
      let showAllClimbs = climbs.length <= TOP_CLIMBS_LIMIT;

      for (const climb of climbs) {
        const chip = el('button', 'climb-chip');
        chip.type = 'button';
        chip.dataset.climbIndex = String(climb.index);
        chip.dataset.climbCore = coreClimbIds.has(climb.index) ? 'true' : 'false';
        chip.setAttribute('aria-pressed', 'false');
        if (!showAllClimbs && !coreClimbIds.has(climb.index)) chip.hidden = true;
        const chipParams = () => ({
          index: climb.index,
          length: formatDistance(climb.lengthMeters),
          ascent: formatElevation(climb.ascent),
          avg: (climb.avgGrade * 100).toFixed(1),
          max: Math.round(climb.maxGrade * 100),
        });
        localized(chip, () => t('profile.climbTooltip', chipParams()), 'title');
        localized(chip, () => t('profile.climbTooltip', chipParams()), 'aria-label');
        chip.append(
          el('span', 'climb-chip-index', `#${climb.index}`),
          localized(el('span', 'climb-chip-ascent'), () => `+${formatElevation(climb.ascent)}`),
          localized(el('span', 'climb-chip-dist'), () => formatDistance(climb.lengthMeters)),
        );
        if (climbs.length >= 2) {
          if (climb.ascent === maxClimbAscent) {
            chip.append(localized(el('span', 'climb-chip-tag is-ascent'), () => t('profile.climbPeakAscent')));
          }
          if (climb.lengthMeters === maxClimbDist) {
            chip.append(localized(el('span', 'climb-chip-tag is-dist'), () => t('profile.climbPeakDistance')));
          }
          if (climb.avgGrade === maxClimbGrade && maxClimbGrade > 0) {
            chip.append(localized(el('span', 'climb-chip-tag is-steep'), () => t('profile.climbPeakGrade')));
          }
        }
        const barTrack = el('span', 'climb-chip-bar');
        barTrack.setAttribute('aria-hidden', 'true');
        const barFill = el('span', 'climb-chip-bar-fill');
        barFill.style.width = `${Math.max(12, Math.round((climb.ascent / maxClimbAscent) * 100))}%`;
        barFill.style.background = slopeColor(climb.avgGrade);
        barTrack.append(barFill);
        chip.append(barTrack);

        chip.addEventListener('click', () => {
          const next = activeClimbIndex === climb.index ? null : climb;
          climbSelectHandler?.(next);
        });
        climbChips.set(climb.index, chip);
        climbDrawer.append(chip);
      }

      if (climbs.length > TOP_CLIMBS_LIMIT) {
        const moreBtn = el('button', 'climb-more-toggle');
        moreBtn.type = 'button';
        moreBtn.dataset.profileClimbsMore = 'toggle';
        moreBtn.setAttribute('aria-expanded', 'false');
        const hiddenCount = climbs.length - coreClimbIds.size;
        const moreText = () => (showAllClimbs
          ? t('profile.climbsTopOnly', { count: coreClimbIds.size })
          : t('profile.climbsMore', { count: hiddenCount }));
        localized(moreBtn, moreText);
        moreBtn.addEventListener('click', () => {
          showAllClimbs = !showAllClimbs;
          for (const [candidate, chip] of climbChips.entries()) {
            chip.hidden = !showAllClimbs && !coreClimbIds.has(candidate);
          }
          if (!showAllClimbs && activeClimbIndex !== null && !coreClimbIds.has(activeClimbIndex)) {
            climbSelectHandler?.(null);
          }
          moreBtn.textContent = moreText();
          moreBtn.setAttribute('aria-expanded', String(showAllClimbs));
        });
        climbDrawer.append(moreBtn);
      }
      setClimbsOpen = (next, { notify = true } = {}) => {
        const target = Boolean(next);
        if (target === climbsOpen) return;
        if (target && collapsed) setCollapsed(false, { instant: true });
        if (target && daysVisible) setDaysOpen?.(false, { notify: false });
        if (target && playbackOpen) {
          playbackHandlers.onPause?.();
          setPlaybackOpen?.(false, { notify: false });
        }
        climbsOpen = target;
        climbDrawer.hidden = !climbsOpen;
        climbToggle.classList.toggle('active', climbsOpen);
        climbToggle.setAttribute('aria-expanded', String(climbsOpen));
        if (!climbsOpen && activeClimbIndex !== null) {
          climbSelectHandler?.(null);
        }
        if (notify) {
          document.documentElement.style.setProperty('--profile-height', `${box.offsetHeight}px`);
          onLayoutChange?.();
        }
      };
      climbToggle.addEventListener('click', () => setClimbsOpen(!climbsOpen));
      box.append(label, climbDrawer);
      if (dayStrip) box.append(dayStrip);
    } else {
      box.append(label);
      if (dayStrip) box.append(dayStrip);
    }

    const scrollViewport = el('div', 'profile-scroll-viewport');
    const scrollCanvas = el('div', 'profile-scroll-canvas');
    scrollCanvas.append(plot, distanceAxis);
    scrollViewport.append(scrollCanvas);

    const zoomToggle = el('div', 'profile-zoom-toggle');
    zoomToggle.setAttribute('role', 'group');
    zoomToggle.hidden = total < 3500;
    const zoomFitBtn = el('button', 'profile-zoom-btn is-active');
    zoomFitBtn.type = 'button';
    zoomFitBtn.dataset.profileZoom = 'fit';
    zoomFitBtn.setAttribute('aria-pressed', 'true');
    localized(zoomFitBtn, () => t('mobileShell.profileFit'));
    const zoomDetailBtn = el('button', 'profile-zoom-btn');
    zoomDetailBtn.type = 'button';
    zoomDetailBtn.dataset.profileZoom = 'detail';
    zoomDetailBtn.setAttribute('aria-pressed', 'false');
    localized(zoomDetailBtn, () => t('mobileShell.profileDetail'));
    zoomToggle.append(zoomFitBtn, zoomDetailBtn);

    function applyMobileDetailScroll(next) {
      mobileDetailMode = Boolean(next) && total >= 3500;
      box.classList.toggle('is-mobile-detail-scroll', mobileDetailMode);
      zoomFitBtn.classList.toggle('is-active', !mobileDetailMode);
      zoomFitBtn.setAttribute('aria-pressed', String(!mobileDetailMode));
      zoomDetailBtn.classList.toggle('is-active', mobileDetailMode);
      zoomDetailBtn.setAttribute('aria-pressed', String(mobileDetailMode));
      if (mobileDetailMode) {
        const optimalW = computeDetailWidth();
        scrollCanvas.style.width = `${optimalW}px`;
        distTicks = niceDistanceTicks(total, isImperial(), detailTickTarget(optimalW));
      } else {
        scrollCanvas.style.width = '';
        scrollViewport.scrollLeft = 0;
        distTicks = niceDistanceTicks(total, isImperial(), 3.5);
      }
      populateDistanceTicks();
      fit();
    }
    zoomFitBtn.addEventListener('click', () => applyMobileDetailScroll(false));
    zoomDetailBtn.addEventListener('click', () => applyMobileDetailScroll(true));
    label.append(zoomToggle);
    box.append(playbackDrawer, scrollViewport);
    box.classList.remove('collapsed');
    box.hidden = false;
    document.body.classList.add('with-profile');

    let collapseAnims = [];
    let lastCollapsedHeight = 34;

    function cancelCollapseAnim() {
      if (collapseAnims.length === 0) return;
      const running = collapseAnims;
      collapseAnims = [];
      for (const anim of running) {
        try { anim.cancel(); } catch { /* ignore */ }
      }
    }

    function profileRiderNodes() {
      const nodes = [];
      for (const node of document.querySelectorAll(
        '#map .leaflet-bottom, .map-attrib-pill, .map3d-hud-left, .editor-mode-hint, .coordinate-pick-hint',
      )) {
        if (node instanceof HTMLElement && !node.hidden) nodes.push(node);
      }
      return nodes;
    }

    function isProfileMotionReduced() {
      if (document.documentElement.classList.contains('is-window-resizing')) return true;
      return typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }

    function applyCollapsedState(next, { notifyLayout = true } = {}) {
      collapsed = Boolean(next);
      box.classList.toggle('collapsed', collapsed);
      collapseButton.setAttribute('aria-expanded', String(!collapsed));
      const title = collapseTitle();
      collapseButton.title = title;
      collapseButton.setAttribute('aria-label', title);
      if (collapsed) {
        brushStats.hidden = true;
        box.classList.remove('has-range-focus');
      } else if (brushStatsText.textContent) {
        brushStats.hidden = false;
        box.classList.add('has-range-focus');
      }
      if (collapsed && box.offsetHeight > 0) {
        lastCollapsedHeight = box.offsetHeight;
      }
      document.documentElement.style.setProperty('--profile-height', `${box.offsetHeight}px`);
      if (!collapsed) fit();
      if (notifyLayout) onLayoutChange?.();
    }

    function measureCollapsedHeight() {
      if (lastCollapsedHeight > 0) return lastCollapsedHeight;
      const style = getComputedStyle(box);
      const borderY = (parseFloat(style.borderTopWidth) || 0) + (parseFloat(style.borderBottomWidth) || 0);
      const padTop = parseFloat(style.paddingTop) || 0;
      const padBottom = document.documentElement.dataset.theme === 'ios' ? 8 : 7;
      const labelH = label.offsetHeight || 18;
      return Math.round(borderY + padTop + padBottom + labelH);
    }

    function setCollapsed(next, { instant = false } = {}) {
      const wantCollapsed = Boolean(next);
      const wasAnimating = collapseAnims.length > 0;
      if (wantCollapsed === collapsed && !wasAnimating) return;
      cancelCollapseAnim();
      box.classList.remove('is-profile-expanding', 'is-profile-collapsing');
      const skipAnimFor3DPlayback = playbackState.status === 'playing' && document.body.classList.contains('is-3d');
      if (instant || skipAnimFor3DPlayback || isProfileMotionReduced() || typeof box.animate !== 'function') {
        applyCollapsedState(wantCollapsed);
        return;
      }
      if (!wantCollapsed) {
        const prevH = box.offsetHeight || measureCollapsedHeight();
        applyCollapsedState(false, { notifyLayout: false });
        const fullH = box.offsetHeight;
        const dy = Math.max(0, fullH - prevH);
        if (dy > 4) {
          box.classList.add('is-profile-expanding');
          /** @type {KeyframeAnimationOptions} */
          const opts = { duration: 160, easing: 'cubic-bezier(0.32, 0.72, 0, 1)', fill: 'none' };
          const boxKeyframes = [{ height: `${prevH}px` }, { height: `${fullH}px` }];
          const riderKeyframes = [{ translate: `0 ${dy}px` }, { translate: '0 0px' }];
          const lead = box.animate(boxKeyframes, opts);
          const riders = profileRiderNodes().map((node) => node.animate(riderKeyframes, opts));
          const group = [lead, ...riders];
          collapseAnims = group;
          const done = () => {
            if (collapseAnims[0] === lead) collapseAnims = [];
            box.classList.remove('is-profile-expanding');
            onLayoutChange?.();
          };
          lead.addEventListener('finish', done, { once: true });
          lead.addEventListener('cancel', done, { once: true });
        } else {
          onLayoutChange?.();
        }
        return;
      }
      const prevH = box.offsetHeight;
      const targetH = Math.min(prevH, measureCollapsedHeight());
      const dy = Math.max(0, prevH - targetH);
      if (dy <= 4) {
        applyCollapsedState(true);
        return;
      }
      collapsed = true;
      collapseButton.setAttribute('aria-expanded', 'false');
      const title = collapseTitle();
      collapseButton.title = title;
      collapseButton.setAttribute('aria-label', title);
      box.classList.add('is-profile-collapsing');
      /** @type {KeyframeAnimationOptions} */
      const opts = { duration: 130, easing: 'cubic-bezier(0.32, 0.72, 0, 1)', fill: 'forwards' };
      const boxKeyframes = [{ height: `${prevH}px` }, { height: `${targetH}px` }];
      const riderKeyframes = [{ translate: '0 0px' }, { translate: `0 ${dy}px` }];
      const lead = box.animate(boxKeyframes, opts);
      const riders = profileRiderNodes().map((node) => node.animate(riderKeyframes, opts));
      collapseAnims = [lead, ...riders];
      lead.addEventListener('finish', () => {
        if (collapseAnims[0] !== lead) return;
        box.classList.remove('is-profile-collapsing');
        applyCollapsedState(true);
        cancelCollapseAnim();
      }, { once: true });
    }
    collapseButton.addEventListener('click', () => setCollapsed(!collapsed));

    const MIN_PLOT = 56;
    const MAX_PLOT = 128;
    const TARGET_VE = 3;
    const MIN_SPLIT_BAND_PX = 8;

    function setActiveClimb(index) {
      activeClimbIndex = index ?? null;
      for (const [candidate, chip] of climbChips.entries()) {
        const active = candidate === activeClimbIndex;
        chip.classList.toggle('active', active);
        chip.setAttribute('aria-pressed', String(active));
      }
    }

    function setActiveDay(index) {
      activeDayIndex = index ?? null;
      for (const [candidate, pill] of dayPills.entries()) {
        const active = candidate === activeDayIndex;
        pill.classList.toggle('active', active);
        pill.setAttribute('aria-pressed', String(active));
      }
    }

    function positionSplitFocus() {
      if (!splitFocusData) return;
      const { from, to } = splitFocusData;
      const chartWidth = chart.getBoundingClientRect().width;
      const startRatio = Math.min(1, Math.max(0, from / Math.max(total, 1)));
      const endRatio = Math.min(1, Math.max(0, to / Math.max(total, 1)));
      if (chartWidth > 0) {
        const rawLeft = startRatio * chartWidth;
        const rawRight = endRatio * chartWidth;
        const bandWidth = Math.min(chartWidth, Math.max(rawRight - rawLeft, MIN_SPLIT_BAND_PX));
        const center = (rawLeft + rawRight) / 2;
        const bandLeft = Math.max(0, Math.min(chartWidth - bandWidth, center - bandWidth / 2));
        const bandRight = bandLeft + bandWidth;
        splitDimLeft.style.width = `${bandLeft.toFixed(2)}px`;
        splitDimRight.style.left = `${bandRight.toFixed(2)}px`;
        splitBand.style.left = `${bandLeft.toFixed(2)}px`;
        splitBand.style.width = `${bandWidth.toFixed(2)}px`;
      } else {
        splitDimLeft.style.width = `${(startRatio * 100).toFixed(4)}%`;
        splitDimRight.style.left = `${(endRatio * 100).toFixed(4)}%`;
        splitBand.style.left = `${(startRatio * 100).toFixed(4)}%`;
        splitBand.style.width = `${((endRatio - startRatio) * 100).toFixed(4)}%`;
      }
    }

    function clearBrushStats() {
      brushStats.hidden = true;
      brushStatsTag.hidden = true;
      brushStatsTag.textContent = '';
      brushStatsText.textContent = '';
      brushStats.title = '';
      brushClearHandler = null;
      box.classList.remove('has-range-focus');
    }

    function clearSplitFocus() {
      splitFocusData = null;
      splitFocus.hidden = true;
      splitBadge.hidden = true;
      splitBadge.textContent = '';
      splitFocusCasing.style.display = 'none';
      splitFocusLine.style.display = 'none';
      splitFocusCasing.removeAttribute('d');
      splitFocusLine.removeAttribute('d');
      clearBrushStats();
      setActiveClimb(null);
      setActiveDay(null);
    }

    function applyRangeFocus({ fromMeters, toMeters, kind = 'split', index = 0, statsText = '', onClear = null }) {
      const from = Math.max(0, Math.min(total, Number(fromMeters) || 0));
      const to = Math.max(0, Math.min(total, Number(toMeters) || 0));
      const focusParts = [];
      for (const segCurve of curves) {
        const sliced = sliceCurveByDistance(segCurve, from, to);
        if (sliced.length >= 2) {
          focusParts.push(`M${sliced.map((point) => `${at(point.along).toFixed(1)},${yOf(point.ele).toFixed(1)}`).join(' L')}`);
        }
      }
      if (!(to > from) || focusParts.length === 0) {
        clearSplitFocus();
        return;
      }
      splitFocusData = { kind, index, from, to };
      const d = focusParts.join(' ');
      splitFocusCasing.setAttribute('d', d);
      splitFocusLine.setAttribute('d', d);
      splitFocusCasing.style.display = '';
      splitFocusLine.style.display = '';
      const badgeText = focusBadgeText();
      splitFocus.hidden = false;
      if (statsText) {
        splitBadge.textContent = '';
        splitBadge.hidden = true;
        brushStatsTag.textContent = badgeText;
        brushStatsTag.hidden = !badgeText;
        brushStatsText.textContent = statsText;
        brushStats.title = badgeText ? `${badgeText} · ${statsText}` : statsText;
        brushClearHandler = onClear;
        brushStatsCrop.hidden = !(splitFocusData.kind === 'brush' && brushCropHandler);
        brushStats.hidden = collapsed;
        box.classList.toggle('has-range-focus', !collapsed);
      } else {
        splitBadge.textContent = badgeText;
        splitBadge.hidden = !badgeText;
        clearBrushStats();
      }
      positionSplitFocus();
    }

    function setSplitFocus(split) {
      if (!split) {
        clearSplitFocus();
        return;
      }
      setActiveDay(null);
      setActiveClimb(null);
      applyRangeFocus({
        fromMeters: split.fromMeters,
        toMeters: split.toMeters,
        kind: 'split',
        index: split.index,
      });
    }

    function setBrushFocus(range, statsText, onClear) {
      if (!range) {
        clearSplitFocus();
        return;
      }
      setActiveDay(null);
      setActiveClimb(null);
      applyRangeFocus({
        fromMeters: range.fromMeters,
        toMeters: range.toMeters,
        kind: 'brush',
        statsText,
        onClear,
      });
    }

    function setClimbFocus(climb, statsText, onClear) {
      if (!climb) {
        clearSplitFocus();
        return;
      }
      setActiveDay(null);
      setActiveClimb(climb.index);
      applyRangeFocus({
        fromMeters: climb.fromMeters,
        toMeters: climb.toMeters,
        kind: 'climb',
        index: climb.index,
        statsText,
        onClear,
      });
    }

    function setDayFocus(day, statsText, onClear) {
      if (!day) {
        clearSplitFocus();
        return;
      }
      setActiveClimb(null);
      setActiveDay(day.index);
      applyRangeFocus({
        fromMeters: day.fromMeters,
        toMeters: day.toMeters,
        kind: 'day',
        index: day.index,
        statsText,
        onClear,
      });
    }

    function fit() {
      if (!box.offsetParent) return;
      if (mobileDetailMode) {
        if (!box.classList.contains('mobile-shell-hosted')) {
          applyMobileDetailScroll(false);
          return;
        }
        const optimalW = computeDetailWidth();
        const targetStr = `${optimalW}px`;
        if (scrollCanvas.style.width !== targetStr) {
          scrollCanvas.style.width = targetStr;
          distTicks = niceDistanceTicks(total, isImperial(), detailTickTarget(optimalW));
          populateDistanceTicks();
        }
      }
      const chartWidth = chart.getBoundingClientRect().width;
      if (chartWidth < 60) return;
      const ceiling = Math.max(MIN_PLOT, Math.min(MAX_PLOT, Math.round(innerHeight * 0.18)));
      const wanted = Math.round((TARGET_VE * span * chartWidth) / Math.max(total, 1));
      const plotHeight = Math.min(ceiling, Math.max(MIN_PLOT, wanted));
      plot.style.height = `${plotHeight}px`;
      const ve = (plotHeight * 0.92) / span / (chartWidth / Math.max(total, 1));
      noteVe = ve;
      noteOff = ve < 2 || ve > 4;
      scaleNote.hidden = !noteOff;
      scaleNote.textContent = noteOff ? `\u00d7${veString()}` : '';
      scaleNote.title = noteOff ? t('profile.scale', { n: veString() }) : '';
      document.documentElement.style.setProperty('--profile-height', `${box.offsetHeight}px`);
      positionSplitFocus();
    }

    let refitFrame = 0;
    addEventListener('resize', () => {
      if (refitFrame) return;
      refitFrame = requestAnimationFrame(() => {
        refitFrame = 0;
        fit();
      });
    }, { signal: chartLifecycle.signal });
    chartLifecycle.signal.addEventListener('abort', cancelCollapseAnim, { once: true });
    fit();

    return {
      points,
      samples,
      segments: data.segments,
      total,
      svg,
      plot,
      chart,
      guide,
      dot,
      readout,
      value,
      meta,
      yOf,
      heart: heartRate ? {
        data: heartRate,
        yOf: heartYOf,
        enabled: () => heartEnabled,
        setEnabled: setHeartEnabled,
        dot: heartDot,
        value: heartRateValue,
      } : null,
      box,
      climbs,
      days,
      pins,
      solar: showSolar ? solar : null,
      refit: fit,
      setSplitFocus,
      clearSplitFocus,
      setBrushFocus,
      setClimbFocus,
      setDayFocus,
      setClimbHandler: (handler) => { climbSelectHandler = handler; },
      setDayHandler: (handler) => { daySelectHandler = handler; },
      setBrushCropHandler: (handler) => { brushCropHandler = handler; },
      setPlaybackHandlers: (handlers = {}) => {
        playbackHandlers = {
          onToggle: typeof handlers.onToggle === 'function' ? handlers.onToggle : null,
          onPause: typeof handlers.onPause === 'function' ? handlers.onPause : null,
          onRestart: typeof handlers.onRestart === 'function' ? handlers.onRestart : null,
          onShuttleReverse: typeof handlers.onShuttleReverse === 'function' ? handlers.onShuttleReverse : null,
          onShuttleForward: typeof handlers.onShuttleForward === 'function' ? handlers.onShuttleForward : null,
          onScrubStart: typeof handlers.onScrubStart === 'function' ? handlers.onScrubStart : null,
          onScrub: typeof handlers.onScrub === 'function' ? handlers.onScrub : null,
          onScrubEnd: typeof handlers.onScrubEnd === 'function' ? handlers.onScrubEnd : null,
          onCycleSpeed: typeof handlers.onCycleSpeed === 'function' ? handlers.onCycleSpeed : null,
          onToggleLoop: typeof handlers.onToggleLoop === 'function' ? handlers.onToggleLoop : null,
          onToggleFollow: typeof handlers.onToggleFollow === 'function' ? handlers.onToggleFollow : null,
          onSelectMarkerStyle: typeof handlers.onSelectMarkerStyle === 'function' ? handlers.onSelectMarkerStyle : null,
          onStop: typeof handlers.onStop === 'function' ? handlers.onStop : null,
        };
      },
      setPlaybackState: (next) => {
        if (!next) return;
        playbackState = { ...playbackState, ...next };
        syncPlaybackUi();
      },
      setPlaybackFrame: (frame) => {
        if (!frame) return;
        playbackLastFrame = {
          ele: Number.isFinite(frame.ele) ? frame.ele : null,
          grade: Number.isFinite(frame.grade) ? frame.grade : null,
          time: frame.time instanceof Date ? frame.time : null,
        };
        updatePlaybackTelemetry(frame.distanceMeters, frame.totalDistanceMeters, playbackLastFrame);
      },
      hasActiveRange: () => Boolean(splitFocusData && splitFocusData.kind !== 'split'),
      isCollapsed: () => collapsed,
      setCollapsed,
      toggleCollapsed: () => setCollapsed(!collapsed),
      refreshSplitFocus: positionSplitFocus,
      refreshUnits,
      destroy() {
        closeMarkerMenu();
        cancelPbScrubFrame();
        pbMarkerMenu.remove();
        if (refitFrame) {
          cancelAnimationFrame(refitFrame);
          refitFrame = 0;
        }
        chartLifecycle.abort();
      },
    };
  };
}
