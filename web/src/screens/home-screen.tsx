'use client';

import { ArrowLeftRight, ChevronRight, Play, Plus, Settings, TrendingUp } from 'lucide-react';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';

import { AttendanceGrid } from '@/components/attendance-grid';
import { ListSkeleton } from '@/components/list-skeleton';
import { LocalTime } from '@/components/local-time';
import { SwapDaySheet } from '@/components/today/swap-day-sheet';
import { WorkoutSummaryCard } from '@/components/workout-summary-card';
import { Spinner } from '@/components/ui/spinner';
import { useNow } from '@/hooks/use-now';
import type { LocalExercise, LocalPlan } from '@/local/db';
import { clearDayOverride, setDayOverride, startWorkout } from '@/local/mutations';
import { useLocal, useLocalQuery } from '@/local/provider';
import {
  type ExerciseSession,
  getInProgress,
  getLastPerformances,
  getSettings,
  getToday,
  listExercises,
  listFinishedWorkouts,
  type TodayView,
} from '@/local/queries';
import { AppLink, navigate } from '@/local/router';
import { dayKey, parseDayKey } from '@/lib/dot-grid';
import { WEEKDAY_LABELS, weekdayOf } from '@/lib/plan';
import { formatItemTarget, type PlanDocDay, type PlanDocItem } from '@/lib/plan-doc';
import { suggestWithProgression } from '@/lib/suggest';
import { cn } from '@/lib/utils';
import { formatNumber, type WeightUnit } from '@/lib/units';

import { PaceChip } from './progress-screen';

