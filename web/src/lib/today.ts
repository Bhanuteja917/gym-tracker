/**
 * Which plan day a date is: the plan's day for that weekday (or the next day
 * in a rolling plan), unless the day was swapped. "borrow" does another day
 * today; "trade" swaps today with another day of the same week, so that day
 * gets today's workout; "rest" skips today.
 */
import { dayKey, type DayKey, parseDayKey } from './dot-grid';
import { WEEKDAYS, weekdayOf, type Weekday } from './plan';
import type { PlanDocDay, PlanMode } from './plan-doc';

export type TodayPlan = { mode: PlanMode; days: readonly PlanDocDay[] };
export type Override = { day: DayKey; kind: 'borrow' | 'trade' | 'rest'; planDayId: string | null };

export type Today =
  | { kind: 'train'; day: PlanDocDay; source: 'plan' | 'borrowed' | 'traded' }
  | { kind: 'rest'; source: 'plan' | 'override' }
  | { kind: 'noPlan' };

const training = (days: readonly PlanDocDay[]) => days.filter((d) => d.items.length > 0);

/** Monday–Sunday dates of the week a date is in. */
export function weekOf(date: Date): DayKey[] {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() + 6) % 7));
  return WEEKDAYS.map((_, i) => dayKey(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i)));
}

/** The plan's own day for a date, before any swap. */
function planned(plan: TodayPlan, date: Date, lastPlanDayId: string | null): PlanDocDay | undefined {
  const days = training(plan.days);
  if (plan.mode === 'rolling') {
    const last = days.findIndex((d) => d.id === lastPlanDayId);
    return days[(last + 1) % days.length];
  }
  return days.find((d) => d.weekday === weekdayOf(date));
}

/**
 * What a date is for. `lastPlanDayId` is the plan day of the last finished
 * workout (rolling plans continue from it); `overrides` are this week's swaps.
 */
export function resolveDay(
  plan: TodayPlan | null,
  date: Date,
  overrides: readonly Override[] = [],
  lastPlanDayId: string | null = null,
): Today {
  if (!plan || training(plan.days).length === 0) return { kind: 'noPlan' };
  const key = dayKey(date);
  const byId = (id: string | null) => plan.days.find((d) => d.id === id && d.items.length > 0);

  const own = overrides.find((o) => o.day === key);
  if (own?.kind === 'rest') return { kind: 'rest', source: 'override' };
  const swapped = own ? byId(own.planDayId) : undefined;
  if (swapped) return { kind: 'train', day: swapped, source: own!.kind === 'trade' ? 'traded' : 'borrowed' };

  // Another day this week traded with this one: this date gets that day's workout.
  if (plan.mode === 'weekdays') {
    const week = new Set(weekOf(date));
    for (const o of overrides) {
      if (o.kind !== 'trade' || o.day === key || !week.has(o.day)) continue;
      const target = byId(o.planDayId);
      const otherDate = parseDayKey(o.day);
      if (target?.weekday === weekdayOf(date) && otherDate) {
        const theirs = planned(plan, otherDate, null);
        return theirs ? { kind: 'train', day: theirs, source: 'traded' } : { kind: 'rest', source: 'override' };
      }
    }
  }

  const day = planned(plan, date, lastPlanDayId);
  return day ? { kind: 'train', day, source: 'plan' } : { kind: 'rest', source: 'plan' };
}

/**
 * Days that could be done instead of today's, in the order they come next:
 * the rest of the week first, then the days before today.
 */
export function swapCandidates(plan: TodayPlan, today: Weekday, exceptId?: string): PlanDocDay[] {
  const days = training(plan.days).filter((d) => d.id !== exceptId);
  if (plan.mode === 'rolling') return days;
  const offset = (d: PlanDocDay) => (WEEKDAYS.indexOf(d.weekday ?? 'mon') - WEEKDAYS.indexOf(today) + 7) % 7;
  return days.sort((a, b) => offset(a) - offset(b));
}
