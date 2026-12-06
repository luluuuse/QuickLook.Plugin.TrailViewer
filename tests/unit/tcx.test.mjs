import test from 'node:test';
import assert from 'node:assert/strict';

Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: { languages: ['en-US'], language: 'en-US' },
});
globalThis.localStorage = {
  getItem: () => null,
  setItem: () => {},
};

// Lightweight XML DOMParser shim matching kml.test.mjs for Node unit tests.
function decodeXml(text) {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function parseSimpleXml(xmlText) {
  const tokenRe = /<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<\/([A-Za-z_][\w:.-]*)\s*>|<([A-Za-z_][\w:.-]*)((?:\s+[^<>]*?)?)(\/?)>|([^<]+)/g;
  const rootWrapper = { nodeType: 9, childNodes: [] };
  const stack = [rootWrapper];
  let match;
  while ((match = tokenRe.exec(xmlText))) {
    if (match[1]) {
      if (stack.length > 1) stack.pop();
    } else if (match[2]) {
      const fullName = match[2];
      const localName = fullName.includes(':') ? fullName.split(':')[1] : fullName;
      const attrs = new Map();
      const attrRe = /([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
      let am;
      while ((am = attrRe.exec(match[3] || ''))) {
        attrs.set(am[1], decodeXml(am[2] ?? am[3] ?? ''));
      }
      const node = {
        nodeType: 1,
        localName,
        childNodes: [],
        getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
        get textContent() {
          return this.childNodes.map((c) => c.textContent).join('');
        },
      };
      stack[stack.length - 1].childNodes.push(node);
      if (!match[4]) stack.push(node);
    } else if (match[5]) {
      stack[stack.length - 1].childNodes.push({
        nodeType: 3,
        textContent: decodeXml(match[5]),
      });
    }
  }
  const documentElement = rootWrapper.childNodes.find((n) => n.nodeType === 1) || null;
  return {
    documentElement,
    getElementsByTagName: () => [],
  };
}

globalThis.DOMParser = class {
  parseFromString(text) {
    return parseSimpleXml(text);
  }
};

const { parseTcx, TcxError } = await import('../../viewer/tcx.js');
const { serializeTcx } = await import('../../viewer/track-serializers.js');

test('parseTcx round-trips serializeTcx with elevation, timestamps, and heart rate', () => {
  const source = {
    name: 'Mogan Shan Tempo',
    activityType: 'running',
    tracks: [
      {
        name: 'Lap 1',
        segments: [[
          { lat: 30.6101, lon: 119.8602, ele: 320.5, time: new Date('2026-10-02T07:00:00Z'), heartRate: 138 },
          { lat: 30.6155, lon: 119.8654, ele: 445.0, time: new Date('2026-10-02T07:05:00Z'), heartRate: 156 },
        ]],
      },
    ],
    routes: [],
    waypoints: [],
  };

  const tcxXml = serializeTcx(source);
  const parsed = parseTcx(tcxXml);
  assert.equal(parsed.format, 'tcx');
  assert.equal(parsed.name, 'Mogan Shan Tempo');
  assert.equal(parsed.activityType, 'running');
  assert.equal(parsed.tracks.length, 1);
  assert.equal(parsed.tracks[0].segments[0].length, 2);
  assert.equal(parsed.tracks[0].segments[0][0].ele, 320.5);
  assert.equal(parsed.tracks[0].segments[0][1].heartRate, 156);
  assert.equal(parsed.tracks[0].segments[0][1].time.toISOString(), '2026-10-02T07:05:00.000Z');
});

test('parseTcx parses Courses and CoursePoints into tracks and waypoints', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
  <TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2">
    <Courses>
      <Course>
        <Name>Alpine Pass</Name>
        <Track>
          <Trackpoint>
            <Time>2026-07-10T08:00:00Z</Time>
            <Position><LatitudeDegrees>46.55</LatitudeDegrees><LongitudeDegrees>7.98</LongitudeDegrees></Position>
            <AltitudeMeters>1820.5</AltitudeMeters>
          </Trackpoint>
          <Trackpoint>
            <Time>2026-07-10T08:10:00Z</Time>
            <Position><LatitudeDegrees>46.56</LatitudeDegrees><LongitudeDegrees>7.99</LongitudeDegrees></Position>
            <AltitudeMeters>1950.0</AltitudeMeters>
          </Trackpoint>
        </Track>
        <CoursePoint>
          <Name>Water Spring</Name>
          <PointType>Water</PointType>
          <Notes>Cold spring</Notes>
          <Position><LatitudeDegrees>46.555</LatitudeDegrees><LongitudeDegrees>7.985</LongitudeDegrees></Position>
        </CoursePoint>
      </Course>
    </Courses>
  </TrainingCenterDatabase>`;

  const parsed = parseTcx(xml);
  assert.equal(parsed.name, 'Alpine Pass');
  assert.equal(parsed.tracks.length, 1);
  assert.equal(parsed.waypoints.length, 1);
  assert.equal(parsed.waypoints[0].name, 'Water Spring');
  assert.equal(parsed.waypoints[0].description, 'Cold spring');

  assert.throws(() => parseTcx('<TrainingCenterDatabase><Activities></Activities></TrainingCenterDatabase>'), TcxError);
});

test('parseTcx merges continuous Garmin Auto-Lap tracks into one segment and deduplicates boundary point', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
  <TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2">
    <Activities>
      <Activity Sport="Running">
        <Id>2026-10-03T08:00:00Z</Id>
        <Lap StartTime="2026-10-03T08:00:00Z">
          <Track>
            <Trackpoint>
              <Time>2026-10-03T08:00:00Z</Time>
              <Position><LatitudeDegrees>30.6100</LatitudeDegrees><LongitudeDegrees>119.8600</LongitudeDegrees></Position>
            </Trackpoint>
            <Trackpoint>
              <Time>2026-10-03T08:05:00Z</Time>
              <Position><LatitudeDegrees>30.6150</LatitudeDegrees><LongitudeDegrees>119.8600</LongitudeDegrees></Position>
            </Trackpoint>
          </Track>
        </Lap>
        <Lap StartTime="2026-10-03T08:05:00Z">
          <Track>
            <Trackpoint>
              <Time>2026-10-03T08:05:00Z</Time>
              <Position><LatitudeDegrees>30.6150</LatitudeDegrees><LongitudeDegrees>119.8600</LongitudeDegrees></Position>
            </Trackpoint>
            <Trackpoint>
              <Time>2026-10-03T08:10:00Z</Time>
              <Position><LatitudeDegrees>30.6200</LatitudeDegrees><LongitudeDegrees>119.8600</LongitudeDegrees></Position>
            </Trackpoint>
          </Track>
        </Lap>
        <Lap StartTime="2026-10-03T08:10:02Z">
          <Track>
            <Trackpoint>
              <Time>2026-10-03T08:10:02Z</Time>
              <Position><LatitudeDegrees>30.62005</LatitudeDegrees><LongitudeDegrees>119.8600</LongitudeDegrees></Position>
            </Trackpoint>
            <Trackpoint>
              <Time>2026-10-03T08:15:00Z</Time>
              <Position><LatitudeDegrees>30.6250</LatitudeDegrees><LongitudeDegrees>119.8600</LongitudeDegrees></Position>
            </Trackpoint>
          </Track>
        </Lap>
      </Activity>
    </Activities>
  </TrainingCenterDatabase>`;

  const parsed = parseTcx(xml);
  assert.equal(parsed.tracks.length, 1);
  assert.equal(parsed.tracks[0].segments.length, 1);
  // 2 + (2 - 1 deduped) + 2 = 5 points
  assert.equal(parsed.tracks[0].segments[0].length, 5);
});

test('parseTcx keeps separate segments when laps have a 10-minute rest gap', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
  <TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2">
    <Activities>
      <Activity Sport="Hiking">
        <Id>2026-10-03T09:00:00Z</Id>
        <Lap StartTime="2026-10-03T09:00:00Z">
          <Track>
            <Trackpoint>
              <Time>2026-10-03T09:00:00Z</Time>
              <Position><LatitudeDegrees>30.6100</LatitudeDegrees><LongitudeDegrees>119.8600</LongitudeDegrees></Position>
            </Trackpoint>
            <Trackpoint>
              <Time>2026-10-03T09:05:00Z</Time>
              <Position><LatitudeDegrees>30.6120</LatitudeDegrees><LongitudeDegrees>119.8600</LongitudeDegrees></Position>
            </Trackpoint>
          </Track>
        </Lap>
        <Lap StartTime="2026-10-03T09:15:00Z">
          <Track>
            <Trackpoint>
              <Time>2026-10-03T09:15:00Z</Time>
              <Position><LatitudeDegrees>30.6120</LatitudeDegrees><LongitudeDegrees>119.8600</LongitudeDegrees></Position>
            </Trackpoint>
            <Trackpoint>
              <Time>2026-10-03T09:20:00Z</Time>
              <Position><LatitudeDegrees>30.6140</LatitudeDegrees><LongitudeDegrees>119.8600</LongitudeDegrees></Position>
            </Trackpoint>
          </Track>
        </Lap>
      </Activity>
    </Activities>
  </TrainingCenterDatabase>`;

  const parsed = parseTcx(xml);
  assert.equal(parsed.tracks.length, 1);
  assert.equal(parsed.tracks[0].segments.length, 2);
});

test('serializeTcx preserves waypoints via Courses/CoursePoint and round-trips through parseTcx', () => {
  const source = {
    name: 'Gongga Ridge',
    activityType: 'hiking',
    tracks: [{
      name: 'Main',
      segments: [[
        { lat: 29.60, lon: 101.88, ele: 3800, time: new Date('2026-10-05T00:00:00Z') },
        { lat: 29.61, lon: 101.89, ele: 4120, time: new Date('2026-10-05T01:00:00Z') },
      ]],
    }],
    routes: [],
    waypoints: [
      {
        lat: 29.605,
        lon: 101.885,
        ele: 3980.5,
        time: new Date('2026-10-05T00:30:00Z'),
        name: 'Camp One',
        description: 'Flat meadow near stream',
      },
      {
        lat: 29.61,
        lon: 101.89,
        ele: 4120,
        name: 'Pass Summit',
      },
    ],
  };

  const tcxXml = serializeTcx(source);
  const parsed = parseTcx(tcxXml);
  assert.equal(parsed.tracks.length, 1);
  assert.equal(parsed.waypoints.length, 2);
  assert.equal(parsed.waypoints[0].name, 'Camp One');
  assert.equal(parsed.waypoints[0].description, 'Flat meadow near stream');
  assert.equal(parsed.waypoints[0].ele, 3980.5);
  assert.equal(parsed.waypoints[0].time.toISOString(), '2026-10-05T00:30:00.000Z');
  assert.equal(parsed.waypoints[1].name, 'Pass Summit');
});
