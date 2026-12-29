import { distanceMeters } from './geo.js?v=84f55edf';
import { serializeGpx } from './gpx-serializer.js?v=84f55edf';
import { isValidHeartRate } from './track-analysis.js?v=84f55edf';

/** @typedef {import('./types.js?v=84f55edf').ParsedTrack} ParsedTrack */
/** @typedef {import('./types.js?v=84f55edf').TrackPoint} TrackPoint */

/** @type {ReadonlyArray<{ id: 'gpx' | 'kml' | 'kmz' | 'geojson' | 'tcx' | 'csv', ext: string, label: string }>} */
export const EXPORT_FORMATS = Object.freeze([
  { id: 'gpx', ext: '.gpx', label: 'GPX 1.1 (.gpx)' },
  { id: 'kml', ext: '.kml', label: 'KML 2.2 (.kml)' },
  { id: 'kmz', ext: '.kmz', label: 'KMZ (.kmz)' },
  { id: 'geojson', ext: '.geojson', label: 'GeoJSON (.geojson)' },
  { id: 'tcx', ext: '.tcx', label: 'Garmin TCX (.tcx)' },
  { id: 'csv', ext: '.csv', label: 'CSV (.csv)' },
]);

const KML_ICON_URL_RE = /^(?:https?:\/\/|[^\s<>"]+\.(?:png|jpe?g|gif|webp|svg|ico)(?:[?#][^\s<>"]*)?$)/i;

