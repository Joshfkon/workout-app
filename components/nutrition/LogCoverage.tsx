'use client';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuthUser } from '@/hooks/useAuthUser';
import { createUntypedClient } from '@/lib/supabase/client';

export async function setFoodCoverage(user: string, day: string, status: string) {
  const db = createUntypedClient().from('food_day_reviews');
  const { error } =
    status === 'unconfirmed'
      ? await db.delete().eq('user_id', user).eq('day', day)
      : await db.upsert({ user_id: user, day, status }, { onConflict: 'user_id,day' });
  if (error) throw error;
}

export function LogCoverage({ day }: { day: string }) {
  const { user } = useAuthUser();
  const cache = useQueryClient();
  const id = user?.id;
  const key = ['food-coverage', id, day];
  const q = useQuery({
    queryKey: key,
    enabled: !!id,
    retry: false,
    queryFn: async () => {
      const { data, error } = await createUntypedClient()
        .from('food_day_reviews')
        .select('status')
        .eq('user_id', id!)
        .eq('day', day)
        .maybeSingle();
      if (error) throw error;
      return (data?.status as string) ?? 'unconfirmed';
    },
  });
  const mark = useMutation({
    mutationFn: (status: string) => setFoodCoverage(id!, day, status),
    onSuccess: (_, status) => {
      cache.setQueryData(key, status);
      void cache.invalidateQueries({ queryKey: ['training-review', id] });
    },
  });
  if (!id || !q.data) return null;
  return (
    <div className="mt-2 px-1">
      <label className="flex gap-3 items-center justify-between text-subhead">
        <span>Food log for this day</span>
        <select
          className="bg-fill rounded-xl min-h-[44px] px-3"
          disabled={mark.isPending}
          value={q.data}
          onChange={(e) => mark.mutate(e.target.value)}
        >
          <option value="unconfirmed">Unconfirmed</option>
          <option value="complete">Complete</option>
          <option value="partial">Partial</option>
        </select>
      </label>
      <p className="text-caption text-ink-2">
        Partial days stay in your log and are excluded from training review averages.
      </p>
      {mark.isError && <p role="alert">Could not save. Please try again.</p>}
    </div>
  );
}
