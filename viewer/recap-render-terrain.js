// Recap poster renderers: Hardest DEM Terrain and Solar 24H Astrolabe.
import { sampleElevationGrid } from './dem-elevation.js';
import { FEET_PER_METER, METERS_PER_MILE, formatSpeed, isImperial } from './format.js';
import {
  distUnit,
  eleUnit,
  fmtDistVal,
  fmtDist,
  fmtEleVal,
  fmtEle,
  fmtClimbRate,
  tierLabels,
  FULL_W,
  FULL_H,
  FONT_SANS,
  FONT_MONO,
  trackTitle,
  fmtClockHour,
  fmtDateShort,
  fmtDuration,
  fmtMinSpan,
  drawRoundedRect,
  truncateText,
  releaseCanvas,
  setBoundedMap,
  drawTopoBackground,
  drawNavyTopographicContours,
  unwrapLonPolyline,
  unwrapLonNear,
  HARDEST_DEM_RENDER_CACHE,
  MAX_HARDEST_DEM_RENDER_CACHE,
  MAX_HARDEST_DEM_CACHE,
  hardestDemCache,
  hardestDemInflight,
} from './recap-render-core.js';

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
  /**
   * @param {number} hStart
   * @param {number} hEnd
   * @param {string} rgb
   * @param {number} alphaStart
   * @param {number} alphaEnd
   * @param {string} lineCol
   * @param {string[] | null} [edgeLabels]
   */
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

  /** @type {any} */
  let earlyDot = null;
  /** @type {any} */
  let lateDot = null;
  /** @type {any} */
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
export { drawHardestCard, drawSolarCard };
