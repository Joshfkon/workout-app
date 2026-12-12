import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

interface Report {
  month: string;
  facts: string[][];
  coverage: string;
  progress: string[];
  matched: string[];
  tips: string[];
  images: { day: string; url: string }[];
  since: string;
}
export async function createReport(r: Report) {
  const doc = await PDFDocument.create();
  const normal = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.07, 0.12, 0.21),
    teal = rgb(0.03, 0.43, 0.4);
  let page = doc.addPage([595, 842]),
    y = 788;
  const space = (h: number) => {
    if (y < h + 46) {
      page = doc.addPage([595, 842]);
      y = 788;
    }
  };
  const line = (text: string, heading = false) => {
    const font = heading ? bold : normal,
      size = heading ? 15 : 11;
    const words = text.replace(/[^\x20-\x7e·]/g, '-').split(' ');
    let value = '';
    const write = () => {
      space(21);
      page.drawText(value, { x: 40, y, size, font, color: heading ? teal : ink });
      y -= 20;
    };
    for (const word of words) {
      for (const c of (value ? ' ' : '') + word) {
        if (font.widthOfTextAtSize(value + c, size) > 509) {
          write();
          value = '';
        }
        value += c;
      }
    }
    write();
  };
  page.drawRectangle({ x: 0, y: 730, width: 595, height: 112, color: ink });
  page.drawText('HYPERTRACK     /     MONTHLY REPORT', {
    x: 40,
    y: 800,
    size: 11,
    font: bold,
    color: rgb(0.5, 0.93, 0.85),
  });
  page.drawText(r.month, { x: 40, y: 755, size: 32, font: bold, color: rgb(1, 1, 1) });
  y = 688;
  r.facts.forEach(([k, v], i) => {
    const x = 40 + (i % 3) * 175,
      top = y - Math.floor(i / 3) * 58;
    page.drawText(v.replace('—', '-'), { x, y: top, font: bold, size: 21, color: ink });
    page.drawText(k, { x, y: top - 17, font: normal, size: 10, color: teal });
  });
  y -= 108;
  line(r.coverage);
  if (r.images.length) {
    const row = y - 202;
    for (const [i, p] of Array.from(r.images.entries())) {
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.src = p.url;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.height = 760;
      canvas.width = Math.round((760 * image.naturalWidth) / image.naturalHeight);
      canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
      const photo = await doc.embedJpg(canvas.toDataURL('image/jpeg', 0.86));
      page.drawImage(photo, { x: 40 + i * 256, y: row, ...photo.scaleToFit(240, 190) });
      page.drawText(p.day, { x: 40 + i * 256, y: row - 14, font: normal, size: 10, color: ink });
    }
    y = row - 32;
  }
  for (const [heading, items] of [
    ['Measurements and load records since ' + r.since, r.progress],
    ['Matched lifts · four weeks ending in this month', r.matched],
    ['Next steps', r.tips],
  ] as const) {
    if (!items.length) continue;
    y -= 12;
    space(48);
    line(heading, true);
    items.forEach((t) => line(t));
  }
  y -= 15;
  line(
    'Training estimates only. Compare like-for-like sessions. Performance cannot measure muscle growth.',
  );
  return new Blob([new Uint8Array(await doc.save())], { type: 'application/pdf' });
}
