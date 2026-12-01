'use client';

import { Pencil, Plus, TrendingUp } from 'lucide-react';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';

import { ListSkeleton } from '@/components/list-skeleton';
import type { LocalGoal } from '@/local/db';
import { logBodyweight } from '@/local/mutations';
import { useLocal, useLocalQuery } from '@/local/provider';
import { getPaceData, getSettings, listExercises, listGoals } from '@/local/queries';
import { AppLink } from '@/local/router';
import { useNow } from '@/hooks/use-now';
import { currentValue, goalSeries, type PaceData, paceStatus, type PaceStatus, targetDate } from '@/lib/pace';
import { cn } from '@/lib/utils';
import { formatNumber, type WeightUnit } from '@/lib/units';

type Measured = { goal: LocalGoal; current: number | null; pace: PaceStatus | null };

function measure(goals: LocalGoal[], data: PaceData, now: Date): Measured[] {
  return goals
    .filter((g) => g.status !== 'paused')
    .map((goal) => {
      const current = currentValue(goal, data, now);
      return { goal, current, pace: current === null ? null : paceStatus(goal, current, now) };
    });
}

/** Goals, with where each one is against its pace. */
function useMeasuredGoals(): Measured[] | undefined {
  const now = useNow();
  const goals = useLocalQuery(listGoals, []);
  const data = useLocalQuery(getPaceData, []);
  return goals && data ? measure(goals, data, now) : undefined;
}

/** The header chip on Today: "On pace", "1 behind", or "Set a pace". */
export function PaceChip() {
  const measured = useMeasuredGoals();
  if (!measured) return null;
  const behind = measured.filter((m) => m.pace?.status === 'behind').length;
  const label = measured.length === 0 ? 'Set a pace' : behind > 0 ? `${behind} behind` : 'On pace';
  return (
    <AppLink
      href={measured.length === 0 ? '/progress/new' : '/progress'}
      className="bg-card flex h-10 items-center gap-2 rounded-full border px-3.5 text-[13px] font-bold"
    >
      <TrendingUp className={cn('size-4', behind > 0 ? 'text-behind' : 'text-primary')} />
      {label}
    </AppLink>
  );
}

const KIND_TITLE = { lift: 'Strength', bodyweight: 'Body weight', volume: 'Volume', habit: 'Showing up' } as const;

export function formatGoalValue(value: number, unit: LocalGoal['unit']): string {
  if (unit === 'sets' || unit === 'sessions') return `${Math.round(value)} ${unit}`;
  return `${formatNumber(value, 1)} ${unit}`;
}

