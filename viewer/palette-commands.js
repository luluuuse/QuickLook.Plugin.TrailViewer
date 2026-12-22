/**
 * Pure builder for the Ctrl+K command palette items.
 * Receives all state and action handles via `deps` so command grouping,
 * shortcuts, keywords, and availability rules can be unit-tested directly.
 */
export function buildPaletteCommands(deps) {
  const {
    t,
    isEditing = false,
    editorShell = null,
    editorStore = null,
    is3DActive = false,
    toggle3DView = () => {},
    switcher,
    customEntryDisplayName = (entry) => entry?.name || '',
    mapOverlays = [],
    trackColorControl = null,
    activeProfile = null,
    waypointController = null,
    pressKey = () => {},
    toolboxController = null,
    gpx = null,
    openTrackEditor = () => {},
    pickComparisonTrack = () => {},
    openAnnualRecap = () => {},
    copySummary = () => {},
    toggleChrome = () => {},
    isImperial = false,
    toggleUnits = () => {},
    lang = 'en',
    toggleLang = () => {},
    themes = [],
    currentTheme = 'slate',
    setTheme = () => {},
    formatDistance = (meters) => `${meters} m`,
  } = deps;

  const items = [];
  const editing = Boolean(isEditing);

  if (editing && editorShell) {
    const group = t('palette.group.editor');
    const tools = editorShell.listTools?.() || [];
    for (const tool of tools) {
      items.push({
        id: `editor.tool.${tool.id}`,
        group,
        label: tool.label,
        keywords: `editor ${tool.id} ${tool.index + 1}`,
        shortcut: String(tool.index + 1),
        badge: tool.active ? t('palette.active') : '',
        active: tool.active,
        run: () => editorShell.selectToolByIndex?.(tool.index),
      });
    }
    items.push(
      {
        id: 'editor.drawer',
        group,
        label: t('editor.shortcut.drawer'),
        keywords: 'drawer sidebar collapse expand',
        shortcut: '[',
        run: () => editorShell.toggleDrawer?.(),
      },
      {
        id: 'editor.undo',
        group,
        label: t('editor.undo'),
        keywords: 'undo back',
        shortcut: 'Ctrl+Z',
        run: () => editorStore?.undo(),
      },
      {
        id: 'editor.redo',
        group,
        label: t('editor.redo'),
        keywords: 'redo',
        shortcut: 'Ctrl+Shift+Z',
        run: () => editorStore?.redo(),
      },
      {
        id: 'editor.save',
        group,
        label: t('editor.save'),
        keywords: 'save export gpx kml kmz',
        shortcut: 'Ctrl+S',
        run: () => editorShell?.triggerSave(),
      },
    );
  } else {
    const group = t('palette.group.actions');
    items.push(
      {
        id: 'action.fit',
        group,
        label: t('palette.action.fit'),
        keywords: 'fit center zoom reset view',
        shortcut: 'C',
        run: () => pressKey('c'),
      },
      {
        id: 'action.toggle3d',
        group,
        label: t('palette.action.toggle3d'),
        keywords: '3d terrain elevation maplibre',
        shortcut: '3',
        badge: is3DActive ? t('palette.active') : '',
        active: Boolean(is3DActive),
        run: () => { void toggle3DView(); },
      },
      {
        id: 'action.noMap',
        group,
        label: t('palette.action.noMap'),
        keywords: 'nomap grid offline blank',
        shortcut: 'X',
        badge: switcher.current() === 'none' ? t('palette.active') : '',
        active: switcher.current() === 'none',
        run: () => switcher.toggleNoMap(),
      },
      {
        id: 'action.colorMode',
        group,
        label: t('palette.action.colorMode'),
        keywords: 'color heatmap pace elevation heart rate',
        shortcut: 'L',
        run: () => trackColorControl?.cycle?.(),
      },
    );
    if (activeProfile) {
      items.push({
        id: 'action.profile',
        group,
        label: t('palette.action.profile'),
        keywords: 'profile elevation chart climb',
        shortcut: 'P',
        run: () => activeProfile?.toggleCollapsed?.(),
      });
    }
    if (waypointController?.hasControl?.()) {
      items.push({
        id: 'action.waypoints',
        group,
        label: t('palette.action.waypoints'),
        keywords: 'waypoints pins markers toggle',
        shortcut: 'W',
        run: () => waypointController.toggle(),
      });
    }
    if (waypointController?.hasOverview?.()) {
      items.push({
        id: 'action.waypointList',
        group,
        label: t('palette.action.waypointList'),
        keywords: 'waypoints list overview filter',
        run: () => waypointController.openOverview(),
      });
    }
    items.push(
      {
        id: 'action.measure',
        group,
        label: t('palette.action.measure'),
        keywords: 'measure ruler distance',
        shortcut: 'M',
        run: () => pressKey('m'),
      },
      {
        id: 'action.coordinates',
        group,
        label: t('palette.action.coordinates'),
        keywords: 'coordinates lat lon gps wgs84 gcj02',
        run: () => toolboxController?.openView?.('coordinate'),
      },
    );
    if (gpx && !gpx.network) {
      items.push({
        id: 'action.edit',
        group,
        label: t('palette.action.edit'),
        keywords: 'edit track crop split clean dem',
        run: () => { void openTrackEditor({ initialTool: 'crop' }); },
      });
    }
    items.push(
      {
        id: 'action.compare',
        group,
        label: t('palette.action.compare'),
        keywords: 'compare reference overlay track',
        run: () => { void pickComparisonTrack(); },
      },
      {
        id: 'action.recap',
        group,
        label: t('palette.action.recap'),
        keywords: 'recap annual year summary poster 年度 总结 回顾 报告 海报',
        run: () => { void openAnnualRecap(); },
      },
      {
        id: 'action.export',
        group,
        label: t('palette.action.export'),
        keywords: 'export png overlay transparent',
        run: () => toolboxController?.openView?.('export'),
      },
      {
        id: 'action.attachments',
        group,
        label: t('palette.action.attachments'),
        keywords: 'attachments photos images export',
        run: () => toolboxController?.openView?.('attachments'),
      },
      {
        id: 'action.copySummary',
        group,
        label: t('palette.action.copySummary'),
        keywords: 'copy summary stats text',
        run: () => { void copySummary(); },
      },
      {
        id: 'action.chrome',
        group,
        label: t('palette.action.chrome'),
        keywords: 'hide show ui chrome clean',
        shortcut: 'S',
        run: () => toggleChrome(),
      },
      {
        id: 'action.toggleUnits',
        group,
        label: t('palette.action.toggleUnits'),
        keywords: 'units metric imperial km mi ft',
        badge: t(isImperial ? 'units.imperial' : 'units.metric'),
        run: () => toggleUnits(),
      },
      {
        id: 'action.toggleLang',
        group,
        label: t('palette.action.toggleLang'),
        keywords: 'language english chinese 中文 英文',
        badge: lang === 'zh' ? '中文' : 'EN',
        run: () => toggleLang(),
      },
    );
  }

  // Basemaps & overlays (available in both preview and editor)
  const layerGroup = t('palette.group.layers');
  const activeLayerKey = switcher.current();
  for (const entry of switcher.listProviders?.() || []) {
    const label = entry.provider.custom
      ? customEntryDisplayName(entry.provider.custom, t)
      : t(entry.provider.label);
    const isActive = entry.key === activeLayerKey;
    items.push({
      id: `layer.${entry.key}`,
      group: layerGroup,
      label,
      keywords: `map basemap layer ${entry.category} ${entry.key}`,
      badge: isActive ? t('palette.active') : '',
      active: isActive,
      run: () => switcher.select(entry.key, true),
    });
  }
  const activeOverlays = switcher.activeOverlays?.() || new Set();
  for (const overlay of mapOverlays) {
    const isOn = activeOverlays.has(overlay.id);
    items.push({
      id: `overlay.${overlay.id}`,
      group: layerGroup,
      label: t(overlay.labelKey),
      keywords: `overlay trail ${overlay.id}`,
      badge: t(isOn ? 'palette.overlayOn' : 'palette.overlayOff'),
      active: isOn,
      run: () => switcher.toggleOverlay?.(overlay.id),
    });
  }

  // Themes
  const themeGroup = t('palette.group.themes');
  for (const mode of themes) {
    const isActive = mode === currentTheme;
    items.push({
      id: `theme.${mode}`,
      group: themeGroup,
      label: t(`theme.${mode}`),
      keywords: `theme appearance color ${mode}`,
      badge: isActive ? t('palette.active') : '',
      active: isActive,
      run: () => { setTheme(mode); },
    });
  }

  // Waypoints (preview only, cap at 50 for snappy scrolling)
  if (!editing) {
    const wptGroup = t('palette.group.waypoints');
    const stops = waypointController?.stops?.() || [];
    for (let i = 0; i < stops.length && i < 50; i += 1) {
      const stop = stops[i];
      const name = stop.point?.name || `${t('label.waypoint')} #${i + 1}`;
      const distBadge = Number.isFinite(stop.along) ? formatDistance(stop.along) : '';
      items.push({
        id: `waypoint.${i}`,
        group: wptGroup,
        label: name,
        keywords: `waypoint pin ${stop.point?.description || ''}`,
        badge: distBadge,
        run: () => {
          if (!waypointController.visible()) waypointController.show();
          waypointController.select(i);
        },
      });
    }
  }

  return items;
}
