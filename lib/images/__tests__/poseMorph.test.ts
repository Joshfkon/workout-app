import { alignmentStyles, measureTorso } from '@/services/photoAlignment';
import { defaultPose, layoutTimeline, timeline } from '@/services/photoTimeline';
import type { ProgressPhoto } from '@/types/schema';
import { matchRows, warp } from '../poseMorph';

function sample(x: number, width: number, lean: number, nose = 0.17) {
  const pose = Array.from({ length: 33 }, () => ({ x, y: 0.5, visibility: 0 }));
  const point = (x: number, y: number) => ({ x, y, visibility: 1 });
  pose[0] = point(x, nose);
  pose[11] = point(x - width, 0.29);
  pose[12] = point(x + width, 0.29);
  pose[23] = point(x + lean - 0.11, 0.58);
  pose[24] = point(x + lean + 0.11, 0.58);
  return measureTorso([pose], 1)!;
}

test('protects headroom when filling every corner would cut into the head', () => {
  const tight = sample(0.44, 0.14, 0.03, 0.12);
  const other = sample(0.52, 0.21, -0.02);
  const [crop, second] = alignmentStyles([tight, other])!;
  expect(crop!.backdrop).toBe(true);
  expect(crop!.points[0].y).toBeGreaterThan(0.1);
  expect(parseFloat(crop!.height) * tight.length).toBeCloseTo(parseFloat(second!.height) * other.length);
});

test('rotated photos fill all corners and share a vertical torso axis', () => {
  const samples = [sample(0.44, 0.14, 0.03), sample(0.52, 0.21, -0.02)];
  const styles = alignmentStyles(samples)!;
  styles.forEach((crop, i) => {
    const { x, y, tilt } = samples[i];
    const w = (parseFloat(crop!.width) * 0.75) / 100,
      h = parseFloat(crop!.height) / 100;
    expect(crop!.backdrop).toBe(false);
    for (const u of [-0.375, 0.375])
      for (const v of [-0.45, 0.55]) {
        const sx = x + (Math.cos(tilt) * u + Math.sin(tilt) * v) / w;
        const sy = y + (-Math.sin(tilt) * u + Math.cos(tilt) * v) / h;
        expect(Math.min(sx, sy, 1 - sx, 1 - sy)).toBeGreaterThan(0);
      }
    const p = crop!.points;
    expect((p[11].x + p[12].x) / 2).toBeCloseTo(0.5);
    expect((p[23].x + p[24].x) / 2).toBeCloseTo(0.5);
    expect(p[25]).toBeUndefined();
  });
});

test('intermediate shoulders move to a shared width with no gaps, endpoints are unchanged', () => {
  const [a, b] = alignmentStyles([sample(0.5, 0.14, 0), sample(0.5, 0.2, 0)])!;
  expect(matchRows(null, b)).toEqual([]);
  const rows = matchRows(a, b);
  expect(rows).toHaveLength(5);
  const image = { width: 300, height: 400 } as HTMLCanvasElement;
  const drawImage = jest.fn();
  const ctx = { drawImage } as unknown as CanvasRenderingContext2D;
  warp(ctx, image, 0, rows, 'a', 0);
  expect(drawImage.mock.calls).toEqual([[image, 0, 0]]);
  drawImage.mockClear();
  warp(ctx, image, 0, rows, 'a', 0.5);
  const source = drawImage.mock.calls;
  drawImage.mockClear();
  warp(ctx, image, 0, rows, 'b', 0.5);
  const target = drawImage.mock.calls;
  expect(source.map((c) => c.slice(5))).toEqual(target.map((c) => c.slice(5)));
  expect(source.some((c, i) => Math.abs(c[3] - target[i][3]) > 10 && Math.abs(c[3] - c[7]) > 4)).toBe(true);
  let y = 0;
  for (let i = 0; i < source.length; i += 3) {
    const [left, center, right] = source.slice(i, i + 3);
    expect(left[6]).toBe(y);
    expect(left[5]).toBe(0);
    expect(left[7]).toBe(center[5]);
    expect(center[5] + center[7]).toBe(right[5]);
    expect(right[5] + right[7]).toBe(image.width);
    y += left[8];
  }
  expect(y).toBe(image.height);
});

test('a missing view keeps its slot without shifting the remaining photos', () => {
  const photos = ['Front', 'Side', 'Side'].map(
    (notes, i) =>
      ({ id: String(i), notes, photoDate: i < 2 ? '2026-01-01' : '2026-01-02' }) as ProgressPhoto,
  );
  const frames = timeline(photos, { '0': 'a', '1': 'b', '2': 'c' }, {}, {}, 'Together');
  const slots = layoutTimeline(frames);
  expect(slots[1].map((p) => [p.view, p.missing])).toEqual([
    ['Front', true],
    ['Side', false],
  ]);
  expect(slots[1][1].url).toBe('c');
});

test('mixed views start on a repeatable pose and respect manual corrections', () => {
  const photos = ['Front', 'Side', 'Back', 'Front'].map(
    (notes, id) => ({ id: String(id), notes }) as ProgressPhoto,
  );
  expect(defaultPose(photos, {})).toBe('Front');
  expect(defaultPose(photos, { '0': 'Back' })).toBe('Back');
  expect(defaultPose(photos.slice(0, 3), {})).toBe('All');
});
