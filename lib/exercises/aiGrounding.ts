/**
 * Grounds the custom-exercise AI in the app's own library: the closest stock
 * exercises (by name, and by the body region the user picked) go into the
 * prompt with their verified muscle tags, so a new exercise is tagged the way
 * the library already tags its relatives. Without this the model answered
 * "JM Press" with the long head as primary and "Confidence: High" — against
 * the library's own rule that pressing loads the lateral/medial heads.
 *
 * Also: the model's self-reported confidence is capped when nothing in the
 * library is close, and secondaries/stabilizers that repeat the primary are
 * dropped. Pure.
 */

import { exerciseNameSimilarity } from '@/services/exerciseNameMatch';
import { STANDARD_TO_COARSE } from '@/services/volumeBands';
import { resolveMuscleToStandard } from '@/types/schema';
import type { AIConfidence, CompletedExerciseData } from './types';

export interface ReferenceExercise {
  name: string;
  primary_muscle: string | null;
  secondary_muscles: string[] | null;
  equipment?: string | null;
}

export interface ScoredReference extends ReferenceExercise {
  similarity: number;
}

/** Name similarity at which a library exercise counts as a close relative. */
export const CLOSE_REFERENCE_SIMILARITY = 0.45;

function coarseOf(muscle: string | null | undefined): string | null {
  if (!muscle) return null;
  const std = resolveMuscleToStandard(muscle)[0];
  return std ? STANDARD_TO_COARSE[std] ?? null : null;
}

/**
 * Up to `limit` library exercises to show the model: the closest names
 * first, with same-region exercises preferred so the model sees how that
 * region's heads are tagged even when no name is close.
 */
export function pickReferenceExercises(
  input: { name: string; primaryMuscle: string },
  library: ReferenceExercise[],
  limit = 6
): ScoredReference[] {
  const region = coarseOf(input.primaryMuscle);
  return library
    .filter((ex) => ex.primary_muscle && ex.name.trim().toLowerCase() !== input.name.trim().toLowerCase())
    .map((ex) => {
      const similarity = exerciseNameSimilarity(input.name, ex.name);
      const sameRegion = region !== null && coarseOf(ex.primary_muscle) === region;
      return { ex, similarity, score: similarity + (sameRegion ? 0.3 : 0) };
    })
    // Any same-region exercise qualifies (score >= 0.3); others need a
    // genuinely similar name.
    .filter((r) => r.score >= 0.3)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ ex, similarity }) => ({ ...ex, similarity }));
}

/** The prompt section listing the references (empty string when none). */
export function renderReferenceSection(refs: ScoredReference[]): string {
  if (refs.length === 0) return '';
  const lines = refs.map((r) => {
    const sec = (r.secondary_muscles ?? []).filter(Boolean);
    return `- ${r.name}${r.equipment ? ` (${r.equipment})` : ''}: primary ${r.primary_muscle}${
      sec.length ? `; secondary ${sec.join(', ')}` : ''
    }`;
  });
  return [
    '',
    'REFERENCE EXERCISES FROM OUR LIBRARY (tags verified by us — tag the new exercise consistently with them):',
    ...lines,
    'If the new exercise is a variation of one of these, mirror its primary and secondary muscles unless the mechanics clearly differ.',
    'These use our volume names: triceps_lat_med means the lateral and medial heads (answer with triceps_lateral); a plain group name such as chest or quads means the whole group. Answer with the detailed names listed above.',
    '',
  ].join('\n');
}

const RANK: Record<AIConfidence, number> = { low: 0, medium: 1, high: 2 };

/**
 * The confidence to show. The model's own "high" is not evidence; it is
 * capped at medium when no library exercise is a close relative, and set to
 * low when the model's primary lands outside the region the user picked.
 */
export function groundedConfidence(
  aiConfidence: AIConfidence,
  refs: ScoredReference[],
  /** The region the user picked; null when the primary was only guessed. */
  userPrimary: string | null,
  aiPrimary: string
): AIConfidence {
  const userRegion = coarseOf(userPrimary);
  const aiRegion = coarseOf(aiPrimary);
  if (userRegion && aiRegion && userRegion !== aiRegion) return 'low';
  const hasClose = refs.some((r) => r.similarity >= CLOSE_REFERENCE_SIMILARITY);
  if (!hasClose && RANK[aiConfidence] > RANK.medium) return 'medium';
  return aiConfidence;
}

/**
 * Drop secondaries that resolve to the primary's own volume muscle (they add
 * nothing and read as a mistake), and stabilizers already listed as movers.
 * Distinct heads stay: long head primary + lateral/medial secondary is the
 * library's convention for overhead extensions.
 */
export function tidyMuscleLists<T extends Pick<CompletedExerciseData, 'primaryMuscleDetailed' | 'secondaryMuscles' | 'stabilizers'>>(
  data: T
): T {
  const stdOf = (m: string) => resolveMuscleToStandard(m)[0] ?? m;
  const primaryStd = stdOf(data.primaryMuscleDetailed);
  const seen = new Set<string>([primaryStd]);
  const secondaryMuscles = data.secondaryMuscles.filter((m) => {
    const s = stdOf(m);
    if (seen.has(s)) return false;
    seen.add(s);
    return true;
  });
  const stabilizers = data.stabilizers.filter((m) => !seen.has(stdOf(m)));
  return { ...data, secondaryMuscles, stabilizers };
}
