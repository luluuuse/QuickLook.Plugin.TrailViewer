// Recap poster renderers: Cover, Distance/Footprint Map, Elevation Skyline, and Rhythm.
import { CHINA_MAP_BOUNDS, CHINA_NINE_DASH, CHINA_PROVINCES, findChinaProvince } from './recap-china-map.js?v=f794fad3';
import { WORLD_COUNTRIES, WORLD_MAP_BOUNDS, findWorldCountry } from './recap-world-map.js?v=f794fad3';
import { FEET_PER_METER, METERS_PER_MILE, isImperial } from './format.js?v=f794fad3';
import {
  distUnit,
  eleUnit,
  fmtDistVal,
  fmtDist,
  fmtKm,
  fmtKmRound,
  fmtEleVal,
  fmtEle,
  fmtClimbRate,
  tierLabels,
  FULL_W,
  FONT_SANS,
  FONT_MONO,
  trackTitle,
  fmtDateShort,
  fmtHours,
  drawRoundedRect,
  drawCardPanel,
  truncateText,
  truncateTrackTitle,
  drawTopoBackground,
  fillTrackedText,
  fillAutoSpacedText,
  drawNormalizedPolyline,
} from './recap-render-core.js?v=f794fad3';

function fmtSpecimenDate(tr, idx) {
  if (tr?.dayKey && /^\d{4}-\d{2}-\d{2}$/.test(tr.dayKey)) {
    return `${tr.dayKey.slice(5, 7)}.${tr.dayKey.slice(8, 10)}`;
  }
  return `#${String(idx + 1).padStart(2, '0')}`;
}

