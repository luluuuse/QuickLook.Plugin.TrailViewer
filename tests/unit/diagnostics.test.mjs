import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertInvariant,
  clearDiagnostics,
  getDiagnostics,
  recordDiagnostic,
} from '../../viewer/diagnostics.js';
import { commitEnter3D, createViewModeState } from '../../viewer/view-mode.js';

test('recordDiagnostic bounds ring buffer and truncates oversized values', () => {
  clearDiagnostics();
  const longText = 'x'.repeat(240);
  const entry = recordDiagnostic('protocol', 'unknown-host-message', {
    prefix: longText,
    count: 3,
    ok: false,
    empty: undefined,
  });
  assert.equal(entry.category, 'protocol');
  assert.equal(entry.code, 'unknown-host-message');
  assert.equal(entry.context.count, 3);
  assert.equal(entry.context.ok, false);
  assert.equal(entry.context.empty, null);
  assert.equal(typeof entry.context.prefix, 'string');
  assert.ok(String(entry.context.prefix).length <= 161);

  for (let i = 0; i < 60; i += 1) {
    recordDiagnostic('runtime', `ev-${i}`, { i });
  }
  const list = getDiagnostics();
  assert.equal(list.length, 50);
  assert.equal(list[list.length - 1].code, 'ev-59');
  clearDiagnostics();
});

test('assertInvariant records structured diagnostic only on violation', () => {
  clearDiagnostics();
  assert.equal(assertInvariant(true, 'should-not-log', { step: 1 }), true);
  assert.equal(getDiagnostics().length, 0);

  const originalWarn = console.warn;
  let warned = 0;
  console.warn = () => { warned += 1; };
  try {
    assert.equal(assertInvariant(false, 'illegal-transition', { from: '2d', to: '3d' }), false);
  } finally {
    console.warn = originalWarn;
  }
  const list = getDiagnostics();
  assert.equal(warned, 1);
  assert.equal(list.length, 1);
  assert.equal(list[0].category, 'invariant');
  assert.equal(list[0].code, 'illegal-transition');
  assert.deepEqual(list[0].context, { from: '2d', to: '3d' });
  clearDiagnostics();
});

test('stale view-mode commit records a structured view-mode diagnostic', () => {
  clearDiagnostics();
  const res = commitEnter3D(createViewModeState(), 99, { id: 'stale' });
  assert.equal(res.ok, false);
  const list = getDiagnostics();
  assert.equal(list.length, 1);
  assert.equal(list[0].category, 'view-mode');
  assert.equal(list[0].code, 'stale-3d-commit');
  assert.equal(list[0].context.expectedSession, 99);
  clearDiagnostics();
});
