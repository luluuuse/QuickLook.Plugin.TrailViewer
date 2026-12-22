<div align="center">
  <img src="viewer/assets/trailviewer-icon.svg" alt="TrailViewer" width="104" height="104">

# QuickLook.Plugin.TrailViewer

[简体中文](README.md) | English

</div>

Preview GPX, KML, KMZ, FIT, TCX and GeoJSON tracks directly in QuickLook on Windows (**TrailViewer** · Chinese name: **一瞥山**). Press <kbd>Space</kbd> on a track file in Explorer to inspect the route, 3D terrain, waypoints, photos and elevation profile without opening a map application.

<table>
  <tr>
    <th width="50%" align="center">ClimbPro climbs &amp; Swiss Paper theme</th>
    <th width="50%" align="center">Waypoint photos &amp; semantic overview</th>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="site/assets/screenshot-climbpro.webp" alt="ClimbPro major climb highlighting and multi-day elevation profile in Swiss Paper theme" width="100%"></td>
    <td width="50%" align="center"><img src="site/assets/screenshot-waypoints.webp" alt="Portrait waypoint photo card and supply-filtered waypoint overview on satellite imagery" width="100%"></td>
  </tr>
  <tr>
    <th width="50%" align="center">Non-destructive track editor</th>
    <th width="50%" align="center">On-demand 3D terrain &amp; unified toolbox</th>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="site/assets/screenshot-editor.webp" alt="Non-destructive track editor with trim/split panel, segment list and profile crop" width="100%"></td>
    <td width="50%" align="center"><img src="site/assets/screenshot-layers.webp" alt="On-demand 3D terrain, unified toolbox, weather &amp; offline solar times in Slate Dark theme" width="100%"></td>
  </tr>
</table>

## Quick start