/** Ahead, on pace or behind, for every goal. */
export function ProgressScreen() {
  const now = useNow();
  const measured = useMeasuredGoals();
  const exercises = useLocalQuery(listExercises, []);
  const data = useLocalQuery(getPaceData, []);
  const settings = useLocalQuery(getSettings, []);

  if (!measured || !exercises || !data || !settings) return <ListSkeleton rows={4} className="mt-16 h-32" />;
  const tracked = measured.filter((m) => m.pace);
  const good = tracked.filter((m) => m.pace!.status !== 'behind').length;
  const behind = tracked.filter((m) => m.pace!.status === 'behind');
  const names = new Map(exercises.map((e) => [e.id, e.name]));
  const hasBodyweightGoal = measured.some((m) => m.goal.kind === 'bodyweight');

  return (
    <div className="space-y-3 pt-4">
      <header className="flex items-center justify-between">
        <span className="text-muted-foreground font-mono text-[11px] font-bold tracking-wider">PROGRESS</span>
        <AppLink
          href="/progress/new"
          className="bg-ink text-ink-foreground flex h-10 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-bold"
        >
          <Plus className="size-4" /> New goal
        </AppLink>
      </header>

      {measured.length === 0 ? (
        <section className="space-y-3 pt-6">
          <h1 className="title-xl text-[46px]">Set your pace</h1>
          <p className="text-muted-foreground text-[15px] leading-snug">
            Pick something to move (a lift, your body weight, sets for a muscle, or how often you train) and how fast.
            SetStack then shows if you’re ahead, on pace or behind, and paces your weights to match.
          </p>
          <AppLink
            href="/progress/new"
            className="bg-primary text-primary-foreground font-heading flex h-14 items-center justify-center rounded-[18px] text-[19px] font-extrabold uppercase [font-stretch:85%]"
          >
            Set a goal
          </AppLink>
        </section>
      ) : (
        <>
          <div className="space-y-1 pb-1">
            <h1 className="title-xl text-[46px]">
              {tracked.length === 0 ? 'Waiting for data' : `${good} of ${tracked.length} on pace`}
            </h1>
            <p className="text-muted-foreground text-sm">
              {behind.length > 0
                ? `${behind.map((m) => goalName(m.goal, names)).join(', ')} ${behind.length === 1 ? 'needs' : 'need'} a nudge`
                : tracked.length < measured.length
                  ? 'Log a few sessions and weigh-ins to see your pace'
                  : 'Keep it going'}
            </p>
          </div>
          {measured.map((m) => (
            <GoalCard key={m.goal.id} measured={m} name={goalName(m.goal, names)} data={data} now={now} />
          ))}
        </>
      )}

      <WeighIn unit={settings.defaultUnit} prompt={hasBodyweightGoal ? null : 'Weigh in now and then to track a body weight goal.'} />
    </div>
  );
}

function goalName(goal: LocalGoal, names: Map<string, string>): string {
  if (goal.kind === 'lift') return names.get(goal.exerciseId ?? '') ?? 'A lift';
  if (goal.kind === 'volume') return `${goal.muscleGroup ?? 'Muscle'} volume`;
  return KIND_TITLE[goal.kind];
}

function StatusPill({ pace }: { pace: PaceStatus | null }) {
  if (!pace) return <span className="bg-muted text-muted-foreground rounded-[9px] px-2.5 py-0.5 text-xs font-bold">No data yet</span>;
  const weeks = Math.abs(pace.weeks);
  const span = weeks >= 1 ? ` ${Math.round(weeks)} wk` : '';
  const style = {
    on: 'bg-primary-soft text-primary',
    ahead: 'bg-ink text-ink-foreground',
    reached: 'bg-ink text-ink-foreground',
    behind: 'bg-behind-soft text-behind-text',
  }[pace.status];
  const text = { on: 'On pace', ahead: `Ahead${span}`, reached: 'Reached', behind: `Behind${span}` }[pace.status];
  return <span className={cn('rounded-[9px] px-2.5 py-0.5 text-xs font-bold whitespace-nowrap', style)}>{text}</span>;
}

function GoalCard({ measured, name, data, now }: { measured: Measured; name: string; data: PaceData; now: Date }) {
  const { goal, current, pace } = measured;
  const behind = pace?.status === 'behind';
  const series = goalSeries(goal, data, now);
  const by = targetDate(goal);
  return (
    <section className={cn('bg-card space-y-2 rounded-[20px] border p-3.5', behind && 'border-behind border-[1.5px]')}>
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[15px] font-extrabold">{name}</span>
        <div className="flex items-center gap-1">
          <StatusPill pace={pace} />
          <AppLink
            href={`/progress/new?id=${goal.id}`}
            aria-label={`Edit ${name} goal`}
            className="text-muted-foreground flex size-9 items-center justify-center rounded-full"
          >
            <Pencil className="size-4" />
          </AppLink>
        </div>
      </div>
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-mono text-[28px] font-bold">
          {current === null ? '—' : formatGoalValue(current, goal.unit).split(' ')[0]}
        </span>
        <span className="text-muted-foreground text-[13px]">
          {goal.unit}
          {goal.kind === 'volume' || goal.kind === 'habit' ? ' in the last 7 days' : ''}
          {pace && pace.status !== 'reached' ? ` · plan says ${formatGoalValue(pace.expected, goal.unit).split(' ')[0]}` : ''}
          {` · ${formatGoalValue(goal.targetValue, goal.unit)} by ${by.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: by.getFullYear() !== now.getFullYear() ? 'numeric' : undefined })}`}
        </span>
      </div>
      <GoalChart goal={goal} series={series} now={now} />
      {behind && goal.kind === 'volume' && (
        <AppLink href="/plan" className="text-behind-text block text-sm font-bold">
          Add sets for {goal.muscleGroup?.toLowerCase()} in your plan →
        </AppLink>
      )}
      {behind && goal.kind === 'habit' && (
        <AppLink href="/plan" className="text-behind-text block text-sm font-bold">
          Fewer sessions than planned lately. Adjust your week →
        </AppLink>
      )}
    </section>
  );
}

