'use client';
import { useState, useEffect } from 'react';
import { weekPlan } from '@/lib/training/personalSession';
import { shiftDay } from '@/services/trainingReview';
import { Button } from '@/components/ui';

export function FlexWeek({
  user,
  meso,
  today,
  days,
  done,
  next,
  following = [],
}: {
  user: string;
  meso: string;
  today: string;
  days: number;
  done: string[];
  next: string;
  following?: (string | undefined)[];
}) {
  const [blocked, setBlocked] = useState<string[]>([]);
  const [status, setStatus] = useState('');
  const result = weekPlan(today, days, done, blocked);
  const key = ['hypertrack.flex', user, meso, result.start].join('.');
  useEffect(() => {
    setBlocked([]);
    setStatus('');
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? 'null');
      if (Array.isArray(saved)) {
        setBlocked(saved);
        setStatus('Saved on this device');
      }
    } catch {}
  }, [key]);
  if (!result.goal) return null;
  const label = (day: string) =>
    day === today
      ? 'Today'
      : new Date(day + 'T12:00:00').toLocaleDateString(undefined, {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
        });
  return (
    <details className="rounded-card p-4 bg-card">
      <summary className="cursor-pointer font-semibold">
        Missed a workout? Plan the rest of this week
      </summary>
      <p className="text-subhead text-ink-2 mt-3">
        Choose available days through Sunday. The plan follows program order and leaves completed sessions
        alone. This is a guide and won’t change your recurring schedule.
      </p>
      <div className="flex flex-wrap gap-2 my-3">
        {Array.from({ length: 7 }, (_, i) => shiftDay(result.start, i))
          .filter((d) => d >= today && !done.includes(d))
          .map((d) => (
            <button
              key={d}
              aria-pressed={!blocked.includes(d)}
              className={
                'px-3 min-h-[44px] text-subhead rounded-xl ' +
                (blocked.includes(d)
                  ? 'bg-fill'
                  : 'bg-action/15 font-semibold text-action ring-1 ring-action')
              }
              onClick={() => {
                setStatus('');
                setBlocked(blocked.includes(d) ? blocked.filter((v) => v !== d) : [...blocked, d]);
              }}
            >
              {label(d)}
            </button>
          ))}
      </div>
      {result.dates.map((day, i) => (
        <p key={day} className="text-subhead py-1">
          {label(day)} · {i === 0 ? next : following[i - 1] || 'Next program workout'}
        </p>
      ))}
      {!!result.remaining && (
        <p className="text-caption text-ink-2">
          {result.remaining} won’t fit. Continue the sequence next week.
        </p>
      )}
      <p className="text-caption text-ink-2 my-2">
        On a rest day, use Train anyway to start the next workout.
      </p>
      <Button
        size="sm"
        onClick={() => {
          try {
            localStorage.setItem(key, JSON.stringify(blocked));
            setStatus('Saved on this device');
          } catch {
            setStatus('Could not save.');
          }
        }}
      >
        Save availability
      </Button>
      <p role="status" className="text-caption">
        {status}
      </p>
    </details>
  );
}
