import { formatCoord, formatElevation } from './format.js';
import { wgs84ToGcj02 } from './geo.js';
import { sampleElevationAt } from './dem-elevation.js';
import { iconElement, weatherMarkElement } from './icons.js';
import { isAndroidPlatform, isIosPlatform, isMobilePlatform } from './mobile-compat.js';
import { createSnapIndicator, createSnapReticleMarker } from './snap-indicator.js';

export const COORD_SYSTEMS = Object.freeze(['wgs84', 'gcj02']);

export function normalizeCoordSystem(value) {
  return value === 'gcj02' ? 'gcj02' : 'wgs84';
}

export function amapMarkerUrl(point, label = '') {
  const gcj = wgs84ToGcj02(point.lat, point.lon);
  const pos = `${gcj.lon.toFixed(6)},${gcj.lat.toFixed(6)}`;
  const name = label ? `&name=${encodeURIComponent(label)}` : '';
  return `https://uri.amap.com/marker?position=${pos}${name}&src=wtod.tech&coordinate=gaode&callnative=1`;
}

export function googleMapsUrl(point) {
  const lat = Number(point.lat).toFixed(6);
  const lon = Number(point.lon).toFixed(6);
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`;
}

export function googleMapsNativeUrls(point, webUrl = googleMapsUrl(point), nav = typeof navigator !== 'undefined' ? navigator : null) {
  if (!point) return [];
  const lat = Number(point.lat).toFixed(6);
  const lon = Number(point.lon).toFixed(6);
  if (isAndroidPlatform(nav)) {
    return [`intent://maps.google.com/maps?q=${lat},${lon}#Intent;scheme=https;package=com.google.android.apps.maps;S.browser_fallback_url=${encodeURIComponent(webUrl)};end`];
  }
  if (isIosPlatform(nav)) {
    return [`comgooglemaps://?q=${lat},${lon}&center=${lat},${lon}&zoom=14`];
  }
  return [];
}

