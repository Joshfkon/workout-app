'use client';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useTrainingReview } from '@/hooks/useTrainingReview';
import { bestPair, progressEvents, type StoryEvent } from '@/services/progressStory';
import { photoView } from '@/services/photoTimeline';
import { getLocalDateString } from '@/lib/utils';
import type { ProgressPhoto } from '@/types/schema';
import { ComparePhotos } from './ComparePhotos';
import { useQuery } from '@tanstack/react-query';
import { createUntypedClient } from '@/lib/supabase/client';
import { readImportPages } from '@/services/importExport';

type Props = {
  user: string;
  photos: ProgressPhoto[];
  urls: Record<string, string>;
  unit: 'kg' | 'lb';
  select: (p: ProgressPhoto) => void;
};
export function Evolution(props: Props) {
  const { photos: originals, urls, unit } = props;
  const [anchorId, setAnchor] = useState('');
  const [open, setOpen] = useState(false);
  const [story, setStory] = useState(false);
  const [period, setPeriod] = useState<number | 'weight'>(90);
  const from = originals.at(-1)?.photoDate;
  const to = originals[0]?.photoDate;
  const weights = useQuery({
    queryKey: ['photo-weights', props.user, from, to],
    enabled: period === 'weight' && !!from && originals.some((p) => p.weightKg == null),
    staleTime: 60000,
    retry: 1,
    queryFn: async () => {
      const db = createUntypedClient();
      const rows = await readImportPages<{ logged_at: string; weight: number; unit: string }>(() =>
        db
          .from('weight_log')
          .select('logged_at,weight,unit')
          .eq('user_id', props.user)
          .gte('logged_at', from!)
          .lte('logged_at', to!)
          .order('logged_at'),
      );
      return Object.fromEntries(
        rows
          .filter((r) => r.weight > 0)
          .map((r) => [r.logged_at, r.unit?.startsWith('lb') ? r.weight / 2.20462 : Number(r.weight)]),
      );
    },
  });
  const photos = originals.map((p) => ({
    ...p,
    weightKg: p.weightKg ?? weights.data?.[p.photoDate] ?? null,
  }));
  const tagged = photos.filter((p) => {
    const v = photoView(p.notes);
    return v && v !== 'Other';
  });
  const anchor = tagged.find((p) => p.id === anchorId) ?? tagged[0];
  const match = anchor && bestPair(photos, anchor, period);
  return (
    <section className="rounded-card bg-card p-4 space-y-3">
      <h2 className="text-headline font-semibold">Physique evolution</h2>
      {anchor ? (
        <>
          <select
            aria-label="Compare from photo"
            className="w-full bg-fill rounded-xl p-3"
            value={anchor.id}
            onChange={(e) => setAnchor(e.target.value)}
          >
            {tagged.map((p) => (
              <option key={p.id} value={p.id}>
                {p.photoDate} · {photoView(p.notes)}
                {p.weightKg ? ' · ' + display(p.weightKg, unit) : ''}
              </option>
            ))}
          </select>
          <div className="flex flex-wrap gap-1">
            {([30, 90, 180, 365, 'weight'] as const).map((value) => (
              <button
                key={value}
                className={
                  'px-3 min-h-[44px] rounded-xl text-subhead ' +
                  (value === period ? 'bg-action/15 text-action font-semibold' : 'bg-fill')
                }
                aria-pressed={value === period}
                onClick={() => setPeriod(value)}
              >
                {value === 'weight' ? 'Same weight' : value + 'd'}
              </button>
            ))}
          </div>
          {period === 'weight' && (
            <p className="text-caption text-ink-2">
              {weights.isLoading
                ? 'Checking your weight log…'
                : weights.isError
                  ? 'Weight log unavailable. Using weights on photos only.'
                  : 'Uses photo weights first, then weights logged on the same day. Matches within 1 kg and at least 28 days apart.'}
            </p>
          )}
          {match ? (
            <button
              type="button"
              disabled={!urls[anchor.id] || !urls[match.p.id]}
              onClick={() => setOpen(true)}
              className="w-full text-action font-semibold text-subhead"
            >
              <span className="grid grid-cols-2 gap-2 mb-2">
                {[match.p, anchor].map((p) => (
                  <span key={p.id} className="block text-caption text-ink-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {urls[p.id] && (
                      <img
                        className="w-full h-40 rounded-xl object-contain bg-fill mb-1"
                        alt={p.photoDate}
                        src={urls[p.id]}
                      />
                    )}
                    {p.photoDate}
                    {p.weightKg ? ' · ' + display(p.weightKg, unit) : ''}
                  </span>
                ))}
              </span>
              Compare {photoView(anchor.notes)?.toLowerCase()} photos · {match.days} days apart →
            </button>
          ) : (
            <p className="text-subhead text-ink-2">
              {period === 'weight'
                ? weights.isLoading
                  ? ''
                  : 'No matching weight for this pose. Try a different photo.'
                : 'No earlier photo with the same pose near that date. Try a different interval or edit a pose below.'}
            </p>
          )}
          {match && open && (
            <ComparePhotos
              isOpen
              onClose={() => setOpen(false)}
              photos={photos}
              photoUrls={urls}
              units={unit}
              initialBeforeId={match.p.id}
              initialAfterId={anchor.id}
            />
          )}
        </>
      ) : (
        <p className="text-subhead text-ink-2">
          Open a photo below and edit its pose. Label two front, side or back photos to find a match.
        </p>
      )}
      <button
        type="button"
        aria-expanded={story}
        className="text-action font-semibold min-h-[44px]"
        onClick={() => setStory(!story)}
      >
        {story ? 'Hide' : 'Show'} milestones & measurements
      </button>
      {story && <Story {...props} />}
    </section>
  );
}
function display(kg: number, unit: string) {
  return Number((kg * (unit === 'lb' ? 2.20462 : 1)).toFixed(1)) + ' ' + unit;
}
function Story({ user, photos, urls, unit, select }: Props) {
  const { data, isError } = useTrainingReview(user);
  const today = getLocalDateString();
  const events = useMemo(() => {
    if (!data) return [];
    const rows: StoryEvent[] = progressEvents(data, today, (n) => display(n, unit));
    for (const p of photos)
      if (p.photoDate >= data.since && p.photoDate <= today)
        rows.push({ day: p.photoDate, label: photoView(p.notes) ?? 'Progress photo', photo: p.id });
    return rows.sort((a, b) => b.day.localeCompare(a.day));
  }, [data, today, photos, unit]);
  if (!data) return <p>{isError ? 'History unavailable.' : 'Loading history…'}</p>;
  return (
    <div className="space-y-2">
      <p className="text-caption text-ink-2">
        Since {data.since} · New heaviest loads for the same reps at the same gym within this period, plus
        your measurements and photos.
      </p>
      <div className="max-h-96 overflow-y-auto">
        {events.map((e, i) => {
          const p = e.photo && photos.find((p) => p.id === e.photo);
          return (
            <div key={i} className="border-t border-sep py-2 text-subhead">
              <p className="text-caption text-ink-2">{e.day}</p>
              {p ? (
                <button
                  className="text-action flex items-center min-h-[44px] gap-2"
                  onClick={() => select(p)}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {urls[p.id] && (
                    <img src={urls[p.id]} alt="" className="w-10 h-12 rounded object-contain" />
                  )}
                  {e.label}
                </button>
              ) : e.session ? (
                <Link href={'/dashboard/workout/' + e.session} className="text-action">
                  {e.label} →
                </Link>
              ) : (
                e.label
              )}
            </div>
          );
        })}
        {!events.length && <p>No milestones in this period yet.</p>}
      </div>
    </div>
  );
}
