/**
 * Everything the app changes, written to the on-device database first. Each
 * function saves the row and queues it for the server in one transaction, so
 * nothing is lost if the app closes, and nothing waits for the network.
 */
import { DEFAULT_MUSCLE_GROUPS } from '@/lib/exercises';
import { PARTS } from '@/lib/muscles';
import { dayKey, type DayKey, parseDayKey } from '@/lib/dot-grid';
import {
  EMPTY_PLAN,
  MAX_PLAN_ITEMS,
  MAX_TEMPLATES,
  type PlanDay,
  type TemplateDay,
  type TemplateExercise,
  WEEKDAYS,
  type Weekday,
} from '@/lib/plan';
import { type GoalKind, type GoalStatus, type GoalUnit, type Pace, presetRate } from '@/lib/pace';
import { daysToWeekly, planDaysSchema, weeklyToDays } from '@/lib/plan-doc';
import type { WeeklyPlan } from '@/lib/plan';
import type { Settings } from '@/lib/settings';
import { goalDataSchema } from '@/lib/sync-protocol';
import type { WeightUnit } from '@/lib/units';
import { type ExerciseInput, firstError, type SetInput } from '@/lib/validation';

import {
  getSettings,
  type GymDB,
  type LocalBodyweight,
  type LocalDayOverride,
  type LocalExercise,
  type LocalGoal,
  type LocalPlan,
  type LocalSet,
  type LocalWorkout,
  type LocalWorkoutExercise,
  pickActivePlan,
  setMeta,
  storeSettings,
  templatePlans,
} from './db';
import { dropUnsent, fromWire, queueDelete, queueUpsert, TABLE_OF, toData } from './outbox';

/** A user-facing reason a change can't be made. */
export class LocalError extends Error {}

const newId = () => crypto.randomUUID();

const ALL = (db: GymDB) => [
  db.exercises,
  db.workouts,
  db.workoutExercises,
  db.sets,
  db.plans,
  db.goals,
  db.bodyweights,
  db.dayOverrides,
  db.outbox,
  db.meta,
];

async function mustGet<T>(promise: Promise<T | undefined>, what: string): Promise<T> {
  const row = await promise;
  if (!row) throw new LocalError(`${what} not found`);
  return row;
}

// ---- Workouts ----

export async function inProgressWorkouts(db: GymDB): Promise<LocalWorkout[]> {
  return (await db.workouts.orderBy('startedAt').reverse().toArray()).filter((w) => w.endedAt === null);
}

/**
 * Starts a workout, or returns the one already in progress. A new workout
 * gets the given exercises (e.g. today's plan) in order; ones since deleted are
 * skipped. `planDay` records which plan day it follows, for pace and rolling plans.
 */
export async function startWorkout(
  db: GymDB,
  now = new Date(),
  exerciseIds: readonly string[] = [],
  planDay?: { planId: string; planDayId: string },
): Promise<string> {
  return db.transaction('rw', ALL(db), async () => {
    const active = (await inProgressWorkouts(db))[0];
    if (active) return active.id;
    const workout: LocalWorkout = {
      id: newId(),
      version: 0,
      startedAt: now,
      endedAt: null,
      notes: null,
      planId: planDay?.planId ?? null,
      planDayId: planDay?.planDayId ?? null,
    };
    await db.workouts.add(workout);
    await queueUpsert(db, 'workout', workout.id, toData.workout(workout), 0);
    for (const exerciseId of new Set(exerciseIds)) {
      if (await db.exercises.get(exerciseId)) await addExerciseToWorkout(db, workout.id, exerciseId);
    }
    return workout.id;
  });
}

async function saveWorkout(db: GymDB, workout: LocalWorkout): Promise<void> {
  await db.workouts.put(workout);
  await queueUpsert(db, 'workout', workout.id, toData.workout(workout), workout.version);
}