/** Today: the plan's day (after any swap), a rest day, or no plan yet. */
export function HomeScreen() {
  const now = useNow();
  const key = dayKey(now);
  const view = useLocalQuery((db) => getToday(db, now), [key]);
  const inProgress = useLocalQuery(getInProgress, []);
  const recent = useLocalQuery((db) => listFinishedWorkouts(db, 3), []);
  const settings = useLocalQuery(getSettings, []);
  const exercises = useLocalQuery(listExercises, []);

  return (
    <>
      <header className="flex items-center justify-between gap-3 pt-4 pb-4">
        <div className="flex flex-col">
          <span className="text-muted-foreground text-[13px] font-semibold">
            {now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' })}
          </span>
          <span className="font-heading text-[22px] font-extrabold [font-stretch:75%]">Today</span>
        </div>
        <div className="flex items-center gap-2">
          <PaceChip />
          <AppLink
            href="/settings"
            aria-label="Settings"
            className="bg-card flex size-11 items-center justify-center rounded-full border"
          >
            <Settings className="size-5" />
          </AppLink>
        </div>
      </header>

      {!view || !inProgress || !recent || !settings || !exercises ? (
        <ListSkeleton rows={3} />
      ) : (
        <div className="space-y-5">
          <WeekStrip view={view} today={key} />
          {inProgress.length > 0 ? (
            inProgress.map((w) => (
              <AppLink
                key={w.id}
                href={`/workout?id=${w.id}`}
                className="bg-ink text-ink-foreground flex items-center justify-between rounded-3xl px-5 py-5"
              >
                <span>
                  <span className="text-ink-muted block font-mono text-[11px] font-bold tracking-wider uppercase">
                    In progress since{' '}
                    <LocalTime date={w.startedAt} format={inProgress.length > 1 ? 'dayTime' : 'time'} />
                  </span>
                  <span className="title-xl mt-1 block text-[44px]">Continue</span>
                </span>
                <ChevronRight className="size-7" />
              </AppLink>
            ))
          ) : (
            <TodayBody view={view} exercises={exercises} unit={settings.defaultUnit} now={now} />
          )}

          <AttendanceGrid />

          <section className="space-y-3">
            <div className="flex items-baseline justify-between">
              <h2 className="text-lg">Recent</h2>
              {recent.total > 0 && (
                <AppLink href="/history" className="text-primary text-sm font-semibold">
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

/** Monday–Sunday: today in cobalt, training days outlined, days already done in ink. */
function WeekStrip({ view, today }: { view: TodayView; today: string }) {
  return (
    <ol aria-label="This week" className="grid grid-cols-7 gap-1.5">
      {view.week.map(({ day, today: t, done }) => {
        const date = parseDayKey(day)!;
        const weekday = weekdayOf(date);
        const isToday = day === today;
        const train = t.kind === 'train';
        const mark = train ? (t.day.title || 'Train').slice(0, 3) : '·';
        return (
          <li key={day} className="flex flex-col items-center gap-1.5">
            <span className="text-muted-foreground text-[11px] font-bold">{WEEKDAY_LABELS[weekday][0]}</span>
            <span
              aria-label={`${WEEKDAY_LABELS[weekday]}: ${train ? t.day.title || 'training' : 'rest'}${done ? ', done' : ''}`}
              className={cn(
                'flex h-[30px] w-full items-center justify-center rounded-[10px] font-mono text-[11px] font-bold uppercase',
                isToday
                  ? 'bg-primary text-primary-foreground'
                  : done
                    ? 'bg-ink text-ink-foreground'
                    : train
                      ? 'bg-card border'
                      : 'text-muted-foreground',
              )}
            >
              {mark}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function TodayBody({
  view,
  exercises,
  unit,
  now,
}: {
  view: TodayView;
  exercises: LocalExercise[];
  unit: WeightUnit;
  now: Date;
}) {
  const { mutate } = useLocal();
  const [pending, startTransition] = useTransition();
  const [swapping, setSwapping] = useState(false);
  const { plan, today } = view;
  const day = today.kind === 'train' ? today.day : null;
  const weekday = weekdayOf(now);

  function start(planned: boolean) {
    startTransition(async () => {
      const ids = planned && day ? day.items.map((i) => i.exerciseId) : [];
      const ref = planned && day && plan ? { planId: plan.id, planDayId: day.id } : undefined;
      const result = await mutate((db) => startWorkout(db, new Date(), ids, ref));
      if (result.ok) navigate(`/workout?id=${result.data}`);
      else toast.error(result.error);
    });
  }

  function backToPlan() {
    startTransition(async () => {
      const result = await mutate((db) => clearDayOverride(db, dayKey(now)));
      if (!result.ok) toast.error(result.error);
    });
  }

  const emptyButton = (
    <button
      type="button"
      onClick={() => start(false)}
      disabled={pending}
      className="bg-card flex h-13 items-center justify-center gap-2 rounded-2xl border text-[15px] font-bold disabled:opacity-60"
    >
      <Plus className="size-4" /> Empty workout
    </button>
  );

  return (
    <>
      {today.kind === 'train' && plan && day ? (
        <PlannedDay plan={plan} day={day} source={today.source} exercises={exercises} unit={unit} now={now} />
      ) : today.kind === 'rest' ? (
        <RestDay byChoice={today.source === 'override'} />
      ) : (
        <NoPlan />
      )}

      {today.kind === 'train' && day && (
        <button
          type="button"
          onClick={() => start(true)}
          disabled={pending}
          className="bg-primary text-primary-foreground font-heading flex h-15 w-full items-center justify-center gap-2.5 rounded-[18px] text-xl font-extrabold uppercase [font-stretch:85%] disabled:opacity-60"
        >
          {pending ? <Spinner className="size-5" /> : <Play className="size-5 fill-current" />}
          Start {day.title || 'workout'}
        </button>
      )}

      {today.kind === 'rest' && plan && !(today.source === 'override') && (
        <BorrowDays plan={plan} weekday={weekday} onMore={() => setSwapping(true)} now={now} />
      )}

      <div className="grid grid-cols-2 gap-2.5">
        {plan && today.kind !== 'noPlan' && (today.kind === 'train' || today.source === 'plan') ? (
          <button
            type="button"
            onClick={() => setSwapping(true)}
            className="bg-card flex h-13 items-center justify-center gap-2 rounded-2xl border text-[15px] font-bold"
          >
            <ArrowLeftRight className="size-4" /> Swap day
          </button>
        ) : today.kind === 'noPlan' ? (
          <AppLink
            href="/plan/new"
            className="bg-primary text-primary-foreground flex h-13 items-center justify-center rounded-2xl text-[15px] font-bold"
          >
            Build my week
          </AppLink>
        ) : (
          <button
            type="button"
            onClick={backToPlan}
            disabled={pending}
            className="bg-card flex h-13 items-center justify-center rounded-2xl border text-[15px] font-bold"
          >
            Back to the plan
          </button>
        )}
        {emptyButton}
      </div>

      {view.override && today.kind === 'train' && (
        <button type="button" onClick={backToPlan} className="text-muted-foreground w-full text-center text-sm underline">
          Undo the swap and go back to the plan
        </button>
      )}

      {plan && (
        <SwapDaySheet
          open={swapping}
          onOpenChange={setSwapping}
          plan={plan}
          date={dayKey(now)}
          weekday={weekday}
          current={day}
          swapped={view.override !== null}
        />
      )}
    </>
  );
}

const estimateMinutes = (day: PlanDocDay) =>
  Math.round(day.items.reduce((min, i) => min + i.sets * ((i.restSec ?? 120) + 45), 0) / 60 / 5) * 5;

/** Today's plan day: what's on it, and which lifts go up today. */
function PlannedDay({
  plan,
  day,
  source,
  exercises,
  unit,
  now,
}: {
  plan: LocalPlan;
  day: PlanDocDay;
  source: 'plan' | 'borrowed' | 'traded';
  exercises: LocalExercise[];
  unit: WeightUnit;
  now: Date;
}) {
  const byId = new Map(exercises.map((e) => [e.id, e]));
  const items = day.items.filter((i) => byId.has(i.exerciseId));
  const ids = items.map((i) => i.exerciseId);
  const lastTime = useLocalQuery((db) => getLastPerformances(db, ids, ''), [ids.join()]);
  const rows = items.map((item) => ({ item, ...targetFor(item, lastTime?.[item.exerciseId], unit) }));
  const goingUp = rows.filter((r) => r.up !== null);
  const sets = items.reduce((n, i) => n + i.sets, 0);
  const training = plan.days.filter((d) => d.items.length > 0);
  const position = training.findIndex((d) => d.id === day.id) + 1;
  const week = plan.startedOn ? Math.floor((now.getTime() - plan.startedOn.getTime()) / (7 * 86_400_000)) + 1 : null;
  const shown = rows.slice(0, 5);

  return (
    <>
      <section className="bg-ink text-ink-foreground space-y-3.5 rounded-3xl p-5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-ink-muted font-mono text-[11px] font-bold tracking-wider uppercase">
            {[week && `Week ${week}`, position > 0 && `Day ${position} of ${training.length}`].filter(Boolean).join(' · ') ||
              plan.name}
          </span>
          {goingUp.length > 0 && (
            <span className="bg-primary rounded-[10px] px-2.5 py-1 text-xs font-bold">
              {goingUp.length} {goingUp.length === 1 ? 'lift goes' : 'lifts go'} up
            </span>
          )}
        </div>
        <div className="space-y-1">
          {source !== 'plan' && (
            <p className="text-ink-muted text-xs font-semibold">
              Swapped in{day.weekday ? ` from ${WEEKDAY_LABELS[day.weekday]}` : ''}
            </p>
          )}
          <h1 className="title-xl text-[72px] break-words">{day.title || 'Workout'}</h1>
          <p className="text-ink-muted text-sm">
            {items.length} {items.length === 1 ? 'exercise' : 'exercises'} · {sets} sets · about {estimateMinutes(day)} min
          </p>
        </div>
        <ul className="space-y-0.5">
          {shown.map(({ item, label, up }) => (
            <li key={item.id} className="flex h-[34px] items-center justify-between gap-2.5 border-t border-white/10">
              <span className="truncate text-[15px] font-semibold">{byId.get(item.exerciseId)!.name}</span>
              <span
                className={cn(
                  'shrink-0 font-mono text-xs whitespace-nowrap',
                  up !== null ? 'bg-primary rounded-lg px-2 py-0.5 font-bold' : 'text-ink-muted',
                )}
              >
                {label}
              </span>
            </li>
          ))}
          {rows.length > shown.length && (
            <li className="text-ink-muted pt-1.5 text-[13px]">+ {rows.length - shown.length} more</li>
          )}
        </ul>
      </section>
      {goingUp[0] && (
        <AppLink href="/progress" className="bg-card flex items-center gap-3 rounded-2xl border px-3.5 py-3">
          <TrendingUp className="text-primary size-5 shrink-0" />
          <span className="min-w-0 flex-1">
            <span className="text-muted-foreground block text-xs font-bold">Why these weights?</span>
            <span className="block text-sm font-semibold">
              {byId.get(goingUp[0].item.exerciseId)!.name} hit the top of its range on every set last time, so it steps
              up to {goingUp[0].up}.
            </span>
          </span>
          <ChevronRight className="text-muted-foreground size-4 shrink-0" />
        </AppLink>
      )}
    </>
  );
}

/** "↑ 42.5 kg" when last time earned a step up, else the target and last weight. */
function targetFor(item: PlanDocItem, last: ExerciseSession | undefined, unit: WeightUnit) {
  const target = { sets: item.sets, reps: formatItemTarget(item) };
  const next = suggestWithProgression([], last?.sets, target, unit);
  const range = target.reps ? `${item.sets} × ${target.reps}` : `${item.sets} sets`;
  if (next.progressedFrom !== null && next.weight !== null) {
    const up = `${formatNumber(next.weight, 2)} ${next.unit}`;
    return { up, label: `↑ ${up}` };
  }
  return { up: null, label: next.weight !== null && last ? `${range} · ${formatNumber(next.weight, 2)} ${next.unit}` : range };
}

function RestDay({ byChoice }: { byChoice: boolean }) {
  return (
    <section className="flex flex-col items-center gap-2.5 px-2 pt-1 text-center">
      <Hammock />
      <h1 className="title-xl text-[40px]">{byChoice ? 'Rest day, by choice' : 'The dumbbells called in sick'}</h1>
      <p className="text-muted-foreground max-w-[300px] text-[15px] leading-snug">
        {byChoice
          ? 'You swapped today for rest. Muscle gets built while you recover, so this counts.'
          : 'Today is a rest day in your plan. Muscle gets built while you recover, so this counts.'}
      </p>
    </section>
  );
}

function NoPlan() {
  return (
    <section className="flex flex-col items-center gap-2.5 px-2 pt-1 text-center">
      <Hammock />
      <h1 className="title-xl text-[40px]">Nothing on the whiteboard</h1>
      <p className="text-muted-foreground max-w-[300px] text-[15px] leading-snug">
        You don’t have a plan yet. Wing it today, or set up your week in about two minutes.
      </p>
    </section>
  );
}

/** Feeling fresh on a rest day: the next few plan days, one tap to do one today. */
function BorrowDays({
  plan,
  weekday,
  onMore,
  now,
}: {
  plan: LocalPlan;
  weekday: ReturnType<typeof weekdayOf>;
  onMore: () => void;
  now: Date;
}) {
  const { mutate } = useLocal();
  const [pending, startTransition] = useTransition();
  const days = plan.days
    .filter((d) => d.items.length > 0)
    .sort((a, b) => order(a, weekday) - order(b, weekday))
    .slice(0, 3);
  if (days.length === 0) return null;

  function borrow(day: PlanDocDay) {
    startTransition(async () => {
      const result = await mutate((db) => setDayOverride(db, dayKey(now), 'borrow', day.id));
      if (!result.ok) toast.error(result.error);
    });
  }

  return (
    <section className="space-y-2.5" aria-busy={pending}>
      <div className="flex items-baseline justify-between">
        <h2 className="font-sans text-[15px] font-extrabold">Feeling fresh? Borrow a day</h2>
        <button type="button" onClick={onMore} className="text-primary text-[13px] font-bold">
          All days
        </button>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {days.map((d) => (
          <button
            key={d.id}
            type="button"
            disabled={pending}
            onClick={() => borrow(d)}
            className="bg-card flex flex-col gap-1 rounded-2xl border p-3 text-left"
          >
            <span className="text-muted-foreground font-mono text-[11px] font-bold uppercase">{d.weekday ?? 'next'}</span>
            <span className="title-xl truncate text-[22px]">{d.title || 'Train'}</span>
            <span className="text-muted-foreground text-xs">
              {d.items.length} ex · ~{estimateMinutes(d)} min
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

const WEEK_ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const order = (d: PlanDocDay, from: string) => (WEEK_ORDER.indexOf(d.weekday ?? from) - WEEK_ORDER.indexOf(from) + 7) % 7;

/** A dumbbell asleep in a hammock. */
function Hammock() {
  return (
    <svg width="200" height="130" viewBox="0 0 200 130" aria-hidden="true">
      <path d="M14 30 C70 96 130 96 186 30" fill="none" stroke="var(--ink)" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M14 30 L14 124 M186 30 L186 124" stroke="var(--ink)" strokeWidth="3" strokeLinecap="round" />
      <path d="M30 52 C76 100 124 100 170 52" fill="none" stroke="var(--input)" strokeWidth="2" strokeDasharray="4 5" />
      <g transform="rotate(-4 100 63)">
        <rect x="62" y="58" width="76" height="10" rx="5" fill="var(--ink)" />
        <rect x="48" y="44" width="18" height="38" rx="5" fill="var(--primary)" />
        <rect x="134" y="44" width="18" height="38" rx="5" fill="var(--primary)" />
      </g>
      <path d="M88 56 q4 4 8 0 M104 55 q4 4 8 0" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
      <text x="150" y="30" fontFamily="var(--font-mono)" fontSize="14" fontWeight="700" fill="var(--muted-foreground)">
        z
      </text>
      <text x="162" y="18" fontFamily="var(--font-mono)" fontSize="18" fontWeight="700" fill="var(--muted-foreground)">
        Z
      </text>
    </svg>
  );
}
