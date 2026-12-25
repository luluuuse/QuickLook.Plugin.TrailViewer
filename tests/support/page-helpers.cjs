// Shared deterministic E2E helpers: error/CSP collectors, offline tile/API mocks, synthetic GPX, and WCAG contrast math.

const SATELLITE_TILE_SVG = [
  '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">',
  '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">',
  '<stop offset="0%" stop-color="#17241d"/><stop offset="55%" stop-color="#1e3128"/><stop offset="100%" stop-color="#142029"/>',
  '</linearGradient></defs>',
  '<rect width="256" height="256" fill="url(#g)"/>',
  '<path d="M0 180 Q64 130 128 164 T256 140 L256 256 L0 256 Z" fill="#1b2c22" opacity="0.85"/>',
  '<path d="M0 72 Q96 42 168 88 T256 64" fill="none" stroke="#2f4a3c" stroke-width="2" opacity="0.55"/>',
  '<path d="M24 220 Q112 178 196 208 T256 196" fill="none" stroke="#28413a" stroke-width="1.5" opacity="0.5"/>',
  '</svg>',
].join('');

const ROAD_TILE_SVG = [
  '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">',
  '<rect width="256" height="256" fill="#eef1e6"/>',
  '<path d="M0 44 L256 44 M0 128 L256 128 M0 212 L256 212" stroke="#dce2cf" stroke-width="2"/>',
  '<path d="M64 0 L64 256 M192 0 L192 256" stroke="#dce2cf" stroke-width="2"/>',
  '<path d="M0 190 Q96 148 164 156 T256 112" fill="none" stroke="#f7d58b" stroke-width="4"/>',
  '<path d="M36 0 Q72 110 112 256" fill="none" stroke="#ffffff" stroke-width="3"/>',
  '</svg>',
].join('');

const TERRAIN_TILE_SVG = [
  '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">',
  '<rect width="256" height="256" fill="#e8eedb"/>',
  '<path d="M-10 60 Q70 25 140 65 T266 55" fill="none" stroke="#b9c6a3" stroke-width="1.5"/>',
  '<path d="M-10 115 Q80 80 155 122 T266 105" fill="none" stroke="#b9c6a3" stroke-width="1.5"/>',
  '<path d="M-10 175 Q95 142 170 184 T266 168" fill="none" stroke="#b9c6a3" stroke-width="1.5"/>',
  '<path d="M-10 228 Q72 204 150 232 T266 216" fill="none" stroke="#b9c6a3" stroke-width="1.5"/>',
  '</svg>',
].join('');

// Minimal valid 1x1 transparent PNG for DEM / unknown image fallback without console errors.
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

/**
 * Attach pageerror, CSP violation (securitypolicyviolation + console), and error collectors.
 * Must be called BEFORE first navigation so addInitScript installs on every document load.
 */
async function attachErrorWatchers(page) {
  const pageErrors = [];
  const consoleCspErrors = [];
  page.on('pageerror', (err) => {
    pageErrors.push(err?.message || String(err));
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text() || '';
      if (/content security policy|refused to/i.test(text)) {
        consoleCspErrors.push(text);
      }
    }
  });
  await page.addInitScript(() => {
    if (Array.isArray(window.__cspViolations)) return;
    window.__cspViolations = [];
    document.addEventListener('securitypolicyviolation', (ev) => {
      window.__cspViolations.push({
        directive: ev.violatedDirective,
        effectiveDirective: ev.effectiveDirective,
        blockedURI: ev.blockedURI,
        sourceFile: ev.sourceFile,
        lineNumber: ev.lineNumber,
      });
    });
  });
  return {
    async collect() {
      let domCsp = [];
      try {
        domCsp = await page.evaluate(() => (Array.isArray(window.__cspViolations) ? window.__cspViolations : []));
      } catch {
        domCsp = [];
      }
      return {
        pageErrors: [...pageErrors],
        cspViolations: [...domCsp, ...consoleCspErrors],
      };
    },
  };
}

/**
 * Fulfill external tile, DEM, and cloud requests locally so tests run 100% offline, fast, and deterministic.
 */
async function mockExternalRequests(page) {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/i, async (route) => {
    const url = route.request().url();
    if (/routes\.wtod\.tech/i.test(url)) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json; charset=utf-8',
        headers: { 'Access-Control-Allow-Origin': '*' },
        body: JSON.stringify({ ok: true, matches: [] }),
      });
      return;
    }
    if (/elevation-tiles|terrarium|dem/i.test(url)) {
      await route.fulfill({
        status: 200,
        contentType: 'image/png',
        headers: { 'Access-Control-Allow-Origin': '*' },
        body: TINY_PNG,
      });
      return;
    }
    if (/arcgisonline|world_imagery|eox\.at|s2cloudless|clarity\.maptiles/i.test(url)) {
      await route.fulfill({
        status: 200,
        contentType: 'image/svg+xml; charset=utf-8',
        headers: { 'Access-Control-Allow-Origin': '*' },
        body: SATELLITE_TILE_SVG,
      });
      return;
    }
    if (/opentopo|cyclosm|openhiking|topo/i.test(url)) {
      await route.fulfill({
        status: 200,
        contentType: 'image/svg+xml; charset=utf-8',
        headers: { 'Access-Control-Allow-Origin': '*' },
        body: TERRAIN_TILE_SVG,
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'image/svg+xml; charset=utf-8',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: ROAD_TILE_SVG,
    });
  });
}