/** The pace line (dashed) from start to target, and the weekly values on top of it. */
function GoalChart({ goal, series, now }: { goal: LocalGoal; series: { date: Date; value: number }[]; now: Date }) {
  const W = 330;
  const H = 72;
  const t0 = goal.startDate.getTime();
  const t1 = Math.max(targetDate(goal).getTime(), now.getTime(), t0 + 86_400_000);
  const values = [goal.startValue, goal.targetValue, ...series.map((p) => p.value)];
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const x = (t: number) => ((t - t0) / (t1 - t0)) * W;
  const y = (v: number) => H - 4 - ((v - lo) / (hi - lo || 1)) * (H - 12);
  const end = targetDate(goal).getTime();
  const points = series.map((p) => `${x(p.date.getTime()).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
  const last = series.at(-1);
  return (
    <svg
      width="100%"
      height={H}
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={`${series.length} weeks logged against the pace line from ${goal.startValue} to ${goal.targetValue} ${goal.unit}`}
    >
      <line
        x1={0}
        y1={y(goal.startValue)}
        x2={x(Math.min(end, t1))}
        y2={y(goal.targetValue)}
        stroke="var(--input)"
        strokeWidth={1.5}
        strokeDasharray="5 5"
        vectorEffect="non-scaling-stroke"
      />
      <line x1={x(now.getTime())} y1={0} x2={x(now.getTime())} y2={H} stroke="var(--border)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
      {series.length > 1 && (
        <polyline points={points} fill="none" stroke="var(--primary)" strokeWidth={2.5} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      )}
      {last && <circle cx={x(last.date.getTime())} cy={y(last.value)} r={4} fill="var(--primary)" />}
    </svg>
  );
}

/** Log today's body weight. */
function WeighIn({ unit, prompt }: { unit: WeightUnit; prompt: string | null }) {
  const { mutate } = useLocal();
  const [value, setValue] = useState('');
  const [pending, startTransition] = useTransition();

  function save(event: React.FormEvent) {
    event.preventDefault();
    const weight = Number(value.replace(',', '.'));
    startTransition(async () => {
      const result = await mutate((db) => logBodyweight(db, weight, unit));
      if (!result.ok) return void toast.error(result.error);
      setValue('');
      toast.success('Weigh-in saved');
    });
  }

  return (
    <form onSubmit={save} className="bg-card flex items-end gap-2 rounded-[20px] border p-3.5">
      <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-[13px] font-semibold">
        Log today’s weight
        {prompt && <span className="text-muted-foreground text-xs font-normal">{prompt}</span>}
        <span className="flex items-center gap-2">
          <input
            inputMode="decimal"
            autoComplete="off"
            placeholder={unit}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className="bg-background h-12 w-full min-w-0 rounded-[14px] border px-3.5 font-mono text-lg font-bold"
          />
        </span>
      </label>
      <button
        type="submit"
        disabled={pending || !value.trim()}
        className="bg-ink text-ink-foreground h-12 shrink-0 rounded-[14px] px-5 text-[15px] font-bold disabled:opacity-50"
      >
        Save
      </button>
    </form>
  );
}

