/**
 * Headline for the "Weight logged" sheet Home opens after a weigh-in: the
 * saved weight and its change since the previous weigh-in (the newest entry
 * dated before it), both in the display unit. Pure.
 */
import { getDisplayWeight } from '@/lib/weightUtils';

export interface WeighInHistoryEntry {
  date: string;
  weight: number;
  unit: string;
}

export interface WeighInChange {
  /** The saved weigh-in, display unit, one decimal. */
  weight: number;
  /** Newest weigh-in dated before the saved one, or null for a first entry. */
  previous: { date: string; weight: number } | null;
  /** weight − previous.weight, one decimal; null without a previous entry. */
  delta: number | null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

function toDisplay(entry: WeighInHistoryEntry, unit: 'lb' | 'kg'): number {
  const stored = entry.unit === 'kg' || entry.unit === 'lb' ? entry.unit : null;
  return round1(getDisplayWeight(entry.weight, stored, unit));
}

export function weighInChange(
  history: readonly WeighInHistoryEntry[],
  savedDate: string,
  unit: 'lb' | 'kg'
): WeighInChange | null {
  const day = (d: string) => d.slice(0, 10);
  const saved = history.find((e) => day(e.date) === day(savedDate));
  if (!saved) return null;

  const earlier = history
    .filter((e) => day(e.date) < day(savedDate))
    .sort((a, b) => day(a.date).localeCompare(day(b.date)));
  const prev = earlier[earlier.length - 1];

  const weight = toDisplay(saved, unit);
  if (!prev) return { weight, previous: null, delta: null };

  const previous = { date: day(prev.date), weight: toDisplay(prev, unit) };
  return { weight, previous, delta: round1(weight - previous.weight) };
}
