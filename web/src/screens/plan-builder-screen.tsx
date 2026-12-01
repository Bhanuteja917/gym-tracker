'use client';

import { ArrowDown, ArrowLeft, ArrowUp, Minus, Plus, Trash2, X } from 'lucide-react';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';

import { ListSkeleton } from '@/components/list-skeleton';
import { ExercisePicker } from '@/components/workout/exercise-picker';
import type { LocalExercise, LocalGoal, LocalPlan } from '@/local/db';
import { savePlanFromBuilder } from '@/local/mutations';
import { useLocal, useLocalQuery } from '@/local/provider';
import { getActivePlan, listExercises, listGoals } from '@/local/queries';
import { AppLink, navigate } from '@/local/router';
import { expectedValue } from '@/lib/pace';
import { MAX_PLAN_ITEMS, WEEKDAY_LABELS, WEEKDAYS, type Weekday } from '@/lib/plan';
import type { PlanDocDay, PlanDocItem, PlanMode } from '@/lib/plan-doc';
import { cn } from '@/lib/utils';

type Split = { name: string; why: string; titles: string[] };

const SPLITS: Record<number, Split[]> = {
  2: [
    { name: 'Full body A · B', why: 'Every muscle twice a week in two sessions.', titles: ['Full body A', 'Full body B'] },
    { name: 'Upper · Lower', why: 'Each muscle once; longer sessions.', titles: ['Upper', 'Lower'] },
  ],
  3: [
    { name: 'Full body A · B · C', why: 'Every muscle 3× a week. Best start.', titles: ['Full body A', 'Full body B', 'Full body C'] },
    { name: 'Push · Pull · Legs', why: 'Each muscle once; longer sessions.', titles: ['Push', 'Pull', 'Legs'] },
  ],
  4: [
    { name: 'Upper · Lower × 2', why: 'Each muscle twice. The classic.', titles: ['Upper A', 'Lower A', 'Upper B', 'Lower B'] },
    { name: 'Push · Pull · Legs · Upper', why: 'An extra upper-body day.', titles: ['Push', 'Pull', 'Legs', 'Upper'] },
  ],
  5: [
    { name: 'Upper · Lower · Push · Pull · Legs', why: 'Each muscle about twice a week.', titles: ['Upper', 'Lower', 'Push', 'Pull', 'Legs'] },
    { name: 'Push · Pull · Legs · Upper · Lower', why: 'The same, starting with PPL.', titles: ['Push', 'Pull', 'Legs', 'Upper', 'Lower'] },
  ],
  6: [
    { name: 'Push · Pull · Legs × 2', why: 'Each muscle twice; short days.', titles: ['Push A', 'Pull A', 'Legs A', 'Push B', 'Pull B', 'Legs B'] },
    { name: 'Upper · Lower × 3', why: 'Lots of practice on the big lifts.', titles: ['Upper A', 'Lower A', 'Upper B', 'Lower B', 'Upper C', 'Lower C'] },
  ],
};

const DEFAULT_DAYS: Record<number, Weekday[]> = {
  2: ['mon', 'thu'],
  3: ['mon', 'wed', 'fri'],
  4: ['mon', 'tue', 'thu', 'fri'],
  5: ['mon', 'tue', 'thu', 'fri', 'sat'],
  6: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'],
};

const REST_OPTIONS = [60, 90, 120, 150, 180, 240];

/** Build a new plan (`/plan/new`) or rework the active one (`/plan/new?id=`). */
export function PlanBuilderScreen({ id }: { id: string }) {
  const exercises = useLocalQuery(listExercises, []);
  const goals = useLocalQuery(listGoals, []);
  const active = useLocalQuery(getActivePlan, []);
  if (!exercises || !goals || active === undefined) return <ListSkeleton rows={4} className="mt-16" />;
  const editing = id && active?.id === id ? active : null;
  return <Builder key={id} editing={editing} exercises={exercises.filter((e) => !e.archived)} goals={goals} />;
}

const newId = () => crypto.randomUUID();
const emptyDay = (title: string, weekday: Weekday | null): PlanDocDay => ({ id: newId(), weekday, title, items: [] });

