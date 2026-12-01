import {
  groundedConfidence,
  pickReferenceExercises,
  renderReferenceSection,
  tidyMuscleLists,
} from '../aiGrounding';
import { renderPrompt } from '../exercise-ai-completion';
import { incompleteCustomExercises, MUSCLES_GUESSED, MUSCLES_UNRESOLVED } from '../incompleteExercises';

const LIB = [
  { name: 'Close Grip Bench Press', primary_muscle: 'triceps_lat_med', secondary_muscles: ['chest', 'front_delts'], equipment: 'barbell' },
  { name: 'Skull Crusher', primary_muscle: 'triceps_long', secondary_muscles: ['triceps_lat_med'], equipment: 'barbell' },
  { name: 'Rope Tricep Pushdown', primary_muscle: 'triceps_lat_med', secondary_muscles: ['triceps_long'], equipment: 'cable' },
  { name: 'Barbell Bench Press', primary_muscle: 'chest_lower', secondary_muscles: ['front_delts', 'triceps_lat_med'], equipment: 'barbell' },
  { name: 'Barbell Back Squat', primary_muscle: 'quads', secondary_muscles: ['glutes'], equipment: 'barbell' },
  { name: 'Lying Leg Curl', primary_muscle: 'hamstrings', secondary_muscles: [], equipment: 'machine' },
];

describe('pickReferenceExercises', () => {
  it('shows the model same-region exercises even when no name is close (JM Press)', () => {
    const refs = pickReferenceExercises({ name: 'JM Press', primaryMuscle: 'triceps' }, LIB);
    const names = refs.map((r) => r.name);
    expect(names).toEqual(expect.arrayContaining(['Close Grip Bench Press', 'Skull Crusher', 'Rope Tricep Pushdown']));
    expect(names).not.toContain('Barbell Back Squat');
  });

  it('ranks a close name first and skips the exercise itself', () => {
    const refs = pickReferenceExercises({ name: 'Close Grip Bench Press', primaryMuscle: 'triceps' }, [
      ...LIB,
      { name: 'close grip bench press', primary_muscle: 'triceps', secondary_muscles: [] },
    ]);
    expect(refs[0].name).toBe('Barbell Bench Press');
    expect(refs.some((r) => r.name.toLowerCase() === 'close grip bench press')).toBe(false);
  });

  it('renders verified tags into a prompt section, and nothing when there are no references', () => {
    const section = renderReferenceSection(pickReferenceExercises({ name: 'JM Press', primaryMuscle: 'triceps' }, LIB));
    expect(section).toContain('- Close Grip Bench Press (barbell): primary triceps_lat_med; secondary chest, front_delts');
    expect(section).toContain('mirror its primary and secondary muscles');
    expect(renderReferenceSection([])).toBe('');
  });
});

describe('groundedConfidence', () => {
  const close = [{ ...LIB[1], similarity: 0.8 }];
  const far = [{ ...LIB[1], similarity: 0.2 }];
  it("caps the model's own 'high' at medium when nothing in the library is close", () => {
    expect(groundedConfidence('high', far, 'triceps', 'triceps_long')).toBe('medium');
    expect(groundedConfidence('high', [], 'triceps', 'triceps_long')).toBe('medium');
    expect(groundedConfidence('high', close, 'triceps', 'triceps_long')).toBe('high');
  });
  it('is low when the primary lands outside the region the user picked, unless that was only a guess', () => {
    expect(groundedConfidence('high', close, 'triceps', 'chest_lower')).toBe('low');
    expect(groundedConfidence('high', close, null, 'abs_rectus')).toBe('high');
  });
});

describe('tidyMuscleLists', () => {
  it('drops secondaries that are the primary again and stabilizers already listed as movers; keeps distinct heads', () => {
    const out = tidyMuscleLists({
      primaryMuscleDetailed: 'triceps_long',
      secondaryMuscles: ['triceps_long', 'triceps_lateral', 'triceps_medial', 'front_delts'],
      stabilizers: ['front_delts', 'rotator_cuff'],
    } as unknown as Parameters<typeof tidyMuscleLists>[0]);
    // lateral + medial are one volume muscle (triceps_lat_med): kept once.
    expect(out.secondaryMuscles).toEqual(['triceps_lateral', 'front_delts']);
    expect(out.stabilizers).toEqual(['rotator_cuff']);
  });
});

describe('prompt', () => {
  it('tells the model a guessed primary is only a guess, and follows the pressing rule for triceps', () => {
    const guessed = renderPrompt({ name: '90/90 Leg Lift', primaryMuscle: 'back', equipment: 'bodyweight', primaryMuscleIsGuess: true });
    expect(guessed).toContain('back (only a rough guess from the name');
    const chosen = renderPrompt({ name: 'JM Press', primaryMuscle: 'triceps', equipment: 'barbell' });
    expect(chosen).toContain('- Primary Muscle (general): triceps\n');
    expect(chosen).toMatch(/Pressing \(close-grip bench, JM press.*\) = triceps_lateral primary/);
  });
});

describe('incompleteCustomExercises', () => {
  const full = { spinal_loading: 'low', hypertrophy_tier: 'B', position_stress: {}, contraindications: [] };
  it('puts muscle problems first, and no longer flags empty stabilizers', () => {
    const out = incompleteCustomExercises([
      { id: 'a', name: 'Alpha Curl', primary_muscle: 'biceps', secondary_muscles: ['forearms'], ...full },
      { id: 'b', name: 'Beta Press', primary_muscle: 'chest', secondary_muscles: ['front_delts'], ...full, spinal_loading: null },
      { id: 'c', name: '90/90 Leg Lift', primary_muscle: 'back', secondary_muscles: [], ...full },
      { id: 'd', name: 'Mystery', primary_muscle: 'nonsense_muscle', secondary_muscles: [], ...full },
    ]);
    expect(out.map((e) => e.id)).toEqual(['d', 'c', 'b']);
    expect(out[0].missingFields[0]).toBe(MUSCLES_UNRESOLVED);
    expect(out[1].missingFields[0]).toBe(MUSCLES_GUESSED);
    expect(out.flatMap((e) => e.missingFields)).not.toContain('Stabilizer muscles');
  });
});
