'use client';

import { ArrowLeft, ArrowRight, Trash2 } from 'lucide-react';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';

import { ListSkeleton } from '@/components/list-skeleton';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import type { LocalExercise, LocalGoal } from '@/local/db';
import { deleteGoal, muscleGroupsFrom, saveGoal } from '@/local/mutations';
import { useLocal, useLocalQuery } from '@/local/provider';
import { getPaceData, getSettings, listExercises, listGoals } from '@/local/queries';
import { AppLink, navigate } from '@/local/router';
import { currentValue, type GoalKind, type GoalUnit, type Pace, type PaceData, PACES, presetRate, targetDate } from '@/lib/pace';
import { cn } from '@/lib/utils';
import { formatNumber, type WeightUnit } from '@/lib/units';

const KINDS: { kind: GoalKind; label: string }[] = [
  { kind: 'lift', label: 'Strength' },
  { kind: 'bodyweight', label: 'Weight' },
  { kind: 'volume', label: 'Volume' },
  { kind: 'habit', label: 'Habit' },
];

const PACE_NAMES: Record<Pace, string> = { gentle: 'Gentle', steady: 'Steady', push: 'Push' };

const NOTES: Record<GoalKind, string> = {
  lift: 'Weight goes up only when you hit the top of your rep range on every set, and never faster than this pace. Two “Grind” sets hold it.',
  bodyweight:
    'Uses the average of your weigh-ins each week, so one salty dinner doesn’t count. Gaining faster than about 0.5% of your body weight a week usually adds more fat.',
  volume: 'Counts every logged set for this muscle group over the last 7 days, whatever the exercise.',
  habit: 'Counts finished workouts with at least one set over the last 7 days, on any days you like.',
};

/** New goal, or `id` to edit one: what to move, from where to where, and how fast. */
export function GoalScreen({ id }: { id: string }) {
  const goals = useLocalQuery(listGoals, []);
  const exercises = useLocalQuery(listExercises, []);
  const data = useLocalQuery(getPaceData, []);
  const settings = useLocalQuery(getSettings, []);
  if (!goals || !exercises || !data || !settings) return <ListSkeleton rows={4} className="mt-16" />;
  const goal = id ? goals.find((g) => g.id === id) : undefined;
  if (id && !goal) {
    return (
      <p className="text-muted-foreground pt-16 text-sm">
        This goal was deleted.{' '}
        <AppLink href="/progress" className="underline">
          Back to Progress
        </AppLink>
      </p>
    );
  }
  return (
    <GoalForm
      key={id}
      goal={goal}
      exercises={exercises.filter((e) => !e.archived)}
      data={data}
      defaultUnit={settings.defaultUnit}
    />
  );
}

function unitFor(kind: GoalKind, weight: WeightUnit): GoalUnit {
  return kind === 'volume' ? 'sets' : kind === 'habit' ? 'sessions' : weight;
}

