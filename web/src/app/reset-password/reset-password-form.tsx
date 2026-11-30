'use client';

import { useEffect, useId, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { authClient } from '@/lib/auth-client';

const MIN_PASSWORD = 10;

export function ResetPasswordForm() {
  const id = useId();
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the token is only known in the browser
    setToken(params.get('error') ? null : params.get('token'));
  }, []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!token) return;
    if (password.length < MIN_PASSWORD) return setError(`Use at least ${MIN_PASSWORD} characters.`);
    setError(null);
    setPending(true);
    const { error } = await authClient.resetPassword({
      newPassword: password,
      token,
    });
    setPending(false);
    if (error) {
      setError(
        error.code === 'INVALID_TOKEN'
          ? 'This link has expired or was already used. Ask for a new one from the sign-in page.'
          : error.message || 'Something went wrong. Try again.',
      );
      return;
    }
    setDone(true);
  }

  if (token === undefined) return null;
  if (done || token === null) {
    return (
      <div className="bg-card space-y-3 rounded-[20px] border p-5 text-center">
        <p className="text-muted-foreground text-sm">
          {done
            ? 'Your password is changed. You’ve been signed out everywhere; sign in with the new password.'
            : 'This link has expired or was already used. Ask for a new one from the sign-in page.'}
        </p>
        <Button asChild className="font-heading h-12 w-full rounded-[14px] text-base font-bold">
          <a href="/sign-in">Go to sign in</a>
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-password`}>New password</Label>
        <Input
          id={`${id}-password`}
          type="password"
          autoComplete="new-password"
          required
          minLength={MIN_PASSWORD}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="h-11"
        />
        <p className="text-muted-foreground text-xs">At least {MIN_PASSWORD} characters.</p>
      </div>
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
      <Button
        type="submit"
        size="lg"
        className="font-heading h-12 w-full rounded-[14px] text-base font-bold"
        disabled={pending}
      >
        {pending && <Spinner />} Save new password
      </Button>
    </form>
  );
}
