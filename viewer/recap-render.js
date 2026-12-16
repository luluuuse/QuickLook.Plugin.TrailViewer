// High-craft 9:16 (1080x1920) Canvas 2D poster renderer for Annual Trail Recap.
// Zero external dependencies; renders full track specimen wall, offline national map,
// independent elevation peak skyline, pro hardest-day telemetry, volumetric solar sky,
// and stacked Mountain DNA ridge waves.

import { CHINA_MAP_BOUNDS, CHINA_NINE_DASH, CHINA_PROVINCES } from './recap-china-map.js';
import { WORLD_MAP_POLYGONS } from './recap-regions.js';

export const RECAP_FULL_W = 1080;
export const RECAP_FULL_H = 1920;

const FULL_W = RECAP_FULL_W;
const FULL_H = RECAP_FULL_H;

const FONT_SANS = '"Segoe UI Variable Display", "Segoe UI", "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif';
const FONT_MONO = '"Cascadia Mono", "Consolas", ui-monospace, monospace';

const SKINS = {
  night: {
    id: 'night',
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
    bgTop: '#f6f2ea',
    bgMid: '#efe9dc',
    bgBot: '#e7dfd0',
    cardBg: 'rgba(25, 29, 36, 0.045)',
    cardBgStrong: 'rgba(25, 29, 36, 0.075)',
    cardBorder: 'rgba(25, 29, 36, 0.13)',
    contour: 'rgba(85, 74, 56, 0.08)',
    ink: '#161a20',
    inkSoft: 'rgba(22, 26, 32, 0.74)',
    inkMute: 'rgba(22, 26, 32, 0.48)',
    accent: '#d63626',
    accentAlt: '#1c5d44',
    gold: '#b86b11',
    warm: '#c96f16',
    danger: '#c82333',
    trackStroke: '#d63626',
    trackGlow: 'rgba(214, 54, 38, 0.18)',
    mapFill: 'rgba(28, 93, 68, 0.10)',
    mapStroke: 'rgba(28, 93, 68, 0.48)',
    mapGuide: 'rgba(28, 93, 68, 0.16)',
    dnaMask: '#f0eadf',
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
  const rad = Math.min(r, w / 2, h / 2);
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

function drawTopoBackground(ctx, skin, seed = 1) {
  const grad = ctx.createLinearGradient(0, 0, 0, FULL_H);
  grad.addColorStop(0, skin.bgTop);
  grad.addColorStop(0.55, skin.bgMid);
  grad.addColorStop(1, skin.bgBot);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, FULL_W, FULL_H);

  // Subtle radial ambient glow
  const glow = ctx.createRadialGradient(FULL_W * 0.78, FULL_H * 0.16, 20, FULL_W * 0.78, FULL_H * 0.16, 620);
  glow.addColorStop(0, skin.id === 'night' ? 'rgba(56, 211, 159, 0.08)' : 'rgba(214, 54, 38, 0.055)');
  glow.addColorStop(1, 'transparent');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, FULL_W, FULL_H);

  // Subtle topographic contour waves
  ctx.save();
  ctx.strokeStyle = skin.contour;
  ctx.lineWidth = 2;
  for (let i = 0; i < 15; i++) {
    const baseY = 140 + i * 126 + ((seed * 37) % 55);
    ctx.beginPath();
    for (let x = -40; x <= FULL_W + 40; x += 60) {
      const wave = Math.sin(x * 0.0052 + i * 0.85 + seed) * 34
        + Math.cos(x * 0.011 - i * 0.5) * 16;
      const y = baseY + wave;
      if (x === -40) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawHeaderFooter(ctx, skin, { tag, pageIndex, totalPages, yearLabel, zh }) {
  // Top tag & page counter
  ctx.save();
  ctx.font = `700 22px ${FONT_MONO}`;
  ctx.fillStyle = skin.accent;
  ctx.textBaseline = 'middle';
  ctx.fillText(tag, 72, 82);

  ctx.font = `600 21px ${FONT_MONO}`;
  ctx.fillStyle = skin.inkMute;
  ctx.textAlign = 'right';
  const pageText = `${String(pageIndex + 1).padStart(2, '0')} / ${String(totalPages).padStart(2, '0')}`;
  ctx.fillText(pageText, FULL_W - 72, 82);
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

function drawNormalizedPolyline(ctx, polyline, box, { stroke, glow, lineWidth = 4, showEnds = false }) {
  if (!Array.isArray(polyline) || polyline.length < 2) return null;
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  for (const p of polyline) {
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
    polyline.forEach((p, idx) => {
      const pt = project(p);
      if (idx === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.stroke();
  }
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  polyline.forEach((p, idx) => {
    const pt = project(p);
    if (idx === 0) ctx.moveTo(pt.x, pt.y);
    else ctx.lineTo(pt.x, pt.y);
  });
  ctx.stroke();

  if (showEnds) {
    const sPt = project(polyline[0]);
    const ePt = project(polyline[polyline.length - 1]);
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
  ctx.fillStyle = skin.accent;
  ctx.fillText(zh ? '年度山野轨迹图鉴' : 'ANNUAL TRAIL ATLAS', 72, 306);

  ctx.font = `500 24px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  const days = ds.totalMountainDays || ds.tripCount;
  const sub = days > ds.tripCount
    ? (zh
      ? `收录全部 ${ds.trackCount} 条轨迹 · ${ds.tripCount} 次进山 · 共 ${days} 天山野`
      : `All ${ds.trackCount} tracks · ${ds.tripCount} trips · ${days} days outdoors`)
    : (zh
      ? `收录全部 ${ds.trackCount} 条轨迹 · 累计 ${ds.tripCount} 次走进山野`
      : `All ${ds.trackCount} recorded tracks · ${ds.tripCount} outdoor journeys`);
  ctx.fillText(sub, 72, 352);
  ctx.restore();

  const highlights = zh
    ? (Array.isArray(ds.highlightPeakNames) ? ds.highlightPeakNames : [])
    : (Array.isArray(ds.highlightPeakNamesEn) ? ds.highlightPeakNamesEn : []);
  const hasRibbon = highlights.length > 0;

  // Full adaptive specimen grid displaying EVERY track
  const tracks = ds.chronologicalTracks?.length ? ds.chronologicalTracks : ds.tracks;
  const count = tracks.length;
  const stageX = 72;
  const stageY = 390;
  const stageW = FULL_W - 144;
  const stageH = hasRibbon ? 1086 : 1170;

  let cols = 3;
  if (count <= 4) cols = 2;
  else if (count <= 12) cols = 3;
  else if (count <= 20) cols = 4;
  else if (count <= 30) cols = 5;
  else cols = 6;
  const rows = Math.max(1, Math.ceil(count / cols));
  const gap = count > 20 ? 10 : count > 12 ? 14 : 18;
  const cellW = (stageW - gap * (cols - 1)) / cols;
  const cellH = Math.min(260, (stageH - gap * (rows - 1)) / rows);
  const totalGridH = rows * cellH + gap * (rows - 1);
  const startY = stageY + Math.max(0, (stageH - totalGridH) / 2);

  const isCleanMode = coverLabelMode === 'clean';
  const isNameMode = coverLabelMode === 'name';
  const labelFontSize = cols >= 5 ? (isNameMode ? 14 : 13.5) : cols === 4 ? 17 : 20;
  const subFontSize = cols >= 5 ? 11.5 : cols === 4 ? 13.5 : 15;
  const labelBandH = isCleanMode ? 8 : (cols >= 5 ? 36 : cols === 4 ? 44 : 52);
  const strokeW = cols >= 5 ? 2.5 : cols === 4 ? 3.1 : 3.7;

  const hardestId = ds.hardestTrack?.id;
  tracks.forEach((tr, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const cx = stageX + col * (cellW + gap);
    const cy = startY + row * (cellH + gap);
    const isStar = tr.id === hardestId;

    ctx.save();
    drawRoundedRect(ctx, cx, cy, cellW, cellH, cols >= 5 ? 12 : 16);
    ctx.fillStyle = isStar ? skin.cardBgStrong : skin.cardBg;
    ctx.fill();
    ctx.strokeStyle = isStar ? skin.accent : skin.cardBorder;
    ctx.lineWidth = isStar ? 2 : 1.2;
    ctx.stroke();

    // Subtle index tag top-left
    if (cols <= 4) {
      ctx.font = `600 13px ${FONT_MONO}`;
      ctx.fillStyle = skin.inkMute;
      ctx.fillText(String(idx + 1).padStart(2, '0'), cx + 12, cy + 20);
    }

    // Track polyline box
    const padX = cols >= 5 ? 10 : 18;
    const padTop = isCleanMode ? (cols >= 5 ? 10 : 18) : (cols >= 5 ? 11 : 22);
    const polyBox = {
      x: cx + padX,
      y: cy + padTop,
      w: Math.max(20, cellW - padX * 2),
      h: Math.max(20, cellH - padTop - labelBandH - 4),
    };
    const strokeColor = isStar ? skin.gold : (idx % 3 === 0 ? skin.accent : idx % 3 === 1 ? skin.accentAlt : skin.trackStroke);
    drawNormalizedPolyline(ctx, tr.polyline, polyBox, {
      stroke: strokeColor,
      glow: isStar ? 'rgba(251, 191, 36, 0.28)' : skin.trackGlow,
      lineWidth: strokeW,
      showEnds: cols <= 4,
    });

    if (!isCleanMode) {
      const kmStr = `${(tr.distanceMeters / 1000).toFixed(1)}km`;
      ctx.textAlign = 'center';
      if (isNameMode) {
        const title = trackTitle(tr, zh);
        ctx.font = `700 ${labelFontSize}px ${FONT_SANS}`;
        ctx.fillStyle = skin.ink;
        ctx.fillText(truncateText(ctx, title, cellW - 14), cx + cellW / 2, cy + cellH - (cols >= 5 ? 19 : 26));

        ctx.font = `600 ${subFontSize}px ${FONT_MONO}`;
        ctx.fillStyle = skin.inkMute;
        const metaStr = tr.maxEle ? `${kmStr} · ${tr.maxEle}m` : kmStr;
        ctx.fillText(truncateText(ctx, metaStr, cellW - 12), cx + cellW / 2, cy + cellH - (cols >= 5 ? 6 : 10));
      } else {
        // Default uniform specimen label: MM.DD · XX.Xkm + ascent/maxEle
        const primary = `${fmtSpecimenDate(tr, idx)} · ${kmStr}`;
        ctx.font = `700 ${labelFontSize}px ${FONT_MONO}`;
        ctx.fillStyle = skin.ink;
        ctx.fillText(truncateText(ctx, primary, cellW - 12), cx + cellW / 2, cy + cellH - (cols >= 5 ? 19 : 26));

        ctx.font = `600 ${subFontSize}px ${FONT_MONO}`;
        ctx.fillStyle = skin.inkMute;
        const secondary = tr.ascent > 0
          ? `+${Math.round(tr.ascent)}m`
          : (tr.maxEle ? `${tr.maxEle}m` : (tr.isLoop ? (zh ? '环线' : 'Loop') : ''));
        if (secondary) {
          ctx.fillText(truncateText(ctx, secondary, cellW - 12), cx + cellW / 2, cy + cellH - (cols >= 5 ? 6 : 10));
        }
      }
    }
    ctx.restore();
  });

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

    const badgeText = zh ? '年度山野名录' : 'NOTABLE PEAKS';
    ctx.font = `700 18px ${FONT_SANS}`;
    const badgeW = ctx.measureText(badgeText).width + 26;
    drawRoundedRect(ctx, 88, ribY + 18, badgeW, 38, 10);
    ctx.fillStyle = skin.id === 'night' ? 'rgba(56, 211, 159, 0.16)' : 'rgba(214, 54, 38, 0.12)';
    ctx.fill();
    ctx.fillStyle = skin.accent;
    ctx.textBaseline = 'middle';
    ctx.fillText(badgeText, 101, ribY + 37);

    const listStartX = 88 + badgeW + 18;
    const listMaxW = FULL_W - 72 - listStartX - 20;
    ctx.font = `600 21px ${FONT_SANS}`;
    ctx.fillStyle = skin.inkSoft;
    const joined = highlights.join(' · ');
    ctx.fillText(truncateText(ctx, joined, listMaxW), listStartX, ribY + 37);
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

  const metrics = [
    { val: String(ds.trackCount), label: zh ? '总轨迹' : 'TRACKS' },
    { val: String(ds.tripCount), label: zh ? '进山次数' : 'TRIPS' },
    { val: `${(ds.totalDistanceMeters / 1000).toFixed(0)} km`, label: zh ? '累计里程' : 'DISTANCE' },
    { val: `+${ds.totalAscent.toLocaleString()} m`, label: zh ? '累计爬升' : 'ASCENT' },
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
    ctx.font = `800 38px ${FONT_SANS}`;
    ctx.fillStyle = i >= 2 ? skin.accent : skin.ink;
    ctx.fillText(m.val, mx, boxY + 82);
    ctx.font = `600 19px ${FONT_SANS}`;
    ctx.fillStyle = skin.inkMute;
    ctx.fillText(m.label, mx, boxY + 128);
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
    ctx.stroke();
  }
}

function drawDistanceCard(ctx, skin, ds, { zh, showRegions }) {
  drawTopoBackground(ctx, skin, 2);

  const km = ds.totalDistanceMeters / 1000;
  ctx.save();
  ctx.font = `800 112px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  ctx.fillText(km.toFixed(1), 72, 248);
  const numW = ctx.measureText(km.toFixed(1)).width;
  ctx.font = `700 40px ${FONT_SANS}`;
  ctx.fillStyle = skin.accent;
  ctx.fillText('km', 72 + numW + 16, 248);

  ctx.font = `600 27px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  const subtitle = showRegions && ds.provinceCount > 0
    ? (zh ? `足迹跨越 ${ds.provinceCount} 个省市 · ${ds.regions.length} 片山野版图` : `Across ${ds.provinceCount} regions · ${ds.regions.length} mountain hubs`)
    : (zh ? `全年双脚丈量山河 · 最大地理跨度 ${ds.spanKm} 公里` : `Footprints spanning ${ds.spanKm} km across the wild`);
  ctx.fillText(subtitle, 72, 314);
  ctx.restore();

  // National Map Stage (generous 9:16 center stage)
  const mapX = 56;
  const mapY = 365;
  const mapW = FULL_W - 112;
  const mapH = 875;

  ctx.save();
  drawRoundedRect(ctx, mapX, mapY, mapW, mapH, 28);
  ctx.fillStyle = skin.cardBg;
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.clip();

  // Subtle lat/lon cartographic grid inside map frame
  ctx.strokeStyle = skin.id === 'night' ? 'rgba(130, 180, 235, 0.06)' : 'rgba(25, 29, 36, 0.05)';
  ctx.lineWidth = 1;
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

  let project;
  const visitedSet = new Set(Array.isArray(ds.visitedProvinceIds) ? ds.visitedProvinceIds : []);
  if (ds.isChinaOnly) {
    const { minLon, maxLon, minLat, maxLat } = CHINA_MAP_BOUNDS;
    const cosLat = Math.cos((35 * Math.PI) / 180);
    const spanX = (maxLon - minLon) * cosLat;
    const spanY = maxLat - minLat;
    const padX = 44;
    const padY = 58;
    const scale = Math.min((mapW - padX * 2) / spanX, (mapH - padY * 2) / spanY);
    const ox = mapX + (mapW - spanX * scale) / 2;
    const oy = mapY + (mapH - spanY * scale) / 2 + 6;
    project = (lon, lat) => ({
      x: ox + (lon - minLon) * cosLat * scale,
      y: oy + (maxLat - lat) * scale,
    });

    const visitedFill = skin.id === 'night' ? 'rgba(56, 211, 159, 0.22)' : 'rgba(214, 54, 38, 0.16)';
    const visitedStroke = skin.id === 'night' ? 'rgba(75, 227, 181, 0.72)' : 'rgba(214, 54, 38, 0.62)';
    const baseFill = skin.id === 'night' ? 'rgba(24, 42, 68, 0.64)' : 'rgba(28, 93, 68, 0.08)';
    const baseStroke = skin.id === 'night' ? 'rgba(130, 178, 225, 0.34)' : 'rgba(28, 93, 68, 0.34)';

    // Draw unvisited provinces first, then visited provinces on top so lit borders stay crisp
    for (const prov of CHINA_PROVINCES) {
      if (visitedSet.has(prov.id)) continue;
      for (const ring of prov.rings) {
        drawMapPoly(ctx, ring, project, { fill: baseFill, stroke: baseStroke, lineWidth: 1.15 });
      }
    }
    for (const prov of CHINA_PROVINCES) {
      if (!visitedSet.has(prov.id)) continue;
      for (const ring of prov.rings) {
        drawMapPoly(ctx, ring, project, { fill: visitedFill, stroke: visitedStroke, lineWidth: 1.6 });
      }
    }

    // Standard South China Sea inset frame bottom-right
    const inW = 136;
    const inH = 172;
    const inX = mapX + mapW - inW - 22;
    const inY = mapY + mapH - inH - 22;
    ctx.save();
    drawRoundedRect(ctx, inX, inY, inW, inH, 12);
    ctx.fillStyle = skin.id === 'night' ? 'rgba(10, 17, 29, 0.84)' : 'rgba(244, 238, 226, 0.88)';
    ctx.fill();
    ctx.strokeStyle = skin.cardBorder;
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.clip();

    const inProject = (lon, lat) => ({
      x: inX + ((lon - 106.5) / 17.5) * inW,
      y: inY + ((24.2 - lat) / 21.0) * inH,
    });
    for (const prov of CHINA_PROVINCES) {
      if (prov.id !== 460000 && prov.id !== 710000) continue;
      for (const ring of prov.rings) {
        drawMapPoly(ctx, ring, inProject, {
          fill: visitedSet.has(prov.id) ? visitedFill : baseFill,
          stroke: visitedSet.has(prov.id) ? visitedStroke : baseStroke,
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

    // Subtle map badge top-left
    ctx.font = `700 17px ${FONT_MONO}`;
    ctx.fillStyle = skin.inkMute;
    const provBadge = visitedSet.size > 0
      ? (zh ? `CHINA · 已点亮 ${visitedSet.size} / 34 个省级行政区` : `CHINA · ${visitedSet.size} / 34 PROVINCES LIT`)
      : (zh ? 'CHINA · 中国山野版图' : 'CHINA · NATIONAL FOOTPRINT');
    ctx.fillText(provBadge, mapX + 26, mapY + 38);
  } else {
    // World map silhouette
    const padX = 36;
    const padY = 80;
    const scaleX = (mapW - padX * 2) / 360;
    const scaleY = (mapH - padY * 2) / 150;
    const scale = Math.min(scaleX, scaleY);
    const ox = mapX + (mapW - 360 * scale) / 2;
    const oy = mapY + (mapH - 150 * scale) / 2;
    project = (lon, lat) => ({
      x: ox + (lon + 180) * scale,
      y: oy + (80 - lat) * scale,
    });
    for (const poly of WORLD_MAP_POLYGONS) {
      drawMapPoly(ctx, poly, project, { fill: skin.mapFill, stroke: skin.mapStroke, lineWidth: 1.8 });
    }
    ctx.font = `700 17px ${FONT_MONO}`;
    ctx.fillStyle = skin.inkMute;
    ctx.fillText(zh ? 'WORLD · 全球山野足迹' : 'WORLD · GLOBAL FOOTPRINT', mapX + 26, mapY + 38);
  }

  // Pure precise coordinate beacons ONLY (zero cluttered text annotations on the map)
  const ordered = ds.chronologicalTracks?.length ? ds.chronologicalTracks : ds.tracks;
  /** @type {Array<{ x: number, y: number, count: number, isHardest: boolean }>} */
  const beacons = [];
  const hardestId = ds.hardestTrack?.id;
  for (const tr of ordered) {
    const pt = project(tr.centroid.lon, tr.centroid.lat);
    const hit = beacons.find((b) => Math.hypot(b.x - pt.x, b.y - pt.y) < 12);
    if (hit) {
      hit.count += 1;
      if (tr.id === hardestId) hit.isHardest = true;
    } else {
      beacons.push({ x: pt.x, y: pt.y, count: 1, isHardest: tr.id === hardestId });
    }
  }

  beacons.sort((a, b) => a.count - b.count);
  for (const b of beacons) {
    const r = Math.min(11, 4.8 + Math.sqrt(b.count) * 1.9);
    const dotColor = b.isHardest ? skin.gold : skin.accent;
    const halo = ctx.createRadialGradient(b.x, b.y, 1, b.x, b.y, r * 4.2);
    halo.addColorStop(0, b.isHardest
      ? 'rgba(251, 191, 36, 0.58)'
      : (skin.id === 'night' ? 'rgba(56, 211, 159, 0.56)' : 'rgba(214, 54, 38, 0.44)'));
    halo.addColorStop(1, 'transparent');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(b.x, b.y, r * 4.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = dotColor;
    ctx.beginPath();
    ctx.arc(b.x, b.y, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(b.x, b.y, Math.max(2, r * 0.42), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Region chips section
  if (showRegions && ds.regions.length > 0) {
    ctx.save();
    let chipX = 72;
    let chipY = 1280;
    const maxRowX = FULL_W - 72;
    ctx.font = `600 22px ${FONT_SANS}`;
    for (const r of ds.regions.slice(0, 10)) {
      const label = `${zh ? r.zh : r.en} ×${r.count}`;
      const w = ctx.measureText(label).width + 32;
      if (chipX + w > maxRowX) {
        chipX = 72;
        chipY += 54;
        if (chipY > 1420) break;
      }
      drawRoundedRect(ctx, chipX, chipY, w, 42, 21);
      ctx.fillStyle = skin.cardBgStrong;
      ctx.fill();
      ctx.strokeStyle = skin.cardBorder;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = skin.ink;
      ctx.textBaseline = 'middle';
      ctx.fillText(label, chipX + 16, chipY + 21);
      chipX += w + 12;
    }
    ctx.restore();
  }

  // Bottom 2-column summary cards (Longest Journey w/ multi-day awareness + Geographic Span)
  const bY = 1525;
  const bH = 240;
  const bGap = 20;
  const bW = (FULL_W - 144 - bGap) / 2;

  // Left card: Longest journey (clearly distinguishes multi-day trek vs single-day hike)
  ctx.save();
  drawRoundedRect(ctx, 72, bY, bW, bH, 24);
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
  ctx.fillText(tripHeading, 100, bY + 46);

  const tripKm = trip ? (trip.totalDistanceMeters / 1000).toFixed(1) : (ds.longestTrack ? (ds.longestTrack.distanceMeters / 1000).toFixed(1) : null);
  ctx.font = `800 54px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  ctx.fillText(tripKm ? `${tripKm} km` : '--', 100, bY + 122);

  const tripTitle = trackTitle(trip?.primaryTrack || ds.longestTrack, zh);
  ctx.font = `600 22px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  ctx.fillText(truncateText(ctx, tripTitle, bW - 56), 100, bY + 174);

  if (isMultiTrip && singleDay && singleDay.distanceMeters > 0) {
    ctx.font = `600 18px ${FONT_MONO}`;
    ctx.fillStyle = skin.inkMute;
    const sdText = zh
      ? `单日极限 ${(singleDay.distanceMeters / 1000).toFixed(1)} km`
      : `Best single day ${(singleDay.distanceMeters / 1000).toFixed(1)} km`;
    ctx.fillText(truncateText(ctx, sdText, bW - 56), 100, bY + 210);
  }
  ctx.restore();

  // Right card: Geographic span & N/S extremes
  const rx = 72 + bW + bGap;
  ctx.save();
  drawRoundedRect(ctx, rx, bY, bW, bH, 24);
  ctx.fillStyle = skin.cardBg;
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.font = `700 20px ${FONT_SANS}`;
  ctx.fillStyle = skin.accentAlt;
  ctx.fillText(zh ? '山河最大跨度' : 'GEOGRAPHIC SPAN', rx + 28, bY + 46);
  ctx.font = `800 54px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  ctx.fillText(`${ds.spanKm.toLocaleString()} km`, rx + 28, bY + 124);

  const nName = ds.extremes.northTrack ? trackTitle(ds.extremes.northTrack, zh) : '--';
  const sName = ds.extremes.southTrack ? trackTitle(ds.extremes.southTrack, zh) : '--';
  ctx.font = `600 21px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  ctx.fillText(truncateText(ctx, zh ? `北至 ${nName} · 南至 ${sName}` : `N: ${nName} · S: ${sName}`, bW - 56), rx + 28, bY + 186);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Card 3: Elevation — Vertical Altitude Scale + Top 5 Independent Peak Skyline
// ---------------------------------------------------------------------------
function drawElevationCard(ctx, skin, ds, { zh }) {
  drawTopoBackground(ctx, skin, 3);

  // Hero: Total Ascent + Everest progress bar
  ctx.save();
  ctx.font = `800 108px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  const ascStr = `+${ds.totalAscent.toLocaleString()}`;
  ctx.fillText(ascStr, 72, 242);
  const wNum = ctx.measureText(ascStr).width;
  ctx.font = `700 38px ${FONT_SANS}`;
  ctx.fillStyle = skin.accent;
  ctx.fillText('m', 72 + wNum + 14, 242);

  ctx.font = `600 27px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  const evRatio = ds.everestRatio.toFixed(2);
  ctx.fillText(
    zh ? `相当于攀登了 ${evRatio} 座珠穆朗玛峰（8,848.86m）` : `Equivalent to climbing ${evRatio}× Mt. Everest`,
    72,
    304,
  );

  // Everest visual gauge bar
  const barX = 72;
  const barY = 336;
  const barW = FULL_W - 144;
  const barH = 14;
  drawRoundedRect(ctx, barX, barY, barW, barH, 7);
  ctx.fillStyle = skin.cardBgStrong;
  ctx.fill();
  const fillFrac = Math.max(0.06, Math.min(1, ds.everestRatio / Math.max(1, Math.ceil(ds.everestRatio))));
  drawRoundedRect(ctx, barX, barY, barW * fillFrac, barH, 7);
  const barGrad = ctx.createLinearGradient(barX, barY, barX + barW, barY);
  barGrad.addColorStop(0, skin.accentAlt);
  barGrad.addColorStop(0.6, skin.accent);
  barGrad.addColorStop(1, skin.gold);
  ctx.fillStyle = barGrad;
  ctx.fill();
  ctx.restore();

  // Main Stage: Vertical Altitude Ruler + Top 5 Independent Mountain Peaks (zero overlap!)
  const stageX = 72;
  const stageY = 390;
  const stageW = FULL_W - 144;
  const stageH = 980;

  ctx.save();
  drawRoundedRect(ctx, stageX, stageY, stageW, stageH, 28);
  ctx.fillStyle = skin.cardBg;
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.font = `700 22px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  ctx.fillText(zh ? '年度登顶海拔天际线 · TOP 5 独立山峰对比' : 'TOP 5 SUMMIT SKYLINE · TRUE ELEVATION SCALE', stageX + 30, stageY + 46);

  const peaks = (ds.topElevationTracks || []).slice(0, 5).sort((a, b) => (a.maxEle || 0) - (b.maxEle || 0));
  const highestEle = peaks.length ? Math.max(...peaks.map((p) => p.maxEle || 0)) : 2000;
  const stepEle = highestEle > 4000 ? 1000 : highestEle > 2000 ? 500 : 500;
  const maxAxisEle = Math.max(1000, Math.ceil((highestEle * 1.16) / stepEle) * stepEle);

  const rulerLeft = stageX + 94;
  const plotRight = stageX + stageW - 34;
  const plotTop = stageY + 125;
  const plotBot = stageY + stageH - 95;
  const plotW = plotRight - rulerLeft;
  const plotH = plotBot - plotTop;

  const yForEle = (ele) => plotBot - (Math.max(0, ele) / maxAxisEle) * plotH;

  // Horizontal altitude grid lines + zone labels
  const zoneLabels = {
    1000: zh ? '林线' : 'Timberline',
    2000: zh ? '亚高山' : 'Subalpine',
    3000: zh ? '高原线' : 'Alpine',
    4000: zh ? '雪线' : 'Snowline',
    5000: zh ? '极境' : 'Extreme',
  };
  for (let e = 0; e <= maxAxisEle; e += stepEle) {
    const gy = yForEle(e);
    ctx.strokeStyle = e === 0 ? skin.cardBorder : (skin.id === 'night' ? 'rgba(255,255,255,0.08)' : 'rgba(25,29,36,0.08)');
    ctx.lineWidth = e === 0 ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(rulerLeft, gy);
    ctx.lineTo(plotRight, gy);
    ctx.stroke();

    ctx.font = `600 17px ${FONT_MONO}`;
    ctx.fillStyle = skin.inkMute;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${e}m`, rulerLeft - 14, gy);

    if (zoneLabels[e] && e < maxAxisEle) {
      ctx.font = `600 15px ${FONT_SANS}`;
      ctx.fillStyle = skin.inkMute;
      ctx.textAlign = 'right';
      ctx.fillText(zoneLabels[e], plotRight - 4, gy - 12);
    }
  }

  // Draw each mountain peak in its own independent horizontal slot
  if (peaks.length > 0) {
    const slotGap = 18;
    const slotW = (plotW - slotGap * (peaks.length - 1)) / peaks.length;

    peaks.forEach((tr, idx) => {
      const sx = rulerLeft + idx * (slotW + slotGap);
      const isHighest = idx === peaks.length - 1;
      const peakEle = tr.maxEle || 0;
      const peakY = yForEle(peakEle);

      // Build clean mountain silhouette from real elevation samples (or stylized ridge fallback)
      const samples = tr.eleSamples?.length >= 4 ? tr.eleSamples : null;
      let peakXAtTop = sx + slotW * 0.5;

      const pts = [];
      if (samples) {
        const minE = Math.min(...samples.map((s) => s.ele));
        const maxE = Math.max(...samples.map((s) => s.ele));
        const spanE = Math.max(10, maxE - minE);
        const baseEle = Math.max(0, Math.min(minE * 0.65, peakEle * 0.35));
        let bestY = Infinity;
        for (let i = 0; i < samples.length; i++) {
          const frac = i / (samples.length - 1);
          // Taper edges down to ground baseline so each peak stands as a crisp standalone mountain
          const env = Math.sin(frac * Math.PI);
          const norm = (samples[i].ele - minE) / spanE;
          const shapedEle = baseEle * env + (peakEle - baseEle) * norm * (0.25 + 0.75 * Math.pow(env, 0.35));
          const px = sx + frac * slotW;
          const py = yForEle(Math.min(peakEle, shapedEle));
          pts.push({ x: px, y: py });
          if (py < bestY) {
            bestY = py;
            peakXAtTop = px;
          }
        }
        // Ensure exact summit height touches peakY
        const minPt = pts.reduce((a, b) => (b.y < a.y ? b : a), pts[0]);
        if (minPt) {
          minPt.y = peakY;
          peakXAtTop = minPt.x;
        }
      } else {
        pts.push(
          { x: sx, y: plotBot },
          { x: sx + slotW * 0.28, y: yForEle(peakEle * 0.55) },
          { x: sx + slotW * 0.5, y: peakY },
          { x: sx + slotW * 0.74, y: yForEle(peakEle * 0.6) },
          { x: sx + slotW, y: plotBot },
        );
      }

      // Fill mountain body with rich vertical gradient
      const mGrad = ctx.createLinearGradient(sx, peakY, sx, plotBot);
      if (isHighest) {
        mGrad.addColorStop(0, skin.id === 'night' ? 'rgba(251, 191, 36, 0.62)' : 'rgba(214, 54, 38, 0.50)');
        mGrad.addColorStop(0.55, skin.id === 'night' ? 'rgba(245, 158, 11, 0.24)' : 'rgba(214, 54, 38, 0.20)');
        mGrad.addColorStop(1, 'rgba(245, 158, 11, 0.04)');
      } else {
        mGrad.addColorStop(0, skin.id === 'night' ? 'rgba(56, 211, 159, 0.48)' : 'rgba(28, 93, 68, 0.42)');
        mGrad.addColorStop(0.6, skin.id === 'night' ? 'rgba(56, 189, 248, 0.16)' : 'rgba(28, 93, 68, 0.14)');
        mGrad.addColorStop(1, 'rgba(56, 189, 248, 0.02)');
      }

      ctx.beginPath();
      ctx.moveTo(sx, plotBot);
      pts.forEach((p) => ctx.lineTo(p.x, p.y));
      ctx.lineTo(sx + slotW, plotBot);
      ctx.closePath();
      ctx.fillStyle = mGrad;
      ctx.fill();

      // Crisp glowing ridgeline
      ctx.beginPath();
      pts.forEach((p, i) => {
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.strokeStyle = isHighest ? skin.gold : skin.accent;
      ctx.lineWidth = isHighest ? 4 : 2.8;
      ctx.stroke();

      // Summit beacon dot & vertical flag stem
      ctx.fillStyle = isHighest ? skin.gold : skin.accent;
      ctx.beginPath();
      ctx.arc(peakXAtTop, peakY, isHighest ? 7 : 5.5, 0, Math.PI * 2);
      ctx.fill();

      const flagY = Math.max(stageY + 86, peakY - 48);
      ctx.strokeStyle = isHighest ? skin.gold : skin.inkMute;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(peakXAtTop, peakY - 8);
      ctx.lineTo(peakXAtTop, flagY + 14);
      ctx.stroke();

      // Summit elevation number above peak
      ctx.textAlign = 'center';
      ctx.font = `800 ${isHighest ? 24 : 20}px ${FONT_MONO}`;
      ctx.fillStyle = isHighest ? skin.gold : skin.ink;
      ctx.fillText(`${peakEle}m`, sx + slotW / 2, flagY);

      // Peak smart name cleanly below baseline
      ctx.font = `700 ${peaks.length >= 5 ? 19 : 22}px ${FONT_SANS}`;
      ctx.fillStyle = isHighest ? skin.gold : skin.ink;
      ctx.fillText(truncateText(ctx, trackTitle(tr, zh), slotW + 8), sx + slotW / 2, plotBot + 34);

      ctx.font = `600 15px ${FONT_MONO}`;
      ctx.fillStyle = skin.inkMute;
      ctx.fillText(`+${tr.ascent}m`, sx + slotW / 2, plotBot + 60);
    });
  }
  ctx.restore();

  // Bottom 2 highlight cards: Highest Summit + Biggest Single-Day Ascent
  const bY = 1415;
  const bH = 345;
  const bGap = 20;
  const bW = (FULL_W - 144 - bGap) / 2;

  const highTr = ds.highestPeakTrack;
  const bigTr = ds.biggestAscentTrack;

  const drawBottomCard = (x, badge, color, value, name, meta) => {
    ctx.save();
    drawRoundedRect(ctx, x, bY, bW, bH, 24);
    ctx.fillStyle = skin.cardBg;
    ctx.fill();
    ctx.strokeStyle = skin.cardBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.font = `700 21px ${FONT_SANS}`;
    ctx.fillStyle = color;
    ctx.fillText(badge, x + 28, bY + 52);

    ctx.font = `800 62px ${FONT_SANS}`;
    ctx.fillStyle = skin.ink;
    ctx.fillText(value, x + 28, bY + 146);

    ctx.font = `700 28px ${FONT_SANS}`;
    ctx.fillStyle = skin.ink;
    ctx.fillText(truncateText(ctx, name, bW - 56), x + 28, bY + 232);

    ctx.font = `500 21px ${FONT_SANS}`;
    ctx.fillStyle = skin.inkMute;
    ctx.fillText(truncateText(ctx, meta, bW - 56), x + 28, bY + 282);
    ctx.restore();
  };

  drawBottomCard(
    72,
    zh ? '最高登顶峰' : 'HIGHEST SUMMIT',
    skin.gold,
    highTr?.maxEle ? `${highTr.maxEle.toLocaleString()} m` : '--',
    trackTitle(highTr, zh),
    highTr ? `${fmtDateShort(highTr.startTime, zh)} · ${(highTr.distanceMeters / 1000).toFixed(1)} km` : '',
  );

  drawBottomCard(
    72 + bW + bGap,
    zh ? '单日最大爬升' : 'BIGGEST CLIMB',
    skin.accent,
    bigTr ? `+${bigTr.ascent.toLocaleString()} m` : '--',
    trackTitle(bigTr, zh),
    bigTr ? `${fmtDateShort(bigTr.startTime, zh)} · ${bigTr.ascentPerKm || 0} m/km` : '',
  );
}

// ---------------------------------------------------------------------------
// Card 4: Rhythm — 12-Month Ridge Bars & 4-Season Calendar (9:16)
// ---------------------------------------------------------------------------
function drawRhythmCard(ctx, skin, ds, { zh }) {
  drawTopoBackground(ctx, skin, 4);

  const monthNamesZh = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];
  const monthNamesEn = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

  ctx.save();
  ctx.font = `800 84px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  const heroTitle = ds.peakMonthIndex >= 0
    ? (zh ? `${monthNamesZh[ds.peakMonthIndex]} · 最热爱出发` : `${monthNamesEn[ds.peakMonthIndex]} · PEAK MONTH`)
    : (zh ? '四季山野节律' : 'SEASONAL RHYTHM');
  ctx.fillText(heroTitle, 72, 240);

  ctx.font = `600 27px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  const sub = ds.peakMonthIndex >= 0
    ? (zh
      ? `这一月进山 ${ds.peakMonthCount} 次，走过 ${ds.monthlyDistKm[ds.peakMonthIndex].toFixed(1)} 公里`
      : `${ds.peakMonthCount} outings and ${ds.monthlyDistKm[ds.peakMonthIndex].toFixed(1)} km in your busiest month`)
    : (zh ? `累计在山野中移动了 ${fmtHours(ds.totalMovingSeconds, true)}` : `${fmtHours(ds.totalMovingSeconds, false)} spent moving in the mountains`);
  ctx.fillText(sub, 72, 304);
  ctx.restore();

  // 12-month vertical ridge chart
  const cX = 72;
  const cY = 385;
  const cW = FULL_W - 144;
  const cH = 740;
  ctx.save();
  drawRoundedRect(ctx, cX, cY, cW, cH, 28);
  ctx.fillStyle = skin.cardBg;
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const maxCount = Math.max(1, ...ds.monthlyCounts);
  const padL = 42;
  const padR = 42;
  const barGap = 16;
  const barW = (cW - padL - padR - barGap * 11) / 12;
  const baseY = cY + cH - 96;
  const maxBarH = cH - 220;

  for (let m = 0; m < 12; m++) {
    const cnt = ds.monthlyCounts[m];
    const h = cnt > 0 ? Math.max(24, (cnt / maxCount) * maxBarH) : 8;
    const bx = cX + padL + m * (barW + barGap);
    const by = baseY - h;
    const isPeak = m === ds.peakMonthIndex && cnt > 0;

    drawRoundedRect(ctx, bx, by, barW, h, 10);
    if (isPeak) {
      const g = ctx.createLinearGradient(bx, by, bx, baseY);
      g.addColorStop(0, skin.gold);
      g.addColorStop(1, skin.accent);
      ctx.fillStyle = g;
    } else if (cnt > 0) {
      ctx.fillStyle = skin.id === 'night' ? 'rgba(56, 211, 159, 0.58)' : 'rgba(28, 93, 68, 0.56)';
    } else {
      ctx.fillStyle = skin.cardBorder;
    }
    ctx.fill();

    if (cnt > 0) {
      ctx.font = `700 22px ${FONT_MONO}`;
      ctx.fillStyle = isPeak ? skin.gold : skin.ink;
      ctx.textAlign = 'center';
      ctx.fillText(String(cnt), bx + barW / 2, by - 14);
    }

    ctx.font = `600 18px ${FONT_MONO}`;
    ctx.fillStyle = isPeak ? skin.gold : skin.inkMute;
    ctx.textAlign = 'center';
    ctx.fillText(zh ? `${m + 1}月` : monthNamesEn[m].slice(0, 1), bx + barW / 2, baseY + 38);
  }
  ctx.restore();

  // 4 Season cards (2x2)
  const seasons = [
    { name: zh ? '春 · 踏青' : 'SPRING', count: ds.seasonCounts[0], color: '#34d399' },
    { name: zh ? '夏 · 避暑' : 'SUMMER', count: ds.seasonCounts[1], color: '#38bdf8' },
    { name: zh ? '秋 · 赏叶' : 'AUTUMN', count: ds.seasonCounts[2], color: '#f59e0b' },
    { name: zh ? '冬 · 踏雪' : 'WINTER', count: ds.seasonCounts[3], color: '#a78bfa' },
  ];
  const sY = 1165;
  const sGap = 20;
  const sW = (FULL_W - 144 - sGap) / 2;
  const sH = 190;
  seasons.forEach((s, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const sx = 72 + col * (sW + sGap);
    const sy = sY + row * (sH + sGap);
    ctx.save();
    drawRoundedRect(ctx, sx, sy, sW, sH, 24);
    ctx.fillStyle = skin.cardBg;
    ctx.fill();
    ctx.strokeStyle = skin.cardBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = s.color;
    ctx.beginPath();
    ctx.arc(sx + 34, sy + 46, 8, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = `700 24px ${FONT_SANS}`;
    ctx.fillStyle = skin.inkSoft;
    ctx.fillText(s.name, sx + 54, sy + 54);

    ctx.font = `800 58px ${FONT_SANS}`;
    ctx.fillStyle = skin.ink;
    ctx.fillText(zh ? `${s.count} 次` : `${s.count}`, sx + 30, sy + 138);
    ctx.restore();
  });

  // Bottom total moving hours bar
  const fY = 1605;
  ctx.save();
  drawRoundedRect(ctx, 72, fY, FULL_W - 144, 155, 24);
  ctx.fillStyle = skin.cardBg;
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.font = `700 22px ${FONT_SANS}`;
  ctx.fillStyle = skin.accent;
  ctx.fillText(zh ? '全年山野累计运动时长' : 'TOTAL MOVING TIME', 104, fY + 52);

  ctx.font = `800 50px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  ctx.fillText(fmtHours(ds.totalMovingSeconds, zh), 104, fY + 118);

  const avgKm = ds.trackCount > 0 ? (ds.totalDistanceMeters / 1000 / ds.trackCount).toFixed(1) : '0';
  ctx.textAlign = 'right';
  ctx.font = `700 22px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkMute;
  ctx.fillText(zh ? `场均 ${avgKm} km · ${ds.multiDayCount} 次多日重装` : `Avg ${avgKm} km · ${ds.multiDayCount} multi-day`, FULL_W - 104, fY + 114);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Card 5: Hardest Day — Smart Peak Title + Difficulty Stamp + Pro 6-Cell Telemetry
// ---------------------------------------------------------------------------
function resolveHardestStamp(tr, zh) {
  const asc = tr.ascent || 0;
  const km = (tr.distanceMeters || 0) / 1000;
  const itra = tr.itraKm || km + asc / 100;
  if (asc >= 2000) return zh ? 'S+ 级 · 单日 2000m+ 暴虐爬升' : 'S+ TIER · 2000M+ MONSTER CLIMB';
  if (itra >= 40) return zh ? 'S 级 · ITRA 40+ 硬核封神一役' : 'S TIER · ITRA 40+ EPIC';
  if ((tr.maxEle || 0) >= 4000) return zh ? 'S 级 · 4000m+ 高海拔突破' : 'S TIER · 4000M+ ALPINE';
  if (asc >= 1200 || km >= 22) return zh ? 'A+ 级 · 年度硬核拉练' : 'A+ TIER · HARDCORE PUSH';
  return zh ? '年度巅峰一役' : 'HARDEST DAY OF THE YEAR';
}

function drawHardestCard(ctx, skin, ds, { zh }) {
  drawTopoBackground(ctx, skin, 5);
  const tr = ds.hardestTrack || ds.tracks[0];
  if (!tr) return;

  const title = trackTitle(tr, zh);
  const stamp = resolveHardestStamp(tr, zh);

  // Stamp Pill + Smart Peak Hero Title
  ctx.save();
  ctx.font = `800 22px ${FONT_SANS}`;
  const stW = ctx.measureText(stamp).width + 36;
  drawRoundedRect(ctx, 72, 148, stW, 44, 22);
  ctx.fillStyle = skin.id === 'night' ? 'rgba(244, 63, 94, 0.20)' : 'rgba(214, 54, 38, 0.14)';
  ctx.fill();
  ctx.strokeStyle = skin.danger;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.fillStyle = skin.danger;
  ctx.textBaseline = 'middle';
  ctx.fillText(stamp, 90, 170);

  ctx.font = `800 72px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(truncateText(ctx, title, FULL_W - 144), 72, 278);

  const metaParts = [];
  if (tr.startTime) metaParts.push(fmtDateShort(tr.startTime, zh));
  if (tr.region) metaParts.push(zh ? tr.region.zh : tr.region.en);
  if (tr.maxEle) metaParts.push(zh ? `最高海拔 ${tr.maxEle}m` : `Peak ${tr.maxEle}m`);
  ctx.font = `600 24px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  ctx.fillText(metaParts.join(' · '), 72, 326);
  ctx.restore();

  // Upper Visual Stage: High-res Route Map
  const mapX = 72;
  const mapY = 365;
  const mapW = FULL_W - 144;
  const mapH = 470;
  ctx.save();
  drawRoundedRect(ctx, mapX, mapY, mapW, mapH, 26);
  ctx.fillStyle = skin.cardBg;
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  drawNormalizedPolyline(ctx, tr.polyline, {
    x: mapX + 54,
    y: mapY + 46,
    w: mapW - 108,
    h: mapH - 92,
  }, {
    stroke: skin.accent,
    glow: skin.trackGlow,
    lineWidth: 6.5,
    showEnds: true,
  });

  // Floating corner legend
  ctx.font = `700 18px ${FONT_MONO}`;
  ctx.fillStyle = skin.inkMute;
  ctx.fillText(zh ? 'ROUTE GEOMETRY · 真实轨迹线形' : 'ROUTE GEOMETRY', mapX + 26, mapY + 34);
  ctx.restore();

  // Lower Visual Stage: Full-width Grade-Colored Elevation Profile
  const profX = 72;
  const profY = 865;
  const profW = FULL_W - 144;
  const profH = 380;
  ctx.save();
  drawRoundedRect(ctx, profX, profY, profW, profH, 26);
  ctx.fillStyle = skin.cardBg;
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.font = `700 18px ${FONT_MONO}`;
  ctx.fillStyle = skin.inkMute;
  ctx.fillText(zh ? 'ELEVATION & GRADE PROFILE · 坡度热力海拔剖面' : 'ELEVATION & GRADE PROFILE', profX + 26, profY + 36);

  const samples = tr.eleSamples || [];
  if (samples.length >= 2) {
    const pPadL = 34;
    const pPadR = 34;
    const pPadT = 82;
    const pPadB = 46;
    const innerW = profW - pPadL - pPadR;
    const innerH = profH - pPadT - pPadB;
    const minE = Math.min(...samples.map((s) => s.ele));
    const maxE = Math.max(...samples.map((s) => s.ele));
    const spanE = Math.max(10, maxE - minE);
    const maxD = Math.max(1, samples[samples.length - 1].dist);

    let summitPt = { x: profX + pPadL, y: profY + pPadT, ele: maxE };
    const pts = samples.map((s) => {
      const px = profX + pPadL + (s.dist / maxD) * innerW;
      const py = profY + pPadT + (1 - (s.ele - minE) / spanE) * innerH;
      if (s.ele >= maxE - 0.1) summitPt = { x: px, y: py, ele: Math.round(s.ele) };
      return { x: px, y: py, grade: s.grade || 0 };
    });

    // Grade-colored vertical strips under profile
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const g = Math.abs(b.grade);
      let col = 'rgba(56, 211, 159, 0.34)';
      if (g > 0.18) col = 'rgba(244, 63, 94, 0.52)';
      else if (g > 0.10) col = 'rgba(245, 158, 11, 0.44)';
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(a.x, profY + profH - pPadB);
      ctx.lineTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineTo(b.x, profY + profH - pPadB);
      ctx.closePath();
      ctx.fill();
    }

    // Crisp ridgeline
    ctx.strokeStyle = skin.ink;
    ctx.lineWidth = 3;
    ctx.beginPath();
    pts.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.stroke();

    // Summit callout dot + badge
    ctx.fillStyle = skin.gold;
    ctx.beginPath();
    ctx.arc(summitPt.x, summitPt.y, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = `800 22px ${FONT_MONO}`;
    ctx.fillStyle = skin.gold;
    ctx.textAlign = summitPt.x > profX + profW * 0.72 ? 'right' : 'left';
    const labelX = summitPt.x > profX + profW * 0.72 ? summitPt.x - 14 : summitPt.x + 14;
    ctx.fillText(`▲ ${summitPt.ele} m`, labelX, Math.max(profY + 74, summitPt.y - 10));

    // Min/max baseline ticks
    ctx.textAlign = 'left';
    ctx.font = `600 16px ${FONT_MONO}`;
    ctx.fillStyle = skin.inkMute;
    ctx.fillText(`${Math.round(minE)} m`, profX + pPadL, profY + profH - 16);
    ctx.textAlign = 'right';
    ctx.fillText(`${(tr.distanceMeters / 1000).toFixed(1)} km`, profX + profW - pPadR, profY + profH - 16);
  }
  ctx.restore();

  // Pro 6-Cell Telemetry Bento (3 cols x 2 rows)
  const gY = 1280;
  const gGap = 18;
  const gW = (FULL_W - 144 - gGap * 2) / 3;
  const gH = 230;
  const maxGradePct = Math.round((tr.maxGrade || 0) * 100);
  const cells = [
    {
      label: zh ? '总里程' : 'DISTANCE',
      val: `${(tr.distanceMeters / 1000).toFixed(1)}`,
      unit: 'km',
      sub: tr.avgSpeedKmh ? `${zh ? '均速' : 'Avg'} ${tr.avgSpeedKmh.toFixed(1)} km/h` : '',
      color: skin.accent,
    },
    {
      label: zh ? '累计爬升' : 'ASCENT',
      val: `+${tr.ascent.toLocaleString()}`,
      unit: 'm',
      sub: `${zh ? '下降' : 'Drop'} -${tr.descent.toLocaleString()} m`,
      color: skin.gold,
    },
    {
      label: zh ? '最高海拔' : 'MAX ALT',
      val: tr.maxEle ? tr.maxEle.toLocaleString() : '--',
      unit: 'm',
      sub: tr.minEle !== null ? `${zh ? '最低' : 'Min'} ${tr.minEle} m` : '',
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
      sub: `${tr.ascentPerKm || 0} m/km`,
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
    const cx = 72 + col * (gW + gGap);
    const cy = gY + row * (gH + gGap);

    ctx.save();
    drawRoundedRect(ctx, cx, cy, gW, gH, 22);
    ctx.fillStyle = skin.cardBg;
    ctx.fill();
    ctx.strokeStyle = skin.cardBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.font = `700 19px ${FONT_SANS}`;
    ctx.fillStyle = c.color;
    ctx.fillText(c.label, cx + 22, cy + 44);

    ctx.font = `800 46px ${FONT_SANS}`;
    ctx.fillStyle = skin.ink;
    ctx.fillText(c.val, cx + 22, cy + 126);
    if (c.unit) {
      const vw = ctx.measureText(c.val).width;
      ctx.font = `700 22px ${FONT_MONO}`;
      ctx.fillStyle = skin.inkMute;
      ctx.fillText(c.unit, cx + 22 + vw + 8, cy + 126);
    }

    if (c.sub) {
      ctx.font = `600 19px ${FONT_MONO}`;
      ctx.fillStyle = skin.inkSoft;
      ctx.fillText(truncateText(ctx, c.sub, gW - 44), cx + 22, cy + 184);
    }
    ctx.restore();
  });
}

// ---------------------------------------------------------------------------
// Card 6: Solar — Volumetric Dawn/Dusk Sky Glow + Luminous 24h Solar Clock
// ---------------------------------------------------------------------------
function drawSolarSkyBackground(ctx, skin) {
  const grad = ctx.createLinearGradient(0, 0, 0, FULL_H);
  if (skin.id === 'night') {
    grad.addColorStop(0, '#050914');
    grad.addColorStop(0.32, '#0c1630');
    grad.addColorStop(0.58, '#281d38');
    grad.addColorStop(0.76, '#562934');
    grad.addColorStop(0.90, '#1a1a2c');
    grad.addColorStop(1, '#080c16');
  } else {
    grad.addColorStop(0, '#e8eef5');
    grad.addColorStop(0.35, '#f6ebe0');
    grad.addColorStop(0.62, '#fae2ca');
    grad.addColorStop(0.84, '#efe4d6');
    grad.addColorStop(1, '#e4dbd0');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, FULL_W, FULL_H);

  // Volumetric sunrise / twilight radial light bloom behind clock
  ctx.save();
  const bloom = ctx.createRadialGradient(FULL_W / 2, 810, 40, FULL_W / 2, 810, 560);
  if (skin.id === 'night') {
    bloom.addColorStop(0, 'rgba(251, 191, 36, 0.34)');
    bloom.addColorStop(0.35, 'rgba(244, 114, 182, 0.16)');
    bloom.addColorStop(0.7, 'rgba(56, 189, 248, 0.08)');
    bloom.addColorStop(1, 'transparent');
  } else {
    bloom.addColorStop(0, 'rgba(245, 158, 11, 0.28)');
    bloom.addColorStop(0.45, 'rgba(214, 54, 38, 0.12)');
    bloom.addColorStop(1, 'transparent');
  }
  ctx.fillStyle = bloom;
  ctx.fillRect(0, 0, FULL_W, FULL_H);

  // Procedural starfield in upper sky (night skin)
  if (skin.id === 'night') {
    for (let i = 0; i < 68; i++) {
      const sx = ((i * 197 + 43) % (FULL_W - 80)) + 40;
      const sy = ((i * 131 + 19) % 560) + 120;
      const sr = (i % 4 === 0) ? 2.2 : 1.2;
      const alpha = 0.25 + ((i * 29) % 60) / 100;
      ctx.fillStyle = `rgba(240, 248, 255, ${alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Distant atmospheric mountain silhouettes near lower horizon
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
  drawRidge(1430, 120, 0.0042, 0.8, skin.id === 'night' ? 'rgba(18, 24, 42, 0.55)' : 'rgba(130, 118, 108, 0.12)');
  drawRidge(1540, 95, 0.0055, 2.4, skin.id === 'night' ? 'rgba(10, 15, 28, 0.78)' : 'rgba(100, 92, 84, 0.16)');
  ctx.restore();
}

function drawSolarCard(ctx, skin, ds, { zh }) {
  drawSolarSkyBackground(ctx, skin);

  const solar = ds.solarStats;
  ctx.save();
  ctx.font = `800 84px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  ctx.fillText(zh ? '披星戴月 · 与光同行' : 'CHASING THE LIGHT', 72, 238);

  ctx.font = `600 27px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  const sub = solar.dawnStartCount > 0 || solar.nightFinishCount > 0
    ? (zh
      ? `${solar.dawnStartCount} 次天亮前踏上山路 · ${solar.nightFinishCount} 次在暮色星光下收尾`
      : `${solar.dawnStartCount} pre-dawn starts · ${solar.nightFinishCount} twilight/night finishes`)
    : (zh ? '你的 24 小时山野活跃光环' : 'Your 24-hour mountain activity clock');
  ctx.fillText(sub, 72, 300);
  ctx.restore();

  // Luminous 24-Hour Solar Activity Clock
  const cx = FULL_W / 2;
  const cy = 790;
  const radius = 252;
  const hourAngle = (h) => ((h / 24) * Math.PI * 2) - Math.PI / 2;

  ctx.save();
  // Outer ambient halo ring
  ctx.strokeStyle = skin.id === 'night' ? 'rgba(255, 255, 255, 0.08)' : 'rgba(25, 29, 36, 0.09)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, radius + 72, 0, Math.PI * 2);
  ctx.stroke();

  // Solar phase segmented ring
  const phases = [
    { start: 0, end: 5, color: skin.id === 'night' ? '#312e81' : '#64748b' },
    { start: 5, end: 7.5, color: '#f59e0b' },
    { start: 7.5, end: 17, color: '#fbbf24' },
    { start: 17, end: 19.5, color: '#f43f5e' },
    { start: 19.5, end: 24, color: skin.id === 'night' ? '#1e3a8a' : '#475569' },
  ];
  for (const ph of phases) {
    ctx.strokeStyle = ph.color;
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, hourAngle(ph.start), hourAngle(ph.end));
    ctx.stroke();
  }

  // Radial glowing activity rays for each active hour
  const maxHist = Math.max(1, ...solar.hourHistogram);
  for (let h = 0; h < 24; h++) {
    const val = solar.hourHistogram[h];
    const ang = hourAngle(h + 0.5);
    const len = val > 0 ? 22 + (val / maxHist) * 96 : 10;
    const x1 = cx + Math.cos(ang) * (radius + 18);
    const y1 = cy + Math.sin(ang) * (radius + 18);
    const x2 = cx + Math.cos(ang) * (radius + 18 + len);
    const y2 = cy + Math.sin(ang) * (radius + 18 + len);

    const isDawnOrNight = h < 6 || h >= 19;
    ctx.strokeStyle = val > 0
      ? (isDawnOrNight ? '#fbbf24' : skin.accent)
      : (skin.id === 'night' ? 'rgba(255,255,255,0.14)' : 'rgba(25,29,36,0.14)');
    ctx.lineWidth = val > 0 ? 12 : 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  // Sun icon at 06:00 & Moon icon at 19:00
  const sunAng = hourAngle(6);
  const sunX = cx + Math.cos(sunAng) * (radius - 42);
  const sunY = cy + Math.sin(sunAng) * (radius - 42);
  ctx.fillStyle = '#fbbf24';
  ctx.beginPath();
  ctx.arc(sunX, sunY, 13, 0, Math.PI * 2);
  ctx.fill();

  const moonAng = hourAngle(19);
  const moonX = cx + Math.cos(moonAng) * (radius - 42);
  const moonY = cy + Math.sin(moonAng) * (radius - 42);
  ctx.fillStyle = '#93c5fd';
  ctx.beginPath();
  ctx.arc(moonX, moonY, 12, 0, Math.PI * 2);
  ctx.fill();

  // Clock cardinal labels (00, 06, 12, 18)
  ctx.font = `700 22px ${FONT_MONO}`;
  ctx.fillStyle = skin.inkSoft;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  [0, 6, 12, 18].forEach((h) => {
    const a = hourAngle(h);
    const lx = cx + Math.cos(a) * (radius - 78);
    const ly = cy + Math.sin(a) * (radius - 78);
    ctx.fillText(`${String(h).padStart(2, '0')}:00`, lx, ly);
  });

  // Center luminous counter
  ctx.font = `800 56px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  ctx.fillText(`${ds.tripCount}`, cx, cy - 16);
  ctx.font = `600 22px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  ctx.fillText(zh ? '次追光之旅' : 'LIGHT CHASES', cx, cy + 32);
  ctx.restore();

  // Bottom Dual Glass Storytelling Cards
  const cY = 1265;
  const cH = 330;
  const cGap = 20;
  const cW = (FULL_W - 144 - cGap) / 2;

  const drawLightCard = (x, badge, color, timeStr, name, detail) => {
    ctx.save();
    drawRoundedRect(ctx, x, cY, cW, cH, 26);
    ctx.fillStyle = skin.id === 'night' ? 'rgba(14, 22, 38, 0.72)' : 'rgba(255, 252, 246, 0.78)';
    ctx.fill();
    ctx.strokeStyle = skin.cardBorder;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.font = `700 22px ${FONT_SANS}`;
    ctx.fillStyle = color;
    ctx.fillText(badge, x + 28, cY + 52);

    ctx.font = `800 68px ${FONT_MONO}`;
    ctx.fillStyle = skin.ink;
    ctx.fillText(timeStr, x + 28, cY + 148);

    ctx.font = `700 26px ${FONT_SANS}`;
    ctx.fillStyle = skin.ink;
    ctx.fillText(truncateText(ctx, name, cW - 56), x + 28, cY + 224);

    ctx.font = `600 21px ${FONT_SANS}`;
    ctx.fillStyle = skin.inkSoft;
    ctx.fillText(truncateText(ctx, detail, cW - 56), x + 28, cY + 274);
    ctx.restore();
  };

  const early = solar.earliestStart;
  const late = solar.latestFinish;

  drawLightCard(
    72,
    zh ? '☀ 最早披星出发' : '☀ EARLIEST START',
    skin.gold,
    early ? fmtClockHour(early.localStartHour) : '--:--',
    early ? trackTitle(early, zh) : (zh ? '暂无时间记录' : 'No timestamps'),
    early?.preDawnMinutes > 0
      ? (zh ? `早于日出 ${fmtMinSpan(early.preDawnMinutes, true)}` : `${fmtMinSpan(early.preDawnMinutes, false)} before sunrise`)
      : (early ? fmtDateShort(early.startTime, zh) : ''),
  );

  drawLightCard(
    72 + cW + cGap,
    zh ? '☾ 最晚戴月归来' : '☾ LATEST FINISH',
    '#93c5fd',
    late ? fmtClockHour(late.localEndHour) : '--:--',
    late ? trackTitle(late, zh) : (zh ? '暂无时间记录' : 'No timestamps'),
    late?.afterDuskMinutes > 0
      ? (zh ? `日落后夜行 ${fmtMinSpan(late.afterDuskMinutes, true)}` : `${fmtMinSpan(late.afterDuskMinutes, false)} after sunset`)
      : (late ? fmtDateShort(late.endTime, zh) : ''),
  );

  // Poetic footer caption bar
  ctx.save();
  drawRoundedRect(ctx, 72, 1630, FULL_W - 144, 126, 22);
  ctx.fillStyle = skin.id === 'night' ? 'rgba(14, 22, 38, 0.72)' : 'rgba(255, 252, 246, 0.76)';
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.font = `600 25px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  ctx.fillText(
    zh ? '有人在城市里等待天亮，你在山脊上把太阳迎进怀里' : 'While the city sleeps, you greet the sunrise on the ridge',
    FULL_W / 2,
    1702,
  );
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Card 7: Heart Rate (optional, auto-unlocked when HR exists, 9:16)
// ---------------------------------------------------------------------------
function drawHeartCard(ctx, skin, ds, { zh }) {
  drawTopoBackground(ctx, skin, 6);
  const hr = ds.hrStats;

  ctx.save();
  ctx.font = `800 120px ${FONT_SANS}`;
  ctx.fillStyle = skin.danger;
  ctx.fillText(String(hr.maxHr || '--'), 72, 260);
  const wNum = ctx.measureText(String(hr.maxHr || '--')).width;
  ctx.font = `700 38px ${FONT_MONO}`;
  ctx.fillStyle = skin.inkSoft;
  ctx.fillText('BPM', 72 + wNum + 16, 260);

  ctx.font = `700 34px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  ctx.fillText(zh ? '年度极限心跳瞬间' : 'PEAK HEART RATE MOMENT', 72, 330);
  ctx.restore();

  // ECG Pulse Stage
  const pX = 72;
  const pY = 410;
  const pW = FULL_W - 144;
  const pH = 620;
  ctx.save();
  drawRoundedRect(ctx, pX, pY, pW, pH, 28);
  ctx.fillStyle = skin.cardBg;
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const midY = pY + pH * 0.56;
  ctx.strokeStyle = skin.danger;
  ctx.lineWidth = 5;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let x = pX + 36; x <= pX + pW - 36; x += 12) {
    const t = (x - pX) / pW;
    const beat = Math.abs((t * 4.5) % 1 - 0.5) < 0.045
      ? -Math.sin(((t * 4.5) % 1) * Math.PI * 22) * 185
      : Math.sin(t * 28) * 12;
    const y = midY + beat;
    if (x === pX + 36) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();

  // Bottom 2 cards
  const bY = 1100;
  const bH = 260;
  const bGap = 20;
  const bW = (FULL_W - 144 - bGap) / 2;
  const cards = [
    { label: zh ? '平均爬山心率' : 'AVERAGE HR', val: `${hr.avgHr || '--'} bpm`, color: skin.accent },
    { label: zh ? '含心率轨迹数' : 'HR TRACKS', val: `${hr.trackCount} / ${ds.trackCount}`, color: skin.accentAlt },
  ];
  cards.forEach((c, i) => {
    const x = 72 + i * (bW + bGap);
    ctx.save();
    drawRoundedRect(ctx, x, bY, bW, bH, 24);
    ctx.fillStyle = skin.cardBg;
    ctx.fill();
    ctx.strokeStyle = skin.cardBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.font = `700 22px ${FONT_SANS}`;
    ctx.fillStyle = c.color;
    ctx.fillText(c.label, x + 28, bY + 60);
    ctx.font = `800 62px ${FONT_SANS}`;
    ctx.fillStyle = skin.ink;
    ctx.fillText(c.val, x + 28, bY + 170);
    ctx.restore();
  });

  if (hr.maxHrTrack) {
    ctx.save();
    drawRoundedRect(ctx, 72, 1405, FULL_W - 144, 340, 26);
    ctx.fillStyle = skin.cardBg;
    ctx.fill();
    ctx.strokeStyle = skin.cardBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.font = `700 22px ${FONT_SANS}`;
    ctx.fillStyle = skin.danger;
    ctx.fillText(zh ? '心率爆表时刻发生在' : 'PEAK PULSE RECORDED ON', 104, 1465);
    ctx.font = `800 52px ${FONT_SANS}`;
    ctx.fillStyle = skin.ink;
    ctx.fillText(truncateText(ctx, trackTitle(hr.maxHrTrack, zh), FULL_W - 208), 104, 1560);
    ctx.font = `600 26px ${FONT_SANS}`;
    ctx.fillStyle = skin.inkSoft;
    ctx.fillText(
      `${fmtDateShort(hr.maxHrTrack.startTime, zh)} · ${(hr.maxHrTrack.distanceMeters / 1000).toFixed(1)} km · +${hr.maxHrTrack.ascent} m`,
      104,
      1635,
    );
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------
// Card 8: Finale — Plan A: Mountain DNA (Stacked Non-Overlapping Ridge Waves)
// ---------------------------------------------------------------------------
function drawPersonaCard(ctx, skin, ds, { zh }) {
  drawTopoBackground(ctx, skin, 7);

  // Top subtitle
  ctx.save();
  ctx.font = `700 22px ${FONT_MONO}`;
  ctx.fillStyle = skin.inkMute;
  ctx.fillText(
    zh ? `MOUNTAIN DNA · ${ds.trackCount} 条山脊脉冲波形` : `MOUNTAIN DNA · ${ds.trackCount} ELEVATION RIDGES`,
    72,
    172,
  );
  ctx.restore();

  // Mountain DNA Stacked Elevation Ridge Stage (zero tangled overlap!)
  const dnaX = 72;
  const dnaY = 205;
  const dnaW = FULL_W - 144;
  const dnaH = 850;

  ctx.save();
  drawRoundedRect(ctx, dnaX, dnaY, dnaW, dnaH, 28);
  ctx.fillStyle = skin.dnaMask;
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.clip();

  const ordered = ds.chronologicalTracks?.length ? ds.chronologicalTracks : ds.tracks;
  const maxRows = Math.min(ordered.length, 26);
  const displayTracks = ordered.length > maxRows
    ? Array.from({ length: maxRows }, (_, i) => ordered[Math.round((i * (ordered.length - 1)) / (maxRows - 1))])
    : ordered;

  const padX = 96;
  const padRight = 46;
  const padTop = 78;
  const padBot = 54;
  const waveW = dnaW - padX - padRight;
  const rowStep = displayTracks.length > 1
    ? (dnaH - padTop - padBot) / (displayTracks.length - 1)
    : 0;
  const maxAmp = Math.min(76, Math.max(30, rowStep * 1.65));

  const hardestId = ds.hardestTrack?.id;
  const highestId = ds.highestPeakTrack?.id;

  displayTracks.forEach((tr, rowIdx) => {
    const baseY = dnaY + padTop + rowIdx * rowStep;
    const isHero = tr.id === hardestId || tr.id === highestId;
    const samples = tr.eleSamples?.length >= 4 ? tr.eleSamples : null;

    // Build normalized ridge wave points
    const sampleCount = 72;
    const pts = [];
    if (samples) {
      const minE = Math.min(...samples.map((s) => s.ele));
      const maxE = Math.max(...samples.map((s) => s.ele));
      const spanE = Math.max(10, maxE - minE);
      for (let i = 0; i < sampleCount; i++) {
        const frac = i / (sampleCount - 1);
        const sIdx = Math.min(samples.length - 1, Math.round(frac * (samples.length - 1)));
        const norm = (samples[sIdx].ele - minE) / spanE;
        // Soft Hann window taper at edges for Joy Division album art aesthetic
        const env = Math.pow(Math.sin(frac * Math.PI), 0.7);
        const px = dnaX + padX + frac * waveW;
        const py = baseY - norm * env * maxAmp;
        pts.push({ x: px, y: py });
      }
    } else {
      // Fallback smooth wave if track lacks elevation
      for (let i = 0; i < sampleCount; i++) {
        const frac = i / (sampleCount - 1);
        const env = Math.sin(frac * Math.PI);
        const h = (0.3 + 0.5 * Math.abs(Math.sin(frac * Math.PI * 2 + rowIdx))) * env * maxAmp * 0.6;
        pts.push({ x: dnaX + padX + frac * waveW, y: baseY - h });
      }
    }

    // Opaque occlusion mask below wave so front waves cleanly hide lines behind them
    ctx.beginPath();
    ctx.moveTo(dnaX + padX, baseY + 12);
    pts.forEach((p) => ctx.lineTo(p.x, p.y));
    ctx.lineTo(dnaX + padX + waveW, baseY + 12);
    ctx.closePath();
    ctx.fillStyle = skin.dnaMask;
    ctx.fill();

    // Subtle ridge tint fill for hero rows
    if (isHero) {
      ctx.beginPath();
      ctx.moveTo(dnaX + padX, baseY);
      pts.forEach((p) => ctx.lineTo(p.x, p.y));
      ctx.lineTo(dnaX + padX + waveW, baseY);
      ctx.closePath();
      ctx.fillStyle = skin.id === 'night' ? 'rgba(56, 211, 159, 0.16)' : 'rgba(214, 54, 38, 0.14)';
      ctx.fill();
    }

    // Crisp luminous ridge stroke
    ctx.beginPath();
    pts.forEach((p, i) => {
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.strokeStyle = isHero
      ? (tr.id === highestId ? skin.gold : skin.accent)
      : (skin.id === 'night' ? 'rgba(226, 238, 250, 0.72)' : 'rgba(22, 26, 32, 0.72)');
    ctx.lineWidth = isHero ? 3.2 : 1.9;
    ctx.stroke();

    // Left micro index tick
    if (displayTracks.length <= 18 || rowIdx % 2 === 0 || isHero) {
      ctx.font = `600 13px ${FONT_MONO}`;
      ctx.fillStyle = isHero ? skin.accent : skin.inkMute;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(rowIdx + 1).padStart(2, '0'), dnaX + padX - 18, baseY - 2);
    }
  });
  ctx.restore();

  // Persona Archetype Title + Poetic Tagline
  const p = ds.persona;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = `700 22px ${FONT_MONO}`;
  ctx.fillStyle = skin.accent;
  ctx.fillText(zh ? '年度山野人格' : 'OUTDOOR ARCHETYPE', FULL_W / 2, 1126);

  ctx.font = `800 84px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  ctx.fillText(zh ? p.zhTitle : p.enTitle, FULL_W / 2, 1228);

  ctx.font = `500 26px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  ctx.fillText(truncateText(ctx, zh ? p.zhSub : p.enSub, FULL_W - 144), FULL_W / 2, 1288);
  ctx.restore();

  // Bottom 2x2 Annual Ledger
  const lY = 1350;
  const lGap = 18;
  const lW = (FULL_W - 144 - lGap) / 2;
  const lH = 195;
  const ledger = [
    { label: zh ? '进山次数' : 'JOURNEYS', val: zh ? `${ds.tripCount} 次` : `${ds.tripCount}`, color: skin.accent },
    { label: zh ? '累计里程' : 'DISTANCE', val: `${(ds.totalDistanceMeters / 1000).toFixed(1)} km`, color: skin.accentAlt },
    { label: zh ? '累计爬升' : 'TOTAL ASCENT', val: `+${ds.totalAscent.toLocaleString()} m`, color: skin.gold },
    { label: zh ? '最高海拔' : 'MAX ALTITUDE', val: ds.highestPeakTrack?.maxEle ? `${ds.highestPeakTrack.maxEle.toLocaleString()} m` : '--', color: skin.danger },
  ];
  ledger.forEach((item, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const lx = 72 + col * (lW + lGap);
    const ly = lY + row * (lH + lGap);
    ctx.save();
    drawRoundedRect(ctx, lx, ly, lW, lH, 24);
    ctx.fillStyle = skin.cardBg;
    ctx.fill();
    ctx.strokeStyle = skin.cardBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.font = `700 20px ${FONT_SANS}`;
    ctx.fillStyle = item.color;
    ctx.fillText(item.label, lx + 28, ly + 52);

    ctx.font = `800 50px ${FONT_SANS}`;
    ctx.fillStyle = skin.ink;
    ctx.fillText(item.val, lx + 28, ly + 138);
    ctx.restore();
  });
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
    { id: 'cover', tag: zh ? '01 · 山野封面' : '01 · ATLAS COVER', label: zh ? '山野封面' : 'Cover' },
    { id: 'distance', tag: zh ? '02 · 山河版图' : '02 · FOOTPRINT', label: zh ? '山河版图' : 'Footprint' },
    { id: 'elevation', tag: zh ? '03 · 海拔天际' : '03 · SKYLINE', label: zh ? '海拔天际' : 'Elevation' },
    { id: 'rhythm', tag: zh ? '04 · 四季节律' : '04 · RHYTHM', label: zh ? '四季节律' : 'Rhythm' },
    { id: 'hardest', tag: zh ? '05 · 巅峰一役' : '05 · HARDEST DAY', label: zh ? '巅峰一役' : 'Hardest' },
    { id: 'solar', tag: zh ? '06 · 追光时刻' : '06 · SOLAR LIGHT', label: zh ? '追光时刻' : 'Solar' },
  ];
  if (ds?.hrStats?.hasHr) {
    cards.push({ id: 'heart', tag: zh ? '07 · 极限心跳' : '07 · HEART RATE', label: zh ? '心跳高光' : 'Heart' });
  }
  cards.push({ id: 'persona', tag: zh ? '终章 · 山野 DNA' : 'FINALE · MOUNTAIN DNA', label: zh ? '年度人格' : 'Persona' });
  return cards;
}

/**
 * Render a single 9:16 recap card to an offscreen HTMLCanvasElement.
 * @param {{ dataset: any, cardId: string, pageIndex: number, totalPages: number, skinId?: 'night' | 'swiss', zh?: boolean, showRegions?: boolean, coverLabelMode?: 'date' | 'clean' | 'name', preview?: boolean }} opts
 */
export function renderRecapCardCanvas({
  dataset,
  cardId,
  pageIndex,
  totalPages,
  skinId = 'night',
  zh = true,
  showRegions = true,
  coverLabelMode = 'date',
  preview = false,
}) {
  const skin = SKINS[skinId] || SKINS.night;
  const scale = preview ? 0.5 : 1;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(FULL_W * scale);
  canvas.height = Math.round(FULL_H * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.save();
  if (scale !== 1) ctx.scale(scale, scale);

  const yearLabel = dataset.activeYear === 'all'
    ? (zh ? '山野足迹' : 'ALL TIME')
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
    pageIndex,
    totalPages,
    yearLabel,
    zh,
  });

  ctx.restore();
  return canvas;
}
