// Track editor E2E: entry/exit, 4-zone layout, crop/topology/waypoint, undo/redo, dirty guard & Brush-to-Crop.
const path = require('path');
const { launchBrowser, openViewer, waitForLayout } = require('./support/browser.cjs');
const { createChecker } = require('./support/assertions.cjs');
const { startStaticServer } = require('./support/server.cjs');

const root = path.resolve(__dirname, '..');
const { check, failures } = createChecker('editor');

async function run() {
  const { server, base } = await startStaticServer(root);
  const browser = await launchBrowser();
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    await openViewer(page, base, 'track-time-ele.gpx');
    await waitForLayout(page);

    // Switch colorMode to elevation first so we verify exit restores it
    await page.keyboard.press('l');
    const colorBefore = await page.evaluate(() => document.querySelector('.track-color-switch button')?.dataset.trackColor);

    // Pin a profile readout and collapse profile before entering editor to verify auto-unpin & auto-expand
    const svgBox = await page.locator('#profile .chart > svg').boundingBox();
    await page.mouse.click(svgBox.x + svgBox.width * 0.4, svgBox.y + svgBox.height * 0.5);
    await page.click('[data-profile-collapse="toggle"]');
    await page.waitForSelector('#profile.collapsed');

    // 1. Open toolbox and enter editor
    await page.click('.toolbox-switch button');
    await page.click('[data-tool="edit"]');
    await page.waitForSelector('body.is-editing #editor-topbar:not([hidden])');

    const mounted = await page.evaluate(() => {
      const rail = document.getElementById('editor-rail')?.getBoundingClientRect();
      const zoom = document.querySelector('.leaflet-control-zoom')?.getBoundingClientRect();
      const locate = document.querySelector('.locate-switch')?.getBoundingClientRect();
      return {
        editing: document.body.classList.contains('is-editing'),
        infoHidden: getComputedStyle(document.getElementById('info')).display === 'none',
        colorHidden: getComputedStyle(document.querySelector('.track-color-switch')).display === 'none',
        profileExpanded: !document.getElementById('profile')?.classList.contains('collapsed'),
        profileUnpinned: !document.querySelector('#profile .plot')?.classList.contains('pinned')
          && document.querySelector('#profile .readout')?.hidden === true,
        profileOverlaysHidden: [...document.querySelectorAll(
          '#profile .profile-climbs-toggle, #profile .profile-days-toggle, #profile .climb-drawer, #profile .profile-day-strip, #profile .profile-day-dividers, #profile .solar-band, #profile .profile-solar-backdrop, #profile .profile-solar-lines, #profile .profile-heart-toggle, #profile .heart-rate-layer, #profile .heart-axis, #profile .heart-average, #profile .heart-dot, #profile .readout .heart, #profile .extremum, #profile .profile-grade-item, #profile .label .scale',
        )].every((node) => getComputedStyle(node).display === 'none'),
        railCount: document.querySelectorAll('#editor-rail .editor-rail-btn').length,
        drawerVisible: !document.getElementById('editor-drawer').hidden,
        cropHandles: document.querySelectorAll('.editor-crop-overlay .editor-crop-handle').length,
        baseTrackCount: document.querySelectorAll('.gpx-track').length,
        readOnlyPinCount: document.querySelectorAll('.gpx-pin').length,
        railClearOfZoom: Boolean(rail && zoom && rail.top >= zoom.bottom),
        railClearOfLocate: Boolean(rail && (!locate || rail.top >= locate.bottom)),
      };
    });
    check('enters editing mode and hides read-only chrome', mounted.editing && mounted.infoHidden && mounted.colorHidden && mounted.profileOverlaysHidden);
    check('auto-expands collapsed profile and clears pinned readout on editor entry',
      mounted.profileExpanded && mounted.profileUnpinned,
      JSON.stringify({ expanded: mounted.profileExpanded, unpinned: mounted.profileUnpinned }));
    check('renders 6 categorized rail tools with group separator, drawer and 2 profile crop handles',
      mounted.railCount === 6 && mounted.drawerVisible && mounted.cropHandles === 2
      && await page.locator('#editor-rail .editor-rail-sep').count() === 1);
    check('left rail does not overlap zoom or locate controls',
      mounted.railClearOfZoom && mounted.railClearOfLocate);
    check('left dock clears profile and sits cleanly below topbar', await page.evaluate(() => {
      const dock = document.getElementById('editor-dock')?.getBoundingClientRect();
      const profile = document.getElementById('profile')?.getBoundingClientRect();
      return Boolean(dock && dock.top >= 48 && (!profile || profile.height === 0 || dock.bottom <= profile.top + 2));
    }));
    check('hides read-only base track and pins during editing',
      mounted.baseTrackCount === 0 && mounted.readOnlyPinCount === 0);

    // 1b. Pressing L while editing must not cycle track color or re-show deleted track
    await page.keyboard.press('l');
    check('pressing L during editing keeps base track hidden',
      await page.evaluate(() => document.querySelectorAll('.gpx-track').length === 0));

    // 2. Drag left crop handle slightly and apply crop
    const handleRect = await page.locator('.editor-crop-overlay .editor-crop-handle').first().boundingBox();
    await page.mouse.move(handleRect.x + handleRect.width / 2, handleRect.y + handleRect.height / 2);
    await page.mouse.down();
    await page.mouse.move(handleRect.x + 120, handleRect.y + handleRect.height / 2);
    await page.mouse.up();

    await page.click('#editor-drawer .editor-btn-success');
    const afterCrop = await page.evaluate(() => ({
      dirty: document.getElementById('editor-topbar').classList.contains('is-dirty'),
      diffText: document.querySelector('.editor-diff-pill')?.textContent || '',
    }));
    check('crop marks editor dirty and updates diff pill', afterCrop.dirty && afterCrop.diffText.includes('-'));

    // 3. Undo & Redo via keyboard
    await page.keyboard.press('Control+z');
    const afterUndo = await page.evaluate(() => document.getElementById('editor-topbar').classList.contains('is-dirty'));
    check('Ctrl+Z undoes crop back to clean', !afterUndo);
    await page.keyboard.press('Control+Shift+Z');
    const afterRedo = await page.evaluate(() => document.getElementById('editor-topbar').classList.contains('is-dirty'));
    check('Ctrl+Shift+Z redoes crop', afterRedo);

    // 4. Topology reverse & closeLoop
    const dirBefore = await page.evaluate(() =>
      [...document.querySelectorAll('.gpx-distance .gpx-direction')].map((n) => n.style.getPropertyValue('--bearing')).join(','));
    await page.click('[data-editor-tool="topology"]');
    await page.click('#editor-drawer .editor-mode-btn');
    const dirAfter = await page.evaluate(() =>
      [...document.querySelectorAll('.gpx-distance .gpx-direction')].map((n) => n.style.getPropertyValue('--bearing')).join(','));
    check('topology reverse keeps dirty state', await page.evaluate(() => document.getElementById('editor-topbar').classList.contains('is-dirty')));
    check('topology reverse updates per-km direction markers', dirBefore !== dirAfter);

    const loopBtn = page.locator('#editor-drawer .editor-mode-btn').nth(2);
    await loopBtn.click();
    check('close loop disables itself after closing', await loopBtn.isDisabled());

    // 4b. Waypoint tool: plain off-track click does nothing, Alt+Click opens free-placement add form, hover tooltip & auto-select
    await page.click('[data-editor-tool="waypoint"]');
    const wptCompact = await page.evaluate(() => {
      const modeHint = document.querySelector('.editor-mode-hint');
      return {
        modeHintVisible: Boolean(modeHint && !modeHint.hidden),
        modeHintKeys: modeHint ? modeHint.querySelectorAll('kbd.control-key').length : 0,
        helpVisible: document.querySelector('.editor-drawer-help')?.hidden === false,
        noteHiddenByDefault: document.querySelector('.editor-wpt-note-box')?.hidden === true,
        noInlineHintParagraph: document.querySelectorAll('#editor-drawer .editor-drawer-hint').length === 0,
      };
    });
    check('waypoint mode moves pointer hint to bottom pill and exposes tool help button',
      wptCompact.modeHintVisible && wptCompact.modeHintKeys >= 2 && wptCompact.helpVisible
        && wptCompact.noteHiddenByDefault && wptCompact.noInlineHintParagraph,
      JSON.stringify(wptCompact));
    await page.click('.editor-drawer-help');
    const helpOpened = await page.evaluate(() => {
      const tip = document.getElementById('editor-drawer-tooltip');
      return Boolean(tip && !tip.hidden && tip.querySelectorAll('.editor-help-item').length >= 3);
    });
    check('clicking tool help button pins structured guide card', helpOpened);
    await page.keyboard.press('Escape');
    const helpClosed = await page.evaluate(() => Boolean(document.getElementById('editor-drawer-tooltip')?.hidden));
    check('Escape closes pinned tool guide card', helpClosed);
    await page.click('.editor-wpt-note-toggle');
    check('clicking note toggle expands waypoint note input',
      await page.evaluate(() => document.querySelector('.editor-wpt-note-box')?.hidden === false));
    const wptListInfo = await page.evaluate(() => {
      const list = document.querySelector('.editor-wpt-list');
      const idx = document.querySelector('.editor-list-row-index')?.textContent || '';
      return {
        firstIndex: idx,
        maxHeight: list ? getComputedStyle(list).maxHeight : '',
      };
    });
    if (wptListInfo.firstIndex) {
      check('waypoint list renders index column and compact max-height',
        wptListInfo.firstIndex === '1' && parseInt(wptListInfo.maxHeight, 10) <= 120,
        JSON.stringify(wptListInfo));
    }
    await page.mouse.click(1200, 120);
    const plainOffTrackForm = await page.locator('#editor-drawer .editor-btn-success').count();
    check('plain off-track click in waypoint mode does not open add form', plainOffTrackForm === 0);
    await page.keyboard.down('Alt');
    await page.mouse.click(1200, 120);
    await page.keyboard.up('Alt');
    const altOffTrackForm = await page.locator('#editor-drawer .editor-btn-success').count();
    check('Alt+Click off-track in waypoint mode opens free-placement add form', altOffTrackForm === 1);
    const pendingVisible = await page.evaluate(() => ({
      pins: document.querySelectorAll('.editor-wpt-pin.is-pending').length,
      reticles: document.querySelectorAll('.pin-pending-reticle').length,
    }));
    check('picking waypoint location renders persistent pending pin and reticle on map',
      pendingVisible.pins === 1 && pendingVisible.reticles === 1, JSON.stringify(pendingVisible));
    const pendingNameInput = page.locator('#editor-drawer .editor-wpt-row input[type="text"]');
    await pendingNameInput.fill('草稿营地');
    const pendingBoxBefore = await page.locator('.editor-wpt-pin.is-pending').boundingBox();
    await page.keyboard.down('Alt');
    await page.mouse.click(1140, 160);
    await page.keyboard.up('Alt');
    const pendingBoxAfterClick = await page.locator('.editor-wpt-pin.is-pending').boundingBox();
    check('re-picking pending location moves draft pin while preserving typed name',
      Boolean(pendingBoxBefore && pendingBoxAfterClick)
      && Math.hypot(pendingBoxAfterClick.x - pendingBoxBefore.x, pendingBoxAfterClick.y - pendingBoxBefore.y) > 20
      && (await pendingNameInput.inputValue()) === '草稿营地');
    const dragStartX = pendingBoxAfterClick.x + pendingBoxAfterClick.width / 2;
    const dragStartY = pendingBoxAfterClick.y + pendingBoxAfterClick.height / 2;
    await page.mouse.move(dragStartX, dragStartY);
    await page.mouse.down();
    await page.mouse.move(dragStartX - 45, dragStartY + 35, { steps: 6 });
    await page.mouse.up();
    const pendingBoxAfterDrag = await page.locator('.editor-wpt-pin.is-pending').boundingBox();
    check('dragging pending pin updates position without resetting draft form',
      Boolean(pendingBoxAfterDrag)
      && Math.hypot(pendingBoxAfterDrag.x - pendingBoxAfterClick.x, pendingBoxAfterDrag.y - pendingBoxAfterClick.y) > 20
      && (await pendingNameInput.inputValue()) === '草稿营地');
    await page.click('#editor-drawer .editor-drawer-actions .editor-btn:not(.editor-btn-success)');
    const pendingAfterCancel = await page.evaluate(() => ({
      pins: document.querySelectorAll('.editor-wpt-pin.is-pending').length,
      reticles: document.querySelectorAll('.pin-pending-reticle').length,
    }));
    check('canceling pending waypoint clears draft pin and reticle',
      pendingAfterCancel.pins === 0 && pendingAfterCancel.reticles === 0, JSON.stringify(pendingAfterCancel));

    const firstPin = page.locator('.editor-wpt-pin').first();
    if (await firstPin.count() > 0) {
      const pinBox = await firstPin.boundingBox();
      await page.mouse.move(pinBox.x + pinBox.width / 2, pinBox.y + pinBox.height / 2);
      await page.waitForSelector('.editor-wpt-tooltip');
      check('hovering waypoint shows dynamic tooltip', await page.locator('.editor-wpt-tooltip').isVisible());
      await firstPin.click();
      check('clicking waypoint selects pin and highlights list row', await page.evaluate(() =>
        document.querySelectorAll('.editor-wpt-pin.is-selected').length === 1
        && document.querySelectorAll('.editor-wpt-list .editor-list-row.is-selected').length === 1));
    }

    // 5. Dirty exit guard & discard
    await page.keyboard.press('Escape');
    await page.waitForSelector('.editor-exit-guard:not([hidden])');
    await page.click('.editor-exit-guard .editor-btn-danger');
    await page.waitForSelector('body:not(.is-editing)');

    const colorAfter = await page.evaluate(() => document.querySelector('.track-color-switch button')?.dataset.trackColor);
    check('exiting restores original track colorMode', colorAfter === colorBefore);

    // 6. Profile Brush -> Crop this span
    const plotBox = await page.locator('#profile .plot').boundingBox();
    await page.mouse.move(plotBox.x + plotBox.width * 0.2, plotBox.y + plotBox.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(plotBox.x + plotBox.width * 0.5, plotBox.y + plotBox.height * 0.5);
    await page.mouse.up();
    await page.waitForSelector('.brush-stats-crop:not([hidden])');
    await page.click('.brush-stats-crop');
    await page.waitForSelector('body.is-editing #editor-topbar:not([hidden])');
    const prefilled = await page.evaluate(() => document.querySelector('.editor-crop-overlay .editor-crop-dim-left')?.style.width || '0px');
    check('Brush "Crop this span" opens editor in crop mode with prefilled span', parseFloat(prefilled) > 10);

    // 7. Exit and re-enter editor cleanly without duplicating listeners
    await page.keyboard.press('Escape');
    await page.waitForSelector('body:not(.is-editing)');
    await page.click('.toolbox-switch button');
    await page.click('[data-tool="edit"]');
    await page.waitForSelector('body.is-editing #editor-topbar:not([hidden])');
    check('re-entering editor mounts cleanly', await page.locator('#editor-rail .editor-rail-btn').count() === 6);

    // 7b. Right-click context menu hides on click and splits track into 2 segments
    const ctxInitialHidden = await page.evaluate(() =>
      getComputedStyle(document.querySelector('.editor-context-menu')).display === 'none');
    check('context menu starts hidden', ctxInitialHidden);
    const trackPt = await page.evaluate(() => {
      const pts = window.trailViewer.gpx.tracks[0].segments[0];
      const mid = pts[Math.floor(pts.length / 2)];
      const p = window.trailViewer.map.latLngToContainerPoint([mid.lat, mid.lon]);
      return { x: p.x, y: p.y };
    });
    await page.mouse.click(trackPt.x, trackPt.y, { button: 'right' });
    await page.waitForSelector('.editor-context-menu:not([hidden])');
    await page.click('.editor-context-menu .editor-context-item');
    const afterCtxSplit = await page.evaluate(() => ({
      menuHidden: getComputedStyle(document.querySelector('.editor-context-menu')).display === 'none',
      segCount: document.querySelectorAll('.editor-seg-list .editor-list-row').length,
    }));
    check('context menu split switches to split list and hides menu',
      afterCtxSplit.menuHidden && afterCtxSplit.segCount === 2);
    const segBeforeDel = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('.editor-seg-list .editor-list-row')];
      return rows.map((r) => ({
        color: r.querySelector('.editor-seg-swatch')?.style.background || '',
        dist: r.querySelector('.editor-seg-dist')?.textContent?.trim() || '',
      }));
    });
    check('split list rows show segment distances',
      segBeforeDel.length === 2 && Boolean(segBeforeDel[0].dist) && Boolean(segBeforeDel[1].dist),
      JSON.stringify(segBeforeDel));
    await page.locator('.editor-seg-list .editor-list-row-main').nth(1).click();
    const afterSegClick = await page.evaluate(() => ({
      selected: document.querySelectorAll('.editor-seg-list .editor-list-row')[1]?.classList.contains('is-selected'),
      focusLineVisible: document.querySelector('.editor-split-focus-line')?.hidden === false,
    }));
    check('clicking split row highlights row and shows profile focus line',
      Boolean(afterSegClick.selected && afterSegClick.focusLineVisible), JSON.stringify(afterSegClick));
    await page.locator('.editor-seg-list .editor-list-row').first().locator('.editor-btn-danger').click();
    const colorAfterDel = await page.evaluate(() =>
      document.querySelector('.editor-seg-list .editor-seg-swatch')?.style.background || '');
    check('deleting first segment preserves second segment color',
      colorAfterDel === segBeforeDel[1].color, `${colorAfterDel} vs ${segBeforeDel[1].color}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.editor-exit-guard:not([hidden])');
    await page.click('.editor-exit-guard .editor-btn-danger');
    await page.waitForSelector('body:not(.is-editing)');

    // 7c. Standalone browser mode (no QuickLook host) hides host-only KMZ & overwrite options
    await page.click('.toolbox-switch button');
    await page.click('[data-tool="edit"]');
    await page.waitForSelector('body.is-editing #editor-topbar:not([hidden])');
    await page.click('.editor-save-opts-btn');
    const browserSaveOpts = await page.evaluate(() => {
      const sel = document.querySelector('.editor-save-format-select');
      const opts = sel ? [...sel.querySelectorAll('option')].map((o) => o.value) : [];
      const rows = [...document.querySelectorAll('.editor-save-popover .editor-check-row')];
      const overwriteRow = rows[1];
      const kmzRemoteRow = document.querySelector('[data-save-option="kmz-remote"]');
      return {
        opts,
        overwriteHidden: overwriteRow?.hidden === true && getComputedStyle(overwriteRow).display === 'none',
        kmzRemoteHidden: kmzRemoteRow?.hidden === true && getComputedStyle(kmzRemoteRow).display === 'none',
      };
    });
    check('browser mode hides kmz format, overwrite original and remote photo packing options',
      browserSaveOpts.opts.join(',') === 'gpx,kml,geojson,tcx,csv'
      && browserSaveOpts.overwriteHidden
      && browserSaveOpts.kmzRemoteHidden,
      JSON.stringify(browserSaveOpts));
    await page.keyboard.press('Escape');
    await page.waitForSelector('body:not(.is-editing)');

    // 8. Overwrite-save + exit (QuickLook host mode) refreshes preview state instead of rolling back
    const hostContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const hostPage = await hostContext.newPage();
    await hostPage.addInitScript(() => {
      const listeners = [];
      let pendingName = 'track.gpx';
      window.chrome = window.chrome || {};
      window.chrome.webview = {
        addEventListener(type, fn) {
          if (type === 'message') listeners.push(fn);
        },
        postMessage(message) {
          if (typeof message !== 'string') return;
          if (message.startsWith('trackbegin\t')) {
            const parts = message.split('\t');
            pendingName = decodeURIComponent(parts[4] || 'track.gpx');
          } else if (message.startsWith('trackdone\t')) {
            const id = message.split('\t')[1];
            const reply = `trackSaveResult\t${id}\t0\t${encodeURIComponent(pendingName)}\t`;
            setTimeout(() => listeners.forEach((fn) => fn({ data: reply })), 0);
          }
        },
      };
    });
    try {
      await openViewer(hostPage, base, 'track-time-ele.gpx');
      await waitForLayout(hostPage);
      await hostPage.click('.toolbox-switch button');
      await hostPage.click('[data-tool="edit"]');
      await hostPage.waitForSelector('body.is-editing #editor-topbar:not([hidden])');
      const distBeforeOverwrite = await hostPage.evaluate(() => document.querySelector('#info')?.textContent || '');
      const cropHandle = await hostPage.locator('.editor-crop-overlay .editor-crop-handle').first().boundingBox();
      await hostPage.mouse.move(cropHandle.x + cropHandle.width / 2, cropHandle.y + cropHandle.height / 2);
      await hostPage.mouse.down();
      await hostPage.mouse.move(cropHandle.x + 120, cropHandle.y + cropHandle.height / 2);
      await hostPage.mouse.up();
      await hostPage.click('#editor-drawer .editor-btn-success'); // Apply crop (preserves timestamps)
      await hostPage.click('.editor-save-opts-btn');
      const fmtCheck = await hostPage.evaluate(() => {
        const sel = document.querySelector('.editor-save-format-select');
        const opts = sel ? [...sel.querySelectorAll('option')].map((o) => o.value) : [];
        return { value: sel?.value, opts };
      });
      check('save popover exposes 6 export formats defaulting to gpx',
        fmtCheck.value === 'gpx' && fmtCheck.opts.join(',') === 'gpx,kml,kmz,geojson,tcx,csv',
        JSON.stringify(fmtCheck));
      for (const fmt of ['kml', 'kmz', 'geojson', 'tcx', 'csv']) {
        await hostPage.selectOption('.editor-save-format-select', fmt);
        const disabledForFmt = await hostPage.locator('.editor-save-popover input[type="checkbox"]').nth(1).isDisabled();
        check(`export format ${fmt} disables overwrite original checkbox`, disabledForFmt);
        if (fmt === 'kmz') {
          const kmzRemoteState = await hostPage.evaluate(() => {
            const row = document.querySelector('[data-save-option="kmz-remote"]');
            const input = row?.querySelector('input[type="checkbox"]');
            return { visible: Boolean(row && !row.hidden), checked: Boolean(input?.checked) };
          });
          check('selecting kmz reveals remote photo packing option unchecked by default',
            kmzRemoteState.visible && !kmzRemoteState.checked, JSON.stringify(kmzRemoteState));
        }
      }
      await hostPage.selectOption('.editor-save-format-select', 'gpx');
      const kmzRemoteHiddenOnGpx = await hostPage.evaluate(() =>
        document.querySelector('[data-save-option="kmz-remote"]')?.hidden === true);
      check('switching back to gpx hides kmz remote photo option', kmzRemoteHiddenOnGpx);
      const enabledForGpx = await hostPage.locator('.editor-save-popover input[type="checkbox"]').nth(1).isEnabled();
      check('switching back to gpx re-enables overwrite original checkbox', enabledForGpx);
      await hostPage.locator('.editor-save-popover input[type="checkbox"]').nth(1).check();
      await hostPage.click('#editor-topbar .editor-btn-primary');
      await hostPage.waitForSelector('#editor-topbar:not(.is-dirty)');
      await hostPage.keyboard.press('Escape');
      await hostPage.waitForSelector('body:not(.is-editing)');
      const distAfterOverwrite = await hostPage.evaluate(() => document.querySelector('#info')?.textContent || '');
      check('overwrite-save updates preview summary on exit', distAfterOverwrite !== distBeforeOverwrite);
      const controlCountsAfterOverwrite = await hostPage.evaluate(() => ({
        pins: document.querySelectorAll('.pins-switch').length,
        overview: document.querySelectorAll('.waypoint-overview-switch').length,
      }));
      check('overwrite-save exit does not duplicate waypoint/list controls',
        controlCountsAfterOverwrite.pins <= 1 && controlCountsAfterOverwrite.overview <= 1,
        JSON.stringify(controlCountsAfterOverwrite));
      await hostPage.click('.split-toggle');
      await hostPage.waitForFunction(() => document.querySelectorAll('#splits tbody tr').length > 0);
      const splitCountAfter = await hostPage.evaluate(() => document.querySelectorAll('#splits tbody tr').length);
      check('overwrite-save refreshes splits table with updated distance', splitCountAfter > 0 && splitCountAfter < 16);
      await hostPage.click('.split-toggle');

      // 9. KML source defaults to KML export, allows same-format overwrite with note, and blocks cross-format overwrite
      await openViewer(hostPage, base, 'kml-photos.kml');
      await waitForLayout(hostPage);
      await hostPage.click('.toolbox-switch button');
      await hostPage.click('[data-tool="edit"]');
      await hostPage.waitForSelector('body.is-editing #editor-topbar:not([hidden])');
      await hostPage.click('.editor-save-opts-btn');
      const kmlDefaultFmt = await hostPage.locator('.editor-save-format-select').inputValue();
      check('KML source defaults export format to kml', kmlDefaultFmt === 'kml');
      const kmlOverwriteEnabled = await hostPage.locator('.editor-save-popover input[type="checkbox"]').nth(1).isEnabled();
      check('KML source enables overwrite original checkbox for kml export', kmlOverwriteEnabled);
      await hostPage.locator('.editor-save-popover input[type="checkbox"]').nth(1).check();
      const kmlNoteVisible = await hostPage.evaluate(() => {
        const note = document.querySelector('[data-save-option="overwrite-kml-note"]');
        return Boolean(note && !note.hidden);
      });
      check('checking overwrite on KML shows rebuild notice', kmlNoteVisible);
      await hostPage.selectOption('.editor-save-format-select', 'gpx');
      const crossFormatDisabled = await hostPage.locator('.editor-save-popover input[type="checkbox"]').nth(1).isDisabled();
      check('switching KML source to gpx export disables overwrite original checkbox', crossFormatDisabled);
    } finally {
      await hostContext.close();
    }

    // Reopen kml-photos.kml on browser page for subsequent layout & editing checks
    await openViewer(page, base, 'kml-photos.kml');
    await waitForLayout(page);
    await page.click('.toolbox-switch button');
    await page.click('[data-tool="edit"]');
    await page.waitForSelector('body.is-editing #editor-topbar:not([hidden])');

    // 10. Narrow window edit topbar avoids overlapping top-right tools and zoom controls
    for (const width of [780, 420]) {
      await page.setViewportSize({ width, height: 720 });
      await page.waitForTimeout(120);
      await waitForLayout(page);
      const boxes = await page.evaluate(() => {
        const topbar = document.getElementById('editor-topbar')?.getBoundingClientRect();
        const zoom = document.querySelector('#map .leaflet-top.leaflet-left')?.getBoundingClientRect();
        const pinsVisible = getComputedStyle(document.querySelector('.pins-switch')).display !== 'none';
        const layerToggleVisible = getComputedStyle(document.querySelector('.layer-menu-toggle')).display !== 'none';
        const hasLayerIcon = Boolean(document.querySelector('#editor-right-controls [data-editor-control="layers"]'));
        const hasPinsIcon = Boolean(document.querySelector('#editor-right-controls [data-editor-control="pins"]'));
        const zoomBtn = document.querySelector('.leaflet-control-zoom-in')?.getBoundingClientRect();
        const overlap = (a, b) => Boolean(a && b
          && a.left < b.right && a.right > b.left
          && a.top < b.bottom && a.bottom > b.top);
        return {
          topbar: topbar ? { l: Math.round(topbar.left), r: Math.round(topbar.right), t: Math.round(topbar.top), b: Math.round(topbar.bottom) } : null,
          zoomOverlap: overlap(topbar, zoom),
          zoomCompact: Boolean(zoomBtn && Math.round(zoomBtn.width) === 26),
          pinsVisible,
          layerToggleVisible,
          hasLayerIcon,
          hasPinsIcon,
        };
      });
      check(`narrow ${width}px edit topbar merges layers/pins icons and avoids zoom`,
        Boolean(boxes.topbar && !boxes.zoomOverlap && boxes.zoomCompact && !boxes.pinsVisible && !boxes.layerToggleVisible
          && boxes.hasLayerIcon && boxes.hasPinsIcon),
        JSON.stringify(boxes));
    }

    // 11. Right-clicking empty map does not show delete-waypoint menu even when a waypoint is selected
    await page.setViewportSize({ width: 1280, height: 800 });
    await waitForLayout(page);
    await page.click('[data-editor-tool="waypoint"]');
    await page.mouse.click(260, 180, { button: 'right' });
    const ctxHiddenOnEmptyMap = await page.evaluate(() =>
      document.querySelector('.editor-context-menu')?.hidden === true);
    check('right-clicking empty map keeps context menu hidden', ctxHiddenOnEmptyMap);

    // 12. Categorized 6-tool rail: crop(3 tabs), draw(draw/vertex/box-erase), topology(4 actions), clean(3 tabs), time
    await page.click('[data-editor-tool="crop"]');
    const cropTabCount = await page.locator('#editor-drawer .editor-segmented-tab').count();
    check('crop tool exposes crop, split and append tabs', cropTabCount === 3);

    await page.click('[data-editor-tool="clean"]');
    const cleanCardCount = await page.locator('#editor-drawer > .editor-drawer-section > .editor-stat-box').count();
    check('clean tool exposes auto-detect, elevation and simplify cards', cleanCardCount === 3);

    await page.click('[data-editor-tool="draw"]');
    const drawCardCount = await page.locator('#editor-drawer .editor-mode-card').count();
    check('draw tool exposes hand-draw, vertex-refine and box-erase mode cards', drawCardCount === 3);

    await page.locator('#editor-drawer .editor-mode-card').nth(2).click();
    const boxDrag = await page.evaluate(() => {
      const pts = window.trailViewer.gpx.tracks[0].segments[0];
      const a = window.trailViewer.map.latLngToContainerPoint([pts[1].lat, pts[1].lon]);
      const b = window.trailViewer.map.latLngToContainerPoint([pts[Math.min(pts.length - 2, 12)].lat, pts[Math.min(pts.length - 2, 12)].lon]);
      const minX = Math.min(a.x, b.x) - 20;
      const minY = Math.min(a.y, b.y) - 20;
      const maxX = Math.max(a.x, b.x) + 20;
      const maxY = Math.max(a.y, b.y) + 20;
      return { minX, minY, maxX, maxY };
    });
    await page.mouse.move(boxDrag.minX, boxDrag.minY);
    await page.mouse.down();
    await page.mouse.move(boxDrag.maxX, boxDrag.maxY, { steps: 3 });
    await page.waitForTimeout(80);
    const boxPreviewState = await page.evaluate(() => {
      const box = document.querySelector('.editor-box-select');
      const badge = document.querySelector('.editor-box-badge');
      return {
        hasBox: Boolean(box),
        badgeVisible: Boolean(badge && !badge.hidden && badge.textContent?.trim()),
        badgeText: badge?.textContent?.trim() || '',
      };
    });
    check('box-erase drag shows live selection box and deletion count badge',
      boxPreviewState.hasBox && boxPreviewState.badgeVisible, JSON.stringify(boxPreviewState));
    await page.mouse.up();
    await page.waitForTimeout(40);
    check('releasing box-erase drag removes selection overlay cleanly',
      await page.evaluate(() => !document.querySelector('.editor-box-select')));

    await page.locator('#editor-drawer .editor-mode-card').nth(1).click();
    const vertexHintVisible = await page.evaluate(() => {
      const modeHint = document.querySelector('.editor-mode-hint');
      const drawerInfo = document.querySelector('#editor-drawer .editor-mode-card.is-active .editor-card-sub');
      return Boolean(modeHint && !modeHint.hidden && drawerInfo);
    });
    check('vertex mode displays bottom pointer hint and active card status', vertexHintVisible);

    await page.evaluate(() => {
      const seg = window.trailViewer.gpx.tracks[0].segments[0];
      const pt = seg[Math.floor(seg.length / 2)];
      window.trailViewer.map.setView([pt.lat, pt.lon], 16, { animate: false });
    });
    await page.waitForTimeout(120);
    const vertexPoolResult = await page.evaluate(() => {
      const beforeNodes = [...document.querySelectorAll('.editor-vertex-dot')];
      window.trailViewer.map.panBy([20, 0], { animate: false });
      const afterNodes = [...document.querySelectorAll('.editor-vertex-dot')];
      const reusedCount = beforeNodes.filter((node) => afterNodes.includes(node)).length;
      return {
        beforeCount: beforeNodes.length,
        afterCount: afterNodes.length,
        reusedCount,
      };
    });
    check('vertex pooling reuses existing DOM markers across small viewport pans',
      vertexPoolResult.beforeCount > 0 && vertexPoolResult.reusedCount > 0,
      JSON.stringify(vertexPoolResult));

    await page.click('[data-editor-tool="topology"]');
    const topoCount = await page.locator('#editor-drawer .editor-mode-btn').count();
    check('topology tool directly shows reverse, roundtrip, close-loop and loop-start buttons', topoCount === 4);

    await page.click('[data-editor-tool="time"]');
    await page.click('#editor-drawer .editor-btn-success');
    const timeDirty = await page.evaluate(() => document.getElementById('editor-topbar')?.classList.contains('is-dirty'));
    check('timeline generator marks track dirty after generating virtual timestamps', Boolean(timeDirty));

    // 13. Topbar track info popover (Scheme A): edit title, activity type and description with undo support
    await page.click('[data-editor-control="metadata"]');
    const metaOpen = await page.evaluate(() => {
      const pop = document.querySelector('.editor-meta-popover');
      const btn = document.querySelector('[data-editor-control="metadata"]');
      return Boolean(pop && !pop.hidden && btn?.getAttribute('aria-expanded') === 'true');
    });
    check('clicking topbar title opens track info popover', metaOpen);

    await page.fill('.editor-meta-popover [data-meta-field="name"]', 'Custom Alpine Loop');
    await page.click('.editor-meta-popover [data-activity-preset="hiking"]');
    await page.fill('.editor-meta-popover [data-meta-field="description"]', 'Ridge traverse with spring water');
    await page.click('.editor-meta-popover [data-meta-action="apply"]');
    const metaApplied = await page.evaluate(() => ({
      hidden: document.querySelector('.editor-meta-popover')?.hidden === true,
      topbarName: document.querySelector('.editor-topbar-name')?.textContent || '',
    }));
    check('applying track info updates topbar title and closes popover',
      metaApplied.hidden && metaApplied.topbarName === 'Custom Alpine Loop',
      JSON.stringify(metaApplied));

    // Reopen popover to verify persisted values, then undo and verify rollback
    await page.click('[data-editor-control="metadata"]');
    const metaPersisted = await page.evaluate(() => ({
      name: document.querySelector('.editor-meta-popover [data-meta-field="name"]')?.value || '',
      desc: document.querySelector('.editor-meta-popover [data-meta-field="description"]')?.value || '',
      hikingActive: document.querySelector('.editor-meta-popover [data-activity-preset="hiking"]')
        ?.classList.contains('is-active') === true,
    }));
    check('reopening track info popover preserves updated name, activity preset and description',
      metaPersisted.name === 'Custom Alpine Loop'
        && metaPersisted.desc === 'Ridge traverse with spring water'
        && metaPersisted.hikingActive,
      JSON.stringify(metaPersisted));

    await page.click('[data-editor-control="metadata"]');
    await page.keyboard.press('Control+z');
    const metaUndone = await page.evaluate(() =>
      document.querySelector('.editor-topbar-name')?.textContent || '');
    check('undo restores previous track title', metaUndone !== 'Custom Alpine Loop', metaUndone);

    // 14. Dirty edit Escape during IME composition (isComposing / keyCode=229) must not trigger exit guard,
    //     while a subsequent non-composing Escape does open the dirty exit guard
    await page.click('[data-editor-control="metadata"]');
    await page.focus('.editor-meta-popover [data-meta-field="name"]');
    const imeEscIgnored = await page.evaluate(() => {
      const input = document.querySelector('.editor-meta-popover [data-meta-field="name"]');
      const isDirty = document.getElementById('editor-topbar')?.classList.contains('is-dirty') === true;
      const ev1 = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
        isComposing: true,
      });
      input.dispatchEvent(ev1);
      const ev2 = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      });
      Object.defineProperty(ev2, 'keyCode', { value: 229 });
      input.dispatchEvent(ev2);
      const guard = document.querySelector('.editor-exit-guard');
      const popover = document.querySelector('.editor-meta-popover');
      const afterIme = {
        isDirty,
        stillEditing: document.body.classList.contains('is-editing'),
        popoverOpen: Boolean(popover && popover.hidden === false),
        guardHidden: !guard || guard.hidden === true,
        prevented1: ev1.defaultPrevented,
        prevented2: ev2.defaultPrevented,
      };
      const ev3 = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      });
      input.dispatchEvent(ev3);
      return {
        ...afterIme,
        guardOpenedAfterPlainEsc: Boolean(guard && guard.hidden === false),
        prevented3: ev3.defaultPrevented,
      };
    });
    check('dirty edit Escape ignores IME composing events on focused input and triggers exit guard on plain Escape',
      imeEscIgnored.isDirty && imeEscIgnored.stillEditing && imeEscIgnored.popoverOpen
      && imeEscIgnored.guardHidden && !imeEscIgnored.prevented1 && !imeEscIgnored.prevented2
      && imeEscIgnored.guardOpenedAfterPlainEsc && imeEscIgnored.prevented3,
      JSON.stringify(imeEscIgnored));
  } finally {
    await browser.close();
    server.close();
  }

  if (failures.length > 0) {
    console.error(`\neditor: ${failures.length} check(s) failed`);
    process.exit(1);
  }
  console.log('\neditor: all checks passed');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
