'use client';

/**
 * Timelapse playback through all progress photos in chronological order,
 * with play/pause and a scrubber. Frames are the already-signed photo URLs;
 * everything runs client-side.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { alignProgressPhotos } from '@/lib/alignProgressPhotos';
import type { alignmentStyles } from '@/services/photoAlignment';
import { Modal, Button } from '@/components/ui';
import { kgToLbs } from '@/lib/utils';
import type { ProgressPhoto } from '@/types/schema';

const FRAME_MS = 700;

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
    [photos, photoUrls]
  );
  if (!isOpen || !photosInOrder.length) return null;
  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Progress timelapse" size="lg">
      <Player key={photosInOrder.map(p => p.id).join(',')} photos={photosInOrder} photoUrls={photoUrls} units={units} />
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
  const frames = photos.map((photo, i) => ({ ...photo, style: aligned ? styles?.[i] : null }))
    .filter(frame => !aligned || frame.style);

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
      const id = frames[index]?.id;
      const next = aligned ? photos : photos.filter((_, i) => styles[i]);
      setIndex(Math.max(0, next.findIndex(p => p.id === id)));
      setAligned(!aligned);
      return;
    }
    const controller = new AbortController();
    job.current = controller;
    setMessage('');
    setProcessed(0);
    try {
      const result = await alignProgressPhotos(photos.map(p => photoUrls[p.id]), controller.signal, setProcessed);
      if (controller.signal.aborted) return;
      if (!result) {
        setMessage('Need two clear photos with shoulders and hips visible. Showing originals.');
        return;
      }
      setStyles(result);
      setIndex(0);
      setIsPlaying(false);
      setAligned(true);
    } catch {
      if (!controller.signal.aborted) setMessage('Alignment unavailable. Check your connection and try again.');
    } finally {
      if (job.current === controller) {
        job.current = null;
        setProcessed(null);
      }
    }
  }

  useEffect(() => {
    if (!isPlaying || frames.length < 2) return;
    const timer = setInterval(() => {
      setIndex((current) => {
        if (current >= frames.length - 1) {
          setIsPlaying(false);
          return current;
        }
        return current + 1;
      });
    }, FRAME_MS);
    return () => clearInterval(timer);
  }, [isPlaying, frames.length]);

  const current = frames[Math.min(index, frames.length - 1)];
  if (!current) return null;

  const displayWeight = (kg: number) =>
    units === 'lb' ? `${kgToLbs(kg).toFixed(1)} lbs` : `${kg.toFixed(1)} kg`;

  const firstDate = frames[0] ? formatDate(frames[0].photoDate) : '';
  const lastDate = frames[frames.length - 1]
    ? formatDate(frames[frames.length - 1].photoDate)
    : '';

  return (
      <div className="space-y-3">
        {/* Info banner with date range and photo count */}
        {frames.length > 0 && (
          <div className="rounded-lg bg-fill border border-sep px-3 py-2">
            <p className="text-caption text-ink-2 text-center">
              <span className="font-medium text-ink">{frames.length} photos</span>
              {firstDate && lastDate && firstDate !== lastDate && (
                <span> • {firstDate} to {lastDate}</span>
              )}
            </p>
          </div>
        )}
        <div className="relative aspect-[3/4] w-full max-w-[42vh] mx-auto rounded-lg overflow-hidden bg-black ring-1 ring-sep">
          {/* Keep only the current frame and its neighbors mounted. */}
          {frames.map((photo, i) => Math.abs(i - index) <= 1 && (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              key={photo.id}
              src={photoUrls[photo.id]}
              alt={`Progress photo from ${formatDate(photo.photoDate)}`}
              aria-hidden={i !== index}
              className={photo.style ? 'absolute max-w-none' : 'absolute inset-0 w-full h-full object-cover'}
              style={{ ...photo.style, opacity: i === index ? 1 : 0 }}
            />
          ))}
          <div className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/70 to-transparent px-3 pb-2 pt-8">
            <p className="text-body font-medium text-white">
              {formatDate(current.photoDate)}
              {current.weightKg != null && ` · ${displayWeight(current.weightKg)}`}
              {current.bodyFatPercent != null && ` · ${current.bodyFatPercent}% BF`}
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
            disabled={frames.length < 2}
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
          <Button variant="secondary" size="sm" onClick={toggleAlignment}
            aria-pressed={aligned} disabled={photos.length < 2}>
            {processed != null ? 'Cancel' : aligned ? 'Originals' : 'AI align'}
          </Button>
          <p className="text-caption text-ink-2" role="status">
            {processed != null
              ? processed === 0 ? 'Loading on-device model…' : `Aligning ${processed} of ${photos.length}…`
              : message || (aligned
                ? `Aligned by shoulders and hips. ${photos.length - frames.length} skipped. Originals unchanged.`
                : 'Align framing on this device. Best with the same pose.')}
          </p>
        </div>
      </div>
  );
}
