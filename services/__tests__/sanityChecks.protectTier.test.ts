/**
 * Regression: the post-set protect-tier toast ("Going to failure on … torn
 * pec, blown disc") fired on machines whose names read like barbell lifts,
 * e.g. "Dual Axis Overhead Press" (equipment: machine). The recorded
 * equipment must decide the tier, not the name alone.
 */
import { checkSetSanity, type SanityCheckSetLog } from '../sanityChecks';

const context = { workingWeight: 40, currentTimestamp: new Date('2026-12-18T12:00:00Z') };

const set = (overrides: Partial<SanityCheckSetLog>): SanityCheckSetLog => ({
  exerciseName: 'Dual Axis Overhead Press',
  weight: 40,
  reps: 10,
  reportedRIR: 0,
  isWarmup: false,
  setNumber: 3,
  ...overrides,
});

describe('checkSetSanity — protect tier respects equipment', () => {
  it('does not warn about failure on a machine press', () => {
    expect(checkSetSanity(set({ exerciseEquipment: 'machine' }), context)).toBeNull();
    expect(checkSetSanity(set({ exerciseEquipment: 'machine', reportedRIR: 1 }), context)).toBeNull();
  });

  it('still warns on a barbell overhead press', () => {
    const result = checkSetSanity(
      set({ exerciseName: 'Overhead Press', exerciseEquipment: 'barbell' }),
      context
    );
    expect(result?.type).toBe('protect_tier_failure');
  });
});
