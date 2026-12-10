import "server-only";
import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { Pool } from "pg";

// Better Auth owns sign-in and the auth tables. Go routes read its session
// cookie directly (see internal/auth), so both sides share BETTER_AUTH_SECRET.
export const auth = betterAuth({
  database: new Pool({ connectionString: process.env.DATABASE_URL, max: 3 }),
  emailAndPassword: { enabled: true },
  plugins: [nextCookies()],
});
