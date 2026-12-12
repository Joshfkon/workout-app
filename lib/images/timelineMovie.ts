import type { TimelineFrame, Crop } from '@/services/photoTimeline';

function draw(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  crop: Crop,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.translate(x, y);
  if (crop) {
    const left = (parseFloat(crop.left) * w) / 100,
      top = (parseFloat(crop.top) * h) / 100;
    ctx.translate(w * 0.5, h * 0.45);
    ctx.rotate(parseFloat(crop.transform.slice(7)));
    ctx.translate(-w * 0.5, -h * 0.45);
    ctx.drawImage(
      image,
      left,
      top,
      (parseFloat(crop.width) * w) / 100,
      (parseFloat(crop.height) * h) / 100,
    );
  } else {
    const scale = Math.min(w / image.naturalWidth, h / image.naturalHeight);
    const dw = image.naturalWidth * scale,
      dh = image.naturalHeight * scale;
    ctx.drawImage(image, (w - dw) / 2, (h - dh) / 2, dw, dh);
  }
  ctx.restore();
}
export async function timelineMovie(
  frames: TimelineFrame[],
  signal: AbortSignal,
  onFrame: (n: number) => void,
) {
  const canvas = document.createElement('canvas');
  const columns = Math.max(...frames.map((f) => f.photos.length));
  const w = columns === 1 ? 720 : 480,
    h = (w * 4) / 3;
  canvas.width = w * columns;
  canvas.height = h + 112;
  const ctx = canvas.getContext('2d')!;
  const stream = canvas.captureStream(24);
  const parts: Blob[] = [];
  const type = ['video/mp4', 'video/webm;codecs=vp8', 'video/webm'].find((v) =>
    MediaRecorder.isTypeSupported(v),
  );
  try {
    const recorder = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    let failed = false;
    const finished = new Promise<void>((resolve) => {
      recorder.ondataavailable = (e) => {
        if (e.data.size) parts.push(e.data);
      };
      recorder.onstop = () => resolve();
      recorder.onerror = () => {
        failed = true;
        resolve();
      };
    });
    for (const [i, f] of Array.from(frames.entries())) {
      if (signal.aborted || failed) throw Error();
      const images = await Promise.all(
        f.photos.map(async (p) => {
          const image = new Image();
          image.crossOrigin = 'anonymous';
          image.src = p.url;
          await image.decode();
          return image;
        }),
      );
      if (signal.aborted) throw Error();
      if (!i) recorder.start();
      ctx.fillStyle = '#090e15';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      images.forEach((im, j) => {
        const x = (j + (columns - images.length) / 2) * w;
        draw(ctx, im, f.photos[j].crop, x, 0, w, h);
        ctx.fillStyle = '#94efe1';
        ctx.font = 'bold 20px sans-serif';
        ctx.fillText(f.photos[j].view, x + 22, h + 33);
      });
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 30px sans-serif';
      ctx.fillText(f.day, 22, h + 81);
      ctx.fillStyle = '#9caebe';
      ctx.font = '20px sans-serif';
      ctx.fillText('HyperTrack', canvas.width - 142, h + 81);
      for (let j = 1; j <= 16; j++) {
        ctx.fillStyle = '#62dfca';
        ctx.fillRect(0, h + 105, (canvas.width * (i + j / 16)) / frames.length, 7);
        await new Promise((resolve) => setTimeout(resolve, 45));
        if (signal.aborted || failed) throw Error();
      }
      onFrame(i + 1);
    }
    recorder.stop();
    await finished;
    if (failed || !parts.length) throw Error();
    return new Blob(parts, { type: recorder.mimeType.split(';')[0] });
  } finally {
    stream.getTracks().forEach((t) => t.stop());
    canvas.width = canvas.height = 0;
  }
}
