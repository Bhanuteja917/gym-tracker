'use client';

import { ArrowLeftRight } from 'lucide-react';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';

import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import type { LocalExercise } from '@/local/db';
import {
  addExerciseToWorkout,
  removeWorkoutExercise,
  setCurrentExercise,
  updatePlanDay,
} from '@/local/mutations';
import { useLocal, useLocalQuery } from '@/local/provider';
import { type ExerciseSession, getLastPerformances, getSettings, type WorkoutExerciseRow } from '@/local/queries';
import type { Weekday } from '@/lib/plan';
import { cn } from '@/lib/utils';
import { formatSet } from '@/lib/units';

/**
 * Machine taken? Swap the current exercise for another that works the same
 * muscle group: just for today, or in the plan too.
 */
export function SwapSheet({
  workoutId,
  row,
  weekday,
  exercises,
  inWorkout,
  onLater,
}: {
  workoutId: string;
  row: WorkoutExerciseRow;
  /** The plan day this workout follows. */
  weekday: Weekday;
  exercises: LocalExercise[];
  /** Exercise ids already in the workout, left out of the options. */
  inWorkout: ReadonlySet<string>;
  /** Moves on to the next exercise, leaving this one for later; omitted when it's the last. */
  onLater?: () => void;
}) {
  const { mutate } = useLocal();
  const [open, setOpen] = useState(false);
  const [inPlan, setInPlan] = useState(false);
  const [pending, startTransition] = useTransition();
  const settings = useLocalQuery(getSettings, []);

  const group = row.exercise.muscleGroup;
  const options = group
    ? exercises.filter((e) => e.muscleGroup === group && e.id !== row.exercise.id && !inWorkout.has(e.id))
    : [];
  const ids = options.map((e) => e.id);
  const last = useLocalQuery((db) => (open ? getLastPerformances(db, ids, workoutId) : Promise.resolve<Record<string, ExerciseSession>>({})), [
    open,
    ids.join(),
    workoutId,
  ]);
  // Ones you've done before first: they come with a starting weight.
  const sorted = [...options].sort((a, b) => Number(Boolean(last?.[b.id])) - Number(Boolean(last?.[a.id])));
  const planDay = settings?.weeklyPlan[weekday];
  const planned = planDay?.items.some((i) => i.exerciseId === row.exercise.id) ?? false;

  function swap(exerciseId: string) {
    startTransition(async () => {
      const result = await mutate(async (db) => {
        const added = await addExerciseToWorkout(db, workoutId, exerciseId);
        // Sets already logged stay; an untouched exercise is replaced.
        if (row.sets.length === 0) await removeWorkoutExercise(db, row.id);
        await setCurrentExercise(db, workoutId, added);
        if (inPlan && planned && planDay) {
          await updatePlanDay(db, weekday, {
            ...planDay,
            items: planDay.items.map((i) => (i.exerciseId === row.exercise.id ? { ...i, exerciseId } : i)),
          });
        }
      });
      if (!result.ok) return void toast.error(result.error);
      setOpen(false);
    });
  }

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <button
          type="button"
          aria-label={`Swap ${row.exercise.name}`}
          className="bg-card flex size-11 items-center justify-center rounded-full"
        >
          <ArrowLeftRight className="size-[18px]" />
        </button>
      </SheetTrigger>
      <SheetContent side="bottom" className="bg-card max-h-[85dvh] gap-4 rounded-t-[28px] px-5 pb-[calc(env(safe-area-inset-bottom)+1.5rem)]">
        <SheetHeader className="p-0 pt-5 text-left">
          <SheetTitle className="font-heading text-[32px] leading-none font-extrabold uppercase">
            {row.exercise.name} taken?
          </SheetTitle>
          <SheetDescription>
            {group ? `Same muscles (${group.toLowerCase()}). Pick one to do instead.` : 'This exercise has no muscle group, so there’s nothing to match it with. Set one in Exercises.'}
          </SheetDescription>
        </SheetHeader>

        {planned && options.length > 0 && (
          <div className="bg-background grid grid-cols-2 gap-1 rounded-[14px] p-1" role="group" aria-label="Swap for">
            {[
              { value: false, label: 'Just today' },
              { value: true, label: 'Replace in my plan' },
            ].map(({ value, label }) => (
              <button
                key={label}
                type="button"
                aria-pressed={inPlan === value}
                onClick={() => setInPlan(value)}
                className={cn(
                  'h-10 rounded-[10px] text-sm',
                  inPlan === value ? 'bg-chalk text-chalk-foreground font-bold' : 'text-muted-foreground font-semibold',
                )}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        <ul className="-mx-1 space-y-2 overflow-y-auto px-1" aria-busy={pending}>
          {sorted.map((e, i) => {
            const previous = last?.[e.id];
            return (
              <li key={e.id}>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => swap(e.id)}
                  className={cn(
                    'bg-secondary flex w-full items-center justify-between gap-3 rounded-2xl px-4 py-3.5 text-left',
                    i === 0 && previous && 'ring-primary ring-2',
                  )}
                >
                  <span className="min-w-0 truncate font-bold">{e.name}</span>
                  <span
                    className={cn('shrink-0 text-[13px] tabular-nums', previous ? 'font-semibold' : 'text-muted-foreground')}
                  >
                    {previous ? `Last: ${formatSet(previous.sets[0]!)}` : 'New'}
                  </span>
                </button>
              </li>
            );
          })}
          {group && options.length === 0 && (
            <li className="text-muted-foreground text-sm">No other {group.toLowerCase()} exercises yet. Add one in Exercises.</li>
          )}
        </ul>

        {onLater && (
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onLater();
            }}
            className="border-input h-12 shrink-0 rounded-[14px] border font-bold"
          >
            Do it later in the session
          </button>
        )}
      </SheetContent>
    </Sheet>
  );
}
