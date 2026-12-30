import { t, units } from './i18n.js';
import {
  formatDistance,
  formatDuration,
  formatElevation,
  formatRange,
  formatSpeed,
} from './format.js';
import { setIcon } from './icons.js';
import { readStored, writeStored } from './storage.js';
import { matchActivityType } from './activity-presets.js';
import { resolveSummaryHeading } from './track-name-policy.js';

function formatActivityType(value) {
  if (!value) return '';
  const matched = matchActivityType(value);
  return matched ? t(`activity.${matched}`) : String(value).trim();
}

const DETAILS_KEY = 'infoDetails';

function savedDetailsMode() {
  return readStored(DETAILS_KEY) === 'full' ? 'full' : 'compact';
}

/** Plain text for the share action. Missing values are omitted instead of turning into misleading placeholders. */
export function trackSummaryText(gpx, summary, elevations, fileName) {
  const lines = [gpx.name || fileName];
  if (gpx.activityType) {
    lines.push(`${t('info.activityType')}: ${formatActivityType(gpx.activityType)}`);
  }
  if (summary.segments > 0 || summary.routes > 0) {
    lines.push(`${t(!summary.network && summary.segments > 0 ? 'info.distance' : 'info.routeLength')}: `
      + formatDistance(summary.distanceMeters));
  }
  if (summary.network) {
    const contents = [];
    if (summary.routes > 0) contents.push(units(summary.routes, 'route'));
    if (summary.segments > 0) contents.push(units(summary.segments, 'segment'));
    if (summary.waypoints > 0) contents.push(units(summary.waypoints, 'waypoint'));
    if (contents.length > 0) lines.push(`${t('info.contents')}: ${contents.join(t('list.separator'))}`);
    return lines.join('\n');
  }

  const range = formatRange(summary.start, summary.end);
  if (range) lines.push(`${t('info.date')}: ${range}`);
  if (summary.durationSeconds !== null) {
    lines.push(`${t('info.totalTime')}: ${formatDuration(summary.durationSeconds)}`);
  }
  if (summary.movingDurationSeconds !== null
    && summary.movingDurationSeconds !== summary.durationSeconds) {
    lines.push(`${t('info.movingTime')}: ${formatDuration(summary.movingDurationSeconds)}`);
  }
  const speedSeconds = summary.movingDurationSeconds || summary.durationSeconds;
  const speedDistance = summary.movingDurationSeconds && summary.movingDistanceMeters > 0
    ? summary.movingDistanceMeters
    : summary.distanceMeters;
  if (speedSeconds > 0 && speedDistance > 0) {
    lines.push(`${t(summary.movingDurationSeconds ? 'info.movingSpeed' : 'info.speed')}: `
      + formatSpeed(speedDistance / speedSeconds));
  }
  if (elevations && summary.elevation) {
    lines.push(`${t('info.ascent')}: ${formatElevation(elevations.ascent)}`);
    lines.push(`${t('info.descent')}: ${formatElevation(elevations.descent)}`);
    lines.push(`${t('summary.peak')}: ${formatElevation(elevations.max)}`);
  }
  if (summary.points > 0) lines.push(`${t('info.points')}: ${summary.points.toLocaleString()}`);
  if (gpx.description) lines.push(`${t('info.description')}: ${gpx.description}`);
  return lines.join('\n');
}

/**
 * @param {{
 *   el: any, fileName: string, photosOf: any, onCopySummary: any, onLayoutChange: any,
 *   onRepairIntent?: ((intent: string) => void) | null,
 *   onRenamePrimary?: ((name: string, mode: string) => Promise<boolean> | boolean) | null,
 * }} opts
 */
