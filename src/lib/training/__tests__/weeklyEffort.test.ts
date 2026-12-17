import { recordEffort, type EffortSamples } from '../weeklyEffort';
import { calculateRirDrift, type MuscleVolumeData } from '../adaptive-volume';
import { isRirLogged } from '@/services/setRecommender';
import { rirFromFeedback } from '@/services/effectiveVolume';

function week(target: number, actual: number, gym = 'A', source?: string) {
  const samples: EffortSamples = {};
  for (let i = 0; i < 3; i++) recordEffort(samples, 'press', target, {
    location_id: gym, feedback: JSON.stringify({ repsInTank: actual, rirSource: source }), is_warmup: false,
  });
  return { averageRIR: actual, effortByExercise: samples } as MuscleVolumeData;
}

test('planned effort increases alone should not trigger a fatigue warning', () => {
  expect(calculateRirDrift([week(3,3), week(2,2), week(1,1)]).drift).toBe(0);
  expect(calculateRirDrift([week(3,3), week(3,2), week(3,1)]).significance).toBe('concerning');
});

test('different machines and untouched targets are not comparable ratings', () => {
  expect(calculateRirDrift([week(3,3), week(3,2), week(3,0,'B')]).drift).toBe(0);
  expect(calculateRirDrift([week(3,3), week(3,2), week(3,0,'A','target')]).drift).toBe(0);
  // Untouched presets carry no drift signal (they equal the plan), but logging
  // with the preset is still the lifter's rating for volume and set anchoring.
  const feedback = { repsInTank: 2, rirSource: 'target' };
  expect(rirFromFeedback(feedback, { untouchedPreset: 'unrated' })).toBeNull();
  expect(rirFromFeedback(feedback)).toBe(2);
  expect(isRirLogged({ feedback, rpe: 7.5 })).toBe(true);
  expect(isRirLogged({ feedback: { repsInTank: 2 }, rpe: 7.5 })).toBe(true);
});
