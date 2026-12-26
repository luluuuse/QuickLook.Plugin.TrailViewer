// Layer-source tests: the former Map category now lives under Road, while Terrain groups CyclOSM,
// OpenHikingMap and OpenTopoMap behind one compact source menu. Requests are stubbed so the suite stays offline.
//
//   NODE_PATH=<folder containing playwright-core> node tests/terrain-test.cjs [screenshot.png]
//
// Set CHROMIUM to a Chromium/Chrome executable if Playwright's own browser is not installed.
const fs = require('fs');
const path = require('path');
const {
  launchBrowser,
  switchLanguage,
  waitForLayout,
  waitForTiles,
} = require('./support/browser.cjs');
const { createChecker } = require('./support/assertions.cjs');
const { createArtifacts } = require('./support/artifacts.cjs');
const { startStaticServer } = require('./support/server.cjs');

const root = path.resolve(__dirname, '..');
const shot = process.argv[2] ? path.resolve(process.argv[2]) : null;
const fixture = 'waypoints-route.gpx';
const { check, failures, finish } = createChecker('terrain');
const artifacts = createArtifacts('terrain');

async function main() {
  const { server, base } = await startStaticServer(root);
  const browser = await launchBrowser();
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 }, locale: 'en-US' });
  await artifacts.start(page);
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  const cspViolations = [];
  page.on('console', (message) => {
    if (/Content Security Policy/i.test(message.text())) cspViolations.push(message.text());
  });

  const tileRequests = [];
  const tile = fs.readFileSync(path.join(root, 'tests/fixtures/photo.png'));
  const tilePattern = /tile\.openstreetmap\.fr\/hot|tile-cyclosm\.openstreetmap\.fr\/cyclosm|tile\.openmaps\.fr\/(?:openhikingmap|opentopomap)|tile\.opentopomap\.org|t\d\.tianditu\.gov\.cn/;
  await page.route(tilePattern, (route) => {
    tileRequests.push({ url: route.request().url(), headers: route.request().headers() });
    route.fulfill({ body: tile, contentType: 'image/png' });
  });

  const open = async () => {
    await page.goto(`${base}/viewer/index.html?src=../tests/fixtures/${fixture}`);
    await page.waitForFunction(() => document.body.classList.contains('loaded'));
    await waitForLayout(page);
  };
  const requestsFor = (fragment) => tileRequests.filter((request) => request.url.includes(fragment));
  const openLayers = async () => {
    if (await page.locator('.layer-source-menu').evaluate((node) => node.hidden)) {
      await page.locator('.layer-menu-toggle').click();
      await waitForLayout(page);
    }
  };
  const chooseCategory = async (category) => {
    await openLayers();
    await page.locator(`.layer-category-button[data-layer="${category}"]`).click();
    await waitForLayout(page);
  };
  const chooseSource = async (category, provider) => {
    await chooseCategory(category);
    await page.locator(`.layer-provider-option[data-provider="${provider}"]`).click();
    await waitForLayout(page);
  };

  await page.goto(`${base}/viewer/index.html`);
  await page.evaluate(() => localStorage.removeItem('trailviewer.layer'));
  await open();

  const layerEntry = await page.locator('.layer-menu-toggle').evaluate((node) => ({
    label: node.querySelector('.layer-menu-label').textContent,
    icon: node.querySelector('svg')?.dataset.icon,
    expanded: node.getAttribute('aria-expanded'),
  }));
  check('the four map types share one visible layer entry',
    layerEntry.label === 'Satellite' && layerEntry.icon === 'layer-satellite'
      && layerEntry.expanded === 'false', JSON.stringify(layerEntry));
  check('the Esri satellite source is the default',
    await page.evaluate(() => window.trailViewer.layer()) === 'satellite.esri');
  check('the source menu starts closed',
    await page.locator('.layer-source-menu').evaluate((node) => node.hidden));
  check('no terrain tile before it is asked for', requestsFor('/cyclosm/').length === 0);

  await openLayers();
  const layerSurface = await page.locator('.layer-source-menu').evaluate((node) => {
    const style = getComputedStyle(node);
    return { background: style.backgroundColor, filter: style.backdropFilter };
  });
  check('the map layer panel uses the shared translucent tool surface',
    layerSurface.background === 'rgba(24, 24, 24, 0.78)'
      && layerSurface.filter.includes('blur(14px)')
      && layerSurface.filter.includes('saturate(0.9)'),
    JSON.stringify(layerSurface));
  const categoryLabels = await page.$$eval('.layer-category-button', (nodes) => nodes.map((node) => node.textContent));
  check('the layer panel exposes four map types', categoryLabels.length === 4, categoryLabels.join('/'));
  check('the former Map category is now Road',
    categoryLabels.join('/') === 'Road/Terrain/Satellite/Custom', categoryLabels.join('/'));
  check('the layer entry exposes its expanded state',
    await page.getAttribute('.layer-menu-toggle', 'aria-expanded') === 'true');
  check('the active map type is checked in the layer panel',
    await page.getAttribute('.layer-category-button[data-layer="satellite"]', 'aria-checked') === 'true');
  check('the expanded layer menu shows the Q / E category shortcut',
    await page.textContent('.layer-section-heading-row .control-key') === 'Q / E');
  await page.click('.layer-category-button[data-layer="road"]');
  await waitForLayout(page);
  check('the road menu offers key-free OSM only',
    (await page.$$eval('.layer-source-menu button[data-provider]:not([hidden])',
      (nodes) => nodes.map((node) => node.textContent))).join('/')
      === 'OpenStreetMap');
  check('the layer menu exposes all three transparent overlays',
    (await page.$$eval('.layer-overlay-chip', (nodes) => nodes.map((node) => node.dataset.overlay))).join('/')
      === 'hiking/cycling/pistes');
  await page.locator('.layer-settings-button').click();
  await waitForLayout(page);
  check('no-map control is no longer inside map settings',
    await page.locator('.layer-settings-view [data-no-map]').count() === 0);
  check('map settings no longer has a standalone Tianditu key row',
    await page.locator('.layer-settings-view .layer-key-row').count() === 0);
  await page.keyboard.press('Escape');
  check('Escape returns from settings to the layer list',
    await page.locator('.layer-settings-view').evaluate((node) => node.hidden)
      && await page.locator('.layer-settings-button').evaluate((node) => document.activeElement === node));
  await page.keyboard.press('Escape');
  check('Escape returns focus to the layer entry',
    await page.locator('.layer-menu-toggle').evaluate((node) => document.activeElement === node));

  await chooseCategory('terrain');
  await waitForTiles(page, 'cyclosm');
  check('opening Terrain selects the remembered CyclOSM default',
    await page.evaluate(() => window.trailViewer.layer()) === 'terrain.cyclosm');
  check('the layer entry follows the current terrain category icon',
    await page.locator('.layer-menu-toggle').evaluate((node) =>
      node.querySelector('.layer-menu-label').textContent === 'Terrain'
      && node.querySelector('svg')?.dataset.icon === 'layer-terrain'));
  check('the Terrain category is active',
    await page.locator('.layer-category-button[data-layer="terrain"]').evaluate((node) => node.classList.contains('active')));
  check('the layer panel is labelled',
    await page.locator('.layer-source-menu').evaluate((node) => !node.hidden
      && node.querySelector('.layer-source-heading').textContent === 'Map layers'));
  check('the menu exposes all three terrain sources',
    (await page.$$eval('.layer-provider-option:not([hidden])', (nodes) => nodes.map((node) => node.textContent)))
      .join('/') === 'CyclOSM/OpenHikingMap/OpenTopoMap');
  check('the current provider is checked',
    await page.locator('.layer-source-menu button[data-provider="terrain.cyclosm"]')
      .getAttribute('aria-checked') === 'true');
  await page.evaluate(() => {
    window.__terrainTile = [...document.querySelectorAll('.leaflet-tile-pane img')]
      .find((image) => image.src.includes('/cyclosm/'));
  });
  await page.locator('.layer-menu-toggle').click();
  await waitForLayout(page);
  check('closing the menu does not rebuild the active tiles',
    await page.evaluate(() => window.__terrainTile
      && [...document.querySelectorAll('.leaflet-tile-pane img')].includes(window.__terrainTile)));
  await page.locator('.layer-menu-toggle').click();
  await waitForLayout(page);
  check('reopening the menu does not rebuild the active tiles',
    await page.evaluate(() => window.__terrainTile
      && [...document.querySelectorAll('.leaflet-tile-pane img')].includes(window.__terrainTile)));
  await page.keyboard.press('Escape');
  check('Escape closes the source menu',
    await page.locator('.layer-source-menu').evaluate((node) => node.hidden));
  await openLayers();
  await waitForLayout(page);

  await chooseSource('terrain', 'terrain.openHiking');
  await waitForTiles(page, 'openhikingmap');
  const hiking = requestsFor('/openhikingmap/');
  check('OpenHikingMap is selected', await page.evaluate(() => window.trailViewer.layer()) === 'terrain.openHiking');
  check('the layer entry keeps the terrain category text as the source changes',
    await page.locator('.layer-menu-toggle').evaluate((node) =>
      node.querySelector('.layer-menu-label').textContent === 'Terrain'
      && node.querySelector('svg')?.dataset.icon === 'layer-terrain'));
  check('OpenHikingMap uses the documented no-query URL',
    hiking.length > 0 && hiking.every((request) => new URL(request.url).pathname.match(/^\/openhikingmap\/\d+\/\d+\/\d+\.png$/))
      && hiking.every((request) => new URL(request.url).search === ''));
  check('the CyclOSM tiles are removed',
    await page.evaluate(() => ![...document.querySelectorAll('.leaflet-tile-pane img')]
      .some((image) => image.src.includes('/cyclosm/'))));

  await chooseSource('terrain', 'terrain.openTopo');
  await waitForTiles(page, 'opentopomap');
  const topo = requestsFor('tile.openmaps.fr/opentopomap');
  check('OpenTopoMap is selected', await page.evaluate(() => window.trailViewer.layer()) === 'terrain.openTopo');
  check('OpenTopoMap requests its default OpenMaps mirror tile path',
    topo.length > 0 && topo.every((request) => new URL(request.url).pathname.match(/^\/opentopomap\/\d+\/\d+\/\d+\.png$/)));

  await page.evaluate(() => window.trailViewer.selectLayer('road'));
  await page.waitForFunction(() => ![...document.querySelectorAll('.leaflet-tile-pane img')]
    .some((image) => image.src.includes('opentopomap')));
  check('selecting a category returns to its default provider',
    await page.evaluate(() => window.trailViewer.layer()) === 'road.osm');
  check('switching category closes the source menu',
    await page.locator('.layer-source-menu').evaluate((node) => node.hidden));
  check('the road category is active',
    await page.locator('.layer-category-button[data-layer="road"]').evaluate((node) => node.classList.contains('active')));

  await page.keyboard.press('e');
  await waitForLayout(page);
  check('Q / E returns to the last terrain provider',
    await page.evaluate(() => window.trailViewer.layer()) === 'terrain.openTopo');
  await open();
  check('the chosen terrain provider survives a reload',
    await page.evaluate(() => window.trailViewer.layer()) === 'terrain.openTopo');

  await page.evaluate(() => window.trailViewer.selectLayer('none'));
  await page.waitForFunction(() => document.body.classList.contains('no-map'));
  check('No map remains available through the compatibility API',
    await page.evaluate(() => window.trailViewer.layer()) === 'none');
  await openLayers();
  await waitForLayout(page);
  check('the no-map grid icon sits immediately before map settings',
    await page.locator('[data-no-map]').evaluate((button) => {
      const settings = document.querySelector('.layer-settings-button');
      return button.nextElementSibling === settings
        && button.querySelector('svg')?.dataset.icon === 'map-grid'
        && button.getAttribute('aria-checked') === 'true'
        && document.querySelector('.layer-menu-label').textContent === 'Grid'
        && /无底图|No-map/i.test(button.title);
    }));
  const noMapActiveStyle = await page.locator('[data-no-map]').evaluate((button) => {
    const style = getComputedStyle(button);
    return {
      background: style.backgroundColor,
      color: style.color,
      shadow: style.boxShadow,
    };
  });
  check('the active no-map icon uses the shared accent active state',
    noMapActiveStyle.background === 'rgb(35, 79, 121)'
      && noMapActiveStyle.color === 'rgb(143, 217, 255)'
      && noMapActiveStyle.shadow.includes('rgb(47, 155, 255)'),
    JSON.stringify(noMapActiveStyle));
  check('no-map mode does not repeat itself as a provider row',
    await page.locator('.layer-main-view .layer-menu-section').nth(1)
      .evaluate((node) => node.hidden && node.getClientRects().length === 0));
  await page.locator('[data-no-map]').click();
  await waitForLayout(page);
  check('turning no-map off restores the previous map source',
    await page.evaluate(() => window.trailViewer.layer()) === 'terrain.openTopo'
      && !(await page.locator('body').evaluate((node) => node.classList.contains('no-map'))));
  await page.locator('[data-no-map]').click();
  await waitForLayout(page);
  await page.keyboard.press('Escape');

  await switchLanguage(page, 'zh');
  await openLayers();
  const zhLabels = await page.$$eval('.layer-category-button', (nodes) => nodes.map((node) => node.textContent));
  check('the categories are translated', zhLabels.join('/') === '路网/地形/卫星/定制', zhLabels.join('/'));
  await page.locator('.layer-category-button[data-layer="terrain"]').click();
  await waitForLayout(page);
  check('the Chinese source menu is translated',
    await page.locator('.layer-source-heading').textContent() === '地图图层');
  check('the Chinese OSM source omits the humanitarian-style suffix',
    await page.locator('.layer-source-menu button[data-provider="road.osm"]').textContent() === 'OpenStreetMap');
  const zhTitle = await page.getAttribute('.layer-menu-toggle', 'title');
  check('the layer entry names the current type and source', /地形/.test(zhTitle)
    && /OpenTopoMap/.test(zhTitle), zhTitle);

  await chooseSource('terrain', 'terrain.cyclosm');
  await waitForTiles(page, 'cyclosm');
  await page.setViewportSize({ width: 360, height: 740 });
  await openLayers();
  await waitForLayout(page);
  await page.waitForTimeout(220);
  const narrowMenu = await page.locator('.layer-source-menu').boundingBox();
  check('the source menu stays 320 px wide and right-aligned in a narrow window',
    narrowMenu && Math.abs(narrowMenu.width - 320) < 1
      && Math.abs(narrowMenu.x + narrowMenu.width - 350) < 1
      && narrowMenu.y >= 0 && narrowMenu.y + narrowMenu.height <= 740,
    JSON.stringify(narrowMenu));
  await page.screenshot({ path: shot || path.join(root, 'terrain-layer.png') });

  // Unified API Key preset flow: add Tianditu Road from Map Settings -> Add source -> API Key.
  await page.setViewportSize({ width: 1000, height: 720 });
  if (await page.locator('.layer-source-menu').evaluate((node) => node.hidden)) {
    await openLayers();
  }
  await page.locator('.layer-settings-button').click();
  await waitForLayout(page);
  await page.locator('.layer-custom-add-btn').click();
  await waitForLayout(page);
  await page.locator('.layer-custom-mode-tab[data-custom-mode="keyed"]').click();
  await waitForLayout(page);
  await page.locator('.layer-custom-preset-chip[data-custom-preset="tianditu-road"]').click();
  await page.locator('input[data-custom-api-key]').fill('0123456789abcdef0123456789abcdef');
  await page.locator('.layer-custom-save').click();
  await waitForTiles(page, 'vec_w/wmts');
  const roadCustom = requestsFor('tianditu.gov.cn').filter((request) => {
    const url = new URL(request.url);
    return url.pathname.includes('_w/wmts')
      && url.searchParams.get('tk') === '0123456789abcdef0123456789abcdef';
  });
  check('Tianditu road preset activates as a custom source with both base and label layers',
    await page.evaluate(() => String(window.trailViewer.layer()).startsWith('custom.'))
      && roadCustom.some((request) => request.url.includes('/vec_w/wmts'))
      && roadCustom.some((request) => request.url.includes('/cva_w/wmts')));

  check('no page errors', pageErrors.length === 0, pageErrors[0]);
  check('no CSP violations', cspViolations.length === 0, cspViolations[0]);

  await artifacts.capture(page, failures, pageErrors);
  await browser.close();
  server.close();
  process.exit(finish());
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
