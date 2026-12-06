/**
 * The "incomplete custom exercises" banner must not count merged-away
 * (soft-deleted) duplicates: they are hidden from the library, so the user
 * could never find or complete them.
 */
const calls: Array<[string, unknown, unknown?]> = [];
let rows: unknown[] = [];

function chain(): Record<string, unknown> {
  const q: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'is']) {
    q[m] = (a: unknown, b?: unknown) => {
      calls.push([m, a, b]);
      return q;
    };
  }
  q.then = (resolve: (v: unknown) => unknown) => resolve({ data: rows, error: null });
  return q;
}

jest.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    from: () => chain(),
  }),
}));

import { getIncompleteExercises } from '@/lib/actions/exercise-completion';

describe('getIncompleteExercises', () => {
  beforeEach(() => {
    calls.length = 0;
    rows = [];
  });

  it("reads only the user's live custom exercises", async () => {
    await getIncompleteExercises();
    expect(calls).toContainEqual(['eq', 'created_by', 'u1']);
    expect(calls).toContainEqual(['eq', 'is_custom', true]);
    expect(calls).toContainEqual(['is', 'deleted_at', null]);
  });
});