/** Finishes a workout. One with no sets is discarded instead. */
export async function finishWorkout(db: GymDB, id: string, now = new Date()): Promise<{ discarded: boolean }> {
  return db.transaction('rw', ALL(db), async () => {
    const workout = await mustGet(db.workouts.get(id), 'Workout');
    const exerciseIds = await db.workoutExercises.where('workoutId').equals(id).primaryKeys();
    const sets = exerciseIds.length ? await db.sets.where('workoutExerciseId').anyOf(exerciseIds).count() : 0;
    if (sets === 0) {
      await deleteWorkoutInTx(db, workout);
      return { discarded: true };
    }
    if (workout.endedAt === null) await saveWorkout(db, { ...workout, endedAt: now });
    // A logged workout replaces a day marked as attended without one.
    for (const marked of await markedOnlyOn(db, dayKey(workout.startedAt))) await deleteWorkoutInTx(db, marked);
    return { discarded: false };
  });
}

// ---- Attendance without a logged workout ----

/** Finished workouts with no exercises: days marked as attended without logging anything. */
async function markedOnlyOn(db: GymDB, day: DayKey): Promise<LocalWorkout[]> {
  const date = parseDayKey(day);
  if (!date) return [];
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
  const workouts = await db.workouts.where('startedAt').between(date, next, true, false).toArray();
  const marked: LocalWorkout[] = [];
  for (const w of workouts) {
    if (w.endedAt !== null && (await db.workoutExercises.where('workoutId').equals(w.id).count()) === 0) marked.push(w);
  }
  return marked;
}

/**
 * Marks a day as a gym day without logging exercises: saves a finished, empty
 * workout on it (at the current time for today, midday for a past day).
 * Does nothing if the day already has a finished workout.
 */
export async function markGymDay(db: GymDB, day: DayKey, now = new Date()): Promise<void> {
  const date = parseDayKey(day);
  if (!date) throw new LocalError('Not a date');
  if (day > dayKey(now)) throw new LocalError('That day hasn’t happened yet');
  await db.transaction('rw', ALL(db), async () => {
    const next = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
    const existing = await db.workouts.where('startedAt').between(date, next, true, false).toArray();
    if (existing.some((w) => w.endedAt !== null)) return;
    const at = day === dayKey(now) ? now : new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
    const workout: LocalWorkout = { id: newId(), version: 0, startedAt: at, endedAt: at, notes: null };
    await db.workouts.add(workout);
    await queueUpsert(db, 'workout', workout.id, toData.workout(workout), 0);
  });
}

/** Removes a day's attendance marks. Workouts with exercises are kept: delete those from History. */
export async function unmarkGymDay(db: GymDB, day: DayKey): Promise<void> {
  await db.transaction('rw', ALL(db), async () => {
    const marked = await markedOnlyOn(db, day);
    if (marked.length === 0) throw new LocalError('This day has a logged workout. Delete it from History instead.');
    for (const w of marked) await deleteWorkoutInTx(db, w);
  });
}

/** Reopens a finished workout. Refused while another is in progress. */
export async function resumeWorkout(db: GymDB, id: string): Promise<void> {
  await db.transaction('rw', ALL(db), async () => {
    const workout = await mustGet(db.workouts.get(id), 'Workout');
    if (workout.endedAt === null) return;
    if ((await inProgressWorkouts(db)).length > 0) {
      throw new LocalError('Finish the workout in progress first');
    }
    await saveWorkout(db, { ...workout, endedAt: null });
  });
}

export async function updateWorkoutNotes(db: GymDB, id: string, notes: string | null): Promise<void> {
  await db.transaction('rw', ALL(db), async () => {
    const workout = await mustGet(db.workouts.get(id), 'Workout');
    if (workout.notes === notes) return;
    await saveWorkout(db, { ...workout, notes });
  });
}

export async function deleteWorkout(db: GymDB, id: string): Promise<void> {
  await db.transaction('rw', ALL(db), async () => {
    const workout = await db.workouts.get(id);
    if (workout) await deleteWorkoutInTx(db, workout);
  });
}

async function deleteWorkoutInTx(db: GymDB, workout: LocalWorkout): Promise<void> {
  const exerciseIds = await db.workoutExercises.where('workoutId').equals(workout.id).primaryKeys();
  const setIds = exerciseIds.length ? await db.sets.where('workoutExerciseId').anyOf(exerciseIds).primaryKeys() : [];
  // The server deletes the contents with the workout; only the workout's delete is sent.
  await dropUnsent(db, 'set', setIds);
  await dropUnsent(db, 'workoutExercise', exerciseIds);
  await db.sets.bulkDelete(setIds);
  await db.workoutExercises.bulkDelete(exerciseIds);
  await db.workouts.delete(workout.id);
  await queueDelete(db, 'workout', workout.id, workout.version);
}

