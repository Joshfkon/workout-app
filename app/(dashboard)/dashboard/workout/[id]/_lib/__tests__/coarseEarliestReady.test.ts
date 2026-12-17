import { coarseEarliestReadyHours, coarseRecovery, hoursUntilReadinessThreshold } from '../readiness';
import { RECOVERY_CONFIG, type RecoverySession } from '@/services/muscleRecovery';
import type { StandardMuscleGroup } from '@/types/schema';

const NOW = new Date('2026-12-16T18:00:00.000Z');

function session(performedAt: Date, primaryMuscle: string, setCount: number): RecoverySession {
  return {
    performedAt,
    exercises: [{ primaryMuscle, secondaryMuscles: [], sets: Array.from({ length: setCount }, () => ({ repsInTank: 1 })) }],
  };
}

describe('coarseEarliestReadyHours (gym report: Shoulders locked below MEV)', () => {
  // Hard rear-delt work this morning; front and side delts untouched for days.
  const history: RecoverySession[] = [
    session(new Date('2026-12-16T09:00:00.000Z'), 'rear_delts', 8),
    session(new Date('2026-12-12T09:00:00.000Z'), 'front_delts', 4),
    session(new Date('2026-12-12T09:00:00.000Z'), 'lateral_delts', 4),
  ];
  const reachable = new Set<StandardMuscleGroup>(['front_delts', 'lateral_delts', 'rear_delts']);

  it('the readiness dot still reads the fatigued rear delts (worst of the group)', () => {
    expect(hoursUntilReadinessThreshold(coarseRecovery('shoulders', history, NOW, RECOVERY_CONFIG))).toBeGreaterThan(0);
  });

  it('but the group is not locked: front and side delts are ready now', () => {
    expect(coarseEarliestReadyHours('shoulders', history, NOW, RECOVERY_CONFIG, reachable)).toBe(0);
  });

  it('is locked when every trainable head is still recovering', () => {
    const allHard: RecoverySession[] = [
      session(new Date('2026-12-16T09:00:00.000Z'), 'rear_delts', 8),
      session(new Date('2026-12-16T09:00:00.000Z'), 'front_delts', 8),
      session(new Date('2026-12-16T09:00:00.000Z'), 'lateral_delts', 8),
    ];
    expect(coarseEarliestReadyHours('shoulders', allHard, NOW, RECOVERY_CONFIG, reachable)).toBeGreaterThan(0);
  });

  it('ignores the rotator cuff, which carries no volume', () => {
    const onlyRear = new Set<StandardMuscleGroup>(['rear_delts', 'rotator_cuff']);
    expect(coarseEarliestReadyHours('shoulders', history, NOW, RECOVERY_CONFIG, onlyRear)).toBeGreaterThan(0);
  });
});
