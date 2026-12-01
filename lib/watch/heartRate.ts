/**
 * Live heart rate from the Apple Watch, kept in memory for the workout page.
 *
 * DISPLAY-ONLY (same rule as the motion pipeline): the live BPM on the rest
 * timer and the per-set stats under completed sets are for the lifter to
 * look at. Nothing in training-plan logic — suggestions, RIR, progression,
 * volume, rest prescription — may read from here, and nothing here is
 * persisted to the database.
 *
 * The store is module-level so a client-side navigation away from the
 * workout page and back keeps the readings; it resets when readings for a
 * different workout arrive. A full reload starts empty (by design — the
 * watch saves the full trace to Apple Health).
 */
import { HEART_RATE_MAX_AGE_MS, type WatchHeartRateMessage } from './protocol';

export interface HeartRateSample {
  /** Epoch ms. */
  at: number;
  bpm: number;
}

export interface SetHeartRateStats {
  avgBpm: number;
  maxBpm: number;
  /** HR just before the set began, i.e. at the end of the rest before it. Null when no reading covers that moment. */
  restEndBpm: number | null;
  sampleCount: number;
}

/** Bound memory: ~5 h at one reading every 5 s. */
const MAX_SAMPLES = 4000;

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

/** The BPM to show now, or null when the latest reading is too old (watch session stopped, out of range). */
export function liveBpm(latest: HeartRateSample | null, nowMs: number): number | null {
  if (!latest) return null;
  return nowMs - latest.at <= HEART_RATE_MAX_AGE_MS ? latest.bpm : null;
}

/**
 * Rough working time of a set, used to place its HR window before the log
 * tap. We only know when a set was LOGGED, not when the first rep began, so
 * the window is estimated from its size: ~4 s per rep plus setup, or the
 * held duration for timed sets, clamped to 15–120 s.
 */
export function estimateSetWorkSeconds(reps: number, isDurationBased: boolean): number {
  const raw = isDurationBased ? reps + 5 : reps * 4 + 8;
  return Math.min(120, Math.max(15, Number.isFinite(raw) ? raw : 15));
}

/** Index of the first sample at or after `t` (samples sorted by time). */
function lowerBound(samples: ReadonlyArray<HeartRateSample>, t: number): number {
  let lo = 0;
  let hi = samples.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].at < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Readings arrive every ~5 s; a reading this close to a moment describes it. */
const NEAREST_TOLERANCE_MS = 15_000;
/** Readings can lag the log tap a little; include a short tail after it. */
const SET_TAIL_MS = 5_000;

/**
 * HR stats for one set: average and peak across its estimated working window
 * (ending a few seconds after it was logged), plus the reading at the
 * window's start — the end of the rest that preceded it. The window never
 * reaches back past the previous set's log.
 */
export function computeSetHeartRate(
  samples: ReadonlyArray<HeartRateSample>,
  set: { loggedAtMs: number; workSeconds: number; previousLoggedAtMs: number | null }
): SetHeartRateStats | null {
  if (samples.length === 0 || !Number.isFinite(set.loggedAtMs)) return null;
  const earliest = set.previousLoggedAtMs != null ? set.previousLoggedAtMs : -Infinity;
  const start = Math.max(earliest, set.loggedAtMs - set.workSeconds * 1000);
  const end = set.loggedAtMs + SET_TAIL_MS;

  let sum = 0;
  let count = 0;
  let max = 0;
  for (let i = lowerBound(samples, start); i < samples.length && samples[i].at <= end; i++) {
    sum += samples[i].bpm;
    max = Math.max(max, samples[i].bpm);
    count++;
  }
  if (count === 0) return null;

  // End of rest: the last reading before the window starts (within tolerance).
  const before = lowerBound(samples, start) - 1;
  const restEnd =
    before >= 0 && start - samples[before].at <= NEAREST_TOLERANCE_MS && samples[before].at > earliest
      ? samples[before].bpm
      : null;

  return { avgBpm: Math.round(sum / count), maxBpm: max, restEndBpm: restEnd, sampleCount: count };
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export interface HeartRateSnapshot {
  sessionId: string | null;
  samples: ReadonlyArray<HeartRateSample>;
  latest: HeartRateSample | null;
}

const EMPTY: HeartRateSnapshot = { sessionId: null, samples: [], latest: null };
let snapshot: HeartRateSnapshot = EMPTY;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

/**
 * Add a validated reading for `currentSessionId` (the workout on screen). A
 * reading tagged with another workout is ignored; an untagged one (the watch
 * session started from the phone before it learned the id) is accepted.
 */
export function recordHeartRate(message: WatchHeartRateMessage, currentSessionId: string): boolean {
  if (message.sessionId !== null && message.sessionId !== currentSessionId) return false;
  const base = snapshot.sessionId === currentSessionId ? snapshot.samples : [];
  const sample: HeartRateSample = { at: message.at, bpm: message.bpm };
  let next: HeartRateSample[];
  if (base.length === 0 || base[base.length - 1].at < sample.at) {
    next = [...base, sample];
  } else {
    // Out of order or a repeat of the same moment: insert in place, replace on equal time.
    const i = lowerBound(base, sample.at);
    next = base[i]?.at === sample.at
      ? [...base.slice(0, i), sample, ...base.slice(i + 1)]
      : [...base.slice(0, i), sample, ...base.slice(i)];
  }
  if (next.length > MAX_SAMPLES) next = next.slice(next.length - MAX_SAMPLES);
  snapshot = { sessionId: currentSessionId, samples: next, latest: next[next.length - 1] };
  emit();
  return true;
}

export function getHeartRateSnapshot(): HeartRateSnapshot {
  return snapshot;
}

export function subscribeHeartRate(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Test hook. */
export function resetHeartRateStore(): void {
  snapshot = EMPTY;
  emit();
}
