import assert from 'node:assert/strict';
import test from 'node:test';
import { createKeyboardController } from '../../viewer/keyboard-controller.js';

function makeController(overrides = {}) {
  const calls = [];
  let selectedLayer = 'road.osm';
  let selectedCategory = 'road';
  let measurementActive = overrides.measurementActive ?? false;
  const measurement = {
    active: () => measurementActive,
    start: () => {
      measurementActive = true;
      calls.push('measure-start');
    },
    stop: () => {
      measurementActive = false;
      calls.push('measure-stop');
    },
    undo: () => calls.push('measure-undo'),
    redo: () => calls.push('measure-redo'),
  };
  const controller = createKeyboardController({
    LAYERS: { road: {}, terrain: {}, satellite: {}, none: {} },
    photoViewer: { isOpen: () => overrides.photoOpen ?? false },
    waypointController: {
      hasControl: () => true,
      toggle: () => calls.push('pins'),
      stepByKey: (delta) => calls.push(`step:${delta}`),
    },
    measurement: () => measurement,
    layerSwitch: () => ({
      current: () => selectedLayer,
      currentCategory: () => selectedCategory,
      select: (layer) => {
        selectedLayer = layer;
        selectedCategory = layer;
        calls.push(`layer:${layer}`);
      },
      toggleNoMap: () => {
        if (selectedLayer === 'none') {
          selectedLayer = 'road.osm';
          selectedCategory = 'road';
          calls.push('no-map:off');
        } else {
          selectedLayer = 'none';
          selectedCategory = 'none';
          calls.push('no-map:on');
        }
      },
    }),
    fit: () => calls.push('fit'),
    zoomIn: () => calls.push('zoom-in'),
    zoomOut: () => calls.push('zoom-out'),
    toggleChrome: () => calls.push('chrome'),
    toggle3d: () => calls.push('3d'),
    onReloadBlocked: () => calls.push('reload-blocked'),
    onEditGuardBlocked: () => calls.push('edit-guard-blocked'),
    editor: () => ({
      isActive: () => overrides.editorActive ?? false,
      undo: () => calls.push('editor-undo'),
      redo: () => calls.push('editor-redo'),
      save: () => calls.push('editor-save'),
    }),
    toolbox: () => ({ toggle: () => calls.push('toolbox') }),
  });
  return { controller, calls, layer: () => selectedLayer, measurement };
}

function keyEvent(key, extra = {}) {
  const event = {
    key,
    repeat: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    shiftKey: false,
    target: null,
    prevented: 0,
    preventDefault() {
      this.prevented += 1;
    },
    ...extra,
  };
  return event;
}

test('T toggles the toolbox through both the page and host routes', () => {
  const { controller, calls } = makeController();

  const event = keyEvent('t');
  controller.onKeyDown(event);
  assert.equal(event.prevented, 1);
  controller.pressKey('t');

  assert.deepEqual(calls, ['toolbox', 'toolbox']);
});

test('viewer shortcuts route to their owning controllers', () => {
  const { controller, calls } = makeController();

  for (const key of ['w', 'q', 'e', 's', 'c']) {
    const event = keyEvent(key);
    controller.onKeyDown(event);
    assert.equal(event.prevented, 1, key);
  }

  assert.deepEqual(calls, [
    'pins',
    'layer:none',
    'layer:road',
    'chrome',
    'fit',
  ]);
});

test('X toggles no-map mode while Shift+X remains ignored', () => {
  const { controller, calls } = makeController();
  const shifted = keyEvent('X', { shiftKey: true });
  controller.onKeyDown(shifted);
  assert.equal(shifted.prevented, 0);

  const plain = keyEvent('x');
  controller.onKeyDown(plain);
  assert.equal(plain.prevented, 1);
  controller.pressKey('x');
  assert.deepEqual(calls, ['no-map:on', 'no-map:off']);
});

test('modified, repeated and editable-target keys belong to the host', () => {
  const { controller, calls } = makeController();
  const editable = { closest: (selector) => selector.includes('input') };

  for (const event of [
    keyEvent('w', { repeat: true }),
    keyEvent('w', { ctrlKey: true }),
    keyEvent('q', { altKey: true }),
    keyEvent('e', { metaKey: true }),
    keyEvent('w', { target: editable }),
    keyEvent('z'),
  ]) {
    controller.onKeyDown(event);
    assert.equal(event.prevented, 0);
  }

  assert.deepEqual(calls, []);
});

test('arrow navigation remains available while a photo is open', () => {
  const { controller, calls } = makeController({ photoOpen: true });
  const event = keyEvent('ArrowLeft');

  controller.onKeyDown(event);

  assert.equal(event.prevented, 1);
  assert.deepEqual(calls, ['step:-1']);
});

