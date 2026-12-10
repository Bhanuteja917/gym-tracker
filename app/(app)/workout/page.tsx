"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useMemo, useState } from "react";
import { ExercisePicker } from "@/components/ExercisePicker";
import { Glyph } from "@/components/Glyph";
import { LoaderSheet } from "@/components/LoaderSheet";
import { Gate } from "@/components/Shell";
import { Disc } from "@/components/ui";
import { clock } from "@/lib/day";
import { countsAsSet, dropParent, lastTime, latestBodyweight, previousSameDay, setsOf, stationsFor, workoutVolume, type Station } from "@/lib/derive";
import { detailOf, dropState, dropWeightText, fmt, initialState, resolve, thousands, weightOf, weightText } from "@/lib/loaders";
import { deleteSet, discardWorkout, finishWorkout, logSet, updateSet, useAppState } from "@/lib/store";
import type { Data, LoggedSet, Workout } from "@/lib/types";

const DEFAULT_REST = 90;

export default function WorkoutPage() {
  return (
    <Gate>
      <Session />
    </Gate>
  );
}

function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

function Session() {
  const s = useAppState();
  const router = useRouter();
  const d = s.data!;
  const w = s.activeWorkoutId ? d.workouts.find((x) => x.id === s.activeWorkoutId) : null;

  if (!w) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
        <p className="text-lg font-bold">No workout in progress</p>
        <button onClick={() => router.push("/")} className="h-12 rounded-xl bg-volt px-6 font-extrabold text-bg">
          Back to Today
        </button>
      </div>
    );
  }
  return <ActiveSession d={d} w={w} />;
}

/** The loader sheet: a new set, a set or drop being edited, or a new drop on `dropOn`. */
type Open = { station: Station; edit?: LoggedSet; dropOn?: LoggedSet } | null;

