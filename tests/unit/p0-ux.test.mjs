import test from 'node:test';
import assert from 'node:assert/strict';

import { fuzzyScore } from '../../viewer/command-palette.js';
import { matchRegionalPreset } from '../../viewer/regional-presets.js';
import { createKeyboardController } from '../../viewer/keyboard-controller.js';

test('fuzzyScore ranks exact prefix above substring and subsequence', () => {
  const prefix = fuzzyScore('osm', 'OSM Standard');
  const sub = fuzzyScore('osm', 'Taiwan OSM Topo');
  const seq = fuzzyScore('osm', 'OpenStreetMap');
  const miss = fuzzyScore('xyz', 'OpenStreetMap');
  assert.ok(prefix > sub);
  assert.ok(sub > seq);
  assert.ok(seq > 0);
  assert.equal(miss, -1);
});

test('fuzzyScore supports multi-token matching', () => {
  assert.ok(fuzzyScore('3d 地形', '切换 3D 立体地形') > 0);
  assert.equal(fuzzyScore('3d 水源', '切换 3D 立体地形'), -1);
});

test('matchRegionalPreset matches specific regions accurately and returns null outside covered bounds', () => {
  assert.equal(matchRegionalPreset(22.28, 114.16)?.preset.id, 'hk-landsd');
  assert.equal(matchRegionalPreset(23.47, 120.95)?.preset.id, 'rudy');
  assert.equal(matchRegionalPreset(35.36, 138.73)?.preset.id, 'gsi');
  assert.equal(matchRegionalPreset(46.55, 7.98)?.preset.id, 'swisstopo');
  assert.equal(matchRegionalPreset(47.26, 11.39)?.preset.id, 'at-basemap');
  assert.equal(matchRegionalPreset(37.74, -119.59)?.preset.id, 'usgs');
  assert.equal(matchRegionalPreset(31.2, 115.7), null);
});

test('keyboard controller handles Ctrl+K, Escape, and editor 1-6 / [ hotkeys', () => {
  let paletteOpen = false;
  let editorActive = false;
  let selectedTool = -1;
  let drawerToggled = 0;

  const ctrl = createKeyboardController({
    LAYERS: {},
    photoViewer: { isOpen: () => false },
    waypointController: { hasControl: () => false, stepByKey: () => {} },
    commandPalette: () => ({
      isOpen: () => paletteOpen,
      toggle: () => { paletteOpen = !paletteOpen; },
      close: () => { paletteOpen = false; },
    }),
    editor: () => ({
      isActive: () => editorActive,
      undo: () => {},
      redo: () => {},
      save: () => {},
      selectToolByIndex: (idx) => { selectedTool = idx; },
      toggleDrawer: () => { drawerToggled += 1; },
    }),
    fit: () => {},
    toggleChrome: () => {},
  });

  ctrl.pressKey('ctrl+k');
  assert.equal(paletteOpen, true);
  ctrl.pressKey('escape');
  assert.equal(paletteOpen, false);

  editorActive = true;
  ctrl.pressKey('4');
  assert.equal(selectedTool, 3);
  ctrl.pressKey('[');
  assert.equal(drawerToggled, 1);
});