test('map shortcuts stand down behind a full-size photo', () => {
  const { controller, calls } = makeController({ photoOpen: true });

  for (const key of ['w', 'q', 'e', 's', 'c', 't']) {
    controller.onKeyDown(keyEvent(key));
  }
  controller.pressKey('w');
  controller.pressKey('c');
  controller.pressKey('t');

  assert.deepEqual(calls, []);
});

test('direct host keys follow the same guarded routing', () => {
  const { controller, calls } = makeController();

  controller.pressKey('w');
  controller.pressKey('q');
  controller.pressKey('e');
  controller.pressKey('s');
  controller.pressKey('c');

  assert.deepEqual(calls, [
    'pins',
    'layer:none',
    'layer:road',
    'chrome',
    'fit',
  ]);
});

test('M toggles measurement through both the page and host routes', () => {
  const { controller, calls, measurement } = makeController();

  controller.onKeyDown(keyEvent('m'));
  assert.equal(measurement.active(), true);
  controller.pressKey('m');
  assert.equal(measurement.active(), false);

  assert.deepEqual(calls, ['measure-start', 'measure-stop']);
});

test('measurement history uses Ctrl+Z and Ctrl+Shift+Z only while active', () => {
  const inactive = makeController();
  const ignored = keyEvent('z', { ctrlKey: true });
  inactive.controller.onKeyDown(ignored);
  assert.equal(ignored.prevented, 0);
  assert.deepEqual(inactive.calls, []);

  const { controller, calls } = makeController({ measurementActive: true });
  const undo = keyEvent('z', { ctrlKey: true });
  const redo = keyEvent('z', { ctrlKey: true, shiftKey: true });
  controller.onKeyDown(undo);
  controller.onKeyDown(redo);
  controller.pressKey('z');
  controller.pressKey('Z');

  assert.equal(undo.prevented, 1);
  assert.equal(redo.prevented, 1);
  assert.deepEqual(calls, ['measure-undo', 'measure-redo', 'measure-undo', 'measure-redo']);
});

test('f5-blocked notifies user even while editing and 3 toggles 3D only outside edit mode', () => {
  const normal = makeController();
  normal.controller.pressKey('3');
  normal.controller.pressKey('f5-blocked');
  assert.deepEqual(normal.calls, ['3d', 'reload-blocked']);

  const editing = makeController({ editorActive: true });
  editing.controller.pressKey('3');
  editing.controller.pressKey('f5-blocked');
  editing.controller.pressKey('edit-guard-blocked');
  editing.controller.pressKey('ctrl+s');
  for (const blocked of ['h', 'j', 'k', ']', 'p', 'l', 'm', 't', 's']) {
    editing.controller.pressKey(blocked);
  }
  const pEvent = keyEvent('p');
  editing.controller.onKeyDown(pEvent);
  assert.equal(pEvent.prevented, 0);
  assert.deepEqual(editing.calls, ['reload-blocked', 'edit-guard-blocked', 'editor-save']);
});

test('Esc cascades through overlays and tools in priority order, and Enter toggles active playback', () => {
  const calls = [];
  let photoOpen = true;
  let recapOpen = true;
  let paletteOpen = true;
  let editorActive = true;
  let measureActive = true;
  let layersOpen = true;
  let toolboxOpen = true;
  let playbackActive = true;

  const controller = createKeyboardController({
    LAYERS: { road: {}, none: {} },
    photoViewer: {
      isOpen: () => photoOpen,
      hide: () => { photoOpen = false; calls.push('photo-hide'); },
    },
    waypointController: { hasControl: () => false, toggle: () => {}, stepByKey: () => {} },
    recap: () => ({
      isOpen: () => recapOpen,
      handleEscape: () => { recapOpen = false; calls.push('recap-esc'); return true; },
    }),
    commandPalette: () => ({
      isOpen: () => paletteOpen,
      close: () => { paletteOpen = false; calls.push('palette-close'); },
    }),
    editor: () => ({
      isActive: () => editorActive,
      requestExit: () => { editorActive = false; calls.push('editor-exit'); },
    }),
    measurement: () => ({
      active: () => measureActive,
      stop: () => { measureActive = false; calls.push('measure-stop'); },
    }),
    layerSwitch: () => ({
      isOpen: () => layersOpen,
      close: () => { layersOpen = false; calls.push('layers-close'); },
    }),
    toolbox: () => ({
      isOpen: () => toolboxOpen,
      close: () => { toolboxOpen = false; calls.push('toolbox-close'); },
    }),
    playback: () => ({
      isActive: () => playbackActive,
      toggle: () => { calls.push('playback-toggle'); },
      stop: () => { playbackActive = false; calls.push('playback-stop'); },
    }),
  });

  // 1. Photo -> 2. Recap -> 3. Palette -> 4. Layers (while editing) -> 5. Editor -> 6. Measure -> 7. Toolbox
  for (let i = 0; i < 7; i += 1) controller.pressKey('escape');
  // Enter toggles playback while active
  controller.pressKey('enter');
  // 8. Playback stop -> 9. Clean map no-op
  controller.pressKey('escape');
  controller.pressKey('escape');
  controller.pressKey('enter');

  assert.deepEqual(calls, [
    'photo-hide',
    'recap-esc',
    'palette-close',
    'layers-close',
    'editor-exit',
    'measure-stop',
    'toolbox-close',
    'playback-toggle',
    'playback-stop',
  ]);
});

