import { readImportPages } from '../importExport';

function fakeQuery(rows: unknown[], calls: string[]) {
  const q = {
    range: (from: number, to: number) => Promise.resolve({ data: rows.slice(from, to + 1), error: null }),
    order: (col: string) => {
      calls.push(col);
      return q;
    },
  };
  return q;
}

describe('readImportPages paging order', () => {
  it('orders by id by default', async () => {
    const calls: string[] = [];
    await readImportPages(() => fakeQuery([{ id: 1 }], calls));
    expect(calls).toEqual(['id']);
  });

  it('uses the given key for tables without an id (food_day_reviews is keyed by day)', async () => {
    const calls: string[] = [];
    const rows = await readImportPages(() => fakeQuery([{ day: '2026-12-16' }], calls), 'day');
    expect(calls).toEqual(['day']);
    expect(rows).toHaveLength(1);
  });
});
