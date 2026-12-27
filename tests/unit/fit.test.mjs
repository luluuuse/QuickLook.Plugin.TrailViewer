import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  ACTIVITY_TYPE_PRESETS,
  KNOWN_ACTIVITY_TYPES,
  matchActivityPreset,
  matchActivityType,
} from '../../viewer/activity-presets.js';
import { FitError, fitCrc, isFit, parseFit } from '../../viewer/fit.js';
import coreEn from '../../viewer/i18n-core-en.js';
import coreZh from '../../viewer/i18n-core-zh.js';

const FIXTURES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');
const fixture = (name) => fs.readFileSync(path.join(FIXTURES, name));

test('FIT activity reads records, compressed timestamps, elevation and a course point', () => {
  const bytes = fixture('synthetic.fit');
  assert.equal(isFit(bytes), true);
  assert.equal(fitCrc(bytes, 0, bytes.length - 2), bytes.readUInt16LE(bytes.length - 2));

  const track = parseFit(bytes);
  const points = track.tracks[0].segments[0];
  assert.equal(track.version, 'FIT');
  assert.equal(track.name, 'Synthetic FIT');
  assert.equal(points.length, 5);
  assert.equal(track.waypoints.length, 1);
  assert.equal(track.waypoints[0].name, 'Hut');
  assert.deepEqual(points.map((point) => point.ele), [1500, 1505, 1510, 1515, 1520]);
  assert.deepEqual(points.map((point) => point.heartRate), [118, 119, 120, 121, 122]);
  assert.deepEqual(points.map((point) => point.time.toISOString()), [
    '2026-01-06T09:00:00.000Z',
    '2026-01-06T09:00:15.000Z',
    '2026-01-06T09:00:30.000Z',
    '2026-01-06T09:00:45.000Z',
    '2026-01-06T09:01:00.000Z',
  ]);
  assert.equal(track.timeUsedSeconds, 3600);
  assert.equal(track.pauseSeconds, 300);
});

test('FIT optional developer bytes do not shift later records', () => {
  const points = parseFit(fixture('synthetic.fit')).tracks[0].segments[0];
  assert.ok(Math.abs(points[4].lat - 46.5008) < 1e-6);
  assert.ok(Math.abs(points[4].lon - 7.9012) < 1e-6);
});

test('FIT errors distinguish truncation, checksum damage and a workout without GPS', () => {
  const cases = [
    ['truncated.fit', 'truncated'],
    ['bad-crc.fit', 'crc'],
    ['no-gps.fit', 'workoutNoGps'],
  ];
  for (const [name, code] of cases) {
    assert.throws(() => parseFit(fixture(name)), (error) => {
      assert.ok(error instanceof FitError);
      assert.equal(error.code, code);
      return true;
    });
  }
});

test('FIT rejects trailing data and non-FIT text without using XML errors', () => {
  const valid = fixture('synthetic.fit');
  const trailing = new Uint8Array(valid.length + 1);
  trailing.set(valid);
  assert.throws(() => parseFit(trailing), (error) => error instanceof FitError && error.code === 'corrupt');

  const text = Buffer.from('<gpx version="1.1"></gpx>');
  assert.equal(isFit(text), false);
  assert.throws(() => parseFit(text), (error) => error instanceof FitError && error.code === 'notFit');
});

/** Minimal synthetic FIT builder for testing framing, definitions, events, sport and session fields. */
function buildSyntheticFit(messages) {
  const chunks = [];
  const pushBytes = (...values) => chunks.push(Uint8Array.from(values));
  const pushU16 = (v) => {
    const b = new Uint8Array(2);
    new DataView(b.buffer).setUint16(0, v, true);
    chunks.push(b);
  };
  const pushU32 = (v) => {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setUint32(0, v >>> 0, true);
    chunks.push(b);
  };
  const pushS32 = (v) => {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setInt32(0, v | 0, true);
    chunks.push(b);
  };
  const pushS8 = (v) => {
    const b = new Uint8Array(1);
    new DataView(b.buffer).setInt8(0, v);
    chunks.push(b);
  };
  const encodeField = (type, value, size) => {
    if (type === 0x00 || type === 0x02) pushBytes(value & 0xff);
    else if (type === 0x01) pushS8(value);
    else if (type === 0x84) pushU16(value);
    else if (type === 0x85) pushS32(value);
    else if (type === 0x86) pushU32(value);
    else if (type === 0x07) {
      const encoded = Buffer.from(String(value), 'utf8');
      const out = new Uint8Array(size);
      out.set(encoded.subarray(0, size - 1));
      chunks.push(out);
    }
  };

  for (const msg of messages) {
    const local = msg.local ?? 0;
    // Definition record
    pushBytes(0x40 | (local & 0x0f), 0x00, 0x00);
    pushU16(msg.global);
    pushBytes(msg.fields.length);
    for (const f of msg.fields) pushBytes(f.num, f.size, f.type);
    // Data records
    for (const row of msg.rows) {
      pushBytes(local & 0x0f);
      for (const f of msg.fields) encodeField(f.type, row[f.num], f.size);
    }
  }

  const dataSize = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(14 + dataSize + 2);
  out[0] = 14;
  out[1] = 16;
  new DataView(out.buffer).setUint16(2, 21184, true);
  new DataView(out.buffer).setUint32(4, dataSize, true);
  out.set([0x2e, 0x46, 0x49, 0x54], 8);
  new DataView(out.buffer).setUint16(12, fitCrc(out, 0, 12), true);
  let offset = 14;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  new DataView(out.buffer).setUint16(14 + dataSize, fitCrc(out, 0, 14 + dataSize), true);
  return out;
}

