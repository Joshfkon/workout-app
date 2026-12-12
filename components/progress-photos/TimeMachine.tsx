'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { IconPhoto, IconChevronRight } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, Modal } from '@/components/ui';
import type { ProgressPhoto } from '@/types/schema';
import { alignProgressPhotos } from '@/lib/alignProgressPhotos';
import { loadReview } from '@/hooks/useTrainingReview';
import { timeline, photoView, views, type View, type Crop } from '@/services/photoTimeline';
import { shiftDay, collect, context } from '@/services/trainingReview';
import { savePrivateFile } from '@/lib/images/savePrivateFile';
type Props = { user: string; photos: ProgressPhoto[]; urls: Record<string, string>; unit: 'kg' | 'lb' };
export function TimeMachine(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="flex text-left gap-3 items-center text-white bg-gradient-to-r from-slate-950 to-teal-900 rounded-card p-4 w-full"
      >
        <IconPhoto />
        <span className="flex-1">
          <strong className="block text-headline">Physique time machine</strong>
          <span className="text-caption text-teal-100">
            Sync poses, explore your history and export video
          </span>
        </span>
        <IconChevronRight />
      </button>
      {open && (
        <Modal title="Physique time machine" isOpen onClose={() => setOpen(false)} size="lg">
          <Timeline key={props.photos.map((p) => p.id).join(',')} {...props} />
        </Modal>
      )}
    </>
  );
}
function Timeline({ user, photos, urls, unit }: Props) {
  const ordered = useMemo(
    () =>
      photos
        .slice()
        .reverse()
        .filter((p) => urls[p.id]),
    [photos, urls],
  );
  const [mode, setMode] = useState<'All' | 'Together' | View>('All');
  const [custom, setCustom] = useState<Record<string, View>>({});
  const [inferred, setInferred] = useState<Record<string, View>>({});
  const [crops, setCrops] = useState<Record<string, Crop>>({});
  const [aligned, setAligned] = useState(false);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [message, setMessage] = useState('');
  const [progress, setProgress] = useState('');
  const [lift, setLift] = useState('');
  const job = useRef<AbortController | null>(null);
  const key = 'hypertrack.views.v1.' + user;
  useEffect(() => {
    try {
      setCustom(JSON.parse(localStorage.getItem(key) || '{}') ?? {});
    } catch {}
    return () => job.current?.abort();
  }, [key]);
  const frames = useMemo(
    () => timeline(ordered, urls, { ...inferred, ...custom }, aligned ? crops : {}, mode),
    [ordered, urls, inferred, custom, crops, aligned, mode],
  );
  const frame = frames[index];
  const start = shiftDay(photos[photos.length - 1].photoDate, -27),
    end = photos[0].photoDate;
  const { data, isError } = useQuery({
    queryKey: ['training-review', user, start, end],
    queryFn: () => loadReview(user, start, end),
    staleTime: 120000,
  });
  const lifts = useMemo(
    () => (data ? Array.from(collect(data, start, end).lifts.values()) : []),
    [start, end, data],
  );
  const period = useMemo(() => {
    if (!frame || !data) return null;
    const week = shiftDay(frame.day, -6);
    const region = collect(data, week, frame.day);
    return {
      sets: region.sets,
      ...context(data, week, frame.day),
      measures: context(data, shiftDay(frame.day, -27), frame.day).measures,
    };
  }, [frame, data]);
  const active = lifts.find((l) => l.key === lift) ?? lifts[0];
  const top = active?.samples
    .filter((s) => frame && s.day >= shiftDay(frame.day, -27) && s.day <= frame.day)
    .sort((a, b) => b.kg - a.kg || b.count - a.count)[0];
  const weight = (kg: number) => Number((kg * (unit === 'lb' ? 2.20462 : 1)).toFixed(1)) + ' ' + unit;
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => {
      if (index >= frames.length - 1) setPlaying(false);
      else setIndex(index + 1);
    }, 850);
    return () => clearTimeout(timer);
  }, [playing, index, frames.length]);
  async function run(kind: 'ai' | 'export') {
    setPlaying(false);
    setMessage('');
    const controller = new AbortController();
    job.current = controller;
    setProgress(kind === 'ai' ? 'Loading model…' : 'Preparing video…');
    try {
      if (kind === 'ai') {
        const labels: Record<string, View> = {};
        const result = await alignProgressPhotos(
          ordered.map((p) => urls[p.id]),
          controller.signal,
          (n) => setProgress('Matching ' + n + ' / ' + ordered.length),
          (i, v) => {
            if (!photoView(ordered[i].notes)) labels[ordered[i].id] = v;
          },
        );
        if (controller.signal.aborted) return;
        setInferred(labels);
        setIndex(0);
        setMode('All');
        if (result) {
          setCrops(Object.fromEntries(ordered.map((p, i) => [p.id, result[i]])));
          setAligned(true);
          setMessage(
            result.filter(Boolean).length +
              ' aligned. Uncertain frames keep original framing. Check views for mirrored photos.',
          );
        } else setMessage('Need two clear standing photos to align. Check the view labels.');
      } else {
        const { timelineMovie } = await import('@/lib/images/timelineMovie');
        const blob = await timelineMovie(frames, controller.signal, (n) =>
          setProgress('Rendering ' + n + ' / ' + frames.length),
        );
        if (controller.signal.aborted) return;
        await savePrivateFile(blob, 'HyperTrack-progress.' + (blob.type.includes('mp4') ? 'mp4' : 'webm'));
      }
    } catch {
      if (!controller.signal.aborted)
        setMessage(
          kind === 'ai'
            ? 'Alignment unavailable. Try again later.'
            : 'Video export unavailable. Check browser recording support and photo access.',
        );
    } finally {
      if (job.current === controller) {
        job.current = null;
        setProgress('');
      }
    }
  }
  return (
    <div className="space-y-3 text-subhead">
      <div className="flex gap-2 items-center flex-wrap">
        <select
          className="rounded-xl bg-fill p-3"
          aria-label="Photo views"
          value={mode}
          disabled={!!progress}
          onChange={(e) => {
            setMode(e.target.value as typeof mode);
            setPlaying(false);
            setIndex(0);
          }}
        >
          {['All', 'Together', ...views].map((v) => (
            <option key={v} value={v}>
              {v === 'Together' ? 'Same day · synced' : v}
            </option>
          ))}
        </select>
        <Button
          size="sm"
          onClick={() => (progress ? job.current?.abort() : void run('ai'))}
          disabled={ordered.length < 2}
        >
          {progress ? 'Cancel' : 'AI match'}
        </Button>
        {Object.keys(crops).length > 0 && (
          <button className="text-action" disabled={!!progress} onClick={() => setAligned(!aligned)}>
            {aligned ? 'Originals' : 'Aligned'}
          </button>
        )}
      </div>
      {progress && <p role="status">{progress}</p>}
      {message && <p role="status">{message}</p>}
      {!frame ? (
        <p>No matching photos. Choose All to label views or try AI match.</p>
      ) : (
        <>
          <div className="flex gap-1 justify-center">
            {frame.photos.map((p) => (
              <div key={p.id} className="min-w-0 flex-1 max-w-[33vh]">
                <div className="relative aspect-[3/4] overflow-hidden rounded-xl bg-black">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    alt={p.view + ' ' + frame.day}
                    src={p.url}
                    className={p.crop ? 'absolute max-w-none' : 'w-full h-full object-contain'}
                    style={p.crop ?? undefined}
                  />
                </div>
                <select
                  aria-label={'Pose on ' + frame.day}
                  className="rounded-lg bg-fill p-2 w-full"
                  value={p.view}
                  disabled={!!progress}
                  onChange={(e) => {
                    const next = { ...custom, [p.id]: e.target.value as View };
                    setCustom(next);
                    setMode('All');
                    setPlaying(false);
                    setIndex(ordered.findIndex((o) => o.id === p.id));
                    try {
                      localStorage.setItem(key, JSON.stringify(next));
                    } catch {
                      setMessage('Changes last until this view closes.');
                    }
                  }}
                >
                  {views.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </div>
            ))}
          </div>
          <div className="flex gap-3 items-center">
            <Button
              size="sm"
              disabled={!!progress || frames.length < 2}
              onClick={() => {
                if (index === frames.length - 1) setIndex(0);
                setPlaying(!playing);
              }}
            >
              {playing ? 'Pause' : 'Play'}
            </Button>
            <input
              className="min-w-0 flex-1"
              aria-label="Timeline"
              type="range"
              min={0}
              max={frames.length - 1}
              value={index}
              onChange={(e) => {
                setPlaying(false);
                setIndex(+e.target.value);
              }}
            />
            <span>
              {index + 1}/{frames.length}
            </span>
          </div>
          <h3 className="text-headline font-semibold capitalize">
            {frame.day} · {period?.phase ?? 'Progress'}
          </h3>
          <p>
            {frame.weight != null
              ? weight(frame.weight)
              : period?.weight != null
                ? weight(period.weight) + ' (recent)'
                : 'No weight logged'}
            {frame.fat != null ? ' · ' + frame.fat + '% body fat' : ''}
          </p>
          {period && (
            <div className="p-3 space-y-2 bg-fill rounded-xl">
              <p className="text-caption">
                Trailing week · {period.sets} working sets · {period.foodDays} food log days
              </p>
              {period.foodDays > 0 && (
                <p>
                  {Math.round(period.calories!)} kcal · {Math.round(period.protein!)} g protein per logged
                  day
                </p>
              )}
              <p className="text-caption text-ink-2">
                Last 28 days · latest measurements and heaviest working set
              </p>
              <p>{period.measures.map((m) => m.label + ' ' + m.cm + ' cm').join(' · ')}</p>
              {active && (
                <>
                  <select
                    className="bg-card w-full p-2 rounded-lg"
                    aria-label="Tracked lift"
                    value={active.key}
                    onChange={(e) => setLift(e.target.value)}
                  >
                    {lifts.map((l) => (
                      <option key={l.key} value={l.key}>
                        {l.name} · {l.gym}
                      </option>
                    ))}
                  </select>
                  <p>{top ? weight(top.kg) + ' × ' + top.count + ' · ' + top.day : 'No matching sets'}</p>
                </>
              )}
            </div>
          )}
          {isError && <p>Training history unavailable.</p>}
          {!!data?.missing.length && <p>Missing sources · {data.missing.join(', ')}</p>}
          <Button
            variant="secondary"
            className="w-full"
            disabled={!!progress || frames.length < 2}
            onClick={() => void run('export')}
          >
            Export {frames.length} frames
          </Button>
          <p className="text-caption text-ink-2">
            Video includes your selected photos, dates and view labels. Keep the app open. AI matching runs
            on device. Label corrections stay on this device. Synced mode uses the latest labeled photo per
            view on each day.
          </p>
        </>
      )}
    </div>
  );
}
