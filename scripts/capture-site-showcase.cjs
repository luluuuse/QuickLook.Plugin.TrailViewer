/* global window, document, Image */
// Captures pixel-aligned light/dark dual-resolution WebP screenshots for the 7 landing-page showcase scenes.
//
// Usage:
//   $env:CHROMIUM = "C:\Program Files\Google\Chrome\Application\chrome.exe"
//   node scripts/capture-site-showcase.cjs [sceneId...]
//
// Optional sceneId filter: climbpro, 3d, waypoints, splits, compare, editor, recap
const fs = require('fs');
const http = require('http');
const path = require('path');
const { launchBrowser, waitForLayout } = require('../tests/support/browser.cjs');

const REPO_ROOT = path.resolve(__dirname, '..');
const WORKSPACE_ROOT = path.resolve(REPO_ROOT, '..');
const TRAIL_DIR = path.join(WORKSPACE_ROOT, 'Trail');
const ASSETS_DIR = path.join(REPO_ROOT, 'site', 'assets');

const VIEWPORT = { width: 1200, height: 780 };
const DPR = 2; // 2400x1560 full-res capture
const DISPLAY_W = 1920;
const DISPLAY_H = 1248;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.json': 'application/json; charset=utf-8',
  '.gpx': 'application/gpx+xml; charset=utf-8',
  '.kml': 'application/vnd.google-earth.kml+xml; charset=utf-8',
  '.kmz': 'application/vnd.google-earth.kmz',
  '.fit': 'application/octet-stream',
};

function startWorkspaceServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const parsed = new URL(req.url || '/', 'http://127.0.0.1');
      if (parsed.pathname === '/__local_host__') {
        const viewerSrc = parsed.searchParams.get('viewer') || '/trail-viewer/viewer/index.html?mode=local';
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(`<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <style>html,body,iframe{margin:0;padding:0;width:100%;height:100%;border:0;overflow:hidden;display:block;}</style>
</head>
<body>
  <iframe id="v" src="${viewerSrc.replace(/"/g, '&quot;')}"></iframe>
  <script>
    window.__hostReady = false;
    window.__pendingPayload = null;
    function sendPayload() {
      const frame = document.getElementById('v');
      if (!window.__hostReady || !window.__pendingPayload || !frame?.contentWindow) return;
      const p = window.__pendingPayload;
      window.__pendingPayload = null;
      frame.contentWindow.postMessage({
        channel: 'trailviewer-bridge',
        version: 1,
        type: 'trailviewer:load',
        requestId: p.requestId,
        fileName: p.fileName,
        format: p.format,
        bytes: new Uint8Array(p.bytes),
        extraFiles: p.extraFiles.map((f) => ({ name: f.name, bytes: new Uint8Array(f.bytes) })),
      }, window.location.origin);
    }
    window.addEventListener('message', (event) => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.channel === 'trailviewer-bridge' && event.data?.type === 'trailviewer:ready') {
        window.__hostReady = true;
        sendPayload();
      }
    });
    window.__loadLocalTracks = (payload) => {
      window.__pendingPayload = payload;
      sendPayload();
    };
  </script>
</body>
</html>`);
        return;
      }

      const urlPath = decodeURIComponent(parsed.pathname);
      const fullPath = path.resolve(WORKSPACE_ROOT, `.${urlPath}`);
      if (!fullPath.startsWith(WORKSPACE_ROOT) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
        res.statusCode = 404;
        res.end('Not found');
        return;
      }
      const ext = path.extname(fullPath).toLowerCase();
      res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
      fs.createReadStream(fullPath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolve({ server, base: `http://127.0.0.1:${port}` });
    });
  });
}

