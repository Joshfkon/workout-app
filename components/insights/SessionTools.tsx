'use client';
import { useState, useEffect } from 'react';
import Link from 'next/link';
import { IconClockEdit, IconCamera } from '@tabler/icons-react';
import { Button, Modal } from '@/components/ui';
import { fitSession, type BudgetBlock } from '@/services/sessionBudget';
import { perSetGroupCredits } from '@/services/shared/volumeCredit';
import { getLocalDateString } from '@/lib/utils';
import { useExperiment } from '@/hooks/useExperiment';
import { trialWeek } from '@/lib/training/trial';
import { shiftDay } from '@/services/trainingReview';
import { typicalPace, remainingMinutes } from '@/lib/training/personalSession';
import { createUntypedClient } from '@/lib/supabase/client';

type Block = {
  id: string;
  targetSets: number;
  targetRestSeconds: number;
  supersetGroupId?: string | null;
  exercise: { name: string; primaryMuscle: string; exerciseType?: string };
  targetRepRange: number[];
};
type Props = {
  blocks: Block[];
  done: { exerciseBlockId: string; isWarmup: boolean; setType: string }[];
  skipped: Set<string>;
  user: string;
  session: string;
  deload: boolean;
  resize: (id: string, sets: number) => Promise<void | false>;
  skip: (id: string) => Promise<void | false>;
  pair: (index: number) => Promise<void>;
};
type Carry = { session: string; expires: string; group: string; sets: number };
export function SessionTools({ blocks, done, skipped, user, session, deload, resize, skip, pair }: Props) {
  const [open, setOpen] = useState(false);
  const [minutes, setMinutes] = useState(20);
  const [priority, setPriority] = useState('');
  const [carry, setCarry] = useState<Carry[]>([]);
  const { trial, ready, save: commit } = useExperiment(user);
  const [save, setSave] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const key = 'hypertrack.deferred.v1.' + user;
  const day = getLocalDateString();
  useEffect(() => {
    if (window.location.hash !== '#adjust-time') return;
    setOpen(true);
    window.history.replaceState(
      window.history.state,
      '',
      window.location.pathname + window.location.search,
    );
  }, [session]);
  useEffect(() => {
    try {
      setCarry(
        JSON.parse(localStorage.getItem(key) ?? '[]').filter((c: Carry) => c.expires >= day && c.sets > 0),
      );
    } catch {
      setCarry([]);
    }
  }, [key, day, user, session]);
  const rows: BudgetBlock[] = blocks.flatMap((b, index) =>
    skipped.has(b.id)
      ? []
      : [
          {
            id: b.id,
            index,
            name: b.exercise.name,
            group: perSetGroupCredits(b.exercise.primaryMuscle, [])[0]?.group ?? b.exercise.primaryMuscle,
            target: b.targetSets,
            linked: !!b.supersetGroupId,
            rest: Math.max(0, b.targetRestSeconds ?? 90),
            work: b.exercise.exerciseType === 'duration_based' ? Math.max(b.targetRepRange[1], 30) : 45,
            done: done.filter((s) => s.exerciseBlockId === b.id && !s.isWarmup && s.setType !== 'warmup')
              .length,
          },
        ],
  );
  const result = fitSession(rows, minutes, priority);
  const [pace, setPace] = useState<number | null>(null);
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    setPace(null);
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 30000);
    async function load() {
      try {
        const { data } = await createUntypedClient()
          .from('workout_sessions')
          .select('duration_seconds,exercise_blocks(set_logs(is_warmup,set_type))')
          .eq('user_id', user)
          .eq('state', 'completed')
          .gt('duration_seconds', 0)
          .order('completed_at', { ascending: false })
          .limit(10);
        if (live && data) setPace(typicalPace(data));
      } catch {
        /* Stay with planned rest and work times offline. */
      }
    }
    void load();
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [user]);
  const left = rows.reduce((sum, r) => sum + Math.max(0, r.target - r.done), 0);
  const eta = remainingMinutes(result.original, left, pace);
  const week = trial ? trialWeek(trial, day) : -1;
  const candidate = (group: string, delta: number) =>
    rows.find(
      (b) =>
        b.group === group &&
        !b.linked &&
        b.done < b.target &&
        b.target + delta > 0 &&
        b.target + delta >= b.done &&
        b.target + delta <= 10,
    );
  const match =
    ready && trial && week >= 0 && !trial.applied[week] && !deload
      ? candidate(trial.group, trial.change)
      : undefined;
  const roll =
    ready &&
    !deload &&
    carry.find(
      (c) =>
        c.session !== session && !(trial && week >= 0 && trial.group === c.group) && candidate(c.group, 1),
    );
  const extra = roll ? candidate(roll.group, 1) : undefined;
  function store(items: Carry[]) {
    const kept = items.filter((c) => c.sets > 0);
    setCarry(kept);
    localStorage.setItem(key, JSON.stringify(kept));
  }
  async function perform(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      await fn();
    } catch {
      setMessage('Could not finish. Check your current targets before retrying.');
    } finally {
      setBusy(false);
    }
  }
  function apply() {
    void perform(async () => {
      let next = carry;
      for (const b of result.changes) {
        const ok = b.keep === 0 ? await skip(b.id) : await resize(b.id, b.keep);
        if (ok === false) throw Error();
        if (save) {
          next = [...next, { group: b.group, session, sets: b.target - b.keep, expires: shiftDay(day, 6) }];
          store(next);
        }
      }
      setOpen(false);
      setMessage('Session updated. Rest targets are unchanged.');
    });
  }
  return (
    <div className="text-subhead space-y-2">
      {now !== null && eta > 0 && (
        <p className="text-caption text-ink-2">
          Finish around{' '}
          <strong className="text-ink">
            {new Date(now + eta * 60000).toLocaleTimeString(undefined, {
              hour: 'numeric',
              minute: '2-digit',
            })}
          </strong>{' '}
          · ~{eta} min · {pace ? 'recent pace + planned rest' : 'planned pace'}
        </p>
      )}
      <div className="flex justify-between items-center gap-2 text-action">
        <button
          className="min-h-[44px] flex items-center gap-1"
          onClick={() => {
            setOpen(true);
            setMessage('');
          }}
        >
          <IconClockEdit size={18} /> Short on time?
        </button>
        <Link className="flex gap-1 items-center min-h-[44px]" href="/dashboard/form-review">
          <IconCamera size={18} /> Form review
        </Link>
      </div>
      {trial && match && (
        <Button
          disabled={busy}
          variant="secondary"
          onClick={() =>
            void perform(async () => {
              // Reserve the weekly slot before mutating the session. A stale
              // revision must fail before it can resize another block.
              const sets = match.target + trial.change;
              const updated = {
                ...trial,
                applied: { ...trial.applied, [week]: session },
                targets: { ...trial.targets, [week]: { block: match.id, before: match.target, sets } },
              };
              const reserved = await commit(updated).catch(() => null);
              if (!reserved) {
                setMessage(
                  'Could not confirm this week. Reconnect and check for changes on another device.',
                );
                return;
              }
              if ((await resize(match.id, sets).catch(() => false)) === false) {
                await commit(trial, undefined, reserved);
                throw Error();
              }
              setMessage('Target updated. Your review will check the sets you finish.');
            })
          }
        >
          Trial · {match.name} {match.target} → {match.target + trial.change} sets
        </Button>
      )}
      {trial && match && (
        <p className="text-caption text-ink-2">
          Week {week + 1} of 4 · Optional for this session. {trial.reason}
        </p>
      )}
      {!match && roll && extra && (
        <div className="flex gap-2 items-center">
          <button
            disabled={busy}
            className="text-action min-h-[44px]"
            onClick={() =>
              void perform(async () => {
                if ((await resize(extra.id, extra.target + 1)) === false) throw Error();
                store(carry.map((c) => (c === roll ? { ...c, sets: c.sets - 1 } : c)));
              })
            }
          >
            Deferred · Add 1 set to {extra.name} ({roll.sets} left)
          </button>
          <button
            className="min-h-[44px]"
            disabled={busy}
            onClick={() => void perform(async () => store(carry.filter((c) => c !== roll)))}
          >
            Dismiss
          </button>
        </div>
      )}
      {message && !open && <p role="status">{message}</p>}
      <Modal
        title="Fit your remaining time"
        isOpen={open}
        onClose={() => {
          if (!busy) setOpen(false);
        }}
      >
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1 justify-between">
            {[10, 15, 20, 30, 35, 45].map((t) => (
              <button
                key={t}
                className={
                  'min-h-[44px] px-3 rounded-xl ' + (minutes === t ? 'bg-action text-white' : 'bg-fill')
                }
                aria-pressed={minutes === t}
                onClick={() => setMinutes(t)}
              >
                {t}m
              </button>
            ))}
          </div>
          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
            aria-label="Workout priority"
            className="w-full bg-fill rounded-lg p-3"
          >
            <option value="">Respect workout order</option>
            {Array.from(new Set(result.plan.map((b) => b.group))).map((g) => (
              <option key={g} value={g}>
                Prioritize {g}
              </option>
            ))}
          </select>
          <p className="text-title font-bold">
            {Math.ceil(result.original / 60)} → ~{Math.ceil(result.seconds / 60)} minutes
          </p>
          <p className="text-caption text-ink-2">
            Includes planned rest, estimated set and setup time. Allow extra time for warm-ups. Linked
            exercises stay intact.
          </p>
          {result.seconds > minutes * 60 && (
            <p className="text-status-warn">
              Protected sets exceed this budget. Choose more time or finish early.
            </p>
          )}
          {trial && week >= 0 && result.changes.some((c) => c.group === trial.group) && (
            <p className="text-status-warn">
              This removes work from your {trial.group} experiment. Prioritize it above or keep the original
              session.
            </p>
          )}
          {result.plan.map((b) => (
            <div key={b.id} className="flex justify-between gap-3">
              <span>{b.name}</span>
              <span className="shrink-0">
                {b.target === b.keep
                  ? 'Keep ' + b.target
                  : b.keep
                    ? b.target + ' → ' + b.keep
                    : 'Skip today'}
              </span>
            </div>
          ))}
          {result.pair && (
            <button
              className="text-action min-h-[44px]"
              disabled={busy}
              onClick={() => void perform(async () => pair(result.pair![0].index))}
            >
              Pair now · {result.pair[0].name} + {result.pair[1].name} as a superset
            </button>
          )}
          {!!result.changes.length && (
            <label className="flex gap-2">
              <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} /> Offer
              skipped sets in matching workouts for seven days on this device
            </label>
          )}
          {message && <p role="alert">{message}</p>}
          <Button
            disabled={busy || !result.changes.length || result.seconds > minutes * 60}
            onClick={apply}
            className="w-full"
          >
            {result.changes.length ? 'Apply changes' : 'No changes needed'}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
