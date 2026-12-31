'use strict';

// Syncs a standalone browser-runnable copy of TrailViewer into site/demo/viewer/
// and copies the curated public-trail demo tracks into site/demo/tracks/.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { buildViewer } = require('./build-viewer.cjs');

const ROOT = path.resolve(__dirname, '..');
const WORKSPACE_ROOT = path.resolve(ROOT, '..');

const DEMO_TRACKS = [
  {
    dest: 'wugongshan-d1.gpx',
    source: path.join('Trail', 'coros', '2026-06-10_武功山沈明线D1_24.08km-edited.gpx'),
  },
  {
    dest: 'wutai-loop.kml',
    source: path.join('Trail', '环_五台山顺朝.kml'),
  },
  {
    dest: 'shuangfeng-loop.fit',
    source: path.join('Trail', '竖环_心率_孝感双峰山.fit'),
  },
];

const REQUIRED_VIEWER_FILES = [
  'index.html',
  'app.js',
  'assets/trailviewer-icon.svg',
  'css/app.css',
  'vendor/leaflet/leaflet.js',
  'vendor/leaflet/leaflet.css',
  'vendor/maplibre/maplibre-gl.js',
  'vendor/maplibre/maplibre-gl.css',
];

function collectBuiltFiles(baseDir, currentDir = baseDir, stats = { files: 0, bytes: 0, skipped: [], relFiles: [] }) {
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      collectBuiltFiles(baseDir, fullPath, stats);
      continue;
    }
    const rel = path.relative(baseDir, fullPath).replace(/\\/g, '/');
    stats.relFiles.push(rel);
    stats.files += 1;
    stats.bytes += fs.statSync(fullPath).size;
  }
  return stats;
}

function computeViewerAssetHash(demoViewerDir, relFiles) {
  const hash = crypto.createHash('sha256');
  const sorted = [...relFiles]
    .filter((rel) => /\.(?:html|js|css)$/i.test(rel))
    .sort();
  for (const rel of sorted) {
    hash.update(rel);
    hash.update('\0');
    const raw = fs.readFileSync(path.join(demoViewerDir, rel), 'utf8').replace(/\r\n/g, '\n');
    hash.update(raw);
    hash.update('\0');
  }
  return hash.digest('hex').slice(0, 8);
}

/**
 * Appends `?v=<hash>` to local JS/CSS references in the generated `site/demo/viewer/` mirror
 * so CDN 1-year browser caching (`max-age=31536000`) never pins returning visitors on stale scripts.
 */
