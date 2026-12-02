/**
 * A plan as stored in the `plan` table: its days, each with exercises and a
 * target of sets and a rep range. Replaces the per-weekday JSON that lived on
 * the user (`WeeklyPlan`, plan.ts), which the screens still use as a view:
 * `daysToWeekly` and `weeklyToDays` convert between the two, keeping day and
 * item ids stable so workouts can point at the day they followed.
 */
import { z } from 'zod';

import { EMPTY_PLAN, MAX_PLAN_ITEMS, type PlanDay, type PlanItem, WEEKDAYS, type Weekday, type WeeklyPlan } from './plan';
import { parseRepRange } from './progression';

export const PLAN_MODES = ['weekdays', 'rolling'] as const;
export type PlanMode = (typeof PLAN_MODES)[number];

/** A week holds at most one day per weekday; a rolling plan can be longer. */
export const MAX_PLAN_DAYS = 14;

const id = z.string().min(1).max(64);
const count = (max: number) => z.number().int().min(1).max(max);

export const planDocItemSchema = z
  .object({
    id,
    exerciseId: id,
    sets: count(20),
    /** Rep range; null for a timed target or none. */
    repMin: count(100).nullable(),
    repMax: count(100).nullable(),
    /** A timed target, e.g. a 45 s plank. */
    durationSec: count(3600).nullable(),
    /** A target the fields above can't express, kept as typed (from the old free-text field). */
    note: z.string().trim().max(20).nullable(),
    restSec: z.number().int().min(0).max(1800).nullable(),
    /** The pace goal this exercise counts toward, if any. */
    goalId: id.nullable(),
  })
  .refine((i) => (i.repMin === null) === (i.repMax === null) && (i.repMin === null || i.repMin <= i.repMax!), {
    message: 'Rep range must go from low to high',
    path: ['repMax'],
  });

export const planDocDaySchema = z.object({
  id,
  /** The weekday in a "weekdays" plan; null in a "rolling" one. */
  weekday: z.enum(WEEKDAYS).nullable(),
  title: z.string().trim().max(40),
  items: z.array(planDocItemSchema).max(MAX_PLAN_ITEMS),
});

export const planDaysSchema = z
  .array(planDocDaySchema)
  .max(MAX_PLAN_DAYS)
  .refine((days) => new Set(days.map((d) => d.id)).size === days.length, 'Day ids must be unique')
  .refine((days) => {
    const weekdays = days.map((d) => d.weekday).filter((w) => w !== null);
    return new Set(weekdays).size === weekdays.length;
  }, 'Two days share a weekday');

export type PlanDocItem = z.infer<typeof planDocItemSchema>;
export type PlanDocDay = z.infer<typeof planDocDaySchema>;

type Target = Pick<PlanDocItem, 'repMin' | 'repMax' | 'durationSec' | 'note'>;

/** The old free-text target ("8–12", "10", "45 s", "1:00", "AMRAP") as structured fields. */
export function parseTarget(text: string): Target {
  const value = text.trim();
  const none = { repMin: null, repMax: null, durationSec: null, note: null };
  if (!value) return none;
  const range = parseRepRange(value);
  if (range && range.max <= 100) return { ...none, repMin: range.min, repMax: range.max };
  const seconds = /^(\d{1,4})\s*(?:s|sec|secs|seconds)$/i.exec(value);
  if (seconds && Number(seconds[1]) > 0 && Number(seconds[1]) <= 3600) return { ...none, durationSec: Number(seconds[1]) };
  const clock = /^(\d{1,2}):([0-5]\d)$/.exec(value);
  if (clock) {
    const total = Number(clock[1]) * 60 + Number(clock[2]);
    if (total > 0 && total <= 3600) return { ...none, durationSec: total };
  }
  return { ...none, note: value.slice(0, 20) };
}

/** Back to the short text the screens show: "8–12", "10", "45 s", or the note. */
export function formatItemTarget(item: Target): string {
  if (item.repMin !== null && item.repMax !== null) {
    return item.repMin === item.repMax ? String(item.repMin) : `${item.repMin}–${item.repMax}`;
  }
  if (item.durationSec !== null) return `${item.durationSec} s`;
  return item.note ?? '';
}

/** The weekday view of a "weekdays" plan. Days without a weekday are left out. */
export function daysToWeekly(days: readonly PlanDocDay[]): WeeklyPlan {
  const week = { ...EMPTY_PLAN };
  for (const day of days) {
    if (!day.weekday) continue;
    week[day.weekday] = {
      title: day.title,
      items: day.items.map((i) => ({ exerciseId: i.exerciseId, sets: i.sets, reps: formatItemTarget(i) })),
    };
  }
  return week;
}

/**
 * The plan days for an edited weekday view. Days keep their id per weekday and
 * items keep their id (plus rest and goal) per exercise, in order, so a small
 * edit doesn't orphan the workouts and goals that point at them. An empty day
 * with no title is a rest day and has no row.
 */
export function weeklyToDays(
  week: WeeklyPlan,
  previous: readonly PlanDocDay[] = [],
  newId: () => string = () => crypto.randomUUID(),
): PlanDocDay[] {
  const days: PlanDocDay[] = [];
  for (const weekday of WEEKDAYS) {
    const day: PlanDay = week[weekday];
    if (day.items.length === 0 && !day.title) continue;
    const before = previous.find((d) => d.weekday === weekday);
    days.push({
      id: before?.id ?? newId(),
      weekday,
      title: day.title,
      items: toItems(day.items, before?.items ?? [], newId),
    });
  }
  return days;
}

function toItems(items: readonly PlanItem[], before: readonly PlanDocItem[], newId: () => string): PlanDocItem[] {
  const unused = [...before];
  return items.map((item) => {
    const index = unused.findIndex((b) => b.exerciseId === item.exerciseId);
    const match = index >= 0 ? unused.splice(index, 1)[0] : undefined;
    return {
      id: match?.id ?? newId(),
      exerciseId: item.exerciseId,
      sets: item.sets,
      ...parseTarget(item.reps),
      restSec: match?.restSec ?? null,
      goalId: match?.goalId ?? null,
    };
  });
}

/** The day a weekday plan has for a weekday, if it's a training day. */
export function dayForWeekday(days: readonly PlanDocDay[], weekday: Weekday): PlanDocDay | undefined {
  return days.find((d) => d.weekday === weekday && d.items.length > 0);
}

/**
 * The plan day a workout most likely followed, judged by its exercises, for
 * workouts that didn't record one (logged before plans were rows, or an empty
 * workout filled by hand). `preferred` (the weekday's own day) wins ties. A day
 * counts only if at least half the workout's exercises are on it.
 */
export function matchPlanDay<D extends { items: readonly { exerciseId: string }[] }>(
  days: readonly D[],
  exerciseIds: readonly string[],
  preferred?: D,
): D | undefined {
  const done = new Set(exerciseIds);
  if (done.size === 0) return undefined;
  const overlap = (d: D) => new Set(d.items.map((i) => i.exerciseId).filter((id) => done.has(id))).size;
  let best: D | undefined;
  let bestScore = 0;
  for (const d of preferred ? [preferred, ...days.filter((x) => x !== preferred)] : days) {
    const score = overlap(d);
    if (score > bestScore) [best, bestScore] = [d, score];
  }
  return best && bestScore * 2 >= done.size ? best : undefined;
}
