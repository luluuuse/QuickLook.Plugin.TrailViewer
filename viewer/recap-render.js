// High-craft 9:16 (1080x1920) Canvas 2D poster renderer dispatcher for Annual Trail Recap.
import { FULL_H, FULL_W, RECAP_FULL_H, RECAP_FULL_W, SKINS, clearRecapRenderCaches, drawHeaderFooter } from './recap-render-core.js';
import { drawCoverCard, drawDistanceCard, drawElevationCard, drawRhythmCard } from './recap-render-atlas.js';
import { drawHardestCard, drawSolarCard, ensureHardestTrackDem } from './recap-render-terrain.js';
import { drawHeartCard, drawPersonaCard } from './recap-render-bio.js';

export { RECAP_FULL_W, RECAP_FULL_H, clearRecapRenderCaches, ensureHardestTrackDem };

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
 * @param {{ dataset: any, cardId: string, pageIndex: number, totalPages: number, skinId?: 'night' | 'swiss' | 'navy' | 'glass', zh?: boolean, showRegions?: boolean, coverLabelMode?: 'date' | 'clean' | 'name', preview?: boolean, previewScale?: number }} opts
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

  const privacyMode = !showRegions;
  switch (cardId) {
    case 'cover':
      drawCoverCard(ctx, skin, dataset, { zh, yearLabel, coverLabelMode, privacyMode });
      break;
    case 'distance':
      drawDistanceCard(ctx, skin, dataset, { zh, showRegions });
      break;
    case 'elevation':
      drawElevationCard(ctx, skin, dataset, { zh, privacyMode });
      break;
    case 'rhythm':
      drawRhythmCard(ctx, skin, dataset, { zh, privacyMode });
      break;
    case 'hardest':
      drawHardestCard(ctx, skin, dataset, { zh, privacyMode });
      break;
    case 'solar':
      drawSolarCard(ctx, skin, dataset, { zh, privacyMode });
      break;
    case 'heart':
      drawHeartCard(ctx, skin, dataset, { zh, privacyMode });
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

