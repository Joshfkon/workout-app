# Progress photo alignment

Open Progress photos → Timelapse with at least three photos, then choose AI align. Take one standing pose per series, keep the same lens, height and lighting, and show both shoulders and hips. For the most consistent comparison, avoid mixing front, rear and side views. The detector does not classify the view.

Each signed image is read from existing storage. The browser runs pose detection locally, one image at a time. The feature makes no inference API calls and saves neither landmarks nor modified photos. Only the current frame and neighboring photos are mounted for playback. Returning to Originals shows every available photo.

The detector accepts a single pose with visible shoulder and hip landmarks. The player centers the torso, corrects small tilts and uses one scale factor for both axes. At least two usable frames are required. The crop can cut off edges or leave padding. Pose, lens distortion and lighting can still make a comparison misleading. Do not use the result to measure tissue growth.

## Model provenance

- [Google MediaPipe Pose Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker/web_js) via `@mediapipe/tasks-vision` 0.10.32. The postinstall script copies the WebAssembly files from the locked package to `public/pose/wasm`.
- [Google Pose Landmarker Lite, float16, version 1](https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task) is stored in `public/pose/pose_landmarker_lite.task`. SHA-256 `59929E1D1EE95287735DDD833B19CF4AC46D29BC7AFDDBBF6753C459690D574A`.
- First use downloads roughly 17 MB of model and runtime before compression. Ensure the web deployment serves the files directly and the signed image host permits browser reads. If inference is unavailable, keep using original playback.
