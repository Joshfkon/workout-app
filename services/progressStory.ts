import { reviewTraining, shiftDay, collect, type ReviewData } from './trainingReview';
import { photoView } from './photoTimeline';
import type { ProgressPhoto } from '@/types/schema';

export function longView(data: ReviewData, today: string) {
  const latest = reviewTraining(data, today);
  const prior = reviewTraining(data, shiftDay(today, -28));
  const lifts = latest.ranks
    .map((l) => {
      const previous = prior.ranks.find((p) => p.key === l.key);
      const pair = previous?.matched;
      const now = l.matched;
      const steady = !!(pair && now && pair.kg === now.kg && Math.abs(pair.rir - now.rir) <= 0.5);
      const repeat =
        steady && pair && now && pair.delta >= 0.5 && now.delta >= 0.5 && !l.flags && !previous?.flags;
      return { lift: l, previous: pair ?? null, steady, repeat };
    })
    .sort((a, b) => Number(b.repeat) - Number(a.repeat) || Number(b.steady) - Number(a.steady));
  return {
    lifts,
    start: shiftDay(today, -83),
    muscles: latest.muscles.map((m) => {
      const p = prior.muscles.find((x) => x.group === m.group);
      const consistent = lifts.filter((row) => row.steady && row.lift.group === m.group);
      const rising = consistent.filter((row) => row.repeat).length;
      const flat = consistent.filter(
        (row) =>
          row.previous &&
          row.lift.matched &&
          Math.abs(row.previous.delta) < 0.5 &&
          Math.abs(row.lift.matched.delta) < 0.5,
      ).length;
      const trend = !consistent.length
        ? ''
        : rising === consistent.length
          ? 'Reps improved in both comparisons.'
          : flat === consistent.length
            ? 'Reps held steady in both comparisons.'
            : 'Results varied across the three periods.';
      return {
        ...m,
        earlier: p?.previous ?? null,
        previousDelta: p?.delta ?? null,
        trend,
        compared: consistent.length,
      };
    }),
  };
}
type Shot = Pick<ProgressPhoto, 'id' | 'notes' | 'photoDate' | 'weightKg'>;
const daysApart = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000);
export function bestPair(photos: Shot[], anchor: Shot, period: number | 'weight') {
  const view = photoView(anchor.notes);
  if (!view || view === 'Other') return null;
  const options = photos.flatMap((p) => {
    if (p.photoDate >= anchor.photoDate || photoView(p.notes) !== view) return [];
    const days = daysApart(anchor.photoDate, p.photoDate);
    if (period === 'weight') {
      if (!p.weightKg || !anchor.weightKg || days < 28) return [];
      const diff = Math.abs(p.weightKg - anchor.weightKg);
      return diff <= 1 ? [{ p, days, diff }] : [];
    }
    const diff = Math.abs(period - days);
    return diff <= Math.max(7, Math.round(period * 0.2)) ? [{ p, days, diff }] : [];
  });
  return options.sort((a, b) => a.diff - b.diff || b.days - a.days)[0] ?? null;
}

export type StoryEvent = { day: string; label: string; session?: string; photo?: string };
export function progressEvents(data: ReviewData, end: string, weight: (kg: number) => string) {
  const events: StoryEvent[] = [];
  const { lifts } = collect(data, data.since, end);
  for (const l of Array.from(lifts.values())) {
    const best = new Map<number, number>();
    const days = new Map<string, typeof l.samples>();
    for (const s of l.samples) {
      if (s.uncomfortable) continue;
      if (!days.has(s.day)) days.set(s.day, []);
      days.get(s.day)!.push(s);
    }
    for (const day of Array.from(days.keys()).sort()) {
      const samples = days.get(day)!;
      const pr = samples
        .filter((s) => s.kg > (best.get(s.count) ?? Infinity))
        .sort((a, b) => b.kg - a.kg)[0];
      if (pr)
        events.push({
          day,
          label: l.name + ' · ' + weight(pr.kg) + ' × ' + pr.count + ' · ' + l.gym,
          session: pr.session,
        });
      for (const s of samples) best.set(s.count, Math.max(s.kg, best.get(s.count) ?? 0));
    }
  }
  for (const m of data.measures) {
    const parts = (['waist', 'chest', 'left_bicep', 'right_bicep', 'left_thigh', 'right_thigh'] as const)
      .filter((k) => m[k] > 0)
      .map((k) => k.replace('_', ' ') + ' ' + m[k] + ' cm');
    if (parts.length && m.logged_at <= end) events.push({ day: m.logged_at, label: parts.join(' · ') });
  }
  return events.sort((a, b) => b.day.localeCompare(a.day));
}
export function movieCaptions(
  data: ReviewData,
  frames: { day: string; photos: { id: string }[] }[],
  photos: Shot[],
  weight: (kg: number) => string,
) {
  const events = progressEvents(data, frames.at(-1)?.day ?? '', weight);
  return frames.map(({ day, photos: items }) => {
    const first = photos.find((p) => p.id === items[0]?.id);
    const logged = data.weights.filter((w) => w.logged_at === day).at(-1);
    const kg =
      first?.weightKg ?? (logged ? logged.weight / (logged.unit.startsWith('lb') ? 2.20462 : 1) : null);
    const waist = data.measures.filter((m) => m.logged_at === day && m.waist > 0).at(-1)?.waist;
    const record = events.find((e) => e.session && e.day <= day && e.day >= shiftDay(day, -6));
    return [
      kg ? weight(kg) : '',
      waist ? 'Waist ' + waist + ' cm' : '',
      record ? '7d best · ' + record.label.split(' · ').slice(0, 2).join(' ') : '',
    ]
      .filter(Boolean)
      .join('   •   ');
  });
}
