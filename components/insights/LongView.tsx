'use client';
import { useMemo } from 'react';
import { longView } from '@/services/progressStory';
import { signed, type ReviewData } from '@/services/trainingReview';
export function LongView({
  data,
  today,
  format,
  review,
  trial,
}: {
  data: ReviewData;
  today: string;
  format: (kg: number) => string;
  review: (group: string) => void;
  trial: boolean;
}) {
  const report = useMemo(() => longView(data, today), [data, today]);
  return (
    <section className="space-y-4">
      <div className="rounded-card bg-card p-4 space-y-2">
        <h2 className="text-title font-semibold">12-week training report</h2>
        <p className="text-caption text-ink-2">
          {report.start} – {today} · Three consecutive four-week periods, oldest first. Performance trends
          don’t measure muscle growth.
        </p>
      </div>
      <h3 className="text-headline font-semibold">Weekly sets by muscle</h3>
      {!report.muscles.length && <p>Log a workout to start your report.</p>}
      {report.muscles.map((m) => (
        <div key={m.group} className="bg-card rounded-card p-4 space-y-2">
          <div className="flex items-center justify-between">
            <strong className="capitalize">{m.group}</strong>
            <span className="tabular-nums">
              {m.earlier ?? '—'} → {m.previous} → {m.weekly}
            </span>
          </div>
          <div className="flex gap-2" aria-hidden>
            {[m.earlier, m.previous, m.weekly].map((n, i) => (
              <div key={i} className="bg-fill h-1.5 rounded-full flex-1">
                <div
                  className={'h-full rounded-full ' + (i === 2 ? 'bg-action' : 'bg-action/50')}
                  style={{
                    width: (100 * (n ?? 0)) / Math.max(1, m.earlier ?? 0, m.previous, m.weekly) + '%',
                  }}
                />
              </div>
            ))}
          </div>
          {m.trend && (
            <p className="font-medium text-subhead">
              {m.compared} comparable {m.compared === 1 ? 'lift' : 'lifts'} · {m.trend}
            </p>
          )}
          <p className="text-caption text-ink-2">
            Average rep changes · {m.previousDelta == null ? '—' : signed(m.previousDelta)} /{' '}
            {m.delta == null ? '—' : signed(m.delta)} · {m.stressed} recent recovery flags
          </p>
          <p className="text-subhead">
            {trial && m.change ? 'Review your current trial before adjusting again.' : m.advice}
          </p>
          {!!m.change && !trial && (
            <button className="text-action min-h-[44px]" onClick={() => review(m.group)}>
              Review {signed(m.change)} set/week →
            </button>
          )}
        </div>
      ))}
      <h3 className="text-headline font-semibold">Which lifts keep improving?</h3>
      <p className="text-caption text-ink-2">
        Two comparisons at the same gym and load with similar effort. Each period needs two matched
        sessions. A dash means there isn’t enough evidence.
      </p>
      {report.lifts.map(({ lift: l, previous, steady, repeat }) => (
        <div key={l.key} className="bg-card rounded-card p-4">
          <strong>{l.name}</strong>
          <p className="text-caption text-ink-2">
            {l.gym} · {l.matched ? format(l.matched.kg) : 'No recent match'}
          </p>
          <p className="text-subhead pt-1">
            {steady && previous && l.matched
              ? signed(previous.delta) +
                ' then ' +
                signed(l.matched.delta) +
                ' reps' +
                (repeat ? ' · Improved twice' : '')
              : (l.gap ?? 'No consistent load and effort across all three periods.')}
          </p>
        </div>
      ))}
    </section>
  );
}
