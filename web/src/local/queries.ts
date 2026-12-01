/**
 * Read models for the screens, computed from the on-device database. Used
 * with Dexie's useLiveQuery, so screens update as soon as anything changes:
 * a local edit or a sync.
 */
import type {
  GymDB,
  LocalBodyweight,
  LocalDayOverride,
  LocalExercise,
  LocalGoal,
  LocalPlan,
  LocalSet,
  LocalWorkout,
  LocalWorkoutExercise,
} from './db';
import { getMeta, getSettings, pickActivePlan } from './db';
import { dayKey, type DayKey, parseDayKey } from '@/lib/dot-grid';
import type { PaceData } from '@/lib/pace';
import { resolveDay, type Today, weekOf } from '@/lib/today';
import type { WeightUnit } from '@/lib/units';

export type SetRow = LocalSet;

export type WorkoutExerciseRow = {
  id: string;
  position: number;
  notes: string | null;
  exercise: Pick<LocalExercise, 'id' | 'name' | 'muscleGroup' | 'videoUrl'>;
  sets: SetRow[];
};

export type WorkoutDetail = LocalWorkout & { exercises: WorkoutExerciseRow[]; unsynced: boolean };

export type WorkoutSummary = {
  id: string;
  startedAt: Date;
  endedAt: Date | null;
  /** Some of it hasn't reached the server yet. */
  unsynced: boolean;
  exercises: { name: string; sets: SetRow[] }[];
};

export type ExerciseSession = { workoutId: string; startedAt: Date; sets: SetRow[] };

const byPosition = <T extends { position: number; id: string }>(a: T, b: T) =>
  a.position - b.position || a.id.localeCompare(b.id);
const bySetOrder = (a: LocalSet, b: LocalSet) =>
  a.position - b.position || a.completedAt.getTime() - b.completedAt.getTime() || a.id.localeCompare(b.id);

/** An exercise that hasn't arrived yet (sync in progress) still renders. */
const unknownExercise = (id: string) => ({ id, name: 'Exercise', muscleGroup: null, videoUrl: null });

export async function getDefaultUnit(db: GymDB): Promise<WeightUnit> {
  return (await getSettings(db)).defaultUnit;
}

export { getSettings };

/** A gym day: its finished workouts, and whether any has exercises logged (else it was only marked). */
export type GymDay = { workoutIds: string[]; logged: boolean };

/**
 * Local days with at least one finished workout started in `[from, to)`.
 * A workout counts on the day it started.
 */
export async function getGymDays(db: GymDB, from: Date, to: Date): Promise<Map<DayKey, GymDay>> {
  const workouts = (await db.workouts.where('startedAt').between(from, to, true, false).toArray()).filter(
    (w) => w.endedAt !== null,
  );
  const withExercises = new Set(
    workouts.length
      ? (await db.workoutExercises.where('workoutId').anyOf(workouts.map((w) => w.id)).toArray()).map((we) => we.workoutId)
      : [],
  );
  const days = new Map<DayKey, GymDay>();
  for (const w of workouts) {
    const key = dayKey(w.startedAt);
    const day = days.get(key) ?? { workoutIds: [], logged: false };
    day.workoutIds.push(w.id);
    day.logged ||= withExercises.has(w.id);
    days.set(key, day);
  }
  return days;
}

/** "entity:id" for every record with a change waiting to be sent. */
export async function queuedKeys(db: GymDB): Promise<Set<string>> {
  return new Set((await db.outbox.toArray()).map((e) => `${e.entity}:${e.entityId}`));
}

