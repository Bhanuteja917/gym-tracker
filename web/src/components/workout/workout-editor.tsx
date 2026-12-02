'use client';

import { ArrowDownUp, ArrowLeft, Check, ChevronRight, MoreHorizontal, Play, RotateCcw, Trash2, X } from 'lucide-react';
import { type ReactNode, useState, useTransition } from 'react';
import { toast } from 'sonner';

import { LocalTime } from '@/components/local-time';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Textarea } from '@/components/ui/textarea';
import type { LocalExercise } from '@/local/db';
import {
  addExerciseToWorkout,
  deleteWorkout,
  finishWorkout,
  removeWorkoutExercise,
  resumeWorkout,
  setCurrentExercise,
  updateWorkoutNotes,
} from '@/local/mutations';
import { useLocal, useLocalQuery } from '@/local/provider';
import { type ExerciseSession, getCurrentExerciseId, type WorkoutDetail, type WorkoutExerciseRow } from '@/local/queries';
import { AppLink, navigate } from '@/local/router';
import { useNow } from '@/hooks/use-now';
import { formatDuration } from '@/lib/format';
import { formatTarget, type PlanItem, type Weekday } from '@/lib/plan';
import { suggestWithProgression } from '@/lib/suggest';
import { cn } from '@/lib/utils';
import { volumeKg } from '@/lib/progress';
import { convertWeight, formatNumber, formatSet, type WeightUnit } from '@/lib/units';
import { notesSchema } from '@/lib/validation';

import { ExerciseCard } from './exercise-card';
import { ExercisePicker } from './exercise-picker';
import { ReorderSheet } from './reorder-sheet';
import { DEFAULT_REST_SEC, loadRest, type Rest, RestTimer, saveRest } from './rest-timer';
import { SetLogger } from './set-logger';
import { SwapSheet } from './swap-sheet';
import { WorkoutReceipt } from './workout-receipt';

