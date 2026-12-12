'use client';
import { useEffect, useMemo, useState } from 'react';
import { usePhotoLock, PhotoLock } from '@/components/progress-photos/PhotoLock';
import Link from 'next/link';
import { getLocalDateString } from '@/lib/utils';
import { createUntypedClient } from '@/lib/supabase/client';
import { monthlyReview, shiftDay, signed, type ReviewData } from '@/services/trainingReview';
import { savePrivateFile } from '@/lib/images/savePrivateFile';
import { Button } from '@/components/ui';

export function MonthlyReport({ data, unit }: { data: ReviewData; unit: 'lb' | 'kg' }) {
  const today = getLocalDateString();
  const months = Array.from({ length: 5 }, (_, i) => {
    const d = new Date(today + 'T12:00:00');
    d.setDate(1);
    d.setMonth(d.getMonth() - i);
    return getLocalDateString(d).slice(0, 7);
  });
  const [month, setMonth] = useState(months[1]);
  const r = useMemo(() => monthlyReview(data, month, today), [data, month, today]);
  const [images, setImages] = useState<{ day: string; url: string }[]>([]);
  const [include, setInclude] = useState(false);
  const gate = usePhotoLock();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    setImages([]);
    setInclude(false);
    setError('');
    if (!gate.visible) return;
    const db = createUntypedClient();
    async function photos() {
      const { data: rows, error } = await db
        .from('progress_photos')
        .select('photo_date,photo_url')
        .eq('user_id', data.user)
        .gte('photo_date', r.start)
        .lte('photo_date', r.end)
        .order('photo_date');
      if (error) throw error;
      if (!rows?.length) return;
      const ends = [rows[0], rows[rows.length - 1]].filter(
        (p, i) => !i || p.photo_date !== rows[0].photo_date,
      );
      const { data: urls, error: failure } = await db.storage.from('progress-photos').createSignedUrls(
        ends.map((p) => p.photo_url),
        3600,
      );
      if (failure) throw failure;
      if (live)
        setImages(
          ends.map((p, i) => ({ day: p.photo_date, url: urls?.[i]?.signedUrl ?? '' })).filter((p) => p.url),
        );
    }
    photos().catch(() => {
      if (live) setError('Could not load progress photos.');
    });
    return () => {
      live = false;
    };
  }, [data.user, r.start, r.end, gate.visible]);
  const weight = (v: number) => Math.round(v * (unit === 'lb' ? 2.20462 : 1) * 10) / 10 + ' ' + unit;
  const stat = r.stats;
  const lifts = r.review.ranks.filter((l) => l.matched).sort((a, b) => b.matched!.delta - a.matched!.delta);
  const facts = [
    ['Training days', String(r.days.length)],
    ['Working sets', String(r.sets)],
    ['Hours logged', String(r.hours)],
    ['Sleep', stat.hours == null ? '—' : stat.hours.toFixed(1) + ' h'],
    ['Calories', stat.calories == null ? '—' : String(Math.round(stat.calories))],
    ['Protein', stat.protein == null ? '—' : Math.round(stat.protein) + ' g'],
  ];
  const coverage =
    'Averages from ' +
    stat.foodDays +
    ' food log days and ' +
    stat.nights +
    ' nights. ' +
    stat.partialDays +
    ' partial days excluded. ' +
    stat.unconfirmed +
    ' unconfirmed days included.';
  const progress = [
    ...(stat.weightDelta == null
      ? []
      : ['Weight change ' + (stat.weightDelta > 0 ? '+' : '') + weight(stat.weightDelta)]),
    ...stat.measures.map(
      (m) => m.label + ' · ' + m.cm + ' cm' + (m.delta != null ? ' (' + signed(m.delta) + ' cm)' : ''),
    ),
    ...r.records.slice(0, 3).map((p) => p.name + ' · ' + weight(p.kg) + ' at ' + p.gym),
  ];
  const matched = lifts
    .slice(0, 3)
    .map((l) => l.name + ' · ' + signed(l.matched!.delta) + ' reps at ' + weight(l.matched!.kg));
  const makePdf = async () => {
    setBusy(true);
    setError('');
    try {
      const { createReport } = await import('@/lib/images/monthlyReport');
      const blob = await createReport({
        month,
        facts,
        coverage,
        progress,
        matched,
        tips: r.tips,
        images: gate.visible && include ? images : [],
        since: data.since,
      });
      await savePrivateFile(blob, 'HyperTrack-' + month + '.pdf');
    } catch {
      setError('Could not create the PDF. Try again without photos.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-title font-semibold">Monthly report</h2>
        <select
          aria-label="Report month"
          className="rounded-lg bg-fill p-2"
          value={month}
          disabled={busy}
          onChange={(e) => setMonth(e.target.value)}
        >
          {months.map((m, i) => (
            <option key={m} value={m}>
              {m}
              {!i ? ' · so far' : ''}
            </option>
          ))}
        </select>
      </div>
      <section className="rounded-card bg-card p-4 space-y-4">
        <div className="grid grid-cols-3 gap-y-4">
          {facts.map(([k, v]) => (
            <div key={k}>
              <p className="text-title font-bold tabular-nums">{v}</p>
              <p className="text-caption text-ink-2">{k}</p>
            </div>
          ))}
        </div>
        <div className="flex gap-1" aria-label="Training days">
          {Array.from({ length: Number(r.end.slice(-2)) }, (_, i) => shiftDay(r.start, i)).map((d) => (
            <span
              key={d}
              title={d}
              className={'h-6 flex-1 rounded-sm ' + (r.days.includes(d) ? 'bg-action' : 'bg-fill')}
            />
          ))}
        </div>
        <p className="text-caption text-ink-2">
          {r.sessions} workouts · {coverage}
        </p>
      </section>
      <PhotoLock gate={gate} />
      {gate.visible && images.length > 0 && (
        <div className="grid grid-cols-2 gap-2">
          {images.map((p) => (
            <figure key={p.day}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={p.url}
                className="w-full aspect-[3/4] object-contain bg-black rounded-card"
                alt={'Progress on ' + p.day}
              />
              <figcaption className="text-caption">{p.day}</figcaption>
            </figure>
          ))}
        </div>
      )}
      <Link href="/dashboard/progress-photos" className="block text-action text-subhead">
        Open progress photos →
      </Link>
      {progress.length > 0 && (
        <section className="bg-card p-4 rounded-card space-y-2 text-subhead">
          <h3 className="font-semibold">Measurements & load records</h3>
          {progress.map((item, i) => (
            <p key={i}>{item}</p>
          ))}
          <p className="text-caption text-ink-2">
            Records require a previous lift at the same gym in history since {data.since}.
          </p>
        </section>
      )}
      <section className="bg-card p-4 rounded-card space-y-2 text-subhead">
        <h3 className="font-semibold">Four weeks ending {r.end}</h3>
        {matched.map((item, i) => (
          <p key={i}>{item}</p>
        ))}
        <h3 className="font-semibold pt-2">Next steps</h3>
        {r.tips.map((t, i) => (
          <p key={t}>
            {i + 1}. {t}
          </p>
        ))}
      </section>
      {gate.visible && images.length > 0 && (
        <label className="flex gap-2 text-subhead">
          <input type="checkbox" checked={include} onChange={(e) => setInclude(e.target.checked)} /> Include
          my photos in this PDF
        </label>
      )}
      <Button className="w-full" onClick={makePdf} disabled={busy}>
        {busy ? 'Preparing…' : 'Save or share PDF'}
      </Button>
      {error && (
        <p role="alert" className="text-status-bad">
          {error}
        </p>
      )}
    </div>
  );
}
