import { render, screen } from '@testing-library/react';
import { SubscriptionCard } from '../SubscriptionCard';

const mockSubscription = {
  tier: 'elite',
  status: 'trialing',
  effectiveTier: 'elite',
  isTrialing: true,
  trialDaysRemaining: 9,
  trialEndsAt: new Date('2026-12-15T00:00:00Z'),
  currentPeriodEnd: null,
  cancelAtPeriodEnd: false,
  openPortal: jest.fn(),
  isLoading: false,
};

let mockNative = false;
let mockApple = false;

jest.mock('@/hooks/useSubscription', () => ({ useSubscription: () => mockSubscription }));
jest.mock('@/hooks/useIsNativePlatform', () => ({ useIsNativePlatform: () => mockNative }));
jest.mock('@/lib/integrations/applePurchases', () => ({ isApplePurchasesAvailable: () => mockApple }));

describe('SubscriptionCard on iOS', () => {
  it('links to the in-app plan picker when App Store purchases are available', () => {
    mockNative = true;
    mockApple = true;
    render(<SubscriptionCard />);
    expect(screen.getByRole('link')).toHaveAttribute('href', '/dashboard/pricing');
    expect(screen.getByText('Plans & billing')).toBeInTheDocument();
    expect(screen.queryByText(/managed on the web/i)).not.toBeInTheDocument();
  });

  it('keeps the web-managed note on an app build without the purchases plugin', () => {
    mockNative = true;
    mockApple = false;
    render(<SubscriptionCard />);
    expect(screen.getByText(/managed on the web/i)).toBeInTheDocument();
    expect(screen.queryByText('Plans & billing')).not.toBeInTheDocument();
  });

  it('does not show the App Store link on the web', () => {
    mockNative = false;
    mockApple = false;
    render(<SubscriptionCard />);
    expect(screen.queryByText(/managed on the web/i)).not.toBeInTheDocument();
    expect(screen.queryByText('Plans & billing')).not.toBeInTheDocument();
  });
});
