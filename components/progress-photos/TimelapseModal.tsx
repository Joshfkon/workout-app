'use client';

/**
 * Timelapse playback through all progress photos in chronological order,
 * with play/pause and a scrubber. Frames are the already-signed photo URLs;
 * everything runs client-side.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { MorphPlayback, PhotoStill } from './MorphPlayback';
import { defaultPose, photoView, timeline, type View } from '@/services/photoTimeline';
import { alignProgressPhotos } from '@/lib/alignProgressPhotos';
import type { alignmentStyles } from '@/services/photoAlignment';
import { Modal, Button } from '@/components/ui';
import { kgToLbs } from '@/lib/utils';
import type { ProgressPhoto } from '@/types/schema';

interface TimelapseModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Sorted newest-first, as the page already holds them. */
  photos: ProgressPhoto[];
  photoUrls: Record<string, string>;
  units: 'kg' | 'lb';
}

function formatDate(dateStr: string): string {
  return new Date(`${dateStr}T00:00:00`).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function TimelapseModal({ isOpen, onClose, photos, photoUrls, units }: TimelapseModalProps) {
  const photosInOrder = useMemo(
    () => [...photos].reverse().filter((p) => photoUrls[p.id]),
    [photos, photoUrls],
  );
  if (!isOpen || !photosInOrder.length) return null;
  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Progress timelapse" size="lg">
      <Player
        key={photosInOrder.map((p) => p.id).join(',')}
        photos={photosInOrder}
        photoUrls={photoUrls}
        units={units}
      />
    </Modal>
  );
}

