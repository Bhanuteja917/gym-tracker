/**
 * Pace goals: where the user should be on any date (a straight line from the
 * start value at the rate they picked), where they are (weekly numbers from
 * their logs), and whether that's ahead, on pace or behind.
 */
import { convertWeight, type WeightUnit } from './units';

export const GOAL_KINDS = ['lift', 'bodyweight', 'volume', 'habit'] as const;
export type GoalKind = (typeof GOAL_KINDS)[number];

export const PACES = ['gentle', 'steady', 'push'] as const;
export type Pace = (typeof PACES)[number];

export const GOAL_UNITS = ['kg', 'lb', 'sets', 'sessions'] as const;
export type GoalUnit = (typeof GOAL_UNITS)[number];

export const GOAL_STATUSES = ['active', 'reached', 'paused'] as const;
export type GoalStatus = (typeof GOAL_STATUSES)[number];

export type GoalLike = {
  kind: GoalKind;
  startValue: number;
  targetValue: number;
  unit: GoalUnit;
  startDate: Date;
  /** Always positive; the direction comes from start → target. */
  ratePerWeek: number;
};

const WEEK_MS = 7 * 86_400_000;

/** What each preset means per week, in the goal's unit. Lifts and body weight are in kg; lb is converted. */
const PRESETS: Record<GoalKind, Record<Pace, number>> = {
  lift: { gentle: 0.625, steady: 1.25, push: 2.5 },
  bodyweight: { gentle: 0.25, steady: 0.45, push: 0.6 },
  volume: { gentle: 0.5, steady: 1, push: 2 },
  habit: { gentle: 0.25, steady: 0.5, push: 2 },
};

/** The rate a preset stands for, in `unit` per week. Stored on the goal when it's set. */
export function presetRate(kind: GoalKind, pace: Pace, unit: GoalUnit): number {
  const rate = PRESETS[kind][pace];
  return unit === 'lb' ? Math.round(convertWeight(rate, 'kg', 'lb') * 100) / 100 : rate;
}

const direction = (g: GoalLike) => Math.sign(g.targetValue - g.startValue) || 1;

/** Where the pace line is on `at`: the start value plus the rate per week, stopping at the target. */
export function expectedValue(goal: GoalLike, at: Date): number {
  const weeks = Math.max(0, (at.getTime() - goal.startDate.getTime()) / WEEK_MS);
  const distance = Math.abs(goal.targetValue - goal.startValue);
  return goal.startValue + direction(goal) * Math.min(distance, goal.ratePerWeek * weeks);
}

/** When the pace line reaches the target. */
export function targetDate(goal: GoalLike): Date {
  const weeks = goal.ratePerWeek > 0 ? Math.abs(goal.targetValue - goal.startValue) / goal.ratePerWeek : Infinity;
  return new Date(goal.startDate.getTime() + weeks * WEEK_MS);
}

export type PaceStatus = {
  status: 'ahead' | 'on' | 'behind' | 'reached';
  expected: number;
  /** How far ahead (positive) or behind (negative), in weeks of the pace. */
  weeks: number;
};

/** Within half a week of the line counts as on pace. */
const TOLERANCE_WEEKS = 0.5;

export function paceStatus(goal: GoalLike, actual: number, at: Date): PaceStatus {
  const expected = expectedValue(goal, at);
  const dir = direction(goal);
  if ((actual - goal.targetValue) * dir >= 0) return { status: 'reached', expected, weeks: 0 };
  const weeks = goal.ratePerWeek > 0 ? ((actual - expected) * dir) / goal.ratePerWeek : 0;
  const status = weeks > TOLERANCE_WEEKS ? 'ahead' : weeks < -TOLERANCE_WEEKS ? 'behind' : 'on';
  return { status, expected, weeks };
}

// ---- Weekly numbers from the logs ----

/** Monday 00:00 of the date's week, in the device's time zone. */
export function weekStart(date: Date): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}

/** Week start (ms) → value, oldest week first. */
export type Weekly = Map<number, number>;