1. Install **QuickLook** first (skip if already installed) via the [Microsoft Store](https://apps.microsoft.com/detail/9nv4bs3l1h4s), [QuickLook GitHub Releases](https://github.com/QL-Win/QuickLook/releases), or `winget install QL-Win.QuickLook`.
2. Download the latest `.qlplugin` (Windows x64 / x86) from [GitHub Releases](https://github.com/luluuuse/QuickLook.Plugin.TrailViewer/releases/latest) or the [GitCode Mirror](https://gitcode.com/luluse/QuickLook.Plugin.TrailViewer/releases).
3. Press <kbd>Space</kbd> on (or open) the `.qlplugin` package to install it, then click **Restart now...** in the panel to restart QuickLook.
4. Select a `.gpx`, `.kml`, `.kmz`, `.fit`, `.tcx` or `.geojson` file in Explorer and press <kbd>Space</kbd>.

### Common controls

| Category | Action | Shortcut / Entry |
|---|---|---|
| **View & basemaps** | Switch basemap / No-map mode / Fit complete route | <kbd>Q</kbd> <kbd>E</kbd> / <kbd>X</kbd> / <kbd>C</kbd> |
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

- **Built-in basemaps & outdoor overlays:** 9 built-in basemaps across Road (OpenStreetMap, Tianditu), Terrain (CyclOSM, OpenHikingMap, OpenTopoMap) and Satellite (Esri Imagery, Esri Clarity, EOX Sentinel-2 2025, Tianditu), with multi-node switching, direct host network probing, 3 toggleable transparent outdoor overlays (Waymarked Hiking/Cycling and OpenSnowMap Pistes, softened by default with inline opacity control), and local disk tile caching.
- **On-demand 3D terrain:** click **3D** or press <kbd>3</kbd> to lazily open a 3D terrain canvas (local bundle, destroyed on exit to free GPU memory) draping the active basemap over cached global Terrarium DEM tiles at true `1×` elevation scale, with reset north, 360° orbit/tilt, and elevation-profile cursor sync; bottom-right 2D/3D map attribution auto-collapses into a compact `i` badge after 4 s (hover to expand, instant collapse on leave).
- **Custom sources & offline grid:** 31 custom source presets organized into 3 tabs (**Regional / Pro API Key / Manual**: 24 free regional/global presets across East Asia, Europe, North America, Oceania and Global—including Amap Road/Satellite and Carto Dark/Light—with search, region filters, and one-click add, plus 7 pro outdoor API-key presets) unified inside Map Settings → Sources, with 512 px tile support, 2bulu placeholder auto-conversion, and an offline Grid (no-map) mode.

### Track analysis and browsing

- **Track coloring, multi-track switching & route networks:** Per-segment coloring with adaptive direction arrows and distance labels, plus **Single / Elevation / Speed / Heart rate** coloring; multi-track files (such as 50/70/100 km race packs) provide a collapsible **Tracks** switcher to isolate any track's viewport, matching waypoints, stats, profile, and exports while dimming other tracks as reference lines; merged multi-route networks are detected automatically for fast loading.
- **Route intelligence & per-km splits:** Moving time, recording gaps, GPS jump detection, and Naismith / Langmuir / steep-uphill time estimates; sortable per-kilometre splits with outlier-resistant proportion bars, synchronized profile spotlighting, and a unified compact left-column stack at `≤ 720 px` width or `≤ 520 px` height.
- **Elevation profile, ClimbPro, track playback & multi-day detection:** Compact single-row header, gradient-colored terrain, quartile distance ticks, horizontal range brush stats, automatic ClimbPro major climb chips, optional heart-rate overlay with whole-route average line, an inline 2D/3D **Track Playback** drawer (DaVinci-style <kbd>H</kbd>/<kbd>J</kbd>/<kbd>K</kbd> shuttle, `0.5×`–`8×` speeds, loop, 3D default elastic camera follow with optimal auto-zoom, and 6 animated miniature 3D outdoor markers including UFO), a timezone-independent daylight/twilight/night solar band on the bottom axis, intelligent multi-day backpacking (`D1 / D2 / ...`) detection with hover stats and click-to-focus, and <kbd>P</kbd> collapse.
- **Waypoints and photo albums:** Route-ordered navigation, portrait 4:3 photo cards, full-screen lightbox (deepened blurred backdrop, bottom thumbnail strip for multi-photo waypoints, true source-pixel percentages, wheel zoom up to 800%, drag-to-pan, next-photo preloading, and open-in-browser), scrollable plain cards, and local danger/water/camp/exit insight labels.

### Editing and export

- **Non-destructive track editor:** Enter from the Toolbox hero card for **Track Info** (click the topbar title to edit name, activity type, and description), **Clip & Merge** (profile crop, click split, segment merge, external GPX/KML append), **Clean & Optimize** (drift cleanup, Elevation tools with one-click AWS Terrarium DEM elevation fill and smoothing, simplify), **Route Direction** (reverse, out-and-back, close loop, loop start), **Draw & Refine** (hand-drawn path, vertex editing, box erase), **Timeline** (timestamp shift, grade-adjusted virtual timeline), and **Waypoint Batch Tools** (sort, dedupe, milestone generation), all backed by multi-step undo/redo.
- **Multi-format export & offline KMZ:** Export to GPX, KML, KMZ (with optional offline remote photo packing and full time/heart-rate preservation), GeoJSON, TCX, or CSV, with same-format overwrite + `.bak` backup for GPX / KML / KMZ.
- **Overlay & attachment export:** Export transparent square, portrait and landscape PNG route overlays (with live preview, black/white/Swiss ink & backing choices, Track-only mode, and bottom elevation silhouette), plus concurrent resumable export of embedded, Data URI and HTTPS-linked photos.
- **Annual Trail Recap (lazy-loaded):** Overlaying **7 or more** tracks reveals the **✦ Year Recap** button (zero first-screen cost) to generate a complete 9:16 (`1080×1920`) shareable poster deck—featuring an adaptive all-track Atlas Cover (unified 4-tier distance palette, `Date / Clean / Name` label modes, and 5D prestige-weighted Notable Routes ribbon), a high-res topology-preserving 34-province China map and an offline 176-country World choropleth (auto-focus, expedition arcs, and locator minimap), TOP 8 Swiss Elevation Range dumbbells, dual-metric 12-month bars + 52-week heatmap, Hardest Day with real AWS Terrarium 30m DEM hillshade & contours (plus ITRA telemetry and smoothed rolling-window max grade), a 24H Solar Chronograph dial (unified 4-tier arcs with 45-ring adaptive packing), Heart Rate, and a 360° Polar Mountain DNA Ring + calibrated 5D persona radar finale; includes a transparent track data-cleaning engine (with switchback-gap vehicle bridging) and one-click restore drawer, a 500+ offline peak library with host-persisted peak memory, **Navy / Night / Glacier** topographic themes, a `1080×1920` zoomable lightbox, visual AI batch naming, and one-click batch PNG export.

### Utilities and experience

- **QuickLook native integration:** Syncs QuickLook's titlebar Light/Dark tone, appends live distance & ascent (`▲`), and exposes quick actions in the `···` menu.
- **Manual measurement, coordinates & reference track comparison:** Multi-section left-click distance measurement (right-drag to pan) with waypoint/point/track snapping and live totals; Point coordinates supports `WGS-84 / GCJ-02` toggle, Amap / Google Maps handoff, and live AWS Terrarium DEM elevation queries for points missing elevation; overlay read-only reference tracks across 2D and 3D with a floating distance/ascent delta banner.
- **Weather, sun & offline solar times:** Switch between **Weather** (Windy / Ventusky / Zoom Earth) and **Sun** (PeakFinder / ShadeMap) with per-category local persistence, and click the left icon of the card to expand zero-network NOAA sunrise, sunset, and civil dusk times.
- **Dual-source updater, bilingual UI & unit switch:** Quiet 24-hour background checks racing **GitHub Releases + GitCode mirror** with automatic failover (subtle cyan glow dot on the Toolbox toggle and emerald pill in the footer), bilingual release notes, version muting, **SHA256 package verification**, and native QuickLook installer handoff; switch in place between English/Chinese and Metric/Imperial (`km/m` ↔ `mi/ft`) with persistent preferences.

Detailed behaviour, advanced controls and export examples are in [docs/USAGE.md](docs/USAGE.md).

## Compatibility

**Supported preview inputs:**

- **GPX 1.0 / 1.1:** tracks, waypoints, heart-rate extensions, and linked photos
- **KML 2.2:** `LineString`, `gx:Track`, `MultiGeometry`, closed `LinearRing` polygons, and `gx:SimpleArrayData` heart-rate arrays
- **KMZ:** zipped archives with embedded and remote photos, up to `1088 MB` total archive size (`1000 images / 1 GB` media cap, `64 MB` inner `.kml` limit)
- **FIT:** activities and courses with GPS records, compressed timestamps, elevation, heart rate, and course points (brief mode focuses on route data; laps, cadence, power, temperature and workout steps are not shown)
- **TCX / GeoJSON:** lazy-loaded preview of Training Center XML (tracks, elevation, heart rate, waypoints) and GeoJSON (lines, points, and polygon areas)

**Supported editor exports:**

- Export edited tracks to **GPX, KML, KMZ, GeoJSON, TCX, or CSV**; GPX, KML and KMZ support same-format overwrite with an automatic `.bak` backup.

**Size & rendering boundaries:**

- Single GPX, KML and FIT files are limited to `64 MB`. Long tracks render continuously with route lines, endpoints and viewport-sampled waypoints—skipping per-sample markers to stay smooth while panning and zooming. Invalid XML produces an explicit error page with the parser message.

## Privacy

The plugin never uploads your raw track files (GPX / KML / KMZ / FIT / TCX / GeoJSON), timestamps, heart-rate logs, waypoints, or filenames; files are always parsed locally.

- **Basemaps & external links:** Online basemaps contact their tile providers when selected, and custom sources contact the addresses you configure. **No-map mode** renders the route on a local grid. Weather & sun sends only the selected point coordinate (and optional elevation for PeakFinder) to the chosen site (Windy, Ventusky, Zoom Earth, PeakFinder, or ShadeMap).
- **Community route recognition & opt-in sharing:** Single-track preview and Annual Recap query `routes.wtod.tech` using only a **shape-preserving simplified mountain silhouette with 250 m trimmed off both start and end plus distance/ascent buckets** (tracks under 1.5 km are never uploaded; results are cached locally with silent offline fallback to the built-in peak library). **Community Route Sharing is off by default**; only when you explicitly enable it via the Tools header cloud icon or Annual Recap does the plugin submit that privacy-trimmed silhouette, cleaned route name, and a local random anonymous voter ID (no account or hardware identifier; disable anytime).
- **On-demand peak lookup & updates:** Online peak lookup (Tianditu when configured, Wikipedia, OSM Overpass) runs only when you click Smart Peak Lookup in Annual Recap. Update checks contact GitHub / GitCode to fetch release metadata and verify .qlplugin SHA256 checksums.
- **Local storage:** Preferences, custom peak names, and personal route fingerprints are stored in local application data and are not tied to the versioned WebView cache.

## Troubleshooting

- If the preview still looks like the selected file as XML text, confirm the plugin is installed and enabled.
- If an upgrade does not appear, exit QuickLook from the tray completely and start it again.
- If online tiles are blank, check network access or enable **Grid** (No-map mode).
- <kbd>Esc</kbd> and <kbd>Enter</kbd> are reserved by QuickLook and close the preview window (pressing <kbd>Esc</kbd> during active track playback exits playback first); use in-page close buttons to dismiss panels or selections.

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
npm run check
dotnet build src/QuickLook.Plugin.TrailViewer.csproj -c Release
npm test
```

Product versions follow Semantic Versioning. WebView cache identity is derived from viewer content and is
independent from the release number.

## Credits and license

This project is licensed under the **GNU General Public License v3.0 (GPL-3.0)** — see [LICENSE](LICENSE).

It is a fork of [McBenac/QuickLook.Plugin.GpxViewer](https://github.com/McBenac/QuickLook.Plugin.GpxViewer) (originally licensed under the MIT License). Verbatim upstream and third-party copyright and license notices are preserved in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Prior releases published under the MIT License remain licensed under MIT.
