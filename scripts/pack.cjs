// Build the QLP plugin package without external packaging dependencies.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { spawnSync } = require('child_process');
const { readVersion } = require('./version.cjs');
const { buildViewer } = require('./build-viewer.cjs');

const skipExt = new Set(['.pdb', '.xml']);
const skipFiles = new Set(['Microsoft.Web.WebView2.WinForms.dll']);
const skipPrefixes = ['runtimes/win-arm64/'];

function shouldSkip(name, baseName) {
  if (skipExt.has(path.extname(baseName))) return true;
  if (baseName.endsWith('.deps.json')) return true;
  if (skipFiles.has(name) || skipFiles.has(baseName)) return true;
  return skipPrefixes.some((prefix) => name.startsWith(prefix));
}

function walk(dir, prefix = '') {
  const entries = [];
  const items = fs.readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const item of items) {
    const name = prefix ? `${prefix}/${item.name}` : item.name;
    if (item.isDirectory()) {
      if (!skipPrefixes.includes(`${name}/`)) {
        entries.push(...walk(path.join(dir, item.name), name));
      }
    } else if (!shouldSkip(name, item.name)) {
      entries.push({ name, data: fs.readFileSync(path.join(dir, item.name)) });
    }
  }
  return entries;
}

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c;
  }
  return table;
})();

function crc32(buffer) {
  let crc = -1;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ -1) >>> 0;
}

const DOS_TIME = ((12 << 11) | (0 << 5) | 0) & 0xffff;
const DOS_DATE = (((2024 - 1980) << 9) | (1 << 5) | 1) & 0xffff;

function buildZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const raw = entry.data;
    const packed = zlib.deflateRawSync(raw, { level: 9 });
    const crc = crc32(raw);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, name, packed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += local.length + name.length + packed.length;
  }

  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...locals, directory, end]);
}

function collectFilesRecursive(dir, relPrefix, predicate, out) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'bin' || entry.name === 'obj' || entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      collectFilesRecursive(full, rel, predicate, out);
    } else if (entry.isFile() && predicate(entry.name, rel)) {
      out.push({ full, rel });
    }
  }
}

function assertFreshReleaseBuild(root, release) {
  const pluginDll = path.join(release, 'QuickLook.Plugin.TrailViewer.dll');
  if (!fs.existsSync(pluginDll)) {
    throw new Error(`missing ${pluginDll}; run a Release dotnet build before packing`);
  }
  const dllMtime = fs.statSync(pluginDll).mtimeMs;
  const inputs = [];
  collectFilesRecursive(
    path.join(root, 'src'),
    'src',
    (name) => name.endsWith('.cs') || name === 'QuickLook.Plugin.TrailViewer.csproj' || name === 'QuickLook.Plugin.Metadata.config',
    inputs,
  );
  collectFilesRecursive(path.join(root, 'viewer'), 'viewer', () => true, inputs);
  for (const rel of ['Directory.Build.props', 'Directory.Build.targets', 'QuickLook.Plugin.Metadata.config']) {
    const full = path.join(root, rel);
    if (fs.existsSync(full)) inputs.push({ full, rel });
  }
  const stale = [];
  for (const item of inputs) {
    if (fs.statSync(item.full).mtimeMs > dllMtime + 1000) stale.push(item.rel);
  }
  if (stale.length > 0) {
    const preview = stale.length > 8 ? `${stale.slice(0, 8).join(', ')} (+${stale.length - 8} more)` : stale.join(', ');
    throw new Error(`Release DLL is older than ${preview}; run Release dotnet build before packing`);
  }
}

function checkReleasedTag(root, version, strictVersion) {
  const tag = `v${version}`;
  const result = spawnSync('git', ['rev-parse', '-q', '--verify', `refs/tags/${tag}`], {
    cwd: root,
    encoding: 'utf8',
    shell: false,
  });
  if (result.status === 0 && (result.stdout || '').trim()) {
    const message = `git tag ${tag} already exists; advance TrailViewerVersionPrefix before a formal release`;
    if (strictVersion) throw new Error(message);
    console.warn(`WARN  pack: ${message}`);
  }
}

