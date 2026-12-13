import { fireEvent, render, screen } from '@testing-library/react';
import { IdleWorkoutPrompt } from '../IdleWorkoutPrompt';

it.each([
  ['Resume workout', 'onDismiss'],
  ['Finish workout', 'onFinish'],
  ['Include the break and resume', 'onIncludeBreak'],
] as const)('runs only the requested action for %s', (label, action) => {
  const handlers = { onDismiss: jest.fn(), onFinish: jest.fn(), onIncludeBreak: jest.fn() };
  render(<IdleWorkoutPrompt elapsedTime="12:34" {...handlers} />);
  expect(screen.getByText(/12:34/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: label }));
  for (const [key, callback] of Object.entries(handlers)) {
    expect(callback).toHaveBeenCalledTimes(key === action ? 1 : 0);
  }
});
