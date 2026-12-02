import { describe, expect, it } from 'vitest';

import { EMPTY_PLAN, type WeeklyPlan } from './plan';
import { daysToWeekly, formatItemTarget, matchPlanDay, parseTarget, planDaysSchema, weeklyToDays } from './plan-doc';

const ids = () => {
  let n = 0;
  return () => `id-${++n}`;
};

describe('plan documents', () => {
  it('reads the old free-text targets', () => {
    expect(parseTarget('8–12')).toEqual({ repMin: 8, repMax: 12, durationSec: null, note: null });
    expect(parseTarget('10')).toMatchObject({ repMin: 10, repMax: 10 });
    expect(parseTarget('45 s')).toMatchObject({ repMin: null, durationSec: 45 });
    expect(parseTarget('1:30')).toMatchObject({ durationSec: 90 });
    expect(parseTarget('AMRAP')).toMatchObject({ repMin: null, durationSec: null, note: 'AMRAP' });
    expect(parseTarget('  ')).toEqual({ repMin: null, repMax: null, durationSec: null, note: null });
  });

  it('formats targets back the way they were typed', () => {
    for (const text of ['8–12', '10', '45 s', 'AMRAP', '']) expect(formatItemTarget(parseTarget(text))).toBe(text);
  });

  it('turns a weekly plan into days and back', () => {
    const week: WeeklyPlan = {
      ...EMPTY_PLAN,
      mon: { title: 'Upper', items: [{ exerciseId: 'bench', sets: 3, reps: '8–12' }] },
      wed: { title: 'Mobility', items: [] },
      fri: { title: '', items: [{ exerciseId: 'plank', sets: 2, reps: '45 s' }] },
    };
    const days = weeklyToDays(week, [], ids());
    expect(days.map((d) => d.weekday)).toEqual(['mon', 'wed', 'fri']);
    expect(days[0]!.items[0]).toMatchObject({ exerciseId: 'bench', repMin: 8, repMax: 12, restSec: null });
    expect(planDaysSchema.safeParse(days).success).toBe(true);
    expect(daysToWeekly(days)).toEqual(week);
  });

  it('keeps ids, rest and goals across an edit', () => {
    const before = weeklyToDays(
      {
        ...EMPTY_PLAN,
        mon: {
          title: 'Upper',
          items: [
            { exerciseId: 'bench', sets: 3, reps: '8–12' },
            { exerciseId: 'row', sets: 3, reps: '8–12' },
          ],
        },
      },
      [],
      ids(),
    );
    before[0]!.items[0] = { ...before[0]!.items[0]!, restSec: 150, goalId: 'g1' };
    const after = weeklyToDays(
      {
        ...EMPTY_PLAN,
        mon: {
          title: 'Upper A',
          items: [
            { exerciseId: 'row', sets: 4, reps: '10' },
            { exerciseId: 'bench', sets: 3, reps: '6–10' },
            { exerciseId: 'curl', sets: 2, reps: '12' },
          ],
        },
      },
      before,
      () => 'new',
    );
    expect(after[0]!.id).toBe(before[0]!.id);
    expect(after[0]!.items.map((i) => i.id)).toEqual([before[0]!.items[1]!.id, before[0]!.items[0]!.id, 'new']);
    expect(after[0]!.items[1]).toMatchObject({ repMin: 6, repMax: 10, restSec: 150, goalId: 'g1' });
  });

  it('rejects broken documents', () => {
    const day = { id: 'd1', weekday: 'mon' as const, title: '', items: [] };
    expect(planDaysSchema.safeParse([day, { ...day, id: 'd2' }]).success).toBe(false);
    expect(planDaysSchema.safeParse([day, day]).success).toBe(false);
    const item = { id: 'i', exerciseId: 'e', sets: 3, repMin: 12, repMax: 8, durationSec: null, note: null, restSec: null, goalId: null };
    expect(planDaysSchema.safeParse([{ ...day, items: [item] }]).success).toBe(false);
  });
});

describe('matchPlanDay', () => {
  const upper = { title: 'Upper', items: [{ exerciseId: 'bench' }, { exerciseId: 'row' }, { exerciseId: 'ohp' }] };
  const lower = { title: 'Lower', items: [{ exerciseId: 'squat' }, { exerciseId: 'rdl' }] };
  const days = [upper, lower];

  it('finds the day whose exercises were done, whatever the weekday', () => {
    expect(matchPlanDay(days, ['bench', 'row', 'ohp', 'curl'], lower)).toBe(upper);
  });

  it('prefers the weekday’s own day on a tie, and needs half the exercises to match', () => {
    expect(matchPlanDay(days, ['bench', 'squat'], lower)).toBe(lower);
    expect(matchPlanDay(days, ['bench', 'curl', 'dip'], lower)).toBeUndefined();
    expect(matchPlanDay(days, [], lower)).toBeUndefined();
  });
});
