/**
 * The on-device database (IndexedDB via Dexie): one per signed-in user, named
 * `gym-<userId>`. Every workout screen reads and writes this; the sync engine
 * (sync-engine.ts) exchanges changes with the server. See docs/OFFLINE-PLAN.md.
 */
import Dexie, { type Table } from 'dexie';

import type { DayKey } from '@/lib/dot-grid';
import type { GoalKind, GoalStatus, GoalUnit, Pace } from '@/lib/pace';
import type { UserTemplate, WeeklyPlan } from '@/lib/plan';
import { daysToWeekly, type PlanDocDay, type PlanMode } from '@/lib/plan-doc';
import { type AttendanceRange, type Settings, toSettings } from '@/lib/settings';
import type { Entity, WireRow } from '@/lib/sync-protocol';
import type { WeightUnit } from '@/lib/units';

/** `version` is the server version this copy is based on; 0 = not on the server yet. */
type Synced = { id: string; version: number };

export type LocalExercise = Synced & {
  name: string;
  muscleGroup: string | null;
  videoUrl: string | null;
  archived: boolean;
  createdAt: Date;
};

export type LocalWorkout = Synced & {
  startedAt: Date;
  /** null = in progress */
  endedAt: Date | null;
  notes: string | null;
  /** The plan day it followed; null = an empty workout or one from before plans were rows. */
  planId?: string | null;
  planDayId?: string | null;
};

export type LocalWorkoutExercise = Synced & {
  workoutId: string;
  exerciseId: string;
  position: number;
  notes: string | null;
};

export type LocalSet = Synced & {
  workoutExerciseId: string;
  position: number;
  /** null = bodyweight */
  weight: number | null;
  unit: WeightUnit;
  reps: number | null;
  durationSec: number | null;
  rpe: number | null;
  notes: string | null;
  completedAt: Date;
};

/** A plan (lib/plan-doc.ts). The active one is "the plan"; the others are the user's templates. */
export type LocalPlan = Synced & {
  name: string;
  active: boolean;
  mode: PlanMode;
  days: PlanDocDay[];
  startedOn: Date | null;
  createdAt: Date;
};

/** A pace goal (lib/pace.ts). */
export type LocalGoal = Synced & {
  kind: GoalKind;
  exerciseId: string | null;
  muscleGroup: string | null;
  startValue: number;
  targetValue: number;
  unit: GoalUnit;
  startDate: Date;
  pace: Pace;
  ratePerWeek: number;
  status: GoalStatus;
};

export type LocalBodyweight = Synced & { measuredAt: Date; weight: number; unit: WeightUnit };

/** A swapped day: borrow another plan day today, trade two days this week, or rest. */
export type LocalDayOverride = Synced & { day: DayKey; kind: 'borrow' | 'trade' | 'rest'; planDayId: string | null };

/** A change waiting to reach the server. Ordered by `seq` (insertion order). */
export type OutboxEntry = {
  seq?: number;
  /** Idempotency key sent to the server. */
  mutationId: string;
  entity: Entity;
  entityId: string;
  op: 'upsert' | 'delete';
  baseVersion: number;
  /** Full record (wire format) for an upsert. */
  data?: unknown;
  /** 'failed' = the server rejected it; waits for the user to retry or discard. */
  status: 'pending' | 'failed';
  /** Times sent. An entry sent at least once may already be applied, so it's never edited in place. */
  attempts: number;
  error?: string;
  createdAt: Date;
};

/** A change the server didn't apply because the record changed elsewhere. */
export type ConflictEntry = {
  id?: number;
  entity: Entity;
  entityId: string;
  /** What this device tried to save (wire format), or null for a delete. */
  local: unknown;
  /** The server's copy at the time, or null if it was deleted. */
  server: WireRow | null;
  message: string;
  createdAt: Date;
};

type MetaValues = {
  pullCursor: string;
  lastSyncAt: Date;
  defaultUnit: WeightUnit;
  attendanceRange: AttendanceRange;
  attendanceStart: DayKey | null;
  weeklyPlan: WeeklyPlan;
  planTemplates: UserTemplate[];
  /** The exercise being done now in the workout in progress. This device only; not synced. */
  currentExercise: { workoutId: string; workoutExerciseId: string };
};
export type MetaEntry = { [K in keyof MetaValues]: { key: K; value: MetaValues[K] } }[keyof MetaValues];

