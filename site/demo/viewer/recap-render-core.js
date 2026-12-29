// High-craft 9:16 (1080x1920) Canvas 2D poster renderer for Annual Trail Recap.
// Zero external dependencies; renders full track specimen wall, offline national map,
// independent elevation peak skyline, pro hardest-day telemetry, volumetric solar sky,
// and stacked Mountain DNA ridge waves.

import { FEET_PER_METER, METERS_PER_MILE, isImperial } from './format.js?v=f794fad3';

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
const FONT_MONO = '"Cascadia Mono", "Consolas", "PingFang SC", "Microsoft YaHei UI", ui-monospace, monospace';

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
  glass: {
    id: 'glass',
    isDark: true,
    isGlass: true,
    bgTop: '#071120',
    bgMid: '#0b1c32',
    bgBot: '#0d152a',
    cardBg: 'rgba(14, 24, 40, 0.19)',
    cardBgStrong: 'rgba(18, 30, 48, 0.28)',
    cardBorder: 'rgba(255, 255, 255, 0.28)',
    contour: 'rgba(148, 224, 255, 0.14)',
    ink: 'rgba(255, 255, 255, 0.96)',
    inkSoft: 'rgba(232, 242, 255, 0.80)',
    inkMute: 'rgba(205, 224, 246, 0.58)',
    accent: '#64d2ff',
    accentAlt: '#5ce1e6',
    gold: '#ffd60a',
    warm: '#ff9f0a',
    danger: '#ff6482',
    trackStroke: '#64d2ff',
    trackGlow: 'rgba(100, 210, 255, 0.42)',
    mapFill: 'rgba(32, 66, 108, 0.44)',
    mapStroke: 'rgba(130, 215, 255, 0.62)',
    mapGuide: 'rgba(130, 215, 255, 0.18)',
    dnaMask: '#0a182c',
  },
};

function trackTitle(tr, zh) {
  if (!tr) return '--';
  return (zh ? tr.smartNameZh : tr.smartNameEn) || tr.name || '--';
}

function fmtClockHour(hourFloat) {
  if (!Number.isFinite(hourFloat)) return '--:--';
  const totalMin = ((Math.round(hourFloat * 60) % 1440) + 1440) % 1440;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Formats a track date, preferring the track's timezone-corrected `YYYY-MM-DD` dayKey
 * so cross-timezone and cross-year tracks never drift to the viewer machine's local timezone.
 * @param {string | Date | null | undefined} dateOrDayKey
 * @param {boolean} zh
 * @param {Date | null} [fallbackDate]
 * @param {boolean} [monthOnly]
 */
function fmtDateShort(dateOrDayKey, zh, fallbackDate = null, monthOnly = false) {
  const enMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  if (typeof dateOrDayKey === 'string') {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateOrDayKey.trim());
    if (match) {
      const y = Number(match[1]);
      const m = Number(match[2]);
      const d = Number(match[3]);
      if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
        if (monthOnly) return zh ? `${m}月` : `${enMonths[m - 1]} ${y}`;
        return zh ? `${m}月${d}日` : `${y}.${String(m).padStart(2, '0')}.${String(d).padStart(2, '0')}`;
      }
    }
  }
  const date = dateOrDayKey instanceof Date ? dateOrDayKey : fallbackDate;
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
  const m = date.getMonth() + 1;
  const d = date.getDate();
  if (monthOnly) return zh ? `${m}月` : `${enMonths[m - 1]} ${date.getFullYear()}`;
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

/**
 * Apply fast rim-only thick-slab refraction + subtle RGB chromatic split on a Canvas 2D backing patch.
 * Interior pixels beyond `rimPx` are untouched for speed and crisp text contrast.
 */
