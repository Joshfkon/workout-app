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
import { adherence } from '@/lib/training/adherence';
import { importedEffort, readImportedEffort, exportEffort } from '../importedEffort';

const end = '2026-12-10';
test('missing and inferred import ratings never become reported RPE during export or comparison', () => {
  for (const v of [
    importedEffort('hevy'),
    importedEffort('hevy', undefined, true),
    importedEffort('strong', 12),
  ]) {
    expect(exportEffort(v, 7)).toBeUndefined();
    expect(readImportedEffort(v)?.rir).toBeNull();
  }
  expect(exportEffort(null, 7)).toBe(7);
  expect(exportEffort(importedEffort('strong', 5), 7)).toBe(5);
  expect(readImportedEffort(importedEffort('strong', 5))?.rir).toBeNull();
  expect(readImportedEffort(importedEffort('hevy', 8.5))?.rir).toBe(1.5);
});
test('imported effort supports a limited comparison, never a volume increase on its own', () => {
  const h = history();
  for (const rpe of [8, undefined]) {
    for (const s of h.sessions)
      for (const set of s.exercise_blocks[0].set_logs)
        set.feedback = importedEffort('hevy', rpe) as unknown as typeof set.feedback;
    const r = reviewTraining(h, end);
    expect(r.lead).toMatchObject({ weekly: 3, change: 0, confidence: rpe ? 'Limited' : 'Unmatched' });
    if (!rpe) expect(r.ranks[0].gap).toContain('Imported sets');
  }
});
test('progressing to heavier loads is distinct from improving reps', () => {
  const h = history();
  for (const s of h.sessions.slice(0, 4))
    for (const set of s.exercise_blocks[0].set_logs) set.weight_kg = 52.5;
  expect(reviewTraining(h, end).ranks[0]).toMatchObject({
    matched: null,
    milestone: { from: 50, to: 52.5, count: 8, percent: 5 },
  });
  h.sessions
    .slice(0, 4)
    .forEach((s) => s.exercise_blocks[0].set_logs.forEach((set) => (set.location_id = 'away')));
  expect(reviewTraining(h, end).ranks[0]).toMatchObject({
    matched: null,
    milestone: null,
    gap: expect.stringContaining('different gym'),
  });
});
test('observed weeks, cuts and missing phase data qualify volume recommendations', () => {
  const h = history();
  h.phases = [{ start_day: shiftDay(end, -27), end_day: null, phase_type: 'cut' }];
  expect(reviewTraining(h, end).lead?.change).toBe(0);
  h.phases = [];
  h.missing = ['training phases'];
  expect(reviewTraining(h, end).lead?.change).toBe(0);
  h.sessions = h.sessions.slice(0, 2);
  expect(reviewTraining(h, end).lead).toMatchObject({ weekly: 1.5, observedWeekly: 3, weeks: 2 });
});
test('only explicitly partial days are left out of nutrition averages', () => {
  const h = history();
  h.food = Array.from({ length: 7 }, (_, i) => ({
    logged_at: shiftDay(end, -i),
    calories: i ? 2400 : 300,
    protein: i ? 120 : 10,
  }));
  h.foodCoverage = [
    { day: end, status: 'partial' },
    { day: shiftDay(end, -1), status: 'complete' },
  ];
  expect(context(h, shiftDay(end, -6), end)).toMatchObject({
    unconfirmed: 5,
    partialDays: 1,
    foodDays: 6,
    calories: 2400,
    protein: 120,
  });
});
test('accepting an adjustment differs from finishing it and editing history changes adherence', () => {
  const h = history();
  const b = h.sessions[0].exercise_blocks[0];
  b.id = 'block';
  b.target_sets = 3;
  const t = {
    group: 'chest',
    change: 1,
    weekly: 2,
    start: end,
    applied: { 0: '0', 1: 'unknown' },
    targets: { 0: { block: 'block', before: 2, sets: 3 } },
  };
  expect(adherence(t, h.sessions)).toEqual({ accepted: 2, completed: 1, changed: 0, unknown: 1 });
  b.set_logs[0].is_warmup = true;
  expect(adherence(t, h.sessions)).toEqual({ accepted: 2, completed: 0, changed: 1, unknown: 1 });
});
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
test('feedback stored as a JSON string (how the logger writes it) is read like an object', () => {
  const h = history();
  h.sessions.forEach((x) =>
    x.exercise_blocks[0].set_logs.forEach((s) => ((s as { feedback: unknown }).feedback = JSON.stringify(s.feedback))),
  );
  expect(reviewTraining(h, end)).toEqual(reviewTraining(history(), end));
});
test('a set logged with the effort preset counts as rated', () => {
  const h = history();
  h.sessions.forEach((x) => x.exercise_blocks[0].set_logs.forEach((s) => (s.feedback!.rirSource = 'target')));
  expect(reviewTraining(h, end)).toEqual(reviewTraining(history(), end));
});
test('no matching from other gyms, deloads, sensor-only effort or timed work', () => {
  const h = history();
  h.sessions[0].is_deload = true;
  h.sessions[1].exercise_blocks[0].set_logs.forEach((s) => (s.location_id = 'other'));
  h.sessions[2].exercise_blocks[0].set_logs.forEach((s) => (s.feedback!.rirSource = 'sensor'));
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
