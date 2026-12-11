"use client";

// Offline-first client store. The whole app state lives here and in
// IndexedDB. Every change is applied locally at once and queued in the
// outbox; sync() sends the outbox to /api/sync and then refreshes from
// /api/bootstrap. Ids are made on the device, so replays are harmless.

import { useSyncExternalStore } from "react";
import { idbClear, idbGet, idbSet } from "./idb";
import { localDay, uuid } from "./day";
import type {
  Bodyweight,
  Data,
  ExercisePref,
  Exercise,
  Gym,
  LoggedSet,
  OwnExercise,
  Plan,
  SetKind,
  SyncRequest,
  SyncResult,
  Workout,
} from "./types";

type Outbox = {
  profile: { gym?: Gym; restSets?: number; restExercises?: number } | null;
  plan: Plan | null;
  exercises: Record<string, OwnExercise>;
  prefs: Record<string, ExercisePref>;
  workouts: Record<string, Workout>;
  sets: Record<string, LoggedSet>;
  bodyweight: Record<string, Bodyweight>;
};

export type State = {
  ready: boolean;
  data: Data | null;
  outbox: Outbox;
  activeWorkoutId: string | null;
  /** A plan day borrowed for one calendar day ("Swap day"). */
  swap: { day: string; planDayId: string } | null;
  online: boolean;
  syncing: boolean;
  signedOut: boolean;
  lastSyncAt: string | null;
  error: string | null;
};

const emptyOutbox = (): Outbox => ({ profile: null, plan: null, exercises: {}, prefs: {}, workouts: {}, sets: {}, bodyweight: {} });

let state: State = {
  ready: false,
  data: null,
  outbox: emptyOutbox(),
  activeWorkoutId: null,
  swap: null,
  online: true,
  syncing: false,
  signedOut: false,
  lastSyncAt: null,
  error: null,
};

const listeners = new Set<() => void>();
const KEY = "state-v1";

function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
  persist();
}

let persistTimer: ReturnType<typeof setTimeout> | null = null;
function persist() {
  if (!state.ready || persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    const { data, outbox, activeWorkoutId, swap, lastSyncAt } = state;
    idbSet(KEY, { data, outbox, activeWorkoutId, swap, lastSyncAt }).catch(() => {});
  }, 150);
}

export function getState() {
  return state;
}

export function useAppState(): State {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => state,
  );
}

export function outboxSize(o: Outbox): number {
  return (
    (o.profile ? 1 : 0) +
    (o.plan ? 1 : 0) +
    Object.keys(o.exercises).length +
    Object.keys(o.prefs).length +
    Object.keys(o.workouts).length +
    Object.keys(o.sets).length +
    Object.keys(o.bodyweight).length
  );
}

// ---------------------------------------------------------------- lifecycle

let started = false;

export async function init() {
  if (started) return;
  started = true;
  try {
    const saved = await idbGet<Partial<State>>(KEY);
    if (saved) {
      state = {
        ...state,
        data: saved.data ?? null,
        outbox: { ...emptyOutbox(), ...(saved.outbox ?? {}) },
        activeWorkoutId: saved.activeWorkoutId ?? null,
        swap: saved.swap ?? null,
        lastSyncAt: saved.lastSyncAt ?? null,
      };
    }
  } catch {
    // Private mode or storage blocked: run from memory.
  }
  set({ ready: true, online: navigator.onLine });
  window.addEventListener("online", () => {
    set({ online: true });
    sync();
  });
  window.addEventListener("offline", () => set({ online: false }));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") sync();
  });
  setInterval(() => {
    if (outboxSize(state.outbox) > 0) sync();
  }, 30_000);
  sync();
}

let syncAgain = false;
let syncTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleSync() {
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncTimer = null;
    sync();
  }, 1200);
}

function toRequest(o: Outbox): SyncRequest {
  const req: SyncRequest = {};
  if (o.profile) req.profile = o.profile;
  if (o.plan) req.plan = o.plan;
  const ex = Object.values(o.exercises);
  if (ex.length) req.exercises = ex;
  const prefs = Object.values(o.prefs);
  if (prefs.length) req.prefs = prefs;
  const w = Object.values(o.workouts);
  if (w.length) req.workouts = w;
  const s = Object.values(o.sets);
  if (s.length) req.sets = s;
  const b = Object.values(o.bodyweight);
  if (b.length) req.bodyweight = b;
  return req;
}

/** Drop outbox entries that were sent and haven't changed since. */
function acknowledge(sent: Outbox) {
  const o = state.outbox;
  const keep = <T>(cur: Record<string, T>, was: Record<string, T>) => {
    const next: Record<string, T> = {};
    for (const [k, v] of Object.entries(cur)) if (was[k] !== v) next[k] = v;
    return next;
  };
  set({
    outbox: {
      profile: o.profile === sent.profile ? null : o.profile,
      plan: o.plan === sent.plan ? null : o.plan,
      exercises: keep(o.exercises, sent.exercises),
      prefs: keep(o.prefs, sent.prefs),
      workouts: keep(o.workouts, sent.workouts),
      sets: keep(o.sets, sent.sets),
      bodyweight: keep(o.bodyweight, sent.bodyweight),
    },
  });
}

