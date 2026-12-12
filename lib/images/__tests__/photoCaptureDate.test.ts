/** @jest-environment node */
import { captureDay, photoCaptureDate } from '../photoCaptureDate';
import { File as NodeFile } from 'node:buffer';

const today = '2026-12-12';
function exifBlock(stamp: string, tag = 0x9003) {
  const t = Buffer.alloc(64);
  t.write('II');
  t.writeUInt16LE(42, 2);
  t.writeUInt32LE(8, 4);
  t.writeUInt16LE(1, 8);
  t.writeUInt16LE(0x8769, 10);
  t.writeUInt16LE(4, 12);
  t.writeUInt32LE(1, 14);
  t.writeUInt32LE(26, 18);
  t.writeUInt16LE(1, 26);
  t.writeUInt16LE(tag, 28);
  t.writeUInt16LE(2, 30);
  t.writeUInt32LE(20, 32);
  t.writeUInt32LE(44, 36);
  t.write(stamp, 44);
  return Buffer.concat([Buffer.from([255, 225, 0, 72]), Buffer.from('Exif\0\0'), t]);
}
test.each([
  '2026:02:29 01:00:00',
  '2026:12:13 01:00:00',
  '2024:13:00',
  '0000:00:00 00:00:00',
  '2024:05:01 25:00:00',
  '',
  null,
])('ignores missing or impossible dates %s', (value) => {
  expect(captureDay(value, today)).toBeNull();
});
test('keeps the calendar date in the camera time zone', () => {
  expect(captureDay('2024-02-29T00:15:00+13:00', today)).toBe('2024-02-29');
  expect(captureDay('2024:02:29 23:59:00', today)).toBe('2024-02-29');
});
test('parses actual TIFF metadata in WebP and leaves malformed files undated', async () => {
  const t = exifBlock('2020:07:14 23:59:30').subarray(10);
  const header = Buffer.from('RIFF....WEBPEXIF....');
  header.writeUInt32LE(76, 4);
  header.writeUInt32LE(64, 16);
  const file = (bytes: Buffer) =>
    new NodeFile([bytes], 'photo.webp', {
      type: 'image/webp',
      lastModified: 1000000000000,
    }) as unknown as File;
  expect(await photoCaptureDate(file(Buffer.concat([header, t])), today)).toEqual({
    day: '2020-07-14',
    source: 'camera',
  });
  expect(await photoCaptureDate(file(header), today)).toBeNull();
});
