/**
 * The starting-weight guess handed to the exercise card when the lifter has
 * no logged sets for this lift (here, for a machine). A machine at a gym with
 * no confirmed sets used to get NO guess at all — an empty 0 lbs. It now gets
 * an educated guess, flagged as new equipment.
 */
import { buildColdStartSuggestion } from '../coldStartSuggestion';
import type { ExerciseHistoryData } from '../types';
import type { WorkingWeightRecommendation } from '@/services/weightEstimationEngine';

const rec = (overrides: Partial<WorkingWeightRecommendation> = {}): WorkingWeightRecommendation =>
  ({
    exercise: 'Lat Pulldown',
    targetReps: { min: 8, max: 12 },
    targetRIR: 2,
    recommendedWeight: 110,
    weightUnit: 'lb',
    weightRange: { low: 100, high: 120 },
    confidence: 'medium',
    rationale: 'Estimated from your training profile.',
    estimateSource: 'strength_standards',
    ...overrides,
  }) as WorkingWeightRecommendation;

const emptyHere = (overrides: Partial<ExerciseHistoryData> = {}): ExerciseHistoryData => ({
  lastWorkoutDate: '',
  lastWorkoutSets: [],
  estimatedE1RM: 0,
  personalRecord: null,
  totalSessions: 0,
  progressionScope: 'local',
  ...overrides,
});

const base = { units: 'lb' as const, gymName: 'My Basement', otherGymName: 'Planet Fitness' };

describe('buildColdStartSuggestion', () => {
  it('guesses for a machine at a new gym from its sets at another gym, flagged as new equipment', () => {
    const s = buildColdStartSuggestion({
      ...base,
      machineAtGym: true,
      history: emptyHere({ otherLocationE1RMKg: 70, otherLocationId: 'pf' }),
      weightRec: rec({ estimateSource: 'direct_history' }),
    });
    expect(s?.weightKg).toBeCloseTo(110 / 2.20462, 1);
    expect(s?.newEquipment).toEqual({ gymName: 'My Basement', fromGym: 'Planet Fitness' });
    expect(s?.reason).toMatch(/new equipment/i);
    expect(s?.reason).toMatch(/Planet Fitness/);
  });

  it('falls back to the profile / related-lift estimate when the machine is new everywhere', () => {
    const s = buildColdStartSuggestion({
      ...base,
      machineAtGym: true,
      history: emptyHere(),
      weightRec: rec(),
    });
    expect(s?.weightKg).toBeGreaterThan(0);
    expect(s?.newEquipment).toEqual({ gymName: 'My Basement', fromGym: null });
  });

  it('gives no guess once the lift has sets logged here', () => {
    expect(
      buildColdStartSuggestion({
        ...base,
        machineAtGym: true,
        history: emptyHere({ totalSessions: 2, lastWorkoutSets: [{ weightKg: 50, reps: 10 }] }),
        weightRec: rec(),
      })
    ).toBeUndefined();
  });

  it('gives no guess when the estimator has none', () => {
    expect(
      buildColdStartSuggestion({
        ...base,
        machineAtGym: true,
        history: emptyHere(),
        weightRec: rec({ confidence: 'find_working_weight', recommendedWeight: 0 }),
      })
    ).toBeUndefined();
  });

  it('is not flagged as new equipment for a free-weight lift', () => {
    const s = buildColdStartSuggestion({
      ...base,
      machineAtGym: false,
      history: undefined,
      weightRec: rec({ transferFrom: 'Barbell Row' }),
    });
    expect(s?.newEquipment).toBeUndefined();
    expect(s?.reason).toBe('starting point estimated from your Barbell Row strength');
  });
});
