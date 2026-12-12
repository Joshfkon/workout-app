import { fireEvent, render, screen } from '@testing-library/react';
import { TimelapseModal } from '../TimelapseModal';
import { alignProgressPhotos } from '@/lib/alignProgressPhotos';
import type { ProgressPhoto } from '@/types/schema';

jest.mock('@/lib/alignProgressPhotos', () => ({ alignProgressPhotos: jest.fn() }));
const align = alignProgressPhotos as jest.Mock;
const props = {
  isOpen: true, onClose: jest.fn(), units: 'kg' as const,
  photos: ['3','2','1'].map(id => ({ id, photoDate: '2026-01-0'+id } as ProgressPhoto)),
  photoUrls: { '1': '/one', '2': '/two', '3': '/three' }
};

test('opt-in alignment keeps dates and originals, skipping uncertain frames only in aligned mode', async () => {
  align.mockResolvedValueOnce([{left:'10%'}, null, {left:'20%'}]);
  render(<TimelapseModal {...props} />);
  expect(align).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('AI align'));
  expect(await screen.findByText('1/2')).toBeInTheDocument();
  expect(align.mock.calls[0][0]).toEqual(['/one','/two','/three']);
  fireEvent.change(screen.getByRole('slider'), {target:{value:'1'}});
  expect(screen.getByRole('img')).toHaveAttribute('src','/three');
  fireEvent.click(screen.getByText('Originals'));
  expect(screen.getByText('3/3')).toBeInTheDocument();
});

test('closing cancels an outstanding analysis', () => {
  align.mockReturnValueOnce(new Promise(() => {}));
  const { rerender } = render(<TimelapseModal {...props} />);
  fireEvent.click(screen.getByText('AI align'));
  const signal = align.mock.calls[align.mock.calls.length - 1][1];
  rerender(<TimelapseModal {...props} isOpen={false} />);
  expect(signal.aborted).toBe(true);
});
