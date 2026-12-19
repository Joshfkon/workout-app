/**
 * After a weigh-in from Home, a "Weight logged" sheet shows the trend chart
 * so the number lands in context, with the change since the last weigh-in.
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

jest.mock('recharts', () => ({
  ResponsiveContainer: ({ children }: { children?: React.ReactNode }) => (
    <div data-testid="chart">{children}</div>
  ),
  LineChart: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  Line: () => null,
  XAxis: () => null,
  YAxis: () => null,
  CartesianGrid: () => null,
  Tooltip: () => null,
  ReferenceLine: () => null,
  ReferenceArea: () => null,
}));

import { WeighInLoggedSheet } from '../WeighInLoggedSheet';
import { setClock, resetClock } from '@/lib/clock';

const h = (date: string, weight: number) => ({ date, weight, unit: 'lb' });

describe('WeighInLoggedSheet', () => {
  beforeEach(() =>
    setClock({ now: () => new Date(2026, 11, 19, 8, 0), today: () => '2026-12-19' as never })
  );
  afterEach(() => resetClock());

  const history = [h('2026-12-12', 184), h('2026-12-17', 183.2), h('2026-12-19', 182.4)];

  it('shows the logged weight, the change since last weigh-in, and the chart', () => {
    render(
      <WeighInLoggedSheet isOpen onClose={() => {}} savedDate="2026-12-19" weightHistory={history} preferredUnit="lb" />
    );
    expect(screen.getByTestId('weigh-in-logged-weight')).toHaveTextContent('182.4 lb');
    expect(screen.getByTestId('weigh-in-logged-change')).toHaveTextContent('−0.8 lb since Dec 17');
    expect(screen.getByTestId('chart')).toBeInTheDocument();
  });

  it('does not claim a first weigh-in when nothing earlier is loaded', () => {
    render(
      <WeighInLoggedSheet
        isOpen
        onClose={() => {}}
        savedDate="2026-12-19"
        weightHistory={[h('2026-12-19', 182.4)]}
        preferredUnit="lb"
      />
    );
    // Home loads only 90 days, so "nothing earlier" can't be called a first
    // weigh-in (Codex review on #915).
    const change = screen.getByTestId('weigh-in-logged-change');
    expect(change).toHaveTextContent(/No earlier weigh-in in the last 90 days/);
    expect(change).not.toHaveTextContent(/first/i);
  });

  it('links to the full body trends and closes on Done', async () => {
    const user = userEvent.setup();
    const onClose = jest.fn();
    render(
      <WeighInLoggedSheet isOpen onClose={onClose} savedDate="2026-12-19" weightHistory={history} preferredUnit="lb" />
    );
    expect(screen.getByRole('link', { name: /body trends/i })).toHaveAttribute('href', '/dashboard/analytics?tab=body');
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(onClose).toHaveBeenCalled();
  });
});
