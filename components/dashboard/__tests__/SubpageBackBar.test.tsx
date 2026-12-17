import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const mockPathname = jest.fn();
const mockBack = jest.fn();
const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  usePathname: () => mockPathname(),
  useRouter: () => ({ back: mockBack, push: mockPush }),
}));

import { SubpageBackBar, backFallback, isMoreSubpage } from '../SubpageBackBar';

beforeEach(() => jest.clearAllMocks());

describe('isMoreSubpage', () => {
  it.each(['/dashboard/apple-health', '/dashboard/blood-pressure', '/dashboard/insights', '/dashboard/settings', '/dashboard/settings/training'])(
    'shows Back on %s',
    (p) => expect(isMoreSubpage(p)).toBe(true)
  );
  it.each(['/dashboard', '/dashboard/more', '/dashboard/train', '/dashboard/nutrition', '/dashboard/discover/abc', '/dashboard/workout/123'])(
    'no Back on %s',
    (p) => expect(isMoreSubpage(p)).toBe(false)
  );
});

describe('backFallback', () => {
  it('goes to the parent More page from a nested page, else to More', () => {
    expect(backFallback('/dashboard/settings/training')).toBe('/dashboard/settings');
    expect(backFallback('/dashboard/apple-health')).toBe('/dashboard/more');
  });
});

describe('SubpageBackBar', () => {
  it('opened directly (no in-app history): Back goes to More', async () => {
    mockPathname.mockReturnValue('/dashboard/blood-pressure');
    render(<SubpageBackBar />);
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(mockPush).toHaveBeenCalledWith('/dashboard/more');
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('after navigating within the app, Back goes back in history', async () => {
    mockPathname.mockReturnValue('/dashboard/more');
    const { rerender } = render(<SubpageBackBar />);
    mockPathname.mockReturnValue('/dashboard/apple-health');
    rerender(<SubpageBackBar />);
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(mockBack).toHaveBeenCalled();
  });

  it('renders nothing on a tab page', () => {
    mockPathname.mockReturnValue('/dashboard/more');
    const { container } = render(<SubpageBackBar />);
    expect(container).toBeEmptyDOMElement();
  });
});
