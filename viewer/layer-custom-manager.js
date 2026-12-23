import { CUSTOM_LIMITS, createCustomLayer, customEntryDisplayName, normalizeEntry, saveCustomLayers } from './custom-layers.js';
import { iconElement, setIcon } from './icons.js';
import { writeStored } from './storage.js';

/**
 * Owns custom-source entries, form state, persistence and status rendering.
 * @param {any} opts
 */
export function createCustomSourceManager({
  L, el, t, map, LAYERS, PROVIDERS, layers, initialEntries,
  registerProvider, unregisterProvider, getCurrent, getCurrentCategory,
  getNoMapReturn, setNoMapReturn, select, renderMenu, getMenuOpen,
  updateMenuButton, showCustomView, onCustomSave, onCustomError,
  showToast = null,
}) {
  /** @type {((msg: string, ms?: number, kind?: string, opts?: any) => void) | null} */
  const notifyToast = typeof showToast === 'function' ? showToast : null;
  let entries = initialEntries || [];
  const errors = new Set();
  const states = new Map();
  let editingId = null;
  let ui = null;

  function bind(next) {
    ui = next;
    refreshProviders();
    renderProviderList();
    renderList();
  }

  function inCustomView() {
    return Boolean(ui?.isCustomView?.());
  }

  function refreshProviders() {
    for (const id of Object.keys(LAYERS.custom.providers)) unregisterProvider(id);
    for (const entry of entries) registerProvider(entry);
  }

  function providerLayer(entry) {
    const layer = createCustomLayer(L, entry);
    let warned = false;
    let loadedTiles = 0;
    let failedTiles = 0;
    const setState = (state) => {
      if (states.get(entry.id) === state) return;
      states.set(entry.id, state);
      renderList();
    };
    setState('loading');
    layer.on('tileerror', () => {
      failedTiles += 1;
      errors.add(entry.id);
      setState(loadedTiles > 0 ? 'limited' : 'error');
      renderList();
      renderMenu();
      if (!warned) {
        warned = true;
        onCustomError();
      }
    });
    layer.on('tileload', () => {
      loadedTiles += 1;
      errors.delete(entry.id);
      setState(failedTiles > 0 ? 'limited' : 'ready');
      renderList();
      renderMenu();
    });
    return layer;
  }

  function ensureLayer(id) {
    const entry = LAYERS.custom.providers[id]?.custom;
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
    if (wasCurrent && PROVIDERS[current]) {
      delete layers[current];
      ensureLayer(current).addTo(map);
      updateMenuButton();
    }
    if (getCurrentCategory() === 'custom' && !PROVIDERS[current]) {
      select('road.osm', true, { keepMenu: true });
    }
    renderMenu();
  }

  function clearForm() {
    editingId = null;
    if (!ui?.form) return;
    ui.formView.reset();
    ui.form.hidden = true;
    if (ui.keySection) ui.keySection.hidden = false;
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
    const next = entries.filter((entry) => entry.id !== editingId);
    const saved = normalizeEntry(draft, next.length);
    if (!saved) { ui.formView.showError('token'); return; }
    next.push(saved);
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
    if (getNoMapReturn() === id) setNoMapReturn(remaining[0]?.id || 'road.osm');
    if (wasCurrent) {
      select(remaining[0]?.id || 'road.osm', true, { keepMenu: true });
    }
    delete layers[id];
    errors.delete(id);
    states.delete(id);
    entries = remaining;
    persist();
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
    return new Set(entries.map((entry) => entry.presetId).filter(Boolean));
  }

  function quickAdd(preset) {
    if (!preset) return false;
    const existing = entries.find((entry) => (preset.presetId && entry.presetId === preset.presetId)
      || (preset.url && entry.url === preset.url));
    if (existing) {
      clearForm();
      select(existing.id, true, { keepMenu: true });
      showCustomView({ focus: false });
      return true;
    }
    if (entries.length >= CUSTOM_LIMITS.maxEntries) return false;
    const saved = normalizeEntry(preset, entries.length);
    if (!saved) return false;
    entries = [...entries, saved];
    persist();
    clearForm();
    select(saved.id, true, { keepMenu: true });
    showCustomView({ focus: false });
    ui?.addButton?.focus({ preventScroll: true });
    return true;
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
        button.append(check, label);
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
    if (ui.keySection) ui.keySection.hidden = true;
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
    ui.list.hidden = editing;
    ui.addButton.hidden = editing;
    ui.empty.hidden = editing || entries.length > 0;
    ui.count.hidden = editing;
    ui.count.textContent = `${entries.length}/${CUSTOM_LIMITS.maxEntries}`;
    ui.list.replaceChildren();
    for (const entry of entries) {
      const state = states.get(entry.id) || '';
      const row = el('div', `layer-custom-row${entry.id === current ? ' active' : ''}`);
      const choose = el('button', 'layer-custom-select');
      choose.type = 'button';
      choose.dataset.customSelect = entry.id;
      choose.setAttribute('role', 'radio');
      choose.setAttribute('aria-checked', String(entry.id === current));
      const check = el('span', 'layer-custom-check');
      if (entry.id === current) check.append(iconElement('check', { size: 12 }));
      choose.append(check);
      const copy = el('div', 'layer-custom-copy');
      const title = el('span', 'layer-custom-name', customEntryDisplayName(entry, t));
      title.title = entry.url;
      let host = '';
      try { host = new URL(entry.url.replaceAll('{s}', 'a')).host; } catch { host = entry.url; }
      const meta = el('span', 'layer-custom-meta');
      meta.append(el('span', 'layer-custom-host', host));
      if (state) {
        meta.append(el('span', `layer-custom-status ${state}`, t({
          loading: 'layer.customStatusLoading',
          ready: 'layer.customStatusReady',
          limited: 'layer.customStatusLimited',
          error: 'layer.customStatusError',
        }[state])));
      }
      copy.append(title, meta);
      choose.append(copy);
      choose.addEventListener('click', (event) => {
        event.stopPropagation();
        select(entry.id, true, { keepMenu: true });
        renderList();
      });
      const actions = el('div', 'layer-custom-actions');
      const editButton = el('button', 'layer-custom-action');
      editButton.type = 'button';
      editButton.dataset.customEdit = entry.id;
      setIcon(editButton, 'edit', { size: 12 });
      editButton.title = t('layer.customEdit');
      editButton.setAttribute('aria-label', editButton.title);
      editButton.addEventListener('click', () => edit(entry.id));
      const removeButton = el('button', 'layer-custom-action danger');
      removeButton.type = 'button';
      removeButton.dataset.customRemove = entry.id;
      setIcon(removeButton, 'clear', { size: 12 });
      removeButton.title = t('layer.customRemove');
      removeButton.setAttribute('aria-label', removeButton.title);
      removeButton.addEventListener('click', (event) => {
        event.stopPropagation();
        remove(entry.id);
      });
      actions.append(editButton, removeButton);
      row.append(choose, actions);
      ui.list.append(row);
    }
  }

  function relabel() {
    renderList();
    ui?.formView?.relabel?.();
  }

  return {
    bind,
    refreshProviders,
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
