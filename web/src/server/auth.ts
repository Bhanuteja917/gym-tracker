import { passkey } from '@better-auth/passkey';
import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { nextCookies } from 'better-auth/next-js';

import { statusForNewUser } from './access';
import { prisma } from './db';

// Passkeys are tied to the site's domain; WebAuthn checks the page's origin against it.
const siteURL = process.env.BETTER_AUTH_URL ? new URL(process.env.BETTER_AUTH_URL) : null;

export const auth = betterAuth({
  appName: 'SetStack',
  database: prismaAdapter(prisma, { provider: 'postgresql' }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 10,
    // No email service is configured, so there's no verification or reset email.
    // Anyone can sign up; past the user cap they're waitlisted (databaseHooks below).
    autoSignIn: true,
  },
  session: {
    // Stay signed in on the phone: 60-day sessions, refreshed daily while used.
    expiresIn: 60 * 60 * 24 * 60,
    updateAge: 60 * 60 * 24,
    cookieCache: { enabled: true, maxAge: 5 * 60 },
  },
  rateLimit: {
    enabled: true,
    // Serverless instances don't share memory, so count requests in the database.
    storage: 'database',
  },
  user: {
    additionalFields: {
      defaultUnit: { type: 'string', required: false, defaultValue: 'lb', input: false },
      status: { type: 'string', required: false, defaultValue: 'active', input: false },
      admittedAt: { type: 'date', required: false, input: false },
    },
  },
  databaseHooks: {
    user: {
      create: {
        // The first accounts up to the cap get in; later ones wait for an admin.
        before: async (user) => ({ data: { ...user, status: await statusForNewUser(user.email) } }),
      },
    },
  },
  plugins: [
    // Face ID / Touch ID sign-in. A passkey is added from Settings by a signed-in
    // user, so it never creates an account.
    passkey({
      rpName: 'SetStack',
      ...(siteURL && { rpID: siteURL.hostname, origin: siteURL.origin }),
    }),
    nextCookies(), // must stay last
  ],
});

export type AuthSession = typeof auth.$Infer.Session;
