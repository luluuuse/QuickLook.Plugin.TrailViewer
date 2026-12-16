// Lazy-loaded Annual Trail Recap studio modal (Phase 1 offline MVP).
// Handles preview carousel, year/skin/privacy controls, and single/batch PNG export.

import { buildRecapDataset, extractRecapTrack } from './recap-analysis.js';
import {
  applySavedTrackNames,
  resolveOnlinePeaksForTracks,
  saveCustomName,
} from './recap-geocode.js';
import { buildRecapCards, renderRecapCardCanvas } from './recap-render.js';

const RECAP_CSS_ID = 'recap-stylesheet';
const CLOSE_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>';
const PREV_ICON = '<svg viewBox="0 0 16 16" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3.5L5.5 8 10 12.5"/></svg>';
const NEXT_ICON = '<svg viewBox="0 0 16 16" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3.5L10.5 8 6 12.5"/></svg>';

let activeClose = null;

function ensureRecapCss() {
  if (document.getElementById(RECAP_CSS_ID)) return Promise.resolve();
  return new Promise((resolve) => {
    const link = document.createElement('link');
    link.id = RECAP_CSS_ID;
    link.rel = 'stylesheet';
    link.href = 'css/recap.css';
    link.addEventListener('load', () => resolve(), { once: true });
    link.addEventListener('error', () => resolve(), { once: true });
    document.head.append(link);
  });
}

function base64Of(bytes) {
  let text = '';
  const step = 0x8000;
  for (let index = 0; index < bytes.length; index += step) {
    text += String.fromCharCode.apply(null, bytes.subarray(index, index + step));
  }
  return btoa(text);
}

