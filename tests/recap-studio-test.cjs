// Annual Trail Recap Studio E2E: multi-track trigger (8 tracks across 2 years), all 4 skins,
// long route name truncation, year switching/filtering, slide & lightbox interactions, and PNG export.
const fs = require('fs');
const path = require('path');
const { launchBrowser, waitForLayout } = require('./support/browser.cjs');
const { createChecker } = require('./support/assertions.cjs');
const { createArtifacts } = require('./support/artifacts.cjs');
const { startStaticServer } = require('./support/server.cjs');
const {
  attachErrorWatchers,
  buildSyntheticGpx,
  mockExternalRequests,
  parsePngHeader,
} = require('./support/page-helpers.cjs');

const root = path.resolve(__dirname, '..');
const { check, failures, finish } = createChecker('recap-studio');
const artifacts = createArtifacts('recap-studio');
const screenshotDir = process.env.SCREENSHOT_DIR ? path.resolve(process.env.SCREENSHOT_DIR) : null;

// 8 realistic hiking tracks: 6 in 2025 + 2 in 2024 (including ultra-long Chinese & English route names).
const TRACK_SPECS = [
  {
    fileName: '2025-03-16-贡嘎西南坡子梅垭口冷嘎措泉华滩超长景观徒步穿越经典路线D1.gpx',
    name: '贡嘎西南坡子梅垭口冷嘎措泉华滩超长景观徒步穿越经典路线D1',
    startIso: '2025-03-16T00:30:00Z',
    lat: 29.55,
    lon: 101.66,
    spanLat: 0.062,
    spanLon: 0.072,
    baseEle: 3650,
    climbEle: 920,
    durationSec: 16200,
    hrBase: 142,
    shape: 'ridge',
  },
  {
    fileName: '2025-04-20-UltraLongAlpineGlacierRidgeSummitTraverseWithNorthColLoop-D2.gpx',
    name: 'UltraLongAlpineGlacierRidgeSummitTraverseWithNorthColLoop-D2',
    startIso: '2025-04-20T01:00:00Z',
    lat: 31.12,
    lon: 102.92,
    spanLat: 0.055,
    spanLon: 0.064,
    baseEle: 2800,
    climbEle: 1120,
    durationSec: 15600,
    hrBase: 138,
    shape: 'loop',
  },
  {
    fileName: '2025-06-08-武功山发云界绝望坡金顶经典反穿大环线.gpx',
    name: '武功山发云界绝望坡金顶经典反穿大环线',
    startIso: '2025-06-08T00:15:00Z',
    lat: 27.46,
    lon: 114.18,
    spanLat: 0.074,
    spanLon: 0.082,
    baseEle: 980,
    climbEle: 1260,
    durationSec: 19800,
    hrBase: 146,
    shape: 'ridge',
  },
  {
    fileName: '2025-08-12-太白山鳌太南坡大爷海拔仙台云海穿越.gpx',
    name: '太白山鳌太南坡大爷海拔仙台云海穿越',
    startIso: '2025-08-12T22:30:00Z',
    lat: 33.96,
    lon: 107.76,
    spanLat: 0.052,
    spanLon: 0.068,
    baseEle: 2450,
    climbEle: 1340,
    durationSec: 18400,
    hrBase: 144,
    shape: 'outback',
  },
  {
    fileName: '2025-10-03-雨崩神瀑冰湖尼农大峡谷秋色连穿.gpx',
    name: '雨崩神瀑冰湖尼农大峡谷秋色连穿',
    startIso: '2025-10-03T01:10:00Z',
    lat: 28.40,
    lon: 98.81,
    spanLat: 0.058,
    spanLon: 0.061,
    baseEle: 3020,
    climbEle: 890,
    durationSec: 15200,
    hrBase: 135,
    shape: 'loop',
  },
  {
    fileName: '2025-11-15-莫干山竹海古道碧坞龙潭环线.gpx',
    name: '莫干山竹海古道碧坞龙潭环线',
    startIso: '2025-11-15T01:30:00Z',
    lat: 30.61,
    lon: 119.86,
    spanLat: 0.044,
    spanLon: 0.052,
    baseEle: 240,
    climbEle: 560,
    durationSec: 11200,
    hrBase: 129,
    shape: 'loop',
  },
  {
    fileName: '2024-05-04-四姑娘山长坪沟木骡子经典徒步.gpx',
    name: '四姑娘山长坪沟木骡子经典徒步',
    startIso: '2024-05-04T01:00:00Z',
    lat: 31.02,
    lon: 102.86,
    spanLat: 0.054,
    spanLon: 0.058,
    baseEle: 3320,
    climbEle: 740,
    durationSec: 14400,
    hrBase: 136,
    shape: 'outback',
  },
  {
    fileName: '2024-09-22-喀纳斯禾木小黑湖秋日重装穿越.gpx',
    name: '喀纳斯禾木小黑湖秋日重装穿越',
    startIso: '2024-09-22T02:00:00Z',
    lat: 48.62,
    lon: 87.38,
    spanLat: 0.064,
    spanLon: 0.074,
    baseEle: 1380,
    climbEle: 960,
    durationSec: 17100,
    hrBase: 140,
    shape: 'ridge',
  },
];

