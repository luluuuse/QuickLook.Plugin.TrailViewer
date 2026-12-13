import test from 'node:test';
import assert from 'node:assert/strict';

import { createCommandPalette, fuzzyScore } from '../../viewer/command-palette.js';
import { buildPaletteCommands } from '../../viewer/palette-commands.js';
import { describe3DBaseLayer } from '../../viewer/view-3d-controller.js';
import { matchRegionalPreset } from '../../viewer/regional-presets.js';
import { tryFastParseGpx } from '../../viewer/gpx.js';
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
  assert.equal(matchRegionalPreset(47.61, -122.33)?.preset.id, 'usgs');
  assert.equal(matchRegionalPreset(49.28, -123.12)?.preset.id, 'ca-nrcan');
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

test('keyboard controller ignores Escape while IME is composing in open command palette', () => {
  let paletteOpen = true;
  let closed = 0;
  const ctrl = createKeyboardController({
    LAYERS: {},
    photoViewer: { isOpen: () => false },
    waypointController: { hasControl: () => false, stepByKey: () => {} },
    commandPalette: () => ({
      isOpen: () => paletteOpen,
      toggle: () => { paletteOpen = !paletteOpen; },
      close: () => {
        paletteOpen = false;
        closed += 1;
      },
    }),
    fit: () => {},
    toggleChrome: () => {},
  });

  ctrl.onKeyDown({ key: 'Escape', isComposing: true, keyCode: 27, preventDefault: () => {} });
  assert.equal(paletteOpen, true);
  assert.equal(closed, 0);

  ctrl.onKeyDown({ key: 'Escape', isComposing: false, keyCode: 229, preventDefault: () => {} });
  assert.equal(paletteOpen, true);
  assert.equal(closed, 0);

  ctrl.onKeyDown({ key: 'Escape', isComposing: false, keyCode: 27, preventDefault: () => {} });
  assert.equal(paletteOpen, false);
  assert.equal(closed, 1);
});

