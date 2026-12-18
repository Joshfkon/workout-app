import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * The user's most recent DEXA body-fat percentage, or null.
 *
 * Body fat lives only on `dexa_scans`; `users` has no `body_fat_percent`
 * column. Selecting it from `users` made the whole profile query fail, so
 * callers silently ran on default weight / landmarks / preferences.
 */
export async function fetchLatestBodyFatPercent(
  supabase: SupabaseClient,
  userId: string
): Promise<number | null> {
  try {
    const { data, error } = await supabase
      .from('dexa_scans')
      .select('body_fat_percent')
      .eq('user_id', userId)
      .order('scan_date', { ascending: false })
      .limit(5);
    if (error || !Array.isArray(data)) return null;
    for (const row of data as Array<{ body_fat_percent: number | string | null }>) {
      const pct = Number(row.body_fat_percent);
      if (row.body_fat_percent != null && Number.isFinite(pct) && pct > 0 && pct < 70) return pct;
    }
    return null;
  } catch {
    // Body fat only refines a cold-start estimate; never block a session on it.
    return null;
  }
}