function escapeXml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/**
 * Build a realistic synthetic hiking GPX track with smooth elevation, realistic hiking pace (~4 km/h),
 * and optional heart rate so Recap Studio accepts it as a genuine hiking track.
 */
function buildSyntheticGpx({
  name,
  startIso,
  lat,
  lon,
  points = 90,
  spanLat = 0.045,
  spanLon = 0.055,
  baseEle = 1400,
  climbEle = 650,
  durationSec = 10800,
  hrBase = 132,
  shape = 'loop',
}) {
  const startMs = Date.parse(startIso);
  const rows = [];
  for (let i = 0; i < points; i += 1) {
    const f = i / Math.max(1, points - 1);
    let pLat;
    let pLon;
    if (shape === 'loop') {
      const a = f * Math.PI * 2;
      pLat = lat + Math.sin(a) * (spanLat * 0.5) + Math.sin(a * 2) * (spanLat * 0.08);
      pLon = lon + (1 - Math.cos(a)) * (spanLon * 0.5);
    } else if (shape === 'ridge') {
      pLat = lat + f * spanLat + Math.sin(f * Math.PI * 3) * (spanLat * 0.14);
      pLon = lon + f * spanLon + Math.cos(f * Math.PI * 2) * (spanLon * 0.12);
    } else {
      const out = f <= 0.5 ? f * 2 : (1 - f) * 2;
      pLat = lat + out * spanLat + Math.sin(f * Math.PI * 4) * (spanLat * 0.08);
      pLon = lon + out * spanLon + (f > 0.5 ? spanLon * 0.06 : 0);
    }
    const ele = baseEle + Math.sin(f * Math.PI) * climbEle + Math.sin(f * Math.PI * 5) * 28;
    const t = new Date(startMs + Math.round(f * durationSec * 1000)).toISOString();
    const hrXml = Number.isFinite(hrBase)
      ? `<extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${Math.round(hrBase + Math.sin(f * Math.PI) * 24)}</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions>`
      : '';
    rows.push(
      `      <trkpt lat="${pLat.toFixed(6)}" lon="${pLon.toFixed(6)}">`
      + `<ele>${ele.toFixed(1)}</ele><time>${t}</time>${hrXml}</trkpt>`,
    );
  }
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="TrailViewerE2E" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">',
    '  <trk>',
    `    <name>${escapeXml(name)}</name>`,
    '    <type>hiking</type>',
    '    <trkseg>',
    ...rows,
    '    </trkseg>',
    '  </trk>',
    '</gpx>',
  ].join('\n');
}

/**
 * Parse a PNG byte buffer's signature and IHDR width/height.
 */
function parsePngHeader(bytes) {
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  if (buf.length < 24) return { valid: false, width: 0, height: 0 };
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < sig.length; i += 1) {
    if (buf[i] !== sig[i]) return { valid: false, width: 0, height: 0 };
  }
  const type = buf.subarray(12, 16).toString('ascii');
  if (type !== 'IHDR') return { valid: false, width: 0, height: 0 };
  return {
    valid: true,
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

function parseCssRgba(value) {
  const text = String(value || '').trim();
  const match = text.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/i);
  if (!match) return null;
  return {
    r: Number(match[1]),
    g: Number(match[2]),
    b: Number(match[3]),
    a: match[4] !== undefined ? Number(match[4]) : 1,
  };
}

function compositeRgba(fg, bg) {
  const a = Math.max(0, Math.min(1, fg.a));
  return {
    r: fg.r * a + bg.r * (1 - a),
    g: fg.g * a + bg.g * (1 - a),
    b: fg.b * a + bg.b * (1 - a),
    a: 1,
  };
}

function relativeLuminance({ r, g, b }) {
  const linear = (channel) => {
    const c = Math.max(0, Math.min(255, channel)) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function contrastRatio(colorA, colorB) {
  const lumA = relativeLuminance(colorA);
  const lumB = relativeLuminance(colorB);
  const hi = Math.max(lumA, lumB);
  const lo = Math.min(lumA, lumB);
  return (hi + 0.05) / (lo + 0.05);
}

module.exports = {
  attachErrorWatchers,
  buildSyntheticGpx,
  compositeRgba,
  contrastRatio,
  mockExternalRequests,
  parseCssRgba,
  parsePngHeader,
  relativeLuminance,
};
