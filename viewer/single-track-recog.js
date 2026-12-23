// Deferred single-track route recognition and primary-file rename coordinator.
// Lazy-loads recap modules strictly after first paint and only when cloud sharing is opted in.

/**
 * @param {{
 *   hostBridge: any,
 *   t: (key: string, values?: any) => string,
 *   isChinese: () => boolean,
 *   showToast: (msg: string, ms?: number, kind?: string, opts?: any) => void,
 *   getFileName: () => string,
 *   getLiveState: () => any,
 *   getEditedGpx: () => any,
 *   renderInfo: any,
 *   readCloudShareOptIn: () => boolean,
 *   writeCloudShareOptIn: (enabled: boolean) => void,
 * }} deps
 */
export function createSingleTrackRecog({
  hostBridge,
  t,
  isChinese,
  showToast,
  getFileName,
  getLiveState,
  getEditedGpx,
  renderInfo,
  readCloudShareOptIn,
  writeCloudShareOptIn,
}) {
  /** @type {any} */
  let primaryRecapTrack = null;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let timer = null;

  function cancel() {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  /**
   * @param {string} rawInput
   * @param {string} [mode]
   */
  async function renamePrimary(rawInput, mode = 'match') {
    if (!hostBridge.hasHost) return false;
    try {
      const liveState = getLiveState();
      const currentFile = liveState?.fileName || getFileName();
      let newBaseName = rawInput;
      let cleanRouteName = rawInput;
      const [regionsMod, geocodeMod, cloudMod] = await Promise.all([
        import('./recap-regions.js'),
        import('./recap-geocode.js'),
        import('./recap-cloud.js'),
      ]);
      if (mode === 'guide') {
        const std = regionsMod.buildStandardTrackFileName(currentFile, rawInput, {
          dayKey: primaryRecapTrack?.dayKey || null,
          distanceMeters: primaryRecapTrack?.distanceMeters || liveState?.summary?.distanceMeters || null,
        });
        if (!std.baseName) return false;
        newBaseName = std.baseName;
        cleanRouteName = rawInput.trim();
      } else {
        cleanRouteName = regionsMod.cleanTrackTitle(rawInput) || rawInput;
      }

      const results = await hostBridge.renameTracks([{ sourceId: 'primary', newBaseName }]);
      const hit = results?.[0];
      if (!hit) return false;
      if (hit.status === 'renamed' && hit.newName) {
        const nextBase = hit.newName.replace(/\.(gpx|kml|kmz|fit|tcx|geojson)$/i, '');
        const latestLive = getLiveState();
        if (latestLive) {
          latestLive.fileName = hit.newName;
          if (latestLive.gpx) latestLive.gpx.name = nextBase;
        }
        const editedGpx = getEditedGpx();
        if (editedGpx) editedGpx.name = nextBase;
        renderInfo.setFileName(hit.newName, { updateTitle: true });
        document.title = nextBase;
        if (primaryRecapTrack && cleanRouteName.length >= 2) {
          geocodeMod.saveCustomName(primaryRecapTrack.fingerprint, cleanRouteName, primaryRecapTrack);
          if (!readCloudShareOptIn() && !cloudMod.hasPromptedCloudShare()) {
            renderInfo.showShareInvite({
              onEnable: () => {
                cloudMod.markCloudSharePrompted();
                writeCloudShareOptIn(true);
                void cloudMod.contributeRouteNameIfOptedIn(cleanRouteName, primaryRecapTrack, { forceOptIn: true });
                showToast(t('recap.cloudShareOnToast'), 3200);
              },
              onDismiss: () => {
                cloudMod.markCloudSharePrompted();
              },
            });
          }
        }
        showToast(t('route.renameSuccess', { name: hit.newName }), 3200);
        return true;
      }
      if (hit.status === 'exists') {
        showToast(t('route.renameExists', { name: hit.newName || newBaseName }), 3400);
        return false;
      }
      if (hit.status === 'unchanged') return true;
      showToast(t('route.renameError'), 3200);
      return false;
    } catch {
      showToast(t('route.renameError'), 3200);
      return false;
    }
  }

  /**
   * @param {{ gpx: any, summary: any, elevations: any, liveState: any }} ctx
   */
  function schedule({ gpx, summary, elevations, liveState }) {
    cancel();
    const expectedLiveState = liveState;
    const initialFileName = getLiveState()?.fileName || getFileName();
    // Skip eager recap module loading on single-track preview unless cloud route sharing is explicitly enabled.
    if (!readCloudShareOptIn()) return;

    timer = setTimeout(() => {
      timer = null;
      void (async () => {
        try {
          const isStaleTrack = () => getLiveState() !== expectedLiveState
            || (getLiveState()?.fileName || getFileName()) !== initialFileName;
          if (isStaleTrack()) return;
          const [analysisMod, geocodeMod, cloudMod, regionsMod] = await Promise.all([
            import('./recap-analysis.js'),
            import('./recap-geocode.js'),
            import('./recap-cloud.js'),
            import('./recap-regions.js'),
          ]);
          await geocodeMod.loadHostPeakStore();
          if (isStaleTrack()) return;
          const liveFileAtExtract = getLiveState()?.fileName || getFileName();
          const tr = analysisMod.extractRecapTrack({
            id: 'primary',
            name: liveFileAtExtract || gpx.name,
            rawFileName: liveFileAtExtract,
            parsed: gpx,
            summary,
            ascent: elevations?.ascent ?? null,
            isPrimary: true,
          }, 0);
          if (!tr || isStaleTrack()) return;
          primaryRecapTrack = tr;

          // If user opted in to anonymous sharing and this file already has a clean route name, contribute once
          if (readCloudShareOptIn() && tr.baseNameSource === 'title' && tr.smartNameZh) {
            void cloudMod.contributeRouteNameIfOptedIn(tr.smartNameZh, tr);
          }

          const applyAndShow = (allowGuide = false) => {
            if (isStaleTrack()) return false;
            const currentFile = getLiveState()?.fileName || getFileName();
            // If the filename already contains a clean, valid route name (e.g. 明堂山环线), never nag to rename it.
            if (tr.baseNameSource === 'title' || Boolean(regionsMod.sanitizeCloudRouteName(currentFile))) {
              return false;
            }
            geocodeMod.applySavedTrackNames([tr]);
            const matchedName = isChinese() ? tr.smartNameZh : tr.smartNameEn;
            // Single-track auto-rename only trusts full-track geometry fingerprint exact matches (cloud or personal),
            // never single-point coordinate guesses or stale nearby POI caches.
            const fp = /** @type {any} */ (tr.fingerprintMatch);
            const isExactFingerprint = fp?.tier === 'exact'
              && (fp.origin === 'cloud' || fp.origin === 'personal');
            if (isExactFingerprint && matchedName && regionsMod.needsStandardRename(currentFile, matchedName)) {
              const std = regionsMod.buildStandardTrackFileName(currentFile, matchedName, {
                dayKey: tr.dayKey,
                distanceMeters: tr.distanceMeters,
              });
              if (!std.baseName) return false;
              const hint = fp.origin === 'cloud'
                ? t('route.matchCloud', { score: fp.score, votes: fp.votes || 3 })
                : t('route.matchPersonal', { score: fp.score });
              renderInfo.setRouteSuggestion({
                mode: 'match',
                name: matchedName,
                hint,
                suggestedBaseName: std.baseName,
                suggestedFileName: std.fileName,
                ext: std.ext,
                canRename: hostBridge.hasHost,
              });
              return true;
            }
            if (allowGuide && hostBridge.hasHost && tr.nameSource === 'fallback') {
              renderInfo.setRouteSuggestion({
                mode: 'guide',
                name: t('route.nameThisTrack'),
                hint: t('route.nameGuideHint'),
                suggestedBaseName: '',
                suggestedFileName: '',
                ext: '',
                canRename: true,
              });
              return true;
            }
            return false;
          };

          const shownLocally = applyAndShow(false);
          const syncRes = readCloudShareOptIn()
            ? await cloudMod.syncCloudShardsForTracks([tr])
            : { updatedProvinces: 0, totalRoutes: 0 };
          if (isStaleTrack()) return;
          if (syncRes.updatedProvinces > 0) {
            applyAndShow(true);
          } else if (!shownLocally) {
            applyAndShow(true);
          }
        } catch {
          // Silent background degradation
        }
      })();
    }, 450);
  }

  return {
    schedule,
    renamePrimary,
    cancel,
    getPrimaryRecapTrack: () => primaryRecapTrack,
  };
}
