import { rirFromFeedback } from '../effectiveVolume';
import { isRirLogged } from '../setRecommender';

describe('a set logged with the effort chip left on its preset', () => {
  const preset = { repsInTank: 2, rirSource: 'target' as const };

  it('counts as rated for volume (the logger asks you to tap another chip if it felt different)', () => {
    expect(rirFromFeedback(preset)).toBe(2);
    expect(rirFromFeedback(JSON.stringify(preset))).toBe(2);
  });

  it('is excluded only where effort is compared against the plan', () => {
    expect(rirFromFeedback(preset, { untouchedPreset: 'unrated' })).toBeNull();
    expect(rirFromFeedback({ repsInTank: 1 }, { untouchedPreset: 'unrated' })).toBe(1);
  });

  it('anchors the next set like any rated set', () => {
    expect(isRirLogged({ rpe: 8, feedback: preset })).toBe(true);
  });

  it('a set with no effort report stays unrated', () => {
    expect(rirFromFeedback(null)).toBeNull();
    expect(rirFromFeedback({})).toBeNull();
  });
});
