'use client';

import { ChevronRight, Users } from 'lucide-react';
import { useEffect, useState } from 'react';

import { AppLink } from '@/local/router';

/** For admins only: a link to the waitlist with a count. Hidden for everyone else and when offline. */
export function AdminLink() {
  const [summary, setSummary] = useState<{ waiting: number; active: number; cap: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/admin/waitlist', { cache: 'no-store', credentials: 'same-origin' })
      .then(async (response) => {
        if (!response.ok || cancelled) return;
        const data = (await response.json()) as { waiting: unknown[]; active: number; cap: number };
        if (!cancelled) setSummary({ waiting: data.waiting.length, active: data.active, cap: data.cap });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  if (!summary) return null;
  return (
    <AppLink href="/admin" className="bg-card flex items-center gap-3 rounded-xl border p-4">
      <Users className="text-primary size-5" />
      <div className="min-w-0 flex-1">
        <div className="font-semibold">Waitlist</div>
        <div className="text-muted-foreground text-sm">
          {summary.waiting} waiting · {summary.active} of {summary.cap} members
        </div>
      </div>
      <ChevronRight className="text-muted-foreground size-5" />
    </AppLink>
  );
}
