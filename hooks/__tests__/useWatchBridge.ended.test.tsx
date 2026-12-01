/**
 * The watch ends its HealthKit workout session only on an explicit "ended"
 * state — never on the plain inactive state the phone also sends when the
 * finish sheet opens or the workout page is left.
 */
import { act, renderHook } from '@testing-library/react';

const sent: unknown[] = [];
jest.mock('@/lib/watch/watchBridge', () => ({
  isWatchBridgeAvailable: () => true,
  sendWatchState: (state: unknown) => {
    sent.push(state);
    return Promise.resolve();
  },
  addWatchMessageListener: () => () => {},
  getPendingWatchMessages: () => Promise.resolve([]),
  ackWatchMessage: () => Promise.resolve(),
}));

import { useWatchBridge, type UseWatchBridgeOptions } from '../useWatchBridge';
import { WATCH_PROTOCOL_VERSION } from '@/lib/watch/protocol';

const base: UseWatchBridgeOptions = {
  enabled: true,
  sessionId: 's1',
  blocks: [{ id: 'b1', targetSets: 3, exercise: { name: 'Squat' } }],
  currentBlockCompletedSets: 0,
  unit: 'kg',
  currentBlockIndex: 0,
  skippedBlockIds: new Set(),
  rest: null,
  defaultRestSeconds: 120,
  goToBlock: () => {},
  finishWorkout: () => {},
};

const last = () => sent[sent.length - 1] as Record<string, unknown>;

beforeEach(() => {
  sent.length = 0;
});

it('sends a plain inactive state (no end) when the finish sheet opens', () => {
  const { rerender } = renderHook((o: UseWatchBridgeOptions) => useWatchBridge(o), { initialProps: base });
  expect(last()).toMatchObject({ active: true, sessionId: 's1' });
  rerender({ ...base, enabled: false });
  expect(last()).toEqual({ v: WATCH_PROTOCOL_VERSION, active: false });
});

it('tells the watch the workout ended once completed, and keeps saying so on unmount', () => {
  const { rerender, unmount } = renderHook((o: UseWatchBridgeOptions) => useWatchBridge(o), { initialProps: base });
  rerender({ ...base, enabled: false, ended: 'completed' });
  expect(last()).toEqual({ v: WATCH_PROTOCOL_VERSION, active: false, endedSessionId: 's1' });
  unmount();
  expect(last()).toEqual({ v: WATCH_PROTOCOL_VERSION, active: false, endedSessionId: 's1' });
});

it('endWorkout("cancelled") sends a discard immediately, before navigating away', () => {
  const { result, unmount } = renderHook((o: UseWatchBridgeOptions) => useWatchBridge(o), { initialProps: base });
  act(() => result.current.endWorkout('cancelled'));
  const discard = { v: WATCH_PROTOCOL_VERSION, active: false, endedSessionId: 's1', discardWorkout: true };
  expect(sent).toContainEqual(discard);
  unmount();
  expect(last()).toEqual(discard);
});