async function waitForMapTiles(frameOrPage, { timeoutMs = 15000, minWaitMs = 900 } = {}) {
  await frameOrPage.waitForTimeout(minWaitMs);
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const status = await frameOrPage.evaluate(() => {
      const is3d = document.body.classList.contains('is-3d');
      const tiles = [...document.querySelectorAll('#map img.leaflet-tile')];
      const pendingTiles = is3d ? 0 : tiles.filter((img) => !img.complete || img.naturalWidth === 0).length;
      const imgs = [...document.querySelectorAll('.pin-card img, .photo-card img, .waypoint-photo img')];
      const pendingImgs = imgs.filter((img) => !img.complete || img.naturalWidth === 0).length;
      return {
        is3d,
        tileCount: tiles.length,
        pendingTiles,
        pendingImgs,
        switching: document.documentElement.classList.contains('is-theme-switching'),
      };
    });
    if (!status.switching && status.pendingImgs === 0 && (status.is3d || (status.tileCount > 0 && status.pendingTiles === 0))) {
      break;
    }
    await frameOrPage.waitForTimeout(300);
  }
  await frameOrPage.waitForTimeout(600);
}

async function waitFor3DSettled(frameOrPage, settleMs = 4200) {
  await frameOrPage.waitForFunction(() => document.body.classList.contains('is-3d'), { timeout: 20000 });
  await frameOrPage.waitForTimeout(settleMs);
  let lastDigest = '';
  let stableCount = 0;
  for (let i = 0; i < 12; i += 1) {
    const digest = await frameOrPage.evaluate(() => {
      const canvas = document.querySelector('#map-3d canvas');
      if (!canvas) return '';
      try {
        const tmp = document.createElement('canvas');
        tmp.width = 48;
        tmp.height = 32;
        const ctx = tmp.getContext('2d');
        ctx.drawImage(canvas, 0, 0, 48, 32);
        return tmp.toDataURL('image/png');
      } catch {
        return String(Date.now());
      }
    });
    if (digest && digest === lastDigest) {
      stableCount += 1;
      if (stableCount >= 2) break;
    } else {
      stableCount = 0;
      lastDigest = digest;
    }
    await frameOrPage.waitForTimeout(550);
  }
  await frameOrPage.waitForTimeout(500);
}

async function createWebpEncoder(browser) {
  const page = await browser.newPage({ viewport: { width: 64, height: 64 } });
  await page.setContent('<!doctype html><html><body></body></html>');
  return {
    async saveDualWebp(pngBuffer, baseName) {
      const b64 = pngBuffer.toString('base64');
      const { fullB64, displayB64 } = await page.evaluate(async ({ srcB64, dispW, dispH }) => {
        const img = new Image();
        img.src = `data:image/png;base64,${srcB64}`;
        await img.decode();

        const encode = async (w, h, quality) => {
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/webp', quality);
          return dataUrl.split(',')[1];
        };

        return {
          fullB64: await encode(img.naturalWidth, img.naturalHeight, 0.90),
          displayB64: await encode(dispW, dispH, 0.86),
        };
      }, { srcB64: b64, dispW: DISPLAY_W, dispH: DISPLAY_H });

      const fullOut = path.join(ASSETS_DIR, `${baseName}-full.webp`);
      const dispOut = path.join(ASSETS_DIR, `${baseName}.webp`);
      const fullBuf = Buffer.from(fullB64, 'base64');
      const dispBuf = Buffer.from(displayB64, 'base64');
      fs.writeFileSync(fullOut, fullBuf);
      fs.writeFileSync(dispOut, dispBuf);
      console.log(`  saved ${baseName}.webp (${Math.round(dispBuf.length / 1024)} KB) + -full.webp (${Math.round(fullBuf.length / 1024)} KB)`);
    },
    close: () => page.close(),
  };
}

function seedViewerStorage({ initialTheme, initialLayer }) {
  localStorage.setItem('trailviewer.lang', 'zh');
  localStorage.setItem('trailviewer.infoDetails', 'compact');
  // Dismiss seasonal annual-recap promo pill for evergreen showcase shots
  localStorage.setItem('trailviewer.recap.promoDismissed.v1', '2026');
  localStorage.setItem('trailviewer.trailviewer.recap.promoDismissed.v1', '2026');
  localStorage.setItem('trailviewer.theme', initialTheme);
  localStorage.setItem('trailviewer.layer', initialLayer);
  localStorage.setItem('trailviewer.pins', '1');
  localStorage.setItem('trailviewer.trackColor', 'default');
}