// ---- Exercises within a workout ----

/** Adds an exercise to the end of a workout. */
export async function addExerciseToWorkout(db: GymDB, workoutId: string, exerciseId: string): Promise<string> {
  return db.transaction('rw', ALL(db), async () => {
    await mustGet(db.workouts.get(workoutId), 'Workout');
    await mustGet(db.exercises.get(exerciseId), 'Exercise');
    const siblings = await db.workoutExercises.where('workoutId').equals(workoutId).toArray();
    const row = {
      id: newId(),
      version: 0,
      workoutId,
      exerciseId,
      position: Math.max(-1, ...siblings.map((s) => s.position)) + 1,
      notes: null,
    };
    await db.workoutExercises.add(row);
    await queueUpsert(db, 'workoutExercise', row.id, toData.workoutExercise(row), 0);
    return row.id;
  });
}

/** Saves positions 0, 1, 2… for rows in this order, writing only the ones that change. */
async function savePositions(db: GymDB, rows: LocalWorkoutExercise[]): Promise<void> {
  for (const [position, row] of rows.entries()) {
    if (row.position === position) continue;
    const next = { ...row, position };
    await db.workoutExercises.put(next);
    await queueUpsert(db, 'workoutExercise', row.id, toData.workoutExercise(next), row.version);
  }
}

/** A workout's exercises in position order, split into those with sets and the rest. */
async function doneAndRest(db: GymDB, workoutId: string) {
  const rows = (await db.workoutExercises.where('workoutId').equals(workoutId).toArray()).sort(
    (a, b) => a.position - b.position || a.id.localeCompare(b.id),
  );
  const withSets = new Set(
    (
      await db.sets
        .where('workoutExerciseId')
        .anyOf(rows.map((r) => r.id))
        .toArray()
    ).map((s) => s.workoutExerciseId),
  );
  return { done: rows.filter((r) => withSets.has(r.id)), rest: rows.filter((r) => !withSets.has(r.id)) };
}

/**
 * Keeps positions in the order the workout was done: exercises with sets
 * first, in their saved order, then the rest. `rowId`, which just got its
 * first set or lost its last one, goes right after the other done ones.
 */
async function placeAfterDone(db: GymDB, workoutId: string, rowId: string): Promise<void> {
  const { done, rest } = await doneAndRest(db, workoutId);
  const row = [...done, ...rest].find((r) => r.id === rowId);
  if (!row) return;
  const others = (list: LocalWorkoutExercise[]) => list.filter((r) => r.id !== rowId);
  await savePositions(db, [...others(done), row, ...others(rest)]);
}

/**
 * Sets the order a workout's exercises were done in (from dragging them).
 * `doneIds` are the exercises with sets, in their new order; the rest stay after them.
 */
export async function reorderDone(db: GymDB, workoutId: string, doneIds: readonly string[]): Promise<void> {
  await db.transaction('rw', ALL(db), async () => {
    const { done, rest } = await doneAndRest(db, workoutId);
    const byId = new Map(done.map((r) => [r.id, r]));
    if (doneIds.length !== done.length || !doneIds.every((id) => byId.has(id))) {
      throw new LocalError('The workout changed while you were reordering. Try again.');
    }
    await savePositions(db, [...doneIds.map((id) => byId.get(id)!), ...rest]);
  });
}

/** Marks the exercise being done now, so it shows at the top of the workout. */
export async function setCurrentExercise(db: GymDB, workoutId: string, workoutExerciseId: string): Promise<void> {
  await setMeta(db, 'currentExercise', { workoutId, workoutExerciseId });
}

/** Removes an exercise and its sets from a workout. */
export async function removeWorkoutExercise(db: GymDB, workoutExerciseId: string): Promise<void> {
  await db.transaction('rw', ALL(db), async () => {
    const row = await db.workoutExercises.get(workoutExerciseId);
    if (!row) return;
    const setIds = await db.sets.where('workoutExerciseId').equals(row.id).primaryKeys();
    await dropUnsent(db, 'set', setIds);
    await db.sets.bulkDelete(setIds);
    await db.workoutExercises.delete(row.id);
    await queueDelete(db, 'workoutExercise', row.id, row.version);
  });
}