export async function sync(): Promise<void> {
  if (!state.ready) return;
  if (state.syncing) {
    syncAgain = true;
    return;
  }
  if (!navigator.onLine) {
    set({ online: false });
    return;
  }
  set({ syncing: true, error: null });
  try {
    const sent = state.outbox;
    if (outboxSize(sent) > 0) {
      const res = await fetch("/api/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(toRequest(sent)),
      });
      if (res.status === 401) return signedOutNow();
      if (!res.ok) throw new Error(`sync ${res.status}`);
      const result = (await res.json()) as SyncResult;
      if (result.rejected.length) console.warn("SetStack: server rejected", result.rejected);
      acknowledge(sent);
    }
    if (outboxSize(state.outbox) === 0) {
      const res = await fetch("/api/bootstrap", { cache: "no-store" });
      if (res.status === 401) return signedOutNow();
      if (!res.ok) throw new Error(`bootstrap ${res.status}`);
      const data = (await res.json()) as Data;
      // Changes made while the request was in flight stay local until the next sync.
      if (outboxSize(state.outbox) === 0) applyServerData(data);
    }
    set({ online: true, lastSyncAt: new Date().toISOString() });
  } catch (e) {
    set({ error: e instanceof Error ? e.message : String(e), online: navigator.onLine });
  } finally {
    set({ syncing: false });
    if (syncAgain) {
      syncAgain = false;
      scheduleSync();
    }
  }
}

function applyServerData(data: Data) {
  const prevUser = state.data?.user.id;
  let active = state.activeWorkoutId;
  if (prevUser && prevUser !== data.user.id) active = null;
  const w = active ? data.workouts.find((x) => x.id === active) : null;
  if (!w || w.endedAt) active = null;
  set({ data, activeWorkoutId: active, signedOut: false });
}

function signedOutNow() {
  set({ signedOut: true });
}

export async function signOutLocal() {
  await idbClear().catch(() => {});
  state = { ...state, data: null, outbox: emptyOutbox(), activeWorkoutId: null, swap: null, lastSyncAt: null, signedOut: true };
  listeners.forEach((l) => l());
}

/**
 * After sign-in: keep this device's cache (and unsynced changes) if it belongs
 * to the same account, otherwise forget it. Then load fresh data.
 */
export async function afterSignIn(userId: string) {
  let cached = state.data;
  if (!cached) cached = (await idbGet<Partial<State>>(KEY).catch(() => undefined))?.data ?? null;
  if (cached && cached.user.id !== userId) await signOutLocal();
  set({ signedOut: false });
  if (started) await sync();
}

// ---------------------------------------------------------------- mutations

function mutate(fn: (d: Data, o: Outbox) => { data?: Partial<Data>; outbox?: Partial<Outbox>; extra?: Partial<State> }) {
  const d = state.data;
  if (!d) throw new Error("Data not loaded yet");
  const r = fn(d, state.outbox);
  set({ data: { ...d, ...(r.data ?? {}) }, outbox: { ...state.outbox, ...(r.outbox ?? {}) }, ...(r.extra ?? {}) });
  scheduleSync();
}

const now = () => new Date().toISOString();

export function startWorkout(opts: { planDayId: string | null; title: string | null }): string {
  const id = uuid();
  const t = now();
  const w: Workout = { id, planDayId: opts.planDayId, title: opts.title, day: localDay(), startedAt: t, endedAt: null, notes: null, deletedAt: null, updatedAt: t };
  mutate((d, o) => ({
    data: { workouts: [...d.workouts, w] },
    outbox: { workouts: { ...o.workouts, [id]: w } },
    extra: { activeWorkoutId: id },
  }));
  return id;
}

function putWorkout(w: Workout, extra?: Partial<State>) {
  mutate((d, o) => ({
    data: {
      workouts: w.deletedAt ? d.workouts.filter((x) => x.id !== w.id) : d.workouts.map((x) => (x.id === w.id ? w : x)),
      sets: w.deletedAt ? d.sets.filter((s) => s.workoutId !== w.id) : d.sets,
    },
    outbox: { workouts: { ...o.workouts, [w.id]: w } },
    extra,
  }));
}

export function finishWorkout(id: string) {
  const w = state.data?.workouts.find((x) => x.id === id);
  if (!w) return;
  const t = now();
  putWorkout({ ...w, endedAt: t, updatedAt: t }, { activeWorkoutId: null });
}

