/** @jest-environment jsdom */
import { fetchJournal, commitJournal } from '../useExperiment';
import { createUntypedClient } from '@/lib/supabase/client';
import { readTrial, saveTrial } from '@/lib/training/trial';

jest.mock('@/lib/supabase/client', () => ({ createUntypedClient: jest.fn() }));
const trial = { start: '2026-12-01', group: 'chest', weekly: 5, change: 1, applied: {} };
const db = {
  from: jest.fn().mockReturnThis(),
  select: jest.fn().mockReturnThis(),
  eq: jest.fn().mockReturnThis(),
  insert: jest.fn().mockReturnThis(),
  update: jest.fn().mockReturnThis(),
  maybeSingle: jest.fn(),
};
beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  (createUntypedClient as jest.Mock).mockReturnValue(db);
});
test('missing migration keeps local experiments and history scoped to one user', async () => {
  db.maybeSingle.mockResolvedValue({ error: { code: 'PGRST205' } });
  const first = await fetchJournal('one');
  expect(first.local).toBe(true);
  const next = await commitJournal('one', first, trial);
  expect((await fetchJournal('one')).active).toEqual(trial);
  await commitJournal('one', next, null, {
    trial,
    start: trial.start,
    group: trial.group,
    end: '2026-12-04',
    summary: '',
    decision: 'Stopped',
  });
  expect((await fetchJournal('one')).history).toHaveLength(1);
  expect((await fetchJournal('two')).history).toHaveLength(0);
  expect(db.insert).not.toHaveBeenCalled();
});
test('no fallback on connection failure and no clearing local data until the first successful save', async () => {
  saveTrial('one', trial);
  db.maybeSingle
    .mockResolvedValueOnce({ error: { code: 'network' } })
    .mockResolvedValueOnce({ data: null })
    .mockResolvedValueOnce({ error: { code: '23505' } })
    .mockResolvedValueOnce({ data: { revision: 1 } });
  await expect(fetchJournal('one')).rejects.toMatchObject({ code: 'network' });
  const before = await fetchJournal('one');
  expect(before.active).toEqual(trial);
  await expect(commitJournal('one', before, trial)).rejects.toThrow();
  expect(readTrial('one')).toEqual(trial);
  await commitJournal('one', before, trial);
  expect(readTrial('one')).toBeNull();
});
test('a stale account revision cannot reserve a second workout', async () => {
  db.maybeSingle.mockResolvedValue({ data: null, error: null });
  await expect(
    commitJournal(
      'one',
      { revision: 3, active: trial, history: [] },
      { ...trial, applied: { 0: 'workout' } },
    ),
  ).rejects.toThrow();
  expect(db.eq).toHaveBeenCalledWith('user_id', 'one');
  expect(db.eq).toHaveBeenCalledWith('revision', 3);
  expect(db.update).toHaveBeenCalledWith(expect.objectContaining({ revision: 4 }));
});
