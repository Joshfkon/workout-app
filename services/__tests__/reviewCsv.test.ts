import {
  exportToLoseItCSV,
  parseLoseItCSV,
  exportToStrongCSV,
  parseStrongCSV,
  readImportPages,
} from '../importExport';
test('food CSV retains date, meal and embedded quotes', () => {
  const row = {
    date: '2026-12-01',
    meal: 'dinner',
    name: 'Rice, "cooked"',
    calories: 200,
    fat: 1,
    protein: 5,
    carbs: 30,
  };
  expect(parseLoseItCSV(exportToLoseItCSV([row]))[0]).toMatchObject(row);
});
test('two same-day sessions keep separate starts and warm-ups', () => {
  const sessions = ['08', '13'].map((hour) => ({
    date: '2026-12-01T' + hour + ':00:00Z',
    workoutName: 'Gym',
    exercises: [{ name: 'Row', sets: [{ weight: 10, reps: 8, isWarmup: true }] }],
  }));
  const result = parseStrongCSV(exportToStrongCSV(sessions));
  expect(result.map((w) => w.date)).toEqual(sessions.map((w) => w.date));
  expect(result[0].exercises[0].sets[0].isWarmup).toBe(true);
});
test('a later page failing never produces a partial backup', async () => {
  const page = () => ({
    order() {
      return this;
    },
    range(i: number) {
      return i === 0 ? { data: Array(500).fill({}) } : { error: new Error('failure') };
    },
  });
  await expect(readImportPages(page)).rejects.toThrow('failure');
});
