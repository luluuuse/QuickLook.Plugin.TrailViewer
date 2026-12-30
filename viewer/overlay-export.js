import { createExportPanel } from './export-panel.js';
import { clock, formatDistance, formatElevation, getTrackTimezoneHours, splitUnit } from './format.js';
import { isChinese } from './i18n.js';
import { readStored, writeStored } from './storage.js';
import { openExternal } from './weather.js';
import { canNativeShareFiles, exportImageForBrowser, isInAppBrowser, isMobilePlatform } from './mobile-compat.js';

const SIZE_KEY = 'exportSize';
const INK_KEY = 'exportInk';
const SCRIM_KEY = 'exportScrim';
const CONTENT_KEY = 'exportContent';
const PROFILE_KEY = 'exportProfile';
const FORMAT_KEY = 'exportFormat';
const SIDE_KEY = 'exportSide';
const SIZES = ['1:1', '9:16', '4:3'];
const INKS = ['black', 'white', 'swiss'];
const SCRIMS = ['none', 'soft'];
const CONTENTS = ['full', 'track'];
const PROFILES = ['off', 'ele'];
const FORMATS = ['png', 'svg'];
const SIDES = ['right', 'left'];

export function overlayComposerUrl(zh = isChinese()) {
  return zh ? 'https://overlayimage.app/zh' : 'https://overlayimage.app/';
}

/**
 * Strips standardized filename affixes (leading YYYY-MM-DD date and trailing distance/ascent metrics)
 * so the overlay title shows only the core route name without duplicating the date or hero distance.
 * @param {string} raw
 */
export function cleanOverlayTitle(raw) {
  const stem = String(raw || '')
    .replace(/\.[^.]+$/, '')
    .trim()
    .replace(/\s*-\s*\d{10,}$/, '')
    .trim();
  if (!stem) return '';
  let cleaned = stem
    .replace(/^\d{4}[-._]?\d{2}[-._]?\d{2}[\s_-]+/, '')
    .trim();
  // Strip trailing elevation gain and/or distance suffixes in either order.
  for (let i = 0; i < 2; i += 1) {
    const next = cleaned
      .replace(/[\s_-]+\+?\d+(?:\.\d+)?(?:m|ft)$/i, '')
      .replace(/[\s_-]+\d+(?:\.\d+)?(?:km|mi)$/i, '')
      .trim();
    if (next === cleaned) break;
    cleaned = next;
  }
  return cleaned || stem;
}

function remembered(params, key, allowed, fallback) {
  const fromHost = params.get(key);
  if (allowed.includes(fromHost)) return fromHost;
  const value = readStored(key);
  return allowed.includes(value) ? value : fallback;
}

function remember(key, value) {
  writeStored(key, value);
}

/**
 * The file name carries every setting that changes the picture, so two styles never overwrite each other.
 * The bare-track and silhouette marks are appended only when used: the classic names stay exactly as before.
 */
export function overlayFileName(base, size, ink, scrim, suffix, {
  content = 'full', profile = 'off', format = 'png', side = 'right',
} = {}) {
  const stem = String(base || 'track').replace(/\.[^.]+$/, '');
  const sideMark = side === 'left' && size !== '4:3' && content !== 'track' ? '-left' : '';
  const extras = `${sideMark}${content === 'track' ? '-bare' : ''}${profile === 'ele' ? '-ele' : ''}`;
  const ext = format === 'svg' ? 'svg' : 'png';
  return `${stem}-${suffix}-${size.replace(':', 'x')}-${ink}-${scrim}${extras}.${ext}`;
}

function base64Of(bytes) {
  let text = '';
  const step = 0x8000;
  for (let index = 0; index < bytes.length; index += step) {
    text += String.fromCharCode.apply(null, bytes.subarray(index, index + step));
  }
  return btoa(text);
}