/** Loads workouts' exercises and sets in three bulk reads. */
async function loadContents(db: GymDB, workouts: LocalWorkout[]) {
  const workoutExercises = workouts.length
    ? await db.workoutExercises.where('workoutId').anyOf(workouts.map((w) => w.id)).toArray()
    : [];
  const sets = workoutExercises.length
    ? await db.sets.where('workoutExerciseId').anyOf(workoutExercises.map((we) => we.id)).toArray()
    : [];
  const exerciseIds = [...new Set(workoutExercises.map((we) => we.exerciseId))];
  const exercises = new Map(
    (await db.exercises.bulkGet(exerciseIds)).filter((e): e is LocalExercise => !!e).map((e) => [e.id, e]),
  );
  const setsByExercise = Map.groupBy(sets.sort(bySetOrder), (s) => s.workoutExerciseId);
  const byWorkout = Map.groupBy(workoutExercises.sort(byPosition), (we) => we.workoutId);
  return { exercises, setsByExercise, byWorkout };
}

function isUnsynced(
  workout: LocalWorkout,
  rows: LocalWorkoutExercise[],
  setsByExercise: Map<string, LocalSet[]>,
  queued: Set<string>,
): boolean {
  if (workout.version === 0 || queued.has(`workout:${workout.id}`)) return true;
  return rows.some(
    (we) =>
      queued.has(`workoutExercise:${we.id}`) ||
      (setsByExercise.get(we.id) ?? []).some((s) => queued.has(`set:${s.id}`)),
  );
}

export async function getWorkoutDetail(db: GymDB, id: string): Promise<WorkoutDetail | null> {
  const workout = await db.workouts.get(id);
  if (!workout) return null;
  const { exercises, setsByExercise, byWorkout } = await loadContents(db, [workout]);
  const rows = byWorkout.get(id) ?? [];
  return {
    ...workout,
    unsynced: isUnsynced(workout, rows, setsByExercise, await queuedKeys(db)),
    exercises: rows.map((we) => ({
      id: we.id,
      position: we.position,
      notes: we.notes,
      exercise: exercises.get(we.exerciseId) ?? unknownExercise(we.exerciseId),
      sets: setsByExercise.get(we.id) ?? [],
    })),
  };
}

/** Workouts in progress, newest first (normally at most one). */
export async function getInProgress(db: GymDB): Promise<LocalWorkout[]> {
  return (await db.workouts.orderBy('startedAt').reverse().toArray()).filter((w) => w.endedAt === null);
}

/** Finished workouts, newest first: the first `limit`, and how many there are. */
export async function listFinishedWorkouts(
  db: GymDB,
  limit: number,
): Promise<{ workouts: WorkoutSummary[]; total: number }> {
  const finished = (await db.workouts.orderBy('startedAt').reverse().toArray()).filter((w) => w.endedAt !== null);
  const page = finished.slice(0, limit);
  const [{ exercises, setsByExercise, byWorkout }, queued] = await Promise.all([
    loadContents(db, page),
    queuedKeys(db),
  ]);
  return {
    total: finished.length,
    workouts: page.map((w) => {
      const rows = byWorkout.get(w.id) ?? [];
      return {
        id: w.id,
        startedAt: w.startedAt,
        endedAt: w.endedAt,
        unsynced: isUnsynced(w, rows, setsByExercise, queued),
        exercises: rows.map((we) => ({
          name: (exercises.get(we.exerciseId) ?? unknownExercise(we.exerciseId)).name,
          sets: setsByExercise.get(we.id) ?? [],
        })),
      };
    }),
  };
}

