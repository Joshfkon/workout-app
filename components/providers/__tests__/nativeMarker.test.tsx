import { render, waitFor } from '@testing-library/react';

jest.mock('@/lib/integrations/capacitor-stub', () => ({ initializeCapacitorListeners: () => {} }));
jest.mock('@/lib/integrations/keyboard', () => ({ showKeyboardAccessoryBar: async () => {} }));

import { NativeAppBehavior } from '../NativeAppBehavior';

describe('NativeAppBehavior data-native marker', () => {
  afterEach(() => {
    delete (window as unknown as { Capacitor?: unknown }).Capacitor;
    document.documentElement.removeAttribute('data-native');
  });

  it('marks <html> inside the app shell and puts the mark back if something removes it', async () => {
    (window as unknown as { Capacitor: unknown }).Capacitor = { isNativePlatform: () => true };
    const { unmount } = render(<NativeAppBehavior />);
    expect(document.documentElement.hasAttribute('data-native')).toBe(true);
    document.documentElement.removeAttribute('data-native');
    await waitFor(() => expect(document.documentElement.hasAttribute('data-native')).toBe(true));
    unmount();
  });

  it('leaves the web alone', () => {
    render(<NativeAppBehavior />);
    expect(document.documentElement.hasAttribute('data-native')).toBe(false);
  });
});