async function openViewerPage(browser, base, { srcRel, theme, layer, fileName = null }) {
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: DPR,
    locale: 'zh-CN',
  });
  const page = await context.newPage();
  await page.addInitScript(seedViewerStorage, { initialTheme: theme, initialLayer: layer });

  const url = new URL(`${base}/trail-viewer/viewer/index.html`);
  url.searchParams.set('lang', 'zh');
  url.searchParams.set('theme', theme);
  url.searchParams.set('suggestRegion', '0');
  url.searchParams.set('src', `/${srcRel.replace(/\\/g, '/')}`);
  if (fileName) url.searchParams.set('name', fileName);

  await page.goto(url.toString(), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.body.classList.contains('loaded'), { timeout: 30000 });
  await waitForLayout(page);
  return { context, page };
}

async function openLocalBridgeViewer(browser, base, { theme, layer, primaryPath, extraPaths = [] }) {
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: DPR,
    locale: 'zh-CN',
  });
  const page = await context.newPage();
  await page.addInitScript(seedViewerStorage, { initialTheme: theme, initialLayer: layer });

  const viewerUrl = `/trail-viewer/viewer/index.html?mode=local&lang=zh&theme=${encodeURIComponent(theme)}&suggestRegion=0`;
  await page.goto(`${base}/__local_host__?viewer=${encodeURIComponent(viewerUrl)}`, { waitUntil: 'domcontentloaded' });

  const readBytes = (absPath) => [...fs.readFileSync(absPath)];
  const extOf = (absPath) => path.extname(absPath).slice(1).toLowerCase();
  const payload = {
    requestId: `showcase-${Date.now()}`,
    fileName: path.basename(primaryPath),
    format: extOf(primaryPath),
    bytes: readBytes(primaryPath),
    extraFiles: extraPaths.map((p) => ({
      name: path.basename(p),
      bytes: readBytes(p),
    })),
  };

  await page.evaluate((msg) => { window.__loadLocalTracks(msg); }, payload);
  const frame = page.frameLocator('#v');
  const frameObj = await page.waitForFunction(() => {
    const f = document.getElementById('v');
    return f?.contentDocument?.body?.classList?.contains('loaded') ? true : false;
  }, { timeout: 45000 }).then(() => page.frames().find((f) => f !== page.mainFrame()));
  await waitForLayout(frameObj);
  return { context, page, frame: frameObj, frameLocator: frame };
}

async function applyThemeAndLayer(target, { theme, layer, is3d = false }) {
  await target.evaluate(({ nextTheme, nextLayer }) => {
    window.trailViewer.theme.set(nextTheme, { remember: false });
    if (nextLayer) window.trailViewer.selectLayer(nextLayer);
  }, { nextTheme: theme, nextLayer: layer });
  await waitForLayout(target);
  if (is3d) {
    await waitFor3DSettled(target, 3800);
  } else {
    await waitForMapTiles(target, { timeoutMs: 18000, minWaitMs: 1200 });
  }
}

async function captureScenePair(page, target, encoder, sceneId, { light, dark, is3d = false }) {
  console.log(`\n[${sceneId}] capturing light (${light.theme} + ${light.layer})...`);
  await applyThemeAndLayer(target, { ...light, is3d });
  const lightPng = await page.screenshot({ type: 'png' });
  await encoder.saveDualWebp(lightPng, `case-${sceneId}-light`);

  console.log(`[${sceneId}] capturing dark (${dark.theme} + ${dark.layer})...`);
  await applyThemeAndLayer(target, { ...dark, is3d });
  const darkPng = await page.screenshot({ type: 'png' });
  await encoder.saveDualWebp(darkPng, `case-${sceneId}-dark`);
}

