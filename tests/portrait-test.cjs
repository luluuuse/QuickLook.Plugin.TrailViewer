// Test for a portrait window: the summary takes the width, the controls step down to a line under it, and
// nothing lands on top of anything else. A narrow screen used to squeeze the card into a column of numbers and
// then push the top corners onto one another.
//
//   NODE_PATH=<folder containing playwright-core> node tests/portrait-test.cjs [screenshot.png]
//
// Set CHROMIUM to a Chromium/Chrome executable if Playwright's own browser is not installed.
const path = require('path');
const { launchBrowser, waitForLayout } = require('./support/browser.cjs');
const { createChecker } = require('./support/assertions.cjs');
const { createArtifacts } = require('./support/artifacts.cjs');
const { startStaticServer } = require('./support/server.cjs');

const root = path.resolve(__dirname, '..');
const shot = process.argv[2] ? path.resolve(process.argv[2]) : null;
const { check, failures } = createChecker('portrait');
const artifacts = createArtifacts('portrait');

/** Every floating piece of chrome, with the space it occupies. Missing or zero-sized ones are left out. */
const measure = (page) => page.evaluate(() => {
  const parts = {};
  const add = (name, sel) => {
    const node = document.querySelector(sel);
    if (!node) return;
    const box = node.getBoundingClientRect();
    if (!box.width || !box.height) return;
    parts[name] = { l: Math.round(box.left), r: Math.round(box.right), t: Math.round(box.top), b: Math.round(box.bottom) };
  };
  add('info', '#info');
  add('splits', '#splits');
  add('trackSelector', '#track-selector');
  add('recap', '.recap-promo-switch');
  add('trackColor', '.track-color-switch');
  add('tools', '.toolbox-switch');
  add('zoom', '.leaflet-control-zoom');
  add('locate', '.locate-switch');
  add('layers', '.layer-switch');
  add('map3d', '.map3d-switch');
  add('pins', '.pins-switch');
  add('overview', '.waypoint-overview-switch');
  add('profile', '#profile');
  add('scale', '.leaflet-control-scale');
  add('credit', '.leaflet-control-attribution');
  const layout = ['inline', 'wrapped', 'docked']
    .find((name) => document.body.classList.contains(`layout-${name}`)) || '';
  return {
    w: innerWidth,
    h: innerHeight,
    stepped: document.body.classList.contains('stepped'),
    layout,
    parts,
  };
});

const overlap = (a, b) => {
  if (!a || !b) return 0;
  const w = Math.min(a.r, b.r) - Math.max(a.l, b.l);
  const h = Math.min(a.b, b.b) - Math.max(a.t, b.t);
  return w > 0 && h > 0 ? w * h : 0;
};

/** The pairs that share pixels, as text, so a failure names the two boxes instead of a number. */
function clashes(parts) {
  const names = Object.keys(parts);
  const hits = [];
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      const area = overlap(parts[names[i]], parts[names[j]]);
      if (area > 0) hits.push(`${names[i]}/${names[j]}=${area}`);
    }
  }
  return hits;
}

