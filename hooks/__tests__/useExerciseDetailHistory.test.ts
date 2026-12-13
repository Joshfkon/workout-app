import { groupExerciseHistory } from '../useExerciseDetailHistory';

jest.mock('@/lib/supabase/client', () => ({}));
jest.mock('@/lib/supabase/authState', () => ({}));

it('uses the recorded set gym and inherits the block or session only for unstamped sets', () => {
  const workout = {
    id: 'session', completed_at: '2026-12-04', is_deload: false,
    location_id: 'home', gym_locations: { name: 'My Basement' },
  };
  const set = { weight_kg: 70.3, reps: 5, rpe: 8, is_warmup: false, set_number: 1, set_type: 'normal' };
  const rows = groupExerciseHistory([
    { id: 'first', workout_sessions: workout, set_logs: [
      set, { ...set, weight_kg: 99.8, location_id: 'away', gym_locations: { name: 'Fitness 19' } },
    ] },
    { id: 'second', workout_sessions: workout, location_id: 'away', gym_locations: { name: 'Fitness 19' },
      set_logs: [{ ...set, weight_kg: 95 }] },
  ]);
  expect(rows).toMatchObject([
    { locationName: 'My Basement', sets: [{ weightKg: 70.3 }] },
    { locationName: 'Fitness 19', sets: [{ weightKg: 99.8 }, { weightKg: 95 }] },
  ]);
});