function stampDemoCacheBust(demoViewerDir, relFiles, versionHash) {
  const existing = new Set(relFiles);
  const stampIfLocal = (rel) => {
    const normalized = rel.replace(/^\.\//, '');
    if (normalized.startsWith('chunks/')) return rel;
    return existing.has(normalized) ? `${rel}?v=${versionHash}` : rel;
  };

  let rewrittenFiles = 0;

  // 1. Stamp index.html <link href="..."> and <script src="...">
  const htmlPath = path.join(demoViewerDir, 'index.html');
  const htmlBefore = fs.readFileSync(htmlPath, 'utf8');
  const htmlAfter = htmlBefore.replace(
    /(\b(?:href|src)=")([^"?#]+\.(?:js|css))(")/gi,
    (_m, pre, target, post) => `${pre}${stampIfLocal(target)}${post}`,
  );
  if (htmlAfter !== htmlBefore) {
    fs.writeFileSync(htmlPath, htmlAfter, 'utf8');
    rewrittenFiles += 1;
  }

  // 2. Stamp app.js and esbuild chunks for lazy CSS/vendor loads (never mutate vendor/ internals)
  for (const rel of relFiles) {
    if (!rel.endsWith('.js') || rel.startsWith('vendor/')) continue;
    const fullPath = path.join(demoViewerDir, rel);
    const before = fs.readFileSync(fullPath, 'utf8');
    let after = before.replace(
      /(\b(?:from|import)\s+['"])(\.\/[^'"?#]+\.js)(['"])/g,
      (_m, pre, target, post) => `${pre}${stampIfLocal(target)}${post}`,
    );
    after = after.replace(
      /(\bimport\(\s*['"])(\.\/[^'"?#]+\.js)(['"]\s*\))/g,
      (_m, pre, target, post) => `${pre}${stampIfLocal(target)}${post}`,
    );
    after = after.replace(
      /(['"])((?:css|vendor)\/[^'"?#]+\.(?:css|js))(['"])/g,
      (_m, pre, target, post) => `${pre}${stampIfLocal(target)}${post}`,
    );
    if (after !== before) {
      fs.writeFileSync(fullPath, after, 'utf8');
      rewrittenFiles += 1;
    }
  }

  return rewrittenFiles;
}

function syncTracks(workspaceRoot, tracksDir) {
  fs.mkdirSync(tracksDir, { recursive: true });
  const expectedNames = new Set(DEMO_TRACKS.map((track) => track.dest));
  for (const entry of fs.readdirSync(tracksDir, { withFileTypes: true })) {
    if (!expectedNames.has(entry.name)) {
      fs.rmSync(path.join(tracksDir, entry.name), { recursive: true, force: true });
    }
  }

  const results = [];
  for (const track of DEMO_TRACKS) {
    const srcPath = path.join(workspaceRoot, track.source);
    const destPath = path.join(tracksDir, track.dest);
    let status = 'kept';
    if (fs.existsSync(srcPath)) {
      fs.copyFileSync(srcPath, destPath);
      status = 'copied';
    } else if (!fs.existsSync(destPath)) {
      throw new Error(`Demo track source not found: ${srcPath}`);
    }
    const bytes = fs.statSync(destPath).size;
    if (bytes <= 0) {
      throw new Error(`Demo track is empty: ${destPath}`);
    }
    results.push({ name: track.dest, bytes, status });
  }
  return results;
}

async function syncSiteDemo({
  root = ROOT,
  workspaceRoot = WORKSPACE_ROOT,
} = {}) {
  const viewerSrc = path.join(root, 'viewer');
  const demoDir = path.join(root, 'site', 'demo');
  const demoViewerDir = path.join(demoDir, 'viewer');
  const demoTracksDir = path.join(demoDir, 'tracks');

  if (!fs.existsSync(viewerSrc)) {
    throw new Error(`Viewer source directory not found: ${viewerSrc}`);
  }

  await buildViewer(root, demoViewerDir);
  const viewerStats = collectBuiltFiles(demoViewerDir);

  for (const rel of REQUIRED_VIEWER_FILES) {
    const full = path.join(demoViewerDir, rel);
    if (!fs.existsSync(full)) {
      throw new Error(`Missing required demo viewer asset: ${rel}`);
    }
  }

  const assetHash = computeViewerAssetHash(demoViewerDir, viewerStats.relFiles);
  const stampedFiles = stampDemoCacheBust(demoViewerDir, viewerStats.relFiles, assetHash);
  viewerStats.assetHash = assetHash;
  viewerStats.stampedFiles = stampedFiles;

  // Compute a combined SW version hash from viewer assets + /app/ shell + landing page files
  // so edits to any site shell always rotate the SW cache cleanly.
  const swHash = crypto.createHash('sha256');
  swHash.update(assetHash);
  swHash.update('\0');
  for (const relApp of [
    'site/index.html',
    'site/styles.css',
    'site/app.js',
    'site/topo-data.js',
    'site/app/index.html',
    'site/app/local-store.js',
    'site/app/manifest.json',
  ]) {
    const absApp = path.join(root, relApp);
    if (!fs.existsSync(absApp)) continue;
    const rawApp = fs.readFileSync(absApp, 'utf8')
      .replace(/\r\n/g, '\n')
      .replace(/(const VIEWER_VER = ')([^']+)(';)/, '$1__VER__$3')
      .replace(/(manifest\.json\?v=)([0-9a-f]+)/, '$1__SWVER__');
    swHash.update(relApp);
    swHash.update('\0');
    swHash.update(rawApp);
    swHash.update('\0');
  }
  const swVersion = swHash.digest('hex').slice(0, 8);

  // Keep site shell VIEWER_VER and cache-busted manifest link aligned with the built hashes.
  for (const relShell of ['site/app/index.html', 'site/app.js']) {
    const shellPath = path.join(root, relShell);
    if (!fs.existsSync(shellPath)) continue;
    const before = fs.readFileSync(shellPath, 'utf8');
    let after = before.replace(
      /(const VIEWER_VER = ')([^']+)(';)/,
      `$1${assetHash}$3`,
    );
    after = after.replace(
      /(manifest\.json(?:\?v=[0-9a-f]+)?)/,
      `manifest.json?v=${swVersion}`,
    );
    if (after !== before) {
      fs.writeFileSync(shellPath, after, 'utf8');
    }
  }

  // Stamp Service Worker version + precache lists so PWA offline cache always matches this build.
  const swPath = path.join(root, 'site', 'sw.js');
  if (fs.existsSync(swPath)) {
    const coreViewerFiles = new Set([
      'index.html',
      'app.js',
      'css/app.css',
      'css/editor.css',
      'assets/trailviewer-icon.svg',
      'vendor/leaflet/leaflet.js',
      'vendor/leaflet/leaflet.css',
    ]);
    const sortedRel = [...viewerStats.relFiles].sort();
    const coreUrls = [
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
      ...sortedRel.filter((rel) => coreViewerFiles.has(rel)).map((rel) => `./demo/viewer/${rel}`),
    ];
    const extraUrls = sortedRel
      .filter((rel) => !coreViewerFiles.has(rel))
      .map((rel) => `./demo/viewer/${rel}`);

    const formatList = (items) => `[\n${items.map((u) => `  '${u}',`).join('\n')}\n]`;
    const precacheBlock = `/* SW_PRECACHE_START */\nconst CORE_PRECACHE_URLS = ${formatList(coreUrls)};\n\nconst EXTRA_PRECACHE_URLS = ${formatList(extraUrls)};\n/* SW_PRECACHE_END */`;

    const swBefore = fs.readFileSync(swPath, 'utf8');
    let swAfter = swBefore.replace(/(const SW_VERSION = ')([^']+)(';)/, `$1${swVersion}$3`);
    swAfter = swAfter.replace(/(const ASSET_VERSION = ')([^']+)(';)/, `$1${assetHash}$3`);
    swAfter = swAfter.replace(/\/\* SW_PRECACHE_START \*\/[\s\S]*?\/\* SW_PRECACHE_END \*\//, precacheBlock);
    if (swAfter !== swBefore) {
      fs.writeFileSync(swPath, swAfter, 'utf8');
    }
  }

  const tracks = syncTracks(workspaceRoot, demoTracksDir);
  return { viewer: viewerStats, tracks };
}

module.exports = { syncSiteDemo, DEMO_TRACKS };

if (require.main === module) {
  syncSiteDemo().then((summary) => {
    const viewerKb = (summary.viewer.bytes / 1024).toFixed(1);
    const skippedNote = summary.viewer.skipped.length > 0
      ? `, skipped ${summary.viewer.skipped.join(', ')}`
      : '';
    console.log(
      `site-demo viewer: ${summary.viewer.files} files (${viewerKb} KB, v=${summary.viewer.assetHash}, stamped ${summary.viewer.stampedFiles}${skippedNote}) -> site/demo/viewer/`,
    );
    for (const track of summary.tracks) {
      console.log(
        `site-demo track:  ${track.name} (${(track.bytes / 1024).toFixed(1)} KB, ${track.bytes} bytes, ${track.status})`,
      );
    }
  }).catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
