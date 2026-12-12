'use client';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { setFoodCoverage } from '@/components/nutrition/LogCoverage';
import type { context } from '@/services/trainingReview';

export function FoodCoverage({
  user,
  stats,
  unavailable,
}: {
  user: string;
  stats: ReturnType<typeof context>;
  unavailable: boolean;
}) {
  const cache = useQueryClient();
  const [pending, setPending] = useState('');
  const [failed, setFailed] = useState(false);
  if (!stats.days.length) return null;
  async function mark(day: string, status: string) {
    setPending(day);
    setFailed(false);
    try {
      await setFoodCoverage(user, day, status);
      void cache.invalidateQueries({ queryKey: ['food-coverage', user, day] });
      await cache.invalidateQueries({ queryKey: ['training-review', user] });
    } catch {
      setFailed(true);
    } finally {
      setPending('');
    }
  }
  return (
    <details className="text-subhead text-teal-100">
      <summary className="cursor-pointer py-2 font-semibold">
        Food coverage · {stats.foodDays} included · {stats.partialDays} partial
      </summary>
      <p className="text-caption mb-2">
        {stats.unconfirmed} unconfirmed days included. Mark a day partial to exclude it from review
        averages. This leaves your food log and calorie targets unchanged.
      </p>
      {unavailable ? (
        <p>Day editing is unavailable. Averages use all logged days.</p>
      ) : (
        <div className="max-h-56 overflow-auto">
          {stats.days.map((d) => (
            <label key={d.day} className="flex gap-2 py-1 items-center justify-between">
              <span>
                {d.day} · {d.entries} {d.entries === 1 ? 'entry' : 'entries'}
              </span>
              <select
                value={d.status}
                disabled={!!pending}
                className="bg-card text-ink p-2 min-h-[44px] rounded-lg"
                onChange={(e) => void mark(d.day, e.target.value)}
              >
                <option value="unconfirmed">Unconfirmed</option>
                <option value="complete">Complete</option>
                <option value="partial">Partial</option>
              </select>
            </label>
          ))}
        </div>
      )}
      {failed && <p role="alert">Could not update this day. Try again.</p>}
    </details>
  );
}
