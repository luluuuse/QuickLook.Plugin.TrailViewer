'use strict';

// Syncs a standalone browser-runnable copy of TrailViewer into site/demo/viewer/
// and copies the curated public-trail demo tracks into site/demo/tracks/.
const fs = require('fs');
const path = require('path');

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
  'css/tokens.css',
  'css/panels.css',
  'css/profile.css',
  'css/layers.css',
  'css/map-data.css',
  'vendor/leaflet/leaflet.js',
  'vendor/leaflet/leaflet.css',
  'vendor/maplibre/maplibre-gl.js',
  'vendor/maplibre/maplibre-gl.css',
];

function shouldSkipViewerFile(name) {
  const lower = name.toLowerCase();
  return lower.endsWith('.d.ts')
    || lower.endsWith('.map')
    || lower === '.ds_store'
    || lower === 'thumbs.db';
}

function copyViewerTree(srcDir, destDir, stats, baseSrcDir = srcDir) {
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyViewerTree(srcPath, destPath, stats, baseSrcDir);
      continue;
    }
    if (shouldSkipViewerFile(entry.name)) {
      stats.skipped.push(path.relative(baseSrcDir, srcPath).replace(/\\/g, '/'));
      continue;
    }
    fs.copyFileSync(srcPath, destPath);
    stats.files += 1;
    stats.bytes += fs.statSync(destPath).size;
  }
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

function syncSiteDemo({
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

  fs.rmSync(demoViewerDir, { recursive: true, force: true });
  const viewerStats = { files: 0, bytes: 0, skipped: [] };
  copyViewerTree(viewerSrc, demoViewerDir, viewerStats);

  for (const rel of REQUIRED_VIEWER_FILES) {
    const full = path.join(demoViewerDir, rel);
    if (!fs.existsSync(full)) {
      throw new Error(`Missing required demo viewer asset: ${rel}`);
    }
  }

  const tracks = syncTracks(workspaceRoot, demoTracksDir);
  return { viewer: viewerStats, tracks };
}

module.exports = { syncSiteDemo, DEMO_TRACKS };

if (require.main === module) {
  try {
    const summary = syncSiteDemo();
    const viewerKb = (summary.viewer.bytes / 1024).toFixed(1);
    const skippedNote = summary.viewer.skipped.length > 0
      ? `, skipped ${summary.viewer.skipped.join(', ')}`
      : '';
    console.log(
      `site-demo viewer: ${summary.viewer.files} files (${viewerKb} KB${skippedNote}) -> site/demo/viewer/`,
    );
    for (const track of summary.tracks) {
      console.log(
        `site-demo track:  ${track.name} (${(track.bytes / 1024).toFixed(1)} KB, ${track.bytes} bytes, ${track.status})`,
      );
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
