// Deferred single-track route recognition and primary-file rename coordinator.
// Lazy-loads recap modules strictly after first paint:
// - Cloud sharing ON: contributes clean filenames and syncs community routes for unnamed tracks.
// - Cloud sharing OFF: zero module load for normal filenames; for unnamed tracks (pure date/device/hash/copy),
//   runs pure-offline personal fingerprint matching, rename guide, and one-time opt-in invite (0 network).

import {
  TRACK_FILE_EXT_RE,
  isUnnamedTrackFile,
} from './track-name-policy.js?v=84f55edf';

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
 *   delayMs?: number,
 *   loadModules?: () => Promise<{ analysisMod: any, geocodeMod: any, cloudMod: any, regionsMod: any }>,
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
  delayMs = 450,
  loadModules,
}) {
  /** @type {any} */
  let primaryRecapTrack = null;
  /** @type {{ gpx: any, summary: any, elevations: any, liveState: any } | null} */
  let lastScheduleCtx = null;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let timer = null;

  const importRecapModules = loadModules || (async () => {
    const [analysisMod, geocodeMod, cloudMod, regionsMod] = await Promise.all([
      import('./recap-analysis.js?v=84f55edf'),
      import('./recap-geocode.js?v=84f55edf'),
      import('./recap-cloud.js?v=84f55edf'),
      import('./recap-regions.js?v=84f55edf'),
    ]);
    return { analysisMod, geocodeMod, cloudMod, regionsMod };
  });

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
      const { regionsMod, geocodeMod, cloudMod } = await importRecapModules();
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

      const results = await hostBridge.renameTracks([{
        sourceId: 'primary',
        newBaseName,
        trackName: cleanRouteName,
      }]);
      const hit = results?.[0];
      if (!hit) return false;
      if (hit.status === 'renamed' && hit.newName) {
        const nextBase = hit.newName.replace(TRACK_FILE_EXT_RE, '');
        const nextTrackName = cleanRouteName || nextBase;
        const latestLive = getLiveState();
        if (latestLive) {
          latestLive.fileName = hit.newName;
          if (latestLive.gpx) latestLive.gpx.name = nextTrackName;
        }
        const editedGpx = getEditedGpx();
        if (editedGpx) editedGpx.name = nextTrackName;
        renderInfo.setFileName(hit.newName, { updateTitle: true });
        if (typeof document !== 'undefined') document.title = nextTrackName;
        if (primaryRecapTrack && cleanRouteName.length >= 2) {
          geocodeMod.saveCustomName(primaryRecapTrack.fingerprint, cleanRouteName, primaryRecapTrack);
          geocodeMod.flushPeakStore?.();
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
   * @param {{ immediate?: boolean }} [opts]
   */
  function schedule(ctx, opts = {}) {
    cancel();
    const { gpx, summary, elevations, liveState } = ctx;
    lastScheduleCtx = ctx;
    const expectedLiveState = liveState;
    const initialFileName = getLiveState()?.fileName || getFileName();
    const cloudOptIn = readCloudShareOptIn();
    // Keep normal single-track previews zero-cost when cloud sharing is off and the filename is already meaningful.
    if (!cloudOptIn && !isUnnamedTrackFile(initialFileName)) return;

    const run = async () => {
      try {
        const isStaleTrack = () => getLiveState() !== expectedLiveState
          || (getLiveState()?.fileName || getFileName()) !== initialFileName;
        if (isStaleTrack()) return;
        const { analysisMod, geocodeMod, cloudMod, regionsMod } = await importRecapModules();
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

        // If user opted in to anonymous sharing and the disk filename itself already has a clean route name, contribute once
        const cleanDiskNameAtExtract = regionsMod.sanitizeCloudRouteName(liveFileAtExtract);
        if (readCloudShareOptIn() && cleanDiskNameAtExtract) {
          void cloudMod.contributeRouteNameIfOptedIn(cleanDiskNameAtExtract, tr);
        }

        const applyAndShow = (allowGuide = false) => {
          if (isStaleTrack()) return false;
          const currentFile = getLiveState()?.fileName || getFileName();
          // Only skip rename prompts when the disk filename itself already contains a clean, valid route name.
          if (regionsMod.sanitizeCloudRouteName(currentFile)) {
            return false;
          }
          geocodeMod.applySavedTrackNames([tr]);
          const matchedName = isChinese() ? tr.smartNameZh : tr.smartNameEn;
          // Single-track auto-rename trusts full-track geometry fingerprint exact matches (cloud or personal)
          // and previously saved custom names for this exact track, never single-point coordinate guesses.
          const fp = /** @type {any} */ (tr.fingerprintMatch);
          const isExactFingerprint = fp?.tier === 'exact'
            && (fp.origin === 'cloud' || fp.origin === 'personal');
          const isCustomSaved = tr.nameSource === 'custom';
          if ((isExactFingerprint || isCustomSaved) && matchedName && regionsMod.needsStandardRename(currentFile, matchedName)) {
            const std = regionsMod.buildStandardTrackFileName(currentFile, matchedName, {
              dayKey: tr.dayKey,
              distanceMeters: tr.distanceMeters,
            });
            if (!std.baseName) return false;
            const hint = isCustomSaved
              ? t('route.matchCustom')
              : (fp.origin === 'cloud'
                ? t('route.matchCloud', { score: fp.score, votes: fp.votes || 3 })
                : t('route.matchPersonal', { score: fp.score }));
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
          if (allowGuide && hostBridge.hasHost) {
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
        const liveFileForMatch = getLiveState()?.fileName || getFileName();
        const needsCloudLookup = !regionsMod.sanitizeCloudRouteName(liveFileForMatch);
        const syncRes = (needsCloudLookup && readCloudShareOptIn())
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
    };

    const waitMs = opts.immediate ? 0 : delayMs;
    if (waitMs <= 0) {
      void run();
    } else {
      timer = setTimeout(() => {
        timer = null;
        void run();
      }, waitMs);
    }
  }

  /**
   * Re-evaluate the active track when the user toggles "Trail Share" in the toolbox.
   * @param {boolean} enabled
   */
  function onCloudShareToggled(enabled) {
    if (!enabled) {
      cancel();
      return;
    }
    if (lastScheduleCtx && lastScheduleCtx.liveState === getLiveState()) {
      schedule(lastScheduleCtx, { immediate: true });
    }
  }

  return {
    schedule,
    renamePrimary,
    onCloudShareToggled,
    cancel,
    getPrimaryRecapTrack: () => primaryRecapTrack,
  };
}
