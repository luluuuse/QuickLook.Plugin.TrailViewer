import assert from 'node:assert/strict';
import test from 'node:test';
import zlib from 'node:zlib';

import {
  extractKmz,
  isZipBytes,
  normalizeKmzEntryPath,
  resolveKmzWaypointImages,
} from '../../viewer/kmz-browser.js';

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      crc = (crc & 1) ? (0xedb88320 ^ (crc >>> 1)) : (crc >>> 1);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildTestZip(entries) {
  const localParts = [];
  const cdParts = [];
  let offset = 0;
  for (const { name, data, deflate = false } of entries) {
    const nameBytes = Buffer.from(name, 'utf8');
    const raw = Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf8');
    const payload = deflate ? zlib.deflateRawSync(raw) : raw;
    const method = deflate ? 8 : 0;
    const crc = crc32(raw);

    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(0x0800, 6);
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(payload.length, 18);
    lfh.writeUInt32LE(raw.length, 22);
    lfh.writeUInt16LE(nameBytes.length, 26);
    localParts.push(lfh, nameBytes, payload);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0x0800, 8);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(payload.length, 20);
    cd.writeUInt32LE(raw.length, 24);
    cd.writeUInt16LE(nameBytes.length, 28);
    cd.writeUInt32LE(offset, 42);
    cdParts.push(cd, nameBytes);

    offset += 30 + nameBytes.length + payload.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return new Uint8Array(Buffer.concat([...localParts, cdBuf, eocd]));
}

test('isZipBytes and normalizeKmzEntryPath validate signatures and block traversal', () => {
  assert.equal(isZipBytes(new Uint8Array([0x50, 0x4b, 0x03, 0x04, ...new Array(20).fill(0)])), true);
  assert.equal(isZipBytes(new TextEncoder().encode('<kml/>')), false);
  assert.equal(normalizeKmzEntryPath('./files\\pic 1.jpg'), 'files/pic 1.jpg');
  assert.equal(normalizeKmzEntryPath('../secret.jpg'), '');
});

test('extractKmz handles deflate KML and embedded photos and resolves waypoint images', async () => {
  const kml = '<?xml version="1.0"?><kml><Document><name>Demo</name></Document></kml>';
  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const kmz = buildTestZip([
    { name: 'doc.kml', data: kml, deflate: true },
    { name: 'files/summit.png', data: pngBytes, deflate: false },
  ]);

  const { kmlText, kmlEntry, embeddedImages } = await extractKmz(kmz);
  assert.equal(kmlEntry, 'doc.kml');
  assert.equal(kmlText, kml);
  assert.ok(embeddedImages.has('files/summit.png'));

  const parsed = {
    waypoints: [
      { name: 'Peak', images: ['files/summit.png', 'https://example.com/a.jpg'] },
    ],
  };
  resolveKmzWaypointImages(parsed, embeddedImages);
  assert.ok(parsed.waypoints[0].images[0].startsWith('data:image/png;base64,')
    || parsed.waypoints[0].images[0].startsWith('blob:'));
  assert.equal(parsed.waypoints[0].images[1], 'https://example.com/a.jpg');
});

test('extractKmz rejects archives without KML and truncated files', async () => {
  const noKml = buildTestZip([{ name: 'readme.txt', data: 'hello' }]);
  await assert.rejects(() => extractKmz(noKml), /kmz_no_kml/);

  const truncated = new Uint8Array([0x50, 0x4b, 0x03, 0x04, ...new Array(30).fill(0)]);
  await assert.rejects(() => extractKmz(truncated), /truncated|corrupt/i);
});
