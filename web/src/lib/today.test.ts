import { describe, expect, it } from 'vitest';

import type { PlanDocDay } from './plan-doc';
import { resolveDay, swapCandidates, weekOf } from './today';

const day = (id: string, weekday: PlanDocDay['weekday'], items = 1): PlanDocDay => ({
  id,
  weekday,
  title: id,
  items: Array.from({ length: items }, (_, i) => ({
    id: `${id}-${i}`,
    exerciseId: 'e',
    sets: 3,
    repMin: 8,
    repMax: 12,
    durationSec: null,
    note: null,
    restSec: null,
    goalId: null,
  })),
});

const week = {
  mode: 'weekdays' as const,
  days: [day('upper', 'mon'), day('lower', 'tue'), day('push', 'thu'), day('pull', 'fri'), day('notes', 'sun', 0)],
};
const mon = new Date(2026, 10, 30, 9); // Monday 30 Nov 2026
const wed = new Date(2026, 11, 2, 9);
const thu = new Date(2026, 11, 3, 9);

describe('today', () => {
  it('lists the dates of the week, Monday first', () => {
    expect(weekOf(wed)).toEqual(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
  });

  it('follows the weekday plan', () => {
    expect(resolveDay(week, mon)).toMatchObject({ kind: 'train', source: 'plan', day: { id: 'upper' } });
    expect(resolveDay(week, wed)).toEqual({ kind: 'rest', source: 'plan' });
    // A titled day without exercises is still a rest day.
    expect(resolveDay(week, new Date(2026, 11, 6))).toEqual({ kind: 'rest', source: 'plan' });
    expect(resolveDay(null, mon)).toEqual({ kind: 'noPlan' });
    expect(resolveDay({ mode: 'weekdays', days: [] }, mon)).toEqual({ kind: 'noPlan' });
  });

  it('borrows another day, or rests, for one date', () => {
    const borrow = [{ day: '2026-12-02', kind: 'borrow' as const, planDayId: 'push' }];
    expect(resolveDay(week, wed, borrow)).toMatchObject({ kind: 'train', source: 'borrowed', day: { id: 'push' } });
    // Borrowing leaves Thursday as it was.
    expect(resolveDay(week, thu, borrow)).toMatchObject({ day: { id: 'push' }, source: 'plan' });
    expect(resolveDay(week, mon, [{ day: '2026-11-30', kind: 'rest', planDayId: null }])).toEqual({
      kind: 'rest',
      source: 'override',
    });
  });

  it('trades two days within the week', () => {
    const trade = [{ day: '2026-11-30', kind: 'trade' as const, planDayId: 'push' }];
    expect(resolveDay(week, mon, trade)).toMatchObject({ source: 'traded', day: { id: 'push' } });
    expect(resolveDay(week, thu, trade)).toMatchObject({ source: 'traded', day: { id: 'upper' } });
    // Next week is back to normal.
    expect(resolveDay(week, new Date(2026, 11, 10), trade)).toMatchObject({ source: 'plan', day: { id: 'push' } });
  });

  it('continues a rolling plan from the last day done', () => {
    const rolling = { mode: 'rolling' as const, days: [day('a', null), day('b', null), day('c', null)] };
    expect(resolveDay(rolling, wed)).toMatchObject({ day: { id: 'a' } });
    expect(resolveDay(rolling, wed, [], 'a')).toMatchObject({ day: { id: 'b' } });
    expect(resolveDay(rolling, wed, [], 'c')).toMatchObject({ day: { id: 'a' } });
  });

  it('offers the other days, the rest of the week first', () => {
    expect(swapCandidates(week, 'wed').map((d) => d.id)).toEqual(['push', 'pull', 'upper', 'lower']);
    expect(swapCandidates(week, 'mon', 'upper').map((d) => d.id)).toEqual(['lower', 'push', 'pull']);
  });
});
