"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Fragment, Suspense, useEffect, useMemo, useState } from "react";
import { ExercisePicker } from "@/components/ExercisePicker";
import { Glyph, Icon, ICON } from "@/components/Glyph";
import { Gate } from "@/components/Shell";
import { SetPanel, type PanelMode, type SetValues } from "@/components/SetPanel";
import { CloseButton, Sheet } from "@/components/ui";
import { clock, dayLabel } from "@/lib/day";
import { beep } from "@/lib/sound";
import { dropParent, dropsBySet, lastTime, latestBodyweight, stationsFor, workoutVolume, type Station } from "@/lib/derive";
import { detailOf, dropState, dropWeightText, initialState, LOADER_SHORT, resolve, thousands, weightOf, weightText } from "@/lib/loaders";
import { deleteSet, discardWorkout, finishWorkout, logSet, updateSet, useAppState } from "@/lib/store";
import { DEFAULT_REST, type Data, type Exercise, type LoggedSet, type Workout } from "@/lib/types";

type Rest = { workoutId: string; until: number; total: number; label: string };
const REST_KEY = "setstack:rest";

/** The running rest timer survives a reload or the phone locking. */
function loadRest(workoutId: string): Rest | null {
  try {
    const r = JSON.parse(localStorage.getItem(REST_KEY) ?? "null") as Rest | null;
    return r && r.workoutId === workoutId && r.until > Date.now() ? r : null;
  } catch {
    return null;
  }
}
function storeRest(r: Rest | null) {
  try {
    if (r) localStorage.setItem(REST_KEY, JSON.stringify(r));
    else localStorage.removeItem(REST_KEY);
  } catch {
    // Storage blocked: the timer still runs in memory.
  }
}

