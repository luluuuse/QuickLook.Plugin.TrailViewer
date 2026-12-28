// Automated guardrail for TrailViewer theme consistency:
// 1. Verifies 5-way theme registry sync (theme.js, ViewerPreferences.cs, i18n.js, tokens.css, toolbox.css).
// 2. Verifies every theme defines all required core semantic tokens.
// 3. Verifies WCAG AA (>= 4.5:1) contrast for text, muted, accent-text, icon-active, success,
//    profile HR readout, primary button default/hover (web + WPF host dialogs).
// 4. Guards against undefined CSS custom property references var(--*).
// 5. Guards against negative :not([data-theme=...]) ornament selectors outside allowlisted structural rules.
// 6. Guards against component text using color: var(--accent) or unguarded var(--accent) fill + white text.
// 7. Guards against theme button background overrides that lack a matching :hover rule.
// 8. Verifies all literal UI icon calls in viewer/*.js reference registered names and standard sizes (12/14/16),
//    and forbids ad-hoc inline UI icon <svg> markup outside viewer/icons.js.
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const failures = [];

function check(condition, label, detail = '') {
  if (condition) {
    console.log(`PASS  theme: ${label}${detail ? `  (${detail})` : ''}`);
  } else {
    failures.push(`${label}${detail ? ` (${detail})` : ''}`);
    console.error(`FAIL  theme: ${label}${detail ? `  (${detail})` : ''}`);
  }
}

function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

function parseHexOrRgba(raw, fallbackBg = [24, 24, 24]) {
  const value = (raw || '').trim();
  const hex = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    const h = hex[1];
    if (h.length === 3) {
      return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16)];
    }
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const rgba = value.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i);
  if (rgba) {
    const r = Number(rgba[1]);
    const g = Number(rgba[2]);
    const b = Number(rgba[3]);
    const a = rgba[4] !== undefined ? Number(rgba[4]) : 1;
    return [
      Math.round(r * a + fallbackBg[0] * (1 - a)),
      Math.round(g * a + fallbackBg[1] * (1 - a)),
      Math.round(b * a + fallbackBg[2] * (1 - a)),
    ];
  }
  return null;
}

