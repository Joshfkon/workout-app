import { computeWeeklyMuscleVolume } from '@/app/(dashboard)/dashboard/_lib/weeklyVolume';
import {
  averageWeeklyStats,
  importedVolumeWindow,
  weeksCovered,
  IMPORTED_VOLUME_WINDOW_WEEKS,
} from '@/lib/import/importedVolume';

const block = (id: string, primary: string, sets: number, secondary: string[] = []) => ({
  exercises: { id, name: id, primary_muscle: primary, secondary_muscles: secondary },
  set_logs: Array.from({ length: sets }, (_, i) => ({ id: `${id}-${i}`, is_warmup: false })),
});

describe('imported history volume', () => {
  it('ends the window at the last workout and spans the configured weeks', () => {
    const w = importedVolumeWindow('2026-11-20T18:00:00.000Z');
    expect(w.endIso).toBe('2026-11-20T18:00:00.000Z');
    const days = (Date.parse(w.endIso) - Date.parse(w.startIso)) / 86_400_000;
    expect(days).toBe(IMPORTED_VOLUME_WINDOW_WEEKS * 7);
  });

  it('averages over the weeks the workouts cover, 1..4', () => {
    expect(weeksCovered([])).toBe(1);
    expect(weeksCovered(['2026-11-20T10:00:00Z'])).toBe(1);
    expect(weeksCovered(['2026-11-07T10:00:00Z', '2026-11-20T10:00:00Z'])).toBe(2);
    expect(weeksCovered(['2026-10-24T10:00:00Z', '2026-11-20T10:00:00Z'])).toBe(4);
    expect(weeksCovered(['2026-09-01T10:00:00Z', '2026-11-20T10:00:00Z'])).toBe(4);
  });

  it('divides every per-window count by the weeks, in the same credited model', () => {
    const stats = computeWeeklyMuscleVolume([
      block('row', 'lats', 12, ['biceps']),
      block('curl', 'biceps', 8),
    ]);
    const avg = averageWeeklyStats(stats, 4);
    const lats = avg.find((s) => s.muscle === 'lats')!;
    const biceps = avg.find((s) => s.muscle === 'biceps')!;
    expect(lats.sets).toBeCloseTo(3);
    // 8 direct + 12 × 0.5 secondary = 14 over 4 weeks.
    expect(biceps.sets).toBeCloseTo(3.5);
    expect(biceps.directSets + biceps.indirectSets).toBeCloseTo(biceps.sets);
    expect(biceps.target).toBe(stats.find((s) => s.muscle === 'biceps')!.target);
    expect(biceps.exercises.reduce((n, e) => n + e.sets, 0)).toBeCloseTo(3.5);
  });

  it('leaves one week unchanged', () => {
    const stats = computeWeeklyMuscleVolume([block('curl', 'biceps', 8)]);
    expect(averageWeeklyStats(stats, 1)).toBe(stats);
  });
});
