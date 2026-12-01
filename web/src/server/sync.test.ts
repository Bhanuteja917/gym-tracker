import { randomUUID } from 'node:crypto';

import { beforeEach, describe, expect, it } from 'vitest';

import { createUser, hasTestDb, resetDb } from '../../test/db';
import { EMPTY_PLAN } from '@/lib/plan';
import type { Entity, Mutation, PullResponse } from '@/lib/sync-protocol';

import { prisma } from './db';
import { applyPush, pullChanges } from './sync';

const mut = (
  entity: Entity,
  entityId: string,
  data: unknown,
  { baseVersion = 0, op = 'upsert' as Mutation['op'] } = {},
): Mutation => ({ id: randomUUID(), entity, entityId, op, baseVersion, data });

const exercise = (name: string) => ({ name, muscleGroup: null, videoUrl: null, archived: false });
const workout = (startedAt = '2026-10-01T10:00:00.000Z', endedAt: string | null = null) => ({
  startedAt,
  endedAt,
  notes: null,
});
const set = (workoutExerciseId: string, position: number, weight: number | null, reps: number) => ({
  workoutExerciseId,
  position,
  weight,
  unit: 'lb',
  reps,
  durationSec: null,
  rpe: null,
  notes: null,
  completedAt: '2026-10-01T10:05:00.000Z',
});

/** Creates exercise → workout → workout exercise → one set, as a device would. */
async function logWorkout(userId: string) {
  const ids = { exercise: randomUUID(), workout: randomUUID(), we: randomUUID(), set: randomUUID() };
  const results = await applyPush(userId, [
    mut('exercise', ids.exercise, exercise('Bench Press')),
    mut('workout', ids.workout, workout()),
    mut('workoutExercise', ids.we, { workoutId: ids.workout, exerciseId: ids.exercise, position: 0, notes: null }),
    mut('set', ids.set, set(ids.we, 0, 135, 8)),
  ]);
  expect(results.map((r) => r.status)).toEqual(['applied', 'applied', 'applied', 'applied']);
  return ids;
}

async function pullAll(userId: string, cursor = 0n, limit?: number) {
  const pages: PullResponse[] = [];
  for (;;) {
    const page = await pullChanges(userId, cursor, limit);
    pages.push(page);
    cursor = BigInt(page.cursor);
    if (!page.hasMore) break;
  }
  return {
    cursor,
    exercises: pages.flatMap((p) => p.exercises),
    workouts: pages.flatMap((p) => p.workouts),
    workoutExercises: pages.flatMap((p) => p.workoutExercises),
    sets: pages.flatMap((p) => p.sets),
    plans: pages.flatMap((p) => p.plans),
    goals: pages.flatMap((p) => p.goals),
    bodyweights: pages.flatMap((p) => p.bodyweights),
    dayOverrides: pages.flatMap((p) => p.dayOverrides),
  };
}

const planItem = (exerciseId: string, extra: object = {}) => ({
  id: randomUUID(),
  exerciseId,
  sets: 3,
  repMin: 8,
  repMax: 12,
  durationSec: null,
  note: null,
  restSec: null,
  goalId: null,
  ...extra,
});
const plan = (name: string, active: boolean, days: object[] = []) => ({ name, active, mode: 'weekdays', days, startedOn: null });

