import { layoutTimeline, type TimelineFrame } from '@/services/photoTimeline';
import { matchRows, warp } from './poseMorph';

type Photo = ReturnType<typeof layoutTimeline>[number][number];
type Slide = { photo: Photo; canvas: HTMLCanvasElement }[];

function cover(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement | HTMLCanvasElement,
  w: number,
  h: number,
) {
  const scale = Math.max(w / image.width, h / image.height);
  const dw = image.width * scale,
    dh = image.height * scale;
  ctx.drawImage(image, (w - dw) / 2, (h - dh) / 2, dw, dh);
}

// Downsample before enlarging. This also works on iOS without canvas filters.
function backdrop(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement | HTMLCanvasElement,
  w: number,
  h: number,
) {
  const small = document.createElement('canvas');
  small.width = 12;
  small.height = 16;
  cover(small.getContext('2d')!, image, 12, 16);
  cover(ctx, small, w, h);
  small.width = small.height = 0;
}

async function prepare(photo: Photo, w: number, h: number, signal: AbortSignal) {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.src = photo.url;
  const cancel = () => image.removeAttribute('src');
  signal.addEventListener('abort', cancel, { once: true });
  try {
    await image.decode();
    if (signal.aborted) throw Error('Cancelled');
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    const { crop } = photo;
    if (photo.missing) backdrop(ctx, image, w, h);
    else if (!crop) cover(ctx, image, w, h);
    else {
      if (crop.backdrop) backdrop(ctx, image, w, h);
      ctx.translate(w * 0.5, h * 0.45);
      ctx.rotate(parseFloat(crop.transform.slice(7)));
      ctx.translate(-w * 0.5, -h * 0.45);
      ctx.drawImage(
        image,
        (parseFloat(crop.left) * w) / 100,
        (parseFloat(crop.top) * h) / 100,
        (parseFloat(crop.width) * w) / 100,
        (parseFloat(crop.height) * h) / 100,
      );
    }
    return { canvas, photo };
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}

function transition(ctx: CanvasRenderingContext2D, a: Slide, b: Slide) {
  const w = a[0].canvas.width;
  const matches = a.map(({ photo }, i) => {
    const other = b[i].photo;
    return !photo.missing && !other.missing && photo.view === other.view
      ? matchRows(photo.crop, other.crop)
      : [];
  });
  function layer(slide: Slide, side: 'a' | 'b', t: number) {
    slide.forEach(({ canvas }, i) => warp(ctx, canvas, i * w, matches[i], side, t));
  }
  return (t: number) => {
    if (t < 1) layer(a, 'a', t);
    if (t > 0) {
      ctx.globalAlpha = t;
      layer(b, 'b', t);
      ctx.globalAlpha = 1;
    }
  };
}

function animate(ms: number, signal: AbortSignal, paint: (t: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const start = performance.now();
    let id: number;
    const cancel = () => {
      cancelAnimationFrame(id);
      reject(Error('Cancelled'));
    };
    signal.addEventListener('abort', cancel, { once: true });
    function step(now: number) {
      const t = Math.min(1, Math.max(0, (now - start) / ms));
      try {
        paint(t);
        if (t < 1) {
          id = requestAnimationFrame(step);
          return;
        }
        resolve();
      } catch (e) {
        reject(e);
      }
      signal.removeEventListener('abort', cancel);
    }
    id = requestAnimationFrame(step);
  });
}

type Playback = {
  frames: TimelineFrame[];
  start: number;
  canvas: HTMLCanvasElement;
  signal: AbortSignal;
  footer?: number;
  onPaint: (index: number, position: number) => void;
};

// Preview and export share the same clock and pixel pipeline. Hold the
// last complete picture through decode, including on a slow connection.
export async function playTimeline({ frames, start, canvas, signal, footer = 0, onPaint }: Playback) {
  const layout = layoutTimeline(frames);
  const columns = layout[0].length;
  const w = columns === 1 ? 720 : 480,
    h = (w * 4) / 3;
  canvas.width = w * columns;
  canvas.height = h + footer;
  const ctx = canvas.getContext('2d')!;
  const load = (i: number) => Promise.all(layout[i].map((p) => prepare(p, w, h, signal)));
  const release = (slide: Slide) =>
    slide.forEach(({ canvas: c }) => {
      c.width = c.height = 0;
    });
  let current = await load(start);
  try {
    if (signal.aborted) throw Error('Cancelled');
    transition(ctx, current, current)(0);
    onPaint(start, start);
    for (let i = start + 1; i < frames.length; i++) {
      const next = await load(i);
      try {
        if (signal.aborted) throw Error('Cancelled');
        const draw = transition(ctx, current, next);
        await animate(1100, signal, (time) => {
          const u = Math.max(0, (time - 0.18) / 0.82);
          const t = u * u * (3 - 2 * u);
          draw(t);
          onPaint(t < 0.5 ? i - 1 : i, i - 1 + t);
        });
      } catch (e) {
        release(next);
        throw e;
      }
      release(current);
      current = next;
    }
    if (footer) {
      const hold = transition(ctx, current, current);
      await animate(400, signal, () => {
        hold(0);
        onPaint(frames.length - 1, frames.length - 1);
      });
    }
  } finally {
    release(current);
  }
}
