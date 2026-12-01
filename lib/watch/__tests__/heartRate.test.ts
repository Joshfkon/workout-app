import {
  computeSetHeartRate,
  estimateSetWorkSeconds,
  getHeartRateSnapshot,
  liveBpm,
  recordHeartRate,
  resetHeartRateStore,
  type HeartRateSample,
} from '../heartRate';
import type { WatchHeartRateMessage } from '../protocol';

const hr = (at: number, bpm: number, sessionId: string | null = 's1'): WatchHeartRateMessage => ({
  type: 'heartRate',
  sessionId,
  bpm,
  at,
});

describe('liveBpm', () => {
  it('shows a recent reading and hides a stale one', () => {
    expect(liveBpm({ at: 1_000, bpm: 120 }, 10_000)).toBe(120);
    expect(liveBpm({ at: 1_000, bpm: 120 }, 1_000 + 31_000)).toBeNull();
    expect(liveBpm(null, 0)).toBeNull();
  });
});

describe('estimateSetWorkSeconds', () => {
  it('scales with reps and clamps to 15-120 s', () => {
    expect(estimateSetWorkSeconds(8, false)).toBe(40);
    expect(estimateSetWorkSeconds(1, false)).toBe(15);
    expect(estimateSetWorkSeconds(50, false)).toBe(120);
    expect(estimateSetWorkSeconds(45, true)).toBe(50); // a 45 s hold
  });
});

describe('computeSetHeartRate', () => {
  // A reading every 5 s from t=0 to t=300 s: resting ~100, then a set from 240 s to 280 s.
  const samples: HeartRateSample[] = [];
  for (let t = 0; t <= 300; t += 5) {
    const bpm = t < 240 ? 100 : t <= 285 ? 120 + (t - 240) : 140;
    samples.push({ at: t * 1000, bpm });
  }

  it('averages and peaks over the estimated working window, with HR at the end of rest', () => {
    const stats = computeSetHeartRate(samples, { loggedAtMs: 280_000, workSeconds: 40, previousLoggedAtMs: 60_000 });
    // Window 240-285 s: 120,125,...,165 (10 readings)
    expect(stats).toEqual({ avgBpm: 143, maxBpm: 165, restEndBpm: 100, sampleCount: 10 });
  });

  it('never reaches back before the previous set', () => {
    const stats = computeSetHeartRate(samples, { loggedAtMs: 280_000, workSeconds: 120, previousLoggedAtMs: 250_000 });
    expect(stats?.sampleCount).toBe(8); // 250-285 s
    // The reading before the window belongs to the previous set, not to a rest.
    expect(stats?.restEndBpm).toBeNull();
  });

  it('returns null with no readings in the window (watch not running then)', () => {
    expect(computeSetHeartRate(samples, { loggedAtMs: 900_000, workSeconds: 40, previousLoggedAtMs: null })).toBeNull();
    expect(computeSetHeartRate([], { loggedAtMs: 280_000, workSeconds: 40, previousLoggedAtMs: null })).toBeNull();
  });
});

describe('heart-rate store', () => {
  beforeEach(() => resetHeartRateStore());

  it('keeps readings for the workout on screen, sorted, and ignores other workouts', () => {
    expect(recordHeartRate(hr(2_000, 110), 's1')).toBe(true);
    expect(recordHeartRate(hr(1_000, 100), 's1')).toBe(true); // out of order
    expect(recordHeartRate(hr(2_000, 112), 's1')).toBe(true); // same moment: replaces
    expect(recordHeartRate(hr(3_000, 150, 'other'), 's1')).toBe(false);
    expect(recordHeartRate(hr(4_000, 120, null), 's1')).toBe(true); // untagged
    const snap = getHeartRateSnapshot();
    expect(snap.samples).toEqual([
      { at: 1_000, bpm: 100 },
      { at: 2_000, bpm: 112 },
      { at: 4_000, bpm: 120 },
    ]);
    expect(snap.latest).toEqual({ at: 4_000, bpm: 120 });
  });

  it('starts over when another workout is on screen', () => {
    recordHeartRate(hr(1_000, 100), 's1');
    recordHeartRate(hr(2_000, 130, 's2'), 's2');
    expect(getHeartRateSnapshot()).toMatchObject({ sessionId: 's2', samples: [{ at: 2_000, bpm: 130 }] });
  });
});