function applyCanvasRimRefraction(patchCtx, pw, ph, radPx, rimPx) {
  if (pw < 24 || ph < 24 || rimPx < 3) return { luma: 0.14, contrast: 0.08 };
  let srcImg;
  try {
    srcImg = patchCtx.getImageData(0, 0, pw, ph);
  } catch {
    return { luma: 0.14, contrast: 0.08 };
  }
  const src = srcImg.data;

  // Fast 5x5 backdrop luminance & contrast probe for adaptive glass tint
  let lumaSum = 0;
  let lumaMin = 1;
  let lumaMax = 0;
  let samples = 0;
  for (let sy = 1; sy <= 5; sy += 1) {
    const py = Math.min(ph - 1, Math.floor((ph * sy) / 6));
    for (let sx = 1; sx <= 5; sx += 1) {
      const px = Math.min(pw - 1, Math.floor((pw * sx) / 6));
      const si = (py * pw + px) * 4;
      const lum = (0.2126 * src[si] + 0.7152 * src[si + 1] + 0.0722 * src[si + 2]) / 255;
      lumaSum += lum;
      if (lum < lumaMin) lumaMin = lum;
      if (lum > lumaMax) lumaMax = lum;
      samples += 1;
    }
  }
  const lumaStats = {
    luma: samples > 0 ? lumaSum / samples : 0.14,
    contrast: Math.max(0, lumaMax - lumaMin),
  };

  const outImg = patchCtx.createImageData(pw, ph);
  const dst = outImg.data;
  dst.set(src);

  const halfW = pw / 2;
  const halfH = ph / 2;
  const r = Math.max(0, Math.min(radPx, halfW, halfH));
  const innerW = Math.max(0, halfW - r);
  const innerH = Math.max(0, halfH - r);
  const offsetScale = 0.88 * rimPx;
  const split = 0.14;

  for (let y = 0; y < ph; y += 1) {
    const py = y + 0.5 - halfH;
    const ay = Math.abs(py);
    const sy = py < 0 ? -1 : 1;
    const qy = ay - innerH;
    const nearY = y < rimPx + 2 || y >= ph - rimPx - 2;

    for (let x = 0; x < pw; x += 1) {
      if (!nearY && x >= rimPx + 2 && x < pw - rimPx - 2) {
        x = pw - rimPx - 3;
        continue;
      }
      const px = x + 0.5 - halfW;
      const ax = Math.abs(px);
      const sx = px < 0 ? -1 : 1;
      const qx = ax - innerW;

      const outX = Math.max(qx, 0);
      const outY = Math.max(qy, 0);
      const outsideDist = Math.hypot(outX, outY);
      const insideDist = Math.min(Math.max(qx, qy), 0);
      const d = -(outsideDist + insideDist - r);
      if (d < 0 || d >= rimPx) continue;

      let nx = 0;
      let ny = 0;
      if (outsideDist > 1e-6) {
        nx = -(sx * (outX / outsideDist));
        ny = -(sy * (outY / outsideDist));
      } else if (qx > qy) {
        nx = -sx;
      } else {
        ny = -sy;
      }

      const baseOff = offsetScale * Math.pow(1 - d / rimPx, 2.6);
      const idx = (y * pw + x) * 4;

      const rx = Math.max(0, Math.min(pw - 1, Math.round(x + nx * baseOff * (1 + split))));
      const ry = Math.max(0, Math.min(ph - 1, Math.round(y + ny * baseOff * (1 + split))));
      const gx = Math.max(0, Math.min(pw - 1, Math.round(x + nx * baseOff)));
      const gy = Math.max(0, Math.min(ph - 1, Math.round(y + ny * baseOff)));
      const bx = Math.max(0, Math.min(pw - 1, Math.round(x + nx * baseOff * (1 - split))));
      const by = Math.max(0, Math.min(ph - 1, Math.round(y + ny * baseOff * (1 - split))));

      dst[idx] = src[(ry * pw + rx) * 4];
      dst[idx + 1] = src[(gy * pw + gx) * 4 + 1];
      dst[idx + 2] = src[(by * pw + bx) * 4 + 2];
      dst[idx + 3] = 255;
    }
  }
  patchCtx.putImageData(outImg, 0, 0);
  return lumaStats;
}

/**
 * Draw a poster card surface. For standard skins, renders the flat fill + border;
 * for the Liquid Glass (`glass`) skin, samples & blurs the backing canvas, applies
 * thick-slab rim refraction + RGB split, specular inner light, and beveled rim strokes.
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} skin
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {number} h
 * @param {number} r
 * @param {{ strong?: boolean, fill?: string | null, stroke?: string | null, lineWidth?: number, refract?: boolean }} [opts]
 */
