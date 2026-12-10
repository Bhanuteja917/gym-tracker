// Read-only views over the cached data: today's plan, last performance,
// workout volume and records.

import { localDay, parseDay } from "./day";
import { e1rm, volumeOf } from "./loaders";
import type { Data, Exercise, LoggedSet, PlanDay, PlanItem, Workout } from "./types";
import type { State } from "./store";

export function exerciseMap(d: Data): Map<string, Exercise> {
  return new Map(d.exercises.map((e) => [e.id, e]));
}

/** Today's plan day: a swapped-in day wins, else the plan's day for this weekday. */
export function todaysPlanDay(s: State, day = localDay()): PlanDay | null {
  const d = s.data;
  if (!d) return null;
  if (s.swap && s.swap.day === day) {
    const swapped = d.plan.days.find((x) => x.id === s.swap!.planDayId);
    if (swapped) return swapped;
  }
  const wd = parseDay(day).getDay();
  return d.plan.days.find((x) => x.weekday === wd) ?? null;
}

export function latestBodyweight(d: Data): number | null {
  return d.bodyweight.length ? d.bodyweight[d.bodyweight.length - 1].weight : null;
}

/** The set a drop continues, or null for anything that isn't a drop. */
export function dropParent(s: LoggedSet): string | null {
  return s.kind === "drop" && typeof s.detail?.dropOf === "string" ? s.detail.dropOf : null;
}

/** Counts as a set of its own: not a warmup, and not a drop that continues another set. */
export const countsAsSet = (s: LoggedSet) => s.kind !== "warmup" && s.kind !== "drop";

/** Drops grouped under the set they continue, in the order they were logged. */
export function dropsBySet(sets: LoggedSet[]): Map<string, LoggedSet[]> {
  const out = new Map<string, LoggedSet[]>();
  for (const s of [...sets].sort((a, b) => a.position - b.position)) {
    const p = dropParent(s);
    if (p) out.set(p, [...(out.get(p) ?? []), s]);
  }
  return out;
}

export function setsOf(d: Data, workoutId: string): LoggedSet[] {
  return d.sets.filter((s) => s.workoutId === workoutId).sort((a, b) => a.position - b.position);
}

const startedAt = (d: Data) => new Map(d.workouts.map((w) => [w.id, w.startedAt]));

/** Sets from the most recent earlier workout that included this exercise. */
export function lastTime(d: Data, exerciseId: string, beforeWorkoutId?: string): { workout: Workout; sets: LoggedSet[] } | null {
  const before = beforeWorkoutId ? d.workouts.find((w) => w.id === beforeWorkoutId)?.startedAt : undefined;
  const candidates = d.workouts
    .filter((w) => w.id !== beforeWorkoutId && (!before || w.startedAt < before))
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  for (const w of candidates) {
    const sets = d.sets.filter((s) => s.workoutId === w.id && s.exerciseId === exerciseId && countsAsSet(s));
    if (sets.length) return { workout: w, sets: sets.sort((a, b) => a.position - b.position) };
  }
  return null;
}

export function workoutVolume(d: Data, workoutId: string): number {
  const ex = exerciseMap(d);
  const bw = latestBodyweight(d);
  return setsOf(d, workoutId)
    .filter((s) => s.kind !== "warmup")
    .reduce((t, s) => t + volumeOf(ex.get(s.exerciseId), s.weight, s.reps, (s.detail?.bodyweight as number) ?? bw), 0);
}

/** The latest finished workout before this one with the same plan day (or title). */
export function previousSameDay(d: Data, w: { id: string; planDayId: string | null; title: string | null; startedAt?: string }): Workout | null {
  const list = d.workouts
    .filter((x) => x.id !== w.id && x.endedAt && (w.planDayId ? x.planDayId === w.planDayId : x.title === w.title))
    .filter((x) => !w.startedAt || x.startedAt < w.startedAt)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  return list[0] ?? null;
}

/** One exercise in a workout. `sets` leaves out drops; `drops` holds them by the set they continue. */
export type Station = { exercise: Exercise; item: PlanItem | null; sets: LoggedSet[]; drops: Map<string, LoggedSet[]> };

/** The plan's exercises in order, then any extra exercises logged in the workout. */
export function stationsFor(d: Data, workout: Workout, extra: string[] = []): Station[] {
  const ex = exerciseMap(d);
  const day = workout.planDayId ? d.plan.days.find((p) => p.id === workout.planDayId) : null;
  const sets = setsOf(d, workout.id);
  const main = sets.filter((s) => s.kind !== "drop");
  const drops = dropsBySet(sets);
  const station = (e: Exercise, item: PlanItem | null): Station => ({ exercise: e, item, sets: main.filter((s) => s.exerciseId === e.id), drops });
  const out: Station[] = [];
  const seen = new Set<string>();
  for (const item of day?.items ?? []) {
    const e = ex.get(item.exerciseId);
    if (!e || seen.has(e.id)) continue;
    seen.add(e.id);
    out.push(station(e, item));
  }
  const order = [...sets.map((s) => s.exerciseId), ...extra];
  for (const id of order) {
    const e = ex.get(id);
    if (!e || seen.has(id)) continue;
    seen.add(id);
    out.push(station(e, null));
  }
  return out;
}

export type Record_ = { exercise: Exercise; set: LoggedSet; kind: "weight" | "reps" | "e1rm"; note: string };