function tcxSport(activityType) {
  const norm = String(activityType || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (norm === 'running' || norm === 'trail_running' || norm === 'run') return 'Running';
  if (norm === 'cycling' || norm === 'biking' || norm === 'bike') return 'Biking';
  return 'Other';
}

function escapeXml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function escapeCdata(value) {
  return String(value ?? '').replaceAll(']]>', ']]]]><![CDATA[>');
}

function normalizeLon(value) {
  let lon = Number(value);
  if (!Number.isFinite(lon)) return lon;
  while (lon > 180) lon -= 360;
  while (lon < -180) lon += 360;
  return lon;
}

function formatCoord(value) {
  const rounded = Math.round(Number(value) * 1e7) / 1e7;
  if (rounded === 0) return '0';
  const abs = Math.abs(rounded);
  if (abs < 1e-6 || abs >= 1e21) return rounded.toFixed(7).replace(/\.?0+$/, '');
  return String(rounded);
}

function formatEle(value) {
  const rounded = Math.round(Number(value) * 100) / 100;
  if (rounded === 0) return '0';
  const abs = Math.abs(rounded);
  if (abs >= 1e21) return rounded.toFixed(2).replace(/\.?0+$/, '');
  return String(rounded);
}

function formatNumber(value, decimals) {
  if (!Number.isFinite(value)) return 0;
  return Number(Number(value).toFixed(decimals));
}

function formatTime(value) {
  if (!(value instanceof Date)) return '';
  const ms = value.getTime();
  return Number.isFinite(ms) ? value.toISOString() : '';
}

function isValidPoint(pt) {
  return Boolean(pt && Number.isFinite(pt.lat) && Number.isFinite(pt.lon));
}

/**
 * Normalizes tracks from a ParsedTrack, falling back to routes if tracks contain no valid points.
 * @param {ParsedTrack} parsed
 * @returns {Array<{ name: string | null, folder?: string, segments: TrackPoint[][] }>}
 */
function collectTracks(parsed) {
  const rawTracks = Array.isArray(parsed?.tracks) ? parsed.tracks : [];
  const hasTrackPoints = rawTracks.some(
    (trk) => Array.isArray(trk?.segments) && trk.segments.some((seg) => Array.isArray(seg) && seg.some(isValidPoint)),
  );
  const source = hasTrackPoints
    ? rawTracks
    : (Array.isArray(parsed?.routes) ? parsed.routes : []).map((r) => ({
      name: r?.name ?? null,
      segments: [Array.isArray(r?.points) ? r.points : []],
    }));

  const normalized = [];
  for (const trk of source) {
    const segments = [];
    for (const seg of trk?.segments || []) {
      const valid = (Array.isArray(seg) ? seg : []).filter(isValidPoint);
      if (valid.length > 0) segments.push(valid);
    }
    if (segments.length > 0) {
      /** @type {{ name: string | null, folder?: string, segments: TrackPoint[][] }} */
      const item = {
        name: trk?.name ? String(trk.name) : null,
        segments,
      };
      if (trk && 'folder' in trk && typeof trk.folder === 'string' && trk.folder.trim()) {
        item.folder = trk.folder.trim();
      }
      normalized.push(item);
    }
  }
  return normalized;
}

/**
 * Returns true when at least one valid track/route point carries a valid Date timestamp.
 * @param {ParsedTrack} parsed
 * @returns {boolean}
 */
export function hasTrackTimestamps(parsed) {
  for (const trk of collectTracks(parsed)) {
    for (const seg of trk.segments) {
      for (const pt of seg) {
        if (formatTime(pt.time)) return true;
      }
    }
  }
  return false;
}

function formatKmlCoords(points) {
  return points
    .map((pt) => {
      const lon = formatCoord(normalizeLon(pt.lon));
      const lat = formatCoord(pt.lat);
      return Number.isFinite(pt.ele) ? `${lon},${lat},${formatEle(pt.ele)}` : `${lon},${lat}`;
    })
    .join(' ');
}

function formatGxCoord(pt) {
  const lon = formatCoord(normalizeLon(pt.lon));
  const lat = formatCoord(pt.lat);
  return Number.isFinite(pt.ele) ? `${lon} ${lat} ${formatEle(pt.ele)}` : `${lon} ${lat}`;
}

function segmentHasTimestamps(seg) {
  return Array.isArray(seg) && seg.some((pt) => Boolean(formatTime(pt.time)));
}

function segmentHasHeartRate(seg) {
  return Array.isArray(seg) && seg.some((pt) => Number.isFinite(pt.heartRate) && pt.heartRate > 0 && pt.heartRate < 255);
}

function pushKmlSegment(lines, seg, indent) {
  const hasTime = segmentHasTimestamps(seg);
  const hasHr = segmentHasHeartRate(seg);
  if (hasTime || hasHr) {
    lines.push(`${indent}<gx:Track>`);
    for (const pt of seg) {
      const iso = formatTime(pt.time);
      lines.push(iso ? `${indent}  <when>${iso}</when>` : `${indent}  <when/>`);
    }
    for (const pt of seg) {
      lines.push(`${indent}  <gx:coord>${formatGxCoord(pt)}</gx:coord>`);
    }
    if (hasHr) {
      lines.push(
        `${indent}  <ExtendedData>`,
        `${indent}    <SchemaData schemaUrl="#trailviewer-track">`,
        `${indent}      <gx:SimpleArrayData name="heartrate">`,
      );
      for (const pt of seg) {
        const hr = Number.isFinite(pt.heartRate) && pt.heartRate > 0 && pt.heartRate < 255
          ? Math.round(pt.heartRate)
          : null;
        lines.push(hr !== null ? `${indent}        <gx:value>${hr}</gx:value>` : `${indent}        <gx:value/>`);
      }
      lines.push(
        `${indent}      </gx:SimpleArrayData>`,
        `${indent}    </SchemaData>`,
        `${indent}  </ExtendedData>`,
      );
    }
    lines.push(`${indent}</gx:Track>`);
    return;
  }
  lines.push(
    `${indent}<LineString>`,
    `${indent}  <tessellate>1</tessellate>`,
    `${indent}  <coordinates>${formatKmlCoords(seg)}</coordinates>`,
    `${indent}</LineString>`,
  );
}

function closeKmlRing(ring) {
  if (ring.length < 3) return ring;
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first.lat === last.lat && normalizeLon(first.lon) === normalizeLon(last.lon)) {
    return ring;
  }
  return [...ring, first];
}

function formatGeoJsonCoord(pt) {
  const lon = formatNumber(normalizeLon(pt.lon), 7);
  const lat = formatNumber(pt.lat, 7);
  return Number.isFinite(pt.ele) ? [lon, lat, formatNumber(pt.ele, 2)] : [lon, lat];
}