const toSemicircles = (deg) => Math.round((deg * 0x80000000) / 180);

test('FIT maps sport/session enums to canonical activityType and falls back to sport name', () => {
  const hikingBytes = buildSyntheticFit([
    {
      global: 12,
      local: 0,
      fields: [
        { num: 0, size: 1, type: 0x00 },
        { num: 1, size: 1, type: 0x00 },
        { num: 3, size: 16, type: 0x07 },
      ],
      rows: [{ 0: 17, 1: 0, 3: '徒步' }],
    },
    {
      global: 20,
      local: 1,
      fields: [
        { num: 253, size: 4, type: 0x86 },
        { num: 0, size: 4, type: 0x85 },
        { num: 1, size: 4, type: 0x85 },
      ],
      rows: [{ 253: 1000, 0: toSemicircles(30.5), 1: toSemicircles(114.3) }],
    },
  ]);
  assert.equal(parseFit(hikingBytes).activityType, 'hiking');

  const trailRunBytes = buildSyntheticFit([
    {
      global: 18,
      local: 0,
      fields: [
        { num: 5, size: 1, type: 0x00 },
        { num: 6, size: 1, type: 0x00 },
      ],
      rows: [{ 5: 1, 6: 3 }],
    },
    {
      global: 20,
      local: 1,
      fields: [
        { num: 0, size: 4, type: 0x85 },
        { num: 1, size: 4, type: 0x85 },
      ],
      rows: [{ 0: toSemicircles(30.5), 1: toSemicircles(114.3) }],
    },
  ]);
  assert.equal(parseFit(trailRunBytes).activityType, 'trail_running');

  const customSportBytes = buildSyntheticFit([
    {
      global: 12,
      local: 0,
      fields: [
        { num: 0, size: 1, type: 0x00 },
        { num: 3, size: 16, type: 0x07 },
      ],
      rows: [{ 0: 0, 3: '溯溪' }],
    },
    {
      global: 20,
      local: 1,
      fields: [
        { num: 0, size: 4, type: 0x85 },
        { num: 1, size: 4, type: 0x85 },
      ],
      rows: [{ 0: toSemicircles(30.5), 1: toSemicircles(114.3) }],
    },
  ]);
  assert.equal(parseFit(customSportBytes).activityType, '溯溪');

  const expectedEnums = [
    [1, 0, 'running'],
    [1, 3, 'trail_running'],
    [2, 7, 'cycling'],
    [5, 0, 'swimming'],
    [11, 0, 'walking'],
    [12, 0, 'cross_country_skiing'],
    [13, 0, 'alpine_skiing'],
    [14, 0, 'snowboarding'],
    [15, 0, 'rowing'],
    [16, 0, 'mountaineering'],
    [17, 0, 'hiking'],
    [19, 0, 'paddling'],
    [21, 0, 'e_biking'],
    [31, 0, 'rock_climbing'],
    [35, 0, 'snowshoeing'],
    [37, 0, 'stand_up_paddleboarding'],
    [41, 0, 'kayaking'],
  ];
  for (const [sport, subSport, expected] of expectedEnums) {
    const bytes = buildSyntheticFit([
      {
        global: 18,
        local: 0,
        fields: [
          { num: 5, size: 1, type: 0x00 },
          { num: 6, size: 1, type: 0x00 },
        ],
        rows: [{ 5: sport, 6: subSport }],
      },
      {
        global: 20,
        local: 1,
        fields: [
          { num: 0, size: 4, type: 0x85 },
          { num: 1, size: 4, type: 0x85 },
        ],
        rows: [{ 0: toSemicircles(30.5), 1: toSemicircles(114.3) }],
      },
    ]);
    assert.equal(parseFit(bytes).activityType, expected, `sport=${sport}, subSport=${subSport}`);
  }
});

test('known activity types have bilingual labels while editor quick presets stay compact', () => {
  assert.deepEqual(ACTIVITY_TYPE_PRESETS, [
    'hiking',
    'mountaineering',
    'trail_running',
    'cycling',
    'camping',
    'other',
  ]);
  for (const key of KNOWN_ACTIVITY_TYPES) {
    assert.equal(matchActivityType(key), key);
    assert.equal(matchActivityType(key.replace(/_/g, ' ')), key);
    assert.equal(typeof coreZh[`activity.${key}`], 'string', `missing zh label for ${key}`);
    assert.equal(typeof coreEn[`activity.${key}`], 'string', `missing en label for ${key}`);
    assert.ok(coreZh[`activity.${key}`].length > 0);
    assert.ok(coreEn[`activity.${key}`].length > 0);
  }
  assert.equal(matchActivityPreset('mountaineering'), 'mountaineering');
  assert.equal(matchActivityPreset('snowboarding'), null);
  assert.equal(matchActivityType('snowboarding'), 'snowboarding');
  assert.equal(matchActivityType('rock-climbing'), 'rock_climbing');
  assert.equal(matchActivityType('custom_sport'), null);
});