function drawCardPanel(ctx, skin, x, y, w, h, r, {
  strong = false,
  fill = null,
  stroke = null,
  lineWidth = 1.5,
  refract = true,
} = {}) {
  if (!skin?.isGlass) {
    drawRoundedRect(ctx, x, y, w, h, r);
    ctx.fillStyle = fill || (strong ? skin.cardBgStrong : skin.cardBg);
    ctx.fill();
    if (stroke !== 'none') {
      ctx.strokeStyle = stroke || skin.cardBorder;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    }
    return;
  }

  // 1. Soft floating elevation shadow outside the glass slab
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, r);
  ctx.shadowColor = 'rgba(0, 6, 18, 0.38)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = 'rgba(10, 18, 32, 0.22)';
  ctx.fill();
  ctx.restore();

  // 2. Sample backing canvas -> light frosted blur + high saturation + rim refraction + adaptive luma probe
  let adaptiveLuma = null;
  if (typeof document !== 'undefined' && ctx.canvas) {
    const tf = typeof ctx.getTransform === 'function' ? ctx.getTransform() : { a: 1, d: 1, e: 0, f: 0 };
    const sx = Math.abs(tf.a) || 1;
    const sy = Math.abs(tf.d) || 1;
    const px = Math.max(0, Math.floor(x * sx + tf.e));
    const py = Math.max(0, Math.floor(y * sy + tf.f));
    const pw = Math.max(1, Math.min(ctx.canvas.width - px, Math.ceil(w * sx)));
    const ph = Math.max(1, Math.min(ctx.canvas.height - py, Math.ceil(h * sy)));
    if (pw > 2 && ph > 2) {
      const pad = Math.max(4, Math.round(12 * sx));
      const sx0 = Math.max(0, px - pad);
      const sy0 = Math.max(0, py - pad);
      const sw0 = Math.min(ctx.canvas.width - sx0, pw + pad * 2);
      const sh0 = Math.min(ctx.canvas.height - sy0, ph + pad * 2);

      const blurCanvas = document.createElement('canvas');
      blurCanvas.width = pw;
      blurCanvas.height = ph;
      const bctx = blurCanvas.getContext('2d', { willReadFrequently: true });
      if (bctx) {
        const blurPx = Math.max(1.5, Math.round(3.5 * sx));
        bctx.filter = `blur(${blurPx}px) saturate(1.92) brightness(0.95)`;
        bctx.drawImage(ctx.canvas, sx0, sy0, sw0, sh0, sx0 - px, sy0 - py, sw0, sh0);
        bctx.filter = 'none';

        if (refract && w >= 120 && h >= 72 && sx >= 0.45) {
          const rimLogical = Math.max(12, Math.min(34, Math.round(Math.min(w, h) / 3.6)));
          adaptiveLuma = applyCanvasRimRefraction(bctx, pw, ph, r * sx, Math.round(rimLogical * sx));
        }

        ctx.save();
        drawRoundedRect(ctx, x, y, w, h, r);
        ctx.clip();
        ctx.drawImage(blurCanvas, 0, 0, pw, ph, x, y, w, h);
        ctx.restore();
      }
      releaseCanvas(blurCanvas);
    }
  }

  // 3. Liquid glass tint + top-left specular inner glow + crystal diagonal glaze
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, r);
  ctx.clip();

  if (fill) {
    ctx.fillStyle = fill;
  } else if (adaptiveLuma) {
    const baseAlpha = strong ? 0.26 : 0.17;
    const boost = Math.min(0.14, Math.max(0, (adaptiveLuma.luma - 0.14) * 0.28 + adaptiveLuma.contrast * 0.16));
    const finalAlpha = Math.min(0.42, baseAlpha + boost);
    ctx.fillStyle = `rgba(14, 24, 40, ${finalAlpha.toFixed(3)})`;
  } else {
    ctx.fillStyle = strong ? skin.cardBgStrong : skin.cardBg;
  }
  ctx.fillRect(x, y, w, h);

  const isSmallCell = !refract || Math.min(w, h) < 200;
  const innerGlow = ctx.createRadialGradient(
    x + w * 0.10, y, 4,
    x + w * 0.14, y + h * 0.08, Math.max(w, h) * 0.68,
  );
  innerGlow.addColorStop(0, isSmallCell ? 'rgba(255, 255, 255, 0.085)' : 'rgba(255, 255, 255, 0.15)');
  innerGlow.addColorStop(0.36, isSmallCell ? 'rgba(255, 255, 255, 0.022)' : 'rgba(255, 255, 255, 0.04)');
  innerGlow.addColorStop(0.64, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = innerGlow;
  ctx.fillRect(x, y, w, h);

  const sheen = ctx.createLinearGradient(x, y, x + w, y + h);
  sheen.addColorStop(0, isSmallCell ? 'rgba(255, 255, 255, 0.055)' : 'rgba(255, 255, 255, 0.095)');
  sheen.addColorStop(0.38, 'rgba(255, 255, 255, 0.015)');
  sheen.addColorStop(0.68, 'rgba(255, 255, 255, 0)');
  sheen.addColorStop(1, 'rgba(130, 215, 255, 0.075)');
  ctx.fillStyle = sheen;
  ctx.fillRect(x, y, w, h);
  ctx.restore();

  // 4. Thick-slab specular inner rim bevel + crisp outer hairline
  if (stroke !== 'none') {
    ctx.save();
    drawRoundedRect(ctx, x + 0.75, y + 0.75, w - 1.5, h - 1.5, Math.max(0, r - 0.75));
    if (stroke && stroke !== skin.cardBorder) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = Math.max(1.5, lineWidth);
    } else {
      const rimGrad = ctx.createLinearGradient(x, y, x + w, y + h);
      rimGrad.addColorStop(0, isSmallCell ? 'rgba(255, 255, 255, 0.44)' : 'rgba(255, 255, 255, 0.66)');
      rimGrad.addColorStop(0.24, 'rgba(255, 255, 255, 0.24)');
      rimGrad.addColorStop(0.72, 'rgba(255, 255, 255, 0.13)');
      rimGrad.addColorStop(1, 'rgba(180, 232, 255, 0.40)');
      ctx.strokeStyle = rimGrad;
      ctx.lineWidth = Math.max(1.5, lineWidth);
    }
    ctx.stroke();

    if (!isSmallCell && r >= 14) {
      drawRoundedRect(ctx, x + 2.25, y + 2.25, w - 4.5, h - 4.5, Math.max(4, r - 2.25));
      const innerRim = ctx.createLinearGradient(x, y, x + w, y + h);
      innerRim.addColorStop(0, 'rgba(255, 255, 255, 0.12)');
      innerRim.addColorStop(0.5, 'rgba(255, 255, 255, 0.02)');
      innerRim.addColorStop(1, 'rgba(180, 232, 255, 0.08)');
      ctx.strokeStyle = innerRim;
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    drawRoundedRect(ctx, x, y, w, h, r);
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.30)';
    ctx.lineWidth = 0.75;
    ctx.stroke();
    ctx.restore();
  }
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

/**
 * Smart route-name truncation: when a long name ends with a distinguishing day or
 * loop suffix (e.g. "D1", "D1-D2", day number, loop type), preserve the suffix by
 * compressing the middle instead of hiding the differentiator at the end.
 */
