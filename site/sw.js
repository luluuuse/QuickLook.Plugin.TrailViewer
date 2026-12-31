'use strict';

// Offline App-Shell & Viewer Core Service Worker for https://wtod.tech/app/
// SW_VERSION and PRECACHE lists are stamped automatically by scripts/sync-site-demo.cjs.

const SW_VERSION = 'b88af83a';
const ASSET_VERSION = '41099f1e';
const CACHE_PREFIX = 'trailviewer-app-';
const CACHE_NAME = `${CACHE_PREFIX}${SW_VERSION}`;

/* SW_PRECACHE_START */
const CORE_PRECACHE_URLS = [
  './',
  './index.html',
  './app/',
  './app/index.html',
  './app/local-store.js',
  './app/manifest.json',
  './assets/trailviewer-icon.svg',
  './assets/pwa/icon-192.png',
  './assets/pwa/icon-512.png',
  './assets/pwa/icon-maskable-512.png',
  './assets/pwa/apple-touch-icon.png',
  './demo/viewer/app.js',
  './demo/viewer/assets/trailviewer-icon.svg',
  './demo/viewer/css/app.css',
  './demo/viewer/css/editor.css',
  './demo/viewer/index.html',
  './demo/viewer/vendor/leaflet/leaflet.css',
  './demo/viewer/vendor/leaflet/leaflet.js',
];