export function createSummaryView({
  el, fileName: initialFileName, photosOf, onCopySummary, onLayoutChange, onRepairIntent = null, onRenamePrimary = null,
}) {
  let fileName = initialFileName;
  let detailsMode = savedDetailsMode();
  let descriptionExpanded = false;
  let narrowExpanded = false;
  let desktopCollapsed = false;
  let activeSyncPill = null;
  let activeSyncDescLimit = null;
  /** @type {{ mode?: 'match' | 'guide', name: string, hint: string, suggestedBaseName: string, suggestedFileName: string, ext: string, canRename: boolean } | null} */
  let routeSuggestion = null;
  /** @type {{ onEnable: () => void, onDismiss: () => void } | null} */
  let shareInvite = null;
  let renamePopOpen = false;
  let lastRenderArgs = null;
  const isNarrow = () => window.innerWidth <= 720 || window.innerHeight <= 520;

  if (typeof window !== 'undefined') {
    window.addEventListener('resize', () => {
      if (!activeSyncPill) return;
      const wasCompact = document.body.classList.contains('info-compact');
      activeSyncPill();
      activeSyncDescLimit?.();
      if (document.body.classList.contains('info-compact') !== wasCompact) {
        onLayoutChange?.();
      }
    });
  }

  function renderInfo(gpx, summary, elevations, estimateSeconds) {
    lastRenderArgs = [gpx, summary, elevations, estimateSeconds];
    const rawBox = document.getElementById('info');
    if (!rawBox) return;
    const box = rawBox;
    box.replaceChildren();
    box.dataset.details = detailsMode;
    box.classList.toggle('narrow-expanded', narrowExpanded);
    box.classList.toggle('desktop-collapsed', desktopCollapsed);

    const formatCompactDuration = (seconds) => {
      const totalMin = Math.max(1, Math.round(seconds / 60));
      const days = Math.floor(totalMin / 1440);
      const hours = Math.floor((totalMin % 1440) / 60);
      const mins = totalMin % 60;
      if (days > 0) return hours > 0 ? `${days}d${hours}h` : `${days}d`;
      if (hours > 0) return mins > 0 ? `${hours}h${mins}m` : `${hours}h`;
      return `${mins}m`;
    };
    const mobileCompactPill = document.body.classList.contains('mobile-hud');
    const pillParts = [];
    if (summary.distanceMeters > 0) pillParts.push(formatDistance(summary.distanceMeters));
    if (elevations && summary.elevation) pillParts.push(`+${formatElevation(elevations.ascent)}`);
    if (summary.durationSeconds !== null) {
      pillParts.push(mobileCompactPill ? formatCompactDuration(summary.durationSeconds) : formatDuration(summary.durationSeconds));
    }
    const pillButton = el('button', 'info-narrow-pill');
    pillButton.type = 'button';
    const syncPill = () => {
      const expanded = isNarrow() ? narrowExpanded : !desktopCollapsed;
      pillButton.setAttribute('aria-expanded', String(expanded));
      pillButton.title = t(expanded ? 'info.narrowCollapse' : 'info.narrowExpand');
      pillButton.setAttribute('aria-label', pillButton.title);
      pillButton.querySelector('.info-narrow-caret').textContent = expanded ? '\u25b4' : '\u25be';
      document.body.classList.toggle('info-compact', !expanded);
    };
    activeSyncPill = syncPill;
    pillButton.append(
      el('span', 'info-narrow-text', pillParts.length > 0 ? pillParts.join(' · ') : (gpx.name || fileName)),
      el('span', 'info-narrow-caret', '\u25be'),
    );
    syncPill();
    pillButton.addEventListener('click', () => {
      if (isNarrow()) {
        narrowExpanded = !narrowExpanded;
        box.classList.toggle('narrow-expanded', narrowExpanded);
      } else {
        desktopCollapsed = false;
        box.classList.remove('desktop-collapsed');
      }
      syncPill();
      onLayoutChange?.();
    });
    if (!box.dataset.outsideCollapseBound) {
      box.dataset.outsideCollapseBound = '1';
      document.addEventListener('pointerdown', (event) => {
        if (!document.body?.classList.contains('mobile-hud') || !box.classList.contains('narrow-expanded')) return;
        const target = event.target;
        if (target instanceof Node && box.contains(target)) return;
        narrowExpanded = false;
        box.classList.remove('narrow-expanded');
        activeSyncPill?.();
        onLayoutChange?.();
      });
    }
    box.append(pillButton);

    const displayTitle = resolveSummaryHeading(gpx.name, fileName);
    const headingRow = el('div', 'info-heading');
    const heading = el('h1', null, displayTitle);
    const titleLines = [displayTitle];
    if (gpx.name && gpx.name !== displayTitle) titleLines.push(gpx.name);
    if (fileName && fileName !== displayTitle) titleLines.push(t('info.fileHint', { name: fileName }));
    titleLines.push(t('info.narrowCollapse'));
    heading.title = titleLines.join('\n');
    heading.addEventListener('click', () => {
      if (isNarrow()) {
        narrowExpanded = false;
        box.classList.remove('narrow-expanded');
      } else {
        desktopCollapsed = true;
        box.classList.add('desktop-collapsed');
      }
      syncPill();
      onLayoutChange?.();
    });
    const detailsButton = el('button', 'info-details-toggle');
    detailsButton.type = 'button';
    setIcon(detailsButton, 'chevron-down');
    detailsButton.setAttribute('aria-expanded', String(detailsMode === 'full'));
    detailsButton.title = t(detailsMode === 'full' ? 'info.lessTitle' : 'info.moreTitle');
    detailsButton.setAttribute('aria-label', detailsButton.title);
    detailsButton.addEventListener('click', () => {
      detailsMode = detailsMode === 'full' ? 'compact' : 'full';
      writeStored(DETAILS_KEY, detailsMode);
      renderInfo(gpx, summary, elevations, estimateSeconds);
      onLayoutChange?.();
      requestAnimationFrame(() => {
        const nextButton = document.querySelector('.info-details-toggle');
        if (nextButton instanceof HTMLElement) nextButton.focus({ preventScroll: true });
      });
    });
    const copyButton = el('button', 'info-copy');
    copyButton.type = 'button';
    setIcon(copyButton, 'copy');
    copyButton.title = t('summary.copy');
    copyButton.setAttribute('aria-label', t('summary.copy'));
    copyButton.addEventListener('click', async () => {
      if (!onCopySummary || copyButton.disabled) return;
      copyButton.disabled = true;
      try {
        await onCopySummary(trackSummaryText(gpx, summary, elevations, fileName));
      } catch {
        // The application reports failures through the shared toast.
      } finally {
        if (copyButton.isConnected) copyButton.disabled = false;
      }
    });
    headingRow.append(heading, copyButton, detailsButton);
    box.append(headingRow);

    if (routeSuggestion && routeSuggestion.name) {
      const isGuide = routeSuggestion.mode === 'guide';
      const suggestWrap = el('div', 'info-route-suggest');
      const pill = el('button', 'info-route-pill');
      pill.type = 'button';
      const iconSpan = el('span', null, '✦');
      const nameSpan = el('span', 'info-route-pill-name', routeSuggestion.name);
      pill.append(iconSpan, nameSpan);
      if (routeSuggestion.canRename) {
        if (!isGuide) {
          pill.append(el('span', 'info-route-pill-cta', `· ${t('route.renameCta')}`));
          pill.title = `${routeSuggestion.hint}\n→ ${routeSuggestion.suggestedFileName}`;
        } else {
          pill.title = routeSuggestion.hint;
        }
      } else {
        pill.title = routeSuggestion.hint;
        pill.disabled = true;
      }

      pill.addEventListener('click', () => {
        if (!routeSuggestion?.canRename) return;
        renamePopOpen = !renamePopOpen;
        renderInfo(gpx, summary, elevations, estimateSeconds);
        onLayoutChange?.();
        if (renamePopOpen) {
          requestAnimationFrame(() => {
            const inp = box.querySelector('.info-rename-input');
            if (inp instanceof HTMLInputElement) {
              inp.focus();
              inp.select();
            }
          });
        }
      });
      suggestWrap.append(pill);

      if (renamePopOpen && routeSuggestion.canRename) {
        const pop = el('div', 'info-rename-pop');
        const inputRow = el('div', 'info-rename-row');
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'info-rename-input';
        input.value = isGuide ? '' : routeSuggestion.suggestedBaseName;
        if (isGuide) input.placeholder = t('route.namePlaceholder');
        inputRow.append(input);
        if (!isGuide) {
          inputRow.append(el('span', 'info-rename-ext', routeSuggestion.ext));
        }

        const hintEl = el('div', 'info-rename-hint', routeSuggestion.hint);
        hintEl.title = routeSuggestion.hint;
        const actions = el('div', 'info-rename-actions');
        const cancelBtn = el('button', 'info-rename-btn', t('route.renameCancel'));
        cancelBtn.type = 'button';
        const confirmBtn = el('button', 'info-rename-btn is-primary', t('route.renameConfirm'));
        confirmBtn.type = 'button';

        const doConfirm = async () => {
          const val = input.value.trim();
          if (!val || !onRenamePrimary || confirmBtn.disabled) return;
          confirmBtn.disabled = true;
          cancelBtn.disabled = true;
          try {
            const ok = await onRenamePrimary(val, isGuide ? 'guide' : 'match');
            if (ok) {
              renamePopOpen = false;
              routeSuggestion = null;
              renderInfo(gpx, summary, elevations, estimateSeconds);
              onLayoutChange?.();
            }
          } finally {
            if (confirmBtn.isConnected) confirmBtn.disabled = false;
            if (cancelBtn.isConnected) cancelBtn.disabled = false;
          }
        };

        cancelBtn.addEventListener('click', () => {
          renamePopOpen = false;
          renderInfo(gpx, summary, elevations, estimateSeconds);
          onLayoutChange?.();
        });
        confirmBtn.addEventListener('click', () => { void doConfirm(); });
        input.addEventListener('keydown', (ev) => {
          if (ev.isComposing || ev.keyCode === 229) return;
          if (ev.key === 'Enter') {
            ev.preventDefault();
            ev.stopPropagation();
            void doConfirm();
          } else if (ev.key === 'Escape') {
            ev.preventDefault();
            ev.stopPropagation();
            renamePopOpen = false;
            renderInfo(gpx, summary, elevations, estimateSeconds);
            onLayoutChange?.();
          }
        });

        actions.append(cancelBtn, confirmBtn);
        const foot = el('div', 'info-rename-foot');
        foot.append(hintEl, actions);
        pop.append(inputRow, foot);
        suggestWrap.append(pop);
      }

      box.append(suggestWrap);
    } else if (shareInvite) {
      const inviteWrap = el('div', 'info-route-suggest');
      const card = el('div', 'info-share-invite');
      const trimDist = formatDistance(250);
      card.title = t('recap.cloudShareTitle', { trim: trimDist });
      const titleRow = el('div', 'info-share-invite-title');
      titleRow.append(el('span', 'info-share-invite-star', '✦'), el('span', 'info-share-invite-text', t('route.shareInviteText')));
      const foot = el('div', 'info-rename-foot');
      const privacyEl = el('span', 'info-share-invite-privacy', t('route.shareInvitePrivacy', { trim: trimDist }));
      const actions = el('div', 'info-rename-actions');
      const dismissBtn = el('button', 'info-rename-btn', t('route.shareInviteDismiss'));
      dismissBtn.type = 'button';
      const enableBtn = el('button', 'info-rename-btn is-primary', t('route.shareInviteEnable'));
      enableBtn.type = 'button';
      dismissBtn.addEventListener('click', () => {
        const cb = shareInvite?.onDismiss;
        shareInvite = null;
        cb?.();
        renderInfo(gpx, summary, elevations, estimateSeconds);
        onLayoutChange?.();
      });
      enableBtn.addEventListener('click', () => {
        const cb = shareInvite?.onEnable;
        shareInvite = null;
        cb?.();
        renderInfo(gpx, summary, elevations, estimateSeconds);
        onLayoutChange?.();
      });
      actions.append(dismissBtn, enableBtn);
      foot.append(privacyEl, actions);
      card.append(titleRow, foot);
      inviteWrap.append(card);
      box.append(inviteWrap);
    }

    const stats = el('div', 'stats');
    // primary is the typographic tier; accent is the blue rule that marks the two numbers the card answers
    // first. They are separate because a row can be important without being the first thing read.
    const statRow = (pairs) => {
      if (pairs.length === 0) return;
      const line = el('dl', 'row');
      for (const [label, value, title, primary = false, accent = false] of pairs) {
        const pair = el('div', 'pair');
        pair.classList.toggle('primary', primary);
        pair.classList.toggle('accent', accent);
        pair.append(el('dt', null, label), el('dd', null, value));
        if (title) pair.title = title;
        line.append(pair);
      }
      stats.append(line);
    };

    let speedPair = null;
    let ascentPair = null;
    let descentPair = null;
    const speedSeconds = summary.movingDurationSeconds || summary.durationSeconds;
    const speedDistance = summary.movingDurationSeconds && summary.movingDistanceMeters > 0
      ? summary.movingDistanceMeters
      : summary.distanceMeters;
    if (speedSeconds > 0 && speedDistance > 0) {
      speedPair = [
        t(summary.movingDurationSeconds ? 'info.movingSpeed' : 'info.speed'),
        formatSpeed(speedDistance / speedSeconds),
        t(summary.movingTimeSource === 'metadata' ? 'info.movingTimeMetadata' : 'info.movingTimeEstimated'),
      ];
    }
    if (summary.points > 0) {
      const ascentHints = [];
      if (elevations && elevations.rawAscent !== elevations.ascent) {
        ascentHints.push(t('info.ascentHint', {
          filtered: formatElevation(elevations.ascent),
          raw: formatElevation(elevations.rawAscent),
        }));
      }
      if (elevations && ((elevations.breakAscent || 0) > 0 || (elevations.spikeCount || 0) > 0)) {
        ascentHints.push(t('info.ascentBreakHint', {
          breaks: elevations.breakAscentCount || 0,
          removed: formatElevation(elevations.breakAscent || 0),
          spikes: elevations.spikeCount || 0,
        }));
      }
      const ascentTitle = ascentHints.length ? ascentHints.join(' · ') : null;
      const descentTitle = elevations && ((elevations.breakDescent || 0) > 0 || (elevations.spikeCount || 0) > 0)
        ? t('info.ascentBreakHint', {
          breaks: elevations.breakDescentCount || 0,
          removed: formatElevation(elevations.breakDescent || 0),
          spikes: elevations.spikeCount || 0,
        })
        : null;
      ascentPair = [t('info.ascent'), formatElevation(elevations?.ascent), ascentTitle, true];
      descentPair = [t('info.descent'), formatElevation(elevations?.descent), descentTitle];
    }

    let distancePair = null;
    if (summary.segments > 0 || summary.routes > 0) {
      distancePair = [
        summary.segments > 0 ? t('info.distance') : t('info.routeLength'),
        formatDistance(summary.distanceMeters),
        null,
        true,
        // The two numbers the card answers first: how far, and how long it took.
        true,
      ];
    }
    // Row one is the shape of the route: how far, how much up, how much down.
    statRow([distancePair, ascentPair, descentPair].filter(Boolean));

    let timePair = null;
    if (summary.durationSeconds !== null) {
      const moving = summary.movingDurationSeconds !== null
        ? formatDuration(summary.movingDurationSeconds)
        : formatDuration(summary.durationSeconds);
      const title = estimateSeconds !== null && estimateSeconds !== undefined
        ? t('info.totalTimeHint', { moving, estimate: formatDuration(estimateSeconds) })
        : t('info.totalTimeHint', { moving, estimate: '\u2014' });
      timePair = [t('info.totalTime'), formatDuration(summary.durationSeconds), title, false, true];
    }
    // Row two is how it went: how long, how fast, over how many points.
    const pointsPair = summary.points > 0
      ? [t('info.points'), summary.points.toLocaleString()]
      : null;
    statRow([timePair, speedPair, pointsPair].filter(Boolean));
    if (stats.childElementCount > 0) box.append(stats);

    if (typeof onRepairIntent === 'function' && !summary.network && summary.points >= 2) {
      const intentActions = [];
      if (summary.anomalies > 0) {
        intentActions.push({
          kind: 'anomalies',
          label: t('intent.fixAnomalies'),
          title: t('intent.fixAnomaliesTitle'),
        });
      }
      if (!summary.elevation) {
        intentActions.push({
          kind: 'elevation',
          label: t('intent.fillElevation'),
          title: t('intent.fillElevationTitle'),
        });
      }
      if (summary.durationSeconds === null) {
        intentActions.push({
          kind: 'timeline',
          label: t('intent.addTimeline'),
          title: t('intent.addTimelineTitle'),
        });
      }
      if (intentActions.length > 0) {
        const intentBar = el('div', 'info-intent-bar');
        for (const action of intentActions) {
          const btn = el('button', 'info-intent-chip', action.label);
          btn.type = 'button';
          btn.dataset.intentRepair = action.kind;
          btn.title = action.title;
          btn.setAttribute('aria-label', action.title);
          btn.addEventListener('click', () => onRepairIntent(action.kind));
          intentBar.append(btn);
        }
        box.append(intentBar);
      }
    }

    if (detailsMode !== 'full') {
      activeSyncDescLimit = null;
      box.hidden = false;
      return;
    }

    const rows = [];
    if (gpx.activityType) {
      rows.push([t('info.activityType'), formatActivityType(gpx.activityType)]);
    }
    const range = formatRange(summary.start, summary.end);
    if (range) rows.push([t('info.date'), range]);
    const anomalyParts = el('span', 'anomaly-values');
    const anomalyTitles = [];
    if (summary.gaps > 0) {
      const rawEvents = summary.gapEvents || summary.gaps;
      anomalyParts.append(el('span', null, `${t('info.breaks')} ${t('info.breaksValue', {
        count: summary.gaps,
        distance: formatDistance(summary.gapDistanceMeters),
      })}`));
      if (rawEvents > summary.gaps) anomalyTitles.push(t('info.breaksRaw', { count: rawEvents }));
    }
    if (summary.anomalies > 0) {
      const rawEvents = summary.anomalyEvents || summary.anomalies;
      anomalyParts.append(el('span', null, `${t('info.anomalies')} ${t('info.anomaliesValue', {
        count: summary.anomalies,
        distance: formatDistance(summary.anomalyDistanceMeters),
      })}`));
      if (rawEvents > summary.anomalies) anomalyTitles.push(t('info.anomaliesRaw', { count: rawEvents }));
    }
    if (anomalyParts.childElementCount > 0) {
      rows.push([
        t('info.trackAnomalies'),
        anomalyParts,
        anomalyTitles.length > 0 ? anomalyTitles.join('\n') : null,
      ]);
    }

    const parts = [];
    if (summary.tracks > 0) {
      const segments = summary.segments > summary.tracks
        ? t('list.segments', { count: units(summary.segments, 'segment') })
        : '';
      parts.push(units(summary.tracks, 'track') + segments);
    }
    if (summary.routes > 0) parts.push(units(summary.routes, 'route'));
    if (summary.areas > 0) parts.push(units(summary.areas, 'area'));
    if (summary.waypoints > 0) parts.push(units(summary.waypoints, 'waypoint'));
    if (parts.length > 0) rows.push([t('info.contents'), parts.join(t('list.separator'))]);

    const photoPins = (gpx.waypoints || []).filter((waypoint) => photosOf(waypoint).length > 0);
    if (photoPins.length > 0) {
      const photos = photoPins.reduce((count, waypoint) => count + photosOf(waypoint).length, 0);
      rows.push([t('info.photos'), t('info.photosValue', {
        photos: units(photos, 'photo'),
        pins: units(photoPins.length, 'pin'),
      })]);
    }
    let descEl = null;
    let descToggle = null;
    if (gpx.description) {
      const descWrap = el('div', 'info-description-wrap');
      descEl = el('div', `info-description${descriptionExpanded ? ' is-expanded' : ''}`, gpx.description);
      descEl.addEventListener('scroll', () => syncDescFade(), { passive: true });
      descToggle = el('button', 'info-description-toggle',
        t(descriptionExpanded ? 'info.descriptionCollapse' : 'info.descriptionExpand'));
      descToggle.type = 'button';
      descToggle.setAttribute('aria-expanded', String(descriptionExpanded));
      descToggle.hidden = !descriptionExpanded;
      descToggle.addEventListener('click', () => {
        descriptionExpanded = !descriptionExpanded;
        descEl.classList.toggle('is-expanded', descriptionExpanded);
        descToggle.textContent = t(descriptionExpanded ? 'info.descriptionCollapse' : 'info.descriptionExpand');
        descToggle.setAttribute('aria-expanded', String(descriptionExpanded));
        syncDescLimit();
        onLayoutChange?.();
      });
      descWrap.append(descEl, descToggle);
      rows.push([t('info.description'), descWrap]);
    }

    function syncDescFade() {
      if (!descEl || !descEl.isConnected) return;
      if (!descriptionExpanded) {
        delete descEl.dataset.fadeTop;
        delete descEl.dataset.fadeBottom;
        return;
      }
      const maxY = Math.max(0, descEl.scrollHeight - descEl.clientHeight);
      descEl.dataset.fadeTop = descEl.scrollTop > 2 ? '1' : '0';
      descEl.dataset.fadeBottom = maxY - descEl.scrollTop > 2 ? '1' : '0';
    }

    function syncDescLimit() {
      if (!descEl || !descEl.isConnected) return;
      if (!descriptionExpanded) {
        descEl.style.maxHeight = '';
        if (descToggle) {
          descToggle.hidden = descEl.scrollHeight <= descEl.clientHeight + 2;
        }
        syncDescFade();
        return;
      }
      if (descToggle) descToggle.hidden = false;
      const profile = document.getElementById('profile');
      const profileRect = profile && !profile.hidden ? profile.getBoundingClientRect() : null;
      const bottomLimit = profileRect && profileRect.height > 0 ? profileRect.top : window.innerHeight;
      const splits = document.getElementById('splits');
      const splitsReserve = splits && !splits.hidden ? 52 : 12;
      const descTop = descEl.getBoundingClientRect().top;
      const available = Math.max(76, Math.floor(bottomLimit - splitsReserve - descTop - 28));
      descEl.style.maxHeight = `${Math.min(available, 280)}px`;
      syncDescFade();
    }
    activeSyncDescLimit = descEl ? syncDescLimit : null;

    const table = el('dl', 'facts');
    for (const [key, value, title] of rows) {
      const fact = el('div', 'fact');
      const description = el('dd');
      if (typeof value === 'string') description.textContent = value;
      else description.append(value);
      fact.append(el('dt', null, key), description);
      if (title) fact.title = title;
      table.append(fact);
    }
    if (rows.length > 0) box.append(table);
    if (parts.length === 0) box.append(el('p', 'empty', t('info.empty')));
    box.hidden = false;
    if (descEl) {
      requestAnimationFrame(() => {
        syncDescLimit();
        onLayoutChange?.();
      });
    }
  }

  renderInfo.collapseToMinimal = () => {
    const box = document.getElementById('info');
    if (isNarrow()) {
      if (!narrowExpanded) return;
      narrowExpanded = false;
      box?.classList.remove('narrow-expanded');
    } else {
      if (desktopCollapsed) return;
      desktopCollapsed = true;
      box?.classList.add('desktop-collapsed');
    }
    activeSyncPill?.();
    onLayoutChange?.();
  };

  renderInfo.setRouteSuggestion = (suggestion) => {
    routeSuggestion = suggestion || null;
    if (!routeSuggestion) renamePopOpen = false;
    if (lastRenderArgs) {
      renderInfo(...lastRenderArgs);
      onLayoutChange?.();
    }
  };

  renderInfo.showShareInvite = (handlers) => {
    shareInvite = handlers || null;
    if (lastRenderArgs) {
      renderInfo(...lastRenderArgs);
      onLayoutChange?.();
    }
  };

  renderInfo.setFileName = (nextName, { updateTitle = false } = {}) => {
    if (typeof nextName !== 'string' || !nextName.trim()) return;
    const trimmed = nextName.trim();
    const prevFileName = fileName;
    const prevBase = prevFileName.replace(/\.(gpx|kml|kmz|fit|tcx|geojson)$/i, '');
    const nextBase = trimmed.replace(/\.(gpx|kml|kmz|fit|tcx|geojson)$/i, '');
    fileName = trimmed;
    if (lastRenderArgs) {
      const gpx = lastRenderArgs[0];
      if (gpx && (updateTitle || !gpx.name || gpx.name === prevFileName || gpx.name === prevBase)) {
        gpx.name = nextBase;
      }
      renderInfo(...lastRenderArgs);
      onLayoutChange?.();
    }
  };

  return renderInfo;
}
