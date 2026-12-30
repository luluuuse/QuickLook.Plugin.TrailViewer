import { iconElement, iconMarkup, setIcon } from './icons.js';
import { LANG_NAMES } from './i18n.js';
import { ensureStylesheet } from './lazy-css.js';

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
  attachmentItems = /** @type {any[]} */ ([]),
  onExportAttachments,
  exportAvailable,
  mountExportView,
  onWeather,
  weatherAvailable,
  weatherModes = /** @type {string[]} */ ([]),
  weatherCategories = /** @type {string[]} */ ([]),
  weatherProvidersByCategory = /** @type {Record<string, string[]>} */ ({}),
  weatherCategory = () => 'weather',
  setWeatherCategory = /** @type {(next: string) => void} */ (() => {}),
  weatherProviderForCategory = /** @type {(category: string) => string} */ (() => 'windy'),
  weatherProvider = () => 'windy',
  setWeatherProvider = /** @type {(category: string, next: string) => void} */ (() => {}),
  weatherHasElevation = () => true,
  sunTimes = /** @type {() => any} */ (() => null),
  editAvailable = () => true,
  onEdit,
  compareAvailable = () => true,
  compareCount = () => 0,
  compareLabel = () => '',
  onCompareTrack,
  shareTrackAvailable = () => false,
  onShareTrack = /** @type {(() => void) | null} */ (null),
  trackColorMode = () => 'single',
  trackColorModes = () => ['single'],
  onSetTrackColor = /** @type {(mode: string) => void} */ (() => {}),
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
  themeModes = /** @type {string[]} */ ([]),
  glassTint = /** @type {(tone: 'light' | 'dark') => number} */ (() => 1),
  setGlassTint = /** @type {(tone: 'light' | 'dark', next: number) => boolean} */ (() => false),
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
  /** @type {(tone: 'light' | 'dark') => number} */
  const readGlassTint = glassTint;
  /** @type {(tone: 'light' | 'dark', next: number) => boolean} */
  const writeGlassTint = setGlassTint;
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
  let glassTintBox = null;
  let glassTintTitle = null;
  let glassTintReset = null;
  const glassTintControls = {};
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
    if (next !== 'measure') document.body?.classList.remove('mobile-measuring');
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
  const attachmentsHost = el('section', 'toolbox-subview toolbox-attachments');
  attachmentsHost.hidden = true;
  let realAttachments = null;
  let attachmentsPromise = null;
  let attachmentsDestroyed = false;
  function attachmentCountsFallback() {
    const embedded = attachmentItems.filter((item) => item.kind !== 'external').length;
    return { total: attachmentItems.length, embedded, external: attachmentItems.length - embedded };
  }
  function ensureAttachments() {
    if (realAttachments) return Promise.resolve(realAttachments);
    if (!attachmentsPromise) {
      attachmentsPromise = import('./toolbox-attachments.js').then(({ createAttachmentTool }) => {
        if (attachmentsDestroyed) return null;
        realAttachments = createAttachmentTool({
          el,
          t,
          attachmentItems,
          onExport: onExportAttachments,
          onBack: () => showView('main'),
          renderToolbox: () => render(),
          showToast,
        });
        realAttachments.view.hidden = attachmentsHost.hidden;
        attachmentsHost.replaceWith(realAttachments.view);
        realAttachments.relabel();
        realAttachments.render();
        return realAttachments;
      }).catch((err) => {
        attachmentsPromise = null;
        throw err;
      });
    }
    return attachmentsPromise;
  }
  const attachments = {
    get view() { return realAttachments ? realAttachments.view : attachmentsHost; },
    render() {
      if (realAttachments) return realAttachments.render();
      if (view === 'attachments') ensureAttachments().catch(() => {});
      return attachmentCountsFallback();
    },
    relabel() { realAttachments?.relabel(); },
    destroy() { attachmentsDestroyed = true; },
  };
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
  const updateHost = el('section', 'toolbox-subview toolbox-update');
  updateHost.hidden = true;
  let realUpdateTool = null;
  let updateToolPromise = null;
  let updateToolDestroyed = false;
  let pendingUpdateCheck = null;
  let cachedUpdateStatus = null;
  let cachedUpdateProgress = null;
  let cachedUpdateDownload = null;
  let fallbackUpdateState = {
    status: 'idle',
    currentVersion: currentVersion || '',
    latestVersion: '',
    hasUpdate: false,
  };
  function ensureUpdateTool() {
    if (realUpdateTool) return Promise.resolve(realUpdateTool);
    if (!updateToolPromise) {
      updateToolPromise = import('./toolbox-update.js').then(({ createUpdateTool }) => {
        if (updateToolDestroyed) return null;
        realUpdateTool = createUpdateTool({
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
        realUpdateTool.view.hidden = updateHost.hidden;
        updateHost.replaceWith(realUpdateTool.view);
        if (cachedUpdateStatus) realUpdateTool.applyStatus(cachedUpdateStatus);
        if (cachedUpdateProgress) realUpdateTool.applyProgress(cachedUpdateProgress);
        if (cachedUpdateDownload) realUpdateTool.applyDownloadResult(cachedUpdateDownload);
        realUpdateTool.relabel();
        realUpdateTool.render();
        if (pendingUpdateCheck !== null) {
          const force = pendingUpdateCheck;
          pendingUpdateCheck = null;
          realUpdateTool.triggerCheck(force);
        }
        return realUpdateTool;
      }).catch((err) => {
        updateToolPromise = null;
        throw err;
      });
    }
    return updateToolPromise;
  }
  const updateTool = {
    get view() { return realUpdateTool ? realUpdateTool.view : updateHost; },
    getState() {
      return realUpdateTool ? realUpdateTool.getState() : fallbackUpdateState;
    },
    triggerCheck(force) {
      if (realUpdateTool) {
        realUpdateTool.triggerCheck(force);
        return;
      }
      pendingUpdateCheck = Boolean(force);
      ensureUpdateTool().catch(() => {});
    },
    applyStatus(payload) {
      cachedUpdateStatus = payload;
      if (realUpdateTool) {
        realUpdateTool.applyStatus(payload);
        return;
      }
      if (payload && typeof payload === 'object') {
        const incoming = payload.status || fallbackUpdateState.status;
        if (incoming === 'silent-error') return;
        fallbackUpdateState = {
          ...fallbackUpdateState,
          ...payload,
          status: incoming,
          hasUpdate: incoming === 'available',
        };
        render();
      }
    },
    applyProgress(payload) {
      cachedUpdateProgress = payload;
      realUpdateTool?.applyProgress(payload);
    },
    applyDownloadResult(payload) {
      cachedUpdateDownload = payload;
      realUpdateTool?.applyDownloadResult(payload);
    },
    render() {
      if (realUpdateTool) {
        realUpdateTool.render();
      } else if (view === 'update') {
        ensureUpdateTool().catch(() => {});
      }
    },
    relabel() { realUpdateTool?.relabel(); },
    destroy() {
      updateToolDestroyed = true;
      pendingUpdateCheck = null;
    },
  };
  const mainHost = el('div', 'toolbox-main');
  mainHost.hidden = true;
  let realMain = null;
  let mainPromise = null;
  let mainDestroyed = false;
  let pendingMainFocus = false;
  let latestMainState = null;
  let fallbackWeatherMode = weatherModes[0] || 'start';
  let fallbackWeatherCategory = readWeatherCategory();
  const fallbackWeatherProviders = Object.fromEntries(
    weatherCategories.map((cat) => [cat, readProviderForCategory(cat)]),
  );
  function ensureMain() {
    if (realMain) return Promise.resolve(realMain);
    if (!mainPromise) {
      mainPromise = import('./toolbox-main.js').then(({ createToolboxMain }) => {
        if (mainDestroyed) return null;
        realMain = createToolboxMain({
          el,
          t,
          exportAvailable,
          editAvailable,
          compareAvailable,
          compareCount,
          compareLabel,
          onCompareTrack,
          shareTrackAvailable,
          onShareTrack,
          weatherAvailable,
          weatherHasElevation,
          sunTimes,
          weatherModes,
          weatherCategories: /** @type {any} */ (weatherCategories),
          weatherProvidersByCategory,
          initialWeatherCategory: fallbackWeatherCategory,
          initialWeatherProviders: { ...fallbackWeatherProviders },
          onWeatherCategoryChange: (category) => {
            fallbackWeatherCategory = category;
            writeWeatherCategory(category);
            coordinates.render();
          },
          onWeatherProviderChange: (category, provider) => {
            fallbackWeatherProviders[category] = provider;
            writeWeatherProvider(category, provider);
            coordinates.render();
          },
          theme: readTheme,
          themeModes: /** @type {any} */ (themeModes),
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
          trackColorMode,
          trackColorModes,
          onSetTrackColor,
          onUpdate: () => {
            if (measurement.active()) measurement.stop();
            showView('update');
            const st = updateTool.getState();
            if (st.status === 'idle' || st.status === 'error') updateTool.triggerCheck(true);
          },
          onClose: () => closePanel(),
        });
        if (fallbackWeatherMode && fallbackWeatherMode !== realMain.weatherMode()) {
          realMain.setWeatherMode(fallbackWeatherMode);
        }
        realMain.view.hidden = mainHost.hidden;
        mainHost.replaceWith(realMain.view);
        realMain.relabel();
        if (latestMainState) realMain.render(latestMainState);
        if (pendingMainFocus && open && view === 'main') {
          pendingMainFocus = false;
          requestAnimationFrame(() => realMain?.measureButton?.focus({ preventScroll: true }));
        }
        onLayoutChange?.();
        return realMain;
      }).catch((err) => {
        mainPromise = null;
        throw err;
      });
    }
    return mainPromise;
  }
  const main = {
    get view() { return realMain ? realMain.view : mainHost; },
    get measureButton() { return realMain?.measureButton || null; },
    render(state) {
      latestMainState = state;
      if (realMain) {
        realMain.render(state);
      } else if (open && view === 'main') {
        ensureMain().catch(() => {});
      }
    },
    relabel() { realMain?.relabel(); },
    weatherMode: () => (realMain ? realMain.weatherMode() : fallbackWeatherMode),
    setWeatherMode(mode) {
      if (!weatherModes.includes(mode)) return false;
      fallbackWeatherMode = mode;
      return realMain ? realMain.setWeatherMode(mode) : true;
    },
    weatherCategory: () => (realMain ? realMain.weatherCategory() : fallbackWeatherCategory),
    weatherProvider: () => (realMain
      ? realMain.weatherProvider()
      : (fallbackWeatherProviders[fallbackWeatherCategory] || readWeatherProvider())),
    setWeatherCategory(category) {
      if (!weatherCategories.includes(category)) return false;
      fallbackWeatherCategory = category;
      if (realMain) return realMain.setWeatherCategory(category);
      writeWeatherCategory(category);
      coordinates.render();
      return true;
    },
    setWeatherProvider(provider) {
      const targetCategory = weatherCategories.find((cat) => (weatherProvidersByCategory[cat] || []).includes(provider));
      if (!targetCategory) return false;
      fallbackWeatherCategory = targetCategory;
      fallbackWeatherProviders[targetCategory] = provider;
      if (realMain) return realMain.setWeatherProvider(provider);
      writeWeatherCategory(targetCategory);
      writeWeatherProvider(targetCategory, provider);
      coordinates.render();
      return true;
    },
    isWeatherModeEnabled: (mode) => !(mode === 'highest' && !weatherHasElevation()),
    focusMeasure() {
      if (realMain) {
        realMain.measureButton?.focus({ preventScroll: true });
      } else {
        pendingMainFocus = true;
        ensureMain().catch(() => {});
      }
    },
    destroy() {
      mainDestroyed = true;
      pendingMainFocus = false;
    },
  };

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
      if (glassTintBox) {
        const isGlass = currentTheme === 'ios';
        glassTintBox.hidden = !isGlass;
        if (isGlass) {
          const activeTone = document.documentElement?.dataset?.mapTone === 'light' ? 'light' : 'dark';
          let isDefault = true;
          for (const tone of /** @type {const} */ (['light', 'dark'])) {
            const ctrl = glassTintControls[tone];
            if (!ctrl) continue;
            const val = readGlassTint(tone);
            if (Math.abs(val - 1) > 0.001) isDefault = false;
            ctrl.row.classList.toggle('is-active-tone', tone === activeTone);
            ctrl.badge.hidden = tone !== activeTone;
            ctrl.input.value = String(val);
            ctrl.input.style.setProperty('--slider-pct', `${Math.max(0, Math.min(100, (val / 1.5) * 100)).toFixed(2)}%`);
            ctrl.value.textContent = `${Math.round(val * 100)}%`;
          }
          if (glassTintReset) glassTintReset.disabled = isDefault;
        }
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
      setIcon(cloudShareButton, 'route-share', { size: 14, className: 'ui-icon toolbox-cloud-share-icon route-share-icon' });
    }
    cloudShareButton.title = `${t('toolbox.cloudShare')}: ${stateLabel}\n${t('recap.cloudShareTitle', { trim: formatDistance(250) })}`;
    cloudShareButton.setAttribute('aria-label', `${t('toolbox.cloudShare')}: ${stateLabel}`);
  }

  let stylesheetReady = false;

  function revealPanel(focus) {
    if (!panel || !open) return;
    panel.hidden = false;
    onLayoutChange?.();
    if (focus) {
      requestAnimationFrame(() => {
        if (!open) return;
        if (view === 'main') {
          main.focusMeasure();
          return;
        }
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

  function openPanel({ focus = true } = {}) {
    if (!panel || open) return;
    onOpen?.();
    open = true;
    button.setAttribute('aria-expanded', 'true');
    render();
    if (stylesheetReady || typeof document === 'undefined' || document.getElementById('toolbox-stylesheet')) {
      stylesheetReady = true;
      void ensureStylesheet('css/toolbox.css', { id: 'toolbox-stylesheet' });
      revealPanel(focus);
      return;
    }
    void ensureStylesheet('css/toolbox.css', { id: 'toolbox-stylesheet' }).then(
      () => {
        stylesheetReady = true;
        revealPanel(focus);
      },
      () => {
        revealPanel(focus);
      },
    );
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
      langButton.append(langText);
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
      const headerSep = el('span', 'toolbox-header-sep');
      headerSep.setAttribute('aria-hidden', 'true');
      closeButton = el('button', 'toolbox-close');
      closeButton.type = 'button';
      setIcon(closeButton, 'close');
      closeButton.addEventListener('click', () => closePanel({ restoreFocus: true }));
      header.append(heading, unitButton, langButton, cloudShareButton, helpButton, headerSep, closeButton);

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
        ['3', 'toolbox.shortcut3d'],
        ['+ / -', 'toolbox.shortcutZoom'],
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
      glassTintBox = el('div', 'toolbox-glass-tint');
      glassTintBox.dataset.glassTintPanel = '';
      glassTintBox.hidden = readTheme() !== 'ios';
      const glassTintHead = el('div', 'toolbox-glass-tint-head');
      glassTintTitle = el('span', 'toolbox-glass-tint-title', t('theme.glassTintTitle'));
      glassTintReset = el('button', 'toolbox-glass-tint-reset', t('theme.glassTintReset'));
      glassTintReset.type = 'button';
      glassTintReset.dataset.glassTintReset = '';
      glassTintReset.addEventListener('click', () => {
        writeGlassTint('light', 1);
        writeGlassTint('dark', 1);
        render();
      });
      glassTintHead.append(glassTintTitle, glassTintReset);
      glassTintBox.append(glassTintHead);

      for (const tone of /** @type {const} */ (['light', 'dark'])) {
        const row = el('label', 'toolbox-glass-tint-row');
        row.dataset.glassTintTone = tone;
        const meta = el('span', 'toolbox-glass-tint-meta');
        const labelText = el('span', 'toolbox-glass-tint-label', t(tone === 'light' ? 'theme.glassTintLight' : 'theme.glassTintDark'));
        const badge = el('span', 'toolbox-glass-tint-badge', t('theme.glassTintActive'));
        badge.hidden = true;
        const value = el('span', 'toolbox-glass-tint-value', `${Math.round(readGlassTint(tone) * 100)}%`);
        meta.append(labelText, badge, value);

        const input = document.createElement('input');
        input.type = 'range';
        input.className = 'toolbox-glass-tint-slider';
        input.min = '0';
        input.max = '1.5';
        input.step = '0.05';
        input.value = String(readGlassTint(tone));
        input.style.setProperty('--slider-pct', `${Math.max(0, Math.min(100, (readGlassTint(tone) / 1.5) * 100)).toFixed(2)}%`);
        input.dataset.glassTintSlider = tone;
        input.setAttribute('aria-label', `${t('theme.glassTintTitle')} · ${t(tone === 'light' ? 'theme.glassTintLight' : 'theme.glassTintDark')}`);
        input.addEventListener('input', () => {
          const nextVal = Number(input.value);
          writeGlassTint(tone, nextVal);
          const applied = readGlassTint(tone);
          input.style.setProperty('--slider-pct', `${Math.max(0, Math.min(100, (applied / 1.5) * 100)).toFixed(2)}%`);
          value.textContent = `${Math.round(applied * 100)}%`;
          if (glassTintReset) {
            glassTintReset.disabled = Math.abs(readGlassTint('light') - 1) <= 0.001
              && Math.abs(readGlassTint('dark') - 1) <= 0.001;
          }
        });
        row.append(meta, input);
        glassTintControls[tone] = { row, labelText, badge, value, input };
        glassTintBox.append(row);
      }

      themesList.append(glassTintBox);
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
      map.on('click', onMapClickClose);
      return bar;
    },
  });
  function onMapClickClose() {
    if (panel?.closest?.('.mobile-shell-pane')) return;
    closePanel();
  }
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
      main.destroy();
      coordinates.destroy();
      attachments.destroy();
      measureTool.destroy();
      updateTool.destroy();
      map.off('click', onMapClickClose);
    },
    relabel() {
      const headingEl = document.getElementById('toolbox-heading');
      if (headingEl) headingEl.textContent = t('toolbox.title');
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
        if (glassTintTitle) glassTintTitle.textContent = t('theme.glassTintTitle');
        if (glassTintReset) glassTintReset.textContent = t('theme.glassTintReset');
        for (const tone of /** @type {const} */ (['light', 'dark'])) {
          const ctrl = glassTintControls[tone];
          if (!ctrl) continue;
          const toneLabel = t(tone === 'light' ? 'theme.glassTintLight' : 'theme.glassTintDark');
          ctrl.labelText.textContent = toneLabel;
          ctrl.badge.textContent = t('theme.glassTintActive');
          ctrl.input.setAttribute('aria-label', `${t('theme.glassTintTitle')} · ${toneLabel}`);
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
