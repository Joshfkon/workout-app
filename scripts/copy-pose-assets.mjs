// Serve both SIMD and baseline builds locally. Only the selected build is
// requested, and only when the lifter opts into photo alignment.
import { cpSync } from 'node:fs';

cpSync(new URL('../node_modules/@mediapipe/tasks-vision/wasm/', import.meta.url),
  new URL('../public/pose/wasm/', import.meta.url), { recursive: true });
