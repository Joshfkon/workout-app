import type { SupabaseClient } from '@supabase/supabase-js';

/** Delete only sessions returned by this invocation. The two foreign keys
 * cascade to blocks and sets. Never remove preexisting sessions or exercises. */
export async function undoImport(db: SupabaseClient, user: string, ids: string[]) {
  try {
    for (let i = 0; i < ids.length; i += 50) {
      const batch = ids.slice(i, i + 50);
      const { error, count } = await db
        .from('workout_sessions')
        .delete({ count: 'exact' })
        .eq('user_id', user)
        .in('id', batch);
      if (error || count !== batch.length) return false;
    }
    return true;
  } catch {
    return false;
  }
}
