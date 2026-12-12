export async function createPoseDetector(signal: AbortSignal) {
  const { FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision');
  if (signal.aborted) return null;
  const files = await FilesetResolver.forVisionTasks('/pose/wasm');
  if (signal.aborted) return null;
  const detector = await PoseLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: '/pose/pose_landmarker_lite.task', delegate: 'CPU' },
    runningMode: 'IMAGE',
    numPoses: 2,
    outputSegmentationMasks: false,
  });
  if (signal.aborted) {
    detector.close();
    return null;
  }
  return detector;
}