// ---- Sets ----

/**
 * Logs a set at the end of a workout exercise. An exercise's first set moves
 * it after the ones already done, so positions record the order of the workout.
 */
export async function addSet(db: GymDB, workoutExerciseId: string, input: SetInput, now = new Date()): Promise<string> {
  return db.transaction('rw', ALL(db), async () => {
    const row = await mustGet(db.workoutExercises.get(workoutExerciseId), 'Exercise');
    const siblings = await db.sets.where('workoutExerciseId').equals(workoutExerciseId).toArray();
    const set: LocalSet = {
      id: newId(),
      version: 0,
      workoutExerciseId,
      position: Math.max(-1, ...siblings.map((s) => s.position)) + 1,
      completedAt: now,
      ...input,
    };
    await db.sets.add(set);
    await queueUpsert(db, 'set', set.id, toData.set(set), 0);
    if (siblings.length === 0) await placeAfterDone(db, row.workoutId, row.id);
    return set.id;
  });
}

export async function updateSet(db: GymDB, setId: string, input: SetInput): Promise<void> {
  await db.transaction('rw', ALL(db), async () => {
    const set = { ...(await mustGet(db.sets.get(setId), 'Set')), ...input };
    await db.sets.put(set);
    await queueUpsert(db, 'set', set.id, toData.set(set), set.version);
  });
}

export async function deleteSet(db: GymDB, setId: string): Promise<void> {
  await db.transaction('rw', ALL(db), async () => {
    const set = await db.sets.get(setId);
    if (!set) return;
    await db.sets.delete(setId);
    await queueDelete(db, 'set', set.id, set.version);
    // An exercise left with no sets goes back among the ones not done yet.
    const row = await db.workoutExercises.get(set.workoutExerciseId);
    if (row && (await db.sets.where('workoutExerciseId').equals(row.id).count()) === 0) {
      await placeAfterDone(db, row.workoutId, row.id);
    }
  });
}

// ---- Exercise library ----

async function assertNameFree(db: GymDB, name: string, exceptId?: string): Promise<void> {
  const key = name.toLowerCase();
  const clash = await db.exercises.filter((e) => e.id !== exceptId && e.name.toLowerCase() === key).first();
  if (clash) throw new LocalError(`An exercise named "${name}" already exists`);
}

async function saveExercise(db: GymDB, exercise: LocalExercise): Promise<void> {
  await db.exercises.put(exercise);
  await queueUpsert(db, 'exercise', exercise.id, toData.exercise(exercise), exercise.version);
}

/** Creates an exercise; with a workout id, also adds it to that workout. */
export async function createExercise(db: GymDB, input: ExerciseInput, addToWorkoutId?: string): Promise<string> {
  return db.transaction('rw', ALL(db), async () => {
    await assertNameFree(db, input.name);
    const exercise: LocalExercise = { id: newId(), version: 0, archived: false, createdAt: new Date(), ...input };
    await saveExercise(db, exercise);
    if (addToWorkoutId) await addExerciseToWorkout(db, addToWorkoutId, exercise.id);
    return exercise.id;
  });
}

export async function updateExercise(db: GymDB, id: string, input: ExerciseInput): Promise<void> {
  await db.transaction('rw', ALL(db), async () => {
    const exercise = await mustGet(db.exercises.get(id), 'Exercise');
    await assertNameFree(db, input.name, id);
    await saveExercise(db, { ...exercise, ...input });
  });
}

export async function setExerciseArchived(db: GymDB, id: string, archived: boolean): Promise<void> {
  await db.transaction('rw', ALL(db), async () => {
    const exercise = await mustGet(db.exercises.get(id), 'Exercise');
    await saveExercise(db, { ...exercise, archived });
  });
}

/** Deletes an exercise that was never logged. One with history can only be archived. */
export async function deleteExercise(db: GymDB, id: string): Promise<void> {
  await db.transaction('rw', ALL(db), async () => {
    const exercise = await mustGet(db.exercises.get(id), 'Exercise');
    if ((await db.workoutExercises.where('exerciseId').equals(id).count()) > 0) {
      throw new LocalError('This exercise has history. Archive it instead.');
    }
    await db.exercises.delete(id);
    await queueDelete(db, 'exercise', id, exercise.version);
  });
}