async function readCanvasSignature(page) {
  return page.evaluate(() => {
    const canvas = document.querySelector('.recap-stage-canvas');
    if (!(canvas instanceof HTMLCanvasElement) || canvas.width === 0 || canvas.height === 0) {
      return null;
    }
    const ctx = canvas.getContext('2d');
    const { width, height } = canvas;
    const { data } = ctx.getImageData(0, 0, width, height);
    const px = (x, y) => {
      const i = (Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))) * 4;
      return [data[i], data[i + 1], data[i + 2], data[i + 3]];
    };
    const topLeft = px(12, 12);
    const center = px(Math.round(width / 2), Math.round(height / 2));
    let sumLuma = 0;
    let hash = 2166136261;
    let samples = 0;
    for (let y = 8; y < height - 8; y += 17) {
      for (let x = 8; x < width - 8; x += 17) {
        const i = (y * width + x) * 4;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        sumLuma += 0.2126 * r + 0.7152 * g + 0.0722 * b;
        hash ^= ((r << 16) | (g << 8) | b);
        hash = Math.imul(hash, 16777619) >>> 0;
        samples += 1;
      }
    }
    return {
      width,
      height,
      topLeft,
      center,
      avgLuma: samples > 0 ? Number((sumLuma / samples).toFixed(1)) : 0,
      hash,
    };
  });
}