export function discardWorkout(id: string) {
  const w = state.data?.workouts.find((x) => x.id === id);
  if (!w) return;
  const t = now();
  // Sets go with the workout on the server (deleted workouts are hidden with their sets).
  putWorkout({ ...w, deletedAt: t, updatedAt: t }, { activeWorkoutId: state.activeWorkoutId === id ? null : state.activeWorkoutId });
}

export function resumeWorkout(id: string) {
  const w = state.data?.workouts.find((x) => x.id === id);
  if (!w) return;
  const t = now();
  putWorkout({ ...w, endedAt: null, updatedAt: t }, { activeWorkoutId: id });
}

export function logSet(opts: {
  workoutId: string;
  exerciseId: string;
  weight: number | null;
  reps: number | null;
  detail?: Record<string, unknown> | null;
  kind?: SetKind;
  /** Log a drop: a lighter run of reps that continues this set instead of starting a new one. */
  dropOf?: string;
}): LoggedSet {
  const t = now();
  const d = state.data!;
  const position = d.sets.filter((s) => s.workoutId === opts.workoutId).reduce((m, s) => Math.max(m, s.position + 1), 0);
  const s: LoggedSet = {
    id: uuid(),
    workoutId: opts.workoutId,
    exerciseId: opts.exerciseId,
    position,
    kind: opts.dropOf ? "drop" : (opts.kind ?? "working"),
    weight: opts.weight,
    reps: opts.reps,
    rpe: null,
    doneAt: t,
    deletedAt: null,
    detail: opts.dropOf ? { ...(opts.detail ?? {}), dropOf: opts.dropOf } : (opts.detail ?? null),
    updatedAt: t,
  };
  mutate((d, o) => ({ data: { sets: [...d.sets, s] }, outbox: { sets: { ...o.sets, [s.id]: s } } }));
  return s;
}

export function updateSet(s: LoggedSet) {
  const next = { ...s, updatedAt: now() };
  mutate((d, o) => ({
    data: { sets: next.deletedAt ? d.sets.filter((x) => x.id !== s.id) : d.sets.map((x) => (x.id === s.id ? next : x)) },
    outbox: { sets: { ...o.sets, [s.id]: next } },
  }));
}

/** Deletes a set and any drops that continue it. */
export function deleteSet(id: string) {
  const d = state.data;
  if (!d) return;
  const t = now();
  const gone = d.sets.filter((x) => x.id === id || x.detail?.dropOf === id).map((x) => ({ ...x, deletedAt: t, updatedAt: t }));
  if (!gone.length) return;
  const ids = new Set(gone.map((x) => x.id));
  mutate((d, o) => ({
    data: { sets: d.sets.filter((x) => !ids.has(x.id)) },
    outbox: { sets: { ...o.sets, ...Object.fromEntries(gone.map((x) => [x.id, x])) } },
  }));
}

export function savePlan(plan: Plan) {
  mutate(() => ({ data: { plan }, outbox: { plan } }));
}

export function savePref(pref: ExercisePref) {
  mutate((d, o) => {
    const exercises = d.exercises.map((e): Exercise => {
      if (e.id !== pref.exerciseId) return e;
      return {
        ...e,
        videoUrl: pref.videoUrl,
        notes: pref.notes,
        loader: pref.loader ?? e.loader,
        loaderConfig: pref.loaderConfig ?? e.loaderConfig,
      };
    });
    return { data: { exercises }, outbox: { prefs: { ...o.prefs, [pref.exerciseId]: pref } } };
  });
}

export function saveOwnExercise(ex: OwnExercise) {
  mutate((d, o) => {
    const asExercise: Exercise = { ...ex, own: true };
    const others = d.exercises.filter((e) => e.id !== ex.id);
    const exercises = ex.archived ? others : [...others, asExercise].sort((a, b) => a.name.localeCompare(b.name));
    return { data: { exercises }, outbox: { exercises: { ...o.exercises, [ex.id]: ex } } };
  });
}

export function logBodyweight(day: string, weight: number) {
  const b: Bodyweight = { day, weight };
  mutate((d, o) => ({
    data: { bodyweight: [...d.bodyweight.filter((x) => x.day !== day), ...(weight > 0 ? [b] : [])].sort((a, c) => a.day.localeCompare(c.day)) },
    outbox: { bodyweight: { ...o.bodyweight, [day]: b } },
  }));
}

export function saveGym(gym: Gym) {
  mutate((d, o) => ({ data: { profile: { ...d.profile, gym } }, outbox: { profile: { ...(o.profile ?? {}), gym } } }));
}

/** Rest timer defaults in seconds. */
export function saveRest(rest: { restSets?: number; restExercises?: number }) {
  mutate((d, o) => ({ data: { profile: { ...d.profile, ...rest } }, outbox: { profile: { ...(o.profile ?? {}), ...rest } } }));
}

export function setSwap(planDayId: string | null) {
  set({ swap: planDayId ? { day: localDay(), planDayId } : null });
}