/** Coordinate subview: point targets, free-map picking, CRS toggle, map links, live DEM elevation and clipboard feedback. */
export function createCoordinateTool({
  L, map, el, t, copyText, showToast, coordinatePoints, focusCoordinate, snapMarker,
  panel, onBack, weatherProvider = () => 'windy', onWeather, renderToolbox,
  coordSystem = () => 'wgs84',
  setCoordSystem = /** @type {(next: string) => void} */ (() => {}),
  openExternal = /** @type {(url: string, options?: { nativeUrls?: string[] }) => any} */ ((url) => window.open(url, '_blank', 'noopener')),
  lookupElevation = sampleElevationAt,
}) {
  const lifecycle = new AbortController();
  const { signal } = lifecycle;
  const snapIndicator = createSnapIndicator({
    L,
    map,
    t,
    labelClassName: 'snap-label coordinate-snap-label',
  });
  let active = false;
  /** @type {{ lat: number, lon: number, ele?: number | null, eleSource?: 'track' | 'dem' | 'loading' | null } | null} */
  let copiedPoint = null;
  let copiedTargetKey = 'picked';
  let copiedSnapKind = null;
  let highlight = null;
  let highlightEleNode = null;
  let highlightTimer = 0;
  let copyTimer = 0;
  let moveFrame = 0;
  let demRequestId = 0;
  let restoredProfileToggle = null;

  function activeCrs() {
    return normalizeCoordSystem(coordSystem());
  }

  function displayPoint(point) {
    if (!point) return null;
    if (activeCrs() === 'gcj02') {
      const converted = wgs84ToGcj02(point.lat, point.lon);
      return { ...point, lat: converted.lat, lon: converted.lon, shifted: converted.shifted };
    }
    return { ...point, shifted: false };
  }

  function formatDisplayCoord(point) {
    const shown = displayPoint(point);
    return shown ? formatCoord(shown) : '';
  }

  const view = el('section', 'toolbox-subview toolbox-coordinate');
  view.hidden = true;
  const back = el('button', 'toolbox-back');
  back.type = 'button';
  back.append(iconElement('arrow-left'), el('span', null, t('toolbox.back')));
  back.addEventListener('click', onBack, { signal });
  const title = el('h2', 'toolbox-subtitle', t('coordinates.title'));

  const headRow = el('div', 'toolbox-coordinate-head');
  const crsSwitch = el('div', 'toolbox-coordinate-crs');
  crsSwitch.setAttribute('role', 'group');
  crsSwitch.setAttribute('aria-label', t('coordinates.crsLabel'));
  const crsButtons = {};
  for (const crs of COORD_SYSTEMS) {
    const btn = el('button', 'toolbox-coordinate-crs-btn');
    btn.type = 'button';
    btn.dataset.crs = crs;
    btn.textContent = crs === 'gcj02' ? 'GCJ-02' : 'WGS-84';
    btn.title = t(`coordinates.crs.${crs}Hint`);
    btn.setAttribute('aria-label', btn.title);
    btn.setAttribute('aria-pressed', String(activeCrs() === crs));
    btn.addEventListener('click', () => {
      if (activeCrs() === crs) return;
      setCoordSystem(crs);
      syncCrsState();
      if (copiedPoint) {
        const nextCoord = formatDisplayCoord(copiedPoint);
        paint(copiedTargetKey, nextCoord, elevationText(copiedPoint));
        if (highlight) {
          showPoint(copiedPoint, copiedTargetKey, nextCoord, copiedSnapKind, false);
        }
        scheduleCopy(nextCoord);
      }
      render();
    }, { signal });
    crsButtons[crs] = btn;
    crsSwitch.append(btn);
  }
  headRow.append(title, crsSwitch);
  view.append(back, headRow);

  const grid = el('div', 'toolbox-coordinate-grid');
  const choices = [
    { mode: 'start', labelKey: 'coordinates.start', createIcon: () => weatherMarkElement('start', { size: 16 }) },
    { mode: 'highest', labelKey: 'coordinates.highest', createIcon: () => weatherMarkElement('highest', { size: 16 }) },
    { mode: 'end', labelKey: 'coordinates.end', createIcon: () => weatherMarkElement('end', { size: 16 }) },
    { mode: 'center', labelKey: 'coordinates.center', createIcon: () => iconElement('locate') },
  ];
  for (const { mode, labelKey, createIcon } of choices) {
    const option = el('button', 'toolbox-coordinate-button');
    option.type = 'button';
    option.dataset.coordinate = mode;
    option.append(createIcon(), el('span', null, t(labelKey)));
    option.addEventListener('click', () => {
      copy(coordinatePoints()[mode], mode, { focus: true });
    }, { signal });
    grid.append(option);
  }
  view.append(grid);

  const result = el('div', 'toolbox-coordinate-result');
  result.hidden = true;
  const output = el('code');
  const elevation = el('small', 'toolbox-coordinate-elevation');
  const weather = el('button', 'toolbox-coordinate-action toolbox-coordinate-weather');
  weather.type = 'button';
  weather.hidden = true;
  const weatherLabel = el('span');
  weather.append(iconElement('weather', { size: 14 }), weatherLabel);
  function syncWeatherHint() {
    const provider = t(`weather.provider.${weatherProvider()}`);
    weatherLabel.textContent = t('coordinates.weather', { provider });
    weather.title = t('coordinates.weatherHint', { provider });
    weather.setAttribute('aria-label', weather.title);
  }
  syncWeatherHint();
  weather.addEventListener('click', () => {
    if (!copiedPoint) return;
    onWeather(copiedPoint);
  }, { signal });

  const actionsRow = el('div', 'toolbox-coordinate-actions');
  actionsRow.hidden = true;
  const amapBtn = el('button', 'toolbox-coordinate-action toolbox-coordinate-map-link');
  amapBtn.type = 'button';
  amapBtn.dataset.mapLink = 'amap';
  const amapLabel = el('span', null, t('coordinates.openAmap'));
  amapBtn.append(iconElement('pin', { size: 14 }), amapLabel);
  amapBtn.title = t('coordinates.openAmapHint');
  amapBtn.setAttribute('aria-label', amapBtn.title);
  amapBtn.addEventListener('click', () => {
    if (!copiedPoint) return;
    openExternal(amapMarkerUrl(copiedPoint, t(`coordinates.${copiedTargetKey}`)));
  }, { signal });

  const googleBtn = el('button', 'toolbox-coordinate-action toolbox-coordinate-map-link');
  googleBtn.type = 'button';
  googleBtn.dataset.mapLink = 'google';
  const googleLabel = el('span', null, t('coordinates.openGoogle'));
  googleBtn.append(iconElement('globe', { size: 14 }), googleLabel);
  googleBtn.title = t('coordinates.openGoogleHint');
  googleBtn.setAttribute('aria-label', googleBtn.title);
  googleBtn.addEventListener('click', () => {
    if (!copiedPoint) return;
    const webUrl = googleMapsUrl(copiedPoint);
    openExternal(webUrl, { nativeUrls: googleMapsNativeUrls(copiedPoint, webUrl) });
  }, { signal });

  const sheet = el('div', 'toolbox-coordinate-sheet');
  sheet.hidden = true;
  result.append(el('span', null, t('coordinates.result')), output, elevation);
  actionsRow.append(weather, amapBtn, googleBtn);
  sheet.append(result, actionsRow);
  view.append(sheet);

  const hint = el('div', 'coordinate-pick-hint');
  hint.hidden = true;
  hint.setAttribute('aria-live', 'polite');
  function renderHint() {
    if (isMobilePlatform()) {
      hint.textContent = t('mobile.coordinatesHint');
      return;
    }
    const items = [
      [t('editor.keyHint.leftClick'), t('coordinates.hint.pick'), false],
      [t('editor.keyHint.leftDrag'), t('editor.keyHint.pan'), true],
      [t('coordinates.hint.scroll'), t('coordinates.hint.zoom'), true],
    ];
    const frag = document.createDocumentFragment();
    items.forEach(([keyLabel, actionLabel, secondary], idx) => {
      if (idx > 0) {
        frag.append(el('span', secondary ? 'coordinate-pick-hint-sep is-secondary' : 'coordinate-pick-hint-sep', '\u00b7'));
      }
      const item = el('span', secondary ? 'coordinate-pick-hint-item is-secondary' : 'coordinate-pick-hint-item');
      item.append(el('kbd', 'control-key', keyLabel), el('span', null, actionLabel));
      frag.append(item);
    });
    hint.replaceChildren(frag);
  }
  renderHint();
  map.getContainer().append(hint);

  function syncCrsState() {
    const current = activeCrs();
    for (const crs of COORD_SYSTEMS) {
      crsButtons[crs].setAttribute('aria-pressed', String(crs === current));
    }
  }

  function elevationText(point) {
    if (!point) return t('coordinates.elevationUnavailable');
    if (point.eleSource === 'loading') return t('coordinates.elevationLoading');
    const value = Number(point.ele);
    if (!Number.isFinite(value)) return t('coordinates.elevationUnavailable');
    const formatted = formatElevation(value);
    if (point.eleSource === 'dem') {
      return t('coordinates.elevationDem', { elevation: formatted });
    }
    return t('coordinates.elevation', { elevation: formatted });
  }

  function paint(target, coordinate, elevationTextValue) {
    sheet.hidden = !coordinate;
    result.hidden = !coordinate;
    output.textContent = coordinate;
    elevation.textContent = elevationTextValue;
    weather.hidden = !coordinate;
    actionsRow.hidden = !coordinate;
    if (isMobilePlatform() && active) {
      hint.hidden = Boolean(coordinate);
    }
    if (target) result.dataset.target = target;
  }

  function hideSnap() {
    if (moveFrame) {
      cancelAnimationFrame(moveFrame);
      moveFrame = 0;
    }
    snapIndicator.hide();
  }

  function stop() {
    if (!active) return;
    active = false;
    demRequestId += 1;
    hideSnap();
    clearTimeout(highlightTimer);
    panel()?.classList.remove('is-picking');
    document.body?.classList.remove('mobile-coord-picking');
    sheet.classList.remove('is-mobile-docked');
    if (sheet.parentElement !== view) {
      view.append(sheet);
    }
    map.getContainer().classList.remove('is-coordinate-picking');
    if (restoredProfileToggle) {
      const btn = restoredProfileToggle;
      restoredProfileToggle = null;
      const profileEl = document.getElementById('profile');
      if (btn.isConnected && (profileEl?.classList.contains('collapsed') || btn.getAttribute('aria-expanded') === 'false')) {
        btn.click();
      }
    }
    hint.hidden = true;
    if (highlight) map.removeLayer(highlight);
    highlight = null;
    highlightEleNode = null;
  }

  function begin() {
    active = true;
    map.closePopup();
    panel()?.classList.add('is-picking');
    if (document.body?.classList.contains('mobile-hud')) {
      document.body.classList.add('mobile-coord-picking');
      sheet.classList.add('is-mobile-docked');
      document.body.append(sheet);
      const profileEl = document.getElementById('profile');
      const profileToggle = document.querySelector('#profile .profile-collapse-toggle');
      if (
        profileToggle instanceof HTMLButtonElement
        && profileEl
        && !profileEl.hidden
        && !profileEl.classList.contains('collapsed')
        && profileToggle.getAttribute('aria-expanded') !== 'false'
      ) {
        restoredProfileToggle = profileToggle;
        profileToggle.click();
      }
    }
    map.getContainer().classList.add('is-coordinate-picking');
    hint.hidden = isMobilePlatform() && Boolean(copiedPoint);
    renderToolbox();
  }

  function showPoint(point, targetKey, coordinate, snapKind, ephemeral) {
    clearTimeout(highlightTimer);
    if (highlight) map.removeLayer(highlight);
    highlightEleNode = null;
    const snapped = Boolean(snapKind);
    const snapTextKey = snapKind === 'track' ? 'coordinates.snapTrack' : 'coordinates.snapMarker';
    const rootStyle = typeof document !== 'undefined' && document.documentElement
      ? getComputedStyle(document.documentElement)
      : null;
    const coordAccent = rootStyle?.getPropertyValue('--coord-label-accent').trim()
      || rootStyle?.getPropertyValue('--accent').trim()
      || '#2f9bff';
    const halo = L.circleMarker([point.lat, point.lon], {
      radius: 20,
      color: coordAccent,
      weight: 2,
      opacity: 0.95,
      fill: false,
      interactive: false,
      className: 'coordinate-focus-halo',
      pane: 'markerPane',
    });
    const dot = L.circleMarker([point.lat, point.lon], {
      radius: 5.5,
      color: '#ffffff',
      weight: 2.2,
      fillColor: coordAccent,
      fillOpacity: 1,
      interactive: false,
      className: 'coordinate-focus-dot',
      pane: 'markerPane',
    });
    const label = el('div', snapped ? 'coordinate-focus-label is-snapped' : 'coordinate-focus-label');
    const eleEl = el('small', 'coordinate-focus-elevation', elevationText(point));
    label.append(
      el('strong', null, t(`coordinates.${targetKey}`)),
      el('small', 'coordinate-focus-details',
        snapped ? `${t(snapTextKey)} \u00b7 ${coordinate}` : coordinate),
      eleEl,
    );
    const tag = L.marker([point.lat, point.lon], {
      interactive: false,
      keyboard: false,
      zIndexOffset: 2400,
      icon: L.divIcon({
        className: 'coordinate-focus-tag',
        html: label,
        iconAnchor: [-16, 28],
      }),
    });
    highlightEleNode = eleEl;
    const layers = [halo, dot, tag];
    if (snapKind) {
      const reticle = createSnapReticleMarker(L, point, {
        kind: snapKind,
        animate: false,
        zIndexOffset: 2300,
      });
      if (reticle) layers.push(reticle);
    }
    highlight = L.layerGroup(layers).addTo(map);
    if (ephemeral) {
      highlightTimer = setTimeout(() => {
        if (highlight) map.removeLayer(highlight);
        highlight = null;
        highlightEleNode = null;
      }, 1800);
    }
  }

  function scheduleCopy(coordinate) {
    clearTimeout(copyTimer);
    copyTimer = setTimeout(async () => {
      copyTimer = 0;
      try {
        await copyText(coordinate);
      } catch (error) {
        showToast(t('coordinates.copyFailed', { detail: error.message }), 4000);
      }
    }, 150);
  }

  function queryDemElevation(point, reqId) {
    Promise.resolve()
      .then(() => lookupElevation(point.lat, point.lon))
      .then((demEle) => {
        if (reqId !== demRequestId || !copiedPoint) return;
        if (demEle !== null && Number.isFinite(demEle)) {
          copiedPoint.ele = demEle;
          copiedPoint.eleSource = 'dem';
        } else {
          copiedPoint.ele = null;
          copiedPoint.eleSource = null;
        }
        const text = elevationText(copiedPoint);
        elevation.textContent = text;
        if (highlightEleNode) highlightEleNode.textContent = text;
      })
      .catch(() => {
        if (reqId !== demRequestId || !copiedPoint) return;
        copiedPoint.ele = null;
        copiedPoint.eleSource = null;
        const text = elevationText(copiedPoint);
        elevation.textContent = text;
        if (highlightEleNode) highlightEleNode.textContent = text;
      });
  }

  function copy(point, targetKey, { focus = false, snapKind = null, ephemeral = false } = {}) {
    if (!point) return;
    const coordinate = formatDisplayCoord(point);
    const hasEle = point.ele !== null && point.ele !== undefined && Number.isFinite(Number(point.ele));
    copiedTargetKey = targetKey;
    copiedSnapKind = snapKind;
    copiedPoint = {
      lat: Number(point.lat),
      lon: Number(point.lon),
      ele: hasEle ? Number(point.ele) : null,
      eleSource: hasEle ? 'track' : 'loading',
    };
    demRequestId += 1;
    const reqId = demRequestId;
    paint(targetKey, coordinate, elevationText(copiedPoint));
    showPoint(copiedPoint, targetKey, coordinate, snapKind, ephemeral);
    if (focus) focusCoordinate(point);
    scheduleCopy(coordinate);
    if (!hasEle) {
      queryDemElevation(copiedPoint, reqId);
    }
  }

  function render() {
    syncCrsState();
    const targets = coordinatePoints();
    for (const option of view.querySelectorAll('[data-coordinate]')) {
      const mode = option.dataset.coordinate;
      option.disabled = !targets[mode];
      option.title = targets[mode]
        ? `${t(`coordinates.${mode}`)}: ${formatDisplayCoord(targets[mode])}`
        : t('coordinates.unavailable');
      option.setAttribute('aria-label', option.title);
    }
    if (copiedPoint) {
      elevation.textContent = elevationText(copiedPoint);
    }
    syncWeatherHint();
  }

  function relabel() {
    back.querySelector('span').textContent = t('toolbox.back');
    title.textContent = t('coordinates.title');
    crsSwitch.setAttribute('aria-label', t('coordinates.crsLabel'));
    for (const crs of COORD_SYSTEMS) {
      crsButtons[crs].title = t(`coordinates.crs.${crs}Hint`);
      crsButtons[crs].setAttribute('aria-label', crsButtons[crs].title);
    }
    for (const option of view.querySelectorAll('[data-coordinate]')) {
      option.querySelector('span').textContent = t(`coordinates.${option.dataset.coordinate}`);
    }
    result.querySelector('span').textContent = t('coordinates.result');
    const eleText = elevationText(copiedPoint);
    elevation.textContent = eleText;
    if (highlightEleNode && copiedPoint) highlightEleNode.textContent = eleText;
    amapLabel.textContent = t('coordinates.openAmap');
    amapBtn.title = t('coordinates.openAmapHint');
    amapBtn.setAttribute('aria-label', amapBtn.title);
    googleLabel.textContent = t('coordinates.openGoogle');
    googleBtn.title = t('coordinates.openGoogleHint');
    googleBtn.setAttribute('aria-label', googleBtn.title);
    syncWeatherHint();
    renderHint();
    snapIndicator.relabel();
    render();
  }

  function onMouseMove(event) {
    if (!active) return;
    if (event.originalEvent?.target?.closest?.('.leaflet-control')) {
      hideSnap();
      return;
    }
    if (moveFrame) return;
    const latlng = event.latlng;
    moveFrame = requestAnimationFrame(() => {
      moveFrame = 0;
      if (!active) return;
      snapIndicator.show(snapMarker(latlng));
    });
  }

  map.on('mousemove', onMouseMove);
  map.on('mouseout', hideSnap);
  map.on('movestart zoomstart', hideSnap);

  map.getContainer().addEventListener('click', (event) => {
    if (!active || event.target.closest('.leaflet-control')) return;
    event.preventDefault();
    event.stopPropagation();
    hideSnap();
    const target = snapMarker(map.mouseEventToLatLng(event));
    if (target) {
      const snapKind = target.kind === 'marker' || target.kind === 'track' ? target.kind : null;
      copy(target, 'picked', { snapKind, ephemeral: false });
    }
  }, { capture: true, signal });

  function destroy() {
    lifecycle.abort();
    demRequestId += 1;
    hideSnap();
    document.body?.classList.remove('mobile-coord-picking');
    sheet.remove();
    restoredProfileToggle = null;
    map.off('mousemove', onMouseMove);
    map.off('mouseout', hideSnap);
    map.off('movestart zoomstart', hideSnap);
    snapIndicator.destroy();
    clearTimeout(highlightTimer);
    clearTimeout(copyTimer);
    if (highlight) map.removeLayer(highlight);
    highlightEleNode = null;
    hint.remove();
  }

  return {
    view,
    begin,
    stop,
    render,
    relabel,
    destroy,
    isActive: () => active,
  };
}
