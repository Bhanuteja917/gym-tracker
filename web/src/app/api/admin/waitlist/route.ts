import { z } from 'zod';

import { firstError } from '@/lib/validation';
import { admitUsers, isAdminEmail, MAX_USER_CAP, setUserCap, waitlistOverview } from '@/server/access';
import { auth } from '@/server/auth';
import { json } from '@/server/sync-http';

const actionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('admit'), ids: z.array(z.string().min(1).max(64)).min(1).max(500) }),
  z.object({ action: z.literal('setCap'), cap: z.number().int().min(0).max(MAX_USER_CAP) }),
]);

/** The signed-in admin, or an error response. Same-origin requests only. */
async function requireAdmin(request: Request) {
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return json({ error: 'Cross-site request refused' }, 403);
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) return json({ error: 'Sign in first' }, 401);
  if (!isAdminEmail(session.user.email)) return json({ error: 'Admins only' }, 403);
  return null;
}

/** The cap, how many accounts are active, and who's waiting (oldest first). */
export async function GET(request: Request) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  return json(await waitlistOverview());
}

/** `{action: "admit", ids}` lets people in; `{action: "setCap", cap}` changes the cap and fills it. */
export async function POST(request: Request) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON' }, 400);
  }
  const parsed = actionSchema.safeParse(body);
  if (!parsed.success) return json({ error: firstError(parsed.error) }, 400);
  const admitted =
    parsed.data.action === 'admit' ? await admitUsers(parsed.data.ids) : await setUserCap(parsed.data.cap);
  return json({ admitted, ...(await waitlistOverview()) });
}
