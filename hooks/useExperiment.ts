'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createUntypedClient } from '@/lib/supabase/client';
import { readTrial, saveTrial, type Trial } from '@/lib/training/trial';

export type Result = {
  group: string;
  start: string;
  end: string;
  decision: string;
  summary: string;
  trial: Trial;
};
export type Journal = { revision: number; active: Trial | null; history: Result[]; local?: boolean };
const table = 'training_experiments';
const archiveKey = (user: string) => 'hypertrack.trial.history.v1.' + user;
function localHistory(user: string): Result[] {
  try {
    const values = JSON.parse(localStorage.getItem(archiveKey(user)) ?? '[]');
    return Array.isArray(values)
      ? values.filter((r) => r?.trial && typeof r.group === 'string').slice(0, 12)
      : [];
  } catch {
    return [];
  }
}

export async function fetchJournal(user: string): Promise<Journal> {
  const { data, error } = await createUntypedClient()
    .from(table)
    .select('revision,active,history')
    .eq('user_id', user)
    .maybeSingle();
  if (error && error.code !== 'PGRST205' && error.code !== '42P01') throw error;
  if (data) return data as Journal;
  // Older deployments have device-local experiments. Never fall back on
  // a transient network failure, which could create two active trials.
  return { revision: 0, active: readTrial(user), history: localHistory(user), local: !!error };
}

export async function commitJournal(
  user: string,
  prev: Journal,
  active: Trial | null,
  result?: Result,
): Promise<Journal> {
  const history = result ? [result, ...prev.history].slice(0, 12) : prev.history;
  if (prev.local) {
    saveTrial(user, active);
    if (result) localStorage.setItem(archiveKey(user), JSON.stringify(history));
    return { ...prev, active, history };
  }
  const next = { active, history, revision: prev.revision + 1 };
  const db = createUntypedClient().from(table);
  const query =
    prev.revision === 0
      ? db.insert({ user_id: user, ...next })
      : db.update(next).eq('user_id', user).eq('revision', prev.revision);
  const { data, error } = await query.select('revision').maybeSingle();
  if (error || !data) throw new Error('Could not save. Refresh the review before retrying.');
  try {
    saveTrial(user, null);
    localStorage.removeItem(archiveKey(user));
  } catch {
    /* The account record supersedes the legacy cache. */
  }
  return next;
}

export function useExperiment(user: string) {
  const client = useQueryClient();
  const key = ['training-experiment', user];
  const q = useQuery({
    queryKey: key,
    queryFn: () => fetchJournal(user),
    enabled: !!user,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    retry: 1,
  });
  const mutation = useMutation({
    networkMode: 'always',
    mutationFn: ({ before, active, result }: { before: Journal; active: Trial | null; result?: Result }) =>
      commitJournal(user, before, active, result),
    onSuccess: (journal) => {
      client.setQueryData(key, journal);
    },
    onError: () => {
      void client.invalidateQueries({ queryKey: key });
    },
  });
  const save = async (active: Trial | null, result?: Result, before = q.data) => {
    if (!before) throw Error('Wait for your saved changes.');
    if (!before.local && typeof navigator !== 'undefined' && !navigator.onLine)
      throw Error('Reconnect to save the trial.');
    await client.cancelQueries({ queryKey: key });
    return mutation.mutateAsync({ before, active, result });
  };
  return {
    trial: q.data?.active ?? null,
    history: q.data?.history ?? [],
    ready: !!q.data && !q.isError && !mutation.isPending,
    local: q.data?.local,
    error: q.isError,
    save,
    refresh: q.refetch,
  };
}
