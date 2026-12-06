// Waypoint insight phase 2: full-text classification, icon hints, nearby merging and compact manual fixes.
const path = require('path');
const { launchBrowser, openViewer, switchLanguage, waitForLayout } = require('./support/browser.cjs');
const { createChecker } = require('./support/assertions.cjs');
const { createArtifacts } = require('./support/artifacts.cjs');
const { startStaticServer } = require('./support/server.cjs');

const root = path.resolve(__dirname, '..');
const shot = process.argv[2] ? path.resolve(process.argv[2]) : null;
const { check, failures } = createChecker('insights2');
const artifacts = createArtifacts('insights2');

async function main() {
  const { server, base } = await startStaticServer(root);
  const browser = await launchBrowser();
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 }, locale: 'en-US' });
  await artifacts.start(page);
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await openViewer(page, base, 'kml-insights-phase2.kml');
  await page.locator('.waypoint-overview-switch button').click();
  const collapsed = await page.evaluate(() => ({
    rows: document.querySelectorAll('.waypoint-overview-item').length,
    editors: document.querySelectorAll('.waypoint-correct-button').length,
    menus: document.querySelectorAll('.waypoint-correct-menu').length,
    sliders: document.querySelectorAll('.waypoint-route-brief, .waypoint-overview-filters').length,
  }));
  check('overview rows stay clean without inline correction controls',
    collapsed.rows === 8 && collapsed.editors === 0 && collapsed.menus === 0 && collapsed.sliders === 0,
    JSON.stringify(collapsed));

  await page.locator('.waypoint-filter-trigger').click();
  const initial = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.waypoint-overview-item')].map((node) => ({
      name: node.querySelector('.heading strong')?.textContent,
      primary: node.dataset.primary || '',
      meta: node.querySelector('.meta')?.textContent || '',
      merged: node.querySelector('.waypoint-meta-chip.is-merged')?.textContent || '',
      mergedTitle: node.querySelector('.waypoint-meta-chip.is-merged')?.getAttribute('title') || '',
      badges: [...node.querySelectorAll('.waypoint-insight-badge')].map((badge) => badge.textContent),
      evidence: node.querySelector('.waypoint-evidence')?.textContent || '',
      possible: [...node.querySelectorAll('.waypoint-insight-badge.possible')].map((badge) => badge.textContent),
    }));
    return {
      rows,
      chips: [...document.querySelectorAll('.insight-filter')].map((node) => node.textContent),
      filterOpen: document.querySelector('.waypoint-filter-trigger')?.getAttribute('aria-expanded'),
    };
  });

  check('nearby waypoints merge only in the overview',
    initial.rows.length === 8
      && initial.rows.some((row) => row.name === '水源 / 营地'
        && row.merged === '×2'
        && /2 nearby points merged/.test(row.mergedTitle)),
    initial.rows.map((row) => `${row.name}:${row.meta}:${row.merged}`).join('|'));
  check('the merged row carries both water and camp badges',
    initial.rows.find((row) => row.name === '水源 / 营地')?.badges.join('|') === 'Water|Camp',
    initial.rows.find((row) => row.name === '水源 / 营地')?.badges.join('|'));
  check('icon hints classify a generic marker as possible water',
    initial.rows.find((row) => row.name === '图标点')?.primary === 'water'
      && initial.rows.find((row) => row.name === '图标点')?.possible.includes('Water'),
    JSON.stringify(initial.rows.find((row) => row.name === '图标点')));
  check('the compact filter menu keeps important semantic locations one click away',
    initial.filterOpen === 'true' && initial.chips.includes('Important 6'),
    initial.chips.join('|'));
  check('new support categories are exposed in filters',
    ['Rescue 1', 'Bailout 2', 'Supply 1', 'Crossing 1', 'Viewpoint 1']
      .every((label) => initial.chips.includes(label)), initial.chips.join('|'));

  const long = initial.rows.find((row) => row.name === '长文字提示');
  check('full-description classification survives display truncation without rendering evidence line',
    long?.primary === 'danger' && long?.badges.includes('Danger') && (long?.evidence || '') === '',
    JSON.stringify(long));

  // Verify O(1) selection updates keep existing row DOM nodes intact when clicking between rows
  await page.locator('.waypoint-filter-trigger').click();
  await page.evaluate(() => {
    const first = document.querySelector('.waypoint-overview-item');
    if (first) first.dataset.keepNode = '1';
  });
  await page.locator('.waypoint-overview-item', { hasText: '木桥' }).click();
  await waitForLayout(page);
  const selectionCheck = await page.evaluate(() => ({
    keptNode: document.querySelector('.waypoint-overview-item')?.dataset.keepNode === '1',
    selectedName: document.querySelector('.waypoint-overview-item.selected .heading strong')?.textContent || '',
  }));
  check('clicking a waypoint updates selection in place without rebuilding rows',
    selectionCheck.keptNode && selectionCheck.selectedName === '木桥',
    JSON.stringify(selectionCheck));

  await switchLanguage(page, 'zh');
  await page.locator('.waypoint-filter-trigger').click();
  const translated = await page.evaluate(() => ({
    chips: [...document.querySelectorAll('.insight-filter')].map((node) => node.textContent),
    filter: document.querySelector('.waypoint-filter-trigger')?.textContent,
  }));
  check('phase-two categories and compact controls follow the language',
    translated.chips.includes('救援 1') && translated.chips.includes('下撤 2')
      && /筛选/.test(translated.filter || ''),
    JSON.stringify(translated));

  if (shot) await page.screenshot({ path: shot });
  check('no page errors', pageErrors.length === 0, pageErrors.join('; '));
  await artifacts.capture(page, failures, pageErrors);
  await browser.close();
  server.close();
  console.log(failures.length === 0 ? '\nwaypoint insights phase two OK'
    : `\n${failures.length} phase-two insight checks failed`);
  process.exitCode = failures.length === 0 ? 0 : 1;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
