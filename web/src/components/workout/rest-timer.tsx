'use client';

import { ArrowRight, Check } from 'lucide-react';
import { useEffect, useRef, useState, useTransition } from 'react';
import { toast } from 'sonner';

import { updateSet } from '@/local/mutations';
import { useLocal } from '@/local/provider';
import type { SetRow } from '@/local/queries';
import { FEEL_RPE, type Feel, feelOf } from '@/lib/progression';
import { cn } from '@/lib/utils';
import { formatSeconds, formatSet } from '@/lib/units';

export const DEFAULT_REST_SEC = 120;

/** A rest after a set: when it ends, kept per workout so a reload doesn't lose it. */
export type Rest = { setId: string; endsAt: number; totalSec: number };

const storageKey = (workoutId: string) => `setstack:rest:${workoutId}`;

export function loadRest(workoutId: string): Rest | null {
  try {
    const raw = window.sessionStorage.getItem(storageKey(workoutId));
    const rest = raw ? (JSON.parse(raw) as Rest) : null;
    // A rest long over (left the app mid-workout) isn't worth showing.
    return rest && Date.now() - rest.endsAt < 10 * 60_000 ? rest : null;
  } catch {
    return null;
  }
}

export function saveRest(workoutId: string, rest: Rest | null): void {
  try {
    if (rest) window.sessionStorage.setItem(storageKey(workoutId), JSON.stringify(rest));
    else window.sessionStorage.removeItem(storageKey(workoutId));
  } catch {
    // Private mode or storage blocked: the timer still works, it just won't survive a reload.
  }
}

const FEELS: { value: Feel; label: string }[] = [
  { value: 'easy', label: 'Easy' },
  { value: 'solid', label: 'Solid' },
  { value: 'grind', label: 'Grind' },
];

/**
 * The rest between sets, as the main screen: a big countdown that fills up,
 * how the set felt (saved as its RPE), and the next set ready to go.
 */
