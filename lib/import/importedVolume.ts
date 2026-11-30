/**
 * "Your training before HyperTrack": an imported history's average week, per
 * muscle, in the same credited-set model as every other volume surface
 * (computeWeeklyMuscleVolume → buildVolumeRows). Shown right after a Hevy or
 * Strong import, so a switcher immediately sees their MEV–MRV picture.
 *
 * Pure: the component fetches the rows, this does the arithmetic.
 */

import type { MuscleVolumeStats } from '@/app/(dashboard)/dashboard/_lib/weeklyVolume';

/** How far back from the last imported workout the average looks. */
export const IMPORTED_VOLUME_WINDOW_WEEKS = 4;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface ImportedVolumeWindow {
  /** Inclusive start of the window (ISO). */
  startIso: string;
  /** The last workout's completion time (ISO). */
  endIso: string;
}

/** The window ending at the most recent workout. */
export function importedVolumeWindow(latestCompletedAt: string): ImportedVolumeWindow {
  const end = new Date(latestCompletedAt);
  const start = new Date(end.getTime() - IMPORTED_VOLUME_WINDOW_WEEKS * 7 * DAY_MS);
  return { startIso: start.toISOString(), endIso: end.toISOString() };
}

/**
 * Weeks to average over: the span the workouts in the window actually cover,
 * rounded up, 1..IMPORTED_VOLUME_WINDOW_WEEKS. Someone who only has two weeks
 * of history is averaged over two weeks, not four.
 */
export function weeksCovered(completedAts: string[]): number {
  const times = completedAts.map((d) => new Date(d).getTime()).filter((t) => Number.isFinite(t));
  if (times.length === 0) return 1;
  const spanDays = (Math.max(...times) - Math.min(...times)) / DAY_MS + 1;
  return Math.min(IMPORTED_VOLUME_WINDOW_WEEKS, Math.max(1, Math.ceil(spanDays / 7)));
}

/** Divide every per-window count in the stats by `weeks` (MEV target and status untouched). */
export function averageWeeklyStats(stats: MuscleVolumeStats[], weeks: number): MuscleVolumeStats[] {
  if (!(weeks > 1)) return stats;
  const per = (n: number) => n / weeks;
  return stats.map((s) => ({
    ...s,
    sets: per(s.sets),
    effectiveSets: per(s.effectiveSets),
    unratedSets: per(s.unratedSets),
    directSets: per(s.directSets),
    indirectSets: per(s.indirectSets),
    directEffectiveSets: per(s.directEffectiveSets),
    indirectEffectiveSets: per(s.indirectEffectiveSets),
    exercises: s.exercises.map((e) => {
      const scaled = { ...e } as Record<string, unknown>;
      for (const [k, v] of Object.entries(e)) {
        if (typeof v === 'number') scaled[k] = per(v);
      }
      return scaled as unknown as typeof e;
    }),
  }));
}
