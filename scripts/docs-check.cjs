// Structural and link checks for the tracked Markdown documentation.
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const failures = [];
const check = (message, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  docs: ${message}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures.push(message);
};

const tracked = [
  'README.md',
  'README.en.md',
  'CHANGELOG.md',
  'CONTRIBUTING.md',
  'docs/USAGE.md',
  'docs/ARCHITECTURE.md',
  'docs/DEVELOPMENT.md',
  'docs/TESTING.md',
  'docs/RELEASING.md',
  'docs/changelog/legacy-1.16.md',
];

for (const file of tracked) check(`${file} exists`, fs.existsSync(path.join(root, file)));

function visibleHeadings(markdown) {
  let fenced = false;
  const headings = [];
  for (const line of markdown.split(/\r?\n/)) {
    if (/^```/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    const match = line.match(/^(#{1,6})\s+(.+)$/);
    if (match) headings.push({ level: match[1].length, text: match[2] });
  }
  return headings;
}

function localLinks(file) {
  const text = fs.readFileSync(path.join(root, file), 'utf8');
  return [...text.matchAll(/!?\[[^\]]*\]\(([^)]+)\)/g)]
    .map((match) => match[1].trim().replace(/^<|>$/g, ''))
    .filter((target) => !/^(?:https?:|mailto:|#)/i.test(target))
    .map((target) => target.split('#')[0])
    .filter(Boolean);
}

for (const file of tracked) {
  if (!fs.existsSync(path.join(root, file))) continue;
  const headings = visibleHeadings(fs.readFileSync(path.join(root, file), 'utf8'));
  check(`${file} has one top-level heading`, headings.filter((heading) => heading.level === 1).length === 1);
  const jump = headings.find((heading, index) => index > 0 && heading.level > headings[index - 1].level + 1);
  check(`${file} does not skip heading levels`, !jump, jump ? `#${jump.level} ${jump.text}` : 'clean');
  const missing = localLinks(file).filter((target) => !fs.existsSync(path.resolve(path.dirname(path.join(root, file)), target)));
  check(`${file} local links resolve`, missing.length === 0, missing.join(', ') || 'clean');
}

const english = visibleHeadings(fs.readFileSync(path.join(root, 'README.en.md'), 'utf8'))
  .filter((heading) => heading.level === 2);
const chinese = visibleHeadings(fs.readFileSync(path.join(root, 'README.md'), 'utf8'))
  .filter((heading) => heading.level === 2);
check('English and Chinese README structures match', english.length === chinese.length,
  `${english.length}/${chinese.length}`);

const changelog = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');
check('main changelog has one Unreleased section', (changelog.match(/^## Unreleased$/gm) || []).length === 1);
check('1.16 history moved out of the main changelog', !/^## 1\.16\./m.test(changelog));
const releaseHeadings = [...changelog.matchAll(/^## (Unreleased|(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?).*$/gm)];
for (let i = 0; i < releaseHeadings.length; i += 1) {
  const heading = releaseHeadings[i];
  const nextHeading = changelog.indexOf('\n## ', heading.index + heading[0].length);
  const section = changelog.slice(heading.index, nextHeading < 0 ? changelog.length : nextHeading);
  check(`${heading[1]} release notes are bilingual`,
    /^### 中文$/m.test(section) && /^### English$/m.test(section));
  if (heading[1] !== 'Unreleased') {
    check(`${heading[1]} release notes have no TODO`, !/TODO|这一版改了什么/.test(section));
  }
}

// Guardrail from AGENTS.md: QuickLook intercepts Esc and Enter at the host level,
// so never advertise them as in-plugin shortcuts in docs, HTML, or UI strings.
const viewerI18nFiles = fs.existsSync(path.join(root, 'viewer'))
  ? fs.readdirSync(path.join(root, 'viewer'))
    .filter((name) => /^i18n-[a-z0-9-]+-[a-z]{2}\.js$/i.test(name))
    .sort()
    .map((name) => `viewer/${name}`)
  : [];
const shortcutTargets = [
  'README.md',
  'README.en.md',
  'docs/USAGE.md',
  'viewer/index.html',
  'viewer/i18n.js',
  ...viewerI18nFiles,
];
const forbiddenShortcutPattern = /(?:\b(?:Esc|Enter)\b\s*(?:键|key|\/|\+|to\s|可|退出|关闭|取消|确认|保存|完成|exit|close|cancel|confirm|save)|<kbd>\s*(?:Esc|Enter)\s*<\/kbd>|`(?:Esc|Enter)`|[（(]\s*(?:Esc|Enter)\s*[）)])/i;
const allowedTroubleshootingWarning = /QuickLook|排障|Troubleshooting|保留|reserved|拦截|intercept/i;
const shortcutViolations = [];
for (const rel of shortcutTargets) {
  const full = path.join(root, rel);
  if (!fs.existsSync(full)) continue;
  const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
  lines.forEach((line, idx) => {
    if (forbiddenShortcutPattern.test(line) && !allowedTroubleshootingWarning.test(line)) {
      shortcutViolations.push(`${rel}:${idx + 1}`);
    }
  });
}
check(
  'docs and UI never advertise Esc/Enter as in-plugin shortcuts',
  shortcutViolations.length === 0,
  shortcutViolations.join(', ') || 'clean',
);

const workspaceMapCatalogCandidates = [
  path.resolve(root, '..', 'trail-viewer-cloud', 'meta', 'notes', 'map-sources-reference.md'),
  path.resolve(root, '..', 'notes', 'map-sources-reference.md'),
];
if (fs.existsSync(path.resolve(root, '..', 'AGENTS.md'))) {
  check(
    'workspace map-sources-reference.md exists',
    workspaceMapCatalogCandidates.some((p) => fs.existsSync(p)),
  );
}

const propsPath = path.join(root, 'Directory.Build.props');
const siteAppPath = path.join(root, 'site', 'app.js');
const siteHtmlPath = path.join(root, 'site', 'index.html');
if (fs.existsSync(propsPath) && fs.existsSync(siteAppPath) && fs.existsSync(siteHtmlPath)) {
  const propsText = fs.readFileSync(propsPath, 'utf8');
  const versionMatch = propsText.match(/<TrailViewerVersionPrefix>([^<]+)<\/TrailViewerVersionPrefix>/);
  const expectedTag = versionMatch ? `v${versionMatch[1].trim()}` : '';
  const siteAppText = fs.readFileSync(siteAppPath, 'utf8');
  const siteHtmlText = fs.readFileSync(siteHtmlPath, 'utf8');
  const navMatches = [...siteAppText.matchAll(/navFormats:\s*'([^']+)'/g)].map((m) => m[1]);
  const appSynced = Boolean(expectedTag) && navMatches.length >= 2
    && navMatches.every((label) => label.includes(expectedTag));
  check('site/app.js version matches Directory.Build.props', appSynced, expectedTag || 'missing');
  const htmlVersions = [...siteHtmlText.matchAll(/\bv\d+\.\d+\.\d+\b/g)].map((m) => m[0]);
  const htmlSynced = Boolean(expectedTag) && htmlVersions.length > 0
    && htmlVersions.every((tag) => tag === expectedTag);
  check('site/index.html version matches Directory.Build.props', htmlSynced, expectedTag || 'missing');
}

console.log(failures.length === 0 ? '\nall documentation checks passed' : `\n${failures.length} documentation check(s) failed`);
process.exitCode = failures.length === 0 ? 0 : 1;