async function packRelease(root, release, out, version, { dryRun = false, strictVersion = false } = {}) {
  if (!fs.existsSync(release)) throw new Error(`no build output at ${release}; build the Release first`);
  assertFreshReleaseBuild(root, release);
  checkReleasedTag(root, version, strictVersion);
  const packViewerDir = path.join(root, 'bin', 'Pack', 'viewer');
  await buildViewer(root, packViewerDir);

  const releaseEntries = walk(release).filter((entry) => !entry.name.startsWith('viewer/'));
  const viewerEntries = walk(packViewerDir, 'viewer');
  const entries = [...releaseEntries, ...viewerEntries]
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  if (entries.length === 0) throw new Error(`${release} is empty`);

  const entryNames = new Set(entries.map((entry) => entry.name));
  const requiredViewerFiles = [
    'viewer/index.html',
    'viewer/app.js',
    'viewer/css/app.css',
    'viewer/css/editor.css',
    'viewer/vendor/leaflet/leaflet.js',
    'viewer/vendor/leaflet/leaflet.css',
    'viewer/vendor/leaflet/LICENSE',
    'viewer/vendor/maplibre/maplibre-gl.js',
    'viewer/vendor/maplibre/maplibre-gl.css',
    'viewer/vendor/maplibre/LICENSE',
    'viewer/assets/trailviewer-icon.svg',
  ];
  const missing = requiredViewerFiles.filter((file) => !entryNames.has(file));
  if (missing.length > 0) {
    throw new Error(`release viewer is missing required files: ${missing.join(', ')}`);
  }
  const hasChunks = entries.some((entry) => entry.name.startsWith('viewer/chunks/') && entry.name.endsWith('.js'));
  if (!hasChunks) {
    throw new Error('release viewer has no lazy-loaded JS chunks under viewer/chunks/');
  }
  const forbidden = entries
    .map((entry) => entry.name)
    .filter((name) => name.endsWith('.d.ts') || name === 'viewer/vendor/versions.json');
  if (forbidden.length > 0) {
    throw new Error(`release viewer contains non-runtime files: ${forbidden.join(', ')}`);
  }

  const builtConfig = path.join(release, 'QuickLook.Plugin.Metadata.config');
  if (!fs.existsSync(builtConfig)) throw new Error('release metadata is missing; rebuild before packing');
  const built = fs.readFileSync(builtConfig, 'utf8').match(/<Version>\s*([^<\s]+)\s*<\/Version>/);
  if (!built) throw new Error('release metadata has no Version');
  if (built[1] !== version) {
    throw new Error(`build output is ${built[1]} but Directory.Build.props says ${version}`);
  }

  entries.unshift(
    { name: 'LICENSE', data: fs.readFileSync(path.join(root, 'LICENSE')) },
    { name: 'THIRD_PARTY_NOTICES.md', data: fs.readFileSync(path.join(root, 'THIRD_PARTY_NOTICES.md')) },
  );
  const zip = buildZip(entries);
  if (!dryRun) {
    fs.writeFileSync(out, zip);
  }
  return {
    entries: entries.length,
    inBytes: entries.reduce((sum, entry) => sum + entry.data.length, 0),
    outBytes: zip.length,
    sha256: crypto.createHash('sha256').update(zip).digest('hex').toUpperCase(),
    dryRun,
  };
}

const cliArgs = new Set(process.argv.slice(2));
const dryRun = cliArgs.has('--dry-run');
const strictVersion = cliArgs.has('--strict-version');
const root = path.resolve(__dirname, '..');
const version = readVersion().version;
const out = path.join(root, `QuickLook.Plugin.TrailViewer-${version}.qlplugin`);

packRelease(root, path.join(root, 'bin', 'Release'), out, version, { dryRun, strictVersion })
  .then((result) => {
    const prefix = result.dryRun ? '[dry-run] ' : '';
    console.log(`${prefix}${path.basename(out)}: ${result.entries} files, `
      + `${(result.inBytes / 1024).toFixed(0)} KB -> ${(result.outBytes / 1024).toFixed(0)} KB`);
  })
  .catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
