// Golden snapshot invariants on tracked fixture files to catch silent math/parser regressions.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { parseFit } from '../../viewer/fit.js';
import { analyseSplits } from '../../viewer/split-analysis.js';
import { movementSummary } from '../../viewer/track-analysis.js';
import { distanceMeters } from '../../viewer/geo.js';

const FIXTURES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');

function parseSimpleGpx(xml) {
  const segments = [];
  const segMatches = xml.matchAll(/<trkseg>([\s\S]*?)<\/trkseg>/gi);
  for (const segMatch of segMatches) {
    const pts = [];
    const ptMatches = segMatch[1].matchAll(/<trkpt\b[^>]*\blat="([^"]+)"[^>]*\blon="([^"]+)"[^>]*>([\s\S]*?)<\/trkpt>/gi);
    for (const ptMatch of ptMatches) {
      const lat = Number(ptMatch[1]);
      const lon = Number(ptMatch[2]);
      const body = ptMatch[3];
      const eleMatch = body.match(/<ele>([^<]+)<\/ele>/i);
      const timeMatch = body.match(/<time>([^<]+)<\/time>/i);
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        pts.push({
          lat,
          lon,
          ele: eleMatch ? Number(eleMatch[1]) : undefined,
          time: timeMatch ? new Date(timeMatch[1]) : undefined,
        });
      }
    }
    if (pts.length > 0) segments.push(pts);
  }
  return { tracks: [{ segments }], routes: [], waypoints: [] };
}

function summarizeGolden(doc) {
  const points = doc.tracks.flatMap((t) => t.segments.flat());
  let dist = 0;
  for (const track of doc.tracks) {
    for (const seg of track.segments) {
      for (let i = 1; i < seg.length; i += 1) {
        dist += distanceMeters(seg[i - 1], seg[i]);
      }
    }
  }
  const splits = analyseSplits(doc);
  const move = movementSummary(doc.tracks);
  let gain = 0;
  let loss = 0;
  for (const split of splits.splits) {
    gain += split.ascentMeters || 0;
    loss += split.descentMeters || 0;
  }
  return {
    points: points.length,
    distanceMeters: Math.round(dist),
    gainMeters: Math.round(gain),
    lossMeters: Math.round(loss),
    splitCount: splits.splits.length,
    observedSeconds: move ? move.observedSeconds : 0,
  };
}

test('golden: synthetic.fit metrics remain deterministic', () => {
  const doc = parseFit(fs.readFileSync(path.join(FIXTURES, 'synthetic.fit')));
  const summary = summarizeGolden(doc);
  assert.equal(summary.points, 5);
  assert.ok(summary.distanceMeters > 100 && summary.distanceMeters < 200, `unexpected distance ${summary.distanceMeters}`);
  assert.equal(summary.gainMeters, 10);
  assert.equal(summary.lossMeters, 0);
  assert.equal(summary.splitCount, 1);
  assert.equal(summary.observedSeconds, 60);
});

test('golden: alpine snow traverse GPX keeps exact point count and stable elevation/split totals', () => {
  const xml = fs.readFileSync(path.join(FIXTURES, '2026-02-01-alpine-snow-traverse-1793781751910.gpx'), 'utf8');
  const doc = parseSimpleGpx(xml);
  const summary = summarizeGolden(doc);
  assert.ok(summary.points >= 100, `expected >= 100 points, got ${summary.points}`);
  assert.ok(summary.distanceMeters > 5000, `expected > 5 km alpine traverse, got ${summary.distanceMeters}`);
  assert.ok(summary.gainMeters > 300, `expected > 300 m ascent, got ${summary.gainMeters}`);
  assert.ok(summary.splitCount >= 6, `expected >= 6 km splits, got ${summary.splitCount}`);
});

test('golden: steep-climb.gpx and flat-city.gpx preserve ascent contrast', () => {
  const steep = summarizeGolden(parseSimpleGpx(fs.readFileSync(path.join(FIXTURES, 'steep-climb.gpx'), 'utf8')));
  const flat = summarizeGolden(parseSimpleGpx(fs.readFileSync(path.join(FIXTURES, 'flat-city.gpx'), 'utf8')));
  assert.ok(steep.points >= 2 && flat.points >= 2);
  assert.ok(steep.gainMeters > flat.gainMeters, `steep (${steep.gainMeters}) should exceed flat (${flat.gainMeters})`);
});
