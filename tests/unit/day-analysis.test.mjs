import assert from 'node:assert/strict';
import test from 'node:test';
import { detectJourneyDays } from '../../viewer/day-analysis.js';

function makeTrack(pointCount, totalMeters, { startMs = null, stepSec = 180, pauseAt = [] } = {}) {
  const pts = [];
  const samples = [];
  let ms = startMs;
  const pauseMap = new Map(pauseAt);
  for (let i = 0; i < pointCount; i += 1) {
    if (ms !== null && pauseMap.has(i)) ms += pauseMap.get(i) * 1000;
    const along = (totalMeters * i) / (pointCount - 1);
    const lat = 30.0 + along / 111195;
    const lon = 101.8;
    const ele = 3200 + Math.sin(i * 0.3) * 400 + i * 5;
    const pt = { lat, lon, along, ele, ...(ms !== null ? { time: new Date(ms) } : {}) };
    pts.push(pt);
    samples.push({ along, ele, segmentIndex: 0 });
    if (ms !== null) ms += stepSec * 1000;
  }
  return { pts, samples };
}

test('detectJourneyDays splits multi-day timed route at >=3h overnight camp pauses and attaches camp names', () => {
  // 3 days across 45 km: Day 1 starts 08:00 local (00:00Z), 12h camp pauses at index 20 & 40
  const { pts, samples } = makeTrack(61, 45000, {
    startMs: Date.parse('2026-08-01T00:00:00Z'),
    stepSec: 900, // 15 min/pt -> 20 pts = 5h hiking per day
    pauseAt: [
      [20, 14 * 3600], // overnight camp 1
      [40, 14 * 3600], // overnight camp 2
    ],
  });
  const waypoints = [
    { lat: pts[20].lat, lon: pts[20].lon, name: 'C1 勒尔多营地' },
    { lat: pts[40].lat, lon: pts[40].lon, name: 'C2 日乌且营地' },
  ];

  const result = detectJourneyDays(pts, samples, 45000, waypoints);
  assert.ok(result);
  assert.equal(result.source, 'camp-stop');
  assert.equal(result.count, 3);
  assert.equal(result.days[0].endCampName, 'C1 勒尔多营地');
  assert.equal(result.days[1].endCampName, 'C2 日乌且营地');
  assert.equal(result.days[2].endCampName, null);
  assert.ok(result.days.every((d) => d.distanceMeters > 10000 && d.ascentMeters >= 0));
});

test('detectJourneyDays does NOT split continuous midnight night-hiking without a camp pause', () => {
  // Continuous 18h hike starting 22:00 local (14:00Z) through midnight to 16:00 next day, no >=3h camp rest
  const { pts, samples } = makeTrack(73, 36000, {
    startMs: Date.parse('2026-08-01T14:00:00Z'),
    stepSec: 900, // steady 15 min intervals, 500 m each
  });
  const result = detectJourneyDays(pts, samples, 36000, []);
  assert.equal(result, null);
});

test('detectJourneyDays splits untimed long routes by camp waypoints and ignores short day-hikes', () => {
  const { pts, samples } = makeTrack(51, 40000);
  const waypoints = [
    { lat: pts[0].lat, lon: pts[0].lon, name: '起点营地' }, // too close to start -> ignored
    { lat: pts[15].lat, lon: pts[15].lon, name: 'C1 一号营地' },
    { lat: pts[33].lat, lon: pts[33].lon, name: 'C2 二号营地' },
    { lat: pts[34].lat, lon: pts[34].lon, name: '备用营地' }, // clustered with C2 -> C2 wins
    { lat: pts[25].lat, lon: pts[25].lon, name: '禁止扎营区' }, // negative -> ignored
  ];

  const result = detectJourneyDays(pts, samples, 40000, waypoints);
  assert.ok(result);
  assert.equal(result.source, 'camp-waypoint');
  assert.equal(result.count, 3);
  assert.equal(result.days[0].endCampName, 'C1 一号营地');
  assert.equal(result.days[1].endCampName, 'C2 二号营地');

  // Short 6 km route with a camp waypoint should not be fabricated into multi-day
  const shortTrack = makeTrack(21, 6000);
  const shortRes = detectJourneyDays(shortTrack.pts, shortTrack.samples, 6000, [
    { lat: shortTrack.pts[10].lat, lon: shortTrack.pts[10].lon, name: '草坪营地' },
  ]);
  assert.equal(shortRes, null);
});

test('detectJourneyDays assigns distinct dates and excludes overnight pause when camp has identical distance', () => {
  // Day 1: 10-02 08:00..16:00 (8h moving), then stationary overnight camp at exact same along=16000m until 10-03 07:00
  const pts = [];
  const samples = [];
  let ms = Date.parse('2026-10-02T00:00:00Z'); // 08:00 UTC+8
  for (let i = 0; i <= 16; i += 1) {
    const along = i * 1000;
    const pt = { lat: 30 + along / 111195, lon: 116, along, ele: 500 + i * 20, time: new Date(ms) };
    pts.push(pt);
    samples.push({ along, ele: pt.ele, segmentIndex: 0 });
    ms += 1800 * 1000; // 30 min per km
  }
  // Overnight stationary pause at exact same along = 16000m (15h pause -> 10-03 07:30 UTC+8)
  ms += 15 * 3600 * 1000;
  for (let i = 0; i <= 16; i += 1) {
    const along = 16000 + i * 1000;
    const pt = { lat: 30 + along / 111195, lon: 116, along, ele: 820 - i * 20, time: new Date(ms) };
    pts.push(pt);
    samples.push({ along, ele: pt.ele, segmentIndex: 0 });
    ms += 1800 * 1000;
  }

  const res = detectJourneyDays(pts, samples, 32000, []);
  assert.ok(res);
  assert.equal(res.count, 2);
  assert.equal(res.days[0].dateLabel, '10-02');
  assert.equal(res.days[1].dateLabel, '10-03');
  // Duration must reflect actual moving time (~8h), never including the 15h overnight camp rest
  assert.ok(res.days[0].durationSeconds < 10 * 3600, `Day 1 duration leaked overnight rest: ${res.days[0].durationSeconds}s`);
  assert.ok(res.days[1].durationSeconds < 10 * 3600, `Day 2 duration leaked overnight rest: ${res.days[1].durationSeconds}s`);
});

test('timed single-day hike passing roadside inns is never split by Tier 2 camp waypoints', () => {
  const pts = [];
  const samples = [];
  let ms = Date.UTC(2026, 2, 5, 1, 0, 0); // 09:00 UTC+8
  for (let i = 0; i <= 22; i += 1) {
    const along = i * 1000;
    const pt = { lat: 27.2 + along / 111195, lon: 100.1, along, ele: 2000 + Math.sin(i / 4) * 300, time: new Date(ms) };
    pts.push(pt);
    samples.push({ along, ele: pt.ele, segmentIndex: 0 });
    ms += 20 * 60 * 1000; // 20 min per km -> ~7.3h single-day hike
  }
  const waypoints = [
    { lat: pts[5].lat, lon: pts[5].lon, name: '纳西雅阁客栈' },
    { lat: pts[12].lat, lon: pts[12].lon, name: '茶马客栈' },
  ];
  const res = detectJourneyDays(pts, samples, 22000, waypoints);
  assert.equal(res, null);
});
