import { runHevyImport } from '../runHevyImport';
import type { ParsedHevyWorkout } from '@/services/hevyImport';

/** Minimal chainable Supabase stand-in that records exercise inserts. */
function fakeSupabase() {
  const exerciseInserts: Record<string, unknown>[] = [];
  let nextId = 0;
  const chain = (table: string) => {
    let pending: unknown = null;
    const q: Record<string, unknown> = {};
    const self = () => q;
    for (const m of ['select', 'eq', 'gte', 'lte', 'ilike', 'limit', 'order']) q[m] = self;
    q.insert = (rows: unknown) => {
      pending = rows;
      if (table === 'exercises') exerciseInserts.push(rows as Record<string, unknown>);
      return q;
    };
    q.single = async () => ({ data: { id: `ex-${nextId++}` }, error: null });
    q.maybeSingle = async () => ({ data: null, error: null });
    q.then = (resolve: (v: unknown) => void) => {
      const data = Array.isArray(pending) ? pending.map(() => ({ id: `row-${nextId++}` })) : [];
      resolve({ data, error: null });
    };
    return q;
  };
  return { client: { from: chain } as never, exerciseInserts };
}

const workout = (names: string[]): ParsedHevyWorkout =>
  ({
    title: 'Push',
    startedAt: '2026-11-01T10:00:00.000Z',
    endedAt: '2026-11-01T11:00:00.000Z',
    exercises: names.map((name) => ({ name, sets: [{ type: 'normal', reps: 10, weightKg: 20 }] })),
  }) as unknown as ParsedHevyWorkout;

describe('runHevyImport custom exercise tags', () => {
  it('starts a new custom with the muscles of its close variant, else the keyword guess', async () => {
    const { client, exerciseInserts } = fakeSupabase();
    await runHevyImport(
      client,
      'user-1',
      [workout(['Lateral Raise (Dumbbell)', 'Zercher Carry'])],
      { 'Lateral Raise (Dumbbell)': null, 'Zercher Carry': null },
      () => {},
      { 'Lateral Raise (Dumbbell)': { primary_muscle: 'lateral_delts', secondary_muscles: ['traps'] } }
    );
    const byName = Object.fromEntries(exerciseInserts.map((r) => [r.name as string, r]));
    expect(byName['Lateral Raise (Dumbbell)']).toMatchObject({
      primary_muscle: 'lateral_delts',
      secondary_muscles: ['traps'],
      is_custom: true,
    });
    expect(byName['Zercher Carry'].primary_muscle).toEqual(expect.any(String));
    expect(byName['Zercher Carry']).not.toHaveProperty('secondary_muscles');
  });
});
