// Explicit discriminated-union state machine for mutually exclusive viewer modes
// (2D preview, 3D terrain loading/active, and track editor loading/active).
import { recordDiagnostic } from './diagnostics.js?v=84f55edf';

/**
 * @typedef {{ mode: '2d', session: number }
 *   | { mode: 'entering-3d', session: number }
 *   | { mode: '3d', session: number, controller: any }
 *   | { mode: 'entering-editor', session: number }
 *   | { mode: 'editor', session: number }} ViewModeState
 */

/** @returns {ViewModeState} */
export function createViewModeState() {
  return { mode: '2d', session: 0 };
}

/** @param {ViewModeState} state */
export function is3DActive(state) {
  return state.mode === '3d';
}

/** @param {ViewModeState} state */
export function is3DBusy(state) {
  return state.mode === '3d' || state.mode === 'entering-3d';
}

/**
 * @param {ViewModeState} state
 * @param {number} session
 */
export function is3DSessionPending(state, session) {
  return state.mode === 'entering-3d' && state.session === session;
}

/**
 * @param {ViewModeState} state
 * @param {number} session
 */
export function is3DSessionActive(state, session) {
  return state.mode === '3d' && state.session === session;
}

/** @param {ViewModeState} state */
export function get3DController(state) {
  return state.mode === '3d' ? state.controller : null;
}

/** @param {ViewModeState} state */
export function isEditorActive(state) {
  return state.mode === 'editor';
}

/** @param {ViewModeState} state */
export function isEditorBusy(state) {
  return state.mode === 'entering-editor' || state.mode === 'editor';
}

/**
 * Begins an async 2D -> 3D transition. Only legal from the '2d' state.
 * @param {ViewModeState} state
 * @returns {{ state: ViewModeState, session: number } | null}
 */
export function beginEnter3D(state) {
  if (state.mode !== '2d') return null;
  const session = state.session + 1;
  return { state: { mode: 'entering-3d', session }, session };
}

/**
 * Commits an active 3D controller if the pending session is still current.
 * @param {ViewModeState} state
 * @param {number} session
 * @param {any} controller
 * @returns {{ ok: true, state: ViewModeState } | { ok: false, state: ViewModeState }}
 */
export function commitEnter3D(state, session, controller) {
  if (state.mode !== 'entering-3d' || state.session !== session || !controller) {
    recordDiagnostic('view-mode', 'stale-3d-commit', {
      mode: state.mode,
      expectedSession: session,
      actualSession: state.session,
      hasController: Boolean(controller),
    });
    return { ok: false, state };
  }
  return { ok: true, state: { mode: '3d', session, controller } };
}

/**
 * Handles failure during 3D startup without clobbering a newer mode transition.
 * @param {ViewModeState} state
 * @param {number} session
 * @returns {{ stale: boolean, state: ViewModeState }}
 */
export function failEnter3D(state, session) {
  if (state.mode !== 'entering-3d' || state.session !== session) {
    return { stale: true, state };
  }
  return { stale: false, state: { mode: '2d', session: state.session + 1 } };
}

/**
 * Exits active 3D or cancels an in-flight 3D load. Leaves editor states untouched.
 * @param {ViewModeState} state
 * @returns {{ exited: boolean, controller: any, state: ViewModeState }}
 */
export function exit3D(state) {
  if (state.mode === '3d') {
    return {
      exited: true,
      controller: state.controller,
      state: { mode: '2d', session: state.session + 1 },
    };
  }
  if (state.mode === 'entering-3d') {
    return {
      exited: false,
      controller: null,
      state: { mode: '2d', session: state.session + 1 },
    };
  }
  return { exited: false, controller: null, state };
}

/**
 * Begins an async transition into track editor mode.
 * Atomically invalidates any in-flight 3D startup; rejects if editor is already busy.
 * @param {ViewModeState} state
 * @returns {{ state: ViewModeState, session: number, previous3DController: any } | null}
 */
export function beginEnterEditor(state) {
  if (state.mode === 'entering-editor' || state.mode === 'editor') return null;
  const previous3DController = state.mode === '3d' ? state.controller : null;
  const session = state.session + 1;
  return {
    state: { mode: 'entering-editor', session },
    session,
    previous3DController,
  };
}

/**
 * Commits editor mode once modules are loaded and the shell is opened.
 * @param {ViewModeState} state
 * @param {number} session
 * @returns {ViewModeState | null}
 */
export function commitEnterEditor(state, session) {
  if (state.mode !== 'entering-editor' || state.session !== session) {
    recordDiagnostic('view-mode', 'stale-editor-commit', {
      mode: state.mode,
      expectedSession: session,
      actualSession: state.session,
    });
    return null;
  }
  return { mode: 'editor', session };
}

/**
 * Aborts an in-flight editor open and returns to 2D.
 * @param {ViewModeState} state
 * @param {number} session
 * @returns {ViewModeState}
 */
export function abortEnterEditor(state, session) {
  if (state.mode !== 'entering-editor' || state.session !== session) return state;
  return { mode: '2d', session: state.session + 1 };
}

/**
 * Exits active editor mode back to 2D.
 * @param {ViewModeState} state
 * @returns {ViewModeState}
 */
export function exitEditor(state) {
  if (state.mode !== 'editor') return state;
  return { mode: '2d', session: state.session + 1 };
}
