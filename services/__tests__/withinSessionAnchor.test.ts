import { estimateRepsForWeight, recommendSet, withinSessionAnchor } from '../setRecommender';
import { deriveProgressionScope } from '../progressionScope';

const LB = 0.45359237;
const kg = (lb: number) => lb * LB;
const epley = (wLb: number, reps: number, rir: number) => kg(wLb) * (1 + (reps + rir) / 30);

// The reported session: 230 × 6 @ 1 left, 190 × 10 @ 2, 180 × 8 @ 2, then 180 × 7 @ 2.
const best = epley(230, 6, 1);

describe('withinSessionAnchor', () => {
  it('anchors on a rated last set, with one more set of fatigue', () => {
    const last = epley(180, 8, 2);
    expect(withinSessionAnchor({ sessionBestE1RMKg: best, lastSetE1RMKg: last, lastRirLogged: true, setsCompleted: 3 }))
      .toEqual({ e1rmKg: last, fatigueSets: 1 });
  });

  it('keeps the strongest estimate when the last set was not rated', () => {
    const last = epley(180, 8, 2);
    expect(withinSessionAnchor({ sessionBestE1RMKg: best, lastSetE1RMKg: last, lastRirLogged: false, setsCompleted: 3 }))
      .toEqual({ e1rmKg: best, fatigueSets: 3 });
  });
});

describe('rep prediction after a heavy top set (bug report)', () => {
  const common = {
    sessionBestE1RMKg: best,
    setsCompletedThisExercise: 3,
    targetRepRange: [8, 15] as [number, number],
  };

  it('180 × 8 @ 2 left then 180 again predicts about 9–10 to failure, not ~14', () => {
    const maxReps = estimateRepsForWeight(kg(180), {
      ...common,
      lastWeightKg: kg(180),
      lastReps: 8,
      lastRir: 2,
      lastRirLogged: true,
      targetRir: 0,
    });
    expect(maxReps).not.toBeNull();
    expect(maxReps!).toBeGreaterThanOrEqual(8);
    expect(maxReps!).toBeLessThanOrEqual(10);
  });

  it('the next-set suggestion at 2 RIR asks for no more than ~8 reps at 180 lb', () => {
    const rec = recommendSet({
      ...common,
      setsCompletedThisExercise: 4,
      lastWeightKg: kg(180),
      lastReps: 7,
      lastRir: 2,
      lastRirLogged: true,
      targetRir: 2,
      minIncrementKg: kg(5),
    });
    // Whatever load it picks, the implied effort must not exceed what 180 × 7 @ 2 showed.
    const implied = rec.weightKg * (1 + (rec.reps + 2) / 30);
    expect(implied).toBeLessThanOrEqual(epley(180, 7, 2) * 1.02);
  });
});

describe('progression scope for generic machine tags (bug report)', () => {
  it('a custom exercise tagged only "machine" is per-gym', () => {
    expect(deriveProgressionScope({ equipmentRequired: ['machine'], name: 'ISO-Lateral Horizontal Bench Press' })).toBe('local');
  });
  it('an untagged Iso-Lateral / Hammer Strength name is per-gym', () => {
    expect(deriveProgressionScope({ name: 'Iso-Lateral Row' })).toBe('local');
    expect(deriveProgressionScope({ name: 'Hammer Strength Incline Press' })).toBe('local');
  });
  it('a barbell lift stays global', () => {
    expect(deriveProgressionScope({ equipmentRequired: ['barbell', 'flat_bench'], name: 'Barbell Bench Press' })).toBe('global');
  });
});