export class GymDB extends Dexie {
  exercises!: Table<LocalExercise, string>;
  workouts!: Table<LocalWorkout, string>;
  workoutExercises!: Table<LocalWorkoutExercise, string>;
  sets!: Table<LocalSet, string>;
  outbox!: Table<OutboxEntry, number>;
  conflicts!: Table<ConflictEntry, number>;
  meta!: Table<MetaEntry, string>;
  plans!: Table<LocalPlan, string>;
  goals!: Table<LocalGoal, string>;
  bodyweights!: Table<LocalBodyweight, string>;
  dayOverrides!: Table<LocalDayOverride, string>;

  constructor(name: string) {
    super(name);
    // Add new versions below; never change an existing one (devices may be on any of them).
    this.version(1).stores({
      exercises: 'id',
      workouts: 'id, startedAt',
      workoutExercises: 'id, workoutId, exerciseId',
      sets: 'id, workoutExerciseId',
      outbox: '++seq, [entity+entityId], status',
      conflicts: '++id',
      meta: 'key',
    });
    // Plans, goals, weigh-ins and day swaps as synced tables. Existing rows arrive with the next pull.
    this.version(2).stores({
      plans: 'id',
      goals: 'id',
      bodyweights: 'id, measuredAt',
      dayOverrides: 'id, day',
    });
  }
}

export const DATA_TABLES = [
  'exercises',
  'workouts',
  'workoutExercises',
  'sets',
  'plans',
  'goals',
  'bodyweights',
  'dayOverrides',
] as const;

export const userDbName = (userId: string) => `gym-${userId}`;

export function openUserDb(userId: string): GymDB {
  return new GymDB(userDbName(userId));
}

export async function getMeta<K extends keyof MetaValues>(db: GymDB, key: K): Promise<MetaValues[K] | undefined> {
  return (await db.meta.get(key))?.value as MetaValues[K] | undefined;
}

export function setMeta<K extends keyof MetaValues>(db: GymDB, key: K, value: MetaValues[K]): Promise<string> {
  return db.meta.put({ key, value } as MetaEntry);
}

/** The plan everyone means by "the plan": the newest active one. */
export function pickActivePlan(plans: readonly LocalPlan[]): LocalPlan | undefined {
  return plans.filter((p) => p.active).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
}

/** The other plans, oldest first: the user's templates. */
export function templatePlans(plans: readonly LocalPlan[]): LocalPlan[] {
  return plans.filter((p) => !p.active).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
}

/**
 * The user's preferences, with the plan as the weekday view the screens use,
 * read from the plan rows. Until the first pull brings those, the plan last
 * stored in settings is shown, so an updated app doesn't open to an empty week.
 */
export async function getSettings(db: GymDB): Promise<Settings> {
  const [defaultUnit, attendanceRange, attendanceStart, weeklyPlan, planTemplates, plans] = await Promise.all([
    getMeta(db, 'defaultUnit'),
    getMeta(db, 'attendanceRange'),
    getMeta(db, 'attendanceStart'),
    getMeta(db, 'weeklyPlan'),
    getMeta(db, 'planTemplates'),
    db.plans.toArray(),
  ]);
  const plan =
    plans.length === 0
      ? { weeklyPlan, planTemplates }
      : {
          weeklyPlan: daysToWeekly(pickActivePlan(plans)?.days ?? []),
          planTemplates: templatePlans(plans).map((p) => ({ id: p.id, name: p.name, days: daysToWeekly(p.days) })),
        };
  return toSettings({ defaultUnit, attendanceRange, attendanceStart, ...plan });
}

/** Stores preferences. The plan lives in its own rows, so its fields here are ignored. */
export async function storeSettings(db: GymDB, settings: Settings): Promise<void> {
  await db.meta.bulkPut([
    { key: 'defaultUnit', value: settings.defaultUnit },
    { key: 'attendanceRange', value: settings.attendanceRange },
    { key: 'attendanceStart', value: settings.attendanceStart },
  ]);
}
