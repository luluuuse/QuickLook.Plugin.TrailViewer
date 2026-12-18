import { iconMarkup, weatherMarkMarkup } from './icons.js';
import { formatSunClock, formatSunTzLabel } from './sun-times.js';

/** Main toolbox menu: quick actions, theme switcher, keyboard hints and route weather card. */
export function createToolboxMain({
  el, t, exportAvailable, editAvailable = () => true, weatherAvailable, weatherHasElevation,
  weatherModes, weatherCategories = [], weatherProvidersByCategory = {},
  initialWeatherCategory = 'weather', initialWeatherProviders = {},
  onWeatherCategoryChange, onWeatherProviderChange,
  theme = () => 'swiss', themeModes = [],
  onMeasure, onCoordinates, onExport, onAttachments,
  onWeather, onEdit, onUpdate, onThemes, onClose,
  sunTimes = () => null,
  onCompareTrack,
  compareAvailable = () => true,
  compareCount = () => 0,
  compareLabel = () => '',
  cloudShareEnabled = () => false,
  onToggleCloudShare = null,
}) {
  let weatherMode = weatherModes[0] || 'start';
  let weatherCategory = weatherCategories.includes(initialWeatherCategory)
    ? initialWeatherCategory
    : (weatherCategories[0] || 'weather');
  const selectedProviders = {};
  for (const cat of weatherCategories) {
    const list = weatherProvidersByCategory[cat] || [];
    const init = initialWeatherProviders[cat];
    selectedProviders[cat] = list.includes(init) ? init : (list[0] || 'windy');
  }
  let measureButton;
  let coordinateButton;
  let exportButton;
  let attachmentButton;
  let editButton;
  let compareButton;
  let compareBadge;
  let weatherButton;
  let weatherCard;
  let sunToggle;
  let sunPill;
  let sunDrawer;
  let sunBar;
  let sunExpanded = false;
  let weatherOptsExpanded = false;
  let weatherMetaBar;
  let weatherOptsToggle;
  let weatherOptionsWrap;
  let weatherTabs;
  let weatherPicker;
  let weatherProviderPicker;
  let quickGrid;
  let themePick;
  let versionBar;
  let updateButton;
  let cloudShareRow;
  let cloudShareStateEl;
  let latestState = null;

  function activeWeatherProvider() {
    const list = weatherProvidersByCategory[weatherCategory] || [];
    const current = selectedProviders[weatherCategory];
    return list.includes(current) ? current : (list[0] || 'windy');
  }

  function weatherHintText() {
    const provider = activeWeatherProvider();
    const key = `weather.hint.${provider}`;
    const specific = t(key);
    return specific !== key
      ? specific
      : t('toolbox.weatherHint', { provider: t(`weather.provider.${provider}`) });
  }

  function syncWeatherButton() {
    const provider = activeWeatherProvider();
    const hint = weatherHintText();
    const iconSlot = sunToggle?.querySelector('.toolbox-weather-provider-glyph');
    if (iconSlot) iconSlot.innerHTML = iconMarkup(`provider-${provider}`);
    weatherButton.querySelector('small').textContent = hint;
    weatherButton.title = weatherAvailable() ? hint : t('weather.unavailable');
    weatherButton.setAttribute('aria-label', weatherButton.title);
    if (weatherCard) weatherCard.dataset.activeProvider = provider;
  }

  function rebuildProviderPicker() {
    const providers = weatherProvidersByCategory[weatherCategory] || [];
    const active = activeWeatherProvider();
    weatherProviderPicker.replaceChildren();
    for (const provider of providers) {
      const option = el('button', 'toolbox-weather-mode toolbox-weather-provider');
      option.type = 'button';
      option.dataset.weatherProvider = provider;
      option.innerHTML = `${iconMarkup(`provider-${provider}`, { size: 13 })}`
        + `<span class="toolbox-weather-mode-label">${t(`weather.provider.${provider}`)}</span>`;
      const desc = t(`weather.desc.${provider}`);
      option.title = desc;
      option.setAttribute('aria-label', desc);
      option.setAttribute('aria-pressed', String(provider === active));
      option.addEventListener('click', () => {
        if (provider === activeWeatherProvider()) return;
        selectedProviders[weatherCategory] = provider;
        onWeatherProviderChange?.(weatherCategory, provider);
        syncWeatherButton();
        if (latestState) render(latestState);
      });
      weatherProviderPicker.append(option);
    }
    weatherProviderPicker.hidden = !weatherAvailable() || providers.length === 0;
  }

  function build() {
    const view = el('div', 'toolbox-main');
    quickGrid = el('div', 'toolbox-quick-grid');
    quickGrid.setAttribute('role', 'group');
    quickGrid.setAttribute('aria-label', t('toolbox.quickTools'));

    measureButton = el('button', 'toolbox-action toolbox-quick-action');
    measureButton.type = 'button';
    measureButton.dataset.tool = 'measure';
    measureButton.innerHTML = `<span class="toolbox-action-icon">${iconMarkup('ruler')}</span>`
      + '<strong></strong>';
    measureButton.addEventListener('click', onMeasure);
    coordinateButton = el('button', 'toolbox-action toolbox-quick-action');
    coordinateButton.type = 'button';
    coordinateButton.dataset.tool = 'coordinates';
    coordinateButton.innerHTML = `<span class="toolbox-action-icon">${iconMarkup('coordinates')}</span>`
      + '<strong></strong>';
    coordinateButton.querySelector('strong').textContent = t('toolbox.coordinates');
    coordinateButton.addEventListener('click', onCoordinates);
    exportButton = el('button', 'toolbox-action toolbox-quick-action');
    exportButton.type = 'button';
    exportButton.dataset.tool = 'export';
    exportButton.innerHTML = `<span class="toolbox-action-icon">${iconMarkup('overlay-export')}</span>`
      + '<strong></strong>';
    exportButton.querySelector('strong').textContent = t('toolbox.export');
    exportButton.addEventListener('click', onExport);
    attachmentButton = el('button', 'toolbox-action toolbox-quick-action');
    attachmentButton.type = 'button';
    attachmentButton.dataset.tool = 'attachments';
    attachmentButton.innerHTML = `<span class="toolbox-action-icon">${iconMarkup('photo-export')}</span>`
      + '<strong></strong>';
    attachmentButton.querySelector('strong').textContent = t('toolbox.attachments');
    attachmentButton.addEventListener('click', onAttachments);

    editButton = el('button', 'toolbox-action toolbox-quick-action');
    editButton.type = 'button';
    editButton.dataset.tool = 'edit';
    editButton.innerHTML = `<span class="toolbox-action-icon">${iconMarkup('edit')}</span>`
      + '<strong></strong>';
    editButton.querySelector('strong').textContent = t('toolbox.edit');
    editButton.title = t('toolbox.editHint');
    editButton.setAttribute('aria-label', editButton.title);
    editButton.disabled = !editAvailable();
    editButton.addEventListener('click', () => {
      if (editButton.disabled) return;
      onClose();
      onEdit?.();
    });

    compareButton = el('button', 'toolbox-action toolbox-quick-action');
    compareButton.type = 'button';
    compareButton.dataset.tool = 'compare';
    compareButton.innerHTML = '<span class="toolbox-action-icon">'
      + '<svg class="ui-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
      + '<path d="M4 17c3-5 5-5 8-2s5 3 8-3"/>'
      + '<path d="M4 11c3-5 5-5 8-2s5 3 8-3" stroke-dasharray="3 3" opacity="0.82"/>'
      + '</svg></span>'
      + '<strong></strong>';
    compareButton.querySelector('strong').textContent = t('toolbox.compare');
    compareBadge = el('em', 'toolbox-compare-badge');
    compareBadge.hidden = true;
    compareButton.querySelector('.toolbox-action-icon').append(compareBadge);
    compareButton.disabled = !compareAvailable();
    compareButton.addEventListener('click', () => {
      if (compareButton.disabled) return;
      onClose();
      onCompareTrack?.();
    });

    sunToggle = el('button', 'toolbox-action-icon toolbox-weather-sun-trigger');
    sunToggle.type = 'button';
    sunToggle.innerHTML = `<span class="toolbox-weather-provider-glyph">${iconMarkup('weather')}</span>`
      + '<em class="toolbox-weather-sun-dot" aria-hidden="true">'
      + '<svg viewBox="0 0 16 16" width="9" height="9" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="8" cy="8" r="2.6"/><path d="M8 1.8v1.4M8 12.8v1.4M1.8 8h1.4M12.8 8h1.4M3.6 3.6l1 1M11.4 11.4l1 1M12.4 3.6l-1 1M4.6 11.4l-1 1" stroke-linecap="round"/></svg>'
      + '</em>';
    sunToggle.setAttribute('aria-expanded', 'false');
    sunToggle.title = t('sun.toggleHint');
    sunToggle.setAttribute('aria-label', sunToggle.title);
    sunToggle.addEventListener('click', (event) => {
      event.stopPropagation();
      if (sunToggle.disabled) return;
      sunExpanded = !sunExpanded;
      renderSunBar();
    });

    weatherButton = el('button', 'toolbox-action toolbox-weather-link');
    weatherButton.type = 'button';
    weatherButton.dataset.tool = 'weather';
    weatherButton.innerHTML = '<span><strong class="toolbox-weather-title"><span class="toolbox-weather-title-text"></span>'
      + '<span class="toolbox-weather-ext" aria-hidden="true">\u2197</span></strong><small></small></span>';
    weatherButton.querySelector('.toolbox-weather-title-text').textContent = t('toolbox.weather');
    syncWeatherButton();
    renderSunBar();
    weatherButton.addEventListener('click', () => {
      onClose();
      onWeather?.(weatherMode, activeWeatherProvider());
    });

    weatherTabs = el('div', 'toolbox-weather-tabs');
    weatherTabs.setAttribute('role', 'group');
    weatherTabs.setAttribute('aria-label', t('toolbox.weatherCategory'));
    for (const category of weatherCategories) {
      const tab = el('button', 'toolbox-weather-tab');
      tab.type = 'button';
      tab.dataset.weatherCategory = category;
      tab.textContent = t(`weather.category.${category}`);
      tab.setAttribute('aria-pressed', String(category === weatherCategory));
      tab.addEventListener('click', () => {
        if (category === weatherCategory) return;
        weatherCategory = category;
        onWeatherCategoryChange?.(category);
        rebuildProviderPicker();
        syncWeatherButton();
        if (latestState) render(latestState);
      });
      weatherTabs.append(tab);
    }
    weatherTabs.hidden = weatherCategories.length <= 1;

    const weatherHead = el('div', 'toolbox-weather-head');
    weatherHead.append(sunToggle, weatherButton, weatherTabs);

    weatherPicker = el('div', 'toolbox-weather-picker');
    weatherPicker.setAttribute('role', 'group');
    weatherPicker.setAttribute('aria-label', t('toolbox.weatherTarget'));
    for (const mode of weatherModes) {
      const option = el('button', 'toolbox-weather-mode');
      option.type = 'button';
      option.dataset.weatherMode = mode;
      option.innerHTML = `${weatherMarkMarkup(mode, { size: 16 })}`
        + `<span class="toolbox-weather-mode-label">${t(`weather.mode.${mode}`)}</span>`;
      option.setAttribute('aria-pressed', String(mode === weatherMode));
      option.addEventListener('click', () => {
        weatherMode = mode;
        if (latestState) render(latestState);
      });
      weatherPicker.append(option);
    }
    weatherPicker.hidden = weatherModes.length === 0;
    weatherProviderPicker = el('div', 'toolbox-weather-picker toolbox-weather-providers');
    weatherProviderPicker.setAttribute('role', 'group');
    weatherProviderPicker.setAttribute('aria-label', t('toolbox.weatherProvider'));
    rebuildProviderPicker();
    weatherButton.disabled = !weatherAvailable();
    syncWeatherButton();

    sunDrawer = el('div', 'toolbox-sun-drawer');
    sunBar = el('div', 'toolbox-sun-bar');
    sunDrawer.append(sunBar);

    weatherMetaBar = el('div', 'toolbox-weather-meta-bar');
    sunPill = el('button', 'toolbox-weather-meta-pill toolbox-weather-sun-pill');
    sunPill.type = 'button';
    sunPill.dataset.weatherSunPill = '';
    sunPill.setAttribute('aria-expanded', 'false');
    sunPill.addEventListener('click', (event) => {
      event.stopPropagation();
      if (sunPill.disabled) return;
      sunExpanded = !sunExpanded;
      renderSunBar();
    });

    weatherOptsToggle = el('button', 'toolbox-weather-meta-pill toolbox-weather-opts-toggle');
    weatherOptsToggle.type = 'button';
    weatherOptsToggle.dataset.weatherOptsToggle = '';
    weatherOptsToggle.setAttribute('aria-expanded', 'false');
    weatherOptsToggle.addEventListener('click', () => {
      weatherOptsExpanded = !weatherOptsExpanded;
      syncWeatherOptionsVisibility();
    });
    weatherMetaBar.append(sunPill, weatherOptsToggle);

    weatherOptionsWrap = el('div', 'toolbox-weather-options');
    weatherOptionsWrap.hidden = true;
    weatherOptionsWrap.append(weatherPicker, weatherProviderPicker);

    weatherCard = el('div', 'toolbox-weather-card');
    weatherCard.dataset.activeProvider = activeWeatherProvider();
    weatherCard.append(weatherHead, weatherMetaBar, sunDrawer, weatherOptionsWrap);
    quickGrid.append(measureButton, coordinateButton, exportButton, attachmentButton, editButton, compareButton);

    themePick = el('div', 'toolbox-theme-pick');
    themePick.setAttribute('role', 'group');
    themePick.setAttribute('aria-label', t('theme.label'));
    const themeTrigger = el('button', 'toolbox-theme-trigger');
    themeTrigger.type = 'button';
    themeTrigger.dataset.tool = 'themes';
    const triggerSwatch = el('span', 'toolbox-theme-option toolbox-theme-trigger-swatch');
    const triggerLabel = el('span', 'toolbox-theme-trigger-label', '');
    const triggerCaret = el('span', 'toolbox-theme-trigger-caret', '\u203a');
    triggerCaret.setAttribute('aria-hidden', 'true');
    themeTrigger.append(triggerSwatch, triggerLabel, triggerCaret);
    themeTrigger.addEventListener('click', () => onThemes?.());
    themePick.append(themeTrigger);
    themePick.hidden = themeModes.length === 0;

    cloudShareRow = el('button', 'toolbox-share-row');
    cloudShareRow.type = 'button';
    cloudShareRow.dataset.tool = 'cloud-share';
    const shareTitle = el('span', 'toolbox-share-label', `☁ ${t('toolbox.cloudShare')}`);
    cloudShareStateEl = el('span', 'toolbox-share-state');
    cloudShareRow.append(shareTitle, cloudShareStateEl);
    cloudShareRow.addEventListener('click', () => {
      onToggleCloudShare?.();
      renderCloudShareState();
    });

    versionBar = el('div', 'toolbox-version-bar');
    updateButton = el('button', 'toolbox-version-btn');
    updateButton.type = 'button';
    updateButton.dataset.tool = 'update';
    updateButton.textContent = t('update.checkNow');
    updateButton.addEventListener('click', () => onUpdate?.());
    versionBar.append(themePick, updateButton);

    view.append(quickGrid, weatherCard, cloudShareRow, versionBar);
    return view;
  }

  function renderCloudShareState() {
    if (!cloudShareRow || !cloudShareStateEl) return;
    const on = Boolean(cloudShareEnabled?.());
    cloudShareRow.classList.toggle('is-active', on);
    cloudShareRow.setAttribute('aria-pressed', String(on));
    const lbl = cloudShareRow.querySelector('.toolbox-share-label');
    if (lbl) lbl.textContent = `☁ ${t('toolbox.cloudShare')}`;
    cloudShareStateEl.textContent = t(on ? 'toolbox.cloudShareOn' : 'toolbox.cloudShareOff');
    cloudShareRow.title = t('recap.cloudShareTitle');
    cloudShareRow.setAttribute('aria-label', `${t('toolbox.cloudShare')}: ${cloudShareStateEl.textContent}`);
  }

  function renderThemeState() {
    if (!themePick) return;
    const current = theme();
    const trigger = themePick.querySelector('.toolbox-theme-trigger');
    const triggerSwatch = themePick.querySelector('.toolbox-theme-trigger-swatch');
    const triggerLabel = themePick.querySelector('.toolbox-theme-trigger-label');
    if (triggerSwatch) triggerSwatch.dataset.themeOption = current;
    if (triggerLabel) triggerLabel.textContent = t(`theme.${current}`);
    if (trigger) {
      const label = `${t('theme.label')}: ${t(`theme.${current}`)}`;
      trigger.title = label;
      trigger.setAttribute('aria-label', label);
    }
    for (const option of themePick.querySelectorAll('button[data-theme-option]')) {
      option.setAttribute('aria-pressed', String(option.dataset.themeOption === current));
    }
  }

  const view = build();

  const SUN_ICONS = {
    sunrise: '<svg class="toolbox-sun-icon is-sunrise" viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M8 2.2v2.4M6.2 3.8 8 2l1.8 1.8M3.3 7.3l1.1 1.1M12.7 7.3l-1.1 1.1M4.2 12a3.8 3.8 0 0 1 7.6 0M2 12.5h12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    sunset: '<svg class="toolbox-sun-icon is-sunset" viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M8 2.2v2.4M6.2 3.6 8 5.4l1.8-1.8M3.3 7.3l1.1 1.1M12.7 7.3l-1.1 1.1M4.2 12a3.8 3.8 0 0 1 7.6 0M2 12.5h12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    dusk: '<svg class="toolbox-sun-icon is-dusk" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M11.6 10.2A4.8 4.8 0 0 1 5.8 4.4a4.9 4.9 0 1 0 5.8 5.8Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  };

  function syncWeatherOptionsVisibility() {
    if (!weatherOptionsWrap || !weatherOptsToggle) return;
    const available = weatherAvailable();
    const hasChoices = available && (weatherModes.length > 0 || (weatherProvidersByCategory[weatherCategory] || []).length > 0);
    weatherOptsToggle.hidden = !hasChoices;
    const modeLabel = t(`weather.mode.${weatherMode}`);
    const providerLabel = t(`weather.provider.${activeWeatherProvider()}`);
    const caret = weatherOptsExpanded ? '\u25b4' : '\u25be';
    weatherOptsToggle.textContent = `${modeLabel} · ${providerLabel} ${caret}`;
    weatherOptsToggle.title = t('toolbox.weatherOptions');
    weatherOptsToggle.setAttribute('aria-label', `${t('toolbox.weatherOptions')}: ${modeLabel} · ${providerLabel}`);
    weatherOptsToggle.setAttribute('aria-expanded', String(weatherOptsExpanded));
    weatherOptsToggle.classList.toggle('is-active', weatherOptsExpanded);
    weatherOptionsWrap.hidden = !hasChoices || !weatherOptsExpanded;
    if (weatherMetaBar) {
      weatherMetaBar.hidden = (sunPill?.hidden !== false) && weatherOptsToggle.hidden;
    }
  }

  function renderSunBar() {
    if (!sunBar || !sunDrawer || !sunToggle) return;
    const info = sunTimes?.();
    const sunDot = sunToggle.querySelector('.toolbox-weather-sun-dot');
    if (!info) {
      sunToggle.disabled = true;
      sunToggle.classList.remove('is-active');
      if (sunDot) sunDot.hidden = true;
      if (sunPill) sunPill.hidden = true;
      sunDrawer.classList.remove('is-open');
      sunDrawer.hidden = true;
      sunBar.replaceChildren();
      syncWeatherOptionsVisibility();
      return;
    }
    const { times, dateLabel, isToday } = info;
    const shortDate = isToday ? t('sun.today') : (dateLabel.length === 10 ? dateLabel.slice(5) : dateLabel);
    const items = el('span', 'toolbox-sun-items');
    let pillSummary = t('toolbox.sunLabel');
    if (times.polarState === 'polar-day') {
      items.textContent = t('sun.polarDay');
      pillSummary = t('sun.polarDay');
    } else if (times.polarState === 'polar-night') {
      items.textContent = t('sun.polarNight');
      pillSummary = t('sun.polarNight');
    } else if (times.sunrise || times.sunset) {
      const makeChip = (kind, clockText, labelText) => {
        const chip = el('span', 'toolbox-sun-chip');
        chip.innerHTML = `${SUN_ICONS[kind]}<span>${clockText}</span>`;
        chip.title = labelText;
        return chip;
      };
      const lon = Number.isFinite(info.lon) ? info.lon : null;
      const lat = Number.isFinite(info.lat) ? info.lat : null;
      const tzLabel = formatSunTzLabel(lon, info.refDate, lat);
      const withTz = (label) => (tzLabel ? `${label} (${tzLabel})` : label);
      const riseClock = formatSunClock(times.sunrise, lon, lat);
      const setClock = formatSunClock(times.sunset, lon, lat);
      pillSummary = `${riseClock}–${setClock}`;
      items.append(
        makeChip('sunrise', riseClock, withTz(t('sun.sunrise', { time: riseClock }))),
        makeChip('sunset', setClock, withTz(t('sun.sunset', { time: setClock }))),
      );
      if (times.civilDusk) {
        const duskClock = formatSunClock(times.civilDusk, lon, lat);
        items.append(makeChip('dusk', duskClock, withTz(t('sun.dusk', { time: duskClock }))));
      }
    } else {
      sunToggle.disabled = true;
      sunToggle.classList.remove('is-active');
      if (sunDot) sunDot.hidden = true;
      if (sunPill) sunPill.hidden = true;
      sunDrawer.classList.remove('is-open');
      sunDrawer.hidden = true;
      syncWeatherOptionsVisibility();
      return;
    }
    sunToggle.disabled = false;
    if (sunDot) sunDot.hidden = false;
    sunToggle.setAttribute('aria-expanded', String(sunExpanded));
    sunToggle.classList.toggle('is-active', sunExpanded);
    sunToggle.title = t('sun.toggleHint');
    sunToggle.setAttribute('aria-label', sunToggle.title);
    if (sunPill) {
      sunPill.hidden = false;
      sunPill.disabled = false;
      sunPill.innerHTML = `${SUN_ICONS.sunrise}<span>${pillSummary}</span>`;
      sunPill.classList.toggle('is-active', sunExpanded);
      sunPill.setAttribute('aria-expanded', String(sunExpanded));
      sunPill.title = t('sun.toggleHint');
      sunPill.setAttribute('aria-label', `${t('toolbox.sunLabel')}: ${pillSummary}`);
    }
    sunDrawer.hidden = false;
    sunDrawer.classList.toggle('is-open', sunExpanded);
    const badgeEl = el('span', 'toolbox-sun-date', shortDate);
    sunBar.replaceChildren(items, badgeEl);
    sunBar.title = isToday ? t('sun.hintToday') : t('sun.hintTrackDate', { date: dateLabel });
    syncWeatherOptionsVisibility();
  }

  function render({ active, summary, attachmentCounts, updateState = null }) {
    latestState = { active, summary, attachmentCounts, updateState };
    measureButton.querySelector('strong').textContent = t(active
      ? 'measure.active' : summary.pointCount > 0 ? 'measure.resume' : 'measure.start');
    measureButton.title = t(active ? 'measure.stopTitle' : 'measure.startTitle');
    measureButton.setAttribute('aria-label', measureButton.title);
    attachmentButton.disabled = attachmentCounts.total === 0;
    attachmentButton.title = attachmentCounts.total > 0
      ? t('attachments.summary', attachmentCounts)
      : t('attachments.none');
    attachmentButton.setAttribute('aria-label', attachmentButton.title);
    coordinateButton.title = t('toolbox.coordinatesHint');
    coordinateButton.setAttribute('aria-label', coordinateButton.title);
    exportButton.disabled = !exportAvailable();
    exportButton.title = exportAvailable() ? t('toolbox.exportHint') : t('export.empty');
    exportButton.setAttribute('aria-label', exportButton.title);
    editButton.disabled = !editAvailable();
    if (compareButton) {
      compareButton.disabled = !compareAvailable();
      const count = Number(compareCount?.()) || 0;
      const activeCompareName = compareLabel?.() || '';
      compareButton.querySelector('strong').textContent = t('toolbox.compare');
      compareButton.classList.toggle('has-compare', count > 0);
      if (compareBadge) {
        compareBadge.hidden = count === 0;
        compareBadge.textContent = String(count);
      }
      compareButton.title = count > 1
        ? t('toolbox.compareActiveMulti', { count })
        : (activeCompareName ? t('toolbox.compareActive', { name: activeCompareName }) : t('toolbox.compareHint'));
      compareButton.setAttribute('aria-label', compareButton.title);
    }
    const available = weatherAvailable();
    for (const tab of weatherTabs.querySelectorAll('[data-weather-category]')) {
      tab.setAttribute('aria-pressed', String(tab.dataset.weatherCategory === weatherCategory));
    }
    weatherTabs.hidden = !available || weatherCategories.length <= 1;
    for (const option of weatherPicker.querySelectorAll('[data-weather-mode]')) {
      option.setAttribute('aria-pressed', String(option.dataset.weatherMode === weatherMode));
      option.disabled = Boolean(option.dataset.weatherMode === 'highest' && !weatherHasElevation());
    }
    weatherPicker.hidden = !available || weatherModes.length === 0;
    const activeProvider = activeWeatherProvider();
    for (const option of weatherProviderPicker.querySelectorAll('[data-weather-provider]')) {
      option.setAttribute('aria-pressed', String(option.dataset.weatherProvider === activeProvider));
    }
    const activeProviders = weatherProvidersByCategory[weatherCategory] || [];
    weatherProviderPicker.hidden = !available || activeProviders.length === 0;
    syncWeatherOptionsVisibility();
    weatherButton.disabled = !available;
    syncWeatherButton();
    renderSunBar();
    renderThemeState();
    renderCloudShareState();
    const hasNew = Boolean(updateState?.hasUpdate && updateState?.latestVersion);
    updateButton.classList.toggle('has-update', hasNew);
    updateButton.textContent = hasNew
      ? t('update.newBadge', { version: `v${updateState.latestVersion}` })
      : (updateState?.status === 'checking' ? t('update.checking') : t('update.checkNow'));
  }

  function relabel() {
    quickGrid.setAttribute('aria-label', t('toolbox.quickTools'));
    coordinateButton.querySelector('strong').textContent = t('toolbox.coordinates');
    exportButton.querySelector('strong').textContent = t('toolbox.export');
    attachmentButton.querySelector('strong').textContent = t('toolbox.attachments');
    editButton.querySelector('strong').textContent = t('toolbox.edit');
    editButton.title = t('toolbox.editHint');
    editButton.setAttribute('aria-label', editButton.title);
    if (compareButton) {
      compareButton.querySelector('strong').textContent = t('toolbox.compare');
      const count = Number(compareCount?.()) || 0;
      const activeCompareName = compareLabel?.() || '';
      compareButton.title = count > 1
        ? t('toolbox.compareActiveMulti', { count })
        : (activeCompareName ? t('toolbox.compareActive', { name: activeCompareName }) : t('toolbox.compareHint'));
      compareButton.setAttribute('aria-label', compareButton.title);
    }
    weatherButton.querySelector('.toolbox-weather-title-text').textContent = t('toolbox.weather');
    syncWeatherButton();
    renderSunBar();
    weatherTabs.setAttribute('aria-label', t('toolbox.weatherCategory'));
    for (const tab of weatherTabs.querySelectorAll('[data-weather-category]')) {
      tab.textContent = t(`weather.category.${tab.dataset.weatherCategory}`);
    }
    weatherPicker.setAttribute('aria-label', t('toolbox.weatherTarget'));
    for (const option of weatherPicker.querySelectorAll('[data-weather-mode]')) {
      option.querySelector('.toolbox-weather-mode-label').textContent =
        t(`weather.mode.${option.dataset.weatherMode}`);
    }
    weatherProviderPicker.setAttribute('aria-label', t('toolbox.weatherProvider'));
    for (const option of weatherProviderPicker.querySelectorAll('[data-weather-provider]')) {
      const provider = option.dataset.weatherProvider;
      option.querySelector('.toolbox-weather-mode-label').textContent =
        t(`weather.provider.${provider}`);
      const desc = t(`weather.desc.${provider}`);
      option.title = desc;
      option.setAttribute('aria-label', desc);
    }
    if (themePick) {
      themePick.setAttribute('aria-label', t('theme.label'));
      renderThemeState();
    }
    renderCloudShareState();
  }

  return {
    view,
    measureButton,
    render,
    relabel,
    weatherMode: () => weatherMode,
    setWeatherMode(mode) {
      if (!weatherModes.includes(mode)) return false;
      weatherMode = mode;
      if (latestState) render(latestState);
      return true;
    },
    weatherCategory: () => weatherCategory,
    weatherProvider: () => activeWeatherProvider(),
    setWeatherCategory(category) {
      if (!weatherCategories.includes(category)) return false;
      weatherCategory = category;
      onWeatherCategoryChange?.(category);
      rebuildProviderPicker();
      syncWeatherButton();
      if (latestState) render(latestState);
      return true;
    },
    setWeatherProvider(provider) {
      const targetCategory = weatherCategories.find((cat) => (weatherProvidersByCategory[cat] || []).includes(provider));
      if (!targetCategory) return false;
      weatherCategory = targetCategory;
      selectedProviders[targetCategory] = provider;
      onWeatherCategoryChange?.(targetCategory);
      onWeatherProviderChange?.(targetCategory, provider);
      rebuildProviderPicker();
      syncWeatherButton();
      if (latestState) render(latestState);
      return true;
    },
    isWeatherModeEnabled: (mode) => !(mode === 'highest' && !weatherHasElevation()),
  };
}
