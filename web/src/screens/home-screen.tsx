'use client';

import { Play, Settings } from 'lucide-react';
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
import { getInProgress, getSettings, listExercises, listFinishedWorkouts } from '@/local/queries';
import { AppLink, navigate } from '@/local/router';
import { dayName, formatTarget, WEEKDAY_LABELS, WEEKDAYS, weekdayOf, type WeeklyPlan, type Weekday } from '@/lib/plan';
import { cn } from '@/lib/utils';

export function HomeScreen() {
  const { mutate } = useLocal();
  const inProgress = useLocalQuery(getInProgress, []);
  const recent = useLocalQuery((db) => listFinishedWorkouts(db, 3), []);
  const settings = useLocalQuery(getSettings, []);
  const exercises = useLocalQuery(listExercises, []);
  const [pending, startTransition] = useTransition();

  const now = new Date();
  const weekday = weekdayOf(now);
  const today = settings?.weeklyPlan[weekday];
  const byId = new Map((exercises ?? []).map((e) => [e.id, e]));
  const planned = today?.items.filter((i) => byId.has(i.exerciseId)) ?? [];
  const hasPlan = settings ? Object.values(settings.weeklyPlan).some((d) => d.items.length > 0) : false;

  function start(exerciseIds: string[] = []) {
    startTransition(async () => {
      const result = await mutate((db) => startWorkout(db, new Date(), exerciseIds));
      if (result.ok) navigate(`/workout?id=${result.data}`);
      else toast.error(result.error);
    });
  }

  return (
    <>
      <header className="flex items-center justify-between pt-4 pb-5">
        <div className="flex items-center gap-2.5">
          <Logo className="size-6" />
          <span className="font-heading text-lg font-bold tracking-tight">SetStack</span>
        </div>
        <AppLink
          href="/settings"
          aria-label="Settings"
          className="bg-card flex size-11 items-center justify-center rounded-full border text-[15px] font-semibold"
        >
          <Settings className="size-5" />
        </AppLink>
      </header>
      <div className="mb-5 space-y-1">
        <p className="text-muted-foreground text-sm">
          {now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' })}
        </p>
        <h1 className="text-[40px] leading-[1.05] font-bold tracking-tight">
          {settings === undefined ? 'Workout' : today && today.items.length > 0 ? `${dayName(today)} day` : hasPlan ? 'Rest day' : 'Workout'}
        </h1>
      </div>
      {inProgress === undefined || recent === undefined || settings === undefined || exercises === undefined ? (
        <ListSkeleton rows={3} />
      ) : (
        <div className="space-y-6">
          {hasPlan && <WeekStrip plan={settings.weeklyPlan} today={weekday} />}
          {inProgress.length > 0 ? (
            inProgress.map((w) => (
              <div key={w.id} className="bg-card rounded-[20px] border p-5">
                <p className="text-muted-foreground text-sm">
                  In progress since <LocalTime date={w.startedAt} format={inProgress.length > 1 ? 'dayTime' : 'time'} />
                </p>
                <Button asChild size="lg" className="font-heading mt-3 h-13 w-full rounded-[14px] text-base font-bold">
                  <AppLink href={`/workout?id=${w.id}`}>Continue workout</AppLink>
                </Button>
              </div>
            ))
          ) : planned.length > 0 ? (
            <section className="bg-card space-y-3.5 rounded-[20px] border p-[18px]">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="text-lg font-bold">Today’s plan</h2>
                <div className="text-muted-foreground flex shrink-0 items-baseline gap-3 text-[13px]">
                  <span>
                    {planned.length} exercise{planned.length === 1 ? '' : 's'}
                  </span>
                  <AppLink href={`/plan/day?day=${weekday}`} className="text-primary font-medium">
                    Edit
                  </AppLink>
                </div>
              </div>
              <ol className="divide-y text-[15px]">
                {planned.map((item, i) => (
                  <li key={`${item.exerciseId}-${i}`} className="flex justify-between gap-3 py-2.5">
                    <span className="truncate">{byId.get(item.exerciseId)!.name}</span>
                    <span className="text-muted-foreground shrink-0 tabular-nums">{formatTarget(item)}</span>
                  </li>
                ))}
              </ol>
              <Button
                size="lg"
                className="font-heading h-13 w-full rounded-[14px] text-base font-bold"
                onClick={() => start(planned.map((i) => i.exerciseId))}
                disabled={pending}
              >
                {pending ? <Spinner /> : <Play className="size-5" />} Start workout
              </Button>
              <Button variant="ghost" className="text-muted-foreground w-full" onClick={() => start()} disabled={pending}>
                Start an empty workout instead
              </Button>
            </section>
          ) : (
            <div className="space-y-2">
              <Button
                size="lg"
                className="font-heading h-14 w-full rounded-2xl text-base font-bold"
                onClick={() => start()}
                disabled={pending}
              >
                {pending ? <Spinner /> : <Play className="size-5" />} Start workout
              </Button>
              <p className="text-muted-foreground text-center text-sm">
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

/** Monday–Sunday with each day's plan; today filled in mint, rest days dashed. */
function WeekStrip({ plan, today }: { plan: WeeklyPlan; today: Weekday }) {
  return (
    <ol className="grid grid-cols-7 gap-1.5" aria-label="This week’s plan">
      {WEEKDAYS.map((day) => {
        const rest = plan[day].items.length === 0;
        const isToday = day === today;
        const short = rest ? '—' : (plan[day].title || dayName(plan[day])).slice(0, 3);
        return (
          <li key={day}>
            <AppLink
              href={`/plan/day?day=${day}`}
              aria-label={`${WEEKDAY_LABELS[day]}: ${dayName(plan[day])}`}
              aria-current={isToday ? 'date' : undefined}
              className={cn(
                'flex min-h-14 flex-col items-center justify-center gap-1.5 rounded-xl py-2',
                isToday ? 'bg-primary text-primary-foreground' : rest ? 'border' : 'bg-card',
              )}
            >
              <span className={cn('text-[11px]', isToday ? 'font-semibold' : 'text-muted-foreground')}>
                {WEEKDAY_LABELS[day][0]}
              </span>
              <span
                className={cn(
                  'max-w-full truncate px-0.5 text-xs uppercase',
                  isToday ? 'font-bold' : rest ? 'text-muted-foreground' : 'font-semibold',
                )}
              >
                {short}
              </span>
            </AppLink>
          </li>
        );
      })}
    </ol>
  );
}
