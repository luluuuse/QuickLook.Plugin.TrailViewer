'use strict';

// Offline App-Shell & Viewer Core Service Worker for https://wtod.tech/app/
// SW_VERSION and PRECACHE lists are stamped automatically by scripts/sync-site-demo.cjs.

const SW_VERSION = 'affc3a2f';
const CACHE_PREFIX = 'trailviewer-app-';
const CACHE_NAME = `${CACHE_PREFIX}${SW_VERSION}`;

/* SW_PRECACHE_START */
const CORE_PRECACHE_URLS = [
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
  './demo/viewer/chunks/chunk-2JOVXWPO.js',
  './demo/viewer/chunks/chunk-2LEHG5FW.js',
  './demo/viewer/chunks/chunk-3RYT6KBF.js',
  './demo/viewer/chunks/chunk-42JCQ5O6.js',
  './demo/viewer/chunks/chunk-4AREY4FM.js',
  './demo/viewer/chunks/chunk-4JFDJL3S.js',
  './demo/viewer/chunks/chunk-4OERT4OD.js',
  './demo/viewer/chunks/chunk-54FGUHH5.js',
  './demo/viewer/chunks/chunk-5CXEOUMC.js',
  './demo/viewer/chunks/chunk-5LRSS5VP.js',
  './demo/viewer/chunks/chunk-62LXXBFU.js',
  './demo/viewer/chunks/chunk-6CUMHSST.js',
  './demo/viewer/chunks/chunk-74VLCVRT.js',
  './demo/viewer/chunks/chunk-75J3NOYN.js',
  './demo/viewer/chunks/chunk-7JIW7BZI.js',
  './demo/viewer/chunks/chunk-BVDOHRQL.js',
  './demo/viewer/chunks/chunk-D4FYVVS5.js',
  './demo/viewer/chunks/chunk-D5QVEGFP.js',
  './demo/viewer/chunks/chunk-DQE2AY2J.js',
  './demo/viewer/chunks/chunk-E7SGI5V7.js',
  './demo/viewer/chunks/chunk-EFAHZSNP.js',
  './demo/viewer/chunks/chunk-EIQPS5IX.js',
  './demo/viewer/chunks/chunk-ETXF53KA.js',
  './demo/viewer/chunks/chunk-FC42JOXK.js',
  './demo/viewer/chunks/chunk-GGGCRKFY.js',
  './demo/viewer/chunks/chunk-I2U7TUUE.js',
  './demo/viewer/chunks/chunk-JMZ5ZHZ7.js',
  './demo/viewer/chunks/chunk-KDJUFQIV.js',
  './demo/viewer/chunks/chunk-KMCVGHCL.js',
  './demo/viewer/chunks/chunk-L3RN5YBY.js',
  './demo/viewer/chunks/chunk-MKTMMU5J.js',
  './demo/viewer/chunks/chunk-MVQ5D4ED.js',
  './demo/viewer/chunks/chunk-NJOWRLLD.js',
  './demo/viewer/chunks/chunk-QGCX3BYN.js',
  './demo/viewer/chunks/chunk-QHGLG6ZN.js',
  './demo/viewer/chunks/chunk-RGHBKRCS.js',
  './demo/viewer/chunks/chunk-SIVMLHEK.js',
  './demo/viewer/chunks/chunk-TLD5RYBK.js',
  './demo/viewer/chunks/chunk-UINK66JO.js',
  './demo/viewer/chunks/command-palette-UBVM33LP.js',
  './demo/viewer/chunks/compare-session-ZOWRTU7S.js',
  './demo/viewer/chunks/editor-overlay-TU5JYR2E.js',
  './demo/viewer/chunks/editor-session-7VJ7MX2B.js',
  './demo/viewer/chunks/editor-shell-YYQ2GAG5.js',
  './demo/viewer/chunks/export-BQUXWTXX.js',
  './demo/viewer/chunks/fit-CGNFWPKD.js',
  './demo/viewer/chunks/geojson-PESRHWWP.js',
  './demo/viewer/chunks/gpx-7V7UTIEA.js',
  './demo/viewer/chunks/gpx-serializer-GBE6HWJR.js',
  './demo/viewer/chunks/i18n-core-en-M7ZVHRUB.js',
  './demo/viewer/chunks/i18n-core-zh-LPGL3WYR.js',
  './demo/viewer/chunks/i18n-editor-en-DV5XCQBT.js',
  './demo/viewer/chunks/i18n-editor-zh-6O4LTGF7.js',
  './demo/viewer/chunks/i18n-recap-en-TXVUP2I4.js',
  './demo/viewer/chunks/i18n-recap-zh-VNUUJWGB.js',
  './demo/viewer/chunks/kml-OYRMVMLL.js',
  './demo/viewer/chunks/kmz-browser-5K6A65XR.js',
  './demo/viewer/chunks/layer-custom-form-7H43VF3B.js',
  './demo/viewer/chunks/map-3d-IAUY3NJJ.js',
  './demo/viewer/chunks/measure-SWCFITHN.js',
  './demo/viewer/chunks/mobile-shell-W2AHPWJL.js',
  './demo/viewer/chunks/overlay-export-5G3T4MOX.js',
  './demo/viewer/chunks/palette-commands-7SJP7KGL.js',
  './demo/viewer/chunks/photo-viewer-2DSOERR7.js',
  './demo/viewer/chunks/playback-controller-EEONGZXX.js',
  './demo/viewer/chunks/playback-marker-N2UFHULC.js',
  './demo/viewer/chunks/recap-analysis-JPPN4P6X.js',
  './demo/viewer/chunks/recap-china-map-FXLD5WSQ.js',
  './demo/viewer/chunks/recap-cloud-LMLUR3NL.js',
  './demo/viewer/chunks/recap-geocode-7XYJM725.js',
  './demo/viewer/chunks/recap-regions-POTXDG2J.js',
  './demo/viewer/chunks/recap-studio-SQFZDULB.js',
  './demo/viewer/chunks/recap-world-map-2QLHOYTU.js',
  './demo/viewer/chunks/split-view-P6Q23QBS.js',
  './demo/viewer/chunks/tcx-SZJR4WZY.js',
  './demo/viewer/chunks/toolbox-attachments-ZAXKZBI2.js',
  './demo/viewer/chunks/toolbox-coordinates-3HQCNLPS.js',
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

function isAppShellPath(pathname) {
  return pathname === '/app/' || pathname === '/app/index.html';
}

function isNetworkFirstAsset(pathname) {
  return pathname === '/app/manifest.json';
}

function isCacheableAppAsset(pathname) {
  return pathname.startsWith('/app/')
    || pathname.startsWith('/demo/viewer/')
    || pathname.startsWith('/assets/pwa/')
    || pathname === '/assets/trailviewer-icon.svg';
}

function isDemoTrackPath(pathname) {
  return pathname.startsWith('/demo/tracks/');
}

async function precacheBatched(cache, urls, { strict = false, concurrency = 6 } = {}) {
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
    await precacheBatched(cache, CORE_PRECACHE_URLS, { strict: true, concurrency: 6 });
    await precacheBatched(cache, EXTRA_PRECACHE_URLS, { strict: false, concurrency: 8 });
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

async function networkFirstHtml(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const networkPromise = fetch(request);
    const timeoutPromise = new Promise((_, reject) => {
      setTimeout(() => reject(new Error('network-timeout')), 3500);
    });
    const res = await Promise.race([networkPromise, timeoutPromise]);
    if (res && res.ok) {
      cache.put(new Request('./app/'), res.clone()).catch(() => {});
      cache.put(new Request('./app/index.html'), res.clone()).catch(() => {});
      return res;
    }
  } catch {
    // Fall through to cached offline shell.
  }
  const cached = await cache.match('./app/index.html', { ignoreSearch: true })
    || await cache.match('./app/', { ignoreSearch: true })
    || await cache.match(request, { ignoreSearch: true });
  if (cached) return cached;
  return fetch(request);
}

async function networkFirstAsset(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const networkPromise = fetch(request);
    const timeoutPromise = new Promise((_, reject) => {
      setTimeout(() => reject(new Error('network-timeout')), 3500);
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
  const versioned = url.searchParams.has('v') || url.searchParams.has('ver');
  if (versioned) {
    const exact = await cache.match(request, { ignoreSearch: false });
    if (exact) return exact;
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

  // Never intercept cross-origin map tiles, weather APIs, or cloud services.
  if (url.origin !== self.location.origin) return;

  if (url.pathname === '/app') {
    event.respondWith(Promise.resolve(Response.redirect(`${url.origin}/app/${url.search}`, 301)));
    return;
  }

  if (isAppShellPath(url.pathname)) {
    event.respondWith(networkFirstHtml(request));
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