function luminance([r, g, b]) {
  const toLinear = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function contrastRatio(fg, bg) {
  const l1 = luminance(fg);
  const l2 = luminance(bg);
  const [hi, lo] = l1 >= l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}

function extractCssBlock(css, headerRegex) {
  const match = headerRegex.exec(css);
  if (!match) return null;
  let depth = 0;
  let start = -1;
  for (let i = match.index; i < css.length; i += 1) {
    if (css[i] === '{') {
      if (depth === 0) start = i + 1;
      depth += 1;
    } else if (css[i] === '}') {
      depth -= 1;
      if (depth === 0 && start >= 0) return css.slice(start, i);
    }
  }
  return null;
}

function parseTokens(block) {
  const map = new Map();
  if (!block) return map;
  const re = /(--[a-z0-9-]+)\s*:\s*([^;]+);/gi;
  let m;
  while ((m = re.exec(block)) !== null) {
    map.set(m[1], m[2].trim());
  }
  return map;
}

// 1. Registry sync
const themeJs = read('viewer/theme.js');
const themeJsMatch = themeJs.match(/THEMES\s*=\s*Object\.freeze\(\[([^\]]+)\]\)/);
const jsThemes = themeJsMatch
  ? [...themeJsMatch[1].matchAll(/['"]([a-z0-9_-]+)['"]/gi)].map((m) => m[1])
  : [];

const prefsCs = read('src/ViewerPreferences.cs');
const prefsMatch = prefsCs.match(/\["theme"\]\s*=\s*new\[\]\s*\{([^}]+)\}/);
const csThemes = prefsMatch
  ? [...prefsMatch[1].matchAll(/"([a-z0-9_-]+)"/gi)].map((m) => m[1])
  : [];

check(jsThemes.length >= 3, 'viewer/theme.js defines THEMES', jsThemes.join(', '));
check(
  JSON.stringify([...jsThemes].sort()) === JSON.stringify([...csThemes].sort()),
  'ViewerPreferences.cs theme allowlist matches viewer/theme.js',
  `js=[${jsThemes.join(',')}] cs=[${csThemes.join(',')}]`,
);

const i18nJs = `${read('viewer/i18n-core-en.js')}\n${read('viewer/i18n-core-zh.js')}`;
const tokensCss = read('viewer/css/tokens.css');
const toolboxCss = read('viewer/css/toolbox.css');

const REQUIRED_TOKENS = [
  '--bg', '--panel', '--panel-solid', '--hud-shadow', '--track-casing',
  '--text', '--text-bright', '--muted', '--accent', '--accent-hover', '--accent-text',
  '--tool-panel-background', '--surface-card', '--surface-control', '--surface-input', '--surface-hover',
  '--border-hairline', '--border-subtle', '--border-control', '--border-strong',
  '--panel-radius', '--control-radius', '--toolbar-radius',
  '--icon-color', '--icon-active', '--icon-active-background', '--icon-active-line',
  '--btn-primary-bg', '--btn-primary-hover', '--btn-primary-text',
  '--scrollbar-thumb', '--scrollbar-thumb-hover',
];

const swissBlock = extractCssBlock(tokensCss, /:root,\s*:root\[data-theme="swiss"\]\s*\{/);
const swissTokens = parseTokens(swissBlock);

for (const id of jsThemes) {
  const keyMatches = [...i18nJs.matchAll(new RegExp(`'theme\\.${id}'\\s*:`, 'g'))];
  const hintMatches = [...i18nJs.matchAll(new RegExp(`'theme\\.${id}Hint'\\s*:`, 'g'))];
  check(keyMatches.length >= 2, `i18n.js has EN+ZH label for theme "${id}"`, `found ${keyMatches.length}`);
  check(hintMatches.length >= 2, `i18n.js has EN+ZH hint for theme "${id}"`, `found ${hintMatches.length}`);

  const swatchPresent = new RegExp(`\\.toolbox-theme-option\\[data-theme-option="${id}"\\]`).test(toolboxCss);
  check(swatchPresent, `toolbox.css defines miniature swatch for theme "${id}"`);

  const block = id === 'swiss'
    ? swissBlock
    : extractCssBlock(tokensCss, new RegExp(`:root\\[data-theme="${id}"\\]\\s*\\{`));
  check(Boolean(block), `tokens.css defines :root[data-theme="${id}"]`);

  const merged = new Map(swissTokens);
  for (const [k, v] of parseTokens(block)) merged.set(k, v);
  const missing = REQUIRED_TOKENS.filter((token) => !merged.has(token));
  check(missing.length === 0, `theme "${id}" defines all required semantic tokens`, missing.join(', ') || 'complete');

  // WCAG AA contrast audit on solid panel, semantic states & primary CTA
  const pageBg = parseHexOrRgba(merged.get('--bg')) || [24, 24, 24];
  const panelBg = parseHexOrRgba(merged.get('--panel-solid'), pageBg);
  const textFg = parseHexOrRgba(merged.get('--text'), panelBg || [24, 24, 24]);
  const mutedFg = parseHexOrRgba(merged.get('--muted'), panelBg || [24, 24, 24]);
  const btnBg = parseHexOrRgba(merged.get('--btn-primary-bg'), panelBg || [24, 24, 24]);
  const btnHoverBg = parseHexOrRgba(merged.get('--btn-primary-hover'), panelBg || [24, 24, 24]);
  const btnFg = parseHexOrRgba(merged.get('--btn-primary-text'), btnBg || [0, 102, 214]);
  const iconActiveFg = parseHexOrRgba(merged.get('--icon-active'), panelBg || [24, 24, 24]);
  const successTintBg = parseHexOrRgba(merged.get('--success-tint'), panelBg || [24, 24, 24]);
  const successFg = parseHexOrRgba(merged.get('--success-text'), successTintBg || panelBg || [24, 24, 24]);
  const readoutBg = parseHexOrRgba(merged.get('--profile-readout-bg'), pageBg);
  const hrFg = parseHexOrRgba(merged.get('--profile-hr-text'), readoutBg || pageBg);

  if (panelBg && textFg) {
    const ratio = contrastRatio(textFg, panelBg);
    check(ratio >= 4.5, `theme "${id}" text contrast >= 4.5:1`, `${ratio.toFixed(2)}:1`);
  }
  if (panelBg && mutedFg) {
    const ratio = contrastRatio(mutedFg, panelBg);
    check(ratio >= 4.5, `theme "${id}" muted text contrast >= 4.5:1`, `${ratio.toFixed(2)}:1`);
  }
  if (btnBg && btnFg) {
    const ratio = contrastRatio(btnFg, btnBg);
    check(ratio >= 4.5, `theme "${id}" primary button contrast >= 4.5:1`, `${ratio.toFixed(2)}:1`);
  }
  if (btnHoverBg && btnFg) {
    const ratio = contrastRatio(btnFg, btnHoverBg);
    check(ratio >= 4.5, `theme "${id}" primary button hover contrast >= 4.5:1`, `${ratio.toFixed(2)}:1`);
  }
  if (panelBg && iconActiveFg) {
    const ratio = contrastRatio(iconActiveFg, panelBg);
    check(ratio >= 4.5, `theme "${id}" icon-active contrast >= 4.5:1`, `${ratio.toFixed(2)}:1`);
  }
  if (successTintBg && successFg) {
    const ratio = contrastRatio(successFg, successTintBg);
    check(ratio >= 4.5, `theme "${id}" success-text on success-tint >= 4.5:1`, `${ratio.toFixed(2)}:1`);
  }
  if (readoutBg && hrFg) {
    const ratio = contrastRatio(hrFg, readoutBg);
    check(ratio >= 4.5, `theme "${id}" profile-hr-text on readout-bg >= 4.5:1`, `${ratio.toFixed(2)}:1`);
  }
  const accentTextFg = parseHexOrRgba(merged.get('--accent-text'), panelBg || [24, 24, 24]);
  if (panelBg && accentTextFg) {
    const ratio = contrastRatio(accentTextFg, panelBg);
    check(ratio >= 4.5, `theme "${id}" accent-text contrast >= 4.5:1`, `${ratio.toFixed(2)}:1`);
  }
  if (id !== 'ios') {
    const accentBg = parseHexOrRgba(merged.get('--accent'), panelBg || [24, 24, 24]);
    const accentHoverBg = parseHexOrRgba(merged.get('--accent-hover'), panelBg || [24, 24, 24]);
    if (accentBg) {
      const ratio = contrastRatio([255, 255, 255], accentBg);
      check(ratio >= 4.5, `theme "${id}" solid accent fill contrast >= 4.5:1`, `${ratio.toFixed(2)}:1`);
    }
    if (accentHoverBg) {
      const ratio = contrastRatio([255, 255, 255], accentHoverBg);
      check(ratio >= 4.5, `theme "${id}" solid accent hover contrast >= 4.5:1`, `${ratio.toFixed(2)}:1`);
    }
  }
}

// Check adaptive light-tone block for ios
const iosDarkTokens = new Map(swissTokens);
for (const [k, v] of parseTokens(extractCssBlock(tokensCss, /:root\[data-theme="ios"\]\s*\{/))) {
  iosDarkTokens.set(k, v);
}
const iosLightBlock = extractCssBlock(tokensCss, /:root\[data-theme="ios"\]\[data-map-tone="light"\]\s*\{/);
if (iosLightBlock) {
  const iosLightTokens = new Map(iosDarkTokens);
  for (const [k, v] of parseTokens(iosLightBlock)) iosLightTokens.set(k, v);
  const pageBg = parseHexOrRgba(iosLightTokens.get('--bg')) || [238, 242, 246];
  const panelBg = parseHexOrRgba(iosLightTokens.get('--panel-solid'), pageBg);
  const textFg = parseHexOrRgba(iosLightTokens.get('--text'), panelBg);
  const mutedFg = parseHexOrRgba(iosLightTokens.get('--muted'), panelBg);
  const accentTextFg = parseHexOrRgba(iosLightTokens.get('--accent-text'), panelBg);
  const btnBg = parseHexOrRgba(iosLightTokens.get('--btn-primary-bg'), panelBg);
  const btnHoverBg = parseHexOrRgba(iosLightTokens.get('--btn-primary-hover'), panelBg);
  const btnFg = parseHexOrRgba(iosLightTokens.get('--btn-primary-text'), btnBg);
  const iconActiveFg = parseHexOrRgba(iosLightTokens.get('--icon-active'), panelBg);
  const successTintBg = parseHexOrRgba(iosLightTokens.get('--success-tint'), panelBg);
  const successFg = parseHexOrRgba(iosLightTokens.get('--success-text'), successTintBg || panelBg);
  const readoutBg = parseHexOrRgba(iosLightTokens.get('--profile-readout-bg'), pageBg);
  const hrFg = parseHexOrRgba(iosLightTokens.get('--profile-hr-text'), readoutBg || pageBg);
  const checkIosLight = (fg, bg, label) => {
    if (!fg || !bg) {
      check(false, `theme "ios" (light map) ${label} token parsed`);
      return;
    }
    const ratio = contrastRatio(fg, bg);
    check(ratio >= 4.5, `theme "ios" (light map) ${label} >= 4.5:1`, `${ratio.toFixed(2)}:1`);
  };
  checkIosLight(textFg, panelBg, 'text contrast');
  checkIosLight(mutedFg, panelBg, 'muted text contrast');
  checkIosLight(accentTextFg, panelBg, 'accent-text contrast');
  checkIosLight(btnFg, btnBg, 'primary button contrast');
  checkIosLight(btnFg, btnHoverBg, 'primary button hover contrast');
  checkIosLight(iconActiveFg, panelBg, 'icon-active contrast');
  checkIosLight(successFg, successTintBg, 'success-text on success-tint');
  checkIosLight(hrFg, readoutBg, 'profile-hr-text on readout-bg');

  // Verify ViewerPreferences.cs ResolveBackgroundRgb matches tokens.css --bg for all themes
  const bgMethodMatch = prefsCs.match(/ResolveBackgroundRgb[\s\S]*?\n {4}\}/);
  const bgMethodBody = bgMethodMatch ? bgMethodMatch[0] : '';
  const parseHostRgb = (pattern) => {
    const m = bgMethodBody.match(pattern);
    return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : null;
  };
  const hostBgChecks = [
    ['swiss', parseHexOrRgba(swissTokens.get('--bg')), parseHostRgb(/"swiss"\s*=>\s*new ThemeRgb\(0x([0-9a-f]{2}),\s*0x([0-9a-f]{2}),\s*0x([0-9a-f]{2})\)/i)],
    ['slate', parseHexOrRgba(parseTokens(extractCssBlock(tokensCss, /:root\[data-theme="slate"\]\s*\{/)).get('--bg')), parseHostRgb(/"slate"\s*=>\s*new ThemeRgb\(0x([0-9a-f]{2}),\s*0x([0-9a-f]{2}),\s*0x([0-9a-f]{2})\)/i)],
    ['forest', parseHexOrRgba(parseTokens(extractCssBlock(tokensCss, /:root\[data-theme="forest"\]\s*\{/)).get('--bg')), parseHostRgb(/"forest"\s*=>\s*new ThemeRgb\(0x([0-9a-f]{2}),\s*0x([0-9a-f]{2}),\s*0x([0-9a-f]{2})\)/i)],
    ['nordic', parseHexOrRgba(parseTokens(extractCssBlock(tokensCss, /:root\[data-theme="nordic"\]\s*\{/)).get('--bg')), parseHostRgb(/"nordic"\s*=>\s*new ThemeRgb\(0x([0-9a-f]{2}),\s*0x([0-9a-f]{2}),\s*0x([0-9a-f]{2})\)/i)],
    ['desert', parseHexOrRgba(parseTokens(extractCssBlock(tokensCss, /:root\[data-theme="desert"\]\s*\{/)).get('--bg')), parseHostRgb(/"desert"\s*=>\s*new ThemeRgb\(0x([0-9a-f]{2}),\s*0x([0-9a-f]{2}),\s*0x([0-9a-f]{2})\)/i)],
    ['classic', parseHexOrRgba(parseTokens(extractCssBlock(tokensCss, /:root\[data-theme="classic"\]\s*\{/)).get('--bg')), parseHostRgb(/_\s*=>\s*new ThemeRgb\(0x([0-9a-f]{2}),\s*0x([0-9a-f]{2}),\s*0x([0-9a-f]{2})\)/i)],
    ['ios-light', parseHexOrRgba(iosLightTokens.get('--bg')), parseHostRgb(/\?\s*new ThemeRgb\(0x([0-9a-f]{2}),\s*0x([0-9a-f]{2}),\s*0x([0-9a-f]{2})\)/i)],
    ['ios-dark', parseHexOrRgba(iosDarkTokens.get('--bg')), parseHostRgb(/:\s*new ThemeRgb\(0x([0-9a-f]{2}),\s*0x([0-9a-f]{2}),\s*0x([0-9a-f]{2})\)/i)],
  ];
  for (const [name, cssRgb, hostRgb] of hostBgChecks) {
    const synced = Boolean(cssRgb && hostRgb) && cssRgb.every((v, idx) => v === hostRgb[idx]);
    check(synced, `ViewerPreferences.cs background matches tokens.css --bg for "${name}"`, synced ? cssRgb.join(',') : `css=${cssRgb} host=${hostRgb}`);
  }
}

// Check WPF host dialog palettes (TrackPickerStyles.cs) primary CTA default & hover contrast
const wpfStyles = read('src/TrackPickerStyles.cs');
for (const paletteName of [
  'DarkPalette', 'SlatePalette', 'ForestPalette', 'DesertPalette',
  'IosDarkPalette', 'IosLightPalette', 'LightPalette', 'SwissPalette',
]) {
  const paletteMatch = wpfStyles.match(new RegExp(`DialogPalette\\s+${paletteName}\\s*=\\s*new\\(([\\s\\S]*?)\\);`));
  if (!paletteMatch) {
    check(false, `WPF ${paletteName} exists in TrackPickerStyles.cs`);
    continue;
  }
  const parseWpfRgb = (field) => {
    const m = paletteMatch[1].match(new RegExp(`${field}\\s*:\\s*Freeze\\(Color\\.FromRgb\\(\\s*0x([0-9a-f]{2})\\s*,\\s*0x([0-9a-f]{2})\\s*,\\s*0x([0-9a-f]{2})\\s*\\)\\)`, 'i'));
    return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : null;
  };
  const bg = parseWpfRgb('primaryBg');
  const hover = parseWpfRgb('primaryHover');
  const fg = parseWpfRgb('primaryText');
  if (bg && fg) {
    const ratio = contrastRatio(fg, bg);
    check(ratio >= 4.5, `WPF ${paletteName} primary button contrast >= 4.5:1`, `${ratio.toFixed(2)}:1`);
  }
  if (hover && fg) {
    const ratio = contrastRatio(fg, hover);
    check(ratio >= 4.5, `WPF ${paletteName} primary button hover contrast >= 4.5:1`, `${ratio.toFixed(2)}:1`);
  }
}

// 4. No negative :not([data-theme=...]) ornament selectors outside allowlisted #info .stats dividers
const cssDir = path.join(root, 'viewer', 'css');
const badNegatives = [];
for (const file of fs.readdirSync(cssDir).filter((f) => f.endsWith('.css'))) {
  const content = fs.readFileSync(path.join(cssDir, file), 'utf8');
  const lines = content.split(/\r?\n/);
  lines.forEach((line, index) => {
    if (!line.includes(':not([data-theme=')) return;
    if (file === 'panels.css' && line.includes('#info .stats')) return;
    badNegatives.push(`${file}:${index + 1}: ${line.trim()}`);
  });
}
check(badNegatives.length === 0, 'no negative :not([data-theme=...]) ornament selectors in CSS', badNegatives.join('; ') || 'clean');

// 5. Swatch size lock: no theme-specific width/height override on .toolbox-theme-option
const swatchOverrides = [...toolboxCss.matchAll(/\.toolbox-theme-option\[data-theme-option="[^"]+"\]\s*\{([^}]+)\}/g)]
  .filter((m) => /\b(width|height)\s*:/i.test(m[1]));
check(swatchOverrides.length === 0, 'all theme miniature swatches share locked dimensions');

// 6. Theme button background overrides must have matching :hover rules in the same stylesheet
const missingHover = [];
for (const file of fs.readdirSync(cssDir).filter((f) => f.endsWith('.css'))) {
  const css = fs.readFileSync(path.join(cssDir, file), 'utf8');
  const blocks = [...css.matchAll(/([^{}]*\[data-theme="([^"]+)"\][^{}]*)\{([^}]+)\}/g)];
  const themesWithButtonBg = new Set();
  const themesWithButtonHover = new Set();
  for (const [, rawSel, themeId, body] of blocks) {
    const sel = rawSel.replace(/\/\*[\s\S]*?\*\//g, '').trim();
    if (!/button|\.btn|\.option|\.chip|\.compose|\.insight-filter|\.waypoint-correct-option|\.go\b/i.test(sel)) continue;
    if (/::before|::after|\.toolbox-action-icon/.test(sel)) continue;
    if (/:hover\b/.test(sel)) {
      themesWithButtonHover.add(themeId);
    } else if (/background(?:-color)?\s*:/i.test(body) && !/:disabled\b/.test(sel)) {
      themesWithButtonBg.add(themeId);
    }
  }
  for (const themeId of themesWithButtonBg) {
    if (!themesWithButtonHover.has(themeId)) {
      missingHover.push(`${file} (${themeId})`);
    }
  }
}
check(
  missingHover.length === 0,
  'theme button background overrides have matching :hover rules',
  missingHover.join(', ') || 'clean',
);

// 7. No undefined CSS custom property references var(--*)
const viewerDir = path.join(root, 'viewer');
const cssFiles = fs.readdirSync(cssDir).filter((f) => f.endsWith('.css'));
const viewerJsFiles = fs.readdirSync(viewerDir).filter((f) => f.endsWith('.js'));
const definedCssVars = new Set();
for (const file of cssFiles) {
  const clean = fs.readFileSync(path.join(cssDir, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of clean.matchAll(/(?:^|[;\s{])(--[a-z0-9-]+)\s*:/gi)) {
    definedCssVars.add(m[1]);
  }
  for (const m of clean.matchAll(/@property\s+(--[a-z0-9-]+)/gi)) {
    definedCssVars.add(m[1]);
  }
}
for (const file of viewerJsFiles) {
  const js = fs.readFileSync(path.join(viewerDir, file), 'utf8');
  for (const m of js.matchAll(/(?:setProperty|setVariable)\(\s*['"](--[a-z0-9-]+)['"]/gi)) {
    definedCssVars.add(m[1]);
  }
  for (const m of js.matchAll(/style\s*=\s*["'`][^"'`]*?(--[a-z0-9-]+)\s*:/gi)) {
    definedCssVars.add(m[1]);
  }
}
const designTokenPrefixRe = /^--(?:radius|surface|border|text|accent|btn|icon|panel|control|toolbar|space|motion|z|success|danger|status|profile|editor|wpt|overlay|glass|shadow|lg|font|heart|highlight|brush|coord|toast|snap|kbd|scrollbar|insight|weather|sun|tool|layer|swiss|track|no-map)-/i;
const undefinedVars = [];
for (const file of cssFiles) {
  const content = fs.readFileSync(path.join(cssDir, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\r\n]/g, ' '));
  const lines = content.split(/\r?\n/);
  lines.forEach((line, index) => {
    for (const m of line.matchAll(/var\(\s*(--[a-z0-9-]+)\s*(,)?/gi)) {
      const varName = m[1];
      const hasFallback = Boolean(m[2]);
      if (!definedCssVars.has(varName) && (!hasFallback || designTokenPrefixRe.test(varName))) {
        undefinedVars.push(`${file}:${index + 1} (${varName})`);
      }
    }
  });
}
check(
  undefinedVars.length === 0,
  'all CSS var(--*) references resolve to defined tokens',
  undefinedVars.join(', ') || 'clean',
);

// 8. Guard against component text using color: var(--accent) and var(--accent)/var(--accent-hover) fill + white text
const badAccentText = [];
const badAccentWhiteFill = [];
for (const file of cssFiles.filter((f) => f !== 'tokens.css')) {
  const raw = fs.readFileSync(path.join(cssDir, file), 'utf8');
  const clean = raw.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\r\n]/g, ' '));
  const lines = clean.split(/\r?\n/);
  lines.forEach((line, index) => {
    if (/(?:^|[;\s{])color\s*:\s*var\(\s*--accent\s*\)/i.test(line)) {
      badAccentText.push(`${file}:${index + 1}`);
    }
  });
  for (const m of clean.matchAll(/([^{}]+)\{([^{}]+)\}/g)) {
    const sel = m[1].trim();
    const body = m[2];
    if (/\[data-theme=/i.test(sel)) continue;
    const hasAccentBg = /background(?:-color)?\s*:\s*var\(\s*--accent(?:-hover)?\s*\)/i.test(body);
    const hasWhiteFg = /(?:^|[;\s])color\s*:\s*(?:#fff(?:fff)?|white)\b/i.test(body);
    if (hasAccentBg && hasWhiteFg) {
      const lineNo = clean.slice(0, m.index).split(/\r?\n/).length;
      badAccentWhiteFill.push(`${file}:${lineNo} (${sel.replace(/\s+/g, ' ').slice(0, 60)})`);
    }
  }
}
check(
  badAccentText.length === 0,
  'component CSS uses var(--accent-text) instead of color: var(--accent)',
  badAccentText.join(', ') || 'clean',
);
check(
  badAccentWhiteFill.length === 0,
  'component CSS avoids unguarded background: var(--accent) with white text (use --btn-primary-*)',
  badAccentWhiteFill.join(', ') || 'clean',
);

// 9. Verify all literal UI icon calls reference registered icon names in viewer/icons.js
const iconsJs = read('viewer/icons.js');
const uiIconsMatch = iconsJs.match(/const\s+UI_ICONS\s*=\s*Object\.freeze\(\{([\s\S]*?)\n\}\);/);
const registeredIcons = new Set();
if (uiIconsMatch) {
  for (const m of uiIconsMatch[1].matchAll(/^\s*(?:'([a-z0-9-]+)'|([a-z0-9-]+))\s*:/gm)) {
    registeredIcons.add(m[1] || m[2]);
  }
}
check(registeredIcons.size > 0, 'viewer/icons.js UI_ICONS registry parsed', `${registeredIcons.size} icons`);
const unknownIconCalls = [];
for (const file of viewerJsFiles.filter((f) => f !== 'icons.js')) {
  const content = fs.readFileSync(path.join(viewerDir, file), 'utf8');
  for (const m of content.matchAll(/\b(?:iconElement|iconMarkup)\(\s*['"]([a-z0-9-]+)['"]/g)) {
    if (!registeredIcons.has(m[1])) {
      const lineNo = content.slice(0, m.index).split(/\r?\n/).length;
      unknownIconCalls.push(`${file}:${lineNo} (${m[1]})`);
    }
  }
  for (const m of content.matchAll(/\bsetIcon\(\s*[^,]+,\s*['"]([a-z0-9-]+)['"]/g)) {
    if (!registeredIcons.has(m[1])) {
      const lineNo = content.slice(0, m.index).split(/\r?\n/).length;
      unknownIconCalls.push(`${file}:${lineNo} (${m[1]})`);
    }
  }
}
check(
  unknownIconCalls.length === 0,
  'all literal iconElement/iconMarkup/setIcon calls exist in viewer/icons.js',
  unknownIconCalls.join(', ') || 'clean',
);

const allowedIconSizes = new Set([12, 14, 16]);
const badIconSizes = [];
const adHocInlineSvgs = [];
const inlineSvgAllowedFiles = new Set(['icons.js', 'export.js', 'playback-marker.js']);
for (const file of viewerJsFiles) {
  const content = fs.readFileSync(path.join(viewerDir, file), 'utf8');
  if (file !== 'icons.js') {
    for (const m of content.matchAll(/\b(?:iconElement|iconMarkup|setIcon)\([\s\S]*?\bsize\s*:\s*(\d+)/g)) {
      if (m[0].includes(');')) continue;
      const size = Number(m[1]);
      if (!allowedIconSizes.has(size)) {
        const lineNo = content.slice(0, m.index).split(/\r?\n/).length;
        badIconSizes.push(`${file}:${lineNo} (${size}px)`);
      }
    }
  }
  const lines = content.split(/\r?\n/);
  lines.forEach((line, index) => {
    if (!inlineSvgAllowedFiles.has(file) && /<svg\b/i.test(line)) {
      if (!/class="compass-dial"|class="ttp-route"/.test(line)) {
        adHocInlineSvgs.push(`${file}:${index + 1}`);
      }
    }
  });
}
check(
  badIconSizes.length === 0,
  'UI icon calls use standard even size tiers (12, 14, 16)',
  badIconSizes.join(', ') || 'clean',
);
check(
  adHocInlineSvgs.length === 0,
  'no ad-hoc inline UI icon <svg> markup outside viewer/icons.js',
  adHocInlineSvgs.join(', ') || 'clean',
);

console.log('');
if (failures.length > 0) {
  console.error(`${failures.length} theme check(s) failed`);
  process.exit(1);
}
console.log('all theme consistency checks passed');
