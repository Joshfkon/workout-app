import { muscleLabel } from '../muscleLabel';

describe('muscleLabel', () => {
  it('never shows a raw snake_case key', () => {
    expect(muscleLabel('front_delts')).toBe('Front Delts');
    expect(muscleLabel('Front_delts')).toBe('Front Delts');
    expect(muscleLabel('triceps_lat_med')).toBe('Triceps Lateral/Medial');
    expect(muscleLabel('triceps_lateral')).toBe('Triceps (Lateral Head)');
    expect(muscleLabel('some_custom_muscle')).toBe('Some Custom Muscle');
    expect(muscleLabel(null)).toBe('');
  });
});
