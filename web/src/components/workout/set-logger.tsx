'use client';

import { Check, Minus, Plus, SlidersHorizontal } from 'lucide-react';
import { useId, useState, useTransition } from 'react';
import { toast } from 'sonner';

import { Spinner } from '@/components/ui/spinner';
import { addSet } from '@/local/mutations';
import { useLocal } from '@/local/provider';
import type { ExerciseSession, SetRow, WorkoutExerciseRow } from '@/local/queries';
import type { PlanItem } from '@/lib/plan';
import { parseRepRange } from '@/lib/progression';
import { suggestWithProgression } from '@/lib/suggest';
import { cn } from '@/lib/utils';
import { formatNumber, formatSeconds, formatSet, WEIGHT_STEP, type WeightUnit } from '@/lib/units';

import { EditSetDialog } from './edit-set-dialog';
import { parseSetForm, SetForm } from './set-form';

/**
 * Logging the current exercise in one tap: the set comes pre-filled (the
 * previous set, last time's, or a step up when last time earned it), so
 * the big button logs it as is. Change only what's different.
 */
export function SetLogger({
  row,
  lastTime,
  defaultUnit,
  target,
  onLogged,
}: {
  row: WorkoutExerciseRow;
  lastTime: ExerciseSession | undefined;
  defaultUnit: WeightUnit;
  target?: PlanItem;
  onLogged: (setId: string) => void;
}) {
  const { mutate } = useLocal();
  const suggestion = suggestWithProgression(row.sets, lastTime?.sets, target, defaultUnit);
  const timed = suggestion.reps === null && suggestion.durationSec !== null;
  const [detailed, setDetailed] = useState(timed);
  const [editing, setEditing] = useState<SetRow | null>(null);

  async function log(values: Parameters<typeof parseSetForm>[0]) {
    const input = parseSetForm(values);
    if (!input.ok) return input;
    const result = await mutate((db) => addSet(db, row.id, input.data));
    if (result.ok) onLogged(result.data);
    return result.ok ? ({ ok: true } as const) : result;
  }

  return (
    <div className="space-y-4">
      <SetChips row={row} target={target} onEdit={setEditing} />
      {detailed ? (
        <SetForm
          key={`${row.sets.length}-${lastTime ? 'last' : 'none'}`}
          initial={suggestion}
          submitLabel={`Log set ${row.sets.length + 1}`}
          onSubmit={log}
        />
      ) : (
        <QuickSet
          // Remount after each logged set so it pre-fills the next one, and when
          // last time's sets arrive (they load just after a new workout opens).
          key={`${row.sets.length}-${lastTime ? 'last' : 'none'}`}
          initial={suggestion}
          hint={hintFor(suggestion.progressedFrom, suggestion.unit, lastTime)}
          repRange={target ? parseRepRange(target.reps) : null}
          onLog={log}
        />
      )}
      {!timed && (
        <button
          type="button"
          onClick={() => setDetailed((d) => !d)}
          className="text-muted-foreground mx-auto flex min-h-11 items-center gap-1.5 text-sm font-semibold"
        >
          <SlidersHorizontal className="size-4" /> {detailed ? 'Quick log' : 'Time, RPE or notes'}
        </button>
      )}
      <EditSetDialog set={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

function hintFor(progressedFrom: number | null, unit: WeightUnit, lastTime: ExerciseSession | undefined): string | null {
  if (progressedFrom !== null) return `Up from ${formatNumber(progressedFrom, 2)} ${unit} — you hit the top of your range last time`;
  if (lastTime) return `Last time: ${lastTime.sets.map((s) => formatSet(s)).join(', ')}`;
  return null;
}

/** Done sets in chalk, the one now in orange, the rest of the plan dashed. */
function SetChips({ row, target, onEdit }: { row: WorkoutExerciseRow; target?: PlanItem; onEdit: (set: SetRow) => void }) {
  const count = Math.max(target?.sets ?? 0, row.sets.length + 1);
  return (
    <ol className="grid grid-cols-3 gap-2" aria-label="Sets">
      {Array.from({ length: count }, (_, i) => {
        const set = row.sets[i];
        const now = i === row.sets.length;
        const className = cn(
          'flex h-13 w-full flex-col items-center justify-center rounded-xl',
          set ? 'bg-chalk text-chalk-foreground' : now ? 'border-primary border-2' : 'border-input border-[1.5px] border-dashed',
        );
        const content = (
          <>
            <span
              className={cn(
                'text-[11px] font-bold tracking-wider uppercase',
                now ? 'text-primary' : !set && 'text-muted-foreground',
              )}
            >
              Set {i + 1}
              {set ? ' ✓' : now ? ' · now' : ''}
            </span>
            <span className={cn('text-[15px] font-bold tabular-nums', !set && 'text-muted-foreground')}>
              {set ? shortSet(set) : '—'}
            </span>
          </>
        );
        return (
          <li key={i} aria-current={now ? 'step' : undefined}>
            {set ? (
              <button type="button" className={className} onClick={() => onEdit(set)} aria-label={`Edit set ${i + 1}: ${formatSet(set)}`}>
                {content}
              </button>
            ) : (
              <div className={className}>{content}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

const shortSet = (s: { weight: number | null; reps: number | null; durationSec: number | null }) =>
  `${s.weight === null ? 'BW' : s.weight}${s.reps !== null ? ` × ${s.reps}` : ''}${
    s.reps === null && s.durationSec !== null ? ` · ${formatSeconds(s.durationSec)}` : ''
  }`;

type Values = { weight: number | null; unit: WeightUnit; reps: number | null };

function QuickSet({
  initial,
  hint,
  repRange,
  onLog,
}: {
  initial: Values;
  hint: string | null;
  repRange: { min: number; max: number } | null;
  onLog: (values: Parameters<typeof parseSetForm>[0]) => Promise<{ ok: true } | { ok: false; error: string }>;
}) {
  const id = useId();
  const [weight, setWeight] = useState(initial.weight === null ? '' : String(initial.weight));
  const [unit, setUnit] = useState(initial.unit);
  const [reps, setReps] = useState<number | null>(initial.reps);
  const [pending, startTransition] = useTransition();

  // Chips around the pre-filled reps (or the plan's range), fixed so they don't move under your thumb.
  const [chips] = useState(() => {
    const center = initial.reps ?? repRange?.max ?? 10;
    const low = Math.max(1, Math.min(center - 2, repRange?.min ?? center - 2));
    return Array.from({ length: 5 }, (_, i) => low + i);
  });
  const [other, setOther] = useState(reps !== null && !chips.includes(reps));

  function step(direction: 1 | -1) {
    const current = Number(weight.replace(',', '.')) || 0;
    const next = Math.max(0, current + direction * WEIGHT_STEP[unit]);
    setWeight(next === 0 ? '' : formatNumber(next, 2));
  }

  function submit() {
    startTransition(async () => {
      const result = await onLog({
        weight,
        unit,
        reps: reps === null ? '' : String(reps),
        durationSec: '',
        rpe: '',
        notes: '',
      });
      if (!result.ok) toast.error(result.error);
    });
  }

  const weightLabel = weight.trim() === '' ? 'BW' : `${weight} ${unit}`;

  return (
    <div className="space-y-4">
      <section className="bg-card space-y-2 rounded-[20px] p-4">
        <div className="flex items-center justify-between">
          <label htmlFor={`${id}-weight`} className="text-muted-foreground text-[13px] font-semibold">
            Weight
          </label>
          <button
            type="button"
            onClick={() => setUnit(unit === 'kg' ? 'lb' : 'kg')}
            className="text-muted-foreground -my-2 min-h-11 px-2 text-[13px] font-semibold"
            aria-label={`Unit: ${unit}. Switch to ${unit === 'kg' ? 'lb' : 'kg'}`}
          >
            {unit} ⇄
          </button>
        </div>
        <div className="flex items-center justify-between gap-2">
          <RoundButton label={`Less weight by ${WEIGHT_STEP[unit]} ${unit}`} onClick={() => step(-1)}>
            <Minus className="size-6" />
          </RoundButton>
          {/* The number shrinks to fit the space between the buttons ("100" or "112.5" on a small phone). */}
          <div className="flex min-w-0 flex-1 items-baseline justify-center gap-1 [container-type:inline-size]">
            <input
              id={`${id}-weight`}
              inputMode="decimal"
              autoComplete="off"
              placeholder="BW"
              value={weight}
              onChange={(e) => setWeight(e.target.value)}
              style={{
                width: `${digitWidth(weight || 'BW')}em`,
                fontSize: `min(88px, calc((100cqw - 32px) / ${digitWidth(weight || 'BW')}))`,
              }}
              className="font-heading placeholder:text-muted-foreground min-w-0 bg-transparent text-center leading-[0.95] font-black tabular-nums outline-none"
            />
            <span className="text-muted-foreground w-7 shrink-0 text-lg font-bold">{weight.trim() ? unit : ''}</span>
          </div>
          <RoundButton label={`More weight by ${WEIGHT_STEP[unit]} ${unit}`} onClick={() => step(1)}>
            <Plus className="size-6" />
          </RoundButton>
        </div>
        {hint && <p className="text-primary text-center text-sm font-semibold">{hint}</p>}
      </section>

      <fieldset className="space-y-2">
        <legend className="text-muted-foreground mb-2 text-[13px] font-semibold">Reps you did</legend>
        <div className="grid grid-cols-6 gap-1.5">
          {chips.map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={!other && reps === n}
              onClick={() => {
                setOther(false);
                setReps(n);
              }}
              className={cn(
                'font-heading h-14 rounded-[14px] text-2xl font-extrabold tabular-nums',
                !other && reps === n ? 'bg-primary text-primary-foreground' : 'border-input border',
              )}
            >
              {n}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={other}
            aria-label="Other rep count"
            onClick={() => setOther(true)}
            className={cn(
              'h-14 rounded-[14px] text-[15px] font-semibold',
              other ? 'bg-primary text-primary-foreground' : 'border-input text-muted-foreground border',
            )}
          >
            …
          </button>
        </div>
        {other && (
          <div className="flex items-center gap-2">
            <label htmlFor={`${id}-reps`} className="text-muted-foreground text-sm font-semibold">
              Reps
            </label>
            <RoundButton label="One rep less" small onClick={() => setReps(Math.max(1, (reps ?? 1) - 1))}>
              <Minus />
            </RoundButton>
            <input
              id={`${id}-reps`}
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="off"
              value={reps ?? ''}
              onChange={(e) => setReps(e.target.value === '' ? null : Math.max(0, Math.floor(Number(e.target.value)) || 0))}
              className="bg-card border-input h-11 w-20 rounded-xl border text-center text-lg font-bold tabular-nums"
            />
            <RoundButton label="One rep more" small onClick={() => setReps((reps ?? 0) + 1)}>
              <Plus />
            </RoundButton>
          </div>
        )}
      </fieldset>

      <button
        type="button"
        onClick={submit}
        disabled={pending || !reps}
        className="bg-primary text-primary-foreground font-heading flex h-[72px] w-full items-center justify-center gap-3 rounded-[18px] text-[30px] font-extrabold uppercase disabled:opacity-50"
      >
        {pending ? <Spinner className="size-6" /> : <Check className="size-7" strokeWidth={3} />}
        Done · {weightLabel} × {reps ?? '?'}
      </button>
    </div>
  );
}

/** Width of the weight text in ems: digits are about 0.74em in the heavy face (with room to spare), the decimal point less. */
function digitWidth(text: string): number {
  let width = 0;
  for (const ch of text) width += ch === '.' || ch === ',' ? 0.34 : 0.74;
  return Math.max(1.4, Math.round(width * 100) / 100);
}

function RoundButton({
  label,
  onClick,
  small,
  children,
}: {
  label: string;
  onClick: () => void;
  small?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={cn('bg-secondary flex shrink-0 items-center justify-center rounded-full', small ? 'size-11' : 'size-12 min-[360px]:size-14')}
    >
      {children}
    </button>
  );
}
