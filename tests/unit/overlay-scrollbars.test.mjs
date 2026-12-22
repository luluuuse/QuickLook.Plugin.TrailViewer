import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyWheelInput,
  computeOverlayThumbMetrics,
  installOverlayScrollbars,
  stepSmoothScroll,
} from '../../viewer/overlay-scrollbars.js';

test('computeOverlayThumbMetrics clamps small-container thumbs to [28px, 65%] and large-container thumbs to [32px, 85%]', () => {
  // Non-scrollable returns scrollable: false
  assert.deepEqual(
    computeOverlayThumbMetrics({ contentSize: 200, viewSize: 200, trackLength: 196, scrollOffset: 0 }),
    { scrollable: false, thumbLength: 0, thumbOffset: 0 },
  );

  // Small menu container (track <= 360px): nearly-full content still clamped to <= 65%
  const smallMax = computeOverlayThumbMetrics({
    contentSize: 260,
    viewSize: 240,
    trackLength: 240,
    scrollOffset: 20,
  });
  assert.equal(smallMax.scrollable, true);
  assert.equal(smallMax.thumbLength, Math.round(240 * 0.65));
  assert.equal(smallMax.thumbOffset, 240 - smallMax.thumbLength);

  // Small menu container with huge content retains 28px minimum thumb
  const smallMin = computeOverlayThumbMetrics({
    contentSize: 20000,
    viewSize: 200,
    trackLength: 200,
    scrollOffset: 0,
  });
  assert.equal(smallMin.scrollable, true);
  assert.equal(smallMin.thumbLength, 28);
  assert.equal(smallMin.thumbOffset, 0);

  // Large container (track > 360px): clamps to [32px, 85%]
  const largeMax = computeOverlayThumbMetrics({
    contentSize: 620,
    viewSize: 600,
    trackLength: 600,
    scrollOffset: 10,
  });
  assert.equal(largeMax.scrollable, true);
  assert.equal(largeMax.thumbLength, Math.round(600 * 0.85));
  assert.equal(largeMax.thumbOffset, Math.round(0.5 * (600 - largeMax.thumbLength)));
});

test('classifyWheelInput distinguishes stepped mouse wheel from smooth trackpad gestures', () => {
  assert.equal(classifyWheelInput({ deltaY: 100, deltaX: 0, deltaMode: 0 }), 'mouse');
  assert.equal(classifyWheelInput({ deltaY: 3, deltaX: 0, deltaMode: 1 }), 'mouse');
  assert.equal(classifyWheelInput({ deltaY: 12, deltaX: 0, deltaMode: 0 }), 'trackpad');
  assert.equal(classifyWheelInput({ deltaY: 0, deltaX: 16, deltaMode: 0 }), 'trackpad');
  assert.equal(classifyWheelInput({ deltaY: 0, deltaX: 0, deltaMode: 0 }), 'unknown');
});

test('stepSmoothScroll converges exponentially and snaps cleanly within 0.5px', () => {
  let pos = 0;
  const target = 200;
  let steps = 0;
  let done = false;
  while (!done && steps < 120) {
    const res = stepSmoothScroll(pos, target, 0.016);
    assert.ok(res.value > pos && res.value <= target);
    pos = res.value;
    done = res.done;
    steps += 1;
  }
  assert.equal(done, true);
  assert.equal(pos, target);
  assert.ok(steps > 5 && steps < 45);
});