// 1. ClimbPro + Multi-day elevation profile (TMB)
async function captureClimbpro(browser, base, encoder) {
  const { context, page } = await openViewerPage(browser, base, {
    srcRel: 'Trail/环_勃朗峰.kml',
    fileName: 'TMB 环勃朗峰十天 2026.07.05.kml',
    theme: 'swiss',
    layer: 'terrain.openTopo',
  });
  try {
    await waitForMapTiles(page);
    await page.locator('.profile-climbs-toggle').first().click();
    await page.waitForTimeout(450);
    const chips = page.locator('.climb-chip:not(.day-chip):not([hidden])');
    const count = await chips.count();
    const targetIdx = Math.min(2, Math.max(0, count - 1));
    await chips.nth(targetIdx).click();
    await page.waitForTimeout(900);
    await captureScenePair(page, page, encoder, 'climbpro', {
      light: { theme: 'swiss', layer: 'terrain.openTopo' },
      dark: { theme: 'slate', layer: 'satellite.esri' },
    });
  } finally {
    await context.close();
  }
}

// 2. 3D terrain + dynamic hiker playback (Wugongshan D1)
async function capture3D(browser, base, encoder) {
  const { context, page } = await openViewerPage(browser, base, {
    srcRel: 'Trail/coros/2026-06-10_武功山沈明线D1_24.08km.fit',
    fileName: '武功山沈明线 D1.fit',
    theme: 'ios',
    layer: 'terrain.openTopo',
  });
  try {
    await waitForMapTiles(page, { minWaitMs: 600 });
    await page.locator('.map3d-toggle').click();
    await waitFor3DSettled(page, 4500);
    await page.locator('.profile-playback-toggle').click();
    await page.waitForTimeout(500);
    // Pause playback immediately so light & dark freeze on the exact same frame
    const playPause = page.locator('.playback-btn.is-primary');
    if (await playPause.count()) {
      await playPause.click();
      await page.waitForTimeout(250);
    }
    // Pick the animated hiker 3D marker (2nd option in marker menu)
    const markerBtn = page.locator('.playback-marker-btn');
    if (await markerBtn.count()) {
      await markerBtn.click();
      await page.waitForTimeout(200);
      const hikerOpt = page.locator('.playback-marker-option').nth(1);
      if (await hikerOpt.count()) {
        await hikerOpt.click();
        await page.waitForTimeout(250);
      }
    }
    // Scrub playback track to ~37% (~8.9 km on the mountain ridge)
    const scrubBox = await page.locator('.playback-scrub').boundingBox();
    if (scrubBox) {
      await page.mouse.click(scrubBox.x + scrubBox.width * 0.37, scrubBox.y + scrubBox.height / 2);
    }
    await waitFor3DSettled(page, 3200);
    await captureScenePair(page, page, encoder, '3d', {
      light: { theme: 'ios', layer: 'terrain.openTopo' },
      dark: { theme: 'ios', layer: 'satellite.esri' },
      is3d: true,
    });
  } finally {
    await context.close();
  }
}

// 3. Waypoint photo cards & supply semantics (TMB)
async function captureWaypoints(browser, base, encoder) {
  const { context, page } = await openViewerPage(browser, base, {
    srcRel: 'Trail/环_勃朗峰.kml',
    fileName: 'TMB 环勃朗峰十天 2026.07.05.kml',
    theme: 'nordic',
    layer: 'terrain.openTopo',
  });
  try {
    await waitForMapTiles(page);
    await page.locator('.waypoint-overview-switch button').click();
    await page.waitForTimeout(400);
    await page.locator('.waypoint-filter-trigger').click();
    await page.waitForTimeout(250);
    const importantBtn = page.locator('.insight-filter[data-filter="important"]');
    if (await importantBtn.count()) {
      await importantBtn.click();
      await page.waitForTimeout(450);
    }
    const photoRow = page.locator('.waypoint-overview-list .waypoint-overview-item').first();
    if (await photoRow.count()) {
      await photoRow.click();
      await page.waitForTimeout(1800);
    }
    await captureScenePair(page, page, encoder, 'waypoints', {
      light: { theme: 'nordic', layer: 'terrain.openTopo' },
      dark: { theme: 'ios', layer: 'satellite.esri' },
    });
  } finally {
    await context.close();
  }
}

