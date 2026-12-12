import {
  reviewTraining,
  monthlyReview,
  monthRange,
  shiftDay,
  context,
  type ReviewData,
  type ReviewSession,
} from '../trainingReview';
import { fitSession } from '../sessionBudget';
import { trialWeek } from '@/lib/training/trial';

const end = '2026-12-10';
function history(gain = 0): ReviewData {
  const sessions: ReviewSession[] = Array.from({ length: 8 }, (_, i) => ({
    day: shiftDay(end, -i * 7),
    id: String(i),
    is_deload: false,
    duration_seconds: 1200,
    exercise_blocks: [
      {
        exercises: {
          name: 'Press',
          id: 'press',
          primary_muscle: 'chest_upper',
          secondary_muscles: ['triceps'],
          exercise_type: 'rep_based',
          is_bodyweight: false,
        },
        set_logs: Array.from({ length: 3 }, () => ({
          reps: i < 4 ? 8 + gain : 8,
          weight_kg: 50,
          set_type: 'normal',
          is_warmup: false,
          location_id: 'home',
          feedback: { form: 'clean', repsInTank: 2 },
        })),
      },
    ],
  }));
  return {
    user: 'user',
    since: '2026-01-01',
    sessions,
    missing: [],
    feedback: sessions.map((s) => ({
      session_id: s.id,
      muscle_group: 'chest',
      workload: 1,
      soreness_before: 1,
    })),
    food: [],
    weights: [],
    sleep: [],
    measures: [],
    phases: [],
    gyms: [],
  };
}
test('steady comparable volume can support a small trial, improving volume stays put', () => {
  expect(reviewTraining(history(), end).muscles.find((m) => m.group === 'chest')).toMatchObject({
    weekly: 3,
    previous: 3,
    change: 1,
    confidence: 'Higher',
  });
  const r = reviewTraining(history(2), end);
  expect(r.muscles.find((m) => m.group === 'chest')).toMatchObject({ change: 0, delta: 2 });
  expect(r.ranks[0].grade).toBe('A');
  expect(r.muscles.find((m) => m.group === 'triceps')?.weekly).toBe(1.5);
});
test('repeated high strain with falling reps can reduce work but discomfort takes priority', () => {
  const h = history(-2);
  h.feedback.forEach((f) => (f.workload = 3));
  expect(reviewTraining(h, end).muscles[0].change).toBe(-1);
  h.sessions[0].exercise_blocks[0].set_logs[0].feedback!.discomfort = {} as never;
  expect(reviewTraining(h, end).muscles[0]).toMatchObject({ change: 0, caution: true });
});
test('no matching from other gyms, deloads, preset or timed work', () => {
  const h = history();
  h.sessions[0].is_deload = true;
  h.sessions[1].exercise_blocks[0].set_logs.forEach((s) => (s.location_id = 'other'));
  h.sessions[2].exercise_blocks[0].set_logs.forEach((s) => (s.feedback!.rirSource = 'target'));
  h.sessions[3].exercise_blocks[0].exercises!.exercise_type = 'duration_based';
  expect(reviewTraining(h, end).ranks.every((l) => l.matched === null)).toBe(true);
  expect(reviewTraining(h, end).muscles.every((m) => m.change === 0)).toBe(true);
});
test('calendar months and partial logs preserve gaps, sum meals per day and exclude future rows', () => {
  expect(monthRange('2024-02')).toEqual(['2024-02-01', '2024-02-29']);
  const h = history();
  h.food = [end, end, shiftDay(end, 1)].map((logged_at) => ({ logged_at, calories: 100, protein: 10 }));
  expect(monthlyReview(h, '2026-12', end).stats).toMatchObject({
    foodDays: 1,
    protein: 20,
    calories: 200,
    hours: null,
  });
  expect(context(h, '2026-11-01', '2026-11-30').calories).toBeNull();
});
test('four week trial boundaries are calendar days', () => {
  const t = { start: '2026-03-01', group: 'chest', weekly: 3, change: 1, applied: {} };
  expect([0, 6, 7, 27, 28].map((i) => trialWeek(t, shiftDay(t.start, i)))).toEqual([0, 0, 1, 3, -1]);
});
test('budget keeps logged and linked work and planned rest, drops low priorities first', () => {
  const blocks = ['back', 'biceps', 'biceps', 'chest', 'abs', 'calves'].map((group, index) => ({
    name: group,
    group,
    index,
    id: String(index),
    target: 3,
    done: index === 0 ? 2 : 0,
    rest: 75,
    work: 45,
    linked: index > 3,
  }));
  const r = fitSession(blocks, 24, 'chest');
  expect(r.seconds).toBeLessThanOrEqual(24 * 60);
  expect(r.plan[0].keep).toBeGreaterThanOrEqual(2);
  expect(r.plan[3].keep).toBe(3);
  expect(r.changes.every((b) => !b.linked && b.rest === 75)).toBe(true);
  expect(fitSession(blocks, 1, '').seconds).toBeGreaterThan(60);
});