/**
 * Serializes a ParsedTrack to UTF-8 (without BOM) KML 2.2 XML.
 * @param {ParsedTrack} parsed
 * @param {{ includeImages?: boolean }} [options]
 * @returns {string}
 */
export function serializeKml(parsed, { includeImages = true } = {}) {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2">',
    '  <Document>',
  ];

  const docName = parsed?.name ? String(parsed.name).trim() : '';
  const docDesc = parsed?.description ? String(parsed.description).trim() : '';
  const activityType = parsed?.activityType ? String(parsed.activityType).trim() : '';
  if (docName) {
    lines.push(`    <name>${escapeXml(docName)}</name>`);
  }
  if (docDesc) {
    lines.push(`    <description>${escapeXml(docDesc)}</description>`);
  }
  if (activityType) {
    lines.push(
      '    <ExtendedData>',
      `      <Data name="activityType"><value>${escapeXml(activityType)}</value></Data>`,
      '    </ExtendedData>',
    );
  }

  const tracksToWrite = collectTracks(parsed);
  const anyHeartRate = tracksToWrite.some((trk) => trk.segments.some(segmentHasHeartRate));

  lines.push(
    '    <Style id="trail-line">',
    '      <LineStyle>',
    '        <color>ff1673f9</color>',
    '        <width>3</width>',
    '      </LineStyle>',
    '    </Style>',
  );
  if (anyHeartRate) {
    lines.push(
      '    <Schema id="trailviewer-track">',
      '      <gx:SimpleArrayField name="heartrate" type="int">',
      '        <displayName>Heart Rate</displayName>',
      '      </gx:SimpleArrayField>',
      '    </Schema>',
    );
  }

  /** @param {any} trk @param {string} pad */
  const pushTrackPlacemark = (trk, pad) => {
    lines.push(`${pad}<Placemark>`);
    if (trk.name) lines.push(`${pad}  <name>${escapeXml(trk.name)}</name>`);
    lines.push(`${pad}  <styleUrl>#trail-line</styleUrl>`);
    if (trk.segments.length === 1) {
      pushKmlSegment(lines, trk.segments[0], `${pad}  `);
    } else {
      lines.push(`${pad}  <MultiGeometry>`);
      for (const seg of trk.segments) {
        pushKmlSegment(lines, seg, `${pad}    `);
      }
      lines.push(`${pad}  </MultiGeometry>`);
    }
    lines.push(`${pad}</Placemark>`);
  };

  /** @param {any} wpt @param {string} pad */
  const pushWaypointPlacemark = (wpt, pad) => {
    lines.push(`${pad}<Placemark>`);
    if (wpt.name) lines.push(`${pad}  <name>${escapeXml(wpt.name)}</name>`);
    if (wpt.icon) {
      const iconStr = String(wpt.icon).trim();
      if (KML_ICON_URL_RE.test(iconStr)) {
        lines.push(
          `${pad}  <Style>`,
          `${pad}    <IconStyle>`,
          `${pad}      <Icon><href>${escapeXml(iconStr)}</href></Icon>`,
          `${pad}    </IconStyle>`,
          `${pad}  </Style>`,
        );
      } else if (iconStr) {
        lines.push(
          `${pad}  <ExtendedData>`,
          `${pad}    <Data name="icon"><value>${escapeXml(iconStr)}</value></Data>`,
          `${pad}  </ExtendedData>`,
        );
      }
    }
    const images = includeImages && Array.isArray(wpt.images) ? wpt.images.filter(Boolean) : [];
    const desc = wpt.description ? String(wpt.description) : '';
    if (images.length > 0) {
      const parts = [];
      if (desc) parts.push(`<p>${escapeXml(desc)}</p>`);
      for (const url of images) {
        parts.push(`<img src="${escapeXml(url)}" />`);
      }
      lines.push(`${pad}  <description><![CDATA[${escapeCdata(parts.join(''))}]]></description>`);
    } else if (desc) {
      lines.push(`${pad}  <description>${escapeXml(desc)}</description>`);
    }
    const iso = formatTime(wpt.time);
    if (iso) {
      lines.push(`${pad}  <TimeStamp><when>${iso}</when></TimeStamp>`);
    }
    lines.push(
      `${pad}  <Point>`,
      `${pad}    <coordinates>${formatKmlCoords([wpt])}</coordinates>`,
      `${pad}  </Point>`,
      `${pad}</Placemark>`,
    );
  };

  /** @type {Map<string, { tracks: any[], waypoints: any[] }>} */
  const folders = new Map();
  /** @param {string} folderName */
  const getFolderBucket = (folderName) => {
    let bucket = folders.get(folderName);
    if (!bucket) {
      bucket = { tracks: [], waypoints: [] };
      folders.set(folderName, bucket);
    }
    return bucket;
  };

  for (const trk of tracksToWrite) {
    const folder = typeof trk.folder === 'string' ? trk.folder.trim() : '';
    if (folder) getFolderBucket(folder).tracks.push(trk);
    else pushTrackPlacemark(trk, '    ');
  }

  for (const wpt of parsed?.waypoints || []) {
    if (!isValidPoint(wpt)) continue;
    const folder = typeof wpt.folder === 'string' ? wpt.folder.trim() : '';
    if (folder) getFolderBucket(folder).waypoints.push(wpt);
    else pushWaypointPlacemark(wpt, '    ');
  }

  for (const [folderName, bucket] of folders) {
    lines.push('    <Folder>', `      <name>${escapeXml(folderName)}</name>`);
    for (const trk of bucket.tracks) pushTrackPlacemark(trk, '      ');
    for (const wpt of bucket.waypoints) pushWaypointPlacemark(wpt, '      ');
    lines.push('    </Folder>');
  }

  for (const area of parsed?.areas || []) {
    const validRings = (Array.isArray(area?.rings) ? area.rings : [])
      .map((ring) => (Array.isArray(ring) ? ring : []).filter(isValidPoint))
      .filter((ring) => ring.length >= 3);
    if (validRings.length === 0) continue;
    lines.push('    <Placemark>');
    if (area?.name) lines.push(`      <name>${escapeXml(area.name)}</name>`);
    lines.push('      <Polygon>');
    validRings.forEach((ring, idx) => {
      const tag = idx === 0 ? 'outerBoundaryIs' : 'innerBoundaryIs';
      const closedRing = closeKmlRing(ring);
      lines.push(
        `        <${tag}>`,
        '          <LinearRing>',
        `            <coordinates>${formatKmlCoords(closedRing)}</coordinates>`,
        '          </LinearRing>',
        `        </${tag}>`,
      );
    });
    lines.push('      </Polygon>', '    </Placemark>');
  }

  lines.push('  </Document>', '</kml>');
  return `${lines.join('\n')}\n`;
}

