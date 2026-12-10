"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Gate } from "@/components/Shell";
import { addDays, dayLabel, localDay, parseDay } from "@/lib/day";
import { countsAsSet, exerciseMap, GROUPS, setsPerGroup, workoutVolume } from "@/lib/derive";
import { e1rm, fmt, thousands } from "@/lib/loaders";
import { useAppState } from "@/lib/store";
import type { Data } from "@/lib/types";

export default function ProgressPage() {
  return (
    <Gate>
      <Progress />
    </Gate>
  );
}

/** Monday-based start of the current week. */
function weekStart(day: string, starts = 1) {
  const wd = parseDay(day).getDay();
  return addDays(day, -((wd - starts + 7) % 7));
}

const TARGET = 10; // working sets per muscle group per week

function Progress() {
  const d = useAppState().data!;
  const today = localDay();
  const from = weekStart(today, d.profile.weekStarts ?? 1);
  const perGroup = setsPerGroup(d, from, today);
  const sessions = d.workouts.filter((w) => w.day >= from && w.endedAt).length;
  const planned = d.plan.days.length;
  const lifts = useMemo(() => topLifts(d), [d]);
  const bw = d.bodyweight.slice(-10);

  return (
    <div className="flex flex-1 flex-col gap-4 px-[18px] pb-4 pt-6">
      <div className="flex flex-col gap-1">
        <span className="eyebrow text-volt">Progress · this week</span>
        <h1 className="display text-[34px]">
          {sessions} of {planned || "?"} sessions
        </h1>
        <span className="text-sm text-mute">Pace goals for lifts, bodyweight and volume come next. Here&apos;s what your logs show so far.</span>
      </div>

      <History d={d} />

      <section className="flex flex-col gap-2 rounded-2xl bg-card p-4">
        <span className="eyebrow text-mute">Sets per muscle this week</span>
        {GROUPS.map((g) => {
          const n = perGroup.get(g.id) ?? 0;
          const blocks = Math.max(TARGET, Math.ceil(n));
          return (
            <div key={g.id} className="flex items-center gap-2 text-[13px]">
              <span className="w-[74px] shrink-0 font-semibold">{g.label}</span>
              <span className="flex flex-1 gap-[2px]" aria-label={`${fmt(n)} of ${TARGET} sets`}>
                {Array.from({ length: Math.min(blocks, 20) }, (_, i) => (
                  <span key={i} className={`h-3 flex-1 rounded-[2px] ${i < Math.floor(n) ? (i >= TARGET ? "bg-good" : "bg-volt") : i < n ? "bg-volt/50" : "border border-line"}`} />
                ))}
              </span>
              <span className="tnum w-10 shrink-0 text-right text-mute">
                {fmt(n)}/{TARGET}
              </span>
            </div>
          );
        })}
        <span className="text-xs text-dim">A main muscle counts a full set, a helper muscle half.</span>
      </section>

      <section className="flex flex-col gap-2">
        <span className="eyebrow text-mute">Strength, best estimated 1-rep max</span>
        {lifts.length === 0 && <span className="text-sm text-mute">Log a few workouts and your lifts show up here.</span>}
        {lifts.map((l) => (
          <Link key={l.id} href={`/exercise?id=${l.id}`} className="flex items-center justify-between rounded-2xl bg-card px-4 py-3">
            <span className="min-w-0 truncate font-bold">{l.name}</span>
            <span className="flex shrink-0 items-baseline gap-2">
              <span className="tnum text-lg font-extrabold">{fmt(Math.round(l.now))} kg</span>
              {l.change !== 0 && (
                <span className={`tnum text-xs font-bold ${l.change > 0 ? "text-good" : "text-warn"}`}>
                  {l.change > 0 ? "+" : "−"}
                  {fmt(Math.abs(Math.round(l.change * 10) / 10))}
                </span>
              )}
            </span>
          </Link>
        ))}
      </section>

      <section className="flex flex-col gap-2 rounded-2xl bg-card p-4">
        <div className="flex items-baseline justify-between">
          <span className="eyebrow text-mute">Bodyweight</span>
          <Link href="/me" className="text-[13px] text-mute underline">
            Log weight
          </Link>
        </div>
        {bw.length === 0 ? (
          <span className="text-sm text-mute">No weigh-ins yet.</span>
        ) : (
          <>
            <span className="tnum text-2xl font-extrabold">{fmt(bw[bw.length - 1].weight)} kg</span>
            <span className="text-xs text-mute">
              {bw.length > 1 ? `${bw[bw.length - 1].weight >= bw[0].weight ? "+" : "−"}${fmt(Math.abs(Math.round((bw[bw.length - 1].weight - bw[0].weight) * 10) / 10))} kg since ${bw[0].day}` : `on ${bw[0].day}`}
            </span>
          </>
        )}
      </section>

      <span className="text-center text-xs text-dim">{thousands(d.sets.filter(countsAsSet).length)} sets in the last 120 days</span>
    </div>
  );
}

/** Finished workouts, newest first. Each opens its summary, where it can be edited or deleted. */
function History({ d }: { d: Data }) {
  const [all, setAll] = useState(false);
  const list = d.workouts.filter((w) => w.endedAt).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  if (!list.length) return null;
  const shown = all ? list : list.slice(0, 5);
  return (
    <section className="flex flex-col gap-2">
      <span className="eyebrow text-mute">Workouts</span>
      {shown.map((w) => {
        const sets = d.sets.filter((s) => s.workoutId === w.id && countsAsSet(s)).length;
        return (
          <Link key={w.id} href={`/workout/summary?id=${w.id}`} className="flex items-center justify-between gap-3 rounded-2xl bg-card px-4 py-3">
            <span className="flex min-w-0 flex-col">
              <span className="truncate font-bold">{w.title ?? "Workout"}</span>
              <span className="text-xs text-mute">{dayLabel(w.day)}</span>
            </span>
            <span className="tnum shrink-0 text-right text-[13px] text-mute">
              {sets} sets · {thousands(workoutVolume(d, w.id))} kg
            </span>
          </Link>
        );
      })}
      {list.length > 5 && (
        <button onClick={() => setAll((x) => !x)} className="h-10 text-sm font-semibold text-mute underline">
          {all ? "Show fewer" : `Show all ${list.length}`}
        </button>
      )}
    </section>
  );
}

function topLifts(d: Data) {
  const ex = exerciseMap(d);
  const start = new Map(d.workouts.map((w) => [w.id, w.startedAt]));
  const by = new Map<string, { t: string; v: number }[]>();
  for (const s of d.sets) {
    const e = ex.get(s.exerciseId);
    if (!e || s.weight == null || !s.reps || !countsAsSet(s) || e.loader === "bodyweight") continue;
    const list = by.get(e.id) ?? [];
    list.push({ t: start.get(s.workoutId) ?? "", v: e1rm(s.weight, s.reps) });
    by.set(e.id, list);
  }
  return [...by.entries()]
    .map(([id, pts]) => {
      pts.sort((a, b) => a.t.localeCompare(b.t));
      const best = Math.max(...pts.map((p) => p.v));
      const first = pts[0].v;
      return { id, name: ex.get(id)!.name, now: best, change: best - first, n: pts.length };
    })
    .sort((a, b) => b.n - a.n)
    .slice(0, 8);
}