test('IME composing Escape and Enter keydown events are ignored while editing or command palette is open', () => {
  const calls = [];
  let paletteOpen = true;
  const controller = createKeyboardController({
    LAYERS: { road: {}, none: {} },
    photoViewer: { isOpen: () => false },
    waypointController: { hasControl: () => false, toggle: () => {}, stepByKey: () => {} },
    commandPalette: () => ({
      isOpen: () => paletteOpen,
      close: () => { paletteOpen = false; calls.push('palette-close'); },
    }),
    editor: () => ({
      isActive: () => true,
      requestExit: () => calls.push('editor-exit'),
    }),
    playback: () => ({
      isActive: () => true,
      toggle: () => calls.push('playback-toggle'),
      stop: () => calls.push('playback-stop'),
    }),
  });

  const composingEscPalette = keyEvent('Escape', { isComposing: true });
  const keyCode229EscPalette = keyEvent('Escape', { keyCode: 229 });
  controller.onKeyDown(composingEscPalette);
  controller.onKeyDown(keyCode229EscPalette);
  assert.equal(composingEscPalette.prevented, 0);
  assert.equal(keyCode229EscPalette.prevented, 0);
  assert.equal(paletteOpen, true);

  paletteOpen = false;
  const composingEscEditor = keyEvent('Escape', { isComposing: true });
  const keyCode229EscEditor = keyEvent('Escape', { keyCode: 229 });
  const composingEnter = keyEvent('Enter', { isComposing: true });
  controller.onKeyDown(composingEscEditor);
  controller.onKeyDown(keyCode229EscEditor);
  controller.onKeyDown(composingEnter);
  assert.equal(composingEscEditor.prevented, 0);
  assert.equal(keyCode229EscEditor.prevented, 0);
  assert.equal(composingEnter.prevented, 0);
  assert.deepEqual(calls, []);
});

test('keyboard +, = and - trigger zoomIn/zoomOut, throttle repeats, and respect overlays/inputs', () => {
  const { controller, calls } = makeController();
  for (const ev of [keyEvent('+'), keyEvent('='), keyEvent('-')]) {
    controller.onKeyDown(ev);
    assert.equal(ev.prevented, 1, ev.key);
  }
  assert.deepEqual(calls, ['zoom-in', 'zoom-in', 'zoom-out']);

  // Immediate key-repeat is swallowed and throttled.
  const repeated = keyEvent('+', { repeat: true });
  controller.onKeyDown(repeated);
  assert.equal(repeated.prevented, 1);
  assert.deepEqual(calls, ['zoom-in', 'zoom-in', 'zoom-out']);

  const editable = { closest: (selector) => selector.includes('input') };
  const editPlus = keyEvent('+', { target: editable });
  controller.onKeyDown(editPlus);
  assert.equal(editPlus.prevented, 0);

  const photo = makeController({ photoOpen: true });
  const photoPlus = keyEvent('+');
  photo.controller.onKeyDown(photoPlus);
  assert.equal(photoPlus.prevented, 0);
  assert.deepEqual(photo.calls, []);

  // Recap and command palette overlays must not have +/- prevented or forwarded.
  const overlayCalls = [];
  const overlayCtrl = createKeyboardController({
    LAYERS: { road: {}, none: {} },
    photoViewer: { isOpen: () => false },
    waypointController: { hasControl: () => false, toggle: () => {}, stepByKey: () => {} },
    recap: () => ({ isOpen: () => true }),
    zoomIn: () => overlayCalls.push('zoom-in'),
    zoomOut: () => overlayCalls.push('zoom-out'),
  });
  const recapPlus = keyEvent('+');
  overlayCtrl.onKeyDown(recapPlus);
  assert.equal(recapPlus.prevented, 0);
  assert.deepEqual(overlayCalls, []);
});
