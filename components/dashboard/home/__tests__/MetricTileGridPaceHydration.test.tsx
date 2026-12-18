/**
 * The calorie pace word depends on the local time of day. The server renders
 * in UTC, so the tile must not show a pace until the client clock (`now`) is
 * known; otherwise the server's "behind" and the phone's "on pace" differ and
 * hydration fails (React #418/#423/#425 on the live home page).
 */
import { render, screen } from '@testing-library/react';
import { MetricTileGrid } from '@/components/dashboard/home/MetricTileGrid';

function renderGrid(now: Date | null) {
  return render(
    <MetricTileGrid
      now={now}
      nutritionTotals={{ calories: 0, protein: 0, carbs: 0, fat: 0 }}
      nutritionTargets={{ calories: 2000, protein: 180 }}
      liftTrends={null}
      volume={null}
      latestWeight={null}
      weightUnit="lb"
      weightHistory={[]}
      weightRate={null}
      bodyComp={null}
      onLogWeight={() => {}}
    />
  );
}

const paceWord = /·\s*(on pace|behind|ahead)/;

describe('MetricTileGrid — calorie pace is client-only', () => {
  it('shows no pace word before the client clock is known (server render)', () => {
    renderGrid(null);
    expect(screen.getByText(/protein to go/).textContent).not.toMatch(paceWord);
  });

  it('shows a pace word once the local time is known', () => {
    // 3 pm local with nothing eaten: well into the default 07:00–21:00 window.
    const afternoon = new Date(2026, 11, 18, 15, 0, 0);
    renderGrid(afternoon);
    expect(screen.getByText(/protein to go/).textContent).toMatch(paceWord);
  });
});