const EXTRA_PRECACHE_URLS = [
  './demo/viewer/assets/topo-contours.svg',
  './demo/viewer/chunks/attachments-VXHQDJFE.js',
  './demo/viewer/chunks/chunk-2CO5CTPZ.js',
  './demo/viewer/chunks/chunk-2JOVXWPO.js',
  './demo/viewer/chunks/chunk-2LEHG5FW.js',
  './demo/viewer/chunks/chunk-3RYT6KBF.js',
  './demo/viewer/chunks/chunk-42JCQ5O6.js',
  './demo/viewer/chunks/chunk-4JFDJL3S.js',
  './demo/viewer/chunks/chunk-54FGUHH5.js',
  './demo/viewer/chunks/chunk-5CXEOUMC.js',
  './demo/viewer/chunks/chunk-5LRSS5VP.js',
  './demo/viewer/chunks/chunk-62LXXBFU.js',
  './demo/viewer/chunks/chunk-6CUMHSST.js',
  './demo/viewer/chunks/chunk-74VLCVRT.js',
  './demo/viewer/chunks/chunk-7JIW7BZI.js',
  './demo/viewer/chunks/chunk-7UKWMKUY.js',
  './demo/viewer/chunks/chunk-BVDOHRQL.js',
  './demo/viewer/chunks/chunk-CHLEVA5N.js',
  './demo/viewer/chunks/chunk-D23UMCFH.js',
  './demo/viewer/chunks/chunk-D4FYVVS5.js',
  './demo/viewer/chunks/chunk-D5QVEGFP.js',
  './demo/viewer/chunks/chunk-EFAHZSNP.js',
  './demo/viewer/chunks/chunk-EIQPS5IX.js',
  './demo/viewer/chunks/chunk-ETXF53KA.js',
  './demo/viewer/chunks/chunk-FC42JOXK.js',
  './demo/viewer/chunks/chunk-I2U7TUUE.js',
  './demo/viewer/chunks/chunk-JHI7A3S4.js',
  './demo/viewer/chunks/chunk-JK6NISCK.js',
  './demo/viewer/chunks/chunk-JMZ5ZHZ7.js',
  './demo/viewer/chunks/chunk-KDJUFQIV.js',
  './demo/viewer/chunks/chunk-KMCVGHCL.js',
  './demo/viewer/chunks/chunk-L3RN5YBY.js',
  './demo/viewer/chunks/chunk-MVQ5D4ED.js',
  './demo/viewer/chunks/chunk-N6E3F3ID.js',
  './demo/viewer/chunks/chunk-OBXINEJ5.js',
  './demo/viewer/chunks/chunk-QGCX3BYN.js',
  './demo/viewer/chunks/chunk-QHGLG6ZN.js',
  './demo/viewer/chunks/chunk-RGHBKRCS.js',
  './demo/viewer/chunks/chunk-SIVMLHEK.js',
  './demo/viewer/chunks/chunk-TLD5RYBK.js',
  './demo/viewer/chunks/chunk-ZEDKJR44.js',
  './demo/viewer/chunks/command-palette-UBVM33LP.js',
  './demo/viewer/chunks/compare-session-WPK3YIFG.js',
  './demo/viewer/chunks/editor-overlay-PAS4ZMP5.js',
  './demo/viewer/chunks/editor-session-G3HPIE27.js',
  './demo/viewer/chunks/editor-shell-DBAQD4JE.js',
  './demo/viewer/chunks/export-BQUXWTXX.js',
  './demo/viewer/chunks/fit-CGNFWPKD.js',
  './demo/viewer/chunks/geojson-KFLXSWK3.js',
  './demo/viewer/chunks/gpx-IY5EZEXT.js',
  './demo/viewer/chunks/gpx-serializer-GBE6HWJR.js',
  './demo/viewer/chunks/i18n-core-en-D7RZEUYQ.js',
  './demo/viewer/chunks/i18n-core-zh-HFUE5COR.js',
  './demo/viewer/chunks/i18n-editor-en-DV5XCQBT.js',
  './demo/viewer/chunks/i18n-editor-zh-6O4LTGF7.js',
  './demo/viewer/chunks/i18n-recap-en-TXVUP2I4.js',
  './demo/viewer/chunks/i18n-recap-zh-VNUUJWGB.js',
  './demo/viewer/chunks/kml-L3BNQFVT.js',
  './demo/viewer/chunks/kmz-browser-5K6A65XR.js',
  './demo/viewer/chunks/layer-custom-form-3U4UJO66.js',
  './demo/viewer/chunks/map-3d-FB6EATOT.js',
  './demo/viewer/chunks/measure-SWCFITHN.js',
  './demo/viewer/chunks/mobile-shell-RXAQK6BV.js',
  './demo/viewer/chunks/overlay-export-XTOQUUJU.js',
  './demo/viewer/chunks/palette-commands-7SJP7KGL.js',
  './demo/viewer/chunks/photo-viewer-HOPXJAQU.js',
  './demo/viewer/chunks/playback-controller-EEONGZXX.js',
  './demo/viewer/chunks/playback-marker-N2UFHULC.js',
  './demo/viewer/chunks/recap-analysis-4Y2SEQST.js',
  './demo/viewer/chunks/recap-china-map-FXLD5WSQ.js',
  './demo/viewer/chunks/recap-cloud-L5KW6XUK.js',
  './demo/viewer/chunks/recap-geocode-V5CXSJSM.js',
  './demo/viewer/chunks/recap-regions-FPTOQT7Z.js',
  './demo/viewer/chunks/recap-studio-ERSEM74C.js',
  './demo/viewer/chunks/recap-world-map-2QLHOYTU.js',
  './demo/viewer/chunks/split-view-OTTTV7DQ.js',
  './demo/viewer/chunks/tcx-WTLAIUB5.js',
  './demo/viewer/chunks/toolbox-attachments-ZAXKZBI2.js',
  './demo/viewer/chunks/toolbox-coordinates-AIO4667P.js',
  './demo/viewer/chunks/toolbox-main-SRGEQLQY.js',
  './demo/viewer/chunks/toolbox-measure-RPTQDB24.js',
  './demo/viewer/chunks/toolbox-update-WLCN664J.js',
  './demo/viewer/chunks/track-editor-store-6AIT4WBP.js',
  './demo/viewer/chunks/track-ops-PDQ2YGJL.js',
  './demo/viewer/css/command-palette.css',
  './demo/viewer/css/layer-settings.css',
  './demo/viewer/css/mobile-shell.css',
  './demo/viewer/css/photos.css',
  './demo/viewer/css/recap.css',
  './demo/viewer/css/toolbox.css',
  './demo/viewer/vendor/leaflet/LICENSE',
  './demo/viewer/vendor/maplibre/LICENSE',
  './demo/viewer/vendor/maplibre/maplibre-gl.css',
  './demo/viewer/vendor/maplibre/maplibre-gl.js',
];
/* SW_PRECACHE_END */

function isLandingHtmlPath(pathname) {
  return pathname === '/' || pathname === '/index.html';
}

function isAppShellPath(pathname) {
  return pathname === '/app/' || pathname === '/app/index.html';
}

function isNetworkFirstAsset(pathname) {
  return pathname === '/app/manifest.json';
}

function isCacheableAppAsset(pathname) {
  return pathname.startsWith('/app/')
    || pathname.startsWith('/demo/viewer/')
    || pathname.startsWith('/assets/')
    || pathname === '/styles.css'
    || pathname === '/app.js'
    || pathname === '/topo-data.js';
}

function isDemoTrackPath(pathname) {
  return pathname.startsWith('/demo/tracks/');
}