function ActiveSession({ d, w }: { d: Data; w: Workout }) {
  const router = useRouter();
  const now = useNow();
  const [extra, setExtra] = useState<string[]>([]);
  const [focus, setFocus] = useState<string | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const [picking, setPicking] = useState(false);
  const [restUntil, setRestUntil] = useState<number | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const stations = useMemo(() => stationsFor(d, w, extra), [d, w, extra]);
  const volume = workoutVolume(d, w.id);
  const prev = previousSameDay(d, w);
  const prevVol = prev ? workoutVolume(d, prev.id) : 0;
  const bw = latestBodyweight(d);

  const target = (st: Station) => st.item?.targetSets ?? Math.max(3, st.sets.length + 1);
  const firstOpen = stations.find((st) => st.sets.length < target(st));
  const current = stations.find((st) => st.exercise.id === focus) ?? firstOpen ?? null;
  const resting = restUntil != null && restUntil > now;
  const lastSet = [...setsOf(d, w.id)].reverse().find(countsAsSet) ?? null;
  const lastStation = lastSet ? (stations.find((st) => st.exercise.id === lastSet.exerciseId) ?? null) : null;

  useEffect(() => {
    if (restUntil != null && restUntil <= now) {
      setRestUntil(null);
      if (navigator.vibrate) navigator.vibrate([120, 80, 120]);
    }
  }, [now, restUntil]);

  const prefill = (st: Station) => {
    const mine = st.sets[st.sets.length - 1];
    if (mine) return { weight: mine.weight, detail: mine.detail, reps: mine.reps ?? 8 };
    const last = lastTime(d, st.exercise.id, w.id);
    const reps = st.item?.repMax ?? st.item?.repMin ?? last?.sets[0].reps ?? 8;
    if (last) return { weight: last.sets[0].weight, detail: last.sets[0].detail, reps };
    return { weight: st.item?.targetWeight ?? null, detail: null, reps };
  };

  /** Start a drop from wherever the set (or its last drop) left off, a bit lighter. */
  const dropPrefill = (st: Station, parent: LoggedSet) => {
    const from = (st.drops.get(parent.id) ?? []).at(-1) ?? parent;
    const r = resolve(st.exercise, d.profile.gym, bw);
    const next = dropState(r, initialState(r, from.weight, from.detail));
    return { weight: weightOf(r, next), detail: detailOf(r, next), reps: Math.max(1, Math.round((from.reps ?? 8) / 2)), from };
  };

  const setNumber = (st: Station, set: LoggedSet) => {
    const parentId = dropParent(set);
    if (!parentId) return `Set ${st.sets.indexOf(set) + 1}`;
    const n = st.sets.findIndex((x) => x.id === parentId) + 1;
    return `Set ${n || "?"} · drop ${(st.drops.get(parentId) ?? []).indexOf(set) + 1}`;
  };

  const sheetFor = (o: NonNullable<Open>) => {
    const st = o.station;
    if (o.edit) return { eyebrow: setNumber(st, o.edit), lastText: lastText(st), weight: o.edit.weight, detail: o.edit.detail, reps: o.edit.reps ?? 8 };
    if (o.dropOn) {
      const { from, ...pf } = dropPrefill(st, o.dropOn);
      const k = (st.drops.get(o.dropOn.id)?.length ?? 0) + 1;
      return { eyebrow: `Set ${st.sets.indexOf(o.dropOn) + 1} · drop ${k}`, lastText: `Dropping from ${weightText(st.exercise, from.weight)} × ${from.reps ?? "?"}`, ...pf };
    }
    return { eyebrow: `Set ${st.sets.length + 1} of ${Math.max(target(st), st.sets.length + 1)}`, lastText: lastText(st), ...prefill(st) };
  };

  const lastText = (st: Station) => {
    const last = lastTime(d, st.exercise.id, w.id);
    if (!last) return null;
    const top = last.sets.reduce((a, b) => ((b.weight ?? 0) > (a.weight ?? 0) ? b : a));
    return `Last time ${weightText(st.exercise, top.weight)} × ${top.reps ?? "?"}`;
  };

  const best = (sets: LoggedSet[]) => sets.reduce<LoggedSet | null>((a, b) => (!a || (b.weight ?? 0) > (a.weight ?? 0) ? b : a), null);

  return (
    <div className="flex flex-1 flex-col gap-4 px-[18px] pb-8 pt-6">
      <div className="flex items-start justify-between">
        <div className="flex flex-col gap-1">
          <span className="eyebrow text-volt">{w.title ?? "Workout"} · in progress</span>
          <span className="display tnum text-[44px] [font-stretch:75%]">{clock(now - new Date(w.startedAt).getTime())}</span>
        </div>
        <button
          onClick={() => {
            finishWorkout(w.id);
            router.push(`/workout/summary?id=${w.id}`);
          }}
          className="h-11 rounded-xl bg-card px-4 text-[13px] font-bold"
        >
          Finish
        </button>
      </div>

      <div className="flex flex-col gap-1.5">
        <div className="flex justify-between text-[13px]">
          <span>
            <b className="tnum">{thousands(volume)} kg</b> <span className="text-mute">so far</span>
          </span>
          {prev && <span className="tnum text-mute">last {w.title} {thousands(prevVol)}</span>}
        </div>
        {prev && (
          <div className="h-2 overflow-hidden rounded-full bg-card">
            <div className="h-full rounded-full bg-volt transition-[width] duration-500" style={{ width: `${Math.min(100, prevVol ? (volume / prevVol) * 100 : 0)}%` }} />
          </div>
        )}
      </div>

      {lastSet && lastStation && (
        <div className="flex items-center gap-3 rounded-2xl bg-card py-2.5 pl-3.5 pr-2.5">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="eyebrow truncate text-mute">
              Last set · {lastStation.exercise.name}
            </span>
            <span className="tnum flex flex-wrap items-center text-[15px] font-bold">
              {[lastSet, ...(lastStation.drops.get(lastSet.id) ?? [])].map((x, i) => (
                <Fragment key={x.id}>
                  {i > 0 && (
                    <span className="px-0.5 text-volt" aria-label="dropped to">
                      ↓
                    </span>
                  )}
                  <button onClick={() => setOpen({ station: lastStation, edit: x })} aria-label={`Edit ${setNumber(lastStation, x)}`} className="-my-1 rounded-md px-1 py-1 active:bg-bg">
                    {i > 0 ? dropWeightText(lastStation.exercise, x.weight) : weightText(lastStation.exercise, x.weight)} × {x.reps}
                  </button>
                </Fragment>
              ))}
            </span>
          </div>
          <button onClick={() => setOpen({ station: lastStation, dropOn: lastSet })} className="h-11 shrink-0 rounded-xl border-2 border-volt px-3.5 text-[13px] font-extrabold text-volt">
            ↓ Drop
          </button>
        </div>
      )}

      <div className="flex flex-col gap-2">
        {stations.map((st) => {
          const isCur = current?.exercise.id === st.exercise.id;
          const tgt = target(st);
          const discs = Array.from({ length: Math.max(tgt, st.sets.length) }, (_, i) => st.sets[i]);
          if (isCur) {
            const pf = prefill(st);
            const next = st.sets.length + 1;
            return (
              <div key={st.exercise.id} className="flex flex-col gap-3 rounded-2xl border-2 border-volt bg-card p-3.5">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-volt text-bg">
                    <Glyph kind={st.exercise.loader} />
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="truncate font-bold">{st.exercise.name}</span>
                    <SetDiscs discs={discs} drops={st.drops} current={st.sets.length} onTap={(set) => setOpen({ station: st, edit: set })} />
                  </div>
                  {resting && <span className="tnum text-[13px] font-bold text-warn">Rest {clock(restUntil! - now)}</span>}
                </div>
                <button onClick={() => setOpen({ station: st })} className="h-[52px] rounded-xl bg-volt text-base font-extrabold text-bg">
                  Load set {next} · {pf.weight != null ? `${weightText(st.exercise, pf.weight)} × ${pf.reps}` : `${pf.reps} reps`}
                </button>
              </div>
            );
          }
          const b = best(st.sets);
          return (
            <button key={st.exercise.id} onClick={() => setFocus(st.exercise.id)} className="flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-left active:bg-card">
              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${st.sets.length >= tgt ? "bg-[#3A3A1E] text-volt" : "bg-card"}`}>
                <Glyph kind={st.exercise.loader} />
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="truncate font-bold">{st.exercise.name}</span>
                <span className="flex gap-1">
                  {discs.map((set, i) => (
                    <Fragment key={i}>
                      <Disc done={!!set} />
                      {set && (st.drops.get(set.id) ?? []).map((x) => <DropDot key={x.id} />)}
                    </Fragment>
                  ))}
                </span>
              </span>
              <span className="tnum text-[13px] text-mute">
                {b ? `best ${weightText(st.exercise, b.weight)} × ${b.reps}` : `${tgt} × ${st.item?.repMax ?? st.item?.repMin ?? 8}`}
              </span>
            </button>
          );
        })}
      </div>

      <button onClick={() => setPicking(true)} className="h-12 rounded-2xl border-2 border-dashed border-line text-sm font-bold text-mute">
        + Add an exercise
      </button>

      <div className="flex-1" />
      {confirmDiscard ? (
        <div className="flex items-center justify-between gap-2 rounded-2xl bg-card p-3">
          <span className="text-sm">Throw away this workout and its sets?</span>
          <div className="flex gap-2">
            <button onClick={() => setConfirmDiscard(false)} className="h-10 rounded-xl px-3 text-sm font-bold">
              Keep
            </button>
            <button
              onClick={() => {
                discardWorkout(w.id);
                router.push("/");
              }}
              className="h-10 rounded-xl bg-warn px-3 text-sm font-bold text-bg"
            >
              Discard
            </button>
          </div>
        </div>
      ) : (
        <div className="flex justify-between text-sm text-mute">
          <Link href="/" className="underline">
            Back to Today
          </Link>
          <button onClick={() => setConfirmDiscard(true)} className="underline">
            Discard workout
          </button>
        </div>
      )}

      {open && (
        <LoaderSheet
          key={open.edit?.id ?? (open.dropOn ? `drop-${open.dropOn.id}-${open.station.drops.get(open.dropOn.id)?.length ?? 0}` : open.station.exercise.id + open.station.sets.length)}
          exercise={open.station.exercise}
          gym={d.profile.gym}
          bodyweight={bw}
          mode={open.edit ? "edit" : "log"}
          {...sheetFor(open)}
          onClose={() => setOpen(null)}
          onDelete={
            open.edit
              ? () => {
                  deleteSet(open.edit!.id);
                  setOpen(null);
                }
              : undefined
          }
          onLog={(r) => {
            if (open.edit) {
              const parentId = dropParent(open.edit);
              updateSet({ ...open.edit, weight: r.weight, reps: r.reps, detail: parentId ? { ...r.detail, dropOf: parentId } : r.detail });
            } else if (open.dropOn) {
              logSet({ workoutId: w.id, exerciseId: open.station.exercise.id, weight: r.weight, reps: r.reps, detail: r.detail, dropOf: open.dropOn.id });
              setRestUntil(Date.now() + (open.station.item?.restSeconds ?? DEFAULT_REST) * 1000);
            } else {
              logSet({ workoutId: w.id, exerciseId: open.station.exercise.id, weight: r.weight, reps: r.reps, detail: r.detail });
              setRestUntil(Date.now() + (open.station.item?.restSeconds ?? DEFAULT_REST) * 1000);
              setFocus(open.station.sets.length + 1 >= target(open.station) ? null : open.station.exercise.id);
            }
            setOpen(null);
          }}
        />
      )}
      {picking && (
        <ExercisePicker
          exercises={d.exercises}
          onClose={() => setPicking(false)}
          onPick={(e) => {
            setExtra((x) => (x.includes(e.id) ? x : [...x, e.id]));
            setFocus(e.id);
            setPicking(false);
          }}
        />
      )}
    </div>
  );
}

/** A drop that continues the set before it: a smaller disc tucked against it. */
function DropDot() {
  return <span className="-ml-0.5 inline-block h-2 w-2 rounded-full bg-volt/70" aria-hidden="true" />;
}

function SetDiscs({ discs, drops, current, onTap }: { discs: (LoggedSet | undefined)[]; drops: Map<string, LoggedSet[]>; current: number; onTap: (s: LoggedSet) => void }) {
  return (
    <span className="flex flex-wrap items-center gap-1">
      {discs.map((set, i) =>
        set ? (
          <Fragment key={set.id}>
            <button onClick={() => onTap(set)} aria-label={`Edit set ${i + 1}: ${fmt(set.weight ?? 0)} × ${set.reps}`} className="-m-1 p-1">
              <Disc done />
            </button>
            {(drops.get(set.id) ?? []).map((x, k) => (
              <button key={x.id} onClick={() => onTap(x)} aria-label={`Edit set ${i + 1} drop ${k + 1}: ${fmt(x.weight ?? 0)} × ${x.reps}`} className="-m-1 p-1">
                <DropDot />
              </button>
            ))}
          </Fragment>
        ) : (
          <Disc key={i} done={false} current={i === current} />
        ),
      )}
    </span>
  );
}
