import { createFocusTrap } from './focus.js';
import { FEET_PER_METER, isImperial } from './format.js';
import { iconElement, setIcon } from './icons.js';
import { isMobilePlatform } from './mobile-compat.js';
import { openExternal } from './weather.js';

const ZOOM_LEVELS = [
  0.05, 0.067, 0.1, 0.125, 0.167, 0.2, 0.25, 0.333, 0.4, 0.5, 0.667, 0.75,
  1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5, 6, 8,
];
const SCALE_EPSILON = 0.0005;

/**
 * Full-window photo viewer. Dependencies are passed in so this module owns its DOM and focus lifecycle
 * without importing the whole map application.
 */
export function createPhotoViewer({
  el,
  formatters,
  formatCoord,
  t,
  onNavigate = /** @type {((delta: number) => void) | null} */ (null),
  getStopPosition = /** @type {((point: any) => { position: number, total: number } | null) | null} */ (null),
}) {
  let root = null;
  let stage = null;
  let img = null;
  let status = null;
  let statusKind = '';
  let caption = null;
  let meta = null;
  let counter = null;
  let zoomOutput = null;
  let closeButton = null;
  let strip = null;
  const thumbButtons = [];
  const stepButtons = [];
  let list = [];
  let index = 0;
  let shownPoint = null;
  let token = 0;
  let trap = null;
  let baseScale = 0;
  let viewScale = 0;
  let fitMode = true;
  let panX = 0;
  let panY = 0;
  let drag = null;
  const activeTouches = new Map();
  let pinchState = null;
  let swipeState = null;
  let lastTap = { time: 0, x: 0, y: 0 };
  let singleTapTimer = 0;
  let suppressNextStageClick = false;
  let wheelDelta = 0;
  let wheelReset = 0;
  let layoutFrame = 0;
  let resizeObserver = null;
  let resizeLifecycle = null;
  let preloader = null;
  let sourceEl = null;
  let pendingOpenFlip = false;
  let closing = false;
  let activeAnim = null;

  function prefersReducedMotion() {
    if (document.documentElement.classList.contains('is-window-resizing')) return true;
    return typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function measureVisibleRect(node) {
    if (!node || !node.isConnected || typeof node.getBoundingClientRect !== 'function') return null;
    const rect = node.getBoundingClientRect();
    if (rect.width < 8 || rect.height < 8) return null;
    if (rect.bottom <= 0 || rect.top >= window.innerHeight || rect.right <= 0 || rect.left >= window.innerWidth) {
      return null;
    }
    return rect;
  }

  function computeFlipKeyframe(thumbRect, fullRect, thumbRadius = 12) {
    const dx = (thumbRect.left + thumbRect.width / 2) - (fullRect.left + fullRect.width / 2);
    const dy = (thumbRect.top + thumbRect.height / 2) - (fullRect.top + fullRect.height / 2);
    const fullW = Math.max(1, fullRect.width);
    const fullH = Math.max(1, fullRect.height);
    const scale = Math.max(0.05, Math.max(thumbRect.width / fullW, thumbRect.height / fullH));
    const cropX = Math.max(0, (fullW - thumbRect.width / scale) / 2);
    const cropY = Math.max(0, (fullH - thumbRect.height / scale) / 2);
    const radius = Math.min(Math.min(fullW, fullH) / 2, thumbRadius / scale);
    return {
      transform: `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${scale.toFixed(4)})`,
      clipPath: `inset(${cropY.toFixed(1)}px ${cropX.toFixed(1)}px ${cropY.toFixed(1)}px ${cropX.toFixed(1)}px round ${radius.toFixed(1)}px)`,
    };
  }

  function thumbCornerRadius(node) {
    if (!node || typeof getComputedStyle !== 'function') return 12;
    const parsed = parseFloat(getComputedStyle(node).borderTopLeftRadius);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 12;
  }

  function cancelActiveAnimation() {
    if (!activeAnim) return;
    const anim = activeAnim;
    activeAnim = null;
    try { anim.cancel(); } catch { /* ignore */ }
  }

  function build() {
    root = el('div', 'photo-viewer');
    root.hidden = true;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    trap = createFocusTrap(root, () => document.getElementById('map')?.focus({ preventScroll: true }));

    const bar = el('div', 'photo-bar');
    const titles = el('div', 'photo-titles');
    caption = el('strong', null, '');
    caption.id = 'photo-caption';
    root.setAttribute('aria-labelledby', caption.id);
    meta = el('div', 'photo-meta');
    titles.append(caption, meta);
    counter = el('div', 'photo-counter');
    zoomOutput = el('button', 'photo-zoom', '100%');
    zoomOutput.type = 'button';
    zoomOutput.hidden = true;
    zoomOutput.setAttribute('aria-live', 'polite');
    zoomOutput.addEventListener('click', resetToFit);
    const close = el('button', 'photo-close');
    close.type = 'button';
    setIcon(close, 'close');
    close.title = t('photo.close');
    close.setAttribute('aria-label', t('photo.close'));
    close.addEventListener('click', (event) => {
      event.stopPropagation();
      hide();
    });
    closeButton = close;
    bar.append(titles, counter, zoomOutput, close);

    stage = el('div', 'photo-stage');
    img = el('img', 'photo-image');
    img.alt = '';
    img.decoding = 'async';
    img.fetchPriority = 'high';
    img.referrerPolicy = 'no-referrer';
    img.addEventListener('click', (event) => event.stopPropagation());
    stage.addEventListener('pointerdown', (event) => {
      if (event.target.closest?.('button')) return;
      if (event.pointerType === 'touch') {
        if (img.hidden) return;
        activeTouches.set(event.pointerId, { x: event.clientX, y: event.clientY });
        try { stage.setPointerCapture(event.pointerId); } catch { /* ignore */ }
        if (activeTouches.size === 2) {
          swipeState = null;
          drag = null;
          const pts = Array.from(activeTouches.values());
          const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
          pinchState = {
            startDist: dist,
            startScale: viewScale || baseScale || 1,
            midX: (pts[0].x + pts[1].x) / 2,
            midY: (pts[0].y + pts[1].y) / 2,
            panX,
            panY,
          };
          img.style.transition = '';
          root.style.backgroundColor = '';
          return;
        }
        if (activeTouches.size === 1) {
          pinchState = null;
          if (viewScale > baseScale + SCALE_EPSILON) {
            drag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, panX, panY, moved: false };
            img.classList.add('dragging');
          } else {
            swipeState = {
              pointerId: event.pointerId,
              startX: event.clientX,
              startY: event.clientY,
              lastX: event.clientX,
              lastY: event.clientY,
              startTime: Date.now(),
              axis: '',
            };
          }
        }
        return;
      }
      if (event.button !== 0 || viewScale <= baseScale + SCALE_EPSILON) return;
      if (event.target !== img) return;
      drag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, panX, panY, moved: false };
      img.setPointerCapture(event.pointerId);
      img.classList.add('dragging');
      event.preventDefault();
    });
    stage.addEventListener('pointermove', (event) => {
      if (event.pointerType === 'touch' && activeTouches.has(event.pointerId)) {
        activeTouches.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (pinchState && activeTouches.size === 2 && baseScale > 0) {
          const pts = Array.from(activeTouches.values());
          const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
          const midX = (pts[0].x + pts[1].x) / 2;
          const midY = (pts[0].y + pts[1].y) / 2;
          const maxScale = Math.max(4, baseScale * 4);
          const nextScale = Math.max(baseScale, Math.min(maxScale, pinchState.startScale * (dist / pinchState.startDist)));
          const rect = stage.getBoundingClientRect();
          const cx = rect.left + rect.width / 2;
          const cy = rect.top + rect.height / 2;
          const ratio = nextScale / pinchState.startScale;
          viewScale = nextScale;
          fitMode = nextScale <= baseScale + SCALE_EPSILON;
          panX = pinchState.panX * ratio + (pinchState.midX - cx) * (1 - ratio) + (midX - pinchState.midX);
          panY = pinchState.panY * ratio + (pinchState.midY - cy) * (1 - ratio) + (midY - pinchState.midY);
          clampPan();
          applyTransform();
          paintZoom();
          return;
        }
        if (swipeState && swipeState.pointerId === event.pointerId) {
          const dx = event.clientX - swipeState.startX;
          const dy = event.clientY - swipeState.startY;
          swipeState.lastX = event.clientX;
          swipeState.lastY = event.clientY;
          if (!swipeState.axis && Math.hypot(dx, dy) > 10) {
            swipeState.axis = Math.abs(dx) >= Math.abs(dy) ? 'x' : (dy > 0 ? 'y' : 'none');
          }
          if (swipeState.axis === 'x') {
            img.style.transition = 'none';
            img.style.transform = `translate3d(${dx.toFixed(1)}px, 0, 0)`;
          } else if (swipeState.axis === 'y' && dy > 0) {
            const fade = Math.max(0.18, 0.78 * (1 - Math.min(1, dy / 320)));
            img.style.transition = 'none';
            img.style.transform = `translate3d(0, ${dy.toFixed(1)}px, 0)`;
            root.style.backgroundColor = `rgba(11, 11, 12, ${fade.toFixed(3)})`;
          }
          return;
        }
      }
      if (!drag || drag.pointerId !== event.pointerId) return;
      const moveX = event.clientX - drag.x;
      const moveY = event.clientY - drag.y;
      if (Math.hypot(moveX, moveY) > 4) drag.moved = true;
      panX = drag.panX + moveX;
      panY = drag.panY + moveY;
      clampPan();
      applyTransform();
    });
    const finishPointer = (event, cancelled) => {
      if (event.pointerType === 'touch') {
        activeTouches.delete(event.pointerId);
        if (stage.hasPointerCapture?.(event.pointerId)) {
          try { stage.releasePointerCapture(event.pointerId); } catch { /* ignore */ }
        }
        if (pinchState && activeTouches.size < 2) {
          pinchState = null;
          suppressNextStageClick = true;
          if (viewScale <= baseScale + SCALE_EPSILON) resetToFit();
        }
        if (swipeState && swipeState.pointerId === event.pointerId) {
          const st = swipeState;
          swipeState = null;
          const dx = st.lastX - st.startX;
          const dy = st.lastY - st.startY;
          const elapsed = Math.max(1, Date.now() - st.startTime);
          img.style.transition = '';
          root.style.backgroundColor = '';
          if (!cancelled && st.axis === 'x') {
            suppressNextStageClick = true;
            const velocity = Math.abs(dx) / elapsed;
            if (Math.abs(dx) > 54 || (Math.abs(dx) > 24 && velocity > 0.35)) {
              img.style.transform = '';
              step(dx < 0 ? 1 : -1);
            } else {
              img.style.transition = 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)';
              img.style.transform = '';
              setTimeout(() => { if (img) img.style.transition = ''; }, 190);
            }
            return;
          }
          if (!cancelled && st.axis === 'y') {
            suppressNextStageClick = true;
            const velocity = dy / elapsed;
            if (dy > 92 || (dy > 42 && velocity > 0.45)) {
              img.style.transform = '';
              hide();
            } else {
              img.style.transition = 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)';
              img.style.transform = '';
              setTimeout(() => { if (img) img.style.transition = ''; }, 190);
            }
            return;
          }
          if (!cancelled && !st.axis && Math.hypot(dx, dy) <= 10) {
            suppressNextStageClick = true;
            const now = Date.now();
            const isDoubleTap = now - lastTap.time < 280 && Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) < 32;
            if (isDoubleTap) {
              clearTimeout(singleTapTimer);
              lastTap = { time: 0, x: 0, y: 0 };
              toggleDoubleTapZoom(event);
            } else {
              lastTap = { time: now, x: event.clientX, y: event.clientY };
              clearTimeout(singleTapTimer);
              singleTapTimer = setTimeout(() => {
                if (root && !root.hidden) root.classList.toggle('is-hud-hidden');
              }, 260);
            }
            return;
          }
        }
      }
      if (!drag || drag.pointerId !== event.pointerId) return;
      const wasMoved = drag.moved;
      drag = null;
      img.classList.remove('dragging');
      if (img.hasPointerCapture?.(event.pointerId)) img.releasePointerCapture(event.pointerId);
      if (event.pointerType === 'touch' && !cancelled && !wasMoved) {
        suppressNextStageClick = true;
        const now = Date.now();
        const isDoubleTap = now - lastTap.time < 280 && Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) < 32;
        if (isDoubleTap) {
          clearTimeout(singleTapTimer);
          lastTap = { time: 0, x: 0, y: 0 };
          toggleDoubleTapZoom(event);
        } else {
          lastTap = { time: now, x: event.clientX, y: event.clientY };
          clearTimeout(singleTapTimer);
          singleTapTimer = setTimeout(() => {
            if (root && !root.hidden) root.classList.toggle('is-hud-hidden');
          }, 260);
        }
      }
    };
    stage.addEventListener('pointerup', (event) => finishPointer(event, false));
    stage.addEventListener('pointercancel', (event) => finishPointer(event, true));
    status = el('div', 'photo-status');
    status.hidden = true;
    stage.append(img, status);

    for (const [delta, icon, label, className] of [
      [-1, 'arrow-left', 'photo.previous', 'prev'],
      [1, 'arrow-right', 'photo.next', 'next'],
    ]) {
      const button = el('button', `photo-arrow ${className}`);
      button.type = 'button';
      button.append(iconElement(icon));
      button.title = t(label);
      button.setAttribute('aria-label', t(label));
      button.dataset.delta = String(delta);
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        step(delta);
      });
      stage.append(button);
      stepButtons.push(button);
    }

    stage.addEventListener('wheel', (event) => {
      if (img.hidden || !event.deltaY || event.target.closest?.('button')) return;
      event.preventDefault();
      event.stopPropagation();
      if (wheelDelta && Math.sign(wheelDelta) !== Math.sign(event.deltaY)) wheelDelta = 0;
      wheelDelta += event.deltaY;
      clearTimeout(wheelReset);
      wheelReset = setTimeout(() => { wheelDelta = 0; }, 180);
      if (Math.abs(wheelDelta) < 30) return;
      const step = wheelDelta < 0 ? 1 : -1;
      wheelDelta = 0;
      setZoom(step, event);
    }, { passive: false });
    stage.addEventListener('click', () => {
      if (suppressNextStageClick) {
        suppressNextStageClick = false;
        return;
      }
      hide();
    });
    strip = el('div', 'photo-strip');
    strip.hidden = true;
    strip.setAttribute('role', 'tablist');
    strip.addEventListener('click', (event) => event.stopPropagation());
    root.append(bar, stage, strip);
    document.body.append(root);
    if (typeof ResizeObserver === 'function') {
      resizeObserver = new ResizeObserver(scheduleLayout);
      resizeObserver.observe(stage);
    } else {
      resizeLifecycle = new AbortController();
      window.addEventListener('resize', scheduleLayout, { signal: resizeLifecycle.signal });
    }
  }

  function paintMeta(point) {
    const bits = [];
    if (point.time) bits.push(formatters().full.format(point.time));
    bits.push(formatCoord(point));
    if (point.ele !== undefined) {
      const eleVal = Math.round(isImperial() ? point.ele * FEET_PER_METER : point.ele);
      bits.push(`${eleVal} ${t(isImperial() ? 'unit.ft' : 'unit.m')}`);
    }
    if (point.description) bits.push(point.description);
    meta.textContent = bits.join(' \u00b7 ');
  }

  function toggleDoubleTapZoom(originEvent) {
    if (!baseScale || !img || img.hidden) return;
    if (viewScale > baseScale + SCALE_EPSILON) {
      resetToFit();
      return;
    }
    const targetScale = Math.min(Math.max(4, baseScale * 4), Math.max(baseScale * 2.5, 1));
    const rect = stage.getBoundingClientRect();
    const dx = originEvent.clientX - (rect.left + rect.width / 2);
    const dy = originEvent.clientY - (rect.top + rect.height / 2);
    const ratio = targetScale / (viewScale || baseScale);
    panX = panX * ratio + dx * (1 - ratio);
    panY = panY * ratio + dy * (1 - ratio);
    viewScale = targetScale;
    fitMode = false;
    clampPan();
    applyTransform();
    paintZoom();
  }

  function paintZoom() {
    if (!viewScale) return;
    const percent = Math.round(viewScale * 100);
    zoomOutput.textContent = `${percent}%`;
    const label = isMobilePlatform() ? t('mobile.photoZoomTouch') : t('photo.zoom', { percent });
    zoomOutput.title = label;
    zoomOutput.setAttribute('aria-label', label);
  }

  function clearTransform() {
    img.style.width = '';
    img.style.height = '';
    img.style.transform = '';
    img.style.transformOrigin = 'center center';
    img.classList.remove('zoomed');
    img.classList.remove('dragging');
    drag = null;
    wheelDelta = 0;
  }

  function fitScale() {
    if (!stage || !img.naturalWidth || !img.naturalHeight) return 0;
    const style = getComputedStyle(stage);
    const width = Math.max(1, stage.clientWidth
      - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0));
    const height = Math.max(1, stage.clientHeight
      - (parseFloat(style.paddingTop) || 0) - (parseFloat(style.paddingBottom) || 0));
    return Math.min(1, width / img.naturalWidth, height / img.naturalHeight);
  }

  function applyTransform() {
    if (!baseScale || !viewScale) return;
    const width = img.naturalWidth * viewScale;
    const height = img.naturalHeight * viewScale;
    const moved = Math.abs(panX) > 0.1 || Math.abs(panY) > 0.1;
    img.style.width = `${width}px`;
    img.style.height = `${height}px`;
    img.style.transform = moved
      ? `translate(${panX}px, ${panY}px)`
      : '';
    img.classList.toggle('zoomed', viewScale > baseScale + SCALE_EPSILON);
  }

  function clampPan() {
    if (!stage || !img.naturalWidth) {
      panX = 0;
      panY = 0;
      return;
    }
    const style = getComputedStyle(stage);
    const width = Math.max(1, stage.clientWidth
      - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0));
    const height = Math.max(1, stage.clientHeight
      - (parseFloat(style.paddingTop) || 0) - (parseFloat(style.paddingBottom) || 0));
    const maxX = Math.max(0, (img.naturalWidth * viewScale - width) / 2);
    const maxY = Math.max(0, (img.naturalHeight * viewScale - height) / 2);
    panX = Math.max(-maxX, Math.min(maxX, panX));
    panY = Math.max(-maxY, Math.min(maxY, panY));
  }

  function refreshZoomLayout() {
    layoutFrame = 0;
    if (!root || root.hidden || !img || img.hidden || !img.naturalWidth || !stage.clientWidth) return;
    baseScale = fitScale();
    if (!baseScale) return;
    if (fitMode || !viewScale) {
      viewScale = baseScale;
      panX = 0;
      panY = 0;
    } else {
      viewScale = Math.max(viewScale, baseScale);
    }
    clampPan();
    applyTransform();
    paintZoom();
    if (pendingOpenFlip) {
      pendingOpenFlip = false;
      const fromRect = measureVisibleRect(sourceEl);
      const toRect = img.getBoundingClientRect();
      if (fromRect && toRect.width > 0 && typeof img.animate === 'function' && !prefersReducedMotion()) {
        cancelActiveAnimation();
        const startFrame = computeFlipKeyframe(fromRect, toRect, thumbCornerRadius(sourceEl));
        const anim = img.animate(
          [
            { ...startFrame, opacity: 0.96 },
            { transform: 'translate(0px, 0px) scale(1)', clipPath: 'inset(0px 0px 0px 0px round 4px)', opacity: 1 },
          ],
          { duration: 200, easing: 'cubic-bezier(0.32, 0.72, 0, 1)', fill: 'none' },
        );
        activeAnim = anim;
        const done = () => {
          if (activeAnim === anim) activeAnim = null;
          root?.classList.remove('is-opening-flip');
        };
        anim.addEventListener('finish', done, { once: true });
        anim.addEventListener('cancel', done, { once: true });
      } else {
        root.classList.remove('is-opening-flip');
      }
    }
  }

  function scheduleLayout() {
    if (layoutFrame) return;
    layoutFrame = requestAnimationFrame(refreshZoomLayout);
  }

  function resetToFit() {
    fitMode = true;
    viewScale = 0;
    panX = 0;
    panY = 0;
    clearTransform();
    if (zoomOutput) zoomOutput.hidden = !img || img.hidden;
    refreshZoomLayout();
  }

  function resetZoom() {
    fitMode = true;
    baseScale = 0;
    viewScale = 0;
    panX = 0;
    panY = 0;
    clearTransform();
    if (zoomOutput) zoomOutput.hidden = true;
    if (zoomOutput) paintZoom();
  }

  /**
   * @param {number} direction
   * @param {MouseEvent | PointerEvent | WheelEvent | null} [originEvent]
   */
  function setZoom(direction, originEvent = null) {
    if (!viewScale) return;
    const next = direction > 0
      ? ZOOM_LEVELS.find((scale) => scale > viewScale + SCALE_EPSILON)
      : [...ZOOM_LEVELS].reverse().find((scale) => scale < viewScale - SCALE_EPSILON
        && scale >= baseScale - SCALE_EPSILON);
    if (next === undefined) {
      if (direction < 0) resetToFit();
      return;
    }

    if (originEvent && viewScale > 0) {
      const rect = stage.getBoundingClientRect();
      const dx = originEvent.clientX - (rect.left + rect.width / 2);
      const dy = originEvent.clientY - (rect.top + rect.height / 2);
      const ratio = next / viewScale;
      panX = panX * ratio + dx * (1 - ratio);
      panY = panY * ratio + dy * (1 - ratio);
    }
    viewScale = next;
    fitMode = false;
    img.style.transformOrigin = 'center center';
    clampPan();
    applyTransform();
    zoomOutput.hidden = false;
    paintZoom();
  }

  function preloadNext() {
    if (list.length < 2) return;
    const nextUrl = list[(index + 1) % list.length];
    if (!nextUrl || nextUrl === list[index]) return;
    if (!preloader) {
      preloader = new Image();
      preloader.decoding = 'async';
      preloader.fetchPriority = 'low';
      preloader.referrerPolicy = 'no-referrer';
    }
    if (preloader.src !== nextUrl) preloader.src = nextUrl;
  }

  function renderFailed(url) {
    const nodes = [el('div', null, t('photo.failed')), el('code', null, url)];
    if (typeof url === 'string' && /^https:\/\//i.test(url)) {
      const openButton = /** @type {HTMLButtonElement} */ (el('button', 'photo-open-external', t('photo.openExternal')));
      openButton.type = 'button';
      openButton.addEventListener('click', (event) => {
        event.stopPropagation();
        openExternal(url);
      });
      nodes.push(openButton);
    }
    status.replaceChildren(...nodes);
  }

  function renderStrip() {
    if (!strip) return;
    thumbButtons.length = 0;
    if (list.length < 2) {
      strip.hidden = true;
      strip.replaceChildren();
      return;
    }
    const frag = document.createDocumentFragment();
    list.forEach((url, idx) => {
      const btn = el('button', 'photo-thumb');
      btn.type = 'button';
      btn.dataset.index = String(idx);
      const label = t('photo.jumpTo', { index: idx + 1, total: list.length });
      btn.title = label;
      btn.setAttribute('aria-label', label);
      const thumbImg = el('img');
      thumbImg.alt = '';
      thumbImg.loading = 'lazy';
      thumbImg.decoding = 'async';
      thumbImg.referrerPolicy = 'no-referrer';
      thumbImg.src = url;
      thumbImg.addEventListener('error', () => {
        btn.classList.add('is-broken');
        btn.textContent = String(idx + 1);
      });
      btn.append(thumbImg);
      btn.addEventListener('click', (event) => {
        event.stopPropagation();
        if (idx === index) return;
        index = idx;
        load();
      });
      thumbButtons.push(btn);
      frag.append(btn);
    });
    strip.replaceChildren(frag);
    strip.hidden = false;
    syncStripActive();
  }

  function syncStripActive() {
    for (let i = 0; i < thumbButtons.length; i += 1) {
      const active = i === index;
      const btn = thumbButtons[i];
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-current', active ? 'true' : 'false');
      if (active && typeof btn.scrollIntoView === 'function') {
        btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    }
  }

  function load() {
    cancelActiveAnimation();
    const url = list[index];
    const mine = ++token;
    const stopPos = typeof getStopPosition === 'function' ? getStopPosition(shownPoint) : null;
    const stopTotal = stopPos?.total || 0;
    const stopIndex = stopPos?.position || 0;
    const manyInPin = list.length > 1;
    const manyStops = stopTotal > 1 && stopIndex > 0;
    const canStep = manyInPin || (stopTotal > 1 && typeof onNavigate === 'function');
    if (manyStops && manyInPin) {
      counter.textContent = `${stopIndex} / ${stopTotal} \u00b7 ${index + 1}/${list.length}`;
      counter.hidden = false;
    } else if (manyStops) {
      counter.textContent = `${stopIndex} / ${stopTotal}`;
      counter.hidden = false;
    } else if (manyInPin) {
      counter.textContent = `${index + 1} / ${list.length}`;
      counter.hidden = false;
    } else {
      counter.textContent = '';
      counter.hidden = true;
    }
    for (const button of stepButtons) button.hidden = !canStep;
    syncStripActive();
    img.hidden = true;
    resetZoom();
    status.hidden = false;
    status.className = 'photo-status loading';
    statusKind = 'loading';
    status.textContent = t('photo.loading');
    img.onload = () => {
      if (mine !== token) return;
      status.hidden = true;
      statusKind = '';
      img.hidden = false;
      zoomOutput.hidden = false;
      scheduleLayout();
      preloadNext();
    };
    img.onerror = () => {
      if (mine !== token) return;
      pendingOpenFlip = false;
      root?.classList.remove('is-opening-flip');
      img.hidden = true;
      zoomOutput.hidden = true;
      status.hidden = false;
      statusKind = 'failed';
      status.className = 'photo-status failed';
      renderFailed(url);
    };
    img.src = url;
  }

  function step(delta) {
    if (typeof onNavigate === 'function') {
      const stopTotal = typeof getStopPosition === 'function' ? (getStopPosition(shownPoint)?.total || 0) : 0;
      if (stopTotal > 1 || list.length > 1) {
        onNavigate(delta);
        return;
      }
    }
    if (list.length < 2) return;
    index = (index + delta + list.length) % list.length;
    load();
  }

  function stepWithin(delta) {
    const next = index + delta;
    if (next < 0 || next >= list.length) return false;
    index = next;
    load();
    return true;
  }

  function show(urls, title, point, startIndex, options = {}) {
    if (!root) build();
    if (closing) {
      cancelActiveAnimation();
      closing = false;
      root.classList.remove('is-closing');
    }
    const opening = root.hidden;
    list = urls;
    shownPoint = point;
    index = startIndex > 0 && startIndex < urls.length ? startIndex : 0;
    if (opening) {
      root.classList.remove('is-hud-hidden');
      sourceEl = options.sourceEl || null;
      pendingOpenFlip = Boolean(sourceEl) && !prefersReducedMotion();
      root.classList.toggle('is-opening-flip', pendingOpenFlip);
    } else {
      pendingOpenFlip = false;
      root.classList.remove('is-opening-flip');
      sourceEl = options.sourceEl || null;
    }
    caption.textContent = title || t('label.photo');
    paintMeta(point);
    root.hidden = false;
    document.body.classList.add('showing-photo');
    if (opening) trap.activate(closeButton);
    renderStrip();
    load();
  }

  function finalizeHide(instant = false) {
    closing = false;
    pendingOpenFlip = false;
    if (root) {
      if (instant) {
        // Hide the overlay BEFORE cancelling the fill:forwards animation so the image never snaps back to scale(1).
        root.classList.add('is-closing');
        root.hidden = true;
        void root.offsetWidth;
      } else {
        root.hidden = true;
      }
      root.classList.remove('is-opening-flip', 'is-closing');
    }
    cancelActiveAnimation();
    document.body.classList.remove('showing-photo');
    clearTimeout(singleTapTimer);
    singleTapTimer = 0;
    activeTouches.clear();
    pinchState = null;
    swipeState = null;
    drag = null;
    if (root) root.style.backgroundColor = '';
    clearTimeout(wheelReset);
    wheelDelta = 0;
    token += 1;
    if (img) {
      img.hidden = true;
      img.removeAttribute('src');
    }
    if (preloader) preloader.removeAttribute('src');
    sourceEl = null;
    trap.deactivate(false);
  }

  function hide() {
    if (!root || root.hidden) return;
    if (closing) {
      finalizeHide(true);
      return;
    }
    cancelActiveAnimation();
    const canReverseFlip = !prefersReducedMotion()
      && !img.hidden
      && img.naturalWidth > 0
      && fitMode
      && Math.abs(panX) < 1
      && Math.abs(panY) < 1
      && typeof img.animate === 'function';
    if (canReverseFlip) {
      const targetEl = (sourceEl && sourceEl.isConnected)
        ? sourceEl
        : document.querySelector('.photo-popup .photo-frame');
      const toRect = measureVisibleRect(targetEl);
      const fromRect = img.getBoundingClientRect();
      if (toRect && fromRect.width > 0) {
        closing = true;
        trap.deactivate(false);
        root.classList.remove('is-opening-flip');
        root.classList.add('is-closing');
        const endFrame = computeFlipKeyframe(toRect, fromRect, thumbCornerRadius(targetEl));
        const endOpacity = index === 0 ? 1 : 0.15;
        const anim = img.animate(
          [
            { transform: 'translate(0px, 0px) scale(1)', clipPath: 'inset(0px 0px 0px 0px round 4px)', opacity: 1 },
            { ...endFrame, opacity: endOpacity },
          ],
          { duration: 180, easing: 'cubic-bezier(0.32, 0.72, 0, 1)', fill: 'forwards' },
        );
        activeAnim = anim;
        anim.addEventListener('finish', () => {
          if (activeAnim !== anim) return;
          finalizeHide(true);
        }, { once: true });
        return;
      }
    }
    if (!prefersReducedMotion() && !img.hidden && typeof img.animate === 'function') {
      closing = true;
      trap.deactivate(false);
      root.classList.remove('is-opening-flip');
      root.classList.add('is-closing');
      const anim = img.animate(
        [
          { opacity: 1, transform: img.style.transform || 'scale(1)' },
          { opacity: 0, transform: `${img.style.transform || ''} scale(0.95)`.trim() },
        ],
        { duration: 140, easing: 'cubic-bezier(0.32, 0.72, 0, 1)', fill: 'forwards' },
      );
      activeAnim = anim;
      anim.addEventListener('finish', () => {
        if (activeAnim !== anim) return;
        finalizeHide(true);
      }, { once: true });
      return;
    }
    finalizeHide(false);
  }

  function relabel() {
    if (!root) return;
    closeButton.title = t('photo.close');
    closeButton.setAttribute('aria-label', t('photo.close'));
    for (const button of stepButtons) {
      const label = t(Number(button.dataset.delta) < 0 ? 'photo.previous' : 'photo.next');
      button.title = label;
      button.setAttribute('aria-label', label);
    }
    for (let i = 0; i < thumbButtons.length; i += 1) {
      const label = t('photo.jumpTo', { index: i + 1, total: list.length });
      thumbButtons[i].title = label;
      thumbButtons[i].setAttribute('aria-label', label);
    }
    if (shownPoint) paintMeta(shownPoint);
    if (zoomOutput && !zoomOutput.hidden) paintZoom();
    if (statusKind === 'loading') status.textContent = t('photo.loading');
    if (statusKind === 'failed') {
      renderFailed(list[index]);
    }
  }

  function destroy() {
    clearTimeout(singleTapTimer);
    singleTapTimer = 0;
    clearTimeout(wheelReset);
    activeTouches.clear();
    pinchState = null;
    swipeState = null;
    drag = null;
    resizeObserver?.disconnect();
    resizeObserver = null;
    resizeLifecycle?.abort();
    resizeLifecycle = null;
  }

  return {
    show,
    hide,
    relabel,
    stepWithin,
    destroy,
    current: () => shownPoint,
    isOpen: () => Boolean(root) && !root.hidden && !closing,
    count: () => list.length,
  };
}
