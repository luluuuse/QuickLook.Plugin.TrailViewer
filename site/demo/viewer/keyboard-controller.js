const STEP_KEYS = { arrowright: 1, arrowleft: -1, d: 1, a: -1 };
const LAYER_KEYS = { q: -1, e: 1 };

export function createKeyboardController({
  LAYERS,
  photoViewer,
  waypointController,
  measurement: getMeasurement,
  layerSwitch: getLayerSwitch,
  toolbox: getToolbox,
  trackColor: getTrackColor,
  profile: getProfile,
  playback: getPlayback,
  editor: getEditor,
  commandPalette: getCommandPalette,
  recap: getRecap,
  fit,
  zoomIn,
  zoomOut,
  toggleChrome,
  toggle3d,
  onReloadBlocked,
  onEditGuardBlocked,
}) {
  function cycleLayer(step) {
    const switcher = getLayerSwitch();
    if (!switcher) return;
    if (switcher.current() === 'none' && switcher.resumeMap) {
      switcher.resumeMap();
      return;
    }
    // A category with no provider (Custom, until the user adds one) is not a stop on the Q/E walk: landing
    // there would show an empty source list and leave the map unchanged. A category that declares no provider
    // map at all is left alone, so a caller that only names categories still cycles through all of them.
    const keys = Object.keys(LAYERS)
      .filter((key) => !LAYERS[key].settingsOnly)
      .filter((key) => LAYERS[key].providers === undefined
        || Object.keys(LAYERS[key].providers).length > 0);
    if (keys.length === 0) return;
    const at = keys.indexOf(switcher.currentCategory());
    switcher.select(keys[(at + step + keys.length) % keys.length], true);
  }

  function pressKey(name) {
    if (name === 'f5-blocked') {
      onReloadBlocked?.();
      return;
    }
    if (name === 'edit-guard-blocked') {
      onEditGuardBlocked?.();
      return;
    }
    if (name === 'escape') {
      if (photoViewer.isOpen()) {
        photoViewer.hide?.();
        return;
      }
      const recap = getRecap?.();
      if (recap?.isOpen?.()) {
        recap.handleEscape?.();
        return;
      }
      const palette = getCommandPalette?.();
      if (palette?.isOpen?.()) {
        palette.close();
        return;
      }
      const editor = getEditor?.();
      if (editor?.isActive?.()) {
        const switcher = getLayerSwitch?.();
        if (switcher?.isOpen?.()) switcher.close?.();
        else editor.requestExit?.();
        return;
      }
      const measurement = getMeasurement?.();
      if (measurement?.active?.()) {
        measurement.stop?.();
        return;
      }
      const switcher = getLayerSwitch?.();
      if (switcher?.isOpen?.()) {
        switcher.close?.();
        return;
      }
      const toolbox = getToolbox?.();
      if (toolbox?.isOpen?.()) {
        toolbox.close?.();
        return;
      }
      if (getPlayback?.()?.isActive?.()) {
        getPlayback?.()?.stop?.();
      }
      return;
    }
    if (name === 'enter') {
      if (photoViewer.isOpen()) return;
      if (getRecap?.()?.isOpen?.()) return;
      if (getCommandPalette?.()?.isOpen?.()) return;
      if (getEditor?.()?.isActive?.()) return;
      if (typeof document !== 'undefined') {
        const active = document.activeElement;
        if (active && typeof active.matches === 'function'
          && active.matches('button:not(:disabled), [role="button"]:not([aria-disabled="true"]), a[href], summary')) {
          /** @type {HTMLElement} */ (active).click();
          return;
        }
      }
      if (getPlayback?.()?.isActive?.()) {
        getPlayback?.()?.toggle?.();
      }
      return;
    }
    if (photoViewer.isOpen()) return;
    const recap = getRecap?.();
    if (recap?.isOpen?.()) {
      return;
    }
    const palette = getCommandPalette?.();
    if (name === 'ctrl+k') {
      palette?.toggle?.();
      return;
    }
    if (palette?.isOpen?.()) return;
    if (name === '+' || name === '=') {
      zoomIn?.();
      return;
    }
    if (name === '-') {
      zoomOut?.();
      return;
    }
    const editor = getEditor?.();
    if (editor?.isActive?.()) {
      if (name === 'z') {
        editor.undo();
        return;
      }
      if (name === 'Z') {
        editor.redo();
        return;
      }
      if (name === 'ctrl+s') {
        editor.save();
        return;
      }
      if (name >= '1' && name <= '6') {
        editor.selectToolByIndex?.(Number(name) - 1);
        return;
      }
      if (name === '[') {
        editor.toggleDrawer?.();
        return;
      }
      if (name === 'l' || name === 'm' || name === 't' || name === 's' || name === '3'
        || name === 'h' || name === 'j' || name === 'k' || name === ']' || name === 'p') {
        return;
      }
    }
    if (name === '3') {
      toggle3d?.();
      return;
    }
    const measurement = getMeasurement?.();
    if (name === 'm') {
      if (measurement?.active()) measurement.stop();
      else measurement?.start();
      return;
    }
    if (name === 'z' || name === 'Z') {
      if (name === 'z') measurement?.undo();
      else measurement?.redo();
      return;
    }
    if (name === 'c') {
      fit();
      return;
    }
    if (name === 't') {
      getToolbox?.()?.toggle();
      return;
    }
    if (name === 'p') {
      getProfile?.()?.toggleCollapsed?.();
      return;
    }
    if (name === 'h') {
      getPlayback?.()?.shuttleReverse?.();
      return;
    }
    if (name === 'j') {
      getPlayback?.()?.toggle?.();
      return;
    }
    if (name === 'k') {
      getPlayback?.()?.shuttleForward?.();
      return;
    }
    if (name === '[') {
      getPlayback?.()?.stepSpeed?.(-1);
      return;
    }
    if (name === ']') {
      getPlayback?.()?.stepSpeed?.(1);
      return;
    }
    if (name === 'l') {
      getTrackColor?.()?.cycle?.();
      return;
    }
    if (name === 's') {
      toggleChrome();
      return;
    }
    if (name === 'w') {
      if (waypointController.hasControl()) waypointController.toggle();
      return;
    }
    if (name === 'x') {
      const switcher = getLayerSwitch();
      if (!switcher) return;
      if (switcher.toggleNoMap) switcher.toggleNoMap();
      else if (switcher.current?.() === 'none') switcher.resumeMap?.();
      else switcher.select?.('none', true);
      return;
    }
    const turn = LAYER_KEYS[name];
    if (turn) cycleLayer(turn);
  }

  const ZOOM_KEY_REPEAT_MS = 180;
  let lastZoomKeyTime = 0;

  function onKeyDown(event) {
    const key = event.key.toLowerCase();
    const photoOpen = photoViewer.isOpen();
    if (!photoOpen && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && key === 'k') {
      event.preventDefault();
      if (event.repeat) return;
      pressKey('ctrl+k');
      return;
    }
    const palette = getCommandPalette?.();
    if (palette?.isOpen?.()) {
      if (event.isComposing || event.keyCode === 229) return;
      if (key === 'escape') {
        event.preventDefault();
        palette.close();
      }
      return;
    }
    const target = event.target;
    if (target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
    const measurement = getMeasurement?.();
    if (!photoOpen && event.ctrlKey && !event.altKey && !event.metaKey
      && key === 'z' && measurement?.active()) {
      event.preventDefault();
      if (event.repeat) return;
      if (event.shiftKey) measurement.redo();
      else measurement.undo();
      return;
    }
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    if (!photoOpen && (key === '+' || key === '=' || key === '-')
      && !getRecap?.()?.isOpen?.() && !getCommandPalette?.()?.isOpen?.()) {
      event.preventDefault();
      const now = Date.now();
      if (event.repeat && now - lastZoomKeyTime < ZOOM_KEY_REPEAT_MS) return;
      lastZoomKeyTime = now;
      pressKey(key === '-' ? '-' : '+');
      return;
    }
    const editorActive = Boolean(getEditor?.()?.isActive?.());
    const editorShortcut = editorActive && !event.shiftKey
      && ((key >= '1' && key <= '6') || key === '[');
    if (!photoOpen && editorShortcut) {
      if (event.repeat) return;
      event.preventDefault();
      pressKey(key);
      return;
    }
    if (!event.shiftKey && key === 'escape') {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.repeat) return;
      event.preventDefault();
      pressKey('escape');
      return;
    }
    if (!event.shiftKey && key === 'enter') {
      if (event.isComposing || event.keyCode === 229) return;
      if (target?.closest?.('button, a[href], summary, [role="button"]')) return;
      if (event.repeat) return;
      event.preventDefault();
      pressKey('enter');
      return;
    }
    const plainShortcut = !event.shiftKey
      && (key === 'w' || key === 's' || key === 'c' || key === 'm' || key === 't'
        || key === 'l' || key === 'x' || key === '3' || LAYER_KEYS[key]
        || (!editorActive && (key === 'p' || key === 'h' || key === 'j' || key === 'k' || key === '[' || key === ']')));
    if (!photoOpen && plainShortcut) {
      if (event.repeat) return;
      event.preventDefault();
      pressKey(key);
      return;
    }
    const delta = STEP_KEYS[key];
    if (!delta) return;
    if (getEditor?.()?.isActive?.()) return;
    event.preventDefault();
    waypointController.stepByKey(delta);
  }

  return { pressKey, onKeyDown };
}
