'use client';

import { RefreshCw, UserCheck } from 'lucide-react';
import { useCallback, useEffect, useState, useTransition } from 'react';
import { toast } from 'sonner';

import { ListSkeleton } from '@/components/list-skeleton';
import { LocalTime } from '@/components/local-time';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';

type Overview = {
  cap: number;
  active: number;
  waiting: { id: string; name: string; email: string; createdAt: string }[];
};

type Load = { status: 'loading' } | { status: 'denied' } | { status: 'error' } | { status: 'ready'; data: Overview };

async function request(init?: RequestInit): Promise<Response> {
  return fetch('/api/admin/waitlist', {
    cache: 'no-store',
    credentials: 'same-origin',
    ...init,
    headers: { 'Content-Type': 'application/json', ...init?.headers },
  });
}

/** The waitlist, for admins: who's waiting, letting them in, and the user cap. Needs a connection. */
export function AdminScreen() {
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [cap, setCap] = useState('');
  const [pending, startTransition] = useTransition();

  const refresh = useCallback(async () => {
    try {
      const response = await request();
      if (response.status === 403 || response.status === 401) return setLoad({ status: 'denied' });
      if (!response.ok) return setLoad({ status: 'error' });
      const data = (await response.json()) as Overview;
      setLoad({ status: 'ready', data });
      setCap(String(data.cap));
    } catch {
      setLoad({ status: 'error' });
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads from the server on open
    void refresh();
  }, [refresh]);

  function send(body: { action: 'admit'; ids: string[] } | { action: 'setCap'; cap: number }) {
    startTransition(async () => {
      try {
        const response = await request({ method: 'POST', body: JSON.stringify(body) });
        const result = (await response.json()) as Overview & { admitted: number; error?: string };
        if (!response.ok) return void toast.error(result.error ?? 'That didn’t work');
        setLoad({ status: 'ready', data: result });
        setCap(String(result.cap));
        if (result.admitted > 0) toast.success(`Let in ${result.admitted} ${result.admitted === 1 ? 'person' : 'people'}`);
        else if (body.action === 'setCap') toast.success('Cap saved');
      } catch {
        toast.error('No connection. Try again.');
      }
    });
  }

  if (load.status === 'loading') {
    return (
      <>
        <PageHeader title="Waitlist" />
        <ListSkeleton rows={3} />
      </>
    );
  }
  if (load.status !== 'ready') {
    return (
      <>
        <PageHeader title="Waitlist" />
        <p className="text-muted-foreground text-sm">
          {load.status === 'denied' ? 'Only admins can see the waitlist.' : 'Couldn’t load the waitlist. Check your connection.'}
        </p>
        {load.status === 'error' && (
          <Button className="mt-4" onClick={() => void refresh()}>
            <RefreshCw /> Try again
          </Button>
        )}
      </>
    );
  }

  const { data } = load;
  const capNumber = Number(cap);
  const capValid = cap.trim() !== '' && Number.isInteger(capNumber) && capNumber >= 0;

  return (
    <>
      <PageHeader
        title="Waitlist"
        subtitle={`${data.waiting.length} waiting`}
        actions={
          <Button variant="ghost" size="icon" aria-label="Refresh" onClick={() => void refresh()} disabled={pending}>
            <RefreshCw />
          </Button>
        }
      />
      <div className="space-y-6">
        <section className="bg-card space-y-4 rounded-[20px] border p-[18px]">
          <div className="flex items-baseline justify-between">
            <h2 className="text-lg font-bold">Members</h2>
            <span className="font-heading text-2xl font-bold tabular-nums">
              {data.active}
              <span className="text-muted-foreground text-base font-medium"> / {data.cap}</span>
            </span>
          </div>
          <div className="bg-border h-2 overflow-hidden rounded-full">
            <div
              className="bg-primary h-full rounded-full"
              style={{ width: `${data.cap === 0 ? 100 : Math.min(100, (data.active / data.cap) * 100)}%` }}
            />
          </div>
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (capValid) send({ action: 'setCap', cap: capNumber });
            }}
          >
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="cap">Let in automatically up to</Label>
              <Input id="cap" inputMode="numeric" value={cap} onChange={(e) => setCap(e.target.value)} className="h-11" />
            </div>
            <Button type="submit" variant="secondary" className="h-11" disabled={!capValid || pending}>
              Save
            </Button>
          </form>
          <p className="text-muted-foreground text-xs">
            Raising the cap lets in the people who have waited longest, up to the new number.
          </p>
        </section>

        <section className="space-y-3">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-lg font-bold">Waiting</h2>
            {data.waiting.length > 0 && (
              <Button
                size="sm"
                disabled={pending}
                onClick={() => send({ action: 'admit', ids: data.waiting.slice(0, 10).map((u) => u.id) })}
              >
                {pending ? <Spinner /> : <UserCheck />} Let in next {Math.min(10, data.waiting.length)}
              </Button>
            )}
          </div>
          {data.waiting.length === 0 ? (
            <p className="text-muted-foreground text-sm">No one is waiting.</p>
          ) : (
            <ol className="bg-card divide-y rounded-[20px] border">
              {data.waiting.map((user, i) => (
                <li key={user.id} className="flex items-center gap-3 px-4 py-3">
                  <span className="text-muted-foreground w-6 text-sm tabular-nums">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{user.name}</div>
                    <div className="text-muted-foreground truncate text-xs">
                      {user.email} · <LocalTime date={new Date(user.createdAt)} format="dayTime" />
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={pending}
                    onClick={() => send({ action: 'admit', ids: [user.id] })}
                    aria-label={`Let in ${user.name}`}
                  >
                    Let in
                  </Button>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </>
  );
}
