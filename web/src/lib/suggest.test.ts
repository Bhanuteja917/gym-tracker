import { describe, expect, it } from 'vitest';

import { suggestNextSet, suggestWithProgression } from './suggest';

const s = (weight: number | null, reps: number) => ({ weight, unit: 'kg' as const, reps, durationSec: null });

describe('suggestNextSet', () => {
  it('repeats the previous set in this workout', () => {
    expect(suggestNextSet([s(60, 8), s(65, 6)], [s(100, 1)], 'lb')).toEqual(s(65, 6));
  });

  it('falls back to the same set from last time, then its last set', () => {
    const last = [s(60, 8), s(62.5, 6)];
    expect(suggestNextSet([], last, 'lb')).toEqual(s(60, 8));
    expect(suggestNextSet([], [s(60, 8)], 'lb')).toEqual(s(60, 8));
  });

  it('is blank in the default unit with no history', () => {
    expect(suggestNextSet([], undefined, 'lb')).toEqual({ weight: null, unit: 'lb', reps: null, durationSec: null });
  });
});

describe('suggestWithProgression', () => {
  const last = [
    { weight: 40, unit: 'kg' as const, reps: 10 },
    { weight: 40, unit: 'kg' as const, reps: 10 },
  ];
  it('steps up the first set when last time hit the top of the range', () => {
    expect(suggestWithProgression([], last, { sets: 2, reps: '6–10' }, 'kg')).toMatchObject({
      weight: 42.5,
      reps: 6,
      progressedFrom: 40,
    });
  });
  it('repeats the previous set after the first', () => {
    expect(suggestWithProgression([last[0]!], last, { sets: 2, reps: '6–10' }, 'kg')).toMatchObject({
      weight: 40,
      progressedFrom: null,
    });
  });
  it('keeps last time when the range was not hit', () => {
    expect(suggestWithProgression([], last, { sets: 2, reps: '8–12' }, 'kg')).toMatchObject({
      weight: 40,
      reps: 10,
      progressedFrom: null,
    });
  });
});
