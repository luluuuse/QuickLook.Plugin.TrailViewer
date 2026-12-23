export function createUiFeedback({ t, toolbox, afterShow }) {
  let hidden = false;
  let toastTimer = 0;
  let toastHideTimer = 0;
  let toastHoverBound = false;
  let toastPaused = false;
  let toastHoldMs = 1500;
  let toastHasAction = false;

  function dismissToast() {
    const node = document.getElementById('toast');
    if (!node) return;
    clearTimeout(toastTimer);
    clearTimeout(toastHideTimer);
    toastTimer = 0;
    toastPaused = false;
    node.classList.remove('on');
    toastHideTimer = setTimeout(() => {
      node.hidden = true;
      node.classList.remove('has-action');
      toastHasAction = false;
    }, 220);
  }

  function armToastTimer(ms) {
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (toastPaused) return;
      dismissToast();
    }, ms);
  }

  function ensureToastHoverListeners(node) {
    if (toastHoverBound) return;
    toastHoverBound = true;
    node.addEventListener('pointerenter', () => {
      if (!toastHasAction || node.hidden) return;
      toastPaused = true;
      clearTimeout(toastTimer);
      toastTimer = 0;
    });
    node.addEventListener('pointerleave', () => {
      if (!toastHasAction || node.hidden || !toastPaused) return;
      toastPaused = false;
      armToastTimer(Math.min(toastHoldMs, 2200));
    });
  }

  /**
   * @param {string} text
   * @param {number} [hold] Pass 0 to keep the toast visible until replaced or dismissed.
   * @param {string} [tone]
   * @param {{ actionLabel?: string, onAction?: () => void, secondaryLabel?: string, onSecondary?: () => void, replaceInPlace?: boolean } | null} [options]
   */
  function showToast(text, hold = 1500, tone = 'info', options = null) {
    const node = document.getElementById('toast');
    if (!node) return;
    ensureToastHoverListeners(node);
    clearTimeout(toastTimer);
    clearTimeout(toastHideTimer);
    toastPaused = false;

    const hasPrimary = Boolean(options?.actionLabel && typeof options?.onAction === 'function');
    const hasSecondary = Boolean(options?.secondaryLabel && typeof options?.onSecondary === 'function');
    const persistent = hold === 0;
    toastHasAction = hasPrimary || hasSecondary;
    toastHoldMs = persistent ? 0 : (toastHasAction ? Math.max(hold, 5000) : hold);

    const alreadyVisible = !node.hidden && node.classList.contains('on');
    const updateInPlace = alreadyVisible && !toastHasAction && Boolean(options?.replaceInPlace);

    if (updateInPlace) {
      node.textContent = text;
      node.dataset.tone = tone || 'info';
      node.classList.remove('has-action');
      if (!persistent) armToastTimer(toastHoldMs);
      return;
    }

    node.replaceChildren();
    if (toastHasAction) {
      const msg = document.createElement('span');
      msg.className = 'toast-message';
      msg.textContent = text;
      node.append(msg);
      const actions = document.createElement('span');
      actions.className = 'toast-actions';
      if (hasPrimary && options) {
        const actionBtn = document.createElement('button');
        actionBtn.type = 'button';
        actionBtn.className = 'toast-action-btn';
        actionBtn.dataset.toastAction = 'primary';
        actionBtn.textContent = options.actionLabel || '';
        const primaryCb = options.onAction;
        actionBtn.addEventListener('click', (event) => {
          event.stopPropagation();
          dismissToast();
          primaryCb?.();
        });
        actions.append(actionBtn);
      }
      if (hasSecondary && options) {
        const secondaryBtn = document.createElement('button');
        secondaryBtn.type = 'button';
        secondaryBtn.className = 'toast-secondary-btn';
        secondaryBtn.dataset.toastAction = 'secondary';
        secondaryBtn.textContent = options.secondaryLabel || '';
        const secondaryCb = options.onSecondary;
        secondaryBtn.addEventListener('click', (event) => {
          event.stopPropagation();
          dismissToast();
          secondaryCb?.();
        });
        actions.append(secondaryBtn);
      }
      node.append(actions);
    } else {
      node.textContent = text;
    }

    node.dataset.tone = tone || 'info';
    node.classList.toggle('has-action', toastHasAction);
    node.hidden = false;
    if (!alreadyVisible) {
      node.classList.remove('on');
      requestAnimationFrame(() => node.classList.add('on'));
    }
    if (!persistent) armToastTimer(toastHoldMs);
  }

  function toggle() {
    hidden = !hidden;
    document.body.classList.toggle('chrome-hidden', hidden);
    if (hidden) {
      toolbox?.()?.close();
      showToast(t('chrome.hint'));
    } else {
      requestAnimationFrame(() => afterShow?.());
    }
  }

  return {
    toggle,
    showToast,
    hideToast: dismissToast,
    isHidden: () => hidden,
  };
}