/**
 * Serializes a ParsedTrack to RFC 7946 GeoJSON FeatureCollection.
 * @param {ParsedTrack} parsed
 * @returns {string}
 */
export function serializeGeoJson(parsed) {
  /** @type {any[]} */
  const features = [];
  /** @type {any[]} */
  const singlePointFeatures = [];

  for (const trk of collectTracks(parsed)) {
    const singlePointSegs = trk.segments.filter((seg) => seg.length === 1);
    for (const seg of singlePointSegs) {
      const pt = seg[0];
      const iso = formatTime(pt.time);
      /** @type {Record<string, any>} */
      const ptProps = {
        type: 'track-point',
        ...(trk.name ? { name: trk.name } : {}),
        ...(iso ? { time: iso } : {}),
        ...(typeof pt.heartRate === 'number' && isValidHeartRate(pt.heartRate) ? { heartRate: Math.round(pt.heartRate) } : {}),
      };
      singlePointFeatures.push({
        type: 'Feature',
        properties: ptProps,
        geometry: {
          type: 'Point',
          coordinates: formatGeoJsonCoord(pt),
        },
      });
    }
    const lineSegs = trk.segments.filter((seg) => seg.length >= 2);
    if (lineSegs.length === 0) continue;

    let pointCount = 0;
    let totalDist = 0;
    let startTime = '';
    let endTime = '';
    /** @type {number | null} */
    let minEle = null;
    /** @type {number | null} */
    let maxEle = null;

    let hasTimes = false;
    let hasHeartRates = false;
    /** @type {Array<Array<string | null>>} */
    const timesList = [];
    /** @type {Array<Array<number | null>>} */
    const heartRatesList = [];

    const coordsList = lineSegs.map((seg) => {
      /** @type {Array<string | null>} */
      const segTimes = [];
      /** @type {Array<number | null>} */
      const segHrs = [];
      const segCoords = seg.map((pt, idx) => {
        pointCount += 1;
        if (idx > 0) totalDist += distanceMeters(seg[idx - 1], pt);
        const iso = formatTime(pt.time);
        if (iso) {
          hasTimes = true;
          if (!startTime) startTime = iso;
          endTime = iso;
          segTimes.push(iso);
        } else {
          segTimes.push(null);
        }
        if (typeof pt.heartRate === 'number' && isValidHeartRate(pt.heartRate)) {
          hasHeartRates = true;
          segHrs.push(Math.round(pt.heartRate));
        } else {
          segHrs.push(null);
        }
        if (Number.isFinite(pt.ele)) {
          const eleVal = formatNumber(pt.ele, 2);
          if (minEle === null || eleVal < minEle) minEle = eleVal;
          if (maxEle === null || eleVal > maxEle) maxEle = eleVal;
        }
        return formatGeoJsonCoord(pt);
      });
      timesList.push(segTimes);
      heartRatesList.push(segHrs);
      return segCoords;
    });

    /** @type {Record<string, any>} */
    const properties = {
      type: 'track',
      ...(trk.name ? { name: trk.name } : {}),
      segmentCount: lineSegs.length,
      pointCount,
      distanceMeters: formatNumber(totalDist, 2),
      ...(startTime ? { startTime } : {}),
      ...(endTime ? { endTime } : {}),
      ...(minEle !== null ? { minEle, maxEle } : {}),
      ...(hasTimes ? { times: lineSegs.length === 1 ? timesList[0] : timesList } : {}),
      ...(hasHeartRates ? { heartRates: lineSegs.length === 1 ? heartRatesList[0] : heartRatesList } : {}),
    };

    features.push({
      type: 'Feature',
      geometry: lineSegs.length === 1
        ? { type: 'LineString', coordinates: coordsList[0] }
        : { type: 'MultiLineString', coordinates: coordsList },
      properties,
    });
  }

  for (const wpt of parsed?.waypoints || []) {
    if (!isValidPoint(wpt)) continue;
    const iso = formatTime(wpt.time);
    /** @type {Record<string, any>} */
    const properties = {
      type: 'waypoint',
      ...(wpt.name ? { name: String(wpt.name) } : {}),
      ...(wpt.description ? { description: String(wpt.description) } : {}),
      ...(wpt.icon ? { icon: String(wpt.icon) } : {}),
      ...(iso ? { time: iso } : {}),
      ...(Number.isFinite(wpt.ele) ? { ele: formatNumber(wpt.ele, 2) } : {}),
    };
    features.push({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: formatGeoJsonCoord(wpt),
      },
      properties,
    });
  }

  for (const area of parsed?.areas || []) {
    const validRings = (Array.isArray(area?.rings) ? area.rings : [])
      .map((ring) => (Array.isArray(ring) ? ring : []).filter(isValidPoint))
      .filter((ring) => ring.length >= 3);
    if (validRings.length === 0) continue;

    const closedRings = validRings.map((ring) => {
      const coords = ring.map(formatGeoJsonCoord);
      const first = coords[0];
      const last = coords[coords.length - 1];
      if (first[0] !== last[0] || first[1] !== last[1]) {
        coords.push([...first]);
      }
      return coords;
    });

    features.push({
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: closedRings,
      },
      properties: {
        type: 'area',
        ...(area?.name ? { name: String(area.name) } : {}),
      },
    });
  }

  for (const spf of singlePointFeatures) {
    features.push(spf);
  }

  const docName = parsed?.name ? String(parsed.name).trim() : '';
  const docDesc = parsed?.description ? String(parsed.description).trim() : '';
  const activityType = parsed?.activityType ? String(parsed.activityType).trim() : '';
  const collection = {
    type: 'FeatureCollection',
    ...(docName ? { name: docName } : {}),
    ...(docDesc ? { description: docDesc } : {}),
    ...(activityType ? { activityType } : {}),
    features,
  };
  return `${JSON.stringify(collection, null, 2)}\n`;
}

