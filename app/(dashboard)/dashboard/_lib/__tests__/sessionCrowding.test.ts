import { CROWDED_SESSION_SETS, crowdedMuscleLine, findCrowdedMuscles } from '../sessionCrowding';
import type { WeeklyVolumeBlockRow } from '../weeklyVolume';

type Block = WeeklyVolumeBlockRow & { session: string | null };

const block = (session: string | null, id: string, primary: string, sets: number, warmups = 0): Block => ({
  session,
  exercises: { id, name: id, primary_muscle: primary, secondary_muscles: [] },
  set_logs: [
    ...Array.from({ length: sets }, (_, i) => ({ id: `${session}-${id}-${i}`, is_warmup: false })),
    ...Array.from({ length: warmups }, (_, i) => ({ id: `${session}-${id}-w${i}`, is_warmup: true })),
  ],
});

describe('findCrowdedMuscles', () => {
  it('uses the plan builder ceiling of 12', () => {
    expect(CROWDED_SESSION_SETS).toBe(12);
  });

  it('flags a muscle that got more than 12 sets in one workout, judged per workout', () => {
    const blocks = [
      // Monday: 18 chest sets in one workout.
      block('mon', 'bench', 'chest', 10),
      block('mon', 'fly', 'chest', 8),
      // Thursday: 8 more. 26 for the week, but no single day is crowded twice.
      block('thu', 'bench', 'chest', 8),
      // Back: 12 sets in one workout is AT the ceiling, not over it.
      block('mon', 'row', 'back', 12),
    ];
    const crowded = findCrowdedMuscles(blocks, (b) => b.session);
    expect(crowded.chest).toEqual({ sessions: 1, maxSets: 18 });
    expect(crowded.back).toBeUndefined();
  });

  it('does not flag 20 weekly sets spread over two workouts', () => {
    const blocks = [block('mon', 'bench', 'chest', 10), block('thu', 'bench', 'chest', 10)];
    expect(findCrowdedMuscles(blocks, (b) => b.session)).toEqual({});
  });

  it('counts each crowded workout and keeps the highest; ignores warm-ups and blocks without a workout', () => {
    const blocks = [
      block('w1', 'squat', 'quads', 14, 4),
      block('w2', 'squat', 'quads', 16),
      block(null, 'squat', 'quads', 30),
    ];
    expect(findCrowdedMuscles(blocks, (b) => b.session).quads).toEqual({ sessions: 2, maxSets: 16 });
  });
});

describe('crowdedMuscleLine', () => {
  it('names one workout plainly', () => {
    expect(crowdedMuscleLine({ sessions: 1, maxSets: 18 })).toBe(
      '18 sets in one workout. Past about 12, splitting them over two days tends to keep the extra sets productive.'
    );
  });
  it('summarizes several workouts', () => {
    expect(crowdedMuscleLine({ sessions: 3, maxSets: 16.5 })).toMatch(/^Over 12 sets in one workout 3 times \(up to 16\.5\)\./);
  });
});