/**
 * @param {{
 *   el: any,
 *   t: any,
 *   post: any,
 *   showToast: any,
 *   params: any,
 *   gpx: any,
 *   summary: any,
 *   elevations: any,
 *   routeModel: any,
 *   fileName: any,
 *   onSettingsChange: any,
 *   waitOverlayClipboard?: ((clipId: string, timeoutMs?: number) => Promise<any>) | null,
 * }} opts
 */
export function createOverlayExport({
  el,
  t,
  post,
  showToast,
  params,
  gpx,
  summary,
  elevations,
  routeModel,
  fileName,
  onSettingsChange,
  waitOverlayClipboard = null,
}) {
  const settings = {
    size: remembered(params, SIZE_KEY, SIZES, '9:16'),
    ink: remembered(params, INK_KEY, INKS, 'black'),
    scrim: remembered(params, SCRIM_KEY, SCRIMS, 'none'),
    content: remembered(params, CONTENT_KEY, CONTENTS, 'full'),
    profile: remembered(params, PROFILE_KEY, PROFILES, 'off'),
    format: remembered(params, FORMAT_KEY, FORMATS, 'png'),
    side: remembered(params, SIDE_KEY, SIDES, 'right'),
  };
  let currentGpx = gpx;
  let currentSummary = summary;
  let currentElevations = elevations;
  let elevationSamples = currentElevations?.samples?.length >= 2 && currentElevations.max > currentElevations.min
    ? currentElevations.samples
    : null;
  let profileAvailable = Boolean(elevationSamples);
  let panel = null;
  let exporting = false;
  let lines = routeModel
    ? routeModel.lines.map((line) => line.points)
    : [
      ...currentGpx.tracks.flatMap((track) => track.segments),
      ...(currentGpx.routes || []).map((route) => route.points),
    ].filter((line) => line && line.length > 0);

  function segments() {
    return lines;
  }

  function exportRows() {
    if (currentSummary.network) {
      return [
        { label: t('info.routeLength'), ...splitUnit(formatDistance(currentSummary.distanceMeters)) },
        { label: t('export.segments'), value: String(currentSummary.segments), unit: '' },
      ];
    }
    const rows = [{ label: t('info.distance'), ...splitUnit(formatDistance(currentSummary.distanceMeters)) }];
    if (currentElevations) {
      const ascent = splitUnit(formatElevation(currentElevations.ascent));
      rows.push({
        label: t('info.ascent'),
        value: `+${ascent.value}`,
        unit: ascent.unit,
      });
      rows.push({
        label: t('export.maxEle'),
        ...splitUnit(formatElevation(currentElevations.max)),
      });
    }
    if (currentSummary.durationSeconds !== null && currentSummary.durationSeconds !== undefined) {
      rows.push({ label: t('info.totalTime'), value: clock(currentSummary.durationSeconds), unit: '' });
    }
    return rows;
  }

  function title() {
    const named = currentGpx.name
      || currentGpx.tracks.find((track) => track.name)?.name
      || currentGpx.routes?.find((route) => route.name)?.name;
    return cleanOverlayTitle(named || fileName || '') || t('export.untitled');
  }

  function dateLabel() {
    const date = currentSummary?.start;
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
    const tzHours = getTrackTimezoneHours();
    if (tzHours !== null) {
      const shifted = new Date(date.getTime() + tzHours * 3600000);
      return [
        shifted.getUTCFullYear(),
        String(shifted.getUTCMonth() + 1).padStart(2, '0'),
        String(shifted.getUTCDate()).padStart(2, '0'),
      ].join('.');
    }
    return [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0'),
    ].join('.');
  }

  async function build(options) {
    const lines = segments();
    if (lines.length === 0) return null;
    const { drawOverlay } = await import('./export.js');
    return drawOverlay({
      segments: lines,
      rows: exportRows(),
      title: title(),
      meta: currentSummary?.network ? t('export.network') : dateLabel(),
      ends: currentSummary?.network ? null : { start: t('export.start'), end: t('export.end') },
      size: options?.size ?? settings.size,
      ink: options?.ink ?? settings.ink,
      scrim: options?.scrim ?? settings.scrim,
      content: options?.content ?? settings.content,
      profile: profileAvailable ? (options?.profile ?? settings.profile) : 'off',
      side: options?.side ?? settings.side,
      elevation: elevationSamples,
      preview: options?.preview === true,
    });
  }

  async function buildSvg(options) {
    const segs = segments();
    if (segs.length === 0) return null;
    const { buildOverlaySvg } = await import('./export.js');
    return buildOverlaySvg({
      segments: segs,
      rows: exportRows(),
      title: title(),
      meta: currentSummary?.network ? t('export.network') : dateLabel(),
      ends: currentSummary?.network ? null : { start: t('export.start'), end: t('export.end') },
      size: options?.size ?? settings.size,
      ink: options?.ink ?? settings.ink,
      scrim: options?.scrim ?? settings.scrim,
      content: options?.content ?? settings.content,
      profile: profileAvailable ? (options?.profile ?? settings.profile) : 'off',
      side: options?.side ?? settings.side,
      elevation: elevationSamples,
    });
  }

  /**
   * @param {Uint8Array} bytes
   * @param {string} name
   * @param {string} doneCommand
   * @param {string | null} [explicitId]
   */
  function postChunked(bytes, name, doneCommand, explicitId = null) {
    const data = base64Of(bytes);
    const chunk = 1 << 18;
    const chunks = Math.ceil(data.length / chunk);
    const id = explicitId || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    post(`export\t${id}\t${chunks}\t${encodeURIComponent(name)}`);
    for (let index = 0, offset = 0; offset < data.length; index += 1, offset += chunk) {
      post(`exportchunk\t${id}\t${index}\t${chunks}\t${data.slice(offset, offset + chunk)}`);
    }
    post(`${doneCommand}\t${id}\t${chunks}`);
    return id;
  }

  /** @param {{ preferShare?: 'auto' | 'share' | 'download' }} [opts] */
  async function save({ preferShare = 'auto' } = {}) {
    if (exporting) return;
    exporting = true;
    try {
      const snapshot = { ...settings };
      const format = snapshot.format === 'svg' ? 'svg' : 'png';
      if (!window.chrome?.webview && format === 'svg' && isInAppBrowser()) {
        showToast(t('mobile.inAppSvgHint'), 5000);
        return;
      }
      let bytes;
      if (format === 'svg') {
        const svgText = await buildSvg(snapshot);
        if (!svgText) {
          showToast(t('export.empty'), 3000);
          return;
        }
        bytes = new TextEncoder().encode(svgText);
      } else {
        const canvas = await build(snapshot);
        if (!canvas) {
          showToast(t('export.empty'), 3000);
          return;
        }
        const blob = await new Promise((done) => canvas.toBlob(done, 'image/png'));
        if (!blob) throw new Error('the canvas produced no image');
        bytes = new Uint8Array(await blob.arrayBuffer());
      }
      const base = (fileName || 'track').replace(/\.[^.]+$/, '');
      const name = overlayFileName(base, snapshot.size, snapshot.ink, snapshot.scrim, t('export.suffix'), {
        content: snapshot.content,
        profile: profileAvailable ? snapshot.profile : 'off',
        format,
        side: snapshot.side,
      });
      if (window.chrome?.webview) {
        postChunked(bytes, name, 'exportdone');
      } else if (format === 'png') {
        const blob = new Blob([bytes], { type: 'image/png' });
        const mode = await exportImageForBrowser(blob, name, {
          title: name,
          saveHint: t('mobile.longPressSaveHint'),
          fallbackHint: t('mobile.longPressFallbackHint'),
          closeLabel: t('mobile.closePreview'),
          allowShare: true,
          preferShare,
        });
        if (mode === 'downloaded') showToast(t('export.done', { name }), 3500);
      } else {
        const blob = new Blob([bytes], { type: 'image/svg+xml;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = name;
        link.rel = 'noopener';
        link.style.display = 'none';
        document.body?.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        showToast(
          isInAppBrowser() ? t('mobile.inAppDownloadHint', { name }) : t('export.done', { name }),
          isInAppBrowser() ? 5000 : 3500,
        );
      }
    } catch (error) {
      showToast(t('export.failed', { detail: error.message }), 4000);
    } finally {
      exporting = false;
    }
  }

  async function composeOnline() {
    if (exporting) return;
    exporting = true;
    try {
      const snapshot = { ...settings };
      const canvas = await build(snapshot);
      if (!canvas) {
        showToast(t('export.empty'), 3000);
        return;
      }
      const blob = await new Promise((done) => canvas.toBlob(done, 'image/png'));
      if (!blob) throw new Error('the canvas produced no image');
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let clipboardCopied = Boolean(window.chrome?.webview);
      if (window.chrome?.webview) {
        const clipId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
        const ack = typeof waitOverlayClipboard === 'function'
          ? waitOverlayClipboard(clipId, 800)
          : null;
        postChunked(bytes, 'overlay-clipboard.png', 'exportclipboarddone', clipId);
        if (ack) await ack;
      } else if (navigator.clipboard?.write && typeof ClipboardItem === 'function') {
        try {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
          clipboardCopied = true;
        } catch {
          clipboardCopied = false;
        }
      }
      openExternal(overlayComposerUrl(isChinese()));
      showToast(clipboardCopied ? t('export.composeToast') : t('mobile.composeFallbackToast'), 4500);
    } catch (error) {
      showToast(t('export.failed', { detail: error.message }), 4000);
    } finally {
      exporting = false;
    }
  }

  function mount(node) {
    if (panel || segments().length === 0) return panel;
    const keys = {
      size: SIZE_KEY,
      ink: INK_KEY,
      scrim: SCRIM_KEY,
      content: CONTENT_KEY,
      profile: PROFILE_KEY,
      format: FORMAT_KEY,
      side: SIDE_KEY,
    };
    const showShareButton = !window.chrome?.webview && isMobilePlatform() && canNativeShareFiles('overlay.png', 'image/png');
    panel = createExportPanel({
      el,
      t,
      node,
      settings,
      profileAvailable,
      onChange: (field, value) => {
        settings[field] = value;
        remember(keys[field], value);
        onSettingsChange?.();
      },
      onPreview: (snapshot) => build({ ...snapshot, preview: true }),
      onExport: () => void save({ preferShare: 'auto' }),
      onShare: showShareButton ? () => void save({ preferShare: 'share' }) : undefined,
      onCompose: () => void composeOnline(),
    });
    return panel;
  }

  return {
    available: () => segments().length > 0,
    settings: () => ({ ...settings }),
    save,
    build,
    buildSvg,
    mount,
    focus: () => panel?.focus(),
    relabel: () => panel?.relabel(),
    /** @param {{ gpx?: any, summary?: any, elevations?: any, routeModel?: any }} [next] */
    updateData(next = {}) {
      const { gpx: nextGpx, summary: nextSummary, elevations: nextElevations, routeModel: nextRouteModel } = next;
      if (nextGpx) currentGpx = nextGpx;
      if (nextSummary) currentSummary = nextSummary;
      if (nextElevations !== undefined) currentElevations = nextElevations;
      elevationSamples = currentElevations?.samples?.length >= 2 && currentElevations.max > currentElevations.min
        ? currentElevations.samples
        : null;
      profileAvailable = Boolean(elevationSamples);
      panel?.setProfileAvailable?.(profileAvailable);
      lines = nextRouteModel
        ? nextRouteModel.lines.map((line) => line.points)
        : [
          ...currentGpx.tracks.flatMap((track) => track.segments),
          ...(currentGpx.routes || []).map((route) => route.points),
        ].filter((line) => line && line.length > 0);
    },
  };
}
