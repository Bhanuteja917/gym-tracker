import { describe, expect, it } from 'vitest';

import { feelOf, nextTime, parseRepRange } from './progression';

const set = (weight: number | null, reps: number | null, rpe: number | null = null) => ({
  weight,
  unit: 'kg' as const,
  reps,
  rpe,
});
const target = { sets: 3, reps: '8–12' };

describe('progression', () => {
  it('reads rep ranges', () => {
    expect(parseRepRange('8–12')).toEqual({ min: 8, max: 12 });
    expect(parseRepRange('12-8')).toEqual({ min: 8, max: 12 });
    expect(parseRepRange(' 10 ')).toEqual({ min: 10, max: 10 });
    expect(parseRepRange('30 s')).toBeNull();
    expect(parseRepRange('')).toBeNull();
  });

  it('maps RPE to how a set felt', () => {
    expect(feelOf(null)).toBeNull();
    expect(feelOf(6)).toBe('easy');
    expect(feelOf(8)).toBe('solid');
    expect(feelOf(9.5)).toBe('grind');
  });

  it('adds weight once every planned set hits the top of the range', () => {
    expect(nextTime([set(40, 12), set(40, 12), set(40, 12)], target)).toEqual({
      kind: 'up',
      weight: 42.5,
      unit: 'kg',
      from: 40,
      reps: 8,
    });
    expect(nextTime([{ weight: 100, unit: 'lb' as const, reps: 10 }], { sets: 1, reps: '10' })).toMatchObject({
      kind: 'up',
      weight: 105,
    });
  });

  it('steps up from the lightest working set', () => {
    expect(nextTime([set(45, 12), set(45, 12), set(40, 12)], target)).toMatchObject({ weight: 42.5, from: 40 });
  });

  it('holds while working up the range', () => {
    expect(nextTime([set(40, 12), set(40, 11), set(40, 10)], target)).toEqual({ kind: 'hold', reason: null });
  });

  it('says why it holds', () => {
    expect(nextTime([set(40, 12), set(40, 12)], target)).toEqual({ kind: 'hold', reason: 'sets' });
    expect(nextTime([set(40, 12), set(40, 9), set(40, 6)], target)).toEqual({ kind: 'hold', reason: 'reps' });
    expect(nextTime([set(40, 12, 10), set(40, 12, 10), set(40, 12)], target)).toEqual({ kind: 'hold', reason: 'grind' });
  });

  it('asks for one more rep on bodyweight work', () => {
    expect(nextTime([set(null, 12), set(null, 12), set(null, 12)], target)).toEqual({ kind: 'rep', reps: 13 });
  });

  it('has nothing to say without a rep range or sets', () => {
    expect(nextTime([], target)).toBeNull();
    expect(nextTime([set(40, 10)], undefined)).toBeNull();
    expect(nextTime([set(40, 10)], { sets: 3, reps: '30 s' })).toBeNull();
  });
});
