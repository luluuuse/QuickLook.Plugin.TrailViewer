// The toolbox owns the window chrome; this module only builds its export settings page.
const SVG_NS = 'http://www.w3.org/2000/svg';

function buildOverlayImageIcon() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('compose-brand-icon');
  /** @type {Array<[string, Record<string, string>]>} */
  const shapes = [
    ['rect', { width: '100', height: '100', rx: '18', fill: '#f6f3ec' }],
    ['rect', { x: '12', y: '31', width: '50', height: '50', rx: '7', fill: '#ff7448' }],
    ['rect', { x: '38', y: '13', width: '50', height: '50', rx: '7', fill: '#1c5fd4', 'fill-opacity': '0.92' }],
    ['path', { d: 'M38 31h17a7 7 0 0 1 7 7v25H45a7 7 0 0 1-7-7V31Z', fill: '#17304d' }],
  ];
  for (const [tag, attrs] of shapes) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    svg.append(node);
  }
  return svg;
}

export function createExportPanel({
  el, t, node, settings, onChange, onExport, onShare, onCompose, onPreview, profileAvailable: initialProfileAvailable = true,
}) {
  let profileAvailable = Boolean(initialProfileAvailable);
  const pickers = [];
  const chips = [];
  let previewVersion = 0;

  /** A control that cannot be chosen right now: no elevation for a silhouette, no words on a bare track. */
  function chipUnavailable(field) {
    if (field === 'profile') return !profileAvailable;
    if (field === 'scrim') return settings.content === 'track';
    if (field === 'side') return settings.size === '4:3' || settings.content === 'track';
    return false;
  }

  function chipHint(spec) {
    if (spec.field === 'profile' && !profileAvailable) return t('export.profileUnavailable');
    if (spec.field === 'scrim' && settings.content === 'track') return t('export.scrimBareHint');
    if (spec.field === 'side' && (settings.size === '4:3' || settings.content === 'track')) {
      return t('export.sideUnavailable');
    }
    return t(spec.hint);
  }

  function formatGoLabel() {
    const fmt = (settings.format || 'png').toUpperCase();
    return t('export.goFormat', { format: fmt });
  }

  function paintStates() {
    for (const { buttons, values } of pickers) {
      buttons.forEach((button, index) => {
        const value = values[index];
        const active = settings[value.field] === value.key;
        button.classList.toggle('on', active);
        button.setAttribute('aria-pressed', String(active));
        button.title = value.hint ? t(value.hint) : value.label();
        button.setAttribute('aria-label', button.title);
      });
    }
    for (const spec of chips) {
      const disabled = chipUnavailable(spec.field);
      const active = !disabled && settings[spec.field] === spec.onValue;
      spec.button.disabled = disabled;
      spec.button.classList.toggle('on', active);
      spec.button.setAttribute('aria-pressed', String(active));
      spec.button.title = chipHint(spec);
      spec.button.setAttribute('aria-label', spec.button.title);
    }
    go.textContent = formatGoLabel();
    if (shareBtn) {
      shareBtn.hidden = (settings.format || 'png') !== 'png';
    }
  }

  const picker = (field, labelKey, values, { compact = false } = {}) => {
    const pick = el('div', compact ? 'pick compact' : 'pick');
    pick.dataset.field = field;
    pick.setAttribute('role', 'group');
    pick.setAttribute('aria-label', t(labelKey));
    const entries = values.map((v) => ({ ...v, field }));
    const buttons = entries.map((value) => {
      const active = settings[field] === value.key;
      const button = el('button', active ? 'option on' : 'option');
      button.type = 'button';
      button.setAttribute('aria-pressed', String(active));
      button.dataset.value = value.key;
      if (value.swatch) {
        const dot = el('span', `ink-dot is-${value.swatch}`);
        dot.setAttribute('aria-hidden', 'true');
        button.append(dot);
      }
      const textSpan = el('span', 'option-text', value.label());
      button.append(textSpan);
      button.addEventListener('click', () => {
        if (button.disabled) return;
        onChange(field, value.key);
        paintStates();
        void refreshPreview();
      });
      pick.append(button);
      return button;
    });
    if (compact) {
      pickers.push({ field, label: null, labelKey, pick, buttons, values: entries });
      return pick;
    }
    const row = el('div', 'row');
    row.dataset.field = field;
    const label = el('span', 'label', t(labelKey));
    row.append(label, pick);
    pickers.push({ field, row, label, labelKey, pick, buttons, values: entries });
    return row;
  };

  // 1. Live preview on top (what you see is what you get)
  const preview = el('div', 'toolbox-export-preview');
  preview.setAttribute('role', 'img');
  preview.setAttribute('aria-label', t('export.preview'));
  const previewCanvas = el('canvas');
  preview.append(previewCanvas);

  // 2. Two core segmented rows: aspect ratio & ink style
  const sizeRow = picker('size', 'export.size', [
    { key: '1:1', label: () => t('export.sizeSquare'), hint: 'export.sizeSquareHint' },
    { key: '9:16', label: () => t('export.sizePortrait'), hint: 'export.sizePortraitHint' },
    { key: '4:3', label: () => t('export.sizeLandscape'), hint: 'export.sizeLandscapeHint' },
  ]);
  const inkRow = picker('ink', 'export.ink', [
    { key: 'black', swatch: 'black', label: () => t('export.inkBlack'), hint: 'export.inkBlackHint' },
    { key: 'white', swatch: 'white', label: () => t('export.inkWhite'), hint: 'export.inkWhiteHint' },
    { key: 'swiss', swatch: 'swiss', label: () => t('export.inkSwiss'), hint: 'export.inkSwissHint' },
  ]);

  // 3. Compact 2x2 toggle chips for the four boolean refinements
  const chipGrid = el('div', 'toolbox-export-chips');
  const chipSpecs = [
    { field: 'scrim', onValue: 'soft', offValue: 'none', labelKey: 'export.chipScrim', hint: 'export.scrimSoftHint' },
    { field: 'profile', onValue: 'ele', offValue: 'off', labelKey: 'export.chipProfile', hint: 'export.profileOnHint' },
    { field: 'side', onValue: 'left', offValue: 'right', labelKey: 'export.chipSideLeft', hint: 'export.sideLeftHint' },
    { field: 'content', onValue: 'track', offValue: 'full', labelKey: 'export.chipTrackOnly', hint: 'export.contentTrackHint' },
  ];
  for (const spec of chipSpecs) {
    const btn = el('button', 'chip');
    btn.type = 'button';
    btn.dataset.field = spec.field;
    btn.dataset.value = spec.onValue;
    const textEl = el('span', 'chip-label', t(spec.labelKey));
    const dotEl = el('span', 'chip-dot');
    dotEl.setAttribute('aria-hidden', 'true');
    btn.append(textEl, dotEl);
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      const next = settings[spec.field] === spec.onValue ? spec.offValue : spec.onValue;
      onChange(spec.field, next);
      paintStates();
      void refreshPreview();
    });
    chipGrid.append(btn);
    chips.push({ ...spec, button: btn, textEl });
  }

  // 4. Unified footer: compact PNG|SVG + primary Export button, plus full-width Compose button with brand icon
  const footer = el('div', 'toolbox-export-footer');
  const primaryRow = el('div', 'toolbox-export-primary-row');
  const formatPick = picker('format', 'export.format', [
    { key: 'png', label: () => t('export.formatPng'), hint: 'export.formatPngHint' },
    { key: 'svg', label: () => t('export.formatSvg'), hint: 'export.formatSvgHint' },
  ], { compact: true });
  const go = el('button', 'go', formatGoLabel());
  go.type = 'button';
  go.addEventListener('click', () => onExport());
  /** @type {HTMLButtonElement | null} */
  let shareBtn = null;
  if (typeof onShare === 'function') {
    const btn = /** @type {HTMLButtonElement} */ (el('button', 'share-btn', t('mobile.shareImage')));
    btn.type = 'button';
    btn.title = t('mobile.shareImageHint');
    btn.setAttribute('aria-label', btn.title);
    btn.hidden = (settings.format || 'png') !== 'png';
    btn.addEventListener('click', () => onShare());
    shareBtn = btn;
    primaryRow.append(formatPick, go, btn);
  } else {
    primaryRow.append(formatPick, go);
  }

  const compose = el('button', 'compose');
  compose.type = 'button';
  compose.title = t('export.composeHint');
  compose.setAttribute('aria-label', compose.title);
  const composeLabel = el('span', 'compose-label', t('export.compose'));
  const composeArrow = el('span', 'compose-arrow', '\u2197');
  composeArrow.setAttribute('aria-hidden', 'true');
  compose.append(buildOverlayImageIcon(), composeLabel, composeArrow);
  compose.addEventListener('click', () => onCompose?.());

  footer.append(primaryRow, compose);
  node.replaceChildren(preview, sizeRow, inkRow, chipGrid, footer);
  paintStates();

  async function refreshPreview() {
    if (!onPreview) return;
    const version = ++previewVersion;
    preview.dataset.state = 'loading';
    try {
      const source = await onPreview({ ...settings });
      if (!source || version !== previewVersion) return;
      const scale = Math.min(236 / source.width, 108 / source.height);
      const width = Math.max(1, Math.round(source.width * scale));
      const height = Math.max(1, Math.round(source.height * scale));
      previewCanvas.width = width;
      previewCanvas.height = height;
      const context = previewCanvas.getContext('2d');
      context.clearRect(0, 0, width, height);
      context.drawImage(source, 0, 0, width, height);
      preview.dataset.size = settings.size;
      preview.dataset.ink = settings.ink;
      preview.dataset.scrim = settings.scrim;
      preview.dataset.content = settings.content;
      preview.dataset.side = settings.side || 'right';
      preview.dataset.profile = profileAvailable ? settings.profile : 'off';
      preview.dataset.state = 'ready';
    } catch {
      if (version === previewVersion) preview.dataset.state = 'failed';
    }
  }
  requestAnimationFrame(() => void refreshPreview());

  return {
    focus: () => go.focus({ preventScroll: true }),
    setProfileAvailable(nextAvailable) {
      const normalized = Boolean(nextAvailable);
      if (normalized === profileAvailable) return;
      profileAvailable = normalized;
      paintStates();
      void refreshPreview();
    },
    relabel() {
      go.textContent = formatGoLabel();
      if (shareBtn) {
        shareBtn.textContent = t('mobile.shareImage');
        shareBtn.title = t('mobile.shareImageHint');
        shareBtn.setAttribute('aria-label', shareBtn.title);
      }
      composeLabel.textContent = t('export.compose');
      compose.title = t('export.composeHint');
      compose.setAttribute('aria-label', compose.title);
      for (const { label, labelKey, pick, buttons, values } of pickers) {
        if (label) label.textContent = t(labelKey);
        pick.setAttribute('aria-label', t(labelKey));
        buttons.forEach((button, index) => {
          const textNode = button.querySelector('.option-text');
          if (textNode) textNode.textContent = values[index].label();
        });
      }
      for (const spec of chips) {
        spec.textEl.textContent = t(spec.labelKey);
      }
      paintStates();
      preview.setAttribute('aria-label', t('export.preview'));
      void refreshPreview();
    },
  };
}
