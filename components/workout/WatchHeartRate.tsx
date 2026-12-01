'use client';

/**
 * Apple Watch heart rate on the workout page. DISPLAY-ONLY (like motion):
 * these read the in-memory store from hooks/useWatchHeartRate and render
 * nothing at all when there are no readings (no watch, web, older app).
 * Each subscribes on its own so a reading every few seconds re-renders only
 * this text, not the workout page or its exercise cards.
 */
import { useMemo } from 'react';
import { useHeartRateSamples, useLiveBpm } from '@/hooks/useWatchHeartRate';
import { computeSetHeartRate } from '@/lib/watch/heartRate';

function Heart() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3 w-3 shrink-0 fill-current text-status-bad">
      <path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.7 4.5c2.1 0 3.6 1.1 4.3 2.4.7-1.3 2.2-2.4 4.3-2.4 3.7 0 5.8 3.9 4.3 7.3C19.5 16.4 12 21 12 21z" />
    </svg>
  );
}

/** Current BPM, e.g. on the rest timer. */
export function LiveHeartRate({ sessionId }: { sessionId: string }) {
  const bpm = useLiveBpm(sessionId);
  if (bpm == null) return null;
  return (
    <span
      className="ml-2 inline-flex shrink-0 items-center gap-1 tabular-nums text-ink-2"
      data-testid="live-heart-rate"
      aria-label={`Heart rate ${bpm} beats per minute`}
    >
      <Heart />
      {bpm}
    </span>
  );
}

/** Avg / max HR during a completed set, and HR at the end of the rest before it. */
export function SetHeartRateLine({
  sessionId,
  setNumber,
  loggedAtMs,
  workSeconds,
  previousLoggedAtMs,
}: {
  sessionId: string;
  setNumber: number;
  loggedAtMs: number;
  workSeconds: number;
  previousLoggedAtMs: number | null;
}) {
  const { samples } = useHeartRateSamples(sessionId);
  const stats = useMemo(
    () => computeSetHeartRate(samples, { loggedAtMs, workSeconds, previousLoggedAtMs }),
    [samples, loggedAtMs, workSeconds, previousLoggedAtMs]
  );
  if (!stats) return null;
  return (
    <p
      className="-mt-1.5 flex items-center gap-1 pb-1 pl-7 pr-2 text-caption leading-4 tabular-nums text-ink-2"
      data-testid={`set-heart-rate-${setNumber}`}
    >
      <Heart />
      <span>
        {stats.avgBpm} avg · {stats.maxBpm} max
        {stats.restEndBpm != null && ` · ${stats.restEndBpm} at end of rest`}
      </span>
    </p>
  );
}
