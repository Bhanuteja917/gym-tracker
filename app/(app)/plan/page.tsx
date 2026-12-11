"use client";

import { useState } from "react";
import { ExercisePicker } from "@/components/ExercisePicker";
import { Glyph, Icon, ICON } from "@/components/Glyph";
import { Gate } from "@/components/Shell";
import { CloseButton, Sheet, Stepper } from "@/components/ui";
import { clock, localDay, parseDay, uuid, WEEKDAY_SHORT, WEEKDAYS, weekOrder } from "@/lib/day";
import { exerciseMap } from "@/lib/derive";
import { savePlan, useAppState } from "@/lib/store";
import { DEFAULT_REST, type Data, type Plan, type PlanDay, type PlanItem } from "@/lib/types";

export default function PlanPage() {
  return (
    <Gate>
      <Week />
    </Gate>
  );
}

const newItem = (exerciseId: string): PlanItem => ({ exerciseId, targetSets: 3, repMin: 8, repMax: 12, targetWeight: null, restSeconds: null, notes: null });

function Week() {
  const s = useAppState();
  const d = s.data!;
  const order = weekOrder(d.profile.weekStarts ?? 1);
  const [sel, setSel] = useState(() => parseDay(localDay()).getDay());
  const day = d.plan.days.find((x) => x.weekday === sel) ?? null;
  const [picking, setPicking] = useState(false);
  const [copying, setCopying] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [naming, setNaming] = useState(false);

  const write = (days: PlanDay[]) => savePlan({ days: [...days].sort((a, b) => a.weekday - b.weekday) } as Plan);
  const putDay = (pd: PlanDay) => write([...d.plan.days.filter((x) => x.id !== pd.id && x.weekday !== pd.weekday), pd]);
  const setItems = (items: PlanItem[]) => day && putDay({ ...day, items });

  const maxSets = Math.max(12, ...d.plan.days.map((p) => p.items.reduce((t, i) => t + i.targetSets, 0)));
  const titles = order.map((wd) => d.plan.days.find((p) => p.weekday === wd)?.title).filter(Boolean);

  return (
    <div className="flex flex-1 flex-col gap-4 px-[18px] pb-4 pt-6">
      <div className="flex flex-col gap-1">
        <span className="eyebrow truncate text-volt">Plan{titles.length ? ` · ${titles.join(" ")}` : ""}</span>
        <h1 className="display text-[34px]">Your week</h1>
      </div>

      <div className="grid grid-cols-7 gap-1" role="tablist" aria-label="Days of the week">
        {order.map((wd) => {
          const pd = d.plan.days.find((p) => p.weekday === wd);
          const sets = pd ? pd.items.reduce((t, i) => t + i.targetSets, 0) : 0;
          const plates = pd ? Math.max(1, Math.round((sets / maxSets) * 8)) : 0;
          const on = wd === sel;
          return (
            <button
              key={wd}
              role="tab"
              aria-selected={on}
              aria-label={`${WEEKDAYS[wd]}${pd ? `, ${pd.title}` : ", rest"}`}
              onClick={() => {
                setSel(wd);
                setEditing(null);
              }}
              className={`flex flex-col items-center gap-1.5 rounded-xl border-2 pb-2 pt-1.5 ${on ? "border-volt" : "border-transparent"}`}
            >
              <span className={`text-xs font-extrabold ${on ? "text-volt" : "text-mute"}`}>{WEEKDAY_SHORT[wd]}</span>
              <span className="relative flex h-[76px] w-full flex-col-reverse items-center gap-[3px]">
                <span className="absolute inset-y-0 left-1/2 w-[3px] -translate-x-1/2 rounded bg-[#34343A]" />
                {Array.from({ length: plates }, (_, i) => (
                  <span key={i} className={`relative h-[6px] w-[70%] rounded-sm ${on ? "bg-volt" : "bg-[#8D9097]"}`} />
                ))}
              </span>
              <span className={`w-full truncate px-0.5 text-[10px] font-bold ${pd ? "" : "text-dim"}`}>{pd?.title ?? "Rest"}</span>
            </button>
          );
        })}
      </div>

      {day ? (
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-3">
            {naming ? (
              <form
                className="flex flex-1 gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const t = String(new FormData(e.currentTarget).get("t")).trim();
                  if (t) putDay({ ...day, title: t.slice(0, 60) });
                  setNaming(false);
                }}
              >
                <input name="t" autoFocus defaultValue={day.title} aria-label="Day name" className="h-10 flex-1 rounded-lg bg-card px-3 font-bold outline-none focus:ring-2 focus:ring-volt" />
                <button className="h-10 rounded-lg bg-volt px-3 text-sm font-extrabold text-bg">Save</button>
              </form>
            ) : (
              <button onClick={() => setNaming(true)} className="text-left text-lg font-extrabold">
                {WEEKDAYS[sel]} · {day.title}
              </button>
            )}
            {!naming && (
              <button onClick={() => setCopying(true)} className="shrink-0 text-[13px] text-mute underline">
                Copy to another day
              </button>
            )}
          </div>
          <ul className="flex flex-col">
            {day.items.map((it, i) => (
              <ItemRow
                key={`${it.exerciseId}-${i}`}
                d={d}
                it={it}
                open={editing === i}
                onToggle={() => setEditing(editing === i ? null : i)}
                onChange={(next) => setItems(day.items.map((x, j) => (j === i ? next : x)))}
                onMove={(dir) => {
                  const j = i + dir;
                  if (j < 0 || j >= day.items.length) return;
                  const items = [...day.items];
                  [items[i], items[j]] = [items[j], items[i]];
                  setItems(items);
                  setEditing(j);
                }}
                onRemove={() => {
                  setItems(day.items.filter((_, j) => j !== i));
                  setEditing(null);
                }}
              />
            ))}
          </ul>
          <button onClick={() => setPicking(true)} className="h-12 rounded-2xl border-2 border-dashed border-line text-sm font-bold text-mute">
            + Add an exercise
          </button>
          <button onClick={() => write(d.plan.days.filter((x) => x.id !== day.id))} className="mt-2 self-center text-[13px] text-mute underline">
            Make {WEEKDAYS[sel]} a rest day
          </button>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-3 rounded-2xl bg-card p-6 text-center">
          <span className="text-lg font-extrabold">{WEEKDAYS[sel]} is a rest day</span>
          <span className="text-sm text-mute">Plan a workout here, or copy one of your other days.</span>
          <div className="flex flex-wrap justify-center gap-1.5">
            {["Push", "Pull", "Legs", "Upper", "Lower", "Full body"].map((t) => (
              <button key={t} onClick={() => putDay({ id: uuid(), weekday: sel, title: t, items: [] })} className="h-9 rounded-lg bg-bg px-3 text-[13px] font-bold">
                {t}
              </button>
            ))}
          </div>
          {d.plan.days.length > 0 && (
            <div className="flex flex-col items-center gap-1.5">
              <span className="text-[13px] text-mute">Copy from</span>
              <div className="flex flex-wrap justify-center gap-1.5">
                {d.plan.days.map((pd) => (
                  <button key={pd.id} onClick={() => putDay({ ...pd, id: uuid(), weekday: sel })} className="h-9 rounded-lg border border-line px-3 text-[13px] font-bold">
                    {WEEKDAYS[pd.weekday].slice(0, 3)} · {pd.title}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {picking && day && (
        <ExercisePicker
          exercises={d.exercises}
          onClose={() => setPicking(false)}
          onPick={(e) => {
            setItems([...day.items, newItem(e.id)]);
            setPicking(false);
            setEditing(day.items.length);
          }}
        />
      )}
      {copying && day && (
        <Sheet title="Copy day" onClose={() => setCopying(false)}>
          <div className="flex flex-col gap-3 px-[18px] pt-6">
            <div className="flex items-center justify-between">
              <h1 className="display text-[28px]">Copy {day.title} to</h1>
              <CloseButton onClick={() => setCopying(false)} />
            </div>
            {order
              .filter((wd) => wd !== sel)
              .map((wd) => {
                const there = d.plan.days.find((p) => p.weekday === wd);
                return (
                  <button
                    key={wd}
                    onClick={() => {
                      putDay({ ...day, id: there?.id ?? uuid(), weekday: wd });
                      setCopying(false);
                      setSel(wd);
                    }}
                    className="flex items-center justify-between rounded-2xl bg-card px-4 py-3.5"
                  >
                    <span className="font-bold">{WEEKDAYS[wd]}</span>
                    <span className="text-sm text-mute">{there ? `replaces ${there.title}` : "rest day now"}</span>
                  </button>
                );
              })}
          </div>
        </Sheet>
      )}
    </div>
  );
}

function ItemRow({
  d,
  it,
  open,
  onToggle,
  onChange,
  onMove,
  onRemove,
}: {
  d: Data;
  it: PlanItem;
  open: boolean;
  onToggle: () => void;
  onChange: (it: PlanItem) => void;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
}) {
  const e = exerciseMap(d).get(it.exerciseId);
  if (!e) return null;
  const reps = it.repMin && it.repMax && it.repMin !== it.repMax ? `${it.repMin}–${it.repMax}` : String(it.repMax ?? it.repMin ?? 8);
  const lo = it.repMin ?? it.repMax ?? 8;
  const hi = it.repMax ?? lo;
  // Rest between this exercise's sets; unset follows the default in Me › Rest timer.
  const def = d.profile.restSets ?? DEFAULT_REST.sets;
  const rest = it.restSeconds ?? def;
  return (
    <li className={`border-b border-edge ${open ? "rounded-2xl border-b-0 bg-card" : ""}`}>
      <button onClick={onToggle} className="flex w-full items-center gap-3 px-1 py-3 text-left" aria-expanded={open}>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-card">
          <Glyph kind={e.loader} size={20} />
        </span>
        <span className="min-w-0 flex-1 truncate font-bold">{e.name}</span>
        <span className="tnum text-[13px] text-mute">
          {it.targetSets} × {reps}
        </span>
      </button>
      {open && (
        <div className="flex flex-col gap-2 px-3 pb-3">
          <div className="grid grid-cols-2 gap-2">
            <Stepper label={`${it.targetSets} sets`} onDown={() => onChange({ ...it, targetSets: Math.max(1, it.targetSets - 1) })} onUp={() => onChange({ ...it, targetSets: Math.min(20, it.targetSets + 1) })} />
            <Stepper
              label={`Rest ${clock(rest * 1000)}${it.restSeconds == null ? "*" : ""}`}
              downLabel="Shorter rest"
              upLabel="Longer rest"
              onDown={() => onChange({ ...it, restSeconds: Math.max(0, rest - 15) === def ? null : Math.max(0, rest - 15) })}
              onUp={() => onChange({ ...it, restSeconds: Math.min(600, rest + 15) === def ? null : Math.min(600, rest + 15) })}
            />
            <Stepper label={`From ${lo}`} downLabel="Fewer reps" upLabel="More reps" onDown={() => onChange({ ...it, repMin: Math.max(1, lo - 1), repMax: hi })} onUp={() => onChange({ ...it, repMin: Math.min(hi, lo + 1), repMax: hi })} />
            <Stepper label={`to ${hi} reps`} downLabel="Fewer reps" upLabel="More reps" onDown={() => onChange({ ...it, repMin: Math.min(lo, Math.max(1, hi - 1)), repMax: Math.max(1, hi - 1) })} onUp={() => onChange({ ...it, repMin: lo, repMax: Math.min(50, hi + 1) })} />
          </div>
          <div className="flex items-center justify-between">
            <div className="flex gap-1">
              <button onClick={() => onMove(-1)} aria-label="Move up" className="flex h-10 w-10 items-center justify-center rounded-lg bg-bg">
                <Icon d={ICON.up} size={18} />
              </button>
              <button onClick={() => onMove(1)} aria-label="Move down" className="flex h-10 w-10 items-center justify-center rounded-lg bg-bg">
                <Icon d={ICON.down} size={18} />
              </button>
              <a href={`/exercise?id=${e.id}`} className="flex h-10 items-center rounded-lg bg-bg px-3 text-[13px] font-bold">
                Setup
              </a>
            </div>
            <button onClick={onRemove} className="flex h-10 items-center gap-1 rounded-lg px-3 text-[13px] font-bold text-warn">
              <Icon d={ICON.trash} size={16} /> Remove
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
