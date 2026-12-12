import { alignmentStyles, measureTorso, type Torso } from '@/services/photoAlignment';

async function loadFrame(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal, cache: 'no-store', credentials: 'omit' });
  if (!response.ok) throw new Error('Could not load frame');
  const src = URL.createObjectURL(await response.blob());
  try {
    const image = new Image();
    image.src = src;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(src);
  }
}

/** Only signed storage reads and same-origin model assets. No image or
 * landmarks are sent to an inference service or written to storage. */
export async function alignProgressPhotos(urls: string[], signal: AbortSignal, progress: (count: number) => void) {
  const { FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision');
  const files = await FilesetResolver.forVisionTasks('/pose/wasm');
  if (signal.aborted) return null;
  const detector = await PoseLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: '/pose/pose_landmarker_lite.task', delegate: 'CPU' },
    runningMode: 'IMAGE',
    numPoses: 2,
    outputSegmentationMasks: false,
  });
  const samples: (Torso | null)[] = [];
  const canvas = document.createElement('canvas');
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');
    for (const url of urls) {
      if (signal.aborted) return null;
      let sample: Torso | null = null;
      try {
        const image = await loadFrame(url, signal);
        if (signal.aborted) return null;
        const { naturalWidth: w, naturalHeight: h } = image;
        const scale = Math.min(1, 768 / Math.max(w, h));
        canvas.width = Math.round(w * scale);
        canvas.height = Math.round(h * scale);
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        const result = detector.detect(canvas);
        try {
          sample = measureTorso(result.landmarks, w / h);
        } finally {
          result.close();
        }
      } catch {
        // Individual images can expire, fail CORS or be undecodable.
        if (signal.aborted) return null;
      }
      samples.push(sample);
      progress(samples.length);
      // Detection is synchronous. Yield between frames for paint and cancel.
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    return alignmentStyles(samples);
  } finally {
    detector.close();
    canvas.width = canvas.height = 0;
  }
}
