import { Star } from 'lucide-react';

import type { ExerciseSession, WorkoutDetail } from '@/local/queries';
import { formatDuration } from '@/lib/format';
import { type PlanItem } from '@/lib/plan';
import { estimatedOneRepMax } from '@/lib/progress';
import { nextTime, type NextTime } from '@/lib/progression';
import { volumeKg } from '@/lib/progress';
import { cn } from '@/lib/utils';
import { formatNumber, formatSet, toKg } from '@/lib/units';

/**
 * The end of a workout: how it went against last time, and what next time
 * will be for each exercise. Those are the weights the logger pre-fills.
 */
export function WorkoutReceipt({
  workout,
  dayTitle,
  lastTime,
  targets,
}: {
  workout: WorkoutDetail;
  dayTitle: string;
  lastTime: Record<string, ExerciseSession>;
  targets: Record<string, PlanItem>;
}) {
  const done = workout.exercises.filter((e) => e.sets.length > 0);
  const sets = done.flatMap((e) => e.sets);
  const planned = Object.values(targets).reduce((n, t) => n + t.sets, 0);

  // Volume only over exercises done both times, so a skipped exercise doesn't read as a drop.
  const compared = done.filter((e) => lastTime[e.exercise.id]);
  const before = volumeKg(compared.flatMap((e) => lastTime[e.exercise.id]!.sets));
  const after = volumeKg(compared.flatMap((e) => e.sets));
  const change = before > 0 ? Math.round(((after - before) / before) * 100) : null;

  const bests = done.flatMap((e) => {
    const previous = lastTime[e.exercise.id];
    if (!previous) return [];
    const top = (list: typeof e.sets) =>
      list.reduce<{ set: (typeof list)[number]; e1rm: number } | null>((best, s) => {
        const value = estimatedOneRepMax(s);
        return value !== null && (!best || toKg(value, s.unit) > toKg(best.e1rm, best.set.unit))
          ? { set: s, e1rm: value }
          : best;
      }, null);
    const now = top(e.sets);
    const then = top(previous.sets);
    return now && then && toKg(now.e1rm, now.set.unit) > toKg(then.e1rm, then.set.unit) + 1e-9
      ? [{ name: e.exercise.name, set: now.set }]
      : [];
  });

  return (
    <section className="space-y-4 pt-2" aria-label="Workout summary">
      <h1 className="font-heading text-[72px] leading-[0.85] font-black uppercase">
        {dayTitle}
        <br />
        Done.
      </h1>

      <dl className="grid grid-cols-3 gap-2">
        <Stat label="Time" value={workout.endedAt ? formatDuration(workout.endedAt.getTime() - workout.startedAt.getTime()) : '—'} />
        <Stat label="Sets" value={planned > 0 ? `${sets.length} / ${planned}` : String(sets.length)} />
        <Stat
          label="Volume vs last"
          value={change === null ? '—' : `${change > 0 ? '+' : ''}${change}%`}
        />
      </dl>

      {done.length > 0 && (
        <section className="space-y-1.5">
          <div className="text-muted-foreground flex justify-between text-[13px] font-semibold">
            <h2 className="font-sans text-[13px] font-semibold">Next time</h2>
            <span>pre-filled for you</span>
          </div>
          <ul className="space-y-1.5">
            {done.map((e) => (
              <li key={e.id} className="bg-card flex min-h-9 items-center justify-between gap-3 rounded-lg px-3 py-1.5">
                <span className="min-w-0 truncate text-sm font-semibold">{e.exercise.name}</span>
                <Verdict next={nextTime(e.sets, targets[e.exercise.id])} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {bests.map((b) => (
        <p key={b.name} className="border-primary flex items-center gap-2.5 rounded-[14px] border-[1.5px] px-3.5 py-2.5 text-sm font-semibold">
          <Star className="fill-primary text-primary size-5" />
          Better than last time · {b.name} {formatSet({ ...b.set, rpe: null })}
        </p>
      ))}
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-card flex flex-col-reverse rounded-[14px] px-3 py-2.5">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="font-heading text-[26px] leading-tight font-extrabold tabular-nums">{value}</dd>
    </div>
  );
}

const HOLD_REASON = { grind: 'Hold · felt heavy', reps: 'Hold · reps fell', sets: 'Hold · sets missed' } as const;

function Verdict({ next }: { next: NextTime | null }) {
  const up = next?.kind === 'up' || next?.kind === 'rep';
  const text =
    next === null
      ? 'Same'
      : next.kind === 'up'
        ? `↑ ${formatNumber(next.weight, 2)} ${next.unit}`
        : next.kind === 'rep'
          ? `↑ ${next.reps} reps`
          : next.reason
            ? HOLD_REASON[next.reason]
            : 'Hold';
  return (
    <span
      className={cn(
        'shrink-0 rounded-[10px] px-2.5 py-0.5 text-[13px] tabular-nums',
        up ? 'bg-primary text-primary-foreground font-bold' : 'border-input text-muted-foreground border font-semibold',
      )}
    >
      {text}
    </span>
  );
}
