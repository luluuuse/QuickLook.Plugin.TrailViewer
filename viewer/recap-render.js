// High-craft 9:16 (1080x1920) Canvas 2D poster renderer for Annual Trail Recap.
// Zero external dependencies; renders full track specimen wall, offline national map,
// independent elevation peak skyline, pro hardest-day telemetry, volumetric solar sky,
// and stacked Mountain DNA ridge waves.

import { CHINA_MAP_BOUNDS, CHINA_NINE_DASH, CHINA_PROVINCES, findChinaProvince } from './recap-china-map.js';
import { WORLD_COUNTRIES, WORLD_MAP_BOUNDS, findWorldCountry } from './recap-world-map.js';
import { sampleElevationGrid } from './dem-elevation.js';
import { FEET_PER_METER, METERS_PER_MILE, formatSpeed, isImperial } from './format.js';

const distUnit = () => (isImperial() ? 'mi' : 'km');
const eleUnit = () => (isImperial() ? 'ft' : 'm');
const fmtDistVal = (meters, digits = 1) => ((meters || 0) / (isImperial() ? METERS_PER_MILE : 1000)).toFixed(digits);
const fmtDist = (meters, digits = 1, tight = false) => `${fmtDistVal(meters, digits)}${tight ? '' : ' '}${distUnit()}`;
const fmtDistRound = (meters) => `${Math.round((meters || 0) / (isImperial() ? METERS_PER_MILE : 1000)).toLocaleString()} ${distUnit()}`;
const fmtKm = (km, digits = 1, tight = false) => fmtDist((km || 0) * 1000, digits, tight);
const fmtKmRound = (km) => fmtDistRound((km || 0) * 1000);
const fmtEleVal = (meters) => Math.round((meters || 0) * (isImperial() ? FEET_PER_METER : 1)).toLocaleString();
const fmtEle = (meters, tight = false) => `${fmtEleVal(meters)}${tight ? '' : ' '}${eleUnit()}`;
const fmtEleShort = (meters) => {
  const v = Math.round((meters || 0) * (isImperial() ? FEET_PER_METER : 1));
  return v >= 1000 ? `${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1)}k` : `${v}${eleUnit()}`;
};
const fmtClimbRate = (mPerKm) => (isImperial()
  ? `${Math.round((mPerKm || 0) * FEET_PER_METER * (METERS_PER_MILE / 1000))} ft/mi`
  : `${Math.round(mPerKm || 0)} m/km`);
const tierLabels = () => (isImperial() ? ['<6', '6–11', '11–16', '16+ mi'] : ['<10', '10–18', '18–26', '26+ km']);

export const RECAP_FULL_W = 1080;
export const RECAP_FULL_H = 1920;

const FULL_W = RECAP_FULL_W;
const FULL_H = RECAP_FULL_H;

const FONT_SANS = '"Segoe UI Variable Display", "Segoe UI", "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif';
const FONT_MONO = '"Cascadia Mono", "Consolas", ui-monospace, monospace';

const SKINS = {
  night: {
    id: 'night',
    isDark: true,
    bgTop: '#080d15',
    bgMid: '#0e1624',
    bgBot: '#131f30',
    cardBg: 'rgba(255, 255, 255, 0.055)',
    cardBgStrong: 'rgba(255, 255, 255, 0.085)',
    cardBorder: 'rgba(255, 255, 255, 0.12)',
    contour: 'rgba(130, 178, 225, 0.06)',
    ink: '#f4f7fb',
    inkSoft: 'rgba(226, 236, 248, 0.76)',
    inkMute: 'rgba(180, 198, 220, 0.50)',
    accent: '#38d39f',
    accentAlt: '#38bdf8',
    gold: '#fbbf24',
    warm: '#f59e0b',
    danger: '#f43f5e',
    trackStroke: '#4be3b5',
    trackGlow: 'rgba(56, 211, 159, 0.34)',
    mapFill: 'rgba(30, 52, 82, 0.58)',
    mapStroke: 'rgba(110, 175, 235, 0.55)',
    mapGuide: 'rgba(120, 175, 230, 0.16)',
    dnaMask: '#0b121e',
  },
  swiss: {
    id: 'swiss',
    isDark: false,
    bgTop: '#eff4f8',
    bgMid: '#e7f0f5',
    bgBot: '#dfeaef',
    cardBg: 'rgba(250, 253, 255, 0.86)',
    cardBgStrong: 'rgba(242, 248, 252, 0.94)',
    cardBorder: 'rgba(34, 74, 110, 0.19)',
    contour: 'rgba(59, 103, 140, 0.16)',
    ink: '#13202c',
    inkSoft: 'rgba(19, 32, 44, 0.78)',
    inkMute: 'rgba(19, 32, 44, 0.56)',
    accent: '#e84a27',
    accentAlt: '#0e7c66',
    gold: '#d97706',
    warm: '#0f5fa8',
    danger: '#e84a27',
    trackStroke: '#e84a27',
    trackGlow: 'rgba(232, 74, 39, 0.22)',
    mapFill: 'rgba(59, 103, 140, 0.12)',
    mapStroke: 'rgba(34, 74, 110, 0.50)',
    mapGuide: 'rgba(59, 103, 140, 0.16)',
    dnaMask: '#e9f1f6',
  },
  navy: {
    id: 'navy',
    isDark: true,
    bgTop: '#0C1A36',
    bgMid: '#102040',
    bgBot: '#132347',
    cardBg: 'rgba(19, 37, 72, 0.78)',
    cardBgStrong: 'rgba(26, 49, 94, 0.86)',
    cardBorder: 'rgba(106, 142, 194, 0.25)',
    contour: 'rgba(123, 150, 191, 0.085)',
    ink: '#F8F5EE',
    inkSoft: '#94AACB',
    inkMute: '#647EA3',
    accent: '#F5A623',
    accentAlt: '#7B96BF',
    gold: '#F5A623',
    warm: '#DFA06E',
    danger: '#FB5B7A',
    trackStroke: '#F5A623',
    trackGlow: 'rgba(245, 166, 35, 0.34)',
    mapFill: 'rgba(22, 43, 82, 0.72)',
    mapStroke: 'rgba(123, 150, 191, 0.45)',
    mapGuide: 'rgba(123, 150, 191, 0.16)',
    dnaMask: '#0F1F3E',
  },
};

function trackTitle(tr, zh) {
  if (!tr) return '--';
  return (zh ? tr.smartNameZh : tr.smartNameEn) || tr.name || '--';
}

function fmtClockHour(hourFloat) {
  if (!Number.isFinite(hourFloat)) return '--:--';
  const totalMin = Math.round(hourFloat * 60);
  const h = Math.floor(totalMin / 60) % 24;
  const m = totalMin % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function fmtDateShort(date, zh) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
  const m = date.getMonth() + 1;
  const d = date.getDate();
  return zh ? `${m}月${d}日` : `${date.getFullYear()}.${String(m).padStart(2, '0')}.${String(d).padStart(2, '0')}`;
}

function fmtDuration(sec, zh) {
  const totalMin = Math.max(1, Math.round((sec || 0) / 60));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h > 0 && m > 0) return zh ? `${h}h ${m}m` : `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

function fmtHours(sec, zh) {
  const h = (sec || 0) / 3600;
  if (h < 1) return zh ? `${Math.round((sec || 0) / 60)} 分钟` : `${Math.round((sec || 0) / 60)} min`;
  return zh ? `${h.toFixed(1)} 小时` : `${h.toFixed(1)} h`;
}

function fmtMinSpan(mins, zh) {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0 && m > 0) return zh ? `${h} 小时 ${m} 分` : `${h}h ${m}m`;
  if (h > 0) return zh ? `${h} 小时` : `${h}h`;
  return zh ? `${m} 分钟` : `${m}m`;
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  if (w <= 0 || h <= 0) return;
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function truncateText(ctx, text, maxWidth) {
  const str = String(text || '');
  if (ctx.measureText(str).width <= maxWidth) return str;
  let out = str;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

const NAVY_TOPO_CACHE = new Map();
const MAX_NAVY_TOPO_CACHE = 8;
const MAX_HARDEST_DEM_CACHE = 8;
const HARDEST_DEM_RENDER_CACHE = new Map();
const MAX_HARDEST_DEM_RENDER_CACHE = 8;

function releaseCanvas(canvas) {
  if (canvas && typeof canvas === 'object' && 'width' in canvas && 'height' in canvas) {
    canvas.width = 0;
    canvas.height = 0;
  }
}

function setBoundedMap(map, key, value, maxSize, onEvict) {
  if (map.has(key)) map.delete(key);
  while (map.size >= maxSize) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    const oldestVal = map.get(oldestKey);
    map.delete(oldestKey);
    onEvict?.(oldestVal);
  }
  map.set(key, value);
}

/** Release offscreen topographic & DEM caches when the recap modal closes. */
export function clearRecapRenderCaches() {
  for (const canvas of NAVY_TOPO_CACHE.values()) releaseCanvas(canvas);
  NAVY_TOPO_CACHE.clear();
  for (const canvas of HARDEST_DEM_RENDER_CACHE.values()) releaseCanvas(canvas);
  HARDEST_DEM_RENDER_CACHE.clear();
  hardestDemCache.clear();
  hardestDemInflight.clear();
}
const NAVY_PERLIN_GRADS = Array.from({ length: 16 }, (_, k) => {
  const a = (k * Math.PI * 2) / 16;
  return [Math.cos(a), Math.sin(a)];
});

function makeNavyPerm(seed) {
  let state = (seed * 1664525 + 1013904223) >>> 0;
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = state % (i + 1);
    const tmp = p[i];
    p[i] = p[j];
    p[j] = tmp;
  }
  const perm = new Uint8Array(512);
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  return perm;
}

function perlin2D(x, y, perm) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const xi = x0 & 255;
  const yi = y0 & 255;
  const xf = x - x0;
  const yf = y - y0;
  const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10);
  const v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);

  const gAA = NAVY_PERLIN_GRADS[perm[perm[xi] + yi] & 15];
  const gAB = NAVY_PERLIN_GRADS[perm[perm[xi] + yi + 1] & 15];
  const gBA = NAVY_PERLIN_GRADS[perm[perm[xi + 1] + yi] & 15];
  const gBB = NAVY_PERLIN_GRADS[perm[perm[xi + 1] + yi + 1] & 15];

  const x1 = gAA[0] * xf + gAA[1] * yf;
  const x2 = gBA[0] * (xf - 1) + gBA[1] * yf;
  const y1 = x1 + u * (x2 - x1);

  const x3 = gAB[0] * xf + gAB[1] * (yf - 1);
  const x4 = gBB[0] * (xf - 1) + gBB[1] * (yf - 1);
  const y2 = x3 + u * (x4 - x3);

  return y1 + v * (y2 - y1);
}

function extractSmoothContours(field, cols, rows, lv) {
  const dx = FULL_W / cols;
  const dy = FULL_H / rows;
  const interp = (v1, v2) => {
    const d = v2 - v1;
    if (Math.abs(d) < 1e-7) return 0.5;
    const t = (lv - v1) / d;
    return t < 0 ? 0 : (t > 1 ? 1 : t);
  };

  /** @type {Map<number, Array<{ to: number, p1: [number, number], p2: [number, number] }>>} */
  const adj = new Map();
  const stride = cols + 2;
  const hKey = (r, c) => r * stride + c;
  const vKey = (r, c) => 1000000 + r * stride + c;
  const addSeg = (k1, p1, k2, p2) => {
    let a1 = adj.get(k1);
    if (!a1) {
      a1 = [];
      adj.set(k1, a1);
    }
    a1.push({ to: k2, p1, p2 });
    let a2 = adj.get(k2);
    if (!a2) {
      a2 = [];
      adj.set(k2, a2);
    }
    a2.push({ to: k1, p1: p2, p2: p1 });
  };

  for (let r = 0; r < rows; r++) {
    const r0 = r * (cols + 1);
    const r1 = (r + 1) * (cols + 1);
    const y0 = r * dy;
    const y1 = y0 + dy;
    for (let c = 0; c < cols; c++) {
      const tl = field[r0 + c];
      const tr = field[r0 + c + 1];
      const br = field[r1 + c + 1];
      const bl = field[r1 + c];

      const mask = (tl >= lv ? 8 : 0)
        | (tr >= lv ? 4 : 0)
        | (br >= lv ? 2 : 0)
        | (bl >= lv ? 1 : 0);
      if (mask === 0 || mask === 15) continue;

      const x0 = c * dx;
      const x1 = x0 + dx;
      const kT = hKey(r, c);
      const pT = /** @type {[number, number]} */ ([x0 + interp(tl, tr) * dx, y0]);
      const kB = hKey(r + 1, c);
      const pB = /** @type {[number, number]} */ ([x0 + interp(bl, br) * dx, y1]);
      const kL = vKey(r, c);
      const pL = /** @type {[number, number]} */ ([x0, y0 + interp(tl, bl) * dy]);
      const kR = vKey(r, c + 1);
      const pR = /** @type {[number, number]} */ ([x1, y0 + interp(tr, br) * dy]);

      switch (mask) {
        case 1:
        case 14:
          addSeg(kL, pL, kB, pB);
          break;
        case 2:
        case 13:
          addSeg(kB, pB, kR, pR);
          break;
        case 3:
        case 12:
          addSeg(kL, pL, kR, pR);
          break;
        case 4:
        case 11:
          addSeg(kT, pT, kR, pR);
          break;
        case 5:
          addSeg(kL, pL, kT, pT);
          addSeg(kB, pB, kR, pR);
          break;
        case 6:
        case 9:
          addSeg(kT, pT, kB, pB);
          break;
        case 7:
        case 8:
          addSeg(kL, pL, kT, pT);
          break;
        case 10:
          addSeg(kL, pL, kB, pB);
          addSeg(kT, pT, kR, pR);
          break;
        default:
          break;
      }
    }
  }

  const visited = new Set();
  const edgeId = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);
  const nodes = [...adj.keys()].sort((a, b) => (adj.get(a)?.length || 0) - (adj.get(b)?.length || 0));
  const polylines = [];

  for (const start of nodes) {
    const startEdges = adj.get(start) || [];
    for (const edge of startEdges) {
      const eid = edgeId(start, edge.to);
      if (visited.has(eid)) continue;
      visited.add(eid);
      const pts = [edge.p1, edge.p2];
      let cur = edge.to;
      while (true) {
        const nextEdges = adj.get(cur) || [];
        let moved = false;
        for (const ne of nextEdges) {
          const neid = edgeId(cur, ne.to);
          if (!visited.has(neid)) {
            visited.add(neid);
            pts.push(ne.p2);
            cur = ne.to;
            moved = true;
            break;
          }
        }
        if (!moved) break;
      }
      polylines.push({ pts, closed: cur === start && pts.length > 3 });
    }
  }
  return polylines;
}

function chaikinSmoothPts(pts, closed, iterations = 2) {
  let arr = pts;
  for (let it = 0; it < iterations; it++) {
    if (arr.length < 3) return arr;
    const out = [];
    if (!closed) out.push(arr[0]);
    for (let i = 0; i < arr.length - 1; i++) {
      const p0 = arr[i];
      const p1 = arr[i + 1];
      out.push([0.75 * p0[0] + 0.25 * p1[0], 0.75 * p0[1] + 0.25 * p1[1]]);
      out.push([0.25 * p0[0] + 0.75 * p1[0], 0.25 * p0[1] + 0.75 * p1[1]]);
    }
    out.push(closed ? out[0] : arr[arr.length - 1]);
    arr = out;
  }
  return arr;
}

function drawNavyTopographicContours(ctx, seed = 1, variant = 'navy') {
  if (typeof document === 'undefined') return;
  const cacheKey = `${variant}:${seed}`;
  let cached = NAVY_TOPO_CACHE.get(cacheKey);
  if (!cached) {
    const off = document.createElement('canvas');
    off.width = FULL_W;
    off.height = FULL_H;
    const octx = off.getContext('2d');
    if (!octx) return;

    const cols = 96;
    const rows = 170;
    const field = new Float32Array((cols + 1) * (rows + 1));

    const p1 = makeNavyPerm(14);
    const p2 = makeNavyPerm(115);
    const p3 = makeNavyPerm(225);
    const scale = 2.05;
    const panX = (seed - 1) * 0.16;
    const panY = (seed - 1) * 0.11;

    let fMin = Infinity;
    let fMax = -Infinity;
    for (let r = 0; r <= rows; r++) {
      const ny = r / rows;
      const ay = ny * (scale * FULL_H / FULL_W) + panY;
      const rowOff = r * (cols + 1);
      for (let c = 0; c <= cols; c++) {
        const nx = c / cols;
        const ax = nx * scale + panX;
        const wx = ax + perlin2D(ax * 0.85 + 2.4, ay * 0.85 + 1.1, p2) * 0.52;
        const wy = ay + perlin2D(ax * 0.85 + 7.3, ay * 0.85 + 5.8, p3) * 0.52;
        const val = perlin2D(wx, wy, p1) * 0.78 + perlin2D(wx * 1.85 + 3.1, wy * 1.85 + 1.7, p2) * 0.22;
        field[rowOff + c] = val;
        if (val < fMin) fMin = val;
        if (val > fMax) fMax = val;
      }
    }
    const fSpan = Math.max(1e-6, fMax - fMin);
    for (let i = 0; i < field.length; i++) {
      field[i] = (field[i] - fMin) / fSpan;
    }

    const isGlacier = variant === 'glacier';
    const isNightTopo = variant === 'night';
    octx.lineCap = 'round';
    octx.lineJoin = 'round';
    const levelCount = 34;
    for (let li = 0; li < levelCount; li++) {
      const lv = 0.06 + (li / (levelCount - 1)) * 0.88;
      const isMajor = li % 5 === 0;
      const polys = extractSmoothContours(field, cols, rows, lv);
      octx.beginPath();
      for (const { pts, closed } of polys) {
        let len = 0;
        for (let i = 0; i < pts.length - 1; i++) {
          len += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
        }
        if (len < 95) continue;
        const smooth = chaikinSmoothPts(pts, closed, 2);
        if (smooth.length < 2) continue;
        octx.moveTo(smooth[0][0], smooth[0][1]);
        for (let i = 1; i < smooth.length; i++) {
          octx.lineTo(smooth[i][0], smooth[i][1]);
        }
      }
      octx.strokeStyle = isGlacier
        ? (isMajor ? 'rgba(59, 103, 140, 0.34)' : 'rgba(59, 103, 140, 0.19)')
        : isNightTopo
          ? (isMajor ? 'rgba(116, 178, 198, 0.34)' : 'rgba(92, 146, 168, 0.20)')
          : (isMajor ? 'rgba(154, 192, 240, 0.52)' : 'rgba(122, 160, 210, 0.34)');
      octx.lineWidth = (isGlacier || isNightTopo) ? (isMajor ? 1.75 : 1.15) : (isMajor ? 1.85 : 1.25);
      octx.stroke();
    }

    // Apply soft diagonal radial alpha mask (crisp upper-right & lower-left, calm center)
    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = FULL_W;
    maskCanvas.height = FULL_H;
    const mctx = maskCanvas.getContext('2d');
    if (mctx) {
      mctx.fillStyle = isGlacier ? 'rgba(255, 255, 255, 0.16)' : (isNightTopo ? 'rgba(255, 255, 255, 0.06)' : 'rgba(255, 255, 255, 0.03)');
      mctx.fillRect(0, 0, FULL_W, FULL_H);

      // Upper-right summit fade
      mctx.save();
      mctx.translate(FULL_W * 0.88, FULL_H * 0.14);
      mctx.scale(FULL_W * 0.66, FULL_H * 0.38);
      const gTR = mctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      gTR.addColorStop(0, 'rgba(255, 255, 255, 1)');
      gTR.addColorStop(0.55, 'rgba(255, 255, 255, 0.52)');
      gTR.addColorStop(1, 'rgba(255, 255, 255, 0)');
      mctx.fillStyle = gTR;
      mctx.beginPath();
      mctx.arc(0, 0, 1, 0, Math.PI * 2);
      mctx.fill();
      mctx.restore();

      // Lower-left ridge fade
      mctx.save();
      mctx.translate(FULL_W * 0.14, FULL_H * 0.88);
      mctx.scale(FULL_W * 0.60, FULL_H * 0.30);
      const gBL = mctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      gBL.addColorStop(0, 'rgba(255, 255, 255, 1)');
      gBL.addColorStop(0.55, 'rgba(255, 255, 255, 0.52)');
      gBL.addColorStop(1, 'rgba(255, 255, 255, 0)');
      mctx.fillStyle = gBL;
      mctx.beginPath();
      mctx.arc(0, 0, 1, 0, Math.PI * 2);
      mctx.fill();
      mctx.restore();

      octx.globalCompositeOperation = 'destination-in';
      octx.drawImage(maskCanvas, 0, 0);
      octx.globalCompositeOperation = 'source-over';
    }
    releaseCanvas(maskCanvas);

    setBoundedMap(NAVY_TOPO_CACHE, cacheKey, off, MAX_NAVY_TOPO_CACHE, releaseCanvas);
    cached = off;
  }

  ctx.drawImage(cached, 0, 0);
}

function drawTopoBackground(ctx, skin, seed = 1) {
  const grad = ctx.createLinearGradient(0, 0, 0, FULL_H);
  grad.addColorStop(0, skin.bgTop);
  grad.addColorStop(0.55, skin.bgMid);
  grad.addColorStop(1, skin.bgBot);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, FULL_W, FULL_H);

  // Subtle radial ambient glow
  const glow = ctx.createRadialGradient(FULL_W * 0.78, FULL_H * 0.16, 20, FULL_W * 0.78, FULL_H * 0.16, 620);
  glow.addColorStop(0, skin.id === 'navy' ? 'rgba(26, 50, 96, 0.46)' : (skin.id === 'night' ? 'rgba(56, 211, 159, 0.08)' : 'rgba(15, 95, 168, 0.08)'));
  glow.addColorStop(1, 'transparent');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, FULL_W, FULL_H);

  if (skin.id === 'navy') {
    drawNavyTopographicContours(ctx, seed, 'navy');
    return;
  }
  if (skin.id === 'night') {
    drawNavyTopographicContours(ctx, seed, 'night');
    return;
  }
  drawNavyTopographicContours(ctx, seed, 'glacier');
}

function drawTopSpectrumRuler(ctx, skin, tracks) {
  const isNavy = skin.id === 'navy';
  const isDark = skin.isDark;
  const bandPalette = isNavy
    ? ['#7B96BF', '#DFA06E', '#F5A623', '#FB5B7A']
    : (isDark
      ? ['#6495c2', '#38d39f', '#fbbf24', '#fb7185']
      : ['#5b7a96', '#0e7c66', '#0f5fa8', '#e84a27']);

  const ribbonH = 5;
  const ordered = Array.isArray(tracks) && tracks.length > 0
    ? tracks
      .map((tr, idx) => ({
        tr,
        idx,
        ts: tr?.startTime instanceof Date && !Number.isNaN(tr.startTime.getTime()) ? tr.startTime.getTime() : Infinity,
      }))
      .sort((a, b) => (a.ts !== b.ts ? a.ts - b.ts : a.idx - b.idx))
      .map((item) => item.tr)
    : null;

  ctx.save();
  ctx.globalAlpha = isDark ? 0.55 : 0.62;
  if (ordered) {
    const weights = ordered.map((tr) => Math.max((Number(tr?.distanceMeters) || 0) / 1000, 1.5));
    const totalWeight = weights.reduce((sum, w) => sum + w, 0) || 1;
    let cursor = 0;
    const sepColor = isDark ? 'rgba(8, 13, 21, 0.34)' : 'rgba(255, 255, 255, 0.28)';
    for (let i = 0; i < ordered.length; i++) {
      const tr = ordered[i];
      const segW = (weights[i] / totalWeight) * FULL_W;
      const x0 = Math.round(cursor);
      const x1 = i === ordered.length - 1 ? FULL_W : Math.round(cursor + segW);
      cursor += segW;
      if (x1 <= x0) continue;

      const distKm = (Number(tr?.distanceMeters) || 0) / 1000;
      const bandIdx = distKm >= 26 ? 3 : (distKm >= 18 ? 2 : (distKm >= 10 ? 1 : 0));
      ctx.fillStyle = bandPalette[bandIdx];
      ctx.fillRect(x0, 0, x1 - x0, ribbonH);

      if (i > 0) {
        ctx.fillStyle = sepColor;
        ctx.fillRect(x0, 0, 1, ribbonH);
      }
    }
  } else {
    const segW = FULL_W / bandPalette.length;
    for (let i = 0; i < bandPalette.length; i++) {
      ctx.fillStyle = bandPalette[i];
      ctx.fillRect(Math.round(i * segW), 0, Math.ceil(segW), ribbonH);
    }
  }
  ctx.restore();

  // Subtle horizontal anchor line under the spectrum ribbon
  ctx.save();
  ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.10)' : 'rgba(34, 74, 110, 0.14)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, ribbonH + 0.5);
  ctx.lineTo(FULL_W, ribbonH + 0.5);
  ctx.stroke();

  // Cartographic millimeter ruler ticks along top edge
  const majorColor = isNavy
    ? 'rgba(148, 170, 203, 0.34)'
    : (isDark ? 'rgba(180, 198, 220, 0.28)' : 'rgba(34, 74, 110, 0.32)');
  const midColor = isNavy
    ? 'rgba(148, 170, 203, 0.22)'
    : (isDark ? 'rgba(180, 198, 220, 0.18)' : 'rgba(34, 74, 110, 0.22)');
  const minorColor = isNavy
    ? 'rgba(148, 170, 203, 0.13)'
    : (isDark ? 'rgba(180, 198, 220, 0.11)' : 'rgba(34, 74, 110, 0.14)');

  const step = 10;
  for (let i = 0, x = 0; x <= FULL_W; i++, x += step) {
    const isMajor = i % 10 === 0;
    const isMid = !isMajor && i % 5 === 0;
    const tickH = isMajor ? 16 : (isMid ? 11 : 7);
    ctx.strokeStyle = isMajor ? majorColor : (isMid ? midColor : minorColor);
    ctx.lineWidth = isMajor ? 1.4 : (isMid ? 1.1 : 1);
    const px = Math.min(FULL_W - 0.5, x + 0.5);
    ctx.beginPath();
    ctx.moveTo(px, ribbonH + 1);
    ctx.lineTo(px, ribbonH + 1 + tickH);
    ctx.stroke();
  }
  ctx.restore();
}

function drawHeaderFooter(ctx, skin, { tag, yearLabel, zh, tracks, cardId = '' }) {
  // Swiss cartographic top spectrum ribbon & millimeter ruler
  drawTopSpectrumRuler(ctx, skin, tracks);

  // Top section tag (no top-right page counter)
  ctx.save();
  ctx.font = `700 22px ${FONT_MONO}`;
  ctx.fillStyle = cardId === 'heart' ? skin.danger : skin.accent;
  ctx.textBaseline = 'middle';
  ctx.fillText(tag, 72, 82);
  ctx.restore();

  // Subtle top divider
  ctx.save();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(72, 114);
  ctx.lineTo(FULL_W - 72, 114);
  ctx.stroke();
  ctx.restore();

  // Bottom brand signature
  ctx.save();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(72, FULL_H - 96);
  ctx.lineTo(FULL_W - 72, FULL_H - 96);
  ctx.stroke();

  ctx.font = `700 22px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  ctx.textBaseline = 'middle';
  ctx.fillText(zh ? '一瞥山 · TRAILVIEWER' : 'TRAILVIEWER · ANNUAL RECAP', 72, FULL_H - 54);

  ctx.font = `600 20px ${FONT_MONO}`;
  ctx.fillStyle = skin.inkMute;
  ctx.textAlign = 'right';
  ctx.fillText(yearLabel, FULL_W - 72, FULL_H - 54);
  ctx.restore();
}

function unwrapLonPolyline(points) {
  if (!Array.isArray(points) || points.length === 0) return [];
  const out = [{ ...points[0] }];
  let offset = 0;
  for (let i = 1; i < points.length; i++) {
    const diff = points[i].lon - points[i - 1].lon;
    if (diff > 180) offset -= 360;
    else if (diff < -180) offset += 360;
    out.push({ ...points[i], lon: points[i].lon + offset });
  }
  return out;
}

function unwrapLonNear(lon, refLon) {
  if (!Number.isFinite(lon) || !Number.isFinite(refLon)) return lon;
  let shifted = lon;
  while (shifted - refLon > 180) shifted -= 360;
  while (shifted - refLon < -180) shifted += 360;
  return shifted;
}

function drawNormalizedPolyline(ctx, polyline, box, { stroke, glow, lineWidth = 4, showEnds = false }) {
  if (!Array.isArray(polyline) || polyline.length < 2) return null;
  const unwrapped = unwrapLonPolyline(polyline);
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  for (const p of unwrapped) {
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lon < minLon) minLon = p.lon;
    if (p.lon > maxLon) maxLon = p.lon;
  }
  const midLat = (minLat + maxLat) / 2;
  const cosLat = Math.max(0.25, Math.cos((midLat * Math.PI) / 180));
  const spanX = Math.max(1e-5, (maxLon - minLon) * cosLat);
  const spanY = Math.max(1e-5, maxLat - minLat);
  const scale = Math.min(box.w / spanX, box.h / spanY);
  const offsetX = box.x + (box.w - spanX * scale) / 2;
  const offsetY = box.y + (box.h - spanY * scale) / 2;

  const project = (p) => ({
    x: offsetX + (p.lon - minLon) * cosLat * scale,
    y: offsetY + (maxLat - p.lat) * scale,
  });

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (glow) {
    ctx.strokeStyle = glow;
    ctx.lineWidth = lineWidth * 2.8;
    ctx.beginPath();
    unwrapped.forEach((p, idx) => {
      const pt = project(p);
      if (idx === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.stroke();
  }
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  unwrapped.forEach((p, idx) => {
    const pt = project(p);
    if (idx === 0) ctx.moveTo(pt.x, pt.y);
    else ctx.lineTo(pt.x, pt.y);
  });
  ctx.stroke();

  if (showEnds) {
    const sPt = project(unwrapped[0]);
    const ePt = project(unwrapped[unwrapped.length - 1]);
    ctx.fillStyle = '#22c55e';
    ctx.beginPath();
    ctx.arc(sPt.x, sPt.y, Math.max(4, lineWidth * 1.15), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f43f5e';
    ctx.beginPath();
    ctx.arc(ePt.x, ePt.y, Math.max(4, lineWidth * 1.15), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  return project;
}

// ---------------------------------------------------------------------------
// Card 1: Cover — Full adaptive specimen wall with 3 label modes + highlight ribbon
// ---------------------------------------------------------------------------
function fmtSpecimenDate(tr, idx) {
  if (tr?.dayKey && /^\d{4}-\d{2}-\d{2}$/.test(tr.dayKey)) {
    return `${tr.dayKey.slice(5, 7)}.${tr.dayKey.slice(8, 10)}`;
  }
  return `#${String(idx + 1).padStart(2, '0')}`;
}

function drawCoverCard(ctx, skin, ds, { zh, yearLabel, coverLabelMode = 'date' }) {
  drawTopoBackground(ctx, skin, 1);

  // Hero Year & Title
  ctx.save();
  ctx.font = `800 124px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  ctx.fillText(yearLabel, 72, 246);

  ctx.font = `700 40px ${FONT_SANS}`;
  ctx.fillStyle = skin.id === 'navy' ? skin.ink : skin.accent;
  ctx.fillText(zh ? '年度徒步轨迹' : 'ANNUAL TRAIL LOG', 72, 306);

  ctx.font = `500 24px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  const days = ds.totalMountainDays || ds.tripCount;
  const sub = days > ds.tripCount
    ? (zh
      ? `收录全部 ${ds.trackCount} 条轨迹 · ${ds.tripCount} 次行程 · 共 ${days} 天`
      : `All ${ds.trackCount} tracks · ${ds.tripCount} trips · ${days} active days`)
    : (zh
      ? `收录全部 ${ds.trackCount} 条轨迹 · 累计 ${ds.tripCount} 次出行`
      : `All ${ds.trackCount} recorded tracks · ${ds.tripCount} trips`);
  ctx.fillText(sub, 72, 352);
  ctx.restore();

  const highlights = zh
    ? (Array.isArray(ds.highlightPeakNames) ? ds.highlightPeakNames : [])
    : (Array.isArray(ds.highlightPeakNamesEn) ? ds.highlightPeakNamesEn : []);
  const hasRibbon = highlights.length > 0;

  const isDark = Boolean(skin.isDark);
  const isNavy = skin.id === 'navy';
  const [tL0, tL1, tL2, tL3] = tierLabels();
  const distanceTiers = isNavy
    ? [
      { label: tL0, stroke: '#7B96BF', glow: 'rgba(123, 150, 191, 0.24)', border: null, bg: null, widthMul: 0.94 },
      { label: tL1, stroke: '#DFA06E', glow: 'rgba(223, 160, 110, 0.30)', border: null, bg: null, widthMul: 1.0 },
      { label: tL2, stroke: '#F5A623', glow: 'rgba(245, 166, 35, 0.36)', border: 'rgba(245, 166, 35, 0.34)', bg: null, widthMul: 1.08 },
      { label: tL3, stroke: '#FB5B7A', glow: 'rgba(251, 91, 122, 0.44)', border: 'rgba(251, 91, 122, 0.65)', bg: 'rgba(251, 91, 122, 0.10)', widthMul: 1.16 },
    ]
    : isDark
      ? [
        { label: tL0, stroke: '#6495c2', glow: 'rgba(100, 149, 194, 0.22)', border: null, bg: null, widthMul: 0.94 },
        { label: tL1, stroke: '#38d39f', glow: 'rgba(56, 211, 159, 0.30)', border: null, bg: null, widthMul: 1.0 },
        { label: tL2, stroke: '#fbbf24', glow: 'rgba(251, 191, 36, 0.34)', border: 'rgba(251, 191, 36, 0.30)', bg: null, widthMul: 1.08 },
        { label: tL3, stroke: '#fb7185', glow: 'rgba(251, 113, 133, 0.42)', border: 'rgba(251, 113, 133, 0.72)', bg: 'rgba(251, 113, 133, 0.085)', widthMul: 1.16 },
      ]
      : [
      { label: tL0, stroke: '#5b7a96', glow: 'rgba(91, 122, 150, 0.14)', border: null, bg: null, widthMul: 0.94 },
      { label: tL1, stroke: '#0e7c66', glow: 'rgba(14, 124, 102, 0.16)', border: null, bg: null, widthMul: 1.0 },
      { label: tL2, stroke: '#0f5fa8', glow: 'rgba(15, 95, 168, 0.18)', border: 'rgba(15, 95, 168, 0.28)', bg: null, widthMul: 1.08 },
      { label: tL3, stroke: '#e84a27', glow: 'rgba(232, 74, 39, 0.24)', border: 'rgba(232, 74, 39, 0.68)', bg: 'rgba(232, 74, 39, 0.075)', widthMul: 1.16 },
    ];
  const resolveDistanceTier = (km) => {
    if (km >= 26) return distanceTiers[3];
    if (km >= 18) return distanceTiers[2];
    if (km >= 10) return distanceTiers[1];
    return distanceTiers[0];
  };

  // Compact 4-dot distance intensity legend right above the specimen grid
  ctx.save();
  ctx.font = `600 15px ${FONT_MONO}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const legendY = 376;
  let legendX = FULL_W - 72;
  for (let i = distanceTiers.length - 1; i >= 0; i--) {
    const tier = distanceTiers[i];
    const tw = ctx.measureText(tier.label).width;
    legendX -= tw;
    ctx.fillStyle = skin.inkSoft;
    ctx.fillText(tier.label, legendX, legendY);
    legendX -= 13;
    ctx.fillStyle = tier.stroke;
    ctx.beginPath();
    ctx.arc(legendX, legendY, 5, 0, Math.PI * 2);
    ctx.fill();
    legendX -= 22;
  }
  ctx.restore();

  // Full adaptive specimen grid displaying EVERY track
  const tracks = ds.chronologicalTracks?.length ? ds.chronologicalTracks : ds.tracks;
  const count = tracks.length;
  const stageX = 72;
  const stageY = 398;
  const stageW = FULL_W - 144;
  const stageH = hasRibbon ? 1078 : 1162;

  const MAX_COVER_CELLS = 64;
  const overflowCount = count > MAX_COVER_CELLS ? count - (MAX_COVER_CELLS - 1) : 0;
  const displayTracks = overflowCount > 0 ? tracks.slice(0, MAX_COVER_CELLS - 1) : tracks;
  const cellCount = displayTracks.length + (overflowCount > 0 ? 1 : 0);

  let cols = 3;
  if (cellCount <= 4) cols = 2;
  else if (cellCount <= 12) cols = 3;
  else if (cellCount <= 20) cols = 4;
  else if (cellCount <= 30) cols = 5;
  else if (cellCount <= 48) cols = 6;
  else if (cellCount <= 56) cols = 7;
  else cols = 8;
  const rows = Math.max(1, Math.ceil(cellCount / cols));
  const gap = cellCount > 36 ? 8 : cellCount > 20 ? 10 : cellCount > 12 ? 14 : 18;
  const cellW = Math.max(24, (stageW - gap * (cols - 1)) / cols);
  const cellH = Math.max(24, Math.min(260, (stageH - gap * (rows - 1)) / rows));
  const totalGridH = rows * cellH + gap * (rows - 1);
  const startY = stageY + Math.max(0, (stageH - totalGridH) / 2);

  const isCleanMode = coverLabelMode === 'clean' || cellH < 72;
  const isNameMode = coverLabelMode === 'name';
  const labelFontSize = cols >= 5 ? (isNameMode ? 14 : 13.5) : cols === 4 ? 17 : 20;
  const subFontSize = cols >= 5 ? 11.5 : cols === 4 ? 13.5 : 15;
  const labelBandH = isCleanMode ? 8 : (cols >= 5 ? 36 : cols === 4 ? 44 : 52);
  const strokeW = cols >= 7 ? 2.1 : cols >= 5 ? 2.5 : cols === 4 ? 3.1 : 3.7;

  const hardestId = ds.hardestTrack?.id;
  const lastRowCount = cellCount % cols || cols;
  const lastRowOffsetX = lastRowCount < cols
    ? ((cols - lastRowCount) * (cellW + gap)) / 2
    : 0;
  displayTracks.forEach((tr, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const rowOffsetX = row === rows - 1 ? lastRowOffsetX : 0;
    const cx = stageX + rowOffsetX + col * (cellW + gap);
    const cy = startY + row * (cellH + gap);
    const isStar = tr.id === hardestId;
    const distKm = (tr.distanceMeters || 0) / 1000;
    const tier = resolveDistanceTier(distKm);
    const isEpic = distKm >= 26;

    ctx.save();
    drawRoundedRect(ctx, cx, cy, cellW, cellH, cols >= 5 ? 12 : 16);
    ctx.fillStyle = tier.bg || (isStar ? skin.cardBgStrong : skin.cardBg);
    ctx.fill();
    ctx.strokeStyle = tier.border || (isStar ? skin.accent : skin.cardBorder);
    ctx.lineWidth = isEpic ? 1.85 : (isStar ? 1.7 : 1.2);
    ctx.stroke();

    // Subtle index tag top-left
    if (cols <= 4) {
      ctx.font = `600 13px ${FONT_MONO}`;
      ctx.fillStyle = isEpic ? tier.stroke : skin.inkMute;
      ctx.fillText(String(idx + 1).padStart(2, '0'), cx + 12, cy + 20);
    }

    // Subtle corner star marker for Hardest Day without overriding distance color
    if (isStar) {
      ctx.font = `700 ${cols >= 5 ? 12 : 14}px ${FONT_SANS}`;
      ctx.fillStyle = isDark ? skin.gold : skin.accent;
      ctx.textAlign = 'right';
      ctx.fillText('★', cx + cellW - 9, cy + (cols >= 5 ? 17 : 20));
      ctx.textAlign = 'left';
    }

    // Track polyline box
    const padX = cols >= 7 ? 7 : cols >= 5 ? 10 : 18;
    const padTop = isCleanMode ? (cols >= 7 ? 7 : cols >= 5 ? 10 : 18) : (cols >= 5 ? 11 : 22);
    const polyBox = {
      x: cx + padX,
      y: cy + padTop,
      w: Math.max(12, cellW - padX * 2),
      h: Math.max(12, cellH - padTop - labelBandH - 4),
    };
    drawNormalizedPolyline(ctx, tr.polyline, polyBox, {
      stroke: tier.stroke,
      glow: tier.glow,
      lineWidth: strokeW * tier.widthMul,
      showEnds: cols <= 4,
    });

    if (!isCleanMode) {
      const kmStr = fmtDist(tr.distanceMeters, 1, true);
      ctx.textAlign = 'center';
      if (isNameMode) {
        const title = trackTitle(tr, zh);
        ctx.font = `700 ${labelFontSize}px ${FONT_SANS}`;
        ctx.fillStyle = skin.ink;
        ctx.fillText(truncateText(ctx, title, cellW - 14), cx + cellW / 2, cy + cellH - (cols >= 5 ? 19 : 26));

        ctx.font = `600 ${subFontSize}px ${FONT_MONO}`;
        ctx.fillStyle = isDark ? 'rgba(203, 213, 225, 0.78)' : skin.inkMute;
        const elePart = tr.ascent > 0
          ? `+${fmtEle(tr.ascent, true)}`
          : (tr.maxEle ? `▲${fmtEle(tr.maxEle, true)}` : '');
        const metaStr = elePart ? `${kmStr} · ${elePart}` : kmStr;
        ctx.fillText(truncateText(ctx, metaStr, cellW - 12), cx + cellW / 2, cy + cellH - (cols >= 5 ? 6 : 10));
      } else {
        // Default uniform specimen label: MM.DD · XX.Xkm + ascent/maxEle
        const primary = `${fmtSpecimenDate(tr, idx)} · ${kmStr}`;
        ctx.font = `700 ${labelFontSize}px ${FONT_MONO}`;
        ctx.fillStyle = skin.ink;
        ctx.fillText(truncateText(ctx, primary, cellW - 12), cx + cellW / 2, cy + cellH - (cols >= 5 ? 19 : 26));

        ctx.font = `600 ${subFontSize}px ${FONT_MONO}`;
        ctx.fillStyle = isDark ? 'rgba(203, 213, 225, 0.78)' : skin.inkMute;
        const secondary = tr.ascent > 0
          ? `+${fmtEle(tr.ascent, true)}`
          : (tr.maxEle ? fmtEle(tr.maxEle, true) : (tr.isLoop ? (zh ? '环线' : 'Loop') : ''));
        if (secondary) {
          ctx.fillText(truncateText(ctx, secondary, cellW - 12), cx + cellW / 2, cy + cellH - (cols >= 5 ? 6 : 10));
        }
      }
    }
    ctx.restore();
  });

  if (overflowCount > 0) {
    const idx = displayTracks.length;
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const cx = stageX + col * (cellW + gap);
    const cy = startY + row * (cellH + gap);
    ctx.save();
    drawRoundedRect(ctx, cx, cy, cellW, cellH, cols >= 5 ? 12 : 16);
    ctx.fillStyle = skin.cardBgStrong;
    ctx.fill();
    ctx.strokeStyle = skin.cardBorder;
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 ${Math.min(26, Math.max(16, Math.round(cellH * 0.24)))}px ${FONT_MONO}`;
    ctx.fillStyle = skin.accent;
    ctx.fillText(`+${overflowCount}`, cx + cellW / 2, cy + cellH * 0.44);
    ctx.font = `600 12px ${FONT_SANS}`;
    ctx.fillStyle = skin.inkMute;
    ctx.fillText(zh ? '更多轨迹' : 'MORE', cx + cellW / 2, cy + cellH * 0.68);
    ctx.restore();
  }

  // Editorial highlight ribbon: lists ONLY high-confidence recognized peaks cleanly below the grid
  if (hasRibbon) {
    const ribY = 1498;
    const ribH = 74;
    ctx.save();
    drawRoundedRect(ctx, 72, ribY, FULL_W - 144, ribH, 16);
    ctx.fillStyle = skin.cardBg;
    ctx.fill();
    ctx.strokeStyle = skin.cardBorder;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    const badgeText = zh ? '走过的路线' : 'NOTABLE ROUTES';
    ctx.font = `700 18px ${FONT_SANS}`;
    const badgeW = ctx.measureText(badgeText).width + 26;
    drawRoundedRect(ctx, 88, ribY + 18, badgeW, 38, 10);
    ctx.fillStyle = isNavy ? 'rgba(245, 166, 35, 0.16)' : (isDark ? 'rgba(56, 211, 159, 0.16)' : skin.accent);
    ctx.fill();
    ctx.fillStyle = isDark ? skin.accent : '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.fillText(badgeText, 101, ribY + 37);

    const listStartX = 88 + badgeW + 18;
    const listMaxW = FULL_W - 72 - listStartX - 20;
    ctx.font = `600 21px ${FONT_SANS}`;
    ctx.fillStyle = isDark ? skin.inkSoft : skin.ink;
    // Pack whole route names cleanly without mid-word truncation or dangling "· …"
    const fittedRoutes = [];
    for (const name of highlights) {
      const candidate = fittedRoutes.length ? `${fittedRoutes.join(' · ')} · ${name}` : name;
      if (ctx.measureText(candidate).width <= listMaxW) {
        fittedRoutes.push(name);
      } else {
        break;
      }
    }
    const routeLine = fittedRoutes.length > 0
      ? fittedRoutes.join(' · ')
      : truncateText(ctx, highlights[0] || '', listMaxW);
    ctx.fillText(routeLine, listStartX, ribY + 37);
    ctx.restore();
  }

  // Bottom 4-metric summary strip
  const boxY = 1600;
  const boxH = 168;
  ctx.save();
  drawRoundedRect(ctx, 72, boxY, FULL_W - 144, boxH, 24);
  ctx.fillStyle = skin.cardBg;
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const sameTrackAndTrip = ds.trackCount === ds.tripCount && (ds.totalMovingSeconds || 0) > 0;
  const metrics = [
    { val: String(ds.trackCount), label: zh ? '总轨迹' : 'TRACKS' },
    sameTrackAndTrip
      ? { val: fmtHours(ds.totalMovingSeconds, zh), label: zh ? '累计耗时' : 'MOVING TIME' }
      : { val: String(ds.tripCount), label: zh ? '进山次数' : 'TRIPS' },
    { val: fmtDist(ds.totalDistanceMeters), label: zh ? '累计里程' : 'DISTANCE' },
    { val: `+${fmtEle(ds.totalAscent)}`, label: zh ? '累计爬升' : 'ASCENT' },
  ];
  const mW = (FULL_W - 144) / metrics.length;
  metrics.forEach((m, i) => {
    const mx = 72 + mW * i + mW / 2;
    if (i > 0) {
      ctx.strokeStyle = skin.cardBorder;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(72 + mW * i, boxY + 34);
      ctx.lineTo(72 + mW * i, boxY + boxH - 34);
      ctx.stroke();
    }
    ctx.textAlign = 'center';
    const maxValW = mW - 24;
    let valFontPx = 38;
    ctx.font = `800 ${valFontPx}px ${FONT_SANS}`;
    while (valFontPx > 24 && ctx.measureText(m.val).width > maxValW) {
      valFontPx -= 2;
      ctx.font = `800 ${valFontPx}px ${FONT_SANS}`;
    }
    ctx.fillStyle = i >= 2 ? skin.accent : skin.ink;
    ctx.fillText(truncateText(ctx, m.val, maxValW), mx, boxY + 82);
    ctx.font = `600 19px ${FONT_SANS}`;
    ctx.fillStyle = skin.inkMute;
    ctx.fillText(truncateText(ctx, m.label, maxValW), mx, boxY + 128);
  });
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Card 2: Distance & National Footprint — Offline China/World Map + Beacons
// ---------------------------------------------------------------------------
function drawMapPoly(ctx, coords, project, { fill = null, stroke = null, lineWidth = 2, close = true } = {}) {
  if (!coords || coords.length < 2) return;
  ctx.beginPath();
  coords.forEach(([lon, lat], idx) => {
    const pt = project(lon, lat);
    if (idx === 0) ctx.moveTo(pt.x, pt.y);
    else ctx.lineTo(pt.x, pt.y);
  });
  if (close) ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
  }
}

function computeSmartChinaViewport(ordered, visitedSet) {
  let minLon = Infinity;
  let maxLon = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;

  for (const prov of CHINA_PROVINCES) {
    if (!visitedSet.has(prov.id)) continue;
    const [pMinLon, pMinLat, pMaxLon, pMaxLat] = prov.bbox;
    const clampedMinLat = Math.max(CHINA_MAP_BOUNDS.minLat, pMinLat);
    if (pMinLon < minLon) minLon = pMinLon;
    if (pMaxLon > maxLon) maxLon = pMaxLon;
    if (clampedMinLat < minLat) minLat = clampedMinLat;
    if (pMaxLat > maxLat) maxLat = pMaxLat;
  }

  for (const tr of ordered) {
    const lon = tr.centroid?.lon;
    const lat = tr.centroid?.lat;
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }

  if (!Number.isFinite(minLon) || !Number.isFinite(maxLon)) {
    return { bounds: CHINA_MAP_BOUNDS, isFocused: false };
  }

  const rawLonSpan = Math.max(4, maxLon - minLon);
  const rawLatSpan = Math.max(3, maxLat - minLat);
  const padLon = Math.max(2.6, rawLonSpan * 0.16);
  const padLat = Math.max(2.2, rawLatSpan * 0.18);

  const bounds = {
    minLon: Math.max(CHINA_MAP_BOUNDS.minLon, minLon - padLon),
    maxLon: Math.min(CHINA_MAP_BOUNDS.maxLon, maxLon + padLon),
    minLat: Math.max(CHINA_MAP_BOUNDS.minLat, minLat - padLat),
    maxLat: Math.min(CHINA_MAP_BOUNDS.maxLat, maxLat + padLat),
  };

  const fullLonSpan = CHINA_MAP_BOUNDS.maxLon - CHINA_MAP_BOUNDS.minLon;
  const fullLatSpan = CHINA_MAP_BOUNDS.maxLat - CHINA_MAP_BOUNDS.minLat;
  const focusLonSpan = bounds.maxLon - bounds.minLon;
  const focusLatSpan = bounds.maxLat - bounds.minLat;
  const isFocused = (focusLonSpan < fullLonSpan * 0.78) || (focusLatSpan < fullLatSpan * 0.78);

  return { bounds: isFocused ? bounds : CHINA_MAP_BOUNDS, isFocused };
}

function separateTrackPins(rawPins, minDist = 14) {
  /** @type {Array<{ x: number, y: number, origX: number, origY: number, isHardest: boolean, isHigh: boolean }>} */
  const placed = [];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  for (const p of rawPins) {
    let x = p.x;
    let y = p.y;
    const collides = placed.some((q) => Math.hypot(q.x - x, q.y - y) < minDist);
    if (collides) {
      for (let step = 1; step <= 36; step++) {
        const radius = minDist * 0.62 * Math.sqrt(step);
        const angle = step * goldenAngle;
        const cx = p.x + Math.cos(angle) * radius;
        const cy = p.y + Math.sin(angle) * radius;
        if (!placed.some((q) => Math.hypot(q.x - cx, q.y - cy) < minDist)) {
          x = cx;
          y = cy;
          break;
        }
      }
    }
    placed.push({ x, y, origX: p.x, origY: p.y, isHardest: p.isHardest, isHigh: p.isHigh });
  }
  return placed;
}

function drawDiamondPin(ctx, x, y, size, fill, outline, isGold, outlineWidth = 1.6) {
  ctx.save();
  if (isGold) {
    // Crisp concentric diamond target frame for the standout hardest track
    const outer = size + 5.5;
    ctx.beginPath();
    ctx.moveTo(x, y - outer);
    ctx.lineTo(x + outer, y);
    ctx.lineTo(x, y + outer);
    ctx.lineTo(x - outer, y);
    ctx.closePath();
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.72)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.moveTo(x, y - size);
  ctx.lineTo(x + size, y);
  ctx.lineTo(x, y + size);
  ctx.lineTo(x - size, y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = outline;
  ctx.lineWidth = outlineWidth;
  ctx.stroke();

  // Tiny crisp white specular core
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.beginPath();
  ctx.arc(x, y, isGold ? 2.1 : 1.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function computeSmartWorldViewport(tracks) {
  let minLon = Infinity;
  let maxLon = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  let validCount = 0;

  for (const tr of tracks) {
    const lon = tr.centroid?.lon;
    const lat = tr.centroid?.lat;
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    validCount += 1;
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }

  if (validCount === 0) return { bounds: WORLD_MAP_BOUNDS, isFocused: false };
  const rawLonSpan = maxLon - minLon;
  const rawLatSpan = maxLat - minLat;

  // If tracks span most of the globe, show the full world cleanly
  if (rawLonSpan > 210 || rawLatSpan > 95) {
    return { bounds: WORLD_MAP_BOUNDS, isFocused: false };
  }

  const padLon = Math.max(18, rawLonSpan * 0.16);
  const padLat = Math.max(16, rawLatSpan * 0.42);
  let bMinLon = Math.max(WORLD_MAP_BOUNDS.minLon, minLon - padLon);
  let bMaxLon = Math.min(WORLD_MAP_BOUNDS.maxLon, maxLon + padLon);
  let bMinLat = Math.max(WORLD_MAP_BOUNDS.minLat, minLat - padLat);
  let bMaxLat = Math.min(WORLD_MAP_BOUNDS.maxLat, maxLat + padLat);

  if (bMaxLon - bMinLon < 10 || bMaxLat - bMinLat < 10) {
    return { bounds: WORLD_MAP_BOUNDS, isFocused: false };
  }

  // Enforce a balanced aspect ratio for the 968x840 map card so regions fill the frame
  const midLat = (bMinLat + bMaxLat) / 2;
  const cosLat = Math.max(0.45, Math.cos((midLat * Math.PI) / 180));
  const targetRatio = 1.28;
  const curSpanX = (bMaxLon - bMinLon) * cosLat;
  const curSpanY = bMaxLat - bMinLat;
  if (curSpanX / Math.max(curSpanY, 1) > targetRatio) {
    const needLat = curSpanX / targetRatio;
    const extra = (needLat - curSpanY) / 2;
    bMinLat = Math.max(WORLD_MAP_BOUNDS.minLat, bMinLat - extra);
    bMaxLat = Math.min(WORLD_MAP_BOUNDS.maxLat, bMaxLat + extra);
  } else if (curSpanX / Math.max(curSpanY, 1) < targetRatio * 0.72) {
    const needLon = (curSpanY * targetRatio) / cosLat;
    const extra = (needLon - (bMaxLon - bMinLon)) / 2;
    bMinLon = Math.max(WORLD_MAP_BOUNDS.minLon, bMinLon - extra);
    bMaxLon = Math.min(WORLD_MAP_BOUNDS.maxLon, bMaxLon + extra);
  }

  const isFocused = (bMaxLon - bMinLon) < 260 || (bMaxLat - bMinLat) < 105;
  return {
    bounds: { minLon: bMinLon, maxLon: bMaxLon, minLat: bMinLat, maxLat: bMaxLat },
    isFocused,
  };
}

function drawDistanceCard(ctx, skin, ds, { zh, showRegions }) {
  drawTopoBackground(ctx, skin, 2);

  const ordered = ds.chronologicalTracks?.length ? ds.chronologicalTracks : ds.tracks;

  // Count tracks & total distance per Chinese province (or World country) for subtitle + choropleth + TOP 4 panel
  /** @type {Map<number, { id: number, zh: string, en: string, count: number, distMeters: number }>} */
  const provStatsMap = new Map();
  const visitedSet = new Set(Array.isArray(ds.visitedProvinceIds) ? ds.visitedProvinceIds : []);
  /** @type {Map<string, { id: string, zh: string, en: string, count: number, distMeters: number, sumLon: number, sumLat: number }>} */
  const countryStatsMap = new Map();
  /** @type {Set<string>} */
  const visitedCountrySet = new Set();
  if (ds.isChinaOnly) {
    for (const tr of ordered) {
      const p = findChinaProvince(tr.centroid?.lon, tr.centroid?.lat);
      if (p) {
        const cur = provStatsMap.get(p.id) || { id: p.id, zh: p.zh, en: p.en, count: 0, distMeters: 0 };
        cur.count += 1;
        cur.distMeters += tr.distanceMeters || 0;
        provStatsMap.set(p.id, cur);
        visitedSet.add(p.id);
      }
    }
  } else {
    for (const tr of ordered) {
      const c = findWorldCountry(tr.centroid?.lon, tr.centroid?.lat);
      if (c) {
        const cur = countryStatsMap.get(c.id) || { id: c.id, zh: c.zh, en: c.en, count: 0, distMeters: 0, sumLon: 0, sumLat: 0 };
        cur.count += 1;
        cur.distMeters += tr.distanceMeters || 0;
        cur.sumLon += tr.centroid.lon;
        cur.sumLat += tr.centroid.lat;
        countryStatsMap.set(c.id, cur);
        visitedCountrySet.add(c.id);
      }
    }
  }
  let maxProvCount = 1;
  for (const s of provStatsMap.values()) {
    if (s.count > maxProvCount) maxProvCount = s.count;
  }
  let maxCountryCount = 1;
  for (const s of countryStatsMap.values()) {
    if (s.count > maxCountryCount) maxCountryCount = s.count;
  }

  const heroDist = fmtDistVal(ds.totalDistanceMeters);
  ctx.save();
  ctx.font = `800 112px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  ctx.fillText(heroDist, 56, 248);
  const numW = ctx.measureText(heroDist).width;
  ctx.font = `700 40px ${FONT_SANS}`;
  ctx.fillStyle = skin.accent;
  ctx.fillText(distUnit(), 56 + numW + 14, 248);

  ctx.font = `600 27px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  const hasRepeatedRegion = (ds.regions || []).some((r) => (r.count || 0) > 1);
  let subtitle;
  if (showRegions && ds.isChinaOnly && ds.provinceCount > 0) {
    subtitle = zh
      ? `走过 ${ds.provinceCount} 个省市 · 覆盖 ${ds.regions.length} 个${hasRepeatedRegion ? '常去' : '足迹'}区域`
      : `Across ${ds.provinceCount} provinces · ${ds.regions.length} ${hasRepeatedRegion ? 'trail hubs' : 'trail areas'}`;
  } else if (showRegions && !ds.isChinaOnly && visitedCountrySet.size > 0) {
    const cnt = visitedCountrySet.size;
    subtitle = zh
      ? `走过 ${cnt} 个国家/地区 · 覆盖 ${ds.regions.length} 个${hasRepeatedRegion ? '常去' : '足迹'}区域`
      : `Across ${cnt} ${cnt === 1 ? 'country/region' : 'countries/regions'} · ${ds.regions.length} ${hasRepeatedRegion ? 'trail hubs' : 'trail areas'}`;
  } else {
    subtitle = zh
      ? `全年累计轨迹里程 · 最大地理跨度 ${fmtKmRound(ds.spanKm)}`
      : `Total trail distance · ${fmtKmRound(ds.spanKm)} geographic span`;
  }
  ctx.fillText(subtitle, 56, 314);
  ctx.restore();

  // National / Focused Footprint Map Stage (Swiss cartographic proportions)
  const mapX = 56;
  const mapY = 360;
  const mapW = FULL_W - 112;
  const mapH = 840;

  const isDark = Boolean(skin.isDark);
  const isNavy = skin.id === 'navy';
  ctx.save();
  drawRoundedRect(ctx, mapX, mapY, mapW, mapH, 26);
  ctx.fillStyle = isDark ? skin.cardBg : 'rgba(232, 241, 248, 0.72)';
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.clip();

  // Subtle lat/lon cartographic grid inside map frame
  ctx.strokeStyle = isNavy ? 'rgba(123, 150, 191, 0.08)' : (isDark ? 'rgba(130, 180, 235, 0.065)' : 'rgba(34, 74, 110, 0.09)');
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 6]);
  for (let gx = mapX + 80; gx < mapX + mapW; gx += 120) {
    ctx.beginPath();
    ctx.moveTo(gx, mapY);
    ctx.lineTo(gx, mapY + mapH);
    ctx.stroke();
  }
  for (let gy = mapY + 80; gy < mapY + mapH; gy += 120) {
    ctx.beginPath();
    ctx.moveTo(mapX, gy);
    ctx.lineTo(mapX + mapW, gy);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  let project;
  let isFocusedChina = false;
  let isFocusedWorld = false;
  let focusBounds = CHINA_MAP_BOUNDS;
  let worldFocusBounds = WORLD_MAP_BOUNDS;

  const heatFillForCount = (count, maxCount) => {
    const ratio = maxCount > 1 ? Math.pow(count / maxCount, 0.68) : 0.65;
    if (isNavy) {
      if (count <= 1) return 'rgba(40, 75, 132, 0.86)';
      if (count <= 3) return 'rgba(78, 117, 173, 0.86)';
      if (count <= 6 && ratio < 0.85) return 'rgba(223, 160, 110, 0.72)';
      return 'rgba(245, 166, 35, 0.78)';
    }
    if (isDark) {
      if (count <= 1) return 'rgba(26, 138, 118, 0.24)';
      if (count <= 3) return 'rgba(32, 178, 136, 0.44)';
      if (count <= 6 && ratio < 0.85) return 'rgba(46, 206, 156, 0.62)';
      return 'rgba(56, 224, 168, 0.78)';
    }
    if (count <= 1) return 'rgba(15, 95, 168, 0.24)';
    if (count <= 3) return 'rgba(15, 95, 168, 0.42)';
    if (count <= 6 && ratio < 0.85) return 'rgba(232, 74, 39, 0.42)';
    return 'rgba(232, 74, 39, 0.62)';
  };
  const heatStrokeForCount = (count, maxCount) => {
    const ratio = maxCount > 1 ? Math.pow(count / maxCount, 0.68) : 0.65;
    if (isNavy) {
      return ratio >= 0.85 ? 'rgba(248, 245, 238, 0.80)' : 'rgba(123, 150, 191, 0.68)';
    }
    if (isDark) {
      const alpha = (0.58 + ratio * 0.36).toFixed(3);
      return `rgba(82, 234, 188, ${alpha})`;
    }
    return count > 3 || ratio >= 0.85 ? 'rgba(194, 52, 20, 0.86)' : 'rgba(15, 95, 168, 0.72)';
  };
  const provHeatFill = (provId) => heatFillForCount(provStatsMap.get(provId)?.count || 1, maxProvCount);
  const provHeatStroke = (provId) => heatStrokeForCount(provStatsMap.get(provId)?.count || 1, maxProvCount);
  const countryHeatFill = (countryId) => heatFillForCount(countryStatsMap.get(countryId)?.count || 1, maxCountryCount);
  const countryHeatStroke = (countryId) => heatStrokeForCount(countryStatsMap.get(countryId)?.count || 1, maxCountryCount);

  if (ds.isChinaOnly) {
    const vp = computeSmartChinaViewport(ordered, visitedSet);
    focusBounds = vp.bounds;
    isFocusedChina = vp.isFocused;

    const { minLon, maxLon, minLat, maxLat } = focusBounds;
    const midLat = (minLat + maxLat) / 2;
    const cosLat = Math.cos((midLat * Math.PI) / 180);
    const spanX = Math.max(1e-3, (maxLon - minLon) * cosLat);
    const spanY = Math.max(1e-3, maxLat - minLat);
    const padX = isFocusedChina ? 44 : 48;
    const padY = isFocusedChina ? 64 : 60;
    const scale = Math.min((mapW - padX * 2) / spanX, (mapH - padY * 2) / spanY);
    const ox = mapX + (mapW - spanX * scale) / 2;
    const oy = mapY + (mapH - spanY * scale) / 2 + 4;
    project = (lon, lat) => ({
      x: ox + (lon - minLon) * cosLat * scale,
      y: oy + (maxLat - lat) * scale,
    });

    const baseFill = isNavy ? 'rgba(22, 43, 82, 0.84)' : (isDark ? 'rgba(20, 35, 56, 0.66)' : 'rgba(130, 162, 188, 0.22)');
    const baseStroke = isNavy ? 'rgba(43, 70, 120, 0.76)' : (isDark ? 'rgba(122, 170, 220, 0.28)' : 'rgba(59, 103, 140, 0.42)');

    // Draw unvisited provinces first, then visited provinces in stepped choropleth order
    for (const prov of CHINA_PROVINCES) {
      if (visitedSet.has(prov.id)) continue;
      for (const ring of prov.rings) {
        drawMapPoly(ctx, ring, project, { fill: baseFill, stroke: baseStroke, lineWidth: 1.15 });
      }
    }
    for (const prov of CHINA_PROVINCES) {
      if (!visitedSet.has(prov.id)) continue;
      const fill = provHeatFill(prov.id);
      const stroke = provHeatStroke(prov.id);
      for (const ring of prov.rings) {
        drawMapPoly(ctx, ring, project, { fill, stroke, lineWidth: 1.75 });
      }
    }

    // Subtle map badge top-left (measured first so top longitude ticks never collide with it)
    ctx.font = `700 16px ${FONT_MONO}`;
    const provBadge = visitedSet.size > 0
      ? (zh
        ? `CHINA · 已点亮 ${visitedSet.size} / 34 个省级行政区${isFocusedChina ? ' · 聚焦视野' : ''}`
        : `CHINA · ${visitedSet.size} / 34 PROVINCES LIT${isFocusedChina ? ' · FOCUSED' : ''}`)
      : (zh ? 'CHINA · 中国轨迹分布' : 'CHINA · NATIONAL FOOTPRINT');
    const provBadgeW = ctx.measureText(provBadge).width;
    const provBadgeRightX = mapX + 24 + provBadgeW + (isDark ? 26 : 44);

    // Crisp Swiss cartographic lat/lon border tick marks
    ctx.save();
    ctx.font = `600 12px ${FONT_MONO}`;
    ctx.fillStyle = skin.inkMute;
    ctx.strokeStyle = isDark ? 'rgba(130, 180, 235, 0.28)' : 'rgba(34, 74, 110, 0.34)';
    ctx.lineWidth = 1;
    const lonStep = isFocusedChina ? 5 : 10;
    const startLon = Math.ceil(minLon / lonStep) * lonStep;
    ctx.textAlign = 'center';
    for (let lon = startLon; lon <= maxLon; lon += lonStep) {
      const pt = project(lon, maxLat);
      if (pt.x > provBadgeRightX && pt.x < mapX + mapW - 40) {
        ctx.beginPath();
        ctx.moveTo(pt.x, mapY);
        ctx.lineTo(pt.x, mapY + 8);
        ctx.stroke();
        ctx.fillText(`${lon}°E`, pt.x, mapY + 22);
      }
    }
    const latStep = isFocusedChina ? 4 : 10;
    const startLat = Math.ceil(minLat / latStep) * latStep;
    ctx.textAlign = 'right';
    for (let lat = startLat; lat <= maxLat; lat += latStep) {
      const pt = project(maxLon, lat);
      if (pt.y > mapY + 56 && pt.y < mapY + mapH - 186) {
        ctx.beginPath();
        ctx.moveTo(mapX + mapW, pt.y);
        ctx.lineTo(mapX + mapW - 8, pt.y);
        ctx.stroke();
        ctx.fillText(`${lat}°N`, mapX + mapW - 12, pt.y + 4);
      }
    }
    ctx.restore();

    ctx.font = `700 16px ${FONT_MONO}`;
    if (!isDark) {
      ctx.save();
      drawRoundedRect(ctx, mapX + 16, mapY + 14, provBadgeW + 24, 30, 15);
      ctx.fillStyle = 'rgba(250, 253, 255, 0.88)';
      ctx.fill();
      ctx.strokeStyle = skin.cardBorder;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = skin.inkSoft;
      ctx.textBaseline = 'middle';
      ctx.fillText(provBadge, mapX + 28, mapY + 30);
      ctx.restore();
    } else {
      ctx.fillStyle = skin.inkMute;
      ctx.fillText(provBadge, mapX + 24, mapY + 34);
    }
  } else {
    // High-resolution offline Natural Earth world country choropleth with smart viewport focusing
    const vp = computeSmartWorldViewport(ordered);
    worldFocusBounds = vp.bounds;
    isFocusedWorld = vp.isFocused;

    const { minLon, maxLon, minLat, maxLat } = worldFocusBounds;
    const midLat = (minLat + maxLat) / 2;
    const cosLat = Math.max(0.45, Math.cos((midLat * Math.PI) / 180));
    const spanX = Math.max(1e-3, (maxLon - minLon) * cosLat);
    const spanY = Math.max(1e-3, maxLat - minLat);
    const padX = isFocusedWorld ? 42 : 34;
    const padY = isFocusedWorld ? 62 : 56;
    const scale = Math.min((mapW - padX * 2) / spanX, (mapH - padY * 2) / spanY);
    const ox = mapX + (mapW - spanX * scale) / 2;
    const oy = mapY + (mapH - spanY * scale) / 2 + 4;
    project = (lon, lat) => ({
      x: ox + (lon - minLon) * cosLat * scale,
      y: oy + (maxLat - lat) * scale,
    });

    const baseFill = isNavy ? 'rgba(22, 43, 82, 0.84)' : (isDark ? 'rgba(20, 35, 56, 0.66)' : 'rgba(130, 162, 188, 0.22)');
    const baseStroke = isNavy ? 'rgba(43, 70, 120, 0.76)' : (isDark ? 'rgba(122, 170, 220, 0.28)' : 'rgba(59, 103, 140, 0.42)');

    // Draw unvisited countries first, then visited countries in stepped choropleth order
    for (const country of WORLD_COUNTRIES) {
      if (visitedCountrySet.has(country.id)) continue;
      for (const ring of country.rings) {
        drawMapPoly(ctx, ring, project, { fill: baseFill, stroke: baseStroke, lineWidth: 1.0 });
      }
    }
    for (const country of WORLD_COUNTRIES) {
      if (!visitedCountrySet.has(country.id)) continue;
      const fill = countryHeatFill(country.id);
      const stroke = countryHeatStroke(country.id);
      for (const ring of country.rings) {
        drawMapPoly(ctx, ring, project, { fill, stroke, lineWidth: 1.6 });
      }
    }

    // Subtle expedition arcs linking the primary country hub to overseas countries
    if (countryStatsMap.size >= 2) {
      const sortedCountries = Array.from(countryStatsMap.values())
        .sort((a, b) => (b.count - a.count) || (b.distMeters - a.distMeters));
      const home = sortedCountries[0];
      const homePt = project(home.sumLon / home.count, home.sumLat / home.count);
      ctx.save();
      ctx.strokeStyle = isNavy
        ? 'rgba(245, 166, 35, 0.46)'
        : (isDark ? 'rgba(56, 211, 159, 0.42)' : 'rgba(232, 74, 39, 0.44)');
      ctx.lineWidth = 1.6;
      ctx.setLineDash([5, 5]);
      for (let ci = 1; ci < sortedCountries.length; ci++) {
        const dest = sortedCountries[ci];
        const destPt = project(dest.sumLon / dest.count, dest.sumLat / dest.count);
        const dx = destPt.x - homePt.x;
        const dy = destPt.y - homePt.y;
        const distPx = Math.hypot(dx, dy);
        if (distPx < 32) continue;
        const midXPt = (homePt.x + destPt.x) / 2;
        const midYPt = (homePt.y + destPt.y) / 2 - Math.min(110, distPx * 0.24);
        ctx.beginPath();
        ctx.moveTo(homePt.x, homePt.y);
        ctx.quadraticCurveTo(midXPt, midYPt, destPt.x, destPt.y);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Subtle map badge top-left (measured first so top longitude ticks never collide with it)
    ctx.font = `700 16px ${FONT_MONO}`;
    const worldBadge = visitedCountrySet.size > 0
      ? (zh
        ? `WORLD · 已点亮 ${visitedCountrySet.size} 个国家/地区${isFocusedWorld ? ' · 聚焦视野' : ''}`
        : `WORLD · ${visitedCountrySet.size} ${visitedCountrySet.size === 1 ? 'COUNTRY' : 'COUNTRIES'} LIT${isFocusedWorld ? ' · FOCUSED' : ''}`)
      : (zh ? 'WORLD · 全球轨迹分布' : 'WORLD · GLOBAL FOOTPRINT');
    const wbW = ctx.measureText(worldBadge).width;
    const worldBadgeRightX = mapX + 24 + wbW + (isDark ? 26 : 44);

    // Crisp Swiss cartographic lat/lon border tick marks
    ctx.save();
    ctx.font = `600 12px ${FONT_MONO}`;
    ctx.fillStyle = skin.inkMute;
    ctx.strokeStyle = isDark ? 'rgba(130, 180, 235, 0.28)' : 'rgba(34, 74, 110, 0.34)';
    ctx.lineWidth = 1;
    const lonStep = isFocusedWorld ? ((maxLon - minLon) > 100 ? 30 : 20) : 60;
    const startLon = Math.ceil(minLon / lonStep) * lonStep;
    ctx.textAlign = 'center';
    for (let lon = startLon; lon <= maxLon; lon += lonStep) {
      const pt = project(lon, maxLat);
      if (pt.x > worldBadgeRightX && pt.x < mapX + mapW - 44) {
        ctx.beginPath();
        ctx.moveTo(pt.x, mapY);
        ctx.lineTo(pt.x, mapY + 8);
        ctx.stroke();
        const lonLbl = lon === 0 ? '0°' : (lon > 0 ? `${lon}°E` : `${Math.abs(lon)}°W`);
        ctx.fillText(lonLbl, pt.x, mapY + 22);
      }
    }
    const latStep = isFocusedWorld ? 15 : 30;
    const startLat = Math.ceil(minLat / latStep) * latStep;
    ctx.textAlign = 'right';
    for (let lat = startLat; lat <= maxLat; lat += latStep) {
      const pt = project(maxLon, lat);
      if (pt.y > mapY + 56 && pt.y < mapY + mapH - (isFocusedWorld ? 168 : 64)) {
        ctx.beginPath();
        ctx.moveTo(mapX + mapW, pt.y);
        ctx.lineTo(mapX + mapW - 8, pt.y);
        ctx.stroke();
        const latLbl = lat === 0 ? '0°' : (lat > 0 ? `${lat}°N` : `${Math.abs(lat)}°S`);
        ctx.fillText(latLbl, mapX + mapW - 12, pt.y + 4);
      }
    }
    ctx.restore();

    ctx.font = `700 16px ${FONT_MONO}`;
    if (!isDark) {
      ctx.save();
      drawRoundedRect(ctx, mapX + 16, mapY + 14, wbW + 24, 30, 15);
      ctx.fillStyle = 'rgba(250, 253, 255, 0.88)';
      ctx.fill();
      ctx.strokeStyle = skin.cardBorder;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = skin.inkSoft;
      ctx.textBaseline = 'middle';
      ctx.fillText(worldBadge, mapX + 28, mapY + 30);
      ctx.restore();
    } else {
      ctx.fillStyle = skin.inkMute;
      ctx.fillText(worldBadge, mapX + 24, mapY + 34);
    }
  }

  // Scheme A: Crisp individual track diamond pins with micro-separation (zero muddy blur)
  const hardestId = ds.hardestTrack?.id;
  const maxEle = Math.max(1, ...ordered.map((tr) => tr.maxEle || 0));
  const rawPins = ordered
    .filter((tr) => Number.isFinite(tr.centroid?.lon) && Number.isFinite(tr.centroid?.lat))
    .map((tr) => {
      const pt = project(tr.centroid.lon, tr.centroid.lat);
      return {
        x: pt.x,
        y: pt.y,
        isHardest: tr.id === hardestId,
        isHigh: (tr.maxEle || 0) >= maxEle * 0.72,
      };
    });

  // Sort so hardest track is drawn last on top
  rawPins.sort((a, b) => Number(a.isHardest) - Number(b.isHardest));
  const pins = separateTrackPins(rawPins, isFocusedChina ? 15 : 12);
  const pinOutline = isNavy ? 'rgba(12, 26, 54, 0.92)' : (isDark ? 'rgba(8, 13, 21, 0.88)' : 'rgba(255, 255, 255, 0.98)');
  const pinOutlineWidth = isDark ? 1.6 : 2.3;

  for (const pin of pins) {
    const size = pin.isHardest ? 8.2 : 6.2;
    const fill = pin.isHardest
      ? skin.gold
      : (isNavy ? (pin.isHigh ? skin.warm : skin.danger) : (pin.isHigh ? skin.accentAlt : skin.accent));
    drawDiamondPin(ctx, pin.x, pin.y, size, fill, pinOutline, pin.isHardest, pinOutlineWidth);
  }

  // Bottom-right inset: National Locator Minimap (when zoomed) or South China Sea (when full view)
  if (ds.isChinaOnly && isFocusedChina) {
    const inW = 216;
    const inH = 152;
    const inX = mapX + mapW - inW - 22;
    const inY = mapY + mapH - inH - 22;
    ctx.save();
    drawRoundedRect(ctx, inX, inY, inW, inH, 14);
    ctx.fillStyle = isNavy ? 'rgba(15, 32, 66, 0.92)' : (isDark ? 'rgba(8, 14, 24, 0.88)' : 'rgba(246, 250, 253, 0.94)');
    ctx.fill();
    ctx.strokeStyle = skin.cardBorder;
    ctx.lineWidth = 1.25;
    ctx.stroke();
    ctx.clip();

    const fullCos = Math.cos((35 * Math.PI) / 180);
    const fSpanX = (CHINA_MAP_BOUNDS.maxLon - CHINA_MAP_BOUNDS.minLon) * fullCos;
    const fSpanY = CHINA_MAP_BOUNDS.maxLat - CHINA_MAP_BOUNDS.minLat;
    const fScale = Math.min((inW - 22) / fSpanX, (inH - 22) / fSpanY);
    const fOx = inX + (inW - fSpanX * fScale) / 2;
    const fOy = inY + (inH - fSpanY * fScale) / 2;
    const miniProject = (lon, lat) => ({
      x: fOx + (lon - CHINA_MAP_BOUNDS.minLon) * fullCos * fScale,
      y: fOy + (CHINA_MAP_BOUNDS.maxLat - lat) * fScale,
    });

    const miniBaseFill = isNavy ? 'rgba(22, 43, 82, 0.78)' : (isDark ? 'rgba(32, 54, 82, 0.52)' : 'rgba(59, 103, 140, 0.10)');
    const miniBaseStroke = isNavy ? 'rgba(123, 150, 191, 0.34)' : (isDark ? 'rgba(130, 178, 225, 0.30)' : 'rgba(59, 103, 140, 0.32)');
    const miniLitFill = isNavy ? 'rgba(245, 166, 35, 0.42)' : (isDark ? 'rgba(56, 211, 159, 0.38)' : 'rgba(232, 74, 39, 0.32)');
    const miniLitStroke = isNavy ? 'rgba(251, 91, 122, 0.80)' : (isDark ? 'rgba(82, 234, 188, 0.78)' : 'rgba(232, 74, 39, 0.80)');

    for (const prov of CHINA_PROVINCES) {
      const lit = visitedSet.has(prov.id);
      for (const ring of prov.rings) {
        drawMapPoly(ctx, ring, miniProject, {
          fill: lit ? miniLitFill : miniBaseFill,
          stroke: lit ? miniLitStroke : miniBaseStroke,
          lineWidth: lit ? 0.9 : 0.6,
        });
      }
    }

    // Draw focused viewport rectangle on locator minimap
    const tl = miniProject(focusBounds.minLon, focusBounds.maxLat);
    const br = miniProject(focusBounds.maxLon, focusBounds.minLat);
    ctx.strokeStyle = skin.accent;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(tl.x, tl.y, Math.max(8, br.x - tl.x), Math.max(8, br.y - tl.y));
    ctx.fillStyle = isNavy ? 'rgba(245, 166, 35, 0.12)' : (isDark ? 'rgba(56, 211, 159, 0.10)' : 'rgba(232, 74, 39, 0.09)');
    ctx.fillRect(tl.x, tl.y, Math.max(8, br.x - tl.x), Math.max(8, br.y - tl.y));
    ctx.restore();
  } else if (ds.isChinaOnly) {
    // Standard South China Sea inset frame bottom-right
    const inW = 136;
    const inH = 172;
    const inX = mapX + mapW - inW - 22;
    const inY = mapY + mapH - inH - 22;
    ctx.save();
    drawRoundedRect(ctx, inX, inY, inW, inH, 12);
    ctx.fillStyle = isNavy ? 'rgba(15, 32, 66, 0.90)' : (isDark ? 'rgba(10, 17, 29, 0.84)' : 'rgba(246, 250, 253, 0.92)');
    ctx.fill();
    ctx.strokeStyle = skin.cardBorder;
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.clip();

    const baseFill = isNavy ? 'rgba(22, 43, 82, 0.84)' : (isDark ? 'rgba(20, 35, 56, 0.66)' : 'rgba(59, 103, 140, 0.10)');
    const baseStroke = isNavy ? 'rgba(43, 70, 120, 0.76)' : (isDark ? 'rgba(122, 170, 220, 0.28)' : 'rgba(59, 103, 140, 0.34)');
    const inProject = (lon, lat) => ({
      x: inX + ((lon - 106.5) / 17.5) * inW,
      y: inY + ((24.2 - lat) / 21.0) * inH,
    });
    for (const prov of CHINA_PROVINCES) {
      if (prov.id !== 460000 && prov.id !== 710000) continue;
      const lit = visitedSet.has(prov.id);
      for (const ring of prov.rings) {
        drawMapPoly(ctx, ring, inProject, {
          fill: lit ? provHeatFill(prov.id) : baseFill,
          stroke: lit ? provHeatStroke(prov.id) : baseStroke,
          lineWidth: 1.1,
        });
      }
    }
    ctx.lineCap = 'round';
    for (const seg of CHINA_NINE_DASH) {
      drawMapPoly(ctx, seg, inProject, { stroke: skin.mapStroke, lineWidth: 1.6, close: false });
    }
    ctx.font = `600 12px ${FONT_SANS}`;
    ctx.fillStyle = skin.inkMute;
    ctx.fillText(zh ? '南海诸岛' : 'S. China Sea', inX + 10, inY + inH - 10);
    ctx.restore();
  } else if (isFocusedWorld) {
    // Global locator minimap bottom-right showing full world + focused region box
    const inW = 216;
    const inH = 124;
    const inX = mapX + mapW - inW - 22;
    const inY = mapY + mapH - inH - 22;
    ctx.save();
    drawRoundedRect(ctx, inX, inY, inW, inH, 14);
    ctx.fillStyle = isNavy ? 'rgba(15, 32, 66, 0.92)' : (isDark ? 'rgba(8, 14, 24, 0.88)' : 'rgba(246, 250, 253, 0.94)');
    ctx.fill();
    ctx.strokeStyle = skin.cardBorder;
    ctx.lineWidth = 1.25;
    ctx.stroke();
    ctx.clip();

    const fSpanX = WORLD_MAP_BOUNDS.maxLon - WORLD_MAP_BOUNDS.minLon;
    const fSpanY = WORLD_MAP_BOUNDS.maxLat - WORLD_MAP_BOUNDS.minLat;
    const fScale = Math.min((inW - 18) / fSpanX, (inH - 18) / fSpanY);
    const fOx = inX + (inW - fSpanX * fScale) / 2;
    const fOy = inY + (inH - fSpanY * fScale) / 2;
    const miniProject = (lon, lat) => ({
      x: fOx + (lon - WORLD_MAP_BOUNDS.minLon) * fScale,
      y: fOy + (WORLD_MAP_BOUNDS.maxLat - lat) * fScale,
    });

    const miniBaseFill = isNavy ? 'rgba(22, 43, 82, 0.78)' : (isDark ? 'rgba(32, 54, 82, 0.52)' : 'rgba(59, 103, 140, 0.12)');
    const miniBaseStroke = isNavy ? 'rgba(123, 150, 191, 0.30)' : (isDark ? 'rgba(130, 178, 225, 0.26)' : 'rgba(59, 103, 140, 0.30)');
    const miniLitFill = isNavy ? 'rgba(245, 166, 35, 0.48)' : (isDark ? 'rgba(56, 211, 159, 0.44)' : 'rgba(232, 74, 39, 0.36)');
    const miniLitStroke = isNavy ? 'rgba(251, 91, 122, 0.82)' : (isDark ? 'rgba(82, 234, 188, 0.82)' : 'rgba(232, 74, 39, 0.82)');

    for (const country of WORLD_COUNTRIES) {
      const lit = visitedCountrySet.has(country.id);
      for (const ring of country.rings) {
        drawMapPoly(ctx, ring, miniProject, {
          fill: lit ? miniLitFill : miniBaseFill,
          stroke: lit ? miniLitStroke : miniBaseStroke,
          lineWidth: lit ? 0.8 : 0.45,
        });
      }
    }

    const tl = miniProject(worldFocusBounds.minLon, worldFocusBounds.maxLat);
    const br = miniProject(worldFocusBounds.maxLon, worldFocusBounds.minLat);
    ctx.strokeStyle = skin.accent;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(tl.x, tl.y, Math.max(10, br.x - tl.x), Math.max(8, br.y - tl.y));
    ctx.fillStyle = isNavy ? 'rgba(245, 166, 35, 0.12)' : (isDark ? 'rgba(56, 211, 159, 0.10)' : 'rgba(232, 74, 39, 0.09)');
    ctx.fillRect(tl.x, tl.y, Math.max(10, br.x - tl.x), Math.max(8, br.y - tl.y));
    ctx.restore();
  }

  // Subtle bottom-left map legend pill
  ctx.save();
  ctx.font = `600 15px ${FONT_SANS}`;
  const trackLbl = zh ? '单条轨迹' : 'Track';
  const hardLbl = zh ? '巅峰一役' : 'Hardest';
  const freqLbl = zh ? '足迹频次' : 'Frequency';
  const showHeatLegend = (ds.isChinaOnly && visitedSet.size > 0) || (!ds.isChinaOnly && visitedCountrySet.size > 0);
  const legW = 24 + ctx.measureText(trackLbl).width + 26 + ctx.measureText(hardLbl).width
    + (showHeatLegend ? 68 + ctx.measureText(freqLbl).width : 0) + 18;
  const legX = mapX + 22;
  const legBoxY = mapY + mapH - 52;
  drawRoundedRect(ctx, legX, legBoxY, legW, 30, 15);
  ctx.fillStyle = isNavy ? 'rgba(15, 32, 66, 0.88)' : (isDark ? 'rgba(8, 14, 24, 0.78)' : 'rgba(250, 253, 255, 0.90)');
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1;
  ctx.stroke();

  let curX = legX + 16;
  const legTextY = legBoxY + 20;
  drawDiamondPin(ctx, curX, legTextY - 5, 5.0, isNavy ? skin.danger : skin.accent, pinOutline, false);
  ctx.fillStyle = skin.ink;
  ctx.fillText(trackLbl, curX + 12, legTextY);
  curX += 12 + ctx.measureText(trackLbl).width + 20;

  drawDiamondPin(ctx, curX, legTextY - 5, 5.2, skin.gold, pinOutline, false);
  ctx.fillStyle = skin.ink;
  ctx.fillText(hardLbl, curX + 12, legTextY);
  curX += 12 + ctx.measureText(hardLbl).width + 20;

  if (showHeatLegend) {
    const heatSteps = [0.22, 0.56, 1.0];
    const navyHeatSwatches = ['#4E75AD', '#DFA06E', '#F5A623'];
    const glacierHeatSwatches = ['rgba(15, 95, 168, 0.24)', 'rgba(15, 95, 168, 0.50)', 'rgba(15, 95, 168, 0.78)'];
    heatSteps.forEach((ratio, idx) => {
      const sx = curX + idx * 14;
      ctx.fillStyle = isNavy
        ? navyHeatSwatches[idx]
        : (isDark
          ? `rgba(28, 188, 142, ${(0.16 + ratio * 0.38).toFixed(2)})`
          : glacierHeatSwatches[idx]);
      ctx.fillRect(sx, legTextY - 11, 11, 11);
    });
    ctx.fillStyle = skin.ink;
    ctx.fillText(freqLbl, curX + 46, legTextY);
  }
  ctx.restore();
  ctx.restore();

  // Middle structured Swiss two-column panel (Province TOP 4 bars + Frequent Hubs / Distance Profile)
  const midX = 56;
  const midY = 1226;
  const midW = FULL_W - 112;
  const midH = 274;
  const splitX = midX + 496;

  ctx.save();
  drawRoundedRect(ctx, midX, midY, midW, midH, 24);
  ctx.fillStyle = skin.cardBg;
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Vertical column divider
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(splitX, midY + 26);
  ctx.lineTo(splitX, midY + midH - 26);
  ctx.stroke();

  // Left column: Top 4 provinces/regions when showRegions is on, else Top 4 longest tracks (privacy-safe)
  const leftX = midX + 28;
  const leftW = splitX - midX - 54;
  ctx.fillStyle = skin.accent;
  ctx.fillRect(leftX, midY + 28, 11, 11);
  ctx.font = `700 20px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  const isProvRank = showRegions && ds.isChinaOnly && provStatsMap.size > 0;
  const rankTitle = !showRegions
    ? (zh ? '单趟里程 TOP 4' : 'TOP 4 LONGEST')
    : (isProvRank
      ? (zh ? '省份里程 TOP 4' : 'TOP 4 PROVINCES')
      : (zh ? '区域分布 TOP 4' : 'TOP 4 REGIONS'));
  ctx.fillText(rankTitle, leftX + 20, midY + 41);

  /** @type {Array<{ label: string, val: number, valText: string }>} */
  let rankRows = [];
  if (!showRegions) {
    rankRows = (ds.tracks || [])
      .slice()
      .sort((a, b) => (b.distanceMeters || 0) - (a.distanceMeters || 0))
      .slice(0, 4)
      .map((tr) => ({
        label: trackTitle(tr, zh),
        val: tr.distanceMeters || 0,
        valText: fmtDist(tr.distanceMeters || 0),
      }));
  } else if (isProvRank) {
    rankRows = Array.from(provStatsMap.values())
      .sort((a, b) => (b.distMeters - a.distMeters) || (b.count - a.count))
      .slice(0, 4)
      .map((p) => ({
        label: zh ? p.zh : p.en,
        val: p.distMeters,
        valText: fmtDist(p.distMeters),
      }));
  } else {
    rankRows = ds.regions.slice(0, 4).map((r) => ({
      label: zh ? r.zh : r.en,
      val: r.count,
      valText: zh ? `${r.count} 次` : `×${r.count}`,
    }));
  }

  const maxRankVal = Math.max(1, ...rankRows.map((r) => r.val));
  const rowStartY = midY + 86;
  const rowStep = 46;
  const barTrackBg = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(34, 74, 110, 0.11)';

  const labelMaxW = isProvRank ? 96 : 154;
  const barOffset = isProvRank ? 130 : 190;
  const valColW = (isProvRank || !showRegions) ? 94 : 62;

  rankRows.forEach((row, idx) => {
    const ry = rowStartY + idx * rowStep;
    ctx.textAlign = 'left';
    ctx.font = `700 15px ${FONT_MONO}`;
    ctx.fillStyle = skin.inkMute;
    ctx.fillText(String(idx + 1).padStart(2, '0'), leftX, ry);

    ctx.font = `700 18px ${FONT_SANS}`;
    ctx.fillStyle = skin.ink;
    ctx.fillText(truncateText(ctx, row.label, labelMaxW), leftX + 30, ry);

    const barX = leftX + barOffset;
    const barW = Math.max(60, leftW - barOffset - valColW);
    const barY = ry - 12;
    const barH = 12;
    drawRoundedRect(ctx, barX, barY, barW, barH, 6);
    ctx.fillStyle = barTrackBg;
    ctx.fill();

    const fillW = Math.max(12, Math.round(barW * (row.val / maxRankVal)));
    drawRoundedRect(ctx, barX, barY, fillW, barH, 6);
    ctx.fillStyle = idx === 0 ? skin.accent : (isNavy ? 'rgba(123, 150, 191, 0.78)' : (isDark ? 'rgba(56, 211, 159, 0.68)' : 'rgba(15, 95, 168, 0.82)'));
    ctx.fill();

    ctx.textAlign = 'right';
    ctx.font = `600 16px ${FONT_MONO}`;
    ctx.fillStyle = skin.inkSoft;
    ctx.fillText(row.valText, leftX + leftW, ry);
  });
  ctx.textAlign = 'left';

  // Right column: Frequent Hubs 2-col pill grid (or Distance Profile when regions hidden)
  const rightX = splitX + 28;
  const rightW = midX + midW - rightX - 28;

  ctx.fillStyle = skin.accentAlt;
  ctx.fillRect(rightX, midY + 28, 11, 11);
  ctx.font = `700 20px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;

  if (showRegions && ds.regions.length > 0) {
    ctx.fillText(
      hasRepeatedRegion ? (zh ? '常去区域' : 'FREQUENT HUBS') : (zh ? '足迹区域' : 'TRAIL AREAS'),
      rightX + 20,
      midY + 41,
    );
    const hubs = ds.regions.slice(0, 6);
    const cols = 2;
    const gapX = 12;
    const gapY = 14;
    const pillW = Math.floor((rightW - gapX) / cols);
    const pillH = 48;
    const gridY = midY + 68;

    hubs.forEach((h, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const px = rightX + col * (pillW + gapX);
      const py = gridY + row * (pillH + gapY);
      const isTop = idx === 0 && hasRepeatedRegion;

      drawRoundedRect(ctx, px, py, pillW, pillH, 24);
      if (isTop) {
        ctx.fillStyle = skin.accent;
        ctx.fill();
      } else {
        ctx.fillStyle = skin.cardBgStrong;
        ctx.fill();
        ctx.strokeStyle = skin.cardBorder;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      const countStr = `×${h.count}`;
      ctx.font = `700 15px ${FONT_MONO}`;
      const cntW = ctx.measureText(countStr).width;
      const topText = isNavy ? '#0C1A36' : (isDark ? '#071411' : '#ffffff');

      ctx.textBaseline = 'middle';
      ctx.textAlign = 'right';
      ctx.fillStyle = isTop ? topText : skin.inkMute;
      ctx.fillText(countStr, px + pillW - 14, py + pillH / 2 + 1);

      ctx.textAlign = 'left';
      ctx.font = `700 18px ${FONT_SANS}`;
      ctx.fillStyle = isTop ? topText : skin.ink;
      const hubName = zh ? h.zh : h.en;
      ctx.fillText(truncateText(ctx, hubName, pillW - cntW - 34), px + 16, py + pillH / 2 + 1);
      ctx.textBaseline = 'alphabetic';
    });
  } else {
    ctx.fillText(zh ? '里程结构' : 'DISTANCE PROFILE', rightX + 20, midY + 41);
    const avgDistStr = ds.trackCount > 0 ? fmtDist(ds.totalDistanceMeters / ds.trackCount) : '--';
    const avgAsc = ds.trackCount > 0 ? Math.round(ds.totalAscent / ds.trackCount) : 0;
    const miniStats = [
      { label: zh ? '场均里程' : 'AVG DIST', val: avgDistStr },
      { label: zh ? '场均爬升' : 'AVG ASCENT', val: `+${fmtEle(avgAsc)}` },
      { label: zh ? '累计行程' : 'TRIPS', val: zh ? `${ds.tripCount} 次` : String(ds.tripCount) },
      { label: zh ? '轨迹总数' : 'TRACKS', val: zh ? `${ds.trackCount} 条` : String(ds.trackCount) },
    ];
    const gapX = 14;
    const gapY = 14;
    const cellW = Math.floor((rightW - gapX) / 2);
    const cellH = 82;
    const gridY = midY + 68;
    miniStats.forEach((st, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const cx = rightX + col * (cellW + gapX);
      const cy = gridY + row * (cellH + gapY);
      drawRoundedRect(ctx, cx, cy, cellW, cellH, 16);
      ctx.fillStyle = skin.cardBgStrong;
      ctx.fill();
      ctx.strokeStyle = skin.cardBorder;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.font = `600 14px ${FONT_SANS}`;
      ctx.fillStyle = skin.inkMute;
      ctx.fillText(st.label, cx + 16, cy + 28);
      ctx.font = `800 26px ${FONT_SANS}`;
      ctx.fillStyle = skin.ink;
      ctx.fillText(st.val, cx + 16, cy + 64);
    });
  }
  ctx.restore();

  // Bottom 2-column summary cards (aligned to x=56 Swiss grid)
  const bY = 1524;
  const bH = 242;
  const bGap = 20;
  const bW = (FULL_W - 112 - bGap) / 2;

  // Left card: Longest journey (clearly distinguishes multi-day trek vs single-day hike)
  ctx.save();
  drawRoundedRect(ctx, 56, bY, bW, bH, 24);
  ctx.fillStyle = skin.cardBg;
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const trip = ds.longestTrip;
  const singleDay = ds.longestSingleDay;
  const isMultiTrip = Boolean(trip?.isMultiDay);

  ctx.font = `700 20px ${FONT_SANS}`;
  ctx.fillStyle = skin.accent;
  const tripHeading = isMultiTrip
    ? (zh ? `最长多日穿越 · ${trip.dayCount}天` : `LONGEST TREK · ${trip.dayCount}D`)
    : (zh ? '最长单日穿越' : 'LONGEST DAY HIKE');
  ctx.fillText(tripHeading, 84, bY + 46);

  const tripDistM = trip ? trip.totalDistanceMeters : (ds.longestTrack ? ds.longestTrack.distanceMeters : null);
  ctx.font = `800 54px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  ctx.fillText(tripDistM !== null ? fmtDist(tripDistM) : '--', 84, bY + 120);

  const rawTripTitle = trackTitle(trip?.primaryTrack || ds.longestTrack, zh);
  const tripTitle = isMultiTrip
    ? (rawTripTitle.replace(/(?:[\s·_-]*D\d+(?:[-–]\d+)?|第[一二三四五六七八九十\d]+天)$/iu, '').trim() || rawTripTitle)
    : rawTripTitle;
  ctx.font = `600 22px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  ctx.fillText(truncateText(ctx, tripTitle, bW - 56), 84, bY + 174);

  if (isMultiTrip && singleDay && singleDay.distanceMeters > 0) {
    ctx.font = `600 18px ${FONT_MONO}`;
    ctx.fillStyle = skin.inkMute;
    const sdName = trackTitle(singleDay.track, zh);
    const dayTagMatch = sdName.match(/(D\d+(?:[-–]\d+)?)$/i);
    const dayTagSuffix = dayTagMatch ? ` (${dayTagMatch[1].toUpperCase()})` : '';
    const sdText = zh
      ? `单日极限 ${fmtDist(singleDay.distanceMeters)}${dayTagSuffix}`
      : `Best single day ${fmtDist(singleDay.distanceMeters)}${dayTagSuffix}`;
    ctx.fillText(truncateText(ctx, sdText, bW - 56), 84, bY + 212);
  }
  ctx.restore();

  // Right card: Geographic span & crisp two-line N/S extremes (zero truncation)
  const rx = 56 + bW + bGap;
  ctx.save();
  drawRoundedRect(ctx, rx, bY, bW, bH, 24);
  ctx.fillStyle = skin.cardBg;
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.font = `700 20px ${FONT_SANS}`;
  ctx.fillStyle = skin.accentAlt;
  ctx.fillText(zh ? '最远跨度' : 'GEOGRAPHIC SPAN', rx + 28, bY + 46);
  ctx.font = `800 54px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  ctx.fillText(fmtKmRound(ds.spanKm), rx + 28, bY + 120);

  const spanPair = ds.spanPair;
  const isEW = spanPair?.axis === 'ew';
  const fromTrack = spanPair?.from || ds.extremes.northTrack;
  const toTrack = spanPair?.to || ds.extremes.southTrack;
  const fromName = fromTrack ? trackTitle(fromTrack, zh) : '--';
  const toName = toTrack ? trackTitle(toTrack, zh) : '--';
  const fromPrefix = isEW ? (zh ? '最西 · ' : 'West · ') : (zh ? '最北 · ' : 'North · ');
  const toPrefix = isEW ? (zh ? '最东 · ' : 'East · ') : (zh ? '最南 · ' : 'South · ');
  ctx.font = `600 20px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  ctx.fillText(truncateText(ctx, `${fromPrefix}${fromName}`, bW - 56), rx + 28, bY + 174);
  ctx.fillStyle = skin.inkMute;
  ctx.fillText(truncateText(ctx, `${toPrefix}${toName}`, bW - 56), rx + 28, bY + 210);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Card 3: Elevation — Horizontal Altitude Range Ruler (Swiss Dumbbell Chart)
// ---------------------------------------------------------------------------
function drawElevationCard(ctx, skin, ds, { zh }) {
  drawTopoBackground(ctx, skin, 3);

  // Hero: Total Ascent + Everest progress bar
  ctx.save();
  ctx.font = `800 108px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  const ascStr = `+${fmtEleVal(ds.totalAscent)}`;
  ctx.fillText(ascStr, 56, 242);
  const wNum = ctx.measureText(ascStr).width;
  ctx.font = `700 38px ${FONT_SANS}`;
  ctx.fillStyle = skin.accent;
  ctx.fillText(eleUnit(), 56 + wNum + 14, 242);

  ctx.font = `600 27px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  const evRatio = ds.everestRatio.toFixed(2);
  const evHeight = isImperial() ? '29,031.7ft' : '8,848.86m';
  ctx.fillText(
    zh
      ? `相当于攀登了 ${evRatio} 座珠穆朗玛峰（${evHeight}）`
      : `Equivalent to climbing ${evRatio}× Mt. Everest (${evHeight})`,
    56,
    302,
  );

  // Everest visual gauge bar with reference ticks
  const barX = 56;
  const barY = 334;
  const barW = FULL_W - 112;
  const barH = 14;
  const maxEverest = Math.max(1, Math.ceil(ds.everestRatio));
  drawRoundedRect(ctx, barX, barY, barW, barH, 7);
  ctx.fillStyle = skin.cardBgStrong;
  ctx.fill();
  const fillFrac = Math.max(0.06, Math.min(1, ds.everestRatio / maxEverest));
  drawRoundedRect(ctx, barX, barY, barW * fillFrac, barH, 7);
  const barGrad = ctx.createLinearGradient(barX, barY, barX + barW, barY);
  barGrad.addColorStop(0, skin.accentAlt);
  barGrad.addColorStop(0.6, skin.accent);
  barGrad.addColorStop(1, skin.gold);
  ctx.fillStyle = barGrad;
  ctx.fill();

  // Subtle Everest milestone markers on the gauge (including end cap scale)
  ctx.font = `600 13px ${FONT_MONO}`;
  ctx.fillStyle = skin.inkMute;
  for (let m = 1; m < maxEverest && m <= 5; m++) {
    const mx = barX + (m / maxEverest) * barW;
    ctx.strokeStyle = skin.bgMid;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(mx, barY);
    ctx.lineTo(mx, barY + barH);
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillText(`${m}×`, mx, barY + 30);
  }
  ctx.textAlign = 'right';
  ctx.fillText(`${maxEverest}×`, barX + barW, barY + 30);
  ctx.textAlign = 'left';
  ctx.restore();

  const isDark = Boolean(skin.isDark);
  const isNavy = skin.id === 'navy';
  const stageX = 56;
  const stageW = FULL_W - 112;

  // -------------------------------------------------------------------------
  // Upper Compact Card: Full-Dataset Altitude Band Distribution (4-Zone Bar)
  // -------------------------------------------------------------------------
  const zoneY = 384;
  const zoneH = 194;
  const bandPalette = isNavy
    ? ['#7B96BF', '#DFA06E', '#F5A623', '#FB5B7A']
    : (isDark
      ? ['#6495c2', '#38d39f', '#fbbf24', '#fb7185']
      : ['#5b7a96', '#0e7c66', '#0f5fa8', '#e84a27']);
  const bandInk = isNavy ? '#0A1529' : (isDark ? '#081018' : '#FFFFFF');

  const eleTracks = (ds.tracks || []).filter((tr) => Number.isFinite(tr.maxEle));
  const bandCounts = [0, 0, 0, 0];
  for (const tr of eleTracks) {
    const e = tr.maxEle || 0;
    if (e < 1000) bandCounts[0]++;
    else if (e < 2000) bandCounts[1]++;
    else if (e < 3000) bandCounts[2]++;
    else bandCounts[3]++;
  }
  const bandTotal = eleTracks.length;
  const bandPcts = bandCounts.map((c) => (bandTotal > 0 ? Math.round((c / bandTotal) * 100) : 0));
  const bandLabels = isImperial()
    ? (zh
      ? ['<3.3k ft 郊野', '3.3–6.6k ft 中山', '6.6–9.8k ft 亚高山', '9.8k+ ft 高原']
      : ['<3.3k ft Lowland', '3.3–6.6k ft Mid', '6.6–9.8k ft Subalpine', '9.8k+ ft Alpine'])
    : (zh
      ? ['<1000m 郊野', '1000–2000m 中山', '2000–3000m 亚高山', '3000m+ 高原']
      : ['<1000m Lowland', '1000–2000m Mid', '2000–3000m Subalpine', '3000m+ Alpine']);

  ctx.save();
  drawRoundedRect(ctx, stageX, zoneY, stageW, zoneH, 24);
  ctx.fillStyle = skin.cardBg;
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Upper Card Header
  ctx.fillStyle = skin.accent;
  ctx.fillRect(stageX + 30, zoneY + 30, 12, 12);
  ctx.font = `700 21px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  ctx.fillText(
    zh ? `全量海拔带分布 · ${bandTotal} 条轨迹` : `ALTITUDE BANDS · ${bandTotal} TRACKS`,
    stageX + 52,
    zoneY + 43,
  );
  ctx.font = `600 14px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkMute;
  ctx.textAlign = 'right';
  ctx.fillText(zh ? '按单趟最高海拔统计' : 'BY PEAK ALTITUDE', stageX + stageW - 30, zoneY + 42);
  ctx.textAlign = 'left';

  // Slim 4-zone segmented horizontal bar
  const segX = stageX + 30;
  const segY = zoneY + 66;
  const segW = stageW - 60;
  const segH = 34;

  ctx.save();
  drawRoundedRect(ctx, segX, segY, segW, segH, 10);
  ctx.fillStyle = skin.cardBgStrong;
  ctx.fill();
  ctx.clip();

  if (bandTotal > 0) {
    const activeIndices = bandCounts
      .map((c, i) => (c > 0 ? i : -1))
      .filter((i) => i >= 0);
    const segGap = activeIndices.length > 1 ? 3 : 0;
    const usableW = segW - segGap * (activeIndices.length - 1);
    let curX = segX;
    activeIndices.forEach((bIdx, pos) => {
      const frac = bandCounts[bIdx] / bandTotal;
      const w = pos === activeIndices.length - 1 ? (segX + segW - curX) : Math.max(8, Math.round(usableW * frac));
      ctx.fillStyle = bandPalette[bIdx];
      ctx.fillRect(curX, segY, w, segH);

      if (w >= 54) {
        ctx.font = `800 15px ${FONT_MONO}`;
        ctx.fillStyle = bandInk;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${bandPcts[bIdx]}%`, curX + w / 2, segY + segH / 2 + 1);
      }
      curX += w + segGap;
    });
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
  }
  ctx.restore();

  // 4-column inline legend & counts below the bar
  const legColW = (stageW - 60) / 4;
  for (let i = 0; i < 4; i++) {
    const lx = segX + legColW * i;
    drawRoundedRect(ctx, lx, zoneY + 121, 16, 7, 3.5);
    ctx.fillStyle = bandPalette[i];
    ctx.fill();

    ctx.font = `600 15px ${FONT_SANS}`;
    ctx.fillStyle = skin.inkSoft;
    ctx.fillText(truncateText(ctx, bandLabels[i], legColW - 30), lx + 22, zoneY + 129);

    ctx.font = `700 22px ${FONT_SANS}`;
    ctx.fillStyle = bandCounts[i] > 0 ? bandPalette[i] : skin.inkMute;
    const statTxt = zh
      ? `${bandCounts[i]} 条 (${bandPcts[i]}%)`
      : `${bandCounts[i]} (${bandPcts[i]}%)`;
    ctx.fillText(statTxt, lx, zoneY + 165);
  }
  ctx.restore();

  // -------------------------------------------------------------------------
  // Main Stage: Horizontal Elevation Span Ruler (TOP 8, zero distortion)
  // -------------------------------------------------------------------------
  const stageY = 598;
  const stageH = 946;

  ctx.save();
  drawRoundedRect(ctx, stageX, stageY, stageW, stageH, 26);
  ctx.fillStyle = skin.cardBg;
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Pick top 8 by maxEle (and always include biggest ascent if not already present)
  const maxRows = 8;
  const sortedByEle = (ds.topElevationTracks || []).slice();
  const picked = sortedByEle.slice(0, maxRows);
  const bigTr = ds.biggestAscentTrack;
  if (bigTr && bigTr.maxEle && picked.length === maxRows && !picked.some((p) => p.id === bigTr.id)) {
    picked[maxRows - 1] = bigTr;
  }
  picked.sort((a, b) => (b.maxEle || 0) - (a.maxEle || 0));

  // Stage Header
  const topLabelN = picked.length > 0 ? picked.length : maxRows;
  ctx.fillStyle = skin.accent;
  ctx.fillRect(stageX + 30, stageY + 31, 12, 12);
  ctx.font = `700 22px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  ctx.fillText(
    zh ? `年度高程区间 · TOP ${topLabelN}` : `ELEVATION RANGE · TOP ${topLabelN}`,
    stageX + 52,
    stageY + 44,
  );

  const highestEle = picked.length ? Math.max(0, ...picked.map((p) => p.maxEle || 0)) : 2000;
  const eleDispFactor = isImperial() ? FEET_PER_METER : 1;
  const highestDisp = highestEle * eleDispFactor;
  const stepDisp = isImperial()
    ? (highestDisp > 12000 ? 5000 : (highestDisp > 6000 ? 2000 : 1000))
    : (highestDisp > 2400 ? 1000 : 500);
  const maxAxisDispEle = Math.max(stepDisp * 2, Math.ceil((highestDisp * 1.08) / stepDisp) * stepDisp);
  const stepEle = stepDisp / eleDispFactor;
  const maxAxisEle = maxAxisDispEle / eleDispFactor;

  ctx.font = `600 14px ${FONT_MONO}`;
  ctx.fillStyle = skin.inkMute;
  ctx.textAlign = 'right';
  ctx.fillText(`0 – ${fmtEle(maxAxisEle, true)}`, stageX + stageW - 30, stageY + 43);
  ctx.textAlign = 'left';

  // Horizontal scale column layout
  const labelLeft = stageX + 30;
  const scaleLeft = stageX + 278;
  const ascentColW = 114;
  const scaleRight = stageX + stageW - 30 - ascentColW - 18;
  const scaleW = Math.max(200, scaleRight - scaleLeft);
  const xForEle = (ele) => scaleLeft + (Math.max(0, Math.min(maxAxisEle, ele)) / maxAxisEle) * scaleW;

  const axisTop = stageY + 98;
  const gridBot = stageY + stageH - 46;

  // Alternating subtle vertical altitude zone bands
  for (let e = 0, idx = 0; e < maxAxisEle; e += stepEle, idx++) {
    const x1 = xForEle(e);
    const x2 = xForEle(Math.min(maxAxisEle, e + stepEle));
    if (idx % 2 === 1) {
      ctx.fillStyle = isDark ? 'rgba(255, 255, 255, 0.022)' : 'rgba(34, 74, 110, 0.032)';
      ctx.fillRect(x1, axisTop, x2 - x1, gridBot - axisTop);
    }
  }

  // Top horizontal ruler axis line + vertical dashed gridlines
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(scaleLeft, axisTop);
  ctx.lineTo(scaleRight, axisTop);
  ctx.stroke();

  for (let e = 0; e <= maxAxisEle; e += stepEle) {
    const gx = xForEle(e);
    ctx.save();
    ctx.strokeStyle = e === 0 ? skin.cardBorder : (isNavy ? 'rgba(106, 142, 194, 0.16)' : (isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(25, 29, 36, 0.08)'));
    ctx.lineWidth = 1;
    if (e > 0) ctx.setLineDash([4, 5]);
    ctx.beginPath();
    ctx.moveTo(gx, axisTop);
    ctx.lineTo(gx, gridBot);
    ctx.stroke();
    ctx.restore();

    // Tick mark & label above ruler
    ctx.strokeStyle = skin.inkMute;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(gx, axisTop - 6);
    ctx.lineTo(gx, axisTop);
    ctx.stroke();

    ctx.font = `600 14px ${FONT_MONO}`;
    ctx.fillStyle = skin.inkMute;
    ctx.textAlign = e === 0 ? 'left' : 'center';
    ctx.fillText(fmtEle(e, true), gx, axisTop - 13);
  }
  ctx.textAlign = 'left';

  // Render each route as a crisp horizontal dumbbell range bar
  if (picked.length > 0) {
    const rowsTop = axisTop + 10;
    const rowsH = gridBot - rowsTop - 6;
    const rowStep = rowsH / Math.max(picked.length, 6);
    const highestId = ds.highestPeakTrack?.id;
    const biggestId = ds.biggestAscentTrack?.id;
    const pinBorder = isNavy ? '#0F2042' : (isDark ? '#0c1522' : '#f4f8fb');

    picked.forEach((tr, idx) => {
      const cy = rowsTop + rowStep * idx + rowStep * 0.5;
      const isHighest = tr.id === highestId || idx === 0;
      const isBiggest = tr.id === biggestId && !isHighest;

      // Row divider
      if (idx > 0) {
        ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.055)' : 'rgba(25, 29, 36, 0.06)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(labelLeft, rowsTop + rowStep * idx);
        ctx.lineTo(stageX + stageW - 30, rowsTop + rowStep * idx);
        ctx.stroke();
      }

      // Left column: Index + route name + date/distance
      ctx.font = `700 15px ${FONT_MONO}`;
      ctx.fillStyle = isHighest ? skin.gold : (isBiggest ? (isNavy ? skin.danger : skin.accent) : skin.inkMute);
      ctx.fillText(String(idx + 1).padStart(2, '0'), labelLeft, cy - 6);

      ctx.font = `700 20px ${FONT_SANS}`;
      ctx.fillStyle = skin.ink;
      ctx.fillText(truncateText(ctx, trackTitle(tr, zh), 204), labelLeft + 30, cy - 5);

      ctx.font = `500 14px ${FONT_SANS}`;
      ctx.fillStyle = skin.inkMute;
      const metaStr = [fmtDateShort(tr.startTime, zh), fmtDist(tr.distanceMeters)].filter(Boolean).join(' · ');
      ctx.fillText(truncateText(ctx, metaStr, 204), labelLeft + 30, cy + 18);

      // Middle dumbbell bar: true minEle -> maxEle
      const maxE = Math.max(0, tr.maxEle || 0);
      const minE = Number.isFinite(tr.minEle)
        ? Math.max(0, Math.min(maxE, tr.minEle))
        : Math.max(0, maxE - (tr.ascent || 0));
      const x1 = xForEle(minE);
      const x2 = Math.max(x1 + 10, xForEle(maxE));
      const barColor = isHighest ? skin.gold : (isBiggest ? (isNavy ? skin.danger : skin.accent) : skin.accentAlt);

      // Faint full-width guide track behind the dumbbell
      ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(25, 29, 36, 0.07)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(scaleLeft, cy);
      ctx.lineTo(scaleRight, cy);
      ctx.stroke();

      // Active elevation span bar
      const spanH = 11;
      drawRoundedRect(ctx, x1, cy - spanH / 2, x2 - x1, spanH, spanH / 2);
      if (isNavy) {
        const gSpan = ctx.createLinearGradient(x1, cy, x2, cy);
        if (isHighest) {
          gSpan.addColorStop(0, '#F5A623');
          gSpan.addColorStop(1, '#FB5B7A');
        } else if (isBiggest) {
          gSpan.addColorStop(0, '#DFA06E');
          gSpan.addColorStop(1, '#FB5B7A');
        } else {
          gSpan.addColorStop(0, '#7B96BF');
          gSpan.addColorStop(1, '#DFA06E');
        }
        ctx.fillStyle = gSpan;
      } else {
        ctx.fillStyle = barColor;
      }
      ctx.fill();

      // Endpoints (min circle + max circle)
      ctx.fillStyle = isNavy ? (isHighest ? '#F5A623' : (isBiggest ? '#DFA06E' : '#7B96BF')) : barColor;
      ctx.strokeStyle = pinBorder;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x1, cy, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isNavy ? ((isHighest || isBiggest) ? '#FB5B7A' : '#DFA06E') : barColor;
      ctx.beginPath();
      ctx.arc(x2, cy, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Min & Max elevation labels cleanly positioned without overlap
      ctx.font = `600 14px ${FONT_MONO}`;
      ctx.fillStyle = skin.inkSoft;
      const minTxt = fmtEle(minE, true);
      const maxTxt = fmtEle(maxE, true);
      const minW = ctx.measureText(minTxt).width;
      const maxW = ctx.measureText(maxTxt).width;

      if (x1 - scaleLeft >= minW + 14) {
        ctx.textAlign = 'right';
        ctx.fillText(minTxt, x1 - 12, cy + 5);
      } else {
        ctx.textAlign = 'left';
        ctx.fillText(minTxt, x1 - 2, cy - 14);
      }

      ctx.font = `700 15px ${FONT_MONO}`;
      ctx.fillStyle = isHighest ? skin.gold : skin.ink;
      if (scaleRight - x2 >= maxW + 14) {
        ctx.textAlign = 'left';
        ctx.fillText(maxTxt, x2 + 12, cy + 5);
      } else {
        ctx.textAlign = 'right';
        ctx.fillText(maxTxt, x2 + 2, cy - 14);
      }

      // Right column: Ascent pill badge
      const pillX = scaleRight + 18;
      const pillY = cy - 16;
      const pillW = ascentColW;
      const pillH = 32;
      drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 16);
      if (isHighest || isBiggest) {
        ctx.fillStyle = barColor;
        ctx.fill();
        ctx.fillStyle = isDark ? '#081018' : '#ffffff';
      } else {
        ctx.fillStyle = skin.cardBgStrong;
        ctx.fill();
        ctx.strokeStyle = skin.cardBorder;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = skin.ink;
      }
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `700 15px ${FONT_MONO}`;
      ctx.fillText(`+${fmtEle(tr.ascent || 0, true)}`, pillX + pillW / 2, cy + 1);
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left';
    });
  } else {
    ctx.save();
    ctx.font = `600 22px ${FONT_SANS}`;
    ctx.fillStyle = skin.inkMute;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(zh ? '暂无高程数据' : 'NO ELEVATION DATA', stageX + stageW / 2, (axisTop + gridBot) / 2);
    ctx.restore();
  }

  // Subtle footer note + highlight badge legend inside stage
  ctx.font = `500 14px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkMute;
  ctx.fillText(
    zh ? '条段对应真实最低至最高海拔，右侧为累计爬升' : 'Bars show true min–max altitude; right pills show ascent',
    labelLeft,
    stageY + stageH - 18,
  );
  const legRight = stageX + stageW - 28;
  const legY = stageY + stageH - 18;
  const ascLegTxt = zh ? '最大爬升' : 'Max Ascent';
  const highLegTxt = zh ? '最高海拔' : 'Highest Peak';
  ctx.font = `600 13px ${FONT_SANS}`;
  let elx = legRight;
  const ascW = ctx.measureText(ascLegTxt).width;
  elx -= ascW;
  ctx.fillStyle = skin.inkMute;
  ctx.fillText(ascLegTxt, elx, legY);
  elx -= 15;
  drawRoundedRect(ctx, elx, legY - 10, 10, 10, 3);
  ctx.fillStyle = skin.accent;
  ctx.fill();
  elx -= 16;
  const highW = ctx.measureText(highLegTxt).width;
  elx -= highW;
  ctx.fillStyle = skin.inkMute;
  ctx.fillText(highLegTxt, elx, legY);
  elx -= 15;
  drawRoundedRect(ctx, elx, legY - 10, 10, 10, 3);
  ctx.fillStyle = skin.gold;
  ctx.fill();
  ctx.restore();

  // -------------------------------------------------------------------------
  // Bottom 4-Column Telemetry Bar
  // -------------------------------------------------------------------------
  const bY = 1564;
  const bH = 202;
  const highTr = ds.highestPeakTrack;
  const bigAscent = ds.biggestSingleDayAscent;
  const bigTr2 = bigAscent?.track || ds.biggestAscentTrack;
  const bigAscentVal = Number.isFinite(bigAscent?.ascent) ? bigAscent.ascent : (bigTr2?.ascent || 0);
  const avgAscent = ds.trackCount > 0 ? Math.round((ds.totalAscent || 0) / ds.trackCount) : 0;
  const totalKm = (ds.totalDistanceMeters || 0) / 1000;
  const avgClimbRate = totalKm > 0 ? Math.round((ds.totalAscent || 0) / totalKm) : 0;

  const telemetryCols = [
    {
      label: zh ? '最高海拔' : 'MAX ALTITUDE',
      color: skin.gold,
      value: highTr?.maxEle ? fmtEle(highTr.maxEle) : '--',
      sub: highTr ? trackTitle(highTr, zh) : '--',
    },
    {
      label: zh ? '单日最大爬升' : 'BIGGEST CLIMB',
      color: isNavy ? skin.danger : skin.accent,
      value: bigTr2 ? `+${fmtEle(bigAscentVal)}` : '--',
      sub: bigTr2 ? trackTitle(bigTr2, zh) : '--',
    },
    {
      label: zh ? '场均爬升' : 'AVG ASCENT',
      color: isNavy ? '#DFA06E' : skin.accentAlt,
      value: `+${fmtEle(avgAscent)}`,
      sub: zh ? `${ds.trackCount || 0} 条轨迹` : `${ds.trackCount || 0} tracks`,
    },
    {
      label: zh ? '平均爬升率' : 'CLIMB RATE',
      color: isNavy ? '#7B96BF' : skin.inkSoft,
      value: fmtClimbRate(avgClimbRate),
      sub: zh ? '全量统计' : 'All tracks',
    },
  ];

  ctx.save();
  drawRoundedRect(ctx, stageX, bY, stageW, bH, 24);
  ctx.fillStyle = skin.cardBg;
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const colW = stageW / 4;
  telemetryCols.forEach((col, i) => {
    const cx = stageX + colW * i;
    if (i > 0) {
      ctx.strokeStyle = skin.cardBorder;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx, bY + 30);
      ctx.lineTo(cx, bY + bH - 30);
      ctx.stroke();
    }

    ctx.font = `700 18px ${FONT_SANS}`;
    ctx.fillStyle = col.color;
    ctx.fillText(col.label, cx + 24, bY + 52);

    ctx.font = `800 36px ${FONT_SANS}`;
    ctx.fillStyle = skin.ink;
    ctx.fillText(truncateText(ctx, col.value, colW - 40), cx + 24, bY + 114);

    ctx.font = `500 18px ${FONT_SANS}`;
    ctx.fillStyle = skin.inkMute;
    ctx.fillText(truncateText(ctx, col.sub, colW - 40), cx + 24, bY + 158);
  });
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Card 4: Rhythm — Dual-Metric 12-Month Bars + 52-Week Heatmap + 4-Col Seasons
// ---------------------------------------------------------------------------
function drawRhythmCard(ctx, skin, ds, { zh }) {
  drawTopoBackground(ctx, skin, 4);

  const monthNamesZh = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];
  const monthNamesEn = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

  let peakDistMonthIdx = -1;
  let peakDistMonthVal = 0;
  for (let m = 0; m < 12; m++) {
    const v = ds.monthlyDistKm?.[m] || 0;
    if (v > peakDistMonthVal) {
      peakDistMonthVal = v;
      peakDistMonthIdx = m;
    }
  }
  const isMonthFreqTie = (ds.peakMonthTieCount || 0) > 1 || (ds.peakMonthCount || 0) <= 1;
  const hasDistinctDistPeak = !isMonthFreqTie && ds.peakMonthIndex >= 0 && peakDistMonthIdx >= 0 && peakDistMonthIdx !== ds.peakMonthIndex;
  const activeMonthsCount = (ds.monthlyCounts || []).filter((c) => c > 0).length;

  ctx.save();
  ctx.font = `800 84px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  const heroTitle = ds.peakMonthIndex >= 0
    ? (isMonthFreqTie
      ? (zh ? `${monthNamesZh[peakDistMonthIdx >= 0 ? peakDistMonthIdx : ds.peakMonthIndex]} · 里程巅峰` : `${monthNamesEn[peakDistMonthIdx >= 0 ? peakDistMonthIdx : ds.peakMonthIndex]} · DISTANCE PEAK`)
      : (hasDistinctDistPeak
        ? (zh ? `${monthNamesZh[ds.peakMonthIndex]} · 出行最频繁` : `${monthNamesEn[ds.peakMonthIndex]} · MOST ACTIVE`)
        : (zh ? `${monthNamesZh[ds.peakMonthIndex]} · 出行峰值` : `${monthNamesEn[ds.peakMonthIndex]} · PEAK MONTH`)))
    : (zh ? '四季出行节律' : 'SEASONAL RHYTHM');
  ctx.fillText(heroTitle, 56, 240);

  ctx.font = `600 27px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  const peakShare = ds.trackCount > 0 ? Math.round((ds.peakMonthCount / ds.trackCount) * 100) : 0;
  const sub = ds.peakMonthIndex >= 0
    ? (isMonthFreqTie
      ? (zh
        ? `当月累计 ${fmtKm(peakDistMonthVal)} · 全年 ${activeMonthsCount} 个活跃月各出行 ${ds.peakMonthCount} 次`
        : `${fmtKm(peakDistMonthVal)} this month · ${activeMonthsCount} active months (${ds.peakMonthCount} trip each)`)
      : (hasDistinctDistPeak
        ? (zh
          ? `当月 ${ds.peakMonthCount} 次出行（占全年 ${peakShare}%）· ${monthNamesZh[peakDistMonthIdx]} 里程峰值 ${fmtKmRound(peakDistMonthVal)}`
          : `${ds.peakMonthCount} trips (${peakShare}%) · ${monthNamesEn[peakDistMonthIdx]} distance peak ${fmtKmRound(peakDistMonthVal)}`)
        : (zh
          ? `当月 ${ds.peakMonthCount} 次出行 · 累计 ${fmtKm(ds.monthlyDistKm[ds.peakMonthIndex])} · 占全年 ${peakShare}%`
          : `${ds.peakMonthCount} trips · ${fmtKm(ds.monthlyDistKm[ds.peakMonthIndex])} · ${peakShare}% of annual total`)))
    : (zh ? `全年累计移动时长 ${fmtHours(ds.totalMovingSeconds, true)}` : `${fmtHours(ds.totalMovingSeconds, false)} total moving time`);
  ctx.fillText(sub, 56, 304);
  ctx.restore();

  // 1. Upper Card: 12-Month Stacked Per-Trip KM Bar Chart (4-tier cover palette)
  const cX = 56;
  const cY = 356;
  const cW = FULL_W - 112;
  const cH = 576;
  const isDark = Boolean(skin.isDark);
  const isNavy = skin.id === 'navy';

  // Exact same 4-tier distance palette & thresholds as Cover Card
  const [mL0, mL1, mL2, mL3] = tierLabels();
  const distTiers = isNavy
    ? [
      { label: mL0, color: '#7B96BF' },
      { label: mL1, color: '#DFA06E' },
      { label: mL2, color: '#F5A623' },
      { label: mL3, color: '#FB5B7A' },
    ]
    : isDark
      ? [
        { label: mL0, color: '#6495c2' },
        { label: mL1, color: '#38d39f' },
        { label: mL2, color: '#fbbf24' },
        { label: mL3, color: '#fb7185' },
      ]
      : [
        { label: mL0, color: '#5b7a96' },
        { label: mL1, color: '#0e7c66' },
        { label: mL2, color: '#0f5fa8' },
        { label: mL3, color: '#e84a27' },
      ];
  const colorForDistKm = (km) => {
    if (km >= 26) return distTiers[3].color;
    if (km >= 18) return distTiers[2].color;
    if (km >= 10) return distTiers[1].color;
    return distTiers[0].color;
  };

  ctx.save();
  drawRoundedRect(ctx, cX, cY, cW, cH, 26);
  ctx.fillStyle = skin.cardBg;
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = skin.accent;
  ctx.fillRect(cX + 28, cY + 30, 11, 11);
  ctx.font = `700 20px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  ctx.fillText(zh ? '12 个月出行里程与频次' : 'MONTHLY DISTANCE & TRIPS', cX + 48, cY + 43);

  // Compact 4-tier distance legend top-right (matching Cover Card)
  ctx.save();
  ctx.font = `600 13px ${FONT_MONO}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  let tierLx = cX + cW - 28;
  for (let i = distTiers.length - 1; i >= 0; i--) {
    const t = distTiers[i];
    const tw = ctx.measureText(t.label).width;
    tierLx -= tw;
    ctx.fillStyle = skin.inkSoft;
    ctx.fillText(t.label, tierLx, cY + 36);
    tierLx -= 12;
    ctx.fillStyle = t.color;
    ctx.beginPath();
    ctx.arc(tierLx, cY + 36, 4.5, 0, Math.PI * 2);
    ctx.fill();
    tierLx -= 18;
  }
  ctx.restore();

  // Group individual tracks by month (chronological bottom-to-top)
  const monthlyTracks = Array.from({ length: 12 }, () => []);
  const orderedTracks = ds.chronologicalTracks?.length ? ds.chronologicalTracks : (ds.tracks || []);
  for (const tr of orderedTracks) {
    if (tr.month !== null && tr.month >= 0 && tr.month < 12) {
      monthlyTracks[tr.month].push(tr);
    }
  }

  const kmToDisplay = (km) => (isImperial() ? (km * 1000) / METERS_PER_MILE : km);
  const monthlyDistDisp = ds.monthlyDistKm.map((km) => kmToDisplay(km || 0));
  const maxMonthDisp = Math.max(10, ...monthlyDistDisp);
  const distStep = maxMonthDisp > 160 ? 50 : (maxMonthDisp > 90 ? 30 : (maxMonthDisp > 45 ? 20 : 10));
  const maxAxisDisp = Math.max(distStep * 2, Math.ceil((maxMonthDisp * 1.06) / distStep) * distStep);
  const totalYearKm = ds.monthlyDistKm.reduce((s, v) => s + (v || 0), 0);
  const avgMonthlyKm = totalYearKm / 12;
  const avgMonthlyDisp = kmToDisplay(avgMonthlyKm);

  let peakKmMonthIdx = -1;
  let peakKmVal = 0;
  for (let m = 0; m < 12; m++) {
    if ((ds.monthlyDistKm[m] || 0) > peakKmVal) {
      peakKmVal = ds.monthlyDistKm[m] || 0;
      peakKmMonthIdx = m;
    }
  }

  const padL = 68;
  const padR = 28;
  const plotLeft = cX + padL;
  const plotRight = cX + cW - padR;
  const plotTop = cY + 104;
  const baseY = cY + cH - 102;
  const maxBarH = baseY - plotTop - 42;
  const colW = (plotRight - plotLeft) / 12;
  const barW = Math.min(46, colW - 18);

  // Subtle seasonal vertical background bands (Winter / Spring / Summer / Autumn)
  const bandDefs = [
    { startM: 2, span: 3, label: zh ? '春' : 'SPR', fill: isDark ? 'rgba(56, 211, 159, 0.045)' : 'rgba(14, 124, 102, 0.055)' },
    { startM: 5, span: 3, label: zh ? '夏' : 'SUM', fill: isDark ? 'rgba(56, 189, 248, 0.045)' : 'rgba(15, 95, 168, 0.055)' },
    { startM: 8, span: 3, label: zh ? '秋' : 'AUT', fill: isDark ? 'rgba(245, 166, 35, 0.05)' : 'rgba(232, 74, 39, 0.045)' },
    { startM: 11, span: 1, label: zh ? '冬' : 'WIN', fill: isDark ? 'rgba(148, 163, 184, 0.045)' : 'rgba(91, 122, 150, 0.055)' },
    { startM: 0, span: 2, label: zh ? '冬' : 'WIN', fill: isDark ? 'rgba(148, 163, 184, 0.045)' : 'rgba(91, 122, 150, 0.055)' },
  ];
  for (const b of bandDefs) {
    const bx1 = plotLeft + b.startM * colW + 2;
    const bw = b.span * colW - 4;
    drawRoundedRect(ctx, bx1, plotTop - 24, bw, baseY - plotTop + 24, 10);
    ctx.fillStyle = b.fill;
    ctx.fill();
    ctx.font = `600 13px ${FONT_SANS}`;
    ctx.fillStyle = skin.inkMute;
    ctx.textAlign = 'center';
    ctx.fillText(b.label, bx1 + bw / 2, plotTop - 6);
  }

  // Horizontal dashed gridlines (active display unit)
  for (let v = distStep; v <= maxAxisDisp; v += distStep) {
    const gy = baseY - (v / maxAxisDisp) * maxBarH;
    ctx.save();
    ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.07)' : 'rgba(25, 29, 36, 0.07)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 5]);
    ctx.beginPath();
    ctx.moveTo(plotLeft, gy);
    ctx.lineTo(plotRight, gy);
    ctx.stroke();
    ctx.restore();

    ctx.font = `600 13px ${FONT_MONO}`;
    ctx.fillStyle = skin.inkMute;
    ctx.textAlign = 'right';
    ctx.fillText(String(v), plotLeft - 10, gy + 4);
  }
  ctx.font = `600 13px ${FONT_MONO}`;
  ctx.fillStyle = skin.inkMute;
  ctx.textAlign = 'right';
  ctx.fillText('0', plotLeft - 10, baseY + 4);

  // Baseline
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(plotLeft, baseY);
  ctx.lineTo(plotRight, baseY);
  ctx.stroke();

  // Monthly average distance dashed reference line
  if (avgMonthlyKm > 2) {
    const avgY = baseY - (avgMonthlyDisp / maxAxisDisp) * maxBarH;
    ctx.save();
    ctx.strokeStyle = skin.accent;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(plotLeft, avgY);
    ctx.lineTo(plotRight, avgY);
    ctx.stroke();
    ctx.restore();

    ctx.font = `600 12px ${FONT_MONO}`;
    ctx.fillStyle = skin.accent;
    ctx.textAlign = 'right';
    ctx.fillText(zh ? `月均 ${fmtKmRound(avgMonthlyKm)}` : `AVG ${fmtKmRound(avgMonthlyKm)}`, plotRight - 4, avgY - 7);
  }

  // Left row captions below baseline
  ctx.font = `600 12px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkMute;
  ctx.textAlign = 'right';
  ctx.fillText(zh ? '月份' : 'MO', plotLeft - 10, baseY + 32);
  ctx.fillText(zh ? '次' : 'TRIPS', plotLeft - 10, baseY + 60);

  // Stacked per-trip KM bars + km top label + month/count bottom rows
  const normalBarColor = isNavy ? '#7B96BF' : (isDark ? 'rgba(56, 211, 159, 0.68)' : '#0e7c66');
  for (let m = 0; m < 12; m++) {
    const cnt = ds.monthlyCounts[m] || 0;
    const mKm = ds.monthlyDistKm[m] || 0;
    const mTracks = monthlyTracks[m];
    const cx = plotLeft + m * colW + colW / 2;
    const bx = cx - barW / 2;
    const isPeakCount = m === ds.peakMonthIndex && cnt > 0;
    const isPeakKm = m === peakKmMonthIdx && mKm > 0;

    const mDisp = monthlyDistDisp[m] || 0;
    let topY = baseY - 6;
    if (mTracks.length > 0 && mTracks.length <= 30 && mKm > 0) {
      const targetH = Math.min(maxBarH, Math.max(16, (mDisp / maxAxisDisp) * maxBarH));
      const segGap = mTracks.length > 10 ? 1.5 : 3;
      const minSegH = mTracks.length > 12 ? 3 : 5;
      const totalGap = segGap * (mTracks.length - 1);
      const availH = Math.max(Math.min(maxBarH - totalGap, mTracks.length * minSegH), targetH - totalGap);
      const kms = mTracks.map((tr) => Math.max(0.2, (tr.distanceMeters || 0) / 1000));
      const sumKm = kms.reduce((a, b) => a + b, 0) || 1;

      // Allocate proportional heights with guaranteed minimum brick height
      const segHeights = kms.map((k) => (k / sumKm) * availH);
      let deficit = 0;
      let flexTotal = 0;
      for (let i = 0; i < segHeights.length; i++) {
        if (segHeights[i] < minSegH) {
          deficit += minSegH - segHeights[i];
          segHeights[i] = minSegH;
        } else {
          flexTotal += segHeights[i] - minSegH;
        }
      }
      if (deficit > 0 && flexTotal > 0) {
        const shrink = Math.min(1, deficit / flexTotal);
        for (let i = 0; i < segHeights.length; i++) {
          if (segHeights[i] > minSegH) {
            segHeights[i] -= (segHeights[i] - minSegH) * shrink;
          }
        }
      }

      let curY = baseY;
      for (let i = 0; i < mTracks.length; i++) {
        const sh = segHeights[i];
        curY -= sh;
        const r = Math.min(5, sh / 2);
        drawRoundedRect(ctx, bx, curY, barW, sh, r);
        ctx.fillStyle = colorForDistKm((mTracks[i].distanceMeters || 0) / 1000);
        ctx.fill();
        if (i < mTracks.length - 1) curY -= segGap;
      }
      topY = curY;
    } else if (cnt > 0) {
      const h = Math.max(14, (mDisp / maxAxisDisp) * maxBarH);
      topY = baseY - h;
      drawRoundedRect(ctx, bx, topY, barW, h, 6);
      ctx.fillStyle = normalBarColor;
      ctx.fill();
    } else {
      drawRoundedRect(ctx, bx, baseY - 5, barW, 5, 2.5);
      ctx.fillStyle = skin.cardBorder;
      ctx.fill();
    }

    ctx.textAlign = 'center';
    if (mKm > 0) {
      ctx.font = `700 ${isPeakKm ? 16 : 14}px ${FONT_MONO}`;
      ctx.fillStyle = isPeakKm ? skin.accent : skin.ink;
      ctx.fillText(fmtKmRound(mKm), cx, topY - 10);
    }

    ctx.font = `600 15px ${FONT_MONO}`;
    ctx.fillStyle = isPeakCount ? skin.accent : skin.inkSoft;
    ctx.fillText(zh ? `${m + 1}月` : monthNamesEn[m].slice(0, 1), cx, baseY + 32);

    ctx.font = `500 13px ${FONT_MONO}`;
    ctx.fillStyle = cnt > 0 ? (isPeakCount ? skin.accent : skin.inkMute) : skin.cardBorder;
    ctx.fillText(cnt > 0 ? (zh ? `${cnt}次` : String(cnt)) : '–', cx, baseY + 60);
  }
  ctx.textAlign = 'left';
  ctx.restore();

  // 2. Middle Card: 52-Week Activity Heatmap
  const hX = 56;
  const hY = 958;
  const hW = FULL_W - 112;
  const hH = 336;
  ctx.save();
  drawRoundedRect(ctx, hX, hY, hW, hH, 26);
  ctx.fillStyle = skin.cardBg;
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const heatYear = ds.activeYear === 'all'
    ? (ds.availableYears?.[0] || new Date().getFullYear())
    : Number(ds.activeYear);

  ctx.fillStyle = skin.accentAlt;
  ctx.fillRect(hX + 28, hY + 30, 11, 11);
  ctx.font = `700 20px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  const heatTitle = ds.activeYear === 'all'
    ? (zh ? `${heatYear} 年 52 周出行热力` : `${heatYear} 52-WEEK ACTIVITY`)
    : (zh ? '全年 52 周出行热力' : '52-WEEK ACTIVITY HEATMAP');
  ctx.fillText(heatTitle, hX + 48, hY + 43);

  // Legend top-right of heatmap card
  const singleColor = isNavy ? '#7B96BF' : (isDark ? '#34d399' : '#0e7c66');
  const multiColor = isNavy ? '#FB5B7A' : (isDark ? '#f59e0b' : skin.accent);
  const restColor = isNavy ? 'rgba(16, 32, 63, 0.92)' : (isDark ? 'rgba(255, 255, 255, 0.075)' : 'rgba(34, 74, 110, 0.095)');
  const hasMultiDays = ds.multiDayCount > 0;
  const legItems = [
    { color: singleColor, label: zh ? '单日徒步' : 'Day hike' },
    ...(hasMultiDays ? [{ color: multiColor, label: zh ? '多日行程' : 'Multi-day' }] : []),
    { color: restColor, label: zh ? '无出行' : 'Rest' },
  ];
  ctx.font = `600 13px ${FONT_SANS}`;
  let lx = hX + hW - 28;
  for (let i = legItems.length - 1; i >= 0; i--) {
    const it = legItems[i];
    const tw = ctx.measureText(it.label).width;
    lx -= tw;
    ctx.fillStyle = skin.inkMute;
    ctx.fillText(it.label, lx, hY + 41);
    lx -= 18;
    drawRoundedRect(ctx, lx, hY + 30, 12, 12, 3);
    ctx.fillStyle = it.color;
    ctx.fill();
    lx -= 16;
  }

  // Build dayKey -> 'single' | 'multi' map for heatYear, expanding all cross-day tracks & multi-day trips
  const expandDayKeys = (firstKey, lastKey, maxSpan = 14) => {
    if (!firstKey) return [];
    if (!lastKey || lastKey <= firstKey) return [firstKey];
    const p1 = firstKey.split('-').map(Number);
    const p2 = lastKey.split('-').map(Number);
    if (p1.length !== 3 || p2.length !== 3) return [firstKey, lastKey];
    const d1 = new Date(Date.UTC(p1[0], p1[1] - 1, p1[2]));
    const d2 = new Date(Date.UTC(p2[0], p2[1] - 1, p2[2]));
    const diffDays = Math.round((d2.getTime() - d1.getTime()) / 86400000);
    if (diffDays <= 0 || diffDays > maxSpan) return [firstKey, lastKey];
    const out = [];
    for (let i = 0; i <= diffDays; i++) {
      const cur = new Date(d1.getTime() + i * 86400000);
      out.push(`${cur.getUTCFullYear()}-${String(cur.getUTCMonth() + 1).padStart(2, '0')}-${String(cur.getUTCDate()).padStart(2, '0')}`);
    }
    return out;
  };

  /** @type {Map<string, 'single' | 'multi'>} */
  const dayStatus = new Map();
  const yearPrefix = `${heatYear}-`;
  const markDay = (dk, kind) => {
    if (!dk || !dk.startsWith(yearPrefix)) return;
    if (kind === 'multi' || !dayStatus.has(dk)) {
      dayStatus.set(dk, kind);
    }
  };

  const multiTrackSet = new Set();
  for (const trip of ds.trips || []) {
    if (!trip.isMultiDay) continue;
    let minKey = null;
    let maxKey = null;
    for (const tr of trip.tracks || []) {
      multiTrackSet.add(tr);
      const days = Array.isArray(tr.activeDays) && tr.activeDays.length
        ? tr.activeDays
        : (tr.dayKey ? [tr.dayKey] : []);
      for (const dk of days) {
        markDay(dk, 'multi');
        if (!minKey || dk < minKey) minKey = dk;
        if (!maxKey || dk > maxKey) maxKey = dk;
      }
      if (tr.endDayKey) {
        markDay(tr.endDayKey, 'multi');
        if (!maxKey || tr.endDayKey > maxKey) maxKey = tr.endDayKey;
      }
    }
    if (minKey && maxKey) {
      for (const dk of expandDayKeys(minKey, maxKey, 14)) {
        markDay(dk, 'multi');
      }
    }
  }

  for (const tr of ds.tracks || []) {
    const rawDays = Array.isArray(tr.activeDays) && tr.activeDays.length
      ? tr.activeDays
      : (tr.dayKey ? [tr.dayKey] : []);
    if (!rawDays.length) continue;
    const firstKey = rawDays[0];
    const lastKey = tr.endDayKey && tr.endDayKey > rawDays[rawDays.length - 1]
      ? tr.endDayKey
      : rawDays[rawDays.length - 1];
    const isMultiTrack = multiTrackSet.has(tr)
      || Boolean(tr.isMultiDay)
      || (tr.daySpan || 1) >= 2
      || rawDays.length >= 2
      || (Boolean(firstKey) && Boolean(lastKey) && lastKey > firstKey);
    const kind = isMultiTrack ? 'multi' : 'single';
    for (const dk of rawDays) markDay(dk, kind);
    if (isMultiTrack && firstKey && lastKey && lastKey > firstKey) {
      for (const dk of expandDayKeys(firstKey, lastKey, 14)) {
        markDay(dk, 'multi');
      }
    }
  }

  // Render 53 weeks x 7 days (Mon..Sun)
  const jan1 = new Date(heatYear, 0, 1);
  const dec31 = new Date(heatYear, 11, 31);
  const startDow = (jan1.getDay() + 6) % 7; // 0=Mon..6=Sun
  const totalDaysInYear = Math.round((dec31.getTime() - jan1.getTime()) / 86400000) + 1;
  const totalWeeks = Math.ceil((startDow + totalDaysInYear) / 7);

  const cellSize = 13;
  const cellGap = 3;
  const step = cellSize + cellGap;
  const gridW = totalWeeks * step - cellGap;
  const gridLeft = hX + 76 + Math.max(0, Math.floor((hW - 104 - gridW) / 2));
  const gridTop = hY + 110;

  // Weekday labels (Mon / Wed / Fri / Sun)
  const dowLabels = zh ? ['一', '', '三', '', '五', '', '日'] : ['M', '', 'W', '', 'F', '', 'S'];
  ctx.font = `600 13px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkMute;
  ctx.textAlign = 'right';
  for (let r = 0; r < 7; r++) {
    if (dowLabels[r]) {
      ctx.fillText(dowLabels[r], gridLeft - 14, gridTop + r * step + 11);
    }
  }

  // Month labels above corresponding start week
  let lastMonthLabeled = -1;
  ctx.textAlign = 'left';
  ctx.font = `600 13px ${FONT_MONO}`;
  for (let dayOff = 0; dayOff < totalDaysInYear; dayOff++) {
    const d = new Date(heatYear, 0, 1 + dayOff);
    const m = d.getMonth();
    const wk = Math.floor((startDow + dayOff) / 7);
    const dow = (startDow + dayOff) % 7;

    if (m !== lastMonthLabeled) {
      lastMonthLabeled = m;
      ctx.fillStyle = skin.inkMute;
      ctx.fillText(zh ? `${m + 1}月` : monthNamesEn[m].slice(0, 3), gridLeft + wk * step, gridTop - 16);
    }

    const dk = `${heatYear}-${String(m + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const st = dayStatus.get(dk);
    drawRoundedRect(ctx, gridLeft + wk * step, gridTop + dow * step, cellSize, cellSize, 3);
    ctx.fillStyle = st === 'multi' ? multiColor : (st === 'single' ? singleColor : restColor);
    ctx.fill();
    if (st && dayStatus.size <= 15) {
      ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.55)' : 'rgba(10, 32, 48, 0.35)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }

  // Subtle summary footer inside heatmap card
  const activeDaysCount = dayStatus.size;
  ctx.font = `500 14px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkMute;
  const singleLegendWord = isNavy ? '冰川蓝' : '绿色';
  const multiLegendWord = isNavy ? '珊瑚红' : (isDark ? '琥珀色' : '焰橙色');
  ctx.fillText(
    zh
      ? (hasMultiDays
        ? `共点亮 ${activeDaysCount} 个户外日 · ${singleLegendWord}为单日徒步，${multiLegendWord}为多日连穿`
        : `共点亮 ${activeDaysCount} 个户外日 · ${singleLegendWord}为单日徒步`)
      : `${activeDaysCount} active trail days highlighted across the calendar`,
    hX + 28,
    hY + hH - 22,
  );
  ctx.restore();

  // 3. Compact 4-Column Seasonal Breakdown Strip
  const seasonDist = [
    (ds.monthlyDistKm[2] || 0) + (ds.monthlyDistKm[3] || 0) + (ds.monthlyDistKm[4] || 0),
    (ds.monthlyDistKm[5] || 0) + (ds.monthlyDistKm[6] || 0) + (ds.monthlyDistKm[7] || 0),
    (ds.monthlyDistKm[8] || 0) + (ds.monthlyDistKm[9] || 0) + (ds.monthlyDistKm[10] || 0),
    (ds.monthlyDistKm[11] || 0) + (ds.monthlyDistKm[0] || 0) + (ds.monthlyDistKm[1] || 0),
  ];
  const seasons = [
    { name: zh ? '春' : 'SPRING', sub: zh ? '3–5月' : 'MAR–MAY', count: ds.seasonCounts[0], km: seasonDist[0] },
    { name: zh ? '夏' : 'SUMMER', sub: zh ? '6–8月' : 'JUN–AUG', count: ds.seasonCounts[1], km: seasonDist[1] },
    { name: zh ? '秋' : 'AUTUMN', sub: zh ? '9–11月' : 'SEP–NOV', count: ds.seasonCounts[2], km: seasonDist[2] },
    { name: zh ? '冬' : 'WINTER', sub: zh ? '12–2月' : 'DEC–FEB', count: ds.seasonCounts[3], km: seasonDist[3] },
  ];
  const maxSeasonCount = Math.max(1, ...seasons.map((s) => s.count));
  const totalSeasonCount = Math.max(1, seasons.reduce((a, b) => a + b.count, 0));

  const sY = 1320;
  const sGap = 16;
  const sW = (FULL_W - 112 - sGap * 3) / 4;
  const sH = 244;
  const barTrackBg = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(34, 74, 110, 0.11)';
  const seasonAccents = isNavy
    ? ['#68B9A6', '#5D9CEC', '#F5A623', '#8FAFD9']
    : (isDark
      ? ['#38d39f', '#38bdf8', '#fbbf24', '#94a3b8']
      : ['#0e7c66', '#0f5fa8', '#e84a27', '#5b7a96']);

  const topSeasonIdx = ds.peakSeasonIndex >= 0 ? ds.peakSeasonIndex : seasons.findIndex((s) => s.count === maxSeasonCount && s.count > 0);
  const seasonTieCount = seasons.filter((s) => s.count === maxSeasonCount && s.count > 0).length;
  const maxSeasonKm = Math.max(1, ...seasons.map((s) => s.km));
  seasons.forEach((s, i) => {
    const sx = 56 + i * (sW + sGap);
    const isTopSeason = i === topSeasonIdx && s.count > 0;
    const sharePct = Math.round((s.count / totalSeasonCount) * 100);

    ctx.save();
    drawRoundedRect(ctx, sx, sY, sW, sH, 22);
    ctx.fillStyle = skin.cardBg;
    ctx.fill();
    ctx.strokeStyle = isTopSeason ? skin.accent : skin.cardBorder;
    ctx.lineWidth = isTopSeason ? 1.8 : 1.4;
    ctx.stroke();

    drawRoundedRect(ctx, sx + 22, sY + 14, 36, 3.5, 2);
    ctx.fillStyle = seasonAccents[i];
    ctx.fill();

    ctx.font = `700 22px ${FONT_SANS}`;
    ctx.fillStyle = isTopSeason ? skin.accent : skin.inkSoft;
    ctx.fillText(s.name, sx + 22, sY + 46);

    ctx.font = `600 14px ${FONT_MONO}`;
    ctx.fillStyle = skin.inkMute;
    ctx.textAlign = 'right';
    ctx.fillText(`${sharePct}%`, sx + sW - 22, sY + 41);
    ctx.textAlign = 'left';

    ctx.font = `800 48px ${FONT_SANS}`;
    ctx.fillStyle = skin.ink;
    ctx.fillText(zh ? `${s.count} 次` : String(s.count), sx + 22, sY + 124);

    ctx.font = `600 16px ${FONT_MONO}`;
    ctx.fillStyle = skin.inkMute;
    ctx.fillText(`${fmtKm(s.km)} · ${s.sub}`, sx + 22, sY + 168);

    // Slim seasonal proportion bar
    const pbX = sx + 22;
    const pbY = sY + sH - 36;
    const pbW = sW - 44;
    const pbH = 10;
    drawRoundedRect(ctx, pbX, pbY, pbW, pbH, 5);
    ctx.fillStyle = barTrackBg;
    ctx.fill();
    if (s.count > 0) {
      const ratio = seasonTieCount > 1 ? (s.km / maxSeasonKm) : (s.count / maxSeasonCount);
      drawRoundedRect(ctx, pbX, pbY, Math.max(12, pbW * ratio), pbH, 5);
      ctx.fillStyle = isTopSeason ? skin.accent : normalBarColor;
      ctx.fill();
    }
    ctx.restore();
  });

  // 4. Bottom 3-column telemetry bar (aligned to x=56)
  const fX = 56;
  const fY = 1590;
  const fW = FULL_W - 112;
  const fH = 174;
  ctx.save();
  drawRoundedRect(ctx, fX, fY, fW, fH, 24);
  ctx.fillStyle = skin.cardBg;
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Left vertical accent pillar
  drawRoundedRect(ctx, fX + 24, fY + 34, 6, fH - 68, 3);
  ctx.fillStyle = skin.accent;
  ctx.fill();

  const col1W = Math.round(fW * 0.42);
  const col2W = Math.round(fW * 0.31);
  const col2X = fX + col1W;
  const col3X = col2X + col2W;

  // Column 1: Total Moving Time
  ctx.font = `700 19px ${FONT_SANS}`;
  ctx.fillStyle = skin.accent;
  ctx.fillText(zh ? '全年累计运动时长' : 'TOTAL MOVING TIME', fX + 48, fY + 56);

  ctx.font = `800 48px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  ctx.fillText(fmtHours(ds.totalMovingSeconds, zh), fX + 48, fY + 124);

  // Divider 1
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(col2X, fY + 32);
  ctx.lineTo(col2X, fY + fH - 32);
  ctx.stroke();

  // Column 2: Avg per track
  const avgDistPerTrack = ds.trackCount > 0 ? fmtDist(ds.totalDistanceMeters / ds.trackCount) : `0 ${distUnit()}`;
  const avgHrs = ds.trackCount > 0 ? ((ds.totalMovingSeconds || 0) / 3600 / ds.trackCount).toFixed(1) : '0';
  ctx.font = `700 18px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  ctx.fillText(zh ? '场均单趟' : 'AVG PER TRACK', col2X + 28, fY + 56);

  ctx.font = `800 36px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  ctx.fillText(avgDistPerTrack, col2X + 28, fY + 108);

  ctx.font = `500 17px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkMute;
  ctx.fillText(zh ? `约 ${avgHrs} 小时/趟` : `~${avgHrs} h / track`, col2X + 28, fY + 144);

  // Divider 2
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(col3X, fY + 32);
  ctx.lineTo(col3X, fY + fH - 32);
  ctx.stroke();

  // Column 3: Multi-day trips (or total trips fallback)
  const hasMulti = ds.multiDayCount > 0;
  const multiShare = ds.tripCount > 0 ? Math.round((ds.multiDayCount / ds.tripCount) * 100) : 0;
  ctx.font = `700 18px ${FONT_SANS}`;
  ctx.fillStyle = hasMulti ? (isNavy ? '#FB5B7A' : skin.accentAlt) : skin.inkSoft;
  ctx.fillText(hasMulti ? (zh ? '多日连穿' : 'MULTI-DAY') : (zh ? '进山次数' : 'TOTAL TRIPS'), col3X + 28, fY + 56);

  ctx.font = `800 36px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  ctx.fillText(
    hasMulti
      ? (zh ? `${ds.multiDayCount} 次` : String(ds.multiDayCount))
      : (zh ? `${ds.tripCount} 次` : String(ds.tripCount)),
    col3X + 28,
    fY + 108,
  );

  ctx.font = `500 17px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkMute;
  ctx.fillText(
    hasMulti
      ? (zh ? `占 ${ds.tripCount} 次行程 ${multiShare}%` : `${multiShare}% of ${ds.tripCount} trips`)
      : (zh ? `${ds.trackCount} 条轨迹` : `${ds.trackCount} tracks`),
    col3X + 28,
    fY + 144,
  );
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Card 5: Hardest Day — Swiss Cartographic Route + Smooth Slope Ridgeline + 6-Cell Telemetry
// ---------------------------------------------------------------------------
function resolveHardestStamp(tr, zh) {
  const asc = tr.ascent || 0;
  const km = (tr.distanceMeters || 0) / 1000;
  const itra = tr.itraKm || km + asc / 100;
  const isMultiDay = Boolean(tr.isMultiDay || (tr.daySpan || 1) > 1 || (tr.durationSeconds || 0) >= 24 * 3600);
  if (asc >= 2000) {
    if (isMultiDay) {
      const band = asc >= 4000 ? 4000 : (asc >= 3000 ? 3000 : 2000);
      const bandStr = fmtEle(band, true);
      return zh ? `S+ 级 · 多日 ${bandStr}+ 爬升` : `S+ TIER · MULTI-DAY ${bandStr.toUpperCase()}+`;
    }
    return zh ? `S+ 级 · 单日 ${fmtEle(2000, true)}+ 爬升` : `S+ TIER · ${fmtEle(2000, true).toUpperCase()}+ CLIMB`;
  }
  if (itra >= 40) return zh ? 'S 级 · ITRA 40+ 高强度行程' : 'S TIER · ITRA 40+ EFFORT';
  if ((tr.maxEle || 0) >= 4000) return zh ? `S 级 · ${fmtEle(4000, true)}+ 高海拔突破` : `S TIER · ${fmtEle(4000, true).toUpperCase()}+ ALPINE`;
  if (asc >= 1200 || km >= 22) return zh ? 'A+ 级 · 高强度拉练' : 'A+ TIER · HIGH OUTPUT';
  return zh ? '年度巅峰一役' : 'HARDEST DAY OF THE YEAR';
}

function gradeRidgelineColor(absGrade, isNight, isNavy = false) {
  const cLow = isNavy ? [123, 150, 191] : (isNight ? [52, 211, 153] : [14, 124, 102]);
  const cMid = isNavy ? [245, 166, 35] : (isNight ? [251, 191, 36] : [217, 119, 6]);
  const cHigh = isNavy ? [251, 91, 122] : (isNight ? [244, 63, 94] : [232, 74, 39]);
  const lerp = (a, b, t) => Math.round(a + (b - a) * t);
  if (absGrade <= 0.08) {
    return `rgb(${cLow[0]}, ${cLow[1]}, ${cLow[2]})`;
  }
  if (absGrade <= 0.16) {
    const t = (absGrade - 0.08) / 0.08;
    return `rgb(${lerp(cLow[0], cMid[0], t)}, ${lerp(cLow[1], cMid[1], t)}, ${lerp(cLow[2], cMid[2], t)})`;
  }
  if (absGrade <= 0.24) {
    const t = (absGrade - 0.16) / 0.08;
    return `rgb(${lerp(cMid[0], cHigh[0], t)}, ${lerp(cMid[1], cHigh[1], t)}, ${lerp(cMid[2], cHigh[2], t)})`;
  }
  return `rgb(${cHigh[0]}, ${cHigh[1]}, ${cHigh[2]})`;
}

function drawDiamondMarker(ctx, x, y, r, fill, stroke, lineWidth = 2.4) {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r, y);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - r, y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
  ctx.restore();
}

function chooseMilestoneStepKm(totalKm) {
  if (totalKm < 6) return 1;
  if (totalKm < 14) return 2;
  if (totalKm < 38) return 5;
  if (totalKm < 80) return 10;
  return 20;
}

const HARDEST_MAP_X = 56;
const HARDEST_MAP_Y = 352;
const HARDEST_MAP_W = FULL_W - 112;
const HARDEST_MAP_H = 468;

/** @type {Map<string, any>} */
const hardestDemCache = new Map();
/** @type {Map<string, Promise<boolean>>} */
const hardestDemInflight = new Map();

function computeHardestRouteViewport(tr, mapX, mapY, mapW, mapH) {
  const poly = tr?.polyline || [];
  if (poly.length < 2) return null;
  const unwrapped = unwrapLonPolyline(poly);
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  for (const p of unwrapped) {
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lon < minLon) minLon = p.lon;
    if (p.lon > maxLon) maxLon = p.lon;
  }
  const refLon = (minLon + maxLon) / 2;
  if (tr.peakPoint && Number.isFinite(tr.peakPoint.lat) && Number.isFinite(tr.peakPoint.lon)) {
    const pLon = unwrapLonNear(tr.peakPoint.lon, refLon);
    if (tr.peakPoint.lat < minLat) minLat = tr.peakPoint.lat;
    if (tr.peakPoint.lat > maxLat) maxLat = tr.peakPoint.lat;
    if (pLon < minLon) minLon = pLon;
    if (pLon > maxLon) maxLon = pLon;
  }
  if (!Number.isFinite(minLat) || !Number.isFinite(minLon)) return null;

  const midLat = (minLat + maxLat) / 2;
  const midLon = (minLon + maxLon) / 2;
  const cosLat = Math.max(0.2, Math.cos((midLat * Math.PI) / 180));
  const spanLonM = Math.max(20, (maxLon - minLon) * cosLat * 111320);
  const spanLatM = Math.max(20, (maxLat - minLat) * 111320);

  const boxX = mapX + 74;
  const boxY = mapY + 64;
  const boxW = mapW - 148;
  const boxH = mapH - 122;
  const pxPerMeter = Math.min(boxW / spanLonM, boxH / spanLatM);
  const drawW = spanLonM * pxPerMeter;
  const drawH = spanLatM * pxPerMeter;
  const offX = boxX + (boxW - drawW) / 2;
  const offY = boxY + (boxH - drawH) / 2;

  const toXY = (pt) => ({
    x: offX + ((unwrapLonNear(pt.lon, midLon) - minLon) * cosLat * 111320) * pxPerMeter,
    y: offY + drawH - ((pt.lat - minLat) * 111320) * pxPerMeter,
  });

  // Exact geographic bounding box corresponding to the full card interior (mapX..mapX+mapW, mapY..mapY+mapH)
  const mPerPx = 1 / pxPerMeter;
  const degPerMeterLat = 1 / 111320;
  const degPerMeterLon = 1 / (cosLat * 111320);
  const cardMinLon = minLon - (offX - mapX) * mPerPx * degPerMeterLon;
  const cardMaxLon = minLon + (mapX + mapW - offX) * mPerPx * degPerMeterLon;
  const cardMaxLat = minLat + (offY + drawH - mapY) * mPerPx * degPerMeterLat;
  const cardMinLat = minLat - (mapY + mapH - (offY + drawH)) * mPerPx * degPerMeterLat;

  const boundsKey = `${cardMinLat.toFixed(4)},${cardMaxLat.toFixed(4)},${cardMinLon.toFixed(4)},${cardMaxLon.toFixed(4)}`;

  return {
    minLat,
    maxLat,
    minLon,
    maxLon,
    midLat,
    midLon,
    cosLat,
    pxPerMeter,
    toXY,
    cardBounds: {
      minLat: cardMinLat,
      maxLat: cardMaxLat,
      minLon: cardMinLon,
      maxLon: cardMaxLon,
    },
    boundsKey,
  };
}

/**
 * Asynchronously fetches & caches real 30m AWS Terrarium DEM elevation grid
 * for Card 5's hardest track so Route Geometry renders authentic topographic contours + hillshade.
 * Resolves to true when new DEM data was loaded (caller should refresh Card 5), false otherwise.
 * @param {any} ds
 * @param {{ signal?: AbortSignal }} [options]
 */
export async function ensureHardestTrackDem(ds, { signal } = {}) {
  const tr = ds?.hardestTrack || ds?.tracks?.[0];
  if (!tr || signal?.aborted) return false;
  const vp = computeHardestRouteViewport(tr, HARDEST_MAP_X, HARDEST_MAP_Y, HARDEST_MAP_W, HARDEST_MAP_H);
  if (!vp) return false;
  if (hardestDemCache.has(vp.boundsKey)) return false;
  if (hardestDemInflight.has(vp.boundsKey)) {
    return hardestDemInflight.get(vp.boundsKey);
  }
  const task = sampleElevationGrid(vp.cardBounds, 128, 64, { maxTiles: 12, maxZoom: 12, signal })
    .then((grid) => {
      if (grid && !signal?.aborted) {
        setBoundedMap(hardestDemCache, vp.boundsKey, grid, MAX_HARDEST_DEM_CACHE);
        return true;
      }
      return false;
    })
    .catch(() => false)
    .finally(() => {
      hardestDemInflight.delete(vp.boundsKey);
    });
  hardestDemInflight.set(vp.boundsKey, task);
  return task;
}

function drawRealDemTerrain(ctx, dem, box, isNight, isNavy = false, boundsKey = '') {
  if (!dem || !dem.values || dem.cols < 2 || dem.rows < 2) return;
  const { cols, rows, values, minEle, maxEle, bounds } = dem;
  const spanE = maxEle - minEle;
  if (!Number.isFinite(spanE) || spanE < 2) return;

  const canCache = typeof document !== 'undefined' && Boolean(boundsKey);
  const renderKey = canCache
    ? `${boundsKey}|${Math.round(box.w)}x${Math.round(box.h)}|${isNavy ? 'navy' : (isNight ? 'night' : 'day')}|${isImperial() ? 'imp' : 'met'}`
    : '';
  if (canCache) {
    const cached = HARDEST_DEM_RENDER_CACHE.get(renderKey);
    if (cached) {
      ctx.drawImage(cached, box.x, box.y);
      return;
    }
  }

  let offCanvas = null;
  let targetCtx = ctx;
  let drawBox = box;
  if (canCache) {
    offCanvas = document.createElement('canvas');
    offCanvas.width = Math.max(1, Math.round(box.w));
    offCanvas.height = Math.max(1, Math.round(box.h));
    const octx = offCanvas.getContext('2d');
    if (octx) {
      targetCtx = octx;
      drawBox = { x: 0, y: 0, w: box.w, h: box.h };
    } else {
      releaseCanvas(offCanvas);
      offCanvas = null;
    }
  }

  const stride = cols + 1;
  const midLat = (bounds.minLat + bounds.maxLat) / 2;
  const cosLat = Math.max(0.2, Math.cos((midLat * Math.PI) / 180));
  const cellMeterX = Math.max(1, ((bounds.maxLon - bounds.minLon) * cosLat * 111320) / cols);
  const cellMeterY = Math.max(1, ((bounds.maxLat - bounds.minLat) * 111320) / rows);

  // 1. Subtle Northwest Hillshade (rendered to a tiny offscreen canvas, then smoothed onto card)
  if (typeof document !== 'undefined') {
    const shadeCanvas = document.createElement('canvas');
    shadeCanvas.width = cols;
    shadeCanvas.height = rows;
    const sCtx = shadeCanvas.getContext('2d');
    if (sCtx) {
      const img = sCtx.createImageData(cols, rows);
      const data = img.data;
      // NW light vector (azimuth 315 deg, altitude 45 deg)
      const lx = -0.5;
      const ly = -0.5;
      const lz = 0.7071;
      const zScale = 1.65;
      for (let r = 0; r < rows; r++) {
        const rPrev = Math.max(0, r - 1);
        const rNext = Math.min(rows, r + 1);
        for (let c = 0; c < cols; c++) {
          const cPrev = Math.max(0, c - 1);
          const cNext = Math.min(cols, c + 1);
          const dzdx = ((values[r * stride + cNext] - values[r * stride + cPrev]) / ((cNext - cPrev) * cellMeterX)) * zScale;
          const dzdy = ((values[rNext * stride + c] - values[rPrev * stride + c]) / ((rNext - rPrev) * cellMeterY)) * zScale;
          const invLen = 1 / Math.sqrt(dzdx * dzdx + dzdy * dzdy + 1);
          const nx = -dzdx * invLen;
          const ny = -dzdy * invLen;
          const nz = invLen;
          const dot = nx * lx + ny * ly + nz * lz;
          // Center around flat terrain (~0.707) -> signed relief [-1, 1]
          const relief = Math.max(-1, Math.min(1, (dot - 0.7071) * 2.4));
          const pIdx = (r * cols + c) * 4;
          if (isNight) {
            if (relief >= 0) {
              data[pIdx] = isNavy ? 91 : 148;
              data[pIdx + 1] = isNavy ? 127 : 185;
              data[pIdx + 2] = isNavy ? 179 : 225;
              data[pIdx + 3] = Math.round(relief * (isNavy ? 36 : 30));
            } else {
              data[pIdx] = isNavy ? 6 : 2;
              data[pIdx + 1] = isNavy ? 14 : 6;
              data[pIdx + 2] = isNavy ? 34 : 16;
              data[pIdx + 3] = Math.round(-relief * (isNavy ? 54 : 48));
            }
          } else if (relief >= 0) {
            data[pIdx] = 252;
            data[pIdx + 1] = 254;
            data[pIdx + 2] = 255;
            data[pIdx + 3] = Math.round(relief * 38);
          } else {
            data[pIdx] = 46;
            data[pIdx + 1] = 78;
            data[pIdx + 2] = 108;
            data[pIdx + 3] = Math.round(-relief * 34);
          }
        }
      }
      sCtx.putImageData(img, 0, 0);
      targetCtx.save();
      targetCtx.imageSmoothingEnabled = true;
      targetCtx.drawImage(shadeCanvas, drawBox.x, drawBox.y, drawBox.w, drawBox.h);
      targetCtx.restore();
    }
    releaseCanvas(shadeCanvas);
  }

  // 2. True Iso-Elevation Contour Lines (standard SwissTopo intervals + bold index contours)
  const intervalOptions = [10, 20, 25, 50, 100, 200, 250];
  let intervalM = 50;
  for (const iv of intervalOptions) {
    const count = spanE / iv;
    if (count >= 7 && count <= 22) {
      intervalM = iv;
      break;
    }
    if (count > 22) intervalM = iv;
  }
  const indexMultiple = intervalM === 25 ? 4 : (intervalM === 50 ? 4 : 5);
  const indexStepM = intervalM * indexMultiple;

  const firstLv = Math.ceil(minEle / intervalM) * intervalM;
  const cellW = drawBox.w / cols;
  const cellH = drawBox.h / rows;
  const interp = (a, b, va, vb, lv) => {
    const d = vb - va;
    if (Math.abs(d) < 1e-6) return (a + b) * 0.5;
    return a + ((lv - va) / d) * (b - a);
  };

  /** @type {{ x: number, y: number, text: string }[]} */
  const indexLabels = [];

  targetCtx.save();
  for (let lv = firstLv; lv <= maxEle; lv += intervalM) {
    const isIndex = Math.abs(lv % indexStepM) < 1e-6;
    targetCtx.strokeStyle = isNavy
      ? (isIndex ? 'rgba(91, 127, 179, 0.30)' : 'rgba(91, 127, 179, 0.14)')
      : isNight
        ? (isIndex ? 'rgba(148, 163, 184, 0.24)' : 'rgba(148, 163, 184, 0.10)')
        : (isIndex ? 'rgba(46, 86, 122, 0.30)' : 'rgba(59, 103, 140, 0.15)');
    targetCtx.lineWidth = isIndex ? 1.2 : 0.72;
    targetCtx.beginPath();

    let labelPlacedForLv = false;
    for (let r = 0; r < rows; r++) {
      const y0 = drawBox.y + r * cellH;
      const y1 = y0 + cellH;
      const row0 = r * stride;
      const row1 = (r + 1) * stride;
      for (let c = 0; c < cols; c++) {
        const x0 = drawBox.x + c * cellW;
        const x1 = x0 + cellW;
        const v00 = values[row0 + c];
        const v10 = values[row0 + c + 1];
        const v11 = values[row1 + c + 1];
        const v01 = values[row1 + c];

        const pts = [];
        if ((v00 < lv) !== (v10 < lv)) pts.push([interp(x0, x1, v00, v10, lv), y0]);
        if ((v10 < lv) !== (v11 < lv)) pts.push([x1, interp(y0, y1, v10, v11, lv)]);
        if ((v01 < lv) !== (v11 < lv)) pts.push([interp(x0, x1, v01, v11, lv), y1]);
        if ((v00 < lv) !== (v01 < lv)) pts.push([x0, interp(y0, y1, v00, v01, lv)]);

        if (pts.length === 2) {
          targetCtx.moveTo(pts[0][0], pts[0][1]);
          targetCtx.lineTo(pts[1][0], pts[1][1]);
          if (isIndex && !labelPlacedForLv && r >= 8 && r <= rows - 8 && c >= 10 && c <= cols - 10) {
            const lx = (pts[0][0] + pts[1][0]) * 0.5;
            const ly = (pts[0][1] + pts[1][1]) * 0.5;
            const farEnough = indexLabels.every((lb) => Math.hypot(lb.x - lx, lb.y - ly) > 95);
            if (farEnough && indexLabels.length < 4) {
              const dispLv = Math.round(lv * (isImperial() ? FEET_PER_METER : 1));
              indexLabels.push({ x: lx, y: ly, text: String(dispLv) });
              labelPlacedForLv = true;
            }
          }
        } else if (pts.length === 4) {
          targetCtx.moveTo(pts[0][0], pts[0][1]);
          targetCtx.lineTo(pts[3][0], pts[3][1]);
          targetCtx.moveTo(pts[1][0], pts[1][1]);
          targetCtx.lineTo(pts[2][0], pts[2][1]);
        }
      }
    }
    targetCtx.stroke();
  }

  // Subtle index contour elevation numerals
  if (indexLabels.length > 0) {
    targetCtx.font = `600 12px ${FONT_MONO}`;
    targetCtx.textAlign = 'center';
    targetCtx.textBaseline = 'middle';
    const labelHalo = isNavy ? '#0B1730' : (isNight ? '#0f172a' : '#edf3f8');
    const labelInk = isNavy ? 'rgba(148, 170, 203, 0.62)' : (isNight ? 'rgba(148, 163, 184, 0.52)' : 'rgba(46, 82, 114, 0.62)');
    for (const lb of indexLabels) {
      targetCtx.strokeStyle = labelHalo;
      targetCtx.lineWidth = 4;
      targetCtx.strokeText(lb.text, lb.x, lb.y);
      targetCtx.fillStyle = labelInk;
      targetCtx.fillText(lb.text, lb.x, lb.y);
    }
    targetCtx.textAlign = 'left';
    targetCtx.textBaseline = 'alphabetic';
  }
  targetCtx.restore();

  if (offCanvas) {
    setBoundedMap(HARDEST_DEM_RENDER_CACHE, renderKey, offCanvas, MAX_HARDEST_DEM_RENDER_CACHE, releaseCanvas);
    ctx.drawImage(offCanvas, box.x, box.y);
  }
}

function drawSwissNorthArrow(ctx, x, y, inkCol, muteCol) {
  ctx.save();
  ctx.font = `700 14px ${FONT_MONO}`;
  ctx.fillStyle = muteCol;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('N', x, y - 22);

  // Left half filled, right half outline (classic SwissTopo compass arrow)
  ctx.beginPath();
  ctx.moveTo(x, y - 16);
  ctx.lineTo(x - 7, y + 6);
  ctx.lineTo(x, y + 1);
  ctx.closePath();
  ctx.fillStyle = inkCol;
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(x, y - 16);
  ctx.lineTo(x + 7, y + 6);
  ctx.lineTo(x, y + 1);
  ctx.closePath();
  ctx.strokeStyle = inkCol;
  ctx.lineWidth = 1.3;
  ctx.stroke();
  ctx.restore();
}

function drawHardestCard(ctx, skin, ds, { zh }) {
  drawTopoBackground(ctx, skin, 5);
  const tr = ds.hardestTrack || ds.tracks[0];
  if (!tr) {
    ctx.save();
    ctx.font = `600 26px ${FONT_SANS}`;
    ctx.fillStyle = skin.inkMute;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(zh ? '暂无轨迹数据' : 'NO TRACK DATA', FULL_W / 2, FULL_H / 2);
    ctx.restore();
    return;
  }

  const isNight = Boolean(skin.isDark);
  const isNavy = skin.id === 'navy';
  const padX = 56;
  const contentW = FULL_W - padX * 2;
  const title = trackTitle(tr, zh);
  const stamp = resolveHardestStamp(tr, zh);
  const totalKm = (tr.distanceMeters || 0) / 1000;
  const milestoneUnitMeters = isImperial() ? METERS_PER_MILE : 1000;
  const totalDistUnit = (tr.distanceMeters || 0) / milestoneUnitMeters;
  const milestoneStep = chooseMilestoneStepKm(totalDistUnit);
  const milestoneSuffix = isImperial() ? 'mi' : 'k';

  // Stamp Pill + Smart Peak Hero Title
  ctx.save();
  ctx.font = `800 22px ${FONT_SANS}`;
  const stW = ctx.measureText(stamp).width + 36;
  drawRoundedRect(ctx, padX, 144, stW, 42, 21);
  ctx.fillStyle = isNight ? 'rgba(244, 63, 94, 0.20)' : 'rgba(232, 74, 39, 0.13)';
  ctx.fill();
  ctx.strokeStyle = skin.danger;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = skin.danger;
  ctx.textBaseline = 'middle';
  ctx.fillText(stamp, padX + 18, 165);

  ctx.font = `800 70px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(truncateText(ctx, title, contentW), padX, 268);

  const metaParts = [];
  if (tr.startTime) metaParts.push(fmtDateShort(tr.startTime, zh));
  if (tr.region) metaParts.push(zh ? tr.region.zh : tr.region.en);
  if (tr.maxEle) metaParts.push(zh ? `最高海拔 ${fmtEle(tr.maxEle)}` : `Peak ${fmtEle(tr.maxEle)}`);
  ctx.font = `600 24px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  ctx.fillText(metaParts.join(' · '), padX, 314);
  ctx.restore();

  // Upper Visual Stage: Real DEM Topographic Contours + Hillshade + Slope-Colored Route + Milestones
  const mapX = HARDEST_MAP_X;
  const mapY = HARDEST_MAP_Y;
  const mapW = HARDEST_MAP_W;
  const mapH = HARDEST_MAP_H;
  const startCol = isNavy ? '#7B96BF' : (isNight ? '#34d399' : '#0e7c66');
  const endCol = isNavy ? '#FB5B7A' : (isNight ? '#fb7185' : '#e84a27');
  const ringCol = isNavy ? '#0B1730' : (isNight ? '#0f172a' : '#f7fafd');
  const solidStageBg = isNavy ? '#0B1730' : (isNight ? '#0f172a' : '#edf3f8');

  ctx.save();
  drawRoundedRect(ctx, mapX, mapY, mapW, mapH, 24);
  ctx.fillStyle = solidStageBg;
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Project polyline + peakPoint with shared viewport helper (aligns pixel-for-pixel with real DEM grid)
  const poly = tr.polyline || [];
  const vp = computeHardestRouteViewport(tr, mapX, mapY, mapW, mapH);
  if (poly.length >= 2 && vp) {
    const { midLat, midLon, pxPerMeter, toXY, boundsKey } = vp;

    const screenPts = poly.map((pt) => {
      const xy = toXY(pt);
      return {
        x: xy.x,
        y: xy.y,
        dist: Number.isFinite(pt.dist) ? pt.dist : 0,
        ele: Number.isFinite(pt.ele) ? pt.ele : null,
        grade: Number.isFinite(pt.grade) ? pt.grade : 0,
      };
    });
    const peakScreenPt = tr.peakPoint && Number.isFinite(tr.peakPoint.lat) && Number.isFinite(tr.peakPoint.lon)
      ? toXY(tr.peakPoint)
      : null;

    // Clipped cartographic background: real 30m Terrarium DEM terrain (or clean grid fallback) + crosshair
    ctx.save();
    drawRoundedRect(ctx, mapX, mapY, mapW, mapH, 24);
    ctx.clip();

    const realDem = hardestDemCache.get(boundsKey);
    if (realDem) {
      drawRealDemTerrain(ctx, realDem, { x: mapX, y: mapY, w: mapW, h: mapH }, isNight, isNavy, boundsKey);
    } else {
      // Clean restrained cartographic grid when offline / before DEM loads
      ctx.strokeStyle = isNight ? 'rgba(148, 163, 184, 0.08)' : 'rgba(30, 41, 59, 0.06)';
      ctx.lineWidth = 1;
      for (let gx = 1; gx < 6; gx++) {
        const xPos = mapX + (mapW / 6) * gx;
        ctx.beginPath();
        ctx.moveTo(xPos, mapY);
        ctx.lineTo(xPos, mapY + mapH);
        ctx.stroke();
      }
      for (let gy = 1; gy < 4; gy++) {
        const yPos = mapY + (mapH / 4) * gy;
        ctx.beginPath();
        ctx.moveTo(mapX, yPos);
        ctx.lineTo(mapX + mapW, yPos);
        ctx.stroke();
      }
    }

    // Subtle Swiss coordinate crosshair intersecting map center
    const centerX = mapX + mapW * 0.5;
    const centerY = mapY + mapH * 0.52;
    ctx.strokeStyle = isNight ? 'rgba(148, 163, 184, 0.11)' : 'rgba(30, 41, 59, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(mapX, centerY);
    ctx.lineTo(mapX + mapW, centerY);
    ctx.moveTo(centerX, mapY);
    ctx.lineTo(centerX, mapY + mapH);
    ctx.stroke();

    // Small edge ticks + lat/lon coordinate labels
    ctx.strokeStyle = skin.inkMute;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(mapX, centerY);
    ctx.lineTo(mapX + 10, centerY);
    ctx.moveTo(centerX, mapY + mapH - 10);
    ctx.lineTo(centerX, mapY + mapH);
    ctx.moveTo(centerX, mapY);
    ctx.lineTo(centerX, mapY + 8);
    ctx.stroke();

    ctx.font = `600 14px ${FONT_MONO}`;
    ctx.fillStyle = skin.inkMute;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    const latLabel = `${Math.abs(midLat).toFixed(2)}°${midLat >= 0 ? 'N' : 'S'}`;
    ctx.fillText(latLabel, mapX + 16, centerY);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const lonLabel = `${Math.abs(midLon).toFixed(2)}°${midLon >= 0 ? 'E' : 'W'}`;
    ctx.fillText(lonLabel, centerX, mapY + mapH - 15);
    ctx.textAlign = 'left';
    ctx.restore();

    // Soft halo under slope-colored trail for crisp separation from topo contours
    ctx.save();
    ctx.strokeStyle = isNight ? 'rgba(15, 23, 42, 0.65)' : 'rgba(245, 250, 253, 0.88)';
    ctx.lineWidth = 10.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    screenPts.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.stroke();

    // Slope-colored gradient trail stroke (matching elevation profile palette below)
    ctx.lineWidth = 5.8;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 1; i < screenPts.length; i++) {
      const a = screenPts[i - 1];
      const b = screenPts[i];
      const segGrade = Math.abs((a.grade + b.grade) * 0.5);
      ctx.strokeStyle = gradeRidgelineColor(segGrade, isNight, isNavy);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.restore();

    const pStart = screenPts[0];
    const pEnd = screenPts[screenPts.length - 1];

    // Kilometer milestone dots & labels along route (synchronized with elevation profile)
    const maxPolyDist = screenPts[screenPts.length - 1].dist || 0;
    if (maxPolyDist > 1200 && totalKm >= 2) {
      const distScale = (totalKm * 1000) / maxPolyDist;
      let routeCx = 0;
      let routeCy = 0;
      for (const p of screenPts) {
        routeCx += p.x;
        routeCy += p.y;
      }
      routeCx /= screenPts.length;
      routeCy /= screenPts.length;

      ctx.save();
      ctx.font = `700 14px ${FONT_MONO}`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';

      for (let mUnit = milestoneStep; mUnit < totalDistUnit - milestoneStep * 0.42; mUnit += milestoneStep) {
        const targetDist = (mUnit * milestoneUnitMeters) / distScale;
        let segIdx = -1;
        for (let i = 1; i < screenPts.length; i++) {
          if (screenPts[i].dist >= targetDist) {
            segIdx = i;
            break;
          }
        }
        if (segIdx < 1) continue;
        const a = screenPts[segIdx - 1];
        const b = screenPts[segIdx];
        const span = Math.max(1e-6, b.dist - a.dist);
        const t = Math.max(0, Math.min(1, (targetDist - a.dist) / span));
        const mx = a.x + (b.x - a.x) * t;
        const my = a.y + (b.y - a.y) * t;

        // Avoid colliding with Start, Finish, or Summit markers
        const tooClose = (pt) => pt && Math.hypot(mx - pt.x, my - pt.y) < 28;
        if (tooClose(pStart) || tooClose(pEnd) || tooClose(peakScreenPt)) continue;

        // Subtle ringed milestone dot
        ctx.fillStyle = skin.ink;
        ctx.strokeStyle = ringCol;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(mx, my, 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Compute outward normal for crisp label placement
        const loPt = screenPts[Math.max(0, segIdx - 2)];
        const hiPt = screenPts[Math.min(screenPts.length - 1, segIdx + 1)];
        const tx = hiPt.x - loPt.x;
        const ty = hiPt.y - loPt.y;
        const tLen = Math.hypot(tx, ty) || 1;
        let nx = -ty / tLen;
        let ny = tx / tLen;
        // Prefer pointing away from route centroid so labels stay uncluttered
        const dotOut = (mx - routeCx) * nx + (my - routeCy) * ny;
        if (dotOut < 0) {
          nx = -nx;
          ny = -ny;
        }
        const lx = Math.max(mapX + 46, Math.min(mapX + mapW - 46, mx + nx * 19));
        const ly = Math.max(mapY + 58, Math.min(mapY + mapH - 42, my + ny * 19));
        const tag = `${mUnit}${milestoneSuffix}`;

        // Soft paper halo behind text so contour lines never interfere
        ctx.strokeStyle = isNight ? 'rgba(15, 23, 42, 0.85)' : 'rgba(245, 250, 253, 0.94)';
        ctx.lineWidth = 4;
        ctx.strokeText(tag, lx, ly);
        ctx.fillStyle = skin.inkSoft;
        ctx.fillText(tag, lx, ly);
      }
      ctx.restore();
    }

    // Start & Finish markers
    ctx.fillStyle = startCol;
    ctx.strokeStyle = ringCol;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(pStart.x, pStart.y, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = endCol;
    ctx.beginPath();
    ctx.arc(pEnd.x, pEnd.y, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Summit diamond marker on Route Geometry
    if (peakScreenPt) {
      drawDiamondMarker(ctx, peakScreenPt.x, peakScreenPt.y, 9.5, skin.gold, ringCol, 2.8);
    }

    // Minimalist Swiss North Arrow (bottom-left)
    drawSwissNorthArrow(ctx, mapX + 36, mapY + mapH - 30, skin.inkSoft, skin.inkMute);

    // Real cartographic distance scale bar (bottom-right)
    const scaleCandidates = isImperial()
      ? [
        { m: 20 / FEET_PER_METER, label: '20 ft' },
        { m: 50 / FEET_PER_METER, label: '50 ft' },
        { m: 100 / FEET_PER_METER, label: '100 ft' },
        { m: 200 / FEET_PER_METER, label: '200 ft' },
        { m: 500 / FEET_PER_METER, label: '500 ft' },
        { m: 1000 / FEET_PER_METER, label: '1,000 ft' },
        { m: METERS_PER_MILE * 0.25, label: '0.25 mi' },
        { m: METERS_PER_MILE * 0.5, label: '0.5 mi' },
        { m: METERS_PER_MILE, label: '1 mi' },
        { m: METERS_PER_MILE * 2, label: '2 mi' },
        { m: METERS_PER_MILE * 5, label: '5 mi' },
        { m: METERS_PER_MILE * 10, label: '10 mi' },
        { m: METERS_PER_MILE * 25, label: '25 mi' },
        { m: METERS_PER_MILE * 50, label: '50 mi' },
      ]
      : [
        { m: 5, label: '5 m' },
        { m: 10, label: '10 m' },
        { m: 20, label: '20 m' },
        { m: 50, label: '50 m' },
        { m: 100, label: '100 m' },
        { m: 200, label: '200 m' },
        { m: 500, label: '500 m' },
        { m: 1000, label: '1 km' },
        { m: 2000, label: '2 km' },
        { m: 5000, label: '5 km' },
        { m: 10000, label: '10 km' },
        { m: 20000, label: '20 km' },
        { m: 50000, label: '50 km' },
      ];
    let chosenScale = scaleCandidates[0];
    for (const c of scaleCandidates) {
      const wPx = c.m * pxPerMeter;
      if (wPx >= 72 && wPx <= 175) {
        chosenScale = c;
        break;
      }
      if (wPx < 72) chosenScale = c;
    }
    const barW = Math.max(24, Math.min(200, chosenScale.m * pxPerMeter));
    const barRightX = mapX + mapW - 28;
    const barLeftX = barRightX - barW;
    const barY = mapY + mapH - 22;

    ctx.strokeStyle = skin.inkMute;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(barLeftX, barY - 6);
    ctx.lineTo(barLeftX, barY);
    ctx.lineTo(barRightX, barY);
    ctx.lineTo(barRightX, barY - 6);
    ctx.stroke();

    const scaleText = chosenScale.label;
    ctx.font = `600 15px ${FONT_MONO}`;
    ctx.fillStyle = skin.inkMute;
    ctx.textAlign = 'center';
    ctx.fillText(scaleText, (barLeftX + barRightX) / 2, barY - 10);
    ctx.textAlign = 'left';
  }

  // Header & top-right legend (drawn on top of contours)
  ctx.font = `700 18px ${FONT_MONO}`;
  ctx.fillStyle = skin.inkMute;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(zh ? 'ROUTE GEOMETRY · 真实轨迹线形' : 'ROUTE GEOMETRY', mapX + 26, mapY + 36);

  const legendItems = [
    { type: 'dot', col: startCol, label: zh ? '起点' : 'Start' },
    { type: 'diamond', col: skin.gold, label: zh ? '最高点' : 'Summit' },
    { type: 'dot', col: endCol, label: zh ? '终点' : 'Finish' },
  ];
  ctx.font = `600 16px ${FONT_SANS}`;
  let legX = mapX + mapW - 26;
  for (let i = legendItems.length - 1; i >= 0; i--) {
    const it = legendItems[i];
    const tw = ctx.measureText(it.label).width;
    ctx.fillStyle = skin.inkMute;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(it.label, legX, mapY + 31);
    const symX = legX - tw - 12;
    if (it.type === 'diamond') {
      drawDiamondMarker(ctx, symX, mapY + 31, 5.5, it.col, null);
    } else {
      ctx.fillStyle = it.col;
      ctx.beginPath();
      ctx.arc(symX, mapY + 31, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
    legX = symX - 18;
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.restore();

  // Middle Visual Stage: Controlled-Exaggeration Elevation Profile + Smooth Slope Ridgeline
  const profX = padX;
  const profY = 842;
  const profW = contentW;
  const profH = 408;
  ctx.save();
  drawRoundedRect(ctx, profX, profY, profW, profH, 24);
  ctx.fillStyle = solidStageBg;
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.font = `700 18px ${FONT_MONO}`;
  ctx.fillStyle = skin.inkMute;
  ctx.fillText(zh ? 'ELEVATION & GRADE PROFILE · 海拔与坡度剖面' : 'ELEVATION & GRADE PROFILE', profX + 26, profY + 36);

  // Top-right slope color legend (aligned with gradeRidgelineColor thresholds: 8% / 16% / 24%)
  const gradeStops = [
    { col: gradeRidgelineColor(0.04, isNight, isNavy), label: zh ? '缓坡 <8%' : '<8%' },
    { col: gradeRidgelineColor(0.16, isNight, isNavy), label: zh ? '中坡 8–24%' : '8–24%' },
    { col: gradeRidgelineColor(0.28, isNight, isNavy), label: zh ? '陡坡 >24%' : '>24%' },
  ];
  ctx.font = `600 15px ${FONT_SANS}`;
  let glX = profX + profW - 26;
  for (let i = gradeStops.length - 1; i >= 0; i--) {
    const gs = gradeStops[i];
    const tw = ctx.measureText(gs.label).width;
    ctx.fillStyle = skin.inkMute;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(gs.label, glX, profY + 31);
    const lineRight = glX - tw - 8;
    ctx.strokeStyle = gs.col;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(lineRight - 16, profY + 31);
    ctx.lineTo(lineRight, profY + 31);
    ctx.stroke();
    glX = lineRight - 30;
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  const samples = tr.eleSamples || [];
  if (samples.length >= 2) {
    const pPadL = 34;
    const pPadR = 80;
    const pPadT = 84;
    const pPadB = 48;
    const innerW = profW - pPadL - pPadR;
    const innerH = profH - pPadT - pPadB;
    const baseY = profY + profH - pPadB;

    const minE = Math.min(...samples.map((s) => s.ele));
    const maxE = Math.max(...samples.map((s) => s.ele));
    const rawSpanE = Math.max(10, maxE - minE);
    const maxD = Math.max(1, samples[samples.length - 1].dist);
    const totalDistM = Math.max(200, tr.distanceMeters || maxD);

    // Controlled vertical exaggeration (clamps VE to ~6x max so flat/long tracks don't stretch into fake cliffs)
    const mPerPxX = totalDistM / innerW;
    const maxVE = 6.0;
    const minDisplaySpan = (mPerPxX / maxVE) * innerH;
    const desiredSpan = Math.max(rawSpanE * 1.28, minDisplaySpan);

    const eleFactor = isImperial() ? FEET_PER_METER : 1;
    const niceStepsDisp = isImperial()
      ? [100, 200, 500, 1000, 1500, 2000, 3000, 5000]
      : [50, 100, 200, 300, 400, 500, 600, 800, 1000, 1500, 2000];
    const halfDesiredDisp = (desiredSpan * eleFactor) / 2;
    let stepDispE = niceStepsDisp[niceStepsDisp.length - 1];
    for (const st of niceStepsDisp) {
      if (st >= halfDesiredDisp * 0.88) {
        stepDispE = st;
        break;
      }
    }
    const baseSnapDisp = stepDispE >= 500 ? (isImperial() ? 500 : 200) : stepDispE;
    const minEDisp = minE * eleFactor;
    const maxEDisp = maxE * eleFactor;
    const axisMinDisp = minEDisp < 0
      ? Math.floor(minEDisp / baseSnapDisp) * baseSnapDisp
      : Math.max(0, Math.floor(minEDisp / baseSnapDisp) * baseSnapDisp);
    let axisMaxDispE = axisMinDisp + stepDispE * 2;
    if (axisMaxDispE < maxEDisp + stepDispE * 0.14) {
      const nextIdx = Math.min(niceStepsDisp.length - 1, niceStepsDisp.indexOf(stepDispE) + 1);
      stepDispE = niceStepsDisp[nextIdx];
      axisMaxDispE = axisMinDisp + stepDispE * 2;
    }
    const stepE = stepDispE / eleFactor;
    const axisMin = axisMinDisp / eleFactor;
    const axisMax = axisMaxDispE / eleFactor;
    const axisSpan = Math.max(10, axisMax - axisMin);
    const mPerPxY = axisSpan / innerH;
    const actualVE = mPerPxX / mPerPxY;

    // Horizontal dashed round-number altitude reference lines + right-side labels
    const altTicks = [axisMin, axisMin + stepE, axisMax];
    ctx.save();
    ctx.font = `600 15px ${FONT_MONO}`;
    ctx.fillStyle = skin.inkMute;
    ctx.strokeStyle = isNight ? 'rgba(148, 163, 184, 0.14)' : 'rgba(30, 41, 59, 0.10)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 5]);
    altTicks.forEach((altVal) => {
      const ty = profY + pPadT + (1 - (altVal - axisMin) / axisSpan) * innerH;
      ctx.beginPath();
      ctx.moveTo(profX + pPadL, ty);
      ctx.lineTo(profX + profW - pPadR + 6, ty);
      ctx.stroke();
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(fmtEle(altVal, true), profX + profW - pPadR + 12, ty);
    });
    ctx.setLineDash([]);
    ctx.restore();

    let summitIdx = 0;
    const rawPts = samples.map((s, idx) => {
      const px = profX + pPadL + (s.dist / maxD) * innerW;
      const py = profY + pPadT + (1 - (s.ele - axisMin) / axisSpan) * innerH;
      if (s.ele >= maxE - 0.1) summitIdx = idx;
      return { x: px, y: py, grade: s.grade || 0 };
    });

    // Gentle 3-point binomial smoothing on Y (pinning endpoints and exact summit peak)
    const pts = rawPts.map((p, idx) => {
      if (idx === 0 || idx === rawPts.length - 1 || idx === summitIdx) return p;
      const sy = rawPts[idx - 1].y * 0.25 + p.y * 0.5 + rawPts[idx + 1].y * 0.25;
      return { x: p.x, y: sy, grade: p.grade };
    });
    const summitPt = pts[summitIdx] || pts[0];

    // Clean, uniform soft single-color vertical fade under profile
    const fillGrad = ctx.createLinearGradient(0, profY + pPadT, 0, baseY);
    if (isNavy) {
      fillGrad.addColorStop(0, 'rgba(245, 166, 35, 0.28)');
      fillGrad.addColorStop(0.65, 'rgba(245, 166, 35, 0.10)');
      fillGrad.addColorStop(1, 'rgba(245, 166, 35, 0.02)');
    } else if (isNight) {
      fillGrad.addColorStop(0, 'rgba(52, 211, 153, 0.28)');
      fillGrad.addColorStop(0.65, 'rgba(52, 211, 153, 0.10)');
      fillGrad.addColorStop(1, 'rgba(52, 211, 153, 0.02)');
    } else {
      fillGrad.addColorStop(0, 'rgba(54, 122, 92, 0.24)');
      fillGrad.addColorStop(0.65, 'rgba(54, 122, 92, 0.09)');
      fillGrad.addColorStop(1, 'rgba(54, 122, 92, 0.02)');
    }
    ctx.beginPath();
    ctx.moveTo(pts[0].x, baseY);
    pts.forEach((p) => ctx.lineTo(p.x, p.y));
    ctx.lineTo(pts[pts.length - 1].x, baseY);
    ctx.closePath();
    ctx.fillStyle = fillGrad;
    ctx.fill();

    // Smooth slope-colored top ridgeline
    ctx.lineWidth = 4.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const segGrade = Math.abs((a.grade + b.grade) * 0.5);
      ctx.strokeStyle = gradeRidgelineColor(segGrade, isNight, isNavy);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }

    // Vertical dashed drop line from summit to baseline
    ctx.save();
    ctx.strokeStyle = isNight ? 'rgba(251, 191, 36, 0.45)' : 'rgba(180, 83, 9, 0.38)';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(summitPt.x, summitPt.y + 8);
    ctx.lineTo(summitPt.x, baseY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Summit diamond + exact original peak elevation callout
    drawDiamondMarker(ctx, summitPt.x, summitPt.y, 7.5, skin.gold, ringCol, 2.2);
    const peakEleDisplay = fmtEleVal(tr.maxEle ? tr.maxEle : Math.round(maxE));
    ctx.font = `800 21px ${FONT_MONO}`;
    ctx.fillStyle = skin.gold;
    const alignRight = summitPt.x > profX + pPadL + innerW * 0.68;
    ctx.textAlign = alignRight ? 'right' : 'left';
    const labelX = alignRight ? summitPt.x - 14 : summitPt.x + 14;
    ctx.fillText(`▲ ${peakEleDisplay} ${eleUnit()}`, labelX, Math.max(profY + 74, summitPt.y - 12));

    // Subtle vertical exaggeration badge (shift right if summit sits near left edge)
    ctx.font = `600 14px ${FONT_MONO}`;
    ctx.fillStyle = skin.inkMute;
    const veOnRight = summitPt.x < profX + pPadL + innerW * 0.24;
    ctx.textAlign = veOnRight ? 'right' : 'left';
    const veStr = actualVE >= 10 ? actualVE.toFixed(0) : actualVE.toFixed(1);
    ctx.fillText(
      zh ? `纵横 ${veStr}×` : `V:H ${veStr}×`,
      veOnRight ? profX + profW - pPadR : profX + pPadL,
      profY + pPadT - 12,
    );

    // Synchronized bottom distance ticks matching Route Geometry milestones
    const profTotalUnit = totalDistM / milestoneUnitMeters;
    ctx.font = `600 15px ${FONT_MONO}`;
    ctx.fillStyle = skin.inkMute;
    ctx.textAlign = 'left';
    ctx.fillText(`0 ${distUnit()}`, profX + pPadL, profY + profH - 16);

    ctx.textAlign = 'center';
    for (let mUnit = milestoneStep; mUnit < profTotalUnit - milestoneStep * 0.42; mUnit += milestoneStep) {
      const mx = profX + pPadL + (mUnit / profTotalUnit) * innerW;
      if (mx > profX + pPadL + 58 && mx < profX + pPadL + innerW - 72) {
        ctx.fillText(`${mUnit} ${distUnit()}`, mx, profY + profH - 16);
      }
    }

    ctx.textAlign = 'right';
    ctx.fillText(fmtDist(totalDistM), profX + pPadL + innerW, profY + profH - 16);
    ctx.textAlign = 'left';
  } else {
    ctx.save();
    ctx.font = `600 20px ${FONT_SANS}`;
    ctx.fillStyle = skin.inkMute;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(zh ? '暂无海拔剖面数据' : 'NO ELEVATION PROFILE', profX + profW / 2, profY + profH / 2 + 12);
    ctx.restore();
  }
  ctx.restore();

  // Pro 6-Cell Telemetry Bento (3 cols x 2 rows) aligned to Swiss grid
  const gY = 1272;
  const gGap = 16;
  const gW = (contentW - gGap * 2) / 3;
  const gH = 228;
  const maxGradePct = Math.round((tr.maxGrade || 0) * 100);
  const cells = [
    {
      label: zh ? '总里程' : 'DISTANCE',
      val: fmtDistVal(tr.distanceMeters),
      unit: distUnit(),
      sub: tr.avgSpeedKmh ? `${zh ? '运动均速' : 'Moving'} ${formatSpeed(tr.avgSpeedKmh / 3.6)}` : '',
      color: skin.accent,
    },
    {
      label: zh ? '累计爬升' : 'ASCENT',
      val: `+${fmtEleVal(tr.ascent)}`,
      unit: eleUnit(),
      sub: `${zh ? '下降' : 'Drop'} -${fmtEle(tr.descent)}`,
      color: skin.gold,
    },
    {
      label: zh ? '最高海拔' : 'MAX ALT',
      val: tr.maxEle ? fmtEleVal(tr.maxEle) : '--',
      unit: eleUnit(),
      sub: tr.minEle !== null ? `${zh ? '最低' : 'Min'} ${fmtEle(tr.minEle)}` : '',
      color: skin.accentAlt,
    },
    {
      label: zh ? '总耗时' : 'DURATION',
      val: fmtDuration(tr.durationSeconds || tr.movingSeconds, zh),
      unit: '',
      sub: tr.movingSeconds ? `${zh ? '运动' : 'Moving'} ${fmtDuration(tr.movingSeconds, zh)}` : '',
      color: skin.inkSoft,
    },
    {
      label: zh ? '最大坡度 · 含爬量' : 'MAX GRADE',
      val: maxGradePct > 0 ? `${maxGradePct}%` : '--',
      unit: '',
      sub: fmtClimbRate(tr.ascentPerKm || 0),
      color: skin.danger,
    },
    {
      label: zh ? 'ITRA 等效公里' : 'ITRA EQ. KM',
      val: `${(tr.itraKm || 0).toFixed(1)}`,
      unit: 'eq',
      sub: `≈ ${(tr.estKcal || 0).toLocaleString()} kcal`,
      color: skin.warm,
    },
  ];

  cells.forEach((c, idx) => {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const cx = padX + col * (gW + gGap);
    const cy = gY + row * (gH + gGap);

    ctx.save();
    drawRoundedRect(ctx, cx, cy, gW, gH, 22);
    ctx.fillStyle = skin.cardBg;
    ctx.fill();
    ctx.strokeStyle = skin.cardBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Crisp left vertical accent bar
    drawRoundedRect(ctx, cx + 14, cy + 28, 4, gH - 56, 2);
    ctx.fillStyle = c.color;
    ctx.fill();

    ctx.font = `700 19px ${FONT_SANS}`;
    ctx.fillStyle = c.color;
    ctx.fillText(c.label, cx + 32, cy + 46);

    ctx.font = `800 46px ${FONT_SANS}`;
    ctx.fillStyle = skin.ink;
    ctx.fillText(c.val, cx + 32, cy + 126);
    if (c.unit) {
      const vw = ctx.measureText(c.val).width;
      ctx.font = `700 22px ${FONT_MONO}`;
      ctx.fillStyle = skin.inkMute;
      ctx.fillText(c.unit, cx + 32 + vw + 8, cy + 126);
    }

    if (c.sub) {
      ctx.font = `600 19px ${FONT_MONO}`;
      ctx.fillStyle = skin.inkSoft;
      ctx.fillText(truncateText(ctx, c.sub, gW - 52), cx + 32, cy + 184);
    }
    ctx.restore();
  });
}

// ---------------------------------------------------------------------------
// Card 6: Solar — Volumetric Dawn/Dusk Sky Glow + Precision 24H Swiss Chronometer Dial
// ---------------------------------------------------------------------------
function drawSolarSkyBackground(ctx, skin) {
  const isNight = Boolean(skin.isDark);
  const isNavy = skin.id === 'navy';
  const grad = ctx.createLinearGradient(0, 0, 0, FULL_H);
  if (isNavy) {
    grad.addColorStop(0, '#09152E');
    grad.addColorStop(0.28, '#0E1E40');
    grad.addColorStop(0.55, '#182952');
    grad.addColorStop(0.78, '#232B52');
    grad.addColorStop(0.92, '#122142');
    grad.addColorStop(1, '#0C1A36');
  } else if (isNight) {
    grad.addColorStop(0, '#040812');
    grad.addColorStop(0.28, '#0b152b');
    grad.addColorStop(0.55, '#1e1b36');
    grad.addColorStop(0.78, '#361f33');
    grad.addColorStop(0.92, '#14192a');
    grad.addColorStop(1, '#070b14');
  } else {
    grad.addColorStop(0, '#e2ecf4');
    grad.addColorStop(0.28, '#edf4f9');
    grad.addColorStop(0.56, '#f4f3f0');
    grad.addColorStop(0.82, '#e6eff6');
    grad.addColorStop(1, '#dce7f0');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, FULL_W, FULL_H);

  ctx.save();
  // 1. Central radiant solar aura behind the 24H chronometer dial
  const centerBloom = ctx.createRadialGradient(FULL_W / 2, 880, 60, FULL_W / 2, 880, 620);
  if (isNight) {
    centerBloom.addColorStop(0, 'rgba(251, 191, 36, 0.28)');
    centerBloom.addColorStop(0.42, 'rgba(244, 114, 182, 0.14)');
    centerBloom.addColorStop(0.75, 'rgba(56, 189, 248, 0.08)');
    centerBloom.addColorStop(1, 'transparent');
  } else {
    centerBloom.addColorStop(0, 'rgba(245, 158, 11, 0.18)');
    centerBloom.addColorStop(0.45, 'rgba(15, 95, 168, 0.08)');
    centerBloom.addColorStop(0.8, 'rgba(59, 103, 140, 0.04)');
    centerBloom.addColorStop(1, 'transparent');
  }
  ctx.fillStyle = centerBloom;
  ctx.fillRect(0, 0, FULL_W, FULL_H);

  // 2. East (06:00) warm sunrise optical bloom on the right side
  const eastBloom = ctx.createRadialGradient(FULL_W - 60, 860, 20, FULL_W - 60, 860, 520);
  if (isNight) {
    eastBloom.addColorStop(0, 'rgba(251, 191, 36, 0.24)');
    eastBloom.addColorStop(0.5, 'rgba(245, 158, 11, 0.09)');
    eastBloom.addColorStop(1, 'transparent');
  } else {
    eastBloom.addColorStop(0, 'rgba(251, 191, 36, 0.26)');
    eastBloom.addColorStop(0.55, 'rgba(245, 158, 11, 0.08)');
    eastBloom.addColorStop(1, 'transparent');
  }
  ctx.fillStyle = eastBloom;
  ctx.fillRect(0, 0, FULL_W, FULL_H);

  // 3. West (18:00) twilight / dusk cool-rose optical bloom on the left side
  const westBloom = ctx.createRadialGradient(60, 890, 20, 60, 890, 520);
  if (isNight) {
    westBloom.addColorStop(0, 'rgba(99, 102, 241, 0.24)');
    westBloom.addColorStop(0.5, 'rgba(244, 63, 94, 0.10)');
    westBloom.addColorStop(1, 'transparent');
  } else {
    westBloom.addColorStop(0, 'rgba(147, 197, 253, 0.24)');
    westBloom.addColorStop(0.5, 'rgba(244, 63, 94, 0.08)');
    westBloom.addColorStop(1, 'transparent');
  }
  ctx.fillStyle = westBloom;
  ctx.fillRect(0, 0, FULL_W, FULL_H);

  // 3b. Unified procedural topographic contours (matches cards 01-05 & 07 across all 3 skins)
  ctx.save();
  const topoVariant = isNavy ? 'navy' : (isNight ? 'night' : 'glacier');
  ctx.globalAlpha = isNight ? 0.85 : 1;
  drawNavyTopographicContours(ctx, 6, topoVariant);
  ctx.restore();

  // 4. Procedural crisp starfield in upper nocturnal sky (night skin)
  if (isNight) {
    for (let i = 0; i < 72; i++) {
      const sx = ((i * 197 + 43) % (FULL_W - 80)) + 40;
      const sy = ((i * 131 + 19) % 520) + 100;
      const sr = (i % 5 === 0) ? 2.1 : 1.15;
      const alpha = 0.22 + ((i * 29) % 58) / 100;
      ctx.fillStyle = `rgba(240, 248, 255, ${alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 5. Distant atmospheric mountain silhouettes near lower horizon
  const drawRidge = (yBase, amp, freq, phase, color) => {
    ctx.beginPath();
    ctx.moveTo(0, FULL_H);
    for (let x = 0; x <= FULL_W; x += 24) {
      const y = yBase
        - Math.abs(Math.sin(x * freq + phase)) * amp
        - Math.sin(x * freq * 2.3 + phase * 1.7) * (amp * 0.32);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(FULL_W, FULL_H);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  };
  drawRidge(1560, 110, 0.0042, 0.8, isNight ? 'rgba(18, 24, 42, 0.52)' : 'rgba(59, 103, 140, 0.11)');
  drawRidge(1655, 85, 0.0055, 2.4, isNight ? 'rgba(10, 15, 28, 0.72)' : 'rgba(34, 74, 110, 0.15)');
  ctx.restore();
}

function computeSeasonalSunBounds(latDeg) {
  const safeLat = Math.max(-60, Math.min(60, Number.isFinite(latDeg) ? latDeg : 31));
  const latRad = (safeLat * Math.PI) / 180;
  const calc = (declDeg) => {
    const declRad = (declDeg * Math.PI) / 180;
    const cosH = Math.max(-0.98, Math.min(0.98, -Math.tan(latRad) * Math.tan(declRad)));
    const halfDayH = (Math.acos(cosH) * 180) / Math.PI / 15;
    return { sunrise: 12 - halfDayH, sunset: 12 + halfDayH };
  };
  const summer = calc(safeLat >= 0 ? 23.44 : -23.44);
  const winter = calc(safeLat >= 0 ? -23.44 : 23.44);
  return {
    minSunrise: Math.min(summer.sunrise, winter.sunrise),
    maxSunrise: Math.max(summer.sunrise, winter.sunrise),
    minSunset: Math.min(summer.sunset, winter.sunset),
    maxSunset: Math.max(summer.sunset, winter.sunset),
  };
}

function drawSolarCard(ctx, skin, ds, { zh }) {
  drawSolarSkyBackground(ctx, skin);

  const isNight = Boolean(skin.isDark);
  const isNavy = skin.id === 'navy';
  const padX = 56;
  const contentW = FULL_W - padX * 2;
  const solar = ds.solarStats;
  const early = solar.earliestStart;
  const late = solar.latestFinish;
  const overnight = solar.overnightTrack || null;
  const overnightCount = solar.overnightCount || 0;

  // Gather all tracks with valid local start/end timestamps
  const timedTracks = (ds.tracks || []).filter(
    (tr) => Number.isFinite(tr.localStartHour) && Number.isFinite(tr.localEndHour),
  );

  // Average start & end hours + latitude span for astronomical sunrise/sunset calculation
  let startSin = 0;
  let startCos = 0;
  let endSin = 0;
  let endCos = 0;
  let latMin = Infinity;
  let latMax = -Infinity;
  let latSum = 0;
  let latCnt = 0;
  for (const tr of timedTracks) {
    const sAng = (tr.localStartHour / 24) * Math.PI * 2;
    const eAng = (tr.localEndHour / 24) * Math.PI * 2;
    startSin += Math.sin(sAng);
    startCos += Math.cos(sAng);
    endSin += Math.sin(eAng);
    endCos += Math.cos(eAng);
    if (tr.centroid && Number.isFinite(tr.centroid.lat)) {
      latSum += tr.centroid.lat;
      latCnt += 1;
      if (tr.centroid.lat < latMin) latMin = tr.centroid.lat;
      if (tr.centroid.lat > latMax) latMax = tr.centroid.lat;
    }
  }
  const circularMeanHour = (sinSum, cosSum) => {
    if (Math.hypot(sinSum, cosSum) < 1e-6) return null;
    const deg = (Math.atan2(sinSum, cosSum) * 180) / Math.PI;
    return (((deg + 360) % 360) / 360) * 24;
  };
  const avgStartH = timedTracks.length ? circularMeanHour(startSin, startCos) : null;
  const avgEndH = timedTracks.length ? circularMeanHour(endSin, endCos) : null;
  const avgLat = latCnt > 0 ? latSum / latCnt : 31;
  // Prefer actual per-track sunrise/sunset bounds (real date + lon/lat + local timezone); fallback to latitude estimate
  const realSunrises = timedTracks.map((tr) => tr.localSunriseHour).filter((h) => Number.isFinite(h));
  const realSunsets = timedTracks.map((tr) => tr.localSunsetHour).filter((h) => Number.isFinite(h));
  const fallbackSunBounds = computeSeasonalSunBounds(avgLat);
  const sunBounds = {
    minSunrise: realSunrises.length > 0 ? Math.min(...realSunrises) : fallbackSunBounds.minSunrise,
    maxSunrise: realSunrises.length > 0 ? Math.max(...realSunrises) : fallbackSunBounds.maxSunrise,
    minSunset: realSunsets.length > 0 ? Math.min(...realSunsets) : fallbackSunBounds.minSunset,
    maxSunset: realSunsets.length > 0 ? Math.max(...realSunsets) : fallbackSunBounds.maxSunset,
  };

  // Peak 5-hour contiguous active window & daylight ratio from real histogram
  const hist = solar.hourHistogram || new Array(24).fill(0);
  const histTotal = hist.reduce((a, b) => a + b, 0);
  let bestWinStart = 9;
  let bestWinSum = -1;
  for (let h = 0; h < 20; h++) {
    let s = 0;
    for (let k = 0; k < 5; k++) s += hist[h + k] || 0;
    if (s > bestWinSum) {
      bestWinSum = s;
      bestWinStart = h;
    }
  }
  const peakEndH = bestWinStart + 5;
  const peakRangeStr = `${String(bestWinStart).padStart(2, '0')}:00–${String(peakEndH).padStart(2, '0')}:00`;

  let daylightHist = 0;
  for (let h = 0; h < 24; h++) {
    if (h >= Math.floor(sunBounds.minSunrise) && h < Math.ceil(sunBounds.maxSunset)) {
      daylightHist += hist[h] || 0;
    }
  }
  const daylightPct = histTotal > 0 ? Math.round((daylightHist / histTotal) * 100) : null;

  // Dynamic, grounded Hero Title (zero cheesy clichés)
  ctx.save();
  let heroTitle = zh ? '24 小时行程节律' : '24H TRAIL RHYTHM';
  if (avgStartH !== null) {
    const startClock = fmtClockHour(avgStartH);
    if (avgStartH < 7.5) heroTitle = zh ? `平均 ${startClock} · 晨行节律` : `AVG ${startClock} · EARLY START`;
    else if (avgStartH >= 13.5) heroTitle = zh ? `平均 ${startClock} · 午后出发` : `AVG ${startClock} · AFTERNOON`;
    else heroTitle = zh ? `平均 ${startClock} 出发` : `AVG START ${startClock}`;
  }

  ctx.font = `800 72px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  ctx.fillText(truncateText(ctx, heroTitle, contentW), padX, 236);

  const subParts = [];
  if (histTotal > 0) {
    subParts.push(zh ? `活跃集中于 ${peakRangeStr}` : `Peak window ${peakRangeStr}`);
    subParts.push(zh ? `${daylightPct}% 行程在日照时段完成` : `${daylightPct}% in daylight`);
  } else if (avgEndH !== null) {
    subParts.push(zh ? `平均 ${fmtClockHour(avgEndH)} 结束` : `Avg finish ${fmtClockHour(avgEndH)}`);
  }
  if (solar.dawnStartCount > 0) {
    subParts.push(zh ? `${solar.dawnStartCount} 次日出前出发` : `${solar.dawnStartCount} pre-dawn`);
  }
  if (solar.nightFinishCount > 0) {
    subParts.push(zh ? `${solar.nightFinishCount} 次日落后收尾` : `${solar.nightFinishCount} after-dusk`);
  }
  ctx.font = `600 24px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  ctx.fillText(truncateText(ctx, subParts.join(' · ') || (zh ? '24 小时出发与活跃时段分布' : '24-hour activity distribution'), contentW), padX, 294);
  ctx.restore();

  // Centerpiece Card: Precision 24H Swiss Astronomical Chronometer Dial
  const cardX = padX;
  const cardY = 336;
  const cardW = contentW;
  const cardH = 1096;
  ctx.save();
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 26);
  ctx.fillStyle = isNavy ? 'rgba(15, 31, 62, 0.84)' : (isNight ? 'rgba(11, 18, 34, 0.78)' : 'rgba(250, 253, 255, 0.88)');
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Prepare arc layout & ring packing up front so header count always matches rendered arcs
  const MAX_SOLAR_RINGS = 45;
  const arcInterval = (tr) => {
    const realEndH = tr.localEndHour;
    let sH = tr.localStartHour;
    let eH = realEndH;
    const durH = (tr.durationSeconds || 0) / 3600;
    if (eH < sH || (eH <= sH + 0.15 && durH >= 12)) {
      // Cross-midnight or multi-day hike: preserve true clock end angle on the 24h dial
      eH = realEndH + 24;
    } else if (eH <= sH + 0.15) {
      eH = sH + 0.35;
    }
    if (eH - sH > 23.0) {
      // Multi-day or near-24h loop: keep the true finish time exact and trim the start tail slightly so the ring stays readable
      sH = eH - 23.0;
    }
    return { sH, eH, realStartH: tr.localStartHour, realEndH, dur: Math.max(0.35, eH - sH) };
  };
  const intervalsOverlap = (a, b, padH = 0.65) => {
    // Check overlap on 24h circle by testing shifts -24, 0, +24
    for (const shift of [-24, 0, 24]) {
      const bs = b.sH + shift;
      const be = b.eH + shift;
      if (a.sH - padH < be && bs - padH < a.eH) return true;
    }
    return false;
  };

  /** @type {Array<{ tr: any, sH: number, eH: number, dur: number, ringIdx: number }>} */
  let placedArcs = [];
  let totalRingCount = 0;

  if (timedTracks.length <= MAX_SOLAR_RINGS) {
    const sorted = timedTracks
      .map((tr) => ({ tr, ...arcInterval(tr) }))
      .sort((a, b) => a.dur - b.dur);
    placedArcs = sorted.map((item, idx) => ({ ...item, ringIdx: idx }));
    totalRingCount = placedArcs.length;
  } else {
    // Pack non-overlapping time windows onto shared rings up to MAX_SOLAR_RINGS
    const sorted = timedTracks
      .map((tr) => ({ tr, ...arcInterval(tr) }))
      .sort((a, b) => a.dur - b.dur);
    const pinnedSet = new Set([early, late, ds.hardestTrack].filter(Boolean));
    /** @type {Array<Array<{ tr: any, sH: number, eH: number, dur: number }>>} */
    const rings = [];
    /** @type {Array<{ tr: any, sH: number, eH: number, dur: number }>} */
    const overflow = [];

    for (const item of sorted) {
      let placed = false;
      for (let rIdx = 0; rIdx < rings.length; rIdx++) {
        if (rings[rIdx].every((ex) => !intervalsOverlap(ex, item))) {
          rings[rIdx].push(item);
          placed = true;
          break;
        }
      }
      if (!placed) {
        if (rings.length < MAX_SOLAR_RINGS) {
          rings.push([item]);
        } else {
          overflow.push(item);
        }
      }
    }
    // Ensure pinned key tracks (earliest/latest/hardest) are always included
    for (const item of overflow) {
      if (!pinnedSet.has(item.tr)) continue;
      for (let rIdx = rings.length - 1; rIdx >= 0; rIdx--) {
        const replaceable = rings[rIdx].findIndex((ex) => !pinnedSet.has(ex.tr));
        if (replaceable >= 0) {
          rings[rIdx][replaceable] = item;
          break;
        }
      }
    }
    totalRingCount = rings.length;
    rings.forEach((ringItems, ringIdx) => {
      for (const item of ringItems) {
        placedArcs.push({ ...item, ringIdx });
      }
    });
  }

  // Card header
  ctx.font = `700 19px ${FONT_MONO}`;
  ctx.fillStyle = skin.ink;
  ctx.fillText(zh ? 'SOLAR CHRONOGRAPH · 24H 轨迹星盘' : 'SOLAR CHRONOGRAPH · 24H POLAR DIAL', cardX + 30, cardY + 42);

  const fmtLatDeg = (v) => `${Math.round(Math.abs(v))}°${v >= 0 ? 'N' : 'S'}`;
  const latTag = latCnt > 0
    ? (Math.abs(latMax - latMin) >= 1
      ? (latMin >= 0 === latMax >= 0
        ? `${latMin >= 0 ? 'N' : 'S'} ${Math.round(Math.abs(latMin))}°–${Math.round(Math.abs(latMax))}°`
        : `${fmtLatDeg(latMin)}–${fmtLatDeg(latMax)}`)
      : `${avgLat >= 0 ? 'N' : 'S'} ${Math.round(Math.abs(avgLat))}°`)
    : '';
  ctx.font = `600 15px ${FONT_MONO}`;
  ctx.fillStyle = skin.inkMute;
  const shownArcCount = placedArcs.length;
  const totalTimedCount = timedTracks.length;
  const untimedInViewCount = Math.max(0, (ds.tracks?.length || 0) - totalTimedCount);
  const arcCountLabel = totalTimedCount === 0
    ? (zh ? '暂无时间戳数据' : 'NO TIMESTAMP DATA')
    : (shownArcCount > 0 && shownArcCount < totalTimedCount
      ? (zh ? `精选 ${shownArcCount} / ${totalTimedCount} 条轨迹弧线` : `${shownArcCount} / ${totalTimedCount} TRACK ARCS`)
      : (zh ? `${totalTimedCount} 条轨迹弧线` : `${totalTimedCount} TRACK ARCS`));
  const untimedTag = untimedInViewCount > 0
    ? (zh ? `另有 ${untimedInViewCount} 条无时间戳` : `${untimedInViewCount} untimed`)
    : '';
  const subMeta = [arcCountLabel, untimedTag, latTag].filter(Boolean).join(' · ');
  ctx.fillText(subMeta, cardX + 30, cardY + 68);

  // Crisp Canvas2D astronomical & endpoint vector glyphs (zero text clutter on dial)
  const drawSolarGlyph = (kind, gx, gy, size, color) => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (kind === 'sunrise') {
      // Half-sun above a crisp horizon line + 3 rays
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(gx - size * 1.15, gy + size * 0.35);
      ctx.lineTo(gx + size * 1.15, gy + size * 0.35);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(gx, gy + size * 0.35, size * 0.62, Math.PI, 0);
      ctx.fill();
      [-Math.PI * 0.78, -Math.PI * 0.5, -Math.PI * 0.22].forEach((a) => {
        ctx.beginPath();
        ctx.moveTo(gx + Math.cos(a) * (size * 0.85), gy + size * 0.35 + Math.sin(a) * (size * 0.85));
        ctx.lineTo(gx + Math.cos(a) * (size * 1.25), gy + size * 0.35 + Math.sin(a) * (size * 1.25));
        ctx.stroke();
      });
    } else if (kind === 'sunset' || kind === 'overnight') {
      // Crisp crescent moon
      const r = size * 0.92;
      ctx.beginPath();
      ctx.arc(gx, gy, r, 0.32 * Math.PI, 1.68 * Math.PI, false);
      ctx.arc(gx + r * 0.44, gy - r * 0.14, r * 0.78, 1.56 * Math.PI, 0.44 * Math.PI, true);
      ctx.closePath();
      ctx.fill();
    } else if (kind === 'summer') {
      // Miniature 8-ray sun
      ctx.beginPath();
      ctx.arc(gx, gy, size * 0.48, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 1.2;
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        ctx.beginPath();
        ctx.moveTo(gx + Math.cos(a) * (size * 0.72), gy + Math.sin(a) * (size * 0.72));
        ctx.lineTo(gx + Math.cos(a) * (size * 1.12), gy + Math.sin(a) * (size * 1.12));
        ctx.stroke();
      }
    } else if (kind === 'winter') {
      // Miniature 6-arm snowflake
      ctx.lineWidth = 1.25;
      for (let i = 0; i < 3; i++) {
        const a = (i * Math.PI) / 3;
        ctx.beginPath();
        ctx.moveTo(gx - Math.cos(a) * size, gy - Math.sin(a) * size);
        ctx.lineTo(gx + Math.cos(a) * size, gy + Math.sin(a) * size);
        ctx.stroke();
      }
    } else if (kind === 'early') {
      // Double-ring start marker
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(gx, gy, size, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(gx, gy, size * 0.52, 0, Math.PI * 2);
      ctx.fill();
    } else if (kind === 'late') {
      // Diamond finish marker
      ctx.beginPath();
      ctx.moveTo(gx, gy - size);
      ctx.lineTo(gx + size, gy);
      ctx.lineTo(gx, gy + size);
      ctx.lineTo(gx - size, gy);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  };

  // Top-right astronomical Sunrise / Sunset vector icon legend (keeps dial interior 100% unobstructed)
  ctx.save();
  const fmtSunSpan = (lo, hi) => (hi - lo < 0.25
    ? `~${fmtClockHour((lo + hi) * 0.5)}`
    : `${fmtClockHour(lo)}–${fmtClockHour(hi)}`);
  const riseRange = fmtSunSpan(sunBounds.minSunrise, sunBounds.maxSunrise);
  const setRange = fmtSunSpan(sunBounds.minSunset, sunBounds.maxSunset);
  const riseColor = isNight ? '#fbbf24' : '#b45309';
  const setColor = isNight ? '#a5b4fc' : '#475569';
  const hdrRightX = cardX + cardW - 30;
  ctx.font = `600 14px ${FONT_MONO}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  const drawHeaderSunItem = (glyphKind, text, color, yPos) => {
    const tw = ctx.measureText(text).width;
    drawSolarGlyph(glyphKind, hdrRightX - tw - 15, yPos - 5, 5.2, color);
    ctx.fillStyle = skin.inkSoft;
    ctx.fillText(text, hdrRightX, yPos);
  };
  drawHeaderSunItem('sunrise', riseRange, riseColor, cardY + 42);
  drawHeaderSunItem('sunset', setRange, setColor, cardY + 68);
  ctx.restore();

  // Polar Chronometer Geometry (00:00 at top, 06:00 right, 12:00 bottom, 18:00 left)
  const cx = FULL_W / 2;
  const cy = cardY + 556;
  const outerR = 342;
  const innerR = 112;
  const hourAngle = (h) => ((h / 24) * Math.PI * 2) - Math.PI / 2;

  // Soft radial light glow inside the dial face
  const dialGlow = ctx.createRadialGradient(cx, cy, innerR * 0.4, cx, cy, outerR + 30);
  if (isNight) {
    dialGlow.addColorStop(0, 'rgba(251, 191, 36, 0.14)');
    dialGlow.addColorStop(0.55, 'rgba(56, 189, 248, 0.06)');
    dialGlow.addColorStop(1, 'transparent');
  } else {
    dialGlow.addColorStop(0, 'rgba(245, 158, 11, 0.14)');
    dialGlow.addColorStop(0.6, 'rgba(15, 95, 168, 0.05)');
    dialGlow.addColorStop(1, 'transparent');
  }
  ctx.fillStyle = dialGlow;
  ctx.beginPath();
  ctx.arc(cx, cy, outerR + 30, 0, Math.PI * 2);
  ctx.fill();

  // Astronomical Sunrise & Sunset Smooth Conic-Gradient Wedges + Summer/Winter boundary icons
  const drawSunWedge = (hStart, hEnd, rgb, alphaStart, alphaEnd, lineCol, edgeLabels = null) => {
    ctx.save();
    const aStart = hourAngle(hStart);
    const aEnd = hourAngle(hEnd);
    const spanFrac = Math.max(0.002, Math.min(1, (hEnd - hStart) / 24));
    if (typeof ctx.createConicGradient === 'function') {
      const grad = ctx.createConicGradient(aStart, cx, cy);
      grad.addColorStop(0, `rgba(${rgb}, ${alphaStart.toFixed(3)})`);
      grad.addColorStop(spanFrac, `rgba(${rgb}, ${alphaEnd.toFixed(3)})`);
      grad.addColorStop(1, `rgba(${rgb}, ${alphaEnd.toFixed(3)})`);
      ctx.beginPath();
      ctx.arc(cx, cy, outerR, aStart, aEnd);
      ctx.arc(cx, cy, innerR, aEnd, aStart, true);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
    } else {
      const slices = 24;
      const stepH = (hEnd - hStart) / slices;
      for (let i = 0; i < slices; i++) {
        const t = (i + 0.5) / slices;
        const alpha = alphaStart + (alphaEnd - alphaStart) * t;
        const a0 = hourAngle(hStart + i * stepH);
        const a1 = hourAngle(hStart + (i + 1) * stepH + 0.008);
        ctx.beginPath();
        ctx.arc(cx, cy, outerR, a0, a1);
        ctx.arc(cx, cy, innerR, a1, a0, true);
        ctx.closePath();
        ctx.fillStyle = `rgba(${rgb}, ${alpha.toFixed(3)})`;
        ctx.fill();
      }
    }

    ctx.strokeStyle = lineCol;
    ctx.lineWidth = 1.3;
    ctx.setLineDash([5, 5]);
    [hStart, hEnd].forEach((h) => {
      const a = hourAngle(h);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * innerR, cy + Math.sin(a) * innerR);
      ctx.lineTo(cx + Math.cos(a) * outerR, cy + Math.sin(a) * outerR);
      ctx.stroke();
    });
    ctx.setLineDash([]);

    if (edgeLabels && hEnd - hStart >= 0.75) {
      const [startGlyph, endGlyph] = edgeLabels;
      // Place tiny summer/winter vector icons in the empty 28px band between outerR (342) and hour numerals (370),
      // nudged cleanly away from integer hour numerals so they never crowd "07" / "19" etc.
      const iconR = outerR + 11;
      const hourStep = (Math.PI * 2) / 24;
      const nudgeAwayFromHour = (rawA, inwardDir) => {
        const hPos = (rawA + Math.PI / 2) / hourStep;
        const distToInt = Math.abs(hPos - Math.round(hPos));
        return distToInt < 0.24 ? rawA + inwardDir * 0.065 : rawA + inwardDir * 0.032;
      };
      const aS = nudgeAwayFromHour(hourAngle(hStart), 1);
      const aE = nudgeAwayFromHour(hourAngle(hEnd), -1);
      const glyphColor = (g) => {
        if (g === 'winter') return isNight ? 'rgba(147, 197, 253, 0.72)' : 'rgba(37, 99, 235, 0.58)';
        return isNight ? 'rgba(251, 191, 36, 0.72)' : 'rgba(180, 83, 9, 0.60)';
      };
      if (startGlyph) {
        drawSolarGlyph(startGlyph, cx + Math.cos(aS) * iconR, cy + Math.sin(aS) * iconR, 4.4, glyphColor(startGlyph));
      }
      if (endGlyph) {
        drawSolarGlyph(endGlyph, cx + Math.cos(aE) * iconR, cy + Math.sin(aE) * iconR, 4.4, glyphColor(endGlyph));
      }
    }
    ctx.restore();
  };

  const ensureWedgeSpan = (lo, hi, minSpanH = 1 / 3) => {
    if (hi - lo >= minSpanH) return [lo, hi];
    const mid = (lo + hi) * 0.5;
    return [mid - minSpanH * 0.5, mid + minSpanH * 0.5];
  };
  const [riseWedgeLo, riseWedgeHi] = ensureWedgeSpan(sunBounds.minSunrise, sunBounds.maxSunrise);
  const [setWedgeLo, setWedgeHi] = ensureWedgeSpan(sunBounds.minSunset, sunBounds.maxSunset);
  const northHemi = avgLat >= 0;
  const riseEdgeLabels = sunBounds.maxSunrise - sunBounds.minSunrise >= 0.75
    ? (northHemi ? ['summer', 'winter'] : ['winter', 'summer'])
    : null;
  const setEdgeLabels = sunBounds.maxSunset - sunBounds.minSunset >= 0.75
    ? (northHemi ? ['winter', 'summer'] : ['summer', 'winter'])
    : null;

  drawSunWedge(
    riseWedgeLo,
    riseWedgeHi,
    isNight ? '251, 191, 36' : '217, 119, 6',
    isNight ? 0.22 : 0.20,
    isNight ? 0.06 : 0.05,
    isNight ? 'rgba(251, 191, 36, 0.48)' : 'rgba(180, 83, 9, 0.44)',
    riseEdgeLabels,
  );
  drawSunWedge(
    setWedgeLo,
    setWedgeHi,
    isNight ? '129, 140, 248' : '71, 85, 105',
    isNight ? 0.06 : 0.05,
    isNight ? 0.22 : 0.19,
    isNight ? 'rgba(129, 140, 248, 0.48)' : 'rgba(71, 85, 105, 0.42)',
    setEdgeLabels,
  );

  // Concentric Polar Grid Rings & 24 Radial Hour Spokes
  const gridStroke = isNight ? 'rgba(148, 163, 184, 0.14)' : 'rgba(19, 32, 44, 0.17)';
  const ringSteps = [innerR, innerR + (outerR - innerR) * 0.33, innerR + (outerR - innerR) * 0.66, outerR];
  ringSteps.forEach((r, idx) => {
    ctx.strokeStyle = idx === 3
      ? (isNight ? 'rgba(148, 163, 184, 0.28)' : 'rgba(19, 32, 44, 0.32)')
      : gridStroke;
    ctx.lineWidth = idx === 3 ? 1.5 : 1;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  });

  for (let h = 0; h < 24; h++) {
    const a = hourAngle(h);
    const isMajor = h % 3 === 0;
    ctx.strokeStyle = isMajor
      ? (isNight ? 'rgba(148, 163, 184, 0.20)' : 'rgba(19, 32, 44, 0.22)')
      : (isNight ? 'rgba(148, 163, 184, 0.08)' : 'rgba(19, 32, 44, 0.11)');
    ctx.lineWidth = isMajor ? 1.2 : 0.8;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * innerR, cy + Math.sin(a) * innerR);
    ctx.lineTo(cx + Math.cos(a) * outerR, cy + Math.sin(a) * outerR);
    ctx.stroke();

    // 24-hour perimeter numerals
    const labelR = outerR + 28;
    const lx = cx + Math.cos(a) * labelR;
    const ly = cy + Math.sin(a) * labelR;
    ctx.font = isMajor ? `800 20px ${FONT_MONO}` : `600 15px ${FONT_MONO}`;
    ctx.fillStyle = isMajor ? skin.ink : (isNight ? skin.inkMute : 'rgba(19, 32, 44, 0.70)');
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(h).padStart(2, '0'), lx, ly);
  }

  // Smooth Polar Activity Density Wave (outer envelope inside dial)
  if (histTotal > 0) {
    const smoothed = hist.map((_, h) => (
      (hist[(h + 23) % 24] || 0) * 0.25 + (hist[h] || 0) * 0.5 + (hist[(h + 1) % 24] || 0) * 0.25
    ));
    const maxSmooth = Math.max(0.5, ...smoothed);
    const wavePts = [];
    const stepsPerHour = 3;
    for (let i = 0; i < 24 * stepsPerHour; i++) {
      const hFloat = i / stepsPerHour;
      const h0 = Math.floor(hFloat) % 24;
      const h1 = (h0 + 1) % 24;
      const frac = hFloat - Math.floor(hFloat);
      const val = smoothed[h0] * (1 - frac) + smoothed[h1] * frac;
      const norm = val / maxSmooth;
      const r = innerR + 18 + norm * (outerR - innerR - 22);
      const a = hourAngle(hFloat + 0.5);
      wavePts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
    }
    ctx.save();
    ctx.beginPath();
    wavePts.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.closePath();
    ctx.fillStyle = isNavy
      ? 'rgba(123, 150, 191, 0.14)'
      : (isNight ? 'rgba(52, 211, 153, 0.08)' : 'rgba(14, 124, 102, 0.085)');
    ctx.fill();
    ctx.strokeStyle = isNavy
      ? 'rgba(123, 150, 191, 0.36)'
      : (isNight ? 'rgba(148, 163, 184, 0.26)' : 'rgba(14, 124, 102, 0.28)');
    ctx.lineWidth = 1.4;
    ctx.setLineDash([5, 5]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  // Concentric Real Track Time-Arcs (startHour -> endHour) using unified 4-tier distance palette
  const arcMinR = innerR + 14;
  const arcMaxR = outerR - 14;
  const arcGap = totalRingCount > 1 ? (arcMaxR - arcMinR) / (totalRingCount - 1) : 0;
  const arcWidth = Math.max(2.6, Math.min(8.0, totalRingCount > 1 ? arcGap * 0.62 : 8));

  /** @type {{ x: number, y: number, r: number, ang: number, color: string } | null} */
  let earlyDot = null;
  /** @type {{ x: number, y: number, r: number, ang: number, color: string } | null} */
  let lateDot = null;
  /** @type {{ x: number, y: number, r: number, ang: number, color: string } | null} */
  let overnightDot = null;

  const [sL0, sL1, sL2, sL3] = tierLabels();
  const solarDistTiers = isNavy
    ? [
      { label: sL0, color: '#7B96BF' },
      { label: sL1, color: '#DFA06E' },
      { label: sL2, color: '#F5A623' },
      { label: sL3, color: '#FB5B7A' },
    ]
    : isNight
      ? [
        { label: sL0, color: '#6495c2' },
        { label: sL1, color: '#38d39f' },
        { label: sL2, color: '#fbbf24' },
        { label: sL3, color: '#fb7185' },
      ]
      : [
        { label: sL0, color: '#5b7a96' },
        { label: sL1, color: '#0e7c66' },
        { label: sL2, color: '#0f5fa8' },
        { label: sL3, color: '#e84a27' },
      ];
  const resolveSolarTier = (tr) => {
    const km = (tr.distanceMeters || 0) / 1000;
    if (km >= 26) return solarDistTiers[3];
    if (km >= 18) return solarDistTiers[2];
    if (km >= 10) return solarDistTiers[1];
    return solarDistTiers[0];
  };

  placedArcs.forEach(({ tr, sH, eH, ringIdx }) => {
    const r = totalRingCount > 1 ? arcMinR + ringIdx * arcGap : (arcMinR + arcMaxR) * 0.5;
    const tier = resolveSolarTier(tr);
    const arcColor = tier.color;
    const isEpic = ((tr.distanceMeters || 0) / 1000) >= 26 || tr === ds.hardestTrack;

    // Per-track real sunrise & sunset micro-dots on this track's own orbit ring (boundary extremes accented)
    const denseArcs = placedArcs.length >= 16;
    const starR = denseArcs ? 1.8 : 2.3;
    if (Number.isFinite(tr.localSunriseHour)) {
      const aRise = hourAngle(tr.localSunriseHour);
      const rx = cx + Math.cos(aRise) * r;
      const ry = cy + Math.sin(aRise) * r;
      const isExtreme = Math.abs(tr.localSunriseHour - sunBounds.minSunrise) < 0.006
        || Math.abs(tr.localSunriseHour - sunBounds.maxSunrise) < 0.006;
      ctx.save();
      if (isExtreme) {
        ctx.fillStyle = isNight ? 'rgba(251, 191, 36, 0.28)' : 'rgba(180, 83, 9, 0.22)';
        ctx.beginPath();
        ctx.arc(rx, ry, 5.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = isNight ? 'rgba(251, 191, 36, 0.96)' : 'rgba(180, 83, 9, 0.92)';
        ctx.beginPath();
        ctx.arc(rx, ry, 3.0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = isNight
          ? `rgba(251, 191, 36, ${denseArcs ? '0.56' : '0.72'})`
          : `rgba(180, 83, 9, ${denseArcs ? '0.46' : '0.62'})`;
        ctx.beginPath();
        ctx.arc(rx, ry, starR, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    if (Number.isFinite(tr.localSunsetHour)) {
      const aSet = hourAngle(tr.localSunsetHour);
      const sx = cx + Math.cos(aSet) * r;
      const sy = cy + Math.sin(aSet) * r;
      const isExtreme = Math.abs(tr.localSunsetHour - sunBounds.minSunset) < 0.006
        || Math.abs(tr.localSunsetHour - sunBounds.maxSunset) < 0.006;
      ctx.save();
      if (isExtreme) {
        ctx.fillStyle = isNight ? 'rgba(165, 180, 252, 0.30)' : 'rgba(71, 85, 105, 0.22)';
        ctx.beginPath();
        ctx.arc(sx, sy, 5.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = isNight ? 'rgba(199, 210, 254, 0.96)' : 'rgba(51, 65, 85, 0.92)';
        ctx.beginPath();
        ctx.arc(sx, sy, 3.0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = isNight
          ? `rgba(165, 180, 252, ${denseArcs ? '0.56' : '0.72'})`
          : `rgba(71, 85, 105, ${denseArcs ? '0.44' : '0.58'})`;
        ctx.beginPath();
        ctx.arc(sx, sy, starR, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    const aStart = hourAngle(sH);
    const aEnd = hourAngle(eH);

    ctx.save();
    if (isNight && isEpic) {
      ctx.shadowColor = arcColor;
      ctx.shadowBlur = Math.min(8, arcWidth * 1.4);
    }
    ctx.strokeStyle = arcColor;
    ctx.lineWidth = arcWidth;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, r, aStart, aEnd);
    ctx.stroke();
    ctx.restore();

    if (tr === early) {
      const aEarly = hourAngle(tr.localStartHour);
      earlyDot = { x: cx + Math.cos(aEarly) * r, y: cy + Math.sin(aEarly) * r, r, ang: aEarly, color: arcColor };
    }
    if (tr === late) {
      const aLate = hourAngle(tr.localEndHour);
      lateDot = { x: cx + Math.cos(aLate) * r, y: cy + Math.sin(aLate) * r, r, ang: aLate, color: arcColor };
    }
    if (tr === overnight) {
      const aOver = hourAngle(tr.localStartHour);
      overnightDot = { x: cx + Math.cos(aOver) * r, y: cy + Math.sin(aOver) * r, r, ang: aOver, color: arcColor };
    }
  });

  // Unified circular chronometer badge for dial endpoints & bottom card icons (consistent across Night / Navy / Glacier)
  const drawEndpointBadge = (kind, gx, gy, r, color, { withAura = false } = {}) => {
    ctx.save();
    const badgeFill = isNavy ? '#0E1E3C' : (isNight ? '#0A1222' : '#FFFFFF');
    if (withAura) {
      if (isNight) {
        const aura = ctx.createRadialGradient(gx, gy, r * 0.5, gx, gy, r * 1.9);
        aura.addColorStop(0, `${color}44`);
        aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = aura;
        ctx.beginPath();
        ctx.arc(gx, gy, r * 1.9, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(15, 35, 58, 0.13)';
        ctx.beginPath();
        ctx.arc(gx, gy + 0.8, r + 1.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Crisp circular jewel base + semantic border
    ctx.beginPath();
    ctx.arc(gx, gy, r, 0, Math.PI * 2);
    ctx.fillStyle = badgeFill;
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = r >= 7 ? 1.8 : 1.4;
    ctx.stroke();

    // Centered internal micro-glyph (completely enclosed inside the circle so arcs never pierce it)
    ctx.fillStyle = color;
    if (kind === 'early') {
      ctx.beginPath();
      ctx.arc(gx, gy, r * 0.44, 0, Math.PI * 2);
      ctx.fill();
      if (r >= 7 && isNight) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
        ctx.beginPath();
        ctx.arc(gx, gy, r * 0.16, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (kind === 'late') {
      const s = r * 0.52;
      ctx.beginPath();
      ctx.moveTo(gx, gy - s);
      ctx.lineTo(gx + s, gy);
      ctx.lineTo(gx, gy + s);
      ctx.lineTo(gx - s, gy);
      ctx.closePath();
      ctx.fill();
    } else if (kind === 'overnight') {
      const mr = r * 0.56;
      const mx = gx - r * 0.04;
      ctx.beginPath();
      ctx.arc(mx, gy, mr, 0.32 * Math.PI, 1.68 * Math.PI, false);
      ctx.arc(mx + mr * 0.46, gy - mr * 0.12, mr * 0.78, 1.56 * Math.PI, 0.44 * Math.PI, true);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  };

  const earlyIconColor = isNavy ? '#F5A623' : (isNight ? '#fbbf24' : '#d97706');
  const lateIconColor = isNavy ? '#7CB8FF' : (isNight ? '#93c5fd' : '#0f5fa8');
  const overnightIconColor = isNavy ? '#68D3B8' : (isNight ? '#38d39f' : '#0e7c66');
  if (early && earlyDot) {
    drawEndpointBadge('early', earlyDot.x, earlyDot.y, 7.6, earlyIconColor, { withAura: true });
  }
  if (late && lateDot) {
    drawEndpointBadge('late', lateDot.x, lateDot.y, 7.6, lateIconColor, { withAura: true });
  }
  if (overnight && overnightDot && overnight !== early && overnight !== late) {
    drawEndpointBadge('overnight', overnightDot.x, overnightDot.y, 7.6, overnightIconColor, { withAura: true });
  }

  // Center Precision Medallion
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
  ctx.fillStyle = isNavy ? '#0F1F3E' : (isNight ? '#0e172a' : '#f4f8fb');
  ctx.fill();
  ctx.strokeStyle = isNight ? 'rgba(148, 163, 184, 0.28)' : 'rgba(30, 41, 59, 0.18)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  const totalHours = ((ds.totalMovingSeconds || 0) / 3600);
  const centerVal = totalHours >= 1 ? `${totalHours.toFixed(1)}h` : `${ds.tripCount}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 44px ${FONT_MONO}`;
  ctx.fillStyle = skin.ink;
  ctx.fillText(centerVal, cx, cy - 12);
  ctx.font = `600 18px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkMute;
  ctx.fillText(zh ? '全年活跃分布' : 'ACTIVE HOURS', cx, cy + 28);
  ctx.restore();

  // Bottom Centered 4-Tier Distance Legend Pill (unified with Cover & Rhythm cards)
  const legPillW = 472;
  const legPillH = 44;
  const legPillX = cx - legPillW / 2;
  const legPillY = cardY + cardH - 68;
  ctx.save();
  drawRoundedRect(ctx, legPillX, legPillY, legPillW, legPillH, 22);
  ctx.fillStyle = isNight ? 'rgba(255, 255, 255, 0.05)' : 'rgba(30, 41, 59, 0.045)';
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.font = `600 15px ${FONT_MONO}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  const itemGap = 24;
  const itemWidths = solarDistTiers.map((dl) => 11 + 8 + ctx.measureText(dl.label).width);
  const totalLegW = itemWidths.reduce((a, b) => a + b, 0) + itemGap * (solarDistTiers.length - 1);
  let curLegX = cx - totalLegW / 2;
  const sy0 = legPillY + legPillH / 2;
  solarDistTiers.forEach((dl, idx) => {
    ctx.fillStyle = dl.color;
    ctx.beginPath();
    ctx.arc(curLegX + 5.5, sy0, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = skin.inkSoft;
    ctx.fillText(dl.label, curLegX + 19, sy0 + 0.5);
    curLegX += itemWidths[idx] + itemGap;
  });
  ctx.restore();
  ctx.restore();

  // Bottom 3-Column Swiss Telemetry Cards (aligned to Swiss grid, zero cheesy quotes)
  const bY = 1462;
  const bGap = 16;
  const bW = (contentW - bGap * 2) / 3;
  const bH = 232;

  const bottomCells = [
    {
      label: zh ? '最早出发' : 'EARLIEST START',
      icon: 'early',
      iconColor: earlyIconColor,
      val: early ? fmtClockHour(early.localStartHour) : '--:--',
      sub1: early ? trackTitle(early, zh) : (zh ? '暂无记录' : 'No data'),
      sub2: early?.preDawnMinutes > 0
        ? (zh ? `日出前 ${fmtMinSpan(early.preDawnMinutes, true)}` : `${fmtMinSpan(early.preDawnMinutes, false)} pre-dawn`)
        : (early ? fmtDateShort(early.startTime, zh) : ''),
      color: skin.gold,
    },
    {
      label: zh ? '最晚结束' : 'LATEST FINISH',
      icon: 'late',
      iconColor: lateIconColor,
      val: late ? fmtClockHour(late.localEndHour) : '--:--',
      sub1: late ? trackTitle(late, zh) : (zh ? '暂无记录' : 'No data'),
      sub2: late?.afterDuskMinutes > 0
        ? (zh ? `日落后 ${fmtMinSpan(late.afterDuskMinutes, true)}` : `${fmtMinSpan(late.afterDuskMinutes, false)} after-dusk`)
        : (late ? fmtDateShort(late.endTime, zh) : ''),
      color: lateIconColor,
    },
    {
      label: zh ? '活跃高峰' : 'PEAK WINDOW',
      icon: overnightCount > 0 ? 'overnight' : null,
      iconColor: overnightIconColor,
      val: histTotal > 0 ? `${String(bestWinStart).padStart(2, '0')}–${String(peakEndH).padStart(2, '0')}h` : '--',
      sub1: daylightPct !== null
        ? (zh ? `日照占比 ${daylightPct}%` : `Daylight ${daylightPct}%`)
        : (zh ? '日照占比 --' : 'Daylight --'),
      sub2: overnightCount > 0 && overnight
        ? (overnightCount === 1
          ? (zh ? `跨夜 · ${trackTitle(overnight, zh)}` : `Overnight · ${trackTitle(overnight, zh)}`)
          : (zh ? `${overnightCount} 次跨夜 · ${trackTitle(overnight, zh)}` : `${overnightCount} overnight · ${trackTitle(overnight, zh)}`))
        : (avgEndH !== null ? (zh ? `均 ${fmtClockHour(avgEndH)} 结束` : `Avg end ${fmtClockHour(avgEndH)}`) : ''),
      color: solarDistTiers[1].color,
    },
  ];

  bottomCells.forEach((cell, idx) => {
    const bx = padX + idx * (bW + bGap);
    ctx.save();
    drawRoundedRect(ctx, bx, bY, bW, bH, 22);
    ctx.fillStyle = isNavy ? 'rgba(19, 37, 72, 0.84)' : (isNight ? 'rgba(11, 18, 34, 0.80)' : 'rgba(250, 253, 255, 0.88)');
    ctx.fill();
    ctx.strokeStyle = skin.cardBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Crisp left vertical color accent bar
    drawRoundedRect(ctx, bx + 14, bY + 26, 4.5, bH - 52, 2.2);
    ctx.fillStyle = cell.color;
    ctx.fill();

    ctx.font = `700 18px ${FONT_SANS}`;
    ctx.fillStyle = skin.inkMute;
    if (cell.icon && idx < 2) {
      drawEndpointBadge(cell.icon, bx + 39, bY + 40, 6.2, cell.iconColor || cell.color);
      ctx.fillText(cell.label, bx + 53, bY + 46);
    } else {
      ctx.fillText(cell.label, bx + 32, bY + 46);
    }

    ctx.font = `800 44px ${FONT_MONO}`;
    ctx.fillStyle = skin.ink;
    ctx.fillText(cell.val, bx + 32, bY + 114);

    ctx.font = `700 20px ${FONT_SANS}`;
    ctx.fillStyle = skin.inkSoft;
    ctx.fillText(truncateText(ctx, cell.sub1, bW - 50), bx + 32, bY + 162);

    if (cell.sub2) {
      ctx.font = `600 17px ${FONT_MONO}`;
      ctx.fillStyle = skin.inkMute;
      if (cell.icon === 'overnight') {
        drawEndpointBadge('overnight', bx + 39, bY + 192, 6.0, cell.iconColor || cell.color);
        ctx.fillText(truncateText(ctx, cell.sub2, bW - 70), bx + 52, bY + 198);
      } else {
        ctx.fillText(truncateText(ctx, cell.sub2, bW - 50), bx + 32, bY + 198);
      }
    }
    ctx.restore();
  });
}

// ---------------------------------------------------------------------------
// Card 7: Heart Rate (optional, auto-unlocked when HR exists, 9:16)
// ---------------------------------------------------------------------------
function fmtHeartBeats(beats, zh) {
  if (!Number.isFinite(beats) || beats <= 0) return '--';
  if (zh) {
    if (beats >= 100000000) return `${(beats / 100000000).toFixed(2)} 亿次`;
    if (beats >= 10000) return `${(beats / 10000).toFixed(1)} 万次`;
    return `${Math.round(beats).toLocaleString()} 次`;
  }
  if (beats >= 1000000) return `${(beats / 1000000).toFixed(2)}M`;
  if (beats >= 1000) return `${(beats / 1000).toFixed(1)}k`;
  return Math.round(beats).toLocaleString();
}

function fmtZoneHoursShort(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return '0m';
  if (sec < 3600) return `${Math.max(1, Math.round(sec / 60))}m`;
  const h = sec / 3600;
  return h >= 10 ? `${h.toFixed(0)}h` : `${h.toFixed(1)}h`;
}

function drawHrEleSparkline(ctx, skin, profile, x, y, w, h) {
  if (!Array.isArray(profile) || profile.length < 2) return;
  const n = profile.length;
  const padY = 6;
  const innerH = Math.max(8, h - padY * 2);

  const eleStroke = skin.id === 'swiss'
    ? 'rgba(71, 85, 105, 0.48)'
    : skin.id === 'navy'
      ? 'rgba(148, 170, 203, 0.52)'
      : 'rgba(203, 213, 225, 0.45)';
  const eleFill = skin.id === 'swiss'
    ? 'rgba(71, 85, 105, 0.11)'
    : skin.id === 'navy'
      ? 'rgba(148, 170, 203, 0.12)'
      : 'rgba(203, 213, 225, 0.10)';

  // 1. Elevation silhouette (optional when track has elevation)
  let eleMin = Infinity;
  let eleMax = -Infinity;
  let eleCount = 0;
  for (const pt of profile) {
    if (Number.isFinite(pt.ele)) {
      if (pt.ele < eleMin) eleMin = pt.ele;
      if (pt.ele > eleMax) eleMax = pt.ele;
      eleCount += 1;
    }
  }

  ctx.save();
  if (eleCount >= 2 && eleMax > eleMin) {
    const eleSpan = eleMax - eleMin;
    /** @type {Array<[number, number]>} */
    const elePts = [];
    for (let i = 0; i < n; i++) {
      const e = profile[i].ele;
      if (!Number.isFinite(e)) continue;
      const px = x + (i / (n - 1)) * w;
      const norm = 0.08 + ((e - eleMin) / eleSpan) * 0.84;
      const py = y + padY + (1 - norm) * innerH;
      elePts.push([px, py]);
    }
    if (elePts.length >= 2) {
      const baseY = y + h - 2;
      ctx.beginPath();
      ctx.moveTo(elePts[0][0], baseY);
      for (const [px, py] of elePts) ctx.lineTo(px, py);
      ctx.lineTo(elePts[elePts.length - 1][0], baseY);
      ctx.closePath();
      ctx.fillStyle = eleFill;
      ctx.fill();

      ctx.beginPath();
      elePts.forEach(([px, py], idx) => {
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.strokeStyle = eleStroke;
      ctx.globalAlpha = 0.72;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  // 2. Heart rate foreground line + peak glow dot
  let hrMin = Infinity;
  let hrMax = -Infinity;
  let peakIdx = 0;
  for (let i = 0; i < n; i++) {
    const v = profile[i].hr;
    if (!Number.isFinite(v)) continue;
    if (v < hrMin) hrMin = v;
    if (v > hrMax) {
      hrMax = v;
      peakIdx = i;
    }
  }
  if (Number.isFinite(hrMin) && Number.isFinite(hrMax)) {
    const hrSpan = hrMax - hrMin;
    /** @type {Array<[number, number]>} */
    const hrPts = [];
    let peakPt = null;
    for (let i = 0; i < n; i++) {
      const v = profile[i].hr;
      if (!Number.isFinite(v)) continue;
      const px = x + (i / (n - 1)) * w;
      const norm = hrSpan > 1 ? 0.10 + ((v - hrMin) / hrSpan) * 0.84 : 0.52;
      const py = y + padY + (1 - norm) * innerH;
      hrPts.push([px, py]);
      if (i === peakIdx) peakPt = [px, py];
    }
    if (hrPts.length >= 2) {
      ctx.beginPath();
      hrPts.forEach(([px, py], idx) => {
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.strokeStyle = skin.danger;
      ctx.lineWidth = 2.8;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();

      if (peakPt) {
        ctx.beginPath();
        ctx.arc(peakPt[0], peakPt[1], 7, 0, Math.PI * 2);
        ctx.fillStyle = skin.danger;
        ctx.globalAlpha = 0.26;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.arc(peakPt[0], peakPt[1], 3.5, 0, Math.PI * 2);
        ctx.fillStyle = skin.danger;
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

const HR_DOT_DIGITS = {
  0: ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  1: ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  2: ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  3: ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  4: ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  5: ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  6: ['01110', '10000', '11110', '10001', '10001', '10001', '01110'],
  7: ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  8: ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  9: ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
};

function drawDotMatrixNumber(ctx, skin, text, x, topY, pitch = 16, digitGap = 20, opts = {}) {
  const chars = String(text || '--').split('');
  const cols = 5;
  const rows = 7;
  const offColor = skin.id === 'swiss'
    ? 'rgba(19, 32, 44, 0.085)'
    : skin.id === 'navy'
      ? 'rgba(148, 170, 203, 0.11)'
      : 'rgba(255, 255, 255, 0.065)';
  const topColor = opts.topColor || skin.gold || '#fbbf24';
  const botColor = opts.botColor || skin.danger;
  const enableGlow = opts.glow !== undefined ? opts.glow : true;

  ctx.save();
  for (let d = 0; d < chars.length; d++) {
    const grid = HR_DOT_DIGITS[chars[d]] || HR_DOT_DIGITS['-'];
    const ox = x + d * (cols * pitch + digitGap);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cx = ox + c * pitch + pitch * 0.42;
        const cy = topY + r * pitch + pitch * 0.42;
        const on = grid[r][c] === '1';
        ctx.beginPath();
        if (on) {
          const col = r <= 2 ? topColor : botColor;
          ctx.fillStyle = col;
          if (enableGlow && skin.isDark) {
            ctx.shadowColor = col;
            ctx.shadowBlur = Math.max(4, pitch * 0.5);
          }
          ctx.arc(cx, cy, pitch * 0.37, 0, Math.PI * 2);
          ctx.fill();
          ctx.shadowBlur = 0;
        } else {
          ctx.fillStyle = offColor;
          ctx.arc(cx, cy, pitch * 0.22, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }
  ctx.restore();
  return chars.length * (cols * pitch + digitGap) - digitGap;
}

function drawHeartCard(ctx, skin, ds, { zh }) {
  drawTopoBackground(ctx, skin, 6);
  const hr = ds.hrStats;
  const padX = 56;
  const contentW = FULL_W - padX * 2;
  const rightX = padX + contentW;

  const pal = skin.id === 'swiss'
    ? {
      heroTop: '#f05a3a',
      heroBot: '#c82814',
      beats: skin.ink,
      zones: ['#94a3b8', '#64748b', '#475569', '#ea6a4f', '#d9381e'],
      eleLegend: 'rgba(71, 85, 105, 0.65)',
      z4Col: '#c2410c',
      flatCol: '#334155',
      downCol: '#64748b',
    }
    : skin.id === 'navy'
      ? {
        heroTop: '#ff9cb0',
        heroBot: '#FB5B7A',
        beats: skin.ink,
        zones: ['#4a638a', '#647EA3', '#8ca4c7', '#fb839a', '#FB5B7A'],
        eleLegend: 'rgba(148, 170, 203, 0.72)',
        z4Col: '#fca5b7',
        flatCol: '#E6ECF5',
        downCol: '#94AACB',
      }
      : {
        heroTop: '#ff8da3',
        heroBot: '#f43f5e',
        beats: skin.ink,
        zones: ['#475569', '#64748b', '#94a3b8', '#fb7185', '#f43f5e'],
        eleLegend: 'rgba(203, 213, 225, 0.62)',
        z4Col: '#fda4af',
        flatCol: '#e2e8f0',
        downCol: '#94a3b8',
      };
  const zoneColors = pal.zones;
  const zoneNames = zh
    ? ['轻松恢复', '耐力燃脂', '有氧巡航', '阈值爬升', '极限冲刺']
    : ['Recovery', 'Endurance', 'Aerobic', 'Threshold', 'Peak'];

  // 1. Top Hero: Framed LED Dot-Matrix Panel + Annual Total Beats + Peak Track Telemetry
  ctx.save();
  const maxHrText = String(hr.maxHr || '--');
  const screenBg = skin.id === 'swiss'
    ? 'rgba(225, 236, 244, 0.78)'
    : skin.id === 'navy'
      ? 'rgba(8, 17, 36, 0.72)'
      : 'rgba(4, 8, 15, 0.70)';
  const panelY = 132;
  const panelH = 142;
  const panelW = 508;
  drawRoundedRect(ctx, padX, panelY, panelW, panelH, 24);
  ctx.fillStyle = screenBg;
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const dotTopY = panelY + 20;
  const dotW = drawDotMatrixNumber(ctx, skin, maxHrText, padX + 28, dotTopY, 15, 18, {
    topColor: pal.heroTop,
    botColor: pal.heroBot,
    glow: true,
  });

  const labelX = padX + 28 + dotW + 24;
  ctx.font = `700 17px ${FONT_MONO}`;
  ctx.fillStyle = skin.danger;
  ctx.fillText('PEAK LED', labelX, panelY + 58);
  ctx.font = `800 36px ${FONT_MONO}`;
  ctx.fillStyle = skin.ink;
  ctx.fillText('BPM', labelX, panelY + 104);
  ctx.font = `600 19px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkMute;
  ctx.fillText(zh ? '年度峰值' : 'YEAR PEAK', labelX + 74, panelY + 102);

  // Right-aligned summary KPI (Total Heartbeats when timed, else Avg HR)
  const hasTimed = (hr.totalDurationSeconds || 0) > 0 && (hr.totalBeats || 0) > 0;
  ctx.textAlign = 'right';
  ctx.font = `600 20px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkMute;
  ctx.fillText(
    hasTimed ? (zh ? '年度山野总心跳' : 'TOTAL HEARTBEATS') : (zh ? '年度平均心率' : 'AVERAGE HR'),
    rightX,
    166,
  );
  ctx.font = `800 48px ${FONT_SANS}`;
  ctx.fillStyle = pal.beats;
  ctx.fillText(
    hasTimed ? fmtHeartBeats(hr.totalBeats, zh) : `${hr.avgHr || '--'} bpm`,
    rightX,
    224,
  );
  const covParts = [
    zh ? `${hr.trackCount}/${ds.trackCount} 趟含心率` : `${hr.trackCount}/${ds.trackCount} tracks`,
  ];
  if (hasTimed) covParts.push(fmtZoneHoursShort(hr.totalDurationSeconds));
  ctx.font = `600 21px ${FONT_MONO}`;
  ctx.fillStyle = skin.inkSoft;
  ctx.fillText(covParts.join(' · '), rightX, 264);
  ctx.textAlign = 'left';

  // Peak track real telemetry line (track name + date + distance/ele/grade/time at peak moment)
  const infoY = 322;
  const moment = hr.maxHrMoment;
  const peakName = hr.maxHrTrack ? trackTitle(hr.maxHrTrack, zh) : (zh ? '年度极限心跳瞬间' : 'PEAK HEART RATE MOMENT');
  ctx.font = `700 26px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  const clampedName = truncateText(ctx, peakName, 360);
  ctx.fillText(clampedName, padX, infoY);
  const nameW = ctx.measureText(clampedName).width;

  const detailParts = [];
  if (hr.maxHrTrack?.startTime) {
    const dStr = fmtDateShort(hr.maxHrTrack.startTime, zh);
    if (dStr) detailParts.push(dStr);
  }
  if (moment && Number.isFinite(moment.distanceMeters) && moment.distanceMeters > 0) {
    detailParts.push(zh ? `第 ${fmtDist(moment.distanceMeters)}` : `@ ${fmtDist(moment.distanceMeters)}`);
  }
  if (moment && Number.isFinite(moment.ele)) {
    detailParts.push(zh ? `海拔 ${fmtEle(moment.ele)}` : `Elev ${fmtEle(moment.ele)}`);
  }
  if (moment && Number.isFinite(moment.grade) && Math.abs(moment.grade) >= 0.02) {
    const pct = Math.round(moment.grade * 100);
    const sign = pct > 0 ? '+' : '';
    detailParts.push(`${sign}${pct}%`);
  }
  if (moment && Number.isFinite(moment.localHour)) {
    detailParts.push(fmtClockHour(moment.localHour));
  }
  if (detailParts.length > 0) {
    const suffix = ` · ${detailParts.join(' · ')}`;
    ctx.font = `600 20px ${FONT_SANS}`;
    ctx.fillStyle = skin.inkSoft;
    ctx.fillText(truncateText(ctx, suffix, Math.max(120, contentW - nameW - 6)), padX + nameW + 4, infoY - 1);
  }
  ctx.restore();

  // 2. Upper Card: 5-Zone Heart Rate Intensity Distribution
  const zCardY = 360;
  const zCardH = 420;
  ctx.save();
  drawRoundedRect(ctx, padX, zCardY, contentW, zCardH, 26);
  ctx.fillStyle = skin.cardBg;
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.font = `700 24px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  ctx.fillText(zh ? '心率强度区间分布' : 'HEART RATE ZONES', padX + 32, zCardY + 52);

  ctx.textAlign = 'right';
  ctx.font = `700 22px ${FONT_MONO}`;
  ctx.fillStyle = skin.danger;
  const hiDur = hasTimed && hr.highIntensitySeconds > 0 ? ` · ${fmtZoneHoursShort(hr.highIntensitySeconds)}` : '';
  ctx.fillText(
    zh ? `高强度 Z4+Z5 · ${hr.highIntensityPct ?? 0}%${hiDur}` : `Z4+Z5 · ${hr.highIntensityPct ?? 0}%${hiDur}`,
    rightX - 32,
    zCardY + 52,
  );
  ctx.textAlign = 'left';

  const zones = Array.isArray(hr.zones) ? hr.zones : [];
  const maxZonePct = Math.max(45, ...zones.map((z) => z.pct || 0));
  const barX = padX + 332;
  const barW = hasTimed ? 378 : 478;
  const barH = 18;
  const pctX = hasTimed ? rightX - 134 : rightX - 32;
  const durX = rightX - 32;

  zones.forEach((z, idx) => {
    const rowY = zCardY + 114 + idx * 62;
    const zColor = zoneColors[idx] || skin.accent;
    const rangeStr = z.minBpm === null
      ? `<${(z.maxBpm || 0) + 1}`
      : z.maxBpm === null
        ? `≥${z.minBpm}`
        : `${z.minBpm}–${z.maxBpm}`;

    ctx.font = `800 24px ${FONT_MONO}`;
    ctx.fillStyle = zColor;
    ctx.fillText(z.id, padX + 32, rowY);

    ctx.font = `600 22px ${FONT_SANS}`;
    ctx.fillStyle = skin.ink;
    ctx.fillText(zoneNames[idx] || z.id, padX + 86, rowY);

    ctx.font = `600 18px ${FONT_MONO}`;
    ctx.fillStyle = skin.inkMute;
    ctx.fillText(rangeStr, padX + 206, rowY - 1);

    // Segmented LED bar (echoes top LED dot-matrix language)
    const barY = rowY - 15;
    const cellCount = hasTimed ? 24 : 30;
    const cellGap = 5;
    const cellW = (barW - (cellCount - 1) * cellGap) / cellCount;
    const litCells = (z.pct || 0) > 0
      ? Math.max(1, Math.min(cellCount, Math.round(((z.pct || 0) / maxZonePct) * cellCount)))
      : 0;
    const cellOffColor = skin.id === 'swiss'
      ? 'rgba(19, 32, 44, 0.09)'
      : skin.id === 'navy'
        ? 'rgba(148, 170, 203, 0.12)'
        : 'rgba(255, 255, 255, 0.075)';
    for (let c = 0; c < cellCount; c++) {
      drawRoundedRect(ctx, barX + c * (cellW + cellGap), barY, cellW, barH, 4);
      ctx.fillStyle = c < litCells ? zColor : cellOffColor;
      ctx.fill();
    }

    ctx.textAlign = 'right';
    ctx.font = `800 24px ${FONT_MONO}`;
    ctx.fillStyle = skin.ink;
    ctx.fillText(`${z.pct || 0}%`, pctX, rowY);

    if (hasTimed) {
      ctx.font = `600 20px ${FONT_MONO}`;
      ctx.fillStyle = skin.inkMute;
      ctx.fillText(fmtZoneHoursShort(z.seconds), durX, rowY);
    }
    ctx.textAlign = 'left';
  });
  ctx.restore();

  // 3. Middle Card: High-Load Tracks Table (Top 5) + Synchronized HR/Elevation Sparklines
  const topTracks = Array.isArray(hr.topTracks) ? hr.topTracks.slice(0, 5) : [];
  const tCardY = 806;
  const tHeaderH = 92;
  const tRowH = 112;
  const tCardH = Math.max(240, tHeaderH + Math.max(1, topTracks.length) * tRowH + 16);
  const sparkX = padX + 382;
  const sparkW = 224;
  const colAvgX = rightX - 252;
  const colPeakX = rightX - 138;
  const colHighX = rightX - 32;
  const eleLegendColor = pal.eleLegend;

  ctx.save();
  drawRoundedRect(ctx, padX, tCardY, contentW, tCardH, 26);
  ctx.fillStyle = skin.cardBg;
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Table header
  ctx.font = `700 23px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  const tableTitle = topTracks.length >= 5
    ? (zh ? '高负荷路线 TOP 5' : 'TOP 5 HIGH-LOAD TRACKS')
    : (zh ? '含心率路线明细' : 'HEART RATE TRACKS');
  ctx.fillText(tableTitle, padX + 32, tCardY + 54);

  // Compact legend above sparkline column
  const legY = tCardY + 47;
  const legStartX = sparkX + 26;
  ctx.font = `600 18px ${FONT_SANS}`;
  ctx.strokeStyle = skin.danger;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(legStartX, legY);
  ctx.lineTo(legStartX + 18, legY);
  ctx.stroke();
  ctx.fillStyle = skin.inkMute;
  const hrLegLabel = zh ? '心率' : 'HR';
  ctx.fillText(hrLegLabel, legStartX + 26, legY + 6);
  const eleLegX = legStartX + 26 + ctx.measureText(hrLegLabel).width + 22;
  ctx.strokeStyle = eleLegendColor;
  ctx.beginPath();
  ctx.moveTo(eleLegX, legY);
  ctx.lineTo(eleLegX + 18, legY);
  ctx.stroke();
  ctx.fillText(zh ? '海拔' : 'ELE', eleLegX + 26, legY + 6);

  ctx.textAlign = 'right';
  ctx.font = `700 20px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkMute;
  ctx.fillText(zh ? '均值' : 'AVG', colAvgX, tCardY + 54);
  ctx.fillText(zh ? '峰值' : 'PEAK', colPeakX, tCardY + 54);
  ctx.fillText('Z4+', colHighX, tCardY + 54);
  ctx.textAlign = 'left';

  topTracks.forEach((entry, idx) => {
    const rowTop = tCardY + tHeaderH + idx * tRowH;
    // Row divider
    ctx.strokeStyle = skin.cardBorder;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padX + 28, rowTop);
    ctx.lineTo(rightX - 28, rowTop);
    ctx.stroke();

    // Subtle highlight band for peak track
    if (entry.isPeak) {
      ctx.fillStyle = skin.isDark ? 'rgba(244, 63, 94, 0.09)' : 'rgba(232, 74, 39, 0.07)';
      ctx.fillRect(padX + 2, rowTop + 1, contentW - 4, tRowH - 2);
      ctx.fillStyle = skin.danger;
      ctx.fillRect(padX + 2, rowTop + 18, 5, tRowH - 36);
    }

    const tr = entry.track;
    const title = truncateText(ctx, trackTitle(tr, zh), 342);
    ctx.font = `700 26px ${FONT_SANS}`;
    ctx.fillStyle = entry.isPeak ? skin.danger : skin.ink;
    ctx.fillText(title, padX + 32, rowTop + 46);

    const subText = [
      fmtDateShort(tr.startTime, zh),
      fmtDist(tr.distanceMeters),
      `+${fmtEle(tr.ascent)}`,
    ].filter(Boolean).join(' · ');
    ctx.font = `500 20px ${FONT_SANS}`;
    ctx.fillStyle = skin.inkMute;
    ctx.fillText(truncateText(ctx, subText, 342), padX + 32, rowTop + 84);

    // Synchronized HR + Elevation overlay sparkline
    drawHrEleSparkline(ctx, skin, tr.hrDetail?.profile, sparkX, rowTop + 20, sparkW, 72);

    ctx.textAlign = 'right';
    ctx.font = `700 28px ${FONT_MONO}`;
    ctx.fillStyle = skin.inkSoft;
    ctx.fillText(String(entry.avgHr ?? '--'), colAvgX, rowTop + 66);

    ctx.font = `800 30px ${FONT_MONO}`;
    ctx.fillStyle = entry.isPeak ? skin.danger : skin.ink;
    ctx.fillText(String(entry.maxHr ?? '--'), colPeakX, rowTop + 66);

    ctx.font = `700 26px ${FONT_MONO}`;
    ctx.fillStyle = pal.z4Col;
    ctx.fillText(`${entry.highIntensityPct ?? 0}%`, colHighX, rowTop + 66);
    ctx.textAlign = 'left';
  });
  ctx.restore();

  // 4. Bottom 3-Column Strip: Uphill / Flat / Downhill Average HR
  const sGap = 20;
  const sW = (contentW - sGap * 2) / 3;
  const sH = 252;
  const sY = tCardY + tCardH + 32;
  const slope = hr.slopeHr || {};
  const deltaText = slope.uphillDelta !== null && slope.uphillDelta !== undefined
    ? (zh
      ? `比下坡 ${slope.uphillDelta >= 0 ? '+' : ''}${slope.uphillDelta} bpm`
      : `${slope.uphillDelta >= 0 ? '+' : ''}${slope.uphillDelta} vs down`)
    : (zh ? '坡度 ≥ +3%' : 'Grade ≥ +3%');

  const slopeCards = [
    {
      label: zh ? '上坡均心率' : 'UPHILL AVG',
      val: slope.uphillAvg !== null && slope.uphillAvg !== undefined ? `${slope.uphillAvg}` : '--',
      unit: slope.uphillAvg !== null && slope.uphillAvg !== undefined ? 'bpm' : '',
      sub: slope.uphillAvg !== null && slope.uphillAvg !== undefined ? deltaText : (zh ? '无海拔数据' : 'No elevation'),
      color: pal.heroBot,
      topColor: pal.heroTop,
    },
    {
      label: zh ? '平路均心率' : 'FLAT AVG',
      val: slope.flatAvg !== null && slope.flatAvg !== undefined ? `${slope.flatAvg}` : '--',
      unit: slope.flatAvg !== null && slope.flatAvg !== undefined ? 'bpm' : '',
      sub: zh ? `总均心率 ${hr.avgHr || '--'} bpm` : `Overall ${hr.avgHr || '--'} bpm`,
      color: pal.flatCol,
      topColor: pal.flatCol,
    },
    {
      label: zh ? '下坡均心率' : 'DOWNHILL AVG',
      val: slope.downhillAvg !== null && slope.downhillAvg !== undefined ? `${slope.downhillAvg}` : '--',
      unit: slope.downhillAvg !== null && slope.downhillAvg !== undefined ? 'bpm' : '',
      sub: slope.downhillAvg !== null && slope.downhillAvg !== undefined
        ? (zh ? '坡度 ≤ -3%' : 'Grade ≤ -3%')
        : (zh ? '无海拔数据' : 'No elevation'),
      color: pal.downCol,
      topColor: pal.downCol,
    },
  ];

  slopeCards.forEach((c, idx) => {
    const cx = padX + idx * (sW + sGap);
    ctx.save();
    drawRoundedRect(ctx, cx, sY, sW, sH, 24);
    ctx.fillStyle = skin.cardBgStrong;
    ctx.fill();
    ctx.strokeStyle = skin.cardBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.font = `700 21px ${FONT_SANS}`;
    ctx.fillStyle = skin.inkSoft;
    ctx.fillText(c.label, cx + 28, sY + 52);

    const vw = drawDotMatrixNumber(ctx, skin, c.val, cx + 28, sY + 84, 9.2, 11, {
      topColor: c.topColor,
      botColor: c.color,
      glow: false,
    });
    if (c.unit) {
      ctx.font = `700 22px ${FONT_MONO}`;
      ctx.fillStyle = skin.inkMute;
      ctx.fillText(c.unit, cx + 28 + vw + 12, sY + 146);
    }

    ctx.font = `600 20px ${FONT_SANS}`;
    ctx.fillStyle = skin.inkMute;
    ctx.fillText(truncateText(ctx, c.sub, sW - 56), cx + 28, sY + 208);
    ctx.restore();
  });
}

// ---------------------------------------------------------------------------
// Card 8: Finale — Mountain DNA Ridges + Two-Column 5D Radar Persona + 5-Col Swiss Ledger
// ---------------------------------------------------------------------------
function drawPersonaCard(ctx, skin, ds, { zh }) {
  drawTopoBackground(ctx, skin, 7);

  const isNight = Boolean(skin.isDark);
  const isNavy = skin.id === 'navy';
  const padX = 56;
  const contentW = FULL_W - padX * 2;
  const solidBg = isNavy ? '#0F1F3E' : (isNight ? '#0f172a' : '#f4f8fb');

  // 1. Upper Visual Stage: 360° Polar Mountain DNA Ring (Alpine Elevation Crown)
  const dnaX = padX;
  const dnaY = 148;
  const dnaW = contentW;
  const dnaH = 928;

  ctx.save();
  drawRoundedRect(ctx, dnaX, dnaY, dnaW, dnaH, 26);
  ctx.fillStyle = solidBg;
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.clip();

  const ordered = (ds.chronologicalTracks?.length ? ds.chronologicalTracks : ds.tracks || []).filter(Boolean);
  const totalDistStr = fmtDist(ds.totalDistanceMeters || 0);
  const heroHardColor = isNavy ? '#FB5B7A' : (isNight ? '#fb7185' : '#e84a27');
  const heroHighColor = isNavy ? '#F5A623' : (isNight ? '#fbbf24' : '#d97706');

  // Header & sub-caption inside the Mountain DNA card
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `700 20px ${FONT_MONO}`;
  ctx.fillStyle = skin.ink;
  ctx.fillText(
    zh ? `MOUNTAIN DNA · ${ordered.length} 条山脊年轮` : `MOUNTAIN DNA · ${ordered.length} PEAKS CROWN`,
    dnaX + 30,
    dnaY + 42,
  );
  ctx.font = `500 13px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkMute;
  ctx.fillText(
    zh
      ? '360° 极坐标年度山脉指纹 · 弧宽为真实里程 / 峰高为真实海拔轮廓'
      : '360° POLAR ELEVATION CROWN · ARC = DISTANCE / HEIGHT = ELEVATION',
    dnaX + 30,
    dnaY + 66,
  );

  // Top-right micro legend
  ctx.save();
  ctx.font = `600 13px ${FONT_SANS}`;
  ctx.textBaseline = 'middle';
  const legY = dnaY + 38;
  const legHardText = zh ? '最大爬升' : 'MAX CLIMB';
  const legHighText = zh ? '最高海拔' : 'HIGHEST';
  const legHardW = ctx.measureText(legHardText).width;
  const legHighW = ctx.measureText(legHighText).width;
  let legX = dnaX + dnaW - 30 - legHardW;
  ctx.fillStyle = skin.inkSoft;
  ctx.fillText(legHardText, legX, legY);
  ctx.fillStyle = heroHardColor;
  ctx.beginPath();
  ctx.arc(legX - 10, legY, 4.5, 0, Math.PI * 2);
  ctx.fill();

  legX -= 28 + legHighW;
  ctx.fillStyle = skin.inkSoft;
  ctx.fillText(legHighText, legX, legY);
  ctx.fillStyle = heroHighColor;
  ctx.beginPath();
  ctx.arc(legX - 10, legY, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Polar dial center & radii (scaled up ~8% for commanding presence)
  const cx = dnaX + dnaW / 2;
  const cy = dnaY + 506;
  const rBase = 178;
  const maxPeakH = 164;
  const rOuterRing = rBase + maxPeakH + 14;
  const rTickIn = rOuterRing + 2;
  const rTickOut = rTickIn + 12;
  const rDegLabel = rTickOut + 18;

  const rawMaxEle = Math.max(400, ...ordered.map((t) => t.maxEle || 0));
  const eleScaleCeil = rawMaxEle * 1.03;
  const eleToPeakH = (ele) => Math.pow(Math.max(0, ele) / eleScaleCeil, 0.72) * maxPeakH;
  const highestId = ds.highestPeakTrack?.id;
  const biggestAscentTrack = ds.biggestAscentTrack || ds.hardestTrack;
  const hardestId = biggestAscentTrack?.id;
  const highAltBand = Math.max(3000, rawMaxEle * 0.82);

  const cleanHeroName = (tr) => {
    const raw = trackTitle(tr, zh);
    return raw.replace(/\s*[·・-]\s*\+?\d[\d,.]*\s*m\b/gi, '').trim() || raw;
  };

  // Subtle ambient radial glow behind center dial
  ctx.save();
  const ambientGlow = ctx.createRadialGradient(cx, cy, rBase * 0.35, cx, cy, rOuterRing + 34);
  if (isNight) {
    ambientGlow.addColorStop(0, 'rgba(56, 189, 248, 0.08)');
    ambientGlow.addColorStop(0.62, 'rgba(251, 191, 36, 0.04)');
    ambientGlow.addColorStop(1, 'rgba(15, 23, 42, 0)');
  } else {
    ambientGlow.addColorStop(0, 'rgba(15, 95, 168, 0.06)');
    ambientGlow.addColorStop(0.62, 'rgba(59, 103, 140, 0.025)');
    ambientGlow.addColorStop(1, 'rgba(244, 248, 251, 0)');
  }
  ctx.fillStyle = ambientGlow;
  ctx.beginPath();
  ctx.arc(cx, cy, rOuterRing + 34, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Outer precision 360° watchmaker degree bezel + radial spokes every 30°
  ctx.save();
  const bezelHair = isNight ? 'rgba(148, 163, 184, 0.24)' : 'rgba(19, 32, 44, 0.22)';
  const bezelMajor = isNight ? 'rgba(203, 213, 225, 0.52)' : 'rgba(19, 32, 44, 0.44)';

  // Concentric inner reference circles
  const innerRefRadii = [rBase * 0.46, rBase * 0.72, rBase - 8, rBase];
  innerRefRadii.forEach((rr, idx) => {
    ctx.beginPath();
    ctx.arc(cx, cy, rr, 0, Math.PI * 2);
    ctx.strokeStyle = idx === innerRefRadii.length - 1 ? bezelMajor : bezelHair;
    ctx.lineWidth = idx === innerRefRadii.length - 1 ? 1.5 : 1;
    ctx.stroke();
  });

  // Faint altitude guide rings using the exact same eleToPeakH scale as the mountains (round steps in active unit)
  const guideFactor = isImperial() ? FEET_PER_METER : 1;
  const rawMaxDisp = rawMaxEle * guideFactor;
  const guideStepDisp = isImperial()
    ? (rawMaxDisp > 10000 ? 5000 : (rawMaxDisp > 4500 ? 2000 : 1000))
    : (rawMaxDisp > 3000 ? 1000 : (rawMaxDisp > 1400 ? 500 : 250));
  const eleGuideStep = guideStepDisp / guideFactor;
  const eleGuideRings = [];
  for (let e = eleGuideStep; e <= rawMaxEle * 1.02; e += eleGuideStep) {
    const gr = rBase + eleToPeakH(e);
    eleGuideRings.push({ ele: e, r: gr });
    ctx.beginPath();
    ctx.arc(cx, cy, gr, 0, Math.PI * 2);
    ctx.strokeStyle = isNight ? 'rgba(148, 163, 184, 0.14)' : 'rgba(19, 32, 44, 0.15)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 5]);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Outer degree ticks (every 2°, medium every 10°, major every 30°)
  /** @type {{ x: number, y: number }[]} */
  const degreeLabelPts = [];
  for (let deg = 0; deg < 360; deg += 2) {
    const rad = ((deg - 90) * Math.PI) / 180;
    const isMajor = deg % 30 === 0;
    const isMed = deg % 10 === 0;
    const tIn = isMajor ? rTickIn - 4 : rTickIn;
    const tOut = isMajor ? rTickOut + 4 : (isMed ? rTickOut : rTickIn + 6);

    ctx.strokeStyle = isMajor ? bezelMajor : bezelHair;
    ctx.lineWidth = isMajor ? 1.35 : 0.9;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(rad) * tIn, cy + Math.sin(rad) * tIn);
    ctx.lineTo(cx + Math.cos(rad) * tOut, cy + Math.sin(rad) * tOut);
    ctx.stroke();

    if (isMajor) {
      // Subtle radial spoke from inner ring to outer tick (no noisy degree numbers)
      ctx.strokeStyle = isNight ? 'rgba(148, 163, 184, 0.11)' : 'rgba(19, 32, 44, 0.13)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(rad) * (rBase * 0.46), cy + Math.sin(rad) * (rBase * 0.46));
      ctx.lineTo(cx + Math.cos(rad) * rTickIn, cy + Math.sin(rad) * rTickIn);
      ctx.stroke();
    }
  }
  ctx.restore();

  // Compute proportional angular arcs for every chronological track
  const nTracks = ordered.length;
  const gapRad = nTracks > 1 ? Math.min(0.015, (Math.PI * 0.10) / nTracks) : 0;
  const totalAvailRad = Math.max(0.2, Math.PI * 2 - gapRad * nTracks);
  const avgDist = nTracks > 0
    ? ordered.reduce((s, t) => s + Math.max(1, t.distanceMeters || 0), 0) / nTracks
    : 1;
  const floorDist = avgDist * 0.42;
  const arcWeights = ordered.map((t) => Math.max(floorDist, t.distanceMeters || 0));
  const arcWeightSum = Math.max(1, arcWeights.reduce((a, b) => a + b, 0));

  const getTrackSeason = (tr) => {
    const m = Number.isFinite(tr.month)
      ? tr.month
      : (tr.startTime instanceof Date ? tr.startTime.getMonth() : -1);
    if (m >= 2 && m <= 4) return 0; // Spring
    if (m >= 5 && m <= 7) return 1; // Summer
    if (m >= 8 && m <= 10) return 2; // Autumn
    if (m === 11 || m === 0 || m === 1) return 3; // Winter
    return -1;
  };

  /** @type {{ tr: any, idx: number, season: number, a0: number, a1: number, aMid: number, peakAngle: number, peakR: number, peakEle: number, isHighMassif: boolean, isHighest: boolean, isHardest: boolean }[]} */
  const wedges = [];
  let cursorAngle = -Math.PI / 2 + gapRad * 0.5;

  ordered.forEach((tr, idx) => {
    const span = (arcWeights[idx] / arcWeightSum) * totalAvailRad;
    const a0 = cursorAngle;
    const a1 = cursorAngle + span;
    const aMid = (a0 + a1) / 2;
    cursorAngle = a1 + gapRad;

    const samples = tr.eleSamples?.length >= 3 ? tr.eleSamples : null;
    const sampleN = Math.max(16, Math.min(48, Math.round((span * rBase) / 2.1)));
    const rawEles = new Float32Array(sampleN);
    if (samples) {
      for (let i = 0; i < sampleN; i++) {
        const frac = sampleN > 1 ? i / (sampleN - 1) : 0.5;
        const fIdx = frac * (samples.length - 1);
        const lo = Math.floor(fIdx);
        const hi = Math.min(samples.length - 1, lo + 1);
        const t = fIdx - lo;
        rawEles[i] = samples[lo].ele * (1 - t) + samples[hi].ele * t;
      }
    } else {
      const baseE = Math.max(150, tr.minEle || 150);
      const peakE = Math.max(baseE + 180, tr.maxEle || baseE + 320);
      for (let i = 0; i < sampleN; i++) {
        const frac = sampleN > 1 ? i / (sampleN - 1) : 0.5;
        rawEles[i] = baseE + (peakE - baseE) * Math.sin(frac * Math.PI);
      }
    }

    // Strict true-altitude summit height (zero distortion -> 4,280m is guaranteed tallest & breaks past 4k ring)
    const minE = Math.min(...rawEles);
    const maxSampleE = Math.max(...rawEles);
    const trueMaxE = Math.max(maxSampleE, tr.maxEle || 0);
    const spanE = Math.max(40, maxSampleE - minE);
    const summitTargetH = Math.max(24, eleToPeakH(trueMaxE));
    const valleyFloorH = summitTargetH * Math.min(0.56, Math.max(0.24, (minE / Math.max(1, trueMaxE)) * 0.62));

    // Find true summit index so edge taper never squashes the summit if it occurred near track start/end
    let maxIdx = Math.floor(sampleN / 2);
    let maxVal = -Infinity;
    for (let i = 0; i < sampleN; i++) {
      if (rawEles[i] > maxVal) {
        maxVal = rawEles[i];
        maxIdx = i;
      }
    }

    const pts = [];
    let peakAngle = aMid;
    let peakR = rBase + 20;
    const peakEle = trueMaxE;
    for (let i = 0; i < sampleN; i++) {
      const frac = sampleN > 1 ? i / (sampleN - 1) : 0.5;
      const ele = (i === 0 || i === sampleN - 1 || i === maxIdx)
        ? rawEles[i]
        : (rawEles[i - 1] * 0.16 + rawEles[i] * 0.68 + rawEles[i + 1] * 0.16);
      const relRelief = (ele - minE) / spanE;

      // Smooth 16% edge taper down to rBase; never squash the summit interior
      const edgeDist = Math.min(frac, 1 - frac);
      const tRaw = Math.min(1, edgeDist / 0.16);
      let edgeTaper = tRaw * tRaw * (3 - 2 * tRaw);
      if (i === maxIdx && i > 0 && i < sampleN - 1) edgeTaper = 1;

      const h = (valleyFloorH + (summitTargetH - valleyFloorH) * Math.pow(relRelief, 0.88)) * edgeTaper;
      const r = rBase + h;
      // Balanced golden-ratio polar pinch (0.48): solid alpine shoulders without petal bulge or needle spikes
      const pinch = Math.pow(rBase / Math.max(rBase, r), 0.48);
      const ang = aMid + (frac - 0.5) * span * pinch;
      pts.push({ ang, r, x: cx + Math.cos(ang) * r, y: cy + Math.sin(ang) * r });
      if (r >= peakR) {
        peakR = r;
        peakAngle = ang;
      }
    }

    const isHighest = tr.id === highestId;
    const isHardest = tr.id === hardestId;
    const isHighMassif = isHighest || ((tr.maxEle || 0) >= highAltBand && rawMaxEle >= 3000);
    wedges.push({
      tr,
      idx,
      season: getTrackSeason(tr),
      a0,
      a1,
      aMid,
      peakAngle,
      peakR,
      peakEle,
      isHighMassif,
      isHighest,
      isHardest,
    });

    // Subtle luminous summit halo on the two hero peaks in dark mode
    if ((isHighest || isHardest) && isNight) {
      ctx.save();
      const hx = cx + Math.cos(peakAngle) * peakR;
      const hy = cy + Math.sin(peakAngle) * peakR;
      const halo = ctx.createRadialGradient(hx, hy, 4, hx, hy, 68);
      halo.addColorStop(0, isHardest ? 'rgba(251, 113, 133, 0.30)' : 'rgba(251, 191, 36, 0.30)');
      halo.addColorStop(1, 'rgba(15, 23, 42, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(hx, hy, 68, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Draw sculpted alpine peak silhouette
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, rBase, a0, a1, false);
    for (let i = pts.length - 1; i >= 0; i--) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
    ctx.closePath();

    // Base radial mountain gradient (deep base -> luminous alpine summit)
    const grad = ctx.createRadialGradient(cx, cy, rBase, cx, cy, peakR + 6);
    if (isHardest) {
      if (isNight) {
        grad.addColorStop(0, 'rgba(136, 19, 55, 0.44)');
        grad.addColorStop(0.55, 'rgba(225, 29, 72, 0.66)');
        grad.addColorStop(1, 'rgba(253, 164, 175, 0.94)');
      } else {
        grad.addColorStop(0, 'rgba(232, 74, 39, 0.18)');
        grad.addColorStop(0.55, 'rgba(232, 74, 39, 0.46)');
        grad.addColorStop(1, 'rgba(232, 74, 39, 0.78)');
      }
    } else if (isHighMassif) {
      if (isNight) {
        grad.addColorStop(0, 'rgba(120, 53, 15, 0.44)');
        grad.addColorStop(0.55, 'rgba(217, 119, 6, 0.64)');
        grad.addColorStop(1, 'rgba(253, 224, 71, 0.92)');
      } else {
        grad.addColorStop(0, 'rgba(217, 119, 6, 0.16)');
        grad.addColorStop(0.55, 'rgba(217, 119, 6, 0.42)');
        grad.addColorStop(1, 'rgba(234, 158, 36, 0.74)');
      }
    } else {
      const alt = idx % 2 === 0;
      if (isNavy) {
        grad.addColorStop(0, alt ? 'rgba(30, 58, 104, 0.58)' : 'rgba(20, 42, 80, 0.54)');
        grad.addColorStop(0.58, alt ? 'rgba(73, 112, 168, 0.64)' : 'rgba(55, 88, 138, 0.58)');
        grad.addColorStop(1, alt ? 'rgba(163, 190, 227, 0.80)' : 'rgba(123, 150, 191, 0.72)');
      } else if (isNight) {
        grad.addColorStop(0, alt ? 'rgba(30, 41, 59, 0.50)' : 'rgba(15, 23, 42, 0.50)');
        grad.addColorStop(0.58, alt ? 'rgba(71, 85, 105, 0.56)' : 'rgba(51, 65, 85, 0.52)');
        grad.addColorStop(1, alt ? 'rgba(203, 213, 225, 0.68)' : 'rgba(148, 163, 184, 0.60)');
      } else {
        grad.addColorStop(0, alt ? 'rgba(205, 222, 236, 0.62)' : 'rgba(192, 212, 228, 0.60)');
        grad.addColorStop(0.58, alt ? 'rgba(136, 168, 196, 0.68)' : 'rgba(120, 154, 184, 0.66)');
        grad.addColorStop(1, alt ? 'rgba(62, 98, 130, 0.78)' : 'rgba(48, 82, 114, 0.76)');
      }
    }
    ctx.fillStyle = grad;
    ctx.fill();

    // Clip inside mountain silhouette for chiseled sunlit/shaded polygonal rock facets
    ctx.clip();

    const baseFootX = cx + Math.cos(peakAngle) * rBase;
    const baseFootY = cy + Math.sin(peakAngle) * rBase;

    // Sunlit leading face vs. shaded trailing face anchored to the summit foot
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      const dr = p1.r - p0.r;
      if (Math.abs(dr) < 0.25) continue;
      ctx.beginPath();
      ctx.moveTo(baseFootX, baseFootY);
      ctx.lineTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.closePath();
      if (dr > 0) {
        ctx.fillStyle = isNight ? 'rgba(255, 255, 255, 0.14)' : 'rgba(255, 252, 242, 0.36)';
      } else {
        ctx.fillStyle = isNight ? 'rgba(2, 6, 23, 0.42)' : 'rgba(22, 28, 30, 0.20)';
      }
      ctx.fill();
    }

    // Crisp central summit spine + prominent sub-peak ridge ribs
    ctx.strokeStyle = isHardest
      ? (isNight ? 'rgba(255, 228, 230, 0.75)' : 'rgba(255, 241, 242, 0.70)')
      : (isHighMassif
        ? (isNight ? 'rgba(254, 249, 195, 0.78)' : 'rgba(255, 251, 235, 0.72)')
        : (isNight ? 'rgba(226, 232, 240, 0.34)' : 'rgba(255, 252, 244, 0.42)'));
    ctx.lineWidth = isHardest || isHighMassif ? 1.4 : 1.0;
    ctx.beginPath();
    ctx.moveTo(baseFootX, baseFootY);
    ctx.lineTo(cx + Math.cos(peakAngle) * peakR, cy + Math.sin(peakAngle) * peakR);
    ctx.stroke();

    for (let i = 2; i < pts.length - 2; i++) {
      if (pts[i].r > pts[i - 1].r && pts[i].r >= pts[i + 1].r && pts[i].r - rBase > 28 && Math.abs(pts[i].ang - peakAngle) > 0.03) {
        ctx.strokeStyle = isNight ? 'rgba(226, 232, 240, 0.20)' : 'rgba(28, 34, 34, 0.18)';
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(pts[i].ang) * rBase, cy + Math.sin(pts[i].ang) * rBase);
        ctx.lineTo(pts[i].x, pts[i].y);
        ctx.stroke();
      }
    }
    ctx.restore();

    // Crisp outer alpine contour stroke
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a0) * rBase, cy + Math.sin(a0) * rBase);
    for (const pt of pts) ctx.lineTo(pt.x, pt.y);
    ctx.lineTo(cx + Math.cos(a1) * rBase, cy + Math.sin(a1) * rBase);
    ctx.strokeStyle = isHardest
      ? heroHardColor
      : (isHighMassif ? heroHighColor : (isNight ? 'rgba(226, 238, 250, 0.78)' : 'rgba(32, 38, 37, 0.78)'));
    ctx.lineWidth = isHardest || isHighMassif ? 2.2 : 1.3;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();
  });

  // Dynamic real seasonal arcs along the inner ring matching actual track months
  ctx.save();
  const seasonNames = zh
    ? ['春 · SPRING', '夏 · SUMMER', '秋 · AUTUMN', '冬 · WINTER']
    : ['SPRING', 'SUMMER', 'AUTUMN', 'WINTER'];
  const seasonShort = zh ? ['春', '夏', '秋', '冬'] : ['SP', 'SU', 'AU', 'WI'];
  const seasonColors = isNavy
    ? ['#68B9A6', '#5D9CEC', '#F5A623', '#8FAFD9']
    : isNight
      ? ['#34d399', '#38bdf8', '#fbbf24', '#94a3b8']
      : ['#2d7656', '#2563eb', '#d97706', '#64748b'];
  /** @type {{ season: number, a0: number, a1: number }[]} */
  const seasonRuns = [];
  for (const w of wedges) {
    if (w.season < 0) continue;
    const prev = seasonRuns[seasonRuns.length - 1];
    if (prev && prev.season === w.season) {
      prev.a1 = w.a1;
    } else {
      seasonRuns.push({ season: w.season, a0: w.a0, a1: w.a1 });
    }
  }
  const rSeasonArc = rBase - 8;
  const rSeasonLabel = rBase - 25;
  ctx.font = `600 10.5px ${FONT_MONO}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const run of seasonRuns) {
    const span = run.a1 - run.a0;
    if (span <= 0.005) continue;
    const inset = Math.min(0.015, span * 0.25);
    ctx.strokeStyle = seasonColors[run.season];
    ctx.globalAlpha = isNight ? 0.64 : 0.60;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.arc(cx, cy, rSeasonArc, run.a0 + inset, run.a1 - inset, false);
    ctx.stroke();

    if (span >= 0.16) {
      const midA = (run.a0 + run.a1) / 2;
      const lbl = span >= 0.44 ? seasonNames[run.season] : seasonShort[run.season];
      ctx.save();
      ctx.globalAlpha = 0.88;
      ctx.fillStyle = isNight ? 'rgba(203, 213, 225, 0.78)' : skin.inkMute;
      ctx.translate(cx + Math.cos(midA) * rSeasonLabel, cy + Math.sin(midA) * rSeasonLabel);
      let rot = midA + Math.PI / 2;
      const normA = ((midA % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      if (normA > 0.15 && normA < Math.PI - 0.15) rot += Math.PI;
      ctx.rotate(rot);
      ctx.fillText(lbl, 0, 0);
      ctx.restore();
    }
  }
  ctx.restore();

  // Altitude scale numerals on the 12 o'clock vertical axis
  ctx.save();
  ctx.font = `600 10px ${FONT_MONO}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const gr of eleGuideRings) {
    const lbl = fmtEleShort(gr.ele);
    const ly = cy - gr.r;
    ctx.strokeStyle = solidBg;
    ctx.lineWidth = 4;
    ctx.strokeText(lbl, cx, ly);
    ctx.fillStyle = isNight ? 'rgba(148, 163, 184, 0.76)' : 'rgba(28, 33, 32, 0.58)';
    ctx.fillText(lbl, cx, ly);
  }
  ctx.restore();

  // Track labels around the outer peak ring (concise names when <= 12 tracks, index numerals otherwise)
  ctx.save();
  const showShortRidgeNames = wedges.length <= 12;
  ctx.font = showShortRidgeNames ? `600 13px ${FONT_SANS}` : `600 11px ${FONT_MONO}`;
  ctx.textBaseline = 'middle';
  let lastLabelAng = -1e9;
  const minAngStep = showShortRidgeNames ? 0.32 : 0.22;
  wedges.forEach((w) => {
    if (w.isHighest || w.isHardest) return;
    if (w.aMid - lastLabelAng < minAngStep) return;
    const cosA = Math.cos(w.aMid);
    const lr = showShortRidgeNames ? Math.min(rDegLabel + 2, w.peakR + 22) : Math.min(rOuterRing - 6, w.peakR + 14);
    const lx = cx + cosA * lr;
    const ly = cy + Math.sin(w.aMid) * lr;
    ctx.textAlign = showShortRidgeNames
      ? (Math.abs(cosA) < 0.2 ? 'center' : (cosA > 0 ? 'left' : 'right'))
      : 'center';
    ctx.fillStyle = isNight ? 'rgba(203, 213, 225, 0.78)' : skin.inkSoft;
    const idxStr = String(w.idx + 1).padStart(2, '0');
    const txt = showShortRidgeNames
      ? truncateText(ctx, `${idxStr} ${cleanHeroName(w.tr)}`, 112)
      : idxStr;
    ctx.fillText(txt, lx, ly);
    lastLabelAng = w.aMid;
  });
  ctx.restore();

  // Center hollow dial typography (Total Distance + Peaks & Ascent)
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 46px ${FONT_MONO}`;
  ctx.fillStyle = skin.ink;
  ctx.fillText(totalDistStr, cx, cy - 10);

  ctx.font = `600 14px ${FONT_MONO}`;
  ctx.fillStyle = skin.inkMute;
  const totalAscStr = fmtEle(ds.totalAscent || 0, true);
  ctx.fillText(
    zh ? `${ordered.length} 条轨迹 · +${totalAscStr}` : `${ordered.length} TRACKS · +${totalAscStr.toUpperCase()}`,
    cx,
    cy + 28,
  );
  ctx.restore();

  // Sleek 45° Swiss elbow leader-line callouts (clamped inside safe bounds & avoiding degree numerals)
  const heroCallouts = [];
  const highWedge = wedges.find((w) => w.isHighest);
  const hardWedge = wedges.find((w) => w.isHardest);
  if (highWedge && highWedge.tr.maxEle) {
    heroCallouts.push({
      wedge: highWedge,
      color: heroHighColor,
      label: `${cleanHeroName(highWedge.tr)} · ${fmtEle(highWedge.tr.maxEle, true)}`,
    });
  }
  if (hardWedge && (hardWedge.tr.ascent || 0) > 0 && hardWedge !== highWedge) {
    heroCallouts.push({
      wedge: hardWedge,
      color: heroHardColor,
      label: `${cleanHeroName(hardWedge.tr)} · +${fmtEle(hardWedge.tr.ascent, true)}`,
    });
  }

  const safeL = dnaX + 24;
  const safeR = dnaX + dnaW - 24;
  const safeT = dnaY + 104;
  const safeB = dnaY + dnaH - 26;
  /** @type {number[]} */
  const usedCalloutYs = [];

  for (const item of heroCallouts) {
    const { wedge, color } = item;
    ctx.save();
    ctx.font = `700 16px ${FONT_SANS}`;
    const label = truncateText(ctx, item.label, 240);
    const tw = ctx.measureText(label).width;

    const rawAng = wedge.peakAngle;
    const dotR = wedge.peakR + 5;
    const dotX = cx + Math.cos(rawAng) * dotR;
    const dotY = cy + Math.sin(rawAng) * dotR;

    const isRightSide = Math.cos(rawAng) >= 0;
    const minLeftAnchor = safeL + tw + 12;
    const maxRightAnchor = safeR - tw - 12;

    // Default clean diagonal outward vector (deflected slightly off exact vertical/horizontal axes)
    let exitAng = rawAng;
    if (Math.abs(Math.cos(exitAng)) < 0.28) {
      exitAng += isRightSide ? 0.32 : -0.32;
    }
    const diagLen = 32;
    let elbowX = dotX + Math.cos(exitAng) * diagLen;
    let elbowY = dotY + Math.sin(exitAng) * diagLen;

    // When a tall peak sits near 9 o'clock / 3 o'clock, angle at a crisp ~45° diagonal into open quadrant
    if (!isRightSide && elbowX < minLeftAnchor + 16) {
      const deflectDir = Math.sin(rawAng) <= 0.15 ? -1 : 1;
      elbowX = Math.max(minLeftAnchor + 16, dotX - 24);
      elbowY = dotY + deflectDir * 44;
    } else if (isRightSide && elbowX > maxRightAnchor - 16) {
      const deflectDir = Math.sin(rawAng) <= 0.15 ? -1 : 1;
      elbowX = Math.min(maxRightAnchor - 16, dotX + 24);
      elbowY = dotY + deflectDir * 44;
    }

    // Avoid overlapping any outer degree numeral (e.g. 150°, 180°, 270°)
    const checkDegCollision = (ey, sEndX) => {
      const lMinX = isRightSide ? sEndX + 4 : sEndX - tw - 12;
      const lMaxX = isRightSide ? sEndX + tw + 12 : sEndX - 4;
      return degreeLabelPts.some(
        (dp) => dp.x >= lMinX - 14 && dp.x <= lMaxX + 14 && Math.abs(dp.y - ey) < 18,
      );
    };

    let shelfEndX = isRightSide
      ? Math.min(maxRightAnchor, Math.max(elbowX + 20, dotX + 14))
      : Math.max(minLeftAnchor, Math.min(elbowX - 20, dotX - 14));

    if (checkDegCollision(elbowY, shelfEndX)) {
      const nudge = elbowY > cy ? 22 : -22;
      if (!checkDegCollision(elbowY + nudge, shelfEndX)) {
        elbowY += nudge;
      } else {
        elbowY -= nudge;
      }
    }

    for (const prevY of usedCalloutYs) {
      if (Math.abs(elbowY - prevY) < 34) {
        elbowY = elbowY < cy ? prevY - 38 : prevY + 38;
      }
    }
    elbowY = Math.max(safeT, Math.min(safeB, elbowY));
    usedCalloutYs.push(elbowY);

    shelfEndX = isRightSide
      ? Math.min(maxRightAnchor, Math.max(elbowX + 18, dotX + 12))
      : Math.max(minLeftAnchor, Math.min(elbowX - 18, dotX - 12));
    elbowX = isRightSide ? Math.min(elbowX, shelfEndX - 12) : Math.max(elbowX, shelfEndX + 12);

    ctx.strokeStyle = color;
    ctx.lineWidth = 1.65;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(dotX, dotY);
    ctx.lineTo(elbowX, elbowY);
    ctx.lineTo(shelfEndX, elbowY);
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(dotX, dotY, 4.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.textAlign = isRightSide ? 'left' : 'right';
    ctx.textBaseline = 'middle';
    const tx = isRightSide ? shelfEndX + 8 : shelfEndX - 8;
    ctx.strokeStyle = solidBg;
    ctx.lineWidth = 5;
    ctx.strokeText(label, tx, elbowY);
    ctx.fillStyle = color;
    ctx.fillText(label, tx, elbowY);
    ctx.restore();
  }

  ctx.restore();

  // 2. Middle Two-Column Persona & 5D Outdoor DNA Radar Card
  const p = ds.persona;
  const midX = padX;
  const midY = 1100;
  const midW = contentW;
  const midH = 388;
  const splitX = midX + 576;

  ctx.save();
  drawRoundedRect(ctx, midX, midY, midW, midH, 26);
  ctx.fillStyle = solidBg;
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Hairline vertical divider between Persona Info and 5D Radar
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(splitX, midY + 26);
  ctx.lineTo(splitX, midY + midH - 26);
  ctx.stroke();

  // Left Column: Eyebrow + Persona Title + Data Evidence + Top-3 Trait Pills
  const leftPad = midX + 34;
  const leftMaxW = splitX - leftPad - 26;

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `700 19px ${FONT_SANS}`;
  ctx.fillStyle = skin.accent;
  ctx.fillText(zh ? '年度徒步画像' : 'HIKING PROFILE', leftPad, midY + 62);

  ctx.font = `800 62px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  ctx.fillText(truncateText(ctx, zh ? p.zhTitle : p.enTitle, leftMaxW), leftPad, midY + 144);

  ctx.font = `500 22px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  ctx.fillText(truncateText(ctx, zh ? p.zhSub : p.enSub, leftMaxW), leftPad, midY + 196);

  // Top-3 Real Trait Pills
  const tags = (zh ? p.tagsZh : p.tagsEn) || [];
  let tagX = leftPad;
  let tagY = midY + 252;
  const tagH = 42;
  ctx.font = `600 16px ${FONT_SANS}`;
  for (const tag of tags.slice(0, 3)) {
    const tw = ctx.measureText(tag).width + 28;
    if (tagX + tw > splitX - 20 && tagX > leftPad) {
      tagX = leftPad;
      tagY += tagH + 10;
    }
    drawRoundedRect(ctx, tagX, tagY, tw, tagH, 21);
    ctx.fillStyle = isNight ? 'rgba(255, 255, 255, 0.06)' : 'rgba(232, 241, 248, 0.72)';
    ctx.fill();
    ctx.strokeStyle = isNight ? skin.cardBorder : 'rgba(34, 74, 110, 0.28)';
    ctx.lineWidth = isNight ? 1.1 : 1.25;
    ctx.stroke();

    ctx.fillStyle = isNight ? skin.inkSoft : skin.ink;
    ctx.textBaseline = 'middle';
    ctx.fillText(tag, tagX + 14, tagY + tagH / 2 + 1);
    ctx.textBaseline = 'alphabetic';
    tagX += tw + 10;
  }

  // Right Column: Precision Swiss 5-Axis Pentagon Radar Chart
  const radarAxes = Array.isArray(p.radar) && p.radar.length === 5
    ? p.radar
    : [
      { zh: '爬升', en: 'CLIMB', score: 60 },
      { zh: '耐力', en: 'ENDUR', score: 60 },
      { zh: '海拔', en: 'ALT', score: 60 },
      { zh: '频次', en: 'FREQ', score: 60 },
      { zh: '版图', en: 'RANGE', score: 60 },
    ];
  const rCx = splitX + (midX + midW - splitX) / 2;
  const rCy = midY + midH / 2 + 12;
  const rMax = 104;
  const axisAngle = (i) => -Math.PI / 2 + (i * Math.PI * 2) / 5;
  const radarColor = isNavy ? '#F5A623' : (isNight ? '#fb7185' : '#e84a27');
  const maxRadarScore = Math.max(...radarAxes.map((ax) => ax.score || 0));

  // 4 Concentric pentagon rings
  [0.25, 0.5, 0.75, 1.0].forEach((scale, ringIdx) => {
    ctx.beginPath();
    for (let i = 0; i < 5; i++) {
      const a = axisAngle(i);
      const px = rCx + Math.cos(a) * rMax * scale;
      const py = rCy + Math.sin(a) * rMax * scale;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.strokeStyle = ringIdx === 3
      ? (isNight ? 'rgba(148, 163, 184, 0.30)' : 'rgba(28, 33, 32, 0.22)')
      : (isNight ? 'rgba(148, 163, 184, 0.14)' : 'rgba(28, 33, 32, 0.10)');
    ctx.lineWidth = ringIdx === 3 ? 1.3 : 1;
    ctx.stroke();
  });

  // 5 Radial spokes + Axis labels with transparent numeric scores (top axis highlighted)
  for (let i = 0; i < 5; i++) {
    const a = axisAngle(i);
    ctx.strokeStyle = isNight ? 'rgba(148, 163, 184, 0.14)' : 'rgba(28, 33, 32, 0.10)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(rCx, rCy);
    ctx.lineTo(rCx + Math.cos(a) * rMax, rCy + Math.sin(a) * rMax);
    ctx.stroke();

    const ax = radarAxes[i];
    const isPeakAxis = (ax.score || 0) === maxRadarScore && maxRadarScore > 0;
    const lx = rCx + Math.cos(a) * (rMax + 34);
    const ly = rCy + Math.sin(a) * (rMax + 30);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 15px ${FONT_SANS}`;
    ctx.fillStyle = isPeakAxis ? radarColor : skin.inkSoft;
    ctx.fillText(zh ? ax.zh : ax.en, lx, ly - 8);
    ctx.font = `700 13px ${FONT_MONO}`;
    ctx.fillStyle = isPeakAxis ? radarColor : skin.inkMute;
    ctx.fillText(String(Math.round(ax.score || 0)), lx, ly + 10);
  }

  // Filled 5D Data Polygon (slight perceptual curve so mid-range scores read clearly)
  const polyPts = radarAxes.map((ax, i) => {
    const a = axisAngle(i);
    const rawRatio = Math.max(0.06, Math.min(1, (ax.score || 0) / 100));
    const ratio = Math.pow(rawRatio, 0.78);
    return {
      x: rCx + Math.cos(a) * rMax * ratio,
      y: rCy + Math.sin(a) * rMax * ratio,
    };
  });

  ctx.beginPath();
  polyPts.forEach((pt, i) => {
    if (i === 0) ctx.moveTo(pt.x, pt.y);
    else ctx.lineTo(pt.x, pt.y);
  });
  ctx.closePath();
  if (isNavy) {
    const rGrad = ctx.createRadialGradient(rCx, rCy, 8, rCx, rCy, rMax);
    rGrad.addColorStop(0, 'rgba(93, 156, 236, 0.24)');
    rGrad.addColorStop(1, 'rgba(245, 166, 35, 0.30)');
    ctx.fillStyle = rGrad;
  } else {
    ctx.fillStyle = isNight ? 'rgba(251, 113, 133, 0.24)' : 'rgba(232, 74, 39, 0.22)';
  }
  ctx.fill();
  ctx.strokeStyle = radarColor;
  ctx.lineWidth = 2.6;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Crisp vertex dots
  for (const pt of polyPts) {
    ctx.fillStyle = isNavy ? '#F8F5EE' : radarColor;
    ctx.strokeStyle = isNavy ? radarColor : solidBg;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.restore();

  // 3. Bottom Single-Row 5-Column Swiss Summary Ledger Bar
  const lX = padX;
  const lY = 1512;
  const lW = contentW;
  const lH = 180;
  const totalHours = (ds.totalMovingSeconds || 0) / 3600;
  const ledgerCols = [
    { label: zh ? '总徒步' : 'TRIPS', val: zh ? `${ds.tripCount} 次` : `${ds.tripCount}` },
    { label: zh ? '总里程' : 'DISTANCE', val: fmtDist(ds.totalDistanceMeters) },
    { label: zh ? '累计爬升' : 'ASCENT', val: `+${fmtEle(ds.totalAscent)}` },
    { label: zh ? '最高海拔' : 'MAX ALT', val: ds.highestPeakTrack?.maxEle ? fmtEle(ds.highestPeakTrack.maxEle) : '--' },
    { label: zh ? '总耗时' : 'MOVING', val: totalHours >= 1 ? `${totalHours.toFixed(1)} h` : '--' },
  ];

  ctx.save();
  drawRoundedRect(ctx, lX, lY, lW, lH, 24);
  ctx.fillStyle = solidBg;
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const colW = lW / ledgerCols.length;
  ledgerCols.forEach((col, idx) => {
    const cx = lX + idx * colW + colW / 2;
    if (idx > 0) {
      ctx.strokeStyle = skin.cardBorder;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(lX + idx * colW, lY + 28);
      ctx.lineTo(lX + idx * colW, lY + lH - 28);
      ctx.stroke();
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `600 17px ${FONT_SANS}`;
    ctx.fillStyle = skin.inkMute;
    ctx.fillText(col.label, cx, lY + 64);

    ctx.font = `800 30px ${FONT_MONO}`;
    ctx.fillStyle = skin.ink;
    ctx.fillText(truncateText(ctx, col.val, colW - 18), cx, lY + 124);
  });
  ctx.textAlign = 'left';
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Build the ordered list of story cards for the given recap dataset.
 * @param {any} ds
 * @param {boolean} zh
 */
export function buildRecapCards(ds, zh = true) {
  const cards = [
    { id: 'cover', tag: zh ? '01 · 年度封面' : '01 · COVER', label: zh ? '年度封面' : 'Cover' },
    { id: 'distance', tag: zh ? '02 · 轨迹版图' : '02 · FOOTPRINT', label: zh ? '轨迹版图' : 'Footprint' },
    { id: 'elevation', tag: zh ? '03 · 海拔爬升' : '03 · ELEVATION', label: zh ? '海拔爬升' : 'Elevation' },
    { id: 'rhythm', tag: zh ? '04 · 四季节律' : '04 · RHYTHM', label: zh ? '四季节律' : 'Rhythm' },
    { id: 'hardest', tag: zh ? '05 · 巅峰一役' : '05 · HARDEST DAY', label: zh ? '巅峰一役' : 'Hardest' },
    { id: 'solar', tag: zh ? '06 · 昼夜时段' : '06 · DAY & NIGHT', label: zh ? '昼夜时段' : 'Day/Night' },
  ];
  if (ds?.hrStats?.hasHr) {
    cards.push({ id: 'heart', tag: zh ? '07 · 心率记录' : '07 · HEART RATE', label: zh ? '心率记录' : 'Heart' });
  }
  cards.push({ id: 'persona', tag: zh ? '终章 · 徒步画像' : 'FINALE · PROFILE', label: zh ? '徒步画像' : 'Profile' });
  return cards;
}

/**
 * Render a single 9:16 recap card to an offscreen HTMLCanvasElement.
 * @param {{ dataset: any, cardId: string, pageIndex: number, totalPages: number, skinId?: 'night' | 'swiss' | 'navy', zh?: boolean, showRegions?: boolean, coverLabelMode?: 'date' | 'clean' | 'name', preview?: boolean, previewScale?: number }} opts
 */
export function renderRecapCardCanvas({
  dataset,
  cardId,
  skinId = 'night',
  zh = true,
  showRegions = true,
  coverLabelMode = 'name',
  preview = false,
  previewScale = 0.5,
}) {
  const skin = SKINS[skinId] || SKINS.night;
  const clampedPreviewScale = Number.isFinite(previewScale) ? Math.max(0.25, Math.min(1, previewScale)) : 0.5;
  const scale = preview ? clampedPreviewScale : 1;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(FULL_W * scale);
  canvas.height = Math.round(FULL_H * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.save();
  if (scale !== 1) ctx.scale(scale, scale);

  const yearLabel = dataset.activeYear === 'all'
    ? (zh ? '全部记录' : 'ALL TIME')
    : String(dataset.activeYear);

  const cards = buildRecapCards(dataset, zh);
  const cardMeta = cards.find((c) => c.id === cardId) || cards[0];

  switch (cardId) {
    case 'cover':
      drawCoverCard(ctx, skin, dataset, { zh, yearLabel, coverLabelMode });
      break;
    case 'distance':
      drawDistanceCard(ctx, skin, dataset, { zh, showRegions });
      break;
    case 'elevation':
      drawElevationCard(ctx, skin, dataset, { zh });
      break;
    case 'rhythm':
      drawRhythmCard(ctx, skin, dataset, { zh });
      break;
    case 'hardest':
      drawHardestCard(ctx, skin, dataset, { zh });
      break;
    case 'solar':
      drawSolarCard(ctx, skin, dataset, { zh });
      break;
    case 'heart':
      drawHeartCard(ctx, skin, dataset, { zh });
      break;
    case 'persona':
    default:
      drawPersonaCard(ctx, skin, dataset, { zh });
      break;
  }

  drawHeaderFooter(ctx, skin, {
    tag: cardMeta.tag,
    yearLabel,
    zh,
    tracks: dataset.tracks,
    cardId,
  });

  ctx.restore();
  return canvas;
}
