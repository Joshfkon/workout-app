/**
 * weighInChange — the headline for the "Weight logged" sheet Home shows
 * after a weigh-in: the saved weight and its change since the previous
 * weigh-in, in the display unit.
 */
import { weighInChange } from '../weighInChange';

const h = (date: string, weight: number, unit = 'lb') => ({ date, weight, unit });

describe('weighInChange', () => {
  it('compares the saved entry with the newest weigh-in before it', () => {
    const history = [h('2026-12-10', 184), h('2026-12-17', 183.2), h('2026-12-19', 182.4)];
    expect(weighInChange(history, '2026-12-19', 'lb')).toEqual({
      weight: 182.4,
      previous: { date: '2026-12-17', weight: 183.2 },
      delta: -0.8,
    });
  });

  it('ignores weigh-ins dated after a back-dated entry', () => {
    const history = [h('2026-12-10', 184), h('2026-12-12', 183.5), h('2026-12-19', 182.4)];
    expect(weighInChange(history, '2026-12-12', 'lb')?.previous).toEqual({
      date: '2026-12-10',
      weight: 184,
    });
  });

  it('has no change for a first-ever weigh-in', () => {
    expect(weighInChange([h('2026-12-19', 182.4)], '2026-12-19', 'lb')).toEqual({
      weight: 182.4,
      previous: null,
      delta: null,
    });
  });

  it('converts entries stored in another unit to the display unit', () => {
    const history = [h('2026-12-17', 83, 'kg'), h('2026-12-19', 182.4, 'lb')];
    const result = weighInChange(history, '2026-12-19', 'lb');
    expect(result?.previous?.weight).toBeCloseTo(183.0, 1);
    expect(result?.delta).toBeCloseTo(-0.6, 1);
  });

  it('returns null when the saved date is not in the history', () => {
    expect(weighInChange([h('2026-12-17', 183)], '2026-12-19', 'lb')).toBeNull();
  });
});