function truncateTrackTitle(ctx, text, maxWidth) {
  const str = String(text || '');
  if (ctx.measureText(str).width <= maxWidth) return str;
  const match = str.match(/([\u00b7\s_-]*(?:D\d+(?:[-\u2013]\d+)?|\u7b2c[\u4e00\u4e8c\u4e09\u56db\u4e94\u516d\u4e03\u516b\u4e5d\u5341\d]+\u5929|[\u5927\u4e2d\u5c0f]?\u73af\u7ebf|\u8fde\u7a7f|\u5927\u7a7f\u8d8a|\u6b63\u7a7f|\u53cd\u7a7f|\u987a\u7a7f|\u9006\u7a7f))$/iu);
  if (match && typeof match.index === 'number' && match.index > 2) {
    const suffix = match[1].trimStart();
    if (ctx.measureText(`…${suffix}`).width <= maxWidth * 0.62) {
      let head = str.slice(0, match.index).trimEnd();
      while (head.length > 2 && ctx.measureText(`${head}…${suffix}`).width > maxWidth) {
        head = head.slice(0, -1);
      }
      if (head.length >= 2 && ctx.measureText(`${head}…${suffix}`).width <= maxWidth) {
        return `${head}…${suffix}`;
      }
    }
  }
  return truncateText(ctx, str, maxWidth);
}

const NAVY_TOPO_CACHE = new Map();
const MAX_NAVY_TOPO_CACHE = 8;
const MAX_HARDEST_DEM_CACHE = 8;
const HARDEST_DEM_RENDER_CACHE = new Map();
const MAX_HARDEST_DEM_RENDER_CACHE = 8;
const hardestDemCache = new Map();
const hardestDemInflight = new Map();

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
    const isGlassTopo = variant === 'glass';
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
        : isGlassTopo
          ? (isMajor ? 'rgba(142, 230, 255, 0.62)' : 'rgba(104, 198, 240, 0.38)')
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
      mctx.fillStyle = isGlassTopo
        ? 'rgba(255, 255, 255, 0.34)'
        : isGlacier
          ? 'rgba(255, 255, 255, 0.16)'
          : (isNightTopo ? 'rgba(255, 255, 255, 0.06)' : 'rgba(255, 255, 255, 0.03)');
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

  if (skin.id === 'glass') {
    // Rich multi-orb alpine aurora light field so glass cards refract vivid color & contours
    const orbs = [
      { x: FULL_W * 0.80, y: FULL_H * 0.16, r: 700, c0: 'rgba(100, 210, 255, 0.34)', c1: 'rgba(56, 189, 248, 0.12)' },
      { x: FULL_W * 0.18, y: FULL_H * 0.46, r: 660, c0: 'rgba(56, 211, 159, 0.24)', c1: 'rgba(20, 184, 166, 0.08)' },
      { x: FULL_W * 0.84, y: FULL_H * 0.56, r: 580, c0: 'rgba(96, 165, 250, 0.20)', c1: 'rgba(56, 189, 248, 0.06)' },
      { x: FULL_W * 0.72, y: FULL_H * 0.84, r: 680, c0: 'rgba(139, 92, 246, 0.26)', c1: 'rgba(99, 102, 241, 0.09)' },
    ];
    for (const orb of orbs) {
      const rg = ctx.createRadialGradient(orb.x, orb.y, 16, orb.x, orb.y, orb.r);
      rg.addColorStop(0, orb.c0);
      rg.addColorStop(0.55, orb.c1);
      rg.addColorStop(1, 'transparent');
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, FULL_W, FULL_H);
    }
    drawNavyTopographicContours(ctx, seed, 'glass');
    return;
  }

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

