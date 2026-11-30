import 'server-only';

/**
 * Who may use the app. The first `userCap` accounts are let in when they sign
 * up; after that, new accounts are waitlisted until an admin admits them.
 * Admins (ADMIN_EMAILS) are always let in and manage the waitlist from the app.
 */
import { prisma } from './db';

export type UserStatus = 'active' | 'waitlisted';

export const DEFAULT_USER_CAP = 100;
export const MAX_USER_CAP = 100_000;
const CAP_KEY = 'userCap';

const adminEmails = (process.env.ADMIN_EMAILS ?? '')
  .split(',')
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);

export function isAdminEmail(email: string): boolean {
  return adminEmails.includes(email.toLowerCase());
}

/** How many active accounts are let in without an admin: set in the app, else USER_CAP, else 100. */
export async function getUserCap(): Promise<number> {
  const row = await prisma.appConfig.findUnique({ where: { key: CAP_KEY } });
  const fromEnv = Number(process.env.USER_CAP);
  const value = row ? Number(row.value) : Number.isInteger(fromEnv) && fromEnv >= 0 ? fromEnv : DEFAULT_USER_CAP;
  return Number.isInteger(value) && value >= 0 ? value : DEFAULT_USER_CAP;
}

/**
 * Sets the cap, then lets in the longest-waiting accounts up to it.
 * Returns how many were admitted.
 */
export async function setUserCap(cap: number): Promise<number> {
  await prisma.appConfig.upsert({
    where: { key: CAP_KEY },
    create: { key: CAP_KEY, value: String(cap) },
    update: { value: String(cap) },
  });
  const active = await prisma.user.count({ where: { status: 'active' } });
  const room = cap - active;
  if (room <= 0) return 0;
  const next = await prisma.user.findMany({
    where: { status: 'waitlisted' },
    orderBy: { createdAt: 'asc' },
    take: room,
    select: { id: true },
  });
  return admitUsers(next.map((u) => u.id));
}

/**
 * The status a new account starts with. Concurrent sign-ups at the very edge of
 * the cap can each see room and both get in; the cap is a soft limit.
 */
export async function statusForNewUser(email: string): Promise<UserStatus> {
  if (isAdminEmail(email)) return 'active';
  const [cap, active] = await Promise.all([getUserCap(), prisma.user.count({ where: { status: 'active' } })]);
  return active < cap ? 'active' : 'waitlisted';
}

/** The user's status and, when waitlisted, their place in line (1 = next). */
export async function accessFor(userId: string): Promise<{ status: UserStatus; position: number | null }> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { status: true, createdAt: true } });
  if (!user || user.status !== 'waitlisted') return { status: 'active', position: null };
  const ahead = await prisma.user.count({ where: { status: 'waitlisted', createdAt: { lt: user.createdAt } } });
  return { status: 'waitlisted', position: ahead + 1 };
}

/** Lets in the given waitlisted accounts. Returns how many changed. */
export async function admitUsers(ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;
  const { count } = await prisma.user.updateMany({
    where: { id: { in: ids }, status: 'waitlisted' },
    data: { status: 'active', admittedAt: new Date() },
  });
  return count;
}

export type WaitlistOverview = {
  cap: number;
  active: number;
  waiting: { id: string; name: string; email: string; createdAt: string }[];
};

export async function waitlistOverview(): Promise<WaitlistOverview> {
  const [cap, active, waiting] = await Promise.all([
    getUserCap(),
    prisma.user.count({ where: { status: 'active' } }),
    prisma.user.findMany({
      where: { status: 'waitlisted' },
      orderBy: { createdAt: 'asc' },
      take: 500,
      select: { id: true, name: true, email: true, createdAt: true },
    }),
  ]);
  return { cap, active, waiting: waiting.map((u) => ({ ...u, createdAt: u.createdAt.toISOString() })) };
}