/**
 * Default groups first, then any other names in use, then the body chart's
 * muscles (so "Upper chest" can be picked), without case duplicates.
 */
export function muscleGroupsFrom(exercises: readonly { muscleGroup: string | null }[]): string[] {
  const names = [...DEFAULT_MUSCLE_GROUPS];
  const inUse = [...exercises].map((e) => e.muscleGroup ?? '').sort((a, b) => a.localeCompare(b));
  for (const name of [...inUse, ...PARTS.map((p) => p.label)]) {
    if (name && !names.some((n) => n.toLowerCase() === name.toLowerCase())) names.push(name);
  }
  return names;
}

// ---- Settings ----

type Preferences = Pick<Settings, 'defaultUnit' | 'attendanceRange' | 'attendanceStart'>;

/**
 * Changes preferences. They sync as one record; the last device to change them
 * wins. The plan is synced as its own rows (see the plan functions below).
 */
export async function updateSettings(db: GymDB, changes: Partial<Preferences>): Promise<void> {
  await db.transaction('rw', ALL(db), async () => {
    const { defaultUnit, attendanceRange, attendanceStart } = { ...(await getSettings(db)), ...changes };
    const preferences = { defaultUnit, attendanceRange, attendanceStart };
    await storeSettings(db, { ...(await getSettings(db)), ...preferences });
    await queueUpsert(db, 'settings', 'settings', preferences, 0);
  });
}

// ---- Plans ----
// The screens edit a weekday view of the plan (WeeklyPlan); these save it into
// plan rows (lib/plan-doc.ts), keeping day and item ids so workouts and goals
// that point at them stay attached.

const ACTIVE_PLAN_NAME = 'My plan';

async function savePlan(db: GymDB, plan: LocalPlan): Promise<void> {
  await db.plans.put(plan);
  await queueUpsert(db, 'plan', plan.id, toData.plan(plan), plan.version);
  // Plans are rows now; the copy kept in settings before the first pull is done with.
  await db.meta.bulkDelete(['weeklyPlan', 'planTemplates']);
}

function newPlan(name: string, active: boolean, week: WeeklyPlan): LocalPlan {
  return {
    id: newId(),
    version: 0,
    name,
    active,
    mode: 'weekdays',
    days: weeklyToDays(week),
    startedOn: null,
    createdAt: new Date(),
  };
}

/** Saves the week as the active plan, creating it on the first edit. */
async function saveWeek(db: GymDB, week: WeeklyPlan): Promise<void> {
  const active = pickActivePlan(await db.plans.toArray());
  if (active) await savePlan(db, { ...active, days: weeklyToDays(week, active.days) });
  else await savePlan(db, newPlan(ACTIVE_PLAN_NAME, true, week));
}

/**
 * Saves a plan made in the builder and makes it the active one; the plan that
 * was active becomes a template. With `id`, replaces that plan's days instead.
 */
export async function savePlanFromBuilder(
  db: GymDB,
  input: { name: string; mode: LocalPlan['mode']; days: LocalPlan['days'] },
  id?: string,
): Promise<string> {
  const parsed = planDaysSchema.safeParse(input.days);
  if (!parsed.success) throw new LocalError(firstError(parsed.error));
  const name = input.name.trim() || ACTIVE_PLAN_NAME;
  return db.transaction('rw', ALL(db), async () => {
    const existing = id ? await mustGet(db.plans.get(id), 'Plan') : undefined;
    const plan: LocalPlan = existing
      ? { ...existing, name, mode: input.mode, days: parsed.data, active: true }
      : { id: newId(), version: 0, name, active: true, mode: input.mode, days: parsed.data, startedOn: new Date(), createdAt: new Date() };
    for (const other of await db.plans.toArray()) {
      if (other.active && other.id !== plan.id) await savePlan(db, { ...other, active: false });
    }
    await savePlan(db, plan);
    return plan.id;
  });
}

