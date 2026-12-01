'use client';

import { ArrowRight, Settings } from 'lucide-react';
import { useTransition } from 'react';
import { toast } from 'sonner';

import { AttendanceGrid } from '@/components/attendance-grid';
import { ListSkeleton } from '@/components/list-skeleton';
import { LocalTime } from '@/components/local-time';
import { Logo } from '@/components/logo';
import { WorkoutSummaryCard } from '@/components/workout-summary-card';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { startWorkout } from '@/local/mutations';
import { useLocal, useLocalQuery } from '@/local/provider';
import { getActivePlan, getInProgress, getSettings, listExercises, listFinishedWorkouts } from '@/local/queries';
import { AppLink, navigate } from '@/local/router';
import { dayName, formatTarget, WEEKDAY_LABELS, WEEKDAYS, weekdayOf, type WeeklyPlan, type Weekday } from '@/lib/plan';
import { dayForWeekday } from '@/lib/plan-doc';
import { cn } from '@/lib/utils';

export function HomeScreen() {
  const { mutate } = useLocal();
  const inProgress = useLocalQuery(getInProgress, []);
  const recent = useLocalQuery((db) => listFinishedWorkouts(db, 3), []);
  const settings = useLocalQuery(getSettings, []);
  const exercises = useLocalQuery(listExercises, []);
  const activePlan = useLocalQuery(getActivePlan, []);
  const [pending, startTransition] = useTransition();

  const now = new Date();
  const weekday = weekdayOf(now);
  const today = settings?.weeklyPlan[weekday];
  const byId = new Map((exercises ?? []).map((e) => [e.id, e]));
  const planned = today?.items.filter((i) => byId.has(i.exerciseId)) ?? [];
  const hasPlan = settings ? Object.values(settings.weeklyPlan).some((d) => d.items.length > 0) : false;

  function start(exerciseIds: string[] = []) {
    // A workout started from today's plan remembers which plan day it was.
    const planDay = exerciseIds.length > 0 && activePlan ? dayForWeekday(activePlan.days, weekday) : undefined;
    startTransition(async () => {
      const result = await mutate((db) =>
        startWorkout(db, new Date(), exerciseIds, planDay && activePlan ? { planId: activePlan.id, planDayId: planDay.id } : undefined),
      );
      if (result.ok) navigate(`/workout?id=${result.data}`);
      else toast.error(result.error);
    });
  }

  const title =
    settings === undefined ? 'Workout' : today && today.items.length > 0 ? today.title || 'Today' : hasPlan ? 'Rest' : 'Workout';
  const plannedSets = planned.reduce((n, i) => n + i.sets, 0);

  return (
    <>
      <header className="flex items-center justify-between pt-4 pb-5">
        <div className="flex items-center gap-2.5">
          <Logo className="size-7" />
          <span className="font-heading text-2xl font-extrabold tracking-wide uppercase">SetStack</span>
        </div>
        <AppLink
          href="/settings"
          aria-label="Settings"
          className="bg-card flex size-11 items-center justify-center rounded-full text-[15px] font-semibold"
        >
          <Settings className="size-5" />
        </AppLink>
      </header>
      <div className="mb-6 space-y-1.5">
        <p className="text-muted-foreground text-[13px] font-bold tracking-[0.12em] uppercase">
          {now.toLocaleDateString(undefined, { weekday: 'long' })} · Today
        </p>
        <h1
          className={cn(
            'font-heading leading-[0.85] font-black break-words uppercase',
            title.length > 8 ? 'text-[64px]' : 'text-[104px]',
          )}
        >
          {title}
        </h1>
        {planned.length > 0 && (
          <p className="text-muted-foreground text-[15px] font-medium">
            {planned.length} exercise{planned.length === 1 ? '' : 's'} · {plannedSets} sets ·{' '}
            <AppLink href={`/plan/day?day=${weekday}`} className="text-foreground font-semibold underline-offset-4 hover:underline">
              Edit
            </AppLink>
          </p>
        )}
      </div>
      {inProgress === undefined || recent === undefined || settings === undefined || exercises === undefined ? (
        <ListSkeleton rows={3} />
      ) : (
        <div className="space-y-6">
          {inProgress.length === 0 && planned.length > 0 && (
            <ol className="space-y-1.5" aria-label="Today’s exercises">
              {planned.map((item, i) => (
                <li
                  key={`${item.exerciseId}-${i}`}
                  className={cn(
                    'flex h-10 items-center justify-between gap-3 rounded-lg px-3.5',
                    i % 2 === 0 ? 'mr-6' : 'ml-6',
                    i === 0 ? 'bg-primary text-primary-foreground' : 'bg-card border',
                  )}
                >
                  <span className={cn('truncate text-[15px]', i === 0 ? 'font-bold' : 'font-semibold')}>
                    {byId.get(item.exerciseId)!.name}
                  </span>
                  <span className={cn('shrink-0 text-sm tabular-nums', i === 0 ? 'font-bold' : 'text-muted-foreground')}>
                    {formatTarget(item)}
                  </span>
                </li>
              ))}
            </ol>
          )}

          {hasPlan && <WeekStrip plan={settings.weeklyPlan} today={weekday} />}

          {inProgress.length > 0 ? (
            inProgress.map((w) => (
              <AppLink
                key={w.id}
                href={`/workout?id=${w.id}`}
                className="bg-primary text-primary-foreground flex items-center justify-between rounded-2xl px-5 py-4"
              >
                <span>
                  <span className="block text-xs font-bold tracking-[0.12em] uppercase">
                    In progress since <LocalTime date={w.startedAt} format={inProgress.length > 1 ? 'dayTime' : 'time'} />
                  </span>
                  <span className="font-heading block text-[28px] leading-tight font-extrabold uppercase">Continue</span>
                </span>
                <ArrowRight className="size-7" strokeWidth={2.6} />
              </AppLink>
            ))
          ) : (
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => start(planned.map((i) => i.exerciseId))}
                disabled={pending}
                className="bg-primary text-primary-foreground font-heading flex h-16 w-full items-center justify-between rounded-2xl px-[22px] text-[28px] font-extrabold tracking-wide uppercase disabled:opacity-60"
              >
                {planned.length > 0 ? `Start ${title}` : 'Start workout'}
                {pending ? <Spinner className="size-6" /> : <ArrowRight className="size-7" strokeWidth={2.6} />}
              </button>
              {planned.length > 0 ? (
                <Button variant="ghost" className="text-muted-foreground h-11 w-full" onClick={() => start()} disabled={pending}>
                  Start an empty workout instead
                </Button>
              ) : (
                <p className="text-muted-foreground pt-2 text-center text-sm">
                  {hasPlan ? (
                    'Today is a rest day in your plan.'
                  ) : (
                    <>
                      <AppLink href="/plan" className="underline">
                        Plan your week
                      </AppLink>{' '}
                      to start each day with its exercises.
                    </>
                  )}
                </p>
              )}
            </div>
          )}
          {inProgress.length > 1 && (
            <p className="text-muted-foreground text-sm">
              Workouts were started on more than one device. Finish the one you’re not using.
            </p>
          )}

          <AttendanceGrid />

          <section className="space-y-3">
            <div className="flex items-baseline justify-between">
              <h2 className="text-lg font-bold">Recent</h2>
              {recent.total > 0 && (
                <AppLink href="/history" className="text-primary text-sm font-medium">
                  See all
                </AppLink>
              )}
            </div>
            {recent.total === 0 ? (
              <p className="text-muted-foreground text-sm">No workouts yet. Start one to see it here.</p>
            ) : (
              recent.workouts.map((w) => <WorkoutSummaryCard key={w.id} workout={w} />)
            )}
          </section>
        </div>
      )}
    </>
  );
}