export function RestTimer({
  rest,
  set,
  exerciseName,
  setNumber,
  next,
  onChange,
  onSkip,
  onNext,
}: {
  rest: Rest;
  set: SetRow | undefined;
  /** The exercise the set was for, so the screen says which one even when scrolled. */
  exerciseName?: string;
  setNumber: number;
  /** What comes after the rest, e.g. "Set 3 of 3" and "42.5 kg × 9". */
  next: { label: string; exercise?: string; detail: string; then?: string; action: string };
  onChange: (rest: Rest) => void;
  /** Ends the rest and goes back to logging this exercise: Skip, and when the time is up. */
  onSkip: () => void;
  /** The "up next" card: the next set, or the next exercise once this one's sets are done. */
  onNext: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const buzzed = useRef(false);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);

  const left = Math.max(0, Math.ceil((rest.endsAt - now) / 1000));
  const over = left === 0;
  const progress = Math.min(1, 1 - left / rest.totalSec);

  // Time's up: buzz and go back to the set logger, so the next set is one tap away.
  useEffect(() => {
    if (!over || buzzed.current) return;
    buzzed.current = true;
    try {
      navigator.vibrate?.([200, 100, 200]);
    } catch {
      // Not supported (iOS): the screen change is the cue.
    }
    onSkip();
  }, [over, onSkip]);

  function adjust(seconds: number) {
    const endsAt = Math.max(Date.now(), rest.endsAt + seconds * 1000);
    buzzed.current = endsAt <= Date.now() ? buzzed.current : false;
    onChange({ ...rest, endsAt, totalSec: Math.max(15, rest.totalSec + seconds) });
  }

  return (
    <div className="space-y-4">
      {set && (
        <p className="flex items-center gap-2.5 text-[15px] font-semibold">
          <span className="bg-chalk text-chalk-foreground flex size-7 shrink-0 items-center justify-center rounded-full">
            <Check className="size-4" strokeWidth={3} />
          </span>
          <span className="min-w-0">
            {exerciseName && <span className="block truncate">{exerciseName}</span>}
            <span className={cn('block', exerciseName && 'text-muted-foreground text-sm font-medium')}>
              Set {setNumber} logged · <span className="tabular-nums">{formatSet({ ...set, rpe: null })}</span>
            </span>
          </span>
        </p>
      )}

      <section
        className="bg-card relative flex h-[300px] flex-col items-center justify-center overflow-hidden rounded-[28px]"
        aria-live="polite"
        aria-label={over ? 'Rest over' : `Rest, ${formatSeconds(left)} left`}
      >
        <div
          className={cn('absolute inset-x-0 bottom-0 transition-[height] duration-300', over ? 'bg-primary/30' : 'bg-primary/15')}
          style={{ height: `${progress * 100}%` }}
        />
        <div className="bg-primary absolute inset-x-0 h-[3px] transition-[bottom] duration-300" style={{ bottom: `${progress * 100}%` }} />
        <span className="text-muted-foreground relative text-[13px] font-bold tracking-[0.15em] uppercase">
          {over ? 'Go' : 'Rest'}
        </span>
        <span className="font-heading relative text-[150px] leading-[0.85] font-black tabular-nums">{formatSeconds(left)}</span>
        <span className="text-muted-foreground relative text-sm font-semibold">of {formatSeconds(rest.totalSec)}</span>
      </section>

      <div className="grid grid-cols-3 gap-2">
        <button type="button" onClick={() => adjust(-15)} className="border-input h-12 rounded-[14px] border font-bold">
          −15s
        </button>
        <button type="button" onClick={() => adjust(30)} className="border-input h-12 rounded-[14px] border font-bold">
          +30s
        </button>
        <button type="button" onClick={onSkip} className="border-input h-12 rounded-[14px] border font-bold">
          Skip
        </button>
      </div>

      {set && set.reps !== null && <FeelPicker key={set.id} set={set} setNumber={setNumber} />}

      <button
        type="button"
        onClick={onNext}
        className={cn(
          'flex w-full items-center justify-between rounded-[20px] border-2 px-[18px] py-4 text-left',
          over ? 'bg-primary text-primary-foreground border-primary' : 'border-primary',
        )}
      >
        <span className="min-w-0">
          <span className={cn('block text-xs font-bold tracking-[0.12em] uppercase', !over && 'text-primary')}>
            Up next · {next.label}
          </span>
          {next.exercise && <span className="block truncate text-[15px] font-bold">{next.exercise}</span>}
          <span className="font-heading block truncate text-[30px] leading-tight font-extrabold tabular-nums">
            {next.detail}
          </span>
          {next.then && (
            <span className={cn('block truncate text-[13px]', !over && 'text-muted-foreground')}>After that: {next.then}</span>
          )}
        </span>
        <span className="flex shrink-0 items-center gap-1.5 font-bold">
          {next.action} <ArrowRight className="size-5" />
        </span>
      </button>
    </div>
  );
}

/** Easy / Solid / Grind for the set just logged. Two Grinds hold the weight next time. */
function FeelPicker({ set, setNumber }: { set: SetRow; setNumber: number }) {
  const { mutate } = useLocal();
  const [, startTransition] = useTransition();
  const current = feelOf(set.rpe);

  function pick(feel: Feel) {
    startTransition(async () => {
      const rpe = current === feel ? null : FEEL_RPE[feel];
      const result = await mutate((db) =>
        updateSet(db, set.id, {
          weight: set.weight,
          unit: set.unit,
          reps: set.reps,
          durationSec: set.durationSec,
          rpe,
          notes: set.notes,
        }),
      );
      if (!result.ok) toast.error(result.error);
    });
  }

  return (
    <fieldset className="space-y-2">
      <legend className="mb-2 text-sm font-semibold">How did set {setNumber} feel?</legend>
      <div className="bg-card grid grid-cols-3 gap-1.5 rounded-2xl p-1">
        {FEELS.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            aria-pressed={current === value}
            onClick={() => pick(value)}
            className={cn(
              'h-11 rounded-xl text-[15px] font-semibold',
              current === value ? 'bg-chalk text-chalk-foreground font-bold' : 'text-muted-foreground',
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="text-muted-foreground text-[13px]">Two “Grind” sets and next time holds the weight instead of adding.</p>
    </fieldset>
  );
}