async function main() {
  const { server, base } = await startStaticServer(root);
  const browser = await launchBrowser();
  const pageErrors = [];

  const openAt = async (width, height, file = 'track-time-ele.gpx') => {
    const page = await browser.newPage({ viewport: { width, height }, locale: 'en-US' });
    await page.addInitScript(() => localStorage.setItem('trailviewer.infoDetails', 'full'));
    page.on('pageerror', (e) => pageErrors.push(e.message));
    await page.goto(`${base}/viewer/index.html?src=../tests/fixtures/${encodeURIComponent(file)}`);
    await page.waitForFunction(() => document.body.classList.contains('loaded'));
    await waitForLayout(page);
    return page;
  };

  // 1. A phone-shaped window (664x1111, the shape of the report that started this).
  const page = await openAt(664, 1111);
  await artifacts.start(page);
  const m = await measure(page);
  const p = m.parts;

  // The card hugs its own text: a portrait window is no reason to stretch it across the map.
  check('the summary keeps its own width', p.info.l === 10 && p.info.r < m.w * 0.65,
    `${p.info.l}..${p.info.r} in ${m.w}`);
  // Four rows in a column was the old behaviour. The split table now makes the card taller on purpose, but it
  // must still leave the majority of a portrait map visible above the profile.
  const portraitMapRoom = p.profile.t - p.info.t;
  check('the split-aware card leaves most of the portrait map visible',
    p.info.b - p.info.t < portraitMapRoom * 0.6, `${p.info.b - p.info.t} of ${portraitMapRoom} px`);

  const narrowPillVisible = await page.locator('.info-narrow-pill').isVisible();
  if (narrowPillVisible) {
    await page.locator('.info-narrow-pill').click();
    await waitForLayout(page);
  }
  const expandedM = narrowPillVisible ? await measure(page) : m;
  const expandedP = expandedM.parts;
  const pairs = await page.evaluate(() => [...document.querySelectorAll('#info .stats .pair')].map((n) => {
    const box = n.getBoundingClientRect();
    return { label: n.querySelector('dt').textContent, top: Math.round(box.top), left: Math.round(box.left) };
  }));
  check('the three headline numbers share a row',
    pairs.length === 6 && pairs[0].top === pairs[1].top && pairs[1].top === pairs[2].top,
    pairs.map((x) => `${x.label}@${x.top}`).join(' '));
  check('descent, time and points share the next',
    pairs[3].top === pairs[4].top && pairs[4].top === pairs[5].top && pairs[3].top > pairs[0].top,
    pairs.slice(3).map((x) => `${x.label}@${x.top}`).join(' '));
  // Three columns, not six numbers that happen to break into two lines.
  check('the columns line up between the two rows',
    pairs[3].left === pairs[0].left && pairs[4].left === pairs[1].left && pairs[5].left === pairs[2].left,
    pairs.map((x) => `${x.label}@${x.left}`).join(' '));

  // The three layout states are measured. This English card still leaves room for the controls in the top band,
  // so the new wrapped/docked states must not fire merely because the window is portrait.
  check('the measured top-band layout is used before docking', ['inline', 'wrapped'].includes(expandedM.layout), expandedM.layout);
  check('the zoom buttons sit beside the card', Math.abs(expandedP.zoom.l - expandedP.info.r - 8) <= 1,
    `${expandedP.zoom.l} vs ${expandedP.info.r}`);
  check('the switches share the top band',
    Math.abs(expandedP.zoom.t - expandedP.layers.t) <= 1 && Math.abs(expandedP.layers.t - expandedP.tools.t) <= 1,
    `${expandedP.zoom.t}/${expandedP.layers.t}/${expandedP.tools.t}`);
  const toolbarHeights = await page.evaluate(() => [
    '.layer-switch',
    '.pins-switch',
    '.waypoint-overview-switch',
    '.toolbox-switch',
  ].map((selector) => document.querySelector(selector))
    .filter(Boolean)
    .map((node) => Math.round(node.getBoundingClientRect().height)));
  check('all map tools use the same height',
    toolbarHeights.every((height) => height === 32), toolbarHeights.join('/'));

  check('nothing overlaps anything', clashes(p).length === 0, clashes(p).join(' ') || 'clean');
  check('the card does not reach the profile', p.info.b < p.profile.t, `${p.info.b} vs ${p.profile.t}`);

  // 1b. The window of the report: 849x1357 with the long file name. The card is wide, but not so wide that the
  //     top band is full -- the corner is free, so the switches belong in it. Stepping them down here left them
  //     hanging in the middle of the map, a hundred pixels of nothing to their left, which is what was reported.
  const report = await openAt(849, 1357, '2026-02-01-alpine-snow-traverse-1793781751910.gpx');
  const rm = await measure(report);
  check('the reported window keeps its switches in the corner',
    !rm.stepped && rm.parts.layers.t < 60,
    `${rm.stepped ? 'stepped' : 'top band'}, layers at ${rm.parts.layers.t}`);
  check('and the zoom stands at the card edge there',
    Math.abs(rm.parts.zoom.l - rm.parts.info.r - 8) <= 1,
    `${rm.parts.zoom.l} vs card ${rm.parts.info.r}`);
  check('and nothing overlaps there', clashes(rm.parts).length === 0, clashes(rm.parts).join(' ') || 'clean');
  await report.close();

  // 2. The other side of the breakpoint: a wide window keeps the old arrangement.
  const wide = await openAt(1200, 800);
  const wm = await measure(wide);
  check('a wide window keeps the toolbox', !!wm.parts.tools, wm.parts.tools ? 'shown' : 'hidden');
  check('and the card keeps its own width',
    wm.parts.info.r - wm.parts.info.l < wm.w * 0.4, `${wm.parts.info.r - wm.parts.info.l} of ${wm.w}`);
  check('the wide window has no overlaps', clashes(wm.parts).length === 0, clashes(wm.parts).join(' ') || 'clean');
  const wideNoMobileSplits = await wide.evaluate(() => (
    !document.querySelector('.profile-mobile-splits') && !document.querySelector('.profile-mobile-tracks')
  ));
  check('desktop wide window never renders mobile-only profile splits/tracks triggers', wideNoMobileSplits);
  await wide.close();

  // 3. The rule is the shape of the window, not its width: a 1000x1400 window is portrait even though it is
  //    wider than any phone, and the bar that collided there is the same bar.
  const tall = await openAt(1000, 1400);
  const tallM = await measure(tall);
  check('a wide-but-tall window is portrait too',
    tallM.parts.info.l === 10,
    `${tallM.parts.info.l}..${tallM.parts.info.r} in ${tallM.w}`);
  check('but here the card leaves the corner free, so nothing steps down',
    !tallM.stepped && tallM.parts.layers.t < 60,
    `${tallM.stepped ? 'stepped' : 'top band'}, layers at ${tallM.parts.layers.t}`);
  check('and nothing overlaps there', clashes(tallM.parts).length === 0, clashes(tallM.parts).join(' ') || 'clean');
  await tall.close();

  // Narrow landscape: not portrait, but still too narrow for the widescreen chrome. 900 is the awkward one --
  // wide enough to escape a width rule of yesteryear, too narrow for the bar and the layer switch together.
  for (const [w, h] of [[900, 620], [820, 600]]) {
    const narrow = await openAt(w, h);
    const nm = await measure(narrow);
    check(`a ${w}x${h} window is compact`,
      nm.parts.info.l === 10,
      `${nm.parts.info.l}..${nm.parts.info.r} in ${nm.w}`);
    check(`and ${w}x${h} has no overlaps`, clashes(nm.parts).length === 0, clashes(nm.parts).join(' ') || 'clean');
    await narrow.close();
  }
  const narrow = await openAt(820, 600);
  const nm = await measure(narrow);
  check('a narrow landscape window is compact too',
    nm.parts.info.l === 10,
    `${nm.parts.info.l}..${nm.parts.info.r} in ${nm.w}`);
  check('and has no overlaps', clashes(nm.parts).length === 0, clashes(nm.parts).join(' ') || 'clean');
  await narrow.close();

  const squat = await openAt(1100, 1000);
  const squatM = await measure(squat);
  check('a landscape window of the same size keeps the toolbox', !!squatM.parts.tools);
  check('and the card keeps its own width',
    squatM.parts.info.r - squatM.parts.info.l < squatM.w * 0.4,
    `${squatM.parts.info.r - squatM.parts.info.l} of ${squatM.w}`);
  await squat.close();

  // 4. Very narrow: the switches no longer fit beside the zoom, so they wrap instead of covering it.
  const tiny = await openAt(360, 740, 'waypoints-route.gpx');
  const tm = await measure(tiny);
  check('a 360 px window still has no overlaps', clashes(tm.parts).length === 0, clashes(tm.parts).join(' ') || 'clean');
  check('and it uses a clean top-band or docked tool layout', ['inline', 'wrapped', 'docked'].includes(tm.layout), tm.layout);
  check('the compact map tools share one row',
    new Set([tm.parts.tools.t, tm.parts.layers.t, tm.parts.pins.t, tm.parts.overview.t]).size === 1,
    `${tm.parts.tools.t}/${tm.parts.layers.t}/${tm.parts.pins.t}/${tm.parts.overview.t}`);
  check('the compact layer entry keeps a full accessible label',
    await tiny.$eval('.layer-menu-toggle', (node) => {
      const h = Math.round(node.getBoundingClientRect().height);
      return Boolean(node.getAttribute('aria-label')) && Boolean(node.dataset.short) && (h === 28 || h === 32);
    }));
  check('markers and list form one compact visual group',
    Math.abs(tm.parts.pins.r - tm.parts.overview.l) <= 1,
    `${tm.parts.pins.r} vs ${tm.parts.overview.l}`);
  check('the credit clears the scale bar',
    overlap(tm.parts.scale, tm.parts.credit) === 0,
    `${JSON.stringify(tm.parts.scale)} vs ${JSON.stringify(tm.parts.credit)}`);

  // 5. Mobile phone & embedded iframe with splits + waypoints + full toolbar: toolbar docks below the summary pill,
  //    while splits and zoom stack below the toolbar aligned to the same 10 px left margin.
  for (const [w, h, label, srcPath] of [
    [360, 740, '360x740 mobile (splits + waypoints)', '../site/demo/tracks/wugongshan-d1.gpx'],
    [328, 460, '328x460 embedded iframe (splits + waypoints)', '../site/demo/tracks/wugongshan-d1.gpx'],
  ]) {
    const mobile = await browser.newPage({ viewport: { width: w, height: h }, locale: 'zh-CN' });
    await mobile.addInitScript(() => localStorage.setItem('trailviewer.infoDetails', 'full'));
    mobile.on('pageerror', (e) => pageErrors.push(e.message));
    await mobile.goto(`${base}/viewer/index.html?src=${encodeURIComponent(srcPath)}`);
    await mobile.waitForFunction(() => document.body.classList.contains('loaded'));
    await waitForLayout(mobile);
    const mm = await measure(mobile);
    const mp = mm.parts;
    const toolTops = [mp.recap, mp.trackColor, mp.tools, mp.layers, mp.map3d, mp.pins, mp.overview]
      .filter(Boolean)
      .map((box) => box.t);
    const toolsBottom = Math.max(...[mp.recap, mp.trackColor, mp.tools, mp.layers, mp.map3d, mp.pins, mp.overview]
      .filter(Boolean)
      .map((box) => box.b));
    check(`${label} has no control overlaps`, clashes(mp).length === 0, clashes(mp).join(' ') || 'clean');
    check(`${label} keeps all top-right tools on one row`,
      Math.max(...toolTops) - Math.min(...toolTops) <= 1, toolTops.join('/'));
    check(`${label} aligns info, splits, and zoom at left=10`,
      mp.info.l === 10 && mp.splits.l === 10 && mp.zoom.l === 10,
      `info=${mp.info.l} splits=${mp.splits.l} zoom=${mp.zoom.l}`);
    check(`${label} layers info -> toolbar -> splits -> zoom without collisions`,
      mp.info.b < Math.min(...toolTops) && toolsBottom < mp.splits.t && mp.splits.b < mp.zoom.t,
      `info.b=${mp.info.b} tools=${Math.min(...toolTops)}..${toolsBottom} splits=${mp.splits.t}..${mp.splits.b} zoom.t=${mp.zoom.t}`);
    check(`${label} keeps pins and waypoint list joined on one row`,
      Boolean(mp.pins && mp.overview) && Math.abs(mp.pins.t - mp.overview.t) <= 1
        && Math.abs(mp.pins.r - mp.overview.l) <= 1,
      `${JSON.stringify(mp.pins)} vs ${JSON.stringify(mp.overview)}`);

    // Expanding the summary card on mobile must also avoid overlapping splits, toolbar, and zoom.
    if (w === 360) {
      await mobile.locator('.info-narrow-pill').click();
      await waitForLayout(mobile);
      const em = await measure(mobile);
      check('360x740 expanded summary still has no control overlaps',
        clashes(em.parts).length === 0, clashes(em.parts).join(' ') || 'clean');
    }
    await mobile.close();
  }

  // 6. Landing site mobile header: brand never collides with header actions in zh or en at 360 px.
  for (const lang of ['zh', 'en']) {
    const sitePage = await browser.newPage({ viewport: { width: 360, height: 740 } });
    await sitePage.addInitScript((targetLang) => localStorage.setItem('tv_site_lang', targetLang), lang);
    sitePage.on('pageerror', (e) => pageErrors.push(e.message));
    await sitePage.goto(`${base}/site/index.html`);
    await waitForLayout(sitePage);
    const header = await sitePage.evaluate(() => {
      const brand = document.querySelector('.brand');
      const actions = document.querySelector('.header-actions');
      const brandRect = brand.getBoundingClientRect();
      const actionsRect = actions.getBoundingClientRect();
      return {
        brandRight: Math.round(brandRect.right),
        actionsLeft: Math.round(actionsRect.left),
        brandOverflow: brand.scrollWidth > brand.clientWidth + 1,
        pageOverflow: document.documentElement.scrollWidth > innerWidth + 1,
      };
    });
    check(`landing site 360 px header (${lang}) has no brand/actions overlap`,
      header.brandRight <= header.actionsLeft && !header.brandOverflow && !header.pageOverflow,
      JSON.stringify(header));
    await sitePage.close();
  }

  // 7. Mobile touch Option A HUD (390x844 iPhone UA): single 40px top bar + right thumb rail (4) + bottom splits chip.
  const touchCtx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
    hasTouch: true,
    isMobile: true,
    locale: 'zh-CN',
  });
  const touchPage = await touchCtx.newPage();
  touchPage.on('pageerror', (e) => pageErrors.push(e.message));
  await touchPage.goto(`${base}/viewer/index.html?src=${encodeURIComponent('../site/demo/tracks/wugongshan-d1.gpx')}&app=1&theme=swiss&lang=zh`);
  await touchPage.waitForFunction(() => document.body.classList.contains('loaded'));
  await waitForLayout(touchPage);
  const touchM = await measure(touchPage);
  const touchExtra = await touchPage.evaluate(() => {
    const rect = (sel) => {
      const node = document.querySelector(sel);
      if (!node) return null;
      const b = node.getBoundingClientRect();
      return { l: Math.round(b.left), r: Math.round(b.right), t: Math.round(b.top), b: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height) };
    };
    return {
      mobileHud: document.body.classList.contains('mobile-hud'),
      openBtn: rect('.web-local-open-control'),
      locate: rect('.locate-switch:not(.web-local-open-control):not(.mobile-gps-switch)'),
      gps: rect('.mobile-gps-switch'),
      attrib: rect('.map-attrib-pill'),
      scale: rect('.leaflet-control-scale-line'),
      profileSplits: rect('.profile-mobile-splits'),
    };
  });
  const tp = touchM.parts;
  check('mobile touch 390x844 activates Option A mobile-hud with no overlaps',
    touchExtra.mobileHud && clashes(tp).length === 0, clashes(tp).join(' ') || 'clean');
  check('mobile touch hides zoom, seasonal recap, and top track-color clutter',
    !tp.zoom && !tp.recap && !tp.trackColor && !tp.splits,
    JSON.stringify({ zoom: tp.zoom, recap: tp.recap, trackColor: tp.trackColor, splits: tp.splits }));
  check('mobile touch aligns single 40 px top bar (info left; overview, toolbox, open right)',
    touchExtra.openBtn?.h === 40 && tp.info.b - tp.info.t === 40
      && tp.overview.b - tp.overview.t === 40 && tp.tools.b - tp.tools.t === 40
      && tp.info.l === 10 && tp.info.r < tp.overview.l && tp.overview.r < tp.tools.l
      && tp.tools.r < touchExtra.openBtn.l && touchExtra.openBtn.r === 380
      && touchExtra.openBtn.t === tp.info.t && tp.info.t === tp.overview.t && tp.overview.t === tp.tools.t,
    JSON.stringify({ info: tp.info, overview: tp.overview, tools: tp.tools, openBtn: touchExtra.openBtn }));
  check('mobile touch moves attribution above bottom-left scale and stacks 5 right rail buttons flush with profile',
    touchExtra.attrib?.l === 10 && touchExtra.scale && touchExtra.attrib.b <= touchExtra.scale.t + 2
      && tp.layers.r === 380 && tp.map3d.r === 380 && tp.pins.r === 380
      && touchExtra.locate?.r === 380 && touchExtra.gps?.r === 380
      && tp.layers.b < tp.map3d.t && tp.map3d.b < tp.pins.t && tp.pins.b < touchExtra.locate.t
      && touchExtra.locate.b < touchExtra.gps.t && touchExtra.gps.b < tp.profile.t
      && (tp.profile.t - touchExtra.gps.b) <= 22,
    JSON.stringify({
      attrib: touchExtra.attrib, scale: touchExtra.scale,
      layers: tp.layers, map3d: tp.map3d, pins: tp.pins, locate: touchExtra.locate, gps: touchExtra.gps, profile: tp.profile,
    }));
  check('mobile touch integrates splits trigger inside bottom profile bar and opens splits sheet above profile',
    Boolean(touchExtra.profileSplits && touchExtra.profileSplits.w > 0), JSON.stringify(touchExtra.profileSplits));
  await touchPage.locator('.profile-mobile-splits').click();
  await waitForLayout(touchPage);
  const splitsExpanded = await touchPage.evaluate(() => {
    const s = document.getElementById('splits')?.getBoundingClientRect();
    const pr = document.getElementById('profile')?.getBoundingClientRect();
    return s && pr ? { sBottom: Math.round(s.bottom), pTop: Math.round(pr.top), ok: s.bottom <= pr.top } : null;
  });
  check('mobile touch splits sheet expands cleanly above profile', Boolean(splitsExpanded?.ok), JSON.stringify(splitsExpanded));
  await touchPage.locator('.profile-mobile-splits').click();
  await waitForLayout(touchPage);

  // Verify toolbox is full-width, hides desktop-only update/help/disabled attachments, and fades scale, attribution & right rail.
  await touchPage.locator('.toolbox-switch > button').click();
  await touchPage.waitForSelector('#toolbox-panel:not([hidden])', { timeout: 10000 });
  await touchPage.evaluate(() => Promise.all(
    (document.getElementById('toolbox-panel')?.getAnimations() || []).map((a) => a.finished.catch(() => {})),
  ));
  await waitForLayout(touchPage);
  const mobileToolboxCheck = await touchPage.evaluate(() => {
    const panel = document.getElementById('toolbox-panel')?.getBoundingClientRect();
    const bottomOpacity = getComputedStyle(document.querySelector('#map .leaflet-bottom')).opacity;
    const attribEl = document.querySelector('.map-attrib-pill');
    const attribHidden = !attribEl || getComputedStyle(attribEl).opacity === '0';
    const locateOpacity = getComputedStyle(document.querySelector('#map .locate-switch:not(.web-local-open-control)')).opacity;
    const updateHidden = getComputedStyle(document.querySelector('.toolbox-version-btn')).display === 'none';
    const helpHidden = getComputedStyle(document.querySelector('.toolbox-help')).display === 'none';
    return {
      left: panel ? Math.round(panel.left) : -1,
      right: panel ? Math.round(panel.right) : -1,
      bottomHidden: bottomOpacity === '0',
      attribHidden,
      railHidden: locateOpacity === '0',
      updateHidden,
      helpHidden,
    };
  });
  check('mobile touch toolbox is full-width, hides desktop-only items, and suppresses scale/rail bleed',
    mobileToolboxCheck.left === 10 && mobileToolboxCheck.right === 380
      && mobileToolboxCheck.bottomHidden && mobileToolboxCheck.attribHidden && mobileToolboxCheck.railHidden
      && mobileToolboxCheck.updateHidden && mobileToolboxCheck.helpHidden,
    JSON.stringify(mobileToolboxCheck));
  await touchPage.locator('.toolbox-close').click();
  await waitForLayout(touchPage);

  // Verify expanded summary card hides flanking top-bar buttons to prevent bleed-through.
  await touchPage.locator('.info-narrow-pill').click();
  await waitForLayout(touchPage);
  const summaryExpandedCheck = await touchPage.evaluate(() => ({
    openHidden: getComputedStyle(document.querySelector('#map .web-local-open-control')).opacity === '0',
    toolsHidden: getComputedStyle(document.querySelector('#map .toolbox-switch')).opacity === '0',
  }));
  check('mobile touch expanded summary hides flanking top-bar buttons',
    summaryExpandedCheck.openHidden && summaryExpandedCheck.toolsHidden,
    JSON.stringify(summaryExpandedCheck));
  // Tap map outside summary to collapse it cleanly.
  await touchPage.mouse.click(195, 420);
  await waitForLayout(touchPage);

  // Verify compact mobile coordinate picker (slim top bar + bottom result card + touch hint without <kbd>).
  await touchPage.locator('.toolbox-switch > button').click();
  await touchPage.waitForSelector('#toolbox-panel:not([hidden])', { timeout: 10000 });
  await touchPage.locator('[data-tool="coordinates"]').click();
  await touchPage.waitForSelector('.toolbox-coordinate:not([hidden])', { timeout: 10000 });
  await touchPage.waitForFunction(() => document.getElementById('profile')?.classList.contains('collapsed'), { timeout: 3000 });
  await waitForLayout(touchPage);
  await touchPage.locator('[data-coordinate="start"]').click();
  await waitForLayout(touchPage);
  const coordCheck = await touchPage.evaluate(() => {
    const panelRect = document.getElementById('toolbox-panel')?.getBoundingClientRect();
    const sheetRect = document.querySelector('.toolbox-coordinate-sheet')?.getBoundingClientRect();
    const hintKbdCount = document.querySelectorAll('.coordinate-pick-hint kbd').length;
    const tagEl = document.querySelector('.coordinate-focus-tag');
    const tagHidden = !tagEl || getComputedStyle(tagEl).display === 'none';
    const profileCollapsed = Boolean(document.getElementById('profile')?.classList.contains('collapsed'));
    return {
      pickingBody: document.body.classList.contains('mobile-coord-picking'),
      topHeight: panelRect ? Math.round(panelRect.height) : 999,
      sheetVisible: Boolean(sheetRect && sheetRect.height > 40 && sheetRect.top > 500),
      hintKbdCount,
      tagHidden,
      profileCollapsed,
    };
  });
  check('mobile touch coordinate picker auto-collapses profile and uses slim top bar + bottom result card',
    coordCheck.pickingBody && coordCheck.topHeight < 120 && coordCheck.sheetVisible
      && coordCheck.hintKbdCount === 0 && coordCheck.tagHidden && coordCheck.profileCollapsed,
    JSON.stringify(coordCheck));
  await touchPage.locator('.toolbox-close').click();
  await waitForLayout(touchPage);
  const profileRestored = await touchPage.evaluate(() => !document.getElementById('profile')?.classList.contains('collapsed'));
  check('mobile touch coordinate picker restores elevation profile on exit', profileRestored);

  // Verify mobile editor Option A layout: full-width topbar, bottom 6-tool rail, adaptive bottom sheet, no kbd hint.
  await touchPage.locator('.toolbox-switch > button').click();
  await touchPage.waitForSelector('#toolbox-panel:not([hidden])', { timeout: 10000 });
  await touchPage.locator('[data-tool="edit"]').click();
  await touchPage.waitForSelector('body.is-editing .editor-topbar', { timeout: 10000 });
  await waitForLayout(touchPage);
  const editorMobileCheck = await touchPage.evaluate(() => {
    const top = document.querySelector('.editor-topbar')?.getBoundingClientRect();
    const titleBtn = document.querySelector('.editor-topbar-title')?.getBoundingClientRect();
    const diffPill = document.querySelector('.editor-diff-pill')?.getBoundingClientRect();
    const rail = document.querySelector('.editor-rail')?.getBoundingClientRect();
    const drawer = document.querySelector('.editor-drawer')?.getBoundingClientRect();
    const hint = document.querySelector('.editor-mode-hint');
    const zoomEl = document.querySelector('#map .leaflet-control-zoom');
    return {
      topLeft: top ? Math.round(top.left) : -1,
      topRight: top ? Math.round(top.right) : -1,
      titleNoOverlapDiff: Boolean(titleBtn && diffPill && titleBtn.width >= 24 && titleBtn.right <= diffPill.left + 1),
      railHorizontalBottom: Boolean(rail && rail.width > 300 && rail.height <= 50 && rail.bottom >= 820),
      drawerAdaptive: Boolean(drawer && drawer.height > 100 && drawer.height <= 310),
      hintHiddenWhileDrawerOpen: !hint || hint.hidden,
      zoomHidden: !zoomEl || getComputedStyle(zoomEl).display === 'none',
    };
  });
  check('mobile touch editor uses Option A topbar, bottom rail, adaptive drawer, and no overlaps',
    editorMobileCheck.topLeft === 10 && editorMobileCheck.topRight === 380
      && editorMobileCheck.titleNoOverlapDiff && editorMobileCheck.railHorizontalBottom
      && editorMobileCheck.drawerAdaptive && editorMobileCheck.hintHiddenWhileDrawerOpen
      && editorMobileCheck.zoomHidden,
    JSON.stringify(editorMobileCheck));

  // Clicking Save on mobile web opens the rename/format/download mobile save sheet.
  await touchPage.locator('.editor-topbar .editor-btn-primary').click();
  await touchPage.waitForSelector('.editor-mobile-save-card', { timeout: 10000 });
  const mobileSaveSheetOk = await touchPage.evaluate(() => {
    const input = document.querySelector('.editor-mobile-save-card input[type="text"]');
    const select = document.querySelector('.editor-mobile-save-card select');
    return Boolean(input && input.value.includes('-edited') && select);
  });
  check('mobile touch editor save button opens rename + format save sheet', mobileSaveSheetOk);
  await touchPage.locator('.editor-mobile-save-head .editor-btn').click();
  await waitForLayout(touchPage);

  // Verify Crop -> Append renders full height (not collapsed) and hides profile outside Profile Crop.
  await touchPage.locator('.editor-drawer .editor-segmented-tab').nth(2).click();
  await waitForLayout(touchPage);
  const appendCheck = await touchPage.evaluate(() => {
    const appendBox = document.querySelector('.editor-append-box')?.getBoundingClientRect();
    const section = document.querySelector('.editor-drawer-section');
    const profileEl = document.getElementById('profile');
    return {
      appendHeight: appendBox ? Math.round(appendBox.height) : 0,
      sectionScrollable: section ? getComputedStyle(section).overflowY === 'auto' : false,
      profileHidden: !profileEl || getComputedStyle(profileEl).display === 'none',
    };
  });
  check('mobile touch editor append tab renders full height, scrolls cleanly, and hides profile',
    appendCheck.appendHeight >= 90 && appendCheck.sectionScrollable && appendCheck.profileHidden,
    JSON.stringify(appendCheck));

  // Verify Waypoint Option A two-level list/detail view with lightweight snap bar (no double segmented tabs).
  await touchPage.locator('.editor-rail-btn').nth(4).click();
  await waitForLayout(touchPage);
  const wptListCheck = await touchPage.evaluate(() => {
    const segGroups = document.querySelectorAll('.editor-drawer .editor-segmented-tabs').length;
    const hasSnapBar = Boolean(document.querySelector('.editor-wpt-snap-bar'));
    const hasList = Boolean(document.querySelector('.editor-wpt-list'));
    const hasForm = Boolean(document.querySelector('.editor-wpt-form'));
    const profileHidden = getComputedStyle(document.getElementById('profile')).display === 'none';
    return { segGroups, hasSnapBar, hasList, hasForm, profileHidden };
  });
  check('mobile touch waypoint editor opens clean list view with single tab bar and hidden profile',
    wptListCheck.segGroups === 1 && wptListCheck.hasSnapBar && wptListCheck.hasList
      && !wptListCheck.hasForm && wptListCheck.profileHidden,
    JSON.stringify(wptListCheck));
  await touchPage.locator('.editor-wpt-list .editor-list-row').first().click();
  await waitForLayout(touchPage);
  const wptDetailCheck = await touchPage.evaluate(() => ({
    hasBack: Boolean(document.querySelector('.editor-wpt-back-btn')),
    hasForm: Boolean(document.querySelector('.editor-wpt-form')),
    hasList: Boolean(document.querySelector('.editor-wpt-list')),
  }));
  check('mobile touch waypoint row click enters clean single-waypoint detail edit view',
    wptDetailCheck.hasBack && wptDetailCheck.hasForm && !wptDetailCheck.hasList,
    JSON.stringify(wptDetailCheck));
  await touchPage.locator('.editor-wpt-back-btn').click();
  await waitForLayout(touchPage);

  // Verify mobile touch box-erase: entering "开始框选" collapses drawer, locks touch-action: none,
  // shows interactive pan toggle pill, and single-finger touch drag renders the selection box.
  await touchPage.locator('.editor-rail-btn').nth(1).click();
  await waitForLayout(touchPage);
  await touchPage.locator('.editor-mode-card').nth(2).click();
  await waitForLayout(touchPage);
  await touchPage.locator('.editor-touch-mode-toggle button').first().click();
  await waitForLayout(touchPage);
  const boxEraseTouchCheck = await touchPage.evaluate(() => {
    const mapEl = document.getElementById('map');
    const drawer = document.querySelector('.editor-drawer');
    const hintBtn = document.querySelector('.editor-mode-hint.is-interactive .editor-mode-hint-btn');
    const touchAction = mapEl ? getComputedStyle(mapEl).touchAction : '';
    const hasActiveClass = Boolean(mapEl?.classList.contains('editor-box-erase-active'));
    // Simulate single-finger touch drag on the map canvas
    mapEl.dispatchEvent(new PointerEvent('pointerdown', {
      bubbles: true, cancelable: true, pointerId: 11, pointerType: 'touch', button: 0, clientX: 120, clientY: 220,
    }));
    window.dispatchEvent(new PointerEvent('pointermove', {
      bubbles: true, cancelable: true, pointerId: 11, pointerType: 'touch', button: 0, clientX: 210, clientY: 310,
    }));
    const box = document.querySelector('.editor-box-select');
    const boxRect = box ? box.getBoundingClientRect() : null;
    window.dispatchEvent(new PointerEvent('pointercancel', {
      bubbles: true, cancelable: true, pointerId: 11, pointerType: 'touch', button: 0, clientX: 210, clientY: 310,
    }));
    return {
      drawerCollapsed: Boolean(drawer && drawer.hidden),
      hasActiveClass,
      touchAction,
      hasHintToggle: Boolean(hintBtn),
      boxDrawn: Boolean(boxRect && boxRect.width >= 70 && boxRect.height >= 70),
    };
  });
  check('mobile touch box-erase collapses drawer, locks touch-action, and draws selection box on touch drag',
    boxEraseTouchCheck.drawerCollapsed && boxEraseTouchCheck.hasActiveClass
      && boxEraseTouchCheck.touchAction === 'none' && boxEraseTouchCheck.hasHintToggle
      && boxEraseTouchCheck.boxDrawn,
    JSON.stringify(boxEraseTouchCheck));

  // Verify landscape phone compact layout (844x390 touch) activates mobile-landscape, auto-collapses profile,
  // exposes Share Track in mobile toolbox, and restores profile when rotating back to portrait.
  const landCtx = await browser.newContext({
    viewport: { width: 844, height: 390 },
    hasTouch: true,
    isMobile: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 15; vivo X200 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  });
  const landPage = await landCtx.newPage();
  landPage.on('pageerror', (err) => pageErrors.push(err.message));
  await landPage.goto(`${base}/viewer/index.html?src=${encodeURIComponent('../site/demo/tracks/wugongshan-d1.gpx')}&app=1&theme=swiss&lang=zh`);
  await landPage.waitForFunction(() => document.body.classList.contains('loaded'));
  await waitForLayout(landPage);
  const landCheck = await landPage.evaluate(() => {
    const rect = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) };
    };
    const info = rect('#info');
    const layer = rect('.layer-switch');
    const map3d = rect('.map3d-switch');
    const pins = rect('.pins-switch');
    const overview = rect('.waypoint-overview-switch');
    const toolbox = rect('.toolbox-switch');
    const open = rect('.web-local-open-control');
    const locate = rect('.locate-switch:not(.web-local-open-control):not(.mobile-gps-switch)');
    const gps = rect('.mobile-gps-switch');
    const topRow = [info, layer, map3d, pins, overview, toolbox, open].filter(Boolean);
    const sameTop = topRow.every((b) => Math.abs(b.t - topRow[0].t) <= 2);
    const sorted = [...topRow].sort((a, b) => a.l - b.l);
    let topOverlap = false;
    for (let i = 1; i < sorted.length; i += 1) {
      if (sorted[i - 1].r > sorted[i].l + 1) topOverlap = true;
    }
    const overviewSpanW = Math.round(document.querySelector('.waypoint-overview-switch button > span')?.getBoundingClientRect().width || 0);
    const pinsSpanW = Math.round(document.querySelector('.pins-switch button > span:not(.dot)')?.getBoundingClientRect().width || 0);
    return {
      hasMobileHud: document.body.classList.contains('mobile-hud'),
      hasMobileLandscape: document.body.classList.contains('mobile-landscape'),
      profileCollapsed: Boolean(document.querySelector('#profile.collapsed')),
      infoWidth: info?.w || 0,
      infoHeight: info?.h || 0,
      sameTop,
      topOverlap,
      overviewSpanW,
      pinsSpanW,
      locateGpsSameRow: Boolean(locate && gps && Math.abs(locate.t - gps.t) <= 2 && locate.r <= gps.l + 1),
    };
  });
  check('landscape phone (844x390 touch) uses Option A horizontal top bar, pure icon buttons, compact #info, and side-by-side Fit+GPS',
    landCheck.hasMobileHud
      && landCheck.hasMobileLandscape
      && landCheck.profileCollapsed
      && landCheck.infoWidth <= 300
      && landCheck.infoHeight <= 36
      && landCheck.sameTop
      && !landCheck.topOverlap
      && landCheck.overviewSpanW <= 2
      && landCheck.pinsSpanW <= 2
      && landCheck.locateGpsSameRow,
    JSON.stringify(landCheck));

  await landPage.locator('.toolbox-switch > button[data-toolbox="open"]').click();
  await landPage.waitForSelector('#toolbox-panel:not([hidden])');
  const landscapeToolbox = await landPage.evaluate(() => {
    const panel = document.getElementById('toolbox-panel');
    const r = panel?.getBoundingClientRect();
    const shareBtn = document.querySelector('#toolbox-panel [data-tool="share-track"]');
    return {
      shareVisible: Boolean(shareBtn && !shareBtn.hidden),
      width: Math.round(r?.width || 0),
      left: Math.round(r?.left || 0),
    };
  });
  check('landscape mobile toolbox is a right-side card (not full-width) and exposes Share Track',
    landscapeToolbox.shareVisible && landscapeToolbox.width <= 370 && landscapeToolbox.left >= 400,
    JSON.stringify(landscapeToolbox));
  await landPage.locator('#toolbox-panel .toolbox-close').click();

  // Expanding #profile in landscape keeps bottom-right Fit+GPS clear of top bar, and touch scrub auto-dismisses after release.
  await landPage.locator('#profile .profile-collapse-toggle').click();
  await landPage.waitForTimeout(240);
  await waitForLayout(landPage);
  const landExpanded = await landPage.evaluate(() => {
    const topBarBottom = Math.round(document.querySelector('.web-local-open-control')?.getBoundingClientRect().bottom || 0);
    const gpsTop = Math.round(document.querySelector('.mobile-gps-switch')?.getBoundingClientRect().top || 0);
    const layerTop = Math.round(document.querySelector('.layer-switch')?.getBoundingClientRect().top || 0);
    const profileH = Math.round(document.getElementById('profile')?.getBoundingClientRect().height || 0);
    return { topBarBottom, gpsTop, layerTop, profileH, clearance: gpsTop - topBarBottom };
  });
  check('landscape expanded profile keeps Fit+GPS well below top bar with zero top overflow',
    landExpanded.layerTop >= 4 && landExpanded.clearance >= 60 && landExpanded.profileH <= 122,
    JSON.stringify(landExpanded));

  const scrubAutoDismiss = await landPage.evaluate(async () => {
    const svg = document.querySelector('#profile .chart svg');
    const readout = document.querySelector('#profile .readout');
    if (!svg || !readout) return { ok: false };
    const r = svg.getBoundingClientRect();
    const startX = r.left + r.width * 0.25;
    const endX = r.left + r.width * 0.55;
    const y = r.top + r.height * 0.5;
    svg.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 11, pointerType: 'touch', clientX: startX, clientY: y, bubbles: true }));
    window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 11, pointerType: 'touch', clientX: endX, clientY: y, bubbles: true }));
    await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
    const visibleDuringDrag = !readout.hidden;
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 11, pointerType: 'touch', clientX: endX, clientY: y, bubbles: true }));
    const visibleRightAfter = !readout.hidden;
    await new Promise((res) => setTimeout(res, 1450));
    const hiddenAfterDelay = readout.hidden;
    return { visibleDuringDrag, visibleRightAfter, hiddenAfterDelay };
  });
  check('touch profile single-finger scrub shows readout during drag and auto-dismisses after release',
    scrubAutoDismiss.visibleDuringDrag && scrubAutoDismiss.visibleRightAfter && scrubAutoDismiss.hiddenAfterDelay,
    JSON.stringify(scrubAutoDismiss));

  // Re-collapse before testing portrait rotation restore
  await landPage.locator('#profile .profile-collapse-toggle').click();
  await landPage.waitForTimeout(200);
  await waitForLayout(landPage);

  // Rotate back to portrait (390x844) -> mobile-landscape clears and auto-collapsed profile restores.
  await landPage.setViewportSize({ width: 390, height: 844 });
  await waitForLayout(landPage);
  const rotatedBack = await landPage.evaluate(() => ({
    hasMobileLandscape: document.body.classList.contains('mobile-landscape'),
    profileCollapsed: Boolean(document.querySelector('#profile.collapsed')),
  }));
  check('rotating from landscape back to portrait restores auto-collapsed elevation profile',
    !rotatedBack.hasMobileLandscape && !rotatedBack.profileCollapsed,
    JSON.stringify(rotatedBack));
  await landCtx.close();

  await touchCtx.close();

  if (shot) await page.screenshot({ path: shot });
  check('the page raised no errors', pageErrors.length === 0, pageErrors.join(' | '));
  await artifacts.capture(page, failures, pageErrors);

  await tiny.close();
  await page.close();
  await browser.close();
  server.close();

  console.log(failures.length === 0 ? '\nall checks passed' : `\n${failures.length} failed`);
  process.exit(failures.length === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
