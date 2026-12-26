import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import {
  DEFAULT_PROBE_TIMEOUT_MS,
  PROBE_CONCURRENCY,
  probeTileNode,
  probeUrlFor,
  runWithConcurrency,
} from '../../viewer/layer-nodes.js';

test('runWithConcurrency caps in-flight tasks at the configured limit', async () => {
  const items = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  let active = 0;
  let maxActive = 0;
  const completed = [];

  await runWithConcurrency(items, PROBE_CONCURRENCY, async (item) => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    await delay(10);
    completed.push(item);
    active -= 1;
  });

  assert.equal(maxActive, PROBE_CONCURRENCY);
  assert.equal(completed.length, items.length);
});

test('probeTileNode delegates to hostProbe when provided', async () => {
  const calls = [];
  const result = await probeTileNode('https://tile.openstreetmap.org/10/832/404.png', {
    hostProbe: async (url, timeoutMs) => {
      calls.push({ url, timeoutMs });
      return { ok: true, ms: 312, reason: 'ok' };
    },
  });

  assert.deepEqual(calls, [
    { url: 'https://tile.openstreetmap.org/10/832/404.png', timeoutMs: DEFAULT_PROBE_TIMEOUT_MS },
  ]);
  assert.deepEqual(result, { ok: true, ms: 312, reason: 'ok' });
});

test('probeUrlFor uses configured subdomain and regional probe coordinates', () => {
  assert.equal(
    probeUrlFor({ url: 'https://mt{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}', subdomains: '0123' }),
    'https://mt0.google.com/vt/lyrs=s&x=832&y=404&z=10',
  );
  assert.equal(
    probeUrlFor({
      presetId: 'gsi',
      url: 'https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png',
    }),
    'https://cyberjapandata.gsi.go.jp/xyz/std/10/909/403.png',
  );
  assert.equal(
    probeUrlFor({
      url: 'https://mapapi.geodata.gov.hk/gs/api/v1.0.0/xyz/basemap/WGS84/{z}/{x}/{y}.png',
    }),
    'https://mapapi.geodata.gov.hk/gs/api/v1.0.0/xyz/basemap/WGS84/14/13387/7150.png',
  );
  assert.equal(
    probeUrlFor({
      presetId: 'usgs',
      url: 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}',
    }),
    'https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/10/395/171',
  );
});
