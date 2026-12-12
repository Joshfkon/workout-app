'use client';
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { RepeatWorkoutSheet, useRecentRepeatChoices } from '@/components/workout/RepeatWorkoutSheet';
import { Button } from '@/components/ui';

export function AfterImport({ user }: { user: string }) {
  const cache = useQueryClient();
  const [open, setOpen] = useState(false);
  const choices = useRecentRepeatChoices(user);
  useEffect(() => {
    void cache.invalidateQueries({ queryKey: ['history'] });
    void cache.invalidateQueries({ queryKey: ['training-review', user] });
  }, [cache, user]);
  const available = (choices.data ?? []).filter((w) => w.exercises.length);
  const latest = available[0];
  return (
    <div className="bg-fill rounded-xl p-4 space-y-3">
      <h3 className="font-semibold text-headline">Pick up where you left off</h3>
      {latest && (
        <>
          <p className="text-subhead">
            {latest.completedAt.toLocaleDateString()} · {latest.setCount} working sets
          </p>
          <p className="text-subhead text-ink-2">{latest.exercises.map((e) => e.name).join(' · ')}</p>
          <Button className="w-full" onClick={() => setOpen(true)}>
            Choose a workout to repeat
          </Button>
          <RepeatWorkoutSheet isOpen={open} onClose={() => setOpen(false)} workouts={available} />
        </>
      )}
      <Link href="/dashboard/insights" className="block font-semibold text-action py-2">
        Review my training →
      </Link>
      <p className="text-caption text-ink-2">
        Recent workouts include your existing history. The coach uses supplied effort ratings for
        comparisons and ignores missing ratings.
      </p>
    </div>
  );
}
