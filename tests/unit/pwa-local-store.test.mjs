import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  computeEntryBytes,
  formatByteSize,
  formatRelativeTime,
  planRecentEviction,
  recentEntryId,
} from '../../site/app/local-store.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('local-store pure helpers compute sizes, dedup IDs, eviction, and relative times', () => {
  assert.equal(
    computeEntryBytes({
      bytes: new Uint8Array(1200),
      extraFiles: [{ name: 'b.gpx', bytes: new Uint8Array(300) }],
    }),
    1500,
  );

  const id1 = recentEntryId({ fileName: 'Wutai.GPX', byteLength: 5000, extraNames: ['b.kml', 'a.kml'] });
  const id2 = recentEntryId({ fileName: 'wutai.gpx', byteLength: 5000, extraNames: ['A.KML', 'B.KML'] });
  assert.equal(id1, id2);

  // Eviction enforces maxItems, maxTotalBytes, and bumps duplicates cleanly.
  const existing = [
    { id: 'old-1', byteLength: 15, openedAt: 100 },
    { id: 'old-2', byteLength: 15, openedAt: 200 },
    { id: 'old-3', byteLength: 15, openedAt: 300 },
  ];
  const incoming = { id: 'new-4', byteLength: 15, openedAt: 400 };
  const plan = planRecentEviction(existing, incoming, { maxItems: 3, maxTotalBytes: 35 });
  assert.deepEqual(plan.keep.map((x) => x.id), ['new-4', 'old-3']);
  assert.deepEqual(plan.removeIds, ['old-2', 'old-1']);

  assert.equal(formatByteSize(512), '512 B');
  assert.equal(formatByteSize(2048), '2.0 KB');
  assert.equal(formatByteSize(2.5 * 1024 * 1024), '2.5 MB');

  const now = 1_700_000_000_000;
  assert.equal(formatRelativeTime(now - 20_000, now, 'zh'), '刚刚');
  assert.equal(formatRelativeTime(now - 5 * 60_000, now, 'zh'), '5 分钟前');
  assert.equal(formatRelativeTime(now - 3 * 3600_000, now, 'en'), '3h ago');
  assert.equal(formatRelativeTime(now - 26 * 3600_000, now, 'en'), 'Yesterday');
});

test('PWA manifest declares standalone mode, clean app name, adaptive DayNight chrome, valid icons, and all 6 file handlers', () => {
  const manifestPath = path.join(ROOT, 'site', 'app', 'manifest.json');
  assert.equal(fs.existsSync(path.join(ROOT, 'site', 'app', 'manifest.webmanifest')), false, 'Old .webmanifest should be removed');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  assert.equal(manifest.name, '一瞥山');
  assert.equal(manifest.short_name, '一瞥山');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.theme_color, undefined, 'Omit static theme_color so Android bottom nav adapts to OS DayNight');
  assert.equal(manifest.background_color, undefined, 'Omit static background_color so splash adapts to OS DayNight');
  assert.equal(manifest.start_url, './?source=pwa');
  assert.equal(manifest.scope, '../');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 3);

  for (const icon of manifest.icons) {
    const abs = path.resolve(path.dirname(manifestPath), icon.src);
    assert.ok(fs.existsSync(abs), `Missing PWA icon asset: ${icon.src}`);
    assert.ok(fs.statSync(abs).size > 500, `PWA icon looks empty: ${icon.src}`);
  }

  const appleTouch = path.join(ROOT, 'site', 'assets', 'pwa', 'apple-touch-icon.png');
  assert.ok(fs.existsSync(appleTouch), 'Missing apple-touch-icon.png');

  const acceptedExts = new Set(
    (manifest.file_handlers || []).flatMap((h) => Object.values(h.accept || {}).flat()),
  );
  for (const ext of ['.gpx', '.kml', '.kmz', '.fit', '.tcx', '.geojson']) {
    assert.ok(acceptedExts.has(ext), `Missing PWA file_handler extension: ${ext}`);
  }
});

test('Service Worker cache version matches /app/ manifest stamp and every precached file exists', () => {
  const appHtml = fs.readFileSync(path.join(ROOT, 'site', 'app', 'index.html'), 'utf8');
  const swText = fs.readFileSync(path.join(ROOT, 'site', 'sw.js'), 'utf8');

  const manifestVer = appHtml.match(/manifest\.json\?v=([0-9a-f]+)/)?.[1];
  const swVer = swText.match(/const SW_VERSION = '([^']+)';/)?.[1];
  assert.ok(manifestVer && swVer, 'Expected cache-busted manifest.json link and SW_VERSION constants');
  assert.equal(swVer, manifestVer, 'SW_VERSION must stay synced with /app/ manifest cache-bust version');

  const urls = Array.from(swText.matchAll(/'(\.\/[^']+)'/g), (m) => m[1]);
  assert.ok(urls.length >= 20, `Expected full precache URL list in site/sw.js, got ${urls.length}`);

  for (const rel of urls) {
    const target = rel.endsWith('/') ? `${rel}index.html` : rel;
    const abs = path.resolve(ROOT, 'site', target);
    assert.ok(fs.existsSync(abs), `Precached SW asset does not exist on disk: ${rel}`);
  }
});
