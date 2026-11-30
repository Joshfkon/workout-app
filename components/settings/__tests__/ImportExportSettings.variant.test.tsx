import { render, screen } from '@testing-library/react';
import { ImportExportSettings } from '@/components/settings/ImportExportSettings';

jest.mock('@/lib/supabase/client', () => ({
  createUntypedClient: () => ({
    auth: { getUser: () => Promise.resolve({ data: { user: { id: 'u1' } } }) },
  }),
}));

describe('ImportExportSettings variants', () => {
  it('settings: import and export tabs, LoseIt, and the maintenance cards', () => {
    render(<ImportExportSettings />);
    expect(screen.getByRole('button', { name: 'Export' })).toBeInTheDocument();
    expect(screen.getByText('LoseIt')).toBeInTheDocument();
    expect(screen.getByText('Data maintenance')).toBeInTheDocument();
    expect(screen.getByText('Danger zone')).toBeInTheDocument();
  });

  it('onboarding: workout import only (Strong, Hevy), nothing destructive', () => {
    render(<ImportExportSettings variant="onboarding" onDone={jest.fn()} />);
    expect(screen.getByText('Import your workout history')).toBeInTheDocument();
    expect(screen.getByText('Strong App')).toBeInTheDocument();
    expect(screen.getByText('Hevy')).toBeInTheDocument();
    expect(screen.queryByText('LoseIt')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Export' })).not.toBeInTheDocument();
    expect(screen.queryByText('Data maintenance')).not.toBeInTheDocument();
    expect(screen.queryByText('Danger zone')).not.toBeInTheDocument();
    // Continue only appears once an import has succeeded.
    expect(screen.queryByTestId('import-continue')).not.toBeInTheDocument();
  });
});
