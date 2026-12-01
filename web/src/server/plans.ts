import 'server-only';

import { createHash } from 'node:crypto';

import { toPlan, toTemplates, type UserTemplate, type WeeklyPlan } from '@/lib/plan';
import { daysToWeekly, planDaysSchema, type PlanDocDay, weeklyToDays } from '@/lib/plan-doc';

import { Prisma } from '../generated/prisma/client';

type Tx = Prisma.TransactionClient;

export const ACTIVE_PLAN_NAME = 'My plan';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The plan id for a template from the old JSON. Template ids made by the app
 * are UUIDs and are kept, so a device's copy and the server's agree; anything
 * else gets a UUID derived from user and id, the same every time.
 */
async function planIdFor(tx: Tx, userId: string, templateId: string): Promise<string> {
  if (UUID.test(templateId)) {
    const owner = await tx.plan.findUnique({ where: { id: templateId }, select: { userId: true } });
    if (!owner || owner.userId === userId) return templateId;
  }
  const hex = createHash('sha256').update(`${userId}:${templateId}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** Days stored on a plan row; anything invalid (hand-edited data) reads as no days. */
export function storedDays(raw: unknown): PlanDocDay[] {
  const parsed = planDaysSchema.safeParse(raw);
  return parsed.success ? parsed.data : [];
}

const liveActive = (tx: Tx, userId: string) =>
  tx.plan.findFirst({ where: { userId, active: true, deletedAt: null }, orderBy: { updatedAt: 'desc' } });

/** Replaces the active plan's days from a weekday view, creating the plan if there is none. */
async function saveWeekly(tx: Tx, userId: string, week: WeeklyPlan): Promise<void> {
  const active = await liveActive(tx, userId);
  const days = weeklyToDays(week, active ? storedDays(active.days) : []);
  if (active) await tx.plan.update({ where: { id: active.id }, data: { days } });
  else await tx.plan.create({ data: { userId, name: ACTIVE_PLAN_NAME, active: true, mode: 'weekdays', days } });
}

/** Makes the inactive plans match a template list: same ids, names and days; others are deleted. */
async function saveTemplates(tx: Tx, userId: string, templates: readonly UserTemplate[]): Promise<void> {
  const keep = new Set<string>();
  for (const t of templates) {
    const id = await planIdFor(tx, userId, t.id);
    keep.add(id);
    const existing = await tx.plan.findUnique({ where: { id } });
    const days = weeklyToDays(t.days, existing ? storedDays(existing.days) : []);
    if (existing) {
      await tx.plan.update({ where: { id }, data: { name: t.name, days, active: false, deletedAt: null } });
    } else {
      await tx.plan.create({ data: { id, userId, name: t.name, active: false, mode: 'weekdays', days } });
    }
  }
  await tx.plan.updateMany({
    where: { userId, active: false, deletedAt: null, id: { notIn: [...keep] } },
    data: { deletedAt: new Date() },
  });
}

/**
 * Moves a user's plan out of the old JSON columns into plan rows, once, then
 * clears the columns. Runs at the start of every sync under the user's lock,
 * so it reuses the tested converters instead of parsing JSON in SQL.
 */
export async function ensurePlans(tx: Tx, userId: string): Promise<void> {
  const user = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { weeklyPlan: true, planTemplates: true } });
  if (user.weeklyPlan === null && user.planTemplates === null) return;
  if (user.weeklyPlan !== null && !(await liveActive(tx, userId))) await saveWeekly(tx, userId, toPlan(user.weeklyPlan));
  if (user.planTemplates !== null) {
    const have = await tx.plan.count({ where: { userId, active: false, deletedAt: null } });
    if (have === 0) await saveTemplates(tx, userId, toTemplates(user.planTemplates));
  }
  await tx.user.update({ where: { id: userId }, data: { weeklyPlan: Prisma.DbNull, planTemplates: Prisma.DbNull } });
}

/**
 * Saves the plan fields of a settings change from an app version that still
 * sends them (sync protocol 1): the week into the active plan, the template
 * list into the inactive ones.
 */
export async function applyLegacyPlanSettings(
  tx: Tx,
  userId: string,
  data: { weeklyPlan?: WeeklyPlan; planTemplates?: UserTemplate[] },
): Promise<void> {
  if (data.weeklyPlan) await saveWeekly(tx, userId, data.weeklyPlan);
  if (data.planTemplates) await saveTemplates(tx, userId, data.planTemplates);
}

/** The plan as the old settings fields, for app versions that read it there. */
export async function legacyPlanView(
  tx: Tx,
  userId: string,
): Promise<{ weeklyPlan: WeeklyPlan; planTemplates: UserTemplate[] }> {
  const plans = await tx.plan.findMany({ where: { userId, deletedAt: null }, orderBy: { createdAt: 'asc' } });
  const active = plans.filter((p) => p.active).sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())[0];
  return {
    weeklyPlan: toPlan(active ? daysToWeekly(storedDays(active.days)) : null),
    planTemplates: toTemplates(
      plans.filter((p) => !p.active).map((p) => ({ id: p.id, name: p.name, days: daysToWeekly(storedDays(p.days)) })),
    ),
  };
}