/** Every workout that logged sets for this exercise, newest first. */
export async function getExerciseHistory(
  db: GymDB,
  exerciseId: string,
  { excludeWorkoutId, limit }: { excludeWorkoutId?: string; limit?: number } = {},
): Promise<ExerciseSession[]> {
  const rows = (await db.workoutExercises.where('exerciseId').equals(exerciseId).toArray()).filter(
    (we) => we.workoutId !== excludeWorkoutId,
  );
  if (rows.length === 0) return [];
  const [workouts, sets] = await Promise.all([
    db.workouts.bulkGet([...new Set(rows.map((r) => r.workoutId))]),
    db.sets.where('workoutExerciseId').anyOf(rows.map((r) => r.id)).toArray(),
  ]);
  const startedAt = new Map(workouts.filter((w): w is LocalWorkout => !!w).map((w) => [w.id, w.startedAt]));
  const setsByRow = Map.groupBy(sets.sort(bySetOrder), (s) => s.workoutExerciseId);

  // The same exercise can appear twice in one workout; merge those.
  const sessions = new Map<string, ExerciseSession>();
  for (const row of rows.sort(byPosition)) {
    const date = startedAt.get(row.workoutId);
    const rowSets = setsByRow.get(row.id) ?? [];
    if (!date || rowSets.length === 0) continue;
    const session = sessions.get(row.workoutId) ?? { workoutId: row.workoutId, startedAt: date, sets: [] };
    session.sets.push(...rowSets);
    sessions.set(row.workoutId, session);
  }
  const result = [...sessions.values()].sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());
  return limit === undefined ? result : result.slice(0, limit);
}

/** "Last time" for each exercise: its most recent other workout, keyed by exercise id. */
export async function getLastPerformances(
  db: GymDB,
  exerciseIds: string[],
  excludeWorkoutId: string,
): Promise<Record<string, ExerciseSession>> {
  const entries = await Promise.all(
    [...new Set(exerciseIds)].map(
      async (id) => [id, (await getExerciseHistory(db, id, { excludeWorkoutId, limit: 1 }))[0]] as const,
    ),
  );
  return Object.fromEntries(entries.filter((e): e is [string, ExerciseSession] => !!e[1]));
}

/** The exercise marked as being done now in this workout (a workout-exercise id), if any. */
export async function getCurrentExerciseId(db: GymDB, workoutId: string): Promise<string | null> {
  const current = await getMeta(db, 'currentExercise');
  return current?.workoutId === workoutId ? current.workoutExerciseId : null;
}

/** A workout with this exercise: where it came in the order done (1 = first) and what came just before. */
export type OrderedSession = ExerciseSession & { order: number; after: string | null };

/**
 * Every workout that logged sets for this exercise, newest first, with its
 * place in the workout: the saved order of the exercises that have sets
 * (set as they're done, or by dragging them).
 */
export async function getExerciseOrderHistory(db: GymDB, exerciseId: string): Promise<OrderedSession[]> {
  const workoutIds = [
    ...new Set((await db.workoutExercises.where('exerciseId').equals(exerciseId).toArray()).map((we) => we.workoutId)),
  ];
  const workouts = (await db.workouts.bulkGet(workoutIds)).filter((w): w is LocalWorkout => !!w);
  const { exercises, setsByExercise, byWorkout } = await loadContents(db, workouts);
  const result: OrderedSession[] = [];
  for (const workout of workouts) {
    // Exercises done, each once at its first place (the same exercise can appear twice).
    const done = new Map<string, LocalSet[]>();
    for (const we of byWorkout.get(workout.id) ?? []) {
      const sets = setsByExercise.get(we.id) ?? [];
      if (sets.length > 0) done.set(we.exerciseId, [...(done.get(we.exerciseId) ?? []), ...sets]);
    }
    const order = [...done.keys()];
    const index = order.indexOf(exerciseId);
    if (index < 0) continue;
    const before = index > 0 ? order[index - 1]! : null;
    result.push({
      workoutId: workout.id,
      startedAt: workout.startedAt,
      sets: done.get(exerciseId)!.sort(bySetOrder),
      order: index + 1,
      after: before === null ? null : (exercises.get(before) ?? unknownExercise(before)).name,
    });
  }
  return result.sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());
}