/**
 * Serializes a ParsedTrack to Garmin TCX v2 XML.
 * Points without valid timestamps omit `<Time>` gracefully.
 * @param {ParsedTrack} parsed
 * @returns {string}
 */
export function serializeTcx(parsed) {
  const tracks = collectTracks(parsed);
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2">',
    '  <Activities>',
  ];

  if (tracks.length > 0) {
    let firstIso = '';
    for (const trk of tracks) {
      for (const seg of trk.segments) {
        for (const pt of seg) {
          const iso = formatTime(pt.time);
          if (iso) {
            firstIso = iso;
            break;
          }
        }
        if (firstIso) break;
      }
      if (firstIso) break;
    }

    lines.push(`    <Activity Sport="${tcxSport(parsed?.activityType)}">`);
    if (firstIso) lines.push(`      <Id>${firstIso}</Id>`);

    let cumulativeMeters = 0;
    for (const trk of tracks) {
      let lapDist = 0;
      /** @type {Date | null} */
      let lapStart = null;
      /** @type {Date | null} */
      let lapEnd = null;
      for (const seg of trk.segments) {
        for (let i = 0; i < seg.length; i += 1) {
          const pt = seg[i];
          if (i > 0) lapDist += distanceMeters(seg[i - 1], pt);
          if (pt.time instanceof Date && Number.isFinite(pt.time.getTime())) {
            if (!lapStart) lapStart = pt.time;
            lapEnd = pt.time;
          }
        }
      }
      const lapStartIso = formatTime(lapStart);
      const lapSeconds = lapStart && lapEnd
        ? Math.max(0, (lapEnd.getTime() - lapStart.getTime()) / 1000)
        : 0;

      lines.push(lapStartIso ? `      <Lap StartTime="${lapStartIso}">` : '      <Lap>');
      lines.push(
        `        <TotalTimeSeconds>${formatEle(lapSeconds)}</TotalTimeSeconds>`,
        `        <DistanceMeters>${formatEle(lapDist)}</DistanceMeters>`,
        '        <Intensity>Active</Intensity>',
        '        <TriggerMethod>Manual</TriggerMethod>',
      );

      for (const seg of trk.segments) {
        lines.push('        <Track>');
        for (let i = 0; i < seg.length; i += 1) {
          const pt = seg[i];
          if (i > 0) cumulativeMeters += distanceMeters(seg[i - 1], pt);
          const iso = formatTime(pt.time);
          lines.push('          <Trackpoint>');
          if (iso) lines.push(`            <Time>${iso}</Time>`);
          lines.push(
            '            <Position>',
            `              <LatitudeDegrees>${formatCoord(pt.lat)}</LatitudeDegrees>`,
            `              <LongitudeDegrees>${formatCoord(normalizeLon(pt.lon))}</LongitudeDegrees>`,
            '            </Position>',
          );
          if (Number.isFinite(pt.ele)) {
            lines.push(`            <AltitudeMeters>${formatEle(pt.ele)}</AltitudeMeters>`);
          }
          lines.push(`            <DistanceMeters>${formatEle(cumulativeMeters)}</DistanceMeters>`);
          if (typeof pt.heartRate === 'number' && isValidHeartRate(pt.heartRate)) {
            lines.push(`            <HeartRateBpm><Value>${Math.round(pt.heartRate)}</Value></HeartRateBpm>`);
          }
          lines.push('          </Trackpoint>');
        }
        lines.push('        </Track>');
      }
      lines.push('      </Lap>');
    }

    const docName = parsed?.name ? String(parsed.name).trim() : '';
    if (docName) lines.push(`      <Notes>${escapeXml(docName)}</Notes>`);
    lines.push('    </Activity>');
  }

  lines.push('  </Activities>');

  const validWaypoints = (parsed?.waypoints || []).filter(isValidPoint);
  if (validWaypoints.length > 0) {
    const courseName = parsed?.name ? String(parsed.name).trim() : 'Course';
    lines.push('  <Courses>', '    <Course>');
    if (courseName) lines.push(`      <Name>${escapeXml(courseName)}</Name>`);
    for (const wpt of validWaypoints) {
      const wptName = wpt.name ? String(wpt.name).trim() : 'Waypoint';
      const wptIso = formatTime(wpt.time);
      const wptNotes = wpt.description ? String(wpt.description).trim() : '';
      lines.push('      <CoursePoint>');
      lines.push(`        <Name>${escapeXml(wptName)}</Name>`);
      if (wptIso) lines.push(`        <Time>${wptIso}</Time>`);
      lines.push(
        '        <Position>',
        `          <LatitudeDegrees>${formatCoord(wpt.lat)}</LatitudeDegrees>`,
        `          <LongitudeDegrees>${formatCoord(normalizeLon(wpt.lon))}</LongitudeDegrees>`,
        '        </Position>',
      );
      if (Number.isFinite(wpt.ele)) {
        lines.push(`        <AltitudeMeters>${formatEle(wpt.ele)}</AltitudeMeters>`);
      }
      lines.push('        <PointType>Generic</PointType>');
      if (wptNotes) lines.push(`        <Notes>${escapeXml(wptNotes)}</Notes>`);
      lines.push('      </CoursePoint>');
    }
    lines.push('    </Course>', '  </Courses>');
  }

  lines.push('</TrainingCenterDatabase>');
  return `${lines.join('\n')}\n`;
}

