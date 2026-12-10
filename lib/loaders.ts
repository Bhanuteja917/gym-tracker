// Loader maths: how each kind of equipment turns into a weight and back.
// The diagrams in components/loaders draw these states.

import type { Exercise, Gym, LoaderKind } from "./types";

export const fmt = (n: number) => String(Math.round(n * 100) / 100);

export const DEFAULT_GYM: Gym = {
  barKg: 20,
  smithBarKg: 15,
  plates: [25, 20, 15, 10, 5, 2.5, 1.25],
  dumbbells: [2.5, 5, 7.5, 10, 12.5, 15, 17.5, 20, 22.5, 25, 27.5, 30, 32.5, 35, 37.5, 40],
  pinStep: 5,
  pinCount: 20,
  pinAddon: 2.5,
  cableStep: 2.5,
  cableCount: 20,
};

/** Plate colours and sizes, competition style. */
export const PLATE: Record<string, { w: number; h: number; c: string; fg: string }> = {
  "25": { w: 18, h: 160, c: "#D7263D", fg: "#FFFFFF" },
  "20": { w: 18, h: 150, c: "#1E5BD8", fg: "#FFFFFF" },
  "15": { w: 16, h: 136, c: "#F2C230", fg: "#17171A" },
  "10": { w: 14, h: 120, c: "#2E9E5B", fg: "#FFFFFF" },
  "5": { w: 12, h: 88, c: "#F4F4F0", fg: "#17171A" },
  "2.5": { w: 10, h: 70, c: "#4A4A52", fg: "#FFFFFF" },
  "1.25": { w: 8, h: 56, c: "#B9BCC2", fg: "#17171A" },
};
export const plateSpec = (kg: number) => PLATE[fmt(kg)] ?? { w: 10, h: 64, c: "#8D9097", fg: "#17171A" };
/** Max total plate width that fits one sleeve in the diagram. */
export const SLEEVE = 104;

export type Attachment = "d" | "rope" | "bar" | "v";
export const ATTACHMENTS: { id: Attachment; label: string }[] = [
  { id: "d", label: "D-handle" },
  { id: "rope", label: "Rope" },
  { id: "bar", label: "Bar" },
  { id: "v", label: "V-handle" },
];

export const LOADER_SHORT: Record<LoaderKind, string> = {
  barbell: "Barbell",
  smith: "Smith",
  pin: "Machine",
  cable: "Cable",
  dumbbell: "Dumbbells",
  bodyweight: "Bodyweight",
  dial: "Other",
};

export const LOADER_LABEL: Record<LoaderKind, string> = {
  barbell: "Barbell",
  smith: "Smith machine",
  pin: "Machine, pin stack",
  cable: "Cable",
  dumbbell: "Dumbbells",
  bodyweight: "Bodyweight",
  dial: "Other",
};

/** Everything a loader needs, with gym defaults and exercise overrides merged. */
export type Resolved = {
  loader: LoaderKind;
  barKg: number;
  plates: number[];
  dumbbells: number[];
  step: number;
  count: number;
  addon: number;
  attachment: Attachment;
  pair: boolean;
  single: boolean;
  bodyweight: number;
  bodyweightKnown: boolean;
};

export function resolve(ex: Exercise, gym: Gym | undefined, bodyweight: number | null): Resolved {
  const g = { ...DEFAULT_GYM, ...(gym ?? {}) };
  const c = ex.loaderConfig ?? {};
  const isCable = ex.loader === "cable";
  return {
    loader: ex.loader,
    barKg: c.barKg ?? (ex.loader === "smith" ? g.smithBarKg : g.barKg),
    plates: [...g.plates].sort((a, b) => b - a),
    dumbbells: [...g.dumbbells].sort((a, b) => a - b),
    step: c.step ?? (isCable ? g.cableStep : g.pinStep),
    count: c.count ?? (isCable ? g.cableCount : g.pinCount),
    addon: g.pinAddon,
    attachment: c.attachment ?? "d",
    pair: !!c.pair,
    single: !!c.single,
    bodyweight: bodyweight ?? 70,
    bodyweightKnown: bodyweight != null,
  };
}

