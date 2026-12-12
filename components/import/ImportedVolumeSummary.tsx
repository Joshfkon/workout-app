'use client';

/**
 * Right after a workout import: the imported history's average week per
 * muscle against its MEV–MRV range — the thing the user's old app never
 * showed them. Same rows and card as Home ("Sets, last 7 days"), so the
 * numbers they see here are the ones the app will keep using.
 */

import { useEffect, useState } from 'react';
import { createUntypedClient } from '@/lib/supabase/client';
import {
  buildVolumeRows,
  computeReachableMuscles,
  computeWeeklyMuscleVolume,
  type VolumeRow,
  type WeeklyVolumeBlockRow,
} from '@/app/(dashboard)/dashboard/_lib/weeklyVolume';
import { WeeklySetsCard, weeklySetsDigest } from '@/components/dashboard/home/WeeklySetsCard';
import { findCrowdedMuscles, type CrowdedMuscles } from '@/app/(dashboard)/dashboard/_lib/sessionCrowding';
import { averageWeeklyStats, importedVolumeWindow, weeksCovered } from '@/lib/import/importedVolume';

import {AfterImport} from './AfterImport';
interface ImportedVolumeSummaryProps {
  /** Shown in the heading, e.g. "Hevy". */
  sourceName: string;
  /** Custom exercises the import created; their muscles are estimates until reviewed. */
  newExercises?: number;
}

type State =
  | { status: 'loading' }
  | { status: 'empty' }
  | { status: 'ready';user:string;sessions:number; rows: VolumeRow[]; weeks: number; crowded: CrowdedMuscles };

export function ImportedVolumeSummary({ sourceName, newExercises = 0 }: ImportedVolumeSummaryProps) {
  const [state, setState] = useState<State>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const supabase = createUntypedClient();
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) throw new Error('not signed in');

        const { data: latest } = await supabase
          .from('workout_sessions')
          .select('completed_at')
          .eq('user_id', user.id)
          .eq('state', 'completed')
          .not('completed_at', 'is', null)
          .order('completed_at', { ascending: false })
          .limit(1);
        const latestAt = (latest as { completed_at: string }[] | null)?.[0]?.completed_at;
        if (!latestAt) {
          if (!cancelled) setState({ status: 'empty' });
          return;
        }

        const window = importedVolumeWindow(latestAt);
        const { data } = await supabase
          .from('exercise_blocks')
          .select(
            `id, exercises (id, name, primary_muscle, secondary_muscles), set_logs (id, is_warmup),
            workout_sessions!inner (id, user_id, completed_at, state)`
          )
          .eq('workout_sessions.user_id', user.id)
          .eq('workout_sessions.state', 'completed')
          .gt('workout_sessions.completed_at', window.startIso)
          .lte('workout_sessions.completed_at', window.endIso);

        const blocks = ((data ?? []) as unknown[]) as (WeeklyVolumeBlockRow & {
          workout_sessions: { id: string; completed_at: string } | null;
        })[];
        if (blocks.length === 0) {
          if (!cancelled) setState({ status: 'empty' });
          return;
        }
        const weeks = weeksCovered(
          blocks.map((b) => b.workout_sessions?.completed_at).filter((d): d is string => !!d)
        );
        const stats = averageWeeklyStats(computeWeeklyMuscleVolume(blocks), weeks);
        const rows = buildVolumeRows(stats, computeReachableMuscles(blocks));
        // Judged per real workout, before averaging: a 20-set chest day is
        // crowded however the weeks average out.
        const crowded = findCrowdedMuscles(blocks, (b) => b.workout_sessions?.id);
        if (!cancelled) setState({ status: 'ready', rows, weeks, crowded,user:user.id,sessions:new Set(blocks.map(b=>b.workout_sessions?.id).filter(Boolean)).size });
      } catch (err) {
        console.error('[ImportedVolumeSummary] failed:', err);
        if (!cancelled) setState({ status: 'empty' });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (state.status === 'empty') return null;
  if (state.status === 'loading') {
    return (
      <p className="text-subhead text-ink-2" role="status">
        Working out your weekly sets per muscle…
      </p>
    );
  }

  const weeksLabel = state.weeks === 1 ? 'your last week' : `your last ${state.weeks} weeks`;
  return (
    <div className="space-y-2" data-testid="imported-volume-summary">
      <div>
        <h3 className="text-headline font-semibold text-ink">After importing {sourceName} · {state.sessions} recent workouts</h3>
        <p className="text-subhead text-ink-2">
          Average weekly sets over {weeksLabel}, including existing sessions. These ranges are estimates. {weeklySetsDigest(state.rows)}.
        </p>
        {newExercises > 0 && (
          <p className="text-caption text-ink-3 mt-1">
            Includes {newExercises} exercise{newExercises === 1 ? '' : 's'} new to HyperTrack, whose muscles are
            estimated from the name until they&apos;re reviewed on the Exercises page.
          </p>
        )}
      </div>
      <AfterImport user={state.user}/>
      <WeeklySetsCard
        rows={state.rows}
        title={`Average week, ${weeksLabel}`}
        id="imported-weekly-sets"
        crowded={state.crowded}
      />
    </div>
  );
}