// 4. Per-km splits & heart rate sorted by climb (Wugongshan D1)
async function captureSplits(browser, base, encoder) {
  const { context, page } = await openViewerPage(browser, base, {
    srcRel: 'Trail/coros/2026-06-10_武功山沈明线D1_24.08km.fit',
    fileName: '武功山沈明线 D1.fit',
    theme: 'swiss',
    layer: 'terrain.openTopo',
  });
  try {
    await waitForMapTiles(page);
    await page.evaluate(() => {
      window.trailViewer.splitPanel.open();
      window.trailViewer.splitPanel.setMode('detailed');
    });
    await page.waitForTimeout(500);
    const ascentSort = page.locator('.splits-table thead th.split-ascent button, .splits-table thead th.split-ascent');
    if (await ascentSort.count()) {
      await ascentSort.first().click();
      await page.waitForTimeout(400);
    }
    const rows = page.locator('.splits-table tbody tr');
    const rowCount = await rows.count();
    if (rowCount > 3) {
      await rows.nth(3).click();
      await page.waitForTimeout(900);
    }
    await captureScenePair(page, page, encoder, 'splits', {
      light: { theme: 'swiss', layer: 'terrain.openTopo' },
      dark: { theme: 'forest', layer: 'satellite.esri' },
    });
  } finally {
    await context.close();
  }
}

// 5. Multi-track 3D comparison (Shuangfeng dual loop)
async function captureCompare(browser, base, encoder) {
  const primary = path.join(TRAIL_DIR, 'coros', '2026-11-15_双峰山大环线_19.70km.fit');
  const extra = path.join(TRAIL_DIR, 'coros', '2026-03-10_双峰山小环线_7.56km.fit');
  const { context, page, frame } = await openLocalBridgeViewer(browser, base, {
    theme: 'nordic',
    layer: 'terrain.openTopo',
    primaryPath: primary,
    extraPaths: [extra],
  });
  try {
    await frame.waitForSelector('.compare-banner:not([hidden])', { timeout: 20000 });
    await frame.waitForTimeout(400);
    // Collapse #info into sleek top-left pill if still expanded
    const h1 = frame.locator('#info h1');
    if (await h1.isVisible()) {
      await h1.click();
      await frame.waitForTimeout(300);
    }
    await frame.locator('.map3d-toggle').click();
    await waitFor3DSettled(frame, 4800);
    await captureScenePair(page, frame, encoder, 'compare', {
      light: { theme: 'nordic', layer: 'terrain.openTopo' },
      dark: { theme: 'ios', layer: 'satellite.esri' },
      is3d: true,
    });
  } finally {
    await context.close();
  }
}

// 6. Non-destructive editor with profile crop range (Wugongshan D1)
async function captureEditor(browser, base, encoder) {
  const { context, page } = await openViewerPage(browser, base, {
    srcRel: 'Trail/coros/2026-06-10_武功山沈明线D1_24.08km.fit',
    fileName: '武功山沈明线 D1.fit',
    theme: 'swiss',
    layer: 'terrain.openTopo',
  });
  try {
    await waitForMapTiles(page);
    await page.locator('.toolbox-switch > button').click();
    await page.waitForTimeout(300);
    await page.locator('[data-tool="edit"]').click();
    await page.waitForSelector('body.is-editing .editor-crop-handle', { timeout: 15000 });
    await page.waitForTimeout(600);
    const overlayBox = await page.locator('.editor-crop-overlay').boundingBox();
    const leftHandle = await page.locator('.editor-crop-handle').nth(0).boundingBox();
    const rightHandle = await page.locator('.editor-crop-handle').nth(1).boundingBox();
    if (overlayBox && leftHandle && rightHandle) {
      await page.mouse.move(leftHandle.x + leftHandle.width / 2, leftHandle.y + leftHandle.height / 2);
      await page.mouse.down();
      await page.mouse.move(overlayBox.x + overlayBox.width * 0.10, leftHandle.y + leftHandle.height / 2, { steps: 10 });
      await page.mouse.up();
      await page.waitForTimeout(200);

      await page.mouse.move(rightHandle.x + rightHandle.width / 2, rightHandle.y + rightHandle.height / 2);
      await page.mouse.down();
      await page.mouse.move(overlayBox.x + overlayBox.width * 0.76, rightHandle.y + rightHandle.height / 2, { steps: 10 });
      await page.mouse.up();
      await page.waitForTimeout(500);
    }
    await captureScenePair(page, page, encoder, 'editor', {
      light: { theme: 'swiss', layer: 'terrain.openTopo' },
      dark: { theme: 'desert', layer: 'satellite.esri' },
    });
  } finally {
    await context.close();
  }
}

