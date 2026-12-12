import { fireEvent, render, screen } from '@testing-library/react';
import { PhotoLock, usePhotoLock } from '../PhotoLock';

const mockStatus = jest.fn();
const mockAuth = jest.fn();
jest.mock('@/lib/integrations/liveActivity', () => ({
  getPlugin: () => ({ photoLockStatus: mockStatus, authenticatePhotos: mockAuth }),
}));
jest.mock('@/lib/integrations/capacitor-stub', () => ({
  getPlatform: () => 'ios',
  isNativePlatform: () => true,
}));
function Gallery() {
  const gate = usePhotoLock();
  return (
    <>
      <PhotoLock gate={gate} settings />
      {gate.visible && <span>Photo visible</span>}
    </>
  );
}
beforeEach(() => {
  mockStatus.mockReset();
  mockAuth.mockReset();
});
test('content stays hidden on failure, and pagehide locks an authenticated gallery', async () => {
  mockStatus.mockResolvedValue({ enabled: true });
  mockAuth.mockRejectedValueOnce(new Error('cancelled')).mockResolvedValueOnce({ enabled: true });
  render(<Gallery />);
  expect(screen.queryByText('Photo visible')).toBeNull();
  fireEvent.click(await screen.findByText('Unlock progress photos'));
  expect(await screen.findByText(/Authentication cancelled/)).toBeInTheDocument();
  expect(screen.queryByText('Photo visible')).toBeNull();
  fireEvent.click(screen.getByText('Unlock progress photos'));
  expect(await screen.findByText('Photo visible')).toBeInTheDocument();
  fireEvent(window, new Event('pagehide'));
  expect(screen.queryByText('Photo visible')).toBeNull();
});
test('a lock status error fails closed and retry rechecks native preferences', async () => {
  mockStatus.mockRejectedValueOnce(new Error('not ready')).mockResolvedValueOnce({ enabled: true });
  render(<Gallery />);
  fireEvent.click(await screen.findByText(/Could not check/));
  expect(await screen.findByText('Unlock progress photos')).toBeInTheDocument();
  expect(screen.queryByText('Photo visible')).toBeNull();
});
test('legacy iOS shells without a lock method retain photo access', async () => {
  mockStatus.mockRejectedValue({ code: 'UNIMPLEMENTED' });
  render(<Gallery />);
  expect(await screen.findByText('Photo visible')).toBeInTheDocument();
  expect(screen.queryByText('Enable photo lock')).toBeNull();
});
test('enabling and disabling each ask iOS for authentication', async () => {
  mockStatus.mockResolvedValue({ enabled: false });
  mockAuth.mockResolvedValueOnce({ enabled: true }).mockResolvedValueOnce({ enabled: false });
  render(<Gallery />);
  fireEvent.click(await screen.findByText('Enable photo lock'));
  fireEvent.click(await screen.findByText('Disable photo lock'));
  expect(await screen.findByText('Enable photo lock')).toBeInTheDocument();
  expect(mockAuth.mock.calls).toEqual([[{ enabled: true }], [{ enabled: false }]]);
});