/** Personal records set in this workout, compared with everything before it. */
export function recordsIn(d: Data, workoutId: string): Record_[] {
  const ex = exerciseMap(d);
  const starts = startedAt(d);
  const mine = starts.get(workoutId) ?? "";
  const earlier = d.sets.filter((s) => countsAsSet(s) && (starts.get(s.workoutId) ?? "") < mine && s.workoutId !== workoutId);
  const out: Record_[] = [];
  const byExercise = new Map<string, LoggedSet[]>();
  for (const s of setsOf(d, workoutId)) {
    if (!countsAsSet(s) || s.weight == null || !s.reps) continue;
    byExercise.set(s.exerciseId, [...(byExercise.get(s.exerciseId) ?? []), s]);
  }
  for (const [id, sets] of byExercise) {
    const e = ex.get(id);
    if (!e) continue;
    const past = earlier.filter((s) => s.exerciseId === id && s.weight != null && s.reps);
    if (!past.length) continue; // first time isn't a record
    const best = sets.reduce((a, b) => (e1rm(b.weight!, b.reps!) > e1rm(a.weight!, a.reps!) ? b : a));
    const maxW = Math.max(...past.map((s) => s.weight!));
    const repsAt = Math.max(0, ...past.filter((s) => s.weight! >= best.weight!).map((s) => s.reps!));
    const heaviest = sets.reduce((a, b) => (b.weight! > a.weight! ? b : a));
    if (heaviest.weight! > maxW) {
      out.push({ exercise: e, set: heaviest, kind: "weight", note: `Heaviest you've ever lifted on this, up from ${maxW} kg` });
    } else if (best.reps! > repsAt) {
      const more = best.reps! - repsAt;
      out.push({ exercise: e, set: best, kind: "reps", note: `${more === 1 ? "One more rep" : `${more} more reps`} than you've ever done at ${best.weight} kg` });
    }
  }
  return out;
}

/** Working sets per muscle group for a date range (primary muscles count 1, secondary 0.5). */
export const GROUPS: { id: string; label: string; muscles: string[] }[] = [
  { id: "chest", label: "Chest", muscles: ["chest-upper", "chest-lower", "serratus"] },
  { id: "shoulders", label: "Shoulders", muscles: ["delt-front", "delt-side", "delt-rear"] },
  { id: "back", label: "Back", muscles: ["lats", "teres-major", "rhomboids", "traps-mid", "traps-lower", "traps-upper", "erectors", "rotator-cuff"] },
  { id: "arms", label: "Arms", muscles: ["biceps", "brachialis", "triceps-long", "triceps-lateral", "forearm-flexors", "forearm-extensors"] },
  { id: "core", label: "Core", muscles: ["abs-upper", "abs-lower", "obliques"] },
  { id: "glutes", label: "Glutes", muscles: ["glute-max", "glute-med"] },
  { id: "legs", label: "Legs", muscles: ["quad-rf", "quad-vl", "quad-vm", "adductors", "hip-flexors", "ham-bf", "ham-semi", "calf-gastroc", "calf-soleus", "tibialis"] },
];

export const MUSCLE_LABEL: Record<string, string> = {
  "chest-upper": "Upper chest", "chest-lower": "Chest", serratus: "Serratus",
  "delt-front": "Front delts", "delt-side": "Side delts", "delt-rear": "Rear delts",
  "traps-upper": "Upper traps", "traps-mid": "Mid traps", "traps-lower": "Lower traps", rhomboids: "Rhomboids",
  lats: "Lats", "teres-major": "Teres major", "rotator-cuff": "Rotator cuff", erectors: "Lower back",
  biceps: "Biceps", brachialis: "Brachialis", "triceps-long": "Triceps", "triceps-lateral": "Triceps",
  "forearm-flexors": "Forearms", "forearm-extensors": "Forearms",
  "abs-upper": "Abs", "abs-lower": "Abs", obliques: "Obliques",
  "glute-max": "Glutes", "glute-med": "Glute med",
  "quad-rf": "Quads", "quad-vl": "Quads", "quad-vm": "Quads", adductors: "Adductors", "hip-flexors": "Hip flexors",
  "ham-bf": "Hamstrings", "ham-semi": "Hamstrings", "calf-gastroc": "Calves", "calf-soleus": "Calves",
  tibialis: "Tibialis", "neck-scm": "Neck",
};

/** Distinct readable muscle names for a list of exercises' primary muscles. */
export function musclesHit(exercises: Exercise[]): { primary: string[]; secondary: string[] } {
  const p = new Set<string>();
  const s = new Set<string>();
  for (const e of exercises) {
    e.primaryMuscles.forEach((m) => p.add(MUSCLE_LABEL[m] ?? m));
  }
  for (const e of exercises) {
    e.secondaryMuscles.forEach((m) => {
      const l = MUSCLE_LABEL[m] ?? m;
      if (!p.has(l)) s.add(l);
    });
  }
  return { primary: [...p], secondary: [...s] };
}

export function setsPerGroup(d: Data, fromDay: string, toDay: string): Map<string, number> {
  const ex = exerciseMap(d);
  const inRange = new Set(d.workouts.filter((w) => w.day >= fromDay && w.day <= toDay).map((w) => w.id));
  const out = new Map<string, number>(GROUPS.map((g) => [g.id, 0]));
  for (const s of d.sets) {
    if (!inRange.has(s.workoutId) || !countsAsSet(s)) continue;
    const e = ex.get(s.exerciseId);
    if (!e) continue;
    for (const g of GROUPS) {
      if (e.primaryMuscles.some((m) => g.muscles.includes(m))) out.set(g.id, out.get(g.id)! + 1);
      else if (e.secondaryMuscles.some((m) => g.muscles.includes(m))) out.set(g.id, out.get(g.id)! + 0.5);
    }
  }
  return out;
}
