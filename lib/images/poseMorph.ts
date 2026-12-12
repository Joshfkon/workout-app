import type { Crop } from '@/services/photoTimeline';

type Row = { y: number; left: number; right: number };
type Pair = { a: Row; b: Row };
const top = { y: 0, left: 0.3, right: 0.7 };
const bottom = { ...top, y: 1 };

function row(crop: NonNullable<Crop>, i: number, j: number): Row | null {
  const p = crop.points[i],
    q = crop.points[j];
  if (!p || !q) return null;
  const center = (p.x + q.x) / 2;
  const half = Math.max(0.085, Math.abs(p.x - q.x) / 2);
  const y = (p.y + q.y) / 2;
  if (center - half < 0.05 || center + half > 0.95 || y < 0.04 || y > 0.96) return null;
  return { y, left: center - half, right: center + half };
}

// Match horizontal slices through the face, shoulders, hips and knees.
// Skip unreliable matches and keep both axes monotonic so no strip folds.
export function matchRows(from: Crop, to: Crop): Pair[] {
  if (!from || !to) return [];
  const rows: Pair[] = [{ a: top, b: top }];
  for (const [i, j] of [
    [0, 0],
    [11, 12],
    [23, 24],
    [25, 26],
  ]) {
    const a = row(from, i, j),
      b = row(to, i, j);
    const prev = rows[rows.length - 1];
    if (!a || !b || a.y - prev.a.y < 0.04 || b.y - prev.b.y < 0.04) continue;
    if (
      Math.abs(a.y - b.y) > 0.08 ||
      Math.abs(a.left - b.left) > 0.12 ||
      Math.abs(a.right - b.right) > 0.12
    )
      continue;
    rows.push({ a, b });
  }
  if (rows.length < 3) return [];
  rows.push({ a: bottom, b: bottom });
  return rows;
}

function mix(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

// Both images are resampled into the same intermediate shape. Split each
// strip at the two body landmarks, leaving the four outer edges pinned.
// Round only destination edges, shared by both layers, to avoid seams.
export function warp(
  ctx: CanvasRenderingContext2D,
  image: HTMLCanvasElement,
  x: number,
  rows: Pair[],
  side: 'a' | 'b',
  t: number,
) {
  const { width: w, height: h } = image;
  if (!rows.length || t === 0 || t === 1) {
    ctx.drawImage(image, x, 0);
    return;
  }
  for (let i = 1; i < rows.length; i++) {
    const start = rows[i - 1],
      end = rows[i];
    const y0 = Math.round(h * mix(start.a.y, start.b.y, t));
    const y1 = Math.round(h * mix(end.a.y, end.b.y, t));
    const src0 = h * start[side].y,
      src1 = h * end[side].y;
    for (let y = y0; y < y1; y += 4) {
      const dh = Math.min(4, y1 - y);
      const u = (y - y0 + dh / 2) / (y1 - y0);
      const edge = (r: 'a' | 'b', k: 'left' | 'right') => w * mix(start[r][k], end[r][k], u);
      const dest = (k: 'left' | 'right') => Math.round(mix(edge('a', k), edge('b', k), t));
      const sy = mix(src0, src1, (y - y0) / (y1 - y0));
      const sh = ((src1 - src0) * dh) / (y1 - y0);
      const l = edge(side, 'left'),
        r = edge(side, 'right'),
        dl = dest('left'),
        dr = dest('right');
      ctx.drawImage(image, 0, sy, l, sh, x, y, dl, dh);
      ctx.drawImage(image, l, sy, r - l, sh, x + dl, y, dr - dl, dh);
      ctx.drawImage(image, r, sy, w - r, sh, x + dr, y, w - dr, dh);
    }
  }
}