export function WorkoutEditor({
  workout,
  lastTime,
  defaultUnit,
  targets,
  exercises,
  weekday,
  dayTitle,
}: {
  workout: WorkoutDetail;
  lastTime: Record<string, ExerciseSession>;
  defaultUnit: WeightUnit;
  /** Planned sets × reps by exercise id. */
  targets: Record<string, PlanItem>;
  exercises: LocalExercise[];
  /** The plan day the workout was started on, and its name ("Upper"). */
  weekday: Weekday;
  dayTitle: string;
}) {
  const { mutate } = useLocal();
  const [pending, startTransition] = useTransition();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [reordering, setReordering] = useState(false);
  const inProgress = workout.endedAt === null;
  // A finished workout's sets can still be edited; new sets only while in progress.
  const allSets = workout.exercises.flatMap((e) => e.sets);
  const volume = convertWeight(volumeKg(allSets), 'kg', defaultUnit);
  const currentId = useLocalQuery((db) => getCurrentExerciseId(db, workout.id), [workout.id]);

  // Exercises are kept in the order they were done (see addSet): done ones
  // first, numbered, then the ones not started yet.
  const done = workout.exercises.filter((e) => e.sets.length > 0);
  const orderOf = (row: WorkoutExerciseRow) => (row.sets.length > 0 ? done.indexOf(row) + 1 : undefined);
  // The current exercise: the one marked, else the one a set was last logged for.
  const lastLogged = allSets.reduce<(typeof allSets)[number] | undefined>(
    (latest, s) => (!latest || s.completedAt > latest.completedAt ? s : latest),
    undefined,
  );
  const current = inProgress
    ? (workout.exercises.find((e) => e.id === currentId) ??
      workout.exercises.find((e) => e.id === lastLogged?.workoutExerciseId) ??
      // Nothing marked yet (a new workout): the first one, no extra tap to start.
      workout.exercises.find((e) => e.sets.length === 0))
    : undefined;
  const upNext = workout.exercises.filter((e) => e.sets.length === 0 && e !== current);
  const now = useNow(1000);

  const [rest, setRestState] = useState<Rest | null>(() => (inProgress ? loadRest(workout.id) : null));
  const setRest = (next: Rest | null) => {
    setRestState(next);
    saveRest(workout.id, next);
  };
  const restRow = rest ? workout.exercises.find((e) => e.sets.some((s) => s.id === rest.setId)) : undefined;
  const restSet = restRow?.sets.find((s) => s.id === rest?.setId);

  // One segment per planned set (or per logged set, past the plan) across the workout.
  const segments = workout.exercises.reduce((n, e) => n + Math.max(targets[e.exercise.id]?.sets ?? 0, e.sets.length), 0);

  function makeCurrent(row: WorkoutExerciseRow) {
    startTransition(async () => {
      const result = await mutate((db) => setCurrentExercise(db, workout.id, row.id));
      if (!result.ok) return void toast.error(result.error);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  function removeUpNext(row: WorkoutExerciseRow) {
    startTransition(async () => {
      const result = await mutate((db) => removeWorkoutExercise(db, row.id));
      if (!result.ok) toast.error(result.error);
    });
  }

  const card = (row: WorkoutExerciseRow, props: { editable: boolean; onContinue?: () => void }) => (
    <ExerciseCard
      key={row.id}
      row={row}
      lastTime={lastTime[row.exercise.id]}
      defaultUnit={defaultUnit}
      target={targets[row.exercise.id]}
      order={orderOf(row)}
      {...props}
    />
  );

  function finish() {
    startTransition(async () => {
      const result = await mutate((db) => finishWorkout(db, workout.id));
      if (!result.ok) return void toast.error(result.error);
      if (result.data.discarded) {
        toast('Workout discarded: it had no sets.');
        navigate('/', { replace: true });
      } else {
        setRest(null);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
  }

  function resume() {
    startTransition(async () => {
      const result = await mutate((db) => resumeWorkout(db, workout.id));
      if (!result.ok) toast.error(result.error);
    });
  }

  function remove() {
    startTransition(async () => {
      const result = await mutate((db) => deleteWorkout(db, workout.id));
      if (result.ok) navigate('/', { replace: true });
      else toast.error(result.error);
    });
  }

  const menu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="bg-card size-11 rounded-full" aria-label="Workout options" disabled={pending}>
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {done.length > 1 && (
          <DropdownMenuItem onSelect={() => setReordering(true)}>
            <ArrowDownUp /> Change exercise order
          </DropdownMenuItem>
        )}
        {!inProgress && (
          <DropdownMenuItem onSelect={resume}>
            <RotateCcw /> Resume workout
          </DropdownMenuItem>
        )}
        <DropdownMenuItem variant="destructive" onSelect={() => setConfirmDelete(true)}>
          <Trash2 /> Delete workout
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const currentTarget = current ? targets[current.exercise.id] : undefined;
  const restNext = (() => {
    if (!current) return null;
    // Another set comes next unless the plan's sets for this exercise are done:
    // with no target from the plan, there's no telling, so offer the next set.
    const remaining = currentTarget ? currentTarget.sets - current.sets.length : Infinity;
    if (remaining > 0 || !upNext[0]) {
      const next = suggestWithProgression(current.sets, lastTime[current.exercise.id]?.sets, currentTarget, defaultUnit);
      return {
        label: currentTarget ? `Set ${current.sets.length + 1} of ${Math.max(currentTarget.sets, current.sets.length + 1)}` : `Set ${current.sets.length + 1}`,
        exercise: current.exercise.name,
        detail: formatSet({ ...next, rpe: null }),
        then: upNext[0]?.exercise.name,
        action: 'Ready',
        go: () => setRest(null),
      };
    }
    return {
      label: 'Next exercise',
      detail: upNext[0].exercise.name,
      action: 'Start',
      go: () => {
        setRest(null);
        makeCurrent(upNext[0]!);
      },
    };
  })();

  return (
    <div className="space-y-5">
      {inProgress ? (
        <header className="space-y-3 pt-4">
          <div className="flex items-center justify-between gap-2">
            <AppLink href="/" aria-label="Back to today" className="bg-card flex size-11 items-center justify-center rounded-full">
              <X className="size-[18px]" />
            </AppLink>
            <p className="text-muted-foreground min-w-0 truncate text-sm font-semibold tabular-nums">
              {current && workout.exercises.length > 0 && `Exercise ${workout.exercises.indexOf(current) + 1} of ${workout.exercises.length} · `}
              {formatClock(now.getTime() - workout.startedAt.getTime())}
              {workout.unsynced && ' · not synced'}
            </p>
            <div className="flex items-center gap-2">
              {current && (
                <SwapSheet
                  workoutId={workout.id}
                  row={current}
                  weekday={weekday}
                  exercises={exercises}
                  inWorkout={new Set(workout.exercises.map((e) => e.exercise.id))}
                  onLater={upNext[0] ? () => makeCurrent(upNext[0]!) : undefined}
                />
              )}
              {menu}
            </div>
          </div>
          {segments > 1 && (
            <div className="flex gap-[3px]" role="progressbar" aria-label="Sets done" aria-valuemin={0} aria-valuemax={segments} aria-valuenow={allSets.length}>
              {Array.from({ length: segments }, (_, i) => (
                <div
                  key={i}
                  className={cn('h-1 flex-1 rounded-full', i < allSets.length ? 'bg-chalk' : i === allSets.length ? 'bg-primary' : 'bg-border')}
                />
              ))}
            </div>
          )}
        </header>
      ) : (
        <header className="flex items-center justify-between pt-4">
          <AppLink href="/" aria-label="Back" className="bg-card flex size-11 items-center justify-center rounded-full">
            <ArrowLeft className="size-[18px]" />
          </AppLink>
          <p className="text-muted-foreground text-sm font-semibold">
            <LocalTime date={workout.startedAt} format="day" /> · <LocalTime date={workout.startedAt} format="time" />
            {workout.unsynced && ' · not synced'}
          </p>
          {menu}
        </header>
      )}

      {!inProgress && (
        <>
          <WorkoutReceipt workout={workout} dayTitle={dayTitle} lastTime={lastTime} targets={targets} />
          {workout.endedAt && allSets.length > 0 && (
            <p className="text-muted-foreground text-sm">
              {formatDuration(workout.endedAt.getTime() - workout.startedAt.getTime())} · {allSets.length} sets
              {volume > 0 ? ` · ${formatNumber(volume, 0)} ${defaultUnit} lifted` : ''}. Tap a set to fix it.
            </p>
          )}
          {workout.exercises.map((row) => card(row, { editable: false }))}
        </>
      )}

      {inProgress && (
        <>
          {current ? (
            <section aria-label="Now" className="space-y-4">
              <div className="space-y-1.5">
                <p className="text-muted-foreground text-xs font-bold tracking-[0.12em] uppercase">
                  {[current.exercise.muscleGroup, currentTarget && `Target ${formatTarget(currentTarget)}`].filter(Boolean).join(' · ') || 'Now'}
                </p>
                <h1 className="font-heading text-[44px] leading-[0.95] font-extrabold uppercase">
                  <AppLink href={`/exercise?id=${current.exercise.id}`}>{current.exercise.name}</AppLink>
                </h1>
              </div>
              {rest && restNext ? (
                <RestTimer
                  rest={rest}
                  set={restSet}
                  exerciseName={restRow?.exercise.name}
                  setNumber={restRow && restSet ? restRow.sets.indexOf(restSet) + 1 : 0}
                  next={restNext}
                  onChange={setRest}
                  onSkip={() => setRest(null)}
                  onNext={restNext.go}
                />
              ) : (
                <SetLogger
                  row={current}
                  lastTime={lastTime[current.exercise.id]}
                  defaultUnit={defaultUnit}
                  target={currentTarget}
                  onLogged={(setId) =>
                    setRest({ setId, endsAt: Date.now() + DEFAULT_REST_SEC * 1000, totalSec: DEFAULT_REST_SEC })
                  }
                />
              )}
              {!rest && upNext[0] && (
                <NextButton
                  name={upNext[0].exercise.name}
                  // Stands out once the planned sets are done.
                  ready={current.sets.length > 0 && current.sets.length >= (currentTarget?.sets ?? Infinity)}
                  disabled={pending}
                  onClick={() => makeCurrent(upNext[0]!)}
                />
              )}
            </section>
          ) : (
            <p className="bg-card rounded-xl p-4 text-sm">
              {workout.exercises.length > 0
                ? 'All planned exercises have sets. Add another below, or finish the workout.'
                : 'Add your first exercise to start logging.'}
            </p>
          )}

          {upNext.length > 0 && (
            <section aria-label="Still to do" className="space-y-2">
              <SectionLabel>Still to do · {upNext.length}</SectionLabel>
              <ul className="bg-card divide-y rounded-xl" aria-busy={pending}>
                {upNext.map((row) => (
                  <UpNextRow
                    key={row.id}
                    row={row}
                    target={targets[row.exercise.id]}
                    lastTime={lastTime[row.exercise.id]}
                    disabled={pending}
                    onStart={() => makeCurrent(row)}
                    onRemove={() => removeUpNext(row)}
                  />
                ))}
              </ul>
            </section>
          )}

          <ExercisePicker
            exercises={exercises}
            onPick={async (db, id) => setCurrentExercise(db, workout.id, await addExerciseToWorkout(db, workout.id, id))}
          />

          {done.some((row) => row !== current) && (
            <section aria-label="Done" className="space-y-2">
              <div className="flex items-center justify-between">
                <SectionLabel>Done</SectionLabel>
                {done.length > 1 && (
                  <Button variant="ghost" size="sm" className="-my-1" onClick={() => setReordering(true)}>
                    <ArrowDownUp /> Change order
                  </Button>
                )}
              </div>
              {done
                .filter((row) => row !== current)
                .map((row) => card(row, { editable: false, onContinue: () => makeCurrent(row) }))}
            </section>
          )}
        </>
      )}

      <NotesField workoutId={workout.id} initial={workout.notes} />

      {inProgress && (
        <Button
          size="lg"
          variant={upNext.length === 0 && !current ? 'default' : 'secondary'}
          className="font-heading h-14 w-full rounded-2xl text-2xl font-extrabold uppercase"
          onClick={finish}
          disabled={pending}
        >
          <Check className="size-6" strokeWidth={3} /> Finish workout
        </Button>
      )}

      <ReorderSheet workoutId={workout.id} done={done} open={reordering} onOpenChange={setReordering} />

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this workout?</AlertDialogTitle>
            <AlertDialogDescription>All its sets are deleted too. This can’t be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-white" onClick={remove}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function NextButton({
  name,
  ready,
  disabled,
  onClick,
}: {
  name: string;
  ready: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      variant={ready ? 'default' : 'outline'}
      size="lg"
      className="h-13 w-full justify-between rounded-2xl text-base"
      disabled={disabled}
      onClick={onClick}
    >
      <span className="truncate">
        Next: <span className="font-semibold">{name}</span>
      </span>
      <ChevronRight />
    </Button>
  );
}

/** Elapsed time as "4:12" or "1:04:12". */
function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

function SectionLabel({ children }: { children: ReactNode }) {
  return <h2 className="text-muted-foreground font-sans text-xs font-bold tracking-[0.12em] uppercase">{children}</h2>;
}

/** An exercise not started yet: its target and last time, and a button to start it. */
function UpNextRow({
  row,
  target,
  lastTime,
  disabled,
  onStart,
  onRemove,
}: {
  row: WorkoutExerciseRow;
  target?: PlanItem;
  lastTime?: ExerciseSession;
  disabled: boolean;
  onStart: () => void;
  onRemove: () => void;
}) {
  return (
    <li className="flex items-center gap-2 py-2 pr-2 pl-4">
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{row.exercise.name}</p>
        <p className="text-muted-foreground truncate text-xs">
          {[target && `Plan: ${formatTarget(target)}`, lastTime && `Last: ${lastTime.sets.map((s) => formatSet(s)).join(', ')}`]
            .filter(Boolean)
            .join(' · ') || row.exercise.muscleGroup}
        </p>
      </div>
      <Button
        variant="ghost"
        size="icon"
        className="text-muted-foreground size-9"
        aria-label={`Remove ${row.exercise.name}`}
        disabled={disabled}
        onClick={onRemove}
      >
        <Trash2 />
      </Button>
      <Button size="sm" disabled={disabled} onClick={onStart} aria-label={`Start ${row.exercise.name}`}>
        <Play /> Start
      </Button>
    </li>
  );
}

/** Saved on the device as you type (debounced) and when you leave the field. */
function NotesField({ workoutId, initial }: { workoutId: string; initial: string | null }) {
  const { mutate } = useLocal();
  const [value, setValue] = useState(initial ?? '');
  const [timer, setTimer] = useState<ReturnType<typeof setTimeout> | null>(null);

  async function save(text: string) {
    const parsed = notesSchema.safeParse(text);
    if (!parsed.success) return void toast.error('Notes are too long');
    const result = await mutate((db) => updateWorkoutNotes(db, workoutId, parsed.data));
    if (!result.ok) toast.error(result.error);
  }

  function change(text: string) {
    setValue(text);
    if (timer) clearTimeout(timer);
    setTimer(setTimeout(() => void save(text), 1000));
  }

  return (
    <Textarea
      aria-label="Workout notes"
      placeholder="Notes"
      value={value}
      onChange={(e) => change(e.target.value)}
      onBlur={() => {
        if (timer) clearTimeout(timer);
        void save(value);
      }}
      rows={2}
    />
  );
}
