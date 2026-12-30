import test from 'node:test';
import assert from 'node:assert/strict';
import {
  configureTrackFileInput,
  isAndroidPlatform,
  isInAppBrowser,
  isIosPlatform,
  isMobilePlatform,
  partitionTrackFiles,
} from '../../viewer/mobile-compat.js';
import { amapMarkerUrl, googleMapsNativeUrls } from '../../viewer/toolbox-coordinates.js';
import { peakfinderNativeUrl } from '../../viewer/weather.js';

test('isMobilePlatform detects iOS, Android, HarmonyOS, and coarse pointers', () => {
  assert.equal(isMobilePlatform({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' }, null), true);
  assert.equal(isMobilePlatform({ userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9)' }, null), true);
  assert.equal(isMobilePlatform({ userAgent: 'Mozilla/5.0 (OpenHarmony; HarmonyOS 5.0)' }, null), true);
  assert.equal(
    isMobilePlatform(
      { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)' },
      { matchMedia: (q) => ({ matches: q === '(pointer: coarse)' }) },
    ),
    true,
  );
  assert.equal(
    isMobilePlatform(
      { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
      { matchMedia: () => ({ matches: false }) },
    ),
    false,
  );
});

test('isInAppBrowser detects WeChat and QQ webviews', () => {
  assert.equal(isInAppBrowser({ userAgent: 'Mozilla/5.0 (iPhone) MicroMessenger/8.0.50' }), true);
  assert.equal(isInAppBrowser({ userAgent: 'Mozilla/5.0 (Linux; Android 14) QQ/9.0.1' }), true);
  assert.equal(isInAppBrowser({ userAgent: 'Mozilla/5.0 (Linux; Android 14) MQQBrowser/14.0' }), true);
  assert.equal(isInAppBrowser({ userAgent: 'Mozilla/5.0 (iPhone) Version/18.0 Mobile/15E148 Safari/604.1' }), false);
});

test('configureTrackFileInput adapts accept per platform (iOS omits, Android excludes media, desktop keeps exact)', () => {
  let removed = false;
  const iosInput = /** @type {any} */ ({
    accept: '.gpx,.kml',
    removeAttribute(attr) {
      if (attr === 'accept') {
        removed = true;
        this.accept = '';
      }
    },
  });
  configureTrackFileInput(
    iosInput,
    '.gpx,.kml,.fit',
    { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' },
    null,
  );
  assert.equal(removed, true);
  assert.equal(iosInput.accept, '');

  const androidInput = /** @type {any} */ ({
    accept: '',
    removeAttribute() { throw new Error('Android should set document accept rather than removing it'); },
  });
  configureTrackFileInput(
    androidInput,
    '.gpx,.kml,.fit',
    { userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9)' },
    null,
  );
  assert.equal(androidInput.accept.includes('application/*,text/*'), true);
  assert.equal(androidInput.accept.includes('image/'), false);
  assert.equal(androidInput.accept.includes('video/'), false);

  const desktopInput = /** @type {any} */ ({
    accept: '',
    removeAttribute() { throw new Error('should not remove accept on desktop'); },
  });
  configureTrackFileInput(
    desktopInput,
    '.gpx,.kml,.fit',
    { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
    { matchMedia: () => ({ matches: false }) },
  );
  assert.equal(desktopInput.accept, '.gpx,.kml,.fit');
});

test('partitionTrackFiles separates supported trail extensions from unsupported files', () => {
  const input = [
    { name: 'wugongshan.GPX' },
    { name: 'loop.fit' },
    { name: 'photo.jpg' },
    { name: 'notes.pdf' },
    { name: 'archive.kmz' },
    { name: 'route.geojson' },
    { name: 'noext' },
  ];
  const { valid, invalid } = partitionTrackFiles(input);
  assert.deepEqual(valid.map((f) => f.name), ['wugongshan.GPX', 'loop.fit', 'archive.kmz', 'route.geojson']);
  assert.deepEqual(invalid.map((f) => f.name), ['photo.jpg', 'notes.pdf', 'noext']);

  const gpxKmlOnly = partitionTrackFiles(input, new Set(['gpx', 'kml']));
  assert.deepEqual(gpxKmlOnly.valid.map((f) => f.name), ['wugongshan.GPX']);
});

test('isAndroidPlatform and isIosPlatform distinguish mobile OS families', () => {
  assert.equal(isAndroidPlatform({ userAgent: 'Mozilla/5.0 (Linux; Android 15; vivo X200)' }), true);
  assert.equal(isAndroidPlatform({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' }), false);
  assert.equal(isIosPlatform({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' }), true);
  assert.equal(isIosPlatform({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 5 }), true);
  assert.equal(isIosPlatform({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 0 }), false);
});

test('mobile external map & mountain links include native app deep links', () => {
  const pt = { lat: 38.97034, lon: 113.553807, ele: 1869 };
  const amap = amapMarkerUrl(pt, '起点');
  assert.equal(amap.includes('callnative=1'), true);
  assert.equal(amap.includes('coordinate=gaode'), true);

  const pfNative = peakfinderNativeUrl(pt);
  assert.equal(pfNative, 'peakfinder://?lat=38.9703&lng=113.5538&ele=1869');

  const androidGoogle = googleMapsNativeUrls(pt, 'https://www.google.com/maps/search/?api=1&query=38.970340,113.553807', {
    userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9)',
  });
  assert.equal(androidGoogle.length, 1);
  assert.equal(androidGoogle[0].startsWith('intent://maps.google.com/maps?q=38.970340,113.553807'), true);
  assert.equal(androidGoogle[0].includes('S.browser_fallback_url='), true);

  const iosGoogle = googleMapsNativeUrls(pt, 'https://www.google.com/maps/search/?api=1&query=38.970340,113.553807', {
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
  });
  assert.equal(iosGoogle.length, 1);
  assert.equal(iosGoogle[0].startsWith('comgooglemaps://?q=38.970340,113.553807'), true);

  const desktopGoogle = googleMapsNativeUrls(pt, 'https://www.google.com/maps/search/?api=1&query=38.970340,113.553807', {
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
  });
  assert.deepEqual(desktopGoogle, []);
});

test('GPS heading smoothing wraps cleanly across North and route metrics compute off-route + remaining', async () => {
  const {
    computeGpsRouteMetrics,
    normalizeHeadingDeg,
    smoothHeadingDeg,
  } = await import('../../viewer/map-controls.js');

  assert.equal(normalizeHeadingDeg(-15), 345);
  assert.equal(normalizeHeadingDeg(375), 15);
  assert.equal(normalizeHeadingDeg(NaN), null);

  // Crossing North from 355 -> 5 should step clockwise (~357.8), never spin backwards through 180.
  const crossed = smoothHeadingDeg(355, 5, 0.28);
  assert.ok(crossed > 355 || crossed < 5, `Expected shortest wrap across North, got ${crossed}`);

  const routeModel = {
    totalMeters: 2000,
    tracks: [{
      startMeters: 0,
      cumulative: [0, 1000, 2000],
      points: [
        { lat: 30.000, lon: 120.000 },
        { lat: 30.009, lon: 120.000 },
        { lat: 30.018, lon: 120.000 },
      ],
    }],
  };

  const onRoute = computeGpsRouteMetrics(30.009, 120.0001, routeModel);
  assert.ok(onRoute);
  assert.equal(onRoute.isOffRoute, false);
  assert.ok(onRoute.offRouteMeters < 20);
  assert.equal(onRoute.remainingMeters, 1000);

  const offRoute = computeGpsRouteMetrics(30.009, 120.002, routeModel);
  assert.ok(offRoute);
  assert.equal(offRoute.isOffRoute, true);
  assert.ok(offRoute.offRouteMeters > 150);
  assert.equal(offRoute.remainingMeters, 1000);

  // Closed-loop trailhead guard: at start (before progressing away), a fix closer
  // to the finish coordinate must not prematurely report "remaining ≈ 0".
  const loopRoute = {
    totalMeters: 4000,
    tracks: [{
      startMeters: 0,
      cumulative: [0, 1000, 2000, 3000, 4000],
      points: [
        { lat: 30.0000, lon: 120.0000 },
        { lat: 30.0090, lon: 120.0000 },
        { lat: 30.0090, lon: 120.0100 },
        { lat: 30.0000, lon: 120.0100 },
        { lat: 30.0001, lon: 120.0001 },
      ],
    }],
  };
  const atLoopStart = computeGpsRouteMetrics(30.0001, 120.0001, loopRoute, { hasProgressed: false });
  assert.ok(atLoopStart);
  assert.ok(atLoopStart.remainingMeters > 3500, `Expected full loop remaining at start, got ${atLoopStart.remainingMeters}`);

  const atLoopFinish = computeGpsRouteMetrics(30.0001, 120.0001, loopRoute, { hasProgressed: true });
  assert.ok(atLoopFinish);
  assert.ok(atLoopFinish.remainingMeters < 100, `Expected near-zero remaining at finish, got ${atLoopFinish.remainingMeters}`);
});