function drawCoverCard(ctx, skin, ds, { zh, yearLabel, coverLabelMode = 'date', privacyMode = false }) {
  drawTopoBackground(ctx, skin, 1);

  // Hero Year & Title
  ctx.save();
  ctx.font = `800 124px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  fillTrackedText(ctx, yearLabel, 72, 246, -3.5);

  ctx.font = `700 40px ${FONT_SANS}`;
  ctx.fillStyle = skin.id === 'navy' ? skin.ink : skin.accent;
  fillTrackedText(ctx, zh ? '年度徒步轨迹' : 'ANNUAL TRAIL LOG', 72, 306, zh ? -0.5 : 1.2);

  ctx.font = `500 24px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  const days = ds.totalMountainDays || ds.tripCount;
  const sub = days > ds.tripCount
    ? (zh
      ? `收录全部 ${ds.trackCount} 条轨迹 · ${ds.tripCount} 次行程 · 共 ${days} 天`
      : `All ${ds.trackCount} ${ds.trackCount === 1 ? 'track' : 'tracks'} · ${ds.tripCount} ${ds.tripCount === 1 ? 'trip' : 'trips'} · ${days} active ${days === 1 ? 'day' : 'days'}`)
    : (zh
      ? `收录全部 ${ds.trackCount} 条轨迹 · 累计 ${ds.tripCount} 次出行`
      : `All ${ds.trackCount} recorded ${ds.trackCount === 1 ? 'track' : 'tracks'} · ${ds.tripCount} ${ds.tripCount === 1 ? 'trip' : 'trips'}`);
  fillAutoSpacedText(ctx, sub, 72, 352);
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
    drawCardPanel(ctx, skin, cx, cy, cellW, cellH, cols >= 5 ? 12 : 16, {
      strong: isStar,
      fill: tier.bg || null,
      stroke: tier.border || (isStar ? skin.accent : null),
      lineWidth: isEpic ? 1.85 : (isStar ? 1.7 : 1.2),
      refract: false,
    });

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
        ctx.fillText(truncateTrackTitle(ctx, title, cellW - 14), cx + cellW / 2, cy + cellH - (cols >= 5 ? 19 : 26));

        ctx.font = `600 ${subFontSize}px ${FONT_MONO}`;
        ctx.fillStyle = isDark ? 'rgba(203, 213, 225, 0.78)' : skin.inkMute;
        const elePart = tr.ascent > 0
          ? `+${fmtEle(tr.ascent, true)}`
          : (tr.maxEle ? `▲${fmtEle(tr.maxEle, true)}` : '');
        const metaStr = elePart ? `${kmStr} · ${elePart}` : kmStr;
        ctx.fillText(truncateText(ctx, metaStr, cellW - 12), cx + cellW / 2, cy + cellH - (cols >= 5 ? 6 : 10));
      } else {
        // Default uniform specimen label: MM.DD (or month-only in privacy mode) · XX.Xkm + ascent/maxEle
        const datePart = privacyMode
          ? (fmtDateShort(tr.dayKey, zh, tr.startTime, true) || `#${String(idx + 1).padStart(2, '0')}`)
          : fmtSpecimenDate(tr, idx);
        const primary = `${datePart} · ${kmStr}`;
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
    drawCardPanel(ctx, skin, cx, cy, cellW, cellH, cols >= 5 ? 12 : 16, {
      strong: true,
      lineWidth: 1.2,
      refract: false,
    });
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
    drawCardPanel(ctx, skin, 72, ribY, FULL_W - 144, ribH, 20, { lineWidth: 1.2 });

    const badgeText = zh ? '走过的路线' : 'NOTABLE ROUTES';
    ctx.font = `700 18px ${FONT_SANS}`;
    const badgeW = ctx.measureText(badgeText).width + 26;
    drawRoundedRect(ctx, 88, ribY + 18, badgeW, 38, 8);
    ctx.fillStyle = skin.isGlass
      ? 'rgba(100, 210, 255, 0.20)'
      : (isNavy ? 'rgba(245, 166, 35, 0.16)' : (isDark ? 'rgba(56, 211, 159, 0.16)' : skin.accent));
    ctx.fill();
    if (skin.isGlass) {
      ctx.strokeStyle = 'rgba(160, 230, 255, 0.36)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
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
  drawCardPanel(ctx, skin, 72, boxY, FULL_W - 144, boxH, 24);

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
/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} coords
 * @param {(lon: number, lat: number) => { x: number, y: number }} project
 * @param {{ fill?: string | null, stroke?: string | null, lineWidth?: number, close?: boolean }} [opts]
 */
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
  const numW = fillTrackedText(ctx, heroDist, 56, 248, -3.0);
  ctx.font = `700 40px ${FONT_SANS}`;
  ctx.fillStyle = skin.accent;
  ctx.fillText(distUnit(), 56 + numW + 14, 248);

  ctx.font = `600 27px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  const hasRepeatedRegion = (ds.regions || []).some((r) => (r.count || 0) > 1);
  const areaCount = ds.regions.length;
  const areaUnitEn = hasRepeatedRegion
    ? (areaCount === 1 ? 'trail hub' : 'trail hubs')
    : (areaCount === 1 ? 'trail area' : 'trail areas');
  let subtitle;
  if (showRegions && ds.isChinaOnly && ds.provinceCount > 0) {
    subtitle = zh
      ? `走过 ${ds.provinceCount} 个省市 · 覆盖 ${areaCount} 个${hasRepeatedRegion ? '常去' : '足迹'}区域`
      : `Across ${ds.provinceCount} ${ds.provinceCount === 1 ? 'province' : 'provinces'} · ${areaCount} ${areaUnitEn}`;
  } else if (showRegions && !ds.isChinaOnly && visitedCountrySet.size > 0) {
    const cnt = visitedCountrySet.size;
    subtitle = zh
      ? `走过 ${cnt} 个国家/地区 · 覆盖 ${areaCount} 个${hasRepeatedRegion ? '常去' : '足迹'}区域`
      : `Across ${cnt} ${cnt === 1 ? 'country/region' : 'countries/regions'} · ${areaCount} ${areaUnitEn}`;
  } else {
    subtitle = zh
      ? `全年累计轨迹里程 · 最大地理跨度 ${fmtKmRound(ds.spanKm)}`
      : `Total trail distance · ${fmtKmRound(ds.spanKm)} geographic span`;
  }
  fillAutoSpacedText(ctx, subtitle, 56, 314);
  ctx.restore();

  // National / Focused Footprint Map Stage (Swiss cartographic proportions)
  const mapX = 56;
  const mapY = 360;
  const mapW = FULL_W - 112;
  const mapH = 840;

  const isDark = Boolean(skin.isDark);
  const isNavy = skin.id === 'navy';
  ctx.save();
  drawCardPanel(ctx, skin, mapX, mapY, mapW, mapH, 26, {
    fill: isDark ? null : 'rgba(232, 241, 248, 0.72)',
  });
  drawRoundedRect(ctx, mapX, mapY, mapW, mapH, 26);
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
    ctx.font = `700 16px ${zh ? FONT_SANS : FONT_MONO}`;
    const provBadge = visitedSet.size > 0
      ? (zh
        ? `已点亮 ${visitedSet.size} / 34 个省市${isFocusedChina ? ' · 聚焦视野' : ''}`
        : `${visitedSet.size} / 34 PROVINCES LIT${isFocusedChina ? ' · FOCUSED' : ''}`)
      : (zh ? '中国轨迹分布' : 'NATIONAL FOOTPRINT');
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
      if (showRegions && pt.x > provBadgeRightX && pt.x < mapX + mapW - 40) {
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
      if (showRegions && pt.y > mapY + 56 && pt.y < mapY + mapH - 186) {
        ctx.beginPath();
        ctx.moveTo(mapX + mapW, pt.y);
        ctx.lineTo(mapX + mapW - 8, pt.y);
        ctx.stroke();
        ctx.fillText(`${lat}°N`, mapX + mapW - 12, pt.y + 4);
      }
    }
    ctx.restore();

    ctx.font = `700 16px ${zh ? FONT_SANS : FONT_MONO}`;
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
    ctx.font = `700 16px ${zh ? FONT_SANS : FONT_MONO}`;
    const worldBadge = visitedCountrySet.size > 0
      ? (zh
        ? `已点亮 ${visitedCountrySet.size} 个国家/地区${isFocusedWorld ? ' · 聚焦视野' : ''}`
        : `${visitedCountrySet.size} ${visitedCountrySet.size === 1 ? 'COUNTRY' : 'COUNTRIES'} LIT${isFocusedWorld ? ' · FOCUSED' : ''}`)
      : (zh ? '全球轨迹分布' : 'GLOBAL FOOTPRINT');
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
      if (showRegions && pt.x > worldBadgeRightX && pt.x < mapX + mapW - 44) {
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
      if (showRegions && pt.y > mapY + 56 && pt.y < mapY + mapH - (isFocusedWorld ? 168 : 64)) {
        ctx.beginPath();
        ctx.moveTo(mapX + mapW, pt.y);
        ctx.lineTo(mapX + mapW - 8, pt.y);
        ctx.stroke();
        const latLbl = lat === 0 ? '0°' : (lat > 0 ? `${lat}°N` : `${Math.abs(lat)}°S`);
        ctx.fillText(latLbl, mapX + mapW - 12, pt.y + 4);
      }
    }
    ctx.restore();

    ctx.font = `700 16px ${zh ? FONT_SANS : FONT_MONO}`;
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
  drawCardPanel(ctx, skin, midX, midY, midW, midH, 24);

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
      valText: zh ? `${r.count} 次` : `${r.count}×`,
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
        if (skin.isGlass) {
          const topGrad = ctx.createLinearGradient(px, py, px, py + pillH);
          topGrad.addColorStop(0, 'rgba(138, 228, 255, 0.92)');
          topGrad.addColorStop(1, 'rgba(56, 186, 244, 0.84)');
          ctx.fillStyle = topGrad;
          ctx.fill();
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.58)';
          ctx.lineWidth = 1.25;
          ctx.stroke();
        } else {
          ctx.fillStyle = skin.accent;
          ctx.fill();
        }
      } else {
        ctx.fillStyle = skin.cardBgStrong;
        ctx.fill();
        ctx.strokeStyle = skin.cardBorder;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      const countStr = `${h.count}×`;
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
    const tracks = ds.tracks || [];
    const trimmedMean = (arr) => {
      if (!arr || arr.length === 0) return null;
      const sorted = arr.slice().sort((a, b) => a - b);
      const cut = sorted.length >= 6 ? Math.max(1, Math.floor(sorted.length * 0.1)) : 0;
      const slice = sorted.slice(cut, sorted.length - cut);
      return slice.reduce((a, b) => a + b, 0) / slice.length;
    };

    const hasMultiDay = tracks.some((tr) => tr.isMultiDay || (Number(tr.daySpan) || 1) >= 2);
    const perDaySamples = tracks.map((tr) => {
      const span = Math.max(1, Number(tr.daySpan) || (Array.isArray(tr.activeDays) ? tr.activeDays.length : 1));
      const dist = (tr.distanceMeters || 0) / span;
      const asc = (tr.ascent || 0) / span;
      // Single-day tracks use total elapsed time (<= 18 h, matching real-world trip feel including breaks);
      // multi-day tracks use pure moving time divided by active days to exclude overnight camp sleep.
      const singleElapsed = span === 1 && tr.durationSeconds >= 900 && tr.durationSeconds <= 64800
        ? tr.durationSeconds
        : 0;
      const rawSec = singleElapsed || (tr.movingSeconds > 60 ? tr.movingSeconds : 0);
      const dur = rawSec > 0 ? rawSec / span : 0;
      return { dist, asc, dur };
    });

    const validDistSamples = perDaySamples.filter((s) => s.dist >= 1000);
    const distPool = validDistSamples.length > 0
      ? validDistSamples
      : perDaySamples.filter((s) => s.dist > 0);
    const avgDistM = trimmedMean(distPool.map((s) => s.dist));
    const avgAscM = trimmedMean(distPool.map((s) => s.asc));

    // Valid hiking duration: 15 min – 18 h per day and realistic hiking speed (0.4 – 10 km/h)
    const validDurs = distPool
      .filter((s) => {
        if (s.dur < 900 || s.dur > 64800) return false;
        const speedKmh = (s.dist / 1000) / (s.dur / 3600);
        return speedKmh >= 0.4 && speedKmh <= 10;
      })
      .map((s) => s.dur);
    const avgDurSec = trimmedMean(validDurs);

    const avgDistVal = avgDistM !== null ? fmtDistVal(avgDistM) : '--';
    const avgAscVal = avgAscM !== null ? `+${fmtEleVal(Math.round(avgAscM))}` : '--';

    const distLabel = hasMultiDay ? (zh ? '日均里程' : 'DAILY DIST') : (zh ? '场均里程' : 'AVG DIST');
    const ascLabel = hasMultiDay ? (zh ? '日均爬升' : 'DAILY ASCENT') : (zh ? '场均爬升' : 'AVG ASCENT');
    const durLabel = hasMultiDay ? (zh ? '日均用时' : 'DAILY TIME') : (zh ? '场均用时' : 'AVG TIME');

    let cell3;
    if (avgDurSec !== null) {
      cell3 = { label: durLabel, num: (avgDurSec / 3600).toFixed(1), unit: 'h', accent: false };
    } else {
      const sortedDist = distPool.map((s) => s.dist).sort((a, b) => a - b);
      const medM = sortedDist.length > 0 ? sortedDist[Math.floor(sortedDist.length / 2)] : 0;
      cell3 = {
        label: zh ? '中位里程' : 'MEDIAN DIST',
        num: medM > 0 ? fmtDistVal(medM) : '--',
        unit: medM > 0 ? distUnit() : '',
        accent: false,
      };
    }

    // Long-distance hikes count (>= 20 km in metric / >= 12 mi in imperial)
    const longThresholdM = isImperial() ? 12 * METERS_PER_MILE : 20000;
    const longCount = tracks.filter((tr) => (tr.distanceMeters || 0) >= longThresholdM).length;
    const longLabel = isImperial()
      ? (zh ? '12mi+ 长线' : '12mi+ HIKES')
      : (zh ? '20km+ 长线' : '20km+ HIKES');

    const miniStats = [
      { label: distLabel, num: avgDistVal, unit: avgDistM !== null ? distUnit() : '', accent: true },
      { label: ascLabel, num: avgAscVal, unit: avgAscM !== null ? eleUnit() : '', accent: false },
      cell3,
      { label: longLabel, num: String(longCount), unit: zh ? '次' : (longCount === 1 ? 'trip' : 'trips'), accent: false },
    ];

    const gridY = midY + 62;
    const gridH = 188;
    const halfW = rightW / 2;
    const halfH = gridH / 2;
    const mx = rightX + halfW;
    const my = gridY + halfH;
    const notch = 10;

    // Faded-end crosshair with crisp open center notch
    ctx.save();
    ctx.lineWidth = 1;
    const hLeft = ctx.createLinearGradient(rightX, 0, mx - notch, 0);
    hLeft.addColorStop(0, 'transparent');
    hLeft.addColorStop(1, skin.cardBorder);
    ctx.strokeStyle = hLeft;
    ctx.beginPath();
    ctx.moveTo(rightX, my);
    ctx.lineTo(mx - notch, my);
    ctx.stroke();

    const hRight = ctx.createLinearGradient(mx + notch, 0, rightX + rightW, 0);
    hRight.addColorStop(0, skin.cardBorder);
    hRight.addColorStop(1, 'transparent');
    ctx.strokeStyle = hRight;
    ctx.beginPath();
    ctx.moveTo(mx + notch, my);
    ctx.lineTo(rightX + rightW, my);
    ctx.stroke();

    const vTop = ctx.createLinearGradient(0, gridY, 0, my - notch);
    vTop.addColorStop(0, 'transparent');
    vTop.addColorStop(1, skin.cardBorder);
    ctx.strokeStyle = vTop;
    ctx.beginPath();
    ctx.moveTo(mx, gridY);
    ctx.lineTo(mx, my - notch);
    ctx.stroke();

    const vBot = ctx.createLinearGradient(0, my + notch, 0, gridY + gridH);
    vBot.addColorStop(0, skin.cardBorder);
    vBot.addColorStop(1, 'transparent');
    ctx.strokeStyle = vBot;
    ctx.beginPath();
    ctx.moveTo(mx, my + notch);
    ctx.lineTo(mx, gridY + gridH);
    ctx.stroke();
    ctx.restore();

    // Centered quadrant typography (34px hero number + 16px muted unit)
    miniStats.forEach((st, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const qCenterX = rightX + col * halfW + halfW / 2;
      const qCenterY = gridY + row * halfH + halfH / 2;

      ctx.save();
      ctx.textAlign = 'center';
      ctx.font = `600 15px ${FONT_SANS}`;
      ctx.fillStyle = skin.inkMute;
      ctx.fillText(st.label, qCenterX, qCenterY - 14);

      ctx.font = `800 34px ${FONT_SANS}`;
      if ('letterSpacing' in ctx) ctx.letterSpacing = '-0.9px';
      const numW = ctx.measureText(st.num).width;
      if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
      ctx.font = `600 16px ${FONT_SANS}`;
      const unitW = st.unit ? ctx.measureText(st.unit).width : 0;
      const unitGap = st.unit ? 6 : 0;
      const startX = qCenterX - (numW + unitGap + unitW) / 2;

      ctx.textAlign = 'left';
      ctx.font = `800 34px ${FONT_SANS}`;
      ctx.fillStyle = st.accent ? skin.accent : skin.ink;
      fillTrackedText(ctx, st.num, startX, qCenterY + 24, -0.9);
      if (st.unit) {
        ctx.font = `600 16px ${FONT_SANS}`;
        ctx.fillStyle = skin.inkMute;
        ctx.fillText(st.unit, startX + numW + unitGap, qCenterY + 24);
      }
      ctx.restore();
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
  drawCardPanel(ctx, skin, 56, bY, bW, bH, 24);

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
  fillTrackedText(ctx, tripDistM !== null ? fmtDist(tripDistM) : '--', 84, bY + 120, -1.4);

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
  drawCardPanel(ctx, skin, rx, bY, bW, bH, 24);

  ctx.font = `700 20px ${FONT_SANS}`;
  ctx.fillStyle = skin.accentAlt;
  ctx.fillText(zh ? '最远跨度' : 'GEOGRAPHIC SPAN', rx + 28, bY + 46);
  ctx.font = `800 54px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  fillTrackedText(ctx, fmtKmRound(ds.spanKm), rx + 28, bY + 120, -1.4);

  const spanPair = ds.spanPair;
  const isEW = spanPair?.axis === 'ew';
  const fromTrack = spanPair?.from || ds.extremes?.northTrack;
  const toTrack = spanPair?.to || ds.extremes?.southTrack;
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
function drawElevationCard(ctx, skin, ds, { zh, privacyMode = false }) {
  drawTopoBackground(ctx, skin, 3);

  // Hero: Total Ascent + Everest progress bar
  ctx.save();
  ctx.font = `800 108px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  const ascStr = `+${fmtEleVal(ds.totalAscent)}`;
  const wNum = fillTrackedText(ctx, ascStr, 56, 242, -3.0);
  ctx.font = `700 38px ${FONT_SANS}`;
  ctx.fillStyle = skin.accent;
  ctx.fillText(eleUnit(), 56 + wNum + 14, 242);

  ctx.font = `600 27px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  const everestRatio = Number.isFinite(ds.everestRatio) ? ds.everestRatio : 0;
  const evRatio = everestRatio.toFixed(2);
  const evHeight = isImperial() ? '29,031.7ft' : '8,848.86m';
  fillAutoSpacedText(
    ctx,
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
  const maxEverest = Math.max(1, Math.ceil(everestRatio));
  drawRoundedRect(ctx, barX, barY, barW, barH, 7);
  ctx.fillStyle = skin.cardBgStrong;
  ctx.fill();
  const fillFrac = Math.max(0.06, Math.min(1, everestRatio / maxEverest));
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
  drawCardPanel(ctx, skin, stageX, zoneY, stageW, zoneH, 24);

  // Upper Card Header
  ctx.fillStyle = skin.accent;
  ctx.fillRect(stageX + 30, zoneY + 30, 12, 12);
  ctx.font = `700 21px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  ctx.fillText(
    zh ? `全量海拔带分布 · ${bandTotal} 条轨迹` : `ALTITUDE BANDS · ${bandTotal} ${bandTotal === 1 ? 'TRACK' : 'TRACKS'}`,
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
  drawCardPanel(ctx, skin, stageX, stageY, stageW, stageH, 26);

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
      const metaStr = [fmtDateShort(tr.dayKey, zh, tr.startTime, privacyMode), fmtDist(tr.distanceMeters)].filter(Boolean).join(' · ');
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
      sub: zh ? `${ds.trackCount || 0} 条轨迹` : `${ds.trackCount || 0} ${ds.trackCount === 1 ? 'track' : 'tracks'}`,
    },
    {
      label: zh ? '平均爬升率' : 'CLIMB RATE',
      color: isNavy ? '#7B96BF' : skin.inkSoft,
      value: fmtClimbRate(avgClimbRate),
      sub: zh ? '全量统计' : 'All tracks',
    },
  ];

  ctx.save();
  drawCardPanel(ctx, skin, stageX, bY, stageW, bH, 24);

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
function drawRhythmCard(ctx, skin, ds, { zh, privacyMode = false }) {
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
  fillTrackedText(ctx, heroTitle, 56, 240, -2.0);

  ctx.font = `600 27px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  const peakShare = ds.trackCount > 0 ? Math.round((ds.peakMonthCount / ds.trackCount) * 100) : 0;
  const sub = ds.peakMonthIndex >= 0
    ? (isMonthFreqTie
      ? (zh
        ? `当月累计 ${fmtKm(peakDistMonthVal)} · 全年 ${activeMonthsCount} 个活跃月各出行 ${ds.peakMonthCount} 次`
        : `${fmtKm(peakDistMonthVal)} this month · ${activeMonthsCount} active ${activeMonthsCount === 1 ? 'month' : 'months'} (${ds.peakMonthCount} ${ds.peakMonthCount === 1 ? 'trip' : 'trips'} each)`)
      : (hasDistinctDistPeak
        ? (zh
          ? `当月 ${ds.peakMonthCount} 次出行（占全年 ${peakShare}%）· ${monthNamesZh[peakDistMonthIdx]} 里程峰值 ${fmtKmRound(peakDistMonthVal)}`
          : `${ds.peakMonthCount} ${ds.peakMonthCount === 1 ? 'trip' : 'trips'} (${peakShare}%) · ${monthNamesEn[peakDistMonthIdx]} distance peak ${fmtKmRound(peakDistMonthVal)}`)
        : (zh
          ? `当月 ${ds.peakMonthCount} 次出行 · 累计 ${fmtKm(ds.monthlyDistKm?.[ds.peakMonthIndex])} · 占全年 ${peakShare}%`
          : `${ds.peakMonthCount} ${ds.peakMonthCount === 1 ? 'trip' : 'trips'} · ${fmtKm(ds.monthlyDistKm?.[ds.peakMonthIndex])} · ${peakShare}% of annual total`)))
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
  drawCardPanel(ctx, skin, cX, cY, cW, cH, 26);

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
  /** @type {any[][]} */
  const monthlyTracks = Array.from({ length: 12 }, () => []);
  const orderedTracks = ds.chronologicalTracks?.length ? ds.chronologicalTracks : (ds.tracks || []);
  for (const tr of orderedTracks) {
    if (tr.month !== null && tr.month >= 0 && tr.month < 12) {
      monthlyTracks[tr.month].push(tr);
    }
  }

  const kmToDisplay = (km) => (isImperial() ? (km * 1000) / METERS_PER_MILE : km);
  const monthlyDistKm = Array.isArray(ds.monthlyDistKm) ? ds.monthlyDistKm : new Array(12).fill(0);
  const monthlyDistDisp = monthlyDistKm.map((km) => kmToDisplay(km || 0));
  const maxMonthDisp = Math.max(10, ...monthlyDistDisp);
  const distStep = maxMonthDisp > 160 ? 50 : (maxMonthDisp > 90 ? 30 : (maxMonthDisp > 45 ? 20 : 10));
  const maxAxisDisp = Math.max(distStep * 2, Math.ceil((maxMonthDisp * 1.06) / distStep) * distStep);
  const totalYearKm = monthlyDistKm.reduce((s, v) => s + (v || 0), 0);
  const avgMonthlyKm = totalYearKm / 12;
  const avgMonthlyDisp = kmToDisplay(avgMonthlyKm);

  let peakKmMonthIdx = -1;
  let peakKmVal = 0;
  for (let m = 0; m < 12; m++) {
    if ((monthlyDistKm[m] || 0) > peakKmVal) {
      peakKmVal = monthlyDistKm[m] || 0;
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
  const monthlyCounts = Array.isArray(ds.monthlyCounts) ? ds.monthlyCounts : new Array(12).fill(0);
  for (let m = 0; m < 12; m++) {
    const cnt = monthlyCounts[m] || 0;
    const mKm = monthlyDistKm[m] || 0;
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

  // 2. Middle Card: 52-Week Activity Heatmap (or Weekday Preference + Rhythm KPIs in Privacy Mode)
  const hX = 56;
  const hY = 958;
  const hW = FULL_W - 112;
  const hH = 336;
  ctx.save();
  drawCardPanel(ctx, skin, hX, hY, hW, hH, 26);

  if (privacyMode) {
    ctx.fillStyle = skin.accentAlt;
    ctx.fillRect(hX + 28, hY + 30, 11, 11);
    ctx.font = `700 20px ${FONT_SANS}`;
    ctx.fillStyle = skin.ink;
    ctx.fillText(zh ? '星期出行分布' : 'WEEKDAY DISTRIBUTION', hX + 48, hY + 43);

    /** @type {Array<{ count: number, distM: number }>} */
    const dowBuckets = Array.from({ length: 7 }, () => ({ count: 0, distM: 0 }));
    /** @type {number[]} */
    const activeDayTimestamps = [];

    for (const tr of ds.tracks || []) {
      let dow = -1;
      if (typeof tr.dayKey === 'string') {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(tr.dayKey.trim());
        if (m) {
          const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
          dow = (dt.getUTCDay() + 6) % 7;
          activeDayTimestamps.push(dt.getTime());
        }
      } else if (tr.startTime instanceof Date && !Number.isNaN(tr.startTime.getTime())) {
        dow = (tr.startTime.getDay() + 6) % 7;
        activeDayTimestamps.push(tr.startTime.getTime());
      }
      if (dow >= 0 && dow < 7) {
        const distM = Number(tr.distanceMeters) || 0;
        dowBuckets[dow].count += 1;
        dowBuckets[dow].distM += distM;
      }
    }

    const totalDow = Math.max(1, dowBuckets.reduce((s, b) => s + b.count, 0));
    const maxDow = Math.max(1, ...dowBuckets.map((b) => b.count));
    const peakDowIdx = dowBuckets.findIndex((b) => b.count === maxDow && b.count > 0);
    const weekendPct = Math.round(((dowBuckets[5].count + dowBuckets[6].count) / totalDow) * 100);

    const uniqueSortedDays = Array.from(new Set(activeDayTimestamps)).sort((a, b) => a - b);
    let avgIntervalDays = null;
    if (uniqueSortedDays.length >= 2) {
      const spanDays = (uniqueSortedDays[uniqueSortedDays.length - 1] - uniqueSortedDays[0]) / 86400000;
      if (spanDays > 0) avgIntervalDays = spanDays / (uniqueSortedDays.length - 1);
    }

    // Subtle factual summary top-right (zero privacy boilerplate)
    const metaRight = [
      zh ? `周末占比 ${weekendPct}%` : `Weekend ${weekendPct}%`,
      avgIntervalDays !== null
        ? (zh ? `均每 ${avgIntervalDays.toFixed(1)} 天进山` : `Avg every ${avgIntervalDays.toFixed(1)}d`)
        : '',
    ].filter(Boolean).join(' · ');
    ctx.font = `600 13.5px ${FONT_SANS}`;
    ctx.fillStyle = skin.inkSoft;
    ctx.textAlign = 'right';
    ctx.fillText(metaRight, hX + hW - 28, hY + 41);
    ctx.textAlign = 'left';

    // Continuous smooth alpine ridge curve spanning Mon..Sun (contrasts with top bar chart & bottom cards)
    const dowNames = zh ? ['周一', '周二', '周三', '周四', '周五', '周六', '周日'] : ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
    const padL = 68;
    const padR = 68;
    const plotL = hX + padL;
    const plotR = hX + hW - padR;
    const plotTop = hY + 108;
    const baseY = hY + hH - 76;
    const stepX = (plotR - plotL) / 6;
    const isGlassSkin = skin.id === 'glass';
    const ridgePalette = isGlassSkin
      ? {
        lineStart: '#64d2ff',
        lineEnd: '#a78bfa',
        areaTop: 'rgba(100, 210, 255, 0.32)',
        areaBot: 'rgba(167, 139, 250, 0.03)',
        peak: '#5eead4',
        halo: 'rgba(94, 234, 212, 0.26)',
        ring: '#071120',
      }
      : isNavy
        ? {
          lineStart: '#68B9A6',
          lineEnd: '#5D9CEC',
          areaTop: 'rgba(93, 156, 236, 0.30)',
          areaBot: 'rgba(93, 156, 236, 0.02)',
          peak: '#F5A623',
          halo: 'rgba(245, 166, 35, 0.24)',
          ring: '#0f1f3e',
        }
        : isDark
          ? {
            lineStart: '#38d39f',
            lineEnd: '#38bdf8',
            areaTop: 'rgba(56, 211, 159, 0.32)',
            areaBot: 'rgba(56, 211, 159, 0.02)',
            peak: '#fbbf24',
            halo: 'rgba(251, 191, 36, 0.24)',
            ring: '#0b1322',
          }
          : {
            lineStart: '#0f5fa8',
            lineEnd: '#0f5fa8',
            areaTop: 'rgba(15, 95, 168, 0.22)',
            areaBot: 'rgba(15, 95, 168, 0.02)',
            peak: '#e84a27',
            halo: 'rgba(232, 74, 39, 0.18)',
            ring: '#ffffff',
          };
    const lineAccent = ridgePalette.lineStart;
    const peakAccent = ridgePalette.peak;
    const ringStroke = ridgePalette.ring;

    const pts = dowBuckets.map((b, i) => ({
      ...b,
      day: dowNames[i],
      isPeak: i === peakDowIdx,
      isWeekend: i >= 5,
      x: plotL + i * stepX,
      y: b.count > 0 ? baseY - (b.count / maxDow) * (baseY - plotTop) : baseY,
    }));

    // Subtle vertical dashed guide lines & horizontal baseline
    ctx.save();
    ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(15, 23, 42, 0.08)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 5]);
    for (const p of pts) {
      ctx.beginPath();
      ctx.moveTo(p.x, plotTop - 8);
      ctx.lineTo(p.x, baseY);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(15, 23, 42, 0.14)';
    ctx.beginPath();
    ctx.moveTo(plotL - 20, baseY);
    ctx.lineTo(plotR + 20, baseY);
    ctx.stroke();
    ctx.restore();

    // Smooth cubic ridge path
    const traceRidge = () => {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[i];
        const p1 = pts[i + 1];
        const mx = (p0.x + p1.x) / 2;
        ctx.bezierCurveTo(mx, p0.y, mx, p1.y, p1.x, p1.y);
      }
    };

    // Vertical gradient area fill under ridge
    ctx.save();
    traceRidge();
    ctx.lineTo(pts[pts.length - 1].x, baseY);
    ctx.lineTo(pts[0].x, baseY);
    ctx.closePath();
    const areaGrad = ctx.createLinearGradient(0, plotTop, 0, baseY);
    areaGrad.addColorStop(0, ridgePalette.areaTop);
    areaGrad.addColorStop(1, ridgePalette.areaBot);
    ctx.fillStyle = areaGrad;
    ctx.fill();

    // Crisp skin-specific ridge line stroke (horizontal gradient)
    traceRidge();
    const lineGrad = ctx.createLinearGradient(plotL, 0, plotR, 0);
    lineGrad.addColorStop(0, ridgePalette.lineStart);
    lineGrad.addColorStop(1, ridgePalette.lineEnd);
    ctx.strokeStyle = lineGrad;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();

    // Data nodes, counts, weekday labels & cumulative distances
    ctx.textAlign = 'center';
    for (const p of pts) {
      const nodeColor = p.isPeak ? peakAccent : (p.count > 0 ? lineAccent : skin.inkMute);
      if (p.isPeak) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 13, 0, Math.PI * 2);
        ctx.fillStyle = ridgePalette.halo;
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.isPeak ? 6 : (p.count > 0 ? 4.8 : 3.5), 0, Math.PI * 2);
      ctx.fillStyle = nodeColor;
      ctx.fill();
      ctx.strokeStyle = ringStroke;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Count above node
      ctx.font = `${p.isPeak ? 800 : 600} 16px ${FONT_MONO}`;
      ctx.fillStyle = p.count === 0 ? skin.inkMute : (p.isPeak ? peakAccent : skin.ink);
      ctx.fillText(p.count > 0 ? (zh ? `${p.count}次` : String(p.count)) : '0', p.x, p.y - 16);

      // Weekday below baseline
      ctx.font = `${p.isPeak || p.isWeekend ? 700 : 600} 16px ${FONT_SANS}`;
      ctx.fillStyle = p.isPeak ? skin.ink : (p.isWeekend ? skin.ink : skin.inkSoft);
      ctx.fillText(p.day, p.x, baseY + 28);

      // Cumulative distance below weekday
      ctx.font = `600 13px ${FONT_MONO}`;
      ctx.fillStyle = p.count > 0 ? (p.isPeak ? peakAccent : skin.inkMute) : skin.inkMute;
      ctx.fillText(p.count > 0 ? fmtDist(p.distM, 0, true) : '—', p.x, baseY + 50);
    }
    ctx.textAlign = 'left';
    ctx.restore();
  } else {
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

  // Render 53 weeks x 7 days (Mon..Sun) using pure UTC dates so DST transitions never skew day counts.
  const jan1 = new Date(Date.UTC(heatYear, 0, 1));
  const dec31 = new Date(Date.UTC(heatYear, 11, 31));
  const startDow = (jan1.getUTCDay() + 6) % 7; // 0=Mon..6=Sun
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
    const d = new Date(Date.UTC(heatYear, 0, 1 + dayOff));
    const m = d.getUTCMonth();
    const wk = Math.floor((startDow + dayOff) / 7);
    const dow = (startDow + dayOff) % 7;

    if (m !== lastMonthLabeled) {
      lastMonthLabeled = m;
      ctx.fillStyle = skin.inkMute;
      ctx.fillText(zh ? `${m + 1}月` : monthNamesEn[m].slice(0, 3), gridLeft + wk * step, gridTop - 16);
    }

    const dk = `${heatYear}-${String(m + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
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
  }

  // 3. Compact 4-Column Seasonal Breakdown Strip
  const seasonCounts = Array.isArray(ds.seasonCounts) ? ds.seasonCounts : [0, 0, 0, 0];
  const seasonDist = [
    (monthlyDistKm[2] || 0) + (monthlyDistKm[3] || 0) + (monthlyDistKm[4] || 0),
    (monthlyDistKm[5] || 0) + (monthlyDistKm[6] || 0) + (monthlyDistKm[7] || 0),
    (monthlyDistKm[8] || 0) + (monthlyDistKm[9] || 0) + (monthlyDistKm[10] || 0),
    (monthlyDistKm[11] || 0) + (monthlyDistKm[0] || 0) + (monthlyDistKm[1] || 0),
  ];
  const seasons = [
    { name: zh ? '春' : 'SPRING', sub: zh ? '3–5月' : 'MAR–MAY', count: seasonCounts[0] || 0, km: seasonDist[0] },
    { name: zh ? '夏' : 'SUMMER', sub: zh ? '6–8月' : 'JUN–AUG', count: seasonCounts[1] || 0, km: seasonDist[1] },
    { name: zh ? '秋' : 'AUTUMN', sub: zh ? '9–11月' : 'SEP–NOV', count: seasonCounts[2] || 0, km: seasonDist[2] },
    { name: zh ? '冬' : 'WINTER', sub: zh ? '12–2月' : 'DEC–FEB', count: seasonCounts[3] || 0, km: seasonDist[3] },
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
    drawCardPanel(ctx, skin, sx, sY, sW, sH, 22, {
      stroke: isTopSeason ? skin.accent : null,
      lineWidth: isTopSeason ? 1.8 : 1.4,
    });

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
  drawCardPanel(ctx, skin, fX, fY, fW, fH, 24);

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
      ? (zh ? `占 ${ds.tripCount} 次行程 ${multiShare}%` : `${multiShare}% of ${ds.tripCount} ${ds.tripCount === 1 ? 'trip' : 'trips'}`)
      : (zh ? `${ds.trackCount} 条轨迹` : `${ds.trackCount} ${ds.trackCount === 1 ? 'track' : 'tracks'}`),
    col3X + 28,
    fY + 144,
  );
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Card 5: Hardest Day — Swiss Cartographic Route + Smooth Slope Ridgeline + 6-Cell Telemetry
// ---------------------------------------------------------------------------
export { drawCoverCard, drawDistanceCard, drawElevationCard, drawRhythmCard };