/**
 * Serializes a ParsedTrack to UTF-8 CSV (without BOM).
 * @param {ParsedTrack} parsed
 * @returns {string}
 */
export function serializeCsv(parsed) {
  const lines = ['seg,index,lat,lon,ele,time,hr,dist_m'];
  let flatSeg = 0;
  let cumulativeMeters = 0;

  for (const trk of collectTracks(parsed)) {
    for (const seg of trk.segments) {
      flatSeg += 1;
      for (let i = 0; i < seg.length; i += 1) {
        const pt = seg[i];
        if (i > 0) cumulativeMeters += distanceMeters(seg[i - 1], pt);
        const eleStr = Number.isFinite(pt.ele) ? formatEle(pt.ele) : '';
        const timeStr = formatTime(pt.time);
        const hrStr = typeof pt.heartRate === 'number' && isValidHeartRate(pt.heartRate)
          ? String(Math.round(pt.heartRate))
          : '';
        const distStr = formatEle(cumulativeMeters);
        lines.push(
          `${flatSeg},${i + 1},${formatCoord(pt.lat)},${formatCoord(normalizeLon(pt.lon))},${eleStr},${timeStr},${hrStr},${distStr}`,
        );
      }
    }
  }

  return `${lines.join('\n')}\n`;
}

/**
 * Dispatches serialization across supported export formats.
 * @param {ParsedTrack} parsed
 * @param {string} [format]
 * @param {{ creator?: string, watchFriendly?: boolean, includeImages?: boolean }} [options]
 * @returns {string}
 */
export function serializeTrack(parsed, format = 'gpx', options = {}) {
  const fmt = String(format || 'gpx').toLowerCase();
  if (fmt === 'gpx') return serializeGpx(parsed, options);
  if (fmt === 'kml' || fmt === 'kmz') return serializeKml(parsed, options);
  if (fmt === 'geojson') return serializeGeoJson(parsed);
  if (fmt === 'tcx') return serializeTcx(parsed);
  if (fmt === 'csv') return serializeCsv(parsed);
  throw new Error(`Unsupported export format: ${format}`);
}