export type BarState = { kind: "bar"; plates: number[] };
export type StackState = { kind: "stack"; n: number; addon: boolean; attachment: Attachment };
export type DumbbellState = { kind: "dumbbell"; kg: number };
export type BodyweightState = { kind: "bw"; mode: "assisted" | "bw" | "weighted"; add: number; assist: number };
export type DialState = { kind: "dial"; kg: number };
export type LoadState = BarState | StackState | DumbbellState | BodyweightState | DialState;

/** Greedy plate fill for one side; returns the plates heaviest first. */
export function platesFor(perSide: number, available: number[]): number[] {
  const out: number[] = [];
  let left = Math.round(perSide * 100) / 100;
  for (const p of available) {
    while (left >= p - 1e-9) {
      const next = [...out, p];
      if (next.reduce((t, k) => t + plateSpec(k).w, 0) > SLEEVE) return out;
      out.push(p);
      left = Math.round((left - p) * 100) / 100;
    }
  }
  return out;
}

const nearest = (list: number[], v: number) =>
  list.reduce((best, x) => (Math.abs(x - v) < Math.abs(best - v) ? x : best), list[0] ?? v);

/** The loader state for a weight, preferring the exact detail saved with a set. */
export function initialState(r: Resolved, weight: number | null, detail?: Record<string, unknown> | null): LoadState {
  const d = detail ?? {};
  switch (r.loader) {
    case "barbell":
    case "smith": {
      if (Array.isArray(d.plates)) return { kind: "bar", plates: (d.plates as number[]).filter((p) => typeof p === "number") };
      return { kind: "bar", plates: weight == null ? [] : platesFor((weight - r.barKg) / 2, r.plates) };
    }
    case "pin":
    case "cable": {
      const w = weight ?? r.step * 4;
      let n = Math.floor((w + 1e-9) / r.step);
      let addon = r.loader === "pin" && w - n * r.step >= r.addon / 2;
      if (r.loader === "cable") {
        n = Math.round(w / r.step);
        addon = false;
      }
      const att = typeof d.attachment === "string" ? (d.attachment as Attachment) : r.attachment;
      return { kind: "stack", n: Math.min(r.count, Math.max(1, n)), addon, attachment: att };
    }
    case "dumbbell":
      return { kind: "dumbbell", kg: nearest(r.dumbbells, weight ?? r.dumbbells[2] ?? 10) };
    case "bodyweight": {
      const w = weight ?? 0;
      const mode = w > 0 ? "weighted" : w < 0 ? "assisted" : "bw";
      return { kind: "bw", mode, add: w > 0 ? w : 10, assist: w < 0 ? -w : 20 };
    }
    default:
      return { kind: "dial", kg: weight ?? 20 };
  }
}

/** A lighter load for a drop: strip the outer plate, or go about 20% lighter. */
export function dropState(r: Resolved, s: LoadState): LoadState {
  switch (s.kind) {
    case "bar":
      return { ...s, plates: s.plates.slice(0, -1) };
    case "stack":
      return { ...s, n: Math.max(1, s.n - Math.max(1, Math.round(s.n * 0.2))), addon: false };
    case "dumbbell": {
      const lighter = r.dumbbells.filter((x) => x < s.kg);
      const target = lighter.filter((x) => x <= s.kg * 0.8 + 1e-9);
      return { ...s, kg: (target.length ? target : lighter).at(-1) ?? s.kg };
    }
    case "bw":
      return s.mode === "weighted" ? { ...s, mode: "bw" } : { ...s, mode: "assisted", assist: s.mode === "assisted" ? s.assist + 10 : s.assist };
    case "dial":
      return { ...s, kg: Math.max(0, Math.round((s.kg * 0.8) / 2.5) * 2.5) };
  }
}

/** The value stored in sets.weight (see db/migrations/0002_loaders.sql). */
export function weightOf(r: Resolved, s: LoadState): number {
  switch (s.kind) {
    case "bar":
      return r.barKg + 2 * s.plates.reduce((t, p) => t + p, 0);
    case "stack":
      return s.n * r.step + (s.addon ? r.addon : 0);
    case "dumbbell":
      return s.kg;
    case "bw":
      return s.mode === "weighted" ? s.add : s.mode === "assisted" ? -s.assist : 0;
    case "dial":
      return s.kg;
  }
}

