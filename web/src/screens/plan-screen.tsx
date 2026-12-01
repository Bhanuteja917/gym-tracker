'use client';

import { ChevronRight, LayoutTemplate, Pencil, Plus } from 'lucide-react';

import { ListSkeleton } from '@/components/list-skeleton';
import { PlanTemplates } from '@/components/plan/plan-templates';
import { useLocalQuery } from '@/local/provider';
import { getActivePlan, getSettings, listExercises } from '@/local/queries';
import { AppLink } from '@/local/router';
import { WEEKDAY_LABELS, WEEKDAYS, weekdayOf } from '@/lib/plan';
import { cn } from '@/lib/utils';

/** The active plan: its days, a way to rework it or build a new one, and saved templates. */
export function PlanScreen() {
  const plan = useLocalQuery(getActivePlan, []);
  const settings = useLocalQuery(getSettings, []);
  const exercises = useLocalQuery(listExercises, []);
  const today = weekdayOf(new Date());

  if (plan === undefined || !settings || !exercises) return <ListSkeleton rows={6} className="mt-16" />;
  const byId = new Map(exercises.map((e) => [e.id, e]));
  const days = plan?.days.filter((d) => d.items.length > 0 || d.title) ?? [];
  const training = days.filter((d) => d.items.length > 0);
  const ordered = plan?.mode === 'weekdays' ? [...days].sort((a, b) => WEEKDAYS.indexOf(a.weekday!) - WEEKDAYS.indexOf(b.weekday!)) : days;

  const templatesButton = (
    <PlanTemplates
      trigger={
        <button type="button" className="bg-card flex h-12 items-center justify-center gap-2 rounded-2xl border px-4 text-[15px] font-bold">
          <LayoutTemplate className="size-4" /> Templates
        </button>
      }
    />
  );

  return (
    <div className="space-y-4 pt-4">
      <header className="flex items-center justify-between">
        <span className="text-muted-foreground font-mono text-[11px] font-bold tracking-wider">PLAN</span>
        <AppLink href="/plan/new" className="bg-ink text-ink-foreground flex h-10 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-bold">
          <Plus className="size-4" /> New plan
        </AppLink>
      </header>

      {training.length === 0 ? (
        <section className="space-y-3 pt-4">
          <h1 className="title-xl text-[46px]">Nothing on the whiteboard</h1>
          <p className="text-muted-foreground text-[15px] leading-snug">
            Pick how many days you can train and a split, then fill in each day. Takes about two minutes.
          </p>
          <AppLink
            href="/plan/new"
            className="bg-primary text-primary-foreground font-heading flex h-14 items-center justify-center rounded-[18px] text-[19px] font-extrabold uppercase [font-stretch:85%]"
          >
            Build my week
          </AppLink>
          <div className="grid">{templatesButton}</div>
        </section>
      ) : (
        <>
          <div className="space-y-1">
            <h1 className="title-xl text-[46px] break-words">{plan!.name}</h1>
            <p className="text-muted-foreground text-sm">
              {training.length} days a week · {plan!.mode === 'rolling' ? 'keeps the order if you miss a day' : 'fixed weekdays'}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <AppLink href={`/plan/new?id=${plan!.id}`} className="bg-card flex h-12 items-center justify-center gap-2 rounded-2xl border text-[15px] font-bold">
              <Pencil className="size-4" /> Edit plan
            </AppLink>
            {templatesButton}
          </div>
          <ol className="space-y-2">
            {ordered.map((d, i) => {
              const names = d.items.map((it) => byId.get(it.exerciseId)?.name).filter(Boolean);
              const isToday = plan!.mode === 'weekdays' && d.weekday === today;
              const href = plan!.mode === 'weekdays' && d.weekday ? `/plan/day?day=${d.weekday}` : `/plan/new?id=${plan!.id}`;
              return (
                <li key={d.id}>
                  <AppLink href={href} className={cn('bg-card flex items-center gap-3 rounded-2xl border p-4', isToday && 'border-primary border-2')}>
                    <span className="w-10 shrink-0 font-mono text-xs font-bold uppercase">
                      {plan!.mode === 'weekdays' && d.weekday ? d.weekday : `D${i + 1}`}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[17px] font-extrabold">
                        {d.title || `${d.items.length} exercises`}
                        {isToday && <span className="text-primary ml-2 text-xs font-bold">Today</span>}
                      </span>
                      <span className="text-muted-foreground block truncate text-[13px]">
                        {d.items.length === 0
                          ? 'Rest'
                          : `${d.items.length} exercises · ${d.items.reduce((n, it) => n + it.sets, 0)} sets · ${names.join(', ')}`}
                      </span>
                    </span>
                    <ChevronRight className="text-muted-foreground size-5 shrink-0" />
                  </AppLink>
                </li>
              );
            })}
          </ol>
          {plan!.mode === 'weekdays' && (
            <p className="text-muted-foreground text-xs">
              Rest days: {WEEKDAYS.filter((w) => !training.some((d) => d.weekday === w)).map((w) => WEEKDAY_LABELS[w]).join(', ') || 'none'}
            </p>
          )}
        </>
      )}

      {settings.planTemplates.length > 0 && (
        <section className="space-y-2 pt-2">
          <h2 className="text-lg">Saved plans</h2>
          <ul className="bg-card divide-y rounded-2xl border text-sm">
            {settings.planTemplates.map((t) => (
              <li key={t.id}>
                <AppLink href={`/plan/template?id=${t.id}`} className="active:bg-accent flex items-center justify-between gap-2 px-4 py-3">
                  <span className="truncate font-semibold">{t.name}</span>
                  <span className="text-muted-foreground flex shrink-0 items-center gap-1">
                    {WEEKDAYS.filter((d) => t.days[d].items.length > 0).length} days
                    <ChevronRight className="size-4" />
                  </span>
                </AppLink>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