function postChunkedPng(post, bytes, fileName) {
  const data = base64Of(bytes);
  const chunk = 1 << 18;
  const chunks = Math.ceil(data.length / chunk);
  const id = `recap-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  post(`export\t${id}\t${chunks}\t${encodeURIComponent(fileName)}`);
  for (let index = 0, offset = 0; offset < data.length; index += 1, offset += chunk) {
    post(`exportchunk\t${id}\t${index}\t${chunks}\t${data.slice(offset, offset + chunk)}`);
  }
  post(`exportdone\t${id}\t${chunks}`);
  return id;
}

function triggerBrowserDownload(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.append(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 1000);
}

function canvasToPngBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to encode PNG'));
    }, 'image/png');
  });
}

function pickInitialYear(extracted) {
  const yearCounts = new Map();
  for (const tr of extracted) {
    if (Number.isInteger(tr.year)) {
      yearCounts.set(tr.year, (yearCounts.get(tr.year) || 0) + 1);
    }
  }
  if (yearCounts.size === 0) return 'all';
  if (yearCounts.size === 1) return [...yearCounts.keys()][0];
  let bestYear = 'all';
  let bestCount = 0;
  for (const [y, c] of yearCounts.entries()) {
    if (c > bestCount || (c === bestCount && typeof bestYear === 'number' && y > bestYear)) {
      bestYear = y;
      bestCount = c;
    }
  }
  return bestCount >= 3 ? bestYear : 'all';
}

function makeExportFileName(year, index, cardId, skinId) {
  const yearTag = year === 'all' ? 'all' : String(year);
  const idx = String(index + 1).padStart(2, '0');
  return `TrailRecap-${yearTag}-${idx}-${cardId}-${skinId}.png`;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

/**
 * Open the fullscreen Annual Trail Recap studio modal.
 * @param {{ tracks: any[], zh: boolean, t: (key: string, vars?: any) => string, post?: (msg: string) => void, showToast?: (msg: string, ms?: number) => void }} opts
 */
export async function openRecapStudio({
  tracks,
  zh,
  t,
  post = null,
  showToast = null,
}) {
  if (typeof activeClose === 'function') {
    activeClose();
    activeClose = null;
  }

  await ensureRecapCss();

  const extracted = (Array.isArray(tracks) ? tracks : [])
    .map((item, idx) => extractRecapTrack(item, idx))
    .filter(Boolean);

  if (extracted.length === 0) {
    showToast?.(t('recap.empty'), 3000);
    return;
  }

  // Apply persisted custom names and cached online peak resolutions before initial render
  applySavedTrackNames(extracted);

  let selectedYear = pickInitialYear(extracted);
  /** @type {'night' | 'swiss'} */
  let skinId = 'night';
  let showRegions = true;
  let activeIndex = 0;
  let exporting = false;
  let resolvingPeaks = false;
  let editorOpen = false;

  let dataset = buildRecapDataset(extracted, { year: selectedYear });
  let cards = buildRecapCards(dataset, zh);

  /** @type {Map<string, HTMLCanvasElement>} */
  const previewCache = new Map();

  const backdrop = createEl('div', 'recap-backdrop');
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', t('recap.title'));

  const modal = createEl('div', 'recap-modal');

  // --- Header ---
  const header = createEl('div', 'recap-header');
  const titleWrap = createEl('div', 'recap-title-wrap');
  const titleEl = createEl('h2', 'recap-title', t('recap.title'));
  const metaEl = createEl('span', 'recap-meta');
  titleWrap.append(titleEl, metaEl);

  const controls = createEl('div', 'recap-controls');
  const yearGroup = createEl('div', 'recap-seg');
  const skinGroup = createEl('div', 'recap-seg');

  const regionBtn = createEl('button', 'recap-toggle-btn');
  regionBtn.type = 'button';

  const smartPeakBtn = createEl('button', 'recap-toggle-btn', `⛰ ${t('recap.smartPeak')}`);
  smartPeakBtn.type = 'button';
  smartPeakBtn.title = t('recap.smartPeakTitle');

  const editNamesBtn = createEl('button', 'recap-toggle-btn', `✎ ${t('recap.editNames')}`);
  editNamesBtn.type = 'button';
  editNamesBtn.title = t('recap.editNamesTitle');

  const closeBtn = createEl('button', 'recap-close-btn');
  closeBtn.type = 'button';
  closeBtn.innerHTML = CLOSE_ICON;
  closeBtn.title = t('recap.close');
  closeBtn.setAttribute('aria-label', t('recap.close'));

  controls.append(yearGroup, skinGroup, regionBtn, smartPeakBtn, editNamesBtn, closeBtn);
  header.append(titleWrap, controls);

  // --- Stage ---
  const stage = createEl('div', 'recap-stage');
  const prevBtn = createEl('button', 'recap-nav-btn recap-nav-prev');
  prevBtn.type = 'button';
  prevBtn.innerHTML = PREV_ICON;
  prevBtn.title = t('recap.prev');
  prevBtn.setAttribute('aria-label', t('recap.prev'));

  const canvasFrame = createEl('div', 'recap-canvas-frame');
  const stageCanvas = document.createElement('canvas');
  stageCanvas.className = 'recap-stage-canvas';
  stageCanvas.width = 540;
  stageCanvas.height = 960;
  canvasFrame.append(stageCanvas);

  const nextBtn = createEl('button', 'recap-nav-btn recap-nav-next');
  nextBtn.type = 'button';
  nextBtn.innerHTML = NEXT_ICON;
  nextBtn.title = t('recap.next');
  nextBtn.setAttribute('aria-label', t('recap.next'));

  // Inline Name Editor Drawer (hidden by default)
  const nameEditor = createEl('div', 'recap-name-editor');
  nameEditor.hidden = true;
  const nameEditorHead = createEl('div', 'recap-name-editor-head');
  const nameEditorTitle = createEl('span', 'recap-name-editor-title', t('recap.editNamesHeading'));
  const nameEditorDone = createEl('button', 'recap-btn recap-btn-primary', t('recap.editNamesDone'));
  nameEditorDone.type = 'button';
  nameEditorHead.append(nameEditorTitle, nameEditorDone);
  const nameEditorList = createEl('div', 'recap-name-editor-list');
  nameEditor.append(nameEditorHead, nameEditorList);

  stage.append(prevBtn, canvasFrame, nextBtn, nameEditor);

  // --- Footer (thumbnails + export actions) ---
  const footer = createEl('div', 'recap-footer');
  const thumbsWrap = createEl('div', 'recap-thumbs');

  const actions = createEl('div', 'recap-actions');
  const pageInfo = createEl('span', 'recap-page-info');
  const saveOneBtn = createEl('button', 'recap-btn recap-btn-secondary', t('recap.saveOne'));
  saveOneBtn.type = 'button';
  const saveAllBtn = createEl('button', 'recap-btn recap-btn-primary');
  saveAllBtn.type = 'button';
  actions.append(pageInfo, saveOneBtn, saveAllBtn);

  footer.append(thumbsWrap, actions);
  modal.append(header, stage, footer);
  backdrop.append(modal);
  document.body.append(backdrop);

  function getPreviewCanvas(idx) {
    const card = cards[idx];
    if (!card) return null;
    const key = `${selectedYear}|${skinId}|${showRegions ? '1' : '0'}|${card.id}|${idx}/${cards.length}`;
    let cached = previewCache.get(key);
    if (!cached) {
      cached = renderRecapCardCanvas({
        dataset,
        cardId: card.id,
        pageIndex: idx,
        totalPages: cards.length,
        skinId,
        zh,
        showRegions,
        preview: true,
      });
      previewCache.set(key, cached);
    }
    return cached;
  }

  function renderStage() {
    if (activeIndex < 0) activeIndex = 0;
    if (activeIndex >= cards.length) activeIndex = cards.length - 1;
    const src = getPreviewCanvas(activeIndex);
    const ctx = stageCanvas.getContext('2d');
    if (src && ctx) {
      ctx.clearRect(0, 0, stageCanvas.width, stageCanvas.height);
      ctx.drawImage(src, 0, 0, stageCanvas.width, stageCanvas.height);
    }
    const card = cards[activeIndex];
    pageInfo.textContent = `${activeIndex + 1} / ${cards.length} · ${card?.label || ''}`;
    prevBtn.disabled = activeIndex <= 0;
    nextBtn.disabled = activeIndex >= cards.length - 1;

    const thumbButtons = thumbsWrap.querySelectorAll('.recap-thumb');
    thumbButtons.forEach((btn, idx) => {
      btn.classList.toggle('is-active', idx === activeIndex);
      btn.setAttribute('aria-current', idx === activeIndex ? 'true' : 'false');
    });
  }

  function renderThumbs() {
    thumbsWrap.replaceChildren();
    cards.forEach((card, idx) => {
      const btn = createEl('button', 'recap-thumb');
      btn.type = 'button';
      btn.title = card.label;
      const mini = document.createElement('canvas');
      mini.className = 'recap-thumb-canvas';
      mini.width = 54;
      mini.height = 96;
      const src = getPreviewCanvas(idx);
      const ctx = mini.getContext('2d');
      if (src && ctx) {
        ctx.drawImage(src, 0, 0, mini.width, mini.height);
      }
      const label = createEl('span', 'recap-thumb-label', card.label);
      btn.append(mini, label);
      btn.addEventListener('click', () => {
        activeIndex = idx;
        renderStage();
      });
      thumbsWrap.append(btn);
    });
  }

  function renderControls() {
    metaEl.textContent = t('recap.meta', {
      tracks: dataset.trackCount,
      trips: dataset.tripCount,
    });

    // Year pills
    yearGroup.replaceChildren();
    const yearOptions = [
      ...dataset.availableYears.slice(0, 4).map((y) => ({ value: y, label: String(y) })),
      { value: 'all', label: t('recap.yearAll') },
    ];
    for (const opt of yearOptions) {
      const btn = createEl('button', 'recap-seg-btn', opt.label);
      btn.type = 'button';
      btn.classList.toggle('is-active', selectedYear === opt.value);
      btn.addEventListener('click', () => {
        if (selectedYear === opt.value) return;
        selectedYear = opt.value;
        rebuildDataset();
      });
      yearGroup.append(btn);
    }

    // Skin pills
    skinGroup.replaceChildren();
    const skins = [
      { id: /** @type {'night'} */ ('night'), label: t('recap.skinNight') },
      { id: /** @type {'swiss'} */ ('swiss'), label: t('recap.skinSwiss') },
    ];
    for (const s of skins) {
      const btn = createEl('button', 'recap-seg-btn', s.label);
      btn.type = 'button';
      btn.classList.toggle('is-active', skinId === s.id);
      btn.addEventListener('click', () => {
        if (skinId === s.id) return;
        skinId = s.id;
        previewCache.clear();
        renderControls();
        renderThumbs();
        renderStage();
      });
      skinGroup.append(btn);
    }

    regionBtn.textContent = showRegions ? t('recap.regionShown') : t('recap.regionHidden');
    regionBtn.classList.toggle('is-active', showRegions);
    regionBtn.setAttribute('aria-pressed', String(showRegions));

    if (!exporting) {
      saveAllBtn.textContent = t('recap.saveAll', { count: cards.length });
    }
  }

  function sourceLabel(src) {
    switch (src) {
      case 'custom': return t('recap.srcCustom');
      case 'online': return t('recap.srcOnline');
      case 'waypoint': return t('recap.srcWaypoint');
      case 'peak': return t('recap.srcPeak');
      case 'cluster': return t('recap.srcCluster');
      case 'title': return t('recap.srcTitle');
      default: return t('recap.srcFallback');
    }
  }

  function renderNameEditorList() {
    nameEditorList.replaceChildren();
    const list = dataset.chronologicalTracks?.length ? dataset.chronologicalTracks : dataset.tracks;
    list.forEach((tr, idx) => {
      const row = createEl('div', 'recap-name-row');
      const num = createEl('span', 'recap-name-idx', String(idx + 1).padStart(2, '0'));
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'recap-name-input';
      input.value = zh ? (tr.smartNameZh || tr.name) : (tr.smartNameEn || tr.name);
      input.placeholder = tr.name;
      const badge = createEl('span', `recap-name-badge is-${tr.nameSource || 'fallback'}`, sourceLabel(tr.nameSource));
      const meta = createEl(
        'span',
        'recap-name-meta',
        `${(tr.distanceMeters / 1000).toFixed(1)}km${tr.maxEle ? ` · ${tr.maxEle}m` : ''}`,
      );

      input.addEventListener('change', () => {
        const val = input.value.trim();
        saveCustomName(tr.fingerprint, val);
        applySavedTrackNames(extracted);
        rebuildDataset();
        if (editorOpen) renderNameEditorList();
      });

      row.append(num, input, badge, meta);
      nameEditorList.append(row);
    });
  }

  async function handleResolveOnlinePeaks() {
    if (resolvingPeaks) return;
    resolvingPeaks = true;
    smartPeakBtn.disabled = true;
    smartPeakBtn.textContent = `⛰ ${t('recap.smartPeakLoading')}`;
    try {
      const res = await resolveOnlinePeaksForTracks(extracted);
      rebuildDataset();
      if (editorOpen) renderNameEditorList();
      if (res.attemptedCount === 0) {
        showToast?.(t('recap.smartPeakNone'), 2800);
      } else if (res.resolvedCount > 0) {
        showToast?.(t('recap.smartPeakDone', { count: res.resolvedCount }), 3200);
      } else {
        showToast?.(t('recap.smartPeakNoMatch'), 3200);
      }
    } catch {
      showToast?.(t('recap.smartPeakNoMatch'), 3200);
    } finally {
      resolvingPeaks = false;
      smartPeakBtn.disabled = false;
      smartPeakBtn.textContent = `⛰ ${t('recap.smartPeak')}`;
    }
  }

  function rebuildDataset() {
    applySavedTrackNames(extracted);
    dataset = buildRecapDataset(extracted, { year: selectedYear });
    const prevId = cards[activeIndex]?.id;
    cards = buildRecapCards(dataset, zh);
    const nextIdx = cards.findIndex((c) => c.id === prevId);
    activeIndex = nextIdx >= 0 ? nextIdx : 0;
    previewCache.clear();
    renderControls();
    renderThumbs();
    renderStage();
  }

  async function exportCardAt(idx) {
    const card = cards[idx];
    if (!card) return;
    const fullCanvas = renderRecapCardCanvas({
      dataset,
      cardId: card.id,
      pageIndex: idx,
      totalPages: cards.length,
      skinId,
      zh,
      showRegions,
      preview: false,
    });
    const blob = await canvasToPngBlob(fullCanvas);
    const fileName = makeExportFileName(dataset.activeYear, idx, card.id, skinId);
    if (window.chrome?.webview && typeof post === 'function') {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      postChunkedPng(post, bytes, fileName);
    } else {
      triggerBrowserDownload(blob, fileName);
    }
  }

  async function handleSaveOne() {
    if (exporting) return;
    exporting = true;
    saveOneBtn.disabled = true;
    saveAllBtn.disabled = true;
    try {
      await exportCardAt(activeIndex);
      showToast?.(t('recap.savedOne'), 2800);
    } catch (err) {
      showToast?.(t('recap.exportFailed', { detail: err?.message || String(err) }), 4000);
    } finally {
      exporting = false;
      saveOneBtn.disabled = false;
      saveAllBtn.disabled = false;
    }
  }

  async function handleSaveAll() {
    if (exporting) return;
    exporting = true;
    saveOneBtn.disabled = true;
    saveAllBtn.disabled = true;
    try {
      const total = cards.length;
      for (let i = 0; i < total; i++) {
        saveAllBtn.textContent = t('recap.savingProgress', { current: i + 1, total });
        await exportCardAt(i);
        if (i < total - 1) await sleep(140);
      }
      showToast?.(t('recap.savedAll', { count: total }), 3600);
    } catch (err) {
      showToast?.(t('recap.exportFailed', { detail: err?.message || String(err) }), 4000);
    } finally {
      exporting = false;
      saveOneBtn.disabled = false;
      saveAllBtn.disabled = false;
      saveAllBtn.textContent = t('recap.saveAll', { count: cards.length });
    }
  }

  function closeModal() {
    document.removeEventListener('keydown', onKeyDown);
    backdrop.remove();
    previewCache.clear();
    if (activeClose === closeModal) activeClose = null;
  }

  function onKeyDown(ev) {
    const targetTag = ev.target && /** @type {HTMLElement} */ (ev.target).tagName;
    if (targetTag === 'INPUT' || targetTag === 'TEXTAREA') {
      if (ev.key === 'Escape') {
        editorOpen = false;
        nameEditor.hidden = true;
        editNamesBtn.classList.remove('is-active');
        ev.preventDefault();
      }
      return;
    }
    if (ev.key === 'ArrowLeft') {
      if (activeIndex > 0) {
        activeIndex -= 1;
        renderStage();
      }
      ev.preventDefault();
    } else if (ev.key === 'ArrowRight') {
      if (activeIndex < cards.length - 1) {
        activeIndex += 1;
        renderStage();
      }
      ev.preventDefault();
    } else if (ev.key === 'Escape') {
      if (editorOpen) {
        editorOpen = false;
        nameEditor.hidden = true;
        editNamesBtn.classList.remove('is-active');
      } else {
        closeModal();
      }
      ev.preventDefault();
    }
  }

  smartPeakBtn.addEventListener('click', () => { void handleResolveOnlinePeaks(); });

  editNamesBtn.addEventListener('click', () => {
    editorOpen = !editorOpen;
    nameEditor.hidden = !editorOpen;
    editNamesBtn.classList.toggle('is-active', editorOpen);
    if (editorOpen) renderNameEditorList();
  });

  nameEditorDone.addEventListener('click', () => {
    editorOpen = false;
    nameEditor.hidden = true;
    editNamesBtn.classList.remove('is-active');
  });

  regionBtn.addEventListener('click', () => {
    showRegions = !showRegions;
    previewCache.clear();
    renderControls();
    renderThumbs();
    renderStage();
  });

  prevBtn.addEventListener('click', () => {
    if (activeIndex > 0) {
      activeIndex -= 1;
      renderStage();
    }
  });

  nextBtn.addEventListener('click', () => {
    if (activeIndex < cards.length - 1) {
      activeIndex += 1;
      renderStage();
    }
  });

  saveOneBtn.addEventListener('click', () => { void handleSaveOne(); });
  saveAllBtn.addEventListener('click', () => { void handleSaveAll(); });
  closeBtn.addEventListener('click', closeModal);
  backdrop.addEventListener('click', (ev) => {
    if (ev.target === backdrop) closeModal();
  });

  document.addEventListener('keydown', onKeyDown);
  activeClose = closeModal;

  renderControls();
  renderThumbs();
  renderStage();
}