async function mustGetTemplate(db: GymDB, id: string): Promise<LocalPlan> {
  const plan = await db.plans.get(id);
  if (!plan || plan.active) throw new LocalError('Template not found');
  return plan;
}

/**
 * Replaces one day of the weekly plan, or of one of the user's templates when
 * `templateId` is given. An empty list of exercises makes it a rest day.
 */
export async function updatePlanDay(db: GymDB, day: Weekday, value: PlanDay, templateId?: string): Promise<void> {
  if (value.items.length > MAX_PLAN_ITEMS) throw new LocalError(`A day can have up to ${MAX_PLAN_ITEMS} exercises`);
  await db.transaction('rw', ALL(db), async () => {
    if (!templateId) {
      const { weeklyPlan } = await getSettings(db);
      return saveWeek(db, { ...weeklyPlan, [day]: value });
    }
    const template = await mustGetTemplate(db, templateId);
    const week = { ...daysToWeekly(template.days), [day]: value };
    await savePlan(db, { ...template, days: weeklyToDays(week, template.days) });
  });
}

/**
 * The ids of the given exercises, creating any the user doesn't have. An
 * existing exercise matches by name or alias, ignoring case; among several,
 * one already logged wins (so its history carries on), then a live one, then
 * an archived one, which is unarchived. Returns them in the same order.
 */
export async function resolveExercises(db: GymDB, wanted: readonly TemplateExercise[]): Promise<string[]> {
  return db.transaction('rw', ALL(db), async () => {
    const byName = new Map<string, LocalExercise>();
    for (const e of await db.exercises.toArray()) byName.set(e.name.toLowerCase(), e);
    const logged = new Set(await db.workoutExercises.orderBy('exerciseId').uniqueKeys());
    const rank = (e: LocalExercise) => (logged.has(e.id) ? 0 : e.archived ? 2 : 1);
    const ids: string[] = [];
    for (const w of wanted) {
      const matches = [w.name, ...(w.aliases ?? [])]
        .map((n) => byName.get(n.toLowerCase()))
        .filter((e) => e !== undefined);
      const match = matches.sort((a, b) => rank(a) - rank(b))[0];
      if (match) {
        if (match.archived) {
          const live = { ...match, archived: false };
          await saveExercise(db, live);
          byName.set(match.name.toLowerCase(), live);
        }
        ids.push(match.id);
        continue;
      }
      const exercise: LocalExercise = {
        id: newId(),
        version: 0,
        archived: false,
        createdAt: new Date(),
        name: w.name,
        muscleGroup: w.muscleGroup,
        videoUrl: null,
      };
      await saveExercise(db, exercise);
      byName.set(w.name.toLowerCase(), exercise);
      ids.push(exercise.id);
    }
    return ids;
  });
}

// ---- Sync review ----

/**
 * Applies a change the server turned down because the record had changed
 * elsewhere, on top of the record as it is now.
 */
export async function reapplyConflict(db: GymDB, conflictId: number): Promise<void> {
  await db.transaction('rw', [...ALL(db), db.conflicts], async () => {
    const conflict = await mustGet(db.conflicts.get(conflictId), 'Change');
    if (conflict.entity === 'settings' || conflict.local === null) {
      throw new LocalError('This change can’t be re-applied');
    }
    const entity = conflict.entity;
    const table = db.table(TABLE_OF[entity]);
    const current = (await table.get(conflict.entityId)) as { version: number; createdAt?: Date } | undefined;
    if (!current) throw new LocalError('It was deleted on another device, so it can’t be re-applied');
    const wire = {
      ...(conflict.local as object),
      id: conflict.entityId,
      version: current.version,
      deletedAt: null,
      createdAt: current.createdAt?.toISOString(),
    };
    const row = fromWire[entity](wire as never);
    await table.put(row);
    await queueUpsert(db, entity, conflict.entityId, toData[entity](row as never), current.version);
    await db.conflicts.delete(conflictId);
  });
}

// ---- Plan templates ----

async function resolveDay(db: GymDB, day: TemplateDay): Promise<PlanDay> {
  const ids = await resolveExercises(
    db,
    day.items.map((i) => i.exercise),
  );
  return { title: day.title, items: day.items.map((i, n) => ({ exerciseId: ids[n], sets: i.sets, reps: i.reps })) };
}

