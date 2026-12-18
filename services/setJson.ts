/**
 * Read a set_logs JSONB column (`feedback`, `bodyweight_data`) whatever shape
 * it arrives in.
 *
 * The logger writes these columns with `JSON.stringify`, so production rows
 * hold a JSON *string* inside the jsonb (jsonb_typeof = 'string') and the
 * Supabase client hands back a JS string. Edits and imports write plain
 * objects, so both shapes exist side by side. Reading `row.feedback.form`
 * straight off a string silently gives undefined; every reader of a raw DB
 * row goes through this instead.
 */
export function parseSetJson<T extends object>(raw: unknown): T | null {
  let value = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as T) : null;
}

/** The "BW+25" display breakdown of a set_logs.bodyweight_data value. */
export interface BodyweightBreakdown {
  modification: 'none' | 'weighted' | 'assisted';
  addedWeightKg?: number;
  assistanceWeightKg?: number;
}

/**
 * Display breakdown for a raw `bodyweight_data` column, or undefined.
 * Migration-backfilled rows flagged `_needsReview` keep the effective-load
 * display, as before.
 */
export function bodyweightBreakdown(raw: unknown): BodyweightBreakdown | undefined {
  const bw = parseSetJson<{
    _needsReview?: boolean;
    modification?: BodyweightBreakdown['modification'];
    addedWeightKg?: number;
    assistanceWeightKg?: number;
  }>(raw);
  if (!bw || bw._needsReview || !bw.modification) return undefined;
  return {
    modification: bw.modification,
    addedWeightKg: bw.addedWeightKg,
    assistanceWeightKg: bw.assistanceWeightKg,
  };
}
