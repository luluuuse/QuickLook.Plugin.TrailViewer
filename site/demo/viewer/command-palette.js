import { createFocusTrap } from './focus.js?v=84f55edf';
import { COMPACT_ICON_SIZE, MEDIUM_ICON_SIZE, iconElement } from './icons.js?v=84f55edf';

/**
 * Simple case-insensitive substring + ordered subsequence scorer for command palette filtering.
 * Returns -1 when the query does not match.
 * @param {string} rawQuery
 * @param {string} rawText
 * @returns {number}
 */
export function fuzzyScore(rawQuery, rawText) {
  const query = String(rawQuery || '').trim().toLocaleLowerCase();
  if (!query) return 0;
  const text = String(rawText || '').toLocaleLowerCase();
  if (!text) return -1;

  const exactIdx = text.indexOf(query);
  if (exactIdx === 0) return 1000 - text.length;
  if (exactIdx > 0) return 600 - exactIdx * 2 - text.length * 0.2;

  // Token-wise match: every whitespace-separated token must appear somewhere.
  const tokens = query.split(/\s+/).filter(Boolean);
  if (tokens.length > 1) {
    let total = 0;
    for (const token of tokens) {
      const idx = text.indexOf(token);
      if (idx < 0) return -1;
      total += Math.max(10, 200 - idx);
    }
    return 350 + total;
  }

  // Ordered subsequence fallback (e.g. "3d" or "osm" or initials).
  let qi = 0;
  let streak = 0;
  let score = 0;
  for (let ti = 0; ti < text.length && qi < query.length; ti += 1) {
    if (text[ti] === query[qi]) {
      streak += 1;
      score += 10 + streak * 4 + (ti === 0 || /[\s·/(-]/.test(text[ti - 1]) ? 12 : 0);
      qi += 1;
    } else {
      streak = 0;
    }
  }
  return qi === query.length ? score : -1;
}

/**
 * Keyboard-first command palette (Ctrl+K) for basemaps, overlays, themes, waypoints, and actions.
 * @param {{
 *   el: (tag: string, className?: string | null, text?: string) => HTMLElement,
 *   t: (key: string, vars?: Record<string, any>) => string,
 *   getCommands: () => Array<{
 *     id: string,
 *     group: string,
 *     label: string,
 *     keywords?: string,
 *     badge?: string,
 *     shortcut?: string,
 *     active?: boolean,
 *     run: () => void,
 *   }>,
 *   onOpen?: () => void,
 * }} opts
 */
export function createCommandPalette({ el, t, getCommands, onOpen }) {
  let backdrop = null;
  let dialog = null;
  let input = null;
  let list = null;
  let footerHint = null;
  let focusTrap = null;
  let openState = false;
  let allCommands = [];
  let filtered = [];
  let activeIndex = 0;

  function build() {
    if (backdrop) return;
    backdrop = el('div', 'command-palette-backdrop');
    backdrop.hidden = true;
    backdrop.addEventListener('pointerdown', (event) => {
      if (event.target === backdrop) close();
    });

    dialog = el('div', 'command-palette');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', t('palette.title'));

    const searchWrap = el('div', 'command-palette-search');
    const searchIcon = iconElement('search', { size: MEDIUM_ICON_SIZE });
    searchIcon.classList.add('command-palette-search-icon');
    input = /** @type {HTMLInputElement} */ (el('input', 'command-palette-input'));
    input.type = 'text';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.placeholder = t('palette.placeholder');
    input.setAttribute('aria-label', t('palette.placeholder'));
    input.addEventListener('input', () => {
      activeIndex = 0;
      renderList();
    });
    const closeBtn = /** @type {HTMLButtonElement} */ (el('button', 'command-palette-close'));
    closeBtn.type = 'button';
    closeBtn.append(iconElement('close', { size: COMPACT_ICON_SIZE }));
    closeBtn.setAttribute('aria-label', t('layer.closeMenu'));
    closeBtn.addEventListener('click', () => close());
    searchWrap.append(searchIcon, input, closeBtn);

    list = el('div', 'command-palette-list');
    list.setAttribute('role', 'listbox');

    const footer = el('div', 'command-palette-footer');
    footerHint = el('span', 'command-palette-hint', t('palette.hint'));
    footer.append(footerHint);

    dialog.append(searchWrap, list, footer);
    dialog.addEventListener('keydown', onDialogKeyDown);
    backdrop.append(dialog);
    document.body.append(backdrop);

    focusTrap = createFocusTrap(dialog);
  }

  function runCommand(cmd) {
    if (!cmd) return;
    close({ restoreFocus: false });
    try {
      cmd.run?.();
    } catch {
      // Individual commands report their own errors via toast.
    }
  }

  function setActiveIndex(next) {
    if (filtered.length === 0) {
      activeIndex = 0;
      return;
    }
    activeIndex = (next + filtered.length) % filtered.length;
    const rows = list?.querySelectorAll('.command-palette-item') || [];
    rows.forEach((row, idx) => {
      const selected = idx === activeIndex;
      row.classList.toggle('is-selected', selected);
      row.setAttribute('aria-selected', String(selected));
      if (selected) row.scrollIntoView({ block: 'nearest' });
    });
  }

  function onDialogKeyDown(event) {
    if (!openState || event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      event.stopPropagation();
      setActiveIndex(activeIndex + 1);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      setActiveIndex(activeIndex - 1);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      runCommand(filtered[activeIndex]);
    }
  }

  function renderList() {
    if (!list || !input) return;
    const query = input.value.trim();
    if (!query) {
      filtered = allCommands.slice();
    } else {
      const scored = [];
      for (const cmd of allCommands) {
        const hay = `${cmd.label} ${cmd.keywords || ''} ${cmd.group || ''}`;
        const score = fuzzyScore(query, hay);
        if (score >= 0) scored.push({ cmd, score });
      }
      scored.sort((a, b) => b.score - a.score);
      filtered = scored.map((entry) => entry.cmd);
    }

    if (activeIndex >= filtered.length) activeIndex = 0;
    list.replaceChildren();

    if (filtered.length === 0) {
      list.append(el('div', 'command-palette-empty', t('palette.empty')));
      return;
    }

    let lastGroup = '';
    const fragment = document.createDocumentFragment();
    filtered.forEach((cmd, idx) => {
      if (!query && cmd.group && cmd.group !== lastGroup) {
        lastGroup = cmd.group;
        fragment.append(el('div', 'command-palette-group', cmd.group));
      }
      const row = /** @type {HTMLButtonElement} */ (el('button', `command-palette-item${idx === activeIndex ? ' is-selected' : ''}`));
      row.type = 'button';
      row.dataset.commandId = cmd.id;
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', String(idx === activeIndex));

      const left = el('span', 'command-palette-item-main');
      const labelEl = el('span', 'command-palette-item-label', cmd.label);
      left.append(labelEl);
      if (query && cmd.group) {
        left.append(el('span', 'command-palette-item-group', cmd.group));
      }
      row.append(left);

      const right = el('span', 'command-palette-item-meta');
      if (cmd.badge) {
        right.append(el('span', `command-palette-badge${cmd.active ? ' is-active' : ''}`, cmd.badge));
      }
      if (cmd.shortcut) {
        right.append(el('kbd', 'control-key', cmd.shortcut));
      }
      if (right.childElementCount > 0) row.append(right);

      row.addEventListener('pointerenter', () => {
        if (activeIndex !== idx) setActiveIndex(idx);
      });
      row.addEventListener('click', () => runCommand(cmd));
      fragment.append(row);
    });
    list.append(fragment);
  }

  function open() {
    build();
    if (openState) {
      input?.focus({ preventScroll: true });
      input?.select();
      return;
    }
    onOpen?.();
    allCommands = getCommands() || [];
    activeIndex = 0;
    if (input) input.value = '';
    openState = true;
    if (backdrop) backdrop.hidden = false;
    renderList();
    focusTrap?.activate(input);
  }

  function close({ restoreFocus = true } = {}) {
    if (!openState) return;
    openState = false;
    if (backdrop) backdrop.hidden = true;
    focusTrap?.deactivate(!restoreFocus);
  }

  function toggle() {
    if (openState) close();
    else open();
  }

  function relabel() {
    if (!dialog || !input || !footerHint) return;
    dialog.setAttribute('aria-label', t('palette.title'));
    input.placeholder = t('palette.placeholder');
    input.setAttribute('aria-label', t('palette.placeholder'));
    footerHint.textContent = t('palette.hint');
    if (openState) {
      allCommands = getCommands() || [];
      renderList();
    }
  }

  function destroy() {
    close({ restoreFocus: false });
    backdrop?.remove();
    backdrop = null;
    dialog = null;
    input = null;
    list = null;
    footerHint = null;
    focusTrap = null;
    allCommands = [];
    filtered = [];
  }

  return {
    open,
    close,
    toggle,
    isOpen: () => openState,
    relabel,
    destroy,
  };
}
