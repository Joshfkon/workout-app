'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { MorphPlayback, PhotoStill } from './MorphPlayback';
import { IconPhoto, IconChevronRight } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, Modal } from '@/components/ui';
import type { ProgressPhoto } from '@/types/schema';
import { alignProgressPhotos } from '@/lib/alignProgressPhotos';
import { loadReview } from '@/hooks/useTrainingReview';
import {
  layoutTimeline,
  defaultPose,
  timeline,
  photoView,
  views,
  type View,
  type Crop,
} from '@/services/photoTimeline';
import { shiftDay, collect, context } from '@/services/trainingReview';
import { savePrivateFile } from '@/lib/images/savePrivateFile';
import { movieCaptions } from '@/services/progressStory';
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
function PhotoStats({
  kg,
  recent,
  fat,
  weight,
}: {
  kg: number | null;
  recent?: number | null;
  fat: number | null;
  weight: (kg: number) => string;
}) {
  const label =
    kg != null ? weight(kg) : recent != null ? weight(recent) + ' (recent)' : 'No weight logged';
  return (
    <p>
      {label}
      {fat != null ? ' · ' + fat + '% body fat' : ''}
    </p>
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
  const [cover, setCover] = useState(0);
  const [showStats, setShowStats] = useState(false);
  const [excluded, setExcluded] = useState<string[]>([]);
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
  const available = useMemo(
    () => ordered.filter((p) => !excluded.includes(p.id) && (!aligned || crops[p.id])),
    [ordered, crops, aligned, excluded],
  );
  const frames = useMemo(
    () => timeline(available, urls, { ...inferred, ...custom }, aligned ? crops : {}, mode),
    [available, urls, inferred, custom, crops, aligned, mode],
  );
  const frame = frames[index];
  const slots = useMemo(() => layoutTimeline(frames), [frames])[index] ?? [];
  const columns = slots.length;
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
        if (result) {
          setCrops(Object.fromEntries(ordered.map((p, i) => [p.id, result[i]])));
          setAligned(true);
          const matched = ordered.filter((_, i) => result[i]);
          if (mode === 'All') setMode(defaultPose(matched, { ...labels, ...custom }));
          setMessage(
            matched.length +
              ' aligned · ' +
              (ordered.length - matched.length) +
              ' skipped. Play to morph matching poses. Choose All to review labels.',
          );
        } else setMessage('Need two clear standing photos to align. Check the view labels.');
      } else {
        const { timelineMovie } = await import('@/lib/images/timelineMovie');
        const blob = await timelineMovie(
          frames,
          controller.signal,
          (n) => setProgress('Rendering ' + n + ' / ' + frames.length),
          cover,
          showStats && data ? movieCaptions(data, frames, photos, weight) : [],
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
          <button
            className="text-action"
            disabled={!!progress}
            onClick={() => {
              setIndex(0);
              setPlaying(false);
              setAligned(!aligned);
              setMessage('');
            }}
          >
            {aligned ? 'Originals' : 'Aligned'}
          </button>
        )}
      </div>
      {excluded.length > 0 && (
        <button
          className="text-action min-h-[44px]"
          disabled={!!progress}
          onClick={() => {
            setPlaying(false);
            setIndex(0);
            setExcluded([]);
          }}
        >
          Restore {excluded.length} excluded {excluded.length === 1 ? 'photo' : 'photos'}
        </button>
      )}
      {progress && <p role="status">{progress}</p>}
      {message && <p role="status">{message}</p>}
      {!frame ? (
        <p>No matching photos. Choose All to label views or try AI match.</p>
      ) : (
        <>
          <div className="mx-auto w-full" style={{ maxWidth: 33 * columns + 'vh' }}>
            <div
              className="relative overflow-hidden rounded-xl bg-fill flex justify-center"
              style={{ aspectRatio: 3 * columns + ' / 4' }}
            >
              {slots.map((p) => (
                <div
                  key={p.view}
                  style={{ width: 100 / columns + '%' }}
                  className="relative overflow-hidden"
                >
                  {p.missing ? (
                    <div className="absolute inset-0 blur-xl scale-125" aria-hidden>
                      <PhotoStill photo={{ ...p, crop: null }} alt="" />
                    </div>
                  ) : (
                    <PhotoStill photo={p} alt={p.view + ' ' + frame.day} />
                  )}
                </div>
              ))}
              {playing && (
                <MorphPlayback
                  frames={frames}
                  index={index}
                  setIndex={setIndex}
                  setPlaying={setPlaying}
                  setMessage={setMessage}
                />
              )}
              {cover > 0 && (
                <div
                  aria-hidden
                  className="absolute inset-x-0 top-0"
                  style={{ backgroundColor: '#164b4b', height: cover + '%' }}
                />
              )}
            </div>
            <div className="flex justify-center">
              {slots.map((p) => (
                <div key={p.view} style={{ width: 100 / columns + '%' }} className="min-w-0">
                  {p.missing ? (
                    <p className="p-2 text-caption text-ink-2">{p.view} · No photo</p>
                  ) : (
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
                        setIndex(available.findIndex((o) => o.id === p.id));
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
                  )}
                </div>
              ))}
            </div>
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
          <details className="rounded-xl bg-fill px-3">
            <summary className="cursor-pointer py-3 font-semibold">
              Edit selection &amp; privacy{cover > 0 ? ' · ' + cover + '% covered' : ''}
            </summary>
            <div className="space-y-2 pb-3">
              {frame.photos.map((p) => (
                <button
                  key={p.id}
                  disabled={playing || !!progress}
                  className="block text-action min-h-[44px]"
                  onClick={() => {
                    setExcluded((prev) => [...prev, p.id]);
                    setIndex(Math.max(0, index - 1));
                    setMessage('');
                  }}
                >
                  Leave out {p.view} · {frame.day}
                </button>
              ))}
              <label className="block">
                Cover the top of every frame · {cover}%
                <input
                  className="w-full min-h-[44px]"
                  type="range"
                  min={0}
                  max={60}
                  step={1}
                  value={cover}
                  disabled={!!progress}
                  onChange={(e) => setCover(+e.target.value)}
                />
              </label>
              <p className="text-caption text-ink-2">
                This fixed cover also appears in the video. Check every photo before sharing. It does not
                detect faces. Selections reset when you close this view.
              </p>
            </div>
          </details>
          <h3 className="text-headline font-semibold capitalize">
            {frame.day} · {period?.phase ?? 'Progress'}
          </h3>
          <PhotoStats weight={weight} kg={frame.weight} recent={period?.weight} fat={frame.fat} />
          {period && (
            <div className="p-3 space-y-2 bg-fill rounded-xl">
              <p className="text-caption">
                Trailing week · {period.sets} working sets · {period.foodDays} food log days
              </p>
              {period.foodDays > 0 && (
                <p>
                  {Math.round(period.calories!)} kcal · {Math.round(period.protein!)} g protein per logged
                  day · {period.partialDays} partial days excluded · {period.unconfirmed} unconfirmed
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
          {data && (
            <label className="flex gap-3 text-subhead items-center min-h-[44px]">
              <input
                type="checkbox"
                disabled={!!progress}
                checked={showStats}
                onChange={(e) => setShowStats(e.target.checked)}
              />
              Include weight, waist and recent lifting milestones in the video when available
            </label>
          )}
          <Button
            variant="secondary"
            className="w-full"
            disabled={!!progress || frames.length < 2}
            onClick={() => void run('export')}
          >
            Export {frames.length} frames
          </Button>
          <p className="text-caption text-ink-2">
            Choose one pose for the smoothest morph. Playback blends photos. Pause for an original frame.
            Matching runs on device. Your originals stay unchanged. Video includes dates and view labels.
            Keep the app open during export.
          </p>
        </>
      )}
    </div>
  );
}
