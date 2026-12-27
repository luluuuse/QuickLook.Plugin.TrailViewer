// Zoom test: stepless continuous wheel zoom accumulates smoothly around the cursor without integer snapping,
// Alt switches to finer precision, zoom buttons and +/- keys move a full level cleanly, and Ctrl stays normal.
//
//   NODE_PATH=<folder containing playwright-core> node tests/zoom-test.cjs
//
// Set CHROMIUM to a Chromium/Chrome executable if Playwright's own browser is not installed.
const path = require('path');
const {
  launchBrowser,
  waitForMapIdle,
  waitForZoom,
} = require('./support/browser.cjs');
const { createChecker } = require('./support/assertions.cjs');
const { createArtifacts } = require('./support/artifacts.cjs');
const { startStaticServer } = require('./support/server.cjs');

const root = path.resolve(__dirname, '..');
const { check, failures } = createChecker('zoom');
const artifacts = createArtifacts('zoom');

async function main() {
  const { server, base } = await startStaticServer(root);
  const browser = await launchBrowser();
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 }, locale: 'zh-CN' });
  await artifacts.start(page);
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));

  await page.goto(`${base}/viewer/index.html?src=../tests/fixtures/track-time-ele.gpx`);
  await page.waitForFunction(() => document.body.classList.contains('loaded'));
  await waitForMapIdle(page);

  const zoom = () => page.evaluate(() => window.trailViewer.map.getZoom());
  // Every measurement starts from the same place, with no animation left running.
  const reset = async () => {
    await page.evaluate(() => { window.trailViewer.map.setZoom(15, { animate: false }); });
    await waitForZoom(page, 15);
  };
  const wheelNotch = async (deltaY = -100, count = 1) => {
    await page.mouse.move(700, 400);
    const startZoom = await zoom();
    for (let i = 0; i < count; i += 1) {
      await page.mouse.wheel(0, deltaY);
    }
    await page.waitForFunction((before) => Math.abs(window.trailViewer.map.getZoom() - before) > 0.05, startZoom);
    await waitForMapIdle(page);
  };

  const limits = await page.evaluate(() => ({
    min: window.trailViewer.map.getMinZoom(),
    max: window.trailViewer.map.getMaxZoom(),
    snap: window.trailViewer.map.options.zoomSnap,
    delta: window.trailViewer.map.options.zoomDelta,
  }));
  check('the map stops at level 19', limits.max === 19, `max ${limits.max}`);
  check('stepless continuous zoom disables integer zoomSnap', limits.snap === 0, `zoomSnap ${limits.snap}`);
  check('the buttons move a whole level', limits.delta === 1, `zoomDelta ${limits.delta}`);

  // A plain notch: smooth fractional zoom anchored around the cursor.
  await reset();
  const cursorBefore = await page.evaluate(() => {
    const ll = window.trailViewer.map.containerPointToLatLng([700, 400]);
    return { lat: ll.lat, lng: ll.lng };
  });
  const before = await zoom();
  await wheelNotch(-100);
  const plain = await zoom();
  const plainDelta = plain - before;
  check('a plain notch zooms smoothly to a fractional level',
    plainDelta > 0.45 && plainDelta < 0.85 && !Number.isInteger(plain),
    `${before} -> ${plain} (delta ${plainDelta.toFixed(3)})`);

  const cursorDrift = await page.evaluate(({ lat, lng }) => {
    const pt = window.trailViewer.map.latLngToContainerPoint([lat, lng]);
    return Math.hypot(pt.x - 700, pt.y - 400);
  }, cursorBefore);
  check('wheel zoom stays anchored under the cursor', cursorDrift < 4, `drift ${cursorDrift.toFixed(2)}px`);

  // Rapid consecutive wheel notches accumulate without dropping notches.
  await reset();
  const beforeRapid = await zoom();
  await wheelNotch(-100, 3);
  const rapid = await zoom();
  const rapidDelta = rapid - beforeRapid;
  check('rapid consecutive wheel notches accumulate smoothly without drops',
    Math.abs(rapidDelta - plainDelta * 3) < 0.12,
    `3x delta ${rapidDelta.toFixed(3)} vs expected ${(plainDelta * 3).toFixed(3)}`);

  // The same notch with Alt held: finer fractional step.
  await reset();
  await page.keyboard.down('Alt');
  const beforeFine = await zoom();
  await wheelNotch(-100);
  const fine = await zoom();
  await page.keyboard.up('Alt');
  const fineDelta = fine - beforeFine;
  check('Alt and a notch zoom noticeably finer than a plain notch',
    fineDelta > 0.1 && fineDelta < plainDelta * 0.65 && !Number.isInteger(fine),
    `${beforeFine} -> ${fine} (delta ${fineDelta.toFixed(3)})`);

  // A second Alt notch continues at the fine rate without drifting back.
  await page.keyboard.down('Alt');
  const beforeFine2 = await zoom();
  await wheelNotch(-100);
  const fine2 = await zoom();
  await page.keyboard.up('Alt');
  const fineDelta2 = fine2 - beforeFine2;
  check('a second Alt notch stays at the fine step',
    Math.abs(fineDelta2 - fineDelta) < 0.05,
    `${beforeFine2} -> ${fine2} (delta ${fineDelta2.toFixed(3)})`);

  // Releasing Alt immediately restores the normal wheel step on the next plain notch.
  const beforeBack = await zoom();
  await wheelNotch(-100);
  const back = await zoom();
  const backDelta = back - beforeBack;
  check('a plain notch after Alt immediately returns to the normal step',
    Math.abs(backDelta - plainDelta) < 0.05,
    `${beforeBack} -> ${back} (delta ${backDelta.toFixed(3)})`);

  // The buttons are untouched by any of this: Alt + click still moves a whole level.
  await reset();
  await page.keyboard.down('Alt');
  const beforeButton = await zoom();
  await page.evaluate(() => document.querySelector('.leaflet-control-zoom-in').click());
  await waitForZoom(page, beforeButton + 1, 0.01);
  const button = await zoom();
  await page.keyboard.up('Alt');
  check('the buttons still move one level with Alt held', Math.abs((button - beforeButton) - 1) < 0.01,
    `${beforeButton} -> ${button}`);

  // Ctrl is what a trackpad pinch sends; it stays at the normal rate rather than Alt fine mode.
  await reset();
  await page.keyboard.down('Control');
  const beforeCtrl = await zoom();
  await wheelNotch(-100);
  const ctrl = await zoom();
  await page.keyboard.up('Control');
  const ctrlDelta = ctrl - beforeCtrl;
  check('Ctrl and a notch stay at the normal wheel zoom rate',
    Math.abs(ctrlDelta - plainDelta) < 0.05,
    `${beforeCtrl} -> ${ctrl} (delta ${ctrlDelta.toFixed(3)})`);

  // Keyboard + and - zoom smoothly by one level.
  await reset();
  await page.keyboard.press('=');
  await waitForZoom(page, 16, 0.02);
  const afterPlus = await zoom();
  check('keyboard =/+ zooms in smoothly by one level', Math.abs(afterPlus - 16) < 0.02, `zoom ${afterPlus}`);
  await page.keyboard.press('-');
  await waitForZoom(page, 15, 0.02);
  const afterMinus = await zoom();
  check('keyboard - zooms out smoothly by one level', Math.abs(afterMinus - 15) < 0.02, `zoom ${afterMinus}`);

  // Intermediate wheel-zoom frames suppress move storms (avoiding per-frame tile/DOM thrash),
  // and a single discrete notch settles crisply without flashing is-map-dragging.
  await reset();
  const moveDuringWheel = await page.evaluate(async () => {
    const map = window.trailViewer.map;
    let moveCount = 0;
    let zoomCount = 0;
    let sawDraggingOnSingleNotch = false;
    const onMove = () => { if (map._wheelZooming) moveCount += 1; };
    const onZoom = () => {
      if (map._wheelZooming) {
        zoomCount += 1;
        if (document.body.classList.contains('is-map-dragging')) sawDraggingOnSingleNotch = true;
      }
    };
    map.on('move', onMove);
    map.on('zoom', onZoom);
    const c = map.getContainer();
    const r = c.getBoundingClientRect();
    const t0 = performance.now();
    c.dispatchEvent(new WheelEvent('wheel', {
      deltaY: -100,
      clientX: r.left + r.width / 2,
      clientY: r.top + r.height / 2,
      bubbles: true,
      cancelable: true,
    }));
    if (document.body.classList.contains('is-map-dragging')) sawDraggingOnSingleNotch = true;
    await new Promise((resolve) => {
      const checkDone = () => {
        if (!map._wheelZooming) resolve();
        else requestAnimationFrame(checkDone);
      };
      requestAnimationFrame(checkDone);
    });
    const elapsedMs = performance.now() - t0;
    map.off('move', onMove);
    map.off('zoom', onZoom);
    return { moveCount, zoomCount, sawDraggingOnSingleNotch, elapsedMs: Math.round(elapsedMs) };
  });
  check('intermediate wheel zoom frames suppress move storms',
    moveDuringWheel.zoomCount > 0 && moveDuringWheel.moveCount === 0,
    JSON.stringify(moveDuringWheel));
  check('a single discrete wheel notch avoids glass flicker and settles crisply',
    !moveDuringWheel.sawDraggingOnSingleNotch && moveDuringWheel.elapsedMs < 320,
    JSON.stringify(moveDuringWheel));

  // Interrupting an in-flight wheel zoom with a drag must fire zoomend, keep vector paths aligned, and clear dragging state.
  await reset();
  const interruptResult = await page.evaluate(async () => {
    const map = window.trailViewer.map;
    const renderer = map.options.renderer;
    let zoomEndCount = 0;
    const onZE = () => { zoomEndCount += 1; };
    map.on('zoomend', onZE);
    const c = map.getContainer();
    const r = c.getBoundingClientRect();
    c.dispatchEvent(new WheelEvent('wheel', {
      deltaY: -200,
      clientX: r.left + r.width / 2,
      clientY: r.top + r.height / 2,
      bubbles: true,
      cancelable: true,
    }));
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    map.fire('movestart');
    map.fire('dragstart');
    map._rawPanBy([30, 0]);
    map.fire('move');
    map.fire('dragend');
    map.fire('moveend');
    await new Promise((resolve) => requestAnimationFrame(resolve));
    map.off('zoomend', onZE);
    const layers = Object.values(renderer._layers);
    const poly = layers.find((l) => Array.isArray(l._rings) && l._rings[0]?.length > 0 && l._latlngs?.length > 0);
    const actualRing0 = poly?._rings?.[0]?.[0];
    const latlng0 = Array.isArray(poly?._latlngs?.[0]) ? poly._latlngs[0][0] : poly?._latlngs?.[0];
    const expectedPt0 = latlng0 ? map.latLngToLayerPoint(latlng0) : null;
    const pixelError = (actualRing0 && expectedPt0)
      ? Math.hypot(actualRing0.x - expectedPt0.x, actualRing0.y - expectedPt0.y)
      : -1;
    return {
      zoomEndCount,
      pixelError,
      draggingClass: document.body.classList.contains('is-map-dragging'),
      wheelZooming: Boolean(map._wheelZooming),
    };
  });
  check('interrupting wheel zoom with drag settles vector projection without drift',
    interruptResult.zoomEndCount >= 1
      && interruptResult.pixelError >= 0
      && interruptResult.pixelError < 2
      && !interruptResult.draggingClass
      && !interruptResult.wheelZooming,
    JSON.stringify(interruptResult));

  check('the page threw nothing', pageErrors.length === 0, pageErrors.join(' | ') || 'clean');

  await artifacts.capture(page, failures, pageErrors);
  await browser.close();
  server.close();
  console.log(failures.length ? `\n${failures.length} FAILED` : '\nall checks passed');
  process.exit(failures.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