async function precacheBatched(cache, urls, { strict = false, concurrency = 4 } = {}) {
  const queue = urls.slice();
  const worker = async () => {
    while (queue.length > 0) {
      const rel = queue.shift();
      if (!rel) continue;
      try {
        const req = new Request(rel, { cache: 'reload' });
        const res = await fetch(req);
        if (res && res.ok) {
          await cache.put(new Request(rel), res.clone());
        } else if (strict) {
          throw new Error(`Precache HTTP ${res ? res.status : 0} for ${rel}`);
        }
      } catch (err) {
        if (strict) throw err;
      }
    }
  };
  const count = Math.max(1, Math.min(concurrency, queue.length || 1));
  await Promise.all(Array.from({ length: count }, () => worker()));
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // Keep install lightweight so first-time visitors on slow cross-border links are never starved.
    // Heavy lazy chunks in EXTRA_PRECACHE_URLS are cached on demand when used.
    await precacheBatched(cache, CORE_PRECACHE_URLS, { strict: true, concurrency: 4 });
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
        .map((key) => caches.delete(key)),
    );
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

async function staleWhileRevalidateHtml(request, cacheKeys) {
  const cache = await caches.open(CACHE_NAME);
  let cached = null;
  for (const key of cacheKeys) {
    cached = await cache.match(key, { ignoreSearch: true });
    if (cached) break;
  }
  if (!cached) {
    cached = await cache.match(request, { ignoreSearch: true });
  }

  const refresh = fetch(request)
    .then((res) => {
      if (res && res.ok && res.type === 'basic') {
        for (const key of cacheKeys) {
          cache.put(new Request(key), res.clone()).catch(() => {});
        }
      }
      return res;
    })
    .catch(() => null);

  if (cached) {
    return { response: cached, revalidate: refresh };
  }
  const fresh = await refresh;
  if (fresh) return { response: fresh, revalidate: Promise.resolve() };
  return { response: await fetch(request), revalidate: Promise.resolve() };
}

async function networkFirstAsset(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const networkPromise = fetch(request);
    const timeoutPromise = new Promise((_, reject) => {
      setTimeout(() => reject(new Error('network-timeout')), 2500);
    });
    const res = await Promise.race([networkPromise, timeoutPromise]);
    if (res && res.ok && res.type === 'basic') {
      const url = new URL(request.url);
      cache.put(new Request(`${url.origin}${url.pathname}`), res.clone()).catch(() => {});
      return res;
    }
  } catch {
    // Fall through to cached offline manifest.
  }
  const cached = await cache.match(request, { ignoreSearch: true });
  if (cached) return cached;
  return fetch(request);
}

async function cacheFirstAsset(request) {
  const cache = await caches.open(CACHE_NAME);
  const url = new URL(request.url);
  const vParam = url.searchParams.get('v') || url.searchParams.get('ver');
  if (vParam) {
    const exact = await cache.match(request, { ignoreSearch: false });
    if (exact) return exact;
    // Match precached bare asset directly when query version equals current SW/viewer build.
    if (vParam === ASSET_VERSION || vParam === SW_VERSION) {
      const precached = await cache.match(request, { ignoreSearch: true });
      if (precached) return precached;
    }
    try {
      const res = await fetch(request);
      if (res && res.ok && res.type === 'basic') {
        cache.put(request, res.clone()).catch(() => {});
        cache.put(new Request(`${url.origin}${url.pathname}`), res.clone()).catch(() => {});
      }
      return res;
    } catch {
      const offlineFallback = await cache.match(request, { ignoreSearch: true });
      if (offlineFallback) return offlineFallback;
      throw new Error('offline-asset-miss');
    }
  }
  const cached = await cache.match(request, { ignoreSearch: true });
  if (cached) return cached;
  const res = await fetch(request);
  if (res && res.ok && res.type === 'basic') {
    const bareUrl = `${url.origin}${url.pathname}`;
    cache.put(new Request(bareUrl), res.clone()).catch(() => {});
  }
  return res;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  // Never intercept cross-origin map tiles, weather APIs, analytics, or cloud services.
  if (url.origin !== self.location.origin) return;

  if (url.pathname === '/app') {
    event.respondWith(Promise.resolve(Response.redirect(`${url.origin}/app/${url.search}`, 301)));
    return;
  }

  if (isLandingHtmlPath(url.pathname)) {
    event.respondWith((async () => {
      const { response, revalidate } = await staleWhileRevalidateHtml(request, ['./', './index.html']);
      event.waitUntil(revalidate);
      return response;
    })());
    return;
  }

  if (isAppShellPath(url.pathname)) {
    event.respondWith((async () => {
      const { response, revalidate } = await staleWhileRevalidateHtml(request, ['./app/', './app/index.html']);
      event.waitUntil(revalidate);
      return response;
    })());
    return;
  }

  if (isNetworkFirstAsset(url.pathname)) {
    event.respondWith(networkFirstAsset(request));
    return;
  }

  if (isCacheableAppAsset(url.pathname) || isDemoTrackPath(url.pathname)) {
    event.respondWith(cacheFirstAsset(request));
  }
});