test('command palette guards IME Enter/Escape and cleans up DOM on destroy()', () => {
  class FakeSvgElement {}
  class FakeHtmlElement {}
  const makeNode = (tag, className = '', text = '') => {
    const classes = new Set((className || '').split(/\s+/).filter(Boolean));
    const listeners = new Map();
    const attrs = new Map();
    const node = String(tag).toLowerCase() === 'svg' ? new FakeSvgElement() : {};
    Object.assign(node, {
      tagName: String(tag).toUpperCase(),
      className: className || '',
      classList: {
        add: (...names) => names.forEach((n) => classes.add(n)),
        remove: (...names) => names.forEach((n) => classes.delete(n)),
        toggle: (n, force) => {
          if (force === undefined ? !classes.has(n) : Boolean(force)) classes.add(n);
          else classes.delete(n);
        },
        contains: (n) => classes.has(n),
      },
      children: [],
      parentNode: null,
      hidden: false,
      value: '',
      textContent: text || '',
      dataset: {},
      content: {
        get firstElementChild() {
          return makeNode('svg');
        },
      },
      cloneNode() {
        return makeNode(tag, className, text);
      },
      append(...items) {
        for (const item of items) {
          if (!item) continue;
          if (item.isFragment) {
            for (const child of item.children) {
              child.parentNode = node;
              node.children.push(child);
            }
          } else {
            item.parentNode = node;
            node.children.push(item);
          }
        }
      },
      replaceChildren(...items) {
        node.children = [];
        node.append(...items);
      },
      remove() {
        if (!node.parentNode) return;
        node.parentNode.children = node.parentNode.children.filter((c) => c !== node);
        node.parentNode = null;
      },
      setAttribute(name, val) {
        attrs.set(name, String(val));
      },
      getAttribute(name) {
        return attrs.get(name) ?? null;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const list = listeners.get(type);
        if (list) listeners.set(type, list.filter((f) => f !== fn));
      },
      dispatch(type, event) {
        for (const fn of listeners.get(type) || []) fn(event);
      },
      querySelectorAll(selector) {
        const cls = selector.startsWith('.') ? selector.slice(1) : '';
        const out = [];
        const walk = (n) => {
          for (const child of n.children || []) {
            if (cls && child.classList?.contains(cls)) out.push(child);
            walk(child);
          }
        };
        walk(node);
        return out;
      },
      focus() {
        globalThis.document.activeElement = node;
      },
      select() {},
      scrollIntoView() {},
      contains(target) {
        if (target === node) return true;
        return node.children.some((c) => c.contains?.(target));
      },
    });
    Object.defineProperty(node, 'childElementCount', {
      get: () => node.children.length,
    });
    return node;
  };

  const prevDoc = globalThis.document;
  const prevSvg = globalThis.SVGElement;
  const prevHtml = globalThis.HTMLElement;
  const prevRaf = globalThis.requestAnimationFrame;
  const body = makeNode('body');
  globalThis.SVGElement = FakeSvgElement;
  globalThis.HTMLElement = FakeHtmlElement;
  globalThis.requestAnimationFrame = (fn) => {
    fn(0);
    return 0;
  };
  globalThis.document = {
    body,
    activeElement: null,
    createElement: (tag) => makeNode(tag),
    createElementNS: (_ns, tag) => makeNode(tag),
    createDocumentFragment: () => ({ isFragment: true, children: [], append(...items) { this.children.push(...items); } }),
    querySelector: (selector) => body.querySelectorAll(selector)[0] ?? null,
    addEventListener: () => {},
    removeEventListener: () => {},
  };

  try {
    let executed = 0;
    const palette = createCommandPalette({
      el: (tag, className, text) => makeNode(tag, className, text),
      t: (key) => key,
      getCommands: () => [{ id: 'cmd.test', group: 'Test', label: 'Run Test', run: () => { executed += 1; } }],
    });

    palette.open();
    assert.equal(palette.isOpen(), true);
    const backdrop = globalThis.document.querySelector('.command-palette-backdrop');
    const dialog = globalThis.document.querySelector('.command-palette');
    assert.ok(backdrop);
    assert.ok(dialog);

    // Composing Enter / Escape must neither execute nor close.
    dialog.dispatch('keydown', { key: 'Enter', isComposing: true, keyCode: 13, preventDefault() {}, stopPropagation() {} });
    dialog.dispatch('keydown', { key: 'Escape', isComposing: true, keyCode: 27, preventDefault() {}, stopPropagation() {} });
    dialog.dispatch('keydown', { key: 'Enter', isComposing: false, keyCode: 229, preventDefault() {}, stopPropagation() {} });
    assert.equal(executed, 0);
    assert.equal(palette.isOpen(), true);

    // Non-composing Enter executes and closes.
    dialog.dispatch('keydown', { key: 'Enter', isComposing: false, keyCode: 13, preventDefault() {}, stopPropagation() {} });
    assert.equal(executed, 1);
    assert.equal(palette.isOpen(), false);

    // Re-open, non-composing Escape closes.
    palette.open();
    dialog.dispatch('keydown', { key: 'Escape', isComposing: false, keyCode: 27, preventDefault() {}, stopPropagation() {} });
    assert.equal(palette.isOpen(), false);

    // Destroy removes backdrop DOM cleanly.
    palette.open();
    palette.destroy();
    assert.equal(palette.isOpen(), false);
    assert.equal(globalThis.document.querySelector('.command-palette-backdrop'), null);
  } finally {
    globalThis.document = prevDoc;
    globalThis.SVGElement = prevSvg;
    globalThis.HTMLElement = prevHtml;
    globalThis.requestAnimationFrame = prevRaf;
  }
});

