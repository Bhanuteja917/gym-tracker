import 'server-only';

/**
 * Who may use the app. The first `userCap` accounts are let in when they sign
 * up; after that, new accounts are waitlisted until an admin admits them.
 * Admins (ADMIN_EMAILS) are always let in and manage the waitlist from the app.
 *
 * With email on (src/server/email.ts), only confirmed accounts count: a burst of
 * fake sign-ups that never confirm can't use up the free places.
 */
import { prisma } from './db';
import { admittedEmail, emailEnabled, sendEmail } from './email';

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

/** Accounts that count against the cap (and, with email on, that confirmed their email). */
const counted = emailEnabled ? { emailVerified: true } : {};

function countActive(exceptUserId?: string): Promise<number> {
  return prisma.user.count({
    where: {
      status: 'active',
      ...counted,
      ...(exceptUserId && { id: { not: exceptUserId } }),
    },
  });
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
  const room = cap - (await countActive());
  if (room <= 0) return 0;
  const next = await prisma.user.findMany({
    where: { status: 'waitlisted', ...counted },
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
  const [cap, active] = await Promise.all([getUserCap(), countActive()]);
  return active < cap ? 'active' : 'waitlisted';
}

/**
 * With email on, an account let in at sign-up only takes its place when it
 * confirms its email. If the cap filled up in between, it joins the waitlist.
 */
export async function settleAfterEmailConfirmed(userId: string): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { status: true, email: true },
  });
  if (!user || user.status !== 'active' || isAdminEmail(user.email)) return;
  const [cap, others] = await Promise.all([getUserCap(), countActive(userId)]);
  if (others >= cap)
    await prisma.user.update({
      where: { id: userId },
      data: { status: 'waitlisted' },
    });
}

/** The user's status and, when waitlisted, their place in line (1 = next). */
export async function accessFor(userId: string): Promise<{ status: UserStatus; position: number | null }> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { status: true, createdAt: true },
  });
  if (!user || user.status !== 'waitlisted') return { status: 'active', position: null };
  const ahead = await prisma.user.count({
    where: {
      status: 'waitlisted',
      ...counted,
      createdAt: { lt: user.createdAt },
    },
  });
  return { status: 'waitlisted', position: ahead + 1 };
}

/** Lets in the given waitlisted accounts and emails them. Returns how many were let in. */
export async function admitUsers(ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;
  const waiting = await prisma.user.findMany({
    where: { id: { in: ids }, status: 'waitlisted' },
    select: { id: true, email: true },
  });
  if (waiting.length === 0) return 0;
  const { count } = await prisma.user.updateMany({
    where: { id: { in: waiting.map((u) => u.id) }, status: 'waitlisted' },
    data: { status: 'active', admittedAt: new Date() },
  });
  await Promise.all(waiting.map((u) => sendEmail(admittedEmail(u.email))));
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
    countActive(),
    // With email on, accounts that never confirmed aren't listed: they can't sign in anyway.
    prisma.user.findMany({
      where: { status: 'waitlisted', ...counted },
      orderBy: { createdAt: 'asc' },
      take: 500,
      select: { id: true, name: true, email: true, createdAt: true },
    }),
  ]);
  return {
    cap,
    active,
    waiting: waiting.map((u) => ({
      ...u,
      createdAt: u.createdAt.toISOString(),
    })),
  };
}
