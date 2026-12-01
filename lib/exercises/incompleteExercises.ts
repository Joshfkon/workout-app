/**
 * Which custom exercises the review queue (Train → Exercises) asks the user
 * to complete, most important first. Pure.
 *
 * Muscles come first: an exercise whose primary is only a keyword guess from
 * the name (file imports leave no secondaries) or doesn't resolve to a
 * muscle at all skews weekly volume. Empty STABILIZERS are not flagged: the
 * AI is told to leave them empty for most isolation work, so flagging them
 * put ~every custom exercise in the queue and buried the real problems.
 */

import { resolveMuscleToStandard } from '@/types/schema';

export interface IncompleteCandidate {
  id: string;
  name: string;
  primary_muscle?: string | null;
  secondary_muscles?: string[] | null;
  spinal_loading?: string | null;
  hypertrophy_tier?: string | null;
  position_stress?: unknown;
  contraindications?: unknown;
}

export interface IncompleteExercise {
  id: string;
  name: string;
  missingFields: string[];
}

export const MUSCLES_UNRESOLVED = 'Primary muscle';
export const MUSCLES_GUESSED = 'Muscles (guessed from the name)';

export function incompleteCustomExercises(rows: IncompleteCandidate[]): IncompleteExercise[] {
  const out: (IncompleteExercise & { rank: number })[] = [];
  for (const ex of rows) {
    const missingFields: string[] = [];
    let rank = 2;
    if (!ex.primary_muscle || resolveMuscleToStandard(ex.primary_muscle).length === 0) {
      missingFields.push(MUSCLES_UNRESOLVED);
      rank = 0;
    } else if (!ex.secondary_muscles || ex.secondary_muscles.length === 0) {
      missingFields.push(MUSCLES_GUESSED);
      rank = 1;
    }
    if (!ex.spinal_loading) missingFields.push('Spinal loading');
    if (!ex.hypertrophy_tier) missingFields.push('Hypertrophy score');
    if (!ex.position_stress) missingFields.push('Position stress');
    if (!ex.contraindications) missingFields.push('Contraindications');
    if (missingFields.length > 0) out.push({ id: ex.id, name: ex.name, missingFields, rank });
  }
  return out
    .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name))
    .map(({ rank: _rank, ...rest }) => rest);
}
