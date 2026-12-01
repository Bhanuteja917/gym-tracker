import type { Metadata } from 'next';

import { Logo } from '@/components/logo';

import { ResetPasswordForm } from './reset-password-form';

export const metadata: Metadata = { title: 'Reset password' };

/** Where the "Reset your password" email lands (Better Auth adds ?token= or ?error=). */
export default function ResetPasswordPage() {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 px-6 pt-[env(safe-area-inset-top)] pb-[calc(env(safe-area-inset-bottom)+2rem)]">
      <div className="flex flex-col items-center gap-3 text-center">
        <Logo className="size-14" />
        <h1 className="text-3xl font-bold tracking-tight">Choose a new password</h1>
      </div>
      <ResetPasswordForm />
    </main>
  );
}
