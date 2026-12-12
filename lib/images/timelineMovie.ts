import { layoutTimeline, type TimelineFrame } from '@/services/photoTimeline';
import { playTimeline } from './timelinePlayback';

export async function timelineMovie(
  frames: TimelineFrame[],
  signal: AbortSignal,
  onFrame: (n: number) => void,
  coverPercent = 0,
  captions: string[] = [],
) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const parts: Blob[] = [];
  const type = ['video/mp4', 'video/webm;codecs=vp8', 'video/webm'].find((v) =>
    MediaRecorder.isTypeSupported(v),
  );
  let recorder: MediaRecorder | undefined;
  let stream: MediaStream | undefined;
  let failed = false;
  let last = -1;
  let finished: Promise<void> | undefined;
  const footer = captions.length ? 152 : 112;
  const layout = layoutTimeline(frames);
  try {
    await playTimeline({
      frames,
      start: 0,
      canvas,
      signal,
      footer,
      onPaint: (index, position) => {
        if (failed) throw Error('Recording failed');
        const frame = frames[index],
          h = canvas.height - footer,
          w = h * 0.75;
        if (coverPercent > 0) {
          ctx.fillStyle = '#164b4b';
          ctx.fillRect(0, 0, canvas.width, Math.ceil((h * coverPercent) / 100));
        }
        ctx.fillStyle = '#090e15';
        ctx.fillRect(0, h, canvas.width, footer);
        ctx.fillStyle = '#94efe1';
        ctx.font = 'bold 20px sans-serif';
        layout[index].forEach((p, i) =>
          ctx.fillText(p.missing ? p.view + ' · No photo' : p.view, i * w + 22, h + 33),
        );
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 30px sans-serif';
        ctx.fillText(frame.day, 22, h + 81);
        ctx.fillStyle = '#9caebe';
        ctx.font = '20px sans-serif';
        ctx.fillText('HyperTrack', canvas.width - 142, h + 81);
        if (captions[index]) {
          ctx.fillStyle = '#fff';
          ctx.font = 'bold 22px sans-serif';
          ctx.fillText(captions[index], 22, h + 124, canvas.width - 44);
        }
        ctx.fillStyle = '#62dfca';
        ctx.fillRect(0, canvas.height - 7, (canvas.width * position) / Math.max(1, frames.length - 1), 7);
        if (!recorder) {
          // Start only after the first opaque frame and footer are on screen.
          stream = canvas.captureStream(30);
          const recording = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
          recorder = recording;
          finished = new Promise<void>((resolve) => {
            recording.ondataavailable = (e) => {
              if (e.data.size) parts.push(e.data);
            };
            recording.onstop = () => resolve();
            recording.onerror = () => {
              failed = true;
              resolve();
            };
          });
          recording.start();
        }
        if (index !== last) {
          last = index;
          onFrame(index + 1);
        }
      },
    });
    if (!recorder) throw Error('No frames');
    recorder.stop();
    await finished;
    if (failed || !parts.length || signal.aborted) throw Error('Incomplete recording');
    return new Blob(parts, { type: recorder.mimeType.split(';')[0] });
  } finally {
    if (recorder?.state === 'recording') recorder.stop();
    stream?.getTracks().forEach((t) => t.stop());
    canvas.width = canvas.height = 0;
  }
}