async function main() {
  const { server, base } = await startStaticServer(root);
  const browser = await launchBrowser();
  const context = await browser.newContext({
    viewport: { width: 1280, height: 840 },
    locale: 'zh-CN',
  });
  const page = await context.newPage();
  await artifacts.start(page);
  const watcher = await attachErrorWatchers(page);
  await mockExternalRequests(page);

  const primaryTrack = TRACK_SPECS[0];
  const compareTracks = TRACK_SPECS.slice(1);
  const primaryXml = buildSyntheticGpx(primaryTrack);

  // Serve primary synthetic track through a deterministic local route.
  await page.route((url) => url.pathname.endsWith('/recap-primary-track.gpx'), (route) => {
    route.fulfill({
      status: 200,
      contentType: 'application/gpx+xml; charset=utf-8',
      body: primaryXml,
    });
  });

  // Prepare WebView2 host mock so both streaming multi-track import AND chunked PNG export run end-to-end.
  const comparePayload = compareTracks.map((spec, idx) => ({
    name: spec.fileName,
    sourceId: `e2e-cmp-${idx + 1}`,
    base64: Buffer.from(buildSyntheticGpx(spec), 'utf8').toString('base64'),
  }));

  await page.addInitScript((tracks) => {
    const listeners = [];
    const exportsMap = new Map();
    window.__hostState = {
      recapStates: [],
      exports: [],
      rawMessages: [],
    };
    const emit = (data) => {
      for (const fn of listeners.slice()) {
        try { fn({ data }); } catch { /* ignore */ }
      }
    };
    window.chrome = window.chrome || {};
    window.chrome.webview = {
      addEventListener(type, fn) {
        if (type === 'message' && typeof fn === 'function') listeners.push(fn);
      },
      removeEventListener(type, fn) {
        if (type !== 'message') return;
        const idx = listeners.indexOf(fn);
        if (idx >= 0) listeners.splice(idx, 1);
      },
      postMessage(msg) {
        const text = String(msg || '');
        window.__hostState.rawMessages.push(text);
        const parts = text.split('\t');
        const cmd = parts[0];
        if (cmd === 'ready') {
          setTimeout(() => emit('hostReveal'), 0);
        } else if (cmd === 'recap-state') {
          window.__hostState.recapStates.push(parts[1]);
        } else if (cmd === 'track-import-read') {
          const id = parts[1];
          setTimeout(() => {
            tracks.forEach((tr, idx) => {
              emit(`trackImportChunk\t${id}\t0\t1\t${tr.base64}`);
              emit(`trackImportItem\t${id}\t${idx}\t${tracks.length}\t0\t${encodeURIComponent(tr.name)}\t${encodeURIComponent(tr.sourceId)}\t`);
            });
            emit(`trackImportResult\t${id}\t0\t${encodeURIComponent('__stream__')}\t`);
          }, 0);
        } else if (cmd === 'export') {
          exportsMap.set(parts[1], {
            id: parts[1],
            expectedChunks: Number(parts[2]),
            fileName: decodeURIComponent(parts[3] || ''),
            chunks: [],
          });
        } else if (cmd === 'exportchunk') {
          const entry = exportsMap.get(parts[1]);
          if (entry) entry.chunks[Number(parts[2])] = parts[4] || '';
        } else if (cmd === 'exportdone') {
          const entry = exportsMap.get(parts[1]);
          if (entry) {
            const base64 = entry.chunks.join('');
            window.__hostState.exports.push({
              id: entry.id,
              fileName: entry.fileName,
              expectedChunks: entry.expectedChunks,
              receivedChunks: entry.chunks.filter((c) => typeof c === 'string').length,
              base64Head: base64.slice(0, 48),
              base64Length: base64.length,
            });
            exportsMap.delete(parts[1]);
            setTimeout(() => emit(`overlayExported\t${encodeURIComponent(`C:\\Temp\\${entry.fileName}`)}`), 0);
          }
        }
      },
    };
  }, comparePayload);

  try {
    // 1. Open viewer with primary track and import 7 comparison tracks (8 total) via Toolbox -> Compare.
    await page.goto(`${base}/viewer/index.html?src=../tests/fixtures/recap-primary-track.gpx&lang=zh&layer=road.osm&theme=classic`);
    await page.waitForFunction(() => document.body.classList.contains('loaded'));
    await waitForLayout(page);

    await page.click('.toolbox-switch > button');
    await page.waitForSelector('#toolbox-panel:not([hidden]) [data-tool="compare"]');
    await page.click('[data-tool="compare"]');
    await page.waitForSelector('.compare-banner:not([hidden]) .compare-banner-recap');

    const bannerState = await page.evaluate(() => ({
      visible: document.querySelector('.compare-banner')?.hidden === false,
      recapBtnVisible: Boolean(document.querySelector('.compare-banner-recap')),
      countText: document.querySelector('.compare-banner-name')?.textContent || '',
    }));
    check('importing 7 comparison tracks shows compare banner with Annual Recap button',
      bannerState.visible && bannerState.recapBtnVisible && bannerState.countText.includes('7'),
      JSON.stringify(bannerState));

    // 2. Open Annual Recap Studio from compare banner.
    await page.click('.compare-banner-recap');
    await page.waitForSelector('.recap-backdrop .recap-modal .recap-stage-canvas');
    await page.waitForFunction(() => document.querySelectorAll('.recap-thumb').length >= 7);
    await waitForLayout(page);

    const openState = await page.evaluate(() => ({
      role: document.querySelector('.recap-backdrop')?.getAttribute('role'),
      skin: document.querySelector('.recap-stage')?.dataset.skin,
      sideYear: document.querySelector('.recap-side-year')?.textContent?.trim(),
      trackNum: Number(document.querySelector('.recap-side-num')?.textContent?.trim() || '0'),
      thumbCount: document.querySelectorAll('.recap-thumb').length,
      pageInfo: document.querySelector('.recap-page-info')?.textContent?.trim() || '',
      recapStates: window.__hostState.recapStates.slice(),
    }));
    check('Recap Studio opens with 2025 auto-selected (6 tracks) and full poster deck',
      openState.role === 'dialog'
        && openState.skin === 'night'
        && openState.sideYear === '2025'
        && openState.trackNum === 6
        && openState.thumbCount === 8
        && openState.recapStates.includes('1'),
      JSON.stringify(openState));

    // 3. Switch all 4 skins (night/dark, swiss/snow, navy/cobalt, glass) and verify DOM/canvas/tokens.
    if (screenshotDir) fs.mkdirSync(screenshotDir, { recursive: true });
    const skinResults = {};
    const expectedSkins = ['night', 'swiss', 'navy', 'glass'];
    for (const skin of expectedSkins) {
      await page.click(`.recap-skin-btn[data-skin="${skin}"]`);
      await page.waitForFunction((target) => document.querySelector('.recap-stage')?.dataset.skin === target, skin);
      await waitForLayout(page);

      const state = await page.evaluate((target) => {
        const stage = document.querySelector('.recap-stage');
        const btn = document.querySelector(`.recap-skin-btn[data-skin="${target}"]`);
        return {
          datasetSkin: stage?.dataset.skin,
          btnActive: btn?.classList.contains('is-active') === true,
          stageBg: stage ? getComputedStyle(stage).backgroundImage || getComputedStyle(stage).backgroundColor : '',
        };
      }, skin);
      const sig = await readCanvasSignature(page);
      skinResults[skin] = { ...state, sig };

      check(`skin "${skin}" activates button, sets stage dataset, and renders canvas`,
        state.datasetSkin === skin && state.btnActive && Boolean(sig && sig.width > 400 && sig.height > 800),
        JSON.stringify({ skin: state.datasetSkin, avgLuma: sig?.avgLuma, topLeft: sig?.topLeft }));

      if (screenshotDir) {
        await page.waitForFunction(() => {
          const thumbs = [...document.querySelectorAll('.recap-thumb-canvas')];
          return thumbs.length > 0 && thumbs.every((canvas) => {
            if (!(canvas instanceof HTMLCanvasElement) || canvas.width === 0 || canvas.height === 0) return false;
            const d = canvas.getContext('2d')?.getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1).data;
            return Boolean(d && d[3] > 0);
          });
        }, { timeout: 5000 }).catch(() => {});
        await page.screenshot({ path: path.join(screenshotDir, `recap-skin-${skin}.png`) });
      }
    }

    const uniqueHashes = new Set(expectedSkins.map((s) => skinResults[s].sig?.hash));
    check('all 4 skins render visually distinct canvases', uniqueHashes.size === 4,
      JSON.stringify(Object.fromEntries(expectedSkins.map((s) => [s, skinResults[s].sig?.avgLuma]))));
    check('snow (swiss) skin renders light paper backdrop while dark/cobalt/glass render dark backdrops',
      skinResults.swiss.sig.avgLuma > 180
        && skinResults.night.sig.avgLuma < 80
        && skinResults.navy.sig.avgLuma < 85
        && skinResults.glass.sig.avgLuma < 85,
      JSON.stringify({
        night: skinResults.night.sig.avgLuma,
        swiss: skinResults.swiss.sig.avgLuma,
        navy: skinResults.navy.sig.avgLuma,
        glass: skinResults.glass.sig.avgLuma,
      }));

    // Return to night skin for subsequent deterministic checks.
    await page.click('.recap-skin-btn[data-skin="night"]');
    await page.waitForFunction(() => document.querySelector('.recap-stage')?.dataset.skin === 'night');

    // 4. Long route name truncation: verify Canvas fillText stays bounded and preserves suffixes,
    //    and Edit Names workbench rows do not overflow or overlap horizontally.
    const canvasTruncation = await page.evaluate(async () => {
      const [{ buildRecapDataset, ensureRecapGeoMaps, extractRecapTrack }, { renderRecapCardCanvas }, { parseGpx }] = await Promise.all([
        import('./recap-analysis.js'),
        import('./recap-render.js'),
        import('./gpx.js'),
      ]);
      await ensureRecapGeoMaps();
      // Pull live tracks from the already-loaded DOM test context by reading a synthetic long-name dataset.
      const makeTrack = (fileName, lat, lon, iso) => {
        const xml = `<?xml version="1.0"?><gpx version="1.1"><trk><name>${fileName.replace('.gpx', '')}</name><type>hiking</type><trkseg>`
          + Array.from({ length: 40 }, (_, i) => {
            const f = i / 39;
            const t = new Date(Date.parse(iso) + Math.round(f * 10800 * 1000)).toISOString();
            return `<trkpt lat="${(lat + f * 0.04).toFixed(5)}" lon="${(lon + f * 0.04).toFixed(5)}"><ele>${(2000 + Math.sin(f * Math.PI) * 650).toFixed(1)}</ele><time>${t}</time></trkpt>`;
          }).join('')
          + '</trkseg></trk></gpx>';
        return {
          id: fileName,
          rawFileName: fileName,
          name: fileName.replace('.gpx', ''),
          parsed: parseGpx(xml),
        };
      };
      const items = [
        makeTrack('2025-03-16-贡嘎西南坡子梅垭口冷嘎措泉华滩超长景观徒步穿越经典路线D1.gpx', 29.55, 101.66, '2025-03-16T01:00:00Z'),
        makeTrack('2025-04-20-UltraLongAlpineGlacierRidgeSummitTraverseWithNorthColLoop-D2.gpx', 31.12, 102.92, '2025-04-20T01:00:00Z'),
        makeTrack('2025-06-08-武功山发云界绝望坡金顶经典反穿大环线.gpx', 27.46, 114.18, '2025-06-08T01:00:00Z'),
        makeTrack('2025-08-12-太白山鳌太南坡大爷海拔仙台云海穿越.gpx', 33.96, 107.76, '2025-08-12T01:00:00Z'),
      ];
      const extracted = items.map((it, idx) => extractRecapTrack(it, idx)).filter(Boolean);
      const ds = buildRecapDataset(extracted, { year: 2025 });
      const drawn = [];
      const origFillText = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function capture(text, x, y, maxW) {
        const str = String(text);
        const measured = this.measureText(str).width;
        drawn.push({ text: str, x, y, measured, align: this.textAlign, maxW: maxW ?? null });
        return origFillText.call(this, text, x, y, maxW);
      };
      try {
        renderRecapCardCanvas({
          dataset: ds,
          cardId: 'cover',
          pageIndex: 0,
          totalPages: 7,
          skinId: 'night',
          zh: true,
          coverLabelMode: 'name',
          preview: false,
        });
      } finally {
        CanvasRenderingContext2D.prototype.fillText = origFillText;
      }
      const overflowing = drawn.filter((item) => {
        const left = item.align === 'center' ? item.x - item.measured / 2 : (item.align === 'right' ? item.x - item.measured : item.x);
        const right = item.align === 'center' ? item.x + item.measured / 2 : (item.align === 'right' ? item.x : item.x + item.measured);
        return left < 8 || right > 1072;
      });
      const truncatedItems = drawn.filter((item) => item.text.includes('…'));
      const keptSuffix = drawn.some((item) => /….*(D1|D2|大环线)/.test(item.text));
      const rawLongLeaked = drawn.some((item) => item.text.includes('UltraLongAlpineGlacierRidgeSummitTraverseWithNorthColLoop'));
      return {
        totalDrawn: drawn.length,
        overflowCount: overflowing.length,
        overflowSample: overflowing.slice(0, 3),
        truncatedCount: truncatedItems.length,
        keptSuffix,
        rawLongLeaked,
      };
    });
    check('long route names truncate with ellipsis, preserve suffix, and stay within poster bounds',
      canvasTruncation.overflowCount === 0
        && canvasTruncation.truncatedCount > 0
        && canvasTruncation.keptSuffix
        && !canvasTruncation.rawLongLeaked,
      JSON.stringify(canvasTruncation));

    // Also inspect DOM layout in Edit Names workbench for long route names.
    await page.click('.recap-edit-names-btn');
    await page.waitForSelector('.recap-name-editor:not([hidden]) .recap-name-row');
    const editorLayout = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('.recap-name-row')];
      const issues = [];
      for (const row of rows) {
        const rRect = row.getBoundingClientRect();
        const main = row.querySelector('.recap-name-main')?.getBoundingClientRect();
        const metrics = row.querySelector('.recap-name-metrics')?.getBoundingClientRect();
        const input = row.querySelector('.recap-name-input')?.getBoundingClientRect();
        const badge = row.querySelector('.recap-name-badge')?.getBoundingClientRect();
        if (!main || !metrics || !input || !badge) {
          issues.push('missing-sub-el');
          continue;
        }
        if (main.right > metrics.left + 2) issues.push(`main-overlaps-metrics:${Math.round(main.right)}>${Math.round(metrics.left)}`);
        if (input.right > badge.left + 2) issues.push(`input-overlaps-badge:${Math.round(input.right)}>${Math.round(badge.left)}`);
        if (metrics.right > rRect.right + 2) issues.push(`metrics-overflow:${Math.round(metrics.right)}>${Math.round(rRect.right)}`);
      }
      const listEl = document.querySelector('.recap-name-editor-list');
      return {
        rowCount: rows.length,
        horizontalOverflow: listEl ? listEl.scrollWidth > listEl.clientWidth + 2 : false,
        issues,
      };
    });
    check('Edit Names workbench handles long route names without column overlap or horizontal overflow',
      editorLayout.rowCount === 6 && !editorLayout.horizontalOverflow && editorLayout.issues.length === 0,
      JSON.stringify(editorLayout));
    await page.click('.recap-name-editor .recap-subpanel-back');
    await page.waitForFunction(() => document.querySelector('.recap-name-editor')?.hidden === true);

    // 5. Year switching & filtering (2025 -> 2024 -> All, plus Clean/Filter drawer for cross-year tracks).
    const yearButtons = page.locator('.recap-controls > .recap-seg').first().locator('.recap-seg-btn');
    const yearLabels = await yearButtons.allTextContents();
    check('year bar exposes 2025, 2024, and All options',
      yearLabels.includes('2025') && yearLabels.includes('2024') && yearLabels.length === 3,
      yearLabels.join(' | '));

    const sig2025 = await readCanvasSignature(page);
    await yearButtons.filter({ hasText: '2024' }).click();
    await page.waitForFunction(() => document.querySelector('.recap-side-year')?.textContent?.trim() === '2024');
    await waitForLayout(page);
    const state2024 = await page.evaluate(() => ({
      sideYear: document.querySelector('.recap-side-year')?.textContent?.trim(),
      trackNum: Number(document.querySelector('.recap-side-num')?.textContent?.trim() || '0'),
      cleanBtnVisible: document.querySelector('.recap-side-clean-btn')?.hidden === false,
    }));
    const sig2024 = await readCanvasSignature(page);
    check('switching to 2024 filters dataset to 2 tracks and re-renders poster',
      state2024.sideYear === '2024' && state2024.trackNum === 2 && state2024.cleanBtnVisible
        && sig2024.hash !== sig2025.hash,
      JSON.stringify({ ...state2024, hashChanged: sig2024.hash !== sig2025.hash }));

    // Open Clean/Filter drawer on 2024 and verify cross-year tracks are listed with quick switch-to-All button.
    await page.click('.recap-side-clean-btn');
    await page.waitForSelector('.recap-clean-switch-btn');
    await page.click('.recap-clean-switch-btn');
    await page.waitForFunction(() => Number(document.querySelector('.recap-side-num')?.textContent?.trim() || '0') === 8);
    // Clean drawer auto-closes when detailTotal drops to 0 and must also clear .is-active on the trigger button.
    const cleanAfterAll = await page.evaluate(() => ({
      drawerVisible: [...document.querySelectorAll('.recap-name-editor')].some((node) => !node.hidden),
      btnHidden: document.querySelector('.recap-side-clean-btn')?.hidden === true,
      btnActive: document.querySelector('.recap-side-clean-btn')?.classList.contains('is-active') === true,
    }));
    check('switching to All from Clean drawer closes drawer and clears active state on trigger',
      !cleanAfterAll.drawerVisible && cleanAfterAll.btnHidden && !cleanAfterAll.btnActive,
      JSON.stringify(cleanAfterAll));
    await waitForLayout(page);

    const stateAll = await page.evaluate(() => ({
      sideYear: document.querySelector('.recap-side-year')?.textContent?.trim(),
      trackNum: Number(document.querySelector('.recap-side-num')?.textContent?.trim() || '0'),
    }));
    const sigAll = await readCanvasSignature(page);
    check('switching to All includes all 8 tracks across both years',
      stateAll.trackNum === 8 && sigAll.hash !== sig2024.hash,
      JSON.stringify(stateAll));

    // Switch back to 2025 for slide interactions & export.
    await yearButtons.filter({ hasText: '2025' }).click();
    await page.waitForFunction(() => document.querySelector('.recap-side-year')?.textContent?.trim() === '2025');
    await waitForLayout(page);

    // 6. Poster page/slide preview interactions: next/prev, keyboard arrows, thumbnails, cover mode, region toggle, lightbox.
    const initialPrevDisabled = await page.locator('.recap-nav-prev').isDisabled();
    check('first slide disables Previous button', initialPrevDisabled);

    // Cover label mode toggle on slide 0.
    const coverBefore = await readCanvasSignature(page);
    const coverModeBtns = page.locator('.recap-display-group .recap-seg .recap-seg-btn');
    await coverModeBtns.nth(1).click(); // Date mode
    await waitForLayout(page);
    const coverDate = await readCanvasSignature(page);
    await coverModeBtns.nth(2).click(); // Clean mode
    await waitForLayout(page);
    const coverClean = await readCanvasSignature(page);
    await coverModeBtns.nth(0).click(); // Restore Name mode
    check('cover label mode toggles (name/date/clean) re-render cover poster',
      coverDate.hash !== coverBefore.hash && coverClean.hash !== coverDate.hash);

    // Advance to slide 2 (Footprint / distance) via Next button and test region toggle.
    await page.click('.recap-nav-next');
    await waitForLayout(page);
    const slide2Info = await page.evaluate(() => ({
      pageInfo: document.querySelector('.recap-page-info')?.textContent?.trim() || '',
      regionEnabled: document.querySelector('.recap-display-group .recap-toggle-btn')?.disabled === false,
      coverDisabled: document.querySelector('.recap-display-group .recap-seg')?.classList.contains('is-ctx-disabled') === true,
    }));
    check('Next button moves to slide 2, enables region toggle, and dims cover-only controls',
      slide2Info.pageInfo.startsWith('2 /') && slide2Info.regionEnabled && slide2Info.coverDisabled,
      JSON.stringify(slide2Info));

    const regionBefore = await readCanvasSignature(page);
    await page.click('.recap-display-group .recap-toggle-btn');
    await waitForLayout(page);
    const regionAfter = await readCanvasSignature(page);
    check('region privacy toggle updates Footprint slide canvas', regionBefore.hash !== regionAfter.hash);
    await page.click('.recap-display-group .recap-toggle-btn');

    // Navigate with keyboard ArrowRight -> slide 3, ArrowLeft -> slide 2, and click last thumbnail.
    await page.keyboard.press('ArrowRight');
    await waitForLayout(page);
    const slide3Text = await page.locator('.recap-page-info').textContent();
    await page.keyboard.press('ArrowLeft');
    await waitForLayout(page);
    const backToSlide2Text = await page.locator('.recap-page-info').textContent();
    check('ArrowRight / ArrowLeft navigate poster slides',
      slide3Text.trim().startsWith('3 /') && backToSlide2Text.trim().startsWith('2 /'),
      `${slide3Text} -> ${backToSlide2Text}`);

    const thumbCount = await page.locator('.recap-thumb').count();
    await page.locator('.recap-thumb').nth(thumbCount - 1).click();
    await waitForLayout(page);
    const lastSlideState = await page.evaluate((count) => ({
      pageInfo: document.querySelector('.recap-page-info')?.textContent?.trim() || '',
      nextDisabled: document.querySelector('.recap-nav-next')?.disabled === true,
      activeCurrent: document.querySelectorAll('.recap-thumb')[count - 1]?.getAttribute('aria-current'),
    }), thumbCount);
    check('clicking last thumbnail jumps to finale slide and disables Next button',
      lastSlideState.pageInfo.startsWith(`${thumbCount} /`)
        && lastSlideState.nextDisabled
        && lastSlideState.activeCurrent === 'true',
      JSON.stringify(lastSlideState));

    // Jump back to Cover slide and verify side backdrop stays inside stage bounds and fullscreen resize upgrades canvas to 1080x1920.
    await page.locator('.recap-thumb').first().click();
    await waitForLayout(page);
    const origViewport = page.viewportSize();
    await page.setViewportSize({ width: 1120, height: 760 });
    await waitForLayout(page);
    const sideBounds = await page.evaluate(() => {
      const stage = document.querySelector('.recap-stage')?.getBoundingClientRect();
      const right = document.querySelector('.recap-side-right')?.getBoundingClientRect();
      const year = document.querySelector('.recap-side-year')?.getBoundingClientRect();
      const clean = document.querySelector('.recap-side-clean-btn')?.getBoundingClientRect();
      return {
        stageRight: stage ? Math.round(stage.right) : 0,
        rightEdge: right ? Math.round(right.right) : 0,
        yearRight: year ? Math.round(year.right) : 0,
        cleanRight: clean && clean.width > 0 ? Math.round(clean.right) : 0,
      };
    });
    check('right-side backdrop text and button stay within stage right edge at 1120px width',
      sideBounds.stageRight > 0
        && sideBounds.rightEdge <= sideBounds.stageRight - 20
        && sideBounds.yearRight <= sideBounds.stageRight - 20
        && sideBounds.cleanRight <= sideBounds.stageRight - 20,
      JSON.stringify(sideBounds));

    await page.setViewportSize({ width: 1600, height: 1480 });
    await page.waitForFunction(() => {
      const c = document.querySelector('.recap-stage-canvas');
      return c instanceof HTMLCanvasElement && c.width === 1080 && c.height === 1920;
    }, { timeout: 3000 });
    const fullStageDims = await page.evaluate(() => {
      const c = document.querySelector('.recap-stage-canvas');
      return c instanceof HTMLCanvasElement ? { width: c.width, height: c.height } : null;
    });
    check('fullscreen/tall viewport automatically upgrades stage canvas to native 1080x1920',
      fullStageDims?.width === 1080 && fullStageDims?.height === 1920,
      JSON.stringify(fullStageDims));
    if (origViewport) {
      await page.setViewportSize(origViewport);
      await waitForLayout(page);
    }

    // Test 1080x1920 Lightbox open, zoom, 1:1, and Escape close.
    await page.click('.recap-stage-canvas');
    await page.waitForSelector('.recap-lightbox:not([hidden])');
    const lbBeforeZoom = await page.locator('.recap-lb-zoom').textContent();
    await page.locator('.recap-lb-btn', { hasText: '1:1' }).click();
    const lbOneToOne = await page.locator('.recap-lb-zoom').textContent();
    await page.keyboard.press('Escape');
    const afterLbEscape = await page.evaluate(() => ({
      lightboxHidden: document.querySelector('.recap-lightbox')?.hidden === true,
      modalStillOpen: Boolean(document.querySelector('.recap-backdrop')),
    }));
    check('clicking poster opens 1080x1920 lightbox, supports 1:1 zoom, and Escape closes lightbox only',
      lbBeforeZoom !== '100%' && lbOneToOne?.trim() === '100%'
        && afterLbEscape.lightboxHidden && afterLbEscape.modalStillOpen,
      JSON.stringify({ lbBeforeZoom, lbOneToOne, ...afterLbEscape }));

    // 7. PNG export path: single slide export AND batch all-slides export via chunked WebView2 host bridge.
    await page.click('.recap-export-left');
    await page.waitForFunction(() => window.__hostState.exports.length === 1);
    const singleExport = await page.evaluate(() => window.__hostState.exports[0]);
    const singleHeader = parsePngHeader(Buffer.from(singleExport.base64Head, 'base64'));
    check('single PNG export streams valid 1080x1920 PNG with expected filename',
      singleExport.fileName.startsWith('TrailRecap-2025-01-cover-night-')
        && singleExport.fileName.endsWith('.png')
        && singleExport.receivedChunks === singleExport.expectedChunks
        && singleHeader.valid
        && singleHeader.width === 1080
        && singleHeader.height === 1920,
      JSON.stringify({ fileName: singleExport.fileName, header: singleHeader, chunks: singleExport.receivedChunks }));

    await page.click('.recap-export-right');
    await page.waitForFunction((expectedTotal) => window.__hostState.exports.length === 1 + expectedTotal, thumbCount, { timeout: 15000 });
    const batchExports = await page.evaluate(() => window.__hostState.exports.slice(1));
    const allValidPngs = batchExports.every((entry) => {
      const h = parsePngHeader(Buffer.from(entry.base64Head, 'base64'));
      return entry.fileName.endsWith('.png')
        && entry.receivedChunks === entry.expectedChunks
        && h.valid && h.width === 1080 && h.height === 1920;
    });
    const uniqueNames = new Set(batchExports.map((e) => e.fileName));
    check(`batch Save All exports all ${thumbCount} slides as valid 1080x1920 PNGs`,
      batchExports.length === thumbCount && uniqueNames.size === thumbCount && allValidPngs,
      JSON.stringify({ count: batchExports.length, first: batchExports[0]?.fileName, last: batchExports.at(-1)?.fileName }));

    // 8. Close Recap Studio cleanly via Escape and confirm recap-state=0 message posted.
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.recap-backdrop'));
    const recapStatesAfterClose = await page.evaluate(() => window.__hostState.recapStates.slice());
    check('closing Recap Studio removes modal and notifies host recap-state=0',
      recapStatesAfterClose[0] === '1' && recapStatesAfterClose.at(-1) === '0',
      JSON.stringify(recapStatesAfterClose));

    // 9. Zero page errors and zero CSP violations throughout.
    const { pageErrors, cspViolations } = await watcher.collect();
    check('zero uncaught page errors', pageErrors.length === 0, pageErrors.join(' | '));
    check('zero CSP violations', cspViolations.length === 0, JSON.stringify(cspViolations));

    await artifacts.capture(page, failures, pageErrors);
  } finally {
    await browser.close();
    server.close();
  }

  process.exit(finish('recap-studio OK'));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
