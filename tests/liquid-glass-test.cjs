// Liquid Glass (ios) theme E2E: light/dark tone adaptation across satellite/road/terrain basemaps,
// readable WCAG contrast & glass tokens, light/dark tint sliders, reload persistence & host settings payload.
const fs = require('fs');
const path = require('path');
const { launchBrowser, openViewer, waitForLayout } = require('./support/browser.cjs');
const { createChecker } = require('./support/assertions.cjs');
const { createArtifacts } = require('./support/artifacts.cjs');
const { startStaticServer } = require('./support/server.cjs');
const {
  attachErrorWatchers,
  compositeRgba,
  contrastRatio,
  mockExternalRequests,
  parseCssRgba,
} = require('./support/page-helpers.cjs');

const root = path.resolve(__dirname, '..');
const { check, failures, finish } = createChecker('liquid-glass');
const artifacts = createArtifacts('liquid-glass');
const screenshotDir = process.env.SCREENSHOT_DIR ? path.resolve(process.env.SCREENSHOT_DIR) : null;

async function readGlassMetrics(page) {
  return page.evaluate(() => {
    const rootEl = document.documentElement;
    const rootStyle = getComputedStyle(rootEl);
    const info = document.getElementById('info');
    const profile = document.getElementById('profile');
    const toolboxPanel = document.getElementById('toolbox-panel');
    const infoStyle = info ? getComputedStyle(info) : null;
    const profileStyle = profile ? getComputedStyle(profile) : null;
    const toolboxStyle = toolboxPanel ? getComputedStyle(toolboxPanel) : null;
    const titleEl = info?.querySelector('h1, .name, .title') || info;
    const titleStyle = titleEl ? getComputedStyle(titleEl) : null;
    return {
      theme: rootEl.dataset.theme,
      mapTone: rootEl.dataset.mapTone,
      colorScheme: rootStyle.colorScheme,
      tintScale: rootStyle.getPropertyValue('--lg-tint-scale').trim(),
      tintAlpha: Number.parseFloat(rootStyle.getPropertyValue('--lg-tint-alpha').trim()),
      panelAlpha: Number.parseFloat(rootStyle.getPropertyValue('--lg-panel-alpha').trim()),
      toolbarAlpha: Number.parseFloat(rootStyle.getPropertyValue('--lg-toolbar-alpha').trim()),
      blur: rootStyle.getPropertyValue('--lg-blur').trim(),
      sat: rootStyle.getPropertyValue('--lg-sat').trim(),
      infoBg: infoStyle?.backgroundColor || '',
      infoColor: titleStyle?.color || infoStyle?.color || '',
      infoBackdrop: infoStyle?.backdropFilter || infoStyle?.webkitBackdropFilter || '',
      infoRadius: infoStyle?.borderRadius || '',
      profileBg: profileStyle?.backgroundColor || '',
      toolboxBg: toolboxStyle?.backgroundColor || '',
    };
  });
}