function Player({ photos, photoUrls, units }: Pick<TimelapseModalProps, 'photos' | 'photoUrls' | 'units'>) {
  const [index, setIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [styles, setStyles] = useState<ReturnType<typeof alignmentStyles>>(null);
  const [aligned, setAligned] = useState(false);
  const [processed, setProcessed] = useState<number | null>(null);
  const [message, setMessage] = useState('');
  const job = useRef<AbortController | null>(null);
  const [inferred, setInferred] = useState<Record<string, View>>({});
  const [pose, setPose] = useState<View | 'All'>('All');
  const allFrames = useMemo(() => {
    const crops = Object.fromEntries(photos.map((p, i) => [p.id, aligned && styles ? styles[i] : null]));
    return timeline(
      photos.filter((p) => !aligned || crops[p.id]),
      photoUrls,
      inferred,
      crops,
      'All',
    );
  }, [photos, photoUrls, inferred, styles, aligned]);

  const poses = Array.from(new Set(allFrames.map((f) => f.photos[0].view)));
  const frames = useMemo(
    () => (!aligned || pose === 'All' ? allFrames : allFrames.filter((f) => f.photos[0].view === pose)),
    [allFrames, pose, aligned],
  );
  useEffect(() => () => job.current?.abort(), []);

  async function toggleAlignment() {
    setIsPlaying(false);
    if (job.current) {
      job.current.abort();
      job.current = null;
      setProcessed(null);
      return;
    }
    if (styles) {
      const id = frames[index]?.photos[0].id;
      const next = aligned
        ? photos
        : photos.filter(
            (p, i) =>
              styles[i] && (pose === 'All' || (inferred[p.id] ?? photoView(p.notes) ?? 'Other') === pose),
          );
      setIndex(
        Math.max(
          0,
          next.findIndex((p) => p.id === id),
        ),
      );
      setAligned(!aligned);
      return;
    }
    const controller = new AbortController();
    job.current = controller;
    setMessage('');
    setProcessed(0);
    try {
      const labels: Record<string, View> = {};
      const result = await alignProgressPhotos(
        photos.map((p) => photoUrls[p.id]),
        controller.signal,
        setProcessed,
        (i, view) => {
          if (!photoView(photos[i].notes)) labels[photos[i].id] = view;
        },
      );
      if (controller.signal.aborted) return;
      if (!result) {
        setMessage('Need two clear photos with shoulders and hips visible. Showing originals.');
        return;
      }
      setPose(
        defaultPose(
          photos.filter((_, i) => result[i]),
          labels,
        ),
      );
      setInferred(labels);
      setStyles(result);
      setIndex(0);
      setIsPlaying(false);
      setAligned(true);
    } catch {
      if (!controller.signal.aborted)
        setMessage('Alignment unavailable. Check your connection and try again.');
    } finally {
      if (job.current === controller) {
        job.current = null;
        setProcessed(null);
      }
    }
  }

  const current = frames[Math.min(index, frames.length - 1)];
  if (!current) return null;

  const displayWeight = (kg: number) =>
    units === 'lb' ? `${kgToLbs(kg).toFixed(1)} lbs` : `${kg.toFixed(1)} kg`;

  const firstDate = formatDate(frames[0].day);
  const lastDate = formatDate(frames[frames.length - 1].day);

  return (
    <div className="space-y-3">
      {/* Info banner with date range and photo count */}
      {frames.length > 0 && (
        <div className="rounded-lg bg-fill border border-sep px-3 py-2">
          <p className="text-caption text-ink-2 text-center">
            <span className="font-medium text-ink">{frames.length} photos</span>
            {firstDate !== lastDate && (
              <span>
                {' '}
                • {firstDate} to {lastDate}
              </span>
            )}
          </p>
        </div>
      )}
      {aligned && poses.length > 1 && (
        <label className="flex items-center gap-2 text-subhead">
          Pose
          <select
            className="rounded-xl bg-fill p-2"
            aria-label="Pose"
            value={pose}
            onChange={(e) => {
              setIsPlaying(false);
              setIndex(0);
              setPose(e.target.value as typeof pose);
            }}
          >
            {['All', ...poses].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
      )}
      <div className="relative aspect-[3/4] w-full max-w-[42vh] mx-auto rounded-lg overflow-hidden bg-fill ring-1 ring-sep">
        <PhotoStill photo={current.photos[0]} alt={'Progress photo from ' + formatDate(current.day)} />
        {isPlaying && (
          <MorphPlayback
            frames={frames}
            index={index}
            setIndex={setIndex}
            setPlaying={setIsPlaying}
            setMessage={setMessage}
          />
        )}
        <div className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/70 to-transparent px-3 pb-2 pt-8">
          <p className="text-body font-medium text-white">
            {formatDate(current.day)}
            {current.weight != null && ` · ${displayWeight(current.weight)}`}
            {current.fat != null && ` · ${current.fat}% BF`}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            if (!isPlaying && index >= frames.length - 1) setIndex(0);
            setIsPlaying(!isPlaying);
          }}
          disabled={processed != null || frames.length < 2}
        >
          {isPlaying ? 'Pause' : 'Play'}
        </Button>
        <input
          type="range"
          min={0}
          max={Math.max(0, frames.length - 1)}
          value={index}
          onChange={(e) => {
            setIsPlaying(false);
            setIndex(Number(e.target.value));
          }}
          className="min-w-0 flex-1 accent-action"
          aria-label="Scrub through photos"
        />
        <span className="text-caption text-ink-3 tabular-nums">
          {index + 1}/{frames.length}
        </span>
      </div>
      <div className="flex items-center gap-3 border-t border-sep pt-3">
        <Button
          variant="secondary"
          size="sm"
          onClick={toggleAlignment}
          aria-pressed={aligned}
          disabled={photos.length < 2}
        >
          {processed != null ? 'Cancel' : aligned ? 'Originals' : 'AI align'}
        </Button>
        <p className="text-caption text-ink-2" role="status">
          {processed != null
            ? processed === 0
              ? 'Loading on-device model…'
              : `Aligning ${processed} of ${photos.length}…`
            : message ||
              (aligned
                ? `Play to morph matching poses. Pause for a real photo. ${photos.length - allFrames.length} skipped. Originals unchanged.`
                : 'Align and morph on this device. Best with the same pose.')}
        </p>
      </div>
    </div>
  );
}
