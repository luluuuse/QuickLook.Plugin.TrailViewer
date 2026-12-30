import test from 'node:test';
import assert from 'node:assert/strict';
import {
  configureTrackFileInput,
  isInAppBrowser,
  isMobilePlatform,
  partitionTrackFiles,
} from '../../viewer/mobile-compat.js';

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
