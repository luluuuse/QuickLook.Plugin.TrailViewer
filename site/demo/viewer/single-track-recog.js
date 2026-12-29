// Deferred single-track route recognition and primary-file rename coordinator.
// Lazy-loads recap modules strictly after first paint:
// - Cloud sharing ON: contributes clean filenames and syncs community routes for unnamed tracks.
// - Cloud sharing OFF: zero module load for normal filenames; for unnamed tracks (pure date/device/hash/copy),
//   runs pure-offline personal fingerprint matching, rename guide, and one-time opt-in invite (0 network).

import {
  TRACK_FILE_EXT_RE,
  isUnnamedTrackFile,
} from './track-name-policy.js?v=aa8ce130';

const QUALITY_REJECT_REASONS = new Set([
  'invalid_track',
  'road_network',
  'non_hiking',
  'short_test',
  'too_short',
  'too_long',
  'distance_out_of_range',
  'no_timestamp',
  'duration_too_short',
  'implausible_speed',
  'excessive_vehicle_trim',
  'no_fingerprint',
  'invalid_fingerprint',
]);

/**
 * @typedef {{
 *   isPrivate?: boolean,
 *   eligible?: boolean | null,
 *   reason?: string,
 *   alreadyContributed?: boolean,
 *   onStatus?: (info: { status: string, routeName?: string, reason?: string }) => void,
 * }} CloudSharePolicy
 */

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
  /** @type {{ gpx: any, summary: any, elevations: any, liveState: any, cloudSharePolicy?: CloudSharePolicy | null } | null} */
  let lastScheduleCtx = null;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let timer = null;

  const importRecapModules = loadModules || (async () => {
    const [analysisMod, geocodeMod, cloudMod, regionsMod] = await Promise.all([
      import('./recap-analysis.js?v=aa8ce130'),
      import('./recap-geocode.js?v=aa8ce130'),
      import('./recap-cloud.js?v=aa8ce130'),
      import('./recap-regions.js?v=aa8ce130'),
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
          if (!lastScheduleCtx?.cloudSharePolicy?.isPrivate && !readCloudShareOptIn() && !cloudMod.hasPromptedCloudShare()) {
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
   * @param {{ gpx: any, summary: any, elevations: any, liveState: any, cloudSharePolicy?: CloudSharePolicy | null }} ctx
   * @param {{ immediate?: boolean }} [opts]
   */
  function schedule(ctx, opts = {}) {
    cancel();
    const { gpx, summary, elevations, liveState, cloudSharePolicy } = ctx;
    const policy = cloudSharePolicy && typeof cloudSharePolicy === 'object' ? cloudSharePolicy : null;
    const isPrivate = Boolean(policy?.isPrivate);
    const allowContribute = !isPrivate && policy?.eligible !== false;
    const emitStatus = (info) => {
      try {
        policy?.onStatus?.(info);
      } catch {
        // Ignore bridge status reporter failures
      }
    };
    const filteredStatusFor = (reason) => ({
      status: QUALITY_REJECT_REASONS.has(reason || '') ? 'filtered_quality' : 'filtered_name',
      reason: reason || 'filtered_by_extension',
    });

    lastScheduleCtx = ctx;
    const expectedLiveState = liveState;
    const initialFileName = getLiveState()?.fileName || getFileName();
    const cloudOptIn = readCloudShareOptIn();
    const unnamedInitial = isUnnamedTrackFile(initialFileName);

    // Keep normal single-track previews zero-cost when cloud sharing is off and the filename is already meaningful.
    if (!cloudOptIn) {
      emitStatus(isPrivate
        ? { status: 'blocked_private', reason: policy?.reason || 'private_track' }
        : { status: 'opt_out' });
      if (!unnamedInitial) return;
    } else if (isPrivate) {
      // Hard-block private tracks from any cloud network activity.
      emitStatus({ status: 'blocked_private', reason: policy?.reason || 'private_track' });
      if (!unnamedInitial || !hostBridge.hasHost) return;
    } else if (!allowContribute) {
      emitStatus(filteredStatusFor(policy?.reason || 'filtered_by_extension'));
      if (!unnamedInitial) return;
    }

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
        if (!tr) {
          if (!isStaleTrack() && readCloudShareOptIn() && !isPrivate && allowContribute) {
            emitStatus({ status: 'filtered_quality', reason: 'invalid_track' });
          }
          return;
        }
        if (isStaleTrack()) return;
        primaryRecapTrack = tr;

        // If user opted in to anonymous sharing and the disk filename itself already has a clean route name, contribute once
        const cleanDiskNameAtExtract = regionsMod.sanitizeCloudRouteName(liveFileAtExtract);
        if (readCloudShareOptIn()) {
          if (isPrivate) {
            emitStatus({ status: 'blocked_private', reason: policy?.reason || 'private_track' });
          } else if (!allowContribute) {
            emitStatus(filteredStatusFor(policy?.reason || 'filtered_by_extension'));
          } else if (!cleanDiskNameAtExtract) {
            emitStatus({ status: 'filtered_name', reason: 'invalid_name' });
          } else if (policy?.alreadyContributed) {
            emitStatus({ status: 'already_sent', routeName: cleanDiskNameAtExtract });
          } else {
            void Promise.resolve(
              cloudMod.contributeRouteNameIfOptedIn(cleanDiskNameAtExtract, tr, { forceOptIn: true }),
            ).then((res) => {
              if (isStaleTrack() || !res) return;
              if (res.sent) {
                emitStatus({ status: 'contributed', routeName: cleanDiskNameAtExtract });
              } else if (res.reason === 'already_sent') {
                emitStatus({ status: 'already_sent', routeName: cleanDiskNameAtExtract });
              } else if (res.reason === 'invalid_name') {
                emitStatus({ status: 'filtered_name', reason: 'invalid_name' });
              } else if (res.reason && QUALITY_REJECT_REASONS.has(res.reason)) {
                emitStatus({ status: 'filtered_quality', reason: res.reason });
              } else if (res.reason === 'opt_out') {
                emitStatus({ status: 'opt_out' });
              } else if (res.reason === 'network_error') {
                emitStatus({ status: 'network_error', reason: 'network_error' });
              } else if (typeof res.status === 'number' && (res.status === 429 || res.status >= 500)) {
                emitStatus({ status: 'network_error', reason: `http_${res.status}` });
              } else {
                const skipReason = res.reason
                  ? String(res.reason)
                  : (typeof res.status === 'number' ? `http_${res.status}` : '');
                emitStatus({ status: 'skipped', reason: skipReason });
              }
            }).catch(() => {
              if (!isStaleTrack()) emitStatus({ status: 'network_error', reason: 'network_error' });
            });
          }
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
        const needsCloudLookup = !isPrivate && !regionsMod.sanitizeCloudRouteName(liveFileForMatch);
        const syncRes = (needsCloudLookup && readCloudShareOptIn())
          ? await cloudMod.syncCloudShardsForTracks([tr], { forceOptIn: true })
          : { updatedProvinces: 0, totalRoutes: 0 };
        if (isStaleTrack()) return;
        if (syncRes.updatedProvinces > 0) {
          applyAndShow(true);
        } else if (!shownLocally) {
          applyAndShow(true);
        }
      } catch {
        // Silent background degradation
        if (readCloudShareOptIn() && !isPrivate && allowContribute) {
          emitStatus({ status: 'network_error', reason: 'module_error' });
        }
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
      try {
        lastScheduleCtx?.cloudSharePolicy?.onStatus?.({ status: 'opt_out' });
      } catch {
        // Ignore bridge status reporter failures
      }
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
