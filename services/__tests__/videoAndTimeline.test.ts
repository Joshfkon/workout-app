import { sampleAngles, analyzeReps } from '../formReview';
import { timeline, inferView, photoView } from '../photoTimeline';
import type { ProgressPhoto } from '@/types/schema';

test('a curl reverses the lifting phase and incomplete movement is ignored', () => {
  const angles = [165, 110, 75, 95, 110, 120, 160, 110, 70].map((left, i) => ({
    left,
    right: left + 2,
    time: i * 0.125,
  }));
  const curl = analyzeReps(angles, 'Curl');
  expect(curl.cycles).toEqual([
    { start: 0, end: 0.75, lower: 0.5, lift: 0.25, bottom: 75, difference: 2, arc: 90 },
  ]);
  expect(analyzeReps(angles, 'Squat').cycles[0].lower).toBe(0.25);
  expect(
    analyzeReps(
      angles.map((p, i) => (i === 3 ? { ...p, time: 2 } : p)),
      'Curl',
    ).cycles,
  ).toHaveLength(0);
});
test('geometry uses correct joint visibility and rejects multiple people', () => {
  const points = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 1 }));
  points[23].y = 0.25;
  points[27].x = 0.75;
  expect(sampleAngles([points], 0.75, 'Squat', 0).left).toBe(90);
  expect(sampleAngles([points, points], 1, 'Squat', 0).left).toBeNull();
  points[23].visibility = 0.1;
  expect(sampleAngles([points], 1, 'Squat', 0).left).toBeNull();
});
test('sync only the same day and prefer explicit labels to pose guesses', () => {
  const photos = ['[Front] a', '[Back] b', '[Side] c'].map(
    (notes, i) =>
      ({ notes, id: String(i), photoDate: i === 2 ? '2026-01-04' : '2026-01-03' }) as ProgressPhoto,
  );
  const frames = timeline(photos, { '0': 'a', '1': 'b', '2': 'c' }, { '1': 'Side' }, {}, 'Together');
  expect(frames.map((f) => f.photos.map((p) => p.view))).toEqual([['Front', 'Side'], ['Side']]);
  expect(photoView('backyard')).toBeNull();
  expect(inferView([], null)).toBe('Other');
});
