/**
 * Double progression: work up to the top of the rep range on every planned
 * set, then add weight. Used to pre-fill an exercise's first set ("Up from
 * 40 kg") and to show what next time will be on the workout receipt.
 */
import { WEIGHT_STEP, type WeightUnit } from './units';

type SetLike = { weight: number | null; unit: WeightUnit; reps: number | null; rpe?: number | null };

/** How a set felt, asked during rest. Saved as RPE so it syncs with the set. */
export type Feel = 'easy' | 'solid' | 'grind';

export const FEEL_RPE: Record<Feel, number> = { easy: 6, solid: 8, grind: 10 };

export function feelOf(rpe: number | null | undefined): Feel | null {
  if (rpe == null) return null;
  if (rpe <= 7) return 'easy';
  if (rpe < 9.5) return 'solid';
  return 'grind';
}

/** "8–12", "8-12" or "8 to 12" → 8..12; "10" → 10..10; a time target ("30 s") → null. */
export function parseRepRange(target: string): { min: number; max: number } | null {
  const text = target.trim();
  const range = /^(\d{1,3})\s*(?:–|-|—|to)\s*(\d{1,3})$/.exec(text);
  if (range) {
    const [a, b] = [Number(range[1]), Number(range[2])];
    return a > 0 && b > 0 ? { min: Math.min(a, b), max: Math.max(a, b) } : null;
  }
  const single = /^(\d{1,3})$/.exec(text);
  return single && Number(single[1]) > 0 ? { min: Number(single[1]), max: Number(single[1]) } : null;
}

export type NextTime =
  /** Every set hit the top of the range: add weight. */
  | { kind: 'up'; weight: number; unit: WeightUnit; from: number; reps: number }
  /** Bodyweight at the top of the range: aim for one more rep. */
  | { kind: 'rep'; reps: number }
  /** Stay at this weight; `reason` says why when it's not just "keep working up the range". */
  | { kind: 'hold'; reason: 'grind' | 'reps' | 'sets' | null };

/** Two or more sets felt like a grind: hold the weight even if the reps were there. */
const GRIND_LIMIT = 2;

/**
 * What to do next time from one session's sets and the plan's target.
 * Null when there's nothing to judge by (no sets, no rep range, timed sets).
 */
export function nextTime(
  sets: readonly SetLike[],
  target: { sets: number; reps: string } | undefined,
): NextTime | null {
  const range = target ? parseRepRange(target.reps) : null;
  const counted = sets.filter((s) => s.reps !== null);
  if (!target || !range || counted.length === 0) return null;

  if (counted.filter((s) => feelOf(s.rpe) === 'grind').length >= GRIND_LIMIT) return { kind: 'hold', reason: 'grind' };
  if (counted.length < target.sets) return { kind: 'hold', reason: 'sets' };

  const planned = counted.slice(0, target.sets);
  if (planned.some((s) => s.reps! < range.min)) return { kind: 'hold', reason: 'reps' };
  if (!planned.every((s) => s.reps! >= range.max)) return { kind: 'hold', reason: null };

  const weighted = planned.filter((s) => s.weight !== null && s.weight > 0);
  if (weighted.length === 0) return { kind: 'rep', reps: range.max + 1 };
  // Add to the lightest working set, in that set's unit, so a drop in the last set isn't skipped over.
  const base = weighted.reduce((low, s) => (s.weight! < low.weight! ? s : low));
  return { kind: 'up', weight: base.weight! + WEIGHT_STEP[base.unit], unit: base.unit, from: base.weight!, reps: range.min };
}
