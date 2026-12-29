// Recap poster renderers: Heart Rate LED Matrix and Persona Mountain DNA.
import { FEET_PER_METER, isImperial } from './format.js?v=f794fad3';
import {
  fmtDist,
  fmtEle,
  fmtEleShort,
  FULL_W,
  FONT_SANS,
  FONT_MONO,
  trackTitle,
  fmtClockHour,
  fmtDateShort,
  drawRoundedRect,
  drawCardPanel,
  truncateText,
  truncateTrackTitle,
  drawTopoBackground,
  fillTrackedText,
  fillAutoSpacedText,
  wrapBalancedText,
} from './recap-render-core.js?v=f794fad3';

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

function drawHeartCard(ctx, skin, ds, { zh, privacyMode = false }) {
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
  drawCardPanel(ctx, skin, padX, panelY, panelW, panelH, 24, {
    strong: true,
    fill: skin.isGlass ? 'rgba(6, 12, 22, 0.46)' : screenBg,
  });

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
    zh ? `${hr.trackCount}/${ds.trackCount} 趟含心率` : `${hr.trackCount}/${ds.trackCount} ${ds.trackCount === 1 ? 'track' : 'tracks'}`,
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
  if (hr.maxHrTrack?.dayKey || hr.maxHrTrack?.startTime) {
    const dStr = fmtDateShort(hr.maxHrTrack.dayKey, zh, hr.maxHrTrack.startTime, privacyMode);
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
  drawCardPanel(ctx, skin, padX, zCardY, contentW, zCardH, 26);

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
  drawCardPanel(ctx, skin, padX, tCardY, contentW, tCardH, 26);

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
    const title = truncateTrackTitle(ctx, trackTitle(tr, zh), 342);
    ctx.font = `700 26px ${FONT_SANS}`;
    ctx.fillStyle = entry.isPeak ? skin.danger : skin.ink;
    ctx.fillText(title, padX + 32, rowTop + 46);

    const subText = [
      fmtDateShort(tr.dayKey, zh, tr.startTime, privacyMode),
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
    drawCardPanel(ctx, skin, cx, sY, sW, sH, 24, { strong: true });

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
  drawCardPanel(ctx, skin, dnaX, dnaY, dnaW, dnaH, 26, {
    fill: skin.isGlass ? null : solidBg,
  });
  drawRoundedRect(ctx, dnaX, dnaY, dnaW, dnaH, 26);
  ctx.clip();

  const ordered = (ds.chronologicalTracks?.length ? ds.chronologicalTracks : ds.tracks || []).filter(Boolean);
  const totalDistStr = fmtDist(ds.totalDistanceMeters || 0);
  const heroHardColor = isNavy ? '#FB5B7A' : (isNight ? '#fb7185' : '#e84a27');
  const heroHighColor = isNavy ? '#F5A623' : (isNight ? '#fbbf24' : '#d97706');

  // Header & sub-caption inside the Mountain DNA card
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `700 20px ${zh ? FONT_SANS : FONT_MONO}`;
  ctx.fillStyle = skin.ink;
  ctx.fillText(
    zh ? `${ordered.length} 条年度山脊轮廓` : `${ordered.length} ANNUAL ${ordered.length === 1 ? 'RIDGELINE' : 'RIDGELINES'}`,
    dnaX + 30,
    dnaY + 42,
  );
  ctx.font = `500 13px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkMute;
  ctx.fillText(
    zh
      ? '弧宽对应里程 · 峰高对应海拔'
      : 'ARC WIDTH = DISTANCE · PEAK HEIGHT = ELEVATION',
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
    const dayKeyMonth = typeof tr.dayKey === 'string' && /^\d{4}-(\d{2})-\d{2}$/.test(tr.dayKey)
      ? Number(tr.dayKey.slice(5, 7)) - 1
      : -1;
    const m = Number.isFinite(tr.month)
      ? tr.month
      : (dayKeyMonth >= 0 ? dayKeyMonth : (tr.startTime instanceof Date ? tr.startTime.getMonth() : -1));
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
    ? ['春', '夏', '秋', '冬']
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
    zh ? `${ordered.length} 条轨迹 · +${totalAscStr}` : `${ordered.length} ${ordered.length === 1 ? 'TRACK' : 'TRACKS'} · +${totalAscStr.toUpperCase()}`,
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
  drawCardPanel(ctx, skin, midX, midY, midW, midH, 26, {
    fill: skin.isGlass ? null : solidBg,
  });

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
  fillTrackedText(ctx, truncateText(ctx, zh ? p.zhTitle : p.enTitle, leftMaxW), leftPad, midY + 144, -1.2);

  ctx.font = `500 22px ${FONT_SANS}`;
  ctx.fillStyle = skin.inkSoft;
  const subLines = wrapBalancedText(ctx, zh ? p.zhSub : p.enSub, leftMaxW).slice(0, 2);
  subLines.forEach((line, idx) => {
    fillAutoSpacedText(ctx, line, leftPad, midY + 194 + idx * 32);
  });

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
    if (skin.isGlass) {
      const pillGrad = ctx.createLinearGradient(tagX, tagY, tagX, tagY + tagH);
      pillGrad.addColorStop(0, 'rgba(255, 255, 255, 0.14)');
      pillGrad.addColorStop(1, 'rgba(130, 210, 255, 0.06)');
      ctx.fillStyle = pillGrad;
      ctx.fill();
      const pillRim = ctx.createLinearGradient(tagX, tagY, tagX + tw, tagY + tagH);
      pillRim.addColorStop(0, 'rgba(255, 255, 255, 0.44)');
      pillRim.addColorStop(1, 'rgba(160, 224, 255, 0.20)');
      ctx.strokeStyle = pillRim;
      ctx.lineWidth = 1.2;
      ctx.stroke();
    } else {
      ctx.fillStyle = isNight ? 'rgba(255, 255, 255, 0.06)' : 'rgba(232, 241, 248, 0.72)';
      ctx.fill();
      ctx.strokeStyle = isNight ? skin.cardBorder : 'rgba(34, 74, 110, 0.28)';
      ctx.lineWidth = isNight ? 1.1 : 1.25;
      ctx.stroke();
    }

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
  drawCardPanel(ctx, skin, lX, lY, lW, lH, 24, {
    fill: skin.isGlass ? null : solidBg,
  });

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
export { drawHeartCard, drawPersonaCard };