/** Replaces the whole week with a template, adding any of its exercises the user doesn't have. */
export async function applyPlanTemplate(db: GymDB, days: Record<Weekday, TemplateDay>): Promise<void> {
  await db.transaction('rw', ALL(db), async () => {
    const { weeklyPlan } = await getSettings(db);
    const next = { ...weeklyPlan };
    for (const day of Object.keys(days) as Weekday[]) next[day] = await resolveDay(db, days[day]);
    await saveWeek(db, next);
  });
}

/** Copies a built-in template day into one day of the plan (or of a user template). */
export async function applyTemplateDay(
  db: GymDB,
  day: Weekday,
  template: TemplateDay,
  templateId?: string,
): Promise<void> {
  await db.transaction('rw', ALL(db), async () => {
    await updatePlanDay(db, day, await resolveDay(db, template), templateId);
  });
}

// ---- The user's own templates ----

function templateName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) throw new LocalError('Give the template a name');
  if (trimmed.length > 40) throw new LocalError('Use a name of up to 40 characters');
  return trimmed;
}

/** A day without exercises that have since been deleted. */
async function liveDay(db: GymDB, value: PlanDay): Promise<PlanDay> {
  const exercises = await db.exercises.bulkGet(value.items.map((i) => i.exerciseId));
  return { ...value, items: value.items.filter((_, n) => exercises[n] !== undefined) };
}

/**
 * Saves a new template: a copy of the current week (`'week'`), an empty week
 * (`'empty'`), or a copy of a built-in template. Returns its id.
 */
export async function createTemplate(
  db: GymDB,
  name: string,
  from: 'week' | 'empty' | Record<Weekday, TemplateDay>,
): Promise<string> {
  const title = templateName(name);
  return db.transaction('rw', ALL(db), async () => {
    const { weeklyPlan, planTemplates } = await getSettings(db);
    if (planTemplates.length >= MAX_TEMPLATES) {
      throw new LocalError(`You can keep up to ${MAX_TEMPLATES} templates. Delete one first.`);
    }
    let days = { ...EMPTY_PLAN };
    if (from === 'week') days = { ...weeklyPlan };
    else if (from !== 'empty') for (const d of WEEKDAYS) days[d] = await resolveDay(db, from[d]);
    const plan = newPlan(title, false, days);
    // Templates are listed oldest first; one made in the same millisecond still goes last.
    const last = templatePlans(await db.plans.toArray()).at(-1);
    if (last && plan.createdAt <= last.createdAt) plan.createdAt = new Date(last.createdAt.getTime() + 1);
    await savePlan(db, plan);
    return plan.id;
  });
}

export async function renameTemplate(db: GymDB, id: string, name: string): Promise<void> {
  const title = templateName(name);
  await db.transaction('rw', ALL(db), async () => {
    await savePlan(db, { ...(await mustGetTemplate(db, id)), name: title });
  });
}

/** Deletes a template. The weekly plan isn't changed, even if it came from this template. */
export async function deleteTemplate(db: GymDB, id: string): Promise<void> {
  await db.transaction('rw', ALL(db), async () => {
    const plan = await db.plans.get(id);
    if (!plan || plan.active) return;
    await db.plans.delete(id);
    await queueDelete(db, 'plan', id, plan.version);
  });
}

/** Replaces the whole week with one of the user's templates. */
export async function applyUserTemplate(db: GymDB, id: string): Promise<void> {
  await db.transaction('rw', ALL(db), async () => {
    const template = await mustGetTemplate(db, id);
    const days = daysToWeekly(template.days);
    const next = { ...EMPTY_PLAN };
    for (const d of WEEKDAYS) next[d] = await liveDay(db, days[d]);
    await saveWeek(db, next);
  });
}

/** Copies a day of the plan or of a user template into a day of the plan (or of a user template). */
export async function copyPlanDay(db: GymDB, day: Weekday, value: PlanDay, templateId?: string): Promise<void> {
  await db.transaction('rw', ALL(db), async () => {
    await updatePlanDay(db, day, await liveDay(db, value), templateId);
  });
}

// ---- Pace goals ----

