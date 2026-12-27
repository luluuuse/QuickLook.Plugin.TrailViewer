// Chromium Liquid Glass rim-lens (SVG displacement + 3-pass RGB chromatic split).

const SVG_NS = 'http://www.w3.org/2000/svg';
const LENS_SELECTORS = [
  '#info',
  '#splits',
  '#track-selector',
  '#profile',
  '.compare-banner',
  '.photo-popup .leaflet-popup-content-wrapper',
];

const MIN_LENS_DIM = 32;
const RIM_MAX = 38;
const RIM_OFFSET_FACTOR = 1.0;
const DEFAULT_SPLIT_DARK = 0.12;
const NARROW_SPLIT_DARK = 0.07;
const DEFAULT_SPLIT_LIGHT = 0.06;
const NARROW_SPLIT_LIGHT = 0.035;

/** @param {number} width @param {number} height */
export function computeRimWidth(width, height) {
  const shortSide = Math.min(width, height);
  if (!Number.isFinite(shortSide) || shortSide <= 0) return 4;
  return Math.max(4, Math.min(RIM_MAX, Math.round(shortSide / 4)));
}

/** @param {number} d @param {number} rim */
export function computeRimOffset(d, rim) {
  if (!Number.isFinite(d) || !Number.isFinite(rim) || rim <= 0 || d >= rim) return 0;
  const clamped = Math.max(0, d);
  return RIM_OFFSET_FACTOR * rim * Math.pow(1 - clamped / rim, 2.6);
}

/** @param {number} rim @param {number} [split] */
export function computeChromaticScales(rim, split = DEFAULT_SPLIT_DARK) {
  const base = 2 * RIM_OFFSET_FACTOR * Math.max(4, rim);
  const delta = Math.max(0, Math.min(0.25, split));
  return {
    red: Number((base * (1 + delta)).toFixed(2)),
    green: Number(base.toFixed(2)),
    blue: Number((base * (1 - delta)).toFixed(2)),
  };
}

/**
 * Compute an RGBA displacement map for a rounded rectangle thick-slab rim.
 * Red = horizontal bend, Green = vertical bend, 128 = neutral (middle stays flat).
 * @param {number} width
 * @param {number} height
 * @param {number} radius
 * @param {number} rim
 * @returns {Uint8ClampedArray}
 */
export function buildDisplacementPixels(width, height, radius, rim) {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  const data = new Uint8ClampedArray(w * h * 4);
  const maxOffset = Math.max(1e-6, RIM_OFFSET_FACTOR * rim);
  const halfW = w / 2;
  const halfH = h / 2;
  const innerW = Math.max(0, halfW - r);
  const innerH = Math.max(0, halfH - r);

  for (let y = 0; y < h; y += 1) {
    const py = y + 0.5 - halfH;
    const ay = Math.abs(py);
    const sy = py < 0 ? -1 : 1;
    const qy = ay - innerH;

    for (let x = 0; x < w; x += 1) {
      const idx = (y * w + x) * 4;
      const px = x + 0.5 - halfW;
      const ax = Math.abs(px);
      const sx = px < 0 ? -1 : 1;
      const qx = ax - innerW;

      // Signed distance to rounded-rect boundary (negative inside, positive outside).
      const outX = Math.max(qx, 0);
      const outY = Math.max(qy, 0);
      const outsideDist = Math.hypot(outX, outY);
      const insideDist = Math.min(Math.max(qx, qy), 0);
      const sdf = outsideDist + insideDist - r;
      const d = -sdf; // inward distance from edge

      if (d < 0 || d >= rim) {
        data[idx] = 128;
        data[idx + 1] = 128;
        data[idx + 2] = 128;
        data[idx + 3] = 255;
        continue;
      }

      // Compute outward normal, then negate for inward refraction direction.
      let nx = 0;
      let ny = 0;
      if (outsideDist > 1e-6) {
        nx = -(sx * (outX / outsideDist));
        ny = -(sy * (outY / outsideDist));
      } else if (qx > qy) {
        nx = -sx;
        ny = 0;
      } else {
        nx = 0;
        ny = -sy;
      }

      const offset = computeRimOffset(d, rim);
      const mag = offset / maxOffset;
      const red = Math.max(0, Math.min(255, Math.round(128 + nx * mag * 127)));
      const green = Math.max(0, Math.min(255, Math.round(128 + ny * mag * 127)));

      data[idx] = red;
      data[idx + 1] = green;
      data[idx + 2] = 128;
      data[idx + 3] = 255;
    }
  }
  return data;
}

export function supportsBackdropUrlFilter() {
  if (typeof CSS === 'undefined' || typeof CSS.supports !== 'function') return false;
  if (typeof navigator !== 'undefined' && /firefox/i.test(navigator.userAgent || '')) return false;
  return CSS.supports('backdrop-filter', 'url(#a)');
}

