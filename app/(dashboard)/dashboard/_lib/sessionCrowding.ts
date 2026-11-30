/**
 * Muscles that got more hard sets in ONE workout than one session usefully
 * holds. Weekly MEV–MRV counts every set the same however it is spread, so 20
 * chest sets on a single Monday reads as comfortably in range. Frequency is
 * not a growth driver on its own when weekly volume is equal (Schoenfeld et
 * al. 2019 meta-analysis, PMID 30558493), but a later meta-regression puts a
 * rough per-session ceiling near ~11 sets, past which spreading the same
 * sets over more days looks better. So this flags, it never discounts: the
 * sets still count toward MEV/MRV.
 *
 * Uses the plan builder's ceiling (MAX_SETS_PER_MUSCLE_PER_SESSION, 12) so the
 * app gives one message, and the same crediting and coarse rows as the weekly
 * card (computeWeeklyMuscleVolume -> buildVolumeRows), so "18 sets in one
 * workout" here is counted exactly like the bar beside it. Pure.
 */

import {
  buildVolumeRows,
  computeReachableMuscles,
  computeWeeklyMuscleVolume,
  type WeeklyVolumeBlockRow,
} from './weeklyVolume';
import { MAX_SETS_PER_MUSCLE_PER_SESSION } from '@/services/sessionBuilderWithFatigue';

export const CROWDED_SESSION_SETS = MAX_SETS_PER_MUSCLE_PER_SESSION;

export interface CrowdedMuscle {
  /** Workouts in which this muscle got more than the ceiling. */
  sessions: number;
  /** The most credited sets it got in one of those workouts (one decimal). */
  maxSets: number;
}

/** Keyed by the coarse row's `muscle` id (VolumeRow.muscle). */
export type CrowdedMuscles = Record<string, CrowdedMuscle>;

export function findCrowdedMuscles<B extends WeeklyVolumeBlockRow>(
  blocks: B[],
  /** The block's workout id; blocks without one are skipped. */
  sessionOf: (block: B) => string | null | undefined,
  threshold: number = CROWDED_SESSION_SETS
): CrowdedMuscles {
  const bySession = new Map<string, B[]>();
  for (const block of blocks) {
    const id = sessionOf(block);
    if (!id) continue;
    const list = bySession.get(id);
    if (list) list.push(block);
    else bySession.set(id, [block]);
  }

  const out: CrowdedMuscles = {};
  for (const sessionBlocks of Array.from(bySession.values())) {
    const rows = buildVolumeRows(
      computeWeeklyMuscleVolume(sessionBlocks),
      computeReachableMuscles(sessionBlocks)
    );
    for (const row of rows) {
      if (row.isChild || row.sets <= threshold) continue;
      const prev = out[row.muscle];
      out[row.muscle] = {
        sessions: (prev?.sessions ?? 0) + 1,
        maxSets: Math.max(prev?.maxSets ?? 0, row.sets),
      };
    }
  }
  return out;
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** The line under a crowded row: what happened, then the plain fix. */
export function crowdedMuscleLine(c: CrowdedMuscle, threshold: number = CROWDED_SESSION_SETS): string {
  const lead =
    c.sessions === 1
      ? `${fmt(c.maxSets)} sets in one workout`
      : `Over ${threshold} sets in one workout ${c.sessions} times (up to ${fmt(c.maxSets)})`;
  return `${lead}. Past about ${threshold}, splitting them over two days tends to keep the extra sets productive.`;
}
