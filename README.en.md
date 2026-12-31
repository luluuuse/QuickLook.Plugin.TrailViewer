<div align="center">
  <img src="viewer/assets/trailviewer-icon.svg" alt="TrailViewer" width="104" height="104">

# QuickLook.Plugin.TrailViewer

[简体中文](README.md) | English | [Website](https://wtod.tech) | [Try Online](https://wtod.tech/app/)

</div>

Preview GPX, KML, KMZ, FIT, TCX and GeoJSON tracks directly in QuickLook on Windows (**TrailViewer** · Chinese name: **一瞥山**). Press <kbd>Space</kbd> on a track file in Explorer to inspect the route, 3D terrain, waypoints, photos, elevation profile and Annual Recap without opening a map application.

<table>
  <tr>
    <th width="50%" align="center">ClimbPro climbs &amp; Swiss Paper theme</th>
    <th width="50%" align="center">Waypoint photos &amp; Liquid Glass theme</th>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="site/assets/case-climbpro.webp" alt="ClimbPro major climb highlighting and multi-day elevation profile in Swiss Paper theme" width="100%"></td>
    <td width="50%" align="center"><img src="site/assets/case-waypoints.webp" alt="Portrait waypoint photo card and supply-filtered waypoint overview in Liquid Glass theme on satellite imagery" width="100%"></td>
  </tr>
  <tr>
    <th width="50%" align="center">Non-destructive track editor</th>
    <th width="50%" align="center">Full-screen Annual Recap (8 posters)</th>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="site/assets/case-editor.webp" alt="Non-destructive track editor with trim/split panel, segment list and profile crop" width="100%"></td>
    <td width="50%" align="center"><img src="site/assets/case-recap.webp" alt="Full-screen Annual Recap in Glass theme showing 8 portrait 9:16 trail-signpost posters and Privacy Mode" width="100%"></td>
  </tr>
</table>

## Quick start

### Manual installation

1. Install **QuickLook** first (skip if already installed) via the [Microsoft Store](https://apps.microsoft.com/detail/9nv4bs3l1h4s), [QuickLook GitHub Releases](https://github.com/QL-Win/QuickLook/releases), or `winget install QL-Win.QuickLook`.
2. Download the latest `.qlplugin` (Windows x64 / x86) from [GitHub Releases](https://github.com/luluuuse/QuickLook.Plugin.TrailViewer/releases/latest) or the [GitCode Mirror](https://gitcode.com/luluse/QuickLook.Plugin.TrailViewer/releases).
3. Press <kbd>Space</kbd> on (or open) the `.qlplugin` package to install it, then click **Restart now...** in the panel to restart QuickLook.
4. Select a `.gpx`, `.kml`, `.kmz`, `.fit`, `.tcx` or `.geojson` file in Explorer and press <kbd>Space</kbd>.

### Install with an AI Agent

If you use Claude Code, Cursor, Codex, Antigravity, or another terminal-capable AI assistant, paste the prompt below to install and verify it automatically:

```text
Please install the TrailViewer (QuickLook.Plugin.TrailViewer) plugin on this Windows PC:
1. Check whether QuickLook is installed; if not, ask my confirmation before running `winget install QL-Win.QuickLook`.
2. Download the latest `.qlplugin` package from GitHub Releases (https://github.com/luluuuse/QuickLook.Plugin.TrailViewer/releases/latest).
3. Verify the official SHA256 checksum, install the `.qlplugin` via QuickLook (or extract to the QuickLook user plugin directory), and restart QuickLook.
4. Report the installed version and remind me to select any GPX/KML/FIT file in Explorer and press Space to preview.
```

> **Try online & companion apps:**
> - **Web App & PWA:** Open [wtod.tech/app/](https://wtod.tech/app/) on desktop or mobile to inspect local tracks across all 6 formats (100% local parsing, zero uploads, installable offline PWA with 3D terrain, ClimbPro, lossless editing, and live GPS).
> - **Android App:** Lightweight edge-to-edge native WebView shell (`trail-viewer-android`) supporting system file open/share and direct saves to Gallery / Downloads.
> - **2bulu Browser Extension:** Chrome / Edge MV3 extension (`trail-viewer-2bulu-ext`) for zero-extra-request map replacement and GPX / KML / TCX / GeoJSON downloads on 2bulu pages.

### Common controls

| Category | Action | Shortcut / Entry |
|---|---|---|
| **View & basemaps** | Switch basemap / No-map mode / Fit complete route | <kbd>Q</kbd> <kbd>E</kbd> / <kbd>X</kbd> / <kbd>C</kbd> |
| | Smooth zoom (hold `Alt` + wheel for fine precision) | Wheel / <kbd>+</kbd> <kbd>-</kbd> |
| | Toggle 3D terrain / Cycle track coloring | <kbd>3</kbd> / <kbd>L</kbd> |
| | Collapse or expand profile / Hide UI chrome | <kbd>P</kbd> / <kbd>S</kbd> |
| **Track playback** | Reverse shuttle / Pause or resume / Forward shuttle | <kbd>H</kbd> / <kbd>J</kbd> / <kbd>K</kbd> (<kbd>[</kbd> <kbd>]</kbd> speed) |
| **Waypoints & measure** | Move between waypoints / Show or hide waypoints | <kbd>←</kbd> <kbd>→</kbd> (or <kbd>A</kbd> <kbd>D</kbd>) / <kbd>W</kbd> |
| | Start or finish measuring | <kbd>M</kbd> |
| | Undo / Redo (measure & editor) | <kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> |
| **Command palette** | Search basemaps / themes / waypoints / actions | <kbd>Ctrl</kbd>+<kbd>K</kbd> |
| **Toolbox & editor** | Open or close toolbox | <kbd>T</kbd> |
| | Switch editor tools / collapse drawer | <kbd>1</kbd>–<kbd>6</kbd> / <kbd>[</kbd> |
| | Non-destructive track editor / Save or export | Toolbox → Edit track / <kbd>Ctrl</kbd>+<kbd>S</kbd> |
| | Export overlay image / Weather & sun | Toolbox → Export overlay / Weather & sun |

## Highlights

### Maps and basemaps

- **Built-in basemaps & outdoor overlays:** 7 built-in basemaps across Road (OpenStreetMap), Terrain (CyclOSM, OpenHikingMap, OpenTopoMap) and Satellite (Esri World Imagery, Esri Clarity, Sentinel-2 Cloudless), with multi-node switching, direct host network probing (using local coordinates for regional presets), 3 toggleable transparent outdoor overlays (Waymarked Hiking/Cycling and OpenSnowMap Pistes, softened by default with inline opacity control), and local disk tile caching.
- **On-demand 3D terrain:** click **3D** or press <kbd>3</kbd> to lazily open a 3D terrain canvas (local bundle, destroyed on exit to free GPU memory) draping the active basemap over cached global Terrarium DEM tiles at true `1×` elevation scale, with reset north, 360° orbit/tilt, and elevation-profile cursor sync; bottom-right 2D/3D map attribution auto-collapses into a compact `i` badge after 4 s (hover to expand, instant collapse on leave).
- **Unified source management, GCJ-02 alignment & offline grid:** 33 map source presets organized into 3 tabs (**Presets / API Key / Manual**: 24 free regional/global presets—including Amap Road/Satellite and Carto Dark/Light—plus 9 pro API-key presets including dual-layer Tianditu Road/Satellite), encrypted locally with the current Windows user's credentials; manage, categorize, reorder, and hide/restore both built-in and custom sources in **Map settings → Sources**, with **GCJ-02 alignment** (auto-enabled for Amap/Tencent presets so tiles align seamlessly with WGS-84 tracks without altering source coordinates), 512 px tiles, 2bulu placeholder conversion, and an offline Grid (no-map) mode.

### Track analysis and browsing

- **Track coloring, multi-track switching & route networks:** Per-segment coloring with adaptive direction arrows and distance labels, plus **Single / Elevation / Speed / Heart rate** coloring; multi-track files (such as 50/70/100 km race packs) provide a collapsible **Tracks** switcher to isolate any track's viewport, matching waypoints, stats, profile, and exports while dimming other tracks as reference lines; merged multi-route networks are detected automatically for fast loading.
- **Route intelligence & per-km splits:** Moving time, recording gaps, GPS jump detection, and Naismith / Langmuir / steep-uphill time estimates; per-kilometer splits and the multi-track switcher share a smooth collapsible left panel with sortable columns, outlier-resistant proportion bars, synchronized profile spotlighting, and global overlay scrollbars.
- **Elevation profile, ClimbPro, track playback & multi-day detection:** Compact single-row header, gradient-colored terrain, quartile distance ticks, horizontal range brush stats, automatic ClimbPro major climb chips, optional heart-rate overlay with whole-route average line, an inline 2D/3D **Track Playback** drawer (DaVinci-style <kbd>H</kbd>/<kbd>J</kbd>/<kbd>K</kbd> shuttle, `0.5×`–`8×` speeds, loop, 3D default elastic camera follow with optimal auto-zoom, and 6 animated 3D outdoor markers including **UFO**), a timezone-independent daylight/twilight/night solar band on the bottom axis, multi-day backpacking (`D1 / D2 / ...`) detection with hover stats and click-to-focus, and <kbd>P</kbd> collapse.
- **Waypoints and photo albums:** Route-ordered navigation, portrait 4:3 photo cards, full-screen lightbox (deepened blurred backdrop, bottom thumbnail strip for multi-photo waypoints, true source-pixel percentages, wheel zoom up to 800%, drag-to-pan, next-photo preloading, and open-in-browser), scrollable plain cards, and local danger/water/camp/exit insight labels.

### Editing and export

- **Non-destructive track editor:** Enter from the Toolbox hero card for **Track Info** (click the topbar title to edit name, activity type, and description), **Clip & Merge** (profile crop, click split, segment merge, external GPX/KML append), **Clean & Optimize** (drift cleanup, Elevation tools with one-click AWS Terrarium DEM elevation fill and smoothing, simplify), **Route Direction** (reverse, out-and-back, close loop, loop start), **Draw & Refine** (hand-drawn path, vertex editing, box erase), **Timeline** (timestamp shift, grade-adjusted virtual timeline), and **Waypoint Batch Tools** (sort, dedupe, milestone generation), all backed by multi-step undo/redo.
- **Multi-format export & offline KMZ:** Export to GPX, KML, KMZ (with optional offline remote photo packing and full time/heart-rate preservation), GeoJSON, TCX, or CSV, with same-format overwrite + `.bak` backup for GPX / KML / KMZ.
- **Overlay & attachment export:** Export transparent square, portrait and landscape PNG / SVG route overlays (with live preview, black/white/Swiss ink & backing choices, Track-only mode, and bottom elevation silhouette), plus concurrent resumable export of embedded, Data URI and HTTPS-linked photos.
- **Annual Recap (8 portrait 9:16 posters, lazy-loaded):** Overlaying **2 or more** reference tracks (3+ total) reveals **✦ Recap** in the top banner, alongside a seasonal **`✦ YYYY`** toolbar button (Dec 1 – Jan 31), `Ctrl+K`, and track picker shortcuts; opens full-screen while pausing background map rendering to generate 8 `1080×1920` posters—Cover (mountain name by default, switchable between Name / Date / Hide), China provincial & world footprint map, Elevation range chart, 12-month bars & 52-week heatmap, Hardest Day (with terrain shading & contours), 24-hour start/finish chart, **Heart Rate** (auto-unlocked when HR data is present, featuring a dot-matrix peak display, 5 intensity zones, Top 5 tracks with HR/elevation sparklines, and uphill/flat/downhill averages), and Hiking Profile; includes one-click **Privacy mode** (hides regions, graticules, coordinates, and exact dates while swapping the 52-week heatmap for a Mon–Sun weekday preference curve), automatic data cleaning & vehicle trimming (with one-click restore), **Night / Glacier / Navy / Glass** themes, zoomable preview, and single/batch PNG export.
- **Automatic route naming & source-file renaming:** Uses meaningful filenames first and identifies unnamed tracks via the built-in offline peak library and local route matching (with optional **Trail Share**); supports inline single-track renaming and batch source-file renaming in Annual Recap using 3 customizable templates with skip details, overwrite protection, and one-click undo.

### Utilities and experience

- **QuickLook native integration:** Syncs QuickLook's titlebar Light/Dark tone, appends live distance & ascent (`▲`), and exposes quick actions in the `···` menu.
- **Manual measurement, coordinates & reference track comparison:** Multi-section left-click distance measurement (right-drag to pan) with waypoint/point/track snapping and live totals; Point coordinates supports `WGS-84 / GCJ-02` toggle, Amap / Google Maps handoff, and live AWS Terrarium DEM elevation queries for points missing elevation; overlay read-only reference tracks across 2D and 3D with a floating distance/ascent delta banner.
- **Weather, sun & offline solar times:** Switch between **Weather** (Windy / Ventusky / Zoom Earth) and **Sun** (PeakFinder / ShadeMap) with per-category local persistence, and click the left icon of the card to expand zero-network NOAA sunrise, sunset, and civil dusk times.
- **Dual-source updater, bilingual UI & unit switch:** Quiet 24-hour background checks racing **GitHub Releases + GitCode mirror** with automatic failover (subtle cyan glow dot on the Toolbox toggle and emerald pill in the footer), bilingual release notes, version muting, **SHA256 package verification**, and native QuickLook installer handoff; switch in place between English/Chinese and Metric/Imperial (`km/m` ↔ `mi/ft`) with persistent preferences.

Detailed behavior, advanced controls and export examples are in [docs/USAGE.md](docs/USAGE.md).

## Compatibility

**Supported preview inputs:**

- **GPX 1.0 / 1.1:** tracks, waypoints, heart-rate extensions, and linked photos
- **KML 2.2:** `LineString`, `gx:Track`, `MultiGeometry`, closed `LinearRing` polygons, and `gx:SimpleArrayData` heart-rate arrays
- **KMZ:** zipped archives with embedded and remote photos, up to `1088 MB` total archive size (`1000 images / 1 GB` media cap, `64 MB` inner `.kml` limit)
- **FIT:** activities and courses with GPS records, compressed timestamps, elevation, heart rate, activity types, and course points (splits segments automatically across ≥ 30 m watch pauses, shows an activity summary for standalone no-GPS indoor `.fit` files; cadence, power, temperature and workout steps are not shown)
- **TCX / GeoJSON:** lazy-loaded preview of Training Center XML (tracks, elevation, heart rate, waypoints) and GeoJSON (lines, points, and polygon areas)

**Supported editor exports:**

- Export edited tracks to **GPX, KML, KMZ, GeoJSON, TCX, or CSV**; GPX, KML and KMZ support same-format overwrite with an automatic `.bak` backup.

**Size & rendering boundaries:**

- Single GPX, KML, FIT, TCX and GeoJSON files are limited to `64 MB` (batch overlay imports have no combined size cap). Long tracks render continuously with route lines, endpoints and viewport-sampled waypoints—skipping per-sample markers to stay smooth while panning and zooming. Invalid XML produces an explicit error page with the parser message.

## Privacy

The plugin never uploads your raw track files (GPX / KML / KMZ / FIT / TCX / GeoJSON), timestamps, heart-rate logs, waypoints, or filenames; files are always parsed locally.

- **Basemaps & external links:** Online basemaps contact their tile providers when selected, and custom sources contact the addresses you configure. **No-map mode** renders the route on a local grid. Weather & sun sends only the selected point coordinate (and optional elevation for PeakFinder) to the chosen site (Windy, Ventusky, Zoom Earth, PeakFinder, or ShadeMap).
- **Trail Share (off by default):** To recognize unnamed trails, only an anonymized route outline with 250 m trimmed from both ends is queried (tracks under 1.5 km are skipped, with offline peak fallback). Sharing trimmed outlines and route names is off by default, carries no account or device identity, and can be turned off anytime.
- **Updates & local storage:** Update checks contact GitHub / GitCode to fetch release metadata and verify `.qlplugin` SHA256 checksums. Preferences, custom names, and local route data are stored in local application data and are not tied to the versioned WebView cache.

## Troubleshooting

- If the preview still looks like the selected file as XML text, confirm the plugin is installed and enabled.
- If an upgrade does not appear, exit QuickLook from the tray completely and start it again.
- If online tiles are blank, check network access or enable **Grid** (No-map mode).
- Open overlays, tools, and playback dismiss step by step without accidentally closing the QuickLook preview window; you can also use the in-page close buttons.

More diagnostic details are in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) and
[docs/TESTING.md](docs/TESTING.md).

## Development

Start with [CONTRIBUTING.md](CONTRIBUTING.md). The main references are:

- [Architecture](docs/ARCHITECTURE.md)
- [Icon system](docs/ICON_SYSTEM.md)
- [Development setup](docs/DEVELOPMENT.md)
- [Testing](docs/TESTING.md)
- [Releasing](docs/RELEASING.md)
- [Changelog](CHANGELOG.md)

Typical local gate:

```text
npm ci
npm run verify
npm run release:check
```

Product versions follow Semantic Versioning. WebView cache identity is derived from viewer content and is
independent from the release number.

## Credits and license

This project is licensed under the **GNU General Public License v3.0 (GPL-3.0)** — see [LICENSE](LICENSE).

It is a fork of [McBenac/QuickLook.Plugin.GpxViewer](https://github.com/McBenac/QuickLook.Plugin.GpxViewer) (originally licensed under the MIT License). Verbatim upstream and third-party copyright and license notices are preserved in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Prior releases published under the MIT License remain licensed under MIT.
