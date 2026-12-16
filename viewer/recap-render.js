// High-craft 3:4 (1080x1440) Canvas 2D poster renderer for Annual Trail Recap.
// Zero external dependencies; renders real track polylines, elevation silhouettes, and solar clocks.

const FULL_W = 1080;
const FULL_H = 1440;

const FONT_SANS = '"Segoe UI Variable Display", "Segoe UI", "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif';
const FONT_MONO = '"Cascadia Mono", "Consolas", ui-monospace, monospace';

const SKINS = {
  night: {
    id: 'night',
    bgTop: '#0b1019',
    bgBot: '#141e2e',
    cardBg: 'rgba(255, 255, 255, 0.055)',
    cardBorder: 'rgba(255, 255, 255, 0.11)',
    contour: 'rgba(130, 178, 225, 0.065)',
    ink: '#f4f7fb',
    inkSoft: 'rgba(226, 236, 248, 0.72)',
    inkMute: 'rgba(180, 198, 220, 0.48)',
    accent: '#38d39f',
    accentAlt: '#38bdf8',
    warm: '#f59e0b',
    danger: '#f43f5e',
    trackStroke: '#4be3b5',
    trackGlow: 'rgba(56, 211, 159, 0.32)',
    ridgeFills: [
      'rgba(56, 189, 248, 0.14)',
      'rgba(56, 211, 159, 0.20)',
      'rgba(56, 211, 159, 0.34)',
    ],
  },
  swiss: {
    id: 'swiss',
    bgTop: '#f5f1e8',
    bgBot: '#e9e2d3',
    cardBg: 'rgba(25, 29, 36, 0.045)',
    cardBorder: 'rgba(25, 29, 36, 0.12)',
    contour: 'rgba(85, 74, 56, 0.085)',
    ink: '#171b21',
    inkSoft: 'rgba(23, 27, 33, 0.74)',
    inkMute: 'rgba(23, 27, 33, 0.48)',
    accent: '#d63626',
    accentAlt: '#1c5d44',
    warm: '#c96f16',
    danger: '#c82333',
    trackStroke: '#d63626',
    trackGlow: 'rgba(214, 54, 38, 0.18)',
    ridgeFills: [
      'rgba(28, 93, 68, 0.14)',
      'rgba(28, 93, 68, 0.24)',
      'rgba(214, 54, 38, 0.22)',
    ],
  },
};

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
  grad.addColorStop(1, skin.bgBot);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, FULL_W, FULL_H);

  // Subtle topographic contour arcs
  ctx.save();
  ctx.strokeStyle = skin.contour;
  ctx.lineWidth = 2;
  for (let i = 0; i < 11; i++) {
    const baseY = 160 + i * 125 + ((seed * 37) % 60);
    ctx.beginPath();
    for (let x = -40; x <= FULL_W + 40; x += 60) {
      const wave = Math.sin(x * 0.0042 + i * 0.7 + seed) * 52
        + Math.cos(x * 0.009 - i * 0.45) * 24;
      if (x === -40) ctx.moveTo(x, baseY + wave);
      else ctx.lineTo(x, baseY + wave);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawHeaderFooter(ctx, skin, { tag, pageIndex, totalPages, yearLabel, zh }) {
  ctx.save();
  // Top editorial tag
  ctx.fillStyle = skin.accent;
  ctx.beginPath();
  ctx.arc(82, 86, 6, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = `700 26px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  ctx.textBaseline = 'middle';
  ctx.fillText(tag, 104, 87);

  ctx.font = `600 24px ${FONT_MONO}`;
  ctx.fillStyle = skin.inkMute;
  ctx.textAlign = 'right';
  ctx.fillText(`${String(pageIndex + 1).padStart(2, '0')} / ${String(totalPages).padStart(2, '0')}`, FULL_W - 76, 87);

  // Thin editorial divider
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(76, 126);
  ctx.lineTo(FULL_W - 76, 126);
  ctx.stroke();

  // Footer signature
  ctx.strokeStyle = skin.cardBorder;
  ctx.beginPath();
  ctx.moveTo(76, FULL_H - 104);
  ctx.lineTo(FULL_W - 76, FULL_H - 104);
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.font = `700 24px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  ctx.fillText(zh ? '一瞥山 · TRAILVIEWER' : 'TRAILVIEWER · YEAR IN TRAILS', 76, FULL_H - 64);

  ctx.textAlign = 'right';
  ctx.font = `600 24px ${FONT_MONO}`;
  ctx.fillStyle = skin.inkMute;
  ctx.fillText(yearLabel, FULL_W - 76, FULL_H - 64);
  ctx.restore();
}

function drawPolylineInBox(ctx, points, box, { strokeStyle, lineWidth = 4, glowColor = null, showEnds = false }) {
  if (!Array.isArray(points) || points.length < 2) return;
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  for (const p of points) {
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lon < minLon) minLon = p.lon;
    if (p.lon > maxLon) maxLon = p.lon;
  }
  const cosLat = Math.cos((((minLat + maxLat) * 0.5) * Math.PI) / 180) || 1;
  const spanX = Math.max(0.0002, (maxLon - minLon) * cosLat);
  const spanY = Math.max(0.0002, maxLat - minLat);
  const scale = Math.min(box.w / spanX, box.h / spanY);
  const drawW = spanX * scale;
  const drawH = spanY * scale;
  const offX = box.x + (box.w - drawW) / 2;
  const offY = box.y + (box.h - drawH) / 2;

  const mapPt = (p) => [
    offX + (p.lon - minLon) * cosLat * scale,
    offY + (maxLat - p.lat) * scale,
  ];

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (glowColor) {
    ctx.strokeStyle = glowColor;
    ctx.lineWidth = lineWidth * 2.6;
    ctx.beginPath();
    points.forEach((p, idx) => {
      const [px, py] = mapPt(p);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
  }

  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  points.forEach((p, idx) => {
    const [px, py] = mapPt(p);
    if (idx === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.stroke();

  if (showEnds) {
    const [sx, sy] = mapPt(points[0]);
    const [ex, ey] = mapPt(points[points.length - 1]);
    ctx.fillStyle = '#22c55e';
    ctx.beginPath();
    ctx.arc(sx, sy, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(ex, ey, 7, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawCoverCard(ctx, skin, ds, { zh, yearLabel }) {
  drawTopoBackground(ctx, skin, 1);

  // Huge editorial year hero
  ctx.save();
  ctx.fillStyle = skin.ink;
  ctx.font = `900 176px ${FONT_SANS}`;
  ctx.textBaseline = 'top';
  ctx.fillText(yearLabel, 72, 152);

  ctx.fillStyle = skin.accent;
  ctx.font = `700 44px ${FONT_SANS}`;
  ctx.fillText(zh ? '年度山野足迹报告' : 'ANNUAL TRAIL RECAP', 76, 344);

  // Art wall of real track polylines (up to 12)
  const sample = ds.tracks.slice(0, 12);
  const cols = sample.length <= 4 ? 2 : (sample.length <= 9 ? 3 : 4);
  const rows = Math.ceil(sample.length / cols);
  const gridX = 76;
  const gridY = 440;
  const gridW = FULL_W - 152;
  const gridH = 620;
  const gap = 18;
  const cellW = (gridW - gap * (cols - 1)) / cols;
  const cellH = Math.min(220, (gridH - gap * (rows - 1)) / rows);

  sample.forEach((tr, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const cx = gridX + col * (cellW + gap);
    const cy = gridY + row * (cellH + gap);

    drawRoundedRect(ctx, cx, cy, cellW, cellH, 20);
    ctx.fillStyle = skin.cardBg;
    ctx.fill();
    ctx.strokeStyle = skin.cardBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    drawPolylineInBox(ctx, tr.polyline, {
      x: cx + 18,
      y: cy + 16,
      w: cellW - 36,
      h: cellH - 46,
    }, {
      strokeStyle: i % 3 === 0 ? skin.accent : (i % 3 === 1 ? skin.accentAlt : skin.warm),
      lineWidth: 3.5,
      glowColor: skin.trackGlow,
    });

    ctx.font = `600 18px ${FONT_SANS}`;
    ctx.fillStyle = skin.inkMute;
    ctx.textBaseline = 'bottom';
    ctx.fillText(truncateText(ctx, tr.name, cellW - 24), cx + 14, cy + cellH - 10);
  });

  // Bottom poetic takeaway
  const kmText = (ds.totalDistanceMeters / 1000).toFixed(1);
  ctx.textBaseline = 'top';
  ctx.font = `700 40px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  ctx.fillText(
    zh ? `${ds.tripCount} 次出发 · ${ds.trackCount} 条轨迹` : `${ds.tripCount} Outings · ${ds.trackCount} Tracks`,
    76,
    1120,
  );
  ctx.font = `500 30px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  ctx.fillText(
    zh ? `这一年，你用 ${kmText} 公里把地图走成了真实风景。` : `${kmText} km turned contour lines into lived memories.`,
    76,
    1186,
  );
  ctx.restore();
}

function drawDistanceCard(ctx, skin, ds, { zh, showRegions }) {
  drawTopoBackground(ctx, skin, 2);
  const km = (ds.totalDistanceMeters / 1000).toFixed(1);

  ctx.save();
  ctx.textBaseline = 'top';
  ctx.font = `600 32px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  ctx.fillText(zh ? '全年累计丈量里程' : 'TOTAL DISTANCE COVERED', 76, 168);

  ctx.font = `900 144px ${FONT_MONO}`;
  ctx.fillStyle = skin.ink;
  ctx.fillText(km, 72, 214);
  const kmW = ctx.measureText(km).width;
  ctx.font = `700 44px ${FONT_SANS}`;
  ctx.fillStyle = skin.accent;
  ctx.fillText('km', 72 + kmW + 18, 304);

  // Geographic footprint map box
  const mapX = 76;
  const mapY = 410;
  const mapW = FULL_W - 152;
  const mapH = 600;
  drawRoundedRect(ctx, mapX, mapY, mapW, mapH, 28);
  ctx.fillStyle = skin.cardBg;
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Compute global bounds across all track points
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  for (const tr of ds.tracks) {
    for (const p of tr.polyline) {
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lon < minLon) minLon = p.lon;
      if (p.lon > maxLon) maxLon = p.lon;
    }
  }
  const cosLat = Math.cos((((minLat + maxLat) * 0.5) * Math.PI) / 180) || 1;
  const spanX = Math.max(0.01, (maxLon - minLon) * cosLat);
  const spanY = Math.max(0.01, maxLat - minLat);
  const pad = 64;
  const scale = Math.min((mapW - pad * 2) / spanX, (mapH - pad * 2) / spanY);
  const drawW = spanX * scale;
  const drawH = spanY * scale;
  const ox = mapX + (mapW - drawW) / 2;
  const oy = mapY + (mapH - drawH) / 2;

  const proj = (lat, lon) => [
    ox + (lon - minLon) * cosLat * scale,
    oy + (maxLat - lat) * scale,
  ];

  // Subtle coordinate crosshair grid
  ctx.strokeStyle = skin.contour;
  ctx.lineWidth = 1.5;
  for (let i = 1; i <= 3; i++) {
    const gx = mapX + (mapW / 4) * i;
    const gy = mapY + (mapH / 4) * i;
    ctx.beginPath();
    ctx.moveTo(gx, mapY + 20);
    ctx.lineTo(gx, mapY + mapH - 20);
    ctx.moveTo(mapX + 20, gy);
    ctx.lineTo(mapX + mapW - 20, gy);
    ctx.stroke();
  }

  // Draw all route traces & glowing centroid beacons
  const palette = [skin.accent, skin.accentAlt, skin.warm];
  ds.tracks.forEach((tr, idx) => {
    const color = palette[idx % palette.length];
    ctx.strokeStyle = color;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    tr.polyline.forEach((p, j) => {
      const [px, py] = proj(p.lat, p.lon);
      if (j === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();

    const [cx, cy] = proj(tr.centroid.lat, tr.centroid.lon);
    ctx.fillStyle = skin.trackGlow;
    ctx.beginPath();
    ctx.arc(cx, cy, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(cx, cy, 6, 0, Math.PI * 2);
    ctx.fill();
  });

  // Span badge in top-right of map
  if (ds.spanKm >= 2) {
    const spanTxt = zh ? `足迹跨度 ${ds.spanKm} km` : `Span ${ds.spanKm} km`;
    ctx.font = `600 24px ${FONT_MONO}`;
    const tw = ctx.measureText(spanTxt).width + 32;
    drawRoundedRect(ctx, mapX + mapW - tw - 24, mapY + 22, tw, 44, 22);
    ctx.fillStyle = skin.id === 'night' ? 'rgba(11,16,25,0.75)' : 'rgba(245,241,232,0.88)';
    ctx.fill();
    ctx.fillStyle = skin.ink;
    ctx.textBaseline = 'middle';
    ctx.fillText(spanTxt, mapX + mapW - tw - 8, mapY + 44);
  }

  // Region chips or privacy summary
  ctx.textBaseline = 'top';
  if (showRegions && ds.regions.length > 0) {
    ctx.font = `700 34px ${FONT_SANS}`;
    ctx.fillStyle = skin.ink;
    ctx.fillText(
      zh
        ? `足迹点亮了 ${ds.regions.length} 个山野地区${ds.provinceCount > 1 ? `（跨 ${ds.provinceCount} 省/区）` : ''}`
        : `Explored ${ds.regions.length} mountain regions`,
      76,
      1056,
    );

    let chipX = 76;
    let chipY = 1122;
    ctx.font = `600 26px ${FONT_SANS}`;
    for (const reg of ds.regions.slice(0, 8)) {
      const label = `${zh ? reg.zh : reg.en} · ${reg.count}`;
      const cw = ctx.measureText(label).width + 34;
      if (chipX + cw > FULL_W - 76) {
        chipX = 76;
        chipY += 58;
        if (chipY > 1250) break;
      }
      drawRoundedRect(ctx, chipX, chipY, cw, 46, 23);
      ctx.fillStyle = skin.cardBg;
      ctx.fill();
      ctx.strokeStyle = skin.cardBorder;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = skin.inkSoft;
      ctx.textBaseline = 'middle';
      ctx.fillText(label, chipX + 17, chipY + 24);
      chipX += cw + 14;
    }
  } else {
    const avgKm = ds.tripCount > 0 ? (ds.totalDistanceMeters / 1000 / ds.tripCount).toFixed(1) : '0';
    ctx.font = `700 36px ${FONT_SANS}`;
    ctx.fillStyle = skin.ink;
    ctx.fillText(
      zh ? `平均每次进山 ${avgKm} 公里` : `Averaging ${avgKm} km per outing`,
      76,
      1068,
    );
    ctx.font = `500 28px ${FONT_SANS}`;
    ctx.fillStyle = skin.inkSoft;
    ctx.fillText(
      zh ? '已隐去具体地名，只保留山野的几何轮廓。' : 'Region names hidden for privacy.',
      76,
      1130,
    );
  }
  ctx.restore();
}

function drawElevationCard(ctx, skin, ds, { zh }) {
  drawTopoBackground(ctx, skin, 3);
  const ascStr = ds.totalAscent.toLocaleString('en-US');

  ctx.save();
  ctx.textBaseline = 'top';
  ctx.font = `600 32px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  ctx.fillText(zh ? '全年累计向上攀升' : 'TOTAL VERTICAL CLIMBED', 76, 168);

  ctx.font = `900 132px ${FONT_MONO}`;
  ctx.fillStyle = skin.ink;
  ctx.fillText(`+${ascStr}`, 72, 214);
  const ascW = ctx.measureText(`+${ascStr}`).width;
  ctx.font = `700 44px ${FONT_SANS}`;
  ctx.fillStyle = skin.accent;
  ctx.fillText('m', 72 + ascW + 14, 294);

  // Everest comparison pill
  const everestTxt = zh
    ? `相当于从海平面登顶 ${ds.everestRatio.toFixed(2)} 座珠穆朗玛峰`
    : `Equivalent to ${ds.everestRatio.toFixed(2)}× Mount Everest from sea level`;
  ctx.font = `600 30px ${FONT_SANS}`;
  ctx.fillStyle = skin.warm;
  ctx.fillText(everestTxt, 76, 372);

  // Layered real mountain silhouettes from top elevation profiles
  const boxX = 76;
  const boxY = 456;
  const boxW = FULL_W - 152;
  const boxH = 520;
  drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 28);
  ctx.fillStyle = skin.cardBg;
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 2;
  ctx.stroke();

  const withEle = ds.tracks
    .filter((t) => Array.isArray(t.eleSamples) && t.eleSamples.length >= 6)
    .sort((a, b) => (b.maxEle || 0) - (a.maxEle || 0))
    .slice(0, 6);

  if (withEle.length > 0) {
    let globalMax = -Infinity;
    let globalMin = Infinity;
    for (const tr of withEle) {
      for (const s of tr.eleSamples) {
        if (s.ele > globalMax) globalMax = s.ele;
        if (s.ele < globalMin) globalMin = s.ele;
      }
    }
    const eleSpan = Math.max(100, globalMax - globalMin);

    ctx.save();
    drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 28);
    ctx.clip();

    withEle.slice().reverse().forEach((tr, layerIdx) => {
      const samples = tr.eleSamples;
      const baseY = boxY + boxH - 18;
      const topPad = 56;
      const usableH = boxH - topPad - 36;
      ctx.beginPath();
      ctx.moveTo(boxX, baseY);
      samples.forEach((s, i) => {
        const px = boxX + (i / (samples.length - 1)) * boxW;
        const norm = (s.ele - globalMin) / eleSpan;
        const py = baseY - norm * usableH;
        ctx.lineTo(px, py);
      });
      ctx.lineTo(boxX + boxW, baseY);
      ctx.closePath();
      ctx.fillStyle = skin.ridgeFills[layerIdx % skin.ridgeFills.length];
      ctx.fill();

      ctx.strokeStyle = layerIdx === withEle.length - 1 ? skin.accent : skin.accentAlt;
      ctx.lineWidth = layerIdx === withEle.length - 1 ? 3.5 : 2;
      ctx.beginPath();
      samples.forEach((s, i) => {
        const px = boxX + (i / (samples.length - 1)) * boxW;
        const norm = (s.ele - globalMin) / eleSpan;
        const py = baseY - norm * usableH;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
    });
    ctx.restore();
  }

  // Annual highest peak spotlight card
  const peak = ds.highestPeakTrack;
  drawRoundedRect(ctx, 76, 1020, FULL_W - 152, 240, 24);
  ctx.fillStyle = skin.cardBg;
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.font = `600 26px ${FONT_SANS}`;
  ctx.fillStyle = skin.accent;
  ctx.fillText(zh ? '年度最高海拔时刻' : 'HIGHEST SUMMIT REACHED', 112, 1054);

  if (peak && peak.maxEle !== null) {
    ctx.font = `900 72px ${FONT_MONO}`;
    ctx.fillStyle = skin.ink;
    ctx.fillText(`${peak.maxEle.toLocaleString('en-US')} m`, 112, 1098);

    ctx.font = `600 28px ${FONT_SANS}`;
    ctx.fillStyle = skin.inkSoft;
    const peakMeta = [fmtDateShort(peak.startTime, zh), peak.name].filter(Boolean).join(' · ');
    ctx.fillText(truncateText(ctx, peakMeta, FULL_W - 224), 112, 1192);
  } else {
    ctx.font = `600 32px ${FONT_SANS}`;
    ctx.fillStyle = skin.inkSoft;
    ctx.fillText(zh ? '本次轨迹集合未包含海拔高程数据' : 'No elevation data recorded in these tracks', 112, 1124);
  }
  ctx.restore();
}

function drawRhythmCard(ctx, skin, ds, { zh }) {
  drawTopoBackground(ctx, skin, 4);

  ctx.save();
  ctx.textBaseline = 'top';
  ctx.font = `600 32px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  ctx.fillText(zh ? '山野节律 · 全年进山次数' : 'TRAIL CADENCE · OUTINGS', 76, 168);

  const countStr = String(ds.tripCount);
  ctx.font = `900 148px ${FONT_MONO}`;
  ctx.fillStyle = skin.ink;
  ctx.fillText(countStr, 72, 212);
  const cw = ctx.measureText(countStr).width;
  ctx.font = `700 44px ${FONT_SANS}`;
  ctx.fillStyle = skin.accent;
  ctx.fillText(zh ? '次出发' : 'outings', 72 + cw + 18, 304);

  // 12-month bar chart box
  const chartX = 76;
  const chartY = 420;
  const chartW = FULL_W - 152;
  const chartH = 470;
  drawRoundedRect(ctx, chartX, chartY, chartW, chartH, 28);
  ctx.fillStyle = skin.cardBg;
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 2;
  ctx.stroke();

  const maxM = Math.max(1, ...ds.monthlyCounts);
  const padX = 42;
  const innerW = chartW - padX * 2;
  const colW = innerW / 12;
  const barW = Math.min(40, colW * 0.58);
  const baseLine = chartY + chartH - 74;
  const maxBarH = chartH - 156;

  for (let m = 0; m < 12; m++) {
    const val = ds.monthlyCounts[m];
    const isPeak = m === ds.peakMonthIndex && val > 0;
    const bh = val > 0 ? Math.max(18, (val / maxM) * maxBarH) : 8;
    const bx = chartX + padX + m * colW + (colW - barW) / 2;
    const by = baseLine - bh;

    drawRoundedRect(ctx, bx, by, barW, bh, 10);
    ctx.fillStyle = isPeak ? skin.accent : (val > 0 ? skin.accentAlt : skin.cardBorder);
    ctx.fill();

    if (val > 0) {
      ctx.textAlign = 'center';
      ctx.font = `700 22px ${FONT_MONO}`;
      ctx.fillStyle = isPeak ? skin.accent : skin.inkSoft;
      ctx.fillText(String(val), bx + barW / 2, by - 30);
    }

    ctx.textAlign = 'center';
    ctx.font = `600 22px ${FONT_MONO}`;
    ctx.fillStyle = isPeak ? skin.ink : skin.inkMute;
    ctx.fillText(zh ? `${m + 1}月` : String(m + 1), bx + barW / 2, baseLine + 18);
  }

  // 4-season pills
  ctx.textAlign = 'left';
  const seasonLabels = zh ? ['春', '夏', '秋', '冬'] : ['Spring', 'Summer', 'Autumn', 'Winter'];
  const seasonW = (FULL_W - 152 - 36) / 4;
  seasonLabels.forEach((lbl, idx) => {
    const sx = 76 + idx * (seasonW + 12);
    const sy = 934;
    drawRoundedRect(ctx, sx, sy, seasonW, 118, 22);
    ctx.fillStyle = skin.cardBg;
    ctx.fill();
    ctx.strokeStyle = skin.cardBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.font = `600 24px ${FONT_SANS}`;
    ctx.fillStyle = skin.inkMute;
    ctx.fillText(lbl, sx + 22, sy + 20);
    ctx.font = `800 42px ${FONT_MONO}`;
    ctx.fillStyle = ds.seasonCounts[idx] > 0 ? skin.ink : skin.inkMute;
    ctx.fillText(String(ds.seasonCounts[idx]), sx + 22, sy + 56);
  });

  // Storytelling line
  ctx.font = `700 34px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  const peakText = ds.peakMonthIndex >= 0
    ? (zh
      ? `${ds.peakMonthIndex + 1} 月是你最热爱山野的月份（${ds.peakMonthCount} 次）`
      : `Month ${ds.peakMonthIndex + 1} was your peak trail month (${ds.peakMonthCount} trips)`)
    : (zh
      ? `累计记录 ${ds.trackCount} 条户外轨迹，脚步未曾停歇`
      : `${ds.trackCount} recorded tracks across your adventures`);
  ctx.fillText(truncateText(ctx, peakText, FULL_W - 152), 76, 1106);

  ctx.font = `500 28px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  const totalHoursTxt = fmtHours(ds.totalMovingSeconds, zh);
  ctx.fillText(
    zh ? `全年累计在山野行进 ${totalHoursTxt}${ds.multiDayCount > 0 ? `，含 ${ds.multiDayCount} 次多日重装行程` : ''}。`
      : `${totalHoursTxt} of moving time on the trail${ds.multiDayCount > 0 ? `, including ${ds.multiDayCount} multi-day trips` : ''}.`,
    76,
    1168,
  );
  ctx.restore();
}

function drawHardestCard(ctx, skin, ds, { zh }) {
  drawTopoBackground(ctx, skin, 5);
  const tr = ds.hardestTrack || ds.tracks[0];
  if (!tr) return;

  ctx.save();
  ctx.textBaseline = 'top';
  ctx.font = `600 30px ${FONT_SANS}`;
  ctx.fillStyle = skin.accent;
  ctx.fillText(zh ? '年度最硬核的一天' : 'YOUR TOUGHEST DAY ON THE TRAIL', 76, 162);

  ctx.font = `800 54px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  ctx.fillText(truncateText(ctx, tr.name, FULL_W - 152), 76, 212);

  const subMeta = [
    fmtDateShort(tr.startTime, zh),
    tr.region ? (zh ? tr.region.zh : tr.region.en) : '',
  ].filter(Boolean).join(' · ');
  if (subMeta) {
    ctx.font = `600 28px ${FONT_SANS}`;
    ctx.fillStyle = skin.inkSoft;
    ctx.fillText(subMeta, 76, 286);
  }

  // Upper box: real track polyline
  const mapX = 76;
  const mapY = 352;
  const mapW = FULL_W - 152;
  const mapH = 420;
  drawRoundedRect(ctx, mapX, mapY, mapW, mapH, 26);
  ctx.fillStyle = skin.cardBg;
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 2;
  ctx.stroke();

  drawPolylineInBox(ctx, tr.polyline, {
    x: mapX + 46,
    y: mapY + 38,
    w: mapW - 92,
    h: mapH - 76,
  }, {
    strokeStyle: skin.trackStroke,
    lineWidth: 6.5,
    glowColor: skin.trackGlow,
    showEnds: true,
  });

  // Middle box: real grade-colored elevation profile
  const profX = 76;
  const profY = 800;
  const profW = FULL_W - 152;
  const profH = 260;
  drawRoundedRect(ctx, profX, profY, profW, profH, 24);
  ctx.fillStyle = skin.cardBg;
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 2;
  ctx.stroke();

  if (tr.eleSamples && tr.eleSamples.length >= 4) {
    let minE = Infinity;
    let maxE = -Infinity;
    for (const s of tr.eleSamples) {
      if (s.ele < minE) minE = s.ele;
      if (s.ele > maxE) maxE = s.ele;
    }
    const spanE = Math.max(40, maxE - minE);
    const padL = 32;
    const padR = 32;
    const base = profY + profH - 36;
    const usableH = profH - 86;
    const usableW = profW - padL - padR;

    // Area fill
    ctx.beginPath();
    ctx.moveTo(profX + padL, base);
    tr.eleSamples.forEach((s, i) => {
      const px = profX + padL + (i / (tr.eleSamples.length - 1)) * usableW;
      const py = base - ((s.ele - minE) / spanE) * usableH;
      ctx.lineTo(px, py);
    });
    ctx.lineTo(profX + padL + usableW, base);
    ctx.closePath();
    ctx.fillStyle = skin.ridgeFills[1];
    ctx.fill();

    // Grade-colored ridge stroke
    for (let i = 1; i < tr.eleSamples.length; i++) {
      const prev = tr.eleSamples[i - 1];
      const curr = tr.eleSamples[i];
      const x1 = profX + padL + ((i - 1) / (tr.eleSamples.length - 1)) * usableW;
      const y1 = base - ((prev.ele - minE) / spanE) * usableH;
      const x2 = profX + padL + (i / (tr.eleSamples.length - 1)) * usableW;
      const y2 = base - ((curr.ele - minE) / spanE) * usableH;
      const g = Math.abs(curr.grade || 0);
      ctx.strokeStyle = g > 0.16 ? skin.danger : (g > 0.08 ? skin.warm : skin.accent);
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }

    ctx.font = `600 22px ${FONT_MONO}`;
    ctx.fillStyle = skin.inkSoft;
    ctx.fillText(`▲ ${Math.round(maxE)} m`, profX + 28, profY + 18);
    if (tr.maxGrade > 0.02) {
      ctx.textAlign = 'right';
      ctx.fillStyle = skin.warm;
      ctx.fillText(`${zh ? '最陡坡度' : 'Max grade'} ${Math.round(tr.maxGrade * 100)}%`, profX + profW - 28, profY + 18);
      ctx.textAlign = 'left';
    }
  }

  // 3 metric pills at bottom
  const metrics = [
    { label: zh ? '里程' : 'DISTANCE', val: `${(tr.distanceMeters / 1000).toFixed(1)} km` },
    { label: zh ? '累计爬升' : 'ASCENT', val: `+${tr.ascent} m` },
    { label: zh ? '运动时长' : 'MOVING', val: fmtHours(tr.movingSeconds, zh) },
  ];
  const mw = (FULL_W - 152 - 28) / 3;
  metrics.forEach((m, i) => {
    const mx = 76 + i * (mw + 14);
    const my = 1094;
    drawRoundedRect(ctx, mx, my, mw, 152, 22);
    ctx.fillStyle = skin.cardBg;
    ctx.fill();
    ctx.strokeStyle = skin.cardBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.font = `600 22px ${FONT_SANS}`;
    ctx.fillStyle = skin.inkMute;
    ctx.fillText(m.label, mx + 24, my + 28);
    ctx.font = `800 40px ${FONT_MONO}`;
    ctx.fillStyle = i === 1 ? skin.accent : skin.ink;
    ctx.fillText(m.val, mx + 24, my + 74);
  });
  ctx.restore();
}

function drawSolarCard(ctx, skin, ds, { zh }) {
  // Bespoke atmospheric twilight-to-dawn backdrop
  const grad = ctx.createLinearGradient(0, 0, 0, FULL_H);
  if (skin.id === 'night') {
    grad.addColorStop(0, '#090e1d');
    grad.addColorStop(0.58, '#17233d');
    grad.addColorStop(1, '#3b2420');
  } else {
    grad.addColorStop(0, '#eae6df');
    grad.addColorStop(0.65, '#f2e8da');
    grad.addColorStop(1, '#f3d9bf');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, FULL_W, FULL_H);

  ctx.save();
  ctx.textBaseline = 'top';
  ctx.font = `600 32px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  ctx.fillText(zh ? '光影节律 · 与太阳同行' : 'LIGHT & SHADOW · TRAIL HOURS', 76, 168);

  // 24-hour activity clock ring
  const cx = FULL_W / 2;
  const cy = 580;
  const outerR = 264;
  const innerR = 176;
  const maxH = Math.max(1, ...ds.solarStats.hourHistogram);

  // Ambient ring track
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
  ctx.stroke();

  for (let h = 0; h < 24; h++) {
    const startAng = ((h / 24) * Math.PI * 2) - Math.PI / 2;
    const endAng = (((h + 0.82) / 24) * Math.PI * 2) - Math.PI / 2;
    const val = ds.solarStats.hourHistogram[h];
    const barR = val > 0 ? innerR + 18 + (val / maxH) * (outerR - innerR - 18) : innerR + 8;

    ctx.beginPath();
    ctx.arc(cx, cy, barR, startAng, endAng);
    ctx.arc(cx, cy, innerR + 4, endAng, startAng, true);
    ctx.closePath();

    const isDawn = h >= 4 && h <= 7;
    const isDusk = h >= 18 && h <= 22;
    ctx.fillStyle = val === 0
      ? skin.cardBg
      : (isDawn ? skin.warm : (isDusk ? skin.accentAlt : skin.accent));
    ctx.fill();
  }

  // Clock labels (00, 06, 12, 18)
  ctx.font = `700 24px ${FONT_MONO}`;
  ctx.fillStyle = skin.inkSoft;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('00:00', cx, cy - outerR - 28);
  ctx.fillText('06:00', cx + outerR + 46, cy);
  ctx.fillText('12:00', cx, cy + outerR + 28);
  ctx.fillText('18:00', cx - outerR - 46, cy);

  // Center badge
  ctx.font = `800 54px ${FONT_MONO}`;
  ctx.fillStyle = skin.ink;
  ctx.fillText(`${ds.solarStats.dawnStartCount}`, cx, cy - 18);
  ctx.font = `600 24px ${FONT_SANS}`;
  ctx.fillStyle = skin.warm;
  ctx.fillText(zh ? '次摸黑迎日出' : 'PRE-DAWN STARTS', cx, cy + 36);

  // Two moment cards below
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const earliest = ds.solarStats.earliestStart;
  const latest = ds.solarStats.latestFinish;

  const drawMoment = (y, title, timeStr, detail) => {
    drawRoundedRect(ctx, 76, y, FULL_W - 152, 162, 24);
    ctx.fillStyle = skin.cardBg;
    ctx.fill();
    ctx.strokeStyle = skin.cardBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.font = `600 24px ${FONT_SANS}`;
    ctx.fillStyle = skin.warm;
    ctx.fillText(title, 110, y + 24);

    ctx.font = `900 56px ${FONT_MONO}`;
    ctx.fillStyle = skin.ink;
    ctx.fillText(timeStr, 110, y + 58);

    ctx.font = `500 26px ${FONT_SANS}`;
    ctx.fillStyle = skin.inkSoft;
    ctx.fillText(truncateText(ctx, detail, FULL_W - 420), 340, y + 74);
  };

  if (earliest) {
    const preTxt = earliest.preDawnMinutes > 0
      ? (zh ? `比日出早 ${fmtMinSpan(earliest.preDawnMinutes, true)} · ${earliest.name}` : `${fmtMinSpan(earliest.preDawnMinutes, false)} before sunrise · ${earliest.name}`)
      : earliest.name;
    drawMoment(930, zh ? '最早一次出发' : 'EARLIEST START', fmtClockHour(earliest.localStartHour), preTxt);
  }
  if (latest) {
    const postTxt = latest.afterDuskMinutes > 0
      ? (zh ? `日落后 ${fmtMinSpan(latest.afterDuskMinutes, true)} · ${latest.name}` : `${fmtMinSpan(latest.afterDuskMinutes, false)} after sunset · ${latest.name}`)
      : latest.name;
    drawMoment(1118, zh ? '最晚一次收尾' : 'LATEST FINISH', fmtClockHour(latest.localEndHour), postTxt);
  }
  if (!earliest && !latest) {
    drawMoment(960, zh ? '时间信息' : 'TIMESTAMPS', '--:--', zh ? '当前轨迹未携带时间戳，已跳过昼夜分析' : 'No timestamps in these tracks');
  }
  ctx.restore();
}

function drawHeartCard(ctx, skin, ds, { zh }) {
  drawTopoBackground(ctx, skin, 6);
  const { hrStats } = ds;

  ctx.save();
  ctx.textBaseline = 'top';
  ctx.font = `600 32px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  ctx.fillText(zh ? '体能与心跳 · 极限瞬间' : 'PULSE & EFFORT · PEAK MOMENT', 76, 168);

  ctx.font = `900 154px ${FONT_MONO}`;
  ctx.fillStyle = skin.danger;
  const maxStr = String(hrStats.maxHr || '--');
  ctx.fillText(maxStr, 72, 218);
  const mw = ctx.measureText(maxStr).width;
  ctx.font = `700 44px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  ctx.fillText('bpm', 72 + mw + 16, 314);

  // Stylized ECG pulse waveform across middle
  const waveY = 640;
  ctx.strokeStyle = skin.danger;
  ctx.lineWidth = 6;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let x = 76; x <= FULL_W - 76; x += 8) {
    const norm = (x - 76) / (FULL_W - 152);
    let dy = Math.sin(norm * 26) * 14;
    if (Math.abs(norm - 0.5) < 0.06) {
      dy = Math.sin((norm - 0.5) * 120) * 165;
    } else if (Math.abs(norm - 0.25) < 0.04 || Math.abs(norm - 0.75) < 0.04) {
      dy = Math.sin(norm * 140) * 90;
    }
    if (x === 76) ctx.moveTo(x, waveY - dy);
    else ctx.lineTo(x, waveY - dy);
  }
  ctx.stroke();

  // Peak track box
  drawRoundedRect(ctx, 76, 860, FULL_W - 152, 340, 26);
  ctx.fillStyle = skin.cardBg;
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.font = `600 26px ${FONT_SANS}`;
  ctx.fillStyle = skin.danger;
  ctx.fillText(zh ? '让你心跳飙至顶峰的路线' : 'ROUTE THAT PUSHED YOUR PULSE', 112, 900);

  if (hrStats.maxHrTrack) {
    ctx.font = `800 44px ${FONT_SANS}`;
    ctx.fillStyle = skin.ink;
    ctx.fillText(truncateText(ctx, hrStats.maxHrTrack.name, FULL_W - 224), 112, 954);
  }

  ctx.font = `600 30px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  ctx.fillText(
    zh ? `全年平均心率 ${hrStats.avgHr} bpm · 共 ${hrStats.trackCount} 条心率记录`
      : `Average ${hrStats.avgHr} bpm across ${hrStats.trackCount} recorded tracks`,
    112,
    1042,
  );
  ctx.fillText(
    zh ? `累计在山野行进 ${fmtHours(ds.totalMovingSeconds, true)}`
      : `Total moving time ${fmtHours(ds.totalMovingSeconds, false)}`,
    112,
    1102,
  );
  ctx.restore();
}

function drawPersonaCard(ctx, skin, ds, { zh }) {
  drawTopoBackground(ctx, skin, 7);
  const { persona } = ds;

  ctx.save();
  ctx.textBaseline = 'top';
  ctx.font = `700 28px ${FONT_SANS}`;
  ctx.fillStyle = skin.accent;
  ctx.fillText(zh ? '年度山野人格签' : 'YOUR TRAIL ARCHETYPE', 76, 170);

  ctx.font = `900 92px ${FONT_SANS}`;
  ctx.fillStyle = skin.ink;
  ctx.fillText(zh ? persona.zhTitle : persona.enTitle, 72, 224);

  ctx.font = `500 32px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  ctx.fillText(truncateText(ctx, zh ? persona.zhSub : persona.enSub, FULL_W - 152), 76, 344);

  // Composite silhouette box
  const boxX = 76;
  const boxY = 432;
  const boxW = FULL_W - 152;
  const boxH = 380;
  drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 28);
  ctx.fillStyle = skin.cardBg;
  ctx.fill();
  ctx.strokeStyle = skin.cardBorder;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Overlay top 8 normalized polylines as an abstract mountain emblem
  const emblemTracks = ds.tracks.slice(0, 8);
  const palette = [skin.accent, skin.accentAlt, skin.warm];
  emblemTracks.forEach((tr, idx) => {
    drawPolylineInBox(ctx, tr.polyline, {
      x: boxX + 54,
      y: boxY + 34,
      w: boxW - 108,
      h: boxH - 68,
    }, {
      strokeStyle: palette[idx % palette.length],
      lineWidth: idx === 0 ? 5.5 : 3.2,
      glowColor: idx === 0 ? skin.trackGlow : null,
    });
  });

  // 2x2 core bento grid
  const bento = [
    { label: zh ? '累计里程' : 'DISTANCE', val: `${(ds.totalDistanceMeters / 1000).toFixed(1)} km` },
    { label: zh ? '累计爬升' : 'ASCENT', val: `+${ds.totalAscent.toLocaleString('en-US')} m` },
    { label: zh ? '进山次数' : 'OUTINGS', val: zh ? `${ds.tripCount} 次` : `${ds.tripCount}` },
    { label: zh ? '最高海拔' : 'HIGHEST', val: ds.highestPeakTrack?.maxEle ? `${ds.highestPeakTrack.maxEle} m` : `${ds.trackCount} tracks` },
  ];
  const bw = (FULL_W - 152 - 20) / 2;
  const bh = 186;
  bento.forEach((item, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const bx = 76 + col * (bw + 20);
    const by = 846 + row * (bh + 20);
    drawRoundedRect(ctx, bx, by, bw, bh, 24);
    ctx.fillStyle = skin.cardBg;
    ctx.fill();
    ctx.strokeStyle = skin.cardBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.font = `600 24px ${FONT_SANS}`;
    ctx.fillStyle = skin.inkMute;
    ctx.fillText(item.label, bx + 30, by + 32);

    ctx.font = `900 54px ${FONT_MONO}`;
    ctx.fillStyle = i < 2 ? skin.accent : skin.ink;
    ctx.fillText(item.val, bx + 30, by + 84);
  });
  ctx.restore();
}

/**
 * Return the ordered list of card descriptors available for a dataset.
 * @param {any} ds
 * @param {boolean} zh
 */
export function buildRecapCards(ds, zh) {
  const cards = [
    { id: 'cover', tag: zh ? '序章 · 封面' : '01 · COVER', label: zh ? '封面' : 'Cover' },
    { id: 'distance', tag: zh ? '版图 · 山河里程' : '02 · FOOTPRINT', label: zh ? '里程版图' : 'Distance' },
    { id: 'elevation', tag: zh ? '海拔 · 向上生长' : '03 · ELEVATION', label: zh ? '海拔爬升' : 'Elevation' },
    { id: 'rhythm', tag: zh ? '节律 · 四季日历' : '04 · CADENCE', label: zh ? '四季节律' : 'Cadence' },
    { id: 'hardest', tag: zh ? '巅峰 · 硬核一天' : '05 · HARDEST DAY', label: zh ? '最硬核日' : 'Hardest' },
    { id: 'solar', tag: zh ? '光影 · 日出日落' : '06 · DAYLIGHT', label: zh ? '光影时刻' : 'Daylight' },
  ];
  if (ds?.hrStats?.hasHr) {
    cards.push({ id: 'heart', tag: zh ? '心跳 · 极限脉冲' : '07 · HEART RATE', label: zh ? '心跳高光' : 'Heart' });
  }
  cards.push({ id: 'persona', tag: zh ? '终章 · 山野人格' : 'FINALE · ARCHETYPE', label: zh ? '年度人格' : 'Persona' });
  return cards;
}

/**
 * Render a single recap card to an offscreen HTMLCanvasElement.
 * @param {{ dataset: any, cardId: string, pageIndex: number, totalPages: number, skinId?: 'night' | 'swiss', zh?: boolean, showRegions?: boolean, preview?: boolean }} opts
 */
export function renderRecapCardCanvas({
  dataset,
  cardId,
  pageIndex,
  totalPages,
  skinId = 'night',
  zh = true,
  showRegions = true,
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
      drawCoverCard(ctx, skin, dataset, { zh, yearLabel });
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
