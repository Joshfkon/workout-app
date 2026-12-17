import { rirFromFeedback } from '@/services/effectiveVolume';

/** Compare only rated, normal sets of the same exercise at the same location.
 * We store the difference from the prescribed effort, so a planned RIR
 * ramp (e.g. 3, 2, 1) is not itself evidence of accumulating fatigue. */
export type EffortSamples = Record<string, number[]>;

export function recordEffort(samples: EffortSamples, exercise: string, target: number,
  set: { feedback?: unknown; location_id?: string | null; set_type?: string | null; is_warmup: boolean }) {
  if (set.is_warmup || (set.set_type ?? 'normal') !== 'normal' || !Number.isFinite(target)) return;
  // An untouched preset equals the plan, so it says nothing about drift from it.
  const rir = rirFromFeedback(set.feedback, { untouchedPreset: 'unrated' });
  if (rir == null || rir < 0 || rir > 4) return;
  const key = JSON.stringify([exercise, set.location_id ?? null]);
  (samples[key] ??= []).push(rir - Math.min(4, Math.max(0, target)));
}

/** Equal exercise weights keep shifts in exercise mix out of the trend.
 * Require at least two observations of each lift in every compared week. */
export function matchedEffort(weeks: EffortSamples[]): number[] | null {
  if (!weeks.length) return null;
  const common = Object.keys(weeks[0]).filter(key => weeks.every(w => w[key]?.length >= 2));
  if (!common.length) return null;
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  return weeks.map(week => mean(common.map(key => mean(week[key]))));
}