export type GoalInput = {
  kind: GoalKind;
  exerciseId?: string | null;
  muscleGroup?: string | null;
  startValue: number;
  targetValue: number;
  unit: GoalUnit;
  pace: Pace;
  startDate?: Date;
  status?: GoalStatus;
};

/** Creates a goal, or changes one when `id` is given. The pace is stored as its rate now. */
export async function saveGoal(db: GymDB, input: GoalInput, id?: string): Promise<string> {
  return db.transaction('rw', ALL(db), async () => {
    const existing = id ? await mustGet(db.goals.get(id), 'Goal') : undefined;
    const goal: LocalGoal = {
      id: existing?.id ?? newId(),
      version: existing?.version ?? 0,
      kind: input.kind,
      exerciseId: input.exerciseId ?? null,
      muscleGroup: input.muscleGroup?.trim() || null,
      startValue: input.startValue,
      targetValue: input.targetValue,
      unit: input.unit,
      startDate: input.startDate ?? existing?.startDate ?? new Date(),
      pace: input.pace,
      ratePerWeek:
        existing && existing.pace === input.pace && existing.unit === input.unit
          ? existing.ratePerWeek
          : presetRate(input.kind, input.pace, input.unit),
      status: input.status ?? existing?.status ?? 'active',
    };
    const parsed = goalDataSchema.safeParse(toData.goal(goal));
    if (!parsed.success) throw new LocalError(firstError(parsed.error));
    if (goal.exerciseId && !(await db.exercises.get(goal.exerciseId))) throw new LocalError('Exercise not found');
    await db.goals.put(goal);
    await queueUpsert(db, 'goal', goal.id, toData.goal(goal), goal.version);
    return goal.id;
  });
}

export async function deleteGoal(db: GymDB, id: string): Promise<void> {
  await db.transaction('rw', ALL(db), async () => {
    const goal = await db.goals.get(id);
    if (!goal) return;
    await db.goals.delete(id);
    await queueDelete(db, 'goal', id, goal.version);
  });
}

// ---- Body weight ----

export async function logBodyweight(db: GymDB, weight: number, unit: WeightUnit, at = new Date()): Promise<string> {
  if (!(weight >= 1 && weight <= 1000)) throw new LocalError('Enter a weight between 1 and 1000');
  return db.transaction('rw', ALL(db), async () => {
    const log: LocalBodyweight = { id: newId(), version: 0, measuredAt: at, weight, unit };
    await db.bodyweights.add(log);
    await queueUpsert(db, 'bodyweight', log.id, toData.bodyweight(log), 0);
    return log.id;
  });
}

export async function deleteBodyweight(db: GymDB, id: string): Promise<void> {
  await db.transaction('rw', ALL(db), async () => {
    const log = await db.bodyweights.get(id);
    if (!log) return;
    await db.bodyweights.delete(id);
    await queueDelete(db, 'bodyweight', id, log.version);
  });
}

// ---- Swapping a day ----

/**
 * Sets what a date does instead of its plan day: another plan day ("borrow"),
 * a swap with another day this week ("trade"), or rest. One per date; a new
 * one replaces the old.
 */
export async function setDayOverride(
  db: GymDB,
  day: DayKey,
  kind: LocalDayOverride['kind'],
  planDayId: string | null = null,
): Promise<void> {
  if (!parseDayKey(day)) throw new LocalError('Not a date');
  if (kind !== 'rest' && !planDayId) throw new LocalError('Pick the day to swap with');
  await db.transaction('rw', ALL(db), async () => {
    const existing = await db.dayOverrides.where('day').equals(day).first();
    const override: LocalDayOverride = {
      id: existing?.id ?? newId(),
      version: existing?.version ?? 0,
      day,
      kind,
      planDayId: kind === 'rest' ? null : planDayId,
    };
    await db.dayOverrides.put(override);
    await queueUpsert(db, 'dayOverride', override.id, toData.dayOverride(override), override.version);
  });
}

/** Goes back to the plan for that date. */
export async function clearDayOverride(db: GymDB, day: DayKey): Promise<void> {
  await db.transaction('rw', ALL(db), async () => {
    for (const o of await db.dayOverrides.where('day').equals(day).toArray()) {
      await db.dayOverrides.delete(o.id);
      await queueDelete(db, 'dayOverride', o.id, o.version);
    }
  });
}