async function setSliderValue(page, tone, value) {
  await page.locator(`[data-glass-tint-slider="${tone}"]`).evaluate((input, next) => {
    input.value = String(next);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
  // Wait briefly past CSS @property transition (220ms) so computed RGBA reflects settled alpha.
  await page.waitForTimeout(260);
  await waitForLayout(page);
}

async function openThemesView(page) {
  const panelHidden = await page.evaluate(() => document.getElementById('toolbox-panel')?.hidden !== false);
  if (panelHidden) {
    await page.click('.toolbox-switch > button');
    await page.waitForSelector('#toolbox-panel:not([hidden])');
  }
  const themesHidden = await page.evaluate(() => document.querySelector('.toolbox-themes')?.hidden !== false);
  if (themesHidden) {
    await page.click('[data-tool="themes"]');
    await page.waitForSelector('.toolbox-themes:not([hidden])');
  }
  await waitForLayout(page);
}

async function main() {
  const { server, base } = await startStaticServer(root);
  const browser = await launchBrowser();
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    locale: 'zh-CN',
  });
  const page = await context.newPage();
  await artifacts.start(page);
  const watcher = await attachErrorWatchers(page);
  await mockExternalRequests(page);

  // Mock WebView2 host bridge to inspect live settings payloads posted on theme & tint updates.
  await page.addInitScript(() => {
    const listeners = [];
    window.__hostSettings = [];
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
        if (text.startsWith('ready\t')) {
          setTimeout(() => {
            for (const fn of listeners.slice()) {
              try { fn({ data: 'hostReveal' }); } catch { /* ignore */ }
            }
          }, 0);
        } else if (text.startsWith('settings\t')) {
          const parsed = Object.fromEntries(new URLSearchParams(text.slice('settings\t'.length)));
          window.__hostSettings.push(parsed);
        }
      },
    };
  });

  try {
    // 1. Open viewer over Road basemap and switch to Liquid Glass (ios) via Toolbox -> Themes.
    await openViewer(page, base, 'track-time-ele.gpx', { lang: 'zh', layer: 'road.osm', theme: 'classic' });
    await waitForLayout(page);

    await openThemesView(page);
    const glassPanelHiddenOnClassic = await page.evaluate(() =>
      document.querySelector('[data-glass-tint-panel]')?.hidden === true);
    check('glass tint controls stay hidden under non-Liquid Glass theme', glassPanelHiddenOnClassic);

    await page.click('.toolbox-theme-card[data-theme-option="ios"]');
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'ios');
    await page.waitForTimeout(260);
    await waitForLayout(page);

    const lightRoad = await readGlassMetrics(page);
    const lightRoadBg = parseCssRgba(lightRoad.infoBg);
    const lightRoadText = parseCssRgba(lightRoad.infoColor);
    const roadBackdropBase = { r: 238, g: 241, b: 230 }; // road map paper tone
    const lightRoadEffective = lightRoadBg ? compositeRgba(lightRoadBg, roadBackdropBase) : null;
    const lightRoadContrast = lightRoadText && lightRoadEffective
      ? contrastRatio(lightRoadText, lightRoadEffective)
      : 0;

    check('Liquid Glass activates over road basemap in light tone with frosted backdrop & rounded radius',
      lightRoad.theme === 'ios'
        && lightRoad.mapTone === 'light'
        && lightRoad.colorScheme.includes('light')
        && Number.parseFloat(lightRoad.blur) > 0
        && lightRoad.infoBackdrop.includes('blur(')
        && Number.parseFloat(lightRoad.infoRadius) >= 12
        && Boolean(lightRoadBg && lightRoadBg.r > 240 && lightRoadBg.a > 0.1 && lightRoadBg.a < 0.85),
      JSON.stringify({
        tone: lightRoad.mapTone,
        blur: lightRoad.blur,
        bg: lightRoad.infoBg,
        backdrop: lightRoad.infoBackdrop,
        radius: lightRoad.infoRadius,
      }));
    check('Liquid Glass light mode over road basemap maintains WCAG AA text contrast (>= 4.5)',
      lightRoadContrast >= 4.5,
      `contrast=${lightRoadContrast.toFixed(2)} fg=${lightRoad.infoColor} bg=${lightRoad.infoBg}`);

    const lightToneRowActive = await page.evaluate(() => ({
      panelVisible: document.querySelector('[data-glass-tint-panel]')?.hidden === false,
      lightActive: document.querySelector('[data-glass-tint-tone="light"]')?.classList.contains('is-active-tone') === true,
      darkActive: document.querySelector('[data-glass-tint-tone="dark"]')?.classList.contains('is-active-tone') === true,
      resetDisabled: document.querySelector('[data-glass-tint-reset]')?.disabled === true,
    }));
    check('Themes panel reveals glass tint controls and highlights light tone on road basemap',
      lightToneRowActive.panelVisible && lightToneRowActive.lightActive
        && !lightToneRowActive.darkActive && lightToneRowActive.resetDisabled,
      JSON.stringify(lightToneRowActive));

    if (screenshotDir) {
      fs.mkdirSync(screenshotDir, { recursive: true });
      await page.screenshot({ path: path.join(screenshotDir, 'liquid-glass-light.png') });
    }

    // 2. Switch to Terrain basemap and verify light glass tone persists cleanly.
    await page.evaluate(() => window.trailViewer.selectLayer('terrain.openTopo'));
    await page.waitForTimeout(260);
    await waitForLayout(page);
    const lightTerrain = await readGlassMetrics(page);
    const terrainBg = parseCssRgba(lightTerrain.infoBg);
    const terrainText = parseCssRgba(lightTerrain.infoColor);
    const terrainContrast = terrainBg && terrainText
      ? contrastRatio(terrainText, compositeRgba(terrainBg, { r: 232, g: 238, b: 219 }))
      : 0;
    check('terrain basemap keeps Liquid Glass light tone with readable contrast (>= 4.5)',
      lightTerrain.mapTone === 'light' && lightTerrain.colorScheme.includes('light') && terrainContrast >= 4.5,
      `tone=${lightTerrain.mapTone} contrast=${terrainContrast.toFixed(2)}`);

    // 3. Switch to Satellite basemap and verify dark glass tone adaptation & contrast.
    await page.evaluate(() => window.trailViewer.selectLayer('satellite.esri'));
    await page.waitForTimeout(260);
    await waitForLayout(page);
    const darkSat = await readGlassMetrics(page);
    const darkSatBg = parseCssRgba(darkSat.infoBg);
    const darkSatText = parseCssRgba(darkSat.infoColor);
    const satBackdropBase = { r: 24, g: 38, b: 32 }; // dark satellite imagery tone
    const darkSatContrast = darkSatBg && darkSatText
      ? contrastRatio(darkSatText, compositeRgba(darkSatBg, satBackdropBase))
      : 0;

    check('satellite basemap switches Liquid Glass to dark tone with dark translucent glass tokens',
      darkSat.theme === 'ios'
        && darkSat.mapTone === 'dark'
        && darkSat.colorScheme === 'dark'
        && Number.parseFloat(darkSat.blur) > 0
        && darkSat.infoBackdrop.includes('blur(')
        && Boolean(darkSatBg && darkSatBg.r < 45 && darkSatBg.a > 0.1 && darkSatBg.a < 0.85),
      JSON.stringify({ tone: darkSat.mapTone, blur: darkSat.blur, bg: darkSat.infoBg }));
    check('Liquid Glass dark mode over satellite basemap maintains WCAG AA text contrast (>= 4.5)',
      darkSatContrast >= 4.5,
      `contrast=${darkSatContrast.toFixed(2)} fg=${darkSat.infoColor} bg=${darkSat.infoBg}`);

    await openThemesView(page);
    const darkToneRowActive = await page.evaluate(() => ({
      lightActive: document.querySelector('[data-glass-tint-tone="light"]')?.classList.contains('is-active-tone') === true,
      darkActive: document.querySelector('[data-glass-tint-tone="dark"]')?.classList.contains('is-active-tone') === true,
    }));
    check('satellite basemap shifts active tone indicator from light row to dark row',
      !darkToneRowActive.lightActive && darkToneRowActive.darkActive,
      JSON.stringify(darkToneRowActive));

    if (screenshotDir) {
      await page.screenshot({ path: path.join(screenshotDir, 'liquid-glass-dark.png') });
    }

    // 4. Adjust dark & light tint concentration sliders and verify live visual tokens update monotonically.
    await setSliderValue(page, 'dark', 0.4);
    const darkLow = await readGlassMetrics(page);
    const darkLowBg = parseCssRgba(darkLow.infoBg);

    await setSliderValue(page, 'dark', 1.35);
    const darkHigh = await readGlassMetrics(page);
    const darkHighBg = parseCssRgba(darkHigh.infoBg);

    check('dark tint slider updates --lg-tint-scale and dark panel alpha monotonically',
      darkLow.tintScale === '0.4'
        && darkHigh.tintScale === '1.35'
        && darkLow.tintAlpha < darkHigh.tintAlpha
        && darkLowBg && darkHighBg && darkLowBg.a < darkHighBg.a,
      JSON.stringify({
        low: { scale: darkLow.tintScale, alpha: darkLow.tintAlpha, bgA: darkLowBg?.a },
        high: { scale: darkHigh.tintScale, alpha: darkHigh.tintAlpha, bgA: darkHighBg?.a },
      }));

    // Switch back to road basemap (light tone) and verify light slider updates independently.
    await page.evaluate(() => window.trailViewer.selectLayer('road.osm'));
    await page.waitForFunction(
      () => document.documentElement.dataset.mapTone === 'light'
        && getComputedStyle(document.documentElement).getPropertyValue('--lg-tint-scale').trim() === '1',
      { timeout: 2000 },
    ).catch(() => {});
    await waitForLayout(page);
    await openThemesView(page);

    const lightBeforeSlider = await readGlassMetrics(page);
    check('switching back to road restores independent light tint (still 1, unaffected by dark 1.35)',
      lightBeforeSlider.mapTone === 'light' && lightBeforeSlider.tintScale === '1',
      JSON.stringify({ tone: lightBeforeSlider.mapTone, scale: lightBeforeSlider.tintScale }));

    await setSliderValue(page, 'light', 0.35);
    const lightLow = await readGlassMetrics(page);
    const lightLowBg = parseCssRgba(lightLow.infoBg);

    await setSliderValue(page, 'light', 1.4);
    const lightHigh = await readGlassMetrics(page);
    const lightHighBg = parseCssRgba(lightHigh.infoBg);

    const readouts = await page.evaluate(() => ({
      lightText: document.querySelector('[data-glass-tint-tone="light"] .toolbox-glass-tint-value')?.textContent?.trim(),
      darkText: document.querySelector('[data-glass-tint-tone="dark"] .toolbox-glass-tint-value')?.textContent?.trim(),
      resetEnabled: document.querySelector('[data-glass-tint-reset]')?.disabled === false,
    }));
    check('light tint slider updates live visual tokens, percentage readouts, and enables reset button',
      lightLow.tintScale === '0.35'
        && lightHigh.tintScale === '1.4'
        && lightLow.tintAlpha < lightHigh.tintAlpha
        && lightLowBg && lightHighBg && lightLowBg.a < lightHighBg.a
        && readouts.lightText === '140%'
        && readouts.darkText === '135%'
        && readouts.resetEnabled,
      JSON.stringify({
        lowA: lightLowBg?.a,
        highA: lightHighBg?.a,
        readouts,
      }));

    // 5. Verify host settings message payload reflects theme + both tint values.
    const latestHostSettings = await page.evaluate(() => window.__hostSettings.at(-1) || null);
    check('host settings message payload includes theme=ios, glassTintLight=1.4, and glassTintDark=1.35',
      Boolean(latestHostSettings)
        && latestHostSettings.theme === 'ios'
        && latestHostSettings.glassTintLight === '1.4'
        && latestHostSettings.glassTintDark === '1.35',
      JSON.stringify(latestHostSettings));

    // 6. Reload (without theme/tint URL overrides) and verify persistence via localStorage.
    await openViewer(page, base, 'track-time-ele.gpx', { lang: 'zh' });
    await page.waitForTimeout(260);
    await waitForLayout(page);
    await openThemesView(page);

    const afterReload = await page.evaluate(() => ({
      theme: document.documentElement.dataset.theme,
      mapTone: document.documentElement.dataset.mapTone,
      tintScale: getComputedStyle(document.documentElement).getPropertyValue('--lg-tint-scale').trim(),
      lightSlider: document.querySelector('[data-glass-tint-slider="light"]')?.value,
      darkSlider: document.querySelector('[data-glass-tint-slider="dark"]')?.value,
      lightLabel: document.querySelector('[data-glass-tint-tone="light"] .toolbox-glass-tint-value')?.textContent?.trim(),
      darkLabel: document.querySelector('[data-glass-tint-tone="dark"] .toolbox-glass-tint-value')?.textContent?.trim(),
    }));
    check('Liquid Glass theme and light/dark tint sliders persist across reload',
      afterReload.theme === 'ios'
        && afterReload.mapTone === 'light'
        && afterReload.tintScale === '1.4'
        && afterReload.lightSlider === '1.4'
        && afterReload.darkSlider === '1.35'
        && afterReload.lightLabel === '140%'
        && afterReload.darkLabel === '135%',
      JSON.stringify(afterReload));

    // Verify Reset button restores both tints to 100% and posts updated host settings.
    await page.click('[data-glass-tint-reset]');
    await page.waitForFunction(
      () => getComputedStyle(document.documentElement).getPropertyValue('--lg-tint-scale').trim() === '1',
      { timeout: 2000 },
    ).catch(() => {});
    await waitForLayout(page);
    const afterReset = await page.evaluate(() => ({
      tintScale: getComputedStyle(document.documentElement).getPropertyValue('--lg-tint-scale').trim(),
      lightSlider: document.querySelector('[data-glass-tint-slider="light"]')?.value,
      darkSlider: document.querySelector('[data-glass-tint-slider="dark"]')?.value,
      resetDisabled: document.querySelector('[data-glass-tint-reset]')?.disabled === true,
      hostSettings: window.__hostSettings.at(-1) || null,
    }));
    check('Reset button restores both tints to 100% and syncs host settings payload',
      afterReset.tintScale === '1'
        && afterReset.lightSlider === '1'
        && afterReset.darkSlider === '1'
        && afterReset.resetDisabled
        && afterReset.hostSettings?.glassTintLight === '1'
        && afterReset.hostSettings?.glassTintDark === '1',
      JSON.stringify(afterReset));

    // 7. Host URL query parameters take precedence over localStorage across origin-independent boots.
    const hostPrefPage = await context.newPage();
    const hostWatcher = await attachErrorWatchers(hostPrefPage);
    await mockExternalRequests(hostPrefPage);
    await openViewer(hostPrefPage, base, 'track-time-ele.gpx', {
      lang: 'zh',
      theme: 'ios',
      layer: 'road.osm',
      glassTintLight: '0.45',
      glassTintDark: '1.25',
    });
    await hostPrefPage.waitForTimeout(260);
    await waitForLayout(hostPrefPage);
    const queryLightScale = await hostPrefPage.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--lg-tint-scale').trim());
    await hostPrefPage.evaluate(() => window.trailViewer.selectLayer('satellite.esri'));
    await hostPrefPage.waitForFunction(
      () => document.documentElement.dataset.mapTone === 'dark'
        && getComputedStyle(document.documentElement).getPropertyValue('--lg-tint-scale').trim() === '1.25',
      { timeout: 2000 },
    ).catch(() => {});
    const queryDarkScale = await hostPrefPage.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--lg-tint-scale').trim());
    const hostPrefErrors = await hostWatcher.collect();
    await hostPrefPage.close();

    check('host URL query parameters override stored glass tint values for both light and dark tones',
      queryLightScale === '0.45' && queryDarkScale === '1.25'
        && hostPrefErrors.pageErrors.length === 0 && hostPrefErrors.cspViolations.length === 0,
      JSON.stringify({ queryLightScale, queryDarkScale, ...hostPrefErrors }));

    // 8. Zero page errors and zero CSP violations on main page.
    const { pageErrors, cspViolations } = await watcher.collect();
    check('zero uncaught page errors', pageErrors.length === 0, pageErrors.join(' | '));
    check('zero CSP violations', cspViolations.length === 0, JSON.stringify(cspViolations));

    await artifacts.capture(page, failures, pageErrors);
  } finally {
    await browser.close();
    server.close();
  }

  process.exit(finish('liquid-glass OK'));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