function GoalForm({
  goal,
  exercises,
  data,
  defaultUnit,
}: {
  goal?: LocalGoal;
  exercises: LocalExercise[];
  data: PaceData;
  defaultUnit: WeightUnit;
}) {
  const { mutate } = useLocal();
  const [pending, startTransition] = useTransition();
  const [kind, setKind] = useState<GoalKind>(goal?.kind ?? 'lift');
  const [exerciseId, setExerciseId] = useState(goal?.exerciseId ?? exercises[0]?.id ?? '');
  const groups = muscleGroupsFrom(exercises);
  const [muscleGroup, setMuscleGroup] = useState(goal?.muscleGroup ?? groups[0] ?? '');
  const [target, setTarget] = useState(goal ? String(goal.targetValue) : '');
  const [pace, setPace] = useState<Pace>(goal?.pace ?? 'steady');
  const unit = goal && goal.kind === kind ? goal.unit : unitFor(kind, defaultUnit);
  const now = new Date();

  const draft = { kind, exerciseId: kind === 'lift' ? exerciseId : null, muscleGroup: kind === 'volume' ? muscleGroup : null, unit };
  const measured = currentValue({ ...draft, startValue: 0, targetValue: 1, startDate: now, ratePerWeek: 1 }, data, now);
  const start = goal && goal.kind === kind ? goal.startValue : (measured ?? 0);
  const targetValue = Number(target.replace(',', '.'));
  const valid = target.trim() !== '' && Number.isFinite(targetValue) && targetValue >= 0 && targetValue !== start;

  const subject =
    kind === 'lift' ? 'Working weight' : kind === 'bodyweight' ? 'Body weight · weekly average' : kind === 'volume' ? 'Hard sets per week' : 'Sessions per week';

  function save() {
    startTransition(async () => {
      const result = await mutate((db) =>
        saveGoal(
          db,
          { ...draft, startValue: start, targetValue, pace, startDate: goal && goal.kind === kind ? goal.startDate : now },
          goal?.id,
        ),
      );
      if (!result.ok) return void toast.error(result.error);
      navigate('/progress', { replace: true });
    });
  }

  function remove() {
    if (!goal || !confirm('Delete this goal?')) return;
    startTransition(async () => {
      const result = await mutate((db) => deleteGoal(db, goal.id));
      if (!result.ok) return void toast.error(result.error);
      navigate('/progress', { replace: true });
    });
  }

  const eta = (p: Pace) => {
    if (!valid) return '—';
    const date = targetDate({ kind, startValue: start, targetValue, unit, startDate: goal?.startDate ?? now, ratePerWeek: presetRate(kind, p, unit) });
    return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  };
  const rateText = (p: Pace) => {
    const rate = presetRate(kind, p, unit);
    if (kind === 'habit' && p === 'push') return `Straight to ${valid ? targetValue : 'the target'}`;
    if (unit === 'sets' || unit === 'sessions') {
      const one = unit === 'sets' ? 'set' : 'session';
      return rate >= 1 ? `+${rate} ${rate === 1 ? one : unit} a week` : `+1 ${one} every ${Math.round(1 / rate)} weeks`;
    }
    return `${valid && targetValue < start ? '−' : '+'}${formatNumber(rate, 2)} ${unit} a week`;
  };

  return (
    <div className="flex min-h-[calc(100dvh-8rem)] flex-col gap-4 pt-4">
      <header className="flex items-center gap-3">
        <AppLink href="/progress" aria-label="Back" className="bg-card flex size-11 items-center justify-center rounded-full border">
          <ArrowLeft className="size-4" />
        </AppLink>
        <span className="text-muted-foreground flex-1 font-mono text-[11px] font-bold tracking-wider">
          {goal ? 'EDIT GOAL' : 'NEW GOAL'}
        </span>
        {goal && (
          <button type="button" onClick={remove} aria-label="Delete goal" className="text-muted-foreground flex size-11 items-center justify-center">
            <Trash2 className="size-4" />
          </button>
        )}
      </header>

      <h1 className="title-xl text-[46px]">Set your pace</h1>

      <div role="group" aria-label="Goal type" className="bg-secondary grid grid-cols-4 gap-1 rounded-[14px] p-1">
        {KINDS.map((k) => (
          <button
            key={k.kind}
            type="button"
            aria-pressed={kind === k.kind}
            onClick={() => setKind(k.kind)}
            className={cn('h-[38px] rounded-[10px] text-[13px] font-bold', kind === k.kind ? 'bg-card' : 'text-muted-foreground')}
          >
            {k.label}
          </button>
        ))}
      </div>

      <section className="bg-card space-y-3 rounded-[20px] border p-4">
        {kind === 'lift' && (
          <label className="flex flex-col gap-1.5 text-[13px] font-bold [&_[data-slot=native-select-wrapper]]:w-full">
            Exercise
            <NativeSelect value={exerciseId} onChange={(e) => setExerciseId(e.target.value)} className="h-11 w-full">
              {exercises.map((e) => (
                <NativeSelectOption key={e.id} value={e.id}>
                  {e.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
        )}
        {kind === 'volume' && (
          <label className="flex flex-col gap-1.5 text-[13px] font-bold [&_[data-slot=native-select-wrapper]]:w-full">
            Muscle group
            <NativeSelect value={muscleGroup} onChange={(e) => setMuscleGroup(e.target.value)} className="h-11 w-full">
              {groups.map((g) => (
                <NativeSelectOption key={g} value={g}>
                  {g}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
        )}
        <span className="text-muted-foreground block text-[13px] font-bold">{subject}</span>
        <div className="grid grid-cols-[minmax(0,1fr)_28px_minmax(0,1fr)] items-center gap-1.5">
          <div className="flex flex-col gap-0.5">
            <span className="text-muted-foreground text-xs">Now</span>
            <span className="font-mono text-[26px] font-bold">
              {formatNumber(start, 1)}
              <span className="text-muted-foreground text-sm"> {unit}</span>
            </span>
          </div>
          <ArrowRight className="text-muted-foreground size-5" />
          <label className="text-muted-foreground flex flex-col gap-0.5 text-xs">
            Target
            <input
              inputMode="decimal"
              autoComplete="off"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              placeholder={unit}
              className="border-primary text-foreground h-10 w-full rounded-[10px] border-[1.5px] px-2.5 font-mono text-[22px] font-bold"
            />
          </label>
        </div>
        {measured === null && !goal && (
          <p className="text-muted-foreground text-xs">
            Nothing logged for this yet, so it starts from 0. Log a session{kind === 'bodyweight' ? ' or a weigh-in' : ''} first for a truer start.
          </p>
        )}
      </section>

      <fieldset className="space-y-2">
        <legend className="mb-2 text-[15px] font-extrabold">How fast?</legend>
        {PACES.map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={pace === p}
            onClick={() => setPace(p)}
            className={cn(
              'flex w-full items-center justify-between rounded-2xl border px-4 py-3 text-left',
              pace === p ? 'bg-ink text-ink-foreground border-ink' : 'bg-card',
            )}
          >
            <span>
              <span className="block text-base font-extrabold">{PACE_NAMES[p]}</span>
              <span className="block font-mono text-xs opacity-80">{rateText(p)}</span>
            </span>
            <span className="text-right">
              <span className="block text-xs opacity-75">Reach it</span>
              <span className="block text-[15px] font-extrabold">{eta(p)}</span>
            </span>
          </button>
        ))}
      </fieldset>

      <p className="text-muted-foreground text-[13px] leading-snug">{NOTES[kind]}</p>

      <button
        type="button"
        onClick={save}
        disabled={!valid || pending || (kind === 'lift' && !exerciseId)}
        className="bg-primary text-primary-foreground font-heading mt-auto h-14 rounded-[18px] text-[19px] font-extrabold uppercase [font-stretch:85%] disabled:opacity-50"
      >
        {valid ? `Set pace · ${eta(pace)}` : 'Enter a target'}
      </button>
    </div>
  );
}
