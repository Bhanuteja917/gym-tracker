import "server-only";
import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { Pool } from "pg";

// Better Auth owns sign-in and the auth tables. Go routes read its session
// cookie directly (see internal/auth), so both sides share BETTER_AUTH_SECRET.
// Neon URLs carry sslmode=require, which pg already treats as verify-full and
// warns about on every connection. Asking for verify-full keeps the same check
// without the warning.
const connectionString = process.env.DATABASE_URL?.replace(
  /sslmode=(prefer|require|verify-ca)\b/,
  "sslmode=verify-full",
);

export const auth = betterAuth({
  database: new Pool({ connectionString, max: 3 }),
  emailAndPassword: { enabled: true },
  plugins: [nextCookies()],
});
