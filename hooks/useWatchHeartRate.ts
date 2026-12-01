'use client';

/**
 * Live heart rate from the Apple Watch's workout session, for display on the
 * workout page (rest timer BPM, per-set stats). DISPLAY-ONLY: never feed it
 * into suggestions, RIR, progression or rest prescription.
 *
 * No-op on the web, in app builds without the WatchBridge plugin, and for
 * anyone without a watch: no readings arrive, `bpm` stays null and the page
 * renders exactly as before.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { getHeartRateSnapshot, liveBpm, recordHeartRate, subscribeHeartRate, type HeartRateSnapshot } from '@/lib/watch/heartRate';
import { parseWatchHeartRate } from '@/lib/watch/protocol';
import { addWatchHeartRateListener, isWatchBridgeAvailable } from '@/lib/watch/watchBridge';

const EMPTY: HeartRateSnapshot = { sessionId: null, samples: [], latest: null };

/** Listen for readings while `enabled` (a workout is in progress on screen). */
export function useWatchHeartRateListener(enabled: boolean, sessionId: string): void {
  useEffect(() => {
    if (!enabled || !sessionId || !isWatchBridgeAvailable()) return;
    return addWatchHeartRateListener((raw) => {
      const message = parseWatchHeartRate(raw);
      if (message) recordHeartRate(message, sessionId);
    });
  }, [enabled, sessionId]);
}

/** The readings for `sessionId` (empty for any other workout). */
export function useHeartRateSamples(sessionId: string): HeartRateSnapshot {
  const snapshot = useSyncExternalStore(subscribeHeartRate, getHeartRateSnapshot, () => EMPTY);
  return snapshot.sessionId === sessionId ? snapshot : EMPTY;
}

/** Current BPM, or null when there's no recent reading. Re-checks staleness every few seconds. */
export function useLiveBpm(sessionId: string): number | null {
  const { latest } = useHeartRateSamples(sessionId);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!latest) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(id);
  }, [latest]);
  return liveBpm(latest, now);
}