function drawHeaderFooter(ctx, skin, {
  tag,
  shortTitle = '',
  enSub = '',
  pageIndex = 0,
  totalPages = 8,
  yearLabel,
  zh,
  tracks,
  cardId = '',
}) {
  // Swiss cartographic top spectrum ribbon & millimeter ruler
  drawTopSpectrumRuler(ctx, skin, tracks);

  // S2 (F2): Refined Swiss Bergweg metal arrow blade on cylindrical post + Noto Sans SC / DengXian typography
  const accent = cardId === 'heart' ? skin.danger : skin.accent;
  const numStr = String(pageIndex + 1).padStart(2, '0');
  const totalStr = String(Math.max(1, totalPages)).padStart(2, '0');
  const titleText = shortTitle || tag;
  const rightNote = zh
    ? `${enSub || 'TRAIL'}  ·  ${numStr}/${totalStr}`
    : `${yearLabel}  ·  ${numStr}/${totalStr}`;

  const blade = skin.id === 'swiss'
    ? { top: '#ffffff', bot: '#f0f5f9', rim: 'rgba(34, 74, 110, 0.30)', inner: 'rgba(255, 255, 255, 0.95)', shadow: 'rgba(19, 32, 44, 0.16)' }
    : skin.id === 'navy'
      ? { top: '#1f3866', bot: '#15284c', rim: 'rgba(148, 180, 226, 0.38)', inner: 'rgba(255, 255, 255, 0.10)', shadow: 'rgba(0, 0, 0, 0.40)' }
      : skin.isGlass
        ? { top: 'rgba(160, 228, 255, 0.20)', bot: 'rgba(80, 150, 210, 0.10)', rim: 'rgba(200, 240, 255, 0.40)', inner: 'rgba(255, 255, 255, 0.16)', shadow: 'rgba(0, 0, 0, 0.38)' }
        : { top: '#182436', bot: '#101927', rim: 'rgba(255, 255, 255, 0.22)', inner: 'rgba(255, 255, 255, 0.08)', shadow: 'rgba(0, 0, 0, 0.42)' };

  ctx.save();
  const postX = 78;
  const y = 74;
  const bh = 42;
  const horizonY = 122;

  // Grounded horizon baseline with subtle left/right fade + micro cartographic ticks
  const lineGrad = ctx.createLinearGradient(52, 0, FULL_W - 52, 0);
  lineGrad.addColorStop(0, 'transparent');
  lineGrad.addColorStop(0.05, skin.cardBorder);
  lineGrad.addColorStop(0.93, skin.cardBorder);
  lineGrad.addColorStop(1, 'transparent');
  ctx.strokeStyle = lineGrad;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(52, horizonY);
  ctx.lineTo(FULL_W - 52, horizonY);
  ctx.stroke();

  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1.2;
  for (let tx = 240; tx <= FULL_W - 80; tx += 72) {
    const tickH = tx % 144 === 0 ? 7 : 4;
    ctx.beginPath();
    ctx.moveTo(tx, horizonY);
    ctx.lineTo(tx, horizonY - tickH);
    ctx.stroke();
  }

  // Deterministic subtle per-page weathering variation so all 8 pages feel like distinct trailhead signs
  const pageSeed = Math.abs(Number(pageIndex) || 0) % 8;
  const poleTilt = [0.016, -0.012, 0.020, -0.015, 0.018, -0.010, 0.014, -0.016][pageSeed];
  const bladeTilt = [-0.036, -0.028, -0.042, -0.032, -0.040, -0.030, -0.038, -0.034][pageSeed];
  const topNickX = 30 + ((pageSeed * 19) % 72);
  const botNickX = 48 + ((pageSeed * 27 + 23) % 66);

  // Slightly tilted weathered metallic pole anchored cleanly onto the horizon baseline
  ctx.save();
  ctx.translate(postX, horizonY);
  ctx.rotate(poleTilt);
  const poleH = horizonY - 36;
  const tracePole = () => {
    ctx.beginPath();
    ctx.moveTo(-4, -poleH + 4);
    ctx.quadraticCurveTo(-4, -poleH, 0, -poleH);
    ctx.quadraticCurveTo(4, -poleH, 4, -poleH + 4);
    ctx.lineTo(4, -poleH + 26);
    ctx.lineTo(2.7, -poleH + 29);
    ctx.lineTo(4, -poleH + 32);
    ctx.lineTo(4, -18);
    ctx.lineTo(3.0, -15);
    ctx.lineTo(4, -12);
    ctx.lineTo(4, 0);
    ctx.lineTo(-4, 0);
    ctx.lineTo(-4, -46);
    ctx.lineTo(-2.8, -49);
    ctx.lineTo(-4, -52);
    ctx.closePath();
  };
  const poleGrad = ctx.createLinearGradient(-4, 0, 4, 0);
  poleGrad.addColorStop(0, skin.inkMute);
  poleGrad.addColorStop(0.45, skin.inkSoft);
  poleGrad.addColorStop(1, skin.isDark ? 'rgba(65, 86, 118, 0.72)' : 'rgba(65, 82, 98, 0.62)');
  tracePole();
  ctx.fillStyle = poleGrad;
  ctx.fill();

  // Clip inside pole for brushed specular highlight + weathered scratches & base patina
  ctx.save();
  tracePole();
  ctx.clip();
  ctx.fillStyle = skin.isDark ? 'rgba(255, 255, 255, 0.24)' : 'rgba(255, 255, 255, 0.80)';
  ctx.fillRect(-2, -poleH + 4, 1.6, poleH - 12);
  // Subtle diagonal wear marks & scuff bands on the pole shaft
  ctx.strokeStyle = skin.isDark ? 'rgba(0, 0, 0, 0.32)' : 'rgba(24, 34, 46, 0.22)';
  ctx.lineWidth = 1.1;
  [[-4, -64, 4, -61], [-4, -34, 4, -37], [-3, -22, 4, -19], [-4, -10, 3, -8]].forEach(([x1, y1, x2, y2]) => {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  });
  // Slight oxidized/soil patina near the pole base
  const patinaGrad = ctx.createLinearGradient(0, -18, 0, 0);
  patinaGrad.addColorStop(0, 'transparent');
  patinaGrad.addColorStop(1, skin.isDark ? 'rgba(180, 120, 68, 0.34)' : 'rgba(128, 86, 46, 0.28)');
  ctx.fillStyle = patinaGrad;
  ctx.fillRect(-5, -18, 10, 18);
  ctx.restore();
  ctx.restore();

  // Grounded natural rock/slate cairn mound + tiny pebbles at the pole base
  ctx.save();
  const stoneFill = skin.isDark ? 'rgba(132, 152, 178, 0.46)' : 'rgba(92, 108, 124, 0.44)';
  const stoneHighlight = skin.isDark ? 'rgba(186, 206, 232, 0.28)' : 'rgba(255, 255, 255, 0.42)';
  ctx.fillStyle = stoneFill;
  ctx.beginPath();
  ctx.moveTo(postX - 16, horizonY + 1);
  ctx.quadraticCurveTo(postX - 7, horizonY - 7, postX, horizonY - 5.5);
  ctx.quadraticCurveTo(postX + 8, horizonY - 6.5, postX + 17, horizonY + 1);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = stoneHighlight;
  ctx.beginPath();
  ctx.ellipse(postX - 4, horizonY - 3.2, 5.5, 1.5, -0.18, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = stoneFill;
  ctx.globalAlpha = 0.65;
  ctx.beginPath();
  ctx.ellipse(postX + 24, horizonY - 0.5, 4, 1.8, -0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(postX - 22, horizonY - 0.4, 3, 1.4, 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // F2 trail signpost font (Noto Sans SC / DengXian / SimHei) with airy letter spacing for 2-char Chinese
  const titleFont = zh
    ? '700 25px "Noto Sans SC", "Source Han Sans SC", "DengXian", "SimHei", sans-serif'
    : '700 21px "Noto Sans SC", "Segoe UI Variable Display", "Segoe UI", sans-serif';
  const tracking = zh ? 7 : 1.5;
  ctx.font = titleFont;
  const chars = [...titleText];
  const textW = chars.reduce((sum, ch, idx) => sum + ctx.measureText(ch).width + (idx > 0 ? tracking : 0), 0);

  // Tilted lightly weathered blade (W1) pivoted at the pole mount
  ctx.save();
  ctx.translate(postX, y);
  ctx.rotate(bladeTilt);

  const bx = 4;
  const bTop = -bh / 2;
  const bBot = bh / 2;
  const bodyW = Math.max(158, Math.ceil(28 + textW + 40));
  const tipW = 24;

  const traceBlade = () => {
    ctx.beginPath();
    ctx.moveTo(bx, bTop);
    ctx.lineTo(bx + topNickX, bTop);
    ctx.lineTo(bx + topNickX + 3.5, bTop + 2.6);
    ctx.lineTo(bx + topNickX + 7.5, bTop);
    ctx.lineTo(bx + bodyW, bTop);
    ctx.lineTo(bx + bodyW + tipW - 1.8, -1.2);
    ctx.lineTo(bx + bodyW + tipW - 3.6, 1.8);
    ctx.lineTo(bx + bodyW, bBot);
    ctx.lineTo(bx + botNickX + 7.5, bBot);
    ctx.lineTo(bx + botNickX + 3.5, bBot - 2.8);
    ctx.lineTo(bx + botNickX, bBot);
    ctx.lineTo(bx, bBot);
    ctx.closePath();
  };

  // Soft physical drop shadow under metal blade
  ctx.save();
  ctx.shadowColor = blade.shadow;
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 5;
  traceBlade();
  const bGrad = ctx.createLinearGradient(0, bTop, 0, bBot);
  bGrad.addColorStop(0, blade.top);
  bGrad.addColorStop(1, blade.bot);
  ctx.fillStyle = bGrad;
  ctx.fill();
  ctx.restore();

  // Clip inside blade to paint subtle per-theme line motif, top bevel, Swiss Bergweg tip, and subtle wear scratches
  ctx.save();
  traceBlade();
  ctx.clip();

  // Per-theme signature micro line motif behind the signpost title
  const mw = bodyW - 16;
  ctx.save();
  ctx.strokeStyle = accent;
  ctx.globalAlpha = skin.isDark ? 0.22 : 0.16;
  ctx.lineWidth = 1.4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (cardId === 'cover') {
    for (let i = 0; i < 3; i += 1) {
      ctx.beginPath();
      ctx.moveTo(bx - 6, bTop + bh * (0.28 + i * 0.24));
      ctx.bezierCurveTo(
        bx + mw * 0.32, bTop + bh * (0.10 + i * 0.22),
        bx + mw * 0.65, bTop + bh * (0.50 + i * 0.20),
        bx + mw + 6, bTop + bh * (0.24 + i * 0.22),
      );
      ctx.stroke();
    }
  } else if (cardId === 'distance') {
    for (let gx = bx + 20; gx < bx + mw; gx += 22) {
      ctx.beginPath();
      ctx.moveTo(gx, bTop);
      ctx.lineTo(gx, bBot);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(bx, 0);
    ctx.lineTo(bx + mw, 0);
    ctx.stroke();
  } else if (cardId === 'elevation') {
    ctx.beginPath();
    ctx.moveTo(bx, bTop + bh * 0.82);
    ctx.lineTo(bx + mw * 0.24, bTop + bh * 0.42);
    ctx.lineTo(bx + mw * 0.42, bTop + bh * 0.58);
    ctx.lineTo(bx + mw * 0.66, bTop + bh * 0.18);
    ctx.lineTo(bx + mw * 0.85, bTop + bh * 0.52);
    ctx.lineTo(bx + mw, bTop + bh * 0.36);
    ctx.stroke();
  } else if (cardId === 'rhythm') {
    ctx.beginPath();
    for (let step = 0; step <= 40; step += 1) {
      const px = bx + (mw * step) / 40;
      const py = bTop + bh * 0.52 + Math.sin(step * 0.42) * bh * 0.26;
      if (step === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  } else if (cardId === 'hardest') {
    ctx.beginPath();
    ctx.moveTo(bx, bTop + bh * 0.86);
    ctx.lineTo(bx + mw * 0.30, bTop + bh * 0.22);
    ctx.lineTo(bx + mw * 0.48, bTop + bh * 0.60);
    ctx.lineTo(bx + mw * 0.72, bTop + bh * 0.14);
    ctx.lineTo(bx + mw, bTop + bh * 0.78);
    ctx.stroke();
  } else if (cardId === 'solar') {
    ctx.beginPath();
    ctx.arc(bx + mw * 0.56, bTop + bh * 1.18, bh * 1.15, Math.PI * 1.08, Math.PI * 1.92);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(bx + mw * 0.56, bTop + bh * 1.18, bh * 0.80, Math.PI * 1.12, Math.PI * 1.88);
    ctx.stroke();
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(bx + mw * 0.82, bTop + bh * 0.34, 3.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (cardId === 'heart') {
    ctx.beginPath();
    ctx.moveTo(bx, bTop + bh * 0.54);
    ctx.lineTo(bx + mw * 0.28, bTop + bh * 0.54);
    ctx.lineTo(bx + mw * 0.36, bTop + bh * 0.22);
    ctx.lineTo(bx + mw * 0.44, bTop + bh * 0.84);
    ctx.lineTo(bx + mw * 0.54, bTop + bh * 0.16);
    ctx.lineTo(bx + mw * 0.62, bTop + bh * 0.64);
    ctx.lineTo(bx + mw * 0.70, bTop + bh * 0.54);
    ctx.lineTo(bx + mw, bTop + bh * 0.54);
    ctx.stroke();
  } else {
    for (let r = 12; r <= 44; r += 10) {
      ctx.beginPath();
      ctx.arc(bx + mw * 0.5, 0, r, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.restore();

  ctx.fillStyle = blade.inner;
  ctx.fillRect(bx, bTop, bodyW + tipW, 2);

  const tipStart = bx + bodyW - 12;
  ctx.fillStyle = accent;
  ctx.fillRect(tipStart, bTop - 2, 11, bh + 4);
  ctx.fillStyle = skin.isDark ? 'rgba(255, 255, 255, 0.92)' : '#ffffff';
  ctx.fillRect(tipStart + 11, bTop - 2, 9, bh + 4);
  ctx.fillStyle = accent;
  ctx.fillRect(tipStart + 20, bTop - 2, tipW + 8, bh + 4);

  // Subtle diagonal wind/enamel wear scratches kept clear of the central title text
  ctx.strokeStyle = skin.isDark ? 'rgba(255, 255, 255, 0.16)' : 'rgba(24, 34, 46, 0.14)';
  ctx.lineWidth = 0.95;
  [[bodyW - 18, -13, bodyW - 4, 4], [bodyW + 3, -4, bodyW + 14, 7], [16, -15, 25, -6], [19, 9, 27, 17]].forEach(([x1, y1, x2, y2]) => {
    ctx.beginPath();
    ctx.moveTo(bx + x1, y1);
    ctx.lineTo(bx + x2, y2);
    ctx.stroke();
  });
  ctx.restore();

  // Crisp metallic rim
  traceBlade();
  ctx.strokeStyle = blade.rim;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Metal mounting bracket collars (tilted with the blade mount)
  ctx.fillStyle = skin.ink;
  drawRoundedRect(ctx, -5.5, bTop + 6, 11, 4.5, 1.5);
  ctx.fill();
  drawRoundedRect(ctx, -5.5, bBot - 10.5, 11, 4.5, 1.5);
  ctx.fill();

  // Two subtle rivets near the pole mount
  ctx.fillStyle = skin.inkMute;
  ctx.beginPath();
  ctx.arc(bx + 10, bTop + 9, 1.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(bx + 10, bBot - 9, 1.5, 0, Math.PI * 2);
  ctx.fill();

  // Centered spaced title inside blade
  const usableW = (bodyW - 14) - 18;
  let cx = bx + 18 + (usableW - textW) / 2;
  ctx.fillStyle = skin.ink;
  ctx.font = titleFont;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  chars.forEach((ch) => {
    ctx.fillText(ch, cx, 1);
    cx += ctx.measureText(ch).width + tracking;
  });
  ctx.restore();

  // Right trailhead English marker & page counter aligned with arrow direction
  ctx.textAlign = 'right';
  ctx.fillStyle = skin.inkMute;
  ctx.font = `600 15px ${FONT_MONO}`;
  fillTrackedText(ctx, rightNote, FULL_W - 72, y + 1, 1.2);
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
  fillTrackedText(ctx, zh ? '一瞥山 · TRAILVIEWER' : 'TRAILVIEWER · ANNUAL RECAP', 72, FULL_H - 54, 1.2);

  ctx.font = `600 20px ${FONT_MONO}`;
  ctx.fillStyle = skin.inkMute;
  ctx.textAlign = 'right';
  fillTrackedText(ctx, yearLabel, FULL_W - 72, FULL_H - 54, 1.4);
  ctx.restore();
}

const CJK_CHAR_RE = /[\u4e00-\u9fff]/;
const ALNUM_CHAR_RE = /[A-Za-z0-9]/;
const CJK_RUN_SPLIT_RE = /([\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]+|[^\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]+)/g;

/**
 * Draws text with explicit letter-spacing (in CSS px) and restores the previous context state.
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} text
 * @param {number} x
 * @param {number} y
 * @param {number} trackingPx
 * @returns {number} Measured width with tracking applied.
 */
function fillTrackedText(ctx, text, x, y, trackingPx) {
  ctx.save();
  if ('letterSpacing' in ctx && Number.isFinite(trackingPx)) {
    ctx.letterSpacing = `${trackingPx}px`;
  }
  ctx.fillText(text, x, y);
  const width = ctx.measureText(text).width;
  ctx.restore();
  return width;
}

/**
 * Draws CJK-Latin mixed copy with ~0.18em quarter-space gaps at Chinese/Latin-digit boundaries.
 * Respects current ctx.textAlign ('left' | 'center' | 'right').
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} text
 * @param {number} x
 * @param {number} y
 * @param {{ maxWidth?: number }} [opts]
 */
function fillAutoSpacedText(ctx, text, x, y, { maxWidth = 0 } = {}) {
  const safeText = maxWidth > 0 ? truncateText(ctx, text, maxWidth) : String(text || '');
  const runs = safeText.match(CJK_RUN_SPLIT_RE);
  if (!runs || runs.length <= 1) {
    ctx.fillText(safeText, x, y);
    return;
  }
  const fontMatch = /([0-9.]+)px/.exec(ctx.font);
  const px = fontMatch ? parseFloat(fontMatch[1]) : 24;
  const gap = px * 0.18;
  /** @type {Array<{ text: string, gapBefore: number, width: number }>} */
  const parts = [];
  let totalW = 0;
  for (let i = 0; i < runs.length; i += 1) {
    const raw = runs[i];
    const trimmed = raw.replace(/^\s+|\s+$/g, (ws) => (i > 0 && i < runs.length - 1 ? '' : ws));
    if (!trimmed) continue;
    let gapBefore = 0;
    if (parts.length > 0) {
      const prev = parts[parts.length - 1].text;
      const prevLast = prev[prev.length - 1] || '';
      const curFirst = trimmed[0] || '';
      const rawHasSpace = /^\s/.test(raw) || /\s$/.test(runs[i - 1] || '');
      if (rawHasSpace && ((CJK_CHAR_RE.test(prevLast) && ALNUM_CHAR_RE.test(curFirst))
        || (ALNUM_CHAR_RE.test(prevLast) && CJK_CHAR_RE.test(curFirst)))) {
        gapBefore = gap;
      } else if ((CJK_CHAR_RE.test(prevLast) && ALNUM_CHAR_RE.test(curFirst))
        || (ALNUM_CHAR_RE.test(prevLast) && CJK_CHAR_RE.test(curFirst))) {
        gapBefore = gap;
      } else if (rawHasSpace) {
        gapBefore = ctx.measureText(' ').width;
      }
    }
    const width = ctx.measureText(trimmed).width;
    parts.push({ text: trimmed, gapBefore, width });
    totalW += gapBefore + width;
  }
  const align = ctx.textAlign || 'left';
  let cursor = align === 'center' ? x - totalW / 2 : (align === 'right' ? x - totalW : x);
  ctx.save();
  ctx.textAlign = 'left';
  for (const part of parts) {
    cursor += part.gapBefore;
    ctx.fillText(part.text, cursor, y);
    cursor += part.width;
  }
  ctx.restore();
}

/**
 * Wraps multi-line copy into balanced lines (matching greedy line count while avoiding 1-2 char runts).
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} text
 * @param {number} maxWidth
 * @returns {string[]}
 */
function wrapBalancedText(ctx, text, maxWidth) {
  const chars = [...String(text || '')];
  const greedy = (limit) => {
    const out = [];
    let cur = '';
    for (const ch of chars) {
      const next = cur + ch;
      if (cur && ctx.measureText(next).width > limit) {
        out.push(cur.trimEnd());
        cur = ch.trimStart();
      } else {
        cur = next;
      }
    }
    if (cur) out.push(cur.trimEnd());
    return out;
  };
  const base = greedy(maxWidth);
  if (base.length <= 1) return base;
  let lo = maxWidth * 0.58;
  let hi = maxWidth;
  for (let i = 0; i < 9; i += 1) {
    const mid = (lo + hi) / 2;
    if (greedy(mid).length <= base.length) hi = mid;
    else lo = mid;
  }
  return greedy(hi);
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
export {
  distUnit,
  eleUnit,
  fmtDistVal,
  fmtDist,
  fmtDistRound,
  fmtKm,
  fmtKmRound,
  fmtEleVal,
  fmtEle,
  fmtEleShort,
  fmtClimbRate,
  tierLabels,
  FULL_W,
  FULL_H,
  FONT_SANS,
  FONT_MONO,
  SKINS,
  trackTitle,
  fmtClockHour,
  fmtDateShort,
  fmtDuration,
  fmtHours,
  fmtMinSpan,
  drawRoundedRect,
  drawCardPanel,
  truncateText,
  truncateTrackTitle,
  releaseCanvas,
  setBoundedMap,
  drawTopoBackground,
  drawTopSpectrumRuler,
  drawHeaderFooter,
  fillTrackedText,
  fillAutoSpacedText,
  wrapBalancedText,
  unwrapLonPolyline,
  unwrapLonNear,
  drawNormalizedPolyline,
  HARDEST_DEM_RENDER_CACHE,
  MAX_HARDEST_DEM_RENDER_CACHE,
  MAX_HARDEST_DEM_CACHE,
  drawNavyTopographicContours,
  hardestDemCache,
  hardestDemInflight,
};
