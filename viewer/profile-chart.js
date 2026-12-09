import {
  profileSamples,
  seriesSamples,
  sliceCurveByDistance,
  SLOPE_FULL,
  slopeColor,
  slopeScale,
} from './profile.js';
import { createPointIndex } from './spatial.js';
import { iconElement } from './icons.js';
import { analyseSolarProfile, formatSunClock, formatSunTzLabel } from './sun-times.js';
import { detectJourneyDays } from './day-analysis.js';
import {
  formatElevation,
  formatTimer,
  isImperial,
  METERS_PER_MILE,
} from './format.js';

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
    item.append(el('span', 'key', '\u2197'));
    if (steep.metres >= 20) {
      item.append(
        localized(el('span', 'value'), () => formatDistance(steep.metres)),
        el('span', 'sep', '\u00b7'),
      );
    }
    item.append(el('span', 'value', `${Math.round(steep.maxSlope * 100)}%`));
    localized(item, () => {
      const steepPart = steep.metres >= 20
        ? `${t('grade.steep')} ${formatDistance(steep.metres)}`
        : t('grade.noSteep');
      const maxPart = `${t('grade.steepest')} ${Math.round(steep.maxSlope * 100)}%`;
      return `${steepPart} · ${maxPart} — ${t('grade.steepHint')}`;
    }, 'title');

    const strip = el('span', 'profile-grade-scale');
    const bar = el('span', 'scale-bar');
    bar.style.background = `linear-gradient(to right, ${slopeScale()
      .map(([offset, colour]) => `${colour} ${(offset * 100).toFixed(1)}%`).join(', ')})`;
    strip.append(el('span', 'scale-end', '0'), bar, el('span', 'scale-end', '25%'));
    localized(strip, () => t('profile.scaleHint'), 'title');
    return { item, strip };
  }

  /** @param {import('./types.js').ParsedTrack} gpx @param {import('./types.js').ProfileData} data */
  return function renderProfile(gpx, data) {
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
      for (const spanItem of solar.spans) {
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
    svg.append(area);

    const gridGroup = document.createElementNS(ns, 'g');
    gridGroup.setAttribute('class', 'distance-grid');
    for (const fraction of [0.25, 0.5, 0.75]) {
      const tickLine = document.createElementNS(ns, 'line');
      tickLine.setAttribute('class', 'distance-grid-line');
      tickLine.setAttribute('x1', (width * fraction).toFixed(1));
      tickLine.setAttribute('x2', (width * fraction).toFixed(1));
      tickLine.setAttribute('y1', '0');
      tickLine.setAttribute('y2', String(height));
      gridGroup.append(tickLine);
    }
    svg.append(gridGroup);

    if (showSolar && solar.events.length > 0) {
      const solarLines = document.createElementNS(ns, 'g');
      solarLines.setAttribute('class', 'profile-solar-lines');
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
        solarLines.append(evLine);
      }
      svg.append(solarLines);
    }

    const line = document.createElementNS(ns, 'path');
    line.setAttribute('class', 'line');
    line.setAttribute('d', lineParts.join(' '));
    svg.append(line);

    let dayDividersGroup = null;
    if (days.length >= 2) {
      dayDividersGroup = document.createElementNS(ns, 'g');
      dayDividersGroup.setAttribute('class', 'profile-day-dividers');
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
    if (heartRate) {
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
    brushStatsClose.append(iconElement('close', { size: 11 }));
    localized(brushStatsClose, () => t('profile.brushClear'), 'title');
    localized(brushStatsClose, () => t('profile.brushClear'), 'aria-label');
    brushStats.append(brushStatsText, brushStatsCrop, brushStatsClose);
    brushStats.addEventListener('pointerdown', (event) => event.stopPropagation());
    let brushClearHandler = null;
    brushStatsClose.addEventListener('click', (event) => {
      event.stopPropagation();
      brushClearHandler?.();
    });
    chart.append(svg, splitFocus, heartDot);

    let heartAxis = null;
    let heartAverage = null;
    if (heartRate) {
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
    const plot = el('div', 'plot');
    plot.append(gutter, chart);

    const pins = [];
    const placedPins = [];
    const denseWaypoints = (gpx.waypoints?.length || 0) > 100;
    for (const waypoint of gpx.waypoints || []) {
      const near = sampleIndex.nearest(waypoint);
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
    const { item: gradeItem, strip: gradeScale } = gradeLegend(steep);
    label.append(localized(el('span', 'range'), () => t('profile.title')), gradeItem);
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
        iconElement('heart', { size: 12, className: 'profile-heart-icon' }),
        localized(el('span'), () => t('profile.heartRate')),
      );
      label.append(heartToggle);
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
    label.append(splitBadge);

    let climbsOpen = false;
    let activeClimbIndex = null;
    let climbSelectHandler = null;
    let climbToggle = null;
    let climbDrawer = null;
    const climbChips = new Map();
    let daysVisible = true;
    let activeDayIndex = null;
    let daySelectHandler = null;
    let daysToggle = null;
    let dayStrip = null;
    const dayPills = new Map();
    if (climbs.length > 0) {
      climbToggle = el('button', 'profile-climbs-toggle');
      climbToggle.type = 'button';
      climbToggle.dataset.profileClimbs = 'toggle';
      climbToggle.setAttribute('aria-expanded', 'false');
      localized(climbToggle, () => t('profile.climbsTitle'), 'title');
      localized(climbToggle, () => t('profile.climbsTitle'), 'aria-label');
      climbToggle.append(
        iconElement('route', { size: 12 }),
        localized(el('span'), () => t('profile.climbs', { count: climbs.length })),
      );
      label.append(climbToggle);
    }

    if (days.length >= 2) {
      daysToggle = el('button', 'profile-climbs-toggle profile-days-toggle active');
      daysToggle.type = 'button';
      daysToggle.dataset.profileDays = 'toggle';
      daysToggle.setAttribute('aria-expanded', 'true');
      const daysTitle = () => t(daysVisible ? 'profile.daysHide' : 'profile.daysShow', { count: days.length });
      localized(daysToggle, daysTitle, 'title');
      localized(daysToggle, daysTitle, 'aria-label');
      daysToggle.append(
        iconElement('layers', { size: 12 }),
        localized(el('span'), () => t('profile.days', { count: days.length })),
      );
      label.append(daysToggle);

      dayStrip = el('div', 'profile-day-strip');
      for (const day of days) {
        const pill = el('button', 'profile-day-pill');
        pill.type = 'button';
        pill.dataset.dayIndex = String(day.index);
        pill.setAttribute('aria-pressed', 'false');
        const midPct = ((day.fromRatio + day.toRatio) * 50).toFixed(2);
        const spanRatio = day.toRatio - day.fromRatio;
        pill.style.left = `${midPct}%`;
        const compact = spanRatio < 0.14 || days.length > 6;
        localized(pill, () => (compact
          ? `D${day.index}`
          : `D${day.index} · ${formatDistance(day.distanceMeters)}`));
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
        pill.addEventListener('click', () => {
          const next = activeDayIndex === day.index ? null : day;
          daySelectHandler?.(next);
        });
        dayPills.set(day.index, pill);
        dayStrip.append(pill);
      }

      daysToggle.addEventListener('click', () => {
        daysVisible = !daysVisible;
        dayStrip.hidden = !daysVisible;
        if (dayDividersGroup) dayDividersGroup.style.display = daysVisible ? '' : 'none';
        daysToggle.classList.toggle('active', daysVisible);
        daysToggle.setAttribute('aria-expanded', String(daysVisible));
        const nextTitle = daysTitle();
        daysToggle.title = nextTitle;
        daysToggle.setAttribute('aria-label', nextTitle);
        if (!daysVisible && activeDayIndex !== null) {
          daySelectHandler?.(null);
        }
        document.documentElement.style.setProperty('--profile-height', `${box.offsetHeight}px`);
        onLayoutChange?.();
      });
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
    const headRight = el('span', 'profile-head-right');
    headRight.append(gradeScale, scaleNote, collapseButton);
    label.append(headRight);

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

    const formatQuarterDistance = (meters) => {
      return formatDistance(meters);
    };
    const distanceAxis = el('div', 'distance-axis');
    distanceAxis.setAttribute('aria-hidden', 'true');
    if (showSolar) {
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
      const solarLat = Number.isFinite(solarAnchor?.lat) ? solarAnchor.lat : null;
      let lastDotRatio = -1;
      for (const ev of solar.events) {
        if (ev.kind === 'dawn') continue;
        if (ev.ratio - lastDotRatio < 0.02) continue;
        lastDotRatio = ev.ratio;
        const dotEl = el('span', `solar-band-dot is-${ev.kind}`);
        dotEl.style.left = `${(ev.ratio * 100).toFixed(2)}%`;
        const evTz = formatSunTzLabel(solarLon, ev.time, solarLat);
        const evClock = `${formatSunClock(ev.time, solarLon, solarLat)}${evTz ? ` ${evTz}` : ''}`;
        localized(dotEl, () => `${t(`sun.${ev.kind}`, { time: evClock })} · ${formatDistance(ev.along)}`, 'title');
        solarBand.append(dotEl);
      }
      distanceAxis.append(solarBand);
    }
    for (const fraction of [0.25, 0.5, 0.75]) {
      const tick = localized(el('span', 'distance-tick'), () => formatQuarterDistance(total * fraction));
      tick.style.left = `${fraction * 100}%`;
      distanceAxis.append(tick);
    }

    const box = document.getElementById('profile');
    if (climbs.length > 0) {
      climbDrawer = el('div', 'climb-drawer');
      climbDrawer.hidden = true;
      climbDrawer.addEventListener('wheel', (event) => {
        if (climbDrawer.scrollWidth <= climbDrawer.clientWidth) return;
        const delta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
        if (!delta) return;
        event.preventDefault();
        event.stopPropagation();
        climbDrawer.scrollLeft += delta;
      }, { passive: false });
      let dragPointerId = null;
      let dragStartX = 0;
      let dragStartScroll = 0;
      let dragged = false;
      let suppressClick = false;
      climbDrawer.addEventListener('pointerdown', (event) => {
        if (event.button !== 0 || event.pointerType === 'touch') return;
        event.stopPropagation();
        dragPointerId = event.pointerId;
        dragStartX = event.clientX;
        dragStartScroll = climbDrawer.scrollLeft;
        dragged = false;
        suppressClick = false;
      });
      window.addEventListener('pointermove', (event) => {
        if (event.pointerId !== dragPointerId) return;
        const dx = event.clientX - dragStartX;
        if (!dragged && Math.abs(dx) < 4) return;
        if (!dragged) {
          dragged = true;
          climbDrawer.classList.add('dragging');
        }
        climbDrawer.scrollLeft = dragStartScroll - dx;
      }, { signal: chartLifecycle.signal });
      const finishDrawerDrag = (event) => {
        if (event.pointerId !== dragPointerId) return;
        dragPointerId = null;
        climbDrawer.classList.remove('dragging');
        if (dragged) {
          suppressClick = true;
          dragged = false;
          setTimeout(() => { suppressClick = false; }, 0);
        }
      };
      window.addEventListener('pointerup', finishDrawerDrag, { signal: chartLifecycle.signal });
      window.addEventListener('pointercancel', finishDrawerDrag, { signal: chartLifecycle.signal });
      climbDrawer.addEventListener('click', (event) => {
        if (!suppressClick) return;
        suppressClick = false;
        event.preventDefault();
        event.stopPropagation();
      }, true);
      for (const climb of climbs) {
        const chip = el('button', 'climb-chip');
        chip.type = 'button';
        chip.dataset.climbIndex = String(climb.index);
        chip.setAttribute('aria-pressed', 'false');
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
          localized(el('span', 'climb-chip-meta'), () => t('profile.climbMeta', chipParams())),
        );
        chip.addEventListener('click', () => {
          const next = activeClimbIndex === climb.index ? null : climb;
          climbSelectHandler?.(next);
        });
        climbChips.set(climb.index, chip);
        climbDrawer.append(chip);
      }
      climbToggle.addEventListener('click', () => {
        climbsOpen = !climbsOpen;
        climbDrawer.hidden = !climbsOpen;
        climbToggle.classList.toggle('active', climbsOpen);
        climbToggle.setAttribute('aria-expanded', String(climbsOpen));
        if (!climbsOpen && activeClimbIndex !== null) {
          climbSelectHandler?.(null);
        }
        document.documentElement.style.setProperty('--profile-height', `${box.offsetHeight}px`);
        onLayoutChange?.();
      });
      if (dayStrip) chart.append(dayStrip);
      box.append(label, climbDrawer, plot, distanceAxis);
    } else {
      if (dayStrip) chart.append(dayStrip);
      box.append(label, plot, distanceAxis);
    }
    box.append(brushStats);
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
      } else if (brushStatsText.textContent) {
        brushStats.hidden = false;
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
      if (instant || isProfileMotionReduced() || typeof box.animate !== 'function') {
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
        if (!brushStats.hidden) {
          const boxRect = box.getBoundingClientRect();
          const chartRect = chart.getBoundingClientRect();
          const statsWidth = brushStats.offsetWidth;
          const localX = Math.max(4, Math.min(chartWidth - statsWidth - 4, center - statsWidth / 2));
          const x = (chartRect.left - boxRect.left) + localX;
          const y = (chartRect.top - boxRect.top) + 4;
          brushStats.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
        }
      } else {
        splitDimLeft.style.width = `${(startRatio * 100).toFixed(4)}%`;
        splitDimRight.style.left = `${(endRatio * 100).toFixed(4)}%`;
        splitBand.style.left = `${(startRatio * 100).toFixed(4)}%`;
        splitBand.style.width = `${((endRatio - startRatio) * 100).toFixed(4)}%`;
      }
    }

    function clearBrushStats() {
      brushStats.hidden = true;
      brushStatsText.textContent = '';
      brushClearHandler = null;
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
      splitBadge.textContent = badgeText;
      splitBadge.hidden = !badgeText;
      splitFocus.hidden = false;
      if (statsText) {
        brushStatsText.textContent = statsText;
        brushClearHandler = onClear;
        brushStatsCrop.hidden = !(splitFocusData.kind === 'brush' && brushCropHandler);
        brushStats.hidden = collapsed;
      } else {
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
      hasActiveRange: () => Boolean(splitFocusData && splitFocusData.kind !== 'split'),
      isCollapsed: () => collapsed,
      setCollapsed,
      toggleCollapsed: () => setCollapsed(!collapsed),
      refreshSplitFocus: positionSplitFocus,
      destroy() {
        if (refitFrame) {
          cancelAnimationFrame(refitFrame);
          refitFrame = 0;
        }
        chartLifecycle.abort();
      },
    };
  };
}
