'use client';
import { useEffect, useRef, useState } from 'react';
import type { TimelineFrame } from '@/services/photoTimeline';
import { playTimeline } from '@/lib/images/timelinePlayback';

// Keep the still mounted behind the transparent canvas until the first
// frame is ready. Pausing and scrubbing always show a real photograph.
export function PhotoStill({ photo, alt }: { photo: TimelineFrame['photos'][number]; alt: string }) {
  const { points: _, backdrop, ...style } = photo.crop ?? {};
  return (
    <>
      {backdrop && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={photo.url}
          alt=""
          aria-hidden
          className="absolute inset-0 w-full h-full object-cover scale-125 blur-xl"
        />
      )}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        alt={alt}
        src={photo.url}
        className={photo.crop ? 'absolute max-w-none' : 'absolute inset-0 w-full h-full object-cover'}
        style={style}
      />
    </>
  );
}

type Props = {
  frames: TimelineFrame[];
  index: number;
  setIndex: (i: number) => void;
  setPlaying: (v: boolean) => void;
  setMessage: (s: string) => void;
};
export function MorphPlayback({ frames: sequence, index, setIndex, setPlaying, setMessage }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  // A background data refresh must not restart the movie.
  const [frames] = useState(sequence);
  const [start] = useState(index);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let last = start;
    playTimeline({
      frames,
      start,
      canvas: canvas.current!,
      signal,
      onPaint: (i) => {
        if (last !== i) {
          setIndex(i);
          last = i;
        }
      },
    })
      .catch(() => {
        if (!signal.aborted)
          setMessage('Could not load a photo. Reopen your progress photos and try again.');
      })
      .finally(() => {
        if (!signal.aborted) setPlaying(false);
      });
    return () => controller.abort();
  }, [frames, start, setIndex, setPlaying, setMessage]);
  return <canvas ref={canvas} aria-hidden className="absolute inset-0 w-full h-full object-contain" />;
}
