import {
  buildExerciseHistories,
  type HistoryBlockRow,
} from '../suggestions';
import { OTHER_LOCATION_SOFTEN_FACTOR } from '@/services/progressionScope';

/** Build a completed-session history block with one working set. */
function block(
  exerciseId: string,
  sessionId: string,
  weightKg: number,
  reps: number,
  locationId: string | null,
  completedAt: string
): HistoryBlockRow {
  return {
    id: `${sessionId}-${exerciseId}`,
    exercise_id: exerciseId,
    workout_sessions: {
      id: sessionId,
      completed_at: completedAt,
      state: 'completed',
      user_id: 'u1',
    },
    set_logs: [
      {
        weight_kg: weightKg,
        reps,
        rpe: 8,
        is_warmup: false,
        set_number: 1,
        set_type: 'normal',
        logged_at: completedAt,
        location_id: locationId,
      },
    ],
  };
}

const CALF = 'calf-machine'; // local scope
const SQUAT = 'squat'; // global scope

const scopeForExercise = (id: string) => (id === CALF ? ('local' as const) : ('global' as const));

describe('buildExerciseHistories — location-scoped calibration', () => {
  it('uses the confirmed basement press and excludes unassigned and away sets', () => {
    const press = 'iso-lateral-horizontal-bench-press';
    const options = {
      currentLocationId: 'basement', confirmedOnly: true, scopeForExercise: () => 'local' as const,
    };
    const home = block(press, 'home', 70.3, 5, null, '2026-12-04');
    home.workout_sessions!.location_id = 'basement';
    const rows = [
      block(press, 'other', 104.3, 6, 'planet-fitness', '2026-12-09'),
      block(press, 'unknown', 99.8, 8, null, '2026-12-08'),
      home,
    ];
    const result = buildExerciseHistories(rows, options)[press];
    expect(result.lastWorkoutSets).toMatchObject([{ weightKg: 70.3, reps: 5 }]);
    expect(result.totalSessions).toBe(1);
    expect(result.personalRecord?.weightKg).toBe(70.3);

    home.location_id = 'annex';
    const empty = buildExerciseHistories(rows, options)[press];
    expect(empty.lastWorkoutSets).toEqual([]);
    expect(empty.estimatedE1RM).toBe(0);
    expect(empty.estimatedFromOtherLocation).toBeFalsy();
  });

  // A machine with no confirmed sets here stays empty (no borrowed history,
  // PR or progression — #906), but carries a softened estimate from the
  // other gym so the starting weight can be an educated guess.
  it('offers a softened other-gym estimate without borrowing the history', () => {
    const pulldown = 'lat-pulldown';
    const options = {
      currentLocationId: 'basement', confirmedOnly: true, scopeForExercise: () => 'local' as const,
    };
    const rows = [
      block(pulldown, 'pf2', 60, 10, 'planet-fitness', '2026-12-09'),
      block(pulldown, 'pf1', 58, 10, 'planet-fitness', '2026-12-02'),
    ];
    const here = buildExerciseHistories(rows, options)[pulldown];
    const global = buildExerciseHistories(rows)[pulldown];

    expect(here.totalSessions).toBe(0);
    expect(here.lastWorkoutSets).toEqual([]);
    expect(here.estimatedE1RM).toBe(0);
    expect(here.personalRecord).toBeNull();
    expect(here.otherLocationE1RMKg).toBeCloseTo(global.estimatedE1RM * OTHER_LOCATION_SOFTEN_FACTOR, 5);
    expect(here.otherLocationId).toBe('planet-fitness');
  });

  it('offers no other-gym estimate once this gym has confirmed sets', () => {
    const pulldown = 'lat-pulldown';
    const options = {
      currentLocationId: 'basement', confirmedOnly: true, scopeForExercise: () => 'local' as const,
    };
    const rows = [
      block(pulldown, 'pf', 60, 10, 'planet-fitness', '2026-12-09'),
      block(pulldown, 'home', 40, 10, 'basement', '2026-12-10'),
    ];
    const here = buildExerciseHistories(rows, options)[pulldown];
    expect(here.totalSessions).toBe(1);
    expect(here.otherLocationE1RMKg).toBeUndefined();
  });

  it('keeps the local record after ten newer sessions at another gym', () => {
    const rows = Array.from({ length: 10 }, (_, i) =>
      block(CALF, 'b' + i, 100, 8, 'B', '2026-01-12'));
    rows.push(block(CALF, 'a', 50, 8, 'A', '2026-01-01'));
    const history = buildExerciseHistories(rows, { currentLocationId: 'A', scopeForExercise })[CALF];
    expect(history.personalRecord?.weightKg).toBe(50);
    expect(history.lastWorkoutSets[0].weightKg).toBe(50);
    expect(history.estimatedFromOtherLocation).toBe(false);
  });

  it('local exercise at location A ignores location B loads (two tracks)', () => {
    const blocks = [
      block(CALF, 's1', 100, 12, 'A', '2026-01-02'),
      block(CALF, 's2', 140, 12, 'B', '2026-01-03'),
    ];
    const atA = buildExerciseHistories(blocks, { currentLocationId: 'A', scopeForExercise });
    const atB = buildExerciseHistories(blocks, { currentLocationId: 'B', scopeForExercise });

    // A's track only sees the 100kg set; B's only the 140kg set.
    expect(atA[CALF].lastWorkoutSets).toEqual([
      expect.objectContaining({ weightKg: 100, reps: 12, rpe: 8 }),
    ]);
    expect(atA[CALF].estimatedFromOtherLocation).toBe(false);
    expect(atB[CALF].lastWorkoutSets).toEqual([
      expect.objectContaining({ weightKg: 140, reps: 12, rpe: 8 }),
    ]);
    // The two tracks produce different e1RMs.
    expect(atA[CALF].estimatedE1RM).toBeLessThan(atB[CALF].estimatedE1RM);
  });

  it('first session at a new location softens + flags the estimate', () => {
    const blocks = [block(CALF, 's1', 100, 10, 'B', '2026-01-02')];
    const unscoped = buildExerciseHistories(blocks); // full history e1RM
    const atNew = buildExerciseHistories(blocks, { currentLocationId: 'A', scopeForExercise });

    expect(atNew[CALF].estimatedFromOtherLocation).toBe(true);
    expect(atNew[CALF].personalRecord).toBeNull();
    expect(atNew[CALF].calibrationNote).toMatch(/starting point/i);
    // Softened ~10% below the raw cross-location e1RM.
    expect(atNew[CALF].estimatedE1RM).toBeCloseTo(
      unscoped[CALF].estimatedE1RM * OTHER_LOCATION_SOFTEN_FACTOR
    );
  });

  it('global (barbell) exercise keeps a single cross-location track', () => {
    const blocks = [
      block(SQUAT, 's1', 100, 5, 'A', '2026-01-02'),
      block(SQUAT, 's2', 120, 5, 'B', '2026-01-03'),
    ];
    const atA = buildExerciseHistories(blocks, { currentLocationId: 'A', scopeForExercise });
    expect(atA[SQUAT].progressionScope).toBe('global');
    expect(atA[SQUAT].estimatedFromOtherLocation).toBe(false);
    // Best e1RM comes from the 120kg set logged at B — proving no scoping.
    const unscoped = buildExerciseHistories(blocks);
    expect(atA[SQUAT].estimatedE1RM).toBe(unscoped[SQUAT].estimatedE1RM);
  });

  it('legacy null-location sets count toward the most-used location', () => {
    const blocks = [
      // Blocks arrive most-recent-first (query order). Most sets logged at A →
      // legacy nulls attributed to A; the newest set is the null-location one.
      block(CALF, 's3', 110, 12, null, '2026-01-03'),
      block(CALF, 's2', 95, 12, 'A', '2026-01-02'),
      block(CALF, 's1', 90, 12, 'A', '2026-01-01'),
    ];
    const atA = buildExerciseHistories(blocks, { currentLocationId: 'A', scopeForExercise });
    // The null-location 110kg set is attributed to A and is the most recent.
    expect(atA[CALF].lastWorkoutSets).toEqual([
      expect.objectContaining({ weightKg: 110, reps: 12, rpe: 8 }),
    ]);
    expect(atA[CALF].estimatedFromOtherLocation).toBe(false);
  });

  it('without scope options, behavior is the legacy full-history read', () => {
    const blocks = [
      block(CALF, 's1', 100, 12, 'A', '2026-01-02'),
      block(CALF, 's2', 140, 12, 'B', '2026-01-03'),
    ];
    const unscoped = buildExerciseHistories(blocks);
    expect(unscoped[CALF].progressionScope).toBeUndefined();
    // Sees the heaviest set regardless of location.
    expect(unscoped[CALF].personalRecord?.weightKg).toBe(140);
  });
});