// 7. Full-screen Annual Trail Recap (25 tracks from 2026)
async function captureRecap(browser, base, encoder) {
  const corosDir = path.join(TRAIL_DIR, 'coros');
  const fit2026 = fs.readdirSync(corosDir)
    .filter((f) => f.startsWith('2026-') && f.endsWith('.fit'))
    .sort()
    .map((f) => path.join(corosDir, f));
  if (fit2026.length === 0) throw new Error('No 2026 .fit tracks found in Trail/coros');

  const { context, page, frame } = await openLocalBridgeViewer(browser, base, {
    theme: 'nordic',
    layer: 'terrain.openTopo',
    primaryPath: fit2026[0],
    extraPaths: fit2026.slice(1),
  });
  try {
    await frame.waitForSelector('.compare-banner-recap', { timeout: 60000 });
    await frame.waitForTimeout(1000);
    await frame.locator('.compare-banner-recap').click();
    await frame.waitForSelector('.recap-backdrop:not([hidden]) .recap-stage-canvas', { timeout: 45000 });
    await frame.waitForTimeout(2000);

    const nameBtn = frame.locator('.recap-seg-btn', { hasText: '山名' });
    if (await nameBtn.count()) {
      await nameBtn.first().click();
      await frame.waitForTimeout(800);
    }

    // Light: nordic UI + swiss light poster skin
    console.log('\n[recap] capturing light (nordic + swiss skin)...');
    await frame.evaluate(() => { window.trailViewer.theme.set('nordic', { remember: false }); });
    const swissSkin = frame.locator('.recap-skin-btn[data-skin="swiss"]');
    if (await swissSkin.count()) await swissSkin.click();
    await frame.waitForTimeout(1200);
    const lightPng = await page.screenshot({ type: 'png' });
    await encoder.saveDualWebp(lightPng, 'case-recap-light');

    // Dark: slate UI + night dark poster skin
    console.log('[recap] capturing dark (slate + night skin)...');
    await frame.evaluate(() => { window.trailViewer.theme.set('slate', { remember: false }); });
    const nightSkin = frame.locator('.recap-skin-btn[data-skin="night"]');
    if (await nightSkin.count()) await nightSkin.click();
    await frame.waitForTimeout(1200);
    const darkPng = await page.screenshot({ type: 'png' });
    await encoder.saveDualWebp(darkPng, 'case-recap-dark');
  } finally {
    await context.close();
  }
}

const RUNNERS = {
  climbpro: captureClimbpro,
  '3d': capture3D,
  waypoints: captureWaypoints,
  splits: captureSplits,
  compare: captureCompare,
  editor: captureEditor,
  recap: captureRecap,
};

async function main() {
  const requested = process.argv.slice(2).filter(Boolean);
  const targets = requested.length > 0 ? requested : Object.keys(RUNNERS);
  for (const id of targets) {
    if (!RUNNERS[id]) {
      console.error(`Unknown scene: ${id}. Valid scenes: ${Object.keys(RUNNERS).join(', ')}`);
      process.exit(1);
    }
  }

  const { server, base } = await startWorkspaceServer();
  const browser = await launchBrowser();
  const encoder = await createWebpEncoder(browser);
  try {
    for (const id of targets) {
      await RUNNERS[id](browser, base, encoder);
    }
    console.log('\nAll requested showcase captures completed.');
  } finally {
    await encoder.close();
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
