'use client';

import { useState, useTransition } from 'react';
import { toast } from 'sonner';

import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import type { LocalPlan } from '@/local/db';
import { clearDayOverride, setDayOverride } from '@/local/mutations';
import { useLocal } from '@/local/provider';
import type { DayKey } from '@/lib/dot-grid';
import { WEEKDAY_LABELS, type Weekday } from '@/lib/plan';
import type { PlanDocDay } from '@/lib/plan-doc';
import { swapCandidates } from '@/lib/today';
import { cn } from '@/lib/utils';

/**
 * "Train a different day": do another plan day today, just once ("borrow") or
 * by trading the two days this week ("trade"). The plan itself doesn't change.
 */
export function SwapDaySheet({
  open,
  onOpenChange,
  plan,
  date,
  weekday,
  current,
  swapped,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan: LocalPlan;
  date: DayKey;
  weekday: Weekday;
  /** Today's day, if it's a training day. */
  current: PlanDocDay | null;
  /** Today was already swapped: offer going back to the plan. */
  swapped: boolean;
}) {
  const { mutate } = useLocal();
  const candidates = swapCandidates(plan, weekday, current?.id);
  const [picked, setPicked] = useState<string | null>(null);
  const [mode, setMode] = useState<'borrow' | 'trade'>('borrow');
  const [pending, startTransition] = useTransition();
  const choice = candidates.find((d) => d.id === picked) ?? candidates[0];
  const canTrade = plan.mode === 'weekdays' && current !== null && choice?.weekday != null;
  const tradeMode = canTrade ? mode : 'borrow';
  const dayLabel = (d: PlanDocDay) => (d.weekday ? WEEKDAY_LABELS[d.weekday] : 'Next up');
  const name = (d: PlanDocDay) => d.title || `${d.items.length} exercises`;

  function run(fn: Parameters<typeof mutate>[0]) {
    startTransition(async () => {
      const result = await mutate(fn);
      if (!result.ok) return void toast.error(result.error);
      onOpenChange(false);
    });
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="bg-background max-h-[88dvh] gap-4 rounded-t-[28px] px-5 pb-[calc(env(safe-area-inset-bottom)+1.5rem)]"
      >
        <SheetHeader className="p-0 pt-6 text-left">
          <SheetTitle className="title-xl text-[34px]">Train a different day</SheetTitle>
          <SheetDescription>
            {current ? `Today is ${name(current)}. Pick what you’d rather do.` : 'Today is a rest day. Pick a day to do.'}
          </SheetDescription>
        </SheetHeader>

        {candidates.length === 0 ? (
          <p className="text-muted-foreground text-sm">Your plan has no other training days.</p>
        ) : (
          <ul className="-mx-1 space-y-2 overflow-y-auto px-1" aria-busy={pending}>
            {candidates.map((d) => {
              const on = d.id === choice?.id;
              return (
                <li key={d.id}>
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => setPicked(d.id)}
                    className={cn(
                      'flex min-h-15 w-full items-center gap-3 rounded-2xl border px-4 py-2.5 text-left',
                      on ? 'bg-ink text-ink-foreground border-ink' : 'bg-card',
                    )}
                  >
                    <span className="w-12 shrink-0 font-mono text-xs font-bold uppercase opacity-75">
                      {d.weekday ? d.weekday : '—'}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[17px] font-extrabold">{name(d)}</span>
                      <span className="block text-xs opacity-75">
                        {dayLabel(d)} · {d.items.length} exercises · {d.items.reduce((n, i) => n + i.sets, 0)} sets
                      </span>
                    </span>
                    {on && <span className="text-xs font-bold">Picked</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        {canTrade && (
          <div className="bg-secondary grid grid-cols-2 gap-1 rounded-[14px] p-1" role="group" aria-label="How to swap">
            {(['borrow', 'trade'] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={tradeMode === m}
                onClick={() => setMode(m)}
                className={cn(
                  'h-10 rounded-[10px] text-sm font-bold',
                  tradeMode === m ? 'bg-card' : 'text-muted-foreground',
                )}
              >
                {m === 'borrow' ? 'Just today' : 'Trade the two days'}
              </button>
            ))}
          </div>
        )}
        {choice && (
          <p className="text-muted-foreground min-h-9 text-[13px] leading-snug">
            {tradeMode === 'trade'
              ? `This week only: ${name(choice)} today, ${current ? name(current) : 'today’s workout'} on ${dayLabel(choice).toLowerCase()}. Next week goes back to normal.`
              : `You do ${name(choice)} now. Your plan stays the same${current ? `, and ${name(current)} waits for next time` : ''}.`}
          </p>
        )}

        <div className="flex flex-col gap-2">
          {choice && (
            <button
              type="button"
              disabled={pending}
              onClick={() => run((db) => setDayOverride(db, date, tradeMode, choice.id))}
              className="bg-primary text-primary-foreground font-heading h-14 rounded-[18px] text-[19px] font-extrabold uppercase [font-stretch:85%] disabled:opacity-60"
            >
              Do {name(choice)} today
            </button>
          )}
          {swapped && (
            <button
              type="button"
              disabled={pending}
              onClick={() => run((db) => clearDayOverride(db, date))}
              className="bg-card h-12 rounded-[14px] border font-bold"
            >
              Back to the plan
            </button>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
