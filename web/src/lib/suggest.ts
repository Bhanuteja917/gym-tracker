import type { WeightUnit } from './units';
import { nextTime } from './progression';

type SetLike = { weight: number | null; unit: WeightUnit; reps: number | null; durationSec?: number | null };

/**
 * What to pre-fill for the next set: the previous set in this workout, else
 * the matching set from last time, else blank in the default unit.
 */
export function suggestNextSet(
  current: readonly SetLike[],
  lastTime: readonly SetLike[] | undefined,
  defaultUnit: WeightUnit,
): { weight: number | null; unit: WeightUnit; reps: number | null; durationSec: number | null } {
  const source = current.at(-1) ?? lastTime?.[current.length] ?? lastTime?.at(-1);
  if (!source) return { weight: null, unit: defaultUnit, reps: null, durationSec: null };
  return { weight: source.weight, unit: source.unit, reps: source.reps, durationSec: source.durationSec ?? null };
}

type SessionSet = SetLike & { rpe?: number | null };

/**
 * The next set, stepping up the weight for an exercise's first set when last
 * time earned it (every planned set at the top of the range). `progressedFrom`
 * is the weight it went up from, for "Up from 40 kg".
 */
export function suggestWithProgression(
  current: readonly SetLike[],
  lastTime: readonly SessionSet[] | undefined,
  target: { sets: number; reps: string } | undefined,
  defaultUnit: WeightUnit,
): ReturnType<typeof suggestNextSet> & { progressedFrom: number | null } {
  const base = suggestNextSet(current, lastTime, defaultUnit);
  if (current.length > 0 || !lastTime) return { ...base, progressedFrom: null };
  const next = nextTime(lastTime, target);
  if (next?.kind === 'up') return { ...base, weight: next.weight, unit: next.unit, reps: next.reps, progressedFrom: next.from };
  if (next?.kind === 'rep') return { ...base, reps: next.reps, progressedFrom: null };
  return { ...base, progressedFrom: null };
}