test('FIT splits segments only when timer pause is followed by >=30m displacement', () => {
  const recFields = [
    { num: 253, size: 4, type: 0x86 },
    { num: 0, size: 4, type: 0x85 },
    { num: 1, size: 4, type: 0x85 },
  ];
  const evtFields = [
    { num: 253, size: 4, type: 0x86 },
    { num: 0, size: 1, type: 0x00 },
    { num: 1, size: 1, type: 0x00 },
  ];
  const bytes = buildSyntheticFit([
    {
      global: 20,
      local: 0,
      fields: recFields,
      rows: [
        { 253: 1000, 0: toSemicircles(30.0000), 1: toSemicircles(114.0000) },
        { 253: 1010, 0: toSemicircles(30.0001), 1: toSemicircles(114.0000) },
      ],
    },
    // In-place pause (~5m drift): should NOT split
    { global: 21, local: 1, fields: evtFields, rows: [{ 253: 1010, 0: 0, 1: 4 }] },
    { global: 21, local: 1, fields: evtFields, rows: [{ 253: 1610, 0: 0, 1: 0 }] },
    {
      global: 20,
      local: 0,
      fields: recFields,
      rows: [{ 253: 1615, 0: toSemicircles(30.00014), 1: toSemicircles(114.0000) }],
    },
    // Moved pause (~150m jump): SHOULD split
    { global: 21, local: 1, fields: evtFields, rows: [{ 253: 1620, 0: 0, 1: 4 }] },
    { global: 21, local: 1, fields: evtFields, rows: [{ 253: 2220, 0: 0, 1: 0 }] },
    {
      global: 20,
      local: 0,
      fields: recFields,
      rows: [
        { 253: 2225, 0: toSemicircles(30.0016), 1: toSemicircles(114.0000) },
        { 253: 2235, 0: toSemicircles(30.0017), 1: toSemicircles(114.0000) },
      ],
    },
  ]);

  const parsed = parseFit(bytes);
  assert.equal(parsed.tracks[0].segments.length, 2);
  assert.equal(parsed.tracks[0].segments[0].length, 3);
  assert.equal(parsed.tracks[0].segments[1].length, 2);
});

test('FIT without GPS attaches session/sensor summary details to FitError(noGps)', () => {
  const bytes = buildSyntheticFit([
    {
      global: 0,
      local: 0,
      fields: [{ num: 0, size: 1, type: 0x00 }],
      rows: [{ 0: 4 }],
    },
    {
      global: 20,
      local: 1,
      fields: [
        { num: 253, size: 4, type: 0x86 },
        { num: 3, size: 1, type: 0x02 },
        { num: 13, size: 1, type: 0x01 },
      ],
      rows: [
        { 253: 1000000, 3: 140, 13: 22 },
        { 253: 1003600, 3: 162, 13: 26 },
      ],
    },
    {
      global: 18,
      local: 2,
      fields: [
        { num: 5, size: 1, type: 0x00 },
        { num: 7, size: 4, type: 0x86 },
        { num: 8, size: 4, type: 0x86 },
        { num: 9, size: 4, type: 0x86 },
        { num: 11, size: 2, type: 0x84 },
        { num: 16, size: 1, type: 0x02 },
        { num: 17, size: 1, type: 0x02 },
        { num: 22, size: 2, type: 0x84 },
        { num: 23, size: 2, type: 0x84 },
      ],
      rows: [{
        5: 17,
        7: 6979000,
        8: 6800000,
        9: 578000,
        11: 670,
        16: 138,
        17: 163,
        22: 1001,
        23: 992,
      }],
    },
  ]);

  assert.throws(() => parseFit(bytes), (error) => {
    assert.ok(error instanceof FitError);
    assert.equal(error.code, 'noGps');
    assert.ok(error.details);
    assert.equal(error.details.activityType, 'hiking');
    assert.equal(error.details.distanceMeters, 5780);
    assert.equal(error.details.elapsedSeconds, 6979);
    assert.equal(error.details.timerSeconds, 6800);
    assert.equal(error.details.ascentMeters, 1001);
    assert.equal(error.details.descentMeters, 992);
    assert.equal(error.details.avgHeartRate, 138);
    assert.equal(error.details.maxHeartRate, 163);
    assert.equal(error.details.calories, 670);
    assert.equal(error.details.minTempC, 22);
    assert.equal(error.details.maxTempC, 26);
    assert.equal(error.details.recordCount, 2);
    return true;
  });
});