export async function listExercises(db: GymDB): Promise<LocalExercise[]> {
  return (await db.exercises.toArray()).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

// ---- Plans, goals, weigh-ins ----

/** The active plan, if the user has one. */
export async function getActivePlan(db: GymDB): Promise<LocalPlan | null> {
  return pickActivePlan(await db.plans.toArray()) ?? null;
}

/** Goals, newest first. */
export async function listGoals(db: GymDB): Promise<LocalGoal[]> {
  return (await db.goals.toArray()).sort((a, b) => b.startDate.getTime() - a.startDate.getTime());
}

/** Weigh-ins, oldest first. */
export async function listBodyweights(db: GymDB): Promise<LocalBodyweight[]> {
  return db.bodyweights.orderBy('measuredAt').toArray();
}

/** What a date does instead of its plan day, if it was swapped. */
export async function getDayOverride(db: GymDB, day: DayKey): Promise<LocalDayOverride | null> {
  return (await db.dayOverrides.where('day').equals(day).first()) ?? null;
}


// ---- Today ----

export type TodayView = {
  plan: LocalPlan | null;
  today: Today;
  /** This date's swap, if any. */
  override: LocalDayOverride | null;
  /** Monday–Sunday: each date and what it is. */
  week: { day: DayKey; today: Today; done: boolean }[];
};

/** What today is in the plan, after swaps, and the same for each day of this week. */
export async function getToday(db: GymDB, now: Date): Promise<TodayView> {
  const plan = pickActivePlan(await db.plans.toArray()) ?? null;
  const dates = weekOf(now);
  const overrides = await db.dayOverrides.where('day').anyOf(dates).toArray();
  // Rolling plans continue from the last finished workout that followed this plan.
  const finished = (await db.workouts.orderBy('startedAt').reverse().toArray()).filter((w) => w.endedAt !== null);
  const last = plan ? finished.find((w) => w.planId === plan.id && w.planDayId) : undefined;
  const doneDays = new Set(finished.map((w) => dayKey(w.startedAt)));
  const resolve = (date: Date) => resolveDay(plan, date, overrides, last?.planDayId ?? null);
  const todayKey = dayKey(now);
  // A rolling plan can be trained any day; the week strip shows the weekdays it suggests.
  const suggested = plan?.mode === 'rolling' ? { ...plan, mode: 'weekdays' as const } : plan;
  return {
    plan,
    today: resolve(now),
    override: overrides.find((o) => o.day === todayKey) ?? null,
    week: dates.map((d) => ({
      day: d,
      today: d === todayKey ? resolve(now) : resolveDay(suggested, parseDayKey(d)!, overrides, null),
      done: doneDays.has(d),
    })),
  };
}

// ---- Pace ----

/** Everything pace goals are measured from (lib/pace.ts). */
export async function getPaceData(db: GymDB): Promise<PaceData> {
  const [workouts, rows, sets, exercises, bodyweights] = await Promise.all([
    db.workouts.toArray(),
    db.workoutExercises.toArray(),
    db.sets.toArray(),
    db.exercises.toArray(),
    db.bodyweights.toArray(),
  ]);
  const exerciseOf = new Map(rows.map((r) => [r.id, r.exerciseId]));
  const groupOf = new Map(exercises.map((e) => [e.id, e.muscleGroup]));
  const workoutOf = new Map(rows.map((r) => [r.id, r.workoutId]));
  const setCount = new Map<string, number>();
  for (const s of sets) {
    const w = workoutOf.get(s.workoutExerciseId);
    if (w) setCount.set(w, (setCount.get(w) ?? 0) + 1);
  }
  return {
    sets: sets.flatMap((s) => {
      const exerciseId = exerciseOf.get(s.workoutExerciseId);
      return exerciseId
        ? [{ completedAt: s.completedAt, exerciseId, muscleGroup: groupOf.get(exerciseId) ?? null, weight: s.weight, unit: s.unit, reps: s.reps }]
        : [];
    }),
    workouts: workouts.filter((w) => w.endedAt !== null).map((w) => ({ startedAt: w.startedAt, setCount: setCount.get(w.id) ?? 0 })),
    bodyweights,
  };
}