test('installOverlayScrollbars ignores internal layer mutations and cleans up drag/rAF state on destroy', () => {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevNode = globalThis.Node;
  const prevElement = globalThis.Element;
  const prevHTMLElement = globalThis.HTMLElement;
  const prevMO = globalThis.MutationObserver;
  const prevRAF = globalThis.requestAnimationFrame;
  const prevCAF = globalThis.cancelAnimationFrame;

  class FakeClassList {
    constructor() { this.set = new Set(); }
    add(...cls) { cls.forEach((c) => this.set.add(c)); }
    remove(...cls) { cls.forEach((c) => this.set.delete(c)); }
    toggle(c, force) {
      const next = force === undefined ? !this.set.has(c) : Boolean(force);
      if (next) this.set.add(c); else this.set.delete(c);
      return next;
    }
    contains(c) { return this.set.has(c); }
  }

  class FakeNode {
    constructor(tagName = 'DIV') {
      this.tagName = tagName;
      this.children = [];
      this.parentElement = null;
      this.isConnected = true;
      this.classList = new FakeClassList();
      this.style = {};
      this.listeners = new Map();
    }
    set className(v) {
      this.classList = new FakeClassList();
      String(v || '').split(/\s+/).filter(Boolean).forEach((c) => this.classList.add(c));
    }
    get className() { return [...this.classList.set].join(' '); }
    setAttribute() {}
    append(...nodes) {
      for (const n of nodes) {
        n.parentElement = this;
        this.children.push(n);
      }
    }
    remove() {
      this.isConnected = false;
      if (this.parentElement) {
        this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
        this.parentElement = null;
      }
    }
    contains(target) {
      let cur = target;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    querySelectorAll() { return []; }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
  }

  const winListeners = new Map();
  const docListeners = new Map();
  let moCallback = null;
  let moDisconnected = false;
  let rafSeq = 0;
  const cancelledRafs = [];
  let queryAllCalls = 0;

  try {
    globalThis.Node = /** @type {any} */ (FakeNode);
    globalThis.Element = /** @type {any} */ (FakeNode);
    globalThis.HTMLElement = /** @type {any} */ (FakeNode);
    globalThis.requestAnimationFrame = () => {
      rafSeq += 1;
      return rafSeq;
    };
    globalThis.cancelAnimationFrame = (id) => {
      cancelledRafs.push(id);
    };
    globalThis.MutationObserver = /** @type {any} */ (class {
      constructor(cb) { moCallback = cb; }
      observe() {}
      disconnect() { moDisconnected = true; }
    });

    const body = new FakeNode('BODY');
    globalThis.document = /** @type {any} */ ({
      body,
      documentElement: new FakeNode('HTML'),
      createElement: (tag) => new FakeNode(String(tag).toUpperCase()),
      querySelectorAll: () => {
        queryAllCalls += 1;
        return [];
      },
      addEventListener: (t, fn) => {
        if (!docListeners.has(t)) docListeners.set(t, new Set());
        docListeners.get(t).add(fn);
      },
      removeEventListener: (t, fn) => { docListeners.get(t)?.delete(fn); },
    });
    globalThis.window = /** @type {any} */ ({
      innerWidth: 1280,
      innerHeight: 800,
      matchMedia: () => ({ matches: false }),
      getComputedStyle: () => ({ overflowY: 'visible', overflowX: 'visible', display: 'block', visibility: 'visible', opacity: '1' }),
      addEventListener: (t, fn) => {
        if (!winListeners.has(t)) winListeners.set(t, new Set());
        winListeners.get(t).add(fn);
      },
      removeEventListener: (t, fn) => { winListeners.get(t)?.delete(fn); },
    });

    const ctrl = installOverlayScrollbars();
    const layer = body.children[0];
    assert.ok(layer && layer.classList.contains('osb-layer'));
    assert.ok(winListeners.get('blur')?.size === 1);

    // Internal mutations inside .osb-layer must NOT trigger a rescan
    const childInsideLayer = new FakeNode('DIV');
    layer.append(childInsideLayer);
    const beforeCalls = queryAllCalls;
    moCallback?.([{ type: 'attributes', target: childInsideLayer, addedNodes: [] }]);
    assert.equal(queryAllCalls, beforeCalls);

    // Schedule a rAF sync via resize and simulate dragging class on body before destroy()
    body.classList.add('osb-dragging');
    for (const fn of winListeners.get('resize') || []) fn();
    assert.ok(rafSeq >= 1);

    ctrl.destroy();
    assert.equal(moDisconnected, true);
    assert.equal(body.classList.contains('osb-dragging'), false);
    assert.ok(cancelledRafs.includes(rafSeq));
    assert.equal(layer.isConnected, false);
    assert.equal(winListeners.get('blur')?.size || 0, 0);
  } finally {
    globalThis.window = prevWindow;
    globalThis.document = prevDocument;
    globalThis.Node = prevNode;
    globalThis.Element = prevElement;
    globalThis.HTMLElement = prevHTMLElement;
    globalThis.MutationObserver = prevMO;
    globalThis.requestAnimationFrame = prevRAF;
    globalThis.cancelAnimationFrame = prevCAF;
  }
});
