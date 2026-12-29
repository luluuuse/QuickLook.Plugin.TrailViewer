// High-craft 9:16 (1080x1920) Canvas 2D poster renderer dispatcher for Annual Trail Recap.
import { FULL_H, FULL_W, RECAP_FULL_H, RECAP_FULL_W, SKINS, clearRecapRenderCaches, drawHeaderFooter } from './recap-render-core.js?v=aa8ce130';
import { drawCoverCard, drawDistanceCard, drawElevationCard, drawRhythmCard } from './recap-render-atlas.js?v=aa8ce130';
import { drawHardestCard, drawSolarCard, ensureHardestTrackDem } from './recap-render-terrain.js?v=aa8ce130';
import { drawHeartCard, drawPersonaCard } from './recap-render-bio.js?v=aa8ce130';

export { RECAP_FULL_W, RECAP_FULL_H, clearRecapRenderCaches, ensureHardestTrackDem };

export function buildRecapCards(ds, zh = true) {
  const cards = [
    { id: 'cover', tag: zh ? '01 · 封面' : '01 · ATLAS', shortTitle: zh ? '封面' : 'ATLAS', enSub: 'ATLAS', label: zh ? '年度封面' : 'Cover' },
    { id: 'distance', tag: zh ? '02 · 版图' : '02 · FOOTPRINT', shortTitle: zh ? '版图' : 'FOOTPRINT', enSub: 'FOOTPRINT', label: zh ? '轨迹版图' : 'Footprint' },
    { id: 'elevation', tag: zh ? '03 · 海拔' : '03 · ELEVATION', shortTitle: zh ? '海拔' : 'ELEVATION', enSub: 'ELEVATION', label: zh ? '海拔爬升' : 'Elevation' },
    { id: 'rhythm', tag: zh ? '04 · 四季' : '04 · SEASONS', shortTitle: zh ? '四季' : 'SEASONS', enSub: 'SEASONS', label: zh ? '四季节律' : 'Rhythm' },
    { id: 'hardest', tag: zh ? '05 · 巅峰' : '05 · PEAK', shortTitle: zh ? '巅峰' : 'PEAK', enSub: 'PEAK', label: zh ? '巅峰一役' : 'Hardest' },
    { id: 'solar', tag: zh ? '06 · 昼夜' : '06 · SOLAR', shortTitle: zh ? '昼夜' : 'SOLAR', enSub: 'SOLAR', label: zh ? '昼夜时段' : 'Day/Night' },
  ];
  if (ds?.hrStats?.hasHr) {
    cards.push({ id: 'heart', tag: zh ? '07 · 心率' : '07 · PULSE', shortTitle: zh ? '心率' : 'PULSE', enSub: 'PULSE', label: zh ? '心率记录' : 'Heart' });
  }
  cards.push({ id: 'persona', tag: zh ? '08 · 画像' : '08 · PROFILE', shortTitle: zh ? '画像' : 'PROFILE', enSub: 'PROFILE', label: zh ? '徒步画像' : 'Profile' });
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
  const resolvedIdx = Math.max(0, cards.findIndex((c) => c.id === cardId));
  const cardMeta = cards[resolvedIdx] || cards[0];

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
    shortTitle: cardMeta.shortTitle,
    enSub: cardMeta.enSub,
    pageIndex: resolvedIdx,
    totalPages: cards.length,
    yearLabel,
    zh,
    tracks: dataset.tracks,
    cardId,
  });

  ctx.restore();
  return canvas;
}