/** Monday–Sunday: today in orange, training days outlined, rest days a dot. */
function WeekStrip({ plan, today }: { plan: WeeklyPlan; today: Weekday }) {
  return (
    <section className="space-y-2">
      <h2 className="text-muted-foreground font-sans text-[13px] font-semibold">This week</h2>
      <ol className="grid grid-cols-7 gap-1.5" aria-label="This week’s plan">
        {WEEKDAYS.map((day) => {
          const rest = plan[day].items.length === 0;
          const isToday = day === today;
          return (
            <li key={day}>
              <AppLink
                href={`/plan/day?day=${day}`}
                aria-label={`${WEEKDAY_LABELS[day]}: ${dayName(plan[day])}`}
                aria-current={isToday ? 'date' : undefined}
                className="flex min-h-11 flex-col items-center gap-1"
              >
                <span
                  className={cn(
                    'flex h-6 w-full items-center justify-center rounded-md text-[10px] font-bold uppercase',
                    isToday ? 'bg-primary text-primary-foreground' : !rest && 'border-input border-[1.5px]',
                  )}
                >
                  {rest ? (
                    <span className="bg-input size-1.5 rounded-full" />
                  ) : (
                    <span className={cn('max-w-full truncate px-0.5', !isToday && 'text-muted-foreground')}>
                      {(plan[day].title || dayName(plan[day])).slice(0, 3)}
                    </span>
                  )}
                </span>
                <span className={cn('text-xs', isToday ? 'font-bold' : 'text-muted-foreground')}>
                  {WEEKDAY_LABELS[day][0]}
                </span>
              </AppLink>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
