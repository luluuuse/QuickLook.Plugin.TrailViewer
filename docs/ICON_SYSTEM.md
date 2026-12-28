# Icon system

TrailViewer uses one application-owned icon registry in `viewer/icons.js`. Do not add SVG paths directly to
individual feature modules.

The map-layer panel follows the same translucent tool-surface tokens as the toolbox, measurement and
overlay-export panels.

The toolbox, layer panel and waypoint list are mutually exclusive and share one top anchor. Overlay export also
closes the floating panels. The map-layer menu filters its source list to the active map type.

## Visual contract

| Property | Value |
|---|---|
| Coordinate grid | `0 0 24 24` |
| Default size | `16 × 16 px` |
| Medium inline size | `14 × 14 px` |
| Dense inline size | `12 × 12 px` |
| Stroke | `1.75` |
| Caps and joins | round |
| UI fill | none |
| Colour | `currentColor` |
| Hover colour | `var(--icon-hover)` |
| Disabled colour | `var(--icon-disabled)` |
| Active colour | `var(--icon-active)` |
| Active surface | `var(--icon-active-background)` |
| Active underline | `inset 0 -2px var(--icon-active-line)` |

Buttons keep their visible labels, tooltips, `aria-label`, focus order and pressed/expanded semantics. Icons are
decorative and always `aria-hidden="true"`.

## Three icon tracks

- **UI icons** have no fill and describe an action or state. Use `iconElement()` for DOM controls,
  `iconMarkup()` for trusted Leaflet HTML, and `setIcon()` when replacing an existing node's content.
- **Data symbols** describe map information. They keep their semantic red, yellow, green or cyan fill, but use a
  dark `1.5` outline through the shared `data-symbol` and `symbol-*` classes. Use `symbolMarkup()` for SVG data
  symbols; simple circles and paths rendered by Leaflet continue to use the
  shared numeric values. The waypoint pin uses a symmetric `24×32` data grid; its camera badge is positioned
  independently so the pin itself stays optically centred.
- **Weather marks** (`WEATHER_MARKS`) label the three route-weather points and sit in their own registry because
  they are neither a control nor map geometry: a green start pin, a red end square and an amber mountain peak.
  They consume theme-calibrated `--weather-mark-*` CSS tokens (`1.7` stroke with subtle tinted fill) so contrast
  stays above `3:1` in both dark and light themes while keeping the three silhouettes distinct at 16 px without
  relying on colour alone. Use `weatherMarkMarkup()` or `weatherMarkElement()`.

Never use a filled UI icon for status colour. Never remove semantic data fill merely to match a toolbar control.

## Adding an icon

1. Add one uniquely named entry to `UI_ICONS`, `DATA_SYMBOLS` or `WEATHER_MARKS` in `viewer/icons.js`.
2. Reuse the `24×24` grid and existing stroke contract. Add no inline `fill` to UI paths.
3. Use the three standard even sizes: `16 px` default, `14 px` medium inline buttons/headings, or `12 px` compact chevrons, checks and tight metadata badges.
4. Keep the control's existing text label and accessible name.
5. Add the name to `tests/unit/icons.test.mjs` when it belongs to a required control family.
6. Add or update browser assertions in `tests/icons-test.cjs`; verify both default and compact tiers when used.

Unknown names fall back to `circle-help` for UI icons, `warning` for data symbols and `start` for weather
marks, so a missing registration fails visibly without injecting unchecked markup.

`iconElement()` and `weatherMarkElement()` cache one `<template>` per resolved visual
configuration and clone its first SVG child. Repeated tool, layer and map updates therefore do not reparse the
same trusted SVG markup.

## Leaflet controls

`installLeafletIcons(map, { closeLabel })` replaces the native text content of zoom controls and popup close
buttons while leaving `viewer/vendor/leaflet/` unchanged. Any future Leaflet control that exposes a text glyph
should receive the same adapter rather than overriding the vendored file.

## Initial registry families

- Map controls: plus/minus zoom, four-corner fit-bounds, grid/no-map, six-tooth settings gear, marker pin, list,
  close, check and chevrons. Fit-bounds deliberately differs from the coordinate and centre-point crosshairs.
- Map source categories: route nodes, contour lines, globe and configuration sliders.
- Toolbox and measurement: toolbox, circle-help for the shortcut reference, ruler, coordinates, folded map for
  overlay export, stacked photo for attachment export, cloud all-photo export, folder embedded-photo export,
  copy, finish section, centre point, undo, redo, clear and stop.
- Route weather: the cloud action icon plus the coloured start, end and peak map-pin marks.
- Splits: the route toggle and chevron; metric table headers intentionally remain text-only.
- Overview and photos: filter, edit, close, previous and next.
- Status and data: waypoint, camera, direction, warning, activity, start/end, profile pins, scrubber, and the
  standardized `18×18` map-snapping reticles (`snap-marker` diamond, `snap-measure` square and `snap-track`
  cross, rendered with shared `--snap-*` tokens and lightweight `.snap-label` tags).
