import { iconElement, iconMarkup, setIcon } from './icons.js';
import { LANG_NAMES } from './i18n.js';
import { createAttachmentTool } from './toolbox-attachments.js';
import { createToolboxMain } from './toolbox-main.js';
import { createUpdateTool } from './toolbox-update.js';

/**
 * One map-corner entry for task tools. Every tool page shares this panel, header and back navigation.
 */
export function createToolbox({
  L,
  map,
  el,
  t,
  formatDistance,
  measurement,
  copyText,
  showToast,
  coordinatePoints = () => ({}),
  focusCoordinate = (point) => point,
  onCoordinateWeather,
  coordSystem = () => 'wgs84',
  setCoordSystem = /** @type {(next: string) => void} */ (() => {}),
  openExternal,
  attachmentItems = [],
  onExportAttachments,
  exportAvailable,
  mountExportView,
  onWeather,
  weatherAvailable,
  weatherModes = [],
  weatherCategories = [],
  weatherProvidersByCategory = {},
  weatherCategory = () => 'weather',
  setWeatherCategory = /** @type {(next: string) => void} */ (() => {}),
  weatherProviderForCategory = /** @type {(category: string) => string} */ (() => 'windy'),
  weatherProvider = () => 'windy',
  setWeatherProvider = /** @type {(category: string, next: string) => void} */ (() => {}),
  weatherHasElevation = () => true,
  sunTimes = () => null,
  editAvailable = () => true,
  onEdit,
  compareAvailable = () => true,
  compareCount = () => 0,
  compareLabel = () => '',
  onCompareTrack,
  currentVersion = '',
  hasHost = false,
  onCheckUpdate,
  onDownloadUpdate,
  onIgnoreUpdate,
  onOpenUpdateRelease,
  lang = () => 'zh',
  setLang = () => false,
  theme = () => 'classic',
  setTheme = /** @type {(next: string) => boolean} */ (() => false),
  themeModes = [],
  unitSystem = () => 'metric',
  onToggleUnitSystem,
  cloudShareEnabled = () => false,
  onToggleCloudShare,
  onOpen,
  onLayoutChange,
  onExit3d,
}) {
  const lifecycle = new AbortController();
  // Declared with their real signatures: the defaults below are zero-argument stubs, and TypeScript would
  // otherwise infer those stubs as the only shape the callers may use.
  /** @type {() => string} */
  const readLang = lang;
  /** @type {(next: string) => boolean} */
  const writeLang = setLang;
  /** @type {() => string} */
  const readTheme = theme;
  /** @type {(next: string) => boolean} */
  const writeTheme = setTheme;
  /** @type {() => string} */
  const readWeatherCategory = weatherCategory;
  /** @type {(next: string) => void} */
  const writeWeatherCategory = setWeatherCategory;
  /** @type {(category: string) => string} */
  const readProviderForCategory = weatherProviderForCategory;
  /** @type {() => string} */
  const readWeatherProvider = weatherProvider;
  /** @type {(category: string, next: string) => void} */
  const writeWeatherProvider = setWeatherProvider;
  let open = false;
  let button = null;
  let panel = null;
  let closeButton = null;
  let helpButton = null;
  let unitButton = null;
  let unitText = null;
  let langButton = null;
  let langText = null;
  let cloudShareButton = null;
  let shortcutsView = null;
  let shortcutsBack = null;
  const shortcutRows = [];
  let exportView = null;
  let exportBack = null;
  let exportSettingsContainer = null;
  let exportSettingsPanel = null;
  let themesView = null;
  let themesBack = null;
  let themesTitle = null;
  let themesList = null;
  let view = 'main';
  // Where the shortcut page goes back to. It is opened from any page, so the back action returns to that
  // page rather than always to the menu.
  let shortcutReturn = 'main';
  // The measure page is a mode, not just a page: entering measurement opens it, and only leaving measurement
  // closes it. Remembering the previous state keeps a back press from being undone by the next render.
  let measureWasActive = false;

  function showView(next) {
    if (next === 'coordinate' || next === 'measure') onExit3d?.();
    if (next !== 'coordinate') coordinates.stop();
    view = next;
    if (next === 'export' && exportSettingsContainer && !exportSettingsPanel) {
      exportSettingsPanel = mountExportView?.(exportSettingsContainer) || null;
    }
    render();
    if (next === 'coordinate') coordinates.begin();
  }

  function toggleShortcuts() {
    if (view === 'shortcuts') {
      showView(shortcutReturn);
      return;
    }
    shortcutReturn = view;
    showView('shortcuts');
  }

  const coordHost = el('div', 'toolbox-subview toolbox-coordinate');
  coordHost.hidden = true;
  let realCoordinates = null;
  let coordinatesPromise = null;
  let coordinatesDestroyed = false;
  let pendingCoordBegin = false;
  function ensureCoordinates() {
    if (realCoordinates) return Promise.resolve(realCoordinates);
    if (!coordinatesPromise) {
      coordinatesPromise = import('./toolbox-coordinates.js').then(({ createCoordinateTool }) => {
        if (coordinatesDestroyed) return null;
        realCoordinates = createCoordinateTool({
          L,
          map,
          el,
          t,
          copyText,
          showToast,
          coordinatePoints,
          focusCoordinate,
          snapMarker: measurement.snapCoordinate,
          panel: () => panel,
          onBack: () => showView('main'),
          weatherProvider: readWeatherProvider,
          coordSystem,
          setCoordSystem,
          openExternal,
          onWeather: (point) => {
            onCoordinateWeather?.(point);
          },
          renderToolbox: () => render(),
        });
        realCoordinates.view.hidden = coordHost.hidden;
        coordHost.replaceWith(realCoordinates.view);
        realCoordinates.relabel();
        realCoordinates.render();
        if (pendingCoordBegin && view === 'coordinate') {
          pendingCoordBegin = false;
          realCoordinates.begin();
          render();
        }
        return realCoordinates;
      }).catch((err) => {
        coordinatesPromise = null;
        throw err;
      });
    }
    return coordinatesPromise;
  }
  const coordinates = {
    get view() { return realCoordinates ? realCoordinates.view : coordHost; },
    begin() {
      if (realCoordinates) {
        realCoordinates.begin();
        return;
      }
      pendingCoordBegin = true;
      ensureCoordinates().catch(() => {});
    },
    stop() {
      pendingCoordBegin = false;
      realCoordinates?.stop();
    },
    isActive: () => Boolean(realCoordinates?.isActive()),
    render() { realCoordinates?.render(); },
    relabel() { realCoordinates?.relabel(); },
    destroy() {
      coordinatesDestroyed = true;
      pendingCoordBegin = false;
      realCoordinates?.destroy();
    },
  };
  const attachments = createAttachmentTool({
    el,
    t,
    attachmentItems,
    onExport: onExportAttachments,
    onBack: () => showView('main'),
    renderToolbox: () => render(),
    showToast,
  });
  const measureHost = el('div', 'toolbox-subview toolbox-measure');
  measureHost.hidden = true;
  let realMeasureTool = null;
  let measureToolPromise = null;
  let measureToolDestroyed = false;
  let pendingMeasureStart = false;
  let pendingMeasureFocus = false;
  function ensureMeasureTool() {
    if (realMeasureTool) return Promise.resolve(realMeasureTool);
    if (!measureToolPromise) {
      measureToolPromise = import('./toolbox-measure.js').then(({ createMeasureTool }) => {
        if (measureToolDestroyed) return null;
        realMeasureTool = createMeasureTool({
          el,
          t,
          formatDistance,
          measurement,
          map,
          showToast,
          // Returning to the main toolbox ends the active measurement session by default.
          onBack: () => {
            if (measurement.active()) measurement.stop();
            showView('main');
          },
        });
        realMeasureTool.view.hidden = measureHost.hidden;
        measureHost.replaceWith(realMeasureTool.view);
        realMeasureTool.relabel();
        realMeasureTool.render();
        if (pendingMeasureStart) {
          pendingMeasureStart = false;
          realMeasureTool.start();
        }
        if (pendingMeasureFocus) {
          pendingMeasureFocus = false;
          requestAnimationFrame(() => realMeasureTool?.focusFinish());
        }
        return realMeasureTool;
      }).catch((err) => {
        measureToolPromise = null;
        throw err;
      });
    }
    return measureToolPromise;
  }
  const measureTool = {
    get view() { return realMeasureTool ? realMeasureTool.view : measureHost; },
    get stopButton() { return realMeasureTool?.stopButton || null; },
    start() {
      if (realMeasureTool) {
        realMeasureTool.start();
        return;
      }
      pendingMeasureStart = true;
      measurement.start();
      ensureMeasureTool().catch(() => {});
    },
    focusFinish() {
      if (realMeasureTool) {
        realMeasureTool.focusFinish();
        return;
      }
      pendingMeasureFocus = true;
      ensureMeasureTool().catch(() => {});
    },
    render() {
      if (realMeasureTool) {
        realMeasureTool.render();
      } else if (view === 'measure' || measurement.active()) {
        ensureMeasureTool().catch(() => {});
      }
    },
    relabel() { realMeasureTool?.relabel(); },
    destroy() {
      measureToolDestroyed = true;
      pendingMeasureStart = false;
      pendingMeasureFocus = false;
      realMeasureTool?.destroy();
    },
  };
  const updateTool = createUpdateTool({
    el,
    t,
    lang: readLang,
    currentVersion,
    hasHost,
    onCheck: onCheckUpdate,
    onDownload: onDownloadUpdate,
    onIgnore: onIgnoreUpdate,
    onOpenRelease: onOpenUpdateRelease,
    onBack: () => showView('main'),
    onStateChange: () => render(),
    showToast,
  });
  const main = createToolboxMain({
    el,
    t,
    exportAvailable,
    editAvailable,
    compareAvailable,
    compareCount,
    compareLabel,
    onCompareTrack,
    weatherAvailable,
    weatherHasElevation,
    sunTimes,
    weatherModes,
    weatherCategories,
    weatherProvidersByCategory,
    initialWeatherCategory: readWeatherCategory(),
    initialWeatherProviders: Object.fromEntries(
      weatherCategories.map((cat) => [cat, readProviderForCategory(cat)]),
    ),
    onWeatherCategoryChange: (category) => {
      writeWeatherCategory(category);
      coordinates.render();
    },
    onWeatherProviderChange: (category, provider) => {
      writeWeatherProvider(category, provider);
      coordinates.render();
    },
    theme: readTheme,
    themeModes,
    onMeasure: () => startMeasure(),
    onCoordinates: () => {
      if (measurement.active()) measurement.stop();
      showView('coordinate');
    },
    onExport: () => {
      if (measurement.active()) measurement.stop();
      showView('export');
      requestAnimationFrame(() => exportSettingsPanel?.focus());
    },
    onAttachments: () => {
      if (measurement.active()) measurement.stop();
      showView('attachments');
    },
    onEdit: () => onEdit?.(),
    onWeather: (mode, provider) => onWeather?.(mode, provider),
    onThemes: () => {
      if (measurement.active()) measurement.stop();
      showView('themes');
    },
    onUpdate: () => {
      if (measurement.active()) measurement.stop();
      showView('update');
      const st = updateTool.getState();
      if (st.status === 'idle' || st.status === 'error') updateTool.triggerCheck(true);
    },
    onClose: () => closePanel(),
  });

  function render() {
    if (!panel) return;
    const summary = measurement.summary();
    const active = measurement.active();
    const updateState = updateTool.getState();
    const hasUpdateBadge = Boolean(updateState?.hasUpdate);
    button?.classList.toggle('active', active);
    button?.classList.toggle('has-update', hasUpdateBadge);
    button?.setAttribute('aria-pressed', String(active));
    const description = active
      ? `${t('toolbox.toggle')} · ${t('measure.active')}`
      : (hasUpdateBadge
        ? `${t('toolbox.toggle')} · ${t('update.newBadge', { version: `v${updateState.latestVersion}` })}`
        : t('toolbox.toggle'));
    button?.setAttribute('title', description);
    button?.setAttribute('aria-label', description);

    coordinates.render();
    const attachmentCounts = attachments.render();
    main.render({ active, summary, attachmentCounts, updateState });
    measureTool.render();
    updateTool.render();

    // Entering measurement switches to its page; leaving it closes that page. Both are the measuring mode's
    // own transitions, so a language switch or a layout refresh does not pull the page out from under the user.
    if (active && !measureWasActive) {
      if (view === 'coordinate') coordinates.stop();
      view = 'measure';
    } else if (!active && measureWasActive && view === 'measure') {
      view = 'main';
    }
    measureWasActive = active;
    main.view.hidden = view !== 'main';
    measureTool.view.hidden = view !== 'measure';
    coordinates.view.hidden = view !== 'coordinate';
    attachments.view.hidden = view !== 'attachments';
    exportView.hidden = view !== 'export';
    shortcutsView.hidden = view !== 'shortcuts';
    updateTool.view.hidden = view !== 'update';
    if (themesView) {
      themesView.hidden = view !== 'themes';
      const currentTheme = readTheme();
      for (const card of themesList?.querySelectorAll('[data-theme-option]') || []) {
        card.setAttribute('aria-pressed', String(card.dataset.themeOption === currentTheme));
      }
    }
    helpButton.classList.toggle('active', view === 'shortcuts');
    helpButton.setAttribute('aria-pressed', String(view === 'shortcuts'));
    renderUnitToggle();
    renderLanguage();
    renderCloudShare();
  }

  function renderUnitToggle() {
    if (!unitButton || !unitText) return;
    const current = unitSystem?.() === 'imperial' ? 'imperial' : 'metric';
    const modeLabel = t(`units.${current}`);
    unitText.textContent = t(current === 'imperial' ? 'units.imperialShort' : 'units.metricShort');
    unitButton.dataset.unitSystem = current;
    const title = t('units.switchTitle', { mode: modeLabel });
    unitButton.title = title;
    unitButton.setAttribute('aria-label', title);
  }

  /**
   * One button, not a pair of options: a globe marks the control as a language switch and the glyph beside it
   * names the language in use, so a click flips to the other one. The tooltip names the target in that
   * language's own words -- "English" on a Chinese page, "中文" on an English one -- because naming it in the
   * current interface language only repeated what the button already said.
   */
  function renderLanguage() {
    if (!langButton) return;
    const current = readLang();
    const target = current === 'zh' ? 'en' : 'zh';
    langButton.title = LANG_NAMES[target];
    langButton.setAttribute('aria-label', t('toolbox.languageSwitch', {
      current: LANG_NAMES[current],
      target: LANG_NAMES[target],
    }));
    langText.textContent = current === 'zh' ? '中' : 'EN';
  }

  function renderCloudShare() {
    if (!cloudShareButton) return;
    const on = Boolean(cloudShareEnabled?.());
    const stateLabel = t(on ? 'toolbox.cloudShareOn' : 'toolbox.cloudShareOff');
    cloudShareButton.classList.toggle('is-active', on);
    cloudShareButton.setAttribute('aria-pressed', String(on));
    if (!cloudShareButton.querySelector('.route-share-icon')) {
      setIcon(cloudShareButton, 'route-share', { size: 15, className: 'ui-icon toolbox-cloud-share-icon route-share-icon' });
    }
    cloudShareButton.title = `${t('toolbox.cloudShare')}: ${stateLabel}\n${t('recap.cloudShareTitle')}`;
    cloudShareButton.setAttribute('aria-label', `${t('toolbox.cloudShare')}: ${stateLabel}`);
  }

  function openPanel({ focus = true } = {}) {
    if (!panel || open) return;
    onOpen?.();
    open = true;
    panel.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    render();
    onLayoutChange?.();
    if (focus) {
      requestAnimationFrame(() => {
        const target = view === 'measure'
          ? measureTool.stopButton
          : view === 'coordinate'
            ? coordinates.view.querySelector('[data-coordinate="start"]:not(:disabled)')
              || coordinates.view.querySelector('[data-coordinate="center"]')
            : view === 'attachments'
              ? attachments.view.querySelector('.toolbox-back')
            : view === 'export'
              ? exportBack
              : view === 'shortcuts'
                ? shortcutsBack
                : main.measureButton;
        target?.focus({ preventScroll: true });
      });
    }
  }

  function closePanel({ restoreFocus = false } = {}) {
    if (!open) return;
    coordinates.stop();
    if (['coordinate', 'attachments', 'export', 'shortcuts', 'themes'].includes(view)) view = 'main';
    open = false;
    panel.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    onLayoutChange?.();
    if (restoreFocus && button.isConnected) button.focus({ preventScroll: true });
  }

  function startMeasure() {
    view = 'measure';
    measureTool.start();
    render();
    requestAnimationFrame(() => measureTool.focusFinish());
  }

  const Control = L.Control.extend({
    options: { position: 'topright' },
    onAdd() {
      const bar = el('div', 'toolbox-switch leaflet-bar');
      button = el('button');
      button.type = 'button';
      button.dataset.toolbox = 'open';
      button.setAttribute('aria-haspopup', 'dialog');
      button.setAttribute('aria-expanded', 'false');
      button.setAttribute('aria-controls', 'toolbox-panel');
      button.setAttribute('aria-pressed', 'false');
      button.innerHTML = iconMarkup('toolbox');
      button.addEventListener('click', () => {
        if (open) closePanel({ restoreFocus: true });
        else openPanel();
      });
      bar.append(button);

      panel = el('div', 'toolbox-panel');
      panel.id = 'toolbox-panel';
      panel.hidden = true;
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-labelledby', 'toolbox-heading');

      const header = el('div', 'toolbox-header');
      const heading = el('strong', 'toolbox-heading', t('toolbox.title'));
      heading.id = 'toolbox-heading';
      unitButton = el('button', 'toolbox-lang toolbox-unit-toggle');
      unitButton.type = 'button';
      unitButton.dataset.tool = 'units';
      unitText = el('span', 'toolbox-lang-text', '');
      unitButton.append(unitText);
      unitButton.addEventListener('click', () => {
        onToggleUnitSystem?.();
        renderUnitToggle();
      });
      // One control, one click: the button names the language in use and the arrow says it flips.
      langButton = el('button', 'toolbox-lang');
      langButton.type = 'button';
      langButton.dataset.lang = 'switch';
      langText = el('span', 'toolbox-lang-text', '');
      // Globe first, then the language in use: the icon says "this is about language", the glyph says which
      // one is on. One element each, so neither has to do two jobs.
      langButton.append(
        iconElement('globe', { size: 13, className: 'ui-icon toolbox-lang-icon' }),
        langText,
      );
      langButton.addEventListener('click', () => {
        writeLang(readLang() === 'zh' ? 'en' : 'zh');
      });
      cloudShareButton = el('button', 'toolbox-lang toolbox-cloud-share');
      cloudShareButton.type = 'button';
      cloudShareButton.dataset.tool = 'cloud-share';
      cloudShareButton.addEventListener('click', () => {
        onToggleCloudShare?.();
        renderCloudShare();
      });
      helpButton = el('button', 'toolbox-help');
      helpButton.type = 'button';
      helpButton.dataset.toolbox = 'shortcuts';
      setIcon(helpButton, 'circle-help');
      helpButton.addEventListener('click', () => toggleShortcuts());
      closeButton = el('button', 'toolbox-close');
      closeButton.type = 'button';
      setIcon(closeButton, 'close');
      closeButton.addEventListener('click', () => closePanel({ restoreFocus: true }));
      header.append(heading, unitButton, langButton, cloudShareButton, helpButton, closeButton);

      shortcutsView = el('section', 'toolbox-subview toolbox-shortcut-page');
      shortcutsView.hidden = true;
      shortcutsBack = el('button', 'toolbox-back');
      shortcutsBack.type = 'button';
      shortcutsBack.append(iconElement('arrow-left'), el('span', null, t('toolbox.back')));
      shortcutsBack.addEventListener('click', () => showView(shortcutReturn));
      const shortcutsTitle = el('h2', 'toolbox-subtitle', t('toolbox.help'));
      const shortcutsHint = el('p', 'toolbox-subhint', t('toolbox.helpHint'));
      // One two-column table: seven shortcuts in four rows, so the reference fits the panel without scrolling.
      const shortcutList = el('div', 'toolbox-shortcut-list');
      shortcutList.setAttribute('role', 'list');
      for (const [keys, labelKey] of [
        ['Ctrl+K', 'palette.shortcut'],
        ['W', 'toolbox.shortcutMarkers'],
        ['S', 'toolbox.shortcutChrome'],
        ['A / D', 'toolbox.shortcutNav'],
        ['Q / E', 'toolbox.shortcutMap'],
        ['C', 'toolbox.shortcutLocate'],
        ['M', 'toolbox.shortcutMeasure'],
        ['T', 'toolbox.shortcutToolbox'],
        ['P', 'toolbox.shortcutProfile'],
        ['L', 'toolbox.shortcutColor'],
        ['X', 'toolbox.shortcutNoMap'],
        ['1 – 6', 'editor.shortcut.tools'],
      ]) {
        const row = el('div', 'toolbox-shortcut-row');
        row.setAttribute('role', 'listitem');
        const key = el('kbd', 'control-key toolbox-shortcut-keys', keys);
        const label = el('span', 'toolbox-shortcut-label', t(labelKey));
        label.dataset.labelKey = labelKey;
        row.append(key, label);
        shortcutList.append(row);
        shortcutRows.push(label);
      }
      shortcutsView.append(shortcutsBack, shortcutsTitle, shortcutsHint, shortcutList);

      exportView = el('section', 'toolbox-subview toolbox-export');
      exportView.hidden = true;
      exportBack = el('button', 'toolbox-back');
      exportBack.type = 'button';
      exportBack.append(iconElement('arrow-left'), el('span', null, t('toolbox.back')));
      exportBack.addEventListener('click', () => showView('main'));
      exportView.append(
        exportBack,
        el('h2', 'toolbox-subtitle', t('export.panel')),
        el('p', 'toolbox-subhint', t('export.panelHint')),
      );
      exportSettingsContainer = el('div', 'toolbox-export-settings');
      exportView.append(exportSettingsContainer);

      const THEME_TRACK = {
        classic: { stroke: '#3b9eff', casing: '#141618', startFill: '#1c1f22', endRing: '#ffffff' },
        ios: { stroke: '#007aff', casing: '#ffffff', startFill: '#f4f9ff', endRing: '#ffffff' },
        nordic: { stroke: '#1b65c4', casing: '#ffffff', startFill: '#ffffff', endRing: '#ffffff' },
        forest: { stroke: '#34d399', casing: '#0e1813', startFill: '#13221b', endRing: '#ecfdf5' },
        slate: { stroke: '#f04b3d', casing: '#121923', startFill: '#18212d', endRing: '#ffffff' },
        desert: { stroke: '#f59e38', casing: '#17120e', startFill: '#241b15', endRing: '#fff7ed' },
        swiss: { stroke: '#df2b1d', casing: '#f5f1e6', startFill: '#f5f1e6', endRing: '#ffffff' },
      };
      themesView = el('section', 'toolbox-subview toolbox-themes');
      themesView.hidden = true;
      themesBack = el('button', 'toolbox-back');
      themesBack.type = 'button';
      themesBack.append(iconElement('arrow-left'), el('span', null, t('toolbox.back')));
      themesBack.addEventListener('click', () => showView('main'));
      themesTitle = el('h2', 'toolbox-subtitle', t('theme.panelTitle'));
      themesList = el('div', 'toolbox-theme-list');
      themesList.setAttribute('role', 'group');
      themesList.setAttribute('aria-label', t('theme.label'));
      for (const mode of themeModes) {
        const card = el('button', 'toolbox-theme-card');
        card.type = 'button';
        card.dataset.themeOption = mode;
        const label = t(`theme.${mode}`);
        card.title = t(`theme.${mode}Hint`);
        card.setAttribute('aria-label', label);
        card.setAttribute('aria-pressed', String(readTheme() === mode));

        const preview = el('span', 'toolbox-theme-preview');
        preview.dataset.themePreview = mode;
        preview.setAttribute('aria-hidden', 'true');
        const trackColors = THEME_TRACK[mode] || THEME_TRACK.classic;
        preview.innerHTML =
          '<span class="ttp-bar"></span>'
          + '<svg class="ttp-route" viewBox="0 0 60 40" aria-hidden="true">'
          + `<path d="M10 29 C 19 28, 22 14, 31 18 S 43 24, 50 14" fill="none" stroke="${trackColors.casing}" stroke-width="4" stroke-linecap="round" opacity="0.9"/>`
          + `<path d="M10 29 C 19 28, 22 14, 31 18 S 43 24, 50 14" fill="none" stroke="${trackColors.stroke}" stroke-width="2.1" stroke-linecap="round"/>`
          + `<circle cx="10" cy="29" r="2.2" fill="${trackColors.startFill}" stroke="${trackColors.stroke}" stroke-width="1.3"/>`
          + `<circle cx="50" cy="14" r="2.3" fill="${trackColors.stroke}" stroke="${trackColors.endRing}" stroke-width="0.9"/></svg>`;

        const name = el('span', 'toolbox-theme-card-name', label);
        card.append(preview, name);
        card.addEventListener('click', () => {
          writeTheme(mode);
          render();
        });
        themesList.append(card);
      }
      themesView.append(themesBack, themesTitle, themesList);

      panel.append(
        header,
        main.view,
        coordinates.view,
        attachments.view,
        exportView,
        themesView,
        shortcutsView,
        measureTool.view,
        updateTool.view,
      );
      helpButton.title = t('toolbox.help');
      helpButton.setAttribute('aria-label', t('toolbox.help'));
      helpButton.setAttribute('aria-pressed', 'false');
      closeButton.title = t('toolbox.close');
      closeButton.setAttribute('aria-label', t('toolbox.close'));

      bar.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape' || !open) return;
        event.preventDefault();
        if (coordinates.isActive()) {
          coordinates.stop();
          render();
          return;
        }
        if (view !== 'main') {
          showView('main');
          return;
        }
        closePanel({ restoreFocus: true });
      }, { signal: lifecycle.signal });
      bar.append(panel);
      L.DomEvent.disableClickPropagation(bar);
      L.DomEvent.disableScrollPropagation(bar);
      map.on('click', closePanel);
      return bar;
    },
  });
  map.addControl(new Control());

  measurement.subscribe(render);
  render();

  return {
    open: () => openPanel(),
    openView: (name) => {
      if (name === 'export') {
        if (!exportAvailable()) return false;
        if (measurement.active()) measurement.stop();
        if (!open) openPanel({ focus: false });
        showView('export');
        requestAnimationFrame(() => exportSettingsPanel?.focus());
        return true;
      }
      if (name === 'attachments') {
        if (measurement.active()) measurement.stop();
        if (!open) openPanel({ focus: false });
        showView('attachments');
        return true;
      }
      return false;
    },
    close: () => closePanel(),
    toggle: () => (open ? closePanel() : openPanel()),
    isOpen: () => open,
    isView: (name) => open && view === name,
    // The shortcut page is opened from any page, so its back action has to return where it came from.
    toggleShortcuts,
    weatherMode: main.weatherMode,
    isWeatherModeEnabled: main.isWeatherModeEnabled,
    setWeatherMode: main.setWeatherMode,
    weatherCategory: main.weatherCategory,
    setWeatherCategory: main.setWeatherCategory,
    weatherProvider: main.weatherProvider,
    setWeatherProvider: main.setWeatherProvider,
    applyUpdateStatus: updateTool.applyStatus,
    applyUpdateProgress: updateTool.applyProgress,
    applyUpdateDownloadResult: updateTool.applyDownloadResult,
    render: () => render(),
    refreshTheme: () => render(),
    destroy() {
      lifecycle.abort();
      coordinates.destroy();
      measureTool.destroy();
      map.off('click', closePanel);
    },
    relabel() {
      document.getElementById('toolbox-heading').textContent = t('toolbox.title');
      helpButton.title = t('toolbox.help');
      helpButton.setAttribute('aria-label', t('toolbox.help'));
      closeButton.title = t('toolbox.close');
      closeButton.setAttribute('aria-label', t('toolbox.close'));
      main.relabel();
      coordinates.relabel();
      attachments.relabel();
      exportBack.querySelector('span').textContent = t('toolbox.back');
      exportView.querySelector('.toolbox-subtitle').textContent = t('export.panel');
      exportView.querySelector('.toolbox-subhint').textContent = t('export.panelHint');
      shortcutsBack.querySelector('span').textContent = t('toolbox.back');
      shortcutsView.querySelector('.toolbox-subtitle').textContent = t('toolbox.help');
      shortcutsView.querySelector('.toolbox-subhint').textContent = t('toolbox.helpHint');
      if (themesView) {
        themesBack.querySelector('span').textContent = t('toolbox.back');
        themesTitle.textContent = t('theme.panelTitle');
        themesList.setAttribute('aria-label', t('theme.label'));
        for (const card of themesList.querySelectorAll('[data-theme-option]')) {
          const mode = card.dataset.themeOption;
          const label = t(`theme.${mode}`);
          card.title = t(`theme.${mode}Hint`);
          card.setAttribute('aria-label', label);
          card.querySelector('.toolbox-theme-card-name').textContent = label;
        }
      }
      for (const label of shortcutRows) label.textContent = t(label.dataset.labelKey);
      exportSettingsPanel?.relabel();
      measureTool.relabel();
      updateTool.relabel();
      render();
      onLayoutChange?.();
    },
  };
}
