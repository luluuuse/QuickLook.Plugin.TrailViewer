import {
  CUSTOM_CATEGORIES,
  CUSTOM_LIMITS,
  createCustomLayer,
  customEntryDisplayName,
  normalizeEntry,
  saveCustomLayers,
} from './custom-layers.js?v=84f55edf';
import {
  BUILTIN_PROVIDERS,
  applySourceLayout,
  loadSourceLayout,
  saveSourceLayout,
} from './layer-registry.js?v=84f55edf';
import { iconElement, setIcon } from './icons.js?v=84f55edf';
import { readStored, writeStored } from './storage.js?v=84f55edf';

/**
 * Owns custom-source entries, built-in layout/order/visibility, form state, persistence and status rendering.
 * @param {any} opts
 */
export function createCustomSourceManager({
  L, el, t, map, LAYERS, PROVIDERS, layers, initialEntries,
  getCurrent, getCurrentCategory,
  getNoMapReturn, setNoMapReturn, select, renderMenu, getMenuOpen,
  updateMenuButton, showCustomView, onCustomSave, onCustomError,
  onEntriesChanged = null,
  showToast = null,
}) {
  /** @type {((msg: string, ms?: number, kind?: string, opts?: any) => void) | null} */
  const notifyToast = typeof showToast === 'function' ? showToast : null;
  let entries = initialEntries || [];
  const sourceLayout = loadSourceLayout(readStored);
  const errors = new Set();
  /** @type {Map<string, { state: string, detail?: string }>} */
  const states = new Map();
  let editingId = null;
  let editingBuiltinKey = null;
  let activeListFilter = 'all';
  let savedFilterScrollLeft = 0;
  let ui = null;

  function bind(next) {
    ui = next;
    refreshProviders();
    renderProviderList();
    renderList();
    onEntriesChanged?.(entries);
  }

  function setProviderStatus(key, state, detail = '') {
    if (!key) return;
    const prev = states.get(key);
    if (prev && prev.state === state && (prev.detail || '') === (detail || '')) return;
    if (!state) states.delete(key);
    else states.set(key, { state, detail });
    renderList();
  }
  function inCustomView() {
    return Boolean(ui?.isCustomView?.());
  }

  function refreshProviders() {
    applySourceLayout(entries, sourceLayout);
  }

  function saveLayout() {
    saveSourceLayout(writeStored, sourceLayout);
    refreshProviders();
    renderProviderList();
    updateMenuButton();
    renderList();
    if (getMenuOpen()) renderMenu();
  }

  function firstVisibleProviderKey() {
    for (const cat of CUSTOM_CATEGORIES) {
      const first = Object.keys(LAYERS[cat]?.providers || {})[0];
      if (first) return first;
    }
    return 'none';
  }

  function providerLayer(entry) {
    const layer = createCustomLayer(L, entry);
    let warned = false;
    let loadedTiles = 0;
    let failedTiles = 0;
    const setState = (state) => {
      if (states.get(entry.id)?.state === state) return;
      states.set(entry.id, { state });
      renderList();
    };
    setState('loading');
    const onTileError = () => {
      failedTiles += 1;
      errors.add(entry.id);
      setState(loadedTiles > 0 ? 'limited' : 'error');
      renderList();
      renderMenu();
      if (!warned) {
        warned = true;
        onCustomError();
      }
    };
    const onTileLoad = () => {
      loadedTiles += 1;
      errors.delete(entry.id);
      setState(failedTiles > 0 ? 'limited' : 'ready');
      renderList();
      renderMenu();
    };
    if (typeof layer.getLayers === 'function') {
      const baseChild = layer.getLayers()[0];
      baseChild?.on?.('tileerror', onTileError);
      baseChild?.on?.('tileload', onTileLoad);
    } else {
      layer.on('tileerror', onTileError);
      layer.on('tileload', onTileLoad);
    }
    return layer;
  }

  function ensureLayer(id) {
    const entry = PROVIDERS[id]?.provider?.custom;
    if (!entry) return null;
    if (!layers[id]) layers[id] = providerLayer(entry);
    return layers[id];
  }

  function persist(previousId = null) {
    const current = getCurrent();
    const wasCurrent = Boolean(previousId && current === previousId);
    if (wasCurrent && previousId && layers[previousId]) map.removeLayer(layers[previousId]);
    if (previousId) {
      delete layers[previousId];
      errors.delete(previousId);
      states.delete(previousId);
    }
    entries = saveCustomLayers(writeStored, entries);
    onCustomSave?.(entries);
    refreshProviders();
    renderProviderList();
    onEntriesChanged?.(entries);
    if (wasCurrent && PROVIDERS[current]) {
      delete layers[current];
      ensureLayer(current).addTo(map);
      updateMenuButton();
    }
    if (getCurrentCategory() === 'custom' && !PROVIDERS[current]) {
      select(firstVisibleProviderKey(), true, { keepMenu: true });
    }
    renderMenu();
  }

  function clearForm() {
    editingId = null;
    if (!ui?.form) return;
    ui.formView.reset();
    ui.form.hidden = true;
    if (ui.customHeader) ui.customHeader.hidden = false;
    if (ui.settingsTabs) ui.settingsTabs.hidden = false;
    if (ui.menuHeading) ui.menuHeading.textContent = t('layer.settingsTitle');
    renderList();
  }

  function submit() {
    const draft = ui.formView.read(editingId);
    if (!draft.name) { ui.formView.showError('name'); return; }
    const checked = ui.formView.check();
    if (!checked || !checked.ok) { ui.formView.showError(checked?.code || 'empty'); return; }
    if (checked.url.includes('{s}') && !draft.subdomains) {
      ui.formView.showError('subdomain');
      return;
    }
    if (!editingId && entries.length >= CUSTOM_LIMITS.maxEntries) {
      ui.formView.showError('limit');
      return;
    }
    const duplicate = entries.some((entry) => entry.id !== editingId
      && customEntryDisplayName(entry, t).toLocaleLowerCase() === draft.name.toLocaleLowerCase());
    if (duplicate) {
      ui.formView.showError('duplicate');
      return;
    }
    const previousId = editingId;
    const saved = normalizeEntry(draft, entries.length);
    if (!saved) { ui.formView.showError('token'); return; }
    const existingIdx = previousId ? entries.findIndex((entry) => entry.id === previousId) : -1;
    const next = entries.slice();
    if (existingIdx >= 0) next[existingIdx] = saved;
    else next.push(saved);
    entries = next;
    persist(previousId);
    clearForm();
    select(saved.id, true, { keepMenu: true });
    showCustomView({ focus: false });
    ui.addButton?.focus({ preventScroll: true });
  }

  function edit(id) {
    const entry = entries.find((candidate) => candidate.id === id);
    if (!entry || !ui?.form) return;
    editingId = id;
    ui.formView.setEntry({ ...entry, name: customEntryDisplayName(entry, t) });
    openForm();
  }

  function restoreEntry(entry, index, wasCurrent) {
    if (!entry || entries.some((item) => item.id === entry.id)) return;
    const next = entries.slice();
    const insertAt = Math.max(0, Math.min(index, next.length));
    next.splice(insertAt, 0, entry);
    entries = next;
    persist();
    renderList();
    if (wasCurrent) select(entry.id, true, { keepMenu: getMenuOpen() });
    if (getMenuOpen()) renderMenu();
  }

  function remove(id, { silent = false } = {}) {
    const removedIndex = entries.findIndex((entry) => entry.id === id);
    const removedEntry = removedIndex >= 0 ? entries[removedIndex] : null;
    const current = getCurrent();
    const wasCurrent = current === id;
    const remaining = entries.filter((entry) => entry.id !== id);
    delete layers[id];
    errors.delete(id);
    states.delete(id);
    entries = remaining;
    persist();
    const fallback = remaining[0]?.id || firstVisibleProviderKey();
    if (getNoMapReturn() === id) setNoMapReturn(fallback);
    if (wasCurrent) {
      select(fallback, true, { keepMenu: true });
    }
    renderList();
    if (getMenuOpen()) renderMenu();
    if (!silent && removedEntry && notifyToast) {
      const displayName = customEntryDisplayName(removedEntry, t);
      notifyToast(t('toast.customRemoved', { name: displayName }), 5000, 'info', {
        actionLabel: t('toast.undo'),
        onAction: () => restoreEntry(removedEntry, removedIndex, wasCurrent),
      });
    }
  }

  function savedPresetIds() {
    const ids = new Set(entries.map((entry) => entry.presetId).filter(Boolean));
    const hiddenSet = new Set(sourceLayout.hidden);
    for (const item of BUILTIN_PROVIDERS) {
      if (!hiddenSet.has(item.key)) ids.add(item.key);
    }
    return ids;
  }

  function restoreBuiltin(key, category) {
    const item = BUILTIN_PROVIDERS.find((b) => b.key === key);
    if (!item) return false;
    sourceLayout.hidden = sourceLayout.hidden.filter((k) => k !== key);
    const targetCat = category && CUSTOM_CATEGORIES.includes(category) ? category : item.defaultCategory;
    if (targetCat === item.defaultCategory) delete sourceLayout.categories[key];
    else sourceLayout.categories[key] = targetCat;
    saveLayout();
    ui?.formView?.refreshQuickAddStates?.();
    return true;
  }

  function removeBuiltin(key) {
    const item = BUILTIN_PROVIDERS.find((b) => b.key === key);
    if (!item || sourceLayout.hidden.includes(key)) return;
    const wasCurrent = getCurrent() === key;
    const prevCategory = sourceLayout.categories[key] || item.defaultCategory;
    if (editingBuiltinKey === key) editingBuiltinKey = null;
    sourceLayout.hidden = [...sourceLayout.hidden, key];
    saveLayout();
    const fallback = firstVisibleProviderKey();
    if (getNoMapReturn() === key) setNoMapReturn(fallback);
    if (wasCurrent) select(fallback, true, { keepMenu: true });
    if (notifyToast) {
      notifyToast(t('toast.customRemoved', { name: t(item.provider.label) }), 5000, 'info', {
        actionLabel: t('toast.undo'),
        onAction: () => {
          restoreBuiltin(key, prevCategory);
          if (wasCurrent) select(key, true, { keepMenu: getMenuOpen() });
        },
      });
    }
  }

  function setBuiltinCategory(key, nextCategory) {
    const item = BUILTIN_PROVIDERS.find((b) => b.key === key);
    if (!item || !CUSTOM_CATEGORIES.includes(nextCategory)) return;
    if (nextCategory === item.defaultCategory) delete sourceLayout.categories[key];
    else sourceLayout.categories[key] = nextCategory;
    editingBuiltinKey = null;
    saveLayout();
  }

  function quickAdd(preset) {
    if (!preset) return false;
    if (preset.builtinKey) {
      return restoreBuiltin(preset.builtinKey, preset.category);
    }
    const existing = entries.find((entry) => (preset.presetId && entry.presetId === preset.presetId)
      || (preset.url && entry.url === preset.url));
    if (existing) return true;
    if (entries.length >= CUSTOM_LIMITS.maxEntries) return false;
    const saved = normalizeEntry(preset, entries.length);
    if (!saved) return false;
    entries = [...entries, saved];
    persist();
    // Stay on the presets page so the user can add multiple sources in a row without jumping away.
    ui?.formView?.refreshQuickAddStates?.();
    return true;
  }

  function moveWithinCategory(key, delta) {
    const meta = PROVIDERS[key];
    if (!meta) return;
    const cat = meta.category;
    const keys = Object.keys(LAYERS[cat]?.providers || {});
    const pos = keys.indexOf(key);
    const targetPos = pos + delta;
    if (pos < 0 || targetPos < 0 || targetPos >= keys.length) return;
    const nextOrder = keys.slice();
    const tmp = nextOrder[pos];
    nextOrder[pos] = nextOrder[targetPos];
    nextOrder[targetPos] = tmp;
    sourceLayout.order[cat] = nextOrder;
    saveLayout();
  }

  function ensurePresetActive(preset) {
    if (!preset) return null;
    const existing = entries.find((entry) => (preset.presetId && entry.presetId === preset.presetId)
      || (preset.url && entry.url === preset.url));
    if (existing) {
      select(existing.id, true);
      return existing;
    }
    if (entries.length >= CUSTOM_LIMITS.maxEntries) return null;
    const saved = normalizeEntry(preset, entries.length);
    if (!saved) return null;
    entries = [...entries, saved];
    persist();
    renderList();
    select(saved.id, true);
    if (getMenuOpen()) renderMenu();
    return saved;
  }

  function renderProviderList() {
    if (!ui?.providerList) return;
    for (const key of Object.keys(ui.providerButtons)) delete ui.providerButtons[key];
    for (const key of Object.keys(ui.providerLabels)) delete ui.providerLabels[key];
    ui.providerList.replaceChildren();
    for (const [category, definition] of Object.entries(LAYERS)) {
      for (const provider of Object.values(definition.providers)) {
        const button = el('button', 'layer-provider-option');
        button.type = 'button';
        button.setAttribute('role', 'radio');
        button.dataset.provider = provider.key;
        button.dataset.category = category;
        button.setAttribute('aria-checked', 'false');
        button.hidden = true;
        const check = el('span', 'layer-selected-icon');
        check.hidden = true;
        check.append(iconElement('check', { size: 12 }));
        const label = el(
          'span',
          'layer-provider-label',
          provider.custom ? customEntryDisplayName(provider.custom, t) : t(provider.label),
        );
        button.append(label, check);
        button.addEventListener('click', () => select(provider.key, true, { restoreFocus: true }));
        ui.providerButtons[provider.key] = button;
        ui.providerLabels[provider.key] = { check, label };
        ui.providerList.append(button);
      }
    }
  }

  function add() {
    editingId = null;
    clearForm();
    // The add button is also reachable from the layer list. Opening the form there used to leave it inside the
    // hidden custom page: the click looked dead because nothing visible changed.
    if (!inCustomView()) showCustomView({ focus: false });
    openForm();
  }

  function openForm() {
    if (!ui?.form) return;
    ui.form.hidden = false;
    ui.form.querySelector('.layer-custom-advanced')?.removeAttribute('open');
    ui.list.hidden = true;
    ui.empty.hidden = true;
    ui.addButton.hidden = true;
    ui.count.hidden = true;
    if (ui.customHeader) ui.customHeader.hidden = true;
    if (ui.settingsTabs) ui.settingsTabs.hidden = true;
    if (ui.menuHeading) {
      ui.menuHeading.textContent = t(editingId
        ? 'layer.customEditTitle' : 'layer.customAddTitle');
    }
    ui.formView.focusName();
    ui.form.scrollIntoView({ block: 'nearest' });
  }

  function renderList() {
    if (!ui?.list) return;
    const current = getCurrent();
    const editing = Boolean(ui.form && !ui.form.hidden);
    const byCategory = new Map(CUSTOM_CATEGORIES.map((cat) => [
      cat,
      Object.values(LAYERS[cat]?.providers || {}),
    ]));
    const totalVisible = CUSTOM_CATEGORIES.reduce((sum, cat) => sum + (byCategory.get(cat)?.length || 0), 0);

    ui.list.hidden = editing;
    ui.addButton.hidden = editing;
    ui.empty.hidden = editing || totalVisible > 0;
    ui.count.hidden = editing;
    ui.count.textContent = `${entries.length}/${CUSTOM_LIMITS.maxEntries}`;
    ui.list.replaceChildren();
    if (totalVisible === 0) return;

    const catLabelKeys = {
      road: 'layer.road',
      terrain: 'layer.terrain',
      satellite: 'layer.satellite',
      custom: 'layer.custom',
    };
    const nonEmptyCats = CUSTOM_CATEGORIES.filter((cat) => (byCategory.get(cat)?.length || 0) > 0);
    if (activeListFilter !== 'all' && (byCategory.get(activeListFilter)?.length || 0) === 0) {
      activeListFilter = 'all';
    }
    const showFilters = nonEmptyCats.length > 1 || (nonEmptyCats.length === 1 && nonEmptyCats[0] !== 'custom');

    if (showFilters) {
      const filterBar = el('div', 'layer-custom-filter-bar');
      filterBar.setAttribute('role', 'tablist');
      filterBar.dataset.osb = 'none';
      const syncFilterFade = () => {
        savedFilterScrollLeft = filterBar.scrollLeft;
        const maxScroll = filterBar.scrollWidth - filterBar.clientWidth;
        filterBar.dataset.fadeLeft = filterBar.scrollLeft > 2 ? '1' : '0';
        filterBar.dataset.fadeRight = maxScroll > 2 && filterBar.scrollLeft < maxScroll - 2 ? '1' : '0';
      };
      filterBar.addEventListener('scroll', syncFilterFade, { passive: true });
      filterBar.addEventListener('pointerenter', syncFilterFade, { passive: true });
      filterBar.addEventListener('wheel', (event) => {
        if (filterBar.scrollWidth <= filterBar.clientWidth + 1) return;
        const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
        if (!delta) return;
        event.preventDefault();
        event.stopPropagation();
        filterBar.scrollLeft += delta;
        syncFilterFade();
      }, { passive: false });
      let dragPointerId = null;
      let dragStartX = 0;
      let dragStartScroll = 0;
      let dragged = false;
      let suppressClick = false;
      const endDrag = (event) => {
        if (dragPointerId === null || (event && dragPointerId !== event.pointerId)) return;
        if (dragged) {
          suppressClick = true;
          setTimeout(() => { suppressClick = false; }, 0);
        }
        const prevId = dragPointerId;
        dragPointerId = null;
        dragged = false;
        filterBar.classList.remove('is-dragging');
        window.removeEventListener('pointerup', endDrag);
        window.removeEventListener('pointercancel', endDrag);
        try {
          if (filterBar.hasPointerCapture?.(prevId)) {
            filterBar.releasePointerCapture(prevId);
          }
        } catch {}
      };
      filterBar.addEventListener('pointerdown', (event) => {
        if (event.button !== 0 || filterBar.scrollWidth <= filterBar.clientWidth + 1) return;
        dragPointerId = event.pointerId;
        dragStartX = event.clientX;
        dragStartScroll = filterBar.scrollLeft;
        dragged = false;
        window.addEventListener('pointerup', endDrag);
        window.addEventListener('pointercancel', endDrag);
      });
      filterBar.addEventListener('pointermove', (event) => {
        if (dragPointerId !== event.pointerId) return;
        if ((event.buttons & 1) === 0) {
          endDrag(event);
          return;
        }
        const dx = event.clientX - dragStartX;
        if (!dragged && Math.abs(dx) >= 4) {
          dragged = true;
          filterBar.classList.add('is-dragging');
          try { filterBar.setPointerCapture?.(event.pointerId); } catch {}
        }
        if (dragged) {
          filterBar.scrollLeft = dragStartScroll - dx;
          syncFilterFade();
        }
      });
      filterBar.addEventListener('pointerup', endDrag);
      filterBar.addEventListener('pointercancel', endDrag);
      filterBar.addEventListener('click', (event) => {
        if (!suppressClick) return;
        event.preventDefault();
        event.stopPropagation();
      }, true);

      const pills = [
        { id: 'all', label: `${t('overview.all')} ${totalVisible}` },
        ...nonEmptyCats.map((cat) => ({
          id: cat,
          label: `${t(catLabelKeys[cat])} ${byCategory.get(cat)?.length || 0}`,
        })),
      ];
      let activeBtn = null;
      for (const pill of pills) {
        const isActive = activeListFilter === pill.id;
        const btn = el('button', `layer-custom-filter-pill${isActive ? ' active' : ''}`, pill.label);
        btn.type = 'button';
        btn.setAttribute('role', 'tab');
        btn.setAttribute('aria-selected', String(isActive));
        btn.dataset.customFilter = pill.id;
        btn.addEventListener('click', () => {
          savedFilterScrollLeft = filterBar.scrollLeft;
          activeListFilter = pill.id;
          renderList();
        });
        if (isActive) activeBtn = btn;
        filterBar.append(btn);
      }
      ui.list.append(filterBar);
      if (savedFilterScrollLeft > 0) filterBar.scrollLeft = savedFilterScrollLeft;
      requestAnimationFrame(() => {
        if (savedFilterScrollLeft > 0 && filterBar.scrollLeft !== savedFilterScrollLeft) {
          filterBar.scrollLeft = savedFilterScrollLeft;
        }
        activeBtn?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
        syncFilterFade();
      });
    }

    const visibleProviders = activeListFilter === 'all'
      ? CUSTOM_CATEGORIES.flatMap((cat) => (byCategory.get(cat) || []).map((provider) => ({ cat, provider })))
      : (byCategory.get(activeListFilter) || []).map((provider) => ({ cat: activeListFilter, provider }));

    const groupBox = el('div', 'layer-custom-group-box');
    for (const { cat, provider } of visibleProviders) {
      const isCustom = Boolean(provider.custom);
      const key = provider.key;
      const groupItems = byCategory.get(cat) || [];
      const idxInGroup = groupItems.findIndex((item) => item.key === key);
      const stateInfo = states.get(key) || null;
      const state = stateInfo?.state || '';
      const isActive = key === current;
      const row = el('div', `layer-custom-row${isActive ? ' active' : ''}`);
      row.dataset.customCategory = cat;
      row.dataset.sourceKind = isCustom ? 'custom' : 'builtin';

      const choose = el('button', 'layer-custom-select');
      choose.type = 'button';
      choose.dataset.customSelect = key;
      choose.setAttribute('role', 'radio');
      choose.setAttribute('aria-checked', String(isActive));
      const displayName = isCustom ? customEntryDisplayName(provider.custom, t) : t(provider.label);
      if (isCustom) {
        let host = '';
        try { host = new URL(provider.custom.url.replaceAll('{s}', 'a')).host; } catch { host = provider.custom.url; }
        choose.title = `${displayName}\n${host}`;
      } else {
        choose.title = displayName;
      }

      const check = el('span', 'layer-custom-check');
      if (isActive) check.append(iconElement('check', { size: 12 }));
      const title = el('span', 'layer-custom-name', displayName);
      choose.append(check, title);

      // Green status dot sits BEFORE the 2-char category badge so all right-aligned badges line up cleanly.
      const badges = el('span', 'layer-custom-badges');
      if (state) {
        const baseLabel = t({
          loading: 'layer.customStatusLoading',
          ready: 'layer.customStatusReady',
          limited: 'layer.customStatusLimited',
          error: 'layer.customStatusError',
        }[state]);
        const statusLabel = stateInfo?.detail ? `${baseLabel} · ${stateInfo.detail}` : baseLabel;
        const dot = el('span', `layer-custom-status-dot ${state}`);
        dot.title = statusLabel;
        dot.setAttribute('aria-label', statusLabel);
        badges.append(dot);
      }
      if (showFilters && activeListFilter === 'all') {
        badges.append(el('span', 'layer-custom-cat-badge', t(catLabelKeys[cat])));
      }
      if (badges.childElementCount > 0) choose.append(badges);

      choose.addEventListener('click', (event) => {
        event.stopPropagation();
        select(key, true, { keepMenu: true });
        renderList();
      });

      const actions = el('div', 'layer-custom-actions');
      if (groupItems.length > 1) {
        const upBtn = /** @type {HTMLButtonElement} */ (el('button', 'layer-custom-action layer-custom-move'));
        upBtn.type = 'button';
        upBtn.dataset.customMoveUp = key;
        upBtn.disabled = idxInGroup <= 0;
        setIcon(upBtn, 'chevron-up', { size: 12 });
        upBtn.title = t('layer.customMoveUp');
        upBtn.setAttribute('aria-label', upBtn.title);
        upBtn.addEventListener('click', (event) => {
          event.stopPropagation();
          moveWithinCategory(key, -1);
        });
        const downBtn = /** @type {HTMLButtonElement} */ (el('button', 'layer-custom-action layer-custom-move'));
        downBtn.type = 'button';
        downBtn.dataset.customMoveDown = key;
        downBtn.disabled = idxInGroup < 0 || idxInGroup >= groupItems.length - 1;
        setIcon(downBtn, 'chevron-down', { size: 12 });
        downBtn.title = t('layer.customMoveDown');
        downBtn.setAttribute('aria-label', downBtn.title);
        downBtn.addEventListener('click', (event) => {
          event.stopPropagation();
          moveWithinCategory(key, 1);
        });
        actions.append(upBtn, downBtn);
      }
      const editButton = el('button', 'layer-custom-action');
      editButton.type = 'button';
      editButton.dataset.customEdit = key;
      setIcon(editButton, 'edit', { size: 12 });
      editButton.title = t(isCustom ? 'layer.customEdit' : 'layer.customCategoryLabel');
      editButton.setAttribute('aria-label', editButton.title);
      editButton.addEventListener('click', (event) => {
        event.stopPropagation();
        if (isCustom) {
          editingBuiltinKey = null;
          edit(key);
        } else {
          editingBuiltinKey = editingBuiltinKey === key ? null : key;
          renderList();
        }
      });
      const removeButton = el('button', 'layer-custom-action danger');
      removeButton.type = 'button';
      removeButton.dataset.customRemove = key;
      setIcon(removeButton, 'clear', { size: 12 });
      removeButton.title = t('layer.customRemove');
      removeButton.setAttribute('aria-label', removeButton.title);
      removeButton.addEventListener('click', (event) => {
        event.stopPropagation();
        if (isCustom) remove(key);
        else removeBuiltin(key);
      });
      actions.append(editButton, removeButton);
      row.append(choose, actions);
      groupBox.append(row);

      if (!isCustom && editingBuiltinKey === key) {
        const inlineBar = el('div', 'layer-builtin-cat-bar');
        const inlineLabel = el('span', 'layer-builtin-cat-label', t('layer.customCategoryLabel'));
        const seg = el('div', 'layer-custom-cat-seg');
        for (const targetCat of CUSTOM_CATEGORIES) {
          const catBtn = el('button', `layer-custom-cat-btn${targetCat === cat ? ' active' : ''}`, t(catLabelKeys[targetCat]));
          catBtn.type = 'button';
          catBtn.addEventListener('click', (event) => {
            event.stopPropagation();
            setBuiltinCategory(key, targetCat);
          });
          seg.append(catBtn);
        }
        inlineBar.append(inlineLabel, seg);
        groupBox.append(inlineBar);
      }
    }
    ui.list.append(groupBox);
  }

  function relabel() {
    renderList();
    ui?.formView?.relabel?.();
  }

  return {
    bind,
    refreshProviders,
    setProviderStatus,
    entries: () => entries,
    savedPresetIds,
    quickAdd,
    providerLayer,
    ensureLayer,
    persist,
    clearForm,
    submit,
    edit,
    remove,
    ensurePresetActive,
    renderProviderList,
    add,
    renderList,
    relabel,
    isEditing: () => Boolean(ui?.form && !ui.form.hidden),
    headingKey: () => editingId ? 'layer.customEditTitle' : 'layer.customAddTitle',
    focusAdd: () => ui?.addButton?.focus({ preventScroll: true }),
    addButton: () => ui?.addButton,
  };
}