/** @param {string} id @param {number} width @param {number} height @param {string} dataUrl @param {{ red: number, green: number, blue: number }} scales */
function createFilterSvg(id, width, height, dataUrl, scales) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.position = 'fixed';
  svg.style.width = '0';
  svg.style.height = '0';
  svg.style.pointerEvents = 'none';
  svg.style.overflow = 'hidden';

  const defs = document.createElementNS(SVG_NS, 'defs');
  const filter = document.createElementNS(SVG_NS, 'filter');
  filter.setAttribute('id', id);
  filter.setAttribute('x', '0%');
  filter.setAttribute('y', '0%');
  filter.setAttribute('width', '100%');
  filter.setAttribute('height', '100%');
  filter.setAttribute('color-interpolation-filters', 'sRGB');

  const feImage = document.createElementNS(SVG_NS, 'feImage');
  feImage.setAttribute('href', dataUrl);
  feImage.setAttribute('x', '0');
  feImage.setAttribute('y', '0');
  feImage.setAttribute('width', String(width));
  feImage.setAttribute('height', String(height));
  feImage.setAttribute('preserveAspectRatio', 'none');
  feImage.setAttribute('result', 'dispMap');

  const makePass = (channel, scale, matrix) => {
    const disp = document.createElementNS(SVG_NS, 'feDisplacementMap');
    disp.setAttribute('in', 'SourceGraphic');
    disp.setAttribute('in2', 'dispMap');
    disp.setAttribute('scale', String(scale));
    disp.setAttribute('xChannelSelector', 'R');
    disp.setAttribute('yChannelSelector', 'G');
    disp.setAttribute('result', `disp-${channel}`);

    const mat = document.createElementNS(SVG_NS, 'feColorMatrix');
    mat.setAttribute('in', `disp-${channel}`);
    mat.setAttribute('type', 'matrix');
    mat.setAttribute('values', matrix);
    mat.setAttribute('result', `chan-${channel}`);
    return { disp, mat };
  };

  const rPass = makePass('r', scales.red, '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0');
  const gPass = makePass('g', scales.green, '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0');
  const bPass = makePass('b', scales.blue, '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0');

  const blendRG = document.createElementNS(SVG_NS, 'feBlend');
  blendRG.setAttribute('in', 'chan-r');
  blendRG.setAttribute('in2', 'chan-g');
  blendRG.setAttribute('mode', 'screen');
  blendRG.setAttribute('result', 'chan-rg');

  const blendRGB = document.createElementNS(SVG_NS, 'feBlend');
  blendRGB.setAttribute('in', 'chan-rg');
  blendRGB.setAttribute('in2', 'chan-b');
  blendRGB.setAttribute('mode', 'screen');

  filter.append(
    feImage,
    rPass.disp, rPass.mat,
    gPass.disp, gPass.mat,
    bPass.disp, bPass.mat,
    blendRG,
    blendRGB,
  );
  defs.append(filter);
  svg.append(defs);
  return {
    svg,
    feImage,
    dispR: rPass.disp,
    dispG: gPass.disp,
    dispB: bPass.disp,
  };
}

/** @param {string} dataUrl */
function decodeDataUrl(dataUrl) {
  return new Promise((resolve) => {
    const img = new Image();
    img.src = dataUrl;
    if (typeof img.decode === 'function') {
      img.decode().then(() => resolve(true)).catch(() => resolve(true));
    } else {
      img.onload = () => resolve(true);
      img.onerror = () => resolve(true);
    }
  });
}

/**
 * @param {{ getTheme: () => string }} options
 */
