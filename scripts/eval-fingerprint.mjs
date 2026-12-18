#!/usr/bin/env node
/* global console, process */
// Local leave-one-out cross-validation script for Phase 1 route fingerprint matching.
// Usage: node scripts/eval-fingerprint.mjs <directory-of-tracks>

import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { installTestGlobals } from '../tests/unit/helpers/xml-dom.mjs';
import { parseGpx } from '../viewer/gpx.js';
import { parseKml } from '../viewer/kml.js';
import { parseFit } from '../viewer/fit.js';
import { parseTcx } from '../viewer/tcx.js';
import { extractRecapTrack } from '../viewer/recap-analysis.js';
import { extractCoreMountainName } from '../viewer/recap-regions.js';
import { matchRouteFingerprints } from '../viewer/recap-fingerprint.js';

installTestGlobals();

const SUPPORTED_EXTS = new Set(['.gpx', '.kml', '.fit', '.tcx']);

function walkFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, out);
    } else if (SUPPORTED_EXTS.has(path.extname(entry.name).toLowerCase())) {
      out.push(full);
    }
  }
  return out;
}

function parseTrackFile(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.fit') {
    const buf = fs.readFileSync(filePath);
    return parseFit(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  }
  const text = fs.readFileSync(filePath, 'utf8');
  if (ext === '.gpx') return parseGpx(text);
  if (ext === '.kml') return parseKml(text);
  if (ext === '.tcx') return parseTcx(text);
  return null;
}

const targetDir = process.argv[2];
if (!targetDir || !fs.existsSync(targetDir)) {
  console.error('Usage: node scripts/eval-fingerprint.mjs <track-directory>');
  process.exit(1);
}

const files = walkFiles(targetDir);
const items = [];
for (let i = 0; i < files.length; i += 1) {
  const filePath = files[i];
  try {
    const parsed = parseTrackFile(filePath);
    if (!parsed) continue;
    const summary = extractRecapTrack({ id: `f-${i}`, name: path.basename(filePath), parsed }, i);
    if (!summary?.routeFingerprint) continue;
    if (summary.nameSource === 'fallback') continue;
    const core = extractCoreMountainName(summary.smartNameZh);
    items.push({
      file: path.basename(filePath),
      name: summary.smartNameZh,
      core: core || summary.smartNameZh,
      fp: summary.routeFingerprint,
    });
  } catch {
    // Skip unreadable files
  }
}

console.log(`Loaded ${items.length} named tracks with valid fingerprints (from ${files.length} files).`);
if (items.length < 2) {
  console.log('Need at least 2 named tracks to run leave-one-out evaluation.');
  process.exit(0);
}

let exactHits = 0;
let exactCorrect = 0;
let coreHits = 0;
let coreCorrect = 0;
let falsePositives = 0;
const t0 = performance.now();

for (let i = 0; i < items.length; i += 1) {
  const query = items[i];
  let best = null;
  let bestRes = null;
  for (let j = 0; j < items.length; j += 1) {
    if (i === j) continue;
    const res = matchRouteFingerprints(query.fp, items[j].fp);
    if (res.tier === 'none') continue;
    const isBetter = !bestRes
      || (res.tier === 'exact' && bestRes.tier !== 'exact')
      || (res.tier === bestRes.tier && res.score > bestRes.score);
    if (isBetter) {
      bestRes = res;
      best = items[j];
    }
  }
  if (!best || !bestRes) continue;
  const sameCore = query.core === best.core
    || query.name.includes(best.core)
    || best.name.includes(query.core);
  if (bestRes.tier === 'exact') {
    exactHits += 1;
    if (sameCore) {
      exactCorrect += 1;
    } else {
      falsePositives += 1;
      console.log(`  [EXACT MISMATCH ${bestRes.score}%] "${query.name}" -> "${best.name}" (${query.file})`);
    }
  } else {
    coreHits += 1;
    if (sameCore) {
      coreCorrect += 1;
    } else {
      falsePositives += 1;
      console.log(`  [CORE MISMATCH ${bestRes.score}%] "${query.name}" -> "${best.core}" (${query.file})`);
    }
  }
}

const elapsedMs = performance.now() - t0;
const pairs = items.length * (items.length - 1);
console.log('');
console.log('=== Leave-One-Out Fingerprint Evaluation ===');
console.log(`Exact matches : ${exactHits} (consistent: ${exactCorrect}/${exactHits})`);
console.log(`Core matches  : ${coreHits} (consistent: ${coreCorrect}/${coreHits})`);
console.log(`Mismatches    : ${falsePositives}`);
console.log(`Total time    : ${elapsedMs.toFixed(1)} ms (${(elapsedMs / Math.max(1, pairs)).toFixed(4)} ms/pair)`);
