import { distanceMeters } from './geo.js?v=aa8ce130';
import { parseXml } from './gpx.js?v=aa8ce130';
import { t } from './i18n.js?v=aa8ce130';
import { isValidHeartRate } from './track-analysis.js?v=aa8ce130';

export class TcxError extends Error {
  constructor(message) {
    super(message);
    this.name = 'TcxError';
  }
}

function childElements(node, localName) {
  const result = [];
  for (const child of node?.childNodes || []) {
    if (child.nodeType === 1 && child.localName === localName) {
      result.push(child);
    }
  }
  return result;
}

function firstChild(node, localName) {
  for (const child of node?.childNodes || []) {
    if (child.nodeType === 1 && child.localName === localName) {
      return child;
    }
  }
  return null;
}

function childText(node, localName) {
  const el = firstChild(node, localName);
  const value = el?.textContent?.trim();
  return value || null;
}

function parseFinite(text) {
  if (text === null || text === undefined || text === '') return null;
  const num = Number(text);
  return Number.isFinite(num) ? num : null;
}

function parseDate(text) {
  if (!text) return null;
  const parsed = new Date(text);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

function normalizeSport(raw) {
  const norm = String(raw || '').trim().toLowerCase();
  if (norm === 'running') return 'running';
  if (norm === 'biking' || norm === 'cycling') return 'cycling';
  return norm || null;
}

function parsePosition(node) {
  const pos = firstChild(node, 'Position');
  if (!pos) return null;
  const lat = parseFinite(childText(pos, 'LatitudeDegrees'));
  const lon = parseFinite(childText(pos, 'LongitudeDegrees'));
  if (lat === null || lon === null || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return null;
  }
  return { lat, lon };
}

function parseTrackElement(trackEl) {
  const segment = [];
  for (const tp of childElements(trackEl, 'Trackpoint')) {
    const pos = parsePosition(tp);
    if (!pos) continue;
    const ele = parseFinite(childText(tp, 'AltitudeMeters'));
    const time = parseDate(childText(tp, 'Time'));
    const hrNode = firstChild(tp, 'HeartRateBpm');
    const hrRaw = hrNode ? parseFinite(childText(hrNode, 'Value')) : null;
    const heartRate = hrRaw !== null && isValidHeartRate(hrRaw) ? Math.round(hrRaw) : null;
    /** @type {import('./types.js?v=aa8ce130').TrackPoint} */
    const pt = {
      lat: pos.lat,
      lon: pos.lon,
    };
    if (time !== null) pt.time = time;
    if (ele !== null) pt.ele = ele;
    if (heartRate !== null) pt.heartRate = heartRate;
    segment.push(pt);
  }
  return segment;
}

/**
 * Parses an already-parsed Garmin TCX XML Document into a standard ParsedTrack.
 * Supports both `<Activities>/<Activity>` and `<Courses>/<Course>` (including `<CoursePoint>`).
 * @returns {import('./types.js?v=aa8ce130').ParsedTrack}
 */
export function parseTcxDocument(doc) {
  const root = doc?.documentElement;
  if (!root || root.localName !== 'TrainingCenterDatabase') {
    throw new TcxError(t('error.notTcx'));
  }

  const tracks = [];
  const waypoints = [];
  let docName = null;
  let activityType = null;

  const activitiesWrap = firstChild(root, 'Activities');
  for (const activity of childElements(activitiesWrap, 'Activity')) {
    const sport = normalizeSport(activity.getAttribute?.('Sport'));
    if (!activityType && sport) activityType = sport;
    const notes = childText(activity, 'Notes');
    const id = childText(activity, 'Id');
    const activityName = notes || id || null;
    if (!docName && activityName) docName = activityName;

    const segments = [];
    for (const lap of childElements(activity, 'Lap')) {
      for (const trkEl of childElements(lap, 'Track')) {
        const seg = parseTrackElement(trkEl);
        if (seg.length === 0) continue;
        const prevSeg = segments[segments.length - 1];
        if (prevSeg && prevSeg.length > 0) {
          const prevLast = prevSeg[prevSeg.length - 1];
          const currFirst = seg[0];
          const spatialGap = distanceMeters(prevLast, currFirst);
          const prevMs = prevLast.time instanceof Date ? prevLast.time.getTime() : null;
          const currMs = currFirst.time instanceof Date ? currFirst.time.getTime() : null;
          const timeContinuous = prevMs !== null && currMs !== null
            ? (currMs - prevMs >= 0 && currMs - prevMs <= 300000)
            : (prevMs === null && currMs === null);
          if (spatialGap <= 30 && timeContinuous) {
            const isDuplicate = prevLast.lat === currFirst.lat
              && prevLast.lon === currFirst.lon
              && prevMs === currMs;
            const startIdx = isDuplicate ? 1 : 0;
            for (let i = startIdx; i < seg.length; i += 1) {
              prevSeg.push(seg[i]);
            }
            continue;
          }
        }
        segments.push(seg);
      }
    }
    if (segments.length > 0) {
      tracks.push({ name: activityName, segments });
    }
  }

  const coursesWrap = firstChild(root, 'Courses');
  for (const course of childElements(coursesWrap, 'Course')) {
    const courseName = childText(course, 'Name') || null;
    if (!docName && courseName) docName = courseName;

    const segments = [];
    for (const trkEl of childElements(course, 'Track')) {
      const seg = parseTrackElement(trkEl);
      if (seg.length > 0) segments.push(seg);
    }
    if (segments.length > 0) {
      tracks.push({ name: courseName, segments });
    }

    for (const cp of childElements(course, 'CoursePoint')) {
      const pos = parsePosition(cp);
      if (!pos) continue;
      const name = childText(cp, 'Name') || childText(cp, 'PointType') || null;
      const description = childText(cp, 'Notes') || null;
      const time = parseDate(childText(cp, 'Time'));
      const ele = parseFinite(childText(cp, 'AltitudeMeters'));
      /** @type {import('./types.js?v=aa8ce130').TrackPoint} */
      const wpt = {
        lat: pos.lat,
        lon: pos.lon,
      };
      if (time !== null) wpt.time = time;
      if (name !== null) wpt.name = name;
      if (description !== null) wpt.description = description;
      if (ele !== null) wpt.ele = ele;
      waypoints.push(wpt);
    }
  }

  if (tracks.length === 0 && waypoints.length === 0) {
    throw new TcxError(t('error.tcxNoGps'));
  }

  return {
    format: 'tcx',
    name: docName,
    description: null,
    activityType,
    network: false,
    tracks,
    routes: [],
    waypoints,
    areas: [],
  };
}

/** @returns {import('./types.js?v=aa8ce130').ParsedTrack} */
export function parseTcx(xmlText) {
  return parseTcxDocument(parseXml(xmlText));
}
