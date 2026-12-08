import assert from 'node:assert/strict';
import test from 'node:test';
import {
  abortEnterEditor,
  beginEnter3D,
  beginEnterEditor,
  commitEnter3D,
  commitEnterEditor,
  createViewModeState,
  exit3D,
  exitEditor,
  failEnter3D,
  get3DController,
  is3DActive,
  is3DBusy,
  is3DSessionActive,
  is3DSessionPending,
  isEditorActive,
  isEditorBusy,
} from '../../viewer/view-mode.js';

test('ViewModeState enforces 2D -> entering-3d -> 3d -> 2d lifecycle', () => {
  const initial = createViewModeState();
  assert.deepEqual(initial, { mode: '2d', session: 0 });
  assert.equal(is3DActive(initial), false);
  assert.equal(get3DController(initial), null);

  const entering = beginEnter3D(initial);
  assert.ok(entering);
  assert.equal(entering.state.mode, 'entering-3d');
  assert.equal(is3DBusy(entering.state), true);
  assert.equal(is3DActive(entering.state), false);
  assert.equal(is3DSessionPending(entering.state, entering.session), true);

  // Overlapping 3D entry is rejected while loading.
  assert.equal(beginEnter3D(entering.state), null);

  // Stale session commit is rejected.
  const fakeCtrl = { id: 'ctrl-1' };
  const wrongSession = commitEnter3D(entering.state, entering.session + 1, fakeCtrl);
  assert.equal(wrongSession.ok, false);

  const committed = commitEnter3D(entering.state, entering.session, fakeCtrl);
  assert.equal(committed.ok, true);
  assert.equal(is3DActive(committed.state), true);
  assert.equal(is3DSessionActive(committed.state, entering.session), true);
  assert.equal(get3DController(committed.state), fakeCtrl);

  const exited = exit3D(committed.state);
  assert.equal(exited.exited, true);
  assert.equal(exited.controller, fakeCtrl);
  assert.equal(exited.state.mode, '2d');
  assert.equal(get3DController(exited.state), null);
});

test('Opening editor during 3D startup invalidates in-flight 3D session and prevents stale commit or error clobbering', () => {
  const s0 = createViewModeState();
  const entering3d = beginEnter3D(s0);
  assert.ok(entering3d);

  // User clicks Edit while 3D is still loading.
  const enteringEd = beginEnterEditor(entering3d.state);
  assert.ok(enteringEd);
  assert.equal(enteringEd.state.mode, 'entering-editor');
  assert.equal(enteringEd.previous3DController, null);
  assert.equal(is3DSessionPending(enteringEd.state, entering3d.session), false);
  assert.equal(isEditorBusy(enteringEd.state), true);

  // Late 3D mount completion cannot overwrite entering-editor.
  const lateCommit = commitEnter3D(enteringEd.state, entering3d.session, { id: 'stale-3d' });
  assert.equal(lateCommit.ok, false);
  assert.equal(lateCommit.state.mode, 'entering-editor');

  // Late 3D mount error is marked stale and does not clobber entering-editor.
  const lateFail = failEnter3D(enteringEd.state, entering3d.session);
  assert.equal(lateFail.stale, true);
  assert.equal(lateFail.state.mode, 'entering-editor');

  // Editor commits cleanly; 3D entry is now forbidden until editor exits.
  const activeEd = commitEnterEditor(enteringEd.state, enteringEd.session);
  assert.ok(activeEd);
  assert.equal(isEditorActive(activeEd), true);
  assert.equal(beginEnter3D(activeEd), null);
  assert.equal(beginEnterEditor(activeEd), null);

  // exit3D while in editor is a no-op and never leaves editor mode.
  const noopExit3d = exit3D(activeEd);
  assert.equal(noopExit3d.exited, false);
  assert.equal(noopExit3d.state, activeEd);

  const backTo2d = exitEditor(activeEd);
  assert.equal(backTo2d.mode, '2d');
  assert.ok(beginEnter3D(backTo2d));
});

test('Failed 3D load or aborted editor load returns cleanly to 2D', () => {
  const s0 = createViewModeState();
  const entering3d = beginEnter3D(s0);
  assert.ok(entering3d);
  const failed = failEnter3D(entering3d.state, entering3d.session);
  assert.equal(failed.stale, false);
  assert.equal(failed.state.mode, '2d');

  const enteringEd = beginEnterEditor(failed.state);
  assert.ok(enteringEd);
  const aborted = abortEnterEditor(enteringEd.state, enteringEd.session);
  assert.equal(aborted.mode, '2d');
});
