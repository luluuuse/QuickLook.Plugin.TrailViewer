import assert from 'node:assert/strict';
import test from 'node:test';

Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: { languages: ['en-US'], language: 'en-US' },
});
globalThis.localStorage = {
  getItem: () => null,
  setItem: () => {},
};

function decodeXmlEntities(text) {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function parseAttributes(raw) {
  const attrs = new Map();
  const re = /([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match;
  while ((match = re.exec(raw))) {
    attrs.set(match[1], decodeXmlEntities(match[2] ?? match[3] ?? ''));
  }
  return attrs;
}

function createXmlElement(tagName, attrs) {
  const colon = tagName.indexOf(':');
  return {
    tagName,
    localName: colon >= 0 ? tagName.slice(colon + 1) : tagName,
    attrs,
    children: [],
    textParts: [],
    get id() {
      return this.attrs.get('id') || '';
    },
    get textContent() {
      return this.textParts.join('');
    },
    hasAttribute(name) {
      return this.attrs.has(name);
    },
    getAttribute(name) {
      return this.attrs.has(name) ? this.attrs.get(name) : null;
    },
    getElementsByTagName(name) {
      const matches = [];
      const visit = (node) => {
        for (const child of node.children) {
          if (name === '*' || child.tagName === name || child.localName === name) matches.push(child);
          visit(child);
        }
      };
      visit(this);
      return matches;
    },
    querySelector(selector) {
      if (selector !== 'div') return null;
      return this.getElementsByTagName('div')[0] || null;
    },
  };
}

function parseXmlMock(xmlText) {
  const text = String(xmlText || '');
  const rootWrapper = createXmlElement('#document', new Map());
  const stack = [rootWrapper];
  let index = 0;
  let malformed = null;

  while (index < text.length) {
    const lt = text.indexOf('<', index);
    if (lt < 0) {
      const trailing = text.slice(index).trim();
      if (trailing && stack.length > 1) {
        const decoded = decodeXmlEntities(trailing);
        for (const node of stack.slice(1)) node.textParts.push(decoded);
      }
      break;
    }
    if (lt > index) {
      const chunk = text.slice(index, lt);
      if (stack.length > 1) {
        const decoded = decodeXmlEntities(chunk);
        for (const node of stack.slice(1)) node.textParts.push(decoded);
      }
    }
    if (text.startsWith('<?', lt)) {
      const end = text.indexOf('?>', lt + 2);
      if (end < 0) { malformed = 'unterminated processing instruction'; break; }
      index = end + 2;
      continue;
    }
    if (text.startsWith('<!--', lt)) {
      const end = text.indexOf('-->', lt + 4);
      if (end < 0) { malformed = 'unterminated comment'; break; }
      index = end + 3;
      continue;
    }
    if (text.startsWith('<![CDATA[', lt)) {
      const end = text.indexOf(']]>', lt + 9);
      if (end < 0) { malformed = 'unterminated CDATA'; break; }
      const cdata = text.slice(lt + 9, end);
      for (const node of stack.slice(1)) node.textParts.push(cdata);
      index = end + 3;
      continue;
    }
    const gt = text.indexOf('>', lt + 1);
    if (gt < 0) { malformed = 'unclosed tag'; break; }
    const rawTag = text.slice(lt + 1, gt).trim();
    if (rawTag.startsWith('/')) {
      const closeName = rawTag.slice(1).trim();
      const top = stack.pop();
      if (!top || top.tagName !== closeName) { malformed = `mismatched closing tag </${closeName}>`; break; }
    } else {
      const selfClosing = rawTag.endsWith('/');
      const body = selfClosing ? rawTag.slice(0, -1).trim() : rawTag;
      const space = body.search(/\s/);
      const name = space < 0 ? body : body.slice(0, space);
      const attrs = space < 0 ? new Map() : parseAttributes(body.slice(space + 1));
      const el = createXmlElement(name, attrs);
      stack[stack.length - 1].children.push(el);
      if (!selfClosing) stack.push(el);
    }
    index = gt + 1;
  }

  if (stack.length !== 1 || rootWrapper.children.length !== 1) {
    malformed = malformed || 'unexpected end of document';
  }
  if (malformed) {
    const errDoc = createXmlElement('#document', new Map());
    const parsererror = createXmlElement('parsererror', new Map());
    const div = createXmlElement('div', new Map());
    div.textParts.push(malformed);
    parsererror.children.push(div);
    parsererror.textParts.push(malformed);
    errDoc.children.push(parsererror);
    return {
      documentElement: parsererror,
      getElementsByTagName: (tag) => (tag === 'parsererror' ? [parsererror] : errDoc.getElementsByTagName(tag)),
    };
  }
  return {
    documentElement: rootWrapper.children[0],
    getElementsByTagName: (tag) => rootWrapper.getElementsByTagName(tag),
  };
}

globalThis.DOMParser = class MockDOMParser {
  parseFromString(text) {
    return parseXmlMock(text);
  }
};

const { GpxError } = await import('../../viewer/gpx.js');
const { KmlError, parseKml } = await import('../../viewer/kml.js');

test('parseKml reads LineString, Polygon holes, gx:Track alignment and sanitizes photo links', () => {
  const xml = `<?xml version="1.0" encoding="utf-8"?>
  <kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2">
    <Document>
      <name>Canyon Survey</name>
      <Placemark>
        <name>Track</name>
        <LineString><coordinates>114.3,30.5,120 114.31,30.51,140</coordinates></LineString>
      </Placemark>
      <Placemark>
        <name>Timed gx</name>
        <gx:Track>
          <when>2026-01-01T08:00:00Z</when>
          <when>2026-01-01T08:01:00Z</when>
          <when>2026-01-01T08:02:00Z</when>
          <gx:coord>114.30 30.50 100</gx:coord>
          <gx:coord>bad 999 0</gx:coord>
          <gx:coord>114.32 30.52 150</gx:coord>
        </gx:Track>
      </Placemark>
      <Placemark>
        <name>Zone</name>
        <Polygon>
          <outerBoundaryIs><LinearRing><coordinates>114,30 114.1,30 114.1,30.1 114,30</coordinates></LinearRing></outerBoundaryIs>
          <innerBoundaryIs><LinearRing><coordinates>114.02,30.02 114.04,30.02 114.04,30.04 114.02,30.02</coordinates></LinearRing></innerBoundaryIs>
        </Polygon>
      </Placemark>
      <Placemark>
        <name>Start duplicate</name>
        <Point><coordinates>114.300001,30.500001,10</coordinates></Point>
      </Placemark>
      <Placemark>
        <name>Photo Stop</name>
        <description><![CDATA[
          <p>Lookout &nbsp;<b>ridge</b></p>
          <img src="https://example.com/a.jpg?w=1&amp;h=2" />
          <img src="javascript:alert(1)" />
          <img src="file:///C:/secret.png" />
          <img src="data:text/html;base64,PHNjcmlwdD4=" />
          <img src="photos/local.jpg" />
          <img src="data:image/png;base64,AAAA" />
          <img src="https://example.com/a.jpg?w=1&amp;h=2" />
        ]]></description>
        <Point><coordinates>114.300002,30.500002,10</coordinates></Point>
      </Placemark>
    </Document>
  </kml>`;

  const kml = parseKml(xml);
  assert.equal(kml.name, 'Canyon Survey');
  assert.equal(kml.network, false);
  assert.equal(kml.tracks.length, 2);
  assert.equal(kml.tracks[0].segments[0].length, 2);
  assert.deepEqual(kml.tracks[1].segments[0].map((p) => p.time.toISOString()), [
    '2026-01-01T08:00:00.000Z',
    '2026-01-01T08:02:00.000Z',
  ]);
  assert.equal(kml.areas.length, 1);
  assert.equal(kml.areas[0].rings.length, 2);
  assert.equal(kml.waypoints.length, 1);
  assert.equal(kml.waypoints[0].name, 'Photo Stop');
  assert.equal(kml.waypoints[0].description, 'Lookout ridge');
  assert.deepEqual(kml.waypoints[0].images, [
    'https://example.com/a.jpg?w=1&h=2',
    'photos/local.jpg',
    'data:image/png;base64,AAAA',
  ]);
});

test('parseKml detects route networks, strips network time/ele and reads TwoBulu totals', () => {
  const xml = `<kml>
    <Document>
      <ExtendedData>
        <Data name="segment_count"><value>25</value></Data>
        <Data name="duration_seconds"><value>0</value></Data>
        <Data name="distance_meters"><value>150000</value></Data>
        <Data name="TimeUsed"><value>3600000</value></Data>
        <Data name="PauseTime"><value>600000</value></Data>
      </ExtendedData>
      <Placemark>
        <gx:Track>
          <when>2026-01-01T08:00:00Z</when>
          <gx:coord>114.3 30.5 220</gx:coord>
        </gx:Track>
      </Placemark>
    </Document>
  </kml>`;

  const kml = parseKml(xml);
  assert.equal(kml.network, true);
  assert.equal(kml.timeUsedSeconds, 3600);
  assert.equal(kml.pauseSeconds, 600);
  assert.equal(kml.tracks[0].segments[0][0].time, undefined);
  assert.equal(kml.tracks[0].segments[0][0].ele, undefined);
});

test('parseKml rejects malformed XML with GpxError and non-kml roots with KmlError', () => {
  assert.throws(() => parseKml('<kml><Document></kml>'), GpxError);
  assert.throws(() => parseKml('<gpx></gpx>'), KmlError);
});

test('parseKml strips app telemetry boilerplate, backfills missing times and ranks real notes above boilerplate', () => {
  const xml = `<?xml version="1.0" encoding="utf-8"?>
  <kml xmlns="http://www.opengis.net/kml/2.2">
    <Document>
      <Placemark>
        <name>Track With Description</name>
        <description><![CDATA[<div>轨迹简介：龙少太连穿</div>]]></description>
        <LineString><coordinates>114.3,30.5,500 114.31,30.51,520</coordinates></LineString>
      </Placemark>
      <Placemark>
        <name>Telemetry ExtendedData</name>
        <description><![CDATA[<div>经度：114.300000</div><div>纬度：30.500000</div><div>海拔：500.0</div><div>时间：2026-10-03 08:00:00</div>]]></description>
        <ExtendedData>
          <Data name="Time"><value>1791001462631</value></Data>
        </ExtendedData>
        <Point><coordinates>114.3,30.5,500</coordinates></Point>
      </Placemark>
      <Placemark>
        <name>Telemetry Description Time</name>
        <description><![CDATA[<div>经度：114.310000</div><div>纬度：30.510000</div><div>海拔：520.0</div><div>时间：2026-10-03 12:24:22</div>]]></description>
        <Point><coordinates>114.31,30.51,520</coordinates></Point>
      </Placemark>
      <Placemark>
        <name>TimeStamp Wins</name>
        <description><![CDATA[<div>经度：114.320000</div><div>纬度：30.520000</div><div>时间：2026-10-03 09:00:00</div>]]></description>
        <TimeStamp><when>2026-10-03T01:00:00Z</when></TimeStamp>
        <ExtendedData><Data name="Time"><value>1791001462631</value></Data></ExtendedData>
        <Point><coordinates>114.32,30.52,530</coordinates></Point>
      </Placemark>
      <Placemark>
        <name>Mixed Photo Note</name>
        <description><![CDATA[<div><img src="https://example.com/spot.jpg" />Steep descent ahead</div></br><div>经度：114.330000</div><div>纬度：30.530000</div><div>海拔：600.0</div><div>时间：2026-10-03 10:30:00</div>]]></description>
        <Point><coordinates>114.33,30.53,600</coordinates></Point>
      </Placemark>
      <Placemark>
        <name>Boilerplate Duplicate</name>
        <description><![CDATA[<div>经度：114.340000</div><div>纬度：30.540000</div>]]></description>
        <Point><coordinates>114.34,30.54,610</coordinates></Point>
      </Placemark>
      <Placemark>
        <name>Real Note Duplicate</name>
        <description>Camp flat near stream</description>
        <Point><coordinates>114.340001,30.540001,610</coordinates></Point>
      </Placemark>
    </Document>
  </kml>`;

  const kml = parseKml(xml);
  assert.equal(kml.waypoints.length, 5);

  const ext = kml.waypoints[0];
  assert.equal(ext.description, undefined);
  assert.equal(ext.insightText, undefined);
  assert.equal(ext.time?.toISOString(), new Date(1791001462631).toISOString());

  const descTime = kml.waypoints[1];
  assert.equal(descTime.description, undefined);
  assert.equal(descTime.time?.toISOString(), '2026-10-03T04:24:22.000Z');

  const tsWins = kml.waypoints[2];
  assert.equal(tsWins.description, undefined);
  assert.equal(tsWins.time?.toISOString(), '2026-10-03T01:00:00.000Z');

  const mixed = kml.waypoints[3];
  assert.equal(mixed.description, 'Steep descent ahead');
  assert.deepEqual(mixed.images, ['https://example.com/spot.jpg']);
  assert.equal(mixed.time?.toISOString(), '2026-10-03T02:30:00.000Z');

  const deduped = kml.waypoints[4];
  assert.equal(deduped.name, 'Real Note Duplicate');
  assert.equal(deduped.description, 'Camp flat near stream');
});

test('parseKml does not backfill waypoint time on route networks', () => {
  const xml = `<kml>
    <Document>
      <ExtendedData>
        <Data name="segment_count"><value>25</value></Data>
        <Data name="duration_seconds"><value>0</value></Data>
        <Data name="distance_meters"><value>150000</value></Data>
      </ExtendedData>
      <Placemark>
        <name>Network Point</name>
        <description><![CDATA[<div>经度：114.300000</div><div>纬度：30.500000</div><div>时间：2026-10-03 12:00:00</div>]]></description>
        <ExtendedData><Data name="Time"><value>1791001462631</value></Data></ExtendedData>
        <Point><coordinates>114.3,30.5,500</coordinates></Point>
      </Placemark>
    </Document>
  </kml>`;

  const kml = parseKml(xml);
  assert.equal(kml.network, true);
  assert.equal(kml.waypoints[0].time, undefined);
  assert.equal(kml.waypoints[0].description, undefined);
});

test('parseKml preserves paragraph line breaks in document description', () => {
  const xml = `<?xml version="1.0" encoding="utf-8"?>
  <kml xmlns="http://www.opengis.net/kml/2.2">
    <Document>
      <name>Ridge</name>
      <description><![CDATA[<p>Line 1</p><p>Line 2<br/>Line 3</p>]]></description>
      <Placemark><LineString><coordinates>114.3,30.5 114.31,30.51</coordinates></LineString></Placemark>
    </Document>
  </kml>`;
  const kml = parseKml(xml);
  assert.equal(kml.description, 'Line 1\nLine 2\nLine 3');
});

test('parseKml handles real-world Placemarks with descriptions on tracks, polygons, MultiGeometry, and missing child nodes', () => {
  const xml = `<?xml version="1.0" encoding="utf-8"?>
  <kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2">
    <Document>
      <Folder>
        <name>Real App Export</name>
        <Placemark>
          <name>Line Track</name>
          <description><![CDATA[<div>总里程：18.5km</div><div>备注：龙少太连穿</div>]]></description>
          <LineString><coordinates>114.3,30.5,500 114.31,30.51,520</coordinates></LineString>
        </Placemark>
        <Placemark>
          <name>Gx Track</name>
          <description>Recorded with watch</description>
          <gx:Track>
            <when>2026-10-03T01:00:00Z</when>
            <when>2026-10-03T01:05:00Z</when>
            <gx:coord>114.32 30.52 540</gx:coord>
            <gx:coord>114.33 30.53 560</gx:coord>
          </gx:Track>
        </Placemark>
        <Placemark>
          <name>MultiGeom</name>
          <description>Combined track and camp</description>
          <MultiGeometry>
            <LineString><coordinates>114.34,30.54,580 114.35,30.55,600</coordinates></LineString>
            <Point><coordinates>114.35,30.55,600</coordinates></Point>
          </MultiGeometry>
        </Placemark>
        <Placemark>
          <name>Area With Desc</name>
          <description>Protected reserve</description>
          <Polygon><outerBoundaryIs><LinearRing><coordinates>114.3,30.5 114.31,30.5 114.31,30.51 114.3,30.5</coordinates></LinearRing></outerBoundaryIs></Polygon>
        </Placemark>
        <Placemark>
          <name>Empty Geometry</name>
          <description>Orphan note</description>
        </Placemark>
      </Folder>
    </Document>
  </kml>`;

  const kml = parseKml(xml);
  assert.equal(kml.tracks.length, 3);
  assert.equal(kml.areas.length, 1);
  assert.equal(kml.waypoints.length, 1);

  // Mutation resilience: stripping any single XML element must never throw an unhandled TypeError.
  const tagsToDrop = [
    /<Point>[\s\S]*?<\/Point>/,
    /<LineString>[\s\S]*?<\/LineString>/,
    /<gx:Track>[\s\S]*?<\/gx:Track>/,
    /<Polygon>[\s\S]*?<\/Polygon>/,
    /<coordinates>[\s\S]*?<\/coordinates>/,
    /<description>[\s\S]*?<\/description>/,
  ];
  for (const pattern of tagsToDrop) {
    const mutated = xml.replace(pattern, '');
    try {
      parseKml(mutated);
    } catch (err) {
      assert.equal(err?.name, 'KmlError', `unexpected non-KmlError: ${err}`);
    }
  }
});

test('parseKml rejects protocol-relative // image URLs while preserving safe relative and explicit http(s)/data URLs', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
  <kml xmlns="http://www.opengis.net/kml/2.2">
    <Document>
      <Placemark>
        <name>Image Safety</name>
        <description><![CDATA[
          <img src="//evil.example.com/tracker.png"/>
          <img src="/local/root-photo.jpg"/>
          <img src="photos/camp.jpg"/>
          <img src="https://example.com/summit.png"/>
          <img src="data:image/png;base64,AA=="/>
          <img src="javascript:alert(1)"/>
        ]]></description>
        <Point><coordinates>114.3,30.5,500</coordinates></Point>
      </Placemark>
    </Document>
  </kml>`;

  const kml = parseKml(xml);
  assert.deepEqual(kml.waypoints[0].images, [
    '/local/root-photo.jpg',
    'photos/camp.jpg',
    'https://example.com/summit.png',
    'data:image/png;base64,AA==',
  ]);
});

test('parseKml rejects blank coordinate fields instead of coercing them to zero', () => {
  const kml = parseKml(`<kml xmlns="http://www.opengis.net/kml/2.2">
    <Document><Placemark><LineString>
      <coordinates>,30 114, 114.3,30.5,100</coordinates>
    </LineString></Placemark></Document>
  </kml>`);
  assert.equal(kml.tracks[0].segments[0].length, 1);
  assert.equal(kml.tracks[0].segments[0][0].lon, 114.3);
});

test('parseKml drops plain HTTP and SVG data URIs to match CSP', () => {
  const kml = parseKml(`<kml xmlns="http://www.opengis.net/kml/2.2">
    <Document><Placemark>
      <description><![CDATA[
        <img src="http://insecure.example.com/a.jpg" />
        <img src="data:image/svg+xml;base64,PHN2Zy8+" />
        <img src="https://secure.example.com/b.webp" />
        <img src="data:image/jpeg;base64,/9j/4AAQ" />
      ]]></description>
      <Point><coordinates>114.3,30.5,500</coordinates></Point>
    </Placemark></Document>
  </kml>`);
  assert.deepEqual(kml.waypoints[0].images, [
    'https://secure.example.com/b.webp',
    'data:image/jpeg;base64,/9j/4AAQ',
  ]);
});
