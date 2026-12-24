// Static production-reachability gate:
// 1. Fails if any viewer/*.js export is never referenced in any other production file or internally
//    (catches orphaned feature engines left behind after UI removal even when legacy unit tests still import them).
// 2. Fails if any i18n key in viewer/i18n-*-zh.js is never referenced in production viewer code or HTML.
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const viewerDir = path.join(root, 'viewer');

// Explicit allowlist of intentional test/utility helpers that are not called from another viewer module.
// Do NOT add retired feature entrypoints here—delete dead feature code and its obsolete tests instead.
const ALLOWED_TEST_ONLY_EXPORTS = new Set([
  'coordinates.js:coordinateText',
  'dem-elevation.js:encodeTerrariumRgb',
  'dem-elevation.js:clearDemTileCache',
  'diagnostics.js:assertInvariant',
  'diagnostics.js:clearDiagnostics',
  'fit.js:isFit',
  'geojson.js:isGeoJsonText',
  'icons.js:WEATHER_MARK_NAMES',
  'icons.js:UI_ICON_NAMES',
  'icons.js:DATA_SYMBOL_NAMES',
  'map-3d.js:EXAGGERATION_LEVELS',
  'playback-marker.js:playback3DShadowHtml',
  'playback-marker.js:playback3DActorHtml',
  'profile.js:slopeScale',
  'recap-analysis.js:getSeasonalRecapWindow',
  'recap-geocode.js:loadCustomNames',
  'recap-regions.js:resolveSmartTrackName',
  'storage.js:removeStored',
  'tcx.js:parseTcx',
  'track-analysis.js:naismithSeconds',
  'track-selector.js:waypointMatchesTrack',
  'view-mode.js:isEditorActive',
  'weather.js:providersForCategory',
  'weather.js:categoryForProvider',
]);

function readViewerFiles() {
  const names = fs.readdirSync(viewerDir).filter((f) => f.endsWith('.js')).sort();
  /** @type {Record<string, string>} */
  const contents = {};
  for (const name of names) {
    contents[name] = fs.readFileSync(path.join(viewerDir, name), 'utf8');
  }
  const html = fs.readFileSync(path.join(viewerDir, 'index.html'), 'utf8');
  return { contents, html };
}

function checkOrphanedExports(contents, html) {
  const nonI18nEntries = Object.entries(contents).filter(([file]) => !file.startsWith('i18n-'));
  const errors = [];

  for (const [file, code] of nonI18nEntries) {
    const exportRe = /\bexport\s+(?:async\s+)?(?:function|const|let|class)\s+([A-Za-z0-9_$]+)/g;
    let match;
    while ((match = exportRe.exec(code)) !== null) {
      const name = match[1];
      if (/^_.*ForTests$/.test(name)) continue;
      if (ALLOWED_TEST_ONLY_EXPORTS.has(`${file}:${name}`)) continue;

      const wordRe = new RegExp(`\\b${name}\\b`);
      let usedElsewhere = wordRe.test(html);
      if (!usedElsewhere) {
        for (const [otherFile, otherCode] of nonI18nEntries) {
          if (otherFile === file) continue;
          if (wordRe.test(otherCode)) {
            usedElsewhere = true;
            break;
          }
        }
      }
      if (usedElsewhere) continue;

      const selfMatches = code.match(new RegExp(`\\b${name}\\b`, 'g')) || [];
      if (selfMatches.length <= 1) {
        errors.push(`Orphaned export (unused in production): viewer/${file} -> ${name}`);
      }
    }
  }
  return errors;
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function collectDynamicI18nMatchers(allCode) {
  const matchers = [];
  // Match template literals like `layer.node.desc.${statusKey}` or `editor.guide.${toolMeta.id}.when`
  const tplRe = /`([a-z][a-zA-Z0-9_-]*\.[a-zA-Z0-9_.-]*\$\{[^`]+\}[a-zA-Z0-9_.-]*)`/g;
  let m;
  while ((m = tplRe.exec(allCode)) !== null) {
    const raw = m[1];
    const parts = raw.split(/\$\{[^}]+\}/g).map(escapeRegExp);
    matchers.push(new RegExp(`^${parts.join('.+')}$`));
  }
  return matchers;
}

function checkUnusedI18nKeys(contents, html) {
  const nonI18nCode = Object.entries(contents)
    .filter(([file]) => !file.startsWith('i18n-'))
    .map(([, code]) => code)
    .join('\n');
  const allCode = `${nonI18nCode}\n${html}`;
  const dynamicMatchers = collectDynamicI18nMatchers(allCode);
  const errors = [];

  for (const i18nFile of ['i18n-core-zh.js', 'i18n-editor-zh.js', 'i18n-recap-zh.js']) {
    const code = contents[i18nFile];
    if (!code) continue;
    const keyRe = /^\s*'([^']+)'\s*:/gm;
    let m;
    while ((m = keyRe.exec(code)) !== null) {
      const key = m[1];
      if (allCode.includes(`'${key}'`) || allCode.includes(`"${key}"`) || allCode.includes(`\`${key}\``)) {
        continue;
      }
      if (dynamicMatchers.some((re) => re.test(key))) {
        continue;
      }
      errors.push(`Unused i18n key in viewer/${i18nFile}: '${key}'`);
    }
  }
  return errors;
}

function main() {
  const { contents, html } = readViewerFiles();
  const errors = [
    ...checkOrphanedExports(contents, html),
    ...checkUnusedI18nKeys(contents, html),
  ];

  if (errors.length > 0) {
    console.error(`[dead-code:check] Found ${errors.length} production reachability issue(s):`);
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }
}

main();
