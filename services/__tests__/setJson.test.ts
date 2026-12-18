import { parseSetJson, bodyweightBreakdown } from '@/services/setJson';
import { setRirOrFallback } from '@/src/lib/training/adaptiveVolumeWindows';
import { rirFromFeedback } from '@/services/effectiveVolume';

// Production stores set_logs.feedback / bodyweight_data via JSON.stringify,
// so the client receives a string; edits and imports write objects.
describe('parseSetJson', () => {
  it('reads a JSON-string column the way the logger stores it', () => {
    expect(parseSetJson<{ form: string }>(JSON.stringify({ form: 'ugly' }))).toEqual({ form: 'ugly' });
  });
  it('passes objects through unchanged', () => {
    const fb = { repsInTank: 2 };
    expect(parseSetJson(fb)).toBe(fb);
  });
  it('returns null for empty, malformed or non-object values', () => {
    expect(parseSetJson(null)).toBeNull();
    expect(parseSetJson(undefined)).toBeNull();
    expect(parseSetJson('not json')).toBeNull();
    expect(parseSetJson('3')).toBeNull();
    expect(parseSetJson('[1]')).toBeNull();
  });
});

describe('bodyweightBreakdown', () => {
  const bw = { userBodyweightKg: 90, modification: 'weighted', addedWeightKg: 11.3, effectiveLoadKg: 101.3 };
  it('gives the same breakdown for string and object rows', () => {
    const expected = { modification: 'weighted', addedWeightKg: 11.3, assistanceWeightKg: undefined };
    expect(bodyweightBreakdown(JSON.stringify(bw))).toEqual(expected);
    expect(bodyweightBreakdown(bw)).toEqual(expected);
  });
  it('keeps the effective-load display for rows flagged for review', () => {
    expect(bodyweightBreakdown(JSON.stringify({ ...bw, _needsReview: true }))).toBeUndefined();
    expect(bodyweightBreakdown(null)).toBeUndefined();
  });
});

describe('string feedback reaches the RIR readers', () => {
  it('setRirOrFallback reads the logged chip, not the RPE fallback', () => {
    // rpe 9 would map to RIR 1; the logged chip says 3.
    expect(setRirOrFallback({ rpe: 9, feedback: JSON.stringify({ repsInTank: 3 }) }, 2)).toBe(3);
  });
  it('rirFromFeedback still honours the untouched-preset option on strings', () => {
    const preset = JSON.stringify({ repsInTank: 2, rirSource: 'target' });
    expect(rirFromFeedback(preset)).toBe(2);
    expect(rirFromFeedback(preset, { untouchedPreset: 'unrated' })).toBeNull();
  });
});