describe.skipIf(!hasTestDb)('sync (database)', () => {
  beforeEach(resetDb);

  it('applies a workout logged on a device and returns it on pull', async () => {
    const a = await createUser();
    const ids = await logWorkout(a.id);

    const first = await pullAll(a.id);
    expect(first.workouts).toMatchObject([{ id: ids.workout, version: 1, endedAt: null, deletedAt: null }]);
    expect(first.sets).toMatchObject([{ id: ids.set, weight: 135, reps: 8, unit: 'lb', version: 1 }]);
    expect(first.exercises.map((e) => e.name)).toEqual(['Bench Press']);

    // Nothing new since the cursor.
    const again = await pullChanges(a.id, first.cursor);
    expect([...again.exercises, ...again.workouts, ...again.workoutExercises, ...again.sets]).toEqual([]);
    expect(again.cursor).toBe(first.cursor.toString());
  });

  it('applies a retried mutation only once', async () => {
    const a = await createUser();
    const workoutId = randomUUID();
    const create = mut('workout', workoutId, workout());
    const finish = mut('workout', workoutId, workout(undefined, '2026-10-01T11:00:00.000Z'), { baseVersion: 1 });

    const first = await applyPush(a.id, [create, finish]);
    // The response was lost; the device sends the same batch again.
    const retry = await applyPush(a.id, [create, finish]);

    expect(retry).toEqual(first);
    expect(first.map((r) => r.status)).toEqual(['applied', 'applied']);
    const row = await prisma.workout.findUniqueOrThrow({ where: { id: workoutId } });
    expect(row.version).toBe(2);
    expect(await prisma.workout.count()).toBe(1);
  });

  it('reports a conflict when the record changed since the device last saw it', async () => {
    const a = await createUser();
    const { set: setId, we } = await logWorkout(a.id);

    // Device 1 edits version 1 → version 2.
    const d1 = await applyPush(a.id, [mut('set', setId, set(we, 0, 140, 8), { baseVersion: 1 })]);
    expect(d1[0]).toMatchObject({ status: 'applied', row: { version: 2, weight: 140 } });

    // Device 2 also edited version 1: not applied, gets the server copy back.
    const d2 = await applyPush(a.id, [mut('set', setId, set(we, 0, 145, 5), { baseVersion: 1 })]);
    expect(d2[0]).toMatchObject({ status: 'conflict', row: { version: 2, weight: 140, reps: 8 } });

    // Re-applying on top of the current version works.
    const d2b = await applyPush(a.id, [mut('set', setId, set(we, 0, 145, 5), { baseVersion: 2 })]);
    expect(d2b[0]).toMatchObject({ status: 'applied', row: { version: 3, weight: 145 } });
  });

  it('deletes a workout with its contents, and a deletion wins over later edits', async () => {
    const a = await createUser();
    const ids = await logWorkout(a.id);
    const { cursor } = await pullAll(a.id);

    const del = await applyPush(a.id, [mut('workout', ids.workout, undefined, { op: 'delete', baseVersion: 1 })]);
    expect(del[0]).toMatchObject({ status: 'applied', row: null });

    // Tombstones reach other devices.
    const changes = await pullAll(a.id, cursor);
    expect(changes.workouts).toMatchObject([{ id: ids.workout }]);
    expect(changes.workouts[0]!.deletedAt).not.toBeNull();
    expect(changes.workoutExercises[0]!.deletedAt).not.toBeNull();
    expect(changes.sets[0]!.deletedAt).not.toBeNull();

    // A device that was offline still edits a set, and adds one: both come back as conflicts.
    const late = await applyPush(a.id, [
      mut('set', ids.set, set(ids.we, 0, 150, 8), { baseVersion: 1 }),
      mut('set', randomUUID(), set(ids.we, 1, 150, 8)),
    ]);
    expect(late.map((r) => [r.status, r.row])).toEqual([
      ['conflict', null],
      ['conflict', null],
    ]);

    // Deleting again is harmless.
    const again = await applyPush(a.id, [mut('workout', ids.workout, undefined, { op: 'delete' })]);
    expect(again[0]).toMatchObject({ status: 'applied', row: null });
  });

  it('keeps exercise names unique by renaming, and refuses to delete one with history', async () => {
    const a = await createUser();
    const ids = await logWorkout(a.id);

    // Another device created "bench press" offline.
    const dup = await applyPush(a.id, [mut('exercise', randomUUID(), exercise('bench press'))]);
    expect(dup[0]).toMatchObject({ status: 'applied', row: { name: 'bench press (2)' } });

    const del = await applyPush(a.id, [mut('exercise', ids.exercise, undefined, { op: 'delete' })]);
    expect(del[0]).toMatchObject({ status: 'conflict', row: { id: ids.exercise, name: 'Bench Press' } });
    expect(del[0]!.error).toMatch(/history/);

    // Once deleted, the name is free again.
    const unused = randomUUID();
    await applyPush(a.id, [mut('exercise', unused, exercise('Curl'))]);
    await applyPush(a.id, [mut('exercise', unused, undefined, { op: 'delete' })]);
    const curl = await applyPush(a.id, [mut('exercise', randomUUID(), exercise('Curl'))]);
    expect(curl[0]).toMatchObject({ status: 'applied', row: { name: 'Curl' } });
  });

  it('rejects invalid changes without blocking the rest of the batch', async () => {
    const a = await createUser();
    const ids = await logWorkout(a.id);
    const results = await applyPush(a.id, [
      mut('set', randomUUID(), { ...set(ids.we, 1, 135, 8), reps: null }),
      mut('set', randomUUID(), set('missing-parent', 1, 135, 8)),
      mut('set', randomUUID(), { ...set(ids.we, 1, 135, 8), reps: null, durationSec: 60 }),
      mut('settings', 'settings', { defaultUnit: 'kg' }),
    ]);
    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected', 'applied', 'applied']);
    expect(results[0]!.error).toMatch(/reps or a duration/);
    expect((await pullChanges(a.id, 0n)).user.defaultUnit).toBe('kg');
  });

  it('keeps attendance settings when an older app sends only the unit', async () => {
    const a = await createUser();
    await applyPush(a.id, [
      mut('settings', 'settings', { defaultUnit: 'lb', attendanceRange: '6m', attendanceStart: '2026-09-01' }),
    ]);
    const [result] = await applyPush(a.id, [mut('settings', 'settings', { defaultUnit: 'kg' })]);
    expect(result!.row).toEqual({
      defaultUnit: 'kg',
      attendanceRange: '6m',
      attendanceStart: '2026-09-01',
      weeklyPlan: EMPTY_PLAN,
      planTemplates: [],
    });
    const bad = await applyPush(a.id, [mut('settings', 'settings', { defaultUnit: 'kg', attendanceStart: '2026-02-30' })]);
    expect(bad[0]!.status).toBe('rejected');
    expect((await pullChanges(a.id, 0n)).user).toMatchObject({ attendanceRange: '6m', attendanceStart: '2026-09-01' });
  });

  it('stores the weekly plan with the settings, and keeps it when an older app omits it', async () => {
    const a = await createUser();
    const weeklyPlan = { ...EMPTY_PLAN, mon: { title: 'Upper', items: [{ exerciseId: 'e1', sets: 3, reps: '8–12' }] } };
    const [saved] = await applyPush(a.id, [mut('settings', 'settings', { defaultUnit: 'kg', weeklyPlan })]);
    expect(saved!.status).toBe('applied');
    await applyPush(a.id, [mut('settings', 'settings', { defaultUnit: 'lb' })]);
    expect((await pullChanges(a.id, 0n)).user).toMatchObject({ defaultUnit: 'lb', weeklyPlan });

    const planTemplates = [{ id: randomUUID(), name: 'Travel week', days: weeklyPlan }];
    await applyPush(a.id, [mut('settings', 'settings', { defaultUnit: 'lb', planTemplates })]);
    await applyPush(a.id, [mut('settings', 'settings', { defaultUnit: 'lb', weeklyPlan: EMPTY_PLAN })]);
    expect((await pullChanges(a.id, 0n)).user).toMatchObject({ weeklyPlan: EMPTY_PLAN, planTemplates });
    const [unnamed] = await applyPush(a.id, [
      mut('settings', 'settings', { defaultUnit: 'lb', planTemplates: [{ ...planTemplates[0], name: ' ' }] }),
    ]);
    expect(unnamed!.status).toBe('rejected');

    const tooMany = { ...weeklyPlan, tue: { title: '', items: Array(21).fill(weeklyPlan.mon.items[0]) } };
    const [bad] = await applyPush(a.id, [mut('settings', 'settings', { defaultUnit: 'lb', weeklyPlan: tooMany })]);
    expect(bad!.status).toBe('rejected');
  });

  it("never reads or changes another user's data", async () => {
    const a = await createUser('A');
    const b = await createUser('B');
    const ids = await logWorkout(a.id);

    const results = await applyPush(b.id, [
      // Overwrite A's rows by id.
      mut('set', ids.set, set(ids.we, 0, 999, 1), { baseVersion: 1 }),
      mut('workout', ids.workout, workout(), { baseVersion: 1 }),
      // Attach new rows to A's parents.
      mut('set', randomUUID(), set(ids.we, 1, 999, 1)),
      mut('workoutExercise', randomUUID(), { workoutId: ids.workout, exerciseId: ids.exercise, position: 1, notes: null }),
      // Delete A's rows.
      mut('set', ids.set, undefined, { op: 'delete' }),
      mut('workout', ids.workout, undefined, { op: 'delete' }),
      mut('exercise', ids.exercise, undefined, { op: 'delete' }),
    ]);
    expect(results.slice(0, 4).map((r) => r.status)).toEqual(['rejected', 'rejected', 'rejected', 'rejected']);
    // Same answer as for an id that doesn't exist; nothing about A's row leaks.
    for (const r of results) expect(r.row ?? null).toBeNull();

    const aRows = await pullAll(a.id);
    expect(aRows.sets).toMatchObject([{ id: ids.set, weight: 135, version: 1, deletedAt: null }]);
    expect(aRows.workouts).toMatchObject([{ id: ids.workout, version: 1, deletedAt: null }]);
    expect(aRows.exercises).toMatchObject([{ id: ids.exercise, deletedAt: null }]);

    const bRows = await pullAll(b.id);
    expect([...bRows.exercises, ...bRows.workouts, ...bRows.workoutExercises, ...bRows.sets]).toEqual([]);

    // Mutation ids are per user: B reusing A's mutation id doesn't get A's result.
    const aMutation = mut('settings', 'settings', { defaultUnit: 'kg' });
    await applyPush(a.id, [aMutation]);
    const bSame = await applyPush(b.id, [{ ...aMutation, data: { defaultUnit: 'lb' } }]);
    expect(bSame[0]).toMatchObject({ status: 'applied', row: { defaultUnit: 'lb' } });
  });

  it('pages through changes without skipping or repeating rows', async () => {
    const a = await createUser();
    for (let i = 0; i < 3; i++) await logWorkout(a.id);
    // An update moves a row to the end of the change order.
    const [first] = await prisma.workout.findMany({ where: { userId: a.id }, orderBy: { seq: 'asc' }, take: 1 });
    await applyPush(a.id, [mut('workout', first!.id, { ...workout(), notes: 'edited' }, { baseVersion: 1 })]);

    const all = await pullAll(a.id, 0n, 2);
    const ids = [...all.exercises, ...all.workouts, ...all.workoutExercises, ...all.sets].map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(all.workouts).toHaveLength(3);
    expect(all.sets).toHaveLength(3);
    expect(all.workouts.find((w) => w.id === first!.id)?.notes).toBe('edited');
  });

  it('moves a plan from the old user columns into plan rows on the next sync', async () => {
    const a = await createUser();
    const weeklyPlan = {
      ...EMPTY_PLAN,
      mon: { title: 'Upper', items: [{ exerciseId: 'e1', sets: 3, reps: '8–12' }] },
      fri: { title: 'Core', items: [{ exerciseId: 'e2', sets: 2, reps: '45 s' }] },
    };
    const templateId = randomUUID();
    await prisma.user.update({
      where: { id: a.id },
      data: { weeklyPlan, planTemplates: [{ id: templateId, name: 'Travel', days: weeklyPlan }, { id: 't2', name: 'Old', days: EMPTY_PLAN }] },
    });

    const rows = await pullAll(a.id);
    const active = rows.plans.find((p) => p.active)!;
    expect(active).toMatchObject({ name: 'My plan', mode: 'weekdays' });
    expect(active.days.map((d) => d.weekday)).toEqual(['mon', 'fri']);
    expect(active.days[0]!.items[0]).toMatchObject({ exerciseId: 'e1', repMin: 8, repMax: 12 });
    expect(active.days[1]!.items[0]).toMatchObject({ exerciseId: 'e2', repMin: null, durationSec: 45 });
    expect(rows.plans.filter((p) => !p.active).map((p) => p.name)).toEqual(['Travel', 'Old']);
    expect(rows.plans.find((p) => p.name === 'Travel')!.id).toBe(templateId);

    // The columns are cleared, the view an older app reads is unchanged, and a second sync does nothing.
    const user = await prisma.user.findUniqueOrThrow({ where: { id: a.id } });
    expect(user.weeklyPlan).toBeNull();
    expect(user.planTemplates).toBeNull();
    const again = await pullChanges(a.id, 0n);
    expect(again.plans).toHaveLength(3);
    expect(again.user.weeklyPlan).toEqual(weeklyPlan);
    expect(again.user.planTemplates.map((t) => t.name)).toEqual(['Travel', 'Old']);
  });

  it('keeps an older app working: its settings change edits the plan rows', async () => {
    const a = await createUser();
    const week = { ...EMPTY_PLAN, tue: { title: 'Lower', items: [{ exerciseId: 'e1', sets: 4, reps: '6–8' }] } };
    await applyPush(a.id, [mut('settings', 'settings', { defaultUnit: 'kg', weeklyPlan: week })]);
    const [first] = (await pullAll(a.id)).plans;
    await applyPush(a.id, [mut('settings', 'settings', { defaultUnit: 'kg', weeklyPlan: { ...week, tue: { ...week.tue, title: 'Legs' } } })]);
    const [second] = (await pullAll(a.id)).plans;
    // Same plan, same day and item ids: workouts pointing at them stay attached.
    expect(second!.id).toBe(first!.id);
    expect(second!.days[0]).toMatchObject({ id: first!.days[0]!.id, title: 'Legs' });
    expect(second!.days[0]!.items[0]!.id).toBe(first!.days[0]!.items[0]!.id);
  });

  it('syncs plans, with one active at a time', async () => {
    const a = await createUser();
    const one = randomUUID();
    const two = randomUUID();
    const day = { id: randomUUID(), weekday: 'mon', title: 'Upper', items: [planItem('e1')] };
    await applyPush(a.id, [mut('plan', one, plan('Bulk', true, [day]))]);
    const [made] = await applyPush(a.id, [mut('plan', two, plan('Cut', true))]);
    expect(made).toMatchObject({ status: 'applied', row: { id: two, active: true } });
    const rows = await pullAll(a.id);
    expect(rows.plans.find((p) => p.id === one)).toMatchObject({ active: false, version: 2 });
    expect((await pullChanges(a.id, 0n)).user.weeklyPlan.mon.items).toEqual([]);

    const broken = await applyPush(a.id, [
      mut('plan', randomUUID(), plan('Bad', false, [{ ...day, items: [planItem('e1', { repMin: 12, repMax: 8 })] }])),
      mut('plan', randomUUID(), plan('Twins', false, [day, { ...day, id: randomUUID() }])),
    ]);
    expect(broken.map((r) => r.status)).toEqual(['rejected', 'rejected']);

    await applyPush(a.id, [mut('plan', one, null, { op: 'delete', baseVersion: 2 })]);
    expect((await pullAll(a.id)).plans.find((p) => p.id === one)?.deletedAt).not.toBeNull();
  });

  it('links a workout to its plan day, and drops a plan that isn’t the user’s', async () => {
    const a = await createUser();
    const b = await createUser();
    const planId = randomUUID();
    const dayId = randomUUID();
    await applyPush(a.id, [mut('plan', planId, plan('Mine', true, [{ id: dayId, weekday: 'mon', title: '', items: [] }]))]);
    const mine = randomUUID();
    const theirs = randomUUID();
    const [linked] = await applyPush(a.id, [mut('workout', mine, { ...workout(), planId, planDayId: dayId })]);
    expect(linked!.row).toMatchObject({ planId, planDayId: dayId });
    const [dropped] = await applyPush(b.id, [mut('workout', theirs, { ...workout(), planId, planDayId: dayId })]);
    expect(dropped!.row).toMatchObject({ planId: null, planDayId: null });
    // An older app doesn't send the plan; editing the workout keeps it.
    const [edited] = await applyPush(a.id, [mut('workout', mine, { ...workout(), notes: 'x' }, { baseVersion: 1 })]);
    expect(edited!.row).toMatchObject({ notes: 'x', planId, planDayId: dayId });
  });

  it('syncs goals, weigh-ins and day swaps', async () => {
    const a = await createUser();
    const b = await createUser();
    const [ex] = await applyPush(a.id, [mut('exercise', randomUUID(), exercise('Bench'))]);
    const exerciseId = (ex!.row as { id: string }).id;
    const goal = {
      kind: 'lift',
      exerciseId,
      muscleGroup: null,
      startValue: 40,
      targetValue: 60,
      unit: 'kg',
      startDate: '2026-10-26T00:00:00.000Z',
      pace: 'steady',
      ratePerWeek: 1.25,
      status: 'active',
    };
    const goalId = randomUUID();
    const results = await applyPush(a.id, [
      mut('goal', goalId, goal),
      mut('goal', randomUUID(), { ...goal, exerciseId: null }),
      mut('goal', randomUUID(), { ...goal, kind: 'volume', exerciseId: null, unit: 'sets' }),
      mut('bodyweight', randomUUID(), { measuredAt: '2026-12-01T07:00:00.000Z', weight: 59.2, unit: 'kg' }),
      mut('dayOverride', randomUUID(), { day: '2026-12-03', kind: 'borrow', planDayId: 'd1' }),
      mut('dayOverride', randomUUID(), { day: '2026-12-04', kind: 'trade', planDayId: null }),
    ]);
    expect(results.map((r) => r.status)).toEqual(['applied', 'rejected', 'rejected', 'applied', 'applied', 'rejected']);
    const [stolen] = await applyPush(b.id, [mut('goal', randomUUID(), goal)]);
    expect(stolen).toMatchObject({ status: 'rejected', error: 'Exercise not found' });

    const rows = await pullAll(a.id);
    expect(rows.goals).toMatchObject([{ id: goalId, kind: 'lift', ratePerWeek: 1.25 }]);
    expect(rows.bodyweights).toMatchObject([{ weight: 59.2, unit: 'kg' }]);
    expect(rows.dayOverrides).toMatchObject([{ day: '2026-12-03', kind: 'borrow', planDayId: 'd1' }]);
    expect((await pullAll(b.id)).goals).toEqual([]);

    await applyPush(a.id, [mut('goal', goalId, null, { op: 'delete', baseVersion: 1 })]);
    expect((await pullAll(a.id)).goals[0]!.deletedAt).not.toBeNull();
  });
});
