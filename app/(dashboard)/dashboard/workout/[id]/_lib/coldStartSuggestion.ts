/**
 * The starting-weight guess the workout page hands an exercise card when the
 * lift has no logged sets to anchor on — for a machine, no CONFIRMED sets at
 * this gym (machine history is per gym; see services/progressionScope).
 *
 * Machines used to get no guess at a new gym (an empty 0). They now get the
 * estimator's number — seeded by the exercise's softened e1RM at another gym
 * when there is one, else related lifts / the training profile — flagged as
 * `newEquipment` so the card labels it a guess. The guess is a prefill only:
 * history, PRs and progression still come from this gym's own sets.
 * Pure.
 */
import { inputWeightToKg } from '@/lib/utils';
import type { WorkingWeightRecommendation } from '@/services/weightEstimationEngine';
import type { ColdStartSuggestion } from '@/components/workout/ExerciseCard';
import type { ExerciseHistoryData } from './types';

export interface ColdStartSuggestionInput {
  /** Machine lift whose history is read per gym, at a known gym. */
  machineAtGym: boolean;
  /** This lift's history (confirmed-only at this gym for machines). */
  history: ExerciseHistoryData | undefined;
  weightRec: WorkingWeightRecommendation | undefined;
  units: 'kg' | 'lb';
  /** This gym's name, for the new-equipment label. */
  gymName: string | null;
  /** Name of the gym `history.otherLocationId` points at, if known. */
  otherGymName: string | null;
}

export function buildColdStartSuggestion(input: ColdStartSuggestionInput): ColdStartSuggestion | undefined {
  const { machineAtGym, history, weightRec, units } = input;
  if ((history?.totalSessions ?? 0) > 0) return undefined;
  if (!weightRec || weightRec.confidence === 'find_working_weight' || !(weightRec.recommendedWeight > 0)) {
    return undefined;
  }

  const fromOtherGym = machineAtGym && (history?.otherLocationE1RMKg ?? 0) > 0;
  const fromGym = fromOtherGym ? input.otherGymName ?? 'another gym' : null;

  const reason = fromGym
    ? `new equipment — estimated from your sets at ${fromGym}, ~10% lighter`
    : weightRec.transferFrom
      ? `starting point estimated from your ${weightRec.transferFrom} strength`
      : 'starting point estimated from your training profile';

  return {
    weightKg: inputWeightToKg(weightRec.recommendedWeight, units),
    reason,
    explanation: weightRec.rationale,
    transferFrom: weightRec.transferFrom || undefined,
    estimateSource: weightRec.estimateSource,
    startsLight: weightRec.startsLight === true,
    ...(machineAtGym ? { newEquipment: { gymName: input.gymName, fromGym } } : {}),
  };
}
