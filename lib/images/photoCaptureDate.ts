/** Preserve the calendar day on the camera, even for a photo taken abroad.
 * File modification times, export dates and EXIF ModifyDate are not capture dates.
 */
export function captureDay(raw: unknown, today: string): string | null {
  if (typeof raw !== 'string') return null;
  const match =
    /^(\d{4})([:-])(\d{2})\2(\d{2})(?:[ T](?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d\d:?\d\d)?)?$/.exec(
      raw.trim(),
    );
  if (!match) return null;
  const day = match[1] + '-' + match[3] + '-' + match[4];
  if (day < '0001-01-01' || day > today) return null;
  const date = new Date(day + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day ? day : null;
}

// WebP stores TIFF in a RIFF chunk. Skip compressed pixel data without loading it.
async function webpExif(file: Blob) {
  const label = async (at: number) => file.slice(at, at + 4).text();
  if ((await label(0)) !== 'RIFF' || (await label(8)) !== 'WEBP') return null;
  let pos = 12;
  for (let i = 0; i < 256 && pos + 8 <= file.size; i++) {
    const size = new DataView(await file.slice(pos + 4, pos + 8).arrayBuffer()).getUint32(0, true);
    const start = pos + 8;
    if (start + size > file.size) return null;
    if ((await label(pos)) === 'EXIF') {
      if (size > 4 * 1024 * 1024) return null;
      const offset = (await label(start)) === 'Exif' ? 6 : 0;
      return file.slice(start + offset, start + size).arrayBuffer();
    }
    pos = start + size + (size % 2);
  }
  return null;
}

export async function photoCaptureDate(file: File, today: string) {
  try {
    const { parse } = await import('exifr');
    const payload = file.type === 'image/webp' ? await webpExif(file) : file;
    if (!payload) return null;
    const tags = await parse(payload, {
      pick: ['DateTimeOriginal', 'CreateDate'],
      gps: false,
      reviveValues: false,
    });
    const original = captureDay(tags?.DateTimeOriginal, today);
    if (original) return { day: original, source: 'camera' as const };
    // Digitization time may differ for scans. Surface it as a suggestion.
    const created = captureDay(tags?.CreateDate, today);
    return created ? { day: created, source: 'created' as const } : null;
  } catch {
    return null;
  }
}
export function dateHint(source?: string) {
  if (source === 'camera') return 'Date taken from the photo. You can change it.';
  if (source === 'created') return 'Only a creation date was available. Check it before saving.';
  return 'No usable date found. Choose the day this photo was taken.';
}