test('buildPaletteCommands builds preview/editor groups, shortcuts, active states, and caps waypoints at 50', () => {
  const t = (key) => key;
  const switcher = {
    current: () => 'road.osm',
    toggleNoMap: () => {},
    select: () => {},
    listProviders: () => [
      { key: 'road.osm', category: 'road', provider: { label: 'layer.osm' } },
      { key: 'custom.my', category: 'custom', provider: { custom: { name: 'My Topo' } } },
    ],
    activeOverlays: () => new Set(['hiking']),
    toggleOverlay: () => {},
  };
  const stops = Array.from({ length: 60 }, (_, idx) => ({
    point: { name: `Camp ${idx + 1}`, description: '' },
    along: (idx + 1) * 1000,
  }));
  const previewItems = buildPaletteCommands({
    t,
    isEditing: false,
    is3DActive: true,
    switcher,
    mapOverlays: [{ id: 'hiking', labelKey: 'overlay.hiking' }],
    activeProfile: { toggleCollapsed: () => {} },
    waypointController: {
      hasControl: () => true,
      hasOverview: () => true,
      stops: () => stops,
      visible: () => true,
      show: () => {},
      select: () => {},
      toggle: () => {},
      openOverview: () => {},
    },
    gpx: { network: false },
    themes: ['slate', 'swiss'],
    currentTheme: 'swiss',
    isImperial: true,
    lang: 'zh',
  });

  const toggle3d = previewItems.find((item) => item.id === 'action.toggle3d');
  assert.equal(toggle3d?.shortcut, '3');
  assert.equal(toggle3d?.active, true);
  assert.equal(previewItems.find((item) => item.id === 'action.edit')?.group, 'palette.group.actions');
  assert.equal(previewItems.find((item) => item.id === 'layer.road.osm')?.active, true);
  assert.equal(previewItems.find((item) => item.id === 'overlay.hiking')?.badge, 'palette.overlayOn');
  assert.equal(previewItems.find((item) => item.id === 'theme.swiss')?.active, true);
  assert.equal(previewItems.filter((item) => item.id.startsWith('waypoint.')).length, 50);

  const editorItems = buildPaletteCommands({
    t,
    isEditing: true,
    editorShell: {
      listTools: () => [{ id: 'crop', label: 'Crop', index: 0, active: true }],
      selectToolByIndex: () => {},
      toggleDrawer: () => {},
      triggerSave: () => {},
    },
    editorStore: { undo: () => {}, redo: () => {} },
    switcher,
    themes: ['slate'],
    currentTheme: 'slate',
  });
  assert.equal(editorItems.find((item) => item.id === 'editor.tool.crop')?.shortcut, '1');
  assert.equal(editorItems.find((item) => item.id === 'editor.save')?.shortcut, 'Ctrl+S');
  assert.equal(editorItems.some((item) => item.id.startsWith('waypoint.')), false);
});

test('describe3DBaseLayer strips HTML attribution and handles no-map mode', () => {
  const t = (key) => key;
  const noMap = describe3DBaseLayer({ key: 'none' }, t);
  assert.equal(noMap.shortName, 'layer.none');
  assert.match(noMap.fullAttrib, /AWS Terrarium DEM/);

  const osm = describe3DBaseLayer({
    key: 'road.osm',
    provider: {
      label: 'layer.osm',
      options: { attribution: '&copy; <a href="https://osm.org">OpenStreetMap</a>' },
    },
    overlays: [{ options: { attribution: '&copy; Waymarked Trails' } }],
  }, t);
  assert.equal(osm.shortName, 'layer.osm');
  assert.equal(osm.fullAttrib, 'MapLibre GL · © OpenStreetMap · © Waymarked Trails · AWS Terrarium DEM');
});

test('tryFastParseGpx skips small inputs and falls back on comments or complex trkpt', () => {
  assert.equal(tryFastParseGpx('<gpx><trk><trkseg><trkpt lat="30" lon="114"/></trkseg></trk></gpx>'), null);

  const pts = [];
  for (let i = 0; i < 2500; i += 1) {
    pts.push(`<trkpt lat="${(30 + i * 0.0001).toFixed(5)}" lon="114.30000"><ele>${100 + (i % 50)}</ele><time>2026-01-01T00:00:00Z</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>142</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions></trkpt>`);
  }
  const bigWithComment = `<gpx version="1.1"><!-- comment --><trk><name>Big</name><trkseg>${pts.join('')}</trkseg></trk></gpx>`;
  assert.equal(tryFastParseGpx(bigWithComment), null);

  const bigTruncated = `<gpx version="1.1"><trk><name>Big</name><trkseg>${pts.join('')}</trkseg>`;
  assert.equal(tryFastParseGpx(bigTruncated), null);
});
