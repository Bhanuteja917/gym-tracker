'use server';

import { accessFor } from '@/server/access';
import { importExerciseLibrary } from '@/server/exercise-library';
import { getCurrentUser } from '@/server/session';

import { attempt, type ActionResult } from './result';

/** Adds the built-in exercise library to the user's exercises, skipping names they already have. */
export async function importExerciseLibraryAction() {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: 'Sign in again to add exercises' } satisfies ActionResult;
  if ((await accessFor(user.id)).status === 'waitlisted') {
    return { ok: false, error: 'You’re still on the waitlist' } satisfies ActionResult;
  }
  return attempt(() => importExerciseLibrary(user.id));
}
