'use client';
import { useState, useEffect } from 'react';
import Link from 'next/link';
import { IconSearch, IconPin, IconPinnedOff, IconAdjustmentsHorizontal } from '@tabler/icons-react';
import { Modal } from '@/components/ui';
import { useAuthUser } from '@/hooks/useAuthUser';
import { createUntypedClient } from '@/lib/supabase/client';
import { getLocalDateString } from '@/lib/utils';
import { readImportPages } from '@/services/importExport';

const routes = [
  ['Photos', 'progress-photos', 'import pictures progress timelapse evolution'],
  ['Add photos', 'progress-photos?add=1', 'upload camera gallery batch'],
  ['Review', 'insights', 'coach hypertrophy report monthly muscle trials records'],
  ['History', 'history', 'past workouts'],
  ['Exercises', 'exercises', 'library lifts'],
  ['Train', 'train', 'schedule missed workout plan'],
  ['Quick workout', 'workout/quick', 'empty blank'],
  ['Templates', 'templates', 'routines'],
  ['Volume', 'volume', 'sets muscles'],
  ['Program', 'mesocycle', 'training block'],
  ['Form review', 'form-review', 'video'],
  ['Progress', 'analytics', 'body measurements weight charts'],
  ['Food', 'nutrition', 'nutrition calories macros water protein meals'],
  ['Nutrition trends', 'nutrition/trends', 'food diary calories'],
  ['Sleep', 'sleep', 'recovery'],
  ['Apple Health', 'apple-health', 'sync healthkit steps'],
  ['Blood pressure', 'blood-pressure', 'bp'],
  [
    'Settings',
    'settings',
    'units account preferences notifications import export hevy strong gym equipment',
  ],
  ['Sources', 'sources', 'evidence references health'],
  ['Learn', 'learn', 'guides'],
  ['AI coach', 'ai-coach', 'chat ask'],
];
type HistoryRow = {
  id: string;
  completed_at: string;
  exercise_blocks: { exercises: { name: string } | null }[];
};
export function QuickFind({ foodOnly = false }: { foodOnly?: boolean }) {
  const { user } = useAuthUser();
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState('');
  const [pins, setPins] = useState<string[]>([]);
  const [localError, setLocalError] = useState(false);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [error, setError] = useState(false);
  const uid = user?.id;
  const key = 'hypertrack.quick.v1.' + (foodOnly ? 'food.' : '') + uid;
  const [loading, setLoading] = useState(false);
  const [usage, setUsage] = useState<Record<string, number>>({});
  const visible = foodOnly
    ? routes.filter(([, path]) =>
        [
          'analytics',
          'nutrition',
          'nutrition/trends',
          'sleep',
          'apple-health',
          'blood-pressure',
          'settings',
          'sources',
          'learn',
        ].includes(path),
      )
    : routes;
  const q = term.trim().toLowerCase();
  const searchLog = open && !foodOnly && q.length >= 2;
  useEffect(() => {
    let next = foodOnly ? ['nutrition', 'nutrition/trends'] : ['progress-photos', 'insights', 'history'];
    try {
      const value = JSON.parse(localStorage.getItem(key) ?? 'null');
      if (Array.isArray(value)) next = value;
    } catch {}
    setPins(next);
    try {
      setUsage(JSON.parse(localStorage.getItem(key + '.visits') ?? '{}') ?? {});
    } catch {
      setUsage({});
    }
  }, [key, foodOnly]);
  useEffect(() => {
    setHistory([]);
    setError(false);
    setLoading(searchLog && !!uid);
    if (!searchLog || !uid) return;
    let live = true;
    const timer = setTimeout(async () => {
      try {
        const db = createUntypedClient();
        const rows = await readImportPages<HistoryRow>(() =>
          db
            .from('workout_sessions')
            .select('id,completed_at,exercise_blocks(exercises(name))')
            .eq('user_id', uid)
            .eq('state', 'completed')
            .not('completed_at', 'is', null)
            .order('completed_at', { ascending: false })
            .order('id'),
        );
        if (live) setHistory(rows);
      } catch {
        if (live) setError(true);
      } finally {
        if (live) setLoading(false);
      }
    }, 350);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [uid, searchLog]);
  function toggle(path: string) {
    const updated = pins.includes(path) ? pins.filter((p) => p !== path) : [...pins, path];
    setPins(updated);
    try {
      localStorage.setItem(key, JSON.stringify(updated));
      setLocalError(false);
    } catch {
      setLocalError(true);
    }
  }
  function close() {
    setOpen(false);
    setTerm('');
  }
  function remember(path: string) {
    const updated = { ...usage, [path]: (usage[path] ?? 0) + 1 };
    setUsage(updated);
    try {
      localStorage.setItem(key + '.visits', JSON.stringify(updated));
    } catch {}
    close();
  }
  const matches = visible
    .filter((row) => row.join(' ').toLowerCase().includes(q))
    .sort((a, b) => (usage[b[1]] ?? 0) - (usage[a[1]] ?? 0));
  const past = history.flatMap((s) => {
    const day = getLocalDateString(new Date(s.completed_at));
    const names = s.exercise_blocks
      .map((b) => b.exercises?.name)
      .filter(Boolean)
      .join(' · ');
    return (day + ' ' + names).toLowerCase().includes(q) ? [{ day, names, id: s.id }] : [];
  });
  return (
    <section className="space-y-2">
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="bg-fill rounded-xl min-h-[44px] w-full px-3 flex items-center gap-2 text-subhead text-ink-2"
      >
        <IconSearch size={18} />
        {foodOnly ? 'Find features and settings' : 'Find a feature, lift or workout'}
        <IconAdjustmentsHorizontal size={18} className="ml-auto" />
      </button>
      <div className="flex gap-2 flex-wrap">
        {pins.map((path) => {
          const route = visible.find((r) => r[1] === path);
          return route ? (
            <Link
              key={path}
              className="text-action bg-action/10 rounded-full px-3 min-h-[44px] inline-flex items-center font-semibold text-subhead"
              href={'/dashboard/' + path}
            >
              {route[0]}
            </Link>
          ) : null;
        })}
      </div>
      {open && (
        <Modal isOpen onClose={close} title="Find & pin" size="md">
          <input
            autoFocus
            type="search"
            aria-label="Search the app"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder={foodOnly ? 'Feature or setting' : 'Try photos, bench or 2026-11'}
            className="rounded-xl bg-fill p-3 w-full"
          />
          <p className="my-3 text-caption text-ink-2">
            Pin up to four shortcuts on this device. {localError ? 'Changes could not be saved.' : ''}
          </p>
          {matches.map(([label, path]) => (
            <div key={path} className="flex border-b border-sep items-center">
              <Link onClick={() => remember(path)} href={'/dashboard/' + path} className="py-3 flex-1">
                {label}
              </Link>
              <button
                type="button"
                className="text-action p-3 disabled:opacity-30"
                disabled={!uid || (!pins.includes(path) && pins.length >= 4)}
                aria-label={(pins.includes(path) ? 'Unpin ' : 'Pin ') + label}
                aria-pressed={pins.includes(path)}
                onClick={() => toggle(path)}
              >
                {pins.includes(path) ? <IconPinnedOff size={20} /> : <IconPin size={20} />}
              </button>
            </div>
          ))}
          {searchLog && (
            <>
              <Link
                href={'/dashboard/exercises?q=' + encodeURIComponent(term.trim())}
                onClick={close}
                className="block text-action py-3 break-words"
              >
                Search exercises for “{term.trim()}” →
              </Link>
              <p className="text-caption text-ink-2">
                {loading
                  ? 'Searching workouts…'
                  : error
                    ? 'Workout history unavailable.'
                    : past.length + ' matching workouts'}
              </p>
              {past.map((row) => (
                <Link
                  key={row.id}
                  onClick={close}
                  className="block py-3 border-b border-sep"
                  href={'/dashboard/workout/' + row.id}
                >
                  <strong>{row.day}</strong>
                  <p className="truncate text-subhead text-ink-2">{row.names}</p>
                </Link>
              ))}
            </>
          )}
        </Modal>
      )}
    </section>
  );
}