export default function WorkoutPage() {
  return (
    <Gate>
      <Suspense>
        <Session />
      </Suspense>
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
  const id = useSearchParams().get("id");
  // ?id= opens a finished workout to fix its sets; otherwise the workout in progress.
  const past = id ? d.workouts.find((x) => x.id === id && x.endedAt) : null;
  const w = past ?? (s.activeWorkoutId ? d.workouts.find((x) => x.id === s.activeWorkoutId) : null);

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
  return <ActiveSession key={w.id} d={d} w={w} review={!!past} />;
}

const targetOf = (st: Station) => st.item?.targetSets ?? 3;
const isDone = (st: Station) => st.sets.length >= targetOf(st);
const repGoal = (st: Station) => st.item?.repMax ?? st.item?.repMin ?? null;
const repsDone = (set: LoggedSet, drops: LoggedSet[]) => [set, ...drops].reduce((t, x) => t + (x.reps ?? 0), 0);

/**
 * One exercise at a time, top to bottom: where you are in the workout, this
 * exercise's sets (last time next to today), and the loader for the next set.
 * Logging the last planned set moves on to the next exercise by itself.
 */
function ActiveSession({ d, w, review }: { d: Data; w: Workout; review: boolean }) {
  const router = useRouter();
  const now = useNow();
  const [extra, setExtra] = useState<string[]>([]);
  const [focus, setFocus] = useState<string | null>(null);
  const [openSetId, setOpenSetId] = useState<string | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [moreFor, setMoreFor] = useState<string | null>(null);
  const [rest, setRestState] = useState<Rest | null>(() => (review ? null : loadRest(w.id)));
  const setRest = (r: Rest | null) => {
    setRestState(r);
    storeRest(r);
  };
  const startRest = (seconds: number, label: string) => setRest(seconds > 0 ? { workoutId: w.id, until: Date.now() + seconds * 1000, total: seconds, label } : null);
  const restSets = d.profile.restSets ?? DEFAULT_REST.sets;
  const restExercises = d.profile.restExercises ?? DEFAULT_REST.exercises;
  const [flash, setFlash] = useState<string | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const [picking, setPicking] = useState(false);

  const stations = useMemo(() => stationsFor(d, w, extra), [d, w, extra]);
  const volume = workoutVolume(d, w.id);
  const bw = latestBodyweight(d);
  // A finished workout opens at its first exercise; a live one at the first unfinished.
  const st = stations.find((x) => x.exercise.id === focus) ?? (review ? null : stations.find((x) => !isDone(x))) ?? stations[0] ?? null;
  const resting = rest != null && rest.until > now;

  useEffect(() => {
    if (rest && rest.until <= now) {
      setRestState(null);
      storeRest(null);
      if (navigator.vibrate) navigator.vibrate([160, 90, 160]);
      beep();
    }
  }, [now, rest]);

  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 4000);
    return () => clearTimeout(t);
  }, [flash]);

  const goTo = (id: string) => {
    setFocus(id);
    setOpenSetId(null);
    setEditId(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  function finish() {
    if (!review) {
      finishWorkout(w.id);
      storeRest(null);
    }
    router.push(`/workout/summary?id=${w.id}`);
  }

  // Sheets over the screen. Built here, not as inner components, so they keep their state across the clock's re-renders.
  const sheets = (
    <>
      {listOpen && (
        <ExerciseList
          stations={stations}
          current={st?.exercise.id ?? null}
          onClose={() => setListOpen(false)}
          onJump={(id) => {
            goTo(id);
            setListOpen(false);
          }}
          onAdd={() => setPicking(true)}
          review={review}
          onDiscard={() => {
            discardWorkout(w.id);
            router.push(review ? "/progress" : "/");
          }}
        />
      )}
      {picking && (
        <ExercisePicker
          exercises={d.exercises}
          onClose={() => setPicking(false)}
          onPick={(e: Exercise) => {
            setExtra((x) => (x.includes(e.id) ? x : [...x, e.id]));
            goTo(e.id);
            setPicking(false);
            setListOpen(false);
          }}
        />
      )}
    </>
  );

  if (!st) {
    return (
      <div className="flex flex-1 flex-col gap-4 px-[18px] pb-8 pt-6">
        <Header w={w} now={now} review={review} stations={[]} current={null} volume={0} onList={() => setListOpen(true)} onJump={goTo} onFinish={finish} />
        <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
          <p className="text-lg font-bold">Empty workout</p>
          <p className="text-sm text-mute">Add the first exercise and start loading sets.</p>
          <button onClick={() => setPicking(true)} className="h-12 rounded-xl bg-volt px-6 font-extrabold text-bg">
            Add an exercise
          </button>
        </div>
        {sheets}
      </div>
    );
  }

  const idx = stations.indexOf(st);
  const prev = lastTime(d, st.exercise.id, w.id);
  const prevDrops = prev ? dropsBySet(d.sets.filter((x) => x.workoutId === prev.workout.id)) : new Map<string, LoggedSet[]>();
  const openSet = openSetId ? (st.sets.find((x) => x.id === openSetId) ?? null) : null;
  const allMine = [...st.sets, ...st.sets.flatMap((x) => st.drops.get(x.id) ?? [])];
  const editing = editId ? (allMine.find((x) => x.id === editId) ?? null) : null;
  const done = isDone(st) && moreFor !== st.exercise.id && !openSet && !editing;
  /**
   * After a set ends: rest, then the next set; or, once this exercise is done,
   * the longer rest and the next exercise.
   */
  const setEnded = (countAfter: number) => {
    setOpenSetId(null);
    // Fixing a finished workout stays put: no rest timer, no moving on.
    if (review) return setMoreFor(null);
    if (countAfter < targetOf(st)) return startRest(st.item?.restSeconds ?? restSets, `Next: set ${countAfter + 1} of ${st.exercise.name}`);
    setMoreFor(null);
    const after = [...stations.slice(idx + 1), ...stations.slice(0, idx)].find((x) => !isDone(x));
    if (after) {
      startRest(restExercises, `Next: ${after.exercise.name}`);
      setFlash(`${st.exercise.name} done · ${countAfter} ${countAfter === 1 ? "set" : "sets"}`);
      goTo(after.exercise.id);
    } else setRest(null);
  };

  // What the loader starts at for each mode.
  const r = resolve(st.exercise, d.profile.gym, bw);
  let mode: PanelMode;
  let init: {
    weight: number | null;
    detail: Record<string, unknown> | null;
    reps: number;
  };
  if (editing) {
    const p = dropParent(editing);
    const parentIdx = st.sets.findIndex((x) => x.id === (p ?? editing.id));
    const k = p ? (st.drops.get(p) ?? []).indexOf(editing) + 1 : 0;
    mode = {
      kind: "edit",
      label: `Set ${parentIdx + 1}${k ? ` · drop ${k}` : ""}`,
    };
    init = {
      weight: editing.weight,
      detail: editing.detail,
      reps: editing.reps ?? 8,
    };
  } else if (openSet) {
    const drops = st.drops.get(openSet.id) ?? [];
    const from = drops.at(-1) ?? openSet;
    const soFar = repsDone(openSet, drops);
    const goal = repGoal(st);
    const next = dropState(r, initialState(r, from.weight, from.detail));
    mode = { kind: "open", n: st.sets.indexOf(openSet) + 1, soFar, goal };
    init = {
      weight: weightOf(r, next),
      detail: detailOf(r, next),
      reps: goal && goal > soFar ? goal - soFar : Math.max(1, Math.round((from.reps ?? 8) / 2)),
    };
  } else {
    const n = st.sets.length + 1;
    const mine = st.sets.at(-1);
    const before = prev?.sets[Math.min(n - 1, prev.sets.length - 1)];
    const reps = repGoal(st) ?? mine?.reps ?? before?.reps ?? 8;
    mode = { kind: "new", n };
    init = mine
      ? { weight: mine.weight, detail: mine.detail, reps }
      : before
        ? { weight: before.weight, detail: before.detail, reps }
        : { weight: st.item?.targetWeight ?? null, detail: null, reps };
  }

  const panelKey = `${st.exercise.id}:${mode.kind}:${editId ?? openSetId ?? ""}:${allMine.length}`;
  const activeRow = editing
    ? st.sets.findIndex((x) => x.id === (dropParent(editing) ?? editing.id))
    : openSet
      ? st.sets.indexOf(openSet)
      : done
        ? -1
        : st.sets.length;

  const restBar =
    resting && rest ? (
      <RestBar
        rest={rest}
        now={now}
        onShift={(s) => setRest({ ...rest, until: Math.max(Date.now() + 1000, rest.until + s * 1000), total: Math.max(1, rest.total + s) })}
        onSkip={() => setRest(null)}
      />
    ) : null;
  const flashBar = flash ? (
    <div className="pointer-events-none fixed inset-x-0 top-2 z-40 flex justify-center px-4" style={{ marginTop: "env(safe-area-inset-top)" }} role="status">
      <div className="anim-pop flex items-center gap-2 rounded-full bg-[#2A2A16] px-4 py-2 text-[13px] font-bold text-volt shadow-lg">
        <Icon d={ICON.check} size={16} /> {flash}
      </div>
    </div>
  ) : null;

  return (
    <div className="flex min-h-dvh flex-1 flex-col gap-4 px-[18px] pt-5">
      <Header w={w} now={now} review={review} stations={stations} current={st} volume={volume} onList={() => setListOpen(true)} onJump={goTo} onFinish={finish} />

      <div className="flex items-center gap-1">
        <button
          onClick={() => idx > 0 && goTo(stations[idx - 1].exercise.id)}
          disabled={idx === 0}
          aria-label="Previous exercise"
          className="flex h-11 w-9 shrink-0 items-center justify-center rounded-xl disabled:opacity-25"
        >
          <Icon d={ICON.back} size={22} />
        </button>
        <div className="flex min-w-0 flex-1 flex-col items-center gap-0.5 text-center">
          <h1 className="line-clamp-2 text-[24px] font-extrabold leading-[1.1] [font-stretch:85%]">{st.exercise.name}</h1>
          <span className="flex items-center gap-3 text-[13px] text-mute">
            <span className="tnum">
              {LOADER_SHORT[st.exercise.loader]} · {targetOf(st)} ×{" "}
              {st.item?.repMin || st.item?.repMax ? [...new Set([st.item?.repMin, st.item?.repMax].filter(Boolean))].join("–") : "any"}
            </span>
            {st.exercise.videoUrl && (
              <a href={st.exercise.videoUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1 font-semibold text-ink">
                <Icon d={ICON.play} size={11} /> Form
              </a>
            )}
            <Link href={`/exercise?id=${st.exercise.id}`} className="font-semibold text-ink">
              Setup
            </Link>
          </span>
        </div>
        <button
          onClick={() => idx < stations.length - 1 && goTo(stations[idx + 1].exercise.id)}
          disabled={idx === stations.length - 1}
          aria-label="Next exercise"
          className="flex h-11 w-9 shrink-0 items-center justify-center rounded-xl disabled:opacity-25"
        >
          <Icon d={ICON.chevron} size={22} />
        </button>
      </div>

      <SetsTable
        st={st}
        prev={prev?.sets ?? []}
        prevDrops={prevDrops}
        activeRow={activeRow}
        openSetId={openSet?.id ?? null}
        editId={editId}
        onEdit={(id) => {
          setOpenSetId((o) => (o && st.sets.some((x) => x.id === o) ? o : null));
          setEditId((cur) => (cur === id ? null : id));
        }}
      />

      {done ? (
        <div className="mt-auto flex flex-col gap-2 pb-6" style={{ paddingBottom: "max(env(safe-area-inset-bottom), 24px)" }}>
          {restBar}
          <div className="flex flex-col items-center gap-1 rounded-2xl bg-card p-4 text-center">
            <span className="text-volt">
              <Icon d={ICON.check} size={28} />
            </span>
            <span className="text-lg font-extrabold">
              {st.sets.length} of {targetOf(st)} sets done
            </span>
            <span className="text-[13px] text-mute">Tap a set above to fix it.</span>
          </div>
          <NextUp stations={stations} idx={idx} onGo={goTo} onFinish={finish} review={review} onMore={() => setMoreFor(st.exercise.id)} />
        </div>
      ) : (
        <SetPanel
          key={panelKey}
          exercise={st.exercise}
          gym={d.profile.gym}
          bodyweight={bw}
          mode={mode}
          {...init}
          footerTop={restBar}
          onLog={(v: SetValues) => {
            if (editing) {
              const p = dropParent(editing);
              updateSet({
                ...editing,
                weight: v.weight,
                reps: v.reps,
                detail: p ? { ...v.detail, dropOf: p } : v.detail,
              });
              setEditId(null);
            } else if (openSet) {
              logSet({
                workoutId: w.id,
                exerciseId: st.exercise.id,
                ...v,
                dropOf: openSet.id,
              });
              setEnded(st.sets.length);
            } else {
              logSet({ workoutId: w.id, exerciseId: st.exercise.id, ...v });
              setEnded(st.sets.length + 1);
            }
          }}
          onDrop={(v: SetValues) => {
            if (openSet) {
              logSet({
                workoutId: w.id,
                exerciseId: st.exercise.id,
                ...v,
                dropOf: openSet.id,
              });
            } else {
              const s = logSet({
                workoutId: w.id,
                exerciseId: st.exercise.id,
                ...v,
              });
              setFocus(st.exercise.id);
              setOpenSetId(s.id);
              setRest(null);
            }
          }}
          onEnd={() => setEnded(st.sets.length)}
          onDelete={
            editing
              ? () => {
                  deleteSet(editing.id);
                  if (editing.id === openSetId) setOpenSetId(null);
                  setEditId(null);
                }
              : undefined
          }
          onCancel={() => setEditId(null)}
        />
      )}

      {flashBar}
      {sheets}
    </div>
  );
}

/** The rest countdown: a bar that drains, the time left, and nudges. */
function RestBar({ rest, now, onShift, onSkip }: { rest: Rest; now: number; onShift: (seconds: number) => void; onSkip: () => void }) {
  const left = Math.max(0, rest.until - now);
  const frac = Math.min(1, left / (rest.total * 1000));
  return (
    <div className="relative overflow-hidden rounded-xl bg-card" role="timer" aria-label={`Rest, ${Math.ceil(left / 1000)} seconds left`}>
      <div className="absolute inset-y-0 left-0 bg-[#3B2C12]" style={{ width: `${frac * 100}%`, transition: "width 1s linear" }} />
      <div className="relative flex h-[52px] items-center gap-1 pl-3.5 pr-1">
        <span className="flex min-w-0 flex-1 flex-col leading-tight">
          <span className="eyebrow text-warn">Rest</span>
          <span className="truncate text-[12px] text-mute">{rest.label}</span>
        </span>
        <span className="tnum mr-1 text-[28px] font-extrabold text-warn [font-stretch:75%]">{clock(left + 999)}</span>
        <button onClick={() => onShift(-15)} aria-label="15 seconds less" className="h-10 rounded-lg px-2 text-[13px] font-bold">
          −15
        </button>
        <button onClick={() => onShift(15)} aria-label="15 seconds more" className="h-10 rounded-lg px-2 text-[13px] font-bold">
          +15
        </button>
        <button onClick={onSkip} className="h-10 rounded-lg px-2 text-[13px] font-bold text-mute">
          Skip
        </button>
      </div>
    </div>
  );
}

function Header({
  w,
  now,
  review,
  stations,
  current,
  volume,
  onList,
  onJump,
  onFinish,
}: {
  w: Workout;
  now: number;
  review: boolean;
  stations: Station[];
  current: Station | null;
  volume: number;
  onList: () => void;
  onJump: (id: string) => void;
  onFinish: () => void;
}) {
  const finished = stations.filter(isDone).length;
  const took = w.endedAt ? `${Math.max(1, Math.round((new Date(w.endedAt).getTime() - new Date(w.startedAt).getTime()) / 60000))} min` : null;
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col">
          <span className="eyebrow truncate text-volt">{review ? `Editing · ${w.title ?? "Workout"}` : `${w.title ?? "Workout"} · in progress`}</span>
          <span className="tnum text-[13px] text-mute">
            <b className="text-[17px] text-ink">{review ? dayLabel(w.day) : clock(now - new Date(w.startedAt).getTime())}</b>
            {review && took ? ` · ${took}` : ""} · {thousands(volume)} kg
            {stations.length && !review ? ` · ${finished}/${stations.length} done` : ""}
          </span>
        </div>
        <div className="flex shrink-0 gap-2">
          <button onClick={onList} aria-label="All exercises" className="flex h-11 items-center gap-1.5 rounded-xl bg-card px-3 text-[13px] font-bold">
            <Icon d="M4 6h16M4 12h16M4 18h10" size={18} /> List
          </button>
          <button onClick={onFinish} className={`h-11 rounded-xl px-3.5 text-[13px] font-bold ${review ? "bg-volt text-bg" : "bg-card"}`}>
            {review ? "Done" : "Finish"}
          </button>
        </div>
      </div>
      {stations.length > 0 && (
        <div className="flex gap-1" role="list" aria-label="Exercises">
          {stations.map((x) => {
            const frac = Math.min(1, x.sets.length / targetOf(x));
            const on = current?.exercise.id === x.exercise.id;
            return (
              <button
                key={x.exercise.id}
                role="listitem"
                onClick={() => onJump(x.exercise.id)}
                aria-label={`${x.exercise.name}: ${x.sets.length} of ${targetOf(x)} sets`}
                aria-current={on ? "step" : undefined}
                className="flex h-5 flex-1 items-center"
              >
                <span className={`relative h-1.5 w-full overflow-hidden rounded-full bg-card ${on ? "outline outline-2 outline-offset-2 outline-volt" : ""}`}>
                  <span className="absolute inset-y-0 left-0 rounded-full bg-volt" style={{ width: `${frac * 100}%` }} />
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** This exercise's sets: last time on the left, today on the right, the active row outlined. */
function SetsTable({
  st,
  prev,
  prevDrops,
  activeRow,
  openSetId,
  editId,
  onEdit,
}: {
  st: Station;
  prev: LoggedSet[];
  prevDrops: Map<string, LoggedSet[]>;
  activeRow: number;
  openSetId: string | null;
  editId: string | null;
  onEdit: (id: string) => void;
}) {
  const e = st.exercise;
  const rows = Math.max(targetOf(st), st.sets.length + (activeRow === st.sets.length ? 1 : 0));
  const segs = (x: LoggedSet, drops: LoggedSet[]) => [x, ...drops];
  return (
    <div className="flex flex-col" role="table" aria-label={`${e.name} sets`}>
      <div role="row" className="grid grid-cols-[30px_1fr_1.35fr] gap-2 px-2.5 pb-1">
        <span role="columnheader" className="eyebrow text-dim">
          Set
        </span>
        <span role="columnheader" className="eyebrow text-dim">
          Last time
        </span>
        <span role="columnheader" className="eyebrow text-dim">
          Today
        </span>
      </div>
      {Array.from({ length: rows }, (_, i) => {
        const mine = st.sets[i];
        const before = prev[i];
        const active = i === activeRow;
        return (
          <div
            key={mine?.id ?? `row-${i}`}
            role="row"
            className={`grid min-h-[40px] grid-cols-[30px_1fr_1.35fr] items-center gap-2 rounded-xl px-2.5 ${active ? "bg-card outline outline-2 -outline-offset-2 outline-volt" : ""}`}
          >
            <span role="cell" className={`tnum text-[15px] font-extrabold ${mine ? "text-volt" : active ? "text-ink" : "text-dim"}`}>
              {i + 1}
            </span>
            <span role="cell" className="tnum truncate text-[13px] text-dim">
              {before
                ? segs(before, prevDrops.get(before.id) ?? [])
                    .map((x, k) => `${k ? "↓ " + dropWeightText(e, x.weight) : dropWeightText(e, x.weight)} × ${x.reps ?? "?"}`)
                    .join(" ")
                : "—"}
            </span>
            <span role="cell" className="tnum flex flex-wrap items-center gap-x-0.5 text-[15px] font-bold">
              {mine ? (
                <>
                  {segs(mine, st.drops.get(mine.id) ?? []).map((x, k) => (
                    <Fragment key={x.id}>
                      {k > 0 && <span className="text-volt">↓</span>}
                      <button
                        onClick={() => onEdit(x.id)}
                        aria-label={`Edit set ${i + 1}${k ? ` drop ${k}` : ""}`}
                        aria-pressed={editId === x.id}
                        className={`-my-1 rounded-md px-1 py-1.5 ${editId === x.id ? "bg-ink text-bg" : "active:bg-card"}`}
                      >
                        {k ? dropWeightText(e, x.weight) : weightText(e, x.weight)} × {x.reps}
                      </button>
                    </Fragment>
                  ))}
                  {openSetId === mine.id && <span className="text-volt">↓ …</span>}
                </>
              ) : active ? (
                <span className="text-[13px] font-extrabold uppercase tracking-wide text-volt">Now</span>
              ) : (
                <span className="text-dim">—</span>
              )}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function NextUp({
  stations,
  idx,
  review,
  onGo,
  onFinish,
  onMore,
}: {
  stations: Station[];
  idx: number;
  review: boolean;
  onGo: (id: string) => void;
  onFinish: () => void;
  onMore: () => void;
}) {
  const next = review ? stations[idx + 1] : [...stations.slice(idx + 1), ...stations.slice(0, idx)].find((x) => !isDone(x));
  return (
    <div className="flex gap-2">
      <button onClick={onMore} className="h-[58px] shrink-0 rounded-2xl border-2 border-line px-4 text-[15px] font-bold">
        + 1 set
      </button>
      {next ? (
        <button onClick={() => onGo(next.exercise.id)} className="h-[58px] min-w-0 flex-1 truncate rounded-2xl bg-volt px-3 text-base font-extrabold text-bg">
          Next · {next.exercise.name}
        </button>
      ) : (
        <button onClick={onFinish} className="h-[58px] flex-1 rounded-2xl bg-volt text-base font-extrabold text-bg">
          {review ? "Done editing" : "Finish workout"}
        </button>
      )}
    </div>
  );
}

function ExerciseList({
  stations,
  current,
  onClose,
  onJump,
  onAdd,
  onDiscard,
  review,
}: {
  review: boolean;
  stations: Station[];
  current: string | null;
  onClose: () => void;
  onJump: (id: string) => void;
  onAdd: () => void;
  onDiscard: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  return (
    <Sheet onClose={onClose} title="Exercises in this workout">
      <div className="flex flex-1 flex-col gap-3 px-[18px] pb-8 pt-6">
        <div className="flex items-center justify-between">
          <h2 className="display text-[28px]">Exercises</h2>
          <CloseButton onClick={onClose} />
        </div>
        <div className="flex flex-col gap-1.5">
          {stations.map((x) => {
            const best = x.sets.reduce<LoggedSet | null>((a, b) => (!a || (b.weight ?? 0) > (a.weight ?? 0) ? b : a), null);
            const on = x.exercise.id === current;
            return (
              <button
                key={x.exercise.id}
                onClick={() => onJump(x.exercise.id)}
                className={`flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-left ${on ? "bg-card outline outline-2 -outline-offset-2 outline-volt" : "active:bg-card"}`}
              >
                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${isDone(x) ? "bg-[#3A3A1E] text-volt" : "bg-card"}`}>
                  {isDone(x) ? <Icon d={ICON.check} size={20} /> : <Glyph kind={x.exercise.loader} />}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-bold">{x.exercise.name}</span>
                  <span className="tnum text-[13px] text-mute">
                    {x.sets.length}/{targetOf(x)} sets
                    {best ? ` · best ${weightText(x.exercise, best.weight)} × ${best.reps}` : ""}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        <button onClick={onAdd} className="h-12 rounded-2xl border-2 border-dashed border-line text-sm font-bold text-mute">
          + Add an exercise
        </button>
        <div className="flex-1" />
        {confirm ? (
          <div className="flex items-center justify-between gap-2 rounded-2xl bg-card p-3">
            <span className="text-sm">{review ? "Delete this workout and its sets?" : "Throw away this workout and its sets?"}</span>
            <div className="flex gap-2">
              <button onClick={() => setConfirm(false)} className="h-10 rounded-xl px-3 text-sm font-bold">
                Keep
              </button>
              <button onClick={onDiscard} className="h-10 rounded-xl bg-warn px-3 text-sm font-bold text-bg">
                {review ? "Delete" : "Discard"}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex justify-between text-sm text-mute">
            <Link href="/" className="underline">
              Back to Today
            </Link>
            <button onClick={() => setConfirm(true)} className="underline">
              {review ? "Delete workout" : "Discard workout"}
            </button>
          </div>
        )}
      </div>
    </Sheet>
  );
}