/** Big number and the line under it, as shown on the loader. */
export function describe(r: Resolved, s: LoadState): { total: number; sub: string } {
  const w = weightOf(r, s);
  switch (s.kind) {
    case "bar": {
      const side = s.plates.reduce((t, p) => t + p, 0);
      const bar = r.loader === "smith" ? "Smith bar" : "bar";
      return { total: w, sub: side ? `${fmt(r.barKg)} kg ${bar} + ${fmt(side)} kg a side` : `Just the ${fmt(r.barKg)} kg ${bar}` };
    }
    case "stack":
      if (r.loader === "cable") return { total: w, sub: `${r.pair ? "each side · " : ""}pin at plate ${s.n} of ${r.count}` };
      return { total: w, sub: `Pin at plate ${s.n} of ${r.count}${s.addon ? ` + ${fmt(r.addon)} kg add-on` : ""}` };
    case "dumbbell":
      return { total: w, sub: r.single ? "one dumbbell" : `each hand · ${fmt(s.kg * 2)} kg in total` };
    case "bw": {
      const bw = r.bodyweight;
      if (s.mode === "weighted") return { total: bw + s.add, sub: `${fmt(bw)} kg you + ${fmt(s.add)} kg on the belt` };
      if (s.mode === "assisted") return { total: bw - s.assist, sub: `${fmt(bw)} kg you − ${fmt(s.assist)} kg assist` };
      return { total: bw, sub: r.bodyweightKnown ? "Your latest weigh-in" : "No weigh-in yet, using 70 kg. Log it in Me." };
    }
    case "dial":
      return { total: w, sub: "Any equipment without its own diagram" };
  }
}

/** Extra state saved with the set so the loader can be rebuilt exactly. */
export function detailOf(r: Resolved, s: LoadState): Record<string, unknown> {
  switch (s.kind) {
    case "bar":
      return { plates: s.plates, barKg: r.barKg };
    case "stack":
      return r.loader === "cable" ? { attachment: s.attachment } : s.addon ? { addon: r.addon } : {};
    case "bw":
      return { mode: s.mode, bodyweight: r.bodyweight };
    default:
      return {};
  }
}

/** Short text for a logged weight, e.g. "60 kg", "BW + 10", "12.5 kg a side". */
export function weightText(ex: Exercise, weight: number | null): string {
  if (weight == null) return "—";
  if (ex.loader === "bodyweight") return weight > 0 ? `BW + ${fmt(weight)}` : weight < 0 ? `BW − ${fmt(-weight)}` : "BW";
  if (ex.loader === "cable" && ex.loaderConfig?.pair) return `${fmt(weight)} kg a side`;
  return `${fmt(weight)} kg`;
}

/** Shorter weight text for a drop shown right after its set ("60 kg × 6 ↓ 50 × 4"). */
export function dropWeightText(ex: Exercise, weight: number | null): string {
  return weightText(ex, weight).replace(/ kg$/, "");
}

/** Kilograms moved by one set, counting both dumbbells / both cable stacks and bodyweight. */
export function volumeOf(ex: Exercise | undefined, weight: number | null, reps: number | null, bodyweight: number | null): number {
  if (!ex || reps == null || weight == null) return 0;
  let w = weight;
  if (ex.loader === "bodyweight") w = (bodyweight ?? 70) + weight;
  if (ex.loader === "dumbbell" && !ex.loaderConfig?.single) w *= 2;
  if (ex.loader === "cable" && ex.loaderConfig?.pair) w *= 2;
  return Math.max(0, w) * reps;
}

/** Epley estimate of a one-rep max. */
export const e1rm = (w: number, reps: number) => (reps <= 1 ? w : w * (1 + reps / 30));

/** Whole kilograms with thousands separators, e.g. 4,830. */
export const thousands = (n: number) => Math.round(n).toLocaleString("en-US");
