import { analyzeReps, sampleAngles, type LiftKind, type AngleSample } from '@/services/formReview';
import { createPoseDetector } from '@/lib/poseDetector';

function waitFor(video: HTMLVideoElement, event: string, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timeout);
      video.removeEventListener(event, ready);
      video.removeEventListener('error', fail);
      signal.removeEventListener('abort', fail);
    };
    const ready = () => {
      cleanup();
      resolve();
    };
    const fail = () => {
      cleanup();
      reject(new Error('Video unavailable'));
    };
    const timeout = setTimeout(fail, 12000);
    video.addEventListener(event, ready);
    video.addEventListener('error', fail);
    signal.addEventListener('abort', fail, { once: true });
    if (signal.aborted) fail();
  });
}
export async function analyzeClip(
  url: string,
  kind: LiftKind,
  signal: AbortSignal,
  progress: (n: number) => void,
) {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  const canvas = document.createElement('canvas');
  try {
    const loaded = waitFor(video, 'loadeddata', signal);
    video.src = url;
    await loaded;
    if (!Number.isFinite(video.duration)) {
      // Browser MediaRecorder WebM may omit duration until the last frame is sought.
      const end = waitFor(video, 'seeked', signal);
      video.currentTime = 1e7;
      await end;
    }
    const seconds = video.duration;
    if (!Number.isFinite(seconds) || seconds < 0.5 || seconds > 61) throw new RangeError();
    const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext('2d')!;
    const detector = await createPoseDetector(signal);
    if (!detector) throw new Error('Cancelled');
    const frames: AngleSample[] = [];
    try {
      for (let i = 0; i < seconds * 8; i++) {
        if (signal.aborted) throw new Error('Cancelled');
        const seek = waitFor(video, 'seeked', signal);
        video.currentTime = Math.min(seconds - 0.01, (i + 0.1) / 8);
        await seek;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const result = detector.detect(canvas);
        try {
          frames.push(
            sampleAngles(result.landmarks, canvas.width / canvas.height, kind, video.currentTime),
          );
        } finally {
          result.close();
        }
        progress(Math.round(((i + 1) / Math.ceil(seconds * 8)) * 100));
      }
    } finally {
      detector.close();
    }
    return analyzeReps(frames, kind);
  } finally {
    video.removeAttribute('src');
    video.load();
    canvas.width = canvas.height = 0;
  }
}