function Builder({ editing, exercises, goals }: { editing: LocalPlan | null; exercises: LocalExercise[]; goals: LocalGoal[] }) {
  const { mutate } = useLocal();
  const [pending, startTransition] = useTransition();
  const existing = editing?.days.filter((d) => d.items.length > 0) ?? [];
  const [step, setStep] = useState<1 | 2>(editing ? 2 : 1);
  const [count, setCount] = useState(existing.length >= 2 && existing.length <= 6 ? existing.length : 4);
  const [splitIndex, setSplitIndex] = useState<number | 'keep'>(editing ? 'keep' : 0);
  const [weekdays, setWeekdays] = useState<Weekday[]>(
    editing && editing.mode === 'weekdays' ? existing.map((d) => d.weekday!).filter(Boolean) : DEFAULT_DAYS[4],
  );
  const [rolling, setRolling] = useState(editing ? editing.mode === 'rolling' : true);
  const [days, setDays] = useState<PlanDocDay[]>(existing);
  const [tab, setTab] = useState(0);

  const split = splitIndex === 'keep' ? null : SPLITS[count]![splitIndex];
  const sortedWeekdays = WEEKDAYS.filter((d) => weekdays.includes(d));

  /** Step 1 → 2: lay the split onto days, keeping the exercises of days that already exist. */
  function toDays() {
    const titles = split ? split.titles : days.map((d) => d.title);
    setDays((before) =>
      titles.map((title, i) => {
        const keep = before[i];
        const weekday = sortedWeekdays[i] ?? null;
        return keep ? { ...keep, title: split ? title : keep.title, weekday } : emptyDay(title, weekday);
      }),
    );
    setTab(0);
    setStep(2);
  }

  function pickCount(n: number) {
    setCount(n);
    setSplitIndex(0);
    setWeekdays(DEFAULT_DAYS[n]!);
  }

  function toggleWeekday(d: Weekday) {
    if (weekdays.includes(d)) setWeekdays(weekdays.filter((w) => w !== d));
    else if (weekdays.length < count) setWeekdays([...weekdays, d]);
  }

  const updateDay = (i: number, patch: Partial<PlanDocDay>) =>
    setDays((all) => all.map((d, n) => (n === i ? { ...d, ...patch } : d)));
  const updateItem = (i: number, itemId: string, patch: Partial<PlanDocItem>) =>
    updateDay(i, { items: days[i]!.items.map((it) => (it.id === itemId ? { ...it, ...patch } : it)) });

  function addExercise(i: number, exerciseId: string) {
    setDays((all) =>
      all.map((d, n) =>
        n === i && d.items.length < MAX_PLAN_ITEMS
          ? {
              ...d,
              items: [
                ...d.items,
                { id: newId(), exerciseId, sets: 3, repMin: 8, repMax: 12, durationSec: null, note: null, restSec: 120, goalId: null },
              ],
            }
          : d,
      ),
    );
  }

  function move(i: number, from: number, by: -1 | 1) {
    const items = [...days[i]!.items];
    const to = from + by;
    if (to < 0 || to >= items.length) return;
    [items[from], items[to]] = [items[to]!, items[from]!];
    updateDay(i, { items });
  }

  const ready = days.length > 0 && days.every((d) => d.items.length > 0);
  const mode: PlanMode = rolling ? 'rolling' : 'weekdays';

  function save() {
    startTransition(async () => {
      const result = await mutate((db) =>
        savePlanFromBuilder(
          db,
          {
            name: editing?.name ?? split?.name ?? 'My plan',
            mode,
            // Rolling plans still remember their weekdays as a suggestion for the week view.
            days: days.map((d, i) => ({ ...d, weekday: sortedWeekdays[i] ?? d.weekday ?? null })),
          },
          editing?.id,
        ),
      );
      if (!result.ok) return void toast.error(result.error);
      toast.success(editing ? 'Plan saved' : 'New plan saved');
      navigate('/plan', { replace: true });
    });
  }

  if (step === 1) {
    const missing = count - weekdays.length;
    return (
      <div className="flex min-h-[calc(100dvh-8rem)] flex-col gap-4 pt-4">
        <StepHeader step={1} back={editing ? () => setStep(2) : undefined} />
        <h1 className="title-xl text-[46px]">
          How many days
          <br />
          can you train?
        </h1>
        <div role="group" aria-label="Days per week" className="grid grid-cols-5 gap-2">
          {[2, 3, 4, 5, 6].map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={count === n}
              onClick={() => pickCount(n)}
              className={cn(
                'flex h-16 flex-col items-center justify-center gap-0.5 rounded-2xl border',
                count === n ? 'bg-ink text-ink-foreground border-ink' : 'bg-card',
              )}
            >
              <span className="font-mono text-[26px] leading-none font-bold">{n}</span>
              <span className="text-[11px] font-semibold opacity-75">days</span>
            </button>
          ))}
        </div>

        <section className="space-y-2">
          <h2 className="font-sans text-[15px] font-extrabold">Split</h2>
          {editing && days.length === count && (
            <SplitButton on={splitIndex === 'keep'} onClick={() => setSplitIndex('keep')} name="Keep my days" why={days.map((d) => d.title || 'Untitled').join(' · ')} />
          )}
          {SPLITS[count]!.map((s, i) => (
            <SplitButton key={s.name} on={splitIndex === i} onClick={() => setSplitIndex(i)} name={s.name} why={s.why} />
          ))}
        </section>

        <section className="space-y-2">
          <div className="flex items-baseline justify-between">
            <h2 className="font-sans text-[15px] font-extrabold">Which days?</h2>
            <span className="text-muted-foreground text-xs">Tap to move</span>
          </div>
          <ol className="grid grid-cols-7 gap-1.5">
            {WEEKDAYS.map((d) => {
              const index = sortedWeekdays.indexOf(d);
              const on = index >= 0;
              const titles = split ? split.titles : days.map((x) => x.title);
              return (
                <li key={d}>
                  <button
                    type="button"
                    aria-pressed={on}
                    aria-label={`${WEEKDAY_LABELS[d]}: ${on ? titles[index] || 'training' : 'rest'}`}
                    onClick={() => toggleWeekday(d)}
                    className={cn(
                      'flex h-14 w-full flex-col items-center justify-center gap-0.5 rounded-xl',
                      on ? 'bg-ink text-ink-foreground' : 'text-muted-foreground border border-dashed',
                    )}
                  >
                    <span className="text-[11px] font-bold">{WEEKDAY_LABELS[d][0]}</span>
                    <span className="max-w-full truncate px-0.5 font-mono text-[9px] font-bold uppercase">
                      {on ? (titles[index] ?? '+').slice(0, 3) : 'rest'}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          <label className="bg-card flex items-center gap-2.5 rounded-[14px] border px-3 py-2.5 text-[13px] leading-snug">
            <input type="checkbox" checked={rolling} onChange={() => setRolling(!rolling)} className="accent-primary size-5 shrink-0" />
            <span>
              <b>Keep the order if I miss a day.</b> Skip a day and the next one waits for you instead of being lost.
            </span>
          </label>
        </section>

        <button
          type="button"
          disabled={missing !== 0}
          onClick={toDays}
          className="bg-primary text-primary-foreground font-heading mt-auto h-14 rounded-[18px] text-[19px] font-extrabold uppercase [font-stretch:85%] disabled:opacity-50"
        >
          {missing === 0 ? 'Next · fill in the days' : `Pick ${missing} more day${missing === 1 ? '' : 's'}`}
        </button>
      </div>
    );
  }

  const day = days[tab];
  const byId = new Map(exercises.map((e) => [e.id, e]));
  return (
    <div className="flex min-h-[calc(100dvh-8rem)] flex-col gap-3.5 pt-4">
      <StepHeader step={2} back={() => setStep(1)} />
      <div role="tablist" aria-label="Plan days" className="-mx-4 flex gap-1.5 overflow-x-auto px-4">
        {days.map((d, i) => (
          <button
            key={d.id}
            type="button"
            role="tab"
            aria-selected={i === tab}
            onClick={() => setTab(i)}
            className={cn(
              'h-9 shrink-0 rounded-[10px] border px-2.5 text-xs font-bold',
              i === tab ? 'bg-ink text-ink-foreground border-ink' : 'bg-card',
              d.items.length === 0 && i !== tab && 'border-behind border-dashed',
            )}
          >
            {(sortedWeekdays[i] ? `${WEEKDAY_LABELS[sortedWeekdays[i]!].slice(0, 3)} · ` : `Day ${i + 1} · `) + (d.title || 'Untitled')}
          </button>
        ))}
      </div>

      {day && (
        <>
          <input
            aria-label="Day name"
            value={day.title}
            maxLength={40}
            onChange={(e) => updateDay(tab, { title: e.target.value })}
            placeholder="Name this day"
            className="title-xl w-full bg-transparent text-[56px] outline-none placeholder:opacity-30"
          />
          <VolumeStrip days={days} goals={goals} byId={byId} />
          <ol className="space-y-2">
            {day.items.map((item, n) => (
              <ItemEditor
                key={item.id}
                item={item}
                name={byId.get(item.exerciseId)?.name ?? 'Exercise'}
                goal={goals.find((g) => g.kind === 'lift' && g.exerciseId === item.exerciseId && g.status === 'active')}
                onChange={(patch) => updateItem(tab, item.id, patch)}
                onRemove={() => updateDay(tab, { items: day.items.filter((it) => it.id !== item.id) })}
                onUp={n > 0 ? () => move(tab, n, -1) : undefined}
                onDown={n < day.items.length - 1 ? () => move(tab, n, 1) : undefined}
              />
            ))}
          </ol>
          {day.items.length === 0 && <p className="text-muted-foreground text-sm">No exercises yet. Add the first one below.</p>}
          <ExercisePicker exercises={exercises} onPick={async (_db, exerciseId) => addExercise(tab, exerciseId)} />
        </>
      )}

      <button
        type="button"
        disabled={!ready || pending}
        onClick={save}
        className="bg-primary text-primary-foreground font-heading mt-auto h-14 rounded-[18px] text-[19px] font-extrabold uppercase [font-stretch:85%] disabled:opacity-50"
      >
        {ready ? `Save plan · ${days.length} days` : 'Add exercises to every day'}
      </button>
    </div>
  );
}

function StepHeader({ step, back }: { step: 1 | 2; back?: () => void }) {
  return (
    <header className="flex items-center justify-between">
      {back ? (
        <button type="button" onClick={back} aria-label="Back" className="bg-card flex size-11 items-center justify-center rounded-full border">
          <ArrowLeft className="size-4" />
        </button>
      ) : (
        <AppLink href="/plan" aria-label="Cancel" className="bg-card flex size-11 items-center justify-center rounded-full border">
          <X className="size-4" />
        </AppLink>
      )}
      <span className="text-muted-foreground font-mono text-[11px] font-bold tracking-wider">PLAN · {step} OF 2</span>
      <span className="w-11" />
    </header>
  );
}

function SplitButton({ on, onClick, name, why }: { on: boolean; onClick: () => void; name: string; why: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn('bg-card flex w-full flex-col gap-0.5 rounded-[14px] px-3.5 py-2.5 text-left', on ? 'border-primary border-2' : 'border')}
    >
      <span className="text-[15px] font-extrabold">{name}</span>
      <span className="text-muted-foreground truncate text-xs">{why}</span>
    </button>
  );
}

/** Sets per muscle group for the whole week, against volume goals where there are any. */
function VolumeStrip({ days, goals, byId }: { days: PlanDocDay[]; goals: LocalGoal[]; byId: Map<string, LocalExercise> }) {
  const totals = new Map<string, { name: string; sets: number }>();
  for (const d of days) {
    for (const item of d.items) {
      const group = byId.get(item.exerciseId)?.muscleGroup?.trim();
      if (!group) continue;
      const key = group.toLowerCase();
      totals.set(key, { name: group, sets: (totals.get(key)?.sets ?? 0) + item.sets });
    }
  }
  const now = new Date();
  const targets = new Map(
    goals
      .filter((g) => g.kind === 'volume' && g.status === 'active' && g.muscleGroup)
      .map((g) => [g.muscleGroup!.trim().toLowerCase(), { name: g.muscleGroup!, target: Math.round(expectedValue(g, now)) }]),
  );
  const keys = [...new Set([...targets.keys(), ...[...totals].sort((a, b) => b[1].sets - a[1].sets).map(([k]) => k)])].slice(0, 5);
  if (keys.length === 0) return null;
  const max = Math.max(16, ...keys.map((k) => Math.max(totals.get(k)?.sets ?? 0, targets.get(k)?.target ?? 0)));
  return (
    <section aria-label="Weekly sets per muscle" className="bg-card space-y-1.5 rounded-2xl border p-3">
      <span className="text-muted-foreground text-xs font-bold">
        Whole week, sets per muscle{targets.size > 0 ? ' vs your volume goals' : ''}
      </span>
      {keys.map((k) => {
        const sets = totals.get(k)?.sets ?? 0;
        const target = targets.get(k)?.target;
        const short = target !== undefined && sets < target;
        return (
          <div key={k} className="grid grid-cols-[84px_minmax(0,1fr)_48px] items-center gap-2">
            <span className="truncate text-[13px] font-semibold">{totals.get(k)?.name ?? targets.get(k)?.name}</span>
            <div className="bg-muted relative h-2 rounded">
              <div className={cn('absolute inset-y-0 left-0 rounded', short ? 'bg-behind' : 'bg-ink')} style={{ width: `${(sets / max) * 100}%` }} />
              {target !== undefined && (
                <div className="bg-primary absolute -inset-y-[3px] w-0.5" style={{ left: `${(target / max) * 100}%` }} />
              )}
            </div>
            <span className={cn('text-right font-mono text-xs font-bold', short && 'text-behind-text')}>
              {target !== undefined ? `${sets}/${target}` : sets}
            </span>
          </div>
        );
      })}
    </section>
  );
}

function ItemEditor({
  item,
  name,
  goal,
  onChange,
  onRemove,
  onUp,
  onDown,
}: {
  item: PlanDocItem;
  name: string;
  goal?: LocalGoal;
  onChange: (patch: Partial<PlanDocItem>) => void;
  onRemove: () => void;
  onUp?: () => void;
  onDown?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const range = item.repMin !== null ? (item.repMin === item.repMax ? `${item.repMin}` : `${item.repMin}–${item.repMax}`) : item.durationSec ? `${item.durationSec} s` : '';
  const rest = item.restSec ? `${Math.floor(item.restSec / 60)}:${String(item.restSec % 60).padStart(2, '0')}` : '';
  const setRange = (min: number, max: number) => {
    const lo = Math.max(1, Math.min(100, min));
    const hi = Math.max(lo, Math.min(100, max));
    onChange({ repMin: lo, repMax: hi, durationSec: null, note: null });
  };
  return (
    <li className={cn('bg-card rounded-2xl border', open && 'border-primary border-2')}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex min-h-12 w-full items-center justify-between gap-2.5 px-3.5 py-2 text-left">
        <span className="min-w-0">
          <span className="block truncate text-[15px] font-bold">{name}</span>
          {goal && <span className="text-primary text-[11px] font-bold">Strength goal</span>}
        </span>
        <span className="text-muted-foreground shrink-0 font-mono text-xs">
          {item.sets} × {range || '—'}
          {rest && ` · ${rest}`}
        </span>
      </button>
      {open && (
        <div className="space-y-3 px-3.5 pb-3.5">
          <div className="grid grid-cols-3 gap-2">
            <Stepper label="Sets" value={item.sets} onChange={(v) => onChange({ sets: Math.max(1, Math.min(20, v)) })} />
            <Stepper label="Reps from" value={item.repMin ?? 8} onChange={(v) => setRange(v, Math.max(v, item.repMax ?? v))} />
            <Stepper label="Reps to" value={item.repMax ?? 12} onChange={(v) => setRange(Math.min(v, item.repMin ?? v), v)} />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-muted-foreground text-[11px] font-bold">REST</span>
            <div className="flex flex-wrap gap-1.5">
              {REST_OPTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={item.restSec === s}
                  onClick={() => onChange({ restSec: s })}
                  className={cn('h-9 rounded-lg border px-2.5 font-mono text-xs font-bold', item.restSec === s && 'bg-ink text-ink-foreground border-ink')}
                >
                  {Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}
                </button>
              ))}
            </div>
          </div>
          <p className="text-muted-foreground text-xs leading-snug">
            Adds weight after {item.sets} × {item.repMax ?? '—'} on every set
            {goal ? `, at your ${goal.pace} pace` : ''}.
          </p>
          <div className="flex justify-between">
            <div className="flex gap-1">
              <IconButton label="Move up" onClick={onUp}>
                <ArrowUp className="size-4" />
              </IconButton>
              <IconButton label="Move down" onClick={onDown}>
                <ArrowDown className="size-4" />
              </IconButton>
            </div>
            <IconButton label={`Remove ${name}`} onClick={onRemove}>
              <Trash2 className="size-4" />
            </IconButton>
          </div>
        </div>
      )}
    </li>
  );
}

function Stepper({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-muted-foreground text-[11px] font-bold uppercase">{label}</span>
      <div className="flex items-center justify-between rounded-[10px] border">
        <button type="button" aria-label={`Less: ${label}`} onClick={() => onChange(value - 1)} className="flex size-10 items-center justify-center">
          <Minus className="size-4" />
        </button>
        <span className="font-mono text-[17px] font-bold">{value}</span>
        <button type="button" aria-label={`More: ${label}`} onClick={() => onChange(value + 1)} className="flex size-10 items-center justify-center">
          <Plus className="size-4" />
        </button>
      </div>
    </div>
  );
}

function IconButton({ label, onClick, children }: { label: string; onClick?: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      disabled={!onClick}
      className="text-muted-foreground flex size-10 items-center justify-center rounded-full border disabled:opacity-30"
    >
      {children}
    </button>
  );
}
