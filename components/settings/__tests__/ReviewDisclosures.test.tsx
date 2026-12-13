import { fireEvent, render, screen } from '@testing-library/react';
import { deleteAccount } from '@/lib/actions/account';
import PrivacyPolicyPage from '@/app/privacy/page';
import TermsOfServicePage from '@/app/terms/page';
import { DeleteAccountCard } from '../DeleteAccountCard';
import { GymEquipmentSettings } from '../GymEquipmentSettings';

jest.mock('@/lib/actions/account', () => ({ deleteAccount: jest.fn() }));
jest.mock('@/lib/query/clientCachePurge', () => ({ purgeUserCaches: jest.fn() }));
const mockFrom = jest.fn();
jest.mock('@/lib/supabase/client', () => ({
  createUntypedClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'owner' } } }) },
    from: mockFrom,
  }),
}));

afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

it('warns about Apple renewals before confirming deletion and keeps deletion optional', () => {
  render(<DeleteAccountCard />);
  fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
  expect(screen.getByText(/does not cancel an App Store subscription/)).toBeVisible();
  expect(screen.getByRole('link', { name: 'Manage Apple subscriptions' }))
    .toHaveAttribute('href', 'https://apps.apple.com/account/subscriptions');
  const remove = screen.getByRole('button', { name: 'Permanently delete' });
  expect(remove).toBeDisabled();
  fireEvent.change(screen.getByLabelText(/Type DELETE to confirm/), { target: { value: 'DELETE' } });
  expect(remove).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(deleteAccount).not.toHaveBeenCalled();
});

it('describes each billing channel and the free outcome of the signup trial', () => {
  const { container } = render(<TermsOfServicePage />);
  expect(container).toHaveTextContent('Apple bills App Store purchases');
  expect(container).toHaveTextContent('Stripe processes purchases on our website');
  expect(container).toHaveTextContent('return to the Free plan without a charge');
  expect(container).not.toHaveTextContent('mobile apps do not sell subscriptions');
});

it('explains why precise gym coordinates are kept and how to remove them', () => {
  const { container } = render(<PrivacyPolicyPage />);
  expect(container).toHaveTextContent('approximate or precise location');
  expect(container).toHaveTextContent('latitude and longitude on our servers');
  expect(container).toHaveTextContent('Forget coordinates');
});

it('removes only coordinates for the current user even with one default gym', async () => {
  const gym = { id: 'home', name: 'Home', is_default: true, latitude: 0, longitude: 1 };
  const updateQuery = {
    eq: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    single: async () => ({ data: { id: gym.id }, error: null }),
  };
  const update = jest.fn(() => updateQuery);
  mockFrom.mockImplementation((table: string) => table === 'gym_locations'
    ? { select: () => ({ eq: async () => ({ data: [gym] }) }), update }
    : { select: () => ({ order: async () => ({ data: [] }) }) });
  jest.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  render(<GymEquipmentSettings />);
  const menu = await screen.findByRole('button', { name: 'Options for Home' });
  fireEvent.click(menu);
  fireEvent.click(screen.getByText('Forget coordinates'));
  expect(update).not.toHaveBeenCalled();
  fireEvent.click(menu);
  fireEvent.click(screen.getByText('Forget coordinates'));
  expect(await screen.findByText(/Saved coordinates removed/)).toBeVisible();
  expect(update).toHaveBeenCalledWith({ latitude: null, longitude: null });
  expect(updateQuery.eq.mock.calls).toEqual([['id', 'home'], ['user_id', 'owner']]);
  fireEvent.click(menu);
  expect(screen.queryByText('Forget coordinates')).not.toBeInTheDocument();
});
