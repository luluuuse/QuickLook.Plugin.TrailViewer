// Cross-language protocol contract test between the C# host (ViewerMessageRouter.cs / ViewerMessages.cs)
// and the frontend viewer (viewer/host-bridge.js + viewer/*.js).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const routerCs = read('src/ViewerMessageRouter.cs');
const messagesCs = read('src/ViewerMessages.cs');
const hostBridgeJs = read('viewer/host-bridge.js');
const allViewerJs = fs.readdirSync(path.join(ROOT, 'viewer'))
  .filter((file) => file.endsWith('.js'))
  .map((file) => read(path.join('viewer', file)))
  .join('\n');

test('every C# ViewerMessageRouter incoming route is emitted by the viewer', () => {
  const routes = [...new Set(
    [...routerCs.matchAll(/"([a-z][a-z0-9-]+)(?:\\t|:|")/g)].map((match) => match[1]),
  )].sort();

  assert.ok(routes.length >= 30, `expected at least 30 host routes, found ${routes.length}`);
  const missing = routes.filter((cmd) => !allViewerJs.includes(cmd));
  assert.deepEqual(missing, [], `C# routes missing from viewer: ${missing.join(', ')}`);
});

test('every C# ViewerMessages outgoing callback is handled by viewer/host-bridge.js', () => {
  const callbacks = [...new Set(
    [...messagesCs.matchAll(/\$"([a-zA-Z0-9-]+)\\t/g)].map((match) => match[1]),
  )].sort();

  assert.ok(callbacks.length >= 18, `expected at least 18 host callbacks, found ${callbacks.length}`);
  const missing = callbacks.filter((cmd) => !hostBridgeJs.includes(`'${cmd}'`) && !hostBridgeJs.includes(`"${cmd}"`));
  assert.deepEqual(missing, [], `C# callbacks unhandled in viewer/host-bridge.js: ${missing.join(', ')}`);
});

test('every post() message emitted by viewer/host-bridge.js has a matching C# ViewerMessageRouter route', () => {
  const routes = new Set(
    [...routerCs.matchAll(/"([a-z][a-z0-9-]+)(?:\\t|:|")/g)].map((match) => match[1]),
  );
  const emitted = [...new Set(
    [...hostBridgeJs.matchAll(/post\(\s*[`'"]([a-z][a-z0-9-]+)(?:\\t|:|[`'"])/g)].map((match) => match[1]),
  )].sort();

  assert.ok(emitted.length >= 15, `expected at least 15 bridge posts, found ${emitted.length}`);
  const unknown = emitted.filter((cmd) => !routes.has(cmd));
  assert.deepEqual(unknown, [], `viewer/host-bridge.js posts unrouted commands: ${unknown.join(', ')}`);
});

test('boolean toggle routes use matching 1/0 wire encoding on both C# and JS sides', () => {
  const boolRoutes = [...new Set(
    [...routerCs.matchAll(/message == "([a-z-]+)\\t1" \|\| message == "\1\\t0"/g)].map((match) => match[1]),
  )].sort();

  assert.ok(boolRoutes.length >= 5, `expected >= 5 boolean toggle routes, found ${boolRoutes.length}`);
  for (const cmd of boolRoutes) {
    assert.ok(
      allViewerJs.includes(`${cmd}\\t`),
      `boolean toggle "${cmd}" must be emitted with tab-delimited 1/0 encoding in viewer`,
    );
  }
});
