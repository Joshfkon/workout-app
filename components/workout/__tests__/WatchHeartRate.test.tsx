import { act, render, screen } from '@testing-library/react';
import { LiveHeartRate, SetHeartRateLine } from '../WatchHeartRate';
import { recordHeartRate, resetHeartRateStore } from '@/lib/watch/heartRate';

beforeEach(() => resetHeartRateStore());

describe('watch heart rate display', () => {
  it('renders nothing without readings (no watch)', () => {
    const { container } = render(
      <>
        <LiveHeartRate sessionId="s1" />
        <SetHeartRateLine sessionId="s1" setNumber={1} loggedAtMs={Date.now()} workSeconds={40} previousLoggedAtMs={null} />
      </>
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('shows live BPM and per-set stats once readings arrive', () => {
    const now = Date.now();
    render(
      <>
        <LiveHeartRate sessionId="s1" />
        <SetHeartRateLine sessionId="s1" setNumber={2} loggedAtMs={now} workSeconds={30} previousLoggedAtMs={now - 200_000} />
      </>
    );
    act(() => {
      recordHeartRate({ type: 'heartRate', sessionId: 's1', bpm: 98, at: now - 40_000 }, 's1');
      recordHeartRate({ type: 'heartRate', sessionId: 's1', bpm: 120, at: now - 20_000 }, 's1');
      recordHeartRate({ type: 'heartRate', sessionId: 's1', bpm: 140, at: now - 1_000 }, 's1');
    });
    expect(screen.getByTestId('live-heart-rate')).toHaveTextContent('140');
    expect(screen.getByTestId('set-heart-rate-2')).toHaveTextContent('130 avg · 140 max · 98 at end of rest');
  });

  it('ignores readings for another workout', () => {
    const { container } = render(<LiveHeartRate sessionId="s1" />);
    act(() => {
      recordHeartRate({ type: 'heartRate', sessionId: 's2', bpm: 120, at: Date.now() }, 's2');
    });
    expect(container).toBeEmptyDOMElement();
  });
});
