import { describe, expect, it } from 'vitest';

import {
  currentValue,
  expectedValue,
  goalSeries,
  type GoalLike,
  latest,
  paceStatus,
  presetRate,
  targetDate,
  weeklyBodyweight,
  weeklySessions,
  weeklySetsFor,
  weeklyTopWeight,
  weekStart,
} from './pace';

const start = new Date(2026, 9, 26); // a Monday
const weeksLater = (n: number) => new Date(start.getTime() + n * 7 * 86_400_000);

const bodyweight: GoalLike = {
  kind: 'bodyweight',
  startValue: 57.8,
  targetValue: 70,
  unit: 'kg',
  startDate: start,
  ratePerWeek: 0.5,
};

describe('pace', () => {
  it('has presets per kind, converted for pounds', () => {
    expect(presetRate('lift', 'steady', 'kg')).toBe(1.25);
    expect(presetRate('lift', 'steady', 'lb')).toBe(2.76);
    expect(presetRate('volume', 'push', 'sets')).toBe(2);
  });

  it('draws the pace line and stops at the target', () => {
    expect(expectedValue(bodyweight, start)).toBe(57.8);
    expect(expectedValue(bodyweight, weeksLater(4))).toBeCloseTo(59.8);
    expect(expectedValue(bodyweight, weeksLater(100))).toBe(70);
    expect(expectedValue(bodyweight, new Date(start.getTime() - 86_400_000))).toBe(57.8);
    expect(targetDate(bodyweight).getTime()).toBe(weeksLater(24.4).getTime());
  });

  it('says ahead, on pace or behind within half a week', () => {
    const at = weeksLater(4); // expected 59.8
    expect(paceStatus(bodyweight, 59.8, at).status).toBe('on');
    expect(paceStatus(bodyweight, 60.0, at).status).toBe('on');
    expect(paceStatus(bodyweight, 60.4, at)).toMatchObject({ status: 'ahead' });
    expect(paceStatus(bodyweight, 59.2, at).weeks).toBeCloseTo(-1.2);
    expect(paceStatus(bodyweight, 59.2, at).status).toBe('behind');
    expect(paceStatus(bodyweight, 70.1, at).status).toBe('reached');
  });

  it('works for goals that go down', () => {
    const cut: GoalLike = { ...bodyweight, startValue: 80, targetValue: 75, ratePerWeek: 0.5 };
    expect(expectedValue(cut, weeksLater(2))).toBe(79);
    expect(paceStatus(cut, 78, weeksLater(2)).status).toBe('ahead');
    expect(paceStatus(cut, 79.8, weeksLater(2)).status).toBe('behind');
  });

  it('starts weeks on Monday', () => {
    expect(weekStart(new Date(2026, 10, 1, 18)).getTime()).toBe(new Date(2026, 9, 26).getTime()); // Sunday
    expect(weekStart(new Date(2026, 10, 2, 7)).getTime()).toBe(new Date(2026, 10, 2).getTime()); // Monday
  });

  it('averages weigh-ins per week, in one unit', () => {
    const weekly = weeklyBodyweight(
      [
        { measuredAt: weeksLater(0), weight: 58, unit: 'kg' },
        { measuredAt: weeksLater(0.5), weight: 59, unit: 'kg' },
        { measuredAt: weeksLater(1), weight: 132.3, unit: 'lb' },
      ],
      'kg',
    );
    expect([...weekly.values()][0]).toBe(58.5);
    expect(latest(weekly)).toBeCloseTo(60, 1);
  });

  it('takes each week’s top working weight', () => {
    const weekly = weeklyTopWeight(
      [
        { completedAt: weeksLater(0), weight: 40, unit: 'kg', reps: 10 },
        { completedAt: weeksLater(0), weight: 50, unit: 'kg', reps: null },
        { completedAt: weeksLater(1), weight: 42.5, unit: 'kg', reps: 8 },
      ],
      'kg',
    );
    expect([...weekly.values()]).toEqual([40, 42.5]);
  });

  it('counts sets per muscle and sessions per week', () => {
    const sets = weeklySetsFor(
      [
        { completedAt: weeksLater(0), muscleGroup: 'Chest' },
        { completedAt: weeksLater(0), muscleGroup: 'chest ' },
        { completedAt: weeksLater(0), muscleGroup: 'Back' },
      ],
      'Chest',
    );
    expect(latest(sets)).toBe(2);
    const sessions = weeklySessions([
      { startedAt: weeksLater(0), setCount: 12 },
      { startedAt: weeksLater(0.2), setCount: 0 },
      { startedAt: weeksLater(0.4), setCount: 9 },
    ]);
    expect(latest(sessions)).toBe(2);
  });
});

describe('a goal’s current value', () => {
  const now = weeksLater(3);
  const data = {
    sets: [
      { completedAt: weeksLater(1), exerciseId: 'bench', muscleGroup: 'Chest', weight: 40, unit: 'kg' as const, reps: 10 },
      { completedAt: weeksLater(2.9), exerciseId: 'bench', muscleGroup: 'Chest', weight: 42.5, unit: 'kg' as const, reps: 8 },
      { completedAt: weeksLater(2.95), exerciseId: 'fly', muscleGroup: 'chest', weight: 10, unit: 'kg' as const, reps: 12 },
    ],
    workouts: [
      { startedAt: weeksLater(2.5), setCount: 0 },
      { startedAt: weeksLater(2.9), setCount: 2 },
      { startedAt: weeksLater(1), setCount: 1 },
    ],
    bodyweights: [{ measuredAt: weeksLater(2), weight: 59, unit: 'kg' as const }],
  };
  const goal = (kind: GoalLike['kind'], extra: object = {}) => ({
    ...bodyweight,
    kind,
    exerciseId: null,
    muscleGroup: null,
    ...extra,
  });

  it('reads each kind from the logs', () => {
    expect(currentValue(goal('lift', { exerciseId: 'bench' }), data, now)).toBe(42.5);
    expect(currentValue(goal('lift', { exerciseId: 'squat' }), data, now)).toBeNull();
    expect(currentValue(goal('bodyweight'), data, now)).toBe(59);
    expect(currentValue(goal('volume', { muscleGroup: 'Chest' }), data, now)).toBe(2);
    expect(currentValue(goal('habit', { unit: 'sessions' }), data, now)).toBe(1);
  });

  it('charts weekly values since the goal started', () => {
    const series = goalSeries(goal('lift', { exerciseId: 'bench' }), data);
    expect(series.map((p) => p.value)).toEqual([40, 42.5]);
  });
});
