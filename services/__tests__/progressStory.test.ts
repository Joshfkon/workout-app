import { bestPair, longView, movieCaptions, progressEvents } from '../progressStory';
import { shiftDay, type ReviewData, type ReviewSession } from '../trainingReview';
import {
  deferBlock,
  setupKey,
  typicalPace,
  remainingMinutes,
  weekPlan,
} from '@/lib/training/personalSession';
const day = '2026-12-12';
function fixture(): ReviewData {
  const sessions: ReviewSession[] = Array.from({ length: 12 }, (_, i) => ({
    id: String(i),
    day: shiftDay(day, -i * 7),
    duration_seconds: 900,
    is_deload: false,
    exercise_blocks: [
      {
        exercises: {
          id: 'x',
          name: 'Bench press',
          exercise_type: 'rep_based',
          is_bodyweight: false,
          primary_muscle: 'chest',
          secondary_muscles: [],
        },
        set_logs: Array.from({ length: 4 }, () => ({
          weight_kg: 50,
          location_id: 'a',
          is_warmup: false,
          set_type: 'normal',
          feedback: { form: 'clean', repsInTank: 2 },
          reps: 10 - Math.floor(i / 4),
        })),
      },
    ],
  }));
  return {
    user: 'a',
    since: shiftDay(day, -180),
    sessions,
    missing: [],
    food: [],
    phases: [],
    weights: [],
    gyms: [],
    feedback: [],
    sleep: [],
    measures: [],
  };
}
function shot(days: number, kg: number | null = 80, pose = 'Front') {
  return { photoDate: shiftDay(day, -days), notes: '[' + pose + ']', weightKg: kg, id: String(days) };
}
test('automatic comparisons respect pose, dates and weight tolerance', () => {
  const anchor = shot(0);
  const options = [anchor, shot(91, 78), shot(90, 80, 'Side'), shot(33, 80.9), shot(365, 80.1), shot(5)];
  expect(bestPair(options, anchor, 90)?.days).toBe(91);
  expect(bestPair(options, anchor, 'weight')?.days).toBe(365);
  expect(bestPair(options, anchor, 180)).toBeNull();
  expect(bestPair(options, shot(0, null), 'weight')).toBeNull();
  expect(bestPair(options, shot(0, 80, 'Other'), 90)).toBeNull();
});
test('a repeated gain needs support in each window at the same gym', () => {
  const d = fixture();
  expect(longView(d, day).lifts[0].repeat).toBe(true);
  expect(longView(d, day).muscles[0].trend).toContain('improved in both');
  for (const s of d.sessions.slice(8))
    s.exercise_blocks[0].set_logs.forEach((l) => (l.location_id = 'other'));
  expect(longView(d, day).lifts[0].repeat).toBe(false);
});
test('a different comparison load in the middle period breaks continuity', () => {
  const d = fixture();
  for (const s of d.sessions.slice(4)) s.exercise_blocks[0].set_logs[0].weight_kg = 65;
  expect(longView(d, day).lifts[0].steady).toBe(false);
});
test('records exclude the first observation, a new gym and warmups', () => {
  const d = fixture();
  const set = d.sessions[0].exercise_blocks[0].set_logs[0];
  const weight = (kg: number) => kg + ' kg';
  set.weight_kg = 55;
  const frames = [{ day, photos: [{ id: '0' }] }];
  expect(progressEvents(d, day, weight)).toHaveLength(1);
  expect(movieCaptions(d, frames, [shot(0)], weight)[0]).toContain('55 kg');
  expect(movieCaptions(d, frames, [shot(0)], weight)[0]).toContain('80 kg');
  set.location_id = 'other';
  expect(progressEvents(d, day, weight)).toHaveLength(0);
  set.location_id = 'a';
  set.is_warmup = true;
  expect(progressEvents(d, day, weight)).toHaveLength(0);
});
test('available days stay within the current week and never double up', () => {
  expect(weekPlan('2026-12-09', 4, ['2026-12-06', '2026-12-09'], ['2026-12-11'])).toMatchObject({
    dates: ['2026-12-10', '2026-12-12', '2026-12-13'],
    remaining: 0,
  });
  expect(weekPlan('2026-12-13', 3, [], [])).toMatchObject({ dates: ['2026-12-13'], remaining: 2 });
});
test('machine notes have separate keys and busy mode preserves linked blocks', () => {
  expect(
    new Set([
      setupKey('u', 'g', 'x'),
      setupKey('v', 'g', 'x'),
      setupKey('u', null, 'x'),
      setupKey('u', 'g', 'y'),
    ]).size,
  ).toBe(4);
  const rows = [{ id: 'a' }, { id: 'b', supersetGroupId: 'x' }, { id: 'c', supersetGroupId: 'x' }];
  expect(deferBlock(rows, 0)?.map((b) => b.id)).toEqual(['b', 'c', 'a']);
  expect(deferBlock(rows, 1)).toBeNull();
  expect(rows[0].id).toBe('a');
});
test('finish estimate falls back to plan and ignores long pauses', () => {
  const d = fixture();
  d.sessions[0].duration_seconds = 6000;
  expect(typicalPace(d.sessions.slice(0, 3))).toBeNull();
  expect(typicalPace(d.sessions)).toBe(225);
  expect(remainingMinutes(600, 4, 225)).toBe(13);
  expect(remainingMinutes(600, 4, null)).toBe(10);
  expect(remainingMinutes(60, 0, null)).toBe(0);
});