function byWeek<T>(rows: readonly T[], dateOf: (r: T) => Date, reduce: (rows: T[]) => number | null): Weekly {
  const groups = new Map<number, T[]>();
  for (const r of rows) {
    const key = weekStart(dateOf(r)).getTime();
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const out: Weekly = new Map();
  for (const key of [...groups.keys()].sort((a, b) => a - b)) {
    const value = reduce(groups.get(key)!);
    if (value !== null) out.set(key, value);
  }
  return out;
}

/** Each week's average weigh-in, in `unit`, so one salty dinner doesn't count. */
export function weeklyBodyweight(
  logs: readonly { measuredAt: Date; weight: number; unit: WeightUnit }[],
  unit: WeightUnit,
): Weekly {
  return byWeek(
    logs,
    (l) => l.measuredAt,
    (week) => week.reduce((sum, l) => sum + convertWeight(l.weight, l.unit, unit), 0) / week.length,
  );
}

/** Each week's heaviest working set (a set with reps) of one exercise, in `unit`. */
export function weeklyTopWeight(
  sets: readonly { completedAt: Date; weight: number | null; unit: WeightUnit; reps: number | null }[],
  unit: WeightUnit,
): Weekly {
  return byWeek(
    sets.filter((s) => s.weight !== null && s.weight > 0 && s.reps !== null),
    (s) => s.completedAt,
    (week) => Math.max(...week.map((s) => convertWeight(s.weight!, s.unit, unit))),
  );
}

/** Each week's number of logged sets for a muscle group (matched ignoring case). */
export function weeklySetsFor(
  sets: readonly { completedAt: Date; muscleGroup: string | null }[],
  muscleGroup: string,
): Weekly {
  const group = muscleGroup.trim().toLowerCase();
  return byWeek(
    sets.filter((s) => s.muscleGroup?.trim().toLowerCase() === group),
    (s) => s.completedAt,
    (week) => week.length,
  );
}

/** Each week's number of finished workouts that logged at least one set. */
export function weeklySessions(workouts: readonly { startedAt: Date; setCount: number }[]): Weekly {
  return byWeek(
    workouts.filter((w) => w.setCount > 0),
    (w) => w.startedAt,
    (week) => week.length,
  );
}

/** The most recent week's value, if any. */
export function latest(weekly: Weekly): number | undefined {
  return [...weekly.values()].at(-1);
}

// ---- A goal's numbers from the logs ----

export type PaceData = {
  /** Every logged set, with its exercise and that exercise's muscle group. */
  sets: readonly {
    completedAt: Date;
    exerciseId: string;
    muscleGroup: string | null;
    weight: number | null;
    unit: WeightUnit;
    reps: number | null;
  }[];
  /** Finished workouts and how many sets each logged. */
  workouts: readonly { startedAt: Date; setCount: number }[];
  bodyweights: readonly { measuredAt: Date; weight: number; unit: WeightUnit }[];
};

type GoalRef = GoalLike & { exerciseId: string | null; muscleGroup: string | null };

const weightUnit = (unit: GoalUnit): WeightUnit => (unit === 'lb' ? 'lb' : 'kg');

/** Logs in the 7 days up to `now`: a week that doesn't reset to zero on Monday. */
function lastSevenDays<T>(rows: readonly T[], dateOf: (r: T) => Date, now: Date): T[] {
  const from = now.getTime() - WEEK_MS;
  return rows.filter((r) => dateOf(r).getTime() > from && dateOf(r).getTime() <= now.getTime());
}

/**
 * Where the user is now, in the goal's unit: the latest week's top working
 * weight or average weigh-in, or the sets / sessions of the last 7 days.
 * Null when nothing has been logged for it yet.
 */
export function currentValue(goal: GoalRef, data: PaceData, now = new Date()): number | null {
  switch (goal.kind) {
    case 'lift':
      return latest(weeklyTopWeight(data.sets.filter((s) => s.exerciseId === goal.exerciseId), weightUnit(goal.unit))) ?? null;
    case 'bodyweight':
      return latest(weeklyBodyweight(data.bodyweights, weightUnit(goal.unit))) ?? null;
    case 'volume': {
      const group = goal.muscleGroup?.trim().toLowerCase();
      return lastSevenDays(data.sets, (s) => s.completedAt, now).filter((s) => s.muscleGroup?.trim().toLowerCase() === group)
        .length;
    }
    case 'habit':
      return lastSevenDays(data.workouts, (w) => w.startedAt, now).filter((w) => w.setCount > 0).length;
  }
}

/** Weekly values since the goal started, for a chart. */
export function goalSeries(goal: GoalRef, data: PaceData, now = new Date()): { date: Date; value: number }[] {
  const since = weekStart(goal.startDate).getTime();
  let weekly: Weekly;
  switch (goal.kind) {
    case 'lift':
      weekly = weeklyTopWeight(data.sets.filter((s) => s.exerciseId === goal.exerciseId), weightUnit(goal.unit));
      break;
    case 'bodyweight':
      weekly = weeklyBodyweight(data.bodyweights, weightUnit(goal.unit));
      break;
    case 'volume':
      weekly = weeklySetsFor(data.sets, goal.muscleGroup ?? '');
      break;
    case 'habit':
      weekly = weeklySessions(data.workouts);
      break;
  }
  // Counts for the week in progress are partial, so they'd always look like a drop.
  const current = goal.kind === 'volume' || goal.kind === 'habit' ? weekStart(now).getTime() : Infinity;
  return [...weekly]
    .filter(([week]) => week >= since && week < current)
    .map(([week, value]) => ({ date: new Date(week), value }));
}