export function createLiquidGlassController({ getTheme }) {
  const supported = supportsBackdropUrlFilter();
  let destroyed = false;
  let filterSeq = 0;
  let rafId = 0;
  /** @type {Element | null} */
  let observedPopupPane = null;

  /** @type {Map<string, { dataUrl: string, ready: Promise<boolean> }>} */
  const mapCache = new Map();
  /**
   * @type {Map<HTMLElement, {
   *   id: string,
   *   svg: SVGSVGElement,
   *   feImage: SVGFEImageElement,
   *   dispR: SVGFEDisplacementMapElement,
   *   dispG: SVGFEDisplacementMapElement,
   *   dispB: SVGFEDisplacementMapElement,
   *   cacheKey: string,
   *   split: number,
   *   width: number,
   *   height: number,
   *   readyToken: number,
   * }>}
   */
  const surfaceState = new Map();
  const observed = new Set();

  const reducedTransparency = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-transparency: reduce)')
    : null;
  const forcedColors = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(forced-colors: active)')
    : null;

  function isLensAllowed() {
    if (!supported || destroyed) return false;
    if (getTheme() !== 'ios') return false;
    if (document.body?.classList.contains('no-map')) return false;
    if (reducedTransparency?.matches || forcedColors?.matches) return false;
    return true;
  }

  /** @param {number} width @param {number} height @param {number} radius @param {number} rim */
  function getOrBuildMap(width, height, radius, rim) {
    const qRadius = Math.round(radius);
    const aspectBucket = Math.max(1, Math.min(12, Math.round((width / Math.max(1, height)) * 2)));
    const cacheKey = `${qRadius}:${rim}:${aspectBucket}`;
    const existing = mapCache.get(cacheKey);
    if (existing) return { cacheKey, entry: existing };

    // Build a compact canonical map preserving the exact radius/rim ratio for crisp corner curves.
    const maxDim = 256;
    const scale = Math.min(1, maxDim / Math.max(width, height));
    const mapW = Math.max(32, Math.round(width * scale));
    const mapH = Math.max(32, Math.round(height * scale));
    const mapR = qRadius * scale;
    const mapRim = Math.max(3, rim * scale);

    const canvas = document.createElement('canvas');
    canvas.width = mapW;
    canvas.height = mapH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const pixels = buildDisplacementPixels(mapW, mapH, mapR, mapRim);
    const imageData = ctx.createImageData(mapW, mapH);
    imageData.data.set(pixels);
    ctx.putImageData(imageData, 0, 0);
    const dataUrl = canvas.toDataURL('image/png');
    const entry = { dataUrl, ready: decodeDataUrl(dataUrl) };
    mapCache.set(cacheKey, entry);
    return { cacheKey, entry };
  }

  /** @param {HTMLElement} el */
  function clearSurface(el) {
    el.style.removeProperty('--lg-lens-filter');
    const state = surfaceState.get(el);
    if (state) {
      state.svg.remove();
      surfaceState.delete(el);
    }
  }

  function clearAll() {
    for (const el of [...surfaceState.keys()]) {
      clearSurface(el);
    }
  }

  /** @param {HTMLElement} el */
  function syncSurface(el) {
    if (!isLensAllowed()) {
      clearSurface(el);
      return;
    }
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') {
      el.style.removeProperty('--lg-lens-filter');
      return;
    }
    if (style.willChange && style.willChange !== 'auto') {
      el.style.removeProperty('--lg-lens-filter');
      return;
    }
    const rect = el.getBoundingClientRect();
    const width = Math.round(rect.width);
    const height = Math.round(rect.height);
    if (width < MIN_LENS_DIM || height < MIN_LENS_DIM) {
      el.style.removeProperty('--lg-lens-filter');
      return;
    }

    const radius = parseFloat(style.borderTopLeftRadius) || 16;
    const rim = computeRimWidth(width, height);
    const isLightMap = document.documentElement.dataset.mapTone === 'light';
    const isNarrow = Math.min(width, height) < 96;
    const split = isLightMap
      ? (isNarrow ? NARROW_SPLIT_LIGHT : DEFAULT_SPLIT_LIGHT)
      : (isNarrow ? NARROW_SPLIT_DARK : DEFAULT_SPLIT_DARK);
    const scales = computeChromaticScales(rim, split);
    const built = getOrBuildMap(width, height, radius, rim);
    if (!built) return;

    const { cacheKey, entry } = built;
    let state = surfaceState.get(el);
    if (!state) {
      filterSeq += 1;
      const id = `lg-lens-${filterSeq}`;
      const nodes = createFilterSvg(id, width, height, entry.dataUrl, scales);
      document.body.append(nodes.svg);
      state = {
        id,
        ...nodes,
        cacheKey,
        split,
        width,
        height,
        readyToken: 0,
      };
      surfaceState.set(el, state);
      const token = (state.readyToken += 1);
      entry.ready.then(() => {
        if (destroyed || !isLensAllowed()) return;
        const current = surfaceState.get(el);
        if (!current || current.readyToken !== token) return;
        el.style.setProperty('--lg-lens-filter', `url(#${current.id})`);
      });
      return;
    }

    // On resize: move/size the feImage without rebuilding when radius/rim/aspect match.
    if (state.width !== width || state.height !== height) {
      state.width = width;
      state.height = height;
      state.feImage.setAttribute('width', String(width));
      state.feImage.setAttribute('height', String(height));
    }
    if (state.cacheKey !== cacheKey) {
      state.cacheKey = cacheKey;
      state.split = split;
      state.feImage.setAttribute('href', entry.dataUrl);
      state.dispR.setAttribute('scale', String(scales.red));
      state.dispG.setAttribute('scale', String(scales.green));
      state.dispB.setAttribute('scale', String(scales.blue));
      const token = (state.readyToken += 1);
      entry.ready.then(() => {
        if (destroyed || !isLensAllowed()) return;
        const current = surfaceState.get(el);
        if (!current || current.readyToken !== token) return;
        el.style.setProperty('--lg-lens-filter', `url(#${current.id})`);
      });
    } else {
      if (state.split !== split) {
        state.split = split;
        state.dispR.setAttribute('scale', String(scales.red));
        state.dispG.setAttribute('scale', String(scales.green));
        state.dispB.setAttribute('scale', String(scales.blue));
      }
      if (!el.style.getPropertyValue('--lg-lens-filter')) {
        el.style.setProperty('--lg-lens-filter', `url(#${state.id})`);
      }
    }
  }

  let lastNoMap = Boolean(document.body?.classList.contains('no-map'));
  let lastResizing = Boolean(document.documentElement?.classList.contains('is-window-resizing'));
  let pendingResizeSync = false;

  const resizeObserver = typeof ResizeObserver === 'function'
    ? new ResizeObserver((entries) => {
        if (!isLensAllowed()) return;
        if (document.documentElement?.classList.contains('is-window-resizing')) {
          pendingResizeSync = true;
          return;
        }
        for (const entry of entries) {
          if (entry.target instanceof HTMLElement) {
            syncSurface(entry.target);
          }
        }
      })
    : null;

  const popupObserver = typeof MutationObserver === 'function'
    ? new MutationObserver(() => scheduleSync())
    : null;

  function ensurePopupPaneObserved() {
    if (!popupObserver) return;
    const pane = document.querySelector('.leaflet-popup-pane');
    if (pane && pane !== observedPopupPane) {
      popupObserver.disconnect();
      popupObserver.observe(pane, { childList: true });
      observedPopupPane = pane;
    }
  }

  function discoverAndSync() {
    rafId = 0;
    if (destroyed) return;
    ensurePopupPaneObserved();
    if (!isLensAllowed()) {
      clearAll();
      return;
    }
    if (document.documentElement?.classList.contains('is-window-resizing')) {
      pendingResizeSync = true;
      return;
    }
    pendingResizeSync = false;
    const candidates = document.querySelectorAll(LENS_SELECTORS.join(', '));
    const activeSet = new Set();
    for (const node of candidates) {
      if (!(node instanceof HTMLElement)) continue;
      activeSet.add(node);
      if (resizeObserver && !observed.has(node)) {
        resizeObserver.observe(node);
        observed.add(node);
      }
      syncSurface(node);
    }
    for (const el of [...surfaceState.keys()]) {
      if (!activeSet.has(el) || !el.isConnected) {
        clearSurface(el);
      }
    }
  }

  function scheduleSync() {
    if (destroyed || rafId) return;
    rafId = requestAnimationFrame(discoverAndSync);
  }

  const rootObserver = typeof MutationObserver === 'function'
    ? new MutationObserver((mutations) => {
        let shouldSync = false;
        for (const mutation of mutations) {
          if (mutation.target === document.body && mutation.attributeName === 'class') {
            const nextNoMap = Boolean(document.body?.classList.contains('no-map'));
            if (nextNoMap !== lastNoMap) {
              lastNoMap = nextNoMap;
              shouldSync = true;
            }
          } else if (mutation.target === document.documentElement && mutation.attributeName === 'class') {
            const nextResizing = Boolean(document.documentElement?.classList.contains('is-window-resizing'));
            if (nextResizing !== lastResizing) {
              lastResizing = nextResizing;
              if (!nextResizing && pendingResizeSync) {
                pendingResizeSync = false;
                shouldSync = true;
              }
            }
          } else {
            shouldSync = true;
          }
        }
        if (shouldSync) scheduleSync();
      })
    : null;

  if (rootObserver && document.documentElement) {
    rootObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-map-tone', 'class'],
    });
  }
  if (rootObserver && document.body) {
    rootObserver.observe(document.body, {
      attributes: true,
      attributeFilter: ['class'],
    });
  }

  const onMediaChange = () => scheduleSync();
  reducedTransparency?.addEventListener?.('change', onMediaChange);
  forcedColors?.addEventListener?.('change', onMediaChange);

  scheduleSync();

  return {
    refresh: scheduleSync,
    destroy() {
      destroyed = true;
      if (rafId) cancelAnimationFrame(rafId);
      rootObserver?.disconnect();
      popupObserver?.disconnect();
      observedPopupPane = null;
      resizeObserver?.disconnect();
      observed.clear();
      reducedTransparency?.removeEventListener?.('change', onMediaChange);
      forcedColors?.removeEventListener?.('change', onMediaChange);
      clearAll();
      mapCache.clear();
    },
  };
}
