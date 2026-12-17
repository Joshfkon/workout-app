'use client';
import { useQuery } from '@tanstack/react-query';
import { createUntypedClient } from '@/lib/supabase/client';
import { getLocalDateString } from '@/lib/utils';
import { readImportPages } from '@/services/importExport';
import { shiftDay, type ReviewData, type ReviewSession } from '@/services/trainingReview';

/** Paging order for tables without an `id` column (keyed by user + day). */
const PAGE_KEY: Record<string, string> = { food_day_reviews: 'day' };

export async function loadReview(user: string, since: string, until: string): Promise<ReviewData> {
  const db = createUntypedClient();
  const missing: string[] = [];
  async function optional(table: string, fields: string, date?: string) {
    try {
      return await readImportPages(() => {
        const q = db.from(table).select(fields).eq('user_id', user);
        return date ? q.gte(date, since).lte(date, until).order(date) : q;
      }, PAGE_KEY[table] ?? 'id');
    } catch {
      missing.push(table.replaceAll('_', ' '));
      return [];
    }
  }
  const [raw, feedback, food, sleep, weights, measures, phases, gyms, foodCoverage] = await Promise.all([
    readImportPages<ReviewSession & { completed_at: string }>(() =>
      db
        .from('workout_sessions')
        .select(
          'id,completed_at,is_deload,duration_seconds,exercise_blocks(id,target_sets,exercises(id,name,exercise_type,primary_muscle,secondary_muscles,is_bodyweight),set_logs(is_warmup,set_type,weight_kg,reps,location_id,feedback))',
        )
        .eq('user_id', user)
        .eq('state', 'completed')
        .gte('completed_at', new Date(since + 'T00:00:00').toISOString())
        .lt('completed_at', new Date(shiftDay(until, 1) + 'T00:00:00').toISOString())
        .order('completed_at'),
    ),
    optional('session_muscle_feedback', 'session_id,muscle_group,soreness_before,workload'),
    optional('food_log', 'logged_at,calories,protein', 'logged_at'),
    optional('sleep_log', 'local_day,hours', 'local_day'),
    optional('weight_log', 'logged_at,weight,unit', 'logged_at'),
    optional(
      'body_measurements',
      'logged_at,waist,chest,left_bicep,right_bicep,left_thigh,right_thigh',
      'logged_at',
    ),
    optional('training_phases', 'start_day,end_day,phase_type'),
    optional('gym_locations', 'id,name'),
    optional('food_day_reviews', 'day,status', 'day'),
  ]);
  return {
    user,
    since,
    missing,
    feedback,
    food,
    foodCoverage,
    sleep,
    weights,
    measures,
    phases,
    gyms,
    sessions: raw.map((s) => ({ ...s, day: getLocalDateString(new Date(s.completed_at)) })),
  };
}

export function useTrainingReview(user?: string | null, days = 196) {
  const end = getLocalDateString();
  const start = shiftDay(end, 1 - days);
  return useQuery({
    queryKey: ['training-review', user, start, end],
    enabled: !!user,
    queryFn: () => loadReview(user!, start, end),
    staleTime: 120000,
    retry: 1,
  });
}
