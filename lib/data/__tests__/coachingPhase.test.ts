jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }));
import { toPhaseType, phaseWeekNumber } from '@/lib/data/coachingContext';

describe('coach phase mapping', () => {
  it('maps date-spanned phase types to the coach phase types', () => {
    expect(toPhaseType('cut')).toBe('cut');
    expect(toPhaseType('bulk')).toBe('bulk');
    expect(toPhaseType('maintenance')).toBe('maintain');
    expect(toPhaseType('recomp')).toBe('maintain');
  });
  it('counts phase weeks from the start day', () => {
    expect(phaseWeekNumber('2026-12-01', '2026-12-01')).toBe(1);
    expect(phaseWeekNumber('2026-12-01', '2026-12-07')).toBe(1);
    expect(phaseWeekNumber('2026-12-01', '2026-12-08')).toBe(2);
    expect(phaseWeekNumber('2026-12-10', '2026-12-01')).toBe(1);
  });
});
